import test from "node:test";
import assert from "node:assert/strict";

// 03/12/2026: a voz passou a falar o preço por extenso e a conferência via "R$ 8,90" escrito pelo Whisper como
// "oito vírgula noventa" — a nova versão do vídeo foi barrada com "56% do roteiro ouvido".
test("preço falado por extenso × Whisper em algarismos: alinhamento e ordem reconhecem a mesma fala", async () => {
  const { alignScriptToAsr } = await import("../dist/application/video-editing/word-alignment.js");
  const { orderFidelity } = await import("../dist/application/video-editing/programmatic/audio-review.js");
  const { spokenNumbers } = await import("../dist/application/video-editing/programmatic/programmatic-brief.js");
  const script = spokenNumbers("Hoje por R$ 8,90 e o menor foi R$ 8,72.").split(/\s+/);
  for (const words of [["Hoje", "por", "R$", "8,90", "e", "o", "menor", "foi", "R$", "8,72."], ["Hoje", "por", "R$8,90", "e", "o", "menor", "foi", "R$8,72."]]) {
    const heard = words.map((word, i) => ({ word, start: i * 0.4, end: i * 0.4 + 0.35 }));
    assert.ok(alignScriptToAsr(script, heard).coverage >= 0.9, `cobertura (${words.join(" ")})`);
    assert.ok(orderFidelity(script.join(" "), heard) >= 0.9, `ordem (${words.join(" ")})`);
  }
});

test("sincronia por cena: palavra repetida da cena anterior não engana quando a locução está alinhada ao roteiro (CMKV 03/12: falso '−0,77 s')", async () => {
  const { syncReview } = await import("../dist/application/video-editing/programmatic/audio-review.js");
  const scenes = [{ start: 0, end: 3.18, voice: "Viu essa estampa no catálogo? Será que é igual?" }, { start: 3.18, end: 6.44, voice: "É a mesma estampa, na peça real." }];
  const times = [0.05, 0.27, 0.49, 0.89, 1.01, 2.03, 2.23, 2.41, 2.47, 3.4, 3.52, 3.6, 3.82, 4.58, 4.78, 5.08];
  const text = "Viu essa estampa no catálogo? Será que é igual? É a mesma estampa, na peça real.".split(/\s+/);
  const words = text.map((word, i) => ({ word, start: times[i], end: times[i] + 0.2 }));
  const r = syncReview(scenes, words);
  assert.equal(r[1].offset, 0.22); assert.equal(r[1].ok, true);
});
