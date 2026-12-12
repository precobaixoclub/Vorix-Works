import type { FastifyInstance } from "fastify";
import type { VeraService } from "../../../../application/vera/vera-service.js";
import { NotImplementedError, ValidationError } from "../../http/app-error.js";
import { requirePermission, requirePlatformAdmin, requirePrincipal } from "../../http/require-principal.js";
import { loadVeraUsageReport } from "../../../../infrastructure/vera/vera-usage-report.js";
import { successEnvelope } from "../../http/response-envelope.js";

/**
 * Vera — vínculo SEGURO do WhatsApp do usuário (gerado só na sessão autenticada do painel; o código é enviado do próprio
 * telefone ao número central) e leitura de consumo/auditoria. A Vera desligada devolve 501 sem expor nada.
 */
export type VeraRoutesDeps = { service?: VeraService; pool?: { query: (sql: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> } };

const LINK_BODY = { type: "object", additionalProperties: false, required: ["phone"], properties: { phone: { type: "string", minLength: 8, maxLength: 40 } } } as const;
const USAGE_QUERY = { type: "object", additionalProperties: false, properties: { from: { type: "string", maxLength: 40 }, to: { type: "string", maxLength: 40 }, tenantId: { type: "string", maxLength: 120 }, workspaceId: { type: "string", maxLength: 120 }, userId: { type: "string", maxLength: 120 } } } as const;
const ID_PARAMS = { type: "object", required: ["id"], properties: { id: { type: "string", minLength: 1, maxLength: 120 } } } as const;

export async function registerVeraRoutes(app: FastifyInstance, deps: VeraRoutesDeps): Promise<void> {
  const service = () => {
    if (!deps.service) throw new NotImplementedError("A assistente Vera não está ativa neste ambiente.");
    return deps.service;
  };

  /** Para o painel: a Vera está ativa? Em que fase? Para qual número central o código deve ser enviado? */
  app.get("/vera/availability", async (request) => {
    const principal = requirePrincipal(request);
    const vera = service();
    // Homologação: quem não está liberado nem vê a Vera no painel.
    if (!vera.isUserAllowed(principal.userId)) return successEnvelope({ active: false, mode: vera.config.mode, centralNumbers: [], restrictedToAllowedPhones: true });
    const ids = [...vera.config.connectionIds];
    const rows = deps.pool && ids.length ? (await deps.pool.query("select phone_number from messaging_connections where id = any($1) and phone_number is not null", [ids])).rows : [];
    return successEnvelope({ active: true, mode: vera.config.mode, centralNumbers: rows.map((row) => String(row.phone_number)), restrictedToAllowedPhones: vera.config.allowedPhones.length > 0 });
  });

  app.post("/vera/phone-links", { schema: { body: LINK_BODY } }, async (request, reply) => {
    const principal = requirePrincipal(request);
    const { phone } = request.body as { phone: string };
    try {
      const link = await service().createPhoneLink({ userId: principal.userId, phone });
      return reply.status(201).send(successEnvelope({ ...link, instructions: `Envie a mensagem "${link.code}" do WhatsApp ${link.phone} para o número da Vorix em até 15 minutos.` }));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const match = /^(VERA_[A-Z_]+):\s*(.*)$/.exec(message);
      if (match) throw new ValidationError(match[2]!, { code: match[1] });
      throw error;
    }
  });

  app.get("/vera/phone-links", async (request) => {
    const principal = requirePrincipal(request);
    return successEnvelope({ links: await service().listPhoneLinks(principal.userId) });
  });

  app.delete("/vera/phone-links/:id", { schema: { params: ID_PARAMS } }, async (request) => {
    const principal = requirePrincipal(request);
    const revoked = await service().revokePhoneLink({ userId: principal.userId, id: (request.params as { id: string }).id });
    return successEnvelope({ revoked });
  });

  /** Consumo da Vera da conta (tokens, custo equivalente, cobrado quando mensurável), por empresa, operação e modelo. */
  app.get("/vera/usage", async (request) => {
    const principal = requirePermission(request, "audit:read");
    if (!deps.pool) throw new NotImplementedError("Consumo indisponível sem banco.");
    service();
    const query = request.query as { from?: string; to?: string };
    const until = query.to ? new Date(query.to) : new Date();
    const since = query.from ? new Date(query.from) : new Date(until.getTime() - 30 * 86_400_000);
    if (Number.isNaN(since.getTime()) || Number.isNaN(until.getTime())) throw new ValidationError("Período inválido.");
    const { rows } = await deps.pool.query(`select workspace_id, operation, model, count(*)::int as calls, coalesce(sum(input_tokens),0)::float as input_tokens, coalesce(sum(cached_input_tokens),0)::float as cached_input_tokens,
      coalesce(sum(output_tokens),0)::float as output_tokens, coalesce(sum(reasoning_tokens),0)::float as reasoning_tokens, sum(equivalent_usd)::float as equivalent_usd, sum(charged_usd)::float as charged_usd, avg(latency_ms)::int as avg_latency_ms
      from vera_usage where tenant_id=$1 and created_at >= $2 and created_at < $3 group by workspace_id, operation, model order by workspace_id, operation`, [principal.tenantId, since.toISOString(), until.toISOString()]);
    return successEnvelope({ from: since.toISOString(), to: until.toISOString(), rows, note: "equivalent_usd = calculado pela tabela oficial de preço; charged_usd fica vazio quando o provedor não informa o valor cobrado." });
  });

  /**
   * Painel de consumo da Vera (administração da plataforma): por período, interação, usuário, empresa, modelo e mídia;
   * tokens, cache, chamadas, tempo, limites e saldo. Só números — nenhum conteúdo de conversa. Só a Vera (os motores de
   * produção de publicidade têm painel próprio).
   */
  app.get("/admin/vera/usage", { schema: { querystring: USAGE_QUERY } }, async (request) => {
    requirePlatformAdmin(request);
    if (!deps.pool) throw new NotImplementedError("Consumo indisponível sem banco.");
    const vera = service();
    const query = request.query as { from?: string; to?: string; tenantId?: string; workspaceId?: string; userId?: string };
    const to = query.to ? new Date(query.to) : new Date(Date.now() + 60_000);
    const from = query.from ? new Date(query.from) : new Date(to.getTime() - 30 * 86_400_000);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) throw new ValidationError("Período inválido.");
    const report = await loadVeraUsageReport(deps.pool, { from, to, ...(query.tenantId ? { tenantId: query.tenantId } : {}), ...(query.workspaceId ? { workspaceId: query.workspaceId } : {}), ...(query.userId ? { userId: query.userId } : {}) }, {
      model: vera.modelName(), ...(vera.config.totalUsd !== undefined ? { totalUsd: vera.config.totalUsd } : {}), dailyUsdPerUser: vera.config.dailyUsdPerUser,
      dailyUsdPerWorkspace: vera.config.dailyUsdPerWorkspace, dailyUsdPlatform: vera.config.dailyUsdPlatform, maxTurnsPerHour: vera.config.maxTurnsPerHour,
    });
    return successEnvelope({ report });
  });

  /** Auditoria das ações da Vera nas empresas da conta. */
  app.get("/vera/actions", async (request) => {
    const principal = requirePermission(request, "audit:read");
    if (!deps.pool) throw new NotImplementedError("Auditoria indisponível sem banco.");
    service();
    const { workspaceId, limit } = request.query as { workspaceId?: string; limit?: string };
    const { rows } = await deps.pool.query(`select id, created_at, user_id, workspace_id, tool, status, error, latency_ms from vera_actions where tenant_id=$1 and ($2::text is null or workspace_id=$2) order by created_at desc limit $3`, [principal.tenantId, workspaceId ?? null, Math.min(200, Math.max(1, Number(limit ?? 50) || 50))]);
    return successEnvelope({ actions: rows });
  });
}
