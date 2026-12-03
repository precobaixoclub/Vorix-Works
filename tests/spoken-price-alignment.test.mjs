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
