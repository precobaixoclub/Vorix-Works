import sharp from "sharp";
import { sha256Prefix, type Rect } from "./image-analysis.js";
import { applyHomography, homography, type Point, type Quad } from "./perspective-warp.js";

/**
 * TELA REAL DENTRO DE UM APARELHO DA CENA (03/12/2026) — genérico, para qualquer empresa da Vorix.
 *
 * A IA gera a cena com um aparelho de verdade (celular, notebook, tablet, monitor) cuja tela vem preenchida de verde
 * chroma liso. Aqui a tela é DETECTADA (maior região chroma → quadrilátero pelos cantos extremos), a captura REAL do
 * site/sistema é encaixada por homografia (perspectiva), só onde havia verde (o que estiver na frente da tela — dedo,
 * reflexo de objeto — continua na frente: oclusão), com borda sem halo verde (despill), brilho de vidro discreto e
 * luz ajustada ao ambiente. A IA nunca desenha a interface: os pixels da tela são a captura, transformada só
 * geometricamente (fidelidade por construção). As medições vão para o Quality Gate.
 */

export type DeviceKind = "phone" | "laptop" | "tablet" | "monitor";
export const DEVICE_KINDS: readonly DeviceKind[] = ["phone", "laptop", "tablet", "monitor"];

/** Chave da tela na cena gerada (cor que a IA preenche e o detector procura). */
export const SCREEN_KEY = { hex: "#00FF00", name: "verde chroma puro (#00FF00)" } as const;

/** Força do verde chroma em um pixel: 0 (não é a tela) … 1 (tela pura). Rampa suave = borda antisserrilhada. */
export function keyStrength(r: number, g: number, b: number): number {
  const dominance = g - Math.max(r, b);
  if (g < 110 || dominance < 40) return 0;
  return Math.max(0, Math.min(1, (dominance - 40) / 70));
}

export type DetectedScreen = {
  quad: Quad;
  /** Pixels chroma da maior região (área visível da tela). */
  keyPixels: number;
  /** Área do quadrilátero (px²). */
  quadArea: number;
  /** keyPixels / quadArea — baixo = tela muito coberta ou forma que não é um quadrilátero. */
  fill: number;
  /** Fração do quadro ocupada pela tela. */
  areaRatio: number;
  /** Largura/altura média da tela (pela média dos lados opostos). */
  aspect: number;
  /** Maior razão entre lados opostos (1 = frontal; >2 = perspectiva extrema). */
  perspective: number;
  convex: boolean;
};

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const area = (q: Quad) => Math.abs(q.reduce((sum, p, i) => { const n = q[(i + 1) % 4]!; return sum + p.x * n.y - n.x * p.y; }, 0)) / 2;
const convex = (q: Quad) => {
  const signs = q.map((p, i) => { const a = q[(i + 1) % 4]!, b = q[(i + 2) % 4]!; return Math.sign((a.x - p.x) * (b.y - a.y) - (a.y - p.y) * (b.x - a.x)); });
  return signs.every((s) => s === signs[0]) && signs[0] !== 0;
};

/**
 * Detecta a tela chroma numa imagem RGBA bruta. Componentes conexos numa grade reduzida (4×) para escolher a MAIOR
 * região (um reflexo verde solto não engana), cantos pelos extremos de x+y e x−y na resolução cheia.
 */
export function detectKeyedScreen(image: { data: Buffer; width: number; height: number; channels?: number }): DetectedScreen | undefined {
  const { data, width, height } = image;
  const ch = image.channels ?? 4;
  const step = 4;
  const gw = Math.ceil(width / step), gh = Math.ceil(height / step);
  const grid = new Uint8Array(gw * gh);
  for (let gy = 0; gy < gh; gy += 1) {
    for (let gx = 0; gx < gw; gx += 1) {
      const x = Math.min(width - 1, gx * step + 2), y = Math.min(height - 1, gy * step + 2);
      const i = (y * width + x) * ch;
      if (keyStrength(data[i]!, data[i + 1]!, data[i + 2]!) > 0.5) grid[gy * gw + gx] = 1;
    }
  }
  const label = new Int32Array(gw * gh).fill(-1);
  let best = -1, bestSize = 0;
  const queue = new Int32Array(gw * gh);
  for (let start = 0; start < grid.length; start += 1) {
    if (!grid[start] || label[start] !== -1) continue;
    let head = 0, tail = 0, size = 0;
    queue[tail++] = start; label[start] = start;
    while (head < tail) {
      const cell = queue[head++]!; size += 1;
      const cx = cell % gw, cy = (cell - cx) / gw;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
        const n = ny * gw + nx;
        if (grid[n] && label[n] === -1) { label[n] = start; queue[tail++] = n; }
      }
    }
    if (size > bestSize) { bestSize = size; best = start; }
  }
  if (best < 0 || bestSize < 40) return undefined;
  let tl = { x: 0, y: 0, s: Infinity }, br = { x: 0, y: 0, s: -Infinity }, tr = { x: 0, y: 0, s: -Infinity }, bl = { x: 0, y: 0, s: Infinity };
  let keyPixels = 0;
  // Bordas da região por linha e por coluna: cada lado da tela vira uma reta ajustada (canto coberto é reconstruído).
  const rowMin = new Int32Array(height).fill(-1), rowMax = new Int32Array(height).fill(-1), colMin = new Int32Array(width).fill(-1), colMax = new Int32Array(width).fill(-1);
  for (let y = 0; y < height; y += 1) {
    const gy = Math.min(gh - 1, Math.floor(y / step));
    for (let x = 0; x < width; x += 1) {
      const gx = Math.min(gw - 1, Math.floor(x / step));
      // Vizinhança da região escolhida (a borda antisserrilhada fica na célula ao lado).
      let near = false;
      for (let oy = -1; oy <= 1 && !near; oy += 1) for (let ox = -1; ox <= 1 && !near; ox += 1) {
        const nx = gx + ox, ny = gy + oy;
        if (nx >= 0 && ny >= 0 && nx < gw && ny < gh && label[ny * gw + nx] === best) near = true;
      }
      if (!near) continue;
      const i = (y * width + x) * ch;
      if (keyStrength(data[i]!, data[i + 1]!, data[i + 2]!) <= 0.5) continue;
      keyPixels += 1;
      if (rowMin[y] === -1 || x < rowMin[y]!) rowMin[y] = x; if (x > rowMax[y]!) rowMax[y] = x;
      if (colMin[x] === -1 || y < colMin[x]!) colMin[x] = y; if (y > colMax[x]!) colMax[x] = y;
      const s = x + y, d = x - y;
      if (s < tl.s) tl = { x, y, s }; if (s > br.s) br = { x, y, s };
      if (d > tr.s) tr = { x, y, s: d }; if (d < bl.s) bl = { x, y, s: d };
    }
  }
  // +1 nos cantos da direita/baixo: o pixel inclusive vira a aresta.
  const extremes: Quad = [{ x: tl.x, y: tl.y }, { x: tr.x + 1, y: tr.y }, { x: br.x + 1, y: br.y + 1 }, { x: bl.x, y: bl.y + 1 }];
  const quad = fittedQuad(extremes, { rowMin, rowMax, colMin, colMax }) ?? extremes;
  const quadArea = area(quad);
  if (quadArea < 1) return undefined;
  const top = dist(quad[0], quad[1]), bottom = dist(quad[3], quad[2]), left = dist(quad[0], quad[3]), right = dist(quad[1], quad[2]);
  return {
    quad, keyPixels, quadArea, fill: keyPixels / quadArea, areaRatio: quadArea / (width * height),
    aspect: (top + bottom) / Math.max(1, left + right),
    perspective: Math.max(top / Math.max(1, bottom), bottom / Math.max(1, top), left / Math.max(1, right), right / Math.max(1, left)),
    convex: convex(quad),
  };
}

/** Reta robusta (mínimos quadrados aparados): descarta o que foge da reta (borda de objeto na frente da tela). */
function robustLine(points: ReadonlyArray<[number, number]>): { a: number; b: number } | undefined {
  let pts = points;
  let line: { a: number; b: number } | undefined;
  for (let pass = 0; pass < 4 && pts.length >= 8; pass += 1) {
    const n = pts.length;
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const [x, y] of pts) { sx += x; sy += y; sxx += x * x; sxy += x * y; }
    const den = n * sxx - sx * sx;
    if (Math.abs(den) < 1e-9) return line;
    const a = (n * sxy - sx * sy) / den, b = (sy - a * sx) / n;
    line = { a, b };
    const residuals = pts.map(([x, y]) => Math.abs(y - (a * x + b))).sort((p, q) => p - q);
    const limit = Math.max(2.5, residuals[Math.floor(residuals.length * 0.6)]! * 2.5);
    const kept = pts.filter(([x, y]) => Math.abs(y - (a * x + b)) <= limit);
    if (kept.length === pts.length) break;
    pts = kept;
  }
  return line;
}

/**
 * Cantos pela interseção dos 4 lados ajustados (topo/base: y = a·x + b; esquerda/direita: x = a·y + b), usando só o
 * miolo de cada lado (longe dos cantos). Um canto coberto por um objeto na frente da tela é reconstruído pelos lados.
 */
function fittedQuad(rough: Quad, edges: { rowMin: Int32Array; rowMax: Int32Array; colMin: Int32Array; colMax: Int32Array }): Quad | undefined {
  const [tl, tr, br, bl] = rough;
  const span = (from: number, to: number) => { const lo = Math.ceil(Math.min(from, to)), hi = Math.floor(Math.max(from, to)); const pad = (hi - lo) * 0.12; return [Math.ceil(lo + pad), Math.floor(hi - pad)] as const; };
  const collect = (arr: Int32Array, [lo, hi]: readonly [number, number]) => { const out: Array<[number, number]> = []; for (let i = Math.max(0, lo); i <= Math.min(arr.length - 1, hi); i += 1) if (arr[i]! >= 0) out.push([i, arr[i]!]); return out; };
  const top = robustLine(collect(edges.colMin, span(tl.x, tr.x)));
  const bottom = robustLine(collect(edges.colMax, span(bl.x, br.x)).map(([x, y]) => [x, y + 1] as [number, number]));
  const left = robustLine(collect(edges.rowMin, span(tl.y, bl.y)));
  const right = robustLine(collect(edges.rowMax, span(tr.y, br.y)).map(([y, x]) => [y, x + 1] as [number, number]));
  if (!top || !bottom || !left || !right) return undefined;
  // y = a1·x + b1 com x = a2·y + b2  →  x = (a2·b1 + b2) / (1 − a2·a1)
  const meet = (h: { a: number; b: number }, v: { a: number; b: number }): Point | undefined => { const den = 1 - v.a * h.a; if (Math.abs(den) < 1e-6) return undefined; const x = (v.a * h.b + v.b) / den; return { x, y: h.a * x + h.b }; };
  const corners = [meet(top, left), meet(top, right), meet(bottom, right), meet(bottom, left)];
  if (corners.some((p) => !p || !Number.isFinite(p.x) || !Number.isFinite(p.y))) return undefined;
  const quad = corners as Quad;
  // Sanidade: cada canto ajustado perto do grosseiro (no máximo 25% da diagonal) — senão fica o grosseiro.
  const diag = Math.hypot(br.x - tl.x, br.y - tl.y);
  return quad.every((p, i) => Math.hypot(p.x - rough[i]!.x, p.y - rough[i]!.y) <= diag * 0.25) ? quad : undefined;
}

/** Recorte da captura no formato da tela: parte da região pedida (ou do foco), corta para a proporção do aparelho. */
export function regionForScreen(capture: { width: number; height: number; focus?: Rect }, aspect: number, requested?: Rect): Rect {
  const base = requested && requested.w > 8 && requested.h > 8 ? requested : capture.focus && capture.focus.w > 0 ? capture.focus : { x: 0, y: 0, w: capture.width, h: capture.height };
  let w = base.w, h = base.h;
  if (w / h > aspect) w = h * aspect; else h = w / aspect;
  // Região pequena demais para a tela (letra enorme e borrada) — abre até a proporção caber na captura.
  const minW = Math.min(capture.width, aspect >= 1 ? 900 : 400);
  if (w < minW) { w = minW; h = w / aspect; }
  if (h > capture.height) { h = capture.height; w = h * aspect; }
  if (w > capture.width) { w = capture.width; h = w / aspect; }
  const cx = base.x + base.w / 2;
  const x = Math.max(0, Math.min(capture.width - w, cx - w / 2));
  // Vertical: o topo da região (cabeçalho e título da página ficam à vista).
  const y = Math.max(0, Math.min(capture.height - h, base.y));
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}

export type DeviceCompositeEvidence = {
  composited: true; captureId: string; captureSha256: string; feature?: string; quad: Quad; legibilityScale: number; renderedTextPx: number; screenRect: Rect;
  device: { kind: DeviceKind; fill: number; areaRatio: number; aspect: number; captureAspect: number; aspectError: number; perspective: number; convex: boolean; occludedRatio: number; residualKeyRatio: number; region: Rect };
};

/** CSS px de uma linha de texto típica de interface (corpo 13–14 px) — o mesmo critério das outras composições de tela. */
const UI_TEXT_CSS_PX = 13;

/**
 * Encaixa a captura REAL na tela chroma da cena (`base`, já no tamanho do quadro). Lança QUALITY_DEVICE quando a tela
 * não existe ou é inutilizável (o pipeline gera de novo com correção ou cai para outra composição).
 */
export async function composeIntoDevice(base: Buffer, capture: { id: string; data: Buffer; devicePixelRatio?: number; focus?: Rect; feature?: string }, options: { kind: DeviceKind; region?: Rect }): Promise<{ image: Buffer; evidence: DeviceCompositeEvidence }> {
  const { data, info } = await sharp(base).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const width = info.width, height = info.height;
  const screen = detectKeyedScreen({ data, width, height, channels: 4 });
  if (!screen) throw new Error("QUALITY_DEVICE: a cena não trouxe a tela do aparelho preenchida de verde chroma (nenhuma região encontrada).");
  if (!screen.convex || screen.areaRatio < 0.025) throw new Error(`QUALITY_DEVICE: tela do aparelho ${!screen.convex ? "com forma irregular" : `pequena demais (${(screen.areaRatio * 100).toFixed(1)}% do quadro)`}.`);
  const meta = await sharp(capture.data).metadata();
  const capW = meta.width ?? 1, capH = meta.height ?? 1;
  const region = regionForScreen({ width: capW, height: capH, ...(capture.focus ? { focus: capture.focus } : {}) }, screen.aspect, options.region);
  // Reduz a região ANTES da perspectiva (lanczos): amostrar uma página de 2560 px direto em 400 px serrilha a letra.
  const [p0, p1, p2, p3] = screen.quad;
  const targetW = Math.max(dist(p0, p1), dist(p3, p2)), targetH = Math.max(dist(p0, p3), dist(p1, p2));
  const sw = Math.max(2, Math.min(region.w, Math.round(targetW * 1.5))), sh = Math.max(2, Math.round(sw * (region.h / region.w)));
  const source = await sharp(capture.data).rotate().extract({ left: region.x, top: region.y, width: region.w, height: region.h }).resize(sw, sh, { kernel: "lanczos3" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const src = source.data, srcW = source.info.width, srcH = source.info.height, sch = source.info.channels;
  const inverse = homography(screen.quad, [{ x: 0, y: 0 }, { x: srcW, y: 0 }, { x: srcW, y: srcH }, { x: 0, y: srcH }]);
  // Luz do ambiente em volta da tela: cena escura → tela um pouco menos estourada (emissiva, mas integrada).
  const xs = screen.quad.map((p) => p.x), ys = screen.quad.map((p) => p.y);
  const box = { x0: Math.max(0, Math.floor(Math.min(...xs)) - 2), x1: Math.min(width - 1, Math.ceil(Math.max(...xs)) + 2), y0: Math.max(0, Math.floor(Math.min(...ys)) - 2), y1: Math.min(height - 1, Math.ceil(Math.max(...ys)) + 2) };
  let ringSum = 0, ringN = 0;
  for (let y = Math.max(0, box.y0 - 40); y <= Math.min(height - 1, box.y1 + 40); y += 4) for (let x = Math.max(0, box.x0 - 40); x <= Math.min(width - 1, box.x1 + 40); x += 4) {
    if (x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1) continue;
    const i = (y * width + x) * 4; ringSum += (0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!) / 255; ringN += 1;
  }
  const ambient = ringN ? ringSum / ringN : 0.5;
  const exposure = 0.9 + 0.1 * Math.min(1, ambient / 0.45);
  const out = Buffer.from(data);
  const sample = (sx: number, sy: number, c: number) => {
    const x0 = Math.max(0, Math.min(srcW - 1, Math.floor(sx))), y0 = Math.max(0, Math.min(srcH - 1, Math.floor(sy)));
    const x1 = Math.min(srcW - 1, x0 + 1), y1 = Math.min(srcH - 1, y0 + 1);
    const fx = Math.max(0, Math.min(1, sx - x0)), fy = Math.max(0, Math.min(1, sy - y0));
    const v = (x: number, y: number) => src[(y * srcW + x) * sch + c]!;
    return (v(x0, y0) * (1 - fx) + v(x1, y0) * fx) * (1 - fy) + (v(x0, y1) * (1 - fx) + v(x1, y1) * fx) * fy;
  };
  let inside = 0, occluded = 0, residual = 0;
  for (let y = box.y0; y <= box.y1; y += 1) {
    for (let x = box.x0; x <= box.x1; x += 1) {
      const i = (y * width + x) * 4;
      const strong = keyStrength(data[i]!, data[i + 1]!, data[i + 2]!);
      // Borda antisserrilhada verde-escura (verde misturado à moldura): fraca para a chave, mas deixaria um fio verde.
      const spill = data[i + 1]! - Math.max(data[i]!, data[i + 2]!);
      const edgeSpill = !strong && spill > 12 && data[i + 1]! > 1.4 * Math.max(data[i]!, data[i + 2]!, 1) ? Math.min(0.6, spill / 160) : 0;
      const k = strong || edgeSpill;
      const p = applyHomography(inverse, { x: x + 0.5, y: y + 0.5 });
      const u = p.x / srcW, v = p.y / srcH;
      const within = u >= -0.002 && u <= 1.002 && v >= -0.002 && v <= 1.002;
      if (within) { inside += 1; if (k < 0.2) occluded += 1; }
      if (!k) continue;
      if (!within) { residual += 1; out[i + 1] = Math.min(data[i + 1]!, Math.max(data[i]!, data[i + 2]!)); continue; }
      // Vidro: brilho diagonal suave + leve escurecimento junto ao bisel (a tela "mora" no aparelho).
      const edge = Math.min(u, 1 - u, v, 1 - v);
      const bezel = edge < 0.012 ? 0.9 + 0.1 * (edge / 0.012) : 1;
      const gloss = 0.07 * Math.max(0, 1 - (u * 0.7 + v * 1.1));
      for (let c = 0; c < 3; c += 1) {
        const screenValue = Math.min(255, sample(u * srcW - 0.5, v * srcH - 0.5, c) * exposure * bezel + 255 * gloss);
        const sceneValue = c === 1 ? Math.min(data[i + 1]!, Math.max(data[i]!, data[i + 2]!)) : data[i + c]!;
        out[i + c] = Math.round(sceneValue * (1 - k) + screenValue * k);
      }
    }
  }
  const image = await sharp(out, { raw: { width, height, channels: 4 } }).png().toBuffer();
  const scale = Math.min(targetW / region.w, targetH / region.h);
  const dpr = capture.devicePixelRatio ?? 1;
  const captureAspect = region.w / region.h;
  return {
    image,
    evidence: {
      composited: true, captureId: capture.id, captureSha256: sha256Prefix(capture.data), ...(capture.feature ? { feature: capture.feature } : {}),
      quad: screen.quad, legibilityScale: scale, renderedTextPx: UI_TEXT_CSS_PX * dpr * scale,
      screenRect: { x: box.x0, y: box.y0, w: box.x1 - box.x0, h: box.y1 - box.y0 },
      device: {
        kind: options.kind, fill: round(screen.fill), areaRatio: round(screen.areaRatio), aspect: round(screen.aspect), captureAspect: round(captureAspect),
        aspectError: round(Math.abs(captureAspect - screen.aspect) / screen.aspect), perspective: round(screen.perspective), convex: screen.convex,
        occludedRatio: round(inside ? occluded / inside : 0), residualKeyRatio: round(screen.quadArea ? residual / screen.quadArea : 0), region,
      },
    },
  };
}

const round = (value: number) => Math.round(value * 1000) / 1000;
