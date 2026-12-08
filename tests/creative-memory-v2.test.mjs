import test from "node:test";
import assert from "node:assert/strict";
import { interpretRejection } from "../dist/application/creative-engine/feedback-interpretation.js";
import { buildCreativeMemory, memoryGuidance } from "../dist/application/creative-engine/creative-memory.js";

// Memória v2 (05/12/2026): motivos REAIS do histórico das 4 marcas (WhatsApp, 26/11 a 05/12/2026). Antes, a maioria
// caía em "imagem"/"texto" genéricos e toda queixa de imagem penalizava a linguagem visual usada na peça.

test("leitura dos motivos reais: cada queixa cai no que o cliente de fato disse", () => {
  const cat = (reason, n = 6) => interpretRejection(reason, { screenCount: n }).categories;
  assert.ok(cat("as imagens nao tem nada a ver com a escrita").includes("sem_relacao_texto"));
  assert.equal(interpretRejection("as imagens nao tem nada a ver com a escrita").changes.text, false, "o texto é a referência, não o alvo");
  assert.ok(cat("não entendi a imagem usada na arte, não têm referência ao texto").includes("sem_relacao_texto"));
  assert.ok(cat("não entendi a imagem usada na arte, não têm referência ao texto").includes("conceito_confuso"));
  assert.ok(cat("muito ruim o desenho na imagem, tem que se esforçar para entender", 1).includes("conceito_confuso"));
  assert.ok(cat("não ficou bom, era para parecer dinheiro na imagem? Porque nao tem algo na tela do celular?").includes("conceito_confuso"));
  assert.ok(cat("refaça essas imagens utilizando na tela do computador telas reais do vorix ….").includes("material_real"));
  assert.ok(cat("veja que aí os prints que foi utilizado as imagens que foram geradas pra colocar na arte não faz sentido que o texto sendo que poderia ter abrido o site e pegar essas informações diretamente no site fotos e tals").includes("material_real"));
  assert.ok(cat("ainda ficou um com o mesmo print do site em mais de uma imagem").includes("repeticao"));
  assert.ok(cat("as fotos utilizadas do site são todos o mesmo print, onde em algumas das imagens não faz nem sentido com o texto").includes("repeticao"));
  assert.ok(cat("o computador ficou estranho, parece um computador de brinquedo, imagem ficou meio tremida").includes("qualidade_imagem"));
  assert.ok(cat("ficou uma tripa a imagem no celular, ficou muito ruim").includes("qualidade_imagem"));
  assert.ok(cat("da pra melhorar a imagem, ficou um risco em cima da imagem, um quadrado").includes("qualidade_imagem"));
  assert.deepEqual(cat("a fonte continua aquela fonte fina, péssima", 1), ["tipografia"]);
  assert.equal(interpretRejection("pegue outra ideia do bolsão e exclua essa").noRedo, true, "Vorix 4J7Y: pediu outra pauta, não refação");
  assert.equal(interpretRejection("a imagem está fora de contexto").noRedo, false, "queixa não cancela a refação");
  assert.equal(interpretRejection("nesse post a imagem ficou vazia").oneOff, false, "queixa no post não é pedido pontual");
});

const at = (d) => `2026-12-0${d}T15:00:00Z`;
const raa = [
  ["9G3F", "as imagens nao tem nada a ver com a escrita", ["device_laptop", "browser_window", "device_laptop", "ui_focus", "device_laptop", "device_laptop"], "ra-030", 4],
  ["Y5EV", "as fotos utilizadas do site são todos o mesmo print, onde em algumas das imagens não faz nem sentido com o texto", ["device_laptop", "browser_window", "software_scene", "device_laptop", "ui_focus", "device_laptop"], "ra-034", 5],
  ["CG6B", "ainda ficou um com o mesmo print do site em mais de uma imagem", ["device_laptop", "device_laptop", "concept_metaphor", "browser_window", "device_laptop", "device_laptop"], "ra-034", 5],
  ["57NH", "garfo e faca não tem nada a ver com os textos das imagens, é no celular poderia ter algo, está simplesmente uma tela vazia", ["concept_closeup", "concept_scene", "concept_closeup"], "ra-021", 1],
].map(([code, reason, archetypes, ideaId, d]) => ({ workspaceId: "raa", publicationId: code, ideaId, decision: "reject", reason, at: at(d), format: "carousel", archetypes, productCodes: [] }));

test("Rumo ao Altar (histórico real): repetição de print e imagem sem relação NÃO penalizam as composições com a tela real", () => {
  const memory = buildCreativeMemory(raa, { workspaceId: "raa", now: new Date("2026-12-05T18:00:00Z") });
  for (const id of ["device_laptop", "browser_window", "ui_focus", "software_scene"]) assert.equal(memory.archetypeBias[id], undefined, `${id} não pode perder pontos por print repetido`);
  // 08/12/2026: "está simplesmente uma tela vazia" ensina aparelho com a tela real dentro (noEmptyDevices), não "material real primeiro".
  assert.deepEqual(memory.planRules, { distinctAssets: true, assetMatchesSlide: true, noEmptyDevices: true, preferRealMaterial: false, clarityFirst: true });
  const confirmed = memory.learnings.filter((l) => l.status === "confirmed").map((l) => l.category);
  assert.ok(confirmed.includes("sem_relacao_texto") && confirmed.includes("repeticao"), confirmed.join(","));
  assert.ok(memory.learnings.find((l) => l.category === "repeticao").evidence.includes("CG6B"), "rastreável até a peça de origem");
  const lines = memoryGuidance(memory, "image", { mode: "software" }).join("\n");
  assert.match(lines, /Relação com o texto/);
  assert.match(lines, /mesmo print/);
});

test("Vorix (histórico real): pedido explícito de telas reais e queixa de desenho chegam à próxima pauta mesmo vistos 1 vez", () => {
  const vorix = [
    { workspaceId: "vx", publicationId: "3CT2", ideaId: "vx-1", decision: "reject", reason: "refaça essas imagens utilizando na tela do computador telas reais do vorix ….", at: at(1), format: "carousel", archetypes: ["concept_scene"], productCodes: [] },
    { workspaceId: "vx", publicationId: "967R", ideaId: "vx-30", decision: "reject", reason: "muito ruim o desenho na imagem, tem que se esforçar para entender", at: at(5), format: "single_image", archetypes: ["concept_metaphor"], productCodes: [] },
  ];
  const memory = buildCreativeMemory(vorix, { workspaceId: "vx", now: new Date("2026-12-05T18:00:00Z") });
  assert.equal(memory.lessons.length, 0, "1 vez cada: não vira regra firme");
  const lines = memoryGuidance(memory, "image", { mode: "conceptual" });
  assert.equal(lines.length, 2);
  assert.ok(lines.every((line) => /^\(Observado 1 vez/.test(line)), "entra como sugestão leve, não proibição");
  assert.ok(lines.some((line) => /Material real|Clareza/.test(line)));
  assert.ok(memory.planRules.preferRealMaterial && memory.planRules.clarityFirst);
  assert.equal(memory.archetypeBias.concept_metaphor, undefined, "1 reprovação não derruba a linguagem");
});

test("isolamento e relevância: memória de uma marca não vaza para outra; produto não orienta pauta de software", () => {
  const memory = buildCreativeMemory(raa, { workspaceId: "outra", now: new Date("2026-12-05T18:00:00Z") });
  assert.equal(memory.learnings.length, 0);
  assert.equal(memory.planRules.distinctAssets, false);
  const cmkv = buildCreativeMemory([
    { workspaceId: "c", publicationId: "G7CV", ideaId: "c-1", decision: "reject", reason: "já foi postada essa estampa", at: at(4), format: "single_image", archetypes: ["fashion_poster"], productCodes: ["000031"] },
    { workspaceId: "c", publicationId: "YC8T", ideaId: "c-2", decision: "reject", reason: "a estampa da camisa nao é nenhuma do catálogo", at: at(1), format: "single_image", archetypes: ["concept_scene"], productCodes: ["000031"] },
  ], { workspaceId: "c", now: new Date("2026-12-05T18:00:00Z") });
  assert.ok(memoryGuidance(cmkv, "image", { mode: "physical_product" }).some((line) => /Produto/.test(line)));
  assert.ok(!memoryGuidance(cmkv, "image", { mode: "software" }).some((line) => /^Produto/.test(line)));
  assert.equal(cmkv.planRules.distinctAssets, true, "estampa já postada = não repetir ativo");
});

test("ativo distinto (RA 05/12, 'mesmo print' reprovado 2x): telas reais esgotadas viram imagem do próprio texto, a repetida fica de reserva", async () => {
  const { planEditorialCreative } = await import("../dist/application/creative-engine/plan-editorial-creative.js");
  const cap = (id, tags) => ({ id, source: "brand_library", materialType: "screenshot_site", name: `Captura real — ${id}`, tags: [`feature:${id}`, "form:desktop", ...tags] });
  const libraryCaptures = [cap("planos", ["plano", "planos", "ativar"]), cap("criar", ["criar", "gratis", "gratuit"]), cap("site_capa", ["capa", "previa", "site"])];
  const idea = { id: "i", format: "carousel", title: "Antes de olhar o preço, veja isto", keyMessage: "Crie grátis.", carouselScript: [
    { headline: "Antes de olhar o preço, veja isto" }, { headline: "Crie seu site de graça" }, { headline: "Abra a prévia do seu site" },
    { headline: "Compare o que cada plano oferece" }, { headline: "Ative o plano quando quiser" }, { headline: "Acesse o link na bio" }] };
  const base = { workspaceId: "w", brandName: "Rumo ao Altar", businessKind: "software", softwareFeatures: [{ key: "planos", label: "Planos", keywords: ["plano", "planos"] }], ideaReferences: [], libraryCaptures, history: [], allowAi: true, idea };
  const capture = (screen) => screen.transmitted.find((ref) => ref.role === "software_capture")?.id;
  // Sem a regra aprendida: comportamento anterior (o print volta a se repetir).
  const before = planEditorialCreative(base).screens.map(capture);
  assert.ok(new Set(before.filter(Boolean)).size < before.filter(Boolean).length, `antes repetia: ${before}`);
  // Com a regra: nenhuma captura repetida no plano principal; as telas excedentes são conceituais com a captura de reserva.
  const plan = planEditorialCreative({ ...base, memory: { planRules: { distinctAssets: true } } });
  const main = plan.screens.map(capture).filter(Boolean);
  assert.equal(new Set(main).size, main.length, `sem repetição: ${main}`);
  const swapped = plan.screens.filter((screen) => screen.assetsExhausted);
  assert.ok(swapped.length >= 3);
  for (const screen of swapped) {
    assert.equal(screen.spec.mode, "conceptual");
    assert.ok(screen.rescue?.transmitted.some((ref) => ref.role === "software_capture"), "a captura fica como reserva");
  }
});

// Memória POSITIVA (05/12/2026): aprovações também ensinam — com contexto, isoladas por empresa, atualizadas por
// feedback posterior e sem virar molde de layout.
test("memória positiva: aprovação vira acerto com contexto; reprovações posteriores repetidas na mesma linguagem contestam", async () => {
  const { feedbackEventsFromRows, isPositiveLesson } = await import("../dist/application/creative-engine/creative-memory.js");
  const row = (id, decision, day, language, extra = {}) => ({ workspace_id: extra.ws ?? "ws-a", publication_id: id, decision, decided_at: `2026-12-0${day}T15:00:00Z`, reason: extra.reason,
    payload: { editorialIdeaId: `idea-${id}`, imageUrls: ["x"], creative: { archetypes: ["concept_scene"], mode: extra.mode ?? "conceptual", direction: { name: `Conceito ${id}`, language, typography: { face: "fraunces" } } } } });
  const events = feedbackEventsFromRows([
    row("p1", "approve", 1, "Fotografia editorial"), row("p2", "approve", 2, "fotografia editorial"),
    row("p3", "approve", 2, "Metáfora visual"),
    row("p4", "reject", 3, "Metáfora visual", { reason: "não entendi a imagem, tem que se esforçar para entender" }),
    row("p6", "reject", 4, "Metáfora visual", { reason: "de novo não entendi a imagem" }),
    row("p5", "approve", 3, "Tipografia manifesto", { ws: "ws-b" }),
  ]);
  const memory = buildCreativeMemory(events, { workspaceId: "ws-a", now: new Date("2026-12-05T12:00:00Z") });
  const photo = memory.positives.find((item) => /fotografia/i.test(item.language));
  assert.equal(photo.status, "confirmed");
  assert.equal(photo.approvals, 2);
  assert.deepEqual(photo.faces, ["fraunces"]);
  const metaphor = memory.positives.find((item) => /metafora|metáfora/i.test(item.language));
  assert.equal(metaphor.status, "contested", "reprovada 2x depois pelo conceito: o acerto é atualizado");
  assert.equal(metaphor.rejectionsSince, 2);
  assert.ok(!memory.positives.some((item) => /tipografia/i.test(item.language)), "isolada por empresa");
  const guidance = memoryGuidance(memory, "image", { mode: "software" });
  const positives = guidance.filter(isPositiveLesson);
  assert.equal(positives.length, 1);
  assert.match(positives[0], /referência, não modelo para repetir.*outra cena e outra composição/);
  assert.ok(!guidance.some((line) => isPositiveLesson(line) && /Metáfora/i.test(line)));
  assert.equal(memoryGuidance(memory, "redo").filter(isPositiveLesson).length, 0, "acerto não entra na reescrita da refação");
  assert.equal(memoryGuidance(memory, "image", { mode: "physical_product" }).filter(isPositiveLesson).length, 0, "contexto: só no mesmo tipo de pauta");
});

test("memória positiva: aprovação nova depois da reprovação reabilita a linguagem; prompts separam acerto de reprovação", async () => {
  const { feedbackEventsFromRows } = await import("../dist/application/creative-engine/creative-memory.js");
  const row = (id, decision, day, reason) => ({ workspace_id: "ws-a", publication_id: id, decision, decided_at: `2026-12-0${day}T15:00:00Z`, reason,
    payload: { editorialIdeaId: `idea-${id}`, creative: { archetypes: ["concept_metaphor"], mode: "conceptual", direction: { name: id, language: "Metáfora visual" } } } });
  const memory = buildCreativeMemory(feedbackEventsFromRows([row("a", "approve", 1), row("b", "reject", 2, "não entendi a imagem"), row("c", "approve", 4)]), { workspaceId: "ws-a", now: new Date("2026-12-05T12:00:00Z") });
  assert.notEqual(memory.positives[0].status, "contested");
  const fs = await import("node:fs");
  const spec = fs.readFileSync("src/application/creative-engine/creative-spec.ts", "utf8");
  assert.match(spec, /ACERTOS DESTA MARCA/);
  const director = fs.readFileSync("src/application/creative-engine/creative-director.ts", "utf8");
  // 08/12/2026: acerto aprovado vale no contexto em que foi aprovado — princípio, não obrigação nem preferência universal.
  assert.match(director, /ACERTOS DESTA MARCA \(aprovados pelo cliente em contextos específicos — o princípio que funcionou, nunca obrigação, preferência universal nem molde de layout\)/);
});

test("memória positiva: linguagem em texto livre agrupa pela família principal (a primeira citada)", async () => {
  const { languageFamily } = await import("../dist/application/creative-engine/creative-memory.js");
  assert.equal(languageFamily("Metáfora visual de ensaio, storytelling e")?.id, "metafora");
  assert.equal(languageFamily("Comparação criativa e publicidade minimalista com metáfora")?.id, "comparacao");
  assert.equal(languageFamily("Fotografia de produto com luz lateral")?.id, "fotografia_produto");
  assert.equal(languageFamily("Editorial de moda com montagem de look")?.id, "editorial_moda");
  assert.equal(languageFamily("algo sem família"), undefined);
});

test("memória positiva (06/12): UMA reprovação isolada não elimina linguagem com bons resultados; aprovação com ressalva da revisão automática", async () => {
  const { feedbackEventsFromRows } = await import("../dist/application/creative-engine/creative-memory.js");
  const row = (id, decision, day, reason, finalReview) => ({ workspace_id: "ws-a", publication_id: id, decision, decided_at: `2026-12-0${day}T15:00:00Z`, reason,
    payload: { editorialIdeaId: `idea-${id}`, creative: { archetypes: ["concept_metaphor"], mode: "conceptual", direction: { name: id, language: "Metáfora visual" }, ...(finalReview ? { finalReview } : {}) } } });
  const withIssue = { mode: "selective", verdict: "reject", screens: [{ screen: 1, ok: false, problems: [{ code: "texto_cortado", detail: "título cortado" }, { code: "estetica", detail: "luz fria" }] }] };
  const events = feedbackEventsFromRows([row("a", "approve", 1), row("b", "approve", 2, undefined, withIssue), row("c", "reject", 3, "não entendi a imagem")]);
  assert.deepEqual(events[1].automatedReview, { verdict: "reject", objective: ["texto_cortado"] }, "diagnóstico automático separado da decisão humana; estética fica fora");
  const memory = buildCreativeMemory(events, { workspaceId: "ws-a", now: new Date("2026-12-05T12:00:00Z") });
  const metaphor = memory.positives[0];
  assert.equal(metaphor.status, "confirmed", "2 aprovações e 1 reprovação posterior isolada: continua valendo");
  assert.equal(metaphor.rejectionsSince, 1);
  assert.equal(metaphor.withReservations, 1);
  assert.deepEqual(metaphor.reservations, ["texto_cortado"]);
  const line = memoryGuidance(memory, "image", { mode: "conceptual" }).find((item) => item.includes("Acerto aprovado"));
  assert.match(line, /Ressalva \(revisão automática, 1x\): aprovada com texto cortado/);
  assert.match(line, /1 reprovação posterior nesta linguagem \(isolada/);
  assert.deepEqual(memory.automated, { source: "revisão automática", reviewed: 1, withObjective: 1, approvedWithObjective: 1, codes: { texto_cortado: 1 } });
  // 1 aprovação × 1 reprovação posterior: não contesta (reprovações posteriores não superam as aprovações).
  const single = buildCreativeMemory(feedbackEventsFromRows([row("x", "approve", 1), row("y", "reject", 2, "não entendi a imagem")]), { workspaceId: "ws-a", now: new Date("2026-12-05T12:00:00Z") });
  assert.notEqual(single.positives[0].status, "contested");
});
