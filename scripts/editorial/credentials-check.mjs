// VALIDAÇÃO DAS CREDENCIAIS DO MOTOR (10/12/2026, acesso híbrido). Roda no host do servidor, como root:
//   node credentials-check.mjs              → só leitura, sem crédito: chave presente e modelos disponíveis pela API
//                                              (Anthropic: GET /v1/models/<id>; OpenAI: pelo backend, GET /v1/models/<id>)
//   node credentials-check.mjs --ao-vivo    → + UMA chamada mínima por modelo do Claude pela rota REAL do motor (chave de
//                                              API, reserva e acerto no livro de gasto, evento registrado) — centavos.
// Nunca imprime chave: só status, modelo, custo e tempo. Nenhuma publicidade é gerada.
import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createServerClaude } from "./ai-relay.mjs";
import { createSpendBook } from "./openai-api-mode.mjs";
import { CLAUDE } from "./claude-ask.mjs";

const CLAUDE_MODELS = (process.env.VORIX_CHECK_CLAUDE_MODELS || "claude-opus-5-5,claude-sonnet-5-5").split(",").filter(Boolean);
const OPENAI_MODELS = (process.env.VORIX_CHECK_OPENAI_MODELS || "gpt-image-2.6-sunburst").split(",").filter(Boolean);
const live = process.argv.includes("--ao-vivo");

function backendCall(request) {
  return new Promise(async (resolve, reject) => {
    const code = await readFile(new URL("codex-social-backend.mjs", import.meta.url), "utf8");
    const child = spawn("docker", ["exec", "-i", "zuno-zuno-api-1", "node", "--input-type=module"], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.on("close", () => { try { resolve(JSON.parse(out.trim().split("\n").at(-1))); } catch (error) { reject(new Error(`backend sem resposta JSON: ${out.slice(-200)}`)); } });
    child.stdin.end(`const request = ${JSON.stringify(request)};\n${code}`);
  });
}

const report = { anthropic: { key: "ausente", models: [] }, openai: null, live: [] };
const key = (await readFile(CLAUDE.apiKey, "utf8").catch(() => "")).trim();
if (key) {
  report.anthropic.key = "presente";
  for (const id of CLAUDE_MODELS) {
    const response = await fetch(`https://api.anthropic.com/v1/models/${encodeURIComponent(id)}`, { headers: { "x-api-key": key, "anthropic-version": "2023-06-01" }, signal: AbortSignal.timeout(15000) }).catch(() => ({ status: 0 }));
    report.anthropic.models.push({ model: id, status: response.status, available: response.status === 200 });
  }
}
report.openai = (await backendCall({ action: "ai_credentials_check", models: OPENAI_MODELS }).catch((error) => ({ error: String(error.message).slice(0, 200) }))).openai ?? null;

if (live && key) {
  const runId = `validacao-credenciais-${Date.now().toString(36)}`;
  const book = createSpendBook({ call: backendCall, runId, workspaceId: null, ideaId: null, format: null, experimental: true, purpose: "validacao" });
  for (const model of CLAUDE_MODELS) {
    const relay = createServerClaude({ env: { ...process.env, VORIX_CLAUDE_ACCESS: "api", VORIX_RELAY_CREATIVE_MODEL: model, VORIX_RELAY_ROUTINE_MODEL: model, VORIX_CLAUDE_LEAN: "on" },
      budget: { maxCalls: 1 }, spend: () => book, events: async (event) => backendCall({ action: "ai_auth_event", runId, ...event }).catch(() => undefined) });
    const started = Date.now();
    try {
      const { output, meta } = await relay.ask({ step: `validacao-${model}`, role: "routine", prompt: "Validação técnica da credencial. Responda com ok = true.", schema: { type: "object", additionalProperties: false, required: ["ok"], properties: { ok: { type: "boolean" } } } });
      report.live.push({ model, requested: model, answered: meta.model, ok: output?.ok === true, route: meta.route, chargedUsd: meta.chargedUsd, ms: Date.now() - started });
    } catch (error) {
      report.live.push({ model, ok: false, error: String(error?.message ?? error).replace(/sk-[A-Za-z0-9_-]{8,}/g, "sk-…").slice(0, 300), ms: Date.now() - started });
    }
  }
  report.spend = book.totals();
}
console.log(JSON.stringify(report, null, 1));
