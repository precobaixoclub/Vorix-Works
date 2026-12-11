import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// 12/12/2026: OTIMIZAÇÃO DA REFAÇÃO. Antes: uma chamada reenviava ~63 mil caracteres (competências, receitas, regras e o
// código todo) e REESCREVIA todos os arquivos (17–21 mil tokens de saída); em seguida o estúdio editava de novo o mesmo
// código. Agora: edição parcial (patch atômico), um único agente editor e o que é técnico sem IA.
const P = "../dist/application/video-editing/programmatic";

// Composição de prova no formato real (helpers + cenas S0..S3 + Video que as monta em ordem).
const VIDEO = `import React from "react";
import { AbsoluteFill, Sequence } from "remotion";
import { SCENE_TIMES as ST } from "../lib/vorix/timing";
export const DURATION_IN_FRAMES = 300;
const C = { bg: "#101828", neon: "#00E86F" };
/** Selo usado só na cena 2. */
const Badge: React.FC<{ t: string }> = ({ t }) => <div style={{ color: C.neon }}>{t}</div>;
const Glow: React.FC = () => <div style={{ boxShadow: "0 0 40px #0f0" }} />;
const S0: React.FC = () => (
  <AbsoluteFill style={{ background: C.bg }}><div style={{ fontSize: 80 }}>QUANTO CUSTA?</div></AbsoluteFill>
);
const S1: React.FC = () => (
  <AbsoluteFill><Badge t="R$ 19,90" /></AbsoluteFill>
);
const S2: React.FC = () => (
  <AbsoluteFill><Glow /><div style={{ fontSize: 64 }}>NINGUÉM ACERTOU</div></AbsoluteFill>
);
const S3: React.FC = () => (
  <AbsoluteFill><div style={{ fontSize: 72 }}>LINK NA BIO</div></AbsoluteFill>
);
export const Video: React.FC = () => (
  <AbsoluteFill>
    {[S0, S1, S2, S3].map((S, i) => <Sequence key={i} from={Math.round(ST[i].start * 30)} durationInFrames={Math.round((ST[i].end - ST[i].start) * 30)}><S /></Sequence>)}
  </AbsoluteFill>
);`;
const FILES = [{ path: "src/video/Video.tsx", content: VIDEO }];
const COPY = { audience: "a", pain: "p", benefit: "b", hook: "h", cta: "Link na bio", scenes: [{ headline: "Quanto custa?", voice: "Quanto custa?" }, { headline: "R$ 19,90", voice: "Dezenove e noventa." }, { headline: "Ninguém acertou", voice: "Ninguém acertou." }, { headline: "Link na bio", voice: "Corre, link na bio." }] };
const BRIEF = { brand: { name: "Marca", tone: "divertido", palette: { primary: "#00E86F" }, design: { font: "Archivo", ink: "#101828", paper: "#ffffff", accent: "#00E86F" } }, idea: { title: "Roleta", message: "adivinhe o preço", cta: "link na bio" }, concept: { name: "Roleta do preço", idea: "o público chuta" }, facts: ["Suporte de celular R$ 19,90 (fonte: site)"], materials: [{ file: "M1.png", kind: "product", label: "suporte" }], seconds: 12, narration: true };
const TIMES = [{ scene: 0, start: 0, end: 3 }, { scene: 1, start: 3, end: 6 }, { scene: 2, start: 6, end: 9 }, { scene: 3, start: 9, end: 12 }];
const NARRATION = { audio: "v.wav", seconds: 11, words: [{ word: "Quanto", start: 0.1, end: 0.5 }, { word: "bio", start: 10.5, end: 10.9 }], script: "Quanto custa? Dezenove e noventa. Ninguém acertou. Corre, link na bio.", coverage: 1 };
const luma = { fps: 30, values: Array(360).fill(80), motion: [99, ...Array(359).fill(1)] };

test("patch ATÔMICO: trecho ausente ou repetido = nada muda; reescrita só com escopo amplo justificado; local > 40% recusado", async () => {
  const { applyPatch } = await import(`${P}/programmatic-edit.js`);
  const ok = applyPatch(FILES, { scope: "local", justification: "", rewrites: [], edits: [{ path: "src/video/Video.tsx", find: '<div style={{ fontSize: 72 }}>LINK NA BIO</div>', replace: '<div style={{ fontSize: 84 }}>LINK NA BIO</div>' }] });
  assert.equal(ok.ok, true);
  assert.equal(ok.stats.files, 1); assert.equal(ok.stats.added, 1); assert.equal(ok.stats.removed, 1);
  assert.match(ok.patch, /-  <AbsoluteFill><div style=\{\{ fontSize: 72 \}\}>LINK NA BIO/); assert.match(ok.patch, /\+  <AbsoluteFill><div style=\{\{ fontSize: 84 \}\}>LINK NA BIO/);
  // Uma edição válida + uma inválida → NADA é aplicado (sem estado intermediário).
  const bad = applyPatch(FILES, { scope: "local", justification: "", rewrites: [], edits: [{ path: "src/video/Video.tsx", find: "QUANTO CUSTA?", replace: "QUANTO É?" }, { path: "src/video/Video.tsx", find: "não existe no código", replace: "x" }] });
  assert.equal(bad.ok, false); assert.match(bad.errors.join(" "), /aparece 0 vez/);
  const dup = applyPatch(FILES, { scope: "local", justification: "", rewrites: [], edits: [{ path: "src/video/Video.tsx", find: "<AbsoluteFill>", replace: "<AbsoluteFill style={{}}>" }] });
  assert.equal(dup.ok, false); assert.match(dup.errors[0], /exato e único/);
  const ghost = applyPatch(FILES, { scope: "local", justification: "", rewrites: [], edits: [{ path: "src/video/Outro.tsx", find: "a", replace: "b" }] });
  assert.equal(ghost.ok, false);
  const rw = applyPatch(FILES, { scope: "local", justification: "", edits: [], rewrites: [{ path: "src/video/Video.tsx", content: "export const Video = () => null;" }] });
  assert.equal(rw.ok, false); assert.match(rw.errors[0], /escopo "amplo"/);
  const outside = applyPatch(FILES, { scope: "amplo", justification: "estrutura da cena precisa de outro componente", edits: [], rewrites: [{ path: "src/lib/vorix/timing.ts", content: "x" }] });
  assert.equal(outside.ok, false, "reescrita fora da composição nunca");
  // Edição "local" que troca quase o arquivo inteiro é recusada; a mesma com escopo amplo justificado passa.
  const half = VIDEO.split("\n").slice(0, 20).join("\n");
  const wide = { edits: [{ path: "src/video/Video.tsx", find: half, replace: half.split("\n").map((l) => `${l} // revisado`).join("\n") }], rewrites: [] };
  assert.equal(applyPatch(FILES, { ...wide, scope: "local", justification: "" }).ok, false);
  assert.equal(applyPatch(FILES, { ...wide, scope: "amplo", justification: "todas as cenas usam o mesmo corpo de texto: troca coordenada" }).ok, true);
});

test("diferença entre versões: arquivos, linhas e trechos exatos (formato unificado)", async () => {
  const { diffFiles, lineDiff, unifiedDiff } = await import(`${P}/programmatic-edit.js`);
  assert.deepEqual(lineDiff("a\nb\nc", "a\nB\nc\nd"), { added: 2, removed: 1 });
  const next = [{ path: "src/video/Video.tsx", content: VIDEO.replace("NINGUÉM ACERTOU", "NINGUÉM CHEGOU PERTO") }, { path: "src/video/parts/Novo.tsx", content: "export const Novo = () => null;" }];
  const d = diffFiles(FILES, next);
  assert.equal(d.files, 2);
  assert.deepEqual(d.perFile.map((f) => [f.path, f.status, f.added, f.removed]), [["src/video/Video.tsx", "alterado", 1, 1], ["src/video/parts/Novo.tsx", "novo", 1, 0]]);
  assert.match(d.patch, /@@ -\d+,\d+ \+\d+,\d+ @@/);
  assert.equal(unifiedDiff("x", "igual", "igual"), "");
});

test("falas: só as cenas do pedido mudam; fala igual não conta; cena fora do pedido = recusa", async () => {
  const { applyCopyChanges } = await import(`${P}/programmatic-edit.js`);
  const ok = applyCopyChanges(COPY, [{ scene: 4, headline: "Link na bio", voice: "Corre pro site, link na bio." }, { scene: 1, headline: "Quanto custa?", voice: "Quanto custa?" }], [4]);
  assert.equal(ok.ok, true); assert.deepEqual(ok.changed, [4]); assert.equal(ok.copy.scenes[3].voice, "Corre pro site, link na bio."); assert.equal(ok.copy.scenes[0], COPY.scenes[0]?.headline ? ok.copy.scenes[0] : null);
  assert.equal(COPY.scenes[3].voice, "Corre, link na bio.", "a copy anterior não é alterada");
  const bad = applyCopyChanges(COPY, [{ scene: 2, headline: "R$ 19,90", voice: "Só dezenove e noventa." }], [4]);
  assert.equal(bad.ok, false); assert.match(bad.errors[0], /cena 2 mudou, mas o pedido é só para a\(s\) cena\(s\) 4/);
});

test("recorte do código: cena pedida + helpers que ela usa + Video; as outras cenas ficam OMITIDAS; sem cena = arquivo inteiro", async () => {
  const { codeExcerpt, sceneComponents } = await import(`${P}/programmatic-edit.js`);
  assert.deepEqual(sceneComponents(VIDEO, 4), ["S0", "S1", "S2", "S3"]);
  const ex = codeExcerpt(FILES, [3], 4);
  assert.equal(ex.full, false);
  assert.match(ex.text, /const S2: React\.FC/); assert.match(ex.text, /const Glow/, "helper usado pela cena 3 vai junto");
  assert.match(ex.text, /export const Video/); assert.match(ex.text, /const C = /, "constantes vão junto");
  assert.doesNotMatch(ex.text, /QUANTO CUSTA\?/); assert.doesNotMatch(ex.text, /const Badge.*=>/, "helper só da cena 2 fica de fora");
  assert.match(ex.text, /\[OMITIDO: S0 = cena 1/);
  assert.deepEqual(ex.omitted.sort(), ["Badge", "S0", "S1", "S3"]);
  assert.equal(codeExcerpt(FILES, [], 4).full, true);
  assert.equal(codeExcerpt(FILES, [2], 6).full, true, "mapa não bate com o número de cenas = arquivo inteiro (nunca adivinha)");
});

test("contexto em camadas: medido por camada, sem o pacote criativo; muito menor que o pedido antigo de reescrita", async () => {
  const { redoContextSections, joinSections, sectionSizes } = await import(`${P}/programmatic-edit.js`);
  const { redoPrompt, classifyRedo } = await import(`${P}/programmatic-redo.js`);
  const reason = "Na última cena deixa o título com mais destaque";
  const c = classifyRedo(reason, 4);
  const { sections } = redoContextSections({ brief: BRIEF, copy: COPY, files: FILES, reason, interpretation: c.targets.join(", "), scenes: c.scenes, sceneTimes: TIMES, measured: ["cena 4: \"LINK NA BIO\" 24 px"], history: ["a roleta ficou pequena"], direction: "roleta que trava no preço" });
  assert.deepEqual(sections.map((s) => s.name), ["motor", "marca", "briefing", "decisoes", "estado", "codigo", "motivo", "historico"]);
  for (const s of sections) assert.equal(s.chars, s.text.length);
  const text = joinSections(sections);
  assert.match(text, /FATOS \(únicos números\/dados permitidos\): Suporte de celular R\$ 19,90/);
  assert.match(text, /cena 4: título "Link na bio" \/ fala "Corre, link na bio\."/);
  assert.match(text, /Mapa das cenas: cena 1 = S0 \(0\.0–3\.0 s\)/);
  assert.match(text, /PEDIDOS ANTERIORES .*a roleta ficou pequena/);
  assert.match(sectionSizes(sections), /^motor \d+, marca \d+/);
  const skills = { text: "SKILL ".repeat(3000), selected: ["x"] };
  const legacy = redoPrompt({ ...BRIEF, skills }, { files: FILES, copy: COPY, sceneTimes: TIMES }, reason, c);
  assert.ok(text.length < legacy.length * 0.4, `novo ${text.length} × antigo ${legacy.length}`);
  assert.doesNotMatch(text, /SKILL SKILL/, "competências criativas não vão na edição");
});

const ports = (o = {}) => {
  const seen = { asks: 0, edits: 0, studio: 0, narr: 0, previews: [], finals: [] };
  return { seen, ports: {
    ask: async () => { seen.asks += 1; throw new Error("a refação não reescreve o código"); },
    askEdit: o.askEdit ? async (stage, prompt) => { seen.edits += 1; seen.prompt = prompt; return o.askEdit(stage, prompt, seen.edits); } : undefined,
    ...(o.studio ? { studio: async (input) => { seen.studio += 1; seen.studioInput = input; return o.studio(input); } } : {}),
    renderPreview: async (files, frames, name) => { seen.previews.push(name); return o.preview ? o.preview(files, name) : { ok: true, sheet: "s.jpg" }; },
    renderFinal: async (files) => { seen.finals.push(files); return { ok: true, video: "novo.mp4", luma }; },
    narrateWith: async (voices) => { seen.narr += 1; return { audio: "nova.wav", seconds: 11, words: NARRATION.words, coverage: 1, natural: { syllablesPerSecond: 8.1, pauseShare: 0.02 }, hold: "naturalidade fora da referência da empresa" }; },
    ...(o.setFits ? { setFits: o.setFits } : {}),
  } };
};
const prev = (extra = {}) => ({ files: FILES, copy: COPY, narration: NARRATION, sceneTimes: TIMES, seconds: 12, video: "anterior.mp4", voice: "pm_alex", ...extra });
const patchOut = (edits, copy = []) => ({ output: { summary: "s", scope: "local", justification: "", edits, rewrites: [], copy }, usage: { inputTokens: 7000, cachedInputTokens: 0, outputTokens: 400 } });

test("refação criativa SEM estúdio: exatamente 1 edição parcial, nenhuma reescrita; cenas fora do pedido IDÊNTICAS; locução reaproveitada", async () => {
  const { redoProgrammaticVideo } = await import(`${P}/programmatic-redo.js`);
  const { seen, ports: p } = ports({ askEdit: () => patchOut([{ path: "src/video/Video.tsx", find: '<div style={{ fontSize: 72 }}>LINK NA BIO</div>', replace: '<div style={{ fontSize: 96, fontWeight: 900 }}>LINK NA BIO</div>' }]) });
  const r = await redoProgrammaticVideo({ brief: BRIEF, reason: "Na última cena deixa o título com mais destaque", prev: prev() }, p);
  assert.equal(r.ok, true, JSON.stringify(r.blocked ?? ""));
  assert.equal(seen.edits, 1); assert.equal(seen.asks, 0); assert.equal(seen.studio, 0); assert.equal(r.usage.calls, 1);
  assert.equal(seen.narr, 0, "fala igual: locução reaproveitada"); assert.ok(r.steps.includes("locução reaproveitada (a fala não mudou)"));
  assert.equal(r.narration, NARRATION);
  // Toda linha fora do trecho editado continua byte a byte igual.
  const before = VIDEO.split("\n"), after = r.code[0].content.split("\n");
  assert.equal(after.length, before.length);
  assert.deepEqual(after.map((l, i) => (l === before[i] ? null : i)).filter((i) => i !== null).length, 1);
  assert.match(seen.prompt, /\[OMITIDO: S0 = cena 1/, "só a cena pedida vai no pedido");
  assert.equal(r.edit.mode, "criativa"); assert.equal(r.edit.editor, "parcial"); assert.equal(r.edit.stop, "patch aplicado");
  assert.deepEqual([r.edit.stats.files, r.edit.stats.added, r.edit.stats.removed], [1, 1, 1]);
  assert.match(r.edit.context, /codigo \d+/);
  assert.ok(r.edit.renders >= 2, "prévia-base + verificação + final contados");
});

test("patch inválido/recusado: NADA é aplicado, nenhum render final, nenhuma segunda chamada", async () => {
  const { redoProgrammaticVideo } = await import(`${P}/programmatic-redo.js`);
  const { seen, ports: p } = ports({ askEdit: () => patchOut([{ path: "src/video/Video.tsx", find: "trecho inventado", replace: "x" }]) });
  const r = await redoProgrammaticVideo({ brief: BRIEF, reason: "Na última cena deixa o título com mais destaque", prev: prev() }, p);
  assert.equal(r.ok, false); assert.match(r.blocked.reason, /patch recusado \(nada foi aplicado\)/);
  assert.equal(seen.edits, 1); assert.equal(seen.finals.length, 0); assert.equal(r.edit.stop, "patch recusado");
  const junk = ports({ askEdit: () => ({ output: { files: FILES }, usage: { inputTokens: 1, cachedInputTokens: 0, outputTokens: 1 } }) });
  const j = await redoProgrammaticVideo({ brief: BRIEF, reason: "Na última cena deixa o título com mais destaque", prev: prev() }, junk.ports);
  assert.equal(j.ok, false); assert.match(j.blocked.reason, /patch válido/);
});

test("código editado que não executa: UMA correção por patch (nunca reescrita); se falhar de novo = bloqueio", async () => {
  const { redoProgrammaticVideo } = await import(`${P}/programmatic-redo.js`);
  let broken = true;
  const { seen, ports: p } = ports({
    askEdit: (stage, prompt, n) => (n === 1 ? patchOut([{ path: "src/video/Video.tsx", find: '<div style={{ fontSize: 72 }}>LINK NA BIO</div>', replace: '<div style={{ fontSize: 96 }}>LINK NA BIO</div>' }]) : patchOut([{ path: "src/video/Video.tsx", find: "fontSize: 96 }}", replace: "fontSize: 92 }}" }])),
    preview: (files, name) => (name.startsWith("verificacao") && broken ? (broken = false, { ok: false, kind: "code", error: "SyntaxError" }) : { ok: true, sheet: "s.jpg" }),
  });
  const r = await redoProgrammaticVideo({ brief: BRIEF, reason: "Na última cena deixa o título com mais destaque", prev: prev() }, p);
  assert.equal(r.ok, true, JSON.stringify(r.blocked ?? "")); assert.equal(seen.edits, 2); assert.match(seen.prompt, /NÃO EXECUTOU/);
  assert.match(r.code[0].content, /fontSize: 92/);
  const again = ports({ askEdit: () => patchOut([{ path: "src/video/Video.tsx", find: '<div style={{ fontSize: 72 }}>LINK NA BIO</div>', replace: '<div style={{ fontSize: 96 }}>LINK NA BIO</div>' }]), preview: (f, name) => (name.startsWith("verificacao") ? { ok: false, kind: "code", error: "SyntaxError" } : { ok: true, sheet: "s.jpg" }) });
  const b = await redoProgrammaticVideo({ brief: BRIEF, reason: "Na última cena deixa o título com mais destaque", prev: prev() }, again.ports);
  assert.equal(b.ok, false); assert.equal(again.seen.edits, 2, "orçamento: 1 edição + 1 correção"); assert.equal(again.seen.finals.length, 0);
});

test("estúdio = editor único: copy nova da cena pedida regrava a locução (com retenção medida); fala fora do pedido é recusada", async () => {
  const { redoProgrammaticVideo } = await import(`${P}/programmatic-redo.js`);
  const files = [{ path: "src/video/Video.tsx", content: VIDEO.replace("LINK NA BIO", "CORRE PRO SITE") }];
  const usage = { inputTokens: 60_000, cachedInputTokens: 50_000, outputTokens: 1200, turns: 4 };
  const { seen, ports: p } = ports({ studio: () => ({ ok: true, files, summary: "chamada nova", renders: 1, resolved: true, copy: [{ scene: 4, headline: "Corre pro site", voice: "Corre pro site agora." }], scope: "local", justification: "", stop: "resolvido", usage }) });
  const r = await redoProgrammaticVideo({ brief: BRIEF, reason: "Na última cena troca o texto para corre pro site", prev: prev() }, p);
  assert.equal(r.ok, true, JSON.stringify(r.blocked ?? "")); assert.equal(seen.studio, 1); assert.equal(seen.asks + (seen.edits ?? 0), 0);
  assert.equal(seen.narr, 1, "fala mudou: uma regravação"); assert.equal(r.copy.scenes[3].voice, "Corre pro site agora.");
  assert.equal(r.narration.hold, "naturalidade fora da referência da empresa", "locução fora da referência fica RETIDA para avaliação");
  assert.deepEqual(r.edit.copyChanged, [4]);
  const other = ports({ studio: () => ({ ok: true, files, summary: "s", renders: 1, resolved: true, copy: [{ scene: 1, headline: "Outro", voice: "Outra fala." }], scope: "local", justification: "", stop: "resolvido", usage }) });
  const b = await redoProgrammaticVideo({ brief: BRIEF, reason: "Na última cena troca o texto para corre pro site", prev: prev() }, other.ports);
  assert.equal(b.ok, false); assert.match(b.blocked.reason, /cena 1 mudou, mas o pedido é só para a\(s\) cena\(s\) 4/);
  const wide = ports({ studio: () => ({ ok: true, files: [{ path: "src/video/Video.tsx", content: "export const DURATION_IN_FRAMES = 300;\nexport const Video = () => null;" }], summary: "s", renders: 1, resolved: true, copy: [], scope: "local", justification: "", stop: "resolvido", usage }) });
  const w = await redoProgrammaticVideo({ brief: BRIEF, reason: "Na última cena troca o texto para corre pro site", prev: prev() }, wide.ports);
  assert.equal(w.ok, false); assert.match(w.blocked.reason, /fora do escopo/);
});

test("refação TÉCNICA (aparelho cortado / texto fora da área segura): zero chamadas de IA; sem solução = diagnóstico", async () => {
  const { redoProgrammaticVideo, classifyRedo, planRedo } = await import(`${P}/programmatic-redo.js`);
  const c = classifyRedo("o celular ficou cortado no final", 4);
  assert.deepEqual(c.targets.sort(), ["fit", "scene"]); assert.deepEqual(c.fit, { media: true }); assert.equal(planRedo(c).fitOnly, true);
  assert.equal(classifyRedo("o texto ficou cortado na segunda cena", 4).fit?.clipText, true);
  assert.equal(planRedo(classifyRedo("a roleta ficou pequena", 4)).aiEdit, true, "tamanho de elemento é criativo");
  // Celular parado com 30% abaixo da borda na última cena; depois do ajuste, inteiro.
  const phone = (t, dy = 0) => ({ t, items: [{ text: "ACHOU?", p: "0.3.0.0", x: 240, y: 300, w: 600, h: 80, fs: 64, o: 1, vis: 1 }], imgs: [{ src: "tela.png", x: 270, y: 930 + dy, w: 540, h: 1240, o: 1, p: "0.3.0.1.0", dev: { x: 240, y: 900 + dy, w: 600, h: 1300, up: 1, p: "0.3.0.1" } }] });
  let fits = [];
  const { seen, ports: p } = ports({ setFits: (f) => { fits = [...f]; }, preview: () => ({ ok: true, sheet: "s.jpg", layout: [9.25, 9.75, 10.25, 10.75].map((t) => phone(t, fits.length ? -300 : 0)) }) });
  const r = await redoProgrammaticVideo({ brief: BRIEF, reason: "o celular ficou cortado no final", prev: prev() }, p);
  assert.equal(r.ok, true, JSON.stringify(r.blocked ?? "")); assert.equal(seen.edits + seen.asks + seen.studio, 0, "nenhuma IA");
  assert.equal(r.edit.mode, "tecnica"); assert.equal(r.edit.editor, "nenhum"); assert.equal(seen.narr, 0);
  assert.ok(r.fits.some((f) => f.imgs?.includes("tela.png") && f.up === 1));
  const moving = ports({ setFits: () => undefined, preview: () => ({ ok: true, sheet: "s.jpg", layout: [9.25, 9.75, 10.25].map((t, i) => phone(t, i * 120)) }) });
  const m = await redoProgrammaticVideo({ brief: BRIEF, reason: "o celular ficou cortado no final", prev: prev() }, moving.ports);
  assert.equal(m.ok, false); assert.match(m.blocked.reason, /diagnóstico sem IA/); assert.match(m.blocked.reason, /em movimento/);
  assert.equal(moving.seen.edits + moving.seen.asks + moving.seen.studio, 0);
});

test("refação MISTA: o agente faz só a parte criativa; a técnica (aparelho cortado) fica com o ajuste determinístico", async () => {
  const { redoProgrammaticVideo } = await import(`${P}/programmatic-redo.js`);
  const usage = { inputTokens: 40_000, cachedInputTokens: 30_000, outputTokens: 800, turns: 3 };
  const { seen, ports: p } = ports({ setFits: () => undefined, studio: () => ({ ok: true, files: [{ path: "src/video/Video.tsx", content: VIDEO.replace("LINK NA BIO", "CORRE PRO SITE") }], summary: "s", renders: 1, resolved: true, copy: [], scope: "local", justification: "", stop: "resolvido", usage }) });
  const r = await redoProgrammaticVideo({ brief: BRIEF, reason: "o celular ficou cortado no final e troca o texto da última cena para corre pro site", prev: prev() }, p);
  assert.equal(r.ok, true, JSON.stringify(r.blocked ?? "")); assert.equal(r.edit.mode, "mista"); assert.equal(seen.studio, 1);
  assert.ok(seen.studioInput.technical.some((t) => /celular/.test(t)), "o estúdio sabe que a parte técnica é do sistema");
  assert.match(seen.studioInput.context, /PARTE TÉCNICA DO PEDIDO/);
});

test("aparelho cortado: o planejador traz a MOLDURA inteira para o quadro sem cobrir texto; fundo e entrada animada ficam de fora", async () => {
  const { planLayoutFit, layoutDefects, layoutDiagnostics } = await import(`${P}/layout-fit.js`);
  const s = (t, imgs, items = []) => ({ t, items, imgs });
  const dev = { x: 240, y: 900, w: 600, h: 1300, up: 1, p: "0.1" };
  const cut = [0, 0.5, 1].map((t) => s(t, [{ src: "tela.png", x: 270, y: 930, w: 540, h: 1240, o: 1, p: "0.1.0", dev }]));
  assert.equal(layoutDefects(cut, [{ start: 0, end: 2 }]).length, 0, "produção: sem a opção, o aparelho não é mexido às cegas");
  const plan = planLayoutFit(cut, [{ start: 0, end: 2 }], [], { media: true });
  const f = plan.fits[0];
  assert.equal(f.kind, "geometry"); assert.deepEqual(f.imgs, ["tela.png"]); assert.equal(f.up, 1);
  const y1 = f.scale * (dev.y - f.cy) + f.cy + f.dy, h = dev.h * f.scale;
  assert.ok(y1 >= 0 && y1 + h <= 1920, `moldura inteira no quadro (${y1}–${y1 + h})`);
  // Texto que o aparelho passaria a cobrir = diagnóstico, nunca esconde texto.
  const blocked = planLayoutFit(cut.map((x) => ({ ...x, items: [{ text: "COMPRE AGORA", p: "0.2", x: 100, y: 640, w: 880, h: 120, fs: 64, o: 1, vis: 1 }] })), [{ start: 0, end: 2 }], [], { media: true });
  assert.equal(blocked.fits.length, 0); assert.match(blocked.unresolved[0], /cobriria o texto "COMPRE AGORA"/);
  const bg = planLayoutFit([0, 0.5].map((t) => s(t, [{ src: "fundo.jpg", x: -100, y: -100, w: 1300, h: 2200, o: 1, blur: 24 }])), [{ start: 0, end: 2 }], [], { media: true });
  assert.equal(bg.fits.length + bg.unresolved.length, 0, "fundo desfocado sangrando é escolha da composição");
  const diag = layoutDiagnostics([0, 0.5].map((t) => s(t, [{ src: "fundo.jpg", x: 0, y: 0, w: 1080, h: 1920, o: 1, blur: 24 }, { src: "foto.jpg", x: 0, y: 400, w: 1080, h: 1080, o: 1, nw: 400, nh: 400 }])), [{ start: 0, end: 2 }]);
  assert.ok(diag.some((d) => /"foto\.jpg" ampliada 2\.7×/.test(d))); assert.ok(diag.some((d) => /fundo "fundo\.jpg" com desfoque de 24 px/.test(d)));
  const rep = layoutDiagnostics([0.5, 3.5, 6.5].map((t) => s(t, [{ src: "roleta.png", x: 100, y: 500, w: 800, h: 800, o: 1 }])), [{ start: 0, end: 3 }, { start: 3, end: 6 }, { start: 6, end: 9 }]);
  assert.ok(rep.some((d) => /material "roleta\.png" aparece em 3 cenas/.test(d)));
});

test("texto cortado pelo contêiner (≥ 1 s, parado): reduz até caber, nunca abaixo de 28 px; revelação passageira fica de fora", async () => {
  const { planLayoutFit } = await import(`${P}/layout-fit.js`);
  const item = (vis) => ({ text: "SUPORTE CELULAR", p: "0.1.0.2", x: 200, y: 800, w: 700, h: 80, fs: 60, o: 1, vis, visible: { x: 200, y: 800, w: Math.round(700 * vis), h: 80 } });
  const plan = planLayoutFit([0, 0.5, 1, 1.5].map((t) => ({ t, items: [item(0.8)] })), [{ start: 0, end: 2 }], [], { clipText: true });
  const f = plan.fits.find((x) => x.texts.includes("SUPORTE CELULAR"));
  assert.ok(f && f.scale <= 0.8 && 60 * f.scale >= 28, JSON.stringify(plan));
  const brief = planLayoutFit([0, 0.5].map((t) => ({ t, items: [item(0.8)] })), [{ start: 0, end: 2 }], [], { clipText: true });
  assert.equal(brief.fits.length, 0, "revelação por máscara (< 1 s) não é defeito");
  const tiny = planLayoutFit([0, 0.5, 1].map((t) => ({ t, items: [item(0.3)] })), [{ start: 0, end: 2 }], [], { clipText: true });
  assert.match(tiny.unresolved.join(" "), /ficaria com 18 px/);
});

test("kit: o aplicador ancora o ajuste pela IMAGEM e a sonda mede a moldura, o caminho e o tamanho do arquivo; verificação do estúdio no kit", () => {
  const kit = readFileSync(new URL("../assets/video-kit/src/index.tsx", import.meta.url), "utf8");
  assert.match(kit, /f\.imgs\?\.length/); assert.match(kit, /f\.up \?\? 0/);
  assert.match(kit, /const deviceOf = /); assert.match(kit, /nw: img\.naturalWidth/); assert.match(kit, /p: pathOf\(img, host\)/);
  assert.match(readFileSync(new URL("../assets/video-kit/src/lib/vorix/fit.ts", import.meta.url), "utf8"), /imgs\?: string\[\]; up\?: number/);
  const check = readFileSync(new URL("../assets/video-kit/check.mjs", import.meta.url), "utf8");
  for (const v of ["RESOLVIDO-TÉCNICO", "SEM REGRESSÃO", "SEM PROGRESSO", "SEM MUDANÇA", "NÃO COMPILA"]) assert.ok(check.includes(v), v);
  assert.match(check, /\/app\/dist\/application\/video-editing\/programmatic\/layout-fit\.js/);
  const deploy = readFileSync(new URL("../scripts/deploy/deploy-video-engine.sh", import.meta.url), "utf8");
  assert.match(deploy, /KIT_FILES="src\/index\.tsx src\/lib\/vorix\/fit\.ts check\.mjs capture\.mjs"/);
  const smoke = readFileSync(new URL("../scripts/deploy/video-engine-smoke.mjs", import.meta.url), "utf8");
  assert.match(smoke, /media: true, measure/); assert.match(smoke, /SEM MUDANÇA/);
});

test("estúdio na refação: prompt de editor único com critérios de parada, verificação e teto; produção inalterada", async () => {
  const { studioRedoPrompt, studioDockerArgs, stopReason, STUDIO, REDO_SCHEMA } = await import("../scripts/editorial/programmatic-studio.mjs");
  const p = studioRedoPrompt({ brief: { brand: { name: "PBC" }, seconds: 12 }, context: "DECISÕES CRIATIVAS APROVADAS (mantenha): …", redo: "o título da cena 4 ficou pequeno", scenes: [4], technical: ['"celular cortado"'], seconds: 12 });
  assert.match(p, /ÚNICO editor desta refação/); assert.match(p, /ferramenta Edit, trecho a trecho/); assert.match(p, /node \/kit\/check\.mjs/);
  assert.match(p, /QUANDO PARAR/); assert.match(p, /SEM PROGRESSO/); assert.match(p, new RegExp(`Teto desta sessão: ${STUDIO.redoMaxTurns} turnos`));
  assert.match(p, /PARTE TÉCNICA \("celular cortado"\)/); assert.match(p, /Foco: cena\(s\) 4/);
  const redo = studioDockerArgs({ id: "x", kit: "/k", out: "/o", home: "/h", image: "img", redo: true });
  assert.equal(redo[redo.indexOf("--max-turns") + 1], String(STUDIO.redoMaxTurns)); assert.equal(STUDIO.redoMaxTurns, 16);
  assert.equal(redo[redo.indexOf("--max-budget-usd") + 1], String(STUDIO.redoBudgetUsd));
  assert.deepEqual(JSON.parse(redo[redo.indexOf("--json-schema") + 1]), REDO_SCHEMA);
  const prod = studioDockerArgs({ id: "x", kit: "/k", out: "/o", home: "/h", image: "img" });
  assert.equal(prod[prod.indexOf("--max-turns") + 1], "50", "produção: mesmo teto de antes"); assert.equal(prod.includes("--max-budget-usd"), false);
  assert.equal(stopReason({ subtype: "error_max_turns" }, null), "teto de turnos");
  assert.equal(stopReason({ subtype: "error_max_budget_usd", is_error: true }, null), "teto de consumo");
  assert.equal(stopReason({ subtype: "success" }, { done: true, resolved: true }), "resolvido");
  assert.equal(stopReason({ subtype: "success" }, { done: true, resolved: false }, [{ ok: true, defects: 2 }, { ok: true, defects: 2 }, { ok: true, defects: 3 }]), "sem progresso");
  assert.equal(stopReason(null, null), "sem resposta do estúdio");
});

test("cache: chamada de uso único sem gravação de cache; sessões longas mantêm o cache", async () => {
  const { cacheEnv } = await import("../scripts/editorial/claude-ask.mjs");
  assert.deepEqual(cacheEnv(false), { DISABLE_PROMPT_CACHING: "1" });
  assert.deepEqual(cacheEnv(true), {}); assert.deepEqual(cacheEnv(), {});
  const pilot = readFileSync(new URL("../scripts/editorial/codex-social-video.mjs", import.meta.url), "utf8");
  assert.match(pilot, /programmaticEditAsk[\s\S]{0,400}promptCache: false/);
  assert.match(pilot, /askEdit: programmaticEditAsk\(jobDir, operations, partialEditSchema\)/);
});

test("voz: meta de pausas ajustada ao TEXTO (referência, não limite); locução fora dos requisitos fica RETIDA", async () => {
  const { paceFor } = await import("../scripts/editorial/brand-voice.mjs");
  const { narrationHold, redoPrevContext, studioCheckConfig, editTrace } = await import("../scripts/editorial/programmatic-video-host.mjs");
  const pace = { syllablesPerSecond: 6.4, pauseShare: 0.14, tolerance: 0.12 };
  assert.equal(paceFor(pace, "Roleta da sorte. Qual é o preço? Ninguém acertou, mas você pode. Corre pro site, link na bio."), pace, "texto com frases comporta as pausas da referência");
  const flat = paceFor(pace, "Compare preços em dois cliques e economize hoje mesmo");
  assert.equal(flat.pauseShare, 0); assert.equal(flat.syllablesPerSecond, 6.4, "o ritmo da empresa não muda"); assert.match(flat.basis, /ajustadas ao texto/);
  assert.equal(narrationHold({ coverage: 1, extra: 0, natural: { syllablesPerSecond: 6.5, pauseShare: 0.14, questionsScript: 0, questionsHeard: 0 } }, { pace }), null);
  assert.match(narrationHold({ coverage: 0.9, extra: 1 }, undefined), /cobertura do roteiro 90%; 1 palavra\(s\) a mais/);
  assert.match(narrationHold({ coverage: 1, extra: 0, natural: { syllablesPerSecond: 8.13, pauseShare: 0.02, questionsScript: 1, questionsHeard: 0 } }, { pace }), /naturalidade fora da referência/);
  const { humanReviewRequired } = await import(`${P}/publication-guard.js`);
  assert.match(humanReviewRequired({ narration: { hold: "cobertura 90%" }, audio: { narration: true } }), /locução retida para avaliação humana: cobertura 90%/);
  assert.deepEqual(redoPrevContext({ review: { problems: ["texto 24 px"] }, direction: { concept: "roleta" }, redo: { reason: "r2", history: ["r1"] } }), { problems: ["texto 24 px"], direction: "roleta", history: ["r1", "r2"] });
  const cfg = studioCheckConfig({ seconds: 12, times: TIMES, scenes: [4], baseline: 2 });
  assert.equal(cfg.frames.length, 24); assert.deepEqual(cfg.scenes[3], { start: 9, end: 12 }); assert.equal(cfg.baseline, 2);
  assert.match(editTrace({ why: "estúdio habilitado", stats: { files: 1, added: 3, removed: 1 }, renders: 4, context: "marca 800" }), /1 arquivo\(s\), \+3\/−1 linhas · renders 4/);
});

test("refação só visual reaproveita a locução e a nova versão registra a edição e o histórico de pedidos", async () => {
  const { redoDraft } = await import("../scripts/editorial/programmatic-video-host.mjs");
  const previous = { programmatic: { audio: { narration: true, voice: "pm_alex", music: { mode: "auto" } }, narration: { script: "x", voice: "pm_alex", engine: "voxcpm2", model: "m", hold: "fora" }, code: FILES, sceneTimes: TIMES, seconds: 12, redo: { reason: "r1" } } };
  const edit = { mode: "criativa", editor: "estudio", why: "w", stop: "resolvido", stats: { files: 1, added: 1, removed: 1, perFile: [] }, renders: 3 };
  const d = redoDraft(previous, { kind: "rerender", code: FILES, copy: COPY, seconds: 12, classification: { targets: ["scene"], scenes: [4] }, plan: { reuse: [] }, steps: [], notes: [], usage: { calls: 1, inputTokens: 1, cachedInputTokens: 0, outputTokens: 1, aiMs: 1 }, fits: [], edit }, "r2");
  assert.equal(d.programmatic.narration, previous.programmatic.narration, "locução anterior (com a retenção) reaproveitada");
  assert.deepEqual(d.programmatic.redo.history, ["r1"]); assert.equal(d.programmatic.redo.edit, edit);
});

test("isolamento: a voz de uma empresa nunca é carregada para outra", async () => {
  const { parseBrandVoice } = await import("../scripts/editorial/brand-voice.mjs");
  const raw = { workspaceId: "ws-a", engine: "voxcpm2", reference: { file: "/opt/vorix-voz/referencias/a.wav", sha256: "a".repeat(64), authorization: "autorizada pelo cliente em 11/12" }, gender: "m" };
  assert.equal(parseBrandVoice(raw, "ws-a").profile.workspaceId, "ws-a");
  const other = parseBrandVoice(raw, "ws-b");
  assert.equal(other.ok, false); assert.match(other.error, /outra empresa/);
});

test("estudo do revisor: perde defeito que o atual pega = NÃO elegível; mede falsos positivos/negativos, tokens e tempo", async () => {
  const { scoreStudy, matchesReason, STUDY_CASES_SQL } = await import("../scripts/editorial/review-model-study.mjs");
  assert.equal(matchesReason(["o celular está cortado na última cena"], ["Refação pedida pelo cliente: celular cortado no final"]), true);
  assert.equal(matchesReason(["música alta"], ["o fundo ficou borrado"]), false);
  const cases = [
    { id: "v1", human: { verdict: "reject", reasons: ["celular cortado no final"] }, results: { atual: { verdict: "reject", findings: ["celular cortado"], inputTokens: 34000, outputTokens: 1900, ms: 18000 }, barato: { verdict: "approve", findings: [], inputTokens: 34000, outputTokens: 900, ms: 7000 } } },
    { id: "v2", human: { verdict: "approve", reasons: [] }, results: { atual: { verdict: "approve", findings: [] }, barato: { verdict: "reject", findings: ["ritmo"] } } },
    { id: "v3", human: { verdict: "reject", reasons: ["a logo pequena no fecho"] }, results: { atual: { verdict: "reject", findings: ["logo pequena"] }, barato: { verdict: "reject", findings: ["logo pequena demais"] } } },
  ];
  const s = scoreStudy(cases, { reference: "atual" });
  assert.equal(s.atual.caught, 2); assert.equal(s.atual.falseNegatives, 0); assert.equal(s.atual.eligible, null);
  assert.equal(s.barato.falseNegatives, 1); assert.equal(s.barato.falsePositives, 1); assert.deepEqual(s.barato.missedVsReference, ["v1"]);
  assert.equal(s.barato.eligible, false); assert.match(s.barato.notEligibleBecause.join(" "), /perdeu 1 defeito/);
  assert.equal(s.barato.composition.total, 2);
  assert.match(STUDY_CASES_SQL, /Refação pedida pelo cliente/);
});
