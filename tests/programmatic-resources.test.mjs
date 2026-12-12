// Aproveitamento dos recursos audiovisuais no fluxo programático (01/12/2026): Skills selecionadas e extraídas,
// briefing completo (consumidor × interno), texto VISÍVEL medido, componentes executados, prévia animada e tempos.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const P = "../dist/application/video-editing/programmatic";

test("Skills: seleção pelo contexto (produto × software), extração só do que ensina a executar, cartões Vorix declarados", async () => {
  const { selectSkills, extractSkill, buildSkillPack, SKILL_LIMIT } = await import(`${P}/skill-pack.js`);
  const product = { segment: "moda/produto", materialKinds: ["photo", "print_cutout", "detail", "logo"], idea: "quiz de estampa", narration: true, seconds: 13, hasLogo: true };
  const ids = selectSkills(product).map((s) => s.id);
  // Produto físico (12/12/2026): não cai automaticamente em slideshow de fotos — recebe as competências de anúncio.
  assert.ok(ids.length <= SKILL_LIMIT && ids.includes("motion-art-direction") && !ids.includes("product-demo-video") && !ids.includes("photo-slideshow"), ids.join(","));
  for (const id of ["promo-video", "kinetic-typography", "color-motion"]) assert.ok(ids.includes(id), `produto recebe ${id}: ${ids.join(",")}`);
  const withSite = selectSkills({ ...product, materialKinds: [...product.materialKinds, "screen_recording"] }).map((s) => s.id);
  assert.ok(withSite.includes("product-demo-video") && !withSite.includes("photo-slideshow"), "loja com gravação do site: demonstração, não slideshow");
  const software = selectSkills({ segment: "software", materialKinds: ["ui_element", "screen_recording"], narration: true, seconds: 15, hasLogo: false }).map((s) => s.id);
  assert.ok(software.includes("product-demo-video") && !software.includes("photo-slideshow"));
  const md = `---\nname: x\n---\n# Título\nintro\n## When to use\nnão vai\n## Técnica de revelação\nfaça assim: máscara 12 quadros\n\`\`\`bash\nnpx remotion render\n\`\`\`\n## Deliver & verify\nnão vai\n## Reference files\nnão vai`;
  const ex = extractSkill(md);
  assert.ok(ex.includes("máscara 12 quadros") && !ex.includes("When to use") && !ex.includes("npx") && !ex.includes("Deliver") && !ex.includes("name: x"));
  // Arquivos REAIS do repositório: o pacote cabe no orçamento e traz técnica (não só proibições).
  const dir = join(import.meta.dirname, "..", "assets", "video-skills");
  const files = Object.fromEntries(readdirSync(dir).filter((d) => existsSync(join(dir, d, "SKILL.md"))).map((d) => [d, readFileSync(join(dir, d, "SKILL.md"), "utf8")]));
  const pack = buildSkillPack(product, files);
  assert.equal(pack.missing.length, 0);
  assert.ok(pack.selected.filter((s) => s.source === "Vorix").map((s) => s.id).includes("vorix-ecommerce"), "e-commerce: cartão Vorix (não havia Skill)");
  assert.ok(pack.text.length < 30_000, `pacote enxuto: ${pack.text.length} caracteres`);
  assert.ok(pack.selected.filter((s) => s.source !== "Vorix").every((s) => s.chars > 400), "cada Skill entrega conteúdo de execução");
});

test("texto VISÍVEL medido nos quadros: código interno, texto cortado parado, palavra incompleta, chamada e marca no fecho", async () => {
  const { reviewText, textProblems } = await import(`${P}/render-review.js`);
  const s = (t, items, imgs) => ({ t, items: items.map(([text, vis = 1, o = 1]) => ({ text, x: 100, y: 500, w: 500, h: 80, fs: 80, o, vis })), ...(imgs ? { imgs } : {}) });
  const layout = [
    s(0, [["De qual camiseta"]]), s(0.5, [["Modelo 000037"], ["Mod"]]), s(1, [["Mod"], ["Escolha", 0.4]]), s(1.5, [["Mod"], ["Escolha", 0.4]]), s(2, [["Escolha", 0.4]]),
    s(9.5, [["Conta se você foi de A ou de B."]], [{ src: "M5.png", x: 200, y: 600, w: 600, h: 200, o: 1 }]), s(10, [["Conta se você foi de A ou de B."]], [{ src: "M5.png", x: 200, y: 600, w: 600, h: 200, o: 1 }]),
  ];
  const r = reviewText(layout, { seconds: 10, cta: "Conta se você foi de A ou de B.", brand: "CMKV Wears", logoFiles: ["M5.png"], internalCodes: ["000037"] });
  assert.deepEqual(r.codes.map((c) => c.text), ["Modelo 000037"]);
  assert.equal(r.clipped[0]?.text, "Escolha"); assert.ok(r.clipped[0].seconds >= 1);
  assert.equal(r.partial[0]?.text, "Mod"); assert.equal(r.partial[0].full, "Modelo 000037");
  assert.deepEqual(r.ending, { cta: true, brand: true, checkedFrom: 7.5 });
  const problems = textProblems(r);
  assert.ok(problems.some((p) => /código interno/.test(p)) && problems.some((p) => /cortado/.test(p)) && problems.some((p) => /incompleta/.test(p)));
  // entrada animada (corte por 1 amostra) não reprova; fecho sem marca reprova
  const enter = reviewText([s(0, [["Título", 0.5]]), s(0.5, [["Título"]]), s(5, [["Saiba mais na loja"]])], { seconds: 5, cta: "Saiba mais na loja", brand: "Marca", logoFiles: [] });
  assert.equal(enter.clipped.length, 0); assert.equal(enter.ending.brand, false);
  // a ideia é sobre o código: liberado
  assert.equal(reviewText(layout, { seconds: 10, allowCodes: true }).codes.length, 0);
});

test("briefing operacional: consumidor × interno, uma variação por estampa, ausências registradas, design e música", async () => {
  const b = await import("../scripts/editorial/programmatic-briefing.mjs");
  const materials = [
    { objectKey: "k1", role: "product_photo", productCode: "000037", label: "camiseta azul-claro — estampa 000037" },
    { objectKey: "k2", role: "product_photo", productCode: "000037", label: "camiseta azul-marinho — estampa 000037" },
    { objectKey: "k3", role: "product_photo", productCode: "000043", label: "camiseta azul-claro — estampa 000043" },
    { objectKey: "k4", role: "product_photo", productCode: "000043", label: "camiseta azul-marinho — estampa 000043" },
    { objectKey: "logo", role: "logo", label: "logo oficial", consumerLabel: "logo oficial de CMKV Wears" },
  ];
  const org = b.organizeProductMaterials(materials);
  // Sem regra de uma cor por estampa (12/12/2026): todas as cores ficam disponíveis — o Diretor escolhe as que servem.
  assert.deepEqual(org.chosen.filter((m) => m.role === "product_photo").map((m) => m.objectKey), ["k1", "k2", "k3", "k4"], "todas as cores e estampas disponíveis");
  assert.ok(org.chosen.every((m) => !/0\d{5}/.test(m.consumerLabel)), "rótulos para a IA sem código");
  assert.deepEqual(org.variations, []);
  assert.ok(org.chosen.some((m) => /azul-claro — estampa A/.test(m.consumerLabel)) && org.chosen.some((m) => /azul-marinho — estampa A/.test(m.consumerLabel)));
  const selection = { brand: "CMKV Wears", businessKind: "physical_products", logo: { objectKey: "logo", backgrounds: ["LIGHT"] }, references: [{ name: "vídeo \"Ref\"", guidance: "ritmo" }] };
  const idea = { title: "De qual camiseta é esse traço?", keyMessage: "Olha o recorte. A era o modelo 000037. B era o 000043.", caption: "Você reconheceu? CMKV 000037", cta: "Conta se você foi de A ou de B.", visualDirection: "fotos oficiais dos modelos 000037 e 000043" };
  const profile = { identity: { notes: "streetwear premium", style: { primary: "PREMIUM", traits: ["EDITORIAL"] }, typography: { family: "SANS", construction: "GEOMETRIC", weight: "BOLD" }, forbiddenPatterns: ["NO_ROUNDED_CARDS"], colors: [{ hex: "#0A0A0A", role: "PRIMARY" }, { hex: "#C9A227", role: "ACCENT" }, { hex: "#F5F2EB", role: "SECONDARY" }] } };
  const built = b.buildProgrammaticBrief({ selection, idea, ideaFull: { commercialObjective: "comentários e catálogo", targetAudience: "quem acompanha a CMKV" }, profile, concept: { name: "Traço revelado", idea: "o 000037 se desenha" }, materials, audio: { narration: "auto", voice: "auto", music: { mode: "auto" } }, musicCatalog: [{ id: "elegante-luz", title: "Elegante", mood: "elegant" }], seconds: 15, narration: true });
  const text = JSON.stringify({ ...built.brief, internal: undefined });
  assert.ok(!/0\d{5}/.test(text), "nenhum código chega ao que é do consumidor (ideia, fatos, conceito, abordagem)");
  assert.deepEqual(built.internal.codes, ["000037", "000043"]);
  assert.ok(built.missing.some((m) => /tom de voz/.test(m)) && built.missing.some((m) => /posicionamento/.test(m)) && !built.missing.some((m) => /logo/.test(m)));
  assert.equal(built.brief.brand.design.font, "Sora"); assert.equal(built.brief.brand.design.accent, "#C9A227"); assert.equal(built.brief.brand.design.ink, "#0A0A0A");
  assert.match(built.brief.brand.profile.logoBackground, /fundo CLARO/);
  assert.equal(built.brief.music.mode, "choose"); assert.equal(built.brief.concept.name, "Traço revelado");
  // música: escolha da IA vale só no automático; a do cliente prevalece
  assert.deepEqual(b.resolveMusic({ mode: "auto" }, { choice: "elegante-luz", mood: "elegant", reason: "x" }, [{ id: "elegante-luz" }]).music, { mode: "library", trackId: "elegante-luz" });
  assert.deepEqual(b.resolveMusic({ mode: "library", trackId: "pop" }, { choice: "elegante-luz" }, [{ id: "elegante-luz" }]).music, { mode: "library", trackId: "pop" });
  assert.equal(b.resolveMusic({ mode: "auto" }, { choice: "compor", mood: "pop" }, []).music.mood, "pop");
});

test("prévia, tempos e registro: quadros nas transições, módulo de tempos, refação sem IA para re-cronometrar, componentes executados", async () => {
  const { previewFrames, timingModule, estimatedSceneTimes } = await import(`${P}/programmatic-brief.js`);
  const { componentsUsed } = await import(`${P}/programmatic-production.js`);
  const { retimeCode } = await import(`${P}/programmatic-redo.js`);
  const frames = previewFrames([{ start: 0, end: 3 }, { start: 3, end: 6 }, { start: 6, end: 9.5 }]);
  assert.ok(frames.includes(92) && frames.includes(97), "quadros dentro de cada transição");
  assert.ok(frames.length <= 36 && frames.every((f, i) => i === 0 || f > frames[i - 1]));
  assert.match(timingModule([{ start: 0, end: 2.345 }], 2.345), /SCENE_TIMES[^=]*= \[\{"start":0,"end":2.35\}\];\nexport const DURATION_SECONDS = 2.35;/);
  assert.equal(estimatedSceneTimes(["um dois", "tres quatro cinco seis"], 9).at(-1).end, 9);
  const code = `import { SCENE_TIMES } from "../lib/vorix/timing";\nimport { Shot, DetailZoom, Title, Compare } from "../lib/vorix/recipes";\nconst Pair = () => null;\nexport const Video = () => <><Shot start={0} end={1}><DetailZoom src="M1.png"/><Title text="x"/></Shot><Pair/></>;`;
  const used = componentsUsed([{ path: "src/video/Video.tsx", content: code }]);
  assert.deepEqual(used.used.map((u) => u.split(" ")[0]), ["SCENE_TIMES", "Shot", "DetailZoom", "Title"].filter((n) => n !== "SCENE_TIMES"));
  assert.ok(used.imports.some((i) => i.startsWith("Compare")) && !used.used.some((u) => u.startsWith("Compare")), "importado não é executado");
  assert.deepEqual(used.handwritten, ["Pair"]);
  const files = [{ path: "src/video/Video.tsx", content: code }];
  assert.deepEqual(retimeCode(files, [{ scene: 0, start: 0, end: 2, voice: "" }], 2), files, "código com timing: re-cronometra sem IA");
});

test("contagem regressiva não é dado; faixa vazia de 40% medida quando persiste; foto em tela cheia ocupa tudo", async () => {
  const { copyNumbersCheck } = await import(`${P}/programmatic-brief.js`);
  const { emptyBands } = await import(`${P}/render-review.js`);
  const copy = (voice) => ({ hook: "", cta: "", scenes: [{ headline: "", voice }] });
  assert.deepEqual(copyNumbersCheck(copy("Três, dois, um: 3, 2, 1."), []).unknown, []);
  assert.deepEqual(copyNumbersCheck(copy("Agora 3, 2, 1 e 40% de desconto"), ["sem desconto"]).unknown, ["40%"], "número de verdade continua conferido");
  assert.deepEqual(copyNumbersCheck(copy("2 estampas e 5 cores"), []).unknown, ["2", "5"], "números soltos não são contagem");
  const half = (t) => ({ t, items: [{ text: "A ou B?", x: 60, y: 200, w: 500, h: 90, fs: 90, o: 1 }], imgs: [{ src: "M1.png", x: 60, y: 320, w: 900, h: 400, o: 1 }] });
  const full = (t) => ({ t, items: [], imgs: [{ src: "M1.png", x: 0, y: 0, w: 1080, h: 1920, o: 1 }] });
  assert.equal(emptyBands([half(1), half(1.5)]).length, 1, "metade de baixo vazia por ≥ 2 amostras");
  assert.equal(emptyBands([half(1)]).length, 0, "uma amostra só (transição) não reprova");
  assert.equal(emptyBands([full(1), full(1.5)]).length, 0);
});

test("timeline dirigida: planos com a duração da direção, fala encaixada com pausas, nunca cortada; teto respeitado", async () => {
  const { directedTimeline, transitionFrames, previewFrames } = await import(`${P}/programmatic-brief.js`);
  const lines = [{ from: 0, to: 1.5 }, { from: 1.7, to: 3.2 }, { from: 3.4, to: 5 }];
  const t = directedTimeline(lines, [2.2, 2.4, 4]);
  assert.deepEqual(t.shots.map((s) => +(s.end - s.start).toFixed(2)), [2.2, 2.4, 4], "a direção manda na duração (dentro do limite de pausa)");
  assert.equal(t.total, 8.6);
  assert.deepEqual(t.placements.map((p) => p.at), [0.05, 2.38, 4.78], "cada fala entra logo depois do início do seu plano");
  // Plano de suspense longo sobre frase curta: a sobra depois da fala para em 1,0 s (pausa entre frases ≤ 1,4 s no
  // controle técnico); o último plano mantém o pedido (o fecho não tem fala depois).
  const long = directedTimeline(lines, [3, 4, 4]);
  assert.deepEqual(long.shots.map((s) => +(s.end - s.start).toFixed(2)), [2.55, 2.68, 4]);
  const gaps = long.placements.slice(1).map((p, i) => +(p.at - (long.placements[i].at + (lines[i].to - lines[i].from)) + 0.1).toFixed(2));
  assert.ok(gaps.every((g) => g <= 1.4), `pausas entre frases ${gaps.join(", ")} s`);
  const tight = directedTimeline(lines, [0.5, undefined, 1]);
  assert.ok(tight.shots.every((s, i) => s.end - s.start >= lines[i].to - lines[i].from), "plano nunca menor que a fala");
  const capped = directedTimeline(lines, [6, 6, 6], { maxTotal: 10 });
  assert.ok(capped.total <= 10.01 && capped.placements.every((p, i) => p.at + (lines[i].to - lines[i].from) <= capped.shots[i].end + 1e-6), "teto sem cortar a fala");
  const times = [{ start: 0, end: 3 }, { start: 3, end: 6 }];
  assert.deepEqual(transitionFrames(times, previewFrames(times)), [92, 97]);
});

test("juiz visual: crítica pior é descartada (fica a direção); roteiro fixo mantém a fala; reposição da locução chamada com os planos", async () => {
  const { produceProgrammaticVideo } = await import(`${P}/programmatic-production.js`);
  const brief = { brand: { name: "X", tone: "t", palette: {} }, idea: { title: "a", message: "b", cta: "c" }, facts: [], materials: [], seconds: 8, narration: true, script: [{ voice: "um dois" }, { voice: "tres quatro" }] };
  const code = (tag) => `import React from "react";\nimport { SCENE_TIMES, DURATION_SECONDS } from "../lib/vorix/timing";\nexport const DURATION_IN_FRAMES = Math.round(DURATION_SECONDS * 30);\nexport const Video: React.FC = () => null; // ${tag}`;
  const out = (tag, voice = "outra fala") => ({ files: [{ path: "src/video/Video.tsx", content: code(tag) }], rationale: "r", critique: "", direction: { concept: "c", shots: [{ seconds: 4 }, { seconds: 5 }] }, components: [], skillsApplied: [], music: { choice: "x", mood: "elegant", reason: "" }, copy: { audience: "a", pain: "p", benefit: "b", hook: "h", cta: "c", scenes: [{ headline: "H1", voice }, { headline: "H2", voice }] } });
  const respaced = [];
  let finalCode = "";
  const r = await produceProgrammaticVideo(brief, {
    ask: async (stage) => ({ output: out(stage), usage: { inputTokens: 1000, cachedInputTokens: 0, outputTokens: 10 } }),
    judge: async () => ({ output: { better: "antes", antes: { composicao: 7, movimento: 7, criativa: 7, comercial: 7 }, depois: { composicao: 5, movimento: 5, criativa: 5, comercial: 5 }, reason: "a crítica deixou o quadro vazio" }, usage: { inputTokens: 500, cachedInputTokens: 0, outputTokens: 5 } }),
    renderPreview: async (_f, _fr, name) => ({ ok: true, sheet: `${name}.jpg` }),
    renderFinal: async (files) => { finalCode = files[0].content; return { ok: true, video: "v.mp4", luma: { fps: 30, values: Array(270).fill(80) } }; },
    narrate: async () => ({ audio: "voz.wav", seconds: 4, words: [{ word: "um", start: 0.1, end: 0.3 }, { word: "dois", start: 0.4, end: 0.7 }, { word: "tres", start: 1, end: 1.3 }, { word: "quatro", start: 1.4, end: 1.8 }] }),
    respace: async (audio, placements, total) => { respaced.push({ placements, total }); return { audio: "voz-respaced.wav" }; },
  });
  assert.equal(r.ok, true, JSON.stringify(r.blocked));
  assert.match(finalCode, /direcao/, "o juiz disse que a crítica piorou: fica a versão da direção");
  assert.ok(r.notes.some((n) => /juiz: a crítica PIOROU/.test(n)));
  assert.deepEqual(r.copy.scenes.map((s) => s.voice), ["um dois", "tres quatro"], "roteiro fixo");
  // 4 s pedidos sobre 0,7 s de fala deixariam 3 s de silêncio entre as frases: o plano para em fala + 1,0 s (1,75 s);
  // o último plano (fecho, sem fala depois) mantém os 5 s pedidos.
  assert.equal(respaced.length, 1); assert.equal(respaced[0].total, 6.75, "1,75 s (limite de pausa) + 5 s pedidos pela direção");
  assert.deepEqual(r.sceneTimes.map((s) => [s.start, s.end]), [[0, 1.75], [1.75, 6.75]]);
  assert.equal(r.narration.audio, "voz-respaced.wav");
  assert.ok(r.narration.words[2].start > 1.75, "a 2ª fala começa dentro do 2º plano");
  assert.ok(r.narration.words[2].start - r.narration.words[1].end <= 1.4, "pausa entre frases dentro do controle técnico");
});

test("obstrução do produto nos quadros: bloco preto da prova C reprova; degradê, rótulo pequeno e texto encostado não; logo sobre a estampa reprova", async () => {
  const { reviewObstruction } = await import(`${P}/render-review.js`);
  const mats = [{ file: "M1.png", kind: "photo", print: { x: 0.34, y: 0.25, w: 0.38, h: 0.23 } }, { file: "M3.png", kind: "logo" }];
  const photo = { src: "M1.png", x: 0, y: 0, w: 1080, h: 1440, o: 1, z: 5, clip: { x: 0, y: 0, w: 1080, h: 1440 } };
  // estampa na tela ≈ x 367–778, y 360–691
  const sample = (t, extra) => ({ t, items: extra.items ?? [], imgs: [photo, ...(extra.imgs ?? [])], blocks: extra.blocks ?? [] });
  const black = { x: 300, y: 330, w: 520, h: 400, o: 1, z: 9, color: "rgb(0, 0, 0)" };
  const r = reviewObstruction([sample(1, { blocks: [black] }), sample(1.5, { blocks: [black] })], mats);
  assert.equal(r.length, 1); assert.equal(r[0].kind, "bloco opaco"); assert.ok(r[0].cover > 0.9);
  assert.equal(reviewObstruction([sample(1, { blocks: [black] })], mats).length, 0, "uma amostra (transição) não reprova");
  assert.equal(reviewObstruction([sample(1, { blocks: [{ ...black, z: 1 }] }), sample(1.5, { blocks: [{ ...black, z: 1 }] })], mats).length, 0, "fundo ATRÁS do produto não é obstrução");
  const label = { text: "A", x: 380, y: 640, w: 60, h: 60, fs: 60, o: 1, vis: 1, z: 9 };
  assert.equal(reviewObstruction([sample(1, { items: [label] }), sample(1.5, { items: [label] })], mats).length, 0, "rótulo pequeno é intencional");
  const logo = { src: "M3.png", x: 400, y: 400, w: 300, h: 300, o: 1, z: 9 };
  const rl = reviewObstruction([sample(1, { imgs: [logo] }), sample(1.5, { imgs: [logo] })], mats);
  assert.equal(rl[0]?.kind, "logo");
});

test("publicabilidade absoluta: defeito medido reprova mesmo com nota alta; camada < 7 ou comercial < 8 reprova", async () => {
  const { publishable, assessFrames } = await import(`${P}/programmatic-brief.js`);
  const l = (score) => ({ score, issues: [] });
  const good = { tecnica: l(9), composicao: l(8.5), movimento: l(8), criativa: l(8), comercial: l(8.5), publicavel: true, reason: "ok" };
  assert.equal(publishable(good, []).publishable, true);
  assert.equal(publishable(good, ["região OPACA cobre 90% do produto"]).publishable, false, "a IA não anula o medido");
  assert.equal(publishable({ ...good, movimento: l(6.5) }, []).publishable, false);
  assert.equal(publishable({ ...good, comercial: l(7.5) }, []).publishable, false);
  assert.equal(publishable(undefined, []).publishable, false);
  assert.equal(assessFrames(8).length, 12);
});

test("texto fora do quadro: empurrão de transição (1 amostra) e texto mascarado não reprovam; persistente reprova", async () => {
  const { reviewLayout } = await import(`${P}/render-review.js`);
  const at = (t, x, vis = 1) => ({ t, items: [{ text: "Conta nos comentários.", x, y: 900, w: 500, h: 80, fs: 66, o: 1, vis }] });
  assert.equal(reviewLayout([at(9, 900), at(9.5, 400)]).overflow.length, 0, "uma amostra de transição");
  assert.equal(reviewLayout([at(9, 900, 0), at(9.5, 900, 0)]).overflow.length, 0, "escondido pela máscara");
  assert.equal(reviewLayout([at(9, 900), at(9.5, 900)]).overflow.length, 1, "persistente");
});

test("zona da interface: texto entrando por máscara conta só a parte visível; texto realmente na base reprova", async () => {
  const { reviewLayout } = await import(`${P}/render-review.js`);
  const masked = (t) => ({ t, items: [{ text: "várias cores", x: 80, y: 1500, w: 600, h: 140, fs: 92, o: 1, vis: 0.3, visible: { x: 80, y: 1500, w: 600, h: 40 } }] });
  assert.equal(reviewLayout([masked(0.5), masked(1)]).unsafe.length, 0, "a parte escondida pela máscara não está na zona");
  const real = (t) => ({ t, items: [{ text: "várias cores", x: 80, y: 1560, w: 600, h: 120, fs: 92, o: 1, vis: 1 }] });
  assert.equal(reviewLayout([real(0.5), real(1)]).unsafe.length, 1);
});

test("plano de cenas: material validado, fecho obrigatório no fim, textos quebrados e código só com a família", async () => {
  const { normalizePlan, planToCode, wrapText, familyPlanSchema } = await import(`${P}/family-plan.js`);
  const materials = [{ file: "M1.png", kind: "photo", label: "camiseta marrom — estampa" }, { file: "M2.png", kind: "photo", label: "camiseta verde-militar — estampa" }, { file: "estampa-E1-M1.png", kind: "print_cutout", of: "M1.png" }, { file: "M1-close.jpg", kind: "detail", of: "M1.png" }, { file: "M4.png", kind: "logo" }];
  const brief = { brand: { name: "CMKV", tone: "", palette: {} }, idea: { title: "t", message: "m", cta: "Veja no site." }, facts: [], materials, seconds: 13, narration: true };
  const S = (o) => ({ composition: "ModaHero", why: "w", voice: "v", seconds: 3, enter: "push-up", material: null, texture: null, items: [], eyebrow: null, title: null, action: null, side: null, scale: null, zoom: null, focusX: null, focusY: null, pullTo: null, intensity: null, active: null, motion: "m", ...o });
  const plan = { concept: "c", artDirection: "a", critique: "", hook: "h", cta: "Veja no site", music: { choice: "x", mood: "elegant", reason: "r" }, scenes: [
    S({ composition: "ModaDetalhe", enter: "push-left", material: "M1-close.jpg", title: "Uma estampa, muitas cores" }),
    S({ composition: "ModaColecao", items: ["M1.png", "inexistente.png"] }),
    S({ composition: "ModaHero", material: "inexistente.png", title: "Peça" }),
  ] };
  const n = normalizePlan(plan, brief, { family: "moda", exclude: ["ModaComparar"] });
  assert.equal(n.plan.scenes[0].enter, "cut", "a primeira cena entra por corte");
  assert.equal(n.plan.scenes[0].material, "M1-close.jpg", "o detalhe aceita o close real");
  assert.equal(n.plan.scenes[0].title, "Uma estampa,\nmuitas cores", "duas linhas equilibradas");
  assert.deepEqual(n.plan.scenes[1].items, ["M1.png", "M2.png"], "itens inválidos → fotos reais");
  assert.equal(n.plan.scenes.at(-1).composition, "ModaFechamento", "fecho comercial obrigatório no fim");
  assert.ok(n.adjustments.length >= 2, "ajustes do sistema registrados");
  const code = planToCode(n.plan, materials);
  assert.match(code, /from "\.\.\/lib\/vorix\/families\/moda"/);
  assert.match(code, /labels=\{\["marrom","verde-militar"\]\}/);
  assert.doesNotMatch(code, /inexistente/);
  assert.equal(wrapText("Veja todas as cores no site", 13, 3), "Veja todas as\ncores no site");
  assert.deepEqual(familyPlanSchema(["ModaHero"]).properties.scenes.items.properties.composition.enum, ["ModaHero"]);
});

test("sincronia musical: cortes na batida, impacto na entrada do fecho quando alcança, e faixa sem impacto não quebra", async () => {
  const { syncToMusic } = await import(`${P}/music-sync.js`);
  const beat = 0.5;
  const a = { bpm: 120, beatSeconds: beat, phase: 0, bars: Array.from({ length: 20 }, (_, i) => i * 2), barEnergy: Array(20).fill(0.8), impacts: [{ at: 16, jump: 0.4, energy: 1 }], seconds: 40 };
  const r = syncToMusic("t", a, [2.4, 3.6, 4.1, 4, 4]);
  assert.equal(r.onBeat.cuts, r.onBeat.total, "toda virada cai na batida");
  assert.ok(r.startAt >= 0);
  assert.equal(r.times.length, 5);
  assert.equal(r.impact?.scene, 4, "o impacto da faixa entra junto com o fecho");
  assert.ok(r.times.every((t) => t.end - t.start >= 1.2));
  assert.equal(r.times.at(-1).end, r.seconds);
  const flat = syncToMusic("t", { ...a, impacts: [] }, [3, 3, 3]);
  assert.equal(flat.startAt, 0);
  assert.equal(flat.impact, undefined);
});

test("família de campanha: só entra quando pedida; fecho integrado; textos e efeitos validados; código importa a família", async () => {
  const { normalizePlan, planToCode, allowedOf } = await import(`${P}/family-plan.js`);
  assert.ok(allowedOf({ family: "moda" }).every((k) => !k.startsWith("Camp")), "moda não muda com a nova família");
  const materials = [{ file: "M1.png", kind: "photo", label: "a" }, { file: "M2.png", kind: "photo", label: "b" }, { file: "M3.png", kind: "logo" }];
  const brief = { brand: { name: "X", tone: "", palette: {} }, idea: { title: "t", message: "m", cta: "Explore." }, facts: [], materials, seconds: 18, narration: false };
  const S = (o) => ({ composition: "CampImpacto", why: "w", voice: "", seconds: 3, enter: "cut", material: "M1.png", texture: null, items: [], eyebrow: null, title: null, action: null, side: null, scale: null, zoom: null, focusX: null, focusY: null, pullTo: null, intensity: null, active: null, motion: "m", words: ["UM", "DOIS"], move: "dolly-in", sfx: "impact", ...o });
  const plan = { concept: "c", artDirection: "a", critique: "", hook: "h", cta: "Explore.", music: { choice: "x", mood: "pop", reason: "r" }, scenes: [S({}), S({ composition: "CampRitmo", enter: "flash", items: ["M1.png", "M2.png"], sfx: "invalido", move: "invalido" }), S({ composition: "CampAssinatura", enter: "push-up", items: ["M2.png"], title: "Assinatura da marca.", action: "Explore." })] };
  const n = normalizePlan(plan, brief, { family: "campanha", exclude: ["ModaFechamento"] });
  assert.equal(n.plan.scenes.at(-1).composition, "CampAssinatura");
  assert.equal(n.plan.scenes[1].sfx, null);
  assert.equal(n.plan.scenes[1].move, null);
  const code = planToCode(n.plan, materials);
  assert.match(code, /families\/campanha"/);
  assert.doesNotMatch(code, /families\/moda"/);
  assert.match(code, /logo="M3\.png"/);
});

test("régua absoluta: 7,9 em qualquer camada não é publicável", async () => {
  const { publishable, temporalFrames, timingModule } = await import(`${P}/programmatic-brief.js`);
  const l = (score) => ({ score, issues: [] });
  const ok = { tecnica: l(8), composicao: l(8), movimento: l(8), criativa: l(8), comercial: l(8), publicavel: true, reason: "" };
  assert.equal(publishable(ok, []).publishable, true);
  assert.equal(publishable({ ...ok, criativa: l(7.9) }, []).publishable, false);
  assert.ok(temporalFrames([{ start: 0, end: 3 }, { start: 3, end: 6 }], 6).includes(Math.round(3.08 * 30)), "há quadros dentro da passagem");
  assert.match(timingModule([{ start: 0, end: 2 }], 2, [0, 0.5]), /BEATS: readonly number\[\] = \[0,0\.5\]/);
});

test("trava de publicação: veredito preso à versão julgada (código, render, fonte, áudio, MP4 final); todos os caminhos passam por ela", async () => {
  const { publicationGuard, publishBlock, versionPublishBlock, codeSha, audioSha, humanReviewRequired } = await import(`${P}/publication-guard.js`);
  const code = [{ path: "src/video/Video.tsx", content: "a" }], sceneTimes = [{ start: 0, end: 2 }];
  const audio = { narration: true, voice: "pf_dora", music: { mode: "library", trackId: "t1", startAt: 1.5 }, sfx: [{ at: 1, kind: "whoosh" }] };
  const narration = { script: "Tem ideia que merece sair.", voice: "pf_dora", engine: "kokoro", model: "kokoro-v1.0" };
  const base = { code, sceneTimes, audio, narration };
  const ev = { publishable: true, minLayer: 8, codeSha: codeSha(code, sceneTimes), renderSha: "r1", sourceSha: "s1", audioSha: audioSha(base) };
  const review = { failed: [], manual: ["voice-naturalness", "mix-quality"] };
  const ok = { ...base, evaluation: ev, finish: { sourceSha: "s1", finalSha: "f1", audioReview: review } };
  assert.equal(publishBlock(ok), null);
  assert.equal(publishBlock(ok, { finalSha: "f1" }), null);
  assert.equal(publishBlock(undefined), null, "vídeo não programático não muda");
  assert.equal(versionPublishBlock({ strategy: "edit" }), null, "outros tipos de conteúdo seguem como antes");
  assert.equal(versionPublishBlock(undefined, { sourceKeys: ["t/w/video-src.mp4"] }), null, "fonte que não é render programático: não afeta");
  // CONTRAPROVA: cada elo trocado derruba a aprovação.
  const cases = {
    "sem veredito": { ...base },
    "reprovado": { ...ok, evaluation: { ...ev, publishable: false, reasons: ["x"] } },
    "publishable string": { ...ok, evaluation: { ...ev, publishable: "true" } },
    "código": { ...ok, code: [{ path: "src/video/Video.tsx", content: "b" }] },
    "tempos": { ...ok, sceneTimes: [{ start: 0, end: 3 }] },
    "música trocada": { ...ok, audio: { ...audio, music: { ...audio.music, trackId: "t2" } } },
    "trecho da música": { ...ok, audio: { ...audio, music: { ...audio.music, startAt: 2 } } },
    "ganho da música": { ...ok, audio: { ...audio, musicGainDb: -9 } },
    "efeito sonoro": { ...ok, audio: { ...audio, sfx: [{ at: 1, kind: "impact" }] } },
    "texto da locução": { ...ok, narration: { ...narration, script: "Outra fala." } },
    "voz": { ...ok, narration: { ...narration, voice: "pm_alex" } },
    "locução desligada": { ...ok, audio: { ...audio, narration: false }, narration: undefined },
    "veredito antigo sem áudio": { ...ok, evaluation: { ...ev, audioSha: undefined } },
    "veredito sem render": { ...ok, evaluation: { ...ev, renderSha: undefined } },
    "fonte não veio do render julgado": { ...ok, evaluation: { ...ev, sourceSha: undefined } },
    "fechou outra fonte (material/parâmetro trocado)": { ...ok, finish: { sourceSha: "s2", finalSha: "f1", audioReview: review } },
    "outra versão do modelo de voz": { ...ok, narration: { ...narration, model: "kokoro-v1.1" } },
    "outro motor de voz": { ...ok, narration: { ...narration, engine: "qwen3-tts-1.7b-voicedesign" } },
    "avaliação objetiva do áudio não executada": { ...ok, finish: { sourceSha: "s1", finalSha: "f1" } },
    "áudio final reprovado na medição": { ...ok, finish: { sourceSha: "s1", finalSha: "f1", audioReview: { failed: ["audio-clipping"], manual: [] } } },
    "sem fechamento registrado": { ...ok, finish: undefined },
    "fechamento sem final": { ...ok, finish: { sourceSha: "s1", audioReview: review } },
  };
  for (const [name, bad] of Object.entries(cases)) {
    assert.ok(publishBlock(bad), `deveria bloquear: ${name}`);
    assert.equal(publicationGuard({ programmatic: bad }, "run").action, "block", `piloto: ${name}`);
    assert.equal(publicationGuard({ programmatic: bad }, "redo").action, "block", `refação: ${name}`);
    assert.equal(publicationGuard({ programmatic: bad }, "approval").action, "note", `a pessoa decide: ${name}`);
  }
  assert.ok(publishBlock(ok, { finalSha: "f2" }), "MP4 final trocado no storage");
  // Metadados AUSENTES: rascunho que se declara programático ou fonte programática na fila → bloqueia.
  assert.ok(versionPublishBlock({ strategy: "programmatic" }));
  assert.ok(versionPublishBlock({}, { sourceKeys: ["tenant/ws/programmatic-0123456789abcdef01234567.mp4"] }));
  assert.ok(versionPublishBlock(null, { sourceKeys: ["tenant/ws/programmatic-0123456789abcdef01234567.mp4"] }));
  assert.equal(publicationGuard({ strategy: "programmatic" }, "run").action, "block");
  // Voz e mixagem: subjetivo = aprovação humana obrigatória (vídeo sem áudio não precisa).
  assert.match(humanReviewRequired(ok), /aprovação humana/);
  assert.equal(humanReviewRequired({ ...ok, audio: { narration: false, music: { mode: "none" } }, narration: undefined }), null);
  const beSrc = readFileSync("scripts/editorial/codex-social-backend.mjs", "utf8");
  const hr = beSrc.indexOf("const humanAudio = humanReviewRequired(version.draft?.programmatic);");
  assert.ok(hr > 0 && hr < beSrc.indexOf("c.social.posts.create", hr) && /whatsapp_approval_rules/.test(beSrc.slice(hr, hr + 600)), "sem regra de aprovação ligada, vídeo com áudio não segue direto");
  // Nenhum ponto do piloto que agenda fica sem a trava antes, e o backend confere de novo ANTES de guardar mídia ou criar o post.
  const src = readFileSync("scripts/editorial/codex-social-video.mjs", "utf8");
  const calls = [...src.matchAll(/action: [^,]*"video_schedule"/g)].map((m) => m.index);
  assert.equal(calls.length, 4, "ponto novo de agendamento precisa entrar neste teste");
  for (const at of calls) { const fn = src.lastIndexOf("\nasync function ", at); assert.ok(src.slice(fn, at).includes("await publishGuard("), `agendamento sem trava em ${at}`); }
  assert.match(src, /publicationGuard\(status\?\.draft, guardMode, \{ sourceKeys: \[status\?\.programmaticSource, \.\.\.\(status\?\.motionSources/, "o piloto passa a versão inteira e as fontes");
  const be = readFileSync("scripts/editorial/codex-social-backend.mjs", "utf8");
  const sched = be.indexOf('requireCondition(mode === "video_schedule" || mode === "video_validate"');
  const gate = be.indexOf("versionPublishBlock(version.draft, {", sched), hash = be.indexOf("const sha256 = createHash", sched);
  assert.ok(gate > hash && gate < be.indexOf("c.objectStorage.put", sched) && gate < be.indexOf("c.social.posts.create", sched), "backend: depois de medir os bytes, antes de guardar/publicar");
  assert.match(be.slice(gate, gate + 300), /finalSha: sha256/);
  // O worker registra os elos medidos nos bytes (não declarados pelo pacote).
  const worker = readFileSync("src/application/video-editing/process-video-version.ts", "utf8");
  assert.match(worker, /sourceSha: await sha\(sourcePath\), finalSha: await sha\(output\)/);
  assert.ok(worker.includes('audioReview: { failed: done.checks.filter((c) => AUDIO_CHECK_IDS.has(c.id) && c.status === "fail")'), "o worker registra a avaliação objetiva do áudio (medida)");
});

test("rascunho do vídeo: veredito ligado ao render julgado e ao áudio declarado; refação e correção nunca herdam", async () => {
  const { programmaticDraft, redoDraft, audioShaOf, verdictFor } = await import("../scripts/editorial/programmatic-video-host.mjs");
  const { publishBlock, codeSha, audioSha } = await import(`${P}/publication-guard.js`);
  const code = [{ path: "src/video/Video.tsx", content: "x" }], sceneTimes = [{ scene: 0, start: 0, end: 4, voice: "" }];
  const narration = { audio: "/tmp/v.wav", script: "Uma fala.", seconds: 3, words: [], coverage: 1 };
  const result = { seconds: 4, usage: { calls: 1, inputTokens: 1, cachedInputTokens: 0, outputTokens: 1, aiMs: 1 }, notes: [], transitions: { dips: [], measured: true }, copy: { hook: "", cta: "", scenes: [] }, code, sceneTimes, narration,
    evaluation: { publishable: true, minLayer: 8, reasons: [], codeSha: codeSha(code, sceneTimes), renderSha: "r1" }, packagedRenderSha: "r1" };
  const audio = { music: { mode: "library", trackId: "t", startAt: 1.5 }, sfx: [{ at: 1, kind: "whoosh" }] };
  const d = programmaticDraft(result, { audio, voice: "v", sourceSha: "s1" }).programmatic;
  assert.deepEqual(d.audio.sfx, audio.sfx); assert.equal(d.audio.music.startAt, 1.5);
  assert.equal(d.evaluation.audioSha, audioSha(d), "host e trava calculam o mesmo hash do áudio");
  assert.equal(audioShaOf(JSON.parse(JSON.stringify(d))), audioSha(d), "o hash sobrevive ao armazenamento (JSON)");
  const finished = { ...d, finish: { sourceSha: "s1", finalSha: "f1", audioReview: { failed: [], manual: [] } } };
  assert.equal(d.narration.engine, "kokoro"); assert.match(d.narration.model, /kokoro-v1\.0/);
  assert.equal(publishBlock(finished, { finalSha: "f1" }), null);
  assert.ok(publishBlock({ ...finished, code: [{ ...code[0], content: "y" }] }), "outro código não herda o veredito");
  assert.ok(publishBlock(programmaticDraft({ ...result, evaluation: undefined }, { audio, voice: "v", sourceSha: "s1" }).programmatic));
  // Empacotado de OUTRO render (ex.: correção externa sobre o mesmo resultado): a fonte não recebe o carimbo.
  const other = programmaticDraft({ ...result, packagedRenderSha: "r2" }, { audio, voice: "v", sourceSha: "s1" }).programmatic;
  assert.equal(other.evaluation.sourceSha, undefined);
  assert.ok(publishBlock({ ...other, finish: { sourceSha: "s1", finalSha: "f1", audioReview: { failed: [], manual: [] } } }));
  assert.equal(verdictFor({ evaluation: { publishable: true, minLayer: 8 }, packagedRenderSha: undefined }, { audio: {} }, "s").sourceSha, undefined, "sem renderSha não há elo");
  // REFAÇÃO só de música / só de voz / só de texto da locução: antes herdava o veredito (mesmo código); agora não.
  const previousDraft = { strategy: "programmatic", programmatic: finished };
  for (const redo of [
    { kind: "audio", music: { mode: "library", trackId: "t2" } },
    { kind: "voice", voice: "pm_alex", narration: { script: "Uma fala.", seconds: 3, words: [] } },
    { kind: "narration", narration: { script: "Outra fala.", seconds: 3, words: [] } },
  ]) {
    const r = redoDraft(previousDraft, { ...redo, seconds: 4, code, copy: result.copy, usage: result.usage, notes: [], classification: { targets: [], scenes: [] }, steps: [], plan: { reuse: [] } }, "motivo");
    assert.equal(r.programmatic.evaluation, undefined, `refação ${redo.kind} não herda o veredito`);
    assert.equal(r.programmatic.finish, undefined, `refação ${redo.kind} não herda o fechamento`);
    assert.ok(publishBlock(r.programmatic));
  }
  // Correção pela revisão editorial: o piloto zera o veredito antes de enfileirar.
  const pilot = readFileSync("scripts/editorial/codex-social-video.mjs", "utf8");
  // Correção: o veredito só segue HERDADO de forma explícita (hashes do novo código/render + indicadores medidos de novo).
  assert.match(pilot, /const next = \{ \.\.\.current, video: r\.video,/);
  assert.match(pilot, /next\.evaluation = await host\.inheritEvaluation\(current, next, result\.indicatorsFor, origin\)/);
  assert.match(pilot, /programmaticDraft\(r, .*sourceSha: uploaded\.sha256/);
  const host = readFileSync("scripts/editorial/programmatic-video-host.mjs", "utf8");
  assert.match(host, /result\.evaluation = \{ \.\.\.result\.evaluation, renderSha: await fileSha\(result\.video\) \}/);
  assert.match(host, /result\.packagedRenderSha = await fileSha\(join\(dir, "video\.mp4"\)\)/);
});

test("biblioteca: máscara de texto e contorno só na base compartilhada (defeito corrigido não volta por outra família)", () => {
  const dir = "assets/video-kit/src/lib/vorix/families";
  for (const f of readdirSync(dir)) {
    const src = readFileSync(join(dir, f), "utf8");
    assert.doesNotMatch(src, /overflow: "hidden", padding: "0?\.\d+em/, `${f}: máscara de texto própria`);
    if (f === "campanha.tsx") assert.doesNotMatch(src, /WebkitTextStroke/, "contorno fino não tem contraste garantido");
    assert.match(src, /from "\.\.\/layout"/);
  }
  const layout = readFileSync("assets/video-kit/src/lib/vorix/layout.tsx", "utf8");
  assert.ok(Number(/MASK_PAD = ([\d.]+)/.exec(layout)[1]) * 2 + Number(/LINE = ([\d.]+)/.exec(layout)[1]) >= 1.5, "folga para a fonte mais alta do kit");
});

test("biblioteca genérica: 2 a 8 cenas em qualquer ordem, com repetição; o contrato não traz frase de briefing", async () => {
  const { normalizePlan, planToCode, FAMILY_SCENES, familyPlanSchema } = await import(`${P}/family-plan.js`);
  assert.doesNotMatch(JSON.stringify(FAMILY_SCENES), /NÃO VISTA|COMUM|SEU ESTILO|SUAS REGRAS|VISTA SUA|EXPLORE A/i);
  assert.equal(familyPlanSchema().properties.scenes.maxItems, 8);
  const materials = [{ file: "M1.png", kind: "photo" }, { file: "M2.png", kind: "photo" }, { file: "C1.png", kind: "print_cutout", of: "M1.png" }, { file: "L.png", kind: "logo" }];
  const brief = { brand: { name: "X", tone: "", palette: {} }, idea: { title: "t", message: "m", cta: "Ir" }, facts: [], materials, seconds: 15, narration: false };
  const S = (composition, o = {}) => ({ composition, why: "w", voice: "", seconds: 2.5, enter: "push-up", material: "M1.png", texture: null, items: ["M1.png", "M2.png"], eyebrow: null, title: null, action: "Ir", side: null, scale: null, zoom: null, focusX: null, focusY: null, pullTo: null, intensity: null, active: null, motion: "m", words: [], move: null, sfx: null, ...o });
  for (const order of [["CampRitmo", "CampAssinatura"], ["ModaHero", "CampImpacto", "ModaFechamento"], ["CampManifesto", "CampImpacto", "CampImpacto", "ModaEstampa", "CampRitmo", "CampRevelacao", "ModaHero", "CampAssinatura"]]) {
    const n = normalizePlan({ concept: "c", artDirection: "", critique: "", hook: "", cta: "Ir", music: { choice: "x", mood: "pop", reason: "" }, scenes: order.map((c) => S(c, c === "CampManifesto" ? { words: ["UM"], texture: "C1.png" } : c === "ModaEstampa" ? { material: "C1.png" } : {})) }, brief, { family: "campanha" });
    assert.deepEqual(n.plan.scenes.map((s) => s.composition), order);
    assert.deepEqual(n.plan.scenes.filter((s) => s.composition === "CampImpacto").flatMap((s) => s.words), [], "texto é opcional");
    if (order[0] === "CampManifesto") assert.match(planToCode(n.plan, materials), /cutout=\{"C1\.png"\}/, "3ª camada com o recorte da MESMA foto");
  }
  const other = normalizePlan({ concept: "c", artDirection: "", critique: "", hook: "", cta: "", music: { choice: "x", mood: "pop", reason: "" }, scenes: [S("CampManifesto", { material: "M2.png", texture: "C1.png", words: ["A"] }), S("CampAssinatura")] }, brief, { family: "campanha" });
  assert.equal(other.plan.scenes[0].texture, null, "recorte de outra peça nunca entra");
});

test("medição: fundo desfocado não é produto; texto sobre o desenho e marca atrasada reprovam; persistência por tempo", async () => {
  const { reviewObstruction, reviewLayout, brandDelay } = await import(`${P}/render-review.js`);
  const mats = [{ file: "M1.png", kind: "photo", print: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 } }, { file: "L.png", kind: "logo" }];
  const run = (img, n = 12) => Array.from({ length: n }, (_, k) => ({ t: k * 0.1, items: [{ text: "GANCHO", x: 400, y: 900, w: 300, h: 120, fs: 100, o: 1, vis: 1, z: 9 }], imgs: [{ src: "M1.png", x: 0, y: 0, w: 1080, h: 1920, o: 1, z: 1, ...img }], blocks: [] }));
  assert.equal(reviewObstruction(run({}), mats)[0]?.kind, "texto", "texto pequeno inteiro sobre o desenho reprova");
  assert.equal(reviewObstruction(run({ blur: 40 }), mats).length, 0);
  const base = (n) => Array.from({ length: n }, (_, k) => ({ t: k * 0.1, items: [{ text: "palavra", x: 100, y: 1700, w: 300, h: 90, fs: 80, o: 1, vis: 1 }] }));
  assert.equal(reviewLayout(base(4)).unsafe.length, 0, "0,3 s = entrada"); assert.equal(reviewLayout(base(7)).unsafe.length, 1);
  const close = (from) => Array.from({ length: 20 }, (_, k) => ({ t: 10 + k * 0.1, items: [], imgs: k * 0.1 >= from ? [{ src: "L.png", x: 0, y: 0, w: 300, h: 100, o: 1 }] : [] }));
  assert.equal(brandDelay(close(0), 10, ["L.png"]), 0); assert.ok(brandDelay(close(0.9), 10, ["L.png"]) > 0.8);
});

test("modo plano: plano vetado/descartado nunca vira base da correção nem efeito sonoro do vídeo escolhido", async () => {
  const { produceProgrammaticVideo } = await import(`${P}/programmatic-production.js`);
  const S = (sfx, o = {}) => ({ composition: "CampImpacto", why: "w", voice: "", seconds: 3, enter: "cut", material: "M1.png", texture: null, items: ["M1.png", "M2.png"], eyebrow: null, title: "T", action: "Explore", side: null, scale: null, zoom: null, focusX: null, focusY: null, pullTo: null, intensity: null, active: null, motion: "m", words: ["UM"], move: null, sfx, ...o });
  const mk = (sfx) => ({ concept: sfx, artDirection: "", critique: "", hook: "h", cta: "Explore", music: { choice: "t", mood: "pop", reason: "" }, scenes: [S(sfx), S(sfx), S(null, { composition: "CampAssinatura" })] });
  const usage = { inputTokens: 1, cachedInputTokens: 0, outputTokens: 1 };
  const prompts = {};
  // prévia com defeito medido (texto na base) → há crítica; o juiz veta; o julgamento reprova; a correção não melhora
  const bad = [0, 0.5, 1].map((t) => ({ t, items: [{ text: "palavra", x: 100, y: 1700, w: 300, h: 90, fs: 80, o: 1, vis: 1 }], imgs: [], blocks: [] }));
  const l = { score: 6, issues: ["x"] };
  const r = await produceProgrammaticVideo({ brand: { name: "X", tone: "", palette: {} }, idea: { title: "t", message: "m", cta: "Explore" }, facts: [], materials: [{ file: "M1.png", kind: "photo" }, { file: "M2.png", kind: "photo" }, { file: "L.png", kind: "logo" }], seconds: 9, narration: false, music: { mode: "choose", catalog: [{ id: "t", title: "t", mood: "pop" }] } }, {
    ask: async () => { throw new Error("não usa código livre"); },
    askPlan: async (stage, prompt) => { prompts[stage] = prompt; return { output: mk(stage === "direcao" ? "whoosh" : stage === "critica" ? "tick" : "impact"), usage }; },
    judge: async () => ({ output: { better: "antes", antes: {}, depois: {}, reason: "pior" }, usage }),
    assess: async () => ({ output: { tecnica: l, composicao: l, movimento: l, criativa: l, comercial: l, publicavel: false, reason: "não" }, usage }),
    renderPreview: async (_f, _fr, name) => ({ ok: true, sheet: `${name}.jpg`, layout: bad }),
    renderFinal: async () => ({ ok: true, video: "v.mp4", luma: { fps: 30, values: Array(270).fill(80) } }),
  }, { family: { family: "campanha" }, measuredCorrections: 0 });
  assert.equal(r.ok, true, JSON.stringify(r.blocked));
  assert.ok(prompts.critica, "houve crítica (e foi vetada)");
  const corr = Object.keys(prompts).find((k) => k.startsWith("correcao"));
  assert.match(prompts[corr], /"concept":"whoosh"/, "a correção parte do plano ESCOLHIDO");
  assert.doesNotMatch(prompts[corr], /"concept":"tick"/, "nunca do plano vetado");
  assert.deepEqual([...new Set(r.sfx.map((e) => e.kind))], ["whoosh"], "o áudio é o do vídeo escolhido");
});

test("estúdio de campanha: clichê, número inventado, material inexistente e voz impossível barram antes do render; júri não é aprovação", async () => {
  const { checkStudio, studioReady, speechSeconds, syllables, studioPrompt, STUDIO_AXES } = await import(`${P}/campaign-studio.js`);
  const brief = { brand: { name: "X" }, idea: { title: "t", message: "m" }, facts: ["faz camiseta com a arte do cliente"], materials: [{ id: "M1", what: "foto" }], seconds: { min: 15, max: 20 }, narration: true };
  assert.match(studioPrompt(brief), /NÃO CADASTRADO/, "perfil vazio fica explícito, não vira invenção");
  const r = (name, language, idea) => ({ name, insight: "", idea, promise: "", language, hook: "", device: name, film: `${name} ${idea}`, brand_fit: "", differentiator: "nenhum", risk: "", materials: ["M1"] });
  const beat = (o) => ({ seconds: 4, show: "a peça", say: "", write: "", hear: "", feel: "", why: "", ...o });
  const good = { audience: "", tension: "", routes: [r("bilhete", "storytelling", "guardado na gaveta"), r("troca", "motion_design", "estampa muda"), r("conversa", "emocional", "pergunta do vizinho")], chosen: 0, why: "", key_moment: "", cta: "Manda sua arte", missing: [],
    script: [beat({ say: "Sabe aquele desenho que ficou na gaveta?" }), beat({ write: "ele lembra de você" }), beat({ say: "Tira de lá. Manda pra gente que volta vestindo alguém." }), beat({ write: "Manda sua arte" })],
    voice: { persona: "", intention: "", blocks: [{ text: "Sabe aquele desenho que ficou na gaveta?", speed: 0.98, pauseAfter: 0.5, stress: "gaveta" }, { text: "Tira de lá. Manda pra gente que volta vestindo alguém.", speed: 1, pauseAfter: 0, stress: "alguém" }] } };
  assert.deepEqual(checkStudio(good, brief).blocking, []);
  assert.ok(checkStudio({ ...good, cta: "Seu estilo, suas regras. 50 cores" }, brief).blocking.filter((x) => /clichê|número/.test(x)).length >= 2);
  // CONTEXTO: clichê dentro de uma ideia forte (linha com conteúdo próprio, no meio do filme) vai ao júri como alerta;
  // como chamada, fecho ou sozinho na linha, reprova. Número de alegação (preço, %, quantidade) reprova; narrativo alerta.
  const ctx = checkStudio({ ...good, script: [beat({ say: "Sabe aquele desenho que ficou na gaveta?" }), beat({ write: "o seu estilo de rabiscar no canto do caderno" }), ...good.script.slice(2)] }, brief);
  assert.ok(!ctx.blocking.some((x) => /clichê/.test(x)) && ctx.warnings.some((x) => /clichê em contexto/.test(x)), JSON.stringify(ctx));
  assert.ok(checkStudio({ ...good, script: [...good.script.slice(0, 3), beat({ write: "Seu estilo." })] }, brief).blocking.some((x) => /clichê como fecho/.test(x)));
  assert.ok(checkStudio({ ...good, script: [beat({ write: "seu estilo" }), ...good.script.slice(1)] }, brief).blocking.some((x) => /clichê sozinho/.test(x)));
  const narr = checkStudio({ ...good, script: [beat({ say: "Em 3 segundos você decide." }), ...good.script.slice(1)] }, brief);
  assert.ok(!narr.blocking.some((x) => /número/.test(x)) && narr.warnings.some((x) => /narrativo/.test(x)));
  assert.ok(checkStudio({ ...good, cta: "Peça já por R$ 49" }, brief).blocking.some((x) => /alegação/.test(x)));
  assert.ok(checkStudio({ ...good, cta: "Peça já, 60 reais" }, { ...brief, facts: [...brief.facts, "preço cadastrado: 60 reais"] }).blocking.every((x) => !/número/.test(x)), "número dos fatos passa");
  assert.ok(checkStudio({ ...good, routes: [{ ...good.routes[0], materials: ["filmagem"] }, ...good.routes.slice(1)] }, brief).blocking.some((x) => /material inexistente/.test(x)));
  assert.ok(checkStudio({ ...good, voice: { ...good.voice, blocks: [{ ...good.voice.blocks[0], speed: 1.5 }] } }, brief).blocking.some((x) => /sintetizador/.test(x)));
  assert.ok(checkStudio({ ...good, script: [beat({ say: "a ideia vira camiseta agora", write: "ideia vira camiseta" }), ...good.script] }, { ...brief, seconds: { min: 15, max: 21 } }).warnings.some((x) => /repete a fala/.test(x)));
  assert.equal(syllables("camiseta"), 4); assert.ok(speechSeconds(good.voice.blocks) > 3 && speechSeconds(good.voice.blocks) < 8);
  assert.ok(!STUDIO_AXES.includes("so_desta_marca") && ["gancho", "originalidade", "curiosidade", "identificacao", "desejo", "persuasao", "narrativa", "potencial_audiovisual", "relevancia_marca", "viabilidade"].every((k) => STUDIO_AXES.includes(k)));
  // Três conceitos de verdade: variação do mesmo (ou mesma linguagem nos três) bloqueia antes do júri.
  const same = { ...good, routes: [good.routes[0], { ...good.routes[0], name: "b", language: "motion_design" }, good.routes[2]] };
  assert.ok(checkStudio(same, brief).blocking.some((x) => /variações do mesmo/.test(x)));
  assert.ok(checkStudio({ ...good, routes: good.routes.map((r) => ({ ...r, language: "editorial" })) }, brief).blocking.some((x) => /mesma linguagem/.test(x)));
  // Uma linha comercial por filme: a outra fica explicitamente fora.
  assert.match(studioPrompt({ ...brief, line: { name: "Estampas prontas", message: "m", avoid: "personalização" } }), /LINHA COMERCIAL DESTE FILME: Estampas prontas.*NÃO trate de personalização/);
  assert.match(studioPrompt({ ...brief, brand: { name: "X", intelligence: "Posicionamento [CONFIRMADO pela empresa]: p" } }), /CONFIRMADO pela empresa/);
  const j = { ...Object.fromEntries(STUDIO_AXES.map((k) => [k, { score: 8, note: "" }])), best_route: 0, generic_test: "", cliches: "", verdict: "produzir", fix: [] };
  assert.equal(studioReady(j, []).ready, true); assert.equal(studioReady({ ...j, fala_natural: { score: 6.9, note: "soa IA" } }, []).ready, false);
  assert.equal(studioReady(j, ["clichê"]).ready, false); assert.equal(studioReady(undefined, []).ready, false);
  assert.equal(studioReady({ ...j, desejo: { score: 6.5, note: "" } }, []).ready, false, "régua 7 em TODOS os eixos (não foi afrouxada)");
});

test("Shot: entrada por movimento começa antes do plano e nunca deixa quadro vazio na virada (04/12/2026, CMKV)", () => {
  const src = readFileSync("assets/video-kit/src/lib/vorix/recipes.tsx", "utf8");
  // A lógica de antecipação (mesma fórmula do kit): só movimento, só com plano anterior, no máximo `overlap` quadros.
  const [, params, body] = /export const shotLead = \(([^)]*)\) => (\(.*?\));\r?\n/.exec(src);
  const lead = new Function(`return (${params.replace(/: \w+/g, "")}) => ${body}`)();
  assert.equal(lead("push-up", 467, 8), 8);
  assert.equal(lead("cut", 467, 8), 0);
  assert.equal(lead("flash", 467, 8), 0);
  assert.equal(lead("push-left", 0, 8), 0, "1º plano não tem anterior");
  assert.equal(lead("mask-up", 5, 8), 5);
  assert.match(src, /<Sequence from=\{at - lead\}/, "a sequência começa `lead` quadros antes");
  assert.match(src, /<Freeze frame=\{lead\} active=\{raw < lead\}><Sequence from=\{lead\}/, "conteúdo congelado no 1º quadro do plano durante a entrada");
  assert.match(src, /t: Math\.max\(0, f\) \/ FPS/, "useShot().t continua contando do início do plano");
});

test("vídeo aprovado pela pessoa (mesma versão e mesmo hash) pode ser publicado sem o veredito automático (04/12/2026)", () => {
  const be = readFileSync("scripts/editorial/codex-social-backend.mjs", "utf8");
  assert.match(be, /\["ready_for_review", "approved"\]\.includes\(version\.status\)/);
  assert.match(be, /q\.decision='approve' and p\.source_artifacts->0->'payload'->>'videoVersionId'=\$3 and p\.source_artifacts->0->'payload'->>'videoSha256'=\$4/, "a aprovação vale só para o arquivo exato");
  assert.match(be, /version\.status === "ready_for_review" \|\| Boolean\(humanApproval\)/, "versão aprovada sem pedido correspondente é recusada");
  assert.match(be, /request\.approvalOnly !== true && !humanApproval\) \{\s*const blocked = versionPublishBlock/, "sem aprovação humana a última porta continua valendo");
});
