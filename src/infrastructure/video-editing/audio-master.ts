/**
 * Finalização sonora: voz tratada (passa-altas, compressão suave, presença) + trilha (já com ducking exato,
 * ver `score-composer.ts`) → limitador → loudness em DUAS passagens (−14 LUFS integrado, pico −1,5 dBTP).
 * O teto final (−2,9 dBFS) deixa folga para os picos entre amostras que o AAC cria (medido: até +1 dB).
 * A primeira passagem mede; a segunda aplica a correção linear (sem "bombear" o volume).
 */

import { runFfmpegCapture } from "./ffmpeg-media-analysis.js";

// O limitador no FIM (−1 dBFS, sem reajuste de nível): compensação (+3 dB) e presença (+2 dB) sobre uma voz crua perto
// de 0 dBFS clipavam o arquivo tratado (02/12: 111 amostras no limite e o vídeo barrado no controle técnico).
export const VOICE_CHAIN = "highpass=f=80,acompressor=threshold=-18dB:ratio=3:attack=5:release=90:makeup=3,equalizer=f=3000:t=q:w=1:g=2,alimiter=limit=0.89:level=0";

/**
 * Voz tratada num arquivo PRÓPRIO: a mixagem usa este arquivo e a revisão mede ESTE arquivo — o equilíbrio
 * voz × trilha medido é o mesmo que se ouve.
 */
export async function processVoice(input: string, output: string): Promise<void> {
  const r = await runFfmpegCapture(["-y", "-i", input, "-af", `${VOICE_CHAIN},aresample=48000`, "-ac", "1", "-c:a", "pcm_s16le", output], { timeoutMs: 120_000 });
  if (r.exitCode !== 0) throw new Error("falha ao tratar a voz");
}

function graph(hasVoice: boolean, loudnorm: string) {
  return hasVoice
    ? `[1:a][2:a]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.89:level=0,${loudnorm}[a]`
    : `[1:a]alimiter=limit=0.89:level=0,${loudnorm}[a]`;
}

/**
 * AAC seguro: o encoder nativo do FFmpeg, com estéreo por intensidade + substituição perceptual de ruído (padrões),
 * criou +5 dB de pico verdadeiro numa trilha da biblioteca (medido em 01/12: mix −2,7 dBTP → MP4 +2,5 dBTP,
 * determinístico). Sem esses dois recursos o mesmo áudio sai em −2,7 dBTP. A 192 kbps eles não economizam nada audível.
 */
export const AAC_SAFE_ARGS = ["-c:a", "aac", "-b:a", "192k", "-aac_is", "0", "-aac_pns", "0"] as const;
/** Teto de pico verdadeiro MEDIDO no arquivo final (depois do AAC e da muxagem). */
export const FINAL_TRUE_PEAK_MAX = -1;

export type LoudnessMeasure = { integratedLufs: number; truePeakDb: number };

/** Mede loudness integrado e PICO VERDADEIRO (EBU R128, 4× sobreamostrado) do ARQUIVO FINAL; null se não há áudio. */
export async function measureLoudness(file: string): Promise<LoudnessMeasure | null> {
  const r = await runFfmpegCapture(["-nostats", "-i", file, "-map", "0:a:0?", "-af", "ebur128=peak=true", "-f", "null", "-"], { timeoutMs: 180_000 });
  const summary = r.stderr.slice(r.stderr.lastIndexOf("Summary:"));
  const i = /I:\s+(-?[\d.]+|-inf)\s+LUFS/.exec(summary)?.[1];
  const p = /Peak:\s+(-?[\d.]+|-inf)\s+dBFS/.exec(summary)?.[1];
  if (!i || !p || !summary.includes("Summary:")) return null;
  const num = (v: string) => (v === "-inf" ? -Infinity : Number(v));
  return { integratedLufs: num(i), truePeakDb: num(p) };
}

export type MasterResult = LoudnessMeasure & { measuredOn: "final"; reencodes: number; mixTruePeakDb: number };

export async function masterAudio(input: { video: string; music: string; voice?: string; output: string; targetLufs?: number }): Promise<MasterResult> {
  const target = input.targetLufs ?? -14;
  const inputs = ["-i", input.video, "-i", input.music, ...(input.voice ? ["-i", input.voice] : [])];
  const first = `loudnorm=I=${target}:TP=-1.5:LRA=11:print_format=json`;
  const probe = await runFfmpegCapture(["-y", ...inputs, "-filter_complex", graph(Boolean(input.voice), first), "-map", "[a]", "-f", "null", "-"], { timeoutMs: 300_000 });
  const json = probe.stderr.slice(probe.stderr.lastIndexOf("{"), probe.stderr.lastIndexOf("}") + 1);
  const m = JSON.parse(json) as Record<string, string>;
  const second = `loudnorm=I=${target}:TP=-1.5:LRA=11:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true,alimiter=limit=0.72:level=0,aresample=48000`;
  // A mix vai para um WAV intermediário: a codificação final pode ser refeita (com folga) sem refazer a mix.
  const mix = `${input.output}.mix.wav`;
  const mixed = await runFfmpegCapture(["-y", ...inputs, "-filter_complex", graph(Boolean(input.voice), second), "-map", "[a]", "-c:a", "pcm_f32le", mix], { timeoutMs: 300_000 });
  if (mixed.exitCode !== 0) throw new Error(`falha na finalização sonora: ${mixed.stderr.slice(-600)}`);
  const encode = async (gainDb: number, extra: readonly string[]) => {
    const out = await runFfmpegCapture(["-y", "-i", input.video, "-i", mix, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", ...(gainDb ? ["-af", `volume=${gainDb.toFixed(2)}dB`] : []), ...AAC_SAFE_ARGS, ...extra, "-shortest", "-movflags", "+faststart", input.output], { timeoutMs: 300_000 });
    if (out.exitCode !== 0) throw new Error(`falha na codificação do áudio: ${out.stderr.slice(-600)}`);
    const measured = await measureLoudness(input.output);
    if (!measured) throw new Error("o MP4 final ficou sem áudio mensurável");
    return measured;
  };
  // Mede no ARQUIVO FINAL; se o AAC ainda passar do teto, recodifica só o áudio com a folga medida (máx. 2 vezes).
  let measured = await encode(0, []);
  let reencodes = 0, gain = 0;
  while (measured.truePeakDb > FINAL_TRUE_PEAK_MAX && reencodes < 2) {
    gain -= measured.truePeakDb - (FINAL_TRUE_PEAK_MAX - 0.5);
    reencodes += 1;
    measured = await encode(gain, ["-aac_tns", "0"]);
  }
  const { rm } = await import("node:fs/promises");
  await rm(mix, { force: true });
  return { ...measured, measuredOn: "final", reencodes, mixTruePeakDb: Number(m.output_tp ?? NaN) };
}

/** "Sem áudio": remove TODAS as faixas de áudio do MP4 (inclusive a locução crua ou o som de algum material). */
export async function stripAudio(video: string, output: string): Promise<void> {
  const r = await runFfmpegCapture(["-y", "-i", video, "-map", "0:v:0", "-c:v", "copy", "-an", "-movflags", "+faststart", output], { timeoutMs: 120_000 });
  if (r.exitCode !== 0) throw new Error(`falha ao remover o áudio: ${r.stderr.slice(-400)}`);
}

/**
 * Correlação da envoltória (janelas de 50 ms) entre o áudio de ORIGEM do render e o áudio final.
 * Locução desligada + correlação alta = a voz crua vazou para o arquivo final (defeito medido em 01/12: 88%).
 */
export async function envelopeCorrelation(a: string, b: string): Promise<number | null> {
  const { readFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join: joinPath } = await import("node:path");
  let k = 0;
  // Arquivo temporário em /tmp: a pasta do job pode ser só leitura (no contêiner isolado ela é).
  const env = async (file: string) => {
    const raw = joinPath(tmpdir(), `vorix-env-${process.pid}-${Date.now()}-${k++}.f32`);
    const r = await runFfmpegCapture(["-y", "-i", file, "-map", "0:a:0?", "-ac", "1", "-ar", "8000", "-f", "f32le", raw], { timeoutMs: 120_000 });
    if (r.exitCode !== 0) return null;
    const buf = await readFile(raw).catch(() => null);
    await rm(raw, { force: true });
    if (!buf || buf.length < 4 * 400) return null;
    const n = Math.floor(buf.length / 4), win = 400, out: number[] = [];
    for (let i = 0; i + win <= n; i += win) { let s = 0; for (let j = i; j < i + win; j += 1) { const v = buf.readFloatLE(j * 4); s += v * v; } out.push(Math.sqrt(s / win)); }
    return out;
  };
  const [x, y] = await Promise.all([env(a), env(b)]);
  if (!x || !y) return null;
  const n = Math.min(x.length, y.length);
  const mean = (v: number[]) => v.slice(0, n).reduce((s, q) => s + q, 0) / n;
  const mx = mean(x), my = mean(y);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i += 1) { const dx = x[i]! - mx, dy = y[i]! - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
}

/** Monta a faixa de voz: cada fala (WAV mono) no instante dela, silêncio entre elas. */
export async function assembleVoiceTrack(input: { lines: { file: string; at: number; from?: number; to?: number }[]; seconds: number; output: string }): Promise<void> {
  const { readWavMono } = await import("./av-measure.js");
  const { writeWav } = await import("./score-composer.js");
  const rate = 48000;
  const track = new Float32Array(Math.ceil(input.seconds * rate));
  for (const line of input.lines) {
    // Reamostragem de QUALIDADE (filtro longo do FFmpeg) para 48 kHz: interpolação linear criava imagens
    // de alta frequência (brilho metálico e picos que estouram depois do AAC).
    const resampled = `${line.file}.48k.wav`;
    const r = await runFfmpegCapture(["-y", "-i", line.file, "-af", "aresample=48000:filter_size=64:cutoff=0.95", "-ac", "1", "-c:a", "pcm_s16le", resampled], { timeoutMs: 60_000 });
    if (r.exitCode !== 0) throw new Error("falha ao reamostrar a fala");
    const wav = await readWavMono(resampled);
    const start = Math.floor(line.at * rate);
    const a = Math.max(0, Math.floor((line.from ?? 0) * rate));
    const b = Math.min(wav.samples.length, line.to === undefined ? wav.samples.length : Math.ceil(line.to * rate));
    // Rampas de 8 ms nas bordas da fatia (corte na respiração sem clique).
    const ramp = Math.floor(0.008 * rate);
    for (let i = a; i < b && start + i - a < track.length; i += 1) {
      const g = Math.min(1, (i - a) / ramp, (b - 1 - i) / ramp);
      track[start + i - a] += wav.samples[i]! * Math.max(0, g);
    }
  }
  await writeWav(input.output, track, track);
}
