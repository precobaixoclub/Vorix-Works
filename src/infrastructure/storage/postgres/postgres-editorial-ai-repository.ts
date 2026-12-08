import type { Pool } from "pg";
import type { EditorialAiRepositoryPort, EditorialAiSettings, EditorialImageModel, EditorialImageQuality, EditorialKeyStatus, EditorialProviderId, EditorialSpendGroup, EditorialSpendSummary } from "../../../application/ports/editorial-ai-repository.port.js";

type SettingsRow = {
  api_contingency_enabled: boolean; api_images_enabled: boolean | null; image_model: string | null; image_quality: string | null; provider_priority: string[]; limit_run_usd: string; limit_day_usd: string; limit_month_usd: string;
  key_status: string; key_masked: string | null; key_updated_at: Date | null; key_checked_at: Date | null; key_check_message: string | null;
  runtime: Record<string, unknown> | null; updated_at: Date | null; updated_by: string | null;
};

const iso = (value: Date | null) => (value ? value.toISOString() : undefined);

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
      limits: { runUsd: Number(row.limit_run_usd), dayUsd: Number(row.limit_day_usd), monthUsd: Number(row.limit_month_usd) },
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
         updated_at = now(), updated_by = $6
       where id='default'`,
      [patch.apiContingencyEnabled ?? null, patch.providerPriority ?? null, patch.limits?.runUsd ?? null, patch.limits?.dayUsd ?? null, patch.limits?.monthUsd ?? null, actor,
        patch.apiImagesEnabled ?? null, patch.imageModel ?? null, patch.imageQuality ?? null],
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
    return {
      periodStart: period.start.toISOString(),
      periodEnd: period.end.toISOString(),
      totals: { calls: totals.calls, settledUsd: totals.settled, openReservedUsd: totals.reserved, estimatedCalls: totals.estimated, experimentalUsd: totals.experimental },
      byWorkspace, byFormat, byModel, byStep, byOutcome, byAuthMode,
      today: await windowSum("date_trunc('day', now())"),
      month: await windowSum("date_trunc('month', now())"),
    };
  }
}
