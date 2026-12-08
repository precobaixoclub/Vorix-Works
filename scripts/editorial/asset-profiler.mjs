// QUALIFICAÇÃO VISUAL DA BIBLIOTECA (08/12/2026) — executada à mão (sem timer) sob a trava do piloto:
//   node asset-profiler.mjs <workspace|all> [--limit N] [--per-brand N] [--ids a,b] [--report arquivo.json] [--dry]
// Por marca: varredura determinística no contêiner (asset_profile_scan) → só o que é novo/mudou de verdade → OCR local
// (Tesseract) → classificação em LOTE (até 4 imagens por chamada) no Claude Haiku do servidor, modo enxuto → grava.
// Material sem mudança relevante: só registra a conferência (nenhuma chamada de IA). Cada chamada registra o consumo
// completo (entrada nova, cache gravado/lido, saída, raciocínio, tempo, custo de TABELA — a assinatura não cobra por token).
// Também usado como função (profileWorkspace) pela retomada da refação: perfila SÓ o material novo antes de decidir.
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { commercialFacts, needsProfile, normalizeSemantic, originOf, profilePrompt, profileSchema, profileSummary, PROFILE_VERSION, technicalFacts } from "./asset-profile.mjs";

const basedir = new URL("./", import.meta.url);
const container = "zuno-zuno-api-1";
export const WORKSPACES = ["workspace-mwmumsxd-fmvh3h", "workspace-mscc9pi2-jkvwbo", "workspace-mwmu8kgf-uhe66l", "workspace-cee-prelaunch-mv47cmfh"];
const BATCH = 4;

function run(program, argv, { stdin = "", timeout = 300000 } = {}) {
  return new Promise((resolve) => {
    const child = spawn(program, argv, { stdio: ["pipe", "pipe", "pipe"] });
    const out = [], err = [];
    const timer = setTimeout(() => child.kill(), timeout);
    child.stdout.on("data", (b) => out.push(b)); child.stderr.on("data", (b) => err.push(b));
    child.stdin.on("error", () => undefined);
    child.once("close", (code) => { clearTimeout(timer); resolve({ code, stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8") }); });
    child.stdin.end(stdin);
  });
}
let backendSource;
async function defaultCallContainer(request) {
  backendSource ??= await readFile(new URL("codex-social-backend.mjs", basedir), "utf8");
  const result = await run("docker", ["exec", "-i", container, "node", "--input-type=module"], { stdin: `const request = ${JSON.stringify(request)};\n${backendSource}` });
  if (result.code !== 0) throw new Error(result.stderr.trim().split("\n").slice(-3).join(" ") || `código ${result.code}`);
  return JSON.parse(result.stdout.trim().split("\n").at(-1));
}

/**
 * Perfila os materiais de UMA marca (só os novos/mudados). Devolve { brand, calls, quotaStop }. O modo enxuto do Claude vai
 * por parâmetro (lean: true) — não por variável de ambiente, que vazaria para outros processos (o piloto).
 */
export async function profileWorkspace({ workspaceId, assetIds, max = Infinity, dry = false, callContainer = defaultCallContainer, log = () => undefined }) {
  const { claudeAsk } = await import(new URL("claude-ask.mjs", basedir).href);
  const { claudeLimitState, CLAUDE_QUOTA_FILE } = await import(new URL("ai-relay.mjs", basedir).href);
  const { writeQuotaState } = await import(new URL("codex-quota.mjs", basedir).href);
  const { factLines, ocrLines } = await import(new URL("ocr-check.mjs", basedir).href);
  const calls = [];
  let quotaStop = false;
  const scan = await callContainer({ workspaceId, action: "asset_profile_scan", ...(assetIds ? { assetIds } : {}) });
  const brand = { workspaceId, scanned: scan.assets.length, errors: scan.assets.filter((item) => item.error).map((item) => `${item.name}: ${item.error}`), unchanged: 0, analyzed: 0, pending: [], profiles: [] };
  const needed = [];
  for (const item of scan.assets.filter((entry) => !entry.error)) {
    const why = needsProfile(item.stored, { print: item.print });
    if (why) { needed.push({ ...item, why }); continue; }
    brand.unchanged += 1;
    if (!dry && item.stored?.sha256 !== item.sha256) await callContainer({ workspaceId, action: "asset_profile_save", profiles: [{ assetId: item.assetId, checkedOnly: true, sha256: item.sha256 }] });
  }
  const chosen = needed.slice(0, max);
  brand.pending = needed.slice(chosen.length).map((item) => item.name);
  if (dry) { brand.wouldAnalyze = chosen.map((item) => `${item.name} (${item.why})`); return { brand, calls, quotaStop }; }
  const dir = await mkdtemp("/var/tmp/vorix-perfil-");
  try {
    for (let start = 0; start < chosen.length; start += BATCH) {
      const batch = chosen.slice(start, start + BATCH);
      const files = [];
      for (const [offset, item] of batch.entries()) {
        const image = await callContainer({ workspaceId, action: "asset_profile_image", assetId: item.assetId, original: true });
        const thumb = join(dir, `A${offset + 1}-${item.assetId.slice(-6)}.jpg`);
        await writeFile(thumb, Buffer.from(image.thumb, "base64"), { mode: 0o644 });
        files.push(thumb);
        // Leitura do texto (OCR local, sem IA) no ORIGINAL: informações comerciais identificáveis.
        const original = join(dir, `ocr-${offset + 1}.png`);
        await writeFile(original, Buffer.from(image.original, "base64"));
        const started = Date.now();
        try {
          const lines = await ocrLines(original, { timeout: 90000 });
          item.reading = lines ? { status: "ok", facts: factLines(lines), commercial: commercialFacts(lines), words: lines.join(" ").split(/\s+/).length, ms: Date.now() - started } : { status: "indisponivel" };
        } catch (error) { item.reading = { status: "falhou", error: String(error?.message ?? error).slice(0, 120) }; }
        await rm(original, { force: true });
      }
      const items = batch.map((item, offset) => ({ ref: `A${offset + 1}`, name: item.name, materialType: item.materialType }));
      const started = Date.now();
      let res;
      try {
        res = await claudeAsk({ prompt: profilePrompt(items), schema: profileSchema, images: files, model: process.env.VORIX_PROFILE_MODEL || "haiku", timeout: 300000, tag: "biblioteca:perfil", lean: true });
      } catch (error) {
        const state = claudeLimitState(error?.message);
        calls.push({ workspaceId, assets: batch.map((item) => item.name), ok: false, error: String(error?.message ?? error).slice(0, 300), ms: Date.now() - started, discarded: true, waste: state ? "cota do Claude" : "falha da chamada" });
        if (state) { await writeQuotaState(CLAUDE_QUOTA_FILE, state).catch(() => undefined); quotaStop = true; break; }
        continue;
      }
      const d = res.detail ?? {};
      const call = { workspaceId, assets: batch.map((item) => item.name), ok: true, model: d.model, ms: Date.now() - started, newInputTokens: d.newInputTokens, cacheWriteTokens: d.cacheWriteTokens,
        cacheReadTokens: d.cacheReadTokens, outputTokens: d.outputTokens, thinkingTokens: d.thinkingTokens, turns: d.turns, costUSD: d.costUSD, auxiliary: d.auxiliary };
      calls.push(call);
      const byRef = new Map((res.output?.assets ?? []).map((entry) => [entry.ref, entry]));
      const profiles = [];
      for (const [offset, item] of batch.entries()) {
        const semantic = normalizeSemantic(byRef.get(`A${offset + 1}`));
        if (!semantic) { call.waste = `sem resposta para ${item.name}`; continue; }
        if (item.rules || item.notes) semantic.clientRules = [item.rules, item.notes].filter(Boolean).join(" ").replace(/\s+/g, " ").slice(0, 400);
        const technical = technicalFacts(item.raw);
        profiles.push({ assetId: item.assetId, version: PROFILE_VERSION, sha256: item.sha256, print: item.print, technical, reading: item.reading, semantic,
          summary: profileSummary({ semantic, technical }), origin: originOf({ materialType: item.materialType, kind: item.kind, tags: item.tags, notes: item.notes }),
          analyzer: { model: d.model, batch: batch.length, callMs: call.ms, costUSDShare: Number.isFinite(d.costUSD) ? d.costUSD / batch.length : null, why: item.why } });
      }
      if (profiles.length) await callContainer({ workspaceId, action: "asset_profile_save", profiles });
      brand.analyzed += profiles.length;
      for (const profile of profiles) { brand.profiles.push({ assetId: profile.assetId, summary: profile.summary }); log({ workspaceId, asset: profile.assetId, summary: profile.summary }); }
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
  return { brand, calls, quotaStop };
}

export function totals(report) {
  const sum = (key) => report.calls.reduce((total, call) => total + (Number(call[key]) || 0), 0);
  return { calls: report.calls.length, discarded: report.calls.filter((call) => call.discarded).length, newInputTokens: sum("newInputTokens"), cacheWriteTokens: sum("cacheWriteTokens"),
    cacheReadTokens: sum("cacheReadTokens"), outputTokens: sum("outputTokens"), thinkingTokens: sum("thinkingTokens"), ms: sum("ms"), costUSD: Math.round(sum("costUSD") * 10000) / 10000,
    analyzed: report.brands.reduce((total, brand) => total + brand.analyzed, 0), unchanged: report.brands.reduce((total, brand) => total + brand.unchanged, 0) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const opt = (name) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined; };
  const target = args[0] ?? "all";
  const limit = Number(opt("--limit")) || Infinity;
  const perBrand = Number(opt("--per-brand")) || Infinity;
  const ids = opt("--ids")?.split(",").filter(Boolean);
  const dry = args.includes("--dry");
  const reportFile = opt("--report");
  const { CLAUDE_QUOTA_FILE } = await import(new URL("ai-relay.mjs", basedir).href);
  const { quotaBlocked, readQuotaState } = await import(new URL("codex-quota.mjs", basedir).href);
  if (quotaBlocked(await readQuotaState(CLAUDE_QUOTA_FILE))) { console.error(JSON.stringify({ stop: "cota do Claude esgotada (estado gravado)" })); process.exit(0); }
  const report = { started: new Date().toISOString(), calls: [], brands: [] };
  let budget = limit;
  for (const workspaceId of target === "all" ? WORKSPACES : [target]) {
    if (budget <= 0) break;
    const result = await profileWorkspace({ workspaceId, assetIds: ids, max: Math.min(perBrand, budget), dry, log: (line) => console.log(JSON.stringify(line)) });
    budget -= result.brand.analyzed + (result.brand.wouldAnalyze?.length ?? 0);
    report.calls.push(...result.calls);
    report.brands.push(result.brand);
    if (result.quotaStop) break;
  }
  report.totals = totals(report);
  report.finished = new Date().toISOString();
  if (reportFile) await writeFile(reportFile, JSON.stringify(report, null, 1));
  console.log(JSON.stringify(report.totals));
}
