// PROVA OPERACIONAL (06/12/2026, só homologação): envia ao WhatsApp, SÓ PARA APROVAÇÃO, a arte que o motor guardou com
// VORIX_APPROVAL_ONLY=hold — exatamente o pedido que o motor faria ao backend (mesma ação "validate" + approvalOnly +
// experimental, com o registro criativo que a trava verifyApprovedArt confere). Nada é reprocessado.
// Uso (na pasta do motor de homologação): node prova-enviar-aprovacao.mjs <saida>/<pauta>/envio-pendente.json
import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const [file] = process.argv.slice(2);
if (!file) throw new Error("Uso: node prova-enviar-aprovacao.mjs <envio-pendente.json>");
const request = JSON.parse(await readFile(file, "utf8"));
if (request.action !== "validate" || request.approvalOnly !== true || request.experimental !== true) throw new Error("Pedido guardado inválido: só envio experimental somente para aprovação");
const backend = await readFile(new URL("codex-social-backend.mjs", import.meta.url), "utf8");
const body = `const request = ${JSON.stringify(request)};\n${backend}`;
const output = await new Promise((resolve, reject) => {
  const child = spawn("docker", ["exec", "-i", "zuno-zuno-api-1", "node", "--input-type=module"], { stdio: ["pipe", "pipe", "pipe"] });
  const out = [], err = [];
  child.stdout.on("data", (b) => out.push(b));
  child.stderr.on("data", (b) => err.push(b));
  child.once("close", (code) => code === 0 ? resolve(Buffer.concat(out).toString("utf8").trim()) : reject(new Error(Buffer.concat(err).toString("utf8").trim().slice(-600) || `código ${code}`)));
  child.stdin.end(body);
});
const result = JSON.parse(output.split("\n").at(-1));
await writeFile(join(dirname(file), "aprovacao.json"), JSON.stringify(result, null, 1));
console.log(JSON.stringify(result));
