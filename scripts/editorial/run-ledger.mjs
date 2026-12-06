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
  if (/^DIRETOR_INDISPONIVEL/.test(text)) return "diretor_indisponivel";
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
  // Relay (06/12/2026): etapa só com o TOTAL do agente (sem divisão) entra em agentTokens — não vira entrada/saída inventada
  // nem some do resumo; unsplitCalls conta as chamadas cuja divisão é "indisponível".
  const sum = (filter) => Object.entries(usage).filter(([step]) => filter(step)).reduce((acc, [, item]) => {
    const split = item.inputTokens !== null && item.inputTokens !== undefined || item.outputTokens !== null && item.outputTokens !== undefined;
    return {
      input: acc.input + (split ? Math.max(0, (item.inputTokens ?? 0) - (item.cachedInputTokens ?? 0)) : 0), cache: acc.cache + (split ? item.cachedInputTokens ?? 0 : 0), output: acc.output + (split ? item.outputTokens ?? 0 : 0), calls: acc.calls + (item.calls ?? 0),
      agentTokens: acc.agentTokens + (split ? 0 : item.totalTokens ?? 0), unsplitCalls: acc.unsplitCalls + (split ? 0 : item.calls ?? 0),
    };
  }, { input: 0, cache: 0, output: 0, calls: 0, agentTokens: 0, unsplitCalls: 0 });
  const total = sum(() => true);
  const visual = sum((step) => IMAGE_STEPS.test(step));
  const reviews = sum((step) => REVIEW_STEPS.test(step));
  const other = { input: total.input - visual.input - reviews.input, cache: total.cache - visual.cache - reviews.cache, output: total.output - visual.output - reviews.output, calls: total.calls - visual.calls - reviews.calls,
    agentTokens: total.agentTokens - visual.agentTokens - reviews.agentTokens, unsplitCalls: total.unsplitCalls - visual.unsplitCalls - reviews.unsplitCalls };
  // Divisão entrada/cache/saída: "indisponível" quando alguma chamada só informou o total (não é zero).
  if (total.unsplitCalls) total.split = "indisponível em parte: entrada/cache/saída somam só as chamadas medidas por tipo; agentTokens = total informado pelo agente nas demais";
  // Sem chamada só-total (Codex, sempre por tipo): o formato fica o de antes.
  for (const item of [total, visual, reviews, other]) if (!item.unsplitCalls) { delete item.agentTokens; delete item.unsplitCalls; }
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

// ---------------------------------------------------------------- auditoria das composições (07/12/2026)
//
// Prova VWX-028: as 3 composições reprovadas e o motivo de cada uma não ficaram em lugar nenhum (só o contador). Agora
// cada execução tem uma pasta de auditoria: toda composição (aprovada ou reprovada), o veredito bruto de cada revisão e o
// pedido mandado a cada etapa. Homologação: imagens em resolução original, sem limpeza automática (a pasta é da prova).
// Produção: prévias de 720 px, apagadas depois de AUDIT_KEEP_DAYS dias ou quando a pasta passa de AUDIT_MAX_BYTES.

export const AUDIT_KEEP_DAYS = 7;
export const AUDIT_MAX_BYTES = 400 * 1024 * 1024;

/** Pasta de auditoria da execução. `full` = homologação (imagens originais). Nada aqui derruba a peça. */
export function createAudit({ root, runId, full = false }) {
  const dir = join(root, runId);
  let count = 0;
  const index = [];
  const write = async (name, data) => {
    try {
      await mkdir(dir, { recursive: true, mode: 0o750 });
      await writeFile(join(dir, name), data, { mode: 0o640 });
    } catch { /* auditoria nunca derruba a peça */ }
  };
  return {
    dir, full, index,
    /** Composição renderizada: `image` (base64, original) e `preview` (base64, 720 px). */
    async composition({ label, image, preview, meta = {} }) {
      count += 1;
      const name = `${String(count).padStart(2, "0")}-${String(label).replace(/[^\w.-]+/g, "-").slice(0, 60)}.jpg`;
      const data = full ? image : preview ?? image;
      if (data) await write(name, Buffer.from(data, "base64"));
      index.push({ file: name, ...meta });
      await write("indice.json", JSON.stringify(index, null, 1));
      return name;
    },
    /** Texto/JSON bruto (pedido, veredito, contrato). */
    async record(name, value) {
      await write(String(name).replace(/[^\w.-]+/g, "-").slice(0, 80), typeof value === "string" ? value : JSON.stringify(value, null, 1));
    },
  };
}

/** Retenção da auditoria de produção: pastas com mais de `keepDays` dias e, passando de `maxBytes`, as mais antigas. */
export async function pruneAudit(root, { now = Date.now(), keepDays = AUDIT_KEEP_DAYS, maxBytes = AUDIT_MAX_BYTES } = {}) {
  const removed = [];
  try {
    const runs = [];
    for (const name of await readdir(root)) {
      const dir = join(root, name);
      const info = await stat(dir);
      if (!info.isDirectory()) continue;
      let bytes = 0;
      for (const file of await readdir(dir)) bytes += (await stat(join(dir, file))).size;
      runs.push({ dir, name, mtimeMs: info.mtimeMs, bytes });
    }
    runs.sort((a, b) => a.mtimeMs - b.mtimeMs);
    let total = runs.reduce((sum, run) => sum + run.bytes, 0);
    for (const run of runs) {
      if (now - run.mtimeMs > keepDays * 86_400_000 || total > maxBytes) {
        await rm(run.dir, { recursive: true, force: true });
        total -= run.bytes;
        removed.push(run.name);
      }
    }
  } catch { /* nada a limpar */ }
  return removed;
}
