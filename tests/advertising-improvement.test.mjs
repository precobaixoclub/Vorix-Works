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

// ── G4 (D8/D9): a tela como demonstração; fotos da captura protegidas; revisão recebe o trecho real ─────────────────────
const sharpLib = (await import("sharp")).default;
const L = await import("../dist/application/creative-engine/layout-spec.js");
const { imageRegions } = await import("../scripts/editorial/art-studio/imgtool.mjs");
const { essentialOnCapture } = await import("../scripts/editorial/screen-fit.mjs");
const HISTORIA = JSON.parse(readFileSync(new URL("./fixtures/screen-fit/captura-ra-historia.json", import.meta.url), "utf8"));
// Foto da captura da história medida por imageRegions na captura real (x 0,02–0,485; y 0–0,872 da página 2560×1600).
const PHOTO = { x: 51, y: 0, w: 1190, h: 1395 };
const VIEWPORT_040C = { w: 886, h: 594 }; // tela planejada pelo Diretor na RA-040c (box 0,82 × 0,44 do quadro)
const CROP_040C = { x: 0.28, y: 0.05, w: 0.7, h: 0.75 };
const ESSENTIAL_040C = ["O acaso nos apresentou. A vida fez o resto.", "Nos conhecemos na faculdade em 2018, entre trabalhos"];
const partsPhoto = (crop) => !(crop.x >= PHOTO.x + PHOTO.w || crop.x + crop.w <= PHOTO.x) && !(crop.x <= PHOTO.x && crop.x + crop.w >= PHOTO.x + PHOTO.w);
const plan040c = (extra = {}, texts = ESSENTIAL_040C) => L.planScreenInsert({ capture: HISTORIA.capture, viewport: VIEWPORT_040C, region: CROP_040C, essential: essentialOnCapture(texts, HISTORIA.words), words: HISTORIA.words, elements: HISTORIA.elements, ...extra });

test("G4 imageRegions: acha a foto e ignora texto, fundo liso e card de cor lisa", async () => {
  const W = 800, H = 500;
  const data = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
    const p = (y * W + x) * 3;
    let c = [250, 245, 240];
    if (x >= 40 && x < 340 && y >= 40 && y < 340) { const t = (x - 40) / 300, u = (y - 40) / 300; c = [Math.round(60 + 150 * t + 30 * Math.sin(y / 7)), Math.round(40 + 120 * u + 25 * Math.cos(x / 9)), Math.round(90 + 60 * Math.sin((x + y) / 13))]; }
    else if (x >= 420 && x < 760 && y >= 60 && y < 300 && (y % 24) < 9 && (x % 11) < 7) c = [40, 40, 40];
    else if (x >= 420 && x < 700 && y >= 360 && y < 460) c = [180, 80, 110];
    data[p] = c[0]; data[p + 1] = c[1]; data[p + 2] = c[2];
  }
  const found = imageRegions(data, W, H);
  assert.equal(found.length, 1, JSON.stringify(found));
  assert.ok(Math.abs(found[0].x - 40) <= 8 && Math.abs(found[0].y - 40) <= 8 && Math.abs(found[0].w - 300) <= 16 && Math.abs(found[0].h - 300) <= 16, JSON.stringify(found[0]));
});

test("G4 planejador (captura real da RA-040c): sem fotos o trecho partia a foto do casal; com fotos, não parte; sem finalidade nada muda", () => {
  const before = plan040c();
  assert.equal(before.ok, true);
  assert.equal(partsPhoto(before.crop), true, "o trecho de 09/12 passava pelo rosto do noivo");
  assert.deepEqual(plan040c({ purpose: undefined, images: [] }), before, "sem fotos nem finalidade = o comportamento de antes");
  const protectedPlan = plan040c({ images: [PHOTO] });
  assert.equal(protectedPlan.ok, true, protectedPlan.reason);
  assert.equal(partsPhoto(protectedPlan.crop), false, JSON.stringify(protectedPlan.crop));
  // Foto de fundo (página inteira) não vira restrição de corte.
  assert.deepEqual(plan040c({ images: [{ x: 0, y: 0, w: HISTORIA.capture.width, h: HISTORIA.capture.height }] }).crop, before.crop);
});

test("G4 demonstração: essencial curto de relance pede tela bem menor do gerador que a leitura do parágrafo; a régua do essencial é a mesma", () => {
  const proof = plan040c({ images: [PHOTO] });
  const demo = plan040c({ images: [PHOTO], purpose: "demonstracao" }, [ESSENTIAL_040C[0]]);
  assert.equal(demo.ok, true, demo.reason);
  assert.equal(demo.fullyLegible, false, "o texto secundário fica como demonstração");
  assert.ok(demo.essentialTextPx >= L.MIN_INTERFACE_TEXT_PX, `essencial ${demo.essentialTextPx}`);
  assert.ok(demo.minViewportWidth < proof.minViewportWidth * 0.6, `${demo.minViewportWidth} × ${proof.minViewportWidth}`);
  assert.equal(partsPhoto(demo.crop), false);
});

test("G4 revisão da arte pronta recebe o trecho real da tela (as capturas chegam em base64)", async () => {
  const { renderFinishedArt } = await import("../scripts/editorial/codex-social-render.mjs");
  const art = (await sharpLib({ create: { width: 1080, height: 1350, channels: 3, background: "#f4efe9" } }).png().toBuffer()).toString("base64");
  const capture = (await sharpLib({ create: { width: 800, height: 500, channels: 3, background: "#ffffff" } }).png().toBuffer()).toString("base64");
  const result = await renderFinishedArt({ finishedArt: { image: art, operation: "ai_generation", archetype: "peca_completa_ia", screens: [{ captureId: "S1", rect: { x: 140, y: 300, w: 800, h: 500 }, scale: 1, sourceRegion: { x: 0, y: 0, w: 400, h: 250 } }], logo: { ok: true }, text: {} },
    captures: { S1: { data: capture, key: "S1" } } });
  assert.ok(result.capturePreview, "sem o trecho, a revisão julgava a tela sem o original");
});

test("G4 Diretor: finalidade da tela no esquema da peça completa e na instrução (intenção comercial, não palavra da pauta)", async () => {
  const { fullAdDirectorSchema, fullAdDirectorLines } = await import("../scripts/editorial/design-studio.mjs");
  const insert = fullAdDirectorSchema.properties.screen_insert;
  assert.ok(insert.required.includes("purpose"));
  assert.deepEqual(insert.properties.purpose.enum, ["demonstracao", "prova"]);
  const lines = fullAdDirectorLines({ captures: ["S1"], products: [] }).join("\n");
  assert.match(lines, /purpose = a FINALIDADE da tela nesta peça, pela intenção comercial/);
  assert.match(lines, /na demonstração, uma prova curta de relance .*nunca um parágrafo/);
});

test("G4 D10 (preparado, desligado): a referência da tela só entra com a chave e mantém a tela apagada", async () => {
  const { fullAdImageRequest, SCREEN_REFERENCE_LINE } = await import("../scripts/editorial/design-studio.mjs");
  const base = { direction: "Mesa de café com notebook.", copy: { headline: "Título" }, brandName: "Marca", logoCorner: "bottom_right", screenInsert: { use: true, box: { x: 0.1, y: 0.3, w: 0.6, h: 0.35 } } };
  assert.equal(fullAdImageRequest(base).prompt.includes(SCREEN_REFERENCE_LINE), false);
  const on = fullAdImageRequest({ ...base, screenReference: true }).prompt;
  assert.ok(on.includes(SCREEN_REFERENCE_LINE));
  assert.match(on, /APAGADA/);
  assert.match(SCREEN_REFERENCE_LINE, /NÃO desenhe esse conteúdo/);
  assert.equal(readFileSync(new URL("../scripts/editorial/codex-social-schedule.mjs", import.meta.url), "utf8").includes('process.env.VORIX_SCREEN_REFERENCE === "on"'), true, "só liga por chave explícita");
});

// ── G5 (D7): logo planejado pelo Diretor (peso e tom do fundo), comportamento comprovado sem os campos ─────────────────
test("G5 logo: sem os campos = pedido e aplicação de antes (230 px, sem tom); com eles, peso e fundo no pedido e na aplicação", async () => {
  const D = await import("../scripts/editorial/design-studio.mjs");
  const base = { direction: "Cena.", copy: { headline: "T" }, brandName: "M", logoCorner: "bottom_right" };
  const line = (extra) => D.fullAdImageRequest({ ...base, ...extra }).prompt.split("\n").find((item) => item.startsWith("- LOGO"));
  assert.equal(line({}), "- LOGO: não desenhe logotipo, marca nem assinatura; deixe o canto inferior direito limpo e calmo (cerca de um quarto da largura) — o logo oficial é aplicado depois.");
  assert.match(line({ logoPresence: "destaque", logoGround: "escuro" }), /fundo ESCURO e uniforme \(cerca de um terço da largura\)/);
  assert.equal(line({ logoPresence: "padrao", logoGround: "livre" }), line({}), "padrão + livre = o pedido de antes");
  const inventory = { logos: [{ file: "logo.png", variant: "PRIMARY", backgrounds: ["LIGHT"] }], captures: [], products: [] };
  const ops = (answer) => D.fullAdOps({ raw: "r.png", answer: { logo_corner: "bottom_right", screen_insert: { use: false }, ...answer }, inventory, kitPublic: "kit/public", out: "o", frame: { mode: "resize" }, logo: { auto: true } }).ops.find((op) => op.op === "logo");
  assert.equal(ops({}).width, 230);
  assert.equal(ops({ logo_presence: "discreta" }).width, 190);
  assert.equal(ops({ logo_presence: "destaque" }).width, 280);
  assert.equal(ops({}).placement, "auto", "o lugar continua medido na imagem pronta");
  for (const schema of [D.fullAdSchema, D.fullAdDirectorSchema]) {
    assert.ok(schema.required.includes("logo_presence") && schema.required.includes("logo_ground"));
    assert.deepEqual(schema.properties.logo_ground.enum, ["claro", "escuro", "livre"]);
  }
  assert.match(D.fullAdDirectorLines({}).join("\n"), /logo_presence = o peso do logo na composição/);
});
