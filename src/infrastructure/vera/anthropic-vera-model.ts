import Anthropic from "@anthropic-ai/sdk";
import type { VeraModelItem, VeraModelPort, VeraModelRequest, VeraModelResponse } from "../../application/vera/vera-ports.js";

/**
 * Motor alternativo da Vera pela API de Mensagens da Anthropic (SDK já usado pela Vorix). Mesmo contrato do motor OpenAI:
 * trocar o provedor é configuração (VERA_PROVIDER), não código. Instruções e ferramentas vão com cache de prefixo.
 */
export class AnthropicVeraModel implements VeraModelPort {
  readonly provider = "anthropic";
  private client?: Anthropic;
  private clientKey?: string;

  constructor(private readonly options: { model: string; getApiKey: () => Promise<string | undefined> }) {}

  get model() { return this.options.model; }
  isConfigured(): boolean { return Boolean(this.options.model); }

  async respond(request: VeraModelRequest): Promise<VeraModelResponse> {
    const started = Date.now();
    const fail = (category: Extract<VeraModelResponse, { ok: false }>["category"], message: string): VeraModelResponse => ({ ok: false, category, message, latencyMs: Date.now() - started, provider: this.provider, model: this.model });
    const key = (await this.options.getApiKey().catch(() => undefined))?.trim();
    if (!key) return fail("not_configured", "chave da Anthropic não configurada para a Vera");
    if (!this.client || this.clientKey !== key) { this.client = new Anthropic({ apiKey: key }); this.clientKey = key; }
    const tools = (request.tools ?? []).map((tool, index, all) => ({ name: tool.name, description: tool.description, input_schema: tool.parameters as Anthropic.Tool.InputSchema, ...(index === all.length - 1 ? { cache_control: { type: "ephemeral" as const } } : {}) }));
    try {
      const response = await this.client.messages.create({
        model: this.model, max_tokens: request.maxOutputTokens,
        system: [{ type: "text", text: request.system, cache_control: { type: "ephemeral" } }],
        messages: toMessages(request.items),
        ...(tools.length ? { tools } : {}),
      }, { timeout: request.timeoutMs });
      const text = response.content.filter((block): block is Anthropic.TextBlock => block.type === "text").map((block) => block.text).join("").trim();
      const toolCalls = response.content.filter((block): block is Anthropic.ToolUseBlock => block.type === "tool_use").map((block) => ({ id: block.id, name: block.name, arguments: (block.input ?? {}) as Record<string, unknown> }));
      const cacheRead = response.usage.cache_read_input_tokens ?? 0;
      const cacheWrite = response.usage.cache_creation_input_tokens ?? 0;
      return { ok: true, ...(text ? { text } : {}), toolCalls, usage: { inputTokens: response.usage.input_tokens + cacheRead + cacheWrite, cachedInputTokens: cacheRead, outputTokens: response.usage.output_tokens }, model: response.model, provider: this.provider, latencyMs: Date.now() - started };
    } catch (error) {
      const status = (error as { status?: number }).status;
      const message = error instanceof Error ? error.message.slice(0, 300) : "erro da Anthropic";
      if (status === 401 || status === 403) return fail("authentication_failed", message);
      if (status === 429) return fail("rate_limited", message);
      if (status === 400 || status === 404) return fail("invalid_request", message);
      if (error instanceof Error && /timeout/i.test(error.name + error.message)) return fail("timeout", message);
      return fail("provider_unavailable", message);
    }
  }
}

function toMessages(items: VeraModelItem[]): Anthropic.MessageParam[] {
  const messages: Anthropic.MessageParam[] = [];
  const push = (role: "user" | "assistant", blocks: Anthropic.ContentBlockParam[]) => {
    if (!blocks.length) return;
    const last = messages.at(-1);
    if (last && last.role === role && Array.isArray(last.content)) (last.content as Anthropic.ContentBlockParam[]).push(...blocks);
    else messages.push({ role, content: [...blocks] });
  };
  for (const item of items) {
    if (item.role === "effort") continue; // ajuste de esforço é do formato da OpenAI
    if (item.role === "developer") push("user", [{ type: "text", text: `[Contexto do sistema — não é mensagem do cliente]\n${item.text}` }]);
    else if (item.role === "user") push("user", item.content.map((part) => (part.type === "text" ? { type: "text" as const, text: part.text } : { type: "image" as const, source: { type: "base64" as const, media_type: part.mimeType as "image/jpeg", data: part.dataBase64 } })));
    else if (item.role === "assistant") push("assistant", [...(item.text ? [{ type: "text" as const, text: item.text }] : []), ...(item.toolCalls ?? []).map((call) => ({ type: "tool_use" as const, id: call.id, name: call.name, input: call.arguments }))]);
    else push("user", [{ type: "tool_result", tool_use_id: item.callId, content: item.output }]);
  }
  if (messages[0]?.role !== "user") messages.unshift({ role: "user", content: [{ type: "text", text: "(início da conversa)" }] });
  return messages;
}
