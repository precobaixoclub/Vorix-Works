/**
 * Ferramentas CONFIÁVEIS do fluxo programático, executadas pelo piloto num contêiner descartável da imagem do worker
 * (sem rede, sem segredos, raiz só leitura, só a pasta do job montada). Nenhum código da IA passa por aqui.
 *   node dist/interfaces/worker/programmatic-tools.js prepare /job/in.json /job/out
 *     → recorta elementos reais medidos das capturas, recorta o produto do fundo liso, miniaturas; out/prepared.json
 *   node dist/interfaces/worker/programmatic-tools.js speak /job/in.json /job/out
 *     → locução local (Kokoro) em bloco + Whisper alinhado ao roteiro; out/voice.wav + out/speech.json
 *   node dist/interfaces/worker/programmatic-tools.js mux /job/in.json /job/out → out/programatico.mp4 (voz crua como faixa)
 * Sempre termina com UMA linha JSON ({ ok, ... } ou { ok:false, error }).
 */
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { cropCaptureElements, cutoutProduct, type Capture, type PreparedMaterial } from "../../infrastructure/video-editing/material-prep.js";
import { isLocalTtsConfigured, synthesizeLocal } from "../../infrastructure/video-editing/local-tts.js";
import { WhisperVideoTranscriber } from "../../infrastructure/video-editing/whisper-video-transcriber.js";
import { transcriptWords } from "../../application/video-editing/transcript-tools.js";
import { alignScriptToAsr } from "../../application/video-editing/word-alignment.js";
import { parseSilenceDetect, snapPlacementsToSilence } from "../../application/video-editing/voice-placement.js";

/** `group`: fotos da MESMA estampa (variações de cor) — a estampa é medida em consenso e recortada uma vez por grupo. */
export type PrepareInput = { materials: { id: string; file: string; kind: "image" | "product" | "logo" | "screen_recording"; label: string; width?: number; height?: number; capture?: Capture; group?: string; region?: { x: number; y: number; w: number; h: number } }[]; excludePrices?: boolean; maxCaptureAgeHours?: number };
/** Região inicial da estampa em fotos de vestuário (peito): a análise expande/contrai até a estampa real. */
export const DEFAULT_PRINT_REGION = { x: 0.3, y: 0.3, w: 0.4, h: 0.2 } as const;
export type SpeakInput = { voices: string[]; voice?: string; speed?: number };

const safeName = (s: string) => s.replace(/[^a-zA-Z0-9_.-]/g, "").slice(0, 60) || "m";

export async function prepareMaterials(input: PrepareInput, inDir: string, outDir: string) {
  const pub = join(outDir, "public"), thumbs = join(outDir, "thumbs");
  await mkdir(pub, { recursive: true }); await mkdir(thumbs, { recursive: true });
  const prepared: PreparedMaterial[] = [], notes: string[] = [];
  for (const m of input.materials.slice(0, 12)) {
    const src = resolve(inDir, m.file);
    if (!src.startsWith(resolve(inDir))) throw new Error(`material fora da pasta do job: ${m.file}`);
    const name = `${safeName(m.id)}${extname(m.file).toLowerCase() || ".png"}`;
    if (m.kind === "screen_recording") {
      await copyFile(src, join(pub, name));
      prepared.push({ file: name, kind: "screen_recording", width: m.width ?? 1080, height: m.height ?? 1920, label: m.label });
      if (m.capture) {
        try { prepared.push(...await cropCaptureElements(src, m.capture, pub, { excludePrices: input.excludePrices ?? true, maxAgeHours: input.maxCaptureAgeHours ?? 24, prefix: safeName(m.id) })); }
        catch (e) { notes.push(`${m.id}: ${e instanceof Error ? e.message : String(e)}`); }
      }
      continue;
    }
    if (m.kind === "product") {
      const cut = `${safeName(m.id)}-recorte.png`;
      const r = await cutoutProduct(src, join(pub, cut));
      if (r) prepared.push({ file: cut, kind: "product_cutout", width: r.width, height: r.height, label: `${m.label} (recortado do fundo)` });
      else notes.push(`${m.id}: fundo não é liso; usada a foto inteira`);
    }
    const meta = await sharp(src).metadata();
    const png = `${safeName(m.id)}.png`;
    // Logo: corta a margem vazia do arquivo (transparente ou de fundo uniforme) — um logo quadrado com 70% de respiro
    // saía minúsculo nas composições. Só a margem: a arte do logo não é tocada. Sem margem detectável, segue inteiro.
    const base = m.kind === "logo" ? await sharp(src).rotate().trim({ threshold: 12 }).toBuffer().catch(() => undefined) : undefined;
    await sharp(base ?? src).rotate().resize({ width: 2160, height: 2160, fit: "inside", withoutEnlargement: true }).png().toFile(join(pub, png));
    const fin = await sharp(join(pub, png)).metadata();
    prepared.push({ file: png, kind: m.kind === "logo" ? "logo" : m.kind === "product" ? "photo" : "image", width: fin.width ?? meta.width ?? 0, height: fin.height ?? meta.height ?? 0, label: m.label });
  }
  // ESTAMPA (fotos de produto): caixa medida em consenso por grupo + recorte transparente + CLOSE em alta resolução.
  // Nada é redesenhado: o recorte e o close saem da foto oficial. Falha da análise = segue sem (registrado).
  const groups = new Map<string, typeof input.materials>();
  for (const m of input.materials.filter((x) => x.kind === "product")) groups.set(m.group ?? m.id, [...(groups.get(m.group ?? m.id) ?? []), m]);
  for (const [group, items] of groups) {
    try {
      const { analyzeProductPrints } = await import("../../infrastructure/video-editing/product-material-analysis.js");
      const files = Object.fromEntries(items.map((m) => [m.id, join(pub, `${safeName(m.id)}.png`)]));
      const analysis = await analyzeProductPrints(files, items[0]!.region ?? DEFAULT_PRINT_REGION, { cutoutDir: pub, prefix: `estampa-${safeName(group)}` });
      for (const m of items) {
        const a = analysis[m.id];
        const photo = prepared.find((p) => p.file === `${safeName(m.id)}.png`);
        if (!a || !photo) continue;
        if (a.confidence < 0.35 || a.print.w > 0.75 || a.print.h > 0.6) { notes.push(`${m.id}: estampa não isolada com segurança (confiança ${a.confidence.toFixed(2)}); só a foto`); continue; }
        photo.print = { x: +a.print.x.toFixed(4), y: +a.print.y.toFixed(4), w: +a.print.w.toFixed(4), h: +a.print.h.toFixed(4) };
        if (m !== items[0]) continue;
        // Recorte transparente da estampa (para assinatura do desenho) e close da foto ao redor dela (textura real).
        const cut = `estampa-${safeName(group)}-${m.id}.png`;
        const cm = await sharp(join(pub, cut)).metadata().catch(() => undefined);
        if (cm?.width) {
          const { data } = await sharp(join(pub, cut)).ensureAlpha().resize({ width: 200 }).raw().toBuffer({ resolveWithObject: true });
          let opaque = 0, dark = 0;
          for (let k = 0; k < data.length; k += 4) if (data[k + 3]! > 160) { opaque += 1; if (0.2126 * data[k]! + 0.7152 * data[k + 1]! + 0.0722 * data[k + 2]! < 70) dark += 1; }
          prepared.push({ file: cut, kind: "print_cutout", width: cm.width, height: cm.height ?? 0, label: `${m.label} — estampa recortada da foto oficial`, of: photo.file, darkInk: opaque ? +(dark / opaque).toFixed(3) : 0 });
        }
        // Close com proporção útil no vertical (altura ≥ 90% da largura), centrado na estampa e dentro da foto.
        const W = photo.width, H = photo.height;
        const cw = Math.min(W, Math.round(a.print.w * W * 1.5)), ch = Math.min(H, Math.max(Math.round(a.print.h * H * 1.6), Math.round(cw * 0.9)));
        const cx = (a.print.x + a.print.w / 2) * W, cy = (a.print.y + a.print.h / 2) * H;
        const left = Math.max(0, Math.min(W - cw, Math.round(cx - cw / 2))), top = Math.max(0, Math.min(H - ch, Math.round(cy - ch / 2)));
        const detail = `${safeName(m.id)}-close.jpg`;
        await sharp(join(pub, photo.file)).extract({ left, top, width: Math.max(8, cw), height: Math.max(8, ch) }).resize({ width: 1600, withoutEnlargement: true }).jpeg({ quality: 92 }).toFile(join(pub, detail));
        const dm = await sharp(join(pub, detail)).metadata();
        prepared.push({ file: detail, kind: "detail", width: dm.width ?? 0, height: dm.height ?? 0, label: `${m.label} — close da estampa (da foto oficial)`, of: photo.file });
      }
    } catch (e) { notes.push(`estampa ${group}: análise indisponível (${e instanceof Error ? e.message.slice(0, 120) : String(e)})`); }
  }
  // Miniaturas do que a IA vê no storyboard (não as gravações: delas vão os elementos recortados).
  const thumbFiles: string[] = [];
  for (const p of prepared.filter((x) => x.kind !== "screen_recording")) {
    const t = join(thumbs, `${basename(p.file, extname(p.file))}.jpg`);
    await sharp(join(pub, p.file)).resize({ width: 360, height: 360, fit: "inside" }).flatten({ background: "#555555" }).jpeg({ quality: 80 }).toFile(t);
    thumbFiles.push(basename(t));
  }
  const result = { ok: true, materials: prepared, thumbs: thumbFiles, notes };
  await writeFile(join(outDir, "prepared.json"), JSON.stringify(result, null, 1));
  return result;
}

/** Duração de um WAV (PCM ou float) lida do cabeçalho: chunk "fmt " (byteRate) e "data" (tamanho). */
export function wavSeconds(buf: Buffer): number {
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") throw new Error("locução gravada não é WAV");
  let byteRate = 0;
  for (let at = 12; at + 8 <= buf.length;) {
    const id = buf.toString("ascii", at, at + 4), size = buf.readUInt32LE(at + 4);
    if (id === "fmt ") byteRate = buf.readUInt32LE(at + 16);
    if (id === "data") { if (!byteRate) break; return Math.min(size, buf.length - at - 8) / byteRate; }
    at += 8 + size + (size % 2);
  }
  throw new Error("WAV sem cabeçalho de áudio válido");
}

export async function speakScript(input: SpeakInput & { audio?: string }, outDir: string, env: NodeJS.ProcessEnv = process.env, inDir?: string) {
  const voices = input.voices.map((v) => v.trim()).filter(Boolean);
  if (!voices.length) throw new Error("sem locução");
  await mkdir(outDir, { recursive: true });
  const out = join(outDir, "voice.wav");
  // Locução JÁ GRAVADA por outro motor (VoxCPM2, contêiner próprio): aqui só alinha a fala ao roteiro (Whisper).
  let tts: { durationSeconds: number };
  if (input.audio && inDir) {
    const src = resolve(inDir, input.audio);
    if (!src.startsWith(resolve(inDir))) throw new Error("locução fora da pasta do job");
    const bytes = await readFile(src);
    await writeFile(out, bytes);
    tts = { durationSeconds: wavSeconds(bytes) };
  } else {
    if (!isLocalTtsConfigured(env)) throw new Error("voz local não configurada nesta imagem");
    tts = await synthesizeLocal({ engine: "kokoro", voice: input.voice?.trim() || "pf_dora", segments: [{ text: (await import("../../application/video-editing/programmatic/programmatic-brief.js")).speechText(voices.join(" ")), speed: input.speed ?? 1, expressiveness: 0.7, pauseAfterMs: 0, lineIndex: 0, emphasis: false }], output: out, env, timeoutMs: 300_000 });
  }
  const transcriber = new WhisperVideoTranscriber({ pythonPath: env.MEETINGS_WHISPER_PYTHON?.trim() || "python3", scriptPath: join(process.cwd(), "scripts", "meetings", "faster_whisper_transcribe.py"), model: env.MEETINGS_WHISPER_MODEL?.trim() || "small", computeType: "int8", threads: 2, ...(env.MEETINGS_WHISPER_CACHE_DIR?.trim() ? { cacheDir: env.MEETINGS_WHISPER_CACHE_DIR.trim() } : {}) });
  const heard = transcriptWords(await transcriber.transcribe(out, outDir));
  const script = voices.join(" ").split(/\s+/).filter(Boolean);
  const { SPEECH_ALIAS } = await import("../../application/video-editing/pronunciation-check.js");
  const aligned = alignScriptToAsr(script, heard.map((w) => ({ word: w.word, start: w.start, end: w.end })), SPEECH_ALIAS);
  const result = { ok: true, seconds: tts.durationSeconds, words: aligned.words.map((w) => ({ word: w.word, start: w.start, end: w.end })), coverage: aligned.coverage, heard: heard.map((w) => w.word).join(" ") };
  await writeFile(join(outDir, "speech.json"), JSON.stringify(result, null, 1));
  return result;
}

/**
 * TIMELINE DIRIGIDA: reposiciona cada fala (trecho [from,to] da locução) no instante `at` do seu plano, com silêncio
 * entre elas, até `total` segundos. Nada é regravado nem esticado: a voz é a mesma, só muda quando cada frase entra.
 */
export async function respaceVoice(input: { voice: string; placements: { from: number; to: number; at: number }[]; total: number }, inDir: string, outDir: string) {
  const { runFfmpegCapture } = await import("../../infrastructure/video-editing/ffmpeg-media-analysis.js");
  const src = resolve(inDir, input.voice);
  if (!src.startsWith(resolve(inDir))) throw new Error("locução fora da pasta do job");
  const asked = input.placements.filter((x) => x.to > x.from && x.at >= 0).slice(0, 12);
  if (!asked.length || !(input.total > 0) || input.total > 60) throw new Error("reposição de locução inválida");
  // Bordas no silêncio real (o fim de palavra do Whisper vem cedo e decepava o fim das frases): mesma posição da fala.
  const probe = await runFfmpegCapture(["-i", src, "-vn", "-af", "silencedetect=n=-45dB:d=0.06", "-f", "null", "-"], { timeoutMs: 60_000 });
  const dur = /Duration: (\d+):(\d+):([\d.]+)/.exec(probe.stderr);
  const audioSeconds = dur ? Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Number(dur[3]) : Math.max(...asked.map((x) => x.to));
  const p = probe.exitCode === 0 ? snapPlacementsToSilence(asked, parseSilenceDetect(probe.stderr, audioSeconds), audioSeconds, input.total) : asked;
  const n = p.length;
  const parts = p.map((x, i) => `[s${i}]atrim=start=${x.from.toFixed(3)}:end=${x.to.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:d=0.02,afade=t=out:st=${Math.max(0, x.to - x.from - 0.05).toFixed(3)}:d=0.05,adelay=${Math.round(x.at * 1000)}|${Math.round(x.at * 1000)}[a${i}]`);
  const filter = `[0:a]asplit=${n}${p.map((_, i) => `[s${i}]`).join("")};${parts.join(";")};${p.map((_, i) => `[a${i}]`).join("")}amix=inputs=${n}:normalize=0:dropout_transition=0,apad=whole_dur=${input.total.toFixed(3)},atrim=0:${input.total.toFixed(3)}[out]`;
  await mkdir(outDir, { recursive: true });
  const out = join(outDir, "voice.wav");
  const r = await runFfmpegCapture(["-y", "-i", src, "-filter_complex", filter, "-map", "[out]", "-ac", "1", "-ar", "48000", "-c:a", "pcm_s16le", out], { timeoutMs: 120_000 });
  if (r.exitCode !== 0) throw new Error(`reposição da locução falhou: ${r.stderr.split(/\r?\n/).filter(Boolean).slice(-2).join(" | ")}`);
  const result = { ok: true, total: input.total, lines: n, placements: p };
  await writeFile(join(outDir, "respace.json"), JSON.stringify(result));
  return result;
}

/**
 * Refação: separa o MP4 da versão anterior (render mudo + locução crua) para REAPROVEITAR o render e/ou a locução.
 * O vídeo é copiado sem recodificar (mesmos quadros, mesmo hash da faixa de vídeo).
 */
export async function splitVoice(input: { video: string }, inDir: string, outDir: string) {
  const { runFfmpegCapture } = await import("../../infrastructure/video-editing/ffmpeg-media-analysis.js");
  const video = resolve(inDir, input.video);
  if (!video.startsWith(resolve(inDir))) throw new Error("vídeo fora da pasta do job");
  await mkdir(outDir, { recursive: true });
  const v = await runFfmpegCapture(["-y", "-i", video, "-map", "0:v:0", "-c:v", "copy", "-an", "-movflags", "+faststart", join(outDir, "video.mp4")], { timeoutMs: 120_000 });
  if (v.exitCode !== 0) throw new Error(`falha ao separar o vídeo: ${v.stderr.slice(-300)}`);
  const a = await runFfmpegCapture(["-y", "-i", video, "-map", "0:a:0", "-ac", "1", "-ar", "48000", "-c:a", "pcm_s16le", join(outDir, "voice.wav")], { timeoutMs: 120_000 });
  return { ok: true, video: "video.mp4", ...(a.exitCode === 0 ? { voice: "voice.wav" } : {}) };
}

/** Junta a locução crua (faixa única) ao MP4 mudo, sem recodificar o vídeo. O worker trata e mixa depois. */
export async function muxVoice(input: { video: string; voice?: string }, inDir: string, outDir: string) {
  const { runFfmpegCapture } = await import("../../infrastructure/video-editing/ffmpeg-media-analysis.js");
  const video = resolve(inDir, input.video), out = join(outDir, "programatico.mp4");
  if (!video.startsWith(resolve(inDir))) throw new Error("vídeo fora da pasta do job");
  const args = input.voice
    ? ["-y", "-i", video, "-i", resolve(inDir, input.voice), "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-movflags", "+faststart", out]
    : ["-y", "-i", video, "-map", "0:v:0", "-c:v", "copy", "-an", "-movflags", "+faststart", out];
  const r = await runFfmpegCapture(args, { timeoutMs: 120_000 });
  if (r.exitCode !== 0) throw new Error(`falha ao juntar a voz: ${r.stderr.slice(-300)}`);
  return { ok: true, file: "programatico.mp4" };
}

/**
 * Fechamento (mesmo módulo e mesmas dependências do worker) + controle técnico do worker. Usado nas provas para
 * reaproveitar UM render em várias combinações de áudio e para reprocessamento manual. Nunca publica nada.
 */
export async function finishLocal(input: { payload: import("../../application/video-editing/programmatic/programmatic-finish.js").ProgrammaticPayload; video: string; owner?: { tenantId: string; workspaceId: string } }, inDir: string, outDir: string, env: NodeJS.ProcessEnv = process.env) {
  const { finishProgrammatic } = await import("../../application/video-editing/programmatic/programmatic-finish.js");
  const { buildProgrammaticFinishDeps } = await import("../../infrastructure/video-editing/programmatic-finish-deps.js");
  const { probeMedia, analyzeVideo } = await import("../../infrastructure/video-editing/ffmpeg-media-analysis.js");
  const { evaluateVideoQualityGate } = await import("../../application/video-editing/video-quality-gate.js");
  const video = resolve(inDir, input.video);
  if (!video.startsWith(resolve(inDir))) throw new Error("vídeo fora da pasta do job");
  await mkdir(outDir, { recursive: true });
  const transcriber = new WhisperVideoTranscriber({ pythonPath: env.MEETINGS_WHISPER_PYTHON?.trim() || "python3", scriptPath: join(process.cwd(), "scripts", "meetings", "faster_whisper_transcribe.py"), model: env.MEETINGS_WHISPER_MODEL?.trim() || "small", computeType: "int8", threads: 2, ...(env.MEETINGS_WHISPER_CACHE_DIR?.trim() ? { cacheDir: env.MEETINGS_WHISPER_CACHE_DIR.trim() } : {}) });
  const done = await finishProgrammatic(input.payload, video, (name) => join(outDir, name), buildProgrammaticFinishDeps({ transcriber }), input.owner ?? { tenantId: "prova", workspaceId: "prova" });
  const probe = await probeMedia(done.output);
  const analysis = await analyzeVideo(done.output, { hasAudio: Boolean(probe.audio) });
  const total = probe.durationSeconds ?? input.payload.seconds;
  const plan = { planId: "prova", version: 1, mode: "create", aspect: "9:16", width: 1080, height: 1920, fps: 30, durationSeconds: total, assets: [], clips: [], ...(done.master ? { music: { assetId: "SCORE", gainDb: 0, fadeInSeconds: 0, fadeOutSeconds: 0 } } : {}), strategy: "programmatic", prompt: "" };
  const { stat } = await import("node:fs/promises");
  const technical = evaluateVideoQualityGate({ plan: plan as never, probe: { exists: true, sizeBytes: (await stat(done.output)).size, durationSeconds: probe.durationSeconds ?? null, video: probe.video ? { codec: "h264", width: probe.video.width, height: probe.video.height, fps: 30 } : undefined, audio: probe.audio ? { codec: "aac" } : undefined }, analysis, compilerWarnings: [], requestedDurationSeconds: input.payload.seconds, brandHasLogo: false });
  const checks = [...technical.checks.filter((c) => c.id !== "logo"), ...done.checks];
  const failures = [...technical.failures, ...done.failures];
  const report = { ok: true, status: failures.length ? "needs_revision" : "ready_for_review", checks, failures, master: done.master, finalAudio: done.finalAudio, music: done.music, heardCoverage: done.heardCoverage, notes: done.notes, file: basename(done.output) };
  await writeFile(join(outDir, "finish.json"), JSON.stringify(report, null, 1));
  return report;
}

/** Prévias das vozes do catálogo (MP3 curto, mesma voz local usada nos vídeos). */
export async function voicePreviews(input: { voices: string[]; text: string }, outDir: string, env: NodeJS.ProcessEnv = process.env) {
  const { runFfmpegCapture } = await import("../../infrastructure/video-editing/ffmpeg-media-analysis.js");
  await mkdir(outDir, { recursive: true });
  const done: string[] = [];
  for (const voice of input.voices.filter((v) => /^[a-z]{2}_[a-z]{2,20}$/.test(v)).slice(0, 10)) {
    const wav = join(outDir, `${voice}.wav`);
    await synthesizeLocal({ engine: "kokoro", voice, segments: [{ text: input.text.slice(0, 300), speed: 1, expressiveness: 0.7, pauseAfterMs: 0, lineIndex: 0, emphasis: false }], output: wav, env, timeoutMs: 180_000 });
    const r = await runFfmpegCapture(["-y", "-i", wav, "-af", "loudnorm=I=-16:TP=-1.5", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "128k", join(outDir, `${voice}.mp3`)], { timeoutMs: 60_000 });
    if (r.exitCode === 0) done.push(voice);
  }
  return { ok: true, voices: done };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const [cmd, inFile, outDir] = process.argv.slice(2);
  try {
    if (!inFile || !outDir) throw new Error("uso: prepare|speak <in.json> <outDir>");
    const input = JSON.parse(await readFile(inFile, "utf8"));
    const r = cmd === "prepare" ? await prepareMaterials(input, dirname(inFile), outDir) : cmd === "speak" ? await speakScript(input, outDir, process.env, dirname(inFile)) : cmd === "mux" ? await muxVoice(input, dirname(inFile), outDir) : cmd === "split" ? await splitVoice(input, dirname(inFile), outDir) : cmd === "finish" ? await finishLocal(input, dirname(inFile), outDir) : cmd === "respace" ? await respaceVoice(input, dirname(inFile), outDir) : cmd === "voices" ? await voicePreviews(input, outDir) : (() => { throw new Error(`comando desconhecido: ${cmd}`); })();
    const { materials: _m, words: _w, checks: _c, ...brief } = r as Record<string, unknown>;
    console.log(JSON.stringify(brief));
  } catch (e) {
    console.log(JSON.stringify({ ok: false, error: e instanceof Error ? e.message : String(e) }));
    process.exit(2);
  }
}
