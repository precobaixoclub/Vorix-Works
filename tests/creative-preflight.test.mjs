import test from "node:test";
import assert from "node:assert/strict";
import { produceScreen, preflightProbe, PREFLIGHT_SCENE } from "../scripts/editorial/creative-pipeline.mjs";

// Preflight (05/12/2026): no Rumo ao Altar CG6B o GPT gerou 7 cenas e o Quality Gate descartou 6 por REPETIÇÃO —
// previsível, porque a arte de software é decidida pela estrutura (janela + captura + texto). Agora a estrutura é
// conferida ANTES de gerar, com uma cena neutra e o mesmo Quality Gate.

const archetypes = {
  software_scene: { mode: "software", operation: "ai_scene_with_composite" },
  device_laptop: { mode: "software", operation: "deterministic_composite" },
  browser_window: { mode: "software", operation: "deterministic_composite" },
};
const planned = {
  screen: { headline: "Compare os planos", body: "" },
  instruction: "cena",
  transmitted: [{ id: "cap-planos", role: "software_capture" }],
  spec: { mode: "software", subject: {}, requiredReferences: [], blockers: [], composition: { archetype: "software_scene", fallback: "device_laptop", alternatives: ["device_laptop", "browser_window"] } },
};
const assets = { "cap-planos": { data: "AAAA" } };
const approved = { image: "IMG", gate: { approved: true, failures: [], imageSha256: "x" }, quality: {}, fingerprint: { dHash: "0" } };
const repetition = { gate: { approved: false, failures: [{ code: "REPETITION", message: "Quase idêntica a uma peça recente (distância 9/64)." }] }, evidence: { variety: { nearestDistance: 9 } } };

test("preflight: repetição prevista com cena neutra → não chama o GPT e vai direto para a alternativa", async () => {
  let generations = 0;
  const renders = [];
  const result = await produceScreen({
    planned, brand: {}, assets, history: [], archetypes, preflight: true,
    generateAi: async () => { generations += 1; return { base: "B" }; },
    render: async (request) => { renders.push(request); return request.composition?.scene === PREFLIGHT_SCENE ? repetition : approved; },
  });
  assert.equal(generations, 0, "nenhuma geração gasta numa cena condenada");
  assert.equal(result.ok, true);
  assert.equal(result.archetype, "device_laptop");
  assert.equal(renders[0].composition.scene, PREFLIGHT_SCENE, "a prova usa a cena neutra");
  assert.equal(renders[0].composition.capture.id, "cap-planos", "com a MESMA captura real da tela");
  const pre = result.attempts.find((attempt) => attempt.outcome === "preflight");
  assert.deepEqual(pre.codes, ["REPETITION"]);
});

test("preflight: estrutura ok → gera normalmente (uma prova, uma geração)", async () => {
  let generations = 0;
  let probes = 0;
  const result = await produceScreen({
    planned, brand: {}, assets, history: [], archetypes, preflight: true,
    generateAi: async () => { generations += 1; return { base: "B", layout: "top" }; },
    render: async (request) => { if (request.composition?.scene === PREFLIGHT_SCENE) { probes += 1; return approved; } return approved; },
  });
  assert.equal(probes, 1);
  assert.equal(generations, 1);
  assert.equal(result.ok, true);
});

test("preflight: falha que depende da cena (contraste) não bloqueia; render que quebra é inconclusivo; desligado = fluxo antigo", async () => {
  const contrast = { gate: { approved: false, failures: [{ code: "TEXT_ILLEGIBLE", message: "contraste" }] } };
  const probe = await preflightProbe({ request: {}, spec: planned.spec, transmitted: planned.transmitted, assets, render: async () => contrast });
  assert.equal(probe.blocked, false);
  const broken = await preflightProbe({ request: {}, spec: planned.spec, transmitted: planned.transmitted, assets, render: async () => { throw new Error("QUALITY_CONTRAST"); } });
  assert.equal(broken.blocked, false);
  assert.equal(broken.inconclusive, true);
  let generations = 0;
  await produceScreen({ planned, brand: {}, assets, history: [], archetypes, generateAi: async () => { generations += 1; return { base: "B" }; }, render: async () => approved });
  assert.equal(generations, 1, "sem preflight, gera como antes");
});

test("preflight: sem alternativa, gera mesmo assim (nunca derruba a tela sozinho)", async () => {
  let generations = 0;
  const lonely = { ...planned, spec: { ...planned.spec, composition: { ...planned.spec.composition, alternatives: [] } } };
  const result = await produceScreen({
    planned: lonely, brand: {}, assets, history: [], archetypes, preflight: true,
    generateAi: async () => { generations += 1; return { base: "B" }; },
    render: async (request) => (request.composition?.scene === PREFLIGHT_SCENE ? repetition : approved),
  });
  assert.equal(generations, 1);
  assert.equal(result.ok, true);
});
