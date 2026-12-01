/**
 * Fluxo programático no PILOTO (servidor, root, fora do /opt/zuno). Implementa as portas do orquestrador puro
 * (lib/programmatic-production.js) com contêineres DESCARTÁVEIS da imagem do worker:
 *   - código confiável da Vorix (preparo de materiais, locução): sem rede, sem segredos, raiz só leitura;
 *   - código ESCRITO PELA IA (prévia/final): idem + kit montado só leitura e saída exclusiva; nunca roda no host.
 * Um contêiner por tarefa (--rm), limites de CPU/memória/processos/tempo, sem capacidades, usuário sem privilégio.
 * Só a pasta DESTE job é montada: materiais de outra empresa nunca entram no contêiner.
 */
import { spawn } from "node:child_process";
import { chown, cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const lib = (name) => import(new URL(`lib/${name}`, import.meta.url).href).catch(() => import(new URL(`../../dist/application/video-editing/programmatic/${name}`, import.meta.url).href));
const { produceProgrammaticVideo } = await lib("programmatic-production.js");
const { compositionPath } = await lib("composition-check.js");

export const IMAGE = process.env.VORIX_VIDEO_IMAGE || "zuno-video-worker:latest";
const KIT_DIR = process.env.VORIX_VIDEO_KIT || (existsSync(join(here, "video-kit")) ? join(here, "video-kit") : resolve(here, "..", "..", "assets", "video-kit"));
const FONTS_DIR = existsSync(join(KIT_DIR, "public", "fonts")) ? join(KIT_DIR, "public", "fonts") : resolve(here, "..", "..", "src", "infrastructure", "rendering", "assets");
const FONTS = ["inter-var.ttf", "archivo-var.ttf", "bricolage-var.ttf", "space-grotesk-var.ttf", "manrope-var.ttf", "sora-var.ttf", "dm-sans-var.ttf", "fraunces-var.ttf", "playfair-var.ttf"];
const UID = 1000;

function exec(cmd, args, { timeoutMs = 900_000, input } = {}) {
  return new Promise((ok) => {
    const p = spawn(cmd, args, { shell: false, stdio: ["pipe", "pipe", "pipe"] });
    const o = [], e = [];
    const timer = setTimeout(() => p.kill("SIGKILL"), timeoutMs);
    p.stdout.on("data", (b) => o.push(b)); p.stderr.on("data", (b) => e.push(b));
    p.stdin.end(input ?? "");
    p.on("close", (code) => { clearTimeout(timer); ok({ code, stdout: Buffer.concat(o).toString(), stderr: Buffer.concat(e).toString() }); });
  });
}
const lastJson = (text) => { try { return JSON.parse(text.trim().split("\n").filter((l) => l.startsWith("{")).at(-1) ?? "null"); } catch { return null; } };
const own = async (path) => { await chown(path, UID, UID).catch(() => undefined); };

/** Argumentos do `docker run` isolado (puro, testado): sem rede, raiz só leitura, sem capacidades, sem segredos. */
export function sandboxArgs({ id, mounts, args, env = {}, memory = "3g" }) {
  for (const k of Object.keys(env)) if (!/^[A-Z_]+$/.test(k) || /(SECRET|TOKEN|KEY|PASSWORD|DATABASE|JWT)/.test(k)) throw new Error(`variável não permitida no contêiner isolado: ${k}`);
  for (const m of mounts) if (!m.host || !m.at.startsWith("/") || /(^|\/)\.\.(\/|$)/.test(m.at) || m.at === "/app" || m.at.startsWith("/app/")) throw new Error(`montagem não permitida: ${m.at}`);
  return ["run", "--rm", "--name", id, "--network", "none", "--read-only", "--tmpfs", "/tmp:rw,exec,size=2g", "--shm-size", "1g",
    "--cpus", "2", "--memory", memory, "--memory-swap", memory, "--pids-limit", "512", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
    "--user", `${UID}:${UID}`, "-e", "HOME=/tmp", "-e", "HF_HUB_OFFLINE=1", "-e", "TRANSFORMERS_OFFLINE=1",
    ...Object.entries(env).flatMap(([k, v]) => ["-e", `${k}=${v}`]),
    ...mounts.flatMap((m) => ["-v", `${m.host}:${m.at}:${m.rw ? "rw" : "ro"}`]),
    // PROVAS (antes do deploy): código novo e assets montados SÓ LEITURA sobre a imagem atual — nada de produção muda.
    ...(process.env.VORIX_VIDEO_DIST ? ["-v", `${process.env.VORIX_VIDEO_DIST}:/app/dist:ro`] : []),
    ...(process.env.VORIX_VIDEO_ASSETS ? ["-v", `${process.env.VORIX_VIDEO_ASSETS}:/app/assets:ro`] : []),
    "--entrypoint", "node", IMAGE, ...args];
}

/** Um contêiner descartável e isolado. mounts: [{ host, at, rw }]. Devolve a última linha JSON do processo. */
export async function isolatedRun({ name, mounts, args, env = {}, timeoutMs = 900_000, memory = "3g" }) {
  const id = `vorix-sbx-${name}-${Date.now()}`;
  const flags = sandboxArgs({ id, mounts, args, env, memory });
  const t0 = Date.now();
  const r = await exec("timeout", [String(Math.ceil(timeoutMs / 1000)), "docker", ...flags], { timeoutMs: timeoutMs + 30_000 });
  await exec("docker", ["rm", "-f", id], { timeoutMs: 30_000 });
  const result = lastJson(r.stdout);
  return { ms: Date.now() - t0, code: r.code, result, stderr: r.stderr.slice(-3000) };
}

/** Volume do cache do Whisper (somente leitura na locução), descoberto pelo nome do compose. */
async function whisperVolume() {
  const r = await exec("docker", ["volume", "ls", "--format", "{{.Name}}"], { timeoutMs: 30_000 });
  return r.stdout.split("\n").map((s) => s.trim()).find((n) => /(^|_)zuno_meetings_models$/.test(n));
}

/**
 * Produz o vídeo de UMA ideia: materiais → orquestrador (storyboard, crítica, locução, animação) → MP4 mudo + voz.
 * materials: [{ id, path (arquivo local), kind: image|product|logo|screen_recording, label, width?, height?, capture? }]
 * ask(stage, prompt, imagePaths) → { output, usage } (Codex do piloto, schema programmaticSchema).
 */
export async function produceIdeaVideo({ jobDir, brief, materials, ask, voice = "pf_dora", log = () => undefined }) {
  await rm(jobDir, { recursive: true, force: true });
  const dirs = { in: join(jobDir, "in"), prep: join(jobDir, "prep"), kit: join(jobDir, "kit"), out: join(jobDir, "out"), speak: join(jobDir, "speak"), boards: join(jobDir, "storyboards") };
  for (const d of Object.values(dirs)) await mkdir(d, { recursive: true, mode: 0o755 });
  const ops = [];
  // 1) materiais (código confiável, contêiner isolado)
  const input = { materials: [] };
  for (const m of materials) { const file = `${m.id}${m.path.match(/\.[a-z0-9]+$/i)?.[0] ?? ""}`; await cp(m.path, join(dirs.in, file)); input.materials.push({ id: m.id, file, kind: m.kind, label: m.label, width: m.width, height: m.height, ...(m.capture ? { capture: m.capture } : {}) }); }
  await writeFile(join(dirs.in, "in.json"), JSON.stringify(input));
  await own(dirs.prep);
  const prep = await isolatedRun({ name: "prep", mounts: [{ host: dirs.in, at: "/job" }, { host: dirs.prep, at: "/out", rw: true }], args: ["dist/interfaces/worker/programmatic-tools.js", "prepare", "/job/in.json", "/out"], timeoutMs: 300_000 });
  ops.push({ step: "materiais", ms: prep.ms, ok: prep.result?.ok === true });
  if (prep.result?.ok !== true) return { ok: false, blocked: { stage: "materiais", reason: prep.result?.error ?? prep.stderr.slice(-300) }, ops };
  const prepared = JSON.parse(await readFile(join(dirs.prep, "prepared.json"), "utf8"));
  // 2) kit do job: biblioteca permitida + fontes + materiais preparados (montado SÓ LEITURA no render)
  await cp(join(KIT_DIR, "src"), join(dirs.kit, "src"), { recursive: true });
  await cp(join(KIT_DIR, "render.mjs"), join(dirs.kit, "render.mjs"));
  await mkdir(join(dirs.kit, "public", "fonts"), { recursive: true });
  for (const f of FONTS) await cp(join(FONTS_DIR, f), join(dirs.kit, "public", "fonts", f));
  await cp(join(dirs.prep, "public"), join(dirs.kit, "public"), { recursive: true });
  await writeFile(join(dirs.kit, "src", "lib", "vorix", "materials.ts"), `// Materiais REAIS preparados para este job (gerado).\nexport const MATERIALS = ${JSON.stringify(prepared.materials, null, 1)} as const;\nexport const BRAND = ${JSON.stringify(brief.brand, null, 1)} as const;\n`);
  const thumbs = prepared.thumbs.map((t) => join(dirs.prep, "thumbs", t));
  const fullBrief = { ...brief, materials: prepared.materials, facts: [...brief.facts, ...prepared.materials.filter((m) => m.evidence).map((m) => `prova visual: ${m.evidence}`)] };
  const writeComposition = async (files) => {
    const video = join(dirs.kit, "src", "video");
    await rm(video, { recursive: true, force: true });
    for (const f of files) { const rel = compositionPath(f.path); if (!rel) throw new Error(`caminho não permitido: ${f.path}`); await mkdir(dirname(join(video, rel)), { recursive: true }); await writeFile(join(video, rel), f.content); }
  };
  const render = async (mode, frames = "") => {
    await rm(dirs.out, { recursive: true, force: true }); await mkdir(dirs.out); await own(dirs.out);
    const r = await isolatedRun({ name: mode, mounts: [{ host: dirs.kit, at: "/kit" }, { host: dirs.out, at: "/out", rw: true }], args: ["/kit/render.mjs", mode, frames], timeoutMs: mode === "final" ? 1_200_000 : 600_000 });
    ops.push({ step: `render ${mode}`, ms: r.ms, ok: r.result?.ok === true });
    if (!r.result) return { ok: false, kind: "infra", error: `contêiner sem resposta (código ${r.code}): ${r.stderr.slice(-600)}` };
    return r.result;
  };
  const ports = {
    materialThumbs: thumbs,
    log,
    ask: async (stage, prompt, images) => ask(stage, prompt, images),
    renderPreview: async (files, frames, name) => {
      await writeComposition(files);
      const r = await render("preview", frames.join(","));
      if (!r.ok) return r;
      const sheet = join(dirs.boards, `${name}.jpg`);
      await cp(join(dirs.out, "sheet.jpg"), sheet);
      return { ok: true, sheet };
    },
    renderFinal: async (files) => {
      await writeComposition(files);
      const r = await render("final");
      if (!r.ok) return r;
      const video = join(jobDir, "video-mudo.mp4");
      await cp(join(dirs.out, "video.mp4"), video);
      const luma = JSON.parse(await readFile(join(dirs.out, "luma.json"), "utf8"));
      return { ok: true, video, luma };
    },
    narrate: async (voices) => {
      await writeFile(join(dirs.speak, "in.json"), JSON.stringify({ voices, voice }));
      const out = join(dirs.speak, "out"); await mkdir(out, { recursive: true }); await own(out);
      const volume = await whisperVolume();
      if (!volume) throw new Error("cache do Whisper não encontrado (alinhamento da locução)");
      const r = await isolatedRun({ name: "voz", mounts: [{ host: join(dirs.speak, "in.json"), at: "/job/in.json" }, { host: out, at: "/out", rw: true }, { host: volume, at: "/data/whisper-cache" }], args: ["dist/interfaces/worker/programmatic-tools.js", "speak", "/job/in.json", "/out"], timeoutMs: 600_000 });
      ops.push({ step: "locução", ms: r.ms, ok: r.result?.ok === true });
      if (r.result?.ok !== true) throw new Error(`locução falhou: ${r.result?.error ?? r.stderr.slice(-300)}`);
      const speech = JSON.parse(await readFile(join(out, "speech.json"), "utf8"));
      return { audio: join(out, "voice.wav"), seconds: speech.seconds, words: speech.words, coverage: speech.coverage };
    },
  };
  const result = await produceProgrammaticVideo(fullBrief, ports);
  // Limpeza: só ficam o vídeo, a voz, as pranchas e o relatório (o kit e as saídas intermediárias saem).
  await rm(dirs.kit, { recursive: true, force: true }); await rm(dirs.out, { recursive: true, force: true }); await rm(dirs.in, { recursive: true, force: true });
  return { ...result, ops, prepared: { materials: prepared.materials, notes: prepared.notes } };
}

export async function listFiles(dir) { return existsSync(dir) ? readdir(dir) : []; }

/** MP4 final para a fila: vídeo mudo + voz crua como faixa (contêiner confiável e isolado). */
export async function packageForQueue(jobDir, result) {
  const dir = join(jobDir, "pacote"), out = join(dir, "out");
  await rm(dir, { recursive: true, force: true }); await mkdir(out, { recursive: true }); await own(out);
  await cp(result.video, join(dir, "video.mp4"));
  if (result.narration) await cp(result.narration.audio, join(dir, "voice.wav"));
  await writeFile(join(dir, "in.json"), JSON.stringify({ video: "video.mp4", ...(result.narration ? { voice: "voice.wav" } : {}) }));
  const r = await isolatedRun({ name: "pacote", mounts: [{ host: join(dir, "in.json"), at: "/job/in.json" }, { host: join(dir, "video.mp4"), at: "/job/video.mp4" }, ...(result.narration ? [{ host: join(dir, "voice.wav"), at: "/job/voice.wav" }] : []), { host: out, at: "/out", rw: true }], args: ["dist/interfaces/worker/programmatic-tools.js", "mux", "/job/in.json", "/out"], timeoutMs: 180_000 });
  if (r.result?.ok !== true) throw new Error(`empacotamento falhou: ${r.result?.error ?? r.stderr.slice(-300)}`);
  return join(out, "programatico.mp4");
}

/** Pacote `draft.programmatic` que o worker fecha (áudio + Quality Gate). Só dados medidos/declarados. */
export function programmaticDraft(result, { audio, voice }) {
  const critique = /CRÍTICA:([\s\S]{0,600})/.exec(result.rationale ?? "")?.[1]?.trim();
  return {
    schemaVersion: 1, strategy: "programmatic", rationale: String(result.copy?.benefit ?? "composição programática").slice(0, 900), scenes: [], captions: false,
    music: audio.music.mode === "none" ? "none" : "present", logo: "none", warnings: (result.notes ?? []).map((n) => String(n).slice(0, 240)).slice(0, 10),
    usage: { calls: result.usage.calls, inputTokens: result.usage.inputTokens, cachedInputTokens: result.usage.cachedInputTokens, outputTokens: result.usage.outputTokens, aiMs: result.usage.aiMs, model: "gpt-6.2-sol" },
    programmatic: {
      v: 1, seconds: result.seconds, audio: { narration: Boolean(result.narration), voice, music: audio.music, ...(audio.musicGainDb !== undefined ? { musicGainDb: audio.musicGainDb } : {}) },
      ...(result.narration ? { narration: { script: result.narration.script, seconds: result.narration.seconds, words: result.narration.words, coverage: result.narration.coverage ?? 0, voice } } : {}),
      sceneTimes: result.sceneTimes, transitions: { dips: result.transitions.dips, measured: result.transitions.measured, ...(result.transitions.longestStill ? { longestStill: result.transitions.longestStill } : {}) },
      copy: { hook: result.copy.hook, cta: result.copy.cta, scenes: result.copy.scenes }, ...(critique ? { critique } : {}),
      notes: result.notes, usage: result.usage, materials: (result.prepared?.materials ?? []).map((m) => ({ file: m.file, kind: m.kind, ...(m.evidence ? { evidence: m.evidence } : {}) })),
    },
  };
}
