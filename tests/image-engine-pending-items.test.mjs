// PENDÊNCIAS DA CONSOLIDAÇÃO DO MOTOR DE IMAGENS (10/12/2026): validade de pauta promocional, separação dos tipos de falha,
// saída da fila de revisão, comercial × conceito, parágrafos da legenda, conferência da tela desenhada e conta social parada
// só por limite de chamadas. Tudo determinístico — sem IA e sem gasto.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { briefExpired, isCalendarDate, parseIdeaBrief } from "../dist/domain/editorial/idea-brief.js";
import { rankIdeasForSlot } from "../dist/application/creative-engine/editorial-calendar.js";
import { cleanParagraphs } from "../dist/application/creative-engine/advertising-copy.js";
import { isRateLimitedReauth, RATE_LIMIT_REAUTH_CODES } from "../dist/domain/social/social-publishing.model.js";
import { InMemorySocialRepository } from "../dist/infrastructure/storage/in-memory-social-repository.js";
import { failureKindOf, reviewHoldKind, reviewRelease, splitReviewQueue, RELEASE_HOURS } from "../scripts/editorial/failure-kind.mjs";
import { commercialProblems, conceptProblems } from "../scripts/editorial/creative-strategies.mjs";
import { drawnScreenProblems } from "../scripts/editorial/design-studio.mjs";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

test("validade da pauta: data de calendário real, vence só depois do último dia", () => {
  assert.equal(isCalendarDate("2026-12-31"), true);
  assert.equal(isCalendarDate("2026-02-30"), false);
  assert.equal(isCalendarDate("31/12/2026"), false);
  assert.equal(briefExpired({ validUntil: "2026-12-12" }, "2026-12-12"), false, "no último dia ainda vale");
  assert.equal(briefExpired({ validUntil: "2026-12-12" }, "2026-12-13"), true);
  assert.equal(briefExpired({}, "2030-01-01"), false, "sem validade nunca vence");
  assert.equal(briefExpired(undefined, "2030-01-01"), false);
});

test("validade inválida na pauta em camadas é recusada com a mensagem do formato", () => {
  const base = { version: 1, objective: "vender", audience: "público", message: "mensagem" };
  const ok = (() => { try { return parseIdeaBrief({ ...base, validUntil: "2026-12-20" }); } catch (error) { return error; } })();
  if (ok && !(ok instanceof Error)) assert.equal(ok.validUntil, "2026-12-20");
  assert.throws(() => parseIdeaBrief({ ...base, validUntil: "20/12/2026" }), /AAAA-MM-DD/);
});

test("calendário: pauta perto de vencer ganha a vez, sem passar à frente das regras de repetição", () => {
  const ideas = [
    { id: "a", title: "Lançamento da coleção", prompt: "coleção nova de inverno", format: "single_image", createdAt: "2026-12-01T10:00:00Z" },
    { id: "b", title: "Promoção de fim de ano", prompt: "desconto de natal na loja", format: "single_image", createdAt: "2026-12-05T10:00:00Z", validUntil: "2026-12-12" },
  ];
  const ranked = rankIdeasForSlot(ideas, { slot: "2026-12-10T22:00:00.000Z", recent: [] });
  assert.equal(ranked[0].idea?.id ?? ranked[0].id, "b");
  const reasons = JSON.stringify(ranked[0]);
  assert.match(reasons, /Válida até/);
});

test("legenda: parágrafos preservados, espaços colapsados, no máximo uma linha em branco", () => {
  const text = "Primeira linha   com  espaços\r\n\r\n\r\n\r\nSegundo parágrafo.\nTerceira linha\t\tfinal  ";
  assert.equal(cleanParagraphs(text, 500), "Primeira linha com espaços\n\nSegundo parágrafo.\nTerceira linha final");
  assert.equal(cleanParagraphs("abc\n\ndef", 4), "abc");
});

test("tipos de falha: técnica, material, artística, criativa e comercial separados", () => {
  assert.equal(failureKindOf("COTA_CLAUDE: limite semanal atingido"), "tecnica");
  assert.equal(failureKindOf("ETIMEDOUT na chamada do provedor"), "tecnica");
  assert.equal(failureKindOf("Conta social da marca indisponível no momento"), "tecnica");
  assert.equal(failureKindOf("MATERIAL_PENDENTE: falta a captura da lista de gravações"), "material");
  assert.equal(failureKindOf("PREFLIGHT: tela real lista: texto da tela com 8 px (mínimo 12) (nada foi gasto)"), "material");
  assert.equal(failureKindOf("PREFLIGHT: ferramenta essencial indisponível"), "tecnica");
  assert.equal(failureKindOf("QUALITY_GATE: BRAND_PALETTE_MISMATCH paleta fora da marca"), "artistica");
  assert.equal(failureKindOf("QUALITY_GATE: QUALIDADE_MINIMA: artística 6,4 abaixo do piso 7,0 — arte"), "artistica");
  assert.equal(failureKindOf("QUALITY_GATE: QUALIDADE_MINIMA: criativa — conceito fraco"), "criativa");
  assert.equal(failureKindOf("QUALITY_GATE: TEXT_MISMATCH o texto da arte difere do aprovado"), "comercial");
  assert.equal(failureKindOf("PAUTA_VENCIDA: a validade terminou em 2026-12-08"), "comercial");
  assert.equal(failureKindOf("erro desconhecido"), "tecnica");
});

test("fila de revisão: decisão do usuário e vídeo nunca saem sozinhos; o resto sai pela condição ou pelo prazo", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  const hoursAgo = (h) => new Date(now - h * 3_600_000).toISOString();
  assert.equal(reviewHoldKind({ reason: "vídeo: aguardando trilha" }), "video");
  assert.equal(reviewHoldKind({ reason: "RESERVADA pelo usuário" }), "decisao");
  assert.equal(reviewRelease({ reason: "RESERVADA", at: hoursAgo(9999) }, {}, now).release, false);
  assert.equal(reviewRelease({ reason: "vídeo: x", at: hoursAgo(9999) }, {}, now).release, false);
  // técnica: 24 h
  assert.equal(reviewRelease({ reason: "ETIMEDOUT", at: hoursAgo(23) }, {}, now).release, false);
  assert.equal(reviewRelease({ reason: "ETIMEDOUT", at: hoursAgo(RELEASE_HOURS.tecnica) }, {}, now).release, true);
  // material: volta quando a Biblioteca muda (antes do prazo)
  const material = { reason: "MATERIAL_PENDENTE: falta a captura", at: hoursAgo(5) };
  assert.equal(reviewRelease(material, {}, now).release, false);
  assert.equal(reviewRelease(material, { libraryChangedAt: hoursAgo(1) }, now).release, true);
  assert.equal(reviewRelease(material, { libraryChangedAt: hoursAgo(10) }, now).release, false, "mudança anterior à retenção não conta");
  // comercial: pauta editada no Bolsão libera; a Biblioteca não
  const commercial = { reason: "TEXT_MISMATCH", at: hoursAgo(5) };
  assert.equal(reviewRelease(commercial, { libraryChangedAt: hoursAgo(1) }, now).release, false);
  assert.equal(reviewRelease(commercial, { ideaUpdatedAt: hoursAgo(1) }, now).release, true);
  // campo gravado vence a leitura do motivo
  assert.equal(reviewHoldKind({ reason: "qualquer", failureKind: "artistica" }), "artistica");
  assert.equal(reviewRelease({ reason: "sem data" }, {}, now).release, false);
  const { keep, released } = splitReviewQueue([
    { ideaId: "i1", reason: "ETIMEDOUT", at: hoursAgo(30) },
    { ideaId: "i2", reason: "RESERVADA", at: hoursAgo(300) },
    { ideaId: "i3", reason: "TEXT_MISMATCH", at: hoursAgo(2) },
  ], { i3: { ideaUpdatedAt: hoursAgo(1) } }, now);
  assert.deepEqual(keep.map((item) => item.ideaId), ["i2"]);
  assert.deepEqual(released.map((item) => [item.ideaId, item.releaseKind]), [["i1", "tecnica"], ["i3", "comercial"]]);
  assert.ok(released.every((item) => item.releasedAt && item.releaseWhy));
});

test("comercial × conceito: conceito fraco não vira defeito comercial; só conceito GRAVE pesa", () => {
  const review = { diagnosis: [
    { cause: "conceito", severity: "grave", issue: "a ideia não se sustenta" },
    { cause: "conceito", severity: "media", issue: "poderia ser mais ousada" },
    { cause: "ativo", severity: "media", issue: "a tela mostrada não é a da função" },
    { cause: "ativo", severity: "leve", issue: "detalhe" },
  ] };
  const commercial = commercialProblems(review);
  assert.ok(commercial.every((item) => item.cause !== "conceito"));
  assert.equal(commercial.length, 1);
  assert.deepEqual(conceptProblems(review).map((item) => item.issue), ["a ideia não se sustenta"]);
  assert.deepEqual(conceptProblems({ diagnosis: [{ cause: "conceito", severity: "media" }] }), []);
});

test("tela desenhada: tela preta vazia fora do planejado vira problema; sem tela desenhada não é defeito aqui", () => {
  assert.deepEqual(drawnScreenProblems(undefined), []);
  assert.deepEqual(drawnScreenProblems({ snap: { found: true, rect: { x: 100, y: 100, w: 600, h: 400 } }, plan: { ok: true } }), []);
  assert.match(drawnScreenProblems({ snap: { found: true, rect: { x: 1, y: 1, w: 200, h: 120 } }, plan: { ok: false, reason: "texto da tela com 7 px (mínimo 12)" } })[0], /não comporta a captura legível — texto da tela com 7 px/);
  const flatWrong = { snap: { found: false, reason: "área escura mais próxima rejeitada: orientação retrato (planejada paisagem)", nearest: { rect: { x: 300, y: 200, w: 320, h: 560 }, fill: 0.97, orientation: "retrato" } } };
  assert.match(drawnScreenProblems(flatWrong)[0], /tela preta vazia/);
  assert.deepEqual(drawnScreenProblems({ snap: { found: false, reason: "nenhuma área escura lisa com forma de tela na imagem gerada" } }), [], "sem tela desenhada: a obrigatoriedade é do Gate");
  assert.deepEqual(drawnScreenProblems({ snap: { found: false, reason: "x", nearest: { rect: { x: 0, y: 900, w: 1080, h: 450 }, fill: 0.99 } } }), [], "fundo escuro encostado na borda não é tela");
  assert.deepEqual(drawnScreenProblems({ snap: { found: false, reason: "x", nearest: { rect: { x: 300, y: 300, w: 300, h: 300 }, fill: 0.7 } } }), [], "forma irregular (cabelo, sombra) não é tela");
});

test("conta social parada só por limite de chamadas volta a ser testada pela verificação de saúde", async () => {
  assert.deepEqual([...RATE_LIMIT_REAUTH_CODES], ["META_4", "META_17", "META_32", "META_613"]);
  assert.equal(isRateLimitedReauth("REAUTH_REQUIRED", "META_4"), true);
  assert.equal(isRateLimitedReauth("REAUTH_REQUIRED", "META_190"), false, "token inválido continua pedindo reconexão");
  assert.equal(isRateLimitedReauth("HEALTHY", "META_4"), false);
  const repo = new InMemorySocialRepository();
  const old = "2026-12-01T00:00:00.000Z";
  const make = (id, status, lastErrorCode) => ({ id, tenantId: "t", workspaceId: "w", network: "instagram", status, lastErrorCode, lastHealthCheckAt: old, consecutiveFailures: 0, createdAt: old, updatedAt: old, metadata: {} });
  const accounts = [make("rate", "REAUTH_REQUIRED", "META_4"), make("token", "REAUTH_REQUIRED", "META_190"), make("ok", "HEALTHY")];
  for (const account of accounts) repo.accounts.set(account.id, account);
  const due = await repo.listAccountsDueForHealthCheck({ olderThan: "2026-12-10T00:00:00.000Z", limit: 10 });
  assert.deepEqual(due.map((item) => item.id).sort(), ["ok", "rate"]);
  const pg = await read("src/infrastructure/storage/postgres/postgres-social-repository.ts");
  assert.match(pg, /status = 'REAUTH_REQUIRED' and last_error_code = any\(\$3::text\[\]\)/);
});

test("informações obrigatórias da pauta em camadas entram na fonte da legenda (sem falso positivo)", async () => {
  const schedule = await read("scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /INFORMAÇÕES OBRIGATÓRIAS DA PAUTA EM CAMADAS/);
  assert.match(schedule, /mandatoryInfo/);
  const backend = await read("scripts/editorial/codex-social-backend.mjs");
  assert.match(backend, /briefExpired\(/);
  assert.match(backend, /PAUTA_VENCIDA/);
  // A regressão não depende do estado do dia da conta social (só na seleção; publicar continua exigindo conta disponível).
  assert.match(backend, /const regressionSelect = mode === "select" && request\.regression === true;\s+requireCondition\(regressionSelect \|\| selected\.every\(account => account\?\.publishable\), "Conta social da marca indisponível"\);/);
  assert.match(backend, /requireCondition\(selected\.every\(\(account\) => account\?\.publishable\), "Conta social da marca indisponível"\);/, "vídeo continua exigindo conta disponível");
});
