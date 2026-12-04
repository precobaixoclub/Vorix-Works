import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BRAND_LANGUAGE, QUALITY_CRITERIA, planPrompt, planSchema, reviewSchema, studioPrompt, claudeCost } from "../scripts/editorial/art-studio/art-prompts.mjs";

test("estúdio de arte: linguagem própria por marca e os 12 critérios de revisão pedidos pelo cliente", () => {
  assert.equal(Object.keys(BRAND_LANGUAGE).length, 4);
  assert.match(BRAND_LANGUAGE["workspace-cee-prelaunch-mv47cmfh"], /PREMIUM DE MODA/);
  assert.match(BRAND_LANGUAGE["workspace-mwmumsxd-fmvh3h"], /EMOCIONAL/);
  assert.equal(QUALITY_CRITERIA.length, 12);
  assert.deepEqual(reviewSchema.properties.scores.required, QUALITY_CRITERIA.map(([k]) => k));
});

test("plano do diretor: texto exato, materiais reais primeiro, no máximo 2 ativos gerados e pensados para a composição", () => {
  const p = planPrompt({ brand: "Marca", language: "x", idea: { title: "t" }, screen: { headline: "Título" }, materials: [{ id: "M1", label: "tela", kind: "software_capture", width: 10, height: 10 }], palette: [], notes: "" });
  assert.match(p, /TEXTO DA ARTE \(EXATO/);
  assert.match(p, /MATERIAIS REAIS vêm antes de qualquer imagem gerada/);
  assert.match(p, /qual área precisa ficar LIMPA/);
  assert.equal(planSchema.properties.generated.maxItems, 2);
});

test("designer: renderiza, olha e corrige com limite de rodadas; correção da revisão entra na rodada seguinte", () => {
  const s = studioPrompt({ brand: "M", language: "x", plan: {}, brief: { materials: [], logos: [], text: { headline: "h" } }, fixes: ["mover o logo"], round: 2 });
  assert.match(s, /nunca passe de 4/);
  assert.match(s, /CORREÇÃO OBRIGATÓRIA desta rodada 2/);
  assert.match(s, /data-protect/);
});

test("custo pela tabela pública da API (Opus 5.5: US$ 4 / 20, cache US$ 0,20 leitura e 5 escrita por milhão)", () => {
  assert.equal(claudeCost("claude-opus-5-5", { input: 1e6 }), 4);
  assert.equal(claudeCost("claude-opus-5-5", { output: 1e6 }), 20);
  assert.equal(claudeCost("claude-opus-5-5", { cacheRead: 1e6, cacheWrite: 1e6 }), 5.2);
});

test("validações determinísticas do render: margem, corpo mínimo, sobreposição, logo, texto obrigatório e ampliação", () => {
  const src = readFileSync("assets/art-kit/render-art.mjs", "utf8");
  for (const re of [/const MARGIN = 40/, /const MIN_FONT = 26/, /textos sobrepostos/, /texto sobre área protegida/, /texto obrigatório ausente ou alterado/, /logo oficial ausente/, /imagem ampliada/])
    assert.match(src, re);
});
