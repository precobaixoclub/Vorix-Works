import sharp from "sharp";
import type { Rect } from "./image-analysis.js";

/**
 * QUALIFICAÇÃO DA CAPTURA REAL (06/12/2026). Achado da 1ª rodada real (Vorix ZA9R): a captura do Bolsão de ideias entrou
 * com os três cards SEM a miniatura — retângulos escuros lisos no lugar da imagem — e a arte foi publicada assim. O
 * piloto conferia só se a captura existia e tinha "cara de interface" (bordas), não se o conteúdo estava completo.
 *
 * Aqui, só pixels (sem IA, custo zero): áreas lisas e retangulares DENTRO do conteúdo (placeholder de imagem, card
 * vazio, bloco de carregamento/skeleton) e a fração da área mostrada que elas ocupam. O fundo da página (a maior área
 * lisa, que encosta na borda) não conta. Texto ilegível e captura irrelevante ficam com o Quality Gate (texto mínimo,
 * funcionalidade); captura antiga, com a seleção (data do arquivo).
 */
export type EmptyArea = Rect & { color: string };
export type CaptureQuality = { emptyAreaRatio: number; emptyAreas: EmptyArea[]; analyzedWidth: number };

const SAMPLE_WIDTH = 320;
/** Área lisa mínima para contar como "vazio" (fração da região analisada) — ícone e botão ficam abaixo. */
const MIN_EMPTY_SHARE = 0.008;
/** Tolerância de cor da área lisa (soma das diferenças RGB para a cor média do componente). */
const FLAT_TOLERANCE = 8;

export async function assessCaptureQuality(data: Buffer, region?: Rect): Promise<CaptureQuality> {
  let pipeline = sharp(data).rotate();
  const sourceWidth = region?.w ?? (await sharp(data).rotate().metadata()).width ?? SAMPLE_WIDTH;
  if (region) pipeline = sharp(await pipeline.extract({ left: Math.max(0, Math.round(region.x)), top: Math.max(0, Math.round(region.y)), width: Math.max(1, Math.round(region.w)), height: Math.max(1, Math.round(region.h)) }).toBuffer());
  const { data: px, info } = await pipeline.resize(SAMPLE_WIDTH).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const total = width * height;
  const label = new Int32Array(total).fill(-1);
  const comps: { sum: [number, number, number]; n: number; x0: number; y0: number; x1: number; y1: number; border: boolean; smooth: number }[] = [];
  const color = (i: number): [number, number, number] => [px[i * channels]!, px[i * channels + 1]!, px[i * channels + 2]!];
  for (let start = 0; start < total; start += 1) {
    if (label[start] !== -1) continue;
    const id = comps.length;
    const seed = color(start);
    const comp = { sum: [0, 0, 0] as [number, number, number], n: 0, x0: width, y0: height, x1: -1, y1: -1, border: false, smooth: 0 };
    const stack = [start];
    label[start] = id;
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % width, y = (i - x) / width;
      const c = color(i);
      comp.sum[0] += c[0]; comp.sum[1] += c[1]; comp.sum[2] += c[2]; comp.n += 1;
      comp.x0 = Math.min(comp.x0, x); comp.x1 = Math.max(comp.x1, x); comp.y0 = Math.min(comp.y0, y); comp.y1 = Math.max(comp.y1, y);
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) comp.border = true;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) {
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const j = ny * width + nx;
        if (label[j] !== -1) continue;
        const d = color(j);
        // Liso de verdade: perto da cor de partida E do vizinho (um degradê "escorrega" e não vira um bloco só).
        if (Math.abs(d[0] - seed[0]) + Math.abs(d[1] - seed[1]) + Math.abs(d[2] - seed[2]) > FLAT_TOLERANCE) continue;
        if (Math.abs(d[0] - c[0]) + Math.abs(d[1] - c[1]) + Math.abs(d[2] - c[2]) > 4) continue;
        label[j] = id;
        stack.push(j);
      }
    }
    comps.push(comp);
  }
  // Fundo da página: o maior componente que encosta na borda (e qualquer outro com a mesma cor e tamanho grande).
  const background = comps.filter((comp) => comp.border).sort((a, b) => b.n - a.n)[0];
  const bgColor = background ? background.sum.map((v) => v / background.n) : undefined;
  const empty: EmptyArea[] = [];
  let emptyPixels = 0;
  for (const comp of comps) {
    if (comp === background || comp.n < total * MIN_EMPTY_SHARE) continue;
    const bw = comp.x1 - comp.x0 + 1, bh = comp.y1 - comp.y0 + 1;
    const fill = comp.n / (bw * bh);
    // Retangular e "de bloco" (proporção até 3:1), fechado pelo conteúdo (não encosta na borda da região). Campo de
    // formulário, botão e faixa de card são largos e baixos (3,4:1 a 8:1 nas capturas reais) — fazem parte da interface.
    if (fill < 0.82 || Math.min(bw, bh) < 8 || bw / bh > 3 || bh / bw > 3 || comp.border) continue;
    const mean = comp.sum.map((v) => v / comp.n);
    // Mesma cor do fundo da página = respiro do layout, não placeholder.
    if (bgColor && Math.abs(mean[0]! - bgColor[0]!) + Math.abs(mean[1]! - bgColor[1]!) + Math.abs(mean[2]! - bgColor[2]!) < 10) continue;
    const scale = sourceWidth / width;
    emptyPixels += comp.n;
    empty.push({ x: Math.round((region?.x ?? 0) + comp.x0 * scale), y: Math.round((region?.y ?? 0) + comp.y0 * scale), w: Math.round(bw * scale), h: Math.round(bh * scale), color: `#${mean.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}` });
  }
  return { emptyAreaRatio: Math.round((emptyPixels / total) * 1000) / 1000, emptyAreas: empty, analyzedWidth: width };
}
