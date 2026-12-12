import { createHash, randomInt } from "node:crypto";

/**
 * VERA — assistente operacional da Vorix pelo WhatsApp central (12/12/2026).
 *
 * Módulo PURO (sem rede, sem banco): tipos e regras que não dependem da IA. A IA decide o que fazer; estas regras
 * decidem o que é PERMITIDO e o que pode ser AFIRMADO. Nenhuma decisão de segurança fica no prompt.
 */

export const VERA_MATERIAL_KINDS = ["image", "video", "audio", "document", "link"] as const;
export type VeraMaterialKind = (typeof VERA_MATERIAL_KINDS)[number];

export const VERA_MEMORY_KINDS = ["preference", "decision", "pending", "note", "entity"] as const;
export type VeraMemoryKind = (typeof VERA_MEMORY_KINDS)[number];

export type VeraPhoneLink = {
  id: string; userId: string; phoneE164: string; phoneKey: string; status: "pending" | "verified" | "revoked" | "expired";
  codeHash?: string; codeExpiresAt?: string; attempts: number; verifiedAt?: string; revokedAt?: string; createdAt: string;
  /** LID do WhatsApp associado a este telefone VERIFICADO (visto junto com o telefone na mesma mensagem). */
  lidKey?: string;
};

/** `workspaceId`: a confirmação vale SÓ para a empresa em que foi pedida (trocar de empresa não reaproveita autorização). */
export type VeraPendingConfirmation = { action: VeraSensitiveAction; target: string; summary: string; askedAt: string; workspaceId?: string };

export type VeraConversation = {
  id: string; userId: string; connectionId: string; phoneKey: string;
  activeTenantId?: string; activeWorkspaceId?: string;
  summary?: string; summarizedUntil?: string;
  pendingConfirmation?: VeraPendingConfirmation;
  lastInboundAt?: string; createdAt: string; updatedAt: string;
};

export type VeraMediaRef = {
  url?: string; directPath?: string; mediaKey?: string; fileSha256?: string; fileEncSha256?: string; fileSizeBytes?: number;
};

export type VeraInbound = {
  id: string; connectionId: string; externalMessageId: string; phoneKey: string; phoneE164?: string;
  userId?: string; conversationId?: string; kind: "message" | "link_attempt";
  messageType: string; body?: string; caption?: string; fileName?: string; mimeType?: string; mediaRef?: VeraMediaRef;
  quotedExternalMessageId?: string; sentAt: string; receivedAt: string;
  status: "received" | "processing" | "processed" | "failed" | "ignored"; attempts: number; error?: string;
};

export type VeraToolCallRecord = { id: string; name: string; arguments: Record<string, unknown> };

export type VeraMessage = {
  id: string; conversationId: string; turnId: string; role: "user" | "assistant" | "tool";
  content?: string; toolCalls?: VeraToolCallRecord[]; toolCallId?: string; toolName?: string;
  materialIds: string[]; inboundIds: string[]; externalMessageIds: string[]; workspaceId?: string; createdAt: string;
};

export type VeraMaterialAnalysis = {
  description?: string; transcript?: string; text?: string; durationSeconds?: number; width?: number; height?: number;
  frames?: number; pages?: number; error?: string; untrusted?: boolean;
};

export type VeraMaterialLink = { type: "idea" | "library_asset"; tenantId: string; workspaceId: string; id: string; label?: string; at: string; url?: string };

export type VeraMaterial = {
  id: string; userId: string; conversationId: string; inboundId?: string;
  contextTenantId?: string; contextWorkspaceId?: string;
  kind: VeraMaterialKind; mimeType?: string; sizeBytes?: number; sha256?: string; storageKey?: string; url?: string;
  originalName?: string; caption?: string; receivedAt: string; status: "pending" | "used" | "discarded";
  analysis?: VeraMaterialAnalysis; analysisStatus: "pending" | "done" | "failed" | "skipped";
  links: VeraMaterialLink[]; createdAt: string;
};

export type VeraMemory = {
  id: string; userId: string; tenantId?: string; workspaceId?: string; kind: VeraMemoryKind; text: string;
  refType?: string; refId?: string; sourceMessageId?: string; importance: number; expiresAt?: string; createdAt: string;
};

export type VeraTaskWaitingFor =
  | { type: "production"; requestId: string }
  | { type: "approval"; publicationId: string }
  | { type: "publication"; publicationId: string };

export type VeraTaskAction =
  | { type: "schedule_publication"; localDateTime: string; timezone?: string }
  | { type: "publish_now" }
  | { type: "notify" };

export type VeraTask = {
  id: string; conversationId: string; userId: string; tenantId: string; workspaceId: string;
  status: "waiting" | "done" | "failed" | "cancelled"; description: string;
  waitingFor: VeraTaskWaitingFor; action: VeraTaskAction; authorizationQuote?: string;
  result?: Record<string, unknown>; attempts: number; createdAt: string; updatedAt: string; completedAt?: string;
};

export type VeraActionStatus = "ok" | "error" | "denied" | "needs_confirmation" | "invalid";

export type VeraProductionRequest = {
  id: string; tenantId: string; workspaceId: string; ideaId: string; format: "single_image" | "carousel" | "video";
  quantity: number; notes?: string; requestedBy: string; source: string; approvalOnly: boolean;
  status: "pending" | "claimed" | "done" | "failed" | "cancelled"; publicationIds: string[]; error?: string;
  createdAt: string; claimedAt?: string; completedAt?: string;
  /** Quando o cliente quer publicar se aprovar (local da empresa, AAAA-MM-DDTHH:mm). */
  targetLocal?: string;
  /** Horário editorial (AAAA-MM-DDTHH:mm, 12h/19h) reservado pelo consumidor da fila. */
  plannedSlot?: string;
  detail?: string;
};

// ------------------------------------------------------------------------------------------------ texto normalizado

/** Minúsculas, sem acentos, espaços simples — base de todas as comparações literais. */
export function normalizeForMatch(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

// ------------------------------------------------------------------------------------------- autorização verificável

/**
 * Ações sensíveis: só executam com autorização EXPLÍCITA do usuário. A IA precisa citar o trecho exato da mensagem do
 * usuário que autoriza (`quote`); o backend confere que o trecho existe nas mensagens do próprio usuário (texto ou áudio
 * transcrito dele — nunca conteúdo de documento, imagem ou página) e que ele expressa a ação. Assim, nem a IA nem uma
 * instrução escondida num arquivo conseguem "inventar" uma autorização.
 */
export const VERA_SENSITIVE_ACTIONS = ["publish_now", "cancel_publication", "delete_idea", "archive_record", "approve_publication", "schedule_after_approval", "reschedule_publication", "schedule_publication", "forget_memory", "discard_materials"] as const;
export type VeraSensitiveAction = (typeof VERA_SENSITIVE_ACTIONS)[number];

const ACTION_STEMS: Record<VeraSensitiveAction, readonly string[]> = {
  publish_now: ["publica", "publique", "publicar", "posta", "poste", "postar", "sobe", "subir", "manda pro ar", "coloca no ar", "no ar"],
  cancel_publication: ["cancela", "cancele", "cancelar", "tira", "tire", "tirar", "desmarca", "desmarque", "suspende", "suspenda", "nao publica", "nao publique", "nao posta", "nao poste", "remove", "remova", "esquece", "esqueca"],
  delete_idea: ["exclui", "exclua", "excluir", "apaga", "apague", "apagar", "deleta", "delete", "deletar", "remove", "remova", "remover", "joga fora"],
  archive_record: ["arquiva", "arquive", "arquivar", "esquece", "esqueca", "descarta", "descarte", "tira", "tire", "deixa de lado", "exclui", "exclua", "apaga", "apague", "remove"],
  approve_publication: ["aprova", "aprovo", "aprove", "aprovar", "aprovad", "gostei", "pode publicar", "pode postar", "pode seguir", "pode mandar", "esta otim", "ta otim", "ficou otim", "ficou bo", "ficou perfeit", "perfeit", "manda ver", "pode ir"],
  schedule_after_approval: ["publica", "publicar", "posta", "postar", "agenda", "agendar", "programa", "programar", "quero no ar", "sobe", "subir"],
  reschedule_publication: ["passa", "passe", "muda", "mude", "mudar", "troca", "troque", "trocar", "remarca", "remarque", "adia", "adie", "antecipa", "antecipe", "agenda", "agende", "move", "mova", "joga", "coloca", "coloque", "altera", "altere", "reagenda"],
  schedule_publication: ["agenda", "agende", "agendar", "programa", "programe", "posta", "poste", "postar", "publica", "publique", "publicar", "quero postar", "quero publicar", "marca", "marque", "sobe", "coloca", "coloque"],
  forget_memory: ["esquece", "esqueca", "apaga", "apague", "nao lembra", "remove", "remova", "exclui", "exclua", "deleta"],
  discard_materials: ["descarta", "descarte", "apaga", "apague", "exclui", "exclua", "joga fora", "nao usa", "nao use", "esquece", "esqueca", "remove", "remova"],
};

/** Respostas curtas que confirmam uma pergunta de confirmação feita pela Vera no turno anterior. */
const AFFIRMATIVES = ["sim", "pode", "confirmo", "confirmado", "isso", "ok", "okay", "manda", "claro", "beleza", "blz", "fechado", "pode sim", "sim pode", "positivo", "certo", "exato", "isso mesmo", "por favor", "pode ser", "bora", "vai", "segue", "fechou"];

/** Janela em que uma pergunta de confirmação ainda vale. */
export const VERA_CONFIRMATION_TTL_MS = 30 * 60_000;

export type AuthorizationVerdict = { ok: true; basis: "explicit" | "confirmation" } | { ok: false; reason: string };

export function verifyAuthorizationQuote(input: {
  action: VeraSensitiveAction;
  target: string;
  quote: string | undefined;
  /** Textos do PRÓPRIO usuário neste turno (mensagens e transcrições dos áudios dele). */
  userTexts: readonly string[];
  pendingConfirmation?: VeraPendingConfirmation;
  /** Empresa da ação: uma confirmação pedida em outra empresa não vale. */
  workspaceId?: string;
  now: Date;
}): AuthorizationVerdict {
  const quote = normalizeForMatch(input.quote ?? "");
  if (quote.length < 2) return { ok: false, reason: "sem trecho de autorização do usuário" };
  const texts = input.userTexts.map(normalizeForMatch).filter(Boolean);
  const present = texts.some((text) => ` ${text} `.includes(` ${quote} `) || (quote.length >= 6 && text.includes(quote)));
  if (!present) return { ok: false, reason: "o trecho citado não está nas mensagens do usuário neste turno" };
  const stems = ACTION_STEMS[input.action];
  if (stems.some((stem) => ` ${quote}`.includes(` ${stem}`))) return { ok: true, basis: "explicit" };
  const pending = input.pendingConfirmation;
  const fresh = pending && pending.action === input.action && pending.target === input.target
    && (pending.workspaceId ?? "") === (input.workspaceId ?? "")
    && input.now.getTime() - new Date(pending.askedAt).getTime() <= VERA_CONFIRMATION_TTL_MS;
  if (fresh && AFFIRMATIVES.some((word) => quote === word || quote.startsWith(`${word} `) || quote.endsWith(` ${word}`))) return { ok: true, basis: "confirmation" };
  return { ok: false, reason: fresh ? "a resposta não confirma a ação perguntada" : "o trecho não expressa essa ação" };
}

// ----------------------------------------------------------------------------- afirmações sem confirmação do sistema

/**
 * Categorias de ação que uma resposta pode afirmar ter feito ("publiquei", "agendei"…). Uma resposta só pode afirmar uma
 * ação se uma ferramenta dessa categoria terminou com sucesso NESTE turno. A checagem é deliberadamente estreita: só
 * verbos de ação na primeira pessoa do passado ou particípios que indicam que algo FOI feito agora.
 */
export type VeraClaimCategory = "publish" | "schedule" | "idea" | "library" | "cancel" | "delete" | "approval" | "production" | "memory" | "company";

const CLAIM_PATTERNS: Array<{ category: VeraClaimCategory; pattern: RegExp }> = [
  { category: "publish", pattern: /\b(publiquei|postei|ja (esta|ta) no ar|foi publicad[oa]|subi (o|a|os|as) (post|video|imagem|carrossel|publicac))/ },
  { category: "schedule", pattern: /\b(agendei|reagendei|remarquei|programei|deixei agendad|ficou agendad|ja (esta|ta) agendad)/ },
  { category: "idea", pattern: /\b(cadastrei|registrei a ideia|criei a ideia|adicionei (a|uma|essa|esta) ideia|coloquei no bolsao|salvei a ideia|atualizei a ideia|complementei|vinculei|anexei)/ },
  { category: "library", pattern: /\b(guardei|salvei (na|as|os) (biblioteca|fotos|videos|imagens|arquivos)|adicionei (na|a) biblioteca|marquei (como|a imagem|o video|a foto))/ },
  { category: "cancel", pattern: /\b(cancelei|desmarquei|suspendi)/ },
  { category: "delete", pattern: /\b(exclui|apaguei|deletei|arquivei|descartei)\b/ },
  { category: "approval", pattern: /\b(aprovei|reprovei|registrei (a|sua) (aprovacao|reprovacao|decisao)|pedi (a|uma) refacao|encaminhei (a|o) refacao)/ },
  { category: "production", pattern: /\b(pedi (a|uma) produc|solicitei (a|uma) produc|encaminhei (a|o|para) (produc|diretor)|coloquei na fila)/ },
  { category: "memory", pattern: /\b(anotei|vou lembrar|guardei na memoria|esqueci (isso|essa|aquela|o que))/ },
  { category: "company", pattern: /\b(atualizei o perfil|registrei (no|na) perfil|salvei (no|na) perfil|adicionei (ao|no) perfil)/ },
];

export function detectActionClaims(text: string): VeraClaimCategory[] {
  const normalized = normalizeForMatch(text);
  return [...new Set(CLAIM_PATTERNS.filter(({ pattern }) => pattern.test(normalized)).map(({ category }) => category))];
}

export function unconfirmedClaims(text: string, confirmed: ReadonlySet<VeraClaimCategory>): VeraClaimCategory[] {
  return detectActionClaims(text).filter((category) => !confirmed.has(category));
}

// --------------------------------------------------------------------------------------------- vínculo do telefone

/** Código de vínculo: sem letras/dígitos confundíveis (0/O, 1/I/L). */
const LINK_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const VERA_LINK_CODE_TTL_MS = 15 * 60_000;
export const VERA_LINK_MAX_ATTEMPTS = 5;

export function generateLinkCode(): string {
  let code = "";
  for (let index = 0; index < 6; index += 1) code += LINK_ALPHABET[randomInt(LINK_ALPHABET.length)];
  return `VERA-${code}`;
}

export function hashLinkCode(code: string): string {
  return createHash("sha256").update(code.trim().toUpperCase()).digest("hex");
}

/** Extrai um código de vínculo de uma mensagem ("VERA-AB12CD", "vera ab12cd"). */
export function extractLinkCode(text: string | undefined): string | undefined {
  const match = /\bvera[\s-]?([a-z2-9]{6})\b/i.exec(String(text ?? ""));
  if (!match) return undefined;
  const code = match[1]!.toUpperCase();
  if ([...code].some((char) => !LINK_ALPHABET.includes(char))) return undefined;
  return `VERA-${code}`;
}

// ------------------------------------------------------------------------------------------------ materiais

export function materialKindFor(messageType: string, mimeType?: string): VeraMaterialKind | undefined {
  const type = messageType.toLowerCase();
  if (type === "image" || type === "sticker") return type === "sticker" ? undefined : "image";
  if (type === "video") return "video";
  if (type === "audio" || type === "ptt" || type === "voice") return "audio";
  if (type === "document") {
    if (mimeType?.startsWith("image/")) return "image";
    if (mimeType?.startsWith("video/")) return "video";
    if (mimeType?.startsWith("audio/")) return "audio";
    return "document";
  }
  return undefined;
}

const URL_PATTERN = /\bhttps?:\/\/[^\s<>"']{4,2000}/gi;

export function extractLinks(text: string | undefined): string[] {
  return [...new Set((String(text ?? "").match(URL_PATTERN) ?? []).map((url) => url.replace(/[.,;:!?)\]]+$/, "")))].slice(0, 10);
}

/**
 * Conteúdo vindo de arquivos, páginas e transcrições de terceiros entra no contexto da IA SEMPRE delimitado e rotulado
 * como dado não confiável. Delimitadores dentro do conteúdo são neutralizados para ninguém "fechar" o bloco por dentro.
 */
export function wrapUntrusted(label: string, content: string, maxChars = 4_000): string {
  const clean = content.replace(/<\/?conteudo_nao_confiavel[^>]*>/gi, "[delimitador removido]").slice(0, maxChars);
  const truncated = content.length > maxChars ? "\n[…conteúdo truncado]" : "";
  return `<conteudo_nao_confiavel origem="${label.replace(/"/g, "'")}">\n${clean}${truncated}\n</conteudo_nao_confiavel>`;
}

// ------------------------------------------------------------------------------------------ esforço proporcional

export type VeraReasoningEffort = "low" | "medium" | "high";

/**
 * Raciocínio proporcional à complexidade: conversa curta e simples usa esforço baixo; pedidos com várias ações,
 * materiais, datas ou condições sobem. Nunca troca o MODELO — só o esforço de raciocínio do mesmo modelo.
 */
export function chooseReasoningEffort(input: { text: string; materialCount: number; openTasks: number }): VeraReasoningEffort {
  const text = normalizeForMatch(input.text);
  const words = text ? text.split(" ").length : 0;
  const actionWords = (text.match(/\b(cria|crie|cadastra|cadastre|adiciona|adicione|produz|produza|faz|faca|agenda|agende|publica|publique|muda|mude|troca|cancela|aprova|refaz|manda|envia|pega|guarda|vincula|escolhe)\w*/g) ?? []).length;
  const conditional = /\b(se eu|depois que|quando|caso|assim que|antes de)\b/.test(text);
  const temporal = /\b(amanha|hoje|segunda|terca|quarta|quinta|sexta|sabado|domingo|semana|\d{1,2}h|\d{1,2} horas|as \d)/.test(text);
  let score = 0;
  if (words > 40) score += 1;
  if (actionWords >= 2) score += 2; else if (actionWords === 1) score += 1;
  if (conditional) score += 2;
  if (temporal && actionWords) score += 1;
  if (input.materialCount > 0) score += 1;
  if (input.openTasks > 0 && actionWords) score += 1;
  if (score >= 4) return "high";
  if (score >= 1) return "medium";
  return "low";
}

// ----------------------------------------------------------------------------------------- memória por relevância

const STOPWORDS = new Set("a o as os de da do das dos e em no na nos nas um uma uns umas que para pra pro por com sem se eu voce vc me te ele ela isso isto esse essa este esta aquele aquela aquilo ja nao sim mais mas ou como qual quais quando onde foi ser ter tem vai vou ta tá esta estao meu minha seu sua nosso nossa ai la aqui entao tambem muito bem so so".split(" "));

export function keywords(text: string): string[] {
  return [...new Set(normalizeForMatch(text).split(" ").filter((word) => word.length > 2 && !STOPWORDS.has(word)).map((word) => word.slice(0, 7)))];
}

/** Pontua uma memória para o texto atual: palavras em comum + recência + importância. */
export function scoreMemory(memory: Pick<VeraMemory, "text" | "createdAt" | "importance" | "kind">, query: readonly string[], now: Date): number {
  const words = new Set(keywords(memory.text));
  const overlap = query.filter((word) => words.has(word)).length;
  const ageDays = Math.max(0, (now.getTime() - new Date(memory.createdAt).getTime()) / 86_400_000);
  const recency = 1 / (1 + ageDays / 7);
  const kindBonus = memory.kind === "pending" || memory.kind === "preference" ? 0.6 : 0;
  return overlap * 2 + recency + memory.importance * 0.3 + kindBonus;
}

// ---------------------------------------------------------------------------------------------- envio WhatsApp

/** Quebra uma resposta longa em partes que o WhatsApp aceita, preferindo parágrafos. */
export function splitForWhatsApp(text: string, max = 3_500): string[] {
  const clean = text.trim();
  if (clean.length <= max) return clean ? [clean] : [];
  const parts: string[] = [];
  let current = "";
  for (const paragraph of clean.split(/\n{2,}/)) {
    if ((current ? `${current}\n\n${paragraph}` : paragraph).length <= max) { current = current ? `${current}\n\n${paragraph}` : paragraph; continue; }
    if (current) parts.push(current);
    if (paragraph.length <= max) { current = paragraph; continue; }
    for (let index = 0; index < paragraph.length; index += max) parts.push(paragraph.slice(index, index + max));
    current = "";
  }
  if (current) parts.push(current);
  return parts;
}

/** Data/hora local legível para o prompt ("sexta-feira, 12/12/2026 14:05"). */
export function describeLocalNow(now: Date, timezone: string): { label: string; isoLocal: string } {
  const parts = new Intl.DateTimeFormat("pt-BR", { timeZone: timezone, weekday: "long", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const isoLocal = `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
  return { label: `${get("weekday")}, ${get("day")}/${get("month")}/${get("year")} ${get("hour")}:${get("minute")}`, isoLocal };
}
