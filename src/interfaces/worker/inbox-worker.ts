import type { Channel, ConsumeMessage } from "amqplib";
import { postgresEntitlementResolver } from "../../infrastructure/storage/postgres/tenant-resource-allocation.js";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import type { PersistenceDriver } from "../../infrastructure/storage/build-platform-repositories.js";
import { sanitizeWuzApiEventForFixture } from "../../infrastructure/messaging/wuzapi/sanitize-fixture.js";
import { buildPlatformRepositories } from "../../infrastructure/storage/build-platform-repositories.js";
import { FakeMessagingProvider } from "../../infrastructure/messaging/fake-messaging-provider.js";
import { InstagramMessagingProvider } from "../../infrastructure/messaging/instagram/instagram-messaging-provider.js";
import { InMemorySecretManager } from "../../infrastructure/operations/secret-managers.js";
import { InMemoryTtlCache } from "../../application/operations/operational-services.js";
import { PostgresSecretManager } from "../../infrastructure/operations/postgres-secret-manager.js";
import { SecretManagerPublicationSecretStore } from "../../application/operations/operational-services.js";
import { WuzApiClient } from "../../infrastructure/messaging/wuzapi/wuzapi-client.js";
import { WuzApiMessagingProvider } from "../../infrastructure/messaging/wuzapi/wuzapi-messaging-provider.js";
import type { InboxMediaStoragePort } from "../../application/ports/inbox-media-storage.port.js";
import { LocalInboxMediaStorage } from "../../infrastructure/storage/local-inbox-media-storage.js";
import { S3InboxMediaStorage } from "../../infrastructure/storage/s3-inbox-media-storage.js";
import { DisabledInboxMediaStorage } from "../../infrastructure/storage/disabled-inbox-media-storage.js";
import { mapWuzApiEvent, type RawWuzApiEvent } from "../../infrastructure/messaging/wuzapi/wuzapi-event-mapper.js";
import {
  connectInboxRabbitMq,
  INBOX_EVENTS_EXCHANGE,
  INBOX_QUEUES,
  publishRealtimeNotification,
  publishToDeadLetter,
  publishToRetryTier,
  RETRY_TIERS_MS,
  WUZAPI_RAW_QUEUE,
} from "../../infrastructure/messaging/rabbitmq/inbox-rabbitmq-topology.js";
import { MessagingProviderError } from "../../application/ports/messaging-provider.port.js";
import type { MessagingProvider } from "../../application/ports/messaging-provider.port.js";
import type { InboxAiResponderPort } from "../../application/ports/inbox-ai-responder.port.js";
import {
  applyConnectionStateChanged,
  applyMessageEdit,
  applyMessageReaction,
  applyMessageStatusChanged,
  dispatchDueScheduledMessages,
  downloadInboundMediaAndAttach,
  maybeGenerateAiResponse,
  applyInboundServiceRules,
  type InboundServiceRulesResult,
  processOutboundMessage,
  reconcileConnectionsHealth,
  reconcileOrphanedOutboundMessages,
  registerInboundMessage,
  syncContactProfilePicture,
  syncGroupMetadata,
  syncGroupPicture,
  type InboxUseCaseDeps,
} from "../../application/inbox/inbox-use-cases.js";
import type { NormalizedInboxEvent } from "../../application/inbox/inbox-events.js";
import { buildAiGateway } from "../../infrastructure/ai-gateway/build-ai-gateway.js";
import { AiGatewayInboxResponder } from "../../infrastructure/ai-gateway/inbox-ai-responder-adapter.js";
import { CreditGatedAiGateway } from "../../application/ai-gateway/credit-gated-ai-gateway.js";
import { CreditAccountingService } from "../../application/ai-providers/credit-accounting.service.js";
import { OperationalCircuitBreaker, OperationalRateLimiter } from "../../application/operations/operational-services.js";
import { PostgresAiProvidersRepository } from "../../infrastructure/storage/postgres/postgres-ai-providers-repository.js";
import { PostgresPlatformBillingRepository } from "../../infrastructure/storage/postgres/postgres-platform-billing-repository.js";
import { PostgresUserRepository } from "../../infrastructure/storage/postgres/postgres-user-repository.js";
import { createPromInboxMetrics, inboxMetricsRegistry } from "../../infrastructure/observability/prom-inbox-metrics.js";
import { evaluateRadarForMessage, type RadarUseCaseDeps } from "../../application/radar/radar-use-cases.js";
import type { RadarAiAnalystPort, RadarCreditGatePort } from "../../application/ports/radar-ai.port.js";
import { isModelRegisteredAndActive } from "../../application/ai-gateway/model-registry.js";
import { AiGatewayRadarAnalyst } from "../../infrastructure/ai-gateway/radar-ai-analyst-adapter.js";
import { CreditAccountingRadarCreditGate } from "../../infrastructure/radar/credit-accounting-radar-credit-gate.js";
import { PostgresRadarRepository } from "../../infrastructure/storage/postgres/postgres-radar-repository.js";
import { createPromRadarMetrics } from "../../infrastructure/observability/prom-radar-metrics.js";
import { reconcileMergeableIdentities, reconcileUnresolvedLidContacts } from "../../infrastructure/storage/postgres/inbox-identity-reconciliation.js";
import { reconcilePendingContactPictures, reconcilePendingGroupPictures } from "../../infrastructure/storage/postgres/inbox-avatar-reconciliation.js";
import { reconcilePendingMediaDownloads } from "../../infrastructure/storage/postgres/inbox-media-retry-reconciliation.js";
// Jornada Comercial Integrada, Fase 1 — ponte Inbox→CRM (ver comentário no topo do próprio módulo:
// deliberadamente FORA de /application/{crm,inbox}/, o único jeito de um orquestrador depender dos
// dois lados sem violar `scripts/check-crm-isolation.mjs`). Repositórios do CRM importados direto
// aqui (nunca via `buildPlatformRepositories`, que nunca os expôs — nem deveria, esse builder é
// compartilhado com a API, que já constrói CRM através de `buildIdentityRepositories` por um
// caminho totalmente diferente) — mesmo espírito de "o worker constrói só o que precisa" já
// documentado no topo deste arquivo.
import {
  AUTO_CONTACT_ORIGIN,
  MIN_MESSAGES_FOR_AUTO_CRM_CONTACT,
  maybeAutoLinkInboxContactToCrm,
  type InboxCrmBridgeDeps,
} from "../../application/commercial-bridge/inbox-crm-bridge-use-cases.js";
import { PostgresContactRepository } from "../../infrastructure/storage/postgres/postgres-contact-repository.js";
import { PostgresContactIdentityRepository } from "../../infrastructure/storage/postgres/postgres-contact-identity-repository.js";
import { PostgresTimelineEventRepository } from "../../infrastructure/storage/postgres/postgres-timeline-event-repository.js";
// Vorix Commerce, Fase 1 — mensagem com "Ref: VX-XXXXXX" vira contato/atendimento/oportunidade do Site.
import { attachAttendanceToConvertedIntent, convertSalesIntentFromInbound, type SiteLeadDeps } from "../../application/commercial-bridge/site-lead-use-cases.js";
import { extractSalesIntentReference } from "../../domain/sites/site-commerce.js";
import { PostgresSiteCommerceRepository } from "../../infrastructure/storage/postgres/postgres-site-commerce-repository.js";
import { PostgresSiteRepository } from "../../infrastructure/storage/postgres/postgres-site-repository.js";
import { PostgresDealRepository } from "../../infrastructure/storage/postgres/postgres-deal-repository.js";
import { PostgresPipelineRepository, PostgresPipelineStageRepository } from "../../infrastructure/storage/postgres/postgres-pipeline-repository.js";
import { PostgresProductRepository } from "../../infrastructure/storage/postgres/postgres-product-repository.js";
import { PostgresWhatsappApprovalRepository } from "../../infrastructure/storage/postgres/postgres-whatsapp-approval-repository.js";
import { canonicalApprovalPhone, captureApprovalReply, deliverToApprover, isApprovalEcho } from "../../application/approvals/whatsapp-approval-service.js";
import { isReplyToVera, routeInboundToVera, veraOwnsAmbiguousReply, type VeraInboundEvent } from "../../application/vera/vera-inbound-gate.js";
import { PostgresVeraRepository } from "../../infrastructure/vera/postgres-vera-repository.js";
import { isVeraActive, loadVeraConfig } from "../api/config/vera-config.js";
import { PostgresSalesCatalogRepository, PostgresDealItemRepository, PostgresSalesConfigRepository, PostgresCommercialApprovalRepository } from "../../infrastructure/storage/postgres/postgres-sales-engine-repositories.js";

/**
 * Processo separado do módulo Conversas — `vorix-worker` (Fase 1/2, resiliência reforçada na
 * Fase 6). Consome os eventos do WuzAPI via RabbitMQ e drena a fila de envio outbound; NUNCA
 * compartilha processo com a API HTTP (`zuno-api`) — um pico/crash aqui não derruba requisições
 * HTTP, e vice-versa (ver "Critério principal" no plano: mínima oscilação possível).
 *
 * Idempotência/ACK: todo consumer só dá ACK depois que a persistência no Postgres foi confirmada.
 * Um crash no meio do processamento causa reentrega (RabbitMQ redelivery), e reentrega é sempre
 * segura por construção (`unique (connection_id, external_message_id)`, `on conflict do nothing`,
 * updates idempotentes por status terminal) — nunca duplica mensagem nem WhatsApp.
 */

const CONSUMER_PREFETCH = 5;

/**
 * Configuração mínima do worker — DELIBERADAMENTE não reaproveita `loadApiConfig()` (que exige
 * `JWT_SECRET`/identidade completa): o worker não lida com autenticação HTTP nenhuma, só
 * persistência e o gateway de mensageria. Acoplar aos requisitos de config da API faria o worker
 * falhar o boot por um motivo (JWT_SECRET ausente) que não tem nada a ver com sua responsabilidade.
 */
type InboxWorkerConfig = {
  persistenceDriver: PersistenceDriver;
  databaseUrl?: string;
  inbox: { enabled: boolean; wuzApiBaseUrl?: string; wuzApiAdminToken?: string; rabbitMqUrl?: string };
  /** Fase 5 — config MÍNIMA e independente de `loadApiConfig()`, mesmo raciocínio de
   * `InboxWorkerConfig` como um todo: o worker nunca deveria falhar o boot por causa de config de
   * IA ausente (`enabled=false`, o padrão, é um no-op completo — `deps.aiResponder` fica
   * `undefined` e `maybeGenerateAiResponse` vira um no-op silencioso). */
  ai: { enabled: boolean; anthropicApiKey?: string; anthropicInboxAutoReplyModel: string; billingEnabled: boolean };
  /** Radar de Sentimento — dois kill switches de processo, ambos desligados por padrão. `enabled`
   * (`RADAR_ENABLED`) liga a camada heurística gratuita, que roda a cada mensagem; `aiEnabled`
   * (`RADAR_AI_ENABLED`) libera a análise profunda por IA, que consome crédito do cliente. */
  radar: { enabled: boolean; aiEnabled: boolean; anthropicModel?: string };
  /** Fase 6 — resiliência/observabilidade. Todos com defaults conservadores; nenhum exige setup
   * extra para o worker continuar funcionando exatamente como nas Fases 1-5. */
  resilience: {
    healthCheckIntervalMs: number;
    heartbeatFile: string;
    heartbeatIntervalMs: number;
    metricsPort: number;
    metricsEnabled: boolean;
    outboundRateLimitPerMinute: number;
    wuzapiCircuitFailureThreshold: number;
    wuzapiCircuitCooldownMs: number;
    shutdownDrainTimeoutMs: number;
    /** Fase 7 — kill switch de emergência (ver `InboxUseCaseDeps.outboundSendPaused`). */
    outboundSendPaused: boolean;
    /** Correção de bug real (homologação de runtime) — reconciliação de mensagens outbound órfãs
     * (`queued`, nunca confirmadas publicadas no broker). `outboundReconcileGracePeriodMs` nunca
     * reconcilia algo recém-criado que `sendInboxMessage` ainda pode estar publicando sozinho. */
    outboundReconcileIntervalMs: number;
    outboundReconcileGracePeriodMs: number;
    scheduledMessageIntervalMs: number;
    /** Bloco "réplica de identidade" (Fase 4) — dois workers de reconciliação, mesmo idioma dos
     * demais `setInterval` deste arquivo. Só têm efeito com `PERSISTENCE_DRIVER=postgres`
     * (`repositories.pool` ausente em memória = ambos viram no-op, sem erro). */
    identityMergeScanIntervalMs: number;
    identityReconcileIntervalMs: number;
    /** Bloco "fotos de grupo/contato" — achado ao vivo em produção: contatos/grupos que já
     * existiam ANTES do deploy nunca ganhavam foto até uma mensagem nova chegar. Varre o que já
     * existe e busca retroativamente, mesmo idioma dos demais `setInterval` deste arquivo. */
    avatarReconcileIntervalMs: number;
    /** Bloco "retry de mídia" — achado ao vivo em produção: mídia que falhou ao baixar (rede
     * instável, WuzAPI reiniciando no meio) nunca era tentada de novo. Varre mensagens com o ref
     * bruto persistido (`attachMediaSourceRef`) mas ainda sem mídia baixada. */
    mediaRetryIntervalMs: number;
  };
  /** Redesign operacional (Conversas) — storage PRIVADO de mídia recebida via WhatsApp; config
   * mínima independente de `loadApiConfig()`, mesmo racional do resto deste tipo. `enabled: false`
   * (padrão) não impede o worker de funcionar, só deixa `downloadInboundMediaAndAttach` em no-op. */
  inboxMediaStorage: {
    enabled: boolean;
    driver: "s3" | "local";
    endpoint?: string;
    region: string;
    bucket?: string;
    accessKeyId?: string;
    secretAccessKey?: string;
    localDir?: string;
    forcePathStyle: boolean;
  };
};

const DEFAULT_ANTHROPIC_INBOX_AUTO_REPLY_MODEL = "claude-haiku-4-5-20251001";

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function loadInboxWorkerConfig(): InboxWorkerConfig {
  const persistenceDriver: PersistenceDriver = process.env.PERSISTENCE_DRIVER?.trim() === "postgres" ? "postgres" : "memory";
  return {
    persistenceDriver,
    databaseUrl: process.env.DATABASE_URL?.trim() || undefined,
    inbox: {
      enabled: process.env.CONVERSATIONS_MODULE_ENABLED?.trim() === "true",
      wuzApiBaseUrl: process.env.INBOX_WUZAPI_BASE_URL?.trim() || undefined,
      wuzApiAdminToken: process.env.INBOX_WUZAPI_ADMIN_TOKEN?.trim() || undefined,
      rabbitMqUrl: process.env.INBOX_RABBITMQ_URL?.trim() || undefined,
    },
    ai: {
      enabled: process.env.AI_INBOX_AUTO_REPLY_ENABLED?.trim() === "true",
      anthropicApiKey: process.env.ANTHROPIC_API_KEY?.trim() || undefined,
      anthropicInboxAutoReplyModel: process.env.ANTHROPIC_INBOX_AUTO_REPLY_MODEL?.trim() || DEFAULT_ANTHROPIC_INBOX_AUTO_REPLY_MODEL,
      // Fase 6 — só tem efeito quando o driver é postgres (billing sempre vive em Postgres real,
      // nunca em memória) E `ai.enabled`. Default `true`: uma vez que a IA está ligada em produção
      // (postgres), o crédito É verificado por padrão — quem quer IA sem cobrança (ex.: ambiente
      // interno) desliga explicitamente via env, nunca por omissão.
      billingEnabled: process.env.AI_INBOX_AUTO_REPLY_BILLING_ENABLED?.trim() !== "false",
    },
    radar: {
      enabled: process.env.RADAR_ENABLED?.trim() === "true",
      aiEnabled: process.env.RADAR_AI_ENABLED?.trim() === "true",
      anthropicModel: process.env.ANTHROPIC_SENTIMENT_RADAR_MODEL?.trim() || undefined,
    },
    resilience: {
      healthCheckIntervalMs: parsePositiveInt(process.env.INBOX_HEALTH_CHECK_INTERVAL_MS, 60_000),
      heartbeatFile: process.env.INBOX_WORKER_HEARTBEAT_FILE?.trim() || join(process.cwd(), ".inbox-worker-heartbeat"),
      heartbeatIntervalMs: parsePositiveInt(process.env.INBOX_WORKER_HEARTBEAT_INTERVAL_MS, 15_000),
      metricsPort: parsePositiveInt(process.env.INBOX_WORKER_METRICS_PORT, 9464),
      metricsEnabled: process.env.INBOX_WORKER_METRICS_ENABLED?.trim() !== "false",
      outboundRateLimitPerMinute: parsePositiveInt(process.env.INBOX_OUTBOUND_RATE_LIMIT_PER_MINUTE, 20),
      wuzapiCircuitFailureThreshold: parsePositiveInt(process.env.INBOX_WUZAPI_CIRCUIT_FAILURE_THRESHOLD, 5),
      wuzapiCircuitCooldownMs: parsePositiveInt(process.env.INBOX_WUZAPI_CIRCUIT_COOLDOWN_MS, 30_000),
      shutdownDrainTimeoutMs: parsePositiveInt(process.env.INBOX_WORKER_SHUTDOWN_DRAIN_TIMEOUT_MS, 10_000),
      outboundSendPaused: process.env.INBOX_OUTBOUND_SEND_PAUSED?.trim() === "true",
      outboundReconcileIntervalMs: parsePositiveInt(process.env.INBOX_OUTBOUND_RECONCILE_INTERVAL_MS, 60_000),
      outboundReconcileGracePeriodMs: parsePositiveInt(process.env.INBOX_OUTBOUND_RECONCILE_GRACE_PERIOD_MS, 120_000),
      scheduledMessageIntervalMs: parsePositiveInt(process.env.INBOX_SCHEDULED_MESSAGE_INTERVAL_MS, 10_000),
      identityMergeScanIntervalMs: parsePositiveInt(process.env.INBOX_IDENTITY_MERGE_SCAN_INTERVAL_MS, 180_000),
      identityReconcileIntervalMs: parsePositiveInt(process.env.INBOX_IDENTITY_RECONCILE_INTERVAL_MS, 300_000),
      avatarReconcileIntervalMs: parsePositiveInt(process.env.INBOX_AVATAR_RECONCILE_INTERVAL_MS, 600_000),
      mediaRetryIntervalMs: parsePositiveInt(process.env.INBOX_MEDIA_RETRY_INTERVAL_MS, 300_000),
    },
    inboxMediaStorage: {
      enabled: process.env.INBOX_MEDIA_STORAGE_ENABLED?.trim() === "true",
      driver: process.env.INBOX_MEDIA_STORAGE_DRIVER?.trim() === "s3" ? "s3" : "local",
      endpoint: process.env.INBOX_MEDIA_STORAGE_ENDPOINT?.trim() || undefined,
      region: process.env.INBOX_MEDIA_STORAGE_REGION?.trim() || "auto",
      bucket: process.env.INBOX_MEDIA_STORAGE_BUCKET?.trim() || undefined,
      accessKeyId: process.env.INBOX_MEDIA_STORAGE_ACCESS_KEY_ID?.trim() || undefined,
      secretAccessKey: process.env.INBOX_MEDIA_STORAGE_SECRET_ACCESS_KEY?.trim() || undefined,
      localDir: process.env.INBOX_MEDIA_STORAGE_LOCAL_DIR?.trim() || undefined,
      forcePathStyle: process.env.INBOX_MEDIA_STORAGE_FORCE_PATH_STYLE?.trim() !== "false",
    },
  };
}

function buildInboxMediaStorage(config: InboxWorkerConfig["inboxMediaStorage"]): InboxMediaStoragePort {
  if (config.enabled && config.driver === "local" && config.localDir) {
    return new LocalInboxMediaStorage({ rootDir: config.localDir });
  }
  if (config.enabled && config.bucket && config.accessKeyId && config.secretAccessKey) {
    return new S3InboxMediaStorage({
      endpoint: config.endpoint,
      region: config.region,
      bucket: config.bucket,
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
      forcePathStyle: config.forcePathStyle,
    });
  }
  return new DisabledInboxMediaStorage();
}

/**
 * Captura de fixtures do spike de verificação (Fase 2) — SOMENTE quando `INBOX_SPIKE_FIXTURES_DIR`
 * está setado (nunca em produção: variável ausente = sem custo, sem I/O de disco extra). Grava o
 * payload bruto do WuzAPI e o evento normalizado correspondente, ambos sanitizados
 * (`sanitizeWuzApiEventForFixture`), lado a lado — é assim que `wuzapi-event-mapper.ts` é
 * corrigido depois com a FORMA real em vez da suposição da documentação pública.
 */
function captureSpikeFixture(dir: string | undefined, label: string, raw: unknown, mapped: unknown): void {
  if (!dir) return;
  try {
    mkdirSync(dir, { recursive: true });
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const payload = { capturedAt: new Date().toISOString(), raw: sanitizeWuzApiEventForFixture(raw), mapped: sanitizeWuzApiEventForFixture(mapped) };
    writeFileSync(join(dir, `${label}-${stamp}.json`), JSON.stringify(payload, null, 2), "utf8");
  } catch (error) {
    console.error("[inbox-worker] falha ao gravar fixture do spike:", error instanceof Error ? error.message : error);
  }
}

/**
 * Diagnóstico de investigação (bug de identidade canônica de conversa — ver
 * docs/conversas-canonical-chat-identity.md) — SOMENTE quando `INBOX_DIAG_RAW_SHAPE=true` (mesmo
 * padrão de opt-in do `INBOX_SPIKE_FIXTURES_DIR`: variável ausente = sem custo, sem log extra).
 * Loga só a FORMA do payload bruto: nome dos campos, tipos, e para strings que parecem JID
 * (contém "@") só o comprimento + sufixo depois do "@" (ex.: "@g.us", "@s.whatsapp.net", "@lid")
 * — nunca o número/telefone real. Já confirmou ao vivo `@lid` (DM) e `@newsletter` (Canal) em
 * produção; `@g.us` (grupo de verdade) ainda não foi visto num payload real — mantido ligável para
 * quando isso acontecer, em vez de removido (não é infra permanente: sem a env var, é um no-op).
 */
function logRawEventShapeForDiagnosis(raw: unknown): void {
  if (process.env.INBOX_DIAG_RAW_SHAPE?.trim() !== "true") return;
  try {
    const describe = (obj: unknown, path: string, depth: number): string[] => {
      if (depth > 4 || obj === null || typeof obj !== "object") return [];
      const lines: string[] = [];
      for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
        const p = `${path}.${k}`;
        if (typeof v === "string") {
          const at = v.indexOf("@");
          lines.push(at >= 0 ? `${p}=string(len=${v.length}, suffix=${v.slice(at)})` : `${p}=string(len=${v.length})`);
        } else if (typeof v === "boolean" || typeof v === "number") {
          lines.push(`${p}=${typeof v}(${v})`);
        } else if (v === null || v === undefined) {
          lines.push(`${p}=${v}`);
        } else if (Array.isArray(v)) {
          lines.push(`${p}=array(len=${v.length})`);
        } else if (typeof v === "object") {
          lines.push(`${p}=object`);
          lines.push(...describe(v, p, depth + 1));
        }
      }
      return lines;
    };
    const info = (raw as { event?: { Info?: Record<string, unknown> } })?.event?.Info;
    console.log("[DIAG-RAW-SHAPE]", JSON.stringify(describe(raw, "raw", 0)));
    if (info) console.log("[DIAG-TIMESTAMP]", JSON.stringify({ Timestamp: info.Timestamp, Type: info.Type, AddressingMode: info.AddressingMode }));
  } catch (error) {
    console.error("[inbox-worker] diag log falhou:", error instanceof Error ? error.message : error);
  }
}

function attemptCountOf(msg: ConsumeMessage): number {
  const raw = msg.properties.headers?.["x-attempt"];
  return typeof raw === "number" ? raw : 0;
}

function classifyGenericError(error: unknown): "transient" | "permanent" | "paused" {
  if (error instanceof MessagingProviderError) {
    if (error.kind === "operator_paused") return "paused";
    if (error.kind === "permanent" || error.kind === "auth" || error.kind === "session_logged_out") return "permanent";
  }
  return "transient";
}

/**
 * Nack lógico via republish na escada de retry (ver `inbox-rabbitmq-topology.ts`) — nunca usamos
 * `channel.nack(msg, false, true)` puro (isso recolocaria a mensagem no topo da fila principal
 * imediatamente, um busy-loop sem backoff nenhum).
 *
 * `onDeadLetter` (opcional) roda quando a mensagem esgota a escada — ACHADO AO VIVO (spike Fase
 * 2): sem isso, uma mensagem que cai na DLQ fica com `inbox_messages.status = 'queued'` PARA
 * SEMPRE, indistinguível de uma mensagem genuinamente pendente para quem olha a Inbox. É best
 * effort: se `onDeadLetter` falhar, a mensagem já está durável na DLQ do RabbitMQ (não se perde),
 * só logamos e seguimos — nunca deixamos essa falha bloquear o ACK.
 */
async function retryOrDeadLetter(
  channel: Channel,
  queue: string,
  msg: ConsumeMessage,
  error: unknown,
  metrics: ReturnType<typeof createPromInboxMetrics> | undefined,
  onDeadLetter?: (content: Buffer) => Promise<void>,
): Promise<void> {
  const attempt = attemptCountOf(msg);
  const kind = classifyGenericError(error);
  if (kind === "permanent" || (kind === "transient" && attempt >= RETRY_TIERS_MS.length)) {
    await publishToDeadLetter(channel, queue, msg.content);
    metrics?.incDlq();
    if (onDeadLetter) {
      try {
        await onDeadLetter(msg.content);
      } catch (markError) {
        console.error(`[inbox-worker] falha ao marcar mensagem como failed após DLQ ("${queue}"):`, markError instanceof Error ? markError.message : markError);
      }
    }
    channel.ack(msg);
    return;
  }
  metrics?.incMessageRetry();
  const contentWithAttempt = Buffer.from(msg.content.toString("utf8"));
  // Fase 7 — achado de auditoria: `kind === "paused"` (kill switch de emergência) NUNCA esgota a
  // escada, por mais tempo que a pausa dure — trava no último degrau (300s) em vez de avançar pro
  // índice fora da faixa que `publishToRetryTier` trataria como "escada esgotada, vai pra DLQ".
  const tierIndex = kind === "paused" ? Math.min(attempt, RETRY_TIERS_MS.length - 1) : attempt;
  await publishToRetryTier(channel, queue, tierIndex, contentWithAttempt, { persistent: true });
  channel.ack(msg);
}

/**
 * Fase 6 — contador de handlers em voo, usado pelo shutdown gracioso: `channel.close()` sozinho
 * NUNCA esperava mensagens já entregues terminarem de processar (achado da auditoria da Fase 6) —
 * agora o `shutdown()` espera este contador zerar (com um teto de tempo) antes de fechar o canal.
 */
let inFlightHandlers = 0;

async function consumeQueue(channel: Channel, queue: string, handle: (content: Buffer) => Promise<void>, metrics: ReturnType<typeof createPromInboxMetrics> | undefined, onDeadLetter?: (content: Buffer) => Promise<void>): Promise<void> {
  await channel.prefetch(CONSUMER_PREFETCH);
  await channel.consume(queue, (msg) => {
    if (!msg) return;
    inFlightHandlers += 1;
    handle(msg.content)
      .then(() => channel.ack(msg))
      .catch(async (error) => {
        console.error(`[inbox-worker] erro processando "${queue}":`, error instanceof Error ? error.message : error);
        await retryOrDeadLetter(channel, queue, msg, error, metrics, onDeadLetter);
      })
      .finally(() => {
        inFlightHandlers -= 1;
      });
  });
}

/** Fase 10 (Pre-Pilot Hardening) — estado exposto por `GET /status`, pra distinguir "módulo
 * desligado de propósito" (`status: "disabled"`) de "processo travado"/"ainda conectando" sem
 * precisar adivinhar a partir de logs. Nunca confundir com o heartbeat de liveness (arquivo) —
 * este é sobre O QUE o processo está fazendo, não SE ele está vivo. */
type WorkerStatus = { moduleEnabled: boolean; consumersRunning: boolean; status: "disabled" | "starting" | "running" };

/** Fase 6 — servidor HTTP mínimo (sem Fastify — o worker nunca teve nem precisa de um framework
 * HTTP completo) só para `GET /metrics` (scrape do Prometheus) e, desde a Fase 10, `GET /status`
 * (health semântico, ver `WorkerStatus`). `metricsEnabled=false` desliga completamente (nenhuma
 * porta aberta) para ambientes que não quiserem/puderem expor isso. */
function startMetricsServer(port: number, getStatus: () => WorkerStatus): import("node:http").Server {
  const server = createServer((request, response) => {
    if (request.url === "/metrics") {
      inboxMetricsRegistry
        .metrics()
        .then((body) => {
          response.writeHead(200, { "Content-Type": inboxMetricsRegistry.contentType });
          response.end(body);
        })
        .catch((error) => {
          response.writeHead(500);
          response.end(String(error));
        });
      return;
    }
    if (request.url === "/status") {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify(getStatus()));
      return;
    }
    response.writeHead(404);
    response.end();
  });
  server.listen(port);
  server.unref();
  return server;
}

/** Fase 6 — heartbeat em arquivo: `scripts/inbox-worker-healthcheck.mjs` (usado como Docker
 * `HEALTHCHECK`) checa a idade deste arquivo para distinguir "processo travado" (event loop preso,
 * conexão zumbi) de "processo existe" — um `docker ps` saudável não garante que o worker ainda
 * está consumindo de verdade. */
function touchHeartbeatFile(path: string): void {
  try {
    writeFileSync(path, new Date().toISOString(), "utf8");
  } catch (error) {
    console.error("[inbox-worker] falha ao gravar heartbeat:", error instanceof Error ? error.message : error);
  }
}

async function main(): Promise<void> {
  const config = loadInboxWorkerConfig();
  const spikeFixturesDir = process.env.INBOX_SPIKE_FIXTURES_DIR?.trim() || undefined;
  if (spikeFixturesDir) {
    console.log(`[inbox-worker] SPIKE: capturando fixtures sanitizadas em "${spikeFixturesDir}" — nunca deixar ligado em produção.`);
  }
  if (!config.inbox.enabled) {
    // Fase 10 (Pre-Pilot Hardening) — achado real: antes, `main()` retornava aqui e o processo
    // encerrava (exit 0) sem nunca ter tocado o heartbeat nem subido o servidor de status; com
    // `restart: unless-stopped`, o Docker reiniciava o container imediatamente, que encerrava de
    // novo, num loop indefinido — ruidoso nos logs, contador de restart sempre subindo, e capaz de
    // esconder um crash real no meio do ruído. Agora o worker permanece vivo, num estado IDLE
    // explícito: heartbeat tocado normalmente (o healthcheck continua vendo um processo saudável,
    // porque ele DE FATO está) e `GET /status` (quando `metricsEnabled`) responde
    // `{moduleEnabled:false, consumersRunning:false, status:"disabled"}` — nunca "quebrado".
    console.log("[inbox-worker] CONVERSATIONS_MODULE_ENABLED=false — permanecendo ocioso (sem consumers), health reportado como disabled.");

    const disabledStatus: WorkerStatus = { moduleEnabled: false, consumersRunning: false, status: "disabled" };
    let idleMetricsServer: import("node:http").Server | undefined;
    if (config.resilience.metricsEnabled) {
      idleMetricsServer = startMetricsServer(config.resilience.metricsPort, () => disabledStatus);
    }

    touchHeartbeatFile(config.resilience.heartbeatFile);
    // Deliberadamente SEM `.unref()` — é este timer que mantém o processo vivo em vez de sair e
    // acionar o restart loop. `startMetricsServer`/seu `server.unref()` sozinho não bastaria (um
    // servidor HTTP ocioso não impede o Node de encerrar se nada mais estiver "segurando" o loop).
    const idleHeartbeatTimer = setInterval(() => touchHeartbeatFile(config.resilience.heartbeatFile), config.resilience.heartbeatIntervalMs);

    const shutdownIdle = () => {
      console.log("[inbox-worker] encerrando (estado ocioso) — SIGTERM/SIGINT recebido.");
      clearInterval(idleHeartbeatTimer);
      if (idleMetricsServer) idleMetricsServer.close();
      process.exit(0);
    };
    process.on("SIGTERM", shutdownIdle);
    process.on("SIGINT", shutdownIdle);
    return;
  }
  if (!config.inbox.rabbitMqUrl) {
    throw new Error("inbox-worker: INBOX_RABBITMQ_URL é obrigatório para rodar o worker (ver .env.conversas.example).");
  }

  const repositories = buildPlatformRepositories({ driver: config.persistenceDriver, databaseUrl: config.databaseUrl });
  const approvalRepository = repositories.pool ? new PostgresWhatsappApprovalRepository(repositories.pool) : undefined;
  // Vera (assistente do WhatsApp central): só com VERA_ENABLED=true + VERA_CONNECTION_IDS. O worker apenas grava a
  // mensagem (rápido, sem IA); a API processa. Desligada, nada muda neste fluxo.
  const veraConfig = loadVeraConfig(process.env);
  const veraRepository = isVeraActive(veraConfig) && repositories.pool ? new PostgresVeraRepository(repositories.pool) : undefined;
  const veraEvent = (event: Extract<NormalizedInboxEvent, { type: "message.inbound" }>): VeraInboundEvent => ({
    connectionId: event.connectionId, externalMessageId: event.externalMessageId, chatId: event.chatId, isGroup: event.isGroup, fromMe: event.fromMe, messageType: event.messageType,
    ...(event.chatPhoneE164 ? { chatPhoneE164: event.chatPhoneE164 } : {}), ...(event.chatPn ? { chatPn: event.chatPn } : {}), ...(event.chatLid ? { chatLid: event.chatLid } : {}),
    ...(event.body ? { body: event.body } : {}), ...(event.caption ? { caption: event.caption } : {}), ...(event.fileName ? { fileName: event.fileName } : {}),
    ...(event.mimeType ? { mimeType: event.mimeType } : {}), ...(event.mediaUrl ? { mediaUrl: event.mediaUrl } : {}), ...(event.mediaDirectPath ? { mediaDirectPath: event.mediaDirectPath } : {}),
    ...(event.mediaKey ? { mediaKey: event.mediaKey } : {}), ...(event.fileSha256 ? { fileSha256: event.fileSha256 } : {}), ...(event.fileEncSha256 ? { fileEncSha256: event.fileEncSha256 } : {}),
    ...(event.fileSizeBytes ? { fileSizeBytes: event.fileSizeBytes } : {}), ...(event.quotedExternalMessageId ? { quotedExternalMessageId: event.quotedExternalMessageId } : {}),
    ...(event.occurredAt ? { occurredAt: event.occurredAt } : {}),
  });
  const routeToVera = async (event: Extract<NormalizedInboxEvent, { type: "message.inbound" }>): Promise<boolean> => {
    if (!veraRepository) return false;
    const routed = await routeInboundToVera({ repository: veraRepository, connectionIds: veraConfig.connectionIds, allowedPhones: veraConfig.allowedPhones, allowedUsers: veraConfig.allowedUsers }, veraEvent(event))
      .catch((error) => { console.error("[inbox-worker] falha ao entregar mensagem à Vera:", error instanceof Error ? error.message : error); return { handled: false, reason: "error" }; });
    return routed.handled;
  };
  const provider: MessagingProvider = config.inbox.wuzApiBaseUrl && config.inbox.wuzApiAdminToken
    ? new WuzApiMessagingProvider(new WuzApiClient({ baseUrl: config.inbox.wuzApiBaseUrl, adminToken: config.inbox.wuzApiAdminToken }))
    : new FakeMessagingProvider();
  // Instagram DM como canal de primeira classe do Inbox (pedido explícito do usuário) — o worker é
  // quem de fato ENVIA (`processOutboundMessage`/`sendOutboundByType`), então precisa da mesma
  // credencial OAuth de publicação que a API usa, decifrada com a MESMA chave mestra. Leitura
  // direta de `process.env` (nunca `loadApiConfig()`) — mantém a independência deliberada deste
  // processo em relação à config de autenticação da API (ver comentário no topo do arquivo: "nunca
  // falhar o boot por um motivo que não tem nada a ver com sua responsabilidade"). Sem
  // `JWT_SECRET`/Postgres configurados, cai num secret manager em memória — Instagram simplesmente
  // não consegue enviar (erro claro só quando alguém tentar), nunca impede o worker de subir.
  const inboxWorkerJwtSecret = process.env.JWT_SECRET?.trim();
  const inboxWorkerSecretManager = repositories.pool && inboxWorkerJwtSecret
    ? new PostgresSecretManager(repositories.pool, inboxWorkerJwtSecret)
    : new InMemorySecretManager();
  const instagramMessagingProvider: MessagingProvider = new InstagramMessagingProvider({
    connectionRepository: repositories.messagingConnectionRepository,
    publicationRepository: repositories.publicationRepository,
    publicationSecretStore: new SecretManagerPublicationSecretStore(inboxWorkerSecretManager),
  });

  // Fase 6 — métricas Prometheus (primeira introdução no Vorix, ver `prom-inbox-metrics.ts`).
  const metrics = config.resilience.metricsEnabled ? createPromInboxMetrics() : undefined;
  // Fase 10 — status semântico exposto em `GET /status` (ver `WorkerStatus`); começa em "starting"
  // (RabbitMQ ainda não conectou) e vira "running" só depois que TODOS os consumers estão de pé.
  const workerStatus: WorkerStatus = { moduleEnabled: true, consumersRunning: false, status: "starting" };
  let metricsServer: import("node:http").Server | undefined;
  if (config.resilience.metricsEnabled) {
    metricsServer = startMetricsServer(config.resilience.metricsPort, () => workerStatus);
    console.log(`[inbox-worker] métricas Prometheus em http://0.0.0.0:${config.resilience.metricsPort}/metrics`);
  }

  // Fase 6 — circuit breaker/rate limiter reaproveitados de `application/operations` (Postgres-
  // backed via `operationalStateRepository`, já exposto por `buildPlatformRepositories()`) — nunca
  // uma segunda stack só para Inbox. Em driver "memory" (dev/teste sem Postgres) o repositório
  // ainda existe (`InMemoryOperationalStateRepository`), então isto funciona igual, só sem
  // sobreviver a um restart do processo.
  const circuitBreaker = new OperationalCircuitBreaker(repositories.operationalStateRepository, {
    failureThreshold: config.resilience.wuzapiCircuitFailureThreshold,
    cooldownMs: config.resilience.wuzapiCircuitCooldownMs,
  });
  const rateLimiter = new OperationalRateLimiter(repositories.operationalStateRepository, {
    defaultLimit: config.resilience.outboundRateLimitPerMinute,
    windowMs: 60_000,
  });

  // IA de Atendimento (Fase 5/6) — `aiResponder` fica `undefined` (no-op) sem
  // `AI_INBOX_AUTO_REPLY_ENABLED=true`; falta de `ANTHROPIC_API_KEY` com isso habilitado nunca
  // impede o boot (mesmo princípio de `api-config.ts`'s aiGateway) — toda chamada só degrada para
  // `not_configured`, tratado como falha operacional normal por `maybeGenerateAiResponse`.
  let aiResponder: InboxAiResponderPort | undefined;
  if (config.ai.enabled) {
    const { aiGateway } = buildAiGateway({
      aiConfig: {
        enabled: true,
        briefingExtractionEnabled: false,
        anthropicApiKey: config.ai.anthropicApiKey,
        // Nunca usado de verdade: o worker jamais monta um `AiRequest` de `briefing_field_extraction`
        // (só a API/`process-briefing-turn.ts` faz isso) — campo obrigatório do tipo compartilhado,
        // sem efeito prático aqui.
        anthropicBriefingExtractionModel: "unused-in-inbox-worker",
        inboxAutoReplyEnabled: true,
        anthropicInboxAutoReplyModel: config.ai.anthropicInboxAutoReplyModel,
        // O worker jamais monta um `AiRequest` de `commercial_copilot_suggestions` (só a API faz
        // isso, via `commercial-copilot-generator-adapter.ts`) — mesmo racional do campo "unused"
        // de `anthropicBriefingExtractionModel` acima.
        commercialCopilotEnabled: false,
        anthropicCommercialCopilotModel: "unused-in-inbox-worker",
      },
      executionRepository: repositories.aiExecutionRepository,
    });

    // Fase 6 — fecha a limitação deixada explicitamente pela Fase 5: cobra crédito Vorix real por
    // resposta automática, reaproveitando `CreditAccountingService`/`CreditGatedAiGateway` já
    // existentes (nunca um ledger/saldo paralelo). Só disponível quando o driver é Postgres — o
    // billing real SEMPRE vive lá; em memória (dev/teste sem Postgres) a IA roda sem gating de
    // crédito, documentado como limitação (não há billing algum para gatear nesse modo).
    let gatedGateway = aiGateway;
    if (config.ai.billingEnabled && repositories.pool) {
      const creditAccounting = new CreditAccountingService({
        resolveEntitlements: postgresEntitlementResolver(repositories.pool),
        platformBillingRepository: new PostgresPlatformBillingRepository(repositories.pool),
        aiProvidersRepository: new PostgresAiProvidersRepository(repositories.pool),
        idGenerator: (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      });
      gatedGateway = new CreditGatedAiGateway({ inner: aiGateway, creditAccounting, now: () => new Date() });
      console.log("[inbox-worker] billing de IA da Inbox habilitado — resposta automática consome crédito Vorix real (operação \"inbox_auto_reply\").");
    } else if (config.ai.billingEnabled) {
      console.log("[inbox-worker] billing de IA da Inbox pedido, mas PERSISTENCE_DRIVER != postgres — rodando sem gating de crédito (dev/teste).");
    } else {
      console.log("[inbox-worker] AI_INBOX_AUTO_REPLY_BILLING_ENABLED=false — IA da Inbox roda sem consumir crédito Vorix (decisão explícita).");
    }

    const innerResponder = new AiGatewayInboxResponder(gatedGateway);
    const resolveTenantAccess = repositories.pool ? postgresEntitlementResolver(repositories.pool) : undefined;
    aiResponder = { generateReply: async input => {
      const access = await resolveTenantAccess?.(input.tenantId);
      if (access && (access.readOnly || !access.capabilities.ai_auto_reply)) return { ok: false, category: "not_configured", message: "Respostas automáticas de IA indisponíveis para esta conta." };
      return innerResponder.generateReply(input);
    } };
    console.log(`[inbox-worker] IA de atendimento habilitada (modelo "${config.ai.anthropicInboxAutoReplyModel}").`);
  } else {
    console.log("[inbox-worker] AI_INBOX_AUTO_REPLY_ENABLED=false — IA de atendimento desligada, Inbox funciona normalmente sem ela.");
  }

  const { connection, channel } = await connectInboxRabbitMq(config.inbox.rabbitMqUrl);
  console.log("[inbox-worker] conectado ao RabbitMQ, iniciando consumers.");

  // Radar de Sentimento (réplica adaptada do CMDesk). A camada heurística é gratuita e roda a cada
  // mensagem. A análise profunda só existe com `RADAR_AI_ENABLED=true` E billing real (Postgres):
  // ela SEMPRE consome crédito, pelo mesmo `CreditAccountingService`/`CreditGatedAiGateway` das
  // demais operações de IA — sem gate de crédito disponível ela simplesmente não é montada.
  let radarDeps: RadarUseCaseDeps | undefined;
  if (config.radar.enabled && repositories.pool) {
    let radarAiAnalyst: RadarAiAnalystPort | undefined;
    let radarCreditGate: RadarCreditGatePort | undefined;
    if (config.radar.aiEnabled) {
      const radarModel = config.radar.anthropicModel && isModelRegisteredAndActive("anthropic", config.radar.anthropicModel) ? config.radar.anthropicModel : undefined;
      if (config.radar.anthropicModel && !radarModel) {
        console.warn(`[inbox-worker] ANTHROPIC_SENTIMENT_RADAR_MODEL="${config.radar.anthropicModel}" não está registrado/ativo no Model Registry — usando o modelo padrão do Radar.`);
      }
      const { aiGateway: radarGateway } = buildAiGateway({
        aiConfig: {
          enabled: true,
          briefingExtractionEnabled: false,
          anthropicApiKey: config.ai.anthropicApiKey,
          // Mesmo racional dos campos "unused" do gateway da IA de atendimento, acima.
          anthropicBriefingExtractionModel: "unused-in-inbox-worker",
          commercialCopilotEnabled: false,
          anthropicCommercialCopilotModel: "unused-in-inbox-worker",
          anthropicSentimentRadarModel: radarModel,
        },
        executionRepository: repositories.aiExecutionRepository,
      });
      const radarCreditAccounting = new CreditAccountingService({
        resolveEntitlements: postgresEntitlementResolver(repositories.pool),
        platformBillingRepository: new PostgresPlatformBillingRepository(repositories.pool),
        aiProvidersRepository: new PostgresAiProvidersRepository(repositories.pool),
        idGenerator: (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      });
      radarAiAnalyst = new AiGatewayRadarAnalyst(new CreditGatedAiGateway({ inner: radarGateway, creditAccounting: radarCreditAccounting, now: () => new Date() }));
      radarCreditGate = new CreditAccountingRadarCreditGate({ creditAccounting: radarCreditAccounting });
      console.log("[inbox-worker] Radar: análise profunda por IA habilitada — consome crédito Vorix real (operação \"sentiment_radar_analysis\").");
    } else {
      console.log("[inbox-worker] RADAR_AI_ENABLED=false — Radar roda só com a camada heurística, sem consumir crédito.");
    }
    radarDeps = {
      radarRepository: new PostgresRadarRepository(repositories.pool),
      aiAnalyst: radarAiAnalyst,
      creditGate: radarCreditGate,
      realtimePublisher: { publish: (event) => publishRealtimeNotification(channel, event) },
      metrics: config.resilience.metricsEnabled ? createPromRadarMetrics() : undefined,
    };
    console.log("[inbox-worker] Radar de Sentimento habilitado.");
  } else if (config.radar.enabled) {
    console.log("[inbox-worker] RADAR_ENABLED=true, mas PERSISTENCE_DRIVER != postgres — Radar desligado (depende de Postgres).");
  } else {
    console.log("[inbox-worker] RADAR_ENABLED=false — Radar de Sentimento desligado.");
  }

  // O score do Radar é incremental (lê o anterior, soma, grava): duas mensagens da MESMA conversa
  // avaliadas em paralelo (o consumer tem prefetch > 1) perderiam uma das somas. Serializa por
  // conversa dentro deste processo; conversas diferentes continuam em paralelo.
  const radarChains = new Map<string, Promise<unknown>>();
  const runRadarSerialized = (conversationId: string, task: () => Promise<unknown>): void => {
    const next: Promise<unknown> = (radarChains.get(conversationId) ?? Promise.resolve())
      .then(task)
      .catch((error) => {
        console.error("[inbox-worker] falha ao avaliar o Radar:", error instanceof Error ? error.message : error);
      })
      .finally(() => {
        if (radarChains.get(conversationId) === next) radarChains.delete(conversationId);
      });
    radarChains.set(conversationId, next);
  };

  const deps: InboxUseCaseDeps = {
    userRepository: repositories.pool ? new PostgresUserRepository(repositories.pool) : undefined,
    connectionRepository: repositories.messagingConnectionRepository,
    contactRepository: repositories.inboxContactRepository,
    conversationRepository: repositories.inboxConversationRepository,
    conversationEventRepository: repositories.inboxConversationEventRepository,
    messageRepository: repositories.inboxMessageRepository,
    workspaceRepository: repositories.workspaceRepository,
    identityLinkRepository: repositories.inboxIdentityLinkRepository,
    // Correção de bug real (homologação de runtime) — antes, um stub no-op de propósito ("o
    // worker nunca publica outbound, só drena"); agora `reconcileOrphanedOutboundMessages` (ver
    // abaixo) PRECISA republicar mensagens órfãs de verdade, então reusa o MESMO canal já aberto
    // pra consumo (nunca uma segunda conexão AMQP só pra isto).
    outboundQueue: { publish: async (input) => { channel.sendToQueue(INBOX_QUEUES.outgoing, Buffer.from(JSON.stringify(input)), { persistent: true }); } },
    providers: { wuzapi: provider, instagram: instagramMessagingProvider },
    aiResponder,
    circuitBreaker,
    rateLimiter,
    metrics,
    outboundSendPaused: config.resilience.outboundSendPaused,
    inboxMediaStorage: buildInboxMediaStorage(config.inboxMediaStorage),
    // Bloco "roteamento por equipe" (réplica adaptada do CMDesk, pedido explícito do usuário) —
    // `undefined` no driver memória (dev/teste); `registerInboundMessage` trata como "sem
    // roteamento por equipe configurado", nunca erro.
    channelRoutingRepository: repositories.channelRoutingRepository,
    teamRepository: repositories.teamRepository,
    teamMembershipRepository: repositories.teamMembershipRepository,
    serviceSettingsRepository: repositories.inboxServiceSettingsRepository,
    // Ciclo de atendimento (0172) — o worker abre atendimentos novos (cliente voltou a falar) e
    // marca a primeira resposta; sem eles, a Inbox segue sem histórico de atendimentos.
    attendanceRepository: repositories.inboxAttendanceRepository,
    membershipRepository: repositories.membershipRepository,
    closureCatalogRepository: repositories.inboxClosureCatalogRepository,
  };
  if (config.resilience.outboundSendPaused) {
    console.warn("[inbox-worker] INBOX_OUTBOUND_SEND_PAUSED=true — kill switch de emergência ATIVO: nenhuma mensagem outbound será enviada ao WuzAPI (permanecem queued). Inbound/IA/humano continuam funcionando normalmente.");
  }

  // Jornada Comercial Integrada, Fase 1 — ponte Inbox→CRM. LIGADA por padrão pra todo workspace
  // (decisão de produto explícita — substituiu o antigo opt-in global `INBOX_CRM_AUTO_CONTACT_
  // ENABLED`); cada workspace pode desligar individualmente em Configurações
  // (`WorkspaceSettings.autoContactEnabled = false`, ver `workspaceAutoContactCache` abaixo,
  // consultado no ponto de chamada, nunca aqui — aqui só existe o guard de infraestrutura).
  // Repositórios do CRM construídos direto aqui, reusando o MESMO pool já aberto por
  // `buildPlatformRepositories` (nunca uma segunda conexão) — `undefined` só em driver memória
  // (sem `repositories.pool`), e `maybeAutoLinkInboxContactToCrm` nunca é chamado nesse caso (ver
  // dentro do consumer abaixo).
  const commercialBridgeDeps: InboxCrmBridgeDeps | undefined = repositories.pool
    ? {
        inboxContactRepository: repositories.inboxContactRepository,
        inboxMessageRepository: repositories.inboxMessageRepository,
        contact: {
          contactRepository: new PostgresContactRepository(repositories.pool, true),
          contactIdentityRepository: new PostgresContactIdentityRepository(repositories.pool),
          timelineEventRepository: new PostgresTimelineEventRepository(repositories.pool),
          // `automation` deliberadamente omitido nesta fase — ver comentário em
          // `inbox-crm-bridge-use-cases.ts` (decisão consciente, não esquecimento).
        },
      }
    : undefined;
  if (commercialBridgeDeps) {
    console.log(`[inbox-worker] ponte Inbox→CRM ligada por padrão (por workspace, ver Configurações) — Contact automático a partir de ${MIN_MESSAGES_FOR_AUTO_CRM_CONTACT} mensagens numa conversa direta (origin="${AUTO_CONTACT_ORIGIN}").`);
  } else {
    console.log("[inbox-worker] PERSISTENCE_DRIVER != postgres — ponte Inbox→CRM desligada (CRM real sempre vive em Postgres).");
  }
  // Vorix Commerce, Fase 1 — conversão da intenção do Site. Mesmo pool, mesmos repositórios do CRM;
  // só existe com Postgres (sem ele não há Site nem CRM real).
  const siteLeadDeps: SiteLeadDeps | undefined = repositories.pool && commercialBridgeDeps && repositories.membershipRepository && repositories.teamMembershipRepository
    ? (() => {
        const pool = repositories.pool;
        const timelineEventRepository = commercialBridgeDeps.contact.timelineEventRepository;
        const dealRepository = new PostgresDealRepository(pool);
        const pipelineStageRepository = new PostgresPipelineStageRepository(pool);
        const sales = {
          workspaceRepository: repositories.workspaceRepository,
          dealRepository,
          pipelineStageRepository,
          productRepository: new PostgresProductRepository(pool),
          timelineEventRepository,
          dealItemRepository: new PostgresDealItemRepository(pool),
          salesCatalogRepository: new PostgresSalesCatalogRepository(pool),
          salesConfigRepository: new PostgresSalesConfigRepository(pool),
          approvalRepository: new PostgresCommercialApprovalRepository(pool),
          membershipRepository: repositories.membershipRepository!,
          teamMembershipRepository: repositories.teamMembershipRepository!,
          contactRepository: commercialBridgeDeps.contact.contactRepository,
        };
        return {
          commerceRepository: new PostgresSiteCommerceRepository(pool),
          siteRepository: new PostgresSiteRepository(pool),
          crm: { dealRepository, pipelineRepository: new PostgresPipelineRepository(pool), pipelineStageRepository, timelineEventRepository, sales },
          sales,
          teamMembershipRepository: repositories.teamMembershipRepository,
          // Sem SSE no worker: o sino pega a notificação no próximo polling.
          notification: { notificationRepository: repositories.notificationRepository },
          inbox: deps,
          crmBridge: commercialBridgeDeps,
          log: (event: string, data: Record<string, unknown>) => console.log(`[inbox-worker] site-commerce ${event} ${JSON.stringify(data)}`),
        };
      })()
    : undefined;
  // Cache curto (30s) do WorkspaceSettings.autoContactEnabled por workspace — evita 1 SELECT extra
  // por mensagem inbound; mesma classe já usada pela API (`InMemoryTtlCache`), primeiro uso dela
  // no worker.
  const workspaceAutoContactCache = new InMemoryTtlCache();
  async function isAutoContactEnabledForWorkspace(workspaceId: string): Promise<boolean> {
    const cached = workspaceAutoContactCache.get<boolean>(workspaceId);
    if (cached !== undefined) return cached;
    const workspace = await repositories.workspaceRepository.getById(workspaceId);
    // `undefined` (nunca configurado) = ligado, default do produto; só `false` explícito desliga.
    const enabled = workspace?.settings?.autoContactEnabled !== false;
    workspaceAutoContactCache.set(workspaceId, enabled, 30_000);
    return enabled;
  }

  // ACHADO AO VIVO (spike Fase 2): sem isto, uma queda do RabbitMQ (`docker stop rabbitmq`)
  // derrubava o processo em SILÊNCIO — nenhuma linha de log, nada — porque amqplib emite 'error'/
  // 'close' na conexão/canal, e um listener de 'error' ausente faz o Node lançar e crashar o
  // processo sem contexto nenhum. A escolha aqui é DELIBERADA: logar com clareza e sair com
  // código 1 (nunca tentar reconectar manualmente dentro do mesmo processo) — o `restart:
  // unless-stopped` do container em produção já cuida de reiniciar um processo limpo; um restart
  // completo é mais simples e mais confiável do que gerenciar reconexão de canal/consumers no meio
  // do processo. Preferir "morrer com log claro" a "morrer em silêncio" ou "ficar pendurado".
  connection.on("error", (error: Error) => {
    console.error("[inbox-worker] conexão com RabbitMQ caiu:", error.message);
    process.exit(1);
  });
  connection.on("close", () => {
    console.error("[inbox-worker] conexão com RabbitMQ fechada inesperadamente — encerrando para o restart policy do container religar.");
    process.exit(1);
  });

  // 1) RawEventConsumer — único ponto que lê o payload bruto do WuzAPI (fila plana nativa dele) e
  // o converte via `mapWuzApiEvent` (anti-corrupção) antes de republicar na exchange própria do
  // Vorix. Nenhum outro consumer conhece o formato bruto.
  await consumeQueue(channel, WUZAPI_RAW_QUEUE, async (content) => {
    const raw = JSON.parse(content.toString("utf8")) as RawWuzApiEvent;
    logRawEventShapeForDiagnosis(raw);
    const mappedResult = mapWuzApiEvent(raw);
    // Receipt em lote (ver `mapStatusReceipts`) pode devolver vários eventos pro MESMO evento
    // bruto — normaliza pra sempre iterar uma lista, nunca assume um único objeto.
    const mappedList = Array.isArray(mappedResult) ? mappedResult : mappedResult ? [mappedResult] : [];
    captureSpikeFixture(spikeFixturesDir, mappedList[0] ? `recognized-${mappedList[0].type}` : "unrecognized", raw, mappedResult);
    if (mappedList.length === 0) {
      console.warn("[inbox-worker] evento WuzAPI não reconhecido, descartado:", raw.type);
      return;
    }
    for (const mapped of mappedList) {
      // `mapped.connectionId` já É o id real da conexão (o mapper usa `instanceName`, que o Vorix
      // sempre define como o próprio `MessagingConnection.id` ao provisionar — ver
      // `wuzapi-messaging-provider.ts:connect`) — nunca precisa de índice por token aqui.
      const connectionRow = await deps.connectionRepository.getById(mapped.connectionId);
      if (!connectionRow) {
        console.warn(`[inbox-worker] evento para conexão desconhecida "${mapped.connectionId}", descartado.`);
        continue;
      }
      // Todo evento normalizado carrega tenantId/workspaceId — mais barato enriquecer aqui (já
      // temos `connectionRow`) do que cada consumer de fila fazer sua própria consulta.
      const enriched: NormalizedInboxEvent = { ...mapped, tenantId: connectionRow.tenantId, workspaceId: connectionRow.workspaceId } as NormalizedInboxEvent;

      const routingKey = enriched.type;
      channel.publish(INBOX_EVENTS_EXCHANGE, routingKey, Buffer.from(JSON.stringify(enriched)), { persistent: true });
    }
  }, metrics);

  // 2) Fan-out por assunto — cada fila só processa o seu tipo de evento normalizado. Cada um
  // publica uma notificação leve em `inbox.realtime` (Fase 3) depois de persistir — o SSE da API
  // só usa isso como gatilho pra revalidar, nunca como fonte de verdade (ver publishRealtimeNotification).
  await consumeQueue(channel, INBOX_QUEUES.incoming, async (content) => {
    const event = JSON.parse(content.toString("utf8")) as Extract<NormalizedInboxEvent, { type: "message.inbound" }>;
    // Aprovação de publicação pelo WhatsApp: resposta do aprovador ("1", "2 motivo") é capturada aqui e NÃO
    // vira conversa de atendimento; qualquer outra mensagem segue o fluxo normal. A API aplica a decisão.
    // Eco das mensagens que o próprio sistema mandou ao aprovador (pedido, imagens, confirmações): também fica fora.
    // Resposta citando uma mensagem da Vera é da Vera (um "sim" a ela nunca vira aprovação de outra peça).
    if (veraRepository && await isReplyToVera(veraRepository, veraEvent(event)).catch(() => false) && await routeToVera(event)) return;
    if (approvalRepository && event.fromMe && !event.isGroup) {
      const echo = await isApprovalEcho(approvalRepository, { connectionId: event.connectionId, externalMessageId: event.externalMessageId, chatPhone: event.chatPhoneE164 ?? event.chatPn ?? event.chatId, fromMe: event.fromMe, isGroup: event.isGroup })
        .catch((error) => { console.error("[inbox-worker] falha ao checar eco de aprovação:", error instanceof Error ? error.message : error); return false; });
      if (echo) return;
    }
    // "sim", "ok", "pode seguir" de um usuário da Vera são ambíguos: ficam com a Vera e nunca aprovam outra peça. "1"/"2",
    // código do pedido e "Responder" na mensagem do pedido continuam sendo aprovação, exatamente como antes.
    const ambiguousForVera = Boolean(veraRepository && approvalRepository && event.body) && await veraOwnsAmbiguousReply({
      repository: veraRepository!, connectionIds: veraConfig.connectionIds, allowedPhones: veraConfig.allowedPhones, allowedUsers: veraConfig.allowedUsers,
      isApprovalQuote: async (connectionId, quoted) => Boolean(await approvalRepository!.requestForOutbound(connectionId, quoted)),
    }, veraEvent(event)).catch(() => false);
    if (approvalRepository && !event.isGroup && !event.fromMe && event.body && !ambiguousForVera) {
      const fromPhone = event.chatPhoneE164 ?? event.chatPn ?? event.chatId;
      const capture = await captureApprovalReply(approvalRepository, { connectionId: event.connectionId, fromPhone, text: event.body, isGroup: event.isGroup, fromMe: event.fromMe, ...(event.quotedExternalMessageId ? { quotedExternalMessageId: event.quotedExternalMessageId } : {}) })
        .catch((error) => { console.error("[inbox-worker] falha ao ler resposta de aprovação:", error instanceof Error ? error.message : error); return { handled: false as const, reply: undefined }; });
      if (capture.handled) {
        if (capture.reply) {
          const connectionRow = await deps.connectionRepository.getById(event.connectionId);
          if (connectionRow?.externalSessionId) {
            const session = connectionRow.externalSessionId;
            // A forma em que a mensagem chegou é a que o WhatsApp conhece (ex.: sem o 9 extra) — tenta essa primeiro.
            await deliverToApprover(canonicalApprovalPhone(fromPhone), async (to) => {
              const sent = await provider.sendText({ externalSessionId: session, to, body: capture.reply! });
              if (sent?.externalMessageId) await approvalRepository.recordOutbound(event.connectionId, [sent.externalMessageId]).catch(() => undefined);
            }, String(fromPhone).split("@")[0].replace(/\D/g, ""))
              .catch((error) => console.error("[inbox-worker] falha ao responder o aprovador:", error instanceof Error ? error.message : error));
          }
        }
        return;
      }
    }
    // Vera: usuário com WhatsApp vinculado (ou enviando o código de vínculo) ao número central, e eco das mensagens
    // dela. Depois da captura de aprovação (que continua idêntica) e antes das Conversas.
    if (await routeToVera(event)) return;
    const { contact, conversation, message, wasCreated } = await registerInboundMessage(deps, {
      tenantId: event.tenantId,
      workspaceId: event.workspaceId,
      connectionId: event.connectionId,
      chatId: event.chatId,
      isGroup: event.isGroup,
      groupName: event.groupName,
      chatPhoneE164: event.chatPhoneE164,
      chatPn: event.chatPn,
      chatLid: event.chatLid,
      fromMe: event.fromMe,
      senderId: event.senderId,
      senderName: event.senderName,
      senderPn: event.senderPn,
      senderLid: event.senderLid,
      externalMessageId: event.externalMessageId,
      type: event.messageType,
      body: event.body,
      quotedExternalMessageId: event.quotedExternalMessageId,
      quotedSenderId: event.quotedSenderId,
      quotedBody: event.quotedBody,
      quotedType: event.quotedType,
      mentionedJids: event.mentionedJids,
      contactName: event.contactName,
      contactVcard: event.contactVcard,
      contactPhoneE164: event.contactPhoneE164,
      occurredAt: event.occurredAt,
    });
    publishRealtimeNotification(channel, { type: "message.created", tenantId: event.tenantId, workspaceId: event.workspaceId, conversationId: conversation.id });

    // Bloco "Identity UX" — sincroniza nome/participantes do grupo enquanto ainda não tiver sido
    // resolvido (nunca refaz a cada mensagem: `groupMetadataUpdatedAt` já preenchido = já buscou
    // antes, não busca de novo aqui — reconciliação periódica, se necessária no futuro, é outra
    // preocupação). Best-effort, nunca no caminho crítico do ack.
    if (conversation.chatType === "group" && !conversation.groupMetadataUpdatedAt) {
      syncGroupMetadata(deps, { tenantId: event.tenantId, workspaceId: event.workspaceId, connectionId: event.connectionId, conversationId: conversation.id })
        .then((result) => {
          if (result.synced) publishRealtimeNotification(channel, { type: "message.updated", tenantId: event.tenantId, workspaceId: event.workspaceId, conversationId: conversation.id });
        })
        .catch((error) => {
          console.error("[inbox-worker] falha ao sincronizar metadata de grupo:", error instanceof Error ? error.message : error);
        });
    }

    // Fotos (pedido explícito do usuário em produção) — mesmo racional/guardas de metadata de
    // grupo acima: best-effort, nunca refaz se já sincronizada, nunca no caminho crítico do ack.
    if (conversation.chatType === "group" && !conversation.groupPictureStorageRef) {
      syncGroupPicture(deps, { tenantId: event.tenantId, workspaceId: event.workspaceId, connectionId: event.connectionId, conversationId: conversation.id })
        .then((result) => {
          if (result.synced) publishRealtimeNotification(channel, { type: "message.updated", tenantId: event.tenantId, workspaceId: event.workspaceId, conversationId: conversation.id });
        })
        .catch((error) => {
          console.error("[inbox-worker] falha ao sincronizar foto de grupo:", error instanceof Error ? error.message : error);
        });
    }
    if (contact && !contact.profilePictureStorageRef) {
      syncContactProfilePicture(deps, { tenantId: event.tenantId, workspaceId: event.workspaceId, connectionId: event.connectionId, contactId: contact.id })
        .then((result) => {
          if (result.synced) publishRealtimeNotification(channel, { type: "message.updated", tenantId: event.tenantId, workspaceId: event.workspaceId, conversationId: conversation.id });
        })
        .catch((error) => {
          console.error("[inbox-worker] falha ao sincronizar foto de perfil:", error instanceof Error ? error.message : error);
        });
    }

    // Jornada Comercial Integrada, Fase 1 — ponte Inbox→CRM. `contact` só existe pra conversa
    // DIRETA (grupo nunca chega aqui, ver `registerInboundMessage`); best-effort, nunca no caminho
    // crítico do ACK, mesmo padrão de todo o resto deste bloco. `commercialBridgeDeps` é
    // `undefined` só em driver memória; ligada por padrão, mas cada workspace pode desligar em
    // Configurações — checado aqui (cache de 30s), nunca no boot do processo (decisão passou a
    // ser por workspace, não mais global).
    // Mensagem com referência do Site: a conversão cuida do contato (origem "site"), então a ponte
    // automática de 3 mensagens não roda para esta mensagem.
    const siteReference = wasCreated && message.direction === "inbound" && contact && siteLeadDeps ? extractSalesIntentReference(message.body) : undefined;
    const siteConversion = siteReference && siteLeadDeps
      ? convertSalesIntentFromInbound(siteLeadDeps, { tenantId: event.tenantId, workspaceId: event.workspaceId, conversation, inboxContact: contact, messageBody: message.body })
          .catch((error) => {
            console.error("[inbox-worker] site-commerce ConversionError:", error instanceof Error ? error.message : error);
            return undefined;
          })
      : Promise.resolve(undefined);
    if (contact && commercialBridgeDeps && !siteReference) {
      isAutoContactEnabledForWorkspace(event.workspaceId)
        .then((enabled) => {
          if (!enabled) return undefined;
          return maybeAutoLinkInboxContactToCrm(commercialBridgeDeps, { tenantId: event.tenantId, workspaceId: event.workspaceId, inboxContact: contact, conversationId: conversation.id });
        })
        .then((result) => {
          if (result) publishRealtimeNotification(channel, { type: "message.updated", tenantId: event.tenantId, workspaceId: event.workspaceId, conversationId: conversation.id });
        })
        .catch((error) => {
          console.error("[inbox-worker] falha na ponte automática Inbox→CRM:", error instanceof Error ? error.message : error);
        });
    }

    // `wasCreated` é a MESMA guarda de idempotência que já protege `markLastMessage`/unread —
    // uma reentrega do mesmo evento (mensagem corretamente deduplicada) nunca dispara uma segunda
    // geração de IA. Roda em `.catch()`, nunca `await`-ado dentro do fluxo principal do ACK: uma
    // falha inesperada aqui NUNCA pode fazer este evento (já persistido com sucesso) cair na
    // escada de retry/DLQ do RabbitMQ, o que reprocessaria a mensagem sem necessidade.
    //
    // `message.direction === "inbound"` (correção do bug de self-echo, ver
    // docs/conversas-canonical-chat-identity.md) — um evento `fromMe` que virou uma mensagem NOVA
    // (o próprio número mandou por fora do Vorix) é registrado como `outbound`; a IA nunca deve
    // "responder" à própria mensagem do operador.
    // Radar de Sentimento — camada heurística gratuita, uma vez por mensagem nova (`wasCreated`,
    // nunca numa reentrega). Grupo, Radar desligado e conversa sem keyword são tratados lá dentro.
    // Nunca `await`-ado (mesmo racional da IA de atendimento abaixo): nunca derruba o ACK deste evento.
    if (radarDeps && wasCreated) {
      const radar = radarDeps;
      runRadarSerialized(conversation.id, () =>
        evaluateRadarForMessage(radar, { tenantId: event.tenantId, workspaceId: event.workspaceId, conversationId: conversation.id, messageId: message.id, direction: message.direction, text: message.body }),
      );
    }

    if (wasCreated && message.direction === "inbound") {
      // Regras de atendimento ANTES da IA: nota da pesquisa (a IA não responde a ela), reabrir
      // conversa finalizada e mensagem de ausência. Falha nas regras nunca impede a IA.
      // A conversão do Site roda ANTES das regras: com a equipe do Site já atribuída, a triagem não manda menu.
      siteConversion
        .then(() => applyInboundServiceRules(deps, { tenantId: event.tenantId, workspaceId: event.workspaceId, conversationId: conversation.id, messageId: message.id }))
        .then(async (rules) => {
          const converted = await siteConversion;
          if (converted?.status === "converted" && converted.intentId && siteLeadDeps) {
            await attachAttendanceToConvertedIntent(siteLeadDeps, { intentId: converted.intentId, conversationId: conversation.id }).catch(() => undefined);
            publishRealtimeNotification(channel, { type: "conversation.updated", tenantId: event.tenantId, workspaceId: event.workspaceId, conversationId: conversation.id });
          }
          return rules;
        })
        .catch((error) => {
          console.error("[inbox-worker] falha nas regras de atendimento:", error instanceof Error ? error.message : error);
          return { csatAnswered: false, reopened: false, awayMessageSent: false } as InboundServiceRulesResult;
        })
        .then((rules) => {
          if (rules.csatAnswered || rules.reopened || rules.awayMessageSent || rules.triage) {
            publishRealtimeNotification(channel, { type: "conversation.updated", tenantId: event.tenantId, workspaceId: event.workspaceId, conversationId: conversation.id });
          }
          if (rules.csatAnswered || rules.triage) return undefined;
          // (inclui "waiting": mensagem picada logo depois do menu — a IA não responde a ela)
          return maybeGenerateAiResponse(deps, { tenantId: event.tenantId, workspaceId: event.workspaceId, conversationId: conversation.id, triggeringMessageId: message.id });
        })
        .then(() => publishRealtimeNotification(channel, { type: "message.updated", tenantId: event.tenantId, workspaceId: event.workspaceId, conversationId: conversation.id }))
        .catch((error) => {
          console.error("[inbox-worker] falha ao processar resposta automática de IA:", error instanceof Error ? error.message : error);
        });
    }

    // ACHADO AO VIVO (relatado pelo usuário em produção, 2026-09-15: "mandei um audio pelo
    // celular e não carregou dentro do sistema... preciso que você ajuste para carregar o que
    // envio e recebo no whatsapp mesmo não sendo por dentro do zuno") — este bloco estava preso
    // dentro do `if (message.direction === "inbound")` acima, junto com a IA. Mídia enviada/
    // recebida DIRETO pelo celular pareado (fora do Vorix) vira uma mensagem `outbound`
    // (self-echo, ver comentário acima) — nunca `inbound` — então o download NUNCA rodava pra
    // ela, ficando presa pra sempre no placeholder de ícone+rótulo (mesmo bug pra mídia mandada
    // DE OUTRO contato, se o self-echo for de uma mensagem recebida por um dispositivo vinculado
    // diferente). Mesmo racional de "best-effort, nunca no caminho crítico do ack" — só a guarda
    // de direção que era o bug real; `wasCreated` sozinho já cobre os dois sentidos.
    if (wasCreated && (event.messageType === "image" || event.messageType === "video" || event.messageType === "audio" || event.messageType === "document" || event.messageType === "sticker")) {
      if (event.mediaUrl) {
        downloadInboundMediaAndAttach(deps, {
          tenantId: event.tenantId,
          workspaceId: event.workspaceId,
          connectionId: event.connectionId,
          messageId: message.id,
          type: event.messageType,
          mediaUrl: event.mediaUrl,
          mediaDirectPath: event.mediaDirectPath,
          mimeType: event.mimeType,
          mediaKey: event.mediaKey,
          fileSha256: event.fileSha256,
          fileEncSha256: event.fileEncSha256,
          fileName: event.fileName,
          fileSizeBytes: event.fileSizeBytes,
          durationSeconds: event.durationSeconds,
          thumbnailBase64: event.thumbnailBase64,
        })
          .then((result) => {
            if (result.attached) publishRealtimeNotification(channel, { type: "message.updated", tenantId: event.tenantId, workspaceId: event.workspaceId, conversationId: conversation.id });
          })
          .catch((error) => {
            console.error("[inbox-worker] falha ao baixar mídia recebida:", error instanceof Error ? error.message : error);
          });
      } else {
        console.warn(`[inbox-worker] mensagem "${message.id}" do tipo "${event.messageType}" sem mediaUrl no evento — mídia não pôde ser localizada (payload PENDING de validação, ver wuzapi-event-mapper.ts).`);
      }
    }
  }, metrics);

  await consumeQueue(channel, INBOX_QUEUES.status, async (content) => {
    const event = JSON.parse(content.toString("utf8")) as Extract<NormalizedInboxEvent, { type: "message.status" }>;
    await applyMessageStatusChanged(deps, { connectionId: event.connectionId, externalMessageId: event.externalMessageId, status: event.status, occurredAt: event.occurredAt });
    publishRealtimeNotification(channel, { type: "message.updated", tenantId: event.tenantId, workspaceId: event.workspaceId });
  }, metrics);

  await consumeQueue(channel, INBOX_QUEUES.connection, async (content) => {
    const event = JSON.parse(content.toString("utf8")) as Extract<NormalizedInboxEvent, { type: "connection.state" }>;
    await applyConnectionStateChanged(deps, { connectionId: event.connectionId, status: event.status, phoneNumber: event.phoneNumber });
    publishRealtimeNotification(channel, { type: "connection.status_changed", tenantId: event.tenantId, workspaceId: event.workspaceId, connectionId: event.connectionId, status: event.status });
  }, metrics);

  // Bloco "reações" (pedido explícito do usuário em produção) — nunca cria mensagem nova, só marca
  // a reação na mensagem-alvo (ver `applyMessageReaction`). `applied: false` (mensagem-alvo não
  // encontrada) é um resultado normal — não publica notificação nenhuma nesse caso.
  await consumeQueue(channel, INBOX_QUEUES.reaction, async (content) => {
    const event = JSON.parse(content.toString("utf8")) as Extract<NormalizedInboxEvent, { type: "message.reaction" }>;
    const result = await applyMessageReaction(deps, {
      connectionId: event.connectionId,
      targetExternalMessageId: event.targetExternalMessageId,
      emoji: event.emoji,
      reactorId: event.reactorId,
      reactorName: event.reactorName,
    });
    if (result.applied && result.tenantId && result.workspaceId) {
      publishRealtimeNotification(channel, { type: "message.updated", tenantId: result.tenantId, workspaceId: result.workspaceId, conversationId: result.conversationId });
    }
  }, metrics);

  await consumeQueue(channel, INBOX_QUEUES.edit, async (content) => {
    const event = JSON.parse(content.toString("utf8")) as Extract<NormalizedInboxEvent, { type: "message.edit" }>;
    const result = await applyMessageEdit(deps, event);
    if (result.applied) {
      publishRealtimeNotification(channel, { type: "message.updated", tenantId: event.tenantId, workspaceId: event.workspaceId, conversationId: result.conversationId });
    }
  }, metrics);

  // 3) OutboxSenderConsumer — drena o envio outbound enfileirado pela API (`inbox.route.ts`).
  // `onDeadLetter` marca a mensagem como `failed` no Postgres quando a escada de retry se esgota
  // (ou o erro é permanente) — sem isso ela ficava `queued` para sempre, mesmo já morta na DLQ.
  await consumeQueue(
    channel,
    INBOX_QUEUES.outgoing,
    async (content) => {
      const payload = JSON.parse(content.toString("utf8")) as { messageId: string };
      const message = await processOutboundMessage(deps, { messageId: payload.messageId });
      if (message) {
        publishRealtimeNotification(channel, { type: "message.updated", tenantId: message.tenantId, workspaceId: message.workspaceId, conversationId: message.conversationId });
        // Radar — uma resposta efetivamente enviada zera os sinais de espera de um alerta já
        // existente (nunca cria alerta, nunca dispara IA).
        if (radarDeps && message.status === "sent") {
          const radar = radarDeps;
          runRadarSerialized(message.conversationId, () =>
            evaluateRadarForMessage(radar, { tenantId: message.tenantId, workspaceId: message.workspaceId, conversationId: message.conversationId, messageId: message.id, direction: "outbound" }),
          );
        }
      }
    },
    metrics,
    async (content) => {
      const payload = JSON.parse(content.toString("utf8")) as { messageId: string };
      const message = await deps.messageRepository.getById(payload.messageId);
      if (message && message.status !== "sent" && message.status !== "failed") {
        await deps.messageRepository.markFailed(payload.messageId, { lastError: message.lastError ?? "Excedeu a escada de retry.", failedAt: new Date().toISOString(), failureCategory: message.failureCategory ?? "transient" });
      }
    },
  );

  // Fase 10 — só agora, com os 4 consumers de pé, o worker está genuinamente "running" (não só
  // "processo vivo, ainda conectando"). `GET /status` reflete isso a partir daqui.
  workerStatus.consumersRunning = true;
  workerStatus.status = "running";

  // Fase 6 — monitor de saúde periódico (nunca reconecta ativamente, só reconcilia
  // `connectionHealth`/`lastConnectionError` — ver `reconcileConnectionsHealth`) e heartbeat de
  // liveness (arquivo tocado a cada tick — ver `scripts/inbox-worker-healthcheck.mjs`). Guarda
  // `running` evita ticks sobrepostos caso uma rodada demore mais que o intervalo.
  let healthTickRunning = false;
  const healthTimer = setInterval(() => {
    if (healthTickRunning) return;
    healthTickRunning = true;
    reconcileConnectionsHealth(deps)
      .then(({ checked, unhealthy }) => {
        if (unhealthy > 0) console.warn(`[inbox-worker] monitor de saúde: ${unhealthy}/${checked} conexão(ões) com problema.`);
      })
      .catch((error) => console.error("[inbox-worker] monitor de saúde falhou:", error instanceof Error ? error.message : error))
      .finally(() => {
        healthTickRunning = false;
      });
  }, config.resilience.healthCheckIntervalMs);
  healthTimer.unref();

  touchHeartbeatFile(config.resilience.heartbeatFile);
  const heartbeatTimer = setInterval(() => touchHeartbeatFile(config.resilience.heartbeatFile), config.resilience.heartbeatIntervalMs);
  heartbeatTimer.unref();

  // Correção de bug real (homologação de runtime) — reconcilia mensagens outbound `queued` que
  // nunca foram confirmadas publicadas no broker (ver `reconcileOrphanedOutboundMessages`). Roda
  // uma vez IMEDIATAMENTE no boot (nunca depende só do primeiro tick futuro — seção 11 do pedido:
  // órfãs de uma outage anterior precisam ser recuperadas assim que o worker sobe de novo) e
  // depois no intervalo configurado. Mesma guarda `running` do monitor de saúde acima.
  let reconcileTickRunning = false;
  const runOutboundReconciliation = (): void => {
    if (reconcileTickRunning) return;
    reconcileTickRunning = true;
    reconcileOrphanedOutboundMessages(deps, { gracePeriodMs: config.resilience.outboundReconcileGracePeriodMs })
      .then(({ reconciled, failed }) => {
        if (reconciled > 0 || failed > 0) console.log(`[inbox-worker] reconciliação outbound: ${reconciled} republicada(s), ${failed} falha(s).`);
      })
      .catch((error) => console.error("[inbox-worker] reconciliação outbound falhou:", error instanceof Error ? error.message : error))
      .finally(() => {
        reconcileTickRunning = false;
      });
  };
  runOutboundReconciliation();
  const reconcileTimer = setInterval(runOutboundReconciliation, config.resilience.outboundReconcileIntervalMs);
  reconcileTimer.unref();

  let scheduledDispatchRunning = false;
  const runScheduledDispatch = (): void => {
    if (scheduledDispatchRunning) return;
    scheduledDispatchRunning = true;
    dispatchDueScheduledMessages(deps)
      .then(({ dispatched, failed }) => {
        if (dispatched > 0 || failed > 0) console.log(`[inbox-worker] mensagens agendadas: ${dispatched} liberada(s), ${failed} falha(s).`);
      })
      .catch((error) => console.error("[inbox-worker] despacho de mensagens agendadas falhou:", error instanceof Error ? error.message : error))
      .finally(() => {
        scheduledDispatchRunning = false;
      });
  };
  runScheduledDispatch();
  const scheduledDispatchTimer = setInterval(runScheduledDispatch, config.resilience.scheduledMessageIntervalMs);
  scheduledDispatchTimer.unref();

  // Bloco "réplica de identidade" (Fase 4) — dois workers novos, só ativos com Postgres real
  // (`repositories.pool`): em memória (dev/teste), ambos ficam ausentes — sem erro, sem timer.
  let identityMergeTimer: ReturnType<typeof setInterval> | undefined;
  let identityReconcileTimer: ReturnType<typeof setInterval> | undefined;
  let avatarReconcileTimer: ReturnType<typeof setInterval> | undefined;
  let mediaRetryTimer: ReturnType<typeof setInterval> | undefined;
  if (repositories.pool) {
    const pool = repositories.pool;

    // `lastMergeScanAt` começa "no passado" (10 anos) pra pegar QUALQUER link já persistido no
    // primeiro tick após o boot (inclusive o backlog de links criados antes deste deploy) — depois
    // avança pra "agora" a cada tick, revarrendo só o que mudou desde a última rodada (mesmo
    // racional do `outboundReconcileGracePeriodMs`, nunca revarre o dataset inteiro a cada ciclo).
    let lastMergeScanAt = new Date(0).toISOString();
    let mergeScanRunning = false;
    const runIdentityMergeScan = (): void => {
      if (mergeScanRunning) return;
      mergeScanRunning = true;
      const sinceIso = lastMergeScanAt;
      const tickStartedAt = new Date().toISOString();
      reconcileMergeableIdentities(pool, { sinceIso })
        .then(({ scanned, contactsMerged, conversationsMerged, affectedConversations }) => {
          lastMergeScanAt = tickStartedAt;
          if (contactsMerged > 0 || conversationsMerged > 0) {
            console.log(`[inbox-worker] reconciliação de identidade: ${scanned} link(s) revisado(s), ${contactsMerged} contato(s) fundido(s), ${conversationsMerged} conversa(s) fundida(s).`);
          }
          // Quem estava com a conversa PERDEDORA aberta na tela no exato momento do merge nunca
          // seria avisado sem isto — a próxima ação nela já resolve certo (ver
          // `mustConversationBelongToTenantAndWorkspace`), mas sem notificação a tela só atualiza
          // no próximo reload/poll manual.
          for (const { tenantId, workspaceId, conversationId } of affectedConversations) {
            publishRealtimeNotification(channel, { type: "message.updated", tenantId, workspaceId, conversationId });
          }
        })
        .catch((error) => console.error("[inbox-worker] scan de merge de identidade falhou:", error instanceof Error ? error.message : error))
        .finally(() => {
          mergeScanRunning = false;
        });
    };
    runIdentityMergeScan();
    identityMergeTimer = setInterval(runIdentityMergeScan, config.resilience.identityMergeScanIntervalMs);
    identityMergeTimer.unref();

    let lidReconcileRunning = false;
    const runLidReconciliation = (): void => {
      if (lidReconcileRunning) return;
      lidReconcileRunning = true;
      reconcileUnresolvedLidContacts(pool, {})
        .then(({ scanned, resolved }) => {
          if (resolved > 0) console.log(`[inbox-worker] reconciliação de contatos LID: ${resolved}/${scanned} contato(s) completado(s) com telefone resolvido.`);
        })
        .catch((error) => console.error("[inbox-worker] reconciliação de contatos LID falhou:", error instanceof Error ? error.message : error))
        .finally(() => {
          lidReconcileRunning = false;
        });
    };
    runLidReconciliation();
    identityReconcileTimer = setInterval(runLidReconciliation, config.resilience.identityReconcileIntervalMs);
    identityReconcileTimer.unref();

    // Bloco "fotos de grupo/contato" — achado ao vivo em produção logo após o deploy da feature de
    // avatares: sem isto, contato/grupo criado ANTES deste deploy só ganharia foto quando uma
    // mensagem nova chegasse (poderia levar dias). Roda imediatamente no boot, mesmo racional dos
    // outros reconciliadores acima.
    let avatarReconcileRunning = false;
    const runAvatarReconciliation = (): void => {
      if (avatarReconcileRunning) return;
      avatarReconcileRunning = true;
      Promise.all([
        reconcilePendingContactPictures(pool, provider, deps.inboxMediaStorage),
        reconcilePendingGroupPictures(pool, provider, deps.inboxMediaStorage),
      ])
        .then(([contacts, groups]) => {
          if (contacts.synced > 0 || groups.synced > 0) {
            console.log(`[inbox-worker] reconciliação de fotos: ${contacts.synced}/${contacts.scanned} contato(s), ${groups.synced}/${groups.scanned} grupo(s).`);
          }
        })
        .catch((error) => console.error("[inbox-worker] reconciliação de fotos falhou:", error instanceof Error ? error.message : error))
        .finally(() => {
          avatarReconcileRunning = false;
        });
    };
    runAvatarReconciliation();
    avatarReconcileTimer = setInterval(runAvatarReconciliation, config.resilience.avatarReconcileIntervalMs);
    avatarReconcileTimer.unref();

    // Bloco "retry de mídia" — achado ao vivo em produção (relatado pelo usuário: mensagens "só
    // informação de mídia recebida e que não carregou"): sem isto, uma falha transitória no
    // download (rede instável, WuzAPI reiniciando no meio) nunca era tentada de novo.
    let mediaRetryRunning = false;
    const runMediaRetry = (): void => {
      if (mediaRetryRunning) return;
      mediaRetryRunning = true;
      reconcilePendingMediaDownloads(pool, provider, deps.inboxMediaStorage)
        .then(({ scanned, synced }) => {
          if (synced > 0) console.log(`[inbox-worker] retry de mídia: ${synced}/${scanned} mensagem(ns) baixada(s) com sucesso.`);
        })
        .catch((error) => console.error("[inbox-worker] retry de mídia falhou:", error instanceof Error ? error.message : error))
        .finally(() => {
          mediaRetryRunning = false;
        });
    };
    runMediaRetry();
    mediaRetryTimer = setInterval(runMediaRetry, config.resilience.mediaRetryIntervalMs);
    mediaRetryTimer.unref();
  }

  // Graceful shutdown (Fase 1/6): para de consumir, espera o que já estava em voo terminar (com
  // um teto de tempo — nunca trava o shutdown para sempre por um handler pendurado), fecha
  // RabbitMQ/pool. Fase 6 corrige um gap real encontrado na auditoria: `channel.close()` sozinho
  // NUNCA esperava handlers em voo de verdade — agora espera `inFlightHandlers` zerar.
  const shutdown = async () => {
    console.log("[inbox-worker] encerrando — aguardando processamento em voo...");
    clearInterval(healthTimer);
    clearInterval(heartbeatTimer);
    clearInterval(reconcileTimer);
    clearInterval(scheduledDispatchTimer);
    if (identityMergeTimer) clearInterval(identityMergeTimer);
    if (identityReconcileTimer) clearInterval(identityReconcileTimer);
    if (avatarReconcileTimer) clearInterval(avatarReconcileTimer);
    if (mediaRetryTimer) clearInterval(mediaRetryTimer);
    // Remove os listeners de 'error'/'close' ANTES de fechar de propósito — sem isso, o
    // `connection.close()" abaixo dispara o handler de "queda inesperada" (achado ao vivo acima)
    // e o processo sairia com código 1 mesmo num shutdown limpo, pedido por SIGTERM/SIGINT.
    connection.removeAllListeners("error");
    connection.removeAllListeners("close");

    const drainDeadline = Date.now() + config.resilience.shutdownDrainTimeoutMs;
    while (inFlightHandlers > 0 && Date.now() < drainDeadline) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (inFlightHandlers > 0) {
      console.warn(`[inbox-worker] shutdown: ${inFlightHandlers} handler(es) ainda em voo após ${config.resilience.shutdownDrainTimeoutMs}ms — fechando mesmo assim.`);
    }

    try {
      await channel.close();
      await connection.close();
      if (repositories.pool) await repositories.pool.end();
      if (metricsServer) await new Promise((resolve) => metricsServer!.close(() => resolve(undefined)));
    } finally {
      process.exit(0);
    }
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((error) => {
  console.error("[inbox-worker] falha fatal no boot:", error);
  process.exitCode = 1;
});
