/**
 * PROVA AMPLIADA (ISOLADA, 04/12/2026): a MESMA pauta (todas as telas) em 5 estratégias, para comparação justa.
 *   atual — motor de imagem em produção (homologação, run-poc.mjs old)
 *   A     — GPT Image gera a peça COMPLETA (texto incluso); logo oficial aplicado depois, exato
 *   BG    — GPT (Codex, gpt-6.2-astra) como DESIGNER programático, no contêiner isolado próprio
 *   BC    — Claude Opus como DESIGNER programático, no contêiner isolado do estúdio
 *   C     — híbrido: Claude dirige (plano) → GPT Image gera os ativos pedidos → Claude compõe
 * Cada estratégia: produz → render/validação → revisão INDEPENDENTE (modelo da outra casa) → no máximo 1 correção.
 *   node suite.mjs <workspace> <A|BG|BC|C>      produz
 *   node suite.mjs <workspace> avaliar          as duas revisões (Claude e GPT) sobre as artes finais das 5 estratégias
 * Mede tempo, tokens (entrada, cache, saída), imagens geradas e custo equivalente de API (Claude). Nada é publicado.
 */
import { spawn } from "node:child_process";
import { chmod, copyFile, cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { claudeAsk, CLAUDE } from "/opt/vorix-editorial/claude-ask.mjs";
import { isolatedRun } from "/opt/vorix-editorial/programmatic-video-host.mjs";
import { STUDIO } from "/opt/vorix-editorial/programmatic-studio.mjs";
import { parseCodexEvents } from "/opt/vorix-editorial/codex-events.mjs";
import { BRAND_LANGUAGE, planPrompt, planSchema, studioSchema, seriesDesignPrompt, gptDirectPrompt, gptDirectSchema, seriesReviewPrompt, seriesReviewSchema, claudeCost, PRO_CRITERIA } from "./art-prompts.mjs";

const BASE = "/var/tmp/arte-poc/resultados";
const IMAGE = "zuno-video-worker:latest";
const OPUS = "claude-opus-5-5";
const KIT_SRC = new URL("../../../assets/art-kit/", import.meta.url).pathname;
const TOOL = new URL("./imgtool.mjs", import.meta.url).pathname;
const FONTS_VAR = "/opt/vorix-editorial/video-kit/public/fonts";
const FONTS_STATIC = "/opt/zuno/src/infrastructure/rendering/assets";
const UPLOADS = "/var/lib/docker/volumes/zuno_uploads/_data/";
const CODEX = "/opt/vorix-editorial/tools/node_modules/.bin/codex";
const CODEX_AUTH = "/var/lib/vorix-codex/.codex/auth.json";
const GPT_NET = "vorix-estudio-gpt", GPT_PROXY = "http://vorix-estudio-gpt-proxy:3128";
const STUDIO_MINUTES = 30, STUDIO_TURNS = 60, MAX_ROUNDS = 2;
// Revisor forçado (POC_REVIEWER=gpt|claude): quando a outra casa está sem cota — a revisão deixa de ser independente e
// isso fica registrado no relatório (05/12/2026: Claude no limite semanal até 07/12 22h UTC).
const FORCED_REVIEWER = process.env.POC_REVIEWER;

const [ws, engine] = process.argv.slice(2);
const sel = JSON.parse(await readFile(join(BASE, ws, "selecao.json"), "utf8"));
const out = join(BASE, ws, "suite", engine);
const language = BRAND_LANGUAGE[ws] ?? `${sel.brand.name}: linguagem própria da marca.`;
const report = { brand: sel.brand.name, workspaceId: ws, engine, idea: { code: sel.idea.externalId, title: sel.idea.title, screens: sel.plan.screens.length }, steps: [], claude: [], codex: [], generated: 0, rounds: [], startedAt: new Date().toISOString() };
const t0 = Date.now();

// ------------------------------------------------------------------------------------------------ utilidades
const run = (cmd, args, { input, timeoutMs = 600_000, env } = {}) => new Promise((ok) => {
  const p = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"], ...(env ? { env } : {}) });
  const o = [], e = []; const timer = setTimeout(() => p.kill("SIGKILL"), timeoutMs);
  p.stdout.on("data", (b) => o.push(b)); p.stderr.on("data", (b) => e.push(b)); p.stdin.on("error", () => undefined); p.stdin.end(input ?? "");
  p.on("close", (code) => { clearTimeout(timer); ok({ code, stdout: Buffer.concat(o).toString(), stderr: Buffer.concat(e).toString() }); });
});
const log = (name, ms, extra = {}) => { report.steps.push({ name, seconds: Math.round(ms / 1000), ...extra }); console.error(`[${new Date().toISOString().slice(11, 19)}] ${engine} ${name} ${Math.round(ms / 1000)}s ${JSON.stringify(extra).slice(0, 240)}`); };
const claudeUse = (stage, u, ms, extra = {}) => { const x = { input: Math.max(0, (u?.inputTokens ?? 0) - (u?.cachedInputTokens ?? 0)), cacheRead: u?.cachedInputTokens ?? 0, output: u?.outputTokens ?? 0 }; report.claude.push({ stage, seconds: Math.round(ms / 1000), ...x, ...extra, usd: Math.round(claudeCost(OPUS, x) * 1000) / 1000 }); };
const codexUse = (stage, parsed, ms, model) => report.codex.push({ stage, model, seconds: Math.round(ms / 1000), turns: parsed.usage.turns, input: parsed.usage.inputTokens, cacheRead: parsed.usage.cachedInputTokens, output: parsed.usage.outputTokens });
const save = () => writeFile(join(out, "relatorio.json"), JSON.stringify({ ...report, seconds: Math.round((Date.now() - t0) / 1000), usdClaude: Math.round(report.claude.reduce((a, c) => a + c.usd, 0) * 1000) / 1000 }, null, 1));
const rel = (p) => p.slice(BASE.length + 1);
const img = async (ops) => {
  await writeFile(join(out, "ops.json"), JSON.stringify(ops.map((o) => ({ ...o, ...(o.in ? { in: rel(o.in) } : {}), ...(o.out ? { out: rel(o.out) } : {}), ...(o.ins ? { ins: o.ins.map(rel) } : {}), ...(o.logos ? { logos: o.logos.map((l) => ({ ...l, file: rel(l.file) })) } : {}) }))));
  await run("chown", ["-R", "1000:1000", out]);
  const r = await isolatedRun({ name: "img", mounts: [{ host: BASE, at: "/w", rw: true }, { host: TOOL, at: "/t/imgtool.mjs" }], args: ["/t/imgtool.mjs", `/w/${rel(join(out, "ops.json"))}`], memory: "2g", timeoutMs: 300_000 });
  if (!r.result?.ok) throw new Error(`imagem: ${r.result?.error ?? r.stderr.slice(-300)}`);
  return r.result.results;
};
const psql = async (sql) => (await run("docker", ["exec", "zuno-zuno-postgres-1", "sh", "-c", `psql -U $POSTGRES_USER -d $POSTGRES_DB -At -c "${sql}"`])).stdout.trim();

// ------------------------------------------------------------------------------------------------ entrada comum
const identity = sel.brand.profile?.identity ?? {};
const palette = (identity.colors ?? []).map((c) => ({ name: c.name, hex: c.hex, role: c.role }));
const screens = sel.plan.screens.map((s) => {
  const t = { headline: s.screen.headline, ...(s.screen.body ? { body: s.screen.body } : {}), ...(s.screen.cta ? { cta: s.screen.cta } : {}) };
  return { ...t, mustInclude: { headline: t.headline, ...(t.body ? { body: t.body } : {}), ...(t.cta ? { cta: t.cta } : {}) } };
});
const idea = { title: sel.idea.title, message: sel.idea.keyMessage, category: sel.idea.category, approach: sel.idea.approach, caption: String(sel.idea.caption ?? "").slice(0, 600) };

/** Kit do job: fontes, logos, materiais reais (os das telas + o catálogo de telas do site), brief da série. */
async function prepareKit(dir) {
  const kit = join(dir, "kit");
  await cp(join(KIT_SRC, "src"), join(kit, "src"), { recursive: true });
  await copyFile(join(KIT_SRC, "render-art.mjs"), join(kit, "render-art.mjs"));
  await mkdir(join(kit, "public", "fonts"), { recursive: true });
  for (const f of await readdir(FONTS_VAR)) if (f.endsWith(".ttf")) await copyFile(join(FONTS_VAR, f), join(kit, "public", "fonts", f));
  for (const f of ["barlow-condensed-bold.ttf", "dm-serif-display-regular.ttf"]) await copyFile(join(FONTS_STATIC, f), join(kit, "public", "fonts", f));
  const logos = sel.brand.logos.map((l, i) => ({ file: `logo-${i + 1}.png`, variant: l.variant, forBackgrounds: l.backgrounds, data: l.data }));
  for (const l of logos) await writeFile(join(kit, "public", l.file), Buffer.from(l.data, "base64"));
  const pending = [], used = new Set();
  const catalogLabel = new Map((sel.screenCatalog ?? []).map((c) => [c.id, c.label]));
  let n = 0;
  for (const s of sel.plan.screens) for (const ref of s.transmitted ?? []) {
    const asset = sel.assets?.[ref.id];
    if (!asset?.data || used.has(ref.id)) continue;
    used.add(ref.id);
    const product = ref.productCode ? `peça ${ref.productCode}${ref.variantLabel ? `, cor ${ref.variantLabel}` : ""}` : undefined;
    const label = `${ref.name ?? product ?? catalogLabel.get(ref.id) ?? ref.role}${/^product/.test(ref.role) ? " (foto real do produto, do catálogo)" : ref.role === "software_capture" ? " (tela real)" : ""}`;
    const id = `M${++n}`; await writeFile(join(kit, "public", `${id}.src`), Buffer.from(asset.data, "base64")); pending.push({ id, label, kind: ref.role });
  }
  for (const cap of (sel.screenCatalog ?? []).slice(0, 8)) {
    if (used.has(cap.id)) continue; used.add(cap.id);
    const key = await psql(`select storage_ref->>'objectKey' from assets where id='${cap.id}'`);
    if (!key || !existsSync(UPLOADS + key)) continue;
    const id = `M${++n}`; await copyFile(UPLOADS + key, join(kit, "public", `${id}.src`)); pending.push({ id, label: `${cap.label} (tela real do site, ${cap.form})`, kind: "software_capture" });
  }
  const measured = await img([...logos.map((l) => ({ op: "meta", in: join(kit, "public", l.file) })), ...pending.map((p) => ({ op: "jpeg", in: join(kit, "public", `${p.id}.src`), out: join(kit, "public", `${p.id}.jpg`) }))]);
  logos.forEach((l, i) => Object.assign(l, { width: measured[i].width, height: measured[i].height }));
  const materials = pending.map((p, i) => ({ id: p.id, file: `${p.id}.jpg`, label: p.label, kind: p.kind, width: measured[logos.length + i].width, height: measured[logos.length + i].height }));
  for (const p of pending) await rm(join(kit, "public", `${p.id}.src`), { force: true });
  const brief = { brand: sel.brand.name, idea, palette, notes: (identity.notes ?? "").slice(0, 1500), logo: logos[0]?.file, logos: logos.map(({ data, ...l }) => l), materials, screens };
  const writeBrief = async () => { await writeFile(join(kit, "src", "brief.ts"), `// Gerado por job.\nexport const BRIEF = ${JSON.stringify(brief, null, 1)} as const;\n`); await writeFile(join(kit, "src", "brief.json"), JSON.stringify(brief)); };
  await writeBrief();
  return { kit, brief, writeBrief, logos };
}

/** Render confiável (rede desligada) de todas as telas + validações. */
async function renderFinal(kit, tag) {
  const tr = Date.now();
  const fo = join(out, `render-${tag}`); await mkdir(fo, { recursive: true });
  await run("chown", ["-R", "1000:1000", fo, kit]);
  const r = await isolatedRun({ name: "arte", mounts: [{ host: kit, at: "/kit" }, { host: fo, at: "/out", rw: true }], args: ["/kit/render-art.mjs"], memory: "4g", timeoutMs: 600_000 });
  log(`render ${tag}`, Date.now() - tr, { ok: r.result?.ok, problems: r.result?.problems?.length });
  if (!r.result?.ok) return { ok: false, error: String(r.result?.error ?? r.stderr).slice(-600) };
  return { ok: true, problems: r.result.problems, screens: r.result.screens, files: screens.map((_, i) => join(fo, `arte-${i + 1}.png`)), sheet: join(fo, "prancha.jpg") };
}

// ------------------------------------------------------------------------------------------------ IAs
async function askClaude(stage, prompt, schema, images) {
  const ts = Date.now();
  const r = await claudeAsk({ prompt, schema, images, model: OPUS, timeout: 900_000 });
  claudeUse(stage, r.usage, Date.now() - ts);
  return r.output;
}
const codexArgs = (model, effort) => ["--ask-for-approval", "never", "exec", "-c", `model_reasoning_effort="${effort}"`, "--model", model];
/** Codex no host (usuário vorix-codex, só leitura): revisões e a geração do Motor A. */
async function askCodex(stage, prompt, schema, images, { model = "gpt-6.2-astra", effort = "medium", timeoutMs = 1_200_000 } = {}) {
  const ts = Date.now();
  const dir = join(out, `codex-${Date.now()}`); await mkdir(dir, { recursive: true });
  const att = [];
  for (const [i, p] of images.entries()) { const f = join(dir, `entrada-${String(i + 1).padStart(2, "0")}${p.match(/\.\w+$/)?.[0] ?? ".png"}`); await copyFile(p, f); att.push(f); }
  await writeFile(join(dir, "schema.json"), JSON.stringify(schema));
  await run("chmod", ["-R", "a+rX", out]);
  const r = await run("runuser", ["-u", "vorix-codex", "--", "env", "-i", "PATH=/usr/local/bin:/usr/bin:/bin", "HOME=/var/lib/vorix-codex", "CODEX_HOME=/var/lib/vorix-codex/.codex", CODEX,
    ...codexArgs(model, effort), "--ephemeral", "--sandbox", "read-only", "--skip-git-repo-check", "--cd", dir, "--json", "--output-schema", join(dir, "schema.json"), ...att.flatMap((f) => ["--image", f]), "-"], { input: prompt, timeoutMs });
  const parsed = parseCodexEvents(r.stdout);
  codexUse(stage, parsed, Date.now() - ts, `${model} (${effort})`);
  if (/usage limit|hit your usage/i.test(r.stdout)) throw new Error("COTA: cota do Codex esgotada");
  try { return JSON.parse(parsed.text ?? "null"); } catch { throw new Error(`${stage}: o Codex não devolveu JSON (${String(parsed.text ?? r.stderr).slice(0, 200)})`); }
}

/** Designer no contêiner isolado: Claude (estúdio do vídeo) ou GPT (estúdio próprio, rede só para a OpenAI). */
async function designer(agent, kit, prompt, round) {
  const ts = Date.now();
  const so = join(out, `studio-${agent}-${round}`), home = join(out, `home-${agent}`);
  for (const d of [so, home]) await mkdir(d, { recursive: true });
  const id = `vorix-sbx-arte-${agent}-${Date.now()}`;
  const common = ["run", "--rm", "-i", "--name", id, "--read-only", "--tmpfs", "/tmp:rw,exec,size=3g", "--shm-size", "1g", "--cpus", "4", "--memory", "5g", "--memory-swap", "5g", "--pids-limit", "1024",
    "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--user", "1000:1000", "-w", "/kit", "-v", `${kit}:/kit:rw`, "-v", `${so}:/out:rw`, "-e", "NO_PROXY=localhost,127.0.0.1"];
  let args, env = { PATH: process.env.PATH ?? "/usr/bin:/bin" };
  if (agent === "claude") {
    env.CLAUDE_CODE_OAUTH_TOKEN = (await readFile(CLAUDE.token, "utf8")).trim();
    args = [...common, "--network", STUDIO.network, "-e", `HTTPS_PROXY=${STUDIO.proxy}`, "-e", `HTTP_PROXY=${STUDIO.proxy}`, "-e", "HOME=/home/estudio", "-e", "CLAUDE_CONFIG_DIR=/home/estudio/.claude",
      "-e", "DISABLE_AUTOUPDATER=1", "-e", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1", "-e", "CLAUDE_CODE_OAUTH_TOKEN", "-v", `${home}:/home/estudio:rw`, "-v", `${STUDIO.tools}:/opt/claude-tools:ro`,
      "--entrypoint", "/opt/claude-tools/node_modules/.bin/claude", IMAGE, "-p", "--output-format", "json", "--json-schema", JSON.stringify(studioSchema), "--permission-mode", "bypassPermissions",
      "--no-session-persistence", "--strict-mcp-config", "--max-turns", String(STUDIO_TURNS), "--disallowedTools", "WebSearch,WebFetch,Task,Agent", "--model", OPUS];
  } else {
    // Cópia TEMPORÁRIA da credencial (válida até 13/12; nenhuma renovação acontece na prova) — apagada no fim.
    await copyFile(CODEX_AUTH, join(home, "auth.json")); await chmod(join(home, "auth.json"), 0o600);
    await writeFile(join(so, "schema.json"), JSON.stringify(studioSchema));
    args = [...common, "--network", GPT_NET, "-e", `HTTPS_PROXY=${GPT_PROXY}`, "-e", `HTTP_PROXY=${GPT_PROXY}`, "-e", "HOME=/codexhome", "-e", "CODEX_HOME=/codexhome", "-v", `${home}:/codexhome:rw`,
      "-v", "/opt/vorix-editorial/tools:/opt/codex-tools:ro", "--entrypoint", "/opt/codex-tools/node_modules/.bin/codex", IMAGE,
      ...codexArgs("gpt-6.2-astra", "medium"), "--sandbox", "danger-full-access", "--skip-git-repo-check", "--cd", "/kit", "--json", "--output-schema", "/out/schema.json", "-"];
  }
  await run("chown", ["-R", "1000:1000", out]);
  const r = await run("timeout", [String(STUDIO_MINUTES * 60), "docker", ...args], { input: prompt, timeoutMs: STUDIO_MINUTES * 60_000 + 60_000, env });
  await run("docker", ["rm", "-f", id]);
  if (agent === "gpt") await rm(join(home, "auth.json"), { force: true });
  let output, turns;
  if (agent === "claude") {
    let res; try { res = JSON.parse(r.stdout.trim().split("\n").filter((l) => l.startsWith("{")).at(-1) ?? "null"); } catch { res = null; }
    output = res?.structured_output ?? (() => { try { return JSON.parse(res?.result ?? "null"); } catch { return null; } })();
    const u = res?.usage ?? {}; turns = res?.num_turns;
    const x = { input: u.input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, output: u.output_tokens ?? 0 };
    report.claude.push({ stage: `designer (rodada ${round})`, seconds: Math.round((Date.now() - ts) / 1000), turns, ...x, usd: Math.round(claudeCost(OPUS, x) * 1000) / 1000 });
  } else {
    const parsed = parseCodexEvents(r.stdout);
    codexUse(`designer (rodada ${round})`, parsed, Date.now() - ts, "gpt-6.2-astra (medium)");
    turns = parsed.usage.turns;
    try { output = JSON.parse(parsed.text ?? "null"); } catch { output = null; }
    if (/usage limit|hit your usage/i.test(r.stdout)) throw new Error("COTA: cota do Codex esgotada");
    if (!output) console.error(r.stdout.split("\n").filter((l) => /error|turn.failed/i.test(l)).slice(-3).join("\n").slice(0, 800), r.stderr.slice(-400));
  }
  log(`designer ${agent} rodada ${round}`, Date.now() - ts, { turns, renders: output?.renders, done: output?.done });
  return output ?? { summary: "sem resultado", decisions: [], fixes: [], renders: 0, done: false };
}

/** Revisão profissional da peça renderizada, pelo modelo indicado. */
async function review(by, files, checks, stage) {
  const prompt = seriesReviewPrompt({ brand: sel.brand.name, language, brief: { screens }, checks });
  const rv = by === "claude" ? await askClaude(stage, prompt, seriesReviewSchema, files) : await askCodex(stage, prompt, seriesReviewSchema, files, { model: "gpt-6.2-astra", effort: "medium" });
  const all = rv.screens.flatMap((s) => Object.values(s.scores));
  return { by, ...rv, min: Math.min(...all), mean: Math.round((all.reduce((a, b) => a + b, 0) / all.length) * 10) / 10, textsExact: rv.screens.every((s) => s.text_exact) };
}
const passes = (rv, problems) => rv.verdict === "approve" && rv.min >= 7 && rv.textsExact && problems.length === 0;

// ------------------------------------------------------------------------------------------------ estratégias
await rm(out, { recursive: true, force: true }); await mkdir(out, { recursive: true });

if (engine === "dry") {
  // Teste de infraestrutura, sem IA: kit da série + render de todas as telas da composição inicial + validações.
  const { kit, brief } = await prepareKit(out);
  const render = await renderFinal(kit, "dry");
  console.log(JSON.stringify({ dry: true, screens: screens.length, materials: brief.materials.length, render: { ok: render.ok, screens: render.screens, problems: render.problems?.slice(0, 6), error: render.error?.slice(0, 600) } }));
  process.exit(0);
}

if (engine === "BC" || engine === "BG" || engine === "C") {
  const agent = engine === "BG" ? "gpt" : "claude";
  const reviewer = FORCED_REVIEWER ?? (agent === "claude" ? "gpt" : "claude");   // revisão INDEPENDENTE: a outra casa
  if (FORCED_REVIEWER) report.reviewNote = `revisão feita por ${FORCED_REVIEWER} (não independente nesta rodada)`;
  const tp = Date.now();
  const { kit, brief, writeBrief } = await prepareKit(out);
  log("materiais", Date.now() - tp, { materials: brief.materials.length });
  let plan;
  if (engine === "C") {
    // Diretor criativo (Claude) planeja a SÉRIE e encomenda ao GPT Image só o que precisa ser gerado.
    const thumbs = [];
    await img(brief.materials.slice(0, 10).map((m) => ({ op: "thumb", in: join(kit, "public", m.file), out: join(out, `thumb-${m.id}.jpg`) })));
    for (const m of brief.materials.slice(0, 10)) thumbs.push(join(out, `thumb-${m.id}.jpg`));
    plan = await askClaude("plano (diretor criativo)", `${planPrompt({ brand: sel.brand.name, language, idea, screen: { telas: screens.map(({ mustInclude, ...t }) => t) }, materials: brief.materials, palette, notes: identity.notes })}\nSÉRIE: planeje a peça INTEIRA (${screens.length} tela(s)): conceito da série, composição de cada tela e o que muda de uma para outra. Encomende ao GPT Image o que elevar a peça (cena, foto conceitual, fundo, textura) — sempre pensado para a composição planejada.`, planSchema, thumbs);
    report.plan = plan;
    for (const asset of plan.generated) {
      const tg = Date.now();
      try {
        const size = asset.aspect === "portrait" ? "retrato (1024×1536)" : asset.aspect === "landscape" ? "paisagem (1536×1024)" : "quadrado (1024×1024)";
        const res = await askCodex(`GPT Image: ${asset.name}`, `Use a ferramenta nativa de geração de imagem exatamente UMA vez, enviando EXATAMENTE o pedido abaixo (não resuma nem reescreva) em formato ${size}. Não leia arquivos nem habilidades. Responda JSON com images = [{ screen: 1, path: caminho absoluto }] e decisions = [].\n\nPEDIDO:\n${asset.prompt}\n\nSem letras, números, logotipos, telas ou interfaces na imagem.`, gptDirectSchema, [], { model: "gpt-6.2-sol", effort: "medium" });
        const p = res.images?.[0]?.path;
        if (p && existsSync(p)) {
          const file = `gen-${asset.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30)}.png`;
          await copyFile(p, join(kit, "public", file));
          const [m] = await img([{ op: "meta", in: join(kit, "public", file) }]);
          brief.materials.push({ id: asset.name, file, label: `GERADO pelo GPT Image para: ${asset.purpose}`, kind: "generated", width: m.width, height: m.height });
          report.generated += 1;
        }
        log(`GPT Image ${asset.name}`, Date.now() - tg, { ok: Boolean(p) });
      } catch (error) { log(`GPT Image ${asset.name}`, Date.now() - tg, { error: String(error.message).slice(0, 160) }); if (/COTA/.test(error.message)) break; }
    }
    await writeBrief();
  }
  let fixes = [], final;
  for (let round = 1; round <= MAX_ROUNDS; round += 1) {
    const studio = await designer(agent, kit, seriesDesignPrompt({ brand: sel.brand.name, language, brief, plan, fixes, round, agent }), round);
    const render = await renderFinal(kit, `r${round}`);
    if (!render.ok) { report.rounds.push({ round, studio, error: render.error }); fixes = [`o código não renderizou: ${render.error.slice(0, 300)}`]; await save(); continue; }
    const rv = await review(reviewer, render.files, { problems: render.problems, screens: render.screens }, `revisão ${reviewer} (r${round})`);
    report.rounds.push({ round, studio, problems: render.problems, review: rv });
    final = { files: render.files, sheet: render.sheet, round };
    await save();
    if (passes(rv, render.problems)) break;
    fixes = [...render.problems.map((p) => `medido: ${p}`), ...rv.must_fix];
  }
  report.final = final;
}

if (engine === "A") {
  // Motor A: o GPT dirige e GERA a peça completa (texto incluso), com as referências reais anexas.
  const tp = Date.now();
  const { kit, brief, logos } = await prepareKit(out);
  log("materiais", Date.now() - tp, { materials: brief.materials.length });
  const refs = brief.materials.filter((m) => /^product/.test(m.kind)).slice(0, 4);
  const refsSoft = refs.length ? refs : brief.materials.filter((m) => m.kind === "software_capture").slice(0, 3);
  const refFiles = refsSoft.map((m) => join(kit, "public", m.file));
  const finalDir = join(out, "final"); await mkdir(finalDir, { recursive: true });
  let fixes = [], targets = screens.map((_, i) => i + 1), prev = {};
  const current = {};
  for (let round = 1; round <= MAX_ROUNDS; round += 1) {
    const subset = { screens: targets.map((n) => screens[n - 1]) };
    const prompt = gptDirectPrompt({ brand: sel.brand.name, language, brief: { ...brief, screens: subset.screens }, refs: refsSoft, fixes });
    const res = await askCodex(`GPT Image peça completa (r${round})`, `${prompt}${targets.length < screens.length ? `\nESTA RODADA refaz só as telas ${targets.join(", ")} da série (numere screen como 1..${targets.length} nesta ordem).` : ""}`, gptDirectSchema,
      [...refFiles, ...targets.map((n) => prev[n]).filter(Boolean)], { model: "gpt-6.2-astra", effort: "medium", timeoutMs: 2_400_000 });
    report.decisions = [...(report.decisions ?? []), ...(res.decisions ?? [])];
    for (const [i, n] of targets.entries()) {
      const p = res.images.find((x) => x.screen === i + 1)?.path ?? res.images[i]?.path;
      if (!p || !existsSync(p)) continue;
      const raw = join(out, `bruto-${n}-r${round}.png`); await copyFile(p, raw); report.generated += 1;
      const fit = join(out, `fit-${n}-r${round}.png`), fin = join(finalDir, `arte-${n}.png`);
      const [, placed] = await img([{ op: "fit45", in: raw, out: fit }, { op: "logo", in: fit, out: fin, corner: "top_left", width: 230, margin: 54, logos: logos.map((l) => ({ file: join(kit, "public", l.file), backgrounds: l.forBackgrounds })) }]);
      current[n] = fin; prev[n] = raw;
      report.logo = placed;
    }
    const files = screens.map((_, i) => current[i + 1]).filter(Boolean);
    if (files.length < screens.length) { report.rounds.push({ round, error: `faltaram telas: ${screens.length - files.length}` }); if (round === MAX_ROUNDS) break; continue; }
    const by = FORCED_REVIEWER ?? "claude";
    if (FORCED_REVIEWER) report.reviewNote = `revisão feita por ${FORCED_REVIEWER} (não independente nesta rodada)`;
    const rv = await review(by, files, undefined, `revisão ${by} (r${round})`);
    report.rounds.push({ round, review: rv });
    report.final = { files, round };
    await save();
    if (passes(rv, [])) break;
    targets = rv.screens.filter((s) => !s.text_exact || Math.min(...Object.values(s.scores)) < 7).map((s) => s.screen).filter((n) => n >= 1 && n <= screens.length);
    if (!targets.length) break;
    fixes = rv.must_fix;
  }
}

if (engine === "avaliar") {
  // As DUAS casas avaliam as artes finais das 5 estratégias com o mesmo pedido (revisão cruzada medida).
  const finals = {};
  const oldDir = existsSync(join(BASE, ws, "antigo")) ? (await readdir(join(BASE, ws, "antigo")))[0] : undefined;
  if (oldDir) finals.atual = screens.map((_, i) => join(BASE, ws, "antigo", oldDir, `tela-${i + 1}.jpg`)).filter(existsSync);
  for (const e of ["A", "BG", "BC", "C"]) {
    const f = join(BASE, ws, "suite", e, "relatorio.json");
    if (existsSync(f)) { const r = JSON.parse(await readFile(f, "utf8")); if (r.final?.files?.length) finals[e] = r.final.files; }
  }
  report.evaluations = {};
  for (const [e, files] of Object.entries(finals)) {
    report.evaluations[e] = {};
    for (const by of ["claude", "gpt"]) {
      try { report.evaluations[e][by] = await review(by, files, undefined, `avaliação ${by} → ${e}`); }
      catch (error) { report.evaluations[e][by] = { error: String(error.message).slice(0, 200) }; if (/COTA/.test(error.message)) break; }
      await save();
    }
  }
}

await save();
console.log(JSON.stringify({ ok: true, brand: report.brand, engine, seconds: Math.round((Date.now() - t0) / 1000), generated: report.generated, rounds: report.rounds.length,
  final: report.final?.files?.length, verdict: report.rounds.at(-1)?.review?.verdict, min: report.rounds.at(-1)?.review?.min, usdClaude: report.claude.reduce((a, c) => a + c.usd, 0).toFixed(3) }));
