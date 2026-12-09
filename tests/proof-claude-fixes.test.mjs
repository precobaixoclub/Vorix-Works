import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { approvalAckText, approvalRequestText } from "../dist/application/approvals/whatsapp-approval.js";
import { COMPOSITION_ARCHETYPES } from "../dist/application/creative-engine/creative-spec.js";
import { imageLayoutDirectionCtaSchema, materialInventory } from "../dist/application/creative-engine/creative-director.js";
import { capabilitiesForBrief, describeProvider, directorSchemaFor, missingCapabilities } from "../scripts/editorial/ai-providers.mjs";
import { knowledgeForIdea, knowledgeLines } from "../scripts/editorial/brand-knowledge.mjs";
import { recordResearchAttempt, researchSkipReason } from "../scripts/editorial/brand-memory-files.mjs";
import { deterministicLayoutFix, produceScreen } from "../scripts/editorial/creative-pipeline.mjs";

// 06/12/2026 — correções objetivas da prova operacional com o Claude como motor (VWX-033) e da auditoria financeira.
// Tudo local: nenhuma IA, nenhum WhatsApp, nenhuma publicação.

const read = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

test("WhatsApp: teste de IMAGEM é anunciado como teste de imagem, com a legenda; vídeo continua igual", () => {
  const image = approvalRequestText({ brand: "Vorix Works", code: "AB12", networks: ["instagram"], caption: "Ao conhecer o Vorix Conversas… Link na bio.", screens: 1,
    approvalOnly: { ideaTitle: "[teste] O CRM já faz parte de Conversas", media: "image", experimental: true } });
  assert.match(image, /^🧪 \*Teste de imagem para aprovação — Vorix Works\*/);
  assert.doesNotMatch(image, /vídeo/i);
  assert.match(image, /Legenda: Ao conhecer o Vorix Conversas/);
  assert.match(image, /nenhuma refação começa sozinha/);
  assert.match(image, /Responder\* na imagem/);
  assert.doesNotMatch(image, /Produção:/);
  const video = approvalRequestText({ brand: "PBC", code: "XB2E", networks: ["instagram"], screens: 0, video: {}, approvalOnly: { production: "vv-1", durationSeconds: 24, media: "video" } });
  assert.match(video, /^🎬 \*Novo vídeo para aprovação — PBC\*/);
  assert.match(video, /Produção: vv-1 · 24 s/);
  assert.match(approvalAckText.approvedOnly("Vorix Works", "imagem"), /desta imagem/);
  assert.match(approvalAckText.approvedOnly("PBC"), /deste vídeo/);
  assert.match(approvalAckText.rejectedOnly("Vorix Works", "lupa maior", true), /por ser teste, a refação só roda com autorização/);
  // O tipo e a marcação de teste vêm do post de origem (contêiner da API).
  const container = read("src/interfaces/api/di/container.ts");
  assert.match(container, /media: typeof only\.videoVersionId === "string" \? "video" as const : "image" as const/);
  assert.match(container, /only\.experimental === true \? \{ experimental: true \}/);
});

test("decisões e posts experimentais não orientam nem bloqueiam a produção (memória, métricas, calendário, travas)", () => {
  const backend = read("scripts/editorial/codex-social-backend.mjs");
  // As 3 leituras de decisões (memória da marca, memória de vídeo, métricas) — 5f612093.
  assert.equal((backend.match(/q\.decision is not null and q\.decided_at > now\(\) - [^`]*\$\{NOT_EXPERIMENTAL\}/g) ?? []).length, 3);
  // Peça reprovada (imagem, vídeo e troca de versão): a reprovação de teste não bloqueia a peça normal.
  assert.equal((backend.match(/q\.decision='reject' and p\.source_artifacts->0->'payload'->>'editorialIdeaId'=\$3 and \$\{NOT_EXPERIMENTAL\}/g) ?? []).length, 3);
  // Legenda repetida: o post de teste aguardando não bloqueia a pauta normal.
  assert.match(backend, /d\.caption=\$3 and d\.created_at >= \$4 and \$\{NOT_EXPERIMENTAL_DESTINATION\}/);
  // Variedade do calendário (imagem e vídeo) e cores recentes: o teste (agendado 7 dias à frente) não conta.
  assert.equal((backend.match(/state not in \('cancelled','failed','superseded'\) and \$\{NOT_EXPERIMENTAL_PLAN\}/g) ?? []).length, 2);
  assert.match(backend, /r->>'role'='product_photo' and \$\{NOT_EXPERIMENTAL\}/);
  // O envio de teste nunca consome a pauta e a legenda vai no próprio post (sem o atalho no "concept").
  const block = backend.slice(backend.indexOf('if (mode === "validate" && request.approvalOnly === true) {'), backend.indexOf('if (mode === "validate") return { validated: true'));
  assert.doesNotMatch(block, /update editorial_ideas/);
  assert.doesNotMatch(block, /concept: `Legenda:/);
});

test("contrato de provedor: capacidades declaradas ANTES; sem geração de imagem o Diretor não recebe foto nem aparelho", () => {
  const codex = describeProvider({});
  assert.equal(codex.id, "codex");
  assert.equal(codex.capabilities.imageGeneration, true);
  assert.equal(capabilitiesForBrief(codex), undefined, "produção: pedido do brief idêntico");
  const claude = describeProvider({ VORIX_AI_PROVIDER: "relay" });
  assert.equal(claude.automated, false);
  assert.deepEqual(capabilitiesForBrief(claude), { imageGeneration: false });
  assert.deepEqual(missingCapabilities(claude, ["creativeDirection", "imageGeneration"]).map((item) => item.capability), ["imageGeneration"]);
  const schema = imageLayoutDirectionCtaSchema;
  assert.equal(directorSchemaFor(schema, codex.capabilities), schema, "codex: o mesmo schema");
  const stripped = JSON.stringify(directorSchemaFor(schema, claude.capabilities));
  assert.ok(JSON.stringify(schema).includes('"photo"'));
  assert.ok(!/"enum":\[[^\]]*"photo"/.test(stripped), "sem fundo de foto");
  assert.ok(!/"enum":\[[^\]]*"device"/.test(stripped), "sem aparelho dentro de foto gerada");
  // Inventário do Diretor sem "o que o motor de imagem gera".
  assert.equal(materialInventory({ medium: "image", screens: 2, logo: true, conceptImages: false }).imageEngine.length, 0);
  assert.ok(materialInventory({ medium: "image", screens: 2, logo: true }).imageEngine.length > 0);
  const schedule = read("scripts/editorial/codex-social-schedule.mjs");
  // 07/12/2026: o schema do Diretor ganha o campo da estratégia de produção só quando há oferta (creative-strategies.mjs).
  // 09/12/2026: + a direção da peça completa (full_ad) na mesma chamada quando oferecida; exclusiva = campo obrigatório.
  assert.match(schedule, /const base = withFullAd\(withStrategy\(directorSchemaFor\(selection\.creativeBrief\.schema, providerCaps\), strategyOffer\.offered\), strategyOffer\.offered, \{ exclusive: strategyOffer\.exclusive === "peca_completa_ia" \}\);/);
  assert.match(schedule, /operation: "provider_capabilities"/);
  assert.match(schedule, /provider: provider\.id,/);
  // Justificativa da reformulação vem do rationale (antes gravava "codex"/"override").
  assert.match(schedule, /justification: String\(again\?\.direction\?\.rationale \?\? ""\)/);
  assert.match(read("scripts/editorial/codex-social-backend.mjs"), /request\.capabilities\?\.imageGeneration === false \? \{ conceptImages: false \}/);
});

test("revisão de arte: recebe texto e tipografia atuais; montagem barrada passa pelo conserto (determinístico ou editor) uma vez", () => {
  const schedule = read("scripts/editorial/codex-social-schedule.mjs") + read("scripts/editorial/scene-review-prompt.mjs"); // prompt da revisão: scene-review-prompt.mjs
  assert.match(schedule, /TEXTO E TIPOGRAFIA ATUAIS \(ficam iguais — o motor mantém estes; devolva-os iguais em copy e typography\): \$\{artCopyLine\(\)\}/);
  assert.match(schedule, /\$\{providerCaps\.imageGeneration \? ", foto quando ela trouxer emoção/);
  assert.match(schedule, /const repairArt = async \(spec, failed, issues\) => \{\n\s+if \(artRepairs >= 1/);
  assert.match(schedule, /if \(!second\.ok && \(second\.layoutBlocked \|\| second\.needsLayout\)\) \{/);
  // Revisão da legenda com os fatos verificados.
  // 07/12/2026: a legenda segue a MESMA regra de fidelidade comercial da direção, da arte e da revisão (fatos verificados
  // com origem, por sentido, nenhum obrigatório) — creative-contract.mjs commercialFidelityLines.
  assert.match(schedule, /a FIDELIDADE COMERCIAL acima vale também para a legenda/);
  assert.match(schedule, /\.\.\.commercialFidelityLines\(verifiedFacts\)/);
});

test("frase exigida cortada pela sangria: a medida traz o deslocamento e o ajuste é determinístico (sem modelo)", () => {
  // Composição da revisão de arte da prova: tela S2 em x −40 cortando "Finalizar".
  const spec = { background: { kind: "brand", tone: "dark" }, focal: "tela", elements: [
    { id: "tela", role: "interface", rect: { x: -40, y: 290, w: 450, h: 1080 }, sourceKey: "S2", region: { x: 0, y: 0, w: 0.6, h: 0.665 }, frame: "card", mustShow: ["Criar oportunidade", "Finalizar"] },
    { id: "titulo", role: "headline", rect: { x: 40, y: 44, w: 1000, h: 200 }, text: "" }] };
  const fixed = deterministicLayoutFix(spec, [{ code: "MUST_SHOW_OFF_CANVAS", element: "tela", blocking: true, shift: { dx: 64, dy: 0 }, message: 'tela: "Finalizar" fica fora do quadro' }]);
  assert.ok(fixed);
  assert.deepEqual(fixed.remaining, []);
  assert.equal(fixed.raw.elements.find((item) => item.id === "tela").rect.x, 24);
  assert.match(fixed.fixes[0], /\+64 px na horizontal/);
  // Direções opostas no mesmo elemento: fica para o editor.
  const conflict = deterministicLayoutFix(spec, [
    { code: "MUST_SHOW_OFF_CANVAS", element: "tela", shift: { dx: 64, dy: 0 }, message: "a" },
    { code: "MUST_SHOW_OFF_CANVAS", element: "tela", shift: { dx: -30, dy: 0 }, message: "b" }]);
  assert.equal(conflict, undefined);
  assert.match(read("src/application/creative-engine/layout-spec.ts"), /code: "MUST_SHOW_OFF_CANVAS", element: item\.id, blocking: true, \.\.\.\(shift \? \{ shift \} : \{\}\)/);
});

test("inventário: preço vigente não ocupa o lugar das restrições; vai ao Diretor só em pauta de preço", async () => {
  const vorix = JSON.parse(await readFile("config/brand-knowledge/vorix-works.json", "utf8"));
  const crm = knowledgeForIdea(vorix, "O CRM já faz parte de Conversas Conheça atendimento, oportunidades, tarefas e propostas no módulo Conversas.");
  assert.equal(crm.prices.length, 0);
  assert.ok(crm.restrictions.length >= 10, "as regras reais entram (antes: 6, quase todas preço)");
  assert.ok(crm.restrictions.every((text) => !/R\$ ?\d/.test(text)), "nenhuma tabela de preço como restrição");
  assert.ok(crm.restrictions.some((text) => /dados demonstrativos/.test(text)));
  assert.ok(crm.restrictions.some((text) => /caixa alta/.test(text)));
  assert.doesNotMatch(knowledgeLines(crm).join(" "), /PREÇOS VIGENTES/);
  const price = knowledgeForIdea(vorix, "Planos do Conversas a partir de R$ 149 por mês");
  assert.ok(price.prices.some((text) => /Start R\$ 149/.test(text)));
  assert.match(knowledgeLines(price).join(" "), /PREÇOS VIGENTES/);
  for (const brand of ["cmkv-wears", "rumo-ao-altar", "vorix-works", "preco-baixo-club"]) {
    const data = JSON.parse(await readFile(`config/brand-knowledge/${brand}.json`, "utf8"));
    assert.ok(data.items.filter((item) => item.category === "restricao").every((item) => !/^(Preço de tabela|Preços promocionais|Planos do Conversas \(valores|Adicionais do Conversas:|Meetings: gravações a partir)/.test(item.text)), brand);
  }
});

test("pesquisa: a mesma pauta não é pesquisada de novo em 24 h (nem depois de vazia ou falha); limite da conta bloqueia a empresa", async () => {
  const root = await mkdtemp(join(tmpdir(), "pesquisa-"));
  const now = Date.parse("2026-12-06T16:26:00Z");
  assert.equal(await researchSkipReason("workspace-aaaa", "idea-1", { root, now }), undefined);
  await recordResearchAttempt("workspace-aaaa", "idea-1", { outcome: "vazio", facts: 0 }, { root, now });
  assert.match(await researchSkipReason("workspace-aaaa", "idea-1", { root, now: now + 23 * 3600000 }), /já foi pesquisada às 16:26Z \(vazio, 0 fato/);
  assert.equal(await researchSkipReason("workspace-aaaa", "idea-1", { root, now: now + 25 * 3600000 }), undefined);
  assert.equal(await researchSkipReason("workspace-aaaa", "idea-2", { root, now }), undefined, "outra pauta pesquisa");
  await recordResearchAttempt("workspace-aaaa", "idea-3", { outcome: "falha", detail: "You've hit your weekly limit · resets Dec 7" }, { root, now });
  assert.match(await researchSkipReason("workspace-aaaa", "idea-9", { root, now: now + 3600000 }), /limite da conta de pesquisa em vigor/);
  const schedule = read("scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /const research = wantsResearch && !researchSkip \? await researchFacts\(/);
  assert.match(schedule, /if \(wantsResearch && !researchSkip && !homolog\) await recordResearchAttempt\(/);
});

test("tentativa repetida: mesma reprovação depois da mesma correção para sem gerar de novo", async () => {
  const archetypes = Object.fromEntries(COMPOSITION_ARCHETYPES.map((item) => [item.id, { operation: item.operation, mode: item.mode }]));
  const planned = { spec: { mode: "software", subject: { kind: "feature", key: "x" }, requiredReferences: [], blockers: [], composition: { archetype: "software_scene", alternatives: [], fallback: "device_laptop" } },
    transmitted: [{ id: "cap", role: "software_capture" }], screen: { headline: "Título" }, instruction: "cena" };
  let generations = 0;
  const result = await produceScreen({ planned, brand: {}, assets: { cap: { data: "eA==", devicePixelRatio: 1 } }, history: [], archetypes, maxAttempts: 4,
    render: async () => ({ image: "eA==", quality: {}, gate: { approved: false, failures: [{ code: "INVENTED_DATA", message: "gráfico inventado" }] }, revision: { action: "regenerate_scene_with_correction", correction: "sem gráfico" }, evidence: {} }),
    generateAi: async () => { generations += 1; return { base: "eA==", layout: "top", protectedAreas: [] }; } });
  assert.equal(result.ok, false);
  assert.equal(result.repeatedFailure, true);
  assert.equal(generations, 2, "1ª geração + 1 correção; a 3ª e a 4ª não acontecem");
  assert.match(result.reason, /Reprovação repetida depois da mesma correção \(INVENTED_DATA\)/);
});

test("cota descoberta é gravada na hora; logo: assinatura completa antes do símbolo sozinho", () => {
  const schedule = read("scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /function noteQuota\(text\) \{\n\s+if \(codexQuota\) return;\n\s+codexQuota = quotaMessage\(text\);\n(\s+\/\/[^\n]*\n)?\s+if \(codexQuota && !relay && !probeImage && !API_MODE\) recordQuotaExhausted\(QUOTA_FILE, codexQuota, \{\}\)/);
  assert.doesNotMatch(schedule, /codexQuota \?\?= quotaMessage/);
  assert.match(read("scripts/editorial/codex-social-render.mjs"), /\+ Number\(entry\.logo\.variant !== "SYMBOL"\) \* 4/);
});

test("auditoria: a decisão do Diretor nomeia o provedor real (o enum \"codex\" não aparece como provedor no relay)", () => {
  const schedule = read("scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /const directionDecisionLabel = \(decision\) => decision === "codex" \? `escolha da IA \(\$\{AI_ENGINE\}\) mantida`/);
  assert.match(schedule, / · \$\{directionDecisionLabel\(direction\.direction\.decision\)\}/);
  assert.doesNotMatch(schedule, / · \$\{direction\.direction\.decision\}/);
});
