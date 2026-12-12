import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { usageRows, videoUsageFrom } from "../scripts/editorial/usage-registry.mjs";

const context = { workspaceId: "ws-1", runId: "video-pbc-1-abc", runKind: "original", provider: "claude" };

test("vídeo: cada chamada do Claude vira uma linha de assinatura com tokens por tipo e o equivalente informado pelo CLI", () => {
  const usage = videoUsageFrom([
    { step: "conceito (Diretor Criativo)", engine: "claude", usage: { inputTokens: 1000, cachedInputTokens: 600, outputTokens: 200, ms: 5000, model: "claude-opus-5-5" },
      detail: { model: "claude-opus-5-5", newInputTokens: 100, cacheWriteTokens: 300, cacheReadTokens: 600, outputTokens: 200, thinkingTokens: 50, turns: 3, costUSD: 0.42, auxiliary: [{ model: "claude-haiku", inputTokens: 10, outputTokens: 2 }] } },
    { step: "programático: composição", engine: "claude", usage: { inputTokens: 500, cachedInputTokens: 0, outputTokens: 100, ms: 2000, model: "claude-opus-5-5" }, detail: { costUSD: 0.1 } },
    { step: "programático: composição", engine: "claude", usage: { inputTokens: 400, cachedInputTokens: 0, outputTokens: 90, ms: 1000, model: "claude-opus-5-5" }, detail: { costUSD: 0.09 } },
  ]);
  const rows = usageRows(usage, context);
  const concept = rows.find((row) => row.step === "conceito (Diretor Criativo)");
  assert.equal(concept.provider, "claude");
  assert.equal(concept.auth_mode, "assinatura");
  assert.equal(concept.charge_kind, "assinatura");
  assert.equal(concept.charged_usd, null, "assinatura não tem valor cobrado por chamada");
  assert.equal(concept.equivalent_usd, 0.42);
  assert.equal(concept.input_tokens, 1000);
  assert.equal(concept.cached_input_tokens, 600);
  assert.equal(concept.cache_write_tokens, 300);
  assert.equal(concept.reasoning_tokens, 50);
  assert.equal(concept.turns, 3);
  assert.equal(concept.duration_ms, 5000);
  assert.equal(rows.filter((row) => row.step === "programático: composição").length, 2, "uma linha por chamada");
  assert.ok(rows.some((row) => row.step === "conceito (Diretor Criativo) (auxiliar)" && row.model === "claude-haiku"));
  assert.equal(new Set(rows.map((row) => row.id)).size, rows.length, "ids únicos e determinísticos");
});

test("vídeo: Codex (imagens de conceito) fica como Codex por assinatura, sem equivalente inventado", () => {
  const rows = usageRows(videoUsageFrom([{ step: "imagem (Codex)", engine: "codex", usage: { inputTokens: 300, cachedInputTokens: 0, outputTokens: 40, ms: 9000, model: "gpt-6.2-sol" } }]), context);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].provider, "codex");
  assert.equal(rows[0].auth_mode, "assinatura");
  assert.equal(rows[0].equivalent_usd, null);
  assert.equal(rows[0].charged_usd, null);
});

test("vídeo: a sessão do estúdio entra com o custo de tabela da sessão e não medido fica null", () => {
  const rows = usageRows(videoUsageFrom([], [
    { step: "estúdio do Claude", model: "claude-opus-5-5", input: 900000, cached: 800000, cacheWrite: 90000, newInput: 10000, output: 40000, thinking: null, turns: 38, ms: 1500000, costUSD: 2.5 },
    { step: "estúdio do Claude (refação)", model: "claude-opus-5-5", input: 1000, cached: 0, output: 10, turns: 1, ms: 100, costUSD: null },
  ]), context);
  const studio = rows.find((row) => row.step === "estúdio do Claude");
  assert.equal(studio.equivalent_usd, 2.5);
  assert.equal(studio.turns, 38);
  assert.equal(studio.reasoning_tokens, null);
  assert.equal(rows.find((row) => row.step === "estúdio do Claude (refação)").equivalent_usd, null);
});

test("vídeo: sem chamadas, nada é registrado", () => {
  assert.deepEqual(usageRows(videoUsageFrom([], []), context), []);
});

test("piloto de vídeo: anota toda chamada e registra no fim da peça (enviada, retida ou interrompida) e da refação", async () => {
  const source = await readFile(new URL("../scripts/editorial/codex-social-video.mjs", import.meta.url), "utf8");
  assert.match(source, /AI_CALLS\.push\(\{ step: options\.step/);
  assert.match(source, /action: "ai_usage_record", rows/);
  // Peça (caminho clássico), peça (arquitetura unificada, que retorna antes do finally clássico) e refação.
  assert.equal((source.match(/await recordVideoUsage\(/g) ?? []).length, 3, "peça clássica, peça unificada e refação");
  assert.match(source, /\} finally \{\n      await recordVideoUsage\(\{ workspaceId, idea, runId: usageRunId/, "a arquitetura unificada também registra o consumo");
  assert.match(source, /finally \{\n    await recordVideoUsage\(\{ workspaceId, idea, runId: usageRunId/);
  assert.match(source, /step: "pesquisa", engine: "claude"/);
  const studio = await readFile(new URL("../scripts/editorial/programmatic-studio.mjs", import.meta.url), "utf8");
  assert.match(studio, /STUDIO_CALLS\.push\(/);
  assert.match(studio, /total_cost_usd/);
});
