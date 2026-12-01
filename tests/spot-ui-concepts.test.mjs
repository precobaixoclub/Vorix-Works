// Diretor Criativo de demonstração de interface: 3 conceitos, escolha autônoma do Codex conferida por regras.
import test from "node:test";
import assert from "node:assert/strict";
import { selectSpotUiConcept, spotUiConceptIssues, spotUiDirectionSchema, CAPTURE_MAX_AGE_HOURS } from "../dist/application/creative-engine/spot-ui-concepts.js";

const now = new Date("2026-11-29T18:00:00Z");
const captures = [
  { id: "R1", label: "micro-ondas (Pode esperar)", capturedAt: "2026-11-29T15:00:00Z", stops: [{ at: 0.3, elements: ["titulo"] }, { at: 5.3, elements: ["veredito", "nota", "grafico"] }, { at: 9.4, elements: ["grafico"] }] },
  { id: "R2", label: "microfone (Bom momento)", capturedAt: "2026-11-29T15:00:00Z", stops: [{ at: 5.1, elements: ["veredito", "nota"] }, { at: 9.3, elements: ["grafico"] }] },
];
const s = (kind, material, extra = {}) => ({ seconds: 3, kind, material, sourceStart: 0, freeze: false, regions: [], headline: "", label: "", voiceLine: "", sfx: "", transitionIn: "cut", why: "", ...extra });
const good = {
  name: "Será que vale agora?", bigIdea: "Dois vereditos opostos.", attentionTrigger: "Tá em oferta. E agora?", music: "84 bpm",
  voiceover: [{ text: "Tá em oferta. E agora? Será que vale comprar hoje? Olha esse micro-ondas: pode esperar, já esteve mais barato nos últimos trinta dias.", intent: "provocando" }, { text: "Já esse microfone tá num bom momento. Antes de decidir, dá uma olhada no Preço Baixo Club. Compare antes de comprar.", intent: "convite" }],
  shots: [s("hook_type", "NENHUM", { seconds: 2, headline: "Tá em oferta." }), s("ui_device", "R1", { seconds: 3 }), s("ui_focus", "R1", { seconds: 4, sourceStart: 6, freeze: true, regions: ["veredito", "nota"], label: "Pode esperar" }), s("chart_trace", "R1", { seconds: 3, sourceStart: 9.5, freeze: true, regions: ["grafico"], label: "Mais barato" }), s("ui_focus", "R2", { seconds: 4, sourceStart: 6, freeze: true, regions: ["veredito"], label: "Bom momento" }), s("logo_resolve", "LOGO", { seconds: 5, headline: "Compare antes de comprar" })],
};

test("conceito executável passa; schema prende material, elemento e tipo de plano", () => {
  assert.deepEqual(spotUiConceptIssues(good, captures, now), []);
  const schema = spotUiDirectionSchema(["R1", "R2"], ["veredito", "nota", "grafico"]);
  assert.deepEqual(schema.properties.concepts.items.properties.shots.items.properties.material.enum, ["R1", "R2", "LOGO", "NENHUM"]);
  assert.equal(schema.properties.concepts.minItems, 3);
});

test("regras objetivas: captura velha, elemento não medido, valor falado, sem assinatura, títulos longos", () => {
  const stale = [{ ...captures[0], capturedAt: "2026-11-27T10:00:00Z" }, captures[1]];
  assert.ok(spotUiConceptIssues(good, stale, now).some((i) => i.includes("preço/nota podem ter mudado")), `velha > ${CAPTURE_MAX_AGE_HOURS} h`);
  const bad = structuredClone(good);
  bad.shots[2].regions = ["grafico", "alternativas"];
  bad.shots[3].regions = ["nota"];
  bad.voiceover[0].text = "Hoje tá por R$ 459,90, com 12% de desconto e nota 46.";
  bad.shots[0].headline = "Tá em oferta mas será que vale";
  bad.shots.pop();
  const issues = spotUiConceptIssues(bad, captures, now);
  for (const expected of ["não está medido", "a varredura começa no gráfico", "locução fala valor", "título com mais de 5", "assinatura"]) assert.ok(issues.some((i) => i.includes(expected)), `${expected}: ${issues.join(" | ")}`);
});

test("escolha autônoma: vale a do Codex se passar; senão o próximo válido, com o motivo", () => {
  const broken = { ...structuredClone(good), name: "Quebrado" };
  broken.shots[2].material = "R9";
  const other = { ...structuredClone(good), name: "Outro" };
  const codexOk = selectSpotUiConcept({ concepts: [broken, good, other], chosen: 1, selectionReason: "prova o diferencial" }, captures, now);
  assert.equal(codexOk.decision, "codex"); assert.equal(codexOk.concept.name, good.name);
  const fallback = selectSpotUiConcept({ concepts: [broken, good, other], chosen: 0, selectionReason: "x" }, captures, now);
  assert.equal(fallback.decision, "fallback"); assert.equal(fallback.index, 1); assert.match(fallback.reason, /não foi capturado/);
  const none = selectSpotUiConcept({ concepts: [broken, broken, broken], chosen: 0, selectionReason: "x" }, captures, now);
  assert.equal(none.decision, "none");
});
