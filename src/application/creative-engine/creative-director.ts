import { isPositiveLesson } from "./creative-memory.js";
import { sanitizeTypography, typographyLines, typographySchema, type TypographyChoice } from "./typography.js";
import { DIRECTOR_MUST_SHOW, type DirectorMustShow } from "./composition-contract.js";
import { advertisingCopySchema, advertisingCopyWithCtaSchema, copyBriefLines, sanitizeAdvertisingCopy, unsupportedClaim, type AdvertisingCopy } from "./advertising-copy.js";
import { ctaDestinationLabel, type ResolvedBrief } from "../../domain/editorial/idea-brief.js";
import { artDirectionLines, layoutBriefLines, layoutSignature, layoutSpecSchema, layoutSummary, MIN_INTERFACE_TEXT_PX, sanitizeLayoutSpec, screenFeasibilityLines, type LayoutProduct, type LayoutScreen, type SanitizeLayoutContext, type SanitizedLayout } from "./layout-spec.js";
/**
 * DIRETOR CRIATIVO AUTÔNOMO — camada compartilhada ANTES da produção de imagem, carrossel e vídeo.
 *
 * A Vorix montava peças a partir do que a pauta já trazia escrito (o conceito era o texto do Bolsão; a
 * composição saía de uma regra determinística). Aqui a IA CRIA: entende a intenção, separa o que é
 * obrigatório do que é livre, olha o que existe de material, concebe alternativas internas DISTINTAS,
 * avalia impacto/originalidade/viabilidade e escolhe uma — antes de gastar com geração ou render.
 *
 * Economia: as alternativas nascem e são escolhidas NUMA chamada (texto); nada é renderizado três vezes.
 * No vídeo a direção vem dentro da própria chamada de planejamento (zero chamada extra); na imagem é uma
 * chamada de texto curta antes da geração (a geração custa muito mais).
 *
 * Módulo puro (sem rede): prompt, schema, validação e seleção determinísticas. Quem chama (piloto: backend
 * no container + scripts do host) executa o Codex e grava a direção no rastro da peça — é dali que a
 * memória lê os conceitos recentes (sem infraestrutura paralela de memória).
 */

export type CreativeMedium = "image" | "carousel" | "video";

/**
 * Linguagens publicitárias que o diretor conhece. NÃO são templates: cada uma diz o que é e como costuma ser
 * executável com o que a Vorix tem; o diretor pode combinar ou inventar outra.
 */
export type AdvertisingLanguage = { id: string; label: string; what: string; image: string; video: string };

export const ADVERTISING_LANGUAGES: readonly AdvertisingLanguage[] = [
  { id: "suspense", label: "Suspense cinematográfico", what: "segura a informação e cria tensão até a virada", image: "luz baixa, recorte dramático, o essencial parcialmente escondido", video: "tensão crescente, silêncio antes da revelação, máscara que abre" },
  { id: "humor_situacao", label: "Humor e situação inesperada", what: "uma situação cotidiana que sai do previsível e faz sorrir", image: "cena com um detalhe fora do lugar que conta a piada", video: "situação narrada com virada cômica e ritmo de esquete" },
  { id: "humor_absurdo", label: "Humor absurdo proposital", what: "exagero deliberado que torna a dor memorável", image: "objeto do dia a dia em escala ou papel absurdo", video: "exagero visual animado, contagem ou relógio fora de controle" },
  { id: "quebra_expectativa", label: "Quebra de expectativa", what: "começa parecendo uma coisa e revela outra", image: "composição que engana o olho e o texto vira a leitura", video: "abertura que parece outro assunto e corte seco para a verdade" },
  { id: "metafora_visual", label: "Metáfora visual", what: "um objeto ou cena que materializa a ideia abstrata", image: "still life conceitual de um único objeto simbólico", video: "objeto metafórico revelado por máscara com paralaxe" },
  { id: "storytelling", label: "Storytelling emocional", what: "um personagem e um momento verdadeiro com antes e depois", image: "cena editorial com um momento humano real", video: "arco curto: tensão, virada e alívio com narração contínua" },
  { id: "problema_solucao", label: "Problema e solução", what: "mostra a dor concreta e a saída", image: "contraste entre o problema e o alívio na mesma peça", video: "dor demonstrada, interrupção de ritmo, solução revelada" },
  { id: "comparacao", label: "Comparação criativa", what: "dois caminhos lado a lado, um claramente melhor", image: "divisão da cena em dois lados com o mesmo enquadramento", video: "tela dividida que vira para o lado vencedor" },
  { id: "revelacao", label: "Revelação surpreendente", what: "pista, expectativa e resposta", image: "detalhe em macro que pede a peça inteira", video: "do macro ao inteiro, contagem curta e resposta" },
  { id: "demonstracao", label: "Demonstração de produto", what: "prova o benefício mostrando o produto real funcionando", image: "o produto real em uso ou no detalhe que comprova", video: "material real com destaque da região que importa" },
  { id: "provocacao", label: "Campanha provocativa", what: "uma pergunta ou afirmação que incomoda e faz pensar", image: "frase forte com uma imagem tensa e econômica", video: "pergunta direta na abertura e resposta no fim" },
  { id: "motion_conceitual", label: "Motion graphics conceitual", what: "formas, números e tipografia animados contam a ideia", image: "composição gráfica com formas da marca", video: "relógio, contagem, gráfico ou formas animadas com função narrativa" },
  { id: "minimalista", label: "Publicidade minimalista", what: "quase nada na tela, uma ideia só, muito espaço", image: "um elemento, muito respiro, tipografia precisa", video: "poucos planos longos, corte seco e silêncio usado" },
  { id: "educativo", label: "Narrativa educativa", what: "ensina algo útil em passos claros", image: "passos visuais numerados com hierarquia clara", video: "passos com tipografia cinética e prova em cada um" },
  { id: "documental", label: "Narrativa documental", what: "verdade do processo, bastidor e gente real", image: "fotografia documental do processo real", video: "gravações reais do cliente, cortes próximos e som ambiente" },
  { id: "transformacao", label: "Transformação visual", what: "antes e depois na mesma peça", image: "mesmo enquadramento em dois estados", video: "transição motivada do antes para o depois" },
  { id: "conceito_original", label: "Conceito original", what: "uma ideia própria que não cabe nas anteriores", image: "a encenação que o conceito pedir", video: "os recursos que o conceito pedir" },
];

/** Arquétipos de imagem (creative-spec.ts) que costumam executar bem cada linguagem, em ordem de preferência. */
const IMAGE_ARCHETYPES_BY_LANGUAGE: Readonly<Record<string, readonly string[]>> = {
  suspense: ["concept_closeup", "concept_scene", "fashion_poster", "print_detail"],
  humor_situacao: ["concept_scene", "product_lifestyle"],
  humor_absurdo: ["concept_metaphor", "concept_3d", "concept_scene"],
  quebra_expectativa: ["concept_metaphor", "concept_closeup", "concept_scene"],
  metafora_visual: ["concept_metaphor", "concept_3d"],
  storytelling: ["concept_scene", "product_lifestyle"],
  problema_solucao: ["concept_scene", "ui_focus", "concept_metaphor"],
  comparacao: ["concept_metaphor", "variant_lineup", "concept_scene"],
  revelacao: ["print_detail", "concept_closeup", "fashion_poster"],
  demonstracao: ["print_detail", "ui_focus", "device_laptop", "product_studio"],
  provocacao: ["concept_closeup", "concept_metaphor", "commercial_bold"],
  motion_conceitual: ["concept_3d", "concept_metaphor"],
  minimalista: ["concept_closeup", "product_studio", "concept_metaphor"],
  educativo: ["ui_focus", "concept_scene", "browser_window"],
  documental: ["concept_scene", "product_scene", "product_lifestyle"],
  transformacao: ["concept_scene", "concept_metaphor"],
};

// ----------------------------------------------------------------------------------- briefing do cliente

export type BriefingClassification = {
  /** O que o cliente quer comunicar (a intenção, não a forma). */
  intent: string;
  required: string[];
  preferences: string[];
  suggestions: string[];
  /** Decisões que ficam com a IA (o cliente não falou delas). */
  free: string[];
  /** Linguagens pedidas explicitamente (ex.: "usar suspense"). */
  requestedLanguages: string[];
  /** Alternativas CONDICIONAIS do briefing ("Se não houver captura, use…"): valem só se a condição ocorrer. */
  fallbacks?: string[];
};

const REQUIRED_RE = /\b(obrigat\w*|sempre|nunca|jamais|n[aã]o (use|usar|mostre|mostrar|fale|falar|coloque|colocar|invente|inventar|cite|citar|altere|alterar)|deve(m)?|precisa(m)?|tem que|t[eê]m que|exatamente|somente|apenas|proibid\w*|mantenha|manter|indispens\w*)\b/i;
const PREFERENCE_RE = /\b(prefer\w*|gostaria|idealmente|de prefer[eê]ncia|se poss[ií]vel|quero que|destac\w*|enfatiz\w*|priorize|priorizar)\b/i;
const SUGGESTION_RE = /\b(pode(ria)?|talvez|sugest\w*|que tal|algo como|por exemplo|ex\.?:|uma ideia)\b/i;

const LANGUAGE_WORDS: ReadonlyArray<[string, RegExp]> = [
  ["suspense", /\bsuspense\b|\bmist[eé]rio\b|\btens[aã]o\b/i],
  ["humor_situacao", /\bhumor\b|\bengra[cç]ad\w*|\bdivertid\w*|\bcom[eé]di\w*/i],
  ["humor_absurdo", /\babsurd\w*|\bexager\w*/i],
  ["quebra_expectativa", /\bquebra de expectativa\b|\binesperad\w*|\bsurpreend\w*/i],
  ["metafora_visual", /\bmet[aá]fora\w*/i],
  ["storytelling", /\bstorytelling\b|\bhist[oó]ria\b|\bemocion\w*/i],
  ["problema_solucao", /\bproblema e solu[cç][aã]o\b|\bdor\b/i],
  ["comparacao", /\bcompara\w*|\bantes e depois\b|\bversus\b|\bvs\.?\b/i],
  ["revelacao", /\brevela\w*/i],
  // "demonstrativos" (dados demonstrativos, loja de demonstração) não é pedido de linguagem (07/12/2026).
  ["demonstracao", /\bdemonstra[cç][aã]o (?:do|da|de)\b|\bdemonstrar\b|\bdemonstrando\b|\btutorial\b|\bmostrar funcionando\b/i],
  ["provocacao", /\bprovoca\w*|\bpol[eê]mic\w*/i],
  ["motion_conceitual", /\bmotion\b|\banima[cç][aã]o\b|\bgr[aá]fico\w* animad\w*/i],
  ["minimalista", /\bminimalis\w*|\bclean\b/i],
  ["educativo", /\beducativ\w*|\bensin\w*|\bdica\w*|\bpasso a passo\b/i],
  ["documental", /\bdocumental\b|\bbastidor\w*/i],
  ["transformacao", /\btransforma\w*/i],
];

/** Decisões criativas e as palavras que indicam que o cliente já tomou essa decisão. */
const DECISIONS: ReadonlyArray<[string, RegExp]> = [
  ["linguagem publicitária", /\b(suspense|humor|met[aá]fora|storytelling|revela\w*|compara\w*|minimalis\w*|provoca\w*|documental|educativ\w*)\b/i],
  ["gancho de abertura", /\b(gancho|abertura|come[cç]\w* com|primeiros segundos)\b/i],
  ["enquadramento e composição", /\b(close|macro|enquadra\w*|composi[cç][aã]o|plano)\b/i],
  ["ritmo e montagem", /\b(ritmo|r[aá]pid\w*|lent\w*|cortes?|din[aâ]mic\w*)\b/i],
  ["trilha e efeitos sonoros", /\b(m[uú]sica|trilha|som|efeito sonoro)\b/i],
  ["animações e transições", /\b(anima\w*|transi[cç]\w*|efeito\w*)\b/i],
  ["paleta e luz da cena", /\b(cor(es)?|paleta|luz|ilumina\w*|escur\w*|clar\w*)\b/i],
  ["revelação e encerramento", /\b(revela\w*|final|encerr\w*|fecha\w*)\b/i],
];

/**
 * Frase CONDICIONAL ("Se não houver captura adequada, use metáfora…", "Caso falte foto…", "Na falta de…") é plano B, não
 * pedido. 07/12/2026 (prova VWX-028): o texto-padrão das pautas trazia essa frase e o classificador a leu como "linguagem
 * pedida pelo cliente: metáfora" — o Diretor foi obrigado a fazer metáfora em todos os conceitos, mesmo com tela real.
 */
const CONDITIONAL_RE = /^\s*(?:se|caso)\s+(?:n[aã]o|faltar|faltarem|inexistir)\b|^\s*na falta\b|^\s*em caso de falta\b|^\s*quando n[aã]o houver\b/i;
/** Menção negada não é pedido ("evite metáfora", "sem humor", "não use suspense"). */
const NEGATED_LANGUAGE_RE = /\b(?:evite|evitar|sem|n[aã]o (?:use|usar|fa[cç]a|fazer|quero))\s+(?:\S+\s+){0,2}$/i;
const sentences = (text: string) => text.split(/(?<=[.!?;])\s+|\n+/).map((item) => item.trim()).filter((item) => item.length > 2);

/**
 * Classifica o briefing (texto livre da pauta: prompt criativo, direção visual, abordagem, estrutura) em
 * obrigatório / preferência / sugestão; o resto vira contexto. O que o cliente não citou fica livre para a IA.
 * Determinístico — a IA recebe a classificação e não precisa "adivinhar" o peso de cada frase.
 */
export function classifyBriefing(input: { intent: string; instructions: ReadonlyArray<string | undefined> }): BriefingClassification {
  const all = input.instructions.filter((item): item is string => Boolean(item?.trim()));
  const required: string[] = [];
  const preferences: string[] = [];
  const suggestions: string[] = [];
  const fallbacks: string[] = [];
  const affirmative: string[] = [];
  for (const sentence of all.flatMap(sentences)) {
    if (CONDITIONAL_RE.test(sentence)) { fallbacks.push(sentence); continue; }
    affirmative.push(sentence);
    if (REQUIRED_RE.test(sentence)) required.push(sentence);
    else if (PREFERENCE_RE.test(sentence)) preferences.push(sentence);
    else if (SUGGESTION_RE.test(sentence)) suggestions.push(sentence);
    else preferences.push(sentence);
  }
  const text = `${input.intent} ${all.join(" ")}`;
  // Linguagem pedida = citada numa frase afirmativa e não negada logo antes ("evite metáfora" não pede metáfora).
  const asked = (re: RegExp) => affirmative.some((sentence) => {
    const global = new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`);
    return [...sentence.matchAll(global)].some((match) => !NEGATED_LANGUAGE_RE.test(sentence.slice(0, match.index ?? 0)));
  });
  const requestedLanguages = LANGUAGE_WORDS.filter(([, re]) => asked(re)).map(([id]) => id);
  const free = DECISIONS.filter(([, re]) => !re.test(all.join(" "))).map(([label]) => label);
  const cap = (list: string[]) => [...new Set(list)].slice(0, 8).map((item) => item.slice(0, 240));
  return { intent: input.intent.trim().slice(0, 300) || text.slice(0, 300), required: cap(required), preferences: cap(preferences), suggestions: cap(suggestions), free, requestedLanguages, ...(fallbacks.length ? { fallbacks: cap(fallbacks) } : {}) };
}

// ----------------------------------------------------------------------------------- materiais disponíveis

export type MaterialInventory = {
  have: string[];
  produceLocally: string[];
  imageEngine: string[];
  /** O que pediria vídeo realista que a Vorix NÃO tem: o conceito precisa de outra execução. */
  unavailable: string[];
  footage: boolean;
  productPhotos: boolean;
  screens: boolean;
};

/** O que o diretor pode usar, produzir ou não tem — para conceber só o que é executável. */
export function materialInventory(input: { medium: CreativeMedium; productPhotos?: number; footage?: number; screens?: number; logo?: boolean; references?: number; conceptImages?: boolean }): MaterialInventory {
  const have = [
    ...(input.productPhotos ? [`${input.productPhotos} foto(s) oficial(is) de produto`] : []),
    ...(input.footage ? [`${input.footage} gravação(ões) real(is) do cliente`] : []),
    ...(input.screens ? [`${input.screens} captura(s)/gravação(ões) de tela real(is)`] : []),
    ...(input.logo ? ["logotipo oficial"] : []),
    ...(input.references ? [`${input.references} referência(s) de estilo da marca`] : []),
  ];
  const produceLocally = input.medium === "video"
    ? ["tipografia cinética", "relógio/cronômetro animado (clock)", "contagem ou número animado (counter — só número que a pauta traz)", "comparação em tela dividida (versus)", "revelação por máscara com paralaxe (mask_reveal)", "câmera simulada sobre foto (zoom, pan, macro→inteiro)", "callouts e destaque de região", "trilha composta e efeitos sonoros próprios", "narração local quando o fluxo tiver voz"]
    // 08/12/2026: a lista antiga ("composição com a foto/tela real" em primeiro) era o único repertório visível sem foto
    // gerada — o Diretor lia "sem foto = mostrar a tela". Opções, não obrigação.
    : ["composição programática com a foto/tela real (recorte, close, perspectiva, máscara, colagem)", "tipografia como imagem (título em escala de cartaz, contraste de peso, palavra que carrega a ideia)", "formas, símbolos e elementos gráficos da marca (cor, luz, gradiente, textura, profundidade)"];
  // 05/12/2026: a descrição antiga ("conceitual/metafórica… 3D") empurrava toda pauta para metáfora e ícone 3D; a seguinte
  // limitava o 3D demais. Agora o repertório é aberto — o que se evita é o uso genérico (ver CLAREZA no pedido do Diretor).
  const imageEngine = input.conceptImages === false ? [] : ["imagem gerada: fotografia com pessoas em situação do público, ambiente, o objeto do assunto em uso, close-up, still life, metáfora visual, 3D estilizado ou composição editorial — a que comunicar melhor esta mensagem", ...(input.productPhotos ? ["produto real em nova cena (edição com a foto oficial como referência)"] : [])];
  const unavailable = [
    ...(input.footage ? [] : ["filmagem real de pessoas, gestos ou processo (não existe material)"]),
    "vídeo realista gerado de pessoas (serviço pago não habilitado)",
    "memes, músicas ou imagens de terceiros sem direito de uso",
  ];
  return { have, produceLocally, imageEngine, unavailable, footage: Boolean(input.footage), productPhotos: Boolean(input.productPhotos), screens: Boolean(input.screens) };
}

// ----------------------------------------------------------------------------------- prompt e schema

export type RecentConcept = { name: string; language?: string; idea?: string };

export type CreativeBriefInput = {
  medium: CreativeMedium;
  /** `palette`: linhas do PLANO DE CORES da marca (creative-spec.palettePlanLines) — os conceitos nascem dentro dele. */
  brand: { name: string; positioning?: string; tone?: string; audience?: string; palette?: readonly string[]; offer?: string; differentiators?: readonly string[] };
  /** Princípios aprendidos com as reprovações desta marca (memória v2: regras de plano), aplicados pelo Diretor. */
  rules?: readonly string[];
  /** Conhecimento especializado do segmento (skills de direção de arte), carregado só quando relevante. */
  expertise?: readonly string[];
  idea: { title: string; objective?: string; concept?: string; keyMessage?: string; cta?: string; audience?: string; caption?: string };
  briefing: BriefingClassification;
  inventory: MaterialInventory;
  facts?: readonly string[];
  recentConcepts?: readonly RecentConcept[];
  lessons?: readonly string[];
  /** `kind` (08/12/2026): peça estática não recebe referência de vídeo (ritmo, narração, transições). */
  references?: ReadonlyArray<{ name: string; guidance?: string; kind?: "video" | "image" }>;
  /** Telas REAIS da empresa (capturas do site/sistema), anexadas como imagem nesta ordem — o Diretor escolhe qual mostrar. */
  screens?: ReadonlyArray<{ key: string; label: string; form?: "desktop" | "mobile"; width?: number; height?: number; devicePixelRatio?: number }>;
  /** Como as peças recentes mostraram a tela (diversidade: não trocar um padrão repetitivo por outro). */
  screenUsage?: { pieces: number; device: number; window: number; none: number };
  /** Carrossel: textos de cada slide, na ordem (a narrativa comercial é decisão do Diretor). */
  slides?: readonly string[];
  /** Tipografia do título: restrição da marca (serifada) e fontes recentes (variedade). */
  typography?: { serifOnly?: boolean; recent?: readonly string[] };
  /**
   * COMPOSIÇÃO LIVRE (08/12/2026, peça única): o Diretor desenha a composição (layout-spec.ts) e o compositor a executa.
   * Ausente = os arquétipos decidem a montagem (carrossel, vídeo, produto físico enquanto não for provado).
   */
  layout?: { screens: readonly LayoutScreen[]; products?: readonly LayoutProduct[]; hasCta: boolean };
  /**
   * RESTRIÇÕES COMERCIAIS da pauta (07/12/2026): valem SEMPRE — nunca são preferência. Antes, "sem afirmar integração
   * não existente" caía em "PREFERÊNCIAS (siga, salvo motivo forte)" e nenhum revisor conferia.
   */
  restrictions?: readonly string[];
  /**
   * PAUTA EM CAMADAS (07/12/2026, atrás de VORIX_BRIEF_LAYERS): obrigatório × informação × inspiração. Com ela, a
   * classificação por expressão regular não decide mais o que é exigência.
   */
  layers?: ResolvedBrief;
};

/** Decisões que só existem em vídeo (fora do pedido de peça estática). */
export const VIDEO_ONLY_DECISIONS: readonly string[] = ["ritmo e montagem", "trilha e efeitos sonoros", "animações e transições"];

/**
 * BENEFÍCIO ANTES DA FUNÇÃO (08/12/2026, PBC-036 avaliada 5,5 pelo cliente: "parece uma apresentação de funcionalidade").
 * Genérico: o Diretor escolhe o ganho do público entre os benefícios verificados; a função vira prova — salvo pauta que
 * pede a função. Nada de benefício inventado (a conferência do texto continua a mesma).
 */
export const BENEFIT_LINE = `BENEFÍCIO ANTES DA FUNÇÃO: publicidade vende o que o público GANHA, não demonstra como o sistema funciona. Antes dos conceitos, escolha em benefit o benefício principal desta pauta entre os benefícios e diferenciais VERIFICADOS (pauta, fatos, inteligência da empresa) — nunca invente um. Uma funcionalidade (tela, botão, filtro, fluxo, página) só é o argumento principal quando a pauta pede exatamente ela (mensagem ou objetivo falam da própria função — benefit.featureIsArgument = true); nos demais casos ela é prova coadjuvante ou fica fora, e a peça mostra o ganho (resultado, situação de quem compra, contraste, emoção). Peça com cara de apresentação de funcionalidade, tutorial ou slide de software é defeito de comunicação.`;

const QUESTIONS: Record<CreativeMedium, string[]> = {
  video: [
    "O que prende a atenção nos 2 primeiros segundos (sem abrir com logotipo)?",
    "Por que alguém continuaria assistindo?",
    "Qual emoção a peça quer provocar?",
    "Qual história é contada (tensão → virada → ação)?",
    "Quando o produto ou benefício aparece e qual é a revelação?",
    "Como encerrar de forma convincente, com a chamada da pauta?",
  ],
  image: [
    "Qual é o gancho visual que faz parar o scroll?",
    "O que a pessoa precisa entender em 1 segundo — e qual imagem (produto, tela, situação, símbolo de relação óbvia, tipografia, contraste) mostra isso com mais força, sem precisar decifrar?",
    "Qual emoção a peça quer provocar?",
    "Onde fica o produto/benefício e como o texto completa a imagem?",
  ],
  carousel: [
    "Qual capa faz abrir o carrossel (gancho visual)?",
    "Como as telas progridem (tensão → prova → ação) sem repetir a mesma composição?",
    "Qual emoção a peça quer provocar?",
    "Como a última tela fecha com a chamada da pauta?",
  ],
};

/** Corte no limite de palavra (sem cortar palavra ao meio) para o pedido; "…" marca o corte. */
export function briefCut(text: string, max: number): string {
  const value = String(text ?? "").replace(/\s+/g, " ").trim();
  if (value.length <= max) return value;
  const cut = value.slice(0, max + 1);
  const at = cut.lastIndexOf(" ");
  return `${(at > 0 ? cut.slice(0, at) : value.slice(0, max)).replace(/[\s,;:.—-]+$/u, "")}…`;
}

/**
 * APRENDIZADO SEM REPETIÇÃO (09/12/2026, auditoria do pedido da PBC-036b): o mesmo relato do cliente aparecia em duas ou
 * três lições (cada lição cita os seus) — agora cada relato entra uma vez. Peça estática: lição observada UMA vez cujo
 * único motivo é de vídeo (narração, locução, trilha) fica fora — a regra continua valendo no vídeo. Nada mais muda.
 */
export function lessonsForBrief(lessons: readonly string[], medium?: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const lesson of lessons) {
    if (medium !== "video" && /Observado 1 vez/i.test(lesson) && /Motivo:\s*"[^"]*\b(?:narra\w*|locu\w*|trilha|v[ií]deo)\b/i.test(lesson)) continue;
    const marked = lesson.replace(/(;\s*)?"([^"]{30,})"/g, (whole: string, _sep: string | undefined, quote: string) => {
      const key = quote.slice(0, 60).toLowerCase();
      if (seen.has(key)) return "\u0000";
      seen.add(key);
      return whole;
    });
    out.push(marked.replace(/:\s*\u0000/g, ": (relatos já citados nas lições acima)").replace(/\u0000/g, ""));
  }
  return out;
}

/** Seção do prompt com a direção criativa (a mesma para imagem, carrossel e vídeo). */
export function creativeBriefLines(input: CreativeBriefInput): string[] {
  const { briefing, inventory } = input;
  const list = (title: string, items: readonly string[]) => (items.length ? [title, ...items.map((item) => `- ${item}`)] : []);
  return [
    `DIREÇÃO CRIATIVA AUTÔNOMA — você CRIA a campanha (não preenche um modelo). O cliente disse o que quer comunicar; o conceito, a linguagem e a encenação são decisão sua, fundamentada.`,
    `Marca: ${input.brand.name}${input.brand.positioning ? ` — ${input.brand.positioning}` : ""}${input.brand.tone ? ` · tom: ${input.brand.tone}` : ""}${input.idea.audience ? ` · público DESTA publicação: ${input.idea.audience}` : input.brand.audience ? ` · público: ${input.brand.audience}` : ""}${input.idea.audience && input.brand.audience && input.idea.audience.trim() !== input.brand.audience.trim() ? ` (público geral da marca, como contexto: ${input.brand.audience})` : ""}.`,
    // Paleta: a liberdade é de conceito e encenação, não de cor — os 3 conceitos usam o plano da marca (02/12/2026:
    // o Diretor propôs "vinho dominante" para uma marca de "fundo sempre claro" e a peça foi reprovada).
    ...(input.brand.palette?.length ? [...input.brand.palette, "Os 3 conceitos seguem este plano de cores: não proponha fundo, luz ou cor dominante fora dele."] : []),
    ...(input.brand.offer ? [`O que a marca vende/faz: ${input.brand.offer}`] : []),
    ...list("DIFERENCIAIS REAIS DA MARCA:", input.brand.differentiators ?? []),
    `Pauta: ${input.idea.title}${input.idea.keyMessage ? ` — ${input.idea.keyMessage}` : ""}${input.idea.objective ? ` · objetivo: ${input.idea.objective}` : ""}${input.idea.cta ? ` · chamada: ${input.idea.cta}` : ""}.`,
    // CLAREZA PRIMEIRO (05/12/2026): primeiro O QUE comunicar, depois COMO. Não é proibição de metáfora — é justificativa.
    // 08/12/2026 (PBC-023, 4 de 5 produções em "demonstração com anotação"): "material REAL vem antes de cena inventada"
    // fazia da clareza um desempate a favor da escolha conservadora. Clareza continua obrigatória — como PISO.
    `CLAREZA É PISO, NÃO DESEMPATE: decida o que se entende em 1 segundo, depois a forma; a imagem é reconhecível e ligada ao texto da tela. Moedas, esferas, ícones 3D, balões e objetos soltos só com relação óbvia e justificada. Tela ou produto real é a melhor prova quando a mensagem é uma função, um dado ou o próprio produto; quando a mensagem é desejo, emoção, resultado ou transformação, uma imagem construída (símbolo de relação óbvia, tipografia como imagem, contraste, cena desenhada) pode vender mais. clarity (1–5): 5 = entende na hora; ≤2 = precisa decifrar (descartado). Entre conceitos claros (clarity ≥ 4), vence o de mais impacto, interesse e benefício comercial — não o mais literal.`,
    // BENEFÍCIO ANTES DA FUNÇÃO (08/12/2026, PBC-036 nota 5,5: "parece uma apresentação de funcionalidade"). Princípio
    // geral para qualquer empresa: o argumento é o ganho do público; a função é prova, salvo quando a pauta pede a função.
    BENEFIT_LINE,
    ...list("REGRAS APRENDIDAS COM ESTA MARCA (aplique — vieram de reprovações reais):", input.rules ?? []),
    ...list("REPERTÓRIO ESPECIALIZADO (use o que servir a esta pauta):", input.expertise ?? []),
    `Intenção do cliente: ${briefing.intent}`,
    ...(input.layers ? layeredBriefLines(input.layers) : [
      ...list("OBRIGATÓRIO (cumpra à risca):", briefing.required),
      ...list("PREFERÊNCIAS (siga, salvo motivo forte):", briefing.preferences),
      ...list("SUGESTÕES (use se servirem ao conceito):", briefing.suggestions),
      ...list("ALTERNATIVAS SÓ SE A CONDIÇÃO OCORRER (não são pedido do cliente):", briefing.fallbacks ?? []),
      ...list("RESTRIÇÕES COMERCIAIS DA PAUTA (valem sempre — não são preferência; a revisão confere):", input.restrictions ?? []),
    ]),
    ...(briefing.requestedLanguages.length ? [`Linguagem pedida pelo cliente: ${briefing.requestedLanguages.map((id) => ADVERTISING_LANGUAGES.find((item) => item.id === id)?.label ?? id).join(", ")} — honre isso em todos os conceitos.`] : []),
    // Peça estática não recebe decisões de vídeo (trilha, montagem, animação) — contexto sem uso (08/12/2026).
    `Decisões livres para você: ${(input.medium === "video" ? briefing.free : briefing.free.filter((item) => !VIDEO_ONLY_DECISIONS.includes(item))).join(", ") || "as que o briefing não fixou"}.`,
    ...list("FATOS COMPROVADOS (os únicos números, preços, prazos e benefícios que podem aparecer):", input.facts ?? []),
    // Pauta em camadas (imagem): RESTRIÇÕES COMERCIAIS + FIDELIDADE COMERCIAL já dizem isto — a linha repetida saiu.
    ...(input.layers && input.medium !== "video" ? [] : [`Nunca invente preço, desconto, funcionalidade, depoimento, número ou benefício que não esteja na pauta ou nos fatos.`]),
    ...list("MATERIAIS QUE JÁ EXISTEM:", inventory.have.length ? inventory.have : ["nenhum material próprio além da identidade da marca"]),
    ...list("O QUE A VORIX PRODUZ SOZINHA:", inventory.produceLocally),
    ...list("O QUE O MOTOR DE IMAGEM GERA:", inventory.imageEngine),
    ...list("NÃO DISPONÍVEL (troque por outra execução, nunca finja):", inventory.unavailable),
    // 07/12/2026 (CMKV-020): FOTOGRAFIA existente ≠ FILMAGEM inexistente — a foto do catálogo não torna o conceito inviável.
    // 09/12/2026 (auditoria de contexto): na peça estática a descrição do campo no schema já diz isso — a linha fica no vídeo.
    ...(input.medium === "video" ? [`usesRealisticFootage: fotografia, filmagem e vídeo são materiais diferentes — marque true só quando o conceito depende de FILMAGEM ou VÍDEO realista de pessoas, gestos ou processo que não está em MATERIAIS QUE JÁ EXISTEM; usar a foto oficial do produto, uma captura de tela ou outra imagem existente é false.`] : []),
    ...list(input.medium === "video" ? "REFERÊNCIAS DA MARCA (inspiram direção, ritmo e acabamento; não copie):" : "REFERÊNCIAS DA MARCA (inspiram direção e acabamento; não copie):",
      (input.references ?? []).filter((item) => input.medium === "video" || item.kind !== "video").map((item) => `${item.name}${item.guidance ? `: ${item.guidance}` : ""}`)),
    ...list("CONCEITOS RECENTES DESTA MARCA (não repita nem faça quase igual):", (input.recentConcepts ?? []).map((item) => `${item.name}${item.language ? ` (${item.language})` : ""}${item.idea ? ` — ${briefCut(item.idea, 120)}` : ""}`)),
    ...list("APRENDIZADO DA MARCA (reprovações recorrentes — não repita o DEFEITO; o tipo indicado diz o que corrigir: falha de execução ou de composição se corrige na execução, sem abandonar a linguagem):", lessonsForBrief((input.lessons ?? []).filter((item) => !isPositiveLesson(item)), input.medium)),
    // 08/12/2026: acerto é linguagem aprovada NAQUELE contexto — referência, nunca obrigação nem preferência universal.
    ...list("ACERTOS DESTA MARCA (aprovados pelo cliente em contextos específicos — o princípio que funcionou, nunca obrigação, preferência universal nem molde de layout):", (input.lessons ?? []).filter(isPositiveLesson)),
    `LINGUAGENS (repertório aberto — combine ou crie outra; nenhuma é obrigatória): ${ADVERTISING_LANGUAGES.map((item) => `${item.label} (${item.what})`).join("; ")}.`,
    `A ideia decide as ferramentas, não o contrário: não escolha um recurso (relógio, contagem, tela dividida, máscara…) só porque ele existe — ele entra quando é a melhor forma de contar ESTE conceito. Os 3 conceitos não podem depender do mesmo recurso central.`,
    ...stagingLines(input),
    ...(input.layout && input.medium === "image" ? [
      ...layoutBriefLines(input.layout),
      ...artDirectionLines(),
      `Encenação × composição: staging.screenUse "window" = a tela real entra como elemento interface do layout (mesma tela e trecho em staging.screenId/region); "none" = sem tela; "device" = aparelho FÍSICO em perspectiva dentro de uma foto gerada — montado pelo compositor de aparelho (aí o layout não posiciona a tela; use só quando o aparelho na cena for o argumento).`,
    ] : []),
    // SEMÂNTICA DA CENA (07/12/2026, prova VWX-028: telefone fixo com fio e catálogo impresso numa peça de loja virtual —
    // bonito, mas anunciava outra coisa). Princípio geral, sem lista de objetos proibidos.
    `CADA ELEMENTO DA CENA PRECISA TRABALHAR PELA MENSAGEM: tudo o que aparece contribui para entender o benefício anunciado e conversa com o produto real (se o produto é digital, a cena não pode parecer anúncio de um produto físico ou de uma tecnologia antiga). Nada genérico só porque combina com a cor da marca; nada visualmente datado sem que o conceito peça.`,
    // UMA CRIAÇÃO SÓ (10/12/2026, CMKV-030: fotografia boa com o texto posto na área vazia — composição 4). Princípio, sem
    // layout nem estilo: quem decide como é a peça continua sendo o Diretor.
    ...(input.medium !== "video" ? [`A PEÇA É UMA CRIAÇÃO SÓ: imagem, texto, identidade e mensagem comercial nascem juntos no conceito. Decida de onde o texto tira força (escala, ritmo, relação com o assunto, a luz e o espaço da cena) e como a imagem conduz o olhar até ele e até a chamada — fotografia excelente com o texto colocado no espaço que sobrou não é publicidade pronta.`] : []),
    ...(input.medium === "video" ? [] : copyBriefLines({ slides: input.slides?.length ?? 1, keyMessage: input.idea.keyMessage, caption: input.idea.caption,
      ...(input.layers ? { cta: { destination: ctaDestinationLabel(input.layers.ctaDestination), ...(input.layers.ctaLiteral ? { literal: input.layers.ctaLiteral } : {}), ...(input.layers.ctaSuggestion ? { suggestion: input.layers.ctaSuggestion } : {}) } } : {}) })),
    ...typographyLines(input.typography ?? {}),
    // CONTRATO DE COMPOSIÇÃO (06/12/2026, CMKV UY9L): o Diretor planejou "cartão com nome e preço" e a composição não
    // tinha como desenhar preço. O que a peça PRECISA mostrar agora é declarado num vocabulário fechado e conferido.
    `ELEMENTOS OBRIGATÓRIOS (em mustShow): liste só o que a peça PRECISA mostrar como dado real para a ideia funcionar — "preco" (preço público do catálogo), "nome_produto" (nome do produto do catálogo), "dado_real_da_tela" (informação que só a captura real prova). O sistema desenha esses elementos com o dado do catálogo/captura e reprova a arte que não os mostrar; nunca invente preço, número ou estatística. Se o conceito não depende de nenhum, use [].`,
    `Antes de decidir, responda para você: ${QUESTIONS[input.medium].join(" ")}`,
    `Conceba 3 conceitos REALMENTE DIFERENTES entre si (linguagem, gancho e encenação distintos — não três variações do mesmo). Cada um precisa ser um candidato real à escolha — alternativa fraca, só para completar três, não ajuda a decidir. Notas inteiras de 1 a 5, com rigor (5 é excepcional e raro; notas iguais em tudo não ajudam a escolher). POTENCIAL COMERCIAL E ARTÍSTICO (decidem a escolha): impact (impacto visual — para o scroll e tem qualidade de campanha), interest (desperta curiosidade e vontade de saber mais), perceivedBenefit (o público percebe o GANHO dele — não só como a coisa funciona), originality (fora do óbvio do segmento e dos recentes), finish (potencial de acabamento: dá para executar com sofisticação de agência com as ferramentas desta execução), brandFit (tom e posicionamento), action (leva à chamada: clicar, visitar, salvar). PISO (≤ 2 descarta; acima disso não soma): feasibility (executável com o que existe acima; quando a geração de imagem está disponível, fotografia, cena, metáfora ou composição editorial geradas CONTAM como material — um conceito sem captura não é menos viável por isso; 4 já é plenamente executável) e clarity (entende-se em 1 segundo — 4 já é claro). Não favoreça o conceito mais fácil de montar nem force fotografia: vence o de maior potencial comercial e artístico entre os viáveis e claros. Em verdict, 1 frase por conceito: por que ele venceu ou por que foi descartado diante dos outros. Escolha o melhor em chosen e justifique em rationale pelo que ele faz o público sentir e querer, não só pelo que demonstra. Evite como padrão "produto centralizado + título + fundo + logo", "tela com anotação apontando o detalhe" e "abrir com logotipo"; use só quando for a melhor ideia.`,
    // COMPOSIÇÃO (09/12/2026): critério de leitura da peça, não limite de elementos — ver imageConceptSchema.
    ...(input.medium !== "video" ? [COMPOSITION_LINE] : []),
  ];
}

/** Critério de composição na escolha do conceito (imagem): princípio de leitura, sem quantidade fixa nem estilo. */
export const COMPOSITION_LINE = `composition (1–5, também decide a escolha): como a peça SE LÊ no feed — um ponto focal claro, hierarquia (o que se vê primeiro e depois: assunto, título, chamada), elementos integrados entre si e com o texto, e a quantidade de informação que ESTA mensagem precisa. Não existe número certo de elementos: composição rica e organizada pode ser 5; simples e vazia, ou sem relação com o texto, pode ser 2. ≤ 2 descarta: objetos e textos disputando o olhar, informação demais para entender rápido, produto ou benefício escondido no meio de acessórios, ou cena vazia sem propósito. Cada elemento está ali porque ajuda a entender ou a desejar.`;

/**
 * PAUTA EM CAMADAS para o Diretor: o que a pauta OBRIGA (objetivo, público, mensagem, informações, requisitos explícitos,
 * destino da chamada), as RESTRIÇÕES comerciais (verificadas), as regras de FIDELIDADE (valem se o elemento aparecer),
 * o que está PENDENTE de classificação (texto original preservado) e a INSPIRAÇÃO do Bolsão — que ele pode usar,
 * transformar ou ignorar. Nenhuma sugestão vira exigência por estar escrita no imperativo.
 */

/**
 * RESTRIÇÕES SEM REPETIÇÃO (08/12/2026, contexto do Diretor: "URL na legenda" aparecia 3 vezes e "nunca inventar preço" 4).
 * Uma linha sai só quando outra já diz o mesmo: ≥ 75% dos radicais dela estão na outra, ou as duas tratam do mesmo tema
 * fechado (endereço/URL na legenda). Determinístico; a primeira ocorrência (a mais completa vem antes) fica.
 */
const RESTRICTION_TOPICS: ReadonlyArray<ReadonlyArray<RegExp>> = [[/\b(urls?|links?|endere[cç]o)\b/i, /\blegenda\b/i]];
const stems4 = (text: string) => new Set(text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 3).map((word) => word.slice(0, 4)));
export function restrictionCovered(line: string, by: string): boolean {
  if (RESTRICTION_TOPICS.some((topic) => topic.every((re) => re.test(line) && re.test(by)))) return true;
  const own = stems4(line);
  if (own.size < 3) return false;
  const other = stems4(by);
  let shared = 0;
  for (const stem of own) if (other.has(stem)) shared += 1;
  return shared / own.size >= 0.75;
}
export function dedupeRestrictions(lines: readonly string[], covered: readonly string[] = []): string[] {
  const kept: string[] = [];
  for (const line of lines) if (![...covered, ...kept].some((other) => restrictionCovered(line, other))) kept.push(line);
  return kept;
}

export function layeredBriefLines(brief: ResolvedBrief): string[] {
  const list = (title: string, items: readonly string[], max = 8) => (items.length ? [title, ...items.slice(0, max).map((item) => `- ${item}`)] : []);
  const required = [
    ...(brief.objective ? [`Objetivo comercial: ${brief.objective}`] : []),
    ...(brief.audience ? [`Público desta publicação: ${brief.audience}`] : []),
    ...(brief.mainMessage ? [`Mensagem principal a comunicar (O QUE dizer, não o texto pronto): ${brief.mainMessage}`] : []),
    ...brief.mandatoryInfo.map((item) => `Informação obrigatória: ${item}`),
    ...brief.requirements.filter((item) => item.kind !== "fidelity").map((item) => item.kind === "literal_text" && item.literal ? `Texto EXATO exigido pelo cliente: "${item.literal}"` : item.kind === "real_capture" ? `Mostrar a tela/foto REAL (pedido do cliente): ${item.text}` : `Requisito do cliente: ${item.text}`),
    `Destino da chamada: ${ctaDestinationLabel(brief.ctaDestination)}${brief.ctaLiteral ? ` — texto exigido: "${brief.ctaLiteral}"` : " (a frase da chamada é sua)"}.`,
  ];
  const s = brief.suggestions;
  const inspiration = [
    ...s.concept.map((item) => `conceito sugerido: ${item}`),
    ...s.approach.map((item) => `abordagem sugerida: ${item}`),
    ...s.narrative.map((item) => `estrutura sugerida: ${item}`),
    ...s.composition.map((item) => `composição sugerida: ${item}`),
    ...s.headline.map((item) => `título sugerido: ${item}`),
    ...s.other.map((item) => `orientação do prompt da pauta: ${item}`),
  ];
  return [
    ...list("OBRIGATÓRIO DA PAUTA (cumpra):", required, 12),
    ...list("RESTRIÇÕES COMERCIAIS (valem sempre e a revisão confere — liberdade artística não é liberdade para inventar informação):", dedupeRestrictions(brief.restrictions.map((item) => item.text)), 10),
    ...list("REGRAS DE FIDELIDADE (valem SE o elemento aparecer — não obrigam a mostrá-lo):", brief.requirements.filter((item) => item.kind === "fidelity").map((item) => item.text), 6),
    ...list("BENEFÍCIOS VERIFICÁVEIS (consequências reais para o público):", brief.benefits.map((item) => `${item.text}${item.source ? ` [${item.source}]` : ""}`), 8),
    ...list("A CLASSIFICAR (frases antigas da pauta com palavra de obrigação; o cliente ainda não disse se são exigência — preserve a INTENÇÃO, a forma é sua; em requiredCovered diga como tratou cada uma):", brief.pending.map((item) => item.text), 6),
    ...list("INSPIRAÇÃO OPCIONAL DO BOLSÃO (ideias anteriores, NÃO são briefing de composição: use, transforme ou ignore, sem precisar justificar):", inspiration, 10),
    ...list("ALTERNATIVAS SÓ SE A CONDIÇÃO OCORRER (não são pedido do cliente):", brief.fallbacks, 3),
  ];
}

/** Classificação equivalente à antiga, montada a partir das camadas (sem regex decidir obrigatoriedade). */
export function briefingFromLayers(intent: string, brief: ResolvedBrief): BriefingClassification {
  // Linguagem pedida só quando está num REQUISITO do cliente — sugestão do Bolsão não obriga linguagem.
  const requested = classifyBriefing({ intent: "", instructions: brief.requirements.filter((item) => item.kind === "visual" || item.kind === "other").map((item) => item.text) }).requestedLanguages;
  return { intent: intent.trim().slice(0, 300), required: [], preferences: [], suggestions: [], free: DECISIONS.map(([label]) => label), requestedLanguages: requested, ...(brief.fallbacks.length ? { fallbacks: brief.fallbacks.slice(0, 3) } : {}) };
}

/**
 * ENCENAÇÃO DA TELA e NARRATIVA DO CARROSSEL (03/12/2026): decisões do Diretor, não do motor. Genérico — vale para
 * qualquer empresa com telas reais cadastradas; sem telas, o Diretor responde screenUse "none".
 */
function stagingLines(input: CreativeBriefInput): string[] {
  const screens = input.screens ?? [];
  const usage = input.screenUsage;
  const lines: string[] = [];
  if (screens.length) {
    lines.push(
      `TELAS REAIS DA EMPRESA (capturas do site/sistema, anexadas como imagem nesta mesma ordem): ${screens.map((item) => `${item.key} = ${item.label}${item.form ? ` (${item.form === "mobile" ? "tela de celular" : "tela de computador"})` : ""}`).join("; ")}.`,
      `ENCENAÇÃO DA TELA (em staging, decisão sua): (a) "device" — um aparelho FÍSICO na cena (phone, laptop, tablet ou monitor) com a tela REAL encaixada em perspectiva; (b) "window" — a tela real numa janela/recorte sobre a cena; (c) "none" — sem tela: vender pela situação, metáfora, emoção ou resultado. Use aparelho só quando ver o produto em uso for o argumento mais forte desta peça, nunca por hábito. Escolha o aparelho pelo contexto do público (no celular na rua, no notebook no trabalho, no monitor da loja…) e a tela que PROVA a mensagem: screenId (S1, S2…) e region = recorte da imagem anexada em frações 0..1 (x, y, w, h) mostrando o trecho que importa (w = 0 usa a página a partir do topo) — o trecho precisa conter INTERFACE legível (menus, títulos, textos, botões, cards, preços), não só uma foto que está dentro da página; o sistema mede isso e recusa recorte sem interface. Se o conceito diz que algo "aparece na tela", isso precisa estar visível na captura anexada. Tela de celular combina com phone; tela de computador com laptop, monitor ou tablet. Em framing, descreva enquadramento, ângulo, contexto e luz da cena do aparelho. A IA nunca desenha a interface: o que aparece na tela é a captura real.`,
    );
  } else lines.push(`Nenhuma tela real foi anexada para esta pauta: em staging use screenUse "none" e device "none" (não desenhe interface inventada).`);
  // TAMANHO E LEGIBILIDADE DAS TELAS FORA DA COMPOSIÇÃO LIVRE (09/12/2026, RA-NOVA-2026-040b: a peça completa recebia só o
  // nome da tela e o Diretor pediu 86% de uma página de computador numa tela de notebook — texto 7,5 px). A MESMA conta da
  // composição livre (screenFeasibilityLines); na composição livre ela já vem no bloco do layout.
  const measured = screens.filter((item) => item.width && item.height);
  if (measured.length && !input.layout) {
    lines.push(`TAMANHO E LEGIBILIDADE DAS TELAS (medidas reais, conta do motor — vale para qualquer encenação: aparelho, janela ou peça completa). Na arte final o texto da interface precisa de ≥ ${MIN_INTERFACE_TEXT_PX} px; quanto MENOR a tela na cena, MENOR o trecho legível — escolha o trecho (region) pelo tamanho que a tela terá: ${screenFeasibilityLines(measured.map((item) => ({ key: item.key, id: item.key, width: item.width, height: item.height, devicePixelRatio: item.devicePixelRatio, form: item.form }))).join(" ")}`);
  }
  if (usage?.pieces) lines.push(`VARIEDADE: das últimas ${usage.pieces} peças desta marca, ${usage.device} mostraram a tela num aparelho, ${usage.window} numa janela e ${usage.none} sem tela — não troque um padrão repetitivo por outro; varie quando fizer sentido.`);
  if (input.slides?.length) {
    lines.push(`CARROSSEL — NARRATIVA COMERCIAL (em staging.slides, exatamente ${input.slides.length} itens, na ordem dos slides: ${input.slides.map((text, index) => `${index + 1}. "${text}"`).join(" | ")}). Para cada slide: role = a função dele na venda (você escolhe a estrutura que serve a ESTE conteúdo — gancho, problema, virada, prova, benefício, comparação, passo, objeção, chamada… sem fórmula fixa); scene = o que a imagem daquele slide mostra, encenando o PRÓPRIO texto, com a mesma família visual da capa (luz, paleta, acabamento) e progressão clara de um slide para o outro; e a encenação da tela daquele slide (screenUse, device, screenId, region). Não repita a mesma cena nem o mesmo recurso em slides seguidos.`);
  } else lines.push(`Peça única: staging.slides = [].`);
  return lines;
}

const int15 = { type: "integer", minimum: 1, maximum: 5 } as const;
const text = { type: "string" } as const;

/** Schema ESTRITO (todas as chaves obrigatórias) para o `--output-schema` do Codex. */
export const creativeDirectionSchema = {
  type: "object", additionalProperties: false,
  required: ["intent", "objective", "emotion", "audienceInsight", "benefit", "requiredCovered", "concepts", "chosen", "rationale", "staging", "typography", "mustShow"],
  properties: {
    intent: text, objective: text, emotion: text, audienceInsight: text,
    // BENEFÍCIO ANTES DA FUNÇÃO (08/12/2026): o ganho escolhido, de onde vem e se a função é o argumento (só se a pauta pedir).
    benefit: { type: "object", additionalProperties: false, required: ["main", "source", "featureIsArgument", "why"], properties: { main: text, source: text, featureIsArgument: { type: "boolean" }, why: text } },
    requiredCovered: { type: "array", items: text },
    concepts: {
      type: "array", minItems: 3, maxItems: 3,
      items: {
        type: "object", additionalProperties: false,
        required: ["id", "name", "language", "idea", "hook", "story", "reveal", "closing", "visualDevice", "resources", "usesRealisticFootage", "impact", "interest", "perceivedBenefit", "originality", "finish", "brandFit", "action", "feasibility", "clarity", "verdict"],
        properties: {
          id: { type: "string", enum: ["A", "B", "C"] }, name: text, language: text, idea: text, hook: text, story: text, reveal: text, closing: text, visualDevice: text,
          resources: { type: "array", items: text },
          // 07/12/2026 (CMKV-020): sem descrição, o Diretor marcou "true" nos 3 conceitos por usarem a FOTO oficial do
          // catálogo — todos foram descartados como "filmagem inexistente" e a escolha virou "fallback".
          usesRealisticFootage: { type: "boolean", description: "true SOMENTE se o conceito depende de FILMAGEM/VÍDEO realista de pessoas, gestos ou processo (material que não existe). Usar foto oficial do produto, captura de tela ou outra imagem listada em MATERIAIS QUE JÁ EXISTEM é false." },
          impact: int15, originality: int15, feasibility: int15, brandFit: int15, clarity: int15,
          // POTENCIAL COMERCIAL E ARTÍSTICO (08/12/2026): interesse, benefício percebido, acabamento e ação; e o motivo.
          interest: int15, perceivedBenefit: int15, finish: int15, action: int15, verdict: text,
        },
      },
    },
    chosen: { type: "string", enum: ["A", "B", "C"] }, rationale: text,
    // Tipografia do título escolhida pelo Diretor (ver typography.ts).
    typography: typographySchema,
    mustShow: { type: "array", items: { type: "string", enum: [...DIRECTOR_MUST_SHOW] } },
    // Encenação da tela do conceito escolhido + narrativa dos slides (ver stagingLines).
    staging: {
      type: "object", additionalProperties: false, required: ["screenUse", "device", "screenId", "region", "framing", "reason", "slides"],
      properties: {
        screenUse: { type: "string", enum: ["device", "window", "none"] }, device: { type: "string", enum: ["phone", "laptop", "tablet", "monitor", "none"] }, screenId: text, region: { type: "object", additionalProperties: false, required: ["x", "y", "w", "h"], properties: { x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" } } }, framing: text, reason: text,
        slides: { type: "array", items: { type: "object", additionalProperties: false, required: ["role", "scene", "screenUse", "device", "screenId", "region", "framing"],
          properties: { role: text, scene: text, screenUse: { type: "string", enum: ["device", "window", "none"] }, device: { type: "string", enum: ["phone", "laptop", "tablet", "monitor", "none"] }, screenId: text, region: { type: "object", additionalProperties: false, required: ["x", "y", "w", "h"], properties: { x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" } } }, framing: text } } },
      },
    },
  },
} as const;

/*
 * COMPOSIÇÃO NA ESCOLHA DO CONCEITO (09/12/2026, investigação RA-NOVA-2026-040: peças com livro, celular, fita, flores e
 * notebook disputando o olhar passavam por "claras"). Nota própria, na MESMA chamada do Diretor: ponto focal, hierarquia,
 * integração e a quantidade de informação que a mensagem precisa — sem número máximo de elementos (rica e organizada vale
 * 5; simples e vazia pode valer 2). Só imagem: o Diretor de vídeo continua com o schema de antes.
 */
const imageConceptSchema = (() => {
  const base = creativeDirectionSchema.properties.concepts;
  return { ...base, items: { ...base.items, required: [...base.items.required, "composition"], properties: { ...base.items.properties, composition: int15 } } };
})();

/** Imagem e carrossel: a mesma direção + o TEXTO DA PEÇA redigido pelo Diretor na mesma chamada (ver advertising-copy.ts). */
export const imageDirectionSchema = {
  ...creativeDirectionSchema,
  required: [...creativeDirectionSchema.required, "copy"],
  properties: { ...creativeDirectionSchema.properties, concepts: imageConceptSchema, copy: advertisingCopySchema },
} as const;

/** Pauta em camadas: o Diretor também escreve a CHAMADA (destino fixo; texto literal só se o cliente exigir). */
export const imageDirectionCtaSchema = {
  ...imageDirectionSchema,
  properties: { ...imageDirectionSchema.properties, copy: advertisingCopyWithCtaSchema },
} as const;

/** Peça única com COMPOSIÇÃO LIVRE: + a especificação da composição (ver layout-spec.ts). */
export const imageLayoutDirectionSchema = {
  ...imageDirectionSchema,
  required: [...imageDirectionSchema.required, "layout"],
  properties: { ...imageDirectionSchema.properties, layout: layoutSpecSchema },
} as const;

export const imageLayoutDirectionCtaSchema = {
  ...imageLayoutDirectionSchema,
  properties: { ...imageLayoutDirectionSchema.properties, copy: advertisingCopyWithCtaSchema },
} as const;

export type ScreenUse = "device" | "window" | "none";
export type DeviceChoice = "phone" | "laptop" | "tablet" | "monitor";
export type ScreenStaging = { screenUse: ScreenUse; device?: DeviceChoice; screenId?: string; region?: { x: number; y: number; w: number; h: number }; framing?: string };
export type CreativeStaging = ScreenStaging & { reason: string; slides: Array<ScreenStaging & { role: string; scene: string }> };

/**
 * Confere a encenação: tela inexistente não vira aparelho, aparelho sem tela real cai para janela/sem tela, região fora
 * de 0..1 é recortada, e o carrossel fica com exatamente um item por slide (faltando = segue o plano do motor).
 */
export function sanitizeStaging(raw: unknown, ctx: { screens: ReadonlyArray<{ key: string; id: string }>; slides: number }): CreativeStaging | undefined {
  const value = raw as Record<string, unknown> | undefined;
  if (!value || typeof value !== "object") return undefined;
  const byKey = new Map(ctx.screens.map((item) => [item.key.toUpperCase(), item.id]));
  const clamp = (n: unknown) => Math.max(0, Math.min(1, Number(n) || 0));
  const one = (item: Record<string, unknown> | undefined): ScreenStaging => {
    const use = item?.screenUse === "device" || item?.screenUse === "window" || item?.screenUse === "none" ? item.screenUse : "window";
    const device = ["phone", "laptop", "tablet", "monitor"].includes(String(item?.device)) ? (item!.device as DeviceChoice) : undefined;
    const screenId = byKey.get(String(item?.screenId ?? "").trim().toUpperCase());
    const r = item?.region as Record<string, unknown> | undefined;
    const region = r && clamp(r.w) > 0.05 && clamp(r.h) > 0.05 ? { x: clamp(r.x), y: clamp(r.y), w: Math.min(clamp(r.w), 1 - clamp(r.x)), h: Math.min(clamp(r.h), 1 - clamp(r.y)) } : undefined;
    const screenUse: ScreenUse = !ctx.screens.length ? "none" : use === "device" && (!device || !screenId) ? (screenId ? "window" : "none") : use;
    const framing = cut(item?.framing, 300);
    return { screenUse, ...(screenUse === "device" && device ? { device } : {}), ...(screenId && screenUse !== "none" ? { screenId } : {}), ...(region && screenUse !== "none" ? { region } : {}), ...(framing ? { framing } : {}) };
  };
  const slidesRaw = Array.isArray(value.slides) ? (value.slides as Array<Record<string, unknown>>) : [];
  const slides = ctx.slides > 1 && slidesRaw.length === ctx.slides ? slidesRaw.map((item) => ({ ...one(item), role: cut(item.role, 60), scene: cut(item.scene, 400) })) : [];
  return { ...one(value), reason: cut(value.reason, 300), slides };
}

// ----------------------------------------------------------------------------------- seleção determinística

export type CreativeConcept = {
  id: string; name: string; language: string; idea: string; hook: string; story: string; reveal: string; closing: string; visualDevice: string;
  resources: string[]; usesRealisticFootage: boolean; impact: number; originality: number; feasibility: number; brandFit: number;
  /** 05/12/2026: quem vê entende a mensagem em 1 segundo, sem decifrar (ausente nas respostas antigas). */
  clarity?: number;
  /** 08/12/2026: potencial comercial e artístico (ausentes nas respostas antigas → a nota antiga vale). */
  interest?: number; perceivedBenefit?: number; finish?: number; action?: number;
  /** 09/12/2026 (só imagem): leitura da peça — ponto focal, hierarquia, integração e quantidade de informação. */
  composition?: number;
  /** Por que venceu ou foi descartado (escrito pelo Diretor). */
  verdict?: string;
};

/** Benefício principal escolhido pelo Diretor (08/12/2026). */
export type DirectorBenefit = { main: string; source: string; featureIsArgument: boolean; why: string };

export type CreativeDirection = {
  intent: string; objective: string; emotion: string; audienceInsight: string;
  concept: CreativeConcept;
  /** Por que este conceito (do Codex) e o que o sistema conferiu. */
  rationale: string;
  decision: "codex" | "override" | "fallback";
  score: number;
  alternatives: Array<{ id: string; name: string; language: string; score: number; rejected?: string; verdict?: string }>;
  warnings: string[];
  /** Benefício principal (08/12/2026) e por que o conceito escolhido venceu. */
  benefit?: DirectorBenefit;
  chosenVerdict?: string;
  /** Como a tela aparece e a narrativa dos slides (ausente = o motor segue o próprio plano). */
  staging?: CreativeStaging;
  /** Fonte, caixa e palavra de destaque do título (ausente = padrão do renderizador). */
  typography?: TypographyChoice;
  /** Elementos que a peça precisa mostrar com dado real (contrato de composição). */
  mustShow?: DirectorMustShow[];
  /** Texto da peça redigido pelo Diretor e conferido (ver advertising-copy.ts). */
  copy?: AdvertisingCopy;
  /** Composição desenhada pelo Diretor e conferida (ver layout-spec.ts); `issues` bloqueantes voltam para ele. */
  layout?: SanitizedLayout;
  /** Textos do conceito encurtados para caber no registro (sempre no fim de palavra) — auditoria da integridade. */
  truncated?: Array<{ field: string; from: number; to: number }>;
};

const clamp15 = (value: unknown) => Math.max(1, Math.min(5, Math.round(Number(value) || 1)));
const cut = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max);
/**
 * Encurta SEM cortar palavra (09/12/2026, prova PBC-036b: o contrato registrou "campanha urbana n" e "Junto com u") e
 * anota o corte em `log` — o texto do conceito não muda calado.
 */
export function cutWords(value: unknown, max: number, field: string, log?: Array<{ field: string; from: number; to: number }>): string {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const head = text.slice(0, max - 1);
  const space = head.lastIndexOf(" ");
  const out = `${(space > max * 0.6 ? head.slice(0, space) : head).replace(/[\s,;:–—-]+$/, "")}…`;
  log?.push({ field, from: text.length, to: out.length });
  return out;
}
const words = (value: string) => new Set(value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^a-z0-9]+/).filter((item) => item.length > 3));

/** Similaridade (Jaccard) entre dois conceitos — nome, ideia e recurso visual. */
export function conceptSimilarity(a: { name: string; idea?: string; visualDevice?: string }, b: { name: string; idea?: string; visualDevice?: string }): number {
  const x = words(`${a.name} ${a.idea ?? ""} ${a.visualDevice ?? ""}`);
  const y = words(`${b.name} ${b.idea ?? ""} ${b.visualDevice ?? ""}`);
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const item of x) if (y.has(item)) shared += 1;
  return shared / (x.size + y.size - shared);
}

/**
 * Clareza e viabilidade são PISO (08/12/2026): acima de 4 não somam mais. Com 0,25 + 0,15 do peso, "entende na hora" (5)
 * e "usa o ativo exato" (5) faziam a demonstração literal ganhar de um conceito igualmente claro (4) e mais forte —
 * 4 das 5 produções reais de 07/12 foram "tela/produto com anotação". ≤ 2 continua descartado (selectCreativeDirection).
 */
export const FLOOR_SCORE = 4;
const floor = (value: number) => Math.min(FLOOR_SCORE, value);

/**
 * POTENCIAL COMERCIAL E ARTÍSTICO (08/12/2026, PBC-036 5,5): com os sete critérios presentes, a nota é só potencial —
 * impacto, interesse, benefício percebido, originalidade, acabamento, marca e ação. Viabilidade e clareza viram PISO puro
 * (≤ 2 descarta em selectCreativeDirection; acima disso não somam): o conceito mais fácil de montar não ganha por isso.
 */
export const COMMERCIAL_WEIGHTS = { impact: 0.2, interest: 0.12, perceivedBenefit: 0.2, originality: 0.14, finish: 0.12, brandFit: 0.08, action: 0.14 } as const;
const hasCommercial = (c: Partial<CreativeConcept>) => typeof c.interest === "number" && typeof c.perceivedBenefit === "number" && typeof c.finish === "number" && typeof c.action === "number";

/** Nota ponderada: impacto e originalidade pesam mais; viabilidade e marca garantem que dá para fazer bem. */
/** Peso da composição quando o Diretor a avalia (só imagem); os sete critérios comerciais mantêm a proporção entre si. */
export const COMPOSITION_WEIGHT = 0.15;
export const conceptScore = (c: Pick<CreativeConcept, "impact" | "originality" | "feasibility" | "brandFit" | "clarity"> & Partial<Pick<CreativeConcept, "interest" | "perceivedBenefit" | "finish" | "action" | "composition">>) =>
  hasCommercial(c)
    ? Math.round(((typeof c.composition === "number" ? 1 - COMPOSITION_WEIGHT : 1) * Object.entries(COMMERCIAL_WEIGHTS).reduce((sum, [key, weight]) => sum + weight * Number((c as Record<string, unknown>)[key]), 0)
      + (typeof c.composition === "number" ? COMPOSITION_WEIGHT * c.composition : 0)) * 100) / 100
  // CLAREZA (05/12/2026): 58% das telas de 30 dias foram metáfora e o cliente reprovou o que "tem que se esforçar para
  // entender". Com a nota de clareza, ela pesa tanto quanto o impacto — originalidade sozinha não ganha mais a peça.
  : typeof c.clarity === "number"
    ? Math.round((0.3 * c.impact + 0.2 * c.originality + 0.15 * floor(c.feasibility) + 0.1 * c.brandFit + 0.25 * floor(c.clarity)) * 100) / 100
    : Math.round((0.35 * c.impact + 0.3 * c.originality + 0.2 * c.feasibility + 0.15 * c.brandFit) * 100) / 100;

/**
 * Confere a escolha do Codex com regras objetivas e escolhe: conceito inviável (filmagem que não existe,
 * viabilidade ≤ 2), repetido em relação aos recentes da marca ou que ignora a linguagem pedida pelo cliente
 * não passa. Mantém a escolha do Codex quando válida e perto da melhor nota (o julgamento criativo é dele).
 */
export function selectCreativeDirection(raw: unknown, ctx: { inventory: Pick<MaterialInventory, "footage">; recentConcepts?: readonly RecentConcept[]; requestedLanguages?: readonly string[]; screens?: ReadonlyArray<{ key: string; id: string }>; slides?: number; serifOnly?: boolean; recentFaces?: readonly string[];
  /** Texto que PODE ser dito (pauta + fatos) e a legenda original — conferência do texto da peça. */
  copySource?: string; originalCaption?: string;
  /** Textos que a pauta exige LITERALMENTE (avisos obrigatórios incluídos): nunca saem como "instrução interna". */
  requiredTexts?: readonly string[];
  /** Composição livre: telas com tamanho, produtos, obrigatoriedade da tela real e a chamada da pauta. */
  layout?: Omit<SanitizeLayoutContext, "checkLabel"> }): CreativeDirection | undefined {
  const value = raw as Record<string, unknown> | undefined;
  const list = Array.isArray(value?.concepts) ? (value!.concepts as Array<Record<string, unknown>>) : [];
  const truncated: NonNullable<CreativeDirection["truncated"]> = [];
  const concepts: CreativeConcept[] = list.slice(0, 3).map((item, index) => ({
    id: cut(item.id, 1) || "ABC"[index]!, name: cutWords(item.name, 80, `concept${index}.name`, truncated), language: cutWords(item.language, 120, `concept${index}.language`, truncated), idea: cutWords(item.idea, 600, `concept${index}.idea`, truncated), hook: cutWords(item.hook, 300, `concept${index}.hook`, truncated), story: cutWords(item.story, 400, `concept${index}.story`, truncated),
    reveal: cutWords(item.reveal, 300, `concept${index}.reveal`, truncated), closing: cutWords(item.closing, 300, `concept${index}.closing`, truncated), visualDevice: cutWords(item.visualDevice, 300, `concept${index}.visualDevice`, truncated),
    resources: (Array.isArray(item.resources) ? item.resources : []).map((resource) => cut(resource, 80)).filter(Boolean).slice(0, 8),
    usesRealisticFootage: item.usesRealisticFootage === true,
    impact: clamp15(item.impact), originality: clamp15(item.originality), feasibility: clamp15(item.feasibility), brandFit: clamp15(item.brandFit),
    ...(item.clarity !== undefined ? { clarity: clamp15(item.clarity) } : {}),
    ...(["interest", "perceivedBenefit", "finish", "action", "composition"] as const).reduce((acc, key) => (item[key] !== undefined ? { ...acc, [key]: clamp15(item[key]) } : acc), {} as Partial<CreativeConcept>),
    ...(typeof item.verdict === "string" && item.verdict.trim() ? { verdict: cut(item.verdict, 300) } : {}),
  })).filter((item) => item.name && item.idea);
  if (!concepts.length) return undefined;
  const requested = ctx.requestedLanguages ?? [];
  const languageOf = (concept: CreativeConcept) => {
    const text = `${concept.language} ${concept.name} ${concept.idea}`;
    return LANGUAGE_WORDS.filter(([, re]) => re.test(text)).map(([id]) => id);
  };
  const judged = concepts.map((concept) => {
    const recent = (ctx.recentConcepts ?? []).find((item) => conceptSimilarity(concept, item) >= 0.5);
    const rejected = concept.usesRealisticFootage && !ctx.inventory.footage ? "pede filmagem real que não existe"
      : concept.feasibility <= 2 ? "viabilidade baixa com os materiais disponíveis"
        : typeof concept.clarity === "number" && concept.clarity <= 2 ? "difícil de entender sem decifrar (clareza baixa)"
        : typeof concept.composition === "number" && concept.composition <= 2 ? "composição sem foco nem hierarquia (poluída, disputando o olhar, ou vazia)"
        : recent ? `quase igual ao conceito recente "${recent.name}"`
          : requested.length && !requested.some((id) => languageOf(concept).includes(id) || concept.language.toLowerCase().includes((ADVERTISING_LANGUAGES.find((item) => item.id === id)?.label ?? id).toLowerCase().split(" ")[0]!))
            ? "não usa a linguagem pedida pelo cliente" : undefined;
    return { concept, score: conceptScore(concept), rejected };
  });
  const valid = judged.filter((item) => !item.rejected).sort((a, b) => b.score - a.score);
  const codexId = cut(value?.chosen, 1);
  const codexPick = judged.find((item) => item.concept.id === codexId);
  let pick = codexPick && !codexPick.rejected && valid.length && codexPick.score >= valid[0]!.score - 0.5 ? codexPick : valid[0];
  const decision: CreativeDirection["decision"] = !pick ? "fallback" : pick === codexPick ? "codex" : "override";
  const warnings: string[] = [];
  if (!pick) {
    pick = [...judged].sort((a, b) => b.score - a.score)[0]!;
    warnings.push(`nenhum conceito passou nas restrições; usado o de maior nota (${pick.rejected})`);
  } else if (decision === "override") {
    warnings.push(codexPick?.rejected ? `escolha do Codex (${codexPick.concept.name}) descartada: ${codexPick.rejected}` : `escolha do Codex com nota bem abaixo da melhor alternativa`);
  }
  return {
    intent: cutWords(value?.intent, 300, "intent", truncated), objective: cutWords(value?.objective, 240, "objective", truncated), emotion: cutWords(value?.emotion, 160, "emotion", truncated), audienceInsight: cutWords(value?.audienceInsight, 300, "audienceInsight", truncated),
    concept: pick.concept, rationale: cutWords(value?.rationale, 500, "rationale", truncated), decision, score: pick.score,
    alternatives: judged.filter((item) => item !== pick).map((item) => ({ id: item.concept.id, name: item.concept.name, language: item.concept.language, score: item.score, ...(item.rejected ? { rejected: item.rejected } : {}), ...(item.concept.verdict ? { verdict: item.concept.verdict } : {}) })),
    warnings,
    ...((() => {
      const b = value?.benefit as Record<string, unknown> | undefined;
      return b && typeof b.main === "string" && b.main.trim() ? { benefit: { main: cut(b.main, 200), source: cut(b.source, 160), featureIsArgument: b.featureIsArgument === true, why: cut(b.why, 300) } } : {};
    })()),
    ...(pick.concept.verdict ? { chosenVerdict: pick.concept.verdict } : {}),
    ...((() => { const staging = sanitizeStaging(value?.staging, { screens: ctx.screens ?? [], slides: ctx.slides ?? 1 }); return staging ? { staging } : {}; })()),
    ...((() => { const typography = sanitizeTypography(value?.typography, { serifOnly: ctx.serifOnly, recent: ctx.recentFaces }); return typography ? { typography } : {}; })()),
    ...((() => { const copy = value?.copy && ctx.copySource !== undefined ? sanitizeAdvertisingCopy(value.copy, { source: ctx.copySource, originalCaption: ctx.originalCaption, slides: ctx.slides, requiredTexts: ctx.requiredTexts ?? [] }) : undefined; return copy ? { copy } : {}; })()),
    ...((() => {
      if (!ctx.layout || value?.layout === undefined) return {};
      const source = ctx.copySource ?? "";
      return { layout: sanitizeLayoutSpec(value.layout, { ...ctx.layout, checkLabel: (text) => unsupportedClaim(text, source) }) };
    })()),
    ...((() => { const must = Array.isArray(value?.mustShow) ? [...new Set((value.mustShow as unknown[]).map(String).filter((item): item is DirectorMustShow => (DIRECTOR_MUST_SHOW as readonly string[]).includes(item)))] : []; return must.length ? { mustShow: must } : {}; })()),
    // Cortes só do conceito escolhido (posição na lista original) e dos campos gerais.
    ...((() => {
      const at = list.slice(0, 3).findIndex((item, index) => (cut(item.id, 1) || "ABC"[index]) === pick.concept.id);
      const kept = truncated.filter((item) => !/^concept\d/.test(item.field) || item.field.startsWith(`concept${at}.`)).map((item) => ({ ...item, field: item.field.replace(/^concept\d/, "concept") }));
      return kept.length ? { truncated: kept } : {};
    })()),
  };
}

// ----------------------------------------------------------------------------------- uso pelos motores

/** Linhas que entram na instrução da IMAGEM (gerador) e na revisão da cena. */
export function directionImageLines(direction: CreativeDirection): string[] {
  const c = direction.concept;
  return [
    `CONCEITO CRIATIVO ESCOLHIDO: "${c.name}" (${c.language}) — ${c.idea}`,
    `Gancho visual: ${c.hook}. Recurso visual: ${c.visualDevice}.`,
    `Emoção a provocar: ${direction.emotion}. Encene o conceito na composição indicada; a imagem precisa contar a ideia sozinha, sem depender do texto.`,
  ];
}

/** Linhas que entram no plano do VÍDEO e na revisão editorial. */
export function directionVideoLines(direction: CreativeDirection): string[] {
  const c = direction.concept;
  return [
    `CONCEITO ESCOLHIDO: "${c.name}" (${c.language}) — ${c.idea}`,
    `Gancho: ${c.hook} · História: ${c.story} · Revelação: ${c.reveal} · Encerramento: ${c.closing}`,
    `Recurso visual central: ${c.visualDevice}. Emoção: ${direction.emotion}.`,
  ];
}

/**
 * Arquétipos de imagem a favorecer, na ordem, entre os PERMITIDOS para a peça (o motor determinístico decide
 * o que é possível; a direção só reordena dentro disso — nunca libera o que a marca ou o material vetam).
 */
export function preferredArchetypes(direction: CreativeDirection, allowed: readonly string[], slideScene?: string): string[] {
  // Slide do carrossel: a CENA que o Diretor escreveu para ele pesa junto com o conceito (cada tela encena o próprio texto).
  const text = `${slideScene ?? ""} ${direction.concept.language} ${direction.concept.name} ${direction.concept.visualDevice}`.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const fromLanguage = LANGUAGE_WORDS.filter(([, re]) => re.test(text)).flatMap(([id]) => IMAGE_ARCHETYPES_BY_LANGUAGE[id] ?? []);
  const fromDevice = [
    ...(/\b(macro|close|detalhe)\b/.test(text) ? ["concept_closeup", "print_detail"] : []),
    ...(/\b(3d|render|vidro|metal)\b/.test(text) ? ["concept_3d"] : []),
    ...(/\b(pessoa|cena|momento|cotidian\w*|situac\w*)\b/.test(text) ? ["concept_scene", "product_lifestyle"] : []),
    ...(/\b(objeto|simbol\w*|metafor\w*|still)\b/.test(text) ? ["concept_metaphor"] : []),
  ];
  return [...new Set([...fromDevice, ...fromLanguage])].filter((id) => allowed.includes(id));
}

/** Registro compacto da direção no rastro da peça (é dele que a memória lê os conceitos recentes). */
export function directionRecord(direction: CreativeDirection) {
  return {
    name: direction.concept.name, language: direction.concept.language, idea: direction.concept.idea, hook: direction.concept.hook, visualDevice: direction.concept.visualDevice,
    emotion: direction.emotion, decision: direction.decision, score: direction.score, alternatives: direction.alternatives.map((item) => `${item.name}${item.rejected ? ` (descartado: ${item.rejected})` : ""}`),
    // 08/12/2026: por que cada conceito venceu ou perdeu, com a nota, e o benefício escolhido (auditoria da escolha).
    concepts: [{ id: direction.concept.id, name: direction.concept.name, score: direction.score, chosen: true, ...(direction.chosenVerdict ? { verdict: direction.chosenVerdict } : {}) },
      ...direction.alternatives.map((item) => ({ id: item.id, name: item.name, score: item.score, chosen: false, ...(item.rejected ? { rejected: item.rejected } : {}), ...(item.verdict ? { verdict: item.verdict } : {}) }))],
    ...(direction.benefit ? { benefit: direction.benefit } : {}),
    ...(direction.typography ? { typography: { face: direction.typography.face, case: direction.typography.case } } : {}),
    ...(direction.mustShow?.length ? { mustShow: direction.mustShow } : {}),
    // Composição livre: a estrutura (para a variedade) e o resumo (auditoria e memória).
    ...(direction.layout?.spec ? { layout: { signature: layoutSignature(direction.layout.spec).archetype, summary: layoutSummary(direction.layout.spec).slice(0, 400), rationale: direction.layout.spec.rationale, blocking: direction.layout.issues.filter((item) => item.blocking).map((item) => item.code) } } : {}),
    ...(direction.copy ? { copy: { headline: direction.copy.headline, support: direction.copy.support, ...(direction.copy.extras?.length ? { extras: direction.copy.extras } : {}), captionProposed: Boolean(direction.copy.caption), rejected: direction.copy.rejected } } : {}),
    // Como a tela apareceu (a memória conta aparelho × janela × sem tela para pedir variedade ao Diretor).
    ...(direction.staging ? { staging: { screenUse: direction.staging.screenUse, ...(direction.staging.device ? { device: direction.staging.device } : {}), slides: direction.staging.slides.map((item) => ({ role: item.role, screenUse: item.screenUse, ...(item.device ? { device: item.device } : {}) })) } } : {}),
  };
}

/** Conceitos recentes a partir dos rastros guardados nas peças (mais recentes primeiro). */
/** Como as peças recentes mostraram a tela (aparelho, janela, sem tela) — pelo registro da direção ou pelo arquétipo. */
export function screenUsageFrom(records: ReadonlyArray<{ direction?: { staging?: { screenUse?: unknown; slides?: ReadonlyArray<{ screenUse?: unknown }> } } | null; archetypes?: unknown } | null | undefined>, limit = 8) {
  const usage = { pieces: 0, device: 0, window: 0, none: 0 };
  for (const record of records.slice(0, limit)) {
    if (!record) continue;
    const staging = record.direction?.staging;
    const archetypes = Array.isArray(record.archetypes) ? record.archetypes.map(String) : [];
    const uses = staging ? [staging.screenUse, ...(staging.slides ?? []).map((item) => item.screenUse)].map(String) : archetypes.map((id) => id === "device_scene" ? "device" : ["software_scene", "device_laptop", "browser_window", "ui_focus", "phone_conversation"].includes(id) ? "window" : "none");
    if (!uses.length) continue;
    usage.pieces += 1;
    if (uses.includes("device")) usage.device += 1; else if (uses.includes("window")) usage.window += 1; else usage.none += 1;
  }
  return usage;
}

export function recentConceptsFrom(records: ReadonlyArray<{ direction?: { name?: unknown; language?: unknown; idea?: unknown } | null } | null | undefined>, limit = 6): RecentConcept[] {
  const out: RecentConcept[] = [];
  for (const record of records) {
    const d = record?.direction;
    if (!d || typeof d.name !== "string" || !d.name.trim()) continue;
    out.push({ name: d.name.slice(0, 80), ...(typeof d.language === "string" ? { language: d.language.slice(0, 60) } : {}), ...(typeof d.idea === "string" ? { idea: d.idea.slice(0, 200) } : {}) });
    if (out.length >= limit) break;
  }
  return out;
}

/** Monta o brief completo de uma pauta do Bolsão (usado pelo backend do piloto e pela API). */
export function briefFromIdea(input: Omit<CreativeBriefInput, "briefing"> & { instructions: ReadonlyArray<string | undefined> }) {
  // Camadas: a intenção é a do cliente (título e mensagem) — o conceito sugerido do Bolsão é inspiração, não intenção.
  const briefing = input.layers
    ? briefingFromLayers([input.idea.title, input.idea.keyMessage].filter(Boolean).join(" — "), input.layers)
    : classifyBriefing({ intent: [input.idea.title, input.idea.keyMessage, input.idea.concept].filter(Boolean).join(" — "), instructions: input.instructions });
  const layered = Boolean(input.layers) && input.medium !== "video";
  return { briefing, prompt: creativeBriefLines({ ...input, briefing }).join("\n"),
    schema: input.medium === "video" ? creativeDirectionSchema : input.layout && input.medium === "image" ? (layered ? imageLayoutDirectionCtaSchema : imageLayoutDirectionSchema) : (layered ? imageDirectionCtaSchema : imageDirectionSchema) };
}
