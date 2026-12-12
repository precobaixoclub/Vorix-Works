/**
 * Fluxo programático no PILOTO (servidor, root, fora do /opt/zuno). Implementa as portas do orquestrador puro
 * (lib/programmatic-production.js) com contêineres DESCARTÁVEIS da imagem do worker:
 *   - código confiável da Vorix (preparo de materiais, locução): sem rede, sem segredos, raiz só leitura;
 *   - código ESCRITO PELA IA (prévia/final): idem + kit montado só leitura e saída exclusiva; nunca roda no host.
 * Um contêiner por tarefa (--rm), limites de CPU/memória/processos/tempo, sem capacidades, usuário sem privilégio.
 * Só a pasta DESTE job é montada: materiais de outra empresa nunca entram no contêiner.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chown, cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { studioSession } from "./programmatic-studio.mjs";
import { bestNaturalTake, breakWeight, describeNatural, fluentTake, naturalOk, paceFor, parseSilences, phraseBreaks, speechMeasures } from "./brand-voice.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const lib = (name) => import(new URL(`lib/${name}`, import.meta.url).href).catch(() => import(new URL(`../../dist/application/video-editing/programmatic/${name}`, import.meta.url).href));
const { produceProgrammaticVideo, correctProgrammaticVideo } = await lib("programmatic-production.js");
const { redoProgrammaticVideo } = await lib("programmatic-redo.js");
const { compositionPath } = await lib("composition-check.js");
const { timingModule, resolveSfx, speechText } = await lib("programmatic-brief.js");
const { buildSkillPack } = await lib("skill-pack.js");
// Ajuste determinístico de layout (11/12/2026): lib antiga sem o módulo = kit sem ajustes (nunca quebra o fluxo).
const { fitModule } = await lib("layout-fit.js").catch(() => ({ fitModule: () => "export type Fit = { kind: \"geometry\" | \"contrast\"; from: number; to: number; texts: string[]; depth?: number; scale?: number; cx?: number; cy?: number; dx?: number; dy?: number; color?: string; imgs?: string[]; up?: number };\nexport const FITS: readonly Fit[] = [];\n" }));

/** Motor de IA registrado no consumo da versão (Claude no audiovisual quando VORIX_VIDEO_ENGINE=claude). */
export const AI_MODEL = process.env.VORIX_VIDEO_ENGINE === "claude" ? (process.env.VORIX_CLAUDE_MODEL || "claude") : "gpt-6.2-sol";
export const IMAGE = process.env.VORIX_VIDEO_IMAGE || "zuno-video-worker:latest";
const KIT_DIR = process.env.VORIX_VIDEO_KIT || (existsSync(join(here, "video-kit")) ? join(here, "video-kit") : resolve(here, "..", "..", "assets", "video-kit"));
const FONTS_DIR = existsSync(join(KIT_DIR, "public", "fonts")) ? join(KIT_DIR, "public", "fonts") : resolve(here, "..", "..", "src", "infrastructure", "rendering", "assets");
const FONTS = ["inter-var.ttf", "archivo-var.ttf", "bricolage-var.ttf", "space-grotesk-var.ttf", "manrope-var.ttf", "sora-var.ttf", "dm-sans-var.ttf", "fraunces-var.ttf", "playfair-var.ttf"];
/** Skills curadas (iArt MIT / Shotcraft Apache): no piloto em ./video-skills; no repositório em assets/video-skills. */
const SKILLS_DIR = process.env.VORIX_VIDEO_SKILLS || (existsSync(join(here, "video-skills")) ? join(here, "video-skills") : resolve(here, "..", "..", "assets", "video-skills"));
/** Prancha do CATÁLOGO das receitas (renderizada uma vez; vai anexa às chamadas criativas). */
const CATALOG_SHEET = join(KIT_DIR, "catalog", "catalogo-receitas.jpg");

/** Pacote de competências do contexto desta ideia: Skills selecionadas e extraídas + cartões Vorix. */
export async function skillPackFor(brief) {
  const ctx = { segment: brief.segment, materialKinds: brief.materials.map((m) => m.kind), approach: brief.idea.approach, idea: `${brief.idea.title} ${brief.idea.message} ${brief.concept?.idea ?? ""}`, narration: brief.narration, seconds: brief.seconds, hasLogo: brief.materials.some((m) => m.kind === "logo") };
  const files = {};
  for (const id of (await readdir(SKILLS_DIR).catch(() => []))) { const f = join(SKILLS_DIR, id, "SKILL.md"); if (existsSync(f)) files[id] = await readFile(f, "utf8"); }
  return buildSkillPack(ctx, files);
}
const UID = 1000;
/** CPUs por contêiner isolado (o servidor tem 8; antes 2). O render usa abas paralelas na mesma proporção. */
const SANDBOX_CPUS = /^[1-8]$/.test(process.env.VORIX_SANDBOX_CPUS ?? "") ? process.env.VORIX_SANDBOX_CPUS : "4";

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
export function sandboxArgs({ id, mounts, args, env = {}, memory = "3g", network = "none" }) {
  // Rede só para a CAPTURA do site da marca (código confiável da Vorix, domínio travado no próprio gravador).
  if (!["none", "bridge"].includes(network)) throw new Error(`rede não permitida: ${network}`);
  for (const k of Object.keys(env)) if (!/^[A-Z_]+$/.test(k) || /(SECRET|TOKEN|KEY|PASSWORD|DATABASE|JWT)/.test(k)) throw new Error(`variável não permitida no contêiner isolado: ${k}`);
  for (const m of mounts) if (!m.host || !m.at.startsWith("/") || /(^|\/)\.\.(\/|$)/.test(m.at) || m.at === "/app" || m.at.startsWith("/app/")) throw new Error(`montagem não permitida: ${m.at}`);
  return ["run", "--rm", "--name", id, "--network", network, "--read-only", "--tmpfs", "/tmp:rw,exec,size=2g", "--shm-size", "1g",
    "--cpus", SANDBOX_CPUS, "--memory", memory, "--memory-swap", memory, "--pids-limit", "512", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
    "--user", `${UID}:${UID}`, "-e", "HOME=/tmp", "-e", "HF_HUB_OFFLINE=1", "-e", "TRANSFORMERS_OFFLINE=1",
    ...Object.entries(env).flatMap(([k, v]) => ["-e", `${k}=${v}`]),
    ...mounts.flatMap((m) => ["-v", `${m.host}:${m.at}:${m.rw ? "rw" : "ro"}`]),
    // PROVAS (antes do deploy): código novo e assets montados SÓ LEITURA sobre a imagem atual — nada de produção muda.
    ...(process.env.VORIX_VIDEO_DIST ? ["-v", `${process.env.VORIX_VIDEO_DIST}:/app/dist:ro`] : []),
    ...(process.env.VORIX_VIDEO_ASSETS ? ["-v", `${process.env.VORIX_VIDEO_ASSETS}:/app/assets:ro`] : []),
    "--entrypoint", "node", IMAGE, ...args];
}

/** Um contêiner descartável e isolado. mounts: [{ host, at, rw }]. Devolve a última linha JSON do processo. */
export async function isolatedRun({ name, mounts, args, env = {}, timeoutMs = 900_000, memory = "3g", network = "none" }) {
  const id = `vorix-sbx-${name}-${Date.now()}`;
  const flags = sandboxArgs({ id, mounts, args, env, memory, network });
  const t0 = Date.now();
  const r = await exec("timeout", [String(Math.ceil(timeoutMs / 1000)), "docker", ...flags], { timeoutMs: timeoutMs + 30_000 });
  await exec("docker", ["rm", "-f", id], { timeoutMs: 30_000 });
  const result = lastJson(r.stdout);
  return { ms: Date.now() - t0, code: r.code, result, stderr: r.stderr.slice(-3000) };
}

/**
 * Referências visuais da marca → imagens que a IA OLHA: imagem = a própria; vídeo = prancha com 8 quadros em ordem
 * temporal (ffmpeg num contêiner isolado, sem rede). refs: [{ path, kind: "image"|"video", label }]. Falha = segue sem ela.
 */
export async function referenceFrames(dir, refs, log = () => undefined) {
  const out = [];
  await mkdir(dir, { recursive: true }); await own(dir);
  for (const [i, r] of refs.slice(0, 4).entries()) {
    const name = `ref-${i + 1}.jpg`;
    if (r.kind !== "video") { if (/\.(jpe?g|png|webp)$/i.test(r.path)) { await cp(r.path, join(dir, `ref-${i + 1}${r.path.match(/\.[a-z0-9]+$/i)[0]}`)); out.push({ path: join(dir, `ref-${i + 1}${r.path.match(/\.[a-z0-9]+$/i)[0]}`), label: r.label }); } continue; }
    const src = join(dir, `ref-${i + 1}-src${r.path.match(/\.[a-z0-9]+$/i)?.[0] ?? ".mp4"}`);
    await cp(r.path, src); await own(src);
    const script = `const {spawnSync}=require("node:child_process");const F="/opt/vorix/ffmpeg/ffmpeg";const p=spawnSync(F,["-hide_banner","-i","/job/src"],{encoding:"utf8"});const m=/Duration: ([0-9]+):([0-9]+):([0-9.]+)/.exec(p.stderr||"");const d=m?(+m[1])*3600+(+m[2])*60+(+m[3]):8;const step=Math.max(0.2,d/8);const r=spawnSync(F,["-y","-hide_banner","-i","/job/src","-vf","fps=1/"+step.toFixed(3)+",scale=270:-2,tile=4x2:padding=6:color=white","-frames:v","1","-q:v","4","/out/${name}"],{encoding:"utf8"});console.log(JSON.stringify({ok:r.status===0,seconds:d,error:r.status===0?undefined:String(r.stderr).slice(-300)}))`;
    const res = await isolatedRun({ name: "referencia", mounts: [{ host: src, at: "/job/src" }, { host: dir, at: "/out", rw: true }], args: ["-e", script], timeoutMs: 120_000, memory: "1g" });
    if (res.result?.ok && existsSync(join(dir, name))) out.push({ path: join(dir, name), label: `${r.label} (vídeo de ${Math.round(res.result.seconds)} s: 8 quadros em ordem)` });
    else log("referência não lida", `${r.label}: ${res.result?.error ?? res.stderr.slice(-200)}`);
  }
  return out;
}

/** Domínio do site da marca (o gravador só abre endereços dele). */
export const siteDomain = (url) => { try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; } };

/** Sondagem do site (campos, botões, títulos, texto) — subsídio para a IA escrever a receita de gravação. */
export async function probeSite(dir, url) {
  await mkdir(dir, { recursive: true }); await own(dir);
  const r = await isolatedRun({ name: "sondagem", mounts: [{ host: join(KIT_DIR, "capture.mjs"), at: "/kit/capture.mjs" }], args: ["/kit/capture.mjs", "--probe", url, siteDomain(url)], timeoutMs: 90_000, memory: "2g", network: "bridge" });
  if (r.result?.ok !== true) throw new Error(`sondagem do site falhou: ${r.result?.error ?? r.stderr.slice(-200)}`);
  return r.result;
}

/** FOTOS do site AO VIVO (telas da Biblioteca com o layout atual). Só o domínio da marca; rede só nesta etapa. */
export async function shootSite(dir, shots, domain) {
  const out = join(dir, "out");
  await mkdir(out, { recursive: true }); await own(out);
  await writeFile(join(dir, "telas.json"), JSON.stringify(shots));
  const r = await isolatedRun({ name: "fotos", mounts: [{ host: join(KIT_DIR, "capture.mjs"), at: "/kit/capture.mjs" }, { host: join(dir, "telas.json"), at: "/job/telas.json" }, { host: out, at: "/out", rw: true }], args: ["/kit/capture.mjs", "--shots", "/out", "/job/telas.json", domain], timeoutMs: 300_000, memory: "2g", network: "bridge" });
  if (r.result?.ok !== true) throw new Error(`fotos do site falharam: ${r.result?.error ?? r.stderr.slice(-200)}`);
  return r.result.results.map((item) => ({ ...item, path: join(out, item.file) }));
}

/** GRAVAÇÃO REAL do site (receita da IA) → MP4 + posições medidas. Só o domínio da marca; falha = segue sem ela. */
export async function captureSite(dir, recipe) {
  const out = join(dir, "out");
  await mkdir(out, { recursive: true }); await own(out);
  await writeFile(join(dir, "receita.json"), JSON.stringify(recipe));
  const r = await isolatedRun({ name: "captura", mounts: [{ host: join(KIT_DIR, "capture.mjs"), at: "/kit/capture.mjs" }, { host: join(dir, "receita.json"), at: "/job/receita.json" }, { host: out, at: "/out", rw: true }], args: ["/kit/capture.mjs", "/out", "/job/receita.json", siteDomain(recipe.url)], timeoutMs: 240_000, memory: "2g", network: "bridge" });
  if (r.result?.ok !== true || !existsSync(join(out, "captura.mp4"))) throw new Error(`gravação do site falhou: ${r.result?.error ?? r.stderr.slice(-200)}`);
  const summary = JSON.parse(await readFile(join(out, "captura.json"), "utf8"));
  return { video: join(out, "captura.mp4"), capture: { url: summary.url, width: summary.width, height: summary.height, seconds: summary.seconds, stops: summary.stops, actions: summary.actions } };
}

/** Receita da IA (schema estrito, campos nulos) → receita do gravador. Puro, testado. */
export function recipeFromPlan(site, steps) {
  const ACTIONS = new Set(["goto", "wait", "mark", "scrollTo", "scrollBy", "type", "press", "click"]);
  const out = [];
  for (const s of (steps ?? []).slice(0, 16)) {
    if (!ACTIONS.has(s.action)) continue;
    const x = { action: s.action };
    if (s.action === "goto") { if (!s.url) continue; x.url = s.url; }
    if (s.action === "wait") x.ms = Math.max(200, Math.min(4000, Number(s.ms) || 800));
    if (s.action === "mark") { x.label = String(s.label ?? "momento").slice(0, 60); x.elements = Object.fromEntries((s.elements ?? []).slice(0, 8).filter((e) => e?.name && e?.text).map((e) => [String(e.name).replace(/[^\w-]/g, "_").slice(0, 30), { text: String(e.text).slice(0, 80) }])); }
    if (s.action === "scrollBy") x.px = Math.max(-2400, Math.min(2400, Number(s.px) || 400));
    if (["scrollTo", "click"].includes(s.action)) { if (!s.text && !s.selector) continue; if (s.text) x.text = String(s.text).slice(0, 80); if (s.selector) x.selector = String(s.selector).slice(0, 120); if (s.action === "scrollTo") x.ratio = 0.3; }
    if (s.action === "type") { if (!s.selector || !s.text) continue; x.selector = String(s.selector).slice(0, 120); x.text = String(s.text).slice(0, 60); }
    if (s.action === "press") { x.key = s.key === "Enter" ? "Enter" : "Enter"; if (s.selector) x.selector = String(s.selector).slice(0, 120); }
    out.push(x);
  }
  return { url: site, viewport: { width: 432, height: 936, scale: 2.5 }, timeoutMs: 180_000, steps: out };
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
export async function setupJob({ jobDir, brief, materials, ask, askEdit, askPlan, familySheet, judge, assess, voice = "pf_dora", voiceProfile, log = () => undefined, referenceImages = [] }) {
  await rm(jobDir, { recursive: true, force: true });
  const dirs = { in: join(jobDir, "in"), prep: join(jobDir, "prep"), kit: join(jobDir, "kit"), out: join(jobDir, "out"), speak: join(jobDir, "speak"), boards: join(jobDir, "storyboards") };
  for (const d of Object.values(dirs)) await mkdir(d, { recursive: true, mode: 0o755 });
  const ops = [];
  // 1) materiais (código confiável, contêiner isolado)
  const input = { materials: [] };
  for (const m of materials) { const file = `${m.id}${m.path.match(/\.[a-z0-9]+$/i)?.[0] ?? ""}`; await cp(m.path, join(dirs.in, file)); input.materials.push({ id: m.id, file, kind: m.kind, label: m.label, width: m.width, height: m.height, ...(m.capture ? { capture: m.capture } : {}), ...(m.group ? { group: m.group } : {}), ...(m.region ? { region: m.region } : {}) }); }
  await writeFile(join(dirs.in, "in.json"), JSON.stringify(input));
  await own(dirs.prep);
  const prep = await isolatedRun({ name: "prep", mounts: [{ host: dirs.in, at: "/job" }, { host: dirs.prep, at: "/out", rw: true }], args: ["dist/interfaces/worker/programmatic-tools.js", "prepare", "/job/in.json", "/out"], timeoutMs: 300_000 });
  ops.push({ step: "materiais", ms: prep.ms, ok: prep.result?.ok === true });
  if (prep.result?.ok !== true) return { blocked: { ok: false, blocked: { stage: "materiais", reason: prep.result?.error ?? prep.stderr.slice(-300) }, ops } };
  const prepared = JSON.parse(await readFile(join(dirs.prep, "prepared.json"), "utf8"));
  // 2) kit do job: biblioteca permitida + fontes + materiais preparados (montado SÓ LEITURA no render)
  await cp(join(KIT_DIR, "src"), join(dirs.kit, "src"), { recursive: true });
  await cp(join(KIT_DIR, "render.mjs"), join(dirs.kit, "render.mjs"));
  // Verificação objetiva do estúdio na refação (sem IA): kit antigo sem o arquivo = estúdio sem a verificação.
  if (existsSync(join(KIT_DIR, "check.mjs"))) await cp(join(KIT_DIR, "check.mjs"), join(dirs.kit, "check.mjs"));
  await mkdir(join(dirs.kit, "public", "fonts"), { recursive: true });
  for (const f of FONTS) await cp(join(FONTS_DIR, f), join(dirs.kit, "public", "fonts", f));
  await cp(join(dirs.prep, "public"), join(dirs.kit, "public"), { recursive: true });
  // Emojis 3D (Noto, Apache-2.0) do kit: disponíveis em public/emoji para a composição usar quando quiser.
  const emojis = existsSync(join(KIT_DIR, "emoji")) ? (await readdir(join(KIT_DIR, "emoji"))).filter((f) => f.endsWith(".png")) : [];
  if (emojis.length) { await mkdir(join(dirs.kit, "public", "emoji"), { recursive: true }); for (const f of emojis) await cp(join(KIT_DIR, "emoji", f), join(dirs.kit, "public", "emoji", f)); }
  const design = brief.brand.design ?? {};
  const kitBrand = { name: brief.brand.name, palette: brief.brand.palette, ...(brief.brand.site ? { site: brief.brand.site } : {}), ...(design.font ? { font: design.font } : {}), ...(design.ink ? { ink: design.ink } : {}), ...(design.paper ? { paper: design.paper } : {}), ...(design.accent ? { accent: design.accent } : {}) };
  await writeFile(join(dirs.kit, "src", "lib", "vorix", "materials.ts"), `// Materiais REAIS preparados para este job (gerado).\nexport const MATERIALS = ${JSON.stringify(prepared.materials, null, 1)} as const;\nexport const BRAND = ${JSON.stringify(kitBrand, null, 1)} as const;\n`);
  const thumbs = prepared.thumbs.map((t) => join(dirs.prep, "thumbs", t));
  const baseBrief = { ...brief, materials: prepared.materials, facts: [...brief.facts, ...prepared.materials.filter((m) => m.evidence).map((m) => `prova visual: ${m.evidence}`)] };
  // Competências do CONTEXTO (Skills extraídas + cartões Vorix) e catálogo visual das receitas.
  const skills = brief.skills ?? await skillPackFor(baseBrief).catch((e) => { log("competências indisponíveis", String(e?.message ?? e)); return undefined; });
  const catalogSheet = existsSync(CATALOG_SHEET) ? CATALOG_SHEET : undefined;
  const refs = referenceImages.filter((r) => r?.path && existsSync(r.path)).slice(0, 4);
  const fullBrief = { ...baseBrief, ...(process.env.VORIX_VIDEO_STUDIO === "on" ? { studio: true } : {}), ...(skills ? { skills: { text: skills.text, selected: skills.selected } } : {}), catalogSheet: Boolean(catalogSheet),
    ...(emojis.length ? { emojis: emojis.map((f) => f.replace(/\.png$/, "")) } : {}), ...(refs.length ? { referenceFrames: refs.map((r) => `${basename(r.path)} = ${r.label}`) } : {}) };
  // Dossiê da geração: prompts, saídas, prévias, críticas, correções e código (fica no job; o piloto publica).
  const dossier = join(jobDir, "dossie");
  await mkdir(dossier, { recursive: true });
  await writeFile(join(dossier, "00-briefing.json"), JSON.stringify({ brief: { ...fullBrief, skills: fullBrief.skills ? { selected: fullBrief.skills.selected, missing: skills?.missing } : undefined }, prepared }, null, 1));
  const writeTiming = async (times, seconds, beats = []) => { await writeFile(join(dirs.kit, "src", "lib", "vorix", "timing.ts"), timingModule(times, seconds, beats)); };
  const writeComposition = async (files) => {
    const video = join(dirs.kit, "src", "video");
    await rm(video, { recursive: true, force: true });
    for (const f of files) { const rel = compositionPath(f.path); if (!rel) throw new Error(`caminho não permitido: ${f.path}`); await mkdir(dirname(join(video, rel)), { recursive: true }); await writeFile(join(video, rel), f.content); }
  };
  // Ajustes medidos (sem IA) em vigor: gravados no kit a CADA render (lib/vorix/fit.ts); o orquestrador decide quais.
  let fits = [];
  const render = async (mode, frames = "") => {
    await writeFile(join(dirs.kit, "src", "lib", "vorix", "fit.ts"), fitModule(fits));
    await rm(dirs.out, { recursive: true, force: true }); await mkdir(dirs.out); await own(dirs.out);
    const r = await isolatedRun({ name: mode, mounts: [{ host: dirs.kit, at: "/kit" }, { host: dirs.out, at: "/out", rw: true }], args: ["/kit/render.mjs", mode, frames], env: { RENDER_CONCURRENCY: String(Math.max(1, Number(SANDBOX_CPUS) - 1)), OMP_NUM_THREADS: SANDBOX_CPUS }, memory: "5g", timeoutMs: mode === "final" ? 1_200_000 : 600_000 });
    ops.push({ step: `render ${mode}`, ms: r.ms, ok: r.result?.ok === true });
    if (!r.result) return { ok: false, kind: "infra", error: `contêiner sem resposta (código ${r.code}): ${r.stderr.slice(-600)}` };
    return r.result;
  };
  let previewN = 0, finalN = 0;
  const ports = {
    materialThumbs: thumbs,
    ...(catalogSheet ? { catalogSheet } : {}),
    log,
    setFits: (next) => { fits = [...(next ?? [])]; },
    // Referências VISUAIS vão junto das chamadas que CRIAM (direção e crítica); correções e juízes não precisam delas.
    ask: async (stage, prompt, images) => ask(stage, prompt, /^(direcao|critica)/.test(stage) ? [...(images ?? []), ...refs.map((r) => r.path)] : images),
    // EDIÇÃO PARCIAL da refação (schema do patch, uma chamada, sem imagens).
    ...(askEdit ? { askEdit: async (stage, prompt) => askEdit(stage, prompt) } : {}),
    ...(askPlan ? { askPlan: async (stage, prompt, images) => askPlan(stage, prompt, images) } : {}),
    ...(familySheet && existsSync(familySheet) ? { familySheet } : {}),
    record: async (name, data) => { await writeFile(join(dossier, `${name.replace(/[^\w.-]+/g, "-")}.json`), JSON.stringify(data, null, 1)); },
    renderPreview: async (files, frames, name, timing) => {
      await writeComposition(files);
      if (timing) await writeTiming(timing.times, timing.seconds, timing.beats ?? []);
      const r = await render("preview", frames.join(","));
      if (!r.ok) return r;
      previewN += 1;
      const sheet = join(dirs.boards, `${name || `previa-${previewN}`}.jpg`);
      await cp(join(dirs.out, "sheet.jpg"), sheet);
      await cp(sheet, join(dossier, `${name || `previa-${previewN}`}.jpg`)).catch(() => undefined);
      const layout = existsSync(join(dirs.out, "layout.json")) ? JSON.parse(await readFile(join(dirs.out, "layout.json"), "utf8")) : undefined;
      return { ok: true, sheet, ...(layout ? { layout } : {}) };
    },
    renderFinal: async (files, plan) => {
      await writeComposition(files);
      if (plan?.sceneTimes?.length) await writeTiming(plan.sceneTimes, plan.seconds, plan.beats ?? []);
      const r = await render("final");
      if (!r.ok) return r;
      finalN += 1;
      // Um arquivo por render: uma correção descartada nunca sobrescreve a melhor versão.
      const video = join(jobDir, `video-mudo-${finalN}.mp4`);
      await cp(join(dirs.out, "video.mp4"), video);
      const luma = JSON.parse(await readFile(join(dirs.out, "luma.json"), "utf8"));
      // Layout MEDIDO no DOM renderizado (raiz do kit). Ausente = revisão de layout "não medida" (nunca inventada).
      const layout = existsSync(join(dirs.out, "layout.json")) ? JSON.parse(await readFile(join(dirs.out, "layout.json"), "utf8")) : undefined;
      return { ok: true, video, luma, ...(layout ? { layout } : {}) };
    },
    narrate: async (voices) => ports.narrateWith(voices, voice),
    // ESTÚDIO: o Claude itera na composição atual (o kit já tem a composição e os tempos da última prévia).
    // Na REFAÇÃO o estúdio é o editor único: recebe o contexto em camadas e a configuração da verificação objetiva.
    ...(process.env.VORIX_VIDEO_STUDIO === "on" ? { studio: async ({ measured, words, seconds, redo, context, scenes, technical, times, baseline }) => {
      if (redo && context !== undefined) await writeFile(join(dirs.kit, "check.json"), JSON.stringify(studioCheckConfig({ seconds, times, scenes, baseline })));
      return studioSession({ jobDir, kitDir: dirs.kit, brief: fullBrief, measured, words, seconds, redo, context, scenes, technical, image: IMAGE, cpus: SANDBOX_CPUS, ops });
    } } : {}),
    // Juiz visual antes × depois (quem chama fornece a IA com o schema do juiz). Ausente = decide a medição.
    ...(judge ? { judge: async (stage, prompt, images) => judge(stage, prompt, images) } : {}),
    ...(assess ? { assess: async (stage, prompt, images) => assess(stage, prompt, images) } : {}),
    // TIMELINE DIRIGIDA: a locução é reposicionada dentro dos planos (contêiner isolado, mesma voz, só o tempo muda).
    respace: async (audio, placements, total) => {
      const dir = join(dirs.speak, `respace-${Date.now()}`), out = join(dir, "out");
      await mkdir(out, { recursive: true }); await own(out);
      await cp(audio, join(dir, "voice-in.wav"));
      await writeFile(join(dir, "in.json"), JSON.stringify({ voice: "voice-in.wav", placements, total }));
      const r = await isolatedRun({ name: "respace", mounts: [{ host: join(dir, "in.json"), at: "/job/in.json" }, { host: join(dir, "voice-in.wav"), at: "/job/voice-in.wav" }, { host: out, at: "/out", rw: true }], args: ["dist/interfaces/worker/programmatic-tools.js", "respace", "/job/in.json", "/out"], timeoutMs: 180_000 });
      ops.push({ step: "timeline dirigida", ms: r.ms, ok: r.result?.ok === true });
      if (r.result?.ok !== true) throw new Error(`reposição da locução falhou: ${r.result?.error ?? r.stderr.slice(-300)}`);
      return { audio: join(out, "voice.wav") };
    },
    narrateWith: async (voices, chosen) => {
      // VoxCPM2 (voz de locutor) quando a EMPRESA tem voz própria (registro brand-voices) ou o motor está ligado: grava as
      // tomadas num contêiner próprio; o worker alinha cada uma e fica a MELHOR pela medição. Sem voz da empresa e sem
      // VoxCPM2 = Kokoro. Com voz da empresa, nunca troca para outra voz (falha = erro registrado).
      const volume = await whisperVolume();
      if (!volume) throw new Error("cache do Whisper não encontrado (alinhamento da locução)");
      const align = async (tag, audio) => {
        const dir = join(dirs.speak, tag); const out = join(dir, "out");
        await mkdir(out, { recursive: true }); await own(out);
        await writeFile(join(dir, "in.json"), JSON.stringify({ voices, voice: chosen, ...(audio ? { audio: "vox.wav" } : {}) }));
        const r = await isolatedRun({ name: "voz", mounts: [{ host: join(dir, "in.json"), at: "/job/in.json" }, ...(audio ? [{ host: audio, at: "/job/vox.wav" }] : []), { host: out, at: "/out", rw: true }, { host: volume, at: "/data/whisper-cache" }], args: ["dist/interfaces/worker/programmatic-tools.js", "speak", "/job/in.json", "/out"], timeoutMs: 600_000 });
        ops.push({ step: `locução ${tag}`, ms: r.ms, ok: r.result?.ok === true });
        if (r.result?.ok !== true) return { error: r.result?.error ?? r.stderr.slice(-300) };
        const speech = JSON.parse(await readFile(join(out, "speech.json"), "utf8"));
        // Quebras dentro da frase MEDIDAS no áudio (silêncio fora da pontuação): a cobertura do Whisper não as vê.
        const silences = await measureSilences(join(out, "voice.wav"));
        const breaks = silences ? phraseBreaks(speech.words, silences) : undefined;
        return { audio: join(out, "voice.wav"), seconds: speech.seconds, words: speech.words, coverage: speech.coverage, heard: speech.heard, extra: extraWords(speech.heard, voices), ...(breaks ? { breaks } : {}) };
      };
      // TOMADAS ADAPTATIVAS: grava UMA tomada e mede; a próxima só é gravada se a medida não for boa o bastante (palavra do
      // roteiro perdida, som a mais e — com voz da empresa — ritmo/pausas fora da referência dela). Nada acelera a fala.
      const measured = [];
      const loaded = voiceProfile ? await voxcpmProfile(voiceProfile) : undefined;
      const text = speechText(voices.join(" "));
      // Metas de ritmo = REFERÊNCIA da empresa ajustada ao TEXTO (texto com poucas frases não tem como ter as pausas da
      // referência; nada é acelerado nem esticado — a meta só decide qual tomada fica e se a locução vai para avaliação).
      const profile = loaded ? { ...loaded, pace: paceFor(loaded.pace, text) } : undefined;
      if (profile || process.env.VORIX_VOICE_ENGINE === "voxcpm2") {
        const best = () => (profile ? bestNaturalTake(measured, profile.pace) : bestTake(measured));
        // Sem voz da empresa (sem referência de timbre) a prosódia do VoxCPM2 varia mais entre sementes: até 3 tomadas.
        for (const seed of voxcpmSeeds(profile?.maxTakes ?? Math.max(3, Number(process.env.VORIX_VOXCPM_TAKES ?? 2)))) {
          const [take] = await voxcpmTakes(dirs.speak, text, chosen, ops, [seed], profile);
          if (!take) continue;
          const m = await align(`tomada-${measured.length + 1}`, take.path);
          if (!m.error) measured.push({ ...m, seed: take.seed, natural: speechMeasures(m.words, m.heard, text) });
          if (measured.length && goodTake(best()) && (!best().breaks || fluentTake(best().breaks)) && (!profile || naturalOk(best().natural, profile.pace))) break;
        }
      }
      if (measured.length) {
        const pick = profile ? bestNaturalTake(measured, profile.pace) : bestTake(measured);
        ops.push({ step: "melhor tomada", outcome: `semente ${pick.seed}`, detail: measured.map((m) => `${m.seed}: cobertura ${Math.round((m.coverage ?? 0) * 100)}%, ${m.extra ?? 0} palavra(s) a mais, ${Number(m.seconds).toFixed(1)}s, ${describeNatural(m.natural)}, ${describeBreaks(m.breaks)}`).join(" | ") });
        const hold = narrationHold(pick, profile);
        if (hold) ops.push({ step: "naturalidade", outcome: "RETIDA para avaliação humana", detail: hold });
        return { audio: pick.audio, seconds: pick.seconds, words: pick.words, coverage: pick.coverage, ...voxcpmEngine(profile?.ref, profile?.style), ...(pick.natural ? { natural: pick.natural } : {}), ...(hold ? { hold } : {}), ...(pick.breaks ? { breaks: pick.breaks } : {}), takes: measured.length };
      }
      if (profile) throw new Error("locução VoxCPM2 com a voz da empresa falhou (não troca para outra voz)");
      const k = await align("kokoro");
      if (k.error) throw new Error(`locução falhou: ${k.error}`);
      return k;
    },

  };
  // Limpeza: só ficam o vídeo, a voz, as pranchas, o dossiê e o relatório (o kit e as saídas intermediárias saem).
  const cleanup = async () => { await rm(dirs.kit, { recursive: true, force: true }); await rm(dirs.out, { recursive: true, force: true }); await rm(dirs.in, { recursive: true, force: true }); };
  return { dirs, ops, ports, fullBrief, prepared, cleanup, dossier, skills };
}

/**
 * Produz o vídeo de UMA ideia: materiais → orquestrador (storyboard, crítica, locução, animação) → MP4 mudo + voz.
 * materials: [{ id, path (arquivo local), kind: image|product|logo|screen_recording, label, width?, height?, capture? }]
 * ask(stage, prompt, imagePaths) → { output, usage } (Codex do piloto, schema programmaticSchema).
 */
export async function produceIdeaVideo(input) {
  const job = await setupJob(input);
  if (job.blocked) return job.blocked;
  const result = await produceProgrammaticVideo(job.fullBrief, job.ports, { measuredCorrections: input.measuredCorrections ?? 1, ...(input.assessCorrection === false ? { assessCorrection: false } : {}), ...(input.family ? { family: input.family } : {}) });
  // Elo 1 da trava: bytes do render produzido a partir do código julgado (o mesmo run, antes de qualquer correção externa).
  if (result.ok && result.evaluation) result.evaluation = { ...result.evaluation, renderSha: await fileSha(result.video) };
  // A correção por achados EXTERNOS (revisão editorial) volta à mesma etapa, no mesmo kit: o job fica aberto até close().
  const correct = async ({ findings, round, origin, files, copy, sceneTimes, narration }) => {
    const r = await correctProgrammaticVideo({ brief: { ...job.fullBrief, seconds: result.seconds ?? job.fullBrief.seconds }, files, copy, sceneTimes, ...(narration ? { narration } : {}), findings, round, origin }, job.ports);
    if (!r.ok) return r;
    const video = join(input.jobDir, `video-mudo-correcao-${round}.mp4`);
    await cp(r.video, video);
    return { ...r, video };
  };
  return { ...result, ops: job.ops, prepared: { materials: job.prepared.materials, notes: job.prepared.notes }, brief: job.fullBrief, dossier: job.dossier, skillPack: job.skills ? { selected: job.skills.selected, missing: job.skills.missing } : undefined, correct, close: job.cleanup };
}

/**
 * REFAÇÃO por motivo (programático): reaproveita materiais (mesmas fontes → mesmo preparo), código, locução e render
 * da versão anterior; refaz só a etapa responsável (ver programmatic-redo.ts). previousMp4 = MP4 da fila (render mudo +
 * locução crua), separado num contêiner isolado. Não publica nada: a nova versão segue para a aprovação como sempre.
 */
export async function redoIdeaVideo({ jobDir, brief, materials, ask, askEdit, previous, previousMp4, reason, voiceProfile, log = () => undefined }) {
  const voice = previous.audio?.voice ?? previous.narration?.voice ?? "pf_dora";
  const job = await setupJob({ jobDir, brief, materials, ask, askEdit, voice, voiceProfile, log });
  if (job.blocked) return job.blocked;
  const split = join(jobDir, "anterior"), out = join(split, "out");
  await mkdir(out, { recursive: true }); await own(out);
  await cp(previousMp4, join(split, "anterior.mp4"));
  await writeFile(join(split, "in.json"), JSON.stringify({ video: "anterior.mp4" }));
  const r = await isolatedRun({ name: "separa", mounts: [{ host: join(split, "in.json"), at: "/job/in.json" }, { host: join(split, "anterior.mp4"), at: "/job/anterior.mp4" }, { host: out, at: "/out", rw: true }], args: ["dist/interfaces/worker/programmatic-tools.js", "split", "/job/in.json", "/out"], timeoutMs: 180_000 });
  if (r.result?.ok !== true) return { ok: false, blocked: { stage: "anterior", reason: `não foi possível separar a versão anterior: ${r.result?.error ?? r.stderr.slice(-300)}` }, ops: job.ops };
  const prevNarration = previous.narration && r.result.voice ? { audio: join(out, "voice.wav"), seconds: previous.narration.seconds, words: previous.narration.words, coverage: previous.narration.coverage, script: previous.narration.script, ...(previous.narration.natural ? { natural: previous.narration.natural } : {}), ...(previous.narration.hold ? { hold: previous.narration.hold } : {}) } : undefined;
  const result = await redoProgrammaticVideo({
    brief: job.fullBrief, reason,
    prev: { files: previous.code, copy: previous.fullCopy ?? previous.copy, ...(prevNarration ? { narration: prevNarration } : {}), ...(previous.sceneTimes ? { sceneTimes: previous.sceneTimes } : {}), seconds: previous.seconds, video: join(out, "video.mp4"), voice, ...(previous.fits?.length ? { fits: previous.fits } : {}),
      // Contexto indispensável (camadas): problemas medidos da versão anterior, conceito da direção, pedidos anteriores.
      ...redoPrevContext(previous) },
  }, job.ports);
  await job.cleanup();
  return { ...result, ops: job.ops, prepared: { materials: job.prepared.materials, notes: job.prepared.notes } };
}

/** Resumo da edição para o rastro da versão (puro): o diff completo fica no rascunho (`programmatic.redo.edit.patch`). */
export function editTrace(edit) {
  const st = edit?.stats;
  return [edit?.why, st ? `${st.files} arquivo(s), +${st.added}/−${st.removed} linhas` : null, `renders ${edit?.renders ?? 0}`, edit?.context ? `contexto ${edit.context}` : null, edit?.justification ? `justificativa: ${edit.justification}` : null].filter(Boolean).join(" · ").slice(0, 400);
}

/** Configuração da verificação objetiva do estúdio (puro, testado): grade de 0,5 s, cenas e linha de base. */
export function studioCheckConfig({ seconds, times, scenes = [], baseline }) {
  const frames = [];
  const step = Math.max(0.5, seconds / 40);
  for (let t = 0.25; t < seconds - 0.05 && frames.length < 40; t += step) frames.push(Math.round(t * 30));
  return { frames, scenes: (times?.length ? times : [{ start: 0, end: seconds }]).map((t) => ({ start: t.start, end: t.end })), focus: scenes, ...(Number.isFinite(baseline) ? { baseline } : {}) };
}

/** Contexto da versão anterior para a refação (puro, testado): problemas medidos, conceito da direção e pedidos anteriores. */
export function redoPrevContext(previous) {
  const problems = (previous.review?.problems ?? []).map((p) => String(p).slice(0, 200)).slice(0, 8);
  const direction = typeof previous.direction?.concept === "string" ? previous.direction.concept.slice(0, 400) : undefined;
  const history = [...(previous.redo?.history ?? []), ...(previous.redo?.reason && !(previous.redo?.history ?? []).includes(previous.redo.reason) ? [previous.redo.reason] : [])].map((h) => String(h).slice(0, 300)).slice(-3);
  return { ...(problems.length ? { problems } : {}), ...(direction ? { direction } : {}), ...(history.length ? { history } : {}) };
}

/**
 * Locução que NÃO atende aos requisitos mínimos fica RETIDA (sem publicação automática até a avaliação humana): palavra do
 * roteiro perdida/trocada (cobertura < 97% ou som a mais) ou, com voz da empresa, ritmo/pausas fora da referência dela.
 * Puro (testado). null = dentro dos requisitos.
 */
export function narrationHold(pick, profile) {
  const why = [];
  if (Number.isFinite(pick?.coverage) && pick.coverage < 0.97) why.push(`cobertura do roteiro ${Math.round(pick.coverage * 100)}%`);
  if ((pick?.extra ?? 0) > 0) why.push(`${pick.extra} palavra(s) a mais`);
  if (pick?.breaks && !fluentTake(pick.breaks)) why.push(`voz cortando dentro da frase: ${describeBreaks(pick.breaks)}`);
  if (profile?.pace && pick?.natural && !naturalOk(pick.natural, profile.pace)) why.push(`naturalidade fora da referência da empresa: ${describeNatural(pick.natural)} × meta ${profile.pace.syllablesPerSecond} síl/s, pausas ${Math.round(profile.pace.pauseShare * 100)}%`);
  return why.length ? `${why.join("; ")} (nada foi acelerado; aguarda avaliação humana)` : null;
}

// Mesmo algoritmo de `audioSha` (publication-guard.ts) — o teste confere que os dois dão o mesmo hash.
const canonical = (v) => v === undefined || v === null ? "null" : Array.isArray(v) ? `[${v.map(canonical).join(",")}]` : typeof v === "object" ? `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}` : JSON.stringify(v);
export const audioShaOf = (p) => createHash("sha256").update(canonical({ audio: p.audio ?? null, narration: p.narration ? { script: p.narration.script ?? "", voice: p.narration.voice ?? "", engine: p.narration.engine ?? "", model: p.narration.model ?? "" } : null })).digest("hex");
/** Motor e versão do modelo de voz que o worker usa hoje (speakScript → Kokoro). Entram na identidade do áudio. */
export const NARRATION_ENGINE = { engine: "kokoro", model: "kokoro-v1.0.onnx+voices-v1.0/kokoro-onnx-0.6.1" };
export const VOXCPM_ENGINE = { engine: "voxcpm2", model: "openbmb/VoxCPM2 (cpu, fp32)" };
const VOXCPM_IMAGE = "vorix-voz:voxcpm2";
const VOXCPM_MODEL = "/opt/vorix-voz/modelo";

/**
 * Uma tomada VoxCPM2 do texto inteiro (prosódia contínua) num contêiner SEM rede, só leitura, sem segredos, com teto
 * de memória (a reserva em disco cobre o pico ao carregar o modelo). Devolve o caminho do WAV ou undefined (falhou).
 */
export async function voxcpmTakes(dir, text, voice, ops = [], seeds = voxcpmSeeds(), profile) {
  const work = join(dir, "voxcpm"); const out = join(work, "out");
  try {
    const ref = profile?.ref;
    await mkdir(out, { recursive: true }); await own(out);
    await writeFile(join(work, "in.json"), JSON.stringify(voxcpmJob(text, voice, seeds, profile)));
    const id = `vorix-sbx-voxcpm-${Date.now()}`;
    const t0 = Date.now();
    const r = await exec("timeout", ["2400", "docker", "run", "--rm", "--name", id, "--network", "none", "--read-only", "--tmpfs", "/tmp:rw,size=1g",
      "--cpus", "6", "--memory", "11g", "--memory-swap", "16g", "--pids-limit", "256", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
      "--user", `${UID}:${UID}`, "-e", "HOME=/tmp", "-e", "OMP_NUM_THREADS=6", "-e", "HF_HUB_OFFLINE=1", "-v", `${VOXCPM_MODEL}:/modelo:ro`, "-v", `${join(work, "in.json")}:/job/in.json:ro`, ...(ref ? ["-v", `${ref.path}:/job/ref.wav:ro`] : []), "-v", `${out}:/out:rw`,
      VOXCPM_IMAGE, "/job/in.json"], { timeoutMs: 2_460_000 });
    await exec("docker", ["rm", "-f", id], { timeoutMs: 30_000 });
    const result = lastJson(r.stdout);
    const takes = (result?.takes ?? []).map((t) => ({ ...t, path: join(out, t.file) })).filter((t) => existsSync(t.path));
    ops.push({ step: "locução VoxCPM2", ms: Date.now() - t0, ok: takes.length > 0, ...(ref ? { reference: `voz fixa ${ref.sha.slice(0, 12)}` } : {}), ...(result?.ok ? { loadS: result.loadS, takes: takes.map((t) => `${t.seed}: ${t.seconds}s em ${t.genS}s`).join(", ") } : { detail: (result?.error ?? r.stderr.slice(-300)) }) });
    return takes;
  } catch (error) {
    ops.push({ step: "locução VoxCPM2", ok: false, detail: String(error?.message ?? error).slice(0, 300) });
    return [];
  }
}
/** Pedido ao contêiner VoxCPM2 (puro): com voz da empresa vão a referência de timbre, o estilo e a expressividade dela. */
export const voxcpmJob = (text, voice, seeds, profile) => ({ text, voice: voice ?? "", seeds, steps: 12, dtype: "float32", ...(profile?.ref ? { reference: "/job/ref.wav" } : {}), ...(profile?.style ? { style: profile.style } : {}), ...(profile?.cfg ? { cfg: profile.cfg } : {}) });
/**
 * VOZ DA EMPRESA (11/12/2026): referência = WAV da locução sintética aprovada da PRÓPRIA marca (registro por workspace,
 * brand-voice.mjs). Ausente ou alterada = erro (nunca outra voz em silêncio). Não existe voz global.
 */
export async function voxcpmReference(path, sha256) {
  if (!path) return undefined;
  if (!existsSync(path)) throw new Error(`voz fixa da empresa não encontrada: ${path}`);
  const sha = createHash("sha256").update(await readFile(path)).digest("hex");
  if (sha256 && sha !== sha256) throw new Error("referência de voz da empresa alterada (sha256 não confere)");
  return { path, sha };
}
/** Perfil de voz da empresa (registro validado) → referência conferida + estilo, expressividade, ritmo e tomadas. */
export async function voxcpmProfile(p) {
  const ref = await voxcpmReference(p.reference?.file, p.reference?.sha256);
  if (!ref) throw new Error("voz da empresa sem referência");
  return { ref, ...(p.style ? { style: p.style } : {}), cfg: p.cfg ?? 2, pace: p.pace, maxTakes: p.maxTakes ?? 2 };
}
/** Identidade do modelo de voz na versão: referência e estilo entram (outra referência/estilo = outro áudio). */
export const voxcpmEngine = (ref, style) => ref ? { ...VOXCPM_ENGINE, model: `${VOXCPM_ENGINE.model} + voz fixa ${ref.sha.slice(0, 12)}${style ? ` + estilo ${createHash("sha256").update(style).digest("hex").slice(0, 8)}` : ""}` } : VOXCPM_ENGINE;
/** Tomadas por vídeo (padrão 2: em fp32 cabem no tempo que 1 tomada levava em bf16). VORIX_VOXCPM_TAKES=1..4. */
export const voxcpmSeeds = (n = Number(process.env.VORIX_VOXCPM_TAKES ?? 2)) => [51, 13, 5, 29].slice(0, Math.max(1, Math.min(4, Number.isFinite(n) ? n : 2)));
/** Tomada boa o bastante para não gravar outra: o roteiro ouvido quase inteiro e no máximo 1 palavra a mais. */
export const goodTake = (take) => Boolean(take) && (take.coverage ?? 0) >= 0.97 && (take.extra ?? 0) <= 1;
/** Melhor tomada pela MEDIÇÃO (Whisper): mais palavras do roteiro ouvidas certas; empate = menos som a mais, depois a mais curta. */
export const bestTake = (measured) => [...measured].sort((a, b) => (b.coverage ?? 0) - (a.coverage ?? 0) || (a.extra ?? 0) - (b.extra ?? 0) || breakWeight(a.breaks) - breakWeight(b.breaks) || a.seconds - b.seconds)[0];
/** Quebras dentro da frase de uma tomada, para o registro. */
export const describeBreaks = (breaks) => (!breaks ? "quebras não medidas" : breaks.length ? `${breaks.length} quebra(s) na frase (${breaks.map((b) => `"${b.between}" ${b.seconds}s`).join(", ")})` : "sem quebras na frase");
/** Silêncios medidos no WAV (ffmpeg da imagem do worker, contêiner sem rede). undefined = não medido. */
export async function measureSilences(path) {
  const r = await exec("docker", ["run", "--rm", "--network", "none", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--memory", "512m", "-v", `${path}:/a.wav:ro`, "--entrypoint", "/opt/vorix/ffmpeg/ffmpeg", IMAGE, "-hide_banner", "-nostdin", "-i", "/a.wav", "-af", "silencedetect=n=-45dB:d=0.06", "-f", "null", "-"], { timeoutMs: 120_000 });
  return r.code === 0 ? parseSilences(r.stderr) : undefined;
}
/**
 * Som a MAIS na tomada (03/12/2026): o VoxCPM2 às vezes solta um resíduo entre frases (no comercial do terminal foi
 * removido à mão em 3,04–3,42 s). O Whisper o escreve como palavras que o roteiro não tem: quanto mais, pior a tomada.
 */
export const extraWords = (heard, voices) => Math.max(0, String(heard ?? "").split(/\s+/).filter(Boolean).length - voices.join(" ").split(/\s+/).filter(Boolean).length);

/**
 * Variante irmã de cada efeito (mantida como utilitário; o worker 525552ae já aceita efeitos repetidos). Puro, testado.
 */
const SFX_SIBLINGS = { tick: ["soft_click", "click"], click: ["soft_click", "tick"], soft_click: ["click", "tick"], pop: ["click", "soft_click"], impact: ["impact_soft"], impact_soft: ["impact"], whoosh: ["whoosh_soft"], whoosh_soft: ["whoosh"], reveal: ["shimmer"], shimmer: ["reveal"], riser: [] };
export function uniqueSfxKinds(events) {
  const used = new Set();
  return events.flatMap((e) => {
    const kind = [e.kind, ...(SFX_SIBLINGS[e.kind] ?? [])].find((k) => !used.has(k));
    if (!kind) return [];
    used.add(kind);
    return [{ ...e, kind }];
  });
}

/** Efeitos da versão: os da IA (ancorados no plano, resolvidos nos tempos finais) + os do modo plano (já absolutos). */
export function versionSfx(result) {
  const fromAi = resolveSfx(result.sfxCues, result.sceneTimes, result.seconds);
  // O worker no ar (525552ae) gera cada tipo uma vez: a IA pode repetir o mesmo efeito livremente.
  return [...fromAi, ...(result.sfx ?? []).filter((e) => !fromAi.some((x) => Math.abs(x.at - e.at) < 0.25))].sort((a, b) => a.at - b.at).slice(0, 12);
}

export async function fileSha(path) { return createHash("sha256").update(await readFile(path)).digest("hex"); }

export async function listFiles(dir) { return existsSync(dir) ? readdir(dir) : []; }

/** MP4 final para a fila: vídeo mudo + voz crua como faixa (contêiner confiável e isolado). */
export async function packageForQueue(jobDir, result) {
  const dir = join(jobDir, "pacote"), out = join(dir, "out");
  await rm(dir, { recursive: true, force: true }); await mkdir(out, { recursive: true }); await own(out);
  await cp(result.video, join(dir, "video.mp4"));
  // Elo 2: o pacote só herda o veredito se o vídeo empacotado é o render julgado (conferido nos bytes copiados).
  result.packagedRenderSha = await fileSha(join(dir, "video.mp4"));
  if (result.narration) await cp(result.narration.audio, join(dir, "voice.wav"));
  await writeFile(join(dir, "in.json"), JSON.stringify({ video: "video.mp4", ...(result.narration ? { voice: "voice.wav" } : {}) }));
  const r = await isolatedRun({ name: "pacote", mounts: [{ host: join(dir, "in.json"), at: "/job/in.json" }, { host: join(dir, "video.mp4"), at: "/job/video.mp4" }, ...(result.narration ? [{ host: join(dir, "voice.wav"), at: "/job/voice.wav" }] : []), { host: out, at: "/out", rw: true }], args: ["dist/interfaces/worker/programmatic-tools.js", "mux", "/job/in.json", "/out"], timeoutMs: 180_000 });
  if (r.result?.ok !== true) throw new Error(`empacotamento falhou: ${r.result?.error ?? r.stderr.slice(-300)}`);
  return join(out, "programatico.mp4");
}

/**
 * JULGAMENTO HERDADO NA CORREÇÃO (12/12/2026). A correção pelo controle técnico/revisão é OUTRO código: o veredito
 * anterior não pode ser reaproveitado às cegas (a trava compara o hash do código). Aqui o veredito é herdado de forma
 * EXPLÍCITA — base "julgamento herdado" — com os hashes do NOVO código e render e os indicadores criativos medidos de
 * novo (sem IA): indicador grave na versão corrigida = não publicável. Sem veredito anterior, nada é herdado.
 */
export async function inheritEvaluation(prev, next, indicatorsFor, origin = "correção") {
  const ev = prev?.evaluation;
  if (!ev || !next?.code?.length || !next.video) return undefined;
  const { codeSha } = await lib("publication-guard.js");
  const ind = typeof indicatorsFor === "function" ? indicatorsFor(next.code) : undefined;
  const severe = Boolean(ind?.severe);
  return {
    publishable: ev.publishable === true && !severe, minLayer: severe ? Math.min(ev.minLayer ?? 2, 2) : ev.minLayer,
    reasons: [...(ev.reasons ?? []), ...(severe ? ind.findings : [])],
    basis: `julgamento herdado (${origin})${ev.basis ? ` · ${ev.basis}` : ""}`,
    codeSha: codeSha(next.code, next.sceneTimes ?? []), renderSha: await fileSha(next.video),
    ...(ind ? { indicators: ind } : {}),
  };
}

/** Veredito com a cadeia de hashes: código julgado, render julgado, fonte enviada (só se empacotada DO render julgado)
 * e o áudio declarado desta versão. Elo faltando = a trava bloqueia (nunca libera por omissão). */
export function verdictFor(result, audioPart, sourceSha) {
  const ev = result.evaluation;
  const fromJudged = Boolean(ev.renderSha) && result.packagedRenderSha === ev.renderSha;
  return {
    publishable: ev.publishable, minLayer: ev.minLayer, reasons: (ev.reasons ?? []).slice(0, 4).map((x) => String(x).slice(0, 240)),
    ...(ev.basis ? { basis: String(ev.basis).slice(0, 160) } : {}),
    ...(ev.codeSha ? { codeSha: ev.codeSha } : {}), ...(ev.renderSha ? { renderSha: ev.renderSha } : {}),
    ...(fromJudged && typeof sourceSha === "string" ? { sourceSha } : {}),
    audioSha: audioShaOf(audioPart),
  };
}

/** Pacote `draft.programmatic` que o worker fecha (áudio + Quality Gate). Só dados medidos/declarados. */
export function programmaticDraft(result, { audio, voice, redo, extra, sourceSha }) {
  const critique = (result.critique ? String(result.critique).slice(0, 1500) : undefined) ?? /CRÍTICA:([\s\S]{0,600})/.exec(result.rationale ?? "")?.[1]?.trim();
  return {
    schemaVersion: 1, strategy: "programmatic", rationale: String(result.copy?.benefit ?? "composição programática").slice(0, 900), scenes: [], captions: false,
    music: audio.music.mode === "none" ? "none" : "present", logo: "none", warnings: (result.notes ?? []).map((n) => String(n).slice(0, 240)).slice(0, 10),
    usage: { calls: result.usage.calls, inputTokens: result.usage.inputTokens, cachedInputTokens: result.usage.cachedInputTokens, outputTokens: result.usage.outputTokens, aiMs: result.usage.aiMs, model: result.usage.model ?? AI_MODEL },
    programmatic: {
      v: 1, seconds: result.seconds, audio: { narration: Boolean(result.narration), voice, music: audio.music, ...(audio.musicGainDb !== undefined ? { musicGainDb: audio.musicGainDb } : {}), ...(audio.sfx?.length ? { sfx: audio.sfx } : {}) },
      ...(result.narration ? { narration: { script: result.narration.script, seconds: result.narration.seconds, words: result.narration.words, coverage: result.narration.coverage ?? 0, voice, engine: result.narration.engine ?? NARRATION_ENGINE.engine, model: result.narration.model ?? NARRATION_ENGINE.model, ...(result.narration.natural ? { natural: result.narration.natural } : {}), ...(result.narration.hold ? { hold: result.narration.hold } : {}) } } : {}),
      ...(result.sfxCues?.length ? { sfxCues: result.sfxCues } : {}),
      sceneTimes: result.sceneTimes, transitions: { dips: result.transitions.dips, measured: result.transitions.measured, ...(result.transitions.longestStill ? { longestStill: result.transitions.longestStill } : {}) },
      ...(result.review ? { review: result.review } : {}),
      ...(result.copyCheck ? { copyCheck: result.copyCheck } : {}),
      copy: { hook: result.copy.hook, cta: result.copy.cta, scenes: result.copy.scenes }, ...(critique ? { critique } : {}),
      notes: result.notes, usage: result.usage, materials: (result.prepared?.materials ?? []).map((m) => ({ file: m.file, kind: m.kind, ...(m.evidence ? { evidence: m.evidence } : {}) })),
      // Para a REFAÇÃO reaproveitar (sem refazer storyboard/crítica): código, copy completa e o briefing com as FONTES.
      code: result.code, fullCopy: result.copy,
      // Ajustes medidos (sem IA) do render julgado: a refação parte deles enquanto o código for o mesmo.
      ...(result.fits?.length ? { fits: result.fits } : {}),
      ...(result.layoutFit ? { layoutFit: result.layoutFit } : {}),
      // Veredito ABSOLUTO (com o hash do código julgado): sem ele — ou com outro código — nada é agendado sozinho.
      ...(result.evaluation ? { evaluation: verdictFor(result, { audio: { narration: Boolean(result.narration), voice, music: audio.music, ...(audio.musicGainDb !== undefined ? { musicGainDb: audio.musicGainDb } : {}), ...(audio.sfx?.length ? { sfx: audio.sfx } : {}) }, narration: result.narration ? { script: result.narration.script, voice, engine: result.narration.engine ?? NARRATION_ENGINE.engine, model: result.narration.model ?? NARRATION_ENGINE.model } : null }, sourceSha) } : {}),
      // Indicadores criativos medidos (sem IA) e a MUDANÇA DE CONCEITO declarada pelo estúdio (revalidação humana).
      ...(result.indicators ? { indicators: { shots: result.indicators.shots, seconds: result.indicators.seconds, findings: result.indicators.findings, severe: result.indicators.severe } } : {}),
      ...(result.conceptChange ? { conceptChange: String(result.conceptChange).slice(0, 600) } : {}),
      ...(redo ? { brief: redo.brief, sources: redo.sources } : {}),
      // EVIDÊNCIA da execução: direção plano a plano, componentes importados × executados, competências entregues e
      // declaradas, conceito do Diretor Criativo, música (quem decidiu), correções e o dossiê no storage da empresa.
      ...(result.direction ? { direction: result.direction } : {}),
      ...(result.components ? { components: result.components } : {}),
      ...(result.executed ? { executed: result.executed } : {}),
      ...(result.skillsApplied ? { skillsApplied: result.skillsApplied } : {}),
      ...(result.corrections ? { corrections: result.corrections } : {}),
      ...(result.music ? { musicChoice: result.music } : {}),
      ...(extra?.concept ? { concept: extra.concept } : {}),
      ...(extra?.music ? { musicDecision: { decidedBy: extra.music.decidedBy, reason: extra.music.reason } } : {}),
      ...(extra?.skills ? { skills: extra.skills } : {}),
      ...(extra?.internal ? { internal: extra.internal } : {}),
      ...(extra?.missing?.length ? { missing: extra.missing } : {}),
      ...(extra?.dossier ? { dossier: extra.dossier } : {}),
    },
  };
}

/** Aplica a mudança de música interpretada sobre a escolha anterior (puro, testado). */
export function applyMusicChange(prevAudio, change) {
  const music = { ...(prevAudio.music ?? { mode: "auto" }) };
  let musicGainDb = prevAudio.musicGainDb;
  if (change?.mode === "none") return { ...prevAudio, music: { mode: "none" } };
  if (change?.mode) { for (const k of Object.keys(music)) delete music[k]; music.mode = change.mode; if (change.mood) music.mood = change.mood; }
  if (change?.gainDeltaDb !== undefined) musicGainDb = Math.max(-12, Math.min(6, (musicGainDb ?? (prevAudio.narration ? -4 : 0)) + change.gainDeltaDb));
  return { ...prevAudio, music, ...(musicGainDb !== undefined ? { musicGainDb } : {}) };
}

/**
 * Rascunho da NOVA versão na refação: parte do pacote anterior (histórico preservado na fila: a versão anterior fica)
 * e troca só o que a refação mudou. Puro (testado).
 */
// MOTIVO DA REFAÇÃO SEM CORTE SILENCIOSO (12/12/2026). O motivo integral fica no registro da refação
// (publication_redo_requests), no rascunho (draft.programmatic.redo.reason, até 12.000 caracteres) e vai inteiro ao
// editor. Só o RÓTULO da versão de vídeo tem limite técnico do serviço (1.500 caracteres): acima dele, o rótulo diz
// explicitamente que foi encurtado e onde está o texto inteiro.
export function versionReason(reason, limit = 1500) {
  const full = `Refação pedida pelo cliente: ${String(reason ?? "")}`;
  if (full.length <= limit) return full;
  const note = ` [motivo encurtado no rótulo da versão: ${String(reason).length} caracteres no original — íntegro no registro da refação]`;
  return `${full.slice(0, limit - note.length)}${note}`;
}

export function redoDraft(previousDraft, redo, reason) {
  const prev = previousDraft.programmatic;
  let audio = applyMusicChange(prev.audio, redo.music);
  // Efeitos da IA acompanham os tempos da NOVA versão (ancorados no plano); sem pistas, mantém os anteriores.
  if (prev.sfxCues?.length) { const sfx = resolveSfx(prev.sfxCues, redo.sceneTimes ?? prev.sceneTimes, redo.seconds ?? prev.seconds); audio = { ...audio, ...(sfx.length ? { sfx } : {}) }; if (!sfx.length) delete audio.sfx; }
  if (redo.narrationOff) audio = { ...audio, narration: false };
  if (redo.voice) audio = { ...audio, voice: redo.voice };
  const narration = redo.narrationOff ? undefined : redo.narration ? { script: redo.narration.script, seconds: redo.narration.seconds, words: redo.narration.words, coverage: redo.narration.coverage ?? prev.narration?.coverage ?? 0, voice: redo.voice ?? prev.narration?.voice,
    ...(redo.narration.engine ? { engine: redo.narration.engine, model: redo.narration.model } : prev.narration?.engine ? { engine: prev.narration.engine, model: prev.narration.model } : {}),
    ...(redo.narration.natural ? { natural: redo.narration.natural } : {}), ...(redo.narration.hold ? { hold: redo.narration.hold } : {}) } : prev.narration;
  // A refação NUNCA herda o veredito nem o fechamento da versão anterior: é outra versão, sem julgamento próprio.
  const { narration: _n, evaluation: _e, finish: _f, fits: _fits, layoutFit: _lf, ...rest } = prev;
  const fits = redo.fits ?? prev.fits ?? [];
  return {
    ...previousDraft,
    warnings: (redo.notes ?? []).map((n) => String(n).slice(0, 240)).slice(0, 10),
    usage: { calls: redo.usage.calls, inputTokens: redo.usage.inputTokens, cachedInputTokens: redo.usage.cachedInputTokens, outputTokens: redo.usage.outputTokens, aiMs: redo.usage.aiMs, model: AI_MODEL },
    music: audio.music.mode === "none" ? "none" : "present",
    programmatic: {
      ...rest, audio, ...(narration ? { narration } : {}),
      seconds: redo.seconds, sceneTimes: redo.sceneTimes ?? prev.sceneTimes, code: redo.code, fullCopy: redo.copy, ...(fits.length ? { fits } : {}), ...(redo.layoutFit ? { layoutFit: redo.layoutFit } : {}),
      copy: { hook: redo.copy.hook, cta: redo.copy.cta, scenes: redo.copy.scenes },
      ...(redo.kind === "rerender" ? { transitions: { dips: redo.transitions?.dips ?? [], measured: redo.transitions?.measured ?? false }, ...(redo.review ? { review: redo.review } : {}), ...(redo.copyCheck ? { copyCheck: redo.copyCheck } : {}) } : {}),
      usage: redo.usage, notes: redo.notes,
      redo: { reason: String(reason).slice(0, 12000), reasonChars: String(reason).length, kind: redo.kind, targets: redo.classification.targets, scenes: redo.classification.scenes, steps: redo.steps, reused: redo.plan.reuse,
        // Pedidos anteriores (contexto indispensável da próxima refação) e o REGISTRO DA EDIÇÃO: modo, editor, justificativa,
        // arquivos/linhas alterados, trechos (diff), contexto enviado, renders e motivo de encerramento.
        history: [...(prev.redo?.history ?? []), ...(prev.redo?.reason ? [prev.redo.reason] : [])].filter((h, i, all) => all.indexOf(h) === i).slice(-4),
        ...(redo.edit ? { edit: redo.edit } : {}) },
    },
  };
}
