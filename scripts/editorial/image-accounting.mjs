// CONTABILIDADE DE IMAGENS DA EXECUÇÃO (09/12/2026, PBC-036c): o registro dizia "generated: 0" com 1 imagem paga da API
// direta — só o passo antigo "base visual" era contado; a peça completa (API direta ou ferramenta nativa do Codex) e a
// versão usada pela estratégia ficavam fora. Agora UMA conta para o registro da execução, o resumo da peça e as métricas:
//   solicitadas = chamadas ao gerador (geradas + falhas + recusadas); geradas = imagens novas devolvidas; reaproveitadas =
//   original gravada (retomada), sem chamada; usadas = as que estão na arte final; reprovadas = geradas cuja versão o
//   Quality Gate reprovou; descartadas = geradas/reaproveitadas que não ficaram na arte final; falhas = sem imagem.
// Fonte: o campo `image` que o piloto grava em cada operação ({ event, round, provider }). Execução gravada antes deste
// campo: a mesma conta pelo texto das operações (só o que o texto comprova; o resto fica como estava).
// JavaScript puro (host e testes).

const ROUND_RE = /\brodada (\d+)\b/;
const roundOf = (op) => Number(op?.image?.round ?? op?.detail?.match?.(ROUND_RE)?.[1] ?? 0) || 0;

/** Eventos de imagem de uma operação: o campo gravado ou, em registro antigo, o que o texto da operação comprova. */
function eventsOf(op) {
  if (op?.image && typeof op.image === "object" && op.image.event) return [op.image];
  const detail = String(op?.detail ?? "");
  if (op?.step === "base visual") {
    if (op.outcome === "ok") return [{ event: "generated", round: 0, provider: "base_visual", legacy: true }];
    if (op.outcome === "failed") return [{ event: "failed", round: 0, provider: "base_visual", legacy: true }];
    return [];
  }
  if (op?.operation !== "creative_strategy_production") return [];
  if (op.outcome === "ok" && /GPT Image pela API direta/.test(detail)) return [{ event: "generated", round: roundOf(op), provider: "openai_images", inferred: true }];
  if (op.outcome === "ok" && /RETOMADA — imagem ORIGINAL gravada/.test(detail)) return [{ event: "reused", round: roundOf(op), provider: "openai_images", inferred: true }];
  if (op.outcome === "kept" && /o provedor recusou .* \(nenhuma imagem, nenhum custo\)/.test(detail)) return [{ event: "refused", round: roundOf(op), provider: "openai_images", inferred: true }];
  const approved = detail.match(/peça aprovada na rodada (\d+)/);
  if (op.outcome === "ok" && approved) return [{ event: "used", round: Number(approved[1]), inferred: true }];
  return [];
}

/**
 * Conta as imagens de uma execução. `operations` = rastro do piloto; `results` = telas finais do pipeline antigo (a base
 * gerada usada aparece como `generation` não reaproveitada). Devolve a conta e a lista por provedor.
 */
export function imageAccounting(operations = [], { results = [] } = {}) {
  const events = [];
  const judged = [];
  for (const op of Array.isArray(operations) ? operations : []) {
    events.push(...eventsOf(op));
    // Veredito do Quality Gate por rodada da estratégia (gravado ou pelo texto "<estratégia> rN: …").
    if (op?.operation === "quality_gate") {
      const round = Number(op.image?.round ?? String(op.detail ?? "").match(/\br(\d+):/)?.[1] ?? 0) || 0;
      if (round) judged.push({ round, approved: op.outcome === "ok" });
    }
  }
  const count = (event, filter = () => true) => events.filter((item) => item.event === event && filter(item)).length;
  const strategyRounds = new Set(events.filter((item) => ["generated", "reused"].includes(item.event) && !item.legacy).map((item) => item.round));
  // Pipeline antigo: usada = tela final com base gerada (não reaproveitada); estratégia: a rodada aprovada que teve imagem.
  const legacyUsed = (Array.isArray(results) ? results : []).filter((item) => item?.generation && !item.generation.reused).length;
  const legacyReused = (Array.isArray(results) ? results : []).filter((item) => item?.generation?.reused).length;
  const strategyUsed = new Set(events.filter((item) => item.event === "used" && strategyRounds.has(item.round)).map((item) => item.round)).size;
  const generated = count("generated");
  const reused = count("reused") + legacyReused;
  const failed = count("failed");
  const refused = count("refused");
  // Fotografia gerada que entrou no kit da produção híbrida (passo "base visual") e está na versão aprovada.
  const kitUsed = events.filter((item) => item.event === "used").reduce((sum, item) => sum + (Number(item.kit) || 0), 0);
  const legacyGenerated = count("generated", (item) => item.legacy);
  const used = Math.min(generated + reused, Math.min(legacyGenerated, legacyUsed + kitUsed) + strategyUsed);
  const rejected = new Set(judged.filter((item) => !item.approved && strategyRounds.has(item.round)).map((item) => item.round)).size;
  const byProvider = {};
  for (const item of events) {
    const key = item.provider ?? "estrategia";
    const row = (byProvider[key] ??= { generated: 0, reused: 0, failed: 0, refused: 0 });
    if (item.event in row) row[item.event] += 1;
  }
  return {
    version: 2,
    requested: generated + failed + refused,
    generated, reused, used,
    discarded: Math.max(0, generated + reused - used),
    rejected, failed, refused,
    byProvider,
    ...(events.some((item) => item.inferred) ? { source: "texto das operações (registro anterior ao campo image)" } : {}),
  };
}
