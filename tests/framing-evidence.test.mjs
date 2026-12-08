// Correções pontuais da peça completa (10/12/2026, depois da prova CMKV-030 de 08/12): proporção desde a origem,
// enquadramento planejado (nunca recorte central às cegas), logo sem cobrir texto, margens, evidências preservadas e
// instrução interna fora do texto publicitário. Genérico (qualquer marca/formato), sem chamada paga.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import sharp from "sharp";
import { canvasFor, chooseLogoCorner, copyBoxes, boxesFromVariants, edgeCrowding, EXACT_CANVAS, isValidCustomSize, logoRegion, mapToFrame, planFrame, sizeRefused } from "../scripts/editorial/framing.mjs";
import { CUSTOM_SIZE_MODELS, DEFAULT_IMAGE_MODEL, directCanvas, fallbackSizeFor, generateDirectImage, imageSizeAllowed } from "../scripts/editorial/openai-images.mjs";
import { cleanImageDirection, fullAdImageRequest, fullAdOps, internalNotice, INTERNAL_NOTICE_PATTERNS, fullAdDirectorLines, fullAdPrompt } from "../scripts/editorial/design-studio.mjs";
import { createAudit, pruneAudit } from "../scripts/editorial/run-ledger.mjs";
import { protectedCrop, mapProtectedAreas, WIDTH, HEIGHT } from "../scripts/editorial/codex-social-render.mjs";
import { INTERNAL_NOTICE, sanitizeAdvertisingCopy, stripInternalNotices } from "../dist/application/creative-engine/advertising-copy.js";
import { creativeBriefLines, materialInventory } from "../dist/application/creative-engine/creative-director.js";
import { ART_MINIMUM } from "../scripts/editorial/creative-strategies.mjs";

const pilot = await readFile(new URL("../scripts/editorial/codex-social-schedule.mjs", import.meta.url), "utf8");
const IMGTOOL = new URL("../scripts/editorial/art-studio/imgtool.mjs", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const SHARP_FROM = new URL("../package.json", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

// ---------------------------------------------------------------- 1. proporção desde a origem
test("proporção: cada formato de publicação nasce no tamanho exato válido (×16, 1:3–3:1, área) — 4:5 = 1088×1360", () => {
  const expected = { "4:5": "1088x1360", "1:1": "1088x1088", "9:16": "1152x2048", "16:9": "2048x1152", "1.91:1": "1536x800" };
  for (const [format, size] of Object.entries(expected)) {
    const canvas = canvasFor(format);
    assert.equal(canvas.size, size, format);
    assert.equal(canvas.exact, true, format);
    assert.ok(isValidCustomSize(canvas.width, canvas.height), format);
  }
  for (const [w, h] of Object.values(EXACT_CANVAS)) assert.ok(isValidCustomSize(w, h), `${w}x${h}`);
  // 1088×1360 → 1080×1350: mesma proporção (só redução)
  assert.equal(1088 / 1360, 1080 / 1350);
  // proporção arbitrária: ~1,5 MP em múltiplos de 16, a menos de 2%
  const odd = canvasFor(1.7);
  assert.ok(isValidCustomSize(odd.width, odd.height) && odd.exact);
  // sem tamanho livre: o padrão de mesma orientação, marcado como NÃO exato
  assert.deepEqual(canvasFor("4:5", { custom: false }), { size: "1024x1536", width: 1024, height: 1536, exact: false });
  assert.equal(isValidCustomSize(1080, 1350), false, "1080 não é múltiplo de 16");
  assert.equal(isValidCustomSize(3840, 1088), false, "proporção acima de 3:1");
  assert.equal(isValidCustomSize(640, 640), false, "área abaixo do mínimo");
});

test("rota direta: o modelo com tamanho livre recebe 1088×1360; tamanho inválido nunca é enviado; recusa de tamanho é reconhecida", async () => {
  assert.equal(directCanvas(DEFAULT_IMAGE_MODEL).size, "1088x1360");
  assert.ok(CUSTOM_SIZE_MODELS.includes("gpt-image-2.6-sunburst"));
  assert.equal(imageSizeAllowed("gpt-image-2.6-sunburst", "1088x1360"), true);
  assert.equal(imageSizeAllowed("gpt-image-2.6-sunburst", "1080x1350"), false);
  assert.equal(imageSizeAllowed("modelo-desconhecido", "1088x1360"), false);
  assert.equal(fallbackSizeFor("1088x1360"), "1024x1536");
  assert.equal(fallbackSizeFor("2048x1152"), "1536x1024");
  const bodies = [];
  const png = await sharp({ create: { width: 1088, height: 1360, channels: 3, background: "#336699" } }).png().toBuffer();
  const fetchImpl = async (url, init) => { bodies.push(JSON.parse(init.body)); return { ok: true, status: 200, headers: { get: () => "req_1" }, text: async () => JSON.stringify({ data: [{ b64_json: png.toString("base64") }], usage: { input_tokens: 40, output_tokens: 1400, input_tokens_details: { text_tokens: 40 }, output_tokens_details: { image_tokens: 1400 } } }) }; };
  const made = await generateDirectImage({ apiKey: "sk-test-000000000000000000000000", prompt: "peça", size: "1088x1360", quality: "high", fetchImpl });
  assert.equal(bodies[0].size, "1088x1360");
  assert.equal(made.size, "1088x1360");
  await assert.rejects(() => generateDirectImage({ apiKey: "sk-test-000000000000000000000000", prompt: "peça", size: "1080x1350", fetchImpl }), /fora das regras do modelo/);
  assert.equal(bodies.length, 1, "o tamanho inválido não chega à API");
  assert.equal(sizeRefused({ status: 400, message: "OPENAI_IMAGES 400 (pedido): Invalid size '1088x1360'" }), true);
  assert.equal(sizeRefused({ status: 400, message: "OPENAI_IMAGES 400 (moderacao): blocked by safety" }), false);
  assert.equal(sizeRefused({ status: 500, message: "size" }), false);
});

test("piloto: peça completa e cena pedem o canvas exato; recaída para o padrão SÓ com o tamanho recusado (sem imagem, sem custo)", () => {
  assert.match(pilot, /const canvas = directCanvas\(imageRoute\.model, "4:5"\);/);
  assert.match(pilot, /size: canvas\.size, fallbackSize: fallbackSizeFor\(canvas\.size\)/);
  assert.match(pilot, /if \(!fallbackSize \|\| fallbackSize === size \|\| !sizeRefused\(error\)\) throw error;/);
  assert.doesNotMatch(pilot, /size: "1024x1536", step: `imagem-api-peca/);
  // a recusa é acertada em 0 no livro (HTTP 4xx = nenhuma imagem produzida) antes da única nova chamada
  assert.match(pilot, /computed: \{ usd: 0, basis: `recusado pela API/);
});

// ---------------------------------------------------------------- 2. enquadramento planejado
test("enquadramento: imagem já em 4:5 = só redução (nada cortado)", () => {
  const plan = planFrame({ srcW: 1088, srcH: 1360, keep: [{ x: 10, y: 5, w: 300, h: 60, kind: "text" }] });
  assert.equal(plan.mode, "resize");
  assert.deepEqual([plan.left, plan.top, plan.lost.length], [0, 0, 0]);
});

test("enquadramento nunca é o centro às cegas: título no alto fica inteiro, com margem de segurança", () => {
  // 1024×1536 → 1080×1620 (sobram 270 px na altura). O centro cortaria 135 px de cima — e o título está em y 80–180.
  const keep = [{ x: 100, y: 80, w: 800, h: 100, kind: "text", word: "titulo" }];
  const plan = planFrame({ srcW: 1024, srcH: 1536, keep });
  assert.equal(plan.mode, "crop");
  assert.equal(plan.axis, "y");
  const mapped = mapToFrame(keep[0], plan);
  assert.ok(mapped.y >= 0.035 * 1350 - 0.5, `título dentro, com margem (y=${mapped.y})`);
  assert.ok(plan.marginKept);
  assert.ok(plan.top < 135, "não é o centro");
  // título a 20 px da borda da origem: inteiro, mas sem como ter a margem inteira (registrado)
  const edge = planFrame({ srcW: 1024, srcH: 1536, keep: [{ x: 100, y: 20, w: 800, h: 100, kind: "text" }] });
  assert.equal(edge.mode, "crop");
  assert.equal(edge.marginKept, false);
  assert.ok(mapToFrame({ x: 100, y: 20, w: 800, h: 100 }, edge).y >= 0);
  // CTA embaixo: o recorte desce
  const low = planFrame({ srcW: 1024, srcH: 1536, keep: [{ x: 100, y: 1440, w: 500, h: 60, kind: "text" }] });
  const cta = mapToFrame({ x: 100, y: 1440, w: 500, h: 60 }, low);
  assert.ok(cta.y + cta.h <= 1350, `chamada dentro (fim ${cta.y + cta.h})`);
});

test("enquadramento: título no alto + chamada no pé que não cabem juntos (caso CMKV-030) = crop_lossy declarado, nunca calado", () => {
  const keep = [{ x: 80, y: 30, w: 860, h: 120, kind: "text", word: "voce" }, { x: 200, y: 1430, w: 600, h: 70, kind: "text", word: "drop" }];
  const plan = planFrame({ srcW: 1024, srcH: 1536, keep });
  assert.equal(plan.mode, "crop_lossy");
  assert.equal(plan.lost.length, 1);
  assert.match(plan.reason, /nenhum recorte/);
});

test("enquadramento: produto e rosto pesam mais que objeto de cena quando nada cabe; sem caixas vale a preferência medida", () => {
  const keep = [{ x: 0, y: 0, w: 100, h: 120, kind: "key_object" }, { x: 0, y: 1300, w: 300, h: 230, kind: "product" }];
  const plan = planFrame({ srcW: 1024, srcH: 1536, keep });
  assert.equal(plan.mode, "crop_lossy");
  assert.equal(plan.lost[0].kind, "key_object");
  const preferTop = planFrame({ srcW: 1024, srcH: 1536, keep: [], prefer: 0 });
  assert.equal(preferTop.top, 0);
  const preferCenter = planFrame({ srcW: 1024, srcH: 1536 });
  assert.equal(preferCenter.top, 135);
  // sem margem inteira, mas sem perder nada
  const tight = planFrame({ srcW: 1024, srcH: 1536, keep: [{ x: 0, y: 150, w: 10, h: 10, kind: "text" }, { x: 0, y: 1400, w: 10, h: 10, kind: "text" }] });
  assert.equal(tight.mode, "crop");
  assert.equal(tight.marginKept, false);
});

test("texto do OCR: só palavras do texto aprovado contam (estampa/textura não), e as variantes voltam às coordenadas da imagem", () => {
  const boxes = boxesFromVariants([
    { region: { left: 0, top: 0 }, scale: 2, boxes: [{ word: "fabrica", x: 200, y: 100, w: 400, h: 80 }] },
    { region: { left: 0, top: 600 }, scale: 2.5, boxes: [{ word: "panda", x: 250, y: 50, w: 250, h: 50 }, { word: "estampa", x: 500, y: 100, w: 300, h: 60 }] },
  ]);
  assert.deepEqual(boxes[0], { word: "fabrica", x: 100, y: 50, w: 200, h: 40 });
  assert.deepEqual(boxes[1], { word: "panda", x: 100, y: 620, w: 100, h: 20 });
  const kept = copyBoxes(boxes, { headline: "A gente fabrica e estampa.", support: "", cta: "" });
  assert.deepEqual(kept.map((box) => box.word), ["fabrica", "estampa"]);
  assert.ok(kept.every((box) => box.kind === "text"));
});

test("margem de segurança: texto colado na borda do quadro é apontado", () => {
  const crowded = edgeCrowding([{ word: "titulo", x: 5, y: 400, w: 300, h: 60 }, { word: "meio", x: 300, y: 600, w: 200, h: 40 }]);
  assert.deepEqual(crowded.map((box) => box.word), ["titulo"]);
});

test("logo: canto pedido livre é mantido; com texto embaixo vai para o primeiro canto livre; sem canto livre, o choque é registrado", () => {
  assert.deepEqual(chooseLogoCorner({ preferred: "top_right", avoid: [] }), { corner: "top_right", moved: false, collision: [] });
  const region = logoRegion("bottom_right");
  const onLogo = { word: "drop", x: region.x + 10, y: region.y + 10, w: 120, h: 40 };
  const moved = chooseLogoCorner({ preferred: "bottom_right", avoid: [onLogo] });
  assert.equal(moved.moved, true);
  assert.notEqual(moved.corner, "bottom_right");
  const everywhere = ["top_left", "top_right", "bottom_left", "bottom_right"].map((corner) => ({ word: corner, ...logoRegion(corner) }));
  const stuck = chooseLogoCorner({ preferred: "bottom_left", avoid: everywhere });
  assert.equal(stuck.corner, "bottom_left");
  assert.deepEqual(stuck.collision, ["bottom_left"]);
});

test("operações: com plano = 'frame' (redução ou recorte planejado) e o logo no canto livre; sem plano o legado continua", () => {
  const inventory = { captures: [], logos: [{ file: "logo.png", backgrounds: ["LIGHT"] }] };
  const plan = planFrame({ srcW: 1088, srcH: 1360 });
  const { ops } = fullAdOps({ raw: "r/bruta.png", answer: { logo_corner: "top_left", frame_offset: 0.5 }, inventory, kitPublic: "kit/public", out: "r", frame: plan });
  assert.equal(ops[0].op, "frame");
  assert.equal(ops[0].mode, "resize");
  assert.equal(ops.at(-1).op, "logo");
  assert.equal(ops.at(-1).corner, "top_left");
  const legacy = fullAdOps({ raw: "r/bruta.png", answer: { logo_corner: "top_left", frame_offset: 0.2 }, inventory, kitPublic: "kit/public", out: "r" });
  assert.equal(legacy.ops[0].op, "fit45");
});

test("imgtool real: 'frame' reduz 1088×1360 sem cortar, recorta 1024×1536 no ponto planejado, 'attention' e regiões do OCR", async () => {
  const dir = await mkdtemp(join(tmpdir(), "framing-"));
  try {
    await sharp({ create: { width: 1088, height: 1360, channels: 3, background: "#ffffff" } }).composite([{ input: await sharp({ create: { width: 1088, height: 40, channels: 3, background: "#ff0000" } }).png().toBuffer(), top: 0, left: 0 }]).png().toFile(join(dir, "exata.png"));
    // 2:3 com uma faixa vermelha no topo (o "título"): o centro a cortaria; o plano a mantém
    await sharp({ create: { width: 1024, height: 1536, channels: 3, background: "#ffffff" } }).composite([{ input: await sharp({ create: { width: 1024, height: 80, channels: 3, background: "#ff0000" } }).png().toBuffer(), top: 10, left: 0 }]).png().toFile(join(dir, "alta.png"));
    const plan = planFrame({ srcW: 1024, srcH: 1536, keep: [{ x: 0, y: 10, w: 1024, h: 80, kind: "text" }] });
    const ops = [
      { op: "frame", in: "exata.png", out: "exata-1080.png", mode: "resize" },
      { op: "frame", in: "alta.png", out: "alta-1080.png", mode: "crop", scaledW: plan.scaledW, scaledH: plan.scaledH, left: plan.left, top: plan.top },
      { op: "attention", in: "alta.png", width: 1080, height: 1350 },
      { op: "ocrprep", in: "exata.png", out: "ocr", bands: 2 },
    ];
    await writeFile(join(dir, "ops.json"), JSON.stringify(ops));
    const out = JSON.parse(execFileSync(process.execPath, [IMGTOOL, join(dir, "ops.json")], { env: { ...process.env, IMGTOOL_BASE: dir, IMGTOOL_SHARP_FROM: SHARP_FROM } }).toString().trim().split("\n").at(-1));
    assert.equal(out.ok, true, JSON.stringify(out));
    const exact = await sharp(join(dir, "exata-1080.png")).metadata();
    assert.deepEqual([exact.width, exact.height], [1080, 1350]);
    const { data } = await sharp(join(dir, "exata-1080.png")).extract({ left: 500, top: 5, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
    assert.ok(data[0] > 200 && data[1] < 60, "a faixa do topo continua lá (nada cortado)");
    const high = await sharp(join(dir, "alta-1080.png")).metadata();
    assert.deepEqual([high.width, high.height], [1080, 1350]);
    const top = await sharp(join(dir, "alta-1080.png")).extract({ left: 500, top: Math.round(10 * plan.scale - plan.top) + 20, width: 1, height: 1 }).raw().toBuffer();
    assert.ok(top[0] > 200 && top[1] < 60, "o 'título' ficou dentro do quadro");
    const attention = out.results.find((item) => Number.isFinite(item.prefer));
    assert.ok(attention.prefer >= 0 && attention.prefer <= 1);
    const prep = out.results.find((item) => item.regions);
    assert.equal(prep.regions.length, prep.files.length);
    assert.ok(prep.regions.every((item) => item.scale > 1 && Number.isFinite(item.region.top)));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("render (caminho de cena): base fora de 4:5 enquadrada pelas áreas protegidas, não pelo centro", () => {
  // base 1024×1536: rosto no alto (y 2–10%) — o centro cortaria; o plano o mantém
  const crop = protectedCrop([{ kind: "face", x: 40, y: 2, width: 20, height: 8 }], 1024, 1536);
  assert.equal(crop.guided, true);
  assert.ok(crop.oy <= 0.02 * crop.sh + 0.5, `recorte começa acima do rosto (oy=${crop.oy})`);
  const [face] = mapProtectedAreas([{ kind: "face", x: 40, y: 2, width: 20, height: 8 }], 1024, 1536);
  assert.ok(face.y >= 0 && face.y + face.h <= HEIGHT);
  assert.equal(protectedCrop([], 1024, 1536).guided, false, "sem área: o render usa a atenção da imagem");
  // tudo cabe no centro: continua o centro (nada muda para as peças que já davam certo)
  const centered = protectedCrop([{ kind: "product", x: 30, y: 40, width: 30, height: 20 }], 1024, 1536);
  assert.ok(Math.abs(centered.oy - (centered.sh - HEIGHT) / 2) < 1);
  assert.equal(WIDTH, 1080);
});

// ---------------------------------------------------------------- 3. evidências preservadas
test("evidência: original do gerador, enquadrada, transformações, referências e verificações ficam na auditoria (com sha256)", async () => {
  const root = await mkdtemp(join(tmpdir(), "audit-"));
  try {
    const audit = createAudit({ root, runId: "run1", full: false });
    const bytes = await sharp({ create: { width: 1088, height: 1360, channels: 3, background: "#123456" } }).png().toBuffer();
    const name = await audit.file("imagem-api-peca-r1-original-abc.png", bytes, { kind: "original_do_gerador", sha256: "abc" });
    const stored = await readFile(join(audit.dir, name));
    assert.ok(stored.equals(bytes), "gravada como veio (sem prévia nem conversão)");
    const index = JSON.parse(await readFile(join(audit.dir, "indice.json"), "utf8"));
    assert.equal(index[0].kind, "original_do_gerador");
    assert.equal(index[0].bytes, bytes.length);
    assert.equal(await audit.file("vazio.png", Buffer.alloc(0)), undefined);
    // a retenção da auditoria vale para elas também
    const removed = await pruneAudit(root, { now: Date.now() + 8 * 86_400_000 });
    assert.deepEqual(removed, ["run1"]);
    assert.deepEqual(await readdir(root), []);
  } finally { await rm(root, { recursive: true, force: true }); }
  // o piloto grava cada uma das evidências pedidas
  for (const pattern of [/audit\.file\(`\$\{step\}-original-/, /audit\.file\(`base-original-/, /audit\.file\(`imagem-peca-r\$\{round\}-original-/, /audit\.file\(`peca-enquadrada-r\$\{round\}\.png`/,
    /audit\.record\(`transformacoes-r\$\{round\}\.json`/, /audit\.record\(`referencias-r\$\{round\}\.json`/, /audit\.record\(`verificacao-texto-r\$\{round\}\.json`/, /audit\.record\(`estrategia-peca-pedido-r\$\{round\}\.txt`/]) {
    assert.match(pilot, pattern);
  }
  // redução pura não duplica arquivo (reproduzível pelos parâmetros)
  assert.match(pilot, /if \(frame\.mode !== "resize" && audit\?\.file\)/);
  // enquadramento que perde o essencial vira defeito de texto (o Gate reprova) — nunca sai calado
  assert.match(pilot, /if \(frame\.mode === "crop_lossy"\) \{\n\s+const lostWords/);
  assert.match(pilot, /evidence\.text\.issues\.push\(`enquadramento:/);
});

// ---------------------------------------------------------------- 4. instrução interna ≠ texto publicitário
test("instrução interna: a mesma lista no texto da peça (TS) e no pedido ao gerador (mjs)", () => {
  assert.deepEqual(INTERNAL_NOTICE.map((pattern) => pattern.source), INTERNAL_NOTICE_PATTERNS);
});

test("instrução interna sai do texto da peça; aviso necessário e texto exigido pela pauta ficam (caso CMKV-030)", () => {
  const source = "Pauta: fabricação e estampa. Mensagem: Crie a coleção. A CMKV fabrica e estampa. Estampa na frente, nas costas ou nos dois lados. Edição de demonstração.";
  const copy = sanitizeAdvertisingCopy({ headline: "Você cria a coleção. A gente fabrica e estampa.", support: "Edição de demonstração · estampa na frente, nas costas ou nos dois lados", caption: "", rationale: "r" }, { source });
  assert.equal(copy.support, "Estampa na frente, nas costas ou nos dois lados");
  assert.deepEqual(copy.internalRemoved, [{ field: "support", text: "Edição de demonstração" }]);
  // campo inteiro interno = descartado com o motivo
  const whole = sanitizeAdvertisingCopy({ headline: "Coleção nova no ar", support: "Dados fictícios para demonstração", caption: "", rationale: "" }, { source: `${source} Dados fictícios para demonstração.` });
  assert.equal(whole.support, undefined);
  assert.match(whole.rejected[0].reason, /instrução interna/);
  // exigido literalmente pela pauta (aviso obrigatório): mantido
  const required = sanitizeAdvertisingCopy({ headline: "Coleção nova no ar", support: "Edição de demonstração", caption: "", rationale: "" }, { source, requiredTexts: ["Edição de demonstração"] });
  assert.equal(required.support, "Edição de demonstração");
  // aviso legal comum e venda de "demonstração" não são instrução interna
  assert.deepEqual(stripInternalNotices("Imagem ilustrativa.").removed, []);
  assert.deepEqual(stripInternalNotices("Agende uma demonstração gratuita").removed, []);
  assert.deepEqual(stripInternalNotices("Simulação: valores sujeitos a análise").removed, []);
  assert.equal(stripInternalNotices("Material de referência: camiseta 049").text, "Camiseta 049");
});

test("instrução interna também sai da direção mandada ao gerador (e fica quando exigida)", () => {
  const direction = "Fotografia de estúdio com luz dura. Um selo discreto escrito Edição de demonstração no rodapé. Tipografia condensada.";
  const cleaned = cleanImageDirection(direction);
  assert.doesNotMatch(cleaned.text, /demonstra/);
  assert.equal(cleaned.removed.length, 1);
  assert.match(cleanImageDirection(direction, { requiredTexts: ["Edição de demonstração"] }).text, /Edição de demonstração/);
  assert.equal(internalNotice("Agende uma demonstração"), false);
});

test("Diretor: separa instrução interna, aviso obrigatório, restrição e argumento de venda", () => {
  const inventory = materialInventory({ medium: "image", screens: 0, logo: true, conceptImages: true });
  const text = creativeBriefLines({ medium: "image", brand: { name: "Marca" }, idea: { title: "Pauta", keyMessage: "Mensagem" }, briefing: { intent: "vender", required: [], preferences: [], suggestions: [], free: [], requestedLanguages: [] }, inventory }).join("\n");
  assert.match(text, /SEPARE O QUE É DO MOTOR DO QUE É DO CONSUMIDOR/);
  assert.match(text, /instrução interna[^.]*NUNCA vira texto da peça/);
  assert.match(text, /aviso obrigatório ao consumidor/);
  assert.match(text, /restrição comercial/);
  assert.match(text, /argumento de venda/);
});

// ---------------------------------------------------------------- 5. integração publicitária (sem layout nem estilo)
test("integração: o Diretor e o pedido tratam imagem + texto como uma criação só — sem coordenadas, caixas nem estilo imposto", () => {
  const inventory = materialInventory({ medium: "image", screens: 0, logo: true, conceptImages: true });
  const brief = creativeBriefLines({ medium: "image", brand: { name: "Marca" }, idea: { title: "Pauta", keyMessage: "Mensagem" }, briefing: { intent: "vender", required: [], preferences: [], suggestions: [], free: [], requestedLanguages: [] }, inventory }).join("\n");
  assert.match(brief, /A PEÇA É UMA CRIAÇÃO SÓ/);
  const lines = fullAdDirectorLines({ products: ["P1"], exclusive: true }).join("\n");
  assert.match(lines, /COMO o texto vive na imagem/);
  const { prompt } = fullAdImageRequest({ direction: "Retrato de estúdio, luz lateral.", copy: { headline: "Feita por você", cta: "Fale com a gente" }, brandName: "Marca", logoCorner: "top_left", frameOffset: 0.5, screenInsert: { use: false }, canvas: canvasFor("4:5") });
  assert.match(prompt, /formato final 4:5/);
  assert.match(prompt, /nada é cortado depois/);
  assert.match(prompt, /O texto faz parte da criação/);
  assert.doesNotMatch(prompt, /\d+%|px\b|x=|recorte 4:5 que mantém/);
  // nenhuma linha nova impõe estilo (fonte, cor, posição)
  for (const text of [brief.match(/A PEÇA É UMA CRIAÇÃO SÓ[^\n]*/)[0], prompt.match(/O texto faz parte[^\n]*/)[0]]) assert.doesNotMatch(text, /\b(?:serif|sans|condensad|negrito|canto|topo|rodapé|esquerda|direita)\b/i);
  assert.match(fullAdPrompt({ pkgText: "", brandName: "Marca", inventory: { captures: [], products: [], references: [] } }), /sem corte central às cegas/);
});

// ---------------------------------------------------------------- 6. preservado: revisor, critérios e eficiência
test("preservado: piso de qualidade, revisão de rotina, direção unificada e nenhuma chamada de IA nova no enquadramento", () => {
  assert.equal(ART_MINIMUM, 7);
  assert.match(pilot, /const fromDirector = round === 1 && !fixes\.length && !redoBrief && direction\?\.fullAd\?\.image_prompt/);
  // o enquadramento, o logo e a margem são determinísticos (OCR + sharp), nenhum reviewWithCodex/relay novo no bloco
  const block = pilot.slice(pilot.indexOf("ONDE ESTÁ O TEXTO APROVADO"), pilot.indexOf("VERIFICAÇÕES (evidência)"));
  assert.ok(block.length > 500);
  assert.doesNotMatch(block, /reviewWithCodex|relay\.ask|generateViaApi|generate\(/);
});
