// Prontidão dos ativos (07/12/2026, após a CMKV-020): kit completo ANTES de qualquer sessão criativa, telas no kit das
// estratégias próprias, recorte derivado da foto oficial comprovado pixel a pixel, capacidade visual dos ativos para o
// Diretor, filmagem ≠ fotografia e texto sem linguagem de bastidor.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import sharp from "sharp";
import { assetCapacityLines, kitAssetGaps } from "../scripts/editorial/creative-strategies.mjs";
import { designEvidence, prepareDesignKit, verifyDerivedProducts } from "../scripts/editorial/design-studio.mjs";
import { DERIVATION, locateCrop } from "../scripts/editorial/art-studio/imgtool.mjs";
import { creativeDirectionSchema, briefFromIdea, materialInventory } from "../dist/application/creative-engine/creative-director.js";
import { copyBriefLines } from "../dist/application/creative-engine/advertising-copy.js";

const read = (file) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const ON = { VORIX_STRATEGY_DESIGNER: "on" };

test("kit completo antes do Diretor: produto físico sem a foto oficial carregada e software sem tela param sem IA", () => {
  const product = { idea: { format: "single_image" }, plan: { mode: "physical_product", screens: [{ spec: { requiredReferences: [{ id: "produto:038:Bege", role: "product_photo" }] }, transmitted: [] }] } };
  // CMKV-020 1ª partida: catálogo vazio (as fotos só vinham com a composição livre).
  assert.match(kitAssetGaps({ ...product, productCatalog: [], assets: {} }, { env: ON })[0], /foto oficial do produto ausente/);
  // Catálogo sem o arquivo (download falhou) também é falta.
  assert.equal(kitAssetGaps({ ...product, productCatalog: [{ id: "produto:038:Bege" }], assets: {} }, { env: ON }).length, 1);
  assert.deepEqual(kitAssetGaps({ ...product, productCatalog: [{ id: "produto:038:Bege" }], assets: { "produto:038:Bege": { data: "AAAA" } } }, { env: ON }), []);
  // Sem estratégia de kit próprio, carrossel ou várias telas: o caminho do compositor não usa este kit.
  assert.deepEqual(kitAssetGaps({ ...product, productCatalog: [], assets: {} }, { env: {} }), []);
  assert.deepEqual(kitAssetGaps({ ...product, idea: { format: "carousel" }, productCatalog: [], assets: {} }, { env: ON }), []);
  const software = { idea: { format: "single_image" }, plan: { mode: "software", screens: [{ spec: { requiredReferences: [{ id: "cap-1", role: "software_capture" }] }, transmitted: [{ id: "cap-1", role: "software_capture" }] }] } };
  assert.match(kitAssetGaps({ ...software, screenCatalog: [] }, { env: ON })[0], /tela real do sistema ausente/);
  assert.match(kitAssetGaps({ ...software, screenCatalog: [{ id: "cap-9" }] }, { env: ON })[0], /tela exigida pela pauta fora do catálogo do kit \(cap-1\)/);
  assert.deepEqual(kitAssetGaps({ ...software, screenCatalog: [{ id: "cap-1" }] }, { env: ON }), []);
  // Conceitual: nenhuma tela é obrigatória (oferecê-las é escolha do Diretor).
  assert.deepEqual(kitAssetGaps({ idea: { format: "single_image" }, plan: { mode: "conceptual", screens: [{ spec: {}, transmitted: [] }] }, screenCatalog: [] }, { env: ON }), []);
  // No piloto: a conferência vem antes de criar a pasta da execução (antes de Diretor, pesquisa e designer).
  const schedule = read("scripts/editorial/codex-social-schedule.mjs");
  const at = schedule.indexOf("const kitGaps = mode !== \"select\" && !pendingRedo ? kitAssetGaps(selection) : [];");
  assert.ok(at > 0 && at < schedule.indexOf("const jobDir = await mkdtemp(join(agentHome, \"jobs\", \"editorial-\"));"));
  assert.match(schedule, /throw new Error\(`PREFLIGHT: kit incompleto antes de qualquer sessão criativa — /);
});

test("auditoria das chaves: estratégia com kit próprio recebe as telas reais mesmo sem a composição livre", () => {
  const backend = read("scripts/editorial/codex-social-backend.mjs");
  assert.match(backend, /const ownKit = request\.ownKit === true \|\| request\.strategyProducts === true;/);
  assert.match(backend, /planned\.plan\.mode === "conceptual" && idea\.format !== "carousel" && \(\(briefLayers && request\.freeLayout === true\) \|\| ownKit\)\);/);
  const schedule = read("scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /\.\.\.\(ownKitStrategiesOn\(\) \? \{ strategyProducts: true, ownKit: true \} : \{\}\),/);
});

// Foto "oficial" com textura (ruído determinístico) para a busca não achar posições ambíguas.
async function officialPhoto(width = 640, height = 800) {
  const data = randomBytes(width * height * 3);
  return sharp(await sharp(data, { raw: { width, height, channels: 3 } }).blur(2).png().toBuffer()).png().toBuffer();
}
const rgba = async (buffer) => { const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data, width: info.width, height: info.height }; };

test("recorte derivado: só o recorte EXATO da foto oficial é comprovado; cor, retoque e ampliação falham", async () => {
  const photo = await officialPhoto();
  const source = await rgba(photo);
  const crop = await sharp(photo).extract({ left: 123, top: 211, width: 300, height: 360 }).png().toBuffer();
  const exact = locateCrop(await rgba(crop), source);
  assert.equal(exact.verified, true);
  assert.deepEqual(exact.region, { x: 123, y: 211, w: 300, h: 360 });
  // JPEG (perda leve de compressão) do mesmo recorte continua comprovado.
  assert.equal(locateCrop(await rgba(await sharp(crop).jpeg({ quality: 95 }).toBuffer()), source).verified, true);
  // Cor alterada (estampa/peça recolorida) falha.
  assert.equal(locateCrop(await rgba(await sharp(crop).modulate({ hue: 40 }).png().toBuffer()), source).verified, false);
  // Retoque local (2% da área pintada) falha.
  const patch = await sharp({ create: { width: 50, height: 43, channels: 3, background: "#ff00aa" } }).png().toBuffer();
  assert.equal(locateCrop(await rgba(await sharp(crop).composite([{ input: patch, left: 100, top: 100 }]).png().toBuffer()), source).verified, false);
  // Ampliado (detalhe esticado) não é recorte na mesma escala.
  assert.equal(locateCrop(await rgba(await sharp(crop).resize(450, 540).png().toBuffer()), source).verified, false);
  // Imagem de outra origem falha.
  assert.equal(locateCrop(await rgba(await officialPhoto(300, 360).then((other) => sharp(other).modulate({ brightness: 1.3 }).png().toBuffer())), source).verified, false);
  assert.ok(DERIVATION.changedShare <= 0.005 && DERIVATION.meanDiff <= 0.012, "limites estritos");
});

test("recorte comprovado vale como o produto na medição; não comprovado continua decorativo", async () => {
  const dir = await mkdtemp(join(tmpdir(), "derivado-"));
  try {
    const kit = join(dir, "kit");
    const png = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: "#d8c0a0" } }).png().toBuffer();
    const inventory = await prepareDesignKit({ kit, brandName: "Marca", logos: [{ data: (await png(60, 24)).toString("base64"), variant: "PRIMARY", backgrounds: [] }],
      products: [{ id: "produto:038:Bege", data: (await png(128, 160)).toString("base64"), productCode: "038", variantLabel: "Bege", label: "camiseta bege" }], copy: { headline: "Título", support: "", cta: "" } });
    await writeFile(join(kit, "public", "recorte-gola.png"), await png(80, 90));
    await writeFile(join(kit, "public", "textura.png"), await png(80, 90));
    await writeFile(join(kit, "src", "art", "Art.tsx"), `import { Img, staticFile } from "remotion";\nexport const Art = () => <><Img src={staticFile("recorte-gola.png")} /><Img src={staticFile("textura.png")} /><Img src={staticFile("P1.png")} /></>;\n`);
    const asked = [];
    const result = await verifyDerivedProducts({ kit, inventory, locate: async (requests) => { asked.push(...requests); return requests.map((item) => item.a === "recorte-gola.png" ? { match: { source: "kit/public/P1.png", region: { x: 400, y: 0, w: 790, h: 952 }, mean: 0.0021 } } : { match: null, reason: "P1.png: não é recorte fiel" }); } });
    assert.deepEqual(asked.map((item) => item.a).sort(), ["recorte-gola.png", "textura.png"], "só imagens novas usadas pela arte (nunca os arquivos do motor)");
    assert.deepEqual(asked[0].sources, ["P1.png"]);
    assert.equal(result.derived.length, 1);
    assert.deepEqual([result.derived[0].file, result.derived[0].derivedFrom, result.derived[0].productCode, result.derived[0].id], ["recorte-gola.png", "P1.png", "038", "produto:038:Bege"]);
    assert.deepEqual(result.unverified.map((item) => item.file), ["textura.png"]);
    // CMKV-020 r1 real: close de arquivo derivado em tela cheia + P1 na miniatura (3%).
    const checks = { probes: [{ images: [{ src: "recorte-gola.png", box: { x: 0, y: 0, w: 1080, h: 1350 } }, { src: "P1.png", box: { x: 836, y: 1040, w: 200, h: 250 } }] }] };
    assert.ok(designEvidence(checks, inventory).product.coverage < 0.05, "sem a conferência, só a miniatura conta (o Gate barrava)");
    const measured = designEvidence(checks, { ...inventory, products: [...inventory.products, ...result.derived] });
    assert.equal(measured.product.coverage, 1);
    assert.equal(measured.product.productCode, "038");
    assert.deepEqual(measured.productsShown, ["produto:038:Bege"], "a revisão confere a fidelidade contra a MESMA foto oficial");
  } finally { await rm(dir, { recursive: true, force: true }); }
  const schedule = read("scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /evidence = designEvidence\(render\.checks, measured\);/);
  assert.match(schedule, /op: "derivation", a: `kit\/public\/\$\{item\.a\}`/);
});

test("render do designer: recorte grande em arquivo novo vai como lembrete (o motor confere); sem nada grande, é problema", async () => {
  const dir = await mkdtemp(join(tmpdir(), "guarda-"));
  try {
    const kit = join(dir, "kit");
    const png = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: "#d8c0a0" } }).png().toBuffer();
    await prepareDesignKit({ kit, brandName: "Marca", logos: [{ data: (await png(60, 24)).toString("base64"), variant: "PRIMARY", backgrounds: [] }],
      products: [{ id: "produto:038:Bege", data: (await png(128, 160)).toString("base64"), productCode: "038", variantLabel: "Bege" }], copy: { headline: "Título", support: "", cta: "" } });
    const out = join(dir, "out");
    await mkdir(out, { recursive: true });
    const render = async (images) => {
      await writeFile(join(kit, "render-art.mjs"), `console.log(JSON.stringify({ ok: true, problems: [], screens: [{ screen: 1, images: ${JSON.stringify(images)} }] }));\n`);
      await writeFile(join(kit, "src", "art", "Art.tsx"), `export const Art = () => null;\n// ${images.join(" ")}\n`);
      return JSON.parse(execFileSync(process.execPath, [join(kit, "render.mjs")], { encoding: "utf8", env: { ...process.env, VORIX_KIT_DIR: kit, VORIX_OUT_DIR: out } }).trim().split("\n").at(-1));
    };
    const r1 = await render(["recorte-gola-manga.png @0,0 1080x1350", "P1.png @836,1040 200x250"]);
    assert.deepEqual(r1.problems, []);
    assert.match(r1.toConfirm[0], /recorte-gola-manga\.png só conta como o produto se for recorte EXATO/);
    const small = await render(["P1.png @836,1040 200x250", "selo.png @40,40 120x120"]);
    assert.match(small.problems[0], /produto oficial pequeno: P1\.png ocupa 3% da arte/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("capacidade visual: o Diretor sabe até onde cada foto/tela amplia com nitidez e que a promessa cabe no material", () => {
  const lines = assetCapacityLines({ products: [{ key: "P1", width: 1281, height: 1600 }], screens: [{ key: "S1", width: 1440, height: 900, devicePixelRatio: 2 }] });
  assert.match(lines[0], /CAPACIDADE VISUAL DOS ATIVOS/);
  assert.match(lines[1], /P1 \(1281×1600\): o maior close nítido em arte inteira é um trecho de 675×844 px da foto \(≈ 53% da largura\)/);
  // 08/12/2026: a regra do detalhe fino vai uma vez (antes repetida em cada foto de produto).
  assert.doesNotMatch(lines[1], /costura, textura do tecido/);
  assert.match(lines.at(-2), /Em qualquer foto de produto: .*costura, textura do tecido/);
  // 08/12/2026: as telas vão numa linha só (tamanho e densidade já estão em TAMANHO E VIABILIDADE DAS TELAS).
  assert.match(lines[2], /^- S1: textos pequenos da interface só ficam legíveis com ampliação de até 1\.6×/);
  assert.match(assetCapacityLines({ screens: [{ key: "S1", width: 1440, height: 900 }, { key: "S2", width: 1440, height: 900 }] })[1], /^- S1, S2: /);
  assert.match(lines.at(-1), /A PROMESSA VISUAL CABE NO MATERIAL/);
  assert.match(assetCapacityLines({ products: [{ key: "P1", width: 600, height: 750 }] })[1], /a foto inteira já é o limite/);
  assert.deepEqual(assetCapacityLines({}), []);
  const schedule = read("scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /const capacity = assetCapacityLines\(\{ products: productShots,/);
});

test("filmagem ≠ fotografia: o campo diz que foto oficial e captura são false; o pedido explica", () => {
  const field = creativeDirectionSchema.properties.concepts.items.properties.usesRealisticFootage;
  assert.equal(field.type, "boolean");
  assert.match(field.description, /FILMAGEM\/VÍDEO realista de pessoas/);
  assert.match(field.description, /foto oficial do produto, captura de tela .* é false/);
  const { prompt } = briefFromIdea({ medium: "image", brand: { name: "CMKV" }, idea: { title: "Acabamento" }, instructions: [],
    inventory: materialInventory({ medium: "image", productPhotos: 3, logo: true }) });
  // 09/12/2026 (auditoria de contexto): na peça estática a explicação fica só na descrição do campo (acima) — sem repetir no pedido.
  assert.doesNotMatch(prompt, /fotografia, filmagem e vídeo são materiais diferentes/);
});

test("texto para quem compra: linguagem de bastidor só quando a autenticidade é o argumento (orientação, não proibição)", () => {
  const lines = copyBriefLines({ slides: 1, keyMessage: "Qualidade no acabamento" }).join("\n");
  assert.match(lines, /Fale com quem compra, não sobre como a peça foi feita/);
  assert.match(lines, /foto do catálogo, arquivo, captura, recorte/);
  assert.match(lines, /Use-a só se a prova de autenticidade for o próprio argumento de venda desta pauta/);
});
