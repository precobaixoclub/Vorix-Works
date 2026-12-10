/**
 * PAUTA EM CAMADAS (07/12/2026) — separa, numa pauta do Bolsão, o que é OBRIGATÓRIO do que é INFORMAÇÃO e do que é
 * apenas INSPIRAÇÃO para o Diretor Criativo.
 *
 * Diagnóstico (prova D2, 06/12/2026): a pauta não tinha campo que dissesse o que é obrigatório. O motor decidia frase a
 * frase por expressão regular — uma sugestão escrita com "deve" virava "OBRIGATÓRIO (cumpra à risca)"; uma frase neutra
 * ("Caixa conceitual aberta com três cartões…") virava "PREFERÊNCIA (siga, salvo motivo forte)"; e a restrição "sem
 * afirmar integração não existente" virava só preferência, sem nenhum revisor conferir.
 *
 * Aqui:
 * - `brief` (coluna `editorial_ideas.brief`, opcional) é a classificação EXPLÍCITA feita por quem cria a pauta. Quando
 *   existe, é a fonte da verdade: o texto livre antigo (abordagem, direção visual, estrutura, conceito) vira inspiração.
 * - Sem `brief` (todas as pautas atuais), `interpretLegacyBrief` lê o texto antigo SEM promover sugestão a exigência
 *   artística: restrição de INFORMAÇÃO ("não invente", "não afirme", "sem URL") vira restrição comercial; pedido
 *   explícito de tela real e texto literal ficam como requisito (preservados, marcados para classificação); qualquer
 *   outra frase com palavra de obrigação fica PENDENTE de classificação, com o texto original; o resto é inspiração.
 * - Nada é reescrito no banco: a leitura é feita na hora, e a classificação explícita pode ser gravada depois.
 *
 * Módulo puro (sem rede, sem banco): usado pela API (validação) e pelo motor criativo (Diretor, contrato, revisão).
 */

export const IDEA_BRIEF_VERSION = 1 as const;

/** Tipos de requisito explícito. "real_capture" = mostrar a tela/foto real; "literal_text" = texto exato na arte. */
export const BRIEF_REQUIREMENT_KINDS = ["literal_text", "real_capture", "visual", "fidelity", "other"] as const;
export type BriefRequirementKind = (typeof BRIEF_REQUIREMENT_KINDS)[number];

/** Para onde a chamada leva. A palavra exata da chamada é decisão do Diretor, salvo requisito de texto literal. */
export const CTA_DESTINATIONS = ["link_bio", "whatsapp", "site", "direct_message", "store", "other"] as const;
export type CtaDestination = (typeof CTA_DESTINATIONS)[number];

export type BriefRequirement = { kind: BriefRequirementKind; text: string; literal?: string };
export type BriefBenefit = { text: string; source?: string };
export type BriefSuggestions = { concept?: string[]; approach?: string[]; composition?: string[]; headline?: string[]; caption?: string[]; narrative?: string[] };

/** Classificação explícita gravada na pauta (coluna `brief`). Todos os campos são opcionais. */
export type IdeaBrief = {
  version: typeof IDEA_BRIEF_VERSION;
  /** Informações que a peça precisa comunicar (não a forma). */
  mandatoryInfo?: string[];
  /** Requisitos explícitos do usuário (únicas exigências de execução). */
  requirements?: BriefRequirement[];
  /** Restrições comerciais verificáveis ("não afirmar integração inexistente", "sem preço"). */
  restrictions?: string[];
  ctaDestination?: CtaDestination;
  /** Texto da chamada exigido literalmente (só quando o usuário exigir). */
  ctaLiteral?: string;
  benefits?: BriefBenefit[];
  suggestions?: BriefSuggestions;
  /** Referências criativas da pauta (ids de ativo ou descrições). Inspiram, nunca são molde. */
  references?: string[];
  /** A pauta exige demonstração do produto funcionando (tutorial, passo a passo, "veja como"). */
  demonstrative?: boolean;
  /**
   * VALIDADE (10/12/2026, pautas promocionais): último dia (AAAA-MM-DD, horário de Brasília) em que a pauta pode ir ao ar.
   * Vencida, o piloto não a escolhe (ela fica no Bolsão, sem ser apagada); perto de vencer, ela ganha a vez no calendário.
   */
  validUntil?: string;
};

/** Pauta como o motor a recebe (os campos antigos do Bolsão + a classificação explícita opcional). */
export type BriefSourceIdea = {
  title?: string; commercialObjective?: string; targetAudience?: string; concept?: string; keyMessage?: string;
  approach?: string; visualDirection?: string; narrativeStructure?: string; caption?: string; cta?: string; creativePrompt?: string;
  brief?: IdeaBrief | null;
};

export type PendingItem = { text: string; field: string; reason: string };
export type BriefOrigin = "explicit" | "legacy";

/** Visão única e explicada da pauta, usada por todos os componentes. */
export type ResolvedBrief = {
  origin: BriefOrigin;
  objective: string;
  audience: string;
  mainMessage: string;
  mandatoryInfo: string[];
  requirements: Array<BriefRequirement & { field: string }>;
  restrictions: Array<{ text: string; field: string }>;
  ctaDestination: CtaDestination;
  ctaLiteral?: string;
  /** Chamada escrita na pauta (sugestão, salvo ctaLiteral). */
  ctaSuggestion?: string;
  benefits: BriefBenefit[];
  suggestions: Required<BriefSuggestions> & { other: string[] };
  references: string[];
  demonstrative: boolean;
  /** Frases com palavra de obrigação cuja natureza é ambígua: preservadas com o texto original, pedindo classificação. */
  pending: PendingItem[];
  /** Alternativas condicionais ("se não houver captura, use…"): valem só se a condição ocorrer. */
  fallbacks: string[];
  /** Último dia em que a pauta pode ir ao ar (só na classificação explícita). */
  validUntil?: string;
};

const LIMIT = { item: 400, list: 20 } as const;

// ----------------------------------------------------------------------------------- validação da classificação explícita

export class IdeaBriefError extends Error {
  constructor(message: string) { super(`IDEA_BRIEF_INVALID: ${message}`); }
}

const strList = (value: unknown, where: string): string[] | undefined => {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw new IdeaBriefError(`${where} precisa ser uma lista.`);
  const out = value.map((item, index) => {
    if (typeof item !== "string") throw new IdeaBriefError(`${where} ${index + 1} precisa ser texto.`);
    const text = item.trim();
    if (text.length > LIMIT.item) throw new IdeaBriefError(`${where} ${index + 1} passa de ${LIMIT.item} caracteres.`);
    return text;
  }).filter(Boolean);
  if (out.length > LIMIT.list) throw new IdeaBriefError(`${where}: no máximo ${LIMIT.list} itens.`);
  return out.length ? out : undefined;
};

/** Valida e normaliza a classificação explícita (pacote de pautas, cadastro manual, API). `undefined` = sem classificação. */
export function parseIdeaBrief(input: unknown): IdeaBrief | undefined {
  if (input === undefined || input === null) return undefined;
  if (typeof input !== "object" || Array.isArray(input)) throw new IdeaBriefError("a classificação da pauta precisa ser um objeto.");
  const raw = input as Record<string, unknown>;
  const requirements = raw.requirements === undefined || raw.requirements === null ? undefined : (() => {
    if (!Array.isArray(raw.requirements)) throw new IdeaBriefError("requirements precisa ser uma lista.");
    if (raw.requirements.length > LIMIT.list) throw new IdeaBriefError(`requirements: no máximo ${LIMIT.list} itens.`);
    return raw.requirements.map((item, index) => {
      const value = item as Record<string, unknown>;
      if (!value || typeof value !== "object") throw new IdeaBriefError(`requisito ${index + 1} inválido.`);
      const kind = value.kind ?? "other";
      if (!BRIEF_REQUIREMENT_KINDS.includes(kind as BriefRequirementKind)) throw new IdeaBriefError(`requisito ${index + 1}: tipo "${String(kind)}" inválido.`);
      const text = typeof value.text === "string" ? value.text.trim() : "";
      if (!text) throw new IdeaBriefError(`requisito ${index + 1}: texto obrigatório.`);
      if (text.length > LIMIT.item) throw new IdeaBriefError(`requisito ${index + 1} passa de ${LIMIT.item} caracteres.`);
      const literal = typeof value.literal === "string" && value.literal.trim() ? value.literal.trim().slice(0, 200) : undefined;
      if (kind === "literal_text" && !literal) throw new IdeaBriefError(`requisito ${index + 1}: texto literal sem o texto exato (literal).`);
      return { kind: kind as BriefRequirementKind, text, ...(literal ? { literal } : {}) };
    });
  })();
  const benefits = raw.benefits === undefined || raw.benefits === null ? undefined : (() => {
    if (!Array.isArray(raw.benefits)) throw new IdeaBriefError("benefits precisa ser uma lista.");
    return raw.benefits.slice(0, LIMIT.list).map((item, index) => {
      const value = (typeof item === "string" ? { text: item } : item) as Record<string, unknown>;
      const text = typeof value?.text === "string" ? value.text.trim() : "";
      if (!text) throw new IdeaBriefError(`benefício ${index + 1}: texto obrigatório.`);
      return { text: text.slice(0, LIMIT.item), ...(typeof value.source === "string" && value.source.trim() ? { source: value.source.trim().slice(0, 200) } : {}) };
    });
  })();
  const destination = raw.ctaDestination;
  if (destination !== undefined && destination !== null && !CTA_DESTINATIONS.includes(destination as CtaDestination)) throw new IdeaBriefError(`destino da chamada "${String(destination)}" inválido.`);
  const s = (raw.suggestions ?? {}) as Record<string, unknown>;
  if (typeof s !== "object" || Array.isArray(s)) throw new IdeaBriefError("suggestions precisa ser um objeto.");
  const suggestions: BriefSuggestions = {};
  for (const key of ["concept", "approach", "composition", "headline", "caption", "narrative"] as const) {
    const list = strList(s[key], `sugestão de ${key}`);
    if (list) suggestions[key] = list;
  }
  const mandatoryInfo = strList(raw.mandatoryInfo, "informação obrigatória");
  const restrictions = strList(raw.restrictions, "restrição");
  const references = strList(raw.references, "referência");
  const ctaLiteral = typeof raw.ctaLiteral === "string" && raw.ctaLiteral.trim() ? raw.ctaLiteral.trim().slice(0, 120) : undefined;
  const validUntil = raw.validUntil === undefined || raw.validUntil === null || raw.validUntil === "" ? undefined : String(raw.validUntil).trim();
  if (validUntil !== undefined && !isCalendarDate(validUntil)) throw new IdeaBriefError(`validade "${validUntil}" inválida (use AAAA-MM-DD).`);
  return {
    version: IDEA_BRIEF_VERSION,
    ...(mandatoryInfo ? { mandatoryInfo } : {}),
    ...(requirements?.length ? { requirements } : {}),
    ...(restrictions ? { restrictions } : {}),
    ...(destination ? { ctaDestination: destination as CtaDestination } : {}),
    ...(ctaLiteral ? { ctaLiteral } : {}),
    ...(benefits?.length ? { benefits } : {}),
    ...(Object.keys(suggestions).length ? { suggestions } : {}),
    ...(references ? { references } : {}),
    ...(raw.demonstrative === true ? { demonstrative: true } : {}),
    ...(validUntil ? { validUntil } : {}),
  };
}

// ----------------------------------------------------------------------------------- leitura das pautas antigas

// Os lotes de pautas emendam os campos no prompt criativo sem ponto ("… do módulo Público: Empresas… Conceito: …"):
// os rótulos também separam frases.
const LABEL_SPLIT = /\s+(?=(?:P[úu]blico|Conceito(?: criativo| espec[íi]fico)?|Mensagem(?: central)?|Abordagem|Dire[çc][ãa]o visual(?: espec[íi]fica)?|Progress[ãa]o|Sequ[êe]ncia narrativa|Objetivo(?: comercial)?|Gancho \/ headline|Prova e cuidados)\s*:)/i;
const sentencesOf = (text: string | undefined) => String(text ?? "").split(/(?<=[.!?])\s+|\n+/).flatMap((item) => item.split(LABEL_SPLIT)).map((item) => item.trim()).filter((item) => item.length > 2);
const key = (text: string) => text.toLowerCase().replace(/[\s.;:,!?]+$/g, "").replace(/\s+/g, " ");

/** Plano B ("Se não houver captura, use…"): não é pedido. */
const CONDITIONAL_RE = /^\s*(?:se|caso)\s+(?:n[aã]o|faltar|faltarem|inexistir)\b|^\s*na falta\b|^\s*em caso de falta\b|^\s*quando n[aã]o houver\b|\b(?:se|caso)\s+n[aã]o\s+houver\b/i;

/**
 * Restrição de INFORMAÇÃO (não de arte): proíbe afirmar, inventar, prometer, citar, garantir ou expor um dado comercial,
 * ou escrever URL. Vale sempre — não é preferência. Auxílio de leitura das pautas antigas; nunca cria exigência visual.
 */
const RESTRICTION_RE = /\b(?:n[aã]o|nunca|jamais|sem)\s+(?:\S+\s+){0,2}?(?:afirm\w*|invent\w*|inventá\w*|prome\w*|garant\w*|cit\w*|mencion\w*|divulg\w*|fabric\w*|simul\w*|extrapol\w*|criar sensa[cç][aã]o|dizer|escrever urls?|incluir url|inclua url|inclua (?:o )?endere[cç]o|urls?\b|links? clic[aá]ve\w*)|\b(?:legenda|descri[cç][aã]o)[^.]{0,40}\bn[aã]o pode conter\b|\bsem (?:url|urls|dom[ií]nio|endere[cç]o de site)\b|\bnenhuma? (?:url|link)\w*|\bevite divulgar\b|\brespeitar recursos por plano\b/i;

/** Pedido explícito de mostrar a tela/foto REAL (afirmativo, não condicional). */
const REAL_SCREEN_RE = /\b(?:telas?|capturas?|prints?|interfaces?|p[aá]ginas?)\s+(?:reais?|verdadeiras?|originais?|d[oa]\s+(?:sistema|site|produto|app|aplicativo|plataforma|loja|cat[aá]logo))\b|\btela real\b|\bmockup real\b|\bscreenshots? reais?\b/i;
/**
 * Regra de FIDELIDADE ("telas de produto devem ser reais", "usar a logo oficial sem redesenhar", "preserve estampa"):
 * se o elemento aparecer, é o real — não obriga a mostrá-lo.
 */
const FIDELITY_RE = /\b(?:telas?|capturas?|interfaces?)\b[^.]{0,40}\b(?:devem ser|precisam ser|sempre)\s+reais?\b|\busar exclusivamente capturas? reais?\b|\bn[aã]o recriar telas?\b|\blogo(?:tipo)?\s+(?:oficial|original)\b|\bpreserv\w* (?:a )?(?:estampa|propor[cç][oõ]es|cor)\b|\bsem redesenh\w*\b|\bnunca inventar interface\b/i;
/** Texto EXATO exigido (padrão dos lotes de pautas). */
const LITERAL_TEXT_RE = /TEXTO EXATO DA (?:CAPA\/ARTE|ARTE)\s*:\s*['“"]([^\r\n'”"]+)['”"]/i;
/** Palavra de obrigação: só sinaliza ambiguidade, nunca promove a requisito. */
const OBLIGATION_RE = /\b(obrigat\w*|sempre|nunca|jamais|deve(m)?|precisa(m)?|tem que|t[eê]m que|exatamente|somente|apenas|proibid\w*|mantenha|manter|indispens\w*)\b/i;
/** Rótulos com que os lotes repetem os campos da pauta dentro do prompt criativo. */
const FIELD_ECHO: ReadonlyArray<[RegExp, keyof BriefSuggestions | "skip"]> = [
  [/^(?:dire[cç][aã]o visual(?: espec[ií]fica)?)\s*:/i, "composition"],
  [/^(?:conceito(?: criativo| espec[ií]fico)?|prova e cuidados)\s*:/i, "concept"],
  [/^(?:abordagem)\s*:/i, "approach"],
  [/^(?:progress[aã]o|sequ[eê]ncia narrativa|estrutura)\s*:/i, "narrative"],
  [/^(?:gancho\s*\/\s*headline|headline)\s*:/i, "headline"],
  [/^(?:p[uú]blico|objetivo(?: comercial)?|mensagem(?: central)?|tarefa espec[ií]fica)\s*:/i, "skip"],
];
/** Pauta que pede demonstração do produto funcionando (objetivo/título/mensagem). Auxílio de leitura das pautas antigas. */
const DEMONSTRATIVE_RE = /\b(?:passo a passo|tutorial|como funciona|como usar|veja como|na pr[aá]tica|demonstra[cç][aã]o do|demonstrar (?:o|a|como)|mostrar funcionando)\b/i;

const pushUnique = <T extends { text: string }>(list: T[], item: T) => { if (!list.some((other) => key(other.text) === key(item.text))) list.push(item); };
const cut = (text: string) => text.trim().slice(0, LIMIT.item);

/**
 * Lê uma pauta antiga (sem `brief`) em camadas. Determinístico; não grava nada. Regra central: nenhuma frase vira
 * exigência artística só por conter "deve"/"precisa" — fica pendente de classificação com o texto original.
 */
export function interpretLegacyBrief(idea: BriefSourceIdea): ResolvedBrief {
  const restrictions: ResolvedBrief["restrictions"] = [];
  const requirements: ResolvedBrief["requirements"] = [];
  const pending: PendingItem[] = [];
  const fallbacks: string[] = [];
  const suggestions: ResolvedBrief["suggestions"] = { concept: [], approach: [], composition: [], headline: [], caption: [], narrative: [], other: [] };
  const fields: Array<[string, string | undefined, keyof BriefSuggestions | "other"]> = [
    ["visualDirection", idea.visualDirection, "composition"],
    ["concept", idea.concept, "concept"],
    ["approach", idea.approach, "approach"],
    ["narrativeStructure", idea.narrativeStructure, "narrative"],
    ["creativePrompt", idea.creativePrompt, "other"],
  ];
  const literal = idea.creativePrompt?.match(LITERAL_TEXT_RE)?.[1]?.trim();
  if (literal) requirements.push({ kind: "literal_text", text: `Texto exato da arte: "${literal}"`, literal, field: "creativePrompt" });
  for (const [field, text, layer] of fields) {
    for (const raw of sentencesOf(text)) {
      if (LITERAL_TEXT_RE.test(raw)) continue;
      let sentence = raw;
      let target: keyof BriefSuggestions | "other" | "skip" = layer;
      // Eco dos campos dentro do prompt criativo ("Direção visual: …") = a mesma sugestão, não uma ordem nova.
      if (field === "creativePrompt") {
        const echo = FIELD_ECHO.find(([re]) => re.test(sentence));
        if (echo) { target = echo[1]; sentence = sentence.replace(echo[0], "").trim(); }
      }
      if (target === "skip" || !sentence) continue;
      if (CONDITIONAL_RE.test(sentence)) { if (!fallbacks.includes(sentence)) fallbacks.push(cut(sentence)); continue; }
      const restricted = RESTRICTION_RE.exec(sentence);
      if (restricted) {
        // Oração restritiva DENTRO de uma sugestão ("Uma caixa abre e revela o cartão, sem afirmar integração inexistente"):
        // só a oração vira restrição; o resto continua sugestão (VWX-033: o conceito inteiro ia como restrição).
        const head = sentence.slice(0, restricted.index).trim();
        if (restricted.index > 0 && /[,;:—–-]$/.test(head) && head.length >= 12) {
          const clause = sentence.slice(restricted.index).trim();
          pushUnique(restrictions, { text: cut(clause.charAt(0).toUpperCase() + clause.slice(1)), field });
          sentence = head.replace(/[\s,;:—–-]+$/, "");
        } else { pushUnique(restrictions, { text: cut(sentence), field }); continue; }
      }
      if (FIDELITY_RE.test(sentence)) { pushUnique(requirements, { kind: "fidelity", text: cut(sentence), field }); continue; }
      // Pedido de mostrar a tela real FORA do bloco fixo do prompt: preservado como requisito (o motor já o tratava assim)
      // e marcado para classificação — o usuário decide se era exigência ou sugestão.
      if (REAL_SCREEN_RE.test(sentence) && field !== "creativePrompt") {
        pushUnique(requirements, { kind: "real_capture", text: cut(sentence), field });
        pending.push({ text: cut(sentence), field, reason: "pedido de tela real escrito no texto livre — mantido como requisito até ser classificado" });
        continue;
      }
      if (OBLIGATION_RE.test(sentence)) { if (pending.some((item) => key(item.text) === key(sentence))) continue; pending.push({ text: cut(sentence), field, reason: "frase com palavra de obrigação — pode ser requisito ou sugestão" }); continue; }
      const bucket = target === "other" ? suggestions.other : suggestions[target];
      // A mesma frase em dois campos (eco do prompt criativo) entra uma vez só.
      if (!Object.values(suggestions).some((list) => list.some((item) => key(item) === key(sentence)))) bucket.push(cut(sentence));
    }
  }
  if (idea.caption?.trim()) suggestions.caption.push(cut(idea.caption));
  const core = `${idea.title ?? ""} ${idea.commercialObjective ?? ""} ${idea.keyMessage ?? ""}`;
  return {
    origin: "legacy",
    objective: idea.commercialObjective?.trim() ?? "",
    audience: idea.targetAudience?.trim() ?? "",
    mainMessage: idea.keyMessage?.trim() ?? "",
    mandatoryInfo: [],
    requirements,
    restrictions,
    ctaDestination: ctaDestinationOf(idea.cta, idea.creativePrompt),
    ...(idea.cta?.trim() ? { ctaSuggestion: idea.cta.trim() } : {}),
    benefits: [],
    suggestions,
    references: [],
    demonstrative: DEMONSTRATIVE_RE.test(core),
    pending,
    fallbacks,
  };
}

/** Destino da chamada pelo texto da chamada (e pela regra do prompt criativo). */
export function ctaDestinationOf(cta: string | undefined, prompt?: string): CtaDestination {
  const text = `${cta ?? ""} ${prompt ?? ""}`.toLowerCase();
  if (/link (?:na|da) bio|\bbio\b/.test(cta?.toLowerCase() ?? "") || /cta[^.]{0,30}link na bio/.test(text)) return "link_bio";
  if (/whats\s?app|\bwpp\b|\bzap\b/.test(cta?.toLowerCase() ?? "")) return "whatsapp";
  if (/\bdirect\b|\bdm\b|mensagem privada/.test(cta?.toLowerCase() ?? "")) return "direct_message";
  if (/\bsite\b|\bp[aá]gina\b/.test(cta?.toLowerCase() ?? "")) return "site";
  return cta?.trim() ? "other" : "link_bio";
}

/** Pauta em camadas: a classificação explícita quando existe; senão, a leitura das pautas antigas. */
export function resolveIdeaBrief(idea: BriefSourceIdea): ResolvedBrief {
  const explicit = idea.brief && typeof idea.brief === "object" ? parseIdeaBrief(idea.brief) : undefined;
  if (!explicit) return interpretLegacyBrief(idea);
  // Classificada pelo usuário: o texto livre antigo é INSPIRAÇÃO, sem frase pendente nem exigência implícita.
  const legacySuggestions = (text: string | undefined) => sentencesOf(text).map(cut);
  const s = explicit.suggestions ?? {};
  return {
    origin: "explicit",
    objective: idea.commercialObjective?.trim() ?? "",
    audience: idea.targetAudience?.trim() ?? "",
    mainMessage: idea.keyMessage?.trim() ?? "",
    mandatoryInfo: explicit.mandatoryInfo ?? [],
    requirements: (explicit.requirements ?? []).map((item) => ({ ...item, field: "brief" })),
    restrictions: (explicit.restrictions ?? []).map((text) => ({ text, field: "brief" })),
    ctaDestination: explicit.ctaDestination ?? ctaDestinationOf(idea.cta, idea.creativePrompt),
    ...(explicit.ctaLiteral ? { ctaLiteral: explicit.ctaLiteral } : {}),
    ...(idea.cta?.trim() ? { ctaSuggestion: idea.cta.trim() } : {}),
    benefits: explicit.benefits ?? [],
    suggestions: {
      concept: [...(s.concept ?? []), ...legacySuggestions(idea.concept)],
      approach: [...(s.approach ?? []), ...legacySuggestions(idea.approach)],
      composition: [...(s.composition ?? []), ...legacySuggestions(idea.visualDirection)],
      headline: s.headline ?? [],
      caption: [...(s.caption ?? []), ...(idea.caption?.trim() ? [cut(idea.caption)] : [])],
      narrative: [...(s.narrative ?? []), ...legacySuggestions(idea.narrativeStructure)],
      other: [],
    },
    references: explicit.references ?? [],
    demonstrative: explicit.demonstrative === true || (explicit.requirements ?? []).some((item) => item.kind === "real_capture"),
    pending: [],
    fallbacks: [],
    ...(explicit.validUntil ? { validUntil: explicit.validUntil } : {}),
  };
}

/** Data de calendário real no formato AAAA-MM-DD. */
export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** A pauta já venceu para o dia do horário (AAAA-MM-DD)? Sem validade = nunca vence. */
export function briefExpired(brief: Pick<ResolvedBrief, "validUntil"> | undefined, slotDate: string): boolean {
  return Boolean(brief?.validUntil) && String(brief?.validUntil) < slotDate;
}

/**
 * Restrições comerciais da pauta — SEMPRE aplicadas (contrato, Diretor e revisões), com ou sem a pauta em camadas:
 * restrição de informação nunca é preferência.
 */
export function ideaRestrictions(idea: BriefSourceIdea): string[] {
  return resolveIdeaBrief(idea).restrictions.map((item) => item.text);
}

/** A pauta proíbe URL/endereço na legenda ou na peça (regra explícita ou restrição lida do texto antigo). */
export function forbidsUrl(idea: BriefSourceIdea): boolean {
  const text = [...ideaRestrictions(idea), idea.creativePrompt ?? ""].join(" \n ");
  return /\bsem (?:url|urls|dom[ií]nio|endere[cç]o)|n[aã]o (?:\S+\s+){0,2}?(?:urls?|endere[cç]o de site|dom[ií]nio)\b|(?:legenda|descri[cç][aã]o)[^.]{0,40}n[aã]o pode conter url|nenhuma url|n[aã]o inclua url|n[aã]o escrever urls?/i.test(text);
}

const URL_TOKEN_RE = /\s*(?:\bhttps?:\/\/\S+|\bwww\.\S+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com\.br|com|br|net|org|io|app|site|store|shop|club|online|tech|digital|link|ai)(?:\/\S*)?)/gi;
/**
 * Remove URLs/domínios de uma legenda (quando a pauta proíbe), sem mexer no resto do texto. Ex.: "Link na bio:
 * vorixworks.com/s/x" → "Link na bio." Devolve o texto e se algo foi removido.
 */
export function stripCaptionUrls(caption: string): { caption: string; removed: string[] } {
  const removed: string[] = [];
  const cleaned = caption.replace(URL_TOKEN_RE, (match) => { removed.push(match.trim()); return ""; })
    .replace(/[ \t]+([.,;!?])/g, "$1").replace(/:\s*(?=\n|$)/g, ".").replace(/:\s*\./g, ".").replace(/[ \t]{2,}/g, " ").replace(/\.{2,}/g, ".").trim();
  return { caption: cleaned, removed };
}

const CTA_DESTINATION_LABEL: Readonly<Record<CtaDestination, string>> = {
  link_bio: "o link da bio", whatsapp: "o WhatsApp da empresa", site: "o site da empresa", direct_message: "a mensagem direta", store: "a loja", other: "o destino indicado na chamada da pauta",
};
export const ctaDestinationLabel = (destination: CtaDestination) => CTA_DESTINATION_LABEL[destination];

export type ColorGuidance = { layer: "exigencia" | "restricao" | "a_classificar" | "opcional"; text: string };
const COLOR_WORD_RE = /(?<!\p{L})(?:cor|cores|paleta|preto|preta|branco|branca|verde|amarel\w*|dourad\w*|azul|vermelh\w*|roxo|roxa|lil[áa]s|laranja|rosa|cinza|grafite|neon|bege|marrom|marinho|prata|prateado|fundo\s+(?:claro|clara|escuro|escura))(?!\p{L})|#[\da-f]{6}\b/iu;
/**
 * O QUE A PAUTA DIZ SOBRE CORES, com a CAMADA de cada frase (09/12/2026, PBC-036c: a direção fixa da pauta pedia
 * "amarelo/dourado para destaque pontual"; o contrato da peça não tinha o dourado e a revisão o tratou como cor alheia).
 * A camada decide o peso: exigência e restrição da pauta valem acima do plano de cores da marca; a classificar preserva a
 * intenção; sugestão é opcional. No máximo 4 frases (as de camada mais forte primeiro), cada uma até 280 caracteres.
 */
export function colorGuidance(brief: ResolvedBrief): ColorGuidance[] {
  const sentences = (text: string) => String(text).split(/(?<=[.!?;])\s+/).map((item) => item.trim()).filter((item) => COLOR_WORD_RE.test(item));
  const cut = (text: string) => (text.length <= 280 ? text : `${text.slice(0, 280).replace(/\s+\S*$/, "")}…`);
  const s = brief.suggestions;
  const ordered: ColorGuidance[] = [
    ...[...brief.mandatoryInfo, ...brief.requirements.map((item) => item.text)].flatMap(sentences).map((text) => ({ layer: "exigencia" as const, text })),
    ...brief.restrictions.map((item) => item.text).flatMap(sentences).map((text) => ({ layer: "restricao" as const, text })),
    ...brief.pending.map((item) => item.text).flatMap(sentences).map((text) => ({ layer: "a_classificar" as const, text })),
    ...[...s.composition, ...s.approach, ...s.concept, ...s.narrative, ...s.other].flatMap(sentences).map((text) => ({ layer: "opcional" as const, text })),
  ];
  const seen = new Set<string>();
  return ordered.filter((item) => (seen.has(item.text) ? false : (seen.add(item.text), true))).slice(0, 4).map((item) => ({ ...item, text: cut(item.text) }));
}

/** Resumo para auditoria/rastro (o que entrou em cada camada). */
export function briefSummary(brief: ResolvedBrief) {
  const count = (list: readonly unknown[]) => list.length;
  return {
    origin: brief.origin, requirements: brief.requirements.map((item) => `${item.kind}: ${item.text.slice(0, 80)}`), restrictions: count(brief.restrictions),
    pending: count(brief.pending), suggestions: Object.fromEntries(Object.entries(brief.suggestions).map(([key, list]) => [key, count(list)])),
    ctaDestination: brief.ctaDestination, demonstrative: brief.demonstrative,
  };
}
