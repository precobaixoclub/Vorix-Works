// Publicação removida das redes pelo cliente (payload.removedFromNetworksAt, 10/12/2026): a pauta volta ao Bolsão e a
// peça some do histórico do motor, mas as decisões do cliente continuam ensinando a memória criativa.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const backend = readFileSync(new URL("../scripts/editorial/codex-social-backend.mjs", import.meta.url), "utf8");
const container = readFileSync(new URL("../src/interfaces/api/di/container.ts", import.meta.url), "utf8");
const flag = "coalesce(source_artifacts->0->'payload'->>'removedFromNetworksAt', '') = ''";

function block(source, start, end) {
  const from = source.indexOf(start);
  assert.ok(from >= 0, `trecho ausente: ${start}`);
  const to = source.indexOf(end, from + start.length);
  return source.slice(from, to < 0 ? undefined : to);
}

test("removida das redes: as duas formas do filtro existem com a mesma chave", () => {
  assert.ok(backend.includes(`const NOT_REMOVED_PLAN = "${flag}";`));
  assert.ok(backend.includes(`const NOT_REMOVED = "${flag.replace("coalesce(source_artifacts", "coalesce(p.source_artifacts")}";`));
});

test("removida das redes: não conta como usada nem entra no histórico visual da seleção", () => {
  const select = block(backend, 'if (mode === "select") {', "const usedIds");
  assert.match(select, /idempotency_key like \$3 and \$\{NOT_REMOVED_PLAN\} order by created_at desc/);
});

test("removida das redes: a conferência não remarca a pauta como publicada", () => {
  const reconcile = block(backend, "async function reconcile()", "for (const row of rows)");
  assert.match(reconcile, /and \$\{NOT_REMOVED\}`/);
});

test("removida das redes: fora da variedade do calendário (imagem e vídeo), das cores recentes e do rodízio", () => {
  assert.match(block(backend, "async function nearbyPieces", "return rows.map"), /\$\{NOT_REMOVED_PLAN\}/);
  assert.match(block(backend, "async function videoRecentPieces", "return rows.map"), /\$\{NOT_REMOVED_PLAN\}/);
  assert.match(block(backend, "async function recentHeroColors", "return rows.map"), /\$\{NOT_REMOVED\}/);
  assert.match(backend, /'catalogProductCodes' and \$\{NOT_REMOVED_PLAN\} order by created_at desc limit 60/);
  assert.match(backend, /idempotency_key like \$3 and \$\{NOT_REMOVED_PLAN\}`, \[tenantId, workspaceId, `social:\$\{videoPrefix\}:%`\]/);
});

test("removida das redes: a memória criativa (decisões do cliente) NÃO é filtrada", () => {
  const memory = block(backend, "async function brandMemory()", "return ");
  assert.doesNotMatch(memory, /NOT_REMOVED/);
});

test("removida das redes: a API não remarca a pauta como publicada", () => {
  const complete = block(container, "completePublishedIdeas: async () => {", "return rowCount");
  assert.ok(complete.includes("coalesce(p.source_artifacts->0->'payload'->>'removedFromNetworksAt', '') = ''"));
});
