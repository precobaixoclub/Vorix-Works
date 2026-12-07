// LEITURA ÚNICA (07/12/2026, limites efetivos do designer): gancho PreToolUse do Claude Code na sessão do designer.
// Bloqueia (código 2, motivo no stderr, que o modelo recebe) o Read de um arquivo que ele JÁ leu e que não mudou desde
// então (mesmo caminho, mesmo trecho, mesmos mtime e tamanho). Arquivo alterado (Edit, novo render da prévia) pode ser
// lido de novo. Na prova CMKV-030b a prévia foi relida 3 vezes sem mudança; cada imagem relida pesa em todas as chamadas
// seguintes. Estado por sessão em arquivo temporário (VORIX_READ_STATE ou tmpdir).
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { input += chunk; });
process.stdin.on("end", () => {
  let event;
  try { event = JSON.parse(input); } catch { process.exit(0); }
  if (event?.tool_name !== "Read") process.exit(0);
  const path = String(event.tool_input?.file_path ?? "");
  if (!path || !existsSync(path)) process.exit(0);
  const info = statSync(path);
  const signature = `${info.mtimeMs}:${info.size}`;
  const key = `${path}|${event.tool_input?.offset ?? ""}|${event.tool_input?.limit ?? ""}|${event.tool_input?.pages ?? ""}`;
  const stateFile = process.env.VORIX_READ_STATE || join(tmpdir(), `vorix-leituras-${String(event.session_id ?? "sessao").replace(/[^\w-]/g, "")}.json`);
  let state = {};
  try { state = JSON.parse(readFileSync(stateFile, "utf8")); } catch { state = {}; }
  if (state[key] === signature) {
    process.stderr.write(`Leitura bloqueada: você já leu ${path} e ele não mudou desde então. Use o que já leu (ele pode ser lido de novo depois de mudar, ex.: a prévia após um novo render).`);
    process.exit(2);
  }
  state[key] = signature;
  writeFileSync(stateFile, JSON.stringify(state));
  process.exit(0);
});
