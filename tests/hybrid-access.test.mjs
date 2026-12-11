// ACESSO HÍBRIDO DO MOTOR (10/12/2026): assinatura primeiro, chave de API na falta de cota, volta para a assinatura —
// mesmo modelo e mesmo pedido, reserva antes e acerto depois, sem repetir etapa nem cobrar em dobro. Tudo simulado: sem
// rede, sem chave e sem esgotar cota de verdade.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { accessOf, classifyApiError, routeFor, routeTransition, CLAUDE_CALL_RESERVE } from "../scripts/editorial/hybrid-access.mjs";
import { createServerClaude } from "../scripts/editorial/ai-relay.mjs";
import { profileEnv } from "../scripts/editorial/production-profile.mjs";
import { usageRows } from "../scripts/editorial/usage-registry.mjs";
import { failureKindOf } from "../scripts/editorial/failure-kind.mjs";
import { PECA_COMPLETA_V1, profileChargesUsage, validateProfileConfig } from "../dist/domain/editorial/production-profile.js";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");
const LIMIT = "Claude AI usage limit reached|1999999999";

/** Ambiente simulado: chamadas registradas, livro de gasto, eventos, cota e rota guardada em memória. */
function harness({ access = "hybrid", quota, hasKey = true, answers = [], reserveRefusal, previousRoute } = {}) {
  const calls = [], reserves = [], settles = [], events = [], quotaWrites = [];
  let route = previousRoute;
  let stored = quota;
  const book = {
    async reserve(step, model, estimate, extra) {
      if (reserveRefusal) throw new Error(`ORCAMENTO_IA: ${reserveRefusal} — nenhuma chamada paga feita nesta etapa`);
      const entry = { id: `r${reserves.length + 1}`, step, model, estimate, ...extra };
      reserves.push(entry);
      return entry;
    },
    async settle(entry, value) { settles.push({ id: entry.id, usd: value.computed?.usd, basis: value.computed?.basis }); return entry; },
  };
  const ask = async (request) => {
    calls.push(request);
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return next ?? { output: { ok: true }, ms: 10, usage: { inputTokens: 100, outputTokens: 10 }, detail: { model: request.model, costUSD: 0.12, turns: 1 } };
  };
  const relay = createServerClaude({
    ask, env: { VORIX_CLAUDE_ACCESS: access, VORIX_RELAY_CREATIVE_MODEL: "claude-opus-5-5", VORIX_RELAY_ROUTINE_MODEL: "claude-sonnet-5-5" },
    budget: { maxCalls: 10 }, spend: () => book, events: async (event) => { events.push(event); },
    quota: async () => stored, hasKey: () => hasKey, recordQuota: async (state) => { quotaWrites.push(state); stored = `cota gravada até ${state.blockedUntil}`; },
    routeStore: { read: async () => route, write: async (value) => { route = value; } },
  });
  return { relay, calls, reserves, settles, events, quotaWrites, setQuota: (value) => { stored = value; }, route: () => route };
}

test("modo e rota: assinatura, API e híbrido; sem chave não há rota paga", () => {
  assert.equal(accessOf("qualquer"), "subscription");
  assert.equal(routeFor({ access: "subscription", quota: "cota", hasKey: true }).route, "subscription");
  assert.equal(routeFor({ access: "api", hasKey: true }).route, "api");
  assert.equal(routeFor({ access: "api", hasKey: false }).route, "blocked");
  assert.equal(routeFor({ access: "hybrid", quota: undefined, hasKey: true }).route, "subscription");
  assert.equal(routeFor({ access: "hybrid", quota: "esgotada", hasKey: true }).route, "api");
  assert.equal(routeFor({ access: "hybrid", quota: "esgotada", hasKey: false }).route, "blocked");
  assert.equal(routeTransition(undefined, "api"), "alternancia");
  assert.equal(routeTransition("api", "subscription"), "retorno");
  assert.equal(routeTransition("api", "api"), undefined);
  assert.equal(routeTransition("subscription", "subscription"), undefined);
});

test("erros da API: saldo, modelo, chave, taxa e temporários separados; recusa antes do uso não cobra", () => {
  assert.deepEqual(classifyApiError("Claude falhou (error): Your credit balance is too low to access the Anthropic API"), { kind: "saldo", code: "SALDO_INSUFICIENTE", billed: false });
  assert.equal(classifyApiError("not_found_error: model: claude-opus-5-5").code, "MODELO_INDISPONIVEL_API");
  assert.equal(classifyApiError("There's an issue with the selected model (x). It may not exist or you may not have access to it.").code, "MODELO_INDISPONIVEL_API");
  assert.equal(classifyApiError("authentication_error: invalid x-api-key").code, "CHAVE_API_RECUSADA");
  assert.equal(classifyApiError("rate_limit_error 429").code, "LIMITE_TAXA_API");
  assert.deepEqual(classifyApiError("overloaded_error 529"), { kind: "erro", code: "ERRO_TEMPORARIO_API", billed: false });
  assert.equal(classifyApiError("Tempo limite do Claude (900 s)").billed, true, "tempo esgotado pode ter consumido: pior caso");
  assert.equal(failureKindOf("SALDO_INSUFICIENTE: saldo da API Anthropic insuficiente"), "tecnica");
});

test("híbrido com cota livre: assinatura, nenhuma reserva paga", async () => {
  const h = harness();
  const { meta } = await h.relay.ask({ step: "diretor", role: "creative", prompt: "P", schema: {} });
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].route, "subscription");
  assert.equal(h.reserves.length, 0);
  assert.equal(meta.route, "subscription");
  assert.equal(meta.chargedUsd, null);
});

test("esgotamento da assinatura NA chamada: grava a cota e a MESMA chamada vai pela API (mesmo modelo, uma cobrança)", async () => {
  const h = harness({ answers: [new Error(LIMIT)] });
  const { meta } = await h.relay.ask({ step: "diretor", role: "creative", prompt: "PEDIDO", schema: { type: "object" }, images: ["a.png"] });
  assert.equal(h.calls.length, 2);
  assert.equal(h.calls[0].route, "subscription");
  assert.equal(h.calls[1].route, "api");
  for (const key of ["prompt", "schema", "images", "model", "timeout", "inlineImages"]) assert.deepEqual(h.calls[1][key], h.calls[0][key], `${key} idêntico nas duas rotas`);
  assert.equal(h.calls[1].model, "claude-opus-5-5", "nunca troca o modelo");
  assert.equal(h.quotaWrites.length, 1);
  assert.equal(h.reserves.length, 1);
  assert.equal(h.reserves[0].provider, "anthropic");
  assert.equal(h.reserves[0].estimate, CLAUDE_CALL_RESERVE.creative);
  assert.deepEqual(h.settles.map((item) => item.usd), [0.12], "um acerto, pelo custo medido");
  assert.deepEqual(h.events.map((item) => [item.kind, item.from, item.to]), [["alternancia", "subscription", "api"]]);
  assert.match(h.events[0].reason, /cota da assinatura esgotada/);
  assert.equal(meta.route, "api");
  assert.equal(meta.chargedUsd, 0.12);
});

test("cota gravada: nenhuma tentativa repetida na assinatura — direto pela API; retorno quando a cota libera", async () => {
  const h = harness({ quota: "Cota da assinatura esgotada — bloqueada até 2026-12-11T05:00:00Z" });
  await h.relay.ask({ step: "revisao", prompt: "R", schema: {} });
  await h.relay.ask({ step: "revisao-2", prompt: "R2", schema: {} });
  assert.deepEqual(h.calls.map((call) => call.route), ["api", "api"]);
  assert.deepEqual(h.events.map((item) => item.kind), ["alternancia"], "a alternância é registrada uma vez");
  h.setQuota(undefined);
  await h.relay.ask({ step: "revisao-3", prompt: "R3", schema: {} });
  assert.equal(h.calls.at(-1).route, "subscription");
  assert.deepEqual(h.events.map((item) => item.kind), ["alternancia", "retorno"]);
  assert.equal(h.route(), "subscription");
  assert.equal(h.reserves.length, 2, "só as chamadas pela API reservaram");
});

test("saldo insuficiente: para sem nova tentativa, nada cobrado, motivo registrado", async () => {
  const h = harness({ access: "api", answers: [new Error("Claude falhou (error): Your credit balance is too low to access the Anthropic API.")] });
  await assert.rejects(h.relay.ask({ step: "diretor", role: "creative", prompt: "P", schema: {} }), /^Error: SALDO_INSUFICIENTE: .*nenhuma recarga automática/);
  assert.equal(h.calls.length, 1);
  assert.deepEqual(h.settles.map((item) => item.usd), [0]);
  assert.deepEqual(h.events.map((item) => item.kind), ["saldo"]);
});

test("modelo indisponível pela API: para e informa — nenhuma substituição por outro modelo", async () => {
  const h = harness({ quota: "esgotada", answers: [new Error("not_found_error: model: claude-opus-5-5")] });
  await assert.rejects(h.relay.ask({ step: "diretor", role: "creative", prompt: "P", schema: {} }), /MODELO_INDISPONIVEL_API: o modelo claude-opus-5-5 .*nenhuma substituição/);
  assert.equal(h.calls.length, 1);
  assert.ok(h.calls.every((call) => call.model === "claude-opus-5-5"));
  assert.deepEqual(h.events.map((item) => item.kind), ["alternancia", "modelo"]);
});

test("limite financeiro atingido: nenhuma chamada paga, motivo no painel", async () => {
  const h = harness({ quota: "esgotada", reserveRefusal: "limite do mês da Anthropic (US$ 10.00)" });
  await assert.rejects(h.relay.ask({ step: "diretor", role: "creative", prompt: "P", schema: {} }), /ORCAMENTO_IA: limite do mês da Anthropic/);
  assert.equal(h.calls.length, 0);
  assert.ok(h.events.some((item) => item.kind === "limite" && /Anthropic/.test(item.reason)));
  assert.equal(failureKindOf("ORCAMENTO_IA: limite do mês da Anthropic"), "tecnica");
});

test("erro temporário: falha técnica da etapa, sem trocar de rota e sem cobrança (recusa antes do uso)", async () => {
  const h = harness({ access: "api", answers: [new Error("overloaded_error 529")] });
  await assert.rejects(h.relay.ask({ step: "revisao", prompt: "P", schema: {} }), /overloaded/);
  assert.equal(h.calls.length, 1);
  assert.deepEqual(h.settles.map((item) => item.usd), [0]);
  assert.deepEqual(h.events, [], "erro temporário não é alternância nem bloqueio");
  const timeout = harness({ access: "api", answers: [new Error("Tempo limite do Claude (600 s)")] });
  await assert.rejects(timeout.relay.ask({ step: "revisao", prompt: "P", schema: {} }), /Tempo limite/);
  assert.deepEqual(timeout.settles.map((item) => item.usd), [CLAUDE_CALL_RESERVE.routine], "tempo esgotado: fica o pior caso reservado (não medido ≠ zero)");
});

test("somente assinatura: cota esgotada pausa (COTA_CLAUDE), nunca vai para a API", async () => {
  const h = harness({ access: "subscription", answers: [new Error(LIMIT)] });
  await assert.rejects(h.relay.ask({ step: "diretor", role: "creative", prompt: "P", schema: {} }), /COTA_CLAUDE/);
  assert.equal(h.calls.length, 1);
  assert.equal(h.reserves.length, 0);
  const noKey = harness({ quota: "esgotada", hasKey: false });
  await assert.rejects(noKey.relay.ask({ step: "diretor", role: "creative", prompt: "P", schema: {} }), /COTA_CLAUDE: híbrido sem chave/);
  assert.equal(noKey.calls.length, 0);
});

test("isolamento entre empresas: orçamento de chamadas por marca; reserva sempre com a marca e o perfil dela", async () => {
  let current = "A";
  const relay = createServerClaude({ ask: async (request) => ({ output: {}, usage: {}, detail: { model: request.model } }), env: { VORIX_CLAUDE_ACCESS: "subscription" }, budget: { maxCalls: 2 }, scope: () => current });
  await relay.ask({ step: "a1", prompt: "x", schema: {} });
  await relay.ask({ step: "a2", prompt: "x", schema: {} });
  await assert.rejects(relay.ask({ step: "a3", prompt: "x", schema: {} }), /ORCAMENTO_IA/);
  current = "B";
  await relay.ask({ step: "b1", prompt: "x", schema: {} });
  const backend = await read("scripts/editorial/codex-social-backend.mjs");
  assert.match(backend, /from editorial_ai_spend where workspace_id=\$1 and created_at >= date_trunc\('month', now\(\)\)/, "limite da empresa soma só o gasto dela");
  assert.match(backend, /provider = 'anthropic'/);
  assert.match(backend, /provider in \('codex', 'openai_images'\)/);
  assert.match(backend, /limit_month_openai_usd, limit_month_anthropic_usd/);
  const book = await read("scripts/editorial/openai-api-mode.mjs");
  assert.match(book, /action: "ai_spend_reserve", runId, ideaId, step, model, format, estimate, experimental, redo, purpose, \.\.\.\(profileId \? \{ profileId \} : \{\}\)/);
});

test("perfil: híbrido válido para o texto; imagem segue pela API direta; nativa do Codex só na assinatura", () => {
  const hybrid = structuredClone(PECA_COMPLETA_V1);
  hybrid.director.access = "hybrid"; hybrid.review.access = "hybrid";
  const checked = validateProfileConfig(hybrid);
  assert.ok(checked.ok, JSON.stringify(checked.errors));
  assert.equal(profileChargesUsage(hybrid), true);
  const env = profileEnv({ id: "p", profileKey: "peca-completa", version: 2, status: "draft", config: hybrid });
  assert.equal(env.VORIX_CLAUDE_ACCESS, "hybrid");
  assert.equal(env.VORIX_RELAY_CREATIVE_MODEL, "claude-opus-5-5");
  assert.equal(env.VORIX_IMAGE_ROUTE, "openai");
  const codex = { ...structuredClone(PECA_COMPLETA_V1), director: { provider: "codex", model: "gpt-6.2-astra", access: "hybrid", effort: "high" }, review: { provider: "codex", model: "gpt-6.2-sol", access: "hybrid", effort: null } };
  assert.ok(validateProfileConfig(codex).ok);
  assert.equal(profileEnv({ id: "c", profileKey: "codex", version: 1, status: "draft", config: codex }).VORIX_CODEX_ACCESS, "hybrid");
  const native = { ...codex, image: { provider: "codex_native", model: null, quality: null, access: "hybrid" } };
  assert.ok(validateProfileConfig(native).errors.some((error) => /ferramenta nativa do Codex só existe na assinatura/.test(error)));
});

test("consumo: na mesma etapa, chamada pela assinatura = equivalente; pela chave = cobrado", () => {
  const rows = usageRows({ diretor: { calls: 2, model: "claude-opus-5-5", effort: "relay", perCall: [
      { input: 100, output: 10, costUSD: 0.3, route: "subscription" },
      { input: 100, output: 10, costUSD: 0.31, route: "api", chargedUsd: 0.31 },
    ] } }, { runId: "run1", workspaceId: "w", provider: "claude", claudeApiMode: false }, { spendEntries: [] });
  const [sub, api] = rows.filter((row) => row.step === "diretor");
  assert.equal(sub.auth_mode, "assinatura");
  assert.equal(sub.charged_usd, null);
  assert.equal(sub.equivalent_usd, 0.3);
  assert.equal(api.auth_mode, "api");
  assert.equal(api.charge_kind, "por_chamada");
  assert.equal(api.charged_usd, 0.31);
});

test("piloto: livro de gasto para o Claude pela chave, pesquisa pela mesma rota, cota não pausa o híbrido", async () => {
  const schedule = await read("scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /const CLAUDE_KEY_ACCESS = process\.env\.VORIX_AI_PROVIDER === "claude" && \["api", "hybrid"\]\.includes\(process\.env\.VORIX_CLAUDE_ACCESS\);/);
  assert.match(schedule, /if \(!API_MODE && imageRoute\.route !== "openai_images" && !CLAUDE_KEY_ACCESS\) return undefined;/);
  assert.match(schedule, /const claudeStored = relay\?\.server && !CLAUDE_KEY_ACCESS/);
  assert.match(schedule, /ask: \(args\) => relay\.routedCall\(\{ step: "pesquisa", role: "routine", request: args \}\)/);
  assert.match(schedule, /createServerClaude\(\{ scope: \(\) => usageStore\.getStore\(\)\?\.workspaceId, spend: \(\) => spendBook\(\), events: \(event\) => recordAuthEvent\(event\) \}\)/);
  assert.match(schedule, /if \(overlay\.VORIX_CODEX_ACCESS === "hybrid"\)/);
});
