// CHAMADA AO CODEX com CONSUMO REAL (lado do servidor, root) — mesma conta, modelo, sandbox só leitura e schema
// estrito do piloto. Lê <pasta>/prompt.txt, <pasta>/schema.json e <pasta>/imagens/*, roda `codex exec --json` como
// vorix-codex e imprime UMA linha JSON: { output, usage: { ms, inputTokens, cachedInputTokens, outputTokens, model } }.
// Os tokens vêm do evento `turn.completed` do próprio Codex (antes eram descartados pelo piloto). Pasta do job apagada.
// Uso: node codex-ask.mjs <pasta> [timeoutMs]
import { spawn } from "node:child_process";
import { chown, copyFile, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { parseCodexEvents } from "../editorial/codex-events.mjs";

const [dir, timeoutArg] = process.argv.slice(2);
if (!dir) throw new Error("uso: node codex-ask.mjs <pasta> [timeoutMs]");
const MODEL = "gpt-6.2-sol";
const agentHome = "/var/lib/vorix-codex";
const agent = ["-u", "vorix-codex", "--", "env", "-i", "PATH=/usr/local/bin:/usr/bin:/bin", `HOME=${agentHome}`, `CODEX_HOME=${agentHome}/.codex`, "/opt/vorix-editorial/tools/node_modules/.bin/codex"];

function run(program, args, stdin, timeout) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { stdio: ["pipe", "pipe", "pipe"] });
    const out = [], err = [];
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("tempo limite do Codex")); }, timeout);
    child.stdout.on("data", (b) => out.push(b));
    child.stderr.on("data", (b) => err.push(b));
    child.stdin.on("error", () => undefined);
    child.once("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(out).toString("utf8"));
      else reject(new Error(Buffer.concat(err).toString("utf8").trim().split("\n").slice(-6).join("\n") || `código ${code}`));
    });
    child.stdin.end(stdin);
  });
}

const user = (await readFile("/etc/passwd", "utf8")).split("\n").find((line) => line.startsWith("vorix-codex:"))?.split(":");
const jobDir = await mkdtemp(join(agentHome, "jobs", "stage-"));
try {
  await chown(jobDir, Number(user[2]), Number(user[3]));
  const prompt = await readFile(join(dir, "prompt.txt"), "utf8");
  const schemaFile = join(jobDir, "schema.json");
  await copyFile(join(dir, "schema.json"), schemaFile);
  // Skills selecionadas para ESTA chamada: ficam só na pasta do job (.agents/skills) — nada global muda.
  const { cp } = await import("node:fs/promises");
  await cp(join(dir, "skills"), join(jobDir, ".agents", "skills"), { recursive: true }).catch(() => undefined);
  await chown(join(jobDir, ".agents"), Number(user[2]), Number(user[3])).catch(() => undefined);
  const { execSync } = await import("node:child_process");
  try { execSync(`chown -R ${user[2]}:${user[3]} ${JSON.stringify(join(jobDir, ".agents"))}`); } catch {}
  const images = [];
  for (const name of (await readdir(join(dir, "imagens")).catch(() => [])).sort()) { const target = join(jobDir, name); await copyFile(join(dir, "imagens", name), target); images.push(target); }
  const started = Date.now();
  // VORIX_CODEX_LEAN=1: perfil enxuto (só JSON; sem ferramentas, sem leitura de skills) — ver codex-lean.mjs.
  const lean = process.env.VORIX_CODEX_LEAN === "1" ? await (await import("../editorial/codex-lean.mjs")).leanArgs(jobDir) : [];
  const events = await run("runuser", [...agent, "--ask-for-approval", "never", "exec", ...lean, ...(/^(minimal|low|medium|high|xhigh)$/.test(process.env.VORIX_CODEX_EFFORT ?? "") ? ["-c", `model_reasoning_effort="${process.env.VORIX_CODEX_EFFORT}"`] : []), "--model", MODEL, "--ephemeral", "--sandbox", "read-only", "--skip-git-repo-check",
    "--cd", jobDir, "--json", "--output-schema", schemaFile, ...images.flatMap((path) => ["--image", path]), "-"], lean.length ? prompt : `${prompt}\nNão gere imagens. Você pode LER arquivos em .agents/skills (cat/sed/ls); não execute nenhum outro comando.`, Number(timeoutArg ?? 600000));
  const parsed = parseCodexEvents(events);
  if (!parsed.text) throw new Error("Codex sem resposta");
  process.stdout.write(JSON.stringify({ output: JSON.parse(parsed.text), usage: { ms: Date.now() - started, model: MODEL, ...parsed.usage, skillReads: parsed.skillReads } }) + "\n");
} finally {
  await rm(jobDir, { recursive: true, force: true });
}
