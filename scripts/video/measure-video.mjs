// RÉGUA OBJETIVA (F0) de um MP4: duração, cortes (mudança de cena), % do tempo com movimento visível, maior trecho
// parado, ritmo (mediana entre cortes) e loudness integrada. Mede o que é mensurável — NÃO mede qualidade criativa.
// Uso: node scripts/video/measure-video.mjs <video.mp4> [...]   → JSON por vídeo
import { spawn } from "node:child_process";
import { basename } from "node:path";

const run = (args) => new Promise((ok) => { const p = spawn("ffmpeg", args); let err = ""; p.stderr.on("data", (b) => (err += b)); p.on("close", () => ok(err)); });

async function measure(file) {
  // Diferença média entre quadros consecutivos (luma, 0–255) a 10 fps em resolução reduzida.
  const diff = await run(["-hide_banner", "-i", file, "-vf", "fps=10,scale=216:-2,format=gray,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG", "-f", "null", "-"]);
  const values = [...diff.matchAll(/lavfi\.signalstats\.YAVG=([\d.]+)/g)].map((m) => Number(m[1]));
  const MOVING = 0.6; // abaixo disso o quadro está praticamente parado
  const moving = values.filter((v) => v >= MOVING).length;
  let longest = 0, run0 = 0;
  for (const v of values) { run0 = v < MOVING ? run0 + 1 : 0; longest = Math.max(longest, run0); }
  const scenes = await run(["-hide_banner", "-i", file, "-vf", "select='gt(scene,0.32)',showinfo", "-f", "null", "-"]);
  const cuts = [...scenes.matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1]));
  const loud = await run(["-hide_banner", "-i", file, "-af", "ebur128", "-f", "null", "-"]);
  const lufs = Number(loud.match(/I:\s+(-?[\d.]+) LUFS/g)?.pop()?.match(/-?[\d.]+/)?.[0] ?? NaN);
  const dur = Number(diff.match(/Duration: (\d+):(\d+):([\d.]+)/)?.slice(1).reduce((a, x, i) => a + Number(x) * [3600, 60, 1][i], 0) ?? values.length / 10);
  const gaps = [0, ...cuts, dur].slice(1).map((t, i, arr) => t - (i ? arr[i - 1] : 0)).sort((a, b) => a - b);
  return {
    video: basename(file), seconds: +dur.toFixed(2), cuts: cuts.length, medianShotSeconds: +(gaps[Math.floor(gaps.length / 2)] ?? dur).toFixed(2),
    movingPercent: values.length ? Math.round((moving / values.length) * 100) : 0, longestStillSeconds: +(longest / 10).toFixed(1), meanFrameDiff: values.length ? +(values.reduce((a, b) => a + b, 0) / values.length).toFixed(2) : 0, lufs,
  };
}

const out = [];
for (const file of process.argv.slice(2)) out.push(await measure(file));
console.log(JSON.stringify(out, null, 1));
