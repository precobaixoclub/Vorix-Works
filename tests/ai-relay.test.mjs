import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRelay, pendingRequests, relayBudget, relayModelFor, relayUsageRow } from "../scripts/editorial/ai-relay.mjs";
import { tokenBreakdown } from "../scripts/editorial/run-ledger.mjs";

test("relay: grava o pedido (instrução, schema, imagens), espera a resposta e devolve o objeto com o consumo", async () => {
  const dir = await mkdtemp(join(tmpdir(), "relay-"));
  const image = join(dir, "arte.jpg");
  await writeFile(image, "x");
  let answered = false;
  const relay = createRelay({ dir, pollMs: 1, wait: async () => {
    if (answered) return;
    const [folder] = await pendingRequests(dir);
    const request = JSON.parse(await readFile(join(dir, folder, "pedido.json"), "utf8"));
    assert.equal(request.model, "opus");
    assert.deepEqual(request.images, ["imagem-01-arte.jpg"]);
    assert.equal(request.schema.required[0], "ok");
    await writeFile(join(dir, folder, "resposta.json"), JSON.stringify({ output: { ok: true }, meta: { totalTokens: 1234, agentMs: 5000 } }));
    answered = true;
  } });
  const { output, meta } = await relay.ask({ step: "diretor", role: "creative", prompt: "p", schema: { required: ["ok"] }, images: [image] });
  assert.deepEqual(output, { ok: true });
  assert.equal(meta.id, "01-diretor");
  assert.equal(meta.totalTokens, 1234);
  assert.deepEqual(await pendingRequests(dir), []);
  assert.equal(relay.calls, 1);
});

test("relay: orçamento de chamadas — além do limite a etapa falha ANTES de gravar o pedido", async () => {
  const dir = await mkdtemp(join(tmpdir(), "relay-"));
  const relay = createRelay({ dir, budget: { maxCalls: 1 }, pollMs: 1, wait: async () => {
    const [folder] = await pendingRequests(dir);
    if (folder) await writeFile(join(dir, folder, "resposta.json"), JSON.stringify({ output: { a: 1 } }));
  } });
  await relay.ask({ step: "revisao", prompt: "p", schema: {} });
  await assert.rejects(relay.ask({ step: "revisao", prompt: "p", schema: {} }), /ORCAMENTO_IA/);
  assert.equal((await readdir(dir)).length, 1);
  assert.equal(relayBudget({ VORIX_AI_MAX_CALLS: "9" }).maxCalls, 9);
  assert.equal(relayBudget({}).maxCalls, 12);
});

test("relay: tempo limite e resposta de erro viram falha da etapa (o motor trata como indisponível)", async () => {
  const dir = await mkdtemp(join(tmpdir(), "relay-"));
  let clock = 0;
  const slow = createRelay({ dir, timeoutMs: 10, pollMs: 1, now: () => clock, wait: async () => { clock += 20; } });
  await assert.rejects(slow.ask({ step: "x", prompt: "p", schema: {} }), /Tempo limite do relay/);
  const errDir = await mkdtemp(join(tmpdir(), "relay-"));
  const failing = createRelay({ dir: errDir, pollMs: 1, wait: async () => {
    const [folder] = await pendingRequests(errDir);
    if (folder) await writeFile(join(errDir, folder, "resposta.json"), JSON.stringify({ error: "agente sem resposta válida" }));
  } });
  await assert.rejects(failing.ask({ step: "x", prompt: "p", schema: {} }), /Relay: agente sem resposta válida/);
});

test("relay: modelo por papel e consumo no formato do registro", () => {
  assert.equal(relayModelFor("creative", {}), "opus");
  assert.equal(relayModelFor("routine", {}), "sonnet");
  assert.equal(relayModelFor("routine", { VORIX_RELAY_ROUTINE_MODEL: "haiku" }), "haiku");
  // 06/12/2026: o que não foi medido é null ("indisponível"), nunca 0 nem estimado.
  assert.deepEqual(relayUsageRow({ totalTokens: 500, toolUses: 3, agentMs: 9000 }), { inputTokens: null, cachedInputTokens: null, outputTokens: null, totalTokens: 500, toolUses: 3, agentMs: 9000, measured: "total do agente (entrada, cache e saída indisponíveis)", newInputTokens: null, cacheWriteTokens: null, thinkingTokens: null, turns: null, auxiliary: null });
  assert.equal(relayUsageRow({ inputTokens: 10, outputTokens: 5 }).measured, "por tipo");
  assert.equal(relayUsageRow({ inputTokens: 10, outputTokens: 5 }).totalTokens, 15);
  assert.deepEqual(relayUsageRow({}), { inputTokens: null, cachedInputTokens: null, outputTokens: null, totalTokens: null, toolUses: null, agentMs: null, measured: "indisponível", newInputTokens: null, cacheWriteTokens: null, thinkingTokens: null, turns: null, auxiliary: null });
});

test("resumo da execução: chamadas reais do relay com só o total do agente NÃO viram consumo zero", () => {
  const usage = {
    diretor: { calls: 1, inputTokens: null, cachedInputTokens: null, outputTokens: null, totalTokens: 60000 },
    "revisao-cena": { calls: 2, inputTokens: null, cachedInputTokens: null, outputTokens: null, totalTokens: 80000 },
    "editor-layout": { calls: 1, inputTokens: 1200, cachedInputTokens: 800, outputTokens: 300, totalTokens: 1500 },
  };
  const tokens = tokenBreakdown(usage);
  assert.equal(tokens.total.calls, 4);
  assert.equal(tokens.total.agentTokens, 140000);
  assert.equal(tokens.total.unsplitCalls, 3);
  assert.deepEqual([tokens.total.input, tokens.total.cache, tokens.total.output], [400, 800, 300]);
  assert.match(tokens.total.split, /indisponível/);
  assert.equal(tokens.reviews.agentTokens, 80000);
  assert.equal(tokens.directorAndText.agentTokens, 60000);
  // Codex (sempre por tipo): sem total de agente, sem rótulo de indisponível.
  const codex = tokenBreakdown({ diretor: { calls: 1, inputTokens: 1000, cachedInputTokens: 600, outputTokens: 100 } });
  assert.deepEqual(codex.total, { input: 400, cache: 600, output: 100, calls: 1 });
  assert.equal(codex.total.split, undefined);
});

test("piloto: relay só com a chave; produção continua no Codex e sem mudança de comportamento", () => {
  const schedule = readFileSync("scripts/editorial/codex-social-schedule.mjs", "utf8").replace(/\r\n/g, "\n");
  assert.match(schedule, /const relay = process\.env\.VORIX_AI_PROVIDER === "relay" \? createRelay\(/);
  assert.match(schedule, /if \(codexQuota\) return undefined;\n  if \(relay\) \{/);
  assert.match(schedule, /if \(relay\) throw new Error\("GERACAO_INDISPONIVEL:/);
  // Cota do Codex não vale para o relay e o relay nunca grava o estado da cota do Codex.
  assert.match(schedule, /if \(storedQuota && !relay\) \{ codexQuota = storedQuota;/);
  assert.match(schedule, /if \(codexQuota && !storedQuota && !probeImage && !relay\) \{/);
  // Registro da prova em pasta própria; envio só para aprovação apenas em validate + homologação.
  assert.match(schedule, /const LEDGER_DIR = process\.env\.VORIX_LEDGER_DIR \|\| join\(agentHome, "run-ledger"\);/);
  assert.match(schedule, /if \(\["1", "hold"\]\.includes\(process\.env\.VORIX_APPROVAL_ONLY\) && mode === "validate"\) \{/);
  // "hold": o pedido exato ao backend fica guardado até a proteção da memória ser autorizada.
  assert.match(schedule, /writeFile\(join\(dir, "envio-pendente\.json"\), JSON\.stringify\(request\)\)/);
  // O Diretor recebe o limite técnico (sem foto gerada) só no relay.
  assert.match(schedule, /if \(relay\) \{\n\s+directionPrompt = `\$\{directionPrompt\}\\n\$\{NO_PHOTO_LINE\}`;/);
  // Pauta em camadas: inventário verificado com 3+ fatos dispensa a pesquisa.
  assert.match(schedule, /const wantsResearch = Boolean\(selection\.site && !redo && recentFacts\.length < 3 && !knowledgeEnough\);/);
  // …e a chamada da pesquisa continua presa a essa condição (comportamento original preservado).
  assert.match(schedule, /const research = wantsResearch && !researchSkip \? await researchFacts\(/);
  assert.equal((schedule.match(/await researchFacts\(/g) ?? []).length, 1);
  // Registro das tentativas: rótulo (direção de arte, composição, texto) não implica tela de resgate — a prova de 06/12
  // caiu em "reading 'transmitted'" depois da revisão de arte de uma pauta sem resgate.
  assert.match(schedule, /const logAttempts = \(r, tag = "", refs = planned\) => \{/);
  assert.doesNotMatch(schedule, /\(tag \? planned\.rescue : planned\)/);
  assert.match(schedule, /logAttempts\(rescued, " \(resgate conceitual\)", rescue\);/);
});

test("backend: somente aprovação de imagem exige a marcação experimental, a arte aprovada e a regra do WhatsApp; nunca consome a pauta", () => {
  const backend = readFileSync("scripts/editorial/codex-social-backend.mjs", "utf8").replace(/\r\n/g, "\n");
  const block = backend.slice(backend.indexOf('if (mode === "validate" && request.approvalOnly === true) {'), backend.indexOf('if (mode === "validate") return { validated: true'));
  assert.ok(block.length > 200);
  assert.match(block, /requireCondition\(request\.experimental === true/);
  assert.match(block, /verifyApprovedArt\(/);
  assert.match(block, /whatsapp_approval_rules/);
  assert.match(block, /approvalOnly: true, experimental: true/);
  assert.match(block, /post\.state !== "AWAITING_APPROVAL"[\s\S]{0,120}posts\.cancel/);
  assert.doesNotMatch(block, /update editorial_ideas/);
});

test("relay com kit (designer programático): a pasta vai junto do pedido e a resposta devolve a pasta do retorno", async () => {
  const dir = await mkdtemp(join(tmpdir(), "relay-kit-"));
  const kit = join(dir, "origem");
  await (await import("node:fs/promises")).mkdir(join(kit, "src"), { recursive: true });
  await writeFile(join(kit, "src", "texto.json"), "{\"headline\":\"T\"}");
  const relay = createRelay({ dir: join(dir, "relay"), pollMs: 1, wait: async () => {
    const [folder] = await readdir(join(dir, "relay"));
    const request = JSON.parse(await readFile(join(dir, "relay", folder, "pedido.json"), "utf8"));
    assert.equal(request.kind, "design");
    assert.equal(request.kit, "kit");
    assert.equal(request.returnDir, "retorno");
    assert.equal(readFileSync(join(dir, "relay", folder, "kit", "src", "texto.json"), "utf8"), "{\"headline\":\"T\"}");
    await writeFile(join(dir, "relay", folder, "resposta.json"), JSON.stringify({ output: { done: true }, meta: { model: "opus" } }));
  } });
  const answer = await relay.ask({ step: "designer", role: "creative", kind: "design", prompt: "p", schema: {}, attach: kit });
  assert.equal(answer.output.done, true);
  assert.ok(answer.folder.endsWith("01-designer"));
});
