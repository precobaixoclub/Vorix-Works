// Fluxo programático (consolidado): verificação de quedas nas transições, tempos das cenas pela fala, orçamento.
import test from "node:test";
import assert from "node:assert/strict";
import { findContentDips } from "../dist/application/video-editing/programmatic/transition-check.js";
import { sceneTimesFromSpeech, usageSummary, storyboardPrompt, animationPrompt, PROGRAMMATIC_BUDGET } from "../dist/application/video-editing/programmatic/programmatic-brief.js";

const fill = (n, v) => Array.from({ length: n }, () => v);

test("transição: queda curta de conteúdo entre cenas é apontada; cena escura intencional (longa) não", () => {
  const withDip = [...fill(60, 80), ...fill(6, 10), ...fill(60, 85)];
  const dips = findContentDips(withDip, 30);
  assert.equal(dips.length, 1);
  assert.ok(Math.abs(dips[0].at - 2) < 0.1 && dips[0].seconds <= 0.25 && dips[0].depth > 0.8);
  const intentional = [...fill(60, 80), ...fill(45, 8), ...fill(60, 85)];
  assert.deepEqual(findContentDips(intentional, 30), [], "1,5 s escuro é escolha, não buraco");
  const smooth = [...fill(60, 80), ...Array.from({ length: 10 }, (_, i) => 80 - i * 2), ...fill(60, 70)];
  assert.deepEqual(findContentDips(smooth, 30), [], "dissolve suave sem esvaziar não é queda");
});

test("tempos das cenas seguem a locução real e respeitam o mínimo por cena", () => {
  const voices = ["Tá em oferta, mas tá barato?", "O site mostra o histórico.", "Compare antes de comprar."];
  const words = voices.join(" ").split(" ").map((w, i) => ({ word: w, start: 0.2 + i * 0.4, end: 0.5 + i * 0.4 }));
  const t = sceneTimesFromSpeech(voices, words, 8);
  assert.equal(t.length, 3);
  assert.equal(t[0].start, 0);
  assert.ok(Math.abs(t[1].start - (0.2 + 6 * 0.4 - 0.15)) < 0.01, `cena 2 começa na sua 1ª palavra: ${t[1].start}`);
  assert.equal(t[2].end, 8);
  assert.ok(t.every((x) => x.end - x.start >= 1.2));
});

test("consumo separa cache de processado e confere o orçamento; prompts trazem receitas, competências e regras, sem exploração de pastas", () => {
  const s = usageSummary([{ stage: "direcao", ms: 1000, inputTokens: 90_000, cachedInputTokens: 60_000, outputTokens: 3000 }, { stage: "critica", ms: 1000, inputTokens: 80_000, cachedInputTokens: 50_000, outputTokens: 3000 }]);
  assert.equal(s.processedInputTokens, 60_000);
  assert.equal(s.withinBudget, true);
  assert.equal(PROGRAMMATIC_BUDGET.creativeCalls, 2); assert.equal(PROGRAMMATIC_BUDGET.corrections, 2);
  const brief = { brand: { name: "X", tone: "t", palette: { fundo: "#000000" } }, idea: { title: "a", message: "b", cta: "c" }, facts: ["f"], materials: [{ file: "p.png", kind: "product_cutout", width: 500, height: 600, label: "produto" }], seconds: 9, narration: true, skills: { text: "COMPETÊNCIAS SELECIONADAS PARA ESTE VÍDEO ### SKILL motion-art-direction", selected: [] } };
  const p = storyboardPrompt(brief);
  assert.ok(p.includes("CONTINUIDADE") && p.includes("RECEITAS VERTICAIS") && p.includes("COMPETÊNCIAS SELECIONADAS") && !p.includes(".agents/skills"));
  assert.ok(p.includes("o que acontece DURANTE cada plano") && !p.includes("QUADRO-CHAVE ESTÁTICO"), "direção de vídeo, não de slides");
  assert.ok(!/componha você mesmo/i.test(p), "o guia não desestimula os componentes");
  assert.ok(animationPrompt(brief, "code", "r", [{ scene: 0, start: 0, end: 2, voice: "oi" }]).includes("TEMPOS REAIS DA LOCUÇÃO"));
});

test("preparação de materiais: elementos inteiros e úteis, sem preço nem botão; captura vencida recusada; produto recortado do fundo liso", async () => {
  const { selectElements, captureAgeHours, cutoutProduct } = await import("../dist/infrastructure/video-editing/material-prep.js");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const capture = { capturedAt: new Date().toISOString(), width: 1080, height: 2340, seconds: 10, stops: [
    { at: 4, elements: { veredito: { x: 0.04, y: 0.27, w: 0.92, h: 0.11 }, score: { x: 0.04, y: 0.41, w: 0.92, h: 0.18 }, cartao_r_242_00: { x: 0.02, y: 0.6, w: 0.95, h: 0.07 }, grafico: { x: 0.04, y: 0.62, w: 0.92, h: 0.45 }, botao_compartilhar: { x: 0.1, y: 0.2, w: 0.33, h: 0.04 } } }] };
  const names = selectElements(capture).map((e) => e.name);
  assert.deepEqual(names.sort(), ["score", "veredito"], `sem preço, sem botão, sem elemento cortado: ${names}`);
  assert.ok(captureAgeHours({ ...capture, capturedAt: new Date(Date.now() - 30 * 3.6e6).toISOString() }) > 24);
  const sharp = (await import("sharp")).default;
  const dir = mkdtempSync(join(tmpdir(), "vx-prep-"));
  try {
    const src = join(dir, "foto.png");
    await sharp({ create: { width: 600, height: 800, channels: 3, background: "#ffffff" } }).composite([{ input: await sharp({ create: { width: 200, height: 300, channels: 3, background: "#111111" } }).png().toBuffer(), left: 200, top: 250 }]).png().toFile(src);
    const r = await cutoutProduct(src, join(dir, "recorte.png"));
    assert.ok(r && r.width < 300 && r.height < 400, `recorte justo no objeto: ${JSON.stringify(r)}`);
    const busy = join(dir, "complexa.png");
    await sharp({ create: { width: 400, height: 400, channels: 3, background: "#7a5b3c" } }).png().toFile(busy);
    assert.equal(await cutoutProduct(busy, join(dir, "x.png")), null, "fundo complexo: não inventa contorno");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("orquestrador: direção animada → locução → PRÉVIA ANIMADA → crítica audiovisual → final; tempos pela fala; bloqueios explicados", async () => {
  const { produceProgrammaticVideo } = await import("../dist/application/video-editing/programmatic/programmatic-production.js");
  const brief = { brand: { name: "X", tone: "t", palette: { fundo: "#000" } }, idea: { title: "a", message: "b", cta: "c" }, facts: ["f"], materials: [], seconds: 8, narration: true };
  const code = `import React from "react";\nimport { AbsoluteFill } from "remotion";\nimport { SCENE_TIMES, DURATION_SECONDS } from "../lib/vorix/timing";\nimport { Shot, Title } from "../lib/vorix/recipes";\nexport const DURATION_IN_FRAMES = Math.round(DURATION_SECONDS * 30);\nexport const Video: React.FC = () => <AbsoluteFill>{SCENE_TIMES.map((t, i) => <Shot key={i} start={t.start} end={t.end} enter="push-up"><Title text="x"/></Shot>)}</AbsoluteFill>;`;
  const out = (voice2 = "tres quatro") => ({ files: [{ path: "src/video/Video.tsx", content: code }], rationale: "r", critique: "plano 2 parado", direction: { concept: "c", shots: [] }, components: ["Shot", "Title"], skillsApplied: [{ id: "motion-art-direction", where: "plano 1" }], music: { choice: "elegante-luz", mood: "elegant", reason: "clima" }, copy: { audience: "a", pain: "p", benefit: "b", hook: "h", cta: "c", scenes: [{ headline: "H1", voice: "um dois" }, { headline: "H2", voice: voice2 }] } });
  const mk = (over = {}) => {
    const seen = [], renders = [], records = [];
    const ports = {
      ask: async (stage, prompt, images) => { seen.push({ stage, images: [...images], prompt }); return { output: out(stage === "critica" ? "frase trocada" : "tres quatro"), usage: { inputTokens: 50_000, cachedInputTokens: 30_000, outputTokens: 4000 } }; },
      renderPreview: async (files, frames, name, timing) => { renders.push({ name, frames: [...frames], timing }); return { ok: true, sheet: `${name}.jpg`, layout: [{ t: 0.1, items: [{ text: "Modelo 000037", x: 100, y: 400, w: 400, h: 60, fs: 60, o: 1, vis: 1 }] }] }; },
      renderFinal: async (_files, plan) => { renders.push({ name: "final", plan }); return { ok: true, video: "v.mp4", luma: { fps: 30, values: [...Array(60).fill(80), ...Array(5).fill(5), ...Array(60).fill(80)] } }; },
      narrate: async () => ({ audio: "voz.wav", seconds: 6, words: [{ word: "um", start: 0.1, end: 0.3 }, { word: "dois", start: 0.4, end: 0.6 }, { word: "tres", start: 3, end: 3.3 }, { word: "quatro", start: 3.4, end: 3.8 }] }),
      catalogSheet: "catalogo.jpg", materialThumbs: ["m1.jpg"], record: (name) => records.push(name),
      ...over,
    };
    return { ports, seen, renders, records };
  };
  const a = mk();
  const r = await produceProgrammaticVideo(brief, a.ports);
  assert.equal(r.ok, true, JSON.stringify(r.blocked));
  assert.deepEqual(a.seen.map((s) => s.stage), ["direcao", "critica"]);
  assert.deepEqual(a.seen[0].images, ["catalogo.jpg", "m1.jpg"], "a direção vê o CATÁLOGO das receitas e os materiais");
  assert.equal(a.renders[0].name, "previa-1");
  assert.ok(a.renders[0].frames.length >= 6 && a.renders[0].frames.includes(Math.round((2.85 + 0.08) * 30)), "prévia com quadros no tempo, incluindo a transição");
  assert.deepEqual(a.renders[0].timing.times.map((t) => t.start), [0, 2.85], "prévia já com os tempos REAIS da fala");
  assert.deepEqual(a.seen[1].images.slice(0, 2), ["previa-1.jpg", "catalogo.jpg"], "a crítica vê a prévia animada");
  assert.match(a.seen[1].prompt, /código interno visível na tela: "Modelo 000037"/, "texto medido na prévia vai para a crítica");
  assert.equal(r.copy.scenes[1].voice, "tres quatro", "a fala não muda depois de gravada");
  assert.equal(a.renders.at(-1).plan.sceneTimes.length, 2);
  assert.equal(r.usage.calls, 2); assert.equal(r.usage.processedInputTokens, 40_000); assert.equal(r.usage.withinBudget, true);
  assert.equal(r.transitions.measured, true); assert.equal(r.transitions.dips.length, 1);
  assert.deepEqual(r.executed.used.map((x) => x.split(" ")[0]).sort(), ["Shot", "Title"], "componentes do kit executados registrados");
  assert.ok(["01-direcao", "02-critica", "previa-1-medicoes", "final"].every((n) => a.records.includes(n)), "dossiê completo");
  const b = mk({ renderPreview: async () => ({ ok: false, error: "Module not found", kind: "code" }) });
  const rb = await produceProgrammaticVideo(brief, b.ports);
  assert.equal(rb.ok, false); assert.equal(rb.blocked.stage, "direcao");
  assert.deepEqual(b.seen.map((s) => s.stage), ["direcao", "direcao-compilacao"]);
  const c = mk({ renderPreview: async () => ({ ok: false, error: "docker: no space", kind: "infra" }) });
  const rc = await produceProgrammaticVideo(brief, c.ports);
  assert.equal(rc.ok, false); assert.match(rc.blocked.reason, /infraestrutura/); assert.equal(c.seen.length, 1);
  const d = mk({ ask: async () => ({ output: { ...out(), files: [{ path: "src/video/Video.tsx", content: code + "\nfetch('x')" }] }, usage: { inputTokens: 1, cachedInputTokens: 0, outputTokens: 1 } }) });
  const rd = await produceProgrammaticVideo(brief, d.ports);
  assert.equal(rd.ok, false); assert.equal(d.renders.length, 0, "nada com fetch chega ao render");
  const e = mk({ narrate: undefined });
  const re = await produceProgrammaticVideo(brief, e.ports);
  assert.equal(re.ok, false); assert.equal(re.blocked.stage, "locucao");
});

test("análise estática: caminhos, imports, rede, áudio e fuga do kit", async () => {
  const { checkComposition, compositionPath } = await import("../dist/application/video-editing/programmatic/composition-check.js");
  const ok = `import React from "react";\nimport { Img, staticFile } from "remotion";\nimport { E } from "../lib/shotcraft/Motion";\nexport const Video = () => <Img src={staticFile("p.png")}/>;`;
  assert.equal(checkComposition([{ path: "src/video/Video.tsx", content: ok }]).ok, true);
  assert.equal(compositionPath("../../etc/passwd"), null);
  const bad = (content, path = "src/video/Video.tsx") => checkComposition([{ path, content }]).issues.join(" | ");
  assert.match(bad(`import fs from "fs";`), /import não permitido/);
  assert.match(bad(`const x = fetch("/a")`), /rede/);
  assert.match(bad(`<Audio src="a.mp3"/>`), /áudio/);
  assert.match(bad(`import x from "../../../segredo";`), /fora do kit/);
  assert.match(bad(`<Img src="https://cdn.x.com/a.png"/>`), /URL externa/);
  assert.match(bad(ok, "public/x.tsx"), /caminho não permitido/);
});

test("fechamento: 4 combinações de áudio, música do cliente pela empresa dona, QG só declara o medido", async () => {
  const { finishProgrammatic, programmaticChecks } = await import("../dist/application/video-editing/programmatic/programmatic-finish.js");
  const narration = { script: "um dois tres", seconds: 3, words: [{ word: "um", start: 0.1, end: 0.3 }, { word: "dois", start: 0.4, end: 0.6 }, { word: "tres", start: 2, end: 2.3 }], coverage: 1, voice: "pf_dora" };
  const base = { v: 1, seconds: 8, transitions: { dips: [], measured: true }, narration };
  let tracks = 1;
  const mk = () => {
    const calls = [];
    const deps = {
      extractVoice: async () => { calls.push("extrai"); return true; }, processVoice: async () => calls.push("trata"),
      composeScore: async (i) => calls.push(`compõe:${i.speech.length}`), resolveMusic: async (c, owner) => { calls.push(`resolve:${owner.workspaceId}`); return c.trackId === "x" ? null : { file: "m.mp3", license: "original Vorix" }; },
      musicBed: async (i) => calls.push(`base:${i.speech.length}:${i.offsetDb}`), master: async (i) => { calls.push(`master:${Boolean(i.music)}:${Boolean(i.voice)}`); return i.music || i.voice ? { integratedLufs: -14.2, truePeakDb: -1.6 } : undefined; },
      hear: async () => narration.words, coverage: () => 0.9, speechIntervals: (w) => [{ from: w[0].start, to: w.at(-1).end }],
      stripAudio: async () => calls.push("remove-audio"), audioTracks: async (f) => (f === "v.mp4" ? 1 : tracks), leak: async () => { calls.push("vazamento"); return 0.05; },
    };
    return { calls, deps };
  };
  const owner = { tenantId: "tenant-a", workspaceId: "ws-a" };
  const run = async (audio) => { const m = mk(); const r = await finishProgrammatic({ ...base, audio, narration: audio.narration ? narration : undefined }, "v.mp4", (n) => n, m.deps, owner); return { r, calls: m.calls }; };
  const a = await run({ narration: true, music: { mode: "auto" } });
  assert.deepEqual(a.calls, ["extrai", "trata", "compõe:1", "master:true:true"]);
  // A única falha é MEDIDA pela revisão de áudio: "dois" → "tres" tem 1,4 s de silêncio no meio da frase (sem pontuação).
  assert.equal(a.r.failures.length, 1); assert.match(a.r.failures[0], /^Pausas da fala no tamanho certo: .*1\.4s em 0\.6s \(frase\)/); assert.equal(a.r.heardCoverage, 0.9);
  assert.equal(a.r.checks.find((x) => x.id === "voice-naturalness").status, "manual", "naturalidade nunca vira nota automática");
  const b = await run({ narration: true, music: { mode: "none" } });
  assert.deepEqual(b.calls, ["extrai", "trata", "master:false:true"]);
  const c = await run({ narration: false, music: { mode: "library", trackId: "t1" } });
  assert.deepEqual(c.calls, ["resolve:ws-a", "base:0:0", "master:true:false", "vazamento"], "sem voz: trilha sem ducking e sem redução; vazamento da locução crua medido");
  assert.equal(c.r.checks.find((x) => x.id === "narration-absent").status, "pass");
  tracks = 0;
  const d = await run({ narration: false, music: { mode: "none" } });
  assert.deepEqual(d.calls, ["remove-audio"], "sem áudio: remove as faixas (nunca copia o render com a locução crua)");
  assert.equal(d.r.checks.find((x) => x.id === "audio-absent").status, "pass", "ausência MEDIDA no arquivo final");
  assert.equal(d.r.checks.find((x) => x.id === "loudness").status, "manual");
  tracks = 1;
  const d2 = await run({ narration: false, music: { mode: "none" } });
  assert.equal(d2.r.checks.find((x) => x.id === "audio-absent").status, "fail", "se sobrar faixa, o QG reprova (não confia na configuração)");
  const e = await run({ narration: true, music: { mode: "upload", objectKey: "k" } });
  assert.ok(e.calls.includes("base:1:-4"), "música sob voz: ducking + redução");
  await assert.rejects(() => finishProgrammatic({ ...base, audio: { narration: false, music: { mode: "library", trackId: "x" } } }, "v.mp4", (n) => n, mk().deps, owner), /não encontrada/);
  // QG: queda medida reprova; subjetivo e comercial sempre "manual"
  const checks = programmaticChecks({ p: { ...base, audio: { narration: true, music: { mode: "auto" } }, transitions: { dips: [{ at: 2, seconds: 0.2, depth: 0.9 }], measured: true } }, master: { integratedLufs: -14, truePeakDb: -2 }, heardCoverage: 0.6, license: "x" });
  const by = Object.fromEntries(checks.map((x) => [x.id, x.status]));
  assert.equal(by.transitions, "fail"); assert.equal(by["narration-intelligibility"], "fail"); assert.equal(by.loudness, "pass");
  assert.equal(by.composition, "manual"); assert.equal(by["commercial-approval"], "manual"); assert.equal(by["scene-sync"], "manual");
});

test("base musical: fades e ducking suaves sob a fala; trechos de fala unem pausas curtas", async () => {
  const { bedGain, speechIntervals } = await import("../dist/infrastructure/video-editing/music-bed.js");
  const duck = { intervals: [{ from: 2, to: 4 }], depthDb: 12 };
  assert.ok(bedGain(0, 10) === 0 && bedGain(5, 10) === 1, "fade de entrada; meio cheio");
  assert.ok(Math.abs(bedGain(3, 10, { duck }) - 10 ** (-12 / 20)) < 1e-9, "fala: −12 dB");
  const mid = bedGain(1.94, 10, { duck });
  assert.ok(mid < 1 && mid > 10 ** (-12 / 20), "ataque em rampa, sem degrau");
  assert.ok(bedGain(4.2, 10, { duck }) < 1 && bedGain(4.5, 10, { duck }) === 1, "soltura em rampa");
  assert.ok(bedGain(9.9, 10) < 0.2, "fade de saída");
  assert.deepEqual(speechIntervals([{ start: 0, end: 1 }, { start: 1.3, end: 2 }, { start: 3, end: 4 }]), [{ from: 0, to: 2 }, { from: 3, to: 4 }]);
});

test("isolamento: todo contêiner do fluxo sai sem rede, só leitura, sem capacidades, sem segredos e com limites", async () => {
  delete process.env.VORIX_VIDEO_DIST; delete process.env.VORIX_VIDEO_ASSETS;
  const { sandboxArgs } = await import("../scripts/editorial/programmatic-video-host.mjs");
  const a = sandboxArgs({ id: "x", mounts: [{ host: "/var/job/kit", at: "/kit" }, { host: "/var/job/out", at: "/out", rw: true }], args: ["/kit/render.mjs", "final"] });
  const joined = a.join(" ");
  for (const flag of ["--rm", "--network none", "--read-only", "--cap-drop ALL", "--security-opt no-new-privileges", "--user 1000:1000", "--pids-limit 512", "--memory 3g", "--memory-swap 3g", "--cpus 4"]) assert.ok(joined.includes(flag), `falta ${flag}`);
  assert.ok(joined.includes("-v /var/job/kit:/kit:ro") && joined.includes("-v /var/job/out:/out:rw"), "kit só leitura, saída exclusiva");
  assert.ok(!/--env-file|-e [A-Z_]*(SECRET|TOKEN|KEY|PASSWORD|DATABASE)/.test(joined), "nenhum segredo");
  assert.ok(!/docker\.sock|--privileged|--network host|--pid host/.test(joined));
  assert.throws(() => sandboxArgs({ id: "x", mounts: [], args: [], env: { DATABASE_URL: "postgres://x" } }), /não permitida/);
  assert.throws(() => sandboxArgs({ id: "x", mounts: [{ host: "/", at: "/app/dist" }], args: [] }), /montagem/);
  assert.throws(() => sandboxArgs({ id: "x", mounts: [{ host: "/x", at: "/kit/../etc" }], args: [] }), /montagem/);
});

test("trecho parado: final congelado é medido; cena com deriva lenta não", async () => {
  const { longestStill } = await import("../dist/application/video-editing/programmatic/transition-check.js");
  const motion = [99, ...Array(150).fill(0.6), ...Array(60).fill(0.25), ...Array(200).fill(0.05)];
  assert.deepEqual(longestStill(motion, 30), { at: 7.03, seconds: 6.67 });
  assert.equal(longestStill([99, ...Array(300).fill(0.3)], 30).seconds, 0, "deriva lenta contínua conta como movimento");
});

test("correção externa: código que quebra no render volta UMA vez à IA com o erro; infraestrutura não gasta tentativa", async () => {
  const { correctProgrammaticVideo } = await import("../dist/application/video-editing/programmatic/programmatic-production.js");
  const brief = { brand: { name: "X", tone: "t", palette: {} }, idea: { title: "a", message: "b", cta: "c" }, facts: [], materials: [], seconds: 8, narration: false };
  const code = `import React from "react";\nexport const DURATION_IN_FRAMES = 240;\nexport const Video: React.FC = () => null;`;
  const out = { files: [{ path: "src/video/Video.tsx", content: code }], rationale: "r", copy: { audience: "a", pain: "p", benefit: "b", hook: "h", cta: "c", scenes: [{ headline: "H", voice: "" }] } };
  const input = { brief, files: out.files, copy: out.copy, sceneTimes: [{ start: 0, end: 8 }], findings: ["controle técnico: pausa longa"], round: 2, origin: "controle técnico" };
  const run = async (results) => {
    const seen = [];
    let n = 0;
    const r = await correctProgrammaticVideo(input, {
      ask: async (stage, prompt) => { seen.push({ stage, prompt }); return { output: out, usage: { inputTokens: 1000, cachedInputTokens: 0, outputTokens: 100 } }; },
      renderPreview: async () => ({ ok: true, sheet: "p.jpg" }),
      renderFinal: async () => results[Math.min(n++, results.length - 1)],
    });
    return { r, seen };
  };
  const good = { ok: true, video: "v.mp4", luma: { fps: 30, values: Array(240).fill(80) } };
  const crash = { ok: false, kind: "code", error: "TypeError: Cannot read properties of undefined (reading 'start')" };
  const retried = await run([crash, good]);
  assert.equal(retried.r.ok, true);
  assert.deepEqual(retried.seen.map((s) => s.stage), ["correcao-2", "correcao-2-erro"]);
  assert.match(retried.seen[1].prompt, /QUEBROU NO RENDER: TypeError: Cannot read properties of undefined \(reading 'start'\)/);
  assert.equal(retried.r.calls.length, 2);
  const twice = await run([crash, crash, good]);
  assert.equal(twice.r.ok, false, "no máximo uma nova tentativa");
  assert.equal(twice.seen.length, 2);
  const infra = await run([{ ok: false, kind: "infra", error: "ENOMEM" }, good]);
  assert.equal(infra.r.ok, false);
  assert.equal(infra.seen.length, 1, "falha de infraestrutura não volta à IA");
});

test("correção dirigida: problema MEDIDO vai para a IA com os segundos exatos; fica a versão melhor; correção pior é descartada", async () => {
  const { produceProgrammaticVideo } = await import("../dist/application/video-editing/programmatic/programmatic-production.js");
  const brief = { brand: { name: "X", tone: "t", palette: {} }, idea: { title: "a", message: "b", cta: "c" }, facts: [], materials: [], seconds: 8, narration: false };
  const code = `import React from "react";\nexport const DURATION_IN_FRAMES = 240;\nexport const Video: React.FC = () => null;`;
  const out = { files: [{ path: "src/video/Video.tsx", content: code }], rationale: "r", copy: { audience: "a", pain: "p", benefit: "b", hook: "h", cta: "c", scenes: [{ headline: "H", voice: "" }] } };
  const frozen = [99, ...Array(120).fill(1), ...Array(119).fill(0.02)];
  const moving = [99, ...Array(239).fill(0.8)];
  const run = async (motions, options) => {
    const seen = [];
    let finals = 0;
    const r = await produceProgrammaticVideo(brief, {
      ask: async (stage, prompt) => { seen.push({ stage, prompt }); return { output: out, usage: { inputTokens: 10_000, cachedInputTokens: 0, outputTokens: 1000 } }; },
      renderPreview: async (_f, _fr, name) => ({ ok: true, sheet: `${name}.jpg` }),
      renderFinal: async () => { finals += 1; return { ok: true, video: `v${finals}.mp4`, luma: { fps: 30, values: Array(240).fill(80), motion: motions[Math.min(finals - 1, motions.length - 1)] } }; },
    }, options);
    return { r, seen };
  };
  const { r, seen } = await run([frozen, moving]);
  assert.equal(r.ok, true);
  assert.deepEqual(seen.map((s) => s.stage), ["direcao", "critica", "correcao-1"]);
  assert.match(seen[2].prompt, /tela estática de 4\.03s a 8s \(3\.97s/);
  assert.match(seen[2].prompt, /sem movimento decorativo/);
  assert.equal(r.video, "v2.mp4"); assert.equal(r.transitions.longestStill.seconds, 0);
  assert.deepEqual(r.corrections.map((c) => [c.round, c.kept]), [[1, true]]);
  const worse = await run([frozen, frozen, frozen], { measuredCorrections: 2 });
  assert.equal(worse.r.video, "v1.mp4", "correção pior nunca substitui a melhor");
  assert.deepEqual(worse.r.corrections.map((c) => c.kept), [false, false]);
  assert.equal(worse.r.usage.withinBudget, true);
});
