import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { interpretLegacyBrief, resolveIdeaBrief, ideaRestrictions, forbidsUrl, stripCaptionUrls, parseIdeaBrief } from "../dist/domain/editorial/idea-brief.js";
import { parseEditorialPack, EditorialPackError } from "../dist/domain/editorial/editorial-idea.model.js";
import { planEditorialCreative, subjectOnlyIdea } from "../dist/application/creative-engine/plan-editorial-creative.js";
import { briefFromIdea, materialInventory } from "../dist/application/creative-engine/creative-director.js";
import { sanitizeAdvertisingCopy } from "../dist/application/creative-engine/advertising-copy.js";
import { buildCreativeContract, contractBrief, forbidsUrl as contractForbidsUrl } from "../scripts/editorial/creative-contract.mjs";
import { corroborate, finalReviewDecision, finalReviewPrompt, parseFinalReview, requiredTextsCheck } from "../scripts/editorial/final-review.mjs";
import { experimentGate, parseRateLimits, quotaBlocked, recordQuotaExhausted, readQuotaState } from "../scripts/editorial/codex-quota.mjs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// PAUTA EM CAMADAS (06/12/2026) — correções estruturais provadas SEM gerar imagem: pautas reais do Bolsão (instantâneo
// de 06/12, 188 ideias das 4 empresas), a pauta VWX-033 da prova D1 e respostas reais da conta do Codex.
// Tudo determinístico: nenhuma chamada a modelo.

const BOLSAO = JSON.parse(readFileSync(new URL("./fixtures/bolsao-pautas-2026-12-06.json", import.meta.url), "utf8"));
const VWX033 = BOLSAO.find((idea) => idea.externalId === "VWX-CAMP-202612-033");
const PBC_LITERAL = BOLSAO.find((idea) => idea.externalId === "PBC-ORIGINAL-2026-013");
const asPlanIdea = (idea) => ({ ...idea, id: idea.externalId });
const cap = (id, tags) => ({ id, source: "brand_library", materialType: "screenshot_site", name: `Captura real — ${id}`, tags: [`feature:${id}`, "form:desktop", ...tags] });
const VORIX_CAPTURES = [cap("conversas", ["conversas", "crm", "atendimento"]), cap("propostas", ["propostas", "proposta"]), cap("painel", ["painel", "dashboard"])];
const VORIX_FEATURES = [{ key: "conversas", label: "Conversas (CRM)", keywords: ["crm", "conversas", "atendimento", "oportunidades"] }];
const softwareBase = (idea, extra = {}) => ({ workspaceId: "w", brandName: "Vorix Works", businessKind: "software", softwareFeatures: VORIX_FEATURES, ideaReferences: [], libraryCaptures: VORIX_CAPTURES, history: [], allowAi: true, idea: asPlanIdea(idea), ...extra });

test("compatibilidade: as 188 pautas reais do Bolsão são lidas sem erro e nenhuma é reescrita", () => {
  assert.equal(BOLSAO.length, 188);
  for (const idea of BOLSAO) {
    const before = JSON.stringify(idea);
    const brief = resolveIdeaBrief(idea);
    assert.equal(brief.origin, "legacy");
    assert.equal(JSON.stringify(idea), before, `${idea.externalId}: a leitura não muda a pauta`);
    // Nada é jogado fora: o que não é restrição/requisito/pendência continua como sugestão (texto original preservado).
    assert.ok(Object.values(brief.suggestions).some((list) => list.length) || brief.requirements.length || brief.restrictions.length, idea.externalId);
  }
  // brief nulo (coluna nova vazia) = mesma leitura das pautas antigas.
  assert.deepEqual(resolveIdeaBrief({ ...VWX033, brief: null }), resolveIdeaBrief(VWX033));
});

test("VWX-033: a frase do conceito não vira obrigação; a oração 'sem afirmar integração' vira restrição (sempre aplicada)", () => {
  const brief = interpretLegacyBrief(VWX033);
  const restrictions = brief.restrictions.map((item) => item.text);
  assert.ok(restrictions.includes("Sem afirmar integração não existente."), restrictions.join(" | "));
  assert.ok(!restrictions.some((text) => /caixa de conversa/i.test(text)), "o conceito sugerido não entra como restrição");
  assert.ok(brief.suggestions.concept.some((text) => /caixa de conversa gráfica abre/i.test(text)), "o conceito sugerido fica como sugestão");
  assert.ok(brief.suggestions.composition.some((text) => /Caixa conceitual/i.test(text)), "a direção visual é sugestão de composição");
  assert.ok(!brief.requirements.some((item) => item.kind === "real_capture"), "nada exige tela real nesta pauta");
  assert.ok(ideaRestrictions(VWX033).some((text) => /resultado comercial garantido/.test(text)));
  assert.equal(brief.demonstrative, false);
});

test("pauta de software (CRM) recebe conceito SEM interface obrigatória na pauta em camadas; sem a chave, o motor segue como antes", () => {
  const memory = { planRules: { preferRealMaterial: true } };
  const legacy = planEditorialCreative(softwareBase(VWX033, { memory }));
  assert.equal(legacy.decision.mode, "software", "chave desligada: comportamento de produção preservado (palavra CRM + memória forçam a tela)");
  const layered = planEditorialCreative(softwareBase(VWX033, { memory, layers: { demonstrative: false, realCaptureRequired: false } }));
  assert.equal(layered.decision.mode, "conceptual");
  assert.ok(!layered.autoSelected.some((item) => /Material real primeiro/.test(item.reason)), "a memória não cria obrigação de tela real");
  assert.ok(!layered.screens.some((screen) => screen.transmitted.some((ref) => ref.role === "software_capture")), "nenhuma captura obrigatória no plano");
});

test("requisito explícito continua obrigatório: tela real classificada mantém o software e o contrato exige a tela (origem: pauta)", () => {
  const explicit = { ...VWX033, brief: { version: 1, requirements: [{ kind: "real_capture", text: "Mostrar a tela real do módulo Conversas." }] } };
  const brief = resolveIdeaBrief(explicit);
  assert.equal(brief.origin, "explicit");
  assert.ok(brief.demonstrative);
  const plan = planEditorialCreative(softwareBase(explicit, { layers: { demonstrative: brief.demonstrative, realCaptureRequired: true } }));
  assert.equal(plan.decision.mode, "software");
  const contract = buildCreativeContract({ idea: explicit, mode: "software", screensAvailable: true,
    ideaBrief: { layered: true, requirements: brief.requirements, restrictions: brief.restrictions.map((item) => item.text), requiredTexts: [] } });
  const screen = contract.mandatory.find((item) => item.id === "tela_real");
  assert.deepEqual(screen?.sources, ["pauta"]);
});

test("texto literal exigido: lido da pauta real do PBC, vai ao contrato e é conferido por OCR (ausente = bloqueia; mudou o texto = revisão humana)", () => {
  const brief = resolveIdeaBrief(PBC_LITERAL);
  const literal = brief.requirements.find((item) => item.kind === "literal_text");
  assert.equal(literal?.literal, "Bluetooth bom depende do uso");
  const contract = buildCreativeContract({ idea: PBC_LITERAL, mode: "conceptual", ideaBrief: { requiredTexts: [literal.literal], restrictions: [] } });
  assert.deepEqual(contract.requiredTexts, ["Bluetooth bom depende do uso"]);
  assert.match(contractBrief(contract), /TEXTO EXIGIDO PELA PAUTA \(literal\): "Bluetooth bom depende do uso"/);
  assert.equal(requiredTextsCheck(contract.requiredTexts, [[1]]).blocking.length, 0);
  const missing = requiredTextsCheck(contract.requiredTexts, [[0.2], [0.1]], { copyText: "Bluetooth bom depende do uso" });
  assert.equal(missing.blocking[0].code, "info_obrigatoria_ausente");
  assert.equal(missing.blocking[0].fix, "recompose", "está no texto desenhado: problema de leitura, recompõe");
  assert.equal(requiredTextsCheck(contract.requiredTexts, [[0]], { copyText: "Outro título" }).blocking[0].fix, "manual");
  assert.deepEqual(requiredTextsCheck(contract.requiredTexts, [undefined]), { blocking: [], checked: false }, "sem OCR: não verificável não reprova");
});

test("restrições da pauta entram no contrato, no Diretor e na revisão final — violação comprovada vai para revisão humana", () => {
  const restrictions = ideaRestrictions(VWX033);
  const contract = buildCreativeContract({ idea: VWX033, mode: "conceptual", ideaBrief: { restrictions, requiredTexts: [] } });
  assert.ok(contract.restrictions.includes("Sem afirmar integração não existente"), contract.restrictions.join(" | "));
  assert.ok(!contract.restrictions.some((text) => /\.$/.test(text)), "sem ponto final duplicado no contrato");
  assert.ok(contract.restrictions.includes("sem URL/endereço na peça e na legenda"));
  const director = briefFromIdea({ medium: "image", brand: { name: "Vorix Works" }, idea: { title: VWX033.title, keyMessage: VWX033.keyMessage, audience: VWX033.targetAudience },
    instructions: [VWX033.creativePrompt, VWX033.visualDirection], restrictions, inventory: materialInventory({ medium: "image", logo: true }) });
  assert.match(director.prompt, /RESTRIÇÕES COMERCIAIS DA PAUTA \(valem sempre — não são preferência; a revisão confere\):/);
  assert.ok(director.prompt.includes("Sem afirmar integração não existente."));
  const prompt = finalReviewPrompt({ title: VWX033.title, count: 1, texts: ["O CRM já faz parte de Conversas"], restrictions: contract.restrictions.slice(2) });
  assert.match(prompt, /RESTRIÇÕES COMERCIAIS DA PAUTA \(a peça não pode violar\):.*Sem afirmar integração não existente/);
  // O revisor aponta a violação citando o trecho; só bloqueia se o trecho estiver MESMO na arte.
  const review = parseFinalReview({ verdict: "reject", summary: "afirma integração", set: { ok: true, problems: [] },
    screens: [{ screen: 1, ok: false, problems: [{ code: "restricao_violada", detail: "afirma integração com ERP", quote: "integrado ao seu ERP" }] }] });
  const confirmed = finalReviewDecision(review, [{ copyText: "Conversas integrado ao seu ERP", ocr: { available: false } }]);
  assert.equal(confirmed.blocking[0].fix, "manual");
  const notInArt = finalReviewDecision(review, [{ copyText: "O CRM já faz parte de Conversas", ocr: { available: true, quote: 0.2 } }]);
  assert.equal(notInArt.blocking.length, 0);
  assert.equal(notInArt.observed[0].status, "não confirmado");
  assert.equal(corroborate({ code: "restricao_violada", quote: "" }, {}).confirmed, false, "sem trecho citado, nada é comprovado");
});

test("URL proibida: a redação do Preço Baixo ('Nenhuma URL…', 'não pode conter URL') é detectada e a legenda é limpa sem mexer no resto", () => {
  const pbc = BOLSAO.filter((idea) => idea.externalId.startsWith("PBC"));
  assert.ok(pbc.length > 0);
  const forbidding = pbc.filter((idea) => forbidsUrl(idea));
  assert.ok(forbidding.length / pbc.length > 0.5, `${forbidding.length}/${pbc.length}`);
  assert.equal(contractForbidsUrl({ creativePrompt: "Nenhuma URL na legenda." }), true);
  assert.equal(contractForbidsUrl({ creativePrompt: "A legenda não pode conter URL." }), true);
  assert.equal(contractForbidsUrl({ creativePrompt: "Use a logo oficial." }), false);
  assert.deepEqual(stripCaptionUrls("Compare antes de comprar. Link na bio: precobaixo.club/ofertas"), { caption: "Compare antes de comprar. Link na bio.", removed: ["precobaixo.club/ofertas"] });
  assert.equal(stripCaptionUrls("Sem endereço aqui.").removed.length, 0);
});

test("público DA PAUTA tem prioridade; o perfil da marca entra como contexto; o Diretor recebe a legenda original", () => {
  const brief = briefFromIdea({ medium: "image", brand: { name: "Vorix Works", audience: "empresas em geral" }, idea: { title: "x", keyMessage: "y", audience: "donos de pequenas lojas", caption: "Legenda original da pauta." },
    instructions: [], inventory: materialInventory({ medium: "image", logo: true }) });
  assert.match(brief.prompt, /público DESTA publicação: donos de pequenas lojas/);
  assert.match(brief.prompt, /público geral da marca, como contexto: empresas em geral/);
  assert.match(brief.prompt, /LEGENDA ORIGINAL DA PAUTA \(base para o refinamento\): "Legenda original da pauta\."/);
});

test("sugestão visual não concorre com o Diretor: na pauta em camadas ela é inspiração e não chega ao gerador; o resgate também", () => {
  const layers = resolveIdeaBrief(VWX033);
  const director = briefFromIdea({ medium: "image", brand: { name: "Vorix Works" }, idea: { title: VWX033.title, keyMessage: VWX033.keyMessage, cta: VWX033.cta },
    instructions: [VWX033.creativePrompt, VWX033.visualDirection, VWX033.approach], layers, restrictions: ideaRestrictions(VWX033), inventory: materialInventory({ medium: "image", logo: true }) });
  const prompt = director.prompt;
  const inspiration = prompt.indexOf("INSPIRAÇÃO OPCIONAL DO BOLSÃO");
  assert.ok(inspiration > 0, "seção de inspiração presente");
  assert.ok(prompt.indexOf("Caixa conceitual Vorix Conversas") > inspiration, "a direção visual aparece só como inspiração");
  assert.ok(!/PREFERÊNCIAS \(siga, salvo motivo forte\)/.test(prompt), "nenhuma sugestão vira preferência a seguir");
  assert.equal(director.briefing.required.length, 0, "nada artístico é obrigatório");
  assert.deepEqual(director.briefing.requestedLanguages, []);
  assert.ok(director.schema.properties.copy.properties.cta, "o Diretor escreve a chamada");
  // Gerador e resgate: a especificação não leva a sugestão visual do Bolsão.
  const legacy = planEditorialCreative(softwareBase(VWX033, { allowAi: true, libraryCaptures: [] }));
  assert.ok(legacy.screens[0].instruction.includes("Direção visual da pauta"), "sem a chave: como antes");
  const plan = planEditorialCreative(softwareBase(VWX033, { libraryCaptures: [], layers: { demonstrative: false, realCaptureRequired: false } }));
  for (const screen of plan.screens) {
    assert.ok(!screen.instruction.includes("Direção visual da pauta"), "gerador sem a sugestão visual");
    assert.ok(!screen.spec.visualDirection);
    if (screen.rescue) assert.ok(!screen.rescue.instruction.includes("Direção visual da pauta"), "resgate também");
  }
  assert.deepEqual(Object.keys(subjectOnlyIdea({ id: "a", title: "t", format: "single_image", keyMessage: "k", approach: "x", concept: "c", visualDirection: "v", creativePrompt: "p" })).sort(), ["format", "id", "keyMessage", "title"]);
});

test("chamada (CTA) do Diretor: conferida como o resto do texto (sem URL, sem promessa nova) e limitada a 60 caracteres", () => {
  const ok = sanitizeAdvertisingCopy({ headline: "O CRM já mora no Conversas", support: "Atendimento e propostas juntos.", cta: "Conheça pelo link da bio", caption: "Legenda.", rationale: "r" },
    { source: "O CRM já faz parte de Conversas. Atendimento, oportunidades, tarefas e propostas. Saiba mais no link da bio." });
  assert.equal(ok.cta, "Conheça pelo link da bio");
  const url = sanitizeAdvertisingCopy({ headline: "O CRM já mora no Conversas", support: "", cta: "Acesse vorixworks.com", caption: "", rationale: "" }, { source: "O CRM já faz parte de Conversas." });
  assert.equal(url.cta, undefined);
  assert.ok(url.rejected.some((item) => item.field === "cta"));
});

test("classificação explícita: validada no pacote; inválida é erro do pacote com o lugar; edição sem ela preserva a existente (repositório)", () => {
  const base = { id: "X-1", title: "t", category: "c", commercialObjective: "o", targetAudience: "a", concept: "c", keyMessage: "k", format: "single_image",
    approach: "a", visualDirection: "v", narrativeStructure: "n", caption: "c", cta: "c", priority: "normal" };
  assert.equal(parseEditorialPack({ schema: "vorix.editorial-pack/v1", ideas: [base] })[0].brief, undefined);
  const withBrief = parseEditorialPack({ schema: "vorix.editorial-pack/v1", ideas: [{ ...base, brief: { version: 1, restrictions: ["Não citar preço."], ctaDestination: "whatsapp" } }] })[0];
  assert.deepEqual(withBrief.brief.restrictions, ["Não citar preço."]);
  assert.throws(() => parseEditorialPack({ schema: "vorix.editorial-pack/v1", ideas: [{ ...base, brief: { version: 1, requirements: [{ kind: "inventado", text: "x" }] } }] }), EditorialPackError);
  assert.equal(parseIdeaBrief(undefined), undefined);
  const repository = readFileSync(new URL("../src/infrastructure/storage/postgres/postgres-editorial-idea-repository.ts", import.meta.url), "utf8");
  assert.match(repository, /brief = case when \$21::boolean then \$22::jsonb else brief end/);
  const migration = readFileSync(new URL("../db/migrations/0215_editorial_idea_brief.sql", import.meta.url), "utf8");
  assert.match(migration, /add column if not exists brief jsonb/);
  assert.ok(!/drop|update editorial_ideas set|delete/i.test(migration.replace(/^--.*$/gm, "")), "migração só adiciona");
});

test("cota: leitura real da conta interpretada; estado gravado evita chamadas até liberar; experimento só com folga e longe das rodadas", async () => {
  // Resposta REAL do account/rateLimits/read em 06/12/2026 (semanal em 100%).
  const limits = parseRateLimits({ ordinaryUsageAllowed: false, rateLimits: { primary: { usedPercent: 3, windowDurationMins: 300, resetsAt: 1796595879 }, secondary: { usedPercent: 100, windowDurationMins: 10080, resetsAt: 1796912175 } } });
  assert.equal(limits.exhausted, true);
  assert.equal(limits.blockedUntil, "2026-12-10T14:16:15.000Z");
  const dir = await mkdtemp(join(tmpdir(), "quota-"));
  const file = join(dir, "codex-quota.json");
  const now = Date.parse("2026-12-06T21:15:00Z");
  await recordQuotaExhausted(file, "Cota do Codex (GPT) esgotada", { limits, now });
  const state = await readQuotaState(file);
  assert.match(quotaBlocked(state, now), /bloqueada até 2026-12-10T14:16:15.000Z/);
  assert.equal(quotaBlocked(state, Date.parse("2026-12-10T14:16:16Z")), undefined, "passou o horário: volta sozinho");
  // Sem leitura da conta: recuo curto, nunca um bloqueio longo inventado.
  await recordQuotaExhausted(file, "x", { now });
  assert.equal((await readQuotaState(file)).blockedUntil, new Date(now + 30 * 60000).toISOString());
  assert.equal(await readQuotaState(join(dir, "nao-existe.json")), undefined);
  // Experimento: nunca sem medir, nunca com a cota esgotada, nunca perto da rodada normal, nunca acima de 70%.
  assert.equal(experimentGate(undefined).ok, false);
  assert.equal(experimentGate(limits).ok, false);
  const free = parseRateLimits({ ordinaryUsageAllowed: true, rateLimits: { primary: { usedPercent: 10 }, secondary: { usedPercent: 40 } } });
  assert.equal(experimentGate(free, { productionSlotsUtc: ["21:15"], now: new Date("2026-12-06T15:00:00Z") }).ok, true);
  assert.equal(experimentGate(free, { productionSlotsUtc: ["21:15"], now: new Date("2026-12-06T20:30:00Z") }).ok, false);
  assert.equal(experimentGate(free, { productionSlotsUtc: ["21:15"], now: new Date("2026-12-06T21:50:00Z") }).ok, false);
  assert.equal(experimentGate(parseRateLimits({ rateLimits: { secondary: { usedPercent: 85 } } }), { now: new Date("2026-12-06T15:00:00Z") }).ok, false);
});

test("piloto e refação consultam o estado da cota ANTES de chamar o Codex (sem pesquisa nem Diretor com a cota sabidamente esgotada)", () => {
  const schedule = readFileSync(new URL("../scripts/editorial/codex-social-schedule.mjs", import.meta.url), "utf8");
  const redo = readFileSync(new URL("../scripts/editorial/codex-social-redo.mjs", import.meta.url), "utf8");
  const gate = schedule.indexOf("peça pausada antes de começar (nenhuma chamada ao Codex)");
  assert.ok(gate > 0 && gate < schedule.indexOf("const wantsResearch = Boolean(selection.site"), "a trava vem antes da pesquisa e do Diretor");
  assert.ok(gate < schedule.indexOf("await researchFacts("), "a trava vem antes da chamada real da pesquisa");
  // Modo API por chave (08/12/2026): a cota da ASSINATURA não vale para a chave.
  assert.match(schedule, /const storedQuota = probeImage \|\| API_MODE \? undefined : quotaBlocked\(await readQuotaState\(QUOTA_FILE\)\);/);
  assert.match(redo, /const codexBlocked = job\.video \|\| serverClaude \? undefined : quotaBlocked\(/);
  // Chave da pauta em camadas DESLIGADA por padrão (só "on" liga).
  assert.match(schedule, /const BRIEF_LAYERS = process\.env\.VORIX_BRIEF_LAYERS === "on";/);
  const comparativa = readFileSync(new URL("../scripts/editorial/art-studio/comparativa.mjs", import.meta.url), "utf8");
  assert.match(comparativa, /experimentGate\(limits, \{ productionSlotsUtc: \["21:15", "14:15"\] \}\)/);
});

test("inteligência da empresa: inventário verificado com origem, só itens comerciais, ligados à pauta; referências são princípio, não aprovação", async () => {
  const { loadBrandKnowledge, knowledgeForIdea, knowledgeLines } = await import("../scripts/editorial/brand-knowledge.mjs");
  const { loadCreativeReferences, referenceLines } = await import("../scripts/editorial/creative-references.mjs");
  const dir = new URL("../config/brand-knowledge/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  for (const workspaceId of ["workspace-mwmumsxd-fmvh3h", "workspace-mscc9pi2-jkvwbo", "workspace-mwmu8kgf-uhe66l", "workspace-cee-prelaunch-mv47cmfh"]) {
    const knowledge = await loadBrandKnowledge(dir, workspaceId);
    assert.ok(knowledge, workspaceId);
    for (const item of knowledge.items) assert.ok(item.source && item.source.kind, `${item.id}: todo item tem origem`);
  }
  const vorix = await loadBrandKnowledge(dir, "workspace-mscc9pi2-jkvwbo");
  const picked = knowledgeForIdea(vorix, `${VWX033.title} ${VWX033.keyMessage}`);
  assert.ok(picked.facts.length > 0 && picked.facts.length <= 10);
  assert.match(picked.facts[0].text, /Conversas/, "o mais ligado ao assunto vem primeiro");
  const commercialTexts = new Set(vorix.items.filter((item) => item.commercial === true).map((item) => item.text.slice(0, 220)));
  for (const fact of picked.facts) assert.ok(commercialTexts.has(fact.text), "só item comercial verificado");
  for (const item of vorix.nao_confirmado_comercialmente ?? []) assert.ok(!picked.facts.some((fact) => fact.text === item.text), "função só do código não vira argumento");
  assert.match(knowledgeLines(picked).join(" "), /liberdade artística não é liberdade de inventar informação/);
  const references = await loadCreativeReferences(new URL("../config/creative-references/index.json", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  assert.ok(references.length >= 2);
  for (const item of references.filter((ref) => ref.kind === "principle")) assert.match(item.evaluation, /NÃO é aprovação humana de produção/);
  const lines = referenceLines(references, { mode: "conceptual" }).join(" ");
  assert.match(lines, /NÃO são modelo nem aprovação/);
  assert.match(lines, /opções, não obrigação/);
});
