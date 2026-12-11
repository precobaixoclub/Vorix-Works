// PROVEDOR "RELAY" DE IA (06/12/2026, prova operacional com o Claude Code como motor — SÓ HOMOLOGAÇÃO).
// O motor continua o mesmo: em vez de `codex exec`, cada etapa de julgamento (Diretor, revisões, editor de layout,
// refação) grava um PEDIDO na pasta do relay — a instrução exata, o schema da resposta e as imagens — e espera a
// RESPOSTA. Quem responde é um agente isolado do Claude Code que só vê esse pedido (mesmo contrato do `codex exec
// --ephemeral`: instrução + imagens + schema → JSON). Nada é decidido fora do pedido.
// Liga com VORIX_AI_PROVIDER=relay (e VORIX_RELAY_DIR). Produção não define a chave: o Codex continua o provedor.
// A geração de foto (GPT Image) não tem equivalente no Claude: o adaptador declara a etapa indisponível.
// JavaScript puro (host).

import { copyFile, cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { accessOf, apiFailureMessage, classifyApiError, CLAUDE_CALL_RESERVE, readRoute, ROUTE_FILES, routeFor, routeTransition, writeRoute } from "./hybrid-access.mjs";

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
// ACESSO POR CHAMADA (10/12/2026, hybrid-access.mjs): `spend()` = livro de gasto da execução (reserva antes, acerto depois —
// só a rota "api" passa por ele); `events(evento)` = registro de alternância/retorno/bloqueio (painel); `quota()` = mensagem
// da cota gravada da assinatura (ou undefined); `hasKey()` = a chave de API existe; `routeFile` = última rota usada.
export function createServerClaude({ budget = relayBudget(), ask, now = () => Date.now(), env = process.env, recordQuota, scope = () => undefined,
  spend = () => undefined, events = async () => undefined, quota, hasKey = () => existsSync("/etc/vorix-claude/api-key"), routeFile = ROUTE_FILES.anthropic, routeStore } = {}) {
  const counters = new Map();
  const used = () => counters.get(scope() ?? "") ?? 0;
  const log = [];
  const charge = (step) => {
    const calls = used();
    if (calls >= budget.maxCalls) throw new Error(`ORCAMENTO_IA: limite de ${budget.maxCalls} chamadas da execução atingido — etapa "${step}" não executada`);
    counters.set(scope() ?? "", calls + 1);
    return `${String(calls + 1).padStart(2, "0")}-${slug(step)}`;
  };
  const api = {
    server: true,
    get calls() { return used(); },
    get remaining() { return Math.max(0, budget.maxCalls - used()); },
    log,
    /** Sessão do designer no contêiner: conta no mesmo orçamento (a chamada em si é do designerContainerSession). */
    spend(step) { return charge(step); },
    /**
     * CHAMADA ROTEADA (10/12/2026): qualquer chamada ao Claude do motor (etapas e a pesquisa de fatos) pela mesma decisão de
     * rota — assinatura, chave ou híbrido — e, pela chave, sempre com reserva e acerto no livro de gasto. `request` = os
     * argumentos do claudeAsk (com o modelo). Devolve o resultado do claudeAsk + `route` e `chargedUsd`.
     */
    async routedCall({ step, role = "routine", request }) {
      const model = request.model;
      const call = ask ?? (await import("./claude-ask.mjs")).claudeAsk;
      const access = accessOf(env.VORIX_CLAUDE_ACCESS);
      const readStoredQuota = quota ?? (async () => { const { quotaBlocked, readQuotaState } = await import("./codex-quota.mjs"); return quotaBlocked(await readQuotaState(CLAUDE_QUOTA_FILE), now()); });
      const lastRoute = routeStore ?? { read: () => readRoute(routeFile), write: (route, reason) => writeRoute(routeFile, route, reason, now()) };
      // Registra a troca de rota uma vez (alternância ou retorno), com o motivo.
      const noteRoute = async (route, reason) => {
        if (access !== "hybrid") return;
        const previous = await lastRoute.read().catch(() => undefined);
        const kind = routeTransition(previous, route);
        if (kind) await events({ provider: "anthropic", kind, from: previous ?? "subscription", to: route, reason }).catch(() => undefined);
        if (previous !== route) await lastRoute.write(route, reason).catch(() => undefined);
      };
      // Mesma chamada nas duas rotas: modelo, esforço, contexto, ferramentas, imagens e pedido idênticos — só a credencial muda.
      const viaApi = async () => {
        const book = spend();
        if (!book) throw new Error("ORCAMENTO_IA: chamada pela chave de API sem o livro de gasto da execução — nenhuma chamada paga sem reserva");
        let entry;
        try { entry = await book.reserve(step, model, CLAUDE_CALL_RESERVE[role] ?? CLAUDE_CALL_RESERVE.routine, { provider: "anthropic" }); }
        catch (error) { await events({ provider: "anthropic", kind: "limite", from: null, to: null, reason: String(error?.message ?? error).slice(0, 300) }).catch(() => undefined); throw error; }
        const callStarted = now();
        try {
          const result = await call({ ...request, route: "api" });
          const cost = Number(result?.detail?.costUSD);
          await book.settle(entry, { ms: now() - callStarted, usage: { inputTokens: result?.usage?.inputTokens, cachedInputTokens: result?.usage?.cachedInputTokens, outputTokens: result?.usage?.outputTokens, reasoningIncluded: true },
            computed: Number.isFinite(cost) ? { usd: cost, basis: "Claude pela chave: custo informado pelo CLI (uso medido × tabela oficial)" } : { usd: entry.estimate, basis: "Claude pela chave: custo não medido — mantido o pior caso reservado" } });
          return { ...result, route: "api", chargedUsd: Number.isFinite(cost) ? cost : null };
        } catch (error) {
          const classified = classifyApiError(error?.message);
          await book.settle(entry, { ms: now() - callStarted, error: String(error?.message ?? error),
            computed: classified.billed ? { usd: entry.estimate, basis: "Claude pela chave: falha sem consumo informado — mantido o pior caso reservado" } : { usd: 0, basis: `Claude pela chave: recusada antes do uso (${classified.code}) — nada cobrado` } }).catch(() => undefined);
          if (["saldo", "modelo"].includes(classified.kind) || classified.code === "CHAVE_API_RECUSADA") {
            const message = apiFailureMessage(classified, { model, detail: error?.message });
            await events({ provider: "anthropic", kind: classified.kind === "erro" ? "erro" : classified.kind, from: "api", to: null, reason: message }).catch(() => undefined);
            throw new Error(message);
          }
          throw error;
        }
      };
      const decided = routeFor({ access, quota: access === "hybrid" ? await readStoredQuota().catch(() => undefined) : undefined, hasKey: hasKey() });
      if (decided.route === "blocked") {
        await events({ provider: "anthropic", kind: "erro", from: null, to: null, reason: decided.reason }).catch(() => undefined);
        throw new Error(access === "api" ? `CLAUDE_API_SEM_CHAVE: ${decided.reason}` : `COTA_CLAUDE: ${decided.reason}`);
      }
      await noteRoute(decided.route, decided.reason);
      let res;
      if (decided.route === "api") res = await viaApi();
      else {
        try {
          // Imagens na própria mensagem (sem uma leitura por turno); VORIX_CLAUDE_INLINE_IMAGES=off volta à leitura por arquivo.
          res = { ...(await call(access === "subscription" ? request : { ...request, route: "subscription" })), route: "subscription" };
        } catch (error) {
          // Limite de uso: grava o estado (a reserva não escolhe um Claude sem cota) e a etapa falha como COTA_CLAUDE.
          const state = claudeLimitState(error?.message, now());
          if (!state) throw error;
          await (recordQuota ?? (async (value) => (await import("./codex-quota.mjs")).writeQuotaState(CLAUDE_QUOTA_FILE, value)))(state).catch(() => undefined);
          if (access !== "hybrid") throw new Error(`COTA_CLAUDE: ${state.message} — bloqueada até ${state.blockedUntil}`);
          if (!hasKey()) {
            await events({ provider: "anthropic", kind: "erro", from: "subscription", to: null, reason: `cota da assinatura esgotada e chave de API ausente — até ${state.blockedUntil}` }).catch(() => undefined);
            throw new Error(`COTA_CLAUDE: ${state.message} — bloqueada até ${state.blockedUntil} (híbrido sem chave de API)`);
          }
          // HÍBRIDO: a tentativa pela assinatura parou no limite, sem resposta do modelo — a MESMA chamada vai pela chave.
          await noteRoute("api", `cota da assinatura esgotada nesta chamada — ${state.message}, bloqueada até ${state.blockedUntil}`);
          res = await viaApi();
        }
      }
      return res;
    },
    async ask({ step, role = "routine", prompt, schema, images = [], kind }) {
      if (kind === "design") throw new Error("Designer com o Claude do servidor roda no contêiner (designerContainerSession), não pelo ask");
      const id = charge(step);
      const model = relayModelFor(role, env);
      const started = now();
      // Imagens na própria mensagem (sem uma leitura por turno); VORIX_CLAUDE_INLINE_IMAGES=off volta à leitura por arquivo.
      const res = await api.routedCall({ step, role, request: { prompt, schema, images, model, timeout: role === "creative" ? 900000 : 600000, tag: `imagem:${slug(step)}`, inlineImages: env.VORIX_CLAUDE_INLINE_IMAGES !== "off" } });
      const detail = res.detail ?? {};
      const usage = res.usage ?? {};
      const meta = { id, step, model: detail.model ?? usage.model ?? model, durationMs: now() - started, agentMs: res.ms ?? null,
        inputTokens: usage.inputTokens ?? null, cachedInputTokens: usage.cachedInputTokens ?? null, outputTokens: usage.outputTokens ?? null,
        totalTokens: usage.inputTokens !== undefined && usage.outputTokens !== undefined ? usage.inputTokens + usage.outputTokens : null,
        toolUses: Number.isFinite(detail.turns) ? Math.max(0, detail.turns - 1) : null, newInputTokens: detail.newInputTokens ?? null, cacheWriteTokens: detail.cacheWriteTokens ?? null,
        thinkingTokens: detail.thinkingTokens ?? null, turns: detail.turns ?? null, auxiliary: detail.auxiliary ?? null, costUSD: detail.costUSD ?? null,
        // Rota desta chamada (assinatura ou chave) e o valor cobrado (só pela chave; na assinatura o custo é equivalente).
        route: res.route ?? "subscription", chargedUsd: res.route === "api" ? (res.chargedUsd ?? null) : null,
        ...(res.inline ? { inlineImages: res.inline.images, fileImages: res.inline.files, ...(res.inline.fallback ? { inlineFallback: res.inline.fallback } : {}) } : {}) };
      log.push(meta);
      return { output: res.output, meta };
    },
  };
  return api;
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
