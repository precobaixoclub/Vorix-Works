// Motor por camadas (Reestruturação F1/F2): copy, direção, encaixe, léxico e consumo real do Codex.
import test from "node:test";
import assert from "node:assert/strict";
import { adCopyIssues } from "../dist/application/video-editing/ad-copy.js";
import { stageDirectionIssues } from "../dist/application/video-editing/stage-direction.js";
import { contrast, fitStage, wrapText, approxMeasure } from "../dist/application/video-editing/stage-fit.js";
import { speakable } from "../dist/application/video-editing/stage-production.js";
import { parseCodexEvents } from "../scripts/editorial/codex-events.mjs";

const ctx = {
  brand: "Preço Baixo Club", idea: { title: "Você ainda pesquisa loja por loja?", cta: "Compare antes de comprar" },
  facts: ["Cada oferta mostra o Preço Baixo Score, uma nota de 0 a 100.", "Acesso gratuito, sem cadastro."],
  materials: [{ id: "B1", kind: "screen_recording", label: "busca", shows: ["resultados"] }], targetSeconds: 20, narration: true,
};
const beat = (id, role, voice, headline, extra = {}) => ({ id, role, voice, screen: { headline, support: null, emphasis: [] }, shows: "x", material: "B1", ...extra });
const copy = (beats) => ({ audience: "a", problem: "p", benefit: "b", proof: "pr", differentiator: "d", hooks: [{ text: "h", angle: "a" }, { text: "h2", angle: "b" }, { text: "h3", angle: "c" }], chosenHook: 0, beats, cta: { voice: "Compare antes de comprar.", screen: "Compare antes de comprar" }, factsUsed: [] });

test("copy: aprova texto limpo e reprova número sem fonte, clichê, caixa alta, ênfase não dita e fecho sem chamada", () => {
  const good = copy([
    beat("b1", "hook", "Você abre cinco abas pra comprar uma air fryer e ainda fica na dúvida.", "Cinco abas, nenhuma certeza"),
    beat("b2", "turn", "No Preço Baixo Club você busca uma vez e vê as ofertas das principais lojas juntas.", "Uma busca, todas as lojas"),
    beat("b3", "proof", "E cada oferta tem uma nota de zero a cem que diz se o preço está bom de verdade.", "Nota que fala a verdade"),
    beat("b4", "cta", "É gratuito e sem cadastro. Compare antes de comprar.", "Compare antes de comprar"),
  ]);
  assert.deepEqual(adCopyIssues(good, ctx).filter((i) => !i.includes("número \"cinco\"")), []);
  const bad = copy([
    beat("b1", "hook", "Descubra o melhor para você com 70% de desconto.", "DESCUBRA AGORA"),
    beat("b2", "proof", "Tudo num lugar só.", "Ofertas incríveis", { screen: { headline: "Ofertas incríveis", support: null, emphasis: ["garantidas"] } }),
  ]);
  const issues = adCopyIssues(bad, ctx).join(" | ");
  for (const expected of ["número \"70%\"", "clichê", "caixa alta", "ênfase \"garantidas\"", "último trecho precisa ser a chamada"]) assert.ok(issues.includes(expected), `${expected}: ${issues}`);
});

const brand = { name: "Preço Baixo Club", palette: { dark: "#080E23", light: "#FFFFFF", accent: "#A8E82B", ink: "#080E23" } };
const materials = [{ id: "B1", kind: "screen_recording", label: "busca", width: 1080, height: 2340, durationSeconds: 12, stops: [{ at: 7, elements: { resultados: { x: 0.04, y: 0.39, w: 0.93, h: 0.03 }, card: { x: 0.04, y: 0.5, w: 0.45, h: 0.42 } } }] }, { id: "LOGO", kind: "logo", label: "logo", width: 500, height: 500, stops: [] }];
const layer = (o) => ({ kind: "text", id: "t", box: { x: 0.08, y: 0.2, w: 0.8, h: 0.2 }, text: null, font: "inter", weight: 800, size: 140, case: "none", color: "#FFFFFF", align: "left", reveal: "word", highlight: null, plate: null, material: null, fit: null, frame: null, focus: [], camera: null, sourceStart: null, freeze: null, spotlight: null, conceal: null, shape: null, target: null, enter: "rise", cue: null, exit: null, exitCue: null, depth: 0.6, ...o });
const shot = (o) => ({ id: "s", beat: "b1", cue: null, seconds: 2, background: { kind: "color", colors: ["#080E23"], material: null }, base: null, layers: [], camera: { move: "push", amount: 0.4 }, transitionIn: "cut", why: "w", ...o });
const simpleCopy = copy([beat("b1", "hook", "Você abre cinco abas pra comprar uma air fryer.", "Cinco abas, nenhuma certeza"), beat("b2", "cta", "Compare antes de comprar.", "Compare antes de comprar")]);

test("direção: executável passa; elemento não medido, cor fora da paleta, texto inventado e fecho sem logo reprovam", () => {
  const ok = { concepts: [{}, {}, {}], chosen: 1, selectionReason: "", typography: { display: "inter", text: "dm_sans", why: "" }, music: { mood: "tech", bpm: 100, why: "" },
    shots: [shot({ layers: [layer({ text: "Cinco abas, nenhuma certeza" }), layer({ kind: "media", id: "m", text: null, font: null, material: "B1", sourceStart: 7, focus: ["card"], camera: "track", spotlight: true })] }),
      shot({ id: "s2", beat: "b2", base: { component: "logo_resolve", materials: ["LOGO"], from: null, to: null }, layers: [] })] };
  assert.deepEqual(stageDirectionIssues(ok, { brand, copy: simpleCopy, materials, narration: true }), []);
  const bad = { ...ok, shots: [shot({ background: { kind: "color", colors: ["#FF0000"], material: null }, layers: [layer({ text: "Frete grátis hoje mesmo" }), layer({ kind: "media", id: "m", text: null, material: "B1", sourceStart: 7, focus: ["grafico"] })] })] };
  const issues = stageDirectionIssues(bad, { brand, copy: simpleCopy, materials, narration: true }).join(" | ");
  for (const expected of ["fora da paleta", "não vem do redator", "\"grafico\" não está medido", "assinar com o logo"]) assert.ok(issues.includes(expected), `${expected}: ${issues}`);
});

test("encaixe: texto pequeno sobe ao mínimo, sai da área do Reels, ganha placa sobre a imagem e entra na palavra falada", () => {
  const direction = { concepts: [], chosen: 0, selectionReason: "", typography: { display: "inter", text: "inter", why: "" }, music: { mood: "tech", bpm: 100, why: "" },
    shots: [shot({ layers: [layer({ kind: "media", id: "m", text: null, material: "B1", sourceStart: 7, box: { x: 0, y: 0, w: 1, h: 1 }, focus: ["card"], camera: "track" }), layer({ text: "Cinco abas", size: 30, box: { x: 0.08, y: 0.9, w: 0.8, h: 0.05 }, cue: "abas" })] }),
      shot({ id: "s2", beat: "b2", layers: [layer({ text: "Compare antes de comprar" })] })] };
  const spoken = ["Você", "abre", "cinco", "abas", "pra", "comprar", "uma", "air", "fryer.", "Compare", "antes", "de", "comprar."].map((word, i) => ({ word, start: 0.3 + i * 0.3, end: 0.5 + i * 0.3 }));
  const fit = fitStage({ direction, copy: simpleCopy, brand, materials, fps: 30, spoken, blockSeconds: 4.4, narration: true });
  const text = fit.shots[0].layers[1];
  assert.equal(text.text.size, 44); // apoio: mínimo legível de 44 px
  assert.ok(text.box.y + text.box.h <= 1920 * 0.82 + 1, "dentro da área segura");
  assert.ok(text.text.scrim && !text.text.plate, "faixa suave de contraste sobre a gravação (sem caixa)");
  assert.equal(text.enterFrame, Math.round((0.3 + 3 * 0.3) * 30));
  assert.ok(fit.shots[1].from > 0 && fit.total > 4);
  assert.ok(fit.notes.some((n) => n.includes("legibilidade")));
});

test("quebra pela largura real e contraste; léxico da voz; consumo real do Codex", () => {
  assert.deepEqual(wrapText("Uma busca, todas as lojas", 600, "Inter", 800, 120, approxMeasure).length > 1, true);
  assert.ok(contrast("#FFFFFF", "#080E23") > 12 && contrast("#A8E82B", "#FFFFFF") < 2);
  assert.equal(speakable("Ofertas da KaBuM! e da Shopee na CMKV…", { "KaBuM!": "Cabúm", Shopee: "Xopí", CMKV: "cê eme cá vê" }), "Ofertas da Cabúm e da Xopí na cê eme cá vê,");
  const events = [JSON.stringify({ type: "turn.completed", usage: { input_tokens: 1200, cached_input_tokens: 800, output_tokens: 300 } }), JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "{\"a\":1}" } })].join("\n");
  assert.deepEqual(parseCodexEvents(events), { text: "{\"a\":1}", usage: { inputTokens: 1200, cachedInputTokens: 800, outputTokens: 300, turns: 1 }, skillReads: [] });
  const withSkill = [JSON.stringify({ type: "item.completed", item: { type: "command_execution", command: "/usr/bin/bash -lc 'cat /var/lib/x/jobs/s-1/.agents/skills/shot-recipes/SKILL.md'" } }), events].join("\n");
  assert.deepEqual(parseCodexEvents(withSkill).skillReads, ["shot-recipes/SKILL.md"], "leitura de Skill registrada como evidência");
});

test("encaixe: holofote numa gravação fica no instante medido (congelado) e interface pequena é ampliada para leitura", () => {
  const direction = { concepts: [], chosen: 0, selectionReason: "", typography: { display: "inter", text: "inter", why: "" }, music: { mood: "tech", bpm: 100, why: "" },
    shots: [shot({ beat: null, layers: [layer({ kind: "media", id: "m", text: null, material: "B1", sourceStart: 5.2, box: { x: 0.3, y: 0.4, w: 0.4, h: 0.3 }, focus: ["card"], camera: "push", spotlight: true })] })] };
  const fit = fitStage({ direction, copy: simpleCopy, brand, materials, fps: 30, spoken: [], blockSeconds: 0, narration: false });
  const media = fit.shots[0].layers[0].media;
  assert.equal(media.sourceStart, 7);
  assert.equal(media.freeze, true);
  assert.ok(fit.shots[0].layers[0].box.w >= 1080 * 0.85, "ampliada");
  assert.ok(fit.notes.some((n) => n.includes("ajustado")) && fit.notes.some((n) => n.includes("ampliada")));
});

test("encaixe: com a linha do tempo de ações, digitação não move o elemento (trecho mantido) e o clique encerra o intervalo", () => {
  const withActions = [{ ...materials[0], stops: [{ at: 0.8, elements: { busca: { x: 0.07, y: 0.38, w: 0.87, h: 0.04 } } }], actions: [{ at: 2.2, action: "type", detail: "air fryer" }, { at: 3.8, action: "click", detail: "Buscar" }] }, materials[1]];
  const direction = { concepts: [], chosen: 0, selectionReason: "", typography: { display: "inter", text: "inter", why: "" }, music: { mood: "tech", bpm: 100, why: "" },
    shots: [shot({ beat: null, seconds: 1.5, layers: [layer({ kind: "media", id: "m", text: null, material: "B1", sourceStart: 2.1, box: { x: -0.1, y: -0.2, w: 1.2, h: 1.4 }, focus: ["busca"], camera: "push", spotlight: true })] })] };
  const fit = fitStage({ direction, copy: simpleCopy, brand, materials: withActions, fps: 30, spoken: [], blockSeconds: 0, narration: false });
  const l = fit.shots[0].layers[0];
  assert.equal(l.media.freeze, false, "a digitação continua visível");
  assert.ok(l.media.sourceStart >= 2.0 && l.media.sourceStart + fit.shots[0].frames / 30 <= 3.81, `trecho dentro do intervalo estável: ${l.media.sourceStart}`);
  assert.ok(l.box.y < 0 && l.box.w > 1080, "a mídia pode sangrar para fora do quadro");
});

test("seleção de Skills: contexto decide (interface × produto × curto), com orçamento por etapa e sem regra por empresa", async () => {
  const { selectSkills, SKILL_BUDGET } = await import("../dist/application/video-editing/skill-selection.js");
  const ui = selectSkills({ materialKinds: ["screen_recording"], approach: "demonstração", narration: false, targetSeconds: 8 }, "direction").map((s) => s.id);
  const moda = selectSkills({ segment: "moda", materialKinds: ["product_photo"], narration: true, targetSeconds: 18 }, "direction").map((s) => s.id);
  assert.ok(ui.includes("product-demo-video") && !ui.includes("photo-slideshow"));
  assert.ok(moda.includes("photo-slideshow") && !moda.includes("product-demo-video"));
  assert.ok(ui.length <= SKILL_BUDGET.direction && moda.length <= SKILL_BUDGET.direction);
  assert.deepEqual(selectSkills({ materialKinds: [], narration: true, targetSeconds: 20 }, "copy").map((s) => s.id), ["ad-creative-video", "short-form-video"]);
});

test("defeito corrigido: várias interfaces em foco no mesmo plano não são ampliadas (não se empilham); uma só é ampliada", () => {
  const direction = { concepts: [], chosen: 0, selectionReason: "", typography: { display: "inter", text: "inter", why: "" }, music: { mood: "tech", bpm: 100, why: "" },
    shots: [shot({ beat: null, layers: [
      layer({ kind: "media", id: "a", text: null, material: "B1", sourceStart: 7, box: { x: 0.05, y: 0.2, w: 0.3, h: 0.2 }, focus: ["card"], camera: "push" }),
      layer({ kind: "media", id: "b", text: null, material: "B1", sourceStart: 7, box: { x: 0.55, y: 0.2, w: 0.3, h: 0.2 }, focus: ["resultados"], camera: "push" })] })] };
  const fit = fitStage({ direction, copy: simpleCopy, brand, materials, fps: 30, spoken: [], blockSeconds: 0, narration: false });
  assert.deepEqual(fit.shots[0].layers.map((l) => l.box.w), [Math.round(0.3 * 1080), Math.round(0.3 * 1080)]);
  assert.ok(!fit.notes.some((n) => n.includes("ampliada")));
});
