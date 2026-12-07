import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { availableStrategies, pickStrategy, strategyBriefLines, withStrategy, usesOwnProduction, STRATEGIES } from "../scripts/editorial/creative-strategies.mjs";
import { adoptReturn, designEvidence, designPackage, designerPrompt, fullAdEvidence, fullAdOps, fullAdPrompt, keptApprovedText, ocrTextGaps, prepareDesignKit } from "../scripts/editorial/design-studio.mjs";
import { describeProvider } from "../scripts/editorial/ai-providers.mjs";
import { renderArt } from "../scripts/editorial/codex-social-render.mjs";

// 07/12/2026: o motor passa a ter várias estratégias de produção da arte (peça completa por IA, designer programático,
// híbrida, composição livre, determinística). O Diretor escolhe; produção fica idêntica sem estratégia nova ligada.

const codex = describeProvider({}).capabilities;
const relay = describeProvider({ VORIX_AI_PROVIDER: "relay" }).capabilities;
const SCHEMA = { type: "object", additionalProperties: false, required: ["answer", "layout"], properties: { answer: { type: "string" }, layout: { type: "object" } } };

test("sem chave ligada: só os caminhos de antes, sem linha nem campo novo para o Diretor (produção idêntica)", () => {
  const offer = availableStrategies({ env: {}, capabilities: codex });
  assert.deepEqual(offer.offered, ["composicao_ativos", "composicao_deterministica"]);
  assert.equal(offer.choosing, false);
  assert.deepEqual(strategyBriefLines(offer.offered), []);
  assert.equal(withStrategy(SCHEMA, offer.offered), SCHEMA, "o schema é o MESMO objeto (nada muda no pedido)");
  assert.deepEqual(pickStrategy(undefined, offer.offered), { id: "composicao_ativos", reason: "caminho padrão (sem escolha do Diretor)", source: "padrão" });
});

test("oferta pelas capacidades: o Claude (relay) recebe o designer, nunca a peça completa por IA", () => {
  const env = { VORIX_STRATEGY_FULL_AD: "on", VORIX_STRATEGY_DESIGNER: "on", VORIX_STRATEGY_HYBRID: "on" };
  const viaRelay = availableStrategies({ env, capabilities: relay });
  assert.ok(viaRelay.offered.includes("designer_programatico"));
  assert.ok(!viaRelay.offered.includes("peca_completa_ia"));
  assert.ok(!viaRelay.offered.includes("producao_hibrida"), "híbrida precisa gerar imagem");
  assert.match(viaRelay.refused.find((item) => item.id === "peca_completa_ia").reason, /fullAdImage/);
  const viaCodex = availableStrategies({ env, capabilities: codex });
  assert.deepEqual(viaCodex.offered.filter(usesOwnProduction), ["peca_completa_ia", "designer_programatico", "producao_hibrida"]);
  const blocked = availableStrategies({ env, capabilities: codex, quotaBlocked: true });
  assert.ok(!blocked.offered.includes("peca_completa_ia") && !blocked.offered.includes("producao_hibrida") && blocked.offered.includes("designer_programatico"), "sem cota: nada que gere imagem");
});

test("carrossel e refação de outra estratégia não recebem estratégia nova; sem composição livre, o padrão é o arquétipo", () => {
  const env = { VORIX_STRATEGY_DESIGNER: "on" };
  assert.ok(!availableStrategies({ env, capabilities: codex, singleImage: false }).offered.includes("designer_programatico"));
  assert.ok(!availableStrategies({ env, capabilities: codex, redo: true }).offered.includes("designer_programatico"));
  // Refação de peça feita pelo designer: a MESMA estratégia volta (com o código guardado); as outras novas, não.
  assert.ok(availableStrategies({ env, capabilities: codex, redo: true, redoStrategy: "designer_programatico" }).offered.includes("designer_programatico"));
  const noFree = availableStrategies({ env: {}, capabilities: codex, freeLayout: false });
  assert.deepEqual(noFree.offered, ["composicao_deterministica"]);
  assert.equal(pickStrategy(undefined, noFree.offered, { freeLayout: false }).id, "composicao_deterministica");
});

test("com escolha: o Diretor recebe prós e riscos (sem regra fixa) e o campo strategy restrito ao oferecido", () => {
  const offer = availableStrategies({ env: { VORIX_STRATEGY_DESIGNER: "on" }, capabilities: relay });
  const lines = strategyBriefLines(offer.offered).join("\n");
  assert.match(lines, /decisão sua, sem regra fixa/);
  for (const id of offer.offered) assert.ok(lines.includes(id), id);
  const schema = withStrategy(SCHEMA, offer.offered);
  assert.notEqual(schema, SCHEMA);
  assert.deepEqual(schema.properties.strategy.properties.id.enum, offer.offered);
  assert.ok(schema.required.includes("strategy"));
  assert.ok(!SCHEMA.properties.strategy, "o original não muda");
  assert.equal(pickStrategy({ strategy: { id: "designer_programatico", reason: "tipografia" } }, offer.offered).source, "diretor");
  const invalid = pickStrategy({ strategy: { id: "peca_completa_ia", reason: "x" } }, offer.offered);
  assert.equal(invalid.id, "composicao_ativos");
  assert.match(invalid.reason, /indisponível/);
});

test("pacote do designer é genérico: contrato, conceito, texto aprovado, fatos, memória e ativos — sem marca fixa", () => {
  const text = designPackage({ contractText: "PAUTA: Casamento sem planilha", concept: { name: "O sim organizado", idea: "a lista vira convite" }, layoutIntent: "título grande no topo", copy: { headline: "Seu casamento em um lugar", support: "", cta: "Link na bio" },
    identity: { colors: [{ name: "Rosa", hex: "#E8B4B8", role: "PRIMARY" }], toneOfVoice: "acolhedor" }, facts: ["Lista de convidados com confirmação"], memory: ["Motivo: texto pequeno"],
    inventory: { logos: [{ file: "logo-1.png", backgrounds: ["LIGHT"] }, { file: "logo-negativo.png", backgrounds: ["DARK"], derived: true }], captures: [{ file: "M1.png", label: "Painel", width: 1440, height: 900, devicePixelRatio: 2, reading: ["32 convidados"] }], products: [], generated: [], references: [{ file: "R1.jpg", label: "nota 8,5" }] } });
  for (const part of ["Casamento sem planilha", "O sim organizado", "Seu casamento em um lugar", "Lista de convidados", "Motivo: texto pequeno", "M1.png", "32 convidados", "logo-negativo.png", "R1.jpg", "#E8B4B8"]) assert.ok(text.includes(part), part);
  assert.ok(!/Vorix Works/.test(text), "nada de marca fixa da prova antiga");
  const prompt = designerPrompt({ pkgText: text, workdir: ".", render: "node render-local.mjs", look: "Abra out/arte-1.png com Read", fixes: ["[revisão] título: pequeno"], round: 2 });
  assert.match(prompt, /node render-local\.mjs/);
  assert.match(prompt, /CORREÇÃO OBRIGATÓRIA desta rodada 2/);
  assert.match(fullAdPrompt({ pkgText: text, brandName: "Rumo ao Altar", inventory: { captures: [], products: [], references: [] } }), /COMPLETO para Rumo ao Altar/);
});

test("kit preparado: fontes, logos, telas M1…, texto aprovado conferido no render e inventário", async () => {
  const dir = await mkdtemp(join(tmpdir(), "kit-"));
  try {
    const png = (await sharp({ create: { width: 40, height: 20, channels: 4, background: "#000000ff" } }).png().toBuffer()).toString("base64");
    const jpg = (await sharp({ create: { width: 80, height: 60, channels: 3, background: "#ffffff" } }).jpeg().toBuffer()).toString("base64");
    const inventory = await prepareDesignKit({ kit: join(dir, "kit"), brandName: "Marca", logos: [{ data: png, variant: "PRIMARY", backgrounds: [] }], captures: [{ id: "a1", key: "S1", label: "Painel", data: jpg, width: 80, height: 60, devicePixelRatio: 2 }], copy: { headline: "Título", support: "", cta: "Link na bio" } });
    assert.equal(inventory.logos[0].file, "logo-1.png");
    assert.equal(inventory.captures[0].file, "M1.jpg");
    assert.ok(existsSync(join(dir, "kit", "render-art.mjs")) && existsSync(join(dir, "kit", "src", "index.tsx")));
    const brief = JSON.parse(await readFile(join(dir, "kit", "src", "brief.json"), "utf8"));
    assert.deepEqual(brief.screens[0].mustInclude, { headline: "Título", cta: "Link na bio" });
    assert.deepEqual(JSON.parse(await readFile(join(dir, "kit", "src", "texto.json"), "utf8")), { headline: "Título", support: "", cta: "Link na bio" });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("retorno do designer: só código e imagens do kit — raiz de medição, briefing, executáveis e caminhos fora ficam de fora", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ret-"));
  try {
    const from = join(dir, "retorno"), kit = join(dir, "kit");
    await mkdir(join(from, "src", "art"), { recursive: true });
    await mkdir(join(from, "public", "fonts"), { recursive: true });
    await mkdir(join(kit, "src"), { recursive: true });
    await writeFile(join(from, "src", "art", "Art.tsx"), "export const Art = () => null;");
    await writeFile(join(from, "src", "texto.json"), "{}");
    await writeFile(join(from, "src", "index.tsx"), "// trocado");
    await writeFile(join(from, "src", "brief.json"), "{}");
    await writeFile(join(from, "public", "recorte.png"), await sharp({ create: { width: 4, height: 4, channels: 3, background: "#fff" } }).png().toBuffer());
    await writeFile(join(from, "public", "fonts", "a.ttf"), "x");
    await writeFile(join(from, "render.mjs"), "x");
    await writeFile(join(from, "public", "script.sh"), "x");
    // 07/12/2026: o texto aprovado (texto.json) também não vem mais do retorno — vale sempre o do Diretor.
    const { adopted, rejected } = await adoptReturn(from, kit);
    assert.deepEqual(adopted.sort(), ["public/recorte.png", "src/art/Art.tsx"]);
    assert.deepEqual(rejected.map((item) => item.file).sort(), ["public/script.sh", "src/brief.json", "src/index.tsx", "src/texto.json"]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("evidência do designer vem da MEDIÇÃO do render: tela real (escala), logo e problemas de texto", () => {
  const checks = { screens: [{ problems: ["texto a menos de 40px da borda ou fora do quadro: \"Título\"", "textos sobrepostos: \"a\" × \"b\""] }],
    probes: [{ texts: [{ text: "Título", box: { x: 30, y: 60, w: 500, h: 90 }, fontSize: 88, family: "Fraunces" }],
      images: [{ src: "M1.png", box: { x: 100, y: 400, w: 720, h: 450 }, natural: { w: 1440, h: 900 }, upscale: 0.5 }, { src: "logo-1.png", box: { x: 800, y: 1200, w: 200, h: 60 }, natural: { w: 400, h: 120 }, upscale: 0.5 }] }] };
  const inventory = { logos: [{ file: "logo-1.png" }], captures: [{ file: "M1.png", id: "asset-1", key: "S1", width: 1440, height: 900, devicePixelRatio: 2, feature: "convidados" }], products: [] };
  const evidence = designEvidence(checks, inventory);
  assert.deepEqual(evidence.screens[0].rect, { x: 100, y: 400, w: 720, h: 450 });
  assert.equal(evidence.screens[0].scale, 0.5);
  assert.equal(evidence.screens[0].captureId, "asset-1");
  assert.equal(evidence.logo.ok, true);
  assert.equal(evidence.text.marginOk, false);
  assert.equal(evidence.text.issues.length, 1);
  const noLogo = designEvidence({ screens: [{ problems: ["logo oficial ausente"] }], probes: [{ texts: [], images: [] }] }, inventory);
  assert.equal(noLogo.logo.ok, false);
});

test("peça completa: enquadra onde o gerador pediu, cola a tela real declarada e aplica o logo; evidência pela colagem medida", () => {
  const inventory = { logos: [{ file: "logo-1.png", backgrounds: ["LIGHT"] }, { file: "logo-negativo.png", backgrounds: ["DARK"] }], captures: [{ file: "M1.png", id: "asset-1", key: "S1", devicePixelRatio: 2 }] };
  const answer = { frame_offset: 1.4, logo_corner: "top_right", screen_insert: { use: true, material: "M1.png", crop: { x: 0, y: 0, w: 1, h: 0.6 }, box: { x: 0.2, y: 0.5, w: 0.6, h: 0.3 }, radius: 18 } };
  const { ops, capture } = fullAdOps({ raw: "r/bruta.png", answer, inventory, kitPublic: "kit/public", out: "r" });
  assert.deepEqual(ops.map((op) => op.op), ["fit45", "paste", "logo"]);
  assert.equal(ops[0].offset, 1, "fração limitada a 0..1");
  assert.equal(ops[1].src, join("kit/public", "M1.png"));
  assert.equal(ops[2].logos.length, 2);
  const evidence = fullAdEvidence([{}, { box: { left: 216, top: 675, width: 648, height: 405 }, crop: { left: 0, top: 0, width: 1440, height: 540 } }, { variant: "kit/public/logo-1.png", lum: 0.8, box: { x: 796, y: 54, w: 230, h: 70 } }], capture);
  assert.equal(evidence.screens[0].captureId, "asset-1");
  assert.equal(evidence.screens[0].scale, 0.75);
  assert.equal(evidence.logo.ok, true);
  const noScreen = fullAdOps({ raw: "r/b.png", answer: { ...answer, screen_insert: { ...answer.screen_insert, use: false } }, inventory, kitPublic: "kit/public", out: "r" });
  assert.deepEqual(noScreen.ops.map((op) => op.op), ["fit45", "logo"]);
});

test("texto desenhado pelo gerador conferido por OCR; o designer não troca o texto aprovado", () => {
  const approved = { headline: "Seu casamento organizado", support: "", cta: "Link na bio" };
  assert.deepEqual(ocrTextGaps(approved, "SEU CASAMENTO ORGANIZADO link na bio"), []);
  const gaps = ocrTextGaps(approved, "Seu casamenlo organizdo Link na bio");
  assert.equal(gaps[0].field, "headline");
  assert.ok(keptApprovedText(approved, { headline: "SEU CASAMENTO ORGANIZADO", cta: "Link na bio" }));
  assert.ok(!keptApprovedText(approved, { headline: "Seu casamento perfeito", cta: "Link na bio" }));
});

test("Quality Gate da arte pronta: mesmo veredito do compositor — tela real medida, logo, texto, revisão e SHA da imagem", async () => {
  const shapes = `<rect x="120" y="420" width="840" height="520" fill="#ffffff"/>${Array.from({ length: 24 }, (_, k) => `<rect x="${150 + (k % 4) * 200}" y="${450 + Math.floor(k / 4) * 80}" width="160" height="14" fill="#333"/>`).join("")}`;
  const art = (await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350"><rect width="100%" height="100%" fill="#7E3B45"/>${shapes}</svg>`)).png().toBuffer()).toString("base64");
  const spec = { mode: "software", subject: { kind: "feature", key: "convidados" }, requiredReferences: [{ id: "asset-1", role: "software_capture" }], blockers: [] };
  const finishedArt = { image: art, operation: "deterministic_composite", archetype: "designer_programatico", screens: [{ captureId: "asset-1", rect: { x: 120, y: 420, w: 840, h: 520 }, scale: 0.6, devicePixelRatio: 2, feature: "convidados" }], logo: { ok: true }, text: { marginOk: true, issues: [] } };
  const approved = await renderArt({ finishedArt, fidelity: { spec, transmittedReferenceIds: ["asset-1"], sceneReviewRequired: true, sceneReview: { verdict: "approve" } }, history: [], profile: { identity: { colors: [] } } });
  assert.equal(approved.gate.approved, true, JSON.stringify(approved.gate.failures));
  const jpeg = Buffer.from(approved.image, "base64");
  const meta = await sharp(jpeg).metadata();
  assert.deepEqual([meta.width, meta.height, meta.format], [1080, 1350, "jpeg"]);
  const { createHash } = await import("node:crypto");
  assert.equal(approved.gate.imageSha256, createHash("sha256").update(jpeg).digest("hex"));
  assert.ok(approved.evidence.screen.renderedTextPx >= 12, "13 px × 2 × 0,6");
  // Logo ausente, texto fora da margem, tela pequena demais e revisão reprovada: cada um reprova, como no compositor.
  const rejected = await renderArt({ finishedArt: { ...finishedArt, screens: [{ ...finishedArt.screens[0], scale: 0.3, devicePixelRatio: 1 }], logo: { ok: false }, text: { marginOk: false, issues: [] } },
    fidelity: { spec, transmittedReferenceIds: ["asset-1"], sceneReviewRequired: true, sceneReview: { verdict: "reject", findings: [{ code: "VISUAL_DIRECTION_MISMATCH", message: "x" }] } }, history: [], profile: { identity: { colors: [] } } });
  const codes = rejected.gate.failures.map((item) => item.code);
  for (const code of ["LOGO", "MARGIN", "UI_ILLEGIBLE", "VISUAL_DIRECTION_MISMATCH"]) assert.ok(codes.includes(code), `${code} em ${codes}`);
  // Peça de software SEM tela real: UI_MISSING (a estratégia não pula o obrigatório).
  const noScreen = await renderArt({ finishedArt: { ...finishedArt, screens: [] }, fidelity: { spec, transmittedReferenceIds: [] }, history: [], profile: { identity: { colors: [] } } });
  assert.ok(noScreen.gate.failures.some((item) => item.code === "UI_MISSING"));
});

test("catálogo: toda estratégia nova tem chave própria (desligada por padrão) e capacidade declarada", () => {
  for (const [id, item] of Object.entries(STRATEGIES)) {
    if (!usesOwnProduction(id)) continue;
    assert.match(item.flag, /^VORIX_STRATEGY_/);
    assert.ok(item.needs.length, id);
  }
});
