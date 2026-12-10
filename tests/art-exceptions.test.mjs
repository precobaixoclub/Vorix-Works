import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import Fastify from "fastify";

import { artOnlyRetention, approvalDimensions } from "../scripts/editorial/creative-strategies.mjs";
import { registerArtExceptionRoutes } from "../dist/interfaces/api/routes/v1/art-exceptions.route.js";
import { registerWorkspaceTenantGuard } from "../dist/interfaces/api/http/workspace-tenant-guard.js";
import { PostgresArtExceptionRepository } from "../dist/infrastructure/storage/postgres/postgres-art-exception-repository.js";
import { claimArtException, consumedArtExceptionMatches, linkArtExceptionPublication, releaseArtException, requestArtException } from "../dist/infrastructure/storage/postgres/editorial-art-exception-store.js";
import { startTestPostgres } from "./helpers/pglite-test-db.mjs";

// AUTORIZAÇÃO ARTÍSTICA EXCEPCIONAL (10/12/2026, migração 0219): uma pessoa com permissão de aprovar publicações autoriza,
// no painel, UMA imagem exata (sha256) retida SÓ pela nota artística. O piso global não muda, a nota do motor fica
// preservada, nada é publicado pela autorização e a peça segue para a aprovação explícita no WhatsApp.

const SHA_A = "a".repeat(64), SHA_B = "b".repeat(64), SHA_C = "c".repeat(64);
const A = { tenantId: "tenant-a", workspaceId: "ws-a" };
let db, counter = 0;
const nextId = () => `artx-test-${++counter}`;

before(async () => {
  db = await startTestPostgres();
  await db.pool.query("create table users (id text primary key, name text)");
  await db.pool.query("insert into users values ('u-aprovador', 'Pessoa Aprovadora'), ('u-outra', 'Outra Pessoa')");
  const sql = await readFile(new URL("../db/migrations/0219_editorial_art_exceptions.sql", import.meta.url), "utf8");
  await db.pool.query(sql);
  await db.pool.query(sql); // idempotente
});
after(async () => { await db.stop(); });

const request = (overrides = {}) => ({ sha256: SHA_A, ideaExternalId: "CMKV-FABRICA-2026-023", runId: "run-1", ideaTitle: "Pauta", artMean: 6.8, artMinimum: 7, retentionReason: "artística (arte 6.8)",
  dimensions: { artistic: { ok: false } }, preview: Buffer.from([0xff, 0xd8, 0xff, 0xd9]), caption: "Legenda", ...overrides });

function buildApp(principalRef) {
  const app = Fastify();
  app.addHook("onRequest", async (req) => { req.zunoContext = { principal: principalRef.current }; });
  app.setErrorHandler((error, _req, reply) => reply.code(error.statusCode ?? 500).send({ code: error.code, message: error.message }));
  const workspaces = { "ws-a": { id: "ws-a", tenantId: "tenant-a", status: "active" }, "ws-b": { id: "ws-b", tenantId: "tenant-b", status: "active" }, "ws-a2": { id: "ws-a2", tenantId: "tenant-a", status: "active" } };
  registerWorkspaceTenantGuard(app, { getById: async (id) => workspaces[id] });
  return app;
}
const owner = { tenantId: "tenant-a", userId: "u-aprovador", role: "owner" };

test("artOnlyRetention: só quando a ÚNICA dimensão reprovada é a artística medida", () => {
  const review = (art, extra = {}) => ({ verdict: "approve", scores: { pauta: 8, comunicacao: 8, persuasao: 7, conceito: 8 }, art: { mean: art, scores: { originalidade: 7 }, weakest: [] }, consumer: { mean: 7, scores: { entendimento: 7 } }, ...extra });
  const artOnly = approvalDimensions({ gate: { approved: true }, review: review(6.8), env: {} });
  assert.equal(artOnly.ok, false);
  assert.equal(artOnlyRetention(artOnly), true);
  assert.equal(artOnlyRetention(approvalDimensions({ gate: { approved: true }, review: review(7.2), env: {} })), false, "aprovada: nada a autorizar");
  assert.equal(artOnlyRetention(approvalDimensions({ gate: { approved: false }, review: review(6.8), env: {} })), false, "Gate reprovado: sem exceção");
  assert.equal(artOnlyRetention(approvalDimensions({ gate: { approved: true }, review: review(6.8, { verdict: "reject" }), env: {} })), false, "revisão técnica reprovada: sem exceção");
  assert.equal(artOnlyRetention(approvalDimensions({ gate: { approved: true }, review: review(6.8, { scores: { pauta: 8, comunicacao: 6, persuasao: 7, conceito: 8 } }), env: {} })), false, "comercial reprovada: sem exceção");
  assert.equal(artOnlyRetention(approvalDimensions({ gate: { approved: true }, review: review(6.8, { consumer: { mean: 4, scores: { entendimento: 4 } } }), env: {} })), false, "consumidor compromete: sem exceção");
  assert.equal(artOnlyRetention(approvalDimensions({ gate: { approved: true }, review: { ...review(6.8), art: { mean: 6.8, scores: { originalidade: 5 }, weakest: [] } }, env: {} })), false, "criativa reprovada: sem exceção");
  assert.equal(artOnlyRetention(undefined), false);
  assert.equal(approvalDimensions({ gate: { approved: true }, review: review(6.9), env: {} }).artMinimum, 7, "o piso global continua 7,0");
});

test("pedido do piloto: um registro por imagem exata; repetido não duplica; nota e motivo preservados", async () => {
  const first = await requestArtException(db.pool, A, request(), nextId);
  assert.equal(first.status, "pending"); assert.equal(first.created, true);
  const again = await requestArtException(db.pool, A, request({ runId: "run-2" }), nextId);
  assert.equal(again.id, first.id); assert.equal(again.created, false);
  const { rows } = await db.pool.query("select engine_art_mean, art_minimum, retention_reason, run_id from editorial_art_exceptions where image_sha256=$1", [SHA_A]);
  assert.equal(rows.length, 1);
  assert.equal(Number(rows[0].engine_art_mean), 6.8); assert.equal(Number(rows[0].art_minimum), 7);
  assert.equal(rows[0].retention_reason, "artística (arte 6.8)"); assert.equal(rows[0].run_id, "run-1", "o registro original não é sobrescrito");
});

test("rotas: exige permissão de aprovar publicações, isola a empresa e o acesso por pessoa", async () => {
  const principal = { current: { ...owner, permissions: ["publication:read"] } };
  const app = buildApp(principal);
  await registerArtExceptionRoutes(app, { repository: new PostgresArtExceptionRepository(db.pool), now: () => new Date("2026-12-10T12:00:00Z") });
  try {
    assert.equal((await app.inject({ method: "GET", url: "/editorial/art-exceptions?workspaceId=ws-a" })).statusCode, 403, "sem publication:approve");
    principal.current = owner;
    assert.equal((await app.inject({ method: "GET", url: "/editorial/art-exceptions?workspaceId=ws-b" })).statusCode, 404, "empresa de outra conta");
    principal.current = { ...owner, workspaceIds: ["ws-a2"] };
    assert.equal((await app.inject({ method: "GET", url: "/editorial/art-exceptions?workspaceId=ws-a" })).statusCode, 404, "fora do acesso da pessoa");
    principal.current = owner;
    const listed = await app.inject({ method: "GET", url: "/editorial/art-exceptions?workspaceId=ws-a" });
    assert.equal(listed.statusCode, 200);
    const [item] = listed.json().data.items;
    assert.equal(item.status, "pending"); assert.equal(item.engineArtMean, 6.8); assert.match(item.previewDataUrl, /^data:image\/jpeg;base64,/);
    // A mesma decisão por outra empresa (id certo, empresa errada) não encontra nada.
    const crossTenant = await requestArtException(db.pool, { tenantId: "tenant-b", workspaceId: "ws-b" }, request({ sha256: SHA_C, ideaExternalId: "OUTRA-1" }), nextId);
    const wrong = await app.inject({ method: "POST", url: `/editorial/art-exceptions/${crossTenant.id}/decision`, payload: { workspaceId: "ws-a", decision: "authorize", reason: "Autorizo esta peça de outra empresa" } });
    assert.equal(wrong.statusCode, 404);
    const short = await app.inject({ method: "POST", url: `/editorial/art-exceptions/${item.id}/decision`, payload: { workspaceId: "ws-a", decision: "authorize", reason: "ok" } });
    assert.equal(short.statusCode, 400, "motivo obrigatório (mínimo 10)");
  } finally { await app.close(); }
});

test("decisão: definitiva, atômica sob concorrência, com responsável, data, motivo e canal", async () => {
  const principal = { current: owner };
  const app = buildApp(principal);
  await registerArtExceptionRoutes(app, { repository: new PostgresArtExceptionRepository(db.pool), now: () => new Date("2026-12-10T12:00:00Z") });
  try {
    const { rows: [pending] } = await db.pool.query("select id from editorial_art_exceptions where image_sha256=$1", [SHA_A]);
    const url = `/editorial/art-exceptions/${pending.id}/decision`;
    const [one, two] = await Promise.all([
      app.inject({ method: "POST", url, payload: { workspaceId: "ws-a", decision: "authorize", reason: "Peça aprovada por mim: autorizo só esta imagem" } }),
      app.inject({ method: "POST", url, payload: { workspaceId: "ws-a", decision: "decline", reason: "Mantenho a retenção desta peça" } }),
    ]);
    assert.deepEqual([one.statusCode, two.statusCode].sort(), [200, 409], "só uma decisão vale");
    const { rows: [row] } = await db.pool.query("select * from editorial_art_exceptions where id=$1", [pending.id]);
    assert.ok(["authorized", "declined"].includes(row.status));
    assert.equal(row.decided_by_user_id, "u-aprovador"); assert.equal(row.decided_by_name, "Pessoa Aprovadora");
    assert.equal(row.decision_channel, "painel (sessão autenticada)"); assert.ok(row.decided_at);
    assert.equal(Number(row.engine_art_mean), 6.8, "a nota original do motor fica preservada");
    // Para o resto do teste, o estado autorizado (a decisão que venceu pode ter sido a recusa).
    if (row.status !== "authorized") await db.pool.query("update editorial_art_exceptions set status='authorized', decision_reason='Autorização de teste' where id=$1", [pending.id]);
    const again = await app.inject({ method: "POST", url, payload: { workspaceId: "ws-a", decision: "decline", reason: "Mudei de ideia sobre a peça" } });
    assert.equal(again.statusCode, 409);
  } finally { await app.close(); }
});

test("consumo pelo piloto: só a imagem exata e a mesma pauta; uma execução só; liberação se a publicação falhar", async () => {
  assert.equal((await claimArtException(db.pool, A, { sha256: SHA_B, runId: "run-x", ideaExternalId: "CMKV-FABRICA-2026-023" })).claimed, false, "outra imagem: não vale");
  assert.equal((await claimArtException(db.pool, A, { sha256: SHA_A, runId: "run-x", ideaExternalId: "OUTRA-PAUTA" })).claimed, false, "outra pauta: não vale");
  assert.equal((await claimArtException(db.pool, { tenantId: "tenant-b", workspaceId: "ws-a" }, { sha256: SHA_A, runId: "run-x", ideaExternalId: "CMKV-FABRICA-2026-023" })).claimed, false, "outra conta: não vale");
  const results = await Promise.all([1, 2, 3].map((n) => claimArtException(db.pool, A, { sha256: SHA_A, runId: `run-${n}0`, ideaExternalId: "CMKV-FABRICA-2026-023" })));
  const winners = results.filter((item) => item.claimed);
  assert.equal(winners.length, 1, "consumo atômico: uma execução só");
  const winner = winners[0];
  assert.equal(winner.exception.decidedByUserId, "u-aprovador"); assert.equal(winner.exception.engineArtMean, 6.8);
  const runId = (await db.pool.query("select consumed_run_id from editorial_art_exceptions where id=$1", [winner.exception.id])).rows[0].consumed_run_id;
  // Na publicação: confere execução, imagem e pauta.
  assert.equal(await consumedArtExceptionMatches(db.pool, A, { id: winner.exception.id, runId, sha256: SHA_A, ideaExternalId: "CMKV-FABRICA-2026-023" }), true);
  assert.equal(await consumedArtExceptionMatches(db.pool, A, { id: winner.exception.id, runId, sha256: SHA_B, ideaExternalId: "CMKV-FABRICA-2026-023" }), false, "imagem modificada");
  assert.equal(await consumedArtExceptionMatches(db.pool, A, { id: winner.exception.id, runId: "outra-execucao", sha256: SHA_A, ideaExternalId: "CMKV-FABRICA-2026-023" }), false, "outra execução");
  // Falha antes de criar a publicação: volta a valer; depois de ligada a uma publicação, nunca mais.
  assert.equal((await releaseArtException(db.pool, A, { id: winner.exception.id, runId: "outra-execucao" })).released, false);
  assert.equal((await releaseArtException(db.pool, A, { id: winner.exception.id, runId })).released, true);
  const reclaimed = await claimArtException(db.pool, A, { sha256: SHA_A, runId: "run-final", ideaExternalId: "CMKV-FABRICA-2026-023" });
  assert.equal(reclaimed.claimed, true);
  assert.equal((await linkArtExceptionPublication(db.pool, A, { id: reclaimed.exception.id, publicationId: "post-1" })).linked, true);
  assert.equal(await consumedArtExceptionMatches(db.pool, A, { id: reclaimed.exception.id, runId: "run-final", sha256: SHA_A, ideaExternalId: "CMKV-FABRICA-2026-023" }), false, "já ligada a uma publicação: não vale para outra");
  assert.equal((await releaseArtException(db.pool, A, { id: reclaimed.exception.id, runId: "run-final" })).released, false);
  assert.equal((await claimArtException(db.pool, A, { sha256: SHA_A, runId: "run-z", ideaExternalId: "CMKV-FABRICA-2026-023" })).claimed, false, "consumida: não se reutiliza");
});

test("imagem modificada para a mesma pauta invalida o pedido/autorização anterior; integridade no banco", async () => {
  const scope = { tenantId: "tenant-a", workspaceId: "ws-a2" };
  const old = await requestArtException(db.pool, scope, request({ sha256: "d".repeat(64), ideaExternalId: "RA-NOVA-2026-099" }), nextId);
  await db.pool.query("update editorial_art_exceptions set status='authorized', decided_by_user_id='u-outra', decided_at=now(), decision_reason='Autorizo esta imagem' where id=$1", [old.id]);
  const fresh = await requestArtException(db.pool, scope, request({ sha256: "e".repeat(64), ideaExternalId: "RA-NOVA-2026-099", runId: "run-nova" }), nextId);
  assert.equal(fresh.status, "pending");
  const { rows: [previous] } = await db.pool.query("select status, invalidated_reason from editorial_art_exceptions where id=$1", [old.id]);
  assert.equal(previous.status, "invalidated"); assert.match(previous.invalidated_reason, /imagem exata/);
  assert.equal((await claimArtException(db.pool, scope, { sha256: "d".repeat(64), runId: "r", ideaExternalId: "RA-NOVA-2026-099" })).claimed, false, "a autorização antiga não vale mais");
  await assert.rejects(db.pool.query("update editorial_art_exceptions set status='authorized', decided_by_user_id=null where id=$1", [fresh.id]), /check/i, "autorizada exige responsável, data e motivo");
  await assert.rejects(db.pool.query("insert into editorial_art_exceptions (id, tenant_id, workspace_id, idea_external_id, run_id, version_label, image_sha256, engine_art_mean, art_minimum, retention_reason) values ('x','t','w','i','r','v','nao-e-sha',1,7,'r')"), /check/i, "sha256 inválido");
});
