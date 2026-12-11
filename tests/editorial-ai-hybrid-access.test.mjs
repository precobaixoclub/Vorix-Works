// ACESSO HÍBRIDO DO MOTOR CRIATIVO (10/12/2026, migração 0222): limite mensal por provedor (OpenAI = 'codex' +
// 'openai_images'; Anthropic = 'anthropic'), teto global mensal de US$ 15,00, gasto do mês por provedor com a MESMA conta das
// janelas do piloto (reserva aberta = estimativa; acertada = coalesce(custo, estimativa)) e a lista de alternâncias e
// bloqueios (editorial_ai_auth_events), mais recentes primeiro, só para administrador da plataforma.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import Fastify from "fastify";

import { getEditorialAiOverview, getEditorialAiSpend, getEditorialAuthEvents, updateEditorialAiSettings } from "../dist/application/platform-admin/editorial-ai-admin.usecases.js";
import { profileChargesUsage, PECA_COMPLETA_V1, validateProfileConfig } from "../dist/domain/editorial/production-profile.js";
import { PostgresEditorialAiRepository } from "../dist/infrastructure/storage/postgres/postgres-editorial-ai-repository.js";
import { registerEditorialAiRoutes } from "../dist/interfaces/api/routes/v1/editorial-ai.route.js";
import { startTestPostgres } from "./helpers/pglite-test-db.mjs";

const migration = (name) => readFile(new URL(`../db/migrations/${name}`, import.meta.url), "utf8");
const MIGRATIONS = ["0217_editorial_ai_providers.sql", "0218_editorial_ai_images.sql", "0220_editorial_ai_usage.sql", "0221_editorial_production_profiles.sql", "0222_editorial_ai_hybrid_access.sql"];
const WS_CMKV = "workspace-mwmumsxd-fmvh3h";
let db, deps;

before(async () => {
  db = await startTestPostgres();
  await db.pool.query(`create table workspaces (id text primary key, tenant_id text not null, name text not null)`);
  await db.pool.query(`create table publication_approval_requests (publication_id text, decision text, created_at timestamptz not null default now())`);
  await db.pool.query(`insert into workspaces values ($1, 'tenant-vorix', 'CMKV')`, [WS_CMKV]);
  for (const name of MIGRATIONS) await db.pool.query(await migration(name));
  await db.pool.query(await migration("0222_editorial_ai_hybrid_access.sql")); // idempotente
  deps = { repository: new PostgresEditorialAiRepository(db.pool), secretManager: {}, verifyKey: async () => ({ status: "active", message: "ok" }), now: () => new Date() };
});
after(async () => { await db?.stop(); });

test("migração 0222: aditiva sobre as anteriores; padrões OpenAI 15, Anthropic 10 e teto global mensal 15", async () => {
  const settings = await getEditorialAiOverview(deps);
  assert.deepEqual(settings.limits, { runUsd: 1, dayUsd: 2, monthUsd: 15, openaiMonthUsd: 15, anthropicMonthUsd: 10 });
  const sql = await migration("0222_editorial_ai_hybrid_access.sql");
  assert.doesNotMatch(sql, /\r\n/, "fim de linha LF");
  assert.match(sql, /add column if not exists limit_month_openai_usd numeric\(10, 4\) not null default 15\.0000/);
  assert.match(sql, /add column if not exists limit_month_anthropic_usd numeric\(10, 4\) not null default 10\.0000/);
  // Tipos e provedores fora da lista são recusados pelo banco.
  await assert.rejects(db.pool.query(`insert into editorial_ai_auth_events (id, provider, kind, reason) values ('x1', 'google', 'limite', 'r')`), /editorial_ai_auth_events_provider_check/);
  await assert.rejects(db.pool.query(`insert into editorial_ai_auth_events (id, provider, kind, reason) values ('x2', 'openai', 'outro', 'r')`), /editorial_ai_auth_events_kind_check/);
  await assert.rejects(db.pool.query(`insert into editorial_ai_auth_events (id, provider, kind) values ('x3', 'openai', 'limite')`), /null value/);
});

test("limites por provedor: ida e volta pelo caso de uso; fora da faixa recusado sem gravar nada", async () => {
  const saved = await updateEditorialAiSettings(deps, { limits: { openaiMonthUsd: 12.5, anthropicMonthUsd: 7.25 } }, "u-admin");
  assert.equal(saved.limits.openaiMonthUsd, 12.5);
  assert.equal(saved.limits.anthropicMonthUsd, 7.25);
  assert.equal(saved.limits.monthUsd, 15, "os outros limites não mudam");
  assert.equal(saved.updatedBy, "u-admin");
  for (const bad of [-1, 10_001, Number.NaN, Number.POSITIVE_INFINITY]) {
    await assert.rejects(updateEditorialAiSettings(deps, { limits: { anthropicMonthUsd: bad } }, "u-admin"), /EDITORIAL_AI_INVALID_LIMIT/);
    await assert.rejects(updateEditorialAiSettings(deps, { limits: { openaiMonthUsd: bad } }, "u-admin"), /EDITORIAL_AI_INVALID_LIMIT/);
  }
  const after = await getEditorialAiOverview(deps);
  assert.deepEqual(after.limits, { runUsd: 1, dayUsd: 2, monthUsd: 15, openaiMonthUsd: 12.5, anthropicMonthUsd: 7.25 });
  // Junto com os globais, no mesmo salvar (como o botão "Salvar limites" do painel).
  const all = await updateEditorialAiSettings(deps, { limits: { runUsd: 1, dayUsd: 3, monthUsd: 15, openaiMonthUsd: 15, anthropicMonthUsd: 10 } }, "u-admin");
  assert.deepEqual(all.limits, { runUsd: 1, dayUsd: 3, monthUsd: 15, openaiMonthUsd: 15, anthropicMonthUsd: 10 });
});

test("gasto do mês por provedor: OpenAI = codex + openai_images, Anthropic = anthropic; conta das janelas do piloto", async () => {
  const rows = [
    // OpenAI: acertada (custo), reservada (estimativa), acertada sem custo (estimativa), imagem acertada; mês passado fora.
    ["s1", "codex", "settled", 0.5, 0.2, "now()"],
    ["s2", "codex", "reserved", 0.3, null, "now()"],
    ["s3", "openai_images", "settled", 0.08, null, "now()"],
    ["s4", "openai_images", "settled", 0.2, 0.05, "now()"],
    ["s5", "codex", "settled", 9, 9, "date_trunc('month', now()) - interval '1 day'"],
    // Anthropic: acertada + reservada.
    ["s6", "anthropic", "settled", 1, 0.4, "now()"],
    ["s7", "anthropic", "reserved", 0.6, null, "now()"],
  ];
  for (const [id, provider, status, estimate, cost, createdAt] of rows) {
    await db.pool.query(`insert into editorial_ai_spend (id, workspace_id, provider, auth_mode, status, estimate_usd, cost_usd, created_at) values ($1, $2, $3, 'api', $4, $5, $6, ${createdAt})`, [id, WS_CMKV, provider, status, estimate, cost]);
  }
  const spend = await getEditorialAiSpend(deps, {});
  assert.ok(Math.abs(spend.monthByProvider.openaiUsd - (0.2 + 0.3 + 0.08 + 0.05)) < 1e-9, `openai ${spend.monthByProvider.openaiUsd}`);
  assert.ok(Math.abs(spend.monthByProvider.anthropicUsd - (0.4 + 0.6)) < 1e-9, `anthropic ${spend.monthByProvider.anthropicUsd}`);
});

test("alternâncias e bloqueios: mais recentes primeiro, com o nome da empresa; no máximo 50", async () => {
  await db.pool.query(`insert into editorial_ai_auth_events (id, workspace_id, run_id, provider, kind, from_route, to_route, reason, created_at) values
    ('ev-1', $1, 'run-1', 'anthropic', 'alternancia', 'assinatura', 'api', 'cota da assinatura esgotada', now() - interval '2 hours'),
    ('ev-2', $1, 'run-1', 'anthropic', 'retorno', 'api', 'assinatura', 'cota renovada', now() - interval '1 hour'),
    ('ev-3', 'ws-sumiu', 'run-2', 'openai', 'limite', null, null, 'limite mensal da OpenAI (US$ 15,00)', now())`, [WS_CMKV]);
  const events = await getEditorialAuthEvents(deps);
  assert.deepEqual(events.map((event) => event.id), ["ev-3", "ev-2", "ev-1"]);
  assert.equal(events[0].workspaceName, undefined, "empresa que não existe mais: sem nome");
  assert.equal(events[0].workspaceId, "ws-sumiu");
  assert.equal(events[0].fromRoute, undefined);
  assert.deepEqual({ ...events[2], createdAt: undefined }, { id: "ev-1", workspaceId: WS_CMKV, workspaceName: "CMKV", runId: "run-1", provider: "anthropic", kind: "alternancia", fromRoute: "assinatura", toRoute: "api", reason: "cota da assinatura esgotada", createdAt: undefined });
  for (let index = 0; index < 60; index += 1) {
    await db.pool.query(`insert into editorial_ai_auth_events (id, provider, kind, reason, created_at) values ($1, 'openai', 'erro', 'falha', now() - interval '1 day')`, [`ev-old-${index}`]);
  }
  const limited = await getEditorialAuthEvents(deps);
  assert.equal(limited.length, 50);
  assert.equal(limited[0].id, "ev-3");
});

test("rotas: limites novos pela PATCH (faixa no schema), gasto por provedor no /spend, eventos só para administrador", async () => {
  const principal = { current: { tenantId: "tenant-vorix", userId: "u-admin", role: "owner", isPlatformAdmin: true } };
  const app = Fastify();
  app.addHook("onRequest", async (req) => { req.zunoContext = { principal: principal.current }; });
  app.setErrorHandler((error, _req, reply) => reply.code(error.statusCode ?? 500).send({ code: error.code, message: error.message }));
  await registerEditorialAiRoutes(app, deps);

  const patched = await app.inject({ method: "PATCH", url: "/admin/editorial-ai/settings", payload: { limits: { openaiMonthUsd: 14, anthropicMonthUsd: 9 } } });
  assert.equal(patched.statusCode, 200);
  assert.equal(patched.json().data.settings.limits.openaiMonthUsd, 14);
  assert.equal(patched.json().data.settings.limits.anthropicMonthUsd, 9);
  assert.equal((await app.inject({ method: "PATCH", url: "/admin/editorial-ai/settings", payload: { limits: { anthropicMonthUsd: -1 } } })).statusCode, 400);
  assert.equal((await app.inject({ method: "PATCH", url: "/admin/editorial-ai/settings", payload: { limits: { anthropicMonthUsd: "muito" } } })).statusCode, 400);
  assert.equal((await app.inject({ method: "GET", url: "/admin/editorial-ai" })).json().data.settings.limits.anthropicMonthUsd, 9);

  const spend = await app.inject({ method: "GET", url: "/admin/editorial-ai/spend" });
  assert.equal(spend.statusCode, 200);
  assert.ok(spend.json().data.spend.monthByProvider.anthropicUsd > 0);

  const events = await app.inject({ method: "GET", url: "/admin/editorial-ai/auth-events" });
  assert.equal(events.statusCode, 200);
  assert.equal(events.json().data.events.length, 50);

  principal.current = { ...principal.current, isPlatformAdmin: false };
  assert.equal((await app.inject({ method: "GET", url: "/admin/editorial-ai/auth-events" })).statusCode, 403);
  assert.equal((await app.inject({ method: "PATCH", url: "/admin/editorial-ai/settings", payload: { limits: { anthropicMonthUsd: 1 } } })).statusCode, 403);
  await app.close();
});

test("perfil híbrido: válido no domínio e conta como cobrança por uso (ativar exige autorização)", () => {
  const hybrid = { ...structuredClone(PECA_COMPLETA_V1), director: { ...PECA_COMPLETA_V1.director, access: "hybrid" }, review: { ...PECA_COMPLETA_V1.review, access: "hybrid" } };
  const validation = validateProfileConfig(hybrid);
  assert.equal(validation.ok, true, validation.ok ? "" : validation.errors.join("; "));
  const noImage = { ...validation.config, image: { provider: "none", model: null, quality: null, access: "hybrid" } };
  assert.equal(profileChargesUsage(noImage), true);
  const subscriptionOnly = { ...noImage, director: { ...noImage.director, access: "subscription" }, review: { ...noImage.review, access: "subscription" }, image: { ...noImage.image, access: "subscription" } };
  assert.equal(profileChargesUsage(subscriptionOnly), false);
});
