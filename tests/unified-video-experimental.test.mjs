import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// ARQUITETURA CRIATIVA UNIFICADA — PROVA EXPERIMENTAL (12/12/2026). Agente único, instruções positivas, sem autoaprovação
// artística, ferramentas ampliadas por lista fechada de pacotes, indicadores sem dispensa por palavra. Nada disso está no piloto.
const P = "../dist/application/video-editing/programmatic";
const EXP = "../scripts/editorial/experimental";
const read = (p) => readFile(new URL(p, import.meta.url), "utf8");

test("prompts do agente unificado: conhece o acervo antes da ideia, repertório sem obrigação, sem layout fixo nem mínimos", async () => {
  const U = await import(`${EXP}/unified-prompts.mjs`);
  const p1 = U.promptEtapa1({ brand: "Marca X", idea: { title: "Qualidade premium, preço de fábrica", message: "m", cta: "Compre no site" } });
  assert.match(p1, /CONHEÇA O MATERIAL ANTES DE TER A IDEIA/);
  assert.match(p1, /Nenhuma técnica é obrigatória e não há quantidade mínima/);
  assert.match(p1, /PRÉVIA ECONÔMICA/);
  assert.match(p1, /evolua a ideia/);
  // Nada de layout pronto nem de proibições artísticas da arquitetura antiga.
  for (const banned of [/execute — não troque/i, /NUNCA/, /Hero/, /PriceCard/, /mínimo de \d+ (cortes|cenas|fotos)/i, /A inspeção/i]) assert.doesNotMatch(p1, banned);
  const p2 = U.promptEtapa2({ words: [{ word: "olá", start: 0.1, end: 0.4 }], times: [{ start: 0, end: 2 }], seconds: 12.5, music: "nenhuma" });
  assert.match(p2, /quem decide se está publicável é a pessoa/);
  assert.match(p2, /375 quadros/);
  assert.match(U.promptCorrecao({ problems: ["texto na zona"] }), /preservando a ideia e a composição/);
  assert.match(U.promptFatos({ unknown: ["99"] }), /"99"/);
});

test("schemas: etapa 2 não tem campo de autoaprovação; storyboard exige voz; limites definidos antes, com a 001 como referência", async () => {
  const U = await import(`${EXP}/unified-prompts.mjs`);
  assert.ok(!("publishable" in U.SCHEMA_ETAPA2.properties));
  assert.ok(!U.SCHEMA_ETAPA2.required.includes("publishable"));
  assert.ok(U.SCHEMA_ETAPA1.required.includes("storyboard"));
  assert.equal(U.SCHEMA_ETAPA1.properties.storyboard.items.properties.voice.minLength, 2);
  const L = U.LIMITS;
  assert.equal(L.reference.usd, 3.51);
  assert.ok(L.totalUsd <= 2 * L.reference.usd + 0.01, "teto total no máximo 2× a referência");
  assert.ok(L.etapa1.budgetUsd + L.etapa2.budgetUsd + L.correcao.budgetUsd + L.fatos.budgetUsd <= L.totalUsd + 0.31);
  assert.equal(L.correcao.rounds, 1);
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

test("composição: pacotes ampliados só no caminho experimental (lista fechada); o piloto continua com a lista atual", async () => {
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
});

test("inventário: páginas de 24, ordem preservada", async () => {
  const { paginate } = await import(`${EXP}/kit/inventario.mjs`);
  const pages = paginate(Array.from({ length: 57 }, (_, i) => i));
  assert.deepEqual(pages.map((p) => p.length), [24, 24, 9]);
  assert.equal(pages[2][8], 56);
});

test("isolamento: orquestrador exige imagem experimental, recusa a pasta do motor, sem pacote de refação e só aprovação", async () => {
  const src = await read(`${EXP}/unified-video.mjs`);
  assert.match(src, /exige a imagem experimental/);
  assert.match(src, /não roda na pasta de produção/);
  assert.match(src, /approvalOnly: true/);
  assert.doesNotMatch(src, /redo:/, "sem pacote de refação: reprovação vira refação manual, nunca o motor antigo");
  assert.doesNotMatch(src, /no-session-persistence/);
  assert.match(src, /"--resume"/);
  assert.match(src, /--max-budget-usd/);
  assert.match(src, /teto total da prova/);
  assert.doesNotMatch(src, /publishable/);
  const dockerfile = await read("../docker/experimental/video-unified.Dockerfile");
  assert.match(dockerfile, /@remotion\/three@4\.0\.547/);
  assert.doesNotMatch(dockerfile, /@remotion\/lottie/);
  const guide = await read(`${EXP}/kit/FERRAMENTAS.md`);
  assert.match(guide, /recortar/);
});
