import { producerInstruction } from "./plan-editorial-creative.js";

/**
 * TEXTO PUBLICITÁRIO DA PEÇA (07/12/2026). Prova VWX-028: a arte saiu com a "mensagem central" do Bolsão como título —
 * "Apresente o catálogo e configure o canal de contato adequado." —, que é a informação a comunicar, escrita como
 * instrução de implantação, não um anúncio. Agora o Diretor (na MESMA chamada em que concebe o conceito) redige o
 * título, o apoio e, opcionalmente, um refinamento da legenda; aqui o código confere, sem IA:
 * - nada de número, preço, percentual, prazo ou promessa ("garantido", "100%") que não esteja na pauta ou nos fatos;
 * - nada de URL/endereço quando a regra da marca não permite (a legenda original da pauta é a referência);
 * - título não pode ser orientação de produção ("Mostre…", "Registre a tela…") nem longo demais para a arte;
 * - o que não passa é descartado campo a campo (vale o texto da pauta) e o motivo fica registrado.
 * Genérico: nenhuma frase fixa, nenhum tratamento por marca.
 */
export type AdvertisingCopy = {
  headline?: string;
  support?: string;
  /** Refinamento proposto da legenda (só é usado quando a marca autoriza — ver VORIX_CAPTION_REFINE no piloto). */
  caption?: string;
  /** Pauta em camadas: a CHAMADA escrita pelo Diretor (o destino é da pauta; texto literal só quando o cliente exige). */
  cta?: string;
  rationale?: string;
  /** Campos descartados e por quê (auditoria). */
  rejected: Array<{ field: "headline" | "support" | "caption" | "cta"; reason: string }>;
};

export const advertisingCopySchema = {
  type: "object", additionalProperties: false, required: ["headline", "support", "caption", "rationale"],
  properties: { headline: { type: "string" }, support: { type: "string" }, caption: { type: "string" }, rationale: { type: "string" } },
} as const;

/** Pauta em camadas: + a chamada (cta). */
export const advertisingCopyWithCtaSchema = {
  type: "object", additionalProperties: false, required: ["headline", "support", "cta", "caption", "rationale"],
  properties: { headline: { type: "string" }, support: { type: "string" }, cta: { type: "string" }, caption: { type: "string" }, rationale: { type: "string" } },
} as const;

/**
 * Linhas do pedido ao Diretor sobre o texto da peça. `cta` (pauta em camadas): o destino é obrigatório, a frase é dele,
 * salvo texto literal exigido pelo cliente.
 */
export function copyBriefLines(input: { slides: number; keyMessage?: string; caption?: string; cta?: { destination: string; literal?: string; suggestion?: string } }): string[] {
  const single = input.slides <= 1;
  const ctaLine = input.cta
    ? (input.cta.literal
      ? `A chamada (cta) é exigida literalmente pelo cliente: devolva exatamente "${input.cta.literal}".`
      : `cta = a chamada do anúncio escrita por você (até 60 caracteres), levando a ${input.cta.destination}${input.cta.suggestion ? ` — a da pauta ("${input.cta.suggestion}") é só sugestão` : ""}; sem URL nem endereço.`)
    : "A chamada (CTA) da pauta continua a mesma.";
  return [
    `TEXTO DA PEÇA (em copy): a "Mensagem" da pauta${input.keyMessage ? ` ("${input.keyMessage.slice(0, 200)}")` : ""} é O QUE a peça precisa comunicar, não o texto pronto — pode estar escrita como instrução interna. ${single
      ? `Escreva para o conceito escolhido: headline = título do anúncio (até ~9 palavras, no máximo 70 caracteres), falando com o público da pauta sobre o benefício dele, no tom da marca, coerente com o conceito e com a imagem; support = uma linha de apoio opcional (até 110 caracteres, "" se o título basta). ${ctaLine}`
      : `Carrossel: o texto dos slides é o da pauta — headline e support ficam "".`}`,
    // LEGENDA ORIGINAL (07/12/2026): o Diretor era instruído a refinar a legenda sem nunca vê-la.
    ...(input.caption?.trim() ? [`LEGENDA ORIGINAL DA PAUTA (base para o refinamento): "${input.caption.trim().slice(0, 1200)}"`] : []),
    `caption = a legenda da pauta refinada para publicidade, SÓ se houver ganho real (mesmo conteúdo e intenção, mesma chamada; "" para manter a original). Nunca acrescente URL/endereço se a legenda original não tem, nem benefício, função, número, preço, prazo ou promessa que não estejam na pauta ou nos fatos comprovados. rationale = por que esse texto vende para este público.`,
  ];
}

const norm = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const URL_RE = /\bhttps?:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:com|com\.br|br|net|org|io|app|site|store|shop)\b/i;
/** Números, preços, percentuais e prazos — conferidos contra o texto-fonte (pauta + fatos). */
const NUMBER_RE = /(?:r\$\s?)?\d+(?:[.,]\d+)*\s?(?:%|x\b|vezes\b|dias?\b|horas?\b|min(?:utos)?\b|reais\b)?/gi;
/**
 * FIDELIDADE COMERCIAL POR SENTIDO (07/12/2026, prova RA-NOVA-2026-038): a promessa era conferida pela PALAVRA — o objetivo
 * da pauta dizia "criação gratuita" e o Diretor escreveu "Criem grátis": o apoio e a chamada foram descartados ("promessa
 * 'gratis' não está na pauta"), enquanto a legenda, com "gratuita", passou. Agora cada promessa pertence a uma FAMÍLIA de
 * mesmo sentido; ela pode aparecer quando a fonte (pauta + fatos verificados) afirma QUALQUER forma da mesma família.
 * Continua proibido o que a fonte não diz (nenhuma família nova é liberada por equivalência).
 */
const PROMISE_FAMILIES: Array<{ name: string; re: RegExp }> = [
  { name: "gratuidade", re: /\b(gratis|gratuit\w*|sem custo\w*|custo zero|de graca|sem pagar nada|nao paga(?:m)? nada)\b/g },
  { name: "garantia", re: /\b(garantid\w*|garante\w*|garantia\w*)\b/g },
  { name: "totalidade", re: /\b100\s?%/g },
  { name: "liderança", re: /\b(o melhor do (?:brasil|mercado)|lider\w* de mercado|numero 1 do (?:brasil|mercado))\b/g },
  { name: "resultado", re: /\b(resultado certo|resultado garantido|aumente suas vendas em)\b/g },
];

/** Afirmação sem respaldo na fonte (número, preço, prazo, promessa, URL…) — usada também nos rótulos da composição livre. */
export const unsupportedClaim = (text: string, source: string): string | undefined => unsupported(text, source);

/** Famílias de promessa que a FONTE afirma (pauta + fatos verificados): o que o texto pode dizer com qualquer palavra da família. */
export function supportedPromiseFamilies(source: string): string[] {
  const src = norm(source);
  return PROMISE_FAMILIES.filter((family) => (src.match(family.re) ?? []).length > 0).map((family) => family.name);
}

function unsupported(text: string, source: string): string | undefined {
  const src = norm(source);
  for (const match of norm(text).matchAll(NUMBER_RE)) {
    const token = match[0].replace(/\s+/g, " ").trim();
    if (token && /\d/.test(token) && !src.includes(token.replace(/^r\$\s?/, ""))) return `número/preço/prazo "${match[0].trim()}" não está na pauta nem nos fatos`;
  }
  const allowed = new Set(supportedPromiseFamilies(source));
  for (const family of PROMISE_FAMILIES) {
    const found = norm(text).match(family.re);
    if (found?.length && !allowed.has(family.name)) return `promessa "${found[0]}" (${family.name}) não está na pauta nem nos fatos verificados`;
  }
  return undefined;
}

/**
 * Confere o texto proposto. `source` = todo o texto da pauta + fatos comprovados (o que pode ser dito);
 * `originalCaption` = legenda da pauta (regra de URL); `allowUrl` = a marca permite endereço na legenda.
 */
export function sanitizeAdvertisingCopy(raw: unknown, ctx: { source: string; originalCaption?: string; allowUrl?: boolean; slides?: number }): AdvertisingCopy | undefined {
  const value = raw as Record<string, unknown> | undefined;
  if (!value || typeof value !== "object") return undefined;
  const rejected: AdvertisingCopy["rejected"] = [];
  const clean = (input: unknown, max: number) => String(input ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const allowUrl = ctx.allowUrl ?? URL_RE.test(ctx.originalCaption ?? "");
  const check = (field: "headline" | "support" | "caption" | "cta", text: string, limit: number) => {
    if (!text) return undefined;
    if (text.length > limit) { rejected.push({ field, reason: `longo demais (${text.length} > ${limit} caracteres)` }); return undefined; }
    if (!allowUrl && URL_RE.test(text)) { rejected.push({ field, reason: "contém URL/endereço, proibido pela regra da marca" }); return undefined; }
    const claim = unsupported(text, ctx.source);
    if (claim) { rejected.push({ field, reason: claim }); return undefined; }
    if (field !== "caption" && producerInstruction(text)) { rejected.push({ field, reason: "é orientação de produção, não texto para o público" }); return undefined; }
    return text;
  };
  const single = (ctx.slides ?? 1) <= 1;
  const headline = single ? check("headline", clean(value.headline, 200), 70) : undefined;
  // Apoio sem título não vale (a peça ficaria com o título da pauta e um apoio escrito para outro título).
  const support = headline ? check("support", clean(value.support, 300), 110) : undefined;
  // Chamada (pauta em camadas): mesmas travas do título — sem URL, sem promessa/número fora da fonte, não é orientação de produção.
  const cta = single && typeof value.cta === "string" ? check("cta", clean(value.cta, 200), 60) : undefined;
  const captionText = clean(value.caption, 2600);
  const caption = captionText && norm(captionText) !== norm(ctx.originalCaption ?? "") ? check("caption", captionText, 2200) : undefined;
  return { ...(headline ? { headline } : {}), ...(support ? { support } : {}), ...(cta ? { cta } : {}), ...(caption ? { caption } : {}), ...(clean(value.rationale, 300) ? { rationale: clean(value.rationale, 300) } : {}), rejected };
}
