// PROVA — Reformulação da narração e da criatividade (Preço Baixo Club, pauta PBC-TESTE-VIDEO-001).
// Executa o conceito escolhido e revisado pelo Codex ("Será que vale agora?") no Spot, com:
//  - gravações REAIS de alta resolução do site (R1 = "Pode esperar", R2 = "Bom momento"), regiões MEDIDAS no DOM;
//  - locução em UM bloco contínuo (voz local), tempos reais por palavra (Whisper) e cortes guiados pela fala;
//  - trilha composta com os mesmos tempos e ducking sob a voz; master −14 LUFS.
// Nada é publicado; não usa API paga; não toca a produção.
//   npm run build && node scripts/video/pbc-proof.mjs <pasta-de-trabalho> <saida.mp4> [voz=pm_santa] [motor=kokoro]
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { join, resolve } from "node:path";
import { alignScriptToAsr } from "../../dist/application/video-editing/word-alignment.js";
import { PRONUNCIATION_ALIAS } from "../../dist/application/video-editing/pronunciation-check.js";
import { pullSpeechToText, shotWordRanges, speechGuidedTimeline } from "../../dist/application/video-editing/spot-ui-timeline.js";
import { composeScoreFile } from "../../dist/infrastructure/video-editing/score-composer.js";
import { assembleVoiceTrack, masterAudio, processVoice } from "../../dist/infrastructure/video-editing/audio-master.js";
import { closeBrowser, renderScene } from "../../motion-graphics/render.mjs";

const [work, output, voice = "pm_santa", engine = "kokoro"] = process.argv.slice(2);
if (!work || !output) throw new Error("uso: node pbc-proof.mjs <pasta> <saida.mp4> [voz] [motor]");
const S = process.env.TTS_SCRATCH;
const FPS = 30;
const MAT = join(S, "materiais");
// Plano do diretor (padrão: revisão 2; PBC_PLAN aponta outra revisão).
const plan = JSON.parse(await readFile(process.env.PBC_PLAN ?? join(S, "conceitos", "rev2", "PBC2-codex.json"), "utf8"));
const marks = { R1: JSON.parse(await readFile(join(MAT, "R-esperar", "marcas.json"), "utf8")), R2: JSON.parse(await readFile(join(MAT, "R-bom", "marcas.json"), "utf8")) };
const files = { R1: "R-esperar.mp4", R2: "R-bom.mp4" };
await mkdir(work, { recursive: true });
for (const [id, name] of Object.entries(files)) await copyFile(join(MAT, name), join(work, `${id}.mp4`));
await copyFile(join(MAT, "logo.png"), join(work, "logo.png"));

// Pronúncia local (medida): "Club" sem alterar; respiro em "compare, antes"; reticência vira vírgula.
const speakable = (text) => text.replace(/…|\.\.\./g, ",").replace(/\bCompare antes\b/g, "Compare, antes").replace(/\bcompare antes\b/g, "compare, antes");
const run = (cmd, args, stdin) => new Promise((ok, fail) => {
  const p = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"] }); const out = []; const err = [];
  p.stdout.on("data", (b) => out.push(b)); p.stderr.on("data", (b) => err.push(b));
  p.on("close", (code) => (code === 0 ? ok(Buffer.concat(out).toString("utf8")) : fail(new Error(Buffer.concat(err).toString("utf8").slice(-800)))));
  p.stdin.end(stdin);
});

// 1) Locução em UM bloco contínuo + tempos reais das palavras.
const lines = plan.voiceover.map((v) => v.text);
const blockWav = join(work, "voz-bloco.wav");
const said = JSON.parse((await run(join(S, "tts", "venv", "Scripts", "python.exe"), ["-I", join(S, "voz", "voz_bloco.py")],
  JSON.stringify({ engine, voice, speed: 1.0, text: lines.map(speakable).join(" "), out: blockWav }))).trim().split(/\r?\n/).pop());
const script = lines.flatMap((l) => l.split(/\s+/).filter(Boolean));
const aligned = alignScriptToAsr(script, said.words, PRONUNCIATION_ALIAS);
const norm = (w) => w.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");

// 1b–3) Módulos do motor (src/application/video-editing/spot-ui-timeline.ts): o texto da tela puxa a fala; cada
// plano fala o seu trecho; cortes guiados pela fala, tempo mínimo por plano com respiro na voz.
for (const change of pullSpeechToText(plan.shots)) console.error(`[texto puxa a fala] ${change}`);
const shotWords = shotWordRanges(plan.shots, script);
const timeline = speechGuidedTimeline(plan.shots, aligned.words, said.duration, shotWords);
const { shots, runs, total, placed } = timeline;

// 4) Regiões medidas (DOM) do momento mais próximo do trecho usado.
const rectsAt = (material, t) => {
  const m = marks[material].marks.reduce((best, x) => (Math.abs(x.at - t) < Math.abs(best.at - t) ? x : best));
  const key = { veredito: "verdict", nota: "score", grafico: "chart" };
  return (names) => names.map((n) => m[key[n]]).filter(Boolean).map((r) => {
    const pad = 0.012; const y = Math.max(0, r.y - pad); const h = Math.min(1 - y, r.h + pad * 2);
    return { x: Math.max(0, r.x - pad), y, w: Math.min(1, r.w + pad * 2), h };
  });
};
const TRANS = { cut: 0, dissolve: 10, mask_reveal: 12, slide_up: 12, color_wipe: 14 };
const spotShots = shots.map((s, k) => {
  const from = Math.round(s.at * FPS);
  const to = Math.round((shots[k + 1]?.at ?? total) * FPS);
  const w = shotWords[k];
  const words = w ? aligned.words.slice(w.from, w.to).map((x) => ({ word: x.word, start: Math.max(0, Math.round((placed(x.start) - s.at) * FPS)), end: Math.round((placed(x.end) - s.at) * FPS) })) : undefined;
  // Assinatura: a chamada vira o título grande e o endereço REAL do site vai no botão.
  const texts = s.kind === "logo_resolve"
    ? [{ role: "headline", text: s.headline || "Compare antes de comprar" }, { role: "cta", text: "precobaixoclub.com.br" }]
    : [...(s.headline ? [{ role: "headline", text: s.headline }] : []), ...(s.label ? [{ role: "label", text: s.label }] : [])];
  const base = { kind: s.kind, from, frames: to - from, texts, transition: s.transitionIn, transitionFrames: TRANS[s.transitionIn] ?? 0, ...(words ? { words } : {}) };
  // Continuidade: plano da MESMA página logo depois de um foco — a câmera parte do último elemento focado,
  // medido na parada deste plano (a página rolou entre um e outro).
  const prevShot = k > 0 ? shots[k - 1] : undefined;
  const lastFocused = prevShot && prevShot.material === s.material && prevShot.regions?.length && s.regions?.length ? rectsAt(s.material, s.sourceStart)([prevShot.regions.at(-1)]) : [];
  if (lastFocused.length) base.fromRegion = lastFocused[0];
  if (s.material === "R1" || s.material === "R2") {
    return { ...base, video: s.material, sourceStart: s.sourceStart, freeze: s.freeze, ...(s.conceal ? { conceal: true } : {}), ...(s.regions?.length ? { regions: rectsAt(s.material, s.sourceStart)(s.regions) } : {}) };
  }
  return base;
});

const props = {
  template: "spot", width: 1080, height: 1920, fps: FPS, durationInFrames: Math.round(total * FPS),
  brand: { name: "Preço Baixo Club", primary: "#080E23", accent: "#A8E82B", light: "#F5F5F4", dark: "#080E23", display: "Barlow Condensed" },
  language: "graphic", emphasis: "color", align: "center", palette: { dark: "#080E23", light: "#F5F5F4", accent: "#A8E82B", ink: "#080E23" }, brandLabel: "Preço Baixo Club",
  videos: { R1: { src: "R1.mp4", w: 1080, h: 2340 }, R2: { src: "R2.mp4", w: 1080, h: 2340 } },
  photos: {}, logo: "logo.png", logoAspect: 1, logoTone: "light",
  motion: { easing: "expo", textCase: "upper", grain: 0.08 },
  shots: spotShots,
};
await writeFile(join(work, "props.json"), JSON.stringify(props, null, 1));

// 5) Render do Spot, voz montada (bloco cortado só no respiro), trilha com os mesmos tempos e master.
const video = join(work, "video.mp4");
const r = await renderScene({ jobDir: work, outputPath: video, props, quality: "final", timeoutMs: 600_000 });
await closeBrowser();
const rawVoice = join(work, "voz-crua.wav"), voiceWav = join(work, "voz.wav");
await assembleVoiceTrack({ lines: runs.map((x) => ({ file: blockWav, at: x.at, from: x.from, to: x.to })), seconds: total, output: rawVoice });
await processVoice(rawVoice, voiceWav);
const events = [{ at: 0.02, kind: "hit", strength: 0.8 }, ...spotShots.slice(1).map((s) => ({ at: s.from / FPS, kind: s.kind === "logo_resolve" ? "logo" : s.kind === "chart_trace" || s.kind === "ui_focus" ? "click" : "switch", strength: s.kind === "logo_resolve" ? 0.9 : 0.5 }))];
const sections = spotShots.map((s, k) => ({ from: s.from / FPS, to: (s.from + s.frames) / FPS, energy: s.kind === "logo_resolve" ? 0.85 : s.kind === "hook_type" ? 0.55 : s.video === "R2" ? 0.7 : 0.45, kind: s.kind === "logo_resolve" ? "outro" : k < 2 ? "intro" : "body" }));
const speech = runs.map((x) => ({ from: x.at - 0.05, to: x.at + (x.to - x.from) + 0.1 }));
const music = join(work, "trilha.wav");
await composeScoreFile(music, { bpm: 84, seconds: total, mood: "elegant", sections, events, tailSeconds: 0.3, seed: 41, duck: { intervals: speech, depthDb: 11 } });
const master = await masterAudio({ video, music, voice: voiceWav, output: resolve(output) });
const report = { output: resolve(output), seconds: +total.toFixed(2), renderMs: r.ms, voice: `${engine}:${voice}`, master, heard: said.words.map((w) => w.word).join(" "), coverage: aligned.coverage,
  shots: spotShots.map((s) => ({ kind: s.kind, at: +(s.from / FPS).toFixed(2), seconds: +(s.frames / FPS).toFixed(2), video: s.video, regions: s.regions?.length, texts: s.texts.map((t) => t.text) })) };
await writeFile(join(work, "relatorio.json"), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
