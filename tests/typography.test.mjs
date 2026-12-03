import test from "node:test";
import assert from "node:assert/strict";

test("tipografia do Diretor: repertório conferido, marca serifada só usa serifada, destaque é uma palavra", async () => {
  const { sanitizeTypography, typographyLines, TYPE_REPERTOIRE } = await import("../dist/application/creative-engine/typography.js");
  assert.deepEqual(sanitizeTypography({ face: "archivo-condensed", case: "upper", accentWord: "TOPO?", reason: "impacto" }), { face: "archivo-condensed", case: "upper", accentWord: "TOPO", reason: "impacto" });
  assert.equal(sanitizeTypography({ face: "space-grotesk", case: "sentence", accentWord: "", reason: "" }, { serifOnly: true }).face, TYPE_REPERTOIRE.find((f) => f.serif).id, "marca serifada não recebe fonte sem serifa");
  assert.equal(sanitizeTypography({ face: "comic-sans", case: "upper" }), undefined);
  const lines = typographyLines({ serifOnly: true, recent: ["fraunces"] }).join(" ");
  assert.match(lines, /TIPOGRAFIA DO TÍTULO/); assert.doesNotMatch(lines, /space-grotesk/); assert.match(lines, /varie/);
  const { readFile } = await import("node:fs/promises");
  for (const face of TYPE_REPERTOIRE) assert.ok((await readFile(new URL(`../dist/infrastructure/rendering/assets/${face.file}`, import.meta.url))).length > 10_000, face.file);
});

test("título na fonte escolhida: a quebra de linha usa a largura da própria fonte e o corpo cresce até o que ela aguenta", async () => {
  const { planText } = await import("../scripts/editorial/codex-social-render.mjs");
  const headline = "O PREÇO DE HOJE ESTÁ PERTO DO TOPO?";
  const base = planText({ layout: "top", headline, body: "Antes de comprar, olhe o histórico.", cta: "" });
  const condensed = planText({ layout: "top", headline, body: "Antes de comprar, olhe o histórico.", cta: "", titleFace: { maxSize: 112, factor: 0.498 } });
  const expanded = planText({ layout: "top", headline, body: "Antes de comprar, olhe o histórico.", cta: "", titleFace: { maxSize: 76, factor: 0.915 } });
  assert.ok(condensed.title.size > base.title.size, "condensada: título maior que o padrão antigo");
  for (const plan of [condensed, expanded]) for (const line of plan.title.lines) assert.ok(line.length * plan.title.size * (plan === condensed ? 0.498 : 0.915) <= plan.fieldWidth, `linha cabe: ${line}`);
});

test("Diretor recebe a tipografia no pedido e no schema", async () => {
  const { creativeDirectionSchema, briefFromIdea, selectCreativeDirection } = await import("../dist/application/creative-engine/creative-director.js");
  assert.ok(creativeDirectionSchema.required.includes("typography"));
  const brief = briefFromIdea({ medium: "image", brand: { name: "X" }, idea: { title: "t" }, instructions: [], inventory: { have: [], produceLocally: [], imageEngine: [], unavailable: [], footage: 0 }, typography: { recent: ["sora"] } });
  assert.match(brief.prompt, /TIPOGRAFIA DO TÍTULO/);
  const concept = (id) => ({ id, name: `Conceito ${id}`, language: "x", idea: `ideia ${id}`, hook: "h", story: "s", reveal: "r", closing: "c", visualDevice: "v", resources: [], usesRealisticFootage: false, impact: 4, originality: 4, feasibility: 4, brandFit: 4 });
  const d = selectCreativeDirection({ intent: "i", objective: "o", emotion: "e", audienceInsight: "a", requiredCovered: [], concepts: [concept("A"), concept("B"), concept("C")], chosen: "A", rationale: "r", typography: { face: "bricolage", case: "sentence", accentWord: "topo", reason: "ousada" } }, { inventory: { footage: 0 } });
  assert.equal(d.typography.face, "bricolage");
});
