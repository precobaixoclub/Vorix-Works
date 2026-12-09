// PROVEDOR "RELAY" DE IA (06/12/2026, prova operacional com o Claude Code como motor — SÓ HOMOLOGAÇÃO).
// O motor continua o mesmo: em vez de `codex exec`, cada etapa de julgamento (Diretor, revisões, editor de layout,
// refação) grava um PEDIDO na pasta do relay — a instrução exata, o schema da resposta e as imagens — e espera a
// RESPOSTA. Quem responde é um agente isolado do Claude Code que só vê esse pedido (mesmo contrato do `codex exec
// --ephemeral`: instrução + imagens + schema → JSON). Nada é decidido fora do pedido.
// Liga com VORIX_AI_PROVIDER=relay (e VORIX_RELAY_DIR). Produção não define a chave: o Codex continua o provedor.
// A geração de foto (GPT Image) não tem equivalente no Claude: o adaptador declara a etapa indisponível.
// JavaScript puro (host).

import { copyFile, cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";

/** Modelo por papel: criação (Diretor, reescrita da refação) no forte; julgamentos no intermediário. */
export function relayModelFor(role, env = process.env) {
  return role === "creative" ? env.VORIX_RELAY_CREATIVE_MODEL || "opus" : env.VORIX_RELAY_ROUTINE_MODEL || "sonnet";
}

/** Orçamento da prova: número máximo de chamadas (o pedido além dele falha antes de ser gravado). */
export function relayBudget(env = process.env) {
  const calls = Number(env.VORIX_AI_MAX_CALLS);
  return { maxCalls: Number.isFinite(calls) && calls > 0 ? Math.floor(calls) : 12 };
}

const slug = (text) => String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "etapa";

/**
 * Cria o relay. `dir`: pasta da prova (pedidos numerados). `wait(ms)`: espera (injetável nos testes).
 * Cada pedido: <dir>/<NN>-<etapa>/pedido.json + imagens; a resposta chega em resposta.json ({ output, meta }).
 */
export function createRelay({ dir, timeoutMs = 45 * 60_000, pollMs = 3000, budget = relayBudget(), wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), now = () => Date.now() } = {}) {
  if (!dir) throw new Error("VORIX_RELAY_DIR obrigatório com VORIX_AI_PROVIDER=relay");
  let calls = 0;
  const log = [];
  return {
    get calls() { return calls; },
    /** Chamadas que ainda cabem no orçamento da execução (a rodada de melhoria só roda se couber designer + revisão). */
    get remaining() { return Math.max(0, budget.maxCalls - calls); },
    log,
    // `attach` (07/12/2026, designer programático): pasta copiada para <pedido>/kit — o agente trabalha nela e devolve o que
    // produziu em <pedido>/retorno antes da resposta. O piloto lê só o retorno (e renderiza ele mesmo, no contêiner isolado).
    async ask({ step, role = "routine", prompt, schema, images = [], attach, kind, limits }) {
      if (calls >= budget.maxCalls) throw new Error(`ORCAMENTO_IA: limite de ${budget.maxCalls} chamadas da prova atingido — etapa "${step}" não executada`);
      calls += 1;
      const id = `${String(calls).padStart(2, "0")}-${slug(step)}`;
      const folder = join(dir, id);
      await mkdir(folder, { recursive: true });
      const names = [];
      for (const [index, path] of images.entries()) {
        const name = `imagem-${String(index + 1).padStart(2, "0")}-${slug(basename(path, extname(path)))}${extname(path).toLowerCase() || ".jpg"}`;
        await copyFile(path, join(folder, name));
        names.push(name);
      }
      if (attach) await cp(attach, join(folder, "kit"), { recursive: true });
      const model = relayModelFor(role);
      const request = { id, step, role, model, createdAt: new Date(now()).toISOString(), images: names, schema, prompt, promptChars: prompt.length, ...(kind ? { kind } : {}), ...(attach ? { kit: "kit", returnDir: "retorno" } : {}), ...(limits ? { limits } : {}) };
      await writeFile(join(folder, "pedido.json"), JSON.stringify(request, null, 1));
      const started = now();
      for (;;) {
        const raw = await readFile(join(folder, "resposta.json"), "utf8").catch(() => undefined);
        if (raw) {
          let parsed;
          try { parsed = JSON.parse(raw); } catch { throw new Error(`Resposta do relay inválida (${id})`); }
          if (parsed?.error) throw new Error(`Relay: ${String(parsed.error).slice(0, 300)}`);
          if (!parsed?.output || typeof parsed.output !== "object") throw new Error(`Relay sem o objeto pedido (${id})`);
          const meta = { id, step, model: parsed.meta?.model ?? model, durationMs: now() - started, ...(parsed.meta ?? {}) };
          log.push(meta);
          return { output: parsed.output, meta, folder };
        }
        if (now() - started > timeoutMs) throw new Error(`Tempo limite do relay (${Math.round(timeoutMs / 60000)} min) em ${id}`);
        await wait(pollMs);
      }
    },
  };
}

/**
 * PROVEDOR "CLAUDE" DO SERVIDOR (07/12/2026, Codex sem cota): mesmo contrato do relay (ask → { output, meta }), mas
 * respondido SEM operador pelo Claude instalado no servidor (claude-ask.mjs: usuário isolado vorix-claude, só leitura,
 * schema imposto pelo CLI). O designer programático NÃO passa por aqui: roda no contêiner isolado com o agente Claude
 * (designerContainerSession) e só desconta o orçamento com `spend`. Liga com VORIX_AI_PROVIDER=claude; a produção não
 * define a chave (Codex continua o padrão). `ask` injetável nos testes.
 */
export const CLAUDE_QUOTA_FILE = "/var/lib/vorix-codex/claude-quota.json";

/**
 * COTA DO CLAUDE (07/12/2026): erro de limite de uso do CLI → estado { blockedUntil, message } (puro). O CLI informa o
 * reinício como "…limit reached|<epoch>"; sem horário, espera 60 min. Outros erros: undefined (não é cota).
 */
export function claudeLimitState(message, now = Date.now()) {
  const text = String(message ?? "");
  if (!/usage limit|limit reached|rate.?limit|hit your limit|out of (?:extra )?usage|\b429\b/i.test(text)) return undefined;
  const epoch = Number(text.match(/\|(\d{10})\b/)?.[1]);
  const until = Number.isFinite(epoch) && epoch * 1000 > now ? epoch * 1000 : now + 60 * 60_000;
  return { blockedUntil: new Date(until).toISOString(), message: "Cota da assinatura do Claude do servidor esgotada", source: "claude-cli", recordedAt: new Date(now).toISOString() };
}

/**
 * ORÇAMENTO POR EXECUÇÃO DE PEÇA (09/12/2026, rodada das 18:15 de 08/12): o piloto produz as 4 marcas no MESMO processo
 * (2 pares em paralelo) e o contador era um só — a CMKV encontrou o orçamento gasto pelas outras marcas (Diretor feito,
 * designer barrado) e a PBC ficou sem a chamada da revisão. O limite continua o mesmo POR EXECUÇÃO (VORIX_AI_MAX_CALLS);
 * `scope()` diz de qual execução é a chamada (a marca do contexto assíncrono). Sem escopo: um contador só, como antes.
 */
export function createServerClaude({ budget = relayBudget(), ask, now = () => Date.now(), env = process.env, recordQuota, scope = () => undefined } = {}) {
  const counters = new Map();
  const used = () => counters.get(scope() ?? "") ?? 0;
  const log = [];
  const charge = (step) => {
    const calls = used();
    if (calls >= budget.maxCalls) throw new Error(`ORCAMENTO_IA: limite de ${budget.maxCalls} chamadas da execução atingido — etapa "${step}" não executada`);
    counters.set(scope() ?? "", calls + 1);
    return `${String(calls + 1).padStart(2, "0")}-${slug(step)}`;
  };
  return {
    server: true,
    get calls() { return used(); },
    get remaining() { return Math.max(0, budget.maxCalls - used()); },
    log,
    /** Sessão do designer no contêiner: conta no mesmo orçamento (a chamada em si é do designerContainerSession). */
    spend(step) { return charge(step); },
    async ask({ step, role = "routine", prompt, schema, images = [], kind }) {
      if (kind === "design") throw new Error("Designer com o Claude do servidor roda no contêiner (designerContainerSession), não pelo ask");
      const id = charge(step);
      const model = relayModelFor(role, env);
      const call = ask ?? (await import("./claude-ask.mjs")).claudeAsk;
      const started = now();
      let res;
      try {
        // Imagens na própria mensagem (sem uma leitura por turno); VORIX_CLAUDE_INLINE_IMAGES=off volta à leitura por arquivo.
        res = await call({ prompt, schema, images, model, timeout: role === "creative" ? 900000 : 600000, tag: `imagem:${slug(step)}`, inlineImages: env.VORIX_CLAUDE_INLINE_IMAGES !== "off" });
      } catch (error) {
        // Limite de uso: grava o estado (a reserva não escolhe um Claude sem cota) e a etapa falha como COTA_CLAUDE.
        const state = claudeLimitState(error?.message, now());
        if (state) {
          await (recordQuota ?? (async (value) => (await import("./codex-quota.mjs")).writeQuotaState(CLAUDE_QUOTA_FILE, value)))(state).catch(() => undefined);
          throw new Error(`COTA_CLAUDE: ${state.message} — bloqueada até ${state.blockedUntil}`);
        }
        throw error;
      }
      const detail = res.detail ?? {};
      const usage = res.usage ?? {};
      const meta = { id, step, model: detail.model ?? usage.model ?? model, durationMs: now() - started, agentMs: res.ms ?? null,
        inputTokens: usage.inputTokens ?? null, cachedInputTokens: usage.cachedInputTokens ?? null, outputTokens: usage.outputTokens ?? null,
        totalTokens: usage.inputTokens !== undefined && usage.outputTokens !== undefined ? usage.inputTokens + usage.outputTokens : null,
        toolUses: Number.isFinite(detail.turns) ? Math.max(0, detail.turns - 1) : null, newInputTokens: detail.newInputTokens ?? null, cacheWriteTokens: detail.cacheWriteTokens ?? null,
        thinkingTokens: detail.thinkingTokens ?? null, turns: detail.turns ?? null, auxiliary: detail.auxiliary ?? null, costUSD: detail.costUSD ?? null,
        ...(res.inline ? { inlineImages: res.inline.images, fileImages: res.inline.files, ...(res.inline.fallback ? { inlineFallback: res.inline.fallback } : {}) } : {}) };
      log.push(meta);
      return { output: res.output, meta };
    },
  };
}

/** Consumo no formato do registro do piloto (por etapa), a partir do que o agente informou (tokens totais quando só houver isso). */
export function relayUsageRow(meta) {
  // 06/12/2026 (prova CMKV-030): campo que o operador não informou é null ("indisponível"), nunca 0 — o resumo da execução
  // registrava consumo zero com chamadas reais ao Claude. Nada é estimado: o que não foi medido fica sem número.
  const num = (value) => (value === undefined || value === null || value === "" || !Number.isFinite(Number(value)) ? null : Number(value));
  const input = num(meta?.inputTokens), cached = num(meta?.cachedInputTokens), output = num(meta?.outputTokens);
  const total = num(meta?.totalTokens) ?? (input !== null && output !== null ? input + output : null);
  const measured = input !== null || output !== null ? "por tipo" : total !== null ? "total do agente (entrada, cache e saída indisponíveis)" : "indisponível";
  // Detalhe por tipo (quando o operador mede — claudeUsageDetail): entrada nova, gravação do cache, raciocínio, turnos e
  // chamadas auxiliares do CLI, que ficam FORA da soma do motor.
  const aux = Array.isArray(meta?.auxiliary) ? meta.auxiliary.map((item) => ({ model: String(item?.model ?? ""), inputTokens: num(item?.inputTokens), outputTokens: num(item?.outputTokens) })) : null;
  return { inputTokens: input, cachedInputTokens: cached, outputTokens: output, totalTokens: total, toolUses: num(meta?.toolUses), agentMs: num(meta?.agentMs), measured,
    newInputTokens: num(meta?.newInputTokens), cacheWriteTokens: num(meta?.cacheWriteTokens), thinkingTokens: num(meta?.thinkingTokens), turns: num(meta?.turns), auxiliary: aux, costUSD: num(meta?.costUSD) };
}

/** Pedidos ainda sem resposta (para o operador do relay). */
export async function pendingRequests(dir) {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const pending = [];
  for (const entry of entries.filter((item) => item.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const has = async (file) => Boolean(await readFile(join(dir, entry.name, file)).catch(() => undefined));
    if (await has("pedido.json") && !(await has("resposta.json"))) pending.push(entry.name);
  }
  return pending;
}

/** Linha para o Diretor quando o provedor não gera fotografia (limite técnico registrado, não preferência criativa). */
export const NO_PHOTO_LINE = `LIMITE TÉCNICO DESTA EXECUÇÃO (registrado): a geração de fotografia (GPT Image) está indisponível com o provedor de IA atual — background.kind "photo" não pode ser gerado e uma cena gerada cairia na composição controlada. Escolha uma estratégia executável sem foto gerada (telas reais S1…, produtos reais, formas, rótulos e tipografia da marca, com os recursos de direção de arte; no designer programático também ilustração vetorial, símbolos e objetos desenhados em código, tipografia como imagem, colagem, luz e textura). Sem foto gerada não significa peça de demonstração: a linguagem continua decisão da ideia. É um limite desta execução, não uma preferência criativa.`;
