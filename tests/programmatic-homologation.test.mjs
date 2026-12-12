// Homologação do fluxo programático (01/12/2026): áudio medido no arquivo final, revisão medida do render
// (pausas classificadas, fecho, progressão, layout real), números da copy, refação por motivo e restrição por empresa.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const P = "../dist/application/video-editing/programmatic";

test("revisão medida: pausa de leitura e pausa sob a fala aceitas; tela estática excessiva e fecho longo reprovados", async () => {
  const { reviewPacing } = await import(`${P}/render-review.js`);
  const fps = 30;
  // 0–2 s movimento; 2–5 s parado (3 s) com 9 palavras visíveis (leitura pede 0,8 + 3 = 3,8 s) → leitura;
  // 5–6 s movimento; 6–10,5 s parado (4,5 s) sem texto e sem fala → estática excessiva; 10,5–11 movimento; 11–14 parado após a última palavra (3 s) → fecho longo.
  const motion = [99, ...Array(59).fill(1), ...Array(90).fill(0.05), ...Array(30).fill(1), ...Array(135).fill(0.05), ...Array(15).fill(1), ...Array(90).fill(0.05)];
  const layout = [{ t: 2.5, items: [{ text: "Compare antes de comprar e economize hoje mesmo sempre", x: 100, y: 600, w: 800, h: 200, fs: 80, o: 1 }] }];
  const words = [{ start: 0.2, end: 1.5 }, { start: 10.6, end: 11.0 }];
  const r = reviewPacing({ motion, fps, seconds: 14, words, layout });
  const kinds = r.pauses.map((p) => `${p.kind}:${p.ok}`);
  assert.deepEqual(kinds, ["leitura:true", "estatica-excessiva:false", "encerramento-prolongado:false"]);
  assert.equal(r.ending.ok, false, "3 s depois da última palavra (máx. 2,3 s)");
  // A mesma pausa de 3,5 s SOB A FALA é aceita (a voz carrega a cena).
  const speaking = reviewPacing({ motion: [99, ...Array(29).fill(1), ...Array(105).fill(0.05), ...Array(30).fill(1)], fps, seconds: 5.5, words: [{ start: 1, end: 4.4 }, { start: 4.5, end: 5 }] });
  assert.equal(speaking.pauses[0].kind, "fala"); assert.equal(speaking.pauses[0].ok, true);
});

test("revisão medida: progressão conta troca grande ou texto novo; movimento contínuo sem novidade reprova", async () => {
  const { reviewPacing } = await import(`${P}/render-review.js`);
  const fps = 30, n = 12 * fps;
  const motion = [99, ...Array(n - 1).fill(0.8)];
  const drift = Array(n).fill(3); // câmera derivando o tempo todo: muda, mas não traz nada novo
  const flat = reviewPacing({ motion, change1s: drift, fps, seconds: 12 });
  assert.equal(flat.progression.ok, false); assert.equal(flat.progression.maxGap, 12);
  const cuts = drift.map((v, i) => (i % 90 === 45 ? 40 : v)); // troca de conteúdo a cada 3 s
  assert.equal(reviewPacing({ motion, change1s: cuts, fps, seconds: 12 }).progression.ok, true);
  const texts = reviewPacing({ motion, change1s: drift, fps, seconds: 12, layout: [0, 3, 6, 9].map((t) => ({ t, items: [{ text: `dado ${t}`, x: 100, y: 600, w: 500, h: 90, fs: 70, o: 1 }] })) });
  assert.equal(texts.progression.ok, true, "texto novo visível é informação nova");
});

test("revisão medida do layout real: área segura, texto cortado, fonte mínima, sobreposição", async () => {
  const { reviewLayout, renderProblems, reviewPacing } = await import(`${P}/render-review.js`);
  const item = (text, x, y, w, h, fs = 60) => ({ text, x, y, w, h, fs, o: 1 });
  const layout = [0, 0.5, 1].map((t) => ({ t, items: [item("Título seguro", 100, 700, 800, 120), item("CTA na base", 100, 1700, 600, 90), item("rodapé", 100, 1000, 300, 30, 22), item("cortado", 900, 900, 400, 80)] }));
  const r = reviewLayout(layout);
  assert.ok(r.unsafe.some((u) => u.text === "CTA na base" && u.zone === "base"));
  assert.ok(!r.unsafe.some((u) => u.text === "Título seguro"));
  assert.ok(r.overflow.some((o) => o.text === "cortado"));
  assert.equal(r.minFont.px, 22);
  const problems = renderProblems(reviewPacing({ motion: [99, 1, 1], fps: 30, seconds: 1 }), r);
  assert.ok(problems.some((p) => /zona coberta/.test(p)) && problems.some((p) => /sai do quadro/.test(p)) && problems.some((p) => /22px/.test(p)));
  // Entrada animada que só atravessa a borda numa amostra não conta.
  const pass = reviewLayout([{ t: 0, items: [item("entra", 100, 1800, 300, 80)] }, { t: 0.5, items: [item("entra", 100, 900, 300, 80)] }]);
  assert.equal(pass.unsafe.length, 0);
  assert.equal(reviewLayout(undefined).measured, false, "sem layout = não medido (nunca inventado)");
  // Sobreposição que persiste ≥ 1 s (um texto esconde o outro) reprova; troca de título na transição (1 amostra) não.
  const over = reviewLayout([0, 0.5, 1, 1.5].map((t) => ({ t, items: [item("Score", 100, 600, 400, 120, 90), item("49", 120, 620, 300, 200, 200)] })));
  assert.equal(over.persistentOverlaps.length, 1); assert.equal(over.persistentOverlaps[0].seconds, 2);
  const swap = reviewLayout([{ t: 0, items: [item("Antes", 100, 600, 400, 120)] }, { t: 0.5, items: [item("Antes", 100, 600, 400, 120), item("Depois", 110, 610, 400, 120)] }, { t: 1, items: [item("Depois", 110, 610, 400, 120)] }]);
  assert.equal(swap.persistentOverlaps.length, 0); assert.equal(swap.overlaps.length, 1);
  assert.ok(renderProblems(reviewPacing({ motion: [99, 1, 1], fps: 30, seconds: 1 }), over).some((p) => /sobreposto/.test(p)));
});

test("QG do fechamento: checagens classificadas no lugar do 'trecho parado'; decorativo fica manual", async () => {
  const { programmaticChecks } = await import(`${P}/programmatic-finish.js`);
  const { reviewPacing, reviewLayout } = await import(`${P}/render-review.js`);
  const pacing = reviewPacing({ motion: [99, ...Array(29).fill(1), ...Array(150).fill(0.05)], change1s: Array(180).fill(2), fps: 30, seconds: 6, words: [{ start: 0.1, end: 0.9 }] });
  const layout = reviewLayout([{ t: 0, items: [{ text: "Oi tudo bem", x: 100, y: 800, w: 600, h: 100, fs: 70, o: 1 }] }]);
  const p = { v: 1, seconds: 6, audio: { narration: false, music: { mode: "none" } }, transitions: { dips: [], measured: true, longestStill: { at: 1, seconds: 5 } }, review: { pacing, layout }, copyCheck: { unknown: ["37%"], codes: [] } };
  const by = Object.fromEntries(programmaticChecks({ p, finalAudio: { tracks: 0 } }).map((c) => [c.id, c.status]));
  assert.equal(by["motion-still"], undefined, "o número único de trecho parado saiu");
  assert.equal(by.ending, "fail"); assert.equal(by["decorative-motion"], "manual");
  assert.equal(by["safe-area"], "pass"); assert.equal(by["legibility-size"], "pass");
  assert.equal(by["copy-numbers"], "fail", "número da copy fora dos fatos reprova");
  assert.equal(by["commercial-approval"], "manual");
});

test("copy: números conferidos contra os fatos; código interno apontado", async () => {
  const { copyNumbersCheck } = await import(`${P}/programmatic-brief.js`);
  const copy = { hook: "Economize 30%", cta: "Veja no site", scenes: [{ headline: "Modelo 000048", voice: "Em 2 cliques você compara" }] };
  const r = copyNumbersCheck(copy, ["Desconto de 30% na linha", "Compare em 2 cliques"]);
  assert.deepEqual(r.unknown, ["000048"]); assert.deepEqual(r.codes, ["000048"]);
});

test("análise estática: a IA não usa console nem acessa o DOM (o registro de layout é da raiz do kit)", async () => {
  const { checkComposition } = await import(`${P}/composition-check.js`);
  const f = (content) => checkComposition([{ path: "src/video/Video.tsx", content }]);
  assert.match(f(`export const Video = () => { console.log("VORIX_LAYOUT {}"); return null; };`).issues.join(), /console/);
  assert.match(f(`export const Video = () => { document.body.innerHTML = ""; return null; };`).issues.join(), /DOM/);
  assert.equal(f(`import React from "react";\nexport const Video = () => null;`).ok, true);
});

test("refação: o motivo é interpretado por regras auditáveis e só a etapa responsável é refeita", async () => {
  const { classifyRedo, planRedo } = await import(`${P}/programmatic-redo.js`);
  const c1 = classifyRedo("A música está alta demais, pode abaixar");
  assert.deepEqual(c1.targets, ["music"]); assert.equal(c1.music.gainDeltaDb, -4);
  assert.equal(planRedo(c1).finishOnly, true, "música: só o fechamento, sem IA e sem render");
  const c2 = classifyRedo("Troca a voz por uma voz masculina");
  assert.equal(c2.voice.voice, "pm_alex"); assert.equal(planRedo(c2).narrate, true); assert.equal(planRedo(c2).aiEdit, false);
  const c3 = classifyRedo("Sem música, por favor");
  assert.equal(c3.music.mode, "none");
  const c4 = classifyRedo("Na segunda cena troca o texto 'melhor preço' por 'compare preços'", 5);
  assert.ok(c4.targets.includes("text") && c4.targets.includes("scene")); assert.deepEqual(c4.scenes, [2]); assert.equal(planRedo(c4).aiEdit, true);
  const c5 = classifyRedo("O final está muito longo e devagar", 5);
  assert.ok(c5.targets.includes("pace")); assert.deepEqual(c5.scenes, [5]);
  const c6 = classifyRedo("Não gostei");
  assert.deepEqual(c6.targets, ["composition"], "sem regra: composição pela IA com o motivo literal");
  assert.ok(planRedo(classifyRedo("A voz ficou estranha")).unclear, "pedido de voz sem mudança concreta vai para a pessoa");
});

test("refação: tempos reajustados no código SEM IA (SCENE_TIMES)", async () => {
  const { retimeCode } = await import(`${P}/programmatic-redo.js`);
  const files = [{ path: "src/video/Video.tsx", content: `export const DURATION_IN_FRAMES = 300;\nexport const SCENE_TIMES: { start: number; end: number }[] = [{ start: 0, end: 4 }, { start: 4, end: 10 }];\nexport const Video = () => null;` }];
  const out = retimeCode(files, [{ scene: 0, start: 0, end: 4.6 }, { scene: 1, start: 4.6, end: 11.5 }], 11.5);
  assert.match(out[0].content, /SCENE_TIMES: \{ start: number; end: number \}\[\] = \[\{ start: 0\.00, end: 4\.60 \}, \{ start: 4\.60, end: 11\.50 \}\];/);
  assert.match(out[0].content, /DURATION_IN_FRAMES = 345;/);
  assert.equal(retimeCode([{ path: "src/video/Video.tsx", content: "export const Video = () => null;" }], [], 8), null);
});

test("refação ponta a ponta (portas falsas): música sem IA/render; voz reaproveita o render; texto = 1 edição parcial + render", async () => {
  const { redoProgrammaticVideo } = await import(`${P}/programmatic-redo.js`);
  const brief = { brand: { name: "X", tone: "t", palette: {} }, idea: { title: "a", message: "b", cta: "c" }, facts: ["Compare em 2 cliques"], materials: [], seconds: 10, narration: true };
  const code = `export const DURATION_IN_FRAMES = 300;\nexport const SCENE_TIMES = [{ start: 0, end: 4 }, { start: 4, end: 10 }];\nexport const Video = () => null;`;
  const copy = { audience: "a", pain: "p", benefit: "b", hook: "h", cta: "c", scenes: [{ headline: "Um", voice: "Compare preços" }, { headline: "Dois", voice: "Em dois cliques" }] };
  const narration = { audio: "voz.wav", seconds: 8, words: [{ word: "Compare", start: 0.1, end: 0.5 }, { word: "preços", start: 0.5, end: 1 }, { word: "Em", start: 4.1, end: 4.3 }, { word: "dois", start: 4.3, end: 4.6 }, { word: "cliques", start: 4.6, end: 5 }], script: "Compare preços Em dois cliques" };
  const prev = { files: [{ path: "src/video/Video.tsx", content: code }], copy, narration, sceneTimes: [{ scene: 0, start: 0, end: 3.95 }, { scene: 1, start: 3.95, end: 8 }], seconds: 8, video: "anterior.mp4", voice: "pf_dora" };
  const log = { asks: 0, edits: 0, renders: 0, narr: [] };
  const ports = (shift = 0) => ({
    ask: async () => { log.asks += 1; throw new Error("a refação não reescreve o código inteiro"); },
    // 12/12/2026: texto = EDIÇÃO PARCIAL (patch) — só o trecho e a fala da cena 2 mudam.
    askEdit: async () => { log.edits += 1; return { output: { summary: "fala da cena 2", scope: "local", justification: "", edits: [{ path: "src/video/Video.tsx", find: "export const Video = () => null;", replace: "export const Video = () => null; // cena 2: em dois cliques só" }], rewrites: [], copy: [{ scene: 2, headline: "Dois", voice: "Em dois cliques só" }] }, usage: { inputTokens: 6_000, cachedInputTokens: 0, outputTokens: 300 } }; },
    renderPreview: async () => ({ ok: true, sheet: "s.jpg" }),
    renderFinal: async () => { log.renders += 1; return { ok: true, video: "novo.mp4", luma: { fps: 30, values: Array(300).fill(80), motion: [99, ...Array(299).fill(1)] } }; },
    narrateWith: async (voices, v) => { log.narr.push(v); return { audio: `voz-${v}.wav`, seconds: 8 + shift, words: narration.words.map((w) => ({ ...w, start: w.start + (w.start > 4 ? shift : 0), end: w.end + (w.start > 4 ? shift : 0) })) }; },
  });
  const m = await redoProgrammaticVideo({ brief, reason: "abaixa a música", prev }, ports());
  assert.equal(m.ok, true); assert.equal(m.kind, "finish-only"); assert.equal(m.video, "anterior.mp4"); assert.equal(log.asks + log.renders, 0, "sem IA e sem render");
  const v = await redoProgrammaticVideo({ brief, reason: "quero voz masculina", prev }, ports(0));
  assert.equal(v.kind, "finish-only", "mesmos tempos: render reaproveitado"); assert.deepEqual(log.narr, ["pm_alex"]); assert.equal(v.narration.audio, "voz-pm_alex.wav"); assert.equal(log.renders, 0);
  const v2 = await redoProgrammaticVideo({ brief, reason: "quero voz masculina", prev }, ports(0.8));
  assert.equal(v2.kind, "rerender"); assert.equal(log.asks + log.edits, 0, "tempos reajustados sem IA"); assert.equal(log.renders, 1);
  assert.match(v2.code[0].content, /start: 4\.\d\d/);
  const t = await redoProgrammaticVideo({ brief, reason: "Na segunda cena troca o texto para 'em dois cliques só'", prev }, ports(0.3));
  assert.equal(t.ok, true, JSON.stringify(t.blocked ?? "")); assert.equal(t.kind, "rerender"); assert.equal(log.edits, 1, "texto: 1 edição parcial"); assert.equal(log.asks, 0, "nenhuma reescrita completa"); assert.equal(t.usage.calls, 1);
  assert.equal(t.edit.editor, "parcial"); assert.equal(t.edit.stats.files, 1); assert.match(t.edit.patch, /\+export const Video = \(\) => null; \/\/ cena 2/);
  assert.ok(t.steps.some((s) => /locução regravada/.test(s)));
});

test("refação com estúdio: o estúdio é o EDITOR ÚNICO (nenhuma reescrita antes dele); falhou sem chamar o modelo = edição parcial; não resolveu = diagnóstico", async () => {
  const { redoProgrammaticVideo } = await import(`${P}/programmatic-redo.js`);
  const brief = { brand: { name: "X", tone: "t", palette: {} }, idea: { title: "a", message: "b", cta: "c" }, facts: [], materials: [], seconds: 10, narration: true };
  const code = `export const DURATION_IN_FRAMES = 300;\nexport const SCENE_TIMES = [{ start: 0, end: 4 }, { start: 4, end: 10 }];\nexport const Video = () => null;`;
  const copy = { audience: "a", pain: "p", benefit: "b", hook: "h", cta: "c", scenes: [{ headline: "Um", voice: "Compare" }, { headline: "Dois", voice: "Agora" }] };
  const prev = { files: [{ path: "src/video/Video.tsx", content: code }], copy, sceneTimes: [{ scene: 0, start: 0, end: 4 }, { scene: 1, start: 4, end: 8 }], seconds: 8, video: "anterior.mp4" };
  const seen = { studio: [], previews: [], finals: [], asks: 0, edits: 0 };
  const studioFiles = [{ path: "src/video/Video.tsx", content: `${code}\n// ajustado no estúdio` }];
  const usage = { inputTokens: 50_000, cachedInputTokens: 40_000, outputTokens: 900, turns: 5 };
  const ports = (studio = "ok") => ({
    ask: async () => { seen.asks += 1; throw new Error("sem reescrita completa"); },
    askEdit: async () => { seen.edits += 1; return { output: { summary: "logo maior", scope: "local", justification: "", edits: [{ path: "src/video/Video.tsx", find: "export const Video = () => null;", replace: "export const Video = () => null; // logo maior" }], rewrites: [], copy: [] }, usage: { inputTokens: 5_000, cachedInputTokens: 0, outputTokens: 200 } }; },
    renderPreview: async (files, frames, name) => { seen.previews.push(name); return { ok: true, sheet: "s.jpg" }; },
    renderFinal: async (files) => { seen.finals.push(files[0].content); return { ok: true, video: "novo.mp4", luma: { fps: 30, values: Array(240).fill(80), motion: [99, ...Array(239).fill(1)] } }; },
    studio: async (input) => { seen.studio.push(input);
      if (studio === "ok") return { ok: true, files: studioFiles, summary: "logo maior", renders: 2, resolved: true, copy: [], scope: "local", justification: "", stop: "resolvido", usage };
      if (studio === "unresolved") return { ok: false, reason: "teto", resolved: false, diagnosis: "a logo só cresce se a chamada sair da cena", stop: "teto de turnos", usage };
      return { ok: false, reason: "sem credencial do Claude" }; },
  });
  const r = await redoProgrammaticVideo({ brief, reason: "A logo está pequena na última cena", prev }, ports());
  assert.equal(r.ok, true); assert.equal(seen.studio.length, 1); assert.equal(seen.studio[0].redo, "A logo está pequena na última cena");
  assert.equal(seen.asks + seen.edits, 0, "estúdio habilitado: NENHUMA outra IA edita o código");
  assert.match(seen.studio[0].context, /DECISÕES CRIATIVAS APROVADAS/); assert.doesNotMatch(seen.studio[0].context, /CÓDIGO (COMPLETO|RELEVANTE)/, "o estúdio lê o código do kit");
  assert.deepEqual(seen.studio[0].scenes, [2]);
  assert.equal(seen.previews[0], "refacao-base", "o kit recebe a composição ANTERIOR antes do estúdio");
  assert.match(seen.finals[0], /ajustado no estúdio/, "o render final usa a composição do estúdio");
  assert.equal(r.edit.editor, "estudio"); assert.equal(r.edit.stop, "resolvido"); assert.equal(r.edit.stats.added, 1);
  assert.ok(r.steps.some((s) => /estúdio do Claude \(editor único\): 2 prévia/.test(s)));
  // Estúdio sem chamar o modelo (sem credencial) → fluxo alternativo: edição parcial, com a justificativa registrada.
  const f = await redoProgrammaticVideo({ brief, reason: "A logo está pequena na última cena", prev }, ports("down"));
  assert.equal(f.ok, true); assert.equal(seen.edits, 1); assert.equal(f.edit.editor, "parcial"); assert.match(f.edit.why, /estúdio indisponível/);
  assert.match(seen.finals[1], /logo maior/);
  // Estúdio consumiu e não resolveu → DIAGNÓSTICO, nenhuma outra chamada de IA.
  const u = await redoProgrammaticVideo({ brief, reason: "A logo está pequena na última cena", prev }, ports("unresolved"));
  assert.equal(u.ok, false); assert.equal(u.blocked.stage, "estudio"); assert.match(u.blocked.reason, /a logo só cresce/); assert.match(u.blocked.reason, /teto de turnos/);
  assert.equal(seen.edits, 1, "sem edição parcial depois do estúdio que não resolveu");
  const m = await redoProgrammaticVideo({ brief, reason: "abaixa a música", prev }, ports());
  assert.equal(m.kind, "finish-only"); assert.equal(seen.studio.length, 3, "só fechamento de áudio: sem estúdio");
});

test("estúdio recebe o pedido da refação no prompt", async () => {
  const { studioPrompt } = await import("../scripts/editorial/programmatic-studio.mjs");
  const brief = { brand: { name: "X" }, idea: { title: "a" }, facts: [], seconds: 15 };
  assert.match(studioPrompt({ brief, redo: "troca a cor do fundo" }), /REFAÇÃO PEDIDA PELO CLIENTE[^\n]*troca a cor do fundo/);
  assert.doesNotMatch(studioPrompt({ brief }), /REFAÇÃO PEDIDA/);
});

test("refação no piloto: mudança de música aplicada e rascunho filho preserva o histórico", async () => {
  const { applyMusicChange, redoDraft } = await import("../scripts/editorial/programmatic-video-host.mjs");
  assert.deepEqual(applyMusicChange({ narration: true, music: { mode: "library", trackId: "x" } }, { gainDeltaDb: -4 }), { narration: true, music: { mode: "library", trackId: "x" }, musicGainDb: -8 });
  assert.deepEqual(applyMusicChange({ narration: false, music: { mode: "auto" } }, { mode: "auto", mood: "elegant" }).music, { mode: "auto", mood: "elegant" });
  assert.deepEqual(applyMusicChange({ narration: false, music: { mode: "auto" } }, { mode: "none" }).music, { mode: "none" });
  const previous = { schemaVersion: 1, strategy: "programmatic", programmatic: { v: 1, seconds: 10, audio: { narration: true, voice: "pf_dora", music: { mode: "auto" } }, narration: { script: "a", seconds: 8, words: [], coverage: 1, voice: "pf_dora" }, transitions: { dips: [], measured: true }, review: { pacing: {}, layout: {} }, brief: { x: 1 }, sources: [{ objectKey: "t/w/a.png" }], code: [], fullCopy: {} } };
  const redo = { ok: true, kind: "finish-only", classification: { targets: ["music"], scenes: [] }, plan: { reuse: ["render visual"] }, music: { mode: "none" }, code: [], copy: { hook: "h", cta: "c", scenes: [] }, seconds: 10, usage: { calls: 0, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, aiMs: 0 }, notes: [], steps: ["refeito: só o fechamento de áudio"] };
  const d = redoDraft(previous, redo, "sem música");
  assert.equal(d.programmatic.audio.music.mode, "none"); assert.equal(d.music, "none");
  assert.deepEqual(d.programmatic.review, previous.programmatic.review, "mesmo render: a revisão medida do render continua valendo");
  assert.equal(d.programmatic.redo.kind, "finish-only"); assert.deepEqual(d.programmatic.sources, previous.programmatic.sources);
});

const hasFfmpeg = async () => { try { const { runFfmpegCapture } = await import("../dist/infrastructure/video-editing/ffmpeg-media-analysis.js"); return (await runFfmpegCapture(["-version"], { timeoutMs: 10_000 })).exitCode === 0; } catch { return false; } };

test("áudio (FFmpeg real): master medido no MP4 final ≤ −1 dBTP; 'sem áudio' sem faixa; locução crua não vaza", { timeout: 240_000 }, async (t) => {
  if (!(await hasFfmpeg())) return t.skip("FFmpeg indisponível");
  const { runFfmpegCapture } = await import("../dist/infrastructure/video-editing/ffmpeg-media-analysis.js");
  const { masterAudio, stripAudio, measureLoudness, envelopeCorrelation, AAC_SAFE_ARGS } = await import("../dist/infrastructure/video-editing/audio-master.js");
  const { buildProgrammaticFinishDeps } = await import("../dist/infrastructure/video-editing/programmatic-finish-deps.js");
  assert.ok(AAC_SAFE_ARGS.join(" ").includes("-aac_is 0 -aac_pns 0"), "AAC sem estéreo por intensidade e sem PNS (causa do +2,5 dBTP)");
  const dir = await mkdtemp(join(tmpdir(), "vorix-audio-"));
  try {
    // "render" com a locução crua como faixa (voz sintética = tons modulados) + trilha estéreo quente
    const video = join(dir, "render.mp4"), music = join(dir, "trilha.wav");
    assert.equal((await runFfmpegCapture(["-y", "-f", "lavfi", "-i", "color=c=gray:s=270x480:d=6:r=30", "-f", "lavfi", "-i", "sine=f=220:d=6,volume='if(lt(mod(t,1),0.5),1,0)':eval=frame", "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", video], { timeoutMs: 60_000 })).exitCode, 0);
    assert.equal((await runFfmpegCapture(["-y", "-f", "lavfi", "-i", "anoisesrc=d=6:c=pink:a=0.9", "-f", "lavfi", "-i", "sine=f=60:d=6", "-filter_complex", "[0:a][1:a]amerge=inputs=2,volume=2[a]", "-map", "[a]", "-ac", "2", "-ar", "48000", music], { timeoutMs: 60_000 })).exitCode, 0);
    const out = join(dir, "final.mp4");
    const m = await masterAudio({ video, music, output: out });
    const final = await measureLoudness(out);
    assert.equal(m.measuredOn, "final");
    assert.ok(final.truePeakDb <= -1, `pico verdadeiro no MP4 final ${final.truePeakDb} dBTP`);
    assert.ok(Math.abs(final.truePeakDb - m.truePeakDb) < 0.05, "o valor relatado é o do arquivo final");
    const deps = buildProgrammaticFinishDeps({});
    assert.ok((await envelopeCorrelation(video, out)) < 0.3, "música sozinha: a locução crua do render não vaza");
    assert.ok((await envelopeCorrelation(video, video)) > 0.95);
    const mute = join(dir, "mudo.mp4");
    await stripAudio(video, mute);
    assert.equal(await deps.audioTracks(mute), 0); assert.equal(await deps.audioTracks(video), 1);
    assert.equal(await measureLoudness(mute), null);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("áudio do vídeo restrito às empresas com o motor ativo (empresas de teste até a homologação)", async () => {
  const { default: Fastify } = await import("fastify");
  const { registerVideoAudioRoutes, InMemoryVideoAudioRepository } = await import("../dist/interfaces/api/routes/v1/video-audio.route.js");
  const app = Fastify();
  app.decorateRequest("zunoContext", null);
  app.addHook("onRequest", async (req) => { req.zunoContext = { principal: { userId: "u1", tenantId: "tenant-a", role: "owner" } }; });
  app.setErrorHandler((e, _req, reply) => reply.status(e.statusCode ?? 500).send({ error: e.message }));
  await registerVideoAudioRoutes(app, {
    repository: new InMemoryVideoAudioRepository(),
    editorialIdeaRepository: { get: async (_ws, id) => ({ id, format: "video" }) },
    workspaceRepository: { getById: async (id) => ({ id, tenantId: "tenant-a" }), findById: async (id) => ({ id, tenantId: "tenant-a" }) },
    objectStorage: { put: async () => undefined, resolvePublicUrl: (k) => `https://x/${k}` },
    assetsDir: "/nao-existe",
    isEnabled: (ws) => ws === "ws-teste",
  });
  const data = (r) => { const b = r.json(); return b.data ?? b; };
  const off = await app.inject({ method: "GET", url: "/video-audio/catalog?workspaceId=ws-cliente" });
  assert.equal(off.statusCode, 200); assert.equal(data(off).enabled, false, "empresa fora da lista: o painel não aparece");
  const put = await app.inject({ method: "PUT", url: "/editorial-ideas/i1/video-audio", payload: { workspaceId: "ws-cliente", settings: { narration: "off", voice: "auto", music: { mode: "none" } } } });
  assert.equal(put.statusCode, 404, "fora da lista não grava");
  const up = await app.inject({ method: "POST", url: "/video-audio/client-music", payload: { workspaceId: "ws-cliente", title: "x", data: "AAAA", rightsConfirmed: true } });
  assert.equal(up.statusCode, 404, "fora da lista não recebe música");
  const on = await app.inject({ method: "GET", url: "/video-audio/catalog?workspaceId=ws-teste" });
  assert.equal(data(on).enabled, true);
  const putOn = await app.inject({ method: "PUT", url: "/editorial-ideas/i1/video-audio", payload: { workspaceId: "ws-teste", settings: { narration: "off", voice: "auto", music: { mode: "none" } } } });
  assert.equal(putOn.statusCode, 200);
  await app.close();
});

test("alinhamento: roteiro por extenso × Whisper em algarismos (números, % e endereço do site) mede a fala correta", async () => {
  const { alignScriptToAsr } = await import("../dist/application/video-editing/word-alignment.js");
  const { SPEECH_ALIAS } = await import("../dist/application/video-editing/pronunciation-check.js");
  const words = (t) => t.split(/\s+/).map((w, i) => ({ word: w, start: i * 0.4, end: i * 0.4 + 0.35 }));
  const script = "Essa oferta recebeu quarenta e nove de cem. Tá treze por cento mais barata. Confira em Preço Baixo Club ponto com ponto br.".split(/\s+/);
  assert.equal(alignScriptToAsr(script, words("Essa oferta recebeu 49 de 100. Está 13% mais barata. Confira em preçobaixoclub.com.br."), SPEECH_ALIAS).coverage, 1);
  const digits = "Essa oferta marcou 49 de 100.".split(/\s+/);
  assert.equal(alignScriptToAsr(digits, words("Essa oferta marcou 49 de 100.")).coverage, 1, "roteiro em algarismos continua igual");
  assert.ok(alignScriptToAsr(script, words("Essa oferta recebeu 12 de 100. Está 30% mais barata. Confira no site."), SPEECH_ALIAS).coverage < 0.85, "número errado continua reprovando");
});

test("prancha de quadros do vídeo programático (sem lista de clipes): 12 quadros pelo vídeo inteiro, FFmpeg real", async (t) => {
  if (!(await hasFfmpeg())) { t.skip("ffmpeg indisponível"); return; }
  const { runFfmpegCapture, renderSceneContactSheet } = await import("../dist/infrastructure/video-editing/ffmpeg-media-analysis.js");
  const dir = await mkdtemp(join(tmpdir(), "vorix-sheet-"));
  try {
    const video = join(dir, "v.mp4");
    assert.equal((await runFfmpegCapture(["-y", "-f", "lavfi", "-i", "testsrc2=s=1080x1920:r=30:d=12.5", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "ultrafast", video], { timeoutMs: 120_000 })).exitCode, 0);
    const sheet = join(dir, "sheet.jpg");
    await renderSceneContactSheet(video, sheet, { clips: [], fps: 30, aspect: "9:16", durationSeconds: 12.5 });
    assert.ok(existsSync(sheet), "prancha gerada");
    const probe = await runFfmpegCapture(["-i", sheet], { timeoutMs: 10_000 });
    const [, w, h] = /(\d{3,4})x(\d{3,4})/.exec(probe.stderr) ?? [];
    assert.ok(Number(w) > 700 && Number(h) > Number(w), `3 colunas × 4 linhas (${w}x${h})`);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("refação da voz: render antigo só é reaproveitado se a última palavra couber com folga (o PBC refeito cortou '…link na bio')", async () => {
  const { redoProgrammaticVideo } = await import(`${P}/programmatic-redo.js`);
  const brief = { brand: { name: "X", tone: "t", palette: {} }, idea: { title: "a", message: "b", cta: "c" }, facts: [], materials: [], seconds: 10, narration: true };
  const code = `export const DURATION_IN_FRAMES = 240;\nexport const SCENE_TIMES = [{ start: 0, end: 4 }, { start: 4, end: 8 }];\nexport const Video = () => null;`;
  const copy = { audience: "a", pain: "p", benefit: "b", hook: "h", cta: "c", scenes: [{ headline: "Um", voice: "Compare preços" }, { headline: "Dois", voice: "Link na bio" }] };
  const words = (lastEnd) => [{ word: "Compare", start: 0.1, end: 0.5 }, { word: "preços", start: 0.5, end: 1 }, { word: "Link", start: 4.1, end: 4.4 }, { word: "na", start: 4.4, end: 4.6 }, { word: "bio", start: 4.6, end: lastEnd }];
  const prev = { files: [{ path: "src/video/Video.tsx", content: code }], copy, narration: { audio: "v.wav", seconds: 7, words: words(5), script: "Compare preços Link na bio" }, sceneTimes: [{ scene: 0, start: 0, end: 3.95 }, { scene: 1, start: 3.95, end: 8 }], seconds: 8, video: "anterior.mp4", voice: "pf_dora" };
  let renders = 0;
  const ports = (lastEnd) => ({ ask: async () => { throw new Error("sem IA"); }, renderPreview: async () => ({ ok: true, sheet: "s.jpg" }),
    renderFinal: async () => { renders += 1; return { ok: true, video: "novo.mp4", luma: { fps: 30, values: Array(300).fill(80), motion: [99, ...Array(299).fill(1)] } }; },
    narrateWith: async () => ({ audio: "nova.wav", seconds: lastEnd + 0.3, words: words(lastEnd) }) });
  const cabe = await redoProgrammaticVideo({ brief, reason: "a narração falou errado o preço", prev }, ports(5.2));
  assert.equal(cabe.kind, "finish-only", "fala termina com folga: reaproveita o render");
  const corta = await redoProgrammaticVideo({ brief, reason: "a narração falou errado o preço", prev }, ports(7.7));
  assert.equal(corta.kind, "rerender", "a última palavra não caberia: renderiza de novo com a duração da fala");
  assert.ok(corta.seconds >= 7.7 + 0.6);
  assert.equal(renders, 1);
});

test("julgamento 'não publicável' com estúdio: o defeito volta para o estúdio (que vê os quadros), não para correção às cegas", async () => {
  const { studioPrompt } = await import("../scripts/editorial/programmatic-studio.mjs");
  const p = studioPrompt({ brief: { brand: { name: "X" }, idea: {}, facts: [], seconds: 15 }, measured: ["medido: texto sobre a estampa"] });
  assert.match(p, /cara de documento \(ficha, formulário/); assert.match(p, /repetição e foto parada com texto por cima só quando forem intenção do conceito/); assert.match(p, /medido: texto sobre a estampa/);
  const { readFile } = await import("node:fs/promises");
  const src = await readFile(new URL("../src/application/video-editing/programmatic/programmatic-production.ts", import.meta.url), "utf8");
  assert.match(src, /const viaStudio = options\.assessCorrection === false && Boolean\(ports\.studio\)/);
  const video = await readFile(new URL("../scripts/editorial/codex-social-video.mjs", import.meta.url), "utf8");
  assert.match(video, /defeito medido não corrigido/);
});
