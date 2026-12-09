/**
 * PRESERVAÇÃO DA INTENÇÃO CRIATIVA (09/12/2026, PBC-036b nota 6,8: os nomes das 4 lojas das placas-seta sumiram do pedido
 * ao gerador). Replays determinísticos a partir das evidências reais — nenhuma chamada de IA, nenhuma imagem gerada.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { sanitizeAdvertisingCopy, sanitizeExtras, splitLabelList, ungroundedLabelWord } from "../dist/application/creative-engine/advertising-copy.js";
import { briefCut, cutWords, lessonsForBrief } from "../dist/application/creative-engine/creative-director.js";
import { conceptIntegrity, essentialElements, integrityError, requestIntegrity, splitLabels, strategyIntegrity } from "../scripts/editorial/creative-integrity.mjs";
import { describeExtras, extraEntries } from "../scripts/editorial/declared-texts.mjs";
import { cleanImageDirection, decisionFirst, fullAdImageRequest, screenRequiredBy, transcriptionCheck, verifyDerivedProducts, withFullAd, withoutLayoutFragments } from "../scripts/editorial/design-studio.mjs";
import { withStrategy } from "../scripts/editorial/creative-strategies.mjs";
import { createServerClaude } from "../scripts/editorial/ai-relay.mjs";
import { interruptionKind } from "../scripts/editorial/run-ledger.mjs";

const evidence = (name) => readFileSync(new URL(`../artifacts/prova-pbc036b/${name}`, import.meta.url), "utf8");
const raw = JSON.parse(evidence("diretor-resposta.json"));
const directorPrompt = evidence("diretor-prompt.txt");
// Fonte do texto (pauta + obrigatórios + fatos da empresa) como o Diretor recebeu — as mesmas linhas do pedido real.
const lines = directorPrompt.split("\n");
const source = [lines[15], ...lines.slice(23, 46), ...lines.slice(136, 139)].join("\n");
const STORES = ["Mercado Livre", "Shopee", "KaBuM!", "AliExpress"];
const chosen = raw.concepts.find((item) => item.id === raw.chosen);

test("PBC-036b: a lista das 4 lojas vira rótulos (um por placa), cada um conferido — nada é apagado", () => {
  const copy = sanitizeAdvertisingCopy(raw.copy, { source });
  assert.ok(copy, "o texto do Diretor foi aceito");
  assert.equal(copy.extras.length, 1);
  const [extra] = copy.extras;
  assert.equal(extra.kind, "rotulos");
  assert.deepEqual(extra.items, STORES);
  assert.equal(copy.rejected.filter((item) => item.field === "extra").length, 0);
  assert.equal(copy.normalized?.length, 1, "a normalização da lista fica registrada");
  // O comportamento anterior (um texto só de 44 caracteres, limite 40) recusava o elemento inteiro: o limite agora é por rótulo.
  assert.ok(raw.copy.extras[0].text.length > 40);
});

test("PBC-036b: o conceito cita as 4 lojas → elemento essencial; a conferência passa e o pedido final traz os 4 nomes", () => {
  const copy = sanitizeAdvertisingCopy(raw.copy, { source });
  const direction = { concept: chosen, copy };
  const essentials = essentialElements({ raw, direction });
  assert.equal(essentials.length, 1);
  assert.deepEqual(essentials[0].labels, STORES);
  const integrity = conceptIntegrity({ raw, direction });
  assert.equal(integrity.ok, true, JSON.stringify(integrity.blocking));
  const request = fullAdImageRequest({ direction: raw.full_ad.image_prompt, copy, brandName: "Preço Baixo Club", logoCorner: raw.full_ad.logo_corner, frameOffset: raw.full_ad.frame_offset, screenInsert: raw.full_ad.screen_insert });
  for (const store of STORES) assert.ok(request.prompt.includes(`"${store}"`), `pedido sem "${store}"`);
  assert.equal(requestIntegrity({ essentials, request }).ok, true);
});

test("PBC-036b: o pedido que foi de fato ao gerador (sem os nomes) seria barrado ANTES do gasto", () => {
  const copy = sanitizeAdvertisingCopy(raw.copy, { source });
  const essentials = essentialElements({ raw, direction: { concept: chosen, copy } });
  const old = requestIntegrity({ essentials, request: { prompt: evidence("pedido-gpt-image.txt") } });
  assert.equal(old.ok, false);
  assert.match(old.blocking[0].reason, /ausente do pedido final/);
  assert.match(integrityError(old.blocking), /^PREFLIGHT: INTEGRIDADE_CONCEITO/);
});

test("essencial descartado por um filtro bloqueia antes da produção, com etapa e motivo", () => {
  const rawBad = { ...raw, copy: { ...raw.copy, extras: [{ text: "Mercado Livre · Shopee · Amazon · AliExpress", kind: "tipografico", purpose: "placas", essential: true }] } };
  const copy = sanitizeAdvertisingCopy(rawBad.copy, { source });
  const integrity = conceptIntegrity({ raw: rawBad, direction: { concept: chosen, copy } });
  assert.equal(integrity.ok, false);
  assert.equal(integrity.blocking[0].class, "nao_comprovada");
  assert.match(integrity.blocking[0].stage, /conferência do copy/);
});

test("informação comercial inválida continua recusada, com a classe certa", () => {
  const rejected = [];
  const out = sanitizeExtras([
    { text: "www.loja.com", kind: "tipografico", purpose: "x", essential: false },
    { text: "Top 1 do Brasil", kind: "selo_editorial", purpose: "x", essential: false },
    { text: "50% de desconto", kind: "informacao_comercial", purpose: "x", essential: false },
  ], { source }, rejected);
  assert.equal(out.length, 0);
  assert.equal(rejected.length, 3);
  assert.ok(rejected.every((item) => ["comercial_invalida", "nao_comprovada"].includes(item.class)), JSON.stringify(rejected));
  // Nome fora da fonte não é aceito só por estar numa lista.
  assert.ok(ungroundedLabelWord("Amazon", source));
  assert.equal(ungroundedLabelWord("Mercado Livre", source), undefined);
});

test("CMKV: o selo \"COLEÇÃO 01\" continua permitido (marcador de edição, não afirmação comercial)", () => {
  const rejected = [];
  const out = sanitizeExtras([{ text: "COLEÇÃO 01", kind: "selo_editorial", purpose: "selo da coleção", essential: false }], { source: "Camisetas da coleção nova da CMKV" }, rejected);
  assert.equal(out.length, 1, JSON.stringify(rejected));
  assert.equal(out[0].text, "COLEÇÃO 01");
});

test("texto original da estampa reproduzida continua preservado na direção ao gerador (evidência 030b)", () => {
  const hay = "Uma veste a camiseta marrom e a outra a camiseta branca, as duas com a MESMA estampa das fotos de referência (a fileira de quatro pandinhas em traço preto, com o balão 'HAY'), centralizada no peito, com proporção e cor fiéis.";
  const cleaned = cleanImageDirection(hay, { declared: ["Sua marca"], mentions: ["CMKV"], reproduces: true });
  assert.match(cleaned.text, /balão 'HAY'/);
  assert.deepEqual(cleaned.printTexts.map((item) => item.quote), ["HAY"]);
});

test("diagramação numa frase com texto declarado: sai só o fragmento, o texto fica", () => {
  const { text, removed } = withoutLayoutFragments('On each arrow (about 22% of the frame width) the store name "Mercado Livre" in white.');
  assert.match(text, /"Mercado Livre"/);
  assert.doesNotMatch(text, /22%/);
  assert.ok(removed.length >= 1);
  const cleaned = cleanImageDirection('On each arrow (about 22% of the frame width) the name "Shopee" glows.', { declared: ["Shopee"] });
  assert.match(cleaned.text, /"Shopee"/);
  assert.equal(cleaned.normalized.length, 1);
});

test("compatibilidade das 5 estratégias com um essencial", () => {
  const essentials = [{ text: "A · B", labels: ["Alfa", "Beta"] }];
  for (const id of ["designer_programatico", "peca_completa_ia", "producao_hibrida"]) assert.equal(strategyIntegrity({ strategy: id, essentials }).ok, true, id);
  assert.equal(strategyIntegrity({ strategy: "composicao_ativos", essentials, layoutSpec: { elements: [{ text: "Alfa" }, { text: "Beta" }] } }).ok, true);
  assert.equal(strategyIntegrity({ strategy: "composicao_ativos", essentials, layoutSpec: { elements: [{ text: "Alfa" }] } }).ok, false);
  assert.equal(strategyIntegrity({ strategy: "composicao_deterministica", essentials }).ok, false);
  assert.equal(strategyIntegrity({ strategy: "composicao_deterministica", essentials: [] }).ok, true);
});

test("a divisão da lista é a mesma no backend (TS) e no piloto (mjs)", () => {
  for (const sample of ["Mercado Livre · Shopee · KaBuM! · AliExpress", "Busca, Filtros e Histórico", "A | B | C", "Etapa 1; Etapa 2", "Só um rótulo"]) {
    assert.deepEqual(splitLabels(sample), splitLabelList(sample), sample);
  }
});

test("designer recebe o essencial como obrigatório; transcrição acusa essencial ausente", () => {
  const extras = [{ text: "Mercado Livre · Shopee", kind: "rotulos", items: ["Mercado Livre", "Shopee"], purpose: "placas", essential: true }];
  assert.match(describeExtras(extras), /essencial ao conceito/);
  assert.equal(extraEntries(extras).length, 2);
  const approved = { headline: "Título", extras };
  const ok = transcriptionCheck(approved, { headline: "Título", other: "Mercado Livre Shopee" });
  assert.deepEqual(ok.mismatch, []);
  const missing = transcriptionCheck(approved, { headline: "Título", other: "Mercado Livre" });
  assert.ok(missing.mismatch.some((item) => /essencial ao conceito ausente/.test(item)));
});

test("encurtamento no fim de palavra (registro do conceito e pedido)", () => {
  const log = [];
  const cut = cutWords("Uma placa elegante aponta para quatro lojas reais", 30, "concept.idea", log);
  assert.ok(cut.endsWith("…"));
  const words = "Uma placa elegante aponta para quatro lojas reais".split(" ");
  assert.ok(words.includes(cut.slice(0, -1).split(" ").at(-1)), `cortou no meio da palavra: ${cut}`);
  assert.equal(log.length, 1);
  assert.equal(briefCut("palavra inteira aqui", 12), "palavra…");
});

test("schema do Diretor: estratégia e peça completa vêm ANTES do layout", () => {
  const base = { type: "object", properties: { concepts: {}, copy: {}, layout: {}, mustShow: {} }, required: ["concepts", "copy", "layout", "mustShow"] };
  const withBoth = withFullAd(withStrategy(base, ["designer_programatico", "peca_completa_ia"]), ["designer_programatico", "peca_completa_ia"]);
  const keys = Object.keys(withBoth.properties);
  assert.ok(keys.indexOf("strategy") < keys.indexOf("layout") && keys.indexOf("full_ad") < keys.indexOf("layout"), keys.join(","));
  assert.deepEqual(Object.keys(decisionFirst({ a: 1, b: 2 })), ["a", "b"]);
});

test("VWX 18:15: recorte fiel da captura obrigatória vale como a tela (antes: UI_MISSING)", async () => {
  const { mkdtemp, mkdir, writeFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const kit = await mkdtemp(join(tmpdir(), "kit-"));
  await mkdir(join(kit, "public"), { recursive: true });
  await mkdir(join(kit, "src", "art"), { recursive: true });
  await writeFile(join(kit, "public", "catalogo-recorte.png"), "x");
  await writeFile(join(kit, "src", "art", "Art.tsx"), 'const a = staticFile("catalogo-recorte.png");');
  const inventory = { products: [], logos: [], captures: [{ id: "c1", key: "M3", file: "M3.png", width: 1080, height: 2340 }] };
  const result = await verifyDerivedProducts({ kit, inventory, locate: async (requests) => requests.map(() => ({ match: { source: "kit/public/M3.png", region: { x: 0, y: 100, w: 600, h: 400 }, mean: 0.4 } })) });
  assert.equal(result.derived.length, 1);
  assert.equal(result.derived[0].asset, "capture");
  assert.equal(result.derived[0].key, "M3");
  assert.equal(screenRequiredBy("OBRIGATÓRIOS: tela_real (tela real do produto); logo (logo oficial)."), true);
  assert.equal(screenRequiredBy("OBRIGATÓRIOS: logo (logo oficial)."), false);
});

test("orçamento de chamadas por execução de marca; esgotado = limitação operacional, não reprovação", async () => {
  let current = "A";
  const claude = createServerClaude({ budget: { maxCalls: 2 }, scope: () => current, ask: async () => ({ output: {}, usage: {}, detail: {} }), recordQuota: async () => undefined });
  await claude.ask({ step: "diretor" });
  await claude.ask({ step: "revisao" });
  await assert.rejects(claude.ask({ step: "extra" }), /^Error: ORCAMENTO_IA/);
  current = "B";
  assert.equal(claude.remaining, 2, "a outra marca não herda o gasto");
  assert.equal(interruptionKind("ORCAMENTO_IA: tela 1 — a revisão da arte não foi executada"), "orcamento_execucao");
  assert.equal(interruptionKind("QUALITY_GATE: tela 1 reprovada"), "reprovacao_quality_gate");
});

test("contexto: relatos repetidos entre lições entram uma vez; lição só de vídeo fica fora da peça estática", () => {
  const lessons = directorPrompt.split("\n").slice(82, 87).map((line) => line.replace(/^- /, ""));
  const image = lessonsForBrief(lessons, "image");
  assert.equal(image.length, 4);
  assert.ok(image.join("\n").length < lessons.join("\n").length * 0.8);
  assert.equal(lessonsForBrief(lessons, "video").length, 5);
  const quotes = image.join("\n").match(/"[^"]{30,}"/g) ?? [];
  assert.equal(new Set(quotes).size, quotes.length, "nenhum relato repetido");
});
