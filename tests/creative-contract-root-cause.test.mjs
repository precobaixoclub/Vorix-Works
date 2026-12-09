import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, utimes, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { classifyBriefing } from "../dist/application/creative-engine/creative-director.js";
import { sanitizeAdvertisingCopy } from "../dist/application/creative-engine/advertising-copy.js";
import { buildCreativeContract, contractBrief, contractViolations, mandatoryAssets, requiresRealScreen } from "../scripts/editorial/creative-contract.mjs";
import { produceScreen, PREFLIGHT_SCENE, REVIEW_CRITERIA, routeDiagnosis, sceneReviewFromVerdict, similarProblem } from "../scripts/editorial/creative-pipeline.mjs";
import { MIN_INTERFACE_WORDS, wordsInRegion } from "../scripts/editorial/ocr-check.mjs";
import { createAudit, interruptionKind, pruneAudit } from "../scripts/editorial/run-ledger.mjs";
import { mislabeled } from "../scripts/editorial/codex-social-render.mjs";
import { imageLeanArgs, leanArgs } from "../scripts/editorial/codex-lean.mjs";

// 07/12/2026 — causas raiz da prova VWX-CAMP-202612-028 (arte REPROVADA): o conceito e a tela real obrigatória sumiram no
// resgate; a janela da "tela real" mostrava só a parede de uma foto (fidelidade 3/10) e o motor gerou 2 cenas novas no
// modelo forte sem mudar o recorte; o revisor não via a captura nem a pauta; o título era a mensagem-chave literal.
// Tudo aqui é genérico (qualquer marca/segmento/formato) e sem IA paga.

const ideaSoftware = {
  title: "Catálogo e contato no mesmo lugar", commercialObjective: "gerar contatos", targetAudience: "pequenos lojistas",
  keyMessage: "Apresente o catálogo e configure o canal de contato adequado.",
  visualDirection: "Mostre a tela real do sistema com o catálogo. Se não houver captura adequada, use uma metáfora visual.",
  creativePrompt: "Não inclua URL na arte nem na legenda.", caption: "Seu catálogo organizado e o cliente falando com você. Link na bio.",
};
const fullScore = Object.fromEntries(Object.keys(REVIEW_CRITERIA).map((key) => [key, 9]));

test("briefing: frase condicional ('se não houver…') vira alternativa, não exigência; linguagem negada não é pedida", () => {
  const out = classifyBriefing({ intent: "x", instructions: [
    "Mostre a tela real do sistema com o catálogo.",
    "Se não houver captura adequada, use uma metáfora visual.",
    "Não use metáfora visual nem ilustração.",
  ] });
  assert.ok(out.fallbacks?.some((line) => /Se não houver/.test(line)), JSON.stringify(out));
  assert.ok(!out.required.some((line) => /Se não houver/.test(line)));
  assert.ok(!out.requestedLanguages.includes("metafora_visual"), `condicional e negada não contam: ${out.requestedLanguages}`);
  // Controle: pedido afirmativo continua valendo.
  assert.deepEqual(classifyBriefing({ intent: "x", instructions: ["Use uma metáfora visual forte."] }).requestedLanguages, ["metafora_visual"]);
});

test("texto publicitário: sem URL proibida, sem número/promessa fora da pauta, sem instrução de produção; legenda igual não conta", () => {
  const source = [ideaSoftware.title, ideaSoftware.keyMessage, ideaSoftware.caption].join("\n");
  const ok = sanitizeAdvertisingCopy({ headline: "Seu catálogo vende enquanto você atende", support: "Cliente vê os produtos e chama você no mesmo lugar.", caption: ideaSoftware.caption, rationale: "benefício" }, { source, originalCaption: ideaSoftware.caption });
  assert.equal(ok.headline, "Seu catálogo vende enquanto você atende");
  assert.equal(ok.caption, undefined, "legenda idêntica à do Bolsão não é proposta");
  const bad = sanitizeAdvertisingCopy({ headline: "Venda 3x mais em 7 dias", support: "x", caption: "Acesse www.loja.com.br", rationale: "" }, { source, originalCaption: ideaSoftware.caption });
  assert.equal(bad.headline, undefined);
  assert.equal(bad.support, undefined, "apoio sem título não vale");
  assert.equal(bad.caption, undefined);
  assert.ok(bad.rejected.some((item) => /número/.test(item.reason)));
  assert.ok(bad.rejected.some((item) => /URL/.test(item.reason)));
  const promise = sanitizeAdvertisingCopy({ headline: "Resultado garantido no seu catálogo", support: "", caption: "", rationale: "" }, { source, originalCaption: ideaSoftware.caption });
  assert.equal(promise.headline, undefined);
  const long = sanitizeAdvertisingCopy({ headline: "x".repeat(90), support: "", caption: "", rationale: "" }, { source });
  assert.ok(long.rejected.some((item) => /longo/.test(item.reason)));
});

test("fidelidade comercial por sentido (prova RA-NOVA-2026-038): 'grátis' vale quando a fonte diz 'gratuita'; sem a família na fonte continua barrado", async () => {
  const { supportedPromiseFamilies } = await import("../dist/application/creative-engine/advertising-copy.js");
  // Caso real: objetivo da pauta "conduzir à criação gratuita" + fato verificado "criar é grátis, paga ao publicar".
  const source = ["A data está marcada. Falta a página.", "Despertar interesse em casais que ainda não conhecem a marca e conduzir à criação gratuita."].join("\n");
  const copy = sanitizeAdvertisingCopy({ headline: "A data vocês já têm. E o site?", support: "Criem e personalizem grátis. Vocês só pagam quando decidirem publicar.", cta: "Comecem grátis pelo link na bio", caption: "", rationale: "" }, { source, originalCaption: "" });
  assert.equal(copy.support, "Criem e personalizem grátis. Vocês só pagam quando decidirem publicar.", JSON.stringify(copy.rejected));
  assert.equal(copy.cta, "Comecem grátis pelo link na bio");
  assert.deepEqual(supportedPromiseFamilies(source), ["gratuidade"]);
  // Mesma frase sem a gratuidade na fonte: descartada (nada é liberado por equivalência a partir do nada).
  const without = sanitizeAdvertisingCopy({ headline: "A data vocês já têm. E o site?", support: "Criem e personalizem grátis.", caption: "", rationale: "" }, { source: "A data está marcada. Falta a página.", originalCaption: "" });
  assert.equal(without.support, undefined);
  assert.match(without.rejected[0].reason, /gratuidade/);
  // Outra família na mesma fonte não é liberada pela gratuidade.
  const other = sanitizeAdvertisingCopy({ headline: "Site garantido em 1 minuto", support: "", caption: "", rationale: "" }, { source, originalCaption: "" });
  assert.equal(other.headline, undefined);
  // Fato verificado da empresa (não só a pauta) também libera a família: "sem custo" ↔ "grátis".
  const fact = sanitizeAdvertisingCopy({ headline: "Monte o site grátis", support: "", caption: "", rationale: "" }, { source: "Pauta sem preço.\nO casal cria o site sem custo e só paga ao publicar.", originalCaption: "" });
  assert.equal(fact.headline, "Monte o site grátis");
});

test("fidelidade comercial com ESCOPO: a família não basta — objeto, o que é pago, alcance e condições da fonte", async () => {
  const { unsupportedClaim: claim } = await import("../dist/application/creative-engine/advertising-copy.js");
  const raa = "A data está marcada. Falta a página.\nDespertar interesse em casais que ainda não conhecem a marca e conduzir à criação gratuita.";
  const fact = "Pauta sem preço.\nO casal cria o site sem custo e só paga ao publicar.";
  // Mantém o que a fonte diz, com outra palavra.
  assert.equal(claim("Criem e personalizem grátis.", raa), undefined);
  assert.equal(claim("Comecem grátis pelo link na bio", raa), undefined);
  assert.equal(claim("Monte o site grátis", fact), undefined);
  // Criação gratuita NÃO é publicação gratuita.
  assert.match(claim("Publicação grátis do site", raa), /outro objeto/);
  assert.match(claim("Publique grátis", fact), /a fonte diz ser pago/);
  assert.match(claim("Crie e publique grátis", fact), /a fonte diz ser pago/);
  // Alcance maior que o da fonte.
  assert.ok(claim("Tudo grátis para sempre", raa));
  // Condição da fonte não pode sumir.
  assert.match(claim("Teste grátis", "Teste grátis por 7 dias."), /condição/);
  assert.equal(claim("Teste grátis por 7 dias", "Teste grátis por 7 dias."), undefined);
  assert.match(claim("Frete grátis", "Frete grátis na primeira compra."), /na primeira compra/);
  assert.match(claim("Estampa garantida", "A estampa DTF tem garantia de 6 meses."), /de 6 meses/);
  assert.equal(claim("Estampa DTF com garantia de 6 meses", "A estampa DTF tem garantia de 6 meses."), undefined);
  assert.match(claim("Entrega garantida", "A estampa DTF tem garantia de 6 meses."), /outro objeto/);
});

test("equivalência na FONTE (RA-NOVA-2026-040/040c): 'monta antes de pagar' afirma a gratuidade do que vem antes — e só dele", async () => {
  const { unsupportedClaim: claim, supportedPromiseFamilies } = await import("../dist/application/creative-engine/advertising-copy.js");
  // Fato verificado REAL do inventário do Rumo ao Altar (origem site_publico), como chegou à fonte da conferência.
  const fact = "O casal monta o site inteiro antes de pagar e só paga quando decide publicar.";
  assert.deepEqual(supportedPromiseFamilies(fact), ["gratuidade"]);
  // Os três textos reais descartados por engano (040, 040c e a tentativa bloqueada) passam a valer.
  assert.equal(claim("Montem o site grátis e só paguem quando decidirem publicar.", fact), undefined);
  assert.equal(claim("Monte o site de graça e só pague quando decidir publicar.", fact), undefined);
  assert.equal(claim("História, fotos e o grande dia num só endereço. Crie grátis e só pague ao publicar.", `${fact}\nCriação gratuita do site.`), undefined);
  // O benefício como o usuário o descreve — pelo fato verificado OU pelo posicionamento cadastrado (perfil comercial).
  const benefit = "Criação gratuita do site, com pagamento somente quando o casal decidir ativar e publicar.";
  assert.equal(claim(benefit, fact), undefined);
  assert.equal(claim(benefit, "Valorizamos a transparência, com destaque para a criação gratuita do site e o recebimento de presentes via Pix sem comissão da plataforma."), undefined);
  // O que a fonte diz ser pago continua barrado como gratuito; alcance maior também.
  assert.match(claim("Publique grátis", fact), /a fonte diz ser pago/);
  assert.match(claim("Monte e publique o site grátis", fact), /a fonte diz ser pago/);
  assert.ok(claim("Tudo grátis para sempre", fact));
  // Outro objeto não é liberado pela equivalência ("monta o site" ≠ "presentes").
  assert.match(claim("Lista de presentes grátis", fact), /outro objeto/);
  // Equivalência só vale na FONTE: o texto não ganha gratuidade escrevendo "antes de pagar" sem fonte.
  assert.deepEqual(supportedPromiseFamilies("Pauta sem preço."), []);
  assert.match(claim("Monte o site grátis", "Pauta sem preço."), /gratuidade/);
  // Números/preços continuam conferidos à parte.
  assert.match(claim("Monte o site grátis e publique por R$ 49", fact), /r\$ 49/i);
});

test("contrato: tela real obrigatória vem da pauta (frase afirmativa), do mustShow ou da encenação — nunca da frase condicional", () => {
  const fromPauta = mandatoryAssets({ idea: ideaSoftware, mode: "software", direction: { staging: { screenUse: "none" } }, screensAvailable: true });
  const screen = fromPauta.find((item) => item.kind === "real_capture");
  assert.deepEqual(screen.sources, ["pauta"]);
  assert.ok(fromPauta.some((item) => item.kind === "logo"));
  const onlyConditional = { ...ideaSoftware, visualDirection: "Se não houver tela real adequada, use uma metáfora." };
  assert.equal(mandatoryAssets({ idea: onlyConditional, mode: "software", direction: {}, screensAvailable: true }).some((item) => item.kind === "real_capture"), false);
  const fromStaging = mandatoryAssets({ idea: onlyConditional, mode: "software", direction: { staging: { screenUse: "window" }, mustShow: ["dado_real_da_tela"] }, screensAvailable: true });
  assert.deepEqual(fromStaging.find((item) => item.kind === "real_capture").sources, ["diretor: mustShow", "diretor: encenação (window)"]);
  assert.equal(mandatoryAssets({ idea: ideaSoftware, mode: "software", direction: {}, screensAvailable: false }).some((item) => item.kind === "real_capture"), false, "sem captura cadastrada não se exige o impossível");
  const physical = mandatoryAssets({ idea: {}, mode: "physical_product", direction: { mustShow: ["preco", "nome_produto"] } });
  assert.deepEqual(physical.map((item) => item.id), ["produto_real", "preco", "nome_produto", "logo"]);
});

test("contrato: objeto único com conceito, texto, restrições (URL da pauta) e degradações; resumo compacto para o revisor", () => {
  const direction = { record: { name: "Vitrine aberta", language: "storytelling", idea: "a loja abre no celular", hook: "o cliente já está vendo", visualDevice: "vitrine", emotion: "alívio" },
    direction: { audienceInsight: "lojista sem tempo", concept: { story: "a", reveal: "b", closing: "c" }, staging: { screenUse: "window", screenId: "S2" } } };
  const contract = buildCreativeContract({ idea: ideaSoftware, mode: "software", format: "single", direction, screens: [{ headline: "Seu catálogo vende", body: "apoio", cta: "Link na bio", copySource: "diretor" }], screensAvailable: true, palette: ["Roxo #9333EA"], degradations: [{ step: "pesquisa", required: false }] });
  assert.equal(contract.concept.name, "Vitrine aberta");
  assert.equal(contract.copy[0].source, "diretor");
  assert.ok(contract.restrictions.some((item) => /sem URL/.test(item)));
  assert.equal(requiresRealScreen(contract), true);
  assert.equal(contract.degradations.length, 1);
  const brief = contractBrief(contract);
  assert.match(brief, /CONCEITO APROVADO: "Vitrine aberta"/);
  assert.match(brief, /OBRIGATÓRIOS: tela_real/);
  assert.ok(brief.length < 1600, `resumo compacto (${brief.length} caracteres) no lugar da instrução de ~6 mil`);
});

test("contrato por CÓDIGO: tela ausente, tela sem interface (OCR) e produto ausente viram violação com a etapa responsável", () => {
  const contract = { mandatory: [{ id: "tela_real", kind: "real_capture", sources: ["pauta"], detail: "tela" }, { id: "logo", kind: "logo", sources: ["marca"], detail: "logo" }] };
  assert.equal(contractViolations(contract, { evidence: {}, mode: "conceptual" })[0].stage, "conceito", "cena conceitual sem a tela = problema de conceito");
  assert.equal(contractViolations(contract, { evidence: {}, mode: "software" })[0].code, "REQUIRED_ELEMENT_MISSING");
  const noUi = contractViolations(contract, { evidence: { screen: { composited: true } }, interface: { count: 0, words: [] }, mode: "software" });
  assert.equal(noUi[0].code, "CAPTURE_NO_INTERFACE");
  assert.equal(noUi[0].stage, "ativo_real");
  assert.deepEqual(contractViolations(contract, { evidence: { screen: { composited: true } }, interface: { count: MIN_INTERFACE_WORDS, words: [] }, mode: "software" }), []);
  assert.deepEqual(contractViolations(contract, { evidence: { screen: { composited: true } }, mode: "software" }), [], "OCR indisponível não acusa");
  const product = { mandatory: [{ id: "produto_real", kind: "product_photo", sources: ["catálogo"], detail: "a peça" }] };
  assert.equal(contractViolations(product, { evidence: {}, mode: "physical_product" })[0].code, "REQUIRED_ELEMENT_MISSING");
  // OCR: palavras pelo centro da caixa dentro do trecho.
  const boxes = [{ word: "catalogo", x: 10, y: 10, w: 40, h: 10 }, { word: "contato", x: 500, y: 500, w: 40, h: 10 }];
  assert.deepEqual(wordsInRegion(boxes, { x: 0, y: 0, w: 100, h: 100 }), { count: 1, words: ["catalogo"] });
});

test("revisão por critérios: 12 notas independentes; grave/objetivo/nota < 6 reprova; cada defeito tem a etapa que corrige", () => {
  const approve = sceneReviewFromVerdict({ criteria: fullScore, elements: [{ element: "sombra", problem: "leve", severity: "leve", stage: "fotografia" }], objective: [], verdict: "approve", summary: "ok" });
  assert.equal(approve.verdict, "approve");
  assert.equal(approve.mean, 9);
  // O revisor "aprova", mas uma nota está abaixo de 6: reprova (aprovação permissiva não conta).
  const lenient = sceneReviewFromVerdict({ criteria: { ...fullScore, ativo_real: 3 }, elements: [], objective: [], verdict: "approve", summary: "" });
  assert.equal(lenient.verdict, "reject");
  assert.equal(lenient.diagnosis[0].stage, "ativo_real", "nota baixa sem elemento apontado ganha a etapa do critério");
  assert.equal(lenient.findings[0].code, "COMPOSITION_SCORE_LOW", "só ativo real = correção local");
  const missing = sceneReviewFromVerdict({ criteria: fullScore, elements: [], objective: [{ code: "obrigatorio_ausente", detail: "não há tela" }], verdict: "approve", summary: "" });
  assert.equal(missing.verdict, "reject", "erro objetivo bloqueia, independentemente das notas");
  const invented = sceneReviewFromVerdict({ criteria: fullScore, elements: [], objective: [{ code: "informacao_falsa", detail: "gráfico de vendas" }], verdict: "approve", summary: "" });
  assert.equal(invented.findings[0].code, "INVENTED_DATA");
  const concept = sceneReviewFromVerdict({ criteria: { ...fullScore, conceito: 4 }, elements: [{ element: "cena", problem: "jarra sem relação com catálogo", severity: "grave", stage: "conceito" }], objective: [], verdict: "reject", summary: "" });
  assert.equal(concept.findings[0].code, "QUALITY_SCORE_LOW");
  assert.equal(sceneReviewFromVerdict({ criteria: {}, verdict: "approve" }).verdict, "unavailable", "sem notas = inconclusivo, nunca aprovado");
});

test("roteamento por causa: texto → Diretor (texto); conceito → Diretor; montagem → local; fotografia → nova cena; leve não manda", () => {
  const route = routeDiagnosis([
    { element: "título", problem: "é a mensagem-chave literal", severity: "grave", stage: "texto" },
    { element: "janela", problem: "só parede", severity: "media", stage: "ativo_real" },
    { element: "luz", problem: "estourada", severity: "media", stage: "fotografia" },
    { element: "logo", problem: "detalhe", severity: "leve", stage: "logo" },
  ]);
  assert.match(route.copy, /mensagem-chave/);
  assert.match(route.capture, /parede/);
  assert.deepEqual(route.photo, ["luz: estourada."]);
  assert.equal(route.logo, undefined, "leve só fica registrado");
  assert.equal(routeDiagnosis([]), undefined);
  assert.equal(similarProblem("mão com seis dedos segurando o celular", "a mão tem seis dedos no celular"), true);
  assert.equal(similarProblem("mão com seis dedos", "fundo escuro demais e sem marca"), false);
});

// Pipeline com renderizador falso: a 1ª prova devolve o trecho mostrado; o OCR falso diz quantas palavras há nele.
const softwarePlanned = () => ({ spec: { mode: "software", visualDirection: "x", subject: { kind: "feature", key: "x" }, requiredReferences: [], blockers: [], composition: { archetype: "software_scene", alternatives: [], fallback: "device_laptop" } },
  transmitted: [{ id: "cap", role: "software_capture" }], screen: { headline: "Título" }, instruction: "cena", captureRegion: { x: 0, y: 900, w: 800, h: 400 } });
const ARCH = { software_scene: { mode: "software", operation: "ai_scene_with_composite" }, device_laptop: { mode: "software", operation: "deterministic_composite" } };
const contractScreen = { mandatory: [{ id: "tela_real", kind: "real_capture", sources: ["pauta"], detail: "tela" }] };
const wallRegion = { x: 0, y: 900, w: 800, h: 400 };
const uiRegion = { x: 0, y: 0, w: 800, h: 400 };
const inspectCapture = async (_id, region) => (region.y >= 900 ? { count: 0, words: [] } : { count: 9, words: ["catalogo", "contato"] });

test("preflight mede a INTERFACE no trecho: região do Diretor sem interface → recorte legível automático, antes de gerar", async () => {
  let generations = 0;
  const renders = [];
  const render = async (request) => {
    renders.push(request);
    const region = request.composition?.capture?.region ?? uiRegion;
    return { image: "eA==", preview: "cA==", quality: {}, gate: { approved: true, failures: [], imageSha256: "h" }, evidence: { screen: { composited: true, sourceRegion: region } } };
  };
  const result = await produceScreen({ planned: softwarePlanned(), brand: {}, assets: { cap: { data: "eA==" } }, history: [], archetypes: ARCH, render, preflight: true, contract: contractScreen, inspectCapture,
    generateAi: async () => { generations += 1; return { base: "QkFTRQ==", layout: "top", protectedAreas: [] }; } });
  assert.equal(result.ok, true, JSON.stringify(result.attempts));
  assert.equal(generations, 1, "uma geração só");
  assert.ok(result.localFixes.some((fix) => fix.code === "CAPTURE_NO_INTERFACE"));
  const real = renders.filter((item) => item.composition?.scene && item.composition.scene !== PREFLIGHT_SCENE);
  assert.equal(real[0].composition.capture.region, undefined, "a cena real já usa o recorte automático (com interface)");
});

test("preflight: nenhum trecho com interface → bloqueia sem gerar (CAPTURE_NO_INTERFACE)", async () => {
  let generations = 0;
  const render = async (request) => ({ image: "eA==", quality: {}, gate: { approved: true, failures: [] }, evidence: { screen: { composited: true, sourceRegion: request.composition?.capture?.region ?? wallRegion } } });
  const result = await produceScreen({ planned: softwarePlanned(), brand: {}, assets: { cap: { data: "eA==" } }, history: [], archetypes: ARCH, render, preflight: true, contract: contractScreen,
    inspectCapture: async () => ({ count: 1, words: ["foto"] }), generateAi: async () => { generations += 1; return { base: "B" }; } });
  assert.equal(result.ok, false);
  assert.equal(result.preflightBlocked, true);
  assert.deepEqual(result.codes, ["CAPTURE_NO_INTERFACE"]);
  assert.equal(generations, 0);
});

test("contrato depois da cena: trecho sem interface corrige o recorte sobre a MESMA cena; obrigatório impossível volta ao Diretor", async () => {
  let generations = 0;
  let n = 0;
  const audited = [];
  const render = async (request) => {
    n += 1;
    const region = request.composition?.capture?.region ?? (n === 1 ? wallRegion : uiRegion);
    return { image: "eA==", preview: "cA==", quality: {}, gate: { approved: true, failures: [], imageSha256: "h" }, evidence: { screen: { composited: true, sourceRegion: region } } };
  };
  const planned = { ...softwarePlanned(), captureRegion: undefined };
  const result = await produceScreen({ planned, brand: {}, assets: { cap: { data: "eA==" } }, history: [], archetypes: ARCH, render, contract: contractScreen, inspectCapture, onRender: (info) => audited.push(info),
    generateAi: async () => { generations += 1; return { base: "QkFTRQ==", layout: "top", protectedAreas: [] }; } });
  assert.equal(result.ok, true, JSON.stringify(result.attempts));
  assert.equal(generations, 1, "a cena é mantida; só o trecho da tela muda");
  assert.ok(result.attempts.some((item) => item.outcome === "contract_violation"));
  assert.equal(audited.length, 2, "toda composição vai para a auditoria, inclusive a reprovada");
  assert.equal(audited[0].preview, "cA==");
  // Cena conceitual sem a tela obrigatória: não há correção local — volta ao Diretor (reformulação explícita).
  const conceptual = { spec: { mode: "conceptual", subject: {}, requiredReferences: [], blockers: [], composition: { archetype: "ai_scene", alternatives: [] } }, transmitted: [], screen: { headline: "T" }, instruction: "x" };
  const back = await produceScreen({ planned: conceptual, brand: {}, assets: {}, history: [], archetypes: { ai_scene: { mode: "conceptual", operation: "ai_generation" } }, contract: contractScreen,
    render: async () => ({ image: "eA==", quality: {}, gate: { approved: true, failures: [] }, evidence: {} }), generateAi: async () => ({ base: "B", layout: "top", protectedAreas: [] }) });
  assert.equal(back.ok, false);
  assert.equal(back.needsDirector, "concept");
  assert.equal(back.contractViolations[0].code, "REQUIRED_ELEMENT_MISSING");
});

test("revisão por critérios no pipeline: texto ruim volta ao Diretor SEM gerar; fotografia corrige no mesmo motor e só escala se o MESMO defeito voltar", async () => {
  const planned = { spec: { mode: "conceptual", visualDirection: "x", subject: {}, requiredReferences: [], blockers: [], composition: { archetype: "ai_scene", alternatives: [] } }, transmitted: [], screen: { headline: "Apresente o catálogo" }, instruction: "x" };
  const archetypes = { ai_scene: { mode: "conceptual", operation: "ai_generation" } };
  const render = async (request) => {
    const review = request.fidelity?.sceneReview;
    const approved = !request.fidelity?.sceneReviewRequired || review?.verdict === "approve";
    return { image: "eA==", preview: "cA==", quality: {}, gate: { approved, failures: approved ? [] : review?.findings ?? [], imageSha256: "h" }, revision: { action: "regenerate_scene_with_correction", correction: "c" }, evidence: {} };
  };
  // Texto: reprova só pelo título → devolve needsDirector "copy" com a base pronta para reaproveitar.
  let generations = 0;
  const copy = await produceScreen({ planned, brand: {}, assets: {}, history: [], archetypes, render, maxAttempts: 3,
    generateAi: async () => { generations += 1; return { base: "B", layout: "top", protectedAreas: [] }; },
    reviewScene: async () => sceneReviewFromVerdict({ criteria: { ...fullScore, headline: 3 }, elements: [{ element: "título", problem: "é instrução, não anúncio", severity: "grave", stage: "texto" }], objective: [], verdict: "reject", summary: "" }) });
  assert.equal(copy.ok, false);
  assert.equal(copy.needsDirector, "copy");
  assert.equal(generations, 1);
  assert.equal(copy.generation.base, "B");
  // Fotografia: 1ª correção no mesmo motor; o mesmo defeito de novo → escala; outro defeito → não escala.
  const escalations = [];
  const problems = ["mão com seis dedos segurando o celular", "a mão ainda tem seis dedos no celular", "aprovado"];
  let call = 0;
  await produceScreen({ planned, brand: {}, assets: {}, history: [], archetypes, render, maxAttempts: 3,
    generateAi: async ({ escalate }) => { escalations.push(escalate); return { base: `B${escalations.length}`, layout: "top", protectedAreas: [] }; },
    reviewScene: async () => {
      const problem = problems[call++];
      return problem === "aprovado" ? sceneReviewFromVerdict({ criteria: fullScore, elements: [], objective: [], verdict: "approve", summary: "" })
        : sceneReviewFromVerdict({ criteria: { ...fullScore, fotografia: 4 }, elements: [{ element: "mão", problem, severity: "grave", stage: "fotografia" }], objective: [], verdict: "reject", summary: "" });
    } });
  assert.deepEqual(escalations, [false, false, true], "forte só quando o mesmo defeito volta depois da correção");
});

test("auditoria: toda composição e cada veredito gravados; produção guarda a prévia e apaga por idade e tamanho", async () => {
  const root = await mkdtemp(join(tmpdir(), "audit-"));
  const audit = createAudit({ root, runId: "run-1", full: false });
  await audit.composition({ label: "tela1-t1-software_scene", image: Buffer.from("ORIGINAL").toString("base64"), preview: Buffer.from("PREVIA").toString("base64"), meta: { gateApproved: false } });
  await audit.record("revisao-cena-01.json", { verdict: "reject" });
  const files = await readdir(join(root, "run-1"));
  assert.deepEqual(files.sort(), ["01-tela1-t1-software_scene.jpg", "indice.json", "revisao-cena-01.json"]);
  assert.equal(String(await readFile(join(root, "run-1", "01-tela1-t1-software_scene.jpg"))), "PREVIA", "produção: prévia");
  const homolog = createAudit({ root, runId: "run-2", full: true });
  await homolog.composition({ label: "x", image: Buffer.from("ORIGINAL").toString("base64"), preview: Buffer.from("PREVIA").toString("base64") });
  assert.equal(String(await readFile(join(root, "run-2", "01-x.jpg"))), "ORIGINAL", "homologação: resolução original");
  const old = join(root, "run-old");
  await mkdir(old);
  await writeFile(join(old, "a.jpg"), "x");
  const past = new Date(Date.now() - 10 * 86_400_000);
  await utimes(old, past, past);
  assert.deepEqual(await pruneAudit(root), ["run-old"]);
  assert.deepEqual((await pruneAudit(root, { maxBytes: 1 })).length, 2, "acima do limite, apaga as mais antigas");
  assert.equal(interruptionKind("DIRETOR_INDISPONIVEL: sem direção"), "diretor_indisponivel");
});

test("logo: versão cadastrada para fundo escuro cujo tom mais claro é escuro é apontada (pelo tom, não pela média)", () => {
  assert.equal(mislabeled({ backgrounds: ["DARK"], luminance: 0.076, tones: [0.003, 0.132] }), true, "o caso real da VWX-028");
  assert.equal(mislabeled({ backgrounds: ["DARK"], luminance: 0.14, tones: [0.01, 0.25] }), true, "a média 0,14 escapava da regra antiga");
  assert.equal(mislabeled({ backgrounds: ["DARK"], luminance: 0.2, tones: [0.02, 0.9] }), false, "bicolor com parte clara serve");
  assert.equal(mislabeled({ backgrounds: ["LIGHT"], luminance: 0.04, tones: [0, 0.13] }), false);
  assert.equal(mislabeled({ backgrounds: ["LIGHT"], luminance: 0.8, tones: [0.7, 0.95] }), true);
});

test("Codex enxuto: julgamentos sem ferramentas e com instrução curta; imagem mantém a ferramenta de imagem e o shell", async () => {
  const dir = await mkdtemp(join(tmpdir(), "lean-"));
  const judge = await leanArgs(dir);
  for (const feature of ["image_generation", "shell_tool", "apps", "plugins"]) assert.ok(judge.includes(feature), feature);
  assert.ok(judge.some((arg) => /model_instructions_file=/.test(arg)));
  const image = imageLeanArgs();
  assert.ok(!image.includes("image_generation") && !image.includes("shell_tool"), "a geração continua com a ferramenta de imagem");
  assert.ok(image.includes("apps") && image.includes("browser_use"));
});

test("agendador: sem resgate silencioso, contrato persistido, tela real fora do gerador, motor por diagnóstico, homologação não diz 'enviada'", async () => {
  const src = await readFile("scripts/editorial/codex-social-schedule.mjs", "utf8");
  assert.match(src, /if \(!result\.ok && planned\.rescue && \(!redoJob \|\| imageMayChange\) && !direction && rescueKeepsContract && !freeRedo\)/, "resgate só sem conceito a abandonar, preservando obrigatórios e fora da refação localizada");
  // 08/12/2026: a composição livre também preserva a tela real quando o layout novo tem o elemento interface.
  assert.match(src, /const layoutShowsScreen = Boolean\(again\?\.direction\?\.layout\?\.spec\?\.elements\?\.some\(\(item\) => item\.role === "interface"\)\);/);
  assert.match(src, /const keepsMandatory = Boolean\(again\) && \(!requiresRealScreen\(contract\) \|\| layoutShowsScreen \|\| \(newSlide && \["window", "device"\]\.includes\(newSlide\.screenUse\) && newSlide\.screenId\)\)/);
  assert.match(src, /contract\.reformulations\.push\(entry\)/);
  assert.match(src, /!conceptReformulations/, "uma reformulação por peça (sem laço)");
  assert.match(src, /await ledger\.checkpoint\("contrato", \{ contract \}\)/);
  assert.match(src, /const composited = \["ai_scene_with_composite", "ai_device_composite"\]\.includes\(archetypes\[archetype\]\?\.operation\) \|\| archetype === "device_scene";/);
  assert.match(src, /await ledger\.finish\(homolog \? "homolog" : "complete"/);
  assert.doesNotMatch(src, /ledger\.finish\("complete", \{ stage: "enviada"/);
  assert.match(src, /DIRETOR_INDISPONIVEL/);
  assert.match(src, /degradations\.push\(\{ step: "pesquisa de fatos na página da marca", required: false/);
  assert.match(src, /encenação sem tela recusada: a tela real é obrigatória nesta peça/);
  assert.match(src, /images\.push\(shown\)/, "o revisor recebe o trecho real da tela");
  assert.match(src, /contractBrief\(contract, /, "o revisor recebe o contrato, não a instrução inteira do gerador");
});
