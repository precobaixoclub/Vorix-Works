import type { Pool } from "pg";
import type { WhatsappApprovalRepositoryPort } from "../../application/approvals/whatsapp-approval-service.js";
import type { AssetLibraryRepositoryPort } from "../../application/ports/asset-library-repository.port.js";
import type { EditorialIdeaRepositoryPort } from "../../application/ports/editorial-idea-repository.port.js";
import type { MessagingConnectionRepositoryPort } from "../../application/ports/messaging-connection-repository.port.js";
import type { MessagingProvider } from "../../application/ports/messaging-provider.port.js";
import type { ObjectStoragePort } from "../../application/ports/object-storage.port.js";
import type { TenantMembershipRepositoryPort } from "../../application/ports/tenant-membership-repository.port.js";
import type { UserRepositoryPort } from "../../application/ports/user-repository.port.js";
import type { WorkspaceRepositoryPort } from "../../application/ports/workspace-repository.port.js";
import type { SocialPostService } from "../../application/social/social-post-service.js";
import type { VeraMarketingDeps } from "../../application/vera/tools/marketing-tools.js";
import { commercialSourcesFromEnv, VeraCommercialSources } from "./commercial-sources.js";
import { buildVeraIdentity } from "../../application/vera/vera-identity.js";
import type { VeraMessagingPort, VeraModelPort } from "../../application/vera/vera-ports.js";
import { VeraService } from "../../application/vera/vera-service.js";
import type { VeraRuntimeConfig } from "../../interfaces/api/config/vera-config.js";
import { AnthropicVeraModel } from "./anthropic-vera-model.js";
import { OpenAiResponsesVeraModel } from "./openai-responses-vera-model.js";
import { PostgresVeraRepository } from "./postgres-vera-repository.js";
import { VeraMediaTools } from "./vera-media-tools.js";

/** Envio e download pelo mesmo provedor de WhatsApp da Vorix (WuzAPI), resolvendo a sessão da conexão central. */
export function veraMessagingFrom(provider: MessagingProvider, connections: Pick<MessagingConnectionRepositoryPort, "getById">): VeraMessagingPort {
  const session = async (connectionId: string) => {
    const connection = await connections.getById(connectionId);
    if (!connection?.externalSessionId) throw new Error("conexão central do WhatsApp sem sessão ativa");
    return connection.externalSessionId;
  };
  return {
    async sendText({ connectionId, to, body }) {
      const sent = await provider.sendText({ externalSessionId: await session(connectionId), to, body });
      return { externalMessageId: sent.externalMessageId };
    },
    async downloadMedia({ connectionId, type, ref }) {
      if (!provider.downloadMedia) return undefined;
      return provider.downloadMedia({ externalSessionId: await session(connectionId), type, ref: { ...ref, url: ref.url ?? "" } });
    },
  };
}

export function buildVeraModels(config: VeraRuntimeConfig, keys: { openai: () => Promise<string | undefined>; anthropic: () => Promise<string | undefined> }): { model: VeraModelPort; vision: VeraModelPort; summary: VeraModelPort } {
  const make = (model: string): VeraModelPort => (config.provider === "anthropic"
    ? new AnthropicVeraModel({ model, getApiKey: keys.anthropic })
    : new OpenAiResponsesVeraModel({ model, getApiKey: keys.openai, ...(config.openaiBaseUrl ? { baseUrl: config.openaiBaseUrl } : {}) }));
  const model = make(config.model);
  return { model, vision: config.visionModel === config.model ? model : make(config.visionModel), summary: config.summaryModel === config.model ? model : make(config.summaryModel) };
}

export function buildVeraService(input: {
  config: VeraRuntimeConfig;
  pool: Pool;
  storage: ObjectStoragePort;
  messaging?: { provider: MessagingProvider; connections: Pick<MessagingConnectionRepositoryPort, "getById"> };
  identity: { users: Pick<UserRepositoryPort, "getById">; memberships: Pick<TenantMembershipRepositoryPort, "listByUser">; workspaces: Pick<WorkspaceRepositoryPort, "listByTenant">; tenantAllowed?: (tenantId: string) => Promise<boolean> };
  ideas: EditorialIdeaRepositoryPort;
  assets?: AssetLibraryRepositoryPort;
  brand?: VeraMarketingDeps["brand"];
  products?: VeraMarketingDeps["products"];
  posts?: Pick<SocialPostService, "composerOptions" | "create" | "get" | "calendar" | "publishNow" | "reschedule" | "cancel">;
  approvals?: Pick<WhatsappApprovalRepositoryPort, "listRecent" | "decideRequest">;
  keys: { openai: () => Promise<string | undefined>; anthropic: () => Promise<string | undefined> };
  ffmpegPath?: string;
  defaultTimezone?: string;
  log?: (message: string, extra?: Record<string, unknown>) => void;
}): VeraService {
  const models = buildVeraModels(input.config, input.keys);
  const pool = input.pool;
  return new VeraService({
    repository: new PostgresVeraRepository(pool),
    model: models.model, visionModel: models.vision, summaryModel: models.summary,
    media: new VeraMediaTools({ ...(input.ffmpegPath ? { ffmpegPath: input.ffmpegPath } : {}), transcription: { getApiKey: input.keys.openai, model: input.config.transcriptionModel, ...(input.config.openaiBaseUrl ? { baseUrl: input.config.openaiBaseUrl } : {}) } }),
    ...(input.messaging ? { messaging: veraMessagingFrom(input.messaging.provider, input.messaging.connections) } : {}),
    identity: buildVeraIdentity(input.identity),
    storage: input.storage,
    marketing: {
      ideas: input.ideas,
      ...(input.assets ? { assets: input.assets } : {}),
      ...(input.brand ? { brand: input.brand } : {}),
      ...(input.products ? { products: input.products } : {}),
      // Fontes comerciais reais por empresa (site da empresa, marketplaces conectados): só leitura.
      commercial: new VeraCommercialSources({ sources: commercialSourcesFromEnv(process.env.VERA_COMMERCIAL_SOURCES), query: (sql, values) => pool.query(sql, values), ...(input.log ? { log: input.log } : {}) }),
      ...(input.posts ? { posts: input.posts } : {}),
      ...(input.approvals ? { approvals: input.approvals } : {}),
      publicationOrigin: async ({ tenantId, workspaceId, postId }) => {
        const { rows: [row] } = await pool.query(`select source_artifacts->0->'payload' as payload from publication_plans where id=$1 and tenant_id=$2 and workspace_id=$3`, [postId, tenantId, workspaceId]);
        if (!row) return undefined;
        const payload = (row.payload ?? {}) as Record<string, unknown>;
        return { approvalOnly: payload.approvalOnly === true, ...(typeof payload.editorialIdeaId === "string" ? { ideaId: payload.editorialIdeaId } : {}) };
      },
      production: { workspaces: input.config.productionWorkspaces, maxPerDay: input.config.maxProductionPerDay, video: input.config.productionVideo },
    },
    config: {
      connectionIds: input.config.connectionIds,
      mode: input.config.mode,
      allowedPhones: input.config.allowedPhones,
      allowedUsers: input.config.allowedUsers,
      dailyUsdPerUser: input.config.dailyUsdPerUser,
      dailyUsdPerWorkspace: input.config.dailyUsdPerWorkspace,
      dailyUsdPlatform: input.config.dailyUsdPlatform,
      ...(input.config.totalUsd !== undefined ? { totalUsd: input.config.totalUsd } : {}),
      maxTurnsPerHour: input.config.maxTurnsPerHour,
      materialRetentionDays: input.config.materialRetentionDays,
      ...(input.defaultTimezone ? { defaultTimezone: input.defaultTimezone } : {}),
    },
    globalBudget: (spent) => checkGlobalOpenAiBudget(pool, spent),
    ...(input.log ? { log: input.log } : {}),
  });
}

/**
 * Limites financeiros GLOBAIS já existentes (painel do Motor Criativo, editorial_ai_settings): a chave oficial precisa
 * estar ativa e o gasto dos motores (editorial_ai_spend, mesma conta das janelas do piloto) + o da Vera não pode passar
 * dos tetos de dia, de mês e de mês da OpenAI. SÓ LEITURA: nada é lançado no orçamento dos motores.
 */
export async function checkGlobalOpenAiBudget(pool: Pick<Pool, "query">, spent: { veraUsdToday: number; veraUsdMonth: number }): Promise<{ ok: boolean; reason?: string }> {
  const { rows: [settings] } = await pool.query(`select key_status, limit_day_usd, limit_month_usd, limit_month_openai_usd from editorial_ai_settings where id='default'`);
  if (!settings) return { ok: false, reason: "configuração de limites da IA não encontrada" };
  if (settings.key_status !== "active") return { ok: false, reason: `chave da OpenAI no painel com estado "${settings.key_status}"` };
  const { rows: [engine] } = await pool.query(`select
      coalesce(sum(case when created_at >= date_trunc('day', now()) then (case when status='reserved' then estimate_usd else coalesce(cost_usd, estimate_usd) end) end), 0)::float as day,
      coalesce(sum(case when status='reserved' then estimate_usd else coalesce(cost_usd, estimate_usd) end), 0)::float as month,
      coalesce(sum(case when provider in ('codex','openai_images') then (case when status='reserved' then estimate_usd else coalesce(cost_usd, estimate_usd) end) end), 0)::float as month_openai
    from editorial_ai_spend where created_at >= date_trunc('month', now())`);
  const day = Number(engine?.day ?? 0) + spent.veraUsdToday;
  const month = Number(engine?.month ?? 0) + spent.veraUsdMonth;
  const monthOpenai = Number(engine?.month_openai ?? 0) + spent.veraUsdMonth;
  if (day >= Number(settings.limit_day_usd)) return { ok: false, reason: `teto diário global (US$ ${Number(settings.limit_day_usd).toFixed(2)}): motores + Vera = US$ ${day.toFixed(4)}` };
  if (month >= Number(settings.limit_month_usd)) return { ok: false, reason: `teto mensal global (US$ ${Number(settings.limit_month_usd).toFixed(2)}): motores + Vera = US$ ${month.toFixed(4)}` };
  if (settings.limit_month_openai_usd !== undefined && settings.limit_month_openai_usd !== null && monthOpenai >= Number(settings.limit_month_openai_usd)) return { ok: false, reason: `teto mensal da OpenAI (US$ ${Number(settings.limit_month_openai_usd).toFixed(2)}): motores + Vera = US$ ${monthOpenai.toFixed(4)}` };
  return { ok: true };
}
