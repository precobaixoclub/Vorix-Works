// Avaliação objetiva de áudio e inteligência de materiais (01/12/2026): o que é medido vira verificação; o que é
// subjetivo (naturalidade da voz, mixagem profissional) fica SEMPRE com a pessoa.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const A = "../dist/application/video-editing/programmatic/audio-review.js";
const M = "../dist/infrastructure/video-editing/audio-measures.js";
const MA = "../dist/application/video-editing/programmatic/material-assessment.js";
const MF = "../dist/infrastructure/video-editing/material-features.js";
const w = (word, start, end) => ({ word, start, end });

test("pausas: dentro da frase × entre frases, pela pontuação do roteiro", async () => {
  const { pauseReview } = await import(A);
  const script = "Tem ideia guardada. Manda pra gente.";
  const ok = [w("Tem", 0, 0.2), w("ideia", 0.25, 0.6), w("guardada", 0.65, 1.1), w("Manda", 2.2, 2.5), w("pra", 2.55, 2.7), w("gente", 2.75, 3.1)];
  assert.deepEqual(pauseReview(script, ok).excessive, [], "1,1 s entre frases é respiro, não buraco");
  const stuck = [w("Tem", 0, 0.2), w("ideia", 1.2, 1.6), ...ok.slice(2)];
  const r = pauseReview(script, stuck);
  assert.equal(r.excessive.length, 1); assert.equal(r.excessive[0].kind, "frase"); assert.equal(r.excessive[0].seconds, 1);
  const hole = [...ok.slice(0, 3), w("Manda", 3.0, 3.3), w("pra", 3.35, 3.5), w("gente", 3.55, 3.9)];
  assert.equal(pauseReview(script, hole).excessive[0].kind, "entre-frases");
});

test("sincronia, ordem e checagens: medido vira pass/fail; naturalidade e mixagem são SEMPRE manuais", async () => {
  const { syncReview, orderFidelity, audioChecks } = await import(A);
  const words = [w("Tem", 0.1, 0.3), w("ideia", 0.35, 0.7), w("Manda", 4.2, 4.5), w("sua", 4.55, 4.7), w("arte", 4.75, 5)];
  const scenes = [{ start: 0, end: 4, voice: "Tem ideia" }, { start: 4, end: 6, voice: "Manda sua arte" }, { start: 6, end: 8, voice: "" }];
  assert.deepEqual(syncReview(scenes, words).map((x) => x.ok), [true, true]);
  assert.equal(syncReview([{ start: 0, end: 2, voice: "Tem ideia" }, { start: 2, end: 6, voice: "Manda sua arte" }], words)[1].ok, false, "fala 2,2 s depois do corte");
  assert.equal(orderFidelity("Tem ideia manda sua arte", words), 1);
  assert.ok(orderFidelity("Tem ideia manda sua arte", [words[2], words[3], words[4], words[0], words[1]]) < 0.7, "fala trocada de ordem");
  const checks = audioChecks({ script: "Tem ideia. Manda sua arte.", words, heard: words, scenes, seconds: 8, music: true, narration: true,
    m: { clipped: { voice: 0, final: 3 }, silences: [{ start: 0, end: 0.2 }, { start: 5.5, end: 6.6 }], speechLoudness: { voice: -18, music: -24 } } });
  const by = Object.fromEntries(checks.map((c) => [c.id, c.status]));
  assert.equal(by["audio-clipping"], "fail"); assert.equal(by["audio-silence"], "fail"); assert.equal(by["voice-music"], "warn");
  assert.equal(by["speech-sync"], "pass"); assert.equal(by["speech-order"], "pass"); assert.equal(by["speech-pauses"], "fail", "Tem→Manda 3,5 s");
  assert.equal(by["voice-naturalness"], "manual"); assert.equal(by["mix-quality"], "manual");
  assert.match(checks.find((c) => c.id === "voice-naturalness").detail, /exige escuta humana/);
  const none = Object.fromEntries(audioChecks({ seconds: 8, music: true, narration: true }).map((c) => [c.id, c.status]));
  assert.equal(none["audio-clipping"], "manual", "sem medida = manual, nunca pass");
});

const ffmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;
test("medições reais com ffmpeg: clipagem, silêncio e voz × trilha nos trechos de fala", { skip: !ffmpeg && "ffmpeg ausente" }, async () => {
  const { clippedSamples, silences, loudnessIn, parseSilences } = await import(M);
  const dir = await mkdtemp(join(tmpdir(), "audio-"));
  const run = (...a) => assert.equal(spawnSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", ...a]).status, 0);
  try {
    run("-f", "lavfi", "-i", "sine=f=440:d=1", "-af", "volume=0.5", join(dir, "limpo.wav"));
    run("-f", "lavfi", "-i", "sine=f=440:d=1", "-af", "volume=12", join(dir, "clip.wav"));
    assert.equal(await clippedSamples(join(dir, "limpo.wav")), 0);
    assert.ok(await clippedSamples(join(dir, "clip.wav")) > 1000);
    run("-f", "lavfi", "-i", "sine=f=440:d=1", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono:d=1.2", "-f", "lavfi", "-i", "sine=f=440:d=1", "-filter_complex", "[0][1][2]concat=n=3:v=0:a=1", join(dir, "buraco.wav"));
    const s = await silences(join(dir, "buraco.wav"), 3.2);
    assert.equal(s.length, 1); assert.ok(Math.abs(s[0].start - 1) < 0.1 && Math.abs(s[0].end - 2.2) < 0.1);
    assert.deepEqual(parseSilences("silence_start: 1.5\nsilence_end: 2.5 | silence_duration: 1"), [{ start: 1.5, end: 2.5 }]);
    run("-f", "lavfi", "-i", "sine=f=300:d=3", "-af", "volume=0.3", join(dir, "voz.wav"));
    run("-f", "lavfi", "-i", "sine=f=90:d=3", "-af", "volume=0.03", join(dir, "trilha.wav"));
    const speech = [{ from: 0.5, to: 2.5 }];
    const d = (await loudnessIn(join(dir, "voz.wav"), speech)) - (await loudnessIn(join(dir, "trilha.wav"), speech));
    assert.ok(d > 15, `voz bem acima da trilha (${d.toFixed(1)} dB)`);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("materiais: mesma base vira camada 2D (nunca parallax), duplicata é duplicata, linguagem segue o material", async () => {
  const { assessMaterials } = await import(MA);
  const img = (id, o = {}) => ({ id, width: 1440, height: 1920, sharpness: 800, borderStd: 80, dhash: "0f0f0f0f0f0f0f0f", subjectFill: 0.86, ...o });
  const images = [img("a"), img("b"), img("c"), img("d", { dhash: "ffff0000ffff0000" }), img("logo", { width: 1254, height: 1254, borderStd: 0, subjectFill: 0, dhash: "0000000000000000" })];
  const chest = { x: 0.33, y: 0.21, w: 0.37, h: 0.22 };
  const pairs = [{ a: "a", b: "b", region: chest, outsideDiff: 0.001 }, { a: "a", b: "c", region: { x: 0.4, y: 0.4, w: 0.05, h: 0.05 }, outsideDiff: 0 }, { a: "b", b: "c", region: chest, outsideDiff: 0.001 }, { a: "a", b: "d", region: { x: 0, y: 0, w: 1, h: 1 }, outsideDiff: 0.7 }];
  const r = assessMaterials(images, pairs);
  assert.deepEqual(r.duplicates, [["a", "c"]], "diferença minúscula = a mesma foto");
  assert.deepEqual(r.sharedBase[0].ids.sort(), ["a", "b", "c"]);
  assert.equal(r.distinctScenes, 3, "a+b+c (mesma base), d, logo");
  assert.match(r.capabilities.layers, /2D/); assert.match(r.capabilities.parallax, /NÃO é parallax/);
  assert.ok(r.language.avoid.some((x) => /cinematográfica/.test(x)), "sem filmagem, nada de linguagem cinematográfica");
  assert.ok(r.shoots.some((x) => /tomadas verticais/.test(x)));
  assert.equal(r.motionHeadroom.ok.length, 0, "1440×1920 num quadro vertical não aguenta zoom sem ampliar");
  const withVideo = assessMaterials(images, pairs, [{ id: "v", width: 1080, height: 1920, seconds: 8 }]);
  assert.ok(!withVideo.language.avoid.some((x) => /pessoas, uso ou bastidor/.test(x)));
});

test("materiais: medidas de pixel reais detectam a mesma base e a região que muda", async () => {
  const sharp = (await import("sharp")).default;
  const { measureMaterials } = await import(MF);
  const { assessMaterials } = await import(MA);
  const base = () => sharp({ create: { width: 720, height: 960, channels: 3, background: "#202020" } });
  const withPrint = async (color) => base().composite([{ input: await sharp({ create: { width: 200, height: 160, channels: 3, background: color } }).png().toBuffer(), left: 260, top: 240 }]).png().toBuffer();
  const other = await sharp({ create: { width: 720, height: 960, channels: 3, background: "#d0c0a0" } }).png().toBuffer();
  const files = [{ id: "p1", file: await withPrint("#ff0000") }, { id: "p2", file: await withPrint("#00ff00") }, { id: "p3", file: await withPrint("#ffffff") }, { id: "x", file: other }];
  const { images, pairs } = await measureMaterials(files);
  const r = assessMaterials(images, pairs);
  assert.deepEqual(r.sharedBase.map((g) => g.ids.sort()), [["p1", "p2", "p3"]]);
  const g = r.sharedBase[0].region;
  assert.ok(Math.abs(g.x - 260 / 720) < 0.03 && Math.abs(g.y - 240 / 960) < 0.03, JSON.stringify(g));
  assert.ok(r.cutout.includes("x"), "fundo liso medido = recortável");
});

test("voz independente do motor: só o que o motor obedece é enviado; o resto fica registrado como NÃO aplicado", async () => {
  const { planSynthesis, chooseEngine, applyPronunciations, durationPolicy, VOICE_ENGINES } = await import("../dist/application/video-editing/voice-engine.js");
  // Kokoro pedido EXPLICITAMENTE com emoção/instrução: não há motor instalado que obedeça → só com allowDegrade.
  assert.throws(() => planSynthesis([{ text: "x", emotion: "orgulho" }], { engine: "kokoro", voice: "pf_dora" }), /VOZ_DEGRADADA/);
  const plan = planSynthesis([
    { text: "A CMKV faz a sua.", speed: 1.3, pauseAfter: 1.5, emotion: "orgulho", instruction: "fale sorrindo" },
    { text: "Link na bio.", speed: 0.95, pauseAfter: 0.2 },
  ], { engine: "kokoro", voice: "pf_dora", pronunciations: [{ term: "CMKV", say: "cê eme cá vê" }], continuous: true, allowDegrade: true });
  assert.deepEqual(plan.fallback.lost.sort(), ["emotion", "style_instruction"], "o que foi perdido fica registrado");
  assert.equal(plan.model, "kokoro-v1.0.onnx+voices-v1.0/kokoro-onnx-0.6.1");
  assert.equal(plan.engine, "kokoro"); assert.equal(plan.mode, "blocks");
  assert.equal(plan.requests[0].text, "A cê eme cá vê faz a sua.");
  assert.equal(plan.requests[0].speed, 1.1); assert.equal(plan.requests[0].pauseAfter, 0.8);
  assert.equal(plan.requests[0].instruction, undefined, "instrução não enviada a quem não obedece");
  const na = plan.notApplied.map((x) => x.control).sort();
  assert.deepEqual(na, ["continuous", "emotion", "pause", "speed", "style_instruction"]);
  assert.equal(plan.requests[1].speed, 0.95); assert.notEqual(plan.requests[0].cacheKey, plan.requests[1].cacheKey);
  // Motor expressivo NÃO instalado: nunca troca em silêncio por um que perde a interpretação pedida.
  assert.throws(() => planSynthesis([{ text: "oi", instruction: "animada" }], { engine: "qwen3-tts-1.7b-voicedesign", voice: "x" }), /VOZ_DEGRADADA.*perderia style_instruction/);
  const fb = planSynthesis([{ text: "oi" }], { engine: "qwen3-tts-1.7b-voicedesign", voice: "x" });
  assert.equal(fb.engine, "kokoro"); assert.deepEqual(fb.fallback.lost, []); assert.match(fb.fallback.why, /não instalado/);
  assert.ok(VOICE_ENGINES.filter((e) => !e.installed).every((e) => /^(qwen3-tts-|voxcpm2)/.test(e.id)), "nada novo ativado");
  assert.ok(VOICE_ENGINES.find((e) => e.id === "qwen3-tts-0.6b-customvoice").controls.every((c) => c !== "style_instruction"), "0.6B: instrução não declarada até a escuta provar");
  // Cache: outra versão de modelo, outra semente ou outra pausa = outro áudio.
  const { speechCacheKey } = await import("../dist/application/video-editing/voice-engine.js");
  const k = speechCacheKey("kokoro", "pf_dora", { text: "a" });
  assert.notEqual(k, speechCacheKey("kokoro", "pf_dora", { text: "a" }, "kokoro-v1.1"));
  assert.notEqual(k, speechCacheKey("kokoro", "pf_dora", { text: "a", seed: 1 }));
  assert.notEqual(k, speechCacheKey("kokoro", "pf_dora", { text: "a", pauseAfter: 0.3 }));
  assert.throws(() => chooseEngine("kokoro", { lang: "pt-BR" }, []), /nenhum motor/);
  assert.equal(applyPronunciations("CMKV, CMKVX e cmkv", [{ term: "CMKV", say: "cê eme cá vê" }]), "cê eme cá vê, CMKVX e cmkv", "só a palavra inteira");
  assert.equal(durationPolicy(16, 18).action, "reescrever_mais_curto", "nunca esticar o vídeo para caber a fala");
  assert.equal(durationPolicy(9, 18).action, "manter");
  const { studioPrompt, checkStudio } = await import("../dist/application/video-editing/programmatic/campaign-studio.js");
  const brief = { brand: { name: "X" }, idea: { title: "t", message: "m" }, facts: [], materials: [{ id: "M1", what: "foto" }], seconds: { min: 15, max: 20 }, narration: true };
  assert.match(studioPrompt(brief), /Kokoro 82M.*velocidade por bloco \(0,85–1,1\)/);
  assert.match(studioPrompt({ ...brief, voiceEngine: "piper" }), /Piper.*\(0,7–1,4\)/);
});

test("guia de linguagem dos materiais entra no diretor e no plano de cenas (homologação)", async () => {
  const { assessMaterials, languageGuide } = await import(MA);
  const img = (id, o = {}) => ({ id, width: 1440, height: 1920, sharpness: 800, borderStd: 80, dhash: "0f0f0f0f0f0f0f0f", subjectFill: 0.86, ...o });
  const chest = { x: 0.33, y: 0.21, w: 0.37, h: 0.22 };
  const a = assessMaterials([img("a"), img("b"), img("c")], [{ a: "a", b: "b", region: chest, outsideDiff: 0.001 }, { a: "b", b: "c", region: chest, outsideDiff: 0.001 }]);
  const g = languageGuide(a);
  assert.match(g, /FILMAGEM: nenhuma — não simule/); assert.match(g, /troca 2D: não chame de parallax/); assert.match(g, /NÃO compense com dezenas de efeitos genéricos/);
  const sw = languageGuide(assessMaterials([img("x", { dhash: "ff00ff00ff00ff00" })], []), { screenRecordings: 2 });
  assert.match(sw, /DEMONSTRAÇÃO DE SOFTWARE: 2 gravação/);
  const withVideo = languageGuide(assessMaterials([img("x")], [], [{ id: "v", width: 1080, height: 1920, seconds: 8 }]));
  assert.match(withVideo, /use-os como protagonistas/);
  const { directionPrompt } = await import("../dist/application/video-editing/programmatic/programmatic-brief.js");
  const { familyPlanPrompt } = await import("../dist/application/video-editing/programmatic/family-plan.js");
  const brief = { brand: { name: "X", tone: "", palette: {} }, idea: { title: "t", message: "m", cta: "c" }, facts: [], materials: [], seconds: 15, narration: false, materialGuide: g };
  assert.match(directionPrompt(brief), /LINGUAGEM COMPATÍVEL COM OS MATERIAIS \(medida nos pixels/);
  assert.match(familyPlanPrompt(brief, { family: "moda" }, { kind: "direcao" }), /LINGUAGEM COMPATÍVEL COM OS MATERIAIS \(medida\)/);
});
