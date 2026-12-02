/**
 * Medições objetivas de áudio com ffmpeg (sem IA): clipagem (amostras no limite digital), silêncios no final e loudness
 * de cada stem só nos trechos de fala. Alimenta `audioChecks` (audio-review.ts).
 */
import { readFile, rm } from "node:fs/promises";
import type { AudioMeasures } from "../../application/video-editing/programmatic/audio-review.js";
import { runFfmpegCapture } from "./ffmpeg-media-analysis.js";

/** Amostras com |x| ≥ 0,999 (todas as faixas/canais), decodificadas em float. */
export async function clippedSamples(file: string): Promise<number> {
  const raw = `${file}.clip.f32`;
  const r = await runFfmpegCapture(["-y", "-i", file, "-vn", "-map", "0:a:0", "-f", "f32le", "-acodec", "pcm_f32le", raw], { timeoutMs: 120_000 });
  if (r.exitCode !== 0) throw new Error(`clipagem não medida: ${r.stderr.slice(-200)}`);
  try {
    const buf = await readFile(raw);
    const f = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4));
    let n = 0;
    for (let i = 0; i < f.length; i += 1) if (Math.abs(f[i]!) >= 0.999) n += 1;
    return n;
  } finally { await rm(raw, { force: true }); }
}

export function parseSilences(stderr: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let start: number | undefined;
  for (const line of stderr.split("\n")) {
    const s = /silence_start: (-?[\d.]+)/.exec(line); if (s) start = Math.max(0, Number(s[1]));
    const e = /silence_end: ([\d.]+)/.exec(line); if (e && start !== undefined) { out.push({ start: +start.toFixed(2), end: +Number(e[1]).toFixed(2) }); start = undefined; }
  }
  if (start !== undefined) out.push({ start: +start.toFixed(2), end: Number.POSITIVE_INFINITY });
  return out;
}
export async function silences(file: string, seconds: number): Promise<{ start: number; end: number }[]> {
  const r = await runFfmpegCapture(["-i", file, "-vn", "-af", "silencedetect=n=-50dB:d=0.5", "-f", "null", "-"], { timeoutMs: 120_000 });
  return parseSilences(r.stderr).map((s) => ({ start: s.start, end: Number.isFinite(s.end) ? s.end : seconds }));
}

/** Loudness integrada (LUFS) só nos intervalos de fala. */
export async function loudnessIn(file: string, intervals: readonly { from: number; to: number }[]): Promise<number> {
  const sel = intervals.map((i) => `between(t,${i.from.toFixed(3)},${i.to.toFixed(3)})`).join("+") || "1";
  const r = await runFfmpegCapture(["-i", file, "-vn", "-af", `aselect='${sel}',asetpts=N/SR/TB,ebur128=framelog=quiet`, "-f", "null", "-"], { timeoutMs: 120_000 });
  const m = /Integrated loudness:\s*\n\s*I:\s*(-?[\d.]+|-inf) LUFS/.exec(r.stderr);
  if (!m) throw new Error("loudness não medida");
  return m[1] === "-inf" ? -120 : Number(m[1]);
}

export async function measureAudio(input: { voice?: string; music?: string; output: string; seconds: number; speech: readonly { from: number; to: number }[] }): Promise<AudioMeasures> {
  const m: AudioMeasures = { clipped: { final: await clippedSamples(input.output), ...(input.voice ? { voice: await clippedSamples(input.voice) } : {}) }, silences: await silences(input.output, input.seconds) };
  if (input.voice && input.music && input.speech.length) m.speechLoudness = { voice: await loudnessIn(input.voice, input.speech), music: await loudnessIn(input.music, input.speech) };
  return m;
}
