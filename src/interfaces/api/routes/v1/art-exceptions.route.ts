import type { FastifyInstance } from "fastify";
import { ART_EXCEPTION_REASON_MAX, ART_EXCEPTION_STATUSES, decideArtException, listArtExceptions, type ArtExceptionDecision, type ArtExceptionDeps, type ArtExceptionStatus } from "../../../../application/approvals/art-exceptions.js";
import { ConflictError, NotFoundError, ValidationError } from "../../http/app-error.js";
import { requirePermission } from "../../http/require-principal.js";
import { successEnvelope } from "../../http/response-envelope.js";

const LIST_QUERY = { type: "object", required: ["workspaceId"], additionalProperties: false, properties: {
  workspaceId: { type: "string", minLength: 1, maxLength: 120 }, status: { type: "string", enum: [...ART_EXCEPTION_STATUSES, "all"] },
} } as const;
const ID_PARAMS = { type: "object", required: ["id"], properties: { id: { type: "string", minLength: 1, maxLength: 120 } } } as const;
const DECISION_BODY = { type: "object", required: ["workspaceId", "decision", "reason"], additionalProperties: false, properties: {
  workspaceId: { type: "string", minLength: 1, maxLength: 120 }, decision: { type: "string", enum: ["authorize", "decline"] }, reason: { type: "string", minLength: 1, maxLength: ART_EXCEPTION_REASON_MAX },
} } as const;

function translate(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  const match = /^(ART_EXCEPTION_[A-Z_]+):\s*(.*)$/.exec(message);
  if (match?.[1] === "ART_EXCEPTION_NOT_FOUND") throw new NotFoundError(match[2]);
  if (match?.[1] === "ART_EXCEPTION_ALREADY_DECIDED") throw new ConflictError(match[2]);
  if (match) throw new ValidationError(match[2], { code: match[1] });
  throw error;
}

/**
 * Autorização artística excepcional (10/12/2026). Ler e decidir exige a permissão de APROVAR PUBLICAÇÕES; a empresa
 * (workspaceId) passa pelo guarda de tenant e pelo acesso por pessoa (workspace-tenant-guard.ts) — empresa de outra conta
 * ou fora do acesso da pessoa responde como inexistente. Decidir não publica nada.
 */
export async function registerArtExceptionRoutes(app: FastifyInstance, deps: ArtExceptionDeps): Promise<void> {
  app.get<{ Querystring: { workspaceId: string; status?: ArtExceptionStatus | "all" } }>("/editorial/art-exceptions", { schema: { querystring: LIST_QUERY } }, async (request) => {
    const principal = requirePermission(request, "publication:approve");
    const items = await listArtExceptions(deps, { tenantId: principal.tenantId, workspaceId: request.query.workspaceId, status: request.query.status ?? "all" });
    return successEnvelope({ items }, request.id);
  });

  app.post<{ Params: { id: string }; Body: { workspaceId: string; decision: ArtExceptionDecision; reason: string } }>("/editorial/art-exceptions/:id/decision", { schema: { params: ID_PARAMS, body: DECISION_BODY } }, async (request) => {
    const principal = requirePermission(request, "publication:approve");
    const item = await decideArtException(deps, { tenantId: principal.tenantId, workspaceId: request.body.workspaceId, id: request.params.id, decision: request.body.decision, reason: request.body.reason, userId: principal.userId }).catch(translate);
    return successEnvelope({ item }, request.id);
  });
}
