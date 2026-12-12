import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// ARQUITETURA CRIATIVA UNIFICADA — caminho OFICIAL do vídeo programático (12/12/2026; antes prova experimental). Agente
// único, exploração de ≥ 3 caminhos, preparo de materiais fora da sessão, revisão de nível com referências, fatos do filme
// renderizado, sem autoaprovação artística e sempre SOMENTE APROVAÇÃO.
const P = "../dist/application/video-editing/programmatic";
const EXP = "../scripts/editorial/video-studio";
const read = (p) => readFile(new URL(p, import.meta.url), "utf8");

test("prompts do agente unificado: conhece o acervo, explora ≥ 3 caminhos, repertório sem obrigação, voz falada", async () => {
  const U = await import(`${EXP}/unified-prompts.mjs`);
  const p1 = U.promptEtapa1({ brand: "Marca X", idea: { title: "Qualidade premium, preço de fábrica", message: "m", cta: "Compre no site" }, summaryPages: 3 });
  assert.match(p1, /CONHEÇA O MATERIAL ANTES DE TER A IDEIA/);
  assert.match(p1, /as 3 páginas/);
  assert.match(p1, /pelo menos 3 caminhos criativos REALMENTE diferentes/);
  assert.match(p1, /abandone-o/);
  assert.match(p1, /Não force mecânica, jogo, efeito ou gravação de site/);
  assert.match(p1, /Nenhuma técnica é obrigatória e não há quantidade mínima/);
  assert.match(p1, /julgada no filme, não pela palavra/);
  assert.match(p1, /PRÉVIA ECONÔMICA/);
  assert.match(p1, /Só entregue depois de ter renderizado/);
  assert.match(p1, /escreva para ser FALADA/);
  assert.match(p1, /frases-fragmento/);
  for (const banned of [/execute — não troque/i, /NUNCA/, /Hero/, /PriceCard/, /mínimo de \d+ (cortes|cenas|fotos)/i, /A inspeção/i]) assert.doesNotMatch(p1, banned);
  const p2 = U.promptEtapa2({ words: [{ word: "olá", start: 0.1, end: 0.4 }], times: [{ start: 0, end: 2 }], seconds: 12.5, music: "nenhuma" });
  assert.match(p2, /quem decide se está publicável é a pessoa/);
  assert.match(p2, /375 quadros/);
  assert.match(p2, /sfx/);
  const pn = U.promptNivel({ problems: ["texto na zona"], facts: ["imagem parada: 8 s"], references: ["/kit/nivel/pbc.jpg (PBC aprovada)"] });
  assert.match(pn, /texto na zona/);
  assert.match(pn, /NÃO copie o estilo/);
  assert.match(pn, /PRÓPRIO CONCEITO/);
  assert.match(pn, /única rodada/);
  assert.match(U.promptNivel({}), /Nenhum problema técnico/);
  assert.match(U.promptRetomada(), /sem renderizar/);
  assert.match(U.promptFatos({ unknown: ["99"] }), /"99"/);
});

test("schemas: exploração ≥ 3, sem autoaprovação, sfx no contrato da produção, revisão de nível; tetos por etapa", async () => {
  const U = await import(`${EXP}/unified-prompts.mjs`);
  assert.ok(!("publishable" in U.SCHEMA_ETAPA2.properties));
  assert.ok(!U.SCHEMA_ETAPA2.required.includes("publishable"));
  assert.ok(U.SCHEMA_ETAPA1.required.includes("exploration") && U.SCHEMA_ETAPA1.required.includes("choice"));
  assert.equal(U.SCHEMA_ETAPA1.properties.exploration.minItems, 3);
  for (const k of ["hook", "narrative", "centralDevice", "feasibility", "retention", "quality", "technique"]) assert.ok(U.SCHEMA_ETAPA1.properties.exploration.items.required.includes(k), k);
  assert.equal(U.SCHEMA_ETAPA1.properties.storyboard.items.properties.voice.minLength, 2);
  assert.deepEqual(U.SCHEMA_ETAPA2.properties.sfx.items.properties.kind.enum.slice(0, 2), ["impact", "impact_soft"]);
  assert.ok(U.SCHEMA_NIVEL.required.includes("level"));
  assert.deepEqual(U.SCHEMA_NIVEL.properties.level.properties.decision.enum, ["manteve", "revisou a composição", "revisou o conceito"]);
  const L = U.LIMITS;
  assert.equal(L.nivel.rounds, 1, "uma rodada de revisão: sem laço infinito");
  assert.equal(L.retomada.rounds, 1);
  assert.ok(L.etapa1.budgetUsd + L.etapa2.budgetUsd + L.nivel.budgetUsd + L.retomada.budgetUsd + L.fatos.budgetUsd <= L.totalUsd);
});

test("briefing: fatos, direitos de terceiros sem parceria, códigos internos fora da tela, acervo listado", async () => {
  const U = await import(`${EXP}/unified-prompts.mjs`);
  const md = U.briefingMarkdown({ brief: { brand: { name: "Marca X", tone: "direto", palette: { cor1: "#000" } }, idea: { message: "msg", cta: "Compre" } }, idea: { title: "T" }, facts: ["Camisas custam R$ 60,00"], rights: "Autorização comercial registrada: orgânico.", music: [{ id: "m1", title: "Trilha", mood: "upbeat", bpm: 120, seconds: 30 }], acervo: "- 57 fotos", omittedFacts: [{ fact: "frete grátis" }] });
  assert.match(md, /R\$ 60,00/);
  assert.match(md, /sem sugerir parceria/);
  assert.match(md, /Códigos internos/);
  assert.match(md, /Fora desta peça.*frete grátis/);
  assert.match(md, /m1 — Trilha/);
  assert.match(md, /57 fotos/);
});

test("preço do cadastro: uniforme vira uma frase; variado vira faixa; sem preço não inventa", async () => {
  const { priceFacts } = await import(`${EXP}/unified-prompts.mjs`);
  assert.deepEqual(priceFacts([], "X"), []);
  assert.match(priceFacts([{ priceCents: 6000 }, { priceCents: 6000 }], "X")[0], /R\$ 60,00/);
  const range = priceFacts([{ priceCents: 5000 }, { priceCents: 7990 }, {}], "X")[0];
  assert.match(range, /de R\$ 50,00 a R\$ 79,90/);
});

test("consumo da sessão: entrada inclui cache; custo ausente fica nulo (nunca zero)", async () => {
  const { sessionUsage } = await import(`${EXP}/unified-prompts.mjs`);
  assert.equal(sessionUsage(null, 10), null);
  const u = sessionUsage({ usage: { input_tokens: 10, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000, output_tokens: 50 }, num_turns: 7, modelUsage: { "claude-opus-5-5": {} }, subtype: "success" }, 1234);
  assert.equal(u.input, 1110); assert.equal(u.cached, 1000); assert.equal(u.output, 50); assert.equal(u.turns, 7);
  assert.equal(u.costUSD, null); assert.equal(u.model, "claude-opus-5-5");
  assert.equal(sessionUsage({ usage: {}, total_cost_usd: 1.25 }, 1).costUSD, 1.25);
});

test("composição: pacotes ampliados só no caminho do estúdio (lista fechada); o caminho clássico continua com a lista atual", async () => {
  const { checkComposition, EXPERIMENTAL_IMPORTS } = await import(`${P}/composition-check.js`);
  const file = (imports) => [{ path: "src/video/Video.tsx", content: `${imports.map((m, i) => `import * as m${i} from "${m}";`).join("\n")}\nexport const Video = () => null;\n` }];
  const extra = ["@remotion/transitions", "@remotion/transitions/slide", "@remotion/motion-blur", "@remotion/three", "three", "@react-three/fiber", "@remotion/paths", "@remotion/shapes", "@remotion/noise", "@remotion/media-utils"];
  assert.equal(checkComposition(file(extra), { extraImports: EXPERIMENTAL_IMPORTS }).ok, true);
  assert.equal(checkComposition(file(["@remotion/three"])).ok, false, "piloto sem a ampliação");
  for (const bad of ["child_process", "node:fs", "@remotion/lambda", "three/examples/jsm/loaders/GLTFLoader", "axios"]) assert.equal(checkComposition(file([bad]), { extraImports: EXPERIMENTAL_IMPORTS }).ok, false, bad);
  const many = [{ path: "src/video/Video.tsx", content: "export const Video = () => null;\n" }, ...Array.from({ length: 10 }, (_, i) => ({ path: `src/video/parts/P${i}.tsx`, content: "export const X = 1;\n" }))];
  assert.equal(checkComposition(many).ok, false);
  assert.equal(checkComposition(many, { maxFiles: 12 }).ok, true);
});

test("indicadores: 'minimalista', 'contemplativo' ou 'plano único' não desligam nada", async () => {
  const { creativeIndicators } = await import(`${P}/creative-indicators.js`);
  const files = [{ path: "src/video/Video.tsx", content: `export const Video = () => (<>${Array.from({ length: 5 }, () => `<Shot><Img src={staticFile("M1.png")} /></Shot>`).join("")}</>);` }];
  const times = Array.from({ length: 5 }, (_, i) => ({ start: i * 3, end: (i + 1) * 3 }));
  const mats = Array.from({ length: 6 }, (_, i) => ({ file: `M${i + 1}.png`, kind: "product" }));
  const plain = creativeIndicators({ files, sceneTimes: times, materials: mats, concept: { name: "Vitrine", idea: "coleção" } });
  for (const words of ["minimalista", "contemplativo", "plano único"]) {
    const r = creativeIndicators({ files, sceneTimes: times, materials: mats, concept: { name: words, idea: `peça ${words}`, visualDevice: words } });
    assert.equal(r.severe, plain.severe, words);
    assert.equal(r.findings.length, plain.findings.length, words);
  }
});

test("movimento (sem IA): trechos parados, cortes e área lisa medidos; aviso de que medir não é assistir", async () => {
  const M = await import(`${EXP}/kit/movimento.mjs`);
  const n = 4, fps = 2;
  const frame = (v) => Array(n).fill(v);
  const raw = Uint8Array.from([...frame(0), ...frame(0), ...frame(0), ...frame(0), ...frame(100), ...frame(100)]);
  const { motion, change1s } = M.motionSeries(raw, fps, n);
  assert.deepEqual(motion, [0, 0, 0, 0, 100, 0]);
  assert.equal(change1s[4], 100);
  const s = M.summarize({ motion, change1s, fps, flats: [1, 1, 0.5, 0.5], seqFps: 2 });
  assert.equal(s.segundos, 3);
  assert.deepEqual(s.trechosParados, [{ em: 0.5, segundos: 1.5 }]);
  assert.deepEqual(s.cortes, [2]);
  assert.equal(s.areaLisaMedia, 0.75);
  assert.equal(M.flatShare(new Uint8Array(90 * 160).fill(128)), 1);
  const noisy = Uint8Array.from({ length: 90 * 160 }, (_, i) => (i * 37) % 256);
  assert.equal(M.flatShare(noisy), 0);
  assert.match(await read(`${EXP}/kit/movimento.mjs`), /não substitui assistir/i);
  // Visuais distintos: um quadro por segundo agrupado por semelhança; volta a um visual já visto é registrada.
  const sec = (v) => Array(2).fill(frame(v)).flat();
  const looks = M.distinctLooks(Uint8Array.from([...sec(0), ...sec(200), ...sec(0), ...sec(90)]), 2, { n });
  assert.equal(looks.distintos, 3);
  assert.deepEqual(looks.porSegundo, [0, 1, 0, 2]);
  assert.deepEqual(looks.voltasAoMesmoVisual, [2]);
});

test("inventário: páginas de 24, ordem preservada", async () => {
  const { paginate } = await import(`${EXP}/kit/inventario.mjs`);
  const pages = paginate(Array.from({ length: 57 }, (_, i) => i));
  assert.deepEqual(pages.map((p) => p.length), [24, 24, 9]);
  assert.equal(pages[2][8], 56);
});

test("orquestrador oficial: sessão contínua, preparo durante a sessão, revisão de nível, só aprovação, refação manual", async () => {
  const src = await read(`${EXP}/unified-video.mjs`);
  assert.match(src, /approvalOnly: true/);
  assert.match(src, /redo: "manual"/, "sem pacote de refação: a reprovação fica retida para refação manual");
  assert.doesNotMatch(src, /publishable/);
  assert.match(src, /"--resume"/);
  assert.match(src, /--max-budget-usd/);
  assert.match(src, /startPreparo\(/);
  assert.match(src, /promptNivel\(/);
  assert.match(src, /promptRetomada\(/);
  assert.match(src, /renderedFacts\(/);
  assert.match(src, /studioCalls\?\.push/, "consumo de cada sessão no registro unificado");
  // O deploy do piloto leva as ferramentas do kit pelas referências literais (fechamento de "./x.mjs").
  for (const f of ["kit/movimento.mjs", "kit/inventario.mjs", "kit/preparar.mjs", "./preparo.mjs", "./unified-prompts.mjs", "./kit/ferramentas.mjs"]) assert.ok(src.includes(`"${f}"`), f);
  const video = await read("../scripts/editorial/codex-social-video.mjs");
  assert.match(video, /"\.\/video-studio\/unified-video\.mjs"/);
  assert.match(video, /VORIX_VIDEO_ARCH !== "classica"/);
  assert.match(video, /UNIFIED && mode !== "validate"/);
  const dockerfile = await read("../docker/video-worker.Dockerfile");
  assert.match(dockerfile, /@remotion\/three@4\.0\.547/);
  assert.match(dockerfile, /isnet-general-use/);
  assert.doesNotMatch(dockerfile, /birefnet/);
  assert.doesNotMatch(dockerfile, /@remotion\/lottie/);
  const { FERRAMENTAS_MD } = await import(`${EXP}/kit/ferramentas.mjs`);
  assert.match(FERRAMENTAS_MD, /preparar\.mjs recorte/);
  assert.match(FERRAMENTAS_MD, /M1-clara\.png/);
  assert.match(FERRAMENTAS_MD, /começando em 1/);
});

test("preparo: pedidos validados (só o kit, sem sobrescrever a logo, sem compra/login na gravação), cache pelo sha", async () => {
  const { validateRequest, recorteKey, RECORTE_VERSAO } = await import(`${EXP}/preparo.mjs`);
  const kit = "/var/tmp/x/kit";
  assert.equal(validateRequest({ tipo: "recorte", arquivo: "/kit/acervo/produtos/P001.webp", saida: "peca.png", modo: "pessoa" }, kit).src, "/var/tmp/x/kit/acervo/produtos/P001.webp");
  assert.ok(validateRequest({ tipo: "recorte", arquivo: "/kit/../etc/passwd.png", saida: "a.png", modo: "pessoa" }, kit).error);
  assert.ok(validateRequest({ tipo: "recorte", arquivo: "/etc/x.png", saida: "a.png", modo: "pessoa" }, kit).error);
  assert.ok(validateRequest({ tipo: "recorte", arquivo: "/kit/acervo/a.png", saida: "M1.png", modo: "pessoa" }, kit).error, "a logo oficial não é sobrescrita");
  assert.ok(validateRequest({ tipo: "recorte", arquivo: "/kit/acervo/a.png", saida: "a.png", modo: "x" }, kit).error);
  assert.equal(validateRequest({ tipo: "gravacao", passos: [{ action: "scrollTo", text: "Camisetas" }, { action: "click", text: "Ver produto" }] }, kit).tipo, "gravacao");
  for (const text of ["Finalizar compra", "Pagar com Pix", "Entrar", "Checkout"]) assert.ok(validateRequest({ tipo: "gravacao", passos: [{ action: "click", text }] }, kit).error, text);
  assert.ok(validateRequest({ tipo: "x" }, kit).error);
  assert.equal(recorteKey("abc", "pessoa"), `abc-pessoa-${RECORTE_VERSAO}.png`);
  const { requestFromArgs } = await import(`${EXP}/kit/preparar.mjs`);
  assert.deepEqual(requestFromArgs(["recorte", "/kit/acervo/produtos/P1.webp", "p1.png"]), { tipo: "recorte", arquivo: "/kit/acervo/produtos/P1.webp", saida: "p1.png", modo: "pessoa" });
  assert.ok(requestFromArgs(["recorte", "/etc/passwd", "x.png"]).error);
  assert.ok(requestFromArgs(["outro"]).error);
});

test("fatos do filme renderizado: medidos no vídeo, informativos (nunca reprovação)", async () => {
  const { renderedFacts } = await import(`${EXP}/unified-prompts.mjs`);
  assert.equal(renderedFacts(null).measured, false);
  assert.equal(renderedFacts({ ok: false }).measured, false);
  const m = { ok: true, segundos: 20, porSegundo: Array.from({ length: 20 }, (_, i) => ({ t: i, movimento: 1, mudancaContra1sAntes: i % 2 ? 10 : 2, areaLisa: i < 10 ? 0.7 : 0.2 })), trechosParados: [{ em: 2, segundos: 4 }, { em: 12, segundos: 2 }], cortes: [5, 10], areaLisaMedia: 0.45, visuais: { distintos: 4, voltasAoMesmoVisual: [9] }, texto: { medido: true, menorFonte: { px: 40 }, naZonaDaInterface: [], cortadoNoQuadro: [], sobreposicoes: [] } };
  const f = renderedFacts(m);
  assert.equal(f.measured, true);
  assert.equal(f.summary.stillSeconds, 6);
  assert.equal(f.summary.stillShare, 0.3);
  assert.equal(f.summary.visuals, 4);
  assert.equal(f.summary.returns, 1);
  assert.ok(f.lines.some((l) => /imagem parada: 6\.0 s \(30%/.test(l)));
  assert.ok(f.lines.some((l) => /fundo chapado em 45%/.test(l)));
  assert.ok(f.lines.some((l) => /menor fonte 40 px/.test(l)));
  assert.ok(!("severe" in f), "fatos não reprovam");
});

test("consumo real pelo histórico da sessão: deduplica por mensagem e soma cache; resumo do CLI não basta", async () => {
  const { transcriptTotals } = await import(`${EXP}/unified-prompts.mjs`);
  const msg = (id, u) => JSON.stringify({ type: "assistant", message: { id, usage: u } });
  const text = [msg("a", { input_tokens: 5, cache_creation_input_tokens: 100, cache_read_input_tokens: 0, output_tokens: 40 }), msg("a", { input_tokens: 5, cache_creation_input_tokens: 100, cache_read_input_tokens: 0, output_tokens: 40 }),
    JSON.stringify({ type: "user", message: { content: "x" } }), msg("b", { input_tokens: 2, cache_creation_input_tokens: 10, cache_read_input_tokens: 100, output_tokens: 7 }), "lixo"].join("\n");
  assert.deepEqual(transcriptTotals(text), { calls: 2, newInput: 7, cacheWrite: 110, cacheRead: 100, output: 47 });
  assert.deepEqual(transcriptTotals(""), { calls: 0, newInput: 0, cacheWrite: 0, cacheRead: 0, output: 0 });
});

test("FATOS lidos do briefing entregue ao agente (mesma lista, nada a mais)", async () => {
  const { factsFromBriefing, briefingMarkdown } = await import(`${EXP}/unified-prompts.mjs`);
  const md = briefingMarkdown({ brief: { brand: { name: "X" }, idea: {} }, idea: { title: "T" }, facts: ["Preço R$ 60,00", "Personalização na frente"], rights: "r", acervo: "- a", omittedFacts: [{ fact: "frete" }] });
  assert.deepEqual(factsFromBriefing(md), ["Preço R$ 60,00", "Personalização na frente"]);
  assert.deepEqual(factsFromBriefing("sem seção"), []);
});

test("conferência de números lê só tela e voz (o gancho do conceito é descrição técnica com escalas)", async () => {
  const src = await read(`${EXP}/unified-video.mjs`);
  assert.match(src, /hook: p\.storyboard\[0\]\?\.onScreenText/);
  assert.doesNotMatch(src, /hook: p\.concept\.hook/);
  assert.match(src, /before: flagged/);
});
