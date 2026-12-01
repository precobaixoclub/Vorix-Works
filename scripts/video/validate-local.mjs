// VALIDAÇÃO LOCAL DETERMINÍSTICA (sem IA, sem servidor): renderiza uma composição em baixa resolução e mede TODOS os
// quadros — entradas, saídas e transições inclusive — com as mesmas regras do controle, mais o contraste real do texto
// (compara a cor do texto com o mesmo quadro sem texto). Falha (código 1) se houver defeito.
// Uso: node scripts/video/validate-local.mjs <Video.tsx> <pasta de materiais> <saida> [passo=1] [--sheet=seg,seg]
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..").replace(/\\/g, "/");
const MG = `${ROOT}/motion-graphics/node_modules`;
const sharp = createRequire(`${ROOT}/package.json`)("sharp");
const { bundle } = await import(`file:///${MG}/@remotion/bundler/dist/index.js`);
const { renderFrames, selectComposition } = await import(`file:///${MG}/@remotion/renderer/dist/index.js`);
const P = `file:///${ROOT}/dist/application/video-editing/programmatic`;
const rr = await import(`${P}/render-review.js`);
const { findContentDips } = await import(`${P}/transition-check.js`);
sharp.cache(false); // Windows: não segura os arquivos de quadro abertos
const [videoFile, matDir, outDir, stepArg = "1", sheetArg = ""] = process.argv.slice(2);
const step = Math.max(1, Number(stepArg) || 1);
const work = resolve(outDir, "kit");
rmSync(resolve(outDir), { recursive: true, force: true });
cpSync(process.env.VORIX_KIT_SRC ?? `${ROOT}/assets/video-kit/src`, join(work, "src"), { recursive: true });
mkdirSync(join(work, "src", "video"), { recursive: true });
cpSync(videoFile, join(work, "src", "video", "Video.tsx"));
const mats = JSON.parse(readFileSync(join(matDir, "materials.json"), "utf8"));
const brand = existsSync(join(matDir, "brand.json")) ? readFileSync(join(matDir, "brand.json"), "utf8") : `{"name":"Marca","palette":{"tinta":"#0A0A0A","destaque":"#C9A227","papel":"#F5F2EB"}}`;
writeFileSync(join(work, "src/lib/vorix/materials.ts"), `export const MATERIALS = ${JSON.stringify(mats)} as const;\nexport const BRAND = ${brand} as const;\n`);
const timing = readFileSync(join(matDir, "timing.ts"), "utf8");
writeFileSync(join(work, "src/lib/vorix/timing.ts"), timing);
const times = JSON.parse(/SCENE_TIMES[^=]*=\s*(\[[^;]*\]);/.exec(timing)[1]), seconds = Number(/DURATION_SECONDS\s*=\s*([\d.]+)/.exec(timing)[1]);
mkdirSync(join(work, "public/fonts"), { recursive: true });
for (const f of readdirSync(`${ROOT}/src/infrastructure/rendering/assets`).filter((x) => x.endsWith(".ttf"))) cpSync(`${ROOT}/src/infrastructure/rendering/assets/${f}`, join(work, "public/fonts", f));
for (const f of readdirSync(matDir).filter((x) => /\.(png|jpe?g|webp)$/i.test(x))) cpSync(join(matDir, f), join(work, "public", f));
const t0 = Date.now();
const serveUrl = await bundle({ entryPoint: join(work, "src/index.tsx"), outDir: join(work, "bundle"), publicDir: join(work, "public"), enableCaching: false, webpackOverride: (c) => ({ ...c, resolve: { ...c.resolve, modules: [MG, "node_modules"] }, resolveLoader: { ...c.resolveLoader, modules: [MG, "node_modules"] } }) });
const chromeRoot = `${MG}/.remotion/chrome-headless-shell`;
const browserExecutable = readdirSync(chromeRoot).map((v) => `${chromeRoot}/${v}/win64/chrome-headless-shell-win64/chrome-headless-shell.exe`).find((p) => existsSync(p));
const layout = new Map(), errors = [];
const pass = async (hideText, every, dir) => {
  mkdirSync(join(outDir, dir), { recursive: true });
  const inputProps = { probeEvery: !hideText, probeStep: 1, hideText };
  const composition = await selectComposition({ serveUrl, id: "Video", browserExecutable, inputProps });
  await renderFrames({ serveUrl, composition, inputProps, browserExecutable, imageFormat: "jpeg", jpegQuality: 80, scale: 0.25, concurrency: 4, everyNthFrame: every, outputDir: join(outDir, dir), muted: true, onStart: () => undefined, onFrameUpdate: () => undefined,
    onBrowserLog: (l) => { const m = /^VORIX_LAYOUT (.*)$/.exec(l.text ?? ""); if (m && !hideText) try { const s = JSON.parse(m[1]); layout.set(s.t, s); } catch { /* ilegível */ } else if (l.type === "error") errors.push(l.text.slice(0, 200)); } });
  return composition;
};
const composition = await pass(false, step, "f");
await pass(true, 6, "s");
const samples = [...layout.values()].sort((a, b) => a.t - b.t);
const files = (d) => readdirSync(join(outDir, d)).filter((x) => /\.jpe?g$/.test(x)).sort();
const frameOf = (name) => Number(/(\d+)\.jpe?g$/.exec(name)[1]);
// Queda de conteúdo: a MESMA rotina do controle (brilho médio por quadro 16×16).
const luma = [];
const ff = files("f");
for (const f of ff) { const b = await sharp(readFileSync(join(outDir, "f", f))).resize(16, 16, { fit: "fill" }).greyscale().raw().toBuffer(); luma.push(b.reduce((a, v) => a + v, 0) / b.length); }
const dips = step === 1 ? findContentDips(luma, composition.fps) : [];
const logos = mats.filter((m) => m.kind === "logo").map((m) => m.file);
const lay = rr.reviewLayout(samples);
const text = rr.reviewText(samples, { seconds, cta: process.env.VORIX_CTA ?? "", brand: logos.length ? "x" : undefined, logoFiles: logos });
const problems = [
  ...dips.map((d) => `queda de conteúdo em ${d.at}s (−${Math.round(d.depth * 100)}% por ${d.seconds}s)`),
  ...rr.textProblems(text),
  ...rr.obstructionProblems(rr.reviewObstruction(samples, mats)),
  ...lay.unsafe.map((u) => `texto "${u.text}" na zona da interface (${u.zone}) em ${u.t}s`),
  ...lay.overflow.map((o) => `texto "${o.text}" sai do quadro em ${o.t}s`),
  ...lay.persistentOverlaps.map((o) => `"${o.a}" sobreposto a "${o.b}" em ${o.t}s por ${o.seconds}s`),
  ...rr.emptyBands(samples).map((b) => `faixa vazia de ${Math.round(b.share * 100)}% em ${b.t}s (y ${b.from}–${b.to})`),
  ...(lay.minFont && lay.minFont.px < 36 ? [`texto pequeno: "${lay.minFont.text}" ${lay.minFont.px}px em ${lay.minFont.t}s`] : []),
];
const delay = rr.brandDelay(samples, times.at(-1).start, logos);
if (delay !== null && delay > rr.BRAND_DELAY_MAX) problems.push(`marca ausente nos primeiros ${delay}s do fecho`);
// Texto POUSADO cortado em qualquer quadro (mesmo < 1 s): mais de 0,7 s na tela e ainda < 97% visível.
const runs = new Map(), cut = new Map(); // aparições contínuas de cada texto (o mesmo texto pode voltar noutra cena)
for (const s of samples) for (const i of s.items) {
  if (i.o < 0.9 || (i.vis ?? 1) < 0.1) continue;
  const list = runs.get(i.text) ?? []; let r = list.at(-1);
  if (!r || s.t - r.last > 0.3) { r = { start: s.t, last: s.t, pts: [] }; list.push(r); runs.set(i.text, list); }
  r.last = s.t; r.pts.push([s.t, i.vis ?? 1]);
}
for (const [k, list] of runs) for (const r of list) for (const [at, v] of r.pts) if (at - r.start > 0.7 && r.last - at > 0.5 && v < 0.97) cut.set(k, { t: at, vis: v });
for (const [k, v] of cut) problems.push(`texto pousado "${k}" cortado (${Math.round(v.vis * 100)}% visível) em ${v.t}s`);
// CONTRASTE real (texto × fundo sem texto), só texto pousado; 3:1 = mínimo para texto grande.
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const L = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const low = new Map(); let contrastChecked = 0, worst = 99;
for (const f of files("s")) {
  const frame = frameOf(f), s = layout.get(Math.round((frame / composition.fps) * 100) / 100);
  if (!s) continue;
  const img = sharp(readFileSync(join(outDir, "s", f))); const meta = await img.metadata(); const raw = await img.removeAlpha().raw().toBuffer();
  for (const i of s.items) {
    if (i.o < 0.95 || (i.vis ?? 1) < 0.97 || i.text.length < 2) continue;
    const m = /rgba?\(([^)]+)\)/.exec(i.color ?? ""); if (!m) continue;
    const [r, g, b, a = 1] = m[1].split(",").map(Number); if (a < 0.9) { low.set(i.text, { n: 9, of: 9, worst: 1 }); continue; }
    const lt = L(r, g, b); let sum = 0, n = 0;
    for (let y = Math.max(0, Math.round(i.y / 4)); y < Math.min(meta.height, (i.y + i.h) / 4); y += 2) for (let x = Math.max(0, Math.round(i.x / 4)); x < Math.min(meta.width, (i.x + i.w) / 4); x += 2) { const o = (y * meta.width + x) * 3; const lb = L(raw[o], raw[o + 1], raw[o + 2]); sum += (Math.max(lt, lb) + 0.05) / (Math.min(lt, lb) + 0.05) < 3 ? 1 : 0; n += 1; }
    if (!n) continue; contrastChecked += 1;
    const bad = sum / n; worst = Math.min(worst, 1 - bad); const rec = low.get(i.text) ?? { n: 0, of: 0, worst: 0 }; rec.of += 1; if (bad > 0.3) rec.n += 1; rec.worst = Math.max(rec.worst, bad); low.set(i.text, rec);
  }
}
for (const [k, v] of low) if (v.n / v.of > 0.3) problems.push(`contraste baixo em "${k}": ${Math.round(v.worst * 100)}% do fundo do texto abaixo de 3:1`);
if (sheetArg.startsWith("--sheet=")) {
  const want = sheetArg.slice(8).split(",").map(Number), tiles = [];
  for (const [n, sec] of want.entries()) { const fr = Math.round(sec * composition.fps); const f = ff.reduce((a, b) => (Math.abs(frameOf(b) - fr) < Math.abs(frameOf(a) - fr) ? b : a)); tiles.push({ input: await sharp(join(outDir, "f", f)).resize(270, 480).composite([{ input: Buffer.from(`<svg width="90" height="26"><rect width="90" height="26" fill="rgba(0,0,0,.7)"/><text x="6" y="19" font-family="Arial" font-size="16" fill="#ff0">${sec.toFixed(2)}s</text></svg>`), top: 0, left: 0 }]).toBuffer(), left: (n % 8) * 276, top: Math.floor(n / 8) * 486 }); }
  await sharp({ create: { width: Math.min(8, want.length) * 276, height: Math.ceil(want.length / 8) * 486, channels: 3, background: "#fff" } }).composite(tiles).jpeg({ quality: 84 }).toFile(join(outDir, "sheet.jpg"));
}
const report = { ok: !problems.length, frames: ff.length, measured: samples.length, contrastChecked, seconds, brandDelay: delay, problems: [...new Set(problems)], errors: [...new Set(errors)].slice(0, 3), ms: Date.now() - t0 };
writeFileSync(join(outDir, "report.json"), JSON.stringify(report, null, 1));
writeFileSync(join(outDir, "layout.json"), JSON.stringify(samples));
rmSync(work, { recursive: true, force: true }); rmSync(join(outDir, "s"), { recursive: true, force: true });
if (!process.env.VORIX_KEEP_FRAMES) rmSync(join(outDir, "f"), { recursive: true, force: true });
console.log(JSON.stringify(report));
process.exit(report.ok ? 0 : 1);
