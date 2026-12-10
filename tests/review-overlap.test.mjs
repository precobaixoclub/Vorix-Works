import test from "node:test";
import assert from "node:assert/strict";
import { REVIEW_OVERLAP, REVIEW_PROMPT_CHANGES, sceneReviewPrompt, upgradeRecordedReviewPrompt } from "../scripts/editorial/scene-review-prompt.mjs";

// SOBREPOSIÇÃO PELO EFEITO NA LEITURA (10/12/2026): a proteção contra texto coberto continua (o código existe e reprova);
// o que muda é o critério — prejuízo real à leitura, não a mera passagem de cabelo/ombro por letras que seguem legíveis.

test("o prompt de produção define sobreposicao_leitura pelo efeito na leitura e mantém o código como erro objetivo", () => {
  const prompt = sceneReviewPrompt({ contract: { screens: [] } });
  const line = prompt.split("\n").find((text) => text.startsWith("ERROS OBJETIVOS"));
  assert.ok(line.includes(REVIEW_OVERLAP));
  assert.ok(!line.includes("sobreposicao_leitura (algo cobre o texto),"), "a definição antiga saiu");
  assert.match(REVIEW_OVERLAP, /ilegível ou ambígua/);
  assert.match(REVIEW_OVERLAP, /informação comercial\/obrigatória comprometida/);
  assert.match(REVIEW_OVERLAP, /NÃO é erro objetivo/);
  assert.match(line, /texto_cortado/, "texto cortado continua erro objetivo");
});

test("prompt gravado com a definição antiga é atualizado (reavaliação/calibração)", () => {
  const change = REVIEW_PROMPT_CHANGES.find((item) => item.to === REVIEW_OVERLAP);
  assert.equal(change.from, "sobreposicao_leitura (algo cobre o texto)");
  const current = sceneReviewPrompt({ contract: { screens: [] } });
  let old = current;
  for (const item of [...REVIEW_PROMPT_CHANGES].reverse()) old = item.from ? old.replace(item.to, () => item.from) : old.replace(`\n${item.insert}`, "");
  assert.ok(old.includes("sobreposicao_leitura (algo cobre o texto)"));
  assert.equal(upgradeRecordedReviewPrompt(old), current);
});
