import test from "node:test";
import assert from "node:assert/strict";
import { instructionScreens, producerInstruction } from "../dist/application/creative-engine/plan-editorial-creative.js";

// 03/12/2026: o carrossel da CMKV saiu com "Mostre a matéria-prima usada na peça da campanha" na arte.
test("orientação de produção no texto da tela é reconhecida", () => {
  for (const text of [
    "Mostre a matéria-prima usada na peça da campanha",
    "Registre uma etapa de fabricação real",
    "Mostre uma etapa real da aplicação de arte autorizada",
    "Convide a conhecer a coleção ou consultar um lote",
    "Escolha outro desenho e preserve o enquadramento",
    "Use na capa o preço atual da ficha deste modelo",
    "Abra um macro real da textura",
    "Veja a textura em foto real, com luz neutra",
    "Use luz neutra e preserve a textura original",
    "Mostrar duas ofertas reais",
    "'Crie a conta' :: Tela inicial real",
    "Slide 3",
  ]) assert.equal(producerInstruction(text), true, text);
});

test("texto para o público passa, mesmo no imperativo", () => {
  for (const text of [
    "Registre a reunião com transparência e volte à conversa.",
    "Grave a conversa com transparência",
    "Mostre o produto com nitidez",
    "Compare antes de comprar",
    "Use três filtros",
    "Use suas cores",
    "Mantenha uma referência atualizada",
    "Apresente os produtos e direcione ao canal configurado",
    "Veja três modelos reais com disponibilidade conferida",
    "Abra o site pelo link na bio",
    "Abra a peça no catálogo",
    "Coloque a sua arte em contexto",
    "Peça completa",
    "O tecido chega à bancada",
  ]) assert.equal(producerInstruction(text), false, text);
});

test("instructionScreens aponta a tela e o texto", () => {
  assert.deepEqual(instructionScreens([{ headline: "A camiseta ganha forma", body: "Registre uma etapa de fabricação real" }, { headline: "Peça completa", body: "Pronta para a sua marca." }]),
    [{ screen: 1, text: "Registre uma etapa de fabricação real" }]);
});
