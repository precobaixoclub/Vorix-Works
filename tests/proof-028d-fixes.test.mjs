import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { mkdir, writeFile } from "node:fs/promises";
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

// ---------------------------------------------------------------- material REAL da prova 028d (capturas e composição)

import { readFile } from "node:fs/promises";
import { applyLayoutPatch, betterVersion, compareVersions, deterministicLayoutFix, layoutFingerprint, produceFreeScreen, rawLayoutFrom, REVIEW_CRITERIA, sceneReviewFromVerdict, strategyKey, versionOf } from "../scripts/editorial/creative-pipeline.mjs";

const PROOF = "artifacts/prova028d/servidor/vorix-prova-028d";
const AUDIT = `${PROOF}/VWX-CAMP-202612-028/auditoria/20261206141315-jkvwbo-u7f8`;
const REAL_SCREENS = [
  { key: "S1", id: "cap-editorial", width: 1232, height: 746, devicePixelRatio: 1, form: "desktop" },
  { key: "S2", id: "cap-store", width: 1440, height: 960, devicePixelRatio: 1, form: "desktop" },
];
const realCaptures = async () => ({
  "cap-editorial": { key: "S1", data: (await readFile(`${PROOF}/capturas/captura-vorix-editorial-store-catalog.png`)).toString("base64"), width: 1232, height: 746, devicePixelRatio: 1, feature: "catalogo", form: "desktop" },
  "cap-store": { key: "S2", data: (await readFile(`${PROOF}/capturas/captura-vorix-store-catalog.png`)).toString("base64"), width: 1440, height: 960, devicePixelRatio: 1, feature: "catalogo", form: "desktop" },
});
/** A composição que o Diretor desenhou na reformulação da 028d (vitrine de S2 + contato do cabeçalho de S2). */
const proofLayout = async (file = "02-diretor-reformulacao.json") => JSON.parse(await readFile(`${AUDIT}/${file}`, "utf8")).response.layout;
const realBrand = async () => ({ ...(await brand()), headline: "Mostre o que você faz.", body: "Venda sob encomenda: apresente seu catálogo e escolha por onde receber consultas.", cta: "Conheça o Vorix Site pelo link da bio" });

test("defeito 2 (revisor): a folha de recortes traz TODAS as interfaces da arte, rotuladas — inclusive o contato do cabeçalho de S2", async () => {
  const { spec, issues } = sanitizeLayoutSpec(await proofLayout(), { screens: REAL_SCREENS });
  assert.ok(spec, JSON.stringify(issues));
  const out = await renderArt({ ...(await realBrand()), layoutSpec: spec, captures: await realCaptures(), history: [] });
  assert.deepEqual(out.cropsShown.map((item) => `${item.element}@${item.source}`).sort(), ["contato@S2", "vitrine@S2"], "antes: só a vitrine (a focal) ia ao revisor");
  const sheet = Buffer.from(out.capturePreview, "base64");
  const meta = await sharp(sheet).metadata();
  const contato = out.feasibility.screens.find((item) => item.element === "contato");
  assert.ok(contato.sourceRegion.y < 0.1 * 960, "o trecho do contato é o cabeçalho de S2 (onde está 'Fale com a gente')");
  assert.ok(meta.height > 420, `folha com os dois recortes (altura ${meta.height})`);
  await mkdir("artifacts/prova028d/correcoes", { recursive: true });
  await writeFile("artifacts/prova028d/correcoes/defeito2-folha-de-recortes.jpg", sheet);
});

test("defeito 3 (edição sem o Diretor): ajuste determinístico resolve a tela ilegível pela medida, sem modelo, e só mexe no trecho", async () => {
  const raw = darkLayout();
  raw.elements[1].region = { x: 0, y: 0, w: 0.9, h: 0.75 };
  const before = sanitizeLayoutSpec(raw, { screens: SCREENS });
  const illegible = blockingIssues(before.issues).filter((item) => item.code === "INTERFACE_ILLEGIBLE");
  assert.equal(illegible.length, 1, JSON.stringify(before.issues));
  const fixed = deterministicLayoutFix(before.spec, illegible);
  assert.ok(fixed && !fixed.remaining.length, "a medida já dizia a correção");
  const after = sanitizeLayoutSpec(fixed.raw, { screens: SCREENS });
  assert.deepEqual(blockingIssues(after.issues), [], JSON.stringify(after.issues));
  const changed = after.spec.elements.filter((item) => JSON.stringify(item) !== JSON.stringify(before.spec.elements.find((old) => old.id === item.id)));
  assert.deepEqual(changed.map((item) => item.id), ["catalogo"], "título, apoio, chamada, logo e o contato ficaram como estavam");
});

test("defeito 3 (edição sem o Diretor): o patch do editor muda só caixa/trecho; texto, papel, ativo de outra marca e remoção de interface são recusados", async () => {
  const { spec } = sanitizeLayoutSpec(await proofLayout(), { screens: REAL_SCREENS });
  const patch = applyLayoutPatch(spec, [
    { id: "contato", rect: { x: 640, y: 780, w: 400, h: 120 }, region: { x: 0.78, y: 0.02, w: 0.16, h: 0.05 }, text: "Compre já", role: "headline" },
    { id: "vitrine", remove: true },
    { id: "plano-roxo", source: "S2" },
    { id: "contato", source: "S9" },
    { id: "traco", remove: true },
  ], { sources: ["S1", "S2"] });
  assert.ok(patch.refused.some((line) => /vitrine: só forma ou rótulo/.test(line)));
  assert.ok(patch.refused.some((line) => /S9 não está entre as anexadas/.test(line)));
  assert.ok(patch.refused.some((line) => /plano-roxo: source só vale para tela/.test(line)));
  const after = sanitizeLayoutSpec(patch.raw, { screens: REAL_SCREENS }).spec;
  assert.ok(!after.elements.some((item) => item.id === "traco"), "forma decorativa removida");
  const contato = after.elements.find((item) => item.id === "contato");
  assert.equal(contato.role, "interface");
  assert.equal(contato.text, undefined, "texto não é campo editável");
  for (const id of ["titulo", "apoio", "convite", "vitrine", "assinatura", "demonstracao"]) assert.deepEqual(after.elements.find((item) => item.id === id), spec.elements.find((item) => item.id === id), `${id} intacto`);
});

test("defeito 4 (estratégia repetida): a mesma estratégia e a mesma composição são reconhecidas — ida e volta da conferência é estável", async () => {
  const { spec } = sanitizeLayoutSpec(await proofLayout(), { screens: REAL_SCREENS });
  const roundTrip = sanitizeLayoutSpec(rawLayoutFrom(spec), { screens: REAL_SCREENS }).spec;
  assert.equal(layoutFingerprint(roundTrip), layoutFingerprint(spec), "a composição reconferida sem mudança é a MESMA (não é montada de novo)");
  // 028d: revisão 1 trocou a fonte do contato (S2→S4), revisão 2 voltou a mexer no mesmo contato com outra caixa e trecho.
  const first = [{ id: "contato", rect: { x: 632, y: 795, w: 398, h: 129 }, source: "S1", region: { x: 0.789, y: 0, w: 0.16, h: 0.078 } }];
  const sameStrategy = [{ id: "contato", rect: { x: 600, y: 700, w: 420, h: 110 }, source: "S1", region: { x: 0.7, y: 0, w: 0.2, h: 0.06 } }];
  const different = [{ id: "contato", remove: false, rect: null, source: null, region: { x: 0.78, y: 0.01, w: 0.15, h: 0.05 }, frame: "card" }];
  assert.equal(strategyKey(sameStrategy), strategyKey(first), "mesmo elemento, mesmos campos, mesma tela = mesma estratégia");
  assert.notEqual(strategyKey(different), strategyKey(first));
  const moved = sanitizeLayoutSpec(applyLayoutPatch(spec, different, { sources: ["S1", "S2"] }).raw, { screens: REAL_SCREENS }).spec;
  assert.notEqual(layoutFingerprint(moved), layoutFingerprint(spec));
});

test("melhor versão: defeito crítico nunca é trocado por estética; aprovada > menos graves > nota técnica > arte", () => {
  const prettyWithGrave = { ok: false, graves: 1, mean: 7.1, art: 6.8 };
  const plainWithoutGrave = { ok: false, graves: 0, mean: 6.6, art: 6.2 };
  assert.equal(betterVersion(prettyWithGrave, plainWithoutGrave), plainWithoutGrave);
  assert.equal(compareVersions({ ok: true, graves: 0, mean: 7, art: 6 }, { ok: false, graves: 0, mean: 9, art: 9 }), 1);
  assert.equal(compareVersions({ ok: false, graves: 1, mean: 7.1 }, { ok: false, graves: 1, mean: 6.6 }), 1);
  // 028d: a revisão 2 (média 7,1, 1 grave + barra preta) × a composição barrada no preflight (sem revisão): fica a revisada.
  const reviewed = versionOf({ ok: false, needsLayout: true, sceneReview: { mean: 7.1, art: { mean: 6.8 }, diagnosis: [{ severity: "grave" }, { severity: "media" }], objective: [] } });
  const blocked = versionOf({ ok: false, layoutBlocked: true, issues: [{ code: "TOO_SMALL" }] });
  assert.equal(compareVersions(blocked, reviewed), -1, "a 3ª tentativa da 028d era PIOR — o motor volta à anterior");
});

const scores = (over = {}) => ({ ...Object.fromEntries(Object.keys(REVIEW_CRITERIA).map((key) => [key, 8])), ...over });
const rawReview = (over) => ({ criteria: scores(), elements: [], objective: [], verdict: "approve", summary: "", art: { direcao_arte: 7, originalidade: 6, impacto: 6, tipografia: 7, equilibrio: 7, integracao: 6 }, artCritique: "", ...over });

test("defeito 5 (fotografia): peça sem foto gerada — o critério nem é pedido e a média sai dos outros 11", () => {
  const { fotografia, ...withoutPhoto } = scores();
  const review = sceneReviewFromVerdict(rawReview({ criteria: withoutPhoto }), { skip: ["fotografia"] });
  assert.equal(review.verdict, "approve");
  assert.equal(review.mean, 8);
  assert.equal(review.scores.fotografia, undefined);
});

test("evidência: não verificável não reprova; ausente comprovado reprova; dado inventado reprova sempre", () => {
  const unverifiable = sceneReviewFromVerdict(rawReview({ verdict: "reject",
    elements: [{ element: "Ampliação «Fale com a gente»", problem: "a captura fornecida não mostra esse controle", severity: "grave", stage: "ativo_real", evidence: "nao_verificavel" }],
    objective: [{ code: "obrigatorio_ausente", detail: "falta o recorte original verificável", evidence: "nao_verificavel" }] }));
  assert.equal(unverifiable.verdict, "approve", "a 028d recompôs duas vezes por isto");
  assert.equal(unverifiable.approvedDespiteUnverified, true);
  assert.equal(unverifiable.unverified.length, 2);
  const absent = sceneReviewFromVerdict(rawReview({ verdict: "reject", objective: [{ code: "obrigatorio_ausente", detail: "o contato não está na arte nem no trecho", evidence: "ausente_comprovado" }] }));
  assert.equal(absent.verdict, "reject");
  const invented = sceneReviewFromVerdict(rawReview({ verdict: "reject", objective: [{ code: "informacao_falsa", detail: "preço desenhado", evidence: "nao_verificavel" }] }));
  assert.equal(invented.verdict, "reject");
  const seen = sceneReviewFromVerdict(rawReview({ verdict: "reject", elements: [{ element: "menu", problem: "CASA & DE… truncado", severity: "grave", stage: "layout", evidence: "visto_na_arte" }] }));
  assert.equal(seen.verdict, "reject");
});

test("defeito 2/3: a peça que volta para correção leva a prévia e a folha de recortes (o editor vê o que corrige)", async () => {
  const { spec } = sanitizeLayoutSpec(await proofLayout(), { screens: REAL_SCREENS });
  const reject = sceneReviewFromVerdict(rawReview({ verdict: "reject", elements: [{ element: "menu", problem: "CASA & DE… truncado na borda", severity: "grave", stage: "layout", evidence: "visto_na_arte" }] }));
  const planned = { spec: { mode: "software", subject: { kind: "feature", key: "catalogo", label: "Catálogo" }, requiredReferences: [], blockers: [], composition: { archetype: "software_scene", alternatives: [] } }, instruction: "", screen: { headline: "Mostre o que você faz.", body: "Venda sob encomenda: apresente seu catálogo.", cta: "Conheça pelo link da bio" }, transmitted: [] };
  const result = await produceFreeScreen({ planned, brand: await realBrand(), layout: { spec, issues: [] }, captures: await realCaptures(), history: [], render: (request) => renderArt(request), reviewScene: async () => reject });
  assert.equal(result.needsLayout, true, result.reason);
  assert.ok(result.preview && result.capturePreview, "prévia e folha devolvidas");
  assert.equal(result.sceneReview.verdict, "reject");
  assert.ok(result.issues.some((item) => item.code === "REVIEW_LAYOUT"));
});

// ---------------------------------------------------------------- backend (funções puras extraídas do script do contêiner)

const backendSource = await readFile("scripts/editorial/codex-social-backend.mjs", "utf8");
const extract = (name) => { const start = backendSource.indexOf(`function ${name}(`); const at = backendSource.lastIndexOf("\n", start); let depth = 0, i = backendSource.indexOf("{", start); for (; i < backendSource.length; i += 1) { if (backendSource[i] === "{") depth += 1; else if (backendSource[i] === "}" && --depth === 0) break; } return backendSource.slice(at + 1, i + 1); };

test("defeito 6 (Diretor vê o trecho): a miniatura da tela vai com grade a cada 10% e o nome da tela", async () => {
  const gridThumb = new Function("sharp", `${extract("gridThumb")}; return gridThumb;`)(sharp);
  const out = await gridThumb(await readFile(`${PROOF}/capturas/captura-vorix-store-catalog.png`), 640, "S2");
  const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
  const pink = (x, y) => { const p = (y * info.width + x) * info.channels; return data[p] > 200 && data[p] - data[p + 1] > 35; };
  const column = Math.round((info.width - 32) * 0.5) + 32; // margem esquerda dos valores (font*2+8 = 32 px em 640)
  assert.ok(Array.from({ length: 40 }, (_, k) => [-1, 0, 1].some((dx) => pink(column + dx, 60 + k * 8))).filter(Boolean).length >= 8, "linha de 0.5 visível");
  await writeFile("artifacts/prova028d/correcoes/defeito6-miniatura-com-grade-S2.jpg", out);
});

test("inteligência da empresa: o que a empresa cadastrou vira fato liberado para o texto (com origem), sem inventar", () => {
  const registeredFactsFrom = new Function(`${extract("registeredFactsFrom")}; return registeredFactsFrom;`)();
  const facts = registeredFactsFrom({ businessDescription: "Sites e lojas virtuais para pequenos negócios", productsOrServices: ["Vorix Site", "Vorix Loja", "Vorix Site"], differentiators: ["Atendimento humano", ""], toneOfVoice: "próximo" });
  assert.deepEqual(facts.map((item) => item.fact), ["Sites e lojas virtuais para pequenos negócios", "Vorix Site", "Vorix Loja", "Atendimento humano"]);
  assert.ok(facts.every((item) => item.source === "cadastro da empresa (Perfil da Marca)"));
  assert.deepEqual(registeredFactsFrom(undefined), []);
});
