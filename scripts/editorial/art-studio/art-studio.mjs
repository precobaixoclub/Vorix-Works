/**
 * ESTÚDIO DE ARTE — orquestrador (prova de conceito ISOLADA, 04/12/2026). Roda no host, fora do piloto: lê a seleção da
 * pauta (mesma entrada do motor atual), e executa: 1) plano do Claude (diretor criativo) → 2) ativos do GPT Image sob
 * encomenda → 3) estúdio do Claude (designer: compõe em código, renderiza, OLHA, corrige) → 4) render final confiável +
 * validações determinísticas → 5) revisão visual independente do Claude → no máximo 1 rodada de correção. Mede tempo,
 * tokens, gerações e custo estimado de cada etapa. Nada é agendado nem publicado.
 *
 *   node art-studio.mjs <selection.json> <saida/> [telaIndex]
 */
import { spawn } from "node:child_process";
import { copyFile, cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, basename, dirname, resolve } from "node:path";
import { claudeAsk, CLAUDE } from "/opt/vorix-editorial/claude-ask.mjs";
import { isolatedRun } from "/opt/vorix-editorial/programmatic-video-host.mjs";
import { STUDIO } from "/opt/vorix-editorial/programmatic-studio.mjs";
import { parseCodexEvents } from "/opt/vorix-editorial/codex-events.mjs";
import { BRAND_LANGUAGE, planPrompt, planSchema, studioPrompt, studioSchema, reviewPrompt, reviewSchema, claudeCost, QUALITY_CRITERIA } from "./art-prompts.mjs";

const MODEL = "claude-opus-5-5";
const IMAGE = "zuno-video-worker:latest";
const KIT_SRC = new URL("../../../assets/art-kit/", import.meta.url).pathname;
const FONTS_VAR = "/opt/vorix-editorial/video-kit/public/fonts";
const FONTS_STATIC = "/opt/zuno/src/infrastructure/rendering/assets";
const UPLOADS = "/var/lib/docker/volumes/zuno_uploads/_data/";
const MAX_STUDIO_SESSIONS = 2;   // 1 composição + no máximo 1 correção pela revisão
const STUDIO_MINUTES = 20, STUDIO_TURNS = 40;

const [selectionPath, outArg, screenArg] = process.argv.slice(2);
const outDir = resolve(outArg); // o Docker só monta caminho absoluto
const sel = JSON.parse(await readFile(selectionPath, "utf8"));
const screenIndex = Number(screenArg ?? 0);
const report = { brand: sel.brand.name, workspaceId: sel.workspaceId, idea: { id: sel.idea.id, code: sel.idea.externalId, title: sel.idea.title, format: sel.idea.format, screens: sel.plan.screens.length, screenUsed: screenIndex + 1 },
  steps: [], generated: 0, codex: { calls: 0, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 }, claude: [], startedAt: new Date().toISOString() };
const t0 = Date.now();
const step = (name, ms, extra = {}) => { report.steps.push({ name, seconds: Math.round(ms / 100) / 10, ...extra }); console.error(`[${new Date().toISOString().slice(11, 19)}] ${name} ${Math.round(ms / 1000)}s ${JSON.stringify(extra).slice(0, 300)}`); };
const run = (cmd, args, { input, timeoutMs = 600_000, env } = {}) => new Promise((ok) => {
  const p = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"], ...(env ? { env } : {}) });
  const o = [], e = []; const timer = setTimeout(() => p.kill("SIGKILL"), timeoutMs);
  p.stdout.on("data", (b) => o.push(b)); p.stderr.on("data", (b) => e.push(b)); p.stdin.on("error", () => undefined); p.stdin.end(input ?? "");
  p.on("close", (code) => { clearTimeout(timer); ok({ code, stdout: Buffer.concat(o).toString(), stderr: Buffer.concat(e).toString() }); });
});
const usageOf = (u) => ({ input: Math.max(0, (u?.inputTokens ?? 0) - (u?.cachedInputTokens ?? 0)), cacheRead: u?.cachedInputTokens ?? 0, output: u?.outputTokens ?? 0 });
const recordClaude = (stage, usage, ms) => { const u = usageOf(usage); report.claude.push({ stage, model: MODEL, seconds: Math.round(ms / 1000), ...u, usd: Math.round(claudeCost(MODEL, u) * 1000) / 1000 }); };

// ------------------------------------------------------------------ materiais (mesma entrada do motor atual)
const screen = sel.plan.screens[screenIndex];
const text = { headline: screen.screen.headline, ...(screen.screen.body ? { body: screen.screen.body } : {}), ...(screen.screen.cta ? { cta: screen.screen.cta } : {}) };
const identity = sel.brand.profile?.identity ?? {};
const palette = (identity.colors ?? []).map((c) => ({ name: c.name, hex: c.hex, role: c.role }));
const kit = join(outDir, "kit"), out = join(outDir, "out"), home = join(outDir, "home");
await rm(outDir, { recursive: true, force: true });
for (const d of [kit, out, home, join(outDir, "renders")]) await mkdir(d, { recursive: true });
await cp(join(KIT_SRC, "src"), join(kit, "src"), { recursive: true });
await copyFile(join(KIT_SRC, "render-art.mjs"), join(kit, "render-art.mjs"));
await mkdir(join(kit, "public", "fonts"), { recursive: true });
for (const f of await readdir(FONTS_VAR)) if (f.endsWith(".ttf")) await copyFile(join(FONTS_VAR, f), join(kit, "public", "fonts", f));
for (const f of ["barlow-condensed-bold.ttf", "dm-serif-display-regular.ttf"]) await copyFile(join(FONTS_STATIC, f), join(kit, "public", "fonts", f));
// Operações de imagem no contêiner isolado (o host não tem sharp): conversão, medidas e miniaturas.
const TOOL = new URL("./imgtool.mjs", import.meta.url).pathname;
const img = async (ops) => {
  await writeFile(join(outDir, "ops.json"), JSON.stringify(ops));
  await run("chown", ["-R", "1000:1000", outDir]);
  const r = await isolatedRun({ name: "img", mounts: [{ host: outDir, at: "/w", rw: true }, { host: TOOL, at: "/t/imgtool.mjs" }], args: ["/t/imgtool.mjs", "/w/ops.json"], memory: "2g", timeoutMs: 180_000 });
  if (!r.result?.ok) throw new Error(`imagem: ${r.result?.error ?? r.stderr.slice(-300)}`);
  return r.result.results;
};
const rel = (p) => p.slice(outDir.length).replace(/^\/+/, "");
const logos = [];
for (const [i, logo] of sel.brand.logos.entries()) {
  const file = `logo-${i + 1}.png`;
  await writeFile(join(kit, "public", file), Buffer.from(logo.data, "base64"));
  logos.push({ file, variant: logo.variant, forBackgrounds: logo.backgrounds });
}
const materials = [];
const pending = [];
const addMaterial = async (id, data, label, kind) => {
  await writeFile(join(kit, "public", `${id}.src`), Buffer.from(data, "base64"));
  pending.push({ id, label: String(label).slice(0, 120), kind });
};
// Materiais desta tela (os mesmos que o motor atual recebeu) e, em marca de site, o catálogo de telas reais.
let n = 0;
const used = new Set();
const catalogLabel = new Map((sel.screenCatalog ?? []).map((c) => [c.id, c.label]));
const traced = new Map((sel.trace?.references ?? []).map((r) => [r.id, r.name ?? r.label]));
for (const ref of screen.transmitted ?? []) {
  const asset = sel.assets?.[ref.id];
  if (!asset?.data || used.has(ref.id)) continue;
  used.add(ref.id);
  const product = ref.productCode ? `peça ${ref.productCode}${ref.variantLabel ? `, cor ${ref.variantLabel}` : ""}` : undefined;
  const label = ref.name ?? product ?? catalogLabel.get(ref.id) ?? traced.get(ref.id) ?? ref.role;
  await addMaterial(`M${++n}`, asset.data, `${label}${/^product/.test(ref.role) ? " (foto real do produto, do catálogo)" : ref.role === "software_capture" ? " (tela real)" : ""}`, ref.role);
}
for (const cap of (sel.screenCatalog ?? []).slice(0, 8)) {
  if (used.has(cap.id)) continue;
  used.add(cap.id);
  const key = (await run("docker", ["exec", "zuno-zuno-postgres-1", "sh", "-c", `psql -U $POSTGRES_USER -d $POSTGRES_DB -At -c "select storage_ref->>'objectKey' from assets where id='${cap.id}'"`])).stdout.trim();
  if (key && existsSync(UPLOADS + key)) await addMaterial(`M${++n}`, (await readFile(UPLOADS + key)).toString("base64"), `${cap.label} (tela real do site, ${cap.form})`, "software_capture");
}
// Converte os materiais e mede logos/materiais numa só passada no contêiner.
const measured = await img([
  ...logos.map((l) => ({ op: "meta", in: rel(join(kit, "public", l.file)) })),
  ...pending.map((p) => ({ op: "jpeg", in: rel(join(kit, "public", `${p.id}.src`)), out: rel(join(kit, "public", `${p.id}.jpg`)) })),
]);
logos.forEach((l, i) => Object.assign(l, { width: measured[i].width, height: measured[i].height }));
pending.forEach((p, i) => materials.push({ id: p.id, file: `${p.id}.jpg`, label: p.label, kind: p.kind, width: measured[logos.length + i].width, height: measured[logos.length + i].height }));
for (const p of pending) await rm(join(kit, "public", `${p.id}.src`), { force: true });
const brief = { brand: sel.brand.name, text, palette, notes: (identity.notes ?? "").slice(0, 1500), logo: logos[0]?.file, logos, materials,
  mustInclude: { headline: text.headline, ...(text.cta ? { cta: text.cta } : {}) } };
const writeBrief = async () => {
  await writeFile(join(kit, "src", "brief.ts"), `// Gerado por job.\nexport const BRIEF = ${JSON.stringify(brief, null, 1)} as const;\n`);
  await writeFile(join(kit, "src", "brief.json"), JSON.stringify(brief));
};
await writeBrief();
const language = BRAND_LANGUAGE[sel.workspaceId] ?? `${sel.brand.name}: linguagem própria da marca.`;
report.materials = materials.map(({ id, label, kind, width, height }) => ({ id, label, kind, width, height }));

// Teste de infraestrutura (POC_DRY=1): materiais + render da composição inicial + validações, sem IA nenhuma.
if (process.env.POC_DRY === "1") {
  await run("chown", ["-R", "1000:1000", outDir]);
  const fo = join(outDir, "final-dry"); await mkdir(fo, { recursive: true }); await run("chown", ["-R", "1000:1000", fo]);
  const r = await isolatedRun({ name: "arte", mounts: [{ host: kit, at: "/kit" }, { host: fo, at: "/out", rw: true }], args: ["/kit/render-art.mjs"], memory: "3g", timeoutMs: 300_000 });
  console.log(JSON.stringify({ dry: true, materials: report.materials, logos, render: r.result ?? r.stderr.slice(-800) }));
  process.exit(0);
}
// ------------------------------------------------------------------ 1) plano do diretor criativo (Claude)
let tp = Date.now();
const thumbItems = [...logos.map((l) => ({ file: l.file })), ...materials];
await img(thumbItems.map((item) => ({ op: "thumb", in: rel(join(kit, "public", item.file)), out: `thumb-${item.file.replace(/\.\w+$/, "")}.jpg` })));
const thumbs = thumbItems.map((item) => join(outDir, `thumb-${item.file.replace(/\.\w+$/, "")}.jpg`));
const lessons = (sel.memory?.lessons ?? []).map((l) => (typeof l === "string" ? l : l.text ?? l.category)).filter(Boolean).slice(0, 6);
// Plano já feito (POC_PLAN_ONLY antes, enquanto o GPT estava sem cota): reaproveitado — nunca planeja duas vezes.
const planFile = join(dirname(outDir), "plano.json");
const saved = existsSync(planFile) ? JSON.parse(await readFile(planFile, "utf8")) : undefined;
const planned = saved ?? await claudeAsk({ prompt: planPrompt({ brand: sel.brand.name, language, idea: { title: sel.idea.title, message: sel.idea.keyMessage, category: sel.idea.category, approach: sel.idea.approach, caption: String(sel.idea.caption ?? "").slice(0, 600) }, screen: text, materials, palette, notes: identity.notes, lessons }),
  schema: planSchema, images: thumbs, model: MODEL, timeout: 600_000 });
const plan = planned.output;
if (!saved) await writeFile(planFile, JSON.stringify({ output: plan, usage: planned.usage, ms: Date.now() - tp }, null, 1));
recordClaude("plano (diretor criativo)", planned.usage, saved?.ms ?? Date.now() - tp);
step("plano do diretor criativo", Date.now() - tp, { concept: plan.concept.slice(0, 160), generated: plan.generated.length });
report.plan = plan;
if (process.env.POC_PLAN_ONLY === "1") { console.log(JSON.stringify({ plan: true, brand: report.brand, claude: report.claude })); process.exit(0); }

// ------------------------------------------------------------------ 2) ativos do GPT Image sob encomenda
const CODEX = "/opt/vorix-editorial/tools/node_modules/.bin/codex";
const codexImage = async (asset) => {
  const dir = join(outDir, "codex"); await mkdir(dir, { recursive: true });
  await run("chmod", ["-R", "755", outDir]);
  const schema = join(dir, "s.json");
  await writeFile(schema, JSON.stringify({ type: "object", additionalProperties: false, required: ["image"], properties: { image: { type: "string" } } }), { mode: 0o644 });
  const size = asset.aspect === "portrait" ? "retrato (1024×1536)" : asset.aspect === "landscape" ? "paisagem (1536×1024)" : "quadrado (1024×1024)";
  const prompt = `Use a ferramenta nativa de geração de imagem exatamente UMA vez, enviando EXATAMENTE o pedido abaixo (não resuma nem reescreva) em formato ${size}. Não leia arquivos nem habilidades antes. Responda JSON com image = caminho absoluto do arquivo gerado.\n\nPEDIDO:\n${asset.prompt}\n\nSem letras, números, logotipos, telas ou interfaces na imagem.`;
  const r = await run("runuser", ["-u", "vorix-codex", "--", "env", "-i", "PATH=/usr/local/bin:/usr/bin:/bin", "HOME=/var/lib/vorix-codex", "CODEX_HOME=/var/lib/vorix-codex/.codex", CODEX,
    "--ask-for-approval", "never", "exec", "-c", 'model_reasoning_effort="medium"', "--model", "gpt-6.2-sol", "--ephemeral", "--sandbox", "read-only", "--skip-git-repo-check", "--cd", dir, "--json", "--output-schema", schema, "-"],
    { input: prompt, timeoutMs: 300_000 });
  const parsed = parseCodexEvents(r.stdout);
  report.codex.calls += 1; report.codex.inputTokens += parsed.usage.inputTokens; report.codex.cachedInputTokens += parsed.usage.cachedInputTokens; report.codex.outputTokens += parsed.usage.outputTokens;
  const failed = /usage limit|hit your usage/i.test(r.stdout) ? "cota do Codex esgotada" : undefined;
  let image; try { image = JSON.parse(parsed.text ?? "{}").image; } catch { image = undefined; }
  if (!image || !existsSync(image)) return { ok: false, reason: failed ?? `sem imagem (${String(parsed.text ?? r.stderr).slice(0, 160)})` };
  const file = `gen-${asset.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30)}.png`;
  await copyFile(image, join(kit, "public", file));
  const [m] = await img([{ op: "meta", in: rel(join(kit, "public", file)) }]);
  report.generated += 1;
  return { ok: true, file, width: m.width, height: m.height };
};
for (const asset of plan.generated) {
  const tg = Date.now();
  const g = await codexImage(asset);
  step(`GPT Image: ${asset.name}`, Date.now() - tg, { ok: g.ok, ...(g.ok ? {} : { reason: g.reason }) });
  if (g.ok) materials.push({ id: asset.name, file: g.file, label: `GERADO pelo GPT Image para: ${asset.purpose}`, kind: "generated", width: g.width, height: g.height });
}
await writeBrief();

// ------------------------------------------------------------------ 3) estúdio (designer) + 4) render confiável + 5) revisão
const token = (await readFile(CLAUDE.token, "utf8")).trim();
const studioSession = async (fixes, round) => {
  const ts = Date.now();
  await run("chown", ["-R", `${STUDIO.uid}:${STUDIO.uid}`, outDir]);
  const id = `vorix-sbx-arte-${Date.now()}`;
  const claudeArgs = ["-p", "--output-format", "json", "--json-schema", JSON.stringify(studioSchema), "--permission-mode", "bypassPermissions", "--no-session-persistence", "--strict-mcp-config",
    "--max-turns", String(STUDIO_TURNS), "--disallowedTools", "WebSearch,WebFetch,Task,Agent", "--model", MODEL];
  const args = ["run", "--rm", "-i", "--name", id, "--network", STUDIO.network, "--read-only", "--tmpfs", "/tmp:rw,exec,size=3g", "--shm-size", "1g", "--cpus", "4", "--memory", "5g", "--memory-swap", "5g",
    "--pids-limit", "1024", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--user", `${STUDIO.uid}:${STUDIO.uid}`, "-w", "/kit", "-e", "HOME=/home/estudio", "-e", "CLAUDE_CONFIG_DIR=/home/estudio/.claude",
    "-e", `HTTPS_PROXY=${STUDIO.proxy}`, "-e", `HTTP_PROXY=${STUDIO.proxy}`, "-e", "NO_PROXY=localhost,127.0.0.1", "-e", "DISABLE_AUTOUPDATER=1", "-e", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1", "-e", "CLAUDE_CODE_OAUTH_TOKEN",
    "-v", `${kit}:/kit:rw`, "-v", `${out}:/out:rw`, "-v", `${home}:/home/estudio:rw`, "-v", `${STUDIO.tools}:/opt/claude-tools:ro`, "--entrypoint", "/opt/claude-tools/node_modules/.bin/claude", IMAGE, ...claudeArgs];
  const r = await run("timeout", [String(STUDIO_MINUTES * 60), "docker", ...args], { input: studioPrompt({ brand: sel.brand.name, language, plan, brief, fixes, round }), timeoutMs: STUDIO_MINUTES * 60_000 + 60_000,
    env: { PATH: process.env.PATH ?? "/usr/bin:/bin", CLAUDE_CODE_OAUTH_TOKEN: token } });
  await run("docker", ["rm", "-f", id]);
  let res; try { res = JSON.parse(r.stdout.trim().split("\n").filter((l) => l.startsWith("{")).at(-1) ?? "null"); } catch { res = null; }
  const output = res?.structured_output ?? (() => { try { return JSON.parse(res?.result ?? "null"); } catch { return null; } })();
  const u = res?.usage ?? {};
  const usage = { input: u.input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, output: u.output_tokens ?? 0 };
  report.claude.push({ stage: `estúdio do designer (rodada ${round})`, model: MODEL, seconds: Math.round((Date.now() - ts) / 1000), turns: res?.num_turns, ...usage, usd: Math.round(claudeCost(MODEL, usage) * 1000) / 1000 });
  step(`estúdio do designer (rodada ${round})`, Date.now() - ts, { turns: res?.num_turns, renders: output?.renders, done: output?.done });
  return output ?? { summary: String(res?.result ?? r.stderr).slice(-400), decisions: [], fixes: [], renders: 0, done: false };
};
const finalRender = async (tag) => {
  const tr = Date.now();
  const fo = join(outDir, `final-${tag}`); await mkdir(fo, { recursive: true });
  await run("chown", ["-R", "1000:1000", fo, kit]);
  const r = await isolatedRun({ name: "arte", mounts: [{ host: kit, at: "/kit" }, { host: fo, at: "/out", rw: true }], args: ["/kit/render-art.mjs"], memory: "3g", timeoutMs: 300_000 });
  step(`render final confiável (${tag})`, Date.now() - tr, { ok: r.result?.ok, problems: r.result?.problems?.length });
  if (r.result?.ok) await copyFile(join(fo, "art.png"), join(outDir, "renders", `arte-${tag}.png`));
  return { ...(r.result ?? { ok: false, error: r.stderr.slice(-400) }), png: join(fo, "art.png") };
};
const review = async (render, tag) => {
  const tv = Date.now();
  const preview = join(outDir, `revisao-${tag}.png`);
  await copyFile(render.png, preview);
  const r = await claudeAsk({ prompt: reviewPrompt({ brand: sel.brand.name, language, brief, checks: { ...render.checks, problems: render.problems } }), schema: reviewSchema, images: [preview], model: MODEL, timeout: 300_000 });
  recordClaude(`revisão visual (${tag})`, r.usage, Date.now() - tv);
  const min = Math.min(...Object.values(r.output.scores));
  step(`revisão visual (${tag})`, Date.now() - tv, { verdict: r.output.verdict, min });
  return { ...r.output, min };
};

report.rounds = [];
let fixes = [];
let verdict;
for (let round = 1; round <= MAX_STUDIO_SESSIONS; round += 1) {
  const studio = await studioSession(fixes, round);
  const render = await finalRender(`r${round}`);
  if (!render.ok) { report.rounds.push({ round, studio, render: { ok: false, error: String(render.error ?? "").slice(0, 400) } }); fixes = [`o código não renderizou: ${String(render.error ?? "").slice(0, 300)}`]; continue; }
  const rv = await review(render, `r${round}`);
  report.rounds.push({ round, studio, problems: render.problems, checks: render.checks, review: rv });
  const deterministicOk = render.problems.length === 0;
  verdict = rv.verdict === "approve" && rv.min >= 7 && deterministicOk ? "approve" : "reject";
  if (verdict === "approve") break;
  fixes = [...render.problems.map((p) => `medido: ${p}`), ...rv.must_fix];
}
const last = report.rounds.at(-1);
report.verdict = verdict ?? "reject";
report.final = last?.review ? `renders/arte-r${last.round}.png` : undefined;
report.seconds = Math.round((Date.now() - t0) / 1000);
report.usdClaude = Math.round(report.claude.reduce((a, c) => a + c.usd, 0) * 1000) / 1000;
report.criteria = QUALITY_CRITERIA;
await writeFile(join(outDir, "relatorio.json"), JSON.stringify(report, null, 1));
console.log(JSON.stringify({ ok: true, brand: report.brand, verdict: report.verdict, seconds: report.seconds, usdClaude: report.usdClaude, generated: report.generated, rounds: report.rounds.length }));
