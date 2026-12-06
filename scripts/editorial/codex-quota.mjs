// COTA DO CODEX — estado persistido e leitura sem custo (06/12/2026).
//
// Antes: cada processo (rodada das 18:15, refação a cada ~2 min, prova experimental) só descobria a cota esgotada DEPOIS
// de uma chamada falhar — e, no caminho até ela, ainda rodava a pesquisa de fatos (Claude). A semana de 06/12 ficou com a
// cota em 100% até 10/12, e cada rodada repetia a descoberta.
//
// Agora:
// - quem descobre a cota esgotada grava o estado (até quando está bloqueada) em /var/lib/vorix-codex/codex-quota.json;
// - o horário de liberação vem do próprio Codex (`account/rateLimits/read` do app-server — leitura de conta, não gasta
//   tokens); sem leitura, um recuo curto (QUOTA_FALLBACK_MINUTES) — nunca um bloqueio longo inventado;
// - todo processo lê o estado ANTES de chamar o Codex: bloqueado, nem tenta (a peça pausa com COTA_CODEX, retomável);
// - passou o horário, o estado deixa de valer sozinho (nenhuma ação manual).
// Nada aqui contorna limite: só evita chamada que certamente falharia.
// JavaScript puro (roda no host, sem dist/).

import { spawn } from "node:child_process";
import { readFile, rename, writeFile } from "node:fs/promises";

export const QUOTA_FALLBACK_MINUTES = 30;

/** Estado gravado: { blockedUntil (ISO), message, source, recordedAt } — ou undefined. */
export async function readQuotaState(file) {
  try {
    const state = JSON.parse(await readFile(file, "utf8"));
    return state && typeof state.blockedUntil === "string" && !Number.isNaN(Date.parse(state.blockedUntil)) ? state : undefined;
  } catch { return undefined; }
}

/** Mensagem de bloqueio se o estado ainda vale em `now`; senão undefined. */
export function quotaBlocked(state, now = Date.now()) {
  if (!state || Date.parse(state.blockedUntil) <= now) return undefined;
  return `${state.message || "Cota do Codex (GPT) esgotada"} — bloqueada até ${state.blockedUntil} (estado gravado: nenhuma chamada feita)`;
}

export async function writeQuotaState(file, state) {
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(state, null, 1), { mode: 0o644 });
  await rename(temp, file);
}

/**
 * Interpreta a resposta de `account/rateLimits/read`. Devolve { windows: [{ name, usedPercent, resetsAt }], allowed, exhausted }
 * — `exhausted` = alguma janela em 100% ou a conta diz que o uso normal não é permitido. Campos ausentes: tolera.
 */
export function parseRateLimits(result) {
  const limits = result?.rateLimits ?? result ?? {};
  const windows = ["primary", "secondary"].map((name) => {
    const item = limits[name];
    if (!item || typeof item !== "object") return undefined;
    const used = Number(item.usedPercent ?? item.used_percent);
    const reset = item.resetsAt ?? item.resets_at;
    const resetsAt = typeof reset === "number" ? new Date(reset < 1e12 ? reset * 1000 : reset).toISOString() : typeof reset === "string" && !Number.isNaN(Date.parse(reset)) ? new Date(reset).toISOString() : undefined;
    return { name, usedPercent: Number.isFinite(used) ? used : undefined, ...(resetsAt ? { resetsAt } : {}) };
  }).filter(Boolean);
  const allowedRaw = result?.ordinaryUsageAllowed ?? limits.ordinaryUsageAllowed;
  const allowed = typeof allowedRaw === "boolean" ? allowedRaw : undefined;
  const full = windows.filter((item) => (item.usedPercent ?? 0) >= 100);
  return { windows, allowed, exhausted: full.length > 0 || allowed === false, blockedUntil: (full.length ? full : allowed === false ? windows : []).map((item) => item.resetsAt).filter(Boolean).sort().at(-1) };
}

/**
 * Lê a cota pelo app-server do Codex (JSON-RPC por stdin/stdout). `command`/`args` = como iniciar o app-server com o
 * usuário e o HOME do agente. Falhou (sem binário, sem login, tempo esgotado): undefined — quem chama segue como antes.
 */
export function readRateLimits({ command, args, timeoutMs = 25000 }) {
  return new Promise((resolve) => {
    let child;
    try { child = spawn(command, args, { stdio: ["pipe", "pipe", "ignore"] }); } catch { resolve(undefined); return; }
    let buffer = "";
    let done = false;
    const finish = (value) => { if (done) return; done = true; clearTimeout(timer); try { child.kill("SIGTERM"); } catch { /* já saiu */ } resolve(value); };
    const timer = setTimeout(() => finish(undefined), timeoutMs);
    child.on("error", () => finish(undefined));
    child.on("exit", () => finish(undefined));
    child.stdout.on("data", (chunk) => {
      buffer += chunk;
      for (const line of buffer.split("\n").slice(0, -1)) {
        try { const message = JSON.parse(line); if (message?.id === 2) finish(message.error ? undefined : parseRateLimits(message.result)); } catch { /* linha parcial ou não-JSON */ }
      }
      buffer = buffer.slice(buffer.lastIndexOf("\n") + 1);
    });
    const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
    send({ method: "initialize", id: 1, params: { clientInfo: { name: "vorix-editorial", title: "Vorix editorial", version: "1" } } });
    send({ method: "initialized" });
    send({ method: "account/rateLimits/read", id: 2 });
  });
}

/**
 * Grava o bloqueio descoberto agora (mensagem do erro). O horário vem da leitura da conta; sem ela, recuo curto.
 * Devolve o estado gravado.
 */
export async function recordQuotaExhausted(file, message, { limits, now = Date.now() } = {}) {
  const fromAccount = limits?.exhausted && limits.blockedUntil && Date.parse(limits.blockedUntil) > now ? limits.blockedUntil : undefined;
  const state = { blockedUntil: fromAccount ?? new Date(now + QUOTA_FALLBACK_MINUTES * 60000).toISOString(), message: String(message ?? "Cota do Codex (GPT) esgotada").slice(0, 300),
    source: fromAccount ? "account/rateLimits/read" : `recuo de ${QUOTA_FALLBACK_MINUTES} min (leitura da conta indisponível)`, recordedAt: new Date(now).toISOString(),
    ...(limits?.windows?.length ? { windows: limits.windows } : {}) };
  await writeQuotaState(file, state);
  return state;
}

/**
 * PROVA EXPERIMENTAL (comparativa, art-studio): só roda com folga — a produção normal tem prioridade. Recusa com o motivo:
 * conta sem uso normal, alguma janela acima de `maxUsedPercent`, ou dentro da janela de proteção das rodadas normais
 * (`productionSlotsUtc`, ex.: ["21:15"]). Sem leitura da conta: recusa (fail-closed — experimento não arrisca a produção).
 */
export function experimentGate(limits, { maxUsedPercent = 70, productionSlotsUtc = [], guardMinutes = 90, now = new Date() } = {}) {
  if (!limits) return { ok: false, reason: "não foi possível ler a cota da conta (account/rateLimits/read) — experimento não roda sem medir" };
  if (limits.exhausted) return { ok: false, reason: `cota esgotada${limits.blockedUntil ? ` até ${limits.blockedUntil}` : ""}` };
  const high = limits.windows.filter((item) => (item.usedPercent ?? 0) > maxUsedPercent);
  if (high.length) return { ok: false, reason: `uso acima de ${maxUsedPercent}% (${high.map((item) => `${item.name} ${item.usedPercent}%`).join(", ")}) — a folga fica para a produção normal` };
  const minutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  for (const slot of productionSlotsUtc) {
    const [h, m] = slot.split(":").map(Number);
    const start = h * 60 + m;
    const delta = (start - minutes + 1440) % 1440;
    if (delta <= guardMinutes || (1440 - delta) <= 60) return { ok: false, reason: `perto da rodada normal das ${slot} UTC — experimento fica fora de ${guardMinutes} min antes a 60 min depois` };
  }
  return { ok: true, reason: `folga: ${limits.windows.map((item) => `${item.name} ${item.usedPercent ?? "?"}%`).join(", ")}` };
}
