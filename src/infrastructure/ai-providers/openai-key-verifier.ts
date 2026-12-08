import type { EditorialKeyCheck } from "../../application/platform-admin/editorial-ai-admin.usecases.js";

/**
 * Confere a chave da OpenAI SEM consumir crédito: lista os modelos (GET /v1/models). 200 = ativa; 401 = inválida;
 * 429 de saldo = sem crédito. A chave só vai no cabeçalho desta chamada — nunca em log nem na mensagem devolvida.
 * Também confere se os modelos do motor estão disponíveis para a chave (nada é trocado em silêncio).
 */
export const EDITORIAL_REQUIRED_MODELS = ["gpt-6.2-astra", "gpt-6.2-sol"];

export async function verifyOpenAiKey(apiKey: string, fetchImpl: typeof fetch = fetch): Promise<EditorialKeyCheck> {
  let response: Response;
  try {
    response = await fetchImpl("https://api.openai.com/v1/models", { headers: { authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(15000) });
  } catch {
    return { status: "unverified", message: "OpenAI indisponível na conferência (rede). A chave foi guardada; confira de novo depois." };
  }
  const body = await response.json().catch(() => undefined) as { data?: Array<{ id?: string }>; error?: { code?: string; type?: string } } | undefined;
  if (response.status === 401) return { status: "invalid", message: "A OpenAI recusou a chave (401): inválida ou revogada." };
  if (response.status === 429 && /insufficient_quota|credit_balance_exhausted|spend_limit/.test(`${body?.error?.code ?? ""} ${body?.error?.type ?? ""}`)) return { status: "no_credit", message: "Chave válida, mas sem crédito ou com limite de gasto atingido." };
  if (!response.ok) return { status: "unverified", message: `A OpenAI respondeu ${response.status}; confira de novo depois.` };
  const ids = new Set((body?.data ?? []).map((item) => item.id));
  const missing = EDITORIAL_REQUIRED_MODELS.filter((model) => !ids.has(model));
  return missing.length
    ? { status: "active", message: `Chave ativa, mas sem acesso a: ${missing.join(", ")} — o motor não troca de modelo em silêncio; essas etapas ficam indisponíveis pela API.` }
    : { status: "active", message: `Chave ativa; modelos do motor disponíveis (${EDITORIAL_REQUIRED_MODELS.join(", ")}). Saldo e custo efetivo só no painel da OpenAI.` };
}
