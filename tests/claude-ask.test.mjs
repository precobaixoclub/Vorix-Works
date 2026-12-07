import assert from "node:assert/strict";
import test from "node:test";
import { claudeArgs, claudeOutput, claudePrompt, claudeUsage } from "../scripts/editorial/claude-ask.mjs";

const schema = { type: "object", properties: { a: { type: "string" } }, required: ["a"] };

test("claudeArgs: saída por schema, só leitura, sem comandos/escrita/rede/MCP/sessão", () => {
  const args = claudeArgs({ schema, maxTurns: 7 });
  assert.equal(args[0], "-p");
  assert.equal(args[args.indexOf("--json-schema") + 1], JSON.stringify(schema));
  assert.equal(args[args.indexOf("--allowedTools") + 1], "Read");
  for (const tool of ["Bash", "Edit", "Write", "WebFetch", "WebSearch"]) assert.ok(args[args.indexOf("--disallowedTools") + 1].split(",").includes(tool));
  for (const flag of ["--strict-mcp-config", "--no-session-persistence"]) assert.ok(args.includes(flag));
  assert.equal(args[args.indexOf("--permission-mode") + 1], "dontAsk");
  assert.equal(args[args.indexOf("--max-turns") + 1], "7");
  assert.ok(!args.includes("--model"));
  assert.deepEqual(claudeArgs({ schema, model: "opus" }).slice(-2), ["--model", "opus"]);
  // A instrução vai pelo stdin: nenhum argumento carrega o texto do pedido nem a credencial.
  assert.ok(!args.some((a) => /sk-ant-/.test(a)));
  assert.throws(() => claudeArgs({}), /schema/);
});

test("claudeArgs: contexto fixo enxuto por padrão — só as ferramentas usadas e prompt de sistema do papel; off volta ao padrão", () => {
  const args = claudeArgs({ schema });
  assert.equal(args[args.indexOf("--tools") + 1], "Read");
  assert.ok(args.includes("--disable-slash-commands"));
  assert.match(args[args.indexOf("--system-prompt") + 1], /formato estruturado pedido/);
  assert.equal(claudeArgs({ schema, research: true })[claudeArgs({ schema, research: true }).indexOf("--tools") + 1], "Read,WebSearch,WebFetch");
  assert.equal(claudeArgs({ schema, webDomains: ["exemplo.com.br"] })[claudeArgs({ schema, webDomains: ["exemplo.com.br"] }).indexOf("--tools") + 1], "Read,WebFetch");
  const full = claudeArgs({ schema, lean: false });
  for (const flag of ["--tools", "--system-prompt", "--disable-slash-commands"]) assert.ok(!full.includes(flag));
  // A trava de segurança continua igual nos dois modos.
  assert.equal(args[args.indexOf("--allowedTools") + 1], full[full.indexOf("--allowedTools") + 1]);
  assert.equal(args[args.indexOf("--disallowedTools") + 1], full[full.indexOf("--disallowedTools") + 1]);
});

test("claudePrompt: imagens viram arquivos a abrir com a leitura; sem imagens, sem lista", () => {
  const withImages = claudePrompt("Avalie.", ["entrada/imagem-1.jpg", "entrada/imagem-2.png"]);
  assert.match(withImages, /^Avalie\./);
  assert.match(withImages, /- entrada\/imagem-1\.jpg\n- entrada\/imagem-2\.png/);
  assert.match(withImages, /não execute comandos/i);
  assert.doesNotMatch(claudePrompt("Avalie."), /IMAGENS ANEXAS/);
});

test("claudeOutput: usa structured_output; erro explícito em falha, limite e resposta vazia", () => {
  const ok = JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "{\"a\":\"x\"}", structured_output: { a: "y" } });
  assert.deepEqual(claudeOutput(`aviso\n${ok}\n`).output, { a: "y" });
  const onlyText = JSON.stringify({ subtype: "success", is_error: false, result: "{\"a\":\"z\"}" });
  assert.deepEqual(claudeOutput(onlyText).output, { a: "z" });
  assert.throws(() => claudeOutput(JSON.stringify({ subtype: "error_max_turns", is_error: true, result: "" })), /error_max_turns/);
  assert.throws(() => claudeOutput(JSON.stringify({ subtype: "success", is_error: true, result: "Claude AI usage limit reached" })), /usage limit/);
  assert.throws(() => claudeOutput(JSON.stringify({ subtype: "success", is_error: false, result: "texto solto" })), /objeto pedido/);
  assert.throws(() => claudeOutput("não é json"), /sem resposta JSON/);
});

test("claudeUsage: mesmo formato do Codex (entrada inclui cache; cached = leitura do cache)", () => {
  const usage = claudeUsage({ usage: { input_tokens: 10, cache_creation_input_tokens: 1000, cache_read_input_tokens: 5000, output_tokens: 300 }, modelUsage: { "claude-sonnet-5-5": {} } }, 1234);
  assert.deepEqual(usage, { ms: 1234, model: "claude-sonnet-5-5", inputTokens: 6010, cachedInputTokens: 5000, outputTokens: 300 });
  assert.equal(claudeUsage({}, 1).model, "claude");
});

test("Claude lê o site AO VIVO só nos domínios da marca: WebFetch restrito, pesquisa aberta negada", async () => {
  const { claudeArgs } = await import("../scripts/editorial/claude-ask.mjs");
  const schema = { type: "object" };
  const args = claudeArgs({ schema, webDomains: ["precobaixoclub.com.br", "evil com"] });
  const allowed = args[args.indexOf("--allowedTools") + 1];
  const denied = args[args.indexOf("--disallowedTools") + 1];
  assert.equal(allowed, "Read,WebFetch(domain:precobaixoclub.com.br)", "domínio inválido é descartado");
  assert.match(denied, /WebSearch/);
  assert.doesNotMatch(denied, /WebFetch/);
  const sem = claudeArgs({ schema });
  assert.equal(sem[sem.indexOf("--allowedTools") + 1], "Read");
  assert.match(sem[sem.indexOf("--disallowedTools") + 1], /WebFetch/, "sem domínio da marca, nada de web");
});

test("pesquisa: libera WebSearch e WebFetch em qualquer site, mas nunca Bash/Edit/Write", async () => {
  const { claudeArgs } = await import("../scripts/editorial/claude-ask.mjs");
  const args = claudeArgs({ schema: { type: "object" }, research: true });
  const allowed = args[args.indexOf("--allowedTools") + 1], denied = args[args.indexOf("--disallowedTools") + 1];
  assert.equal(allowed, "Read,WebSearch,WebFetch");
  assert.ok(!/WebSearch|WebFetch/.test(denied) && /Bash/.test(denied) && /Write/.test(denied));
  const plain = claudeArgs({ schema: { type: "object" } });
  assert.match(plain[plain.indexOf("--disallowedTools") + 1], /WebSearch/);
});

test("pesquisa do PBC começa pelas fontes de dado real do próprio site (API pública e histórico)", async () => {
  const { brandDataSources } = await import("../scripts/editorial/editorial-research.mjs");
  assert.match(brandDataSources({ site: "https://www.precobaixoclub.com.br" }), /api\/public\/products.*priceHistoryData/s);
  assert.equal(brandDataSources({ site: "https://vorixworks.com" }), undefined);
});
