import type { Pool } from "pg";
import { EDITORIAL_SPEND_PROVIDERS, type EditorialAiRepositoryPort, type EditorialAiSettings, type EditorialAuthEvent, type EditorialAuthEventKind, type EditorialImageModel, type EditorialImageQuality, type EditorialKeyStatus, type EditorialProviderId, type EditorialSpendGroup, type EditorialSpendSummary, type EditorialUsageGroup, type EditorialUsageRun, type EditorialUsageSummary } from "../../../application/ports/editorial-ai-repository.port.js";

type SettingsRow = {
  api_contingency_enabled: boolean; api_images_enabled: boolean | null; image_model: string | null; image_quality: string | null; provider_priority: string[]; limit_run_usd: string; limit_day_usd: string; limit_month_usd: string;
  limit_month_openai_usd: string; limit_month_anthropic_usd: string;
  key_status: string; key_masked: string | null; key_updated_at: Date | null; key_checked_at: Date | null; key_check_message: string | null;
  runtime: Record<string, unknown> | null; updated_at: Date | null; updated_by: string | null;
};

const iso = (value: Date | null) => (value ? value.toISOString() : undefined);

/**
 * Valor que uma linha de editorial_ai_spend ocupa nos limites — a MESMA conta das janelas do piloto
 * (scripts/editorial/codex-social-backend.mjs, aiWindows): reserva aberta = estimativa (pior caso); acertada = custo medido,
 * ou a estimativa quando o custo não veio.
 */
const SPEND_WINDOW_VALUE = "(case when status='reserved' then estimate_usd else coalesce(cost_usd, estimate_usd) end)";
const sqlList = (values: readonly string[]) => values.map((value) => `'${value}'`).join(", ");

/** Configuração e consumo do motor criativo (migração 0217). A chave NÃO passa por aqui — só o estado e a máscara. */
export class PostgresEditorialAiRepository implements EditorialAiRepositoryPort {
  constructor(private readonly pool: Pool) {}

  async getSettings(): Promise<EditorialAiSettings> {
    await this.pool.query("insert into editorial_ai_settings (id) values ('default') on conflict (id) do nothing");
    const { rows: [row] } = await this.pool.query<SettingsRow>("select * from editorial_ai_settings where id='default'");
    return {
      apiContingencyEnabled: row.api_contingency_enabled,
      apiImagesEnabled: row.api_images_enabled === true,
      imageModel: (row.image_model ?? "gpt-image-2.6-sunburst") as EditorialImageModel,
      imageQuality: (row.image_quality ?? "high") as EditorialImageQuality,
      providerPriority: row.provider_priority as EditorialProviderId[],
      limits: {
        runUsd: Number(row.limit_run_usd), dayUsd: Number(row.limit_day_usd), monthUsd: Number(row.limit_month_usd),
        openaiMonthUsd: Number(row.limit_month_openai_usd), anthropicMonthUsd: Number(row.limit_month_anthropic_usd),
      },
      key: { status: row.key_status as EditorialKeyStatus, masked: row.key_masked ?? undefined, updatedAt: iso(row.key_updated_at), checkedAt: iso(row.key_checked_at), checkMessage: row.key_check_message ?? undefined },
      runtime: row.runtime ?? {},
      updatedAt: iso(row.updated_at),
      updatedBy: row.updated_by ?? undefined,
    };
  }

  async updateSettings(patch: Partial<Pick<EditorialAiSettings, "apiContingencyEnabled" | "apiImagesEnabled" | "imageModel" | "imageQuality" | "providerPriority" | "limits">>, actor: string): Promise<EditorialAiSettings> {
    await this.getSettings();
    await this.pool.query(
      `update editorial_ai_settings set
         api_contingency_enabled = coalesce($1, api_contingency_enabled),
         provider_priority = coalesce($2, provider_priority),
         limit_run_usd = coalesce($3, limit_run_usd), limit_day_usd = coalesce($4, limit_day_usd), limit_month_usd = coalesce($5, limit_month_usd),
         api_images_enabled = coalesce($7, api_images_enabled),
         image_model = coalesce($8, image_model), image_quality = coalesce($9, image_quality),
         limit_month_openai_usd = coalesce($10, limit_month_openai_usd), limit_month_anthropic_usd = coalesce($11, limit_month_anthropic_usd),
         updated_at = now(), updated_by = $6
       where id='default'`,
      [patch.apiContingencyEnabled ?? null, patch.providerPriority ?? null, patch.limits?.runUsd ?? null, patch.limits?.dayUsd ?? null, patch.limits?.monthUsd ?? null, actor,
        patch.apiImagesEnabled ?? null, patch.imageModel ?? null, patch.imageQuality ?? null, patch.limits?.openaiMonthUsd ?? null, patch.limits?.anthropicMonthUsd ?? null],
    );
    return this.getSettings();
  }

  async setKeyState(state: { status: EditorialKeyStatus; masked?: string | null; checkMessage?: string | null; touchUpdated?: boolean; touchChecked?: boolean }, actor: string): Promise<void> {
    await this.getSettings();
    await this.pool.query(
      `update editorial_ai_settings set key_status=$1,
         key_masked = case when $2 then $3 else key_masked end,
         key_check_message = coalesce($4, key_check_message),
         key_updated_at = case when $5 then now() else key_updated_at end,
         key_checked_at = case when $6 then now() else key_checked_at end,
         updated_at = now(), updated_by = $7
       where id='default'`,
      [state.status, state.masked !== undefined, state.masked ?? null, state.checkMessage ?? null, Boolean(state.touchUpdated), Boolean(state.touchChecked), actor],
    );
  }

  async spendSummary(period: { start: Date; end: Date }): Promise<EditorialSpendSummary> {
    // Gasto = custo acertado; reserva aberta (chamada em andamento ou sem acerto) conta à parte. Resultado da peça:
    // decisão da aprovação quando a execução gerou um pedido; senão o desfecho registrado pelo piloto.
    const base = `from editorial_ai_spend s
      left join lateral (select q.decision from publication_approval_requests q where q.publication_id = s.outcome_publication_id order by q.created_at desc limit 1) d on true
      where s.created_at >= $1 and s.created_at < $2`;
    const group = async (expression: string): Promise<EditorialSpendGroup[]> => {
      const { rows } = await this.pool.query(
        `select ${expression} as key, count(*)::int as calls,
           coalesce(sum(case when s.status='settled' then s.cost_usd end), 0)::float as cost,
           coalesce(sum(case when s.status='reserved' then s.estimate_usd end), 0)::float as reserved,
           count(*) filter (where s.cost_basis like 'estimado%')::int as estimated
         ${base} group by 1 order by cost desc, calls desc limit 50`,
        [period.start, period.end],
      );
      return rows.map((row) => ({ key: String(row.key ?? "—"), calls: row.calls, costUsd: row.cost, reservedUsd: row.reserved, estimated: row.estimated }));
    };
    const outcome = `case when s.redo then 'refação'
      when d.decision = 'approve' then 'aprovada' when d.decision = 'reject' then 'reprovada'
      when s.outcome is not null then s.outcome else 'em andamento' end`;
    const [byWorkspace, byFormat, byModel, byStep, byOutcome, byAuthMode] = await Promise.all([
      group("coalesce((select w.name from workspaces w where w.id = s.workspace_id), s.workspace_id)"),
      group("s.format"), group("s.model"), group("s.step"), group(outcome), group("s.provider || ' · ' || s.auth_mode"),
    ]);
    const { rows: [totals] } = await this.pool.query(
      `select count(*)::int as calls,
         coalesce(sum(case when s.status='settled' then s.cost_usd end), 0)::float as settled,
         coalesce(sum(case when s.status='reserved' then s.estimate_usd end), 0)::float as reserved,
         count(*) filter (where s.cost_basis like 'estimado%')::int as estimated,
         coalesce(sum(case when s.status='settled' and s.experimental then s.cost_usd end), 0)::float as experimental
       ${base}`,
      [period.start, period.end],
    );
    const windowSum = async (since: string) => {
      const { rows: [row] } = await this.pool.query(
        `select coalesce(sum(case when status='settled' then cost_usd end), 0)::float as settled, coalesce(sum(case when status='reserved' then estimate_usd end), 0)::float as reserved
         from editorial_ai_spend where created_at >= ${since}`,
      );
      return { settledUsd: row.settled, openReservedUsd: row.reserved };
    };
    // ACESSO HÍBRIDO (10/12/2026): gasto do mês por provedor, com a conta dos limites (SPEND_WINDOW_VALUE).
    const { rows: [byProvider] } = await this.pool.query(
      `select coalesce(sum(${SPEND_WINDOW_VALUE}) filter (where provider in (${sqlList(EDITORIAL_SPEND_PROVIDERS.openai)})), 0)::float as openai,
         coalesce(sum(${SPEND_WINDOW_VALUE}) filter (where provider in (${sqlList(EDITORIAL_SPEND_PROVIDERS.anthropic)})), 0)::float as anthropic
       from editorial_ai_spend where created_at >= date_trunc('month', now())`,
    );
    return {
      periodStart: period.start.toISOString(),
      periodEnd: period.end.toISOString(),
      totals: { calls: totals.calls, settledUsd: totals.settled, openReservedUsd: totals.reserved, estimatedCalls: totals.estimated, experimentalUsd: totals.experimental },
      byWorkspace, byFormat, byModel, byStep, byOutcome, byAuthMode,
      today: await windowSum("date_trunc('day', now())"),
      month: await windowSum("date_trunc('month', now())"),
      monthByProvider: { openaiUsd: byProvider.openai, anthropicUsd: byProvider.anthropic },
    };
  }

  async listAuthEvents(limit: number): Promise<EditorialAuthEvent[]> {
    // Alternâncias e bloqueios (migração 0222), mais recentes primeiro, com o nome da empresa quando ela existe.
    const { rows } = await this.pool.query(
      `select e.id, e.workspace_id, w.name as workspace_name, e.run_id, e.provider, e.kind, e.from_route, e.to_route, e.reason, e.created_at
       from editorial_ai_auth_events e left join workspaces w on w.id = e.workspace_id
       order by e.created_at desc, e.id desc limit $1`,
      [limit],
    );
    return rows.map((row) => ({
      id: String(row.id),
      workspaceId: row.workspace_id ?? undefined,
      workspaceName: row.workspace_name ?? undefined,
      runId: row.run_id ?? undefined,
      provider: row.provider as EditorialAuthEvent["provider"],
      kind: row.kind as EditorialAuthEventKind,
      fromRoute: row.from_route ?? undefined,
      toRoute: row.to_route ?? undefined,
      reason: String(row.reason),
      createdAt: new Date(row.created_at).toISOString(),
    }));
  }

  async usageSummary(query: { start: Date; end: Date; workspaceId?: string }): Promise<EditorialUsageSummary> {
    // Registro unificado (migração 0220). Cobrado = só chamadas por uso com valor medido; equivalente = só o informado.
    // "Sem medição" conta as chamadas cujo valor não foi medido — nunca entram como zero. Resposta reutilizada (retomada)
    // não tem custo (o custo fica na execução de origem) e não conta como "sem medição".
    const params: unknown[] = [query.start, query.end];
    let where = "u.created_at >= $1 and u.created_at < $2";
    if (query.workspaceId) { params.push(query.workspaceId); where += ` and u.workspace_id = $${params.length}`; }
    const measures = `coalesce(sum(u.calls), 0)::int as calls,
      coalesce(sum(u.charged_usd) filter (where u.charge_kind = 'por_chamada'), 0)::float as charged,
      coalesce(sum(u.calls) filter (where u.charge_kind = 'por_chamada' and u.charged_usd is null), 0)::int as charged_unmeasured,
      coalesce(sum(u.equivalent_usd) filter (where u.charge_kind <> 'reutilizada'), 0)::float as equivalent,
      coalesce(sum(u.calls) filter (where u.charge_kind <> 'reutilizada' and u.equivalent_usd is null), 0)::int as equivalent_unmeasured,
      coalesce(sum(u.input_tokens), 0)::float as input_tokens, coalesce(sum(u.output_tokens), 0)::float as output_tokens,
      coalesce(sum(u.calls) filter (where u.charge_kind <> 'reutilizada' and (u.input_tokens is null or u.output_tokens is null)), 0)::int as tokens_unmeasured`;
    const toGroup = (row: Record<string, unknown>): EditorialUsageGroup => ({
      key: String(row.key ?? "—"), calls: Number(row.calls), chargedUsd: Number(row.charged), chargedUnmeasured: Number(row.charged_unmeasured),
      equivalentUsd: Number(row.equivalent), equivalentUnmeasured: Number(row.equivalent_unmeasured),
      inputTokens: Number(row.input_tokens), outputTokens: Number(row.output_tokens), tokensUnmeasured: Number(row.tokens_unmeasured),
    });
    const group = async (expression: string): Promise<EditorialUsageGroup[]> => {
      const { rows } = await this.pool.query(`select ${expression} as key, ${measures} from editorial_ai_usage u where ${where} group by 1 order by charged desc, equivalent desc, calls desc limit 50`, params);
      return rows.map(toGroup);
    };
    const workspaceName = "coalesce((select w.name from workspaces w where w.id = u.workspace_id), u.workspace_id)";
    const [byWorkspace, byRunKind, byProvider, byModel, byStep, byOutcome, byVersion] = await Promise.all([
      group(workspaceName), group("u.run_kind"), group("u.provider || ' · ' || u.auth_mode"), group("coalesce(u.model, '—')"), group("u.step"),
      group("coalesce(u.outcome, 'em andamento')"), group("coalesce(u.engine_version, 'manual')"),
    ]);
    const { rows: [totals] } = await this.pool.query(
      `select 'total' as key, ${measures},
         coalesce(sum(u.calls) filter (where u.charge_kind = 'reutilizada'), 0)::int as reused,
         coalesce(sum(u.calls) filter (where u.charge_kind = 'assinatura'), 0)::int as subscription,
         coalesce(sum(u.calls) filter (where u.charge_kind = 'por_chamada'), 0)::int as paid,
         coalesce(sum(u.duration_ms), 0)::float as duration, count(distinct u.run_id)::int as runs
       from editorial_ai_usage u where ${where}`,
      params,
    );
    const { rows: runRows } = await this.pool.query(
      `select u.run_id, max(u.parent_run_id) as parent_run_id, ${workspaceName} as workspace, max(u.idea_external_id) as idea, max(u.run_kind) as kind, max(u.outcome) as outcome,
         max(u.engine_version) as engine_version, min(u.created_at) as started_at, ${measures}
       from editorial_ai_usage u where ${where} group by u.run_id, u.workspace_id order by min(u.created_at) desc limit 20`,
      params,
    );
    const recentRuns: EditorialUsageRun[] = runRows.map((row) => ({
      runId: String(row.run_id), parentRunId: row.parent_run_id ?? undefined, workspace: String(row.workspace), idea: row.idea ?? undefined, kind: String(row.kind),
      outcome: row.outcome ?? undefined, engineVersion: row.engine_version ?? undefined, calls: Number(row.calls), chargedUsd: Number(row.charged), equivalentUsd: Number(row.equivalent),
      unmeasured: Number(row.charged_unmeasured) + Number(row.equivalent_unmeasured), startedAt: new Date(row.started_at).toISOString(),
    }));
    const { rows: workspaces } = await this.pool.query(
      `select distinct u.workspace_id as id, coalesce(w.name, u.workspace_id) as name from editorial_ai_usage u left join workspaces w on w.id = u.workspace_id order by 2 limit 200`,
    );
    return {
      periodStart: query.start.toISOString(),
      periodEnd: query.end.toISOString(),
      ...(query.workspaceId ? { workspaceId: query.workspaceId } : {}),
      totals: { ...toGroup(totals), reusedCalls: Number(totals.reused), subscriptionCalls: Number(totals.subscription), paidCalls: Number(totals.paid), durationMs: Number(totals.duration), runs: Number(totals.runs) },
      byWorkspace, byRunKind, byProvider, byModel, byStep, byOutcome, byVersion,
      workspaces: workspaces.map((row) => ({ id: String(row.id), name: String(row.name) })),
      recentRuns,
    };
  }
}
