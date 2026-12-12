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
      ...(input.posts ? { posts: input.posts } : {}),
      ...(input.approvals ? { approvals: input.approvals } : {}),
      publicationOrigin: async ({ tenantId, workspaceId, postId }) => {
        const { rows: [row] } = await pool.query(`select source_artifacts->0->'payload' as payload from publication_plans where id=$1 and tenant_id=$2 and workspace_id=$3`, [postId, tenantId, workspaceId]);
        if (!row) return undefined;
        const payload = (row.payload ?? {}) as Record<string, unknown>;
        return { approvalOnly: payload.approvalOnly === true, ...(typeof payload.editorialIdeaId === "string" ? { ideaId: payload.editorialIdeaId } : {}) };
      },
      production: { workspaces: input.config.productionWorkspaces, maxPerDay: input.config.maxProductionPerDay },
    },
    config: {
      connectionIds: input.config.connectionIds,
      dailyUsdPerUser: input.config.dailyUsdPerUser,
      maxTurnsPerHour: input.config.maxTurnsPerHour,
      materialRetentionDays: input.config.materialRetentionDays,
      ...(input.defaultTimezone ? { defaultTimezone: input.defaultTimezone } : {}),
    },
    ...(input.log ? { log: input.log } : {}),
  });
}
