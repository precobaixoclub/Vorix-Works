import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { produceFreeScreen } from "../scripts/editorial/creative-pipeline.mjs";

const read = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

test("composição livre de produto: a foto oficial vai ao compositor e conta como referência usada pelo Quality Gate", async () => {
  const requests = [];
  const render = async (request) => {
    requests.push(request);
    if (request.layoutPreflight) return { feasibility: { issues: [], screens: [], adjustments: [], layoutSpec: request.layoutSpec } };
    throw new Error("fim do teste (sem render final)");
  };
  const spec = { background: { kind: "brand", tone: "dark" }, focal: "camisa", elements: [
    { id: "titulo", role: "headline", rect: { x: 60, y: 60, w: 960, h: 200 } },
    { id: "camisa", role: "product", source: "produto:045:Preta", sourceKey: "P1", rect: { x: 200, y: 300, w: 680, h: 820 } },
    { id: "logo", role: "logo", rect: { x: 840, y: 1240, w: 180, h: 60 } }] };
  const planned = { screen: { headline: "Título", cta: "Link na bio" }, instruction: "", spec: { mode: "physical_product", presentation: "fashion_campaign", subject: { kind: "product", label: "camiseta" },
    requiredReferences: [{ id: "produto:045:Preta", role: "product_photo" }], blockers: [] } };
  await produceFreeScreen({ planned, brand: {}, layout: { spec, issues: [] }, captures: {}, products: { "produto:045:Preta": { data: "AAAA", productCode: "045", variantLabel: "Preta" } },
    history: [], render, generateAi: async () => undefined, reviewScene: async () => undefined, contract: {} }).catch(() => undefined);
  const preflight = requests.find((item) => item.layoutPreflight);
  assert.ok(preflight, "o preflight roda com a composição de produto");
  assert.deepEqual(Object.keys(preflight.productPhotos), ["produto:045:Preta"]);
  assert.equal(preflight.productPhotos["produto:045:Preta"].productCode, "045");
  const final = requests.find((item) => !item.layoutPreflight);
  assert.ok(final, "segue para a montagem final");
  assert.deepEqual(final.fidelity.transmittedReferenceIds, ["produto:045:Preta"]);
  assert.deepEqual(final.fidelity.spec.requiredReferences.map((item) => item.id), ["produto:045:Preta"]);
});

test("composição livre sem produto: pedido igual ao de antes (sem productPhotos)", async () => {
  const requests = [];
  const render = async (request) => { requests.push(request); if (request.layoutPreflight) return { feasibility: { issues: [], screens: [], adjustments: [], layoutSpec: request.layoutSpec } }; throw new Error("fim"); };
  const spec = { background: { kind: "brand", tone: "dark" }, elements: [{ id: "titulo", role: "headline", rect: { x: 60, y: 60, w: 960, h: 200 } }] };
  const planned = { screen: { headline: "Título" }, spec: { mode: "conceptual", subject: { kind: "concept" }, requiredReferences: [], blockers: [] } };
  await produceFreeScreen({ planned, brand: {}, layout: { spec, issues: [] }, captures: {}, history: [], render, generateAi: async () => undefined, reviewScene: async () => undefined, contract: {} }).catch(() => undefined);
  assert.ok(requests.length >= 1);
  for (const request of requests) assert.equal("productPhotos" in request, false);
});

test("piloto: produto na composição livre só com VORIX_FREE_LAYOUT_PRODUCTS=on (desligado por padrão)", () => {
  const schedule = read("scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /const FREE_LAYOUT_PRODUCTS = FREE_LAYOUT && process\.env\.VORIX_FREE_LAYOUT_PRODUCTS === "on";/);
  assert.match(schedule, /\.\.\.\(FREE_LAYOUT_PRODUCTS \? \{ freeLayoutProducts: true \} : \{\}\)/);
  // O modo produto só sai dos arquétipos quando o brief ofereceu as fotos oficiais.
  assert.match(schedule, /!\(planned\.spec\.mode === "physical_product" && selection\.creativeBrief\?\.products\?\.length\)/);
  // Diretor vê as fotos; a conferência da composição recebe os mesmos P1…; a revisão compara com a foto oficial.
  assert.match(schedule, /FOTOS OFICIAIS DO PRODUTO anexadas/);
  assert.match(schedule, /action: "layout_check", raw, screens: selection\.creativeBrief\?\.screens \?\? \[\], \.\.\.\(selection\.creativeBrief\?\.products\?\.length/);
  assert.match(schedule, /FIDELIDADE DO PRODUTO — imagens/);
});

test("backend: catálogo P1… só quando o piloto pede, peça única de produto físico; produtos conferidos na composição", () => {
  const backend = read("scripts/editorial/codex-social-backend.mjs");
  assert.match(backend, /request\.freeLayout === true && request\.freeLayoutProducts === true && planned\.plan\.mode === "physical_product" && idea\.format !== "carousel"/);
  assert.match(backend, /\(planned\.plan\.mode === "physical_product" && products\.length > 0\)/);
  assert.match(backend, /async function productCatalogFor\(planned\)/);
  // creative_direction e layout_check repassam os produtos ao sanitizador (o mesmo do dist).
  assert.equal((backend.match(/layoutProductsOf\(request\)/g) ?? []).length, 4);
});

test("referências de arte: papéis separados — excelência só por chave, nunca na régua nem na memória", () => {
  const schedule = read("scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /const dir = process\.env\.VORIX_ART_REFERENCES;\n  if \(!dir\) return \[\];/);
  assert.match(schedule, /NÃO copie layout, tema, objeto, cores nem frase delas/);
  assert.match(schedule, /PISO: o que o cliente considera mediano; não é o modelo/);
  // Nada grava as referências: só leitura da pasta indicada.
  const loader = schedule.slice(schedule.indexOf("async function loadExcellenceReferences"), schedule.indexOf("const excellenceLine"));
  assert.doesNotMatch(loader, /calibration|saveCreativeMemory|recordDecision/);
});
