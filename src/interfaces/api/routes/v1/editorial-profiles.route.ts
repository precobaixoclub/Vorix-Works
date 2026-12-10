import type { FastifyInstance } from "fastify";
import {
  changeProfileStatus,
  createProfileVersion,
  listProductionProfiles,
  type EditorialProfilesDeps,
} from "../../../../application/platform-admin/editorial-profiles.usecases.js";
import { PROFILE_STATUSES, type ProductionProfileStatus } from "../../../../domain/editorial/production-profile.js";
import { ConflictError, NotFoundError, ValidationError } from "../../http/app-error.js";
import { requirePlatformAdmin } from "../../http/require-principal.js";
import { successEnvelope } from "../../http/response-envelope.js";

// Formato só por cima: o conteúdo do config é validado pelo domínio (validateProfileConfig), nunca aqui.
const CREATE_BODY_SCHEMA = {
  type: "object",
  required: ["workspaceId", "profileKey", "name", "config"],
  additionalProperties: false,
  properties: {
    workspaceId: { type: "string", minLength: 1, maxLength: 120 },
    profileKey: { type: "string", minLength: 1, maxLength: 60 },
    name: { type: "string", minLength: 1, maxLength: 120 },
    config: { type: "object" },
    notes: { type: ["string", "null"], maxLength: 2000 },
  },
} as const;
const STATUS_BODY_SCHEMA = {
  type: "object",
  required: ["status"],
  additionalProperties: false,
  properties: { status: { type: "string", enum: [...PROFILE_STATUSES] }, confirmCharges: { type: "boolean" } },
} as const;
const ID_PARAMS_SCHEMA = { type: "object", required: ["id"], properties: { id: { type: "string", minLength: 1, maxLength: 120 } } } as const;

function translate(error: unknown): never {
  const match = error instanceof Error ? /^(EDITORIAL_AI_[A-Z_]+):\s*/.exec(error.message) : null;
  if (!match) throw error;
  const message = (error as Error).message.slice(match[0].length);
  const details = { reason: match[1] };
  if (match[1] === "EDITORIAL_AI_PROFILE_NOT_FOUND") throw new NotFoundError(message, details);
  if (match[1] === "EDITORIAL_AI_PROFILE_CONFLICT") throw new ConflictError(message, details);
  throw new ValidationError(message, details);
}

/**
 * Perfis de produção do motor criativo (10/12/2026, migração 0221): versões por empresa, sombra/ativação/aposentadoria
 * e histórico. Só administrador da plataforma. Não há rota de edição de uma versão gravada — editar = nova versão.
 */
export async function registerEditorialProfileRoutes(app: FastifyInstance, deps: EditorialProfilesDeps): Promise<void> {
  app.get("/admin/editorial-ai/profiles", async (request) => {
    requirePlatformAdmin(request);
    return successEnvelope({ workspaces: await listProductionProfiles(deps) }, request.id);
  });

  app.post<{ Body: { workspaceId: string; profileKey: string; name: string; config: Record<string, unknown>; notes?: string | null } }>(
    "/admin/editorial-ai/profiles",
    { schema: { body: CREATE_BODY_SCHEMA } },
    async (request, reply) => {
      const principal = requirePlatformAdmin(request);
      const profile = await createProfileVersion(deps, { ...request.body, actor: principal.userId }).catch(translate);
      reply.code(201);
      return successEnvelope({ profile }, request.id);
    },
  );

  app.post<{ Params: { id: string }; Body: { status: ProductionProfileStatus; confirmCharges?: boolean } }>(
    "/admin/editorial-ai/profiles/:id/status",
    { schema: { params: ID_PARAMS_SCHEMA, body: STATUS_BODY_SCHEMA } },
    async (request) => {
      const principal = requirePlatformAdmin(request);
      const profile = await changeProfileStatus(deps, { id: request.params.id, status: request.body.status, confirmCharges: request.body.confirmCharges, actor: principal.userId }).catch(translate);
      return successEnvelope({ profile }, request.id);
    },
  );
}
