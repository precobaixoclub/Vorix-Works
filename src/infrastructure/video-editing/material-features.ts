/**
 * Medidas de pixel para a inteligência de materiais (sem IA): nitidez, borda, hash perceptual, preenchimento e a relação
 * "mesma base" entre pares (fração diferente FORA da região que muda) — generaliza o protótipo de camadas da CMKV.
 */
import sharp from "sharp";
import type { ImageFeatures, SharedBase } from "../../application/video-editing/programmatic/material-assessment.js";

const GW = 144, GH = 192;
type Measured = { features: ImageFeatures; grid: Buffer; aspect: number };

export async function measureImage(id: string, file: string | Buffer): Promise<Measured> {
  const img = sharp(file).rotate();
  const meta = await img.metadata();
  const width = meta.width ?? 0, height = meta.height ?? 0;
  const g512 = await sharp(file).rotate().greyscale().resize(512, 512, { fit: "inside" }).raw().toBuffer({ resolveWithObject: true });
  const { data, info } = g512; const W = info.width, H = info.height;
  let sum = 0, sq = 0, n = 0;
  for (let y = 1; y < H - 1; y += 1) for (let x = 1; x < W - 1; x += 1) { const p = y * W + x; const l = 4 * data[p]! - data[p - 1]! - data[p + 1]! - data[p - W]! - data[p + W]!; sum += l; sq += l * l; n += 1; }
  const sharpness = +(sq / n - (sum / n) ** 2).toFixed(1);
  const bw = Math.max(2, Math.round(Math.min(W, H) * 0.04));
  const border: number[] = [];
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if (x < bw || y < bw || x >= W - bw || y >= H - bw) border.push(data[y * W + x]!);
  const mean = border.reduce((a, b) => a + b, 0) / border.length;
  const borderStd = +Math.sqrt(border.reduce((a, b) => a + (b - mean) ** 2, 0) / border.length).toFixed(1);
  let fill = 0; for (let i = 0; i < data.length; i += 1) if (Math.abs(data[i]! - mean) > 25) fill += 1;
  const h9 = await sharp(file).rotate().greyscale().resize(9, 8, { fit: "fill" }).raw().toBuffer();
  let bits = ""; for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) bits += h9[y * 9 + x]! > h9[y * 9 + x + 1]! ? "1" : "0";
  const dhash = BigInt(`0b${bits}`).toString(16).padStart(16, "0");
  const grid = await sharp(file).rotate().greyscale().resize(GW, GH, { fit: "fill" }).raw().toBuffer();
  return { features: { id, width, height, sharpness, borderStd, dhash, subjectFill: +(fill / data.length).toFixed(2) }, grid, aspect: width / Math.max(1, height) };
}

/** Mesma base: mesmo formato; a diferença concentrada numa região compacta; fora dela, quase nada muda. */
export function sharedBase(a: Measured, b: Measured): SharedBase | undefined {
  if (Math.abs(a.aspect - b.aspect) > 0.01) return undefined;
  let x0 = GW, y0 = GH, x1 = -1, y1 = -1;
  const diff = new Uint8Array(GW * GH);
  for (let p = 0; p < GW * GH; p += 1) if (Math.abs(a.grid[p]! - b.grid[p]!) > 18) { diff[p] = 1; const x = p % GW, y = (p / GW) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 < 0) return { a: a.features.id, b: b.features.id, region: { x: 0, y: 0, w: 0, h: 0 }, outsideDiff: 0 };
  // Região = caixa dos 95% centrais da diferença (ruído isolado não infla a caixa).
  const xs: number[] = [], ys: number[] = [];
  for (let p = 0; p < GW * GH; p += 1) if (diff[p]) { xs.push(p % GW); ys.push((p / GW) | 0); }
  xs.sort((m, n) => m - n); ys.sort((m, n) => m - n);
  const q = (v: number[], t: number) => v[Math.min(v.length - 1, Math.max(0, Math.round(t * (v.length - 1))))]!;
  const rx0 = q(xs, 0.025), rx1 = q(xs, 0.975), ry0 = q(ys, 0.025), ry1 = q(ys, 0.975);
  let outside = 0, total = 0;
  for (let p = 0; p < GW * GH; p += 1) { const x = p % GW, y = (p / GW) | 0; if (x >= rx0 && x <= rx1 && y >= ry0 && y <= ry1) continue; total += 1; if (diff[p]) outside += 1; }
  return { a: a.features.id, b: b.features.id, region: { x: rx0 / GW, y: ry0 / GH, w: (rx1 - rx0 + 1) / GW, h: (ry1 - ry0 + 1) / GH }, outsideDiff: +(outside / Math.max(1, total)).toFixed(4) };
}

export async function measureMaterials(files: readonly { id: string; file: string | Buffer }[]): Promise<{ images: ImageFeatures[]; pairs: SharedBase[] }> {
  const m: Measured[] = [];
  for (const f of files) m.push(await measureImage(f.id, f.file));
  const pairs: SharedBase[] = [];
  for (let i = 0; i < m.length; i += 1) for (let j = i + 1; j < m.length; j += 1) { const s = sharedBase(m[i]!, m[j]!); if (s) pairs.push(s); }
  return { images: m.map((x) => x.features), pairs };
}
