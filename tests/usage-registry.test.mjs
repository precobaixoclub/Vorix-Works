// REGISTRO UNIFICADO DE CONSUMO (10/12/2026, fase 1, item 4.3): uma linha por chamada, nada estimado, não medido = null,
// cobrado ≠ equivalente, assinatura sem "gasto", resposta gravada sem custo duplicado, id idempotente, regressão fora.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { engineProfileOf, runKindOf, shouldRecordUsage, usageRows } from "../scripts/editorial/usage-registry.mjs";

const ctx = { workspaceId: "ws-a", runId: "20261210-ws-a-x1", ideaId: "idea-1", ideaExternalId: "PBC-1", runKind: "original", engineProfile: "p", engineVersion: "abc123", outcome: "enviada" };

test("tipo da execução e regressão nunca registrada", () => {
  assert.equal(runKindOf({ resumed: true, redo: true }), "retomada");
  assert.equal(runKindOf({ redo: true }), "refacao");
  assert.equal(runKindOf({ homolog: true }), "ensaio");
  assert.equal(runKindOf({ mode: "validate" }), "ensaio");
  assert.equal(runKindOf({ mode: "publish" }), "original");
  assert.equal(shouldRecordUsage({ regression: true, workspaceId: "w", runId: "r" }), false);
  assert.equal(shouldRecordUsage({ workspaceId: "w", runId: "r" }), true);
  assert.equal(shouldRecordUsage({ workspaceId: "w" }), false);
});

test("Claude do servidor (assinatura): uma linha por chamada, equivalente do CLI, sem valor cobrado; não medido = null", () => {
  const usage = { diretor: { calls: 2, model: "claude-opus-5-5", effort: "relay", inputTokens: 300, outputTokens: 50, costUSD: 0.5,
    perCall: [{ id: "01-diretor", input: 100, output: 20, cached: 10, ms: 1000, costUSD: 0.2, thinking: 5, turns: 1 }, { id: "02-diretor", total: 230, ms: 900 }] } };
  const rows = usageRows(usage, ctx);
  assert.equal(rows.length, 2);
  const [first, second] = rows;
  assert.equal(first.id, "20261210-ws-a-x1:diretor:1");
  assert.equal(first.provider, "claude");
  assert.equal(first.auth_mode, "assinatura");
  assert.equal(first.charge_kind, "assinatura");
  assert.equal(first.charged_usd, null, "assinatura nunca tem valor cobrado por chamada");
  assert.equal(first.equivalent_usd, 0.2);
  assert.equal(first.input_tokens, 100);
  assert.equal(first.reasoning_tokens, 5);
  // Segunda chamada só com o total: tokens por tipo e equivalente NÃO medidos → null (nunca 0).
  assert.equal(second.input_tokens, null);
  assert.equal(second.output_tokens, null);
  assert.equal(second.equivalent_usd, null);
  assert.match(second.measured, /só o total/);
});

test("resposta gravada (retomada): reutilizada, custo 0 medido, aponta para a execução de origem — sem duplicar o custo", () => {
  const usage = { diretor: { calls: 1, model: "claude-opus-5-5 (resposta gravada)", effort: "relay", inputTokens: 0, outputTokens: 0, costUSD: 0, perCall: [{ id: "01-diretor", input: 0, output: 0, cached: 0, ms: 0, costUSD: 0 }] } };
  const [row] = usageRows(usage, { ...ctx, runKind: "retomada", parentRunId: "20261209-ws-a-orig" });
  assert.equal(row.auth_mode, "gravada");
  assert.equal(row.charge_kind, "reutilizada");
  assert.equal(row.charged_usd, 0);
  assert.equal(row.equivalent_usd, 0);
  assert.equal(row.reused_from, "20261209-ws-a-orig");
});

test("API de imagens: valor cobrado pelo acerto do livro; acerto não medido fica sem valor (nunca o pior caso)", () => {
  const usage = { "imagem-api-peca-r1": { calls: 1, model: "gpt-image-2.6-sunburst", effort: "api high 1024x1536", inputTokens: 500, cachedInputTokens: 0, outputTokens: 4000, costUSD: 0.05, ms: 40000 } };
  const settled = [{ step: "imagem-api-peca-r1", costUsd: 0.0518, images: 1, basis: "uso medido", settledAt: "x" }];
  const [paid] = usageRows(usage, ctx, { spendEntries: settled });
  assert.equal(paid.provider, "openai_images");
  assert.equal(paid.charge_kind, "por_chamada");
  assert.equal(paid.charged_usd, 0.0518);
  assert.equal(paid.equivalent_usd, 0.0518);
  assert.equal(paid.images, 1);
  const unmeasured = [{ step: "imagem-api-peca-r1", costUsd: 0.4, images: 0, basis: "não medido (x) — mantido o pior caso reservado", settledAt: "x" }];
  const [unknown] = usageRows(usage, ctx, { spendEntries: unmeasured });
  assert.equal(unknown.charged_usd, null);
  assert.match(unknown.charge_basis, /não medido/);
});

test("Codex por assinatura: sem custo cobrado nem equivalente (não informado); por chave: acerto do livro", () => {
  const usage = { revisao: { calls: 1, model: "gpt-6.2-sol", effort: "low", inputTokens: 100, cachedInputTokens: 0, outputTokens: 10, perCall: [{ input: 100, cached: 0, output: 10, ms: 500 }] } };
  const [sub] = usageRows(usage, ctx);
  assert.equal(sub.provider, "codex");
  assert.equal(sub.charge_kind, "assinatura");
  assert.equal(sub.charged_usd, null);
  assert.equal(sub.equivalent_usd, null);
  const [api] = usageRows(usage, { ...ctx, codexApiMode: true }, { spendEntries: [{ step: "revisao", costUsd: 0.01 }] });
  assert.equal(api.auth_mode, "api");
  assert.equal(api.charge_kind, "por_chamada");
  assert.equal(api.charged_usd, 0.01);
});

test("ids determinísticos e únicos (reenvio não duplica); chamadas além das 20 detalhadas vão agregadas", () => {
  const perCall = Array.from({ length: 20 }, () => ({ input: 10, output: 1, ms: 5 }));
  const usage = { conferencia: { calls: 23, model: "m", effort: "relay", inputTokens: 230, outputTokens: 23, perCall }, outra: { calls: 0 } };
  const rows = usageRows(usage, ctx);
  assert.equal(rows.length, 21);
  assert.equal(new Set(rows.map((row) => row.id)).size, rows.length);
  assert.deepEqual(usageRows(usage, ctx).map((row) => row.id), rows.map((row) => row.id));
  const rest = rows.at(-1);
  assert.equal(rest.calls, 3);
  assert.equal(rest.input_tokens, 30);
  assert.equal(rows.reduce((sum, row) => sum + row.calls, 0), 23);
});

test("isolamento por empresa: todas as linhas levam a marca da execução", () => {
  const usage = { diretor: { calls: 1, model: "m", effort: "relay", perCall: [{ input: 1, output: 1 }] } };
  assert.ok(usageRows(usage, ctx).every((row) => row.workspace_id === "ws-a" && row.run_id === ctx.runId));
  assert.deepEqual(usageRows(usage, { ...ctx, workspaceId: undefined }), []);
});

test("perfil do motor derivado da configuração", () => {
  const profile = engineProfileOf({ VORIX_RELAY_CREATIVE_MODEL: "claude-opus-5-5", VORIX_STRATEGY_ONLY: "peca_completa_ia", VORIX_BRIEF_LAYERS: "on" }, { provider: "claude", imageRoute: { route: "openai_images", model: "gpt-image-2.6-sunburst", quality: "high" } });
  assert.match(profile, /provedor:claude/);
  assert.match(profile, /diretor:claude-opus-5-5/);
  assert.match(profile, /imagem:openai_images gpt-image-2.6-sunburst high/);
});

test("backend e piloto: registro idempotente, tenant do cadastro, regressão fora, migração com as regras", async () => {
  const backend = await readFile(new URL("../scripts/editorial/codex-social-backend.mjs", import.meta.url), "utf8");
  assert.match(backend, /if \(mode === "ai_usage_record"\)/);
  assert.match(backend, /on conflict \(id\) do nothing/);
  assert.match(backend, /\(select tenant_id from workspaces where id=\$2\)/);
  assert.match(backend, /row\.workspace_id !== workspaceId\) continue/);
  const schedule = await readFile(new URL("../scripts/editorial/codex-social-schedule.mjs", import.meta.url), "utf8");
  assert.match(schedule, /shouldRecordUsage\(\{ regression: REGRESSION/);
  assert.equal((schedule.match(/await recordUsage\(/g) ?? []).length, 3, "sucesso, pauta inviável e interrupção");
  const migration = await readFile(new URL("../db/migrations/0220_editorial_ai_usage.sql", import.meta.url), "utf8");
  assert.match(migration, /charge_kind = 'por_chamada' or charged_usd is null or charged_usd = 0/);
  assert.match(migration, /run_kind in \('original', 'ensaio', 'retomada', 'refacao'\)/);
});

test("caso de uso do painel: período e empresa validados; empresa repassada ao repositório (isolamento)", async () => {
  const { getEditorialAiUsage } = await import("../dist/application/platform-admin/editorial-ai-admin.usecases.js");
  const calls = [];
  const deps = { now: () => new Date("2026-12-10T12:00:00Z"), repository: { async usageSummary(query) { calls.push(query); return { ok: true }; } } };
  await getEditorialAiUsage(deps, {});
  assert.equal(calls[0].start.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(calls[0].workspaceId, undefined);
  await getEditorialAiUsage(deps, { workspaceId: "workspace-mwmu8kgf-uhe66l" });
  assert.equal(calls[1].workspaceId, "workspace-mwmu8kgf-uhe66l");
  await assert.rejects(getEditorialAiUsage(deps, { workspaceId: "x' or 1=1" }), /EDITORIAL_AI_INVALID_WORKSPACE/);
  await assert.rejects(getEditorialAiUsage(deps, { start: "ontem" }), /EDITORIAL_AI_INVALID_PERIOD/);
});
