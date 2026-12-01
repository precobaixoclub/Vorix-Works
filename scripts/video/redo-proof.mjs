// PROVA DA REFAÇÃO POR MOTIVO (servidor, root), com os MESMOS módulos do piloto: parte de uma prova pronta
// (programatico.mp4 + anterior.json), interpreta o pedido, refaz só a etapa responsável e fecha o áudio + QG no
// contêiner isolado. Mede o reaproveitamento: hash da FAIXA DE VÍDEO antes/depois, chamadas e tokens.
// Nada é publicado, nenhuma fila/WhatsApp é acionado. Uso: node redo-proof.mjs <caso.json> <prova> <saida> "<motivo>"
import { cp, mkdir, readFile, rm, writeFile, chown } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const [caseFile, proofArg, workArg, reason] = process.argv.slice(2);
const proof = resolve(proofArg), work = resolve(workArg);
const kase = JSON.parse(await readFile(caseFile, "utf8"));
const host = await import(join(here, "..", "editorial", "programmatic-video-host.mjs"));
const { programmaticSchema } = await import(join(here, "..", "editorial", "lib", "programmatic-brief.js"));
const log = (m, d) => console.error(`[refacao] ${new Date().toISOString().slice(11, 19)} ${m}${d ? " " + JSON.stringify(d).slice(0, 400) : ""}`);
const exec = (cmd, args) => new Promise((ok, fail) => { const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] }); const o = [], e = []; p.stdout.on("data", (b) => o.push(b)); p.stderr.on("data", (b) => e.push(b)); p.on("close", (c) => (c === 0 ? ok(Buffer.concat(o)) : fail(new Error(Buffer.concat(e).toString().slice(-1500))))); });
/** Hash só da FAIXA DE VÍDEO (copiada sem recodificar): prova se o render visual foi reaproveitado. */
const videoHash = async (file) => createHash("sha256").update(await exec("docker", ["run", "--rm", "--network", "none", "-v", `${dirname(file)}:/m:ro`, "--entrypoint", "/opt/vorix/ffmpeg/ffmpeg", host.IMAGE, "-v", "error", "-i", `/m/${file.split("/").pop()}`, "-map", "0:v:0", "-c", "copy", "-f", "data", "-"])).digest("hex");

await rm(work, { recursive: true, force: true });
await mkdir(work, { recursive: true });
let n = 0;
const ask = async (stage, prompt, images) => {
  const dir = join(work, "ia", `${String(++n).padStart(2, "0")}-${stage}`);
  await mkdir(join(dir, "imagens"), { recursive: true });
  await writeFile(join(dir, "prompt.txt"), prompt); await writeFile(join(dir, "schema.json"), JSON.stringify(programmaticSchema));
  for (const [i, img] of images.entries()) await cp(img, join(dir, "imagens", `${String(i).padStart(2, "0")}.jpg`));
  const copy = `${dir}-envio`; await cp(dir, copy, { recursive: true });
  const r = JSON.parse((await exec("node", [join(here, "codex-ask.mjs"), copy, "900000"])).toString().trim().split("\n").at(-1));
  await writeFile(join(dir, "resposta.json"), JSON.stringify(r, null, 1));
  log(`ia ${stage}`, { in: r.usage.inputTokens, out: r.usage.outputTokens });
  return { output: r.output, usage: r.usage };
};
const previousDraft = JSON.parse(await readFile(join(proof, "anterior.json"), "utf8"));
const previous = previousDraft.programmatic;
const materials = await Promise.all(kase.materials.map(async (m) => ({ ...m, path: resolve(dirname(caseFile), m.path), ...(m.captureFile ? { capture: JSON.parse(await readFile(resolve(dirname(caseFile), m.captureFile), "utf8")) } : {}) })));
const t0 = Date.now();
const result = await host.redoIdeaVideo({ jobDir: join(work, "job"), brief: kase.brief, materials, ask, previous, previousMp4: join(proof, "programatico.mp4"), reason, log });
if (!result.ok) {
  await writeFile(join(work, "refacao.json"), JSON.stringify({ reason, ok: false, classification: result.classification, blocked: result.blocked, steps: result.steps, usage: result.usage }, null, 1));
  log("BLOQUEADA (vai para a pessoa)", result.blocked);
  console.log(JSON.stringify({ ok: false, blocked: result.blocked }));
  process.exit(0);
}
const mp4 = await host.packageForQueue(join(work, "job"), result);
const draft = host.redoDraft(previousDraft, result, reason);
const dir = join(work, "fechamento"), out = join(dir, "out");
await mkdir(out, { recursive: true }); await chown(out, 1000, 1000);
await cp(mp4, join(dir, "programatico.mp4"));
await writeFile(join(dir, "in.json"), JSON.stringify({ payload: draft.programmatic, video: "programatico.mp4" }));
const volume = (await exec("docker", ["volume", "ls", "--format", "{{.Name}}"])).toString().split("\n").find((x) => /(^|_)zuno_meetings_models$/.test(x.trim()))?.trim();
const r = await host.isolatedRun({ name: "refacao-fecha", mounts: [{ host: join(dir, "in.json"), at: "/job/in.json" }, { host: join(dir, "programatico.mp4"), at: "/job/programatico.mp4" }, { host: out, at: "/out", rw: true }, ...(volume ? [{ host: volume, at: "/data/whisper-cache" }] : [])], args: ["dist/interfaces/worker/programmatic-tools.js", "finish", "/job/in.json", "/out"], timeoutMs: 600_000 });
if (r.result?.ok !== true) throw new Error(`fechamento falhou: ${r.result?.error ?? r.stderr.slice(-400)}`);
const report = JSON.parse(await readFile(join(out, "finish.json"), "utf8"));
await cp(join(out, report.file), join(work, "video-refeito.mp4"));
await cp(mp4, join(work, "programatico.mp4"));
const before = await videoHash(join(proof, "programatico.mp4")), after = await videoHash(join(work, "programatico.mp4"));
const metrics = {
  reason, kind: result.kind, classification: result.classification, plan: result.plan, steps: result.steps, usage: result.usage, calls: result.calls, totalMs: Date.now() - t0,
  videoTrack: { before, after, reused: before === after }, audio: draft.programmatic.audio, status: report.status, failures: report.failures, master: report.master, finalAudio: report.finalAudio, checks: report.checks, notes: result.notes, review: result.review,
};
await writeFile(join(work, "refacao.json"), JSON.stringify(metrics, null, 1));
await rm(join(work, "job"), { recursive: true, force: true }); await rm(dir, { recursive: true, force: true });
console.log(JSON.stringify({ ok: true, kind: result.kind, calls: result.usage.calls, reused: before === after, status: report.status, failures: report.failures }));
