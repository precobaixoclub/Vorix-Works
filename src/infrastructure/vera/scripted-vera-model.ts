import type { VeraModelPort, VeraModelRequest, VeraModelResponse, VeraModelToolCall } from "../../application/vera/vera-ports.js";

export type ScriptedStep =
  | { text: string }
  | { tools: Array<{ name: string; arguments: Record<string, unknown> }>; text?: string }
  | { fail: Extract<VeraModelResponse, { ok: false }>["category"] };

/**
 * Motor ROTEIRIZADO, só para testes estruturais: devolve passos pré-definidos (ou calculados a partir da requisição).
 * Prova que o encanamento (ferramentas, permissões, memória, idempotência, envio) funciona — NÃO prova a inteligência
 * do modelo real, que precisa de avaliação conversacional com o provedor de verdade.
 */
export class ScriptedVeraModel implements VeraModelPort {
  readonly provider = "scripted";
  readonly model = "scripted-test";
  readonly requests: VeraModelRequest[] = [];
  private counter = 0;

  constructor(private readonly script: (request: VeraModelRequest, index: number) => ScriptedStep) {}

  isConfigured() { return true; }

  async respond(request: VeraModelRequest): Promise<VeraModelResponse> {
    this.requests.push(structuredClone(request));
    const step = this.script(request, this.requests.length - 1);
    if ("fail" in step) return { ok: false, category: step.fail, message: `falha simulada (${step.fail})`, latencyMs: 1, provider: this.provider, model: this.model };
    const toolCalls: VeraModelToolCall[] = "tools" in step ? step.tools.map((tool) => ({ id: `call_${++this.counter}`, name: tool.name, arguments: tool.arguments })) : [];
    return { ok: true, ...(step.text ? { text: step.text } : {}), toolCalls, usage: { inputTokens: 1_000, cachedInputTokens: 400, outputTokens: 120 }, model: this.model, provider: this.provider, latencyMs: 1 };
  }
}
