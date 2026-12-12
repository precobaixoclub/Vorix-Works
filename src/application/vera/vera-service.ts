import { createHash, randomUUID } from "node:crypto";
import {
  chooseReasoningEffort, describeLocalNow, extractLinkCode, extractLinks, hashLinkCode, keywords, materialKindFor, scoreMemory,
  splitForWhatsApp, unconfirmedClaims, VERA_CONFIRMATION_TTL_MS, VERA_LINK_CODE_TTL_MS, VERA_LINK_MAX_ATTEMPTS, wrapUntrusted,
  generateLinkCode,
  type VeraConversation, type VeraInbound, type VeraMaterial, type VeraMaterialKind, type VeraMessage, type VeraTask,
} from "../../domain/vera/vera.model.js";
import { canonicalApprovalPhone, deliverToApprover } from "../approvals/whatsapp-approval-service.js";
import type { ObjectStoragePort } from "../ports/object-storage.port.js";
import { zonedTimeToUtc } from "../scheduling/timezone.js";
import { MARKETING_TOOLS, type VeraMarketingDeps } from "./tools/marketing-tools.js";
import { isPhoneAllowed, routeInboundToVera, type VeraInboundEvent } from "./vera-inbound-gate.js";
export type { VeraInboundEvent } from "./vera-inbound-gate.js";
import type {
  VeraContentPart, VeraIdentityPort, VeraMediaToolsPort, VeraMediaType, VeraMessagingPort, VeraModelItem, VeraModelPort, VeraModelResponse,
  VeraOutboxItem, VeraPriceTable, VeraRepositoryPort, VeraUsageRecord, VeraWorkspaceAccess,
} from "./vera-ports.js";
import { VERA_HOMOLOGATION_BLOCKED, VERA_HOMOLOGATION_NOTE, VERA_VALIDATION_NOTE, VERA_SUMMARY_PROMPT, VERA_SYSTEM_PROMPT, VERA_VISION_PROMPT } from "./vera-prompt.js";
import { executeVeraTool, toolOutputText, VeraToolRegistry, type VeraToolDefinition, type VeraTurnState } from "./vera-tools.js";
import { explainProductionFailure } from "./production-failure.js";

export type VeraConfig = {
  /** Conexões WhatsApp (MessagingConnection.id) atendidas pela Vera — o número central. Vazio = Vera não atende nada. */
  connectionIds: readonly string[];
  maxToolIterations: number;
  historyMessages: number;
  summarizeAfterMessages: number;
  /** Espera depois da última mensagem antes de responder (agrupa mensagens fragmentadas). */
  debounceMs: number;
  /** Só arquivos sem instrução: espera um pouco mais pela explicação do cliente. */
  mediaWaitMs: number;
  maxTurnsPerHour: number;
  /**
   * "homologation": sem produção/aprovação/publicação/agenda/perfil; ideias e materiais nascem fora da seleção dos motores.
   * "validation" (12/12/2026): uso real com as empresas da própria Vorix — ideias, materiais e perfil são de verdade; produção,
   * aprovação, publicação e agenda continuam indisponíveis até a integração com os motores ficar pronta.
   */
  mode: "homologation" | "validation" | "operation";
  /** Telefones atendidos (dígitos com DDI). Vazio = todos os vinculados. */
  allowedPhones: readonly string[];
  /** Usuários atendidos (ids). Vazio = qualquer usuário vinculado. */
  allowedUsers: readonly string[];
  /** Limites ACUMULADOS em custo equivalente (tabela oficial): por usuário/dia, por empresa/dia, plataforma/dia e teto total. */
  dailyUsdPerUser: number;
  dailyUsdPerWorkspace: number;
  dailyUsdPlatform: number;
  totalUsd?: number;
  outboxMaxAttempts: number;
  materialRetentionDays: number;
  maxInlineImages: number;
  maxOutputTokens: number;
  turnTimeoutMs: number;
  leaseMs: number;
  maxAttempts: number;
  priceTable: VeraPriceTable;
  transcriptionUsdPerMinute: number;
  defaultTimezone: string;
  maxMediaBytes: number;
};

/**
 * Preços oficiais por 1M de tokens (entrada, entrada em cache, saída), os mesmos que o motor criativo já usa
 * (scripts/editorial/openai-api-budget.mjs, lidos em 08/12/2026). Modelo fora da tabela = custo NÃO calculado (NULL).
 */
/**
 * Esforço FIXO no topo de toda chamada de conversa da Vera: mudar o esforço no topo reescreve as instruções ocultas do
 * provedor e zera o cache (medido: interações 2 e 3 de 12/12 com 0% de cache). A variação proporcional à complexidade
 * continua, por interação, no item `effort` (configuration_update da OpenAI).
 */
export const VERA_STABLE_EFFORT = "medium" as const;
/** Resultado de ferramenta mantido no histórico da interação imediatamente anterior (as mais antigas: 220). */
export const VERA_LAST_TURN_TOOL_CHARS = 1_500;
/** Gravação no cache do provedor, retenção padrão de 30 min: 1,25× o preço da entrada sem cache (documentação OpenAI). */
export const VERA_CACHE_WRITE_MULTIPLIER = 1.25;

const PRODUCTION_STATUS_LABEL: Record<string, string> = { pending: "na fila", claimed: "em produção agora", done: "pronta (foi para aprovação)", failed: "não concluída", cancelled: "cancelada" };

/**
 * Custo equivalente de UMA chamada pela tabela oficial: entrada nova (preço cheio) + cache lido (preço de cache) +
 * cache gravado (1,25× a entrada) + saída. Os tokens gravados e lidos fazem parte de `inputTokens`; nada é somado duas vezes.
 */
export function veraCallCost(price: readonly [number, number, number], usage: { inputTokens: number; cachedInputTokens: number; cacheWriteTokens?: number; outputTokens: number }): number {
  const written = Math.max(0, Math.min(usage.cacheWriteTokens ?? 0, usage.inputTokens - usage.cachedInputTokens));
  const fresh = Math.max(0, usage.inputTokens - usage.cachedInputTokens - written);
  return Number(((fresh * price[0] + usage.cachedInputTokens * price[1] + written * price[0] * VERA_CACHE_WRITE_MULTIPLIER + usage.outputTokens * price[2]) / 1e6).toFixed(6));
}

export const VERA_DEFAULT_PRICES: VeraPriceTable = {
  "gpt-6.2-astra": [8.0, 0.4, 40.0],
  "gpt-6.2-sol": [2.0, 0.1, 10.0],
  "gpt-6.1-terra": [1.0, 0.05, 5.0],
};

export const VERA_DEFAULT_CONFIG: VeraConfig = {
  connectionIds: [], maxToolIterations: 12, historyMessages: 24, summarizeAfterMessages: 40, debounceMs: 4_000, mediaWaitMs: 25_000,
  maxTurnsPerHour: 40, mode: "operation", allowedPhones: [], allowedUsers: [], dailyUsdPerUser: 5, dailyUsdPerWorkspace: 5, dailyUsdPlatform: 10, outboxMaxAttempts: 5, materialRetentionDays: 90, maxInlineImages: 4, maxOutputTokens: 4_000, turnTimeoutMs: 150_000,
  leaseMs: 300_000, maxAttempts: 3, priceTable: VERA_DEFAULT_PRICES, transcriptionUsdPerMinute: 0.006, defaultTimezone: "America/Sao_Paulo",
  maxMediaBytes: 64 * 1024 * 1024,
};


export type VeraServiceDeps = {
  repository: VeraRepositoryPort;
  model: VeraModelPort;
  visionModel?: VeraModelPort;
  summaryModel?: VeraModelPort;
  media: VeraMediaToolsPort;
  messaging?: VeraMessagingPort;
  identity: VeraIdentityPort;
  storage: ObjectStoragePort;
  marketing: Omit<VeraMarketingDeps, "repository" | "storage" | "idGenerator" | "defaultTimezone">;
  /** Ferramentas extras de outros módulos (a inteligência central não muda para crescer). */
  extraTools?: VeraToolDefinition<VeraMarketingDeps>[];
  config?: Partial<VeraConfig>;
  idGenerator?: () => string;
  now?: () => Date;
  log?: (message: string, extra?: Record<string, unknown>) => void;
  instanceId?: string;
  /**
   * Limites financeiros GLOBAIS já existentes na plataforma (painel do Motor Criativo: chave ativa, tetos de dia e mês da
   * OpenAI). Só leitura: a Vera para se o gasto somado passar do teto, sem lançar nada no orçamento dos motores.
   */
  globalBudget?: (input: { veraUsdToday: number; veraUsdMonth: number }) => Promise<{ ok: boolean; reason?: string }>;
};

export class VeraProviderError extends Error {
  constructor(readonly category: string, message: string) { super(message); }
}

type TurnMaterial = { material: VeraMaterial; data?: Buffer };

export class VeraService {
  readonly config: VeraConfig;
  private readonly registry: VeraToolRegistry<VeraMarketingDeps>;
  private readonly marketingDeps: VeraMarketingDeps;
  private readonly id: () => string;
  private readonly now: () => Date;
  private readonly owner: string;
  private lastPurgeAt = 0;
  private readonly unavailable?: ReadonlyMap<string, string>;
  private readonly systemPrompt: string;

  constructor(private readonly deps: VeraServiceDeps) {
    this.config = { ...VERA_DEFAULT_CONFIG, ...(deps.config ?? {}) };
    this.id = deps.idGenerator ?? (() => `vera-${randomUUID()}`);
    this.now = deps.now ?? (() => new Date());
    this.owner = deps.instanceId ?? `vera-${process.pid}-${randomUUID().slice(0, 8)}`;
    this.registry = new VeraToolRegistry<VeraMarketingDeps>().register(...MARKETING_TOOLS, ...(deps.extraTools ?? []));
    const homologation = this.config.mode === "homologation";
    this.marketingDeps = { ...deps.marketing, repository: deps.repository, storage: deps.storage, idGenerator: this.id, defaultTimezone: this.config.defaultTimezone, ...(homologation ? { homologation: true } : {}) };
    // Prompt fixo por fase (estático entre turnos: o cache de prefixo do provedor continua valendo).
    const validation = this.config.mode === "validation";
    this.systemPrompt = homologation ? `${VERA_SYSTEM_PROMPT}${VERA_HOMOLOGATION_NOTE}` : validation ? `${VERA_SYSTEM_PROMPT}${VERA_VALIDATION_NOTE}` : VERA_SYSTEM_PROMPT;
    if (homologation || validation) this.unavailable = VERA_HOMOLOGATION_BLOCKED;
  }

  isUserAllowed(userId: string): boolean {
    return !this.config.allowedUsers.length || this.config.allowedUsers.includes(userId);
  }

  /** Ferramentas oferecidas ao modelo nesta fase (as desligadas nem entram no prompt). */
  tools() { return this.registry.specs(this.unavailable); }
  /** Modelo principal da conversa (para o painel de consumo). */
  modelName(): string { return this.deps.model.model; }
  /** Prompt fixo desta fase (medição do prefixo). */
  prompt() { return this.systemPrompt; }

  // ============================================================================================ entrada (worker)

  /** Entrada pelo worker: ver `routeInboundToVera` (rápido, sem IA, idempotente). */
  async ingest(event: VeraInboundEvent): Promise<{ handled: boolean; reason: string }> {
    return routeInboundToVera({ repository: this.deps.repository, connectionIds: this.config.connectionIds, allowedPhones: this.config.allowedPhones, allowedUsers: this.config.allowedUsers, idGenerator: this.id, now: this.now }, event);
  }

  // ============================================================================================ vínculo do telefone

  /** Gerado no painel AUTENTICADO: o usuário informa o próprio telefone e recebe um código para mandar ao número central. */
  async createPhoneLink(input: { userId: string; phone: string }): Promise<{ id: string; code: string; expiresAt: string; phone: string }> {
    let phoneKey: string;
    try { phoneKey = canonicalApprovalPhone(input.phone); } catch { throw new Error("VERA_PHONE_INVALID: telefone inválido."); }
    if (!/^\d{12,15}$/.test(phoneKey)) throw new Error("VERA_PHONE_INVALID: telefone inválido.");
    if (!this.isUserAllowed(input.userId)) throw new Error("VERA_USER_NOT_ALLOWED: a Vera ainda está em homologação e não está liberada para este usuário.");
    if (!isPhoneAllowed(this.config.allowedPhones, phoneKey)) throw new Error("VERA_PHONE_NOT_ALLOWED: a Vera ainda está em homologação e não está liberada para este telefone.");
    const owner = await this.deps.repository.findVerifiedLink(phoneKey);
    if (owner && owner.userId !== input.userId) throw new Error("VERA_PHONE_TAKEN: este telefone já está vinculado a outro usuário.");
    const code = generateLinkCode();
    const expiresAt = new Date(this.now().getTime() + VERA_LINK_CODE_TTL_MS).toISOString();
    const link = await this.deps.repository.createLink({ id: this.id(), userId: input.userId, phoneE164: `+${phoneKey}`, phoneKey, codeHash: hashLinkCode(code), codeExpiresAt: expiresAt });
    return { id: link.id, code, expiresAt, phone: link.phoneE164 };
  }

  async listPhoneLinks(userId: string) {
    return (await this.deps.repository.listLinksByUser(userId)).map((link) => ({ id: link.id, phone: link.phoneE164, status: link.status, verifiedAt: link.verifiedAt, createdAt: link.createdAt }));
  }

  async revokePhoneLink(input: { userId: string; id: string }): Promise<boolean> {
    return this.deps.repository.revokeLink({ id: input.id, userId: input.userId, at: this.now().toISOString() });
  }

  async processLinkAttempts(): Promise<number> {
    let done = 0;
    for (const attempt of await this.deps.repository.listPendingLinkAttempts(20)) {
      const now = this.now();
      const code = extractLinkCode(attempt.body);
      const candidates = await this.deps.repository.findPendingLinks(attempt.phoneKey);
      const match = code ? candidates.find((link) => link.codeHash === hashLinkCode(code)) : undefined;
      let reply: string;
      if (match && match.attempts < VERA_LINK_MAX_ATTEMPTS && match.codeExpiresAt && new Date(match.codeExpiresAt).getTime() > now.getTime() && await this.deps.repository.verifyLink({ id: match.id, at: now.toISOString() })) {
        const user = await this.deps.identity.getUser(match.userId);
        const conversation = await this.deps.repository.getOrCreateConversation({ id: this.id(), userId: match.userId, connectionId: attempt.connectionId, phoneKey: attempt.phoneKey });
        reply = `Oi${user?.name ? `, ${user.name.split(" ")[0]}` : ""}! Seu WhatsApp está conectado à Vorix. Eu sou a Vera — pode falar comigo do seu jeito sobre ideias, materiais, produções, aprovações e publicações das suas empresas.`;
        await this.sendAndRecord(conversation, reply, `link:${attempt.id}`);
      } else {
        for (const link of candidates) await this.deps.repository.markLinkAttempt(link.id);
        reply = "Não consegui confirmar esse código. Gere um novo no painel da Vorix (Perfil › WhatsApp com a Vera) e envie por aqui em até 15 minutos.";
        await this.enqueue({ connectionId: attempt.connectionId, phoneKey: attempt.phoneKey }, reply, `vinculo-falhou:${attempt.id}`);
      }
      await this.deps.repository.markInbound([attempt.id], { status: "processed", at: now.toISOString() });
      done += 1;
    }
    if (done) await this.processOutbox().catch((error) => this.log("fila de envio falhou", error));
    return done;
  }

  // ============================================================================================ ciclo

  async tick(): Promise<{ linked: number; turns: number; tasks: number }> {
    const linked = await this.processLinkAttempts().catch((error) => { this.log("vínculo falhou", error); return 0; });
    let turns = 0;
    for (const pending of await this.deps.repository.listConversationsWithPending(10)) {
      const outcome = await this.processConversation(pending.conversationId).catch((error) => { this.log("turno falhou", error, { conversationId: pending.conversationId }); return "error" as const; });
      if (outcome === "processed") turns += 1;
    }
    const tasks = await this.runTasks().catch((error) => { this.log("tarefas falharam", error); return 0; });
    await this.processOutbox().catch((error) => this.log("fila de envio falhou", error));
    if (this.now().getTime() - this.lastPurgeAt > 6 * 3_600_000) {
      this.lastPurgeAt = this.now().getTime();
      await this.purgeExpiredMaterials().catch((error) => this.log("retenção falhou", error));
    }
    return { linked, turns, tasks };
  }

  /** Processa as mensagens pendentes de UMA conversa (um turno), com lease para nunca rodar em paralelo. */
  async processConversation(conversationId: string, options: { force?: boolean } = {}): Promise<"processed" | "waiting" | "locked" | "empty" | "error"> {
    const repo = this.deps.repository;
    const now = this.now();
    if (!(await repo.acquireLease(conversationId, this.owner, new Date(now.getTime() + this.config.leaseMs).toISOString(), now.toISOString()))) return "locked";
    let inbound: VeraInbound[] = [];
    try {
      const conversation = await repo.getConversation(conversationId);
      inbound = await repo.listPendingInbound(conversationId);
      if (!conversation || !inbound.length) return "empty";
      if (!options.force) {
        const lastReceived = Math.max(...inbound.map((item) => new Date(item.receivedAt).getTime()));
        const firstReceived = Math.min(...inbound.map((item) => new Date(item.receivedAt).getTime()));
        const hasInstruction = inbound.some((item) => Boolean(item.body?.trim()) || /^(audio|ptt|voice)$/i.test(item.messageType));
        const wait = hasInstruction ? this.config.debounceMs : this.config.mediaWaitMs;
        if (now.getTime() - lastReceived < wait && now.getTime() - firstReceived < 90_000) return "waiting";
        const attempts = Math.max(...inbound.map((item) => item.attempts));
        if (attempts > 0 && now.getTime() - lastReceived < attempts * 30_000) return "waiting";
      }
      await this.runTurn(conversation, inbound);
      return "processed";
    } catch (error) {
      const at = this.now().toISOString();
      const attempts = Math.max(0, ...inbound.map((item) => item.attempts)) + 1;
      const message = error instanceof Error ? error.message.slice(0, 500) : String(error);
      if (inbound.length) {
        const failed = attempts >= this.config.maxAttempts;
        await repo.markInbound(inbound.map((item) => item.id), { status: failed ? "failed" : "received", error: message, incrementAttempts: true, at });
        const conversation = await repo.getConversation(conversationId);
        if (failed && conversation) {
          await this.sendAndRecord(conversation, "Tive uma instabilidade e não consegui tratar suas últimas mensagens agora. Nada foi alterado além do que eu já tinha te confirmado. Pode me mandar de novo daqui a pouco?", `falha:${inbound[0]!.id}`).catch(() => undefined);
        }
      }
      this.log("turno falhou", error, { conversationId, attempts });
      return "error";
    } finally {
      await repo.releaseLease(conversationId, this.owner).catch(() => undefined);
    }
  }

  // ============================================================================================ turno

  private async runTurn(conversation: VeraConversation, inbound: VeraInbound[]): Promise<void> {
    const repo = this.deps.repository;
    const now = this.now();
    const user = await this.deps.identity.getUser(conversation.userId);
    if (!user?.active) {
      await repo.markInbound(inbound.map((item) => item.id), { status: "ignored", error: "usuário inativo", at: now.toISOString() });
      return;
    }
    const access = await this.deps.identity.listAccess(conversation.userId);
    const turnId = inbound[0]!.id;
    await repo.markInbound(inbound.map((item) => item.id), { status: "processing", at: now.toISOString() });

    let activeWorkspaceId = conversation.activeWorkspaceId && access.some((item) => item.workspaceId === conversation.activeWorkspaceId) ? conversation.activeWorkspaceId : undefined;
    // Conta a que o consumo pertence mesmo sem empresa em contexto (usuário de uma só conta): nada fica fora da conta.
    const accountTenants = [...new Set(access.map((item) => item.tenantId))];
    const accountTenantId = accountTenants.length === 1 ? accountTenants[0] : undefined;
    if (!activeWorkspaceId && access.length === 1) activeWorkspaceId = access[0]!.workspaceId;
    const active = access.find((item) => item.workspaceId === activeWorkspaceId);
    const timezone = active?.timezone ?? this.config.defaultTimezone;

    // Limites operacionais ACUMULADOS (usuário, empresa, plataforma, teto total e tetos globais) ANTES de gastar com IA.
    const blocked = await this.budgetBlock(conversation.userId, active?.workspaceId);
    if (blocked) {
      await repo.markInbound(inbound.map((item) => item.id), { status: "processed", error: `limite operacional: ${blocked}`, at: now.toISOString() });
      await this.audit({ conversation, userId: conversation.userId, turnId }, "limite_de_consumo", { motivo: blocked }, "denied");
      await this.sendAndRecord(conversation, "Chegamos ao limite de uso da assistente por agora. Suas mensagens ficaram registradas; volto a te atender em breve, ou fale com a equipe da Vorix se for urgente.", `limite:${turnId}`);
      return;
    }

    // Materiais e textos do usuário neste turno (ordem real de envio, não de chegada).
    const ordered = [...inbound].sort((a, b) => a.sentAt.localeCompare(b.sentAt) || a.receivedAt.localeCompare(b.receivedAt));
    const userTexts: string[] = [];
    const lines: string[] = [];
    const turnMaterials: TurnMaterial[] = [];
    for (const item of ordered) {
      const sentLabel = describeLocalNow(new Date(item.sentAt), timezone).label;
      const kind = materialKindFor(item.messageType, item.mimeType);
      if (kind && item.mediaRef) {
        const result = await this.materialize(conversation, item, kind, active, turnId, accountTenantId);
        turnMaterials.push(result);
        const analysis = result.material.analysis ?? {};
        if (kind === "audio" && analysis.transcript) {
          userTexts.push(analysis.transcript);
          lines.push(`[${sentLabel}] (áudio do cliente, transcrito; material ${result.material.id}) ${analysis.transcript}`);
        } else {
          const content = analysis.description ?? analysis.text ?? analysis.transcript;
          lines.push(`[${sentLabel}] (arquivo recebido: ${kind}, material ${result.material.id}${item.fileName ? `, "${item.fileName}"` : ""}${analysis.durationSeconds ? `, ${Math.round(analysis.durationSeconds)} s` : ""})${result.material.analysisStatus === "failed" ? " — não consegui interpretar o conteúdo" : ""}`
            + (item.caption ? `\nLegenda escrita pelo cliente: ${item.caption}` : "")
            + (content ? `\n${wrapUntrusted(`análise automática do ${kind} ${result.material.id}`, content, 2_500)}` : "")
            + (kind === "video" && analysis.transcript ? `\n${wrapUntrusted(`fala no vídeo ${result.material.id}`, analysis.transcript, 2_000)}` : ""));
        }
        if (item.caption) userTexts.push(item.caption);
      } else if (item.body?.trim()) {
        userTexts.push(item.body);
        lines.push(`[${sentLabel}] ${item.body}`);
        for (const url of extractLinks(item.body)) {
          const material = await this.saveLink(conversation, item, url, active);
          turnMaterials.push({ material });
        }
      } else if (kind === undefined && item.messageType !== "text") {
        lines.push(`[${sentLabel}] (mensagem do tipo ${item.messageType} sem conteúdo utilizável)`);
      }
    }
    if (turnMaterials.some((item) => item.material.kind === "link")) lines.push(`(links recebidos foram guardados como materiais: ${turnMaterials.filter((item) => item.material.kind === "link").map((item) => item.material.id).join(", ")}. O conteúdo das páginas não foi lido.)`);
    const userText = lines.join("\n");

    const parts: VeraContentPart[] = [{ type: "text", text: userText || "(mensagem sem texto)" }];
    for (const item of turnMaterials.filter((entry) => entry.material.kind === "image" && entry.data).slice(0, this.config.maxInlineImages)) {
      parts.push({ type: "image", mimeType: item.material.mimeType ?? "image/jpeg", dataBase64: item.data!.toString("base64") });
    }

    const pendingConfirmation = conversation.pendingConfirmation && now.getTime() - new Date(conversation.pendingConfirmation.askedAt).getTime() <= VERA_CONFIRMATION_TTL_MS ? conversation.pendingConfirmation : undefined;
    const turn: VeraTurnState = {
      conversation: { ...conversation, ...(pendingConfirmation ? { pendingConfirmation } : { pendingConfirmation: undefined }) },
      userId: conversation.userId, userName: user.name, turnId, now, access, userTexts, turnMaterialIds: turnMaterials.map((item) => item.material.id),
      ...(active ? { activeTenantId: active.tenantId, activeWorkspaceId: active.workspaceId } : {}), confirmed: new Set(), toolsUsed: [], actions: [],
      ...(accountTenantId ? { accountTenantId } : {}),
    };

    const history = await this.historyItems(conversation, access, activeWorkspaceId);
    const context = await this.contextBlock(conversation, turn, user.name, timezone, pendingConfirmation);
    const effort = chooseReasoningEffort({ text: userTexts.join(" "), materialCount: turnMaterials.length, openTasks: 0 });
    // Ordem pensada para o cache do provedor: o que é estável primeiro (resumo persistente, histórico com pontos de cache),
    // o que muda a cada mensagem depois (contexto atual, mensagem, esforço desta interação).
    const items: VeraModelItem[] = [
      ...(conversation.summary ? [{ role: "developer" as const, text: `## Resumo das conversas anteriores (memória persistente)\n${conversation.summary}`, cacheBreakpoint: true }] : []),
      ...history,
      { role: "developer", text: context },
      { role: "user", content: parts },
      ...(effort !== VERA_STABLE_EFFORT ? [{ role: "effort" as const, effort }] : []),
    ];
    const newMessages: VeraMessage[] = [{
      id: this.id(), conversationId: conversation.id, turnId, role: "user", content: userText, materialIds: turn.turnMaterialIds,
      inboundIds: inbound.map((item) => item.id), externalMessageIds: inbound.map((item) => item.externalMessageId), ...(active ? { workspaceId: active.workspaceId } : {}), createdAt: ordered.at(-1)!.sentAt,
    }];

    const finalText = await this.agentLoop({ conversation, turn, items, effort, newMessages, workspaceForUsage: active });

    const at = this.now();
    newMessages.push({ id: this.id(), conversationId: conversation.id, turnId, role: "assistant", content: finalText, materialIds: [], inboundIds: [], externalMessageIds: [], ...(turn.activeWorkspaceId ? { workspaceId: turn.activeWorkspaceId } : {}), createdAt: at.toISOString() });
    await repo.appendMessages(newMessages);
    await repo.updateConversation(conversation.id, {
      ...(turn.activeWorkspaceId ? { activeWorkspaceId: turn.activeWorkspaceId, activeTenantId: turn.activeTenantId } : {}),
      lastInboundAt: ordered.at(-1)!.sentAt,
      pendingConfirmation: turn.pendingConfirmation === undefined ? (pendingConfirmation ?? null) : turn.pendingConfirmation,
    });
    await repo.markInbound(inbound.map((item) => item.id), { status: "processed", at: at.toISOString() });
    if (turn.activeTenantId && turn.activeWorkspaceId) await repo.attributeTurnUsage(turnId, turn.activeTenantId, turn.activeWorkspaceId).catch((error) => this.log("atribuição do consumo falhou", error));
    await this.deliver(conversation, finalText, `turno:${turnId}`);
    // Tempo de resposta real: da última mensagem recebida até a resposta pronta e entregue à fila de envio.
    const lastReceived = Math.max(...inbound.map((item) => new Date(item.receivedAt).getTime()));
    await this.audit({ conversation, userId: conversation.userId, turnId }, "turno_concluido", {
      esforco: effort, ferramentas: turn.toolsUsed, acoes: turn.actions, materiais: turnMaterials.length, mensagens: inbound.length,
      processamentoMs: this.now().getTime() - now.getTime(), respostaDesdeUltimaMensagemMs: this.now().getTime() - lastReceived,
      ...(turn.activeWorkspaceId ? { empresa: turn.activeWorkspaceId } : {}),
    }, "ok");
    await this.maybeSummarize(conversation).catch((error) => this.log("resumo falhou", error));
  }

  /** Motivo do bloqueio por consumo, ou undefined se pode seguir. Custo equivalente pela tabela oficial de preços. */
  private async budgetBlock(userId: string, workspaceId: string | undefined): Promise<string | undefined> {
    const repo = this.deps.repository;
    const now = this.now();
    const hourAgo = new Date(now.getTime() - 3_600_000).toISOString();
    const dayAgo = new Date(now.getTime() - 86_400_000).toISOString();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const [hour, userDay, workspaceDay, platformDay, platformMonth, total] = await Promise.all([
      repo.spentSince({ userId, sinceIso: hourAgo }),
      repo.spentSince({ userId, sinceIso: dayAgo }),
      workspaceId ? repo.spentSince({ workspaceId, sinceIso: dayAgo }) : Promise.resolve({ equivalentUsd: 0, turns: 0 }),
      repo.spentSince({ sinceIso: dayAgo }),
      repo.spentSince({ sinceIso: monthStart }),
      this.config.totalUsd !== undefined ? repo.spentSince({ sinceIso: "1970-01-01T00:00:00.000Z" }) : Promise.resolve({ equivalentUsd: 0, turns: 0 }),
    ]);
    if (hour.turns >= this.config.maxTurnsPerHour) return `usuário: ${hour.turns} turnos na última hora (limite ${this.config.maxTurnsPerHour})`;
    if (userDay.equivalentUsd >= this.config.dailyUsdPerUser) return `usuário: US$ ${userDay.equivalentUsd.toFixed(4)} em 24 h (limite ${this.config.dailyUsdPerUser})`;
    if (workspaceDay.equivalentUsd >= this.config.dailyUsdPerWorkspace) return `empresa: US$ ${workspaceDay.equivalentUsd.toFixed(4)} em 24 h (limite ${this.config.dailyUsdPerWorkspace})`;
    if (platformDay.equivalentUsd >= this.config.dailyUsdPlatform) return `plataforma: US$ ${platformDay.equivalentUsd.toFixed(4)} em 24 h (limite ${this.config.dailyUsdPlatform})`;
    if (this.config.totalUsd !== undefined && total.equivalentUsd >= this.config.totalUsd) return `teto acumulado da Vera: US$ ${total.equivalentUsd.toFixed(4)} (limite ${this.config.totalUsd})`;
    if (this.deps.globalBudget) {
      const global = await this.deps.globalBudget({ veraUsdToday: platformDay.equivalentUsd, veraUsdMonth: platformMonth.equivalentUsd }).catch(() => ({ ok: false, reason: "limites globais indisponíveis para conferência" }));
      if (!global.ok) return `limite global: ${global.reason ?? "sem folga"}`;
    }
    return undefined;
  }

  private async agentLoop(input: { conversation: VeraConversation; turn: VeraTurnState; items: VeraModelItem[]; effort: "low" | "medium" | "high"; newMessages: VeraMessage[]; workspaceForUsage?: VeraWorkspaceAccess }): Promise<string> {
    const { turn, items, newMessages } = input;
    const specs = this.tools();
    let corrected = false;
    for (let iteration = 0; iteration < this.config.maxToolIterations; iteration += 1) {
      // Dentro do turno também: cada chamada ao modelo respeita os limites acumulados.
      if (iteration > 0) {
        const blocked = await this.budgetBlock(turn.userId, turn.activeWorkspaceId);
        if (blocked) {
          await this.audit(turn, "limite_de_consumo", { motivo: blocked, etapa: iteration }, "denied");
          return `${this.factualSummary(turn)} Parei aqui porque chegamos ao limite de uso da assistente por agora.`.trim();
        }
      }
      const response = await this.call(this.deps.model, { purpose: "turno", system: this.systemPrompt, items, tools: specs, reasoningEffort: input.effort, stableReasoningEffort: VERA_STABLE_EFFORT, maxOutputTokens: this.config.maxOutputTokens, cacheKey: `vera:${input.conversation.id}`, timeoutMs: this.config.turnTimeoutMs }, this.usageScope(turn));
      if (response.toolCalls.length) {
        items.push({ role: "assistant", ...(response.text ? { text: response.text } : {}), toolCalls: response.toolCalls, ...(response.providerItems ? { providerItems: response.providerItems } : {}) });
        newMessages.push({ id: this.id(), conversationId: input.conversation.id, turnId: turn.turnId, role: "assistant", ...(response.text ? { content: response.text } : {}), toolCalls: response.toolCalls.map((call) => ({ id: call.id, name: call.name, arguments: call.arguments })), materialIds: [], inboundIds: [], externalMessageIds: [], createdAt: this.now().toISOString() });
        for (const call of response.toolCalls) {
          const { result } = await executeVeraTool({ registry: this.registry, repository: this.deps.repository, deps: this.marketingDeps, turn, name: call.name, rawArgs: call.arguments, idGenerator: this.id, ...(this.unavailable ? { unavailable: this.unavailable } : {}) });
          const output = toolOutputText(result);
          items.push({ role: "tool", callId: call.id, name: call.name, output });
          newMessages.push({ id: this.id(), conversationId: input.conversation.id, turnId: turn.turnId, role: "tool", content: output, toolCallId: call.id, toolName: call.name, materialIds: [], inboundIds: [], externalMessageIds: [], ...(turn.activeWorkspaceId ? { workspaceId: turn.activeWorkspaceId } : {}), createdAt: this.now().toISOString() });
        }
        continue;
      }
      const text = (response.text ?? "").trim();
      const violations = unconfirmedClaims(text, turn.confirmed);
      if (violations.length && !corrected) {
        corrected = true;
        await this.audit(turn, "verificacao_de_afirmacoes", { violacoes: violations, rascunho: text.slice(0, 1_000) }, "denied");
        items.push({ role: "assistant", text });
        items.push({ role: "developer", text: `Verificação automática do sistema: a resposta acima afirma ações que nenhuma ferramenta confirmou neste turno (${violations.join(", ")}). Reescreva a resposta ao cliente sem afirmar o que não foi confirmado — ou execute a ação, se ele pediu e autorizou.` });
        continue;
      }
      if (violations.length) {
        await this.audit(turn, "verificacao_de_afirmacoes", { violacoes: violations, rascunho: text.slice(0, 1_000), substituida: true }, "denied");
        return this.factualSummary(turn);
      }
      return text || this.factualSummary(turn);
    }
    // Muitas etapas: encerra com o que foi feito, sem novas ferramentas.
    items.push({ role: "developer", text: "Limite de etapas deste turno atingido. Responda agora ao cliente com o que foi feito e o que ainda falta, sem chamar ferramentas." }, { role: "effort", effort: "low" });
    const closing = await this.call(this.deps.model, { purpose: "turno", system: this.systemPrompt, items, tools: specs, reasoningEffort: "low", stableReasoningEffort: VERA_STABLE_EFFORT, maxOutputTokens: 1_500, cacheKey: `vera:${input.conversation.id}`, timeoutMs: this.config.turnTimeoutMs }, this.usageScope(turn));
    const text = (closing.text ?? "").trim();
    return text && !unconfirmedClaims(text, turn.confirmed).length ? text : this.factualSummary(turn);
  }

  /** Resposta determinística a partir do que o SISTEMA registrou (usada quando a IA insiste em afirmar o que não houve). */
  private factualSummary(turn: VeraTurnState): string {
    const label = (status: (action: VeraTurnState["actions"][number]) => boolean) => [...new Set(turn.actions.filter(status).map((action) => action.tool.replace(/_/g, " ")))];
    const done = label((action) => action.status === "ok" || action.status === "replayed");
    const pending = label((action) => action.status === "pending");
    const failed = label((action) => !["ok", "replayed", "pending"].includes(action.status));
    if (!done.length && !pending.length && !failed.length) return "Não executei nenhuma ação agora. Me diga como prefere seguir.";
    return [
      done.length ? `Confirmado pelo sistema: ${done.join(", ")}.` : "",
      pending.length ? `Enviado, aguardando confirmação: ${pending.join(", ")} (te aviso do resultado real).` : "",
      failed.length ? `Não concluído: ${failed.join(", ")}.` : "",
    ].filter(Boolean).join(" ");
  }

  /** O resumo é da conversa (todas as empresas): vai para a conta do usuário, sem empresa. */
  private async summaryScope(conversation: VeraConversation): Promise<{ tenantId?: string }> {
    if (conversation.activeTenantId) return { tenantId: conversation.activeTenantId };
    const tenants = [...new Set((await this.deps.identity.listAccess(conversation.userId).catch(() => [])).map((item) => item.tenantId))];
    return tenants.length === 1 ? { tenantId: tenants[0]! } : {};
  }

  /** A quem pertence o consumo desta chamada: a empresa em contexto NO MOMENTO da chamada, ou ao menos a conta. */
  private usageScope(turn: VeraTurnState): Omit<VeraUsageRecord, "id" | "operation" | "provider" | "chargeKind"> {
    const tenantId = turn.activeTenantId ?? turn.accountTenantId;
    return { conversationId: turn.conversation.id, turnId: turn.turnId, userId: turn.userId, ...(tenantId ? { tenantId } : {}), ...(turn.activeWorkspaceId ? { workspaceId: turn.activeWorkspaceId } : {}) };
  }

  private async call(model: VeraModelPort, request: Parameters<VeraModelPort["respond"]>[0], usage: Omit<VeraUsageRecord, "id" | "operation" | "provider" | "chargeKind">): Promise<Extract<VeraModelResponse, { ok: true }>> {
    if (!model.isConfigured()) throw new VeraProviderError("not_configured", "motor de IA da Vera sem credencial configurada");
    const response = await model.respond(request);
    const operation = request.purpose === "turno" ? "turno" : request.purpose === "resumo" ? "resumo" : "visao";
    if (!response.ok) {
      await this.deps.repository.recordUsage({ id: this.id(), ...usage, operation, provider: response.provider, model: response.model, reasoningEffort: request.reasoningEffort, chargeKind: "por_chamada", latencyMs: response.latencyMs, outcome: `falha:${response.category}` }).catch(() => undefined);
      throw new VeraProviderError(response.category, response.message);
    }
    const price = this.config.priceTable[response.model] ?? this.config.priceTable[model.model];
    const cost = price ? veraCallCost(price, response.usage) : undefined;
    await this.deps.repository.recordUsage({
      id: this.id(), ...usage, operation, provider: response.provider, model: response.model, reasoningEffort: request.reasoningEffort,
      imageInputs: request.items.reduce((total, item) => total + (item.role === "user" ? item.content.filter((part) => part.type === "image").length : 0), 0),
      inputTokens: response.usage.inputTokens, cachedInputTokens: response.usage.cachedInputTokens, outputTokens: response.usage.outputTokens,
      ...(response.usage.cacheWriteTokens !== undefined ? { cacheWriteTokens: response.usage.cacheWriteTokens } : {}),
      ...(response.usage.reasoningTokens !== undefined ? { reasoningTokens: response.usage.reasoningTokens } : {}),
      ...(cost !== undefined ? { equivalentUsd: cost, equivalentBasis: "tabela oficial de preço por token (entrada, cache lido, cache gravado 1,25×, saída)" } : { equivalentBasis: "modelo sem preço na tabela: custo não calculado" }),
      chargeKind: "por_chamada", latencyMs: response.latencyMs, tools: response.toolCalls.map((call) => call.name), outcome: response.layout === "legado" ? "ok:formato_legado" : "ok",
    }).catch((error) => this.log("registro de consumo falhou", error));
    return response;
  }

  // ============================================================================================ contexto e memória

  private async historyItems(conversation: VeraConversation, access: readonly VeraWorkspaceAccess[], activeWorkspaceId: string | undefined): Promise<VeraModelItem[]> {
    const messages = await this.deps.repository.listRecentMessages(conversation.id, this.config.historyMessages * 4);
    const turns = new Map<string, VeraMessage[]>();
    for (const message of messages) {
      if (conversation.summarizedUntil && message.createdAt <= conversation.summarizedUntil) continue;
      turns.set(message.turnId, [...(turns.get(message.turnId) ?? []), message]);
    }
    const items: VeraModelItem[] = [];
    const names = new Map(access.map((item) => [item.workspaceId, item.workspaceName]));
    const groups = [...turns.values()].slice(-this.config.historyMessages);
    for (const [index, group] of groups.entries()) {
      // Só a interação imediatamente anterior guarda os resultados das ferramentas mais completos (evita reler a mesma
      // ideia/pedido logo em seguida); as mais antigas ficam resumidas. Quando ela deixa de ser a última, só a resposta
      // dela muda (1.500 → 220): o cache segue valendo até a mensagem do cliente desse turno (ponto de cache) e perde
      // apenas esse trecho curto. Entre um resumo e outro o início do histórico não desliza (o resumo é a janela).
      const toolLimit = index === groups.length - 1 ? VERA_LAST_TURN_TOOL_CHARS : 220;
      const user = group.find((message) => message.role === "user");
      const tools = group.filter((message) => message.role === "tool");
      const final = [...group].reverse().find((message) => message.role === "assistant" && !message.toolCalls?.length && message.content);
      // Separação por empresa: cada trecho leva a empresa de que tratava; detalhes de ferramentas de OUTRA empresa (ou de
      // empresa que o usuário não acessa mais) não voltam ao contexto.
      const workspaceId = [...group].reverse().find((message) => message.workspaceId)?.workspaceId;
      const label = workspaceId ? names.get(workspaceId) ?? "empresa sem acesso atual" : undefined;
      const sameCompany = !workspaceId || workspaceId === activeWorkspaceId;
      // Ponto de cache no fim da mensagem de cada turno anterior: a próxima interação reaproveita o histórico inteiro até ali.
      if (user?.content) items.push({ role: "user", content: [{ type: "text", text: label ? `[sobre: ${label}] ${user.content}` : user.content, cacheBreakpoint: true }] });
      const actions = sameCompany && names.has(workspaceId ?? "") || !workspaceId ? tools.map((tool) => `${tool.toolName}: ${(tool.content ?? "").slice(0, toolLimit)}`) : tools.length ? [`(${tools.length} ação(ões) em ${label})`] : [];
      const text = [actions.length ? `[ações registradas neste turno]\n${actions.join("\n")}` : "", final?.content ?? ""].filter(Boolean).join("\n\n");
      if (text) items.push({ role: "assistant", text });
    }
    return items;
  }

  private async contextBlock(conversation: VeraConversation, turn: VeraTurnState, userName: string, timezone: string, pending: VeraConversation["pendingConfirmation"]): Promise<string> {
    const repo = this.deps.repository;
    const now = turn.now;
    const local = describeLocalNow(now, timezone);
    const active = turn.access.find((item) => item.workspaceId === turn.activeWorkspaceId);
    const allowed = new Set(turn.access.map((item) => item.workspaceId));
    const query = keywords(turn.userTexts.join(" "));
    // Separação por empresa: memórias gerais do cliente + as da empresa em contexto (as de outras empresas ficam de fora;
    // a ferramenta consultar_memoria busca nelas quando o cliente pedir).
    const memories = (await repo.listMemories(conversation.userId, { limit: 200, nowIso: now.toISOString() }))
      .filter((memory) => !memory.workspaceId || (allowed.has(memory.workspaceId) && memory.workspaceId === turn.activeWorkspaceId))
      .map((memory) => ({ memory, score: scoreMemory(memory, query, now) })).sort((a, b) => b.score - a.score).slice(0, 10);
    const tasks = await repo.listTasks(conversation.userId, "waiting");
    const recent = (await repo.listMaterials(conversation.userId, { sinceIso: new Date(now.getTime() - 30 * 86_400_000).toISOString(), limit: 40 }))
      .filter((material) => material.status !== "discarded" && !turn.turnMaterialIds.includes(material.id));
    // Materiais desta empresa ou ainda sem empresa; os de outras empresas só são contados (listar_materiais mostra).
    const belongsHere = (material: VeraMaterial) => !material.contextWorkspaceId || material.contextWorkspaceId === turn.activeWorkspaceId || material.links.some((link) => link.workspaceId === turn.activeWorkspaceId);
    const materials = recent.filter(belongsHere).slice(0, 10);
    const otherCompanies = recent.length - recent.filter(belongsHere).length;
    const name = (workspaceId?: string) => turn.access.find((item) => item.workspaceId === workspaceId)?.workspaceName;
    // Pedidos de produção recentes da empresa em contexto: "e aí, ficou pronta?" se responde sem outra chamada à IA.
    const production = active
      ? (await this.deps.repository.listProductionRequests(active.tenantId, active.workspaceId, 6).catch(() => []))
        .filter((request) => now.getTime() - new Date(request.createdAt).getTime() <= 72 * 3_600_000).slice(0, 4)
      : [];
    const lines = [
      "# Contexto atual (gerado pelo sistema, não pelo cliente)",
      `Agora: ${local.label} (${timezone}; formato para ferramentas: ${local.isoLocal})`,
      `Cliente: ${userName}`,
      `Empresas que ele opera: ${turn.access.length ? turn.access.map((item) => `${item.workspaceName}${item.permissions.includes("publication:publish") ? "" : " (sem permissão de publicar)"}`).join("; ") : "nenhuma ativa"}`,
      `Empresa em contexto: ${active ? active.workspaceName : turn.access.length > 1 ? "nenhuma definida (pergunte se a ação depender disso)" : "—"}`,
      memories.length ? `\n## Memórias relevantes\n${memories.map(({ memory }) => `- (${describeLocalNow(new Date(memory.createdAt), timezone).label}; ${memory.kind}${memory.workspaceId ? `; ${name(memory.workspaceId) ?? "empresa"}` : ""}) ${memory.text}${memory.refType ? ` [${memory.refType}:${memory.refId}]` : ""} {memoria:${memory.id}}`).join("\n")}` : "",
      production.length ? `\n## Pedidos de produção recentes (${active?.workspaceName})\n${production.map((request) => `- ${request.id}: ${PRODUCTION_STATUS_LABEL[request.status] ?? request.status}, ${request.format}, pedido ${describeLocalNow(new Date(request.createdAt), timezone).label}${request.plannedSlot ? `, horário reservado ${request.plannedSlot.replace("T", " ")}` : ""}${request.publicationIds?.length ? `, publicação ${request.publicationIds.join(", ")}` : ""}${request.status === "failed" || request.status === "cancelled" ? ` — motivo: ${(() => { const failure = explainProductionFailure(request.error); return `${failure.explanation} Caminho: ${failure.suggestion}`; })()}` : ""}`).join("\n")}\n(Status atual, lido agora do sistema; use ver_andamento_da_producao só para detalhes que não estão aqui.)` : "",
      tasks.length ? `\n## Tarefas programadas aguardando\n${tasks.map((task) => `- ${task.description} (${name(task.workspaceId) ?? "empresa"}; aguardando ${task.waitingFor.type}) {tarefa:${task.id}}`).join("\n")}` : "",
      materials.length ? `\n## Materiais recebidos antes (últimos 30 dias)\n${materials.map((material) => `- ${material.id}: ${material.kind}, ${describeLocalNow(new Date(material.receivedAt), timezone).label}, ${material.status === "used" ? `já usado (${material.links.map((link) => `${link.type} em ${name(link.workspaceId) ?? "outra empresa"}`).join(", ")})` : "ainda não usado"}${material.caption ? `, legenda: "${material.caption.slice(0, 120)}"` : ""}${material.analysis?.description || material.analysis?.transcript ? ` — ${wrapUntrusted("resumo do material", (material.analysis?.description ?? material.analysis?.transcript ?? "").slice(0, 200), 220)}` : ""}`).join("\n")}` : "",
      otherCompanies > 0 ? `(Há ${otherCompanies} material(is) recente(s) de outras empresas — não use aqui sem o cliente pedir.)` : "",
      turn.turnMaterialIds.length ? `\nMateriais que chegaram NESTA mensagem: ${turn.turnMaterialIds.join(", ")}` : "",
      pending && (!pending.workspaceId || pending.workspaceId === turn.activeWorkspaceId) ? `\n## Confirmação pendente\nVocê perguntou ao cliente (${describeLocalNow(new Date(pending.askedAt), timezone).label}) se pode: ${pending.summary}. Se a resposta dele confirmar, execute citando a resposta em "autorizacao".` : "",
    ];
    return lines.filter(Boolean).join("\n");
  }

  private async maybeSummarize(conversation: VeraConversation): Promise<void> {
    const repo = this.deps.repository;
    const count = await repo.countMessagesAfter(conversation.id, conversation.summarizedUntil);
    if (count <= this.config.summarizeAfterMessages) return;
    const messages = await repo.listMessagesAfter(conversation.id, conversation.summarizedUntil, count);
    const keep = messages.filter((message) => message.role !== "tool");
    const toSummarize = keep.slice(0, Math.max(0, keep.length - this.config.historyMessages));
    if (toSummarize.length < 6) return;
    const transcript = toSummarize.map((message) => `${message.role === "user" ? "Cliente" : "Vera"}: ${(message.content ?? (message.toolCalls ?? []).map((call) => `[usou ${call.name}]`).join(" ")).slice(0, 1_200)}`).join("\n");
    const latest = await repo.getConversation(conversation.id);
    const model = this.deps.summaryModel ?? this.deps.model;
    const response = await this.call(model, {
      purpose: "resumo", system: VERA_SUMMARY_PROMPT, reasoningEffort: "low", maxOutputTokens: 1_200, timeoutMs: 90_000,
      items: [{ role: "user", content: [{ type: "text", text: `Resumo atual:\n${latest?.summary ?? "(vazio)"}\n\nNovas mensagens:\n${transcript}` }] }],
    }, { conversationId: conversation.id, userId: conversation.userId, ...await this.summaryScope(conversation) });
    if (response.text?.trim()) await repo.updateConversation(conversation.id, { summary: response.text.trim().slice(0, 6_000), summarizedUntil: toSummarize.at(-1)!.createdAt });
  }

  // ============================================================================================ materiais

  private async materialize(conversation: VeraConversation, item: VeraInbound, kind: VeraMaterialKind, active: VeraWorkspaceAccess | undefined, turnId: string, accountTenantId?: string): Promise<TurnMaterial> {
    const repo = this.deps.repository;
    let data: Buffer | undefined;
    let mimeType = item.mimeType;
    let downloadError: string | undefined;
    try {
      const type: VeraMediaType = kind === "link" ? "document" : kind;
      const downloaded = this.deps.messaging ? await this.deps.messaging.downloadMedia({ connectionId: item.connectionId, type: item.messageType === "document" ? "document" : type, ref: { ...(item.mediaRef ?? {}), ...(item.mimeType ? { mimeType: item.mimeType } : {}) } }) : undefined;
      if (downloaded?.body?.length) { data = downloaded.body; mimeType = downloaded.mimeType ?? mimeType; }
      else downloadError = "arquivo indisponível no WhatsApp";
    } catch (error) {
      downloadError = error instanceof Error ? error.message.slice(0, 200) : "falha no download";
    }
    if (data && data.length > this.config.maxMediaBytes) { downloadError = `arquivo maior que ${Math.round(this.config.maxMediaBytes / 1_048_576)} MB`; data = undefined; }
    const sha256 = data ? createHash("sha256").update(data).digest("hex") : undefined;
    const materialId = this.id();
    const ext = extensionFor(mimeType, item.fileName, kind);
    let storageKey: string | undefined;
    let url: string | undefined;
    if (data) {
      storageKey = `vera-inbox/${conversation.userId}/${sha256!.slice(0, 32)}.${ext}`;
      // Chave fora dos prefixos servidos pela Vorix: o original nunca fica acessível por URL pública.
      url = (await this.deps.storage.put({ key: storageKey, body: data, contentType: mimeType ?? "application/octet-stream" })).url;
    }
    const { material, duplicate } = await repo.insertMaterial({
      id: materialId, userId: conversation.userId, conversationId: conversation.id, inboundId: item.id,
      ...(active ? { contextTenantId: active.tenantId, contextWorkspaceId: active.workspaceId } : {}),
      kind, ...(mimeType ? { mimeType } : {}), ...(data ? { sizeBytes: data.length } : {}), ...(sha256 ? { sha256 } : {}),
      ...(storageKey ? { storageKey } : {}), ...(url ? { url } : {}), ...(item.fileName ? { originalName: item.fileName } : {}),
      ...(item.caption ? { caption: item.caption } : {}), receivedAt: item.sentAt, status: "pending",
      ...(downloadError ? { analysis: { error: downloadError } } : {}), analysisStatus: downloadError ? "failed" : "pending", links: [], createdAt: this.now().toISOString(),
    });
    if (duplicate || !data || material.analysisStatus !== "pending") return { material, ...(data ? { data } : {}) };
    const analysis = await this.interpret(material, data, conversation, turnId, active, accountTenantId).catch((error) => ({ error: error instanceof Error ? error.message.slice(0, 200) : "falha na interpretação" }));
    const status = "error" in analysis && analysis.error && !("description" in analysis) && !("transcript" in analysis) && !("text" in analysis) ? "failed" : "done";
    await repo.updateMaterial(material.id, { analysis, analysisStatus: status });
    return { material: { ...material, analysis, analysisStatus: status }, data };
  }

  private async saveLink(conversation: VeraConversation, item: VeraInbound, url: string, active: VeraWorkspaceAccess | undefined): Promise<VeraMaterial> {
    const { material } = await this.deps.repository.insertMaterial({
      id: this.id(), userId: conversation.userId, conversationId: conversation.id, inboundId: item.id,
      ...(active ? { contextTenantId: active.tenantId, contextWorkspaceId: active.workspaceId } : {}),
      kind: "link", sha256: createHash("sha256").update(`link:${url}`).digest("hex"), url, receivedAt: item.sentAt, status: "pending",
      analysisStatus: "skipped", analysis: { untrusted: true }, links: [], createdAt: this.now().toISOString(),
    });
    return material;
  }

  private async interpret(material: VeraMaterial, data: Buffer, conversation: VeraConversation, turnId: string, active: VeraWorkspaceAccess | undefined, accountTenantId?: string) {
    const usageTenant = active?.tenantId ?? accountTenantId;
    const usage = { conversationId: conversation.id, turnId, userId: conversation.userId, ...(usageTenant ? { tenantId: usageTenant } : {}), ...(active ? { workspaceId: active.workspaceId } : {}) };
    const mime = material.mimeType ?? "application/octet-stream";
    if (material.kind === "image") return { description: await this.describeImages([{ data, mimeType: mime }], usage), untrusted: true };
    if (material.kind === "audio") {
      const transcript = await this.transcribe(data, mime, material.originalName ?? `audio.${extensionFor(mime, undefined, "audio")}`, usage);
      return { transcript: transcript.text, ...(transcript.durationSeconds ? { durationSeconds: transcript.durationSeconds } : {}) };
    }
    if (material.kind === "video") {
      if (!this.deps.media.inspectVideo) return { error: "análise de vídeo indisponível" };
      const video = await this.deps.media.inspectVideo({ data, mimeType: mime });
      const description = video.frames.length ? await this.describeImages(video.frames.map((frame) => ({ data: frame, mimeType: "image/jpeg" })), usage, "Estes são quadros em sequência de um vídeo enviado pelo cliente. Descreva o vídeo como um todo.") : undefined;
      const transcript = video.audio ? await this.transcribe(video.audio, "audio/mpeg", "video-audio.mp3", usage).catch(() => undefined) : undefined;
      return { ...(description ? { description } : {}), ...(transcript?.text ? { transcript: transcript.text } : {}), ...(video.durationSeconds ? { durationSeconds: video.durationSeconds } : {}), ...(video.width ? { width: video.width, height: video.height } : {}), frames: video.frames.length, untrusted: true };
    }
    if (material.kind === "document") {
      if (!this.deps.media.extractDocument) return { error: "leitura de documento indisponível" };
      const document = await this.deps.media.extractDocument({ data, mimeType: mime, fileName: material.originalName ?? "documento" });
      return { text: document.text.slice(0, 20_000), ...(document.pages ? { pages: document.pages } : {}), untrusted: true };
    }
    return {};
  }

  private async describeImages(images: Array<{ data: Buffer; mimeType: string }>, usage: Omit<VeraUsageRecord, "id" | "operation" | "provider" | "chargeKind">, extra?: string): Promise<string | undefined> {
    const model = this.deps.visionModel ?? this.deps.model;
    const response = await this.call(model, {
      purpose: "visao", system: VERA_VISION_PROMPT, reasoningEffort: "low", maxOutputTokens: 700, timeoutMs: 90_000,
      items: [{ role: "user", content: [{ type: "text", text: extra ?? "Descreva esta imagem." }, ...images.slice(0, 6).map((image) => ({ type: "image" as const, mimeType: image.mimeType, dataBase64: image.data.toString("base64") }))] }],
    }, usage);
    return response.text?.trim() || undefined;
  }

  private async transcribe(data: Buffer, mimeType: string, fileName: string, usage: Omit<VeraUsageRecord, "id" | "operation" | "provider" | "chargeKind">) {
    if (!this.deps.media.transcribe) throw new Error("transcrição de áudio indisponível");
    const result = await this.deps.media.transcribe({ data, mimeType, fileName });
    await this.deps.repository.recordUsage({
      id: this.id(), ...usage, operation: "transcricao", provider: result.provider, model: result.model, ...(result.durationSeconds ? { audioSeconds: result.durationSeconds } : {}),
      ...(result.equivalentUsd !== undefined ? { equivalentUsd: result.equivalentUsd, equivalentBasis: "preço por minuto de áudio" } : result.durationSeconds ? { equivalentUsd: Number(((result.durationSeconds / 60) * this.config.transcriptionUsdPerMinute).toFixed(6)), equivalentBasis: "preço por minuto de áudio" } : {}),
      chargeKind: "por_chamada", latencyMs: result.latencyMs, outcome: "ok",
    }).catch(() => undefined);
    return result;
  }

  async purgeExpiredMaterials(): Promise<number> {
    const before = new Date(this.now().getTime() - this.config.materialRetentionDays * 86_400_000).toISOString();
    const removed = await this.deps.repository.deleteMaterialsBefore(before, 200);
    for (const item of removed) if (item.storageKey) await this.deps.storage.delete(item.storageKey).catch(() => undefined);
    return removed.length;
  }

  // ============================================================================================ tarefas encadeadas

  async runTasks(): Promise<number> {
    let changed = 0;
    for (const task of await this.deps.repository.listWaitingTasks(30)) {
      const outcome = await this.advanceTask(task).catch(async (error) => {
        this.log("tarefa falhou", error, { taskId: task.id });
        await this.deps.repository.updateTask(task.id, { attempts: task.attempts + 1, ...(task.attempts + 1 >= 5 ? { status: "failed", completedAt: this.now().toISOString(), result: { erro: error instanceof Error ? error.message : String(error) } } : {}) }, this.now().toISOString());
        return false;
      });
      if (outcome) changed += 1;
    }
    return changed;
  }

  private async advanceTask(task: VeraTask): Promise<boolean> {
    const repo = this.deps.repository;
    const posts = this.marketingDeps.posts;
    const conversation = await repo.getConversation(task.conversationId);
    if (!conversation) return false;
    const nowIso = this.now().toISOString();
    const access = (await this.deps.identity.listAccess(task.userId)).find((item) => item.workspaceId === task.workspaceId && item.tenantId === task.tenantId);
    if (!access) {
      await repo.updateTask(task.id, { status: "cancelled", completedAt: nowIso, result: { motivo: "o usuário não tem mais acesso à empresa" } }, nowIso);
      return true;
    }
    const finish = async (status: VeraTask["status"], message: string, result: Record<string, unknown>) => {
      await repo.updateTask(task.id, { status, completedAt: nowIso, result }, nowIso);
      await this.sendAndRecord(conversation, message, `tarefa:${task.id}`, access.workspaceId);
      return true;
    };

    if (task.waitingFor.type === "production") {
      const request = await repo.getProductionRequest(task.tenantId, task.workspaceId, task.waitingFor.requestId);
      if (!request) return finish("failed", "Não encontrei mais o pedido de produção que eu estava acompanhando. Quer que eu peça de novo?", { erro: "pedido não encontrado" });
      if (request.status === "failed" || request.status === "cancelled") {
        // Cliente recebe a explicação em linguagem natural; o motivo técnico fica no pedido e no resultado da tarefa (auditoria).
        const failure = explainProductionFailure(request.error);
        return finish("failed", `A produção da ${access.workspaceName} não foi concluída. ${failure.explanation} ${failure.suggestion} Nada foi agendado, e nenhuma nova produção é pedida sem o seu OK.`, { pedido: request.id, status: request.status, categoria: failure.category, motivoTecnico: request.error ?? null });
      }
      if (request.status !== "done" || !request.publicationIds.length) return false;
      const publicationId = request.publicationIds[0]!;
      await repo.updateTask(task.id, { waitingFor: { type: "approval", publicationId } }, nowIso);
      await this.sendAndRecord(conversation, `A peça da ${access.workspaceName} ficou pronta e foi para aprovação.${task.action.type === "schedule_publication" ? ` Se você aprovar, eu agendo para ${formatLocal(task.action.localDateTime)} como combinamos.` : task.action.type === "publish_now" ? " Se você aprovar, eu publico em seguida, como combinamos." : ""}`, `tarefa:${task.id}:pronta`, access.workspaceId);
      return true;
    }

    if (!posts) return false;
    const key = { tenantId: task.tenantId, workspaceId: task.workspaceId, postId: task.waitingFor.publicationId };
    const post = await posts.get(key);
    const actorRef = { userId: task.userId, role: access.role, permissions: access.permissions } as never;

    if (task.waitingFor.type === "publication") {
      if (post.state === "PUBLISHED") return finish("done", `Confirmado: a publicação foi ao ar${post.destinations.map((destination) => destination.externalUrl).filter(Boolean).length ? ` — ${post.destinations.map((destination) => destination.externalUrl).filter(Boolean).join(" ")}` : ""}.`, { estado: post.state });
      if (["FAILED", "PARTIAL_SUCCESS", "RECONCILIATION_REQUIRED", "WAITING_REAUTH", "CANCELLED"].includes(post.state)) return finish("failed", `A publicação não foi concluída (estado: ${post.state}). ${post.destinations.map((destination) => destination.problem).filter(Boolean).join(" ")}`.trim(), { estado: post.state });
      if (this.now().getTime() - new Date(task.createdAt).getTime() > 2 * 3_600_000) return finish("failed", "Ainda não recebi a confirmação das redes sobre aquela publicação. Vale conferir no painel; eu sigo de olho se você quiser.", { estado: post.state });
      return false;
    }

    // Aguardando aprovação.
    if (post.state === "AWAITING_APPROVAL") return false;
    if (post.state === "CANCELLED" || post.state === "FAILED") return finish("cancelled", "Como a peça não foi aprovada, não agendei nem publiquei nada. Se quiser, seguimos com a refação ou outra ideia.", { estado: post.state });
    const origin = this.marketingDeps.publicationOrigin ? await this.marketingDeps.publicationOrigin(key).catch(() => undefined) : undefined;
    if (origin?.approvalOnly) return finish("done", "A peça foi aprovada (era somente para aprovação, então nada foi publicado).", { estado: post.state });
    if (task.action.type === "schedule_publication") {
      if (!access.permissions.includes("publication:create")) return finish("failed", "A peça foi aprovada, mas seu usuário não tem mais permissão para agendar nessa empresa.", { erro: "sem permissão" });
      const target = new Date(zonedToUtcSafe(task.action.localDateTime, task.action.timezone ?? access.timezone ?? this.config.defaultTimezone));
      if (target.getTime() <= this.now().getTime() + 60_000) return finish("failed", `A peça foi aprovada, mas o horário combinado (${formatLocal(task.action.localDateTime)}) já passou. Ela segue no horário original. Quer outro horário?`, { erro: "horário passou" });
      const updated = await posts.reschedule({ ...key, localDateTime: task.action.localDateTime, ...(task.action.timezone ? { timezone: task.action.timezone } : {}), actor: actorRef });
      return finish("done", `Peça aprovada e agendada para ${formatLocal(task.action.localDateTime)}, como você pediu (estado: ${updated.state}).`, { estado: updated.state, agendadaPara: updated.scheduledAt });
    }
    if (task.action.type === "publish_now") {
      if (!access.permissions.includes("publication:publish")) return finish("failed", "A peça foi aprovada, mas seu usuário não tem permissão para publicar nessa empresa.", { erro: "sem permissão" });
      const updated = await posts.publishNow({ ...key, actor: actorRef });
      if (updated.state !== "PUBLISHED") {
        await repo.updateTask(task.id, { waitingFor: { type: "publication", publicationId: updated.id } }, nowIso);
        await this.sendAndRecord(conversation, "Peça aprovada e enviada para publicação. Te aviso assim que as redes confirmarem.", `tarefa:${task.id}:publicando`, access.workspaceId);
        return true;
      }
      return finish("done", "Peça aprovada e publicada.", { estado: updated.state });
    }
    return finish("done", `A peça foi aprovada${post.scheduledAt ? ` e está agendada (${post.state})` : ""}.`, { estado: post.state });
  }

  // ============================================================================================ envio

  /**
   * ENVIO COM FILA (12/12/2026): cada parte da resposta é gravada na vera_outbox com chave única (turno + parte) ANTES de
   * enviar — repetir a entrega do mesmo turno nunca duplica a mensagem. Falha clara do WhatsApp: nova tentativa com espera
   * crescente (até `outboxMaxAttempts`). Resultado incerto (tempo esgotado, conexão caiu no meio): NÃO reenvia sozinho.
   */
  private async deliver(conversation: VeraConversation, text: string, dedupeBase: string): Promise<void> {
    await this.enqueue({ connectionId: conversation.connectionId, phoneKey: conversation.phoneKey, conversationId: conversation.id }, text, dedupeBase);
    await this.processOutbox().catch((error) => this.log("fila de envio falhou", error, { conversationId: conversation.id }));
  }

  private async enqueue(target: { connectionId: string; phoneKey: string; conversationId?: string }, text: string, dedupeBase: string): Promise<void> {
    const parts = splitForWhatsApp(text);
    await this.deps.repository.enqueueOutbox(parts.map((body, index) => ({ id: this.id(), ...target, dedupeKey: `${dedupeBase}:${String(index).padStart(2, "0")}`, body })));
  }

  /** Mensagem proativa (resultado de tarefa, aviso): fica no histórico e é enviada pela fila. */
  private async sendAndRecord(conversation: VeraConversation, text: string, turnId: string, workspaceId?: string): Promise<void> {
    await this.deps.repository.appendMessages([{ id: this.id(), conversationId: conversation.id, turnId, role: "assistant", content: text, materialIds: [], inboundIds: [], externalMessageIds: [], ...(workspaceId ? { workspaceId } : {}), createdAt: this.now().toISOString() }]);
    await this.deliver(conversation, text, `msg:${turnId}`);
  }

  /** Envia o que está devido na fila, em ordem por telefone. Devolve quantas foram enviadas. */
  async processOutbox(limit = 20): Promise<number> {
    const repo = this.deps.repository;
    const stale = await repo.expireStaleSending(new Date(this.now().getTime() - 120_000).toISOString());
    for (const item of stale) await this.auditOutbox(item, "uncertain", "envio interrompido no meio; não reenviado para não duplicar");
    let sent = 0;
    for (let index = 0; index < limit; index += 1) {
      const item = await repo.claimNextOutbox(this.now().toISOString());
      if (!item) break;
      try {
        const externalMessageId = await this.sendRaw(item.connectionId, item.phoneKey, item.body);
        await repo.markOutbox(item.id, { status: "sent", ...(externalMessageId ? { externalMessageId } : {}), at: this.now().toISOString() });
        if (externalMessageId && item.conversationId) await repo.recordOutbound(item.connectionId, [externalMessageId], item.conversationId).catch(() => undefined);
        sent += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message.slice(0, 500) : String(error).slice(0, 500);
        if (isUncertainSendError(message)) {
          await repo.markOutbox(item.id, { status: "uncertain", error: message, at: this.now().toISOString() });
          await this.auditOutbox(item, "uncertain", message);
        } else if (item.attempts >= this.config.outboxMaxAttempts) {
          await repo.markOutbox(item.id, { status: "failed", error: message, at: this.now().toISOString() });
          await this.auditOutbox(item, "failed", message);
        } else {
          const waitMs = [15_000, 60_000, 300_000, 900_000][Math.min(item.attempts - 1, 3)]!;
          await repo.markOutbox(item.id, { status: "pending", error: message, nextAttemptAt: new Date(this.now().getTime() + waitMs).toISOString(), at: this.now().toISOString() });
        }
        this.log("envio falhou", error, { outboxId: item.id, attempts: item.attempts });
      }
    }
    return sent;
  }

  private async auditOutbox(item: VeraOutboxItem, status: string, reason: string) {
    await this.deps.repository.recordAction({ id: this.id(), idempotencyKey: `outbox:${item.id}:${status}`, ...(item.conversationId ? { conversationId: item.conversationId } : {}), userId: "sistema", tool: "envio_whatsapp", args: { outbox: item.id, chave: item.dedupeKey, tentativas: item.attempts }, status: "error", error: `${status}: ${reason}`.slice(0, 1_000) }).catch(() => undefined);
  }

  private async sendRaw(connectionId: string, phoneKey: string, body: string): Promise<string | undefined> {
    const messaging = this.deps.messaging;
    if (!messaging) throw new Error("envio de WhatsApp indisponível");
    let externalMessageId: string | undefined;
    await deliverToApprover(phoneKey, async (to) => {
      const sent = await messaging.sendText({ connectionId, to, body });
      externalMessageId = sent.externalMessageId;
    });
    return externalMessageId;
  }

  private async audit(turn: Pick<VeraTurnState, "conversation" | "userId" | "turnId">, tool: string, data: Record<string, unknown>, status: "ok" | "error" | "denied") {
    await this.deps.repository.recordAction({ id: this.id(), idempotencyKey: `audit:${this.id()}`, conversationId: turn.conversation.id, turnId: turn.turnId, userId: turn.userId, tool, args: data, status }).catch(() => undefined);
  }

  private log(message: string, error?: unknown, extra?: Record<string, unknown>) {
    this.deps.log?.(`[vera] ${message}${error ? `: ${error instanceof Error ? error.message : String(error)}` : ""}`, extra);
  }
}

/** Erro que não diz se a mensagem saiu (tempo esgotado, conexão caída no meio): reenviar poderia duplicar. */
export function isUncertainSendError(message: string): boolean {
  return /timeout|timed out|tempo esgotado|ETIMEDOUT|ECONNRESET|socket hang up|aborted|AbortError|EPIPE/i.test(message);
}

function extensionFor(mimeType: string | undefined, fileName: string | undefined, kind: VeraMaterialKind): string {
  const fromName = fileName?.match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toLowerCase();
  if (fromName) return fromName;
  const map: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4", "video/quicktime": "mov", "audio/ogg": "ogg", "audio/ogg; codecs=opus": "ogg", "audio/mpeg": "mp3", "audio/mp4": "m4a", "application/pdf": "pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx" };
  return map[mimeType ?? ""] ?? map[(mimeType ?? "").split(";")[0]!] ?? ({ image: "jpg", video: "mp4", audio: "ogg", document: "bin", link: "txt" } as const)[kind];
}

function formatLocal(localDateTime: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(localDateTime);
  return match ? `${match[3]}/${match[2]} às ${match[4]}:${match[5]}` : localDateTime;
}

function zonedToUtcSafe(localDateTime: string, timezone: string): string {
  // Mesma conversão usada pelo agendador oficial.
  return zonedTimeToUtc(localDateTime, timezone);
}
