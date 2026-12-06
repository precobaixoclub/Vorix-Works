import { buildCreativeSpec, buildImageInstruction, COMPOSITION_ARCHETYPES, type CreativeSpec } from "./creative-spec.js";
import { captureFeatureScore, classifyReference, resolveReferencesForMode, type BusinessKind, type ClassifiedReference, type ReferenceCandidate, type ResolvedReferences } from "./reference-roles.js";
import { classifyVisualIntent, ideaCoreText, ideaText, type SoftwareFeature, type VisualIntentDecision, type VisualMode } from "./visual-intent.js";
import type { VisualFingerprint } from "./visual-variety.js";
import type { MemoryPlanRules } from "./creative-memory.js";

/**
 * Plano criativo de uma pauta do Bolsão — a etapa que faltava entre "ideia selecionada" e "chamada
 * ao gerador". Junta tudo o que decide a fidelidade, numa função pura (o I/O fica com quem chama):
 *
 * 1. classifica cada material (catálogo, Biblioteca da marca, anexos da pauta) por papel;
 * 2. decide o modo (produto físico, software, conceitual) da PAUTA;
 * 3. completa a referência que falta quando há uma escolha segura (captura da funcionalidade na
 *    Biblioteca; produto autorizado para uso editorial, em rodízio) — sempre registrada;
 * 4. resolve o que é transmitido ao modelo, o que fica de fora e o que bloqueia;
 * 5. monta as telas (imagem única ou carrossel) e a especificação de cada uma, variando a
 *    composição entre as telas e em relação às peças recentes.
 */

export type EditorialIdeaForPlan = {
  id: string;
  externalId?: string;
  title: string;
  format: "single_image" | "carousel" | string;
  category?: string;
  approach?: string;
  commercialObjective?: string;
  targetAudience?: string;
  concept?: string;
  keyMessage: string;
  visualDirection?: string;
  creativePrompt?: string;
  cta?: string;
  carouselScript?: ReadonlyArray<{ headline: string; body?: string }>;
};

export type PlanScreen = { headline: string; body?: string; cta?: string };

/**
 * Produto do catálogo disponível para a peça (fotos por variante). `themes`: do que a estampa fala
 * (palavras sem acento; terminadas em "*" valem como prefixo) e os temas de ocasião (`fitness`, `praia`, `inverno`, `western`, `natal`).
 */
export type CatalogProductForPlan = { code: string; themes?: readonly string[]; photos: ReadonlyArray<{ id: string; variantLabel: string; siteCaptureScore?: number; photoKind?: "studio" | "scene" }> };

/**
 * Ocasiões que, quando a pauta fala delas, exigem uma peça daquele tema. Produção (26/11/2026): a pauta
 * "Seu treino, seu estilo" saiu com a camiseta de coração — o rodízio não olhava o assunto da pauta.
 */
export const PRODUCT_THEME_DEMANDS: ReadonlyArray<{ theme: string; label: string; pattern: RegExp }> = [
  { theme: "fitness", label: "academia/treino", pattern: /\b(treino\w*|treinar|academia\w*|malha(?:r|cao|ndo)|musculac\w*|fitness|crossfit|atleta\w*|gym|workout|esportiv\w*)\b/ },
  { theme: "praia", label: "praia", pattern: /\b(praia\w*|pe na areia|litoral|piscina)\b/ },
  { theme: "inverno", label: "frio/inverno", pattern: /\b(inverno|frio|moletom|casaco\w*)\b/ },
  { theme: "western", label: "estilo western/country", pattern: /\b(western|texas|cowboy\w*|cowgirl\w*|country|rodeio\w*|faroeste|velho oeste|o oeste)\b/ },
  { theme: "natal", label: "Natal", pattern: /\b(natal|natalin\w*|papai noel|noel|ceia)\b/ },
];

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const themePattern = (theme: string) => new RegExp(theme.endsWith("*") ? `\\b${escapeRegExp(theme.slice(0, -1))}\\w*` : `\\b${escapeRegExp(theme)}\\b`);

/** Ocasiões que a pauta pede (ver PRODUCT_THEME_DEMANDS). */
export function themeDemands(text: string): Array<{ theme: string; label: string }> {
  return PRODUCT_THEME_DEMANDS.filter((demand) => demand.pattern.test(text)).map(({ theme, label }) => ({ theme, label }));
}

/** Temas da peça que aparecem no texto da pauta. */
export function matchedProductThemes(themes: readonly string[] | undefined, text: string): string[] {
  return (themes ?? []).filter((theme) => !PRODUCT_THEME_DEMANDS.some((demand) => demand.theme === theme) && themePattern(theme).test(text));
}

/**
 * Ordena as peças para a pauta: só as que atendem à ocasião pedida (academia, praia…); entre elas, a que
 * mais fala do assunto da pauta primeiro; empate mantém a ordem recebida (rodízio). Peça de ocasião
 * (camiseta de academia, de praia, de Natal…) só entra em pauta daquela ocasião — nunca no rodízio geral.
 */
export function rankProductsForIdea<T extends { themes?: readonly string[] }>(products: readonly T[], idea: EditorialIdeaForPlan): T[] {
  const text = ideaText(idea);
  const demands = themeDemands(text);
  const asked = new Set(demands.map((demand) => demand.theme));
  const occasions = (product: T) => PRODUCT_THEME_DEMANDS.filter((demand) => product.themes?.includes(demand.theme)).map((demand) => demand.theme);
  const fitting = products.filter((product) => demands.every((demand) => product.themes?.includes(demand.theme))
    && occasions(product).every((theme) => asked.has(theme)));
  return fitting
    .map((product, index) => ({ product, index, score: matchedProductThemes(product.themes, text).length }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.product);
}

export type PlanEditorialCreativeInput = {
  workspaceId: string;
  brandName: string;
  brandIdentity?: CreativeSpec["brandIdentity"];
  presentation?: CreativeSpec["presentation"];
  businessKind: BusinessKind;
  softwareFeatures?: readonly SoftwareFeature[];
  /** Tela PRINCIPAL da marca (produto único: busca do comparador, capa do site do casal): pauta sem funcionalidade citada usa ela. */
  coreFeature?: string;
  idea: EditorialIdeaForPlan;
  /** Materiais anexados à pauta, já identificados (catálogo / Biblioteca / envio solto). */
  ideaReferences: readonly ReferenceCandidate[];
  /** Capturas de software da Biblioteca da marca (para completar a pauta de software). */
  libraryCaptures?: readonly ReferenceCandidate[];
  /** Produtos autorizados para uso editorial automático, na ordem de rodízio (menos usado primeiro). */
  editorialProducts?: readonly CatalogProductForPlan[];
  history: readonly VisualFingerprint[];
  allowAi: boolean;
  /** Linguagens que a marca não usa (ex.: "concept_3d" numa marca de casamento). */
  avoidArchetypes?: readonly string[];
  /** Memória criativa da marca: pontos por linguagem e orientações aprendidas (ver creative-memory.ts). */
  memory?: { archetypeBias?: Readonly<Record<string, number>>; guidance?: readonly string[]; planRules?: Partial<MemoryPlanRules> };
  explicitMode?: VisualMode;
  /** Capturas usadas nas peças recentes desta marca (mais recente primeiro): com a regra distinctAssets, evitadas. */
  recentCaptureIds?: readonly string[];
  /**
   * PAUTA EM CAMADAS (06/12/2026, chave VORIX_BRIEF_LAYERS — desligada até a validação artística). Presente: o modo
   * visual é decidido só pelo assunto da pauta (título, objetivo, mensagem, público) — abordagem, conceito, direção
   * visual e o prompt criativo são INSPIRAÇÃO do Diretor, não ordem ao planejador nem ao gerador. Palavra como "CRM",
   * "sistema" ou "tela" não força interface: a captura real só vira obrigação com requisito explícito ou necessidade
   * demonstrativa; a memória "material real primeiro" deixa de converter pauta conceitual em software.
   */
  layers?: { demonstrative: boolean; realCaptureRequired: boolean };
};

/** Só o ASSUNTO da pauta (sem as sugestões de abordagem, conceito, direção visual e o prompt criativo). */
export function subjectOnlyIdea(idea: EditorialIdeaForPlan): EditorialIdeaForPlan {
  const { approach: _approach, concept: _concept, visualDirection: _visual, creativePrompt: _prompt, ...subject } = idea;
  return subject;
}

export type PlannedScreen = { screen: PlanScreen; spec: CreativeSpec; instruction: string; transmitted: ClassifiedReference[];
  /** Variante com APARELHO NA CENA (tela real encaixada em perspectiva) — só entra se o Diretor Criativo escolher. */
  device?: { spec: CreativeSpec; instruction: string };
  /** Versão CONCEITUAL desta tela, usada só se ela for barrada (refaz só esta tela, nunca a peça inteira). */
  rescue?: { spec: CreativeSpec; instruction: string; transmitted: ClassifiedReference[] } };

export type EditorialCreativePlan = {
  decision: VisualIntentDecision;
  references: ClassifiedReference[];
  resolved: ResolvedReferences;
  /** O que o planejador acrescentou sozinho (com motivo) — aparece no rastreamento e na tela. */
  autoSelected: Array<{ id: string; reason: string }>;
  screens: PlannedScreen[];
  blocked: boolean;
};

/** Telas da pauta: roteiro do carrossel, ou a arte única (texto exato do prompt criativo, senão a mensagem). */
export function screensForIdea(idea: EditorialIdeaForPlan): PlanScreen[] {
  if (idea.format === "carousel" && idea.carouselScript?.length) return idea.carouselScript.map((slide) => ({ headline: slide.headline, ...(slide.body ? { body: slide.body } : {}) }));
  const rule = idea.creativePrompt?.match(/TEXTO EXATO DA (?:CAPA\/ARTE|ARTE)\s*:\s*['“"]([^\r\n'”"]+)['”"]/i);
  const lines = idea.keyMessage.trim().split(/\r?\n\s*\r?\n/);
  const headline = rule?.[1] || lines[0] || idea.title;
  const body = (headline === lines[0] ? lines.slice(1) : lines).join("\n").trim();
  return [{ headline, ...(body ? { body } : {}), ...(idea.cta ? { cta: idea.cta } : {}) }];
}

/**
 * Texto de tela que é ORIENTAÇÃO DE PRODUÇÃO, não texto para o público (03/12/2026: o carrossel da CMKV saiu com
 * "Mostre a matéria-prima usada na peça da campanha" na arte). Imperativo dirigido a quem produz a peça — o público
 * recebe "Conheça", "Veja", "Abra o site"; quem produz recebe "Mostre", "Registre", "Convide".
 */
// Só quem produz recebe estes: direção de cena e infinitivo de tarefa ("Mostrar duas ofertas reais").
const PRODUCER_VERBS = /^(?:convide|direcione|enquadre|retrate|fotografe|contextualize|evidencie|ilustre|mencione|aborde|cite|ressalte|enfatize|mostrar|registrar|convidar|destacar|exibir|incluir|manter|usar|utilizar|apresentar|criar|fotografar|gravar|capturar|inserir|mencionar|reforçar|ilustrar|evidenciar|explicar|demonstrar|apontar|informar|identificar|direcionar)\b/i;
// Também falam com o público da marca ("Registre a reunião", "Mostre o produto com nitidez", "Use suas cores"):
// só contam junto de termo de produção e sem falar com a pessoa.
const SHARED_VERBS = /^(?:mostre|registre|destaque|exiba|inclua|grave|capture|insira|reforce|use|utilize|crie|apresente|compare|explique|monte|preserve|evite|feche|termine|traga|coloque|liste|aplique|identifique|demonstre|valorize|posicione)\b/i;
const PRODUCER_WORDS = /\b(?:campanha|peça|tela|carrossel|post|arte|público|rea(?:l|is)|prints?|documenta\w*)\b/i;
// Em qualquer posição: vocabulário de briefing, nunca de anúncio.
const PRODUCER_PHRASES = /\b(?:enquadramento|sem recortar|na capa|macro|luz neutra|preserve a textura|da campanha|no carrossel|nesta tela|foco visual|texto curto|prints? reais|captura real|tela real|close em|recorte real|CTA bio)\b/i;
const SPEAKS_TO_PERSON = /\b(?:seu|sua|seus|suas|você|vocês|te|teu|tua)\b/i;
export function producerInstruction(text: string | undefined): boolean {
  const t = String(text ?? "").trim().replace(/^["“'«]+/, "");
  if (!t) return false;
  if (t.includes("::") || /^(?:slide|tela|card|página)\s*\d+$/i.test(t) || PRODUCER_PHRASES.test(t)) return true;
  if (PRODUCER_VERBS.test(t)) return !SPEAKS_TO_PERSON.test(t);
  return SHARED_VERBS.test(t) && PRODUCER_WORDS.test(t) && !SPEAKS_TO_PERSON.test(t);
}
/** Telas com texto de orientação (headline ou corpo): a pauta não vai para a arte. */
export function instructionScreens(screens: ReadonlyArray<PlanScreen>): Array<{ screen: number; text: string }> {
  return screens.flatMap((s, i) => [s.headline, s.body].filter((t): t is string => producerInstruction(t)).map((text) => ({ screen: i + 1, text })));
}

export function planEditorialCreative(input: PlanEditorialCreativeInput): EditorialCreativePlan {
  const autoSelected: EditorialCreativePlan["autoSelected"] = [];
  let references = input.ideaReferences.map((candidate) => classifyReference(candidate, input.businessKind));
  const layers = input.layers;
  // Pauta em camadas: o modo sai do assunto; as sugestões visuais ficam para o Diretor (como inspiração).
  const intentIdea = layers ? subjectOnlyIdea(input.idea) : input.idea;
  let decision = classifyVisualIntent({ businessKind: input.businessKind, idea: { ...intentIdea, objective: intentIdea.commercialObjective }, references, explicitMode: input.explicitMode, softwareFeatures: input.softwareFeatures });
  // Captura real obrigatória (pauta em camadas): só com requisito explícito, necessidade demonstrativa ou tela anexada à pauta.
  const captureNeeded = layers ? layers.realCaptureRequired || layers.demonstrative || references.some((reference) => reference.role === "software_capture") : true;
  if (layers && !captureNeeded && !input.explicitMode && decision.mode === "software") {
    decision = { ...decision, mode: "conceptual", demonstratesProduct: false, reasons: [...decision.reasons, "Pauta em camadas: o assunto cita o sistema, mas nada exige a tela real — a imagem é livre (o Diretor pode usar uma tela real se a estratégia dele depender disso)."] };
  }
  // Marca de produto ÚNICO (tela principal definida): pauta sem funcionalidade citada continua mostrando o produto.
  // MATERIAL REAL PRIMEIRO (05/12/2026, memória v2): a marca já reprovou metáfora/tela vazia e pediu "telas reais" —
  // pauta de software que cairia no conceitual por palavra-chave ("frase", "reflexão") mostra o produto real.
  // Pauta em camadas: a memória não cria obrigação de tela real — a regra só vale no modo antigo.
  const realFirst = !layers && input.memory?.planRules?.preferRealMaterial === true;
  if ((input.coreFeature || realFirst) && captureNeeded && input.businessKind === "software" && !input.explicitMode && decision.mode === "conceptual" && !decision.feature && (input.libraryCaptures ?? []).length) {
    decision = { ...decision, mode: "software", reasons: [...decision.reasons, "Marca de produto único: a peça mostra a tela principal."] };
  }

  if (decision.mode === "software" && !references.some((reference) => reference.role === "software_capture")) {
    const keywords = decision.feature?.feature.keywords;
    const pool = (input.libraryCaptures ?? []).map((candidate) => classifyReference(candidate, input.businessKind)).filter((reference) => reference.role === "software_capture");
    // Qual tela da funcionalidade: pelo conteúdo da pauta, não pelo bloco fixo do prompt (02/12/2026: o bloco do Rumo ao
    // Altar cita "Essencial, Premium, Master" e a pauta da capa recebia a tela de planos).
    const resolvedPool = resolveReferencesForMode("software", pool, { featureKeywords: keywords, ideaText: ideaCoreText(input.idea) });
    if (resolvedPool.primary) {
      references = [...references, resolvedPool.primary, ...resolvedPool.variants];
      autoSelected.push({ id: resolvedPool.primary.id, reason: `Captura real da Biblioteca escolhida para "${decision.feature?.feature.label ?? "a funcionalidade da pauta"}".` });
    }
  }

  let themeGap: string[] | undefined;
  if (decision.mode === "physical_product" && !references.some((reference) => reference.role === "product_photo" || reference.role === "product_variant")) {
    const usable = (input.editorialProducts ?? []).filter((item) => item.photos.some((photo) => (photo.siteCaptureScore ?? 0) < 0.62));
    const product = rankProductsForIdea(usable, input.idea)[0];
    if (product) {
      const photos = product.photos.filter((photo) => (photo.siteCaptureScore ?? 0) < 0.62).slice(0, 3);
      const added = photos.map((photo, index) => classifyReference({ id: photo.id, source: "catalog", productCode: product.code, variantLabel: photo.variantLabel, ...(index === 0 ? {} : { explicitRole: "product_variant" }), siteCaptureScore: photo.siteCaptureScore, ...(photo.photoKind ? { photoKind: photo.photoKind } : {}) }, input.businessKind));
      references = [...references, ...added];
      const matched = matchedProductThemes(product.themes, ideaText(input.idea));
      autoSelected.push({ id: added[0].id, reason: matched.length
        ? `A pauta não indicou o produto: modelo ${product.code} escolhido porque a estampa combina com o assunto (${matched.map((theme) => theme.replace(/\*$/, "")).join(", ")}).`
        : `A pauta não indicou o produto: modelo ${product.code} escolhido no rodízio dos produtos liberados para uso editorial.` });
    } else {
      // A pauta pede uma ocasião (academia, praia…) que nenhuma peça liberada atende: não força uma peça qualquer.
      const demands = themeDemands(ideaText(input.idea));
      if (demands.length && usable.length) themeGap = demands.map((demand) => demand.label);
    }
  }

  decision = classifyVisualIntent({ businessKind: input.businessKind, idea: { ...intentIdea, objective: intentIdea.commercialObjective }, references, explicitMode: input.explicitMode ?? decision.mode, softwareFeatures: input.softwareFeatures });
  const primaryProduct = references.find((reference) => reference.role === "product_photo")?.productCode;
  let resolved = resolveReferencesForMode(decision.mode, references, {
    productCode: primaryProduct, featureKeywords: decision.feature?.feature.keywords, featureLabel: decision.feature?.feature.label, ideaText: decision.mode === "software" ? ideaCoreText(input.idea) : ideaText(input.idea),
  });
  // Pauta que não cita funcionalidade, de marca com produto ÚNICO: a tela principal (ex.: a busca do Preço Baixo) entra na
  // cena — 03/12/2026: "três filtros" caiu no conceitual com o celular vazio e o cliente perguntou "por que não tem algo na tela?".
  const core = decision.mode === "software" && !resolved.primary && !decision.feature && input.coreFeature ? input.softwareFeatures?.find((feature) => feature.key === input.coreFeature) : undefined;
  if (core) {
    const library = (input.libraryCaptures ?? []).map((candidate) => classifyReference(candidate, input.businessKind)).filter((reference) => !references.some((other) => other.id === reference.id));
    const coreResolved = resolveReferencesForMode("software", [...references, ...library], { featureKeywords: [...core.keywords, `feature:${core.key}`], featureLabel: core.label, ideaText: ideaCoreText(input.idea) });
    if (coreResolved.primary) {
      resolved = coreResolved;
      decision = { ...decision, feature: { feature: core, matched: [] }, reasons: [...decision.reasons, `A pauta não cita uma funcionalidade: entra a tela principal da marca ("${core.label}").`] };
    }
  }
  // Material real primeiro, sem tela que case com o texto: uma captura da Biblioteca ainda não usada nas peças
  // recentes (a que mais combina com a pauta, se houver) — em vez de cair na metáfora com celular vazio.
  if (decision.mode === "software" && !resolved.primary && realFirst) {
    const recent = new Set(input.recentCaptureIds ?? []);
    const pool = (input.libraryCaptures ?? []).map((candidate) => classifyReference(candidate, input.businessKind))
      .filter((reference) => reference.role === "software_capture" && reference.form !== "mobile" && !references.some((other) => other.id === reference.id));
    const words = ideaCoreText(input.idea).split(/[^a-z0-9]+/).filter((word) => word.length > 4).map((word) => word.slice(0, 5));
    const fit = (reference: ClassifiedReference) => { const hay = ideaText({ title: [reference.name, ...(reference.tags ?? []), reference.notes].filter(Boolean).join(" ") }); return words.filter((stem) => hay.includes(stem)).length; };
    const pick = [...pool].sort((a, b) => fit(b) - fit(a) || Number(recent.has(a.id)) - Number(recent.has(b.id)))[0];
    if (pick) {
      resolved = resolveReferencesForMode("software", [...references, pick], { ideaText: ideaCoreText(input.idea) });
      if (!resolved.primary) resolved = { ...resolved, primary: pick, transmitted: [pick, ...resolved.transmitted.filter((reference) => reference.id !== pick.id)] };
      autoSelected.push({ id: pick.id, reason: `Material real primeiro (aprendido com a marca): tela "${pick.name ?? pick.id}" da Biblioteca${recent.has(pick.id) ? "" : ", ainda não usada nas peças recentes"}.` });
      decision = { ...decision, reasons: [...decision.reasons, "Memória da marca: material real antes de cena inventada."] };
    }
  }
  // Sem tela real ligada à pauta (03/12/2026, pedido do usuário): em vez de travar, imagem CONCEITUAL que dá contexto ao
  // texto (cena, metáfora, objetos, ícones/emojis) — sem interface inventada. Refação que exige a tela real continua travando.
  if (decision.mode === "software" && !resolved.primary && input.allowAi) {
    decision = { ...decision, mode: "conceptual", demonstratesProduct: false, reasons: [...decision.reasons, `Sem tela real${decision.feature ? ` de "${decision.feature.feature.label}"` : " ligada a esta pauta"} na Biblioteca: imagem conceitual que dá contexto ao texto, sem interface inventada.`] };
    resolved = resolveReferencesForMode("conceptual", references.filter((reference) => reference.role !== "software_capture"), { ideaText: ideaText(input.idea) });
  }
  if (themeGap) {
    resolved.missing = [
      ...resolved.missing.filter((item) => item.code !== "PRODUCT_PHOTO_MISSING"),
      { code: "PRODUCT_THEME_MISMATCH", blocking: true, message: `A pauta fala de ${themeGap.join(" e ")}, e nenhuma peça liberada para uso editorial combina com esse tema. Escolha a peça na pauta ou libere no catálogo um produto desse tema.` },
    ];
  }

  const screens = screensForIdea(input.idea);
  const seriesKey = screens.length > 1 ? `ideia:${input.idea.id}` : undefined;
  const used: string[] = [];
  // Software em carrossel: cada tela usa a captura que mais combina com o PRÓPRIO texto (ex.: "a transcrição
  // mostra…" → tela de transcrição; "Defina o visual" → modelos; "Veja a prévia" → capa), entre todas as telas reais
  // da marca — antes só as da funcionalidade principal, e o carrossel repetia duas capturas em 6 telas (02/12/2026).
  const featureCaptures = decision.mode === "software"
    ? [...references, ...(input.libraryCaptures ?? []).map((candidate) => classifyReference(candidate, input.businessKind))]
      .filter((reference, index, all) => reference.role === "software_capture" && reference.form !== "mobile" && all.findIndex((other) => other.id === reference.id) === index)
    : [];
  // Produto físico em carrossel com cores reais: cada tela destaca uma cor (a capa mantém a cor do rodízio). Repetir a
  // mesma cor em todas as telas foi reprovado pela CMKV (29/11/2026: "sempre a camisa azul como destaque") e deixava
  // a pauta "Uma estampa, várias cores" com uma cor só (prova de 01/12/2026). A nova principal assume o papel
  // product_photo (a revisão de fidelidade compara com a foto certa) e a anterior vira variação.
  const colorFor = (index: number): ResolvedReferences => {
    const primary = resolved.primary;
    if (index === 0 || !primary || primary.role !== "product_photo" || !resolved.variants.length) return resolved;
    const pool = [primary, ...resolved.variants.filter((v) => v.productCode === primary.productCode)];
    if (pool.length < 2) return resolved;
    const pick = pool[index % pool.length]!;
    if (pick.id === primary.id) return resolved;
    const asPrimary: ClassifiedReference = { ...pick, role: "product_photo", roleReason: `cor em destaque nesta tela (${pick.variantLabel ?? "variação"}): carrossel alterna as cores reais` };
    const asVariant: ClassifiedReference = { ...primary, role: "product_variant", roleReason: "cor da capa (variação nesta tela)" };
    const variants = [asVariant, ...resolved.variants.filter((v) => v.id !== pick.id)];
    return { ...resolved, primary: asPrimary, variants, transmitted: [asPrimary, asVariant, ...resolved.transmitted.filter((r) => r.id !== primary.id && r.id !== pick.id)] };
  };
  // Tela por slide (03/12/2026, RA-NOVA-021 reprovada: a tela de planos nos 6 slides). Radical da palavra ("gratuita" ≈
  // "gratuito", "presentes" ≈ "presentear") e, no empate, a tela AINDA NÃO USADA na série — o nome do plano no título
  // ("Premium: convidados e presentes") empatava com o assunto e a tela da capa ganhava sempre.
  const usedCaptures = new Set<string>();
  const exhausted = new Set<number>();
  const stems =(text: string) => [...new Set(ideaText({ title: text }).split(/[^a-z0-9]+/).filter((word) => word.length > 4).map((word) => word.slice(0, 5)))];
  const resolvedFor = (screen: PlanScreen, index: number): ResolvedReferences => {
    if (decision.mode === "physical_product" && screens.length > 1) return colorFor(index);
    if (screens.length < 2 || featureCaptures.length < 2 || !resolved.primary) return resolved;
    const primaryId = resolved.primary.id;
    const words = stems(`${screen.headline} ${screen.body ?? ""}`);
    // Radical no COMEÇO da palavra ("ativa" casa "ativar", não "narrativa").
    const score = (reference: ClassifiedReference) => { const hay = ideaText({ title: [reference.name, ...(reference.tags ?? []), reference.notes].filter(Boolean).join(" ") }).split(/[^a-z0-9]+/); return words.filter((stem) => hay.some((word) => word.startsWith(stem))).length; };
    const ranked = [...featureCaptures].sort((a, b) => score(b) - score(a) || Number(usedCaptures.has(a.id)) - Number(usedCaptures.has(b.id)) || Number(a.id === primaryId) - Number(b.id === primaryId));
    // Sem tela que case com o texto: uma AINDA NÃO USADA no carrossel, não a principal de novo (04/12/2026, Rumo ao Altar
    // X8NH: a capa "Ana & Bruno" saiu na tela 1 e na 4 — "Até quando o site fica disponível?" não casava com nenhuma).
    // ATIVO DISTINTO (05/12/2026, memória v2 — Rumo ao Altar Y5EV/CG6B: "mesmo print em mais de uma imagem", reprovado
    // 2x): com a regra aprendida, a tela já usada no carrossel só volta quando não sobra nenhuma outra.
    const fresh = input.memory?.planRules?.distinctAssets ? ranked.filter((reference) => !usedCaptures.has(reference.id)) : [];
    const pick = fresh.length ? (fresh.find((reference) => score(reference) > 0) ?? fresh[0]!)
      : ranked[0] && score(ranked[0]) > 0 ? ranked[0] : !usedCaptures.has(primaryId) ? resolved.primary : (ranked.find((reference) => !usedCaptures.has(reference.id)) ?? resolved.primary);
    // Acabaram as telas reais distintas: esta tela vira imagem conceitual do PRÓPRIO texto (a repetida fica só de reserva).
    if (input.memory?.planRules?.distinctAssets && !fresh.length && usedCaptures.has(pick.id)) exhausted.add(index);
    usedCaptures.add(pick.id);
    if (pick.id === primaryId) return resolved;
    return { ...resolved, primary: pick, transmitted: [pick, ...resolved.transmitted.filter((reference) => reference.id !== primaryId)] };
  };
  // Resgate de tela (03/12/2026, pedido do usuário): carrossel ou arte única, a tela barrada nas tentativas é refeita SOZINHA como
  // imagem conceitual (cena, metáfora, ícones) que dá contexto ao texto dela — as aprovadas ficam. Sem foto/tela real.
  const conceptual = input.allowAi && decision.mode !== "conceptual"
    ? { decision: { ...decision, mode: "conceptual" as const, demonstratesProduct: false, reasons: [...decision.reasons, "Tela de resgate: imagem conceitual que dá contexto ao texto desta tela."] },
      references: resolveReferencesForMode("conceptual", references.filter((reference) => reference.role !== "software_capture" && reference.role !== "product_photo" && reference.role !== "product_variant"), { ideaText: ideaText(input.idea) }) }
    : undefined;
  const rescueFor = (screen: PlanScreen) => {
    if (!conceptual) return undefined;
    const spec = buildCreativeSpec({
      workspaceId: input.workspaceId, brand: { name: input.brandName, identity: input.brandIdentity, presentation: input.presentation }, idea: { ...intentIdea, objective: intentIdea.commercialObjective }, screen,
      decision: conceptual.decision, references: conceptual.references, history: input.history, allowAi: true, seriesKey, excludeArchetypes: ["typographic_statement"], avoidArchetypes: input.avoidArchetypes, memory: input.memory,
    });
    return { spec, instruction: buildImageInstruction(spec, conceptual.references.transmitted), transmitted: conceptual.references.transmitted };
  };
  const planned = screens.map((screen, index) => {
    const screenReferences = resolvedFor(screen, index);
    // Toda tela do carrossel conceitual ganha imagem (cada uma numa linguagem). Limitar à capa e à 2ª tela deixou
    // 3 telas "vazias com texto no canto" e a refação foi reprovada (26/11/2026).
    const allowAi = input.allowAi;
    // Carrossel: cada tela com composição diferente (sem repetir a anterior); esgotou, recomeça.
    const spec = buildCreativeSpec({
      workspaceId: input.workspaceId, brand: { name: input.brandName, identity: input.brandIdentity, presentation: input.presentation }, idea: { ...intentIdea, objective: intentIdea.commercialObjective }, screen,
      decision, references: screenReferences, history: input.history, allowAi, seriesKey, excludeArchetypes: used, avoidArchetypes: input.avoidArchetypes, memory: input.memory,
    });
    // Software com IA: toda tela COMEÇA pela cena de campanha com a tela real; os moldes sem cena (janela sobre fundo liso)
    // ficam só como alternativa se a cena falhar — eles deixavam a arte "meio vazia" (Vorix e PBC reprovados em 03/12/2026).
    const scene = COMPOSITION_ARCHETYPES.find((item) => item.id === "software_scene");
    if (allowAi && decision.mode === "software" && scene && spec.composition.archetype !== scene.id && !(input.avoidArchetypes ?? []).includes(scene.id)) {
      const previous = spec.composition.archetype;
      spec.composition = { ...spec.composition, archetype: scene.id, label: scene.label, operation: scene.operation, textLayout: scene.textLayout, intent: scene.intent,
        ...(scene.fallback ? { fallback: scene.fallback } : {}), alternatives: [previous, ...spec.composition.alternatives.filter((id) => id !== scene.id && id !== previous)] };
    }
    if (used.includes(spec.composition.archetype)) used.length = 0;
    // Cena de campanha com a tela real pode repetir no carrossel (cada slide tem a SUA cena e a SUA tela): girar para os
    // moldes sem cena deixava slides "meio vazios, com gostinho de quero mais" (RA-NOVA-021, 03/12/2026).
    if (!(allowAi && spec.composition.archetype === "software_scene")) used.push(spec.composition.archetype);
    const rescue = rescueFor(screen);
    // Aparelho na cena: disponível para toda tela de software com IA; quem decide usar (e qual aparelho) é o Diretor.
    const deviceArchetype = COMPOSITION_ARCHETYPES.find((item) => item.id === "device_scene");
    const device = allowAi && decision.mode === "software" && deviceArchetype && screenReferences.primary && !(input.avoidArchetypes ?? []).includes("device_scene")
      ? (() => { const deviceSpec: CreativeSpec = { ...spec, composition: { ...spec.composition, archetype: deviceArchetype.id, label: deviceArchetype.label, operation: deviceArchetype.operation, textLayout: deviceArchetype.textLayout, intent: deviceArchetype.intent, fallback: "device_laptop",
        alternatives: ["software_scene", ...spec.composition.alternatives.filter((id) => id !== "software_scene" && id !== deviceArchetype.id)] } };
        return { spec: deviceSpec, instruction: buildImageInstruction(deviceSpec, screenReferences.transmitted) }; })()
      : undefined;
    // Memória v2 (distinctAssets): sem tela real inédita para este slide, a imagem conceitual do texto dele é o plano
    // principal e a captura repetida vira a reserva — antes o print se repetia e o cliente reprovou duas vezes (RA, 05/12/2026).
    if (exhausted.has(index) && rescue) {
      return { screen, spec: rescue.spec, instruction: rescue.instruction, transmitted: rescue.transmitted, assetsExhausted: true,
        rescue: { spec, instruction: buildImageInstruction(spec, screenReferences.transmitted), transmitted: screenReferences.transmitted } };
    }
    return { screen, spec, instruction: buildImageInstruction(spec, screenReferences.transmitted), transmitted: screenReferences.transmitted, ...(rescue ? { rescue } : {}), ...(device ? { device } : {}) };
  });
  return { decision, references, resolved, autoSelected, screens: planned, blocked: resolved.missing.some((item) => item.blocking) };
}

/**
 * Ordem de rodízio dos produtos liberados para pauta automática: nunca usado primeiro, depois o usado
 * há mais tempo. `previous` vem do mais recente para o mais antigo, com os códigos usados em cada peça.
 * Correção da auditoria (25/11/2026): a ordem anterior colocava o ÚLTIMO usado na frente — a CMKV
 * repetia sempre a mesma estampa.
 */
export function rotationOrder(codes: readonly string[], previous: ReadonlyArray<{ codes?: readonly string[] | null }>): string[] {
  const lastSlot = (code: string) => {
    const index = previous.findIndex((item) => item.codes?.includes(code));
    return index === -1 ? Infinity : index;
  };
  return [...codes].sort((a, b) => (lastSlot(a) === lastSlot(b) ? a.localeCompare(b) : lastSlot(a) > lastSlot(b) ? -1 : 1));
}
