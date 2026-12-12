#!/usr/bin/env node
// BATERIA DE REGRESSÃO DETERMINÍSTICA (10/12/2026, fase 1 da consolidação). Reproduz execuções GRAVADAS das referências
// protegidas (positivas e negativas) pelo motor ATUAL em modo regressão (regression-mode.mjs) e compara o veredito com o
// esperado de cada caso (regression/casos.json). Sem IA, sem imagem paga, sem escrita na produção — e isso é CONFERIDO:
// cada caso roda sem acesso às credenciais de IA (systemd InaccessiblePaths) e o estado da produção (banco e arquivos do
// piloto) é fotografado antes e depois; qualquer diferença reprova a bateria. Desde 12/12/2026 o banco é aberto SOMENTE
// LEITURA para os casos (sonda antes do 1º caso): diferença no banco vira atividade concorrente registrada; arquivo, não.
//
// Classificação de cada caso:
//   PASSOU                 — o veredito bate com o esperado;
//   REGRESSAO              — o veredito mudou e o contexto da marca é o mesmo da linha de base: mudança de CÓDIGO;
//   INCONCLUSIVO_CONTEXTO  — o veredito mudou, mas a Biblioteca/o Perfil da marca mudaram desde a linha de base
//                            (material novo, recaptura do site): exige olhar humano, nunca é tratado como "passou";
//   COMPOSICAO_ALTERADA    — (só casos que devem ser APROVADOS) o veredito bate, mas a arte montada pelo código atual não é a gravada (mudança no
//                            enquadramento/logo/texto desde a gravação) e a nova montagem não foi aceita em casos.json
//                            (esperado.composicaoAceita, com justificativa) — exige comparação visual humana;
//   SEM_LINHA_DE_BASE      — o caso ainda não tem contexto registrado (só na primeira execução);
//   ERRO                   — a reprodução não terminou (falha de execução).
// O esperado de um caso NUNCA é atualizado por este script: mudança intencional de comportamento exige editar casos.json
// com justificativa e autorização (campo "historico"). `--registrar-contexto` só grava, na pasta de saída, uma cópia dos
// casos com o contexto atual, para revisão humana.
//
// Uso (no servidor, com a trava do piloto JÁ tomada pelo chamador — o deploy, ou à mão):
//   flock -w 900 /run/vorix-editorial.lock node regression-run.mjs [--dir <scripts>] [--casos <arquivo>] [--saida <pasta>]
//                                                                  [--so id1,id2] [--rapida] [--registrar-contexto]
//   --rapida: só os casos marcados "rapida": true (a amostra que o deploy do piloto exige antes da troca).
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { profileEnv } from "./production-profile.mjs";
import { READ_ONLY_DB } from "./regression-mode.mjs";

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const flag = (name) => args.includes(name);
const here = new URL("./", import.meta.url).pathname;
const DIR = resolve(opt("--dir", here));
const CASES_FILE = resolve(opt("--casos", join(here, "regression", "casos.json")));
const OUT = resolve(opt("--saida", `/var/tmp/vorix-regressao-${new Date().toISOString().replace(/[:.]/g, "-")}`));
const ONLY = opt("--so", "")?.split(",").filter(Boolean) ?? [];
const REGISTER = flag("--registrar-contexto");
const QUICK = flag("--rapida");
const LOCK = "/run/vorix-editorial.lock";
const AGENT_HOME = "/var/lib/vorix-codex";
const REF_ROOT = join(AGENT_HOME, "referencias");
const CASE_TIMEOUT_MS = 15 * 60 * 1000;
// Credenciais de IA que um caso NUNCA alcança (o "-" do systemd ignora caminho inexistente).
const SECRET_PATHS = ["/etc/vorix-claude", join(AGENT_HOME, ".codex"), join(AGENT_HOME, ".codex-api"), "/opt/zuno", "/root", "/var/lib/docker"];
// Produção montada SOMENTE LEITURA para o caso: só a pasta de trabalho do motor (jobs, apagada por ele) e a saída da bateria
// aceitam escrita. Uma escrita que escape vira erro do caso — nunca uma alteração silenciosa.
const READ_ONLY_PATHS = [AGENT_HOME, "/opt/vorix-editorial", "/etc/systemd"];
const WRITABLE_PATHS = [join(AGENT_HOME, "jobs")];
// Tabelas que o motor alcança pelo backend: contadores de inserção/alteração/exclusão do PostgreSQL antes e depois.
const WATCHED_TABLES = "^(editorial_|publication_|brand_|asset|social_|platform_email)";
// Fora da contagem: social_accounts recebe a verificação periódica de saúde das contas (a cada ~15 min, minutos :14/:29/:44),
// que escreve sozinha durante qualquer bateria longa. A regressão não alcança essa tabela (não publica nem conecta contas).
const UNWATCHED_TABLES = ["social_accounts"];
// Estado do piloto (arquivos) que a regressão não pode tocar.
const STATE_FILES = ["review-queue.json", "provider-wait.json", "strategy-history.json", "codex-quota.json", "redo-hold.json"].map((file) => join(AGENT_HOME, file));
const STATE_DIRS = ["run-ledger", "run-audit", "design-versions", "design-sources", "brand-facts", "calibration"].map((dir) => join(AGENT_HOME, dir));

function run(program, argv, { env, cwd, timeout = 120000, stdin = "" } = {}) {
  return new Promise((done) => {
    const child = spawn(program, argv, { env, cwd, stdio: ["pipe", "pipe", "pipe"] });
    const out = [], err = [];
    const timer = setTimeout(() => child.kill("SIGTERM"), timeout);
    child.stdout.on("data", (b) => out.push(b));
    child.stderr.on("data", (b) => err.push(b));
    child.stdin.on("error", () => undefined);
    child.once("close", (code, signal) => { clearTimeout(timer); done({ code, signal, stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8") }); });
    child.stdin.end(stdin);
  });
}
async function sql(text) {
  const result = await run("docker", ["exec", "-i", "zuno-zuno-postgres-1", "sh", "-c", 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -v ON_ERROR_STOP=1'], { stdin: text });
  if (result.code !== 0) throw new Error(`consulta ao banco falhou: ${result.stderr.slice(0, 300)}`);
  return result.stdout.trim();
}
const lit = (value) => `'${String(value).replace(/'/g, "''")}'`;
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

/** Contexto da marca que o motor lê ao vivo (a reprodução não grava): Biblioteca ativa e Perfil da Marca. */
async function contextFingerprint(workspaceId) {
  const ws = lit(workspaceId);
  const library = await sql(`select coalesce(string_agg(a.id||'|'||a.status||'|'||coalesce(a.material_type,'')||'|'||coalesce(a.storage_ref->>'objectKey','')||'|'||coalesce(a.storage_ref->'metadata'->>'visualPrint','')||'|'||coalesce(a.updated_at::text,''), E'\\n' order by a.id), '')
    from assets a join asset_libraries l on l.id=a.library_id where l.workspace_id=${ws} and a.status='active';`);
  const profile = await sql(`select coalesce(md5(profile::text), '') from brand_visual_profiles where workspace_id=${ws};`);
  return { library: sha256(library).slice(0, 16), profile: profile.slice(0, 16) };
}

/** Fotografia do estado da produção (só leitura). Antes e depois da bateria: tem de ser idêntica. */
async function productionSnapshot() {
  const db = await sql(`select json_build_object(
    'ideias', (select md5(coalesce(string_agg(id||status||updated_at::text, ',' order by id), '')) from editorial_ideas),
    'publicacoes', (select count(*)||':'||coalesce(max(updated_at)::text, '') from publication_plans),
    'gasto_ia', (select count(*)||':'||coalesce(max(created_at)::text, '') from editorial_ai_spend),
    'excecoes', (select md5(coalesce(string_agg(id||status||coalesce(decided_at::text,''), ',' order by id), '')) from editorial_art_exceptions),
    'aprovacoes', (select count(*)||':'||coalesce(max(created_at)::text, '') from publication_approval_requests),
    'refacoes', (select count(*)||':'||coalesce(max(updated_at)::text, '') from publication_redo_requests),
    'ativos', (select md5(coalesce(string_agg(id||status||coalesce(updated_at::text,''), ',' order by id), '')) from assets),
    'painel_ia', (select md5(coalesce(runtime::text,'')||limit_run_usd||limit_day_usd||limit_month_usd||api_images_enabled||api_contingency_enabled) from editorial_ai_settings where id='default'),
    'alertas_email', (select count(*) from platform_email_deliveries))::text;`);
  const files = {};
  const writes = await sql(`select coalesce(json_object_agg(relname, n_tup_ins + n_tup_upd + n_tup_del), '{}') from pg_stat_user_tables where relname ~ ${lit(WATCHED_TABLES)} and relname not in (${UNWATCHED_TABLES.map(lit).join(",")});`);
  for (const file of STATE_FILES) files[file] = existsSync(file) ? sha256(await readFile(file)).slice(0, 16) : "ausente";
  for (const dir of STATE_DIRS) files[dir] = existsSync(dir) ? (await readdir(dir)).sort().join(",").length + ":" + sha256((await readdir(dir)).sort().join(",")).slice(0, 16) : "ausente";
  return { db: JSON.parse(db), writes: JSON.parse(writes), files };
}
function diffSnapshots(before, after) {
  const out = [];
  for (const [key, value] of Object.entries(before.db)) if (String(after.db[key]) !== String(value)) out.push(`banco:${key}`);
  for (const [key, value] of Object.entries(before.files)) if (after.files[key] !== value) out.push(`arquivo:${key}`);
  for (const [table, count] of Object.entries(after.writes ?? {})) if (Number(count) !== Number(before.writes?.[table] ?? 0)) out.push(`escrita:${table}`);
  return out;
}
/**
 * Isolamento (12/12/2026). Com o banco SOMENTE LEITURA comprovado pela sonda, a bateria não tem como escrever no banco:
 * diferença no banco é atividade legítima de outros (clientes usando a Vera, aprovações no WhatsApp) e fica registrada
 * como "concorrente", sem reprovar. Arquivos do piloto continuam bloqueando. Sem a prova, tudo bloqueia (como antes).
 */
export function isolationVerdict(touched, { dbReadOnly }) {
  const concurrent = dbReadOnly ? touched.filter((item) => /^(banco|escrita):/.test(item)) : [];
  const blocking = touched.filter((item) => !concurrent.includes(item));
  return {
    ok: blocking.length === 0,
    ...(blocking.length ? { alterado: blocking } : {}),
    bancoSomenteLeitura: dbReadOnly === true,
    ...(concurrent.length ? { concorrente: concurrent } : {}),
  };
}
/** Sonda: o backend aberto do mesmo jeito que os casos (docker exec com READ_ONLY_DB) está com a sessão somente leitura? */
async function dbReadOnlyProbe(dir) {
  const backend = await readFile(join(dir, "codex-social-backend.mjs"), "utf8");
  const result = await run("docker", ["exec", "-i", "-e", READ_ONLY_DB, "zuno-zuno-api-1", "node", "--input-type=module"], { stdin: `const request = ${JSON.stringify({ action: "ai_db_session" })};\n${backend}` });
  try { return JSON.parse(result.stdout.trim().split("\n").at(-1)).readOnly === true; } catch { return false; }
}

/** Veredito da reprodução: aprovada (homologação gravada) ou bloqueada (código do erro + códigos de falha citados). */
export function signatureOf({ stdout, stderr, code, signal }) {
  const lines = [...stdout.split("\n"), ...stderr.split("\n")].map((line) => { try { return JSON.parse(line); } catch { return undefined; } }).filter(Boolean);
  const result = lines.find((line) => line.workspace && line.homolog);
  const failure = lines.find((line) => line.workspace && typeof line.error === "string") ?? (lines.find((line) => typeof line.error === "string" && /^REGRESSAO:/.test(line.error)));
  // Montagem conferida contra a gravada (modo regressão do piloto): uma linha por tela.
  const compositions = lines.filter((line) => line.regressao?.composicao).map((line) => ({ tela: line.regressao.tela, composicao: line.regressao.composicao, sha256: line.regressao.sha256, previewSha256: line.regressao.previewSha256 ?? null, gravada: line.regressao.gravada ?? null }));
  if (result && !failure) return { outcome: "aprovada", kind: null, codes: [], message: "", compositions };
  const message = String(failure?.error ?? (signal ? `interrompida (${signal})` : `sem resultado (código ${code}) ${stderr.slice(-300)}`));
  const kind = message.match(/^([A-Z][A-Z_]+):/)?.[1] ?? "SEM_RESULTADO";
  const codes = [...new Set((message.match(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b|\bPREFLIGHT\b|\bRETOMADA\b|\bREPETITION\b/g) ?? []))].sort();
  return { outcome: "bloqueada", kind, codes, message: message.replace(/\s+/g, " ").slice(0, 600), compositions };
}
/** Diferenças entre a assinatura e o esperado do caso (lista vazia = bate). */
export function compareExpectation(signature, expect) {
  const problems = [];
  if (signature.outcome !== expect.outcome) problems.push(`resultado ${signature.outcome} (esperado ${expect.outcome})`);
  if (expect.kinds?.length && !expect.kinds.includes(signature.kind)) problems.push(`tipo ${signature.kind} (esperado ${expect.kinds.join(" ou ")})`);
  for (const code of expect.codes ?? []) if (!signature.codes.includes(code) && !signature.message.includes(code)) problems.push(`sem o código ${code}`);
  for (const text of expect.forbid ?? []) if (signature.message.toLowerCase().includes(String(text).toLowerCase())) problems.push(`motivo proibido presente: "${text}"`);
  for (const text of expect.contains ?? []) if (!signature.message.toLowerCase().includes(String(text).toLowerCase())) problems.push(`motivo esperado ausente: "${text}"`);
  return problems;
}
/** Montagens alteradas que ninguém aceitou ainda (sha256 da arte ou da prévia em esperado.composicaoAceita). */
export function unacceptedCompositions(signature, expect = {}) {
  const accepted = new Set((expect.composicaoAceita ?? []).map((item) => String(item?.sha256 ?? item)));
  return (signature.compositions ?? []).filter((item) => item.composicao === "alterada" && !accepted.has(item.sha256) && !(item.previewSha256 && accepted.has(item.previewSha256)));
}
export function classify({ problems, context, baseline, error, changedArt = [] }) {
  if (error) return "ERRO";
  if (!problems.length) return changedArt.length ? "COMPOSICAO_ALTERADA" : "PASSOU";
  if (!baseline) return "SEM_LINHA_DE_BASE";
  return baseline.library === context.library && baseline.profile === context.profile ? "REGRESSAO" : "INCONCLUSIVO_CONTEXTO";
}

async function main() {
  const lockFree = await run("flock", ["-n", LOCK, "true"]);
  if (lockFree.code === 0) throw new Error(`a trava do piloto (${LOCK}) não está tomada — rode com: flock -w 900 ${LOCK} node regression-run.mjs …`);
  const doc = JSON.parse(await readFile(CASES_FILE, "utf8"));
  const cases = doc.casos.filter((item) => (!ONLY.length || ONLY.includes(item.id)) && (!QUICK || item.rapida === true));
  if (!cases.length) throw new Error("nenhum caso selecionado");
  // PERFIL OFICIAL (10/12/2026): o ambiente das execuções vem do perfil versionado (o mesmo que o piloto aplica); o
  // `ambientePadrao` antigo fica só como registro e é conferido pelos testes (mesmas chaves, mesmos valores).
  const officialProfile = doc.perfil ? JSON.parse(await readFile(resolve(dirname(CASES_FILE), doc.perfil), "utf8")) : undefined;
  const baseEnv = officialProfile ? { ...profileEnv(officialProfile), VORIX_PROFILE_APPLIED: "1", VORIX_PROFILE_SOURCE: "regressao" } : (doc.ambientePadrao ?? {});
  await mkdir(OUT, { recursive: true });
  // Sem a prova do banco somente leitura a bateria não roda: os casos escreveriam sem trava.
  const dbReadOnly = await dbReadOnlyProbe(DIR);
  if (!dbReadOnly) throw new Error("isolamento do banco não comprovado: a sonda não confirmou a sessão somente leitura do backend");
  const before = await productionSnapshot();
  const results = [];
  const started = Date.now();
  for (const item of cases) {
    const caseDir = join(OUT, item.id);
    await mkdir(caseDir, { recursive: true });
    const audit = join(REF_ROOT, item.auditoria);
    const env = {
      PATH: process.env.PATH, HOME: caseDir, LANG: "C.UTF-8", NODE_ENV: "production",
      ...baseEnv, ...(item.ambiente ?? {}),
      VORIX_REGRESSION: "1", VORIX_RESUME_AUDIT: audit, VORIX_MAX_PAID_IMAGES: "0", VORIX_EDITORIAL_IDEA: item.pauta,
      VORIX_HOMOLOG_OUT: join(caseDir, "homologacao"), VORIX_LEDGER_DIR: join(caseDir, "registro"),
      ...(item.retomadaComGeracao ? { VORIX_RESUME_GENERATE: "1" } : {}),
      ...(item.autorizacaoTexto ? { VORIX_TEXT_AUTHORIZATION: join(REF_ROOT, item.autorizacaoTexto) } : {}),
    };
    const setenv = Object.entries(env).flatMap(([key, value]) => [`--setenv=${key}=${value}`]);
    const t0 = Date.now();
    const context = await contextFingerprint(item.marca);
    let execution, error;
    if (!existsSync(audit)) error = `auditoria ausente: ${audit}`;
    else {
      execution = await run("systemd-run", ["--quiet", "--wait", "--pipe", "--collect", `--unit=vorix-regressao-${item.id.toLowerCase().replace(/[^a-z0-9-]/g, "-")}-${Date.now().toString(36)}`,
        "-p", `WorkingDirectory=${DIR}`, "-p", `RuntimeMaxSec=${CASE_TIMEOUT_MS / 1000}`, ...SECRET_PATHS.flatMap((path) => ["-p", `InaccessiblePaths=-${path}`]),
        ...READ_ONLY_PATHS.flatMap((path) => ["-p", `ReadOnlyPaths=-${path}`]), ...[...WRITABLE_PATHS, caseDir].flatMap((path) => ["-p", `ReadWritePaths=-${path}`]),
        ...setenv, "/usr/bin/node", join(DIR, "codex-social-schedule.mjs"), "19", "validate", item.marca], { timeout: CASE_TIMEOUT_MS + 60000 });
      await writeFile(join(caseDir, "saida.log"), `${execution.stdout}\n--- stderr ---\n${execution.stderr}`);
    }
    const signature = execution ? signatureOf(execution) : { outcome: "erro", kind: "ERRO", codes: [], message: error };
    const problems = error ? [error] : compareExpectation(signature, item.esperado);
    // Composição alterada só segura o caso que deveria ser APROVADO (a aprovação veio de uma revisão de outra montagem);
    // na negativa o que importa é continuar bloqueada — a montagem nova fica registrada no resultado, como informação.
    const changedArt = execution && item.esperado?.outcome === "aprovada" ? unacceptedCompositions(signature, item.esperado) : [];
    const verdict = classify({ problems, context, baseline: item.contexto, error, changedArt });
    results.push({ id: item.id, tipo: item.tipo, categoria: item.categoria, verdict, problems, signature, composicaoNaoAceita: changedArt, context, baseline: item.contexto ?? null, ms: Date.now() - t0 });
    console.log(JSON.stringify({ caso: item.id, veredito: verdict, assinatura: `${signature.outcome}${signature.kind ? ` ${signature.kind}` : ""}`, composicao: (signature.compositions ?? []).map((c) => c.composicao).join(",") || "-", problemas: problems, ms: Date.now() - t0 }));
  }
  const after = await productionSnapshot();
  const touched = diffSnapshots(before, after);
  const summary = {
    em: new Date().toISOString(), scripts: DIR, casos: CASES_FILE, saida: OUT, duracaoMs: Date.now() - started,
    codigo: { schedule: sha256(await readFile(join(DIR, "codex-social-schedule.mjs"))).slice(0, 16), backend: sha256(await readFile(join(DIR, "codex-social-backend.mjs"))).slice(0, 16) },
    isolamento: isolationVerdict(touched, { dbReadOnly }),
    contagem: results.reduce((acc, item) => ({ ...acc, [item.verdict]: (acc[item.verdict] ?? 0) + 1 }), {}),
    resultados: results,
  };
  summary.aprovada = summary.isolamento.ok && results.every((item) => item.verdict === "PASSOU");
  await writeFile(join(OUT, "resultado.json"), JSON.stringify(summary, null, 1));
  if (REGISTER) {
    const next = { ...doc, casos: doc.casos.map((item) => { const found = results.find((r) => r.id === item.id); return found ? { ...item, contexto: { ...found.context, registradoEm: summary.em } } : item; }) };
    await writeFile(join(OUT, "casos-com-contexto.json"), `${JSON.stringify(next, null, 1)}\n`);
  }
  // Pastas de trabalho do motor (homologação) ficam só com o relatório: imagens grandes saem (o veredito já está gravado).
  for (const item of cases) {
    const work = join(OUT, item.id, "homologacao");
    if (existsSync(work)) for (const name of await readdir(work, { recursive: true })) {
      const path = join(work, name);
      // As montagens (jpg) ficam para a comparação visual com a gravada; as imagens grandes (png/webp) saem.
      if (/\.(png|webp)$/i.test(name) && (await stat(path)).isFile()) await rm(path, { force: true });
    }
  }
  console.log(JSON.stringify({ bateria: summary.aprovada ? "APROVADA" : "REPROVADA", isolamento: summary.isolamento, contagem: summary.contagem, saida: OUT }));
  process.exitCode = summary.aprovada ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  main().catch((error) => { console.error(JSON.stringify({ bateria: "ERRO", erro: String(error?.message ?? error) })); process.exitCode = 2; });
}
