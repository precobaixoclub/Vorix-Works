import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { artImprovement, availableStrategies } from "../scripts/editorial/creative-strategies.mjs";
import { commercialFidelityLines } from "../scripts/editorial/creative-contract.mjs";
import { createRelay } from "../scripts/editorial/ai-relay.mjs";
import { adoptReturn, contactSheetFiles, copyDesignFiles, designEvidence, designerPrompt, designerTrace, designSourceKey, DESIGNER_BUDGET, loadDesignSource, restoreProtected, returnFileProblem, saveDesignSource, snapshotProtected } from "../scripts/editorial/design-studio.mjs";
import { safeRel } from "../scripts/editorial/art-studio/imgtool.mjs";
import { describeProvider } from "../scripts/editorial/ai-providers.mjs";

// 07/12/2026 — correções da prova RA-NOVA-2026-038 antes de ligar as estratégias novas em produção: fidelidade comercial
// única, rodada de melhoria artística, colisões, eficiência e segurança do designer, refação pela mesma estratégia.

const png = () => sharp({ create: { width: 4, height: 4, channels: 3, background: "#fff" } }).png().toBuffer();
const tmp = () => mkdtemp(join(tmpdir(), "dh-"));

test("fidelidade comercial: uma regra só (pauta + fatos verificados, por sentido), nenhum fato obrigatório", () => {
  const [rule, facts] = commercialFidelityLines(["Plano gratuito para sempre", "Plano gratuito para sempre", "Convites digitais"]);
  assert.match(rule, /qualquer palavra de mesmo sentido/);
  assert.match(rule, /Nenhum fato é obrigatório/);
  assert.match(rule, /Continua proibido número, preço/);
  assert.equal(facts.split("|").length, 2, "fato repetido entra uma vez");
  assert.equal(commercialFidelityLines([]).length, 1, "sem fatos: só a regra");
});

test("melhoria artística: aprovada tecnicamente com arte abaixo do alvo e apontamento concreto → UMA rodada", () => {
  const review = { verdict: "approve", scores: { legibilidade: 9, fidelidade: 8, impacto: 6 }, diagnosis: [{ element: "celular", problem: "tela escura demais", severity: "medio", stage: "arte" }, { element: "lupa", problem: "não acrescenta", severity: "leve" }],
    art: { mean: 6.5, scores: { sofisticacao: 6, acabamento: 6.5, impacto: 7 }, critique: "falta acabamento" } };
  const plan = artImprovement(review, { target: 7.5, round: 1, maxRounds: 2 });
  assert.equal(plan.improve, true);
  assert.ok(plan.fixes.some((item) => /celular: tela escura/.test(item)));
  assert.ok(plan.fixes.some((item) => /\[direção de arte\] falta acabamento/.test(item)));
  assert.ok(plan.preserve.some((item) => /legibilidade, fidelidade/.test(item)), "o que a revisão aprovou bem é preservado");
  // Sem rodada: já usada, sem orçamento, no alvo, reprovada, ou nota baixa sem o que mudar (nada de revisão por nota).
  assert.equal(artImprovement(review, { target: 7.5, round: 2, maxRounds: 3, improvedAlready: true }).improve, false);
  assert.equal(artImprovement(review, { target: 7.5, round: 1, maxRounds: 2, budgetLeft: false }).improve, false);
  assert.equal(artImprovement(review, { target: 7.5, round: 2, maxRounds: 2 }).improve, false);
  assert.equal(artImprovement({ ...review, art: { ...review.art, mean: 8 } }, { target: 7.5, round: 1, maxRounds: 2 }).improve, false);
  assert.equal(artImprovement({ ...review, verdict: "reject" }, { target: 7.5, round: 1, maxRounds: 2 }).improve, false);
  const blind = artImprovement({ verdict: "approve", diagnosis: [], art: { mean: 6, scores: {} } }, { target: 7.5, round: 1, maxRounds: 2 });
  assert.equal(blind.improve, false);
  assert.match(blind.why, /sem rodada às cegas/);
});

test("orçamento do relay: chamadas restantes (a melhoria só roda se couber designer + revisão)", async () => {
  const dir = await tmp();
  try {
    const relay = createRelay({ dir, budget: { maxCalls: 3 }, wait: () => writeFile(join(dir, "01-x", "resposta.json"), JSON.stringify({ output: { ok: true } })) });
    assert.equal(relay.remaining, 3);
    await relay.ask({ step: "x", prompt: "p", schema: {} });
    assert.equal(relay.remaining, 2);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("colisões medidas: forma × texto é defeito; imagem vai à revisão; declarada é intencional; área protegida coberta", async () => {
  process.env.VORIX_ART_CHECKS_ONLY = "1";
  const { checkScreen } = await import("../assets/art-kit/render-art.mjs");
  const text = { text: "Seu casamento", box: { x: 100, y: 100, w: 600, h: 100 }, fontSize: 60 };
  const probe = { texts: [text], images: [], protectedAreas: [{ kind: "screen", box: { x: 80, y: 80, w: 700, h: 300 }, overlapOk: ["texto"] }],
    collisions: [{ text: "Seu casamento", object: "calendario", kind: "objeto_sobre_texto", ratio: 0.5, image: false },
      { text: "Seu casamento", object: "img P1.png", kind: "texto_sobre_objeto", ratio: 0.3, image: true },
      { text: "Seu casamento", object: "faixa", kind: "texto_sobre_objeto", ratio: 0.4, intentional: true }],
    occlusions: [{ area: "product", by: "svg moldura", ratio: 0.4 }] };
  const result = checkScreen(probe, { headline: "Seu casamento" });
  assert.ok(result.problems.some((item) => /^colisão — objeto cobre texto/.test(item)));
  assert.ok(result.problems.some((item) => /^área protegida coberta — product/.test(item)));
  assert.ok(!result.problems.some((item) => /texto sobre área protegida/.test(item)), "sobreposição declarada na tela não é defeito");
  assert.equal(result.toConfirm.length, 1);
  assert.equal(result.intentional.length, 1);
});

test("evidência leva à revisão as colisões a confirmar, as intencionais e as fotos de produto mostradas", () => {
  const checks = { screens: [{ problems: [], toConfirm: ["texto passa sobre objeto: x × img P1.png"], intentional: ["faixa"] }], probes: [{ texts: [], images: [{ src: "P2.png", box: { x: 0, y: 0, w: 500, h: 600 }, natural: { w: 1000, h: 1200 }, upscale: 0.5 }] }] };
  const inventory = { logos: [], captures: [], products: [{ file: "P1.png", id: "p-1" }, { file: "P2.png", id: "p-2" }] };
  const evidence = designEvidence(checks, inventory);
  assert.deepEqual(evidence.productsShown, ["p-2"]);
  assert.deepEqual(evidence.overlaps, { toConfirm: ["texto passa sobre objeto: x × img P1.png"], intentional: ["faixa"] });
});

test("retorno do designer: código que mexe na medição, rede, credencial, SVG/CSS perigosos e ativos oficiais são recusados", () => {
  const code = (text) => Buffer.from(text);
  const ok = 'import React from "react";\nimport { AbsoluteFill, Img, staticFile } from "remotion";\nimport { Fundo } from "./Fundo";\n// console.log só em comentário\nexport const Art = () => <AbsoluteFill />;';
  assert.equal(returnFileProblem("src/art/Art.tsx", code(ok)), undefined);
  assert.match(returnFileProblem("src/art/Art.tsx", code('import fs from "node:fs";')), /importação não permitida/);
  assert.match(returnFileProblem("src/art/Art.tsx", code('import x from "../../render-art.mjs";')), /importação não permitida/);
  assert.match(returnFileProblem("src/art/Art.tsx", code("console.log = () => {};")), /console/);
  assert.match(returnFileProblem("src/art/Art.tsx", code("window.VORIX = 1;")), /window/);
  assert.match(returnFileProblem("src/art/Art.tsx", code("fetch('https://x.y')")), /rede/);
  assert.match(returnFileProblem("src/art/Art.tsx", code("const m = await import('x');")), /import dinâmico/);
  assert.match(returnFileProblem("src/art/a.ts", code("export const k = 'sk-ant-api03-abcdefghijklmnop';")), /credencial/);
  assert.match(returnFileProblem("src/art/a.ts", code("export const k = 'meu-token-secreto-123';"), { secrets: ["meu-token-secreto-123"] }), /contém credencial/);
  assert.match(returnFileProblem("public/f.svg", code('<svg><script>alert(1)</script></svg>')), /SVG/);
  assert.match(returnFileProblem("public/f.svg", code('<svg><image href="https://x.y/a.png"/></svg>')), /SVG/);
  assert.equal(returnFileProblem("public/f.svg", code('<svg><use href="#a"/></svg>')), undefined);
  assert.match(returnFileProblem("src/art/a.css", code("@import url(https://x.y/a.css);")), /CSS/);
  assert.match(returnFileProblem("public/recorte.png", code("não é imagem")), /imagem inválida/);
  assert.match(returnFileProblem("public/M1.png", code("x")), /nome reservado do motor/);
  assert.match(returnFileProblem("public/logo-1.png", code("x")), /derivado do logo feito pelo designer não é aceito/);
  assert.match(returnFileProblem("public/_contato.jpg", code("x")), /nome reservado do motor/);
  assert.match(returnFileProblem("src/outro.tsx", code(ok)), /caminho fora/);
  assert.match(returnFileProblem("src/art/../index.tsx", code(ok)), /caminho fora/);
});

test("adoção: link simbólico, excesso de tamanho e arquivo inalterado; nada protegido sai do retorno", async () => {
  const dir = await tmp();
  try {
    const from = join(dir, "r"), kit = join(dir, "kit");
    await mkdir(join(from, "src", "art"), { recursive: true });
    await mkdir(join(from, "public"), { recursive: true });
    await mkdir(join(kit, "src", "art"), { recursive: true });
    await mkdir(join(kit, "public"), { recursive: true });
    await writeFile(join(kit, "src", "art", "Igual.tsx"), "export const a = 1;");
    await writeFile(join(from, "src", "art", "Igual.tsx"), "export const a = 1;");
    await writeFile(join(from, "src", "art", "Art.tsx"), "export const Art = () => null;");
    await writeFile(join(from, "public", "grande.png"), Buffer.concat([await png(), Buffer.alloc(64)]));
    let linked = false;
    try { await symlink(join(kit, "src", "art", "Igual.tsx"), join(from, "src", "art", "Link.tsx")); linked = true; } catch { /* sem permissão de link no Windows */ }
    const { adopted, rejected } = await adoptReturn(from, kit, { limits: { fileBytes: 40, totalBytes: 1000, files: 10 } });
    assert.deepEqual(adopted, ["src/art/Art.tsx"], "o inalterado não conta");
    assert.ok(rejected.some((item) => item.file === "public/grande.png" && /grande demais/.test(item.reason)));
    if (linked) assert.ok(rejected.some((item) => item.file === "src/art/Link.tsx" && /link simbólico/.test(item.reason)));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("kit protegido: código de medição e texto aprovado restaurados antes do render; ativo oficial trocado derruba a rodada", async () => {
  const dir = await tmp();
  try {
    const kit = join(dir, "kit");
    await mkdir(join(kit, "src", "art"), { recursive: true });
    await mkdir(join(kit, "public"), { recursive: true });
    await writeFile(join(kit, "render-art.mjs"), "// medição");
    await writeFile(join(kit, "src", "index.tsx"), "// raiz");
    await writeFile(join(kit, "src", "texto.json"), '{"headline":"Aprovado"}');
    await writeFile(join(kit, "public", "M1.png"), await png());
    await writeFile(join(kit, "public", "_contato.jpg"), "x");
    const snap = await snapshotProtected(kit);
    assert.deepEqual(Object.keys(snap.assets), ["M1.png"]);
    await writeFile(join(kit, "src", "index.tsx"), "// trocada");
    await writeFile(join(kit, "src", "texto.json"), '{"headline":"Outro"}');
    assert.deepEqual((await restoreProtected(kit, snap)).sort(), ["src/index.tsx", "src/texto.json"]);
    assert.equal(await readFile(join(kit, "src", "texto.json"), "utf8"), '{"headline":"Aprovado"}');
    await writeFile(join(kit, "public", "M1.png"), Buffer.concat([await png(), Buffer.from("x")]));
    await assert.rejects(restoreProtected(kit, snap), /ativo oficial alterado no kit: M1\.png/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("imgtool: caminho sempre relativo à pasta da operação", () => {
  assert.equal(safeRel("kit/public/recorte-P1.png"), "kit/public/recorte-P1.png");
  for (const bad of ["../x.png", "/etc/passwd", "kit//a.png", "kit/./a.png", "kit\\a.png", ""]) assert.throws(() => safeRel(bad), /caminho recusado/);
});

test("pedido ao designer: modos (criação, correção, melhoria, refação), orçamento, folha de contato e limites do código", () => {
  const base = { pkgText: "PACOTE", contact: ["M1.png", "P1.png"] };
  const create = designerPrompt(base);
  assert.match(create, /_contato\.jpg mostra os ativos numa imagem só, nesta ordem .*M1\.png, P1\.png/);
  assert.match(create, new RegExp(`até ${DESIGNER_BUDGET.turns} chamadas ao modelo, \\d+ operações de ferramenta, ${DESIGNER_BUDGET.renders} renders`));
  assert.match(create, /impostos pelo executor/);
  assert.match(create, /LIMITES DO CÓDIGO/);
  assert.match(create, /Abra \/out\/previa\.jpg/);
  assert.doesNotMatch(create, /CORREÇÃO OBRIGATÓRIA|MELHORIA ARTÍSTICA|REFAÇÃO/);
  assert.match(designerPrompt({ ...base, fixes: ["[revisão] x: y"], round: 2 }), /CORREÇÃO OBRIGATÓRIA desta rodada 2/);
  const better = designerPrompt({ ...base, mode: "melhoria", fixes: ["[melhoria artística] arte 6.5/10"], round: 2 });
  assert.match(better, /MELHORIA ARTÍSTICA \(rodada 2\)/);
  assert.match(better, /_anterior\.jpg/);
  const redo = designerPrompt({ ...base, mode: "refacao", redo: { reason: "a lupa é desnecessária", criteria: ["sem lupa"], keep: "o texto", change: "o objeto", code: true } });
  assert.match(redo, /Motivo literal: "a lupa é desnecessária"/);
  assert.match(redo, /Critérios verificáveis .*sem lupa/);
  assert.match(redo, /código da versão reprovada está em/);
  assert.match(designerPrompt({ ...base, mode: "refacao", redo: { reason: "x", code: false } }), /não está disponível/);
  assert.deepEqual(contactSheetFiles({ captures: [{ file: "M1.png" }], products: [{ file: "P1.png" }], generated: [], references: [{ file: "R1.jpg" }], logos: [{ file: "logo-1.png" }, { file: "logo-negativo.png", derived: true }] }), ["M1.png", "P1.png", "R1.jpg", "logo-1.png"]);
});

test("rastro da sessão do designer: turnos, contexto, ferramentas, leituras repetidas, imagens e renders", () => {
  const line = (event) => JSON.stringify(event);
  const stdout = [
    line({ type: "system", subtype: "init" }),
    line({ type: "assistant", message: { id: "m1", usage: { input_tokens: 2, cache_creation_input_tokens: 9000, cache_read_input_tokens: 0 }, content: [{ type: "tool_use", name: "Read", input: { file_path: "/kit/public/_contato.jpg" } }] } }),
    line({ type: "assistant", message: { id: "m2", usage: { input_tokens: 2, cache_creation_input_tokens: 2000, cache_read_input_tokens: 9000 }, content: [{ type: "thinking" }] } }),
    line({ type: "assistant", message: { id: "m2", usage: { input_tokens: 2, cache_creation_input_tokens: 2000, cache_read_input_tokens: 9000 }, content: [{ type: "tool_use", name: "Write", input: { file_path: "/kit/src/art/Art.tsx" } }] } }),
    line({ type: "system", subtype: "thinking_tokens", estimated_tokens: 700 }),
    line({ type: "assistant", message: { id: "m3", usage: { input_tokens: 3, cache_creation_input_tokens: 1500, cache_read_input_tokens: 11000 }, content: [{ type: "tool_use", name: "Bash", input: { command: "node /kit/render.mjs" } }, { type: "tool_use", name: "Read", input: { file_path: "/kit/public/_contato.jpg" } }] } }),
    line({ type: "result", subtype: "success", num_turns: 4, duration_ms: 90000, usage: { input_tokens: 7, output_tokens: 3000 } }),
  ].join("\n");
  const trace = designerTrace(stdout);
  assert.equal(trace.turns, 3, "mensagens com o mesmo id são um turno");
  assert.deepEqual(trace.tools, { Read: 2, Write: 1, Bash: 1 });
  assert.equal(trace.renders, 1);
  assert.equal(trace.imagesOpened, 2);
  assert.deepEqual(trace.repeatedReads, [{ file: "public/_contato.jpg", count: 2 }]);
  assert.equal(trace.contextFirst, 9002);
  assert.equal(trace.contextLast, 12503);
  assert.equal(trace.thinkingEstimate, 700);
  assert.equal(trace.result.numTurns, 4);
});

test("refação pela mesma estratégia: fonte do design guardada (código + imagens do designer) e carregada pela adoção segura", async () => {
  const dir = await tmp();
  try {
    const kit = join(dir, "kit"), fonte = join(dir, "fonte"), base = join(dir, "fontes"), kit2 = join(dir, "kit2");
    await mkdir(join(kit, "src", "art", "partes"), { recursive: true });
    await mkdir(join(kit, "public", "fonts"), { recursive: true });
    await writeFile(join(kit, "src", "art", "Art.tsx"), 'import React from "react";\nexport const Art = () => null;');
    await writeFile(join(kit, "src", "art", "partes", "Fundo.tsx"), "export const Fundo = () => null;");
    await writeFile(join(kit, "src", "index.tsx"), "// raiz");
    await writeFile(join(kit, "public", "recorte-P1.png"), await png());
    await writeFile(join(kit, "public", "M1.png"), await png());
    await writeFile(join(kit, "public", "_anterior.jpg"), "x");
    await writeFile(join(kit, "public", "fonts", "a.ttf"), "x");
    const files = (await copyDesignFiles(kit, fonte)).sort();
    assert.deepEqual(files, ["public/recorte-P1.png", "src/art/Art.tsx", "src/art/partes/Fundo.tsx"]);
    const saved = await saveDesignSource({ from: fonte, base, workspaceId: "workspace-1", ideaId: "ideia/../x", meta: { strategy: "designer_programatico" } });
    assert.match(saved.key, /^workspace-1\/ideia-\.\.-x\/[0-9a-f]{16}$/);
    assert.ok(!saved.key.split("/").includes(".."));
    await mkdir(join(kit2, "public"), { recursive: true });
    const loaded = await loadDesignSource({ base, key: saved.key, kit: kit2 });
    assert.equal(loaded.found, true);
    assert.deepEqual(loaded.adopted.sort(), ["public/recorte-P1.png", "src/art/Art.tsx", "src/art/partes/Fundo.tsx"]);
    assert.equal(loaded.meta.strategy, "designer_programatico");
    assert.equal((await loadDesignSource({ base, key: "../../etc", kit: kit2 })).found, false);
    assert.equal((await loadDesignSource({ base, key: "a/b/c", kit: kit2 })).found, false);
    assert.throws(() => designSourceKey({ workspaceId: "..", ideaId: "x", digest: "abc" }), /inválida/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("refação só reabre a estratégia da versão reprovada, e só se ela estiver ligada", () => {
  const caps = describeProvider({}).capabilities;
  const env = { VORIX_STRATEGY_DESIGNER: "on" };
  assert.ok(availableStrategies({ env, capabilities: caps, redo: true, redoStrategy: "designer_programatico" }).offered.includes("designer_programatico"));
  assert.ok(!availableStrategies({ env: {}, capabilities: caps, redo: true, redoStrategy: "designer_programatico" }).offered.includes("designer_programatico"), "desligada em produção: não volta");
  assert.ok(!availableStrategies({ env: { ...env, VORIX_STRATEGY_HYBRID: "on" }, capabilities: caps, redo: true, redoStrategy: "designer_programatico" }).offered.includes("producao_hibrida"));
});

test("prova CMKV-030b: logo aparado com nome reservado — o designer vê a recusa no render dele e o piloto falha com o motivo", async () => {
  const { prepareDesignKit, missingReferences, reservedNameReason } = await import("../scripts/editorial/design-studio.mjs");
  const { execFileSync } = await import("node:child_process");
  const dir = await tmp();
  try {
    const kit = join(dir, "kit"), from = join(dir, "retorno");
    const logo = (await sharp({ create: { width: 40, height: 20, channels: 4, background: "#000000ff" } }).png().toBuffer()).toString("base64");
    await prepareDesignKit({ kit, brandName: "Marca", logos: [{ data: logo, variant: "PRIMARY", backgrounds: [] }], copy: { headline: "Título", support: "", cta: "" } });
    // Retorno real da prova: código usando o logo aparado + o arquivo novo com nome começando por "logo".
    await mkdir(join(from, "src", "art"), { recursive: true });
    await mkdir(join(from, "public"), { recursive: true });
    await writeFile(join(from, "src", "art", "Art.tsx"), 'import React from "react";\nimport { Img, staticFile } from "remotion";\nexport const Art = () => <Img src={staticFile("logo-neg-trim.png")} data-protect="logo" />;');
    await writeFile(join(from, "public", "logo-neg-trim.png"), await png());
    const { adopted, rejected } = await adoptReturn(from, kit);
    assert.deepEqual(adopted, ["src/art/Art.tsx"]);
    assert.match(rejected[0].reason, /derivado do logo feito pelo designer não é aceito — o logo entra SEMPRE por um arquivo do motor/);
    assert.deepEqual(await missingReferences(kit), ["logo-neg-trim.png"], "o piloto vê a referência quebrada antes do render");
    assert.match(reservedNameReason("M7.png"), /nome reservado do motor/);
    // O render do designer (render.mjs do kit = guarda art-studio/designer-render.mjs) aplica a mesma regra e explica a recusa.
    await writeFile(join(kit, "public", "logo-neg-trim.png"), await png());
    const env = { ...process.env, VORIX_KIT_DIR: kit, VORIX_OUT_DIR: join(dir, "out") };
    const line = JSON.parse(execFileSync(process.execPath, [join(kit, "render.mjs")], { encoding: "utf8", env }).trim());
    assert.equal(line.ok, false);
    assert.match(line.error, /nome reservado em public\/: logo-neg-trim\.png .* logo entra só por um arquivo do motor/);
    await rm(join(kit, "public", "logo-neg-trim.png"));
    const after = JSON.parse(execFileSync(process.execPath, [join(kit, "render.mjs")], { encoding: "utf8", env }).trim());
    assert.match(after.error, /src\/art\/Art\.tsx:3 staticFile\("logo-neg-trim\.png"\)/, "sem nome reservado: a referência ausente é acusada com arquivo:linha, antes do render");
  } finally { await rm(dir, { recursive: true, force: true }); }
});
