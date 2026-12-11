import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// 11/12/2026 (PBC-029): voz fixa da empresa = locução sintética aprovada como referência de timbre do VoxCPM2.
const hostSrc = readFileSync(new URL("../scripts/editorial/programmatic-video-host.mjs", import.meta.url), "utf8");
const speak = readFileSync(new URL("../scripts/voice/voxcpm/speak.py", import.meta.url), "utf8");

test("sem VORIX_VOICE_REFERENCE nada muda; com ela, hash entra na identidade do modelo", async () => {
  const host = await import("../scripts/editorial/programmatic-video-host.mjs");
  assert.equal(await host.voxcpmReference(""), undefined);
  assert.deepEqual(host.voxcpmEngine(undefined), host.VOXCPM_ENGINE);
  const dir = mkdtempSync(join(tmpdir(), "voz-fixa-"));
  const wav = join(dir, "ref.wav"); writeFileSync(wav, "RIFF-teste");
  const ref = await host.voxcpmReference(wav);
  assert.equal(ref.path, wav);
  assert.match(ref.sha, /^[0-9a-f]{64}$/);
  const engine = host.voxcpmEngine(ref);
  assert.equal(engine.engine, "voxcpm2");
  assert.ok(engine.model.includes(`voz fixa ${ref.sha.slice(0, 12)}`));
});

test("voz fixa configurada e ausente = erro, nunca outra voz", async () => {
  const host = await import("../scripts/editorial/programmatic-video-host.mjs");
  await assert.rejects(host.voxcpmReference("/nao/existe/ref.wav"), /voz fixa da empresa não encontrada/);
  const i = hostSrc.indexOf("const measured = [];"), j = hostSrc.indexOf('const k = await align("kokoro")');
  const block = hostSrc.slice(i, j);
  assert.match(block, /const fixed = .*await voxcpmReference\(\)/);
  assert.match(block, /if \(fixed\) throw/);
  assert.match(block, /voxcpmEngine\(fixed\)/);
});

test("contêiner recebe a referência só-leitura e o speak.py a usa como reference_wav_path", () => {
  assert.match(hostSrc, /\$\{ref\.path\}:\/job\/ref\.wav:ro/);
  assert.match(hostSrc, /reference: "\/job\/ref\.wav"/);
  assert.match(speak, /reference_wav_path/);
  assert.match(speak, /voz de referência não encontrada/);
});
