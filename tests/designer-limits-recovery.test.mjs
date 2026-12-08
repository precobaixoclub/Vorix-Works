import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { adoptReturn, createDesignerMonitor, designerLimits, DESIGNER_PROFILES, keepRejectedImages, missingReferences, prepareDesignKit, DESIGNER_GUARD, referenceProblems, renderErrorDetail, repairLogoReferences, returnIssues, sansMarginName, staticReferences } from "../scripts/editorial/design-studio.mjs";

// 07/12/2026 — retomada da prova CMKV-030b: reparo determinístico do logo recusado, mensagens exatas, limites efetivos do
// designer controlados pelo executor (chamadas, operações, renders, tempo, tokens), guarda do render e leitura única.

const tmp = () => mkdtemp(join(tmpdir(), "dl-"));
const logoPng = (pad = 0, color = "#112233") => sharp({ create: { width: 60, height: 24, channels: 4, background: color } }).png().toBuffer()
  .then((inner) => (pad ? sharp({ create: { width: 60 + pad * 2, height: 24 + pad * 2, channels: 4, background: "#00000000" } }).composite([{ input: inner, left: pad, top: pad }]).png().toBuffer() : inner));
const ART = (name) => `import React from "react";\nimport { Img, staticFile } from "remotion";\nexport const Art = () => <Img src={staticFile("${name}")} data-protect="logo" />;\n`;
// Comparação de verdade (mesma conta do imgtool "compare": grade 96×96 sobre cinza, diferença média 0–1).
const compareFiles = async (a, b) => {
  const [ma, mb] = [await sharp(a).metadata(), await sharp(b).metadata()];
  const grid = (p) => sharp(p).resize(96, 96, { fit: "fill" }).flatten({ background: "#808080" }).removeAlpha().raw().toBuffer();
  const [pa, pb] = [await grid(a), await grid(b)];
  let sum = 0; for (let i = 0; i < pa.length; i += 1) sum += Math.abs(pa[i] - pb[i]);
  // Mesmo formato do imgtool: `file` = a imagem comparada (o reparo não pode confundir com o logo do motor — tentativa 1
  // da retomada CMKV-030b trocou a referência pelo caminho da imagem recusada).
  return { file: a, a: { w: ma.width, h: ma.height }, b: { w: mb.width, h: mb.height }, sameSize: ma.width === mb.width && ma.height === mb.height, diff: Math.round((sum / pa.length / 255) * 10000) / 10000 };
};

async function kitWithLogo(dir) {
  const kit = join(dir, "kit");
  const logo = (await logoPng(8)).toString("base64");
  const inventory = await prepareDesignKit({ kit, brandName: "Marca", logos: [{ data: logo, variant: "PRIMARY", backgrounds: [] }], copy: { headline: "Título", support: "", cta: "" } });
  // O que o piloto faz no preparo: a versão sem margem do motor (trim do oficial).
  await sharp(join(kit, "public", "logo-1.png")).trim({ threshold: 10 }).png().toFile(join(kit, "public", sansMarginName("logo-1.png")));
  inventory.logos.push({ file: sansMarginName("logo-1.png"), variant: "PRIMARY", backgrounds: [], derived: true, trimmedFrom: "logo-1.png" });
  await writeFile(join(kit, "inventario.json"), JSON.stringify(inventory));
  return { kit, inventory };
}

test("reparo determinístico: o logo que o designer recortou vira o arquivo do motor, sem IA; imagem diferente não é reparada", async () => {
  const dir = await tmp();
  try {
    const { kit, inventory } = await kitWithLogo(dir);
    const from = join(dir, "retorno"), recusados = join(dir, "recusados");
    await mkdir(join(from, "src", "art"), { recursive: true });
    await mkdir(join(from, "public"), { recursive: true });
    await writeFile(join(from, "src", "art", "Art.tsx"), ART("logo-neg-trim.png"));
    // O recorte do designer = o mesmo logo sem a margem (como na prova CMKV-030b).
    await sharp(join(kit, "public", "logo-1.png")).trim({ threshold: 10 }).png().toFile(join(from, "public", "logo-neg-trim.png"));
    const adoption = await adoptReturn(from, kit);
    assert.deepEqual(adoption.rejected.map((item) => item.file), ["public/logo-neg-trim.png"]);
    assert.deepEqual(await keepRejectedImages(from, adoption.rejected, recusados), ["logo-neg-trim.png"]);
    assert.ok(!existsSync(join(kit, "public", "logo-neg-trim.png")), "o arquivo recusado nunca entra no kit");
    const missing = await missingReferences(kit);
    assert.deepEqual(missing, ["logo-neg-trim.png"]);
    let calls = 0;
    const compare = async (pairs) => { calls += 1; return Promise.all(pairs.map((pair) => compareFiles(join(recusados, pair.a), join(kit, "public", pair.b)))); };
    const repair = await repairLogoReferences({ kit, missing, inventory, rejectedDir: recusados, compare });
    assert.equal(calls, 1, "uma comparação em lote (um contêiner)");
    assert.deepEqual(repair.repaired.map((item) => [item.from, item.to, item.diff]), [["logo-neg-trim.png", "logo-1-sem-margem.png", 0]]);
    assert.deepEqual(repair.repaired[0].files, ["src/art/Art.tsx"]);
    assert.match(await readFile(join(kit, "src", "art", "Art.tsx"), "utf8"), /staticFile\("logo-1-sem-margem\.png"\)/);
    assert.deepEqual(await missingReferences(kit), [], "depois do reparo o render do piloto encontra o arquivo");
    // Logo recolorido (outra imagem): NÃO é reparado — volta ao designer com a mensagem exata.
    await writeFile(join(kit, "src", "art", "Art.tsx"), ART("logo-vermelho.png"));
    await writeFile(join(recusados, "logo-vermelho.png"), await logoPng(0, "#ff0000"));
    const other = await repairLogoReferences({ kit, missing: ["logo-vermelho.png"], inventory, rejectedDir: recusados, compare });
    assert.equal(other.repaired.length, 0);
    assert.match(other.unresolved[0].reason, /não é idêntico a nenhum logo do motor/);
    const [message] = await referenceProblems(kit, ["logo-vermelho.png"], [{ file: "public/logo-vermelho.png", reason: "derivado do logo" }], inventory);
    assert.match(message, /^ARQUIVO src\/art\/Art\.tsx:3: staticFile\("logo-vermelho\.png"\) — recusado na adoção: derivado do logo\. CORRIJA: troque por um logo do motor \(logo-1\.png, logo-1-sem-margem\.png\)/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("validação final do retorno sem adotar: código recusado e referência a imagem recusada/ausente", async () => {
  const dir = await tmp();
  try {
    const { kit } = await kitWithLogo(dir);
    const work = join(dir, "work");
    await mkdir(join(work, "src", "art"), { recursive: true });
    await mkdir(join(work, "public"), { recursive: true });
    await writeFile(join(work, "src", "art", "Art.tsx"), `${ART("logo-x.png")}export const B = () => <img src={staticFile("sumiu.png")} />;\n`);
    await writeFile(join(work, "public", "logo-x.png"), await logoPng());
    const { issues } = await returnIssues(work, kit);
    assert.deepEqual(issues, ["src/art/Art.tsx:3 usa public/logo-x.png, recusado", "src/art/Art.tsx:4 usa public/sumiu.png, ausente"]);
    assert.ok(!existsSync(join(kit, "src", "art", "Art.tsx")) || !(await readFile(join(kit, "src", "art", "Art.tsx"), "utf8")).includes("logo-x"), "dryRun não escreve no kit");
    assert.deepEqual((await staticReferences(work)).map((ref) => `${ref.file}:${ref.line}:${ref.name}`), ["src/art/Art.tsx:3:logo-x.png", "src/art/Art.tsx:4:sumiu.png"]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("falha do render: a imagem que deu 404 vem antes da pilha do Remotion", () => {
  const text = `${"x".repeat(900)} Error loading image with src: http://localhost:3000/public/logo-neg-trim.png ... see the failed request and its HTTP status code above (404). Pass onError to handle the failure. at cancelRenderInternal`;
  assert.match(renderErrorDetail(text), /^imagem public\/logo-neg-trim\.png não carregou \(HTTP 404\)/);
  assert.equal(renderErrorDetail("erro qualquer"), "erro qualquer");
});

test("limites do designer: perfil pela complexidade da pauta e pelo modo; ajuste fino por variável", () => {
  assert.equal(designerLimits({ inventory: { products: [1, 2, 3] }, env: {} }).profile, "padrao");
  assert.equal(designerLimits({ inventory: { captures: [1] }, env: {} }).profile, "simples");
  assert.equal(designerLimits({ inventory: { products: [1], generated: [1] }, env: {} }).profile, "complexa");
  assert.equal(designerLimits({ inventory: { products: [1, 2, 3] }, mode: "melhoria", env: {} }).profile, "ajuste");
  assert.equal(designerLimits({ inventory: { products: [1, 2, 3] }, mode: "correcao", env: {} }).profile, "ajuste");
  assert.equal(designerLimits({ inventory: { products: [1, 2, 3] }, mode: "refacao", env: {} }).profile, "padrao");
  const tuned = designerLimits({ inventory: {}, env: { VORIX_DESIGNER_PROFILE: "complexa", VORIX_DESIGNER_LIMITS: '{"renders":3,"minutes":"x"}' } });
  assert.deepEqual([tuned.profile, tuned.renders, tuned.minutes], ["complexa", 3, DESIGNER_PROFILES.complexa.minutes]);
  // Coerência: o teto de tokens nunca corta antes do de chamadas (retomada CMKV-030b: 350 mil para 12 chamadas parou a
  // melhoria sem nenhum render; a sessão real somou 378 mil em 12 chamadas).
  for (const [name, profile] of Object.entries(DESIGNER_PROFILES)) assert.ok(profile.inputTokens >= profile.modelCalls * 45_000, name);
  assert.equal(designerLimits({ inventory: {}, env: { VORIX_DESIGNER_LIMITS: '{"modelCalls":40,"inputTokens":100000}' } }).inputTokens, 40 * 45_000, "ajuste fino incoerente é corrigido");
  // 07/12 (eficiência): a r1 da CMKV-030b usou 24 chamadas, 11 delas úteis (escrever, renderizar, olhar, ajustar, responder);
  // no fluxo de uma resposta por iteração a criação cabe em 6–10 — o perfil padrão tem folga sobre as úteis, não sobre o desperdício.
  const p = DESIGNER_PROFILES.padrao;
  assert.ok(p.modelCalls >= 11 && p.modelCalls < 24 && p.renders >= 4);
  assert.equal(designerLimits({ inventory: { products: [1, 2, 3] }, mode: "mecanico", env: {} }).profile, "mecanico");
  assert.ok(DESIGNER_PROFILES.mecanico.modelCalls <= 4 && DESIGNER_PROFILES.mecanico.renders === 1);
});

test("monitor do executor: chamadas (ids distintos), operações, renders, tokens somados, tempo; para UMA vez no limite", () => {
  let clock = 0;
  const hits = [];
  const monitor = createDesignerMonitor({ profile: "t", modelCalls: 3, toolOps: 4, renders: 1, minutes: 5, inputTokens: 100_000 }, { onLimit: (hit) => hits.push(hit), now: () => clock });
  const msg = (id, tools, usage = { input_tokens: 10, cache_read_input_tokens: 1000 }) => JSON.stringify({ type: "assistant", message: { id, usage, content: tools.map(([name, command], index) => ({ type: "tool_use", id: `${id}-${index}`, name, input: { command } })) } });
  const lines = [msg("a", [["Read"]]), msg("a", [["Read"]]), msg("b", [["Edit"], ["Bash", "node /kit/render.mjs"]]), JSON.stringify({ type: "system", subtype: "thinking_tokens" })];
  const text = `${lines.join("\n")}\n`;
  monitor.feed(text.slice(0, 50));
  monitor.feed(text.slice(50));
  let status = monitor.status();
  assert.deepEqual([status.modelCalls, status.toolOps, status.renders, status.inputTokens], [2, 3, 1, 2020], "a mesma tool_use repetida no stream conta uma vez");
  assert.deepEqual(status.usage, { newInput: 20, cacheWrite: 0, cacheRead: 2000, output: 0 }, "cache lido separado da entrada nova");
  assert.equal(hits.length, 0);
  monitor.line(msg("c", [["StructuredOutput"]]));
  assert.equal(monitor.status().toolOps, 3, "a resposta final não é operação de ferramenta");
  monitor.line(msg("d", [["Bash", "node render-local.mjs"]]));
  assert.deepEqual(hits, [{ kind: "modelCalls", value: 4, limit: 3 }]);
  monitor.line(msg("e", [["Read"], ["Read"]]));
  assert.equal(hits.length, 1, "para uma vez só");
  status = monitor.status();
  assert.match(status.text, /chamadas 5\/3 · operações 6\/4 · renders 2\/1/);
  const timed = createDesignerMonitor({ profile: "t", modelCalls: 0, toolOps: 0, renders: 0, minutes: 1, inputTokens: 0 }, { onLimit: (hit) => hits.push(hit), now: () => clock });
  clock = 61_000;
  timed.tick();
  assert.deepEqual(hits.at(-1), { kind: "minutes", value: 1, limit: 1 });
});

test("guarda do render do designer: render repetido não conta, limite de renders, versão válida guardada", async () => {
  const dir = await tmp();
  try {
    const { kit } = await kitWithLogo(dir);
    const out = join(dir, "out");
    await writeFile(join(kit, "src", "art", "Art.tsx"), ART("logo-1-sem-margem.png"));
    await writeFile(join(kit, "public", "recorte-P1.png"), await logoPng());
    // Medição simulada: render-art que só responde (o render real roda no contêiner).
    await writeFile(join(kit, "render-art.mjs"), `console.log("medindo");\nconsole.log(JSON.stringify({ ok: true, problems: process.env.PROBLEMAS ? [process.env.PROBLEMAS] : [] }));\n`);
    await writeFile(join(kit, "_limites.json"), JSON.stringify({ renders: 2 }));
    await mkdir(out, { recursive: true });
    await writeFile(join(out, "_orcamento.json"), JSON.stringify({ text: "orçamento (padrao): chamadas 3/28" }));
    const render = (extra = {}) => JSON.parse(execFileSync(process.execPath, [join(kit, "render.mjs")], { encoding: "utf8", env: { ...process.env, VORIX_KIT_DIR: kit, VORIX_OUT_DIR: out, ...extra } }).trim().split("\n").at(-1));
    const first = render({ PROBLEMAS: "texto cortado" });
    assert.deepEqual([first.ok, first.render, first.budget, first.preserved], [true, "1 de 2", "orçamento (padrao): chamadas 3/28", undefined], "com problems não vira versão válida");
    const again = render();
    assert.match(again.error, /nada mudou desde o último render/);
    await writeFile(join(kit, "src", "art", "Art.tsx"), `${ART("logo-1-sem-margem.png")}// ajuste\n`);
    const second = render();
    assert.deepEqual([second.render, second.preserved], ["2 de 2", "versão válida guardada (render 2)"]);
    assert.ok(existsSync(join(out, "valida", "src", "art", "Art.tsx")) && existsSync(join(out, "valida", "public", "recorte-P1.png")));
    assert.ok(!existsSync(join(out, "valida", "public", "logo-1.png")), "ativo oficial não vai para a versão guardada");
    await writeFile(join(kit, "src", "art", "Art.tsx"), `${ART("logo-1-sem-margem.png")}// mais um\n`);
    assert.match(render().error, /limite de 2 renders desta sessão atingido/);
    // Criação sem o Art.tsx escrito: recusa com o que fazer, sem contar render.
    await rm(join(kit, "src", "art", "Art.tsx"));
    assert.match(render().error, /src\/art\/Art\.tsx ainda não existe/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("leitura única: reler arquivo inalterado é bloqueado com o motivo; depois de mudar, pode", async () => {
  const dir = await tmp();
  try {
    const file = join(dir, "previa.jpg");
    await writeFile(file, "a");
    const env = { ...process.env, VORIX_READ_STATE: join(dir, "estado.json"), VORIX_KIT_DIR: dir, VORIX_OUT_DIR: join(dir, "out") };
    const hook = (input) => spawnSync(process.execPath, [DESIGNER_GUARD], { input: JSON.stringify(input), env, encoding: "utf8" });
    const read = { session_id: "s1", tool_name: "Read", tool_input: { file_path: file } };
    assert.equal(hook(read).status, 0);
    const blocked = hook(read);
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr, /Leitura bloqueada: você já leu .*previa\.jpg e ele não mudou/);
    assert.equal(hook({ ...read, tool_input: { file_path: file, offset: 10 } }).status, 0, "outro trecho do arquivo é outra leitura");
    await new Promise((resolve) => setTimeout(resolve, 30));
    await writeFile(file, "bb");
    assert.equal(hook(read).status, 0, "arquivo mudou (novo render): pode ler de novo");
    assert.equal(hook({ ...read, tool_name: "Edit" }).status, 0, "editar não é leitura");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("imgtool compare: o recorte do designer e o trim do motor são o mesmo logo (diferença 0); outro logo não", async () => {
  const dir = await tmp();
  try {
    await mkdir(join(dir, "kit", "public"), { recursive: true });
    await writeFile(join(dir, "kit", "public", "logo-1.png"), await logoPng(8));
    await writeFile(join(dir, "ops1.json"), JSON.stringify([{ op: "trim", in: "kit/public/logo-1.png", out: "kit/public/logo-1-sem-margem.png" }]));
    const tool = new URL("../scripts/editorial/art-studio/imgtool.mjs", import.meta.url);
    const env = { ...process.env, IMGTOOL_BASE: dir, IMGTOOL_SHARP_FROM: new URL("../package.json", import.meta.url).pathname.replace(/^\/(\w:)/, "$1") };
    const run = (file) => JSON.parse(execFileSync(process.execPath, [tool.pathname.replace(/^\/(\w:)/, "$1"), file], { env, encoding: "utf8" }).trim().split("\n").at(-1));
    assert.equal(run(join(dir, "ops1.json")).ok, true);
    await sharp(join(dir, "kit", "public", "logo-1.png")).trim({ threshold: 10 }).png().toFile(join(dir, "recorte.png"));
    await writeFile(join(dir, "outro.png"), await logoPng(0, "#ff0000"));
    await writeFile(join(dir, "ops2.json"), JSON.stringify([{ op: "compare", a: "recorte.png", b: "kit/public/logo-1-sem-margem.png" }, { op: "compare", a: "outro.png", b: "kit/public/logo-1-sem-margem.png" }, { op: "compare", a: "recorte.png", b: "kit/public/logo-1.png" }]));
    const [same, other, padded] = run(join(dir, "ops2.json")).results;
    assert.deepEqual([same.sameSize, same.diff], [true, 0]);
    assert.ok(other.diff > 0.1);
    assert.equal(padded.sameSize, false, "o oficial com margem tem outro tamanho");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("piloto: logo sem margem derivado no preparo, reparo determinístico ANTES da falha e limites passados às sessões", async () => {
  const src = await readFile(new URL("../scripts/editorial/codex-social-schedule.mjs", import.meta.url), "utf8");
  const prep = src.indexOf("op: \"trim\", in: `kit/public/${item.file}`, out: `kit/public/${sansMarginName(item.file)}`");
  const snapshot = src.indexOf("const protectedKit = await snapshotProtected(kit);");
  assert.ok(prep > 0 && prep < snapshot, "derivação antes da fotografia dos ativos protegidos");
  const repair = src.indexOf("await repairLogoReferences({ kit, missing, inventory");
  const fail = src.indexOf("throw new Error(`MECANICO: ${(await referenceProblems(");
  const render = src.indexOf("const render = await renderDesignKit(");
  assert.ok(repair > 0 && repair < fail && fail < render, "reparo → falha exata → render");
  assert.match(src, /const limits = designerLimits\(\{ inventory, mode \}\);/);
  assert.match(src, /relay\.ask\(\{ step: `designer-r\$\{round\}`, role: "creative", kind: "design", prompt, schema: designerSchema, attach: kit, limits \}\)/);
  assert.match(src, /designerContainerSession\(\{ agent: agentName, kit, out, prompt, limits,/);
  assert.match(src, /fixes = \[\/\^MECANICO: \/\.test\(detail\)/);
});

test("filtro de saída do estúdio do GPT (implantado em studio/): só HTTPS 443 para OpenAI/ChatGPT; script recria a partir de /opt", async () => {
  const { allowedTarget } = await import("../scripts/editorial/studio/egress-openai.mjs");
  for (const ok of ["api.openai.com:443", "chatgpt.com:443", "cdn.oaistatic.com:443", "files.oaiusercontent.com:443"]) assert.equal(allowedTarget(ok), true, ok);
  for (const bad of ["api.openai.com:80", "api.anthropic.com:443", "openai.com.evil.io:443", "evil-openai.com:443", "169.254.169.254:443", ""]) assert.equal(allowedTarget(bad), false, bad);
  const script = await readFile(new URL("../scripts/editorial/studio/gpt-proxy.sh", import.meta.url), "utf8");
  assert.match(script, /FILE=\/opt\/vorix-editorial\/studio\/egress-openai\.mjs/);
  assert.ok(script.includes('-v "$FILE:/proxy/egress-openai.mjs:ro"'), "monta só o arquivo implantado");
  for (const flag of ["--restart unless-stopped", "--read-only", "--user 1000:1000", "--cap-drop ALL", "--security-opt no-new-privileges", "--pids-limit 256"]) assert.ok(script.includes(flag), flag);
  assert.match(script, /não é interna — recuse/);
});

// 07/12/2026, PBC-NOVO-2026-023 r2: render vazio + render recusado ("nada mudou") + 1 render real = sessão de melhoria
// encerrada "no limite de 2 renders" — a guarda dizia "não contou", o monitor do executor contava.
test("render sem resultado vira falha de infraestrutura explícita e não gasta render; o monitor devolve o que não contou", async () => {
  const dir = await tmp();
  try {
    const { kit } = await kitWithLogo(dir);
    const out = join(dir, "out");
    await writeFile(join(kit, "src", "art", "Art.tsx"), ART("logo-1-sem-margem.png"));
    await writeFile(join(kit, "render-art.mjs"), `if (process.env.VAZIO) console.log("{}"); else console.log(JSON.stringify({ ok: true, problems: [] }));\n`);
    await writeFile(join(kit, "_limites.json"), JSON.stringify({ renders: 2 }));
    await mkdir(out, { recursive: true });
    const render = (extra = {}) => JSON.parse(execFileSync(process.execPath, [join(kit, "render.mjs")], { encoding: "utf8", env: { ...process.env, VORIX_KIT_DIR: kit, VORIX_OUT_DIR: out, ...extra } }).trim().split("\n").at(-1));
    const empty = render({ VAZIO: "1" });
    assert.equal(empty.ok, false);
    assert.equal(empty.kind, "infra");
    assert.match(empty.error, /o render não devolveu resultado \(falha de infraestrutura, não do seu código\).*rode o mesmo render de novo, sem mudar nada \(este pedido não contou como render\)/);
    const retry = render();
    assert.deepEqual([retry.ok, retry.render], [true, "1 de 2"], "o mesmo código renderiza de novo (sem 'nada mudou') e conta como o 1º render");

    const hits = [];
    const monitor = createDesignerMonitor({ profile: "t", modelCalls: 9, toolOps: 20, renders: 2, minutes: 5, inputTokens: 0 }, { onLimit: (hit) => hits.push(hit) });
    const call = (id) => JSON.stringify({ type: "assistant", message: { id, usage: {}, content: [{ type: "tool_use", id: `${id}-r`, name: "Bash", input: { command: "node render-local.mjs" } }] } });
    const result = (id, text) => JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: `${id}-r`, content: text }] } });
    monitor.line(call("a")); monitor.line(result("a", JSON.stringify(empty)));
    monitor.line(call("b")); monitor.line(result("b", '{"ok":false,"kind":"budget","error":"nada mudou desde o último render — mude o código ou as imagens antes de renderizar (este pedido não contou como render)"}'));
    monitor.line(call("c")); monitor.line(result("c", '{"ok":true,"problems":[],"render":"1 de 2"}'));
    assert.equal(monitor.status().renders, 1, "só o render de verdade conta");
    monitor.line(call("d")); monitor.line(result("d", '{"ok":true,"problems":[],"render":"2 de 2"}'));
    assert.deepEqual(hits, [], "2 renders reais dentro do limite de 2: a sessão segue até a resposta final");
    // 07/12/2026 (refação RAA-049 T1 r2): o 3º pedido fica com a guarda (recusa com "finalize agora" e devolve ao
    // orçamento) — antes o executor matava a sessão nele e ela morria sem resposta final.
    monitor.line(call("e"));
    assert.deepEqual(hits, [], "o 3º pedido é recusado pela guarda, não pelo executor");
    monitor.line(result("e", '{"ok":false,"kind":"budget","error":"limite de 2 renders desta sessão atingido — finalize agora com a resposta final; a última versão sem problemas está preservada (este pedido não contou como render)"}'));
    assert.equal(monitor.status().renders, 2);
    monitor.line(call("f")); monitor.line(call("g"));
    assert.deepEqual(hits, [{ kind: "renders", value: 4, limit: 2 }], "guarda ignorada de novo: o executor encerra");
  } finally { await rm(dir, { recursive: true, force: true }); }
});
