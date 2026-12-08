// API DA OPENAI POR CHAVE (08/12/2026): contingência paga da assinatura do Codex. Puro (testado), JavaScript do host.
// - Mesmo motor, mesmos modelos e a mesma ferramenta de imagem do Codex (gpt-image-2) — muda só a autenticação
//   (CODEX_HOME próprio com login por chave). Nada é trocado em silêncio: o modelo sem preço na tabela não roda pago.
// - O Codex informa tokens (entrada, cache, saída, raciocínio) mas NÃO custo nem o consumo da imagem: o custo é CALCULADO
//   pela tabela oficial (developers.openai.com/api/docs/pricing, lida em 08/12/2026) e a imagem é ESTIMADA pelo pior caso
//   da tabela por imagem. O valor efetivamente cobrado só aparece no painel da OpenAI (custos exigem chave Admin).
// - Reserva ANTES de cada chamada paga (pior caso da etapa) e acerto depois: chamadas concorrentes e atraso da
//   contabilização do provedor não furam os limites por execução, dia e mês.

export const PRICE_SOURCE = "developers.openai.com/api/docs/pricing (tabela padrão, até 272K de contexto, lida em 08/12/2026)";
/** USD por 1M de tokens: [entrada, entrada em cache, saída]. A saída do Codex já inclui o raciocínio. */
export const TOKEN_PRICES = {
  "gpt-6.2-astra": [8.0, 0.4, 40.0],
  "gpt-6.2-sol": [2.0, 0.1, 10.0],
  "gpt-6.1-terra": [1.0, 0.05, 5.0],
  "gpt-6-luna": [0.1, 0.01, 0.5],
};
/** gpt-image-2, USD por imagem (tabela do guia de imagem): [baixa, média, alta] × tamanho. */
export const IMAGE_PRICES = { "1024x1024": [0.006, 0.053, 0.211], "1024x1536": [0.005, 0.041, 0.165], "1536x1024": [0.005, 0.041, 0.165] };
export const IMAGE_WORST = 0.211;

/** Custo calculado de uma chamada (tokens do `turn.completed`). `inputTokens` do Codex INCLUI o cache lido. */
export function tokenCost({ model, inputTokens = 0, cachedInputTokens = 0, outputTokens = 0 }) {
  const price = TOKEN_PRICES[model];
  if (!price) return undefined;
  const fresh = Math.max(0, inputTokens - cachedInputTokens);
  return round6((fresh * price[0] + cachedInputTokens * price[1] + outputTokens * price[2]) / 1e6);
}

/** Imagem gerada: o Codex não informa qualidade/tamanho nem o consumo → pior caso da tabela, marcado como estimado. */
export function imageCost({ images = 0, quality, size } = {}) {
  const row = IMAGE_PRICES[size];
  const index = { low: 0, medium: 1, high: 2 }[quality];
  const unit = row && index !== undefined ? row[index] : IMAGE_WORST;
  return { usd: round6(images * unit), basis: row && index !== undefined ? `tabela (${size}, ${quality})` : "estimado pelo pior caso da tabela (o Codex não informa qualidade, tamanho nem consumo da imagem)" };
}

/**
 * Reserva por chamada (pior caso, USD), da etapa: medida nas 9 execuções reais do Codex de 28/11 a 07/12 (máximo por
 * chamada × folga) — Diretor 0,33; imagem forte 0,27 + 1 imagem no pior caso; revisões 0,05; designer = sessão inteira.
 */
// 09/12/2026 (prova CMKV-030): o diretor de arte da peça completa ("diretor-arte-peca-r1") casava com "diretor" e reservava
// 0,60 para um gasto medido de 0,193 — agora vale a etapa MAIS ESPECÍFICA. Ele só roda em correção/refação (a 1ª rodada
// usa a direção do Diretor unificado); 0,35 = 1,8× o medido. O Diretor unificado escreve também full_ad (+~600 tokens de
// saída ≈ US$ 0,03 sobre os 0,30 medidos): 0,60 continua com folga de 1,8×.
export const STEP_RESERVE = { diretor: 0.6, "diretor-nova-tentativa": 0.6, "diretor-replanejamento": 0.6, "diretor-arte-peca": 0.35, "imagem-forte": 0.75, imagem: 0.4, designer: 2.5, default: 0.25 };
export function stepReserve(step) {
  const key = Object.keys(STEP_RESERVE).filter((name) => name !== "default" && String(step ?? "").startsWith(name)).sort((a, b) => b.length - a.length)[0];
  return STEP_RESERVE[key ?? "default"];
}

/**
 * Decisão de reserva (pura): soma o gasto já acertado e as reservas abertas de cada janela + a nova reserva. Passa só se
 * couber em TODAS (execução, dia, mês). Devolve o motivo do bloqueio com os números.
 */
export function reserveDecision({ estimate, used = {}, limits = {} }) {
  for (const window of ["run", "day", "month"]) {
    const limit = Number(limits[window]);
    if (!Number.isFinite(limit)) continue;
    const spent = Number(used[window] ?? 0);
    if (spent + estimate > limit + 1e-9) return { ok: false, window, reason: `limite ${({ run: "da execução", day: "do dia", month: "do mês" })[window]} (US$ ${limit.toFixed(2)}): já usado/reservado US$ ${spent.toFixed(4)} + esta chamada até US$ ${estimate.toFixed(2)}` };
  }
  return { ok: true };
}

/**
 * Erro da OpenAI/Codex por categoria (puro). Ordem importa: falta de saldo/limite de gasto (não adianta tentar de novo)
 * antes do limite temporário; o limite da ASSINATURA ("usage limit") é outro caso (troca para a API, se ligada).
 */
export function classifyOpenAiError(text) {
  const message = String(text ?? "");
  if (/credit_balance_exhausted|insufficient_quota|spend_limit_exceeded|usage_limit_exceeded|billing_hard_limit|exceeded your current quota/i.test(message)) return "saldo";
  if (/\b401\b|invalid[_ ]api[_ ]key|incorrect api key|invalid authentication|unauthorized|not logged in|forced_login_method/i.test(message)) return "autenticacao";
  if (/usage limit|hit your usage|usageLimitExceeded/i.test(message)) return "limite_assinatura";
  if (/\b429\b|rate[_ ]limit|slow_down|too many requests/i.test(message)) return "limite_temporario";
  if (/\b50[023]\b|server_is_overloaded|service_unavailable|overloaded|ECONNRESET|ETIMEDOUT|ENOTFOUND|bad gateway/i.test(message)) return "indisponivel";
  return undefined;
}

/** Mensagem sem a chave (sk-…): nada com cara de chave sai em log, relatório ou resposta. */
export function redactKey(text) {
  return String(text ?? "").replace(/sk-[A-Za-z0-9_-]{8,}/g, "sk-…[oculta]");
}
/** Identificação mascarada (painel): prefixo e os 4 últimos. */
export function maskKey(key) {
  const value = String(key ?? "").trim();
  return value.length < 12 ? "" : `${value.slice(0, 7)}…${value.slice(-4)}`;
}

/**
 * ESCOLHA DO PROVEDOR DA EXECUÇÃO (pura): segue a prioridade configurada e pula o indisponível (cota gravada, chave
 * inativa, contingência desligada, limite financeiro sem folga) — nunca chama provedor sabidamente indisponível.
 * Devolve { provider, authMode, reason } ou { provider: undefined, reason } (pausa).
 */
export function chooseProvider({ priority = ["codex_subscription", "openai_api", "claude_server"], codexBlocked, api = {}, claude = {} }) {
  const skipped = [];
  for (const id of priority) {
    if (id === "codex_subscription") {
      if (!codexBlocked) return { provider: "codex", authMode: "assinatura", reason: "assinatura do Codex disponível", skipped };
      skipped.push(`assinatura do Codex: ${codexBlocked}`);
    } else if (id === "openai_api") {
      const why = !api.contingency ? "contingência pela API desligada" : api.keyStatus !== "active" ? "chave da API não ativa" : api.budgetOk === false ? `sem folga no limite financeiro${api.budgetReason ? ` (${api.budgetReason})` : ""}` : api.blocked ? `API indisponível: ${api.blocked}` : undefined;
      if (!why) return { provider: "codex", authMode: "api", reason: `contingência: ${skipped.join("; ") || "prioridade configurada"}`, skipped };
      skipped.push(`API da OpenAI: ${why}`);
    } else if (id === "claude_server") {
      if (claude.ready && !claude.blocked) return { provider: "claude", authMode: "assinatura", reason: `reserva: ${skipped.join("; ") || "prioridade configurada"}`, skipped };
      skipped.push(`Claude do servidor: ${claude.blocked ?? "indisponível"}`);
    }
  }
  return { provider: undefined, reason: skipped.join("; "), skipped };
}

function round6(value) { return Math.round(value * 1e6) / 1e6; }
