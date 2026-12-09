/**
 * MÉTRICAS DO MOTOR CRIATIVO (05/12/2026) — agregação pura sobre o que já está gravado (aprovações do WhatsApp,
 * refações e o registro criativo de cada peça). Sem decisão = fora da conta (sem resposta NÃO é aprovação).
 *
 * Metas do projeto: 90% de aprovação na primeira entrega; 85% das imagens geradas usadas na peça final.
 */

type Op = { step?: string; operation?: string; outcome?: string; detail?: string; image?: { event?: string; round?: number; kit?: number } };
type UsageRow = { calls?: number; inputTokens?: number; cachedInputTokens?: number; outputTokens?: number };
export type MetricsCreative = {
  trace?: { operations?: Op[] };
  screens?: Array<{ baseUrl?: string } | null>;
  codexUsage?: Record<string, UsageRow>;
  preflightAvoided?: number;
  redoVerification?: { status?: string };
  runSummary?: { images?: { version?: number; generated?: number; used?: number } };
} | null | undefined;

export type MetricsRow = { workspaceId: string; publicationId: string; decision: string; decidedAt?: unknown; creative?: MetricsCreative };
export type MetricsRedo = { workspaceId: string; publicationId: string; resultPublicationId?: string | null; status: string };

const pct = (part: number, total: number) => (total ? Math.round((part / total) * 1000) / 10 : null);

/** Imagens geradas pela IA × usadas na arte final, a partir do rastro da peça. */
export function imageUsage(creative: MetricsCreative): { generated: number; used: number } {
  // CONTA ÚNICA (09/12/2026, PBC-036c): o piloto grava a conta de todas as rotas (image-accounting.mjs, versão 2).
  const summary = creative?.runSummary?.images;
  if (summary?.version === 2 && Number.isFinite(summary.generated) && Number.isFinite(summary.used)) return { generated: Number(summary.generated), used: Math.min(Number(summary.used), Number(summary.generated)) };
  const ops = Array.isArray(creative?.trace?.operations) ? creative.trace.operations : [];
  const legacyGenerated = ops.filter((op) => op?.step === "base visual" && op?.outcome === "ok").length;
  const screens = Array.isArray(creative?.screens) ? creative.screens : [];
  // Tela final com base da IA (baseUrl gravado) = imagem gerada usada; reaproveitada da versão anterior não é nova.
  const reused = ops.filter((op) => op?.operation === "reuse_base" && op?.outcome === "ok").length;
  const legacyUsed = Math.min(Math.max(0, screens.filter((screen) => screen?.baseUrl).length - reused), legacyGenerated);
  // Registro anterior à conta única: a peça por estratégia (GPT Image pela API direta) e a rodada aprovada, pelo texto.
  const strategy = ops.filter((op) => op?.operation === "creative_strategy_production");
  const rounds = new Set(strategy.filter((op) => op.outcome === "ok" && /GPT Image pela API direta/.test(String(op.detail ?? ""))).map((op) => Number(String(op.detail).match(/\brodada (\d+)\b/)?.[1] ?? 0)));
  const approved = strategy.map((op) => Number(String(op.detail ?? "").match(/peça aprovada na rodada (\d+)/)?.[1] ?? 0)).filter((round) => round && rounds.has(round));
  return { generated: legacyGenerated + rounds.size, used: legacyUsed + Math.min(1, approved.length) };
}

type Bucket = {
  deliveries: number;
  first: { total: number; approved: number };
  redo: { total: number; approved: number };
  redos: { requested: number; done: number; failed: number; pending: number; running: number };
  images: { generated: number; used: number };
  tokens: Record<string, Required<UsageRow>>;
  preflightAvoided: number;
  redoVerification: { fixed: number; not_fixed: number; inconclusive: number };
};

export function creativeMetrics(rows: readonly MetricsRow[], redos: readonly MetricsRedo[] = []) {
  const redoResults = new Set(redos.map((item) => item.resultPublicationId).filter(Boolean));
  const out: Record<string, Bucket> = {};
  const bucket = (id: string) => (out[id] ??= {
    deliveries: 0, first: { total: 0, approved: 0 }, redo: { total: 0, approved: 0 },
    redos: { requested: 0, done: 0, failed: 0, pending: 0, running: 0 }, images: { generated: 0, used: 0 },
    tokens: {}, preflightAvoided: 0, redoVerification: { fixed: 0, not_fixed: 0, inconclusive: 0 },
  });
  for (const row of rows) {
    if (row.decision !== "approve" && row.decision !== "reject") continue;
    const b = bucket(row.workspaceId);
    b.deliveries += 1;
    const kind = redoResults.has(row.publicationId) ? b.redo : b.first;
    kind.total += 1;
    if (row.decision === "approve") kind.approved += 1;
    const usage = imageUsage(row.creative);
    b.images.generated += usage.generated;
    b.images.used += usage.used;
    for (const [step, value] of Object.entries(row.creative?.codexUsage ?? {})) {
      const t = (b.tokens[step] ??= { calls: 0, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 });
      t.calls += Number(value?.calls) || 0; t.inputTokens += Number(value?.inputTokens) || 0;
      t.cachedInputTokens += Number(value?.cachedInputTokens) || 0; t.outputTokens += Number(value?.outputTokens) || 0;
    }
    b.preflightAvoided += Number(row.creative?.preflightAvoided) || 0;
    const status = row.creative?.redoVerification?.status;
    if (status === "fixed" || status === "not_fixed" || status === "inconclusive") b.redoVerification[status] += 1;
  }
  for (const redo of redos) {
    const b = bucket(redo.workspaceId);
    b.redos.requested += 1;
    if (redo.status === "done" || redo.status === "failed" || redo.status === "pending" || redo.status === "running") b.redos[redo.status] += 1;
  }
  return Object.fromEntries(Object.entries(out).map(([workspaceId, b]) => [workspaceId, {
    ...b,
    firstDeliveryApprovalPct: pct(b.first.approved, b.first.total),
    redoApprovalPct: pct(b.redo.approved, b.redo.total),
    imagesUsedPct: pct(b.images.used, b.images.generated),
    targets: { firstDeliveryApprovalPct: 90, imagesUsedPct: 85 },
  }]));
}
