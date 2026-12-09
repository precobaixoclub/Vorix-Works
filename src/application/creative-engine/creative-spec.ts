import { isPositiveLesson } from "./creative-memory.js";
import type { ClassifiedReference, ReferenceGuidance, ResolvedReferences } from "./reference-roles.js";
import type { BrandIdentity } from "../../shared/utils/brand-identity.js";
import { ideaText, VISUAL_MODE_LABELS, type VisualIntentDecision, type VisualIntentIdea, type VisualMode } from "./visual-intent.js";
import { archetypeRecencyPenalty, type VisualFingerprint } from "./visual-variety.js";

/**
 * Planejamento criativo ANTES da geração — separa "o que a peça precisa ser" de "como renderizar".
 *
 * Achado da auditoria (25/11/2026): o piloto mandava um único prompt genérico ("base visual da
 * pauta… proíba letras") para todas as marcas e deixava a IA decidir composição, produto e tela.
 * Aqui sai uma especificação estruturada (marca, objetivo, modo, referências obrigatórias,
 * restrições de fidelidade, composição, texto, formato) e o gerador recebe instruções concretas
 * derivadas dela. A composição vem de arquétipos por modo, escolhidos por afinidade com a pauta e
 * penalizados pelo uso recente (variedade), mantendo a mesma família numa série (carrossel).
 */

export type CompositionOperation =
  /** Composição controlada com os arquivos originais (sem IA): fidelidade garantida por construção. */
  | "deterministic_composite"
  /** IA cria só o cenário (área reservada vazia); produto/tela reais são compostos depois. */
  | "ai_scene_with_composite"
  /** IA edita a partir da foto original do produto (referência visual real); fidelidade verificada. */
  | "ai_edit_with_reference"
  /** IA cria a cena inteira (só campanha conceitual). */
  | "ai_generation"
  /** IA cria a cena COM um aparelho de tela chroma; a captura real é encaixada nela em perspectiva (device-screen.ts). */
  | "ai_device_composite";

export type CompositionArchetype = {
  id: string;
  mode: VisualMode;
  label: string;
  operation: CompositionOperation;
  textLayout: "top" | "left" | "bottom";
  /** Variações reais necessárias (fotos de cores diferentes do mesmo produto). */
  minVariants?: number;
  /** Exige uma captura real da tela no celular (não recorta a tela de desktop). */
  needsMobileCapture?: boolean;
  /** Usa o produto recortado: só com foto de estúdio (foto de cena nunca é recortada). */
  needsCutout?: boolean;
  /** Palavras da pauta que favorecem este arquétipo (texto já normalizado sem acento). */
  affinity: RegExp;
  /** Só o Diretor Criativo escolhe (nunca entra pela escolha automática nem como alternativa de outra composição). */
  directorOnly?: boolean;
  /** Arquétipo determinístico usado quando a IA não preserva o produto/tela. */
  fallback?: string;
  /** Só entra quando a IA não está disponível ou o arquétipo principal foi vetado (ex.: repetição). */
  onlyAsAlternative?: boolean;
  /** Pontos extras quando a IA está disponível (a cena criada pelo Codex vem antes do molde sobre fundo liso). */
  preferWithAi?: number;
  intent: string;
};

export const COMPOSITION_ARCHETYPES: readonly CompositionArchetype[] = [
  // Produto físico
  { id: "fashion_poster", mode: "physical_product", label: "Pôster de moda", operation: "deterministic_composite", textLayout: "top", affinity: /\b(campanha|editorial|poster|moda|close|textura|futurista|recorte)\b/, intent: "Uma foto oficial dominante, luz de recorte e contraste de campanha. Manchete curta. Sem miniatura duplicada, rótulos de catálogo ou moldura de página." },
  { id: "product_studio", mode: "physical_product", label: "Produto em destaque (estúdio)", operation: "deterministic_composite", textLayout: "top", needsCutout: true, affinity: /\b(destaque|novidade|isolad\w*|estudio|vitrine|basic\w*|essencial)\b/, intent: "A peça original recortada, grande e centralizada, sobre fundo de estúdio nas cores da marca, com sombra de contato." },
  { id: "product_editorial", mode: "physical_product", label: "Composição editorial", operation: "deterministic_composite", textLayout: "left", affinity: /\b(editorial|revista|tendencia\w*|estilo|elegan\w*|classic\w*|atemporal)\b/, intent: "Foto original emoldurada em página editorial: coluna de texto à esquerda, foto alta à direita, fio de destaque e legenda da cor." },
  { id: "variant_lineup", mode: "physical_product", label: "Variações reais de cor", operation: "deterministic_composite", textLayout: "top", minVariants: 2, needsCutout: true, affinity: /\b(cor|cores|variac\w*|versao|versoes|escolh\w*|opc\w*|duas|tres|qual)\b/, intent: "Duas ou três cores REAIS do mesmo modelo em leque, com profundidade e etiquetas de cor — nunca grade de catálogo." },
  { id: "print_detail", mode: "physical_product", label: "Destaque da estampa", operation: "deterministic_composite", textLayout: "top", needsCutout: true, affinity: /\b(estampa\w*|detalhe\w*|arte|desenho|print|bordad\w*|dtf|silk)\b/, intent: "Zoom da estampa original em recorte grande + a peça inteira em miniatura, mostrando que a arte é exatamente a do produto." },
  { id: "commercial_bold", mode: "physical_product", label: "Comercial com chamada curta", operation: "deterministic_composite", textLayout: "left", needsCutout: true, affinity: /\b(oferta\w*|promo\w*|compre|garanta|chegou|lancamento\w*|ultim\w*|desconto|frete)\b/, intent: "Produto grande à direita sobre faixa diagonal da cor de destaque, chamada curta e CTA fortes à esquerda." },
  { id: "product_scene", mode: "physical_product", label: "Produto na cena original", operation: "deterministic_composite", textLayout: "top", affinity: /\b(cena|ambiente|lancamento\w*|presente\w*|exclusiv\w*|premium|noite)\b/, intent: "A fotografia original inteira, sem recorte, em tela cheia, com a área de texto preparada — para fotos de cena em que o produto depende do ambiente." },
  { id: "product_lifestyle", mode: "physical_product", label: "Lifestyle", operation: "ai_edit_with_reference", textLayout: "left", fallback: "product_editorial", affinity: /\b(lifestyle|dia a dia|rotina|usar|vestir|passeio|rua|cafe|fim de semana|viagem|look)\b/, intent: "A mesma peça (foto original como referência) vestida em cena real; estampa, cor e modelo idênticos." },
  // Software
  { id: "device_laptop", mode: "software", label: "Janela flutuante com a tela real", operation: "deterministic_composite", textLayout: "top", affinity: /\b(sistema|plataforma|painel|dashboard|equipe|gestao|visao|controle)\b/, intent: "A captura real numa janela flutuante centralizada, com sombra ampla e brilho discreto da marca ao fundo." },
  { id: "ui_focus", mode: "software", label: "Foco na funcionalidade", operation: "deterministic_composite", textLayout: "top", affinity: /\b(historico|detalhe\w*|resumo|transcric\w*|decis\w*|responsavel|contexto|continuidade|registro|capa|nomes?|nome de voces)\b/, intent: "Um recorte grande e nítido do trecho que importa (nomes na capa, histórico, responsável, resumo), com cantos arredondados e sombra suave." },
  { id: "phone_conversation", mode: "software", label: "Celular com a conversa", operation: "deterministic_composite", textLayout: "left", needsMobileCapture: true, affinity: /\b(whatsapp|celular|mensage\w*|cliente\w*|atendimento|responder|resposta)\b/, intent: "Celular com a coluna real da conversa, texto à esquerda." },
  { id: "browser_window", mode: "software", label: "Janela do sistema", operation: "deterministic_composite", textLayout: "top", affinity: /\b(tela|interface|relatorio\w*|calendario|agenda|kanban|funil|ideias|conteudo\w*)\b/, intent: "Janela do navegador grande e reta com a captura real, legível de ponta a ponta." },
  // Software com criatividade: o Codex cria a cena publicitária (conceito do Diretor, plano de cores) e a TELA REAL entra por
  // composição num cartão flutuante. Antes (02/12/2026) toda peça de tela era molde sobre fundo liso — o Codex não criava
  // nada e a peça ficava "pobre" mesmo aprovada.
  { id: "device_scene", mode: "software", label: "Aparelho na cena com a tela real", operation: "ai_device_composite", textLayout: "top", fallback: "device_laptop", directorOnly: true, affinity: /(?!)/, intent: "Fotografia publicitária com um aparelho físico de verdade na cena (o Diretor decide qual e como), cuja TELA recebe depois a captura REAL encaixada em perspectiva." },
  { id: "software_scene", mode: "software", label: "Campanha com a tela real", operation: "ai_scene_with_composite", textLayout: "top", fallback: "device_laptop", preferWithAi: 2.5, affinity: /^./, intent: "Cena publicitária criada para esta peça, de impacto (conceito da direção criativa, luz e profundidade de campanha, nas cores da marca), ocupando o quadro inteiro. A faixa de BAIXO (últimos ~40% da altura) recebe depois a TELA REAL numa janela flutuante larga: ali deixe só fundo da cena (sem rosto, objeto principal ou texto). O assunto da cena fica na FAIXA DO MEIO (entre ~20% e ~58% da altura), grande e bem visível, com o alto livre para o título." },
  // Conceitual
  // Várias linguagens para a mesma pauta conceitual (antes só havia a "cena fotográfica": toda peça saía como foto de
  // banco de imagens com texto no topo, o Quality Gate reprovava por repetição e caía na frase tipográfica vazia).
  { id: "concept_scene", mode: "conceptual", label: "Cena editorial", operation: "ai_generation", textLayout: "top", affinity: /^./, intent: "Fotografia editorial de uma cena real que traduz o conceito: pessoas ou ambiente com um momento verdadeiro, ângulo de revista, luz com intenção e as cores da marca na cena." },
  { id: "concept_closeup", mode: "conceptual", label: "Close-up fotográfico", operation: "ai_generation", textLayout: "bottom", affinity: /^./, intent: "Close-up fotográfico (macro) do objeto ou detalhe central do tema, profundidade de campo rasa, textura tátil e luz dramática lateral; o objeto ocupa a parte de cima e o fundo desfocado deixa a base livre para o texto." },
  { id: "concept_metaphor", mode: "conceptual", label: "Metáfora visual", operation: "ai_generation", textLayout: "left", affinity: /^./, intent: "Metáfora visual surpreendente: um único objeto ou situação simbólica que materializa a ideia de forma inesperada (still life conceitual), fotografado sobre fundo limpo nas cores da marca, com sombra marcada; o objeto fica à direita e a esquerda livre para o texto." },
  { id: "concept_3d", mode: "conceptual", label: "3D tecnológico", operation: "ai_generation", textLayout: "bottom", affinity: /^.|\b(render|3d|futur\w*|holograf\w*|neon|cyber\w*|sci-?fi|inteligencia artificial|gadget\w*|eletronic\w*|robo\w*)\b/, intent: "Render 3D estilizado e moderno: objetos do tema simplificados em vidro, metal fosco e acrílico, luz de recorte nas cores da marca, profundidade e brilho sutil; composição limpa com o objeto principal no alto e a base livre para o texto." },
  { id: "typographic_statement", mode: "conceptual", label: "Manifesto tipográfico", operation: "deterministic_composite", textLayout: "top", onlyAsAlternative: true, affinity: /\b(frase|manifesto|pergunta|reflex\w*|valores|proposito|verdade)\b/, intent: "Peça tipográfica nas cores e fontes da marca, sem imagem gerada." },
];

export const archetypeById = (id: string) => COMPOSITION_ARCHETYPES.find((item) => item.id === id);

export type ChooseCompositionInput = {
  mode: VisualMode;
  presentation?: "fashion_campaign";
  idea: VisualIntentIdea;
  references: ResolvedReferences;
  history: readonly VisualFingerprint[];
  seriesKey?: string;
  /** Arquétipo da série em andamento (carrossel): mantém a família de propósito. */
  seriesArchetype?: string;
  /** Sem orçamento/IA disponível: só composição controlada. */
  allowAi: boolean;
  /** Arquétipos vetados nesta tentativa (ex.: reprovados por repetição). */
  exclude?: readonly string[];
  /** Linguagens que a marca não usa (ex.: 3D tecnológico numa marca de casamento) — nunca escolhidas. */
  avoid?: readonly string[];
  /** Memória criativa da marca: pontos por linguagem (negativo = reprovada de forma recorrente). Nunca proíbe. */
  bias?: Readonly<Record<string, number>>;
  /** Semente estável (id da pauta) para desempate sem aleatoriedade. */
  seed: string;
};

export type CompositionChoice = { archetype: CompositionArchetype; score: number; reasons: string[]; alternatives: string[] };

function stableHash(value: string): number {
  let hash = 2166136261;
  for (const char of value) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  return hash;
}

export function chooseComposition(input: ChooseCompositionInput): CompositionChoice {
  const text = ideaText(input.idea);
  const variants = (input.references.primary ? 1 : 0) + input.references.variants.length;
  const available = COMPOSITION_ARCHETYPES.filter((item) => item.mode === input.mode && !item.directorOnly && !(input.avoid ?? []).includes(item.id) && (
    input.presentation === "fashion_campaign" && input.mode === "physical_product"
      ? ["fashion_poster", "product_lifestyle", "variant_lineup"].includes(item.id)
      : item.id !== "fashion_poster"
  ));
  const eligible = available.filter((item) =>
    !(input.exclude ?? []).includes(item.id)
    && (input.allowAi || item.operation === "deterministic_composite")
    && (!item.minVariants || variants >= item.minVariants)
    && (!item.needsMobileCapture || [input.references.primary, ...input.references.variants].some((reference) => reference?.form === "mobile"))
    && (!item.needsCutout || input.references.primary?.photoKind !== "scene"));
  const primaryPool = eligible.filter((item) => !item.onlyAsAlternative);
  // Todas as linguagens principais já usadas nas telas anteriores (carrossel longo): repete uma delas em vez de
  // cair na alternativa (5ª tela tipográfica "vazia" na Preço Baixo Club, 26/11/2026).
  const reusable = primaryPool.length ? [] : available.filter((item) => !item.onlyAsAlternative && (input.exclude ?? []).includes(item.id)
    && (input.allowAi || item.operation === "deterministic_composite") && (!item.minVariants || variants >= item.minVariants)
    && (!item.needsMobileCapture || [input.references.primary, ...input.references.variants].some((reference) => reference?.form === "mobile"))
    && (!item.needsCutout || input.references.primary?.photoKind !== "scene"));
  const pool = primaryPool.length ? primaryPool : reusable.length ? reusable : eligible;
  // Arquétipos "só como alternativa" (ex.: frase tipográfica) entram no fim da fila de troca. Antes ficavam
  // de fora: pauta conceitual reprovada por repetição não tinha para onde trocar (produção, 26/11/2026).
  const backups = eligible.filter((item) => !pool.includes(item)).map((item) => item.id);
  if (input.seriesArchetype) {
    const series = pool.find((item) => item.id === input.seriesArchetype);
    if (series) return { archetype: series, score: 0, reasons: ["Mesma família visual da série (carrossel/campanha padronizada)."], alternatives: [...pool.filter((item) => item !== series).map((item) => item.id), ...backups] };
  }
  if (!pool.length) {
    const fallback = available.find((item) => item.operation === "deterministic_composite")!;
    return { archetype: fallback, score: 0, reasons: ["Único arquétipo disponível para este modo."], alternatives: [] };
  }
  const scored = pool.map((archetype) => {
    const affinity = (text.match(new RegExp(archetype.affinity.source, "g")) ?? []).length;
    const recency = archetypeRecencyPenalty(archetype.id, input.history, input.seriesKey);
    const tieBreak = (stableHash(`${input.seed}:${archetype.id}`) % 1000) / 10_000;
    const learned = input.bias?.[archetype.id] ?? 0;
    const prefer = input.allowAi ? archetype.preferWithAi ?? 0 : 0;
    return { archetype, affinity, recency, learned, score: Math.min(affinity, 3) * 1.2 - recency * 1.5 + learned + prefer + tieBreak };
  }).sort((a, b) => b.score - a.score);
  const best = scored[0];
  const reasons = [
    best.affinity ? `A pauta combina com "${best.archetype.label}" (${best.affinity} sinal(is) no texto).` : `"${best.archetype.label}" escolhido para variar em relação às peças recentes.`,
    ...(best.recency ? [`Uso recente pesou ${best.recency.toFixed(2)} contra este arquétipo.`] : []),
    ...(best.learned ? [`Memória da marca: ${best.learned > 0 ? "aprovada" : "reprovada"} em peças recentes (${best.learned > 0 ? "+" : ""}${best.learned.toFixed(2)}).`] : []),
    ...scored.filter((item) => item.learned < 0 && item !== best).slice(0, 2).map((item) => `Memória da marca: "${item.archetype.label}" perdeu ${Math.abs(item.learned).toFixed(2)} por reprovações recorrentes.`),
  ];
  // Já usados (ex.: telas anteriores do carrossel) voltam ao fim da fila: melhor repetir um arquétipo da
  // série do que ficar sem alternativa quando a peça é reprovada.
  const excludedAgain = available.filter((item) => (input.exclude ?? []).includes(item.id)
    && (input.allowAi || item.operation === "deterministic_composite") && (!item.minVariants || variants >= item.minVariants)
    && (!item.needsMobileCapture || [input.references.primary, ...input.references.variants].some((reference) => reference?.form === "mobile"))
    && (!item.needsCutout || input.references.primary?.photoKind !== "scene"));
  return { archetype: best.archetype, score: best.score, reasons, alternatives: [...scored.slice(1).map((item) => item.archetype.id), ...backups, ...excludedAgain.map((item) => item.id).filter((id) => !backups.includes(id))] };
}

export type CreativeSpec = {
  workspaceId: string;
  brand: string;
  brandIdentity?: Pick<BrandIdentity, "colors" | "notes"> & BrandText;
  visualDirection?: string;
  presentation?: "fashion_campaign";
  objective?: string;
  audience?: string;
  /** Produto (código + variante) ou funcionalidade divulgada. */
  subject: { kind: "product"; productCode?: string; variant?: string } | { kind: "feature"; key?: string; label?: string } | { kind: "concept" };
  mainMessage: string;
  valueProposition?: string;
  mode: VisualMode;
  modeLabel: string;
  modeReasons: string[];
  composition: { archetype: string; label: string; operation: CompositionOperation; textLayout: "top" | "left" | "bottom"; intent: string; fallback?: string; reasons: string[]; alternatives: string[] };
  requiredReferences: Array<{ id: string; role: ClassifiedReference["role"]; label?: string }>;
  complementaryReferences: Array<{ id: string; role: ClassifiedReference["role"] }>;
  fidelityConstraints: string[];
  desiredElements: string[];
  avoid: string[];
  headline: string;
  supportingText?: string;
  cta?: string;
  format: { width: number; height: number; aspectRatio: "4:5" };
  network: string[];
  immutable: string[];
  /** Pendências que impedem a geração (falta de referência obrigatória). */
  blockers: ReferenceGuidance[];
  seriesKey?: string;
  /** Aprendizado da marca (reprovações recorrentes) que a imagem precisa respeitar. */
  learned?: string[];
};

export type BuildCreativeSpecInput = {
  workspaceId: string;
  brand: { name: string; identity?: CreativeSpec["brandIdentity"]; presentation?: CreativeSpec["presentation"] };
  idea: VisualIntentIdea & { id: string; targetAudience?: string; cta?: string };
  screen: { headline: string; body?: string; cta?: string };
  decision: VisualIntentDecision;
  references: ResolvedReferences;
  history: readonly VisualFingerprint[];
  allowAi: boolean;
  networks?: string[];
  seriesKey?: string;
  seriesArchetype?: string;
  excludeArchetypes?: readonly string[];
  /** Linguagens que a marca não usa. */
  avoidArchetypes?: readonly string[];
  /** Memória criativa da marca (ver creative-memory.ts). */
  memory?: { archetypeBias?: Readonly<Record<string, number>>; guidance?: readonly string[] };
};

const PRODUCT_IMMUTABLE = ["forma e modelagem da peça", "cor comercial", "estampa (desenho, posição e proporção)", "logotipos e etiquetas visíveis", "variante anunciada"];
const PRODUCT_CREATIVE = ["cenário", "iluminação", "fundo", "elementos decorativos", "enquadramento", "tipografia", "chamada comercial"];

export function buildCreativeSpec(input: BuildCreativeSpecInput): CreativeSpec {
  const { decision, references } = input;
  const brandIdentity = input.brand.identity;
  const direction = input.idea.visualDirection?.trim();
  const visualDirection = direction === "Seguir a identidade visual da marca." || direction === "Usar as imagens de referência da ideia." ? undefined : direction;
  const choice = chooseComposition({
    mode: decision.mode, presentation: input.brand.presentation, idea: input.idea, references, history: input.history, seriesKey: input.seriesKey,
    seriesArchetype: input.seriesArchetype, allowAi: input.allowAi, exclude: input.excludeArchetypes, avoid: input.avoidArchetypes, bias: input.memory?.archetypeBias, seed: input.idea.id,
  });
  const primary = references.primary;
  const subject: CreativeSpec["subject"] = decision.mode === "physical_product"
    ? { kind: "product", productCode: primary?.productCode, variant: primary?.variantLabel }
    : decision.mode === "software"
      // A funcionalidade da tela escolhida PARA ESTE SLIDE (etiqueta feature:) — 03/12/2026: o carrossel dos planos tinha a
      // tela de presentes no slide "Premium: convidados e presentes" e o Quality Gate barrava por não ser "planos".
      ? (() => { const own = primary?.tags?.find((tag) => tag.startsWith("feature:"))?.slice(8); return own && own !== decision.feature?.feature.key ? { kind: "feature" as const, key: own, label: primary?.name } : { kind: "feature" as const, key: decision.feature?.feature.key, label: decision.feature?.feature.label ?? primary?.name }; })()
      : { kind: "concept" };
  const fidelityConstraints = decision.mode === "physical_product"
    ? [
      "Usar a fotografia original selecionada como referência principal.",
      "Preservar cor, formato, estampa, logotipos e etiquetas — não inventar detalhes.",
      "Não trocar o produto por outro semelhante nem por print de loja/catálogo.",
      "Se a IA não preservar o produto, recompor com a fotografia original.",
    ]
    : decision.mode === "software"
      ? [
        "A interface exibida é a captura real selecionada, inserida por composição geométrica.",
        "Nada de tela vazia, painel genérico ou interface inventada pela IA.",
        "Captura legível: sem distorção que impeça a leitura.",
      ]
      : ["Liberdade visual dentro da identidade da marca.", "Não simular produto ou interface reais: nada de página de site, app, botões, formulários ou cartões de interface desenhados na imagem.", "Não mostre celular nem computador com a tela vazia, genérica ou inventada: se o assunto pedir aparelho, encene de outro jeito (pessoas em situação real, ambiente, o objeto do assunto).", "Dar contexto ao texto da peça: a imagem precisa ser entendida em 1 segundo e mostrar o assunto do texto. Fotografia com pessoas, objeto em uso, metáfora, 3D, editorial ou tipografia: use a linguagem que comunica melhor ESTA mensagem para ESTE público — o que se evita é o recurso genérico, repetido ou sem relação clara com o texto."];
  const avoid = decision.mode === "physical_product"
    ? ["prints de catálogo", "troca da estampa", "mudança de cor", "produto diferente", "cabides ou araras vazios", "repetir a composição das peças anteriores"]
    : decision.mode === "software"
      ? ["papéis e pastas genéricos", "telas vazias", "fotografias sem relação com o sistema", "interface fictícia"]
      // 04/12/2026 (Rumo ao Altar): o resgate conceitual DESENHOU uma página com "botão principal vazio e cartões de RSVP"
      // e caiu em fidelidade da interface (4/10). Imagem conceitual não desenha site/app nenhum.
      : ["logotipos inventados", "texto dentro da imagem gerada", "celular ou computador com a tela vazia, apagada ou genérica", "página de site, app, botões, formulários ou cartões de interface desenhados", "cena vazia sem nada que explique o texto", "moedas, esferas, balões de fala, sacolas ou ícones 3D soltos como solução genérica"];
  return {
    workspaceId: input.workspaceId,
    brand: input.brand.name,
    ...(brandIdentity ? { brandIdentity: { colors: brandIdentity.colors, notes: brandIdentity.notes, ...brandTextOf(brandIdentity) } } : {}),
    ...(visualDirection ? { visualDirection } : {}),
    ...(input.brand.presentation ? { presentation: input.brand.presentation } : {}),
    objective: input.idea.objective,
    audience: input.idea.targetAudience,
    subject,
    mainMessage: input.screen.headline,
    valueProposition: input.idea.concept,
    mode: decision.mode,
    modeLabel: VISUAL_MODE_LABELS[decision.mode],
    modeReasons: decision.reasons,
    composition: {
      archetype: choice.archetype.id, label: choice.archetype.label, operation: choice.archetype.operation, textLayout: choice.archetype.textLayout,
      intent: choice.archetype.intent, ...(choice.archetype.fallback ? { fallback: input.brand.presentation === "fashion_campaign" && decision.mode === "physical_product" ? "fashion_poster" : choice.archetype.fallback } : {}), reasons: choice.reasons, alternatives: choice.alternatives,
    },
    requiredReferences: [...(primary ? [primary] : []), ...references.variants].map((reference) => ({ id: reference.id, role: reference.role, ...(reference.variantLabel ? { label: reference.variantLabel } : reference.name ? { label: reference.name } : {}) })),
    complementaryReferences: references.complementary.map((reference) => ({ id: reference.id, role: reference.role })),
    fidelityConstraints,
    desiredElements: decision.mode === "physical_product" ? PRODUCT_CREATIVE : decision.mode === "software" ? ["captura real da funcionalidade", "destaque do benefício concreto", "identidade da marca"] : ["conceito da pauta em imagem", "identidade da marca"],
    avoid,
    headline: input.screen.headline,
    ...(input.screen.body ? { supportingText: input.screen.body } : {}),
    ...(input.screen.cta ?? input.idea.cta ? { cta: input.screen.cta ?? input.idea.cta } : {}),
    format: { width: 1080, height: 1350, aspectRatio: "4:5" },
    network: input.networks ?? ["instagram", "facebook"],
    immutable: decision.mode === "physical_product" ? PRODUCT_IMMUTABLE : decision.mode === "software" ? ["conteúdo e layout da interface capturada"] : [],
    blockers: references.missing.filter((item) => item.blocking),
    ...(input.seriesKey ? { seriesKey: input.seriesKey } : {}),
    ...(input.memory?.guidance?.length ? { learned: [...input.memory.guidance] } : {}),
  };
}

/** Texto estratégico da marca (Perfil da Marca / Clara): posicionamento, público, tom e diferenciais REAIS. */
export type BrandText = { positioning?: string; targetAudience?: string; toneOfVoice?: string; differentiators?: string[]; businessDescription?: string };
const clip = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
/** Extrai o texto estratégico do objeto de identidade (o backend junta o texto da Clara a ele). Puro, testado. */
export function brandTextOf(identity: unknown): BrandText {
  const x = (identity ?? {}) as Record<string, unknown>;
  const diffs = Array.isArray(x.differentiators) ? x.differentiators.map((d) => clip(d, 160)).filter(Boolean).slice(0, 6) : clip(x.differentiators, 400) ? [clip(x.differentiators, 400)] : [];
  const out: BrandText = {};
  if (clip(x.positioning, 400)) out.positioning = clip(x.positioning, 400);
  if (clip(x.targetAudience, 400)) out.targetAudience = clip(x.targetAudience, 400);
  if (clip(x.toneOfVoice ?? x.tone, 240)) out.toneOfVoice = clip(x.toneOfVoice ?? x.tone, 240);
  if (diffs.length) out.differentiators = diffs;
  if (clip(x.businessDescription, 400)) out.businessDescription = clip(x.businessDescription, 400);
  return out;
}

/**
 * PLANO DE CORES da marca — a mesma leitura da paleta para o Diretor Criativo, o gerador e o juiz.
 *
 * Antes (até 02/12/2026) cada etapa lia a paleta do seu jeito: o gerador recebia só "nome hex (papel)", o Diretor
 * Criativo não recebia cor nenhuma e propunha "vinho dominante" para o Rumo ao Altar (cujas notas dizem "fundo
 * sempre claro"), o Codex gerava creme, e o juiz reprovava a hierarquia. Aqui a paleta configurada e as notas viram
 * papéis concretos: superfície dominante, cor principal, apoio e destaque — com proporção.
 */
export type BrandColor = { name: string; hex: string; role?: string };
export type PalettePlan = { surface: "light" | "dark" | "free"; dominant: BrandColor[]; primary?: BrandColor; support: BrandColor[]; accent: BrandColor[] };

const HEX_RE = /^#[\da-f]{6}$/i;
function relativeLuminance(hex: string): number {
  const channel = (start: number) => { const v = parseInt(hex.slice(start, start + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}
function saturation(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);
  const max = Math.max(r!, g!, b!), min = Math.min(r!, g!, b!);
  return max === 0 ? 0 : (max - min) / max;
}
/**
 * Neutra (preto, branco, cinza, grafite). A saturação em PROPORÇÃO explode nos quase-pretos: #0B0F19 dava 56% e #1F2937
 * 44%, e o "Preto tecnológico" e o "Grafite" do Vorix viraram APOIO (até 35%) numa marca de "preto, branco e tons de
 * cinza" — a cena escura de tecnologia foi reprovada 3 vezes por "grafite demais" (04/12/2026). Quase-preto conta pela
 * cor REAL (diferença entre canais), não pela proporção.
 */
function isNeutral(hex: string): boolean {
  if (saturation(hex) < 0.2) return true;
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);
  return relativeLuminance(hex) < 0.06 && Math.max(r!, g!, b!) - Math.min(r!, g!, b!) < 0.1;
}

export function palettePlan(identity: { colors?: ReadonlyArray<{ name?: string; hex?: string; role?: string }>; notes?: string } | undefined): PalettePlan | undefined {
  const colors: BrandColor[] = (identity?.colors ?? []).filter((c): c is BrandColor => typeof c?.hex === "string" && HEX_RE.test(c.hex) && typeof c.name === "string")
    .map((c) => ({ name: c.name, hex: c.hex.toUpperCase(), ...(c.role ? { role: String(c.role).toUpperCase() } : {}) }));
  if (!colors.length) return undefined;
  const notes = (identity?.notes ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const surface: PalettePlan["surface"] = /fundo\s+(?:sempre\s+)?(?:preto|escuro|azul[- ]marinho|grafite)|identidade\s+preta/.test(notes) ? "dark"
    : /fundo\s+(?:sempre\s+)?(?:claro|branco)|nunca\s+escuro/.test(notes) ? "light" : "free";
  const accent = colors.filter((c) => c.role === "ACCENT");
  const primary = colors.find((c) => c.role === "PRIMARY");
  const rest = colors.filter((c) => !accent.includes(c));
  const dominant = surface === "dark" ? rest.filter((c) => relativeLuminance(c.hex) < 0.06)
    : surface === "light" ? rest.filter((c) => relativeLuminance(c.hex) > 0.6)
      : rest.filter((c) => isNeutral(c.hex) && c !== primary);
  const support = rest.filter((c) => !dominant.includes(c) && c !== primary);
  return { surface, dominant, ...(primary && !dominant.includes(primary) ? { primary } : {}), support, accent };
}

const colorList = (colors: readonly BrandColor[]) => colors.map((c) => `${c.name} ${c.hex}`).join(", ");

/** O plano em linhas de instrução (mesmo texto para o Diretor Criativo, o gerador e o juiz). */
export function palettePlanLines(plan: PalettePlan | undefined): string[] {
  if (!plan) return [];
  const surfaceRule = plan.surface === "light" ? " — fundo CLARO, nunca escuro" : plan.surface === "dark" ? " — fundo ESCURO, nunca claro" : "";
  return [
    "PLANO DE CORES DA MARCA (obrigatório na cena, no fundo e em todo elemento gráfico; é isto que o controle de qualidade confere):",
    ...(plan.dominant.length ? [`- Fundo e superfícies dominantes (cerca de 55–70% da imagem): ${colorList(plan.dominant)}${surfaceRule}.`] : []),
    ...(plan.primary ? [`- Cor principal da marca: ${colorList([plan.primary])} — a cor de marca mais reconhecível da peça (em objetos, luz, blocos ou detalhes); nunca some nem é superada pelo destaque.`] : []),
    ...(plan.support.length ? [`- Apoio (cerca de 20–35%): ${colorList(plan.support)}.`] : []),
    ...(plan.accent.length ? [`- Destaque pontual (até ~10%, em 1 ou 2 pontos): ${colorList(plan.accent)} — nunca como cor dominante.`] : []),
    "- Fora desta lista: só tons naturais pequenos (pele, cabelo, folhagem, madeira), sem dominar; nenhuma cor alheia à marca como fundo ou protagonista.",
  ];
}

/**
 * CONTRATO DE CORES (09/12/2026, PBC-036c): o Diretor recebia o plano inteiro (7 cores com papel), o contrato da peça só
 * as 4 primeiras cores sem papel — e a revisão marcou o amarelo-dourado (cor de APOIO do plano) como "fora da paleta".
 * Os papéis do plano em nomes, para o contrato, a revisão e os requisitos do gerador: a MESMA fonte do texto do Diretor.
 */
export function palettePlanRoles(plan: PalettePlan | undefined): { surface: PalettePlan["surface"]; dominant: string[]; primary?: string; support: string[]; accent: string[] } | undefined {
  if (!plan) return undefined;
  const names = (colors: readonly BrandColor[]) => colors.map((c) => c.name);
  return { surface: plan.surface, dominant: names(plan.dominant), ...(plan.primary ? { primary: plan.primary.name } : {}), support: names(plan.support), accent: names(plan.accent) };
}

export function sceneArtDirection(spec: Pick<CreativeSpec, "brandIdentity" | "visualDirection">): string[] {
  const colors = spec.brandIdentity?.colors ?? [];
  const notes = spec.brandIdentity?.notes?.trim();
  const t: BrandText = spec.brandIdentity ?? {};
  // Perfil da Marca na CRIAÇÃO da imagem (02/12: só chegava ao conceito): quem é a marca, para quem fala e como fala.
  const strategy = [
    t.businessDescription ? `negócio: ${t.businessDescription}` : "",
    t.positioning ? `posicionamento: ${t.positioning}` : "",
    t.targetAudience ? `público: ${t.targetAudience}` : "",
    t.toneOfVoice ? `tom: ${t.toneOfVoice}` : "",
    t.differentiators?.length ? `diferenciais reais: ${t.differentiators.join(" | ")}` : "",
  ].filter(Boolean);
  return [
    ...(strategy.length ? [`Marca (a cena precisa parecer desta marca e falar com este público): ${strategy.join("; ")}.`] : []),
    ...(colors.length ? palettePlanLines(palettePlan({ colors, ...(notes ? { notes } : {}) })) : []),
    ...(notes ? [`Perfil da marca: ${notes}`] : []),
    ...(spec.visualDirection ? [`Direção visual da pauta: ${spec.visualDirection}`] : []),
  ];
}

/**
 * Instrução concreta para o gerador de imagem, derivada da especificação — nunca um prompt genérico.
 * `referenceOrder` descreve, na ordem de envio, o papel de cada imagem anexada.
 */
export function buildImageInstruction(spec: CreativeSpec, referenceOrder: readonly ClassifiedReference[], correction?: string): string {
  const attachments = referenceOrder.map((reference, index) => {
    const what = reference.role === "product_photo"
      ? `FOTO ORIGINAL do produto anunciado${reference.productCode ? ` (${reference.productCode}${reference.variantLabel ? `, ${reference.variantLabel}` : ""})` : ""}`
      : reference.role === "product_variant" ? `variação real do mesmo produto${reference.variantLabel ? ` (${reference.variantLabel})` : ""}`
        : reference.role === "software_capture" ? "captura real da interface (só para entender o tema; a tela será inserida depois)"
          : reference.role === "style_reference" ? "referência de estilo (luz, clima) — não altera o produto"
            : "inspiração visual — não altera o produto";
    return `Imagem ${index + 1}: ${what}.`;
  });
  const lines = [
    `Marca: ${spec.brand}. Modo: ${spec.modeLabel}. Composição: ${spec.composition.label} — ${spec.composition.intent}`,
    `Mensagem da peça: ${spec.mainMessage}${spec.supportingText ? ` / ${spec.supportingText}` : ""}.`,
    ...sceneArtDirection(spec),
    // Padrão de AGÊNCIA (03/12/2026: o cliente aprovou, mas pediu "imagens mais profissionais").
    "Padrão de campanha de agência (nível de marca nacional): fotografia publicitária com direção de arte — luz com intenção (principal suave + recorte), lente 50–85 mm, profundidade de campo, textura e materiais reais, composição em terços com um único ponto focal forte. Nada de cara de banco de imagens, ilustração genérica, 3D de vidro/glassmorphism, ícones flutuando ou objetos soltos sem contexto.",
    ...(spec.presentation === "fashion_campaign" ? ["Direção de campanha streetwear: um ponto focal forte, enquadramento de moda, contraste intencional, textura tátil e espaço para uma manchete curta. Quando o briefing pedir futurismo, use luz de recorte, reflexo metálico e perspectiva; evite interfaces, tabelas, grades de produtos, molduras de e-commerce e sci-fi decorativo."] : []),
    ...(attachments.length ? ["Imagens anexadas, nesta ordem:", ...attachments] : []),
  ];
  if (spec.mode === "physical_product") {
    lines.push(
      "PRODUTO IMUTÁVEL — reproduza a peça da Imagem 1 exatamente: " + spec.immutable.join("; ") + ".",
      "Não redesenhe, não simplifique e não 'melhore' a estampa; mesma posição e proporção no peito. Sem marcas de terceiros que não estejam na foto.",
      "Pode criar: " + spec.desiredElements.join(", ") + ". A peça é a protagonista, inteira e bem iluminada.",
    );
  } else if (spec.mode === "software" && spec.composition.operation === "ai_device_composite") {
    // Aparelho NA cena: a IA cria o aparelho e o ambiente; a tela vem verde para a captura REAL entrar em perspectiva.
    lines.push(
      "A cena TEM UM aparelho físico de verdade (o tipo está em APARELHO, abaixo), moderno e sem logotipo de fabricante visível, integrado à situação do conceito (em uso, na mão, sobre uma superfície — o que for mais natural).",
      "A TELA desse aparelho fica preenchida INTEIRA com verde chroma puro (#00FF00): um único retângulo liso e uniforme, sem ícones, sem interface, sem reflexo, sem degradê — a tela REAL da empresa é inserida depois exatamente ali, em perspectiva.",
      "A tela aparece inteira dentro do quadro (nenhum canto cortado), ocupando de 30% a 50% da imagem, com ângulo de no máximo ~25° para continuar legível, e nada na frente dela (sem dedo, objeto ou reflexo cobrindo).",
      "Não desenhe nenhuma outra tela, monitor, notebook ou celular na cena, e não use verde chroma em nenhum outro lugar.",
    );
  } else if (spec.mode === "software") {
    lines.push(
      "Crie SOMENTE o cenário. Não desenhe celulares, notebooks, tablets, monitores nem telas (nem vazios, nem desligados): a tela REAL do sistema entra depois numa janela própria — aparelho vazio na cena parece peça inacabada (o cliente reprovou).",
      "Deixe a área reservada livre e plana (mesa/superfície limpa), com luz coerente para receber um dispositivo.",
    );
  } else {
    lines.push(
      `Traduza o conceito na linguagem "${spec.composition.label}" descrita acima, com os elementos e a paleta da direção visual (a direção diz O QUE mostrar; a composição diz COMO encenar).`,
      "Direção de arte: um ponto focal forte, ângulo ou enquadramento incomum, luz com intenção e uma ideia visual que faça parar o scroll. Nada de banco de imagens genérico (pessoas sorrindo para a câmera, mesa de escritório arrumada sem propósito, aperto de mão).",
      "Reserve as cores de apoio a pequenos detalhes quando o perfil pedir. Sem letras, números ou logotipos.",
      ...spec.fidelityConstraints.filter((item) => /tela vazia|contexto ao texto/.test(item)),
    );
  }
  lines.push("Evite: " + spec.avoid.join(", ") + ".");
  const lessons = (spec.learned ?? []).filter((item) => !isPositiveLesson(item));
  const positives = (spec.learned ?? []).filter(isPositiveLesson);
  if (lessons.length) lines.push("APRENDIZADO DA MARCA (problemas que o cliente já reprovou mais de uma vez — não repita):", ...lessons.map((item) => `- ${item}`));
  if (positives.length) lines.push("ACERTOS DESTA MARCA (referência do que o cliente aprovou — não copie o layout):", ...positives.map((item) => `- ${item}`));
  lines.push("Nenhum texto, letra, número, logotipo ou marca d'água na imagem — o texto é aplicado depois pelo renderizador.");
  if (correction) lines.push(`CORREÇÃO DIRECIONADA desta tentativa: ${correction}`);
  return lines.join("\n");
}
