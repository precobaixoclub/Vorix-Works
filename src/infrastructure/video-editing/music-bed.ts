/**
 * Base musical para QUALQUER trilha (biblioteca original Vorix ou música enviada pelo cliente): corta na duração,
 * aplica fade de entrada/saída e DUCKING exato sob a voz (envelope por amostra com ataque/soltura suaves — sem
 * degraus nem cliques). A trilha composta (score-composer) já faz o próprio ducking; esta cobre as demais.
 */
import { readFile, rm } from "node:fs/promises";
import { runFfmpegCapture } from "./ffmpeg-media-analysis.js";
import { writeWav } from "./score-composer.js";

export type DuckSpec = { intervals: readonly { from: number; to: number }[]; depthDb: number; attack?: number; release?: number };

/** Ganho linear no instante t (fades + ducking). Puro, para teste e para a mixagem. */
export function bedGain(t: number, seconds: number, opts: { fadeIn?: number; fadeOut?: number; duck?: DuckSpec; offsetDb?: number } = {}): number {
  const fi = opts.fadeIn ?? 0.4, fo = opts.fadeOut ?? 1.2;
  let g = 10 ** ((opts.offsetDb ?? 0) / 20);
  if (fi > 0 && t < fi) g *= Math.max(0, t / fi);
  if (fo > 0 && t > seconds - fo) g *= Math.max(0, (seconds - t) / fo);
  if (opts.duck?.intervals.length) {
    const a = opts.duck.attack ?? 0.12, r = opts.duck.release ?? 0.35;
    // Profundidade máxima entre os trechos de fala (rampa de ataque antes, soltura depois).
    let depth = 0;
    for (const iv of opts.duck.intervals) {
      const k = t < iv.from - a ? 0 : t < iv.from ? (t - (iv.from - a)) / a : t <= iv.to ? 1 : t < iv.to + r ? 1 - (t - iv.to) / r : 0;
      if (k > depth) depth = k;
    }
    g *= 10 ** ((-opts.duck.depthDb * depth) / 20);
  }
  return g;
}

/** Junta palavras alinhadas em trechos de fala (pausas curtas não soltam a trilha). */
export function speechIntervals(words: readonly { start: number; end: number }[], joinGap = 0.45): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  for (const w of [...words].sort((x, y) => x.start - y.start)) {
    const last = out.at(-1);
    if (last && w.start - last.to <= joinGap) last.to = Math.max(last.to, w.end);
    else out.push({ from: w.start, to: w.end });
  }
  return out;
}

/** Decodifica a trilha (qualquer formato aceito), aplica o envelope e grava WAV estéreo 48 kHz com a duração exata. */
export async function renderMusicBed(input: { music: string; seconds: number; output: string; startAt?: number; duck?: DuckSpec; fadeIn?: number; fadeOut?: number; offsetDb?: number }): Promise<{ loopedSeconds: number }> {
  const SR = 48000;
  const raw = `${input.output}.f32`;
  // Loop quando a música é mais curta que o vídeo (com o fade de saída cobrindo a emenda final).
  const r = await runFfmpegCapture(["-y", "-stream_loop", "-1", "-ss", String(input.startAt ?? 0), "-i", input.music, "-t", String(input.seconds), "-ac", "2", "-ar", String(SR), "-f", "f32le", raw], { timeoutMs: 120_000 });
  if (r.exitCode !== 0) throw new Error(`não foi possível ler a música: ${r.stderr.slice(-300)}`);
  const buf = await readFile(raw);
  await rm(raw, { force: true });
  const frames = Math.floor(buf.length / 8);
  const n = Math.ceil(input.seconds * SR);
  const left = new Float32Array(n), right = new Float32Array(n);
  for (let i = 0; i < n && i < frames; i += 1) {
    const g = bedGain(i / SR, input.seconds, input);
    left[i] = buf.readFloatLE(i * 8) * g;
    right[i] = buf.readFloatLE(i * 8 + 4) * g;
  }
  await writeWav(input.output, left, right);
  return { loopedSeconds: frames / SR };
}
