// PROVA ANTECIPADA DO MOTOR NOVO (F1/F2) — executa `produceStageVideo` (o MESMO orquestrador do worker) a partir de
// uma PAUTA REAL do Bolsão e dos materiais reais da marca, sem ajuste manual por caso:
//   ideia → estratégia e copy (Codex) → direção por camadas (Codex, 3 conceitos, escolha autônoma) → voz em bloco
//   → validação → linha do tempo pela fala → encaixe → Spot/Remotion → trilha composta → master.
// O Codex é o da conta do piloto (servidor, `codex exec`, só leitura, schema estrito) e o consumo REAL (tokens do
// `turn.completed`) vai para o dossiê. Nada é publicado; não usa API paga; não toca a produção.
//   npm run build && node scripts/video/stage-proof.mjs <caso.json> <pasta-de-trabalho> <saida.mp4>
//   REUSE_AI=1 reaproveita as respostas do Codex já salvas na pasta (re-render sem nova chamada).
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { produceWithReview } from "../../dist/application/video-editing/stage-review.js";
import { loadFontMetrics } from "../../dist/infrastructure/video-editing/font-metrics.js";
import { composeScoreFile } from "../../dist/infrastructure/video-editing/score-composer.js";
import { assembleVoiceTrack, masterAudio, processVoice } from "../../dist/infrastructure/video-editing/audio-master.js";
import { closeBrowser, renderScene, renderStills } from "../../motion-graphics/render.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const [caseFile, workArg, outArg] = process.argv.slice(2);
if (!caseFile || !workArg || !outArg) throw new Error("uso: node stage-proof.mjs <caso.json> <pasta> <saida.mp4>");
const work = resolve(workArg), output = resolve(outArg);
const kase = JSON.parse(await readFile(caseFile, "utf8"));
const caseDir = dirname(resolve(caseFile));
const at = (p) => (p.match(/^[A-Za-z]:|^\//) ? p : join(caseDir, p));
await mkdir(join(work, "thumbs"), { recursive: true });
const SSH = ["-i", process.env.SSH_KEY ?? `${process.env.USERPROFILE ?? process.env.HOME}/.ssh/rumoaoaltar_netcup_ed25519`, "-o", "ConnectTimeout=20"];
const HOST = process.env.CODEX_HOST ?? "root@62.83.93.42";
const log = (m, d) => console.error(`[prova] ${m}${d ? " " + JSON.stringify(d).slice(0, 400) : ""}`);

const run = (cmd, args, stdin) => new Promise((ok, fail) => {
  const p = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"] }); const out = [], err = [];
  p.stdout.on("data", (b) => out.push(b)); p.stderr.on("data", (b) => err.push(b));
  p.on("close", (code) => (code === 0 ? ok(Buffer.concat(out).toString("utf8")) : fail(new Error(`${cmd}: ${Buffer.concat(err).toString("utf8").slice(-900)}`))));
  p.stdin.end(stdin ?? "");
});
const ffmpeg = (args) => run("ffmpeg", ["-v", "error", "-y", ...args]);

// ------------------------------------------------------------ materiais (captura recente, fotos oficiais, logo)
const sharp = (await import("sharp")).default;
async function thumb(src, out, boxes, w = 420) {
  const meta = await sharp(src).metadata();
  const scale = w / meta.width, h = Math.round(meta.height * scale);
  const svg = `<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">${boxes.map(([name, b]) => `<rect x="${b.x * w}" y="${b.y * h}" width="${b.w * w}" height="${b.h * h}" fill="none" stroke="#ff2bd6" stroke-width="3"/><rect x="${b.x * w}" y="${Math.max(0, b.y * h - 22)}" width="${name.length * 10 + 10}" height="22" fill="#ff2bd6"/><text x="${b.x * w + 5}" y="${Math.max(16, b.y * h - 6)}" font-family="Arial" font-size="16" font-weight="700" fill="#fff">${name}</text>`).join("")}</svg>`;
  await sharp(src).resize({ width: w }).composite([{ input: Buffer.from(svg) }]).jpeg({ quality: 82 }).toFile(out);
}
const materials = [], images = [], videos = {}, photos = {};
const clean = (els) => Object.fromEntries(Object.entries(els).filter(([, b]) => b.y >= -0.01 && b.y + b.h <= 1.02 && b.h < 0.95 && b.w > 0.02));
for (const m of kase.materials) {
  if (m.capture) {
    const cap = JSON.parse(await readFile(join(at(m.capture), "captura.json"), "utf8"));
    const ageH = (Date.now() - Date.parse(cap.capturedAt)) / 3.6e6;
    if (ageH > 24) throw new Error(`${m.id}: captura com ${ageH.toFixed(0)} h (preço/nota podem ter mudado)`);
    const mp4 = join(work, `${m.id}.mp4`);
    if (!existsSync(mp4)) await ffmpeg(["-f", "concat", "-safe", "0", "-i", join(at(m.capture), "frames.ffconcat"), "-vf", `fps=30,scale=${cap.width}:${cap.height},tpad=stop_mode=clone:stop_duration=4,format=yuv420p`, "-c:v", "libx264", "-crf", "16", "-preset", "medium", mp4]);
    const seconds = cap.seconds + 4;
    const stops = cap.stops.map((s) => ({ at: Math.min(s.at, seconds - 0.2), label: s.label, elements: clean(s.elements) })).filter((s) => Object.keys(s.elements).length);
    materials.push({ id: m.id, kind: "screen_recording", label: m.label, width: cap.width, height: cap.height, durationSeconds: seconds, stops: stops.map(({ at: t, elements }) => ({ at: t, elements })), ...(cap.actions?.length ? { actions: cap.actions } : {}) });
    videos[m.id] = { src: `${m.id}.mp4`, w: cap.width, h: cap.height };
    for (const [i, s] of stops.entries()) {
      const still = join(work, "thumbs", `${m.id}-${i}.png`);
      await ffmpeg(["-ss", String(Math.max(0, s.at + 0.1)), "-i", mp4, "-frames:v", "1", still]);
      const t = join(work, "thumbs", `${String(images.length).padStart(2, "0")}-${m.id}-parada-${s.at.toFixed(1)}s.jpg`);
      await thumb(still, t, Object.entries(s.elements)); images.push(t);
    }
    m.shows = [...(m.shows ?? []), `capturado em ${new Date(cap.capturedAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}`];
  } else if (m.photo) {
    const name = `${m.id}-${basename(m.photo)}`;
    await copyFile(at(m.photo), join(work, name));
    const meta = await sharp(at(m.photo)).metadata();
    const elements = m.elements ?? {};
    materials.push({ id: m.id, kind: m.kind ?? "product_photo", label: m.label, width: meta.width, height: meta.height, stops: [{ at: 0, elements }], analyzed: Boolean(m.analysis) });
    photos[m.id] = { src: name, w: meta.width, h: meta.height, ...(m.analysis ?? {}) };
    const t = join(work, "thumbs", `${String(images.length).padStart(2, "0")}-${m.id}.jpg`);
    await thumb(at(m.photo), t, Object.entries(elements)); images.push(t);
  }
}
let logoAspect = 1;
if (kase.brand.logo) {
  await copyFile(at(kase.brand.logo), join(work, "logo.png"));
  const meta = await sharp(at(kase.brand.logo)).metadata();
  logoAspect = meta.width / meta.height;
  const t = join(work, "thumbs", `${String(images.length).padStart(2, "0")}-LOGO.jpg`);
  await sharp(at(kase.brand.logo)).resize({ width: 400 }).flatten({ background: kase.brand.logoTone === "dark" ? "#ffffff" : "#000000" }).jpeg().toFile(t); images.push(t);
  materials.push({ id: "LOGO", kind: "logo", label: "logo oficial", width: meta.width, height: meta.height, stops: [] });
}
if (kase.cutout) await copyFile(at(kase.cutout.src), join(work, basename(kase.cutout.src)));

// ------------------------------------------------------------ Codex (servidor, conta do piloto) com consumo real
const remoteTools = "/var/tmp/vorix-stage-tools";
let toolsReady = false;
const calls = {};
async function ask({ stage, prompt, schema, images: imgs, skills = [] }) {
  calls[stage] = (calls[stage] ?? 0) + 1;
  const saved = join(work, `ai-${stage}-${calls[stage]}.json`);
  if (process.env.REUSE_AI === "1" && existsSync(saved)) { log(`reaproveitando ${basename(saved)}`); return JSON.parse(await readFile(saved, "utf8")); }
  const req = join(work, `req-${stage}-${calls[stage]}`);
  await mkdir(join(req, "imagens"), { recursive: true });
  await writeFile(join(req, "prompt.txt"), prompt);
  await writeFile(join(req, "schema.json"), JSON.stringify(schema));
  for (const img of imgs) await copyFile(img, join(req, "imagens", basename(img)));
  const { cp } = await import("node:fs/promises");
  for (const id of skills) await cp(join(here, "..", "..", "assets", "video-skills", id), join(req, "skills", id), { recursive: true });
  if (!toolsReady) {
    await run("ssh", [...SSH, HOST, `mkdir -p ${remoteTools}/video ${remoteTools}/editorial`]);
    await run("scp", [...SSH, join(here, "codex-ask.mjs"), `${HOST}:${remoteTools}/video/`]);
    await run("scp", [...SSH, join(here, "..", "editorial", "codex-events.mjs"), `${HOST}:${remoteTools}/editorial/`]);
    toolsReady = true;
  }
  const remote = `/var/tmp/vorix-stage-req-${Date.now()}`;
  await run("scp", [...SSH, "-r", req, `${HOST}:${remote}`]);
  const t0 = Date.now();
  try {
    const out = await run("ssh", [...SSH, HOST, `node ${remoteTools}/video/codex-ask.mjs ${remote} 600000`]);
    const result = JSON.parse(out.trim().split("\n").at(-1));
    result.usage.skills = skills;
    log(`codex ${stage} #${calls[stage]}: ${((Date.now() - t0) / 1000).toFixed(0)} s, tokens in ${result.usage.inputTokens} (cache ${result.usage.cachedInputTokens}) out ${result.usage.outputTokens} · skills oferecidas [${skills.join(", ")}] lidas [${(result.usage.skillReads ?? []).join(", ")}]`);
    await writeFile(saved, JSON.stringify(result, null, 1));
    return result;
  } finally {
    await run("ssh", [...SSH, HOST, `rm -rf ${remote}`]).catch(() => undefined);
  }
}

// ------------------------------------------------------------ voz, render, áudio
const fontDir = join(here, "..", "..", "src", "infrastructure", "rendering", "assets");
const FONT_FILE = { Inter: "inter-var.ttf", Manrope: "manrope-var.ttf", "Space Grotesk": "space-grotesk-var.ttf", Archivo: "archivo-var.ttf", "Bricolage Grotesque": "bricolage-var.ttf", Sora: "sora-var.ttf", "DM Sans": "dm-sans-var.ttf", Fraunces: "fraunces-var.ttf", "Playfair Display": "playfair-var.ttf", "DM Serif Display": "dm-serif-display-regular.ttf", "Barlow Condensed": "barlow-condensed-bold.ttf" };
const metrics = {};
const measure = (family, weight, text, size) => {
  const file = FONT_FILE[family] ?? "inter-var.ttf";
  metrics[file] ??= loadFontMetrics(join(fontDir, file));
  const variable = file.endsWith("-var.ttf");
  return metrics[file].measure(text, size) * (variable ? 1 + (Math.max(400, weight) - 400) / 400 * 0.1 : 1) * 1.03;
};
const deps = {
  ask,
  speak: kase.audio.narration ? async ({ text, out }) => {
    const res = await run(process.env.TTS_PYTHON, ["-I", join(here, "tts-block.py")], JSON.stringify({ engine: "kokoro", voice: kase.voice ?? "pf_dora", speed: kase.voiceSpeed ?? 1.0, text, out }));
    return JSON.parse(res.trim().split(/\r?\n/).pop());
  } : undefined,
  render: async ({ props, output: video }) => {
    await writeFile(join(work, "props.json"), JSON.stringify(props, null, 1));
    const r = await renderScene({ jobDir: work, outputPath: video, props, quality: "final", timeoutMs: 900_000 });
    await closeBrowser();
    return { ms: r.ms };
  },
  assembleVoice: async ({ block, runs, seconds, output: voice }) => {
    const raw = join(work, "voz-crua.wav");
    await assembleVoiceTrack({ lines: runs.map((x) => ({ file: block, at: x.at, from: x.from, to: x.to })), seconds, output: raw });
    await processVoice(raw, voice);
  },
  score: async ({ output: file, seconds, bpm, mood, cuts, speech }) => {
    const events = [{ at: 0.02, kind: "hit", strength: 0.8 }, ...cuts.slice(1).map((c) => ({ at: c.at, kind: c.kind === "logo" ? "logo" : c.kind === "cut" ? "switch" : "whoosh", strength: c.kind === "logo" ? 0.9 : 0.5 }))];
    const sections = cuts.map((c, i) => ({ from: c.at, to: cuts[i + 1]?.at ?? seconds, energy: i === 0 ? 0.55 : c.kind === "logo" ? 0.85 : 0.5 + 0.3 * (i / cuts.length), kind: c.kind === "logo" ? "outro" : i < 1 ? "intro" : "body" }));
    await composeScoreFile(file, { bpm, seconds, mood, sections, events, tailSeconds: 0.3, seed: 7, duck: speech.length ? { intervals: speech, depthDb: 11 } : undefined });
  },
  master: async ({ video, music, voice, output: out }) => {
    if (!music && !voice) { await copyFile(video, out); return undefined; }
    if (!music) { // só voz: trilha muda para o master
      const silent = join(work, "silencio.wav");
      await ffmpeg(["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", "60", silent]);
      return masterAudio({ video, music: silent, voice, output: out });
    }
    return masterAudio({ video, music, voice, output: out });
  },
  measure,
  log,
  preview: async ({ props, frames, round }) => {
    const dir = join(work, `previa-${round}`);
    await mkdir(dir, { recursive: true });
    const unique = [...new Map(frames.map((f) => [f.frame, f])).values()];
    const shots = await renderStills({ jobDir: work, props, frames: unique.map((f) => f.frame), outDir: dir, prefix: "q", scale: 0.25, timeoutMs: 300_000 });
    await closeBrowser();
    // Prancha: uma linha por plano (até 4 quadros), rótulo com plano e instante; no máximo 6 linhas por imagem.
    const rows = [];
    for (const f of unique) { const last = rows.at(-1); if (last && last.shot === f.shot && last.items.length < 4) last.items.push(f); else rows.push({ shot: f.shot, items: [f] }); }
    const W = 270, H = 480, LAB = 26, images = [];
    for (let i = 0; i < rows.length; i += 6) {
      const chunk = rows.slice(i, i + 6);
      const composites = [];
      chunk.forEach((row, r) => row.items.forEach((f, c) => {
        const file = shots.files[unique.indexOf(f)];
        composites.push({ input: file, left: c * (W + 8), top: r * (H + LAB + 8) + LAB });
        composites.push({ input: Buffer.from(`<svg width="${W}" height="${LAB}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#111"/><text x="6" y="18" font-family="Arial" font-size="15" fill="#fff">${f.label.replace(/&/g, "e")}</text></svg>`), left: c * (W + 8), top: r * (H + LAB + 8) });
      }));
      const out = join(work, `previa-${round}-prancha-${images.length + 1}.jpg`);
      await sharp({ create: { width: 4 * (W + 8), height: chunk.length * (H + LAB + 8), channels: 3, background: "#ffffff" } }).composite(composites).jpeg({ quality: 80 }).toFile(out);
      images.push(out);
    }
    return { images, ms: shots.ms };
  },
};

const input = {
  copy: { brand: kase.brand.name, idea: kase.idea, facts: kase.facts, tone: kase.brand.tone, audience: kase.audience, site: kase.brand.site, materials: kase.materials.filter((m) => m.capture || m.photo).map((m) => ({ id: m.id, kind: m.capture ? "screen_recording" : m.kind ?? "product_photo", label: m.label, shows: m.shows ?? [], elements: [...new Set((materials.find((x) => x.id === m.id)?.stops ?? []).flatMap((s) => Object.keys(s.elements)))] })), lessons: kase.lessons, targetSeconds: kase.targetSeconds ?? 24, narration: kase.audio.narration, approach: kase.approach },
  brand: { name: kase.brand.name, palette: kase.brand.palette, tone: kase.brand.tone, logoTone: kase.brand.logoTone, site: kase.brand.site },
  materials, files: { videos, photos, logo: kase.brand.logo ? "logo.png" : undefined, logoAspect },
  images, approach: kase.approach, segment: kase.segment, recentStructures: kase.recentStructures, audio: kase.audio, requiredSpoken: kase.requiredSpoken, lexicon: kase.lexicon,
  workDir: work, output, fps: 30, maxAttempts: 2, clientBaseline: kase.clientBaseline,
};
if (kase.cutout) input.files.cutout = { ...kase.cutout, src: basename(kase.cutout.src) };
let result;
if (kase.controlled) {
  // DIREÇÃO CONTROLADA (referência técnica, sem IA): copy + direção escritas à mão, executadas pelo MESMO
  // caminho do worker (prepareStage → finishStage). Serve para medir a capacidade do renderizador.
  const { renderStage } = await import("../../dist/application/video-editing/stage-production.js");
  const plan = JSON.parse(await readFile(at(kase.controlled), "utf8"));
  const dossier = { version: "stage-1", idea: kase.idea, approach: "direção controlada", copy: plan.copy, direction: plan.direction, copyIssues: [], directionIssues: [], usage: { calls: [], totals: { calls: 0, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, aiMs: 0 }, renderMs: 0, ttsMs: 0, audioMs: 0, totalMs: 0, costBasis: "sem IA" } };
  const done = await renderStage(input, dossier, deps);
  result = { ok: done.ok, approved: false, dossier: done.dossier };
} else if (kase.noReview) {
  const { produceStageVideo } = await import("../../dist/application/video-editing/stage-production.js");
  const done = await produceStageVideo(input, deps);
  result = { ok: done.ok, approved: false, dossier: done.dossier };
} else result = await produceWithReview(input, deps);
await writeFile(join(work, "dossie.json"), JSON.stringify(result.dossier, null, 1));
log(result.ok ? `pronto: ${output} (crítica ${result.approved ? "APROVOU" : "NÃO aprovou"})` : `BLOQUEADO: ${result.dossier.blocked}`, { ...result.dossier.usage.totals, qualityBlocked: result.dossier.qualityBlocked, reviews: result.dossier.reviews?.map((r) => ({ round: r.round, overall: r.overall, min: r.minDimension, correctedIn: r.correctedIn })) });
process.exit(result.ok ? 0 : 3);
