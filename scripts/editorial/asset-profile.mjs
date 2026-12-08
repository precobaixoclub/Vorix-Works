// INTELIGÊNCIA VISUAL DA BIBLIOTECA (08/12/2026). Cada material da marca ganha um PERFIL feito uma única vez:
//   - fatos TÉCNICOS determinísticos (dimensões, orientação, nitidez, brilho, cores, área vazia, impressão do conteúdo) —
//     calculados no contêiner da API (sharp + image-analysis/capture-quality já existentes);
//   - LEITURA do texto (OCR local Tesseract, já usado na revisão final): informações comerciais identificáveis;
//   - CLASSIFICAÇÃO SEMÂNTICA por um modelo econômico com visão (Claude Haiku do servidor, modo enxuto), em lote.
// Reanálise só quando o CONTEÚDO muda de verdade (impressão visual 24×30: um relógio/contador que muda não conta).
// Este arquivo é PURO (testado): esquema, pedido, normalização, resumo e seleção dos materiais relevantes.

export const PROFILE_VERSION = 1;
/** Diferença média (0–255) da impressão 24×30 acima da qual o material é reanalisado. */
export const PROFILE_CHANGE = 6;

/** Diferença média entre duas impressões (hex de 720 bytes); Infinity se ausentes ou de tamanhos diferentes. */
export function printDistance(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length || !a.length) return Infinity;
  let sum = 0;
  for (let i = 0; i < a.length; i += 2) sum += Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16));
  return sum / (a.length / 2);
}

/** Precisa (re)analisar? Sem perfil, versão antiga ou conteúdo mudou além do limiar. */
export function needsProfile(stored, current) {
  if (!stored) return "novo";
  if (Number(stored.version ?? 0) < PROFILE_VERSION) return "versao";
  return printDistance(stored.print, current.print) > PROFILE_CHANGE ? "mudou" : undefined;
}

/** Fatos técnicos derivados (puro): orientação, proporção, megapixels e quanto ampliar para cobrir 1080×1350. */
export function technicalFacts({ width, height, sharpness, brightness, colors = [], emptyAreaRatio, format, bytes }) {
  const w = Number(width) || 0, h = Number(height) || 0;
  if (!w || !h) return { width: w, height: h };
  const ratio = w / h;
  const orientation = ratio > 1.08 ? "horizontal" : ratio < 0.92 ? "vertical" : "quadrada";
  const gcd = (x, y) => (y ? gcd(y, x % y) : x);
  const g = gcd(w, h);
  const simple = `${w / g}:${h / g}`;
  const feedScale = Math.max(1080 / w, 1350 / h);
  return {
    width: w, height: h, orientation, aspect: simple.length <= 7 ? simple : ratio.toFixed(2),
    megapixels: Math.round((w * h) / 100_000) / 10,
    // Ampliação necessária para o arquivo inteiro cobrir a arte de feed (>1,6× perde nitidez — MAX_ASSET_UPSCALE).
    feedScale: Math.round(feedScale * 100) / 100,
    resolution: feedScale <= 1 ? "cobre o feed sem ampliar" : feedScale <= 1.6 ? "cobre o feed com ampliação leve" : "pequeno para ocupar o feed inteiro",
    ...(Number.isFinite(sharpness) ? { sharpness: Math.round(sharpness * 1000) / 1000 } : {}),
    ...(Number.isFinite(brightness) ? { brightness: Math.round(brightness) } : {}),
    ...(colors.length ? { colors: colors.slice(0, 4) } : {}),
    ...(Number.isFinite(emptyAreaRatio) ? { emptyAreaRatio: Math.round(emptyAreaRatio * 100) / 100 } : {}),
    ...(format ? { format } : {}), ...(Number.isFinite(bytes) ? { bytes } : {}),
  };
}

/** Informações comerciais identificáveis no texto lido (puro): preços, percentuais, telefones, sites, e-mails, perfis. */
export function commercialFacts(lines = []) {
  const text = lines.join("\n");
  const uniq = (list) => [...new Set(list.map((item) => item.trim()))].slice(0, 8);
  return {
    prices: uniq([...text.matchAll(/R\s?\$\s?\d{1,3}(?:\.\d{3})*(?:,\d{2})?/gi)].map((m) => m[0])),
    percents: uniq([...text.matchAll(/\b\d{1,3}(?:,\d+)?\s?%/g)].map((m) => m[0])),
    phones: uniq([...text.matchAll(/(?:\(?\d{2}\)?\s?)?9?\d{4}[-\s]?\d{4}\b/g)].map((m) => m[0]).filter((item) => item.replace(/\D/g, "").length >= 10)),
    urls: uniq([...text.matchAll(/\b(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|br|net|org|app|io)(?:\.br)?(?:\/[^\s]*)?/gi)].map((m) => m[0])),
    emails: uniq([...text.matchAll(/[\w.+-]+@[\w-]+\.[\w.]+/g)].map((m) => m[0])),
    handles: uniq([...text.matchAll(/(?:^|\s)@[a-z0-9._]{3,30}/gi)].map((m) => m[0])),
  };
}

/** Origem (pura, só do cadastro — nada inferido): tipo do material, endereço da captura, quem forneceu. */
export function originOf({ materialType, kind, tags = [], notes }) {
  const tag = (prefix) => tags.find((item) => String(item).startsWith(prefix))?.slice(prefix.length);
  const parts = [];
  if (/^screenshot_/.test(materialType ?? "")) parts.push(`captura real${tag("url:") ? ` de ${tag("url:")}` : ""}`);
  else if (/logo/.test(materialType ?? "") || kind === "logo") parts.push("logo cadastrado pela marca");
  else if (materialType) parts.push(`material cadastrado (${materialType})`);
  if (/demonstra[cç][aã]o/i.test(notes ?? "")) parts.push("ambiente de demonstração");
  return parts.join("; ") || "cadastrado na Biblioteca";
}

const str = { type: "string" };
const strList = { type: "array", items: str };
/** Esquema do lote (estrito). `ref` = A1, A2… na ordem das imagens anexadas. */
export const profileSchema = {
  type: "object", additionalProperties: false, required: ["assets"],
  properties: {
    assets: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        required: ["ref", "kind", "description", "peopleCount", "people", "objects", "products", "features", "environment", "framing", "quality", "qualityNotes", "adUses", "embeddedImages", "visibleBrands", "restrictionsSeen", "uncertain"],
        properties: {
          ref: str,
          kind: { type: "string", enum: ["captura_de_tela", "foto", "logo", "ilustracao", "grafico", "montagem", "outro"] },
          description: str, peopleCount: { type: "integer" }, people: str, objects: strList, products: strList, features: strList,
          environment: str, framing: str, quality: { type: "string", enum: ["alta", "media", "baixa"] }, qualityNotes: str,
          adUses: strList, embeddedImages: strList, visibleBrands: strList, restrictionsSeen: strList, uncertain: strList,
        },
      },
    },
  },
};

/** Pedido do lote (puro). `items` = [{ ref, name, materialType, notes }] na ordem das imagens. */
export function profilePrompt(items) {
  return [
    `Você cataloga materiais visuais de uma marca para uma agência de publicidade. Há ${items.length} imagem(ns) anexada(s), na ordem: ${items.map((item) => `${item.ref} = "${String(item.name ?? "").slice(0, 90)}"${item.materialType ? ` (${item.materialType})` : ""}`).join("; ")}.`,
    `Para CADA imagem, descreva SÓ o que é visível. Não invente: o que não der para ver com certeza vai em uncertain; campo sem conteúdo = "" ou [].`,
    `- kind; description (até 300 caracteres: o que a imagem mostra, de forma útil para escolher material de anúncio);`,
    `- peopleCount e people: quantas pessoas e como aparecem (papel aparente, roupa, ação, se o rosto é identificável) — NUNCA nome, idade exata, etnia, religião, saúde ou qualquer identificação pessoal;`,
    `- objects; products (produto ou serviço apresentado, como aparece); features (para tela de sistema/site: as funcionalidades que a tela DEMONSTRA, ex.: "contagem regressiva", "lista de presentes com Pix");`,
    `- environment (ambiente/cenário); framing (enquadramento: plano geral, close, tela inteira, trecho da tela, celular, computador);`,
    `- quality (alta/média/baixa) e qualityNotes (nitidez, luz, compressão, texto pequeno);`,
    `- adUses: como ela pode servir num anúncio (ex.: "prova da funcionalidade X", "fundo emocional", "detalhe do produto");`,
    `- embeddedImages: FOTOS ou imagens que aparecem DENTRO da imagem (ex.: "foto de casal de noivos na seção história"), cada uma com o que mostra — importante para saber o que uma captura contém;`,
    `- visibleBrands: logotipos/marcas visíveis (da própria marca ou de terceiros); restrictionsSeen: riscos de uso vistos (rosto identificável sem autorização conhecida, marca de terceiros, dado pessoal visível, texto ilegível, conteúdo de demonstração).`,
    `Os textos legíveis já são lidos por OCR à parte: não transcreva a tela inteira.`,
    `Responda o JSON com "assets" na mesma ordem (ref A1, A2…). Português do Brasil.`,
  ].join("\n");
}

const clip = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const clipList = (value, max = 8, len = 120) => (Array.isArray(value) ? value : []).map((item) => clip(item, len)).filter(Boolean).slice(0, max);
/** Normaliza a resposta de UM material (puro): limites de tamanho, sem campos estranhos. */
export function normalizeSemantic(raw) {
  if (!raw || typeof raw !== "object") return undefined;
  return {
    kind: clip(raw.kind, 30) || "outro", description: clip(raw.description, 320),
    peopleCount: Number.isInteger(raw.peopleCount) && raw.peopleCount >= 0 ? Math.min(raw.peopleCount, 99) : 0, people: clip(raw.people, 220),
    objects: clipList(raw.objects), products: clipList(raw.products), features: clipList(raw.features), environment: clip(raw.environment, 160),
    framing: clip(raw.framing, 120), quality: ["alta", "media", "baixa"].includes(raw.quality) ? raw.quality : "media", qualityNotes: clip(raw.qualityNotes, 200),
    adUses: clipList(raw.adUses, 6), embeddedImages: clipList(raw.embeddedImages, 6, 160), visibleBrands: clipList(raw.visibleBrands, 6, 60),
    restrictionsSeen: clipList(raw.restrictionsSeen, 6, 160), uncertain: clipList(raw.uncertain, 6, 160),
  };
}

/**
 * RESUMO para os pedidos (puro): uma linha curta com o que o material MOSTRA — descrição, pessoas, fotos internas,
 * funcionalidades, orientação/resolução e restrições. É isto que vai ao Diretor, ao designer, à viabilidade e à refação.
 */
export function profileSummary(profile, max = 360) {
  if (!profile) return "";
  const s = profile.semantic ?? {};
  const t = profile.technical ?? {};
  const parts = [
    s.description,
    s.peopleCount ? `pessoas: ${s.people || s.peopleCount}` : "",
    s.embeddedImages?.length ? `imagens dentro: ${s.embeddedImages.join("; ")}` : "",
    s.features?.length ? `demonstra: ${s.features.slice(0, 4).join(", ")}` : "",
    t.width ? `${t.width}×${t.height} ${t.orientation ?? ""}`.trim() : "",
    s.restrictionsSeen?.length ? `atenção: ${s.restrictionsSeen.slice(0, 2).join("; ")}` : "",
  ].filter(Boolean);
  return clip(parts.join(" · "), max);
}

const words = (text) => new Set(String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 3));
/** Texto pesquisável de um material (nome, etiquetas, instruções e o perfil). */
export const searchableText = (item) => {
  const semantic = item.profile?.semantic ?? item.semantic;
  return [item.name, (item.tags ?? []).join(" "), item.notes, item.seen, item.profile ? profileSummary(item.profile, 2000) : "",
    ...(semantic ? [semantic.objects, semantic.products, semantic.features, semantic.adUses, semantic.embeddedImages, semantic.environment].flat() : [])].filter(Boolean).join(" ");
};

/**
 * MATERIAIS RELEVANTES (puro): a pauta/o motivo escolhem os materiais — não a Biblioteca inteira em toda chamada.
 * Ordena pelas palavras em comum com o perfil (o logo vem sempre); devolve { relevant, others }.
 */
export function relevantAssets(items, focusText, max = 12) {
  const focus = words(focusText);
  const scored = (items ?? []).map((item, index) => ({ item, index, score: [...words(searchableText(item))].filter((word) => focus.has(word)).length + (/logo/i.test(`${item.type ?? ""} ${item.kind ?? ""}`) ? 0.5 : 0) }));
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return { relevant: scored.slice(0, max).map((entry) => entry.item), others: scored.slice(max).map((entry) => entry.item) };
}
