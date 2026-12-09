// Leitura complementar das interfaces reais (09/12/2026, RA-NOVA-2026-043): a pré-checagem acusava "a captura não mostra"
// o botão "Adicionar à sacola" (texto branco sobre botão rosé). A confirmação usa só o material oficial, na posição real.
import assert from "node:assert/strict";
import test from "node:test";
import { confirmPhrases, preflightScreen } from "../scripts/editorial/screen-fit.mjs";
import { locatePhrase, sameWord } from "../scripts/editorial/ocr-check.mjs";

const w = (word, x, y, width = 80, h = 26) => ({ word, x, y, w: width, h });
// Parágrafo do topo da S2 ("… coloque na sacola …") e o botão lá embaixo.
const paragraph = [w("escolha", 90, 486), w("quantos", 200, 486), w("presentes", 320, 486), w("quiser", 470, 486), w("coloque", 560, 486), w("sacola", 120, 528), w("pague", 230, 528)];
const button = [w("adicionar", 270, 1376, 150, 30), w("sacola", 450, 1376, 110, 30)];

test("sameWord mantém a tolerância de antes (igual, 1 letra, plural)", () => {
  assert.equal(sameWord("adicionar", "adicionar"), true);
  assert.equal(sameWord("adicionai", "adicionar"), true);
  assert.equal(sameWord("presentes", "presente"), true);
  assert.equal(sameWord("sacola", "escola"), false);
});

test("confirmPhrases acha o botão na posição real, não a outra frase com 'sacola'", () => {
  const [found] = confirmPhrases(["Adicionar à sacola"], [...paragraph, ...button]);
  assert.ok(found.box, "confirmado");
  assert.ok(found.box.y > 1300, `na altura do botão (y ${found.box.y})`);
  assert.deepEqual(found.words.map((item) => item.word), ["adicionar", "sacola"]);
  assert.ok(found.words.every((item) => item.complementary));
});

test("confirmPhrases não confirma frase inexistente nem frase com só parte das palavras", () => {
  const read = [...paragraph, ...button];
  for (const text of ["Finalizar compra", "Adicionar ao carrinho", "Comprar agora", "Pagar com cartão"]) assert.equal(confirmPhrases([text], read)[0].box, undefined, text);
  // Só "sacola" (sem "adicionar"): a leitura principal aceitaria 60% numa frase longa; a complementar exige todas.
  assert.equal(confirmPhrases(["Adicionar à sacola"], paragraph)[0].box, undefined);
  assert.ok(locatePhrase([w("lista", 10, 10), w("presentes", 100, 10), w("noivos", 250, 10)], "Lista de presentes dos noivos casados"), "a principal tolera 60%");
  assert.equal(confirmPhrases(["Lista de presentes dos noivos casados"], [w("lista", 10, 10), w("presentes", 100, 10), w("noivos", 250, 10)])[0].box, undefined, "a complementar não");
});

test("confirmPhrases: uma palavra por posição (as variantes leem a mesma palavra várias vezes)", () => {
  const twice = [...button, { ...button[0], x: button[0].x + 2 }, { ...button[1], y: button[1].y + 1 }];
  assert.deepEqual(confirmPhrases(["Adicionar à sacola"], twice)[0].words.map((item) => item.word), ["adicionar", "sacola"]);
});

const insert = { box: { x: 0.07, y: 0.3, w: 0.38, h: 0.434 }, crop: { x: 0, y: 0.17, w: 1, h: 0.66 }, purpose: "demonstracao", essential: ["Lista de presentes", "Adicionar à sacola"] };
const capture = { width: 780, height: 1688, devicePixelRatio: 2 };
const title = [w("lista", 34, 322, 150, 55), w("presentes", 230, 322, 214, 55)];

test("preflightScreen: caminho normal não chama a leitura complementar", async () => {
  let calls = 0;
  const result = await preflightScreen({ insert: { ...insert, essential: ["Lista de presentes"] }, capture, layout: { words: [...title, ...paragraph] }, fit: async () => ({ plan: { ok: true } }), complement: async () => { calls += 1; return []; } });
  assert.equal(calls, 0);
  assert.equal(result.ok, true);
  assert.equal(result.complemented, undefined);
});

test("preflightScreen: essencial confirmado pela leitura complementar segue para a conta da tela com a caixa real", async () => {
  let payload;
  const result = await preflightScreen({ insert, capture, layout: { words: [...title, ...paragraph] }, fit: async (body) => { payload = body; return { plan: { ok: true } }; }, complement: async () => [...paragraph, ...button] });
  assert.equal(result.ok, true);
  const essential = payload.essential.find((item) => item.text === "Adicionar à sacola");
  assert.ok(essential.box && essential.box.y > 1300);
  assert.ok(payload.words.some((item) => item.word === "adicionar" && item.complementary), "a conta da tela vê as palavras do botão");
  assert.deepEqual(result.complemented.confirmed.map((item) => item.text), ["Adicionar à sacola"]);
});

test("preflightScreen: sem confirmação (ou leitura complementar com falha) bloqueia como antes", async () => {
  const fit = async (body) => ({ plan: { ok: body.essential.every((item) => item.box), reason: "texto essencial que a captura não mostra" } });
  const none = await preflightScreen({ insert, capture, layout: { words: [...title, ...paragraph] }, fit, complement: async () => paragraph });
  assert.equal(none.ok, false);
  assert.equal(none.blocking, true);
  assert.deepEqual(none.complemented.confirmed, []);
  const broken = await preflightScreen({ insert, capture, layout: { words: [...title, ...paragraph] }, fit, complement: async () => { throw new Error("sem OCR"); } });
  assert.equal(broken.ok, false);
  assert.equal(broken.blocking, true);
  const absent = await preflightScreen({ insert: { ...insert, essential: ["Finalizar compra"] }, capture, layout: { words: [...title, ...paragraph] }, fit, complement: async () => [...paragraph, ...button] });
  assert.equal(absent.ok, false);
});

test("preflightScreen sem complement: comportamento anterior", async () => {
  const fit = async (body) => ({ plan: { ok: body.essential.every((item) => item.box), reason: "texto essencial que a captura não mostra" } });
  const result = await preflightScreen({ insert, capture, layout: { words: [...title, ...paragraph] }, fit });
  assert.equal(result.ok, false);
  assert.equal(result.complemented, undefined);
});
