// API DA OPENAI POR CHAVE COMO CONTINGÊNCIA DA ASSINATURA DO CODEX (08/12/2026): orçamento, erros, escolha do provedor,
// modo API do piloto, painel (casos de uso) e a ligação no piloto/backend.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm, utimes } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chooseProvider, classifyOpenAiError, imageCost, IMAGE_WORST, maskKey, redactKey, reserveDecision, stepReserve, tokenCost } from "../scripts/editorial/openai-api-budget.mjs";
import { API_CONFIG_TOML, callCost, codexHomeFor, countGeneratedImages, createSpendBook, provisionApiLogin, rolloutUsage, watchSessionCost } from "../scripts/editorial/openai-api-mode.mjs";
import { maskApiKey, recheckEditorialOpenAiKey, setEditorialOpenAiKey, updateEditorialAiSettings, getEditorialAiSpend, EDITORIAL_OPENAI_SECRET } from "../dist/application/platform-admin/editorial-ai-admin.usecases.js";
import { verifyOpenAiKey } from "../dist/infrastructure/ai-providers/openai-key-verifier.js";

const src = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const FAKE_KEY = `sk-proj-${"a1B2c3D4e5".repeat(4)}`;

// ---------------------------------------------------------------- orçamento e preços

test("custo: tabela oficial por modelo; entrada do Codex inclui o cache; modelo sem preço não roda pago", () => {
  // 100k de entrada (80k em cache) + 2k de saída no astra: 20k×8 + 80k×0,40 + 2k×40 = 0,16 + 0,032 + 0,08
  assert.equal(tokenCost({ model: "gpt-6.2-astra", inputTokens: 100_000, cachedInputTokens: 80_000, outputTokens: 2_000 }), 0.272);
  assert.equal(tokenCost({ model: "gpt-6.2-sol", inputTokens: 10_000, cachedInputTokens: 0, outputTokens: 1_000 }), 0.03);
  assert.equal(tokenCost({ model: "modelo-desconhecido", inputTokens: 1 }), undefined);
  // Imagem: o Codex não informa qualidade/tamanho → pior caso, marcado como estimado.
  const unknown = imageCost({ images: 2 });
  assert.equal(unknown.usd, 2 * IMAGE_WORST);
  assert.match(unknown.basis, /pior caso/);
  assert.equal(imageCost({ images: 1, quality: "medium", size: "1024x1536" }).usd, 0.041);
});

test("custo da chamada: raciocínio somado à saída quando não há confirmação (conservador); sem consumo = não calculável", () => {
  const usage = { inputTokens: 10_000, cachedInputTokens: 0, outputTokens: 1_000, reasoningTokens: 500 };
  const conservative = callCost({ model: "gpt-6.2-sol", usage });
  assert.equal(conservative.costUsd, tokenCost({ model: "gpt-6.2-sol", inputTokens: 10_000, outputTokens: 1_500 }));
  assert.match(conservative.basis, /conservador/);
  const included = callCost({ model: "gpt-6.2-sol", usage: { ...usage, reasoningIncluded: true } });
  assert.equal(included.costUsd, 0.03);
  const withImage = callCost({ model: "gpt-6.2-sol", usage: { ...usage, reasoningIncluded: true }, images: 1 });
  assert.equal(withImage.costUsd, Math.round((0.03 + IMAGE_WORST) * 1e6) / 1e6);
  assert.match(withImage.basis, /^estimado/);
  assert.equal(callCost({ model: "gpt-6.2-sol", usage: undefined }).costUsd, undefined);
});

test("reserva: passa só se couber na execução, no dia E no mês (usado + reservas abertas + esta)", () => {
  const limits = { run: 4.5, day: 5, month: 6 };
  assert.equal(reserveDecision({ estimate: 0.6, used: { run: 1, day: 1, month: 1 }, limits }).ok, true);
  const run = reserveDecision({ estimate: 2.5, used: { run: 2.5, day: 2.5, month: 2.5 }, limits });
  assert.equal(run.ok, false); assert.equal(run.window, "run"); assert.match(run.reason, /execução/);
  assert.equal(reserveDecision({ estimate: 0.6, used: { run: 0, day: 0, month: 5.9 }, limits }).window, "month");
  assert.equal(stepReserve("designer-r2"), 2.5);
  assert.equal(stepReserve("diretor-nova-tentativa"), 0.6);
  assert.equal(stepReserve("revisao-cena"), 0.25);
});

test("erros da OpenAI por categoria: saldo e autenticação não se resolvem repetindo; limite da assinatura é outro caso", () => {
  assert.equal(classifyOpenAiError("429 insufficient_quota: You exceeded your current quota"), "saldo");
  assert.equal(classifyOpenAiError("credit_balance_exhausted"), "saldo");
  assert.equal(classifyOpenAiError("401 Incorrect API key provided"), "autenticacao");
  assert.equal(classifyOpenAiError("You've hit your usage limit. Try again at 3pm"), "limite_assinatura");
  assert.equal(classifyOpenAiError("429 Rate limit reached for requests"), "limite_temporario");
  assert.equal(classifyOpenAiError("503 service_unavailable"), "indisponivel");
  assert.equal(classifyOpenAiError("tudo certo"), undefined);
});

test("chave nunca aparece: mensagem redigida e identificação mascarada", () => {
  assert.doesNotMatch(redactKey(`falhou com ${FAKE_KEY} no login`), /a1B2c3D4e5a1B2/);
  assert.match(redactKey(`x ${FAKE_KEY}`), /sk-…\[oculta\]/);
  assert.equal(maskKey(FAKE_KEY), `sk-proj…${FAKE_KEY.slice(-4)}`);
  assert.equal(maskApiKey(FAKE_KEY), `sk-proj…${FAKE_KEY.slice(-4)}`);
});

test("escolha do provedor: assinatura primeiro; contingência só ligada + chave ativa + folga; prioridade configurável; nunca chama indisponível", () => {
  const base = { priority: ["codex_subscription", "openai_api", "claude_server"], claude: { ready: true } };
  assert.deepEqual(chooseProvider({ ...base, codexBlocked: undefined, api: {} }).authMode, "assinatura");
  // Contingência DESLIGADA (padrão): segue para o Claude, como antes.
  const off = chooseProvider({ ...base, codexBlocked: "sem cota", api: { contingency: false, keyStatus: "active" } });
  assert.equal(off.provider, "claude"); assert.match(off.skipped.join(" "), /contingência pela API desligada/);
  const on = chooseProvider({ ...base, codexBlocked: "sem cota", api: { contingency: true, keyStatus: "active", budgetOk: true } });
  assert.deepEqual([on.provider, on.authMode], ["codex", "api"]);
  assert.equal(chooseProvider({ ...base, codexBlocked: "sem cota", api: { contingency: true, keyStatus: "no_credit" } }).provider, "claude");
  assert.equal(chooseProvider({ ...base, codexBlocked: "sem cota", api: { contingency: true, keyStatus: "active", budgetOk: false } }).provider, "claude");
  const claudeFirst = chooseProvider({ ...base, priority: ["codex_subscription", "claude_server", "openai_api"], codexBlocked: "sem cota", api: { contingency: true, keyStatus: "active", budgetOk: true } });
  assert.equal(claudeFirst.provider, "claude");
  const none = chooseProvider({ ...base, codexBlocked: "sem cota", api: { contingency: false }, claude: { ready: false, blocked: "cota" } });
  assert.equal(none.provider, undefined);
});

// ---------------------------------------------------------------- modo API do piloto

test("modo API: CODEX_HOME próprio (a assinatura em ~/.codex nunca é tocada); login só por chave e em arquivo", () => {
  assert.equal(codexHomeFor("/var/lib/vorix-codex", {}), join("/var/lib/vorix-codex", ".codex"));
  assert.equal(codexHomeFor("/var/lib/vorix-codex", { VORIX_CODEX_AUTH: "api" }), join("/var/lib/vorix-codex", ".codex-api"));
  assert.match(API_CONFIG_TOML, /forced_login_method = "api"/);
  assert.match(API_CONFIG_TOML, /cli_auth_credentials_store = "file"/);
});

test("login por chave: a chave vai SÓ pelo stdin (nunca em argumento) e o erro sai sem ela", async () => {
  const dir = await mkdtemp(join(tmpdir(), "vorix-api-"));
  try {
    const calls = [];
    // O Codex grava a credencial em auth.json (modo chave); a conferência lê o arquivo (o `login status` vai para o stderr).
    await provisionApiLogin({ codexHome: dir, agentArgs: ["-u", "vorix-codex", "--", "codex"], apiKey: FAKE_KEY, exec: async (program, args, stdin) => {
      calls.push({ program, args, stdin });
      await writeFile(join(dir, "auth.json"), JSON.stringify({ auth_mode: "apikey", OPENAI_API_KEY: stdin.trim(), tokens: null }));
      return "";
    } });
    assert.equal(calls.length, 1);
    assert.ok(calls.every((call) => !call.args.join(" ").includes(FAKE_KEY)), "chave fora dos argumentos");
    assert.equal(calls[0].stdin, `${FAKE_KEY}\n`);
    assert.deepEqual(calls[0].args.slice(-2), ["login", "--with-api-key"]);
    assert.equal(readFileSync(join(dir, "config.toml"), "utf8"), API_CONFIG_TOML);
    await assert.rejects(provisionApiLogin({ codexHome: dir, agentArgs: [], apiKey: FAKE_KEY, exec: async () => { throw new Error(`recusada ${FAKE_KEY}`); } }),
      (error) => !error.message.includes(FAKE_KEY) && /login por chave falhou/.test(error.message));
    // Credencial de outro tipo (login do ChatGPT) ou de outra chave: recusada.
    await writeFile(join(dir, "auth.json"), JSON.stringify({ auth_mode: "chatgpt", OPENAI_API_KEY: null, tokens: {} }));
    await assert.rejects(provisionApiLogin({ codexHome: dir, agentArgs: [], apiKey: FAKE_KEY, exec: async () => "" }), /não confirmou o login por chave \(modo chatgpt\)/);
    await rm(join(dir, "auth.json"));
    await assert.rejects(provisionApiLogin({ codexHome: dir, agentArgs: [], apiKey: FAKE_KEY, exec: async () => "" }), /credencial não gravada/);
    await assert.rejects(provisionApiLogin({ codexHome: dir, agentArgs: [], apiKey: "nada", exec: async () => "" }), /formato inválido/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("consumo ao vivo da sessão: último token_count do registro da sessão; sem registro = indisponível (não zero)", async () => {
  const home = await mkdtemp(join(tmpdir(), "vorix-home-"));
  try {
    assert.equal(await rolloutUsage(home), undefined);
    const day = join(home, "sessions", "2026", "12", "08");
    await mkdir(day, { recursive: true });
    const event = (input, cached, output, reasoning) => JSON.stringify({ type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output, reasoning_output_tokens: reasoning }, last_usage_includes_reasoning: true } } });
    await writeFile(join(day, "rollout-a.jsonl"), [event(1000, 0, 10, 0), JSON.stringify({ type: "response_item" }), event(50_000, 40_000, 800, 100), '{"type":"event_msg","payload":{"type":"token_co'].join("\n"));
    const usage = await rolloutUsage(home);
    assert.deepEqual(usage, { inputTokens: 50_000, cachedInputTokens: 40_000, outputTokens: 800, reasoningTokens: 100, reasoningIncluded: true });
    // Imagens da ferramenta nativa: só as gravadas depois do início.
    const images = join(home, "generated_images", "thread-1");
    await mkdir(images, { recursive: true });
    await writeFile(join(images, "a.png"), "x"); await writeFile(join(images, "b.txt"), "x");
    const old = join(images, "old.png"); await writeFile(old, "x"); await utimes(old, new Date(1000), new Date(1000));
    assert.equal(await countGeneratedImages(join(home, "generated_images"), Date.now() - 60_000), 1);
  } finally { await rm(home, { recursive: true, force: true }); }
});

test("vigia de custo: passou do teto da sessão → avisa o limite uma vez (o designer encerra e preserva a última versão válida)", async () => {
  const home = await mkdtemp(join(tmpdir(), "vorix-watch-"));
  try {
    const day = join(home, "sessions", "x");
    await mkdir(day, { recursive: true });
    // 300k entrada sem cache no astra = US$ 2,40 > teto 1,00
    await writeFile(join(day, "rollout-b.jsonl"), JSON.stringify({ type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { input_tokens: 300_000, cached_input_tokens: 0, output_tokens: 0, reasoning_output_tokens: 0 }, last_usage_includes_reasoning: true } } }));
    const hits = [];
    const watch = watchSessionCost({ home, model: "gpt-6.2-astra", limitUsd: 1, everyMs: 20, onLimit: (reason) => hits.push(reason) });
    await new Promise((resolve) => setTimeout(resolve, 120));
    const last = await watch.stop();
    assert.equal(hits.length, 1);
    assert.equal(hits[0].kind, "custo"); assert.equal(hits[0].limit, 1); assert.ok(hits[0].value > 2);
    assert.equal(last.usage.inputTokens, 300_000);
  } finally { await rm(home, { recursive: true, force: true }); }
});

test("livro de gasto: reserva recusada = ORCAMENTO_IA sem chamada; falha sem consumo mantém o pior caso (não zero)", async () => {
  const requests = [];
  let refuse = false;
  const call = async (request) => {
    requests.push(request);
    if (request.action === "ai_spend_reserve") return refuse ? { ok: false, reason: "limite da execução (US$ 4.50)" } : { ok: true, id: `r${requests.length}`, used: {} };
    return { settled: true };
  };
  const book = createSpendBook({ call, runId: "run-1", workspaceId: "ws", ideaId: "idea", experimental: true });
  const entry = await book.reserve("diretor", "gpt-6.2-astra");
  assert.equal(entry.estimate, 0.6);
  await book.settle(entry, { usage: { inputTokens: 20_000, cachedInputTokens: 0, outputTokens: 1_000, reasoningIncluded: true }, ms: 1000 });
  assert.equal(entry.costUsd, 0.2);
  const failed = await book.reserve("revisao-cena", "gpt-6.2-sol");
  await book.settle(failed, { usage: undefined, error: `caiu ${FAKE_KEY}` });
  assert.equal(failed.costUsd, 0.25);
  assert.match(failed.basis, /não medido/);
  assert.doesNotMatch(failed.error, /a1B2c3D4e5a1/);
  refuse = true;
  await assert.rejects(book.reserve("designer-r1", "gpt-6.2-astra"), /^Error: ORCAMENTO_IA: limite da execução/);
  const totals = book.totals();
  assert.equal(totals.calls, 2); assert.equal(totals.costUsd, 0.45); assert.equal(totals.estimated, 1);
  const settle = requests.find((request) => request.action === "ai_spend_settle");
  assert.equal(settle.id, "r1"); assert.equal(settle.costUsd, 0.2);
});

// ---------------------------------------------------------------- painel (casos de uso)

function fakeDeps({ check = { status: "active", message: "ok" } } = {}) {
  const secrets = new Map();
  let settings = { apiContingencyEnabled: false, providerPriority: ["codex_subscription", "openai_api", "claude_server"], limits: { runUsd: 1, dayUsd: 2, monthUsd: 6 }, key: { status: "missing" }, runtime: {} };
  const repository = {
    async getSettings() { return structuredClone(settings); },
    async updateSettings(patch) { settings = { ...settings, ...patch }; return structuredClone(settings); },
    async setKeyState(state) { settings.key = { ...settings.key, status: state.status, ...(state.masked !== undefined ? { masked: state.masked ?? undefined } : {}), ...(state.checkMessage ? { checkMessage: state.checkMessage } : {}) }; },
    async spendSummary(period) { return { period }; },
  };
  const secretManager = { async put(ref, value) { secrets.set(ref, value); }, async get(ref) { return secrets.get(ref); }, async delete(ref) { secrets.delete(ref); }, async health() { return {}; } };
  return { deps: { repository, secretManager, verifyKey: async () => check, now: () => new Date("2026-12-08T12:00:00Z") }, secrets, get settings() { return settings; } };
}

test("painel: chave vai para o cofre próprio do motor, resposta só com a máscara; contingência só liga com chave ativa", async () => {
  const fake = fakeDeps();
  await assert.rejects(updateEditorialAiSettings(fake.deps, { apiContingencyEnabled: true }, "admin"), /EDITORIAL_AI_KEY_NOT_ACTIVE/);
  const saved = await setEditorialOpenAiKey(fake.deps, { apiKey: ` ${FAKE_KEY} `, actor: "admin" });
  assert.equal(fake.secrets.get(EDITORIAL_OPENAI_SECRET).value.apiKey, FAKE_KEY);
  assert.doesNotMatch(JSON.stringify(saved), /a1B2c3D4e5a1B2/);
  assert.equal(saved.key.status, "active");
  assert.equal(saved.key.masked, maskApiKey(FAKE_KEY));
  // Contingência nasce desligada e só liga depois, por decisão explícita.
  assert.equal(saved.apiContingencyEnabled, false);
  assert.equal((await updateEditorialAiSettings(fake.deps, { apiContingencyEnabled: true }, "admin")).apiContingencyEnabled, true);
  // Remover a chave desliga a contingência.
  const removed = await setEditorialOpenAiKey(fake.deps, { apiKey: "", actor: "admin" });
  assert.equal(removed.key.status, "disabled"); assert.equal(removed.apiContingencyEnabled, false);
  assert.equal(fake.secrets.has(EDITORIAL_OPENAI_SECRET), false);
  await assert.rejects(setEditorialOpenAiKey(fake.deps, { apiKey: "chave errada", actor: "admin" }), /EDITORIAL_AI_INVALID_KEY_FORMAT/);
  assert.equal((await recheckEditorialOpenAiKey(fake.deps, "admin")).key.status, "missing");
});

test("painel: prioridade com os 3 provedores sem repetir; limites coerentes (execução ≤ dia ≤ mês); período válido", async () => {
  const fake = fakeDeps();
  await assert.rejects(updateEditorialAiSettings(fake.deps, { providerPriority: ["openai_api", "openai_api", "claude_server"] }, "a"), /EDITORIAL_AI_INVALID_PRIORITY/);
  const reordered = await updateEditorialAiSettings(fake.deps, { providerPriority: ["codex_subscription", "claude_server", "openai_api"] }, "a");
  assert.deepEqual(reordered.providerPriority, ["codex_subscription", "claude_server", "openai_api"]);
  await assert.rejects(updateEditorialAiSettings(fake.deps, { limits: { runUsd: 5, dayUsd: 2 } }, "a"), /EDITORIAL_AI_INVALID_LIMIT/);
  assert.deepEqual((await updateEditorialAiSettings(fake.deps, { limits: { runUsd: 4.5, dayUsd: 5, monthUsd: 6 } }, "a")).limits, { runUsd: 4.5, dayUsd: 5, monthUsd: 6 });
  const spend = await getEditorialAiSpend(fake.deps, {});
  assert.equal(spend.period.start.toISOString(), "2026-12-01T00:00:00.000Z");
  await assert.rejects(getEditorialAiSpend(fake.deps, { start: "x" }), /EDITORIAL_AI_INVALID_PERIOD/);
});

test("conferência da chave: lista de modelos (sem custo) — inválida, sem crédito, ativa e modelos ausentes", async () => {
  const respond = (status, body) => async () => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
  assert.equal((await verifyOpenAiKey(FAKE_KEY, respond(401, { error: { code: "invalid_api_key" } }))).status, "invalid");
  assert.equal((await verifyOpenAiKey(FAKE_KEY, respond(429, { error: { code: "insufficient_quota", type: "insufficient_quota" } }))).status, "no_credit");
  const active = await verifyOpenAiKey(FAKE_KEY, respond(200, { data: [{ id: "gpt-6.2-astra" }, { id: "gpt-6.2-sol" }] }));
  assert.equal(active.status, "active");
  const missing = await verifyOpenAiKey(FAKE_KEY, respond(200, { data: [{ id: "gpt-6.2-sol" }] }));
  assert.match(missing.message, /gpt-6\.2-astra/);
});

// ---------------------------------------------------------------- ligação no piloto e no backend

test("piloto: modo API só pela variável (prova) ou pela política com a assinatura sem cota; cota da assinatura intacta; credencial apagada no fim", () => {
  const schedule = src("scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /const API_MODE = apiModeOf\(process\.env\)/);
  assert.match(schedule, /`CODEX_HOME=\$\{codexHome\}`/);
  assert.match(schedule, /const generatedDir = join\(codexHome, "generated_images"\)/);
  assert.match(schedule, /auth: join\(codexHome, "auth\.json"\)/);
  // Contingência: só com a assinatura sem cota, sem provedor já escolhido, pela política do painel.
  assert.match(schedule, /if \(codexBlocked && !process\.env\.VORIX_AI_PROVIDER && !process\.env\.VORIX_CODEX_AUTH && process\.env\.VORIX_CLAUDE_FALLBACK !== "off"\)/);
  assert.match(schedule, /choice\.provider === "codex" && choice\.authMode === "api"\) fallback = \{ VORIX_CODEX_AUTH: "api", VORIX_API_PURPOSE: "contingencia"/);
  // Execução já na API (prova/contingência) nunca é desviada para o Claude pela cota da assinatura.
  assert.match(schedule, /let fallback = process\.env\.VORIX_CODEX_AUTH \? undefined : claudeFallbackEnv\(/);
  // A cota da assinatura não é lida nem gravada no modo API.
  assert.match(schedule, /const storedQuota = probeImage \|\| API_MODE \? undefined/);
  assert.match(schedule, /if \(codexQuota && !relay && !probeImage && !API_MODE\) recordQuotaExhausted/);
  assert.match(schedule, /if \(codexQuota && !storedQuota && !probeImage && !relay && !API_MODE\) \{/);
  assert.match(schedule, /if \(API_MODE\) await removeApiLogin\(codexHome\)/);
  // Toda chamada paga reserva antes e acerta depois; o designer GPT tem vigia de custo ao vivo.
  assert.match(schedule, /spend = await apiReserve\(step, engine\.model\);/);
  assert.match(schedule, /const spend = await apiReserve\(imageStep, engine\.model\);/);
  assert.match(schedule, /apiReserve\(`designer-r\$\{round\}`, CODEX_ENGINE\.creative\.model\)/);
  assert.match(schedule, /costWatch: \(\{ home, sinceMs, onLimit \}\) => watchSessionCost\(/);
  // O modelo não muda no modo API (mesmo CODEX_ENGINE): nenhuma troca silenciosa.
  assert.doesNotMatch(schedule, /API_MODE \? CODEX_ENGINE|API_MODE && .*model:/);
  const studio = src("scripts/editorial/design-studio.mjs");
  assert.match(studio, /typeof codex\?\.costWatch === "function"/);
  assert.match(studio, /if \(costWatch\) apiUsage = await costWatch\.stop\(\)/);
});

test("backend: chave só para a prova (uma pauta, somente aprovação) ou contingência ligada; reserva com trava e limites", () => {
  const backend = src("scripts/editorial/codex-social-backend.mjs");
  assert.match(backend, /if \(typeof mode === "string" && mode\.startsWith\("ai_"\)\) return aiAction\(\);/);
  assert.match(backend, /request\.purpose === "contingencia"\) requireCondition\(row\.api_contingency_enabled === true/);
  assert.match(backend, /request\.purpose === "prova" && typeof request\.onlyIdea === "string" && request\.onlyIdea && request\.approvalOnly === true/);
  assert.match(backend, /pg_advisory_xact_lock\(hashtext\('editorial_ai_spend'\)\)/);
  assert.match(backend, /status='reserved' then estimate_usd else coalesce\(cost_usd, estimate_usd\)/);
  const migration = src("db/migrations/0217_editorial_ai_providers.sql");
  assert.match(migration, /api_contingency_enabled boolean not null default false/);
  assert.doesNotMatch(migration, /api_key|apikey/i);
});
