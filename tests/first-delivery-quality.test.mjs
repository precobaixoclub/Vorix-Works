// QUALIDADE DA PRIMEIRA ENTREGA (08/12/2026, avaliação da PBC-023: arte 6,8). Causas medidas nas 5 produções reais de
// 07/12: 4 de 5 em "tela/produto com anotação" por texto do pedido (clareza como desempate, "material real vem antes",
// "ampliado, anotado"), memória lida de forma restritiva, referências que pressupunham foto gerada e apoio sempre escrito.
// Tudo aqui é determinístico (sem IA).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildCreativeMemory, feedbackEventsFromRows, memoryGuidance, FAILURE_KIND } from "../dist/application/creative-engine/creative-memory.js";
import { conceptScore, creativeBriefLines, materialInventory, selectCreativeDirection } from "../dist/application/creative-engine/creative-director.js";
import { expertiseFor } from "../dist/application/creative-engine/creative-expertise.js";
import { artDirectionLines } from "../dist/application/creative-engine/layout-spec.js";
import { copyBriefLines } from "../dist/application/creative-engine/advertising-copy.js";
import { FEEDBACK_CATEGORIES } from "../dist/application/creative-engine/feedback-interpretation.js";

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const NOW = new Date("2026-12-08T12:00:00Z");

test("memória: toda categoria tem tipo de falha; a lição diz o tipo e não manda 'mostrar o produto real' na dúvida", () => {
  for (const category of FEEDBACK_CATEGORIES) assert.ok(FAILURE_KIND[category], `${category} sem tipo de falha`);
  const ev = (id, reason, day) => ({ workspaceId: "pbc", publicationId: id, ideaId: `idea-${id}`, decision: "reject", reason, at: `2026-12-0${day}T15:00:00Z`, format: "single_image", archetypes: ["designer_programatico"], productCodes: [] });
  // Motivos reais do Preço Baixo Club (memória de 08/12/2026).
  const memory = buildCreativeMemory([
    ev("a", "não tem nenhuma imagem ou algo do tipo, ficou uma imagem vazia com um texto no canto… preciso de algo mais tec", 1),
    ev("b", "das 5 imagens ainda ficou 3 vazias com um texto no canto.. seja mais criativo", 2),
    ev("c", "não entendi a imagem usada na arte, não têm referência ao texto", 3),
    ev("d", "não ficou bom, era para parecer dinheiro na imagem? Porque nao tem algo na tela do celular?", 4),
  ], { workspaceId: "pbc", now: NOW });
  const lines = memoryGuidance(memory, "image", { mode: "software" }).join("\n");
  assert.match(lines, /\[falha de composição — corrija a montagem, a linguagem continua válida\] A peça precisa de imagem com propósito/);
  assert.match(lines, /\[falha de conceito[^\]]*\] Clareza:[^\n]*o defeito é a imagem que precisa ser decifrada, não a linguagem/);
  assert.doesNotMatch(lines, /na dúvida, mostre o produto/);
  assert.doesNotMatch(lines, /Toda tela precisa de uma imagem com assunto visível ocupando a cena/);
});

test("memória: 'tela vazia' ensina aparelho com a tela real dentro, não 'material real primeiro'", () => {
  const memory = buildCreativeMemory([
    { workspaceId: "w", publicationId: "p1", ideaId: "i1", decision: "reject", reason: "o celular está com a tela vazia, sem nada na tela", at: "2026-12-05T15:00:00Z", format: "single_image", archetypes: ["device_phone"], productCodes: [] },
  ], { workspaceId: "w", now: NOW });
  assert.equal(memory.planRules.noEmptyDevices, true);
  assert.equal(memory.planRules.preferRealMaterial, false);
});

test("memória: imagem vazia ou tela vazia NÃO contestam um acerto de linguagem; conceito confuso continua contestando", () => {
  const row = (id, decision, day, reason) => ({ workspace_id: "w", publication_id: id, decision, decided_at: `2026-12-0${day}T15:00:00Z`, reason,
    payload: { editorialIdeaId: `idea-${id}`, creative: { archetypes: ["designer_programatico"], mode: "conceptual", direction: { name: id, language: "Tipografia manifesto" } } } });
  const execution = buildCreativeMemory(feedbackEventsFromRows([row("a", "approve", 1), row("b", "reject", 2, "ficou uma imagem vazia com um texto no canto"), row("c", "reject", 3, "o celular está com a tela vazia")]), { workspaceId: "w", now: NOW });
  const typo = execution.positives.find((item) => /tipografia/i.test(item.language));
  assert.notEqual(typo.status, "contested", "defeito de execução não derruba a linguagem");
  assert.equal(typo.rejectionsSince, undefined);
  const concept = buildCreativeMemory(feedbackEventsFromRows([row("a", "approve", 1), row("b", "reject", 2, "não entendi a imagem"), row("c", "reject", 3, "de novo não entendi a imagem")]), { workspaceId: "w", now: NOW });
  assert.equal(concept.positives.find((item) => /tipografia/i.test(item.language)).status, "contested");
});

test("escolha do conceito: clareza e viabilidade são piso — o literal com 5 não vence o mais forte com 4", () => {
  const base = { id: "A", name: "x", language: "y", idea: "z", hook: "", story: "", reveal: "", closing: "", visualDevice: "", resources: [], usesRealisticFootage: false, brandFit: 4 };
  const literal = { ...base, impact: 4, originality: 3, feasibility: 5, clarity: 5 };
  const bold = { ...base, impact: 5, originality: 5, feasibility: 4, clarity: 4 };
  assert.equal(conceptScore({ ...literal, clarity: 5, feasibility: 5 }), conceptScore({ ...literal, clarity: 4, feasibility: 4 }), "acima de 4 não soma");
  assert.ok(conceptScore(bold) > conceptScore(literal));
  // O Diretor escolheu o ousado: a fórmula não o troca pelo literal.
  const raw = { concepts: [{ ...literal, id: "A", name: "Demonstração anotada", idea: "tela com fio" }, { ...bold, id: "B", name: "Cartaz tipográfico", idea: "frase como imagem" }, { ...base, id: "C", name: "Outro", idea: "c", impact: 3, originality: 3, feasibility: 4, clarity: 4 }], chosen: "B" };
  const direction = selectCreativeDirection(raw, { inventory: { footage: false } });
  assert.equal(direction.concept.id, "B");
  assert.equal(direction.decision, "codex");
  // Piso continua: clareza 2 é descartada.
  const unclear = selectCreativeDirection({ concepts: [{ ...bold, id: "A", name: "Enigma", idea: "e", clarity: 2 }, { ...literal, id: "B", name: "Claro", idea: "c" }], chosen: "A" }, { inventory: { footage: false } });
  assert.equal(unclear.concept.id, "B");
});

test("pedido ao Diretor: clareza é piso, material real é prova de função, repertório sem foto aberto, alternativas reais", () => {
  const inventory = materialInventory({ medium: "image", screens: 2, logo: true, conceptImages: false });
  const text = creativeBriefLines({ medium: "image", brand: { name: "Marca" }, idea: { title: "Pauta", keyMessage: "Mensagem" }, lessons: ["[falha de composição — corrija a montagem, a linguagem continua válida] A peça precisa de imagem com propósito"], briefing: { intent: "vender", required: [], preferences: [], suggestions: [], free: [], requestedLanguages: [] }, inventory }).join("\n");
  assert.match(text, /CLAREZA É PISO, NÃO DESEMPATE/);
  assert.doesNotMatch(text, /Produto, tela ou foto REAL que prova a mensagem vem antes de cena inventada/);
  assert.match(text, /vence o de mais impacto, interesse e benefício comercial — não o mais literal/);
  assert.match(text, /candidato real à escolha/);
  assert.match(text, /"tela com anotação apontando o detalhe"/);
  assert.match(text, /tipografia como imagem/);
  assert.match(text, /o tipo indicado diz o que corrigir: falha de execução ou de composição se corrige na execução, sem abandonar a linguagem/);
  const software = expertiseFor({ businessKind: "software", mode: "conceptual" }).join("\n");
  assert.match(software, /a tela verdadeira prova FUNÇÃO.*ela pode ser coadjuvante ou ficar fora/);
  assert.match(software, /símbolo de relação óbvia ou tipografia/);
  assert.doesNotMatch(software, /\(pessoa, lugar, momento\)/, "sem foto gerada, 'pessoa e lugar' era inviável");
  const art = artDirectionLines().join("\n");
  assert.match(art, /Anotação com fio é um recurso entre vários, não a fórmula/);
  assert.match(art, /Menos blocos, mais força/);
});

test("texto da peça: apoio só quando acrescenta; designer pode integrar os blocos sem mudar as palavras", async () => {
  const copy = copyBriefLines({ slides: 1, keyMessage: "m" }).join("\n");
  assert.match(copy, /support = linha de apoio OPCIONAL/);
  assert.match(copy, /quando título e imagem bastam, ""/);
  const { designPackage } = await import("../scripts/editorial/design-studio.mjs");
  const pkg = designPackage({ contractText: "c", copy: { headline: "Título", support: "", cta: "Veja na bio" } });
  assert.match(pkg, /NÃO precisam virar blocos separados empilhados/);
  assert.match(pkg, /desde que cada palavra apareça legível/);
  assert.doesNotMatch(pkg, /apoio ""/, "apoio vazio não aparece como texto obrigatório");
});

test("referências: sem foto gerada, princípio que depende dela não vai; rodízio por pauta, sem pesquisa", async () => {
  const { loadCreativeReferences, referenceLines } = await import("../scripts/editorial/creative-references.mjs");
  const references = await loadCreativeReferences(`${root}config/creative-references/index.json`);
  const principles = references.filter((item) => item.kind === "principle");
  assert.ok(principles.length >= 8);
  for (const item of principles) {
    assert.equal(item.authorized, true);
    assert.match(item.evaluation, /NÃO é aprovação humana de produção/);
    assert.ok(item.doNotCopy, `${item.id}: diz o que não copiar`);
  }
  const noPhoto = referenceLines(references, { mode: "software", imageGeneration: false, seed: "edi-1" }).join("\n");
  assert.doesNotMatch(noPhoto, /Gancho humano antes do produto|foto do objeto do pedido|Aparelho físico em perspectiva numa foto gerada/);
  const withPhoto = referenceLines(references, { mode: "software", seed: "edi-1" }).join("\n");
  assert.match(withPhoto, /Aparelho físico em perspectiva/);
  const seen = new Set();
  for (const seed of ["edi-1", "edi-2", "edi-3", "edi-4", "edi-5", "edi-6"]) {
    const line = referenceLines(references, { mode: "software", imageGeneration: false, seed })[0];
    assert.equal(line, referenceLines(references, { mode: "software", imageGeneration: false, seed })[0], "determinístico");
    assert.equal((line.match(/ \| /g) ?? []).length, 2, "3 princípios");
    seen.add(line);
  }
  assert.ok(seen.size >= 3, "pautas diferentes veem princípios diferentes");
  const schedule = readFileSync(`${root}scripts/editorial/codex-social-schedule.mjs`, "utf8");
  assert.ok(schedule.includes("{ mode: plan.mode, imageGeneration: providerCaps.imageGeneration, seed: idea.id, compositor: !fullAdExclusive(process.env, providerCaps) }"), "o piloto passa a capacidade do provedor e a pauta");
});

test("estratégia do designer e limite sem foto: repertório em código explícito, sem empurrar para demonstração", async () => {
  const { STRATEGIES } = await import("../scripts/editorial/creative-strategies.mjs");
  assert.match(STRATEGIES.designer_programatico.strengths, /ilustração vetorial, símbolos e objetos simples, tipografia como imagem/);
  const { NO_PHOTO_LINE } = await import("../scripts/editorial/ai-relay.mjs");
  assert.match(NO_PHOTO_LINE, /Sem foto gerada não significa peça de demonstração/);
});
