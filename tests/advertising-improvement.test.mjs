// MELHORIA PUBLICITÁRIA (09/12/2026) — correções gerais com as peças reais como prova: o que já funcionava na CMKV-030b e na
// PBC-036c continua igual; o que o RA-NOVA-2026-040/040c perdia (texto verificado descartado, decisões apagadas do pedido)
// passa a ser preservado, sem afrouxar o que é barrado.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanImageDirection, declaredTexts, requestTextConsistency, withoutUndeclaredClauses } from "../scripts/editorial/design-studio.mjs";

const REAL = JSON.parse(readFileSync(new URL("./fixtures/melhoria-publicitaria/direcoes-reais.json", import.meta.url), "utf8"));
const clean = (item) => cleanImageDirection(item.direction, { declared: declaredTexts(item.copy).map((entry) => entry.text), mentions: ["Rumo ao Altar", "CMKV Wears"], reproduces: false });

test("D2 limpeza cirúrgica (RA-040): sai a sub-frase do apoio descartado; fica a posição do aviso declarado", () => {
  const result = clean(REAL["RA-040"]);
  assert.doesNotMatch(result.text, /Montem o site/);
  assert.match(result.text, /Near the phone, a very small discreet caption in taupe: "Casal fictício de demonstração"/);
  assert.deepEqual(result.undeclared.map((item) => item.quote.slice(0, 13)), ["Montem o site"]);
  assert.equal(result.normalized.length, 1);
});

test("D2 limpeza cirúrgica (RA-040c): sai o apoio descartado e a tipografia dele; fica a chamada aprovada com o estilo", () => {
  const result = clean(REAL["RA-040c"]);
  assert.doesNotMatch(result.text, /Monte o site de graça|letra serifada pequena/);
  assert.match(result.text, /a chamada "Veja como fica no link da bio" em pequeno rótulo de bordas arredondadas rosewood com texto creme\./);
});

test("D2: o pedido limpo continua consistente (nenhum texto não declarado chega ao gerador)", () => {
  for (const id of ["RA-040", "RA-040c", "CMKV-030b"]) {
    const item = REAL[id];
    const result = clean(item);
    const texts = declaredTexts(item.copy);
    const prompt = `${result.text}\n\nREQUISITOS FIXOS DA PEÇA:\n- TEXTO NA IMAGEM: ${texts.map((entry) => `${entry.role} "${entry.text}"`).join("; ")}.`;
    const check = requestTextConsistency(prompt, { copy: item.copy, mentions: ["Rumo ao Altar", "CMKV Wears"] });
    assert.equal(check.ok, true, `${id}: ${check.problems.join("; ")}`);
  }
});

test("D2: frase que SÓ pede texto não declarado sai inteira, como antes (CMKV-030b 'COLEÇÃO 01')", () => {
  const result = clean(REAL["CMKV-030b"]);
  assert.ok(result.removed.length >= 2);
  assert.equal(result.normalized.length, 0);
  assert.doesNotMatch(result.text, /COLEÇÃO 01|Coleção 01/);
  assert.equal(withoutUndeclaredClauses(`Um selo "EDIÇÃO 02" no canto, em letras douradas.`, [{ quote: "EDIÇÃO 02" }], ["Sua marca."]), undefined);
});

test("D2: oração com texto aprovado e não declarado juntos — sai só a não declarada, sem sobrar aspas dela", () => {
  const out = withoutUndeclaredClauses(`No topo o título "Sua marca." em branco, e um selo "NOVO" em dourado ao lado.`, [{ quote: "NOVO" }], ["Sua marca."]);
  assert.equal(out, `No topo o título "Sua marca." em branco.`);
});
