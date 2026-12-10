import test from "node:test";
import assert from "node:assert/strict";
import { symbolLine, symbolOnly, symbolShown, textVerification, transcriptionCheck } from "../scripts/editorial/design-studio.mjs";

// ELEMENTO TIPOGRÁFICO SÓ DE SÍMBOLOS (10/12/2026, PBC-044): o "?" de cada etiqueta, declarado essencial pelo Diretor e lido
// pela revisão ("other": "?"), saía como "texto essencial ausente" porque plainWords("?") é vazio. A confirmação exige
// evidência da IMAGEM (leitura da revisão fora dos campos principais, ou linha do OCR só com o símbolo) e o símbolo ISOLADO.

const copy044 = {
  headline: "Quantas ofertas você acha que ele tem?",
  support: "O mesmo produto pode aparecer em várias ofertas. No Preço Baixo Club você compara em um só lugar.",
  cta: "Chuta nos comentários e confira no link da bio",
  extras: [{ text: "?", kind: "tipografico", essential: true, source: "diretor" }],
};
const reading044 = { headline: copy044.headline, support: copy044.support, cta: copy044.cta, other: "?" };
const ocr = ["headline", "support", "cta"];
const withExtra = (text, more = {}) => ({ ...copy044, extras: [{ text, kind: "tipografico", essential: true, source: "diretor", ...more }] });

test("símbolo: o que é só de símbolos (e o que não é)", () => {
  for (const text of ["?", "!", "%", "●", "=", "&", "R$", "? ?", "+ =", "…"]) assert.equal(symbolOnly(text), true, text);
  for (const text of ["", "  ", "50%", "R$ 9", "Top 3", "PROMO", "é"]) assert.equal(symbolOnly(text), false, text);
});

test("declarado e presente (caso PBC-044 gravado): confirmado pela leitura da revisão, sem TEXT_MISMATCH", () => {
  const result = transcriptionCheck(copy044, reading044, { ocrConfirmed: ocr });
  assert.deepEqual(result.mismatch, []);
  assert.ok(result.confirmed.includes('complementar "?"'));
});

test("declarado e ausente: sem leitura do símbolo continua bloqueando", () => {
  for (const other of ["", undefined, "   "]) {
    const result = transcriptionCheck(copy044, { ...reading044, other }, { ocrConfirmed: ocr });
    assert.deepEqual(result.mismatch, ['texto essencial ao conceito ausente na arte: "?"'], String(other));
  }
});

test("símbolo incorreto: '!' no lugar de '?' não confirma", () => {
  const result = transcriptionCheck(copy044, { ...reading044, other: "! ! !" }, { ocrConfirmed: ocr });
  assert.ok(result.mismatch.some((item) => item.includes("ausente na arte")));
});

test("só no título (onde não é o elemento exigido): não comprova as etiquetas", () => {
  // O revisor transcreveu o título e nada fora dele; o "?" de "tem?" não é o elemento tipográfico independente.
  const onlyTitle = transcriptionCheck(copy044, { ...reading044, other: "" }, { ocrConfirmed: ocr });
  assert.ok(onlyTitle.mismatch.some((item) => item.includes("ausente na arte")));
  // Mesmo que o trecho do título vá parar em "other", o símbolo grudado na palavra não é elemento isolado.
  assert.equal(symbolShown("?", "tem?"), false);
  assert.equal(symbolShown("?", "ele tem?"), false);
  // OCR: com o mesmo símbolo no título, a linha "?" do OCR não basta (pode ser o título quebrado) — só a revisão confirma.
  const verification = textVerification(copy044, "Quantas ofertas\nvocê acha que ele tem\n?\nO mesmo produto");
  assert.ok(!verification.confirmed.includes("extra:?"));
});

test("presente várias vezes como recurso visual intencional: confirmado (com ou sem separadores de lista)", () => {
  for (const other of ["? ? ? ? ?", "?, ?, ?", "? · ? · ?", "\"?\" \"?\"", "?\n?\n?"]) {
    const result = transcriptionCheck(copy044, { ...reading044, other }, { ocrConfirmed: ocr });
    assert.deepEqual(result.mismatch, [], other);
  }
});

test("combinação de símbolos: a sequência inteira precisa aparecer isolada", () => {
  const copy = withExtra("+ =");
  assert.deepEqual(transcriptionCheck(copy, { ...reading044, other: "+ =" }, { ocrConfirmed: ocr }).mismatch, []);
  assert.ok(transcriptionCheck(copy, { ...reading044, other: "+" }, { ocrConfirmed: ocr }).mismatch.length, "metade não basta");
  assert.ok(transcriptionCheck(copy, { ...reading044, other: "= +" }, { ocrConfirmed: ocr }).mismatch.length, "ordem errada não basta");
  const money = withExtra("R$");
  assert.deepEqual(transcriptionCheck(money, { ...reading044, other: "R$" }, { ocrConfirmed: ocr }).mismatch, []);
  assert.ok(transcriptionCheck(money, { ...reading044, other: "R" }, { ocrConfirmed: ocr }).mismatch.length);
});

test("OCR: uma linha só com o símbolo confirma (símbolo que não está nos campos principais)", () => {
  const copy = { ...withExtra("●"), headline: "Tudo num lugar só" };
  assert.ok(textVerification(copy, "Tudo num lugar só\n● ● ●\nconfira").confirmed.includes("extra:●"));
  assert.ok(!textVerification(copy, "Tudo num lugar só ●\nconfira").confirmed.includes("extra:●"), "dentro de outra linha não");
  assert.ok(!textVerification(copy, "Tudo num lugar só\nconfira").confirmed.includes("extra:●"), "sem leitura não");
  assert.equal(symbolLine("●", "●●"), false, "sequência colada não é a repetição declarada");
});

test("a declaração do Diretor sozinha nunca confirma", () => {
  const result = transcriptionCheck(copy044, { ...reading044, other: "" }, { ocrConfirmed: [...ocr] });
  assert.ok(result.mismatch.length);
  assert.ok(!textVerification(copy044, "").confirmed.includes("extra:?"));
});

test("textos convencionais com pontuação: conferência de sempre", () => {
  const copy = { headline: "Chegou! Confira já.", support: "Frete grátis?", cta: "Compre agora", extras: [{ text: "Novidade!", kind: "selo_editorial" }] };
  assert.deepEqual(transcriptionCheck(copy, { headline: "Chegou! Confira já", support: "Frete grátis?", cta: "Compre agora", other: "Novidade!" }).mismatch, []);
  // Grafia errada continua bloqueando.
  assert.ok(transcriptionCheck(copy, { headline: "Chegou! Confira ja.", support: "Frete grátis?", cta: "Compre agora", other: "" }).mismatch.length);
  // Texto não aprovado continua bloqueando.
  assert.ok(transcriptionCheck(copy, { headline: "Chegou! Confira já.", support: "Frete grátis?", cta: "Compre agora", other: "Só hoje" }).mismatch.length);
});

test("preços e percentuais não autorizados: '%'/'R$' declarados não liberam número", () => {
  const percent = withExtra("%");
  for (const other of ["50 %", "5 %", "% 5", "% 50%", "R$ 9"]) {
    const result = transcriptionCheck(percent, { ...reading044, other }, { ocrConfirmed: ocr });
    assert.ok(result.mismatch.some((item) => item.startsWith("texto não aprovado")), other);
  }
  const money = withExtra("R$");
  for (const other of ["R$ 99,90", "R$ 9", "R$ 1"]) {
    const result = transcriptionCheck(money, { ...reading044, other }, { ocrConfirmed: ocr });
    assert.ok(result.mismatch.some((item) => item.startsWith("texto não aprovado")), other);
  }
  // Algarismo solto sem símbolo nenhum também (antes passava com 1 caractere).
  assert.ok(transcriptionCheck(copy044, { ...reading044, other: "? 7" }, { ocrConfirmed: ocr }).mismatch.some((item) => item.startsWith("texto não aprovado")));
});

test("sem evidência suficiente (revisão sem transcrição): indisponível, nunca aprovado por omissão", () => {
  assert.equal(transcriptionCheck(copy044, undefined).unavailable, true);
  assert.equal(transcriptionCheck(copy044, null).unavailable, true);
});

test("símbolo opcional (não essencial) ausente não é defeito; presente é confirmado", () => {
  const copy = withExtra("!", { essential: false });
  assert.deepEqual(transcriptionCheck(copy, { ...reading044, other: "" }, { ocrConfirmed: ocr }).mismatch, []);
  assert.ok(transcriptionCheck(copy, { ...reading044, other: "!" }, { ocrConfirmed: ocr }).confirmed.includes('complementar "!"'));
});
