// REGISTRO PROGRESSIVO DA EXECUÇÃO (06/12/2026).
//
// O runSummary de 05/12 só era gravado quando a peça terminava. Execução pausada por cota, que falhou, foi reprovada ou
// foi interrompida não deixava rastro: plano, decisões do Diretor, memória, ferramentas, tokens, imagens geradas e
// descartadas sumiam. Aqui, cada execução grava checkpoints num arquivo próprio (host, fora do banco) e, ao parar, o
// motivo e o estado para retomada. A retomada aponta para a execução anterior (resumeOf) e conta só o que ELA consumiu:
// nada é somado duas vezes.

import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const LEDGER_KEEP_DAYS = 14;

/** Classe da interrupção pelo erro que parou a execução. */
export function interruptionKind(message) {
  const text = String(message ?? "");
  if (/^COTA_CODEX|cota|weekly limit|usage limit/i.test(text)) return "pausa_cota";
  if (/^QUALITY_GATE/.test(text)) return "reprovacao_quality_gate";
  if (/^REFACAO_VALIDACAO_PENDENTE/.test(text)) return "validacao_pendente";
  if (/^REFACAO_/.test(text)) return "refacao_nao_comprovada";
  if (/excedeu o horário|timeout|ETIMEDOUT|SIGTERM|SIGKILL/i.test(text)) return "interrompida_tempo";
  return "falha";
}

const IMAGE_STEPS = /^imagem/;
const REVIEW_STEPS = /^revisao|^redo-verify|^verifica/;

/**
 * Tokens por categoria a partir do uso por etapa do Codex ({ etapa: { calls, inputTokens, cachedInputTokens, outputTokens } }).
 * input = entrada SEM cache; cache = entrada servida do cache; output = saída. Por destino: geração visual, revisões,
 * Diretor/texto; e o consumo DESPERDIÇADO (gerações descartadas, proporcional) — refação e execução interrompida
 * entram como rótulo da execução inteira.
 */
export function tokenBreakdown(usage = {}, { redo = false, interrupted = false, generated = 0, used = 0 } = {}) {
  const sum = (filter) => Object.entries(usage).filter(([step]) => filter(step)).reduce((acc, [, item]) => ({
    input: acc.input + Math.max(0, (item.inputTokens ?? 0) - (item.cachedInputTokens ?? 0)), cache: acc.cache + (item.cachedInputTokens ?? 0), output: acc.output + (item.outputTokens ?? 0), calls: acc.calls + (item.calls ?? 0),
  }), { input: 0, cache: 0, output: 0, calls: 0 });
  const total = sum(() => true);
  const visual = sum((step) => IMAGE_STEPS.test(step));
  const reviews = sum((step) => REVIEW_STEPS.test(step));
  const other = { input: total.input - visual.input - reviews.input, cache: total.cache - visual.cache - reviews.cache, output: total.output - visual.output - reviews.output, calls: total.calls - visual.calls - reviews.calls };
  const discardedShare = generated > 0 ? Math.max(0, generated - used) / generated : 0;
  const wasted = { input: Math.round(visual.input * discardedShare), cache: Math.round(visual.cache * discardedShare), output: Math.round(visual.output * discardedShare) };
  return { total, visualGeneration: visual, reviews, directorAndText: other, wastedOnDiscardedImages: wasted, ...(redo ? { redo: total } : {}), ...(interrupted ? { interrupted: total } : {}) };
}

export function newRunId(workspaceId, now = new Date()) {
  return `${now.toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}-${String(workspaceId).slice(-6)}-${Math.random().toString(36).slice(2, 6)}`;
}

/** Ledger em memória + gravação atômica a cada checkpoint. */
export function createLedger({ dir, workspaceId, slot, idea, redoJobId, resumeOf }) {
  const entry = {
    version: 1, runId: newRunId(workspaceId), workspaceId, slot, idea: idea ? { id: idea.id, externalId: idea.externalId, title: String(idea.title ?? "").slice(0, 120) } : undefined,
    ...(redoJobId ? { redoJobId } : {}), ...(resumeOf ? { resumeOf } : {}),
    startedAt: new Date().toISOString(), updatedAt: new Date().toISOString(), status: "running", stage: "inicio", checkpoints: [],
  };
  const file = join(dir, `${entry.runId}.json`);
  let writing = Promise.resolve();
  const persist = () => {
    const snapshot = JSON.stringify(entry);
    writing = writing.then(async () => {
      await mkdir(dir, { recursive: true, mode: 0o750 });
      await writeFile(`${file}.tmp`, snapshot, { mode: 0o640 });
      await rename(`${file}.tmp`, file);
    }).catch(() => { /* registro nunca derruba a peça */ });
    return writing;
  };
  return {
    entry, file,
    /** Checkpoint: etapa concluída + dados novos (substituem os anteriores das mesmas chaves). */
    checkpoint(stage, data = {}) {
      Object.assign(entry, data, { stage, updatedAt: new Date().toISOString() });
      entry.checkpoints.push({ stage, at: entry.updatedAt });
      return persist();
    },
    finish(status, data = {}) {
      Object.assign(entry, data, { status, updatedAt: new Date().toISOString(), finishedAt: new Date().toISOString() });
      return persist();
    },
    flush: () => writing,
  };
}

/** Execução anterior interrompida da MESMA pauta (para a retomada apontar para ela, sem somar o consumo dela). */
export async function findInterrupted(dir, workspaceId, ideaId) {
  if (!ideaId) return undefined;
  try {
    const names = (await readdir(dir)).filter((name) => name.endsWith(".json")).sort().reverse().slice(0, 200);
    const same = [];
    for (const name of names) {
      const entry = JSON.parse(await readFile(join(dir, name), "utf8"));
      if (entry.workspaceId === workspaceId && entry.idea?.id === ideaId) same.push(entry);
    }
    // A MAIS RECENTE da pauta decide (pelo início, não pelo nome do arquivo).
    const last = same.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)) || String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
    return last?.status === "interrupted" ? last.runId : undefined;
  } catch { /* sem histórico */ }
  return undefined;
}

/** Limpeza: registros com mais de LEDGER_KEEP_DAYS dias. */
export async function pruneLedger(dir, now = Date.now()) {
  try {
    for (const name of await readdir(dir)) {
      const file = join(dir, name);
      if (now - (await stat(file)).mtimeMs > LEDGER_KEEP_DAYS * 86_400_000) await rm(file, { force: true });
    }
  } catch { /* nada a limpar */ }
}
