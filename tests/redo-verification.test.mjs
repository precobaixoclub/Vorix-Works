import test from "node:test";
import assert from "node:assert/strict";
import { reasonIsRepetition, redoCriteria, redoDecision, redoPairs, redoVerdict, redoVerifyMode, redoVerifyPrompt } from "../scripts/editorial/redo-verification.mjs";

test("modo: enforce por padrão; observe/off por variável; valor inválido volta a enforce", () => {
  assert.equal(redoVerifyMode({}), "enforce");
  assert.equal(redoVerifyMode({ VORIX_REDO_VERIFY: "observe" }), "observe");
  assert.equal(redoVerifyMode({ VORIX_REDO_VERIFY: "OFF" }), "off");
  assert.equal(redoVerifyMode({ VORIX_REDO_VERIFY: "talvez" }), "enforce");
});

test("critérios: limpos, sem repetição, no máximo 5; sem critério usa o próprio motivo", () => {
  assert.deepEqual(redoCriteria(["  cada tela mostra uma captura diferente ", "cada tela mostra uma captura diferente", "ok"], "x"), ["cada tela mostra uma captura diferente"]);
  assert.equal(redoCriteria(Array.from({ length: 9 }, (_, i) => `critério visível número ${i}`), "x").length, 5);
  const fallback = redoCriteria([], "mesmo print em todas as telas");
  assert.equal(fallback.length, 1);
  assert.match(fallback[0], /mesmo print em todas as telas/);
});

test("veredito: só 'fixed' com todos os critérios atendidos; critério sem resposta conta como não atendido", () => {
  const criteria = ["cada tela mostra uma captura diferente", "a tela 2 mostra a tela real de agenda"];
  const ok = redoVerdict({ fixed: true, problem: "", criteria: [{ criterion: criteria[0], met: true, evidence: "telas 1-4 distintas" }, { criterion: criteria[1], met: true, evidence: "tela 2 = agenda" }] }, { criteria });
  assert.equal(ok.status, "fixed");
  // O revisor diz fixed=true mas um critério ficou de fora: não comprovado.
  const partial = redoVerdict({ fixed: true, problem: "", criteria: [{ criterion: criteria[0], met: true, evidence: "" }] }, { criteria });
  assert.equal(partial.status, "not_fixed");
  assert.deepEqual(partial.failed, [criteria[1]]);
  assert.match(partial.problem, /tela 2/);
  const bad = redoVerdict({ fixed: false, problem: "a tela 3 repete o print da tela 1", criteria: [{ criterion: criteria[0], met: false, evidence: "tela 3 = tela 1" }, { criterion: criteria[1], met: true, evidence: "" }] }, { criteria });
  assert.equal(bad.status, "not_fixed");
  assert.equal(bad.problem, "a tela 3 repete o print da tela 1");
});

test("veredito: revisor indisponível (sem cota) ou resposta incoerente = inconclusivo, nunca trava a fila", () => {
  assert.equal(redoVerdict(undefined, { criteria: ["x"] }).status, "inconclusive");
  assert.equal(redoVerdict({ fixed: "sim" }, { criteria: ["x"] }).status, "inconclusive");
  assert.equal(redoDecision({ mode: "enforce", verdict: { status: "inconclusive" }, finalAttempt: false }), "submit");
});

test("decisão: não comprovada → 1 nova tentativa → revisão manual; observe e off só registram", () => {
  const notFixed = { status: "not_fixed" };
  assert.equal(redoDecision({ mode: "enforce", verdict: notFixed, finalAttempt: false }), "retry");
  assert.equal(redoDecision({ mode: "enforce", verdict: notFixed, finalAttempt: true }), "manual_review");
  assert.equal(redoDecision({ mode: "observe", verdict: notFixed, finalAttempt: false }), "submit");
  assert.equal(redoDecision({ mode: "off", verdict: notFixed, finalAttempt: true }), "submit");
  assert.equal(redoDecision({ mode: "enforce", verdict: { status: "fixed" }, finalAttempt: false }), "submit");
});

test("pares: telas criticadas com antes×depois; repetição olha a série inteira (máx. 10 imagens)", () => {
  const before = ["b1", "b2", "b3", "b4", "b5", "b6", "b7"];
  const after = ["a1", "a2", "a3", "a4", "a5", "a6", "a7"];
  assert.deepEqual(redoPairs({ previousImages: before, finalImages: after, imageScreens: [2] }), [{ screen: 2, before: "b2", after: "a2" }]);
  const all = redoPairs({ previousImages: before, finalImages: after, imageScreens: [3, 5], allScreens: true });
  assert.equal(all.length, 7);
  assert.equal(all.filter((pair) => pair.before).length, 2);
  assert.ok(all.reduce((sum, pair) => sum + (pair.before ? 2 : 1), 0) <= 10);
  // Tela reprovada indisponível (null): compara só a nova.
  assert.deepEqual(redoPairs({ previousImages: [null], finalImages: ["a1"] }), [{ screen: 1, before: undefined, after: "a1" }]);
  assert.equal(reasonIsRepetition("Mesmo print em todas as telas"), true);
  assert.equal(reasonIsRepetition("print repetido"), true);
  assert.equal(reasonIsRepetition("a imagem não tem relação com o texto"), false);
});

test("pedido ao revisor: motivo literal, ordem das imagens e critérios numerados", () => {
  const prompt = redoVerifyPrompt({ reason: "Mesmo print em todas as telas", criteria: ["cada tela mostra uma captura diferente"], pairs: [{ screen: 1, before: "b", after: "a" }, { screen: 2, after: "a2" }], reasons: ["anterior", "Mesmo print em todas as telas"] });
  assert.match(prompt, /"Mesmo print em todas as telas"/);
  assert.match(prompt, /1\) tela 1 — VERSÃO REPROVADA \| 2\) tela 1 — VERSÃO NOVA \| 3\) tela 2 — VERSÃO NOVA/);
  assert.match(prompt, /1\. cada tela mostra uma captura diferente/);
  assert.match(prompt, /"anterior"/);
});
