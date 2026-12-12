/**
 * ARQUITETURA CRIATIVA UNIFICADA — PROVA EXPERIMENTAL (12/12/2026). Isolada: roda numa CÓPIA do motor (nunca em
 * /opt/vorix-editorial), com a imagem experimental (zuno-video-worker:exp-unificado), sem timer e sem tocar no piloto.
 *
 * O que muda em relação ao caminho atual: UM agente (Claude Opus, estúdio isolado) conhece o acervo inteiro e faz conceito,
 * storyboard, prévia, código, análise do movimento e acabamento numa sessão contínua — sem Diretor separado, sem direção
 * descartada, sem "execute — não troque", sem autoaprovação artística. O que se mantém: pesquisa empresarial, fatos,
 * autorização comercial, materiais oficiais, locução (VoxCPM2), render isolado, medições técnicas, worker/Quality Gate e o
 * envio SOMENTE PARA APROVAÇÃO (nada agenda nem publica). Sem pacote de refação: reprovação com motivo = refação manual.
 *
 * Uso: VORIX_VIDEO_IMAGE=zuno-video-worker:exp-unificado VORIX_CLAUDE_MODEL=claude-opus-5-5 VORIX_VOICE_ENGINE=voxcpm2 \
 *      node experimental/unified-video.mjs <workspace> <pauta> [--enviar]
 */
import { spawn } from "node:child_process";
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const base = resolve(here, "..");
const [workspaceId, ideaRef, ...flags] = process.argv.slice(2);
const deliver = flags.includes("--enviar");
const IMAGE = process.env.VORIX_VIDEO_IMAGE ?? "";
const MODEL = process.env.VORIX_CLAUDE_MODEL ?? "";
if (!workspaceId || !ideaRef) throw new Error("Uso: node experimental/unified-video.mjs <workspace> <pauta> [--enviar]");
if (!/exp/.test(IMAGE)) throw new Error("Prova experimental exige a imagem experimental (VORIX_VIDEO_IMAGE=…:exp-unificado)");
if (!MODEL) throw new Error("VORIX_CLAUDE_MODEL obrigatório (mesmo modelo principal da produção anterior)");
if (base.startsWith("/opt/vorix-editorial")) throw new Error("Prova experimental não roda na pasta de produção do motor");

const imp = (rel) => import(pathToFileURL(join(base, rel)).href);
const host = await imp("programmatic-video-host.mjs");
const lib = (n) => imp(`lib/${n}`);
const { checkComposition, EXPERIMENTAL_IMPORTS } = await lib("composition-check.js");
const { reviewRender } = await lib("programmatic-production.js");
const { copyNumbersCheck, sceneTimesFromSpeech, directedTimeline, spokenNumbers, timingModule } = await lib("programmatic-brief.js");
const { creativeIndicators } = await lib("creative-indicators.js");
const { programmaticChecks } = await lib("programmatic-finish.js");
const briefing = await imp("programmatic-briefing.mjs");
const { researchFacts, photoStores } = await imp("editorial-research.mjs");
const { claudeAsk, CLAUDE } = await imp("claude-ask.mjs");
const { withCommercialRights } = await imp("commercial-rights.mjs");
const { loadBrandVoice } = await imp("brand-voice.mjs");
const { factsAllowedByIdea } = await imp("video-director.mjs");
const { STUDIO } = await imp("programmatic-studio.mjs");
const P = await import(pathToFileURL(join(here, "unified-prompts.mjs")).href);

const T0 = Date.now();
const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
const RUN = `/var/tmp/vorix-exp/run-${stamp}`;
const log = (step, detail) => console.error(JSON.stringify({ t: new Date().toISOString(), step, ...(detail !== undefined ? { detail } : {}) }));
const report = { experiment: "arquitetura criativa unificada", run: RUN, workspaceId, idea: ideaRef, model: MODEL, image: IMAGE, limits: P.LIMITS, stages: [], ai: [], renders: { previewsBySession: [], finals: 0 }, corrections: [], notes: [] };
const saveReport = () => writeFile(join(RUN, "relatorio.json"), JSON.stringify({ ...report, totalMs: Date.now() - T0 }, null, 1));
async function stage(name, fn) {
  const t = Date.now();
  log(`início: ${name}`);
  try { const r = await fn(); report.stages.push({ name, ms: Date.now() - t, ok: true }); await saveReport(); return r; }
  catch (e) { report.stages.push({ name, ms: Date.now() - t, ok: false, error: String(e?.message ?? e).slice(0, 600) }); await saveReport(); throw e; }
}
const spentUsd = () => report.ai.reduce((a, c) => a + (c.costUSD ?? 0), 0);

// ---------------------------------------------------------------- backend (container da API, mesma ação do piloto)
const backend = await readFile(join(base, "codex-social-backend.mjs"), "utf8");
function processOutput(program, args, stdin, timeout) {
  return new Promise((ok, fail) => {
    const child = spawn(program, args, { stdio: ["pipe", "pipe", "pipe"] });
    const out = [], err = [];
    const timer = setTimeout(() => { child.kill(); fail(new Error(`Tempo limite em ${program}`)); }, timeout);
    child.stdout.on("data", (b) => out.push(b)); child.stderr.on("data", (b) => err.push(b));
    child.stdin.on("error", () => undefined);
    child.once("close", (code) => { clearTimeout(timer); code === 0 ? ok(Buffer.concat(out).toString("utf8").trim()) : fail(new Error(Buffer.concat(err).toString("utf8").trim().split("\n").slice(-5).join("\n") || `código ${code}`)); });
    child.stdin.end(stdin);
  });
}
async function callContainer(request) {
  const response = await processOutput("docker", ["exec", "-i", "zuno-zuno-api-1", "node", "--input-type=module"], `const request = ${JSON.stringify(await withCommercialRights(request))};\n${backend}`, 300000);
  return JSON.parse(response.split("\n").at(-1));
}
async function waitVersion(versionId, timeoutMs = 40 * 60000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const s = await callContainer({ workspaceId, action: "video_status", versionId });
    if (!["queued", "planning", "rendering", "verifying"].includes(s.status)) return ["ready_for_review", "needs_revision"].includes(s.status) ? callContainer({ workspaceId, action: "video_status", versionId, withMedia: true }) : s;
    if (Date.now() > deadline) throw new Error("versão não ficou pronta na fila do worker");
    await new Promise((r) => setTimeout(r, 20000));
  }
}
async function fetchKeys(keys) {
  const out = new Map();
  for (let i = 0; i < keys.length; i += 10) {
    const got = await callContainer({ workspaceId, action: "video_material_bytes", keys: keys.slice(i, i + 10) });
    for (const f of got.files ?? []) out.set(f.key, Buffer.from(f.data, "base64"));
  }
  return out;
}
const ext = (b, key = "") => (b[0] === 0xff && b[1] === 0xd8 ? ".jpg" : b.subarray(0, 4).toString("hex") === "89504e47" ? ".png" : b.subarray(8, 12).toString("latin1") === "WEBP" ? ".webp" : b.subarray(4, 8).toString("latin1") === "ftyp" ? ".mp4" : (key.match(/\.[a-z0-9]+$/i)?.[0] ?? ""));
const slug = (s) => String(s).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24);

// ---------------------------------------------------------------- sessão do agente unificado (estúdio isolado + --resume)
function run(cmd, args, { timeoutMs, input, env } = {}) {
  return new Promise((ok) => {
    const p = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"], ...(env ? { env } : {}) });
    const o = [], e = [];
    const timer = setTimeout(() => p.kill("SIGKILL"), timeoutMs ?? 120000);
    p.stdout.on("data", (b) => o.push(b)); p.stderr.on("data", (b) => e.push(b));
    p.stdin.on("error", () => undefined); p.stdin.end(input ?? "");
    p.on("close", (code) => { clearTimeout(timer); ok({ code, stdout: Buffer.concat(o).toString(), stderr: Buffer.concat(e).toString() }); });
  });
}
export function sessionArgs({ id, kit, out, home, schema, limits, resume, cpus = "4" }) {
  return ["run", "--rm", "-i", "--name", id, "--network", STUDIO.network, "--read-only", "--tmpfs", "/tmp:rw,exec,size=4g", "--shm-size", "1g",
    "--cpus", cpus, "--memory", "5g", "--memory-swap", "5g", "--pids-limit", "1024", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
    "--user", `${STUDIO.uid}:${STUDIO.uid}`, "-w", "/kit", "-e", "HOME=/home/estudio", "-e", "CLAUDE_CONFIG_DIR=/home/estudio/.claude",
    "-e", `HTTPS_PROXY=${STUDIO.proxy}`, "-e", `HTTP_PROXY=${STUDIO.proxy}`, "-e", "NO_PROXY=localhost,127.0.0.1", "-e", "DISABLE_AUTOUPDATER=1",
    "-e", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1", "-e", "CLAUDE_CODE_OAUTH_TOKEN", "-e", `RENDER_CONCURRENCY=${Math.max(1, Number(cpus) - 1)}`,
    "-e", "BASH_DEFAULT_TIMEOUT_MS=600000", "-e", "BASH_MAX_TIMEOUT_MS=900000",
    "-v", `${kit}:/kit:rw`, "-v", `${out}:/out:rw`, "-v", `${home}:/home/estudio:rw`, "-v", `${STUDIO.tools}:/opt/claude-tools:ro`,
    "--entrypoint", "/opt/claude-tools/node_modules/.bin/claude", IMAGE,
    "-p", "--output-format", "json", "--json-schema", JSON.stringify(schema), "--permission-mode", "bypassPermissions", "--strict-mcp-config",
    "--max-turns", String(limits.turns), "--max-budget-usd", String(limits.budgetUsd), "--disallowedTools", "WebSearch,WebFetch,Task,Agent", "--model", MODEL,
    ...(resume ? ["--resume", resume] : [])];
}
async function session(name, { kit, out, home, prompt, schema, limits, resume }) {
  if (spentUsd() >= P.LIMITS.totalUsd) throw new Error(`teto total da prova atingido (US$ ${spentUsd().toFixed(2)} de equivalente)`);
  const token = (await readFile(CLAUDE.token, "utf8").catch(() => "")).trim();
  if (!token) throw new Error("sem credencial do Claude no servidor");
  await run("chown", ["-R", `${STUDIO.uid}:${STUDIO.uid}`, kit, out, home], { timeoutMs: 120000 });
  const id = `vorix-sbx-unificado-${slug(name)}-${Date.now()}`;
  const t0 = Date.now();
  await writeFile(join(RUN, "dossie", `${slug(name)}-prompt.txt`), prompt);
  const r = await run("timeout", [String(limits.minutes * 60), "docker", ...sessionArgs({ id, kit, out, home, schema, limits, resume })],
    { timeoutMs: limits.minutes * 60000 + 90000, input: prompt, env: { PATH: process.env.PATH ?? "/usr/bin:/bin", CLAUDE_CODE_OAUTH_TOKEN: token } });
  await run("docker", ["rm", "-f", id], { timeoutMs: 30000 });
  let res; try { res = JSON.parse(r.stdout.trim().split("\n").filter((l) => l.startsWith("{")).at(-1) ?? "null"); } catch { res = null; }
  const output = res?.structured_output ?? (() => { try { return JSON.parse(res?.result ?? "null"); } catch { return null; } })();
  const usage = P.sessionUsage(res, Date.now() - t0);
  report.ai.push({ step: name, kind: "sessão do agente unificado", calls: 1, ...(usage ?? { input: null, output: null, note: "sem medição (sessão sem resposta)" }) });
  await writeFile(join(RUN, "dossie", `${slug(name)}-saida.json`), JSON.stringify({ output, subtype: res?.subtype, is_error: res?.is_error, session: res?.session_id, stderr: r.stderr.slice(-2000) }, null, 1));
  log(`sessão ${name}`, { ms: Date.now() - t0, turns: usage?.turns, input: usage?.input, cached: usage?.cached, output: usage?.output, usd: usage?.costUSD, stop: res?.subtype });
  return { output, sessionId: res?.session_id ?? resume, res, usage, stderr: r.stderr };
}

/** Arquivos da composição escritos pelo agente (src/video). */
async function compositionFiles(kit) {
  const files = [];
  const walk = async (dir, rel = "") => { for (const e of await readdir(join(dir, rel), { withFileTypes: true })) { const p = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) await walk(dir, p); else if (/\.tsx?$/.test(e.name)) files.push({ path: `src/video/${p}`, content: await readFile(join(dir, p), "utf8") }); } };
  if (existsSync(join(kit, "src", "video"))) await walk(join(kit, "src", "video"));
  return files;
}

/** Render final em resolução cheia (mesmo executor do piloto, imagem experimental) + medições. */
async function renderFinal(kit, tag) {
  const out = join(RUN, `final-${tag}`);
  await rm(out, { recursive: true, force: true }); await mkdir(out, { recursive: true });
  await run("chown", ["-R", "1000:1000", out]);
  const r = await host.isolatedRun({ name: `final-${tag}`, mounts: [{ host: kit, at: "/kit" }, { host: out, at: "/out", rw: true }], args: ["/kit/render.mjs", "final"], env: { RENDER_CONCURRENCY: "3", OMP_NUM_THREADS: "4" }, memory: "5g", timeoutMs: 1_800_000 });
  report.renders.finals += 1;
  if (r.result?.ok !== true) throw new Error(`render final falhou: ${r.result?.error ?? r.stderr.slice(-400)}`);
  const luma = JSON.parse(await readFile(join(out, "luma.json"), "utf8"));
  const layout = existsSync(join(out, "layout.json")) ? JSON.parse(await readFile(join(out, "layout.json"), "utf8")) : undefined;
  return { ok: true, video: join(out, "video.mp4"), luma, ...(layout ? { layout } : {}), ms: r.ms };
}
async function motionFacts(kit, tag) {
  const out = join(RUN, `movimento-${tag}`);
  await rm(out, { recursive: true, force: true }); await mkdir(out, { recursive: true });
  await run("chown", ["-R", "1000:1000", out]);
  const r = await host.isolatedRun({ name: `movimento-${tag}`, mounts: [{ host: kit, at: "/kit" }, { host: out, at: "/out", rw: true }], args: ["/kit/ferramentas/movimento.mjs"], env: { RENDER_CONCURRENCY: "3" }, memory: "5g", timeoutMs: 1_200_000 });
  return r.result?.ok ? JSON.parse(await readFile(join(out, "movimento", "relatorio.json"), "utf8")) : { ok: false, error: r.result?.error ?? r.stderr.slice(-300) };
}

// ==================================================================================================== prova
await mkdir(join(RUN, "dossie"), { recursive: true });
log("prova", { RUN, workspaceId, ideaRef, IMAGE, MODEL, deliver });
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());

const selection = await stage("pauta e contexto (backend, só leitura)", () => callContainer({ workspaceId, action: "video_select", date: today, onlyIdea: ideaRef }));
if (selection.empty || !selection.idea) throw new Error("pauta não encontrada");
const idea = selection.idea;
report.ideaTitle = idea.title;

// 1) PESQUISA EMPRESARIAL (mesma do piloto) + fatos filtrados pela pauta.
const LIGHT = process.env.VORIX_RESEARCH_MODEL || "claude-sonnet-5-5";
const researchAll = await stage("pesquisa empresarial", () => researchFacts(selection, idea, [], { medium: "vídeo", model: LIGHT, ask: async (args) => { const r = await claudeAsk(args); report.ai.push({ step: "pesquisa", kind: "chamada", calls: 1, model: LIGHT, input: r?.usage?.inputTokens ?? null, cached: r?.usage?.cachedInputTokens ?? null, output: r?.usage?.outputTokens ?? null, ms: r?.ms ?? null, costUSD: r?.usage?.costUSD ?? r?.detail?.costUSD ?? null }); return r; } }));
const { kept: research, omitted: omittedFacts } = factsAllowedByIdea(researchAll, { ...(selection.ideaFull ?? {}), ...idea });
report.research = { kept: research.map((f) => `${f.fact} [${f.source}]`), omitted: omittedFacts.map((f) => `${f.fact} — ${f.reason}`) };

// 2) ACERVO: catálogo elegível INTEIRO + telas e gravação real do site + referências + fotos da pesquisa + logo.
const acervo = join(RUN, "acervo");
const inventory = await stage("acervo: catálogo elegível", async () => {
  const inv = await callContainer({ workspaceId, action: "video_catalog_inventory" });
  await mkdir(join(acervo, "produtos"), { recursive: true });
  const bytes = await fetchKeys(inv.items.map((i) => i.key));
  const items = [];
  inv.items.forEach((it, n) => {
    const b = bytes.get(it.key);
    if (!b) return;
    const id = `P${String(n + 1).padStart(3, "0")}`;
    const file = `produtos/${id}-${it.code}-${slug(it.color)}${ext(b, it.key)}`;
    items.push({ ...it, id, file, buf: b, label: `${it.code} · ${it.color}` });
  });
  for (const it of items) await writeFile(join(acervo, it.file), it.buf);
  return { ...inv, items: items.map(({ buf, ...rest }) => rest) };
});
report.inventory = { products: inventory.products, photos: inventory.items.length, blocked: inventory.blocked, scope: inventory.scope };

const extras = [];
await stage("acervo: site, referências e pesquisa", async () => {
  await mkdir(join(acervo, "site"), { recursive: true }); await mkdir(join(acervo, "referencias"), { recursive: true }); await mkdir(join(acervo, "pesquisa"), { recursive: true });
  const screens = (selection.materials ?? []).filter((m) => m.role === "screenshot");
  const got = screens.length ? await fetchKeys(screens.map((s) => s.objectKey)) : new Map();
  screens.forEach((s, i) => { const b = got.get(s.objectKey); if (b) extras.push({ id: `S${i + 1}`, file: `site/S${i + 1}${ext(b, s.objectKey)}`, label: String(s.label ?? "captura real do site").slice(0, 60), buf: b, group: "site" }); });
  for (const e of extras) await writeFile(join(acervo, e.file), e.buf);
  if (selection.site) {
    try {
      const probe = await host.probeSite(join(RUN, "sondagem"), selection.site);
      report.siteProbe = String(probe?.title ?? "").slice(0, 120);
      const shot = await host.captureSite(join(RUN, "captura"), host.recipeFromPlan(selection.site, P.siteRecipeSteps()));
      await cp(shot.video, join(acervo, "site", "gravacao-vitrine.mp4"));
      const frames = await host.referenceFrames(join(RUN, "captura", "quadros"), [{ path: shot.video, kind: "video", label: "gravação real da vitrine do site" }]);
      if (frames[0]) await cp(frames[0].path, join(acervo, "site", "gravacao-vitrine-quadros.jpg"));
      report.siteRecording = { seconds: shot.capture.seconds, width: shot.capture.width, height: shot.capture.height };
    } catch (e) { report.notes.push(`gravação do site: ${String(e.message).slice(0, 200)}`); }
  }
  const refs = (selection.references ?? []).filter((r) => r.key).slice(0, 4);
  if (refs.length) {
    const rb = await fetchKeys(refs.map((r) => r.key));
    const local = [];
    for (const [i, r] of refs.entries()) { const b = rb.get(r.key); if (!b) continue; const p = join(RUN, "ref-bruta", `r${i + 1}${ext(b, r.key)}`); await mkdir(dirname(p), { recursive: true }); await writeFile(p, b); local.push({ path: p, kind: r.kind === "video" ? "video" : "image", label: `${r.name}${r.guidance ? ` — ${r.guidance}` : ""}`.slice(0, 200) }); }
    const frames = await host.referenceFrames(join(RUN, "ref-quadros"), local);
    for (const [i, f] of frames.entries()) { await cp(f.path, join(acervo, "referencias", `ref-${i + 1}.jpg`)); }
    report.references = frames.map((f) => f.label);
  }
  let brandHost = ""; try { brandHost = new URL(selection.site).hostname.replace(/^www\./, ""); } catch { /* sem site */ }
  const stores = photoStores(selection);
  for (const img of researchAll.images ?? []) {
    try {
      const url = new URL(img.url);
      const okHost = url.protocol === "https:" && ((brandHost && (url.hostname === brandHost || url.hostname.endsWith(`.${brandHost}`))) || stores.some((d) => url.hostname === d || url.hostname.endsWith(`.${d}`)));
      if (!okHost) continue;
      const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20000), headers: { "user-agent": "Mozilla/5.0 (compatible; VorixBot/1.0)" } });
      const b = Buffer.from(await res.arrayBuffer());
      const e = ext(b);
      if (!res.ok || ![".jpg", ".png", ".webp"].includes(e) || b.length < 5000) continue;
      const n = extras.filter((x) => x.group === "pesquisa").length + 1;
      const file = `pesquisa/W${n}${e}`;
      await writeFile(join(acervo, file), b);
      extras.push({ id: `W${n}`, file, label: String(img.what).slice(0, 60), group: "pesquisa", source: img.page });
      if (n >= 3) break;
    } catch { /* foto inválida: segue */ }
  }
});

// Inventário visual navegável (contêiner isolado, sharp).
await stage("acervo: inventário visual", async () => {
  // Dois níveis: RESUMO (um produto por miniatura: visão do catálogo em ~3 páginas) e CORES (todas as fotos, sob demanda).
  const byCode = new Map();
  for (const i of inventory.items) byCode.set(i.code, [...(byCode.get(i.code) ?? []), i]);
  const resumo = [...byCode.values()].map((list) => ({ id: list[0].id, file: list[0].file, label: `${list[0].code} · ${list.length} cor(es)`, group: "resumo" }));
  const items = [...resumo, ...inventory.items.map((i) => ({ id: i.id, file: i.file, label: `${i.code} · ${i.color}`, group: "cores" })), ...extras.map((e) => ({ id: e.id, file: e.file, label: e.label, group: e.group }))];
  await writeFile(join(acervo, "itens.json"), JSON.stringify(items));
  const out = join(RUN, "inventario"); await mkdir(out, { recursive: true });
  await cp(join(here, "kit", "inventario.mjs"), join(RUN, "inventario.mjs"));
  await run("chown", ["-R", "1000:1000", out]);
  const r = await host.isolatedRun({ name: "inventario", mounts: [{ host: join(RUN, "inventario.mjs"), at: "/job/inventario.mjs" }, { host: join(acervo, "itens.json"), at: "/job/itens.json" }, { host: acervo, at: "/job/acervo" }, { host: out, at: "/out", rw: true }], args: ["/job/inventario.mjs", "/job/itens.json", "/job/acervo", "/out"], memory: "3g", timeoutMs: 600000 });
  if (r.result?.ok !== true) throw new Error(`inventário: ${r.result?.error ?? r.stderr.slice(-300)}`);
  for (const f of await readdir(out)) await cp(join(out, f), join(acervo, f));
  report.inventory.pages = r.result.pages.length;
});

// 3) BRIEFING (mesmo construtor do piloto) + fatos de preço do cadastro + kit do job (logo preparado pelo worker).
const audioSettings = selection.audio ?? { narration: "auto", voice: "auto", music: { mode: "auto" } };
const logoKey = selection.logo?.objectKey;
const logoBytes = logoKey ? (await fetchKeys([logoKey])).get(logoKey) : undefined;
const logoPath = join(RUN, `logo${logoBytes ? ext(logoBytes, logoKey) : ".png"}`);
if (logoBytes) await writeFile(logoPath, logoBytes);
const built = briefing.buildProgrammaticBrief({ selection, idea, ideaFull: selection.ideaFull ?? {}, profile: selection.profile, concept: undefined, materials: [], audio: audioSettings, musicCatalog: selection.musicCatalog ?? [], seconds: 20, narration: true, lessons: selection.lessons ?? [] });
const brief = built.brief;
brief.facts = [...brief.facts, ...P.priceFacts(inventory.items, selection.brand), ...research.map((f) => `${f.fact} (fonte: ${f.source}${f.seenAt ? `, visto em ${f.seenAt}` : ""})`.slice(0, 600))];
const tone = `${selection.profile?.identity?.toneOfVoice ?? selection.brandStyle?.tone ?? ""}`.toLowerCase();
const voiceProfile = await loadBrandVoice(workspaceId);
const voice = audioSettings.voice !== "auto" ? audioSettings.voice : voiceProfile ? (voiceProfile.gender === "f" ? "pf_dora" : "pm_alex") : /(tecnolog|direto|técnic|gestão)/.test(tone) ? "pm_alex" : "pf_dora";
report.voice = { voice, brandVoice: Boolean(voiceProfile), engine: process.env.VORIX_VOICE_ENGINE ?? "kokoro" };

const job = await stage("kit do job (materiais oficiais preparados pelo worker)", async () => {
  const j = await host.setupJob({ jobDir: join(RUN, "programatico"), brief, materials: logoBytes ? [{ id: "M1", path: logoPath, kind: "logo", label: "logo oficial da marca" }] : [], ask: async () => { throw new Error("sem direção separada na arquitetura unificada"); }, voice, ...(voiceProfile ? { voiceProfile } : {}), log });
  if (j.blocked) throw new Error(`preparo: ${j.blocked.blocked.reason}`);
  return j;
});
const kit = job.dirs.kit;
await stage("kit do agente: acervo, ferramentas, competências e briefing", async () => {
  await cp(acervo, join(kit, "acervo"), { recursive: true });
  await mkdir(join(kit, "ferramentas"), { recursive: true });
  await cp(join(here, "kit", "movimento.mjs"), join(kit, "ferramentas", "movimento.mjs"));
  await cp(join(here, "kit", "FERRAMENTAS.md"), join(kit, "FERRAMENTAS.md"));
  const skills = existsSync(join(base, "video-skills")) ? join(base, "video-skills") : undefined;
  if (skills) {
    await cp(skills, join(kit, "competencias"), { recursive: true });
    const names = (await readdir(skills, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
    await writeFile(join(kit, "competencias", "INDICE.md"), `# Competências (referências de ofício, em inglês — abra só a que for útil)\n${names.map((n) => `- ${n}/SKILL.md`).join("\n")}\n`);
  }
  const acervoText = [
    `- ${inventory.items.length} fotos oficiais de ${inventory.products} produtos elegíveis, uma por cor (${inventory.scope}).`,
    "  - Visão do catálogo (um produto por miniatura): /kit/acervo/inventario-resumo-*.jpg.",
    "  - Todas as cores, sob demanda: /kit/acervo/inventario-cores-*.jpg.",
    "  - Id, cor e resolução real de cada foto: /kit/acervo/inventario.json. Originais em /kit/acervo/produtos/ (nome começa pelo id).",
    extras.some((e) => e.group === "site") ? `- Capturas reais do site: ${extras.filter((e) => e.group === "site").map((e) => `/kit/acervo/${e.file} (${e.label})`).join(" · ")}` : "",
    report.siteRecording ? `- Gravação real da vitrine do site: /kit/acervo/site/gravacao-vitrine.mp4 (${report.siteRecording.seconds}s, ${report.siteRecording.width}×${report.siteRecording.height}); quadros: /kit/acervo/site/gravacao-vitrine-quadros.jpg` : "",
    extras.some((e) => e.group === "pesquisa") ? `- Fotos da pesquisa (licença verificada pela origem): ${extras.filter((e) => e.group === "pesquisa").map((e) => `/kit/acervo/${e.file} — ${e.label}`).join(" · ")}` : "",
    report.references?.length ? `- Referências da marca: /kit/acervo/referencias/ (${report.references.join(" | ")})` : "",
    "- Logo oficial: /kit/public/M1.png.",
  ].filter(Boolean).join("\n");
  await writeFile(join(kit, "BRIEFING.md"), P.briefingMarkdown({ brief, idea, facts: brief.facts, rights: `Autorização comercial registrada: ${inventory.scope}. Uso pago e outros canais não estão autorizados.`, music: brief.music?.catalog ?? [], references: report.references ?? [], lessons: brief.lessons ?? [], acervo: acervoText, omittedFacts }));
  await cp(join(kit, "BRIEFING.md"), join(RUN, "dossie", "BRIEFING.md"));
  await mkdir(join(kit, "src", "video"), { recursive: true });
});
const out = join(RUN, "estudio-out"), home = join(RUN, "estudio-home");
await mkdir(out, { recursive: true }); await mkdir(home, { recursive: true });

// 4) ETAPA 1 — conhecer o acervo, conceber, storyboard e prévia econômica validada (agente unificado).
let s1 = await stage("etapa 1: conceito, storyboard e prévia (agente unificado)", () => session("etapa 1", { kit, out, home, prompt: P.promptEtapa1({ brand: selection.brand, idea: { title: idea.title, message: brief.idea?.message, cta: brief.idea?.cta } }), schema: P.SCHEMA_ETAPA1, limits: P.LIMITS.etapa1 }));
if (!s1.output?.storyboard?.length) throw new Error(`etapa 1 sem storyboard (${s1.res?.subtype ?? "sem resposta"}): ${String(s1.res?.result ?? s1.stderr).slice(0, 300)}`);
let plan = s1.output;
const copyOf = (p, screen = []) => ({ hook: p.concept.hook, cta: brief.idea?.cta ?? "", scenes: [...p.storyboard.map((s) => ({ headline: s.onScreenText, voice: s.voice })), ...screen.map((t) => ({ headline: t, voice: "" }))] });
let numbers = copyNumbersCheck(copyOf(plan), brief.facts);
if (numbers.unknown.length) {
  const fix = await stage("etapa 1: fatos do roteiro", () => session("fatos do roteiro", { kit, out, home, prompt: P.promptFatos({ unknown: numbers.unknown }), schema: P.SCHEMA_ETAPA1, limits: P.LIMITS.fatos, resume: s1.sessionId }));
  if (fix.output?.storyboard?.length) { plan = fix.output; s1 = { ...s1, sessionId: fix.sessionId ?? s1.sessionId }; }
  numbers = copyNumbersCheck(copyOf(plan), brief.facts);
  report.corrections.push({ stage: "fatos do roteiro", before: numbers.unknown, ok: !numbers.unknown.length });
  if (numbers.unknown.length) throw new Error(`roteiro com número fora dos FATOS: ${numbers.unknown.join(", ")}`);
}
report.concept = plan.concept; report.storyboard = plan.storyboard; report.etapa1 = { materials: plan.materials, tools: plan.tools, previewRenders: plan.previewRenders, selfCritique: plan.selfCritique, limitations: plan.limitations };

// 5) LOCUÇÃO (mesmo motor e mesmas regras de tempo do piloto) + timeline dirigida pelos segundos do storyboard.
const voices = plan.storyboard.map((s) => spokenNumbers(s.voice.trim())).filter(Boolean);
const narration = await stage("locução (VoxCPM2) e tempos", async () => {
  const n = await job.ports.narrateWith(voices, voice);
  let total = Math.max(8, Math.min(30, Math.ceil(((n.words.at(-1)?.end ?? n.seconds) + 1.6) * 2) / 2));
  let times = sceneTimesFromSpeech(voices, n.words, total);
  let audio = n.audio, words = n.words;
  const planned = plan.storyboard.map((s) => (s.seconds > 0 ? s.seconds : undefined));
  const counts = voices.map((v) => v.split(/\s+/).filter(Boolean).length);
  let k = 0;
  const lines = counts.map((c) => { const ws = n.words.slice(k, k + c); k += c; return { from: Math.max(0, (ws[0]?.start ?? 0) - 0.04), to: (ws.at(-1)?.end ?? ws[0]?.end ?? 0) + 0.06 }; });
  const dt = directedTimeline(lines, planned, { maxTotal: Math.max(25, total) + 3 });
  if (dt.shots.some((x, i) => (x.end - x.start) - ((times[i]?.end ?? 0) - (times[i]?.start ?? 0)) > 0.4) || dt.total > total + 0.4) {
    const re = await job.ports.respace(n.audio, dt.placements, dt.total);
    const shift = (w, i) => { const pl = dt.placements[i]; return { start: +(w.start - pl.from + pl.at).toFixed(3), end: +(w.end - pl.from + pl.at).toFixed(3) }; };
    let j = 0;
    words = counts.flatMap((c, i) => { const ws = n.words.slice(j, j + c); j += c; return ws.map((w) => ({ ...w, ...shift(w, i) })); });
    times = dt.shots.map((x, i) => ({ scene: i, start: x.start, end: x.end, voice: voices[i] }));
    audio = re.audio; total = dt.total;
    report.notes.push(`timeline dirigida pelo storyboard: ${dt.shots.map((x) => (x.end - x.start).toFixed(1)).join(" / ")} s`);
  }
  return { audio, seconds: total, words, coverage: n.coverage, script: voices.join(" "), engine: n.engine, model: n.model, ...(n.natural ? { natural: n.natural } : {}), ...(n.hold ? { hold: n.hold } : {}), times };
});
const seconds = narration.seconds, sceneTimes = narration.times;
await writeFile(join(kit, "src", "lib", "vorix", "timing.ts"), timingModule(sceneTimes, seconds, []));
await mkdir(join(kit, "public", "audio"), { recursive: true });
await cp(narration.audio, join(kit, "public", "audio", "locucao.wav"));
const decided = briefing.resolveMusic(audioSettings.music ?? { mode: "auto" }, { choice: plan.music.choice, reason: plan.music.reason }, selection.musicCatalog ?? []);
const music = decided.music;
report.narration = { seconds, coverage: narration.coverage, engine: narration.engine, model: narration.model, hold: narration.hold ?? null };
report.music = decided;

// 6) ETAPA 2 — mesma sessão: finalizar sobre a voz real.
const s2 = await stage("etapa 2: finalização sobre a voz (mesma sessão)", () => session("etapa 2", { kit, out, home, prompt: P.promptEtapa2({ words: narration.words, times: sceneTimes, seconds, music: music.mode === "library" ? `${music.trackId} (mixada depois pelo worker)` : music.mode === "none" ? "nenhuma" : "composta pelo worker" }), schema: P.SCHEMA_ETAPA2, limits: P.LIMITS.etapa2, resume: s1.sessionId }));
let final2 = s2.output;
report.etapa2 = final2;

// 7) CONTROLE TÉCNICO FINAL (resolução cheia): composição, render, medições, fatos na tela. Uma correção na mesma sessão.
const textCtx = { cta: brief.idea?.cta, brand: selection.brand, logoFiles: ["M1.png"], internalCodes: [...new Set(inventory.items.map((i) => i.code))], materials: [] };
async function technical(tag) {
  const files = await compositionFiles(kit);
  const st = checkComposition(files, { extraImports: EXPERIMENTAL_IMPORTS, maxFiles: 12 });
  if (!st.ok) return { files, blocking: st.issues.map((i) => `código: ${i}`), render: null };
  const render = await renderFinal(kit, tag);
  const rv = reviewRender(render, { seconds, words: narration.words, sceneTimes, text: textCtx });
  const nums = copyNumbersCheck(copyOf(plan, final2?.onScreenText ?? []), brief.facts);
  const p = { seconds, audio: { narration: true, voice, music }, narration: { script: narration.script, words: narration.words, seconds, coverage: narration.coverage }, sceneTimes, transitions: { dips: rv.dips, measured: rv.measured }, ...(rv.review ? { review: rv.review } : {}), copy: copyOf(plan) };
  const gate = programmaticChecks({ p }).filter((c) => c.status === "fail" && !/^audio|music|narration|loud|heard/i.test(c.id));
  const blocking = [...gate.map((c) => `${c.label}: ${c.detail}`), ...nums.unknown.map((n) => `número "${n}" na tela/voz fora dos FATOS`), ...nums.codes.map((c) => `provável código interno na tela: ${c}`)];
  return { files, render, rv, nums, gate, blocking, alerts: (rv.review?.problems ?? []).filter((x) => !blocking.some((b) => b.includes(x.slice(0, 40)))) };
}
let tech = await stage("controle técnico final", () => technical("1"));
report.technical = [{ round: 1, blocking: tech.blocking, alerts: tech.alerts }];
if (tech.blocking.length && P.LIMITS.correcao.rounds > 0) {
  const s3 = await stage("correção técnica (mesma sessão)", () => session("correcao tecnica", { kit, out, home, prompt: P.promptCorrecao({ problems: tech.blocking }), schema: P.SCHEMA_ETAPA2, limits: P.LIMITS.correcao, resume: s2.sessionId ?? s1.sessionId }));
  if (s3.output) final2 = { ...final2, ...s3.output, conceptEvolution: [final2?.conceptEvolution, s3.output.conceptEvolution].filter(Boolean).join(" · ") };
  const before = tech.blocking;
  tech = await stage("controle técnico final (depois da correção)", () => technical("2"));
  report.corrections.push({ stage: "correção técnica", before, after: tech.blocking });
  report.technical.push({ round: 2, blocking: tech.blocking, alerts: tech.alerts });
}
report.etapa2Final = final2;

// 8) FATOS DE MOVIMENTO E INDICADORES (sem IA, sem exceção por palavra) — informação para a pessoa, não nota.
report.motion = await stage("fatos do movimento (sequência densa do filme final)", () => motionFacts(kit, "final"));
const publicFiles = (await readdir(join(kit, "public"), { withFileTypes: true })).filter((d) => d.isFile() && /\.(png|jpe?g|webp|mp4)$/i.test(d.name)).map((d) => ({ file: d.name, kind: /^M1\./.test(d.name) ? "logo" : "image" }));
report.indicators = creativeIndicators({ files: tech.files, sceneTimes, materials: publicFiles, concept: { name: plan.concept.name, idea: plan.concept.idea, visualDevice: plan.concept.visualDevice } });
report.materialsInRender = publicFiles.map((f) => f.file);
report.code = { files: tech.files.map((f) => ({ path: f.path, lines: f.content.split("\n").length })), imports: [...new Set(tech.files.flatMap((f) => [...f.content.matchAll(/from\s+["']([^"'.][^"']*)["']/g)].map((m) => m[1])))] };
await mkdir(join(RUN, "codigo"), { recursive: true });
for (const f of tech.files) { await mkdir(dirname(join(RUN, "codigo", f.path)), { recursive: true }); await writeFile(join(RUN, "codigo", f.path), f.content); }
await saveReport();
if (!tech.render || tech.blocking.length) {
  report.delivery = { sent: false, reason: `controle técnico: ${tech.blocking.join(" | ").slice(0, 600)}` };
  await saveReport();
  log("fim sem envio", report.delivery);
  process.exit(2);
}
await cp(tech.render.video, join(RUN, "video-mudo-final.mp4"));

// 9) ENTREGA pelo fluxo existente (worker fecha áudio e Quality Gate; SOMENTE APROVAÇÃO). Sem pacote de refação.
if (!deliver) { report.delivery = { sent: false, reason: "execução sem --enviar" }; await saveReport(); process.exit(0); }
await stage("entrega: worker (áudio + Quality Gate) e pedido somente aprovação", async () => {
  const usageSum = report.ai.reduce((a, c) => ({ calls: a.calls + (c.calls ?? 1), inputTokens: a.inputTokens + (c.input ?? 0), cachedInputTokens: a.cachedInputTokens + (c.cached ?? 0), outputTokens: a.outputTokens + (c.output ?? 0), aiMs: a.aiMs + (c.ms ?? 0) }), { calls: 0, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, aiMs: 0 });
  const result = {
    video: tech.render.video, seconds, sceneTimes,
    narration: { audio: narration.audio, seconds, words: narration.words, coverage: narration.coverage, script: narration.script, engine: narration.engine, model: narration.model, ...(narration.natural ? { natural: narration.natural } : {}), ...(narration.hold ? { hold: narration.hold } : {}) },
    copy: { ...copyOf(plan), benefit: plan.concept.idea }, code: tech.files, usage: usageSum,
    transitions: { dips: tech.rv.dips, measured: tech.rv.measured }, ...(tech.rv.review ? { review: tech.rv.review } : {}), copyCheck: tech.nums,
    notes: ["PROVA EXPERIMENTAL — arquitetura criativa unificada (agente único, sessão contínua)", ...report.notes].slice(0, 10),
    prepared: { materials: job.prepared.materials }, critique: `${final2?.weaknesses ?? ""}`.slice(0, 1500),
    indicators: report.indicators,
  };
  const mp4 = await host.packageForQueue(join(RUN, "programatico"), result);
  const uploaded = await callContainer({ workspaceId, action: "video_upload_media", ideaId: idea.id, data: (await readFile(mp4)).toString("base64") });
  const draft = host.programmaticDraft(result, { audio: { ...audioSettings, music }, voice, sourceSha: uploaded.sha256, extra: { concept: { name: plan.concept.name, idea: plan.concept.idea, experimental: "arquitetura unificada" }, music: decided, internal: brief.internal } });
  draft.programmatic.sourceKey = uploaded.objectKey;
  const queued = await callContainer({ workspaceId, action: "video_queue", ideaId: idea.id, updatedAt: idea.updatedAt, materials: [{ objectKey: uploaded.objectKey, role: "generated_motion", label: "composição programática — prova experimental (arquitetura unificada)" }], settings: { targetDurationSeconds: seconds, editing: "dinamico", transitions: "moderadas", captions: false, music: music.mode !== "none" }, draft });
  const status = await waitVersion(queued.versionId);
  report.version = { id: queued.versionId, status: status.status, gate: status.gate?.status, failures: status.gate?.failures ?? [], sha256: status.output?.sha256 };
  await saveReport();
  if (status.status !== "ready_for_review") throw new Error(`worker: ${status.status} — ${(status.gate?.failures ?? []).join("; ") || status.error || ""}`);
  // Chave própria (outro dia de vaga): o pedido da 001 continua como está — nada é decidido em nome da pessoa.
  const slot = "2026-12-13T20:00";
  const sent = await callContainer({ workspaceId, action: "video_schedule", ideaId: idea.id, updatedAt: idea.updatedAt, versionId: status.versionId ?? queued.versionId, sha256: status.output.sha256, slot, approvalOnly: true,
    concept: `PROVA EXPERIMENTAL (arquitetura unificada): ${plan.concept.name} — ${plan.concept.idea}`.slice(0, 400) });
  report.delivery = { sent: Boolean(sent.awaitingApproval), ...sent };
});
report.totalMs = Date.now() - T0;
await saveReport();
log("fim", { totalMin: +(report.totalMs / 60000).toFixed(1), usd: +spentUsd().toFixed(3), delivery: report.delivery });
