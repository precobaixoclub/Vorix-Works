import sharp from "sharp";
import { sha256Prefix, type Rect } from "./image-analysis.js";
import { brandBackdrop, browserWindow, compose, screenLayer, silhouetteShadow, CANVAS, type BrandTones, type CaptureInput, type Placed, type ProductPhotoInput, type ProtectedArea } from "./compositions.js";
import { cutoutProduct, type ProductCutout } from "./product-cutout.js";
import type { Quad } from "./perspective-warp.js";
import { fitInterfaceRegion, interfaceViewport, TILT_SCALE, type Box, type LayoutElement, type LayoutSpec } from "../../../application/creative-engine/layout-spec.js";

/**
 * COMPOSITOR LIVRE (08/12/2026) — executa a especificação de layout do Diretor (layout-spec.ts) camada por camada, com
 * os arquivos ORIGINAIS: fundo (superfície da marca, cor lisa ou a foto gerada na área que o Diretor reservou), telas
 * reais (janela, recorte ou celular, no trecho e na caixa pedidos, sem distorcer), produto (recortado ou emoldurado) e
 * formas gráficas. Texto, véu e logo são desenhados depois pelo renderizador (codex-social-render.mjs), nas caixas do
 * mesmo plano. Nada é reposicionado por regra própria: o que não couber volta como problema ANTES de gerar.
 */

const W = CANVAS.width;
const H = CANVAS.height;
const svg = (body: string, width: number = W, height: number = H) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body}</svg>`);
const hexRgb = (hex: string) => [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16)) as [number, number, number];
const mix = (a: string, b: string, t: number) => `#${hexRgb(a).map((value, index) => Math.round(value * (1 - t) + hexRgb(b)[index]! * t).toString(16).padStart(2, "0")).join("")}`;
const quadOf = (b: Box): Quad => [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }];

/**
 * Quadrilátero da tela com os recursos de direção de arte (09/12/2026): perspectiva (o lado de trás encolhe para
 * TILT_SCALE da altura e recua 6% na largura) ou rotação no plano em torno do centro. Sem recurso: a caixa reta.
 */
export function artQuad(b: Box, tilt?: LayoutElement["tilt"], rotate?: number): Quad {
  if (tilt === "left" || tilt === "right") {
    const inset = (b.h * (1 - TILT_SCALE)) / 2;
    const depth = b.w * 0.06;
    return tilt === "left"
      ? [{ x: b.x, y: b.y }, { x: b.x + b.w - depth, y: b.y + inset }, { x: b.x + b.w - depth, y: b.y + b.h - inset }, { x: b.x, y: b.y + b.h }]
      : [{ x: b.x + depth, y: b.y + inset }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x + depth, y: b.y + b.h - inset }];
  }
  if (rotate && Math.abs(rotate) >= 0.5) {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2, a = (rotate * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
    return quadOf(b).map((point) => ({ x: cx + (point.x - cx) * cos - (point.y - cy) * sin, y: cy + (point.x - cx) * sin + (point.y - cy) * cos })) as Quad;
  }
  return quadOf(b);
}
const polygon = (quad: Quad) => quad.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");

export type FreeTones = BrandTones & { darkSurface: string; lightSurface: string; primary: string };
/** Parte da caixa dentro do quadro (elementos que sangram). */
const clipToCanvas = (b: Rect): Rect => { const x0 = Math.max(0, b.x), y0 = Math.max(0, b.y), x1 = Math.min(W, b.x + b.w), y1 = Math.min(H, b.y + b.h); return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) }; };
export type FreeCaptureInput = CaptureInput & { width?: number; height?: number };

export type FreeScreenEvidence = {
  element: string; composited: true; captureId: string; captureSha256: string; feature?: string; frame: LayoutElement["frame"];
  legibilityScale: number; renderedTextPx: number; screenRect: Rect; sourceRegion: Rect; emptyAreaRatio?: number; emptyAreaCount?: number; emptyAreas?: Rect[];
  /** Ajuste do trecho à caixa: zoom, trecho pedido aparado e quanto dele ficou fora. */
  fit: { zoom: number; trimmed: boolean; lostShare: number };
};
/**
 * ENQUADRAMENTO DO PRODUTO (06/12/2026, prova CMKV-030): tocar a borda não é defeito por si — sangria e recorte
 * editorial são recursos do Diretor. O que se mede é o ASSUNTO da foto (separado do fundo de estúdio pelo recorte):
 * quanto dele aparece na arte, quanto a moldura cortou e quanto saiu por cada borda do quadro. Quando o assunto já
 * chega cortado na própria foto (peça vestida por modelo, cena) ou o fundo não se separa com confiança, a região do
 * produto NÃO é conhecida — nada é inventado: o enquadramento fica para a revisão visual decidir.
 */
export type ProductFraming = {
  /** A caixa do produto passa da borda do quadro (sangria). */
  bleeds: boolean;
  /** Bordas do quadro que a caixa cruza. */
  edges: Array<"top" | "right" | "bottom" | "left">;
  /** O assunto foi separado do fundo com confiança (recorte de estúdio sem artefato). */
  measured: boolean;
  /** O assunto encosta na borda da PRÓPRIA foto (peça vestida, cena): a região do produto não é separável. */
  subjectCutInSource: boolean;
  /** Fração do assunto da foto que aparece na arte (0–1); só com `measured`. */
  visibleShare?: number;
  /** Fração do assunto cortada pela moldura (recorte da foto dentro da caixa). */
  lostToFrame?: number;
  /** Fração do assunto que saiu por cada borda do quadro. */
  lostByEdge?: { top: number; right: number; bottom: number; left: number };
};
export type FreeProductEvidence = {
  element: string; composited: true; sourceId: string; sourceSha256: string; productCode?: string; variantLabel?: string; rect: Rect; coverage: number; touchesEdge: boolean;
  treatment: "cutout" | "framed" | "none"; cutout: { used: boolean; ok: boolean; reasons: string[] };
  framing?: ProductFraming;
};
export type FreeCompositionResult = {
  base: Buffer;
  screens: FreeScreenEvidence[];
  products: FreeProductEvidence[];
  photo?: { rect: Box; placeholder: boolean; crop?: Rect; subjects: Array<ProtectedArea & { rect: Rect }> };
  /** Áreas que o texto não pode cobrir sem declaração (px do quadro). */
  protectedRects: Array<{ kind: ProtectedArea["kind"]; x: number; y: number; w: number; h: number; element?: string }>;
  /** Execução registrada (o que foi feito com cada elemento). */
  executed: string[];
};

export type FreeCompositionInput = {
  spec: LayoutSpec;
  captures: Record<string, FreeCaptureInput>;
  products?: Record<string, ProductPhotoInput>;
  /** Foto gerada (ausente na prova sem custo: entra um marcador neutro na área dela). */
  scene?: Buffer;
  /** Áreas protegidas devolvidas pelo gerador (% da foto gerada). */
  sceneAreas?: ProtectedArea[];
  /** Correção local: desloca o recorte da foto dentro da folga (−1..1 em cada eixo). */
  sceneShift?: { x: number; y: number };
  tones: FreeTones;
};

const colorOf = (name: string, tones: FreeTones, tone: "dark" | "light") => ({
  accent: tones.accent, primary: tones.primary, foreground: tone === "dark" ? tones.lightSurface : tones.darkSurface, inverse: tone === "dark" ? tones.darkSurface : tones.lightSurface,
  muted: mix(tone === "dark" ? tones.darkSurface : tones.lightSurface, tones.accent, 0.18), auto: tones.primary,
}[name] ?? tones.primary);

async function shapeLayer(element: LayoutElement, tones: FreeTones, tone: "dark" | "light"): Promise<Placed> {
  const { rect } = element;
  const color = colorOf(element.color, tones, tone);
  const opacity = element.opacity.toFixed(2);
  const kind = element.fill ?? "solid";
  // Preenchimento (09/12/2026): degradê até transparente (no eixo maior), luz difusa ou só o contorno.
  const defs = kind === "gradient" ? `<defs><linearGradient id="g" x1="0" y1="0" x2="${rect.w >= rect.h ? 1 : 0}" y2="${rect.w >= rect.h ? 0 : 1}"><stop offset="0" stop-color="${color}" stop-opacity="${opacity}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>`
    : kind === "glow" ? `<defs><radialGradient id="g" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="${color}" stop-opacity="${opacity}"/><stop offset="0.55" stop-color="${color}" stop-opacity="${(element.opacity * 0.35).toFixed(2)}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient></defs>` : "";
  const paint = kind === "gradient" || kind === "glow" ? `fill="url(#g)"` : kind === "outline" ? `fill="none" stroke="${color}" stroke-opacity="${opacity}" stroke-width="${Math.max(2, Math.min(8, Math.round(Math.min(rect.w, rect.h) / 40)))}"` : `fill="${color}" fill-opacity="${opacity}"`;
  const shape = kind === "glow" ? "circle" : element.shape;
  const inner = shape === "circle" ? `<ellipse cx="${rect.x + rect.w / 2}" cy="${rect.y + rect.h / 2}" rx="${rect.w / 2}" ry="${rect.h / 2}" ${paint}/>`
    : shape === "line" ? (() => { const t = Math.max(2, Math.min(8, Math.min(rect.w, rect.h))); return rect.w >= rect.h ? `<rect x="${rect.x}" y="${rect.y + rect.h / 2 - t / 2}" width="${rect.w}" height="${t}" rx="${t / 2}" fill="${color}" fill-opacity="${opacity}"/>` : `<rect x="${rect.x + rect.w / 2 - t / 2}" y="${rect.y}" width="${t}" height="${rect.h}" rx="${t / 2}" fill="${color}" fill-opacity="${opacity}"/>`; })()
      : `<rect x="${rect.x}" y="${rect.y}" width="${rect.w}" height="${rect.h}" rx="${shape === "rounded" ? Math.min(28, rect.w / 4, rect.h / 4) : 0}" ${paint}/>`;
  const rotated = element.rotate ? `<g transform="rotate(${element.rotate} ${rect.x + rect.w / 2} ${rect.y + rect.h / 2})">${inner}</g>` : inner;
  const layer = await sharp(svg(`${defs}${rotated}`)).png().toBuffer();
  return { input: kind === "glow" ? await sharp(layer).blur(Math.max(8, Math.min(60, Math.round(Math.min(rect.w, rect.h) / 8)))).png().toBuffer() : layer, left: 0, top: 0 };
}

async function interfaceLayers(element: LayoutElement, capture: FreeCaptureInput, tones: FreeTones) {
  const meta = await sharp(capture.data).metadata();
  const size = { width: capture.width ?? meta.width ?? 1, height: capture.height ?? meta.height ?? 1, devicePixelRatio: capture.devicePixelRatio };
  const viewport = interfaceViewport(element.rect, element.frame);
  const fit = fitInterfaceRegion(element.region, size, viewport, { center: element.frame === "circle" });
  const region = fit.crop;
  const layers: Placed[] = [];
  let evidence;
  if (element.frame === "browser") {
    const browser = await browserWindow(capture, element.rect, tones, region);
    layers.push(...browser.layers);
    evidence = browser.evidence;
  } else if (element.frame === "phone") {
    const r = element.rect;
    const radius = Math.round(Math.min(r.w, r.h) * 0.13);
    const shadow = await sharp(svg(`<rect x="${r.x + 10}" y="${r.y + 28}" width="${r.w}" height="${r.h}" rx="${radius}" fill="#000" fill-opacity="${tones.light ? 0.3 : 0.6}"/>`)).blur(30).png().toBuffer();
    const body = svg(`<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="${radius}" fill="#0B0B10"/><rect x="${r.x + 2}" y="${r.y + 2}" width="${r.w - 4}" height="${r.h - 4}" rx="${radius - 2}" fill="none" stroke="#3A3A48" stroke-width="2"/>`);
    const part = await screenLayer(capture, quadOf(viewport), region);
    const clipped = await sharp(part.input).composite([{ input: svg(`<rect x="${viewport.x}" y="${viewport.y}" width="${viewport.w}" height="${viewport.h}" rx="${Math.max(8, radius - 12)}" fill="#fff"/>`), blend: "dest-in" }]).png().toBuffer();
    layers.push({ input: shadow, left: 0, top: 0 }, { input: body, left: 0, top: 0 }, { input: clipped, left: 0, top: 0 });
    evidence = part.evidence;
  } else if (element.frame === "circle") {
    // LUPA (09/12/2026): o trecho num círculo com anel na cor da marca e sombra — o detalhe que prova o benefício.
    const v = viewport;
    const d = Math.min(v.w, v.h);
    const c = { x: v.x + v.w / 2, y: v.y + v.h / 2 };
    const part = await screenLayer(capture, quadOf(v), region);
    const ring = Math.max(4, Math.round(d * 0.018));
    layers.push({ input: await sharp(svg(`<circle cx="${c.x + 6}" cy="${c.y + 22}" r="${d / 2}" fill="#000" fill-opacity="${tones.light ? 0.28 : 0.6}"/>`)).blur(30).png().toBuffer(), left: 0, top: 0 });
    layers.push({ input: await sharp(part.input).composite([{ input: svg(`<circle cx="${c.x}" cy="${c.y}" r="${d / 2}" fill="#fff"/>`), blend: "dest-in" }]).png().toBuffer(), left: 0, top: 0 });
    layers.push({ input: await sharp(svg(`<circle cx="${c.x}" cy="${c.y}" r="${d / 2 - ring / 2}" fill="none" stroke="${tones.accent}" stroke-width="${ring}"/>`)).png().toBuffer(), left: 0, top: 0 });
    evidence = part.evidence;
  } else {
    // "card": recorte com cantos e sombra; "none": o trecho reto, sem moldura. Perspectiva/rotação: o mesmo no quadrilátero.
    const quad = artQuad(viewport, element.tilt, element.rotate);
    const flat = !element.tilt && !element.rotate;
    const part = await screenLayer(capture, quad, region);
    if (element.frame === "card") {
      const v = viewport;
      const shadowShape = flat ? `<rect x="${v.x + 4}" y="${v.y + 22}" width="${v.w}" height="${v.h}" rx="22" fill="#000" fill-opacity="${tones.light ? 0.24 : 0.55}"/>` : `<polygon points="${polygon(quad.map((point) => ({ x: point.x + 4, y: point.y + 22 })) as Quad)}" fill="#000" fill-opacity="${tones.light ? 0.24 : 0.55}"/>`;
      const maskShape = flat ? `<rect x="${v.x}" y="${v.y}" width="${v.w}" height="${v.h}" rx="22" fill="#fff"/>` : `<polygon points="${polygon(quad)}" fill="#fff" stroke="#fff" stroke-width="2" stroke-linejoin="round"/>`;
      layers.push({ input: await sharp(svg(shadowShape)).blur(32).png().toBuffer(), left: 0, top: 0 });
      layers.push({ input: await sharp(part.input).composite([{ input: svg(maskShape), blend: "dest-in" }]).png().toBuffer(), left: 0, top: 0 });
    } else layers.push({ input: part.input, left: 0, top: 0 });
    evidence = part.evidence;
  }
  const screen: FreeScreenEvidence = {
    element: element.id, composited: true, captureId: evidence.captureId, captureSha256: evidence.captureSha256, ...(evidence.feature ? { feature: evidence.feature } : {}), frame: element.frame,
    legibilityScale: evidence.legibilityScale, renderedTextPx: evidence.renderedTextPx, screenRect: viewport, sourceRegion: region,
    ...(evidence.emptyAreaRatio !== undefined ? { emptyAreaRatio: evidence.emptyAreaRatio, emptyAreaCount: evidence.emptyAreaCount, emptyAreas: evidence.emptyAreas } : {}),
    fit: { zoom: fit.zoom, trimmed: fit.trimmed, lostShare: fit.lostShare },
  };
  return { layers, screen };
}

/** Gira uma camada em torno do próprio centro (fundo transparente): devolve o deslocamento do canto, que cresce com o giro. */
async function turnLayer(input: Buffer, degrees: number | undefined) {
  if (!degrees) return { input, dx: 0, dy: 0 };
  const before = await sharp(input).metadata();
  const turned = await sharp(input).rotate(degrees, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const after = await sharp(turned).metadata();
  return { input: turned, dx: -Math.round(((after.width ?? 0) - (before.width ?? 0)) / 2), dy: -Math.round(((after.height ?? 0) - (before.height ?? 0)) / 2) };
}

const EDGE_PAD = 2;
/** Bordas do quadro que um quadrilátero cruza. */
function edgesCrossed(quad: Quad): ProductFraming["edges"] {
  const xs = quad.map((point) => point.x), ys = quad.map((point) => point.y);
  return [
    ...(Math.min(...ys) < 0 ? ["top" as const] : []), ...(Math.max(...xs) > W ? ["right" as const] : []),
    ...(Math.max(...ys) > H ? ["bottom" as const] : []), ...(Math.min(...xs) < 0 ? ["left" as const] : []),
  ];
}

/**
 * Mede o enquadramento (ver ProductFraming). `toCanvas` leva um ponto da foto (frações 0–1 da foto orientada) para o
 * quadro, ou devolve undefined quando a moldura o cortou. Amostragem em grade (~300 px no lado maior do recorte).
 */
export async function measureFraming(photo: Buffer, quad: Quad, toCanvas: (u: number, v: number) => { x: number; y: number } | undefined, known?: ProductCutout): Promise<ProductFraming> {
  const edges = edgesCrossed(quad);
  const framing: ProductFraming = { bleeds: edges.length > 0, edges, measured: false, subjectCutInSource: false };
  const cutout = known ?? await cutoutProduct(photo).catch(() => undefined);
  if (!cutout || !cutout.quality.ok || cutout.confidence < 0.5) return framing;
  const { width, height, bbox } = cutout;
  framing.measured = true;
  framing.subjectCutInSource = bbox.x <= EDGE_PAD || bbox.y <= EDGE_PAD || bbox.x + bbox.w >= width - EDGE_PAD || bbox.y + bbox.h >= height - EDGE_PAD;
  const { data } = await sharp(cutout.png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const step = Math.max(1, Math.round(Math.max(width, height) / 300));
  let total = 0, frame = 0;
  const lost = { top: 0, right: 0, bottom: 0, left: 0 };
  for (let y = bbox.y; y < bbox.y + bbox.h; y += step) {
    for (let x = bbox.x; x < bbox.x + bbox.w; x += step) {
      if (data[(y * width + x) * 4 + 3]! <= 128) continue;
      total += 1;
      const point = toCanvas((x + 0.5) / width, (y + 0.5) / height);
      if (!point) { frame += 1; continue; }
      // Borda mais ultrapassada decide o lado (canto: o maior excesso).
      const over = { left: -point.x, right: point.x - W, top: -point.y, bottom: point.y - H };
      const side = (Object.entries(over) as Array<[keyof typeof lost, number]>).filter(([, value]) => value >= 0).sort((a, b) => b[1] - a[1])[0];
      if (side) lost[side[0]] += 1;
    }
  }
  if (!total) return { ...framing, measured: false };
  const share = (value: number) => Math.round((value / total) * 1000) / 1000;
  const outside = lost.top + lost.right + lost.bottom + lost.left;
  return { ...framing, visibleShare: share(total - frame - outside), lostToFrame: share(frame), lostByEdge: { top: share(lost.top), right: share(lost.right), bottom: share(lost.bottom), left: share(lost.left) } };
}

/** Giro no plano em torno de um centro (mesmo sentido do sharp.rotate e do artQuad: positivo = horário). */
const turn = (cx: number, cy: number, degrees: number | undefined) => {
  const a = ((degrees ?? 0) * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  return (x: number, y: number) => ({ x: cx + (x - cx) * cos - (y - cy) * sin, y: cy + (x - cx) * sin + (y - cy) * cos });
};

async function productLayers(element: LayoutElement, photo: ProductPhotoInput, executed: string[]) {
  const r = element.rect;
  const layers: Placed[] = [];
  let treatment = element.treatment;
  let cutoutInfo = { used: false, ok: true, reasons: [] as string[] };
  let placed: Rect = r;
  let pixelShare = 1;
  let framing: ProductFraming | undefined;
  if (treatment === "cutout") {
    const cutout = await cutoutProduct(photo.data).catch(() => undefined);
    if (cutout && cutout.quality.ok && cutout.confidence >= 0.5) {
      const b = cutout.bbox;
      const scale = Math.min(r.w / b.w, r.h / b.h);
      const piece = await sharp(cutout.png).extract({ left: b.x, top: b.y, width: b.w, height: b.h }).resize(Math.max(1, Math.round(b.w * scale)), Math.max(1, Math.round(b.h * scale))).png().toBuffer();
      const pm = await sharp(piece).metadata();
      const left = Math.round(r.x + (r.w - (pm.width ?? 0)) / 2);
      const top = Math.round(r.y + r.h - (pm.height ?? 0));
      // Giro em torno do centro do recorte (antes o canto ficava fixo e a peça "escorregava" com o giro).
      const turned = await turnLayer(piece, element.rotate);
      layers.push({ input: await silhouetteShadow(turned.input, 0.4, 20), left: left + turned.dx + 12, top: top + turned.dy + 16 }, { input: turned.input, left: left + turned.dx, top: top + turned.dy });
      placed = { x: left, y: top, w: pm.width ?? 0, h: pm.height ?? 0 };
      pixelShare = cutout.coverage / Math.max(0.01, (b.w * b.h) / (cutout.width * cutout.height));
      cutoutInfo = { used: true, ok: true, reasons: [] };
      // Enquadramento medido no próprio recorte: o ponto da foto vai à peça (escala da caixa) e gira com ela.
      const pw = pm.width ?? 0, ph = pm.height ?? 0, spin = turn(left + pw / 2, top + ph / 2, element.rotate);
      framing = await measureFraming(photo.data, artQuad({ x: left, y: top, w: pw, h: ph }, undefined, element.rotate),
        (u, v) => spin(left + (u * cutout.width - b.x) * scale, top + (v * cutout.height - b.y) * scale), cutout);
    } else {
      // Recorte sem qualidade: a foto ORIGINAL emoldurada na mesma caixa (registrado — nunca um recorte com artefato).
      executed.push(`${element.id}: recorte do produto sem qualidade (${cutout?.quality.reasons.join("; ") || "falhou"}) → foto original emoldurada na mesma caixa`);
      treatment = "framed";
    }
  }
  if (treatment === "framed") {
    const framed = await sharp(photo.data).rotate().resize(r.w, r.h, { fit: "cover", position: "attention" }).composite([{ input: svg(`<rect width="${r.w}" height="${r.h}" rx="20" fill="#fff"/>`, r.w, r.h), blend: "dest-in" }]).png().toBuffer();
    if (element.rotate) {
      // Foto emoldurada GIRADA (09/12/2026, demo de produto: o giro pedido só valia para o recorte). Sombra acompanha o giro.
      const turned = await turnLayer(framed, element.rotate);
      layers.push({ input: await silhouetteShadow(turned.input, 0.35, 24), left: r.x + turned.dx + 6, top: r.y + turned.dy + 20 }, { input: turned.input, left: r.x + turned.dx, top: r.y + turned.dy });
    } else {
      layers.push({ input: await sharp(svg(`<rect x="${r.x + 6}" y="${r.y + 20}" width="${r.w}" height="${r.h}" rx="20" fill="#000" fill-opacity="0.35"/>`)).blur(28).png().toBuffer(), left: 0, top: 0 }, { input: framed, left: r.x, top: r.y });
    }
    // Moldura "cobrir" com foco por atenção: o deslocamento do recorte vem do próprio sharp (o que ficou fora da caixa
    // é recorte intencional da foto — contado à parte do que sai pela borda do quadro).
    const meta = await sharp(photo.data).metadata();
    const swap = (meta.orientation ?? 1) >= 5;
    const pw = (swap ? meta.height : meta.width) ?? r.w, ph = (swap ? meta.width : meta.height) ?? r.h;
    const fit = Math.max(r.w / pw, r.h / ph), rw = Math.round(pw * fit), rh = Math.round(ph * fit);
    const { info } = await sharp(photo.data).rotate().resize(r.w, r.h, { fit: "cover", position: "attention" }).raw().toBuffer({ resolveWithObject: true });
    const offset = info as typeof info & { cropOffsetLeft?: number; cropOffsetTop?: number };
    const ox = offset.cropOffsetLeft ?? -(rw - r.w) / 2, oy = offset.cropOffsetTop ?? -(rh - r.h) / 2;
    const spin = turn(r.x + r.w / 2, r.y + r.h / 2, element.rotate);
    framing = await measureFraming(photo.data, artQuad(r, undefined, element.rotate), (u, v) => {
      const x = u * rw + ox, y = v * rh + oy;
      return x < 0 || y < 0 || x >= r.w || y >= r.h ? undefined : spin(r.x + x, r.y + y);
    });
  } else if (treatment === "none") {
    const whole = await sharp(photo.data).rotate().resize(r.w, r.h, { fit: "inside" }).png().toBuffer();
    const m = await sharp(whole).metadata();
    placed = { x: Math.round(r.x + (r.w - (m.width ?? 0)) / 2), y: Math.round(r.y + (r.h - (m.height ?? 0)) / 2), w: m.width ?? 0, h: m.height ?? 0 };
    layers.push({ input: whole, left: placed.x, top: placed.y });
    const box = placed;
    framing = await measureFraming(photo.data, quadOf(box), (u, v) => ({ x: box.x + u * box.w, y: box.y + v * box.h }));
  }
  const evidence: FreeProductEvidence = {
    element: element.id, composited: true, sourceId: photo.id, sourceSha256: sha256Prefix(photo.data), ...(photo.productCode ? { productCode: photo.productCode } : {}), ...(photo.variantLabel ? { variantLabel: photo.variantLabel } : {}),
    rect: placed, coverage: (placed.w * placed.h * Math.min(1, pixelShare)) / (W * H), touchesEdge: placed.x < 0 || placed.y < 0 || placed.x + placed.w > W, treatment, cutout: cutoutInfo, ...(framing ? { framing } : {}),
  };
  return { layers, evidence };
}

/** Foto gerada na área do Diretor: "cobrir" a área sem distorcer, levando o assunto (áreas do gerador) para onde ele pediu. */
async function photoLayer(spec: LayoutSpec, scene: Buffer | undefined, areas: ProtectedArea[], shift: { x: number; y: number } | undefined, tones: FreeTones) {
  const rect = spec.background.photo!;
  if (!scene) {
    // Prova sem custo: marcador neutro na área da foto (mede tudo o que não depende dela).
    const tone = spec.background.tone === "dark" ? tones.darkSurface : tones.lightSurface;
    const placeholder = svg(`<defs><linearGradient id="p" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${mix(tone, "#808080", 0.35)}"/><stop offset="1" stop-color="${mix(tone, tones.accent, 0.25)}"/></linearGradient></defs><rect x="${rect.x}" y="${rect.y}" width="${rect.w}" height="${rect.h}" fill="url(#p)"/>`);
    return { layers: [{ input: await sharp(placeholder).png().toBuffer(), left: 0, top: 0 }], info: { rect, placeholder: true, subjects: [] as Array<ProtectedArea & { rect: Rect }> } };
  }
  const meta = await sharp(scene).metadata();
  const sw = meta.width ?? 1, sh = meta.height ?? 1;
  const scale = Math.max(rect.w / sw, rect.h / sh);
  const fullW = Math.ceil(sw * scale), fullH = Math.ceil(sh * scale);
  const slackX = fullW - rect.w, slackY = fullH - rect.h;
  // Assunto do gerador (maior área protegida não-rosto, senão o rosto) → leva o centro dele para o centro de subjectArea.
  const subject = [...areas].filter((item) => item.kind !== "face").sort((a, b) => b.width * b.height - a.width * a.height)[0] ?? areas[0];
  const target = spec.background.subjectArea ?? { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2, w: 0, h: 0 };
  let ox = slackX / 2, oy = slackY / 2;
  if (subject) {
    const cx = ((subject.x + subject.width / 2) / 100) * fullW, cy = ((subject.y + subject.height / 2) / 100) * fullH;
    ox = cx - (target.x + target.w / 2 - rect.x);
    oy = cy - (target.y + target.h / 2 - rect.y);
  }
  if (shift) { ox += (shift.x * slackX) / 2; oy += (shift.y * slackY) / 2; }
  ox = Math.round(Math.max(0, Math.min(slackX, ox)));
  oy = Math.round(Math.max(0, Math.min(slackY, oy)));
  const placed = await sharp(scene).rotate().resize(fullW, fullH).extract({ left: ox, top: oy, width: rect.w, height: rect.h }).png().toBuffer();
  const subjects = areas.map((item) => {
    const x = (item.x / 100) * fullW - ox + rect.x, y = (item.y / 100) * fullH - oy + rect.y;
    const w = (item.width / 100) * fullW, h = (item.height / 100) * fullH;
    const x0 = Math.max(rect.x, x), y0 = Math.max(rect.y, y), x1 = Math.min(rect.x + rect.w, x + w), y1 = Math.min(rect.y + rect.h, y + h);
    return { ...item, rect: { x: Math.round(x0), y: Math.round(y0), w: Math.round(Math.max(0, x1 - x0)), h: Math.round(Math.max(0, y1 - y0)) } };
  }).filter((item) => item.rect.w > 4 && item.rect.h > 4);
  return { layers: [{ input: placed, left: rect.x, top: rect.y }], info: { rect, placeholder: false, crop: { x: ox, y: oy, w: rect.w, h: rect.h }, subjects } };
}

export async function composeFree(input: FreeCompositionInput): Promise<FreeCompositionResult> {
  const { spec, tones } = input;
  const tone = spec.background.tone;
  const surface = tone === "dark" ? tones.darkSurface : tones.lightSurface;
  const executed: string[] = [];
  const base = spec.background.kind === "solid"
    ? await sharp({ create: { width: W, height: H, channels: 4, background: surface } }).png().toBuffer()
    : await brandBackdrop({ ...tones, surface, light: tone === "light" }, spec.background.kind === "gradient" ? { x: 0.2, y: 0.15, r: 0.9, strength: tone === "light" ? 0.18 : 0.5 } : undefined);
  const layers: Placed[] = [];
  let photo: FreeCompositionResult["photo"];
  if (spec.background.kind === "photo" && spec.background.photo) {
    const placed = await photoLayer(spec, input.scene, input.sceneAreas ?? [], input.sceneShift, tones);
    layers.push(...placed.layers);
    photo = placed.info;
    executed.push(`foto ${placed.info.placeholder ? "(marcador da prova sem custo)" : "gerada"} em ${spec.background.photo.w}×${spec.background.photo.h} @ ${spec.background.photo.x},${spec.background.photo.y}`);
  }
  const screens: FreeScreenEvidence[] = [];
  const products: FreeProductEvidence[] = [];
  const protectedRects: FreeCompositionResult["protectedRects"] = [];
  for (const element of spec.elements) {
    if (element.role === "shape") { layers.push(await shapeLayer(element, tones, tone)); continue; }
    if (element.role === "interface") {
      const capture = element.source ? input.captures[element.source] : undefined;
      if (!capture) throw new Error(`QUALITY_LAYOUT: tela ${element.sourceKey ?? element.source} indisponível para ${element.id}`);
      const part = await interfaceLayers(element, capture, tones);
      layers.push(...part.layers);
      screens.push(part.screen);
      protectedRects.push({ kind: "key_object", ...clipToCanvas(part.screen.screenRect), element: element.id });
      executed.push(`${element.id}: tela ${element.sourceKey} (${element.frame}) em ${element.rect.w}×${element.rect.h} @ ${element.rect.x},${element.rect.y} — trecho ${part.screen.sourceRegion.w}×${part.screen.sourceRegion.h} @ ${part.screen.sourceRegion.x},${part.screen.sourceRegion.y}, texto da tela ≈ ${part.screen.renderedTextPx.toFixed(1)} px`);
      continue;
    }
    if (element.role === "product") {
      const productPhoto = element.source ? input.products?.[element.source] : undefined;
      if (!productPhoto) throw new Error(`QUALITY_LAYOUT: foto de produto ${element.sourceKey ?? element.source} indisponível para ${element.id}`);
      const part = await productLayers(element, productPhoto, executed);
      layers.push(...part.layers);
      products.push(part.evidence);
      protectedRects.push({ kind: "product", ...clipToCanvas(part.evidence.rect), element: element.id });
      executed.push(`${element.id}: produto ${element.sourceKey} (${part.evidence.treatment}) em ${part.evidence.rect.w}×${part.evidence.rect.h} @ ${part.evidence.rect.x},${part.evidence.rect.y}`);
    }
  }
  for (const subject of photo?.subjects ?? []) protectedRects.push({ kind: subject.kind, ...subject.rect });
  return { base: await compose(base, layers), screens, products, ...(photo ? { photo } : {}), protectedRects, executed };
}
