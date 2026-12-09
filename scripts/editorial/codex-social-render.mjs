// Renderizador da automação editorial. Roda no container da API: o agendador injeta `const request = {...}`
// antes deste código e lê a última linha (JSON). Também é importável (testes) — nada roda sem `request`.
//
// Recebe a base visual (sem texto) e compõe texto + logo oficial, decidindo pelo CONTEÚDO da imagem:
// - layout do texto (topo/esquerda/base) que não cobre rosto nem produto (áreas informadas pelo gerador)
//   e cai na região mais limpa da foto;
// - véu atrás do texto dimensionado pelo bloco e pelo contraste realmente necessário — nunca sobre rostos;
// - logo oficial sem caixa: versão compatível com o fundo, transparência preservada (fundo sólido de
//   arquivo sem alpha é removido), tamanho proporcional, margem fixa, contraste medido; sombra/halo suave
//   só quando o contraste não basta. Placa apenas se a marca pedir explicitamente.
// Devolve a arte e um relatório de qualidade; recusa (erro) quando o texto cobriria um rosto.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import satori from "satori";
import sharp from "sharp";

// Núcleo do motor criativo (compilado em dist/): composição com os arquivos originais e Quality Gate
// de fidelidade. Carregado sob demanda pelo diretório de trabalho (o container roda em /app).
const dist = (path) => import(pathToFileURL(join(process.cwd(), "dist", path)).href);

export const WIDTH = 1080;
export const HEIGHT = 1350;
const MARGIN = 64;
const TEXT_X = 84;
const LOGO_AREA_RATIO = 0.0115;
const MIN_TEXT_CONTRAST = 4.5;
const MIN_LOGO_CONTRAST = 3;
const LAYOUTS = ["top", "left", "bottom"];
const PLACEMENTS = ["top_left", "top_center", "top_right", "bottom_left", "bottom_center", "bottom_right"];
const PROTECTED_WEIGHT = { face: 100, product: 30, person: 8, key_object: 12 };

const linear = (value) => { const c = value / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
export const relativeLuminance = (r, g, b) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
const hexRgb = (hex) => [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));
export const hexLuminance = (hex) => relativeLuminance(...hexRgb(hex));
export const contrastRatio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function intersection(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}
const grow = (rect, pad) => ({ x: rect.x - pad, y: rect.y - pad, w: rect.w + 2 * pad, h: rect.h + 2 * pad });

/** Áreas protegidas (em % da imagem gerada) → retângulos no canvas, considerando o recorte "cover". */
const validArea = (area) => PROTECTED_WEIGHT[area?.kind] && [area?.x, area?.y, area?.width, area?.height].every(Number.isFinite) && area.width > 0 && area.height > 0;

/**
 * RECORTE 4:5 PLANEJADO (10/12/2026, CMKV-030: recorte central às cegas cortou título e chamada). Base fora de 4:5: o
 * deslocamento mantém as áreas protegidas (rosto, produto, pessoa, objeto-chave) dentro — o centro quando tudo cabe; senão
 * a posição que preserva mais peso. Sem área declarada: `guided` = false (o render usa o ponto de atenção da imagem).
 */
export function protectedCrop(areas, baseWidth, baseHeight) {
  const scale = Math.max(WIDTH / baseWidth, HEIGHT / baseHeight);
  const sw = baseWidth * scale, sh = baseHeight * scale;
  const axisY = sh - HEIGHT >= sw - WIDTH;
  const excess = Math.max(0, axisY ? sh - HEIGHT : sw - WIDTH), span = axisY ? HEIGHT : WIDTH;
  const spans = (areas ?? []).filter(validArea).map((area) => axisY
    ? { start: area.y / 100 * sh, end: (area.y + area.height) / 100 * sh, weight: PROTECTED_WEIGHT[area.kind] }
    : { start: area.x / 100 * sw, end: (area.x + area.width) / 100 * sw, weight: PROTECTED_WEIGHT[area.kind] });
  let offset = excess / 2;
  if (spans.length && excess > 0) {
    const lo = Math.max(0, Math.max(...spans.map((item) => item.end)) - span), hi = Math.min(excess, Math.min(...spans.map((item) => item.start)));
    if (lo <= hi) offset = Math.min(hi, Math.max(lo, excess / 2));
    else {
      const inside = (at, item) => item.start >= at - 0.5 && item.end <= at + span + 0.5;
      const candidates = [0, excess, excess / 2, ...spans.flatMap((item) => [item.start, item.end - span])].map((value) => Math.min(excess, Math.max(0, value)));
      let best = -1;
      for (const at of candidates) {
        const score = spans.reduce((sum, item) => sum + (inside(at, item) ? item.weight : 0), 0);
        if (score > best || (score === best && Math.abs(at - excess / 2) < Math.abs(offset - excess / 2))) { best = score; offset = at; }
      }
    }
  }
  return { scale, sw, sh, ox: axisY ? (sw - WIDTH) / 2 : offset, oy: axisY ? offset : (sh - HEIGHT) / 2, guided: spans.length > 0 };
}

export function mapProtectedAreas(areas, baseWidth, baseHeight) {
  const { sw, sh, ox, oy } = protectedCrop(areas, baseWidth, baseHeight);
  return (areas ?? []).filter(validArea)
    .map((area) => {
      const x = clamp(area.x / 100 * sw - ox, 0, WIDTH);
      const y = clamp(area.y / 100 * sh - oy, 0, HEIGHT);
      return { kind: area.kind, x, y, w: clamp(area.width / 100 * sw, 0, WIDTH - x), h: clamp(area.height / 100 * sh, 0, HEIGHT - y) };
    }).filter((rect) => rect.w > 4 && rect.h > 4);
}

/** Luminância (média, p10, p90) e "detalhe" (variação entre vizinhos) de uma região do canvas. */
export function regionStats(raw, channels, rect) {
  const x0 = clamp(Math.round(rect.x), 0, WIDTH - 1);
  const y0 = clamp(Math.round(rect.y), 0, HEIGHT - 1);
  const x1 = clamp(Math.round(rect.x + rect.w), x0 + 1, WIDTH);
  const y1 = clamp(Math.round(rect.y + rect.h), y0 + 1, HEIGHT);
  const values = [];
  let detail = 0;
  let pairs = 0;
  for (let y = y0; y < y1; y += 3) {
    let previous;
    for (let x = x0; x < x1; x += 3) {
      const index = (y * WIDTH + x) * channels;
      const value = relativeLuminance(raw[index], raw[index + 1], raw[index + 2]);
      values.push(value);
      if (previous !== undefined) { detail += Math.abs(value - previous); pairs += 1; }
      previous = value;
    }
  }
  values.sort((a, b) => a - b);
  const at = (q) => values[Math.min(values.length - 1, Math.floor(q * values.length))];
  return { mean: values.reduce((sum, value) => sum + value, 0) / values.length, p10: at(0.1), p90: at(0.9), detail: pairs ? detail / pairs : 0 };
}

// ---------------------------------------------------------------- logo

/** Prepara a logo: fundo sólido de arquivo sem transparência é removido (a partir da borda), recorta o vazio. */
export async function prepareLogo(logo) {
  const { data, info } = await sharp(Buffer.from(logo.data, "base64")).rotate().ensureAlpha()
    .resize({ width: 900, height: 900, fit: "inside", withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const border = [];
  for (let x = 0; x < width; x += 1) border.push(x, (height - 1) * width + x);
  for (let y = 1; y < height - 1; y += 1) border.push(y * width, y * width + width - 1);
  const opaque = border.filter((pixel) => data[pixel * 4 + 3] > 200);
  let knockedOut = false;
  if (opaque.length > border.length * 0.6) {
    const median = [0, 1, 2].map((channel) => opaque.map((pixel) => data[pixel * 4 + channel]).sort((a, b) => a - b)[Math.floor(opaque.length / 2)]);
    const distance = (pixel) => Math.hypot(data[pixel * 4] - median[0], data[pixel * 4 + 1] - median[1], data[pixel * 4 + 2] - median[2]);
    if (opaque.filter((pixel) => distance(pixel) < 40).length > opaque.length * 0.85) {
      // Remove só o fundo conectado à borda (não fura a logo); borda suave de 1px pela distância de cor.
      const visited = new Uint8Array(width * height);
      const stack = opaque.filter((pixel) => distance(pixel) < 48);
      stack.forEach((pixel) => { visited[pixel] = 1; });
      while (stack.length) {
        const pixel = stack.pop();
        data[pixel * 4 + 3] = Math.round(clamp((distance(pixel) - 30) / 18, 0, 1) * data[pixel * 4 + 3]);
        const x = pixel % width;
        for (const next of [x > 0 ? pixel - 1 : -1, x < width - 1 ? pixel + 1 : -1, pixel - width, pixel + width]) {
          if (next >= 0 && next < width * height && !visited[next] && distance(next) < 48) { visited[next] = 1; stack.push(next); }
        }
      }
      knockedOut = true;
    }
  }
  const trimmed = await sharp(data, { raw: { width, height, channels: 4 } }).trim({ background: "#00000000", threshold: 10 }).png().toBuffer({ resolveWithObject: true });
  const pixels = await sharp(trimmed.data).ensureAlpha().raw().toBuffer();
  let weight = 0;
  let luminance = 0;
  const samples = [];
  for (let index = 0; index < pixels.length; index += 4) {
    const alpha = pixels[index + 3] / 255;
    if (alpha < 0.5) continue;
    const value = relativeLuminance(pixels[index], pixels[index + 1], pixels[index + 2]);
    weight += alpha;
    luminance += alpha * value;
    samples.push(value);
  }
  samples.sort((a, b) => a - b);
  const quantile = (q) => samples.length ? samples[Math.min(samples.length - 1, Math.floor(q * samples.length))] : 0.5;
  return {
    png: trimmed.data, width: trimmed.info.width, height: trimmed.info.height, aspect: trimmed.info.width / trimmed.info.height,
    // Tons claro e escuro da própria logo: logo bicolor (contorno vivo + miolo escuro) é legível pelo tom que contrasta.
    luminance: weight ? luminance / weight : 0.5, tones: [quantile(0.15), quantile(0.85)],
    fullMarkTones: [quantile(0.05), quantile(0.5), quantile(0.95)],
    knockedOut, variant: logo.variant ?? "PRIMARY", backgrounds: logo.backgrounds ?? [],
  };
}

/** Legibilidade da logo sobre um fundo: o melhor contraste entre os tons dominantes dela e o fundo. */
export function logoLegibility(logo, backgroundLuminance) {
  return Math.max(...(logo.tones ?? [logo.luminance]).map((tone) => contrastRatio(tone, backgroundLuminance)));
}

/** Rótulo do cadastro incoerente com o arquivo (ex.: "para fundo escuro" mas a arte é escura). */
export function mislabeled(logo) {
  const onlyDark = logo.backgrounds.includes("DARK") && !logo.backgrounds.includes("LIGHT");
  const onlyLight = logo.backgrounds.includes("LIGHT") && !logo.backgrounds.includes("DARK");
  // 07/12/2026: pelo TOM (não pela média). Versão para fundo escuro cujo tom mais claro ainda é escuro não aparece no
  // escuro; para fundo claro, cujo tom mais escuro ainda é claro, não aparece no claro. A média escondia logos bicolores.
  const tones = logo.tones?.length ? logo.tones : [logo.luminance];
  return (onlyDark && Math.max(...tones) < 0.3) || (onlyLight && Math.min(...tones) > 0.6);
}

export function logoBox(aspect, scale = 1) {
  const area = LOGO_AREA_RATIO * WIDTH * HEIGHT * scale * scale;
  const w = Math.sqrt(area * aspect);
  const h = Math.sqrt(area / aspect);
  const k = Math.min(1, (250 * scale) / w, (140 * scale) / h);
  return { w: Math.round(w * k), h: Math.round(h * k) };
}

export function logoRect(placement, box) {
  const x = placement.endsWith("left") ? MARGIN : placement.endsWith("right") ? WIDTH - MARGIN - box.w : Math.round((WIDTH - box.w) / 2);
  const y = placement.startsWith("top") ? MARGIN : HEIGHT - MARGIN - box.h;
  return { x, y, w: box.w, h: box.h };
}

/** Posição pedida pela marca: configuração explícita do workspace, senão o que as notas da identidade dizem. */
export function brandLogoPlacement(profile, config) {
  if (PLACEMENTS.includes(config?.placement)) return config.placement;
  const notes = String(profile?.identity?.notes ?? "");
  const sentence = notes.split(/[.\n;]/).find((part) => /\blogo/i.test(part) && /(topo|superior|inferior|rodap[ée]|parte de baixo)/i.test(part));
  if (!sentence) return undefined;
  const vertical = /(inferior|rodap[ée]|parte de baixo)/i.test(sentence) ? "bottom" : "top";
  const horizontal = /centraliz|centro|central/i.test(sentence) ? "center" : /direit/i.test(sentence) ? "right" : /esquerd/i.test(sentence) ? "left" : undefined;
  return horizontal ? `${vertical}_${horizontal}` : undefined;
}

// ---------------------------------------------------------------- texto

function linesAt(text, columns) {
  return String(text ?? "").trim().split(/\r?\n/).filter((line) => line.trim()).flatMap((paragraph) => {
    const lines = [];
    for (const word of paragraph.trim().split(/\s+/)) {
      if (!lines.length || `${lines.at(-1)} ${word}`.length > columns) lines.push(word);
      else lines[lines.length - 1] += ` ${word}`;
    }
    return lines;
  });
}

// `factor`: largura média da letra na fonte do bloco (fração do corpo) — medida na fonte escolhida (typography.ts).
function measure(text, size, lineMultiplier, fieldWidth, factor) {
  const lines = linesAt(text, Math.floor(fieldWidth / (size * (factor ? factor * 1.06 : 0.59))));
  if (lines.some((line) => line.length * size * (factor ?? 0.56) > fieldWidth)) return { lines, height: Infinity, size };
  const line = Math.ceil(size * lineMultiplier);
  return { lines, size, line, height: lines.length * line };
}

/** Bloco de texto para um layout, respeitando a faixa ocupada pela logo (topReserve/bottomReserve = limites em y). */
export function planText({ layout, headline, body, cta, logoTopEdge, logoBottomEdge, fashionCampaign = false, titleFace }) {
  const fieldWidth = layout === "left" ? 435 : WIDTH - 2 * TEXT_X;
  const start = layout === "left" ? Math.max(165, (logoTopEdge ?? 0) + 48) : Math.max(95, (logoTopEdge ?? 0) + 48);
  const floor = (logoBottomEdge ?? HEIGHT - 31) - 48;
  // Fonte escolhida pelo Diretor: o título cresce até o corpo que ela aguenta (condensada mais, expandida menos).
  const largest = titleFace ? (layout === "left" ? Math.round(titleFace.maxSize * 0.72) : titleFace.maxSize) : fashionCampaign ? (layout === "left" ? 88 : 120) : (layout === "left" ? 61 : 74);
  for (let size = largest; size >= 35; size -= 2) {
    const title = measure(headline, size, titleFace ? 1.0 : fashionCampaign ? 0.98 : 1.08, fieldWidth, titleFace?.factor);
    const detail = measure(body, fashionCampaign ? 34 : Math.max(26, Math.round(size * 0.48)), 1.19, fieldWidth);
    const action = measure(cta, 29, 1.18, fieldWidth);
    const height = 66 + title.height + detail.height + action.height;
    if (!Number.isFinite(height)) continue;
    const y = layout === "bottom" ? floor - height : start;
    const limit = layout === "top" ? 600 : layout === "left" ? floor : HEIGHT;
    if (layout === "bottom" ? y >= 740 : y + height <= limit) return { layout, fieldWidth, title, detail, action, rect: { x: TEXT_X, y, w: fieldWidth, h: height } };
  }
  return undefined;
}

function protectedPenalty(zone, areas) {
  return areas.reduce((total, area) => total + (intersection(zone, area) / (area.w * area.h)) * PROTECTED_WEIGHT[area.kind], 0);
}

/** Escolhe layout do texto + posição da logo pelo conteúdo: protege rostos/produto e prefere regiões limpas. */
export function chooseComposition({ raw, channels, protectedRects, requestedLayout, requestedPlacement, fixedPlacement, logoAspect, logoScale, headline, body, cta, fashionCampaign, titleFace }) {
  const layouts = [...new Set([LAYOUTS.includes(requestedLayout) ? requestedLayout : "top", ...LAYOUTS])];
  const placements = fixedPlacement ? [fixedPlacement] : [...new Set([requestedPlacement, "bottom_right", "bottom_left", "top_left", "top_right", "top_center", "bottom_center"].filter((item) => PLACEMENTS.includes(item)))];
  const box = logoBox(logoAspect, logoScale);
  let best;
  for (const layout of layouts) {
    for (const [order, placement] of placements.entries()) {
      const logo = logoRect(placement, box);
      const top = placement.startsWith("top");
      const text = planText({ layout, headline, body, cta, fashionCampaign, titleFace, logoTopEdge: top ? logo.y + logo.h : undefined, logoBottomEdge: top ? undefined : logo.y });
      if (!text) continue;
      const zone = grow(text.rect, 24);
      if (intersection(grow(logo, 16), zone) > 0) continue;
      const stats = regionStats(raw, channels, text.rect);
      const logoStats = regionStats(raw, channels, logo);
      const score = protectedPenalty(zone, protectedRects) + protectedPenalty(grow(logo, 12), protectedRects) * 1.5
        + stats.detail * 60 + logoStats.detail * 25 + (layout === layouts[0] ? 0 : 0.4) + order * 0.15;
      if (!best || score < best.score) best = { score, layout, placement, text, logo };
    }
  }
  if (!best) throw new Error("QUALITY_TEXT_OVERFLOW: o texto da pauta excede a área segura e precisa de revisão editorial");
  return best;
}

// ---------------------------------------------------------------- véu e camadas

/** Opacidade mínima do véu para o texto atingir contraste 4.5:1 sobre o pior ponto da região. */
export function requiredVeilAlpha(stats, textLuminance, surfaceLuminance) {
  const worst = textLuminance > surfaceLuminance ? stats.p90 : stats.p10;
  const floor = clamp(0.22 + stats.detail * 9, 0.22, 0.8);
  for (let alpha = 0; alpha <= 0.92; alpha += 0.02) {
    if (contrastRatio(textLuminance, worst * (1 - alpha) + surfaceLuminance * alpha) >= MIN_TEXT_CONTRAST + 0.3) return Math.max(alpha, floor);
  }
  return 0.92;
}

async function veilLayer(textRect, layout, alpha, surfaceRgb, protectedRects) {
  const mask = new Uint8Array(WIDTH * HEIGHT);
  let x0 = textRect.x - 70;
  let y0 = textRect.y - 70;
  let x1 = textRect.x + textRect.w + 70;
  let y1 = textRect.y + textRect.h + 90;
  if (x0 < MARGIN * 1.6) x0 = -80;
  if (y0 < MARGIN * 1.6 || layout === "top") y0 = -80;
  if (x1 > WIDTH - MARGIN * 1.6) x1 = WIDTH + 80;
  if (y1 > HEIGHT - MARGIN * 1.6 || layout === "bottom") y1 = HEIGHT + 80;
  if (layout === "left") { y0 = -80; y1 = HEIGHT + 80; }
  const value = Math.round(alpha * 255);
  for (let y = Math.max(0, y0); y < Math.min(HEIGHT, y1); y += 1) mask.fill(value, y * WIDTH + Math.max(0, x0), y * WIDTH + Math.min(WIDTH, x1));
  const soft = await sharp(Buffer.from(mask), { raw: { width: WIDTH, height: HEIGHT, channels: 1 } }).blur(46).extractChannel(0).raw().toBuffer();
  // Rostos nunca recebem véu; produto recebe no máximo 40% do véu.
  if (protectedRects.length) {
    const guard = new Uint8Array(WIDTH * HEIGHT);
    for (const area of protectedRects.filter((item) => item.kind === "face" || item.kind === "product")) {
      const strength = area.kind === "face" ? 255 : 150;
      const pad = area.kind === "face" ? 28 : 0;
      for (let y = Math.max(0, Math.floor(area.y - pad)); y < Math.min(HEIGHT, Math.ceil(area.y + area.h + pad)); y += 1) {
        for (let x = Math.max(0, Math.floor(area.x - pad)); x < Math.min(WIDTH, Math.ceil(area.x + area.w + pad)); x += 1) guard[y * WIDTH + x] = Math.max(guard[y * WIDTH + x], strength);
      }
    }
    const guardSoft = await sharp(Buffer.from(guard), { raw: { width: WIDTH, height: HEIGHT, channels: 1 } }).blur(14).extractChannel(0).raw().toBuffer();
    for (let index = 0; index < soft.length; index += 1) soft[index] = Math.round(soft[index] * (1 - guardSoft[index] / 255));
  }
  const rgba = Buffer.alloc(WIDTH * HEIGHT * 4);
  for (let index = 0; index < WIDTH * HEIGHT; index += 1) {
    rgba[index * 4] = surfaceRgb[0]; rgba[index * 4 + 1] = surfaceRgb[1]; rgba[index * 4 + 2] = surfaceRgb[2]; rgba[index * 4 + 3] = soft[index];
  }
  return sharp(rgba, { raw: { width: WIDTH, height: HEIGHT, channels: 4 } }).png().toBuffer();
}

/** Sombra/halo suave com a silhueta da própria logo (sem caixa). */
async function logoGlow(logoPng, rect, rgb, mode) {
  const pad = mode === "halo" ? 70 : 34;
  const w = rect.w + 2 * pad;
  const h = rect.h + 2 * pad;
  const silhouette = await sharp(logoPng).resize(rect.w, rect.h, { fit: "contain", background: "#00000000" }).ensureAlpha().raw().toBuffer();
  const canvas = Buffer.alloc(w * h * 4);
  const strength = mode === "halo" ? 1 : 0.85;
  for (let y = 0; y < rect.h; y += 1) {
    for (let x = 0; x < rect.w; x += 1) {
      const alpha = silhouette[(y * rect.w + x) * 4 + 3];
      if (!alpha) continue;
      const target = ((y + pad) * w + (x + pad)) * 4;
      canvas[target] = rgb[0]; canvas[target + 1] = rgb[1]; canvas[target + 2] = rgb[2]; canvas[target + 3] = Math.round(alpha * strength);
    }
  }
  let layer = sharp(canvas, { raw: { width: w, height: h, channels: 4 } });
  if (mode === "halo") {
    const ellipse = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><ellipse cx="${w / 2}" cy="${h / 2}" rx="${rect.w / 2 + 30}" ry="${rect.h / 2 + 26}" fill="rgb(${rgb.join(",")})" fill-opacity="0.72"/></svg>`);
    const merged = await sharp(canvas, { raw: { width: w, height: h, channels: 4 } }).composite([{ input: ellipse, blend: "dest-over" }]).raw().toBuffer();
    layer = sharp(merged, { raw: { width: w, height: h, channels: 4 } });
  }
  return { input: await layer.blur(mode === "halo" ? 26 : 9).png().toBuffer(), left: rect.x - pad, top: rect.y - pad, strength: mode === "halo" ? 0.72 : 0.5 };
}

// ---------------------------------------------------------------- composição

async function catalogBase(photos, surface) {
  const gap = 22;
  const panelWidth = Math.floor((WIDTH - 2 * TEXT_X - gap * (photos.length - 1)) / photos.length);
  const panelHeight = 590;
  const top = 585;
  const start = Math.floor((WIDTH - photos.length * panelWidth - (photos.length - 1) * gap) / 2);
  const layers = await Promise.all(photos.map(async ({ data, color }, index) => {
    const column = start + index * (panelWidth + gap);
    const { data: input, info: { width, height } } = await sharp(Buffer.from(data, "base64"))
      .resize(panelWidth, panelHeight, { fit: "inside" }).png().toBuffer({ resolveWithObject: true });
    return { input, left: column + Math.floor((panelWidth - width) / 2), top: top + Math.floor((panelHeight - height) / 2),
      width, height, column, color };
  }));
  const input = await sharp({ create: { width: WIDTH, height: HEIGHT, channels: 3, background: surface } })
    .composite(layers.map(({ input, left, top }) => ({ input, left, top }))).png().toBuffer();
  const areas = layers.map(({ left, top, width, height }) => ({
    kind: "product", x: left / WIDTH * 100, y: top / HEIGHT * 100,
    width: width / WIDTH * 100, height: height / HEIGHT * 100,
  }));
  const labelTop = Math.max(...layers.map(layer => layer.top + layer.height)) + 22;
  return { input, areas, labels: layers.map(({ column, color }) => ({ left: column, width: panelWidth, top: labelTop, color })) };
}

/**
 * NEGATIVO da logo oficial (06/12/2026): só a parte NEUTRA (preto/cinza do nome) troca para a tinta clara no fundo
 * escuro (ou escura no fundo claro); a cor da marca (símbolo roxo etc.) fica intacta. É a versão "para fundo escuro"
 * que muitas marcas usam e que faltava no cadastro — antes a logo inteira virava branca e perdia a cor da marca.
 * Devolve null se a logo não tem parte neutra a trocar.
 */
export async function negativeLogo(png, tone, ink) {
  const { data: px, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const target = hexRgb(ink);
  const chroma = [];
  let opaque = 0, swapped = 0;
  for (let index = 0; index < px.length; index += 4) {
    if (px[index + 3] < 40) continue;
    opaque += 1;
    const [r, g, b] = [px[index], px[index + 1], px[index + 2]];
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const neutral = max - min < 40 || (max > 0 && (max - min) / max < 0.2);
    const value = relativeLuminance(r, g, b);
    if (neutral && (tone === "DARK" ? value < 0.35 : value > 0.55)) {
      px[index] = target[0]; px[index + 1] = target[1]; px[index + 2] = target[2]; swapped += 1;
    } else if (!neutral) chroma.push(value);
  }
  if (!opaque || swapped < opaque * 0.05) return null;
  chroma.sort((a, b) => a - b);
  return {
    png: await sharp(px, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer(),
    chromaTone: chroma.length >= opaque * 0.03 ? chroma[Math.floor(chroma.length / 2)] : null,
    swappedShare: swapped / opaque,
  };
}

/**
 * LOGO OFICIAL numa caixa (layout do molde ou da composição livre): a versão cadastrada compatível com o fundo REAL da
 * caixa, sem placa; versão monocromática da oficial quando o contraste não basta; halo/sombra/placa só se a marca pedir.
 */
export async function placeLogo({ raw, box, align, logos, logoConfig, darkest, lightest }) {
  // Logo: versão compatível com o fundo real daquele canto; tratamento só se o contraste pedir.
  const background = regionStats(raw.data, raw.info.channels, box);
  const tone = background.mean < 0.2 ? "DARK" : "LIGHT";
  const fullMark = logoConfig?.preserveWordmarkContrast === true;
  const minimumLogoContrast = fullMark ? 4.5 : MIN_LOGO_CONTRAST;
  const backgroundTones = [background.p10, background.mean, background.p90];
  const inkContrast = (ink) => Math.min(...backgroundTones.map((value) => contrastRatio(ink, value)));
  const readableContrast = (logo) => fullMark
    ? Math.min(...logo.fullMarkTones.map(inkContrast))
    : logoLegibility(logo, background.mean);
  // O rótulo do cadastro é conferido com a cor real do arquivo: versão "para fundo escuro" que é escura
  // (ou vice-versa) não conta como compatível e vira aviso no relatório.
  const assetWarnings = logos.filter((logo) => mislabeled(logo)).map((logo) => `versão ${logo.variant} da logo está cadastrada para fundo ${logo.backgrounds.includes("DARK") ? "escuro, mas é escura" : "claro, mas é clara"}`);
  // Assinatura completa antes do símbolo sozinho (06/12/2026): com a versão SYMBOL cadastrada corretamente (Vorix: o
  // "Fivecon"), ela continua disponível, mas só ganha quando não há assinatura completa — o nome da marca não some.
  const rank = (entry) => Number(fullMark && entry.contrast >= minimumLogoContrast) * 10
    + Number(entry.logo.variant !== "SYMBOL") * 4
    + Number(entry.compatible) * 2 + Math.min(entry.contrast, minimumLogoContrast + 1.5);
  const ranked = logos.map((logo) => ({ logo, contrast: readableContrast(logo), compatible: !mislabeled(logo) && (logo.backgrounds.length === 0 || logo.backgrounds.includes(tone)) }))
    .sort((a, b) => rank(b) - rank(a));
  let chosen = ranked[0];
  const requestedTreatment = ["none", "shadow", "halo", "plate"].includes(logoConfig?.treatment) ? logoConfig.treatment : "auto";
  // Sem contraste suficiente: versão monocromática da logo oficial (branca no escuro, preta no claro), nítida —
  // o halo/sombra desfocado parecia um borrão (retorno do usuário, 25/11/2026). Halo/sombra só se a marca pedir.
  let treatment = fullMark && chosen.contrast < minimumLogoContrast ? "mono" :
    requestedTreatment !== "auto" ? requestedTreatment : chosen.contrast >= minimumLogoContrast ? "none" : "mono";
  // Antes da versão monocromática: o NEGATIVO da logo (neutro invertido, cor da marca preservada), se ele for legível —
  // a parte neutra com o contraste mínimo da marca e a parte colorida com 3:1 (objeto gráfico) sobre o fundo real.
  // Nenhuma versão cadastrada serve sem tratamento: a ASSINATURA COMPLETA (PRIMARY) vem antes de variantes parciais
  // (06/12/2026: a "LIGHT" da Vorix é só o símbolo, e escuro — com contraste bruto 0,01 maior, ela era escolhida e o nome
  // da marca sumia da peça). Ordem: primária, depois as demais na ordem do ranking.
  let negative = null;
  if (treatment === "mono") {
    const order = [...ranked].sort((a, b) => Number(b.logo.variant === "PRIMARY") - Number(a.logo.variant === "PRIMARY"));
    const ink = tone === "DARK" ? "#FAFAFA" : "#111111";
    const neutralContrast = inkContrast(hexLuminance(ink));
    for (const entry of neutralContrast >= minimumLogoContrast ? order : []) {
      const candidate = await negativeLogo(entry.logo.png, tone, ink);
      const chromaContrast = candidate?.chromaTone == null ? Infinity : inkContrast(candidate.chromaTone);
      // Logo toda neutra: o negativo seria igual à versão monocromática — fica "mono".
      if (candidate?.chromaTone != null && chromaContrast >= 3) {
        negative = { ...candidate, ink, contrast: Math.min(neutralContrast, chromaContrast), wordmark: neutralContrast, symbol: chromaContrast };
        chosen = entry;
        treatment = "negative";
        break;
      }
    }
    if (!negative) chosen = order[0];
  }
  const size = { w: Math.round(Math.min(box.w, box.h * chosen.logo.aspect)), h: Math.round(Math.min(box.h, box.w / chosen.logo.aspect)) };
  const rect = { x: box.x + Math.round((box.w - size.w) / 2), y: box.y + Math.round((box.h - size.h) / 2), ...size };
  if (align === "left") rect.x = box.x;
  if (align === "right") rect.x = box.x + box.w - size.w;
  const glowRgb = hexRgb(chosen.logo.luminance > 0.4 ? darkest : lightest);
  const layers = [];
  let logoContrast = chosen.contrast;
  let logoPng = chosen.logo.png;
  let monoColor;
  if (negative) {
    logoPng = negative.png;
    monoColor = negative.ink;
    logoContrast = negative.contrast;
  } else if (treatment === "mono") {
    const inks = tone === "DARK" ? ["#DEDBE5", "#FAFAFA", "#111111", "#000000"] : ["#111111", "#000000", "#DEDBE5", "#FAFAFA"];
    const score = (color) => inkContrast(hexLuminance(color));
    monoColor = fullMark ? inks.find((color) => score(color) >= minimumLogoContrast) ?? inks.sort((a, b) => score(b) - score(a))[0]
      : background.mean < 0.35 ? "#FAFAFA" : "#111111";
    const ink = hexRgb(monoColor);
    const { data: px, info } = await sharp(chosen.logo.png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let index = 0; index < px.length; index += 4) { px[index] = ink[0]; px[index + 1] = ink[1]; px[index + 2] = ink[2]; }
    logoPng = await sharp(px, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
    logoContrast = fullMark ? score(monoColor) : contrastRatio(relativeLuminance(...ink), background.mean);
  } else if (treatment === "plate") {
    const plate = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${rect.w + 36}" height="${rect.h + 28}"><rect width="100%" height="100%" rx="14" fill="${chosen.logo.luminance > 0.4 ? darkest : lightest}"/></svg>`);
    layers.push({ input: plate, left: rect.x - 18, top: rect.y - 14 });
    logoContrast = logoLegibility(chosen.logo, hexLuminance(chosen.logo.luminance > 0.4 ? darkest : lightest));
  } else if (treatment === "shadow" || treatment === "halo") {
    const glow = await logoGlow(chosen.logo.png, rect, glowRgb, treatment);
    layers.push({ input: glow.input, left: glow.left, top: glow.top });
    const glowLum = relativeLuminance(...glowRgb);
    logoContrast = logoLegibility(chosen.logo, background.mean * (1 - glow.strength) + glowLum * glow.strength);
  }
  // Legibilidade medida por PARTE da logo (06/12/2026, prova 028d): no negativo, a ASSINATURA (nome, texto neutro) precisa do
  // contraste de texto da marca (4,5 na Vorix) e o SÍMBOLO colorido, de 3:1 (objeto gráfico, WCAG 1.4.11) — a cor institucional
  // fica intacta. Antes o gate cobrava 4,5 do símbolo roxo (≈3,3 no fundo escuro) e reprovava em falso toda arte escura da Vorix.
  const logoCheck = negative
    ? { ok: negative.wordmark >= minimumLogoContrast && negative.symbol >= 3, treatment, wordmark: negative.wordmark, symbol: negative.symbol, required: { wordmark: minimumLogoContrast, symbol: 3 }, brandColorPreserved: true }
    : { ok: logoContrast >= (fullMark ? minimumLogoContrast : 1.6), treatment, contrast: logoContrast, required: { contrast: fullMark ? minimumLogoContrast : 1.6 } };
  // Logo pouco legível não derruba a peça (a marca perderia o horário): vira aviso no relatório de qualidade.
  const legibilityWarnings = logoCheck.ok ? [] : [negative
    ? `logo pouco legível (assinatura ${negative.wordmark.toFixed(2)}:1, símbolo ${negative.symbol.toFixed(2)}:1)`
    : `logo pouco legível (contraste ${logoContrast.toFixed(2)}:1)`];
  layers.push({ input: await sharp(logoPng).resize(rect.w, rect.h, { fit: "contain", background: "#00000000" }).png().toBuffer(), left: rect.x, top: rect.y });

  return { layers, rect, chosen, treatment, monoColor, logoContrast, logoCheck, assetWarnings, legibilityWarnings, minimumLogoContrast, fullMark };
}

/** Fonte do título quando o Diretor não escolheu (nunca a Geist Regular fina). */
export const DEFAULT_TITLE_FACE = "space-grotesk";

export async function renderArt(request) {
  // ARTE PRONTA (07/12/2026): estratégia que produz a peça inteira (peça completa por IA, designer programático, híbrida)
  // não passa pelo compositor — só pelo MESMO Quality Gate (ver renderFinishedArt).
  if (request.finishedArt) return renderFinishedArt(request);
  // COMPOSIÇÃO LIVRE (08/12/2026): a especificação do Diretor manda; os moldes ficam para quem não tem uma (ver renderFreeArt).
  if (request.layoutSpec) return renderFreeArt(request);
  const { base, catalogPhotos, profile, body, layout, logoPlacement, protectedAreas, logoConfig } = request;
  const identity = profile?.identity;
  const fashionCampaign = request.presentation === "fashion_campaign";
  const cta = fashionCampaign ? undefined : request.cta;
  // TIPOGRAFIA escolhida pelo Diretor (typography.ts): fonte, caixa e palavra de destaque; sem escolha, o padrão anterior.
  const { typeFaceById } = await dist("application/creative-engine/typography.js");
  const chosenFace = request.typography ? typeFaceById(request.typography.face) : undefined;
  // Sem escolha do Diretor (refação, Diretor indisponível): o título era Geist REGULAR (peso 400) — a "fonte fina,
  // péssima" (04/12/2026). Padrão agora é uma fonte de título de verdade; moda e marca serifada mantêm as suas.
  const face = chosenFace ?? (!fashionCampaign && identity?.typography?.family !== "SERIF" ? typeFaceById(DEFAULT_TITLE_FACE) : undefined);
  const upperTitle = chosenFace ? request.typography.case === "upper" || identity?.typography?.headlineCase === "UPPERCASE" : fashionCampaign || identity?.typography?.headlineCase === "UPPERCASE";
  const headline = upperTitle ? request.headline?.toLocaleUpperCase("pt-BR") : request.headline;
  const titleFace = face ? { maxSize: face.maxSize, factor: upperTitle ? face.upper : face.lower } : undefined;
  const colors = (identity?.colors ?? []).filter((color) => /^#[\da-f]{6}$/i.test(color.hex));
  const logosInput = request.logos?.length ? request.logos : request.logo ? [{ data: request.logo, variant: "PRIMARY", backgrounds: request.logoBackgrounds ?? [] }] : [];
  if (!logosInput.length) throw new Error("QUALITY_LOGO_MISSING: workspace sem logo oficial configurada");

  const brandNotes = identity?.notes ?? "";
  const darkBackground = /fundo\s+sempre\s+(?:preto|escuro|azul[- ]marinho)/i.test(brandNotes);
  const lightBackground = /fundo\s+sempre\s+claro|nunca\s+escuro/i.test(brandNotes);
  const darkBrand = darkBackground || /preto tecnológico/i.test(brandNotes) || colors.some((color) => /preto tecnológico/i.test(color.name));
  const serif = identity?.typography?.family === "SERIF";
  const darkFashionPoster = fashionCampaign && request.composition?.archetype === "fashion_poster";
  const light = !darkBrand && !darkFashionPoster && (lightBackground || serif || logosInput.every((logo) => (logo.backgrounds ?? []).includes("LIGHT") && !(logo.backgrounds ?? []).includes("DARK")));
  const lightest = [...colors].sort((a, b) => hexLuminance(b.hex) - hexLuminance(a.hex))[0]?.hex ?? "#FFFFFF";
  const darkest = [...colors].sort((a, b) => hexLuminance(a.hex) - hexLuminance(b.hex))[0]?.hex ?? "#0B0B10";
  const surface = light
    ? colors.find((color) => /creme|off.white/i.test(color.name) && hexLuminance(color.hex) > 0.72)?.hex ?? "#F5F1EA"
    : colors.find((color) => hexLuminance(color.hex) < 0.035)?.hex ?? "#12121A";
  const foreground = light ? "#19151A" : "#FAFAFF";
  const accent = colors.find((color) => color.role === "ACCENT")?.hex ?? colors[0]?.hex ?? foreground;
  const accentText = contrastRatio(hexLuminance(accent), hexLuminance(surface)) >= MIN_TEXT_CONTRAST ? accent : foreground;

  const catalog = catalogPhotos?.length ? await catalogBase(catalogPhotos, surface) : undefined;
  // Composição controlada (motor criativo): a base é montada com a foto original do produto ou a
  // captura real da tela, no arquétipo planejado; a IA pode entrar só como cenário (`scene`).
  const composition = request.composition ? await composeBase(request.composition, { surface, accent, foreground, light }) : undefined;
  const original = composition?.base ?? catalog?.input ?? Buffer.from(base, "base64");
  const originalSize = await sharp(original).metadata();
  // Base de 2:3 (1024x1536) até quadrada: enquadrada em 4:5 pelo recorte planejado (protectedCrop; a geração pela API já
  // nasce em 4:5 e só é reduzida). Fora disso o recorte cortaria a cena: QUALITY_ → o pipeline gera de novo.
  const ratio = originalSize.width && originalSize.height ? originalSize.width / originalSize.height : 0;
  if (!(ratio >= 0.6 && ratio <= 1.05)) {
    throw new Error(`QUALITY_ASPECT: A base visual gerada não está em proporção vertical 4:5 (${originalSize.width}x${originalSize.height})`);
  }
  // Enquadramento planejado (nunca o centro às cegas): pelas áreas protegidas; sem elas, pelo ponto de atenção da imagem.
  const areasIn = composition?.protectedAreas ?? catalog?.areas ?? protectedAreas;
  const crop = protectedCrop(areasIn, originalSize.width, originalSize.height);
  const sized = Math.round(crop.sw) === WIDTH && Math.round(crop.sh) === HEIGHT;
  const canvas = sized || !crop.guided
    ? await sharp(original).resize(WIDTH, HEIGHT, { fit: "cover", ...(sized ? {} : { position: sharp.strategy.attention }) }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    : await sharp(await sharp(original).resize(Math.round(crop.sw), Math.round(crop.sh)).toBuffer())
      .extract({ left: Math.max(0, Math.min(Math.round(crop.sw) - WIDTH, Math.round(crop.ox))), top: Math.max(0, Math.min(Math.round(crop.sh) - HEIGHT, Math.round(crop.oy))), width: WIDTH, height: HEIGHT })
      .removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const protectedRects = mapProtectedAreas(areasIn, originalSize.width, originalSize.height);
  const logos = await Promise.all(logosInput.map(prepareLogo));
  const fixedPlacement = brandLogoPlacement(profile, logoConfig) ?? (darkFashionPoster ? "top_right" : undefined);
  const scale = clamp(Number(logoConfig?.scale) || (fashionCampaign ? 0.82 : 1), 0.6, 1.6);

  // CONTRATO DE COMPOSIÇÃO (06/12/2026): o que a peça PRECISA mostrar (preço/nome prometidos pelo texto ou pelo Diretor)
  // entra com o DADO REAL do catálogo na linha de chamada da coluna de texto — espaço medido junto com o título, em
  // qualquer composição. Antes os rótulos da composição eram descartados calados nas campanhas de moda e a CMKV UY9L
  // saiu sem o preço que o título prometia. Um cartão solto num canto não cabia: as fotos ocupam a arte inteira.
  let contract;
  let contractLine;
  if (request.contractInput && request.fidelity?.spec?.mode) {
    const { compositionContract } = await dist("application/creative-engine/composition-contract.js");
    contract = compositionContract({ mode: request.fidelity.spec.mode, texts: [request.headline, body, request.cta, request.contractInput.message], direction: request.contractInput.direction, mustShow: request.contractInput.mustShow, product: request.contractInput.product });
    if (contract.required.length) contractLine = [contract.content.product_name, contract.content.product_price].filter(Boolean).join(" · ");
  }
  const actionText = contractLine ? (cta ? `${contractLine} — ${cta}` : contractLine) : cta;
  const plan = chooseComposition({
    raw: canvas.data, channels: canvas.info.channels, protectedRects, requestedLayout: composition?.layout ?? layout, requestedPlacement: logoPlacement,
    fixedPlacement, logoAspect: logos[0].aspect, logoScale: scale, headline, body, cta: actionText, fashionCampaign, titleFace,
  });
  // Conferência do que foi DESENHADO: cada conteúdo obrigatório precisa estar nas linhas planejadas (nada some calado).
  const drawnAction = (plan.text.action?.lines ?? []).join(" ");
  const contractRendered = contract ? contract.required.filter((element) => contract.content[element] && drawnAction.replace(/\s+/g, " ").includes(contract.content[element])) : [];
  const issues = [];
  const textZone = grow(plan.text.rect, 24);
  for (const area of protectedRects) {
    const covered = intersection(textZone, area) / (area.w * area.h);
    if (area.kind === "face" && covered > 0.02) issues.push(`texto cobriria ${Math.round(covered * 100)}% de um rosto`);
    if (area.kind === "product" && covered > 0.35) issues.push(`texto cobriria ${Math.round(covered * 100)}% do produto`);
  }
  if (issues.length) throw new Error(`QUALITY_COMPOSITION: ${issues.join("; ")}`);

  // Na cena de campanha a zona real de texto pode ser escura mesmo com um logo para fundo claro.
  const textStats = regionStats(canvas.data, canvas.info.channels, plan.text.rect);
  const useSceneTone = fashionCampaign && !catalog && !composition;
  const sceneIsLight = textStats.mean >= 0.4;
  const textSurface = useSceneTone ? (sceneIsLight ? lightest : darkest) : surface;
  const textForeground = useSceneTone ? (sceneIsLight ? "#19151A" : "#FAFAFF") : foreground;
  // Véu só onde o texto precisa, na intensidade que o contraste exige.
  const surfaceLuminance = hexLuminance(textSurface);
  const fgLum = hexLuminance(textForeground);
  // strongVeil (recomposição de texto ilegível, sem gerar imagem nova): véu firme atrás do texto, protegendo só rostos.
  // Antes a reprovação por contraste (2,07:1 e 1,82:1 na CMKV, 25–26/11) não tinha recomposição e ia para revisão manual.
  const strongVeil = request.strongVeil === true;
  const veilAlpha = strongVeil ? Math.max(requiredVeilAlpha(textStats, fgLum, surfaceLuminance), 0.88) : requiredVeilAlpha(textStats, fgLum, surfaceLuminance);
  const veil = await veilLayer(plan.text.rect, plan.layout, veilAlpha, hexRgb(textSurface), strongVeil ? protectedRects.filter((area) => area.kind === "face") : protectedRects);
  const withVeil = await sharp(canvas.data, { raw: { width: WIDTH, height: HEIGHT, channels: canvas.info.channels } }).composite([{ input: veil }]).raw().toBuffer({ resolveWithObject: true });
  const finalTextStats = regionStats(withVeil.data, withVeil.info.channels, plan.text.rect);
  const textContrast = contrastRatio(fgLum, fgLum > surfaceLuminance ? finalTextStats.p90 : finalTextStats.p10);
  if ((catalog || composition) && textContrast < MIN_TEXT_CONTRAST) throw new Error("QUALITY_CONTRAST: texto da pauta abaixo de 4,5:1");

  // Logo: versão compatível com o fundo real daquele canto; tratamento só se o contraste pedir (ver placeLogo).
  const { layers, rect, chosen, treatment, monoColor, logoContrast, logoCheck, assetWarnings, legibilityWarnings, minimumLogoContrast } = await placeLogo({
    raw: withVeil, box: plan.logo, align: plan.placement.endsWith("left") ? "left" : plan.placement.endsWith("right") ? "right" : "center", logos, logoConfig, darkest, lightest });

  // Texto (satori), na área planejada.
  const fontDir = "dist/infrastructure/rendering/assets";
  const fonts = [
    { name: "Geist", data: await readFile(`${fontDir}/geist-regular.ttf`), weight: 400 },
    { name: "DM Serif Display", data: await readFile(`${fontDir}/dm-serif-display-regular.ttf`), weight: 400 },
    // Subtítulo e chamada (04/12/2026, "a fonte continua aquela fonte fina"): Inter Medium/SemiBold em vez da Geist
    // Regular. Instâncias estáticas da Inter variável (o satori não lê fonte variável).
    { name: "Vx Inter Body", data: await readFile(`${fontDir}/body-inter-medium.ttf`), weight: 500 },
    { name: "Vx Inter Body", data: await readFile(`${fontDir}/body-inter-semibold.ttf`), weight: 600 },
  ];
  if (fashionCampaign) fonts.push({ name: "Barlow Condensed", data: await readFile(`${fontDir}/barlow-condensed-bold.ttf`), weight: 700 });
  if (face && !fonts.some((font) => font.name === face.family)) fonts.push({ name: face.family, data: await readFile(`${fontDir}/${face.file}`), weight: face.weight });
  // Palavra de destaque do título (cor da marca): a linha vira palavras, só a escolhida muda de cor.
  const accentKey = String(request.typography?.accentWord ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9-]/g, "");
  const keyOf = (word) => word.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9-]/g, "");
  const el = (style, children) => ({ type: "div", props: { style: { display: "flex", ...style }, children } });
  const group = (block, top, family, color, weight = 400, highlight) => el({ position: "absolute", left: TEXT_X, top, width: plan.text.fieldWidth, flexDirection: "column" },
    block.lines.map((line) => el({ fontFamily: family, fontWeight: weight, color, fontSize: block.size, height: block.line, whiteSpace: "nowrap" },
      highlight && line.split(" ").some((word) => keyOf(word) === highlight)
        ? line.split(" ").map((word, index, all) => el({ color: keyOf(word) === highlight ? accentText : color, whiteSpace: "pre" }, index < all.length - 1 ? `${word} ` : word))
        : line)));
  const { rect: textRect, title, detail, action } = plan.text;
  const lettering = Buffer.from(await satori(el({ width: WIDTH, height: HEIGHT, position: "relative" }, [
    ...(!fashionCampaign ? [el({ position: "absolute", top: textRect.y, left: TEXT_X, width: 47, height: 5, borderRadius: 2, backgroundColor: accent })] : []),
    group(title, textRect.y + 28, face ? face.family : fashionCampaign ? "Barlow Condensed" : serif ? "DM Serif Display" : "Geist", textForeground, face ? face.weight : fashionCampaign ? 700 : 400, face && accentKey ? accentKey : undefined),
    group(detail, textRect.y + 45 + title.height, "Vx Inter Body", textForeground, 500),
    group(action, textRect.y + 66 + title.height + detail.height, "Vx Inter Body", accentText, 600),
    ...(catalog?.labels ?? []).map(({ left, width, top, color }) => el({
      position: "absolute", left, width, top, justifyContent: "center", fontFamily: "Geist", color: foreground, fontSize: 20,
    }, color)),
    // Rótulos da composição (cor da variante, "Estampa original", modelo) — nunca sobre o texto principal.
    ...(fashionCampaign ? [] : composition?.labels ?? []).filter((label) => {
      const box = { x: label.left, y: label.top, w: label.width, h: (label.size ?? 22) * 1.4 };
      return intersection(box, grow(plan.text.rect, 8)) === 0 && intersection(box, grow(rect, 12)) === 0;
    }).map((label) => el({
      position: "absolute", left: label.left, width: label.width, top: label.top, justifyContent: label.align === "center" ? "center" : "flex-start", fontFamily: "Geist",
      color: label.tone === "accent" ? accentText : foreground, opacity: label.tone === "muted" ? 0.78 : 1, fontSize: label.size ?? 22, letterSpacing: 0.4,
    }, label.text)),
  ]), { width: WIDTH, height: HEIGHT, fonts }));

  const jpeg = await sharp(withVeil.data, { raw: { width: WIDTH, height: HEIGHT, channels: withVeil.info.channels } }).composite([{ input: lettering }, ...layers]).jpeg({ quality: 93, mozjpeg: true }).toBuffer();
  const round = (value) => Math.round(value * 100) / 100;
  const quality = {
    layout: plan.layout, requestedLayout: layout ?? null, textRect: plan.text.rect, veilAlpha: round(veilAlpha), textContrast: round(textContrast),
    logo: { variant: chosen.logo.variant, placement: plan.placement, fixedByBrand: Boolean(fixedPlacement), treatment, ...(monoColor ? { color: monoColor } : {}), contrast: round(logoContrast), rawContrast: round(chosen.contrast), knockedOut: chosen.logo.knockedOut, rect },
    protectedAreas: protectedRects.map((area) => ({ kind: area.kind, x: Math.round(area.x), y: Math.round(area.y), w: Math.round(area.w), h: Math.round(area.h) })),
    issues: textContrast < 3 ? [`contraste do texto ${round(textContrast)}:1`] : [],
    ...(contract ? { contract: { required: contract.required, rendered: contractRendered, unavailable: contract.unavailable, sources: contract.sources, ...(contractLine ? { line: contractLine } : {}) } } : {}),
    // Problemas do CADASTRO da marca (não da peça): vão ao resumo da execução para a pessoa corrigir o cadastro.
    ...(() => {
      const lightest = (logo) => Math.max(...(logo.tones?.length ? logo.tones : [logo.luminance]));
      const darkest = (logo) => Math.min(...(logo.tones?.length ? logo.tones : [logo.luminance]));
      const issues = [...assetWarnings,
        ...(logos.every((logo) => lightest(logo) < 0.3) ? ["nenhuma versão CLARA da logo cadastrada (todas são escuras): em fundo escuro entra a versão monocromática gerada da oficial"] : []),
        ...(logos.every((logo) => darkest(logo) > 0.6) ? ["nenhuma versão ESCURA da logo cadastrada (todas são claras): em fundo claro entra a versão monocromática gerada da oficial"] : [])];
      return issues.length ? { assetIssues: issues } : {};
    })(),
    warnings: [...assetWarnings, ...legibilityWarnings, ...(chosen.contrast < minimumLogoContrast ? [`logo com contraste ${round(chosen.contrast)}:1 sem tratamento — falta uma versão oficial adequada a este fundo`] : [])],
  };
  // Quality Gate de fidelidade (quando o agendador manda o plano): produto, tela, texto e repetição.
  const strictBackground = darkBackground ? "dark" : lightBackground ? "light" : undefined;
  const review = request.fidelity ? await fidelityReview({ request, jpeg, canvas, composition, protectedRects, plan, quality, logoContrast, logoCheck, strictBackground, colors }) : undefined;
  // PRÉVIAS PARA OS REVISORES (07/12/2026, auditoria de tokens): a arte 1080×1350 custava ~4,4 mil tokens por revisão;
  // 720 px bastam para julgar (a peça é vista no celular com ~400 px). E o TRECHO ORIGINAL da captura que entrou na arte:
  // o revisor de fidelidade compara a tela mostrada com o arquivo real (antes julgava "parece real?" sem ver o real).
  const preview = (await sharp(jpeg).resize({ width: 720 }).jpeg({ quality: 82 }).toBuffer()).toString("base64");
  const shown = composition?.evidence?.screen?.sourceRegion;
  const captureData = request.composition?.capture?.data;
  let capturePreview;
  if (shown && captureData) {
    try {
      const source = sharp(Buffer.from(captureData, "base64")).rotate();
      const meta = await source.metadata();
      const box = { left: Math.max(0, Math.round(shown.x)), top: Math.max(0, Math.round(shown.y)) };
      box.width = Math.max(1, Math.min(Math.round(shown.w), (meta.width ?? 1) - box.left));
      box.height = Math.max(1, Math.min(Math.round(shown.h), (meta.height ?? 1) - box.top));
      capturePreview = (await sharp(Buffer.from(captureData, "base64")).rotate().extract(box).resize({ width: 720, height: 720, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer()).toString("base64");
    } catch { /* sem prévia do trecho: o revisor julga só a arte */ }
  }
  return { image: jpeg.toString("base64"), preview, ...(capturePreview ? { capturePreview } : {}), quality, ...(review ?? {}) };
}

// ---------------------------------------------------------------- composição livre (08/12/2026)

/** Corpo mínimo/máximo e entrelinha por papel (o corpo pedido pelo Diretor é o ponto de partida; só encolhe se não couber). */
const FREE_TEXT = {
  headline: { min: 34, max: 128, line: 1.04 },
  support: { min: 22, max: 46, line: 1.24 },
  cta: { min: 20, max: 38, line: 1.2 },
  label: { min: 15, max: 30, line: 1.2 },
};
const LIGHT_TEXT = "#FAFAFF";
/** Respiro da pílula em volta do texto (px). */
const PILL_PAD = { x: 28, y: 18 };
const DARK_TEXT = "#19151A";
const node = (style, children) => ({ type: "div", props: { style: { display: "flex", ...style }, children } });
const wordKey = (word) => String(word ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9-]/g, "");

async function freeFonts(face) {
  const fontDir = "dist/infrastructure/rendering/assets";
  const fonts = [
    { name: "Vx Inter Body", data: await readFile(`${fontDir}/body-inter-medium.ttf`), weight: 500 },
    { name: "Vx Inter Body", data: await readFile(`${fontDir}/body-inter-semibold.ttf`), weight: 600 },
  ];
  if (face) fonts.push({ name: face.family, data: await readFile(`${fontDir}/${face.file}`), weight: face.weight });
  return fonts;
}

/** Bloco de texto que quebra sozinho na largura da caixa (palavra a palavra: a palavra de destaque muda de cor). */
function wordBlock({ text, rect, size, family, weight, color, align, line, highlight, accentColor, opacity, tracking = 0 }) {
  const words = String(text ?? "").trim().split(/\s+/).filter(Boolean);
  return node({ position: "absolute", left: rect.x, top: rect.y, width: rect.w, flexWrap: "wrap", alignContent: "flex-start", columnGap: Math.round(size * (tracking < 0 ? 0.22 : 0.26)),
    justifyContent: align === "center" ? "center" : align === "right" ? "flex-end" : "flex-start", ...(opacity ? { opacity } : {}) },
  words.map((word) => node({ fontFamily: family, fontWeight: weight, fontSize: size, lineHeight: line, whiteSpace: "nowrap", ...(tracking ? { letterSpacing: Math.round(size * tracking * 10) / 10 } : {}), color: highlight && wordKey(word) === highlight ? accentColor : color }, word)));
}

/** Medida REAL do bloco renderizado (tinta), relativa ao canto da caixa: { left, top, w, h }. */
async function measureBlock(block, fonts) {
  const probe = { ...block, props: { ...block.props, style: { ...block.props.style, left: 0, top: 0 } } };
  const svgText = await satori(node({ width: WIDTH, height: HEIGHT, position: "relative" }, [probe]), { width: WIDTH, height: HEIGHT, fonts });
  try {
    const { info } = await sharp(Buffer.from(svgText)).png().trim({ threshold: 4 }).toBuffer({ resolveWithObject: true });
    return { left: -(info.trimOffsetLeft ?? 0), top: -(info.trimOffsetTop ?? 0), w: info.width, h: info.height };
  } catch { return { left: 0, top: 0, w: 0, h: 0 }; }
}

/** Maior corpo (até o pedido) em que o texto cabe inteiro na caixa — busca binária sobre a medida real. */
async function fitText({ element, text, family, weight, fonts, line, cap, tracking = 0 }) {
  const limits = FREE_TEXT[element.role] ?? FREE_TEXT.label;
  const requested = element.size > 0 ? element.size : undefined;
  // Corpo automático do apoio/chamada subordinado ao título (hierarquia); o corpo pedido pelo Diretor manda.
  const start = Math.max(limits.min, Math.min(limits.max, requested ?? Math.min(limits.max, cap ?? limits.max)));
  const fits = async (size) => {
    const m = await measureBlock(wordBlock({ text, rect: element.rect, size, family, weight, color: "#000", align: element.align, line, tracking }), fonts);
    return { ok: m.top + m.h <= element.rect.h + 1 && m.left >= -2 && m.left + m.w <= element.rect.w + 2, m };
  };
  let best;
  const first = await fits(start);
  if (first.ok) best = { size: start, m: first.m };
  else {
    let lo = limits.min, hi = start - 1;
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2);
      const r = await fits(mid);
      if (r.ok) { best = { size: mid, m: r.m }; lo = mid + 1; } else hi = mid - 1;
    }
  }
  if (!best) { const m = (await fits(limits.min)).m; return { size: limits.min, fits: false, requested, measured: m }; }
  return { size: best.size, fits: true, requested, measured: best.m };
}

/** Grupos de textos próximos (um véu/painel por grupo, não um por linha). */
function textClusters(items) {
  const clusters = [];
  for (const item of items) {
    const near = clusters.find((cluster) => cluster.some((other) => intersection(grow(other.ink, 36), grow(item.ink, 36)) > 0));
    if (near) near.push(item); else clusters.push([item]);
  }
  return clusters.map((cluster) => ({ items: cluster, rect: cluster.reduce((acc, item) => ({ x: Math.min(acc.x, item.ink.x), y: Math.min(acc.y, item.ink.y), w: Math.max(acc.x + acc.w, item.ink.x + item.ink.w) - Math.min(acc.x, item.ink.x), h: Math.max(acc.y + acc.h, item.ink.y + item.ink.h) - Math.min(acc.y, item.ink.y) }), cluster[0].ink) }));
}

async function scrimLayer(kind, rect, surfaceHex, alpha) {
  if (kind === "panel") {
    const pad = 26;
    const x = Math.max(0, rect.x - pad), y = Math.max(0, rect.y - pad);
    const w = Math.min(WIDTH - x, rect.w + 2 * pad), h = Math.min(HEIGHT - y, rect.h + 2 * pad);
    return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="20" fill="${surfaceHex}" fill-opacity="0.92"/></svg>`)).png().toBuffer();
  }
  const mask = Buffer.alloc(WIDTH * HEIGHT);
  const x0 = Math.max(0, Math.round(rect.x - 60)), y0 = Math.max(0, Math.round(rect.y - 60));
  const x1 = Math.min(WIDTH, Math.round(rect.x + rect.w + 60)), y1 = Math.min(HEIGHT, Math.round(rect.y + rect.h + 60));
  for (let y = y0; y < y1; y += 1) mask.fill(Math.round(alpha * 255), y * WIDTH + x0, y * WIDTH + x1);
  const soft = await sharp(mask, { raw: { width: WIDTH, height: HEIGHT, channels: 1 } }).blur(40).extractChannel(0).raw().toBuffer();
  const [r, g, b] = hexRgb(surfaceHex);
  const rgba = Buffer.alloc(WIDTH * HEIGHT * 4);
  for (let index = 0; index < WIDTH * HEIGHT; index += 1) { rgba[index * 4] = r; rgba[index * 4 + 1] = g; rgba[index * 4 + 2] = b; rgba[index * 4 + 3] = soft[index]; }
  return sharp(rgba, { raw: { width: WIDTH, height: HEIGHT, channels: 4 } }).png().toBuffer();
}

const worstContrast = (textLum, stats) => Math.min(contrastRatio(textLum, stats.p10), contrastRatio(textLum, stats.p90));

/**
 * FOLHA DE RECORTES (06/12/2026, prova 028d): o revisor recebia só o trecho da tela FOCAL — a 2ª interface (o contato do
 * cabeçalho de S2) foi acusada de "não verificável" duas vezes e gerou duas recomposições inúteis. Agora TODOS os trechos
 * de tela real usados na arte entram numa imagem só, cada um rotulado com o elemento e a tela de origem (uma imagem a
 * mais no contexto, não uma por recorte). `items` = [{ data: Buffer, region: {x,y,w,h} px, label }].
 */
export async function cropSheet(items, { width = 720, maxCell = 420 } = {}) {
  const cells = [];
  for (const item of items) {
    const r = item.region;
    const img = await sharp(item.data).rotate().extract({ left: Math.round(r.x), top: Math.round(r.y), width: Math.max(1, Math.round(r.w)), height: Math.max(1, Math.round(r.h)) })
      .resize({ width: Math.min(width - 16, Math.round(r.w * 2)), height: Math.min(maxCell, Math.round(r.h * 2)), fit: "inside" }).png().toBuffer().catch(() => undefined);
    if (!img) continue;
    const meta = await sharp(img).metadata();
    cells.push({ img, w: meta.width, h: meta.height, label: String(item.label ?? "").slice(0, 70) });
  }
  if (!cells.length) return undefined;
  const BAR = 30, GAP = 10;
  const escape = (text) => text.replace(/[<>&"']/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[ch]);
  const layers = [];
  let y = 8;
  for (const [index, cell] of cells.entries()) {
    const bar = `<svg xmlns="http://www.w3.org/2000/svg" width="${width - 16}" height="${BAR}"><rect width="100%" height="100%" fill="#1F2430"/><text x="10" y="21" font-family="Arial, sans-serif" font-size="16" font-weight="700" fill="#FFFFFF">${escape(`${index + 1}. ${cell.label}`)}</text></svg>`;
    layers.push({ input: Buffer.from(bar), left: 8, top: y });
    layers.push({ input: cell.img, left: 8, top: y + BAR });
    y += BAR + cell.h + GAP;
  }
  const sheet = await sharp({ create: { width, height: y, channels: 3, background: "#D9DCE3" } }).composite(layers).jpeg({ quality: 84 }).toBuffer();
  return sheet.toString("base64");
}

/**
 * Executa a especificação de composição do Diretor (layout-spec.ts): base pelo compositor livre, texto nas caixas
 * pedidas (o maior corpo que couber, medido na fonte real), cor pelo contraste real do que está atrás, véu/painel só
 * onde o texto sobre a foto precisa (escalado e registrado), logo oficial na caixa dela, e o MESMO Quality Gate.
 * `layoutPreflight` (prova sem custo): sem a foto gerada — mede o que não depende dela antes de gastar a geração.
 */
const coverInter = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/**
 * COMPOSITOR LIVRE (puro): palavras da captura dentro do trecho mostrado (`region`, px do arquivo) levadas para o quadro pela
 * caixa do elemento (`rect`; rotação em graus em volta do centro) e conferidas contra os elementos POR CIMA (`covers`:
 * [{ id, rect, rotate? }]). Devolve [{ text, relevant, by, ratio }] para palavras com ≥ `minRatio` da área coberta.
 */
export function coveredCaptureWords({ words, region, rect, rotate = 0, covers = [], minRatio = 0.3 }) {
  if (!region?.w || !region?.h || !rect?.w || !rect?.h) return [];
  const sx = rect.w / region.w, sy = rect.h / region.h;
  const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
  const rad = (Number(rotate) || 0) * Math.PI / 180;
  const turn = (x, y) => ({ x: cx + (x - cx) * Math.cos(rad) - (y - cy) * Math.sin(rad), y: cy + (x - cx) * Math.sin(rad) + (y - cy) * Math.cos(rad) });
  const out = [];
  for (const word of words ?? []) {
    const centerX = word.x + word.w / 2, centerY = word.y + word.h / 2;
    if (centerX < region.x || centerX > region.x + region.w || centerY < region.y || centerY > region.y + region.h) continue;
    const corners = [[word.x, word.y], [word.x + word.w, word.y], [word.x, word.y + word.h], [word.x + word.w, word.y + word.h]]
      .map(([x, y]) => turn(rect.x + (x - region.x) * sx, rect.y + (y - region.y) * sy));
    const xs = corners.map((p) => p.x), ys = corners.map((p) => p.y);
    const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    const area = box.w * box.h;
    if (area < 4) continue;
    for (const cover of covers) {
      const ratio = coverInter(box, cover.rect) / area;
      if (ratio >= minRatio) { out.push({ text: word.text, relevant: Boolean(word.relevant), by: cover.id, ratio: Math.round(ratio * 100) / 100 }); break; }
    }
  }
  return out;
}

/** Resumo legível (uma linha por elemento que cobre), relevantes primeiro. */
export function coverSummary(covered, { label = "tela real" } = {}) {
  const by = new Map();
  for (const item of covered ?? []) by.set(item.by, [...(by.get(item.by) ?? []), item]);
  return [...by.entries()].map(([id, list]) => ({ by: id, relevant: list.some((item) => item.relevant),
    text: `${id} cobre texto da ${label}: ${list.sort((a, b) => Number(b.relevant) - Number(a.relevant)).slice(0, 6).map((item) => `"${item.text}"${item.relevant ? " (relevante)" : ""}`).join(", ")}` }));
}

export async function renderFreeArt(request) {
  const { profile } = request;
  const identity = profile?.identity;
  const { typeFaceById } = await dist("application/creative-engine/typography.js");
  const { layoutSignature, SAFE_MARGIN, applyMustShow, compositionMetrics } = await dist("application/creative-engine/layout-spec.js");
  // O que a tela precisa mostrar (frases localizadas na captura pelo OCR do piloto): região ampliada e geometria conferida.
  const screensMeta = Object.entries(request.captures ?? {}).map(([id, item]) => ({ key: item.key ?? id, id, width: item.width, height: item.height, devicePixelRatio: item.devicePixelRatio ?? 1 }));
  const must = request.mustShowFound && Object.keys(request.mustShowFound).length ? applyMustShow(request.layoutSpec, request.mustShowFound, screensMeta) : undefined;
  const spec = must?.spec ?? request.layoutSpec;
  const { composeFree } = await dist("infrastructure/media/creative/free-composition.js");
  const colors = (identity?.colors ?? []).filter((color) => /^#[\da-f]{6}$/i.test(color.hex));
  const lightest = [...colors].sort((a, b) => hexLuminance(b.hex) - hexLuminance(a.hex))[0]?.hex ?? "#FFFFFF";
  const darkest = [...colors].sort((a, b) => hexLuminance(a.hex) - hexLuminance(b.hex))[0]?.hex ?? "#0B0B10";
  const dark = colors.find((color) => hexLuminance(color.hex) < 0.035)?.hex ?? "#12121A";
  const light = colors.find((color) => /creme|off.white|branco|claro/i.test(color.name ?? "") && hexLuminance(color.hex) > 0.72)?.hex ?? (hexLuminance(lightest) > 0.72 ? lightest : "#F5F1EA");
  const accent = colors.find((color) => color.role === "ACCENT")?.hex ?? colors[0]?.hex ?? "#8B5CF6";
  const primary = colors.find((color) => color.role === "PRIMARY")?.hex ?? accent;
  const tone = spec.background.tone;
  const surface = tone === "dark" ? dark : light;
  const freeTones = { surface, accent, foreground: tone === "dark" ? LIGHT_TEXT : DARK_TEXT, light: tone === "light", darkSurface: dark, lightSurface: light, primary };
  const logosInput = request.logos?.length ? request.logos : request.logo ? [{ data: request.logo, variant: "PRIMARY", backgrounds: request.logoBackgrounds ?? [] }] : [];
  if (!logosInput.length) throw new Error("QUALITY_LOGO_MISSING: workspace sem logo oficial configurada");
  const b64buf = (value) => Buffer.from(value, "base64");

  // 1) Base: fundo, foto (ou o marcador da prova), telas, produtos e formas — exatamente nas caixas do plano.
  const captures = Object.fromEntries(Object.entries(request.captures ?? {}).map(([id, item]) => [id, { ...item, id, data: b64buf(item.data) }]));
  const products = Object.fromEntries(Object.entries(request.productPhotos ?? {}).map(([id, item]) => [id, { ...item, id, data: b64buf(item.data) }]));
  const composed = await composeFree({ spec, captures, products, ...(request.layoutPreflight || !request.base ? {} : { scene: b64buf(request.base), sceneAreas: request.protectedAreas ?? [] }), ...(request.sceneShift ? { sceneShift: request.sceneShift } : {}), tones: freeTones });
  let raw = await sharp(composed.base).removeAlpha().raw().toBuffer({ resolveWithObject: true });

  // 2) Texto: tipografia do Diretor, corpo que cabe (medido), caixa alta quando pedida.
  const chosenFace = request.typography ? typeFaceById(request.typography.face) : undefined;
  const face = chosenFace ?? (identity?.typography?.family === "SERIF" ? typeFaceById("dm-serif") : typeFaceById(DEFAULT_TITLE_FACE));
  const upper = request.typography?.case === "upper" || identity?.typography?.headlineCase === "UPPERCASE";
  const fonts = await freeFonts(face);
  const rawContentOf = (element) => element.role === "headline" ? (upper ? request.headline?.toLocaleUpperCase("pt-BR") : request.headline)
    : element.role === "support" ? request.body : element.role === "cta" ? request.cta : element.text;
  // Estilo do texto (09/12/2026, recursos de direção de arte): "tight" = título como imagem; "caps" = caixa alta espaçada.
  const contentOf = (element) => { const text = rawContentOf(element); return element.style === "caps" && text ? text.toLocaleUpperCase("pt-BR") : text; };
  const styleOf = (element) => {
    const base = element.role === "headline" ? { family: face.family, weight: face.weight, line: FREE_TEXT.headline.line }
      : { family: "Vx Inter Body", weight: element.role === "cta" || element.style === "pill" || element.style === "caps" ? 600 : 500, line: (FREE_TEXT[element.role] ?? FREE_TEXT.label).line };
    if (element.style === "tight") return { ...base, line: Math.round(base.line * 0.88 * 100) / 100, tracking: -0.025 };
    if (element.style === "caps") return { ...base, tracking: 0.07 };
    return base;
  };
  const issues = [...(must?.issues ?? []).filter((item) => item.code !== "INTERFACE_ILLEGIBLE")];
  const adjustments = [...(request.layoutAdjustments ?? []), ...(must?.adjustments ?? [])];
  const texts = [];
  const ROLE_ORDER = { headline: 0, support: 1, cta: 2, label: 3 };
  const HIERARCHY = { support: 0.56, cta: 0.46, label: 0.4 };
  let headlineSize;
  for (const element of spec.elements.filter((item) => item.role in ROLE_ORDER).sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role])) {
    const content = contentOf(element);
    if (!content) { if (element.role !== "label") adjustments.push(`${element.id}: sem texto para este papel nesta peça — caixa vazia`); continue; }
    const style = styleOf(element);
    // Pílula: o texto cabe numa caixa recuada, para a pílula (texto + respiro) ficar dentro da caixa pedida.
    const box = element.style === "pill" && element.rect.w > 120 && element.rect.h > 56 ? { x: element.rect.x + PILL_PAD.x, y: element.rect.y + PILL_PAD.y, w: element.rect.w - 2 * PILL_PAD.x, h: element.rect.h - 2 * PILL_PAD.y } : element.rect;
    const fit = await fitText({ element: box === element.rect ? element : { ...element, rect: box }, text: content, ...style, fonts, ...(headlineSize && HIERARCHY[element.role] ? { cap: Math.round(headlineSize * HIERARCHY[element.role]) } : {}) });
    if (element.role === "headline") headlineSize = fit.size;
    if (!fit.fits) issues.push({ code: "TEXT_OVERFLOW", element: element.id, blocking: true, message: `${element.id}: "${String(content).slice(0, 60)}" não cabe na caixa ${element.rect.w}×${element.rect.h} nem no corpo mínimo ${fit.size} px` });
    else if (fit.requested && fit.size < fit.requested) adjustments.push(`${element.id}: corpo ${fit.requested} → ${fit.size} px para caber na caixa`);
    const ink = { x: box.x + Math.max(0, fit.measured.left), y: box.y + Math.max(0, fit.measured.top), w: Math.max(1, fit.measured.w), h: Math.max(1, fit.measured.h) };
    texts.push({ element, box, content, style, size: fit.size, ink, overPhoto: Boolean(composed.photo && intersection(ink, composed.photo.rect) > 0.2 * ink.w * ink.h) });
  }

  // 2b) Pílula e marca-texto atrás do texto (cor da marca) — entram no fundo ANTES da escolha da cor do texto.
  const textBacks = texts.filter((item) => item.element.style === "pill" || item.element.style === "marker").map((item) => {
    const fill = item.element.color === "accent" ? accent : primary;
    if (item.element.style === "pill") {
      const padX = Math.min(PILL_PAD.x, Math.round(item.size * 0.75)), padY = Math.min(PILL_PAD.y, Math.round(item.size * 0.5));
      const r = { x: item.ink.x - padX, y: item.ink.y - padY, w: item.ink.w + 2 * padX, h: item.ink.h + 2 * padY };
      return { rect: r, body: `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="${Math.round(Math.min(r.h / 2, 60))}" fill="${fill}"/>` };
    }
    const r = { x: item.ink.x - 10, y: item.ink.y + Math.round(item.ink.h * 0.12), w: item.ink.w + 20, h: Math.round(item.ink.h * 0.9) };
    return { rect: r, body: `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="${fill}" fill-opacity="0.92"/>` };
  });
  if (textBacks.length) {
    const overlay = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">${textBacks.map((item) => item.body).join("")}</svg>`);
    composed.base = await sharp(composed.base).composite([{ input: overlay }]).png().toBuffer();
    raw = await sharp(composed.base).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    for (const back of textBacks) if (back.rect.x < 0 || back.rect.y < 0 || back.rect.x + back.rect.w > WIDTH || back.rect.y + back.rect.h > HEIGHT) adjustments.push(`pílula/marca-texto passa da borda do quadro — aumente a margem da caixa do texto`);
  }

  // 3) Véu/painel atrás do texto sobre a FOTO: o que o Diretor pediu; se o contraste não bastar, escala (registrado).
  const accentKey = wordKey(request.typography?.accentWord ?? "");
  const scrims = [];
  const statsOf = (rect) => regionStats(raw.data, raw.info.channels, rect);
  const pick = (element, stats) => {
    const lightC = worstContrast(hexLuminance(LIGHT_TEXT), stats), darkC = worstContrast(hexLuminance(DARK_TEXT), stats);
    const auto = lightC >= darkC ? LIGHT_TEXT : DARK_TEXT;
    const want = { auto, foreground: tone === "dark" ? LIGHT_TEXT : DARK_TEXT, accent, primary, inverse: auto === LIGHT_TEXT ? DARK_TEXT : LIGHT_TEXT, muted: auto }[element.color] ?? auto;
    const ok = worstContrast(hexLuminance(want), stats) >= MIN_TEXT_CONTRAST;
    return ok ? want : auto;
  };
  const levels = ["none", "soft", "panel"];
  for (const cluster of textClusters(texts.filter((item) => item.overPhoto))) {
    let level = levels.indexOf(spec.scrim);
    for (;;) {
      const layer = level > 0 ? await scrimLayer(levels[level], cluster.rect, surface, 0.78) : undefined;
      const probe = layer ? await sharp(raw.data, { raw: { width: WIDTH, height: HEIGHT, channels: raw.info.channels } }).composite([{ input: layer }]).raw().toBuffer({ resolveWithObject: true }) : raw;
      const worst = Math.min(...cluster.items.map((item) => { const st = regionStats(probe.data, probe.info.channels, item.ink); return worstContrast(hexLuminance(pick(item.element, st)), st); }));
      if (worst >= MIN_TEXT_CONTRAST || level === 2) {
        if (layer) { scrims.push({ kind: levels[level], rect: cluster.rect }); raw = probe; }
        if (level > levels.indexOf(spec.scrim)) adjustments.push(`texto sobre a foto (${cluster.items.map((item) => item.element.id).join(", ")}): ${spec.scrim} → ${levels[level]} (contraste ${worst.toFixed(2)}:1)`);
        break;
      }
      level += 1;
    }
  }
  const layered = scrims.length ? await sharp(composed.base).composite(await Promise.all(scrims.map(async (item) => ({ input: await scrimLayer(item.kind, item.rect, surface, 0.78) })))).png().toBuffer() : composed.base;
  raw = await sharp(layered).removeAlpha().raw().toBuffer({ resolveWithObject: true });

  // 4) Cor de cada texto pelo contraste REAL atrás dele; o que não for legível nem no melhor tom vira problema.
  let minContrast = Infinity;
  for (const item of texts) {
    const stats = statsOf(item.ink);
    item.color = pick(item.element, stats);
    if (item.element.color !== "auto" && item.color !== ({ foreground: tone === "dark" ? LIGHT_TEXT : DARK_TEXT, accent, primary }[item.element.color] ?? item.color)) adjustments.push(`${item.element.id}: cor ${item.element.color} sem contraste aqui → tom legível`);
    item.contrast = worstContrast(hexLuminance(item.color), stats);
    minContrast = Math.min(minContrast, item.contrast);
    if (item.contrast < MIN_TEXT_CONTRAST) issues.push({ code: "TEXT_ILLEGIBLE", element: item.element.id, blocking: true, message: `${item.element.id}: contraste ${item.contrast.toFixed(2)}:1 mesmo no melhor tom (mínimo 4,5:1)` });
  }
  const accentText = (base) => worstContrast(hexLuminance(accent), statsOf(base.ink)) >= MIN_TEXT_CONTRAST ? accent : base.color;

  // 5) Logo oficial na caixa planejada.
  const logoElement = spec.elements.find((item) => item.role === "logo");
  const logos = await Promise.all(logosInput.map(prepareLogo));
  const logo = await placeLogo({ raw, box: logoElement.rect, align: logoElement.align, logos, logoConfig: request.logoConfig, darkest, lightest });

  // 6) Letras e montagem final.
  const lettering = Buffer.from(await satori(node({ width: WIDTH, height: HEIGHT, position: "relative" }, texts.map((item) => wordBlock({
    text: item.content, rect: item.box ?? item.element.rect, size: item.size, family: item.style.family, weight: item.style.weight, color: item.color, align: item.element.align, line: item.style.line, tracking: item.style.tracking ?? 0,
    ...(item.element.role === "headline" && accentKey ? { highlight: accentKey, accentColor: accentText(item) } : {}), ...(item.element.color === "muted" ? { opacity: 0.82 } : {}),
  }))), { width: WIDTH, height: HEIGHT, fonts }));
  // Anotação (09/12/2026): fio do rótulo até o ponto que ele comenta, com um ponto na ponta (cor de destaque legível).
  const callouts = texts.filter((item) => item.element.role === "label" && item.element.pointTo).map((item) => {
    const p = item.element.pointTo;
    const from = { x: Math.max(item.ink.x, Math.min(item.ink.x + item.ink.w, p.x)), y: p.y < item.ink.y ? item.ink.y - 10 : p.y > item.ink.y + item.ink.h ? item.ink.y + item.ink.h + 10 : item.ink.y + item.ink.h / 2 };
    if (from.y === item.ink.y + item.ink.h / 2) from.x = p.x < item.ink.x ? item.ink.x - 12 : item.ink.x + item.ink.w + 12;
    const stroke = worstContrast(hexLuminance(accent), statsOf({ x: Math.min(from.x, p.x), y: Math.min(from.y, p.y), w: Math.abs(p.x - from.x) + 1, h: Math.abs(p.y - from.y) + 1 })) >= 3 ? accent : item.color;
    return `<line x1="${from.x}" y1="${from.y}" x2="${p.x}" y2="${p.y}" stroke="${stroke}" stroke-width="3" stroke-linecap="round"/><circle cx="${p.x}" cy="${p.y}" r="9" fill="${stroke}"/><circle cx="${p.x}" cy="${p.y}" r="16" fill="none" stroke="${stroke}" stroke-opacity="0.5" stroke-width="3"/>`;
  });
  const calloutLayer = callouts.length ? [{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">${callouts.join("")}</svg>`) }] : [];
  const jpeg = await sharp(layered).removeAlpha().composite([...calloutLayer, { input: lettering }, ...logo.layers]).jpeg({ quality: 93, mozjpeg: true }).toBuffer();

  // 7) Medidas: telas ilegíveis, texto sobre o que importa (assunto da foto, produto, tela) sem declaração.
  const declared = (a, b) => (spec.overlaps ?? []).some((item) => (item.a === a && item.b === b) || (item.a === b && item.b === a));
  for (const screen of composed.screens) if (screen.renderedTextPx < 12.5) issues.push({ code: "INTERFACE_ILLEGIBLE", element: screen.element, blocking: true, message: `${screen.element}: texto da tela com ${screen.renderedTextPx.toFixed(1)} px na arte (mínimo 12,5)` });
  const objectsUnderText = [];
  for (const item of texts) {
    for (const area of composed.protectedRects) {
      if (area.element && declared(item.element.id, area.element)) continue;
      const shared = intersection(grow(item.ink, 10), area);
      const share = shared / Math.max(1, area.w * area.h);
      const textShare = shared / Math.max(1, item.ink.w * item.ink.h);
      if (share > 0.04 || textShare > 0.15) objectsUnderText.push({ text: item.element.id, kind: area.kind, ...(area.element ? { element: area.element } : {}), share: Math.round(share * 100) / 100, textShare: Math.round(textShare * 100) / 100 });
    }
  }
  // TEXTO REAL DA CAPTURA COBERTO (08/12/2026): palavras da tela (OCR local, com relevância) levadas ao quadro pelo trecho,
  // pela caixa e pela rotação do elemento; texto, anotação ou logo por cima de texto RELEVANTE = defeito, mesmo com a
  // sobreposição declarada (sobreposição intencional sobre o resto da tela segue permitida — vai só como registro).
  const captureCover = [];
  const covers = [...texts.map((item) => ({ id: item.element.id, rect: item.ink })), ...texts.filter((item) => item.element.role === "label" && item.element.pointTo).map((item) => ({ id: `${item.element.id} (ponto da anotação)`, rect: { x: item.element.pointTo.x - 18, y: item.element.pointTo.y - 18, w: 36, h: 36 } })), { id: "logo", rect: logo.rect }];
  for (const screen of composed.screens) {
    const words = request.captureWords?.[screen.captureId];
    if (!words?.length || !screen.sourceRegion || !screen.screenRect) continue;
    const element = spec.elements.find((item) => item.id === screen.element);
    const covered = coveredCaptureWords({ words, region: screen.sourceRegion, rect: screen.screenRect, rotate: element?.rotate ?? 0, covers });
    for (const line of coverSummary(covered)) {
      captureCover.push({ screen: screen.element, ...line });
      if (line.relevant) issues.push({ code: "CAPTURE_TEXT_COVERED", element: screen.element, blocking: true, message: `${screen.element}: ${line.text} — mova o elemento ou mostre outro trecho` });
    }
  }
  const structure = layoutSignature(spec);
  const round = (value) => Math.round(value * 100) / 100;
  const focalScreen = composed.screens.find((item) => item.element === spec.focal) ?? composed.screens[0];
  const focalProduct = composed.products.find((item) => item.element === spec.focal) ?? composed.products[0];
  const textUnion = texts.length ? texts.map((item) => item.ink).reduce((acc, r) => ({ x: Math.min(acc.x, r.x), y: Math.min(acc.y, r.y), w: Math.max(acc.x + acc.w, r.x + r.w) - Math.min(acc.x, r.x), h: Math.max(acc.y + acc.h, r.y + r.h) - Math.min(acc.y, r.y) })) : { x: SAFE_MARGIN, y: SAFE_MARGIN, w: 1, h: 1 };
  const marginOk = [...texts.map((item) => item.ink), logo.rect].every((r) => r.x >= SAFE_MARGIN - 2 && r.y >= SAFE_MARGIN - 2 && r.x + r.w <= WIDTH - SAFE_MARGIN + 2 && r.y + r.h <= HEIGHT - SAFE_MARGIN + 2);
  const coversProduct = objectsUnderText.some((item) => item.kind === "product" && item.share > 0.35);
  const quality = {
    layout: "free", structure, metrics: compositionMetrics(spec), requestedLayout: null, textRect: textUnion, textContrast: round(Number.isFinite(minContrast) ? minContrast : 21),
    scrim: { requested: spec.scrim, applied: scrims.map((item) => item.kind) },
    logo: { variant: logo.chosen.logo.variant, placement: `livre:${logoElement.align}`, fixedByBrand: false, treatment: logo.treatment, ...(logo.monoColor ? { color: logo.monoColor } : {}), contrast: round(logo.logoContrast), ...(logo.logoCheck.wordmark != null ? { wordmarkContrast: round(logo.logoCheck.wordmark), symbolContrast: round(logo.logoCheck.symbol) } : {}), rawContrast: round(logo.chosen.contrast), knockedOut: logo.chosen.logo.knockedOut, rect: logo.rect },
    texts: texts.map((item) => ({ id: item.element.id, role: item.element.role, text: String(item.content), size: item.size, color: item.color, contrast: round(item.contrast), ink: item.ink })),
    protectedAreas: composed.protectedRects.map((area) => ({ kind: area.kind, x: Math.round(area.x), y: Math.round(area.y), w: Math.round(area.w), h: Math.round(area.h) })),
    objectsUnderText, issues: issues.filter((item) => item.code === "TEXT_ILLEGIBLE").map((item) => item.message), ...(captureCover.length ? { captureCover } : {}),
    executed: composed.executed, adjustments,
    warnings: [...logo.assetWarnings, ...logo.legibilityWarnings, ...(logo.chosen.contrast < logo.minimumLogoContrast ? [`logo com contraste ${round(logo.chosen.contrast)}:1 sem tratamento — falta uma versão oficial adequada a este fundo`] : [])],
  };
  const composition = { appliedArchetype: structure.archetype, evidence: { ...(focalScreen ? { screen: focalScreen } : {}), ...(focalProduct ? { product: { ...focalProduct, productCode: focalProduct.productCode, variantLabel: focalProduct.variantLabel,
    // Demais produtos (laterais de um leque…): o Gate confere o enquadramento de todos, não só o do destaque (06/12/2026).
    otherFramings: composed.products.filter((item) => item !== focalProduct && item.framing).map((item) => ({ element: item.element, label: `${item.element}${item.variantLabel ? ` (${item.variantLabel})` : ""}`, framing: item.framing })) } } : {}) } };
  const canvas = await sharp(layered).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const captureCovered = issues.filter((item) => item.code === "CAPTURE_TEXT_COVERED").map((item) => item.message);
  const textEvidence = { contrast: quality.textContrast, issues: quality.issues, overflow: issues.some((item) => item.code === "TEXT_OVERFLOW"), marginOk, coversProduct, ...(captureCovered.length ? { captureCovered } : {}) };
  const strictBackground = /fundo\s+sempre\s+(?:preto|escuro|azul[- ]marinho)/i.test(identity?.notes ?? "") ? "dark" : /fundo\s+sempre\s+claro|nunca\s+escuro/i.test(identity?.notes ?? "") ? "light" : undefined;
  const review = request.fidelity ? await fidelityReview({ request, jpeg, canvas, composition, protectedRects: composed.protectedRects.map((area) => ({ ...area })), plan: { text: { rect: textUnion }, layout: structure.textLayout }, quality, logoContrast: logo.logoContrast, logoCheck: logo.logoCheck, strictBackground, colors, textEvidence, structure }) : undefined;
  const preview = (await sharp(jpeg).resize({ width: 720 }).jpeg({ quality: 82 }).toBuffer()).toString("base64");
  // Todos os trechos de tela real da arte (a focal primeiro), rotulados — o revisor confere cada interface no original.
  const shownScreens = [...composed.screens].sort((a, b) => (b.element === spec.focal) - (a.element === spec.focal)).filter((item) => captures[item.captureId] && item.sourceRegion);
  const keyOf = (item) => spec.elements.find((element) => element.id === item.element)?.sourceKey ?? captures[item.captureId]?.key ?? "";
  const capturePreview = await cropSheet(shownScreens.map((item) => ({ data: captures[item.captureId].data, region: item.sourceRegion, label: `${item.element} — tela ${keyOf(item)}, trecho ${item.sourceRegion.w}×${item.sourceRegion.h} px` })));
  return {
    image: jpeg.toString("base64"), preview, ...(capturePreview ? { capturePreview, cropsShown: shownScreens.map((item) => ({ element: item.element, source: keyOf(item) })) } : {}), quality,
    feasibility: { blocking: issues.filter((item) => item.blocking), issues, adjustments, layoutSpec: spec, screens: composed.screens.map((item) => ({ element: item.element, captureId: item.captureId, sourceRegion: item.sourceRegion, renderedTextPx: round(item.renderedTextPx), fit: item.fit, emptyAreaRatio: item.emptyAreaRatio })), photo: composed.photo ? { rect: composed.photo.rect, placeholder: composed.photo.placeholder, crop: composed.photo.crop } : null },
    ...(review ?? {}),
  };
}

const b64 = (value) => Buffer.from(value, "base64");

/**
 * ARTE PRONTA (07/12/2026) — Quality Gate de uma peça que outra estratégia produziu inteira. Nada é recomposto: a imagem
 * vira o JPEG 1080×1350 do feed e é MEDIDA como as do compositor — tela real (luminância, bordas e corpo do texto da
 * interface pela escala declarada), logo oficial (aplicação medida pela estratégia), texto (margem, corte e leitura OCR
 * feitos pela estratégia), paleta da marca quando ela exige fundo, variedade contra as peças recentes e a revisão por
 * critérios. O veredito leva o SHA-256 desta imagem: o backend só aceita exatamente ela.
 *   request.finishedArt = { image, operation, archetype, textLayout?, screens?: [{ captureId, rect, scale, devicePixelRatio?,
 *     feature?, sourceRegion? }], product?: { coverage, productCode?, variantLabel? }, logo: { ok, detail?, rect? },
 *     text: { marginOk?, overflow?, issues?: string[], coversProduct? }, texts?: [...] }
 */
export async function renderFinishedArt(request) {
  const art = request.finishedArt;
  const { evaluateFidelityGate } = await dist("application/creative-engine/creative-fidelity-gate.js");
  const { assessVariety } = await dist("application/creative-engine/visual-variety.js");
  const { evaluateSceneBackground, fingerprintArt, measureScreen } = await dist("infrastructure/media/creative/measure-fidelity.js");
  const { sha256Hex } = await dist("application/creative-engine/publication-guard.js");
  const source = b64(art.image);
  const meta = await sharp(source).metadata();
  // Peça fora do 4:5 exato (gerador em 1024×1536 já enquadrado pela estratégia, ou PNG do designer): só redimensiona.
  const jpeg = await sharp(source).rotate().flatten({ background: "#ffffff" }).resize(WIDTH, HEIGHT, { fit: "cover", position: "centre" }).jpeg({ quality: 92 }).toBuffer();
  const round = (value) => Math.round(value * 100) / 100;
  const identity = request.profile?.identity;
  const colors = (identity?.colors ?? []).filter((color) => /^#[\da-f]{6}$/i.test(color.hex));
  const { fidelity } = request;
  const evidence = { operation: art.operation ?? fidelity?.operation ?? "ai_generation", transmittedReferenceIds: fidelity?.transmittedReferenceIds ?? [] };
  const screens = (art.screens ?? []).filter((item) => item?.rect?.w > 0 && item?.rect?.h > 0);
  const focal = [...screens].sort((a, b) => b.rect.w * b.rect.h - a.rect.w * a.rect.h)[0];
  if (focal) {
    const rect = { x: Math.max(0, Math.round(focal.rect.x)), y: Math.max(0, Math.round(focal.rect.y)), w: Math.round(focal.rect.w), h: Math.round(focal.rect.h) };
    rect.w = Math.max(1, Math.min(rect.w, WIDTH - rect.x)); rect.h = Math.max(1, Math.min(rect.h, HEIGHT - rect.y));
    const measured = await measureScreen(jpeg, rect);
    // Corpo do texto da interface na arte: 13 px CSS × densidade da captura × escala (mesma conta do compositor).
    const renderedTextPx = Number.isFinite(focal.scale) ? 13 * (focal.devicePixelRatio ?? 1) * focal.scale : undefined;
    evidence.screen = { composited: true, captureId: focal.captureId, luminanceStd: measured.luminanceStd, edgeDensity: measured.edgeDensity, legibilityScale: focal.scale, ...(renderedTextPx ? { renderedTextPx } : {}), captureFeature: focal.feature, ...(focal.sourceRegion ? { sourceRegion: focal.sourceRegion } : {}),
      // Texto essencial medido no trecho planejado (peça completa): o Gate distingue essencial de demonstrativo.
      ...(Number.isFinite(focal.essentialTextPx) ? { essentialTextPx: focal.essentialTextPx } : {}), ...(typeof focal.essentialComplete === "boolean" ? { essentialComplete: focal.essentialComplete, essential: (focal.essential ?? []).map(String).slice(0, 4) } : {}) };
  }
  // Peça completa (09/12/2026): produto FOTOGRAFADO DE NOVO pelo gerador a partir das fotos oficiais anexadas — não é
  // composição (não há pixels da foto), e a fidelidade é decidida pela revisão visual (fidelity.aiReview).
  if (art.product?.generated) evidence.product = { composited: false, generatedFromReference: true, referenceIds: (art.product.referenceIds ?? []).map(String).slice(0, 6), usedProductCode: art.product.productCode, usedVariant: art.product.variantLabel };
  else if (art.product) evidence.product = { composited: true, coverage: art.product.coverage, usedProductCode: art.product.productCode, usedVariant: art.product.variantLabel };
  evidence.text = { ...(art.text?.overflow ? { overflow: true } : {}), ...(art.text?.marginOk === false ? { marginOk: false } : {}), ...(art.text?.coversProduct ? { coversProduct: true } : {}), issues: (art.text?.issues ?? []).map(String).slice(0, 8),
    ...(art.text?.unconfirmed?.length ? { unconfirmed: art.text.unconfirmed.map(String).slice(0, 12) } : {}), ...(art.text?.mismatch?.length ? { mismatch: art.text.mismatch.map(String).slice(0, 8) } : {}),
    ...(art.text?.captureCovered?.length ? { captureCovered: art.text.captureCovered.map(String).slice(0, 8) } : {}) };
  evidence.logo = { ok: art.logo?.ok === true, warnings: art.logo?.detail ? [String(art.logo.detail).slice(0, 200)] : [] };
  const fingerprint = await fingerprintArt(jpeg, { archetype: art.archetype ?? "estrategia", textLayout: art.textLayout ?? "free", productCount: art.product ? 1 : 0, ...(fidelity?.seriesKey ? { seriesKey: fidelity.seriesKey } : {}) });  evidence.variety = assessVariety(fingerprint, request.history ?? []);
  if (fidelity?.aiReview) evidence.aiReview = fidelity.aiReview;
  const strictBackground = /fundo\s+sempre\s+(?:preto|escuro|azul[- ]marinho)/i.test(identity?.notes ?? "") ? "dark" : /fundo\s+sempre\s+claro|nunca\s+escuro/i.test(identity?.notes ?? "") ? "light" : undefined;
  if (fidelity?.spec?.mode === "conceptual" || fidelity?.sceneReviewRequired === true) {
    evidence.scene = { reviewRequired: fidelity?.sceneReviewRequired === true, review: fidelity?.sceneReview,
      paletteIssue: strictBackground ? await evaluateSceneBackground(jpeg, { tone: strictBackground, colors: colors.map(({ hex }) => hex), protectedRects: screens.map((item) => ({ kind: "screen", ...item.rect })) }) : undefined };
  }
  const gate = fidelity?.spec ? { ...evaluateFidelityGate(fidelity.spec, evidence), imageSha256: sha256Hex(jpeg) } : undefined;
  const preview = (await sharp(jpeg).resize({ width: 720 }).jpeg({ quality: 82 }).toBuffer()).toString("base64");
  // Trechos de tela real mostrados (para a revisão conferir a fidelidade no original).
  // 09/12/2026 (RA-040c): as capturas chegam em base64 — sem converter, o sharp lia o texto como caminho de arquivo, o
  // recorte falhava em silêncio e a revisão da arte pronta nunca recebia o trecho real da tela.
  const captures = Object.fromEntries(Object.entries(request.captures ?? {}).map(([id, item]) => [id, { ...item, data: item?.data ? Buffer.from(item.data, "base64") : undefined }]));
  const shown = screens.filter((item) => captures[item.captureId]?.data && item.sourceRegion);
  const capturePreview = shown.length ? await cropSheet(shown.map((item) => ({ data: captures[item.captureId].data, region: item.sourceRegion, label: `tela real ${captures[item.captureId].key ?? item.captureId} — trecho ${item.sourceRegion.w}×${item.sourceRegion.h} px` }))) : undefined;
  const quality = {
    layout: "estrategia", structure: { archetype: art.archetype ?? "estrategia", textLayout: art.textLayout ?? "free" }, source: { width: meta.width, height: meta.height, format: meta.format },
    texts: (art.texts ?? []).slice(0, 20), logo: { ...(art.logo ?? {}) }, screens: screens.map((item) => ({ captureId: item.captureId, rect: item.rect, scale: round(item.scale ?? 0) })),
    warnings: [...(art.logo?.detail ? [String(art.logo.detail).slice(0, 200)] : [])],
  };
  return { image: jpeg.toString("base64"), preview, ...(capturePreview ? { capturePreview } : {}), quality, ...(gate ? { gate } : {}), fingerprint, evidence: { ...evidence, ...(focal ? { screenRect: focal.rect } : {}) } };
}

/** Base da peça pelo arquétipo planejado, com os arquivos originais (ver compositions.ts). */
async function composeBase(spec, tones) {
  const { composeProduct, composeSoftware, composeTypographic } = await dist("infrastructure/media/creative/compositions.js");
  const scene = spec.scene ? b64(spec.scene) : undefined;
  if (spec.mode === "physical_product") {
    return composeProduct(spec.archetype, { photos: spec.products.map((photo) => ({ ...photo, data: b64(photo.data) })), tones, scene });
  }
  if (spec.mode === "software") return composeSoftware(spec.archetype, { capture: { ...spec.capture, data: b64(spec.capture.data) }, tones, scene, ...(spec.textSide === "bottom" ? { textSide: "bottom" } : {}),
    // Aparelho da cena (decisão do Diretor): tipo, região da página e lado livre para o texto que a IA reservou.
    ...(spec.device ? { device: { kind: spec.device.kind, ...(spec.device.region ? { region: spec.device.region } : {}), ...(spec.layout ? { layout: spec.layout } : {}) } } : {}) });
  return composeTypographic({ tones, scene });
}

/** Evidências medidas na arte final + veredito do Quality Gate de fidelidade + impressão visual. */
async function fidelityReview({ request, jpeg, canvas, composition, protectedRects, plan, quality, logoContrast, logoCheck, strictBackground, colors, textEvidence, structure }) {
  const { evaluateFidelityGate } = await dist("application/creative-engine/creative-fidelity-gate.js");
  const { assessVariety } = await dist("application/creative-engine/visual-variety.js");
  const { evaluateSceneBackground, fingerprintArt, measureProductFidelity, measureScreen } = await dist("infrastructure/media/creative/measure-fidelity.js");
  const { fidelity } = request;
  const evidence = { operation: fidelity.operation, transmittedReferenceIds: fidelity.transmittedReferenceIds ?? [] };
  const product = composition?.evidence.product;
  if (product) {
    evidence.product = { composited: true, coverage: product.coverage, touchesEdge: product.touchesEdge, usedProductCode: product.productCode, usedVariant: product.variantLabel, cutout: product.cutout,
      ...(product.framing ? { framing: product.framing } : {}), ...(product.otherFramings?.length ? { otherFramings: product.otherFramings } : {}) };
  } else if (fidelity.spec.mode === "physical_product" && fidelity.reference) {
    // Produto gerado pela IA a partir da foto original: mede contra a foto, na região que o gerador apontou.
    const area = protectedRects.filter((item) => item.kind === "product").sort((a, b) => b.w * b.h - a.w * a.h)[0];
    if (area) {
      const base = await sharp(canvas.data, { raw: { width: WIDTH, height: HEIGHT, channels: canvas.info.channels } }).png().toBuffer();
      const measured = await measureProductFidelity(b64(fidelity.reference), base, { x: area.x, y: area.y, w: area.w, h: area.h });
      evidence.product = { composited: false, shapeDistance: measured.shapeDistance, colorDeltaE: measured.colorDeltaE, printDistance: measured.printDistance, coverage: (area.w * area.h) / (WIDTH * HEIGHT) };
      evidence.productMeasure = measured;
    }
  }
  const screen = composition?.evidence.screen;
  if (screen) {
    const measured = await measureScreen(jpeg, screen.screenRect);
    evidence.screen = { composited: true, captureId: screen.captureId, luminanceStd: measured.luminanceStd, edgeDensity: measured.edgeDensity, legibilityScale: screen.legibilityScale, renderedTextPx: screen.renderedTextPx, captureFeature: screen.feature,
      ...(Number.isFinite(screen.emptyAreaRatio) ? { emptyAreaRatio: screen.emptyAreaRatio, emptyAreaCount: screen.emptyAreaCount, emptyAreas: screen.emptyAreas ?? [] } : {}), ...(screen.sourceRegion ? { sourceRegion: screen.sourceRegion } : {}), ...(screen.device ? { device: screen.device } : {}) };
  }
  const textZone = grow(plan.text.rect, 24);
  // Composição livre: o texto é medido pelo próprio renderizador livre (várias caixas, margem própria, sobreposições declaradas).
  evidence.text = textEvidence ?? {
    contrast: quality.textContrast, issues: quality.issues,
    coversProduct: protectedRects.some((area) => area.kind === "product" && intersection(textZone, area) / (area.w * area.h) > 0.35),
    marginOk: plan.text.rect.x >= MARGIN - 1 && plan.text.rect.x + plan.text.rect.w <= WIDTH - MARGIN + 1,
  };
  // Contrato de composição: o que era obrigatório × o que o renderizador desenhou (o gate reprova o que faltar).
  if (quality.contract?.required?.length) evidence.contract = { required: quality.contract.required, rendered: quality.contract.rendered };
  evidence.logo = logoCheck
    ? { ...logoCheck, warnings: quality.warnings }
    : { ok: logoContrast >= (request.logoConfig?.preserveWordmarkContrast === true ? 4.5 : 1.6), warnings: quality.warnings };
  const fingerprint = await fingerprintArt(jpeg, {
    archetype: structure?.archetype ?? composition?.appliedArchetype ?? request.composition?.archetype ?? fidelity.archetype ?? "ai_scene", textLayout: structure?.textLayout ?? plan.layout,
    productCount: request.composition?.products?.length ?? (evidence.product ? 1 : 0), ...(fidelity.seriesKey ? { seriesKey: fidelity.seriesKey } : {}),
  });
  evidence.variety = assessVariety(fingerprint, request.history ?? []);
  if (fidelity.aiReview) evidence.aiReview = fidelity.aiReview;
  if (fidelity.spec.mode === "conceptual" || fidelity.sceneReviewRequired === true) {
    evidence.scene = {
      reviewRequired: fidelity.sceneReviewRequired === true,
      review: fidelity.sceneReview,
      paletteIssue: strictBackground ? await evaluateSceneBackground(jpeg, { tone: strictBackground, colors: colors.map(({ hex }) => hex), protectedRects }) : undefined,
    };
  }
  // O veredito leva o SHA-256 da imagem avaliada: o backend só agenda exatamente esta imagem.
  const { sha256Hex } = await dist("application/creative-engine/publication-guard.js");
  const gate = { ...evaluateFidelityGate(fidelity.spec, evidence), imageSha256: sha256Hex(jpeg) };
  // Reprovada: a correção é decidida pelo motivo (nunca repetir a mesma solicitação).
  let revision;
  if (!gate.approved) {
    const { planRevision } = await dist("application/creative-engine/targeted-revision.js");
    const context = fidelity.revisionContext ?? {};
    revision = planRevision({ failures: gate.failures, operation: fidelity.operation, attempt: context.attempt ?? 1, maxAttempts: context.maxAttempts ?? 3, spentUsd: context.spentUsd ?? 0, budgetUsd: context.budgetUsd ?? 0, aiAttemptCostUsd: context.aiAttemptCostUsd ?? 0 });
  }
  return { gate, ...(revision ? { revision } : {}), fingerprint, ...(composition?.appliedArchetype ? { appliedArchetype: composition.appliedArchetype } : {}), evidence: { ...evidence, ...(screen ? { screenRect: screen.screenRect } : {}) } };
}

if (typeof request !== "undefined") {
  // eslint-disable-next-line no-undef
  console.log(JSON.stringify(await renderArt(request)));
}
