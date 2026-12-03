import test from "node:test";
import assert from "node:assert/strict";

function wav(seconds, rate = 48000, bytesPerSample = 2) {
  const data = Buffer.alloc(Math.round(seconds * rate) * bytesPerSample);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + data.length, 4); h.write("WAVE", 8);
  h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * bytesPerSample, 28); h.writeUInt16LE(bytesPerSample, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

test("locução gravada pelo VoxCPM2: duração lida do cabeçalho WAV", async () => {
  const { wavSeconds } = await import("../dist/interfaces/worker/programmatic-tools.js");
  assert.equal(wavSeconds(wav(4.5)), 4.5);
  assert.throws(() => wavSeconds(Buffer.from("nada disso é wav")), /não é WAV/);
});

test("VoxCPM2 só entra quando ligado e devolve a identidade do motor", async () => {
  const host = await import("../scripts/editorial/programmatic-video-host.mjs");
  assert.equal(host.VOXCPM_ENGINE.engine, "voxcpm2");
  assert.equal(typeof host.voxcpmTakes, "function");
  assert.match(host.VOXCPM_ENGINE.model, /fp32/);
});

test("tomadas: padrão 2 sementes; a melhor é a de maior cobertura, empate fica a mais curta", async () => {
  const { voxcpmSeeds, bestTake } = await import("../scripts/editorial/programmatic-video-host.mjs");
  assert.deepEqual(voxcpmSeeds(2), [51, 13]); assert.deepEqual(voxcpmSeeds(9), [51, 13, 5, 29]); assert.deepEqual(voxcpmSeeds(0), [51]);
  assert.equal(bestTake([{ seed: 51, coverage: 0.9, seconds: 14 }, { seed: 13, coverage: 1, seconds: 15 }]).seed, 13);
  assert.equal(bestTake([{ seed: 51, coverage: 1, seconds: 15 }, { seed: 13, coverage: 1, seconds: 14 }]).seed, 13);
});

test("voz do vídeo recebe a grafia de pronúncia (Club → clâb, como no comercial do terminal); o roteiro escrito não muda", async () => {
  const { speechText } = await import("../dist/application/video-editing/programmatic/programmatic-brief.js");
  assert.equal(speechText("No Preço Baixo Club, compare antes no Pix."), "No Preço Baixo clâb, compare, antes no píks.");
  assert.equal(speechText("Clube e clubes ficam iguais"), "Clube e clubes ficam iguais");
  assert.equal(speechText("Shopee e KaBuM no site"), "Xopí e Cabúm no sáite");
  const { DEFAULT_LEXICON } = await import("../dist/application/video-editing/speech-script.js");
  assert.equal(DEFAULT_LEXICON.Club, "clâb", "um léxico só para os dois fluxos");
});

test("tomada com som a mais (resíduo entre frases) perde para a limpa de mesma cobertura", async () => {
  const { bestTake, extraWords } = await import("../scripts/editorial/programmatic-video-host.mjs");
  assert.equal(extraWords("compare o preço aã antes", ["compare o preço", "antes"]), 1);
  assert.equal(extraWords("compare", ["compare o preço"]), 0);
  assert.equal(bestTake([{ seed: 51, coverage: 1, extra: 2, seconds: 14 }, { seed: 13, coverage: 1, extra: 0, seconds: 15 }]).seed, 13);
  assert.equal(bestTake([{ seed: 51, coverage: 0.9, extra: 0, seconds: 14 }, { seed: 13, coverage: 1, extra: 3, seconds: 15 }]).seed, 13, "cobertura continua mandando");
});
