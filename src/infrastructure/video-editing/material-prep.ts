/**
 * PREPARAÇÃO AUTOMÁTICA DE MATERIAIS (genérica, qualquer empresa) para o fluxo programático:
 * - captura de interface (gravador por receita): recorta em alta resolução os ELEMENTOS MEDIDOS de cada parada
 *   (componentes reais isolados), recusa captura vencida e, por padrão, não isola elementos de preço;
 * - foto de produto: remove o fundo quando ele é liso (cantos uniformes e claros/escuros); senão usa a foto inteira;
 * - logo e demais imagens: passam como estão.
 * Nada é inventado: só pixels reais dos materiais da marca.
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { runFfmpegCapture } from "./ffmpeg-media-analysis.js";

export type Box = { x: number; y: number; w: number; h: number };
export type Capture = { capturedAt: string; width: number; height: number; seconds: number; stops: { at: number; label?: string; elements: Record<string, Box> }[] };
/** `print`: caixa da estampa na foto (frações); `of`: foto de origem de um recorte/close. */
export type PreparedMaterial = { file: string; kind: "image" | "screen_recording" | "logo" | "product_cutout" | "ui_element" | "photo" | "print_cutout" | "detail"; width: number; height: number; label: string; evidence?: string; print?: { x: number; y: number; w: number; h: number }; of?: string;
  /** Recorte da estampa: fração dos pixels do desenho que é escura (traço escuro some em fundo escuro). */
  darkInk?: number };

const PRICE = /(^|_)r_\d|preco|price|valor|desconto|cupom/i;

/** Elementos medidos que valem recorte: visíveis por inteiro, tamanho útil, sem preço (por padrão), sem duplicatas. */
export function selectElements(capture: Capture, opts: { excludePrices?: boolean; max?: number } = {}): { stop: number; at: number; name: string; box: Box }[] {
  const out: { stop: number; at: number; name: string; box: Box; area: number }[] = [];
  capture.stops.forEach((s, i) => {
    for (const [name, b] of Object.entries(s.elements)) {
      if (b.y < -0.005 || b.y + b.h > 1.005 || b.x < -0.005 || b.x + b.w > 1.005) continue;
      if (b.w < 0.3 || b.h < 0.04 || b.h > 0.85) continue;
      if ((opts.excludePrices ?? true) && PRICE.test(name)) continue;
      if (/^botao_/.test(name)) continue;
      const area = b.w * b.h;
      const dup = out.find((o) => Math.abs(o.box.x - b.x) < 0.02 && Math.abs(o.box.w - b.w) < 0.03 && Math.abs(o.box.h - b.h) < 0.03 && o.name.replace(/_+$/, "") === name.replace(/_+$/, ""));
      if (dup) continue;
      out.push({ stop: i, at: s.at, name, box: b, area });
    }
  });
  return out.sort((a, b) => b.area - a.area).slice(0, opts.max ?? 8).map(({ area: _a, ...rest }) => rest);
}

export function captureAgeHours(capture: Capture, now = new Date()): number {
  return (now.getTime() - Date.parse(capture.capturedAt)) / 3_600_000;
}

/** Recorta os elementos escolhidos do vídeo da captura (quadro do instante medido, resolução nativa). */
export async function cropCaptureElements(videoPath: string, capture: Capture, outDir: string, opts: { excludePrices?: boolean; max?: number; maxAgeHours?: number; prefix?: string } = {}): Promise<PreparedMaterial[]> {
  if (captureAgeHours(capture) > (opts.maxAgeHours ?? 24)) throw new Error(`captura com ${captureAgeHours(capture).toFixed(0)} h: preço, oferta e nota podem ter mudado — capture de novo`);
  await mkdir(outDir, { recursive: true });
  const prepared: PreparedMaterial[] = [];
  for (const e of selectElements(capture, opts)) {
    const px = { x: Math.max(0, Math.round(e.box.x * capture.width)), y: Math.max(0, Math.round(e.box.y * capture.height)), w: Math.round(e.box.w * capture.width), h: Math.round(e.box.h * capture.height) };
    px.w = Math.min(px.w, capture.width - px.x); px.h = Math.min(px.h, capture.height - px.y);
    const file = `${opts.prefix ?? "ui"}-${e.name.replace(/[^a-z0-9_-]/gi, "").slice(0, 40)}.png`;
    const r = await runFfmpegCapture(["-y", "-ss", String(Math.min(e.at + 0.15, capture.seconds)), "-i", videoPath, "-frames:v", "1", "-vf", `crop=${px.w}:${px.h}:${px.x}:${px.y}`, join(outDir, file)], { timeoutMs: 60_000 });
    if (r.exitCode !== 0) continue;
    prepared.push({ file, kind: "ui_element", width: px.w, height: px.h, label: `elemento real da interface: ${e.name.replace(/_/g, " ")}`, evidence: `${e.name} (medido em ${e.at.toFixed(1)} s da captura de ${capture.capturedAt})` });
  }
  return prepared;
}

/**
 * Produto recortado do fundo quando o fundo é LISO (cantos uniformes). Procura o maior bloco claro uniforme
 * (cartão/fundo branco) e recorta o objeto dentro dele; transparência com borda suave. null = fundo complexo.
 */
export async function cutoutProduct(imagePath: string, outPath: string): Promise<{ width: number; height: number } | null> {
  const { data, info } = await sharp(imagePath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, C = 4;
  const px = (x: number, y: number) => { const i = (y * W + x) * C; return [data[i]!, data[i + 1]!, data[i + 2]!]; };
  // Fundo: tom predominante entre pixels claros do miolo (cartão branco dentro de uma página escura também conta).
  const light = (v: number[]) => Math.min(v[0]!, v[1]!, v[2]!) > 232;
  let lx0 = W, ly0 = H, lx1 = 0, ly1 = 0, lightCount = 0;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (light(px(x, y))) { lightCount += 1; if (x < lx0) lx0 = x; if (x > lx1) lx1 = x; if (y < ly0) ly0 = y; if (y > ly1) ly1 = y; }
  if (lightCount < (W * H) / 4 / 5) return null; // sem fundo claro dominante: não recorta (não inventa contorno)
  const M = Math.round(Math.min(lx1 - lx0, ly1 - ly0) * 0.03);
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let y = ly0 + M; y < ly1 - M; y += 1) for (let x = lx0 + M; x < lx1 - M; x += 1) { const v = px(x, y); if (Math.min(v[0]!, v[1]!, v[2]!) < 200) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  if (x1 <= x0 || y1 <= y0) return null;
  const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.04);
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad);
  const cut = await sharp(imagePath).extract({ left: x0, top: y0, width: x1 - x0, height: y1 - y0 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const d = cut.data;
  for (let i = 0; i < d.length; i += 4) { const m = Math.min(d[i]!, d[i + 1]!, d[i + 2]!); if (m > 240) d[i + 3] = 0; else if (m > 222) d[i + 3] = Math.round((255 * (240 - m)) / 18); }
  await sharp(d, { raw: cut.info }).png().toFile(outPath);
  return { width: cut.info.width, height: cut.info.height };
}
