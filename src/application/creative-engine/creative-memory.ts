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
  /** Conceito do Diretor Criativo da peça (memória positiva: o que foi aprovado, com contexto). */
  direction?: { name: string; language: string; typography?: string };
  /** Tipo da pauta (software, physical_product, conceptual). */
  mode?: string;
  /**
   * Diagnóstico da REVISÃO AUTOMÁTICA da arte final (06/12/2026), guardado SEPARADO da decisão humana: a pessoa pode
   * aprovar a peça mesmo com um defeito objetivo apontado — aprovar a peça não aprova cada técnica dela.
   */
  automatedReview?: { verdict: string; objective: string[] };
};

/** Problemas objetivos da revisão automática (o resto é observação estética). */
const AUTOMATED_OBJECTIVE = new Set(["info_obrigatoria_ausente", "texto_cortado", "informacao_falsa", "sobreposicao_leitura", "texto_ilegivel", "interface_inventada", "tela_vazia"]);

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

/**
 * MEMÓRIA POSITIVA (05/12/2026): o que a marca APROVOU, com contexto (linguagem do conceito, tipo de pauta, exemplos).
 * Serve de referência, nunca de molde: a orientação pede para reaproveitar o que funcionou com outra cena e outra
 * composição. Reprovação POSTERIOR na mesma linguagem por problema de imagem/conceito contesta o acerto (sai da orientação).
 */
export type PositiveLearning = {
  id: string;
  language: string;
  modes: string[];
  /** confirmed: aprovada em ≥ 2 pautas diferentes; tentative: 1 pauta. contested: reprovada depois, pela linguagem. */
  status: "confirmed" | "tentative" | "contested";
  approvals: number;
  /** Aprovações em que a revisão automática apontou defeito objetivo (acerto "com ressalvas"). */
  withReservations?: number;
  reservations?: string[];
  /** Reprovações pela linguagem DEPOIS da última aprovação (uma isolada não contesta um histórico bom). */
  rejectionsSince?: number;
  lastAt: string;
  examples: string[];
  faces: string[];
  evidence: string[];
  contestedAt?: string;
};

export const MEMORY_VERSION = 3;

/** Linha de orientação que vem de um ACERTO aprovado (memória positiva) — os prompts a separam das reprovações. */
export const POSITIVE_LESSON_PREFIX = "(Acerto aprovado";
export const isPositiveLesson = (line: string) => String(line).startsWith(POSITIVE_LESSON_PREFIX);

/**
 * A "linguagem" que o Diretor escreve é texto livre e quase sempre única por peça ("Metáfora visual de ensaio,
 * storytelling e…"): agrupada assim, nenhum acerto se acumulava (teste real com as 4 marcas, 05/12/2026). O acerto é
 * agrupado pela FAMÍLIA principal — a primeira citada no texto.
 */
const LANGUAGE_FAMILIES: ReadonlyArray<[string, string, RegExp]> = [
  ["metafora", "metáfora visual", /\bmetafor\w*/],
  ["comparacao", "comparação criativa", /\bcompara\w*|\bantes e depois\b|\bversus\b/],
  ["humor", "humor", /\bhumor\b|\babsurd\w*|\bengracad\w*|\bcomedi\w*/],
  ["storytelling", "storytelling / narrativa", /\bstorytelling\b|\bnarrativ\w*|\bhistoria\b/],
  ["editorial_moda", "editorial de moda", /\beditorial de moda\b|\bpublicidade de moda\b|\bmontagem de look\b/],
  ["fotografia_produto", "fotografia de produto", /\bfotografia de produto\b/],
  ["fotografia", "fotografia editorial / reportagem", /\bfotografi\w*|\breportagem\b|\beditorial\b|\bdocumental\b/],
  ["demonstracao", "demonstração do produto", /\bdemonstr\w*|\btutorial\b/],
  ["tipografia", "tipografia / minimalismo", /\btipografi\w*|\bminimalis\w*|\bmanifesto\b/],
  ["provocacao", "provocação", /\bprovoca\w*/],
  ["educativo", "educativo", /\beducativ\w*|\bdica\w*|\bpasso a passo\b/],
  ["transformacao", "transformação", /\btransforma\w*/],
  ["tridimensional", "3D / motion", /\b3d\b|\brender\w*|\bmotion\b|\banimac\w*/],
];
export function languageFamily(language: string | undefined): { id: string; label: string } | undefined {
  const text = String(language ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  let best: { id: string; label: string; at: number } | undefined;
  for (const [id, label, re] of LANGUAGE_FAMILIES) {
    const at = text.search(re);
    if (at >= 0 && (!best || at < best.at)) best = { id, label, at };
  }
  return best ? { id: best.id, label: best.label } : undefined;
}

export type CreativeMemory = {
  workspaceId: string;
  /**
   * Diagnósticos da revisão automática (fonte: "revisão automática"), SEPARADOS do retorno humano: quantas peças
   * decididas tinham defeito objetivo apontado, e quais, inclusive as que a pessoa aprovou.
   */
  automated?: { source: "revisão automática"; reviewed: number; withObjective: number; approvedWithObjective: number; codes: Record<string, number> };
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
  /** Acertos aprovados (memória positiva), por linguagem do conceito. */
  positives: PositiveLearning[];
};

export const MEMORY_WINDOW_DAYS = 60;
export const MEMORY_MIN_DISTINCT_IDEAS = 2;
const MAX_EXAMPLES = 3;

const STRUCTURAL: readonly FeedbackCategory[] = ["tela_vazia", "tela_errada", "imagem_vazia", "repeticao", "sem_relacao_texto", "conceito_confuso", "material_real"];
const GUIDANCE: Record<FeedbackCategory, { text: string; appliesTo: LessonTarget[] }> = {
  texto: { text: "Texto da arte: frase curta e natural, que um brasileiro diria — sem tradução literal nem trocadilho forçado.", appliesTo: ["redo", "video"] },
  legenda: { text: "Legenda: direta, no tom da marca, sem repetir o texto da arte.", appliesTo: ["redo"] },
  imagem: { text: "Imagem: o assunto da pauta precisa estar claro e bem resolvido na cena.", appliesTo: ["image", "video"] },
  // 08/12/2026: "Toda tela precisa de uma imagem com assunto visível" era lido como "sempre mostre a tela/produto". O que o
  // cliente reprovou ("imagem vazia com um texto no canto… seja mais criativo") foi a falta de imagem com propósito.
  imagem_vazia: { text: "A peça precisa de imagem com propósito e presença, ligada à mensagem — produto, tela, cena, ilustração ou tipografia trabalhada; nunca fundo liso com texto solto no canto.", appliesTo: ["image", "video"] },
  // 09/12/2026: o EXCESSO também ensina (antes só a ausência) — princípio de leitura, sem número de elementos nem estilo.
  excesso_visual: { text: "Composição: um ponto focal e uma hierarquia de leitura clara; cada objeto e cada texto ajudam a entender ou a desejar. Riqueza só quando organizada — produto e benefício nunca escondidos entre acessórios.", appliesTo: ["image"] },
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
  conceito_confuso: { text: "Clareza: a imagem se entende em um segundo, sem decifrar. Metáfora, desenho ou objeto simbólico funcionam quando a relação com a mensagem é óbvia — o defeito é a imagem que precisa ser decifrada, não a linguagem.", appliesTo: ["image", "video", "redo"] },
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

/**
 * TIPO DE FALHA (08/12/2026): a reprovação diz O QUE corrigir. Falha de execução ou de composição se corrige na execução
 * (a linguagem continua válida); de comunicação, na relação texto↔imagem; de conceito, na ideia; linguagem reprovada e
 * preferência explícita do cliente são as únicas que falam do estilo. Vai na frente de cada lição.
 */
/**
 * 08/12/2026 (PBC-036): o aprendizado guarda o PRINCÍPIO de cada decisão — e o que é contexto não vira obrigação. Sete
 * tipos: falha de execução, de composição, de comunicação, de conceito, preferência artística, restrição obrigatória
 * (vale sempre) e — na memória positiva — linguagem aprovada num contexto (referência, nunca regra universal).
 */
export type FailureKind = "execucao" | "composicao" | "comunicacao" | "conceito" | "linguagem" | "preferencia" | "restricao";
export const FAILURE_KIND: Record<FeedbackCategory, FailureKind> = {
  qualidade_imagem: "execucao", pessoas: "execucao", logo: "execucao", tipografia: "execucao", tela_vazia: "execucao",
  audio: "execucao", voz: "execucao", trilha: "execucao", animacao: "execucao", edicao: "execucao",
  imagem_vazia: "composicao", excesso_visual: "composicao", repeticao: "composicao", ritmo: "composicao",
  texto: "comunicacao", legenda: "comunicacao", informacao: "restricao", sem_relacao_texto: "comunicacao", tela_errada: "comunicacao",
  produto: "comunicacao", cta: "comunicacao", abertura: "comunicacao",
  conceito_confuso: "conceito", imagem: "conceito",
  estilo_visual: "linguagem",
  material_real: "preferencia", cores: "preferencia",
};
export const FAILURE_KIND_LABEL: Record<FailureKind, string> = {
  execucao: "falha de execução — corrija o acabamento, a linguagem continua válida",
  composicao: "falha de composição — corrija a montagem, a linguagem continua válida",
  comunicacao: "falha de comunicação — texto e imagem precisam contar a mesma coisa",
  conceito: "falha de conceito — a ideia precisa ser entendida sem decifrar",
  linguagem: "preferência artística do cliente — evite o defeito apontado, não toda linguagem parecida",
  preferencia: "preferência explícita do cliente, no contexto em que foi dita — não é regra universal",
  restricao: "restrição obrigatória — vale sempre",
};
const kindTag = (category: FeedbackCategory) => `[${FAILURE_KIND_LABEL[FAILURE_KIND[category]]}]`;
const MODE_LABEL: Record<string, string> = { software: "software", conceptual: "conceito", physical_product: "produto físico" };

const clip = (value: string, max = 150) => (value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value);
const cleanExample = (value: string) => value.replace(/[\r\n]+/g, " ").replace(/["“”]/g, "'").replace(/\s+/g, " ").trim().slice(0, 220);

/**
 * Só estas queixas são sobre a LINGUAGEM visual em si (a composição escolhida) e podem pesar contra o arquétipo.
 * Repetição de print, print errado, imagem sem relação com o texto, qualidade e cores são sobre o ATIVO ou a execução:
 * penalizar a linguagem por elas ensinava o contrário do que o cliente pediu (05/12/2026).
 */
const COMPOSITION_FAULTS: readonly FeedbackCategory[] = ["imagem_vazia", "tela_vazia", "estilo_visual", "conceito_confuso"];
/**
 * Só estas contestam um ACERTO de linguagem do Diretor (08/12/2026): "imagem vazia" e "tela vazia" são defeito daquela
 * execução — contestar "metáfora" ou "tipografia" por elas penalizava a linguagem inteira por um defeito pontual.
 * (O arquétipo do compositor continua com COMPOSITION_FAULTS: nele a composição É o arquétipo.)
 */
const LANGUAGE_FAULTS: readonly FeedbackCategory[] = ["estilo_visual", "conceito_confuso", "sem_relacao_texto"];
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
    const rawDirection = (creative.direction && typeof creative.direction === "object" ? creative.direction : undefined) as Record<string, unknown> | undefined;
    const typography = rawDirection?.typography && typeof rawDirection.typography === "object" ? (rawDirection.typography as Record<string, unknown>).face : undefined;
    events.push({
      workspaceId, publicationId, decision, at,
      ...(typeof payload.editorialIdeaId === "string" ? { ideaId: payload.editorialIdeaId } : {}),
      ...(typeof row.reason === "string" && row.reason.trim() ? { reason: row.reason.trim() } : {}),
      format: payload.format === "video" ? "video" : Math.max(images, archetypes.length) > 1 ? "carousel" : "single_image",
      archetypes,
      productCodes: Array.isArray(payload.catalogProductCodes) ? payload.catalogProductCodes.map(String) : [],
      ...(rawDirection && typeof rawDirection.language === "string" && rawDirection.language.trim()
        ? { direction: { name: String(rawDirection.name ?? "").slice(0, 80), language: rawDirection.language.trim().slice(0, 60), ...(typeof typography === "string" ? { typography } : {}) } } : {}),
      ...(typeof creative.mode === "string" ? { mode: creative.mode } : {}),
      ...(() => {
        const review = (creative.finalReview && typeof creative.finalReview === "object" ? creative.finalReview : undefined) as Record<string, unknown> | undefined;
        if (!review || typeof review.verdict !== "string") return {};
        // Formato novo: problemas com código; antigo (05/12): texto livre — conta como "outro" só se houve reprovação.
        const codes = (Array.isArray(review.screens) ? review.screens : []).flatMap((screen) => (Array.isArray((screen as Record<string, unknown>)?.problems) ? (screen as { problems: unknown[] }).problems : []))
          .map((problem) => (problem && typeof problem === "object" ? String((problem as Record<string, unknown>).code ?? "outro") : review.verdict === "reject" ? "outro" : ""))
          .filter((code) => code && (AUTOMATED_OBJECTIVE.has(code) || code === "outro"));
        return { automatedReview: { verdict: review.verdict, objective: [...new Set(codes)] } };
      })(),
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
  const positiveByLanguage = new Map<string, { language: string; ideas: Set<string>; modes: Set<string>; examples: string[]; faces: Set<string>; evidence: string[]; lastAt: string; contestedAt?: string; reserved: Set<string>; reservations: Set<string> }>();
  const languageRejections: Array<{ key: string; at: string }> = [];
  const languageKey = (event: CreativeFeedbackEvent) => languageFamily(event.direction?.language)?.id ?? "";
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
      const key = languageKey(event);
      if (key && event.format !== "video") {
        const entry = positiveByLanguage.get(key) ?? { language: languageFamily(event.direction!.language)!.label, ideas: new Set<string>(), modes: new Set<string>(), examples: [], faces: new Set<string>(), evidence: [], lastAt: event.at, reserved: new Set<string>(), reservations: new Set<string>() };
        entry.ideas.add(idea);
        // Aprovada pela pessoa, mas com defeito objetivo apontado pela revisão automática: acerto COM RESSALVAS.
        if (event.automatedReview?.objective.length) { entry.reserved.add(idea); for (const code of event.automatedReview.objective) entry.reservations.add(code); }
        if (event.mode) entry.modes.add(event.mode);
        if (event.direction!.name && entry.examples.length < MAX_EXAMPLES && !entry.examples.includes(event.direction!.name)) entry.examples.push(event.direction!.name);
        if (event.direction!.typography) entry.faces.add(event.direction!.typography);
        if (entry.evidence.length < 8) entry.evidence.push(event.publicationId);
        positiveByLanguage.set(key, entry);
      }
      continue;
    }
    const reading = interpretRejection(event.reason, { screenCount: Math.max(1, event.archetypes.length) });
    // Sem motivo, "não quero postar" ou pedido pontual: a reprovação fica registrada, mas não ensina nada.
    if (!event.reason || reading.noRedo || reading.oneOff || reading.unclear) { sample.ignored += 1; continue; }
    sample.rejected += 1;
    // Reprovação por imagem/conceito numa linguagem do Diretor: conferida contra os acertos depois do laço (ver positives).
    if (languageKey(event) && reading.categories.some((category) => LANGUAGE_FAULTS.includes(category))) languageRejections.push({ key: languageKey(event), at: event.at });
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
      const guidance = `${kindTag(category)} ${GUIDANCE[category].text} Já reprovado ${entry.ideas.size}x: ${entry.examples.slice(0, 2).map((example) => `"${clip(example)}"`).join("; ")}.`;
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
  // AUDITORIA (06/12/2026, dados reais das 4 marcas): as regras ligam com UMA ocorrência (inclusive "tentativa").
  // - preferRealMaterial: na Vorix veio de 1 pedido ("telas reais do vorix" NA TELA DO COMPUTADOR) e no Preço Baixo de
  //   "tela vazia" — a lição real é "aparelho na cena só com a tela real", não "toda pauta mostra o software". No
  //   planejador ela convertia pauta conceitual em software; na pauta em camadas (VORIX_BRIEF_LAYERS) não converte mais.
  // - clarityFirst, noEmptyDevices, assetMatchesSlide: válidas como lição, mas a FLAG não é lida por nenhum componente
  //   (a orientação chega pelas lições/GUIDANCE); planRuleLines não tem chamador. distinctAssets: válida e em uso.
  const planRules: MemoryPlanRules = {
    distinctAssets: byCategory.get("repeticao")?.assets === true,
    assetMatchesSlide: seen("tela_errada") || seen("sem_relacao_texto"),
    noEmptyDevices: seen("tela_vazia"),
    // 08/12/2026: "tela vazia" ensina "aparelho só com a tela real dentro" (noEmptyDevices), não "material real primeiro".
    preferRealMaterial: seen("material_real"),
    clarityFirst: seen("conceito_confuso") || seen("sem_relacao_texto") || seen("imagem_vazia") || seen("excesso_visual"),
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
  // Feedback POSTERIOR atualiza o acerto: reprovações pela imagem/conceito na mesma linguagem DEPOIS da última aprovação.
  // 06/12/2026: uma reprovação isolada não elimina uma linguagem com bons resultados — contesta só com ≥ 2 reprovações
  // posteriores, ou com mais reprovações posteriores do que aprovações (ex.: 1 aprovação e 1 reprovação não contesta).
  const rejectionsSince = new Map<string, string[]>();
  for (const rejection of languageRejections) {
    const positive = positiveByLanguage.get(rejection.key);
    if (positive && Date.parse(rejection.at) > Date.parse(positive.lastAt)) rejectionsSince.set(rejection.key, [...(rejectionsSince.get(rejection.key) ?? []), rejection.at].sort());
  }
  for (const [key, dates] of rejectionsSince) {
    const positive = positiveByLanguage.get(key)!;
    if (dates.length >= 2 || dates.length > positive.ideas.size) positive.contestedAt = dates[dates.length >= 2 ? 1 : 0];
  }
  const positives: PositiveLearning[] = [...positiveByLanguage].map(([key, entry]) => ({
    id: `brand:approved:${key}`, language: entry.language, modes: [...entry.modes],
    status: entry.contestedAt ? "contested" as const : entry.ideas.size >= minDistinct ? "confirmed" as const : "tentative" as const,
    approvals: entry.ideas.size, lastAt: entry.lastAt, examples: entry.examples, faces: [...entry.faces], evidence: entry.evidence, ...(entry.contestedAt ? { contestedAt: entry.contestedAt } : {}),
    ...(entry.reserved.size ? { withReservations: entry.reserved.size, reservations: [...entry.reservations] } : {}),
    ...(rejectionsSince.get(key)?.length ? { rejectionsSince: rejectionsSince.get(key)!.length } : {}),
  })).sort((a, b) => b.approvals - a.approvals || b.lastAt.localeCompare(a.lastAt));
  const reviewed = recent.filter((event) => event.automatedReview);
  const automated = reviewed.length ? {
    source: "revisão automática" as const, reviewed: reviewed.length,
    withObjective: reviewed.filter((event) => event.automatedReview!.objective.length).length,
    approvedWithObjective: reviewed.filter((event) => event.decision === "approve" && event.automatedReview!.objective.length).length,
    codes: reviewed.flatMap((event) => event.automatedReview!.objective).reduce<Record<string, number>>((acc, code) => ({ ...acc, [code]: (acc[code] ?? 0) + 1 }), {}),
  } : undefined;
  return { workspaceId: options.workspaceId, ...(automated ? { automated } : {}), windowDays, sample, lessons, observed, learnings, planRules, version: MEMORY_VERSION, archetypeBias, avoidProducts, videoPatterns, positives };
}

/** Orientações da memória para um motor (imagem/carrossel, vídeo ou a reescrita da refação). */
export function memoryGuidance(memory: CreativeMemory | undefined, target: LessonTarget, options: { mode?: string } = {}): string[] {
  // Relevância (05/12/2026): só o que faz sentido para o tipo desta pauta; confirmados primeiro e, depois, até 2
  // observados uma vez como sugestão leve — antes eles eram descartados, e um pedido explícito como "use telas reais
  // do Vorix" nunca chegava à próxima peça.
  const relevant = (category: FeedbackCategory) => GUIDANCE[category].appliesTo.includes(target) && (!options.mode || !RELEVANT_MODES[category] || RELEVANT_MODES[category]!.includes(options.mode));
  const firm = (memory?.lessons ?? []).filter((lesson) => relevant(lesson.category)).slice(0, 5).map((lesson) => lesson.guidance);
  const soft = (memory?.observed ?? []).filter((item) => relevant(item.category)).slice(0, 2)
    .map((item) => `(Observado 1 vez — considere, sem tratar como regra) ${kindTag(item.category)} ${GUIDANCE[item.category].text}${item.example ? ` Motivo: "${clip(item.example, 140)}".` : ""}`);
  // Acertos aprovados (memória positiva): só para a criação de imagem, do mesmo tipo de pauta, nunca os contestados.
  const good = target === "image" ? (memory?.positives ?? []).filter((item) => item.status !== "contested" && (!options.mode || !item.modes.length || item.modes.some((mode) => (mode === "physical_product") === (options.mode === "physical_product")))).slice(0, 2)
    // 08/12/2026 (PBC-036): "demonstração aprovada 2x" era lido como preferência da marca. É linguagem aprovada NAQUELE
    // contexto: vale o princípio que funcionou, e outra linguagem que comunique melhor o benefício é igualmente válida.
    .map((item) => `${POSITIVE_LESSON_PREFIX} ${item.approvals}x nesta marca — referência, não modelo para repetir) [linguagem aprovada em contexto${item.modes.length ? `: pautas de ${item.modes.map((mode) => MODE_LABEL[mode] ?? mode).join("/")}` : ""} — não é obrigação nem preferência universal] Linguagem "${clip(item.language, 60)}"${item.examples.length ? `, ex.: ${item.examples.slice(0, 2).map((example) => `"${clip(example, 60)}"`).join(", ")}` : ""}. Aproveite o que funcionou (clareza, tom, tipo de imagem) com outra cena e outra composição; se outra linguagem vender melhor o benefício desta pauta, ela vale tanto quanto.${item.withReservations ? ` Ressalva (revisão automática, ${item.withReservations}x): aprovada com ${item.reservations?.map((code) => code.replace(/_/g, " ")).join(", ")} — a linguagem funcionou, essa execução não; não repita esse defeito.` : ""}${item.rejectionsSince ? ` Atenção: ${item.rejectionsSince} reprovação posterior nesta linguagem (isolada — ainda vale, com cuidado).` : ""}`) : [];
  return [...firm, ...good, ...soft];
}

/** Regras de plano em texto para o Diretor Criativo (só as ativas). */
export function planRuleLines(rules: Partial<MemoryPlanRules> | undefined): string[] {
  if (!rules) return [];
  return [
    ...(rules.clarityFirst ? ["Clareza antes de metáfora: esta marca já reprovou imagem que precisava ser decifrada ou que não tinha relação com o texto."] : []),
    // 08/12/2026: o pedido foi "não invente tela/produto" — não "mostre sempre a tela" (contexto, não obrigação).
    ...(rules.preferRealMaterial ? ["Material real quando a peça mostrar produto ou tela: esta marca pediu telas/fotos reais em vez de tela ou produto inventado — isso não obriga a mostrar tela; quando outra imagem vender melhor o benefício, ela vale."] : []),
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
