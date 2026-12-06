import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { sanitizeLayoutSpec, blockingIssues } from "../dist/application/creative-engine/layout-spec.js";
import { renderArt } from "../scripts/editorial/codex-social-render.mjs";

// 06/12/2026 — PROVA 028d (commit 40d653be): seis defeitos registrados. Cada teste reproduz um deles com material
// sintético equivalente ao da prova (genérico, sem marca real) e fixa a correção.

const SCREENS = [
  { key: "S1", id: "cap-wide", width: 1232, height: 746, devicePixelRatio: 1, form: "desktop" },
  { key: "S2", id: "cap-tall", width: 1440, height: 960, devicePixelRatio: 1, form: "desktop" },
];
const E = (o) => ({ layer: 1, align: "left", size: 0, color: "auto", source: "", region: { x: 0, y: 0, w: 0, h: 0 }, frame: "none", mustShow: [], shape: "none", opacity: 1, text: "", treatment: "none", ...o });
const PROFILE = { identity: { colors: [{ name: "Roxo", hex: "#9333EA", role: "PRIMARY" }, { name: "Lavanda", hex: "#B990FC", role: "ACCENT" }, { name: "Preto tecnológico", hex: "#0B0F19" }, { name: "Branco", hex: "#FFFFFF" }], typography: { family: "SANS" }, notes: "" } };

async function capture(width, height, { header = false } = {}) {
  const rows = Array.from({ length: Math.floor(height / 34) }, (_, index) => `<text x="24" y="${(header ? 120 : 40) + index * 34}" font-family="Arial" font-size="15" fill="#222">Linha de interface ${index + 1} com texto de menu e botão</text>`).join("");
  const top = header ? `<rect width="100%" height="90" fill="#F6F3EE"/><text x="${width - 260}" y="52" font-family="Arial" font-size="18" fill="#222">Fale com a gente</text>` : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#F6F3EE"/>${top}${rows}<rect x="${width * 0.6}" y="140" width="${width * 0.3}" height="${height * 0.5}" fill="#C9A27E"/></svg>`;
  return (await sharp(Buffer.from(svg)).png().toBuffer()).toString("base64");
}
/** Assinatura no padrão da Vorix: símbolo ROXO + nome em preto (a parte neutra que o negativo clareia). */
async function brandMark() {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="440" height="150"><path fill="#9333EA" d="M10 15h40l40 70 40-70h40L90 140z"/><path fill="#141414" d="M180 18h38v115h-38zm63 0h38v115h-38zm63 0h38v115h-38zm63 0h38v115h-38z"/></svg>';
  return (await sharp(Buffer.from(svg)).png().toBuffer()).toString("base64");
}
const capturesFor = async () => ({
  "cap-wide": { key: "S1", data: await capture(1232, 746), width: 1232, height: 746, devicePixelRatio: 1, feature: "catalogo", form: "desktop" },
  "cap-tall": { key: "S2", data: await capture(1440, 960, { header: true }), width: 1440, height: 960, devicePixelRatio: 1, feature: "catalogo", form: "desktop" },
});
const fidelity = (ids) => ({ spec: { mode: "software", subject: { kind: "feature", key: "catalogo", label: "Catálogo" }, requiredReferences: ids.map((id) => ({ id, role: "software_capture" })), blockers: [] }, operation: "deterministic_composite", archetype: "livre", transmittedReferenceIds: ids });
const brand = async () => ({ profile: PROFILE, logos: [{ data: await brandMark(), variant: "PRIMARY", backgrounds: [] }], logoConfig: { preserveWordmarkContrast: true }, headline: "Mostre o que você faz.", body: "Venda sob encomenda: apresente seu catálogo.", cta: "Conheça pelo link da bio", typography: { face: "sora", case: "sentence", accentWord: "faz" } });

/** A composição 1 da prova 028d: fundo escuro, catálogo sangrando à esquerda, contato do cabeçalho de S2 à direita. */
const darkLayout = () => ({
  background: { kind: "solid", tone: "dark", photo: { x: 0, y: 0, w: 0, h: 0 }, subject: "", subjectArea: { x: 0, y: 0, w: 0, h: 0 } },
  elements: [
    E({ id: "titulo", role: "headline", rect: { x: 54, y: 57, w: 975, h: 200 }, layer: 4 }),
    E({ id: "catalogo", role: "interface", rect: { x: 0, y: 348, w: 612, h: 520 }, source: "S1", region: { x: 0, y: 0, w: 0.5, h: 0.7 }, layer: 2 }),
    E({ id: "apoio", role: "support", rect: { x: 654, y: 426, w: 374, h: 240 }, layer: 4 }),
    E({ id: "contato", role: "interface", rect: { x: 653, y: 735, w: 382, h: 104 }, source: "S2", region: { x: 0.78, y: 0, w: 0.2, h: 0.09 }, frame: "card", layer: 3 }),
    E({ id: "cta", role: "cta", rect: { x: 54, y: 1150, w: 620, h: 60 }, layer: 4 }),
    E({ id: "logo", role: "logo", rect: { x: 900, y: 1225, w: 150, h: 80 }, align: "right", layer: 5 }),
  ],
  focal: "catalogo", overlaps: [], scrim: "none", rationale: "",
});

test("defeito 1 (logo): negativo em fundo escuro — assinatura com 4,5:1 e símbolo colorido com 3:1 passam; o gate NÃO reprova a logo legível", async () => {
  const { spec, issues } = sanitizeLayoutSpec(darkLayout(), { screens: SCREENS });
  assert.deepEqual(blockingIssues(issues), [], JSON.stringify(issues));
  const out = await renderArt({ ...(await brand()), layoutSpec: spec, captures: await capturesFor(), fidelity: fidelity(["cap-wide", "cap-tall"]), history: [] });
  const logo = out.quality.logo;
  assert.equal(logo.treatment, "negative", "as letras escuras viram claras e o roxo fica");
  assert.ok(logo.wordmarkContrast >= 4.5, `assinatura ${logo.wordmarkContrast}`);
  assert.ok(logo.symbolContrast >= 3 && logo.symbolContrast < 4.5, `símbolo ${logo.symbolContrast} — é a situação da prova (roxo ≈ 3,3 no escuro)`);
  // Antes: o gate pegava o MENOR dos dois (o símbolo) e cobrava 4,5 → "LOGO: ausente ou ilegível" em toda arte escura.
  assert.ok(Math.min(logo.wordmarkContrast, logo.symbolContrast) < 4.5, "a régua antiga reprovaria esta logo");
  assert.ok(!(out.gate?.failures ?? []).some((item) => item.code === "LOGO"), JSON.stringify(out.gate?.failures));
  assert.equal(out.evidence?.logo?.ok, true);
  assert.equal(out.evidence?.logo?.brandColorPreserved, true);
});

test("defeito 1 (logo): a exigência NÃO caiu globalmente — símbolo sem 3:1 continua tratado (mono) e logo ilegível continua reprovada", async () => {
  const dim = '<svg xmlns="http://www.w3.org/2000/svg" width="440" height="150"><path fill="#2A1550" d="M10 15h40l40 70 40-70h40L90 140z"/><path fill="#141414" d="M180 18h38v115h-38zm63 0h38v115h-38z"/></svg>';
  const data = (await sharp(Buffer.from(dim)).png().toBuffer()).toString("base64");
  const { spec } = sanitizeLayoutSpec(darkLayout(), { screens: SCREENS });
  const out = await renderArt({ ...(await brand()), logos: [{ data, variant: "PRIMARY", backgrounds: [] }], layoutSpec: spec, captures: await capturesFor(), fidelity: fidelity(["cap-wide", "cap-tall"]), history: [] });
  assert.equal(out.quality.logo.treatment, "mono", "roxo escuro sem 3:1 no fundo escuro: não sai em negativo");
  assert.ok(out.quality.logo.contrast >= 4.5);
});
