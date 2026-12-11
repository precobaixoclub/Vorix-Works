import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRelay, createServerClaude, pendingRequests, relayBudget, relayModelFor, relayUsageRow } from "../scripts/editorial/ai-relay.mjs";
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
  assert.deepEqual(relayUsageRow({ totalTokens: 500, toolUses: 3, agentMs: 9000 }), { inputTokens: null, cachedInputTokens: null, outputTokens: null, totalTokens: 500, toolUses: 3, agentMs: 9000, measured: "total do agente (entrada, cache e saída indisponíveis)", newInputTokens: null, cacheWriteTokens: null, thinkingTokens: null, turns: null, auxiliary: null, costUSD: null });
  assert.equal(relayUsageRow({ inputTokens: 10, outputTokens: 5 }).measured, "por tipo");
  assert.equal(relayUsageRow({ inputTokens: 10, outputTokens: 5 }).totalTokens, 15);
  assert.deepEqual(relayUsageRow({}), { inputTokens: null, cachedInputTokens: null, outputTokens: null, totalTokens: null, toolUses: null, agentMs: null, measured: "indisponível", newInputTokens: null, cacheWriteTokens: null, thinkingTokens: null, turns: null, auxiliary: null, costUSD: null });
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
  assert.match(schedule, /const relay = resumeRun \? recordedProvider\(resumeRun[^\n]*\n(?:    [^\n]*\n)?  : process\.env\.VORIX_AI_PROVIDER === "relay" \? createRelay\(/);
  assert.match(schedule, /: process\.env\.VORIX_AI_PROVIDER === "claude" \? createServerClaude\(\{ scope: \(\) => usageStore\.getStore\(\)\?\.workspaceId, spend: \(\) => spendBook\(\), events: \(event\) => recordAuthEvent\(event\) \}\) : undefined;/);
  assert.match(schedule, /if \(codexQuota\) return undefined;\n  if \(relay\) \{/);
  assert.match(schedule, /if \(relay\) throw new Error\("GERACAO_INDISPONIVEL:/);
  // Cota do Codex não vale para o relay e o relay nunca grava o estado da cota do Codex.
  assert.match(schedule, /if \(storedQuota && !relay\) \{ codexQuota = storedQuota;/);
  assert.match(schedule, /if \(codexQuota && !storedQuota && !probeImage && !relay && !API_MODE\) \{/);
  // Registro da prova em pasta própria; envio só para aprovação apenas em validate + homologação.
  assert.match(schedule, /const LEDGER_DIR = process\.env\.VORIX_LEDGER_DIR \|\| join\(agentHome, "run-ledger"\);/);
  assert.match(schedule, /if \(\["1", "hold"\]\.includes\(process\.env\.VORIX_APPROVAL_ONLY\) && mode === "validate"\) \{/);
  // "hold": o pedido exato ao backend fica guardado até a proteção da memória ser autorizada.
  assert.match(schedule, /writeFile\(join\(dir, "envio-pendente\.json"\), JSON\.stringify\(request\)\)/);
  // O Diretor recebe o limite técnico (sem foto gerada) só no relay.
  assert.match(schedule, /if \(!providerCaps\.imageGeneration\) \{\n\s+directionPrompt = `\$\{directionPrompt\}\\n\$\{NO_PHOTO_LINE\}`;/);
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

test("Claude do servidor: mesmo contrato do relay, sem operador, modelo por papel, consumo medido e orçamento comum ao designer", async () => {
  const calls = [];
  const ask = async (args) => { calls.push(args); return { output: { ok: true }, ms: 1200, usage: { model: "claude-opus-5-5", inputTokens: 1000, cachedInputTokens: 400, outputTokens: 50 },
    detail: { model: "claude-opus-5-5", newInputTokens: 600, cacheWriteTokens: 0, thinkingTokens: 10, turns: 2, auxiliary: [] } }; };
  const claude = createServerClaude({ budget: { maxCalls: 3 }, ask, env: {} });
  assert.equal(claude.server, true);
  const { output, meta } = await claude.ask({ step: "direção criativa", role: "creative", prompt: "p", schema: { type: "object" }, images: ["/x/a.jpg"] });
  assert.deepEqual(output, { ok: true });
  assert.equal(calls[0].model, "opus");
  assert.deepEqual(calls[0].images, ["/x/a.jpg"]);
  const row = relayUsageRow(meta);
  assert.equal(row.inputTokens, 1000);
  assert.equal(row.outputTokens, 50);
  assert.equal(row.totalTokens, 1050);
  assert.equal(row.toolUses, 1);
  assert.equal(row.measured, "por tipo");
  await claude.ask({ step: "revisão", prompt: "p", schema: { type: "object" } });
  assert.equal(calls[1].model, "sonnet");
  // O designer roda no contêiner e só desconta o orçamento; além do limite, a etapa falha antes de chamar.
  claude.spend("designer-r1");
  assert.equal(claude.remaining, 0);
  await assert.rejects(claude.ask({ step: "revisão final", prompt: "p", schema: {} }), /ORCAMENTO_IA/);
  assert.equal(calls.length, 2);
  await assert.rejects(createServerClaude({ ask }).ask({ step: "designer", kind: "design", prompt: "p", schema: {} }), /contêiner/);
});

test("provedor claude: só com a chave; mesmas capacidades do relay (sem foto gerada) e automático; padrão segue Codex", async () => {
  const { describeProvider } = await import("../scripts/editorial/ai-providers.mjs");
  assert.equal(describeProvider({}).id, "codex");
  const claude = describeProvider({ VORIX_AI_PROVIDER: "claude" });
  assert.equal(claude.id, "claude");
  assert.equal(claude.automated, true);
  assert.equal(claude.capabilities.imageGeneration, false);
  assert.equal(claude.capabilities.programmaticDesign, true);
  assert.equal(describeProvider({ VORIX_AI_PROVIDER: "relay" }).automated, false);
  const schedule = readFileSync("scripts/editorial/codex-social-schedule.mjs", "utf8").replace(/\r\n/g, "\n");
  // Designer: com o Claude do servidor vai ao contêiner isolado com o agente Claude e conta no orçamento da execução.
  assert.match(schedule, /if \(relay && !relay\.server\) \{\n\s+const prompt = designerPrompt/);
  assert.match(schedule, /const agentName = relay\?\.server \|\| process\.env\.VORIX_DESIGNER_AGENT === "claude" \? "claude" : "gpt";\n\s+if \(relay\?\.server\) relay\.spend\(/);
  assert.match(schedule, /const renderCacheDir = relay && !relay\.server \? join\(process\.env\.VORIX_RELAY_DIR/);
  const ask = readFileSync("scripts/editorial/claude-ask.mjs", "utf8");
  assert.match(ask, /return \{ output, ms, usage: claudeUsage\(res, ms\), detail: claudeUsageDetail\(res\),/);
});

test("executor de refação: horário 12h/19h de outro dia agenda com VORIX_SLOT_DATE; cota do Codex não vale para o Claude do servidor", () => {
  const source = readFileSync("scripts/editorial/codex-social-redo.mjs", "utf8").replace(/\r\n/g, "\n");
  const body = source.match(/function plan\(job, today = [^\n]+\n([\s\S]*?)\n\}/);
  assert.ok(body, "plan() encontrado");
  const plan = new Function("job", "today", "minutes", body[1]);
  const at = (now) => (slot) => (Date.parse(`${slot}:00-03:00`) - now) / 60000;
  const evening = Date.parse("2026-12-07T19:30:00-03:00");
  // Amanhã 12h (refação da RA-NOVA-2026-049): agenda para o horário dela, não publica na aprovação.
  assert.deepEqual(plan({ slot: "2026-12-08T12:00" }, "2026-12-07", at(evening)), { hour: "12", mode: "schedule", slotDate: "2026-12-08" });
  // Hoje com folga: igual a antes (sem data).
  assert.deepEqual(plan({ slot: "2026-12-07T19:00" }, "2026-12-07", at(Date.parse("2026-12-07T12:00:00-03:00"))), { hour: "19", mode: "schedule" });
  // Horário passado, fora de 12h/19h ou além de 7 dias: publica quando aprovada (como antes).
  assert.deepEqual(plan({ slot: "2026-12-07T12:00" }, "2026-12-07", at(evening)), { hour: "12", mode: "publish" });
  assert.equal(plan({ slot: "2026-12-08T15:00" }, "2026-12-07", at(evening)).mode, "publish");
  assert.equal(plan({ slot: "2026-12-20T12:00" }, "2026-12-07", at(evening)).mode, "publish");
  assert.match(source, /const codexBlocked = job\.video \|\| serverClaude \? undefined : quotaBlocked\(/);
  assert.match(source, /const serverClaude = process\.env\.VORIX_AI_PROVIDER === "claude";/);
  assert.match(source, /VORIX_REDO_JOB: file, \.\.\.\(slotDate \? \{ VORIX_SLOT_DATE: slotDate \} : \{\}\)/);
  assert.match(source, /for \(const workspaceId of onlyWorkspace \? workspaces\.filter\(\(item\) => item === onlyWorkspace\) : workspaces\) \{/);
});

test("reserva automática: Codex sem cota → Claude do servidor com o perfil das produções reais; cota de volta, escolha explícita ou desligada → nada muda", async () => {
  const { claudeFallbackEnv } = await import("../scripts/editorial/ai-providers.mjs");
  const quota = "Cota semanal do Codex (GPT) em 100% — bloqueada até 2026-12-10T14:16:15.000Z";
  const env = claudeFallbackEnv({}, quota);
  assert.equal(env.VORIX_AI_PROVIDER, "claude");
  assert.equal(env.VORIX_STRATEGY_DESIGNER, "on");
  assert.equal(env.VORIX_STRATEGY_ROUNDS, "2");
  assert.equal(env.VORIX_CLAUDE_LEAN, "on");
  assert.equal(env.VORIX_EDITORIAL_FORMAT, "single_image");
  assert.match(env.VORIX_AI_FALLBACK_REASON, /Cota semanal/);
  // Refação: refaz a pauta reprovada no formato dela (sem filtro de formato); chave já definida não é trocada.
  const redo = claudeFallbackEnv({ VORIX_REDO_JOB: "/x.json", VORIX_STRATEGY_ROUNDS: "3" }, quota);
  assert.equal(redo.VORIX_EDITORIAL_FORMAT, undefined);
  assert.equal(redo.VORIX_STRATEGY_ROUNDS, undefined);
  assert.equal(claudeFallbackEnv({}, undefined), undefined);
  assert.equal(claudeFallbackEnv({ VORIX_AI_PROVIDER: "claude" }, quota), undefined);
  assert.equal(claudeFallbackEnv({ VORIX_AI_PROVIDER: "relay" }, quota), undefined);
  assert.equal(claudeFallbackEnv({ VORIX_CLAUDE_FALLBACK: "off" }, quota), undefined);
  assert.equal(claudeFallbackEnv({}, quota, { claudeReady: false }), undefined);
  // O piloto troca ANTES de qualquer trabalho (reexecuta com o ambiente somado); o executor de refação não devolve à fila.
  const schedule = readFileSync("scripts/editorial/codex-social-schedule.mjs", "utf8").replace(/\r\n/g, "\n");
  const head = schedule.slice(0, schedule.indexOf("const basedir = "));
  assert.match(head, /const codexBlocked = quotaBlocked\(await readQuotaState\("\/var\/lib\/vorix-codex\/codex-quota\.json"\)/);
  assert.match(head, /let fallback = process\.env\.VORIX_CODEX_AUTH \? undefined : claudeFallbackEnv\(process\.env, codexBlocked, \{ claudeReady \}\);/);
  assert.match(head, /spawn\(process\.execPath, process\.argv\.slice\(1\), \{ stdio: "inherit", env: \{ \.\.\.process\.env, \.\.\.fallback \} \}\)/);
  const runner = readFileSync("scripts/editorial/codex-social-redo.mjs", "utf8").replace(/\r\n/g, "\n");
  assert.match(runner, /: codexBlocked && !apiReady && !claudeFallbackEnv\(process\.env, codexBlocked, \{ claudeReady \}\) \? `COTA_CODEX: \$\{codexBlocked\}/);
});
