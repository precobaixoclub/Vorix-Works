// PERFIS DE PRODUÇÃO DO MOTOR CRIATIVO (10/12/2026, migração 0221): semente idêntica a PECA_COMPLETA_V1, versões
// imutáveis (editar = nova versão), um ativo e uma sombra por empresa, cobrança por uso só com confirmação explícita,
// contingência por perfil só com o perfil alternativo existente, histórico com de → para e quem fez.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import Fastify from "fastify";

import { PECA_COMPLETA_V1, validateProfileConfig } from "../dist/domain/editorial/production-profile.js";
import { changeProfileStatus, createProfileVersion, listProductionProfiles, PROFILE_TRANSITIONS } from "../dist/application/platform-admin/editorial-profiles.usecases.js";
import { PostgresEditorialProfileRepository } from "../dist/infrastructure/storage/postgres/postgres-editorial-profile-repository.js";
import { registerEditorialProfileRoutes } from "../dist/interfaces/api/routes/v1/editorial-profiles.route.js";
import { startTestPostgres } from "./helpers/pglite-test-db.mjs";

const MIGRATION = new URL("../db/migrations/0221_editorial_production_profiles.sql", import.meta.url);
// Duas das quatro empresas da semente existem neste banco; a terceira empresa não é da semente.
const WS_CMKV = "workspace-mwmumsxd-fmvh3h";
const WS_PBC = "workspace-mscc9pi2-jkvwbo";
const WS_OTHER = "ws-outra";
let db, deps;

const clone = (value) => JSON.parse(JSON.stringify(value));
// Perfil só por assinatura (sem cobrança por uso): composição determinística, sem imagem gerada.
const SUBSCRIPTION_ONLY = { ...clone(PECA_COMPLETA_V1), image: { provider: "none", model: null, quality: null, access: "subscription" }, strategy: { allowed: ["composicao_deterministica"], rounds: 1, fallback: false }, limits: { runUsd: 0, dayUsd: 0, monthUsd: 0, maxPaidImagesPerRun: 0, maxAiCallsPerRun: 10 } };

before(async () => {
  db = await startTestPostgres();
  await db.pool.query(`create table workspaces (id text primary key, tenant_id text not null, name text not null)`);
  await db.pool.query(`create table users (id text primary key, name text)`);
  await db.pool.query(`create table whatsapp_approval_rules (tenant_id text not null, workspace_id text not null, enabled boolean not null default false, on_timeout text not null default 'skip',
    on_reject text not null default 'redo', updated_at timestamptz not null default now(), primary key (tenant_id, workspace_id))`);
  await db.pool.query(`insert into workspaces values ($1, 'tenant-vorix', 'CMKV'), ($2, 'tenant-vorix', 'PBC'), ($3, 'tenant-b', 'Outra')`, [WS_CMKV, WS_PBC, WS_OTHER]);
  await db.pool.query(`insert into users values ('u-admin', 'Admin da Plataforma')`);
  await db.pool.query(`insert into whatsapp_approval_rules (tenant_id, workspace_id, enabled, on_timeout, on_reject) values ('tenant-vorix', $1, true, 'skip', 'redo')`, [WS_CMKV]);
  const sql = await readFile(MIGRATION, "utf8");
  await db.pool.query(sql);
  await db.pool.query(sql); // idempotente
  deps = { repository: new PostgresEditorialProfileRepository(db.pool), now: () => new Date() };
});
after(async () => { await db?.stop(); });

const reason = (prefix) => (error) => error instanceof Error && error.message.startsWith(`${prefix}:`);

test("semente da migração = cópia EXATA de PECA_COMPLETA_V1 e passa na validação do domínio", async () => {
  const sql = await readFile(MIGRATION, "utf8");
  const match = /'(\{"schema":1.*?\})'::jsonb/.exec(sql);
  assert.ok(match, "JSON da semente encontrado na migração");
  const seed = JSON.parse(match[1]);
  assert.deepEqual(seed, PECA_COMPLETA_V1);
  assert.deepEqual(Object.keys(seed), Object.keys(PECA_COMPLETA_V1), "mesmas chaves, mesma ordem");
  const validation = validateProfileConfig(seed);
  assert.equal(validation.ok, true, validation.ok ? "" : validation.errors.join("; "));
  assert.deepEqual(validation.config, PECA_COMPLETA_V1, "a normalização não muda nada");
});

test("semente: só empresas existentes, em sombra, com evento 'criado'; repetir a migração não duplica", async () => {
  const { rows } = await db.pool.query("select workspace_id, tenant_id, status, version, profile_key, created_by, config from editorial_production_profiles order by workspace_id");
  assert.deepEqual(rows.map((row) => row.workspace_id), [WS_PBC, WS_CMKV]);
  for (const row of rows) {
    assert.equal(row.status, "shadow");
    assert.equal(row.version, 1);
    assert.equal(row.profile_key, "peca-completa");
    assert.equal(row.tenant_id, "tenant-vorix");
    assert.equal(row.created_by, "migracao-0221");
    assert.deepEqual(row.config, PECA_COMPLETA_V1);
  }
  const { rows: events } = await db.pool.query("select action, to_status, actor from editorial_production_profile_events order by workspace_id");
  assert.deepEqual(events, [{ action: "criado", to_status: "shadow", actor: "migracao-0221" }, { action: "criado", to_status: "shadow", actor: "migracao-0221" }]);
});

test("painel: empresas da semente + empresas com perfil; regra de aprovação só lida", async () => {
  const list = await listProductionProfiles(deps);
  assert.deepEqual(list.map((item) => item.workspaceName), ["CMKV", "PBC"]);
  const cmkv = list.find((item) => item.workspaceId === WS_CMKV);
  assert.deepEqual(cmkv.approval, { enabled: true, onTimeout: "skip", onReject: "redo" });
  assert.equal(list.find((item) => item.workspaceId === WS_PBC).approval, null);
  assert.equal(cmkv.profiles.length, 1);
  assert.equal(cmkv.events[0].actorName, "migracao-0221");
});

test("nova versão: validação do domínio (erros juntos), chave, empresa; versão = maior + 1 em rascunho", async () => {
  const bad = { ...clone(PECA_COMPLETA_V1), strategy: { allowed: ["peca_completa_ia"], rounds: 9, fallback: false }, limits: { ...PECA_COMPLETA_V1.limits, runUsd: 50 } };
  await assert.rejects(createProfileVersion(deps, { workspaceId: WS_PBC, profileKey: "peca-completa", name: "X", config: bad, actor: "u-admin" }), (error) => {
    assert.match(error.message, /^EDITORIAL_AI_INVALID_PROFILE: /);
    assert.match(error.message, /rodadas entre 1 e 3/);
    assert.match(error.message, /execução ≤ dia ≤ mês/);
    return true;
  });
  await assert.rejects(createProfileVersion(deps, { workspaceId: WS_PBC, profileKey: "Chave Ruim", name: "X", config: PECA_COMPLETA_V1, actor: "u-admin" }), reason("EDITORIAL_AI_INVALID_PROFILE"));
  await assert.rejects(createProfileVersion(deps, { workspaceId: "ws-inexistente", profileKey: "peca-completa", name: "X", config: PECA_COMPLETA_V1, actor: "u-admin" }), reason("EDITORIAL_AI_INVALID_WORKSPACE"));
  const selfContingency = { ...clone(PECA_COMPLETA_V1), contingency: { mode: "profile", profileKey: "peca-completa" } };
  await assert.rejects(createProfileVersion(deps, { workspaceId: WS_PBC, profileKey: "peca-completa", name: "X", config: selfContingency, actor: "u-admin" }), /outro perfil/);

  const v2 = await createProfileVersion(deps, { workspaceId: WS_PBC, profileKey: "peca-completa", name: "Peça completa v2", config: { ...clone(PECA_COMPLETA_V1), director: { ...PECA_COMPLETA_V1.director, model: "  claude-opus-5-5 " } }, notes: " teste ", actor: "u-admin" });
  assert.equal(v2.version, 2);
  assert.equal(v2.status, "draft");
  assert.equal(v2.tenantId, "tenant-vorix");
  assert.equal(v2.notes, "teste");
  assert.equal(v2.config.director.model, "claude-opus-5-5", "gravado já normalizado pelo domínio");
  const v3 = await createProfileVersion(deps, { workspaceId: WS_PBC, profileKey: "peca-completa", name: "Peça completa v3", config: PECA_COMPLETA_V1, actor: "u-admin" });
  assert.equal(v3.version, 3);
  const other = await createProfileVersion(deps, { workspaceId: WS_OTHER, profileKey: "peca-completa", name: "Outra", config: PECA_COMPLETA_V1, actor: "u-admin" });
  assert.equal(other.version, 1, "a sequência é por empresa + chave");
  const list = await listProductionProfiles(deps);
  assert.ok(list.some((item) => item.workspaceId === WS_OTHER), "empresa com perfil aparece no painel");
  assert.deepEqual(list.find((item) => item.workspaceId === WS_PBC).profiles.map((item) => item.version), [3, 2, 1], "mais novas primeiro");
});

test("versão gravada é imutável: não existe caminho de atualização do config", () => {
  const methods = Object.getOwnPropertyNames(PostgresEditorialProfileRepository.prototype);
  assert.deepEqual(methods.filter((name) => /update|edit|save|patch|replace/i.test(name)), []);
  assert.deepEqual(PROFILE_TRANSITIONS.retired, []);
});

test("transições: sombra única, ativação com confirmação de cobrança, ativo único, aposentado não volta", async () => {
  const profiles = async () => (await listProductionProfiles(deps)).find((item) => item.workspaceId === WS_PBC).profiles;
  const byVersion = async (version) => (await profiles()).find((item) => item.version === version);
  const v1 = await byVersion(1), v2 = await byVersion(2), v3 = await byVersion(3);

  // v2 em sombra: a sombra atual (v1, semente) volta a rascunho.
  await changeProfileStatus(deps, { id: v2.id, status: "shadow", actor: "u-admin" });
  assert.equal((await byVersion(1)).status, "draft");
  assert.equal((await byVersion(2)).status, "shadow");

  // Ativar com cobrança por uso sem confirmar: recusado, com os limites na mensagem.
  await assert.rejects(changeProfileStatus(deps, { id: v2.id, status: "active", actor: "u-admin" }), (error) => {
    assert.match(error.message, /^EDITORIAL_AI_CONFIRM_CHARGES: Este perfil usa cobrança por uso \(até US\$ 1,00 por execução, US\$ 1,00 por dia, US\$ 10,00 por mês\)\. Confirme para ativar\.$/);
    return true;
  });
  assert.equal((await byVersion(2)).status, "shadow", "nada mudou");
  const active = await changeProfileStatus(deps, { id: v2.id, status: "active", confirmCharges: true, actor: "u-admin" });
  assert.equal(active.status, "active");
  assert.equal(active.activatedBy, "u-admin");
  assert.ok(active.activatedAt);

  // Ativar v3: o ativo atual (v2) é aposentado na mesma transação.
  await changeProfileStatus(deps, { id: v3.id, status: "active", confirmCharges: true, actor: "u-admin" });
  const after = await profiles();
  assert.deepEqual(after.filter((item) => item.status === "active").map((item) => item.version), [3]);
  const retired = after.find((item) => item.version === 2);
  assert.equal(retired.status, "retired");
  assert.ok(retired.retiredAt);
  const { rows: [count] } = await db.pool.query("select count(*)::int as n from editorial_production_profiles where workspace_id=$1 and status='active'", [WS_PBC]);
  assert.equal(count.n, 1);

  // Transições proibidas.
  await assert.rejects(changeProfileStatus(deps, { id: v2.id, status: "draft", actor: "u-admin" }), /aposentado não volta/);
  await assert.rejects(changeProfileStatus(deps, { id: v2.id, status: "active", confirmCharges: true, actor: "u-admin" }), reason("EDITORIAL_AI_INVALID_TRANSITION"));
  await assert.rejects(changeProfileStatus(deps, { id: v3.id, status: "shadow", actor: "u-admin" }), reason("EDITORIAL_AI_INVALID_TRANSITION"));
  await assert.rejects(changeProfileStatus(deps, { id: v3.id, status: "draft", actor: "u-admin" }), reason("EDITORIAL_AI_INVALID_TRANSITION"));
  await assert.rejects(changeProfileStatus(deps, { id: v3.id, status: "active", actor: "u-admin" }), /já está em ativo/);
  await assert.rejects(changeProfileStatus(deps, { id: "prof-nao-existe", status: "active", actor: "u-admin" }), reason("EDITORIAL_AI_PROFILE_NOT_FOUND"));

  // Rascunho → aposentado e ativo → aposentado (sem ativo: o piloto usa o caminho atual).
  await changeProfileStatus(deps, { id: v1.id, status: "retired", actor: "u-admin" });
  await changeProfileStatus(deps, { id: v3.id, status: "retired", actor: "u-admin" });
  assert.equal((await profiles()).filter((item) => item.status === "active").length, 0);

  // Histórico: de → para e quem fez, incluindo os perfis deslocados.
  const events = (await listProductionProfiles(deps)).find((item) => item.workspaceId === WS_PBC).events;
  const trail = events.slice().reverse().map((event) => `${event.action}:${event.fromStatus ?? "-"}>${event.toStatus}`);
  assert.deepEqual(trail, ["criado:->shadow", "criado:->draft", "criado:->draft", "rascunho:shadow>draft", "em_sombra:draft>shadow", "ativado:shadow>active", "aposentado:active>retired", "ativado:draft>active", "aposentado:draft>retired", "aposentado:active>retired"]);
  assert.ok(events.filter((event) => event.actor === "u-admin").every((event) => event.actorName === "Admin da Plataforma"));
  assert.equal(events.find((event) => event.action === "ativado").detail.cobrancaConfirmada, true);
  // A versão gravada nunca mudou de conteúdo ao longo das transições.
  assert.deepEqual((await byVersion(3)).config, PECA_COMPLETA_V1);
});

test("perfil só por assinatura ativa sem confirmação; contingência por perfil exige o alternativo na empresa", async () => {
  const plain = await createProfileVersion(deps, { workspaceId: WS_OTHER, profileKey: "assinatura", name: "Só assinatura", config: SUBSCRIPTION_ONLY, actor: "u-admin" });
  assert.equal((await changeProfileStatus(deps, { id: plain.id, status: "active", actor: "u-admin" })).status, "active");

  const withContingency = await createProfileVersion(deps, { workspaceId: WS_CMKV, profileKey: "com-reserva", name: "Com reserva", config: { ...clone(SUBSCRIPTION_ONLY), contingency: { mode: "profile", profileKey: "reserva" } }, actor: "u-admin" });
  await assert.rejects(changeProfileStatus(deps, { id: withContingency.id, status: "active", actor: "u-admin" }), reason("EDITORIAL_AI_CONTINGENCY_MISSING"));
  // Na outra empresa não vale.
  await createProfileVersion(deps, { workspaceId: WS_OTHER, profileKey: "reserva", name: "Reserva (outra empresa)", config: SUBSCRIPTION_ONLY, actor: "u-admin" });
  await assert.rejects(changeProfileStatus(deps, { id: withContingency.id, status: "active", actor: "u-admin" }), reason("EDITORIAL_AI_CONTINGENCY_MISSING"));
  await createProfileVersion(deps, { workspaceId: WS_CMKV, profileKey: "reserva", name: "Reserva", config: SUBSCRIPTION_ONLY, actor: "u-admin" });
  assert.equal((await changeProfileStatus(deps, { id: withContingency.id, status: "active", actor: "u-admin" })).status, "active");
  // A sombra da semente (CMKV) continua: ativo e sombra são lugares independentes.
  const cmkv = (await listProductionProfiles(deps)).find((item) => item.workspaceId === WS_CMKV).profiles;
  assert.deepEqual(cmkv.filter((item) => item.status !== "draft").map((item) => `${item.profileKey}:${item.status}`).sort(), ["com-reserva:active", "peca-completa:shadow"]);
});

test("config gravado que não passa mais na validação não vai para sombra nem ativo", async () => {
  const broken = { ...clone(PECA_COMPLETA_V1), strategy: { allowed: ["peca_completa_ia"], rounds: 7, fallback: false } };
  await db.pool.query(`insert into editorial_production_profiles (id, tenant_id, workspace_id, profile_key, version, name, status, config) values ('prof-velho', 'tenant-b', $1, 'velho', 1, 'Velho', 'draft', $2::jsonb)`, [WS_OTHER, JSON.stringify(broken)]);
  await assert.rejects(changeProfileStatus(deps, { id: "prof-velho", status: "shadow", actor: "u-admin" }), /^Error: EDITORIAL_AI_INVALID_PROFILE: a versão gravada não passa mais/);
  await assert.rejects(changeProfileStatus(deps, { id: "prof-velho", status: "active", confirmCharges: true, actor: "u-admin" }), reason("EDITORIAL_AI_INVALID_PROFILE"));
  assert.equal((await changeProfileStatus(deps, { id: "prof-velho", status: "retired", actor: "u-admin" })).status, "retired", "aposentar não exige validação");
});

test("rotas: só administrador da plataforma; erros traduzidos (400/404); criação 201", async () => {
  const principal = { current: { tenantId: "tenant-vorix", userId: "u-admin", role: "owner", isPlatformAdmin: true } };
  const app = Fastify();
  app.addHook("onRequest", async (req) => { req.zunoContext = { principal: principal.current }; });
  app.setErrorHandler((error, _req, reply) => reply.code(error.statusCode ?? 500).send({ code: error.code, message: error.message }));
  await registerEditorialProfileRoutes(app, deps);

  const list = await app.inject({ method: "GET", url: "/admin/editorial-ai/profiles" });
  assert.equal(list.statusCode, 200);
  assert.ok(list.json().data.workspaces.length >= 3);

  const created = await app.inject({ method: "POST", url: "/admin/editorial-ai/profiles", payload: { workspaceId: WS_PBC, profileKey: "rota", name: "Pela rota", config: SUBSCRIPTION_ONLY } });
  assert.equal(created.statusCode, 201);
  const profile = created.json().data.profile;
  assert.equal(profile.status, "draft");

  const invalid = await app.inject({ method: "POST", url: "/admin/editorial-ai/profiles", payload: { workspaceId: WS_PBC, profileKey: "rota", name: "X", config: { schema: 2 } } });
  assert.equal(invalid.statusCode, 400);
  assert.match(invalid.json().message, /schema 1/);
  assert.doesNotMatch(invalid.json().message, /EDITORIAL_AI_/);

  const charges = await app.inject({ method: "POST", url: `/admin/editorial-ai/profiles/${encodeURIComponent((await createProfileVersion(deps, { workspaceId: WS_PBC, profileKey: "rota-paga", name: "Paga", config: PECA_COMPLETA_V1, actor: "u-admin" })).id)}/status`, payload: { status: "active" } });
  assert.equal(charges.statusCode, 400);
  assert.match(charges.json().message, /^Este perfil usa cobrança por uso/);

  const badStatus = await app.inject({ method: "POST", url: `/admin/editorial-ai/profiles/${profile.id}/status`, payload: { status: "publicado" } });
  assert.equal(badStatus.statusCode, 400);
  const missing = await app.inject({ method: "POST", url: "/admin/editorial-ai/profiles/prof-nada/status", payload: { status: "shadow" } });
  assert.equal(missing.statusCode, 404);
  const shadow = await app.inject({ method: "POST", url: `/admin/editorial-ai/profiles/${profile.id}/status`, payload: { status: "shadow" } });
  assert.equal(shadow.statusCode, 200);
  assert.equal(shadow.json().data.profile.status, "shadow");

  principal.current = { ...principal.current, isPlatformAdmin: false };
  assert.equal((await app.inject({ method: "GET", url: "/admin/editorial-ai/profiles" })).statusCode, 403);
  assert.equal((await app.inject({ method: "POST", url: `/admin/editorial-ai/profiles/${profile.id}/status`, payload: { status: "retired" } })).statusCode, 403);
  await app.close();
});
