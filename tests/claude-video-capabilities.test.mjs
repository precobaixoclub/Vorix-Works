import assert from "node:assert/strict";
import test from "node:test";

const P = "../dist/application/video-editing/programmatic";

test("efeitos sonoros da IA: ancorados no plano, resolvidos nos tempos finais, limitados ao que o worker aceita", async () => {
  const { resolveSfx, programmaticSchema, SFX_KINDS } = await import(`${P}/programmatic-brief.js`);
  assert.ok(programmaticSchema.required.includes("sfx"), "a IA sempre decide (pode devolver [])");
  assert.deepEqual(programmaticSchema.properties.sfx.items.properties.kind.enum, [...SFX_KINDS]);
  const times = [{ start: 0, end: 3 }, { start: 3, end: 7.5 }, { start: 7.5, end: 12 }];
  const cues = [{ scene: 1, offset: 0.4, kind: "pop", gainDb: -9 }, { scene: 0, offset: 0, kind: "whoosh", gainDb: -40 }, { scene: 2, offset: 99, kind: "impact", gainDb: 3 }, { scene: 7, offset: 0, kind: "tick", gainDb: -8 }, { scene: 1, offset: 0, kind: "explosao", gainDb: -8 }];
  assert.deepEqual(resolveSfx(cues, times, 12), [{ at: 0, kind: "whoosh", gainDb: -24 }, { at: 3.4, kind: "pop", gainDb: -9 }], "plano inexistente, tipo fora da biblioteca e instante no fim do vídeo ficam de fora; volume limitado");
  // Mesmos efeitos com os tempos de OUTRA versão (correção/refação): acompanham o plano, não o segundo antigo.
  assert.deepEqual(resolveSfx([{ scene: 1, offset: 0.4, kind: "pop", gainDb: -9 }], [{ start: 0, end: 2 }, { start: 2, end: 5 }], 8), [{ at: 2.4, kind: "pop", gainDb: -9 }]);
  assert.equal(resolveSfx(Array.from({ length: 20 }, (_, i) => ({ scene: 0, offset: i * 0.1, kind: "tick", gainDb: -10 })), times, 12).length, 12);
});

test("piloto: efeitos da versão escolhida vão ao áudio e à identidade da versão; refação ressincroniza", async () => {
  const host = await import("../scripts/editorial/programmatic-video-host.mjs");
  const result = { seconds: 10, sceneTimes: [{ start: 0, end: 4 }, { start: 4, end: 10 }], sfxCues: [{ scene: 1, offset: 0.5, kind: "impact", gainDb: -6 }], sfx: [{ at: 4.6, kind: "whoosh" }, { at: 1, kind: "riser" }] };
  assert.deepEqual(host.versionSfx(result), [{ at: 1, kind: "riser" }, { at: 4.5, kind: "impact", gainDb: -6 }], "o efeito do modo plano no mesmo instante não duplica");
  const draft = host.programmaticDraft({ ...result, copy: { hook: "h", cta: "c", scenes: [] }, transitions: { dips: [], measured: true }, usage: { calls: 1, inputTokens: 1, cachedInputTokens: 0, outputTokens: 1, aiMs: 1 }, evaluation: { publishable: true, minLayer: 8, reasons: [], codeSha: "c", renderSha: "r" }, packagedRenderSha: "r" },
    { audio: { narration: "auto", music: { mode: "library", trackId: "t" }, sfx: host.versionSfx(result) }, voice: "pf_dora", sourceSha: "s" });
  assert.deepEqual(draft.programmatic.audio.sfx.map((e) => e.at), [1, 4.5]);
  assert.deepEqual(draft.programmatic.sfxCues, result.sfxCues);
  const sem = host.programmaticDraft({ ...result, copy: { hook: "h", cta: "c", scenes: [] }, transitions: { dips: [], measured: true }, usage: { calls: 1, inputTokens: 1, cachedInputTokens: 0, outputTokens: 1, aiMs: 1 }, evaluation: { publishable: true, minLayer: 8, reasons: [], codeSha: "c", renderSha: "r" }, packagedRenderSha: "r" },
    { audio: { narration: "auto", music: { mode: "library", trackId: "t" } }, voice: "pf_dora", sourceSha: "s" });
  assert.notEqual(draft.programmatic.evaluation.audioSha, sem.programmatic.evaluation.audioSha, "efeitos fazem parte da identidade do áudio julgado");
  // Refação com outros tempos: o impacto continua 0,5 s depois do início do 2º plano.
  const redo = host.redoDraft(draft, { music: undefined, seconds: 9, sceneTimes: [{ start: 0, end: 3 }, { start: 3, end: 9 }], code: [], copy: { hook: "h", cta: "c", scenes: [] }, usage: { calls: 1, inputTokens: 1, cachedInputTokens: 0, outputTokens: 1, aiMs: 1 }, notes: [], kind: "retime", classification: { targets: [], scenes: [] }, steps: [], plan: { reuse: [] } }, "mais curto");
  assert.deepEqual(redo.programmatic.audio.sfx, [{ at: 3.5, kind: "impact", gainDb: -6 }]);
});

test("liberdade de código: o kit é ferramenta, não obrigação; emojis e referências visuais entram no briefing", async () => {
  const { directionPrompt, RECIPES_GUIDE } = await import(`${P}/programmatic-brief.js`);
  assert.doesNotMatch(RECIPES_GUIDE, /prefira-as/);
  assert.match(RECIPES_GUIDE, /NÃO obrigação/);
  const brief = { brand: { name: "X", tone: "t", palette: { primaria: "#000" } }, idea: { title: "a", message: "b", cta: "c" }, facts: ["f"], materials: [], seconds: 15, narration: true, emojis: ["lupa", "dinheiro"], referenceFrames: ["ref-1.jpg = vídeo \"Video 1\" (8 quadros)"] };
  const p = directionPrompt(brief);
  assert.doesNotMatch(p, /prefira-as ao código cru/);
  assert.match(p, /total liberdade de código/);
  assert.match(p, /staticFile\("emoji\/NOME\.png"\).*lupa, dinheiro/);
  assert.match(p, /REFERÊNCIAS VISUAIS ANEXAS.*ref-1\.jpg/);
  assert.match(p, /EFEITOS SONOROS \(em "sfx"/);
});

test("técnicas do comercial PBC entram como repertório experimental (não modelo) em todo vídeo", async () => {
  const { buildSkillPack, VORIX_CARDS } = await import(`${P}/skill-pack.js`);
  const card = VORIX_CARDS["vorix-tecnicas-comercial"];
  for (const t of ["Emojis contextualizados", "Tipografia cinética", "Profundidade", "3D", "Animações próprias", "Interface real em movimento", "Sincronia musical", "Efeitos sonoros", "Direção vocal", "Transições motivadas", "Composição comercial", "Encerramento impactante"]) assert.match(card, new RegExp(t), t);
  assert.match(card, /experimental, NÃO é modelo/);
  const pack = buildSkillPack({ segment: "software", materialKinds: ["image"], idea: "x", narration: true, seconds: 15 }, {});
  assert.ok(pack.selected.some((s) => s.id === "vorix-tecnicas-comercial"));
  assert.match(pack.text, /não há mínimo/);
});

test("Codex: posicionamento, público, tom e diferenciais chegam à CRIAÇÃO da imagem", async () => {
  const { brandTextOf, sceneArtDirection } = await import("../dist/application/creative-engine/creative-spec.js");
  const identity = { colors: [{ name: "Verde", hex: "#00ff88", role: "primary" }], notes: "Neon escuro.", positioning: "O menor preço comparado", targetAudience: "Quem compra online", toneOfVoice: "direto", differentiators: ["compara lojas", "histórico de preço"], businessDescription: "comparador de preços" };
  assert.deepEqual(brandTextOf(identity), { positioning: "O menor preço comparado", targetAudience: "Quem compra online", toneOfVoice: "direto", differentiators: ["compara lojas", "histórico de preço"], businessDescription: "comparador de preços" });
  const lines = sceneArtDirection({ brandIdentity: { colors: identity.colors, notes: identity.notes, ...brandTextOf(identity) } });
  assert.match(lines[0], /posicionamento: O menor preço comparado; público: Quem compra online; tom: direto; diferenciais reais: compara lojas \| histórico de preço/);
  assert.ok(lines.some((l) => /Perfil da marca: Neon escuro/.test(l)), "as notas continuam");
  assert.deepEqual(sceneArtDirection({ brandIdentity: { colors: [], notes: "só notas" } }), ["Perfil da marca: só notas"], "sem texto estratégico, nada muda");
});

test("efeitos repetidos: compatível com o worker no ar (variante irmã, mesmo momento); o worker corrigido gera cada tipo uma vez", async () => {
  const host = await import("../scripts/editorial/programmatic-video-host.mjs");
  const events = [{ at: 0.3, kind: "tick", gainDb: -12 }, { at: 1.3, kind: "tick", gainDb: -12 }, { at: 9.4, kind: "impact", gainDb: -6 }, { at: 16.8, kind: "impact", gainDb: -6 }, { at: 17, kind: "riser", gainDb: -14 }, { at: 18, kind: "riser", gainDb: -14 }];
  assert.deepEqual(host.uniqueSfxKinds(events).map((e) => `${e.kind}@${e.at}`), ["tick@0.3", "soft_click@1.3", "impact@9.4", "impact_soft@16.8", "riser@17"]);
  const { sfxFile } = await import("../dist/infrastructure/video-editing/sfx-library.js");
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "sfx-"));
  try {
    const files = await Promise.all([sfxFile(dir, "tick"), sfxFile(dir, "tick"), sfxFile(dir, "tick")]);
    assert.equal(new Set(files).size, 1, "três pedidos simultâneos do mesmo tipo não colidem");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("captura sob demanda: receita da IA vira receita do gravador; rede só quando pedida e só 'bridge'", async () => {
  const host = await import("../scripts/editorial/programmatic-video-host.mjs");
  const n = { url: null, ms: null, text: null, selector: null, px: null, key: null, label: null, elements: [] };
  const r = host.recipeFromPlan("https://precobaixoclub.com.br", [
    { ...n, action: "wait", ms: 99999 }, { ...n, action: "type", selector: "input[name=q]", text: "iphone 16e" }, { ...n, action: "press", key: "Enter", selector: "input[name=q]" },
    { ...n, action: "mark", label: "resultados", elements: [{ name: "menor preço", text: "R\$" }] }, { ...n, action: "click" }, { ...n, action: "voar" }, { ...n, action: "goto" },
  ]);
  assert.equal(r.url, "https://precobaixoclub.com.br");
  assert.deepEqual(r.steps.map((s) => s.action), ["wait", "type", "press", "mark"], "passo incompleto ou desconhecido é descartado");
  assert.equal(r.steps[0].ms, 4000);
  assert.deepEqual(r.steps[3].elements, { menor_pre_o: { text: "R\$" } });
  assert.equal(host.siteDomain("https://www.precobaixoclub.com.br/x"), "precobaixoclub.com.br");
  const off = host.sandboxArgs({ id: "x", mounts: [], args: [] }).join(" ");
  assert.match(off, /--network none/, "sem pedido explícito, nunca há rede");
  assert.match(host.sandboxArgs({ id: "x", mounts: [], args: [], network: "bridge" }).join(" "), /--network bridge/);
  assert.throws(() => host.sandboxArgs({ id: "x", mounts: [], args: [], network: "host" }), /rede não permitida/);
});
