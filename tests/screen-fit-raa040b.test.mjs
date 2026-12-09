// TELA REAL NA PEÇA COMPLETA + LOGO NO LUGAR MEDIDO (09/12/2026, RA-NOVA-2026-040b reprovada por UI_ILLEGIBLE: 86% de uma
// página de computador numa tela de notebook desenhada com 633 px — texto 7,5 px; logo rosa sobre flores e fita).
// Conta única no dist (layout-spec.ts), usada pelo Diretor, pela pré-checagem antes do gasto e pela colagem na tela
// realmente desenhada; Gate distingue texto essencial (≥ 12 px) de demonstrativo; logo pela lógica oficial do render.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import sharp from "sharp";

const fixture = JSON.parse(await readFile(new URL("./fixtures/screen-fit/captura-ra-historia.json", import.meta.url), "utf8"));
const L = await import("../dist/application/creative-engine/layout-spec.js");
const { evaluateFidelityGate } = await import("../dist/application/creative-engine/creative-fidelity-gate.js");
const { briefFromIdea, materialInventory } = await import("../dist/application/creative-engine/creative-director.js");
const { uiElements, logoSpots, LOGO_SPOT } = await import("../scripts/editorial/art-studio/imgtool.mjs");
const { controlWords, captureLayout, essentialOnCapture, generatorMinShare, preflightScreen } = await import("../scripts/editorial/screen-fit.mjs");
const { fullAdEvidence, fullAdImageRequest, fullAdOps, fullAdDirectorLines, fullAdDirectorSchema } = await import("../scripts/editorial/design-studio.mjs");
const { recordedProvider } = await import("../scripts/editorial/resume-run.mjs");

const capture = fixture.capture;
const fit = async (payload) => ({ plan: L.planScreenInsert(payload) });

// ---------------------------------------------------------------- 1. planejamento do trecho (captura real S1)

test("040b: na tela realmente desenhada (633×370) o trecho fica legível pela régua do Gate, sem partir frase nem botão", () => {
  const plan = L.planScreenInsert({ capture, viewport: fixture.drawnScreen, region: fixture.director.region, words: fixture.words, elements: fixture.elements });
  assert.equal(plan.ok, true, plan.reason);
  assert.ok(plan.textPx >= L.MIN_INTERFACE_TEXT_PX, `texto ${plan.textPx}`);
  assert.equal(plan.fullyLegible, true);
  assert.deepEqual(plan.cut, []);
  assert.equal(plan.essentialSource, "inferido");
  assert.match(plan.essential[0].text, /acaso nos apresentou/);
  assert.ok(plan.essential.every((item) => item.inside));
  // O trecho pedido (86% da página) é que dava 7,5 px — o ajuste fica registrado.
  assert.ok(plan.crop.w < 0.86 * capture.width);
  assert.ok(plan.adjustments.some((item) => /legível/.test(item)));
});

test("tela pequena: só o essencial legível (≥ 12,5 px medido); o resto vira demonstração — e numa tela minúscula, recusa com o tamanho que o essencial pede", () => {
  const small = L.planScreenInsert({ capture, viewport: { w: 300, h: 175 }, region: fixture.director.region, words: fixture.words, elements: fixture.elements });
  assert.equal(small.ok, true, small.reason);
  assert.equal(small.fullyLegible, false);
  assert.ok(small.essentialTextPx >= L.MIN_INTERFACE_TEXT_PX);
  const tiny = L.planScreenInsert({ capture, viewport: { w: 90, h: 53 }, region: fixture.director.region, words: fixture.words, elements: fixture.elements });
  assert.equal(tiny.ok, false);
  assert.match(tiny.reason, /só fica legível numa tela de ≥ \d+ px/);
  assert.ok(tiny.minViewportWidth > 90);
});

test("essencial declarado que a captura não mostra: recusa (nada é inventado); o que ela mostra, inclusive o rótulo do botão, é localizado", () => {
  const missing = L.planScreenInsert({ capture, viewport: fixture.drawnScreen, words: fixture.words, essential: [{ text: "Pague em 12x sem juros" }] });
  assert.equal(missing.ok, false);
  assert.match(missing.reason, /nada é inventado/);
  // Rótulo do botão lido no recorte ampliado (3×) volta às coordenadas da captura e entra como palavras.
  const element = { x: 1450, y: 1029, w: 424, h: 86, scale: 3 };
  const words = [...fixture.words, ...controlWords([element], [[{ word: "ver", x: 150, y: 90, w: 80, h: 60 }, { word: "lista", x: 260, y: 90, w: 120, h: 60 }, { word: "presentes", x: 470, y: 90, w: 280, h: 60 }]])];
  const found = essentialOnCapture(["Ver lista de presentes", "Promoção relâmpago"], words);
  assert.ok(found[0].box, "o botão é achado pelo rótulo lido");
  assert.ok(found[0].box.x >= 1450 && found[0].box.y >= 1029);
  assert.equal(found[1].box, undefined);
});

test("rótulo do botão com a 1ª palavra perdida pelo OCR (leitura REAL: \"Ver\" confiança 50, \"de\" curta) ainda é localizado; 1 palavra de 3 não basta", () => {
  // tesseract psm 7 no recorte 3× do botão da S1 (servidor, 09/12): Ver(50) lista(96) de(97) presentes(83) → sobram 2 palavras.
  const element = { x: 1450, y: 1029, w: 424, h: 86, scale: 3 };
  const words = [...fixture.words, ...controlWords([element], [[{ word: "lista", x: 260, y: 90, w: 120, h: 60 }, { word: "presentes", x: 470, y: 90, w: 280, h: 60 }]])];
  const found = essentialOnCapture(["Ver lista de presentes"], words);
  assert.ok(found[0].box, "lista + presentes = 2 de 3 palavras em ordem");
  assert.ok(found[0].box.x >= 1450 && found[0].box.y >= 1029);
  const one = essentialOnCapture(["Ver lista de presentes"], [...fixture.words, ...controlWords([element], [[{ word: "presentes", x: 470, y: 90, w: 280, h: 60 }]])]);
  assert.equal(one[0].box, undefined, "1 palavra de 3 não prova a frase");
});

test("controle da interface nunca fica partido pela borda do trecho", () => {
  const element = fixture.elements[0];
  const plan = L.planScreenInsert({ capture, viewport: { w: 700, h: 420 }, region: { x: element.x / capture.width - 0.05, y: (element.y + element.h / 2) / capture.height - 0.3, w: 0.45, h: 0.3 }, words: fixture.words, elements: fixture.elements });
  const crop = plan.crop;
  const shared = Math.max(0, Math.min(crop.x + crop.w, element.x + element.w) - Math.max(crop.x, element.x)) * Math.max(0, Math.min(crop.y + crop.h, element.y + element.h) - Math.max(crop.y, element.y));
  assert.ok(shared === 0 || shared >= element.w * element.h * 0.999, "botão inteiro ou fora");
});

test("bloco vizinho só tocado pela caixa (vão entre colunas, nenhuma palavra no trecho) não conta como cortado", () => {
  // Bloco em L: duas palavras distantes; a caixa do bloco cobre o vão, onde fica o trecho — nada dele aparece.
  const words = [
    { word: "titulo", x: 100, y: 100, w: 300, h: 60 },
    { word: "coluna", x: 100, y: 400, w: 120, h: 24 }, { word: "esquerda", x: 230, y: 400, w: 160, h: 24 },
    { word: "rodape", x: 100, y: 440, w: 120, h: 24 }, { word: "direita", x: 1500, y: 440, w: 140, h: 24 },
  ];
  const lines = L.screenTextLines(words);
  const blocks = L.screenTextBlocks(lines);
  const plan = L.planScreenInsert({ capture: { width: 1800, height: 1000, devicePixelRatio: 1 }, viewport: { w: 900, h: 300 }, region: { x: 0, y: 0, w: 0.5, h: 0.3 }, words });
  assert.ok(blocks.length >= 1);
  assert.equal(plan.cut.filter((item) => /bloco pela metade/.test(item) && !/titulo/.test(item)).length, 0, plan.cut.join("; "));
});

test("essencial maior que o trecho possível na proporção da tela: motivo honesto (proporção), sem pedir tela 'maior' contraditória", () => {
  const words = [{ word: "painel", x: 50, y: 50, w: 900, h: 700 }];
  const declared = L.planScreenInsert({ capture: { width: 1000, height: 800, devicePixelRatio: 1 }, viewport: { w: 633, h: 370 }, essential: [{ text: "painel", box: words[0] }], words });
  assert.equal(declared.ok, false);
  assert.match(declared.reason, /não cabe num trecho com a proporção da tela/);
  assert.equal(declared.minViewportWidth, 0);
  // Inferido (palpite) não escolhe um bloco impossível: fica com o maior que cabe.
  const small = { word: "rotulo", x: 100, y: 780, w: 200, h: 16 };
  const inferred = L.planScreenInsert({ capture: { width: 1000, height: 800, devicePixelRatio: 1 }, viewport: { w: 633, h: 370 }, words: [words[0], small] });
  assert.doesNotMatch(String(inferred.reason ?? ""), /só fica legível numa tela/, "o motivo não pode pedir tela menor do que a que já existe");
  assert.notEqual(inferred.essential[0]?.text, "painel");
});

test("conteúdo de cada tela para o Diretor: blocos com corpo e posição em frações", () => {
  const lines = L.screenContentLines([{ key: "S1", width: capture.width, height: capture.height, words: fixture.words }]);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^S1: "acaso nos apresentou/);
  assert.match(lines[0], /corpo \d+ px; x 0,\d+–0,\d+, y/);
});

// ---------------------------------------------------------------- 2. pré-checagem antes do gasto

test("pré-checagem: tela planejada pequena demais mas viável maior → o gerador recebe o tamanho mínimo; essencial ausente → bloqueia", async () => {
  const layout = { words: fixture.words, elements: fixture.elements };
  // A 040b: notebook planejado em ~76% da largura e trecho de 86% da página.
  const ok = await preflightScreen({ insert: { use: true, box: { x: 0.12, y: 0.27, w: 0.76, h: 0.33 }, crop: fixture.director.region, essential: [] }, capture, layout, fit });
  assert.equal(ok.ok, true, ok.reason);
  assert.ok(ok.minShare >= 0.6 && ok.minShare <= 0.95, `mínimo ${ok.minShare}`);
  const blocked = await preflightScreen({ insert: { use: true, box: { x: 0.3, y: 0.3, w: 0.4, h: 0.25 }, crop: fixture.director.region, essential: ["Frete grátis hoje"] }, capture, layout, fit });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.blocking, true);
  assert.match(blocked.reason, /nada é inventado/);
  // Tela planejada minúscula: a pré-checagem pede uma maior ao gerador (quando cabe no quadro).
  const enlarged = await preflightScreen({ insert: { use: true, box: { x: 0.45, y: 0.45, w: 0.1, h: 0.06 }, crop: fixture.director.region, essential: [] }, capture, layout, fit });
  assert.equal(enlarged.ok, true, enlarged.reason);
  assert.ok(enlarged.enlarged.w > 108);
  assert.ok(enlarged.minShare * 1080 >= enlarged.plan.minViewportWidth - 1);
  assert.equal(generatorMinShare({ minViewportWidth: 2000 }, 1000), 0.95);
});

test("pedido ao gerador: tamanho mínimo da tela em proporção do quadro (sem coordenada nem caixa)", () => {
  const request = fullAdImageRequest({ direction: "Notebook sobre a mesa com flores.", copy: { headline: "Uma página para contar a história de vocês" }, brandName: "Rumo ao Altar", logoCorner: "bottom_left", screenInsert: { use: true, box: { x: 0.12, y: 0.27, w: 0.76, h: 0.33 } }, screenMinShare: 0.66, canvas: { exact: true } });
  assert.match(request.prompt, /- TELA: [^\n]*no mínimo cerca de 66% da largura da imagem/);
  assert.doesNotMatch(request.prompt.split("- TELA:")[1], /\d+ ?px|x ?= ?\d/);
});

test("Diretor: screen_insert pede as frases essenciais e explica a legibilidade pelo tamanho; schema exige essential", () => {
  const lines = fullAdDirectorLines({ captures: ["S1"], exclusive: true }).join("\n");
  // 09/12/2026 (G4): o essencial depende da finalidade da tela — na prova, até 3 frases da função; na demonstração, 1 prova curta.
  assert.match(lines, /na prova, até 3 frases da função/);
  assert.match(lines, /mantém INTEIRAS e LEGÍVEIS/);
  assert.match(lines, /largura da tela na peça \(box\.w × 1080 px\)/);
  const schema = fullAdDirectorSchema.properties.screen_insert;
  assert.ok(schema.required.includes("essential"));
});

test("Diretor recebe tamanho e legibilidade das telas fora da composição livre (sem repetir quando há layout)", () => {
  const base = { medium: "image", brand: { name: "Rumo ao Altar" }, idea: { title: "Site do casal" }, instructions: [], inventory: materialInventory({ medium: "image", screens: 1, logo: true }),
    screens: [{ key: "S1", label: "Nossa história", form: "desktop", width: 2560, height: 1600, devicePixelRatio: 2 }] };
  const plain = briefFromIdea(base).prompt;
  assert.match(plain, /TAMANHO E LEGIBILIDADE DAS TELAS/);
  assert.match(plain, /S1 2560×1600 px, densidade 2×/);
  const withLayout = briefFromIdea({ ...base, layout: { screens: [{ key: "S1", id: "a", width: 2560, height: 1600, devicePixelRatio: 2 }] } }).prompt;
  assert.doesNotMatch(withLayout, /TAMANHO E LEGIBILIDADE DAS TELAS \(medidas reais, conta do motor/);
});

// ---------------------------------------------------------------- 3. Quality Gate: essencial × demonstrativo

const softwareSpec = { mode: "software", subject: { kind: "product" }, requiredReferences: [], blockers: [] };
const screenEvidence = (screen) => ({ operation: "ai_generation", transmittedReferenceIds: [], screen: { composited: true, captureId: "c1", luminanceStd: 0.2, edgeDensity: 0.2, ...screen }, logo: { ok: true } });

test("Gate: limite de 12 px mantido para o essencial; demonstrativo menor vira aviso; essencial partido reprova", () => {
  const legacy = evaluateFidelityGate(softwareSpec, screenEvidence({ renderedTextPx: 7.5 }));
  assert.ok(legacy.failures.some((item) => item.code === "UI_ILLEGIBLE"), "sem medida do essencial: régua antiga (7,5 px reprova)");
  const demo = evaluateFidelityGate(softwareSpec, screenEvidence({ renderedTextPx: 9.4, essentialTextPx: 18.6, essentialComplete: true, essential: ["o acaso nos apresentou"] }));
  assert.ok(!demo.failures.some((item) => item.code === "UI_ILLEGIBLE"));
  assert.ok(demo.warnings.some((item) => /demonstrativo/.test(item)));
  const small = evaluateFidelityGate(softwareSpec, screenEvidence({ renderedTextPx: 9.4, essentialTextPx: 11.9, essentialComplete: true }));
  assert.ok(small.failures.some((item) => item.code === "UI_ILLEGIBLE"), "essencial < 12 px reprova (limite intacto)");
  const cut = evaluateFidelityGate(softwareSpec, screenEvidence({ renderedTextPx: 13, essentialTextPx: 20, essentialComplete: false, essential: ["ver lista de presentes"] }));
  assert.ok(cut.failures.some((item) => item.code === "UI_ESSENTIAL_CUT"));
});

test("evidência da peça completa leva o essencial medido na escala REAL da colagem", () => {
  const plan = L.planScreenInsert({ capture, viewport: fixture.drawnScreen, region: fixture.director.region, words: fixture.words, elements: fixture.elements });
  const results = [{ file: "enquadrada.png" }, { box: { left: 216, top: 362, width: 633, height: 370 }, crop: { left: plan.crop.x, top: plan.crop.y, width: plan.crop.w, height: plan.crop.h } }, { box: { x: 876, y: 332, w: 150, h: 147 }, variant: "kit/public/logo-1.png", placement: { chosen: "right_y30", calm: true, why: "medido", complexity: 0.08 }, treatment: "mono", logoCheck: { ok: true } }];
  const evidence = fullAdEvidence(results, { id: "c1", key: "S1", devicePixelRatio: 2 }, { plan });
  const screen = evidence.screens[0];
  assert.ok(Math.abs(screen.essentialTextPx - plan.essentialTextPx) < 0.6);
  assert.equal(screen.essentialComplete, true);
  assert.ok(screen.scale * 13 * 2 >= 12.4);
  assert.equal(evidence.logo.ok, true);
  assert.equal(evidence.logo.placement, "right_y30");
  assert.match(evidence.logo.detail, /\(monocromática\) em right_y30/);
});

test("montagem: cola o trecho planejado na tela localizada; tela desenhada pequena demais (plano reprovado) = nada colado; logo automático fora do texto e da tela", () => {
  const inventory = { captures: [{ file: "M1.jpg", id: "c1", key: "S1" }], logos: [{ file: "logo-1.png", variant: "PRIMARY", backgrounds: ["LIGHT"] }, { file: "logo-negativo.png", variant: "NEGATIVE", backgrounds: ["DARK"], derived: true }, { file: "logo-1-sem-margem.png", trimmedFrom: "logo-1.png", derived: true }] };
  const answer = { screen_insert: { use: true, material: "S1", box: { x: 0.2, y: 0.27, w: 0.59, h: 0.27 }, crop: fixture.director.region }, logo_corner: "bottom_left" };
  const snap = { found: true, rect: { x: 216, y: 362, w: 633, h: 370 }, box: { x: 0.2, y: 0.268, w: 0.586, h: 0.274 }, radius: 6 };
  const plan = { ok: true, region: { x: 0.486, y: 0.118, w: 0.514, h: 0.48 } };
  const avoid = [{ x: 210, y: 60, w: 660, h: 280, kind: "texto" }, { ...snap.rect, kind: "tela" }];
  const { ops } = fullAdOps({ raw: "r/bruta.png", answer, inventory, kitPublic: "kit/public", out: "r", frame: { mode: "resize" }, screen: { snap, plan }, logo: { auto: true, avoid, logoConfig: {} } });
  const paste = ops.find((item) => item.op === "paste");
  assert.deepEqual(paste.crop, plan.region);
  assert.deepEqual(paste.box, snap.box);
  assert.equal(paste.snap, undefined, "a tela já foi localizada e medida");
  const logo = ops.at(-1);
  assert.equal(logo.placement, "auto");
  assert.deepEqual(logo.avoid, avoid);
  assert.deepEqual(logo.logos.map((item) => item.variant), ["PRIMARY", "NEGATIVE"], "sem a cópia sem margem (o render apara)");
  const rejected = fullAdOps({ raw: "r/bruta.png", answer, inventory, kitPublic: "kit/public", out: "r", frame: { mode: "resize" }, screen: { snap, plan: { ok: false, reason: "pequena" } }, logo: { auto: true, avoid } });
  assert.equal(rejected.ops.find((item) => item.op === "paste"), undefined);
  assert.match(rejected.ops.at(-1).in, /^r[\\/]enquadrada\.png$/);
});

// ---------------------------------------------------------------- 4. logo no lugar medido e controles pelos pixels

test("logo: canto do Diretor sobre fundo carregado é recusado; vai para o lugar calmo da borda, fora do texto e da tela", () => {
  // Esquerda "florida" (amplitude alta), direita parede lisa; texto no topo central; tela no meio.
  const measure = (rect) => (rect.x < 400 ? { mean: 0.5, p10: 0.15, p90: 0.85, detail: 0.05 } : { mean: 0.62, p10: 0.6, p90: 0.64, detail: 0.004 });
  const contrastOf = (stats) => (stats.p90 - stats.p10 > 0.3 ? 3.7 : 2.4);
  const avoid = [{ x: 210, y: 60, w: 660, h: 280 }, { x: 228, y: 372, w: 630, h: 363 }];
  const pick = logoSpots({ size: { w: 150, h: 147 }, avoid, prefer: "bottom_left", measure, contrastOf });
  assert.equal(pick.spots.find((s) => s.name === "bottom_left").ok, false);
  assert.match(pick.spots.find((s) => s.name === "bottom_left").reason, /fundo carregado/);
  assert.ok(pick.chosen.complexity <= LOGO_SPOT.maxComplexity);
  assert.ok(pick.chosen.rect.x >= 400);
  assert.equal(pick.calm, true);
  assert.match(pick.why, /tratamento oficial/);
  // Canto do Diretor calmo e com contraste: fica nele.
  const calmAll = logoSpots({ size: { w: 150, h: 147 }, avoid: [], prefer: "bottom_left", measure: () => ({ mean: 0.9, p10: 0.88, p90: 0.92, detail: 0.002 }), contrastOf: () => 5 });
  assert.equal(calmAll.chosen.name, "bottom_left");
  assert.equal(calmAll.why, "canto do Diretor aprovado na medição");
  // Posição fixa da marca vale (a medição vira aviso).
  const fixed = logoSpots({ size: { w: 150, h: 147 }, avoid: [], prefer: "bottom_left", fixed: "top_right", measure, contrastOf });
  assert.equal(fixed.chosen.name, "top_right");
  assert.match(fixed.why, /posição fixa da marca/);
});

test("controles pelos pixels: botão sólido com rótulo é achado; degradê sem rótulo e bloco de texto não", async () => {
  const width = 800, height = 500;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#fdf8f5"/>
    <rect x="120" y="300" width="260" height="56" rx="28" fill="#b46c79"/><text x="250" y="336" font-size="22" font-family="sans-serif" font-weight="bold" fill="#ffffff" text-anchor="middle">Ver lista de presentes</text>
    <text x="120" y="120" font-size="26" font-family="serif" fill="#222">O acaso nos apresentou.</text>
    <defs><linearGradient id="g"><stop offset="0" stop-color="#2a2a2a"/><stop offset="1" stop-color="#3a3a3a"/></linearGradient></defs><rect x="500" y="300" width="120" height="50" fill="url(#g)"/></svg>`;
  const { data, info } = await sharp(Buffer.from(svg)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const found = uiElements(data, info.width, info.height, { channels: info.channels });
  assert.equal(found.length, 1, JSON.stringify(found));
  assert.ok(Math.abs(found[0].x - 120) <= 3 && Math.abs(found[0].y - 300) <= 3 && Math.abs(found[0].w - 260) <= 4);
});

test("leitura de layout: palavras da página + rótulo de cada controle (psm 7 no recorte) nas coordenadas da captura", async () => {
  const calls = [];
  const ocr = async (file, opts) => { calls.push([file, opts?.psm ?? 11]); return file.endsWith("controle-1.png") ? [{ word: "presentes", x: 470, y: 90, w: 280, h: 60 }] : [{ word: "acaso", x: 10, y: 10, w: 50, h: 20 }]; };
  const layout = await captureLayout({ file: "/w/tela-1.png", elements: [{ x: 1450, y: 1029, w: 424, h: 86, scale: 3, path: "/w/controle-1.png" }], ocr });
  assert.deepEqual(calls, [["/w/tela-1.png", 11], ["/w/controle-1.png", 7]]);
  assert.deepEqual(layout.elements, [{ x: 1450, y: 1029, w: 424, h: 86 }]);
  assert.deepEqual(layout.words[1], { word: "presentes", x: 1607, y: 1059, w: 93, h: 20, control: true });
});

// ---------------------------------------------------------------- 5. recomposição da execução gravada e fiação do piloto

test("recomposição: Diretor gravado; etapa sem resposta gravada (revisão da arte nova) vai ao provedor ao vivo; sem `live`, falha como antes", async () => {
  const recorded = { runId: "r1", responses: [{ file: "01-diretor.json", step: "diretor", model: "claude-opus-5-5", response: { concept: "x" } }] };
  const live = { calls: 0, remaining: 11, async ask({ step }) { this.calls += 1; return { output: { verdict: "approve" }, meta: { step, model: "claude-sonnet-5-5", inputTokens: 10, outputTokens: 5 } }; } };
  const provider = recordedProvider(recorded, { live });
  assert.deepEqual((await provider.ask({ step: "diretor" })).output, { concept: "x" });
  const review = await provider.ask({ step: "revisao-cena-r1" });
  assert.equal(review.meta.live, true);
  assert.equal(review.meta.model, "claude-sonnet-5-5");
  assert.equal(provider.calls, 2);
  await assert.rejects(recordedProvider(recorded).ask({ step: "revisao-cena-r1" }), /RETOMADA: etapa "revisao-cena-r1" sem resposta gravada/);
});

test("piloto: leitura das telas antes do Diretor, pré-checagem antes do gasto, tela medida antes de colar, render montado no imgtool", async () => {
  const src = await readFile(new URL("../scripts/editorial/codex-social-schedule.mjs", import.meta.url), "utf8");
  const preflight = src.indexOf("screenPreflight = await preflightScreen(");
  const request = src.indexOf("const request = fullAdImageRequest(", preflight);
  const spend = src.indexOf("await generateViaApi({ dir: out, prompt: request.prompt");
  assert.ok(preflight > 0 && request > preflight && spend > request, "pré-checagem → pedido → gasto");
  assert.match(src, /screenMinShare: screenPreflight\?\.minShare/);
  assert.match(src, /throw new Error\(`PREFLIGHT: tela real \$\{screenCapture\.key \?\? screenCapture\.file\}: \$\{screenPreflight\.reason\} \(nada foi gasto\)`\)/);
  const locate = src.indexOf('op: "locate_screen"');
  const paste = src.indexOf("const { ops, capture } = fullAdOps(", locate);
  assert.ok(locate > spend && paste > locate, "localiza e mede a tela desenhada antes da colagem");
  assert.match(src, /logo: \{ auto: true, avoid: logoAvoid/);
  assert.match(src, /\{ host: RENDER_FILE, at: "\/t\/render\.mjs" \}\], env: IMGTOOL_RENDER_ENV/);
  assert.match(src, /action: "screen_fit", fit: "regions"/);
  assert.ok(src.indexOf('action: "screen_fit", fit: "regions"') < src.indexOf("const strategyLines = strategyBriefLines("), "conteúdo das telas antes do Diretor");
  assert.match(src, /if \(resumeRun && resumeRecompose\) \{/);
  const backend = await readFile(new URL("../scripts/editorial/codex-social-backend.mjs", import.meta.url), "utf8");
  assert.match(backend, /if \(mode === "screen_fit"\) \{/);
  assert.match(backend, /planScreenInsert\(\{ capture:/);
  assert.match(backend, /form: item\.form, width: item\.width, height: item\.height, devicePixelRatio: item\.devicePixelRatio \}\)\),/);
});
