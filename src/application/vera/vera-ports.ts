import type { Permission } from "../../domain/identity/identity.model.js";
import type {
  VeraConversation, VeraInbound, VeraMaterial, VeraMemory, VeraMessage, VeraPhoneLink, VeraProductionRequest, VeraTask,
  VeraActionStatus, VeraMemoryKind,
} from "../../domain/vera/vera.model.js";

// ------------------------------------------------------------------------------------------------ persistência

export type VeraUsageRecord = {
  id: string; conversationId?: string; turnId?: string; userId?: string; tenantId?: string; workspaceId?: string;
  operation: "turno" | "resumo" | "visao" | "transcricao" | "video";
  provider: string; model?: string; reasoningEffort?: string; imageInputs?: number;
  inputTokens?: number; cachedInputTokens?: number; cacheWriteTokens?: number; outputTokens?: number; reasoningTokens?: number; audioSeconds?: number;
  equivalentUsd?: number; equivalentBasis?: string; chargedUsd?: number; chargeKind: "por_chamada" | "assinatura" | "sem_custo";
  latencyMs?: number; tools?: string[]; outcome?: string;
};

export type VeraOutboxItem = {
  id: string; conversationId?: string; connectionId: string; phoneKey: string; dedupeKey: string; body: string;
  status: "pending" | "sending" | "sent" | "failed" | "uncertain"; attempts: number; nextAttemptAt: string; lastError?: string; externalMessageId?: string; createdAt: string;
};

export type VeraActionRecord = {
  id: string; idempotencyKey: string; conversationId?: string; turnId?: string; userId: string; tenantId?: string; workspaceId?: string;
  tool: string; args?: unknown; status: VeraActionStatus; result?: unknown; error?: string; latencyMs?: number; createdAt?: string;
};

export type VeraUsageSummaryRow = { tenantId: string | null; workspaceId: string | null; operation: string; model: string | null; calls: number; inputTokens: number; cachedInputTokens: number; outputTokens: number; reasoningTokens: number; equivalentUsd: number | null; chargedUsd: number | null; avgLatencyMs: number | null };

export interface VeraRepositoryPort {
  // vínculo do telefone
  createLink(input: { id: string; userId: string; phoneE164: string; phoneKey: string; codeHash: string; codeExpiresAt: string }): Promise<VeraPhoneLink>;
  listLinksByUser(userId: string): Promise<VeraPhoneLink[]>;
  revokeLink(input: { id: string; userId: string; at: string }): Promise<boolean>;
  findVerifiedLink(phoneKey: string): Promise<VeraPhoneLink | undefined>;
  findPendingLinks(phoneKey: string): Promise<VeraPhoneLink[]>;
  markLinkAttempt(id: string): Promise<void>;
  verifyLink(input: { id: string; at: string }): Promise<boolean>;
  /** Vínculo verificado pelo LID do WhatsApp (associação gravada só a partir de mensagem com telefone verificado + LID). */
  findVerifiedLinkByLid(lidKey: string): Promise<VeraPhoneLink | undefined>;
  attachLid(linkId: string, lidKey: string): Promise<void>;

  // conversa
  getOrCreateConversation(input: { id: string; userId: string; connectionId: string; phoneKey: string }): Promise<VeraConversation>;
  getConversation(id: string): Promise<VeraConversation | undefined>;
  updateConversation(id: string, patch: Partial<Pick<VeraConversation, "activeTenantId" | "activeWorkspaceId" | "summary" | "summarizedUntil" | "lastInboundAt">> & { pendingConfirmation?: VeraConversation["pendingConfirmation"] | null }): Promise<void>;
  acquireLease(conversationId: string, owner: string, untilIso: string, nowIso: string): Promise<boolean>;
  releaseLease(conversationId: string, owner: string): Promise<void>;

  // mensagens recebidas
  insertInbound(input: Omit<VeraInbound, "status" | "attempts" | "receivedAt"> & { receivedAt?: string }): Promise<{ inserted: boolean }>;
  listConversationsWithPending(limit: number): Promise<Array<{ conversationId: string; lastReceivedAt: string; attempts: number }>>;
  listPendingInbound(conversationId: string): Promise<VeraInbound[]>;
  listPendingLinkAttempts(limit: number): Promise<VeraInbound[]>;
  markInbound(ids: readonly string[], patch: { status: VeraInbound["status"]; error?: string; incrementAttempts?: boolean; at: string }): Promise<void>;

  // histórico
  appendMessages(messages: readonly VeraMessage[]): Promise<void>;
  listRecentMessages(conversationId: string, limit: number): Promise<VeraMessage[]>;
  listMessagesAfter(conversationId: string, afterIso: string | undefined, limit: number): Promise<VeraMessage[]>;
  countMessagesAfter(conversationId: string, afterIso: string | undefined): Promise<number>;

  // ecos das mensagens enviadas pela Vera
  recordOutbound(connectionId: string, externalMessageIds: readonly string[], conversationId: string): Promise<void>;
  isOutbound(connectionId: string, externalMessageId: string): Promise<boolean>;

  // fila de envio (retentativa controlada, sem duplicar)
  enqueueOutbox(items: ReadonlyArray<{ id: string; conversationId?: string; connectionId: string; phoneKey: string; dedupeKey: string; body: string }>): Promise<void>;
  /** Próxima mensagem devida, respeitando a ordem por telefone (uma anterior não enviada segura as seguintes). Marca "sending". */
  claimNextOutbox(nowIso: string): Promise<VeraOutboxItem | undefined>;
  markOutbox(id: string, patch: { status: VeraOutboxItem["status"]; error?: string; externalMessageId?: string; nextAttemptAt?: string; at: string }): Promise<void>;
  /** "sending" parado (processo caiu no meio do envio): vira "uncertain" e NÃO é reenviado sozinho. */
  expireStaleSending(beforeIso: string): Promise<VeraOutboxItem[]>;

  // materiais
  insertMaterial(material: VeraMaterial): Promise<{ material: VeraMaterial; duplicate: boolean }>;
  updateMaterial(id: string, patch: Partial<Pick<VeraMaterial, "status" | "analysis" | "analysisStatus" | "links" | "storageKey" | "url" | "contextTenantId" | "contextWorkspaceId">>): Promise<void>;
  getMaterials(userId: string, ids: readonly string[]): Promise<VeraMaterial[]>;
  listMaterials(userId: string, filter: { status?: VeraMaterial["status"]; sinceIso?: string; limit: number }): Promise<VeraMaterial[]>;
  deleteMaterialsBefore(beforeIso: string, limit: number): Promise<Array<{ id: string; storageKey?: string }>>;

  // memória
  addMemory(memory: VeraMemory): Promise<void>;
  listMemories(userId: string, filter: { limit: number; kinds?: readonly VeraMemoryKind[]; nowIso: string }): Promise<VeraMemory[]>;
  deleteMemory(userId: string, id: string, at: string): Promise<boolean>;

  // tarefas
  createTask(task: VeraTask): Promise<void>;
  listTasks(userId: string, status?: VeraTask["status"]): Promise<VeraTask[]>;
  listWaitingTasks(limit: number): Promise<VeraTask[]>;
  updateTask(id: string, patch: Partial<Pick<VeraTask, "status" | "waitingFor" | "result" | "completedAt" | "attempts">>, at: string): Promise<void>;

  // auditoria e idempotência
  findAction(idempotencyKey: string): Promise<VeraActionRecord | undefined>;
  recordAction(action: VeraActionRecord): Promise<void>;
  listActions(filter: { userId?: string; workspaceId?: string; limit: number }): Promise<VeraActionRecord[]>;

  // consumo
  recordUsage(usage: VeraUsageRecord): Promise<void>;
  /** Atribui à empresa tratada na interação o consumo dela que ficou sem empresa (nunca cria nem duplica linhas). */
  attributeTurnUsage(turnId: string, tenantId: string, workspaceId: string): Promise<void>;
  spentSince(filter: { tenantId?: string; userId?: string; workspaceId?: string; sinceIso: string }): Promise<{ equivalentUsd: number; turns: number }>;
  usageSummary(filter: { sinceIso: string; untilIso: string; tenantId?: string }): Promise<VeraUsageSummaryRow[]>;

  // pedidos de produção
  createProductionRequest(request: VeraProductionRequest): Promise<{ request: VeraProductionRequest; existing: boolean }>;
  getProductionRequest(tenantId: string, workspaceId: string, id: string): Promise<VeraProductionRequest | undefined>;
  listProductionRequests(tenantId: string, workspaceId: string, limit: number): Promise<VeraProductionRequest[]>;
  countProductionRequestsSince(workspaceId: string, sinceIso: string): Promise<number>;
}

// ------------------------------------------------------------------------------------------------ motor de IA

/** `cacheBreakpoint`: fim de um trecho estável e reaproveitável (cache do provedor) — o histórico de cada turno anterior. */
export type VeraContentPart = { type: "text"; text: string; cacheBreakpoint?: boolean } | { type: "image"; mimeType: string; dataBase64: string };

export type VeraModelToolCall = { id: string; name: string; arguments: Record<string, unknown>; rawArguments?: string };

export type VeraModelItem =
  /** Contexto do sistema montado a cada turno (data, empresas, memória) — nunca texto do usuário. */
  | { role: "developer"; text: string; cacheBreakpoint?: boolean }
  | { role: "user"; content: VeraContentPart[] }
  /** Esforço de raciocínio DESTA interação, logo depois da mensagem do cliente: trocar o esforço no topo do pedido apaga o
   *  cache do provedor; como item da conversa, o prefixo anterior continua reaproveitável. */
  | { role: "effort"; effort: "low" | "medium" | "high" }
  | { role: "assistant"; text?: string; toolCalls?: VeraModelToolCall[]; providerItems?: unknown[] }
  | { role: "tool"; callId: string; name: string; output: string };

export type VeraToolSpec = { name: string; description: string; parameters: Record<string, unknown> };

export type VeraModelRequest = {
  purpose: "turno" | "resumo" | "visao";
  system: string;
  items: VeraModelItem[];
  tools?: VeraToolSpec[];
  reasoningEffort: "low" | "medium" | "high";
  /** Esforço FIXO no topo do pedido (o mesmo em todas as chamadas da Vera, para não invalidar o cache); a variação por
   *  interação vai no item `effort`. Ausente = `reasoningEffort` no topo. */
  stableReasoningEffort?: "low" | "medium" | "high";
  maxOutputTokens: number;
  /** Chave estável de cache do prefixo (mesmo usuário/conversa). */
  cacheKey?: string;
  timeoutMs: number;
};

/** `cacheWriteTokens`: tokens gravados no cache nesta chamada (cobrados acima do preço normal de entrada), quando informado. */
export type VeraModelUsage = { inputTokens: number; cachedInputTokens: number; cacheWriteTokens?: number; outputTokens: number; reasoningTokens?: number };

export type VeraModelResponse =
  | { ok: true; text?: string; toolCalls: VeraModelToolCall[]; usage: VeraModelUsage; model: string; provider: string; latencyMs: number; providerItems?: unknown[]; layout?: "cache" | "legado" }
  | { ok: false; category: "not_configured" | "timeout" | "rate_limited" | "provider_unavailable" | "invalid_request" | "authentication_failed" | "internal_error"; message: string; latencyMs: number; provider: string; model: string };

export interface VeraModelPort {
  readonly provider: string;
  readonly model: string;
  isConfigured(): boolean;
  respond(request: VeraModelRequest): Promise<VeraModelResponse>;
}

/** Preço por 1M de tokens (USD): [entrada, entrada em cache, saída]. Sem preço = custo não calculado (NULL). */
export type VeraPriceTable = Readonly<Record<string, readonly [number, number, number]>>;

// --------------------------------------------------------------------------------------------- interpretação de mídia

export type VeraTranscription = { text: string; durationSeconds?: number; model: string; provider: string; latencyMs: number; equivalentUsd?: number };

export interface VeraMediaToolsPort {
  /** Transcreve áudio (mensagem de voz ou trilha de vídeo). */
  transcribe?(input: { data: Buffer; mimeType: string; fileName: string }): Promise<VeraTranscription>;
  /** Quadros representativos + trilha de áudio + metadados de um vídeo. */
  inspectVideo?(input: { data: Buffer; mimeType: string }): Promise<{ frames: Buffer[]; audio?: Buffer; durationSeconds?: number; width?: number; height?: number }>;
  /** Texto de documento (PDF, DOCX, TXT). */
  extractDocument?(input: { data: Buffer; mimeType: string; fileName: string }): Promise<{ text: string; pages?: number }>;
}

// ------------------------------------------------------------------------------------------------ WhatsApp

export type VeraMediaType = "image" | "video" | "audio" | "document";

export interface VeraMessagingPort {
  sendText(input: { connectionId: string; to: string; body: string }): Promise<{ externalMessageId?: string }>;
  downloadMedia(input: { connectionId: string; type: VeraMediaType; ref: { url?: string; directPath?: string; mediaKey?: string; mimeType?: string; fileSha256?: string; fileEncSha256?: string; fileSizeBytes?: number } }): Promise<{ body: Buffer; mimeType?: string } | undefined>;
}

// ------------------------------------------------------------------------------------------------ identidade

export type VeraWorkspaceAccess = {
  tenantId: string; workspaceId: string; workspaceName: string; role: string;
  permissions: readonly Permission[]; timezone?: string;
};

export interface VeraIdentityPort {
  getUser(userId: string): Promise<{ id: string; name: string; active: boolean } | undefined>;
  /** Empresas (workspaces ativos) que o usuário acessa AGORA, com as permissões efetivas — calculado a cada turno. */
  listAccess(userId: string): Promise<VeraWorkspaceAccess[]>;
}
