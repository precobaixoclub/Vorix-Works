// ETAPA A — conceito e roteiro (sem render): mede o custo fixo do Codex CLI, cria três caminhos, verifica sem IA, submete a
// um júri independente e revisa no máximo UMA vez. Uso: VORIX_PILOT=<piloto> node etapa-conceito.mjs <caso.json> <saida>
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const [caseFile, out] = process.argv.slice(2);
const L = (n) => import(join(process.env.VORIX_PILOT, "lib", n));
const st = await L("campaign-studio.js");
const brief = JSON.parse(await readFile(caseFile, "utf8"));
await rm(out, { recursive: true, force: true }); await mkdir(out, { recursive: true });
const calls = []; let n = 0;
const ask = async (stage, prompt, schema) => {
  const dir = join(resolve(out), `${String(++n).padStart(2, "0")}-${stage}`); await mkdir(join(dir, "imagens"), { recursive: true });
  await writeFile(join(dir, "prompt.txt"), prompt); await writeFile(join(dir, "schema.json"), JSON.stringify(schema));
  const r = await new Promise((ok, fail) => { const p = spawn("node", [join(here, "codex-ask.mjs"), dir, "900000"], { stdio: ["ignore", "pipe", "pipe"] }); let o = "", e = ""; p.stdout.on("data", (b) => (o += b)); p.stderr.on("data", (b) => (e += b)); p.on("close", (c) => (c === 0 ? ok(JSON.parse(o.trim().split("\n").at(-1))) : fail(new Error(e.slice(-600))))); });
  await writeFile(join(dir, "resposta.json"), JSON.stringify(r, null, 1));
  calls.push({ stage, promptChars: prompt.length, input: r.usage.inputTokens, cached: r.usage.cachedInputTokens, output: r.usage.outputTokens, s: Math.round(r.usage.ms / 1000) }); console.error(JSON.stringify(calls.at(-1)));
  return r.output;
};
const tiny = { type: "object", additionalProperties: false, required: ["ok"], properties: { ok: { type: "boolean" } } };
if (process.env.VORIX_MEASURE_FIXED === "1") for (const k of [1, 2]) await ask(`custo-fixo-${k}`, "Responda {\"ok\":true}.", tiny);
const history = [];
const round = async (label, prompt) => {
  const o = await ask(`estudio-${label}`, prompt, st.studioSchemaFor(brief)); const c = st.checkStudio(o, brief);
  const j = await ask(`juri-${label}`, st.studioJudgePrompt(brief, o, [...c.blocking, ...c.warnings]), st.studioJudgeSchema);
  history.push({ label, output: o, check: c, judge: j, ready: st.studioReady(j, c.blocking) }); return history.at(-1);
};
let r = await round("1", st.studioPrompt(brief));
if (!r.ready.ready) await round("2", `${st.studioPrompt(brief)}\n\nREVISÃO ÚNICA. O júri independente e a verificação devolveram o trabalho abaixo. Corrija a causa (pode trocar o caminho escolhido ou a ideia); não defenda o que foi criticado.\nAPONTAMENTOS: ${[...r.check.blocking, ...r.check.warnings, ...r.judge.fix, ...r.ready.reasons].join(" | ")}\nTESTE DE GENERALIDADE: ${r.judge.generic_test}
CLICHÊS: ${r.judge.cliches}\nTRABALHO ANTERIOR: ${JSON.stringify(r.output)}`);
await writeFile(join(out, "conceito.json"), JSON.stringify({ brief, history, calls }, null, 1));
console.log(JSON.stringify({ ok: true, rounds: history.map((h) => ({ label: h.label, min: h.ready.min, ready: h.ready.ready })), calls: calls.length }));
