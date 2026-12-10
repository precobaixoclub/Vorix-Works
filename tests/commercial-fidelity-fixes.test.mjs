// Correções de 07/12/2026 depois da PBC-020 (nota do cliente 6,5: a demonstração contradizia a mensagem comercial).
// Reproduz os defeitos com os dados REAIS da produção: OCR da captura, revisões r1/r2, alerta de e-mail e status da pauta.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assetReadingLines, factLines } from "../scripts/editorial/ocr-check.mjs";
import { codexLoginFailure, essentialToolProblems } from "../scripts/editorial/essential-tools.mjs";
import { causeOf, COMMERCIAL_CAUSES, REVIEW_CAUSES, sceneReviewFromVerdict } from "../scripts/editorial/creative-pipeline.mjs";
import { artImprovement, commercialProblems, versionChoice } from "../scripts/editorial/creative-strategies.mjs";

const source = (file) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");

// Linhas que o Tesseract leu da captura real do histórico (servidor, 07/12/2026).
const PBC_HISTORY_OCR = [
  "Preço Baixo Club Buscar produto, marca ou loja Q Favoritos © Canais de ofertas", "Ofertas com preço conferido",
  "R$ 12.883", "Loco 00 o o o — | (E, média R$ 9.895", "hoje - menor", "R$ 6.299 [o", "08/09 08/10 07/11 07/12",
  "@ Hoje € Menorpreço -- Média", "MENOR MÉDIA MAIOR", "R$ 6.299,00 R$ 9.895,16 R$ 12.883,01", "em 07/12 últimos 90 dias em 09/09",
];

test("leitura da tela: o rótulo sem número colado ao valor entra ('hoje - menor' era o que a tela afirmava)", () => {
  const lines = factLines(PBC_HISTORY_OCR);
  assert.ok(lines.includes("hoje - menor"), "o rótulo que diz que hoje = menor chega ao Diretor");
  assert.ok(lines.includes("MENOR MÉDIA MAIOR"));
  assert.ok(lines.includes("R$ 6.299,00 R$ 9.895,16 R$ 12.883,01"));
  assert.ok(!lines.includes("@ Hoje € Menorpreço -- Média"), "legenda solta, longe de valor, fica de fora");
  assert.ok(!lines.some((line) => /Buscar produto/.test(line)), "menu do site, longe de valor, fica de fora");
});

test("tela não lida é declarada ao Diretor (não some em silêncio); regra genérica, sem marca", () => {
  const block = assetReadingLines([{ key: "S1", status: "ok", lines: ["hoje - menor", "R$ 6.299 [o"] }, { key: "S2", status: "falhou" }, { key: "S3", status: "ok", lines: [] }]).join("\n");
  assert.match(block, /- S1: "hoje - menor" · "R\$ 6\.299 \[o"/);
  assert.match(block, /- S2: NÃO LIDA \(a leitura falhou\)/);
  assert.doesNotMatch(block, /- S3/);
  assert.doesNotMatch(block, /Preço Baixo|PBC/i);
  assert.deepEqual(assetReadingLines([{ key: "S1", status: "ok", lines: [] }]), []);
});

test("agendador: leitura em pares com nova tentativa; nenhuma tela lida PARA antes do Diretor", () => {
  const schedule = source("scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /for \(let start = 0; start < catalog\.length; start \+= 2\)/);
  assert.match(schedule, /if \(reading\.status === "falhou"\) readings\[index\] = await readOne\(catalog\[index\]\);/);
  assert.match(schedule, /throw new Error\(`PREFLIGHT: leitura das telas reais indisponível/);
  const ocr = source("scripts/editorial/ocr-check.mjs");
  assert.match(ocr, /OMP_THREAD_LIMIT: "1"/, "uma thread por leitura");
  assert.match(ocr, /const text = await runStrict\(file, 3, timeout\);/, "falha da leitura lança (não vira lista vazia)");
});

test("ferramentas essenciais: o que falta aparece pelo nome; relay não exige runuser", async () => {
  const missing = (name) => async (program) => (program === name ? { ok: false, why: "não encontrado no PATH" } : { ok: true });
  assert.deepEqual(await essentialToolProblems({ codex: true, run: async () => ({ ok: true }), ocr: async () => true }), []);
  const runuser = await essentialToolProblems({ codex: true, run: missing("runuser"), ocr: async () => true });
  assert.equal(runuser.length, 1);
  assert.match(runuser[0], /^runuser \(não encontrado no PATH\)/);
  assert.deepEqual(await essentialToolProblems({ codex: false, run: missing("runuser"), ocr: async () => true }), [], "relay (Claude): sem runuser");
  const ocr = await essentialToolProblems({ codex: false, run: async () => ({ ok: true }), ocr: async () => false });
  assert.match(ocr[0], /tesseract com o idioma por/);
});

test("alerta de e-mail: 'spawn runuser ENOENT' e tempo esgotado NÃO são falha de login do Codex", () => {
  const enoent = Object.assign(new Error("spawn runuser ENOENT"), { code: "ENOENT", errno: -2, syscall: "spawn runuser" });
  assert.equal(codexLoginFailure(enoent), false);
  assert.equal(codexLoginFailure(new Error("Tempo limite em runuser")), false);
  assert.equal(codexLoginFailure(new Error("Not logged in")), true);
  assert.equal(codexLoginFailure(undefined), false);
  const schedule = source("scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /if \(mode === "schedule" && !relay && !toolError && /, "relay (Claude) nem confere o login do Codex");
  assert.match(schedule, /if \(codexLoginFailure\(error\)\) loginError = error;/);
  assert.match(schedule, /code: authError \? "codex_auth" : "preparation", \.\.\.\(\/\^PREFLIGHT:\/\.test\(error\.message\)/);
  const backend = source("scripts/editorial/codex-social-backend.mjs");
  assert.match(backend, /preparar ou agendar a pauta para esse horário\.\$\{detail \? `\\nMotivo: \$\{detail\}` : ""\}/);
});

// Respostas REAIS das revisões das produções de 07/12 (cópias em tests/fixtures/scene-reviews).
const fixtureReview = (name) => {
  const raw = JSON.parse(readFileSync(`tests/fixtures/scene-reviews/${name}.json`, "utf8")).response;
  return sceneReviewFromVerdict(typeof raw === "string" ? JSON.parse(raw) : raw, { skip: ["fotografia"] });
};
const review = (file) => fixtureReview(`pbc-020-r${Number(file.slice(13, 15))}`);

// Revisões REAIS da RAA-036 (07/12 19h): a r2 subiu 4 notas sem baixar nenhuma e ficou a r1 por "ganho insuficiente".
test("melhor versão: melhora nota a nota sem piorar nenhuma é adotada (RAA-036 r1→r2)", () => {
  const v1 = { gate: { approved: true }, sceneReview: fixtureReview("raa-036-r1") };
  const v2 = { gate: { approved: true }, sceneReview: fixtureReview("raa-036-r2") };
  const choice = versionChoice(v1, v2);
  assert.equal(choice.adopt, true, choice.why);
  assert.match(choice.why, /sem piorar nenhuma nota/);
  assert.match(choice.why, /arte\.integracao 5→6/);
  assert.equal(versionChoice(v2, v1).adopt, false, "a volta (piora) não é adotada");
  // Uma nota sobe e outra cai: o ganho pequeno não troca.
  const base = { gate: { approved: true }, sceneReview: { diagnosis: [], objective: [], scores: { pauta: 8, conceito: 7 }, mean: 7.5, art: { mean: 6, scores: { impacto: 6, equilibrio: 6 } } } };
  const mixed = { ...base, sceneReview: { ...base.sceneReview, scores: { pauta: 8, conceito: 8 }, art: { mean: 6, scores: { impacto: 7, equilibrio: 5 } } } };
  assert.equal(versionChoice(base, mixed).adopt, false);
  // PBC-020 refeita (arte 6→5,8): continua mantendo a r1.
  assert.equal(versionChoice({ gate: { approved: true }, sceneReview: fixtureReview("pbc-020-refacao-r1") }, { gate: { approved: true }, sceneReview: fixtureReview("pbc-020-refacao-r2") }).adopt, false);
});

test("causa de cada defeito: declarada pelo revisor ou derivada da etapa", () => {
  assert.deepEqual(REVIEW_CAUSES, ["ativo", "conceito", "comunicacao_comercial", "composicao", "acabamento"]);
  assert.deepEqual(COMMERCIAL_CAUSES, ["ativo", "conceito", "comunicacao_comercial"]);
  assert.equal(causeOf({ stage: "ativo_real" }), "ativo");
  assert.equal(causeOf({ stage: "ativo_real", cause: "composicao" }), "composicao", "print pequeno é composição");
  assert.equal(causeOf({ stage: "layout" }), "composicao");
  assert.equal(causeOf({ stage: "logo" }), "acabamento");
  const r1 = review("revisao-cena-01-tela1.json");
  assert.equal(r1.verdict, "approve");
  assert.equal(r1.diagnosis[0].cause, "ativo", "'hoje já está no menor' é causa de ATIVO");
  const schedule = source("scripts/editorial/codex-social-schedule.mjs") + source("scripts/editorial/scene-review-prompt.mjs"); // prompt da revisão: scene-review-prompt.mjs
  assert.match(schedule, /required: \["element", "problem", "severity", "stage", "cause", "evidence"\]/);
  assert.match(schedule, /DEMONSTRAÇÃO COMERCIAL \(condição para aprovar\)/);
});

test("melhoria: causa de ativo/conceito NÃO abre rodada de layout (PBC-020 r1 abriu e não resolveu)", () => {
  const r1 = review("revisao-cena-01-tela1.json");
  assert.equal(commercialProblems(r1).length, 1);
  const plan = artImprovement(r1, { target: 7.5, round: 1, maxRounds: 2 });
  assert.equal(plan.improve, false);
  assert.equal(plan.cause, "ativo");
  assert.match(plan.why, /melhoria de layout não resolve/);
  // Só composição/acabamento: a rodada continua possível.
  const layoutOnly = { ...r1, diagnosis: r1.diagnosis.filter((item) => item.cause === "composicao") };
  assert.equal(artImprovement(layoutOnly, { target: 7.5, round: 1, maxRounds: 2 }).improve, true);
  const schedule = source("scripts/editorial/codex-social-schedule.mjs");
  // 10/12/2026: conceito saiu do "comercial" (consolidação) — o conceito GRAVE continua barrando a rodada de layout.
  assert.match(schedule, /const commercialCause = \[\.\.\.commercialProblems\(sceneReview\), \.\.\.conceptProblems\(sceneReview\)\]\.filter\(\(item\) => item\.severity === "grave"\);/);
});

test("melhor versão: arte 5,8→6,0 com média 7,9→7,0 NÃO substitui (antes arte×10 adotava a r2)", () => {
  const r1 = review("revisao-cena-01-tela1.json"), r2 = review("revisao-cena-02-tela1.json");
  const v1 = { gate: { approved: true }, sceneReview: r1 }, v2 = { gate: { approved: true }, sceneReview: r2 };
  const old = (item) => 1000 + item.sceneReview.art.mean * 10 + item.sceneReview.mean;
  assert.ok(old(v2) > old(v1), "a regra antiga adotava a r2");
  const choice = versionChoice(v1, v2);
  assert.equal(choice.adopt, false);
  // Ganho estético pequeno sem piora: também não troca; ganho real sem piora: troca.
  const base = { gate: { approved: true }, sceneReview: { diagnosis: [], objective: [], scores: { pauta: 8, comunicacao: 8 }, mean: 8, art: { mean: 6 } } };
  assert.equal(versionChoice(base, { ...base, sceneReview: { ...base.sceneReview, art: { mean: 6.1 } } }).adopt, false);
  assert.equal(versionChoice(base, { ...base, sceneReview: { ...base.sceneReview, art: { mean: 7 } } }).adopt, true);
  assert.equal(versionChoice(base, { ...base, sceneReview: { ...base.sceneReview, art: { mean: 8 }, scores: { pauta: 8, comunicacao: 6 } } }).adopt, false, "fidelidade piora: mantém");
  assert.equal(versionChoice({ ...base, gate: { approved: false } }, base).adopt, true, "aprovada vence reprovada");
  assert.doesNotMatch(source("scripts/editorial/codex-social-schedule.mjs"), /sceneReview\?\.art\?\.mean \?\? 0\) \* 10/);
});

test("pauta: 'Produzida' enquanto aguarda aprovação; 'Aprovada' só após a decisão; reprovação não perde a ideia", () => {
  const backend = source("scripts/editorial/codex-social-backend.mjs");
  assert.match(backend, /publishedOnBoth\(post\) \? "published" : post\.state === "AWAITING_APPROVAL" \? "produced" : "approved"/);
  assert.match(backend, /e\.status in \('available','produced','approved'\)/);
  assert.match(backend, /status='approved',status_changed_at=now\(\),updated_at=now\(\)\n\s+where id=\$1 and workspace_id=\$2 and tenant_id=\$3 and status='produced'/);
  const container = source("src/interfaces/api/di/container.ts");
  assert.match(container, /onApproved: async/);
  assert.equal((container.match(/status in \('approved','produced'\)/g) ?? []).length, 2, "reprovada (com ou sem refação) volta ao Bolsão também de Produzida");
  assert.match(container, /i\.status in \('available','produced','approved'\)/);
});

test("reprovação pelo operador: cancela, abre a refação da MESMA ideia e reivindica só ela (sem disputar o timer)", () => {
  const backend = source("scripts/editorial/codex-social-backend.mjs");
  assert.match(backend, /if \(mode === "operator_reject"\)/);
  assert.match(backend, /requireCondition\(\["AWAITING_APPROVAL", "SCHEDULED"\]\.includes\(post\.state\)/);
  assert.match(backend, /await c\.social\.posts\.cancel\(\{ \.\.\.scope, postId: plan\.id, actor: await actorForPublish\(\) \}\);/);
  assert.match(backend, /request\.claim === true \? await claimRedo\(id\) : \{\}/);
  assert.match(backend, /and \(\$3::text is null or id=\$3\)/);
  // A rotação normal não pega ideia com refação aberta (sem publicação duplicada).
  assert.match(backend, /&& \(only \? item\.id === only \|\| item\.externalId === only : !redoIds\.has\(item\.id\)\)\);/);
});

test("render: cache do empacotador só com diretório da sessão; validade pelo HASH do conteúdo (código alterado recompila)", async () => {
  process.env.VORIX_ART_CHECKS_ONLY = "1";
  const { bundleCacheConfig } = await import("../assets/art-kit/render-art.mjs");
  const off = { enableCaching: false, override: {} };
  assert.deepEqual(bundleCacheConfig(undefined), off, "sem variável: comportamento antigo");
  assert.deepEqual(bundleCacheConfig("relativo/cache"), off);
  assert.deepEqual(bundleCacheConfig("/tmp/../etc"), off);
  const config = bundleCacheConfig("/tmp/render-cache");
  // Cache OFICIAL do Remotion na pasta da sessão (o Remotion sobrescreve `cache` próprio — medido 07/12: sem ganho).
  assert.equal(config.enableCaching, true);
  assert.equal(config.rootDir, "/tmp/render-cache");
  assert.equal(config.override.cache, undefined);
  for (const key of ["module", "resolve", "buildDependencies", "resolveBuildDependencies"]) assert.deepEqual(config.override.snapshot[key], { hash: true, timestamp: false });
  const art = source("assets/art-kit/render-art.mjs");
  assert.match(art, /publicDir: "\/kit\/public", enableCaching: cacheConfig\.enableCaching,/, "as imagens de public\/ são copiadas a cada render");
  assert.match(art, /writeFileSync\("\/out\/_tempos\.json"/, "tempos por fase fora da linha do designer");
});

test("render: a sessão do designer usa o próprio tmpfs; o render do piloto, a pasta da execução (nunca compartilhada)", async () => {
  const { renderDesignKit } = await import("../scripts/editorial/design-studio.mjs");
  const studio = source("scripts/editorial/design-studio.mjs");
  assert.match(studio, /"-e", "VORIX_RENDER_CACHE=\/tmp\/render-cache"\];/);
  const { mkdtemp, mkdir, writeFile, rm } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const dir = await mkdtemp(join(tmpdir(), "render-cache-"));
  try {
    await mkdir(join(dir, "kit", "src"), { recursive: true });
    await writeFile(join(dir, "kit", "src", "brief.json"), "{}");
    const calls = [];
    const isolatedRun = async (input) => { calls.push(input); return { result: { ok: false, error: "teste" } }; };
    await renderDesignKit({ kit: join(dir, "kit"), out: join(dir, "out"), isolatedRun, cacheDir: join(dir, "cache-render") });
    assert.deepEqual(calls[0].mounts.at(-1), { host: join(dir, "cache-render"), at: "/cache", rw: true });
    assert.deepEqual(calls[0].env, { VORIX_RENDER_CACHE: "/cache" });
    await renderDesignKit({ kit: join(dir, "kit"), out: join(dir, "out"), isolatedRun });
    assert.equal(calls[1].mounts.length, 2, "sem cacheDir: nada montado");
    assert.equal(calls[1].env, undefined);
  } finally { await rm(dir, { recursive: true, force: true }); }
  // Uma pasta para a EXECUÇÃO inteira: com o relay, a mesma do operador (designer r1, r2 e o render do piloto); sem relay, a do job.
  const schedule = source("scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /const renderCacheDir = relay && !relay\.server \? join\(process\.env\.VORIX_RELAY_DIR, "cache-render"\) : join\(jobDir, "cache-render"\);/);
  assert.match(schedule, /cacheDir: renderCacheDir \}\);/);
});
