import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// 11/12/2026 (PBC-029): tomada VoxCPM2 escolhida por medição entra pelo MESMO alinhamento e pela MESMA régua de cobertura.
const host = readFileSync(new URL("../scripts/editorial/programmatic-video-host.mjs", import.meta.url), "utf8");
test("tomada escolhida só com a variável ligada, alinhada e aprovada na cobertura, sem troca silenciosa", () => {
  const i = host.indexOf("VORIX_VOICE_TAKE_FILE"), j = host.indexOf("const measured = [];");
  assert.ok(i > 0 && i < j, "a tomada escolhida é verificada antes de gravar tomadas novas");
  const block = host.slice(i, j);
  assert.match(block, /if \(provided\)/);
  assert.match(block, /await align\("tomada-escolhida", provided\)/);
  assert.match(block, /if \(!goodTake\(m\)\) throw/);
  assert.match(block, /ops\.push\(\{ step: "tomada escolhida"/);
  assert.match(block, /engine: "voxcpm2"/);
});
