// PROVA FINAL do fluxo programático (servidor, root), com os MESMOS módulos do piloto e do worker:
//   materiais (isolado) → orquestrador [storyboard → crítica → locução → animação] → render isolado → pacote →
//   fechamento (voz, trilha, ducking, master, Quality Gate) em N combinações de áudio reaproveitando o MESMO render.
// Nada é publicado, nenhuma fila/WhatsApp é acionado, nenhuma imagem de produção muda (código novo montado só leitura).
// Uso: VORIX_VIDEO_DIST=<dist> VORIX_VIDEO_ASSETS=<assets> VORIX_VIDEO_KIT=<kit> node programmatic-proof.mjs <caso.json> <pasta>
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const [caseFile, workArg] = process.argv.slice(2);
const work = resolve(workArg);
const kase = JSON.parse(await readFile(caseFile, "utf8"));
const host = await import(join(here, "..", "editorial", "programmatic-video-host.mjs"));
const { programmaticSchema } = await import(join(here, "..", "editorial", "lib", "programmatic-brief.js"));
const log = (m, d) => console.error(`[prova] ${new Date().toISOString().slice(11, 19)} ${m}${d ? " " + JSON.stringify(d).slice(0, 400) : ""}`);
const exec = (cmd, args) => new Promise((ok, fail) => { const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] }); const o = [], e = []; p.stdout.on("data", (b) => o.push(b)); p.stderr.on("data", (b) => e.push(b)); p.on("close", (c) => (c === 0 ? ok(Buffer.concat(o).toString()) : fail(new Error(Buffer.concat(e).toString().slice(-1500))))); });

await rm(work, { recursive: true, force: true });
await mkdir(work, { recursive: true });
const askDir = join(work, "ia");
let n = 0;
const ask = async (stage, prompt, images) => {
  const dir = join(askDir, `${String(++n).padStart(2, "0")}-${stage}`);
  await mkdir(join(dir, "imagens"), { recursive: true });
  await writeFile(join(dir, "prompt.txt"), prompt);
  await writeFile(join(dir, "schema.json"), JSON.stringify(programmaticSchema));
  for (const [i, img] of images.entries()) await cp(img, join(dir, "imagens", `${String(i).padStart(2, "0")}.jpg`));
  const copy = `${dir}-envio`;
  await cp(dir, copy, { recursive: true });
  const r = JSON.parse((await exec("node", [join(here, "codex-ask.mjs"), copy, "900000"])).trim().split("\n").at(-1));
  await writeFile(join(dir, "resposta.json"), JSON.stringify(r, null, 1));
  log(`ia ${stage}`, { in: r.usage.inputTokens, cache: r.usage.cachedInputTokens, out: r.usage.outputTokens, s: Math.round(r.usage.ms / 1000) });
  return { output: r.output, usage: r.usage };
};

const t0 = Date.now();
const materials = await Promise.all(kase.materials.map(async (m) => ({ ...m, path: resolve(dirname(caseFile), m.path), ...(m.captureFile ? { capture: JSON.parse(await readFile(resolve(dirname(caseFile), m.captureFile), "utf8")) } : {}) })));
const result = await host.produceIdeaVideo({ jobDir: join(work, "job"), brief: kase.brief, materials, ask, voice: kase.voice ?? "pf_dora", log });
await writeFile(join(work, "orquestrador.json"), JSON.stringify({ ...result, code: undefined }, null, 1));
if (!result.ok) { log("BLOQUEADO", result.blocked); process.exit(2); }
await writeFile(join(work, "codigo-final.json"), JSON.stringify(result.code, null, 1));
for (const [i, s] of result.storyboards.entries()) await cp(s, join(work, `storyboard-${i + 1}.jpg`));
const mp4 = await host.packageForQueue(join(work, "job"), result);
const produceMs = Date.now() - t0;
// Para a REFAÇÃO por motivo (redo-proof.mjs): o MP4 da fila (render mudo + locução crua) e o pacote reaproveitável.
await cp(mp4, join(work, "programatico.mp4"));
await writeFile(join(work, "anterior.json"), JSON.stringify(host.programmaticDraft(result, { audio: { music: (kase.combos?.[0] ?? { music: { mode: "auto" } }).music }, voice: kase.voice ?? "pf_dora", redo: { brief: kase.brief, sources: [] } }), null, 1));
// Combinações de áudio sobre o MESMO render (sem nova IA e sem novo render).
const finals = [];
for (const combo of kase.combos ?? [{ name: "padrao", narration: true, music: { mode: "auto" } }]) {
  if (combo.narration && !result.narration) { finals.push({ name: combo.name, skipped: "render sem locução" }); continue; }
  const draft = host.programmaticDraft(result, { audio: { music: combo.music, ...(combo.musicGainDb !== undefined ? { musicGainDb: combo.musicGainDb } : {}) }, voice: kase.voice ?? "pf_dora" });
  const payload = { ...draft.programmatic, audio: { ...draft.programmatic.audio, narration: combo.narration } };
  if (!combo.narration) delete payload.narration;
  const dir = join(work, "fechamento", combo.name), out = join(dir, "out");
  await mkdir(out, { recursive: true });
  await (await import("node:fs/promises")).chown(out, 1000, 1000);
  await cp(mp4, join(dir, "programatico.mp4"));
  await writeFile(join(dir, "in.json"), JSON.stringify({ payload, video: "programatico.mp4" }));
  const volume = (await exec("docker", ["volume", "ls", "--format", "{{.Name}}"])).split("\n").find((x) => /(^|_)zuno_meetings_models$/.test(x.trim()))?.trim();
  const r = await host.isolatedRun({ name: `fecha-${combo.name}`, mounts: [{ host: join(dir, "in.json"), at: "/job/in.json" }, { host: join(dir, "programatico.mp4"), at: "/job/programatico.mp4" }, { host: out, at: "/out", rw: true }, ...(volume ? [{ host: volume, at: "/data/whisper-cache" }] : [])], args: ["dist/interfaces/worker/programmatic-tools.js", "finish", "/job/in.json", "/out"], timeoutMs: 600_000 });
  if (r.result?.ok !== true) { finals.push({ name: combo.name, error: r.result?.error ?? r.stderr.slice(-400) }); log(`fechamento ${combo.name} falhou`, r.result ?? r.stderr.slice(-300)); continue; }
  const report = JSON.parse(await readFile(join(out, "finish.json"), "utf8"));
  await cp(join(out, report.file), join(work, `video-${combo.name}.mp4`));
  finals.push({ name: combo.name, ms: r.ms, status: report.status, failures: report.failures, master: report.master, finalAudio: report.finalAudio, music: report.music, heardCoverage: report.heardCoverage, checks: report.checks });
  log(`fechamento ${combo.name}`, { status: report.status, falhas: report.failures.length, ms: r.ms });
}
const metrics = { caso: kase.name, produceMs, ops: result.ops, usage: result.usage, calls: result.calls, transitions: result.transitions, review: result.review, copyCheck: result.copyCheck, seconds: result.seconds, sceneTimes: result.sceneTimes, copy: result.copy, notes: result.notes, prepared: result.prepared, finals };
await writeFile(join(work, "metricas.json"), JSON.stringify(metrics, null, 1));
await rm(join(work, "job"), { recursive: true, force: true });
await rm(join(work, "fechamento"), { recursive: true, force: true });
console.log(JSON.stringify({ ok: true, work, usage: result.usage, finals: finals.map((f) => ({ name: f.name, status: f.status, failures: f.failures, error: f.error })) }));
