import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyMustShow, sanitizeLayoutSpec } from "../dist/application/creative-engine/layout-spec.js";
import { deterministicLayoutFix } from "../scripts/editorial/creative-pipeline.mjs";

// PROVA PBC-NOVO-2026-020 (07/12/2026): a peça parou sem nenhuma IA errar — (1) o deslocamento da tela com sangria era
// calculado por frase e oscilou (−297 px, +203 px…), (2) depois da reformulação, a composição nova parou por 0,5 px de
// texto da tela sem nenhum ajuste, porque o orçamento de revisões já tinha ido e não havia conserto para "texto pequeno"
// quando o trecho não pode encolher.
const read = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const SCREENS = [{ key: "S1", id: "cap-wide", width: 1232, height: 746, devicePixelRatio: 1, form: "desktop" }];
const E = (o) => ({ layer: 1, align: "left", size: 0, color: "auto", source: "", region: { x: 0, y: 0, w: 0, h: 0 }, frame: "none", mustShow: [], shape: "none", opacity: 1, text: "", treatment: "none", ...o });
const layout = (rect) => sanitizeLayoutSpec({
  background: { kind: "solid", tone: "dark", photo: { x: 0, y: 0, w: 0, h: 0 }, subject: "", subjectArea: { x: 0, y: 0, w: 0, h: 0 } },
  elements: [
    E({ id: "tela", role: "interface", rect, source: "S1", region: { x: 0, y: 0, w: 1, h: 1 }, frame: "none", layer: 2 }),
    E({ id: "titulo", role: "headline", rect: { x: 56, y: 60, w: 960, h: 200 }, layer: 3 }),
    E({ id: "logo", role: "logo", rect: { x: 56, y: 1210, w: 240, h: 80 }, layer: 4 }),
  ],
  focal: "tela", overlaps: [], scrim: "none", rationale: "tela com sangria",
}, { screens: SCREENS }).spec;
const offCanvas = (out) => out.issues.filter((item) => item.code === "MUST_SHOW_OFF_CANVAS");

test("sangria: UM deslocamento para todas as frases exigidas — a frase que já estava dentro não sai do outro lado", () => {
  const spec = layout({ x: 300, y: 300, w: 900, h: 545 });
  // "Hoje" no começo da captura (dentro do quadro) e "MENOR" no fim (fora, à direita).
  const phrases = { tela: [{ text: "Hoje", box: { x: 30, y: 200, w: 80, h: 24 } }, { text: "MENOR", box: { x: 1100, y: 200, w: 100, h: 24 } }] };
  const before = offCanvas(applyMustShow(spec, phrases, SCREENS));
  assert.equal(before.length, 1);
  assert.ok(before[0].shift && before[0].shift.dx < 0, JSON.stringify(before));
  const fixed = deterministicLayoutFix(spec, before);
  assert.deepEqual(fixed.remaining, []);
  const moved = sanitizeLayoutSpec(fixed.raw, { screens: SCREENS }).spec;
  assert.deepEqual(offCanvas(applyMustShow(moved, phrases, SCREENS)), [], "depois do deslocamento único, as duas frases ficam no quadro");
});

test("sangria: frases que ocupam mais que o quadro não recebem deslocamento (vai ao editor), sem oscilar", () => {
  const spec = layout({ x: -300, y: 300, w: 1700, h: 1030 });
  const phrases = { tela: [{ text: "Hoje", box: { x: 5, y: 200, w: 60, h: 24 } }, { text: "MENOR", box: { x: 1160, y: 200, w: 70, h: 24 } }] };
  const issues = offCanvas(applyMustShow(spec, phrases, SCREENS));
  assert.ok(issues.length >= 1);
  assert.ok(issues.every((item) => !item.shift), JSON.stringify(issues));
  assert.match(issues[0].message, /ocupam mais que o quadro/);
  assert.equal(deterministicLayoutFix(spec, issues), undefined, "sem medida de deslocamento, nada é inventado");
});

test("texto da tela pequeno na arte montada: a caixa cresce na proporção que falta, sem sair do quadro", () => {
  const spec = { background: { kind: "brand", tone: "dark" }, focal: "tela", elements: [
    { id: "tela", role: "interface", rect: { x: 90, y: 420, w: 900, h: 545 }, sourceKey: "S1", region: { x: 0, y: 0, w: 1, h: 1 }, frame: "none", mustShow: ["Hoje", "MENOR"] },
    { id: "titulo", role: "headline", rect: { x: 40, y: 44, w: 1000, h: 200 }, text: "" }] };
  const issue = { code: "INTERFACE_ILLEGIBLE", element: "tela", blocking: true, message: "tela: texto da tela com 12.0 px na arte (mínimo 12,5)" };
  const fixed = deterministicLayoutFix(spec, [issue]);
  assert.deepEqual(fixed.remaining, []);
  const rect = fixed.raw.elements.find((item) => item.id === "tela").rect;
  assert.ok(rect.w >= Math.ceil(900 * (12.5 / 12)), JSON.stringify(rect));
  assert.ok(rect.x >= 0 && rect.x + rect.w <= 1080, "dentro do quadro");
  assert.match(fixed.fixes[0], /texto da tela 12\.0 → ≥ 12,5 px/);
  // Falta grande demais (> 25%): fica para o editor.
  assert.equal(deterministicLayoutFix(spec, [{ ...issue, message: "tela: texto da tela com 8.0 px na arte (mínimo 12,5)" }]), undefined);
});

test("orçamento: ajuste determinístico (sem modelo) continua depois das revisões; o editor (modelo) não", () => {
  const schedule = read("scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /const MAX_FREE_FIXES = 3;/);
  assert.match(schedule, /const freeFix = overBudget && \(result\.layoutBlocked \|\| result\.needsLayout\) && freeFixes < MAX_FREE_FIXES \? deterministicLayoutFix\(/);
  assert.match(schedule, /\(overBudget && !\(freeFix && freeFix\.fixes\.length && !freeFix\.remaining\.length\)\)/);
  assert.match(schedule, /if \(overBudget\) freeFixes \+= 1; else layoutRevisions \+= 1;/);
});
