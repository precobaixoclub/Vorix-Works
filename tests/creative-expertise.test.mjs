import test from "node:test";
import assert from "node:assert/strict";

test("repertório seletivo: só o segmento, o modo e o formato da pauta (poucas linhas)", async () => {
  const { expertiseFor } = await import("../dist/application/creative-engine/creative-expertise.js");
  const fashion = expertiseFor({ businessKind: "physical_products", presentation: "fashion_campaign", mode: "physical_product", format: "image" });
  assert.ok(fashion.every((line) => /^Moda/.test(line)));
  const saas = expertiseFor({ businessKind: "software", mode: "software", format: "image" });
  assert.ok(saas.some((line) => /tela verdadeira/.test(line)));
  assert.ok(saas.some((line) => /RESULTADO para quem usa/.test(line)));
  assert.ok(saas.join(" ").length < 320, "repertório curto (economia de tokens)");
  assert.ok(!saas.some((line) => /Moda|Carrossel/.test(line)));
  const conceptual = expertiseFor({ businessKind: "software", mode: "conceptual", format: "carousel", rules: { distinctAssets: true } });
  assert.ok(conceptual.some((line) => /assunto concreto ligado ao texto/.test(line)));
  assert.ok(conceptual.some((line) => /nenhuma imagem repetida/.test(line)));
  assert.ok(conceptual.length <= 5);
  assert.deepEqual(expertiseFor({}), []);
});

test("composição por tela: a cena do slide escrita pelo Diretor pesa na escolha do arquétipo daquele slide", async () => {
  const { preferredArchetypes } = await import("../dist/application/creative-engine/creative-director.js");
  const direction = { concept: { language: "cinematografica", name: "Dia corrido", visualDevice: "luz de fim de tarde" } };
  const allowed = ["concept_closeup", "concept_scene", "concept_metaphor"];
  const cover = preferredArchetypes(direction, allowed);
  const slide = preferredArchetypes(direction, allowed, "close no detalhe das mãos segurando o convite");
  assert.equal(slide[0], "concept_closeup");
  assert.notDeepEqual(slide, cover, "a cena do slide muda a preferência em relação à capa");
  assert.ok(slide.every((id) => allowed.includes(id)), "nunca libera o que não é permitido");
});

test("3D disponível como qualquer linguagem conceitual (mesma base); pedido explícito de 3D só reforça", async () => {
  const { COMPOSITION_ARCHETYPES } = await import("../dist/application/creative-engine/creative-spec.js");
  const affinity = COMPOSITION_ARCHETYPES.find((item) => item.id === "concept_3d").affinity;
  const count = (text) => (text.match(new RegExp(affinity.source, "g")) ?? []).length;
  const base = (id, text) => (text.match(new RegExp(COMPOSITION_ARCHETYPES.find((item) => item.id === id).affinity.source, "g")) ?? []).length;
  // Pauta comum: 3D tem a mesma base das outras linguagens conceituais (nem puxado, nem barrado).
  assert.equal(count("sistema de gestao digital com dados no app e automacao"), base("concept_scene", "sistema de gestao digital com dados no app e automacao"));
  assert.ok(count("visual futurista, render 3d, inteligencia artificial") >= 3);
});
