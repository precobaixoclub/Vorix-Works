import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, writeFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fs from "node:fs";
import sharp from "sharp";
import { artDirectionLines, blockingIssues, compositionMetrics, interfaceIssues, sanitizeLayoutSpec, TILT_SCALE } from "../dist/application/creative-engine/layout-spec.js";
import { briefFromIdea, imageLayoutDirectionSchema, materialInventory } from "../dist/application/creative-engine/creative-director.js";
import { artQuad } from "../dist/infrastructure/media/creative/free-composition.js";
import { ART_CRITERIA, ART_TARGET, artScores, REVIEW_CRITERIA, sceneReviewFromVerdict } from "../scripts/editorial/creative-pipeline.mjs";
import { imageSize } from "../scripts/editorial/generated-image.mjs";
import { loadCalibration, saveBrandFacts, storedBrandFacts } from "../scripts/editorial/brand-memory-files.mjs";
import { renderArt } from "../scripts/editorial/codex-social-render.mjs";

// 09/12/2026 — prova VWX-028c (65e306c9): a revisão deu 8,6 a uma arte que o cliente avaliou em 6,7 ("funcional, limpa e
// legível, mas parece apresentação de sistema, não publicidade de agência"); a captura JPEG foi dada como inválida; o OCR
// barrou um texto que estava na tela; a logo virou toda branca no fundo escuro; a pesquisa fora do ar deixou a peça só com
// a pauta. Estes testes fixam as correções — genéricos (sem marca nem pauta específica).

const SCREENS = [{ key: "S1", id: "cap-wide", width: 1232, height: 746, devicePixelRatio: 1, form: "desktop" }];
const E = (o) => ({ layer: 1, align: "left", size: 0, color: "auto", source: "", region: { x: 0, y: 0, w: 0, h: 0 }, frame: "none", mustShow: [], shape: "none", opacity: 1, text: "", treatment: "none", tilt: "none", rotate: 0, style: "plain", pointTo: { x: 0, y: 0 }, fill: "solid", ...o });
const solid = { kind: "solid", tone: "dark", photo: { x: 0, y: 0, w: 0, h: 0 }, subject: "", subjectArea: { x: 0, y: 0, w: 0, h: 0 } };
const pct = (x0, x1, y0, y1) => ({ x: Math.round(x0 * 10.8), y: Math.round(y0 * 13.5), w: Math.round((x1 - x0) * 10.8), h: Math.round((y1 - y0) * 13.5) });
/** A estrutura da arte 028c: título, apoio, rótulo, tela e chamada empilhados à esquerda; coluna direita vazia. */
const stacked028c = () => ({
  background: solid,
  elements: [
    E({ id: "titulo", role: "headline", rect: pct(6, 94, 4, 12), layer: 3 }),
    E({ id: "apoio", role: "support", rect: pct(6, 86, 13, 20), layer: 3 }),
    E({ id: "rotulo", role: "label", rect: pct(6, 88, 24, 27), text: "Catálogo", layer: 3 }),
    E({ id: "tela", role: "interface", rect: pct(6, 82, 28, 85), source: "S1", region: { x: 0, y: 0, w: 0.6, h: 1 }, frame: "card", layer: 2 }),
    E({ id: "cta", role: "cta", rect: pct(6, 73, 91, 96), layer: 3 }),
    E({ id: "logo", role: "logo", rect: pct(87, 94, 91, 96), align: "right", layer: 4 }),
  ],
  focal: "tela", overlaps: [], scrim: "none", rationale: "coluna de leitura",
});
/** Uma composição de agência: tela grande sangrando à direita em perspectiva, título invadindo, rótulo anotando. */
const agency = () => ({
  background: solid,
  elements: [
    E({ id: "tela", role: "interface", rect: { x: 380, y: 260, w: 900, h: 760 }, source: "S1", region: { x: 0, y: 0, w: 0.55, h: 0.5 }, frame: "card", tilt: "left", layer: 2 }),
    E({ id: "titulo", role: "headline", rect: { x: 56, y: 90, w: 600, h: 300 }, style: "tight", layer: 3 }),
    E({ id: "nota", role: "label", rect: { x: 56, y: 1060, w: 360, h: 60 }, text: "Catálogo", style: "pill", pointTo: { x: 520, y: 600 }, layer: 3 }),
    E({ id: "cta", role: "cta", rect: { x: 56, y: 1150, w: 520, h: 80 }, layer: 3 }),
    E({ id: "logo", role: "logo", rect: { x: 840, y: 1220, w: 190, h: 70 }, align: "right", layer: 4 }),
  ],
  focal: "tela", overlaps: [{ a: "titulo", b: "tela", reason: "o título invade a tela de propósito" }], scrim: "none", rationale: "",
});

test("captura em JPEG/PNG/WEBP: o tamanho vem do formato real (a prova 028c deu a recaptura JPEG como inválida)", async () => {
  const png = await sharp({ create: { width: 64, height: 40, channels: 3, background: "#123" } }).png().toBuffer();
  const jpeg = await sharp({ create: { width: 616, height: 373, channels: 3, background: "#123" } }).jpeg().toBuffer();
  const webp = await sharp({ create: { width: 300, height: 200, channels: 3, background: "#123" } }).webp().toBuffer();
  assert.deepEqual(imageSize(png), { width: 64, height: 40, format: "png" });
  assert.deepEqual(imageSize(jpeg), { width: 616, height: 373, format: "jpeg" });
  assert.deepEqual(imageSize(webp), { width: 300, height: 200, format: "webp" });
  assert.equal(imageSize(Buffer.from("não é imagem")), undefined);
});

test("medidas da composição: a estrutura da 028c é reconhecida como pilha de apresentação; a de agência não", () => {
  const plain = compositionMetrics(sanitizeLayoutSpec(stacked028c(), { screens: SCREENS }).spec);
  assert.equal(plain.stacked, true, plain.summary);
  assert.equal(plain.leftAligned, true);
  assert.equal(plain.bleed, false);
  assert.ok(plain.focalShare < 0.5, `protagonista ${plain.focalShare}`);
  assert.match(plain.summary, /pilha/);
  const art = sanitizeLayoutSpec(agency(), { screens: SCREENS });
  assert.deepEqual(blockingIssues(art.issues), [], JSON.stringify(art.issues));
  const measured = compositionMetrics(art.spec);
  assert.equal(measured.stacked, false, measured.summary);
  assert.equal(measured.bleed, true);
  assert.equal(measured.depth, true);
});

test("recursos de direção de arte: perspectiva, rotação, lente circular, estilos e anotação — conferidos sem bloquear à toa", () => {
  const raw = agency();
  raw.elements.push(E({ id: "lente", role: "interface", rect: { x: 700, y: 60, w: 300, h: 300 }, source: "S1", region: { x: 0.1, y: 0.1, w: 0.2, h: 0.33 }, frame: "circle", layer: 4 }));
  raw.elements.push(E({ id: "faixa", role: "shape", shape: "rect", rect: { x: -40, y: 980, w: 700, h: 40 }, rotate: -6, fill: "gradient", layer: 1 }));
  raw.elements.push(E({ id: "titulo2", role: "support", rect: { x: 56, y: 420, w: 300, h: 120 }, tilt: "left", pointTo: { x: 10, y: 10 }, layer: 3 }));
  const { spec, adjustments } = sanitizeLayoutSpec(raw, { screens: SCREENS });
  const by = (id) => spec.elements.find((item) => item.id === id);
  assert.equal(by("tela").tilt, "left");
  assert.equal(by("lente").frame, "circle");
  assert.equal(by("faixa").rotate, -6);
  assert.equal(by("faixa").fill, "gradient");
  assert.equal(by("nota").style, "pill");
  assert.deepEqual(by("nota").pointTo, { x: 520, y: 600 });
  assert.ok(!by("titulo2").tilt || by("titulo2").tilt === "none", "texto não entra em perspectiva");
  assert.ok(!by("titulo2").pointTo, "só rótulo anota");
  // Moldura de navegador/celular não entra em perspectiva (registrado).
  const browser = agency();
  browser.elements[0] = { ...browser.elements[0], frame: "browser" };
  const sanitized = sanitizeLayoutSpec(browser, { screens: SCREENS });
  assert.ok(!sanitized.spec.elements[0].tilt || sanitized.spec.elements[0].tilt === "none");
  assert.ok(sanitized.adjustments.some((line) => /perspectiva|inclina/i.test(line)), JSON.stringify(sanitized.adjustments));
  assert.ok(Array.isArray(adjustments));
});

test("perspectiva reduz a letra da tela na conta de legibilidade (o lado de trás encolhe)", () => {
  // Para algum trecho, a tela reta passa e a mesma tela em perspectiva fica abaixo do mínimo; o contrário nunca.
  const flat = { ...agency().elements[0], source: "cap-wide", rect: { x: 100, y: 300, w: 700, h: 500 }, tilt: "none" };
  let found = false;
  for (let w = 0.3; w <= 1.001; w += 0.02) {
    const region = { x: 0, y: 0, w, h: 0.3 };
    const plain = interfaceIssues([{ ...flat, region }], SCREENS).length;
    const tilted = interfaceIssues([{ ...flat, region, tilt: "left" }], SCREENS).length;
    assert.ok(tilted >= plain, `trecho ${w}`);
    if (!plain && tilted) found = true;
  }
  assert.ok(found, "a perspectiva entra na conta");
  assert.ok(TILT_SCALE < 1);
  // A medida sugerida para corrigir já desconta a perspectiva: seguir a sugestão passa.
  const failing = interfaceIssues([{ ...flat, region: { x: 0, y: 0, w: 0.95, h: 0.3 }, tilt: "left" }], SCREENS)[0];
  assert.ok(failing, "trecho largo demais em perspectiva");
  const suggested = Number(failing.message.match(/\(([\d.]+) da captura\)/)[1]);
  assert.match(failing.message, /em perspectiva/);
  assert.deepEqual(interfaceIssues([{ ...flat, region: { x: 0, y: 0, w: suggested - 0.01, h: 0.3 }, tilt: "left" }], SCREENS), []);
  const quad = artQuad({ x: 0, y: 0, w: 1000, h: 500 }, "left");
  assert.equal(quad[0].y, 0);
  assert.ok(quad[1].y > 0 && quad[2].y < 500 && quad[1].x < 1000, "lado direito recua e encolhe");
  const turned = artQuad({ x: 0, y: 0, w: 100, h: 100 }, "none", 90);
  assert.ok(Math.abs(turned[0].x - 100) < 0.01 && Math.abs(turned[0].y) < 0.01, JSON.stringify(turned));
});

test("schema e brief do Diretor: recursos de arte obrigatórios no layout e princípios de agência no pedido", () => {
  const element = imageLayoutDirectionSchema.properties.layout.properties.elements.items;
  for (const key of ["tilt", "rotate", "style", "pointTo", "fill"]) assert.ok(element.required.includes(key), key);
  assert.ok(element.properties.frame.enum.includes("circle"));
  const idea = { title: "Loja", keyMessage: "Apresente o catálogo.", cta: "Conheça pelo link da bio", caption: "Legenda." };
  const free = briefFromIdea({ medium: "image", brand: { name: "Marca" }, idea, instructions: [], inventory: materialInventory({ medium: "image", screens: 1, logo: true }), screens: [{ key: "S1", label: "cap" }], layout: { screens: SCREENS, hasCta: true } });
  assert.match(free.prompt, /DIREÇÃO DE ARTE PUBLICITÁRIA/);
  assert.match(free.prompt, /slide de onboarding/);
  assert.match(free.prompt, /A decisão é pela comunicação, não pela economia/);
  assert.match(free.prompt, /RECURSOS DE DIREÇÃO DE ARTE/);
  assert.equal(artDirectionLines().length > 5, true);
  assert.ok(!artDirectionLines().join(" ").match(/obrigat[óo]rio usar/i), "princípios, não molde obrigatório");
});

test("revisão: arte separada da correção técnica; fotografia sem foto fica fora da média; arte não reprova sozinha", () => {
  const criteria = Object.fromEntries(Object.keys(REVIEW_CRITERIA).map((key) => [key, 9]));
  criteria.fotografia = 3;
  const art = { direcao_arte: 5, originalidade: 6, impacto: 6, tipografia: 7, equilibrio: 6, integracao: 6 };
  const raw = { criteria, art, artCritique: "parece slide: pilha à esquerda, coluna direita vazia", elements: [], objective: [], verdict: "approve", summary: "" };
  const noPhoto = sceneReviewFromVerdict(raw, { skip: ["fotografia"] });
  assert.equal(noPhoto.verdict, "approve", "técnica correta continua aprovada");
  assert.equal(noPhoto.mean, 9);
  assert.deepEqual(noPhoto.skipped, ["fotografia"]);
  assert.equal(noPhoto.art.mean, 6);
  assert.ok(noPhoto.art.mean < ART_TARGET);
  assert.match(noPhoto.art.weakest[0], /direção de arte/);
  assert.match(noPhoto.art.critique, /slide/);
  // Com foto, a nota da fotografia conta (e reprova).
  assert.equal(sceneReviewFromVerdict(raw).verdict, "reject");
  assert.equal(artScores({}), undefined);
  assert.deepEqual(Object.keys(ART_CRITERIA).sort(), Object.keys(art).sort());
});

test("piloto: revisão de direção de arte (1 por peça, mantém a melhor), contestação do OCR e repetição sinalizada", () => {
  const src = fs.readFileSync("scripts/editorial/codex-social-schedule.mjs", "utf8") + fs.readFileSync("scripts/editorial/scene-review-prompt.mjs", "utf8"); // 09/12/2026: o prompt da revisão mora em scene-review-prompt.mjs
  assert.match(src, /art\.mean >= ART_TARGET \|\| artRevisions >= 1/);
  assert.match(src, /VORIX_ART_REVISION === "off"/);
  assert.match(src, /kept: "anterior"/);
  assert.match(src, /\[REPETIDO: a correção anterior não resolveu\]/);
  // 06/12/2026 (prova 028d): a correção de montagem é do EDITOR DE LAYOUT — estratégias já tentadas são proibidas e a
  // repetição é recusada sem montar; a leitura automática continua contestável (contest).
  assert.match(src, /ESTRATÉGIAS JÁ TENTADAS E O QUE ACONTECEU \(proibido repetir/);
  assert.match(src, /estratégia repetida recusada/);
  assert.match(src, /contest = true só no caso de leitura automática errada/);
  // Régua do cliente continua na revisão (imagens + nota + comentário), agora com o papel explícito (06/12/2026: a peça
  // 6,7 é o PISO, não o modelo; excelência é outra referência, experimental).
  assert.match(src, /RÉGUA DO CLIENTE \(ESCALA, NÃO MODELO\) — imagens \$\{anchors\.map/);
  // 08/12/2026: + reprovadas pelo cliente e avaliações gerais (outra marca vale só a régua, não o estilo).
  assert.match(src, /imagem \$\{anchorStart \+ index\} = \$\{item\.verdict === "reprovada" \? "REPROVADA pelo cliente" : `nota \$\{item\.grade\} do cliente`\}/);
  assert.match(src, /item\.grade < ART_TARGET \? "PISO: o que o cliente considera mediano" : "nível que o cliente aprova"/);
  assert.match(src, /const anchors = pickCalibrationAnchors\(calibration, 3\);/);
  assert.match(src, /images\.push\(\.\.\.anchors\.map\(\(item\) => item\.path\)\)/);
  assert.match(src, /skip: photoApplies \? \[\] : \["fotografia"\]/);
  // O revisor não lê mais a justificativa do Diretor (ancorava a nota).
  assert.doesNotMatch(src, /Justificativa do Diretor:/);
});

test("fatos verificados por empresa: guardados com fonte, deduplicados, expiram em 120 dias; régua real copiada para o job", async () => {
  const root = await mkdtemp(join(tmpdir(), "facts-"));
  await saveBrandFacts("workspace-abc123", [{ fact: "Atende sob encomenda.", source: "https://exemplo.com/sobre" }, { fact: "Sem fonte", source: "" }], root);
  await saveBrandFacts("workspace-abc123", [{ fact: "atende sob encomenda", source: "https://exemplo.com/sobre" }, { fact: "Entrega em todo o país.", source: "https://exemplo.com/frete" }], root);
  const facts = await storedBrandFacts("workspace-abc123", { root });
  assert.equal(facts.length, 2, JSON.stringify(facts));
  assert.ok(facts.every((item) => /^https:/.test(item.source)));
  assert.equal((await stat(join(root, "workspace-abc123.json"))).isFile(), true);
  assert.deepEqual(await storedBrandFacts("workspace-abc123", { root, now: Date.now() + 121 * 86400000 }), []);
  assert.deepEqual(await storedBrandFacts("../etc/passwd", { root }), []);

  const calibration = await mkdtemp(join(tmpdir(), "cal-"));
  const job = await mkdtemp(join(tmpdir(), "job-"));
  await mkdir(join(calibration, "workspace-abc123"));
  await writeFile(join(calibration, "workspace-abc123", "peca.jpg"), await sharp({ create: { width: 8, height: 8, channels: 3, background: "#000" } }).jpeg().toBuffer());
  await writeFile(join(calibration, "workspace-abc123", "index.json"), JSON.stringify([{ file: "peca.jpg", grade: 6.7, note: "funcional, mas parece apresentação", date: "2026-12-06" }, { file: "../fora.jpg", grade: 9 }, { file: "sem-arquivo.jpg", grade: 8 }]));
  const anchors = await loadCalibration("workspace-abc123", job, calibration);
  assert.equal(anchors.length, 1);
  assert.equal(anchors[0].grade, 6.7);
  assert.match(anchors[0].note, /apresentação/);
  assert.deepEqual(await readdir(job), ["regua-1.jpg"]);
  assert.deepEqual(await loadCalibration("workspace-sem-regua", job, calibration), []);
});

// ---------------------------------------------------------------- renderizador com os recursos novos

const PROFILE = { identity: { colors: [{ name: "Roxo", hex: "#9333EA", role: "PRIMARY" }, { name: "Lavanda", hex: "#B990FC", role: "ACCENT" }, { name: "Preto", hex: "#0B0F19" }, { name: "Branco", hex: "#FFFFFF" }], typography: { family: "SANS" }, notes: "" } };
async function capture(width, height) {
  const rows = Array.from({ length: Math.floor(height / 34) }, (_, index) => `<text x="24" y="${40 + index * 34}" font-family="Arial" font-size="15" fill="#222">Linha de interface ${index + 1} com texto de menu e botão</text>`).join("");
  return (await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#F6F3EE"/>${rows}</svg>`)).png().toBuffer()).toString("base64");
}
async function logoData() {
  return (await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="440" height="150"><path fill="#A35BFF" d="M10 15h40l40 70 40-70h40L90 140z"/><path fill="#141414" d="M180 18h38v115h-38zm63 0h38v115h-38z"/></svg>')).png().toBuffer()).toString("base64");
}

test("renderizador: perspectiva + sangria + pílula + anotação + caixa alta executados; logo em negativo no fundo escuro", async () => {
  const raw = agency();
  raw.elements.push(E({ id: "selo", role: "label", rect: { x: 700, y: 90, w: 320, h: 50 }, text: "Novo", style: "caps", layer: 3 }));
  // Título no escuro, acima da tela (sobre a tela clara ele seria barrado por contraste — corretamente).
  raw.elements[1] = { ...raw.elements[1], rect: { x: 56, y: 60, w: 600, h: 180 } };
  raw.overlaps = [];
  const { spec, adjustments } = sanitizeLayoutSpec(raw, { screens: SCREENS });
  const out = await renderArt({ profile: PROFILE, logos: [{ data: await logoData(), variant: "PRIMARY", backgrounds: [] }], logoConfig: { preserveWordmarkContrast: true },
    headline: "Seu trabalho merece vitrine.", body: "", cta: "Conheça pelo link da bio", typography: { face: "sora", case: "sentence", accentWord: "vitrine" },
    layoutSpec: spec, layoutAdjustments: adjustments, captures: { "cap-wide": { key: "S1", data: await capture(1232, 746), width: 1232, height: 746, devicePixelRatio: 1, feature: "catalogo", form: "desktop" } } });
  assert.deepEqual(out.feasibility.blocking, [], JSON.stringify(out.feasibility.blocking));
  assert.equal(out.quality.metrics.bleed, true);
  assert.equal(out.quality.logo.treatment, "negative");
  const meta = await sharp(Buffer.from(out.image, "base64")).metadata();
  assert.deepEqual([meta.width, meta.height], [1080, 1350]);
  const texts = out.quality.texts ?? [];
  const pill = texts.find((item) => item.id === "nota");
  assert.ok(pill, JSON.stringify(texts.map((item) => item.id)));
  // A pílula (cor da marca) fica atrás do rótulo: o pixel ao lado da letra é roxo, não o fundo escuro.
  const { data, info } = await sharp(Buffer.from(out.image, "base64")).raw().toBuffer({ resolveWithObject: true });
  const at = (x, y) => { const i = (Math.round(y) * info.width + Math.round(x)) * info.channels; return [data[i], data[i + 1], data[i + 2]]; };
  const beside = at(pill.ink.x - 8, pill.ink.y + pill.ink.h / 2);
  assert.ok(beside[2] > 150 && beside[0] > 90, `fundo da pílula ${beside}`);
});

test("produto emoldurado: o giro pedido é executado (antes só valia para o recorte), em torno do centro da caixa", async () => {
  const red = (await sharp({ create: { width: 600, height: 800, channels: 3, background: "#D01010" } }).jpeg().toBuffer()).toString("base64");
  const products = [{ key: "P1", id: "foto-1", label: "Peça" }];
  const spec = (rotate) => sanitizeLayoutSpec({ background: solid, focal: "peca", scrim: "none", rationale: "", overlaps: [], elements: [
    E({ id: "peca", role: "product", rect: { x: 300, y: 300, w: 480, h: 640 }, source: "P1", treatment: "framed", rotate, layer: 2 }),
    E({ id: "titulo", role: "headline", rect: { x: 56, y: 60, w: 968, h: 180 }, layer: 3 }),
    E({ id: "logo", role: "logo", rect: { x: 840, y: 1220, w: 190, h: 70 }, align: "right", layer: 4 }),
  ] }, { screens: [], products }).spec;
  const render = async (rotate) => {
    const out = await renderArt({ profile: PROFILE, logos: [{ data: await logoData(), variant: "PRIMARY", backgrounds: [] }], logoConfig: {}, headline: "Peça da semana.", body: "", cta: "", typography: { face: "sora", case: "sentence", accentWord: "" },
      layoutSpec: spec(rotate), captures: {}, productPhotos: { "foto-1": { data: red, productCode: "X1" } } });
    const { data, info } = await sharp(Buffer.from(out.image, "base64")).raw().toBuffer({ resolveWithObject: true });
    return (x, y) => { const i = (y * info.width + x) * info.channels; return [data[i], data[i + 1], data[i + 2]]; };
  };
  const flat = await render(0);
  const turned = await render(10);
  const isRed = ([r, g, b]) => r > 160 && g < 80 && b < 80;
  assert.ok(isRed(flat(312, 330)), "sem giro: o canto da caixa é a foto");
  assert.ok(!isRed(turned(312, 330)), "com giro: o canto da caixa ficou fora da foto");
  assert.ok(isRed(turned(540, 620)), "o centro continua no lugar");
});
