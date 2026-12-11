import type { FastifyInstance } from "fastify";
import {
  getEditorialAiOverview,
  getEditorialAiSpend,
  getEditorialAiUsage,
  getEditorialAuthEvents,
  recheckEditorialOpenAiKey,
  setEditorialOpenAiKey,
  updateEditorialAiSettings,
  type EditorialAiAdminDeps,
} from "../../../../application/platform-admin/editorial-ai-admin.usecases.js";
import { EDITORIAL_IMAGE_MODELS, EDITORIAL_IMAGE_QUALITIES, EDITORIAL_PROVIDER_IDS } from "../../../../application/ports/editorial-ai-repository.port.js";
import { ValidationError } from "../../http/app-error.js";
import { requirePlatformAdmin } from "../../http/require-principal.js";
import { successEnvelope } from "../../http/response-envelope.js";

const KEY_BODY_SCHEMA = { type: "object", required: ["apiKey"], additionalProperties: false, properties: { apiKey: { type: "string", maxLength: 400 } } } as const;
const SETTINGS_BODY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    apiContingencyEnabled: { type: "boolean" },
    apiImagesEnabled: { type: "boolean" },
    imageModel: { type: "string", enum: [...EDITORIAL_IMAGE_MODELS] },
    imageQuality: { type: "string", enum: [...EDITORIAL_IMAGE_QUALITIES] },
    providerPriority: { type: "array", minItems: 3, maxItems: 3, items: { type: "string", enum: [...EDITORIAL_PROVIDER_IDS] } },
    limits: {
      type: "object",
      additionalProperties: false,
      properties: {
        runUsd: { type: "number", minimum: 0, maximum: 10000 }, dayUsd: { type: "number", minimum: 0, maximum: 10000 }, monthUsd: { type: "number", minimum: 0, maximum: 10000 },
        // Acesso híbrido (10/12/2026, migração 0222): limite mensal por provedor.
        openaiMonthUsd: { type: "number", minimum: 0, maximum: 10000 }, anthropicMonthUsd: { type: "number", minimum: 0, maximum: 10000 },
      },
    },
  },
} as const;
const PERIOD_QUERY_SCHEMA = { type: "object", additionalProperties: false, properties: { periodStart: { type: "string" }, periodEnd: { type: "string" } } } as const;
const USAGE_QUERY_SCHEMA = { type: "object", additionalProperties: false, properties: { periodStart: { type: "string" }, periodEnd: { type: "string" }, workspaceId: { type: "string", maxLength: 120 } } } as const;

function translate(error: unknown): never {
  if (error instanceof Error && /^EDITORIAL_AI_[A-Z_]+:/.test(error.message)) throw new ValidationError(error.message.replace(/^EDITORIAL_AI_[A-Z_]+:\s*/, ""));
  throw error;
}

/**
 * Painel "Provedores do motor criativo" (08/12/2026): chave da API da OpenAI do motor (só máscara), contingência,
 * prioridade, limites financeiros, estado em uso e consumo. Só administrador da plataforma. A chave nunca é devolvida.
 */
export async function registerEditorialAiRoutes(app: FastifyInstance, deps: EditorialAiAdminDeps): Promise<void> {
  app.get("/admin/editorial-ai", async (request) => {
    requirePlatformAdmin(request);
    return successEnvelope({ settings: await getEditorialAiOverview(deps) }, request.id);
  });

  app.put<{ Body: { apiKey: string } }>("/admin/editorial-ai/openai-key", { schema: { body: KEY_BODY_SCHEMA } }, async (request) => {
    const principal = requirePlatformAdmin(request);
    const settings = await setEditorialOpenAiKey(deps, { apiKey: request.body.apiKey, actor: principal.userId }).catch(translate);
    return successEnvelope({ settings }, request.id);
  });

  app.post("/admin/editorial-ai/openai-key/check", async (request) => {
    const principal = requirePlatformAdmin(request);
    return successEnvelope({ settings: await recheckEditorialOpenAiKey(deps, principal.userId) }, request.id);
  });

  app.patch<{ Body: { apiContingencyEnabled?: boolean; apiImagesEnabled?: boolean; imageModel?: string; imageQuality?: string; providerPriority?: string[]; limits?: { runUsd?: number; dayUsd?: number; monthUsd?: number; openaiMonthUsd?: number; anthropicMonthUsd?: number } } }>(
    "/admin/editorial-ai/settings",
    { schema: { body: SETTINGS_BODY_SCHEMA } },
    async (request) => {
      const principal = requirePlatformAdmin(request);
      const settings = await updateEditorialAiSettings(deps, request.body, principal.userId).catch(translate);
      return successEnvelope({ settings }, request.id);
    },
  );

  app.get<{ Querystring: { periodStart?: string; periodEnd?: string } }>("/admin/editorial-ai/spend", { schema: { querystring: PERIOD_QUERY_SCHEMA } }, async (request) => {
    requirePlatformAdmin(request);
    const spend = await getEditorialAiSpend(deps, { start: request.query.periodStart, end: request.query.periodEnd }).catch(translate);
    return successEnvelope({ spend }, request.id);
  });

  // Registro unificado de consumo (migração 0220): uma linha por chamada de IA do motor; cobrado × equivalente separados.
  app.get<{ Querystring: { periodStart?: string; periodEnd?: string; workspaceId?: string } }>("/admin/editorial-ai/usage", { schema: { querystring: USAGE_QUERY_SCHEMA } }, async (request) => {
    requirePlatformAdmin(request);
    const usage = await getEditorialAiUsage(deps, { start: request.query.periodStart, end: request.query.periodEnd, workspaceId: request.query.workspaceId }).catch(translate);
    return successEnvelope({ usage }, request.id);
  });

  // Alternâncias e bloqueios (10/12/2026, migração 0222): assinatura ↔ API do modo híbrido e chamadas pagas bloqueadas.
  app.get("/admin/editorial-ai/auth-events", async (request) => {
    requirePlatformAdmin(request);
    return successEnvelope({ events: await getEditorialAuthEvents(deps) }, request.id);
  });
}
