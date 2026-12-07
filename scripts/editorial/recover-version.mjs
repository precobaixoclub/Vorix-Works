/**
 * RECUPERAÇÃO DE VERSÃO JÁ PRODUZIDA — sem nenhuma chamada de IA (07/12/2026, RAA-036).
 *
 *   node recover-version.mjs list <workspaceId> <ideaId>
 *   node recover-version.mjs swap <workspaceId> <publicationId> <chave da versão> "<motivo>"
 *
 * `swap`: carrega a versão guardada (version-store.mjs), confere de novo só o determinístico — integridade da imagem,
 * veredito do Quality Gate preso ao SHA-256, revisão aprovada sem defeito grave, idade, leitura OCR do texto aprovado — e
 * pede ao backend (swap_version) que ela substitua a publicação que aguarda aprovação. A aprovação humana continua: a
 * nova versão vai ao WhatsApp; o pedido antigo expira como "mudou fora do WhatsApp" (não é reprovação do cliente).
 * Rodar com a trava do piloto: flock /run/vorix-editorial.lock.
 */
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ocrLines } from "./ocr-check.mjs";
import { ocrTextGaps } from "./design-studio.mjs";
import { listVersions, loadVersion } from "./version-store.mjs";

const base = process.env.VORIX_VERSION_BASE ?? "/var/lib/vorix-codex/design-versions";
const container = process.env.VORIX_API_CONTAINER ?? "zuno-zuno-api-1";

export async function callBackend(request, { run = dockerExec } = {}) {
  const code = await readFile(new URL("codex-social-backend.mjs", import.meta.url), "utf8");
  const output = await run(`const request = ${JSON.stringify(request)};\n${code}`);
  return JSON.parse(output.trim().split("\n").at(-1));
}

function dockerExec(body) {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", ["exec", "-i", container, "node", "--input-type=module"], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    const timer = setTimeout(() => child.kill("SIGKILL"), 180000);
    child.on("error", reject);
    child.on("close", (status) => { clearTimeout(timer); status === 0 ? resolve(stdout) : reject(new Error(stderr.trim().slice(-600) || `backend saiu com ${status}`)); });
    child.stdin.end(body);
  });
}

/** Verificações determinísticas da versão (sem IA). Devolve { meta, image, checks, problems }. */
export async function verifyVersion({ key, versionBase = base, ocr = ocrLines }) {
  const started = Date.now();
  const { meta, image, problems } = await loadVersion({ base: versionBase, key });
  const checks = [];
  if (!problems.length) {
    checks.push(`integridade: SHA-256 ${meta.imageSha256.slice(0, 16)} confere com a imagem aprovada pelo Quality Gate`);
    checks.push(`revisão por critérios: ${meta.review.verdict} · média ${meta.review.mean} · arte ${meta.review.art?.mean ?? "?"} · sem defeito grave`);
    const dir = await mkdtemp(join(tmpdir(), "vorix-versao-"));
    try {
      const file = join(dir, "arte.jpg");
      await writeFile(file, image);
      const lines = await ocr(file).catch(() => undefined);
      if (!lines) problems.push("leitura OCR indisponível — o texto da versão não pôde ser conferido");
      else {
        const gaps = meta.copy ? ocrTextGaps(meta.copy, lines.join(" ")) : [];
        if (gaps.length) problems.push(`texto aprovado ausente na arte: ${gaps.map((gap) => `${gap.field}: ${gap.missing.join(", ")}`).join("; ")}`);
        else checks.push("OCR: texto aprovado lido na arte");
      }
    } finally { await rm(dir, { recursive: true, force: true }); }
  }
  checks.push(`verificações determinísticas em ${Date.now() - started} ms`);
  return { meta, image, checks, problems };
}

async function main([command, workspaceId, target, key, reason]) {
  if (command === "list" && workspaceId && target) return listVersions({ base, workspaceId, ideaId: target });
  if (command !== "swap" || !workspaceId || !target || !key || !reason || reason.trim().length < 10) {
    throw new Error("uso: list <workspaceId> <ideaId> | swap <workspaceId> <publicationId> <chave> \"<motivo (10+ caracteres)>\"");
  }
  const verified = await verifyVersion({ key });
  if (verified.problems.length) throw new Error(`versão não recuperável: ${verified.problems.join(" | ")}`);
  const { meta, image, checks } = verified;
  const result = await callBackend({ workspaceId, action: "swap_version", publicationId: target, ideaId: meta.ideaId, image: image.toString("base64"),
    approvals: [{ screen: 1, approved: true, imageSha256: meta.imageSha256, failures: meta.gate.failures ?? [] }],
    recovery: { round: meta.round, strategy: meta.strategy, reason, review: { mean: meta.review.mean, art: meta.review.art?.mean }, checks } });
  return { ...result, version: key, checks };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).then((result) => console.log(JSON.stringify(result, null, 1)), (error) => { console.error(error.message); process.exitCode = 1; });
}
