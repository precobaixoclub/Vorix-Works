// Validação de voz antes do render: defeitos objetivos (não mede naturalidade).
import test from "node:test";
import assert from "node:assert/strict";
import { phraseSpoken, validateVoice } from "../dist/application/video-editing/voice-validation.js";

const say = (text, start = 0, step = 0.36) => text.split(" ").map((word, i) => ({ word, start: start + i * step, end: start + i * step + 0.24 }));
const phrases = ["Tá em oferta. E agora?", "Antes de decidir, dá uma olhada no Preço Baixo Club.", "Compare antes de comprar."];

test("voz limpa: marcas ditas (Whisper escreve 'clube'), sem pausa anormal, ritmo e volume consistentes", () => {
  const heard = say("Está em oferta. E agora? Antes de decidir, dá uma olhada no preço baixo clube. Compare antes de comprar.");
  const v = validateVoice({ phrases, heard, coverage: 0.95, loudnessDb: [-18, -18.5, -17.8], required: ["Preço Baixo Club", "Compare antes de comprar"] });
  assert.deepEqual(v.issues, []);
  assert.ok(v.ok && v.metrics.syllablesPerSecond > 4 && v.metrics.syllablesPerSecond < 7);
});

test("defeitos objetivos: marca embolada, pausa anormal, frase sumindo, ritmo saltando", () => {
  const heard = [...say("Tá em oferta. E agora?"), ...say("Antes de decidir, dá uma olhada no preço baixo clave.", 2.6, 0.12), ...say("Compare antes de comprar.", 6.5)];
  const v = validateVoice({ phrases, heard, coverage: 0.8, loudnessDb: [-18, -25, -17], required: ["Preço Baixo Club"] });
  for (const expected of ["inteligibilidade baixa", 'não reconhecido como dito: "Preço Baixo Club"', "pausa anormal", "intensidade irregular", "ritmo irregular"]) assert.ok(v.issues.some((i) => i.includes(expected)), `${expected}: ${v.issues.join(" | ")}`);
  assert.equal(v.ok, false);
  assert.equal(phraseSpoken("micro-ondas", say("olha esse microondas")), true);
});
