// TRÊS PROVAS COMPARATIVAS (servidor, root) — mesmo trecho (~8 s), mesmo roteiro, mesmos materiais, mesmo conceito,
// mesma trilha e mesmo nível de raciocínio; muda SÓ a origem da composição:
//   A = composição dirigida explicitamente (scripts/video/provas/prova-a-controlada.tsx) — capacidade das ferramentas
//   B = Codex autônomo com o motor corrigido (receitas, Skills, prévia, crítica, juiz) — linha de base
//   C = B + referências profissionais do OpenMotion escolhidas pelo Diretor Criativo — contribuição das referências
// Nada é publicado, nenhuma fila/WhatsApp é acionado; render e ferramentas em contêiner isolado (código novo só leitura).
// Uso: VORIX_VIDEO_DIST=.. VORIX_VIDEO_KIT=.. VORIX_PILOT=<pasta do piloto> [VORIX_CODEX_EFFORT=high] node prova-abc.mjs <A|B|C> <caso.json> <saída>
import { cp, mkdir, readFile, rm, writeFile, readdir, chown } from "node:fs/promises";
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const [mode, caseFile, outArg] = process.argv.slice(2);
// F = PLANO DE CENAS autônomo: a IA só seleciona e parametriza a biblioteca homologada; o sistema gera o código.
if (!["A", "B", "C", "F"].includes(mode)) throw new Error("modo A, B, C ou F");
const pilot = process.env.VORIX_PILOT ?? join(here, "..", "editorial");
const work = resolve(outArg);
const kase = JSON.parse(await readFile(caseFile, "utf8"));
const host = await import(join(pilot, "programmatic-video-host.mjs"));
const { programmaticSchema, judgeSchema, assessSchema } = await import(join(pilot, "lib", "programmatic-brief.js"));
const { familyPlanSchema, allowedOf } = await import(join(pilot, "lib", "family-plan.js"));
const { trackSummary } = await import(join(pilot, "lib", "music-sync.js"));
const log = (m, d) => console.error(`[prova ${mode}] ${new Date().toISOString().slice(11, 19)} ${m}${d ? " " + JSON.stringify(d).slice(0, 300) : ""}`);
const exec = (cmd, args) => new Promise((ok, fail) => { const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], env: process.env }); const o = [], e = []; p.stdout.on("data", (b) => o.push(b)); p.stderr.on("data", (b) => e.push(b)); p.on("close", (c) => (c === 0 ? ok(Buffer.concat(o).toString()) : fail(new Error(Buffer.concat(e).toString().slice(-1500))))); });

await rm(work, { recursive: true, force: true });
await mkdir(join(work, "ia"), { recursive: true });
let n = 0;
const calls = [];
/** Uma chamada ao Codex (mesmo executor das provas anteriores), com schema próprio e consumo REAL registrado. */
const codexAsk = async (stage, prompt, images, schema) => {
  const dir = join(work, "ia", `${String(++n).padStart(2, "0")}-${stage}`);
  await mkdir(join(dir, "imagens"), { recursive: true });
  await writeFile(join(dir, "prompt.txt"), prompt);
  await writeFile(join(dir, "schema.json"), JSON.stringify(schema));
  for (const [i, img] of images.entries()) await cp(img, join(dir, "imagens", `${String(i).padStart(2, "0")}.jpg`));
  const r = JSON.parse((await exec("node", [join(here, "codex-ask.mjs"), dir, "900000"])).trim().split("\n").at(-1));
  await writeFile(join(dir, "resposta.json"), JSON.stringify(r, null, 1));
  calls.push({ stage, ...r.usage });
  log(`ia ${stage}`, { in: r.usage.inputTokens, cache: r.usage.cachedInputTokens, out: r.usage.outputTokens, s: Math.round(r.usage.ms / 1000) });
  return { output: r.output, usage: { inputTokens: r.usage.inputTokens, cachedInputTokens: r.usage.cachedInputTokens, outputTokens: r.usage.outputTokens } };
};

const t0 = Date.now();
const brief = { ...kase.brief };
let references = [];
// C: o Diretor Criativo ESCOLHE 2–3 referências num cardápio curto (só as escolhidas entram, inteiras, no briefing).
if (mode === "C") {
  const refDir = process.env.VORIX_REFS ?? join(here, "..", "..", "assets", "video-references", "openmotion");
  const index = JSON.parse(await readFile(join(refDir, "index.json"), "utf8"));
  const menu = index.refs.map((r) => `- ${r.id} [${r.kind}] ${r.title}: ${r.summary}${r.style ? ` (${r.style})` : ""}`).join("\n");
  const schema = { type: "object", additionalProperties: false, required: ["chosen", "why"], properties: { chosen: { type: "array", minItems: 2, maxItems: 3, items: { type: "string", enum: index.refs.map((r) => r.id) } }, why: { type: "string" } } };
  const sel = await codexAsk("referencias", `Você é o Diretor Criativo de ${brief.brand.name}. Ideia: ${brief.idea.title} — ${brief.idea.message}. Conceito escolhido: ${brief.concept?.name ?? ""} — ${brief.concept?.idea ?? ""}. Materiais: fotos oficiais de camisetas com estampa (e recortes/closes delas), logo. Vertical 9:16, ~8 s, narração.\nEscolha 2 ou 3 referências profissionais (decupagens de vídeos reais e receitas de estilo) cuja ESTRUTURA, ritmo, linguagem de câmera e de tipografia mais ajudam a executar ESTE conceito com ESTES materiais. Não escolha pelo assunto da referência (as marcas originais não importam). Diga por quê em uma frase.\n${menu}\nResponda só o JSON.`, [], schema);
  references = sel.output.chosen;
  brief.motionReferences = await Promise.all(references.map(async (id) => ({ id, title: index.refs.find((r) => r.id === id).title, text: await readFile(join(refDir, "refs", `${id}.md`), "utf8") })));
  await writeFile(join(work, "referencias-escolhidas.json"), JSON.stringify({ chosen: references, why: sel.output.why, source: index.source, commit: index.commit }, null, 1));
}

let ask, judge, askPlan;
const family = mode === "F" ? { family: kase.family ?? "moda", exclude: kase.exclude ?? ["ModaComparar"] } : undefined;
if (mode === "F") {
  const catalog = JSON.parse(await readFile(process.env.VORIX_MUSIC_CATALOG ?? join(here, "..", "..", "assets", "music-library", "catalog.json"), "utf8")).tracks;
  // Catálogo com a ANÁLISE MUSICAL medida (batida, impactos, energia) — a IA escolhe; o sistema encaixa.
  brief.music = { mode: "choose", catalog: catalog.map((t) => ({ id: t.id, title: t.title, mood: t.mood, bpm: t.bpm, seconds: t.seconds, ...(t.analysis ? { analysis: t.analysis, summary: trackSummary(t.id, t.analysis) } : {}) })) };
}
// O julgamento ABSOLUTO vale para todas as provas (inclusive a dirigida): a mesma régua.
const assess = (stage, prompt, images) => codexAsk(stage, prompt, images, assessSchema);
if (mode === "A") {
  // A: a "direção" é a composição escrita explicitamente — a mesma em todas as etapas (sem IA).
  const code = await readFile(process.env.VORIX_PROVA_A_FILE ?? join(here, "provas", "prova-a-controlada.tsx"), "utf8");
  const output = { files: [{ path: "src/video/Video.tsx", content: code }], rationale: "prova A: composição dirigida explicitamente com as receitas", critique: "", copy: { audience: "", pain: "", benefit: "", hook: kase.brief.script[0].voice, cta: brief.idea.cta, scenes: kase.brief.script.map((s) => ({ voice: s.voice, headline: s.headline ?? "" })) }, direction: { concept: "controlada", shots: kase.aShots }, components: [], skillsApplied: [], music: { choice: "cinema-tensao", mood: "cinematic", reason: "fixa nas três provas" } };
  ask = async () => ({ output, usage: { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 } });
} else if (mode === "F") {
  const allowed = allowedOf(family);
  askPlan = (stage, prompt, images) => codexAsk(stage, prompt, images, familyPlanSchema(allowed));
  ask = async () => { throw new Error("modo F usa só o plano de cenas"); };
  judge = (stage, prompt, images) => codexAsk(stage, prompt, images, judgeSchema);
} else {
  ask = (stage, prompt, images) => codexAsk(stage, prompt, images, programmaticSchema);
  judge = (stage, prompt, images) => codexAsk(stage, prompt, images, judgeSchema);
}

const materials = kase.materials.map((m) => ({ ...m, path: resolve(dirname(caseFile), m.path) }));
const familySheet = process.env.VORIX_FAMILY_SHEET ?? join(here, "..", "..", "assets", "video-kit", "catalog", "familia-moda.jpg");
const result = await host.produceIdeaVideo({ jobDir: join(work, "job"), brief, materials, ask, ...(askPlan ? { askPlan, familySheet, family } : {}), ...(judge ? { judge } : {}), assess, voice: kase.voice ?? "pf_dora", log, measuredCorrections: mode === "A" || mode === "F" ? 0 : 2, ...(mode === "A" ? { assessCorrection: false } : {}) });
if (!result.ok) { await writeFile(join(work, "bloqueio.json"), JSON.stringify(result, null, 1)); log("BLOQUEADO", result.blocked); process.exit(2); }
// Dossiê, prévias e código
await cp(result.dossier, join(work, "dossie"), { recursive: true });
for (const [i, s] of (result.previews ?? []).entries()) await cp(s, join(work, `previa-${i + 1}.jpg`)).catch(() => undefined);
await writeFile(join(work, "codigo-final.tsx"), result.code.map((f) => f.content).join("\n// ----\n"));
const mp4 = await host.packageForQueue(join(work, "job"), result);
const produceMs = Date.now() - t0;
// Fechamento REAL de áudio (voz tratada + trilha fixa da biblioteca + master medido), contêiner isolado.
// Trilha: no modo F a IA escolhe da biblioteca (id válido); senão a fixa do caso.
const chosenTrack = mode === "F" && brief.music?.catalog?.some((t) => t.id === result.music?.choice) ? result.music.choice : undefined;
// Trecho da faixa (sincronia musical) e efeitos sonoros decididos no plano vão para o fechamento de áudio.
const startAt = result.musicSync && result.musicSync.trackId === chosenTrack ? result.musicSync.startAt : undefined;
const draft = host.programmaticDraft(result, { audio: { music: chosenTrack ? { mode: "library", trackId: chosenTrack, ...(startAt ? { startAt } : {}) } : kase.music, ...(result.sfx?.length ? { sfx: result.sfx.map((e) => ({ ...e, gainDb: e.kind === "impact" ? -4 : -8 })) } : {}) }, voice: kase.voice ?? "pf_dora" });
const dir = join(work, "fechamento"), out = join(dir, "out");
await mkdir(out, { recursive: true }); await chown(out, 1000, 1000);
await cp(mp4, join(dir, "programatico.mp4"));
await writeFile(join(dir, "in.json"), JSON.stringify({ payload: draft.programmatic, video: "programatico.mp4" }));
const volume = (await exec("docker", ["volume", "ls", "--format", "{{.Name}}"])).split("\n").find((x) => /(^|_)zuno_meetings_models$/.test(x.trim()))?.trim();
const fin = await host.isolatedRun({ name: `fecha-prova-${mode}`, mounts: [{ host: join(dir, "in.json"), at: "/job/in.json" }, { host: join(dir, "programatico.mp4"), at: "/job/programatico.mp4" }, { host: out, at: "/out", rw: true }, ...(volume ? [{ host: volume, at: "/data/whisper-cache" }] : [])], args: ["dist/interfaces/worker/programmatic-tools.js", "finish", "/job/in.json", "/out"], timeoutMs: 600_000 });
let finish = { error: fin.result?.error ?? fin.stderr.slice(-400) };
if (fin.result?.ok === true) {
  const report = JSON.parse(await readFile(join(out, "finish.json"), "utf8"));
  await cp(join(out, report.file), join(work, "video-final.mp4"));
  finish = { status: report.status, failures: report.failures, master: report.master, music: report.music, heardCoverage: report.heardCoverage };
}
const metrics = { prova: mode, trilha: chosenTrack ?? kase.music?.trackId, musicSync: result.musicSync, sfx: result.sfx, plano: result.rationale, effort: process.env.VORIX_CODEX_EFFORT ?? "padrão do CLI", referencias: references, produceMs, totalMs: Date.now() - t0, usage: result.usage, calls, executed: result.executed, components: result.components, skillsApplied: result.skillsApplied, skills: result.skillPack, corrections: result.corrections, evaluation: result.evaluation, review: result.review, notes: result.notes, seconds: result.seconds, sceneTimes: result.sceneTimes, copy: result.copy, finish };
await writeFile(join(work, "metricas.json"), JSON.stringify(metrics, null, 1));
await rm(join(work, "job"), { recursive: true, force: true });
await rm(dir, { recursive: true, force: true });
console.log(JSON.stringify({ ok: true, mode, seconds: result.seconds, calls: calls.length, inputTokens: result.usage.inputTokens + calls.filter((c) => c.stage === "referencias").reduce((a, c) => a + c.inputTokens, 0), minutes: +(metrics.totalMs / 60000).toFixed(1), executed: result.executed?.used, finish: finish.status ?? finish.error }));
