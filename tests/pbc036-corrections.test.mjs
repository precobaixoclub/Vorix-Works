// CORREÇÕES DA PROVA PBC-036 (08/12/2026, nota do cliente 5,5 — "parece uma apresentação de funcionalidade"): benefício
// antes da função, conceito com potencial comercial e artístico, custo TOTAL por estratégia com evidência, contexto do
// Diretor sem redundância, texto real das capturas protegido, limite nativo de imagens pagas, régua da marca com motivos e
// referências de excelência sem duplicação. Testes com a evidência da prova anterior — nenhuma imagem gerada.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const src = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const director = await import("../dist/application/creative-engine/creative-director.js");
const { evaluateFidelityGate } = await import("../dist/application/creative-engine/creative-fidelity-gate.js");
const { knowledgeForIdea, knowledgeLines, dedupeRestrictions, restrictionCovered } = await import("../scripts/editorial/brand-knowledge.mjs");
const { strategyRecord, loadStrategyHistory, appendStrategyHistory, strategyEvidenceLines, MAX_ENTRIES } = await import("../scripts/editorial/strategy-history.mjs");
const { strategyBriefLines, withStrategy, pickStrategy, STRATEGIES, assetCapacityLines } = await import("../scripts/editorial/creative-strategies.mjs");
const { productionFeasibilityLines } = await import("../scripts/editorial/production-feasibility.mjs");
const { createSpendBook, maxPaidImages, countsAsPaidImage } = await import("../scripts/editorial/openai-api-mode.mjs");
const { parseTsvBoxes, relevantCaptureWords, captureTextBrief } = await import("../scripts/editorial/capture-text.mjs");
const { coveredCaptureWords, coverSummary } = await import("../scripts/editorial/codex-social-render.mjs");
process.env.VORIX_ART_CHECKS_ONLY = "1";
const { captureCoverage, captureCoverProblems } = await import("../assets/art-kit/render-art.mjs");
const { designEvidence } = await import("../scripts/editorial/design-studio.mjs");

// ---------------------------------------------------------------- 1. benefício antes da função
test("Diretor: linha BENEFÍCIO ANTES DA FUNÇÃO no briefing e benefit obrigatório no schema (sem inventar benefício)", () => {
  assert.match(director.BENEFIT_LINE, /vende o que o público GANHA/);
  assert.match(director.BENEFIT_LINE, /nunca invente um/);
  assert.match(director.BENEFIT_LINE, /só é o argumento principal quando a pauta pede exatamente ela/);
  const briefing = { intent: "vender", required: [], preferences: [], suggestions: [], free: [], requestedLanguages: [] };
  const lines = director.creativeBriefLines({ medium: "image", brand: { name: "Preço Baixo Club" }, idea: { title: "Pauta", keyMessage: "Compare ofertas de várias lojas" }, briefing, inventory: director.materialInventory({ medium: "image", screens: 3, logo: true }) });
  assert.ok(lines.some((line) => line.startsWith("BENEFÍCIO ANTES DA FUNÇÃO")));
  const schema = director.creativeDirectionSchema;
  assert.ok(schema.required.includes("benefit"));
  assert.deepEqual([...schema.properties.benefit.required].sort(), ["featureIsArgument", "main", "source", "why"]);
  const concept = schema.properties.concepts.items;
  for (const key of ["interest", "perceivedBenefit", "finish", "action", "verdict"]) assert.ok(concept.required.includes(key), key);
});

test("Diretor (imagem): sem decisões e referências só de vídeo no briefing estático", () => {
  const base = { brand: { name: "Marca" }, idea: { title: "Oferta do dia" }, briefing: { intent: "vender", required: [], preferences: [], suggestions: [], free: [...director.VIDEO_ONLY_DECISIONS, "composição e enquadramento"], requestedLanguages: [] }, inventory: director.materialInventory({ medium: "image", screens: 1, logo: true }), references: [{ name: "Vídeo de lançamento", kind: "video" }, { name: "Peça aprovada CMKV", kind: "image" }] };
  const image = director.creativeBriefLines({ ...base, medium: "image" }).join("\n");
  for (const decision of director.VIDEO_ONLY_DECISIONS) assert.doesNotMatch(image, new RegExp(decision));
  assert.doesNotMatch(image, /Vídeo de lançamento/);
  assert.match(image, /Peça aprovada CMKV/);
  assert.match(image, /composição e enquadramento/);
  const video = director.creativeBriefLines({ ...base, medium: "video", inventory: director.materialInventory({ medium: "video", screens: 1, logo: true }) }).join("\n");
  assert.match(video, /ritmo e montagem/);
});

// ---------------------------------------------------------------- 4. seleção de conceitos
test("conceito: nota comercial e artística (impacto, interesse, benefício, originalidade, acabamento, marca, ação); viabilidade e clareza só como piso", () => {
  const weights = Object.values(director.COMMERCIAL_WEIGHTS).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(weights - 1) < 1e-9);
  const full = { impact: 9, originality: 9, brandFit: 8, clarity: 7, interest: 9, perceivedBenefit: 9, finish: 8, action: 8 };
  // A mesma ideia mais "fácil" (viabilidade 10) não passa a ideia conceitual com viabilidade 7.
  const easy = { impact: 5, originality: 4, brandFit: 8, clarity: 9, interest: 5, perceivedBenefit: 6, finish: 6, action: 6 };
  assert.ok(director.conceptScore({ ...full, feasibility: 7 }) > director.conceptScore({ ...easy, feasibility: 10 }));
  // Viabilidade não altera a nota acima do piso (foto gerada conta como material).
  assert.equal(director.conceptScore({ ...full, feasibility: 6 }), director.conceptScore({ ...full, feasibility: 10 }));
  // Sem os campos novos (registros antigos): fórmula antiga, sem quebrar.
  assert.ok(Number.isFinite(director.conceptScore({ impact: 7, originality: 7, feasibility: 7, brandFit: 7, clarity: 7 })));
});

test("conceito: o registro da direção guarda por que cada conceito foi escolhido ou descartado, e o benefício", () => {
  const concept = (id, name, extra = {}) => ({ id, name, language: "metafora", idea: `${name} ideia`, visualDevice: `${name} recurso`, headlineAngle: "ganho", impact: 8, originality: 8, feasibility: 8, brandFit: 8, clarity: 8, interest: 8, perceivedBenefit: 8, finish: 8, action: 8, verdict: `${name}: motivo`, ...extra });
  const raw = { intent: "x", mandatory: [], free: [], benefit: { main: "economizar tempo", source: "pbc-ben-economizar-tempo", featureIsArgument: false, why: "a pauta fala do ganho" },
    concepts: [concept("A", "Prateleira infinita", { impact: 9, perceivedBenefit: 9 }), concept("B", "Lupa", { impact: 6 }), concept("C", "Relógio", { impact: 5 })], chosen: "A", reason: "maior benefício percebido" };
  const direction = director.selectCreativeDirection(raw, { inventory: { footage: 0 } });
  assert.ok(direction);
  const record = director.directionRecord(direction);
  assert.equal(record.benefit?.main, "economizar tempo");
  assert.equal(record.concepts.length, 3);
  assert.ok(record.concepts.every((item) => item.verdict));
  assert.equal(record.concepts.filter((item) => item.chosen).length, 1);
});

// ---------------------------------------------------------------- 6. contexto sem redundância
test("restrições: a mesma regra da pauta e da empresa entra uma vez (preço inventado, links na legenda)", () => {
  assert.ok(restrictionCovered("Nunca inventar preços, descontos ou disponibilidade", "Nunca invente preço, desconto, estoque ou condição comercial"));
  assert.ok(restrictionCovered("Nunca usar links/URLs na legenda", "Não colocar URL na legenda"));
  assert.ok(!restrictionCovered("Nunca usar a cor vermelha", "Nunca inventar preços"));
  const out = dedupeRestrictions(["Não colocar URL na legenda.", "Nunca coloque link na legenda", "Usar a logo oficial"]);
  assert.equal(out.length, 2);
  assert.ok(out.includes("Usar a logo oficial"));
  const lines = director.layeredBriefLines ? true : false;
  assert.ok(lines);
});

test("inteligência da empresa: ganhos (benefício/diferencial/problema/público) separados do que a empresa faz; restrições já cobertas saem", async () => {
  const knowledge = JSON.parse(await readFile("config/brand-knowledge/preco-baixo-club.json", "utf8"));
  const picked = knowledgeForIdea(knowledge, "comparar ofertas de diferentes lojas e economizar");
  const text = knowledgeLines(picked, { covered: ["Nunca invente preço, desconto ou disponibilidade"] }).join("\n");
  assert.match(text, /O QUE O PÚBLICO GANHA/);
  assert.match(text, /O QUE A EMPRESA FAZ/);
  assert.match(text, /liberdade artística não é liberdade de inventar informação/);
  // Os 6 benefícios do cliente: 2 novos (fonte "cliente") + 4 que já constavam — sem duplicar o mesmo benefício.
  const client = knowledge.items.filter((item) => item.source?.kind === "cliente");
  assert.deepEqual(client.map((item) => item.id), ["pbc-ben-oportunidades", "pbc-ben-historico"]);
  for (const id of ["pbc-ben-tempo", "pbc-ben-decisao", "pbc-ben-comparar", "pbc-dif-um-lugar"]) assert.ok(knowledge.items.some((item) => item.id === id), id);
  assert.ok(client.every((item) => item.category === "beneficio"));
});

test("telas iguais agrupadas e material já anexado não é descrito de novo; vídeo fora da peça estática", () => {
  const capacity = assetCapacityLines({ screens: [{ key: "S1", width: 2560, height: 1600, devicePixelRatio: 2 }, { key: "S2", width: 2560, height: 1600, devicePixelRatio: 2 }] });
  assert.equal(capacity.filter((line) => /S1|S2/.test(line)).length, 1);
  const inventory = [{ id: "m1", name: "Home PBC", type: "screenshot", seen: "página inicial com ofertas" }, { id: "m2", name: "Gravação do app", type: "screen_recording" }];
  const lines = productionFeasibilityLines(inventory, { imageGeneration: true, attached: new Map([["m1", "S1"]]), still: true }).join("\n");
  assert.match(lines, /Home PBC = S1 \(anexada e descrita acima\)/);
  assert.doesNotMatch(lines, /página inicial com ofertas/);
  assert.doesNotMatch(lines, /Gravação do app/);
});

// ---------------------------------------------------------------- 5. estratégia pelo custo total
test("estratégias: custo de cada uma, pedido de custo TOTAL, descartes justificados no schema", () => {
  assert.ok(!("barata" in STRATEGIES));
  for (const item of Object.values(STRATEGIES)) assert.ok(item.cost, "cada estratégia diz o seu custo");
  const offered = ["peca_completa_ia", "designer_programatico"];
  const text = strategyBriefLines(offered, { evidence: ["EVIDÊNCIA X"] }).join("\n");
  assert.match(text, /CUSTO TOTAL, NÃO SÓ O GASTO DIRETO/);
  assert.match(text, /EVIDÊNCIA X/);
  const schema = withStrategy({ type: "object", properties: {}, required: [] }, offered);
  const strategy = schema.properties.strategy;
  assert.ok(strategy.required.includes("discarded"));
  const picked = pickStrategy({ strategy: { id: "peca_completa_ia", reason: "melhor custo total", discarded: [{ id: "designer_programatico", reason: "custo total maior na PBC-036" }] } }, offered);
  assert.equal(picked.id, "peca_completa_ia");
  assert.equal(picked.discarded[0].id, "designer_programatico");
});

test("histórico de estratégias: semente da PBC-036 e CMKV-030b, total só completo com as duas partes, nunca zero inventado", async () => {
  const seed = JSON.parse(await readFile("config/strategy-history-seed.json", "utf8"));
  const history = seed.map(strategyRecord);
  const pbc = history.find((item) => item.idea === "PBC-NOVO-2026-036");
  assert.equal(pbc.strategy, "designer_programatico");
  assert.equal(pbc.clientGrade, 5.5);
  const cmkv = history.find((item) => item.idea?.startsWith("CMKV"));
  assert.equal(cmkv.clientApproved, true);
  assert.ok(cmkv.totalComplete);
  const unmeasured = strategyRecord({ strategy: "x", equivalentUsd: 1 });
  assert.equal(unmeasured.directUsd, null);
  assert.equal(unmeasured.totalComplete, false);
  // Prova/homologação não grava no histórico de produção.
  assert.match(src("scripts/editorial/codex-social-schedule.mjs"), /STRATEGY_HISTORY_FILE = process\.env\.VORIX_HOMOLOG_OUT \? join\(process\.env\.VORIX_HOMOLOG_OUT/);
  const lines = strategyEvidenceLines(history, ["peca_completa_ia", "designer_programatico", "producao_hibrida"], { workspaceId: pbc.workspaceId }).join("\n");
  assert.match(lines, /designer_programatico: .*desta marca/);
  assert.match(lines, /producao_hibrida: sem execução registrada ainda/);
  const dir = await mkdtemp(join(tmpdir(), "historico-"));
  const file = join(dir, "strategy-history.json");
  for (let index = 0; index < MAX_ENTRIES + 5; index += 1) await appendStrategyHistory(file, { strategy: "designer_programatico", artMean: 7 });
  assert.equal(JSON.parse(await readFile(file, "utf8")).length, MAX_ENTRIES);
  const loaded = await loadStrategyHistory(file, "config/strategy-history-seed.json");
  assert.equal(loaded.length, MAX_ENTRIES + seed.length);
});

// ---------------------------------------------------------------- 8. limite nativo de imagens pagas
test("VORIX_MAX_PAID_IMAGES: lido só como inteiro; reserva acima do limite recusada sem chamar a API", async () => {
  assert.equal(maxPaidImages({ VORIX_MAX_PAID_IMAGES: "1" }), 1);
  assert.equal(maxPaidImages({ VORIX_MAX_PAID_IMAGES: "1.5" }), undefined);
  assert.equal(maxPaidImages({}), undefined);
  const requests = [];
  const book = createSpendBook({ call: async (request) => { requests.push(request); return request.action === "ai_spend_reserve" ? { ok: true, id: `r${requests.length}`, used: {} } : { ok: true }; }, runId: "run", workspaceId: "ws", maxImages: 1 });
  const entry = await book.reserve("imagem-api", "gpt-image-2", 0.45, { provider: "openai_images" });
  assert.equal(requests[0].maxPaidImages, 1);
  assert.equal(book.canGenerateImage(), false);
  // Resultado desconhecido (erro de rede) mantém a vaga ocupada.
  await book.settle(entry, { images: 0, error: "rede" });
  assert.ok(countsAsPaidImage(entry));
  await assert.rejects(book.reserve("imagem-api-2", "gpt-image-2", 0.45, { provider: "openai_images" }), /LIMITE_IMAGENS_PAGAS/);
  assert.equal(requests.filter((item) => item.action === "ai_spend_reserve").length, 1);
  // Chamada de texto (Codex) não conta como imagem.
  await book.reserve("diretor", "gpt-5", 0.2);
});

test("VORIX_MAX_PAID_IMAGES: só a recusa comprovada (0 imagem, custo 0) libera a vaga; o backend recusa com a mesma trava", async () => {
  const book = createSpendBook({ call: async (request) => (request.action === "ai_spend_reserve" ? { ok: true, id: "r", used: {} } : { ok: true }), runId: "run", workspaceId: "ws", maxImages: 1 });
  const refused = await book.reserve("imagem-api", "gpt-image-2", 0.45, { provider: "openai_images" });
  await book.settle(refused, { images: 0, computed: { usd: 0, basis: "recusa 400 da API" } });
  assert.equal(countsAsPaidImage(refused), false);
  assert.ok(book.canGenerateImage());
  // Backend recusou pela janela de imagens (outro processo da mesma execução): erro próprio, nenhuma chamada paga.
  const blocked = createSpendBook({ call: async () => ({ ok: false, window: "images", reason: "limite de 1 imagem(ns)" }), runId: "run", workspaceId: "ws", maxImages: 1 });
  await assert.rejects(blocked.reserve("imagem-api", "gpt-image-2", 0.45, { provider: "openai_images" }), (error) => error.kind === "limite_imagens");
  const backend = src("scripts/editorial/codex-social-backend.mjs");
  const lock = backend.indexOf("pg_advisory_xact_lock(hashtext('editorial_ai_spend'))");
  const cap = backend.indexOf("Number.isInteger(request.maxPaidImages)");
  assert.ok(lock > 0 && cap > lock, "limite decidido sob a trava das reservas");
  assert.match(backend, /not \(status='settled' and coalesce\(images,0\)=0 and coalesce\(cost_usd,0\)=0\)/);
  // Rodadas de correção da peça completa param no limite, sem depender do número de rodadas.
  assert.match(src("scripts/editorial/codex-social-schedule.mjs"), /canGenerateImage\(\)[\s\S]{0,200}VORIX_MAX_PAID_IMAGES/);
});

// ---------------------------------------------------------------- 7. texto real das capturas
const TSV = ["level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
  "5\t1\t1\t1\t1\t1\t100\t200\t60\t20\t91\tVer", "5\t1\t1\t1\t1\t2\t170\t200\t80\t20\t92\toferta",
  "5\t1\t1\t1\t1\t3\t260\t200\t120\t20\t90\tMercado", "5\t1\t2\t1\t1\t1\t100\t300\t90\t24\t88\tR$1.299",
  "5\t1\t3\t1\t1\t1\t100\t400\t120\t20\t93\tCategorias", "5\t1\t3\t1\t1\t2\t240\t400\t20\t20\t30\tzz"].join("\n");

test("texto da captura: leitura com linha; relevante = número/preço, linha de fato da tela, frase exigida", () => {
  const boxes = parseTsvBoxes(TSV);
  assert.equal(boxes.length, 5, "confiança baixa fica fora");
  const words = relevantCaptureWords(boxes, { lines: ["Ver oferta no Mercado Livre"], mustShow: [] });
  const by = Object.fromEntries(words.map((item) => [item.text, item.relevant]));
  assert.equal(by.Ver, true);
  assert.equal(by["R$1.299"], true);
  assert.equal(by.Categorias, false);
  const brief = captureTextBrief(words, { width: 1280, height: 800 });
  assert.equal(brief.words[0][4], 1, "relevantes primeiro");
  assert.deepEqual([brief.w, brief.h], [1280, 800]);
});

test("compositor livre: anotação sobre texto relevante = CAPTURE_TEXT_COVERED; sobre texto não relevante = só registro; escala e rotação", () => {
  const words = relevantCaptureWords(parseTsvBoxes(TSV), { lines: ["Ver oferta no Mercado Livre"] });
  const region = { x: 0, y: 0, w: 1000, h: 1000 };
  const rect = { x: 0, y: 0, w: 500, h: 500 };
  // "oferta" (170..250, 200..220) → quadro (85..125, 100..110): ponto da anotação em cima.
  const hit = coveredCaptureWords({ words, region, rect, covers: [{ id: "cursor", rect: { x: 80, y: 90, w: 50, h: 30 } }] });
  assert.ok(hit.some((item) => item.text === "oferta" && item.relevant));
  const summary = coverSummary(hit);
  assert.equal(summary[0].relevant, true);
  // "Categorias" (não relevante) coberto: registro sem relevância.
  const soft = coverSummary(coveredCaptureWords({ words, region, rect, covers: [{ id: "selo", rect: { x: 45, y: 195, w: 70, h: 20 } }] }));
  assert.equal(soft[0].relevant, false);
  // Fora do trecho mostrado: não conta.
  assert.equal(coveredCaptureWords({ words, region: { x: 500, y: 500, w: 500, h: 500 }, rect, covers: [{ id: "x", rect }] }).length, 0);
  // Rotação de 90° leva a palavra para outro lugar: a mesma cobertura deixa de acertar.
  const turned = coveredCaptureWords({ words, region, rect, rotate: 90, covers: [{ id: "cursor", rect: { x: 80, y: 90, w: 50, h: 30 } }] });
  assert.ok(!turned.some((item) => item.text === "oferta"));
});

test("designer: máscara renderizada mede texto relevante coberto (recorte/escala/rotação do próprio Chromium) e vira CAPTURE_TEXT_COVERED no Gate", () => {
  // 3 pixels de máscara: palavra 0 da captura 0 (B=255) — 2 cobertos (arte ≠ capturas), 1 igual; palavra 1 só igual.
  const px = (list) => Uint8Array.from(list.flat());
  const mask = px([[0, 0, 255, 255], [0, 0, 255, 255], [0, 0, 255, 255], [1, 0, 255, 255], [0, 0, 0, 255]]);
  const caps = px([[10, 10, 10, 255], [10, 10, 10, 255], [10, 10, 10, 255], [10, 10, 10, 255], [0, 0, 0, 255]]);
  const art = px([[200, 200, 200, 255], [200, 200, 200, 255], [10, 10, 10, 255], [12, 10, 10, 255], [255, 0, 0, 255]]);
  const captureText = { "M1.png": { w: 10, h: 10, words: [[0, 0, 5, 2, 1, "oferta"], [5, 0, 5, 2, 0, "Categorias"]] } };
  const coverage = captureCoverage({ art, caps, mask, channels: 4 }, ["M1.png"], captureText);
  const oferta = coverage.find((item) => item.text === "oferta");
  assert.deepEqual({ visible: oferta.visible, covered: oferta.covered }, { visible: 3, covered: 2 });
  const found = captureCoverProblems(coverage, { minVisible: 1 });
  assert.equal(found.problems.length, 1);
  assert.match(found.problems[0], /^texto real da captura coberto/);
  // designEvidence separa o defeito do texto ilegível; usa a caixa VISÍVEL da tela (paleta sem falso positivo).
  const checks = { problems: found.problems, screens: [{ problems: found.problems }], probes: [{ images: [{ src: "M1.png", box: { x: -200, y: 0, w: 1400, h: 1350 }, visible: { x: 0, y: 0, w: 1080, h: 1350 }, upscale: 1, natural: { w: 1280, h: 800 } }], texts: [] }] };
  const evidence = designEvidence(checks, { captures: [{ file: "M1.png", id: "c1", key: "S1", width: 1280, height: 800 }], products: [], logos: [] });
  assert.deepEqual(evidence.screens[0].rect, { x: 0, y: 0, w: 1080, h: 1350 });
  assert.equal(evidence.text.captureCovered.length, 1);
  assert.equal(evidence.text.issues.length, 0);
  const gate = evaluateFidelityGate({ mode: "software", subject: { kind: "feature", key: "x" }, requiredReferences: [], blockers: [] }, { operation: "deterministic_composite", transmittedReferenceIds: [], text: { captureCovered: evidence.text.captureCovered, issues: [] } });
  assert.ok(gate.failures.some((item) => item.code === "CAPTURE_TEXT_COVERED"));
});

test("kit de arte: modos máscara/capturas no próprio render, caixa visível e captura desfocada/translúcida fora da medição", () => {
  const kit = src("assets/art-kit/src/index.tsx");
  assert.match(kit, /vorixMode/);
  assert.match(kit, /visible: rel\(visibleRect\(img, host\)\)/);
  assert.match(kit, /blur\\\(/);
  assert.match(kit, /alpha >= 0\.95/);
  const render = src("assets/art-kit/render-art.mjs");
  assert.match(render, /inputProps: \{ vorixMode: "mask" \}/);
  assert.match(render, /inputProps: \{ vorixMode: "captures" \}/);
  // O renderizador do compositor roda no contêiner por stdin: sem import relativo.
  assert.doesNotMatch(src("scripts/editorial/codex-social-render.mjs"), /from "\.\/capture-text\.mjs"/);
});

// ---------------------------------------------------------------- 9. calibração e referências
test("régua por marca: motivos e pontos fortes chegam ao Diretor como princípio; referência de excelência sem duplicar a régua", () => {
  const schedule = src("scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /AVALIAÇÃO DO CLIENTE NESTA MARCA \(calibração — vale o princípio, não é proibição de tela real nem de linguagem\)/);
  assert.match(schedule, /VORIX_ART_REFERENCES_MAX/);
  assert.match(schedule, /anchor\.sha256 === item\.sha256/);
  const memory = src("scripts/editorial/brand-memory-files.mjs");
  assert.match(memory, /sha256: createHash\("sha256"\)/);
  assert.match(memory, /reasons: texts\(item\.reasons\)/);
});

// ---------------------------------------------------------------- 3. memória criativa
test("memória: restrição obrigatória vale sempre; preferência e linguagem aprovada valem no contexto", async () => {
  const memory = src("src/application/creative-engine/creative-memory.ts");
  assert.match(memory, /restrição obrigatória — vale sempre/);
  assert.match(memory, /no contexto em que foi dita — não é regra universal/);
  assert.match(memory, /linguagem aprovada em contexto/);
});
