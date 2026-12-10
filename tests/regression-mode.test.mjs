// BATERIA DE REGRESSÃO DETERMINÍSTICA (10/12/2026, fase 1): travas do modo regressão do piloto e o veredito da bateria
// (assinatura da reprodução, comparação com o esperado e classificação). Sem servidor, sem IA.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { assertRegression, regressionProblems, screenReplanModeFor } from "../scripts/editorial/regression-mode.mjs";
import { classify, compareExpectation, signatureOf, unacceptedCompositions } from "../scripts/editorial/regression-run.mjs";

const valid = {
  VORIX_REGRESSION: "1", VORIX_RESUME_AUDIT: "/var/lib/vorix-codex/referencias/x", VORIX_HOMOLOG_OUT: "/var/tmp/r/h", VORIX_LEDGER_DIR: "/var/tmp/r/l", VORIX_MAX_PAID_IMAGES: "0",
};
const context = { mode: "validate", workspace: "ws", onlyIdea: "IDEA-1" };

test("sem VORIX_REGRESSION a produção não muda (nenhuma trava, nenhum erro)", () => {
  assert.deepEqual(regressionProblems({}, { mode: "publish" }), []);
  assert.equal(assertRegression({ VORIX_SCREEN_REPLAN: "live" }, { mode: "publish" }), false);
});

test("modo regressão completo é aceito", () => {
  assert.deepEqual(regressionProblems(valid, context), []);
  assert.equal(assertRegression(valid, context), true);
});

test("modo regressão recusa publicação, saída na produção, imagem paga e variáveis que ligariam IA ao vivo", () => {
  assert.match(regressionProblems(valid, { ...context, mode: "publish" }).join(), /validate/);
  assert.match(regressionProblems({ ...valid, VORIX_HOMOLOG_OUT: "/var/lib/vorix-codex/run-audit" }, context).join(), /produção/);
  assert.match(regressionProblems({ ...valid, VORIX_LEDGER_DIR: "/var/lib/vorix-codex" }, context).join(), /produção/);
  assert.match(regressionProblems({ ...valid, VORIX_MAX_PAID_IMAGES: "1" }, context).join(), /MAX_PAID_IMAGES=0/);
  assert.match(regressionProblems({ ...valid, VORIX_MAX_PAID_IMAGES: undefined }, context).join(), /MAX_PAID_IMAGES=0/);
  for (const name of ["VORIX_RESUME_RECOMPOSE", "VORIX_CODEX_AUTH", "VORIX_APPROVAL_ONLY", "VORIX_RELAY_DIR"])
    assert.match(regressionProblems({ ...valid, [name]: "1" }, context).join(), new RegExp(name));
  assert.match(regressionProblems({ ...valid, VORIX_SCREEN_REPLAN: "live" }, context).join(), /recorded/);
  assert.match(regressionProblems({ ...valid, VORIX_RESUME_AUDIT: "" }, context).join(), /RESUME_AUDIT/);
  assert.match(regressionProblems(valid, { mode: "validate", workspace: "ws" }).join(), /pauta/);
  assert.throws(() => assertRegression({ ...valid, VORIX_MAX_PAID_IMAGES: "1" }, context), /^Error: REGRESSAO: execução recusada/);
});

test("replanejamento da tela: regressão só o gravado; produção só na retomada com geração", () => {
  assert.equal(screenReplanModeFor({ VORIX_SCREEN_REPLAN: "recorded" }, { resumeGenerate: false, regression: true }), "recorded");
  assert.equal(screenReplanModeFor({ VORIX_SCREEN_REPLAN: "live" }, { resumeGenerate: true, regression: true }), undefined);
  assert.equal(screenReplanModeFor({}, { resumeGenerate: true, regression: true }), undefined);
  assert.equal(screenReplanModeFor({ VORIX_SCREEN_REPLAN: "live" }, { resumeGenerate: true, regression: false }), "live");
  assert.equal(screenReplanModeFor({ VORIX_SCREEN_REPLAN: "recorded" }, { resumeGenerate: false, regression: false }), undefined);
});

test("assinatura: homologação gravada = aprovada; erro da marca = bloqueada com tipo e códigos", () => {
  const ok = signatureOf({ stdout: `${JSON.stringify({ workspace: "ws", homolog: "/x" })}\n`, stderr: "", code: 0 });
  assert.deepEqual(ok, { outcome: "aprovada", kind: null, codes: [], message: "", compositions: [] });
  const gate = signatureOf({ stdout: "", stderr: `ruído\n${JSON.stringify({ workspace: "ws", error: "QUALITY_GATE: tela 1 reprovada — peca_completa_ia: melhor versão (rodada 1) reprovada — UI_MISSING" })}\n`, code: 1 });
  assert.equal(gate.outcome, "bloqueada");
  assert.equal(gate.kind, "QUALITY_GATE");
  assert.deepEqual(gate.codes, ["QUALITY_GATE", "UI_MISSING"]);
  const preflight = signatureOf({ stdout: "", stderr: JSON.stringify({ workspace: "ws", error: "QUALITY_GATE: nenhuma versão produzida (PREFLIGHT: tela real S1: palavra fatiada: ana)" }), code: 1 });
  assert.ok(preflight.codes.includes("PREFLIGHT"));
  // Recusa do modo regressão (antes da marca) também é bloqueio, nunca "aprovada".
  const refused = signatureOf({ stdout: "", stderr: JSON.stringify({ error: "REGRESSAO: execução recusada — exige o modo validate" }), code: 1 });
  assert.equal(refused.kind, "REGRESSAO");
  // Homologação E erro na mesma marca: bloqueada (o erro prevalece).
  const both = signatureOf({ stdout: JSON.stringify({ workspace: "ws", homolog: "/x" }), stderr: JSON.stringify({ workspace: "ws", error: "PREFLIGHT: x" }), code: 1 });
  assert.equal(both.outcome, "bloqueada");
  const killed = signatureOf({ stdout: "", stderr: "", code: null, signal: "SIGTERM" });
  assert.equal(killed.kind, "SEM_RESULTADO");
});

test("comparação com o esperado: resultado, tipo, códigos, motivo exigido e motivo proibido", () => {
  const sig = { outcome: "bloqueada", kind: "QUALITY_GATE", codes: ["QUALITY_GATE", "UI_MISSING"], message: "QUALITY_GATE: ... QUALIDADE_MINIMA: artística (arte 6.8)" };
  assert.deepEqual(compareExpectation(sig, { outcome: "bloqueada", kinds: ["QUALITY_GATE"], codes: ["UI_MISSING"], contains: ["artística"] }), []);
  assert.equal(compareExpectation(sig, { outcome: "aprovada" }).length, 1);
  assert.match(compareExpectation(sig, { outcome: "bloqueada", kinds: ["PREFLIGHT"] }).join(), /tipo/);
  assert.match(compareExpectation(sig, { outcome: "bloqueada", codes: ["UI_ILLEGIBLE"] }).join(), /UI_ILLEGIBLE/);
  assert.match(compareExpectation(sig, { outcome: "bloqueada", forbid: ["ARTÍSTICA"] }).join(), /proibido/);
  assert.match(compareExpectation(sig, { outcome: "bloqueada", contains: ["comercial"] }).join(), /ausente/);
});

test("classificação: mudança com o mesmo contexto = REGRESSAO; contexto diferente = INCONCLUSIVO; nunca 'passou' por engano", () => {
  const ctx = { library: "a", profile: "b" };
  assert.equal(classify({ problems: [], context: ctx, baseline: ctx }), "PASSOU");
  assert.equal(classify({ problems: ["x"], context: ctx, baseline: ctx }), "REGRESSAO");
  assert.equal(classify({ problems: ["x"], context: ctx, baseline: { library: "z", profile: "b" } }), "INCONCLUSIVO_CONTEXTO");
  assert.equal(classify({ problems: ["x"], context: ctx, baseline: undefined }), "SEM_LINHA_DE_BASE");
  assert.equal(classify({ problems: [], context: ctx, baseline: ctx, error: "falhou" }), "ERRO");
});

test("casos.json: toda referência positiva e negativa tem esperado, auditoria protegida e histórico", async () => {
  const doc = JSON.parse(await readFile(new URL("../scripts/editorial/regression/casos.json", import.meta.url), "utf8"));
  const ids = new Set();
  for (const item of doc.casos) {
    assert.ok(!ids.has(item.id), `id repetido: ${item.id}`);
    ids.add(item.id);
    assert.ok(["positiva", "negativa", "falha_conhecida"].includes(item.tipo), item.id);
    assert.ok(["aprovada", "bloqueada"].includes(item.esperado?.outcome), item.id);
    assert.ok(item.marca && item.pauta && item.auditoria && !item.auditoria.startsWith("/"), item.id);
    assert.ok(Array.isArray(item.historico) && item.historico.length, `${item.id} sem histórico`);
    // Nenhum caso liga IA ao vivo, envio ou imagem paga pelo próprio ambiente.
    for (const name of Object.keys(item.ambiente ?? {})) assert.ok(!["VORIX_RESUME_RECOMPOSE", "VORIX_CODEX_AUTH", "VORIX_APPROVAL_ONLY", "VORIX_RELAY_DIR", "VORIX_MAX_PAID_IMAGES"].includes(name), `${item.id}: ${name}`);
  }
  // As 4 positivas protegidas e as falhas conhecidas pedidas estão na bateria.
  for (const id of ["POS-CMKV-030b", "POS-PBC-036c", "POS-RA-051", "POS-PBC-044", "NEG-RA-040c-paleta", "NEG-RA-043-comercial", "FALHA-RA-043-ocr-sacola", "FALHA-PBC-044-simbolos", "NEG-CMKV-023-arte"]) assert.ok(ids.has(id), `falta ${id}`);
  assert.ok(doc.casos.filter((item) => item.tipo !== "positiva").every((item) => item.esperado.outcome === "bloqueada" || item.esperado.forbid?.length), "negativa sem trava explícita");
});

test("composição: montagem diferente da gravada nunca é 'passou' sem aceite registrado (sha256 da arte ou da prévia)", () => {
  const line = (composicao, sha256, previewSha256) => JSON.stringify({ regressao: { tela: 1, composicao, sha256, previewSha256 } });
  const changed = signatureOf({ stdout: `${line("alterada", "aaa", "ppp")}
${JSON.stringify({ workspace: "ws", homolog: "/x" })}`, stderr: "", code: 0 });
  assert.equal(changed.outcome, "aprovada");
  assert.deepEqual(changed.compositions.map((c) => c.composicao), ["alterada"]);
  assert.equal(unacceptedCompositions(changed, {}).length, 1);
  assert.equal(unacceptedCompositions(changed, { composicaoAceita: [{ sha256: "aaa", motivo: "x" }] }).length, 0);
  assert.equal(unacceptedCompositions(changed, { composicaoAceita: ["ppp"] }).length, 0);
  const ctx = { library: "a", profile: "b" };
  assert.equal(classify({ problems: [], context: ctx, baseline: ctx, changedArt: unacceptedCompositions(changed, {}) }), "COMPOSICAO_ALTERADA");
  // Veredito diferente prevalece sobre a composição (é regressão/contexto, não só montagem).
  assert.equal(classify({ problems: ["x"], context: ctx, baseline: ctx, changedArt: [{}] }), "REGRESSAO");
  const same = signatureOf({ stdout: `${line("igual", "bbb")}
${JSON.stringify({ workspace: "ws", homolog: "/x" })}`, stderr: "", code: 0 });
  assert.equal(unacceptedCompositions(same, {}).length, 0);
});

test("piloto: a trava da arte gravada continua na produção; só a regressão segue (marcando a composição alterada)", async () => {
  const src = await readFile(new URL("../scripts/editorial/codex-social-schedule.mjs", import.meta.url), "utf8");
  assert.match(src, /if \(!same\.ok && !REGRESSION\) throw new Error\(`RETOMADA: a arte recomposta/);
  assert.match(src, /if \(REGRESSION\) console\.error\(JSON\.stringify\(\{ regressao: \{ tela: i \+ 1, composicao: same\.ok \? "igual" : "alterada"/);
  // Regressão nunca busca a chave de imagem nem registra desfecho no livro de gasto da produção.
  assert.match(src, /if \(REGRESSION && resumeGenerate\) \{/);
  assert.match(src, /if \(!REGRESSION\) await callContainer\(backend, \{ action: "ai_spend_outcome"/);
});
