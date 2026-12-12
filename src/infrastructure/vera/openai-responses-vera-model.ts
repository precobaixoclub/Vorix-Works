import type { VeraModelItem, VeraModelPort, VeraModelRequest, VeraModelResponse, VeraModelToolCall } from "../../application/vera/vera-ports.js";

type ResponsesOutputItem = { type: string; id?: string; call_id?: string; name?: string; arguments?: string; role?: string; content?: Array<{ type: string; text?: string }>; [key: string]: unknown };

/**
 * Motor da Vera pela API Responses da OpenAI (chamada HTTP direta, como os demais adaptadores OpenAI da Vorix — sem SDK).
 * - Ferramentas por "function calling" (várias por resposta), raciocínio com esforço por turno, entrada multimodal.
 * - `store: false` (nada fica guardado no provedor) + itens de raciocínio CIFRADOS devolvidos ao modelo entre as chamadas
 *   do mesmo turno, para ele não perder o fio entre uma ferramenta e outra.
 * - `prompt_cache_key` estável por conversa: o prefixo (instruções + ferramentas + histórico) é reaproveitado.
 * O modelo vem da configuração (VERA_MODEL); este adaptador não escolhe nem troca modelo.
 *
 * Cache (12/12/2026, medido nas 7 primeiras interações reais e conferido na documentação da OpenAI):
 * - A partir do GPT-6.2, o campo `instructions` vai para DEPOIS da entrada, fora do cache, e é cobrado cheio em toda
 *   chamada (eram os 1.742 tokens perdidos em cada chamada). As instruções vão agora como a PRIMEIRA mensagem de
 *   sistema da entrada, com ponto de cache explícito.
 * - Mudar `reasoning.effort` no topo reescreve as instruções ocultas e zera o cache; o topo fica fixo
 *   (`stableReasoningEffort`) e a variação por interação vai num item `configuration_update` no meio da conversa.
 * - No modo implícito o único ponto entre interações era o fim das ferramentas: o histórico recebe pontos explícitos
 *   (`prompt_cache_breakpoint`) no fim de cada turno anterior.
 * - Se a OpenAI recusar esse formato (400), repete UMA vez no formato anterior e passa a usá-lo neste processo — a Vera
 *   nunca para por causa da otimização; a resposta sai marcada `layout: "legado"` (aparece no registro de consumo).
 */
export class OpenAiResponsesVeraModel implements VeraModelPort {
  readonly provider = "openai";
  /** Formato com cache recusado pela OpenAI neste processo: segue no formato anterior até reiniciar. */
  private cacheLayoutRejected = false;

  constructor(private readonly options: {
    model: string;
    getApiKey: () => Promise<string | undefined>;
    baseUrl?: string;
    fetchImpl?: typeof fetch;
    /** Desliga o envio de parâmetros de raciocínio para modelos que não os aceitam. */
    reasoning?: boolean;
  }) {}

  get model() { return this.options.model; }

  isConfigured(): boolean { return Boolean(this.options.model); }

  async respond(request: VeraModelRequest): Promise<VeraModelResponse> {
    const started = Date.now();
    const apiKey = (await this.options.getApiKey().catch(() => undefined))?.trim();
    if (!apiKey) return { ok: false, category: "not_configured", message: "chave da OpenAI não configurada para a Vera", latencyMs: Date.now() - started, provider: this.provider, model: this.model };
    if (!this.cacheLayoutRejected) {
      const first = await this.send(apiKey, buildBody(this.model, request, "cache", this.options.reasoning !== false), request.timeoutMs, started);
      if (first.ok || !isLayoutRejection(first)) return first.ok ? { ...first, layout: "cache" } : first;
      this.cacheLayoutRejected = true;
      console.warn(`[vera] OpenAI recusou o formato com cache (${first.message}); seguindo no formato anterior neste processo.`);
    }
    const legacy = await this.send(apiKey, buildBody(this.model, request, "legado", this.options.reasoning !== false), request.timeoutMs, started);
    return legacy.ok ? { ...legacy, layout: "legado" } : legacy;
  }

  private async send(apiKey: string, body: Record<string, unknown>, timeoutMs: number, started: number): Promise<VeraModelResponse> {
    const fail = (category: Extract<VeraModelResponse, { ok: false }>["category"], message: string): VeraModelResponse => ({ ok: false, category, message, latencyMs: Date.now() - started, provider: this.provider, model: this.model });
    let response: Response;
    try {
      response = await (this.options.fetchImpl ?? fetch)(`${(this.options.baseUrl ?? "https://api.openai.com/v1").replace(/\/$/, "")}/responses`, {
        method: "POST", headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError") ? fail("timeout", "tempo esgotado na OpenAI") : fail("provider_unavailable", "falha de conexão com a OpenAI");
    }
    const payload = await response.json().catch(() => undefined) as { output?: ResponsesOutputItem[]; usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number }; output_tokens_details?: { reasoning_tokens?: number } }; model?: string; status?: string; incomplete_details?: { reason?: string }; error?: { message?: string } } | undefined;
    if (!response.ok) {
      const message = payload?.error?.message?.slice(0, 300) ?? `HTTP ${response.status}`;
      if (response.status === 401 || response.status === 403) return fail("authentication_failed", message);
      if (response.status === 429) return fail("rate_limited", message);
      if (response.status === 400 || response.status === 404 || response.status === 422) return fail("invalid_request", message);
      return fail("provider_unavailable", message);
    }
    const output = payload?.output ?? [];
    const toolCalls: VeraModelToolCall[] = output.filter((item) => item.type === "function_call").map((item) => {
      let parsed: Record<string, unknown> = {};
      try { parsed = JSON.parse(item.arguments ?? "{}") as Record<string, unknown>; } catch { parsed = {}; }
      return { id: String(item.call_id ?? item.id), name: String(item.name), arguments: parsed, rawArguments: item.arguments ?? "" };
    });
    const text = output.filter((item) => item.type === "message").flatMap((item) => item.content ?? []).filter((part) => part.type === "output_text").map((part) => part.text ?? "").join("").trim();
    if (!toolCalls.length && !text && payload?.status === "incomplete") return fail("invalid_request", `resposta incompleta (${payload.incomplete_details?.reason ?? "motivo desconhecido"})`);
    return {
      ok: true,
      ...(text ? { text } : {}),
      toolCalls,
      usage: {
        inputTokens: payload?.usage?.input_tokens ?? 0,
        cachedInputTokens: payload?.usage?.input_tokens_details?.cached_tokens ?? 0,
        ...(payload?.usage?.input_tokens_details?.cache_write_tokens !== undefined ? { cacheWriteTokens: payload.usage.input_tokens_details.cache_write_tokens } : {}),
        outputTokens: payload?.usage?.output_tokens ?? 0,
        ...(payload?.usage?.output_tokens_details?.reasoning_tokens !== undefined ? { reasoningTokens: payload.usage.output_tokens_details.reasoning_tokens } : {}),
      },
      model: payload?.model ?? this.model,
      provider: this.provider,
      latencyMs: Date.now() - started,
      providerItems: output,
    };
  }
}

const BREAKPOINT = { mode: "explicit" } as const;

/** Monta o corpo do pedido: "cache" (instruções na entrada, pontos de cache, esforço por item) ou "legado" (como antes). */
export function buildBody(model: string, request: VeraModelRequest, layout: "cache" | "legado", reasoning: boolean): Record<string, unknown> {
  const cache = layout === "cache";
  const items = cache ? request.items : request.items.filter((item) => item.role !== "effort");
  const effectiveEffort = [...request.items].reverse().find((item): item is Extract<VeraModelItem, { role: "effort" }> => item.role === "effort")?.effort ?? request.reasoningEffort;
  const topEffort = cache ? request.stableReasoningEffort ?? request.reasoningEffort : effectiveEffort;
  const input = [
    ...(cache ? [{ role: "developer", content: [{ type: "input_text", text: request.system, prompt_cache_breakpoint: BREAKPOINT }] }] : []),
    ...items.flatMap((item) => toInput(item, cache, reasoning)),
  ];
  return {
    model,
    ...(cache ? {} : { instructions: request.system }),
    input,
    max_output_tokens: request.maxOutputTokens,
    store: false,
    ...(request.cacheKey ? { prompt_cache_key: request.cacheKey } : {}),
    ...(reasoning ? { reasoning: { effort: topEffort }, include: ["reasoning.encrypted_content"] } : {}),
    ...(request.tools?.length ? { tools: request.tools.map((tool) => ({ type: "function", name: tool.name, description: tool.description, parameters: tool.parameters, strict: false })), parallel_tool_calls: true } : {}),
  };
}

/** Recusa do FORMATO (campo novo não aceito), não do conteúdo: só aí vale repetir no formato anterior. */
function isLayoutRejection(response: Extract<VeraModelResponse, { ok: false }>): boolean {
  return response.category === "invalid_request" && /prompt_cache|breakpoint|configuration_update/i.test(response.message);
}

function toInput(item: VeraModelItem, cache = false, reasoning = true): unknown[] {
  switch (item.role) {
    case "developer":
      return [{ role: "developer", content: [{ type: "input_text", text: item.text, ...(cache && item.cacheBreakpoint ? { prompt_cache_breakpoint: BREAKPOINT } : {}) }] }];
    case "effort":
      return cache && reasoning ? [{ type: "configuration_update", reasoning: { effort: item.effort } }] : [];
    case "user":
      return [{ role: "user", content: item.content.map((part) => (part.type === "text" ? { type: "input_text", text: part.text, ...(cache && part.cacheBreakpoint ? { prompt_cache_breakpoint: BREAKPOINT } : {}) } : { type: "input_image", image_url: `data:${part.mimeType};base64,${part.dataBase64}` })) }];
    case "assistant":
      if (item.providerItems?.length) return item.providerItems;
      return [
        ...(item.text ? [{ role: "assistant", content: [{ type: "output_text", text: item.text }] }] : []),
        ...(item.toolCalls ?? []).map((call) => ({ type: "function_call", call_id: call.id, name: call.name, arguments: call.rawArguments ?? JSON.stringify(call.arguments) })),
      ];
    case "tool":
      return [{ type: "function_call_output", call_id: item.callId, output: item.output }];
  }
}
