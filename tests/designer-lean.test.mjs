import test from "node:test";
import assert from "node:assert/strict";
import { designerLeanArgs, designerLeanMode, LEAN_SYSTEM_PROMPT, LEAN_TOOLS, withDesignerLean } from "../scripts/editorial/designer-lean.mjs";

const BASE = ["run", "--rm", "zuno-video-worker:latest", "-p", "--settings", "{\"hooks\":{}}", "--disallowedTools", "WebSearch", "--model", "claude-opus-5-5"];

test("perfil enxuto do designer: desligado por padrão (argumentos idênticos)", () => {
  assert.equal(designerLeanMode({}), undefined);
  assert.equal(designerLeanMode({ VORIX_DESIGNER_LEAN: "off" }), undefined);
  assert.equal(withDesignerLean(BASE, {}), BASE);
  assert.deepEqual(designerLeanArgs(undefined), []);
});

test("perfil enxuto 'ferramentas' (on): só Read/Write/Edit/Bash, sem comandos e skills, instrução padrão mantida", () => {
  assert.equal(designerLeanMode({ VORIX_DESIGNER_LEAN: "on" }), "ferramentas");
  const args = withDesignerLean(BASE, { VORIX_DESIGNER_LEAN: "on" });
  assert.deepEqual(args.slice(0, BASE.length), BASE, "os argumentos atuais ficam iguais (guarda, schema, modelo)");
  assert.deepEqual(args.slice(BASE.length), ["--tools", "Read,Write,Edit,Bash", "--disable-slash-commands"]);
  assert.ok(!args.includes("--system-prompt"));
  assert.deepEqual(LEAN_TOOLS, ["Read", "Write", "Edit", "Bash"], "criar, renderizar e ver a prévia continuam possíveis");
});

test("perfil enxuto 'completo': também troca a instrução de sistema pela do designer publicitário", () => {
  const args = withDesignerLean(BASE, { VORIX_DESIGNER_LEAN: "completo" });
  const at = args.indexOf("--system-prompt");
  assert.ok(at > 0);
  assert.equal(args[at + 1], LEAN_SYSTEM_PROMPT);
  assert.match(LEAN_SYSTEM_PROMPT, /Read \(arquivos de texto e IMAGENS/);
  assert.match(LEAN_SYSTEM_PROMPT, /Bash \(somente o comando de render/);
  assert.match(LEAN_SYSTEM_PROMPT, /sem tentar contornar/);
  assert.ok(LEAN_SYSTEM_PROMPT.length < 1500, "instrução curta");
});

test("perfil enxuto nunca desliga a guarda: recusa --bare e exige o --settings dos hooks", () => {
  assert.throws(() => withDesignerLean([...BASE, "--bare"], { VORIX_DESIGNER_LEAN: "on" }), /--bare desligaria a guarda/);
  assert.throws(() => withDesignerLean(["run", "-p"], { VORIX_DESIGNER_LEAN: "on" }), /sem --settings/);
  assert.ok(!designerLeanArgs("completo").includes("--bare"));
});
