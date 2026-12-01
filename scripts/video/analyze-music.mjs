// ANÁLISE MUSICAL determinística da biblioteca (FFmpeg + cálculo próprio, sem ferramenta nova): para cada faixa,
// fase da batida (alinhada ao BPM do catálogo), energia por compasso, crescimento e pontos de IMPACTO (compassos onde a
// energia salta). Gravada em assets/music-library/catalog.json → `analysis`. A montagem usa isso para cortar na batida
// e escolher o trecho da faixa em que o impacto cai no fecho.
// Uso: node scripts/video/analyze-music.mjs [pasta da biblioteca]
import { readFile, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { join, resolve } from "node:path";

const dir = resolve(process.argv[2] ?? "assets/music-library");
const SR = 11025, HOP = 110; // ~10 ms
const decode = (file) => new Promise((ok, fail) => {
  const p = spawn("ffmpeg", ["-v", "error", "-i", file, "-ac", "1", "-ar", String(SR), "-f", "f32le", "-"]);
  const chunks = []; p.stdout.on("data", (c) => chunks.push(c)); p.on("close", (c) => (c === 0 ? ok(Buffer.concat(chunks)) : fail(new Error(`ffmpeg ${c}`))));
});

export function analyzeSamples(buf, bpm) {
  const n = Math.floor(buf.length / 4);
  const frames = Math.floor(n / HOP);
  const rms = new Float64Array(frames);
  for (let f = 0; f < frames; f += 1) { let s = 0; for (let i = f * HOP; i < (f + 1) * HOP; i += 1) { const v = buf.readFloatLE(i * 4); s += v * v; } rms[f] = Math.sqrt(s / HOP); }
  // Força de ataque (onset): aumento positivo de energia log entre janelas.
  const onset = new Float64Array(frames);
  for (let f = 1; f < frames; f += 1) onset[f] = Math.max(0, Math.log1p(rms[f] * 50) - Math.log1p(rms[f - 1] * 50));
  const hopS = HOP / SR, beat = 60 / bpm;
  // Fase: o deslocamento (0..1 batida) que maximiza o ataque somado nas posições da grade.
  let best = { phase: 0, score: -1 };
  for (let k = 0; k < 100; k += 1) {
    const phase = (k / 100) * beat; let score = 0;
    for (let t = phase; t < frames * hopS; t += beat) { const f = Math.round(t / hopS); for (let d = -2; d <= 2; d += 1) score += onset[f + d] ?? 0; }
    if (score > best.score) best = { phase, score };
  }
  const seconds = frames * hopS;
  const beats = []; for (let t = best.phase; t < seconds - 0.05; t += beat) beats.push(+t.toFixed(3));
  // Compasso 4/4: o tempo forte é a batida (de cada grupo de 4) com mais ataque somado.
  const strength = (b) => { const f = Math.round(b / hopS); let s = 0; for (let d = -2; d <= 2; d += 1) s += onset[f + d] ?? 0; return s; };
  let down = 0, dmax = -1; for (let o = 0; o < 4; o += 1) { let s = 0; for (let i = o; i < beats.length; i += 4) s += strength(beats[i]); if (s > dmax) { dmax = s; down = o; } }
  const bars = []; for (let i = down; i < beats.length; i += 4) bars.push(beats[i]);
  const energy = bars.map((b, i) => { const a = Math.round(b / hopS), z = Math.round((bars[i + 1] ?? seconds) / hopS); let s = 0; for (let f = a; f < z; f += 1) s += rms[f]; return s / Math.max(1, z - a); });
  const maxE = Math.max(...energy, 1e-9);
  const norm = energy.map((e) => +(e / maxE).toFixed(3));
  // Impacto: compasso cuja energia salta ≥ 18% sobre a média dos 2 anteriores (entrada de bateria, drop, refrão).
  const impacts = bars.map((b, i) => ({ at: b, jump: i >= 2 ? norm[i] - (norm[i - 1] + norm[i - 2]) / 2 : 0, energy: norm[i] })).filter((x) => x.jump >= 0.18).map((x) => ({ at: +x.at.toFixed(3), jump: +x.jump.toFixed(3), energy: x.energy }));
  return { bpm, beatSeconds: +beat.toFixed(4), phase: +best.phase.toFixed(3), downbeatOffset: down, bars: bars.map((b) => +b.toFixed(3)), barEnergy: norm, impacts, seconds: +seconds.toFixed(2) };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/")}` || process.argv[1].endsWith("analyze-music.mjs")) {
  const catalogFile = join(dir, "catalog.json");
  const catalog = JSON.parse(await readFile(catalogFile, "utf8"));
  for (const t of catalog.tracks) {
    const a = analyzeSamples(await decode(join(dir, t.file)), t.bpm);
    t.analysis = { ...a, version: 1 };
    console.log(t.id, `bpm ${a.bpm} fase ${a.phase}s tempo-forte +${a.downbeatOffset}`, "impactos", a.impacts.map((x) => `${x.at}s(+${x.jump})`).join(" "), "energia", a.barEnergy.slice(0, 12).join(" "));
  }
  await writeFile(catalogFile, `${JSON.stringify(catalog, null, 2)}\n`);
}
