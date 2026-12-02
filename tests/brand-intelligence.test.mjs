// Inteligência publicitária da marca e diversidade do Bolsão (01/12/2026): confirmado × hipótese × ausente, sugestões
// só com evidência literal, texto da Clara chegando ao piloto, e repetição semântica/visual entre pautas.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const K = "../dist/application/knowledge/brand-intelligence.js";
const D = "../dist/domain/editorial/idea-diversity.js";

test("inteligência da marca: confirmado vem do cadastro, hipótese só de sugestão verificada, ausente é declarado", async () => {
  const { brandIntelligence, intelligenceForPrompt, INTEL_KEYS } = await import(K);
  const bi = brandIntelligence({
    brandName: "CMKV Wears",
    brand: { positioning: "Camisetas criativas com estampas prontas e personalizadas.", toneOfVoice: "direto" },
    audience: { targetAudience: "Quem compra camiseta pela estampa." },
    products: [{ differentiators: ["Estamparia DTF", "Personalização frente e costas"] }],
    visual: { forbiddenPatterns: ["NO_GRADIENTS"], imageStyles: ["EDITORIAL_PHOTOGRAPHY"] },
    materials: ["57 fotos de produto (mesmo mockup preto)"],
    suggestions: [{ key: "emocoes", value: "orgulho de vestir algo próprio", evidence: [{ source: "clara-posicionamento", excerpt: "expressão individual" }], confidence: "media", note: "" }],
  });
  assert.equal(bi.items.length, INTEL_KEYS.length);
  const get = (k) => bi.items.find((i) => i.key === k);
  assert.equal(get("posicionamento").status, "confirmado");
  assert.deepEqual(get("diferenciais").value, ["Estamparia DTF", "Personalização frente e costas"]);
  assert.equal(get("restricoes").value[0], "sem gradients");
  assert.equal(get("emocoes").status, "hipotese");
  assert.equal(get("canais").status, "ausente");
  assert.ok(bi.missing.includes("canais") && bi.missing.includes("narracao"));
  const text = intelligenceForPrompt(bi);
  assert.match(text, /Posicionamento \[CONFIRMADO pela empresa\]/);
  assert.match(text, /Emoções desejadas \[HIPÓTESE, não aprovada — pode orientar a ideia, nunca vira afirmação na peça\]/);
  assert.match(text, /Canais comerciais: NÃO CADASTRADO/);
});

test("sugestões da IA: evidência tem de existir LITERALMENTE na fonte citada; número sem fonte é recusado", async () => {
  const { checkSuggestions, suggestionPrompt, brandIntelligence } = await import(K);
  const sources = [{ id: "posicionamento", text: "Somos uma marca de vestuário que valoriza identidade, expressão individual e estilo próprio." }, { id: "produto", text: "Camisa · 100% de algodão · preço cadastrado R$ 60,00" }];
  const ok = { key: "emocoes", value: "orgulho de vestir algo próprio", evidence: [{ source: "posicionamento", excerpt: "expressão individual e estilo próprio" }], confidence: "media", note: "" };
  const fake = { key: "diferenciais", value: "entrega em 24 horas", evidence: [{ source: "produto", excerpt: "entrega expressa em 24 horas" }], confidence: "alta", note: "" };
  const wrongSource = { ...ok, evidence: [{ source: "inexistente", excerpt: "expressão individual" }] };
  const inventedNumber = { key: "argumentos", value: "algodão com 30% mais durabilidade", evidence: [{ source: "produto", excerpt: "100% de algodão" }], confidence: "alta", note: "" };
  const priced = { key: "argumentos", value: "camiseta 100% algodão por 60 reais", evidence: [{ source: "produto", excerpt: "100% de algodão" }], confidence: "alta", note: "" };
  const r = checkSuggestions({ suggestions: [ok, fake, wrongSource, inventedNumber, priced] }, sources);
  assert.deepEqual(r.accepted.map((s) => s.value), [ok.value, priced.value]);
  assert.equal(r.rejected.length, 3);
  assert.ok(r.rejected.some((x) => /número sem fonte: 30/.test(x.why)));
  const p = suggestionPrompt(brandIntelligence({ brandName: "X", brand: { positioning: "p" } }), sources);
  assert.match(p, /SEM INVENTAR/); assert.match(p, /\[produto\] Camisa/); assert.doesNotMatch(p, /posicionamento \(Posicionamento\)/, "confirmado não é pedido como lacuna");
});

test("o texto do Perfil da Marca (Clara) chega ao piloto: perfil visual prevalece, texto preenche o resto", async () => {
  const { mergeBrandText } = await import(K);
  const visual = { colors: ["#000"], notes: "preto e dourado", toneOfVoice: "do perfil visual" };
  const m = mergeBrandText(visual, { positioning: "P".repeat(2000), targetAudience: "quem compra pela estampa", toneOfVoice: "da clara", differentiators: ["DTF"] });
  assert.equal(m.colors[0], "#000"); assert.equal(m.toneOfVoice, "do perfil visual");
  assert.equal(m.targetAudience, "quem compra pela estampa"); assert.deepEqual(m.differentiators, ["DTF"]);
  assert.ok(m.positioning.length <= 1200, "cortado para o prompt");
  assert.equal(mergeBrandText(undefined, undefined).positioning, undefined);
  const be = readFileSync("scripts/editorial/codex-social-backend.mjs", "utf8");
  assert.equal((be.match(/brandProfileFor\(workspaceId, brandRow\?\.profile\)/g) ?? []).length, 2, "vídeo e arte usam o perfil com o texto");
  assert.match(be, /c\.resolveBrandProfile\(workspaceId\)/);
  const briefing = readFileSync("scripts/editorial/programmatic-briefing.mjs", "utf8");
  assert.match(briefing, /differentiators: id\.differentiators/);
});

const idea = (externalId, o) => ({ externalId, title: "", concept: "", keyMessage: "", format: "single_image", targetAudience: "Quem procura camiseta com estampa.", commercialObjective: "levar ao site", approach: "Vitrine de estampa", visualDirection: "Campanha de moda com a camiseta real do catálogo em destaque.", creativePrompt: "PROMPT ÚNICO", ...o });

test("Bolsão: detecta mesmo molde (só troca o produto), mesmo prompt, mesmo público e abordagem dominante", async () => {
  const { diversityReport } = await import(D);
  const prints = ["borboleta", "leão", "caveira", "girassol", "onda", "tigre", "rosa", "dragão"];
  const molde = prints.map((p, i) => idea(`V-${i}`, { title: `Estampa ${p} pra vestir`, concept: `Estampa de ${p} com traço marcante no peito. Combine com jeans ou bermuda. Escolha a sua cor no site.`, keyMessage: `Estampa ${p} pra vestir`, narrativeStructure: `Estampa ${p} · De perto · No dia a dia · Escolha a sua cor` }));
  const r = diversityReport(molde);
  assert.ok(r.distinctIdeas <= 2, `variações do mesmo molde contam como uma ideia (${r.distinctIdeas})`);
  assert.ok(r.groups[0].kind.includes("molde"));
  assert.equal(r.coverage.identicalPrompts, 8);
  assert.equal(r.coverage.dominantAudienceShare, 1);
  assert.ok(r.recommendations.some((x) => /MESMO público/.test(x)) && r.recommendations.some((x) => /mesmo prompt criativo/.test(x)) && r.recommendations.some((x) => /direções visuais/.test(x)));
  assert.ok(r.coverage.missingApproaches.includes("emocional"));
});

test("Bolsão: pautas realmente diferentes não são acusadas; a importação devolve o resumo sem bloquear", async () => {
  const { diversityReport, approachFamilies } = await import(D);
  const varied = [
    idea("A", { title: "Quiz: qual estampa combina com seu fim de semana?", concept: "Pergunta rápida com três respostas visuais.", approach: "Quiz visual", targetAudience: "jovens que saem à noite", visualDirection: "três cartões de cor", creativePrompt: "a" }),
    idea("B", { title: "A camiseta que a avó desenhou", concept: "História real de uma arte de família virando peça para o aniversário.", approach: "Storytelling emocional com memória de família", targetAudience: "famílias planejando aniversário", visualDirection: "álbum de fotos", creativePrompt: "b" }),
    idea("C", { title: "DTF de perto: o que muda na lavagem", concept: "Detalhe do acabamento depois de lavar, comparação lado a lado.", approach: "Demonstração racional", targetAudience: "quem já teve estampa descascando", visualDirection: "macro do tecido", creativePrompt: "c" }),
    idea("D", { title: "Uniforme da corrida do bairro", concept: "Equipe de corrida com camiseta personalizada, pedido em grupo.", approach: "Conversão para grupos: pedido no site", targetAudience: "organizadores de eventos esportivos", visualDirection: "linha de largada", creativePrompt: "d" }),
  ];
  const r = diversityReport(varied);
  assert.equal(r.distinctIdeas, 4); assert.equal(r.groups.length, 0); assert.equal(r.coverage.identicalPrompts, 0);
  assert.deepEqual(approachFamilies(varied[0]), ["curiosidade"]);
  assert.ok(approachFamilies(varied[1]).includes("emocional") && approachFamilies(varied[1]).includes("storytelling"));
  assert.ok(approachFamilies(idea("x", { approach: "Vitrine", concept: "amor de família" })).every((f) => f !== "emocional"), "tema (amor, família) não é abordagem");
  const route = readFileSync("src/interfaces/api/routes/v1/editorial-ideas.route.ts", "utf8");
  assert.match(route, /diversitySummary\(diversityReport\(all\.filter\(\(idea\) => idea\.status === "available"\)\)\)\)\s*\n\s*\.catch\(\(\) => undefined\)/, "informativo: erro na análise não derruba a importação");
});

test("Codex enxuto: só para etapas de JSON, nunca desliga o que a geração de imagem usa por engano, opt-in", async () => {
  const { leanArgs, LEAN_DISABLED, LEAN_INSTRUCTIONS } = await import("../scripts/editorial/codex-lean.mjs");
  const { mkdtemp, readFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "lean-"));
  const args = await leanArgs(dir);
  assert.equal(await readFile(join(dir, "instrucao-base.txt"), "utf8"), LEAN_INSTRUCTIONS);
  assert.ok(args.includes("--disable") && args.some((a) => a.startsWith("model_instructions_file=")));
  assert.ok(LEAN_DISABLED.includes("image_generation") && LEAN_DISABLED.includes("shell_tool"));
  await rm(dir, { recursive: true, force: true });
  const ask = readFileSync("scripts/video/codex-ask.mjs", "utf8");
  assert.match(ask, /process\.env\.VORIX_CODEX_LEAN === "1"/, "opt-in por ambiente");
  const pilot = readFileSync("scripts/editorial/codex-social-video.mjs", "utf8");
  assert.doesNotMatch(pilot, /codex-lean/, "o piloto ainda não usa (aguarda a comparação de qualidade aprovada)");
});

test("pacote de pautas: vagas cobrem primeiro o que o Bolsão menos usa; checagem acusa repetição com o existente", async () => {
  const { diversitySlots, checkIdeaPack, ideaPackPrompt } = await import("../dist/application/creative-engine/idea-pack.js");
  const existing = Array.from({ length: 6 }, (_, i) => ({ externalId: `V-${i}`, title: `Vitrine ${i}`, approach: "Vitrine de estampa", concept: "Estampa no peito, cores no site.", narrativeStructure: "Capa · De perto · Cores", creativePrompt: "P", targetAudience: "x" }));
  const slots = diversitySlots(6, existing, { lines: ["prontas", "personalizadas"], audiences: ["a", "b", "c"] });
  assert.equal(slots.length, 6);
  assert.notEqual(slots[0].approach, "demonstracao", "a abordagem que o Bolsão já satura não vem primeiro");
  assert.equal(new Set(slots.map((s) => s.approach)).size, 6, "nenhuma abordagem repetida no pacote");
  assert.deepEqual([...new Set(slots.map((s) => s.line))].sort(), ["personalizadas", "prontas"]);
  assert.equal(new Set(slots.map((s) => s.language)).size, 6, "as 6 linguagens aparecem (o defeito só alternava 2)");
  assert.deepEqual([...new Set(slots.map((s) => s.format))].sort(), ["carousel", "single_image", "video"], "formatos variados");
  const p = ideaPackPrompt({ brandName: "X", intelligence: "i", facts: ["f"], materials: "m", slots, existingTitles: ["Vitrine 0"], forbidden: ["preço"] });
  assert.match(p, /UMA POR VAGA/); assert.match(p, /\[1\] linha=prontas/);
  const copy = { ...existing[0], slot: 1, format: "single_image", cta: "c", title: "Vitrine 0 de novo" };
  const r = checkIdeaPack([copy], slots, existing);
  assert.ok(r.clashesWithExisting.length >= 1, "a cópia de uma pauta existente é acusada");
});
