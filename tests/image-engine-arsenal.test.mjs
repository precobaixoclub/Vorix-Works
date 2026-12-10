import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { palettePlan, palettePlanLines, COMPOSITION_ARCHETYPES } from "../dist/application/creative-engine/creative-spec.js";
import { classifyVisualIntent } from "../dist/application/creative-engine/visual-intent.js";
import { briefFromIdea, materialInventory } from "../dist/application/creative-engine/creative-director.js";
import { produceScreen } from "../scripts/editorial/creative-pipeline.mjs";

// Motor de IMAGEM (02/12/2026): por que Rumo ao Altar, Preço Baixo Club e CMKV eram barrados no Quality Gate.
// O juiz fica como está (paleta, logo e tela não repetida são o mínimo); quem melhora é a produção.

// Paletas e notas CONFIGURADAS das marcas (Perfil da Marca), como estão no banco.
const RA = { colors: [{ hex: "#7E3B45", name: "Rosewood", role: "PRIMARY" }, { hex: "#C98A6A", name: "Rosé-dourado", role: "SECONDARY" }, { hex: "#E9CAC9", name: "Blush", role: "SECONDARY" },
  { hex: "#F7EBE3", name: "Creme quente", role: "SECONDARY" }, { hex: "#FFFFFF", name: "Branco", role: "SECONDARY" }, { hex: "#C7A06E", name: "Dourado suave", role: "ACCENT" }, { hex: "#6B5048", name: "Taupe quente", role: "NEUTRAL" }],
  notes: "Estética de convite / editorial de casamento. Paleta quente: creme/blush, rosé-dourado e rosewood; fundo sempre claro (nunca escuro)." };
const PBC = { colors: [{ hex: "#080E23", name: "Preto azulado (fundo)", role: "PRIMARY" }, { hex: "#0C100C", name: "Carvão esverdeado", role: "SECONDARY" }, { hex: "#00E86F", name: "Verde neon (marca)", role: "SECONDARY" },
  { hex: "#A8E82B", name: "Verde-limão (destaque)", role: "ACCENT" }, { hex: "#FFC928", name: "Amarelo-dourado", role: "SECONDARY" }, { hex: "#FFFFFF", name: "Branco", role: "SECONDARY" }, { hex: "#063B2C", name: "Verde escuro auxiliar", role: "SECONDARY" }],
  notes: "Fundo sempre preto ou azul-marinho muito escuro; verde neon e verde-limão como destaque, branco e amarelo/dourado como apoio." };
const CMKV = { colors: [{ hex: "#0A0A0A", name: "Preto principal", role: "PRIMARY" }, { hex: "#C9A227", name: "Dourado CMKV", role: "ACCENT" }, { hex: "#FFFFFF", name: "Branco", role: "NEUTRAL" },
  { hex: "#F5F2EB", name: "Off-white", role: "SECONDARY" }, { hex: "#333333", name: "Cinza grafite", role: "SECONDARY" }], notes: "Manter a identidade preta e dourada, sem limitar as cores das roupas." };
const VORIX = { colors: [{ hex: "#9333EA", name: "Roxo Vorix", role: "PRIMARY" }, { hex: "#B990FC", name: "Lavanda (glow/destaque)", role: "ACCENT" }, { hex: "#0B0F19", name: "Preto tecnológico", role: "SECONDARY" },
  { hex: "#FFFFFF", name: "Branco", role: "SECONDARY" }, { hex: "#1F2937", name: "Grafite (card)", role: "SECONDARY" }, { hex: "#E5E7EB", name: "Cinza claro", role: "SECONDARY" }],
  notes: "Utilizando roxo como cor de destaque, combinado com preto, branco e tons de cinza." };
const names = (colors) => colors.map((c) => c.name);

test("plano de cores: a paleta configurada + as notas viram fundo dominante, cor principal, apoio e destaque", () => {
  const ra = palettePlan(RA);
  assert.equal(ra.surface, "light", "Rumo ao Altar: 'fundo sempre claro (nunca escuro)'");
  assert.deepEqual(names(ra.dominant), ["Blush", "Creme quente", "Branco"]);
  assert.equal(ra.primary.name, "Rosewood", "o vinho é a cor principal, mas não o fundo");
  assert.deepEqual(names(ra.accent), ["Dourado suave"]);
  const raText = palettePlanLines(ra).join("\n");
  assert.match(raText, /fundo CLARO, nunca escuro/);
  assert.match(raText, /Cor principal da marca: Rosewood #7E3B45/);

  const pbc = palettePlan(PBC);
  assert.equal(pbc.surface, "dark");
  assert.deepEqual(names(pbc.dominant), ["Preto azulado (fundo)", "Carvão esverdeado", "Verde escuro auxiliar"]);
  assert.equal(pbc.primary, undefined, "a principal do PBC já é o próprio fundo");
  assert.deepEqual(names(pbc.accent), ["Verde-limão (destaque)"]);

  const cmkv = palettePlan(CMKV);
  assert.equal(cmkv.surface, "dark", "CMKV: 'identidade preta e dourada' — o off-white não pode dominar (reprovação de 26/11)");
  assert.deepEqual(names(cmkv.dominant), ["Preto principal", "Cinza grafite"]);

  const vorix = palettePlan(VORIX);
  assert.equal(vorix.surface, "free");
  assert.equal(vorix.primary.name, "Roxo Vorix");
  assert.deepEqual(names(vorix.accent), ["Lavanda (glow/destaque)"], "a lavanda é destaque — nunca supera o roxo (reprovação de 26/11)");
  assert.match(palettePlanLines(vorix).join("\n"), /nunca some nem é superada pelo destaque/);
  assert.equal(palettePlan({ colors: [] }), undefined);
});

test("Diretor Criativo recebe o plano de cores: os 3 conceitos nascem dentro da paleta", () => {
  const brief = briefFromIdea({
    medium: "image", brand: { name: "Rumo ao Altar", palette: palettePlanLines(palettePlan(RA)) },
    idea: { title: "Começar é grátis", keyMessage: "COMEÇAR É GRÁTIS." }, instructions: [],
    inventory: materialInventory({ medium: "image", productPhotos: 0, screens: 1, logo: true, references: 0 }),
  });
  assert.match(brief.prompt, /PLANO DE CORES DA MARCA/);
  assert.match(brief.prompt, /fundo CLARO, nunca escuro/);
  assert.match(brief.prompt, /Os 3 conceitos seguem este plano de cores/);
});

// Funcionalidades das marcas (mesmas chaves de scripts/editorial/codex-social-backend.mjs e das capturas da Biblioteca).
const RA_FEATURES = [
  { key: "site_capa", label: "Capa do site do casal", keywords: ["capa", "nomes", "nome de voces", "contagem regressiva", "contador", "previa do site", "site de voces"] },
  { key: "presentes", label: "Lista de presentes com Pix", keywords: ["presente", "lista de presentes", "pix"] },
  { key: "planos", label: "Planos e ativação", keywords: ["plano", "planos", "mensalidade", "pagamento unico", "ativacao", "ativar", "essencial", "premium", "master"] },
];
// Bloco fixo que os prompts do lote do Rumo ao Altar repetem em TODA pauta.
const RA_BOILERPLATE = "CONCEITO ESPECÍFICO: ... MARCA: usar capturas reais da plataforma. Respeitar recursos por plano: Essencial (site); Premium (site, RSVP, presentes); Master (fotos QR, telão, check-in e mesas).";

test("intenção pela pauta, não pelo bloco fixo do prompt: 'CONCEITO' no prompt não torna tudo conceitual", () => {
  const capa = classifyVisualIntent({ businessKind: "software", softwareFeatures: RA_FEATURES, references: [], idea: {
    title: "Seu nome no topo. O resto é história.", keyMessage: "Você já viu o nome de vocês assim?", concept: "Transformação dos nomes digitados para a capa real do site.", creativePrompt: RA_BOILERPLATE } });
  assert.equal(capa.mode, "software");
  assert.equal(capa.feature.feature.key, "site_capa", "a capa — não 'presentes', que só aparece no bloco fixo");

  const planos = classifyVisualIntent({ businessKind: "software", softwareFeatures: RA_FEATURES, references: [], idea: {
    title: "Pagamento único. Nada de mensalidade.", keyMessage: "SEM MENSALIDADE.", creativePrompt: RA_BOILERPLATE } });
  assert.equal(planos.feature.feature.key, "planos");

  const emocional = classifyVisualIntent({ businessKind: "software", softwareFeatures: RA_FEATURES, references: [], idea: {
    title: "O 'sim' merece continuação", keyMessage: "O SIM merece continuação.", concept: "Anel sobre papel de votos.", creativePrompt: RA_BOILERPLATE } });
  assert.equal(emocional.mode, "conceptual", "pauta emocional segue conceitual: o bloco fixo não inventa funcionalidade");
  assert.equal(emocional.feature, undefined);

  const institucional = classifyVisualIntent({ businessKind: "software", softwareFeatures: RA_FEATURES, references: [], idea: { title: "Manifesto da marca", keyMessage: "Nossos valores", creativePrompt: "mostre a capa" } });
  assert.equal(institucional.mode, "conceptual", "pedido institucional da PRÓPRIA pauta continua valendo");
});

const ARCHETYPES = Object.fromEntries(COMPOSITION_ARCHETYPES.map((item) => [item.id, { operation: item.operation, mode: item.mode }]));
const gate = (approved, failures = []) => ({ approved, failures, imageSha256: "x" });

test("contraste do texto: a MESMA arte volta ao renderizador com véu reforçado — sem gerar outra imagem", async () => {
  const renders = [];
  let generated = 0;
  const planned = { spec: { mode: "conceptual", composition: { archetype: "concept_scene", alternatives: ["concept_closeup"] }, subject: {}, requiredReferences: [], blockers: [] }, screen: { headline: "h" }, transmitted: [], instruction: "i" };
  const result = await produceScreen({
    planned, brand: {}, assets: {}, history: [], archetypes: ARCHETYPES, maxAttempts: 3,
    generateAi: async () => { generated += 1; return { base: "BASE", layout: "top", logoPlacement: "bottom_right", protectedAreas: [] }; },
    render: async (request) => {
      renders.push(request);
      if (!request.strongVeil) return { image: "a", gate: gate(false, [{ code: "TEXT_ILLEGIBLE", message: "Contraste do texto 2.07:1 (mínimo 4,5:1)." }]), revision: { action: "recompose_text", reason: "texto" } };
      return { image: "b", gate: gate(true), fingerprint: {}, quality: {} };
    },
  });
  assert.equal(result.ok, true);
  assert.equal(generated, 1, "a cena aprovada não é gerada de novo");
  assert.equal(renders[1].strongVeil, true);
  assert.equal(renders[1].base, "BASE");
});

test("contraste lançado pelo renderizador (QUALITY_CONTRAST): também recompõe com véu reforçado", async () => {
  const renders = [];
  const planned = { spec: { mode: "physical_product", presentation: "fashion_campaign", composition: { archetype: "product_editorial", alternatives: ["fashion_poster"] }, subject: {}, requiredReferences: [], blockers: [] },
    screen: { headline: "h" }, transmitted: [{ id: "p", role: "product_photo" }], instruction: "i" };
  const result = await produceScreen({
    planned, brand: {}, assets: { p: { data: "FOTO" } }, history: [], archetypes: ARCHETYPES, maxAttempts: 3,
    render: async (request) => {
      renders.push(request);
      if (!request.strongVeil) throw new Error("QUALITY_CONTRAST: texto da pauta abaixo de 4,5:1");
      return { image: "b", gate: gate(true), fingerprint: {}, quality: {} };
    },
  });
  assert.equal(result.ok, true);
  assert.equal(renders[1].composition.archetype, "product_editorial", "mesma composição, só o véu muda");
});

test("carrossel do mesmo produto com tela quase idêntica: troca para composição que muda o enquadramento", async () => {
  const tried = [];
  const planned = { spec: { mode: "physical_product", presentation: "fashion_campaign", composition: { archetype: "fashion_poster", alternatives: ["product_scene"] }, subject: {}, requiredReferences: [], blockers: [] },
    screen: { headline: "Gola" }, transmitted: [{ id: "p", role: "product_photo" }], instruction: "i" };
  const result = await produceScreen({
    planned, brand: {}, assets: { p: { data: "FOTO" } }, history: [], archetypes: ARCHETYPES, maxAttempts: 3, seriesKey: "ideia:x",
    render: async (request) => {
      tried.push(request.composition.archetype);
      if (request.composition.archetype === "fashion_poster") return { image: "a", gate: gate(false, [{ code: "REPETITION", message: "Tela praticamente igual a outra da mesma série (distância 4/64)." }]), revision: { action: "switch_archetype", reason: "rep" } };
      return { image: "b", gate: gate(true), fingerprint: {}, quality: {} };
    },
  });
  assert.equal(result.ok, true);
  assert.deepEqual(tried, ["fashion_poster", "print_detail"], "zoom na estampa — não outra foto inteira (product_scene)");
});

test("renderizador: véu reforçado leva o texto ao contraste mínimo sobre foto movimentada", async () => {
  const { renderArt } = await import("../scripts/editorial/codex-social-render.mjs");
  const svg = (body, w, h) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`)).png().toBuffer();
  // Cena "ruidosa": listras de alto contraste na área de texto.
  const stripes = Array.from({ length: 60 }, (_, i) => `<rect x="0" y="${i * 23}" width="1080" height="11" fill="${i % 2 ? "#FFFFFF" : "#000000"}"/>`).join("");
  const base = (await svg(`<rect width="100%" height="100%" fill="#777"/>${stripes}`, 1080, 1350)).toString("base64");
  const logo = (await svg(`<rect x="20" y="40" width="460" height="120" rx="16" fill="#111"/>`, 500, 200)).toString("base64");
  const profile = { identity: { colors: [{ name: "Preto", hex: "#0A0A0A", role: "PRIMARY" }, { name: "Dourado", hex: "#C9A227", role: "ACCENT" }], typography: { family: "SANS" } } };
  const common = { profile, logos: [{ data: logo, variant: "PRIMARY", backgrounds: ["LIGHT", "DARK"] }], headline: "Texto sobre listras", body: "", cta: "", base, layout: "top", logoPlacement: "bottom_right", protectedAreas: [] };
  const normal = await renderArt(common);
  const strong = await renderArt({ ...common, strongVeil: true });
  assert.ok(strong.quality.veilAlpha >= 0.88, `véu ${strong.quality.veilAlpha}`);
  assert.ok(strong.quality.textContrast >= 4.5, `contraste ${strong.quality.textContrast}`);
  assert.ok(strong.quality.veilAlpha >= normal.quality.veilAlpha);
});

test("'valores' (preços) não torna a pauta do comparador institucional; 'nossos valores' continua institucional", () => {
  const features = [{ key: "historico", label: "Histórico de preço", keywords: ["historico", "compar", "diferenca"] }];
  const precos = classifyVisualIntent({ businessKind: "software", softwareFeatures: features, references: [], idea: {
    title: "R$ X de diferença no mesmo produto", category: "Comparação de ofertas", keyMessage: "O mesmo produto pode aparecer com valores diferentes nas ofertas disponíveis." } });
  assert.equal(precos.mode, "software");
  assert.equal(precos.feature.feature.key, "historico");
  const marca = classifyVisualIntent({ businessKind: "software", softwareFeatures: features, references: [], idea: { title: "Nossos valores", keyMessage: "O que nos move" } });
  assert.equal(marca.mode, "conceptual");
});

test("carrossel de software: cada tela usa a captura real que combina com o PRÓPRIO texto, entre todas da marca", async () => {
  const { planEditorialCreative } = await import("../dist/application/creative-engine/plan-editorial-creative.js");
  const cap = (id, feature, keywords) => ({ id, source: "brand_library", materialType: "screenshot_site", name: `Captura real — ${id}`, tags: [`feature:${feature}`, "form:desktop", ...keywords], notes: id, form: "desktop" });
  const libraryCaptures = [cap("criar", "criar", ["criar", "conta", "gratis"]), cap("capa", "site_capa", ["capa", "previa", "nomes"]), cap("modelos", "modelos", ["modelo", "visual", "estilo"]), cap("planos", "planos", ["plano", "publicar", "ativacao"])];
  const plan = planEditorialCreative({
    workspaceId: "w", brandName: "Rumo ao Altar", businessKind: "software", softwareFeatures: [{ key: "criar", label: "Criar grátis", keywords: ["gratis", "criar"] }],
    idea: { id: "i", title: "O que já dá para fazer sem ativar o site?", format: "carousel", keyMessage: "Você pode começar grátis antes de contratar.", category: "Criação grátis",
      carouselScript: [{ headline: "Crie a conta", body: "Tela inicial real" }, { headline: "Defina o visual", body: "Modelos disponíveis" }, { headline: "Veja a prévia", body: "Captura do resultado" }, { headline: "Publique quando decidir", body: "Ativação por plano" }] },
    ideaReferences: [], libraryCaptures, history: [], allowAi: true,
  });
  const used = plan.screens.map((screen) => screen.transmitted.find((item) => item.role === "software_capture")?.id);
  assert.deepEqual(used, ["criar", "modelos", "capa", "planos"]);
});

test("vídeo: numeração 1, 2, 3 nos títulos das cenas é recurso narrativo; número em frase continua conferido", async () => {
  const { copyNumbersCheck } = await import("../dist/application/video-editing/programmatic/programmatic-brief.js");
  const scenes = (...headlines) => ({ hook: "", cta: "", scenes: headlines.map((headline) => ({ headline, voice: "Escolha a sua." })) });
  assert.deepEqual(copyNumbersCheck(scenes("1 Estampa leão", "2 Estampa fé", "3 Estampa onça", "Veja no link da bio"), ["Estampas prontas no catálogo"]).unknown, [], "CMKV-FABRICA-2026-011");
  assert.deepEqual(copyNumbersCheck(scenes("1/3", "2/3", "3/3"), []).unknown, []);
  assert.deepEqual(copyNumbersCheck(scenes("01 Estampa leão", "02 Estampa fé", "03 Estampa onça"), []).unknown, [], "numeração com zero à esquerda");
  assert.deepEqual(copyNumbersCheck(scenes("0,45 segundo por estampa", "Veja"), []).unknown, ["0,45"], "número solto continua conferido");
  assert.deepEqual(copyNumbersCheck(scenes("1 desconto e 2 lojas", "Confira", "Link na bio"), []).unknown, ["1", "2"], "numa frase só, não é numeração");
  assert.deepEqual(copyNumbersCheck(scenes("1 Estampa", "3 Estampa"), []).unknown, ["1", "3"], "sequência incompleta não é numeração");
  assert.deepEqual(copyNumbersCheck(scenes("1 Estampa", "2 Estampa", "R$ 60"), []).unknown, ["60"], "o preço continua conferido");
});

test("vídeo: cartela final que entra sob a fala da chamada vale como fecho — dentro dos limites", async () => {
  const { reviewPacing } = await import("../dist/application/video-editing/programmatic/render-review.js");
  const fps = 30;
  // 0–17,1 s movimento; 17,1–21,4 s parado (4,3 s) com a locução do CTA até 19,8 s (sobra de 1,6 s).
  const motion = [99, ...Array(Math.round(17.1 * fps) - 1).fill(1), ...Array(Math.round(4.3 * fps)).fill(0.05)];
  const ok = reviewPacing({ motion, fps, seconds: 21.4, words: [{ start: 0.3, end: 16.9 }, { start: 17.3, end: 19.8 }] });
  assert.equal(ok.pauses.at(-1).kind, "encerramento");
  assert.equal(ok.pauses.at(-1).ok, true);
  // Cartela parada 6 s com fala longa por cima (4,8 s falados): continua reprovada.
  const longo = reviewPacing({ motion: [99, ...Array(10 * fps - 1).fill(1), ...Array(6 * fps).fill(0.05)], fps, seconds: 16, words: [{ start: 0.3, end: 9 }, { start: 10.2, end: 14.8 }] });
  assert.equal(longo.pauses.at(-1).ok, false);
});

test("pauta da capa recebe a tela da CAPA, mesmo com o bloco fixo do prompt citando os planos", async () => {
  const { planEditorialCreative } = await import("../dist/application/creative-engine/plan-editorial-creative.js");
  const note = "Página pública real do site da marca — Páginas públicas reais do Rumo ao Altar: demonstração oficial com casal fictício (Ana & Bruno). Usar só por composição — nunca redesenhar nem alterar o conteúdo da página.";
  const cap = (id, label, feature, keywords) => ({ id, source: "brand_library", materialType: "screenshot_site", name: `Captura real — ${label}`, tags: [`feature:${feature}`, "form:desktop", ...keywords], notes: `${label}. ${note}`, form: "desktop" });
  const libraryCaptures = [
    cap("planos", "Planos e preços (Essencial, Premium e Master)", "planos", ["plano", "planos", "essencial", "premium", "master", "pagamento unico", "ativacao"]),
    cap("capa", "Capa do site do casal (demonstração)", "site_capa", ["capa", "nome", "nomes", "casal", "previa", "contagem"]),
  ];
  const plan = planEditorialCreative({
    workspaceId: "w", brandName: "Rumo ao Altar", businessKind: "software", softwareFeatures: RA_FEATURES, ideaReferences: [], libraryCaptures, history: [], allowAi: true,
    idea: { id: "i", format: "single_image", title: "A próxima capa pode ter o nome de vocês.", keyMessage: "IMAGINA O NOME DE VOCÊS AQUI?", concept: "Coloca o público na capa de um site real.",
      creativePrompt: `${RA_BOILERPLATE} Criação/prévia gratuitas, publicação após escolha e pagamento do plano. Essencial, Premium e Master.` },
  });
  assert.equal(plan.decision.feature.feature.key, "site_capa");
  assert.equal(plan.screens[0].transmitted.find((item) => item.role === "software_capture").id, "capa");
});

test("vídeo: sincronia da fala procura a cena seguinte DEPOIS da fala da cena atual (palavra repetida não engana)", async () => {
  const { syncReview } = await import("../dist/application/video-editing/programmatic/audio-review.js");
  const say = (text, start, step = 0.3) => text.split(" ").map((word, i) => ({ word, start: +(start + i * step).toFixed(2), end: +(start + i * step + 0.25).toFixed(2) }));
  const scenes = [
    { start: 0, end: 4, voice: "Três estampas prontas e veja a primeira" },
    { start: 4, end: 8, voice: "Veja a segunda estampa" },
    { start: 8, end: 12, voice: "Veja no link da bio" },
  ];
  const words = [...say("Três estampas prontas e veja a primeira", 0.1), ...say("Veja a segunda estampa", 4.2), ...say("Veja no link da bio", 8.2)];
  const r = syncReview(scenes, words);
  assert.deepEqual(r.map((x) => x.offset), [0.1, 0.2, 0.2], "antes: a cena 2 casava com o 'veja' do meio da cena 1 (−2,8 s)");
  assert.ok(r.every((x) => x.ok));
  // Fala de fato adiantada continua reprovada.
  const early = syncReview(scenes, [...say("Três estampas prontas e veja a primeira", 0.1), ...say("Veja a segunda estampa", 3.2), ...say("Veja no link da bio", 8.2)]);
  assert.equal(early[1].ok, false);
});

test("moldes de tela: zoom é um recorte grande sem contorno/tracejado; celular com proporção de aparelho; notebook virou janela flutuante", async () => {
  const { composeSoftware } = await import("../dist/infrastructure/media/creative/compositions.js");
  const shot = await sharp({ create: { width: 2560, height: 1510, channels: 3, background: "#1A1214" } }).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="2560" height="1510"><text x="80" y="700" font-size="220" fill="#fff">Ana &amp; Bruno</text></svg>`) }]).png().toBuffer();
  const tones = { surface: "#F7EBE3", accent: "#C7A06E", foreground: "#2A1A1C", light: true };
  const focus = await composeSoftware("ui_focus", { capture: { id: "capa", data: shot, devicePixelRatio: 2, focus: { x: 0, y: 260, w: 1560, h: 1240 }, form: "desktop" }, tones });
  assert.equal(focus.protectedAreas.length, 1, "um único recorte — sem a janela escurecida atrás");
  assert.ok(focus.evidence.screen.screenRect.w >= 950, "recorte grande, de lado a lado");
  assert.ok(focus.evidence.screen.renderedTextPx >= 7);
  const mobile = await sharp({ create: { width: 780, height: 1688, channels: 3, background: "#1A1214" } }).png().toBuffer();
  const phone = await composeSoftware("phone_conversation", { capture: { id: "cel", data: mobile, devicePixelRatio: 2, form: "mobile" }, tones });
  const area = phone.protectedAreas[0];
  const ratio = (area.width * 1080) / (area.height * 1350);
  assert.ok(ratio > 0.45 && ratio < 0.55, `proporção ${ratio.toFixed(2)} (antes 0,35: "tripa")`);
  assert.ok(area.x + area.width <= 96, "com margem na borda direita");
  const laptop = await composeSoftware("device_laptop", { capture: { id: "capa", data: shot, devicePixelRatio: 2, form: "desktop" }, tones });
  assert.equal(laptop.evidence.screen.composited, true);
});

test("peça de tela com IA disponível: o Codex cria a cena e a tela real entra por cima (software_scene); sem IA, molde controlado", async () => {
  const { planEditorialCreative } = await import("../dist/application/creative-engine/plan-editorial-creative.js");
  const libraryCaptures = [{ id: "capa", source: "brand_library", materialType: "screenshot_site", name: "Captura real — Capa do site do casal", tags: ["feature:site_capa", "form:desktop", "capa", "nomes"], notes: "Capa", form: "desktop" }];
  const base = { workspaceId: "w", brandName: "Rumo ao Altar", businessKind: "software", softwareFeatures: RA_FEATURES, ideaReferences: [], libraryCaptures, history: [],
    idea: { id: "i", format: "single_image", title: "A próxima capa pode ter o nome de vocês.", keyMessage: "IMAGINA O NOME DE VOCÊS AQUI?" } };
  const comIa = planEditorialCreative({ ...base, allowAi: true });
  assert.equal(comIa.screens[0].spec.composition.archetype, "software_scene");
  assert.equal(comIa.screens[0].spec.composition.fallback, "device_laptop", "a tela real entra numa janela flutuante sobre a cena");
  assert.equal(comIa.screens[0].transmitted[0].id, "capa");
  const semIa = planEditorialCreative({ ...base, allowAi: false });
  assert.notEqual(semIa.screens[0].spec.composition.archetype, "software_scene");
});

test("software sem tela real ligada à pauta: imagem conceitual que dá contexto (não trava, não usa tela aleatória)", async () => {
  const { planEditorialCreative } = await import("../dist/application/creative-engine/plan-editorial-creative.js");
  const libraryCaptures = [{ id: "reuniao", source: "brand_library", materialType: "screenshot_site", name: "Resumo da reunião", tags: ["feature:reunioes_analise"] }];
  const base = { workspaceId: "w", brandName: "Vorix Works", businessKind: "software", softwareFeatures: [{ key: "editor_site", label: "Editor de site e loja da Vorix", keywords: ["site", "vitrine", "loja online"] }, { key: "reunioes_analise", label: "Reuniões", keywords: ["reuniao", "resumo"] }],
    idea: { id: "i", format: "single_image", title: "Sua vitrine não precisa fechar com a porta", keyMessage: "Apresente seus produtos também fora do horário da loja." }, ideaReferences: [], libraryCaptures, history: [] };
  const plan = planEditorialCreative({ ...base, allowAi: true });
  assert.equal(plan.blocked, false);
  assert.equal(plan.decision.mode, "conceptual");
  assert.equal(plan.screens[0].transmitted.some((item) => item.role === "software_capture"), false, "nunca a tela de reunião");
  assert.ok(plan.screens[0].spec.fidelityConstraints.some((c) => /tela vazia/.test(c)));
  const refacao = planEditorialCreative({ ...base, allowAi: false });
  assert.equal(refacao.blocked, true, "refação que exige a tela real continua travando");
});

test("cada tela (carrossel ou arte única) tem a versão conceitual de resgate; refação com tela real não tem", async () => {
  const { planEditorialCreative } = await import("../dist/application/creative-engine/plan-editorial-creative.js");
  const libraryCaptures = [{ id: "planos", source: "brand_library", materialType: "screenshot_site", name: "Planos do site", tags: ["feature:planos"] }];
  const base = { workspaceId: "w", brandName: "Rumo ao Altar", businessKind: "software", softwareFeatures: [{ key: "planos", label: "Planos", keywords: ["plano", "planos"] }], ideaReferences: [], libraryCaptures, history: [] };
  const carousel = { id: "c", format: "carousel", title: "Qual plano faz sentido para vocês?", keyMessage: "Compare os planos.", carouselScript: [{ headline: "Qual plano faz sentido?" }, { headline: "Essencial" }, { headline: "Master" }] };
  const plan = planEditorialCreative({ ...base, idea: carousel, allowAi: true });
  assert.equal(plan.screens.length, 3);
  for (const s of plan.screens) {
    assert.equal(s.rescue.spec.mode, "conceptual");
    assert.equal(s.rescue.transmitted.some((r) => r.role === "software_capture"), false, "resgate não usa a tela real");
    assert.equal(s.rescue.spec.screen?.headline ?? s.rescue.spec.mainMessage, s.screen.headline, "o texto da tela é o mesmo");
  }
  assert.equal(planEditorialCreative({ ...base, idea: { ...carousel, format: "single_image", carouselScript: undefined }, allowAi: true }).screens[0].rescue.spec.mode, "conceptual", "arte única também refaz só a tela");
  assert.equal(planEditorialCreative({ ...base, idea: carousel, allowAi: false }).screens[0].rescue, undefined, "refação que exige a tela real não tem resgate");
});

test("produto único: pauta sem funcionalidade citada usa a tela principal da marca (nunca celular vazio no conceitual)", async () => {
  const { planEditorialCreative } = await import("../dist/application/creative-engine/plan-editorial-creative.js");
  const libraryCaptures = [
    { id: "home", source: "brand_library", materialType: "screenshot_site", name: "Página inicial", tags: ["feature:busca_ofertas"] },
    { id: "hist", source: "brand_library", materialType: "screenshot_site", name: "Histórico de preço", tags: ["feature:historico"] },
  ];
  const softwareFeatures = [{ key: "busca_ofertas", label: "Busca de produtos e ofertas", keywords: ["busca", "buscar"] }, { key: "historico", label: "Histórico", keywords: ["historico", "grafico"] }];
  // 03/12/2026: PBC-ORIGINAL-046 caiu no conceitual 3D com o celular vazio ("por que não tem algo na tela do celular?").
  const idea = { id: "i", format: "single_image", title: "Uma decisão em três etapas", keyMessage: "Necessidade, orçamento e requisito." };
  const base = { workspaceId: "w", brandName: "Preço Baixo Club", businessKind: "software", softwareFeatures, ideaReferences: [], libraryCaptures, history: [], allowAi: true, idea };
  const plan = planEditorialCreative({ ...base, coreFeature: "busca_ofertas" });
  assert.equal(plan.decision.mode, "software");
  assert.equal(plan.screens[0].transmitted.find((r) => r.role === "software_capture")?.id, "home");
  assert.equal(planEditorialCreative(base).decision.mode, "conceptual", "sem tela principal definida (Vorix): conceitual");
  assert.ok(planEditorialCreative(base).screens[0].spec.fidelityConstraints.some((c) => /tela vazia/.test(c)));
});

test("carrossel dos planos (RA-NOVA-021 reprovada): cada slide com a tela do PRÓPRIO assunto, não a de planos em todos", async () => {
  const { planEditorialCreative } = await import("../dist/application/creative-engine/plan-editorial-creative.js");
  const cap = (id, tags) => ({ id, source: "brand_library", materialType: "screenshot_site", name: `Captura real — ${id}`, tags: [`feature:${id}`, "form:desktop", ...tags] });
  const libraryCaptures = [
    cap("planos", ["plano", "planos", "essencial", "premium", "master", "pagamento unico", "mensalidade", "ativacao", "ativar"]),
    cap("historia", ["historia", "contar", "narrativa", "conheceram", "trajetoria"]),
    cap("presentes", ["presente", "presentes", "lista de presentes", "pix", "presentear", "cota"]),
    cap("acoes", ["acoes", "acao", "rifa", "brincadeira", "festa", "interativ"]),
    cap("criar", ["criar", "gratis", "gratuit", "comecar", "cadastro", "primeiro passo", "sem pagar"]),
    cap("site_capa", ["capa", "nome", "nomes", "casal", "site do casamento"]),
  ];
  const softwareFeatures = [{ key: "planos", label: "Planos", keywords: ["plano", "planos", "essencial", "premium", "master"] }];
  const idea = { id: "i", format: "carousel", title: "Qual plano entrega exatamente o que vocês precisam?", keyMessage: "Compare os planos.", carouselScript: [
    { headline: "Qual plano faz sentido para vocês?" }, { headline: "Essencial: a história em uma página" }, { headline: "Premium: convidados e presentes" },
    { headline: "Master: recursos para o dia da festa" }, { headline: "Comece com a criação gratuita" }, { headline: "Compare recursos antes de ativar" }] };
  const plan = planEditorialCreative({ workspaceId: "w", brandName: "Rumo ao Altar", businessKind: "software", softwareFeatures, ideaReferences: [], libraryCaptures, history: [], allowAi: true, idea });
  const used = plan.screens.map((s) => s.transmitted.find((r) => r.role === "software_capture")?.id);
  assert.deepEqual(used, ["planos", "historia", "presentes", "acoes", "criar", "planos"]);
});

test("memória aprende com os motivos de 03/12: aparelho de tela vazia e print que não confere com o texto", async () => {
  const { interpretRejection } = await import("../dist/application/creative-engine/feedback-interpretation.js");
  assert.deepEqual(interpretRejection("Porque nao tem algo na tela do celular?").categories, ["tela_vazia"]);
  const print = interpretRejection("os prints que foi utilizado não faz sentido que o texto, poderia ter aberto o site");
  assert.deepEqual(print.categories, ["tela_errada"]);
  assert.equal(print.changes.text, false, "o texto é a referência da queixa, não o alvo");
  assert.equal(interpretRejection("a frase ficou estranha").changes.text, true);
});

test("Quality Gate do slide confere a tela do PRÓPRIO slide; carrossel com IA usa cena com tela em todos os slides", async () => {
  const { planEditorialCreative } = await import("../dist/application/creative-engine/plan-editorial-creative.js");
  const cap = (id, tags) => ({ id, source: "brand_library", materialType: "screenshot_site", name: id, tags: [`feature:${id}`, "form:desktop", ...tags] });
  const plan = planEditorialCreative({ workspaceId: "w", brandName: "RAA", businessKind: "software", softwareFeatures: [{ key: "planos", label: "Planos", keywords: ["plano", "planos", "premium"] }], ideaReferences: [], history: [], allowAi: true,
    libraryCaptures: [cap("planos", ["plano", "planos", "premium"]), cap("presentes", ["presente", "presentes"])],
    idea: { id: "i", format: "carousel", title: "Qual plano?", keyMessage: "x", carouselScript: [{ headline: "Qual plano faz sentido?" }, { headline: "Premium: convidados e presentes" }, { headline: "Compare os planos" }] } });
  assert.equal(plan.screens[1].spec.subject.key, "presentes");
  assert.equal(plan.screens[0].spec.subject.key, "planos");
  assert.ok(plan.screens.every((s) => s.spec.composition.archetype === "software_scene"), plan.screens.map((s) => s.spec.composition.archetype).join(","));
});

test("software com IA: a arte começa pela cena com a tela real; moldes sem cena só como alternativa", async () => {
  const { planEditorialCreative } = await import("../dist/application/creative-engine/plan-editorial-creative.js");
  const plan = planEditorialCreative({ workspaceId: "w", brandName: "PBC", businessKind: "software", softwareFeatures: [{ key: "historico", label: "Histórico", keywords: ["historico"] }], ideaReferences: [], history: [], allowAi: true,
    libraryCaptures: [{ id: "h", source: "brand_library", materialType: "screenshot_site", name: "Histórico de preço", tags: ["feature:historico", "form:desktop"] }],
    idea: { id: "i", format: "single_image", title: "O resumo do histórico de preço", keyMessage: "Veja o histórico." } });
  assert.equal(plan.screens[0].spec.composition.archetype, "software_scene");
  assert.ok(plan.screens[0].spec.composition.alternatives.length >= 1);
  const semIa = planEditorialCreative({ workspaceId: "w", brandName: "PBC", businessKind: "software", softwareFeatures: [{ key: "historico", label: "Histórico", keywords: ["historico"] }], ideaReferences: [], history: [], allowAi: false,
    libraryCaptures: [{ id: "h", source: "brand_library", materialType: "screenshot_site", name: "Histórico de preço", tags: ["feature:historico", "form:desktop"] }],
    idea: { id: "i", format: "single_image", title: "O resumo do histórico de preço", keyMessage: "Veja o histórico." } });
  assert.notEqual(semIa.screens[0].spec.composition.archetype, "software_scene");
});

test("Vorix: preto e grafite são neutros da marca (podem dominar) — o quase-preto não conta como 'cor saturada' (04/12/2026)", () => {
  const vorix = palettePlan(VORIX);
  assert.deepEqual(names(vorix.dominant), ["Preto tecnológico", "Branco", "Grafite (card)", "Cinza claro"], "'preto, branco e tons de cinza' — a cena escura de tecnologia vale");
  assert.deepEqual(names(vorix.support), []);
  // As marcas com fundo definido nas notas não mudam.
  assert.deepEqual(names(palettePlan(RA).dominant), ["Blush", "Creme quente", "Branco"]);
  assert.deepEqual(names(palettePlan(CMKV).dominant), ["Preto principal", "Cinza grafite"]);
});

test("marca de site: reprovada só por repetir 'texto no topo' refaz a MESMA tela espelhada (texto embaixo), sem nova imagem", async () => {
  const renders = [];
  let generated = 0;
  const planned = { spec: { mode: "software", composition: { archetype: "software_scene", fallback: "device_laptop", alternatives: ["browser_window", "ui_focus"] }, subject: {}, requiredReferences: [], blockers: [] },
    screen: { headline: "h" }, transmitted: [{ id: "c", role: "software_capture" }], instruction: "i" };
  const result = await produceScreen({
    planned, brand: {}, assets: { c: { data: "CAPTURA" } }, history: [], archetypes: ARCHETYPES, maxAttempts: 3,
    generateAi: async () => { generated += 1; return { base: "CENA", layout: "top", logoPlacement: "top_left", protectedAreas: [] }; },
    render: async (request) => {
      renders.push(request);
      if (request.composition?.textSide !== "bottom") return { image: "a", gate: gate(false, [{ code: "REPETITION", message: "Mesma composição (device_laptop, texto top) em 3 das 3 peças anteriores." }]), revision: { action: "switch_archetype", reason: "repetiu" } };
      return { image: "b", gate: gate(true), fingerprint: {}, quality: {} };
    },
  });
  assert.equal(result.ok, true, JSON.stringify(result.attempts));
  assert.equal(generated, 1, "nenhuma imagem nova é gerada");
  assert.equal(renders.length, 2);
  // Cena GERADA não espelha (foi feita para a janela embaixo — espelhada, a janela cobriu o casal): vai para a
  // composição controlada equivalente, espelhada.
  assert.equal(renders[1].composition.archetype, "device_laptop");
  assert.equal(renders[1].composition.scene, undefined, "sem a cena gerada");
  assert.equal(renders[1].composition.textSide, "bottom");
});

test("resgate conceitual não recebe pedido de tela da refação (a IA desenharia interface falsa) — 04/12/2026", async () => {
  const src = (await import("node:fs")).readFileSync("scripts/editorial/codex-social-schedule.mjs", "utf8");
  assert.match(src, /spec\?\.mode === "conceptual" && screenAsk \? "A imagem precisa ilustrar exatamente o texto desta tela\. Imagem conceitual: não desenhe celular/);
});

test("composições de site espelhadas: tela no alto, texto embaixo (notebook, janela e foco)", async () => {
  const { composeSoftware } = await import("../dist/infrastructure/media/creative/compositions.js");
  const capture = { data: await sharp({ create: { width: 1600, height: 1000, channels: 3, background: "#d0d4dc" } }).png().toBuffer(), focus: { x: 100, y: 100, w: 1200, h: 600 } };
  const tones = { surface: "#FFFFFF", accent: "#9333EA", foreground: "#111111", light: true };
  for (const archetype of ["device_laptop", "browser_window", "ui_focus"]) {
    const flipped = await composeSoftware(archetype, { capture, tones, textSide: "bottom" });
    assert.equal(flipped.layout, "bottom", archetype);
    const area = flipped.protectedAreas[0];
    assert.ok(area.y >= 15 && area.y < 17 && area.y + area.height <= 56, `${archetype}: tela no alto, faixa de baixo livre para o texto (${JSON.stringify(area)})`);
    const normal = await composeSoftware(archetype, { capture, tones });
    assert.equal(normal.layout, "top", `${archetype}: sem pedido, nada muda`);
  }
});

test("imagem conceitual nunca desenha site/app: botões, formulários e cartões de interface proibidos (04/12/2026)", async () => {
  const src = (await import("node:fs")).readFileSync("src/application/creative-engine/creative-spec.ts", "utf8");
  assert.match(src, /"página de site, app, botões, formulários ou cartões de interface desenhados"/);
});

test("Codex sem imagem: nova tentativa e depois composição controlada — nunca derruba a marca (04/12/2026, Vorix)", async () => {
  const src = (await import("node:fs")).readFileSync("scripts/editorial/codex-social-schedule.mjs", "utf8");
  assert.match(src, /if \(tries >= 2 \|\| \/excedeu o horário\/\.test\(detail\) \|\| codexQuota\) return undefined;/, "2ª falha = IA indisponível (o pipeline usa a composição controlada)");
  // 08/12/2026: sem imagem no caminho informado, a sessão do Codex é consultada antes (generated-image.mjs); o erro final
  // continua registrando o que o Codex devolveu.
  assert.match(src, /\(resposta: \$\{String\(last\)/, "o erro registra o que o Codex devolveu");
  assert.match(src, /resolveGeneratedImage\(\{ claimed: plan\?\.image, threadId: parsed\.threadId, generatedDir, startedMs \}\)/);
  // O pipeline trata `undefined` como IA indisponível e segue com a composição controlada.
  const renders = [];
  const planned = { spec: { mode: "conceptual", composition: { archetype: "concept_scene", fallback: "typographic", alternatives: [] }, subject: {}, requiredReferences: [], blockers: [] }, screen: { headline: "h" }, transmitted: [], instruction: "i" };
  const result = await produceScreen({ planned, brand: {}, assets: {}, history: [], archetypes: { ...ARCHETYPES, typographic: { operation: "deterministic_composite", mode: "conceptual" } }, maxAttempts: 3,
    generateAi: async () => undefined, render: async (request) => { renders.push(request); return { image: "b", gate: gate(true), fingerprint: {}, quality: {} }; } });
  assert.equal(result.ok, true, JSON.stringify(result.attempts));
  assert.equal(result.archetype, "typographic");
});

test("motor do GPT por etapa: criação no modelo mais capaz (raciocínio alto), conferências no rápido; consumo medido por marca", async () => {
  const src = (await import("node:fs")).readFileSync("scripts/editorial/codex-social-schedule.mjs", "utf8");
  assert.match(src, /creative: \{ model: process\.env\.VORIX_CODEX_CREATIVE_MODEL \|\| "gpt-6\.2-astra", effort: process\.env\.VORIX_CODEX_CREATIVE_EFFORT \|\| \(AUTO_ENGINE \? "medium" : "high"\) \}/);
  assert.match(src, /routine: \{ model: process\.env\.VORIX_CODEX_ROUTINE_MODEL \|\| "gpt-6\.2-sol", effort: "low" \}/, "rotina no rápido; o perfil de produção pode trocar (10/12/2026)");
  assert.match(src, /image: \{ model: process\.env\.VORIX_CODEX_IMAGE_MODEL \|\| "gpt-6\.2-astra", effort: process\.env\.VORIX_CODEX_IMAGE_EFFORT \|\| "medium" \}/, "quem escreve o pedido à ferramenta de imagem também cria");
  assert.match(src, /async function generate\(jobDir, schema, prompt, references, engine = CODEX_ENGINE\.image, \{ lean = false \} = \{\}\)/, "a geração recebe o motor (auto: rápido na 1ª, forte só com diagnóstico)");
  assert.match(src, /ilustra de forma EVIDENTE a "Mensagem da peça"/, "a imagem tem de ter relação direta com o texto");
  assert.match(src, /step = note \? "diretor-replanejamento" : "diretor", extraImages = \[\]\) => \{[\s\S]{0,400}reviewWithCodex\(jobDir, \{ images: \[\.\.\.screenImages, [^\n]*step, engine: CODEX_ENGINE\.creative/, "o Diretor Criativo (e o replanejamento) usa o motor de criação");
  assert.match(src, /reviewWithCodex\(jobDir, \{ images, prompt, schema, step: "diretor-arte", engine: CODEX_ENGINE\.creative/, "a revisão de arte enxuta também usa o motor de criação");
  assert.doesNotMatch(src, /"exec", "--model", "gpt-6\.2-sol"/, "nenhuma chamada fica sem o motor explícito");
  assert.match(src, /usageStore\.run\(codexUsage, \(\) => runWorkspaceOrNext\(workspaceId, codexUsage, values\)\)/, "consumo separado por marca");
  assert.match(src, /\.\.\.output, codexUsage(, \.\.\.\(codexUsage\.spend \?[^\n]*)? \}/, "o consumo sai na linha final de cada marca");
});

test("motor AUTO do GPT: rápido primeiro, forte só com diagnóstico (mesmo defeito voltou) ou refação; cota esgotada para de chamar (04/12 e 07/12/2026)", async () => {
  const src = (await import("node:fs")).readFileSync("scripts/editorial/codex-social-schedule.mjs", "utf8");
  assert.match(src, /const AUTO_ENGINE = process\.env\.VORIX_CODEX_ENGINE_MODE !== "fixed";/);
  assert.match(src, /imageFirst: \{ model: "gpt-6\.2-sol", effort: "medium" \}/);
  assert.match(src, /imageEngineFor = \(\{ escalate = false, redo = false \} = \{\}\) => !AUTO_ENGINE \|\| escalate \|\| redo \? CODEX_ENGINE\.image : CODEX_ENGINE\.imageFirst/);
  // Nova tentativa técnica e correção comum ficam no mesmo motor; o forte só com o diagnóstico vindo de produceScreen.
  assert.match(src, /const engine = imageEngineFor\(\{ escalate, redo: Boolean\(redo\) \}\);/);
  assert.doesNotMatch(src, /imageEngineFor\(\{ retry/);
  assert.match(src, /\(AUTO_ENGINE \? "medium" : "high"\)/, "Diretor e refação no forte em médio");
  // Cota: a mensagem do Codex vira motivo claro e nenhuma chamada a mais é feita.
  const quotaMessage = new Function(`return ${/export const quotaMessage = (\(text\) => .*?);\r?\n/.exec(src)[1]}`)();
  assert.equal(quotaMessage("You've hit your usage limit. Upgrade … or try again at 7:16 PM."), "Cota do Codex (GPT) esgotada — libera às 7:16 PM (horário do servidor)");
  assert.equal(quotaMessage("outro erro"), undefined);
  assert.match(src, /async function reviewWithCodex[^\n]*\n  if \(codexQuota\) return undefined;/);
  assert.match(src, /Chame a ferramenta de imagem DIRETO: não leia arquivos, habilidades nem documentação antes/);
});

test("carrossel de site: tela sem captura relacionada usa uma ainda não usada, não repete a capa (04/12/2026)", async () => {
  const src = (await import("node:fs")).readFileSync("src/application/creative-engine/plan-editorial-creative.ts", "utf8");
  assert.match(src, /: !usedCaptures\.has\(primaryId\) \? resolved\.primary : \(ranked\.find\(\(reference\) => !usedCaptures\.has\(reference\.id\)\) \?\? resolved\.primary\);/);
});
