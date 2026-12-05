import test from "node:test";
import assert from "node:assert/strict";

test("métricas: 1ª entrega × refação, sem resposta fora da conta, imagens geradas × usadas, tokens por etapa", async () => {
  const { creativeMetrics, imageUsage } = await import("../dist/application/creative-engine/creative-metrics.js");
  const gen = (ok, failed = 0) => [...Array(ok).fill({ step: "base visual", outcome: "ok" }), ...Array(failed).fill({ step: "base visual", outcome: "failed" })];
  // RA: 7 imagens geradas, 1 usada (caso real do diagnóstico).
  assert.deepEqual(imageUsage({ trace: { operations: gen(7, 2) }, screens: [{ baseUrl: "x" }, {}, {}] }), { generated: 7, used: 1 });
  // Refação reaproveitou a base aprovada: não conta como imagem nova usada.
  assert.deepEqual(imageUsage({ trace: { operations: [...gen(1), { operation: "reuse_base", outcome: "ok" }] }, screens: [{ baseUrl: "a" }, { baseUrl: "b" }] }), { generated: 1, used: 1 });
  const rows = [
    { workspaceId: "w", publicationId: "p1", decision: "approve", creative: { trace: { operations: gen(1) }, screens: [{ baseUrl: "a" }], codexUsage: { imagem: { calls: 1, inputTokens: 100, cachedInputTokens: 50, outputTokens: 10 } } } },
    { workspaceId: "w", publicationId: "p2", decision: "reject", creative: { trace: { operations: gen(3) }, screens: [{ baseUrl: "a" }], preflightAvoided: 2 } },
    { workspaceId: "w", publicationId: "p3", decision: "approve", creative: { redoVerification: { status: "fixed" } } },
    { workspaceId: "w", publicationId: "p4", decision: null },
  ];
  const redos = [{ workspaceId: "w", publicationId: "p2", resultPublicationId: "p3", status: "done" }, { workspaceId: "w", publicationId: "p9", status: "failed" }];
  const m = creativeMetrics(rows, redos).w;
  assert.equal(m.deliveries, 3, "sem decisão não conta");
  assert.deepEqual(m.first, { total: 2, approved: 1 });
  assert.deepEqual(m.redo, { total: 1, approved: 1 });
  assert.equal(m.firstDeliveryApprovalPct, 50);
  assert.equal(m.redoApprovalPct, 100);
  assert.deepEqual(m.images, { generated: 4, used: 2 });
  assert.equal(m.imagesUsedPct, 50);
  assert.equal(m.tokens.imagem.inputTokens, 100);
  assert.equal(m.preflightAvoided, 2);
  assert.equal(m.redoVerification.fixed, 1);
  assert.equal(m.redos.requested, 2);
  assert.equal(m.redos.failed, 1);
  assert.deepEqual(m.targets, { firstDeliveryApprovalPct: 90, imagesUsedPct: 85 });
});
