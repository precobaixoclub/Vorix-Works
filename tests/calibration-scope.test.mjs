import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { loadCalibration, pickCalibrationAnchors } from "../scripts/editorial/brand-memory-files.mjs";
import { sceneReviewPrompt } from "../scripts/editorial/scene-review-prompt.mjs";

// ESCOPO DA RÉGUA (10/12/2026): o carregador recebia "marca"/"geral" e não gravava — a peça de OUTRA marca (avaliação
// geral) saía na revisão como "(esta marca)" e a prioridade da própria marca não funcionava (a nota mais alta de qualquer
// marca entrava como "nível que o cliente aprova" desta).

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "cal-scope-")), job = await mkdtemp(join(tmpdir(), "cal-job-"));
  const jpg = async (color) => sharp({ create: { width: 8, height: 8, channels: 3, background: color } }).jpeg().toBuffer();
  await mkdir(join(root, "workspace-marca-a")); await mkdir(join(root, "_geral"));
  await writeFile(join(root, "workspace-marca-a", "alta.jpg"), await jpg("#111"));
  await writeFile(join(root, "workspace-marca-a", "baixa.jpg"), await jpg("#222"));
  await writeFile(join(root, "workspace-marca-a", "index.json"), JSON.stringify([{ file: "alta.jpg", grade: 8, note: "da marca", reasons: ["x"] }, { file: "baixa.jpg", grade: 5, note: "da marca, baixa" }]));
  await writeFile(join(root, "_geral", "outra.png"), await jpg("#333"));
  await writeFile(join(root, "_geral", "propria.png"), await jpg("#444"));
  await writeFile(join(root, "_geral", "index.json"), JSON.stringify([{ file: "outra.png", grade: 8.5, note: "outra marca", brand: "Outra", workspaceId: "workspace-outra" },
    { file: "propria.png", grade: 6, note: "geral sobre esta marca", workspaceId: "workspace-marca-a", reasons: ["y"] }]));
  return { root, job, done: () => Promise.all([rm(root, { recursive: true, force: true }), rm(job, { recursive: true, force: true })]) };
}

test("escopo gravado: pasta da marca = marca; geral de outra marca = geral; geral sobre esta marca = marca (origem geral)", async () => {
  const { root, job, done } = await fixture();
  try {
    const items = await loadCalibration("workspace-marca-a", job, root);
    const by = Object.fromEntries(items.map((item) => [item.note, item]));
    assert.equal(by["da marca"].scope, "marca"); assert.equal(by["da marca"].source, "marca");
    assert.equal(by["outra marca"].scope, "geral"); assert.equal(by["outra marca"].source, "geral");
    assert.equal(by["geral sobre esta marca"].scope, "marca"); assert.equal(by["geral sobre esta marca"].source, "geral");
  } finally { await done(); }
});

test("régua da revisão: a própria marca primeiro e a peça de outra marca rotulada como outra marca", async () => {
  const { root, job, done } = await fixture();
  try {
    const anchors = pickCalibrationAnchors(await loadCalibration("workspace-marca-a", job, root), 3);
    assert.deepEqual(anchors.map((item) => item.grade), [8, 5, 6], "mais alta e mais baixa DA MARCA antes da geral de outra marca (8,5)");
    const all = pickCalibrationAnchors(await loadCalibration("workspace-marca-a", job, root), 4);
    const line = sceneReviewPrompt({ contract: { screens: [] }, anchors: all, anchorStart: 2 }).split("\n").find((text) => text.startsWith("RÉGUA DO CLIENTE"));
    assert.match(line, /imagem 5 = nota 8\.5 do cliente \(outra marca: Outra — vale só a régua, não o estilo\)/);
    assert.match(line, /imagem 2 = nota 8 do cliente \(esta marca\)/);
  } finally { await done(); }
});

test("Diretor inalterado: continua recebendo só a avaliação geral feita sobre peça desta marca (como antes da correção)", async () => {
  const src = await readFile(new URL("../scripts/editorial/codex-social-schedule.mjs", import.meta.url), "utf8");
  assert.match(src, /\.filter\(\(item\) => item\.source === "geral" && item\.scope === "marca" && \(item\.reasons\?\.length \|\| item\.strengths\?\.length\)\)/);
  const { root, job, done } = await fixture();
  try {
    const items = await loadCalibration("workspace-marca-a", job, root);
    const director = items.filter((item) => item.source === "geral" && item.scope === "marca" && (item.reasons?.length || item.strengths?.length));
    assert.deepEqual(director.map((item) => item.note), ["geral sobre esta marca"]);
  } finally { await done(); }
});
