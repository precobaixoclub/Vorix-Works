// ETAPA D — inteligência criativa com a marca completa (sem render, sem roteiro fixo). No servidor de prova (staging),
// nunca dentro da API: 1) a IA sugere o que falta no Perfil da Marca SÓ com evidência literal (verificada sem IA);
// 2) a inteligência (confirmado/hipótese/ausente) entra no estúdio; 3) três caminhos + júri independente, no máximo uma
// revisão; 4) A/B do perfil enxuto do Codex: o MESMO júri da rodada final com o perfil enxuto, para comparar notas.
// Uso: VORIX_PILOT=<piloto> node estudio-inteligente.mjs <caso.json> <fontes.json> <saida>
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const [caseFile, sourcesFile, out] = process.argv.slice(2);
const L = (n) => import(join(process.env.VORIX_PILOT, "lib", n));
const st = await L("campaign-studio.js");
const bi = await L("brand-intelligence.js");
const kase = JSON.parse(await readFile(caseFile, "utf8"));
const sources = JSON.parse(await readFile(sourcesFile, "utf8"));
await rm(out, { recursive: true, force: true }); await mkdir(out, { recursive: true });
const calls = []; let n = 0;
const ask = async (stage, prompt, schema, { lean = false } = {}) => {
  const dir = join(resolve(out), `${String(++n).padStart(2, "0")}-${stage}`); await mkdir(join(dir, "imagens"), { recursive: true });
  await writeFile(join(dir, "prompt.txt"), prompt); await writeFile(join(dir, "schema.json"), JSON.stringify(schema));
  const r = await new Promise((ok, fail) => { const p = spawn("node", [join(here, "codex-ask.mjs"), dir, "900000"], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, VORIX_CODEX_LEAN: lean ? "1" : "0" } }); let o = "", e = ""; p.stdout.on("data", (b) => (o += b)); p.stderr.on("data", (b) => (e += b)); p.on("close", (c) => (c === 0 ? ok(JSON.parse(o.trim().split("\n").at(-1))) : fail(new Error(e.slice(-600))))); });
  await writeFile(join(dir, "resposta.json"), JSON.stringify(r, null, 1));
  calls.push({ stage, lean, promptChars: prompt.length, input: r.usage.inputTokens, cached: r.usage.cachedInputTokens, output: r.usage.outputTokens, s: Math.round(r.usage.ms / 1000) }); console.error(JSON.stringify(calls.at(-1)));
  return r.output;
};
// 1) Sugestões para o Perfil da Marca (hipóteses com evidência) — perfil enxuto: a checagem é determinística.
const base = bi.brandIntelligence(kase.sources);
const sugg = await ask("sugestoes-perfil", bi.suggestionPrompt(base, sources), bi.suggestionSchema, { lean: true });
const checked = bi.checkSuggestions(sugg, sources);
const full = bi.brandIntelligence({ ...kase.sources, suggestions: checked.accepted });
const intelligence = bi.intelligenceForPrompt(full, 650);
await writeFile(join(out, "perfil-sugestoes.json"), JSON.stringify({ base, suggestions: sugg, checked, full }, null, 1));
// 2–3) Estúdio com a marca completa; júri independente; uma revisão no máximo.
const brief = { ...kase.brief, brand: { ...kase.brief.brand, intelligence } };
const history = [];
const round = async (label, prompt) => {
  const o = await ask(`estudio-${label}`, prompt, st.studioSchemaFor(brief)); const c = st.checkStudio(o, brief);
  const j = await ask(`juri-${label}`, st.studioJudgePrompt(brief, o, [...c.blocking, ...c.warnings]), st.studioJudgeSchema);
  history.push({ label, output: o, check: c, judge: j, ready: st.studioReady(j, c.blocking) }); return history.at(-1);
};
let r = await round("1", st.studioPrompt(brief));
if (!r.ready.ready) r = await round("2", `${st.studioPrompt(brief)}\n\nREVISÃO ÚNICA. O júri independente e a verificação devolveram o trabalho abaixo. Corrija a causa (pode trocar o caminho escolhido ou a ideia); não defenda o que foi criticado.\nAPONTAMENTOS: ${[...r.check.blocking, ...r.check.warnings, ...r.judge.fix, ...r.ready.reasons].join(" | ")}\nTESTE DE GENERALIDADE: ${r.judge.generic_test}\nCLICHÊS: ${r.judge.cliches}\nTRABALHO ANTERIOR: ${JSON.stringify(r.output)}`);
// 4) A/B do perfil enxuto: mesmo prompt de júri, mesmo trabalho, só o perfil do Codex muda.
const last = history.at(-1);
const jLean = await ask(`juri-${last.label}-enxuto`, st.studioJudgePrompt(brief, last.output, [...last.check.blocking, ...last.check.warnings]), st.studioJudgeSchema, { lean: true });
const ab = Object.fromEntries(st.STUDIO_AXES.map((k) => [k, { padrao: last.judge[k].score, enxuto: jLean[k].score }]));
await writeFile(join(out, "conceito.json"), JSON.stringify({ brief, history, ab: { axes: ab, padrao: { verdict: last.judge.verdict, best: last.judge.best_route }, enxuto: { verdict: jLean.verdict, best: jLean.best_route, judge: jLean } }, calls }, null, 1));
console.log(JSON.stringify({ ok: true, accepted: checked.accepted.length, rejected: checked.rejected.length, rounds: history.map((h) => ({ label: h.label, min: h.ready.min, ready: h.ready.ready })), ab, calls: calls.length }));
