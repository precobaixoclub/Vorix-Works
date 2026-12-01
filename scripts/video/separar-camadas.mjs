// PROTÓTIPO (prova de 01/12): separa base lisa e estampas em camadas a partir de fotos de catálogo com a MESMA imagem de base.
// Vale só para mockups idênticos (conferir erro/“>24”); caminhos da prova, não ligado ao preparo de materiais.
import { createRequire } from "node:module"; import fs from "node:fs";
const sharp = createRequire("C:/Users/Cleverton/Desktop/Zuno/package.json")("sharp");
const W = 1440, H = 1920, OUT = "../camadas"; fs.mkdirSync(OUT, { recursive: true });
const f = fs.readdirSync(".").filter((x) => /-preto\.webp$/.test(x) && !x.startsWith("028")).sort();
const raws = []; for (const x of f) raws.push({ x, d: await sharp(x).removeAlpha().raw().toBuffer() });
const N = W * H, blank = Buffer.alloc(N * 3), lum = (d, p) => 0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2];
// base: só estampas CLARAS votam no peito (a 045 tem tinta escura e deixaria sombra); percentil 35 = tecido limpo
const vote = raws.filter((r) => !r.x.startsWith("045"));
for (let p = 0; p < N; p++) { const o = vote.map((r) => [lum(r.d, p * 3), r]).sort((x, y) => x[0] - y[0]); const u = [o[1][1], o[2][1], o[2][1]]; for (let c = 0; c < 3; c++) blank[p * 3 + c] = Math.round((u[0].d[p * 3 + c] + u[1].d[p * 3 + c] + u[2].d[p * 3 + c]) / 3); }
const bl = await sharp(blank, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer(); fs.writeFileSync(OUT + "/base.png", bl);
const rep = [];
for (const r of raws) {
  const L = Buffer.alloc(N * 4); let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let p = 0; p < N; p++) { const x = p % W, y = (p / W) | 0; if (x < 380 || x > 1060 || y < 320 || y > 1070) continue; const d = Math.max(...[0, 1, 2].map((c) => Math.abs(r.d[p * 3 + c] - blank[p * 3 + c]))); const a = Math.max(0, Math.min(1, (d - 14) / 60)); if (a <= 0) continue; for (let c = 0; c < 3; c++) L[p * 4 + c] = Math.max(0, Math.min(255, Math.round((r.d[p * 3 + c] - (1 - a) * blank[p * 3 + c]) / a))); L[p * 4 + 3] = Math.round(a * 255); if (a > 0.5) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
  const layer = await sharp(L, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
  const rec = await sharp(bl).composite([{ input: layer }]).removeAlpha().raw().toBuffer(); let e = 0, big = 0; for (let i = 0; i < N * 3; i++) { const q = Math.abs(rec[i] - r.d[i]); e += q; if (q > 24) big++; }
  const m = 24, box = { left: Math.max(0, x0 - m), top: Math.max(0, y0 - m), width: x1 - x0 + 2 * m, height: y1 - y0 + 2 * m }, code = r.x.slice(0, 3);
  fs.writeFileSync(`${OUT}/e${code}.png`, await sharp(layer).extract(box).png().toBuffer());
  rep.push({ code, box, erroMedio: +(e / (N * 3)).toFixed(2), pixelsForaDe24: +(100 * big / (N * 3)).toFixed(3) + "%" });
}
fs.writeFileSync(OUT + "/camadas.json", JSON.stringify(rep, null, 1)); for (const r of rep) console.log(r.code, JSON.stringify(r.box), "erro médio", r.erroMedio, "/255; >24:", r.pixelsForaDe24);
const t = await Promise.all(["base.png", ...rep.map((r) => `e${r.code}.png`)].map(async (x, i) => ({ input: await sharp(OUT + "/" + x).resize(250, 300, { fit: "contain", background: "#333" }).flatten({ background: "#333" }).png().toBuffer(), left: (i % 6) * 254, top: ((i / 6) | 0) * 304 })));
await sharp({ create: { width: 6 * 254, height: 608, channels: 3, background: "#fff" } }).composite(t).jpeg().toFile("../camadas.jpg");
