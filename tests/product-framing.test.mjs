import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { measureFraming, artQuad } from "../dist/infrastructure/media/creative/free-composition.js";
import { evaluateFidelityGate, framingFact } from "../dist/application/creative-engine/creative-fidelity-gate.js";

// ENQUADRAMENTO DO PRODUTO (06/12/2026, prova CMKV-030): tocar a borda não é defeito por si; cortar o produto é.
// Fotos sintéticas: fundo de estúdio uniforme + assunto (o "produto").
const studio = async ({ w = 800, h = 1000, subject }) => sharp({ create: { width: w, height: h, channels: 3, background: "#e8e8e8" } })
  .composite([{ input: await sharp({ create: { width: subject.w, height: subject.h, channels: 3, background: "#b0302a" } }).png().toBuffer(), left: subject.x, top: subject.y }]).jpeg().toBuffer();
// Foto como a caixa a recebe (sem moldura): a foto inteira ocupa a caixa, ponto (u,v) → caixa.
const placeWhole = (box) => (u, v) => ({ x: box.x + u * box.w, y: box.y + v * box.h });

test("produto isolado com sangria leve: medido, quase todo visível (enquadramento intencional)", async () => {
  const photo = await studio({ subject: { x: 100, y: 150, w: 600, h: 700 } });
  const box = { x: -60, y: 200, w: 800, h: 1000 }; // passa 60 px da borda esquerda — só fundo de estúdio sai
  const framing = await measureFraming(photo, artQuad(box), placeWhole(box));
  assert.equal(framing.bleeds, true);
  assert.deepEqual(framing.edges, ["left"]);
  assert.equal(framing.measured, true);
  assert.equal(framing.subjectCutInSource, false);
  assert.ok(framing.visibleShare >= 0.99, `assunto visível ${framing.visibleShare}`);
});

test("produto isolado cortado pela metade na borda: medido e reprovado (PRODUCT_CROPPED)", async () => {
  const photo = await studio({ subject: { x: 100, y: 150, w: 600, h: 700 } });
  const box = { x: -500, y: 200, w: 800, h: 1000 };
  const framing = await measureFraming(photo, artQuad(box), placeWhole(box));
  assert.ok(framing.visibleShare < 0.6 && framing.lostByEdge.left > 0.4, JSON.stringify(framing));
  const gate = evaluateFidelityGate(spec, { operation: "deterministic_composite", transmittedReferenceIds: ["p1"], product: { composited: true, coverage: 0.3, touchesEdge: true, framing } });
  assert.equal(gate.approved, false);
  assert.ok(gate.failures.some((item) => item.code === "PRODUCT_CROPPED" && /pela borda esquerda/.test(item.message)), JSON.stringify(gate.failures));
});

const spec = { mode: "physical_product", subject: { kind: "product", label: "camiseta" }, requiredReferences: [{ id: "p1", role: "product_photo" }], blockers: [] };

test("produto isolado com sangria leve: o Gate aprova e registra o fato medido (não reprova por tocar a borda)", async () => {
  const framing = { bleeds: true, edges: ["left"], measured: true, subjectCutInSource: false, visibleShare: 0.97, lostToFrame: 0, lostByEdge: { top: 0, right: 0, bottom: 0, left: 0.03 } };
  const gate = evaluateFidelityGate(spec, { operation: "deterministic_composite", transmittedReferenceIds: ["p1"], product: { composited: true, coverage: 0.3, touchesEdge: true, framing } });
  assert.equal(gate.approved, true, JSON.stringify(gate.failures));
  assert.ok(gate.passes.some((item) => /Enquadramento intencional preserva o produto — produto em destaque: sangra pela borda esquerda; 97% do assunto/.test(item)));
});

test("peça vestida por modelo (assunto encosta na borda da foto) sangrando: região do produto não separável → revisão visual decide", async () => {
  // Assunto do topo à base da foto, como a modelo cortada no queixo e nas pernas.
  const photo = await studio({ subject: { x: 200, y: 0, w: 400, h: 1000 } });
  const box = { x: 140, y: -60, w: 800, h: 1000 };
  const framing = await measureFraming(photo, artQuad(box), placeWhole(box));
  assert.equal(framing.measured, true);
  assert.equal(framing.subjectCutInSource, true);
  assert.deepEqual(framing.edges, ["top"]);
  assert.ok(framing.lostByEdge.top > 0.05 && framing.lostByEdge.top < 0.07, JSON.stringify(framing.lostByEdge));
  const evidence = { operation: "deterministic_composite", transmittedReferenceIds: ["p1"], product: { composited: true, coverage: 0.4, touchesEdge: true, framing } };
  // Sem revisão: NÃO aprova (nada é declarado correto sem saber onde está o produto).
  const pending = evaluateFidelityGate(spec, evidence);
  assert.deepEqual(pending.failures.map((item) => item.code), ["PRODUCT_FRAMING_UNVERIFIED"]);
  assert.match(pending.failures[0].message, /6% pela borda de cima.*não é separável da modelo/);
  // Revisão visual aprovou a peça: a sangria passa, registrada como decisão da revisão.
  const reviewed = evaluateFidelityGate(spec, { ...evidence, scene: { reviewRequired: true, review: { verdict: "approve" } } });
  assert.equal(reviewed.approved, true, JSON.stringify(reviewed.failures));
  assert.ok(reviewed.passes.some((item) => /Sangria confirmada pela revisão visual/.test(item)));
  // Revisão reprovou: os achados dela decidem (o corte indevido continua identificado).
  const rejected = evaluateFidelityGate(spec, { ...evidence, scene: { reviewRequired: true, review: { verdict: "reject", findings: [{ code: "VISUAL_DIRECTION_MISMATCH", message: "manga cortada" }] } } });
  assert.equal(rejected.approved, false);
  assert.deepEqual(rejected.failures.map((item) => item.code).sort(), ["PRODUCT_FRAMING_UNVERIFIED", "VISUAL_DIRECTION_MISMATCH"]);
});

test("fundo que não se separa (foto de cena): sem medida, sem segmentação inventada — sangria fica para a revisão", async () => {
  const noise = Buffer.alloc(400 * 500 * 3);
  for (let i = 0; i < noise.length; i += 1) noise[i] = (i * 2654435761) % 251;
  const photo = await sharp(noise, { raw: { width: 400, height: 500, channels: 3 } }).jpeg().toBuffer();
  const box = { x: -40, y: 100, w: 400, h: 500 };
  const framing = await measureFraming(photo, artQuad(box), placeWhole(box));
  assert.equal(framing.measured, false);
  assert.equal(framing.visibleShare, undefined);
  const gate = evaluateFidelityGate(spec, { operation: "deterministic_composite", transmittedReferenceIds: ["p1"], product: { composited: true, coverage: 0.3, touchesEdge: true, framing } });
  assert.deepEqual(gate.failures.map((item) => item.code), ["PRODUCT_FRAMING_UNVERIFIED"]);
  assert.match(gate.failures[0].message, /não separável do fundo/);
});

test("produtos laterais também são conferidos (não só o destaque); sem medida de enquadramento vale a regra antiga", () => {
  const ok = { bleeds: false, edges: [], measured: true, subjectCutInSource: false, visibleShare: 1, lostToFrame: 0, lostByEdge: { top: 0, right: 0, bottom: 0, left: 0 } };
  const cut = { bleeds: true, edges: ["right"], measured: true, subjectCutInSource: false, visibleShare: 0.7, lostToFrame: 0, lostByEdge: { top: 0, right: 0.3, bottom: 0, left: 0 } };
  const gate = evaluateFidelityGate(spec, { operation: "deterministic_composite", transmittedReferenceIds: ["p1"], product: { composited: true, coverage: 0.3, touchesEdge: false, framing: ok, otherFramings: [{ element: "lateral", label: "lateral (Bege)", framing: cut }] } });
  assert.deepEqual(gate.failures.map((item) => item.code), ["PRODUCT_CROPPED"]);
  assert.match(gate.failures[0].message, /lateral \(Bege\): sangra pela borda direita; 70% do assunto da foto aparece; perde 30% pela borda direita/);
  // Arquétipos (sem framing): tocar a borda continua reprovando, como antes.
  const legacy = evaluateFidelityGate(spec, { operation: "deterministic_composite", transmittedReferenceIds: ["p1"], product: { composited: true, coverage: 0.3, touchesEdge: true } });
  assert.deepEqual(legacy.failures.map((item) => item.code), ["PRODUCT_CROPPED"]);
  assert.match(framingFact("x", ok), /dentro do quadro; 100% do assunto da foto aparece/);
});

test("motivo de CORTE/enquadramento do produto corrige a composição com o MESMO produto; troca pedida ou produto criticado ainda troca", async () => {
  const { interpretRejection } = await import("../dist/application/creative-engine/feedback-interpretation.js");
  const product = (reason) => interpretRejection(reason).changes.product;
  const image = (reason) => interpretRejection(reason).changes.image;
  for (const reason of ["As camisas laterais ficaram cortadas e a estampa da camisa preta aparece pela metade", "o rótulo do produto saiu do quadro", "a peça está escondida atrás do título"]) {
    assert.equal(product(reason), false, reason);
    assert.equal(image(reason), true, reason);
  }
  for (const reason of ["troque a camisa por outra", "a estampa está errada", "não gostei da estampa", "a estampa é feia e ficou cortada", "estampa errada"]) assert.equal(product(reason), true, reason);
  // Sem queixa de corte, citar o produto continua como antes.
  assert.equal(product("mantenha a mesma camiseta"), false);
});

test("motivo de direção de arte (CMKV, 06/12): muda a IMAGEM; mantém produto (estampas preservadas), texto e legenda", async () => {
  const { resolveRedoScope } = await import("../dist/application/creative-engine/redo-scope.js");
  const reason = "A arte está muito genérica, parece um template pronto. Quero algo mais sofisticado, com estilo editorial de moda, maior destaque para as camisetas, menos espaços vazios e melhor integração entre fotografia e texto. Preserve as estampas originais.";
  const scope = resolveRedoScope({ reason, screenCount: 1 });
  assert.deepEqual({ text: scope.text, image: scope.image, product: scope.product, caption: scope.caption }, { text: [], image: [1], product: false, caption: false });
  const { interpretRejection } = await import("../dist/application/creative-engine/feedback-interpretation.js");
  assert.equal(interpretRejection("preserve a camisa e troque o fundo").changes.product, false);
  assert.equal(interpretRejection("a camiseta aparece pouco, dê mais destaque ao produto").changes.product, false);
  // O texto como ALVO continua mudando; como referência da composição, não.
  assert.equal(interpretRejection("o texto tem erro de português").changes.text, true);
  assert.equal(interpretRejection("melhore a integração entre a foto e o texto").changes.text, false);
  assert.equal(interpretRejection("troque a camisa por outra estampa").changes.product, true);
});
