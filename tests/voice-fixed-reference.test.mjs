import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// 11/12/2026: voz POR EMPRESA (registro brand-voices) — referência de timbre autorizada, estilo, ritmo e expressividade.
// Não existe voz global (VORIX_VOICE_REFERENCE saiu) nem tomada injetada à mão (VORIX_VOICE_TAKE_FILE saiu).
const hostSrc = readFileSync(new URL("../scripts/editorial/programmatic-video-host.mjs", import.meta.url), "utf8");
const speak = readFileSync(new URL("../scripts/voice/voxcpm/speak.py", import.meta.url), "utf8");
const sha = (b) => createHash("sha256").update(b).digest("hex");

test("sem voz global nem tomada injetada", () => {
  assert.doesNotMatch(hostSrc, /VORIX_VOICE_REFERENCE|VORIX_VOICE_TAKE_FILE/);
});

test("referência: hash na identidade do modelo; ausente ou alterada = erro", async () => {
  const host = await import("../scripts/editorial/programmatic-video-host.mjs");
  assert.equal(await host.voxcpmReference(""), undefined);
  assert.deepEqual(host.voxcpmEngine(undefined), host.VOXCPM_ENGINE);
  const dir = mkdtempSync(join(tmpdir(), "voz-fixa-"));
  const wav = join(dir, "ref.wav"); writeFileSync(wav, "RIFF-teste");
  const ref = await host.voxcpmReference(wav, sha("RIFF-teste"));
  assert.equal(ref.sha, sha("RIFF-teste"));
  assert.ok(host.voxcpmEngine(ref).model.includes(`voz fixa ${ref.sha.slice(0, 12)}`));
  assert.notEqual(host.voxcpmEngine(ref, "estilo A").model, host.voxcpmEngine(ref, "estilo B").model, "estilo entra na identidade do áudio");
  await assert.rejects(host.voxcpmReference("/nao/existe/ref.wav"), /voz fixa da empresa não encontrada/);
  await assert.rejects(host.voxcpmReference(wav, "0".repeat(64)), /sha256 não confere/);
});

test("pedido ao VoxCPM2 leva referência, estilo e expressividade da empresa", async () => {
  const host = await import("../scripts/editorial/programmatic-video-host.mjs");
  assert.deepEqual(host.voxcpmJob("oi", "pm_alex", [51], undefined), { text: "oi", voice: "pm_alex", seeds: [51], steps: 12, dtype: "float32" });
  const job = host.voxcpmJob("oi", "pm_alex", [51], { ref: { path: "/x.wav", sha: "a" }, style: "(locutor)", cfg: 2.2 });
  assert.equal(job.reference, "/job/ref.wav"); assert.equal(job.style, "(locutor)"); assert.equal(job.cfg, 2.2);
  assert.match(hostSrc, /\$\{ref\.path\}:\/job\/ref\.wav:ro/);
  assert.match(speak, /reference_wav_path/);
  assert.match(speak, /job\.get\("style"\)/);
  assert.match(speak, /cfg_value=cfg/);
});

test("voz da empresa: falha nunca cai em outra voz", () => {
  const i = hostSrc.indexOf("const measured = [];"), j = hostSrc.indexOf('const k = await align("kokoro")');
  const block = hostSrc.slice(i, j);
  assert.match(block, /voxcpmProfile\(voiceProfile\)/);
  assert.match(block, /if \(profile\) throw/);
  assert.match(block, /voxcpmEngine\(profile\?\.ref, profile\?\.style\)/);
});

test("registro por empresa: validação, outra empresa recusada, sha conferido", async () => {
  const bv = await import("../scripts/editorial/brand-voice.mjs");
  const dir = mkdtempSync(join(tmpdir(), "brand-voices-"));
  const wav = join(dir, "pbc.wav"); writeFileSync(wav, "RIFF-pbc");
  const raw = { workspaceId: "ws-a", brand: "PBC", engine: "voxcpm2", gender: "m", style: "(locutor)", reference: { file: wav.replace(/\\/g, "/").replace(/^([A-Za-z]):/, "/$1"), sha256: sha("RIFF-pbc"), authorization: "aprovada pela empresa" }, expressiveness: { cfg: 9 }, pace: { syllablesPerSecond: 6.4, pauseShare: 0.14 }, maxTakes: 3 };
  const ok = bv.parseBrandVoice(raw, "ws-a");
  assert.equal(ok.ok, true);
  assert.equal(ok.profile.cfg, 3, "expressividade limitada à faixa segura");
  assert.equal(ok.profile.pace.syllablesPerSecond, 6.4);
  assert.equal(ok.profile.maxTakes, 3);
  assert.equal(bv.parseBrandVoice(raw, "ws-b").ok, false, "registro de outra empresa");
  assert.equal(bv.parseBrandVoice({ ...raw, reference: { ...raw.reference, authorization: "" } }, "ws-a").ok, false, "sem autorização");
  assert.equal(bv.parseBrandVoice({ ...raw, reference: { ...raw.reference, file: "../x.wav" } }, "ws-a").ok, false);
  assert.equal(await bv.loadBrandVoice("ws-sem-registro", { root: dir }), undefined, "sem registro = padrão do motor");
  writeFileSync(join(dir, "ws-a.json"), JSON.stringify(raw));
  assert.equal((await bv.loadBrandVoice("ws-a", { root: dir, verifyFile: false })).workspaceId, "ws-a");
  await assert.rejects(bv.loadBrandVoice("../ws-a", { root: dir }), /empresa inválida/);
});

test("naturalidade: medidas, penalidade e escolha da tomada (cobertura manda; depois ritmo/pausas)", async () => {
  const bv = await import("../scripts/editorial/brand-voice.mjs");
  const script = "Quanto custa? Nove e noventa e nove!";
  // 13 sílabas; fala contínua de 1,6 s (8,1 síl/s) sem pausas × 2,0 s de fala com pausa de 0,5 s (6,5 síl/s).
  const fast = [{ start: 0, end: 0.4 }, { start: 0.4, end: 0.8 }, { start: 0.8, end: 1.2 }, { start: 1.2, end: 1.6 }];
  const calm = [{ start: 0, end: 0.5 }, { start: 0.5, end: 1.0 }, { start: 1.5, end: 2.0 }, { start: 2.0, end: 2.5 }];
  const mf = bv.speechMeasures(fast, "Quanto custa. Nove e noventa e nove!", script);
  const mc = bv.speechMeasures(calm, "Quanto custa? Nove e noventa e nove!", script);
  assert.equal(bv.syllables(script), 13);
  assert.equal(mf.syllablesPerSecond, 8.13); assert.equal(mf.pauseShare, 0);
  assert.equal(mc.syllablesPerSecond, 6.5); assert.ok(mc.pauseShare > 0.15);
  assert.equal(mc.questionsHeard, 1); assert.equal(mf.questionsHeard, 0);
  const pace = { syllablesPerSecond: 6.4, pauseShare: 0.14, tolerance: 0.12 };
  assert.ok(bv.naturalPenalty(mf, pace) > bv.naturalPenalty(mc, pace));
  assert.equal(bv.naturalOk(mc, pace), true); assert.equal(bv.naturalOk(mf, pace), false);
  const takes = [{ seed: 51, coverage: 1, extra: 0, seconds: 14, natural: mf }, { seed: 13, coverage: 1, extra: 0, seconds: 15, natural: mc }];
  assert.equal(bv.bestNaturalTake(takes, pace).seed, 13, "mais natural vence a mais curta");
  assert.equal(bv.bestNaturalTake([{ ...takes[0], coverage: 1 }, { ...takes[1], coverage: 0.9 }], pace).seed, 51, "palavra perdida pesa mais que ritmo");
  assert.equal(bv.speechMeasures([], "", script), null);
});
