// MELHORIA PUBLICITÁRIA (09/12/2026) — correções gerais com as peças reais como prova: o que já funcionava na CMKV-030b e na
// PBC-036c continua igual; o que o RA-NOVA-2026-040/040c perdia (texto verificado descartado, decisões apagadas do pedido)
// passa a ser preservado, sem afrouxar o que é barrado.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanImageDirection, declaredTexts, requestTextConsistency, withoutUndeclaredClauses } from "../scripts/editorial/design-studio.mjs";

const REAL = JSON.parse(readFileSync(new URL("./fixtures/melhoria-publicitaria/direcoes-reais.json", import.meta.url), "utf8"));
const clean = (item) => cleanImageDirection(item.direction, { declared: declaredTexts(item.copy).map((entry) => entry.text), mentions: ["Rumo ao Altar", "CMKV Wears"], reproduces: false });

test("D2 limpeza cirúrgica (RA-040): sai a sub-frase do apoio descartado; fica a posição do aviso declarado", () => {
  const result = clean(REAL["RA-040"]);
  assert.doesNotMatch(result.text, /Montem o site/);
  assert.match(result.text, /Near the phone, a very small discreet caption in taupe: "Casal fictício de demonstração"/);
  assert.deepEqual(result.undeclared.map((item) => item.quote.slice(0, 13)), ["Montem o site"]);
  assert.equal(result.normalized.length, 1);
});

test("D2 limpeza cirúrgica (RA-040c): sai o apoio descartado e a tipografia dele; fica a chamada aprovada com o estilo", () => {
  const result = clean(REAL["RA-040c"]);
  assert.doesNotMatch(result.text, /Monte o site de graça|letra serifada pequena/);
  assert.match(result.text, /a chamada "Veja como fica no link da bio" em pequeno rótulo de bordas arredondadas rosewood com texto creme\./);
});

test("D2: o pedido limpo continua consistente (nenhum texto não declarado chega ao gerador)", () => {
  for (const id of ["RA-040", "RA-040c", "CMKV-030b"]) {
    const item = REAL[id];
    const result = clean(item);
    const texts = declaredTexts(item.copy);
    const prompt = `${result.text}\n\nREQUISITOS FIXOS DA PEÇA:\n- TEXTO NA IMAGEM: ${texts.map((entry) => `${entry.role} "${entry.text}"`).join("; ")}.`;
    const check = requestTextConsistency(prompt, { copy: item.copy, mentions: ["Rumo ao Altar", "CMKV Wears"] });
    assert.equal(check.ok, true, `${id}: ${check.problems.join("; ")}`);
  }
});

test("D2: frase que SÓ pede texto não declarado sai inteira, como antes (CMKV-030b 'COLEÇÃO 01')", () => {
  const result = clean(REAL["CMKV-030b"]);
  assert.ok(result.removed.length >= 2);
  assert.equal(result.normalized.length, 0);
  assert.doesNotMatch(result.text, /COLEÇÃO 01|Coleção 01/);
  assert.equal(withoutUndeclaredClauses(`Um selo "EDIÇÃO 02" no canto, em letras douradas.`, [{ quote: "EDIÇÃO 02" }], ["Sua marca."]), undefined);
});

test("D2: oração com texto aprovado e não declarado juntos — sai só a não declarada, sem sobrar aspas dela", () => {
  const out = withoutUndeclaredClauses(`No topo o título "Sua marca." em branco, e um selo "NOVO" em dourado ao lado.`, [{ quote: "NOVO" }], ["Sua marca."]);
  assert.equal(out, `No topo o título "Sua marca." em branco.`);
});

test("D3 composição na escolha do conceito: só imagem (vídeo intocado), sem contagem de elementos; nota antiga igual", async () => {
  const D = await import("../dist/application/creative-engine/creative-director.js");
  assert.ok(!D.creativeDirectionSchema.properties.concepts.items.required.includes("composition"), "o Diretor de vídeo não muda");
  for (const schema of [D.imageDirectionSchema, D.imageDirectionCtaSchema, D.imageLayoutDirectionSchema, D.imageLayoutDirectionCtaSchema]) {
    assert.ok(schema.properties.concepts.items.required.includes("composition"));
    assert.deepEqual(schema.properties.concepts.items.properties.composition, { type: "integer", minimum: 1, maximum: 5 });
  }
  assert.doesNotMatch(D.COMPOSITION_LINE, /no máximo \d|até \d+ (?:elementos|objetos)/, "princípio de leitura, não limite");
  // Respostas gravadas (sem a nota): a nota do conceito não muda.
  const old = { impact: 4, interest: 4, perceivedBenefit: 5, originality: 3, finish: 4, brandFit: 5, action: 4, feasibility: 5, clarity: 5 };
  assert.equal(D.conceptScore(old), 4.14);
  // Com a nota: 85% dos sete critérios + 15% da composição.
  assert.equal(D.conceptScore({ ...old, composition: 5 }), Math.round((0.85 * 4.14 + 0.15 * 5) * 100) / 100);
  // Piso: composição ≤ 2 descarta como a clareza.
  const concept = (id, composition) => ({ id, name: `C${id}`, language: "fotografia editorial", idea: `ideia ${id}`, hook: "h", story: "s", reveal: "r", closing: "c", visualDevice: "v", resources: [], usesRealisticFootage: false, ...old, composition, verdict: "v" });
  const picked = D.selectCreativeDirection({ concepts: [concept("A", 2), concept("B", 4), { ...concept("C", 4), impact: 3 }], chosen: "A", rationale: "r" }, { inventory: { footage: false } });
  assert.equal(picked.concept.id, "B");
  assert.equal(picked.decision, "override");
  assert.match(picked.alternatives.find((item) => item.id === "A")?.rejected ?? "", /composição sem foco/);
});

test("D4 memória aprende com o EXCESSO (não só com a ausência); cor carregada continua sendo cor", async () => {
  const { interpretRejection } = await import("../dist/application/creative-engine/feedback-interpretation.js");
  assert.deepEqual(interpretRejection("a arte ficou muito poluída, nada se destaca").categories, ["excesso_visual"]);
  const lost = interpretRejection("tem informação demais e o produto ficou perdido no meio");
  assert.deepEqual(lost.categories, ["excesso_visual", "produto"]);
  assert.equal(lost.changes.product, false, "produto perdido na cena = apresentação, não troca de produto");
  assert.deepEqual(interpretRejection("as cores ficaram muito carregadas").categories, ["cores"]);
  assert.deepEqual(interpretRejection("a imagem ficou vazia").categories, ["imagem_vazia"]);
});

// ── G3 (D5/D6): revisão com duas perspectivas ───────────────────────────────────────────────────────────────────────────
const reviewPrompt = await import("../scripts/editorial/scene-review-prompt.mjs");
const { consumerScores, sceneReviewV2, CONSUMER_CRITERIA } = await import("../scripts/editorial/creative-pipeline.mjs");
const { approvalDimensions, CONSUMER_MINIMUM } = await import("../scripts/editorial/creative-strategies.mjs");
const { claudeArgs } = await import("../scripts/editorial/claude-ask.mjs");
const REVIEWS = JSON.parse(readFileSync(new URL("./fixtures/melhoria-publicitaria/revisoes-reavaliacao-g3.json", import.meta.url), "utf8"));
const promptInput = { contract: { objective: "vender", concept: { title: "Ideia" }, copy: { headline: "Título" } }, fullAd: { text: true }, captionLines: ["captionChoice: \"original\"."] };

test("G3 prompt: as duas perspectivas, a pergunta do consumidor e o verdict entram uma vez; o texto antigo sai", () => {
  const text = reviewPrompt.sceneReviewPrompt(promptInput);
  for (const piece of [reviewPrompt.REVIEW_OPENING, reviewPrompt.REVIEW_CONSUMER, reviewPrompt.REVIEW_VERDICT, reviewPrompt.REVIEW_SEVERITY]) assert.equal(text.split(piece).length, 2);
  for (const change of reviewPrompt.REVIEW_PROMPT_CHANGES.filter((item) => item.from)) assert.equal(text.includes(change.from), false);
  for (const key of Object.keys(CONSUMER_CRITERIA)) assert.match(reviewPrompt.REVIEW_CONSUMER, new RegExp(`- ${key}:`));
  assert.doesNotMatch(reviewPrompt.REVIEW_CONSUMER, /\b(máximo|no máximo|até \d)/i, "sem contagem arbitrária");
});

test("G3 prompt gravado → novo: desfazer as mudanças e reaplicar devolve exatamente o prompt novo; trecho ausente falha", () => {
  const current = reviewPrompt.sceneReviewPrompt(promptInput);
  let old = current;
  for (const change of [...reviewPrompt.REVIEW_PROMPT_CHANGES].reverse()) old = change.from ? old.replace(change.to, () => change.from) : old.replace(`\n${change.insert}`, "");
  assert.notEqual(old, current);
  assert.equal(reviewPrompt.upgradeRecordedReviewPrompt(old), current);
  assert.throws(() => reviewPrompt.upgradeRecordedReviewPrompt("prompt qualquer"), /não encontrado/);
});

test("G3 notas do consumidor (respostas reais da reavaliação): saem separadas da técnica e da arte, sem mudar o verdict", () => {
  const raw = REVIEWS["pbc036c-novo-padrao-1"];
  const consumer = consumerScores(raw);
  assert.equal(consumer.mean, 6.9);
  assert.deepEqual(Object.keys(consumer.scores), Object.keys(CONSUMER_CRITERIA));
  const review = sceneReviewV2(raw);
  assert.equal(review.verdict, "approve");
  assert.equal(review.consumer.mean, 6.9);
  assert.equal(review.mean, sceneReviewV2({ ...raw, consumer: undefined }).mean, "a média técnica não muda");
  assert.equal(consumerScores({ criteria: {} }), undefined);
});

test("G3 dimensão do consumidor: CMKV/PBC aprovadas seguem; RA-040 (produto 2, entendimento 4) é retido; item médio isolado não veta", () => {
  const dims = (raw) => approvalDimensions({ gate: { approved: true }, review: sceneReviewV2(raw), env: {} });
  for (const key of ["cmkv030b-novo-padrao-3", "cmkv030b-novo-padrao-4", "pbc036c-novo-padrao-1", "pbc036c-novo-padrao-2"]) {
    const result = dims(REVIEWS[key]);
    assert.equal(result.consumer.ok, true, key);
    assert.equal(result.consumer.measured, true);
  }
  const ra040 = approvalDimensions({ gate: { approved: true }, review: { verdict: "approve", consumer: consumerScores(REVIEWS["raa040-novo-padrao"]) }, env: {} });
  assert.equal(ra040.consumer.ok, false);
  assert.match(ra040.consumer.why, /compromete: entendimento 4, beneficio 4, produto 2/);
  const one = { ...REVIEWS["pbc036c-novo-padrao-1"].consumer, equilibrio: 3 };
  assert.equal(approvalDimensions({ review: { verdict: "approve", consumer: consumerScores({ consumer: one }) }, env: {} }).consumer.ok, true, "item que não decide a comunicação não veta");
  const weak = Object.fromEntries(Object.keys(CONSUMER_CRITERIA).map((key) => [key, 5]));
  assert.equal(approvalDimensions({ review: { verdict: "approve", consumer: consumerScores({ consumer: { ...weak, interesse: 4, acabamento: 4 } }) }, env: {} }).consumer.ok, false, `média < ${CONSUMER_MINIMUM}`);
  assert.equal(approvalDimensions({ review: { verdict: "approve" }, env: {} }).consumer.measured, false);
});

test("G3 nível de raciocínio: --effort só quando pedido e válido (padrão do CLI inalterado)", () => {
  const schema = { type: "object" };
  assert.equal(claudeArgs({ schema }).includes("--effort"), false);
  assert.deepEqual(claudeArgs({ schema, effort: "high", model: "sonnet" }).slice(-4), ["--effort", "high", "--model", "sonnet"]);
  assert.equal(claudeArgs({ schema, effort: "turbo" }).includes("--effort"), false);
});
