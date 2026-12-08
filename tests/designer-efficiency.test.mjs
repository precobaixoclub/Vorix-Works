import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { ART_MISSING, DESIGNER_DISALLOWED, DESIGNER_GUARD, DESIGNER_PROFILES, designerLimits, designerPreflight, designerPrompt, designerSmokeRender, prepareDesignKit, prepareWorkCopy, returnIssues } from "../scripts/editorial/design-studio.mjs";
import { guardDecision } from "../scripts/editorial/art-studio/designer-guard.mjs";

// 07/12/2026 — EFICIÊNCIA DO DESIGNER: cada teste reproduz um desperdício medido no rastro da CMKV-030b (r1: 24 chamadas,
// 833.904 tokens de cache lido; T1: 168 mil tokens para trocar um nome; T2: ~386 mil sem render) e prova que ele é evitado
// ANTES de qualquer chamada criativa.

// Caminho REAL do temporário (no Windows desta máquina o tmpdir é o nome curto CLEVER~1 — justamente o defeito da 030b).
const tmp = async () => realpathSync.native(await mkdtemp(join(tmpdir(), "de-")));
const png = (color = "#112233", w = 60, h = 24) => sharp({ create: { width: w, height: h, channels: 4, background: color } }).png().toBuffer();

async function kit030(dir) {
  const kit = join(dir, "kit");
  const logo = (await png()).toString("base64");
  const product = (await png("#aa3344", 400, 500)).toString("base64");
  const inventory = await prepareDesignKit({ kit, brandName: "CMKV", logos: [{ data: logo, variant: "PRIMARY", backgrounds: [] }],
    products: [1, 2, 3].map((n) => ({ id: `p${n}`, key: `k${n}`, label: `camisa ${n}`, data: product, width: 400, height: 500 })), copy: { headline: "Não vista o comum", support: "", cta: "" } });
  // O kit de fontes do repositório pode não existir no ambiente de teste: garante uma fonte.
  if (!inventory.fonts) await writeFile(join(kit, "public", "fonts", "inter.ttf"), "x");
  return { kit, inventory };
}

test("cópia de trabalho: na criação o Art.tsx vazio NÃO vai (r1 chamada 2 leu o arquivo vazio só para poder escrevê-lo); código anterior fica", async () => {
  const dir = await tmp();
  try {
    const { kit } = await kit030(dir);
    const work = join(dir, "trabalho");
    await prepareWorkCopy({ kit, work, limits: DESIGNER_PROFILES.padrao });
    assert.ok(!existsSync(join(work, "src", "art", "Art.tsx")), "criação: Write direto, sem Read antes");
    assert.ok(existsSync(join(kit, "src", "art", "Art.tsx")), "o kit do piloto não muda");
    assert.ok(existsSync(join(work, "_limites.json")));
    assert.ok((await returnIssues(work, kit)).issues.includes(ART_MISSING), "retorno sem a arte é inválido (vale a última versão válida)");
    await writeFile(join(kit, "src", "art", "Art.tsx"), `import React from "react";\nexport const Art = () => <div>versão anterior</div>;\n`);
    await prepareWorkCopy({ kit, work });
    assert.match(await readFile(join(work, "src", "art", "Art.tsx"), "utf8"), /versão anterior/, "correção/melhoria parte do código");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("verificação prévia: caminho curto do Windows (CLEVER~1 — 17 chamadas recusadas somando r1, T1 e T2) barra antes da sessão", async () => {
  const dir = await tmp();
  try {
    const { kit, inventory } = await kit030(dir);
    let smoked = 0;
    const result = await designerPreflight({ kit, work: "C:/Users/CLEVER~1/AppData/Local/Temp/kit", out: join(dir, "out"), inventory, limits: designerLimits({ inventory, env: {} }), smoke: async () => { smoked += 1; return { ok: true }; } });
    assert.equal(result.ok, false);
    assert.match(result.problems.join(" "), /nome curto do Windows/);
    assert.equal(smoked, 0, "com problema mecânico nem o render de teste roda");
    // No Windows o próprio diretório temporário costuma ser curto: o caminho REAL é exigido.
    if (process.platform === "win32" && /~\d/.test(tmpdir())) {
      const short = await designerPreflight({ kit: join(tmpdir(), dir.split(/[\\/]/).at(-1), "kit"), inventory });
      assert.match(short.problems.join(" "), /nome curto do Windows/);
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("verificação prévia: escrita, ativos, nomes reservados, texto, limites e provedor — tudo sem IA", async () => {
  const dir = await tmp();
  try {
    const { kit, inventory } = await kit030(dir);
    const out = join(dir, "out");
    await mkdir(out);
    const work = join(dir, "trabalho");
    const limits = designerLimits({ inventory, env: {} });
    await prepareWorkCopy({ kit, work, limits });
    let calls = 0;
    const smoke = async () => { calls += 1; return { ok: true }; };
    const clean = await designerPreflight({ kit, work, out, inventory, limits, provider: async () => undefined, smoke });
    assert.deepEqual([clean.ok, clean.problems], [true, []]);
    assert.deepEqual(clean.checks, ["caminhos", "escrita", "kit", "adoção", "dependências", "orçamento", "provedor", "render"]);
    // Saída que não aceita escrita (aqui: é um arquivo) → barra.
    const blocked = join(dir, "arquivo");
    await writeFile(blocked, "x");
    assert.match((await designerPreflight({ kit, work, out: blocked, inventory, limits })).problems.join(" "), /sem escrita em .*arquivo/);
    // Logo recortado pelo designer deixado na cópia (a causa da 030b) e ativo do inventário corrompido.
    await writeFile(join(work, "public", "logo-neg-trim.png"), await png());
    await writeFile(join(kit, "public", "P2.png"), "não é imagem");
    const broken = await designerPreflight({ kit, work, out, inventory, limits, smoke });
    assert.match(broken.problems.join(" | "), /nome reservado fora do inventário em cópia\/public: logo-neg-trim\.png/);
    assert.match(broken.problems.join(" | "), /ativo ilegível .*public\/P2\.png/);
    // Texto aprovado sem título, limites incoerentes (o teto de tokens da T2 cortou antes do de chamadas) e provedor sem cota.
    await writeFile(join(kit, "public", "P2.png"), await png("#aa3344", 400, 500));
    await rm(join(work, "public", "logo-neg-trim.png"));
    await writeFile(join(kit, "src", "texto.json"), JSON.stringify({ headline: "" }));
    const bad = await designerPreflight({ kit, work, out, inventory, limits: { modelCalls: 12, renders: 2, inputTokens: 350_000 } });
    assert.match(bad.problems.join(" | "), /texto aprovado sem título/);
    assert.match(bad.problems.join(" | "), /limites incoerentes/);
    await writeFile(join(kit, "src", "texto.json"), JSON.stringify({ headline: "Não vista o comum" }));
    const quota = await designerPreflight({ kit, work, out, inventory, limits, provider: async () => "orçamento de chamadas da execução esgotado", smoke });
    assert.deepEqual(quota.problems, ["provedor: orçamento de chamadas da execução esgotado"]);
    assert.equal(calls, 1, "render de teste só quando todo o resto passou");
    // Render de teste quebrado (Remotion/Chromium/fonte) → barra.
    const failed = await designerPreflight({ kit, work, out, inventory, limits, smoke: async () => ({ ok: false, error: "Failed to launch" }) });
    assert.match(failed.problems.join(" "), /render de teste falhou: Failed to launch/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("render de teste: cópia descartável com logo + imagem do kit, pago uma vez por dia (cache)", async () => {
  const dir = await tmp();
  try {
    const { kit } = await kit030(dir);
    const seen = [];
    const render = async ({ kit: testKit }) => { seen.push(await readFile(join(testKit, "src", "art", "Art.tsx"), "utf8")); return { ok: true }; };
    const cacheFile = join(dir, "cache.json");
    const first = await designerSmokeRender({ kit, dir: join(dir, "teste"), cacheFile, render, day: "2026-12-07" });
    const again = await designerSmokeRender({ kit, dir: join(dir, "teste"), cacheFile, render, day: "2026-12-07" });
    const tomorrow = await designerSmokeRender({ kit, dir: join(dir, "teste"), cacheFile, render, day: "2026-12-08" });
    assert.deepEqual([first.cached, again.cached, tomorrow.cached], [false, true, false]);
    assert.equal(seen.length, 2);
    assert.match(seen[0], /staticFile\("P1\.png"\)/);
    assert.match(seen[0], /staticFile\("logo-1\.png"\)\} data-protect="logo"/);
    assert.ok(!existsSync(join(dir, "teste")), "cópia descartada");
    assert.match(await readFile(join(kit, "src", "art", "Art.tsx"), "utf8"), /Ponto de partida vazio/, "o kit da peça não muda");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("guarda de ferramentas: as chamadas desperdiçadas da r1 são bloqueadas; o trabalho criativo passa", () => {
  const limits = DESIGNER_PROFILES.padrao;
  const at = (calls, renders = 0) => ({ limits, budget: { modelCalls: calls }, renders });
  // r1 chamada 1–2: Glob do src e do public (desligados no CLI) e leitura do texto.json/placeholder.
  for (const tool of ["Glob", "Grep", "LS"]) assert.ok(DESIGNER_DISALLOWED.split(",").includes(tool), tool);
  assert.match(guardDecision({ ...at(2), tool: "Read", kitRel: "src/texto.json" }), /já está no pedido/);
  assert.match(guardDecision({ ...at(2), tool: "Read", kitRel: "inventario.json" }), /já está no pedido/);
  // r1 chamada 17: checks.json (4,5 mil caracteres) — as medidas agora vêm na linha do render.
  assert.match(guardDecision({ ...at(17 - 10, 1), tool: "Read", kitRel: "out/checks.json" }), /linha do render/);
  assert.match(guardDecision({ ...at(3), tool: "Read", outRelPath: "out/checks.json" }), /linha do render/);
  assert.match(guardDecision({ ...at(2), tool: "Bash", input: { command: "ls -la public" } }), /Exploração bloqueada/);
  assert.match(guardDecision({ ...at(2), tool: "Bash", input: { command: "node -e \"console.log(require('./out/checks.json'))\"" } }), /Exploração bloqueada/);
  // Trabalho criativo: contato, ativo, escrever, renderizar, ver a prévia, preparar imagem.
  assert.equal(guardDecision({ ...at(1), tool: "Read", kitRel: "public/_contato.jpg" }), undefined);
  assert.equal(guardDecision({ ...at(1), tool: "Read", kitRel: "public/P1.png" }), undefined);
  assert.equal(guardDecision({ ...at(2), tool: "Write", kitRel: "src/art/Art.tsx" }), undefined);
  assert.equal(guardDecision({ ...at(2), tool: "Bash", input: { command: "node render.mjs" } }), undefined);
  assert.equal(guardDecision({ ...at(2), tool: "Read", kitRel: "out/previa.jpg" }), undefined);
  assert.equal(guardDecision({ ...at(2), tool: "Bash", input: { command: "node imagem.mjs '[{\"op\":\"cutout\"}]'" } }), undefined);
});

test("guarda de ferramentas: reserva de render (T2 gastou o teto sem render) e última chamada só para a resposta final", () => {
  const limits = DESIGNER_PROFILES.ajuste;
  const reserve = Math.ceil(limits.modelCalls * 0.4);
  // T2: chamadas lendo/explorando sem render → a partir da reserva só escrever e renderizar.
  assert.equal(guardDecision({ limits, budget: { modelCalls: reserve - 1 }, renders: 0, tool: "Read", kitRel: "public/P1.png" }), undefined);
  assert.match(guardDecision({ limits, budget: { modelCalls: reserve }, renders: 0, tool: "Read", kitRel: "public/P1.png" }), /Renderize agora/);
  assert.match(guardDecision({ limits, budget: { modelCalls: reserve }, renders: 0, tool: "Bash", input: { command: "node imagem.mjs '[]'" } }), /Renderize agora/);
  assert.equal(guardDecision({ limits, budget: { modelCalls: reserve }, renders: 0, tool: "Edit", kitRel: "src/art/Art.tsx" }), undefined);
  assert.equal(guardDecision({ limits, budget: { modelCalls: reserve }, renders: 0, tool: "Read", kitRel: "src/art/Art.tsx" }), undefined, "ler o próprio código para editar");
  assert.equal(guardDecision({ limits, budget: { modelCalls: reserve }, renders: 0, tool: "Bash", input: { command: "node render-local.mjs" } }), undefined);
  assert.equal(guardDecision({ limits, budget: { modelCalls: reserve }, renders: 1, tool: "Read", kitRel: "public/P1.png" }), undefined, "depois do 1º render, livre");
  // Última chamada: só a resposta final (antes a sessão era morta no limite e a resposta se perdia).
  assert.match(guardDecision({ limits, budget: { modelCalls: limits.modelCalls }, renders: 2, tool: "Edit", kitRel: "src/art/Art.tsx" }), /responda AGORA só com a resposta final/);
  assert.equal(guardDecision({ limits, budget: { modelCalls: limits.modelCalls }, renders: 2, tool: "StructuredOutput" }), undefined);
});

test("guarda de ferramentas como gancho: lê o orçamento que o executor grava e bloqueia com código 2", async () => {
  const dir = await tmp();
  try {
    const kit = join(dir, "kit"), out = join(kit, "out");
    await mkdir(join(kit, "src"), { recursive: true });
    await mkdir(out, { recursive: true });
    await writeFile(join(kit, "src", "texto.json"), "{}");
    await writeFile(join(out, "_orcamento.json"), JSON.stringify({ modelCalls: 2, limits: DESIGNER_PROFILES.padrao }));
    const hook = (input) => spawnSync(process.execPath, [DESIGNER_GUARD], { input: JSON.stringify({ session_id: "s", ...input }), cwd: kit, env: { ...process.env, VORIX_KIT_DIR: kit, VORIX_OUT_DIR: out, VORIX_READ_STATE: join(dir, "leituras.json") }, encoding: "utf8" });
    const blocked = hook({ tool_name: "Read", tool_input: { file_path: join(kit, "src", "texto.json") } });
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr, /já está no pedido/);
    assert.equal(hook({ tool_name: "Write", tool_input: { file_path: join(kit, "src", "art", "Art.tsx"), content: "x" } }).status, 0);
    await writeFile(join(out, "_orcamento.json"), JSON.stringify({ modelCalls: 7, limits: DESIGNER_PROFILES.padrao }));
    const reserve = hook({ tool_name: "Bash", tool_input: { command: "node imagem.mjs '[]'" } });
    assert.equal(reserve.status, 2);
    assert.match(reserve.stderr, /Renderize agora: 7 de 16 chamadas/);
    await writeFile(join(out, "_renders.json"), JSON.stringify({ count: 1, last: "x" }));
    assert.equal(hook({ tool_name: "Bash", tool_input: { command: "node imagem.mjs '[]'" } }).status, 0, "com render feito, livre");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("medidas compactas na linha do render: o designer não precisa abrir o checks.json", async () => {
  process.env.VORIX_ART_CHECKS_ONLY = "1";
  const { measures } = await import("../assets/art-kit/render-art.mjs");
  const probe = { texts: Array.from({ length: 30 }, (_, n) => ({ text: `Texto número ${n} com bastante conteúdo para cortar`, fontSize: 40 + n, box: { x: 60.4, y: 100 + n, w: 900, h: 80 } })), images: [{ src: "P1.png", box: { x: 0, y: 0, w: 540, h: 675 }, upscale: 1.35 }, { src: "logo-1.png", box: { x: 60, y: 60, w: 200, h: 80 }, upscale: 1 }] };
  const m = measures(probe);
  assert.equal(m.texts.length, 16, "teto de linhas");
  assert.equal(m.texts[0], "\"Texto número 0 com bastante \" 40px @60,100 900x80");
  assert.deepEqual(m.images, ["P1.png @0,0 540x675 ×1.35", "logo-1.png @60,60 200x80"]);
  assert.ok(JSON.stringify(m).length < 1500, "cabe numa linha curta (o checks.json da 030b tinha 4.568 caracteres)");
});

test("pedido ao designer: uma resposta por iteração (escrever + renderizar + olhar), sem mandar abrir texto.json; erro mecânico = pedido mínimo", () => {
  const pkgText = "CONTRATO: ".padEnd(6000, "x");
  const create = designerPrompt({ pkgText, budget: designerLimits({ inventory: { products: [1, 2, 3] }, env: {} }), contact: ["P1.png", "P2.png"] });
  assert.match(create, /1ª resposta: Read de \/kit\/public\/_contato\.jpg/);
  assert.match(create, /2ª resposta: Write do \/kit\/src\/art\/Art\.tsx COMPLETO \(o arquivo ainda não existe/);
  assert.match(create, /`node \/kit\/render\.mjs` \+ Read da prévia \(\/out\/previa\.jpg\)/);
  assert.match(create, /Cada rodada seguinte = UMA resposta: TODAS as mudanças/);
  assert.match(create, /Sem nenhum render até a chamada 7/);
  assert.doesNotMatch(create, /texto aprovado está em .*texto\.json/, "o texto está no pedido; abrir texto.json é desperdício");
  const fix = designerPrompt({ pkgText, mode: "melhoria", fixes: ["mais contraste"], budget: designerLimits({ mode: "melhoria", env: {} }) });
  assert.match(fix, /1ª resposta: Read de \/kit\/src\/art\/Art\.tsx e de \/kit\/public\/_anterior\.jpg/);
  // T1 (168 mil tokens para trocar um nome): agora o pedido mínimo, sem o pacote da peça.
  const mech = designerPrompt({ pkgText, mode: "mecanico", fixes: ["ARQUIVO src/art/Art.tsx:12: staticFile(\"logo-x.png\") — o arquivo não foi devolvido. CORRIJA: troque por logo-1.png"], files: ["logo-1.png", "P1.png"], previous: { concept: { name: "Fábrica", idea: "i", why_it_sells: "w" }, copy: { headline: "Não vista o comum", support: "", cta: "" } }, budget: designerLimits({ mode: "mecanico", env: {} }) });
  assert.ok(!mech.includes("CONTRATO"), "sem o pacote da peça");
  assert.ok(mech.length < 2500, `pedido mínimo (${mech.length} caracteres; o da T1 tinha 14.321)`);
  assert.match(mech, /Art\.tsx:12/);
  assert.match(mech, /"name":"Fábrica"/);
});

test("piloto: horário vago adiante (VORIX_SLOT_DATE) só com a marca indicada, de hoje até 7 dias, pela mesma chave do horário", async () => {
  const src = await readFile(new URL("../scripts/editorial/codex-social-schedule.mjs", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("function slotDateFor("), src.indexOf("const slot = `${slotDateFor("));
  const slotDateFor = new Function(`${body}; return slotDateFor;`)();
  assert.equal(slotDateFor(undefined, "2026-12-07", false), "2026-12-07", "sem a variável: hoje (piloto diário intacto)");
  assert.equal(slotDateFor("2026-12-11", "2026-12-07", true), "2026-12-11");
  assert.throws(() => slotDateFor("2026-12-11", "2026-12-07", false), /marca indicada/);
  assert.throws(() => slotDateFor("2026-12-06", "2026-12-07", true), /fora da janela/);
  assert.throws(() => slotDateFor("2026-12-15", "2026-12-07", true), /fora da janela/);
  assert.throws(() => slotDateFor("11/12/2026", "2026-12-07", true), /AAAA-MM-DD/);
  assert.match(src, /const slot = `\$\{slotDateFor\(process\.env\.VORIX_SLOT_DATE\?\.trim\(\), localTime\(\)\.slice\(0, 10\), Boolean\(workspace\)\)\}T\$\{hour\}:00`;/);
});

test("piloto: verificação prévia antes de qualquer sessão, sem nova tentativa quando barra; erro mecânico vira o pedido mínimo", async () => {
  const src = await readFile(new URL("../scripts/editorial/codex-social-schedule.mjs", import.meta.url), "utf8");
  const pre = src.indexOf("const pre = await designerPreflight({ kit, out, inventory, limits,");
  assert.ok(pre > 0 && pre < src.indexOf("const asked = await relay.ask({ step: `designer-r${round}`") && pre < src.indexOf("const session = await designerContainerSession("));
  assert.match(src, /if \(!pre\.ok\) throw new Error\(`PREFLIGHT: /);
  assert.match(src, /if \(\/\^\(Relay: \)\?\(COTA\|ORCAMENTO_IA\|PREFLIGHT\|IMPEDIMENTO\)\/\.test\(detail\) \|\| codexQuota\) break;/);
  assert.match(src, /mechanical \? "mecanico" : fixes\.length \? "correcao"/);
  const studio = await readFile(new URL("../scripts/editorial/design-studio.mjs", import.meta.url), "utf8");
  assert.match(studio, /await prepareWorkCopy\(\{ kit, work, limits \}\);[\s\S]{0,400}designerPreflight\(\{ kit, work, out: studioOut, limits \}\)/);
  assert.match(studio, /matcher: "\*", hooks: \[\{ type: "command", command: "node \/opt\/ganchos\/designer-guard\.mjs" \}\]/);
});
