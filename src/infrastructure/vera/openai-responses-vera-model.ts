import type { VeraModelItem, VeraModelPort, VeraModelRequest, VeraModelResponse, VeraModelToolCall } from "../../application/vera/vera-ports.js";

type ResponsesOutputItem = { type: string; id?: string; call_id?: string; name?: string; arguments?: string; role?: string; content?: Array<{ type: string; text?: string }>; [key: string]: unknown };

/**
 * Motor da Vera pela API Responses da OpenAI (chamada HTTP direta, como os demais adaptadores OpenAI da Vorix — sem SDK).
 * - Ferramentas por "function calling" (várias por resposta), raciocínio com esforço por turno, entrada multimodal.
 * - `store: false` (nada fica guardado no provedor) + itens de raciocínio CIFRADOS devolvidos ao modelo entre as chamadas
 *   do mesmo turno, para ele não perder o fio entre uma ferramenta e outra.
 * - `prompt_cache_key` estável por conversa: o prefixo (instruções + ferramentas + histórico) é reaproveitado.
 * O modelo vem da configuração (VERA_MODEL); este adaptador não escolhe nem troca modelo.
 */
export class OpenAiResponsesVeraModel implements VeraModelPort {
  readonly provider = "openai";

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
    const fail = (category: Extract<VeraModelResponse, { ok: false }>["category"], message: string): VeraModelResponse => ({ ok: false, category, message, latencyMs: Date.now() - started, provider: this.provider, model: this.model });
    const apiKey = (await this.options.getApiKey().catch(() => undefined))?.trim();
    if (!apiKey) return fail("not_configured", "chave da OpenAI não configurada para a Vera");
    const body: Record<string, unknown> = {
      model: this.model,
      instructions: request.system,
      input: request.items.flatMap(toInput),
      max_output_tokens: request.maxOutputTokens,
      store: false,
      ...(request.cacheKey ? { prompt_cache_key: request.cacheKey } : {}),
      ...(this.options.reasoning === false ? {} : { reasoning: { effort: request.reasoningEffort }, include: ["reasoning.encrypted_content"] }),
      ...(request.tools?.length ? { tools: request.tools.map((tool) => ({ type: "function", name: tool.name, description: tool.description, parameters: tool.parameters, strict: false })), parallel_tool_calls: true } : {}),
    };
    let response: Response;
    try {
      response = await (this.options.fetchImpl ?? fetch)(`${(this.options.baseUrl ?? "https://api.openai.com/v1").replace(/\/$/, "")}/responses`, {
        method: "POST", headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(request.timeoutMs),
      });
    } catch (error) {
      return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError") ? fail("timeout", "tempo esgotado na OpenAI") : fail("provider_unavailable", "falha de conexão com a OpenAI");
    }
    const payload = await response.json().catch(() => undefined) as { output?: ResponsesOutputItem[]; usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number }; output_tokens_details?: { reasoning_tokens?: number } }; model?: string; status?: string; incomplete_details?: { reason?: string }; error?: { message?: string } } | undefined;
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

function toInput(item: VeraModelItem): unknown[] {
  switch (item.role) {
    case "developer":
      return [{ role: "developer", content: [{ type: "input_text", text: item.text }] }];
    case "user":
      return [{ role: "user", content: item.content.map((part) => (part.type === "text" ? { type: "input_text", text: part.text } : { type: "input_image", image_url: `data:${part.mimeType};base64,${part.dataBase64}` })) }];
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
