// HISTÓRICO DAS ESTRATÉGIAS (08/12/2026, PBC-036). O designer programático parecia "o caminho barato" por não gerar imagem
// paga — e custou US$ 1,23 de equivalente de assinatura na PBC-036 (arte 6,2), contra US$ 0,62 da peça completa da CMKV-030b
// (arte 7,2, aprovada e publicada). O Diretor passa a receber, por estratégia, a EVIDÊNCIA das execuções anteriores: nota de
// arte, aprovação do motor e do cliente, tempo, chamadas e CUSTO TOTAL (gasto direto + equivalente das sessões por
// assinatura). Evidência, nunca regra: com poucas execuções a linha diz quantas são, e nenhuma estratégia sai da oferta.
// Arquivo: <agentHome>/strategy-history.json (uma linha por execução; o mais novo por último, até MAX_ENTRIES) + a semente
// versionada em config/strategy-history-seed.json (provas medidas antes deste registro existir, com a fonte).
// JavaScript puro (host), sem chamada de IA.

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export const MAX_ENTRIES = 300;
const num = (value) => (Number.isFinite(Number(value)) && value !== null && value !== "" ? Number(value) : null);
const money = (value) => (value === null ? "?" : `US$ ${value.toFixed(2).replace(".", ",")}`);
const grade = (value) => String(Math.round(value * 10) / 10).replace(".", ",");

/** Uma execução normalizada (campos sem medida ficam null — nunca zero inventado). */
export function strategyRecord(raw = {}) {
  const direct = num(raw.directUsd);
  const equivalent = num(raw.equivalentUsd);
  return {
    at: String(raw.at ?? new Date().toISOString()).slice(0, 25),
    workspaceId: String(raw.workspaceId ?? "").slice(0, 80) || null,
    brand: String(raw.brand ?? "").slice(0, 60) || null,
    idea: String(raw.idea ?? "").slice(0, 60) || null,
    strategy: String(raw.strategy ?? ""),
    artMean: num(raw.artMean), reviewMean: num(raw.reviewMean),
    approvedByEngine: typeof raw.approvedByEngine === "boolean" ? raw.approvedByEngine : null,
    clientGrade: num(raw.clientGrade), clientApproved: typeof raw.clientApproved === "boolean" ? raw.clientApproved : null,
    durationMs: num(raw.durationMs), calls: num(raw.calls), paidImages: num(raw.paidImages),
    directUsd: direct, equivalentUsd: equivalent,
    totalUsd: direct === null && equivalent === null ? null : Math.round(((direct ?? 0) + (equivalent ?? 0)) * 10000) / 10000,
    // Total só é completo quando as duas partes foram medidas.
    totalComplete: direct !== null && equivalent !== null,
    experimental: raw.experimental === true,
    ...(raw.source ? { source: String(raw.source).slice(0, 200) } : {}),
  };
}

export async function loadStrategyHistory(file, seedFile) {
  const read = async (path) => { try { const data = JSON.parse(await readFile(path, "utf8")); return Array.isArray(data) ? data : []; } catch { return []; } };
  const seed = seedFile ? await read(seedFile) : [];
  const own = file ? await read(file) : [];
  return [...seed, ...own].map(strategyRecord).filter((item) => item.strategy);
}

/** Acrescenta uma execução (escrita atômica; o arquivo não cresce sem limite). */
export async function appendStrategyHistory(file, raw) {
  let list = [];
  try { const data = JSON.parse(await readFile(file, "utf8")); if (Array.isArray(data)) list = data; } catch { list = []; }
  list.push(strategyRecord(raw));
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  await writeFile(tmp, JSON.stringify(list.slice(-MAX_ENTRIES), null, 1), { mode: 0o644 });
  await rename(tmp, file);
}

/**
 * Linhas para o Diretor: por estratégia OFERECIDA, o resumo das execuções (todas as marcas; as desta marca marcadas) — nota
 * de arte, aprovação, tempo, custo total. Sem execução registrada: "sem evidência ainda" (não é demérito).
 */
export function strategyEvidenceLines(history, offered, { workspaceId, recent = 12 } = {}) {
  if (!offered?.length) return [];
  const lines = [];
  for (const id of offered) {
    const runs = (history ?? []).filter((item) => item.strategy === id).slice(-recent);
    if (!runs.length) { lines.push(`- ${id}: sem execução registrada ainda (sem evidência — não é demérito).`); continue; }
    const mean = (key) => { const values = runs.map((item) => item[key]).filter((value) => value !== null); return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null; };
    const range = (key) => { const values = runs.map((item) => item[key]).filter((value) => value !== null); return values.length > 1 ? ` (${grade(Math.min(...values))}–${grade(Math.max(...values))})` : ""; };
    const art = mean("artMean"), total = mean("totalUsd"), minutes = mean("durationMs"), calls = mean("calls");
    const engine = runs.filter((item) => item.approvedByEngine !== null);
    const client = runs.filter((item) => item.clientGrade !== null || item.clientApproved !== null);
    const mine = runs.filter((item) => workspaceId && item.workspaceId === workspaceId).length;
    const parts = [
      `${runs.length} execução(ões)${mine ? `, ${mine} desta marca` : ""}`,
      art !== null ? `arte média ${grade(art)}${range("artMean")}` : "arte sem medida",
      engine.length ? `aprovada pelo motor ${engine.filter((item) => item.approvedByEngine).length}/${engine.length}` : "",
      client.length ? `cliente: ${client.map((item) => (item.clientGrade !== null ? `nota ${grade(item.clientGrade)}` : item.clientApproved ? "aprovou" : "reprovou")).join(", ")}` : "",
      minutes !== null ? `tempo médio ${Math.round(minutes / 60000 * 10) / 10} min` : "",
      calls !== null ? `${Math.round(calls * 10) / 10} chamadas de IA em média` : "",
      total !== null ? `custo TOTAL médio ${money(total)}${runs.some((item) => item.totalUsd !== null && !item.totalComplete) ? " (parte sem medida)" : ""}` : "custo sem medida",
    ].filter(Boolean);
    lines.push(`- ${id}: ${parts.join(" · ")}.`);
  }
  return [
    "EVIDÊNCIA DE EXECUÇÕES ANTERIORES (por estratégia; custo TOTAL = gasto direto + equivalente das sessões por assinatura — sessão longa de código também custa; poucas execuções não são regra):",
    ...lines,
  ];
}
