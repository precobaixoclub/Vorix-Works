// INTELIGÊNCIA VISUAL DA BIBLIOTECA, RETOMADA INTELIGENTE, VIABILIDADE NA PRODUÇÃO INICIAL E CONSUMO (08/12/2026).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { commercialFacts, needsProfile, normalizeSemantic, originOf, printDistance, profilePrompt, profileSchema, profileSummary, PROFILE_CHANGE, relevantAssets, technicalFacts } from "../scripts/editorial/asset-profile.mjs";
import { feasibilityLines, gateRequeue, materialDetail, materialGate, parseMaterialDetail, relevanceDecision, relevancePrompt } from "../scripts/editorial/redo-feasibility.mjs";
import { addProviderWait, productionFeasibilityLines, productionImpediment, providerWaitIds, withFeasibility } from "../scripts/editorial/production-feasibility.mjs";
import { auxUsageEntry, interruptionKind, measuredTotals, tokenBreakdown } from "../scripts/editorial/run-ledger.mjs";
import { parseCodexEvents } from "../scripts/editorial/codex-events.mjs";

const src = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

// ---------------------------------------------------------------- perfil visual (determinístico)

test("perfil: só reanalisa material novo, de versão antiga ou com mudança REAL de conteúdo (relógio/contador não conta)", () => {
  const base = "10".repeat(720);
  const clock = `${"10".repeat(700)}${"30".repeat(20)}`; // 20 de 720 pontos mudaram (um contador)
  const changed = "c0".repeat(720);
  assert.ok(printDistance(base, clock) < PROFILE_CHANGE, "contador mudando não passa do limiar");
  assert.equal(needsProfile(undefined, { print: base }), "novo");
  assert.equal(needsProfile({ version: 1, print: base }, { print: clock }), undefined);
  assert.equal(needsProfile({ version: 1, print: base }, { print: changed }), "mudou");
  assert.equal(needsProfile({ version: 0, print: base }, { print: base }), "versao");
});

test("perfil: fatos técnicos e comerciais saem de ferramentas determinísticas (nada inventado)", () => {
  const tech = technicalFacts({ width: 1080, height: 1920, sharpness: 0.12, brightness: 120, colors: ["#ffffff 50%"], format: "png", bytes: 300000 });
  assert.equal(tech.orientation, "vertical");
  assert.equal(tech.aspect, "9:16");
  assert.equal(tech.feedScale, 1);
  const facts = commercialFacts(["Plano R$ 49,90/mês", "Ligue (11) 98888-7777", "www.site.com.br", "@marca", "20% off"]);
  assert.deepEqual(facts.prices, ["R$ 49,90"]);
  assert.deepEqual(facts.phones, ["(11) 98888-7777"]);
  assert.deepEqual(facts.percents, ["20%"]);
  assert.deepEqual(commercialFacts([]).prices, []);
  assert.equal(typeof originOf({ materialType: "screenshot_site", kind: "image", tags: [] }), "string");
});

test("perfil: o pedido à IA proíbe identificar pessoas e inventar; a resposta é normalizada", () => {
  const prompt = profilePrompt([{ ref: "A1", name: "Tela inicial", materialType: "screenshot_site" }]);
  assert.match(prompt, /A1/);
  assert.match(prompt, /idade|identidade|etnia/i);
  assert.ok(profileSchema.properties.assets.items.properties.embeddedImages, "fotos dentro da captura são registradas");
  const semantic = normalizeSemantic({ ref: "A1", description: "Tela de agenda", kind: "captura" });
  assert.equal(semantic.quality, "media", "qualidade ausente não vira 'alta'");
  assert.deepEqual(semantic.embeddedImages, []);
  assert.equal(normalizeSemantic(undefined), undefined);
  const summary = profileSummary({ semantic: { description: "Tela de agenda", peopleCount: 0, embeddedImages: ["foto de casal"], features: ["agenda"], restrictionsSeen: [] }, technical: { width: 1080, height: 1920, orientation: "vertical" } });
  assert.match(summary, /imagens dentro: foto de casal/);
  assert.match(summary, /1080×1920 vertical/);
});

test("perfil: só os materiais relevantes ao foco vão com a descrição; o resto, só pelo nome", () => {
  const items = [
    { id: "a", name: "Tela da história", seen: "seção Nossa história com foto de casal de noivos" },
    { id: "b", name: "Tela de preços", seen: "tabela de planos com preços" },
    { id: "c", name: "Logo", seen: "logotipo" },
  ];
  const { relevant, others } = relevantAssets(items, "foto do casal de noivos na história", 1);
  assert.equal(relevant[0].id, "a");
  assert.equal(others.length, 2);
  const lines = feasibilityLines(items, { imageGeneration: false, focus: "foto do casal de noivos" }).join("\n");
  assert.match(lines, /Tela da história \S*.*MOSTRA: seção Nossa história/);
  assert.match(lines, /não pode ser recortada e usada como foto avulsa/);
});

// ---------------------------------------------------------------- retomada inteligente

test("retomada: decisão por relevância — suficiente segue, insuficiente devolve UM retorno, irrelevante espera", () => {
  const items = [{ ref: "M1", assetId: "as-1", name: "Tela inicial" }, { ref: "M2", assetId: "as-2", name: "foto.jpg" }];
  assert.equal(relevanceDecision({ decisions: [{ ref: "M1", relevant: false, sufficient: false, feedback: "" }] }, items).action, "aguardar");
  assert.equal(relevanceDecision({ decisions: [{ ref: "M2", relevant: true, sufficient: true, feedback: "" }] }, items).by.assetId, "as-2");
  const partial = relevanceDecision({ decisions: [{ ref: "M2", relevant: true, sufficient: false, feedback: "a foto chegou, mas está na horizontal" }] }, items);
  assert.equal(partial.action, "retorno");
  assert.equal(partial.by.assetId, "as-2");
  assert.equal(relevanceDecision(undefined, items).action, "aguardar");
  assert.match(relevancePrompt("foto de casal", [{ ref: "M1", name: "x", seen: "tela com relógio" }]), /relógio ou contador/);
});

test("retomada: o detalhe guarda o pedido original e o retorno de UM material (sem repetir)", () => {
  const detail = materialDetail("Envie uma foto vertical do casal", { assetId: "as-2", text: "a foto está na horizontal" });
  assert.equal(detail, "MATERIAL_PENDENTE: Envie uma foto vertical do casal || RETORNO[as-2]: a foto está na horizontal");
  assert.deepEqual(parseMaterialDetail(detail), { request: "Envie uma foto vertical do casal", returnFor: "as-2", feedback: "a foto está na horizontal" });
  assert.deepEqual(parseMaterialDetail("MATERIAL_PENDENTE: Envie a foto"), { request: "Envie a foto" });
});

test("retomada: o portão perfila só o material novo, decide pelo perfil e nunca repete o retorno do mesmo material", async () => {
  const material = { request: "Envie uma foto vertical do casal", detail: "MATERIAL_PENDENTE: Envie uma foto vertical do casal", fresh: [{ assetId: "as-1", name: "Tela inicial" }] };
  const profiled = [];
  const deps = (seen, output) => ({ profile: async (ids) => { profiled.push(...ids); }, inventory: async () => [{ id: "as-1", seen }], ask: async () => output });
  const waiting = await materialGate({ material, ...deps("tela inicial com contador regressivo", { decisions: [{ ref: "M1", relevant: false, sufficient: false, feedback: "" }] }) });
  assert.equal(waiting.action, "aguardar");
  assert.deepEqual(profiled, ["as-1"], "perfila só o material novo");
  const back = await materialGate({ material, ...deps("foto de casal na horizontal", { decisions: [{ ref: "M1", relevant: true, sufficient: false, feedback: "a foto chegou, mas está na horizontal" }] }) });
  assert.equal(back.action, "retorno");
  assert.deepEqual(gateRequeue(material, back), { detail: "MATERIAL_PENDENTE: Envie uma foto vertical do casal || RETORNO[as-1]: a foto chegou, mas está na horizontal", notifyAgain: true });
  const repeated = await materialGate({ material: { ...material, detail: gateRequeue(material, back).detail }, ...deps("foto de casal na horizontal", { decisions: [{ ref: "M1", relevant: true, sufficient: false, feedback: "ainda horizontal" }] }) });
  assert.equal(repeated.action, "aguardar", "mesmo material: nenhuma mensagem nova");
  assert.equal(gateRequeue(material, repeated).notifyAgain, false);
  const noProfile = await materialGate({ material, profile: async () => undefined, inventory: async () => [], ask: async () => { throw new Error("não deveria perguntar"); } });
  assert.equal(noProfile.action, "seguir", "sem perfil (ex.: vídeo): a leitura com as imagens decide");
});

test("retomada: backend descarta material sem mudança real e libera novo aviso só para retorno de material diferente", () => {
  const backend = src("scripts/editorial/codex-social-backend.mjs");
  assert.match(backend, /new Date\(row\.analyzed_at\) <= new Date\(job\.prev_updated\)/, "só compara com perfil anterior ao pedido");
  assert.match(backend, /diff \/ print\.length < 6/);
  assert.match(backend, /return \{ job: null, requeued: \{ id: job\.id, reason: "material sem mudança de conteúdo"/);
  assert.match(backend, /notifyAgain = request\.notifyAgain === true && request\.status === "pending" && Boolean\(returnOf\(detail\)\) && returnOf\(detail\) !== returnOf\(current\?\.detail\)/);
  assert.match(backend, /notified_at=case when \$5 then null else notified_at end/);
  const redo = src("scripts/editorial/codex-social-redo.mjs");
  assert.match(redo, /if \(!job && requeued\) \{[^\n]*continue; \}/);
  assert.match(redo, /if \(job\.material && !job\.video\) \{/);
  assert.match(redo, /notifyAgain: requeue\.notifyAgain/);
  assert.match(redo, /lean: true/);
  assert.match(redo, /appendAuxUsage\(ledgerDir/);
  // Espera manual (RA-049 segurada até o material adequado): o executor nem pega a refação.
  assert.match(redo, /action: "claim_redo", holdIds: await heldRedos\(\)/);
  assert.match(backend, /and not \(id = any\(\$4::text\[\]\)\)/);
  assert.match(src("scripts/editorial/redo-feasibility.mjs"), /DENTRO de uma captura de tela é parte da tela: não atende a um pedido de foto avulsa/);
});

// ---------------------------------------------------------------- viabilidade na produção inicial

test("produção inicial: o Diretor declara a viabilidade no mesmo pedido; o esquema original não muda", () => {
  const schema = { type: "object", required: ["concepts"], properties: { concepts: { type: "array" } } };
  const withIt = withFeasibility(schema);
  assert.deepEqual(schema.required, ["concepts"]);
  assert.ok(withIt.required.includes("feasibility"));
  assert.deepEqual(withIt.properties.feasibility.properties.blockKind.enum, ["", "material", "provedor", "tecnico"]);
  const lines = productionFeasibilityLines([{ name: "Tela agenda", seen: "agenda do casamento" }, { name: "Logo" }], { imageGeneration: false, focus: "agenda", provider: "Claude" }).join("\n");
  assert.match(lines, /Tela agenda — MOSTRA: agenda do casamento/);
  assert.match(lines, /Só bloqueie quando NENHUM conceito fiel à pauta cabe/);
  assert.match(lines, /Nunca peça um material que já aparece na lista acima/);
  assert.match(lines, /fotografia gerada: NÃO \(temporário/);
});

test("produção inicial: impedimento distingue material, provedor e técnico e rejeita contradições", () => {
  const inventory = [{ name: "Foto do casal" }, { name: "Tela inicial" }];
  const missing = [{ what: "foto real do produto", available: false, source: "" }];
  assert.equal(productionImpediment({ needs: missing, blocked: "", blockKind: "", materialRequest: "" }, { inventory }), undefined, "sem bloqueio");
  assert.deepEqual(productionImpediment({ needs: missing, blocked: "falta a foto", blockKind: "material", materialRequest: "Envie a foto real do produto" }, { inventory }),
    { kind: "material", blocked: "falta a foto", request: "Envie a foto real do produto", missing: ["foto real do produto"] });
  assert.match(productionImpediment({ needs: missing, blocked: "falta", blockKind: "material", materialRequest: "Envie a Foto do casal" }, { inventory }).ignored, /já está na Biblioteca/, "nunca pede material existente");
  assert.match(productionImpediment({ needs: [{ what: "foto", available: false, source: "Tela inicial" }], blocked: "falta", blockKind: "tecnico", materialRequest: "" }, { inventory }).ignored, /já está na Biblioteca/);
  assert.match(productionImpediment({ needs: missing, blocked: "sem foto gerada", blockKind: "provedor", materialRequest: "" }, { inventory, imageGeneration: true }).ignored, /capacidade disponível/);
  assert.equal(productionImpediment({ needs: missing, blocked: "sem foto gerada", blockKind: "provedor", materialRequest: "" }, { inventory, imageGeneration: false }).kind, "provedor");
  assert.equal(productionImpediment({ needs: missing, blocked: "não existe ferramenta", blockKind: "tecnico", materialRequest: "" }, { inventory }).kind, "tecnico");
  assert.match(productionImpediment({ needs: missing, blocked: "falta", blockKind: "material", materialRequest: "" }, { inventory }).ignored, /sem o pedido/);
});

test("produção inicial: pauta esperando o provedor sai da seleção só enquanto ele não tem a capacidade", () => {
  const now = Date.parse("2026-12-08T12:00:00Z");
  const waits = addProviderWait([], { workspaceId: "w1", ideaId: "i1", capability: "imageGeneration" }, now);
  assert.deepEqual(providerWaitIds(waits, "w1", { imageGeneration: false }, now), ["i1"]);
  assert.deepEqual(providerWaitIds(waits, "w1", { imageGeneration: true }, now), [], "Codex de volta: a pauta volta");
  assert.deepEqual(providerWaitIds(waits, "w2", { imageGeneration: false }, now), []);
  assert.deepEqual(providerWaitIds(waits, "w1", { imageGeneration: false }, now + 15 * 86400000), [], "espera vence em 14 dias");
  assert.equal(addProviderWait(waits, { workspaceId: "w1", ideaId: "i1", capability: "imageGeneration" }, now).length, 1, "sem duplicar");
});

test("produção inicial: piloto liga a viabilidade ao Diretor, separa os tipos e tenta outra pauta uma vez", () => {
  const schedule = src("scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /const checkFeasibility = !redoJob && !pendingRedo && !probeImage;/);
  // 09/12/2026: a viabilidade continua ligada ao schema do Diretor (agora com a direção da peça completa na mesma chamada).
  assert.match(schedule, /return feasibility \? withFeasibility\(base\) : base;/);
  assert.match(schedule, /if \(raw\?\.feasibility\) \{ directorFeasibility \?\?= raw\.feasibility; delete raw\.feasibility; \}/, "o campo não vai ao backend da direção");
  assert.match(schedule, /productionFeasibilityLines\(productionInventory/);
  assert.match(schedule, /if \(impediment\.kind === "provedor"\) \{/);
  assert.match(schedule, /sendToReview\(workspaceId, \{ ideaId: idea\.id, idea: idea\.externalId, reason: `PAUTA_INVIAVEL/);
  assert.match(schedule, /throw new Error\(`PAUTA_INVIAVEL: /);
  assert.match(schedule, /providerWaitIds\(await readProviderWaits\(\), workspaceId, providerCaps\)/);
  assert.match(schedule, /if \(!\/\^PAUTA_INVIAVEL:\/\.test\(first\?\.message \?\? ""\) \|\| onlyIdea \|\| redoJob \|\| !submitting\) throw first;/);
  assert.match(schedule, /MATERIAL_PENDENTE\|IMPEDIMENTO\|PAUTA_INVIAVEL\|ATIVO_ESSENCIAL\):/, "sem e-mail de falha duplicado");
  assert.equal(interruptionKind("PAUTA_INVIAVEL: falta material do cliente: sem cota de fotos"), "pauta_inviavel");
});

// ---------------------------------------------------------------- reaproveitamento do perfil nas chamadas

test("perfil reaproveitado: leitura OCR em cache, telas com o que mostram, inventário com o perfil, designer vê o perfil", () => {
  const schedule = src("scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /if \(Array\.isArray\(item\.facts\) && item\.facts\.length\) return \{ key: item\.key, status: "ok", lines: item\.facts, cached: true \};/);
  assert.match(schedule, /focus: \[job\.reason, idea\.title, idea\.keyMessage, idea\.visualDirection\]/);
  const backend = src("scripts/editorial/codex-social-backend.mjs");
  for (const action of ["asset_profile_scan", "asset_profile_image", "asset_profile_save"]) assert.match(backend, new RegExp(`mode === "${action}"`));
  assert.match(backend, /left join asset_visual_profiles p on p\.asset_id=a\.id/);
  const studio = src("scripts/editorial/design-studio.mjs");
  assert.match(studio, /— mostra: \$\{item\.seen\}/);
  assert.match(studio, /args = withDesignerLean\(args\);/);
  const migration = src("db/migrations/0216_asset_visual_profiles.sql");
  assert.match(migration, /create table if not exists asset_visual_profiles/i);
  assert.match(migration, /references assets\(id\) on delete cascade/i);
  const profiler = src("scripts/editorial/asset-profiler.mjs");
  assert.match(profiler, /lean: true/);
  assert.doesNotMatch(profiler, /process\.env\.VORIX_CLAUDE_LEAN = "on"/, "modo enxuto não vaza para outros processos");
  assert.ok(existsSync("scripts/editorial/asset-profiler.mjs"));
});

// ---------------------------------------------------------------- consumo

test("consumo: total financeiro separa entrada nova, cache gravado/lido, saída, raciocínio, tempo e custo de tabela", () => {
  const usage = {
    diretor: { calls: 1, effort: "medium", inputTokens: 1000, cachedInputTokens: 600, outputTokens: 100, thinkingTokens: 40, ms: 5000 },
    designer: { calls: 1, effort: "relay", inputTokens: 5000, cachedInputTokens: 3000, newInputTokens: 200, cacheWriteTokens: 1800, outputTokens: 900, costUSD: 0.12, ms: 60000, auxiliary: { haiku: { calls: 2 } } },
    "designer (descartada)": { calls: 1, effort: "relay", newInputTokens: 100, inputTokens: 100, cachedInputTokens: 0, outputTokens: 10, costUSD: 0.01 },
  };
  const total = measuredTotals(usage);
  assert.deepEqual([total.newInput, total.cacheWrite, total.cacheRead, total.output, total.thinking, total.ms, total.costUSD, total.calls, total.auxiliaryCalls], [600, 1800, 3600, 1000, 40, 65000, 0.12, 2, 2]);
  assert.deepEqual(total.discarded, { calls: 1, costUSD: 0.01, tokens: 110 });
  assert.match(total.costNote, /não é a cobrança da assinatura/);
  assert.match(total.codexCost, /indisponível/);
  assert.equal(measuredTotals({ x: { calls: 1, effort: "relay", inputTokens: 10, cachedInputTokens: 0, outputTokens: 1 } }).thinking, "indisponível", "raciocínio não medido não vira zero");
  assert.deepEqual(tokenBreakdown(usage).measured, total);
  const entry = auxUsageEntry({ tag: "refacao:relevancia", workspaceId: "w", detail: { model: "haiku", newInputTokens: 10, cacheWriteTokens: 0, cacheReadTokens: 5, outputTokens: 3, costUSD: 0.001 }, ms: 900 });
  assert.equal(entry.thinking, null);
  assert.equal(entry.cacheRead, 5);
  assert.match(entry.costNote, /não é cobrança da assinatura/);
});

test("consumo: raciocínio do Codex só quando informado; tempo por chamada registrado", () => {
  const events = [JSON.stringify({ type: "turn.completed", usage: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 20, reasoning_output_tokens: 12 } })].join("\n");
  assert.equal(parseCodexEvents(events).usage.reasoningTokens, 12);
  assert.equal(parseCodexEvents(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } })).usage.reasoningTokens, undefined);
  const schedule = src("scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /function recordCodexUsage\(step, engine, stdout, ms\)/);
  assert.match(schedule, /recordCodexUsage\(step, engine, events, Date\.now\(\) - started\)/);
  assert.match(schedule, /if \(Number\.isFinite\(meta\?\.durationMs\)\) row\.ms = \(row\.ms \?\? 0\) \+ meta\.durationMs;/);
});
