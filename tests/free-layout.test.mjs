import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { applyMustShow, blockingIssues, fitInterfaceRegion, interfaceViewport, layoutSignature, layoutSummary, regionWithMustShow, sanitizeLayoutSpec, sceneInstructionLines } from "../dist/application/creative-engine/layout-spec.js";
import { briefFromIdea, directionRecord, imageLayoutDirectionSchema, materialInventory, selectCreativeDirection } from "../dist/application/creative-engine/creative-director.js";
import { classifyBriefing } from "../dist/application/creative-engine/creative-director.js";
import { correctionOrder, produceFreeScreen, REVIEW_CRITERIA, routeDiagnosis, sceneReviewFromVerdict, sceneShiftAway } from "../scripts/editorial/creative-pipeline.mjs";
import { locatePhrase } from "../scripts/editorial/ocr-check.mjs";
import { pngSize, resolveGeneratedImage } from "../scripts/editorial/generated-image.mjs";
import { parseCodexEvents } from "../scripts/editorial/codex-events.mjs";
import { renderArt } from "../scripts/editorial/codex-social-render.mjs";

// 08/12/2026 — COMPOSIÇÃO LIVRE. Prova VWX-CAMP-202612-028b (a72b2dda): o Diretor pediu a tela real "numa coluna alta à
// direita" e, na reformulação, "sem cenário fotográfico"; o compositor do molde software_scene pôs a janela larga no
// rodapé sobre uma foto gerada (sempre). Estes testes fixam: a especificação do Diretor é conferida ANTES de gerar, o que
// não cabe volta para ele com a medida (nada descartado em silêncio), o compositor executa exatamente o que passou, a mesma
// base serve a composições diferentes sem gerar, e a correção segue a ordem local → foto → conceito. Genérico (sem marca).

const SCREENS = [
  { key: "S1", id: "cap-wide", width: 1232, height: 746, devicePixelRatio: 1, form: "desktop" },
  { key: "S2", id: "cap-tall", width: 1440, height: 960, devicePixelRatio: 1, form: "desktop" },
];
const E = (o) => ({ layer: 1, align: "left", size: 0, color: "auto", source: "", region: { x: 0, y: 0, w: 0, h: 0 }, frame: "none", mustShow: [], shape: "none", opacity: 1, text: "", treatment: "none", ...o });
const noPhoto = (kind = "brand", tone = "dark") => ({ kind, tone, photo: { x: 0, y: 0, w: 0, h: 0 }, subject: "", subjectArea: { x: 0, y: 0, w: 0, h: 0 } });
const column = (over = {}) => ({
  background: noPhoto("solid"),
  elements: [
    E({ id: "tela", role: "interface", rect: { x: 480, y: 300, w: 600, h: 760 }, source: "S1", region: { x: 0.008, y: 0, w: 0.515, h: 1 }, frame: "browser", layer: 2 }),
    E({ id: "titulo", role: "headline", rect: { x: 56, y: 170, w: 370, h: 440 }, layer: 3 }),
    E({ id: "apoio", role: "support", rect: { x: 56, y: 640, w: 370, h: 260 }, layer: 3 }),
    E({ id: "cta", role: "cta", rect: { x: 56, y: 940, w: 370, h: 110 }, layer: 3 }),
    E({ id: "logo", role: "logo", rect: { x: 56, y: 1210, w: 240, h: 80 }, layer: 4 }),
  ],
  focal: "tela", overlaps: [], scrim: "none", rationale: "tela real em coluna à direita", ...over,
});
const codes = (issues) => issues.map((item) => item.code);

test("layout: a decisão literal da prova 028b (coluna 600×1050 com S6 inteira) é BARRADA antes de gerar, com a medida para corrigir", () => {
  const raw = column();
  raw.elements[0].rect = { x: 480, y: 150, w: 600, h: 1050 };
  const out = sanitizeLayoutSpec(raw, { screens: SCREENS });
  const trimmed = out.issues.find((item) => item.code === "INTERFACE_TRIMMED");
  assert.ok(trimmed?.blocking, JSON.stringify(out.issues));
  assert.match(trimmed.message, /30% do trecho fica fora/);
  assert.match(trimmed.message, /443×746/);
  // A correção que o preflight indica (janela menos alta) passa e executa o MESMO trecho pedido.
  const fixed = sanitizeLayoutSpec(column(), { screens: SCREENS });
  assert.deepEqual(blockingIssues(fixed.issues), []);
});

test("layout: tela ilegível na caixa pedida é barrada com a largura máxima legível; o recorte nunca é cortado pelo centro", () => {
  const raw = column({ elements: [E({ id: "tela", role: "interface", rect: { x: 500, y: 120, w: 530, h: 700 }, source: "S2", region: { x: 0.075, y: 0.13, w: 0.5, h: 0.82 }, frame: "card" }), E({ id: "t", role: "headline", rect: { x: 56, y: 150, w: 400, h: 400 } })] });
  const out = sanitizeLayoutSpec(raw, { screens: SCREENS });
  const illegible = out.issues.find((item) => item.code === "INTERFACE_ILLEGIBLE");
  assert.ok(illegible?.blocking);
  assert.match(illegible.message, /9\.6 px/);
  assert.match(illegible.message, /até 551 px/);
  // Caixa alta para uma captura larga: o recorte começa no início da região (a leitura começa à esquerda).
  const fit = fitInterfaceRegion({ x: 0.1, y: 0, w: 0.6, h: 1 }, { width: 1232, height: 746 }, interfaceViewport({ x: 0, y: 0, w: 600, h: 1050 }, "browser"));
  assert.equal(fit.crop.x, Math.round(0.1 * 1232));
  assert.ok(fit.trimmed);
});

test("layout: sobreposição só declarada; ponto focal sem concorrente maior; logo e chamada ausentes encaixadas e REGISTRADAS", () => {
  const overlap = column();
  overlap.elements[1].rect = { x: 400, y: 320, w: 400, h: 300 };
  assert.ok(codes(blockingIssues(sanitizeLayoutSpec(overlap, { screens: SCREENS }).issues)).includes("OVERLAP"));
  const declared = { ...overlap, overlaps: [{ a: "titulo", b: "tela", reason: "título invade a janela de propósito" }] };
  assert.ok(!codes(blockingIssues(sanitizeLayoutSpec(declared, { screens: SCREENS }).issues)).includes("OVERLAP"));
  const competing = column({ focal: "tela" });
  competing.elements.push(E({ id: "tela2", role: "interface", rect: { x: 0, y: 0, w: 1080, h: 600 }, source: "S2", region: { x: 0, y: 0, w: 0.6, h: 0.4 } }));
  assert.ok(codes(sanitizeLayoutSpec(competing, { screens: SCREENS }).issues).includes("FOCAL_COMPETITION"));
  const bare = column();
  bare.elements = bare.elements.filter((item) => !["logo", "cta"].includes(item.role));
  const placed = sanitizeLayoutSpec(bare, { screens: SCREENS, cta: "Conheça pelo link da bio" });
  assert.ok(placed.spec.elements.some((item) => item.role === "logo"));
  assert.ok(placed.spec.elements.some((item) => item.role === "cta"));
  assert.ok(placed.adjustments.some((line) => /logo ausente/.test(line)) && placed.adjustments.some((line) => /chamada da pauta/.test(line)));
  // Rótulo com afirmação fora da pauta: recusado e registrado (não some calado).
  const labeled = column();
  labeled.elements.push(E({ id: "selo", role: "label", rect: { x: 56, y: 60, w: 300, h: 50 }, text: "3x mais vendas" }));
  const checked = sanitizeLayoutSpec(labeled, { screens: SCREENS, checkLabel: (text) => (/\d/.test(text) ? "número fora da pauta" : undefined) });
  assert.ok(checked.issues.some((item) => item.code === "LABEL_REJECTED"));
  // Obrigatório: sem tela real quando a peça exige → bloqueio.
  const noScreen = column();
  noScreen.elements = noScreen.elements.filter((item) => item.role !== "interface");
  assert.ok(codes(blockingIssues(sanitizeLayoutSpec(noScreen, { screens: SCREENS, requireInterface: true }).issues)).includes("MISSING_INTERFACE"));
});

test("mustShow: frase localizada amplia o trecho (registrado); frase que a leitura não achou = NÃO CONFIRMADA (a revisão visual confere), sem bloquear", () => {
  const boxes = [{ word: "escolhidos", x: 22, y: 8, w: 240, h: 50 }, { word: "com", x: 270, y: 8, w: 90, h: 50 }, { word: "intencao", x: 370, y: 8, w: 215, h: 50 }, { word: "refinar", x: 60, y: 334, w: 60, h: 16 }, { word: "busca", x: 124, y: 334, w: 50, h: 16 }];
  const title = locatePhrase(boxes, "Escolhidos com intenção.");
  assert.deepEqual(title, { x: 22, y: 8, w: 563, h: 50 });
  assert.equal(locatePhrase(boxes, "Fale com a gente"), undefined);
  const grown = regionWithMustShow({ x: 0.3, y: 0.3, w: 0.2, h: 0.2 }, [{ text: "Escolhidos com intenção.", box: title }], { width: 1232, height: 746 });
  assert.ok(grown.expanded && grown.region.x < 0.03 && grown.region.y < 0.01);
  const { spec } = sanitizeLayoutSpec(column(), { screens: SCREENS });
  const applied = applyMustShow(spec, { tela: [{ text: "Escolhidos com intenção.", box: title }, { text: "Fale com a gente" }] }, SCREENS);
  // 09/12/2026 (prova 028c): o OCR não leu "Todos" numa pílula escura que ESTAVA na captura. Ausência de leitura não
  // prova ausência do texto — vira item a conferir na revisão visual, não bloqueio.
  const unconfirmed = applied.issues.find((item) => item.code === "MUST_SHOW_UNCONFIRMED");
  assert.ok(unconfirmed && !unconfirmed.blocking && /Fale com a gente/.test(unconfirmed.message), JSON.stringify(applied.issues));
  assert.ok(!applied.issues.some((item) => item.code === "MUST_SHOW_ABSENT"));
});

test("mustShow com sangria: frase localizada que cai FORA do quadro bloqueia (MUST_SHOW_OFF_CANVAS) com a medida", () => {
  const raw = column();
  // Janela sangrando à direita: metade da tela fica fora do quadro.
  raw.elements[0] = { ...raw.elements[0], rect: { x: 600, y: 300, w: 900, h: 545 }, region: { x: 0, y: 0, w: 1, h: 1 }, frame: "none" };
  const { spec, issues } = sanitizeLayoutSpec(raw, { screens: SCREENS });
  assert.ok(!codes(blockingIssues(issues)).includes("OUT_OF_CANVAS"), "sangria de até 65% é recurso, não erro: " + JSON.stringify(issues));
  const right = { x: 1100, y: 300, w: 120, h: 30 };
  const left = { x: 40, y: 300, w: 120, h: 30 };
  const outside = applyMustShow(spec, { tela: [{ text: "Fale com a gente", box: right }] }, SCREENS);
  assert.ok(outside.issues.some((item) => item.code === "MUST_SHOW_OFF_CANVAS" && item.blocking), JSON.stringify(outside.issues));
  const inside = applyMustShow(spec, { tela: [{ text: "Catálogo", box: left }] }, SCREENS);
  assert.ok(!inside.issues.some((item) => item.code === "MUST_SHOW_OFF_CANVAS"), JSON.stringify(inside.issues));
});

test("Diretor: brief e schema da composição livre (só peça única), conferência na seleção e registro da estrutura", () => {
  const idea = { title: "Loja sob encomenda", keyMessage: "Apresente o catálogo.", cta: "Conheça pelo link da bio", caption: "Legenda." };
  const base = { medium: "image", brand: { name: "Marca" }, idea, instructions: [], inventory: materialInventory({ medium: "image", screens: 2, logo: true }), screens: SCREENS.map((item) => ({ key: item.key, label: item.id })) };
  const free = briefFromIdea({ ...base, layout: { screens: SCREENS, hasCta: true } });
  assert.equal(free.schema, imageLayoutDirectionSchema);
  assert.match(free.prompt, /COMPOSIÇÃO \(em layout, decisão sua/);
  assert.match(free.prompt, /S1 1232×746/);
  const archetype = briefFromIdea(base);
  assert.ok(!("layout" in archetype.schema.properties), "sem composição livre: schema antigo (carrossel, vídeo)");
  const concept = (id) => ({ id, name: `Conceito ${id}`, language: "demonstração", idea: "Catálogo real em coluna.", hook: "h", story: "s", reveal: "r", closing: "c", visualDevice: "coluna", resources: [], usesRealisticFootage: false, impact: 4, originality: 4, feasibility: 4, brandFit: 4, clarity: 5 });
  const raw = { intent: "", objective: "", emotion: "confiança", audienceInsight: "", requiredCovered: [], concepts: ["A", "B", "C"].map(concept), chosen: "A", rationale: "", mustShow: [], typography: { face: "sora", case: "sentence", accentWord: "" },
    staging: { screenUse: "window", device: "none", screenId: "S1", region: { x: 0, y: 0, w: 0.5, h: 1 }, framing: "", reason: "", slides: [] }, layout: column() };
  const direction = selectCreativeDirection(raw, { inventory: { footage: false }, screens: SCREENS, copySource: "Loja sob encomenda", layout: { screens: SCREENS, cta: idea.cta } });
  assert.ok(direction.layout?.spec);
  assert.deepEqual(blockingIssues(direction.layout.issues), []);
  const record = directionRecord(direction);
  assert.match(record.layout.signature, /^livre:s:/);
  assert.match(layoutSummary(direction.layout.spec), /tela real S1 em x 44–100%/);
});

// ---------------------------------------------------------------- renderizador (executa exatamente a especificação)

const PROFILE = { identity: { colors: [{ name: "Roxo", hex: "#9333EA", role: "PRIMARY" }, { name: "Lavanda", hex: "#B990FC", role: "ACCENT" }, { name: "Preto tecnológico", hex: "#0B0F19" }, { name: "Branco", hex: "#FFFFFF" }], typography: { family: "SANS" }, notes: "" } };
async function capture(width, height) {
  const rows = Array.from({ length: Math.floor(height / 34) }, (_, index) => `<text x="24" y="${40 + index * 34}" font-family="Arial" font-size="15" fill="#222">Linha de interface ${index + 1} com texto de menu e botão</text>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#F6F3EE"/>${rows}<rect x="${width * 0.6}" y="80" width="${width * 0.3}" height="${height * 0.5}" fill="#C9A27E"/></svg>`;
  return (await sharp(Buffer.from(svg)).png().toBuffer()).toString("base64");
}
async function scene() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1536"><rect width="100%" height="100%" fill="#1B1626"/><rect x="200" y="700" width="420" height="520" rx="30" fill="#7B2FD0"/></svg>`;
  return (await sharp(Buffer.from(svg)).png().toBuffer()).toString("base64");
}
async function logo() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200"><rect x="60" y="50" width="480" height="100" rx="20" fill="#F4F4F4"/></svg>`;
  return (await sharp(Buffer.from(svg)).png().toBuffer()).toString("base64");
}
const brandRequest = async () => ({ profile: PROFILE, logos: [{ data: await logo(), variant: "LIGHT", backgrounds: ["DARK"] }], logoConfig: { preserveWordmarkContrast: true }, headline: "Mostre o que você faz.", body: "Seu catálogo apresenta as peças.", cta: "Conheça pelo link da bio", typography: { face: "sora", case: "sentence", accentWord: "Mostre" } });
const capturesFor = async () => ({ "cap-wide": { key: "S1", data: await capture(1232, 746), width: 1232, height: 746, devicePixelRatio: 1, feature: "catalogo", form: "desktop" } });

test("renderizador: executa a coluna à direita SEM foto (a decisão que o molde descartava) — tela na caixa pedida, nenhuma imagem gerada", async () => {
  const { spec, adjustments } = sanitizeLayoutSpec(column(), { screens: SCREENS });
  const out = await renderArt({ ...(await brandRequest()), layoutSpec: spec, layoutAdjustments: adjustments, captures: await capturesFor() });
  assert.equal(out.feasibility.photo, null, "sem foto: nada de cena");
  assert.deepEqual(out.feasibility.blocking, []);
  const shown = out.feasibility.screens[0];
  assert.equal(shown.element, "tela");
  assert.ok(shown.renderedTextPx >= 12.5, `texto da tela ${shown.renderedTextPx}`);
  assert.equal(shown.sourceRegion.x, 10, "recorte a partir do início do trecho pedido");
  const telaArea = out.quality.protectedAreas.find((item) => item.kind === "key_object");
  assert.ok(telaArea.x >= 478 && telaArea.y >= 298, JSON.stringify(telaArea));
  for (const text of out.quality.texts) assert.ok(text.ink.x + text.ink.w <= 430 && text.ink.x >= 54, `${text.id} fora da coluna de texto: ${JSON.stringify(text.ink)}`);
  // Hierarquia: apoio e chamada automáticos abaixo do título.
  const size = Object.fromEntries(out.quality.texts.map((item) => [item.role, item.size]));
  assert.ok(size.support <= Math.round(size.headline * 0.56) && size.cta <= Math.round(size.headline * 0.46), JSON.stringify(size));
});

test("renderizador: a MESMA base gerada serve a três composições livres diferentes, sem gerar outra imagem", async () => {
  const base = await scene();
  const layouts = [
    { background: { kind: "photo", tone: "dark", photo: { x: 0, y: 0, w: 1080, h: 720 }, subject: "objeto roxo", subjectArea: { x: 0, y: 40, w: 560, h: 640 } }, elements: [E({ id: "tela", role: "interface", rect: { x: 600, y: 430, w: 440, h: 560 }, source: "S1", region: { x: 0.008, y: 0, w: 0.36, h: 0.7 }, frame: "card", layer: 2 }), E({ id: "titulo", role: "headline", rect: { x: 56, y: 760, w: 520, h: 250 } }), E({ id: "cta", role: "cta", rect: { x: 56, y: 1160, w: 640, h: 60 } }), E({ id: "logo", role: "logo", rect: { x: 780, y: 1220, w: 240, h: 80 }, align: "right" })], focal: "tela", overlaps: [], scrim: "none", rationale: "" },
    { background: { kind: "photo", tone: "dark", photo: { x: 0, y: 0, w: 520, h: 1350 }, subject: "objeto roxo", subjectArea: { x: 0, y: 300, w: 520, h: 700 } }, elements: [E({ id: "titulo", role: "headline", rect: { x: 570, y: 80, w: 470, h: 360 } }), E({ id: "tela", role: "interface", rect: { x: 570, y: 470, w: 470, h: 520 }, source: "S1", region: { x: 0.008, y: 0, w: 0.35, h: 0.55 }, frame: "card", layer: 2 }), E({ id: "cta", role: "cta", rect: { x: 570, y: 1160, w: 470, h: 60 } }), E({ id: "logo", role: "logo", rect: { x: 800, y: 1240, w: 240, h: 70 }, align: "right" })], focal: "tela", overlaps: [], scrim: "none", rationale: "" },
    { background: { kind: "photo", tone: "dark", photo: { x: 0, y: 0, w: 1080, h: 1350 }, subject: "objeto roxo", subjectArea: { x: 0, y: 380, w: 700, h: 700 } }, elements: [E({ id: "titulo", role: "headline", rect: { x: 56, y: 70, w: 900, h: 170 } }), E({ id: "tela", role: "interface", rect: { x: 620, y: 860, w: 420, h: 380 }, source: "S1", region: { x: 0.008, y: 0, w: 0.33, h: 0.4 }, frame: "browser", layer: 2 }), E({ id: "cta", role: "cta", rect: { x: 56, y: 1180, w: 520, h: 60 } }), E({ id: "logo", role: "logo", rect: { x: 56, y: 1250, w: 220, h: 60 } })], focal: "photo", overlaps: [], scrim: "soft", rationale: "" },
  ];
  const signatures = new Set();
  for (const raw of layouts) {
    const { spec, issues } = sanitizeLayoutSpec(raw, { screens: SCREENS });
    assert.deepEqual(blockingIssues(issues), [], JSON.stringify(issues));
    const out = await renderArt({ ...(await brandRequest()), layoutSpec: spec, captures: await capturesFor(), base, protectedAreas: [{ kind: "product", x: 19, y: 45, width: 42, height: 34 }] });
    assert.equal(out.feasibility.photo.placeholder, false);
    assert.deepEqual(out.feasibility.photo.rect, spec.background.photo);
    signatures.add(layoutSignature(spec).archetype);
  }
  assert.equal(signatures.size, 3, "três estruturas diferentes com a mesma base");
  // O pedido da foto descreve a camada (orientação, área, onde fica o assunto e o que fica calmo).
  const lines = sceneInstructionLines(sanitizeLayoutSpec(layouts[1], { screens: SCREENS }).spec).join("\n");
  assert.match(lines, /fotografia retrato, ocupando x 0–48%/);
  assert.match(lines, /Não desenhe interface/);
});

// ---------------------------------------------------------------- pipeline (ordem da correção, orçamento, recuperação)

const fullScore = Object.fromEntries(Object.keys(REVIEW_CRITERIA).map((key) => [key, 9]));
const review = (verdict, elements = [], scores = {}) => sceneReviewFromVerdict({ criteria: { ...fullScore, ...scores }, elements, objective: [], verdict, summary: "" });
const plannedSoftware = { spec: { mode: "software", subject: { kind: "feature", key: "catalogo", label: "Catálogo" }, requiredReferences: [], blockers: [], composition: { archetype: "software_scene", alternatives: [] } }, instruction: "Marca: X.", screen: { headline: "Mostre o que você faz.", body: "Seu catálogo apresenta as peças.", cta: "Conheça pelo link da bio" }, transmitted: [] };
const photoLayout = () => sanitizeLayoutSpec({ background: { kind: "photo", tone: "dark", photo: { x: 0, y: 0, w: 1080, h: 720 }, subject: "objeto", subjectArea: { x: 600, y: 100, w: 400, h: 500 } }, elements: [E({ id: "tela", role: "interface", rect: { x: 560, y: 760, w: 480, h: 520 }, source: "S1", region: { x: 0.008, y: 0, w: 0.38, h: 0.6 }, frame: "card", layer: 2 }), E({ id: "titulo", role: "headline", rect: { x: 56, y: 760, w: 470, h: 300 } }), E({ id: "cta", role: "cta", rect: { x: 56, y: 1100, w: 470, h: 70 } }), E({ id: "logo", role: "logo", rect: { x: 56, y: 1220, w: 220, h: 70 } })], focal: "tela", overlaps: [], scrim: "none", rationale: "" }, { screens: SCREENS });

async function runFree({ layout = sanitizeLayoutSpec(column(), { screens: SCREENS }), reviews = [review("approve")], generateAi, locateMustShow, recapture, maxGenerations = 2 } = {}) {
  const calls = { generate: 0, review: 0, generateArgs: [], reviewArgs: [] };
  const result = await produceFreeScreen({
    planned: plannedSoftware, brand: await brandRequest(), layout, captures: await capturesFor(), history: [], render: (request) => renderArt(request),
    generateAi: async (args) => { calls.generate += 1; calls.generateArgs.push(args); return generateAi ? generateAi(args) : { base: await scene(), layout: "top", logoPlacement: "bottom_right", protectedAreas: [] }; },
    reviewScene: async (args) => { calls.reviewArgs.push(args); return reviews[Math.min(calls.review++, reviews.length - 1)]; }, locateMustShow, recapture, maxGenerations,
  });
  return { result, calls };
}

test("pipeline livre: composição sem foto não gera imagem; revisão aprova; a composição usada é devolvida", async () => {
  const { result, calls } = await runFree();
  assert.equal(result.ok, true, result.reason);
  assert.equal(calls.generate, 0);
  assert.equal(calls.review, 1);
  assert.match(result.archetype, /^livre:s:/);
  assert.ok(result.attempts.some((item) => item.outcome === "preflight_pass"));
});

test("pipeline livre: bloqueio geométrico volta ao Diretor ANTES de gerar (layoutBlocked), sem revisão nem geração", async () => {
  const raw = column();
  raw.elements[0].rect = { x: 480, y: 150, w: 600, h: 1050 };
  const { result, calls } = await runFree({ layout: sanitizeLayoutSpec(raw, { screens: SCREENS }) });
  assert.equal(result.ok, false);
  assert.equal(result.layoutBlocked, true);
  assert.ok(result.issues.some((item) => item.code === "INTERFACE_TRIMMED"));
  assert.equal(calls.generate + calls.review, 0);
});

test("pipeline livre: frase exigida não lida → recaptura local; sem recaptura → segue e a revisão visual CONFERE (não bloqueia)", async () => {
  const raw = column();
  raw.elements[0].mustShow = ["Fale com a gente"];
  const layout = sanitizeLayoutSpec(raw, { screens: SCREENS });
  const locate = async (id, phrases) => phrases.map((text) => (id.endsWith("~recaptura") ? { text, box: { x: 30, y: 20, w: 200, h: 30 } } : { text }));
  const unread = await runFree({ layout, locateMustShow: locate });
  assert.equal(unread.result.ok, true, unread.result.reason);
  assert.equal(unread.calls.generate, 0);
  assert.ok(unread.calls.reviewArgs[0].checks.some((line) => /Fale com a gente/.test(line) && /não foi confirmado/.test(line)), JSON.stringify(unread.calls.reviewArgs[0].checks));
  assert.equal(unread.calls.reviewArgs[0].hasPhoto, false);
  let recaptured = 0;
  const fresh = { id: "cap-wide~recaptura", data: await capture(2560, 1600), width: 2560, height: 1600, devicePixelRatio: 2, feature: "catalogo", form: "desktop" };
  const ok = await runFree({ layout, locateMustShow: locate, recapture: async () => { recaptured += 1; return fresh; } });
  assert.equal(recaptured, 1);
  assert.ok(ok.result.localFixes.some((item) => item.code === "MUST_SHOW_RECAPTURED"));
  assert.equal(ok.calls.generate, 0);
});

test("pipeline livre: defeito LOCAL grave + conceito médio → corrige a composição primeiro (não gasta a reformulação do conceito)", async () => {
  const reject = review("reject", [{ element: "janela", problem: "trecho termina antes dos cards", severity: "grave", stage: "ativo_real" }, { element: "cena", problem: "poltrona domina", severity: "media", stage: "conceito" }], { conceito: 5 });
  const { result, calls } = await runFree({ layout: photoLayout(), reviews: [reject] });
  assert.equal(result.needsLayout, true, result.reason);
  assert.notEqual(result.needsDirector, "concept");
  assert.equal(calls.generate, 1, "a foto gerada fica para ser reaproveitada");
  assert.ok(result.generation?.base);
  // Conceito grave sem defeito local: vai ao Diretor.
  const concept = review("reject", [{ element: "ideia", problem: "não comunica a pauta", severity: "grave", stage: "conceito" }], { conceito: 3 });
  const second = await runFree({ reviews: [concept] });
  assert.equal(second.result.needsDirector, "concept");
});

test("pipeline livre: defeito FOTOGRÁFICO regenera com a correção, dentro do orçamento de gerações", async () => {
  const photo = review("reject", [{ element: "luz", problem: "objeto sem sombra de contato", severity: "grave", stage: "fotografia" }], { fotografia: 4 });
  const { result, calls } = await runFree({ layout: photoLayout(), reviews: [photo, photo, photo], maxGenerations: 2 });
  assert.equal(result.ok, false);
  assert.equal(calls.generate, 2, "nunca passa do orçamento");
  assert.match(calls.generateArgs[1].correction, /sombra de contato/);
});

test("pipeline livre: texto sobre o assunto da foto → correção LOCAL (desloca a foto) antes de revisar, sem gerar outra", async () => {
  const layout = photoLayout();
  layout.spec.elements.find((item) => item.role === "headline").rect = { x: 56, y: 300, w: 470, h: 300 };
  const { result, calls } = await runFree({ layout, generateAi: async () => ({ base: await scene(), layout: "top", logoPlacement: "bottom_right", protectedAreas: [{ kind: "product", x: 0, y: 20, width: 60, height: 40 }] }) });
  assert.equal(calls.generate, 1);
  assert.ok(result.localFixes.some((item) => item.code === "TEXT_OVER_OBJECT"), JSON.stringify(result.attempts.map((item) => item.reason)));
  assert.deepEqual(sceneShiftAway([{ text: { x: 0, y: 0, w: 100, h: 100 }, area: { x: 200, y: 0, w: 100, h: 100 } }]), { x: -0.8, y: 0 });
});

test("roteamento: ordem local → foto → conceito; severidade decide; sobreposição sobre objeto é defeito grave de layout", () => {
  const route = routeDiagnosis([{ element: "recorte", problem: "x", severity: "grave", stage: "ativo_real" }, { element: "ideia", problem: "y", severity: "media", stage: "conceito" }]);
  assert.equal(route.localGrave, true);
  assert.equal(correctionOrder(route), "local");
  assert.equal(correctionOrder(route, { localTried: true }), "concept");
  const photo = routeDiagnosis([{ element: "luz", problem: "x", severity: "grave", stage: "fotografia" }, { element: "ideia", problem: "y", severity: "media", stage: "conceito" }]);
  assert.equal(correctionOrder(photo), "photo");
  assert.equal(correctionOrder(routeDiagnosis([{ element: "ideia", problem: "y", severity: "grave", stage: "conceito" }])), "concept");
  const overlap = sceneReviewFromVerdict({ criteria: fullScore, elements: [], objective: [{ code: "sobreposicao_objeto", detail: "título sobre a poltrona" }], verdict: "approve", summary: "" });
  assert.equal(overlap.verdict, "reject");
  assert.ok(overlap.diagnosis.some((item) => item.stage === "layout" && item.severity === "grave"));
});

test("imagem gerada: nome errado na resposta → a imagem DESTA chamada é achada pela sessão; nunca a de outra sessão ou antiga", async () => {
  const root = await mkdtemp(join(tmpdir(), "gen-"));
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#000" } }).png().toBuffer();
  await mkdir(join(root, "thread-aaaa-1111"));
  await mkdir(join(root, "thread-bbbb-2222"));
  const started = Date.now();
  await writeFile(join(root, "thread-aaaa-1111", "exec-real.png"), png);
  await writeFile(join(root, "thread-aaaa-1111", "exec-antiga.png"), png);
  await utimes(join(root, "thread-aaaa-1111", "exec-antiga.png"), new Date(started - 3600e3), new Date(started - 3600e3));
  await writeFile(join(root, "thread-bbbb-2222", "exec-outra.png"), png);
  const found = await resolveGeneratedImage({ claimed: join(root, "thread-aaaa-1111", "exec-inexistente.png"), threadId: "thread-aaaa-1111", generatedDir: root, startedMs: started });
  assert.match(found.asset, /exec-real\.png$/);
  assert.match(found.recovered, /não existe/);
  const direct = await resolveGeneratedImage({ claimed: join(root, "thread-bbbb-2222", "exec-outra.png"), threadId: "thread-bbbb-2222", generatedDir: root, startedMs: started });
  assert.equal(direct.recovered, undefined);
  await writeFile(join(root, "thread-aaaa-1111", "falsa.png"), "não é imagem");
  await assert.rejects(() => resolveGeneratedImage({ claimed: undefined, threadId: "thread-cccc-3333", generatedDir: root, startedMs: started }), /sessão thread-cccc-3333 não tem imagens/);
  assert.deepEqual(parseCodexEvents(`${JSON.stringify({ type: "thread.started", thread_id: "thread-aaaa-1111" })}\n`).threadId, "thread-aaaa-1111");
  assert.deepEqual(pngSize(png), { width: 8, height: 8 });
});

test("briefing segue classificando igual (regressão do Diretor com a composição livre)", () => {
  assert.deepEqual(classifyBriefing({ intent: "x", instructions: ["Use uma metáfora visual forte."] }).requestedLanguages, ["metafora_visual"]);
});
