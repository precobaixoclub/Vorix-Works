// FERRAMENTAS ESSENCIAIS DO PILOTO (07/12/2026) — conferidas ANTES de qualquer produção, sem IA.
//
// Prova PBC-020: o piloto lançado com PATH sem /usr/sbin falhou em "spawn runuser ENOENT" e o e-mail disse "O Codex do
// servidor precisa ser autorizado novamente" — a falha era uma ferramenta ausente, não o login. Na mesma produção a leitura
// das telas reais (OCR) falhou em silêncio. Aqui: o que falta, pelo nome, e a classificação correta da falha de login.

import { execFile } from "node:child_process";
import { ocrAvailable } from "./ocr-check.mjs";

const probe = (program, args, timeout = 15000) => new Promise((resolve) => {
  execFile(program, args, { timeout }, (error, _stdout, stderr) => resolve(error
    ? { ok: false, why: error.code === "ENOENT" ? "não encontrado no PATH" : error.killed ? "tempo esgotado" : String(stderr || error.message).split("\n")[0].slice(0, 120) }
    : { ok: true }));
});

/**
 * Lista do que falta (vazia = tudo presente). `codex` = esta execução vai acionar o Codex (o relay usa o Claude e não
 * precisa do runuser). `run`/`ocr` são injetáveis nos testes.
 */
export async function essentialToolProblems({ codex = true, run = probe, ocr = ocrAvailable } = {}) {
  const problems = [];
  const docker = await run("docker", ["version", "--format", "{{.Server.Version}}"]);
  if (!docker.ok) problems.push(`docker (${docker.why}) — banco, Biblioteca e render isolado`);
  if (!(await ocr())) problems.push("tesseract com o idioma por — leitura das telas reais e do texto da arte");
  if (codex) {
    const runuser = await run("runuser", ["--version"]);
    if (!runuser.ok) problems.push(`runuser (${runuser.why}) — o Codex roda como vorix-codex`);
  }
  return problems;
}

/**
 * A falha do `codex login status` é de AUTENTICAÇÃO? Só quando o processo rodou e respondeu com erro. Falha ao iniciar
 * (ENOENT, EACCES: o erro do spawn traz `code`) ou tempo esgotado não dizem nada sobre o login.
 */
export function codexLoginFailure(error) {
  if (!error) return false;
  if (typeof error.code === "string" || typeof error.errno === "number") return false;
  if (/^Tempo limite/.test(String(error.message ?? ""))) return false;
  return true;
}
