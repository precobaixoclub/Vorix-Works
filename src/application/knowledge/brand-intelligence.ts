/**
 * INTELIGÊNCIA PUBLICITÁRIA DA MARCA — uma leitura única do que a empresa REALMENTE cadastrou (Clara + perfil visual +
 * catálogo + materiais), item a item, com o estado de cada informação:
 *   confirmado = escrito/aprovado por uma pessoa da empresa (fonte citada);
 *   hipotese   = sugerido pela IA a partir de evidências, AINDA NÃO aprovado (nunca afirmado como fato na peça);
 *   ausente    = não existe em lugar nenhum.
 * Nada é inventado: a sugestão só passa se cada evidência citada existir literalmente nas fontes fornecidas, e números
 * só se aparecerem nelas. Gravar uma sugestão como dado real é sempre uma ação humana (fora deste módulo).
 */
import type { AudienceContext, BrandContext, BusinessContext, CompetitionContext, IdentityContext, LearningContext, MarketingContext, PlaybookContext, ProductContext } from "./clara.types.js";

export const INTEL_KEYS = ["posicionamento", "publico", "diferenciais", "proposta_valor", "personalidade", "tom", "argumentos", "emocoes", "estilos_audiovisuais", "narracao", "referencias", "canais", "ctas", "materiais", "restricoes", "aprendizados"] as const;
export type IntelKey = (typeof INTEL_KEYS)[number];
export const INTEL_LABELS: Record<IntelKey, string> = {
  posicionamento: "Posicionamento", publico: "Público-alvo", diferenciais: "Diferenciais reais", proposta_valor: "Proposta de valor",
  personalidade: "Personalidade", tom: "Tom de comunicação", argumentos: "Argumentos comerciais", emocoes: "Emoções desejadas",
  estilos_audiovisuais: "Estilos audiovisuais", narracao: "Preferências de narração", referencias: "Referências criativas",
  canais: "Canais comerciais", ctas: "Chamadas para ação", materiais: "Materiais disponíveis", restricoes: "Restrições", aprendizados: "Aprendizados de campanhas",
};
/** Onde cada item mora (campo existente reaproveitado; os 4 novos são opcionais em BrandContext). */
export const INTEL_HOME: Record<IntelKey, string> = {
  posicionamento: "BrandContext.positioning", publico: "AudienceContext.targetAudience/personas", diferenciais: "ProductContext.differentiators + CompetitionContext.clientDifferentiators",
  proposta_valor: "BrandContext.promise", personalidade: "BrandContext.personality", tom: "BrandContext.toneOfVoice/communicationStyle/audienceAddressForm",
  argumentos: "ProductContext.salesArguments/competitiveAdvantages", emocoes: "BrandContext.desiredEmotions (novo)", estilos_audiovisuais: "BrandContext.audiovisualStyles (novo) + perfil visual",
  narracao: "BrandContext.narration (novo)", referencias: "IdentityContext.visualReferences", canais: "BrandContext.salesChannels (novo) + importantLinks",
  ctas: "BrandContext.preferredCtas + MarketingContext.preferredCtas", materiais: "Biblioteca de materiais (derivado)", restricoes: "BrandContext.forbiddenWords + perfil visual + PlaybookContext.brandRules",
  aprendizados: "LearningContext + PlaybookContext.rejectedCampaigns",
};

export type IntelStatus = "confirmado" | "hipotese" | "ausente";
export type IntelItem = { key: IntelKey; label: string; status: IntelStatus; value: string[]; source?: string; evidence?: { source: string; excerpt: string }[] };
export type BrandIntelligence = { brandName: string; items: IntelItem[]; confirmed: number; hypotheses: number; missing: IntelKey[] };

export type BrandSources = {
  brandName: string;
  brand?: Partial<BrandContext>; business?: Partial<BusinessContext>; audience?: Partial<AudienceContext>; products?: Partial<ProductContext>[];
  marketing?: Partial<MarketingContext>; playbook?: Partial<PlaybookContext>; learning?: Partial<LearningContext>; competition?: Partial<CompetitionContext>; identity?: Partial<IdentityContext>;
  /** Perfil visual estruturado (brand_visual_profiles.identity) — só o que é texto de marca. */
  visual?: { notes?: string; forbiddenPatterns?: string[]; imageStyles?: string[]; style?: { primary?: string; traits?: string[] } };
  /** Resumo da biblioteca/catálogo (contagem por tipo, produto, preço cadastrado) — derivado, sempre "confirmado". */
  materials?: string[];
  /** Sugestões já verificadas (checkSuggestions) — entram como HIPÓTESE, nunca como confirmado. */
  suggestions?: readonly BrandSuggestion[];
};

const list = (...xs: (string | string[] | undefined | null)[]): string[] => [...new Set(xs.flat().filter((x): x is string => typeof x === "string" && x.trim().length > 0).map((x) => x.trim()))];

export function brandIntelligence(src: BrandSources): BrandIntelligence {
  const b = src.brand ?? {}, prods = src.products ?? [];
  const confirmed: Partial<Record<IntelKey, { value: string[]; source: string }>> = {};
  const put = (k: IntelKey, value: string[], source: string) => { if (value.length) confirmed[k] = { value, source }; };
  put("posicionamento", list(b.positioning), "Perfil da Marca · Posicionamento");
  put("publico", list(src.audience?.targetAudience, (src.audience?.personas ?? []).map((p) => `${p.name}: ${p.description}`)), "Perfil da Marca · Público-alvo");
  put("diferenciais", list(prods.flatMap((p) => p.differentiators ?? []), src.competition?.clientDifferentiators), "Perfil da Marca · Diferenciais");
  put("proposta_valor", list(b.promise), "Clara · BrandContext.promise");
  put("personalidade", list(b.personality, b.archetypes), "Clara · BrandContext.personality");
  put("tom", list(b.toneOfVoice, b.communicationStyle, b.audienceAddressForm ? `tratamento: ${b.audienceAddressForm}` : undefined), "Perfil da Marca · Tom de voz");
  put("argumentos", list(prods.flatMap((p) => [...(p.salesArguments ?? []), ...(p.competitiveAdvantages ?? [])])), "Clara · ProductContext.salesArguments");
  put("emocoes", list(b.desiredEmotions), "Clara · BrandContext.desiredEmotions");
  put("estilos_audiovisuais", list(b.audiovisualStyles, (src.visual?.imageStyles ?? []).map((x) => x.toLowerCase().replace(/_/g, " "))), "Perfil visual · estilos de imagem");
  put("narracao", list((b.narration?.pronunciations ?? []).map((p) => `${p.term} → "${p.say}"`), b.narration?.voice ? `voz: ${b.narration.voice}` : undefined, b.narration?.delivery ? `entrega: ${b.narration.delivery}` : undefined, (b.narration?.avoid ?? []).map((x) => `evitar: ${x}`)), "Clara · BrandContext.narration");
  put("referencias", list(src.identity?.visualReferences), "Clara · IdentityContext.visualReferences");
  put("canais", list((b.salesChannels ?? []).map((c) => `${c.name}${c.url ? ` (${c.url})` : ""}${c.action ? `: ${c.action}` : ""}`), b.importantLinks), "Clara · canais/links");
  put("ctas", list(b.preferredCtas, src.marketing?.preferredCtas), "Clara · CTAs preferidos");
  put("materiais", list(src.materials), "Biblioteca e catálogo (derivado)");
  put("restricoes", list(b.forbiddenWords, (src.visual?.forbiddenPatterns ?? []).map((x) => x.toLowerCase().replace(/^no_/, "sem ").replace(/_/g, " ")), src.playbook?.brandRules), "Perfil visual · proibições + regras");
  put("aprendizados", list(src.learning?.recurringPatterns, src.playbook?.rejectedCampaigns?.map((x) => `reprovado: ${x}`), src.learning?.futureRecommendations), "Clara · aprendizados");
  const sugg = new Map<IntelKey, BrandSuggestion[]>();
  for (const s of src.suggestions ?? []) sugg.set(s.key, [...(sugg.get(s.key) ?? []), s]);
  const items: IntelItem[] = INTEL_KEYS.map((key) => {
    const c = confirmed[key];
    if (c) return { key, label: INTEL_LABELS[key], status: "confirmado", value: c.value, source: c.source };
    const h = sugg.get(key);
    if (h?.length) return { key, label: INTEL_LABELS[key], status: "hipotese", value: h.map((x) => x.value), evidence: h.flatMap((x) => x.evidence) };
    return { key, label: INTEL_LABELS[key], status: "ausente", value: [] };
  });
  return { brandName: src.brandName, items, confirmed: items.filter((i) => i.status === "confirmado").length, hypotheses: items.filter((i) => i.status === "hipotese").length, missing: items.filter((i) => i.status === "ausente").map((i) => i.key) };
}

/** Texto para o prompt criativo: confirmado como fato; hipótese marcada para NÃO ser afirmada; ausente declarado. */
export function intelligenceForPrompt(bi: BrandIntelligence, maxPerItem = 700): string {
  const cut = (t: string) => (t.length > maxPerItem ? `${t.slice(0, maxPerItem - 1)}…` : t);
  return bi.items.map((i) => i.status === "confirmado" ? `${i.label} [CONFIRMADO pela empresa]: ${cut(i.value.join(" | "))}`
    : i.status === "hipotese" ? `${i.label} [HIPÓTESE, não aprovada — pode orientar a ideia, nunca vira afirmação na peça]: ${cut(i.value.join(" | "))}`
    : `${i.label}: NÃO CADASTRADO`).join("\n");
}

/**
 * Perfil visual (brand_visual_profiles) + Perfil da Marca em texto (Clara, via resolveBrandProfile). Achado 01/12/2026:
 * o piloto só lia o perfil visual, que NÃO tem posicionamento/público/tom — o texto cadastrado pela empresa nunca chegava
 * às artes nem aos vídeos. O perfil visual prevalece no que ele tiver; o texto preenche o resto (cortado para o prompt).
 */
export function mergeBrandText<T extends Record<string, unknown>>(identity: T | undefined, text: { positioning?: string; targetAudience?: string; toneOfVoice?: string; businessDescription?: string; differentiators?: string[]; productsOrServices?: string[] } | undefined, max = 1200): T & Record<string, unknown> {
  const id = (identity ?? {}) as T & Record<string, unknown>;
  if (!text) return id;
  const cut = (t?: string) => (t && t.trim() ? (t.length > max ? `${t.slice(0, max - 1)}…` : t.trim()) : undefined);
  const pick = (k: string, v: unknown) => (id[k] === undefined || id[k] === "" ? (v === undefined ? {} : { [k]: v }) : {});
  return {
    ...id,
    ...pick("positioning", cut(text.positioning)), ...pick("targetAudience", cut(text.targetAudience)), ...pick("toneOfVoice", cut(text.toneOfVoice)),
    ...pick("businessDescription", cut(text.businessDescription)),
    ...pick("differentiators", text.differentiators?.length ? text.differentiators.slice(0, 20).map((d) => d.slice(0, 200)) : undefined),
    ...pick("productsOrServices", text.productsOrServices?.length ? text.productsOrServices.slice(0, 20) : undefined),
  };
}

// ---------------------------------------------------------------------------------------------- sugestões (IA) com evidência
export type EvidenceSource = { id: string; text: string };
export type BrandSuggestion = { key: IntelKey; value: string; evidence: { source: string; excerpt: string }[]; confidence: "alta" | "media" | "baixa"; note: string };
const str = { type: "string" } as const;
export const suggestionSchema = {
  type: "object", additionalProperties: false, required: ["suggestions"],
  properties: { suggestions: { type: "array", maxItems: 24, items: { type: "object", additionalProperties: false, required: ["key", "value", "evidence", "confidence", "note"], properties: {
    key: { type: "string", enum: [...INTEL_KEYS] }, value: str, confidence: { type: "string", enum: ["alta", "media", "baixa"] }, note: str,
    evidence: { type: "array", minItems: 1, maxItems: 4, items: { type: "object", additionalProperties: false, required: ["source", "excerpt"], properties: { source: str, excerpt: str } } },
  } } } },
} as const;

export function suggestionPrompt(bi: BrandIntelligence, sources: readonly EvidenceSource[]): string {
  const gaps = bi.items.filter((i) => i.status !== "confirmado").map((i) => `${i.key} (${i.label})`);
  return `Você é planejador(a) de uma agência publicitária. Ajude a empresa ${bi.brandName} a completar o Perfil da Marca, SEM INVENTAR.
ITENS A SUGERIR (só estes): ${gaps.join(", ")}. Também pode sugerir para itens confirmados quando houver algo ESPECÍFICO e acionável que o texto cadastrado não diz (marque na note "complemento").
FONTES (únicas permitidas; cite pelo id e copie o trecho LITERAL que sustenta a sugestão):
${sources.map((s) => `[${s.id}] ${s.text}`).join("\n")}
REGRAS: cada sugestão precisa de evidência literal; nunca invente público, diferencial, condição comercial, prazo, preço, número ou característica de produto; se a fonte não sustenta, NÃO sugira (deixe ausente). Diferencial é o que a marca faz de forma verificável, não adjetivo. "confidence" baixa quando é dedução. "note": por que isto ajuda a criar campanhas melhores. Responda só o JSON.`;
}

const fold = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const numbers = (t: string) => (t.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => String(Number.parseFloat(n.replace(",", "."))));

/** Verifica cada sugestão contra as fontes: evidência literal, fonte existente, números presentes nas fontes. */
export function checkSuggestions(out: { suggestions: BrandSuggestion[] }, sources: readonly EvidenceSource[]): { accepted: BrandSuggestion[]; rejected: { suggestion: BrandSuggestion; why: string }[] } {
  const byId = new Map(sources.map((s) => [s.id, fold(s.text)]));
  const allNums = new Set(sources.flatMap((s) => numbers(s.text)));
  const accepted: BrandSuggestion[] = [], rejected: { suggestion: BrandSuggestion; why: string }[] = [];
  for (const sg of out.suggestions ?? []) {
    const bad = sg.evidence.find((e) => { const t = byId.get(e.source.replace(/[[\]]/g, "")); return !t || fold(e.excerpt).length < 8 || !t.includes(fold(e.excerpt).replace(/[…]+$/, "").replace(/\.\.\.$/, "")); });
    if (bad) { rejected.push({ suggestion: sg, why: `evidência não encontrada na fonte ${bad.source}: "${bad.excerpt.slice(0, 80)}"` }); continue; }
    const loose = numbers(sg.value).filter((n) => !allNums.has(n));
    if (loose.length) { rejected.push({ suggestion: sg, why: `número sem fonte: ${loose.join(", ")}` }); continue; }
    accepted.push(sg);
  }
  return { accepted, rejected };
}
