// ANÁLISE DO MOVIMENTO (estúdio, 12/12/2026) — roda DENTRO do contêiner isolado (sem rede), com o Remotion da imagem.
//   node /kit/ferramentas/movimento.mjs [inicio-fim ...]     ex.: node /kit/ferramentas/movimento.mjs 0-6 6-12 12-20
// Renderiza o vídeo INTEIRO em baixa resolução (1/3, mudo) — reaproveitado enquanto /kit/src e /kit/public não mudarem —
// e devolve:
//   /out/movimento/trecho-<a>-<b>.jpg  SEQUÊNCIA DENSA: 6 quadros por segundo, uma linha por segundo, tempo carimbado;
//   /out/movimento/relatorio.json      FATOS medidos (sem IA): mudança visual por segundo, trechos parados, cortes,
//                                      área lisa (fundo chapado) por segundo, visuais distintos e repetidos,
//                                      legibilidade/zonas da interface do app.
// LIMITE: é uma sequência de imagens — mostra evolução, ritmo e composição ao longo do tempo, mas não é assistir ao vídeo
// (não há som, fluidez real nem motion blur percebido). Os números são fatos para orientar, não nota de qualidade.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { join } from "node:path";

const FFMPEG = "/opt/vorix/ffmpeg/ffmpeg";
const OUT = "/out/movimento";
const SEQ_FPS = 6;
const done = (result, code = 0) => { console.log(JSON.stringify(result)); process.exit(code); };

/** Assinatura do que muda o render (código + materiais): igual = reaproveita o vídeo de baixa. */
function signature() {
  const h = createHash("sha256");
  const walk = (dir) => { if (!existsSync(dir)) return; for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) { const p = join(dir, e.name); if (e.isDirectory()) walk(p); else { const s = statSync(p); h.update(`${p}:${s.size}:${s.mtimeMs}\n`); if (/\.(tsx?|json)$/.test(e.name)) h.update(readFileSync(p)); } } };
  walk("/kit/src"); walk("/kit/public");
  return h.digest("hex");
}

/** Mesma conta do render final (16×16 cinza por quadro): movimento quadro a quadro e mudança contra 1 s antes. */
export function motionSeries(raw, fps, n = 256) {
  const motion = [], change1s = [];
  for (let f = 0; (f + 1) * n <= raw.length; f += 1) {
    let diff = 0, far = 0;
    for (let k = 0; k < n; k += 1) { const v = raw[f * n + k]; if (f > 0) diff += Math.abs(v - raw[(f - 1) * n + k]); if (f >= fps) far += Math.abs(v - raw[(f - fps) * n + k]); }
    motion.push(f > 0 ? +(diff / n).toFixed(3) : 0); change1s.push(f >= fps ? +(far / n).toFixed(2) : 0);
  }
  return { motion, change1s };
}

/** Fração de blocos 10×10 "lisos" (desvio < 4 em 0–255) num quadro 90×160 cinza: fundo chapado × imagem/textura. */
export function flatShare(gray, w = 90, h = 160, block = 10) {
  let flat = 0, total = 0;
  for (let by = 0; by + block <= h; by += block) for (let bx = 0; bx + block <= w; bx += block) {
    let s = 0, s2 = 0;
    for (let y = by; y < by + block; y += 1) for (let x = bx; x < bx + block; x += 1) { const v = gray[y * w + x]; s += v; s2 += v * v; }
    const n = block * block, sd = Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2));
    total += 1; if (sd < 4) flat += 1;
  }
  return total ? +(flat / total).toFixed(2) : 0;
}

/**
 * VISUAIS DISTINTOS (12/12/2026): um quadro por segundo (16×16 cinza) agrupado por semelhança — quantos "visuais"
 * diferentes o filme mostra e quais segundos repetem um visual já visto antes (não contíguo). Fato, não nota.
 */
export function distinctLooks(raw, fps, { n = 256, threshold = 14 } = {}) {
  const frames = Math.floor(raw.length / n);
  const groups = [], bySecond = [];
  for (let s = 0; Math.round(s * fps + fps / 2) < frames; s += 1) {
    const f = Math.round(s * fps + fps / 2);
    const sig = raw.subarray(f * n, (f + 1) * n);
    let found = -1;
    for (let g = 0; g < groups.length && found < 0; g += 1) {
      let d = 0; for (let k = 0; k < n; k += 1) d += Math.abs(sig[k] - groups[g][k]);
      if (d / n < threshold) found = g;
    }
    if (found < 0) { groups.push(sig); found = groups.length - 1; }
    bySecond.push(found);
  }
  const returns = [];
  for (let s = 1; s < bySecond.length; s += 1) if (bySecond[s] !== bySecond[s - 1] && bySecond.slice(0, s - 1).includes(bySecond[s])) returns.push(s);
  return { distintos: groups.length, segundos: bySecond.length, porSegundo: bySecond, voltasAoMesmoVisual: returns };
}

/** Fatos por segundo + trechos parados + cortes (puros, testados). */
export function summarize({ motion, change1s, fps, flats, seqFps = SEQ_FPS, stillThreshold = 0.2, minStill = 1.2, cutThreshold = 28 }) {
  const seconds = motion.length / fps;
  const perSecond = [];
  for (let s = 0; s < Math.ceil(seconds); s += 1) {
    const a = s * fps, b = Math.min(motion.length, (s + 1) * fps);
    const m = motion.slice(a, b), c = change1s.slice(a, b), fl = flats.slice(s * seqFps, (s + 1) * seqFps);
    const avg = (x) => (x.length ? +(x.reduce((p, q) => p + q, 0) / x.length).toFixed(2) : 0);
    perSecond.push({ t: s, movimento: avg(m), mudancaContra1sAntes: avg(c), areaLisa: avg(fl) });
  }
  const stills = [];
  let start = -1;
  for (let f = 1; f <= motion.length; f += 1) {
    const quiet = f < motion.length && motion[f] < stillThreshold;
    if (quiet && start < 0) start = f;
    if (!quiet && start >= 0) { const len = (f - start) / fps; if (len >= minStill) stills.push({ em: +(start / fps).toFixed(2), segundos: +len.toFixed(2) }); start = -1; }
  }
  const cuts = [];
  for (let f = 1; f < motion.length; f += 1) if (motion[f] >= cutThreshold) cuts.push(+(f / fps).toFixed(2));
  const flatAvg = flats.length ? +(flats.reduce((p, q) => p + q, 0) / flats.length).toFixed(2) : 0;
  return { segundos: +seconds.toFixed(2), porSegundo: perSecond, trechosParados: stills, cortes: cuts, areaLisaMedia: flatAvg };
}

async function main() {
  const ranges = process.argv.slice(2).map((r) => /^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/.exec(r)).filter(Boolean).map((m) => [Number(m[1]), Number(m[2])]);
  mkdirSync(OUT, { recursive: true });
  const sig = signature();
  const cacheFile = join(OUT, "assinatura.txt"), low = join(OUT, "baixa.mp4"), layoutFile = join(OUT, "layout.json");
  let layout = [];
  let fps = 30;
  const t0 = Date.now();
  if (!(existsSync(low) && existsSync(cacheFile) && readFileSync(cacheFile, "utf8") === sig)) {
    // Remotion da imagem (import tardio: as funções puras acima são testadas fora do contêiner).
    const { bundle } = await import("/app/motion-graphics/node_modules/@remotion/bundler/dist/index.js");
    const { renderMedia, selectComposition } = await import("/app/motion-graphics/node_modules/@remotion/renderer/dist/index.js");
    const serveUrl = await bundle({ entryPoint: "/kit/src/index.tsx", outDir: "/tmp/bundle-mov", publicDir: "/kit/public", enableCaching: false,
      webpackOverride: (c) => ({ ...c, resolve: { ...c.resolve, modules: ["/app/motion-graphics/node_modules", "node_modules"] }, resolveLoader: { ...c.resolveLoader, modules: ["/app/motion-graphics/node_modules", "node_modules"] } }) });
    const CHROME_ROOT = "/app/motion-graphics/node_modules/.remotion/chrome-headless-shell";
    const browserExecutable = existsSync(CHROME_ROOT) ? readdirSync(CHROME_ROOT).map((v) => `${CHROME_ROOT}/${v}/linux64/chrome-headless-shell-linux64/chrome-headless-shell`).find((p) => existsSync(p)) : undefined;
    const chromiumOptions = { gl: "swangle" };
    const inputProps = { probeStep: 15 };
    const onBrowserLog = (log) => { const t = String(log?.text ?? ""); if (t.startsWith("VORIX_LAYOUT ") && layout.length < 600) { try { layout.push(JSON.parse(t.slice(13))); } catch { /* ignora */ } } };
    const composition = await selectComposition({ serveUrl, id: "Video", chromiumOptions, browserExecutable, inputProps });
    fps = composition.fps;
    const parallel = Math.max(1, Math.min(4, Number(process.env.RENDER_CONCURRENCY) || 3));
    await renderMedia({ serveUrl, composition, codec: "h264", outputLocation: low, concurrency: parallel, chromiumOptions, browserExecutable, crf: 30, scale: 1 / 3, muted: true, onBrowserLog, inputProps });
    writeFileSync(layoutFile, JSON.stringify(layout));
    writeFileSync(cacheFile, sig);
  } else layout = JSON.parse(readFileSync(layoutFile, "utf8"));
  const renderMs = Date.now() - t0;
  const probe = (vf) => spawnSync(FFMPEG, ["-hide_banner", "-nostdin", "-i", low, "-vf", vf, "-f", "rawvideo", "-"], { maxBuffer: 512 * 1024 * 1024 });
  const p16 = probe("scale=16:16:flags=area,format=gray");
  if (p16.status !== 0) done({ ok: false, error: `ffmpeg: ${String(p16.stderr).slice(-300)}` }, 2);
  const { motion, change1s } = motionSeries(p16.stdout, fps);
  const pf = probe(`fps=${SEQ_FPS},scale=90:160:flags=area,format=gray`);
  const flats = [];
  for (let i = 0; (i + 1) * 90 * 160 <= pf.stdout.length; i += 1) flats.push(flatShare(pf.stdout.subarray(i * 90 * 160, (i + 1) * 90 * 160)));
  const facts = { ...summarize({ motion, change1s, fps, flats }), visuais: distinctLooks(p16.stdout, fps) };
  // Texto e zonas da interface medidos no DOM renderizado (mesma régua do controle final; fatos, não layout imposto).
  let texto = { medido: false };
  try {
    const { reviewLayout } = await import("/app/dist/application/video-editing/programmatic/render-review.js");
    const l = reviewLayout(layout);
    texto = { medido: true, amostras: l.samples, naZonaDaInterface: l.unsafe.slice(0, 8), cortadoNoQuadro: l.overflow.slice(0, 8), menorFonte: l.minFont ?? null, sobreposicoes: (l.persistentOverlaps ?? l.overlaps ?? []).slice(0, 6) };
  } catch (e) { texto = { medido: false, motivo: String(e?.message ?? e).slice(0, 160) }; }
  // Sequências densas pedidas (padrão: o vídeo inteiro em trechos de até 6 s).
  const total = facts.segundos;
  const wanted = ranges.length ? ranges : Array.from({ length: Math.ceil(total / 6) }, (_, i) => [i * 6, Math.min(total, (i + 1) * 6)]);
  const sharp = createRequire("/app/package.json")("sharp");
  const sheets = [];
  for (const [a, b0] of wanted.slice(0, 6)) {
    const b = Math.min(b0, total);
    if (b <= a) continue;
    const dir = `/tmp/seq-${a}-${b}`;
    rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
    const r = spawnSync(FFMPEG, ["-hide_banner", "-nostdin", "-ss", String(a), "-t", String(b - a), "-i", low, "-vf", `fps=${SEQ_FPS},scale=180:320`, "-q:v", "4", `${dir}/f-%04d.jpg`]);
    if (r.status !== 0) continue;
    const frames = readdirSync(dir).filter((f) => f.endsWith(".jpg")).sort();
    const tw = 180, th = 320, cols = SEQ_FPS, rows = Math.ceil(frames.length / cols);
    const tag = (s) => Buffer.from(`<svg width="${tw}" height="24"><rect width="${tw}" height="24" fill="rgba(0,0,0,.72)"/><text x="6" y="18" font-family="DejaVu Sans, Arial" font-size="16" fill="#ffd84d">${s}</text></svg>`);
    const name = `trecho-${a}-${b}.jpg`.replace(/\.(\d)/g, "_$1");
    await sharp({ create: { width: cols * (tw + 4), height: rows * (th + 4), channels: 3, background: "#ffffff" } })
      .composite(await Promise.all(frames.map(async (f, i) => ({ input: await sharp(join(dir, f)).composite([{ input: tag(`${(a + i / SEQ_FPS).toFixed(2)} s`), top: 0, left: 0 }]).toBuffer(), left: (i % cols) * (tw + 4), top: Math.floor(i / cols) * (th + 4) }))))
      .jpeg({ quality: 80 }).toFile(join(OUT, name));
    sheets.push(join(OUT, name));
  }
  const report = { ok: true, ...facts, texto, pranchas: sheets, renderBaixaMs: renderMs, aviso: "sequência de imagens: mostra evolução e ritmo, não substitui assistir; números são fatos, não nota" };
  writeFileSync(join(OUT, "relatorio.json"), JSON.stringify(report, null, 1));
  done({ ok: true, segundos: facts.segundos, pranchas: sheets, trechosParados: facts.trechosParados, cortes: facts.cortes.length, areaLisaMedia: facts.areaLisaMedia, visuaisDistintos: facts.visuais.distintos, texto: { naZonaDaInterface: texto.naZonaDaInterface?.length ?? null, cortadoNoQuadro: texto.cortadoNoQuadro?.length ?? null, menorFonte: texto.menorFonte?.px ?? null }, relatorio: join(OUT, "relatorio.json") });
}

if (process.argv[1] && process.argv[1].endsWith("movimento.mjs")) main().catch((e) => done({ ok: false, error: String(e?.stack ?? e).slice(0, 1200) }, 1));
