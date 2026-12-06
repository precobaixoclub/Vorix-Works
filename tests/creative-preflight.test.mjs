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

test("preflight sem alternativa: alerta de variedade (só REPETITION) gera e registra o alerta", async () => {
  let generations = 0;
  const lonely = { ...planned, spec: { ...planned.spec, composition: { ...planned.spec.composition, alternatives: [] } } };
  const result = await produceScreen({
    planned: lonely, brand: {}, assets, history: [], archetypes, preflight: true,
    generateAi: async () => { generations += 1; return { base: "B" }; },
    render: async (request) => (request.composition?.scene === PREFLIGHT_SCENE ? repetition : approved),
  });
  assert.equal(generations, 1);
  assert.equal(result.ok, true);
  assert.ok(result.attempts.some((attempt) => attempt.outcome === "preflight_warning"));
});

test("preflight sem alternativa: bloqueio objetivo (tela ilegível, tela errada) NÃO gera — devolve para replanejar", async () => {
  let generations = 0;
  const lonely = { ...planned, spec: { ...planned.spec, composition: { ...planned.spec.composition, alternatives: [] } } };
  const illegible = { gate: { approved: false, failures: [{ code: "UI_ILLEGIBLE", message: "Interface ilegível no tamanho do feed." }, { code: "REPETITION", message: "repetida" }] } };
  const result = await produceScreen({
    planned: lonely, brand: {}, assets, history: [], archetypes, preflight: true,
    generateAi: async () => { generations += 1; return { base: "B" }; },
    render: async (request) => (request.composition?.scene === PREFLIGHT_SCENE ? illegible : approved),
  });
  assert.equal(generations, 0, "nenhuma geração gasta numa tela com bloqueio objetivo");
  assert.equal(result.ok, false);
  assert.equal(result.preflightBlocked, true);
  assert.deepEqual(result.codes, ["UI_ILLEGIBLE"]);
  assert.ok(result.attempts.some((attempt) => attempt.outcome === "preflight_blocked"));
});

test("piloto: bloqueio objetivo do preflight volta UMA vez ao Diretor (mesmo conceito e fonte); sem nova direção, nada de resgate silencioso", async () => {
  const fs = await import("node:fs");
  const schedule = fs.readFileSync("scripts/editorial/codex-social-schedule.mjs", "utf8");
  // Composição livre tem as próprias revisões de composição (produceFree); o replanejamento vale para o caminho dos arquétipos.
  assert.match(schedule, /result\.preflightBlocked && !freeChoice\.use && direction && !redo && !replanned/);
  assert.match(schedule, /const consultDirector = async \(note, step = note \? "diretor-replanejamento" : "diretor", extraImages = \[\]\)/);
  assert.match(schedule, /plan\.screens\[i\] = pristine;\s*i -= 1;/);
});
