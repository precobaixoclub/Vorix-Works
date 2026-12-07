import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { produceFreeScreen } from "../scripts/editorial/creative-pipeline.mjs";

// CORREÇÕES QUE VEEM A ARTE (06/12/2026, prova CMKV-030): a revisão de direção de arte redesenhava a peça sem ver o
// resultado anterior. Agora cada caminho de correção recebe a arte renderizada, a crítica, a composição atual, o que
// preservar, os problemas e só os ativos necessários.
const read = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const schedule = read("scripts/editorial/codex-social-schedule.mjs");
const backend = read("scripts/editorial/codex-social-backend.mjs");

test("prévia sem IA: previewOnly devolve a montagem conferida sem render final, sem foto e sem revisão", async () => {
  const requests = [];
  let reviewed = 0, generated = 0;
  const render = async (request) => {
    requests.push(request);
    if (request.layoutPreflight) return { preview: "UFJFVklB", feasibility: { issues: [], screens: [], adjustments: [], layoutSpec: request.layoutSpec } };
    throw new Error("não devia montar a arte final");
  };
  const spec = { background: { kind: "brand", tone: "dark" }, elements: [{ id: "titulo", role: "headline", rect: { x: 60, y: 60, w: 960, h: 200 } }] };
  const planned = { screen: { headline: "Título" }, spec: { mode: "conceptual", subject: { kind: "concept" }, requiredReferences: [], blockers: [] } };
  const result = await produceFreeScreen({ planned, brand: {}, layout: { spec, issues: [] }, captures: {}, history: [], render, previewOnly: true, contract: {},
    generateAi: async () => { generated += 1; }, reviewScene: async () => { reviewed += 1; } });
  assert.equal(result.previewOnly, true);
  assert.equal(result.preview, "UFJFVklB");
  assert.deepEqual(requests.map((item) => Boolean(item.layoutPreflight)), [true]);
  assert.equal(reviewed + generated, 0);
});

test("revisão de direção de arte: vê a arte atual, recebe crítica, problemas, o que preservar e a composição; resposta só de layout", () => {
  assert.match(schedule, /const artFile = await writeArtImage\(`revisao-arte-tela\$\{i \+ 1\}`, result\);/);
  assert.match(schedule, /consultArtRevision\(note, artFile \? \{ path: artFile, label: "a arte ATUAL renderizada/);
  assert.match(schedule, /PROBLEMAS A CORRIGIR \(revisão anterior\)/);
  assert.match(schedule, /`PRESERVAR: conceito/);
  assert.match(schedule, /Crítica do revisor:/);
  assert.match(schedule, /COMPOSIÇÃO ATUAL: \$\{JSON\.stringify\(compactLayout/);
  // Ativos estritamente necessários: as telas/fotos reais, sem as referências de excelência; esquema só com o layout.
  assert.match(schedule, /screenImages\.filter\(\(path\) => !\/excelencia-\/i\.test\(basename\(path\)\)\)/);
  assert.match(schedule, /required: \["answer", "mustShow", "layout"\]/);
  // Conceito, texto e legenda vêm da direção em vigor (a resposta não os devolve).
  assert.match(schedule, /directionFrom\(\{ \.\.\.lastDirectorRaw, mustShow: raw\.mustShow \?\? lastDirectorRaw\.mustShow, layout: raw\.layout \}\)/);
});

test("outros caminhos de correção também veem a arte: reformulação, revisão do texto e conserto da revisão de arte", () => {
  assert.match(schedule, /consultDirector\(note, "diretor-reformulacao", failedArt \?/);
  assert.match(schedule, /"diretor-texto", copyArt \?/);
  // O conserto da composição nova (antes sem imagem) recebe a prévia montada sem IA.
  assert.match(schedule, /tag: `\$\{tag\}-arte-previa`, previewOnly: true/);
  assert.match(schedule, /repairArt\(next\.spec, probe\?\.preview \? \{ \.\.\.probe, layoutBlocked: true \} : undefined, nextBlocking\)/);
  // Arquétipos: o retorno ao Diretor leva a prévia da arte.
  const pipeline = read("scripts/editorial/creative-pipeline.mjs");
  assert.match(pipeline, /needsDirector: "copy", attempts, localFixes, generation: \{ \.\.\.generation, archetype \}, diagnosis: generation\.sceneReview\.diagnosis, \.\.\.\(result\.preview \?/);
});

test("refação: o texto atual é o que estava NA ARTE (texto do Diretor), e as versões da composição vão no pedido", () => {
  assert.match(schedule, /Texto atual da arte: título "\$\{job\.previousCopy\?\.headline \?\? idea\.screens/);
  assert.match(backend, /creative\.copy\?\.source === "diretor" && creative\.copy\.headline \? \{ previousCopy:/);
  assert.match(backend, /previousLayouts: creative\.layoutVersions\.slice\(0, 3\)/);
  assert.match(schedule, /layoutVersions: results\[0\]\.layoutVersions \?\? \[layoutVersion\(results\[0\], "v1", true\)\]/);
  // A alternativa da revisão de arte fica guardada com o que se sabe dela (adotada ou não).
  assert.match(schedule, /layoutVersions: \[layoutVersion\(result, "v1", true\), layoutVersion\(second, "v2", false, next\.spec\)\]/);
});

test("refação localizada na composição livre: só com a chave, sem novo conceito; vê a reprovada e as alternativas", () => {
  assert.match(schedule, /const FREE_LAYOUT_REDO = FREE_LAYOUT && process\.env\.VORIX_FREE_LAYOUT_REDO === "on";/);
  assert.match(schedule, /const freeRedo = FREE_LAYOUT_REDO && redo && !redoDesign && !redo\.reconsiderConcept && singleImage && i === 0 && redoJob\?\.previousLayouts\?\.length/);
  assert.match(schedule, /versão \$\{version\.id\} — a arte REPROVADA, exatamente como o cliente viu/);
  assert.match(schedule, /previewOnly: true \}\)\.catch\(\(\) => undefined\);\n        const file = probe\?\.preview \? await writeArtImage\(`refacao-/);
  assert.match(schedule, /MOTIVO DO CLIENTE \(literal\)/);
  assert.match(schedule, /CRITÉRIOS VERIFICÁVEIS/);
  // A reprovada sem mudança não volta ao cliente; nada é gerado (sem foto nova).
  assert.match(schedule, /if \(!fresh && base\.sent && !applied\.length\)/);
  assert.match(schedule, /runFree\(i, planned, screenHistory, checked\.layout, undefined, \{ tag: "-refacao" \}\)/);
  // Backend: catálogo de produtos e composição livre também na refação, só quando o piloto pede.
  // (07/12/2026: estratégia com kit próprio também recebe o catálogo — strategyProducts.)
  assert.match(backend, /\(!request\.textOverride \|\| request\.freeLayoutRedo === true\)\) \|\| request\.strategyProducts === true\)\r?\n        \? await productCatalogFor/);
  assert.match(schedule, /FREE_LAYOUT_REDO && redoJob\?\.previousLayouts\?\.length \? \{ freeLayoutRedo: true \}/);
  // Refação localizada reprovada NÃO cai no resgate conceitual (que pede fotografia nova e refaz a peça): para com o motivo.
  assert.match(schedule, /if \(!result\.ok && planned\.rescue && \(!redoJob \|\| imageMayChange\) && !direction && rescueKeepsContract && !freeRedo\) \{/);
});

test("aprovação experimental: a mesma arte só volta ao WhatsApp como NOVO pedido com rodada explícita (sem ela, nada muda)", () => {
  assert.match(backend, /const round = Number\.isInteger\(request\.experimentRound\) && request\.experimentRound > 1 \? `:r\$\{request\.experimentRound\}` : "";/);
  assert.match(backend, /digest\("hex"\)\.slice\(0, 16\)\}\$\{round\}`;/);
  assert.match(backend, /requireCondition\(!sent \|\| sent\.state === "cancelled", "Esta arte experimental já foi enviada para aprovação"\);/);
});

test("refação com autonomia: a IA escolhe o nível (localizada, direção de arte, conceito) e pode recompor com os ativos oficiais", () => {
  assert.match(schedule, /const levels = layoutSchema \? \["localizada", "direcao_arte", "conceito"\] : \["localizada"\];/);
  assert.match(schedule, /Escolha o nível pelo motivo, sem passar pelos anteriores/);
  assert.match(schedule, /use uma, várias ou todas as fotos\/telas, outro recorte \(region\), escala, fundo e hierarquia/);
  // Níveis 2–3: composição nova completa no formato do Diretor, conferida pelo mesmo layout_check; sem foto nova.
  assert.match(schedule, /layout: \{ anyOf: \[layoutSchema, \{ type: "null" \}\] \}/);
  assert.match(schedule, /const fresh = level !== "localizada" && answer\.layout && typeof answer\.layout === "object";/);
  assert.match(schedule, /Não existe fotografia nova\./);
  // Ativos oficiais na mesma numeração do briefing (telas, fotos do produto, referências) e depois as versões.
  assert.match(schedule, /const images = \[\.\.\.assetShots, \.\.\.shots\];/);
});

test("refação: a correção que piora não substitui a versão anterior; as duas ficam guardadas", () => {
  assert.match(schedule, /result = betterVersion\(\{ \.\.\.versionOf\(first\), result: first \}, \{ \.\.\.versionOf\(corrected\), result: corrected \}\)\.result;/);
  assert.match(schedule, /operation: "redo_best_version"/);
  assert.match(schedule, /refacao-\$\{\(redoJob\.attempt \?\? 1\)\}-alternativa/);
});
