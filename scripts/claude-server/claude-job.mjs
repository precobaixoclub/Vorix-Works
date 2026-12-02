// EXECUTOR DE TAREFAS DO CLAUDE no servidor do Vorix (roda como root; o Claude roda como o usuário isolado vorix-claude).
// Recebe uma instrução + materiais, cria uma pasta de trabalho isolada, executa o Claude Code em modo não interativo
// (só ferramentas autorizadas, sandbox obrigatória, sem rede para comandos, sem MCP, sem sessão persistida), acompanha
// o tempo, e devolve o resultado, os arquivos produzidos e os erros em JSON (stdout + resultado.json na pasta da tarefa).
// Totalmente separado do Codex: outro usuário, outra pasta, outra configuração, outra credencial.
//
// Uso: node claude-job.mjs <tarefa.json>
// tarefa.json: { "id"?: "nome", "instrucao": "...", "materiais"?: ["/caminho/arquivo", ...], "ferramentas"?: ["Read","Write","Edit","Bash(ls *)"],
//               "maxTurns"?: 20, "timeoutMs"?: 600000, "modelo"?: "sonnet|opus|..." }
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { appendFile, chown, copyFile, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, join, relative } from "node:path";

const HOME = "/var/lib/vorix-claude";
const BIN = "/opt/vorix-claude/tools/node_modules/.bin/claude";
const SETTINGS = "/opt/vorix-claude/settings.json";
const TOKEN = "/etc/vorix-claude/oauth-token";
const LOG = "/var/log/vorix-claude/tarefas.log";
const PADRAO = ["Read", "Write", "Edit", "Glob", "Grep", "Bash(ls *)", "Bash(wc *)", "Bash(sha256sum *)"];

const spec = JSON.parse(await readFile(process.argv[2], "utf8"));
const id = String(spec.id ?? `t-${new Date().toISOString().replace(/[-:T.Z]/g, "").slice(0, 14)}-${randomBytes(3).toString("hex")}`).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 60);
const dir = join(HOME, "jobs", id);
const [uid, gid] = await idsOf("vorix-claude");
const t0 = Date.now();
const saida = { id, pasta: dir, inicio: new Date().toISOString() };
try {
  await mkdir(join(dir, "entrada"), { recursive: true }); await mkdir(join(dir, "saida"), { recursive: true });
  for (const m of spec.materiais ?? []) await copyFile(m, join(dir, "entrada", basename(m)));
  await chownR(dir, uid, gid);
  const token = (await readFile(TOKEN, "utf8").catch(() => "")).trim();
  if (!token) throw new Error("SEM_CREDENCIAL: /etc/vorix-claude/oauth-token ausente — rode /opt/vorix-claude/autenticar.sh");
  const prompt = `${spec.instrucao}\n\nRegras desta tarefa: trabalhe SOMENTE nesta pasta. Os materiais estão em entrada/. Grave tudo o que produzir em saida/. Não tente acessar a internet nem outras pastas do servidor.`;
  const args = ["-p", prompt, "--output-format", "json", "--permission-mode", "dontAsk", "--settings", SETTINGS, "--strict-mcp-config",
    "--no-session-persistence", "--max-turns", String(spec.maxTurns ?? 20), ...((spec.ferramentas ?? PADRAO).length ? ["--allowedTools", (spec.ferramentas ?? PADRAO).join(",")] : []), "--disallowedTools", "WebFetch,WebSearch",
    ...(spec.modelo ? ["--model", String(spec.modelo)] : [])];
  // Ambiente LIMPO: só o necessário. A credencial vai pelo ambiente do processo (nunca na linha de comando) e nenhuma
  // chave de API é herdada (ela teria precedência sobre a assinatura).
  const env = { PATH: "/usr/local/bin:/usr/bin:/bin", HOME, USER: "vorix-claude", LANG: "C.UTF-8", CLAUDE_CONFIG_DIR: join(HOME, ".claude"), CLAUDE_CODE_OAUTH_TOKEN: token, DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" };
  const r = await run("/usr/sbin/runuser", ["-u", "vorix-claude", "--", BIN, ...args], { cwd: dir, env }, Number(spec.timeoutMs ?? 600000));
  let res = null; try { res = JSON.parse(r.out.trim().split("\n").filter(Boolean).at(-1)); } catch { /* saída não-JSON = erro */ }
  saida.codigo = r.code; saida.tempoEsgotado = r.timeout; saida.segundos = +((Date.now() - t0) / 1000).toFixed(1);
  saida.ok = r.code === 0 && !r.timeout && res && res.is_error !== true;
  saida.resposta = res ? { resultado: res.result, erro: res.is_error ?? null, subtipo: res.subtype ?? null, turnos: res.num_turns ?? null, custoUsd: res.total_cost_usd ?? null, uso: res.usage ?? null, sessao: res.session_id ?? null } : null;
  if (!saida.ok) saida.erro = (res?.result && res.is_error ? res.result : "") || r.err.slice(-1500) || r.out.slice(-1500) || `código ${r.code}`;
  saida.arquivos = await listar(join(dir, "saida"));
} catch (e) { saida.ok = false; saida.erro = String(e.message ?? e); saida.segundos = +((Date.now() - t0) / 1000).toFixed(1); }
saida.fim = new Date().toISOString();
await writeFile(join(dir, "resultado.json"), JSON.stringify(saida, null, 1)).catch(() => undefined);
await mkdir("/var/log/vorix-claude", { recursive: true }).catch(() => undefined);
await appendFile(LOG, JSON.stringify({ id, ok: saida.ok, s: saida.segundos, erro: saida.erro?.slice(0, 200), arquivos: saida.arquivos?.length ?? 0, fim: saida.fim }) + "\n").catch(() => undefined);
process.stdout.write(JSON.stringify(saida) + "\n");
process.exit(saida.ok ? 0 : 1);

function run(cmd, args, opts, timeoutMs) {
  return new Promise((ok) => {
    const p = spawn(cmd, args, { ...opts, stdio: ["ignore", "pipe", "pipe"] }); const o = [], e = []; let timeout = false;
    const t = setTimeout(() => { timeout = true; p.kill("SIGINT"); setTimeout(() => p.kill("SIGKILL"), 10000); }, timeoutMs);
    p.stdout.on("data", (b) => o.push(b)); p.stderr.on("data", (b) => e.push(b));
    p.on("error", (err) => { clearTimeout(t); ok({ code: -1, timeout: false, out: "", err: `FALHA_AO_INICIAR: ${err.message}` }); });
    p.on("close", (code) => { clearTimeout(t); ok({ code, timeout, out: Buffer.concat(o).toString(), err: Buffer.concat(e).toString() }); });
  });
}
async function idsOf(user) { const l = (await readFile("/etc/passwd", "utf8")).split("\n").find((x) => x.startsWith(`${user}:`)).split(":"); return [Number(l[2]), Number(l[3])]; }
async function chownR(p, u, g) { await chown(p, u, g); for (const n of await readdir(p, { withFileTypes: true })) { const f = join(p, n.name); if (n.isDirectory()) await chownR(f, u, g); else await chown(f, u, g); } }
async function listar(base) {
  const out = [];
  const walk = async (p) => { for (const n of await readdir(p, { withFileTypes: true }).catch(() => [])) { const f = join(p, n.name); if (n.isDirectory()) await walk(f); else { const b = await readFile(f); out.push({ arquivo: relative(base, f), bytes: (await stat(f)).size, sha256: createHash("sha256").update(b).digest("hex") }); } } };
  await walk(base); return out;
}
