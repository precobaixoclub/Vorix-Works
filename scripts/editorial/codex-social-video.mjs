import { spawn } from "node:child_process";
import { chown, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { addToReviewQueue, reviewSkipIds } from "./creative-pipeline.mjs";
import { parseCodexEvents } from "./codex-events.mjs";
import { claudeAsk } from "./claude-ask.mjs";
import { withCommercialRights } from "./commercial-rights.mjs";
import { loadBrandVoice } from "./brand-voice.mjs";
import { photoStores, researchFacts as researchFactsShared } from "./editorial-research.mjs";
import { STUDIO_CALLS } from "./programmatic-studio.mjs";
import { runKindOf, usageRows, videoUsageFrom } from "./usage-registry.mjs";
import { conceptResourceLines, factsAllowedByIdea, hasProcessFootage, siteProbeSummary, wantsProcessScenes, categoryReviewOutcome, categoryReviewPrompt, conceptImagePrompt, conceptImageSchema, directorPrompt, directorSchema, avoidRepeatedTemplates, directorSchemaWith, dropInventedFigures, ensureClosingCta, tameScreenRegions, fidelityReviewOutcome, fidelityReviewPrompt, fidelityReviewSchema, redoPrompt, redoSchema, redoSchemaFor, reviewCategory, reviewSchemaFor, scopedReason, targetSecondsFor, toDraft } from "./video-director.mjs";

/**
 * Piloto automático — RAMO DE VÍDEO (Reels) a partir das pautas "video" do Bolsão. Não é um segundo piloto:
 * mesmo Codex (usuário vorix-codex, login do ChatGPT), mesmo backend no container da API, mesma fila de
 * revisão manual, mesma aprovação pelo WhatsApp e mesma refação. Não mexe na seleção nem nos horários das
 * imagens/carrosséis (12h/19h): o vídeo tem chave e horário próprios (20h).
 *
 * Fluxo: pauta → materiais (anexos, catálogo, capturas; sem nada, imagens conceituais do Codex) → Codex
 * planeja o rascunho → fila do motor de vídeo (worker FFmpeg, um render por vez, recursos limitados) →
 * Quality Gate técnico → revisão editorial do Codex sobre a prancha de quadros (até 1 ajuste) → agenda o
 * Reels com o hash do MP4 → a marca aprova pelo WhatsApp → publica exatamente o arquivo aprovado.
 *
 * Uso: node codex-social-video.mjs run|validate [workspace]   ·   node codex-social-video.mjs redo <workspace> (VORIX_REDO_JOB)
 *      node codex-social-video.mjs approval <workspace> (VORIX_EDITORIAL_IDEA = pauta): mesma produção, termina num
 *      pedido SOMENTE APROVAÇÃO no WhatsApp — nunca agenda nem publica (campanha de prova).
 */

const basedir = new URL("./", import.meta.url);
const agentHome = "/var/lib/vorix-codex";
const generatedDir = join(agentHome, ".codex/generated_images");
const executable = "/opt/vorix-editorial/tools/node_modules/.bin/codex";
const container = process.env.VORIX_VIDEO_CONTAINER || "zuno-zuno-api-1";
const timezone = "America/Sao_Paulo";
const VIDEO_HOUR = "20";
const workspaces = ["workspace-mwmumsxd-fmvh3h", "workspace-mscc9pi2-jkvwbo", "workspace-mwmu8kgf-uhe66l", "workspace-cee-prelaunch-mv47cmfh"];
const [mode = "run", workspace] = process.argv.slice(2);
const onlyIdea = process.env.VORIX_EDITORIAL_IDEA?.trim() || undefined;
if (!["run", "validate", "redo", "approval"].includes(mode) || (workspace && !workspaces.includes(workspace)) || (["redo", "approval"].includes(mode) && !workspace) || (mode === "approval" && !onlyIdea)) throw new Error("Uso: node codex-social-video.mjs run|validate [workspace] · redo <workspace> · approval <workspace> (VORIX_EDITORIAL_IDEA)");
const backend = await readFile(new URL("codex-social-backend.mjs", basedir), "utf8");
const agent = ["-u", "vorix-codex", "--", "env", "-i", "PATH=/usr/local/bin:/usr/bin:/bin", `HOME=${agentHome}`, `CODEX_HOME=${agentHome}/.codex`, executable];
const localTime = () => new Intl.DateTimeFormat("sv-SE", { timeZone: timezone, dateStyle: "short", timeStyle: "short", hour12: false }).format(new Date()).replace(" ", "T");
const log = (entry) => console.error(JSON.stringify({ time: new Date().toISOString(), ...entry }));

function processOutput(program, args, stdin, timeout) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { stdio: ["pipe", "pipe", "pipe"] });
    const out = [];
    const errors = [];
    const timer = setTimeout(() => { child.kill(); reject(new Error(`Tempo limite em ${program}`)); }, timeout);
    child.stdout.on("data", (bytes) => out.push(bytes));
    child.stderr.on("data", (bytes) => errors.push(bytes));
    child.stdin.on("error", () => undefined);
    child.once("error", (error) => { clearTimeout(timer); reject(error); });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(out).toString("utf8").trim());
      else reject(new Error(Buffer.concat(errors).toString("utf8").trim().split("\n").slice(-5).join("\n") || `Processo retornou código ${code}`));
    });
    child.stdin.end(stdin);
  });
}

async function callContainer(request) {
  // Autorização comercial da empresa (registro no servidor) vai junto: o backend decide o catálogo elegível com ela.
  const response = await processOutput("docker", ["exec", "-i", container, "node", "--input-type=module"], `const request = ${JSON.stringify(await withCommercialRights(request))};\n${backend}`, 240000);
  return JSON.parse(response.split("\n").at(-1));
}

/** Codex não interativo (recurso oficial `codex exec`), sandbox só leitura, saída por schema. */
async function codex(jobDir, { prompt, schema, images = [], timeout = 240000, generate = false }) {
  const schemaFile = join(jobDir, `schema-${Date.now()}.json`);
  await writeFile(schemaFile, JSON.stringify(schema), { mode: 0o644 });
  // Nível de raciocínio: padrão do CLI, salvo VORIX_CODEX_EFFORT (comparação controlada; adota-se o que se provar melhor).
  const effort = /^(minimal|low|medium|high|xhigh)$/.test(process.env.VORIX_CODEX_EFFORT ?? "") ? ["-c", `model_reasoning_effort="${process.env.VORIX_CODEX_EFFORT}"`] : [];
  const args = [...agent, "--ask-for-approval", "never", "exec", ...effort, "--model", "gpt-6.2-sol", "--ephemeral", "--sandbox", "read-only", "--skip-git-repo-check",
    "--cd", jobDir, "--json", "--output-schema", schemaFile, ...images.flatMap((path) => ["--image", path]), "-"];
  const started = Date.now();
  const events = await processOutput("runuser", args, generate ? prompt : `${prompt}\nNão gere imagens e não execute comandos.`, timeout);
  // Consumo REAL (tokens do `turn.completed`); antes só a resposta era lida e os tokens se perdiam.
  const parsed = parseCodexEvents(events);
  if (!parsed.text) throw new Error("O Codex não devolveu resposta");
  const ms = Date.now() - started;
  return { output: JSON.parse(parsed.text), ms, usage: { ms, model: "gpt-6.2-sol", ...parsed.usage } };
}

/**
 * MOTOR DO AUDIOVISUAL: VORIX_VIDEO_ENGINE=claude → conceito, composição, juiz, julgamento, revisão e refação do vídeo
 * pelo Claude (claude-ask.mjs, usuário/credencial/configuração próprios). Geração de IMAGEM (generate) segue no Codex.
 * Ausente = Codex em tudo (comportamento anterior).
 */
const ENGINE = process.env.VORIX_VIDEO_ENGINE === "claude" ? "claude" : "codex";
// ARQUITETURA UNIFICADA (oficial desde 12/12/2026): o vídeo programático é feito pelo agente único do estúdio e sempre
// vai SOMENTE PARA APROVAÇÃO. VORIX_VIDEO_ARCH=classica volta ao caminho anterior (Diretor + estúdio) sem deploy.
const UNIFIED = ENGINE === "claude" && process.env.VORIX_VIDEO_STUDIO === "on" && process.env.VORIX_VIDEO_ARCH !== "classica";
/** Modelo das tarefas de levantamento (pesquisa, decisão de captura) — o mesmo padrão da pesquisa das imagens. */
const LIGHT_MODEL = process.env.VORIX_RESEARCH_MODEL || "claude-sonnet-5-5";
// Domínio do site da marca da pauta em produção: o Claude pode ler o site AO VIVO (layout atual, produtos, preços).
let brandDomains = [];
// MEDIÇÃO (11/12/2026): toda chamada de IA da peça fica anotada (etapa, motor, tokens por tipo, custo de tabela informado
// pelo CLI) e vai para o REGISTRO UNIFICADO DE CONSUMO no fim da peça. Não muda a chamada nem o resultado.
const AI_CALLS = [];
async function ai(jobDir, options) {
  const claude = ENGINE === "claude" && !options.generate;
  const r = claude ? await claudeAsk({ ...options, webDomains: brandDomains }) : await codex(jobDir, options);
  AI_CALLS.push({ step: options.step ?? (options.generate ? "imagem (Codex)" : "vídeo"), engine: claude ? "claude" : "codex", usage: r?.usage, detail: r?.detail, ms: r?.ms });
  return r;
}

/**
 * REGISTRO UNIFICADO DE CONSUMO do vídeo (11/12/2026): uma linha por chamada de IA da peça (Claude, Codex, estúdio), no fim
 * dela — enviada, retida ou interrompida. Mesma tabela e mesma ação das imagens (`ai_usage_record`); assinatura = sem valor
 * cobrado, equivalente = custo de tabela informado pelo CLI. Falha do registro nunca derruba a peça (fica no log).
 */
const ENGINE_VERSION = await readFile(new URL("DEPLOYED_SHA", basedir), "utf8").then((value) => value.trim().slice(0, 40) || "manual").catch(() => "manual");
async function recordVideoUsage({ workspaceId, idea, runId, runKind, outcome, publicationId }) {
  const calls = AI_CALLS.splice(0), studio = STUDIO_CALLS.splice(0);
  try {
    const usage = videoUsageFrom(calls, studio);
    const rows = usageRows(usage, { workspaceId, runId, ideaId: idea?.id ?? null, ideaExternalId: idea?.externalId ?? null, runKind,
      engineProfile: `vídeo · motor:${ENGINE}${process.env.VORIX_VIDEO_STUDIO === "on" ? " · estúdio" : ""} · modelo:${process.env.VORIX_CLAUDE_MODEL ?? "padrão"} · voz:${process.env.VORIX_VOICE_ENGINE ?? "padrão"}`,
      engineVersion: ENGINE_VERSION, provider: "claude", outcome: outcome ? String(outcome).slice(0, 160) : null, publicationId: publicationId ?? null });
    if (!rows.length) return;
    const saved = await callContainer({ workspaceId, action: "ai_usage_record", rows });
    log({ usageRecord: { runId, rows: rows.length, inserted: saved?.inserted ?? null } });
  } catch (error) {
    log({ usageRecordFailed: { runId, error: String(error?.message ?? error).slice(0, 200) } });
  }
}

/** Soma o consumo das chamadas do Codex de uma peça (vai no rascunho → `usage` da versão). */
function addUsage(total, usage) {
  if (!usage) return total;
  return { calls: total.calls + 1, inputTokens: total.inputTokens + usage.inputTokens, cachedInputTokens: total.cachedInputTokens + usage.cachedInputTokens, outputTokens: total.outputTokens + usage.outputTokens, aiMs: total.aiMs + usage.ms, model: usage.model };
}

async function jobDirectory(prefix) {
  const dir = await mkdtemp(join(agentHome, "jobs", `${prefix}-`));
  const user = (await readFile("/etc/passwd", "utf8")).split("\n").find((line) => line.startsWith("vorix-codex:"))?.split(":");
  if (!user) throw new Error("Usuário dedicado do Codex indisponível");
  await chown(dir, Number(user[2]), Number(user[3]));
  return dir;
}

const reviewFile = join(agentHome, "review-queue.json");
const readReviewQueue = async () => { try { return JSON.parse(await readFile(reviewFile, "utf8")); } catch { return []; } };
async function sendToReview(workspaceId, entry) {
  if (mode === "validate") return;
  const { queue, added } = addToReviewQueue(await readReviewQueue(), { workspaceId, ...entry, at: new Date().toISOString() });
  if (!added) return;
  await writeFile(reviewFile, JSON.stringify(queue, null, 2), { mode: 0o640 });
  await callContainer({ workspaceId, action: "video_report", ideaId: entry.ideaId, idea: entry.idea, detail: entry.reason }).catch(() => log({ workspace: workspaceId, error: "Falha ao registrar o alerta do vídeo" }));
}

/** Espera a versão sair da fila do worker (render limitado, um por vez). */
async function waitVersion(workspaceId, versionId, timeoutMs = 30 * 60000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const status = await callContainer({ workspaceId, action: "video_status", versionId });
    if (!["queued", "planning", "rendering", "verifying"].includes(status.status)) {
      return ["ready_for_review", "needs_revision"].includes(status.status)
        ? callContainer({ workspaceId, action: "video_status", versionId, withMedia: true }) : status;
    }
    if (Date.now() > deadline) throw new Error(`O vídeo não ficou pronto em ${Math.round(timeoutMs / 60000)} min (fila do worker)`);
    await new Promise((done) => setTimeout(done, 20000));
  }
}

/** Imagens conceituais (cenário "só a ideia"): Codex gera, o backend guarda no storage do workspace. */
async function conceptImages(jobDir, workspaceId, selection, operations, { scenes, offset = 0 } = {}) {
  const materials = [];
  const total = scenes?.length ?? 2;
  for (let index = 1; index <= total; index += 1) {
    const { output, ms } = await ai(jobDir, { prompt: conceptImagePrompt({ selection, index, total, ...(scenes ? { scene: scenes[index - 1] } : {}) }), schema: conceptImageSchema, generate: true, timeout: 300000 });
    if (!isAbsolute(output.image ?? "")) throw new Error("Caminho da imagem gerada inválido");
    const asset = await realpath(output.image);
    const path = relative(await realpath(generatedDir), asset);
    if (!path || path.startsWith(`..${sep}`) || isAbsolute(path) || !/\.(png|jpe?g|webp)$/i.test(asset)) throw new Error("Arquivo fora do diretório de imagens geradas");
    const bytes = await readFile(asset);
    const stored = await callContainer({ workspaceId, action: "video_upload", ideaId: selection.idea.id, data: bytes.toString("base64") });
    materials.push({ id: `M${offset + index}`, objectKey: stored.objectKey, kind: "image", role: "generated", label: scenes ? `ilustração do processo (IA): ${scenes[index - 1].split(":")[0]}` : index === 1 ? "imagem conceitual de abertura (IA)" : "imagem conceitual de apoio (IA)", width: stored.width, height: stored.height, thumb: bytes.toString("base64") });
    operations.push({ step: `imagem conceitual ${index}`, engine: "codex:ferramenta nativa de imagem", durationMs: ms });
  }
  return materials;
}

async function writeImages(jobDir, materials) {
  const files = [];
  for (const [index, material] of materials.entries()) {
    if (!material.thumb) continue;
    const file = join(jobDir, `material-${index + 1}.jpg`);
    await writeFile(file, Buffer.from(material.thumb, "base64"), { mode: 0o644 });
    files.push(file);
  }
  return files;
}

function withSourcePreviews(materials, status) {
  return materials.map((material) => {
    const thumb = status?.sourcePreviews?.[material.id];
    return material.kind === "video" && thumb && !material.thumb ? { ...material, thumb, label: `${material.label ?? "gravação"} (prancha da mídia original em ordem temporal)` } : material;
  });
}

async function sheetFile(jobDir, status, name) {
  if (!status.output?.sheet) return undefined;
  const file = join(jobDir, name);
  await writeFile(file, Buffer.from(status.output.sheet, "base64"), { mode: 0o644 });
  return file;
}

/** Revisão editorial do Codex sobre a prancha. Sem prancha ou sem resposta: inconclusiva (não agenda). */
async function editorialReview(jobDir, selection, status, operations) {
  const sheet = await sheetFile(jobDir, status, `prancha-${status.number}.jpg`);
  if (!sheet || !status.plan) return { verdict: "inconclusive", findings: ["prancha de quadros indisponível"] };
  try {
    // Critérios comerciais pelo tipo de peça (roupa, software, fala); movimento gerado exige fidelidade.
    const category = reviewCategory({ businessKind: selection.businessKind, materials: selection.materials ?? [], sentences: status.sentences ?? [] });
    const aiMotion = Boolean(status.draft?.scenes?.some((scene) => scene.modality === "ai_motion"));
    const concept = Boolean(selection.direction?.length);
    const { output, ms } = await ai(jobDir, { prompt: categoryReviewPrompt({ selection, plan: status.plan, gate: status.gate, category, aiMotion, direction: selection.direction }), schema: reviewSchemaFor(category, { aiMotion, concept }), images: [sheet], timeout: 180000 });
    const outcome = categoryReviewOutcome(output, { category, aiMotion, concept });
    operations.push({ step: `revisão editorial v${status.number}`, engine: ENGINE, durationMs: ms, outcome: outcome.verdict });
    // Registro completo (critérios reprovados, nota e mínimo da categoria): a mensagem de erro corta em 600 caracteres.
    log({ idea: selection.idea?.externalId, step: `revisão editorial v${status.number}`, verdict: outcome.verdict, category, commercialScore: outcome.commercialScore, minScore: outcome.minScore,
      originalityScore: outcome.originalityScore, failed: Object.entries(output ?? {}).filter(([, value]) => value === false).map(([key]) => key), scope: outcome.scope, revisionRequest: outcome.revisionRequest, findings: outcome.findings });
    return outcome;
  } catch (error) {
    operations.push({ step: `revisão editorial v${status.number}`, engine: ENGINE, outcome: "failed", detail: error.message.slice(0, 200) });
    return { verdict: "inconclusive", findings: [error.message.slice(0, 200)] };
  }
}

/**
 * Nova versão por um pedido de ajuste (revisão do Codex ou reprovação do cliente), com o escopo decidido e
 * registrado: pontual (só o citado muda) ou abrangente (ritmo/organização/composição). Recusa por mexer
 * fora do escopo volta UMA vez ao Codex com o motivo exato; o limite de refações do cliente segue o da API.
 */
/** Travas determinísticas sobre qualquer rascunho do Codex (1ª versão, ajuste da revisão, refação do cliente). */
function guardDraft(draft, { materials = [], idea = {}, selection = {} }) {
  const notes = [];
  const facts = dropInventedFigures(draft, [idea.title, idea.keyMessage, idea.caption, idea.visualDirection, idea.cta].filter(Boolean).join(" "));
  notes.push(...facts.warnings);
  if (materials.length) notes.push(...tameScreenRegions(draft, materials, { narrated: Boolean(selection.narration) }).notes);
  if (ensureClosingCta(draft, idea.cta, selection.brand)) notes.push("cartão final recebeu a chamada da pauta");
  notes.push(...avoidRepeatedTemplates(draft));
  return notes;
}

async function reviseWithScope(workspaceId, fromVersionId, request, operations, makeDraft) {
  const scoped = scopedReason(request);
  operations.push({ step: "escopo do ajuste", ...scoped.trace });
  let correction;
  for (let round = 0; round < 2; round += 1) {
    const draft = await makeDraft(correction);
    const revised = await callContainer({ workspaceId, action: "video_revise", versionId: fromVersionId, reason: scoped.reason, draft }).catch((error) => ({ error: error.message }));
    if (!revised.versionId) {
      operations.push({ step: "nova versão", outcome: "failed", detail: String(revised.error).slice(0, 200) });
      return { error: revised.error, scoped };
    }
    const status = await waitVersion(workspaceId, revised.versionId);
    operations.push({ step: `nova versão v${status.number}`, outcome: status.status, detail: String(status.error ?? (status.warnings ?? []).find((item) => item.startsWith("refação")) ?? "").slice(0, 300) });
    if (status.status === "ready_for_review" || round === 1) return { status, scoped };
    // Reprovação técnica do ajuste (template repetido, tempo de leitura…): refaz uma vez com o motivo.
    if (status.status === "needs_revision" && (status.gate?.failures ?? []).length) {
      correction = `o controle técnico reprovou a nova versão: ${status.gate.failures.join("; ")}. Corrija isso e mantenha o resto.`;
      continue;
    }
    if (!/não pedia/.test(status.error ?? "")) return { status, scoped };
    correction = `a versão anterior foi recusada: ${status.error}. Mantenha IDÊNTICO tudo o que o pedido não citou.`;
  }
  return { scoped };
}

async function applyAiMotion(jobDir, workspaceId, selection, materials, queueMaterials, draft, operations) {
  const extra = [];
  const scenes = draft.scenes.filter((scene) => scene.modality === "ai_motion");
  if (!scenes.length || !selection.motion?.enabled) return { draft, extra };
  for (const scene of scenes.slice(0, selection.motion.maxScenes ?? 1)) {
    const photo = materials.find((material) => material.id === scene.materialId && material.role === "product_photo");
    if (!photo || !scene.motionPrompt) continue;
    const generated = await callContainer({ workspaceId, action: "video_motion_generate", objectKey: photo.objectKey, prompt: scene.motionPrompt, seconds: scene.durationSeconds, ideaId: selection.idea.id }).catch((error) => ({ ok: false, reason: error.message }));
    operations.push({ step: "movimento por IA", provider: selection.motion.provider, model: selection.motion.model, estimatedUsd: generated.estimatedUsd, outcome: generated.ok ? "gerado" : generated.status ?? "falhou", detail: String(generated.reason ?? "").slice(0, 200) });
    if (!generated.ok) continue;
    const original = join(jobDir, `fidelidade-original-${generated.id}.jpg`);
    const sheet = join(jobDir, `fidelidade-prancha-${generated.id}.jpg`);
    await writeFile(original, Buffer.from(generated.original, "base64"), { mode: 0o644 });
    await writeFile(sheet, Buffer.from(generated.fidelitySheet, "base64"), { mode: 0o644 });
    let review = { approved: false, findings: ["revisão de fidelidade indisponível"] };
    try {
      const { output } = await ai(jobDir, { prompt: fidelityReviewPrompt({ label: photo.label }), schema: fidelityReviewSchema, images: [original, sheet], timeout: 180000 });
      review = fidelityReviewOutcome(output);
    } catch (error) { review = { approved: false, findings: [error.message.slice(0, 200)] }; }
    const decided = await callContainer({ workspaceId, action: "video_motion_decide", id: generated.id, approved: review.approved, findings: review.findings });
    operations.push({ step: "fidelidade do movimento", outcome: decided.status, detail: review.findings.join("; ").slice(0, 300) });
    if (decided.status !== "approved" || !decided.clipObjectKey) continue;
    const id = `M${queueMaterials.length + extra.length + 1}`;
    extra.push({ objectKey: decided.clipObjectKey, role: "generated_motion", label: `movimento gerado da foto oficial (${photo.label ?? photo.id})` });
    scene.materialId = id;
  }
  return { draft, extra };
}

function slotFor() {
  const now = localTime();
  const today = `${now.slice(0, 10)}T${VIDEO_HOUR}:00`;
  if (now < `${now.slice(0, 10)}T${String(Number(VIDEO_HOUR) - 1).padStart(2, "0")}:30`) return today;
  const tomorrow = new Date(Date.parse(`${now.slice(0, 10)}T12:00:00-03:00`) + 86400000).toISOString().slice(0, 10);
  return `${tomorrow}T${VIDEO_HOUR}:00`;
}

/** Marcas com o fluxo programático ligado (arquivo no piloto; ausente = nenhuma, comportamento atual). */
async function programmaticEnabled(workspaceId) {
  try { return (JSON.parse(await readFile(new URL("programmatic-workspaces.json", basedir), "utf8")).workspaces ?? []).includes(workspaceId); } catch { return false; }
}

/** Materiais em resolução real (só desta empresa) → pasta do job. Mesmas fontes = mesmo preparo (refação reaproveita). */
async function fetchSources(jobDir, workspaceId, sources) {
  // Até 12 (limite do backend): materiais da marca + gravação do site + fotos da pesquisa, todos no storage da empresa.
  const keys = sources.filter((m) => m.objectKey).slice(0, 12);
  const bytes = keys.length ? await callContainer({ workspaceId, action: "video_material_bytes", keys: keys.map((m) => m.objectKey) }) : { files: [] };
  const local = [];
  await mkdir(join(jobDir, "materiais"), { recursive: true });
  for (const [i, m] of keys.entries()) {
    const file = bytes.files.find((f) => f.key === m.objectKey);
    if (!file) continue;
    const ext = m.objectKey.match(/\.[a-z0-9]+$/i)?.[0] ?? ".png";
    // Id ESTÁVEL (gravado nas fontes da versão): o código do vídeo usa o nome do arquivo, e a refação precisa do mesmo.
    const id = m.localId ?? `M${i + 1}`;
    const path = join(jobDir, "materiais", `${id}${ext}`);
    await writeFile(path, Buffer.from(file.data, "base64"));
    const kind = m.kind === "video" ? "screen_recording" : m.role === "product_photo" ? "product" : m.role === "logo" ? "logo" : "image";
    // Rótulo PARA A IA sem códigos internos (consumerLabel); o grupo junta as variações da mesma estampa no preparo.
    local.push({ id, path, kind, label: m.consumerLabel ?? m.label ?? m.role ?? "material", width: m.width, height: m.height, ...(m.group ? { group: m.group } : {}), ...(m.capture ? { capture: m.capture } : {}) });
  }
  return { keys, local };
}

/** Fotos da pesquisa vão para o storage da marca ANTES de entrar no vídeo: sem chave, a refação não as encontraria. */
async function storeResearchPhotos(workspaceId, ideaId, webPhotos, operations) {
  const stored = [];
  for (const w of webPhotos) {
    const r = await callContainer({ workspaceId, action: "video_upload_photo", ideaId, data: (await readFile(w.path)).toString("base64") }).catch((error) => ({ error: error.message }));
    if (!r?.objectKey) { operations.push({ step: "foto da pesquisa", outcome: "não guardada (fica fora do vídeo)", detail: String(r?.error ?? "").slice(0, 160) }); continue; }
    stored.push({ objectKey: r.objectKey, kind: "image", role: "web_photo", label: w.label, width: r.width, height: r.height, localId: `W${stored.length + 1}` });
  }
  return stored;
}

const programmaticAsk = (jobDir, operations, schema) => async (stage, prompt, images) => {
  const r = await ai(jobDir, { prompt, schema, images, timeout: 900000, step: `programático: ${stage}` });
  operations.push({ step: `programático: ${stage}`, engine: ENGINE, durationMs: r.ms, tokens: r.usage ? { input: r.usage.inputTokens, cached: r.usage.cachedInputTokens, output: r.usage.outputTokens } : undefined });
  return { output: r.output, usage: { inputTokens: r.usage?.inputTokens ?? 0, cachedInputTokens: r.usage?.cachedInputTokens ?? 0, outputTokens: r.usage?.outputTokens ?? 0 } };
};

/**
 * EDIÇÃO PARCIAL da refação (12/12/2026): uma chamada SEM imagens que devolve um patch (schema partialEditSchema).
 * Uso único → sem gravação de cache (política em claude-ask.mjs). Mesmo registro de consumo das demais chamadas.
 */
const programmaticEditAsk = (jobDir, operations, schema) => async (stage, prompt) => {
  const r = await ai(jobDir, { prompt, schema, images: [], timeout: 600000, step: `programático: ${stage}`, promptCache: false });
  operations.push({ step: `programático: ${stage}`, engine: ENGINE, durationMs: r.ms, tokens: r.usage ? { input: r.usage.inputTokens, cached: r.usage.cachedInputTokens, output: r.usage.outputTokens } : undefined, turns: r.detail?.turns ?? null });
  return { output: r.output, usage: { inputTokens: r.usage?.inputTokens ?? 0, cachedInputTokens: r.usage?.cachedInputTokens ?? 0, outputTokens: r.usage?.outputTokens ?? 0, ...(r.detail?.turns ? { turns: r.detail.turns } : {}) } };
};

const nullable = (type) => ({ type: [type, "null"] });
/** Decisão + receita de captura do site (schema estrito: todo campo presente, nulo quando não se aplica). */
const captureSchema = {
  type: "object", additionalProperties: false, required: ["capture", "reason", "label", "steps"],
  properties: {
    capture: { type: "boolean" }, reason: { type: "string" }, label: { type: "string" },
    steps: { type: "array", maxItems: 16, items: { type: "object", additionalProperties: false, required: ["action", "url", "ms", "text", "selector", "px", "key", "label", "elements"],
      properties: { action: { type: "string", enum: ["goto", "wait", "mark", "scrollTo", "scrollBy", "type", "press", "click"] }, url: nullable("string"), ms: nullable("number"), text: nullable("string"), selector: nullable("string"), px: nullable("number"), key: nullable("string"), label: nullable("string"),
        elements: { type: "array", maxItems: 8, items: { type: "object", additionalProperties: false, required: ["name", "text"], properties: { name: { type: "string" }, text: { type: "string" } } } } } } },
  },
};

function capturePrompt({ selection, idea, concept, probe, materials }) {
  return [
    `Você dirige um anúncio em vídeo vertical de ${selection.brand}. Decida se ESTE filme precisa de uma GRAVAÇÃO NOVA da interface real do site da marca (${selection.site}), feita agora por um gravador automático num celular (432×936 @2,5 = 1080×2340).`,
    `IDEIA: ${idea.title}. MENSAGEM: ${idea.keyMessage ?? ""}. CHAMADA: ${idea.cta ?? ""}.${concept ? ` CONCEITO ESCOLHIDO: "${concept.name}" — ${concept.idea}${concept.visualDevice ? ` | recurso visual: ${concept.visualDevice}` : ""}.` : ""}`,
    `MATERIAIS QUE JÁ EXISTEM: ${materials.map((m) => `${m.kind}: ${m.label}`).join(" | ") || "nenhum"}.`,
    `SONDAGEM DA PÁGINA INICIAL: título "${probe.title ?? ""}"; campos ${JSON.stringify((probe.inputs ?? []).slice(0, 8))}; botões ${JSON.stringify((probe.buttons ?? []).slice(0, 25))}; títulos ${JSON.stringify((probe.headings ?? []).slice(0, 15))}; links do próprio site (catálogo, categorias, produtos — dá para abrir) ${JSON.stringify((probe.links ?? []).slice(0, 25).map((l) => `${l.text} → ${l.href}`))}; texto: ${String(probe.text ?? "").slice(0, 900)}`,
    `Peça a gravação ("capture": true) só se o filme precisar MOSTRAR o site/produto funcionando (busca, resultado, comparação, cadastro, vitrine…) e os materiais existentes não bastarem. Se pedir, escreva a receita em "steps" (até 16 passos, ~10–25 s no total): goto (url, só deste site), wait (ms), type (selector de um campo da sondagem + text), press (key "Enter", selector do campo), click (text visível ou selector), scrollTo (text ou selector), scrollBy (px), mark (label + elements: [{name, text}] para MEDIR os elementos que o filme vai destacar). Comece com um wait de ~1500 ms e marque cada momento-chave. Campos não usados = null; elements = [] quando não for mark. "label": o que a gravação mostra, em poucas palavras. Não invente dados pessoais nem faça compras/cadastros.`,
  ].join("\n");
}

/** Publica o DOSSIÊ da geração (pasta local do job) no storage da empresa; devolve as chaves. Nunca derruba a geração. */
async function uploadDossier(workspaceId, runId, dir) {
  const files = [];
  try {
    const { readdir, stat } = await import("node:fs/promises");
    for (const name of (await readdir(dir)).sort()) {
      const path = join(dir, name);
      if (!/\.(json|jpe?g|png|txt|tsx)$/i.test(name) || (await stat(path)).size > 8 * 1024 * 1024) continue;
      const r = await callContainer({ workspaceId, action: "video_dossier_put", runId, name, data: (await readFile(path)).toString("base64") }).catch(() => undefined);
      if (r?.key) files.push(r.key);
    }
  } catch (error) { log({ workspace: workspaceId, step: "dossiê", error: String(error?.message ?? error).slice(0, 200) }); }
  return files;
}


const hostIn = (host, domain) => host === domain || host.endsWith(`.${domain}`);
/** Fotos REAIS apontadas pela pesquisa: o piloto baixa (https, domínio conferido, só imagem, até 8 MB). Nunca a IA. */
async function downloadResearchPhotos(jobDir, selection, images, operations) {
  const out = [];
  let brand = ""; try { brand = new URL(selection.site).hostname.replace(/^www\./, ""); } catch { /* sem site */ }
  const stores = photoStores(selection);
  for (const img of images ?? []) {
    try {
      const url = new URL(img.url);
      const ok = url.protocol === "https:" && ((brand && hostIn(url.hostname, brand)) || stores.some((d) => hostIn(url.hostname, d)));
      if (!ok) { operations.push({ step: "foto da pesquisa", outcome: "recusada (fora do site da marca/lojas)", detail: url.hostname }); continue; }
      const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20_000), headers: { "user-agent": "Mozilla/5.0 (compatible; VorixBot/1.0)" } });
      const bytes = Buffer.from(await res.arrayBuffer());
      const ext = bytes[0] === 0xff && bytes[1] === 0xd8 ? ".jpg" : bytes.subarray(0, 4).toString("hex") === "89504e47" ? ".png" : bytes.subarray(8, 12).toString("latin1") === "WEBP" ? ".webp" : "";
      if (!res.ok || !ext || bytes.length < 5_000 || bytes.length > 8 * 1024 * 1024) { operations.push({ step: "foto da pesquisa", outcome: "recusada (não é imagem válida)", detail: url.hostname }); continue; }
      await mkdir(join(jobDir, "web"), { recursive: true });
      const path = join(jobDir, "web", `W${out.length + 1}${ext}`);
      await writeFile(path, bytes);
      out.push({ path, label: `foto real: ${String(img.what).slice(0, 120)} (fonte: ${String(img.page).slice(0, 160)})` });
      if (out.length >= 3) break;
    } catch (error) { operations.push({ step: "foto da pesquisa", outcome: "falhou", detail: String(error?.message ?? error).slice(0, 120) }); }
  }
  if (out.length) operations.push({ step: "fotos da pesquisa", outcome: `${out.length} baixada(s)`, detail: out.map((p) => p.label).join(" | ").slice(0, 400) });
  return out;
}

async function runProgrammatic({ jobDir, workspaceId, selection, idea, materials, operations, settings }) {
  const host = await import(new URL("programmatic-video-host.mjs", basedir).href);
  const { programmaticSchema } = await import(new URL("lib/programmatic-brief.js", basedir).href);
  const briefing = await import(new URL("programmatic-briefing.mjs", basedir).href);
  const audioSettings = selection.audio ?? { narration: "auto", voice: "auto", music: { mode: "auto" } };
  const narration = audioSettings.narration !== "off";
  // Voz automática pela marca/ideia (mesma regra do domínio): Alex para tom técnico/direto, Dora como padrão.
  const tone = `${selection.profile?.identity?.toneOfVoice ?? selection.brandStyle?.tone ?? ""}`.toLowerCase();
  // VOZ DA EMPRESA (11/12/2026): registro próprio por workspace (timbre autorizado, estilo, ritmo, expressividade). Sem
  // registro = regra padrão; registro inválido ou referência alterada = a produção para (nunca outra voz em silêncio).
  const voiceProfile = narration ? await loadBrandVoice(workspaceId) : undefined;
  const voice = audioSettings.voice !== "auto" ? audioSettings.voice : voiceProfile ? (voiceProfile.gender === "f" ? "pf_dora" : "pm_alex") : /(tecnolog|direto|técnic|gestão)/.test(tone) ? "pm_alex" : "pf_dora";
  if (voiceProfile) operations.push({ step: "voz da empresa", outcome: `referência ${voiceProfile.reference.sha256.slice(0, 12)}`, detail: `ritmo-referência ${voiceProfile.pace.syllablesPerSecond} síl/s, pausas ${Math.round(voiceProfile.pace.pauseShare * 100)}%, expressividade ${voiceProfile.cfg}, até ${voiceProfile.maxTakes} tomada(s)` });
  let music = audioSettings.music ?? { mode: "auto" };
  if (music.mode === "upload") {
    const track = (selection.clientMusic ?? []).find((t) => t.id === music.clientTrackId);
    music = track ? { mode: "upload", objectKey: track.objectKey, license: track.license } : { mode: "auto" };
  }
  const log2 = (m, d) => log({ workspace: workspaceId, idea: idea.externalId, step: `programático: ${m}`, detail: d ? JSON.stringify(d).slice(0, 300) : undefined });
  // REFERÊNCIAS VISUAIS da marca (só desta empresa): imagens como estão; vídeos viram prancha de quadros em ordem temporal.
  let referenceImages = [];
  try {
    const refs = (selection.references ?? []).filter((r) => r.key).slice(0, 4);
    if (refs.length) {
      const got = await callContainer({ workspaceId, action: "video_material_bytes", keys: refs.map((r) => r.key) });
      const dir = join(jobDir, "referencias");
      await mkdir(dir, { recursive: true });
      const local = [];
      for (const [i, r] of refs.entries()) {
        const f = got.files?.find((x) => x.key === r.key);
        if (!f) continue;
        const path = join(dir, `bruta-${i + 1}${r.key.match(/\.[a-z0-9]+$/i)?.[0] ?? ""}`);
        await writeFile(path, Buffer.from(f.data, "base64"));
        local.push({ path, kind: r.kind === "video" ? "video" : "image", label: `${r.name}${r.guidance ? ` — ${r.guidance}` : ""}`.slice(0, 200) });
      }
      referenceImages = await host.referenceFrames(join(jobDir, "referencias", "quadros"), local, log2);
      operations.push({ step: "programático: referências visuais", outcome: `${referenceImages.length} de ${refs.length}`, detail: referenceImages.map((r) => r.label).join(" | ").slice(0, 300) });
    }
  } catch (error) { operations.push({ step: "programático: referências visuais", outcome: "failed", detail: String(error.message).slice(0, 200) }); }
  // 0) PESQUISA (03/12/2026): a IA corre atrás de preços e informações REAIS na internet antes do conceito. Cada fato
  // traz a fonte; só esses fatos (e os da pauta) podem virar número no vídeo — a trava de números continua valendo.
  // Pesquisa e decisão de captura são tarefas de levantamento (sem criação): modelo leve, como na imagem (04/12/2026:
  // "tá gastando muito token… mantendo a qualidade"). A criação (conceito, direção, estúdio) segue no modelo principal.
  const researchAll = ENGINE === "claude" ? await researchFactsShared(selection, idea, operations, { medium: "vídeo", model: LIGHT_MODEL, ask: async (args) => { const r = await claudeAsk(args); AI_CALLS.push({ step: "pesquisa", engine: "claude", usage: r?.usage, detail: r?.detail, ms: r?.ms }); return r; } }) : [];
  // Fatos que a pauta proíbe (preço, faixa, desconto…) saem ANTES do Diretor, com o motivo registrado (12/12/2026).
  const { kept: research, omitted: omittedFacts } = factsAllowedByIdea(researchAll, { ...(selection.ideaFull ?? {}), ...idea });
  if (omittedFacts.length) operations.push({ step: "fatos × pauta", outcome: `${omittedFacts.length} fora`, detail: omittedFacts.map((f) => `${f.fact} — ${f.reason}`).join(" | ").slice(0, 400) });
  // SITE AO VIVO ANTES DO CONCEITO (12/12/2026): a sondagem (sem IA) vai para o Diretor junto com a capacidade de gravar a
  // navegação real — antes ela só acontecia depois do conceito e o Diretor nunca concebia com a loja/site em mente.
  let siteProbe;
  if (selection.site) {
    try {
      siteProbe = await host.probeSite(join(jobDir, "sondagem"), selection.site);
      operations.push({ step: "programático: sondagem do site", outcome: "ok", detail: siteProbeSummary(siteProbe).slice(0, 300) });
    } catch (error) { operations.push({ step: "programático: sondagem do site", outcome: "failed", detail: String(error.message).slice(0, 200) }); }
  }
  // 1) DIRETOR CRIATIVO: 3 conceitos, escolha conferida pelo backend (anti-repetição, viabilidade, linguagem pedida).
  let concept, conceptRecord;
  // Comparação controlada (ex.: nível de raciocínio): VORIX_CONCEPT_FILE fixa o MESMO conceito entre as rodadas.
  const conceptFile = process.env.VORIX_CONCEPT_FILE;
  if (conceptFile) { try { ({ concept, conceptRecord } = JSON.parse(await readFile(conceptFile, "utf8"))); operations.push({ step: "programático: conceito (reaproveitado da comparação)", outcome: concept?.name }); } catch { /* ainda não existe: gera e grava */ } }
  if (!concept && selection.creativeBrief?.prompt && selection.creativeBrief?.schema) {
    try {
      const { output, ms, usage } = await ai(jobDir, { prompt: `${selection.creativeBrief.prompt}\nO vídeo será composto por código (Remotion) com fotos, telas e gravações reais da empresa, câmera, tipografia cinética, enquadramentos e transições por movimento — sem filmagem nova.\n${conceptResourceLines({ site: selection.site, probe: siteProbe, productPhotos: materials.some((m) => m.role === "product_photo"), processWithoutFootage: selection.processWithoutFootage === true, omittedFacts }).join("\n")}${research.length ? `\nFATOS REAIS PESQUISADOS AGORA (com fonte; use os que fortalecem a ideia — dado real surpreende mais que adjetivo): ${research.map((f) => `${f.fact} [${f.source}]`).join(" | ")}` : ""}${referenceImages.length ? `\nREFERÊNCIAS VISUAIS ANEXAS (abra e olhe cada uma; inspiram a linguagem, não copie): ${referenceImages.map((r) => r.label).join(" | ")}` : ""}`, schema: selection.creativeBrief.schema, images: referenceImages.map((r) => r.path), timeout: 600000, step: "conceito (Diretor Criativo)" });
      operations.push({ step: "programático: conceito (Diretor Criativo)", engine: ENGINE, durationMs: ms, tokens: usage ? { input: usage.inputTokens, cached: usage.cachedInputTokens, output: usage.outputTokens } : undefined });
      const checked = await callContainer({ workspaceId, action: "creative_direction", raw: output, footage: false, recentConcepts: selection.creativeBrief.recentConcepts, requestedLanguages: selection.creativeBrief.requestedLanguages }).catch(() => undefined);
      if (checked?.direction) {
        const d = checked.direction;
        concept = { name: d.concept.name, language: d.concept.language, idea: d.concept.idea, hook: d.concept.hook, story: d.concept.story, reveal: d.concept.reveal, closing: d.concept.closing, visualDevice: d.concept.visualDevice, rationale: d.rationale };
        conceptRecord = { ...checked.record, usage };
        selection.direction = checked.videoLines;
        log2("conceito", { name: concept.name, decision: d.decision, score: d.score });
        if (conceptFile) await writeFile(conceptFile, JSON.stringify({ concept, conceptRecord, videoLines: checked.videoLines }), { mode: 0o600 }).catch(() => undefined);
      }
    } catch (error) { operations.push({ step: "programático: conceito", outcome: "failed", detail: String(error.message).slice(0, 200) }); }
  }
  // 2) BRIEFING COMPLETO: pauta, conceito, perfil da marca, logo, referências, memória, áudio; consumidor × interno.
  const withLogo = selection.logo?.objectKey ? [...materials, { objectKey: selection.logo.objectKey, kind: "image", role: "logo", label: "logo oficial da marca", consumerLabel: `logo oficial de ${selection.brand}` }] : materials;
  const built = briefing.buildProgrammaticBrief({ selection, idea, ideaFull: selection.ideaFull ?? {}, profile: selection.profile, concept, materials: withLogo, audio: { ...audioSettings, music }, musicCatalog: selection.musicCatalog ?? [], seconds: Math.max(12, Math.min(20, settings.targetDurationSeconds ?? 15)), narration, lessons: selection.lessons ?? [] });
  const brief = built.brief;
  // Fatos pesquisados entram nos FATOS do vídeo (com a fonte): a trava de números aceita só o que veio de fonte real.
  if (research.length) brief.facts = [...brief.facts, ...research.map((f) => `${f.fact} (fonte: ${f.source}${f.seenAt ? `, visto em ${f.seenAt}` : ""})`.slice(0, 600))];
  if (built.missing.length) operations.push({ step: "programático: briefing", outcome: "ausências registradas", detail: built.missing.join("; ").slice(0, 300) });
  const work = join(jobDir, "programatico");
  const webPhotos = await storeResearchPhotos(workspaceId, idea.id, await downloadResearchPhotos(jobDir, selection, research.images, operations), operations);
  // Cenas ilustrativas geradas (processo, conceito) com lugar GARANTIDO: elas vinham no fim da lista e o corte em 8
  // materiais as descartava atrás das fotos de catálogo (04/12/2026, CMKV: o vídeo de fábrica saiu só com 2 fotos de
  // catálogo repetidas e uma "ficha de produção").
  const withKeys = built.chosen.filter((m) => m.objectKey);
  const generated = withKeys.filter((m) => m.role === "generated").slice(0, 4);
  const ordered = [...withKeys.filter((m) => m.role !== "generated").slice(0, 8 - generated.length), ...generated];
  const { keys, local } = await fetchSources(jobDir, workspaceId, [...ordered.map((m, i) => ({ ...m, localId: `M${i + 1}` })), ...webPhotos]);
  // CAPTURA SOB DEMANDA: com o site da marca cadastrado, a IA decide se ESTE filme precisa de uma gravação nova da
  // interface real (e escreve a receita a partir da sondagem). O gravador roda isolado, só no domínio da marca; a
  // gravação vira material (e fica no storage da empresa, para a refação). Qualquer falha: segue com o que já existe.
  if (selection.site && siteProbe) {
    try {
      const probe = siteProbe;
      const { output: plan, ms } = await ai(jobDir, { prompt: capturePrompt({ selection, idea, concept, probe, materials: local }), schema: captureSchema, timeout: 300000, model: LIGHT_MODEL });
      operations.push({ step: "programático: captura (decisão)", engine: ENGINE, durationMs: ms, outcome: plan.capture ? "gravar" : "não precisa", detail: String(plan.reason ?? "").slice(0, 200) });
      if (plan.capture && plan.steps?.length) {
        const recipe = host.recipeFromPlan(selection.site, plan.steps);
        const shot = await host.captureSite(join(jobDir, "captura"), recipe);
        const uploaded = await callContainer({ workspaceId, action: "video_upload_media", ideaId: idea.id, data: (await readFile(shot.video)).toString("base64") });
        const label = `gravação real do site da marca: ${String(plan.label || "navegação").slice(0, 80)}`;
        const localId = `M${local.length + 1}`;
        keys.push({ objectKey: uploaded.objectKey, kind: "video", role: "screen_recording", label, localId, capture: shot.capture, width: shot.capture.width, height: shot.capture.height });
        local.push({ id: localId, path: shot.video, kind: "screen_recording", label, width: shot.capture.width, height: shot.capture.height, capture: shot.capture });
        operations.push({ step: "programático: captura do site", outcome: `${shot.capture.seconds} s, ${shot.capture.stops?.length ?? 0} marcações`, detail: recipe.steps.map((s) => s.action).join(" → ").slice(0, 200) });
      }
    } catch (error) { operations.push({ step: "programático: captura do site", outcome: "failed", detail: String(error.message).slice(0, 200) }); }
  }
  const ask = programmaticAsk(jobDir, operations, programmaticSchema);
  // Juiz visual (antes × depois): mesmo Codex, schema próprio — uma correção nunca deixa o vídeo pior.
  const { judgeSchema } = await import(new URL("lib/programmatic-brief.js", basedir).href);
  const judge = async (stage, prompt, images) => {
    const r = await ai(jobDir, { prompt, schema: judgeSchema, images, timeout: 300000 });
    operations.push({ step: `programático: ${stage}`, engine: ENGINE, durationMs: r.ms, outcome: r.output?.better });
    return { output: r.output, usage: { inputTokens: r.usage?.inputTokens ?? 0, cachedInputTokens: r.usage?.cachedInputTokens ?? 0, outputTokens: r.usage?.outputTokens ?? 0 } };
  };
  // Julgamento ABSOLUTO de publicabilidade (5 camadas) — além da comparação antes × depois.
  const { assessSchema } = await import(new URL("lib/programmatic-brief.js", basedir).href);
  const assess = async (stage, prompt, images) => {
    const r = await ai(jobDir, { prompt, schema: assessSchema, images, timeout: 300000 });
    operations.push({ step: `programático: ${stage}`, engine: ENGINE, durationMs: r.ms, outcome: r.output?.publicavel ? "publicável" : "não publicável" });
    return { output: r.output, usage: { inputTokens: r.usage?.inputTokens ?? 0, cachedInputTokens: r.usage?.cachedInputTokens ?? 0, outputTokens: r.usage?.outputTokens ?? 0 } };
  };
  // SEM RETRABALHO (03/12/2026, otimização com a mesma qualidade): com o ESTÚDIO ligado, o Opus já renderizou, olhou e
  // corrigiu os quadros; a avaliação continua dando o veredito, mas não dispara outra correção às cegas (no vídeo do PBC,
  // as 2 correções depois do estúdio custaram ~12 min e ~300 mil tokens sem mudar a nota). A medição técnica segue corrigindo.
  const studioOn = process.env.VORIX_VIDEO_STUDIO === "on";
  // MODO TERMINAL (04/12/2026, pedido do cliente): no somente aprovação com o estúdio, o Claude faz, assiste e corrige no
  // próprio estúdio e o vídeo vai para a pessoa — sem avaliação/juiz por cima. Só o controle TÉCNICO do worker bloqueia.
  const terminalMode = studioOn && mode === "approval";
  const result = await host.produceIdeaVideo({ jobDir: work, brief, materials: local, ask, judge, ...(terminalMode ? {} : { assess }), voice, ...(voiceProfile ? { voiceProfile } : {}), log: log2, measuredCorrections: terminalMode ? 0 : 1, referenceImages, ...(studioOn ? { assessCorrection: false } : {}) });
  if (!result.ok) return { status: { status: "failed", error: `programático bloqueado em ${result.blocked.stage}: ${result.blocked.reason}`.slice(0, 600) } };
  // 3) MÚSICA: a escolha da IA (biblioteca) quando o cliente deixou automático; a do cliente sempre prevalece.
  const decided = briefing.resolveMusic(music, result.music, selection.musicCatalog ?? []);
  music = decided.music;
  operations.push({ step: "programático: música", outcome: decided.decidedBy, detail: `${JSON.stringify(music)} — ${String(decided.reason ?? "").slice(0, 160)}` });
  const runId = `${String(idea.externalId ?? idea.id).toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30)}-${Date.now().toString(36)}`;
  const sources = keys.map(({ objectKey, kind, role, label, consumerLabel, width, height, group, localId, capture }) => ({ objectKey, kind, role, label: consumerLabel ?? label, width, height, ...(group ? { group } : {}), ...(localId ? { localId } : {}), ...(capture ? { capture } : {}) }));
  const extra = { concept: conceptRecord, music: decided, skills: result.skillPack, internal: built.internal, missing: built.missing };
  const queueVersion = async (r, { parent, reason } = {}) => {
    const mp4 = await host.packageForQueue(work, r);
    const uploaded = await callContainer({ workspaceId, action: "video_upload_media", ideaId: idea.id, data: (await readFile(mp4)).toString("base64") });
    // Efeitos sonoros DESTA versão (decididos pela IA, resolvidos nos tempos finais) entram no áudio e na identidade da versão.
    const sfx = host.versionSfx(r);
    if (sfx.length) operations.push({ step: "programático: efeitos sonoros", outcome: `${sfx.length}`, detail: sfx.map((e) => `${e.kind}@${e.at}s ${e.gainDb}dB`).join(", ").slice(0, 300) });
    const draft = host.programmaticDraft(r, { audio: { ...audioSettings, music, ...(sfx.length ? { sfx } : {}) }, voice, redo: { brief, sources }, sourceSha: uploaded.sha256, extra: { ...extra, dossier: { runId, files: await uploadDossier(workspaceId, runId, result.dossier) } } });
    draft.programmatic.sourceKey = uploaded.objectKey;
    const queued = parent
      ? await callContainer({ workspaceId, action: "video_revise", versionId: parent, reason, draft })
      : await callContainer({ workspaceId, action: "video_queue", ideaId: idea.id, updatedAt: idea.updatedAt, materials: [{ objectKey: uploaded.objectKey, role: "generated_motion", label: "composição programática (render isolado)" }], settings: { ...settings, targetDurationSeconds: r.seconds, captions: false }, draft });
    return waitVersion(workspaceId, queued.versionId);
  };
  const status = await queueVersion(result);
  // 4) CORREÇÃO pelos achados da revisão editorial: volta à composição (mesmo kit), nova versão FILHA na fila.
  let current = result;
  const correct = async (findings, round) => {
    // Origem real da correção (04/12/2026: a do controle técnico era registrada como "revisão editorial").
    const origin = findings.every((f) => /^controle técnico:/.test(f)) ? "controle técnico" : "revisão editorial";
    const r = await result.correct({ findings, round, origin, files: current.code, copy: current.copy, sceneTimes: current.sceneTimes, narration: current.narration });
    if (!r.ok) { operations.push({ step: `programático: correção ${round}`, outcome: "failed", detail: String(r.reason).slice(0, 200) }); return null; }
    // A correção é OUTRO vídeo: o veredito da versão julgada só segue HERDADO de forma explícita (hashes do novo código e
    // render + indicadores criativos medidos de novo); sem veredito anterior, fica sem julgamento.
    const next = { ...current, video: r.video, code: r.code, rationale: r.out.rationale, direction: r.out.direction ?? current.direction, components: r.out.components ?? current.components, skillsApplied: r.out.skillsApplied ?? current.skillsApplied, sfxCues: r.out.sfx ?? current.sfxCues, critique: r.out.critique, review: r.review ?? current.review, transitions: { ...current.transitions, dips: r.dips, measured: r.measured }, usage: { ...current.usage, calls: current.usage.calls + r.usage.calls, inputTokens: current.usage.inputTokens + r.usage.inputTokens, cachedInputTokens: current.usage.cachedInputTokens + r.usage.cachedInputTokens, outputTokens: current.usage.outputTokens + r.usage.outputTokens, aiMs: current.usage.aiMs + r.usage.aiMs }, corrections: [...(current.corrections ?? []), { round, origin: "revisão editorial", problems: findings, before: findings.length, after: r.review?.problems.length ?? 0, kept: true }], notes: [...(current.notes ?? []), `correção ${round} pela revisão editorial`] };
    next.evaluation = await host.inheritEvaluation(current, next, result.indicatorsFor, origin);
    if (next.evaluation?.indicators) { next.indicators = next.evaluation.indicators; delete next.evaluation.indicators; }
    current = next;
    return queueVersion(next, { parent: (await lastStatus()).versionId, reason: `Correção automática ${round} pel${origin === "controle técnico" ? "o" : "a"} ${origin}: ${findings.slice(0, 2).join("; ")}`.slice(0, 600) });
  };
  let latest = status;
  const lastStatus = async () => latest;
  return { status, ctx: { evaluation: result.evaluation, correctionsUsed: (result.corrections ?? []).length, correct: async (findings, round) => { const s = await correct(findings, round); if (s) latest = s; return s; }, setLatest: (s) => { latest = s; }, close: result.close, concept: conceptRecord } };
}

async function runWorkspace(workspaceId) {
  const slot = slotFor();
  const selection = await callContainer({ workspaceId, action: "video_select", date: slot.slice(0, 10), skipIdeaIds: reviewSkipIds(await readReviewQueue(), workspaceId), ...(onlyIdea ? { onlyIdea } : {}) });
  if (selection.empty) return { brand: selection.brand, empty: true, videoIdeas: selection.videoIdeas };
  try { brandDomains = selection.site ? [new URL(selection.site).hostname.replace(/^www\./, "")] : []; } catch { brandDomains = []; }
  const idea = selection.idea;
  const operations = [];
  let direction;
  let programmatic;
  const jobDir = await jobDirectory("video");
  const started = Date.now();
  const usageRunId = `video-${String(idea.externalId ?? idea.id).toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30)}-${started.toString(36)}`;
  let usageOutcome = "interrompida";
  let usagePublication = null;
  const footage = (selection.materials ?? []).some((material) => material.kind === "video" && material.role === "footage");
  if (UNIFIED && mode !== "validate" && !selection.resume && !footage && await programmaticEnabled(workspaceId)) {
    // Agente único: explora caminhos, prepara materiais sob pedido, produz, revisa o nível e envia só para aprovação.
    try {
      const { runUnifiedVideo } = await import(new URL("./video-studio/unified-video.mjs", basedir).href);
      const result = await runUnifiedVideo({ workspaceId, selection, callContainer, waitVersion, model: process.env.VORIX_CLAUDE_MODEL, image: process.env.VORIX_VIDEO_IMAGE || "zuno-video-worker:latest", slot: slotFor(), log, studioCalls: STUDIO_CALLS });
      usageOutcome = result.delivered ? "enviada somente para aprovação (arquitetura unificada)" : `retida: ${String(result.reason ?? "").slice(0, 120)}`;
      usagePublication = result.publicationId ?? null;
      if (!result.delivered) throw new Error(`QUALITY_GATE: ${result.reason ?? "vídeo não entregue"}`);
      return { brand: selection.brand, idea: idea.externalId, architecture: "unificada", delivered: true, versionId: result.versionId, run: result.report?.run };
    } catch (error) {
      if (usageOutcome === "interrompida") usageOutcome = `parada: ${String(error?.message ?? error).slice(0, 140)}`;
      throw error;
    } finally {
      await recordVideoUsage({ workspaceId, idea, runId: usageRunId, runKind: runKindOf({ mode: mode === "validate" ? "validate" : "publish" }), outcome: usageOutcome, publicationId: usagePublication });
      await rm(jobDir, { recursive: true, force: true });
    }
  }
  try {
    let status;
    let materials = selection.materials ?? [];
    if (selection.resume) {
      // Vídeo desta pauta já em produção (rodada anterior interrompida): continua dele.
      status = await waitVersion(workspaceId, selection.resume.versionId);
    }
    if (!selection.resume || status.stage === "awaiting_draft") {
      if (!materials.length) materials = await conceptImages(jobDir, workspaceId, selection, operations);
      // Pauta de PROCESSO (fabricar, estampar, produzir) sem gravação real do cliente: NENHUMA cena de processo gerada por
      // IA (12/12/2026 — processo físico só com material autêntico). O Diretor é avisado e escolhe outro caminho real.
      else if (wantsProcessScenes(idea) && !hasProcessFootage(materials)) {
        selection.processWithoutFootage = true;
        operations.push({ step: "cenas do processo", outcome: "não geradas", detail: "processo físico só com material real do cliente; o Diretor segue com o que é real" });
      }
      const speech = materials.some((material) => material.kind === "video" && material.role === "footage");
      // Sem gravação com fala, a voz conta a história: o diretor escreve a locução e o worker grava (voz local).
      selection.narration = !speech;
      const settings = { targetDurationSeconds: targetSecondsFor(idea, { speech }), editing: "dinamico", transitions: "moderadas", captions: true, music: Boolean(selection.musicAvailable) };
      const queueMaterials = materials.map(({ objectKey, role, label }) => ({ objectKey, role, label }));
      if (!speech && await programmaticEnabled(workspaceId)) {
        // FLUXO PROGRAMÁTICO (consolidação 30/11): IA escreve a composição; render isolado; worker fecha o áudio e o QG.
        const prog = await runProgrammatic({ jobDir, workspaceId, selection, idea, materials, operations, settings });
        status = prog.status;
        programmatic = prog.ctx;
      } else {
      if (speech && status?.stage !== "awaiting_draft") {
        // Gravação com fala: o worker transcreve primeiro; o Codex escolhe as frases pelos ids.
        const queued = await callContainer({ workspaceId, action: "video_queue", ideaId: idea.id, updatedAt: idea.updatedAt, materials: queueMaterials, settings, draft: null });
        status = await waitVersion(workspaceId, queued.versionId);
        if (status.stage !== "awaiting_draft") throw new Error(status.error ?? "A transcrição da gravação falhou");
      }
      materials = withSourcePreviews(materials, status);
      const images = await writeImages(jobDir, materials);
      // Versão só de transcrição: as tentativas de plano partem dela (a fala não é transcrita de novo).
      const transcribed = status?.stage === "awaiting_draft" ? status : undefined;
      let correction;
      let planUsage = { calls: 0, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, aiMs: 0 };
      for (let round = 0; round < 2; round += 1) {
        const brief = selection.creativeBrief;
        const { output, ms, usage: callUsage } = await ai(jobDir, { prompt: directorPrompt({ selection, materials, sentences: transcribed?.sentences ?? [], targetSeconds: settings.targetDurationSeconds, correction, aiMotion: transcribed ? undefined : selection.motion }), schema: brief || selection.narration ? directorSchemaWith(brief?.schema, { voiceover: Boolean(selection.narration) }) : directorSchema, images });
        operations.push({ step: round ? "plano (correção)" : "plano", engine: ENGINE, durationMs: ms, tokens: callUsage ? { input: callUsage.inputTokens, cached: callUsage.cachedInputTokens, output: callUsage.outputTokens } : undefined });
        planUsage = addUsage(planUsage, callUsage);
        if (brief && output.direction && !direction) {
          // Diretor Criativo: o backend confere a escolha (filmagem inexistente, repetição, linguagem pedida).
          const checked = await callContainer({ workspaceId, action: "creative_direction", raw: output.direction, footage: brief.footage, recentConcepts: brief.recentConcepts, requestedLanguages: brief.requestedLanguages }).catch(() => undefined);
          if (checked?.direction) {
            direction = checked;
            selection.direction = checked.videoLines;
            operations.push({ step: "direção criativa", operation: "creative_direction", engine: `${ENGINE} (na chamada do plano)`, outcome: checked.direction.decision,
              detail: `${checked.record.name} (${checked.record.language})${checked.direction.warnings.length ? ` · ${checked.direction.warnings.join("; ")}` : ""}`.slice(0, 300) });
            if (checked.direction.decision !== "codex" && round === 0) {
              // O plano executou um conceito descartado: refaz UMA vez executando o escolhido (só neste caso há chamada extra).
              correction = `O conceito que você escolheu foi descartado (${checked.direction.warnings.join("; ")}). Execute este conceito:\n${checked.videoLines.join("\n")}`;
              continue;
            }
          }
        }
        let draft = toDraft(output);
        draft.usage = planUsage;
        const facts = dropInventedFigures(draft, [idea.title, idea.keyMessage, idea.caption, idea.visualDirection, idea.cta].filter(Boolean).join(" "));
        const framed = tameScreenRegions(draft, materials, { narrated: Boolean(selection.narration) });
        if (ensureClosingCta(draft, idea.cta, selection.brand)) framed.notes.push("cartão final recebeu a chamada da pauta");
        framed.notes.push(...avoidRepeatedTemplates(draft));
        if (framed.notes.length) operations.push({ step: "enquadramento de tela", outcome: "ajustado", detail: framed.notes.join("; ").slice(0, 300) });
        if (facts.warnings.length) operations.push({ step: "trava de fatos", outcome: "ajustado", detail: facts.warnings.join("; ").slice(0, 300) });
        // Movimento por IA (só se liberado para a marca): cada clipe passa pela fidelidade automática e pela
        // revisão visual; reprovado é descartado e a cena volta para a foto original.
        const motion = transcribed ? { draft, extra: [] } : await applyAiMotion(jobDir, workspaceId, selection, materials, queueMaterials, draft, operations);
        draft = motion.draft;
        try {
          const queued = transcribed
            ? await callContainer({ workspaceId, action: "video_revise", versionId: transcribed.versionId, reason: selection.request, draft })
            : await callContainer({ workspaceId, action: "video_queue", ideaId: idea.id, updatedAt: idea.updatedAt, materials: [...queueMaterials, ...motion.extra], settings, draft });
          status = await waitVersion(workspaceId, queued.versionId);
        } catch (error) {
          status = { status: "failed", error: error.message };
        }
        // Reprovação técnica (tempo de leitura, enquadramento…) na 1ª tentativa: replaneja UMA vez com o motivo em vez
        // de encerrar a rodada (29/11: a rodada inteira parou por 0,1 s de leitura na abertura).
        if (status.status === "needs_revision" && round === 0 && (status.gate?.failures ?? []).length) {
          correction = `O controle técnico reprovou a versão: ${(status.gate.failures).join("; ")}. Corrija isso (ex.: menos texto na cena ou cena mais longa) e mantenha o resto.`.slice(0, 900);
          operations.push({ step: "controle técnico", outcome: "needs_revision", detail: (status.gate.failures).join("; ").slice(0, 300) });
          log({ workspace: workspaceId, idea: idea.externalId, step: "plano reprovado no controle técnico", detail: correction });
          continue;
        }
        if (status.status !== "failed") break;
        correction = `${status.error ?? ""} ${(status.warnings ?? []).join("; ")}`.trim().slice(0, 900);
        log({ workspace: workspaceId, idea: idea.externalId, step: "plano recusado", detail: correction });
      }
      }
    }
    // Programático reprovado no CONTROLE TÉCNICO do worker: as falhas medidas voltam à composição (conta no limite de 2).
    if (programmatic && status.status === "needs_revision" && (status.gate?.failures ?? []).length && programmatic.correctionsUsed < 2) {
      programmatic.correctionsUsed += 1;
      const next = await programmatic.correct(status.gate.failures.slice(0, 8).map((f) => `controle técnico: ${f}`), programmatic.correctionsUsed);
      operations.push({ step: `correção ${programmatic.correctionsUsed} (controle técnico)`, outcome: next?.status ?? "falhou" });
      if (next) status = next;
    }
    if (status.status !== "ready_for_review") throw new Error(`QUALITY_GATE: ${status.error ?? status.message ?? `vídeo ${status.status}`} ${(status.gate?.failures ?? []).join("; ")}`.trim());
    // Revisão editorial (até 1 ajuste). Inconclusiva ou reprovada: revisão manual, nunca agenda sozinha.
    // Modo terminal: o Claude do estúdio já assistiu e corrigiu — a revisão editorial não roda (a pessoa decide no WhatsApp).
    let review = programmatic && mode === "approval" && process.env.VORIX_VIDEO_STUDIO === "on"
      ? { verdict: "approve", findings: ["produzido no estúdio: o Claude renderizou, assistiu e corrigiu durante a produção"] }
      : await editorialReview(jobDir, selection, status, operations);
    // Composição programática: os achados da revisão VOLTAM à composição (correção dirigida, nova versão filha), até
    // completar 2 correções automáticas no total; fica a versão de MAIOR nota (uma correção pior nunca substitui a melhor).
    let assistedNote;
    if (programmatic && status.draft?.programmatic && review.verdict !== "approve") {
      const scoreOf = (r) => (r.verdict === "approve" ? 100 : Number(r.commercialScore ?? 0));
      let best = { status, review };
      // Somente aprovação com estúdio: a revisão editorial vira NOTA para a pessoa (sem nova rodada de correção às cegas).
      for (let round = programmatic.correctionsUsed + 1; round <= (mode === "approval" && process.env.VORIX_VIDEO_STUDIO === "on" ? 0 : 2) && best.review.verdict !== "approve"; round += 1) {
        const findings = [...(review.findings ?? []).filter((f) => !/^crit[eé]rio comercial reprovado|^nota comercial/.test(f)), ...(review.revisionRequest ? [`pedido da revisão: ${review.revisionRequest}`] : [])].slice(0, 10);
        if (!findings.length) break;
        const next = await programmatic.correct(findings, round);
        if (!next || next.status !== "ready_for_review") { operations.push({ step: `correção ${round} (revisão editorial)`, outcome: next?.status ?? "falhou" }); break; }
        const nextReview = await editorialReview(jobDir, selection, next, operations);
        operations.push({ step: `correção ${round} (revisão editorial)`, outcome: nextReview.verdict, detail: `nota ${nextReview.commercialScore ?? "?"} (antes ${review.commercialScore ?? "?"})` });
        review = nextReview;
        if (scoreOf(nextReview) > scoreOf(best.review)) best = { status: next, review: nextReview };
      }
      status = best.status; review = best.review;
      // Operação assistida (somente aprovação): a melhor versão vai para a PESSOA avaliar, com a nota da revisão — nunca
      // agenda nem publica. No piloto automático, abaixo da régua continua bloqueado.
      if (review.verdict !== "approve" && mode === "approval") { assistedNote = `revisão automática: nota ${review.commercialScore ?? "?"}/10 (mín. ${review.minScore ?? 8}); pendências: ${(review.findings ?? []).slice(0, 2).join("; ")}`.slice(0, 380); review = { ...review, verdict: "approve", findings: [assistedNote] }; }
    }
    if (!programmatic && review.verdict === "revise" && review.revisionRequest) {
      materials = withSourcePreviews(materials, status);
      const pictures = await writeImages(jobDir, materials);
      const base = status;
      const sentences = base.sentences ?? [];
      const result = await reviseWithScope(workspaceId, base.versionId, { reason: review.revisionRequest, scope: review.scope, from: "revisao" }, operations, async (correction) => {
        const { output, ms } = await ai(jobDir, { prompt: `${directorPrompt({ selection: { ...selection, creativeBrief: undefined }, materials, sentences, targetSeconds: targetSecondsFor(idea, { speech: sentences.length > 0 }) })}${direction ? `\n\n${direction.videoLines.join("\n")}` : ""}\n\nRASCUNHO ATUAL (JSON do motor): ${JSON.stringify(base.draft)}\nAJUSTE PEDIDO PELA REVISÃO (${review.scope}): ${review.revisionRequest}\n${review.scope === "abrangente" ? "Ajuste abrangente: pode reorganizar ritmo, ordem e composição." : "Ajuste pontual: mude só o que foi pedido e mantenha o resto IDÊNTICO."}${correction ? `\nCORREÇÃO: ${correction}` : ""}\nDevolva o rascunho completo.`, schema: selection.narration ? directorSchemaWith(undefined, { voiceover: true }) : directorSchema, images: pictures });
        operations.push({ step: "ajuste da revisão", engine: ENGINE, durationMs: ms });
        // As mesmas travas da 1ª versão (29/11: o ajuste repetiu a lupa em cenas seguidas e caiu no controle técnico).
        const revised = toDraft(output);
        const notes = guardDraft(revised, { materials, idea, selection });
        if (notes.length) operations.push({ step: "travas do ajuste", outcome: "ajustado", detail: notes.join("; ").slice(0, 300) });
        return revised;
      });
      if (result.status?.status === "ready_for_review") {
        status = result.status;
        review = await editorialReview(jobDir, selection, status, operations);
      }
    }
    if (review.verdict !== "approve") throw new Error(`QUALITY_GATE: revisão editorial ${review.verdict} — ${review.findings.join("; ")}`.slice(0, 600));
    // JULGAMENTO ABSOLUTO (5 camadas): "publishable: false" nunca segue para agendamento/publicação automática, mesmo com
    // a finalização técnica em ready_for_review e a revisão editorial aprovando. No piloto automático, bloqueia (revisão
    // manual); em "somente aprovação", vai para a PESSOA com o veredito explícito. Sem julgamento = não publicável.
    const guard = await publishGuard(status, mode);
    if (guard.action !== "allow") {
      operations.push({ step: "julgamento absoluto", outcome: "não publicável", detail: guard.why });
      if (guard.action === "block") throw new Error(`QUALITY_GATE: ${guard.why}`);
      // Defeito MEDIDO (texto sobre o produto, fala fora do tempo…) que sobreviveu às correções não vai para a pessoa avaliar
      // (04/12/2026: a CMKV chegou ao WhatsApp com "texto sobre a estampa" medido). Opinião do julgamento segue como nota.
      if (mode === "approval" && /medido:/i.test(String(guard.why ?? ""))) throw new Error(`QUALITY_GATE: defeito medido não corrigido — ${guard.why}`);
      // JULGAMENTO OBRIGATÓRIO (12/12/2026): sem julgamento, com "não publicável" ou com código diferente do julgado, o vídeo
      // NÃO vai à pessoa como peça pronta (a CMKV de 11/12 chegou ao WhatsApp com "julgamento absoluto ausente").
      if (mode === "approval" && /julgamento absoluto ausente|julgamento absoluto: NÃO publicável|mudou depois do julgamento absoluto|sem os metadados de julgamento/i.test(String(guard.why ?? ""))) throw new Error(`QUALITY_GATE: não é peça pronta — ${guard.why}`);
      assistedNote = [assistedNote, guard.why].filter(Boolean).join(" · ").slice(0, 380);
    }
    // Mudança de conceito declarada pelo estúdio: a PESSOA revalida (vai explícita na mensagem de aprovação).
    const conceptChange = status?.draft?.programmatic?.conceptChange;
    if (mode === "approval" && conceptChange && !String(assistedNote ?? "").includes("mudança de conceito")) assistedNote = [`mudança de conceito (revalide): ${String(conceptChange).slice(0, 200)}`, assistedNote].filter(Boolean).join(" · ").slice(0, 380);
    const result = await callContainer({ workspaceId, action: mode === "validate" ? "video_validate" : "video_schedule", ideaId: idea.id, updatedAt: idea.updatedAt, versionId: status.versionId, sha256: status.output.sha256, slot,
      ...(mode === "approval" ? { approvalOnly: true, concept: [direction ? `${direction.record.name} — ${direction.record.idea}` : programmatic?.concept ? `${programmatic.concept.name} — ${programmatic.concept.idea}` : "", assistedNote ?? ""].filter(Boolean).join(" · ").slice(0, 400) } : {}),
      review: { verdict: review.verdict, findings: review.findings, ...(review.originalityScore !== undefined ? { originalityScore: review.originalityScore } : {}) }, ...(direction ? { direction: direction.record } : {}), trace: { operations, totalMs: Date.now() - started } });
    usageOutcome = `${mode === "approval" ? "enviada para aprovação" : mode === "validate" ? "validada" : "agendada"} · versão ${status.versionId}`;
    usagePublication = (result?.awaitingApproval ?? result?.scheduled ?? result?.submitted ?? result?.existing)?.id ?? null;
    return { brand: selection.brand, idea: idea.externalId, versionId: status.versionId, ...(direction ? { direction: direction.record } : {}), durationSeconds: status.plan?.durationSeconds, strategy: status.plan?.strategy, sha256: status.output.sha256, review: review.verdict, operations, totalMs: Date.now() - started, ...result };
  } catch (error) {
    log({ workspace: workspaceId, idea: idea.externalId, step: "etapas até a parada", operations: operations.map((item) => ({ step: item.step, outcome: item.outcome, detail: item.detail })) });
    const reason = error.message.replace(/^QUALITY_GATE:\s*/, "").slice(0, 600);
    usageOutcome = `retida: ${reason}`;
    await sendToReview(workspaceId, { ideaId: idea.id, idea: idea.externalId, reason: `vídeo: ${reason}` });
    error.message = `${error.message} [${idea.externalId}]`;
    throw error;
  } finally {
    await recordVideoUsage({ workspaceId, idea, runId: usageRunId, runKind: runKindOf({ mode: mode === "validate" ? "validate" : "publish" }), outcome: usageOutcome, publicationId: usagePublication });
    await rm(jobDir, { recursive: true, force: true });
  }
}

/**
 * TRAVA ÚNICA de publicação (a mesma regra do backend): lê o veredito gravado no rascunho da versão que vai seguir.
 * Todo ponto que chama "video_schedule" passa por aqui; o backend confere de novo antes de criar a publicação.
 */
async function publishGuard(status, guardMode) {
  const { publicationGuard } = await import(new URL("lib/publication-guard.js", basedir).href);
  // A versão INTEIRA: programática sem metadados bloqueia; o hash do MP4 final é o que o status mede.
  return publicationGuard(status?.draft, guardMode, { sourceKeys: [status?.programmaticSource, ...(status?.motionSources ?? [])], ...(status?.output?.sha256 ? { finalSha: status.output.sha256 } : {}) });
}

/**
 * Refação PROGRAMÁTICA por motivo do cliente: interpreta o pedido e refaz só a etapa responsável, reaproveitando
 * materiais, código, locução e render (ver lib/programmatic-redo.js). A nova versão é FILHA da anterior (histórico e
 * rollback na fila) e passa pelo mesmo fechamento + Quality Gate + revisão; a aprovação continua sendo do cliente.
 */
async function finishRedoApproval({ job, workspaceId, status, operations, jobDir }) {
  const selection = { brand: job.brand ?? "a marca", idea: job.idea };
  let review = await editorialReview(jobDir, selection, status, operations);
  // Somente aprovação: quem decide é a pessoa (nada é publicado). Como na 1ª versão, a revisão automática vai como NOTA
  // em vez de travar — 03/12/2026: a refação só da voz do vídeo do PBC parou aqui com o vídeo pronto.
  if (review.verdict !== "approve" && job.approvalOnly) review = { ...review, verdict: "approve", findings: [`revisão automática: ${review.verdict}; pendências: ${(review.findings ?? []).slice(0, 2).join("; ")}`.slice(0, 380)] };
  if (review.verdict !== "approve") throw new Error(`revisão editorial ${review.verdict} — ${review.findings.join("; ")}`.slice(0, 400));
  const now = localTime();
  const scheduleAt = job.slot && job.slot > now && (Date.parse(`${job.slot}:00-03:00`) - Date.now()) / 60000 > 15 ? job.slot : undefined;
  const ideaState = await callContainer({ workspaceId, action: "video_idea", ideaId: job.idea.id });
  if (ideaState.status !== "available") throw new Error("A pauta não está mais disponível no Bolsão");
  const changeSummary = String(status.draft?.programmatic?.redo?.steps?.join("; ") ?? "").slice(0, 240);
  const guard = await publishGuard(status, job.approvalOnly ? "approval" : "redo");
  if (guard.action === "block") throw new Error(`QUALITY_GATE: ${guard.why}`);
  // Operação assistida: a refação de um pedido SOMENTE APROVAÇÃO volta só para aprovação (nunca agenda nem publica).
  if (job.approvalOnly) {
    return callContainer({ workspaceId, action: "video_schedule", ideaId: job.idea.id, updatedAt: ideaState.updatedAt, versionId: status.versionId, sha256: status.output.sha256,
      slot: job.slot ?? `${now.slice(0, 10)}T${VIDEO_HOUR}:00`, approvalOnly: true, concept: [`refação: ${changeSummary}`, guard.why].filter(Boolean).join(" · ").slice(0, 400), redoJobId: job.id, changeSummary,
      review: { verdict: review.verdict, findings: review.findings }, trace: { operations } });
  }
  return callContainer({ workspaceId, action: "video_schedule", ideaId: job.idea.id, updatedAt: ideaState.updatedAt, versionId: status.versionId, sha256: status.output.sha256,
    slot: scheduleAt ?? `${now.slice(0, 10)}T${VIDEO_HOUR}:00`, publishNow: !scheduleAt, redoJobId: job.id, changeSummary,
    review: { verdict: review.verdict, findings: review.findings }, trace: { operations } });
}

async function redoProgrammatic({ job, jobDir, workspaceId, previous, operations }) {
  const prev = previous.draft.programmatic;
  if (!prev.code?.length || !prev.brief || !prev.sources) throw new Error("versão programática antiga sem o pacote de refação (código/briefing): refação manual");
  const host = await import(new URL("programmatic-video-host.mjs", basedir).href);
  const { programmaticSchema } = await import(new URL("lib/programmatic-brief.js", basedir).href);
  // Lib antiga sem a edição parcial = a refação criativa sem estúdio para com o motivo (nunca volta à reescrita completa).
  const { partialEditSchema } = await import(new URL("lib/programmatic-edit.js", basedir).href).catch(() => ({}));
  if (!previous.programmaticSource) throw new Error("render da versão anterior indisponível");
  const { local } = await fetchSources(jobDir, workspaceId, prev.sources);
  const mp4 = await callContainer({ workspaceId, action: "video_material_bytes", keys: [previous.programmaticSource] });
  const previousMp4 = join(jobDir, "anterior.mp4");
  await writeFile(previousMp4, Buffer.from(mp4.files[0].data, "base64"));
  const work = join(jobDir, "programatico");
  // A refação usa a MESMA voz da empresa (registro por workspace) se precisar regravar a locução.
  const voiceProfile = prev.narration ? await loadBrandVoice(workspaceId) : undefined;
  const result = await host.redoIdeaVideo({ jobDir: work, brief: prev.brief, materials: local, ask: programmaticAsk(jobDir, operations, programmaticSchema), ...(partialEditSchema ? { askEdit: programmaticEditAsk(jobDir, operations, partialEditSchema) } : {}), previous: prev, previousMp4, reason: job.reason, ...(voiceProfile ? { voiceProfile } : {}), log: (m, d) => log({ workspace: workspaceId, step: `refação programática: ${m}`, detail: d ? JSON.stringify(d).slice(0, 300) : undefined }) });
  operations.push({ step: "refação programática", outcome: result.ok ? result.kind : "blocked", detail: (result.ok ? result.steps.join("; ") : `${result.blocked.stage}: ${result.blocked.reason}`).slice(0, 300) });
  // REGISTRO DA EDIÇÃO (12/12/2026): modo, editor, motivo de encerramento, arquivos/linhas alterados, renders e o contexto
  // enviado — junto do consumo por etapa (registro unificado) para comprovar a economia em refações comparáveis.
  if (result.edit) operations.push({ step: "refação: edição", outcome: `${result.edit.mode} · ${result.edit.editor} · ${result.edit.stop}`, detail: host.editTrace(result.edit) });
  if (!result.ok) throw new Error(`refação programática bloqueada em ${result.blocked.stage}: ${result.blocked.reason}`);
  const packaged = await host.packageForQueue(work, result);
  const uploaded = await callContainer({ workspaceId, action: "video_upload_media", ideaId: job.idea.id, data: (await readFile(packaged)).toString("base64") });
  const draft = host.redoDraft(previous.draft, result, job.reason);
  draft.programmatic.sourceKey = uploaded.objectKey;
  const revised = await callContainer({ workspaceId, action: "video_revise", versionId: previous.versionId, reason: host.versionReason(job.reason), draft });
  const status = await waitVersion(workspaceId, revised.versionId);
  operations.push({ step: `nova versão v${status.number}`, outcome: status.status, detail: String(status.error ?? (status.gate?.failures ?? []).join("; ")).slice(0, 300) });
  if (status.status !== "ready_for_review") throw new Error(status.error ?? `a nova versão ficou ${status.status}: ${(status.gate?.failures ?? []).join("; ")}`);
  return finishRedoApproval({ job, workspaceId, status, operations, jobDir });
}

/** Refação de vídeo reprovado no WhatsApp (chamada por codex-social-redo.mjs, sob a trava do piloto). */
async function redoWorkspace(workspaceId) {
  const job = JSON.parse(await readFile(process.env.VORIX_REDO_JOB, "utf8"));
  if (!job.video?.versionId) throw new Error("Refação sem a versão do vídeo reprovado");
  const jobDir = await jobDirectory("video-redo");
  const operations = [];
  const usageRunId = `video-refacao-${String(job.id ?? job.video.versionId).toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}-${Date.now().toString(36)}`;
  let usageOutcome = "interrompida";
  try {
    const previous = await callContainer({ workspaceId, action: "video_status", versionId: job.video.versionId, withMedia: true });
    if (job.video.sha256 && previous.output?.sha256 && previous.output.sha256 !== job.video.sha256) throw new Error("A versão reprovada não confere com a enviada ao cliente");
    if (previous.draft?.programmatic) { const done = await redoProgrammatic({ job, jobDir, workspaceId, previous, operations }); usageOutcome = "refação enviada"; return done; }
    // Somente aprovação só refaz pelo fluxo programático (o caminho antigo agendaria a publicação).
    if (job.approvalOnly) throw new Error("Refação de pedido somente-aprovação exige versão programática");
    const sheet = await sheetFile(jobDir, previous, "reprovado.jpg");
    const materials = Object.values(previous.draft?.scenes ?? []).map((scene) => scene.materialId).filter((id, index, all) => id !== "CARD" && all.indexOf(id) === index).map((id) => ({ id, kind: "image", role: "material" }));
    let output;
    const first = await ai(jobDir, { prompt: redoPrompt({ job, previousDraft: previous.draft, materials }), schema: redoSchemaFor({ voiceover: Boolean(previous.draft?.voiceover) }), images: sheet ? [sheet] : [] });
    output = first.output;
    operations.push({ step: "refação (plano)", engine: ENGINE, durationMs: first.ms });
    let firstDraft = toDraft(output.draft);
    guardDraft(firstDraft, { idea: job.idea, selection: { brand: job.brand } });
    const result = await reviseWithScope(workspaceId, previous.versionId, { reason: job.reason, scope: output.scope, justification: output.scopeJustification, from: "cliente" }, operations, async (correction) => {
      if (!correction) return firstDraft;
      const again = await ai(jobDir, { prompt: `${redoPrompt({ job, previousDraft: previous.draft, materials })}\nCORREÇÃO: ${correction}`, schema: redoSchemaFor({ voiceover: Boolean(previous.draft?.voiceover) }), images: sheet ? [sheet] : [] });
      operations.push({ step: "refação (correção do escopo)", engine: ENGINE, durationMs: again.ms });
      output = again.output;
      const revised = toDraft(again.output.draft);
      guardDraft(revised, { idea: job.idea, selection: { brand: job.brand } });
      return revised;
    });
    const status = result.status;
    if (!status || status.status !== "ready_for_review") throw new Error(status?.error ?? result.error ?? `a nova versão ficou ${status?.status}`);
    const selection = { brand: job.brand ?? "a marca", idea: job.idea };
    const review = await editorialReview(jobDir, selection, status, operations);
    if (review.verdict !== "approve") throw new Error(`revisão editorial ${review.verdict} — ${review.findings.join("; ")}`.slice(0, 400));
    const now = localTime();
    const scheduleAt = job.slot && job.slot > now && (Date.parse(`${job.slot}:00-03:00`) - Date.now()) / 60000 > 15 ? job.slot : undefined;
    const ideaState = await callContainer({ workspaceId, action: "video_idea", ideaId: job.idea.id });
    if (ideaState.status !== "available") throw new Error("A pauta não está mais disponível no Bolsão");
    const guard = await publishGuard(status, "redo");
    if (guard.action === "block") throw new Error(`QUALITY_GATE: ${guard.why}`);
    const done = await callContainer({ workspaceId, action: "video_schedule", ideaId: job.idea.id, updatedAt: ideaState.updatedAt, versionId: status.versionId, sha256: status.output.sha256,
      slot: scheduleAt ?? `${now.slice(0, 10)}T${VIDEO_HOUR}:00`, publishNow: !scheduleAt, redoJobId: job.id, changeSummary: String(output.changeSummary ?? "").slice(0, 240),
      review: { verdict: review.verdict, findings: review.findings }, trace: { operations } });
    usageOutcome = "refação enviada";
    return done;
  } catch (error) {
    usageOutcome = `refação parada: ${String(error?.message ?? error).slice(0, 140)}`;
    throw error;
  } finally {
    await recordVideoUsage({ workspaceId, idea: job.idea, runId: usageRunId, runKind: "refacao", outcome: usageOutcome });
    await rm(jobDir, { recursive: true, force: true });
  }
}

if (mode === "redo") {
  console.log(JSON.stringify({ time: new Date().toISOString(), workspace, ...await redoWorkspace(workspace) }));
} else {
  try { await processOutput("runuser", [...agent, "login", "status"], "", 15000); } catch (error) { throw new Error(`Codex sem login: ${error.message}`); }
  // Sequencial: o worker renderiza um vídeo por vez; uma marca não espera a outra numa fila maior.
  for (const workspaceId of workspace ? [workspace] : workspaces) {
    try {
      console.log(JSON.stringify({ time: new Date().toISOString(), workspace: workspaceId, mode, ...await runWorkspace(workspaceId) }));
    } catch (error) {
      process.exitCode = 1;
      log({ workspace: workspaceId, error: error.message.replace(/([?&]sig=)[^&\s]+/g, "$1[redacted]").slice(0, 800) });
    }
  }
}
