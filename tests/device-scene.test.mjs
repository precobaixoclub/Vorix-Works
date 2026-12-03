import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";

const svg = (body, w = 1080, h = 1350) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`);
// Cena "gerada pela IA": fundo escuro, aparelho em perspectiva com a tela verde chroma e uma xícara cobrindo um canto.
const QUAD = [{ x: 300, y: 420 }, { x: 820, y: 470 }, { x: 800, y: 860 }, { x: 290, y: 830 }];
const scene = async (occluder = true, color = "#00FF00") => sharp(svg(`<rect width="1080" height="1350" fill="#1c1d24"/>
  <polygon points="${QUAD.map((p) => `${p.x - 14},${p.y - 14}`).join(" ")}" fill="#0b0b0f"/>
  <polygon points="${QUAD.map((p) => `${p.x},${p.y}`).join(" ")}" fill="${color}"/>
  ${occluder ? `<circle cx="790" cy="850" r="60" fill="#8a5a3c"/>` : ""}`)).png().toBuffer();
// Captura "real": página clara com faixas escuras (texto) — fácil de reconhecer na arte.
const capture = async () => sharp(svg(`<rect width="1600" height="1000" fill="#ffffff"/>${Array.from({ length: 30 }, (_, i) => `<rect x="80" y="${60 + i * 30}" width="${600 + (i % 5) * 150}" height="12" fill="#222"/>`).join("")}`, 1600, 1000)).png().toBuffer();

test("aparelho da cena: detecta a tela chroma em perspectiva e encaixa a captura real só onde era verde (oclusão preservada)", async () => {
  const { composeIntoDevice, detectKeyedScreen } = await import("../dist/infrastructure/media/creative/device-screen.js");
  const base = await scene();
  const raw = await sharp(base).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const found = detectKeyedScreen({ data: raw.data, width: raw.info.width, height: raw.info.height });
  assert.ok(found, "tela encontrada");
  for (const [i, p] of found.quad.entries()) assert.ok(Math.hypot(p.x - QUAD[i].x, p.y - QUAD[i].y) < 40, `canto ${i} perto do esperado (${JSON.stringify(p)})`);
  assert.ok(found.perspective > 1 && found.perspective < 1.5 && found.convex);
  const placed = await composeIntoDevice(base, { id: "cap", data: await capture(), devicePixelRatio: 2 }, { kind: "laptop" });
  const out = await sharp(placed.image).raw().toBuffer({ resolveWithObject: true });
  const px = (x, y) => { const i = (y * out.info.width + x) * out.info.channels; return [out.data[i], out.data[i + 1], out.data[i + 2]]; };
  const [r, g, b] = px(520, 640);
  assert.ok(!(g > 150 && g - Math.max(r, b) > 60), "dentro da tela não sobra verde");
  assert.deepEqual(px(790, 850), [0x8a, 0x5a, 0x3c], "a xícara na frente da tela continua na frente");
  const d = placed.evidence.device;
  assert.ok(d.occludedRatio > 0.005 && d.occludedRatio < 0.2, `oclusão medida (${d.occludedRatio})`);
  assert.ok(d.residualKeyRatio < 0.012, `sem verde fora da captura (${d.residualKeyRatio})`);
  assert.ok(placed.evidence.renderedTextPx > 0 && placed.evidence.captureId === "cap");
});

test("aparelho da cena: sem tela verde utilizável → QUALITY_DEVICE (o pipeline gera de novo ou troca de composição)", async () => {
  const { composeIntoDevice } = await import("../dist/infrastructure/media/creative/device-screen.js");
  await assert.rejects(composeIntoDevice(await scene(false, "#2a2a2a"), { id: "c", data: await capture() }, { kind: "phone" }), /QUALITY_DEVICE/);
});

test("região da captura no formato da tela: parte do pedido do Diretor e corta para a proporção do aparelho", async () => {
  const { regionForScreen } = await import("../dist/infrastructure/media/creative/device-screen.js");
  const r = regionForScreen({ width: 2560, height: 1600 }, 16 / 10, { x: 200, y: 900, w: 1400, h: 700 });
  assert.ok(Math.abs(r.w / r.h - 1.6) < 0.01 && r.y === 900 && r.x >= 0 && r.x + r.w <= 2560);
  const phone = regionForScreen({ width: 780, height: 1688 }, 0.46);
  assert.ok(Math.abs(phone.w / phone.h - 0.46) < 0.01 && phone.y === 0, "tela de celular: a partir do topo");
});

test("Quality Gate do aparelho: perspectiva extrema, tela coberta e verde sobrando reprovam; encaixe bom aprova", async () => {
  const { evaluateFidelityGate } = await import("../dist/application/creative-engine/creative-fidelity-gate.js");
  const spec = { mode: "software", subject: { kind: "feature", key: "x" }, requiredReferences: [{ id: "cap", role: "software_capture" }], blockers: [] };
  const evidence = (device) => ({ operation: "ai_device_composite", transmittedReferenceIds: ["cap"], screen: { composited: true, captureId: "cap", luminanceStd: 0.3, edgeDensity: 0.2, renderedTextPx: 12, captureFeature: "x", device } });
  const good = { kind: "laptop", fill: 0.95, areaRatio: 0.18, aspectError: 0.02, perspective: 1.2, convex: true, occludedRatio: 0.03, residualKeyRatio: 0.001 };
  assert.equal(evaluateFidelityGate(spec, evidence(good)).approved, true);
  const codes = (d) => evaluateFidelityGate(spec, evidence({ ...good, ...d })).failures.map((f) => f.code);
  assert.ok(codes({ perspective: 3.1 }).includes("DEVICE_PERSPECTIVE"));
  assert.ok(codes({ occludedRatio: 0.45 }).includes("DEVICE_OCCLUSION"));
  assert.ok(codes({ residualKeyRatio: 0.05 }).includes("DEVICE_INTEGRATION"));
  assert.ok(codes({ areaRatio: 0.01 }).includes("UI_ILLEGIBLE"));
});

test("correção direcionada do aparelho: nova geração com instrução específica (não abandona a cena de cara)", async () => {
  const { planRevision } = await import("../dist/application/creative-engine/targeted-revision.js");
  const plan = planRevision({ failures: [{ code: "DEVICE_PERSPECTIVE", message: "x" }], operation: "ai_device_composite", attempt: 1, maxAttempts: 3, spentUsd: 0, budgetUsd: 0, aiAttemptCostUsd: 0 });
  assert.equal(plan.action, "regenerate_scene_with_correction");
  assert.match(plan.correction, /mais de frente/);
});

test("formato do aparelho só pelo Diretor: a escolha automática nunca o usa; toda tela de software com IA tem a variante pronta", async () => {
  const { chooseComposition, COMPOSITION_ARCHETYPES } = await import("../dist/application/creative-engine/creative-spec.js");
  assert.ok(COMPOSITION_ARCHETYPES.find((a) => a.id === "device_scene")?.directorOnly);
  const { planEditorialCreative } = await import("../dist/application/creative-engine/plan-editorial-creative.js");
  const plan = planEditorialCreative({ workspaceId: "w", brandName: "Qualquer SaaS", businessKind: "software", softwareFeatures: [{ key: "painel", label: "Painel", keywords: ["painel"] }], ideaReferences: [], history: [], allowAi: true,
    libraryCaptures: [{ id: "p", source: "brand_library", materialType: "screenshot_site", name: "Painel", tags: ["feature:painel"] }], idea: { id: "i", format: "single_image", title: "O painel que organiza tudo", keyMessage: "Veja o painel." } });
  assert.notEqual(plan.screens[0].spec.composition.archetype, "device_scene");
  assert.equal(plan.screens[0].device.spec.composition.archetype, "device_scene");
  assert.match(plan.screens[0].device.instruction, /verde chroma puro \(#00FF00\)/);
  assert.doesNotMatch(plan.screens[0].device.instruction, /Não desenhe celulares, notebooks/);
  assert.equal(typeof chooseComposition, "function");
});

test("Diretor: decide encenação e narrativa; tela inexistente não vira aparelho; carrossel com um item por slide", async () => {
  const { sanitizeStaging, creativeDirectionSchema, briefFromIdea, screenUsageFrom } = await import("../dist/application/creative-engine/creative-director.js");
  assert.ok(creativeDirectionSchema.required.includes("staging"));
  const screens = [{ key: "S1", id: "asset-1" }, { key: "S2", id: "asset-2" }];
  const single = sanitizeStaging({ screenUse: "device", device: "phone", screenId: "s2", region: { x: 0.1, y: 0.2, w: 0.5, h: 2 }, framing: "na mão, na rua", reason: "r", slides: [] }, { screens, slides: 1 });
  assert.equal(single.screenUse, "device"); assert.equal(single.device, "phone"); assert.equal(single.screenId, "asset-2");
  assert.ok(single.region.h <= 0.8 + 1e-9, "região recortada a 0..1");
  assert.equal(sanitizeStaging({ screenUse: "device", device: "laptop", screenId: "S9", region: { x: 0, y: 0, w: 0, h: 0 }, framing: "", reason: "", slides: [] }, { screens, slides: 1 }).screenUse, "none", "tela que não existe nunca vira aparelho");
  const slides = [{ role: "gancho", scene: "a", screenUse: "none", device: "none", screenId: "", region: { x: 0, y: 0, w: 0, h: 0 }, framing: "" }, { role: "prova", scene: "b", screenUse: "device", device: "monitor", screenId: "S1", region: { x: 0, y: 0, w: 0, h: 0 }, framing: "" }];
  const carousel = sanitizeStaging({ screenUse: "window", device: "none", screenId: "S1", region: { x: 0, y: 0, w: 0, h: 0 }, framing: "", reason: "", slides }, { screens, slides: 2 });
  assert.deepEqual(carousel.slides.map((s) => [s.role, s.screenUse, s.device]), [["gancho", "none", undefined], ["prova", "device", "monitor"]]);
  assert.equal(sanitizeStaging({ screenUse: "window", slides }, { screens, slides: 3 }).slides.length, 0, "contagem errada: segue o plano do motor");
  const brief = briefFromIdea({ medium: "carousel", brand: { name: "X" }, idea: { title: "t" }, instructions: [], inventory: { have: [], produceLocally: [], imageEngine: [], unavailable: [], footage: 0 },
    screens: [{ key: "S1", label: "Painel", form: "desktop" }], screenUsage: { pieces: 6, device: 4, window: 2, none: 0 }, slides: ["Capa", "Prova"] });
  assert.match(brief.prompt, /ENCENAÇÃO DA TELA/); assert.match(brief.prompt, /NARRATIVA COMERCIAL/); assert.match(brief.prompt, /4 mostraram a tela num aparelho/);
  assert.deepEqual(screenUsageFrom([{ direction: { staging: { screenUse: "device", slides: [] } } }, { archetypes: ["software_scene"] }, { archetypes: ["concept_scene"] }]), { pieces: 3, device: 1, window: 1, none: 1 });
});

test("revisão de agência: nota abaixo de 6 (ou média abaixo de 7) reprova com o critério nomeado", async () => {
  const { sceneReviewFromVerdict, lowScores } = await import("../scripts/editorial/creative-pipeline.mjs");
  const ok = { integracao: 9, perspectiva: 9, legibilidade: 8, fidelidade: 9, hierarquia: 8, marca: 9, comercial: 8, formato: 9 };
  assert.equal(sceneReviewFromVerdict({ paletteMatches: true, directionMatches: true, findings: [], verdict: "approve", scores: ok }).verdict, "approve");
  const bad = sceneReviewFromVerdict({ paletteMatches: true, directionMatches: true, findings: [], verdict: "approve", scores: { ...ok, integracao: 4 } });
  assert.equal(bad.verdict, "reject"); assert.equal(bad.findings[0].code, "QUALITY_SCORE_LOW"); assert.match(bad.findings[0].message, /integração da tela no aparelho \(4\/10\)/);
  assert.equal(lowScores({ ...ok, comercial: 6, hierarquia: 6, legibilidade: 6, marca: 6, formato: 6, fidelidade: 6 }).length > 0, true, "média abaixo de 7");
});

test("vídeo (reuso): a mesma perspectiva em CSS matrix3d leva os cantos da gravação aos cantos do aparelho", async () => {
  const { quadToCssMatrix3d, applyHomography, homography } = await import("../dist/infrastructure/media/creative/perspective-warp.js");
  const quad = [{ x: 100, y: 50 }, { x: 900, y: 120 }, { x: 880, y: 700 }, { x: 90, y: 640 }];
  const m = quadToCssMatrix3d(quad, 1080, 1920).match(/matrix3d\((.*)\)/)[1].split(",").map(Number);
  const map = (x, y) => { const w = m[3] * x + m[7] * y + m[15]; return { x: (m[0] * x + m[4] * y + m[12]) / w, y: (m[1] * x + m[5] * y + m[13]) / w }; };
  for (const [i, [x, y]] of [[0, 0], [1080, 0], [1080, 1920], [0, 1920]].entries()) { const p = map(x, y); assert.ok(Math.hypot(p.x - quad[i].x, p.y - quad[i].y) < 0.01); }
  assert.equal(typeof applyHomography, "function"); assert.equal(typeof homography, "function");
});

test("fotos da pesquisa e imagens geradas para o vídeo usam chave que a trava de dono reconhece (3 níveis)", async () => {
  const { readFile } = await import("node:fs/promises");
  const { classifyObjectKeyOwner } = await import("../dist/shared/utils/object-url-signing.js");
  const src = await readFile(new URL("../scripts/editorial/codex-social-backend.mjs", import.meta.url), "utf8");
  // 03/12/2026: "Material fora do workspace" — a chave com subpasta (…/video-web/arquivo) era recusada pela própria trava.
  assert.match(src, /assets\/\$\{tenantId\}\/\$\{workspaceId\}\/video-web-/);
  assert.match(src, /assets\/\$\{tenantId\}\/\$\{workspaceId\}\/video-gen-/);
  for (const key of ["assets/tenant-x/workspace-y/video-web-edi-1-abc.jpg", "assets/tenant-x/workspace-y/video-gen-edi-1-abc.png"]) assert.equal(classifyObjectKeyOwner(key)?.workspaceId, "workspace-y");
});

test("chamada repetida no texto de apoio sai da arte (a refação do PBC mostrava 'Confira no link da bio' duas vezes)", async () => {
  const { withoutRepeatedCta } = await import("../scripts/editorial/creative-pipeline.mjs");
  assert.equal(withoutRepeatedCta({ headline: "h", body: "Confira no link da bio.", cta: "Confira no link da bio" }).body, undefined);
  assert.equal(withoutRepeatedCta({ headline: "h", body: "Três referências bastam.", cta: "Confira no link da bio" }).body, "Três referências bastam.");
});
