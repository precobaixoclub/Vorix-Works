/**
 * ACESSO HÍBRIDO DO MOTOR (10/12/2026): assinatura primeiro, chave de API quando a cota da assinatura acaba, volta para a
 * assinatura quando a cota libera. JavaScript puro (host), testado sem rede e sem gasto.
 *
 * Regras:
 * - "subscription": só a assinatura (como sempre foi). Sem cota = a execução pausa com COTA_CLAUDE/COTA_CODEX.
 * - "api": só a chave de API, dentro dos limites financeiros (execução, empresa, provedor e plataforma).
 * - "hybrid": a cota gravada da assinatura decide ANTES da chamada (nada de tentar de novo enquanto está bloqueada); se a
 *   cota acabar NA chamada, a MESMA chamada (mesmo modelo, esforço, contexto, ferramentas e pedido) vai pela chave — a
 *   tentativa pela assinatura falhou sem resposta do modelo, então nada é repetido nem cobrado em dobro.
 * - Nunca troca o modelo: modelo indisponível pela API = a etapa para com o motivo (MODELO_INDISPONIVEL_API).
 * - Saldo insuficiente na API = para (SALDO_INSUFICIENTE), sem recarga e sem nova tentativa.
 * - Erro temporário (sobrecarga, 5xx, rede, tempo) = falha técnica da etapa; não é cota e não troca de rota.
 * Toda troca de rota (alternância, retorno) e todo bloqueio de chamada paga viram um evento com o motivo (painel).
 */
import { readFile, rename, writeFile } from "node:fs/promises";

export const ACCESS_MODES = ["subscription", "api", "hybrid"];
export const accessOf = (value) => (ACCESS_MODES.includes(value) ? value : "subscription");

/** Arquivos da última rota usada (para registrar alternância e retorno uma vez, não a cada chamada). */
export const ROUTE_FILES = { anthropic: "/var/lib/vorix-codex/claude-route.json", openai: "/var/lib/vorix-codex/codex-route.json" };

/**
 * Teto reservado ANTES de cada chamada do Claude pela chave (o acerto usa o custo medido pelo CLI). Referência medida das
 * peças aprovadas (VWX IDEIA-004, 10/12/2026): Diretor US$ 0,3368 e revisão US$ 0,0823 equivalentes — reserva com folga,
 * dentro do limite de US$ 1,00 por execução.
 */
export const CLAUDE_CALL_RESERVE = { creative: 0.6, routine: 0.2 };

/** Rota da chamada pelo modo de acesso e a cota gravada da assinatura (`quota` = mensagem de bloqueio ou undefined). */
export function routeFor({ access, quota, hasKey }) {
  const mode = accessOf(access);
  if (mode === "subscription") return { route: "subscription", reason: "acesso somente assinatura" };
  if (mode === "api") return hasKey ? { route: "api", reason: "acesso somente API" } : { route: "blocked", reason: "acesso somente API sem chave cadastrada" };
  if (!quota) return { route: "subscription", reason: "híbrido: cota da assinatura disponível" };
  return hasKey ? { route: "api", reason: `híbrido: ${quota}` } : { route: "blocked", reason: `híbrido sem chave de API e ${quota}` };
}

/** Evento de transição entre a última rota registrada e a atual (undefined = mesma rota, nada a registrar). */
export function routeTransition(previous, next) {
  if (!next || next === previous || next === "blocked") return undefined;
  if (next === "api" && previous !== "api") return "alternancia";
  if (next === "subscription" && previous === "api") return "retorno";
  return undefined;
}

/**
 * Erro de uma chamada pela CHAVE de API → { kind, code, billed }. `billed` = pode ter havido consumo (resposta parcial,
 * tempo esgotado): o acerto guarda o pior caso reservado. Recusa da API antes de qualquer token (saldo, modelo, chave,
 * limite de taxa) = nada cobrado.
 */
export function classifyApiError(message) {
  const text = String(message ?? "");
  if (/credit balance is too low|insufficient[_ ](?:credit|balance|funds|quota)|billing|payment required|\b402\b|exceeded your current quota/i.test(text)) return { kind: "saldo", code: "SALDO_INSUFICIENTE", billed: false };
  if (/not_found_error|model[^.]{0,60}(?:not found|does not exist|not available|não existe)|invalid model|unknown model|may not exist or you may not have access|model_not_found/i.test(text)) return { kind: "modelo", code: "MODELO_INDISPONIVEL_API", billed: false };
  if (/invalid x-api-key|authentication_error|invalid api key|incorrect api key|\b401\b|permission_error|\b403\b/i.test(text)) return { kind: "erro", code: "CHAVE_API_RECUSADA", billed: false };
  if (/rate.?limit|\b429\b/i.test(text)) return { kind: "erro", code: "LIMITE_TAXA_API", billed: false };
  if (/overloaded|\b529\b|\b50[0-4]\b|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|network|Tempo limite/i.test(text)) return { kind: "erro", code: "ERRO_TEMPORARIO_API", billed: /Tempo limite/i.test(text) };
  return { kind: "erro", code: "ERRO_API", billed: true };
}

/** Mensagem final da etapa por tipo de erro da API (código no início: o tipo de falha do motor lê o código). */
export function apiFailureMessage(classified, { provider = "Anthropic", model, detail }) {
  const tail = String(detail ?? "").replace(/sk-[A-Za-z0-9_-]{8,}/g, "sk-…").slice(0, 200);
  if (classified.kind === "saldo") return `${classified.code}: saldo da API ${provider} insuficiente — nenhuma recarga automática; chamadas pagas paradas (${tail})`;
  if (classified.kind === "modelo") return `${classified.code}: o modelo ${model} não está disponível pela API ${provider} — nenhuma substituição automática por outro modelo (${tail})`;
  return `${classified.code}: ${tail}`;
}

export async function readRoute(file) {
  try { return JSON.parse(await readFile(file, "utf8"))?.route; } catch { return undefined; }
}
export async function writeRoute(file, route, reason, now = Date.now()) {
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify({ route, reason: String(reason ?? "").slice(0, 300), at: new Date(now).toISOString() }), { mode: 0o644 });
  await rename(temp, file);
}
