import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { parseSilenceDetect, snapPlacementsToSilence } from "../dist/application/video-editing/voice-placement.js";

// Caso real do PBC-029 (11/12/2026): o fim de palavra do Whisper vinha cedo e o recorte decepava o fim das frases.
test("fim do bloco vai até o silêncio real e a fala fica no mesmo ponto do vídeo", () => {
  const silences = [{ start: 1.25, end: 1.6 }, { start: 2.6, end: 3.0 }];
  const [a, b] = snapPlacementsToSilence([{ from: 0.0, to: 1.0, at: 0.5 }, { from: 1.7, to: 2.3, at: 3.0 }], silences, 3.0);
  assert.equal(a.to, 1.3); // 1.25 + 0.05 (cauda que faltava)
  assert.equal(b.from, 1.57); // recua até o fim do silêncio anterior (ataque)
  assert.equal(b.at, 2.87); // compensa o recuo: a 1ª palavra continua em 3.0 s
  assert.ok(Math.abs((b.at - b.from) - (3.0 - 1.7)) < 1e-9);
  assert.equal(b.to, 2.65);
});

test("bordas já dentro do silêncio ficam como estão", () => {
  const p = [{ from: 0.1, to: 1.3, at: 0 }];
  assert.deepEqual(snapPlacementsToSilence(p, [{ start: 0, end: 0.2 }, { start: 1.25, end: 2 }], 2), [{ from: 0.1, to: 1.3, at: 0 }]);
});

test("a cauda tem teto, não invade o bloco seguinte da fonte nem encosta no próximo bloco do vídeo", () => {
  // sem silêncio nenhum: teto de 0,6 s
  assert.equal(snapPlacementsToSilence([{ from: 0, to: 1, at: 0 }], [], 5)[0].to, 1.6);
  // o próximo bloco começa na fonte em 1.2 → a cauda para lá
  const [x] = snapPlacementsToSilence([{ from: 0, to: 1, at: 0 }, { from: 1.2, to: 2, at: 5 }], [], 5);
  assert.equal(x.to, 1.2);
  // no vídeo o próximo bloco entra em 1.1 → a cauda acaba 20 ms antes (mas nunca menor que o recorte pedido)
  const [y] = snapPlacementsToSilence([{ from: 0, to: 1, at: 0 }, { from: 3, to: 4, at: 1.1 }], [{ start: 1.5, end: 3 }], 5);
  assert.equal(y.to, 1.08);
  const [z] = snapPlacementsToSilence([{ from: 0, to: 1, at: 0 }, { from: 3, to: 4, at: 0.9 }], [{ start: 1.5, end: 3 }], 5);
  assert.equal(z.to, 1);
  // não passa da duração do vídeo
  assert.equal(snapPlacementsToSilence([{ from: 0, to: 1, at: 2 }], [{ start: 1.5, end: 3 }], 3, 3.2)[0].to, 1.2);
  // o início não recua para antes de 0 s no vídeo
  const [w] = snapPlacementsToSilence([{ from: 1, to: 2, at: 0.1 }], [{ start: 0, end: 0.5 }], 3);
  assert.equal(w.at, 0);
  assert.equal(w.from, 0.9);
});

test("lê o silencedetect do ffmpeg (inclusive silêncio aberto no fim)", () => {
  const s = parseSilenceDetect("[silencedetect @ 0x1] silence_start: 1.25\n[silencedetect @ 0x1] silence_end: 1.6 | silence_duration: 0.35\n[silencedetect @ 0x1] silence_start: 2.6\n", 3);
  assert.deepEqual(s, [{ start: 1.25, end: 1.6 }, { start: 2.6, end: 3 }]);
});

const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;
test("respace com áudio real: a frase não é mais decepada", { skip: !hasFfmpeg && "ffmpeg ausente" }, async () => {
  const { respaceVoice } = await import("../dist/interfaces/worker/programmatic-tools.js");
  const dir = await mkdtemp(join(tmpdir(), "vorix-respace-"));
  try {
    // "fala" de 0–1,25 s e 1,6–2,6 s; o Whisper diria que a 1ª frase acaba em 0,95 s (cedo).
    spawnSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "sine=f=220:d=3:sample_rate=48000", "-af", "volume='if(lt(t,1.25)+between(t,1.6,2.6),1,0)':eval=frame", "-ac", "1", join(dir, "v.wav")]);
    const r = await respaceVoice({ voice: "v.wav", placements: [{ from: 0, to: 1.01, at: 0.5 }, { from: 1.56, to: 2.66, at: 3 }], total: 4.5 }, dir, join(dir, "out"));
    assert.equal(r.ok, true);
    assert.ok(r.placements[0].to >= 1.25, `fim do 1º bloco ${r.placements[0].to}`);
    const pcm = spawnSync("ffmpeg", ["-v", "error", "-i", join(dir, "out", "voice.wav"), "-f", "s16le", "-ac", "1", "-ar", "8000", "-"], { maxBuffer: 1 << 24 }).stdout;
    const rms = (a, b) => { let s = 0, n = 0; for (let i = Math.floor(a * 8000); i < Math.floor(b * 8000); i += 1) { const v = pcm.readInt16LE(i * 2) / 32768; s += v * v; n += 1; } return Math.sqrt(s / n); };
    // a cauda real (0,95–1,25 s da fonte = 1,45–1,70 s no vídeo) agora está lá; antes era silêncio
    assert.ok(rms(1.5, 1.7) > 0.03, `cauda presente: ${rms(1.5, 1.7)}`);
    assert.ok(rms(1.85, 2.4) < 0.01, "depois da cauda volta o silêncio");
    assert.ok(JSON.parse(await readFile(join(dir, "out", "respace.json"), "utf8")).placements.length === 2);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
