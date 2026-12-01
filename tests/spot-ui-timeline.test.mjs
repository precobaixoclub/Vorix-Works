// Linha do tempo do Spot de interface guiada pela fala (prova do Preço Baixo Club, 29/11/2026).
import test from "node:test";
import assert from "node:assert/strict";
import { pullSpeechToText, shotWordRanges, speechGuidedTimeline, textSpeechMismatches, SPOT_UI_MIN_SECONDS } from "../dist/application/video-editing/spot-ui-timeline.js";

const shot = (kind, voiceLine, extra = {}) => ({ kind, seconds: 2, voiceLine, ...extra });

test("o texto da tela puxa a fala: 'mais barato' sai do plano do veredito para o plano do gráfico que o prova", () => {
  const shots = [
    shot("ui_focus", "Pode esperar. Já esteve mais barato nos últimos trinta dias.", { label: "Pode esperar" }),
    shot("chart_trace", "", { label: "Mais barato" }),
    shot("ui_focus", "É um bom momento pra comprar. Tá no menor preço dos últimos trinta dias.", { label: "Bom momento" }),
    shot("chart_trace", "Antes de decidir,", { label: "Menor preço" }),
  ];
  const changes = pullSpeechToText(shots);
  assert.equal(changes.length, 2);
  assert.equal(shots[0].voiceLine, "Pode esperar.");
  assert.equal(shots[1].voiceLine, "Já esteve mais barato nos últimos trinta dias.");
  assert.equal(shots[3].voiceLine, "Tá no menor preço dos últimos trinta dias. Antes de decidir,");
  // Título que é a ÚNICA frase do plano anterior não esvazia aquele plano.
  const solo = [shot("ui_focus", "Pode esperar."), shot("chart_trace", "", { label: "Pode esperar" })];
  assert.deepEqual(pullSpeechToText(solo), []);
});

test("cortes guiados pela fala, tempo mínimo por plano com respiro na voz e posição final de cada palavra", () => {
  const script = "Tá em oferta. E agora? Olha esse micro-ondas.".split(" ");
  // Bloco contínuo de 3,0 s: as falas chegariam rápido demais para o gancho e o aparelho.
  const words = script.map((w, i) => ({ word: w, start: 0.05 + i * 0.4, end: 0.05 + i * 0.4 + 0.32 }));
  const shots = [shot("hook_type", "Tá em oferta."), shot("hook_type", "E agora?"), shot("ui_device", "Olha esse micro-ondas.")];
  const ranges = shotWordRanges(shots, script);
  assert.deepEqual(ranges, [{ from: 0, to: 3 }, { from: 3, to: 5 }, { from: 5, to: 8 }]);
  const t = speechGuidedTimeline(shots, words, 3.3, ranges);
  // Cada plano dura ao menos o mínimo do seu tipo.
  assert.ok(t.shots[1].at - t.shots[0].at >= SPOT_UI_MIN_SECONDS.hook_type - 1e-6);
  assert.ok(t.shots[2].at - t.shots[1].at >= SPOT_UI_MIN_SECONDS.hook_type - 1e-6);
  // A voz foi cortada só nas fronteiras entre falas (respiros) e a 1ª palavra de cada plano cai DENTRO dele.
  assert.equal(t.runs.length, 2, "um respiro: o 2º gancho já cabia, o aparelho não");
  for (const [k, s] of t.shots.entries()) {
    const first = t.placed(words[ranges[k].from].start);
    assert.ok(first >= s.at - 1e-6 && first <= s.at + 0.3, `plano ${k + 1}: 1ª palavra em ${first.toFixed(2)} e plano em ${s.at.toFixed(2)}`);
  }
  assert.ok(t.total >= t.shots[2].at + SPOT_UI_MIN_SECONDS.ui_device);
});

test("plano sem fala no meio abre um respiro do tamanho pedido e a fala seguinte continua depois dele", () => {
  const script = "Pode esperar. Já esse microfone.".split(" ");
  const words = script.map((w, i) => ({ word: w, start: 0.1 + i * 0.35, end: 0.1 + i * 0.35 + 0.3 }));
  const shots = [shot("ui_focus", "Pode esperar."), { kind: "chart_trace", seconds: 2.4, voiceLine: "" }, shot("ui_device", "Já esse microfone.")];
  const ranges = shotWordRanges(shots, script);
  const t = speechGuidedTimeline(shots, words, 2.0, ranges);
  const gapStart = t.placed(words[1].end - 0.001), resume = t.placed(words[2].start);
  assert.ok(resume - gapStart >= 2.0, `respiro de ${(resume - gapStart).toFixed(2)} s`);
  assert.ok(t.shots[2].at >= t.shots[1].at + 2.0);
});

test("verificação texto × fala aponta o título que aparece sem ser dito e aceita compostos ('micro ondas' = 'microondas')", () => {
  const spoken = [{ word: "Pode", start: 5, end: 5.3 }, { word: "esperar.", start: 5.3, end: 5.8 }, { word: "microondas", start: 3.2, end: 3.8 }, { word: "Antes", start: 17, end: 17.3 }];
  const issues = textSpeechMismatches([{ at: 4.9, seconds: 3.7, texts: ["Pode esperar"] }, { at: 2.9, seconds: 1.8, texts: ["Micro ondas"] }, { at: 16.9, seconds: 2.4, texts: ["Menor preço", "precobaixoclub.com.br"] }], spoken);
  assert.deepEqual(issues, ['plano 3: "Menor preço" aparece sem ser dito (±1.2 s)']);
});
