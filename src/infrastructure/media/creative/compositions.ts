import sharp from "sharp";
import { sha256Prefix, type Rect } from "./image-analysis.js";
import { quadScale, warpIntoQuad, type Quad } from "./perspective-warp.js";
import { cutoutProduct, locatePrint, type ProductCutout } from "./product-cutout.js";
import { composeIntoDevice, type DeviceCompositeEvidence, type DeviceKind } from "./device-screen.js";
import { assessCaptureQuality } from "./capture-quality.js";

/**
 * Composições controladas por arquétipo — montam a BASE da peça (sem texto) com os arquivos
 * ORIGINAIS: fotografia do produto (recortada ou emoldurada) e captura real da interface (encaixada
 * por perspectiva num dispositivo). O renderizador editorial aplica depois título, texto, CTA e logo
 * na área livre indicada por `layout`, respeitando `protectedAreas`.
 *
 * Por que determinístico: fidelidade comercial vem antes da criatividade livre. A IA entra no
 * cenário (`scene`) e na edição com referência; quando ela não preserva o produto ou a tela, a
 * composição controlada é a correção — o produto e a interface nunca são "parecidos", são os mesmos.
 */

export const CANVAS = { width: 1080, height: 1350 } as const;

export type BrandTones = { surface: string; accent: string; foreground: string; light: boolean; secondary?: string };

export type ProductPhotoInput = { id: string; data: Buffer; productCode?: string; variantLabel?: string };
export type CaptureInput = {
  id: string;
  data: Buffer;
  /** Densidade de pixels da captura (2 = capturada em @2x). */
  devicePixelRatio?: number;
  /** Trecho que importa para a funcionalidade (px da captura). */
  focus?: Rect;
  /** Trecho escolhido pelo Diretor para esta peça (px da captura) — tem prioridade sobre o foco cadastrado. */
  region?: Rect;
  /**
   * Trechos a NÃO mostrar (px da captura): áreas vazias que a qualificação da captura achou no trecho mostrado
   * (miniatura sem imagem, card vazio). Correção LOCAL da montagem — a mesma cena, outro trecho da tela real.
   */
  avoid?: Rect[];
  feature?: string;
  form?: "desktop" | "mobile";
};

const overlap = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
/** O trecho mostraria alguma área a evitar (≥ 15% dela). */
export function hitsAvoid(capture: CaptureInput, rect: Rect | undefined): boolean {
  if (!rect || !capture.avoid?.length) return false;
  return capture.avoid.some((area) => overlap(area, rect) > 0.15 * area.w * area.h);
}

export type CompositionLabel = { left: number; top: number; width: number; text: string; size?: number; align?: "left" | "center"; tone?: "foreground" | "accent" | "muted" };

export type ProtectedArea = { kind: "face" | "product" | "person" | "key_object"; x: number; y: number; width: number; height: number };

export type CompositionResult = {
  base: Buffer;
  /** Arquétipo efetivamente aplicado (pode diferir do pedido: foto de cena nunca é recortada). */
  appliedArchetype?: string;
  layout: "top" | "left" | "bottom";
  protectedAreas: ProtectedArea[];
  labels: CompositionLabel[];
  evidence: {
    product?: { composited: true; sourceId: string; sourceSha256: string; productCode?: string; variantLabel?: string; rect: Rect; coverage: number; touchesEdge: boolean; cutoutConfidence: number; printRect?: Rect;
      /** Se a peça entrou recortada, e a qualidade do recorte (o gate reprova recorte com artefato). */
      cutout: { used: boolean; ok: boolean; reasons: string[] } };
    variants?: Array<{ sourceId: string; variantLabel?: string; rect: Rect }>;
    screen?: { composited: true; captureId: string; captureSha256: string; feature?: string; quad: Quad; legibilityScale: number; renderedTextPx: number; screenRect: Rect; emptyAreaRatio?: number; emptyAreaCount?: number; emptyAreas?: Rect[]; sourceRegion?: Rect; device?: DeviceCompositeEvidence["device"] };
  };
};

const W = CANVAS.width;
const H = CANVAS.height;
const hexRgb = (hex: string) => [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16)) as [number, number, number];
const mix = (a: string, b: string, t: number) => `#${hexRgb(a).map((value, index) => Math.round(value * (1 - t) + hexRgb(b)[index] * t).toString(16).padStart(2, "0")).join("")}`;
const pct = (rect: Rect): Omit<ProtectedArea, "kind"> => ({ x: (rect.x / W) * 100, y: (rect.y / H) * 100, width: (rect.w / W) * 100, height: (rect.h / H) * 100 });
const svg = (body: string, width: number = W, height: number = H) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body}</svg>`);

/** Fundo de estúdio nas cores da marca: gradiente + brilho do destaque + vinheta + grão fino. */
export async function brandBackdrop(tones: BrandTones, glow: { x: number; y: number; r: number; strength?: number } = { x: 0.7, y: 0.72, r: 0.62 }): Promise<Buffer> {
  const top = tones.light ? mix(tones.surface, "#FFFFFF", 0.35) : mix(tones.surface, "#000000", 0.25);
  const bottom = tones.light ? mix(tones.surface, "#000000", 0.07) : mix(tones.surface, tones.accent, 0.08);
  const glowOpacity = (glow.strength ?? (tones.light ? 0.16 : 0.42)).toFixed(2);
  const body = `<defs>
    <linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>
    <radialGradient id="glow" cx="${glow.x}" cy="${glow.y}" r="${glow.r}"><stop offset="0" stop-color="${tones.accent}" stop-opacity="${glowOpacity}"/><stop offset="1" stop-color="${tones.accent}" stop-opacity="0"/></radialGradient>
    <radialGradient id="vig" cx="0.5" cy="0.45" r="0.85"><stop offset="0.6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="${tones.light ? 0.08 : 0.35}"/></radialGradient>
    <filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7"/><feColorMatrix type="saturate" values="0"/><feComponentTransfer><feFuncA type="table" tableValues="0 ${tones.light ? 0.05 : 0.07}"/></feComponentTransfer></filter>
  </defs>
  <rect width="100%" height="100%" fill="url(#g)"/><rect width="100%" height="100%" fill="url(#glow)"/><rect width="100%" height="100%" fill="url(#vig)"/><rect width="100%" height="100%" filter="url(#n)"/>`;
  return sharp(svg(body)).png().toBuffer();
}

async function fitBase(scene: Buffer | undefined, tones: BrandTones, glow?: Parameters<typeof brandBackdrop>[1]): Promise<Buffer> {
  if (!scene) return brandBackdrop(tones, glow);
  return sharp(scene).rotate().resize(W, H, { fit: "cover", position: "attention" }).png().toBuffer();
}

/** Sombra suave a partir da silhueta (alpha) da camada. */
export async function silhouetteShadow(layer: Buffer, opacity: number, blur: number): Promise<Buffer> {
  const { data, info } = await sharp(layer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const shadow = Buffer.alloc(data.length);
  for (let index = 0; index < data.length; index += 4) shadow[index + 3] = Math.round(data[index + 3] * opacity);
  return sharp(shadow, { raw: { width: info.width, height: info.height, channels: 4 } }).blur(blur).png().toBuffer();
}

async function roundedMask(buffer: Buffer, width: number, height: number, radius: number): Promise<Buffer> {
  return sharp(buffer).resize(width, height, { fit: "cover", position: "centre" }).composite([{ input: svg(`<rect width="${width}" height="${height}" rx="${radius}" fill="#fff"/>`, width, height), blend: "dest-in" }]).png().toBuffer();
}

export type Placed = { input: Buffer; left: number; top: number };
/** Distância mínima entre a peça e a lateral da arte. */
const EDGE_MARGIN = 24;

/** Recorte redimensionado para caber em `box` (altura alvo), devolve a camada e o retângulo do produto. */
async function placeCutout(cutout: ProductCutout, targetHeight: number, anchor: { centerX: number; bottom: number }, crop?: "source-bottom"): Promise<{ layer: Placed; rect: Rect; shadow: Placed }> {
  const bbox = cutout.bbox;
  // Nunca deixa a peça sair pela lateral: reduz até caber com margem.
  const scale = Math.min(targetHeight / bbox.h, (W - 2 * EDGE_MARGIN) / bbox.w);
  const resized = await sharp(cutout.png).extract({ left: bbox.x, top: bbox.y, width: bbox.w, height: bbox.h }).resize(Math.round(bbox.w * scale), Math.round(bbox.h * scale)).png().toBuffer();
  const meta = await sharp(resized).metadata();
  const width = meta.width ?? 1;
  const height = meta.height ?? 1;
  // Foto de modelo cortada no topo (rosto fora do quadro): esmaece a borda cortada em vez de deixar
  // uma linha reta no meio da arte. Só a borda; a peça não é tocada.
  const cutTop = bbox.y <= 2;
  const cropped = cutTop
    ? await sharp(resized).composite([{ input: svg(`<defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.16" stop-color="#fff" stop-opacity="1"/></linearGradient></defs><rect width="${width}" height="${height}" fill="url(#f)"/>`, width, height), blend: "dest-in" }]).png().toBuffer()
    : resized;
  const left = Math.round(Math.max(EDGE_MARGIN, Math.min(W - EDGE_MARGIN - width, anchor.centerX - width / 2)));
  // Foto de modelo cortada na base (calça na borda inferior da foto): encosta na base da arte.
  const touchesSourceBottom = bbox.y + bbox.h >= cutout.height - 2;
  const top = Math.round((crop === "source-bottom" || touchesSourceBottom ? H : anchor.bottom) - height);
  const shadow = await silhouetteShadow(cropped, 0.42, 22);
  return { layer: { input: cropped, left, top }, rect: { x: left, y: top, w: width, h: height }, shadow: { input: shadow, left: left + 14, top: top + 18 } };
}

export async function compose(base: Buffer, layers: Placed[]): Promise<Buffer> {
  // `sharp` recusa camadas maiores que a base ou fora dela: recorta cada camada ao canvas antes.
  const safe: Placed[] = [];
  for (const layer of layers) {
    const meta = await sharp(layer.input).metadata();
    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
    const left = Math.max(0, layer.left);
    const top = Math.max(0, layer.top);
    const right = Math.min(W, layer.left + width);
    const bottom = Math.min(H, layer.top + height);
    if (right <= left || bottom <= top) continue;
    const input = left === layer.left && top === layer.top && right - left === width && bottom - top === height
      ? layer.input
      : await sharp(layer.input).extract({ left: left - layer.left, top: top - layer.top, width: right - left, height: bottom - top }).png().toBuffer();
    safe.push({ input, left, top });
  }
  return sharp(base).composite(safe).png().toBuffer();
}

const productEvidence = (photo: ProductPhotoInput, cutout: ProductCutout, rect: Rect, printRect?: Rect): NonNullable<CompositionResult["evidence"]["product"]> => {
  const visible = { x: Math.max(0, rect.x), y: Math.max(0, rect.y), w: Math.min(W, rect.x + rect.w) - Math.max(0, rect.x), h: Math.min(H, rect.y + rect.h) - Math.max(0, rect.y) };
  return {
    composited: true, sourceId: photo.id, sourceSha256: sha256Prefix(photo.data), productCode: photo.productCode, variantLabel: photo.variantLabel,
    rect: visible, coverage: (visible.w * visible.h * cutout.coverage) / ((cutout.bbox.w * cutout.bbox.h) / (cutout.width * cutout.height)) / (W * H),
    // Cortar na base é intencional (foto de modelo); lateral/topo cortados são defeito.
    touchesEdge: rect.x < 0 || rect.x + rect.w > W || rect.y < 0, cutoutConfidence: cutout.confidence, ...(printRect ? { printRect } : {}),
    cutout: { used: true, ok: cutout.quality.ok, reasons: cutout.quality.reasons },
  };
};

/** Produto na cena original: a foto inteira em tela cheia, sem recorte; o produto fica protegido. */
/**
 * Região do produto numa foto de cena pela concentração de detalhe (bordas e contraste) — o brilho de
 * luz e o degradê do fundo são lisos; o produto (rótulo, mostrador, estampa, arestas) não. A caixa do
 * recorte não serve aqui: em foto de cena ela engole o brilho e cobre quase a imagem toda.
 */
export async function salientRect(image: Buffer): Promise<Rect> {
  const meta = await sharp(image).metadata();
  // Suaviza antes do gradiente: grão fino de fundo some; aresta e rótulo do produto ficam.
  const { data, info } = await sharp(image).greyscale().resize(200, 200, { fit: "fill" }).blur(1.6).raw().toBuffer({ resolveWithObject: true });
  const cells = 20;
  const size = info.width / cells;
  const energy = new Float64Array(cells * cells);
  for (let y = 1; y < info.height - 1; y += 1) {
    for (let x = 1; x < info.width - 1; x += 1) {
      const index = y * info.width + x;
      const gradient = Math.abs(data[index + 1] - data[index - 1]) + Math.abs(data[index + info.width] - data[index - info.width]);
      energy[Math.floor(y / size) * cells + Math.floor(x / size)] += gradient;
    }
  }
  const sorted = [...energy].sort((a, b) => a - b);
  const threshold = Math.max(sorted[Math.floor(sorted.length * 0.8)], sorted[sorted.length - 1] * 0.35);
  let x0 = cells, y0 = cells, x1 = -1, y1 = -1;
  // Só o aglomerado principal: a célula de maior energia e as vizinhas acima do limiar, conectadas.
  const strong = energy.map((value) => (value >= threshold ? 1 : 0));
  const seed = energy.indexOf(Math.max(...energy));
  const stack = [seed];
  const seen = new Uint8Array(cells * cells);
  seen[seed] = 1;
  while (stack.length) {
    const cell = stack.pop()!;
    const cx = cell % cells;
    const cy = (cell - cx) / cells;
    x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const nx = cx + dx;
      const ny = cy + dy;
      const next = ny * cells + nx;
      if (nx >= 0 && ny >= 0 && nx < cells && ny < cells && strong[next] && !seen[next]) { seen[next] = 1; stack.push(next); }
    }
  }
  const sx = (meta.width ?? 1) / cells;
  const sy = (meta.height ?? 1) / cells;
  return { x: x0 * sx, y: y0 * sy, w: (x1 - x0 + 1) * sx, h: (y1 - y0 + 1) * sy };
}

/** Áreas de texto do renderizador (topo 40%, esquerda 45%, base 43%) — a cena só serve se uma ficar livre. */
const TEXT_BANDS = { top: { x: 0, y: 0, w: W, h: 600 }, left: { x: 0, y: 0, w: 560, h: H }, bottom: { x: 0, y: 770, w: W, h: H - 770 } } as const;
const overlapShare = (a: Rect, b: Rect) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / (a.w * a.h) : 0;
};

/**
 * Produto na cena original: a foto inteira em tela cheia, sem recorte; o produto (pela concentração de
 * detalhe) fica protegido. Sem faixa livre para o texto, devolve `undefined` e quem chama usa a foto
 * emoldurada (editorial) — nunca texto por cima do produto.
 */
async function sceneComposition(photo: ProductPhotoInput, cutout: ProductCutout, tones: BrandTones): Promise<CompositionResult | undefined> {
  const meta = await sharp(cutout.photo).metadata();
  const sw = meta.width ?? 1;
  const sh = meta.height ?? 1;
  const scale = Math.max(W / sw, H / sh);
  const salient = await salientRect(cutout.photo);
  const focusX = (salient.x + salient.w / 2) * scale;
  const left = Math.round(Math.max(0, Math.min(sw * scale - W, focusX - W / 2)));
  const top = Math.round((sh * scale - H) / 2);
  const product = { x: salient.x * scale - left, y: salient.y * scale - top, w: salient.w * scale, h: salient.h * scale };
  const rect = { x: Math.max(0, product.x), y: Math.max(0, product.y), w: Math.min(W, product.x + product.w) - Math.max(0, product.x), h: Math.min(H, product.y + product.h) - Math.max(0, product.y) };
  const free = (Object.entries(TEXT_BANDS) as Array<[CompositionResult["layout"], Rect]>).map(([layout, band]) => ({ layout, overlap: overlapShare(rect, band) })).sort((a, b) => a.overlap - b.overlap)[0];
  if (free.overlap > 0.08) return undefined;
  const base = await sharp(cutout.photo).resize(Math.ceil(sw * scale), Math.ceil(sh * scale)).extract({ left, top, width: W, height: H }).png().toBuffer();
  const tint = svg(`<rect width="100%" height="100%" fill="${tones.surface}" fill-opacity="0.04"/>`);
  return {
    base: await compose(base, [{ input: tint, left: 0, top: 0 }]), appliedArchetype: "product_scene", layout: free.layout, labels: [],
    protectedAreas: [{ kind: "product", ...pct(rect) }],
    evidence: { product: { composited: true, sourceId: photo.id, sourceSha256: sha256Prefix(photo.data), productCode: photo.productCode, variantLabel: photo.variantLabel, rect, coverage: (rect.w * rect.h) / (W * H), touchesEdge: false, cutoutConfidence: cutout.confidence, cutout: { used: false, ok: true, reasons: [] } } },
  };
}

// ---------------------------------------------------------------- produto físico

async function composeFashionPoster(photo: ProductPhotoInput, cutout: ProductCutout, tones: BrandTones, scene?: Buffer): Promise<CompositionResult> {
  const backdrop = await fitBase(scene, tones, { x: 0.74, y: 0.62, r: 0.65, strength: 0.24 });
  const light = svg(`<path d="M-32 1220 C242 820 730 620 1112 305" fill="none" stroke="${tones.accent}" stroke-opacity="0.3" stroke-width="2"/>`);
  if (cutout.confidence >= 0.55 && cutout.quality.ok && cutout.bbox.y > 2) {
    const hero = await placeCutout(cutout, 900, { centerX: 600, bottom: H - 26 });
    return {
      base: await compose(backdrop, [{ input: light, left: 0, top: 0 }, hero.shadow, hero.layer]),
      layout: "top", labels: [], protectedAreas: [{ kind: "product", ...pct(hero.rect) }],
      evidence: { product: productEvidence(photo, cutout, hero.rect) },
    };
  }

  // Foto com o topo do modelo já cortado ou recorte frágil: uma única foto sangrada com corte
  // fotográfico ao redor da estampa, preservando os pixels da peça e evitando apagar a silhueta.
  const frame = { x: 0, y: 438, w: W, h: H - 438 };
  const targetRatio = frame.w / frame.h;
  const width = Math.min(cutout.width, Math.round(cutout.height * targetRatio));
  const height = Math.min(cutout.height, Math.round(cutout.width / targetRatio));
  const focus = await locatePrint(cutout);
  const left = Math.max(0, Math.min(cutout.width - width, Math.round(focus.x + (focus.w - width) / 2)));
  const top = Math.max(0, Math.min(cutout.height - height, Math.round(focus.y + (focus.h - height) / 2)));
  const photoLayer = await sharp(cutout.photo).extract({ left, top, width, height }).resize(frame.w, frame.h, { fit: "fill" }).png().toBuffer();
  const mask = svg(`<path d="M0 72 L${frame.w} 0 V${frame.h} H0Z" fill="#fff"/>`, frame.w, frame.h);
  const hero = await sharp(photoLayer).composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
  const seam = svg(`<path d="M0 ${frame.y + 72} L${W} ${frame.y}" stroke="${tones.accent}" stroke-opacity="0.8" stroke-width="3"/>`);
  const product = { ...productEvidence(photo, cutout, frame), coverage: (frame.w * frame.h) / (W * H) * 0.6, cutout: { used: false, ok: true, reasons: [] } };
  return {
    base: await compose(backdrop, [{ input: light, left: 0, top: 0 }, { input: hero, left: frame.x, top: frame.y }, { input: seam, left: 0, top: 0 }]),
    layout: "top", labels: [], protectedAreas: [{ kind: "product", ...pct(frame) }], evidence: { product },
  };
}

/**
 * TRÍPTICO DE CORES — painéis retos lado a lado com a foto ORIGINAL de cada cor (sem recorte), cada um enquadrado na
 * estampa (nunca corta o desenho), sombra suave e filete na cor em destaque. Etiqueta da cor sob cada painel.
 */
async function composeTriptych(photos: ProductPhotoInput[], cutouts: ProductCutout[], tones: BrandTones, scene?: Buffer): Promise<CompositionResult> {
  const base = await fitBase(scene, tones, { x: 0.5, y: 0.8, r: 0.6 });
  const n = photos.length;
  const margin = 64, gap = 18, top = 560, height = 720;
  const widths = n === 3 ? [288, 340, 288] : [460, 460];
  // A cor em destaque (a primeira) fica no centro do tríptico; com 2, à esquerda.
  const order = n === 3 ? [1, 0, 2] : [0, 1];
  const panels: { rect: Rect; index: number }[] = [];
  let x = margin + Math.max(0, (W - 2 * margin - widths.reduce((a, b) => a + b, 0) - gap * (n - 1)) / 2);
  for (const [slot, w] of widths.entries()) { panels.push({ rect: { x: Math.round(x), y: top, w, h: height }, index: order[slot]! }); x += w + gap; }
  const layers: Placed[] = [];
  for (const { rect, index } of panels) {
    const cut = cutouts[index]!;
    const print = await locatePrint(cut);
    // Recorte com o aspecto do painel, centrado na estampa (um pouco acima: a estampa fica no terço superior).
    const aspect = rect.w / rect.h;
    let ch = cut.height, cw = Math.round(ch * aspect);
    if (cw > cut.width) { cw = cut.width; ch = Math.round(cw / aspect); }
    const cx = print.x + print.w / 2, cy = print.y + print.h / 2;
    const left = Math.round(Math.max(0, Math.min(cut.width - cw, cx - cw / 2)));
    const topCrop = Math.round(Math.max(0, Math.min(cut.height - ch, cy - ch * 0.38)));
    const img = await sharp(cut.photo).extract({ left, top: topCrop, width: cw, height: ch }).resize(rect.w, rect.h).png().toBuffer();
    const shadow = await sharp(svg(`<rect x="${rect.x + 8}" y="${rect.y + 16}" width="${rect.w}" height="${rect.h}" fill="#000" fill-opacity="${tones.light ? 0.2 : 0.45}"/>`)).blur(20).png().toBuffer();
    layers.push({ input: shadow, left: 0, top: 0 }, { input: img, left: rect.x, top: rect.y });
    if (index === 0) layers.push({ input: svg(`<rect x="${rect.x - 6}" y="${rect.y - 6}" width="${rect.w + 12}" height="${rect.h + 12}" fill="none" stroke="${tones.accent}" stroke-width="2"/>`), left: 0, top: 0 });
  }
  const composed = await compose(base, layers);
  const centerRect = panels.find((p) => p.index === 0)!.rect;
  const labels: CompositionLabel[] = panels.map(({ rect, index }) => ({ left: rect.x, top: rect.y + rect.h + 14, width: rect.w, text: photos[index]!.variantLabel ?? "", size: 22, align: "center" as const, tone: index === 0 ? "accent" as const : "muted" as const })).filter((label) => label.text);
  return {
    base: composed, appliedArchetype: "variant_lineup", layout: "top", labels,
    protectedAreas: panels.map(({ rect }) => ({ kind: "product" as const, ...pct(rect) })),
    evidence: {
      product: { ...productEvidence(photos[0]!, cutouts[0]!, centerRect), cutout: { used: false, ok: true, reasons: ["tríptico: foto original inteira, sem recorte"] } },
      variants: panels.filter((p) => p.index !== 0).map(({ rect, index }) => ({ sourceId: photos[index]!.id, variantLabel: photos[index]!.variantLabel, rect })),
    },
  };
}

export async function composeProduct(archetype: string, input: { photos: ProductPhotoInput[]; tones: BrandTones; scene?: Buffer }): Promise<CompositionResult> {
  const [primary, ...others] = input.photos;
  if (!primary) throw new Error("COMPOSITION_PRODUCT_PHOTO_MISSING: composição de produto sem fotografia original.");
  const cutout = await cutoutProduct(primary.data);
  const usable = cutout.confidence >= 0.55;
  const tones = input.tones;
  if (archetype === "fashion_poster") return composeFashionPoster(primary, cutout, tones, input.scene);

  // Foto de cena (recorte com artefato): nunca recorta — usa a foto inteira, em tela cheia ou emoldurada.
  // Cena sem faixa livre para o texto: cai na foto emoldurada (editorial), abaixo.
  const scene = (!usable && archetype !== "product_editorial") || archetype === "product_scene" ? await sceneComposition(primary, cutout, tones) : undefined;
  if (scene) return scene;

  if (archetype === "product_editorial" || !usable) {
    // Página editorial: foto ORIGINAL inteira (sem recorte) em painel alto à direita.
    const base = await fitBase(input.scene, tones, { x: 0.25, y: 0.85, r: 0.7, strength: tones.light ? 0.1 : 0.3 });
    const panel = { x: 548, y: 96, w: 476, h: 1158 };
    // Enquadra pela estampa/peça (nunca corta a estampa na lateral): recorte centrado no produto.
    const focus = usable ? await locatePrint(cutout) : { x: cutout.width * 0.3, y: 0, w: cutout.width * 0.4, h: cutout.height };
    const cropH = cutout.height;
    const cropW = Math.min(cutout.width, Math.round(cropH * (panel.w / panel.h)));
    const cropX = Math.round(Math.max(0, Math.min(cutout.width - cropW, focus.x + focus.w / 2 - cropW / 2)));
    const framed = await sharp(cutout.photo).extract({ left: cropX, top: 0, width: cropW, height: cropH }).png().toBuffer();
    const photo = await roundedMask(framed, panel.w, panel.h, 26);
    const frameShadow = await sharp(svg(`<rect x="${panel.x + 10}" y="${panel.y + 18}" width="${panel.w}" height="${panel.h}" rx="26" fill="#000" fill-opacity="${tones.light ? 0.22 : 0.5}"/>`)).blur(24).png().toBuffer();
    const rule = svg(`<rect x="${panel.x - 34}" y="${panel.y + 40}" width="3" height="${panel.h - 80}" fill="${tones.accent}" fill-opacity="0.9"/>`);
    const composed = await compose(base, [{ input: frameShadow, left: 0, top: 0 }, { input: rule, left: 0, top: 0 }, { input: photo, left: panel.x, top: panel.y }]);
    const label = [primary.productCode ? `Modelo ${primary.productCode}` : undefined, primary.variantLabel].filter(Boolean).join(" · ");
    return {
      base: composed, appliedArchetype: "product_editorial", layout: "left", protectedAreas: [{ kind: "product", ...pct(panel) }],
      labels: label ? [{ left: 84, top: 1210, width: 430, text: label, size: 22, tone: "muted" }] : [],
      evidence: { product: { composited: true, sourceId: primary.id, sourceSha256: sha256Prefix(primary.data), productCode: primary.productCode, variantLabel: primary.variantLabel, rect: panel, coverage: (panel.w * panel.h) / (W * H) * 0.6, touchesEdge: false, cutoutConfidence: cutout.confidence, cutout: { used: false, ok: true, reasons: [] } } },
    };
  }

  if (archetype === "variant_lineup" && others.length) {
    const base = await fitBase(input.scene, tones, { x: 0.5, y: 0.78, r: 0.6 });
    const all = [primary, ...others.slice(0, 2)];
    const cutouts = [cutout, ...await Promise.all(all.slice(1).map((photo) => cutoutProduct(photo.data)))];
    // Variação com recorte ruim: não monta o leque com artefato — mostra a foto principal inteira.
    if (cutouts.some((item) => item.confidence < 0.55)) return (await sceneComposition(primary, cutout, tones)) ?? composeProduct("product_editorial", { ...input, photos: [primary] });
    // Foto de modelo com a peça cortada nas LATERAIS (braços na borda da foto): flutuar o recorte deixa o corte reto
    // como borda dura no meio da arte (prova CMKV 01/12/2026). Nesse caso as cores viram um TRÍPTICO editorial.
    if (cutouts.some((item) => item.bbox.x <= 2 || item.bbox.x + item.bbox.w >= item.width - 2)) return composeTriptych(all, cutouts, tones, input.scene);
    const slots = all.length === 2
      ? [{ cx: 640, h: 760, z: 2 }, { cx: 380, h: 660, z: 1 }]
      : [{ cx: 540, h: 760, z: 3 }, { cx: 290, h: 640, z: 1 }, { cx: 800, h: 640, z: 2 }];
    const placed = await Promise.all(cutouts.map((item, index) => placeCutout(item, slots[index].h, { centerX: slots[index].cx, bottom: H - 40 })));
    const order = slots.map((slot, index) => ({ slot, index })).sort((a, b) => a.slot.z - b.slot.z);
    const layers: Placed[] = order.flatMap(({ index }) => [placed[index].shadow, placed[index].layer]);
    const composed = await compose(base, layers);
    const labels: CompositionLabel[] = all.map((photo, index) => ({ left: slots[index].cx - 110, top: 600, width: 220, text: photo.variantLabel ?? "", size: 22, align: "center" as const, tone: index === 0 ? "accent" as const : "muted" as const })).filter((label) => label.text);
    return {
      base: composed, layout: "top", labels,
      protectedAreas: placed.map(({ rect }) => ({ kind: "product" as const, ...pct(rect) })),
      evidence: {
        product: productEvidence(primary, cutout, placed[0].rect),
        variants: all.slice(1).map((photo, index) => ({ sourceId: photo.id, variantLabel: photo.variantLabel, rect: placed[index + 1].rect })),
      },
    };
  }

  if (archetype === "print_detail") {
    const base = await fitBase(input.scene, tones, { x: 0.3, y: 0.7, r: 0.65 });
    const print = await locatePrint(cutout);
    // Zoom da estampa com os pixels da foto ORIGINAL (sem reamostragem criativa).
    const zoomBox = { x: 84, y: 640, w: 640, h: 640 };
    const square = Math.max(print.w, print.h);
    const crop = { left: Math.max(0, Math.round(print.x + print.w / 2 - square / 2)), top: Math.max(0, Math.round(print.y + print.h / 2 - square / 2)), width: 0, height: 0 };
    crop.width = Math.min(cutout.width - crop.left, Math.round(square));
    crop.height = Math.min(cutout.height - crop.top, Math.round(square));
    const zoom = await roundedMask(await sharp(cutout.photo).extract(crop).png().toBuffer(), zoomBox.w, zoomBox.h, 320);
    const ring = svg(`<circle cx="${zoomBox.x + zoomBox.w / 2}" cy="${zoomBox.y + zoomBox.h / 2}" r="${zoomBox.w / 2 + 6}" fill="none" stroke="${tones.accent}" stroke-width="4"/>`);
    const zoomShadow = await sharp(svg(`<circle cx="${zoomBox.x + zoomBox.w / 2 + 8}" cy="${zoomBox.y + zoomBox.h / 2 + 16}" r="${zoomBox.w / 2}" fill="#000" fill-opacity="${tones.light ? 0.2 : 0.45}"/>`)).blur(26).png().toBuffer();
    const mini = await placeCutout(cutout, 560, { centerX: 880, bottom: H - 30 });
    const composed = await compose(base, [{ input: zoomShadow, left: 0, top: 0 }, mini.shadow, mini.layer, { input: zoom, left: zoomBox.x, top: zoomBox.y }, { input: ring, left: 0, top: 0 }]);
    return {
      base: composed, layout: "top",
      labels: [{ left: zoomBox.x, top: zoomBox.y - 44, width: 420, text: "Estampa original", size: 22, tone: "accent" }],
      protectedAreas: [{ kind: "product", ...pct(zoomBox) }, { kind: "product", ...pct(mini.rect) }],
      evidence: { product: productEvidence(primary, cutout, mini.rect, zoomBox) },
    };
  }

  if (archetype === "commercial_bold") {
    const base = await fitBase(input.scene, tones, { x: 0.78, y: 0.55, r: 0.55 });
    const band = svg(`<polygon points="${W * 0.42},${H} ${W},${H * 0.18} ${W},${H * 0.52} ${W * 0.7},${H}" fill="${tones.accent}" fill-opacity="${tones.light ? 0.9 : 0.85}"/>`);
    const placed = await placeCutout(cutout, 980, { centerX: 800, bottom: H });
    const composed = await compose(base, [{ input: band, left: 0, top: 0 }, placed.shadow, placed.layer]);
    return { base: composed, layout: "left", labels: [], protectedAreas: [{ kind: "product", ...pct(placed.rect) }], evidence: { product: productEvidence(primary, cutout, placed.rect) } };
  }

  // product_studio (padrão) — peça grande, centralizada, sombra de contato, brilho da marca.
  const base = await fitBase(input.scene, tones, { x: 0.5, y: 0.8, r: 0.5 });
  const placed = await placeCutout(cutout, 760, { centerX: W / 2, bottom: H - 36 });
  const floor = await sharp(svg(`<ellipse cx="${W / 2}" cy="${H - 30}" rx="360" ry="34" fill="#000" fill-opacity="${tones.light ? 0.18 : 0.45}"/>`)).blur(20).png().toBuffer();
  const composed = await compose(base, [{ input: floor, left: 0, top: 0 }, placed.shadow, placed.layer]);
  return { base: composed, layout: "top", labels: [], protectedAreas: [{ kind: "product", ...pct(placed.rect) }], evidence: { product: productEvidence(primary, cutout, placed.rect) } };
}

// ---------------------------------------------------------------- software

/** CSS px de uma linha de texto típica de interface (corpo 13–14 px). */
const UI_TEXT_CSS_PX = 13;
/**
 * Texto mínimo da interface NA ARTE (px do quadro 1080×1350) — o mesmo do Quality Gate (FIDELITY_LIMITS.minRenderedTextPx = 12)
 * com folga. 06/12/2026: a página inteira do Rumo ao Altar (2560 px, sem foco) numa janela de 920 px deu ≈ 9,3 px e foi
 * reprovada 3 vezes por legibilidade DEPOIS de gerar a cena; com foco (≈ 15,5 px) Vorix e PBC passaram.
 */
export const MIN_LEGIBLE_TEXT_PX = 12.5;

/** Maior largura da captura (px) que cabe legível numa área de `boxWidth` px da arte. */
export function maxLegibleSourceWidth(boxWidth: number, capture: Pick<CaptureInput, "devicePixelRatio">): number {
  return Math.floor((boxWidth * UI_TEXT_CSS_PX * (capture.devicePixelRatio ?? 1)) / MIN_LEGIBLE_TEXT_PX);
}

/** Extensão horizontal do conteúdo em cada linha da captura (amostrada), contra a cor de fundo das bordas. */
async function rowExtents(capture: CaptureInput, width: number) {
  const sampleW = Math.min(480, width);
  const k = sampleW / width;
  const { data, info } = await sharp(capture.data).rotate().resize(sampleW).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => (y * info.width + x) * info.channels;
  const border: number[][] = [];
  for (let x = 0; x < info.width; x += 4) { border.push([...data.subarray(at(x, 0), at(x, 0) + 3)], [...data.subarray(at(x, info.height - 1), at(x, info.height - 1) + 3)]); }
  for (let y = 0; y < info.height; y += 4) { border.push([...data.subarray(at(0, y), at(0, y) + 3)], [...data.subarray(at(info.width - 1, y), at(info.width - 1, y) + 3)]); }
  const median = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
  const bg = [0, 1, 2].map((c) => median(border.map((px) => px[c]!)));
  const rows: { min: number; max: number; ink: number }[] = [];
  for (let y = 0; y < info.height; y += 1) {
    let min = -1, max = -1, ink = 0;
    for (let x = 0; x < info.width; x += 1) {
      const i = at(x, y);
      if (Math.abs(data[i]! - bg[0]!) + Math.abs(data[i + 1]! - bg[1]!) + Math.abs(data[i + 2]! - bg[2]!) > 36) { ink += 1; if (min < 0) min = x; max = x; }
    }
    rows.push({ min: min / k, max: max / k, ink });
  }
  return { rows, k };
}

/**
 * RECORTE LEGÍVEL (06/12/2026): quando o trecho a mostrar não cabe legível na área, recorta a captura na largura
 * máxima legível — região do Diretor > foco cadastrado > a FAIXA da página cujo conteúdo cabe inteiro nessa largura
 * (sem cortar menu, botão ou card nas laterais: interface cortada é defeito). Nunca amplia além da captura nem inventa
 * interface: é sempre um trecho real da tela. `aspect` = altura/largura da área visível (para escolher a faixa).
 */
export async function legibleCrop(capture: CaptureInput, size: { width: number; height: number }, maxWidth: number, anchor?: Rect, aspect = 0.5): Promise<Rect> {
  const w = Math.round(Math.min(size.width, maxWidth));
  const visibleSrc = Math.round(w * aspect);
  // Âncora que cairia sobre uma área vazia (miniatura sem imagem) é descartada: a busca pela faixa escolhe outro trecho.
  if (anchor && hitsAvoid(capture, { x: anchor.x + anchor.w / 2 - w / 2, y: anchor.y, w, h: visibleSrc })) anchor = undefined;
  if (anchor && anchor.w > 0 && anchor.h > 0) {
    const x = Math.round(Math.max(0, Math.min(size.width - w, anchor.x + anchor.w / 2 - w / 2)));
    const y = Math.round(Math.max(0, Math.min(size.height - 1, anchor.y)));
    return { x, y, w, h: size.height - y };
  }
  try {
    const { rows, k } = await rowExtents(capture, size.width);
    const visible = Math.max(8, Math.round(w * aspect * k));
    let best: { score: number; x: number; y: number } | undefined;
    for (let y0 = 0; y0 + 4 < rows.length; y0 += 2) {
      // Começa numa linha sem conteúdo (não corta texto ao meio na horizontal), salvo o topo da página.
      if (y0 > 0 && rows[y0 - 1]!.ink > 0) continue;
      const band = rows.slice(y0, y0 + visible).filter((row) => row.ink > 0);
      if (!band.length) continue;
      const mins = band.map((row) => row.min).sort((a, b) => a - b), maxs = band.map((row) => row.max).sort((a, b) => a - b);
      const center = (mins[Math.floor(mins.length * 0.2)]! + maxs[Math.floor(maxs.length * 0.8)]!) / 2;
      const x = Math.max(0, Math.min(size.width - w, center - w / 2));
      let fit = 0, cut = 0;
      for (const row of band) (row.min >= x - 2 && row.max <= x + w + 2 ? (fit += row.ink) : (cut += row.ink));
      // Área vazia dentro da janela pesa como conteúdo cortado (a montagem não deve mostrar o card sem imagem).
      const window = { x: x, y: y0 / k, w, h: visible / k };
      const empty = (capture.avoid ?? []).reduce((sum, area) => sum + overlap(area, window) * k * k, 0);
      const score = fit - 4 * cut - 6 * empty - y0 * 0.02;
      if (!best || score > best.score) best = { score, x, y: y0 };
    }
    if (best) {
      const y = Math.round(Math.max(0, best.y / k - 12));
      // A janela termina antes da primeira faixa que NÃO cabe na largura (card/menu cortado nas laterais): a tela fica
      // mais baixa, mas inteira. Só quando sobra conteúdo suficiente (≥ 40% da altura visível).
      let end = -1;
      for (let row = best.y; row < Math.min(rows.length, best.y + visible); row += 1) {
        const item = rows[row]!;
        const blocked = (capture.avoid ?? []).some((area) => row / k >= area.y && row / k <= area.y + area.h && area.x < best!.x + w && area.x + area.w > best!.x);
        if (blocked || (item.ink > 0 && (item.min < best.x - 2 || item.max > best.x + w + 2))) {
          let blank = row;
          while (blank > best.y && rows[blank - 1]!.ink > 0) blank -= 1;
          end = blank;
          break;
        }
      }
      const h = end > best.y + visible * 0.4 ? Math.round(end / k + 8) - y : size.height - y;
      return { x: Math.round(best.x), y, w, h: Math.max(1, Math.min(size.height - y, h)) };
    }
  } catch { /* sem análise: centro da página */ }
  return { x: Math.round((size.width - w) / 2), y: 0, w, h: size.height };
}

async function captureRaw(capture: CaptureInput, region?: Rect) {
  let pipeline = sharp(capture.data).rotate();
  if (region) pipeline = sharp(await pipeline.extract({ left: Math.round(region.x), top: Math.round(region.y), width: Math.round(region.w), height: Math.round(region.h) }).toBuffer());
  return pipeline.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
}

export async function screenLayer(capture: CaptureInput, quad: Quad, region?: Rect) {
  const { data, info } = await captureRaw(capture, region);
  const layer = warpIntoQuad({ data, width: info.width, height: info.height }, quad, W, H);
  const scale = quadScale(quad, info.width, info.height);
  const dpr = capture.devicePixelRatio ?? 1;
  const xs = quad.map((point) => point.x);
  const ys = quad.map((point) => point.y);
  // Qualificação do trecho MOSTRADO (não da captura inteira): miniatura vazia, card sem conteúdo, bloco de carregamento.
  const quality = await assessCaptureQuality(capture.data, region).catch(() => undefined);
  return {
    input: await sharp(layer, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer(),
    evidence: {
      composited: true as const, captureId: capture.id, captureSha256: sha256Prefix(capture.data), ...(capture.feature ? { feature: capture.feature } : {}),
      quad, legibilityScale: scale, renderedTextPx: UI_TEXT_CSS_PX * dpr * scale,
      ...(quality ? { emptyAreaRatio: quality.emptyAreaRatio, emptyAreaCount: quality.emptyAreas.length, emptyAreas: quality.emptyAreas.slice(0, 12).map(({ x, y, w, h }) => ({ x, y, w, h })) } : {}),
      ...(region ? { sourceRegion: region } : {}),
      screenRect: { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) },
    },
  };
}

/** Janela de navegador reta com a captura real — moldura, barra com os três pontos e endereço. */
export async function browserWindow(capture: CaptureInput, box: Rect, tones: BrandTones, region?: Rect) {
  const bar = 40;
  const screen: Quad = [{ x: box.x, y: box.y + bar }, { x: box.x + box.w, y: box.y + bar }, { x: box.x + box.w, y: box.y + box.h }, { x: box.x, y: box.y + box.h }];
  const frame = svg(`<defs><clipPath id="c"><rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="16"/></clipPath></defs>
    <rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="16" fill="${tones.light ? "#FFFFFF" : "#16161F"}"/>
    <g clip-path="url(#c)"><rect x="${box.x}" y="${box.y}" width="${box.w}" height="${bar}" fill="${tones.light ? "#EEF0F3" : "#22222E"}"/></g>
    ${[0, 1, 2].map((index) => `<circle cx="${box.x + 22 + index * 18}" cy="${box.y + bar / 2}" r="5.5" fill="${["#FF5F57", "#FEBC2E", "#28C840"][index]}"/>`).join("")}
    <rect x="${box.x + box.w * 0.3}" y="${box.y + 10}" width="${box.w * 0.4}" height="${bar - 20}" rx="${(bar - 20) / 2}" fill="${tones.light ? "#FFFFFF" : "#2D2D3B"}"/>`);
  const shadow = await sharp(svg(`<rect x="${box.x + 6}" y="${box.y + 26}" width="${box.w}" height="${box.h}" rx="16" fill="#000" fill-opacity="${tones.light ? 0.25 : 0.6}"/>`)).blur(30).png().toBuffer();
  const screenPart = await screenLayer(capture, screen, region);
  const mask = svg(`<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="16" fill="#fff"/>`);
  const clipped = await sharp(screenPart.input).composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
  return { layers: [{ input: shadow, left: 0, top: 0 }, { input: frame, left: 0, top: 0 }, { input: clipped, left: 0, top: 0 }], evidence: screenPart.evidence };
}

/**
 * `textSide: "bottom"` = variante ESPELHADA (tela no alto, texto embaixo). 04/12/2026: janela, foco e notebook punham
 * sempre o texto no topo; numa marca de site, 3 peças seguidas bastavam para o controle de variedade barrar TODA
 * composição ("Mesma composição (device_laptop, texto top) em 3 das 3") — trocar de arquétipo não mudava a estrutura.
 */
export async function composeSoftware(archetype: string, input: { capture: CaptureInput; tones: BrandTones; scene?: Buffer; device?: { kind: DeviceKind; region?: Rect; layout?: CompositionResult["layout"] }; textSide?: "top" | "bottom" }): Promise<CompositionResult> {
  const { capture, tones } = input;
  const flip = input.textSide === "bottom";
  /** Faixa da tela na variante espelhada: abaixo da faixa do logo (04/12/2026: com 120 px o logo do Rumo ao Altar ficou
   * SOBRE a janela em todas as telas), acima da faixa de texto de baixo (TEXT_BANDS.bottom começa em 770). */
  const FLIP_TOP = 210, FLIP_BOTTOM = 740;
  // Aparelho DA CENA (celular, notebook, tablet, monitor) com a tela real encaixada em perspectiva — decisão do Diretor.
  if (archetype === "device_scene" && input.scene && input.device) {
    const base = await fitBase(input.scene, tones);
    const placed = await composeIntoDevice(base, capture, { kind: input.device.kind, ...(input.device.region ? { region: input.device.region } : {}) });
    return { base: placed.image, appliedArchetype: "device_scene", layout: input.device.layout ?? "top", labels: [], protectedAreas: [{ kind: "key_object", ...pct(placed.evidence.screenRect) }], evidence: { screen: placed.evidence } };
  }
  const meta = await sharp(capture.data).metadata();
  const captureW = meta.width ?? 1;
  const captureH = meta.height ?? 1;
  const isMobile = capture.form === "mobile" || captureH / captureW > 1.4;

  if (archetype === "phone_conversation" || isMobile) {
    const base = await fitBase(input.scene, tones, { x: 0.72, y: 0.5, r: 0.55 });
    // Proporção de aparelho de verdade (≈ 0,49) e com margem: o antigo 400×1140 (0,35) colado na borda virou uma
    // "tripa" na avaliação do cliente (Rumo ao Altar, 02/12/2026).
    const phone = { x: W - 72 - 440, y: H - 64 - 900, w: 440, h: 900 };
    const inset = 16;
    const screen: Quad = [{ x: phone.x + inset, y: phone.y + inset }, { x: phone.x + phone.w - inset, y: phone.y + inset }, { x: phone.x + phone.w - inset, y: phone.y + phone.h - inset }, { x: phone.x + inset, y: phone.y + phone.h - inset }];
    // Captura de desktop no celular: usa o trecho da funcionalidade, no formato da tela do aparelho.
    const ratio = (phone.w - 2 * inset) / (phone.h - 2 * inset);
    let region: Rect | undefined;
    if (!isMobile) {
      const focus = capture.focus ?? { x: 0, y: 0, w: captureW, h: captureH };
      const height = Math.min(captureH, focus.h);
      const width = Math.min(captureW, height * ratio);
      region = { x: Math.max(0, Math.min(captureW - width, focus.x + focus.w / 2 - width / 2)), y: Math.max(0, Math.min(captureH - height, focus.y)), w: width, h: height };
    } else {
      const height = Math.min(captureH, captureW / ratio);
      region = { x: 0, y: 0, w: captureW, h: height };
    }
    const body = svg(`<rect x="${phone.x}" y="${phone.y}" width="${phone.w}" height="${phone.h}" rx="58" fill="#0B0B10"/><rect x="${phone.x + 2}" y="${phone.y + 2}" width="${phone.w - 4}" height="${phone.h - 4}" rx="56" fill="none" stroke="#3A3A48" stroke-width="2"/>`);
    const shadow = await sharp(svg(`<rect x="${phone.x + 10}" y="${phone.y + 30}" width="${phone.w}" height="${phone.h}" rx="58" fill="#000" fill-opacity="${tones.light ? 0.3 : 0.6}"/>`)).blur(32).png().toBuffer();
    const screenPart = await screenLayer(capture, screen, region);
    const mask = svg(`<rect x="${phone.x + inset}" y="${phone.y + inset}" width="${phone.w - 2 * inset}" height="${phone.h - 2 * inset}" rx="44" fill="#fff"/>`);
    const clipped = await sharp(screenPart.input).composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
    const notch = svg(`<rect x="${phone.x + phone.w / 2 - 50}" y="${phone.y + 26}" width="100" height="26" rx="13" fill="#0B0B10"/>`);
    const composed = await compose(base, [{ input: shadow, left: 0, top: 0 }, { input: body, left: 0, top: 0 }, { input: clipped, left: 0, top: 0 }, { input: notch, left: 0, top: 0 }]);
    return { base: composed, layout: "left", labels: [], protectedAreas: [{ kind: "key_object", ...pct(phone) }], evidence: { screen: screenPart.evidence } };
  }

  if (archetype === "ui_focus" && (capture.region || capture.focus)) {
    // UM recorte grande do trecho que importa, com cantos arredondados e sombra suave. Antes: janela escurecida +
    // cartão com contorno dourado ligado por tracejado — o cliente viu "um quadrado e um risco em cima da imagem"
    // (Rumo ao Altar, 02/12/2026).
    const base = await fitBase(input.scene, tones, flip ? { x: 0.5, y: 0.25, r: 0.6 } : { x: 0.5, y: 0.8, r: 0.6 });
    const cardW = W - 128;
    const wanted = (capture.region ?? capture.focus)!;
    const focus = wanted.w > maxLegibleSourceWidth(cardW, capture) || hitsAvoid(capture, wanted)
      ? await legibleCrop(capture, { width: captureW, height: captureH }, Math.min(wanted.w, maxLegibleSourceWidth(cardW, capture)), wanted) : wanted;
    const maxH = flip ? FLIP_BOTTOM - FLIP_TOP : H - 60 - 620;
    const naturalH = Math.round(cardW * (focus.h / focus.w));
    const cardH = Math.min(naturalH, maxH);
    const card = { x: 64, y: flip ? FLIP_TOP : H - 60 - cardH, w: cardW, h: cardH };
    const cardQuad: Quad = [{ x: card.x, y: card.y }, { x: card.x + card.w, y: card.y }, { x: card.x + card.w, y: card.y + card.h }, { x: card.x, y: card.y + card.h }];
    const zoomed = await screenLayer(capture, cardQuad, { x: focus.x, y: focus.y, w: focus.w, h: Math.min(focus.h, focus.w * (card.h / card.w)) });
    const cardMask = svg(`<rect x="${card.x}" y="${card.y}" width="${card.w}" height="${card.h}" rx="22" fill="#fff"/>`);
    const cardClipped = await sharp(zoomed.input).composite([{ input: cardMask, blend: "dest-in" }]).png().toBuffer();
    const cardShadow = await sharp(svg(`<rect x="${card.x + 4}" y="${card.y + 24}" width="${card.w}" height="${card.h}" rx="22" fill="#000" fill-opacity="${tones.light ? 0.26 : 0.55}"/>`)).blur(34).png().toBuffer();
    const composed = await compose(base, [{ input: cardShadow, left: 0, top: 0 }, { input: cardClipped, left: 0, top: 0 }]);
    return {
      base: composed, layout: flip ? "bottom" : "top", labels: [],
      protectedAreas: [{ kind: "key_object", ...pct(card) }],
      evidence: { screen: { ...zoomed.evidence, screenRect: card } },
    };
  }

  if (archetype === "browser_window") {
    const base = await fitBase(input.scene, tones, flip ? { x: 0.5, y: 0.25, r: 0.6 } : { x: 0.5, y: 0.85, r: 0.6 });
    const width = 972;
    // Página larga demais para ler na janela: o trecho legível (região do Diretor/foco/conteúdo), não a página inteira.
    const crop = captureW > maxLegibleSourceWidth(width, capture) || capture.avoid?.length ? await legibleCrop(capture, { width: captureW, height: captureH }, maxLegibleSourceWidth(width, capture), capture.region ?? capture.focus, (flip ? FLIP_BOTTOM - FLIP_TOP : H - 60 - 610) / width) : undefined;
    const srcW = crop?.w ?? captureW, srcH = crop?.h ?? captureH;
    const height = Math.round(width * (srcH / srcW)) + 40;
    const box = flip
      ? { x: Math.round((W - width) / 2), y: FLIP_TOP, w: width, h: Math.min(height, FLIP_BOTTOM - FLIP_TOP) }
      : { x: Math.round((W - width) / 2), y: Math.max(610, H - 60 - height), w: width, h: Math.min(height, H - 60 - 610) };
    const visible = box.h < height ? Math.round(srcH * ((box.h - 40) / (height - 40))) : srcH;
    const region = crop ? { x: crop.x, y: crop.y, w: srcW, h: visible } : box.h < height ? { x: 0, y: 0, w: captureW, h: visible } : undefined;
    const browser = await browserWindow(capture, box, tones, region);
    const composed = await compose(base, browser.layers);
    return { base: composed, layout: flip ? "bottom" : "top", labels: [], protectedAreas: [{ kind: "key_object", ...pct(box) }], evidence: { screen: browser.evidence } };
  }

  // device_laptop (padrão) — tela real numa janela flutuante, centralizada, com sombra ampla e brilho discreto da
  // marca. O notebook desenhado em vetor (tampa chapada + base em polígono) pareceu "computador de brinquedo" na
  // avaliação do cliente (Rumo ao Altar, 02/12/2026).
  // Com CENA do Codex (software_scene): a janela continua LARGA (tela inteira, legível), mas desce e encurta — mostra o
  // topo da página — e a cena ganha a faixa do meio do quadro (03/12/2026: na PBC R22X a janela cobria a cena quase
  // inteira; janela estreita deixava a letra miúda e recorte lateral decepava a página).
  const withScene = Boolean(input.scene);
  const base = await fitBase(input.scene, tones, flip ? { x: 0.5, y: withScene ? 0.6 : 0.25, r: 0.62 } : withScene ? { x: 0.5, y: 0.45, r: 0.62 } : { x: 0.5, y: 0.82, r: 0.62 });
  const width = withScene ? 920 : 900;
  const anchor = capture.region ?? (withScene ? capture.focus : undefined);
  let focus = anchor && anchor.w > 0 && anchor.h > 0 ? anchor : undefined;
  // Trecho largo demais para ler (página inteira sem foco — Rumo ao Altar M4H4): recorte legível, centrado no que importa.
  if ((focus?.w ?? captureW) > maxLegibleSourceWidth(width, capture) || hitsAvoid(capture, focus ?? { x: 0, y: 0, w: captureW, h: captureH })) focus = await legibleCrop(capture, { width: captureW, height: captureH }, Math.min(focus?.w ?? captureW, maxLegibleSourceWidth(width, capture)), capture.region ?? capture.focus, (Math.min(withScene ? 494 : 636, 600) - 40) / width);
  const srcW = focus?.w ?? captureW, srcH = focus?.h ?? captureH;
  const height = Math.round(width * (srcH / srcW)) + 40;
  const top = withScene ? 800 : 630, bottomGap = withScene ? 56 : 84;
  const box = flip
    ? { x: Math.round((W - width) / 2), y: FLIP_TOP, w: width, h: Math.min(height, FLIP_BOTTOM - FLIP_TOP) }
    : { x: Math.round((W - width) / 2), y: Math.max(top, H - bottomGap - height), w: width, h: Math.min(height, H - bottomGap - top) };
  const visibleH = box.h < height ? Math.round(srcH * ((box.h - 40) / (height - 40))) : srcH;
  const region = focus ? { x: focus.x, y: focus.y, w: srcW, h: visibleH } : box.h < height ? { x: 0, y: 0, w: captureW, h: visibleH } : undefined;
  const glow = await sharp(svg(`<rect x="${box.x - 30}" y="${box.y - 10}" width="${box.w + 60}" height="${box.h + 40}" rx="40" fill="${tones.accent}" fill-opacity="${tones.light ? 0.16 : 0.35}"/>`)).blur(70).png().toBuffer();
  const browser = await browserWindow(capture, box, tones, region);
  const composed = await compose(base, [{ input: glow, left: 0, top: 0 }, ...browser.layers]);
  return { base: composed, layout: flip ? "bottom" : "top", labels: [], protectedAreas: [{ kind: "key_object", ...pct(box) }], evidence: { screen: browser.evidence } };
}

// ---------------------------------------------------------------- conceitual

/** Peça tipográfica: fundo da marca com formas de destaque discretas; o texto vem do renderizador. */
export async function composeTypographic(input: { tones: BrandTones; scene?: Buffer }): Promise<CompositionResult> {
  const base = await fitBase(input.scene, input.tones, { x: 0.85, y: 0.9, r: 0.7 });
  const shapes = svg(`<circle cx="${W * 0.82}" cy="${H * 0.8}" r="250" fill="none" stroke="${input.tones.accent}" stroke-opacity="0.55" stroke-width="3"/>
    <circle cx="${W * 0.82}" cy="${H * 0.8}" r="170" fill="${input.tones.accent}" fill-opacity="0.12"/>
    <rect x="84" y="${H - 150}" width="160" height="5" rx="2" fill="${input.tones.accent}"/>`);
  return { base: await compose(base, [{ input: shapes, left: 0, top: 0 }]), layout: "top", labels: [], protectedAreas: [], evidence: {} };
}
