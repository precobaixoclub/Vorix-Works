// REGISTRO UNIFICADO DE CONSUMO (10/12/2026, fase 1, item 4.3 — migração 0220): converte o consumo MEDIDO de uma
// execução (o mesmo `codexUsage` que já vai para o log e o registro da execução) em UMA linha por chamada de IA, com o
// contexto da execução. Nada é estimado aqui:
//   • campo não medido → null (nunca 0); `measured` diz o que foi medido;
//   • cobrado (charged) ≠ equivalente de API (equivalent): assinatura não tem valor cobrado por chamada (charge_kind
//     "assinatura", charged null); o equivalente só existe quando o provedor o informa (CLI do Claude) ou é o próprio
//     custo calculado pelo uso (API de imagens);
//   • resposta GRAVADA reaproveitada (retomada) → charge_kind "reutilizada", custo 0 medido (nenhuma chamada feita),
//     apontando para a execução de origem — o custo dela continua só lá (sem duplicidade financeira);
//   • id determinístico (execução:etapa:ordem) — reenvio não duplica (o backend insere com "on conflict do nothing").
// JavaScript puro (host e testes).

const num = (value) => (value === undefined || value === null || value === "" || !Number.isFinite(Number(value)) ? null : Number(value));
const int = (value) => { const n = num(value); return n === null ? null : Math.round(n); };
const money = (value) => { const n = num(value); return n === null ? null : Math.round(n * 1e6) / 1e6; };
const RECORDED = /\(resposta gravada\)/;

/** Tipo da execução para o registro (a regressão NUNCA é registrada — ver shouldRecordUsage). */
export function runKindOf({ resumed = false, redo = false, homolog = false, mode = "publish", approvalOnly = false } = {}) {
  if (resumed) return "retomada";
  if (redo) return "refacao";
  if (homolog || approvalOnly || mode === "validate") return "ensaio";
  return "original";
}

/** A regressão determinística não gasta nem registra nada; execução sem marca/execução também não. */
export const shouldRecordUsage = ({ regression = false, workspaceId, runId } = {}) => !regression && Boolean(workspaceId) && Boolean(runId);

/** Linhas do registro a partir do consumo de uma execução. `spendEntries`: livro de gasto da API (acerto real por etapa). */
export function usageRows(usage, context, { spendEntries = [] } = {}) {
  const { workspaceId, runId } = context;
  if (!usage || typeof usage !== "object" || !workspaceId || !runId) return [];
  const base = {
    workspace_id: String(workspaceId), idea_id: context.ideaId ?? null, idea_external_id: context.ideaExternalId ?? null,
    run_id: String(runId), parent_run_id: context.parentRunId ?? null, run_kind: context.runKind ?? "original",
    engine_profile: context.engineProfile ?? null, engine_version: context.engineVersion ?? null,
    outcome: context.outcome ?? null, outcome_publication_id: context.publicationId ?? null,
  };
  const rows = [];
  const idFor = (step, index) => `${runId}:${step}:${index}`.slice(0, 240);
  for (const [step, row] of Object.entries(usage)) {
    if (!row || typeof row !== "object" || !Number.isFinite(row.calls) || row.calls <= 0) continue;
    const effort = String(row.effort ?? "");
    const recorded = RECORDED.test(String(row.model ?? ""));
    // ---- API direta de imagens: cobrada por uso; o acerto do livro de gasto é a fonte do valor cobrado.
    if (/^api /.test(effort) || /^imagem-api/.test(step)) {
      const book = spendEntries.filter((entry) => entry?.step === step);
      // Acerto "não medido" (falha sem consumo informado) guarda o PIOR CASO no controle de orçamento — aqui fica sem valor.
      const unmeasured = book.some((entry) => entry?.settledAt && /não medido|estimado/.test(String(entry.basis ?? "")));
      const settled = book.filter((entry) => entry?.settledAt && Number.isFinite(entry?.costUsd));
      const charged = unmeasured ? null : settled.length ? settled.reduce((sum, entry) => sum + entry.costUsd, 0) : num(row.costUSD);
      const images = book.length ? book.reduce((sum, entry) => sum + (Number.isFinite(entry?.images) ? entry.images : 0), 0) : null;
      rows.push({ ...base, id: idFor(step, 1), provider: "openai_images", auth_mode: "api", model: row.model ?? null, step, call_index: 1, calls: row.calls, turns: null,
        input_tokens: int(row.inputTokens), cached_input_tokens: int(row.cachedInputTokens), cache_write_tokens: null, output_tokens: int(row.outputTokens), reasoning_tokens: null,
        tool_uses: null, images, duration_ms: int(row.ms), charge_kind: "por_chamada", charged_usd: money(charged),
        charge_basis: unmeasured ? "não medido — o controle de orçamento guarda o pior caso reservado" : settled.length ? "acerto do livro de gasto (uso medido pela API × tabela oficial)" : charged !== null ? "custo calculado pelo uso medido (tabela oficial)" : null,
        equivalent_usd: money(charged), equivalent_basis: charged !== null ? "igual ao cobrado (API)" : null, reused_from: null,
        measured: charged !== null ? "tokens e custo (uso da API)" : "chamada sem custo informado" });
      continue;
    }
    // ---- Claude (servidor ou operador) e Codex: uma linha por chamada detalhada; o excedente numa linha agregada.
    const claude = effort === "relay" || recorded;
    const provider = recorded ? (context.provider ?? "claude") : claude ? (context.provider === "relay" ? "claude-code (operador)" : "claude") : "codex";
    const apiKeyed = !claude && context.codexApiMode === true;
    // Claude por CHAVE de API (perfil com acesso "api", 10/12/2026): cobrado por chamada — o valor é o que o CLI informa
    // pelo uso medido (o mesmo número que, na assinatura, é só o equivalente).
    const claudeKeyed = claude && !recorded && context.claudeApiMode === true;
    const authMode = recorded ? "gravada" : apiKeyed || claudeKeyed ? "api" : "assinatura";
    const chargeKind = recorded ? "reutilizada" : apiKeyed || claudeKeyed ? "por_chamada" : "assinatura";
    const stepSpend = apiKeyed ? spendEntries.filter((entry) => entry?.step === step && Number.isFinite(entry?.costUsd)) : [];
    const detailed = Array.isArray(row.perCall) ? row.perCall : [];
    const calls = detailed.length ? detailed : [{ input: row.inputTokens, cached: row.cachedInputTokens, output: row.outputTokens, thinking: row.thinkingTokens, newInput: row.newInputTokens,
      cacheWrite: row.cacheWriteTokens, turns: row.turns, toolUses: row.toolUses, ms: row.ms, costUSD: row.costUSD, aggregated: row.calls }];
    calls.forEach((call, position) => {
      const equivalent = recorded ? 0 : claude ? money(call.costUSD) : null;
      // HÍBRIDO (10/12/2026): a rota é da CHAMADA (assinatura ou chave) — numa mesma etapa pode haver as duas.
      const keyed = call.route ? claude && !recorded && call.route === "api" : claudeKeyed;
      const callAuth = call.route && claude && !recorded ? (keyed ? "api" : "assinatura") : authMode;
      const callCharge = call.route && claude && !recorded ? (keyed ? "por_chamada" : "assinatura") : chargeKind;
      const measuredParts = [call.input, call.output].some((value) => num(value) !== null) ? "tokens por tipo" : num(call.total) !== null ? "só o total de tokens" : "tokens não informados";
      rows.push({ ...base, id: idFor(step, position + 1), provider, auth_mode: callAuth, model: row.model ?? null, step, call_index: position + 1,
        calls: Number.isFinite(call.aggregated) ? call.aggregated : 1, turns: int(call.turns),
        input_tokens: recorded ? 0 : int(call.input), cached_input_tokens: recorded ? 0 : int(call.cached), cache_write_tokens: recorded ? 0 : int(call.cacheWrite),
        output_tokens: recorded ? 0 : int(call.output), reasoning_tokens: recorded ? 0 : int(call.thinking), tool_uses: int(call.toolUses), images: null, duration_ms: int(call.ms),
        charge_kind: callCharge,
        charged_usd: recorded ? 0 : keyed ? (money(call.chargedUsd) ?? equivalent) : apiKeyed && stepSpend.length && position === 0 ? money(stepSpend.reduce((sum, entry) => sum + entry.costUsd, 0)) : null,
        charge_basis: recorded ? "resposta gravada reaproveitada — nenhuma chamada feita; o custo fica na execução de origem"
          : keyed ? (equivalent !== null || money(call.chargedUsd) !== null ? "chave de API do Claude — custo informado pelo CLI pelo uso medido" : "não medido nesta chamada")
          : apiKeyed ? (stepSpend.length && position === 0 ? "acerto do livro de gasto da etapa (Codex por chave)" : "não medido nesta chamada") : "assinatura — valor fixo do plano, sem cobrança por chamada",
        equivalent_usd: equivalent,
        equivalent_basis: recorded ? "sem chamada" : claude ? (equivalent !== null ? "informado pelo CLI do Claude (tabela da API)" : null) : null,
        reused_from: recorded ? (context.parentRunId ?? null) : null,
        measured: recorded ? "resposta gravada (sem chamada)" : `${measuredParts}${int(call.ms) !== null ? " · tempo" : ""}${equivalent !== null ? " · equivalente" : ""}` });
    });
    if (detailed.length && row.calls > detailed.length) {
      // O piloto detalha até 20 chamadas por etapa: as demais entram agregadas (diferença das somas, só quando medidas).
      const rest = (key, field) => { const total = num(row[key]); if (total === null) return null; const used = detailed.reduce((sum, call) => sum + (num(call[field]) ?? 0), 0); return Math.max(0, Math.round(total - used)); };
      rows.push({ ...base, id: idFor(step, "restante"), provider, auth_mode: authMode, model: row.model ?? null, step, call_index: detailed.length + 1, calls: row.calls - detailed.length, turns: null,
        input_tokens: recorded ? 0 : rest("inputTokens", "input"), cached_input_tokens: recorded ? 0 : rest("cachedInputTokens", "cached"), cache_write_tokens: null,
        output_tokens: recorded ? 0 : rest("outputTokens", "output"), reasoning_tokens: null, tool_uses: null, images: null, duration_ms: null, charge_kind: chargeKind,
        charged_usd: recorded ? 0 : null, charge_basis: recorded ? "resposta gravada reaproveitada" : "chamadas agregadas (além das 20 detalhadas)",
        equivalent_usd: recorded ? 0 : null, equivalent_basis: null, reused_from: recorded ? (context.parentRunId ?? null) : null, measured: "agregado (diferença das somas da etapa)" });
    }
    // Chamadas auxiliares do CLI (outro modelo, ex.: títulos): linha própria; o equivalente já está na chamada principal.
    for (const [model, aux] of Object.entries(row.auxiliary ?? {})) {
      if (!aux || !Number.isFinite(aux.calls) || aux.calls <= 0) continue;
      rows.push({ ...base, id: idFor(`${step} (auxiliar ${model})`, 1), provider, auth_mode: authMode, model, step: `${step} (auxiliar)`, call_index: 1, calls: aux.calls, turns: null,
        input_tokens: int(aux.inputTokens), cached_input_tokens: null, cache_write_tokens: null, output_tokens: int(aux.outputTokens), reasoning_tokens: null, tool_uses: null, images: null,
        duration_ms: null, charge_kind: chargeKind, charged_usd: null, charge_basis: "chamada auxiliar do CLI", equivalent_usd: null,
        equivalent_basis: "incluído no equivalente da chamada principal", reused_from: null, measured: "tokens por tipo (auxiliar)" });
    }
  }
  return rows;
}

/**
 * Perfil de produção desta execução (texto curto e estável). Com o perfil versionado (10/12/2026) o rótulo dele vem primeiro
 * (`perfil:<chave>@v<n>`); perfil em sombra aparece como `sombra:<chave>@v<n>` (registrado, não usado).
 */
export function engineProfileOf(env = process.env, { provider, imageRoute, shadow } = {}) {
  const parts = [
    env.VORIX_PROFILE_LABEL ? `perfil:${env.VORIX_PROFILE_LABEL}` : "perfil:nenhum",
    shadow ? `sombra:${shadow}` : null,
    `provedor:${provider ?? env.VORIX_AI_PROVIDER ?? "codex"}`,
    env.VORIX_RELAY_CREATIVE_MODEL ? `diretor:${env.VORIX_RELAY_CREATIVE_MODEL}` : null,
    imageRoute?.route ? `imagem:${imageRoute.route}${imageRoute.model ? ` ${imageRoute.model}` : ""}${imageRoute.quality ? ` ${imageRoute.quality}` : ""}` : null,
    env.VORIX_STRATEGY_ONLY ? `estrategia:${env.VORIX_STRATEGY_ONLY}` : null,
    env.VORIX_BRIEF_LAYERS === "on" ? "pauta:camadas" : null,
    env.VORIX_CLAUDE_LEAN === "on" ? "claude:enxuto" : null,
  ].filter(Boolean);
  return parts.join(" · ").slice(0, 300);
}

/**
 * VÍDEO (11/12/2026, homologação do motor de vídeo): as chamadas de IA de UMA peça de vídeo (Claude pelo `claudeAsk`, Codex,
 * sessões do estúdio) no formato de consumo por etapa que `usageRows` registra — sem estrutura financeira paralela.
 * `calls`: [{ step, engine: "claude"|"codex", model, usage, detail }] (resultado das chamadas) + sessões do estúdio já
 * normalizadas ({ step, model, input, cached, cacheWrite, newInput, output, thinking, turns, ms, costUSD }). Puro, testado.
 */
export function videoUsageFrom(calls = [], studio = []) {
  const usage = {};
  const add = (step, claude, model, call, aux = []) => {
    const row = usage[step] ??= { calls: 0, model: model ?? null, ...(claude ? { effort: "relay" } : {}), perCall: [], auxiliary: {} };
    row.calls += 1;
    row.perCall.push(call);
    for (const item of aux) {
      const slot = row.auxiliary[item.model] ??= { calls: 0, inputTokens: 0, outputTokens: 0 };
      slot.calls += 1; slot.inputTokens += Number(item.inputTokens ?? 0); slot.outputTokens += Number(item.outputTokens ?? 0);
    }
  };
  for (const c of calls) {
    if (!c || typeof c !== "object") continue;
    const u = c.usage ?? {};
    const d = c.detail ?? {};
    const claude = c.engine === "claude";
    add(String(c.step ?? "vídeo").slice(0, 110), claude, d.model ?? u.model, {
      input: u.inputTokens, cached: d.cacheReadTokens ?? u.cachedInputTokens, cacheWrite: d.cacheWriteTokens, newInput: d.newInputTokens,
      output: d.outputTokens ?? u.outputTokens, thinking: d.thinkingTokens ?? u.reasoningTokens ?? u.reasoningOutputTokens, turns: d.turns, ms: u.ms ?? c.ms,
      costUSD: claude ? d.costUSD ?? null : null,
    }, claude ? d.auxiliary ?? [] : []);
  }
  for (const s of studio) {
    if (!s || typeof s !== "object") continue;
    add(String(s.step ?? "estúdio do Claude").slice(0, 110), true, s.model, { input: s.input, cached: s.cached, cacheWrite: s.cacheWrite, newInput: s.newInput, output: s.output,
      thinking: s.thinking, turns: s.turns, ms: s.ms, costUSD: s.costUSD ?? null });
  }
  return usage;
}
