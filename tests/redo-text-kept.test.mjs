import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { redoArtText, resolveRedoScope } from "../dist/application/creative-engine/redo-scope.js";
import { sanitizeLayoutSpec } from "../dist/application/creative-engine/layout-spec.js";
import { keptTextDivergence } from "../scripts/editorial/redo-verification.mjs";
import { renderArt } from "../scripts/editorial/codex-social-render.mjs";

// PROVA CB5H (07/12/2026): o cliente reprovou a IMAGEM ("genérica… preserve as estampas") e a refação voltou com OUTRO
// título ("Crie a coleção. A CMKV fabrica e estampa.", o da pauta) e SEM o apoio. A arte enviada tinha o texto do
// Diretor. A base do que se preserva agora é o texto da arte, e o texto efetivamente DESENHADO é conferido.
const read = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const PAUTA = { headline: "Crie a coleção. A CMKV fabrica e estampa.", body: "" };
const ARTE = { headline: "Você cria a coleção. A CMKV fabrica.", body: "Sua arte autorizada estampada em DTF, na frente, nas costas ou nos dois lados." };
const MOTIVO = "A arte está muito genérica, parece um template pronto. Quero algo mais sofisticado, com estilo editorial de moda, maior destaque para as camisetas, menos espaços vazios e melhor integração entre fotografia e texto. Preserve as estampas originais.";

test("refação: sem mudança de texto pedida, o texto é o da ARTE enviada (Diretor), não o da pauta", () => {
  const scope = resolveRedoScope({ reason: MOTIVO, screenCount: 1 });
  assert.deepEqual(scope.text, [], "o motivo CB5H não pede mudança de texto");
  // A reescrita repetiu o texto da arte (correto) — antes, sem escopo de texto, isso era descartado e voltava a pauta.
  assert.deepEqual(redoArtText(PAUTA, ARTE, { ...ARTE, slides: [] }, scope), { ...ARTE, slides: [] });
  // Mesmo se a reescrita mudasse o texto sem o cliente pedir, o texto da arte fica.
  assert.deepEqual(redoArtText(PAUTA, ARTE, { headline: "Outro título", body: "", slides: [] }, scope), { ...ARTE, slides: [] });
});

test("refação: texto pedido pelo cliente muda a partir do texto da arte; arte igual à pauta não sobrescreve nada", () => {
  const scope = resolveRedoScope({ reason: "O título está ruim, troque a frase", screenCount: 1 });
  assert.deepEqual(scope.text, [1]);
  assert.deepEqual(redoArtText(PAUTA, ARTE, { headline: "Sua marca nasce aqui.", body: ARTE.body, slides: [] }, scope), { headline: "Sua marca nasce aqui.", body: ARTE.body, slides: [] });
  const imageOnly = resolveRedoScope({ reason: MOTIVO, screenCount: 1 });
  assert.equal(redoArtText(ARTE, ARTE, { ...ARTE, slides: [] }, imageOnly), undefined, "pauta já tem o texto da arte");
  assert.equal(redoArtText(PAUTA, undefined, { ...PAUTA, slides: [] }, imageOnly), undefined, "sem texto do Diretor: segue a pauta");
});

test("backend e piloto: o texto da arte viaja no pedido da refação e é a base do texto preservado", () => {
  const backend = read("scripts/editorial/codex-social-backend.mjs");
  const schedule = read("scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /\.\.\.\(redoJob\.previousCopy\?\.headline \? \{ previousCopy: redoJob\.previousCopy \} : \{\}\)/);
  assert.match(backend, /return art \? redoArtText\(original, art, request\.textOverride, scope\) : scopedText\(original, request\.textOverride, scope\);/);
  // Conferência do texto DESENHADO antes da revisão: divergência barra a tela.
  assert.match(schedule, /keptTextDivergence\(result\.quality\?\.texts, redoJob\.previousCopy\)/);
  assert.match(schedule, /REDO_TEXT_CHANGED/);
});

// ---------------------------------------------------------------- texto efetivamente renderizado

const E = (o) => ({ layer: 1, align: "left", size: 0, color: "auto", source: "", region: { x: 0, y: 0, w: 0, h: 0 }, frame: "none", mustShow: [], shape: "none", opacity: 1, text: "", treatment: "none", ...o });
const layout = () => ({
  background: { kind: "solid", tone: "dark", photo: { x: 0, y: 0, w: 0, h: 0 }, subject: "", subjectArea: { x: 0, y: 0, w: 0, h: 0 } },
  elements: [
    E({ id: "titulo", role: "headline", rect: { x: 60, y: 120, w: 960, h: 420 }, layer: 3 }),
    E({ id: "apoio", role: "support", rect: { x: 60, y: 620, w: 900, h: 220 }, layer: 3 }),
    E({ id: "cta", role: "cta", rect: { x: 60, y: 960, w: 700, h: 110 }, layer: 3 }),
    E({ id: "logo", role: "logo", rect: { x: 60, y: 1200, w: 240, h: 80 }, layer: 4 }),
  ],
  focal: "titulo", overlaps: [], scrim: "none", rationale: "texto da refação",
});
const PROFILE = { identity: { colors: [{ name: "Dourado", hex: "#C9A227", role: "ACCENT" }, { name: "Preto", hex: "#0B0B0B", role: "PRIMARY" }, { name: "Branco", hex: "#FFFFFF" }], typography: { family: "SANS" } } };
async function logo() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200"><rect x="60" y="50" width="480" height="100" rx="20" fill="#F4F4F4"/></svg>`;
  return (await sharp(Buffer.from(svg)).png().toBuffer()).toString("base64");
}
const render = async (copy, style) => {
  const raw = layout();
  if (style) raw.elements[0].style = style;
  const { spec, adjustments } = sanitizeLayoutSpec(raw, { screens: [] });
  return renderArt({ profile: PROFILE, logos: [{ data: await logo(), variant: "LIGHT", backgrounds: ["DARK"] }], logoConfig: {}, headline: copy.headline, body: copy.body, cta: "Converse sobre seu drop pelo link na bio", layoutSpec: spec, layoutAdjustments: adjustments, captures: {} });
};

test("renderizador: a evidência traz o texto DESENHADO em cada elemento, e a conferência compara com a arte enviada", async () => {
  const kept = await render(ARTE);
  const texts = kept.quality.texts;
  assert.ok(texts.some((item) => item.role === "headline" && item.text === ARTE.headline), "título desenhado");
  assert.ok(texts.some((item) => item.role === "support" && item.text === ARTE.body), "apoio desenhado");
  assert.deepEqual(keptTextDivergence(texts, ARTE), [], "texto preservado");
  // O defeito da CB5H: título da pauta e sem apoio — a conferência aponta os dois.
  const pauta = await render(PAUTA);
  const issues = keptTextDivergence(pauta.quality.texts, ARTE);
  assert.equal(issues.length, 2, issues.join(" | "));
  assert.match(issues[0], /título desenhado/);
  assert.match(issues[1], /apoio desenhado "\(ausente\)"/);
});

test("renderizador: caixa alta (style caps) não é divergência — compara sem caixa, acento e pontuação", async () => {
  const caps = await render(ARTE, "caps");
  const headline = caps.quality.texts.find((item) => item.role === "headline");
  assert.equal(headline.text, ARTE.headline.toLocaleUpperCase("pt-BR"));
  assert.deepEqual(keptTextDivergence(caps.quality.texts, ARTE), []);
  assert.equal(keptTextDivergence([{ role: "headline" }], ARTE), undefined, "evidência sem texto desenhado: não conclui");
});
