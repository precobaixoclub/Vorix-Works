// PROVA B (experimental) — a IA orquestradora (Codex do servidor) escreve o projeto HyperFrames (HTML + GSAP) com as
// Skills NATIVAS do HyperFrames; `hyperframes check`, prévia e render rodam num contêiner ISOLADO (sem rede).
//   node experiments/composicao-ia/run-prova-b.mjs <caso.json> <pasta-trabalho>
// Orçamento igual ao da prova A: 1 criação + até 2 correções de verificação + 1 correção de qualidade.
import { cp, mkdir, readFile, writeFile, rm, readdir, copyFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, "..", "..");
const [caseFile, workArg] = process.argv.slice(2);
const work = resolve(workArg);
const kase = JSON.parse(await readFile(caseFile, "utf8"));
const HF_SKILLS = process.env.HF_SKILLS_DIR; // skills/ do checkout do hyperframes (somente leitura)
const SSH = ["-i", `${process.env.USERPROFILE}/.ssh/rumoaoaltar_netcup_ed25519`, "-o", "ConnectTimeout=20"];
const HOST = "root@62.83.93.42";
const IMAGE = "vorix-sbx-hyperframes:0.10.1";
const metrics = { calls: [], checks: [], sandbox: [], errors: [] };
const log = (m, d) => console.error(`[prova-b] ${m}${d ? " " + JSON.stringify(d).slice(0, 500) : ""}`);
const run = (cmd, args, opts = {}) => new Promise((ok, fail) => { const p = spawn(cmd, args, { shell: false }); const o = [], e = []; p.stdout.on("data", (b) => o.push(b)); p.stderr.on("data", (b) => e.push(b)); p.stdin.end(opts.input ?? ""); p.on("close", (c) => (c === 0 ? ok(Buffer.concat(o).toString()) : fail(Object.assign(new Error(Buffer.concat(e).toString().slice(-3000) || Buffer.concat(o).toString().slice(-3000)), { stdout: Buffer.concat(o).toString() })))); });

// Projeto base: materiais reais, fontes OFL e GSAP fixado localmente (o contêiner não tem rede).
const proj = join(work, "projeto");
await rm(proj, { recursive: true, force: true });
await mkdir(join(proj, "assets", "fonts"), { recursive: true });
await mkdir(join(proj, "assets", "vendor"), { recursive: true });
await copyFile(join(here, "vendor", "gsap-3.14.2.min.js"), join(proj, "assets", "vendor", "gsap.min.js"));
for (const f of ["inter-var.ttf", "archivo-var.ttf", "bricolage-var.ttf", "space-grotesk-var.ttf", "manrope-var.ttf", "sora-var.ttf", "dm-sans-var.ttf", "fraunces-var.ttf", "playfair-var.ttf"]) await copyFile(join(ROOT, "src", "infrastructure", "rendering", "assets", f), join(proj, "assets", "fonts", f));
const materials = [];
for (const m of kase.materials) {
  await copyFile(resolve(dirname(caseFile), m.file), join(proj, "assets", m.public));
  materials.push({ id: m.id, file: `assets/${m.public}`, kind: m.kind, width: m.width, height: m.height, durationSeconds: m.durationSeconds ?? null, label: m.label, shows: m.shows ?? [], stops: m.stops ?? [] });
}
await writeFile(join(proj, "assets", "materials.json"), JSON.stringify({ materials, brand: kase.brand }, null, 1));

const req = join(work, "req");
await rm(req, { recursive: true, force: true });
await mkdir(join(req, "imagens"), { recursive: true });
await cp(join(HF_SKILLS, "hyperframes"), join(req, "skills", "hyperframes"), { recursive: true });
for (const id of ["shot-recipes", "motion-art-direction", "kinetic-typography"]) await cp(join(ROOT, "assets", "video-skills", id), join(req, "skills", id), { recursive: true });
for (const t of kase.thumbs) await copyFile(resolve(dirname(caseFile), t), join(req, "imagens", basename(t)));

const schema = { type: "object", additionalProperties: false, required: ["files", "rationale", "skillsApplied"], properties: {
  files: { type: "array", minItems: 1, maxItems: 10, items: { type: "object", additionalProperties: false, required: ["path", "content"], properties: { path: { type: "string" }, content: { type: "string" } } } },
  rationale: { type: "string" }, skillsApplied: { type: "array", maxItems: 10, items: { type: "object", additionalProperties: false, required: ["skill", "how"], properties: { skill: { type: "string" }, how: { type: "string" } } } } } };
const brief = [
  `Você é diretor(a) de arte e motion designer sênior de uma agência e cria o vídeo com HyperFrames (HTML renderizado em vídeo). Anúncio vertical 1080×1920, 30 fps, ${kase.seconds} s, para ${kase.brand.name}. Responda só o JSON do schema.`,
  ``, `IDEIA: ${kase.idea}`, `MENSAGEM: ${kase.message}`, `CHAMADA: ${kase.cta}`, `MARCA: ${kase.brand.name} · ${kase.brand.tone} · cores ${JSON.stringify(kase.brand.palette)} · site ${kase.brand.site}`,
  `FATOS (só estes): ${kase.facts.join(" | ")}`,
  `MATERIAIS REAIS VALIDADOS (miniaturas anexas; regiões medidas em assets/materials.json): ${materials.map((m) => `${m.file} (${m.kind}, ${m.width}×${m.height}${m.durationSeconds ? `, ${m.durationSeconds}s` : ""}) ${m.label} — mostra: ${m.shows.join("; ")}`).join(" || ")}. Logo: assets/logo.png.`,
  `ÁUDIO: sem narração e sem <audio> (a trilha é adicionada depois). Vídeos sempre muted.`,
  ``, `PADRÃO (o cliente reprovou tudo abaixo de anúncio pago profissional): gancho forte nos 2 primeiros segundos; tipografia com hierarquia e animação de verdade; interface real AMPLIADA e legível; profundidade, máscaras e transições com motivo; continuidade; espaço com intenção; encerramento curto e marcante com a logo grande.`,
  `PROIBIDO: aparência de slides; textos estáticos sem propósito; recortes desorganizados; produto ou logo cortados; vazios sem intenção; sobreposição indevida; interface ilegível; encerramento longo; inventar preço/desconto/funcionalidade; destacar valores em R$.`,
  ``, `COMO TRABALHAR: siga a Skill nativa .agents/skills/hyperframes/SKILL.md (contrato, format, motion, look, story) e as Skills de motion design disponíveis. Você NÃO executa comandos (nem o CLI, nem nota de uso/telemetria): o sistema roda \`hyperframes check\` e a prévia por você e devolve o resultado.`,
  `REGRAS DESTE AMBIENTE (sem rede): GSAP é carregado SÓ de assets/vendor/gsap.min.js (nunca CDN); fontes: @font-face para assets/fonts/<arquivo>.ttf (Inter, Archivo, Bricolage Grotesque, Space Grotesk, Manrope, Sora, DM Sans, Fraunces, Playfair Display — variáveis 100–900); nenhum recurso externo (http). Arquivos permitidos: index.html, compositions/*.html, assets/*.css, assets/*.js (exceto vendor). O vídeo tem ${kase.seconds} s (data-duration do root).`,
].join("\n");

const remoteTools = "/var/tmp/vorix-stage-tools";
await run("ssh", [...SSH, HOST, `mkdir -p ${remoteTools}/video ${remoteTools}/editorial`]);
await run("scp", [...SSH, join(ROOT, "scripts", "video", "codex-ask.mjs"), `${HOST}:${remoteTools}/video/`]);
await run("scp", [...SSH, join(ROOT, "scripts", "editorial", "codex-events.mjs"), `${HOST}:${remoteTools}/editorial/`]);
async function codex(stage, prompt, keepImages = true) {
  await writeFile(join(req, "prompt.txt"), prompt);
  await writeFile(join(req, "schema.json"), JSON.stringify(schema));
  if (!keepImages) { await rm(join(req, "imagens"), { recursive: true, force: true }); await mkdir(join(req, "imagens")); }
  const remote = `/var/tmp/vorix-provab-${Date.now()}`;
  await run("scp", [...SSH, "-r", req, `${HOST}:${remote}`]);
  const t0 = Date.now();
  try {
    const out = await run("ssh", [...SSH, HOST, `node ${remoteTools}/video/codex-ask.mjs ${remote} 900000`]);
    const r = JSON.parse(out.trim().split("\n").at(-1));
    metrics.calls.push({ stage, ms: Date.now() - t0, ...r.usage });
    log(`codex ${stage}: ${Math.round((Date.now() - t0) / 1000)} s, in ${r.usage.inputTokens} (cache ${r.usage.cachedInputTokens}) out ${r.usage.outputTokens}, skills lidas [${(r.usage.skillReads ?? []).slice(0, 8).join(", ")}]`);
    await writeFile(join(work, `codex-${stage}.json`), JSON.stringify(r, null, 1));
    return r.output;
  } finally { await run("ssh", [...SSH, HOST, `rm -rf ${remote}`]).catch(() => undefined); }
}
const BANNED = [/https?:\/\//, /\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource/, /\beval\s*\(|new\s+Function/, /localStorage|indexedDB|document\.cookie/, /<iframe|<object|<embed/];
async function writeFiles(files) {
  for (const d of ["compositions"]) await rm(join(proj, d), { recursive: true, force: true });
  const issues = [];
  for (const f of files) {
    const rel = f.path.replace(/^\/+/, "");
    if (!/^(index\.html|compositions\/[A-Za-z0-9_-]+\.html|assets\/[A-Za-z0-9_-]+\.(css|js))$/.test(rel)) { issues.push(`caminho não permitido: ${f.path}`); continue; }
    for (const re of BANNED) if (re.test(f.content)) issues.push(`${rel}: padrão proibido ${re}`);
    await mkdir(dirname(join(proj, rel)), { recursive: true });
    await writeFile(join(proj, rel), f.content);
  }
  return issues;
}
// Contêiner isolado: projeto copiado para tmpfs (a pasta montada é só leitura), saída só em /out.
async function sandbox(mode, extra = "") {
  const id = `vorix-sbxhf-${Date.now()}`, base = `/var/tmp/${id}`;
  await run("ssh", [...SSH, HOST, `mkdir -p ${base}/out && chown 1000:1000 ${base}/out`]);
  await run("scp", [...SSH, "-r", proj, `${HOST}:${base}/projeto`]);
  const inner = { check: "hyperframes check --json > /out/check.json 2>/out/check.err; echo CHECK_EXIT=$?",
    snapshot: `hyperframes snapshot --at ${extra} --json > /out/snapshot.json 2>/out/snapshot.err; echo SNAP_EXIT=$?; cp -r .hyperframes /out/hf 2>/dev/null; true`,
    render: "hyperframes render --quality looks -o /out/video.mp4 > /out/render.log 2>&1; echo RENDER_EXIT=$?" }[mode];
  const docker = `docker run --rm --name ${id} --network none --read-only --tmpfs /tmp:rw,exec,size=3g --tmpfs /home/node/w:rw,exec,size=4g,uid=1000,gid=1000 --shm-size 1g --cpus 2 --memory 3g --memory-swap 3g --pids-limit 512 --cap-drop ALL --security-opt no-new-privileges -e HOME=/home/node -e HYPERFRAMES_RENDER_LOCK_DIR=/home/node/w/.locks -e DO_NOT_TRACK=1 -e HYPERFRAMES_TELEMETRY=0 -v ${base}/projeto:/projeto:ro -v ${base}/out:/out:rw ${IMAGE} sh -c "mkdir -p /home/node/w/.locks && chmod 700 /home/node/w/.locks && cp -r /projeto /home/node/w/p && cd /home/node/w/p && ${inner.replace(/"/g, '\\"')}"`;
  const stats = `(for i in $(seq 1 900); do docker stats --no-stream --format '{{.CPUPerc}} {{.MemUsage}}' ${id} >> ${base}/stats.txt 2>/dev/null; [ -f ${base}/done ] && break; sleep 2; done) >/dev/null 2>&1 &`;
  const t0 = Date.now();
  let res = "", err;
  try { res = await run("ssh", [...SSH, HOST, `${stats} timeout 1500 ${docker}; c=$?; touch ${base}/done; exit $c`]); } catch (e) { err = e; }
  const statsTxt = await run("ssh", [...SSH, HOST, `cat ${base}/stats.txt 2>/dev/null; true`]);
  const cpus = [...statsTxt.matchAll(/([\d.]+)%/g)].map((m) => Number(m[1])), mems = [...statsTxt.matchAll(/([\d.]+)(MiB|GiB)\s*\//g)].map((m) => Number(m[1]) * (m[2] === "GiB" ? 1024 : 1));
  const local = join(work, `out-${mode}-${Date.now()}`);
  await run("scp", [...SSH, "-r", `${HOST}:${base}/out`, local]).catch(() => undefined);
  await run("ssh", [...SSH, HOST, `rm -rf ${base}; docker rm -f ${id} >/dev/null 2>&1; true`]);
  const entry = { mode, ms: Date.now() - t0, ok: !err && !/EXIT=[1-9]/.test(res), out: res.trim().slice(-200), peakCpuPercent: cpus.length ? Math.max(...cpus) : null, peakMemMiB: mems.length ? Math.round(Math.max(...mems)) : null, dir: local, error: err?.message?.slice(-800) };
  metrics.sandbox.push(entry);
  log(`sandbox ${mode}: ${entry.ok ? "ok" : "ERRO"} ${Math.round(entry.ms / 1000)} s, CPU ${entry.peakCpuPercent}% mem ${entry.peakMemMiB} MiB`);
  return entry;
}
const checkErrors = async (dir) => { try { const j = JSON.parse(await readFile(join(dir, "check.json"), "utf8")); const list = JSON.stringify(j).match(/"(error|message|fix)":"[^"]{0,240}"/g) ?? []; return j.ok === false || /"severity":"error"/.test(JSON.stringify(j)) ? list.slice(0, 25).join("\n") : null; } catch { return `check sem saída JSON: ${(await readFile(join(dir, "check.err"), "utf8").catch(() => "")).slice(-1200)}`; } };
const code = (files) => files.map((f) => `--- ${f.path}\n${f.content}`).join("\n");

// RESUME_FROM=<codex-*.json>: retoma do último projeto já aprovado na verificação (sem nova criação).
const resume = process.env.RESUME_FROM;
let out = resume ? JSON.parse(await readFile(join(work, resume), "utf8")).output : await codex("criacao", brief);
if (resume) for (const f of ["codex-criacao.json", "codex-verificacao-1.json", "codex-verificacao-2.json"]) { try { const r = JSON.parse(await readFile(join(work, f), "utf8")); metrics.calls.push({ stage: f.replace(/codex-|\.json/g, ""), ...r.usage }); } catch {} }
if (!resume) await writeFile(join(work, "direcao-inicial.json"), JSON.stringify(out, null, 1));
let staticIssues = await writeFiles(out.files);
let ck = staticIssues.length || resume ? null : await sandbox("check");
let problem = staticIssues.length ? `VERIFICAÇÃO ESTÁTICA: ${staticIssues.join("; ")}` : resume ? null : await checkErrors(ck.dir);
metrics.checks.push(problem ?? "ok");
for (let i = 1; problem && i <= 2; i += 1) {
  log(`correção de verificação ${i}`, { problem: problem.slice(0, 300) });
  out = await codex(`verificacao-${i}`, `${brief}\n\nO PROJETO NÃO PASSOU NA VERIFICAÇÃO (hyperframes check / regras do ambiente). Corrija e devolva TODOS os arquivos.\n${problem}\n\nPROJETO ANTERIOR:\n${code(out.files)}`, false);
  staticIssues = await writeFiles(out.files);
  ck = staticIssues.length ? null : await sandbox("check");
  problem = staticIssues.length ? `VERIFICAÇÃO ESTÁTICA: ${staticIssues.join("; ")}` : await checkErrors(ck.dir);
  metrics.checks.push(problem ?? "ok");
}
if (problem) { await writeFile(join(work, "metricas.json"), JSON.stringify(metrics, null, 1)); throw new Error(`BLOQUEADO na verificação: ${problem.slice(0, 600)}`); }
// Prévia barata: render "draft" seria o vídeo inteiro; usa snapshot em 12 instantes.
const times = Array.from({ length: 12 }, (_, i) => ((i + 0.5) * kase.seconds / 12).toFixed(2)).join(",");
const sn = await sandbox("snapshot", times);
const sharp = (await import("sharp")).default;
const pngs = (await readdir(sn.dir, { recursive: true })).filter((f) => /frame-\d+-at-[\d.]+s\.png$/.test(f)).sort().slice(0, 12);
await rm(join(req, "imagens"), { recursive: true, force: true }); await mkdir(join(req, "imagens"));
if (pngs.length) {
  const sheet = join(req, "imagens", "previa.jpg");
  await sharp({ create: { width: 6 * 294, height: 2 * 518, channels: 3, background: "#fff" } }).composite(await Promise.all(pngs.map(async (f, i) => ({ input: await sharp(join(sn.dir, f)).resize({ width: 288, height: 512, fit: "contain", background: "#000" }).toBuffer(), left: (i % 6) * 294, top: Math.floor(i / 6) * 518 })))).jpeg({ quality: 82 }).toFile(sheet);
  await copyFile(sheet, join(work, "previa-1.jpg"));
  const revised = await codex("revisao", `${brief}\n\nA imagem anexa é a PRÉVIA REAL do seu projeto (snapshots em ${times} s, esquerda→direita, linha 1 depois linha 2). Avalie com rigor de agência contra o PADRÃO e o PROIBIDO. Se estiver no nível de anúncio pago, devolva os MESMOS arquivos; se não, corrija (uma única revisão) e explique em rationale o que viu e mudou.\n\nPROJETO ATUAL:\n${code(out.files)}`);
  staticIssues = await writeFiles(revised.files);
  const ck2 = staticIssues.length ? null : await sandbox("check");
  const p2 = staticIssues.length ? staticIssues.join("; ") : await checkErrors(ck2.dir);
  if (!p2) out = revised; else { metrics.errors.push(`revisão descartada: ${p2.slice(0, 300)}`); await writeFiles(out.files); }
} else metrics.errors.push(`prévia sem quadros (snapshot): ${(sn.out || sn.error || "").slice(0, 300)}`);
const fin = await sandbox("render");
await cp(proj, join(work, "codigo-final"), { recursive: true, filter: (s) => !/\.(mp4|ttf|png)$/.test(s) && !s.includes("vendor") });
await writeFile(join(work, "metricas.json"), JSON.stringify(metrics, null, 1));
if (!fin.ok) throw new Error(`BLOQUEADO: render final falhou ${fin.out} ${fin.error ?? ""}`);
await copyFile(join(fin.dir, "video.mp4"), join(work, "video-mudo.mp4"));
console.log(JSON.stringify({ ok: true, video: join(work, "video-mudo.mp4") }));
