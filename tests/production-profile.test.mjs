// PERFIL DE PRODUÇÃO (10/12/2026, consolidação do motor de imagens): o perfil versionado reproduz EXATAMENTE a configuração
// das peças aprovadas (scripts do operador + ambientePadrao da regressão), o operador continua mandando quando define uma
// variável, nada troca de modelo em silêncio e a validação é uma só (domínio).
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { commandOf, mergeProfileEnv, profileEnv, profileLabelOf, profilePlan, PROFILE_KEYS } from "../scripts/editorial/production-profile.mjs";
import { PECA_COMPLETA_V1, profileChargesUsage, validateProfileConfig } from "../dist/domain/editorial/production-profile.js";
import { resolveImageRoute } from "../scripts/editorial/openai-images.mjs";
import { claudeCredential } from "../scripts/editorial/claude-ask.mjs";
import { engineProfileOf, usageRows } from "../scripts/editorial/usage-registry.mjs";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");
const official = JSON.parse(await read("scripts/editorial/regression/perfil-peca-completa-v1.json"));
const cases = JSON.parse(await read("scripts/editorial/regression/casos.json"));

test("perfil oficial v1 = configuração do domínio, válido, e a bateria o usa", () => {
  assert.deepEqual(official.config, PECA_COMPLETA_V1);
  const checked = validateProfileConfig(official.config);
  assert.equal(checked.ok, true, JSON.stringify(checked.errors));
  assert.equal(cases.perfil, "perfil-peca-completa-v1.json");
  assert.equal(profileChargesUsage(PECA_COMPLETA_V1), true, "a imagem pela API é cobrada por uso: ativar exige confirmação");
});

test("ambiente do perfil = ambiente das peças aprovadas (todas as chaves, mesmos valores) + 1 imagem paga + rota da API", () => {
  const env = profileEnv(official);
  for (const [key, value] of Object.entries(cases.ambientePadrao)) assert.equal(env[key], value, `${key} diverge do ambiente das peças aprovadas`);
  // O que os scripts do operador ligavam por fora do ambientePadrao (iniciar.sh de 10/12) e o painel ligava à mão:
  assert.equal(env.VORIX_MAX_PAID_IMAGES, "1");
  assert.equal(env.VORIX_IMAGE_ROUTE, "openai");
  assert.equal(env.VORIX_IMAGE_MODEL, "gpt-image-2.6-sunburst");
  assert.equal(env.VORIX_IMAGE_QUALITY, "high");
  assert.equal(env.VORIX_RELAY_ROUTINE_MODEL, "claude-sonnet-5-5");
  assert.equal(env.VORIX_CLAUDE_ACCESS, "subscription");
  assert.equal(env.VORIX_PROFILE_LABEL, "peca-completa@v1");
  for (const key of Object.keys(env)) assert.ok(PROFILE_KEYS.includes(key) || key.startsWith("VORIX_PROFILE_"), `${key} fora da lista de chaves do perfil`);
  // Refação: o formato vem da pauta original.
  assert.equal(profileEnv(official, { redo: true }).VORIX_EDITORIAL_FORMAT, undefined);
});

test("perfil com Codex por chave e várias estratégias", () => {
  const config = { ...PECA_COMPLETA_V1, director: { provider: "codex", model: "gpt-6.2-astra", access: "api", effort: "medium" }, review: { provider: "codex", model: "gpt-6.2-sol", access: "api", effort: null },
    strategy: { allowed: ["peca_completa_ia", "composicao_ativos", "composicao_deterministica"], rounds: 2, fallback: true } };
  assert.equal(validateProfileConfig(config).ok, true);
  const env = profileEnv({ id: "p2", profileKey: "codex", version: 3, status: "active", config });
  assert.equal(env.VORIX_AI_PROVIDER, undefined, "Codex é o provedor padrão do motor");
  assert.equal(env.VORIX_CODEX_CREATIVE_MODEL, "gpt-6.2-astra");
  assert.equal(env.VORIX_CODEX_ROUTINE_MODEL, "gpt-6.2-sol");
  assert.equal(env.VORIX_CODEX_AUTH, "api");
  assert.equal(env.VORIX_API_PURPOSE, "perfil");
  assert.equal(env.VORIX_STRATEGY_ONLY, undefined);
  assert.equal(env.VORIX_STRATEGY_FALLBACK, "on");
  assert.equal(env.VORIX_CLAUDE_FALLBACK, "off", "contingência é a do perfil, nunca a reserva antiga");
});

test("validação única recusa o que rodaria diferente do declarado", () => {
  const bad = (patch) => validateProfileConfig({ ...PECA_COMPLETA_V1, ...patch });
  assert.equal(bad({ review: { provider: "codex", model: "gpt-6.2-sol", access: "subscription" } }).ok, false, "provedores misturados");
  assert.equal(bad({ director: { provider: "claude", model: "gpt-6.2-astra", access: "subscription" } }).ok, false, "modelo de outro provedor");
  assert.equal(bad({ image: { provider: "openai_images", model: "gpt-image-9", quality: "high", access: "api" } }).ok, false, "modelo de imagem fora da lista");
  assert.equal(bad({ image: { provider: "openai_images", model: "gpt-image-2.6-sunburst", quality: "high", access: "subscription" } }).ok, false, "API de imagens só por chave");
  assert.equal(bad({ image: { provider: "codex_native", model: null, quality: null, access: "subscription" } }).ok, false, "ferramenta nativa sem Codex");
  assert.equal(bad({ formats: ["carousel"] }).ok, false, "carrossel não validado neste perfil");
  assert.equal(bad({ limits: { ...PECA_COMPLETA_V1.limits, runUsd: 5, dayUsd: 1 } }).ok, false, "execução > dia");
  assert.equal(bad({ limits: { ...PECA_COMPLETA_V1.limits, maxPaidImagesPerRun: 0 } }).ok, false, "API de imagens sem imagem paga");
  assert.equal(bad({ strategy: { allowed: ["peca_completa_ia", "designer_programatico"], rounds: 1, fallback: false } }).ok, false, "várias sem as de composição");
  assert.equal(bad({ contingency: { mode: "profile", profileKey: null } }).ok, false, "contingência sem perfil");
  // Modelos novos entram sem mudar o código (só o formato é conferido).
  assert.equal(bad({ director: { provider: "claude", model: "claude-opus-6", access: "subscription" } }).ok, true);
});

test("o operador continua mandando: variável definida fica e é listada", () => {
  const { env, kept, applied } = mergeProfileEnv({ VORIX_MAX_PAID_IMAGES: "0", VORIX_PROFILE_ID: "velho", PATH: "/bin" }, profileEnv(official));
  assert.equal(env.VORIX_MAX_PAID_IMAGES, "0");
  assert.deepEqual(kept, ["VORIX_MAX_PAID_IMAGES"]);
  assert.equal(env.VORIX_PROFILE_ID, official.id, "as marcas do perfil sempre vêm do perfil");
  assert.equal(applied.VORIX_AI_PROVIDER, "claude");
});

test("linha de comando: auto vira produção às 11h/18h e conferência fora disso", () => {
  assert.deepEqual(commandOf(["auto"], 18), { hour: "19", mode: "schedule", workspace: undefined });
  assert.deepEqual(commandOf(["auto"], 19), { hour: "19", mode: "reconcile", workspace: undefined });
  assert.deepEqual(commandOf(["19", "publish", "ws-1"], 3), { hour: "19", mode: "publish", workspace: "ws-1" });
});

test("plano: ativo e refação rodam com perfil; sombra só registra; sem perfil segue o caminho atual", () => {
  const profile = { ...official, status: "active" };
  const plan = profilePlan({ targets: ["a", "b", "c", "d"], resolved: { a: { profile, source: "ativo" }, b: { profile: { ...official, status: "shadow" }, source: "sombra" }, c: { profile, source: "refacao" } } });
  assert.deepEqual(plan.relaunch, ["a", "c"]);
  assert.deepEqual(plan.stay, ["b", "d"]);
  assert.deepEqual(plan.shadow, { b: profileLabelOf(official) });
});

test("rota de imagem pelo perfil: modelo e qualidade do perfil, sem depender do painel global", () => {
  const policy = { available: true, keyStatus: "active", imagesEnabled: false, imageModel: "gpt-image-2", imageQuality: "low", budgetOk: true };
  const route = resolveImageRoute({ env: { VORIX_IMAGE_ROUTE: "openai", VORIX_IMAGE_MODEL: "gpt-image-2.6-sunburst", VORIX_IMAGE_QUALITY: "high" }, relay: true, policy, purpose: "perfil" });
  assert.equal(route.route, "openai_images");
  assert.equal(route.model, "gpt-image-2.6-sunburst");
  assert.equal(route.quality, "high");
  // Sem o perfil, o painel desligado continua fechando a rota (nada pago roda sozinho).
  assert.equal(resolveImageRoute({ env: {}, relay: true, policy }).route, null);
  // Chave inativa fecha a rota mesmo com o perfil.
  assert.equal(resolveImageRoute({ env: { VORIX_IMAGE_ROUTE: "openai" }, relay: true, policy: { ...policy, keyStatus: "invalid" }, purpose: "perfil" }).route, null);
});

test("Claude por chave de API: nunca cai na assinatura em silêncio", async () => {
  await assert.rejects(claudeCredential({ env: { VORIX_CLAUDE_ACCESS: "api" }, read: async () => { throw new Error("ENOENT"); } }), /CLAUDE_API_SEM_CHAVE/);
  assert.deepEqual(await claudeCredential({ env: { VORIX_CLAUDE_ACCESS: "api" }, read: async (path) => (path.endsWith("api-key") ? "sk-ant-x\n" : "tok") }), { ANTHROPIC_API_KEY: "sk-ant-x" });
  assert.deepEqual(await claudeCredential({ env: {}, read: async () => "tok\n" }), { CLAUDE_CODE_OAUTH_TOKEN: "tok" });
});

test("consumo: rótulo do perfil, sombra e Claude por chave cobrado por chamada", () => {
  assert.match(engineProfileOf({ VORIX_PROFILE_LABEL: "peca-completa@v1" }, { provider: "claude" }), /^perfil:peca-completa@v1/);
  assert.match(engineProfileOf({}, { provider: "codex", shadow: "peca-completa@v1" }), /perfil:nenhum · sombra:peca-completa@v1/);
  const usage = { diretor: { calls: 1, model: "claude-opus-5-5", effort: "relay", perCall: [{ input: 10, output: 5, costUSD: 0.3, ms: 1000 }] } };
  const ctx = { workspaceId: "w", runId: "r", runKind: "original", engineProfile: "p", engineVersion: "v", provider: "claude" };
  const [keyed] = usageRows(usage, { ...ctx, claudeApiMode: true });
  assert.equal(keyed.auth_mode, "api");
  assert.equal(keyed.charge_kind, "por_chamada");
  assert.equal(keyed.charged_usd, 0.3);
  const [subscription] = usageRows(usage, ctx);
  assert.equal(subscription.charge_kind, "assinatura");
  assert.equal(subscription.charged_usd, null);
});

test("piloto e backend: perfil antes da reserva, marca com perfil ilegível não roda, refação usa o perfil da peça", async () => {
  const schedule = await read("scripts/editorial/codex-social-schedule.mjs");
  const backend = await read("scripts/editorial/codex-social-backend.mjs");
  assert.ok(schedule.indexOf("PERFIL DE PRODUÇÃO (10/12/2026, production-profile.mjs)") < schedule.indexOf("RESERVA AUTOMÁTICA (07/12/2026)"), "perfil resolvido antes da reserva automática");
  assert.match(schedule, /PERFIL_PRODUCAO: \$\{reason\} — a marca não roda sem o perfil/);
  assert.match(schedule, /purpose: profileImages \? "perfil"/);
  assert.match(schedule, /productionProfile: \{ id: process\.env\.VORIX_PROFILE_ID/);
  assert.match(schedule, /profileId: process\.env\.VORIX_PROFILE_APPLIED === "1" \? process\.env\.VORIX_PROFILE_ID : undefined/);
  assert.match(backend, /mode === "ai_profile_resolve"/);
  assert.match(backend, /'productionProfile'->>'id' as profile_id from publication_redo_requests/);
  assert.match(backend, /profileRow\.status === "active" \|\| \(typeof request\.onlyIdea === "string" && request\.onlyIdea\)/);
  assert.match(backend, /LIMITES DO PERFIL DA EMPRESA/);
  assert.match(backend, /validateProfileConfig/);
  const deploy = await read("scripts/deploy/deploy-pilot.sh");
  assert.match(deploy, /regression\/perfil-peca-completa-v1\.json/);
});
