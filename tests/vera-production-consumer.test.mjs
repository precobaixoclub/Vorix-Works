import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { applyMigrations } from "../dist/infrastructure/storage/postgres/migration-runner.js";
import { PostgresWorkspaceRepository } from "../dist/infrastructure/storage/postgres/postgres-workspace-repository.js";
import { PostgresEditorialIdeaRepository } from "../dist/infrastructure/storage/postgres/postgres-editorial-idea-repository.js";
import { parseManualEditorialIdea } from "../dist/domain/editorial/editorial-idea.model.js";
import { startTestPostgres } from "./helpers/pglite-test-db.mjs";
import { failureReason, handleProductionRequest, productionBlock, STALE_CLAIM_MINUTES } from "../scripts/editorial/vera-production-backend.mjs";
import { inPilotWindow, planSlot, PILOT_WORKSPACES } from "../scripts/editorial/vera-production.mjs";

/**
 * CONSUMIDOR DA FILA DA VERA (12/12/2026) — testes estruturais: horário reservado, janelas do piloto, motivos legíveis e o
 * ciclo no banco real (PGlite + migrations): pega um pedido por vez, recusa o que não pode produzir (sem aprovação ligada,
 * vídeo pausado, ideia indisponível), liga a peça criada pelo motor ao pedido e encerra produção interrompida. O motor em
 * si NÃO roda aqui (nenhuma peça paga): o elo com ele é só a publicação que ele cria para a ideia.
 */

let db;
let seq = 0;
const query = (sql, params) => db.pool.query(sql, params);

before(async () => {
  db = await startTestPostgres();
  await applyMigrations(db.pool, join(process.cwd(), "db", "migrations"));
});
after(async () => { await db?.stop(); });

async function setup({ rule = true, format = "single_image", ideaStatus = "available" } = {}) {
  const prefix = `cons-${++seq}`;
  const tenantId = `${prefix}-tenant`;
  const workspaces = new PostgresWorkspaceRepository(db.pool, { idGenerator: () => `${prefix}-ws` });
  const ws = await workspaces.create({ tenantId, name: `Marca ${prefix}` });
  const ideas = new PostgresEditorialIdeaRepository(db.pool);
  await ideas.importMany({ tenantId, workspaceId: ws.id, ideas: [parseManualEditorialIdea({ title: "Pauta sob demanda", approach: "Teste", priority: "normal", format }, `${prefix}-IDEIA`)] });
  const idea = (await ideas.listByWorkspace(ws.id))[0];
  if (ideaStatus !== "available") await query("update editorial_ideas set status=$2 where id=$1", [idea.id, ideaStatus]);
  if (rule) {
    await query(`insert into whatsapp_approval_rules (tenant_id, workspace_id, enabled, approver_user_id, approver_phone, on_timeout, updated_by)
      values ($1,$2,true,'user-dono','5546991081743','skip','user-dono')`, [tenantId, ws.id]);
  }
  const request = async (fields = {}) => {
    const id = `${prefix}-req-${Math.random().toString(36).slice(2, 8)}`;
    await query(`insert into production_requests (id, tenant_id, workspace_id, idea_id, format, requested_by, created_at, target_local)
      values ($1,$2,$3,$4,$5,'user-dono',$6,$7)`, [id, tenantId, ws.id, idea.id, fields.format ?? format, fields.createdAt ?? new Date().toISOString(), fields.target ?? null]);
    return id;
  };
  const row = async (id) => (await query("select * from production_requests where id=$1", [id])).rows[0];
  return { tenantId, ws, idea, request, row };
}

describe("consumidor da fila de produção da Vera — regras puras", () => {
  test("horário reservado: primeiro 12h/19h com folga; a partir do horário pedido; respeita a data da ideia e 7 dias", () => {
    assert.equal(planSlot({ now: "2026-12-12T09:00" }), "2026-12-12T12:00");
    assert.equal(planSlot({ now: "2026-12-12T11:00" }), "2026-12-12T19:00", "12h sem 1h30 de folga");
    assert.equal(planSlot({ now: "2026-12-12T18:00" }), "2026-12-13T12:00");
    assert.equal(planSlot({ now: "2026-12-12T09:00", target: "2026-12-13T18:00" }), "2026-12-13T19:00", "mais tempo para aprovar; a Vera agenda às 18h depois");
    assert.equal(planSlot({ now: "2026-12-12T09:00", target: "2026-12-13T12:00" }), "2026-12-13T12:00");
    assert.equal(planSlot({ now: "2026-12-12T09:00", ideaDate: "2026-12-15" }), "2026-12-15T12:00");
    assert.equal(planSlot({ now: "2026-12-12T09:00", target: "2026-12-30T12:00" }), undefined, "além de 7 dias não cabe");
    assert.equal(planSlot({ now: "2026-12-31T20:00" }), "2027-01-01T12:00", "virada de ano");
  });

  test("janelas do piloto diário: nenhuma produção começa perto das 11:15 e 18:15", () => {
    assert.equal(inPilotWindow("2026-12-12T09:00"), false);
    assert.equal(inPilotWindow("2026-12-12T10:30"), true);
    assert.equal(inPilotWindow("2026-12-12T17:19"), false);
    assert.equal(inPilotWindow("2026-12-12T17:20"), true);
    assert.equal(inPilotWindow("2026-12-12T19:29"), true);
    assert.equal(inPilotWindow("2026-12-12T19:30"), false);
    assert.equal(PILOT_WORKSPACES.length, 4);
  });

  test("bloqueios antes do motor e motivo legível da falha", () => {
    const idea = { status: "available", format: "single_image" };
    assert.deepEqual(productionBlock({ request: { format: "single_image" }, idea, rule: { enabled: true } }), {});
    assert.match(productionBlock({ request: { format: "single_image" }, idea, rule: { enabled: false } }).fail, /aprovação pelo WhatsApp não está ligada/);
    assert.match(productionBlock({ request: { format: "video" }, idea: { ...idea, format: "video" }, rule: { enabled: true } }).fail, /vídeo sob demanda pausado/);
    assert.deepEqual(productionBlock({ request: { format: "video" }, idea: { ...idea, format: "video" }, rule: { enabled: true }, allowVideo: true }), {});
    assert.match(productionBlock({ request: { format: "single_image" }, idea: { ...idea, status: "produced" }, rule: { enabled: true } }).fail, /não está mais disponível/);
    assert.match(productionBlock({ request: { format: "carousel" }, idea, rule: { enabled: true } }).fail, /mudou de formato/);
    assert.equal(failureReason('{"time":"x"}\n{"workspace":"w","error":"PAUTA_VENCIDA: IDEIA-1 passou da validade"}\n', 1), "PAUTA_VENCIDA: IDEIA-1 passou da validade");
    assert.equal(failureReason("linha\nError: Conta social da marca indisponível\n", 1), "Conta social da marca indisponível");
    assert.match(failureReason("", 0), /terminou sem criar a peça \(código 0\)/);
  });
});

describe("consumidor da fila de produção da Vera — ciclo no banco", () => {
  test("pega um pedido por vez (o mais antigo), reserva o horário e liga a peça criada pelo motor ao pedido", async () => {
    const env = await setup();
    const first = await env.request({ createdAt: "2026-12-12T10:00:00Z", target: "2026-12-13T18:00" });
    const claim = await handleProductionRequest({ action: "claim", workspaces: [env.ws.id] }, query, "2026-12-12T10:05:00Z");
    assert.equal(claim.request.id, first);
    assert.equal(claim.request.targetLocal, "2026-12-13T18:00");
    assert.equal(claim.request.ideaId, env.idea.id);
    assert.equal((await env.row(first)).status, "claimed");
    assert.equal((await handleProductionRequest({ action: "claim", workspaces: [env.ws.id] }, query, "2026-12-12T10:06:00Z")).request, null, "nada mais na fila");
    await handleProductionRequest({ action: "planned", id: first, slot: "2026-12-13T19:00" }, query);
    assert.equal((await env.row(first)).planned_slot, "2026-12-13T19:00");
    // O motor criou a peça para a ideia (aguardando aprovação).
    await query(`insert into publication_plans (id, tenant_id, workspace_id, state, mode, idempotency_key, source_artifacts, policy, correlation_id, trace_id, created_at)
      values ('plan-sob-demanda',$1,$2,'waiting_for_approval','real','social:x:refeita',$3::jsonb,'{}'::jsonb,'c','t','2026-12-12T10:30:00Z')`,
    [env.tenantId, env.ws.id, JSON.stringify([{ kind: "x", payload: { editorialIdeaId: env.idea.id } }])]);
    const done = await handleProductionRequest({ action: "finish", id: first, exitCode: 0, output: "" }, query, "2026-12-12T10:40:00Z");
    assert.deepEqual(done.publications, ["plan-sob-demanda"]);
    const row = await env.row(first);
    assert.equal(row.status, "done");
    assert.deepEqual(row.publication_ids, ["plan-sob-demanda"]);
    assert.match(row.detail, /enviada para aprovação/);
  });

  test("motor terminou sem peça: falha com o motivo; marca sem aprovação ligada e vídeo são recusados sem chamar o motor", async () => {
    const env = await setup();
    const id = await env.request();
    await handleProductionRequest({ action: "claim", workspaces: [env.ws.id] }, query);
    const failed = await handleProductionRequest({ action: "finish", id, exitCode: 1, output: '{"error":"Conta social da marca indisponível"}' }, query);
    assert.equal(failed.status, "failed");
    assert.equal((await env.row(id)).error, "Conta social da marca indisponível");

    const noRule = await setup({ rule: false });
    const blocked = await noRule.request();
    const refused = await handleProductionRequest({ action: "claim", workspaces: [noRule.ws.id] }, query);
    assert.equal(refused.request, null);
    assert.match(refused.refused.reason, /aprovação pelo WhatsApp não está ligada/);
    assert.equal((await noRule.row(blocked)).status, "failed");

    const video = await setup({ format: "video" });
    const clip = await video.request();
    assert.match((await handleProductionRequest({ action: "claim", workspaces: [video.ws.id] }, query)).refused.reason, /vídeo sob demanda pausado/);
    assert.equal((await video.row(clip)).status, "failed");
  });

  test("só as marcas do piloto; produção interrompida é encerrada para a Vera avisar", async () => {
    const env = await setup();
    const id = await env.request();
    assert.equal((await handleProductionRequest({ action: "claim", workspaces: ["outra-marca"] }, query)).request, null);
    assert.equal((await env.row(id)).status, "pending");
    await handleProductionRequest({ action: "claim", workspaces: [env.ws.id] }, query, "2026-12-12T10:00:00Z");
    const later = new Date(Date.parse("2026-12-12T10:00:00Z") + (STALE_CLAIM_MINUTES + 1) * 60_000).toISOString();
    const next = await handleProductionRequest({ action: "claim", workspaces: [env.ws.id] }, query, later);
    assert.ok(next.stale.includes(id));
    const row = await env.row(id);
    assert.equal(row.status, "failed");
    assert.match(row.error, /interrompida/);
  });
});
