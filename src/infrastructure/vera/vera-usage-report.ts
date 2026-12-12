/**
 * Relatório de CONSUMO DA VERA (painel administrativo, 12/12/2026). Só leitura, só números: nenhuma mensagem, transcrição
 * ou resposta de conversa sai daqui. Fonte única: `vera_usage` (uma linha por chamada de IA da Vera) + o registro de
 * tempo de cada interação (`vera_actions`, ação `turno_concluido`). O consumo dos motores de produção de publicidade
 * (`editorial_ai_usage`) fica totalmente FORA deste relatório.
 *
 * - Interação = uma mensagem (ou um bloco de mensagens seguidas) do cliente respondida pela Vera: as chamadas do mesmo
 *   turno (transcrição, visão, conversa). Resumos de memória não pertencem a uma interação e aparecem como manutenção.
 * - "Equivalente" = calculado pela tabela oficial de preço; "cobrado" só existe quando o provedor informa (a OpenAI não
 *   informa por chamada) — nunca é inventado nem somado como zero.
 */
type Pool = { query: (sql: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

export type VeraUsageFilter = { from: Date; to: Date; tenantId?: string; workspaceId?: string; userId?: string };
export type VeraUsageLimits = { model: string; totalUsd?: number; dailyUsdPerUser: number; dailyUsdPerWorkspace: number; dailyUsdPlatform: number; maxTurnsPerHour: number };

const TZ = "America/Sao_Paulo";
const GENERAL = "geral";
const num = (value: unknown) => (value === null || value === undefined ? 0 : Number(value));
const optNum = (value: unknown) => (value === null || value === undefined ? null : Number(value));
const OPERATION_LABEL: Record<string, string> = { turno: "Conversa (entender e responder)", transcricao: "Áudio (transcrição)", visao: "Imagem e vídeo (interpretação)", resumo: "Memória (resumo da conversa)", video: "Vídeo (interpretação)" };

/** Filtro comum (alias `u` = vera_usage). `workspaceId = "geral"` = consumo sem empresa em contexto. */
function where(filter: VeraUsageFilter, from: Date, to: Date): { sql: string; values: unknown[] } {
  const values: unknown[] = [from.toISOString(), to.toISOString(), filter.tenantId ?? null, filter.userId ?? null];
  let sql = "u.created_at >= $1 and u.created_at < $2 and ($3::text is null or u.tenant_id = $3) and ($4::text is null or u.user_id = $4)";
  if (filter.workspaceId === GENERAL) sql += " and u.workspace_id is null";
  else if (filter.workspaceId) { values.push(filter.workspaceId); sql += ` and u.workspace_id = $${values.length}`; }
  return { sql, values };
}

const INTERACTION = "u.turn_id is not null and u.turn_id not like 'tarefa:%'";

export async function loadVeraUsageReport(pool: Pool, filter: VeraUsageFilter, limits: VeraUsageLimits) {
  const range = where(filter, filter.from, filter.to);
  const now = new Date();

  const totalsQuery = pool.query(`select count(*)::int as calls,
      count(distinct u.turn_id) filter (where ${INTERACTION})::int as interactions,
      coalesce(sum(u.equivalent_usd),0)::float as usd, sum(u.charged_usd)::float as charged,
      count(*) filter (where u.equivalent_usd is null and u.outcome like 'ok%')::int as unpriced,
      count(*) filter (where u.outcome not like 'ok%')::int as failed,
      count(*) filter (where u.outcome = 'ok:formato_legado')::int as legacy,
      coalesce(sum(u.input_tokens),0)::float as input, coalesce(sum(u.cached_input_tokens),0)::float as cached,
      coalesce(sum(u.cache_write_tokens),0)::float as written, count(u.cache_write_tokens)::int as write_measured,
      coalesce(sum(u.output_tokens),0)::float as output, coalesce(sum(u.reasoning_tokens),0)::float as reasoning,
      count(*) filter (where u.operation='turno')::int as turn_calls, avg(u.latency_ms) filter (where u.operation='turno')::float as model_ms
    from vera_usage u where ${range.sql}`, range.values);

  // Períodos de referência (dia, 7 dias, mês) no fuso de Brasília, com os mesmos filtros de conta/empresa/usuário.
  const periodWindow = where(filter, new Date(now.getTime() - 40 * 86_400_000), new Date(now.getTime() + 60_000));
  const periodQuery = pool.query(`with b as (select date_trunc('day', now() at time zone '${TZ}') as d, date_trunc('month', now() at time zone '${TZ}') as m)
    select coalesce(sum(u.equivalent_usd) filter (where u.created_at >= (b.d at time zone '${TZ}')),0)::float as today_usd,
      count(distinct u.turn_id) filter (where u.created_at >= (b.d at time zone '${TZ}') and ${INTERACTION})::int as today_n,
      coalesce(sum(u.equivalent_usd) filter (where u.created_at >= ((b.d - interval '6 days') at time zone '${TZ}')),0)::float as week_usd,
      count(distinct u.turn_id) filter (where u.created_at >= ((b.d - interval '6 days') at time zone '${TZ}') and ${INTERACTION})::int as week_n,
      coalesce(sum(u.equivalent_usd) filter (where u.created_at >= (b.m at time zone '${TZ}')),0)::float as month_usd,
      count(distinct u.turn_id) filter (where u.created_at >= (b.m at time zone '${TZ}') and ${INTERACTION})::int as month_n
    from vera_usage u, b where ${periodWindow.sql}`, periodWindow.values);

  const operationQuery = pool.query(`select u.operation, count(*)::int as calls, coalesce(sum(u.equivalent_usd),0)::float as usd,
      coalesce(sum(u.audio_seconds),0)::float as audio_seconds, coalesce(sum(u.image_inputs),0)::int as images
    from vera_usage u where ${range.sql} group by u.operation order by usd desc`, range.values);

  const modelQuery = pool.query(`select coalesce(u.model,'—') as model, count(*)::int as calls, coalesce(sum(u.equivalent_usd),0)::float as usd,
      coalesce(sum(u.input_tokens),0)::float as input, coalesce(sum(u.cached_input_tokens),0)::float as cached, coalesce(sum(u.output_tokens),0)::float as output
    from vera_usage u where ${range.sql} group by 1 order by usd desc`, range.values);

  const userQuery = pool.query(`select u.user_id, max(us.name) as name, count(*)::int as calls, count(distinct u.turn_id) filter (where ${INTERACTION})::int as interactions,
      coalesce(sum(u.equivalent_usd),0)::float as usd
    from vera_usage u left join users us on us.id = u.user_id where ${range.sql} group by u.user_id order by usd desc`, range.values);

  const companyQuery = pool.query(`select u.tenant_id, u.workspace_id, max(w.name) as workspace_name,
      coalesce(max(c.display_name), (select w2.name from workspaces w2 where w2.tenant_id = u.tenant_id order by w2.created_at limit 1), u.tenant_id) as tenant_name,
      count(*)::int as calls, count(distinct u.turn_id) filter (where ${INTERACTION})::int as interactions, coalesce(sum(u.equivalent_usd),0)::float as usd
    from vera_usage u left join workspaces w on w.id = u.workspace_id left join tenant_administrative_controls c on c.tenant_id = u.tenant_id
    where ${range.sql} group by u.tenant_id, u.workspace_id order by usd desc`, range.values);

  const dailyQuery = pool.query(`select to_char(date_trunc('day', u.created_at at time zone '${TZ}'), 'YYYY-MM-DD') as day, coalesce(sum(u.equivalent_usd),0)::float as usd,
      count(distinct u.turn_id) filter (where ${INTERACTION})::int as interactions, count(*)::int as calls
    from vera_usage u where ${range.sql} group by 1 order by 1`, range.values);

  // Por interação: só números e nomes de ferramentas (nenhum conteúdo de conversa).
  const interactionQuery = pool.query(`select u.turn_id, min(u.created_at) as at, max(us.name) as user_name, max(w.name) as workspace_name,
      count(*) filter (where u.operation='turno')::int as ai_calls, count(*)::int as calls,
      max(u.reasoning_effort) filter (where u.operation='turno') as effort_any,
      coalesce(sum(u.input_tokens),0)::float as input, coalesce(sum(u.cached_input_tokens),0)::float as cached, sum(u.cache_write_tokens)::float as written,
      coalesce(sum(u.output_tokens),0)::float as output, coalesce(sum(u.reasoning_tokens),0)::float as reasoning,
      coalesce(sum(u.audio_seconds),0)::float as audio_seconds, coalesce(sum(u.image_inputs),0)::int as images,
      coalesce(sum(u.equivalent_usd),0)::float as usd, sum(u.charged_usd)::float as charged, coalesce(sum(u.latency_ms) filter (where u.operation='turno'),0)::int as model_ms,
      (select array_agg(distinct t) from vera_usage x, unnest(x.tools) t where x.turn_id = u.turn_id) as tools,
      bool_or(u.outcome = 'ok:formato_legado') as legacy,
      max((a.args->>'respostaDesdeUltimaMensagemMs')::int) as response_ms, max(a.args->>'esforco') as effort
    from vera_usage u left join users us on us.id = u.user_id left join workspaces w on w.id = u.workspace_id
      left join vera_actions a on a.turn_id = u.turn_id and a.tool = 'turno_concluido'
    where ${range.sql} and ${INTERACTION} group by u.turn_id order by at desc limit 150`, range.values);

  const mediaQuery = pool.query(`select m.kind, count(*)::int as n from vera_materials m
    where m.created_at >= $1 and m.created_at < $2 and ($3::text is null or m.context_tenant_id = $3) and ($4::text is null or m.user_id = $4) group by m.kind`,
  [filter.from.toISOString(), filter.to.toISOString(), filter.tenantId ?? null, filter.userId ?? null]);

  const budgetQuery = pool.query(`select coalesce(sum(equivalent_usd),0)::float as total, coalesce(sum(equivalent_usd) filter (where created_at >= now() - interval '24 hours'),0)::float as day from vera_usage`);

  const [totalsR, periodR, operationR, modelR, userR, companyR, dailyR, interactionR, mediaR, budgetR] = await Promise.all([totalsQuery, periodQuery, operationQuery, modelQuery, userQuery, companyQuery, dailyQuery, interactionQuery, mediaQuery, budgetQuery]);
  const t = totalsR.rows[0] ?? {};
  const interactions = num(t.interactions);
  const usd = num(t.usd);
  const input = num(t.input);
  const responseTimes = interactionR.rows.map((row) => optNum(row.response_ms)).filter((value): value is number => value !== null);
  const media = Object.fromEntries(mediaR.rows.map((row) => [String(row.kind), num(row.n)]));
  const operations = operationR.rows.map((row) => ({ operation: String(row.operation), label: OPERATION_LABEL[String(row.operation)] ?? String(row.operation), calls: num(row.calls), usd: num(row.usd), audioSeconds: num(row.audio_seconds), images: num(row.images) }));
  const op = (name: string) => operations.find((item) => item.operation === name);
  const p = periodR.rows[0] ?? {};
  const b = budgetR.rows[0] ?? {};

  return {
    generatedAt: now.toISOString(), timezone: TZ, from: filter.from.toISOString(), to: filter.to.toISOString(),
    periods: {
      today: { usd: num(p.today_usd), interactions: num(p.today_n) },
      week: { usd: num(p.week_usd), interactions: num(p.week_n) },
      month: { usd: num(p.month_usd), interactions: num(p.month_n) },
    },
    totals: {
      calls: num(t.calls), interactions, usd, chargedUsd: optNum(t.charged), unpricedCalls: num(t.unpriced), failedCalls: num(t.failed), legacyLayoutCalls: num(t.legacy),
      inputTokens: input, cachedTokens: num(t.cached), cacheWriteTokens: num(t.written), cacheWriteMeasuredCalls: num(t.write_measured),
      outputTokens: num(t.output), reasoningTokens: num(t.reasoning),
      cacheRate: input > 0 ? num(t.cached) / input : null,
      avgUsdPerInteraction: interactions ? usd / interactions : null,
      avgAiCallsPerInteraction: interactions ? num(t.turn_calls) / interactions : null,
      avgModelMs: optNum(t.model_ms) === null ? null : Math.round(num(t.model_ms)),
      avgResponseMs: responseTimes.length ? Math.round(responseTimes.reduce((a, c) => a + c, 0) / responseTimes.length) : null,
    },
    media: {
      audio: { calls: op("transcricao")?.calls ?? 0, seconds: op("transcricao")?.audioSeconds ?? 0, usd: op("transcricao")?.usd ?? 0, received: media.audio ?? 0 },
      images: { calls: op("visao")?.calls ?? 0, images: (op("visao")?.images ?? 0) + (op("turno")?.images ?? 0), usd: op("visao")?.usd ?? 0, received: media.image ?? 0 },
      videos: { received: media.video ?? 0 },
      documents: { received: media.document ?? 0, note: "leitura de documentos é feita sem IA (custo zero)" },
    },
    operations,
    models: modelR.rows.map((row) => ({ model: String(row.model), calls: num(row.calls), usd: num(row.usd), inputTokens: num(row.input), cachedTokens: num(row.cached), outputTokens: num(row.output) })),
    users: userR.rows.map((row) => ({ userId: String(row.user_id ?? ""), name: row.name ? String(row.name) : "—", calls: num(row.calls), interactions: num(row.interactions), usd: num(row.usd) })),
    companies: companyR.rows.map((row) => ({
      tenantId: row.tenant_id ? String(row.tenant_id) : null, tenantName: row.tenant_id ? String(row.tenant_name) : "Sem conta identificada",
      workspaceId: row.workspace_id ? String(row.workspace_id) : null, workspaceName: row.workspace_id ? String(row.workspace_name ?? row.workspace_id) : "Geral (sem empresa em contexto)",
      calls: num(row.calls), interactions: num(row.interactions), usd: num(row.usd),
    })),
    daily: dailyR.rows.map((row) => ({ day: String(row.day), usd: num(row.usd), interactions: num(row.interactions), calls: num(row.calls) })),
    interactions: interactionR.rows.map((row) => {
      const rowInput = num(row.input);
      return {
        turnId: String(row.turn_id), at: new Date(String(row.at)).toISOString(), userName: row.user_name ? String(row.user_name) : "—", company: row.workspace_name ? String(row.workspace_name) : "Geral",
        effort: row.effort ? String(row.effort) : row.effort_any ? String(row.effort_any) : null, aiCalls: num(row.ai_calls), calls: num(row.calls),
        inputTokens: rowInput, cachedTokens: num(row.cached), cacheWriteTokens: optNum(row.written), outputTokens: num(row.output), reasoningTokens: num(row.reasoning),
        cacheRate: rowInput > 0 ? num(row.cached) / rowInput : null, tools: Array.isArray(row.tools) ? (row.tools as unknown[]).map(String).filter(Boolean) : [],
        audioSeconds: num(row.audio_seconds), images: num(row.images), modelMs: num(row.model_ms), responseMs: optNum(row.response_ms),
        usd: num(row.usd), chargedUsd: optNum(row.charged), legacyLayout: Boolean(row.legacy),
      };
    }),
    limits: {
      model: limits.model, totalUsd: limits.totalUsd ?? null, totalSpentUsd: num(b.total), remainingUsd: limits.totalUsd === undefined ? null : Math.max(0, limits.totalUsd - num(b.total)),
      dailyUsdPerUser: limits.dailyUsdPerUser, dailyUsdPerWorkspace: limits.dailyUsdPerWorkspace, dailyUsdPlatform: limits.dailyUsdPlatform, platformLast24hUsd: num(b.day), maxTurnsPerHour: limits.maxTurnsPerHour,
    },
    notes: [
      "Somente a inteligência da Vera (conversa, áudio, imagem, memória). A produção de publicidade tem registro próprio, fora deste painel.",
      "Equivalente = tabela oficial de preço (entrada, cache lido, cache gravado 1,25×, saída). Cobrado só aparece quando o provedor informa por chamada; a OpenAI não informa — o valor fechado fica no faturamento da OpenAI.",
    ],
  };
}

export type VeraUsageReport = Awaited<ReturnType<typeof loadVeraUsageReport>>;
