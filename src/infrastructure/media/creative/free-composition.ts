import sharp from "sharp";
import { sha256Prefix, type Rect } from "./image-analysis.js";
import { brandBackdrop, browserWindow, compose, screenLayer, silhouetteShadow, CANVAS, type BrandTones, type CaptureInput, type Placed, type ProductPhotoInput, type ProtectedArea } from "./compositions.js";
import { cutoutProduct } from "./product-cutout.js";
import type { Quad } from "./perspective-warp.js";
import { fitInterfaceRegion, interfaceViewport, type Box, type LayoutElement, type LayoutSpec } from "../../../application/creative-engine/layout-spec.js";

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

export type FreeTones = BrandTones & { darkSurface: string; lightSurface: string; primary: string };
export type FreeCaptureInput = CaptureInput & { width?: number; height?: number };

export type FreeScreenEvidence = {
  element: string; composited: true; captureId: string; captureSha256: string; feature?: string; frame: LayoutElement["frame"];
  legibilityScale: number; renderedTextPx: number; screenRect: Rect; sourceRegion: Rect; emptyAreaRatio?: number; emptyAreaCount?: number; emptyAreas?: Rect[];
  /** Ajuste do trecho à caixa: zoom, trecho pedido aparado e quanto dele ficou fora. */
  fit: { zoom: number; trimmed: boolean; lostShare: number };
};
export type FreeProductEvidence = {
  element: string; composited: true; sourceId: string; sourceSha256: string; productCode?: string; variantLabel?: string; rect: Rect; coverage: number; touchesEdge: boolean;
  treatment: "cutout" | "framed" | "none"; cutout: { used: boolean; ok: boolean; reasons: string[] };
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
  const fill = colorOf(element.color, tones, tone);
  const opacity = element.opacity.toFixed(2);
  const body = element.shape === "circle" ? `<ellipse cx="${rect.x + rect.w / 2}" cy="${rect.y + rect.h / 2}" rx="${rect.w / 2}" ry="${rect.h / 2}" fill="${fill}" fill-opacity="${opacity}"/>`
    : element.shape === "line" ? (() => { const t = Math.max(2, Math.min(8, Math.min(rect.w, rect.h))); return rect.w >= rect.h ? `<rect x="${rect.x}" y="${rect.y + rect.h / 2 - t / 2}" width="${rect.w}" height="${t}" rx="${t / 2}" fill="${fill}" fill-opacity="${opacity}"/>` : `<rect x="${rect.x + rect.w / 2 - t / 2}" y="${rect.y}" width="${t}" height="${rect.h}" rx="${t / 2}" fill="${fill}" fill-opacity="${opacity}"/>`; })()
      : `<rect x="${rect.x}" y="${rect.y}" width="${rect.w}" height="${rect.h}" rx="${element.shape === "rounded" ? Math.min(28, rect.w / 4, rect.h / 4) : 0}" fill="${fill}" fill-opacity="${opacity}"/>`;
  return { input: await sharp(svg(body)).png().toBuffer(), left: 0, top: 0 };
}

async function interfaceLayers(element: LayoutElement, capture: FreeCaptureInput, tones: FreeTones) {
  const meta = await sharp(capture.data).metadata();
  const size = { width: capture.width ?? meta.width ?? 1, height: capture.height ?? meta.height ?? 1, devicePixelRatio: capture.devicePixelRatio };
  const viewport = interfaceViewport(element.rect, element.frame);
  const fit = fitInterfaceRegion(element.region, size, viewport);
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
  } else {
    // "card": recorte com cantos e sombra; "none": o trecho reto, sem moldura.
    const part = await screenLayer(capture, quadOf(viewport), region);
    if (element.frame === "card") {
      const v = viewport;
      layers.push({ input: await sharp(svg(`<rect x="${v.x + 4}" y="${v.y + 22}" width="${v.w}" height="${v.h}" rx="22" fill="#000" fill-opacity="${tones.light ? 0.24 : 0.55}"/>`)).blur(32).png().toBuffer(), left: 0, top: 0 });
      layers.push({ input: await sharp(part.input).composite([{ input: svg(`<rect x="${v.x}" y="${v.y}" width="${v.w}" height="${v.h}" rx="22" fill="#fff"/>`), blend: "dest-in" }]).png().toBuffer(), left: 0, top: 0 });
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

async function productLayers(element: LayoutElement, photo: ProductPhotoInput, executed: string[]) {
  const r = element.rect;
  const layers: Placed[] = [];
  let treatment = element.treatment;
  let cutoutInfo = { used: false, ok: true, reasons: [] as string[] };
  let placed: Rect = r;
  let pixelShare = 1;
  if (treatment === "cutout") {
    const cutout = await cutoutProduct(photo.data).catch(() => undefined);
    if (cutout && cutout.quality.ok && cutout.confidence >= 0.5) {
      const b = cutout.bbox;
      const scale = Math.min(r.w / b.w, r.h / b.h);
      const piece = await sharp(cutout.png).extract({ left: b.x, top: b.y, width: b.w, height: b.h }).resize(Math.max(1, Math.round(b.w * scale)), Math.max(1, Math.round(b.h * scale))).png().toBuffer();
      const pm = await sharp(piece).metadata();
      const left = Math.round(r.x + (r.w - (pm.width ?? 0)) / 2);
      const top = Math.round(r.y + r.h - (pm.height ?? 0));
      layers.push({ input: await silhouetteShadow(piece, 0.4, 20), left: left + 12, top: top + 16 }, { input: piece, left, top });
      placed = { x: left, y: top, w: pm.width ?? 0, h: pm.height ?? 0 };
      pixelShare = cutout.coverage / Math.max(0.01, (b.w * b.h) / (cutout.width * cutout.height));
      cutoutInfo = { used: true, ok: true, reasons: [] };
    } else {
      // Recorte sem qualidade: a foto ORIGINAL emoldurada na mesma caixa (registrado — nunca um recorte com artefato).
      executed.push(`${element.id}: recorte do produto sem qualidade (${cutout?.quality.reasons.join("; ") || "falhou"}) → foto original emoldurada na mesma caixa`);
      treatment = "framed";
    }
  }
  if (treatment === "framed") {
    const framed = await sharp(photo.data).rotate().resize(r.w, r.h, { fit: "cover", position: "attention" }).composite([{ input: svg(`<rect width="${r.w}" height="${r.h}" rx="20" fill="#fff"/>`, r.w, r.h), blend: "dest-in" }]).png().toBuffer();
    layers.push({ input: await sharp(svg(`<rect x="${r.x + 6}" y="${r.y + 20}" width="${r.w}" height="${r.h}" rx="20" fill="#000" fill-opacity="0.35"/>`)).blur(28).png().toBuffer(), left: 0, top: 0 }, { input: framed, left: r.x, top: r.y });
  } else if (treatment === "none") {
    const whole = await sharp(photo.data).rotate().resize(r.w, r.h, { fit: "inside" }).png().toBuffer();
    const m = await sharp(whole).metadata();
    placed = { x: Math.round(r.x + (r.w - (m.width ?? 0)) / 2), y: Math.round(r.y + (r.h - (m.height ?? 0)) / 2), w: m.width ?? 0, h: m.height ?? 0 };
    layers.push({ input: whole, left: placed.x, top: placed.y });
  }
  const evidence: FreeProductEvidence = {
    element: element.id, composited: true, sourceId: photo.id, sourceSha256: sha256Prefix(photo.data), ...(photo.productCode ? { productCode: photo.productCode } : {}), ...(photo.variantLabel ? { variantLabel: photo.variantLabel } : {}),
    rect: placed, coverage: (placed.w * placed.h * Math.min(1, pixelShare)) / (W * H), touchesEdge: placed.x < 0 || placed.y < 0 || placed.x + placed.w > W, treatment, cutout: cutoutInfo,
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
      protectedRects.push({ kind: "key_object", ...part.screen.screenRect, element: element.id });
      executed.push(`${element.id}: tela ${element.sourceKey} (${element.frame}) em ${element.rect.w}×${element.rect.h} @ ${element.rect.x},${element.rect.y} — trecho ${part.screen.sourceRegion.w}×${part.screen.sourceRegion.h} @ ${part.screen.sourceRegion.x},${part.screen.sourceRegion.y}, texto da tela ≈ ${part.screen.renderedTextPx.toFixed(1)} px`);
      continue;
    }
    if (element.role === "product") {
      const productPhoto = element.source ? input.products?.[element.source] : undefined;
      if (!productPhoto) throw new Error(`QUALITY_LAYOUT: foto de produto ${element.sourceKey ?? element.source} indisponível para ${element.id}`);
      const part = await productLayers(element, productPhoto, executed);
      layers.push(...part.layers);
      products.push(part.evidence);
      protectedRects.push({ kind: "product", ...part.evidence.rect, element: element.id });
      executed.push(`${element.id}: produto ${element.sourceKey} (${part.evidence.treatment}) em ${part.evidence.rect.w}×${part.evidence.rect.h} @ ${part.evidence.rect.x},${part.evidence.rect.y}`);
    }
  }
  for (const subject of photo?.subjects ?? []) protectedRects.push({ kind: subject.kind, ...subject.rect });
  return { base: await compose(base, layers), screens, products, ...(photo ? { photo } : {}), protectedRects, executed };
}
