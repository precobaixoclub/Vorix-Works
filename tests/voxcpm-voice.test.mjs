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

test("preço falado por extenso (03/12: 'todos os preços que ele falou, falou errado') e refação de pronúncia regrava com a mesma voz", async () => {
  const { spokenNumbers } = await import("../dist/application/video-editing/programmatic/programmatic-brief.js");
  assert.equal(spokenNumbers("Hoje por R$ 8,90, antes R$ 9,34."), "Hoje por oito reais e noventa centavos, antes nove reais e trinta e quatro centavos.");
  assert.equal(spokenNumbers("R$ 10.187,49 e 49% OFF"), "dez mil cento e oitenta e sete reais e quarenta e nove centavos e quarenta e nove por cento OFF");
  assert.equal(spokenNumbers("em 107 verificações de 3 lojas"), "em cento e sete verificações de três lojas");
  const { classifyRedo, planRedo } = await import("../dist/application/video-editing/programmatic/programmatic-redo.js");
  const c = classifyRedo("único detalhe é a narração ao falar os preços, mas o vídeo ficou muito bom", 6);
  assert.deepEqual(c.targets, ["voice"]); assert.equal(c.voice.rerecord, true);
  const plan = planRedo(c);
  assert.equal(plan.narrate, true); assert.equal(plan.aiEdit, false, "não mexe na composição");
  assert.ok(plan.reuse.includes("código da composição"));
});

test("tomadas adaptativas: só grava a 2ª se a 1ª perder palavra do roteiro ou tiver som a mais", async () => {
  const { goodTake } = await import("../scripts/editorial/programmatic-video-host.mjs");
  assert.equal(goodTake({ coverage: 1, extra: 0 }), true);
  assert.equal(goodTake({ coverage: 0.98, extra: 1 }), true);
  assert.equal(goodTake({ coverage: 0.9, extra: 0 }), false, "perdeu palavra: grava outra");
  assert.equal(goodTake({ coverage: 1, extra: 3 }), false, "som a mais: grava outra");
});
