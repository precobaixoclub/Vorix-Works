// Correções da peça completa (09/12/2026, depois da prova CMKV-030 de 08/12): direção unificada, liberdade criativa,
// fidelidade do produto por referência, Quality Gate (referência enviada × fidelidade comprovada), OCR de texto grande,
// qualidade mínima em quatro dimensões, Claude + GPT Image e reservas. Tudo sem chamada paga.
import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { approvalDimensions, ART_MINIMUM, availableStrategies, fullAdExclusive, strategyBriefLines, withStrategy } from "../scripts/editorial/creative-strategies.mjs";
import { cleanImageDirection, designPackage, fullAdDirectorLines, fullAdEvidence, fullAdImageRequest, fullAdReferences, PRODUCT_REFERENCE_RULE, textVerification, transcriptionCheck, withFullAd } from "../scripts/editorial/design-studio.mjs";
import { applyImageRoute, describeProvider } from "../scripts/editorial/ai-providers.mjs";
import { imageReserveUsd, resolveImageRoute } from "../scripts/editorial/openai-images.mjs";
import { stepReserve } from "../scripts/editorial/openai-api-budget.mjs";
import { aiReviewFromVerdict } from "../scripts/editorial/creative-pipeline.mjs";
import { renderArt } from "../scripts/editorial/codex-social-render.mjs";
import { evaluateFidelityGate, REVIEW_RESOLVABLE_CODES } from "../dist/application/creative-engine/creative-fidelity-gate.js";

const ON = { VORIX_STRATEGY_FULL_AD: "on" };
const caps = { fullAdImage: true, imageGeneration: true, programmaticDesign: true };

// ---------------------------------------------------------------- 1. direção unificada
test("direção unificada: full_ad vai no schema do Diretor (obrigatório se exclusiva, anulável se há escolha, ausente sem a estratégia)", () => {
  const base = { type: "object", additionalProperties: false, required: ["concept"], properties: { concept: { type: "string" } } };
  const exclusive = availableStrategies({ env: { ...ON, VORIX_STRATEGY_ONLY: "peca_completa_ia" }, capabilities: caps });
  assert.deepEqual(exclusive.offered, ["peca_completa_ia"]);
  assert.equal(exclusive.exclusive, "peca_completa_ia");
  const schemaEx = withFullAd(withStrategy(base, exclusive.offered), exclusive.offered, { exclusive: true });
  assert.ok(schemaEx.required.includes("full_ad"));
  assert.equal(schemaEx.properties.full_ad.type, "object");
  // 09/12/2026 (D7): peso do logo e tom do fundo calmo decididos pelo Diretor na mesma chamada.
  assert.deepEqual(schemaEx.properties.full_ad.required, ["image_prompt", "references", "logo_corner", "logo_presence", "logo_ground", "frame_offset", "screen_insert"]);
  const mixed = availableStrategies({ env: ON, capabilities: caps });
  const schemaMixed = withFullAd(withStrategy(base, mixed.offered), mixed.offered);
  assert.deepEqual(schemaMixed.properties.full_ad.anyOf[1], { type: "null" });
  assert.equal(withFullAd(base, ["composicao_ativos"]), base, "sem a peça completa oferecida, nada muda");
  assert.equal(base.properties.full_ad, undefined, "o schema original não é alterado");
});

test("direção unificada: o Diretor recebe as regras da direção publicitária (sem diagramação) e o título da pauta como rótulo interno", () => {
  const lines = fullAdDirectorLines({ products: ["P1", "P2"], captures: [], exclusive: true }).join("\n");
  assert.match(lines, /NESTA resposta/);
  assert.match(lines, /não haverá outra chamada de direção de arte/);
  assert.match(lines, /NADA de coordenadas, caixas, percentuais, pixels/);
  assert.match(lines, /entre P1, P2/);
  assert.match(lines, /rótulo interno de organização/);
  assert.match(lines, /screen_insert\.use = false/);
  assert.match(fullAdDirectorLines({ captures: ["S1"] }).join("\n"), /full_ad = null/);
});

test("composição programática fora quando só a peça completa roda: seleção sem layout livre e linhas sem o compositor", () => {
  assert.equal(fullAdExclusive({ ...ON, VORIX_STRATEGY_ONLY: "peca_completa_ia" }, caps), true);
  assert.equal(fullAdExclusive({ ...ON, VORIX_STRATEGY_ONLY: "peca_completa_ia" }, { fullAdImage: false }), false, "sem rota de imagem, o layout livre continua");
  assert.equal(fullAdExclusive(ON, caps), false);
  const only = strategyBriefLines(["peca_completa_ia"]).join("\n");
  assert.doesNotMatch(only, /composição \(layout\) que você devolve é obrigatória/);
  const mixed = strategyBriefLines(["composicao_ativos", "peca_completa_ia"]).join("\n");
  assert.match(mixed, /na peça completa ela NÃO vai ao gerador/);
});

test("estratégia fixada indisponível: a oferta normal continua e o motivo fica registrado", () => {
  const offer = availableStrategies({ env: { VORIX_STRATEGY_ONLY: "peca_completa_ia" }, capabilities: caps });
  assert.ok(offer.offered.includes("composicao_ativos"));
  assert.equal(offer.exclusive, undefined);
  assert.ok(offer.refused.some((item) => item.id === "peca_completa_ia" && /fixada/.test(item.reason)));
});

// ---------------------------------------------------------------- 2 e 3. liberdade criativa e fidelidade por referência
// Trechos reais do pedido da prova CMKV-030 (artifacts/prova-peca-completa, 08/12) e o padrão "preserve os pixels".
const CMKV_DIRECTION = [
  "Capa de lookbook editorial: a camiseta como o primeiro exemplar de uma tiragem, luz de estúdio dura vinda da esquerda.",
  "Título no topo ocupando 62% da largura, em x=0.08, y=0.06, caixa de texto com 0.86 de largura.",
  "Use a paleta: fundo off-white #F4F1EA e detalhe azul-claro #8EC5E8.",
  "Preserve os pixels de P1 exatamente como na foto do catálogo.",
  "Grão fino de filme e sombras suaves dão o acabamento de revista.",
].join(" ");
const PALETTE = [{ name: "off-white", hex: "#F4F1EA" }, { name: "azul-claro", hex: "#8EC5E8" }];

test("liberdade criativa: coordenadas, percentuais, caixas e 'preserve os pixels' saem; hex da paleta vira nome; a direção fica", () => {
  const { text, removed } = cleanImageDirection(CMKV_DIRECTION, { palette: PALETTE });
  assert.equal(removed.length, 2, JSON.stringify(removed));
  assert.ok(removed.some((item) => /62%/.test(item)));
  assert.ok(removed.some((item) => /pixels/.test(item)));
  assert.match(text, /Capa de lookbook editorial/);
  assert.match(text, /Grão fino de filme/);
  assert.match(text, /off-white/);
  assert.doesNotMatch(text, /#F4F1EA|x=0\.08|62%|pixels/);
});

test("liberdade criativa: a ordem de colar a foto de catálogo em outras palavras também sai (pedido gravado da CMKV-030)", () => {
  const recorded = [
    "Crie um anúncio editorial de moda. Gere em 1024×1536; Todas as posições a seguir referem-se ao quadro FINAL.",
    "Use o próprio arquivo oficial P1.png como conteúdo fotográfico, por recorte proporcional da região do tronco.",
    "Não aplique filtro, luz, textura, retoque ou dessaturação à foto; não reconstrua a modelo, a estampa nem as letras do balão.",
    "“coleção.” em dourado fosco #C9A227, só essa palavra recebe dourado. Preserve a caixa indicada.",
    "Imprima o apoio em branco #FFFFFF, sans de peso médio. Fundo grafite #333333.",
    "O contraste do desenho no tecido é o primeiro ponto de atenção.",
  ].join("\n");
  const { text, removed } = cleanImageDirection(recorded, { palette: [{ name: "grafite", hex: "#333333" }] });
  assert.doesNotMatch(text, /1024×1536|posições a seguir|próprio arquivo|recorte proporcional|não aplique|reconstrua|caixa indicada|#[\da-f]{6}/i);
  assert.match(text, /Crie um anúncio editorial de moda/);
  assert.match(text, /dourado fosco, só essa palavra/);
  assert.match(text, /em branco, sans/);
  assert.match(text, /Fundo grafite \(grafite\)/);
  assert.match(text, /contraste do desenho no tecido/);
  assert.ok(removed.length >= 5, JSON.stringify(removed));
});

test("pedido final ao GPT Image: direção limpa + requisitos fixos (texto exato, logo, fidelidade do produto, recorte) — nada de diagramação", () => {
  const { prompt, removed } = fullAdImageRequest({ direction: CMKV_DIRECTION, copy: { headline: "Feita para quem chega primeiro", support: "", cta: "Garanta a sua" }, brandName: "CMKV", logoCorner: "bottom_right", frameOffset: 0.5, screenInsert: { use: false }, products: ["Camiseta 049 azul"], palette: PALETTE });
  assert.equal(removed.length, 2);
  assert.match(prompt, /"Feita para quem chega primeiro"/);
  assert.match(prompt, /"Garanta a sua"/);
  assert.match(prompt, /Nenhuma outra palavra/);
  assert.match(prompt, /Fotografia publicitária NOVA com ESTE produto/);
  assert.match(prompt, /Não reproduza o fundo nem o enquadramento da foto de catálogo/);
  assert.match(prompt, /canto inferior direito limpo/);
  // Sem canvas exato (provedor sem tamanho livre): a faixa 4:5 preferida; com canvas exato nada é cortado (teste próprio).
  assert.match(prompt, /de preferência o centro/);
  assert.doesNotMatch(prompt, /\d+%|x=|px\b|Preserve os pixels/);
  // tela real declarada: só o espaço apagado, em palavras (requisito do ativo, não layout)
  const withScreen = fullAdImageRequest({ direction: "Cena de escritório.", copy: { headline: "Agenda cheia" }, brandName: "Vorix", logoCorner: "top_left", frameOffset: 0, screenInsert: { use: true, box: { x: 0.55, y: 0.4, w: 0.4, h: 0.3 } } });
  assert.match(withScreen.prompt, /- TELA: .*APAGADA: preta, lisa e uniforme/);
  assert.match(withScreen.prompt, /à direita/);
});

test("fidelidade por referência é genérica (qualquer produto) e as interfaces continuam intocáveis", () => {
  assert.match(PRODUCT_REFERENCE_RULE, /desenho\/estampa, cores, modelagem\/formato, materiais, acabamento/);
  assert.match(PRODUCT_REFERENCE_RULE, /Interfaces, telas reais, documentos e logotipos continuam intocáveis/);
  assert.doesNotMatch(PRODUCT_REFERENCE_RULE, /camiseta|CMKV/i);
  const inventory = { logos: [{ file: "logo.png" }], captures: [], products: [{ file: "P1.jpg", key: "P1", label: "Caneca 300 ml" }], references: [], generated: [] };
  const fullAd = designPackage({ contractText: "C", copy: { headline: "x" }, inventory, purpose: "full_ad" });
  assert.match(fullAd, /REFERÊNCIA DE FIDELIDADE/);
  assert.doesNotMatch(fullAd, /overflow hidden|sem redesenho\)/, "a instrução de CSS do designer não vai à peça completa");
  const designer = designPackage({ contractText: "C", copy: { headline: "x" }, inventory });
  assert.match(designer, /A peça mostrada é esta foto \(sem redesenho\)/, "o designer continua com a regra estrita");
});

test("referências relevantes: a exigida pela pauta primeiro, só chaves válidas, no máximo 3", () => {
  const products = ["a", "b", "c", "d"].map((id, index) => ({ id, key: `P${index + 1}`, file: `P${index + 1}.jpg` }));
  assert.deepEqual(fullAdReferences(products, ["P3", "X9", "P2"], ["a"]).map((item) => item.id), ["a", "c", "b"]);
  assert.deepEqual(fullAdReferences(products, ["P4", "P3", "P2", "P1"], []).map((item) => item.id), ["d", "c", "b"]);
  assert.equal(fullAdReferences(products, [], []).length, 3, "sem escolha válida: as 3 primeiras");
});

// ---------------------------------------------------------------- 4. Quality Gate: referência enviada × fidelidade comprovada
const productSpec = { mode: "physical_product", subject: { kind: "product", productCode: "049" }, requiredReferences: [{ id: "prod-1", role: "product_photo" }], blockers: [] };
const generated = (extra = {}) => ({ operation: "ai_generation", transmittedReferenceIds: [], product: { composited: false, generatedFromReference: true, referenceIds: ["prod-1"], usedProductCode: "049" }, logo: { ok: true }, text: { issues: [] }, ...extra });

test("Gate: produto fotografado de novo a partir da foto ENVIADA não é mais REFERENCE_IGNORED nem PRODUCT_MISSING — fica pendente da revisão", () => {
  const pending = evaluateFidelityGate(productSpec, generated());
  assert.deepEqual(pending.failures.map((item) => item.code), ["FIDELITY_INCONCLUSIVE"]);
  assert.ok(REVIEW_RESOLVABLE_CODES.includes("FIDELITY_INCONCLUSIVE"));
  assert.ok(pending.passes.some((item) => /enviada ao gerador como referência/.test(item)));
  const approved = evaluateFidelityGate(productSpec, generated({ aiReview: { verdict: "approve" } }));
  assert.equal(approved.approved, true, JSON.stringify(approved.failures));
});

test("Gate: continua bloqueando produto errado, estampa alterada, referência não enviada e produto ausente", () => {
  const altered = evaluateFidelityGate(productSpec, generated({ aiReview: aiReviewFromVerdict({ garmentMatches: true, fabricColorMatches: true, printElementsMatch: false, printPositionMatches: true, materialDifferences: ["estampa sem a palavra"], acceptableVariations: [], verdict: "reject" }) }));
  assert.ok(altered.failures.some((item) => item.code === "PRINT_ALTERED"));
  const wrong = evaluateFidelityGate(productSpec, generated({ product: { composited: false, generatedFromReference: true, referenceIds: ["prod-9"] }, aiReview: { verdict: "approve" } }));
  assert.ok(wrong.failures.some((item) => item.code === "REFERENCE_IGNORED"), "a foto exigida pela pauta não foi a enviada");
  const mismatch = evaluateFidelityGate(productSpec, generated({ product: { composited: false, generatedFromReference: true, referenceIds: ["prod-1"], usedProductCode: "050" }, aiReview: { verdict: "approve" } }));
  assert.ok(mismatch.failures.some((item) => item.code === "PRODUCT_MISMATCH"));
  const none = evaluateFidelityGate(productSpec, { operation: "ai_generation", transmittedReferenceIds: [], logo: { ok: true } });
  assert.ok(none.failures.some((item) => item.code === "PRODUCT_MISSING"));
  // Regressão: produto gerado SEM ser peça completa e sem medição continua REFERENCE_IGNORED (caminho antigo intacto).
  const legacy = evaluateFidelityGate(productSpec, { operation: "ai_generation", transmittedReferenceIds: ["prod-1"], product: { composited: false }, aiReview: { verdict: "approve" }, logo: { ok: true } });
  assert.ok(legacy.failures.some((item) => item.code === "REFERENCE_IGNORED"));
});

test("Gate: texto não confirmado pelo OCR é pendência da revisão; divergência confirmada pela leitura visual bloqueia", () => {
  const unconfirmed = evaluateFidelityGate(productSpec, generated({ aiReview: { verdict: "approve" }, text: { issues: [], unconfirmed: ["headline: primeiro"] } }));
  assert.deepEqual(unconfirmed.failures.map((item) => item.code), ["TEXT_UNCONFIRMED"]);
  assert.match(unconfirmed.failures[0].message, /não é erro de grafia/);
  const mismatch = evaluateFidelityGate(productSpec, generated({ aiReview: { verdict: "approve" }, text: { issues: [], mismatch: ["título na arte \"Feita pra quem\" ≠ aprovado"] } }));
  assert.deepEqual(mismatch.failures.map((item) => item.code), ["TEXT_MISMATCH"]);
});

test("arte pronta (renderizador): peça completa com produto por referência → pendente; com revisão de produto e texto → aprovada", async () => {
  const art = (await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350"><rect width="100%" height="100%" fill="#2B4C7E"/><circle cx="540" cy="700" r="300" fill="#E8D5B0"/></svg>`)).png().toBuffer()).toString("base64");
  const finishedArt = { image: art, operation: "ai_generation", archetype: "peca_completa_ia", screens: [], product: { generated: true, referenceIds: ["prod-1"], productCode: "049" }, logo: { ok: true }, text: { issues: [], unconfirmed: ["headline: primeiro"] } };
  const base = { history: [], profile: { identity: { colors: [] } } };
  const pending = await renderArt({ ...base, finishedArt, fidelity: { spec: productSpec, transmittedReferenceIds: ["prod-1"] } });
  const codes = pending.gate.failures.map((item) => item.code).sort();
  assert.deepEqual(codes, ["FIDELITY_INCONCLUSIVE", "TEXT_UNCONFIRMED"], "antes: REFERENCE_IGNORED + PRODUCT_MISSING + TEXT_ILLEGIBLE");
  assert.equal(pending.evidence.product.composited, false);
  assert.equal(pending.evidence.product.generatedFromReference, true);
  const verified = await renderArt({ ...base, finishedArt: { ...finishedArt, text: { issues: [], unconfirmed: [], mismatch: [] } }, fidelity: { spec: productSpec, transmittedReferenceIds: ["prod-1"], aiReview: { verdict: "approve" }, sceneReviewRequired: true, sceneReview: { verdict: "approve" } } });
  assert.equal(verified.gate.approved, true, JSON.stringify(verified.gate.failures));
  assert.equal(verified.gate.imageSha256, pending.gate.imageSha256, "mesma imagem nos dois vereditos");
});

test("evidência da peça completa: fotos efetivamente anexadas viram referência enviada (não fidelidade)", () => {
  const results = [{ file: "x" }, { box: { x: 800, y: 1200, w: 230, h: 60 }, variant: "logo.png", lum: 0.8 }];
  const evidence = fullAdEvidence(results, undefined, { product: { referenceIds: ["prod-1", "prod-2"], productCode: "049" } });
  assert.deepEqual(evidence.product, { generated: true, referenceIds: ["prod-1", "prod-2"], productCode: "049" });
  assert.equal(fullAdEvidence(results, undefined).product, undefined, "sem produto (software, conceitual): sem evidência de produto");
});

// ---------------------------------------------------------------- 5. OCR: confirma, não acusa
test("OCR de texto grande: palavra não lida fica PENDENTE (não é erro); uma letra trocada pelo OCR em palavra longa conta como lida", () => {
  const copy = { headline: "Feita para quem chega primeiro", support: "", cta: "Garanta a sua" };
  // Leitura real da prova: o título de display não foi lido; só a chamada.
  const missed = textVerification(copy, "GARANTA A SUA");
  assert.deepEqual(missed.confirmed, ["cta"]);
  assert.deepEqual(missed.unconfirmed, [{ field: "headline", words: ["feita", "para", "quem", "chega", "primeiro"] }]);
  const variants = textVerification(copy, "FEITA PARA QUEM\nCHEGA PRIMEIR0\ngaranta a sua");
  assert.deepEqual(variants.unconfirmed, [], "PRIMEIR0 (zero) = erro do OCR numa palavra longa");
});

test("leitura visual da revisão decide: igual confirma; acento, palavra trocada ou texto a mais é erro real", () => {
  const copy = { headline: "Feita para quem chega primeiro", cta: "Garanta já" };
  assert.deepEqual(transcriptionCheck(copy, { headline: "FEITA PARA QUEM\nCHEGA PRIMEIRO.", support: "", cta: "Garanta já", other: "" }).mismatch, []);
  assert.equal(transcriptionCheck(copy, { headline: "Feita para quem chega primeiro", support: "", cta: "Garanta ja", other: "" }).mismatch.length, 1, "acento faltando");
  assert.equal(transcriptionCheck(copy, { headline: "Feita pra quem chega primeiro", support: "", cta: "Garanta já", other: "" }).mismatch.length, 1, "palavra trocada");
  assert.equal(transcriptionCheck(copy, { headline: "Feita para quem chega primeiro", support: "", cta: "Garanta já", other: "PROMO 50%" }).mismatch.length, 1, "texto não aprovado");
  assert.equal(transcriptionCheck(copy, undefined).unavailable, true, "sem transcrição: a pendência continua (Gate reprova)");
  // Campo lido palavra por palavra pelo OCR: a transcrição só o contesta em acento.
  assert.deepEqual(transcriptionCheck(copy, { headline: "Feita para quem chega primero", support: "", cta: "Garanta já", other: "" }, { ocrConfirmed: ["headline"] }).mismatch, []);
  assert.equal(transcriptionCheck({ headline: "Coração" }, { headline: "Coracao", support: "", cta: "", other: "" }, { ocrConfirmed: ["headline"] }).mismatch.length, 1);
});

// ---------------------------------------------------------------- 6. qualidade mínima em quatro dimensões
const review = (art, extra = {}) => ({ verdict: "approve", scores: { pauta: 8, comunicacao: 8, persuasao: 7, conceito: 8, ...extra }, art: { mean: art, scores: { originalidade: 7 }, weakest: [] }, diagnosis: [] });

test("qualidade mínima: técnica aprovada com arte abaixo do mínimo é RETIDA (sem aprovação automática); cada dimensão com o motivo", () => {
  assert.equal(ART_MINIMUM, 7);
  const weak = approvalDimensions({ gate: { approved: true }, review: review(6.3), env: {} });
  assert.equal(weak.ok, false);
  assert.equal(weak.technical.ok, true);
  assert.equal(weak.artistic.ok, false);
  assert.match(weak.failed[0], /artística \(arte 6\.3 \(mínimo 7\)/);
  assert.equal(approvalDimensions({ gate: { approved: true }, review: review(7.4), env: {} }).ok, true);
  assert.equal(approvalDimensions({ gate: { approved: true }, review: review(7.4), env: { VORIX_ART_MIN: "7.5" } }).ok, false, "mínimo configurável");
  const creative = approvalDimensions({ gate: { approved: true }, review: review(8, { conceito: 6 }), env: {} });
  assert.equal(creative.creative.ok, false);
  const commercial = approvalDimensions({ gate: { approved: true }, review: { ...review(8), diagnosis: [{ element: "tela", problem: "contradiz a mensagem", severity: "media", stage: "ativo_real", cause: "ativo" }] }, env: {} });
  assert.equal(commercial.commercial.ok, false);
  const unmeasured = approvalDimensions({ gate: { approved: true }, review: { verdict: "approve", scores: {} }, env: {} });
  assert.equal(unmeasured.ok, true, "sem notas de arte: não medido, não retém sozinho");
  assert.equal(unmeasured.artistic.measured, false);
});

// ---------------------------------------------------------------- 7. Claude + GPT Image
test("Claude como Diretor + GPT Image pela API direta: configurável, independente e só com autorização", () => {
  const claude = describeProvider({ VORIX_AI_PROVIDER: "claude" });
  assert.equal(claude.capabilities.fullAdImage, false, "o Claude sozinho não gera imagem");
  const policy = { available: true, keyStatus: "active", imagesEnabled: false, contingency: false };
  assert.equal(resolveImageRoute({ env: {}, relay: true, policy }).route, null, "painel desligado: nada pago");
  const route = resolveImageRoute({ env: {}, relay: true, policy, purpose: "prova" });
  assert.equal(route.route, "openai_images");
  assert.equal(route.model, "gpt-image-2.6-sunburst");
  applyImageRoute(claude, route);
  assert.equal(claude.capabilities.fullAdImage, true);
  const offer = availableStrategies({ env: { ...ON, VORIX_STRATEGY_ONLY: "peca_completa_ia" }, capabilities: claude.capabilities });
  assert.deepEqual(offer.offered, ["peca_completa_ia"]);
  // Codex pela assinatura continua com a nativa; sem chave de estratégia, nada muda.
  assert.equal(resolveImageRoute({ env: {}, policy }).route, "codex_native");
  assert.deepEqual(availableStrategies({ env: {}, capabilities: claude.capabilities }).offered.includes("peca_completa_ia"), false);
});

// ---------------------------------------------------------------- 8. reservas
test("reservas: a etapa mais específica vale (diretor de arte da peça 0,35, não 0,60) e a imagem alta tem teto acima da tabela", () => {
  assert.equal(stepReserve("diretor-arte-peca-r1"), 0.35);
  assert.equal(stepReserve("diretor"), 0.6);
  assert.equal(stepReserve("diretor-nova-tentativa"), 0.6);
  assert.equal(stepReserve("revisao-cena"), 0.25);
  const high = imageReserveUsd({ quality: "high", references: 3, promptChars: 3000 });
  assert.ok(high >= 0.165 + 0.08 && high < 0.45, `reserva alta ${high}`);
  assert.ok(imageReserveUsd({ quality: "xhigh", references: 0 }) >= 0.9, "qualidades não medidas mantêm o teto");
});
