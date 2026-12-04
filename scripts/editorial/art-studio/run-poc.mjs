/**
 * Prova de conceito comparativa (ISOLADA, 04/12/2026): para cada marca, a MESMA pauta que o piloto escolheria no
 * horário → motor atual em homologação (gera, grava na pasta, não agenda nem alerta) × estúdio de arte novo.
 *   node run-poc.mjs select            → escolhe as pautas e guarda as seleções
 *   node run-poc.mjs old <workspace>   → motor atual (homologação)
 *   node run-poc.mjs new <workspace>   → estúdio novo
 */
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const BASE = "/var/tmp/arte-poc/resultados";
// Escolha da pauta: como o piloto no próximo horário livre. Geração (os dois motores): a MESMA pauta, indicada, no horário
// de hoje às 12h (o motor atual só aceita a data de hoje; pauta indicada usa chave própria e não toca o horário regular).
const CHOOSE_SLOT = process.env.POC_CHOOSE_SLOT || "2026-12-05T12:00";
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", dateStyle: "short" }).format(new Date());
const SLOT = `${today}T12:00`;
const WORKSPACES = ["workspace-cee-prelaunch-mv47cmfh", "workspace-mwmu8kgf-uhe66l", "workspace-mwmumsxd-fmvh3h", "workspace-mscc9pi2-jkvwbo"];
const run = (cmd, args, { input, env, timeoutMs = 3_600_000 } = {}) => new Promise((ok) => {
  const p = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"], ...(env ? { env: { ...process.env, ...env } } : {}) });
  const o = [], e = []; const timer = setTimeout(() => p.kill("SIGKILL"), timeoutMs);
  p.stdout.on("data", (b) => o.push(b)); p.stderr.on("data", (b) => { e.push(b); process.stderr.write(b); }); p.stdin.on("error", () => undefined); p.stdin.end(input ?? "");
  p.on("close", (code) => { clearTimeout(timer); ok({ code, stdout: Buffer.concat(o).toString(), stderr: Buffer.concat(e).toString() }); });
});
const backend = await readFile("/opt/vorix-editorial/codex-social-backend.mjs", "utf8");
const call = async (request) => {
  const r = await run("docker", ["exec", "-i", "zuno-zuno-api-1", "node", "--input-type=module"], { input: `const request = ${JSON.stringify(request)};\n${backend}`, timeoutMs: 600_000 });
  if (r.code !== 0) throw new Error(r.stderr.slice(-600));
  return JSON.parse(r.stdout.trim().split("\n").at(-1));
};
const [cmd, workspaceId] = process.argv.slice(2);
await mkdir(BASE, { recursive: true });

if (cmd === "select") {
  const review = JSON.parse(await readFile("/var/lib/vorix-codex/review-queue.json", "utf8").catch(() => "[]"));
  for (const ws of WORKSPACES) {
    const skip = review.filter((r) => r.workspaceId === ws).map((r) => r.ideaId);
    const chosen = await call({ workspaceId: ws, action: "select", slot: CHOOSE_SLOT, skipIdeaIds: skip });
    if (chosen.empty || !chosen.idea) { console.log(JSON.stringify({ ws, empty: true, existing: Boolean(chosen.existing), blocked: chosen.blocked?.length })); continue; }
    const sel = await call({ workspaceId: ws, action: "select", slot: SLOT, onlyIdea: chosen.idea.id });
    if (!sel.idea) { console.log(JSON.stringify({ ws, idea: chosen.idea.externalId, error: "a pauta não carrega no horário de hoje", existing: Boolean(sel.existing) })); continue; }
    await mkdir(join(BASE, ws), { recursive: true });
    await writeFile(join(BASE, ws, "selecao.json"), JSON.stringify({ ...sel, workspaceId: ws }));
    console.log(JSON.stringify({ ws, brand: sel.brand.name, idea: sel.idea.externalId, title: sel.idea.title, format: sel.idea.format, screens: sel.plan.screens.length, mode: sel.plan.mode,
      headline: sel.plan.screens[0]?.screen?.headline, assets: Object.keys(sel.assets ?? {}).length, catalog: sel.screenCatalog?.length ?? 0 }));
  }
}

if (cmd === "old") {
  const sel = JSON.parse(await readFile(join(BASE, workspaceId, "selecao.json"), "utf8"));
  const t0 = Date.now();
  const r = await run("node", ["/opt/vorix-editorial/codex-social-schedule.mjs", SLOT.slice(11, 13), "validate", workspaceId],
    { env: { VORIX_HOMOLOG_OUT: join(BASE, workspaceId, "antigo"), VORIX_EDITORIAL_IDEA: sel.idea.id } });
  const lines = `${r.stdout}\n${r.stderr}`.split("\n").filter((l) => l.startsWith("{")).map((l) => { try { return JSON.parse(l); } catch { return undefined; } }).filter(Boolean);
  const final = lines.filter((l) => l.workspace === workspaceId).at(-1) ?? lines.at(-1);
  const out = { seconds: Math.round((Date.now() - t0) / 1000), ...(final ?? { error: r.stderr.slice(-600) }) };
  await writeFile(join(BASE, workspaceId, "antigo.json"), JSON.stringify(out, null, 1));
  console.log(JSON.stringify({ ws: workspaceId, seconds: out.seconds, homolog: out.homolog, error: out.error, codexUsage: out.codexUsage }));
}

if (cmd === "new") {
  const r = await run("node", [new URL("./art-studio.mjs", import.meta.url).pathname, join(BASE, workspaceId, "selecao.json"), join(BASE, workspaceId, "novo"), "0"]);
  console.log(r.stdout.trim().split("\n").at(-1));
}
