import { FEEDBACK_CATEGORY_LABELS, IMAGE_CATEGORIES, interpretRejection, normalizeFeedback, type FeedbackCategory } from "./feedback-interpretation.js";

/**
 * Memória criativa por marca — o que o cliente aprovou e reprovou pelo WhatsApp, transformado em orientação
 * para as próximas peças. A matéria-prima já existe: cada pedido de aprovação guarda a decisão e o motivo,
 * e cada publicação guarda as linguagens visuais por tela e os produtos usados. Aqui só se agrega.
 *
 * Regras para não engessar a marca:
 * - um erro vira aprendizado só quando se repete em pelo menos DUAS pautas diferentes (refazer a mesma
 *   pauta duas vezes pelo mesmo motivo é uma preferência daquela peça, não da marca);
 * - pedido pontual ("só desta vez", "hoje") e "não quero postar" nunca viram aprendizado;
 * - tudo expira: só valem decisões da janela recente (60 dias); sem nova ocorrência, a lição some;
 * - linguagem visual reprovada perde pontos na escolha, nunca é proibida (proibir é decisão da marca,
 *   em `avoidArchetypes`); aprovada várias vezes ganha um pouco, sem atropelar a variedade.
 * - isolamento: a memória é montada só com eventos do workspace pedido.
 */

export type CreativeFeedbackEvent = {
  workspaceId: string;
  publicationId: string;
  ideaId?: string;
  decision: "approve" | "reject";
  reason?: string;
  at: string;
  format: "single_image" | "carousel" | "video";
  /** Linguagem visual (arquétipo) de cada tela, na ordem. */
  archetypes: readonly string[];
  productCodes: readonly string[];
  /** Padrões de vídeo marcados na avaliação (`VIDEO_TASTE_PATTERNS`): o que agradou ou o que errou. */
  patterns?: readonly string[];
  /** De onde veio: aprovação pelo WhatsApp (publicação) ou revisão do vídeo na tela. */
  source?: "whatsapp" | "video_review";
};

export type LessonTarget = "image" | "video" | "redo";

export type CreativeLesson = {
  category: FeedbackCategory;
  label: string;
  /** Pautas diferentes em que o problema apareceu. */
  occurrences: number;
  lastAt: string;
  examples: string[];
  guidance: string;
  appliesTo: LessonTarget[];
};

/**
 * Regras de PLANO derivadas do motivo real (05/12/2026). Antes, toda reprovação de imagem virava penalidade para a
 * linguagem visual usada na peça: no Rumo ao Altar "mesmo print em várias telas" e "imagem sem relação com o texto"
 * penalizaram notebook/janela/recorte (−1,8) — justamente as composições com a tela REAL — e empurraram a marca para
 * metáforas ("garfo e faca"). Agora o motivo vira o princípio que ele expressa, e quem aplica é o plano/preflight.
 */
export type MemoryPlanRules = {
  /** "mesmo print em mais de uma imagem", "já foi usada essa imagem": nenhuma captura/foto repetida no carrossel nem nas peças recentes. */
  distinctAssets: boolean;
  /** "os prints não fazem sentido com o texto": cada tela mostra a captura do PRÓPRIO assunto. */
  assetMatchesSlide: boolean;
  /** "celular com tela vazia": aparelho na cena só com a tela real dentro. */
  noEmptyDevices: boolean;
  /** "use telas reais", "pegue no site": material real da marca antes de cena inventada. */
  preferRealMaterial: boolean;
  /** "tem que se esforçar para entender", "não tem referência ao texto": clareza antes de metáfora. */
  clarityFirst: boolean;
};

export type MemoryLearning = {
  /** Identificador estável (categoria + escopo) — rastreável de uma execução para outra. */
  id: string;
  category: FeedbackCategory;
  label: string;
  /** confirmed: ≥ 2 pautas diferentes (ou repetido na refação, para falha de estrutura); tentative: visto 1 vez. */
  status: "confirmed" | "tentative";
  scope: "brand";
  occurrences: number;
  lastAt: string;
  /** Códigos/peças de origem (publicationId), para auditoria. */
  evidence: string[];
  examples: string[];
};

export const MEMORY_VERSION = 2;

export type CreativeMemory = {
  workspaceId: string;
  windowDays: number;
  sample: { approved: number; rejected: number; ignored: number };
  /** Erros recorrentes (≥ 2 pautas): entram nas próximas gerações. */
  lessons: CreativeLesson[];
  /** Vistos uma vez só: entram como sugestão LEVE (nunca proibição), só quando relevantes para a pauta. */
  observed: Array<{ category: FeedbackCategory; label: string; lastAt: string; example?: string }>;
  /** Aprendizados estruturados (versão 2), com status, evidência e exemplos completos. */
  learnings: MemoryLearning[];
  /** Princípios de plano extraídos dos motivos (aplicados pelo plano e pelo preflight, não por penalidade de linguagem). */
  planRules: MemoryPlanRules;
  version: number;
  /** Ajuste de pontuação por linguagem visual (negativo = reprovada de forma recorrente). */
  archetypeBias: Record<string, number>;
  /** Peças reprovadas por produto em pautas diferentes: vão para o fim do rodízio (não são bloqueadas). */
  avoidProducts: string[];
  /**
   * Padrões de vídeo: evitar = reprovado em ≥ 2 pautas e mais reprovado que aprovado; preferir = aprovado
   * em ≥ 2 pautas sem reprovação. Uma crítica pontual fica só em `observedPatterns` (não proíbe nada).
   */
  videoPatterns: { avoid: string[]; prefer: string[]; observed: string[] };
};

export const MEMORY_WINDOW_DAYS = 60;
export const MEMORY_MIN_DISTINCT_IDEAS = 2;
const MAX_EXAMPLES = 3;

const STRUCTURAL: readonly FeedbackCategory[] = ["tela_vazia", "tela_errada", "imagem_vazia", "repeticao", "sem_relacao_texto", "conceito_confuso", "material_real"];
const GUIDANCE: Record<FeedbackCategory, { text: string; appliesTo: LessonTarget[] }> = {
  texto: { text: "Texto da arte: frase curta e natural, que um brasileiro diria — sem tradução literal nem trocadilho forçado.", appliesTo: ["redo", "video"] },
  legenda: { text: "Legenda: direta, no tom da marca, sem repetir o texto da arte.", appliesTo: ["redo"] },
  imagem: { text: "Imagem: o assunto da pauta precisa estar claro e bem resolvido na cena.", appliesTo: ["image", "video"] },
  imagem_vazia: { text: "Toda tela precisa de uma imagem com assunto visível ocupando a cena — nunca fundo liso com texto no canto.", appliesTo: ["image", "video"] },
  tela_vazia: { text: "Nunca mostre celular, computador ou tablet com a tela vazia/apagada: ou a tela REAL da marca aparece nele, ou não há aparelho na cena.", appliesTo: ["image", "video"] },
  tela_errada: { text: "Cada slide mostra a tela/print do PRÓPRIO assunto do seu texto (presentes → lista de presentes; planos → planos), legível — nunca a mesma tela em todos.", appliesTo: ["image", "video"] },
  cores: { text: "Cores: siga a paleta da marca com contraste e intenção; nada apagado ou fora da paleta.", appliesTo: ["image", "video"] },
  pessoas: { text: "Pessoas: naturais e coerentes com o público da marca; rostos e mãos sem deformação.", appliesTo: ["image", "video"] },
  estilo_visual: { text: "Estilo: fuja do visual genérico de banco de imagens; uma ideia visual própria da marca.", appliesTo: ["image", "video"] },
  qualidade_imagem: { text: "Qualidade: imagem nítida, sem recorte serrilhado, emenda visível ou distorção.", appliesTo: ["image", "video"] },
  produto: { text: "Produto: a peça mostrada precisa combinar com o assunto da pauta.", appliesTo: ["image", "redo"] },
  logo: { text: "Logo: versão oficial, legível e discreta, sem caixa pesada.", appliesTo: ["image", "video"] },
  repeticao: { text: "Variedade: mude enquadramento e linguagem em relação às peças recentes.", appliesTo: ["image", "video"] },
  informacao: { text: "Informação: nunca invente preço, prazo, promoção ou característica que a pauta não traz.", appliesTo: ["image", "redo", "video"] },
  sem_relacao_texto: { text: "Relação com o texto: quem olha a imagem precisa reconhecer nela o assunto do título daquela tela — cena e texto contam a mesma coisa.", appliesTo: ["image", "video", "redo"] },
  conceito_confuso: { text: "Clareza: a imagem se entende em um segundo, sem decifrar. Metáfora, desenho ou objeto simbólico só com relação óbvia com a mensagem; na dúvida, mostre o produto/serviço real em uso.", appliesTo: ["image", "video", "redo"] },
  material_real: { text: "Material real: use as telas, fotos e informações REAIS da marca (biblioteca, site) para mostrar o que ela faz, em vez de cena inventada.", appliesTo: ["image", "video", "redo"] },
  tipografia: { text: "Tipografia: título com peso e presença (nada de fonte fina e apagada), legível no celular.", appliesTo: ["image", "redo", "video"] },
  audio: { text: "Áudio: música abaixo da fala, sem estourar, narração clara.", appliesTo: ["video"] },
  voz: { text: "Voz: fala natural, frases curtas, pausas no lugar certo; nada de leitura robótica.", appliesTo: ["video"] },
  trilha: { text: "Trilha: com ritmo e intenção, acompanhando os cortes; sem laço eletrônico repetitivo.", appliesTo: ["video"] },
  ritmo: { text: "Ritmo: pistas rápidas, respiro antes da revelação; nenhuma cena parada sem função.", appliesTo: ["video"] },
  edicao: { text: "Edição: cada corte entrega uma informação nova; sem planos repetidos.", appliesTo: ["video"] },
  animacao: { text: "Animação: movimento com intenção, poucas transições e coerentes; nada de efeito por efeito.", appliesTo: ["video"] },
  abertura: { text: "Abertura: o primeiro segundo já prende (detalhe intrigante + frase curta + impacto sonoro).", appliesTo: ["video"] },
  cta: { text: "Encerramento: resposta/benefício + uma ação clara; não repetir a pergunta do gancho.", appliesTo: ["video"] },
};

const clip = (value: string, max = 150) => (value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value);
const cleanExample = (value: string) => value.replace(/[\r\n]+/g, " ").replace(/["“”]/g, "'").replace(/\s+/g, " ").trim().slice(0, 220);

/**
 * Só estas queixas são sobre a LINGUAGEM visual em si (a composição escolhida) e podem pesar contra o arquétipo.
 * Repetição de print, print errado, imagem sem relação com o texto, qualidade e cores são sobre o ATIVO ou a execução:
 * penalizar a linguagem por elas ensinava o contrário do que o cliente pediu (05/12/2026).
 */
const COMPOSITION_FAULTS: readonly FeedbackCategory[] = ["imagem_vazia", "tela_vazia", "estilo_visual", "conceito_confuso"];
/** Tipo de pauta em que cada aprendizado faz sentido (sem lista = vale para todas). */
const RELEVANT_MODES: Partial<Record<FeedbackCategory, readonly string[]>> = {
  tela_errada: ["software", "conceptual"],
  tela_vazia: ["software", "conceptual"],
  produto: ["physical_product"],
};
const ASSET_WORDS = /\b(print|prints|tela|telas|captura|capturas|foto|fotos|imagem|imagens|estampa|estampas)\b/;

/** Linhas do banco (pedido de aprovação + publicação) → eventos. Linha sem decisão é descartada. */
export function feedbackEventsFromRows(rows: ReadonlyArray<Record<string, unknown>>): CreativeFeedbackEvent[] {
  const events: CreativeFeedbackEvent[] = [];
  for (const row of rows) {
    const decision = row.decision === "approve" || row.decision === "reject" ? row.decision : undefined;
    const workspaceId = typeof row.workspace_id === "string" ? row.workspace_id : undefined;
    const publicationId = typeof row.publication_id === "string" ? row.publication_id : undefined;
    if (!decision || !workspaceId || !publicationId) continue;
    const payload = (row.payload && typeof row.payload === "object" ? row.payload : {}) as Record<string, unknown>;
    const creative = (payload.creative && typeof payload.creative === "object" ? payload.creative : {}) as Record<string, unknown>;
    const archetypes = Array.isArray(creative.archetypes) ? creative.archetypes.map(String) : [];
    const images = Array.isArray(payload.imageUrls) ? payload.imageUrls.length : 0;
    const at = row.decided_at instanceof Date ? row.decided_at.toISOString() : typeof row.decided_at === "string" ? row.decided_at : undefined;
    if (!at) continue;
    events.push({
      workspaceId, publicationId, decision, at,
      ...(typeof payload.editorialIdeaId === "string" ? { ideaId: payload.editorialIdeaId } : {}),
      ...(typeof row.reason === "string" && row.reason.trim() ? { reason: row.reason.trim() } : {}),
      format: payload.format === "video" ? "video" : Math.max(images, archetypes.length) > 1 ? "carousel" : "single_image",
      archetypes,
      productCodes: Array.isArray(payload.catalogProductCodes) ? payload.catalogProductCodes.map(String) : [],
    });
  }
  return events;
}

export function buildCreativeMemory(
  events: readonly CreativeFeedbackEvent[],
  options: { workspaceId: string; now?: Date; windowDays?: number; minDistinctIdeas?: number },
): CreativeMemory {
  const windowDays = options.windowDays ?? MEMORY_WINDOW_DAYS;
  const minDistinct = options.minDistinctIdeas ?? MEMORY_MIN_DISTINCT_IDEAS;
  const since = (options.now ?? new Date()).getTime() - windowDays * 86_400_000;
  const recent = events
    .filter((event) => event.workspaceId === options.workspaceId && Date.parse(event.at) >= since)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const sample = { approved: 0, rejected: 0, ignored: 0 };
  const byCategory = new Map<FeedbackCategory, { ideas: Set<string>; examples: string[]; lastAt: string; evidence: string[]; assets: boolean }>();
  const archetypeRejections = new Map<string, Set<string>>();
  const archetypeApprovals = new Map<string, number>();
  const productRejections = new Map<string, Set<string>>();
  const patternRejections = new Map<string, Set<string>>();
  const patternApprovals = new Map<string, Set<string>>();
  for (const event of recent) {
    const idea = event.ideaId ?? event.publicationId;
    for (const pattern of new Set(event.patterns ?? [])) {
      const map = event.decision === "approve" ? patternApprovals : patternRejections;
      const set = map.get(pattern) ?? new Set<string>();
      set.add(idea);
      map.set(pattern, set);
    }
    if (event.decision === "approve") {
      sample.approved += 1;
      for (const archetype of new Set(event.archetypes)) archetypeApprovals.set(archetype, (archetypeApprovals.get(archetype) ?? 0) + 1);
      continue;
    }
    const reading = interpretRejection(event.reason, { screenCount: Math.max(1, event.archetypes.length) });
    // Sem motivo, "não quero postar" ou pedido pontual: a reprovação fica registrada, mas não ensina nada.
    if (!event.reason || reading.noRedo || reading.oneOff || reading.unclear) { sample.ignored += 1; continue; }
    sample.rejected += 1;
    // "continua com o mesmo problema", "de novo": a mesma queixa na refação vale como repetição (03/12/2026).
    const repeated = /\b(?:continua|de novo|novamente|outra vez|mesmo problema|mesmo erro|ainda (?:esta|ta|com|tem|ficou|nao))\b/.test(event.reason.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase());
    for (const category of reading.categories) {
      const entry = byCategory.get(category) ?? { ideas: new Set<string>(), examples: [], lastAt: event.at, evidence: [], assets: false };
      entry.ideas.add(idea);
      if (!entry.evidence.includes(event.publicationId)) entry.evidence.push(event.publicationId);
      if (ASSET_WORDS.test(normalizeFeedback(event.reason))) entry.assets = true;
      // Só falha de ESTRUTURA visual (não gosto daquela peça, como a frase): repetida na refação já vira lição.
      if (repeated && STRUCTURAL.includes(category)) entry.ideas.add(`${idea}#repetido`);
      const example = cleanExample(event.reason);
      if (entry.examples.length < MAX_EXAMPLES && !entry.examples.includes(example)) entry.examples.push(example);
      byCategory.set(category, entry);
    }
    // Só queixa sobre a LINGUAGEM visual pesa contra o arquétipo (ver COMPOSITION_FAULTS).
    if (reading.categories.some((category) => IMAGE_CATEGORIES.includes(category) && COMPOSITION_FAULTS.includes(category))) {
      const screens = Array.isArray(reading.screens) ? reading.screens : undefined;
      const blamed = screens ? screens.map((screen) => event.archetypes[screen - 1]).filter(Boolean) : event.archetypes;
      for (const archetype of new Set(blamed)) {
        const set = archetypeRejections.get(archetype) ?? new Set<string>();
        set.add(idea);
        archetypeRejections.set(archetype, set);
      }
    }
    if (reading.categories.includes("produto")) {
      for (const code of new Set(event.productCodes)) {
        const set = productRejections.get(code) ?? new Set<string>();
        set.add(idea);
        productRejections.set(code, set);
      }
    }
  }
  const lessons: CreativeLesson[] = [];
  const observed: CreativeMemory["observed"] = [];
  for (const [category, entry] of byCategory) {
    const label = FEEDBACK_CATEGORY_LABELS[category];
    if (entry.ideas.size >= minDistinct) {
      // Economia de tokens: no texto que vai aos prompts, até 2 exemplos curtos (a evidência completa fica em learnings).
      const guidance = `${GUIDANCE[category].text} Já reprovado ${entry.ideas.size}x: ${entry.examples.slice(0, 2).map((example) => `"${clip(example)}"`).join("; ")}.`;
      lessons.push({ category, label, occurrences: entry.ideas.size, lastAt: entry.lastAt, examples: entry.examples, guidance, appliesTo: GUIDANCE[category].appliesTo });
    } else {
      observed.push({ category, label, lastAt: entry.lastAt, ...(entry.examples[0] ? { example: entry.examples[0] } : {}) });
    }
  }
  lessons.sort((a, b) => b.occurrences - a.occurrences || b.lastAt.localeCompare(a.lastAt));
  const learnings: MemoryLearning[] = [...byCategory].map(([category, entry]) => ({
    id: `brand:${category}`, category, label: FEEDBACK_CATEGORY_LABELS[category], status: entry.ideas.size >= minDistinct ? "confirmed" as const : "tentative" as const,
    scope: "brand" as const, occurrences: entry.ideas.size, lastAt: entry.lastAt, evidence: entry.evidence.slice(0, 8), examples: entry.examples,
  })).sort((a, b) => (a.status === b.status ? 0 : a.status === "confirmed" ? -1 : 1) || b.occurrences - a.occurrences || b.lastAt.localeCompare(a.lastAt));
  const seen = (category: FeedbackCategory) => byCategory.has(category);
  const planRules: MemoryPlanRules = {
    distinctAssets: byCategory.get("repeticao")?.assets === true,
    assetMatchesSlide: seen("tela_errada") || seen("sem_relacao_texto"),
    noEmptyDevices: seen("tela_vazia"),
    preferRealMaterial: seen("material_real") || seen("tela_vazia"),
    clarityFirst: seen("conceito_confuso") || seen("sem_relacao_texto") || seen("imagem_vazia"),
  };
  const archetypeBias: Record<string, number> = {};
  for (const archetype of new Set([...archetypeRejections.keys(), ...archetypeApprovals.keys()])) {
    const rejected = archetypeRejections.get(archetype)?.size ?? 0;
    const approved = archetypeApprovals.get(archetype) ?? 0;
    const net = rejected - approved * 0.5;
    const bias = rejected >= minDistinct && net > 0 ? -Math.min(1.8, 0.9 * net)
      : rejected === 0 && approved >= 2 ? Math.min(0.5, 0.15 * approved) : 0;
    if (bias) archetypeBias[archetype] = Number(bias.toFixed(2));
  }
  const avoidProducts = [...productRejections].filter(([, ideas]) => ideas.size >= minDistinct).map(([code]) => code).sort();
  const approvedOf = (pattern: string) => patternApprovals.get(pattern)?.size ?? 0;
  const videoPatterns = {
    avoid: [...patternRejections].filter(([pattern, ideas]) => ideas.size >= minDistinct && ideas.size > approvedOf(pattern)).map(([pattern]) => pattern).sort(),
    prefer: [...patternApprovals].filter(([pattern, ideas]) => ideas.size >= minDistinct && !patternRejections.has(pattern)).map(([pattern]) => pattern).sort(),
    observed: [...patternRejections].filter(([, ideas]) => ideas.size < minDistinct).map(([pattern]) => pattern).sort(),
  };
  return { workspaceId: options.workspaceId, windowDays, sample, lessons, observed, learnings, planRules, version: MEMORY_VERSION, archetypeBias, avoidProducts, videoPatterns };
}

/** Orientações da memória para um motor (imagem/carrossel, vídeo ou a reescrita da refação). */
export function memoryGuidance(memory: CreativeMemory | undefined, target: LessonTarget, options: { mode?: string } = {}): string[] {
  // Relevância (05/12/2026): só o que faz sentido para o tipo desta pauta; confirmados primeiro e, depois, até 2
  // observados uma vez como sugestão leve — antes eles eram descartados, e um pedido explícito como "use telas reais
  // do Vorix" nunca chegava à próxima peça.
  const relevant = (category: FeedbackCategory) => GUIDANCE[category].appliesTo.includes(target) && (!options.mode || !RELEVANT_MODES[category] || RELEVANT_MODES[category]!.includes(options.mode));
  const firm = (memory?.lessons ?? []).filter((lesson) => relevant(lesson.category)).slice(0, 5).map((lesson) => lesson.guidance);
  const soft = (memory?.observed ?? []).filter((item) => relevant(item.category)).slice(0, 2)
    .map((item) => `(Observado 1 vez — considere, sem tratar como regra) ${GUIDANCE[item.category].text}${item.example ? ` Motivo: "${clip(item.example, 140)}".` : ""}`);
  return [...firm, ...soft];
}

/** Regras de plano em texto para o Diretor Criativo (só as ativas). */
export function planRuleLines(rules: Partial<MemoryPlanRules> | undefined): string[] {
  if (!rules) return [];
  return [
    ...(rules.clarityFirst ? ["Clareza antes de metáfora: esta marca já reprovou imagem que precisava ser decifrada ou que não tinha relação com o texto."] : []),
    ...(rules.preferRealMaterial ? ["Material real primeiro: esta marca pediu telas/fotos reais em vez de cena inventada."] : []),
    ...(rules.noEmptyDevices ? ["Aparelho na cena só com a tela REAL dentro — nunca celular/computador vazio."] : []),
    ...(rules.distinctAssets ? ["Nenhuma tela/foto repetida no carrossel nem igual às peças recentes (já reprovado por 'mesmo print')."] : []),
    ...(rules.assetMatchesSlide ? ["Cada tela mostra a captura/imagem do PRÓPRIO assunto do seu texto."] : []),
  ];
}

/** Rodízio de produtos com a memória: peças reprovadas por produto em pautas diferentes vão para o fim. */
export function applyProductMemory(codes: readonly string[], memory: CreativeMemory | undefined): string[] {
  const avoid = new Set(memory?.avoidProducts ?? []);
  return [...codes.filter((code) => !avoid.has(code)), ...codes.filter((code) => avoid.has(code))];
}
