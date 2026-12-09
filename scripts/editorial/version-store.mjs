/**
 * VERSÕES PRONTAS PARA RECUPERAR (07/12/2026, RAA-036). Cada versão que passou no Quality Gate E na revisão por critérios
 * fica guardada exatamente como seria publicada: a imagem final (bytes exatos), o veredito do Gate (preso ao SHA-256),
 * a revisão, o texto aprovado e o código do designer. Antes só a versão USADA era guardada (só o código) — usar uma
 * versão já produzida e revisada exigia uma refação com nova sessão do designer.
 *
 * Recuperar = carregar + conferir de novo SÓ o que é determinístico (integridade, SHA do Gate, revisão aprovada, idade,
 * leitura do texto) — nenhuma chamada criativa. A troca na publicação é do backend (swap_version), que mantém a aprovação
 * humana, o histórico e as travas contra duplicidade e contra peça reprovada.
 */
import { createHash } from "node:crypto";
import { cp, lstat, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const KEY_PART = /^[\w.-]{1,80}$/;
const MAX_PER_IDEA = 6;
/** A variedade e o contexto da revisão valem para a mesma semana editorial — versão mais velha não se recupera. */
export const MAX_VERSION_AGE_MS = 3 * 24 * 3600 * 1000;

const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");
const safePart = (value) => String(value ?? "").replace(/[^\w.-]+/g, "-").slice(0, 80);

/** Chave da versão: <workspace>/<pauta>/<sha16 da imagem final> — só caracteres seguros (vira caminho no disco). */
export function versionKey({ workspaceId, ideaId, imageSha256 }) {
  const parts = [workspaceId, ideaId, String(imageSha256 ?? "").slice(0, 16)].map(safePart);
  if (parts.some((part) => !KEY_PART.test(part) || part === "." || part === "..")) throw new Error("chave da versão inválida");
  return parts.join("/");
}

const keyDir = (base, key) => {
  const parts = String(key ?? "").split("/");
  if (parts.length !== 3 || parts.some((part) => !KEY_PART.test(part) || part === "." || part === "..")) throw new Error("chave da versão inválida");
  return join(base, ...parts);
};

/** Resumo da revisão que a recuperação precisa (sem o texto bruto do modelo). */
function reviewSummary(review) {
  if (!review) return null;
  const diagnosis = (review.diagnosis ?? []).slice(0, 12).map((item) => ({ element: String(item?.element ?? "").slice(0, 120), problem: String(item?.problem ?? "").slice(0, 300), severity: item?.severity, cause: item?.cause }));
  return { verdict: review.verdict, mean: review.mean ?? null, scores: review.scores ?? {}, art: review.art ? { mean: review.art.mean ?? null, scores: review.art.scores ?? {} } : null,
    ...(review.consumer ? { consumer: { mean: review.consumer.mean ?? null, scores: review.consumer.scores ?? {} } } : {}),
    diagnosis, objective: (review.objective ?? []).length };
}

/**
 * Guarda uma versão aprovada (Gate + revisão). Recusa o que não poderia ser publicado. Devolve { key, dir, imageSha256 }.
 * `version`: { round, image (base64 da arte final), preview?, gate, sceneReview }.
 */
export async function saveVersion({ base, workspaceId, ideaId, runId, strategy, copy, version, sourceDir }) {
  const image = Buffer.from(String(version?.image ?? ""), "base64");
  if (!image.length) throw new Error("versão sem imagem");
  const imageSha256 = sha256(image);
  if (version.gate?.approved !== true || version.gate?.imageSha256 !== imageSha256) throw new Error("versão sem aprovação do Quality Gate para esta imagem");
  if (version.sceneReview?.verdict !== "approve") throw new Error("versão sem revisão aprovada");
  const key = versionKey({ workspaceId, ideaId, imageSha256 });
  const dir = keyDir(base, key);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "arte.jpg"), image);
  if (version.preview) await writeFile(join(dir, "previa.jpg"), Buffer.from(version.preview, "base64")).catch(() => undefined);
  let code = false;
  if (sourceDir) code = await cp(sourceDir, join(dir, "fonte"), { recursive: true }).then(() => true, () => false);
  const meta = { version: 1, workspaceId, ideaId, runId: runId ?? null, round: version.round, strategy: strategy ?? null, imageSha256, savedAt: new Date().toISOString(),
    gate: { approved: true, imageSha256, failures: (version.gate.failures ?? []).map((item) => ({ code: item.code })) },
    review: reviewSummary(version.sceneReview), copy: copy ?? null, code };
  await writeFile(join(dir, "versao.json"), JSON.stringify(meta, null, 1));
  // Poda: as versões mais recentes desta pauta.
  const ideaDir = join(dir, "..");
  const entries = [];
  for (const name of await readdir(ideaDir).catch(() => [])) {
    const info = await lstat(join(ideaDir, name)).catch(() => undefined);
    if (info?.isDirectory()) entries.push({ name, at: info.mtimeMs });
  }
  for (const old of entries.sort((a, b) => b.at - a.at).slice(MAX_PER_IDEA)) await rm(join(ideaDir, old.name), { recursive: true, force: true });
  return { key, dir, imageSha256 };
}

/** Versões guardadas de uma pauta (mais recente primeiro). */
export async function listVersions({ base, workspaceId, ideaId }) {
  const ideaDir = join(base, safePart(workspaceId), safePart(ideaId));
  const found = [];
  for (const name of await readdir(ideaDir).catch(() => [])) {
    const meta = JSON.parse(await readFile(join(ideaDir, name, "versao.json"), "utf8").catch(() => "null"));
    if (meta) found.push({ key: `${safePart(workspaceId)}/${safePart(ideaId)}/${name}`, round: meta.round, runId: meta.runId, savedAt: meta.savedAt, review: meta.review ? { mean: meta.review.mean, art: meta.review.art?.mean ?? null } : null });
  }
  return found.sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
}

/**
 * Carrega e confere de novo o que é determinístico. Devolve { meta, image, problems } — `problems` vazio = recuperável.
 */
export async function loadVersion({ base, key, now = Date.now() }) {
  const dir = keyDir(base, key);
  const meta = JSON.parse(await readFile(join(dir, "versao.json"), "utf8").catch(() => "null"));
  const image = await readFile(join(dir, "arte.jpg")).catch(() => undefined);
  if (!meta || !image) return { meta, image, problems: ["versão não encontrada (arte ou registro ausente)"] };
  return { meta, image, problems: versionProblems(meta, image, { now }) };
}

export function versionProblems(meta, image, { now = Date.now() } = {}) {
  const problems = [];
  const actual = sha256(image);
  if (actual !== meta.imageSha256) problems.push("a imagem guardada mudou depois de aprovada (SHA-256 diferente)");
  if (meta.gate?.approved !== true || meta.gate?.imageSha256 !== actual) problems.push("o veredito do Quality Gate não é desta imagem");
  if (meta.review?.verdict !== "approve") problems.push("a revisão por critérios não aprovou esta versão");
  const graves = (meta.review?.diagnosis ?? []).filter((item) => item.severity === "grave").length + (meta.review?.objective ?? 0);
  if (graves) problems.push(`a revisão apontou ${graves} defeito(s) grave(s)`);
  const age = now - Date.parse(meta.savedAt ?? "");
  if (!Number.isFinite(age) || age > MAX_VERSION_AGE_MS) problems.push("versão antiga demais para recuperar (o contexto da revisão e da variedade mudou)");
  return problems;
}
