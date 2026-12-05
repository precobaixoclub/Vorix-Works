import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compositionContract, formatPriceBRL, missingElements } from "../dist/application/creative-engine/composition-contract.js";
import { evaluateFidelityGate, FIDELITY_LIMITS } from "../dist/application/creative-engine/creative-fidelity-gate.js";
import { planRevision } from "../dist/application/creative-engine/targeted-revision.js";
import { COMPOSITION_ARCHETYPES, chooseComposition } from "../dist/application/creative-engine/creative-spec.js";
import { planEditorialCreative } from "../dist/application/creative-engine/plan-editorial-creative.js";
import { creativeDirectionSchema, directionRecord } from "../dist/application/creative-engine/creative-director.js";
import { assessCaptureQuality } from "../dist/infrastructure/media/creative/capture-quality.js";
import { composeSoftware, legibleCrop, hitsAvoid, MIN_LEGIBLE_TEXT_PX } from "../dist/infrastructure/media/creative/compositions.js";
import { produceScreen, sceneReviewFromVerdict, preflightMeasures } from "../scripts/editorial/creative-pipeline.mjs";
import { corroborate, finalReviewDecision, finalReviewMode, finalReviewSchema, parseFinalReview } from "../scripts/editorial/final-review.mjs";
import { coverage, normalizeWords, pricesIn } from "../scripts/editorial/ocr-check.mjs";
import { createLedger, findInterrupted, interruptionKind, tokenBreakdown } from "../scripts/editorial/run-ledger.mjs";

// 06/12/2026 — causas da 1ª rodada real do motor de 05/12 (19h), com imagens sintéticas e sem IA paga:
// - CMKV UY9L: o título prometia "o preço confirmado" e a composição não desenhava preço (rótulos descartados calados);
// - Rumo ao Altar M4H4: 3 cenas geradas descartadas por legibilidade da MONTAGEM (texto da tela a 9,3 px);
// - Vorix ZA9R: captura com as miniaturas vazias publicada; PBC: gráfico desenhado pela IA contradizendo o real.

const ARCHETYPES = Object.fromEntries(COMPOSITION_ARCHETYPES.map((item) => [item.id, { operation: item.operation, mode: item.mode }]));
const svgPng = async (body, width, height) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body}</svg>`)).png().toBuffer();
/** Página de interface com 3 cards; `empty` = as miniaturas dos cards são blocos lisos (sem imagem). */
const cardsPage = (empty) => svgPng(`<rect width="100%" height="100%" fill="#0B0F19"/>
  <rect x="0" y="0" width="1600" height="70" fill="#141826"/><text x="40" y="45" font-size="26" fill="#E6E6F0">Bolsão de ideias</text>
  ${[0, 1, 2].map((i) => `<rect x="${80 + i * 500}" y="200" width="440" height="560" rx="14" fill="#161A2A"/>
    ${empty ? `<rect x="${110 + i * 500}" y="230" width="380" height="200" fill="#121224"/>` : `<rect x="${110 + i * 500}" y="230" width="380" height="200" fill="#2E5D8C"/><circle cx="${200 + i * 500}" cy="320" r="50" fill="#F2C94C"/><path d="M${300 + i * 500} 420 l60 -120 l60 120 z" fill="#E36A6A"/>`}
    ${[0, 1, 2, 3, 4].map((line) => `<rect x="${110 + i * 500}" y="${470 + line * 40}" width="${340 - line * 30}" height="14" rx="4" fill="#9AA0B8"/>`).join("")}`).join("")}`, 1600, 900);

test("contrato de composição: o texto promete preço → preço e nome REAIS do catálogo são obrigatórios; sem preço, indisponível (nunca inventa)", () => {
  const facts = { code: "000036", name: "Camisa", priceCents: 6000, variantLabel: "Preto" };
  const promised = compositionContract({ mode: "physical_product", texts: ["Peça pronta, preço à vista no quadro", "Veja a estampa, o modelo e o preço confirmado."], product: facts });
  assert.deepEqual(promised.required, ["product_price", "product_name"]);
  assert.equal(promised.content.product_price, "R$ 60,00");
  assert.equal(promised.content.product_name, "Camisa · Preto");
  assert.equal(compositionContract({ mode: "physical_product", texts: ["preço"], product: { ...facts, priceFrom: true } }).content.product_price, "a partir de R$ 60,00");
  const noPrice = compositionContract({ mode: "physical_product", texts: ["Quanto custa?"], product: { name: "Camisa" } });
  assert.deepEqual(noPrice.required, ["product_name"]);
  assert.equal(noPrice.unavailable[0].element, "product_price");
  // O Diretor também pode exigir (vocabulário fechado), sem o texto prometer.
  assert.deepEqual(compositionContract({ mode: "physical_product", texts: ["Nova estampa"], mustShow: ["preco"], product: facts }).required, ["product_price", "product_name"]);
  assert.deepEqual(compositionContract({ mode: "physical_product", texts: ["Nova estampa"], product: facts }).required, [], "sem promessa, nada obrigatório");
  assert.deepEqual(compositionContract({ mode: "software", texts: ["preço"], product: facts }).required, [], "software prova pela captura real");
  assert.equal(formatPriceBRL(129990), "R$ 1.299,90");
  assert.deepEqual(missingElements(["product_price", "product_name"], ["product_name"]), ["product_price"]);
});

test("Quality Gate: elemento obrigatório não desenhado reprova (nada some calado); captura com área vazia reprova; texto da tela mínimo 12 px", () => {
  const spec = { mode: "physical_product", subject: { kind: "product" }, requiredReferences: [], blockers: [] };
  const missing = evaluateFidelityGate(spec, { operation: "deterministic_composite", transmittedReferenceIds: [], contract: { required: ["product_price"], rendered: [] } });
  assert.ok(missing.failures.some((item) => item.code === "REQUIRED_ELEMENT_MISSING"));
  const kept = evaluateFidelityGate(spec, { operation: "deterministic_composite", transmittedReferenceIds: [], contract: { required: ["product_price"], rendered: ["product_price"] } });
  assert.ok(!kept.failures.some((item) => item.code === "REQUIRED_ELEMENT_MISSING"));
  assert.ok(kept.passes.some((line) => /Contrato de composição cumprido/.test(line)));
  assert.equal(FIDELITY_LIMITS.minRenderedTextPx, 12);
  assert.equal(MIN_LEGIBLE_TEXT_PX >= FIDELITY_LIMITS.minRenderedTextPx, true);
  const soft = { mode: "software", subject: { kind: "feature", key: "conteudo_ia" }, requiredReferences: [{ id: "cap", role: "software_capture" }], blockers: [] };
  const screen = (extra) => ({ operation: "deterministic_composite", transmittedReferenceIds: ["cap"], screen: { composited: true, captureId: "cap", luminanceStd: 0.2, edgeDensity: 0.2, legibilityScale: 1, renderedTextPx: 15, captureFeature: "conteudo_ia", ...extra } });
  assert.ok(evaluateFidelityGate(soft, screen({ emptyAreaRatio: 0.16, emptyAreaCount: 3 })).failures.some((item) => item.code === "CAPTURE_INCOMPLETE"));
  assert.ok(!evaluateFidelityGate(soft, screen({ emptyAreaRatio: 0.05 })).failures.some((item) => item.code === "CAPTURE_INCOMPLETE"));
  assert.ok(evaluateFidelityGate(soft, screen({ renderedTextPx: 9.34 })).failures.some((item) => item.code === "UI_ILLEGIBLE"), "o 9,34 px do Rumo ao Altar agora reprova");
});

test("revisão direcionada: defeito da MONTAGEM corrige sem gerar; dado inventado na cena gera de novo com a correção", () => {
  const base = { attempt: 1, maxAttempts: 3, spentUsd: 0, budgetUsd: 1, aiAttemptCostUsd: 0.1 };
  const fail = (code) => [{ code, message: code }];
  assert.equal(planRevision({ ...base, operation: "ai_scene_with_composite", failures: fail("CAPTURE_INCOMPLETE") }).action, "enlarge_capture");
  assert.equal(planRevision({ ...base, operation: "ai_scene_with_composite", failures: fail("COMPOSITION_SCORE_LOW") }).action, "enlarge_capture");
  assert.equal(planRevision({ ...base, operation: "ai_generation", failures: fail("COMPOSITION_SCORE_LOW") }).action, "recompose_text");
  assert.equal(planRevision({ ...base, operation: "deterministic_composite", failures: fail("REQUIRED_ELEMENT_MISSING") }).action, "switch_archetype");
  for (const code of ["CAPTURE_INCOMPLETE", "COMPOSITION_SCORE_LOW", "REQUIRED_ELEMENT_MISSING"]) assert.equal(planRevision({ ...base, operation: "ai_scene_with_composite", failures: fail(code) }).estimatedCostUsd, 0, code);
  assert.equal(planRevision({ ...base, operation: "ai_scene_with_composite", failures: fail("INVENTED_DATA") }).action, "regenerate_scene_with_correction");
});

test("revisão da cena: nota baixa só em legibilidade/hierarquia/formato = MONTAGEM; 'Dado inventado' = INVENTED_DATA", () => {
  const scores = (over) => ({ integracao: 10, perspectiva: 10, legibilidade: 8, fidelidade: 8, hierarquia: 8, marca: 8, comercial: 8, formato: 8, ...over });
  const montage = sceneReviewFromVerdict({ paletteMatches: true, directionMatches: true, verdict: "reject", findings: ["O calendário domina a cena"], scores: scores({ legibilidade: 5, hierarquia: 5 }) });
  assert.equal(montage.findings[0].code, "COMPOSITION_SCORE_LOW", "RA M4H4: cena boa, montagem ruim — não descarta a cena");
  const scene = sceneReviewFromVerdict({ paletteMatches: true, directionMatches: true, verdict: "reject", findings: [], scores: scores({ marca: 4 }) });
  assert.equal(scene.findings[0].code, "QUALITY_SCORE_LOW");
  const invented = sceneReviewFromVerdict({ paletteMatches: true, directionMatches: true, verdict: "reject", findings: ["Dado inventado: gráfico de barras com preços no fundo"], scores: scores({}) });
  assert.equal(invented.findings[0].code, "INVENTED_DATA");
  assert.match(invented.findings[0].message, /SEM gráficos, números, preços ou estatísticas/);
});

test("qualificação da captura: miniaturas vazias (Vorix ZA9R) contam como área vazia; cards completos não", async () => {
  const empty = await assessCaptureQuality(await cardsPage(true));
  const full = await assessCaptureQuality(await cardsPage(false));
  assert.ok(empty.emptyAreaRatio > FIDELITY_LIMITS.maxCaptureEmptyArea, `vazia ${empty.emptyAreaRatio}`);
  assert.equal(empty.emptyAreas.length, 3);
  assert.ok(empty.emptyAreas.every((area) => area.y >= 220 && area.y <= 240 && area.w > 300), JSON.stringify(empty.emptyAreas), "coordenadas na escala da captura");
  assert.ok(full.emptyAreaRatio < 0.02, `completa ${full.emptyAreaRatio}`);
  // Campo de formulário/botão (largo e baixo) faz parte da interface: não é placeholder.
  const form = await assessCaptureQuality(await svgPng(`<rect width="100%" height="100%" fill="#F7F7F7"/><rect x="60" y="100" width="700" height="900" rx="16" fill="#FFFFFF" stroke="#DDD"/>${[0, 1, 2].map((i) => `<rect x="100" y="${180 + i * 200}" width="620" height="80" rx="10" fill="#FAFAFA" stroke="#CCC"/>`).join("")}`, 820, 1100));
  assert.equal(form.emptyAreaRatio, 0);
});

test("recorte legível evita as áreas vazias (correção local) e mantém o texto ≥ 12 px", async () => {
  // Cards com miniatura vazia no alto; outra seção completa embaixo. Sem a correção, o recorte mostraria os vazios.
  const lines = (x, y, n) => Array.from({ length: n }, (_, i) => `<rect x="${x}" y="${y + i * 36}" width="${700 - (i % 3) * 120}" height="14" rx="4" fill="#9AA0B8"/>`).join("");
  const data = await svgPng(`<rect width="100%" height="100%" fill="#0B0F19"/>${lines(400, 40, 1)}
    ${[0, 1].map((i) => `<rect x="${400 + i * 420}" y="150" width="380" height="500" rx="14" fill="#161A2A"/><rect x="${425 + i * 420}" y="170" width="330" height="200" fill="#121224"/>${Array.from({ length: 6 }, (_, l) => `<rect x="${425 + i * 420}" y="${400 + l * 36}" width="${300 - l * 30}" height="14" rx="4" fill="#9AA0B8"/>`).join("")}`).join("")}
    ${lines(400, 780, 13)}`, 1600, 1300);
  const quality = await assessCaptureQuality(data);
  assert.equal(quality.emptyAreas.length, 2);
  const capture = { id: "cap", data, devicePixelRatio: 1 };
  const before = await legibleCrop(capture, { width: 1600, height: 1300 }, 900, undefined, 0.5);
  assert.equal(hitsAvoid({ ...capture, avoid: quality.emptyAreas }, before), true, `sem correção o recorte mostra os vazios ${JSON.stringify(before)}`);
  const after = await legibleCrop({ ...capture, avoid: quality.emptyAreas }, { width: 1600, height: 1300 }, 900, undefined, 0.5);
  assert.equal(hitsAvoid({ ...capture, avoid: quality.emptyAreas }, after), false, JSON.stringify(after));
  const composed = await composeSoftware("browser_window", { capture: { ...capture, avoid: quality.emptyAreas }, tones: { surface: "#F5F2EB", accent: "#C9A227", foreground: "#19151A", light: true } });
  assert.ok(composed.evidence.screen.renderedTextPx >= 12, String(composed.evidence.screen.renderedTextPx));
  assert.ok((composed.evidence.screen.emptyAreaRatio ?? 0) <= FIDELITY_LIMITS.maxCaptureEmptyArea, `mostrado ${composed.evidence.screen.emptyAreaRatio}`);
});

test("pipeline: captura incompleta e montagem pouco legível são corrigidas sobre a MESMA cena — uma geração só; causa e preflight registrados", async () => {
  const scene = (await svgPng(`<rect width="100%" height="100%" fill="#223344"/><circle cx="540" cy="500" r="200" fill="#88AACC"/>`, 1080, 1350)).toString("base64");
  const planned = { spec: { mode: "software", subject: { kind: "feature", key: "x" }, requiredReferences: [], blockers: [], composition: { archetype: "software_scene", alternatives: ["ui_focus"], fallback: "device_laptop" } },
    transmitted: [{ id: "cap", role: "software_capture" }], screen: { headline: "Título" }, instruction: "cena" };
  const renders = [];
  let generations = 0;
  const render = async (request) => {
    renders.push(request);
    if (request.base === "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAKCAIAAAAGpYjXAAAAD0lEQVR4nGMowwEYhrsEAAhEbqGRpbYlAAAAAElFTkSuQmCC") {
      return { image: "eA==", quality: {}, gate: { approved: true, failures: [] }, evidence: { screen: { renderedTextPx: 15.9, emptyAreaRatio: 0, sourceRegion: { x: 0, y: 0, w: 800, h: 400 } }, screenRect: { x: 0, y: 0, w: 540, h: 675 } } };
    }
    const n = renders.filter((item) => item.base !== "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAKCAIAAAAGpYjXAAAAD0lEQVR4nGMowwEYhrsEAAhEbqGRpbYlAAAAAElFTkSuQmCC").length;
    if (n === 1) return { image: "eA==", quality: {}, gate: { approved: false, failures: [{ code: "CAPTURE_INCOMPLETE", message: "vazio" }] }, revision: { action: "enlarge_capture" }, evidence: { screen: { emptyAreas: [{ x: 10, y: 10, w: 100, h: 50 }], sourceRegion: { x: 0, y: 0, w: 800, h: 400 } } } };
    if (n === 2) return { image: "eA==", quality: {}, gate: { approved: false, failures: [{ code: "COMPOSITION_SCORE_LOW", message: "legibilidade 5/10" }] }, revision: { action: "enlarge_capture" }, evidence: { screen: { sourceRegion: { x: 0, y: 0, w: 800, h: 400 } } } };
    return { image: "eA==", quality: {}, gate: { approved: true, failures: [] }, evidence: {} };
  };
  const result = await produceScreen({ planned, brand: {}, assets: { cap: { data: "eA==", devicePixelRatio: 1 } }, history: [], archetypes: ARCHETYPES, render, preflight: true, maxAttempts: 4,
    generateAi: async ({ cause }) => { generations += 1; assert.equal(cause, "primeira geração"); return { base: scene, layout: "top", protectedAreas: [] }; } });
  assert.equal(result.ok, true, JSON.stringify(result.attempts));
  assert.equal(generations, 1, "nenhuma geração nova para defeito da montagem");
  const real = renders.filter((item) => item.composition?.scene === scene);
  assert.equal(real.length, 3);
  assert.deepEqual(real[1].composition.capture.avoid, [{ x: 10, y: 10, w: 100, h: 50 }], "2º render evita as áreas vazias");
  assert.deepEqual(real[2].composition.capture.region, { x: 80, y: 0, w: 640, h: 400 }, "3º render aproxima a tela");
  assert.equal(real[2].strongVeil, true);
  const outcomes = result.attempts.map((item) => item.outcome);
  assert.deepEqual(outcomes.filter((item) => item === "local_fix").length, 2);
  const pass = result.attempts.find((item) => item.outcome === "preflight_pass");
  assert.match(pass.reason, /textPx 15\.9 · emptyArea 0 · screenArea 0\.25/);
  assert.deepEqual(preflightMeasures({ evidence: { screen: { renderedTextPx: 12.345 } } }), { textPx: 12.3 });
});

test("região escolhida pelo Diretor vale desde a 1ª tentativa (janela)", async () => {
  const planned = { spec: { mode: "software", subject: { kind: "feature", key: "x" }, requiredReferences: [], blockers: [], composition: { archetype: "browser_window", alternatives: [] } },
    transmitted: [{ id: "cap", role: "software_capture" }], screen: { headline: "T" }, captureRegion: { x: 100, y: 200, w: 900, h: 500 } };
  let seen;
  await produceScreen({ planned, brand: {}, assets: { cap: { data: "eA==" } }, history: [], archetypes: ARCHETYPES, render: async (request) => { seen = request.composition.capture.region; return { image: "eA==", quality: {}, gate: { approved: true, failures: [] }, evidence: {} }; } });
  assert.deepEqual(seen, { x: 100, y: 200, w: 900, h: 500 });
});

test("Diretor: mustShow é vocabulário fechado no schema e sai saneado", () => {
  assert.ok(creativeDirectionSchema.required.includes("mustShow"));
  assert.deepEqual(creativeDirectionSchema.properties.mustShow.items.enum, ["preco", "nome_produto", "dado_real_da_tela"]);
});

test("renderizador (CMKV UY9L): título promete preço → linha com nome e preço REAIS na coluna de texto; gate confirma o desenho", async () => {
  const { renderArt } = await import("../scripts/editorial/codex-social-render.mjs");
  const photo = await svgPng(`<rect width="100%" height="100%" fill="#E8E6E6"/><path d="M250 250 L400 180 L650 180 L800 250 L860 520 L740 560 L740 1150 L310 1150 L310 560 L190 520 Z" fill="#1B1B1B"/><circle cx="525" cy="520" r="120" fill="#F2C94C"/>`, 1050, 1400);
  const logo = (await svgPng('<rect x="25" y="25" width="140" height="100" fill="#111"/>', 200, 160)).toString("base64");
  const ideaTitle = "Veja a estampa, o modelo e o preço confirmado.";
  const { screens: [planned] } = planEditorialCreative({ workspaceId: "cmkv", brandName: "CMKV", businessKind: "physical_products", presentation: "fashion_campaign", allowAi: false, history: [],
    idea: { id: "i", title: ideaTitle, keyMessage: ideaTitle, format: "single_image" }, ideaReferences: [{ id: "photo", source: "catalog", productCode: "000036", variantLabel: "Preto" }] });
  planned.screen = { ...planned.screen, contractInput: { mustShow: [], direction: ["o valor se lê logo abaixo dela"], product: { code: "000036", name: "Camisa", variantLabel: "Preto", priceCents: 6000 } } };
  const brand = { logos: [{ data: logo, variant: "PRIMARY", backgrounds: ["LIGHT"] }], profile: { identity: { colors: [{ hex: "#0A0A0A", role: "PRIMARY" }, { hex: "#C9A227", role: "ACCENT" }, { name: "Creme", hex: "#F5F1EA" }], typography: { family: "SANS" } } } };
  const result = await produceScreen({ planned, brand, assets: { photo: { data: photo.toString("base64") } }, history: [], render: renderArt, archetypes: ARCHETYPES });
  assert.equal(result.ok, true, JSON.stringify(result.attempts.map((item) => item.gate?.failures ?? item.reason)));
  assert.deepEqual(result.quality.contract.rendered.sort(), ["product_name", "product_price"]);
  assert.equal(result.quality.contract.line, "Camisa · Preto · R$ 60,00");
  assert.ok(result.gate.passes.some((line) => /Contrato de composição cumprido/.test(line)));
});

test("revisão final seletiva: erro objetivo só bloqueia CONFIRMADO localmente; estética e não confirmado ficam em observação", () => {
  assert.equal(finalReviewMode(undefined), "selective");
  assert.equal(finalReviewMode("observe"), "observe");
  assert.ok(finalReviewSchema.properties.screens.items.properties.problems.items.properties.code.enum.includes("informacao_falsa"));
  const legacy = parseFinalReview({ verdict: "reject", summary: "x", screens: [{ screen: 1, ok: false, problems: ["título cortado"] }] });
  assert.equal(legacy.screens[0].problems[0].code, "outro");
  const review = parseFinalReview({ verdict: "reject", summary: "s", screens: [
    { screen: 1, ok: false, problems: [{ code: "info_obrigatoria_ausente", detail: "sem preço" }, { code: "estetica", detail: "luz fria" }] },
    { screen: 2, ok: false, problems: [{ code: "texto_cortado", detail: "título cortado" }] },
    { screen: 3, ok: false, problems: [{ code: "informacao_falsa", detail: "gráfico inventado" }] },
  ] });
  const decision = finalReviewDecision(review, [
    { ocr: { available: true, title: 1, body: 1, prices: [], priceFound: false }, contract: { required: ["product_price"], rendered: ["product_price"], line: "Camisa · R$ 60,00" }, mode: "physical_product" },
    { ocr: { available: true, title: 0.9, body: 1, prices: [] }, mode: "software" },
    { ocr: { available: true, title: 1, prices: [129900] }, mode: "software" },
  ]);
  assert.deepEqual(decision.blocking.map((item) => [item.screen, item.code, item.fix]), [[1, "info_obrigatoria_ausente", "recompose"]]);
  assert.match(decision.blocking[0].evidence, /OCR não encontrou o preço obrigatório/);
  assert.deepEqual(decision.observed.map((item) => [item.screen, item.code, item.status]), [[1, "estetica", "observação"], [2, "texto_cortado", "não confirmado"], [3, "informacao_falsa", "não confirmado"]]);
  // Preço lido diferente do catálogo (produto físico) confirma informação falsa → nova imagem.
  assert.equal(corroborate({ code: "informacao_falsa" }, { ocr: { available: true, prices: [4990] }, contract: { line: "Camisa · R$ 60,00" }, mode: "physical_product" }).confirmed, true);
  assert.equal(corroborate({ code: "texto_cortado" }, { ocr: { available: true, title: 0.3 } }).confirmed, true);
  assert.equal(corroborate({ code: "texto_cortado" }, { ocr: { available: false } }).confirmed, false, "sem OCR, não bloqueia");
  assert.equal(corroborate({ code: "info_obrigatoria_ausente" }, { contract: { required: ["product_price"], rendered: [] } }).confirmed, true);
});

test("OCR: cobertura do texto previsto tolera 1 letra trocada; preços em reais", () => {
  const read = { words: new Set(normalizeWords("VEJA A ESTAMPA, O MODELO E O PRECO CONFIRMADO. Camisa · Preto · R$ 60,00")) };
  assert.equal(coverage(read, "Veja a estampa, o modelo e o preço confirmado."), 1);
  assert.equal(coverage({ words: new Set(normalizeWords("Confira no li da bio")) }, "Confira no link da bio"), 0.67, "\"link\" lido como \"li\" (PBC 19h)");
  assert.equal(coverage({ words: new Set(normalizeWords("CONFIRMAD0 estampa")) }, "confirmado estampa"), 1);
  assert.deepEqual(pricesIn("Camisa R$ 60,00 · de R$1.299,90 por R$ 99"), [6000, 129990, 9900]);
});

test("registro progressivo: checkpoints, interrupção com motivo e estado, retomada aponta a anterior sem somar consumo", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ledger-"));
  const ledger = createLedger({ dir, workspaceId: "workspace-abc123", slot: "2026-12-06T12:00", idea: { id: "idea-1", externalId: "X-1", title: "T" } });
  await ledger.checkpoint("plano", { plan: { mode: "software" } });
  await ledger.checkpoint("diretor", { director: { name: "Conceito" } });
  await ledger.finish("interrupted", { interruption: { kind: interruptionKind("COTA_CODEX: sem cota") } });
  const saved = JSON.parse(await readFile(ledger.file, "utf8"));
  assert.equal(saved.status, "interrupted");
  assert.equal(saved.stage, "diretor");
  assert.equal(saved.interruption.kind, "pausa_cota");
  assert.deepEqual(saved.checkpoints.map((item) => item.stage), ["plano", "diretor"]);
  assert.equal(await findInterrupted(dir, "workspace-abc123", "idea-1"), saved.runId);
  const resumed = createLedger({ dir, workspaceId: "workspace-abc123", slot: "2026-12-06T19:00", idea: { id: "idea-1" }, resumeOf: saved.runId });
  await resumed.finish("complete", { tokens: { total: { input: 5 } } });
  assert.equal(JSON.parse(await readFile(resumed.file, "utf8")).resumeOf, saved.runId);
  assert.equal(await findInterrupted(dir, "workspace-abc123", "idea-1"), undefined, "a última da pauta terminou");
  assert.equal((await readdir(dir)).filter((name) => name.endsWith(".tmp")).length, 0);
  assert.equal(interruptionKind("QUALITY_GATE: tela 1"), "reprovacao_quality_gate");
  assert.equal(interruptionKind("A geração excedeu o horário 12:00"), "interrompida_tempo");
});

test("tokens por categoria: entrada sem cache, cache, saída; geração visual, revisões, Diretor; desperdício das imagens descartadas", () => {
  const usage = { diretor: { calls: 1, inputTokens: 25000, cachedInputTokens: 0, outputTokens: 1900 }, imagem: { calls: 2, inputTokens: 148000, cachedInputTokens: 97000, outputTokens: 3800 },
    "imagem-forte": { calls: 2, inputTokens: 105000, cachedInputTokens: 51000, outputTokens: 1900 }, "revisao-cena": { calls: 4, inputTokens: 87000, cachedInputTokens: 0, outputTokens: 800 } };
  const tokens = tokenBreakdown(usage, { generated: 4, used: 1, interrupted: true });
  assert.deepEqual(tokens.visualGeneration, { input: 105000, cache: 148000, output: 5700, calls: 4 });
  assert.deepEqual(tokens.reviews, { input: 87000, cache: 0, output: 800, calls: 4 });
  assert.deepEqual(tokens.directorAndText, { input: 25000, cache: 0, output: 1900, calls: 1 });
  assert.deepEqual(tokens.wastedOnDiscardedImages, { input: 78750, cache: 111000, output: 4275 }, "3 de 4 imagens descartadas (Rumo ao Altar 05/12)");
  assert.deepEqual(tokens.interrupted, tokens.total);
  assert.equal(tokens.redo, undefined);
});

test("cartão/linha do contrato nunca promete sem dado: Diretor sem preço no catálogo não vira preço inventado", () => {
  const contract = compositionContract({ mode: "physical_product", texts: ["Nova estampa"], mustShow: ["preco"], product: { name: "Camisa" } });
  assert.deepEqual(contract.required, ["product_name"]);
  assert.equal(contract.content.product_price, undefined);
  assert.match(contract.sources[0], /mustShow preco/);
  assert.deepEqual(directionRecord({ concept: { name: "C", language: "L", idea: "i", hook: "h", visualDevice: "v" }, emotion: "e", decision: "codex", score: 1, alternatives: [], warnings: [], mustShow: ["preco"] }).mustShow, ["preco"]);
  assert.equal(typeof chooseComposition, "function");
});
