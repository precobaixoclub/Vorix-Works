/**
 * PROVA COMPARATIVA DOS CINCO CAMINHOS (06/12/2026) — ISOLADA. Não altera o motor de produção, não publica, não agenda,
 * não consome a pauta, não grava na memória criativa de produção. Roda de uma cópia em /var/tmp/arte-comparativa/codigo.
 *   node comparativa.mjs pacote                         pacote comum (pauta, fatos, identidade, ativos, recursos)
 *   node comparativa.mjs <gptimage|gptcode|claudecode|hibrido|atual>   um método, sequencial
 *   node comparativa.mjs avaliar <gpt|claude>           avaliação CEGA (letras) das artes finais
 *   node comparativa.mjs historico                      histórico experimental isolado (títulos, conceitos, composições)
 * Cada método: autonomia total → render/aplicação dos ativos oficiais → revisão do próprio método → no máximo 1 correção.
 * Mede tempo, chamadas, tokens, imagens geradas e usadas, revisões, correções e custo equivalente de API quando verificável.
 */
import { spawn } from "node:child_process";
import { randomInt } from "node:crypto";
import { chmod, copyFile, cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { claudeAsk, CLAUDE } from "/opt/vorix-editorial/claude-ask.mjs";
import { isolatedRun } from "/opt/vorix-editorial/programmatic-video-host.mjs";
import { STUDIO } from "/opt/vorix-editorial/programmatic-studio.mjs";
import { parseCodexEvents } from "/opt/vorix-editorial/codex-events.mjs";
import { resolveGeneratedImage } from "/opt/vorix-editorial/generated-image.mjs";
import { experimentGate, quotaBlocked, readQuotaState, readRateLimits } from "/opt/vorix-editorial/codex-quota.mjs";
import { claudeCost } from "./art-prompts.mjs";
import { METHODS, gptImagePrompt, gptImageSchema, designerPrompt, designerSchema, hybridPlanPrompt, hybridPlanSchema, selfReviewPrompt, selfReviewSchema, blindPrompt, blindSchema, captionPrompt, captionSchema, codexCost, ARTISTIC, TECHNICAL } from "./comparativa-prompts.mjs";

// Prova controlada nova (06/12/2026): CMP_BASE aponta outra pasta, com config.json da pauta (fatos, materiais, referências).
const BASE = process.env.CMP_BASE || "/var/tmp/arte-comparativa";
const CONFIG = existsSync(join(BASE, "config.json")) ? JSON.parse(await readFile(join(BASE, "config.json"), "utf8")) : {};
const PKG = join(BASE, "pacote");
const WS = "workspace-mscc9pi2-jkvwbo";
const IMAGE = "zuno-video-worker:latest";
const OPUS = "claude-opus-5-5";
const KIT_SRC = new URL("../../../assets/art-kit/", import.meta.url).pathname;
const TOOL = new URL("./imgtool.mjs", import.meta.url).pathname;
const BOARD = new URL("./recursos-board.tsx", import.meta.url).pathname;
const FONTS_VAR = "/opt/vorix-editorial/video-kit/public/fonts";
const FONTS_STATIC = "/opt/zuno/src/infrastructure/rendering/assets";
const UPLOADS = "/var/lib/docker/volumes/zuno_uploads/_data/";
const CODEX = "/opt/vorix-editorial/tools/node_modules/.bin/codex";
const CODEX_AUTH = "/var/lib/vorix-codex/.codex/auth.json";
const GENERATED = "/var/lib/vorix-codex/.codex/generated_images";
const GPT_NET = "vorix-estudio-gpt", GPT_PROXY = "http://vorix-estudio-gpt-proxy:3128";
const STUDIO_MINUTES = 30, STUDIO_TURNS = 60, MAX_ROUNDS = 2;
const PROOF_028E = "/var/tmp/vorix-prova-028e/VWX-CAMP-202612-028";
// Prova D2: revisor da peça. "claude" = revisão INDEPENDENTE (outro modelo, outra cota); padrão = o próprio GPT (como na D1).
const REVIEWER = process.env.CMP_REVIEWER === "claude" ? "claude" : "gpt";

const [cmd, arg] = process.argv.slice(2);
const t0 = Date.now();
// TRAVA DE COTA (06/12/2026): etapa experimental que chama modelo só roda com folga — a produção normal tem prioridade.
// Mede a conta (account/rateLimits/read, sem custo) e recusa com o motivo: cota esgotada, uso acima de 70% ou perto das
// rodadas normais (18:15 e 11:15 BRT). Sem leitura da conta, não roda. Não há chave para pular a trava.
if (!["pacote", "letras", "enviar", "enviarfinal", "historico"].includes(cmd)) {
  const limits = await readRateLimits({ command: "runuser", args: ["-u", "vorix-codex", "--", "env", "-i", "PATH=/usr/local/bin:/usr/bin:/bin", "HOME=/var/lib/vorix-codex", "CODEX_HOME=/var/lib/vorix-codex/.codex", CODEX, "app-server"] });
  const stored = quotaBlocked(await readQuotaState("/var/lib/vorix-codex/codex-quota.json"));
  const gate = stored ? { ok: false, reason: stored } : experimentGate(limits, { productionSlotsUtc: ["21:15", "14:15"] });
  if (!gate.ok) { console.error(`[trava de cota] ${cmd}: não executado — ${gate.reason}`); process.exit(3); }
  console.error(`[trava de cota] ${cmd}: ${gate.reason}`);
}
const out = cmd === "pacote" ? PKG : ["revisar", "corrigir"].includes(cmd) ? join(BASE, `${cmd}-${arg}`) : cmd === "historico" ? join(BASE, "historico") : ["letras", "enviar", "enviarfinal"].includes(cmd) ? join(BASE, `envio-${cmd}`) : cmd === "legenda" ? join(BASE, "legendas", String(arg)) : cmd === "avaliar" ? join(BASE, `avaliacao-${arg === "claude" ? "claude" : "gpt"}`) : join(BASE, "metodos", cmd);
const KEY_FILE = process.env.CMP_BASE ? `/root/${process.env.CMP_BASE.split("/").pop()}-chave.json` : "/root/arte-comparativa-chave.json";   // chave letra → método: fora do alcance dos avaliadores (vorix-codex/vorix-claude)
const report = { method: cmd, description: METHODS[cmd], startedAt: new Date().toISOString(), steps: [], codex: [], claude: [], images: { generated: 0, used: 0 }, reviews: 0, corrections: 0, rounds: [], impediments: [] };

// ------------------------------------------------------------------------------------------------ utilidades
const run = (c, args, { input, timeoutMs = 600_000, env } = {}) => new Promise((ok) => {
  const p = spawn(c, args, { stdio: ["pipe", "pipe", "pipe"], ...(env ? { env } : {}) });
  const o = [], e = []; const timer = setTimeout(() => p.kill("SIGKILL"), timeoutMs);
  p.stdout.on("data", (b) => o.push(b)); p.stderr.on("data", (b) => e.push(b)); p.stdin.on("error", () => undefined); p.stdin.end(input ?? "");
  p.on("close", (code) => { clearTimeout(timer); ok({ code, stdout: Buffer.concat(o).toString(), stderr: Buffer.concat(e).toString() }); });
});
const log = (name, ms, extra = {}) => { report.steps.push({ name, seconds: Math.round(ms / 1000), ...extra }); console.error(`[${new Date().toISOString().slice(11, 19)}] ${cmd} ${name} ${Math.round(ms / 1000)}s ${JSON.stringify(extra).slice(0, 260)}`); };
const round3 = (n) => Math.round(n * 1000) / 1000;
const codexUse = (stage, parsed, ms, model, effort) => report.codex.push({ stage, model, effort, seconds: Math.round(ms / 1000), turns: parsed.usage.turns, input: parsed.usage.inputTokens, cached: parsed.usage.cachedInputTokens, output: parsed.usage.outputTokens, skillReads: parsed.skillReads ?? [], threadId: parsed.threadId, usd: round3(codexCost(model, { input: parsed.usage.inputTokens, output: parsed.usage.outputTokens }) ?? 0) });
const claudeUse = (stage, x, ms, extra = {}) => report.claude.push({ stage, seconds: Math.round(ms / 1000), ...x, ...extra, usd: round3(claudeCost(OPUS, x)) });
const totals = () => {
  const sum = (arr, k) => arr.reduce((a, c) => a + (c[k] ?? 0), 0);
  return { calls: report.codex.length + report.claude.length, tokens: sum(report.codex, "input") + sum(report.codex, "output") + sum(report.claude, "input") + sum(report.claude, "cacheWrite") + sum(report.claude, "cacheRead") + sum(report.claude, "output"),
    usd: round3(sum(report.codex, "usd") + sum(report.claude, "usd")), imageCostVerifiable: report.images.generated === 0 };
};
const save = async () => { await mkdir(out, { recursive: true }); await writeFile(join(out, "relatorio.json"), JSON.stringify({ ...report, seconds: Math.round((Date.now() - t0) / 1000), totals: totals() }, null, 1)); };
const rel = (p) => p.slice(BASE.length + 1);
const img = async (ops) => {
  const f = join(out, `ops-${Date.now()}.json`);
  await writeFile(f, JSON.stringify(ops.map((o) => ({ ...o, ...(o.in ? { in: rel(o.in) } : {}), ...(o.out ? { out: rel(o.out) } : {}), ...(o.src ? { src: rel(o.src) } : {}), ...(o.ins ? { ins: o.ins.map(rel) } : {}), ...(o.logos ? { logos: o.logos.map((l) => ({ ...l, file: rel(l.file) })) } : {}) }))));
  await run("chown", ["-R", "1000:1000", BASE]);
  const r = await isolatedRun({ name: "img", mounts: [{ host: BASE, at: "/w", rw: true }, { host: TOOL, at: "/t/imgtool.mjs" }], args: ["/t/imgtool.mjs", `/w/${rel(f)}`], memory: "2g", timeoutMs: 300_000 });
  await rm(f, { force: true });
  if (!r.result?.ok) throw new Error(`imagem: ${r.result?.error ?? r.stderr.slice(-300)}`);
  return r.result.results;
};
const psql = async (sql) => (await run("docker", ["exec", "zuno-zuno-postgres-1", "sh", "-c", `psql -U $POSTGRES_USER -d $POSTGRES_DB -At -c "${sql}"`])).stdout.trim();
/** Janela do piloto (18h15) protegida: nada de IA começa entre 17:30 e 19:15 (Brasília). */
const guard = (stage) => {
  const hm = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
  if (hm >= "17:30" && hm < "19:15") throw new Error(`JANELA: ${stage} não começa às ${hm} (janela do piloto 17:30–19:15)`);
};
const mean = (o) => { const v = Object.values(o ?? {}); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : 0; };

// ------------------------------------------------------------------------------------------------ IAs
async function askCodex(stage, prompt, schema, images, { model = "gpt-6.2-astra", effort = "medium", timeoutMs = 1_200_000 } = {}) {
  guard(stage);
  const ts = Date.now();
  const dir = join(out, `codex-${ts}`); await mkdir(dir, { recursive: true });
  const att = [];
  for (const [i, p] of images.entries()) { const f = join(dir, `entrada-${String(i + 1).padStart(2, "0")}${p.match(/\.\w+$/)?.[0] ?? ".png"}`); await copyFile(p, f); att.push(f); }
  await writeFile(join(dir, "schema.json"), JSON.stringify(schema));
  await writeFile(join(dir, "pedido.txt"), prompt);
  // Só a pasta desta chamada fica legível pelo usuário do Codex (anexos copiados nela); o resto da prova não é exposto.
  await run("chmod", ["a+x", BASE, join(out, ".."), out]); await run("chmod", ["-R", "a+rX", dir]);
  const r = await run("runuser", ["-u", "vorix-codex", "--", "env", "-i", "PATH=/usr/local/bin:/usr/bin:/bin", "HOME=/var/lib/vorix-codex", "CODEX_HOME=/var/lib/vorix-codex/.codex", CODEX,
    "--ask-for-approval", "never", "exec", "-c", `model_reasoning_effort="${effort}"`, "--model", model, "--ephemeral", "--sandbox", "read-only", "--skip-git-repo-check", "--cd", dir, "--json",
    "--output-schema", join(dir, "schema.json"), ...att.flatMap((f) => ["--image", f]), "-"], { input: prompt, timeoutMs });
  const parsed = parseCodexEvents(r.stdout);
  codexUse(stage, parsed, Date.now() - ts, model, effort);
  await writeFile(join(dir, "resposta.txt"), String(parsed.text ?? r.stderr.slice(-2000)));
  if (/usage limit|hit your usage/i.test(r.stdout)) throw new Error("COTA: cota do Codex esgotada");
  let output;
  try { output = JSON.parse(parsed.text ?? "null"); } catch { output = null; }
  if (!output) throw new Error(`${stage}: o Codex não devolveu JSON (${String(parsed.text ?? r.stderr).slice(0, 200)})`);
  return { output, threadId: parsed.threadId, startedMs: ts };
}

async function askClaude(stage, prompt, schema, images) {
  guard(stage);
  const ts = Date.now();
  try {
    const r = await claudeAsk({ prompt, schema, images, model: OPUS, timeout: 900_000 });
    const u = r.usage ?? {};
    claudeUse(stage, { input: Math.max(0, (u.inputTokens ?? 0) - (u.cachedInputTokens ?? 0)), cacheRead: u.cachedInputTokens ?? 0, output: u.outputTokens ?? 0 }, Date.now() - ts);
    return r.output;
  } catch (error) {
    if (/limit|usage/i.test(String(error?.message))) throw new Error(`COTA_CLAUDE: ${String(error.message).slice(0, 200)}`);
    throw error;
  }
}

/** Designer no contêiner isolado: Claude (estúdio do vídeo) ou GPT (estúdio próprio, rede só para a OpenAI). */
async function designer(agent, kit, prompt, round) {
  guard(`designer ${agent} r${round}`);
  const ts = Date.now();
  const so = join(out, `estudio-r${round}`), home = join(out, `home-${agent}`);
  for (const d of [so, home]) await mkdir(d, { recursive: true });
  await writeFile(join(out, `pedido-designer-r${round}.txt`), prompt);
  const id = `vorix-sbx-cmp-${agent}-${Date.now()}`;
  const common = ["run", "--rm", "-i", "--name", id, "--read-only", "--tmpfs", "/tmp:rw,exec,size=3g", "--shm-size", "1g", "--cpus", "4", "--memory", "5g", "--memory-swap", "5g", "--pids-limit", "1024",
    "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--user", "1000:1000", "-w", "/kit", "-v", `${kit}:/kit:rw`, "-v", `${so}:/out:rw`, "-e", "NO_PROXY=localhost,127.0.0.1"];
  let args; const env = { PATH: process.env.PATH ?? "/usr/bin:/bin" };
  if (agent === "claude") {
    env.CLAUDE_CODE_OAUTH_TOKEN = (await readFile(CLAUDE.token, "utf8")).trim();
    args = [...common, "--network", STUDIO.network, "-e", `HTTPS_PROXY=${STUDIO.proxy}`, "-e", `HTTP_PROXY=${STUDIO.proxy}`, "-e", "HOME=/home/estudio", "-e", "CLAUDE_CONFIG_DIR=/home/estudio/.claude",
      "-e", "DISABLE_AUTOUPDATER=1", "-e", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1", "-e", "CLAUDE_CODE_OAUTH_TOKEN", "-v", `${home}:/home/estudio:rw`, "-v", `${STUDIO.tools}:/opt/claude-tools:ro`,
      "--entrypoint", "/opt/claude-tools/node_modules/.bin/claude", IMAGE, "-p", "--output-format", "json", "--json-schema", JSON.stringify(designerSchema), "--permission-mode", "bypassPermissions",
      "--no-session-persistence", "--strict-mcp-config", "--max-turns", String(STUDIO_TURNS), "--disallowedTools", "WebSearch,WebFetch,Task,Agent", "--model", OPUS];
  } else {
    // Cópia TEMPORÁRIA da credencial do Codex (nenhuma renovação acontece aqui) — apagada no fim.
    await copyFile(CODEX_AUTH, join(home, "auth.json")); await chmod(join(home, "auth.json"), 0o600);
    await writeFile(join(so, "schema.json"), JSON.stringify(designerSchema));
    args = [...common, "--network", GPT_NET, "-e", `HTTPS_PROXY=${GPT_PROXY}`, "-e", `HTTP_PROXY=${GPT_PROXY}`, "-e", "HOME=/codexhome", "-e", "CODEX_HOME=/codexhome", "-v", `${home}:/codexhome:rw`,
      "-v", "/opt/vorix-editorial/tools:/opt/codex-tools:ro", "--entrypoint", "/opt/codex-tools/node_modules/.bin/codex", IMAGE,
      "--ask-for-approval", "never", "exec", "-c", 'model_reasoning_effort="medium"', "--model", "gpt-6.2-astra", "--sandbox", "danger-full-access", "--skip-git-repo-check", "--cd", "/kit", "--json", "--output-schema", "/out/schema.json", "-"];
  }
  await run("chown", ["-R", "1000:1000", out]);
  const r = await run("timeout", [String(STUDIO_MINUTES * 60), "docker", ...args], { input: prompt, timeoutMs: STUDIO_MINUTES * 60_000 + 60_000, env });
  await run("docker", ["rm", "-f", id]);
  if (agent === "gpt") {
    await rm(join(home, "auth.json"), { force: true });
    // O designer GPT pode usar a ferramenta NATIVA de imagem dentro do contêiner (autonomia): conta o que ele gerou
    // nesta rodada (generated_images/<sessão>/, criado depois do início) — custo de imagem não verificável na assinatura.
    const gen = join(home, "generated_images");
    for (const d of existsSync(gen) ? await readdir(gen) : []) for (const f of await readdir(join(gen, d))) {
      const st = await stat(join(gen, d, f)).catch(() => undefined);
      if (st?.isFile() && st.mtimeMs >= ts - 5000 && /\.(png|jpe?g|webp)$/i.test(f)) { report.images.generated += 1; (report.images.files ??= []).push(`${d}/${f}`); }
    }
  }
  let output, turns;
  if (agent === "claude") {
    let res; try { res = JSON.parse(r.stdout.trim().split("\n").filter((l) => l.startsWith("{")).at(-1) ?? "null"); } catch { res = null; }
    if (/weekly limit|usage limit|hit your limit/i.test(`${res?.result ?? ""} ${r.stdout.slice(-600)}`)) throw new Error(`COTA_CLAUDE: ${String(res?.result ?? r.stdout).slice(0, 200)}`);
    output = res?.structured_output ?? (() => { try { return JSON.parse(res?.result ?? "null"); } catch { return null; } })();
    const u = res?.usage ?? {}; turns = res?.num_turns;
    claudeUse(`designer (rodada ${round})`, { input: u.input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, output: u.output_tokens ?? 0 }, Date.now() - ts, { turns });
  } else {
    const parsed = parseCodexEvents(r.stdout);
    codexUse(`designer (rodada ${round})`, parsed, Date.now() - ts, "gpt-6.2-astra", "medium");
    turns = parsed.usage.turns;
    if (/usage limit|hit your usage/i.test(r.stdout)) throw new Error("COTA: cota do Codex esgotada");
    try { output = JSON.parse(parsed.text ?? "null"); } catch { output = null; }
  }
  await writeFile(join(out, `designer-r${round}.log`), `${r.stdout.slice(-20000)}\n--- stderr ---\n${r.stderr.slice(-4000)}`);
  log(`designer ${agent} rodada ${round}`, Date.now() - ts, { turns, renders: output?.renders, done: output?.done });
  return output ?? { summary: "sem resultado", decisions: [], fixes: [], renders: 0, done: false };
}

async function selfReview(by, file, copy, stage) {
  const prompt = selfReviewPrompt({ pkg, copy });
  const rv = by === "claude" ? await askClaude(stage, prompt, selfReviewSchema, [file]) : (await askCodex(stage, prompt, selfReviewSchema, [file], { model: "gpt-6.2-astra", effort: "medium" })).output;
  report.reviews += 1;
  return { by, ...rv, artisticMean: mean(rv.artistic), technicalMean: mean(rv.technical), commercialMean: mean(rv.commercial) };
}
/** Melhor versão: aprovada > reprovada; depois a média artística; depois a técnica. */
const better = (a, b) => !a ? b : !b ? a : (a.review?.verdict === "approve") !== (b.review?.verdict === "approve") ? (a.review?.verdict === "approve" ? a : b)
  : (a.review?.artisticMean ?? 0) !== (b.review?.artisticMean ?? 0) ? ((a.review?.artisticMean ?? 0) > (b.review?.artisticMean ?? 0) ? a : b) : ((a.review?.technicalMean ?? 0) >= (b.review?.technicalMean ?? 0) ? a : b);

// ------------------------------------------------------------------------------------------------ pacote comum
const FACTS = [
  { fact: "Vorix Site: crie um site profissional para apresentar e vender. Crie um site profissional, personalize o modelo, organize o catálogo e configure a venda.", source: "site público da Vorix, página /produtos/site (conferido no ar em 06/12/2026)" },
  { fact: "Escolha um modelo, personalize a identidade da sua empresa, organize produtos e publique sua presença digital.", source: "site público, /produtos/site" },
  { fact: "Benefícios: modelos e personalização; site responsivo; catálogo e variações; prévia antes da publicação; domínio próprio; pedidos conforme a configuração.", source: "site público, /produtos/site" },
  { fact: "Editor visual: configure modelo, aparência, conteúdo, vendas, publicação e domínio no editor da Vorix.", source: "site público, /produtos/site" },
  { fact: "Catálogo e loja: apresente fotos, preços e variações e escolha como o visitante entra em contato ou compra.", source: "site público, /produtos/site" },
  { fact: "Apresente sua oferta: mostre o catálogo e ofereça o canal de contato adequado.", source: "site público, página inicial" },
  { fact: "O editor tem configuração e verificação de domínio para publicação.", source: "site público, perguntas frequentes de /produtos/site" },
  { fact: "A Vorix Works é uma empresa de tecnologia especializada no desenvolvimento de sistemas, plataformas SaaS, automações inteligentes e soluções digitais para empresas.", source: "cadastro da empresa (Perfil da Marca)" },
];
const CAVEATS = [
  "Você configura o canal de venda: WhatsApp, carrinho, checkout online com Mercado Pago e frete dependem dos recursos habilitados para a operação (site público, perguntas frequentes)",
  "Pagamentos, frete e marketplaces dependem da modalidade de venda e da disponibilidade das integrações (site público)",
  "Preço: sob consulta; acesso conforme a oferta da conta (site público)",
];
const USED = [
  { headline: "Seu catálogo para vender sob encomenda.", concept: "provas 028/028b", composition: "" },
  { headline: "Mostre o que você faz.", concept: "028c \"A vitrine que convida\"", composition: "título no topo, vitrine real em janela, chamada no rodapé" },
  { headline: "Mostre o que você faz.", concept: "028e \"O detalhe é o convite\"", composition: "fundo escuro liso, vitrine real em destaque + recorte ampliado do contato numa aba roxa, logo no rodapé" },
];
const REFERENCES = "nenhuma referência de publicidade autorizada está cadastrada na biblioteca da marca (tipo \"referência visual\") e a prova não usa anúncios de terceiros sem autorização — trabalhe com o seu repertório, sem imitar campanhas reais.";
const RESOURCES = ["recorte + lupa no detalhe", "janela/aparelho desenhado em CSS + perspectiva", "sangria e escala", "tipografia como imagem", "camadas, profundidade e brilho suave", "anotação com fio + pílula de chamada", "também: máscaras, gradientes, blend modes, grid quebrado, desfoque, foto/3D gerado (quando o método gera imagem)"];

let pkg;
async function loadPackage() {
  const p = JSON.parse(await readFile(join(PKG, "pacote.json"), "utf8"));
  return p;
}

if (cmd === "pacote") {
  await rm(PKG, { recursive: true, force: true }); await mkdir(join(PKG, "public"), { recursive: true }); await mkdir(join(PKG, "thumbs"), { recursive: true });
  const sel = JSON.parse(await readFile(join(BASE, "selecao.json"), "utf8"));
  const i = sel.idea, id = sel.brand.profile?.identity ?? {};
  const primary = sel.brand.logos.find((l) => l.variant === "PRIMARY") ?? sel.brand.logos[0];
  await writeFile(join(PKG, "public", "logo-1.png"), Buffer.from(primary.data, "base64"));
  const symbolKey = await psql("select storage_ref->>'objectKey' from assets where id='asset-mwmywoer-x8pwsm'");
  if (symbolKey && existsSync(UPLOADS + symbolKey)) await copyFile(UPLOADS + symbolKey, join(PKG, "public", "simbolo.png"));
  const materials = [];
  const catalog = CONFIG.materials ?? (sel.screenCatalog ?? []).map((c) => ({ id: c.id, label: c.label }));
  for (const [n, c] of catalog.entries()) {
    if (c.file) { if (!existsSync(c.file)) continue; await copyFile(c.file, join(PKG, "public", `M${n + 1}.src`)); }
    else {
      const key = await psql(`select storage_ref->>'objectKey' from assets where id='${c.id}'`);
      if (!key || !existsSync(UPLOADS + key)) continue;
      await copyFile(UPLOADS + key, join(PKG, "public", `M${n + 1}.src`));
    }
    materials.push({ id: `M${n + 1}`, file: `M${n + 1}.jpg`, label: c.label.replace(/^Captura real — /, ""), assetId: c.id ?? c.file });
  }
  const ops = [{ op: "negative", in: join(PKG, "public", "logo-1.png"), out: join(PKG, "public", "logo-negativo.png") }, { op: "meta", in: join(PKG, "public", "logo-1.png") },
    ...materials.flatMap((m) => [{ op: "jpeg", in: join(PKG, "public", `${m.id}.src`), out: join(PKG, "public", m.file) }, { op: "thumb", in: join(PKG, "public", m.file), out: join(PKG, "thumbs", m.file), max: 1024 }])];
  const res = await img(ops);
  materials.forEach((m, k) => Object.assign(m, { width: res[2 + k * 2].width, height: res[2 + k * 2].height }));
  for (const m of materials) await rm(join(PKG, "public", `${m.id}.src`), { force: true });
  // Referências de QUALIDADE (peças da própria Vorix avaliadas pelo cliente) — nível, nunca molde.
  const qualityRefs = [];
  for (const [n, q] of (CONFIG.qualityRefs ?? []).entries()) { await copyFile(q.file, join(PKG, "public", `ref-${n + 1}${q.file.match(/\.\w+$/)[0]}`)); qualityRefs.push({ file: `ref-${n + 1}${q.file.match(/\.\w+$/)[0]}`, label: q.label }); }
  if (CONFIG.resourcesBoard) {
    await copyFile(CONFIG.resourcesBoard, join(PKG, "public", "recursos.jpg"));
    await img([{ op: "contact", ins: [...materials.map((m) => join(PKG, "public", m.file)), join(PKG, "public", "logo-1.png")], out: join(PKG, "materiais.jpg"), cols: 4, cell: { w: 420, h: 300 } }]);
  } else {
  // Prancha de recursos (render do kit de arte com recursos-board.tsx).
  const kit = join(PKG, "board-kit");
  await cp(join(KIT_SRC, "src"), join(kit, "src"), { recursive: true }); await copyFile(join(KIT_SRC, "render-art.mjs"), join(kit, "render-art.mjs"));
  await copyFile(BOARD, join(kit, "src", "art", "Art.tsx"));
  await mkdir(join(kit, "public", "fonts"), { recursive: true });
  for (const f of await readdir(FONTS_VAR)) if (f.endsWith(".ttf")) await copyFile(join(FONTS_VAR, f), join(kit, "public", "fonts", f));
  for (const f of ["barlow-condensed-bold.ttf", "dm-serif-display-regular.ttf"]) await copyFile(join(FONTS_STATIC, f), join(kit, "public", "fonts", f));
  await copyFile(join(PKG, "public", "M2.jpg"), join(kit, "public", "M2.jpg"));
  await writeFile(join(kit, "src", "brief.json"), JSON.stringify({ screens: [{}] }));
  await writeFile(join(kit, "src", "brief.ts"), `export const BRIEF = ${JSON.stringify({ screens: [{}], palette: [] })} as const;\n`);
  const fo = join(PKG, "board-out"); await mkdir(fo, { recursive: true });
  await run("chown", ["-R", "1000:1000", PKG]);
  const r = await isolatedRun({ name: "arte", mounts: [{ host: kit, at: "/kit" }, { host: fo, at: "/out", rw: true }], args: ["/kit/render-art.mjs"], memory: "4g", timeoutMs: 600_000 });
  if (!r.result?.ok) throw new Error(`prancha de recursos: ${String(r.result?.error ?? r.stderr).slice(-400)}`);
  await img([{ op: "jpeg", in: join(fo, "arte-1.png"), out: join(PKG, "public", "recursos.jpg"), quality: 88 },
    { op: "contact", ins: [...materials.map((m) => join(PKG, "public", m.file)), join(PKG, "public", "logo-1.png")], out: join(PKG, "materiais.jpg"), cols: 4, cell: { w: 420, h: 300 } }]);
  }
  pkg = {
    brand: sel.brand.name, workspaceId: WS,
    pauta: { id: i.id, code: i.externalId, title: i.title, objective: i.commercialObjective, audience: i.targetAudience, keyMessage: i.keyMessage, narrative: i.narrativeStructure, cta: i.cta, approach: i.approach, visualDirection: i.visualDirection, caption: i.caption },
    facts: CONFIG.facts ?? FACTS, caveats: CONFIG.caveats ?? CAVEATS, product: CONFIG.product ?? "Vorix Site",
    identity: { colors: (id.colors ?? []).map((c) => ({ name: c.name, hex: c.hex, role: c.role })), typography: JSON.stringify(id.typography ?? {}), preferred: (id.preferredPatterns ?? []).join(", "), forbidden: (id.forbiddenPatterns ?? []).join(", "),
      tone: id.toneOfVoice ?? "", notes: String(id.notes ?? "").replace(/\s+/g, " ").slice(0, 1500) },
    logos: [{ file: "logo-1.png", desc: "logo oficial (símbolo V roxo e preto + assinatura escura) — para fundos CLAROS" },
      { file: "logo-negativo.png", desc: "versão NEGATIVA (branca, mesma forma) derivada do arquivo oficial — para fundos ESCUROS (não existe versão clara oficial cadastrada)" },
      { file: "simbolo.png", desc: "símbolo oficial (V roxo e preto, sem texto) — elemento gráfico opcional; não substitui o logo" }],
    materials: materials.map(({ id: mid, file, label, width, height }) => ({ id: mid, file, label, width, height })),
    resources: RESOURCES, references: CONFIG.references ?? REFERENCES, used: CONFIG.used ?? USED, qualityRefs,
    // Prova D2: briefing em camadas (obrigatório / informação / inspiração opcional do Bolsão).
    ...(CONFIG.briefMode ? { briefMode: CONFIG.briefMode, benefits: CONFIG.benefits ?? [], userRequirements: CONFIG.userRequirements ?? [] } : {}),
  };
  await writeFile(join(PKG, "pacote.json"), JSON.stringify(pkg, null, 1));
  await writeFile(join(PKG, "pacote.txt"), (await import("./comparativa-prompts.mjs")).packageText(pkg));
  console.log(JSON.stringify({ ok: true, materials: pkg.materials, facts: FACTS.length }));
  process.exit(0);
}

pkg = await loadPackage();
pkg.publicFiles = ["logo-1.png", "logo-negativo.png", "simbolo.png", "recursos.jpg", ...pkg.materials.map((m) => m.file)];
// Nada se perde: rodar de novo um método (ou avaliação) MOVE a saída anterior para <pasta>-anterior-<data>.
if (existsSync(out)) await rename(out, `${out}-anterior-${new Date().toISOString().replace(/[:.]/g, "-")}`);
await mkdir(out, { recursive: true });

/** Kit do método: fontes, ativos do pacote, texto declarado pelo designer (texto.json) entra na verificação. */
async function prepareKit() {
  const kit = join(out, "kit");
  await cp(join(KIT_SRC, "src"), join(kit, "src"), { recursive: true });
  await copyFile(join(KIT_SRC, "render-art.mjs"), join(kit, "render-art.mjs"));
  await mkdir(join(kit, "public", "fonts"), { recursive: true });
  for (const f of await readdir(FONTS_VAR)) if (f.endsWith(".ttf")) await copyFile(join(FONTS_VAR, f), join(kit, "public", "fonts", f));
  for (const f of ["barlow-condensed-bold.ttf", "dm-serif-display-regular.ttf"]) await copyFile(join(FONTS_STATIC, f), join(kit, "public", "fonts", f));
  for (const f of pkg.publicFiles) await copyFile(join(PKG, "public", f), join(kit, "public", f));
  const brief = { brand: pkg.brand, palette: pkg.identity.colors, logo: "logo-1.png", logos: pkg.logos, materials: pkg.materials, screens: [{}] };
  await writeFile(join(kit, "src", "brief.json"), JSON.stringify(brief));
  await writeFile(join(kit, "src", "brief.ts"), `// Gerado pela prova comparativa.\nexport const BRIEF = ${JSON.stringify(brief, null, 1)} as const;\n`);
  await writeFile(join(kit, "src", "art", "Art.tsx"), `import React from "react";\nimport { AbsoluteFill } from "remotion";\n// Ponto de partida vazio: o designer escreve este arquivo inteiro.\nexport const Art: React.FC = () => <AbsoluteFill style={{ background: "#ffffff" }} />;\n`);
  await writeFile(join(kit, "render.mjs"), `// Render do designer: o texto declarado em /kit/src/texto.json vira o texto obrigatório conferido no render.\nimport { existsSync, readFileSync, writeFileSync } from "node:fs";\nconst b = JSON.parse(readFileSync("/kit/src/brief.json", "utf8"));\nif (existsSync("/kit/src/texto.json")) { try { const t = JSON.parse(readFileSync("/kit/src/texto.json", "utf8")); b.screens = [{ mustInclude: Object.fromEntries(["headline", "support", "cta"].filter((k) => t[k]).map((k) => [k, t[k]])) }]; writeFileSync("/kit/src/brief.json", JSON.stringify(b)); } catch (e) { console.error("texto.json ilegível: " + e.message); } }\nawait import("/kit/render-art.mjs");\n`);
  return kit;
}
async function syncText(kit) {
  const b = JSON.parse(await readFile(join(kit, "src", "brief.json"), "utf8"));
  try { const t = JSON.parse(await readFile(join(kit, "src", "texto.json"), "utf8")); b.screens = [{ mustInclude: Object.fromEntries(["headline", "support", "cta"].filter((k) => t[k]).map((k) => [k, t[k]])) }]; await writeFile(join(kit, "src", "brief.json"), JSON.stringify(b)); return t; }
  catch { return undefined; }
}
async function renderFinal(kit, tag) {
  const tr = Date.now();
  const fo = join(out, `render-${tag}`); await mkdir(fo, { recursive: true });
  await run("chown", ["-R", "1000:1000", fo, kit]);
  const r = await isolatedRun({ name: "arte", mounts: [{ host: kit, at: "/kit" }, { host: fo, at: "/out", rw: true }], args: ["/kit/render-art.mjs"], memory: "4g", timeoutMs: 600_000 });
  log(`render ${tag}`, Date.now() - tr, { ok: r.result?.ok, problems: r.result?.problems?.length });
  if (!r.result?.ok) return { ok: false, error: String(r.result?.error ?? r.stderr).slice(-600) };
  await cp(join(kit, "src"), join(out, `fonte-${tag}`), { recursive: true });
  return { ok: true, problems: r.result.problems, file: join(fo, "arte-1.png") };
}


// ------------------------------------------------------------------------------------------------ letras (cegas) e envio
const BLIND = join(BASE, "avaliacao-cega");
async function collectFinals() {
  const finals = [];
  for (const m of Object.keys(METHODS)) {
    const f = join(BASE, "metodos", m, "relatorio.json");
    if (!existsSync(f)) continue;
    const r = JSON.parse(await readFile(f, "utf8"));
    if (r.final?.file && existsSync(r.final.file)) finals.push({ method: m, file: r.final.file, copy: r.copy });
  }
  return finals;
}
/** Letras sorteadas SÓ para as artes ainda sem letra; as já atribuídas (e enviadas) nunca mudam. Chave fora do alcance dos avaliadores. */
async function assignLetters() {
  await mkdir(join(BLIND, "cego"), { recursive: true });
  const key = existsSync(KEY_FILE) ? JSON.parse(await readFile(KEY_FILE, "utf8")) : [];
  const free = "ABCDE".split("").filter((l) => !key.some((k) => k.letter === l));
  const fresh = [];
  for (const f of (await collectFinals()).filter((x) => !key.some((k) => k.method === x.method))) {
    const letter = free.splice(randomInt(free.length), 1)[0];
    key.push({ letter, method: f.method, copy: f.copy, assignedAt: new Date().toISOString() }); fresh.push({ letter, file: f.file });
  }
  if (fresh.length) await img(fresh.map((f) => ({ op: "jpeg", in: f.file, out: join(BLIND, "cego", `${f.letter}.jpg`), quality: 95, size: { w: 1080, h: 1350 } })));
  await writeFile(KEY_FILE, JSON.stringify(key, null, 1)); await chmod(KEY_FILE, 0o600);
  report.lettersAssigned = fresh.map((f) => f.letter).sort();
  return key;
}

// ------------------------------------------------------------------------------------------------ métodos
try {

  if (cmd === "letras") await assignLetters();

  if (cmd === "legenda") {
    // Legenda da arte, escrita pelo PRÓPRIO método (mesmo pedido para todos); o motor atual usa a legenda real da 028e.
    const m = String(arg);
    const r = JSON.parse(await readFile(join(BASE, "metodos", m, "relatorio.json"), "utf8"));
    let caption, source;
    if (m === "atual") { const p = JSON.parse(await readFile(join(PROOF_028E, "relatorio.json"), "utf8")); caption = p.caption?.applied ? p.caption.proposed : p.caption?.original; source = "legenda real da prova 028e"; }
    else {
      const prompt = captionPrompt({ pkg, copy: r.copy, concept: r.concept });
      const res = ["gptimage", "gptcode"].includes(m) ? (await askCodex(`legenda (${m})`, prompt, captionSchema, [r.final.file], { model: "gpt-6.2-astra", effort: "medium" })).output : await askClaude(`legenda (${m})`, prompt, captionSchema, [r.final.file]);
      caption = res.caption; source = ["gptimage", "gptcode"].includes(m) ? "gpt-6.2-astra (mesmo modelo do método)" : `${OPUS} (mesmo modelo do método)`;
    }
    await writeFile(join(BASE, "metodos", m, "legenda.json"), JSON.stringify({ caption, source, at: new Date().toISOString() }, null, 1));
    report.caption = { method: m, chars: caption?.length };
  }

  if (cmd === "enviar") {
    // WhatsApp: SÓ a arte (resolução original) + "Arte <letra>" + a legenda. Só as letras ainda não enviadas.
    const key = JSON.parse(await readFile(KEY_FILE, "utf8"));
    const items = [], sending = [];
    for (const k of key.filter((x) => !x.sentAt).sort((a, b) => a.letter.localeCompare(b.letter))) {
      const lf = join(BASE, "metodos", k.method, "legenda.json");
      if (!existsSync(lf)) throw new Error(`legenda ausente para a arte ${k.letter}`);
      const { caption } = JSON.parse(await readFile(lf, "utf8"));
      items.push({ image: (await readFile(join(BLIND, "cego", `${k.letter}.jpg`))).toString("base64"), caption: `Arte ${k.letter}\n\n${caption}` }); sending.push(k);
    }
    if (items.length) {
      const sender = await readFile(new URL("./send-whatsapp.mjs", import.meta.url), "utf8");
      const r = await run("docker", ["exec", "-i", "zuno-zuno-api-1", "node", "--input-type=module"], { input: `const payload = ${JSON.stringify({ tenantId: "tenant-vorix", workspaceId: WS, items })};\n${sender}`, timeoutMs: 300_000 });
      const res = JSON.parse(r.stdout.trim().split("\n").at(-1) || "{}");
      if (!res.ok) throw new Error(`WhatsApp: ${r.stderr.slice(-300)}`);
      for (const k of sending.slice(0, res.sent)) k.sentAt = new Date().toISOString();
      await writeFile(KEY_FILE, JSON.stringify(key, null, 1)); await chmod(KEY_FILE, 0o600);
    }
    report.sent = sending.map((k) => k.letter);
  }

  if (cmd === "revisar" || cmd === "corrigir") {
    // Prova D1 (06/12): a 1ª revisão usou um critério de público fixo da pauta anterior (defeito do código da prova).
    // "revisar" refaz SÓ a revisão da versão existente; "corrigir" faz a rodada de correção com os pontos dessa revisão.
    const m = String(arg);
    const dir = join(BASE, "metodos", m);
    const r = JSON.parse(await readFile(join(dir, "relatorio.json"), "utf8"));
    const last = r.rounds.at(-1);
    if (cmd === "revisar") {
      report.review = await selfReview(REVIEWER, last.file, last.copy, `revisão ${REVIEWER === "claude" ? "independente (Claude)" : "própria GPT"} refeita (r${last.round})`);
      await writeFile(join(dir, `revisao-refeita-r${last.round}${REVIEWER === "claude" ? "-claude" : ""}.json`), JSON.stringify(report.review, null, 1));
    } else {
      const rv = JSON.parse(await readFile(join(dir, `revisao-refeita-r${last.round}.json`), "utf8"));
      const round = last.round + 1;
      const atts = [join(PKG, "public", "recursos.jpg"), ...pkg.materials.map((x) => join(PKG, "thumbs", x.file)), join(PKG, "public", "logo-1.png"), ...(pkg.qualityRefs ?? []).map((q) => join(PKG, "public", q.file)), join(dir, `bruto-r${last.round}.png`)];
      const logos = [{ file: join(PKG, "public", "logo-1.png"), backgrounds: ["LIGHT"] }, { file: join(PKG, "public", "logo-negativo.png"), backgrounds: ["DARK"] }];
      const tg = Date.now();
      const { output: res, threadId, startedMs } = await askCodex(`GPT Image peça completa (r${round})`, gptImagePrompt({ pkg, fixes: rv.must_fix, previous: true }), gptImageSchema, atts, { model: "gpt-6.2-astra", effort: "medium", timeoutMs: 2_400_000 });
      const { asset } = await resolveGeneratedImage({ claimed: res.image_path, threadId, generatedDir: GENERATED, startedMs });
      const raw = join(dir, `bruto-r${round}.png`); await copyFile(asset, raw); report.images.generated += 1;
      log(`GPT Image r${round}`, Date.now() - tg, { corner: res.logo_corner, offset: res.frame_offset });
      const fit = join(dir, `enquadrada-r${round}.png`), fin = join(dir, `final-r${round}.png`);
      const ops = [{ op: "fit45", in: raw, out: fit, ...(typeof res.frame_offset === "number" ? { offset: Math.min(1, Math.max(0, res.frame_offset)) } : {}) }];
      let base = fit;
      const mat = res.screen_insert?.use ? pkg.materials.find((x) => x.id === res.screen_insert.material || x.file === res.screen_insert.material) : undefined;
      if (mat) { ops.push({ op: "paste", in: fit, out: join(dir, `tela-r${round}.png`), src: join(PKG, "public", mat.file), crop: res.screen_insert.crop, box: res.screen_insert.box, radius: res.screen_insert.radius }); base = join(dir, `tela-r${round}.png`); }
      ops.push({ op: "logo", in: base, out: fin, corner: res.logo_corner, width: 230, margin: 54, logos });
      await img(ops);
      const version = { round, file: fin, copy: res.copy, concept: res.concept, decisions: res.decisions, frameOffset: res.frame_offset };
      version.review = await selfReview("gpt", fin, res.copy, `revisão própria GPT (r${round})`);
      report.version = version;
      // Melhor versão preservada: compara com a revisão REFEITA da versão anterior.
      const prev = { ...last, review: { ...rv, artisticMean: mean(rv.artistic), technicalMean: mean(rv.technical) } };
      report.best = better(prev, version) === version ? round : last.round;
      await writeFile(join(dir, `correcao-r${round}.json`), JSON.stringify({ version, best: report.best }, null, 1));
    }
  }

  if (cmd === "enviarfinal") {
    // Prova controlada: WhatsApp recebe SÓ a arte final (resolução original) e a legenda.
    const m = String(arg);
    const r = JSON.parse(await readFile(join(BASE, "metodos", m, "relatorio.json"), "utf8"));
    const { caption } = JSON.parse(await readFile(join(BASE, "metodos", m, "legenda.json"), "utf8"));
    const jpg = join(out, "final.jpg");
    await img([{ op: "jpeg", in: r.final.file, out: jpg, quality: 95, size: { w: 1080, h: 1350 } }]);
    const sender = await readFile(new URL("./send-whatsapp.mjs", import.meta.url), "utf8");
    const sr = await run("docker", ["exec", "-i", "zuno-zuno-api-1", "node", "--input-type=module"], { input: `const payload = ${JSON.stringify({ tenantId: "tenant-vorix", workspaceId: WS, items: [{ image: (await readFile(jpg)).toString("base64"), caption }] })};\n${sender}`, timeoutMs: 300_000 });
    const res = JSON.parse(sr.stdout.trim().split("\n").at(-1) || "{}");
    if (!res.ok) throw new Error(`WhatsApp: ${sr.stderr.slice(-300)}`);
    report.sent = { method: m, at: new Date().toISOString(), captionChars: caption.length };
  }

  if (cmd === "atual") {
    // Referência do motor atual: a arte da 028e, sem nova geração. Números do relatório da prova 028e.
    const r = JSON.parse(await readFile(join(PROOF_028E, "relatorio.json"), "utf8"));
    await copyFile(join(PROOF_028E, "tela-1.jpg"), join(out, "final.jpg"));
    report.final = { file: join(out, "final.jpg"), source: "prova 028e (06/12/2026, motor 0ec196c4) — não gerada de novo" };
    report.copy = { headline: r.copy?.headline, support: r.copy?.support, cta: r.contract?.copy?.[0]?.cta };
    report.concept = { name: r.direction?.name, idea: r.direction?.idea };
    report.reference028e = { calls: 4, tokens: 59705, seconds: 267, imagesGenerated: 0, reviews: "2 revisões de cena + 1 revisão de arte (descartada)", usd: 0.57, note: "medido na prova 028e" };
  }

  if (cmd === "gptimage") {
    const atts = [join(PKG, "public", "recursos.jpg"), ...pkg.materials.map((m) => join(PKG, "thumbs", m.file)), join(PKG, "public", "logo-1.png"), ...(pkg.qualityRefs ?? []).map((q) => join(PKG, "public", q.file))];
    const logos = [{ file: join(PKG, "public", "logo-1.png"), backgrounds: ["LIGHT"] }, { file: join(PKG, "public", "logo-negativo.png"), backgrounds: ["DARK"] }];
    let fixes = [], previous, best;
    for (let round = 1; round <= MAX_ROUNDS; round += 1) {
      const tg = Date.now();
      const { output: res, threadId, startedMs } = await askCodex(`GPT Image peça completa (r${round})`, gptImagePrompt({ pkg, fixes, previous: Boolean(previous) }), gptImageSchema, [...atts, ...(previous ? [previous] : [])], { model: "gpt-6.2-astra", effort: "medium", timeoutMs: 2_400_000 });
      const { asset, recovered } = await resolveGeneratedImage({ claimed: res.image_path, threadId, generatedDir: GENERATED, startedMs });
      const raw = join(out, `bruto-r${round}.png`); await copyFile(asset, raw); report.images.generated += 1;
      log(`GPT Image r${round}`, Date.now() - tg, { recovered: recovered ? recovered.slice(0, 120) : undefined, corner: res.logo_corner, screen: res.screen_insert?.use });
      const fit = join(out, `enquadrada-r${round}.png`), fin = join(out, `final-r${round}.png`);
      const ops = [{ op: "fit45", in: raw, out: fit, ...(typeof res.frame_offset === "number" ? { offset: Math.min(1, Math.max(0, res.frame_offset)) } : {}) }];
      let base = fit;
      const mat = res.screen_insert?.use ? pkg.materials.find((m) => m.id === res.screen_insert.material || m.file === res.screen_insert.material || res.screen_insert.material?.startsWith(`${m.id} `)) : undefined;
      if (mat) { ops.push({ op: "paste", in: fit, out: join(out, `tela-r${round}.png`), src: join(PKG, "public", mat.file), crop: res.screen_insert.crop, box: res.screen_insert.box, radius: res.screen_insert.radius }); base = join(out, `tela-r${round}.png`); }
      ops.push({ op: "logo", in: base, out: fin, corner: res.logo_corner, width: 230, margin: 54, logos });
      const placed = await img(ops);
      const version = { round, file: fin, copy: res.copy, concept: res.concept, decisions: res.decisions, screenInsert: res.screen_insert, logo: placed.at(-1), paste: mat ? placed[1] : undefined };
      version.review = await selfReview(REVIEWER, fin, res.copy, `revisão ${REVIEWER === "claude" ? "independente (Claude)" : "própria GPT"} (r${round})`);
      report.rounds.push(version); best = better(best, version);
      await save();
      if (version.review.verdict === "approve" || round === MAX_ROUNDS) break;
      fixes = version.review.must_fix; previous = raw; report.corrections += 1;
    }
    report.images.used = best ? 1 : 0;
    report.final = best && { file: best.file, round: best.round }; report.copy = best?.copy; report.concept = best?.concept;
  }

  if (["gptcode", "claudecode", "hibrido"].includes(cmd)) {
    const agent = cmd === "gptcode" ? "gpt" : "claude";
    const tp = Date.now();
    const kit = await prepareKit();
    log("kit", Date.now() - tp, { files: pkg.publicFiles.length });
    let plan;
    if (cmd === "hibrido") {
      plan = await askClaude("plano (diretor criativo)", hybridPlanPrompt({ pkg }), hybridPlanSchema, [join(PKG, "public", "recursos.jpg"), ...pkg.materials.map((m) => join(PKG, "thumbs", m.file))]);
      report.plan = plan;
      for (const asset of plan.generated ?? []) {
        const tg = Date.now();
        try {
          const size = asset.aspect === "portrait" ? "retrato (1024×1536)" : asset.aspect === "landscape" ? "paisagem (1536×1024)" : "quadrado (1024×1024)";
          const { output: res, threadId, startedMs } = await askCodex(`GPT Image: ${asset.name}`, `Use a ferramenta nativa de geração de imagem exatamente UMA vez, enviando EXATAMENTE o pedido abaixo (não resuma nem reescreva) em formato ${size}. Não leia arquivos nem habilidades. Responda JSON com image_path = caminho absoluto da imagem.\n\nPEDIDO:\n${asset.prompt}\n\nSem letras, números, logotipos, telas ou interfaces na imagem.`,
            { type: "object", additionalProperties: false, required: ["image_path"], properties: { image_path: { type: "string" } } }, [], { model: "gpt-6.2-sol", effort: "medium" });
          const { asset: file } = await resolveGeneratedImage({ claimed: res.image_path, threadId, generatedDir: GENERATED, startedMs });
          const name = `gen-${asset.name.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").slice(0, 30)}.png`;
          await copyFile(file, join(kit, "public", name)); await copyFile(file, join(out, name));
          const [m] = await img([{ op: "meta", in: join(kit, "public", name) }]);
          pkg.publicFiles.push(name);
          pkg.materials = [...pkg.materials, { id: asset.name, file: name, label: `GERADO pelo GPT Image para: ${asset.purpose}`, width: m.width, height: m.height }];
          report.images.generated += 1;
          log(`GPT Image ${asset.name}`, Date.now() - tg, { ok: true });
        } catch (error) { log(`GPT Image ${asset.name}`, Date.now() - tg, { error: String(error.message).slice(0, 160) }); if (/COTA|JANELA/.test(error.message)) throw error; }
      }
      await save();
    }
    let fixes = [], best;
    for (let round = 1; round <= MAX_ROUNDS; round += 1) {
      const studio = await designer(agent, kit, designerPrompt({ pkg, agent, plan, fixes, round }), round);
      const text = await syncText(kit);
      const render = await renderFinal(kit, `r${round}`);
      if (!render.ok) { report.rounds.push({ round, studio, error: render.error }); fixes = [`o código não renderizou: ${render.error.slice(0, 300)}`]; report.corrections += 1; await save(); continue; }
      const copy = text ?? studio.copy;
      const version = { round, file: render.file, copy, concept: studio.concept, studio, problems: render.problems };
      version.review = await selfReview(agent, render.file, copy, `revisão própria ${agent} (r${round})`);
      if (render.problems.length && version.review.verdict === "approve") version.review.verdict = "reject";
      report.rounds.push(version); best = better(best, version);
      await save();
      if (version.review.verdict === "approve" || round === MAX_ROUNDS) break;
      fixes = [...render.problems.map((p) => `medido: ${p}`), ...version.review.must_fix]; report.corrections += 1;
    }
    if (best) {
      const src = await readFile(join(out, `fonte-r${best.round}`, "art", "Art.tsx"), "utf8").catch(() => "");
      const extra = await readdir(join(out, `fonte-r${best.round}`, "art")).catch(() => []);
      let all = src; for (const f of extra.filter((f) => f !== "Art.tsx")) all += await readFile(join(out, `fonte-r${best.round}`, "art", f), "utf8").catch(() => "");
      // Imagem usada = arquivo referenciado no código final que não veio do pacote (gerada pelo método).
      const kitFiles = (await readdir(join(kit, "public"))).filter((f) => f !== "fonts");
      report.images.used = kitFiles.filter((f) => !["logo-1.png", "logo-negativo.png", "simbolo.png", "recursos.jpg", ...pkg.materials.filter((m) => !m.file.startsWith("gen-")).map((m) => m.file)].includes(f) && all.includes(f)).length;
      report.images.usedFiles = kitFiles.filter((f) => all.includes(f));
      report.materialsUsed = pkg.publicFiles.filter((f) => !f.startsWith("gen-") && all.includes(f));
    }
    report.final = best && { file: best.file, round: best.round }; report.copy = best?.copy; report.concept = best?.concept;
  }

  if (cmd === "avaliar") {
    const by = arg === "claude" ? "claude" : "gpt";
    const dir = join(BASE, "avaliacao-cega"); await mkdir(join(dir, "cego"), { recursive: true });
    const key = await assignLetters();
    const missing = Object.keys(METHODS).filter((m) => !key.some((k) => k.method === m));
    if (missing.length && process.env.CMP_PARTIAL !== "1") throw new Error(`INCOMPLETO: faltam ${missing.length} arte(s) — avaliação cega adiada`);
    // Ordem própria de cada avaliador (sorteada) — reduz o viés de posição; a chave nunca vai ao avaliador.
    const order = key.map((k) => k.letter);
    for (let k = order.length - 1; k > 0; k -= 1) { const j = randomInt(k + 1); [order[k], order[j]] = [order[j], order[k]]; }
    const files = [...order.map((l) => join(dir, "cego", `${l}.jpg`)), join(PKG, "materiais.jpg")];
    // Cegueira garantida: os relatórios dos métodos ficam fechados para outros usuários durante a avaliação.
    await run("chmod", ["-R", "o-rwx", join(BASE, "metodos")]);
    const prompt = blindPrompt({ pkg: { ...pkg, used: [] }, letters: order });
    const schema = blindSchema(order);
    const result = by === "claude" ? await askClaude("avaliação cega (Claude)", prompt, schema, files) : (await askCodex("avaliação cega (GPT)", prompt, schema, files, { model: "gpt-6.2-astra", effort: "high", timeoutMs: 1_800_000 })).output;
    for (const p of result.pieces ?? []) Object.assign(p, { artisticMean: mean(p.artistic), technicalMean: mean(p.technical), commercialMean: mean(p.commercial) });
    report.evaluation = { by, order, result };
    await writeFile(join(dir, `avaliacao-${by}.json`), JSON.stringify({ by, order, result, usage: by === "claude" ? report.claude : report.codex }, null, 1));
  }

  if (cmd === "historico") {
    // Histórico EXPERIMENTAL isolado (não é a memória criativa de produção): títulos, conceitos e composições repetidos.
    const pieces = [];
    for (const m of Object.keys(METHODS)) {
      const f = join(BASE, "metodos", m, "relatorio.json");
      if (!existsSync(f)) continue;
      const r = JSON.parse(await readFile(f, "utf8"));
      if (r.final?.file && existsSync(r.final.file)) pieces.push({ id: m, file: r.final.file, headline: r.copy?.headline ?? "", concept: `${r.concept?.name ?? ""} ${r.concept?.idea ?? ""}` });
    }
    for (const [id, d] of [["prova-028c", "/var/tmp/vorix-prova-028c/VWX-CAMP-202612-028"], ["prova-028e", PROOF_028E]]) {
      if (!existsSync(join(d, "tela-1.jpg"))) continue;
      const r = JSON.parse(await readFile(join(d, "relatorio.json"), "utf8"));
      if (id === "prova-028e" && pieces.some((p) => p.id === "atual")) continue;
      pieces.push({ id, file: join(d, "tela-1.jpg"), headline: r.copy?.headline ?? "", concept: `${r.direction?.name ?? ""} ${r.direction?.idea ?? ""}` });
    }
    const local = [];
    for (const p of pieces) { const f = join(out, `${p.id}.img`); await copyFile(p.file, f); local.push(f); }
    const hashes = await img(local.map((f) => ({ op: "dhash", in: f })));
    pieces.forEach((p, k) => { p.dhash = hashes[k].dhash; });
    for (const f of local) await rm(f, { force: true });
    const tokens = (s) => new Set(String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(" ").filter((w) => w.length > 3));
    const jaccard = (a, b) => { const A = tokens(a), B = tokens(b); const inter = [...A].filter((w) => B.has(w)).length; return A.size + B.size ? Math.round((inter / (A.size + B.size - inter)) * 100) / 100 : 0; };
    const hamming = (a, b) => [...(BigInt(`0x${a}`) ^ BigInt(`0x${b}`)).toString(2)].filter((c) => c === "1").length;
    const pairs = [];
    for (let a = 0; a < pieces.length; a += 1) for (let b = a + 1; b < pieces.length; b += 1) {
      const x = pieces[a], y = pieces[b];
      const pair = { a: x.id, b: y.id, headline: jaccard(x.headline, y.headline), concept: jaccard(x.concept, y.concept), composition: hamming(x.dhash, y.dhash) };
      pair.flags = [pair.headline >= 0.6 ? "título repetido" : "", pair.concept >= 0.45 ? "conceito parecido" : "", pair.composition <= 12 ? "composição parecida" : ""].filter(Boolean);
      pairs.push(pair);
    }
    report.history = { pieces: pieces.map(({ file, ...p }) => p), pairs, note: "histórico experimental isolado — não grava na memória criativa de produção" };
    await writeFile(join(BASE, "historico.json"), JSON.stringify(report.history, null, 1));
  }
} catch (error) {
  const msg = String(error?.message ?? error);
  report.error = msg.slice(0, 600);
  if (/^COTA|^JANELA|^INCOMPLETO/.test(msg)) report.impediments.push(msg.slice(0, 300));
}

await save();
console.log(JSON.stringify({ ok: !report.error, method: cmd, seconds: Math.round((Date.now() - t0) / 1000), images: report.images, rounds: report.rounds.length, reviews: report.reviews, corrections: report.corrections,
  final: report.final?.file, copy: report.copy, verdict: report.rounds.at(-1)?.review?.verdict, artistic: report.rounds.map((r) => r.review?.artisticMean), technical: report.rounds.map((r) => r.review?.technicalMean), totals: totals(), error: report.error, impediments: report.impediments }));
