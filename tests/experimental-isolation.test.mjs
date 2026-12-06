import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// PROVA EXPERIMENTAL (06/12/2026): a decisão humana de uma peça experimental (payload.experimental = true) nunca ensina a
// memória criativa nem entra nas métricas de produção — as três consultas de decisões do backend do piloto filtram.
test("backend: memória de imagem, memória de vídeo e métricas ignoram peças experimentais", () => {
  const backend = readFileSync("scripts/editorial/codex-social-backend.mjs", "utf8");
  assert.match(backend, /const NOT_EXPERIMENTAL = "coalesce\(p\.source_artifacts->0->'payload'->>'experimental', ''\) <> 'true'";/);
  const decisionQueries = backend.match(/q\.decision is not null and q\.decided_at > now\(\) - (?:interval '60 days'|make_interval\(days => \$3\))[^`]*/g) ?? [];
  assert.equal(decisionQueries.length, 3, "três consultas de decisões (memória de imagem, de vídeo e métricas)");
  for (const query of decisionQueries) assert.match(query, /and \$\{NOT_EXPERIMENTAL\}/, query.slice(0, 120));
});
