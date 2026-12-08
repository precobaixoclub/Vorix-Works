// ENQUADRAMENTO GENÉRICO DA IMAGEM GERADA (10/12/2026, prova CMKV-030 de 08/12). JavaScript puro do host, sem IA.
//
// A prova reprovou por um defeito do MOTOR, não do gerador: o GPT Image devolveu 1024×1536 (2:3) e o motor recortou às
// cegas o centro para 4:5 — saíram a 1ª linha do título e a chamada inteira. Agora, em ordem:
//   1. GERAR NA PROPORÇÃO CERTA DESDE A ORIGEM: a família GPT Image 2.x aceita tamanho livre (bordas múltiplas de 16,
//      proporção 1:3–3:1, 655.360–8.294.400 px — guia oficial de geração de imagem, lido em 08/12 e 10/12/2026). 4:5 nasce
//      em 1088×1360 e vira 1080×1350 só por redução (nada é cortado). O mesmo vale para 1:1, 9:16, 16:9, 3:4 e 1,91:1.
//   2. Provedor sem a proporção (ou que recusou o tamanho): o recorte é PLANEJADO pelo conteúdo — as caixas do texto
//      lido por OCR (e as áreas protegidas declaradas: rosto, produto) ficam dentro, com margem de segurança; o ponto de
//      atenção da imagem e a preferência do Diretor só desempatam. Nunca o centro às cegas.
//   3. Nenhum recorte preserva os elementos essenciais: o plano diz o que se perderia (crop_lossy) — a peça NÃO é
//      entregue em silêncio; o motor registra o defeito e a correção pede de novo no formato final. Nada de bordas,
//      faixas ou preenchimento artificial.

/** Tamanhos padrão do guia (aceitos por todo modelo GPT Image). */
export const STANDARD_SIZES = ["1024x1536", "1536x1024", "1024x1024"];

/** Regras de tamanho livre do guia oficial (bordas ×16, maior borda ≤ 3840, proporção 1:3–3:1, área 655.360–8.294.400). */
export function isValidCustomSize(width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width % 16 || height % 16) return false;
  if (width > 3840 || height > 3840) return false;
  const ratio = width / height;
  if (ratio < 1 / 3 || ratio > 3) return false;
  const pixels = width * height;
  return pixels >= 655_360 && pixels <= 8_294_400;
}

/**
 * Canvas EXATO por formato de publicação (múltiplos de 16, ~1,2–2,4 MP: o custo de saída cresce com a área, então não se
 * gera maior do que a publicação usa). Mesmos valores do catálogo da plataforma (src/shared/utils/gpt-image-models.ts).
 */
export const EXACT_CANVAS = Object.freeze({
  "4:5": [1088, 1360], "1:1": [1088, 1088], "9:16": [1152, 2048], "16:9": [2048, 1152],
  "3:4": [1056, 1408], "2:3": [1024, 1536], "3:2": [1536, 1024], "1.91:1": [1536, 800],
});

const ratioOf = (value) => {
  if (typeof value === "number") return value > 0 && Number.isFinite(value) ? value : undefined;
  const match = String(value ?? "").trim().match(/^(\d+(?:\.\d+)?)\s*[:x×/]\s*(\d+(?:\.\d+)?)$/);
  if (!match) return undefined;
  const ratio = Number(match[1]) / Number(match[2]);
  return ratio > 0 && Number.isFinite(ratio) ? ratio : undefined;
};

/**
 * Tamanho de geração para a proporção pedida ("4:5", 0.8, "1080x1350"…). `custom` = o modelo aceita tamanho livre.
 * Devolve { size, width, height, exact } — exact = a imagem já nasce na proporção pedida (nenhum corte depois).
 */
export function canvasFor(target, { custom = true } = {}) {
  const ratio = ratioOf(target) ?? 0.8;
  if (custom) {
    const known = Object.values(EXACT_CANVAS).find(([w, h]) => Math.abs(w / h / ratio - 1) <= 0.01);
    if (known) return { size: `${known[0]}x${known[1]}`, width: known[0], height: known[1], exact: true };
    if (ratio >= 1 / 3 && ratio <= 3) {
      let height = Math.round(Math.sqrt(1_500_000 / ratio) / 16) * 16;
      let width = Math.round((height * ratio) / 16) * 16;
      if (!isValidCustomSize(width, height)) { height = 1024; width = Math.max(16, Math.round((height * ratio) / 16) * 16); }
      if (isValidCustomSize(width, height)) return { size: `${width}x${height}`, width, height, exact: Math.abs(width / height / ratio - 1) <= 0.02 };
    }
  }
  // Sem tamanho livre: o padrão de mesma orientação (o enquadramento planejado faz o resto).
  const [width, height] = ratio > 1.2 ? [1536, 1024] : ratio < 0.84 ? [1024, 1536] : [1024, 1024];
  return { size: `${width}x${height}`, width, height, exact: Math.abs(width / height / ratio - 1) <= 0.01 };
}

/** Recusa do TAMANHO pela API (HTTP 400 sobre `size`): nenhuma imagem foi produzida — pode-se pedir no padrão. */
export function sizeRefused(error) {
  return Number(error?.status) === 400 && /\bsize\b|dimens|resolution|resolu[çc][ãa]o|width|height/i.test(String(error?.message ?? ""));
}

const KIND_WEIGHT = { text: 3, face: 3, product: 3, person: 2, key_object: 1, subject: 1 };

/**
 * PLANO DE ENQUADRAMENTO da imagem de origem (srcW×srcH) para a saída (outW×outH). `keep` = caixas que precisam ficar
 * (px da origem: { x, y, w, h, kind }); `prefer` = posição preferida do recorte no eixo cortado (0 = início, 1 = fim;
 * atenção da imagem ou preferência do Diretor); `margin` = área de segurança (fração da saída) em volta do essencial.
 * Devolve { mode: "resize" | "crop" | "crop_lossy", scale, scaledW, scaledH, left, top, axis, marginKept, lost, reason }.
 */
export function planFrame({ srcW, srcH, outW = 1080, outH = 1350, keep = [], prefer, margin = 0.035 }) {
  if (!(srcW > 0) || !(srcH > 0)) throw new Error("enquadramento: tamanho de origem inválido");
  const srcRatio = srcW / srcH, outRatio = outW / outH;
  if (Math.abs(srcRatio / outRatio - 1) <= 0.002) {
    return { mode: "resize", scale: outW / srcW, scaledW: outW, scaledH: outH, left: 0, top: 0, axis: null, marginKept: true, lost: [], reason: "a imagem já está na proporção final — só redução, nada é cortado" };
  }
  const scale = Math.max(outW / srcW, outH / srcH);
  const scaledW = Math.round(srcW * scale), scaledH = Math.round(srcH * scale);
  const axis = scaledH - outH > scaledW - outW ? "y" : "x";
  const span = axis === "y" ? outH : outW;
  const excess = Math.max(0, axis === "y" ? scaledH - outH : scaledW - outW);
  const boxes = (keep ?? []).filter((box) => [box?.x, box?.y, box?.w, box?.h].every(Number.isFinite) && box.w > 0 && box.h > 0)
    .map((box) => ({ ...box, start: (axis === "y" ? box.y : box.x) * scale, end: ((axis === "y" ? box.y + box.h : box.x + box.w)) * scale }));
  const preferred = Number.isFinite(prefer) ? Math.min(1, Math.max(0, prefer)) * excess : excess / 2;
  const otherOffset = axis === "y" ? Math.round((scaledW - outW) / 2) : Math.round((scaledH - outH) / 2);
  const result = (offset, extra) => {
    const at = Math.round(Math.min(excess, Math.max(0, offset)));
    return { scale, scaledW, scaledH, axis, left: axis === "x" ? at : otherOffset, top: axis === "y" ? at : otherOffset, ...extra };
  };
  if (!boxes.length) return result(preferred, { mode: "crop", marginKept: true, lost: [], reason: Number.isFinite(prefer) ? "nenhum elemento essencial localizado — recorte pela preferência medida/declarada" : "nenhum elemento essencial localizado — recorte central" });
  const minStart = Math.min(...boxes.map((box) => box.start)), maxEnd = Math.max(...boxes.map((box) => box.end));
  for (const [pad, marginKept] of [[margin * span, true], [0, false]]) {
    const lo = Math.max(0, maxEnd + pad - span), hi = Math.min(excess, minStart - pad);
    // Arredondado DENTRO da faixa viável (o pixel inteiro nunca empurra o texto para fora).
    if (lo <= hi + 0.5) return result(Math.ceil(lo) <= Math.floor(hi) ? Math.min(Math.floor(hi), Math.max(Math.ceil(lo), Math.round(preferred))) : Math.round((lo + hi) / 2), { mode: "crop", marginKept, lost: [], reason: marginKept ? "recorte planejado: todos os elementos essenciais dentro, com margem de segurança" : "recorte planejado: todos os elementos essenciais dentro, mas sem a margem de segurança inteira" });
  }
  // Nenhuma posição preserva tudo: a que mais preserva (peso por tipo), com o que se perderia — nunca entregue calada.
  const inside = (offset, box) => box.start >= offset - 0.5 && box.end <= offset + span + 0.5;
  const candidates = [0, excess, preferred, ...boxes.flatMap((box) => [box.start, box.end - span])].map((value) => Math.min(excess, Math.max(0, value)));
  let best = candidates[0], bestScore = -1;
  for (const offset of candidates) {
    const score = boxes.reduce((sum, box) => sum + (inside(offset, box) ? KIND_WEIGHT[box.kind] ?? 1 : 0), 0);
    if (score > bestScore + 1e-9 || (Math.abs(score - bestScore) < 1e-9 && Math.abs(offset - preferred) < Math.abs(best - preferred))) { best = offset; bestScore = score; }
  }
  const lost = boxes.filter((box) => !inside(best, box)).map(({ start, end, ...box }) => box);
  return result(best, { mode: "crop_lossy", marginKept: false, lost, reason: `nenhum recorte ${outW}×${outH} preserva todos os elementos essenciais (${lost.length} ficariam de fora)` });
}

/** Caixa da origem levada ao quadro final pelo plano (px do quadro; fora do quadro = recortada). */
export function mapToFrame(box, plan) {
  return { ...box, x: box.x * plan.scale - plan.left, y: box.y * plan.scale - plan.top, w: box.w * plan.scale, h: box.h * plan.scale };
}

const normWord = (text) => String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
/** Palavras (≥ 3 letras) do texto aprovado — só elas contam como TEXTO da peça (textura e estampa não). */
export function copyWords(copy = {}) {
  // + os textos complementares declarados (selo, chamada secundária): também são texto da peça — protegidos no enquadramento.
  const texts = [...["headline", "support", "cta"].map((key) => copy?.[key]), ...(Array.isArray(copy?.extras) ? copy.extras.map((item) => item?.text) : [])];
  return [...new Set(texts.flatMap((text) => String(text ?? "").split(/\s+/).map(normWord)).filter((word) => word.length >= 3))];
}
/** Caixas do OCR que são palavras do texto aprovado (tolerante a uma letra no fim), como `keep` do tipo "text". */
export function copyBoxes(boxes = [], copy = {}) {
  const words = copyWords(copy);
  if (!words.length) return [];
  const near = (seen, word) => seen === word || (word.length >= 5 && (seen.startsWith(word.slice(0, -1)) || word.startsWith(seen.slice(0, -1))) && Math.abs(seen.length - word.length) <= 1);
  return (boxes ?? []).filter((box) => words.some((word) => near(box.word, word))).map((box) => ({ x: box.x, y: box.y, w: box.w, h: box.h, kind: "text", word: box.word }));
}

/** Caixas do OCR das variantes (ampliadas/faixas, ver imgtool ocrprep) de volta às coordenadas da imagem lida. */
export function boxesFromVariants(variants = []) {
  return variants.flatMap(({ region, scale, boxes }) => (boxes ?? []).map((box) => ({ ...box, x: (region?.left ?? 0) + box.x / scale, y: (region?.top ?? 0) + box.y / scale, w: box.w / scale, h: box.h / scale })));
}

/** Texto encostado na borda do quadro final (dentro da margem de segurança). */
export function edgeCrowding(boxes = [], { width = 1080, height = 1350, margin = 0.025 } = {}) {
  const mx = margin * width, my = margin * height;
  return boxes.filter((box) => box.x < mx || box.y < my || box.x + box.w > width - mx || box.y + box.h > height - my);
}

const CORNERS = ["top_left", "top_right", "bottom_left", "bottom_right"];
/** Região do logo num canto (a mesma conta do imgtool: largura × 0,6 de altura, margem da borda). */
export function logoRegion(corner, { width = 230, margin = 54, frameW = 1080, frameH = 1350 } = {}) {
  const h = Math.round(width * 0.6);
  return { x: corner.endsWith("left") ? margin : frameW - margin - width, y: corner.startsWith("top") ? margin : frameH - margin - h, w: width, h };
}
/**
 * CANTO DO LOGO sem cobrir o texto (caixas do quadro final): o canto escolhido pelo Diretor quando está livre; senão o
 * primeiro canto livre; nenhum livre = o escolhido, com o choque registrado. Determinístico.
 */
export function chooseLogoCorner({ preferred, avoid = [], width = 230, margin = 54, frameW = 1080, frameH = 1350, pad = 12 } = {}) {
  const hits = (corner) => {
    const r = logoRegion(corner, { width, margin, frameW, frameH });
    return avoid.filter((box) => box.x < r.x + r.w + pad && box.x + box.w > r.x - pad && box.y < r.y + r.h + pad && box.y + box.h > r.y - pad);
  };
  const first = CORNERS.includes(preferred) ? preferred : "bottom_right";
  if (!hits(first).length) return { corner: first, moved: false, collision: [] };
  const free = CORNERS.find((corner) => corner !== first && !hits(corner).length);
  if (free) return { corner: free, moved: true, from: first, collision: [] };
  return { corner: first, moved: false, collision: hits(first).map((box) => box.word ?? box.kind ?? "elemento") };
}
