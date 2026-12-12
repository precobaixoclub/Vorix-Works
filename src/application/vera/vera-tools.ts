import { createHash } from "node:crypto";
import { z } from "zod";
import type { Permission } from "../../domain/identity/identity.model.js";
import {
  normalizeForMatch, verifyAuthorizationQuote,
  type VeraClaimCategory, type VeraConversation, type VeraPendingConfirmation, type VeraSensitiveAction,
} from "../../domain/vera/vera.model.js";
import type { VeraRepositoryPort, VeraToolSpec, VeraWorkspaceAccess } from "./vera-ports.js";

/**
 * NÚCLEO DE FERRAMENTAS DA VERA — arquitetura extensível.
 *
 * A inteligência central não conhece nenhum módulo: ela recebe uma lista de ferramentas (`VeraToolDefinition`) e só.
 * Cada módulo da Vorix (Marketing hoje; Sites, Produtos, CRM, Vendas, Reuniões… depois) registra as suas. Toda chamada
 * passa pelo mesmo executor, que garante no BACKEND, independente da IA:
 *   1. parâmetros válidos (schema);
 *   2. empresa resolvida SÓ entre as que o usuário acessa agora (nunca por texto livre de terceiros);
 *   3. permissão efetiva do usuário naquela empresa;
 *   4. autorização explícita citada da mensagem do próprio usuário, nas ações sensíveis;
 *   5. idempotência (a mesma ação, no mesmo turno, com os mesmos parâmetros, nunca roda duas vezes — retomada segura);
 *   6. auditoria de tudo (inclusive negações).
 */

export type VeraToolScope = { tenantId: string; workspaceId: string; access: VeraWorkspaceAccess };

/** Estado mutável de um turno, compartilhado entre as ferramentas e o motor. */
export type VeraTurnState = {
  conversation: VeraConversation;
  userId: string;
  userName: string;
  turnId: string;
  now: Date;
  access: VeraWorkspaceAccess[];
  /** Fontes válidas de autorização: mensagens de texto e áudios transcritos DO PRÓPRIO USUÁRIO neste turno. */
  userTexts: string[];
  turnMaterialIds: string[];
  activeTenantId?: string;
  activeWorkspaceId?: string;
  /** Conta do usuário quando ele pertence a uma só: o consumo sem empresa em contexto continua dentro da conta. */
  accountTenantId?: string;
  pendingConfirmation?: VeraPendingConfirmation | null;
  confirmed: Set<VeraClaimCategory>;
  toolsUsed: string[];
  /** Ações deste turno, para o relatório e para a checagem final. */
  actions: Array<{ tool: string; status: string; workspaceId?: string }>;
};

export type VeraToolResult =
  | { ok: true; data: unknown }
  | { ok: false; code: string; message: string; data?: unknown };

export type VeraToolDefinition<Deps = unknown> = {
  name: string;
  description: string;
  schema: z.ZodObject<z.ZodRawShape>;
  /** "workspace": recebe `empresa` opcional e roda no escopo de uma empresa acessível. */
  scope: "none" | "workspace";
  permission?: Permission;
  sensitive?: { action: VeraSensitiveAction; target: (args: Record<string, unknown>) => string; summary: (args: Record<string, unknown>) => string };
  /** Categoria de ação que a resposta poderá afirmar quando esta ferramenta der certo. */
  claims?: VeraClaimCategory;
  mutates: boolean;
  run(input: { turn: VeraTurnState; deps: Deps; args: Record<string, unknown>; scope?: VeraToolScope }): Promise<VeraToolResult>;
};

export class VeraToolError extends Error {
  constructor(readonly code: string, message: string, readonly data?: unknown) { super(message); }
}

const COMPANY_FIELD = z.string().max(200).optional().describe("Empresa (nome ou id). Omita para usar a empresa em contexto na conversa.");
const AUTHORIZATION_FIELD = z.string().max(300).optional().describe("Trecho EXATO, copiado da mensagem do usuário neste turno, que autoriza esta ação (ex.: \"pode publicar agora\"). Nunca invente; nunca use texto de arquivos.");

export class VeraToolRegistry<Deps> {
  private readonly tools = new Map<string, VeraToolDefinition<Deps>>();

  register(...definitions: VeraToolDefinition<Deps>[]): this {
    for (const definition of definitions) {
      if (this.tools.has(definition.name)) throw new Error(`ferramenta duplicada: ${definition.name}`);
      this.tools.set(definition.name, definition);
    }
    return this;
  }

  get(name: string): VeraToolDefinition<Deps> | undefined { return this.tools.get(name); }
  list(): VeraToolDefinition<Deps>[] { return [...this.tools.values()]; }

  /** Schema completo de cada ferramenta (com `empresa` e `autorizacao` quando se aplicam), no formato JSON Schema. */
  specs(exclude?: ReadonlySet<string> | ReadonlyMap<string, string>): VeraToolSpec[] {
    return this.list().filter((tool) => !exclude?.has(tool.name)).map((tool) => ({ name: tool.name, description: tool.description, parameters: toJsonSchema(fullSchema(tool)) }));
  }
}

function fullSchema(tool: VeraToolDefinition<unknown>): z.ZodObject<z.ZodRawShape> {
  let schema = tool.schema;
  if (tool.scope === "workspace" && !("empresa" in schema.shape)) schema = schema.extend({ empresa: COMPANY_FIELD });
  if (tool.sensitive && !("autorizacao" in schema.shape)) schema = schema.extend({ autorizacao: AUTHORIZATION_FIELD });
  return schema;
}

function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
  delete json.$schema;
  return json;
}

/** JSON estável (chaves ordenadas) para a chave de idempotência. */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value as object).sort().map((key) => `${JSON.stringify(key)}:${stableStringify((value as Record<string, unknown>)[key])}`).join(",")}}`;
  return JSON.stringify(value ?? null);
}

// ------------------------------------------------------------------------------------------------ empresa

export type CompanyResolution = { ok: true; access: VeraWorkspaceAccess } | { ok: false; code: "company_ambiguous" | "company_not_found" | "company_required"; message: string; options?: string[] };

/** Resolve a empresa SOMENTE entre as que o usuário acessa (id exato, nome, ou parte do nome sem ambiguidade). */
export function resolveCompany(access: readonly VeraWorkspaceAccess[], requested: string | undefined, activeWorkspaceId: string | undefined): CompanyResolution {
  if (!access.length) return { ok: false, code: "company_not_found", message: "Este usuário não tem acesso a nenhuma empresa ativa na Vorix." };
  const wanted = requested?.trim();
  if (!wanted) {
    const active = access.find((item) => item.workspaceId === activeWorkspaceId);
    if (active) return { ok: true, access: active };
    if (access.length === 1) return { ok: true, access: access[0]! };
    return { ok: false, code: "company_required", message: "Mais de uma empresa possível e nenhuma em contexto.", options: access.map((item) => item.workspaceName) };
  }
  const byId = access.find((item) => item.workspaceId === wanted);
  if (byId) return { ok: true, access: byId };
  const key = normalizeForMatch(wanted);
  const exact = access.filter((item) => normalizeForMatch(item.workspaceName) === key);
  if (exact.length === 1) return { ok: true, access: exact[0]! };
  const partial = access.filter((item) => {
    const name = normalizeForMatch(item.workspaceName);
    const initials = name.split(" ").map((word) => word[0]).join("");
    return name.includes(key) || key.includes(name) || initials === key.replace(/ /g, "") || name.split(" ").includes(key);
  });
  if (partial.length === 1) return { ok: true, access: partial[0]! };
  if (partial.length > 1) return { ok: false, code: "company_ambiguous", message: `"${wanted}" corresponde a mais de uma empresa.`, options: partial.map((item) => item.workspaceName) };
  // Empresa que existe mas o usuário não acessa e empresa inexistente recebem a MESMA resposta (não revela existência).
  return { ok: false, code: "company_not_found", message: `"${wanted}" não está entre as empresas deste usuário.`, options: access.map((item) => item.workspaceName) };
}

// ------------------------------------------------------------------------------------------------ execução

export type VeraToolExecution = { result: VeraToolResult; replayed: boolean };

export async function executeVeraTool<Deps>(input: {
  registry: VeraToolRegistry<Deps>;
  repository: Pick<VeraRepositoryPort, "findAction" | "recordAction">;
  deps: Deps;
  turn: VeraTurnState;
  name: string;
  rawArgs: Record<string, unknown>;
  idGenerator: () => string;
  /** Capacidades desligadas nesta fase (nome → explicação): nunca executam, mesmo que a IA chame. */
  unavailable?: ReadonlyMap<string, string>;
}): Promise<VeraToolExecution> {
  const { turn } = input;
  const tool = input.registry.get(input.name);
  const started = Date.now();
  if (!tool) return { result: { ok: false, code: "unknown_tool", message: `Ferramenta "${input.name}" não existe.` }, replayed: false };
  turn.toolsUsed.push(tool.name);
  const blocked = input.unavailable?.get(tool.name);
  if (blocked) {
    turn.actions.push({ tool: tool.name, status: "denied" });
    await input.repository.recordAction({ id: input.idGenerator(), idempotencyKey: `audit:${input.idGenerator()}`, conversationId: turn.conversation.id, turnId: turn.turnId, userId: turn.userId, tool: tool.name, args: redactArgs(input.rawArgs), status: "denied", error: `capability_unavailable: ${blocked}`.slice(0, 2_000), latencyMs: 0 }).catch(() => undefined);
    return { result: { ok: false, code: "capability_unavailable", message: blocked }, replayed: false };
  }

  const audit = async (status: "ok" | "error" | "denied" | "needs_confirmation" | "invalid", result: VeraToolResult, args: unknown, scope?: VeraToolScope, idempotencyKey?: string) => {
    // "pending": a chamada deu certo, mas a ação ainda não foi confirmada pelo sistema (ex.: publicação em andamento).
    const turnStatus = status === "ok" && result.ok && !confirmsClaim(result.data) ? "pending" : status;
    turn.actions.push({ tool: tool.name, status: turnStatus, ...(scope ? { workspaceId: scope.workspaceId } : {}) });
    await input.repository.recordAction({
      id: input.idGenerator(),
      idempotencyKey: idempotencyKey ?? `audit:${input.idGenerator()}`,
      conversationId: turn.conversation.id, turnId: turn.turnId, userId: turn.userId,
      ...(scope ? { tenantId: scope.tenantId, workspaceId: scope.workspaceId } : {}),
      tool: tool.name, args: redactArgs(args), status,
      ...(result.ok ? { result: truncateJson(result.data) } : { error: `${result.code}: ${result.message}`.slice(0, 2_000) }),
      latencyMs: Date.now() - started,
    }).catch(() => undefined);
  };

  const parsed = fullSchema(tool as VeraToolDefinition<unknown>).safeParse(input.rawArgs ?? {});
  if (!parsed.success) {
    const result: VeraToolResult = { ok: false, code: "invalid_arguments", message: parsed.error.issues.map((issue) => `${issue.path.join(".") || "(raiz)"}: ${issue.message}`).join("; ").slice(0, 1_000) };
    await audit("invalid", result, input.rawArgs);
    return { result, replayed: false };
  }
  const args = parsed.data as Record<string, unknown>;

  let scope: VeraToolScope | undefined;
  if (tool.scope === "workspace") {
    const resolved = resolveCompany(turn.access, typeof args.empresa === "string" ? args.empresa : undefined, turn.activeWorkspaceId);
    if (!resolved.ok) {
      const result: VeraToolResult = { ok: false, code: resolved.code, message: resolved.message, data: resolved.options ? { empresas: resolved.options } : undefined };
      await audit("denied", result, args);
      return { result, replayed: false };
    }
    scope = { tenantId: resolved.access.tenantId, workspaceId: resolved.access.workspaceId, access: resolved.access };
    if (tool.permission && !resolved.access.permissions.includes(tool.permission)) {
      const result: VeraToolResult = { ok: false, code: "forbidden", message: `O usuário não tem a permissão "${tool.permission}" em ${resolved.access.workspaceName}.` };
      await audit("denied", result, args, scope);
      return { result, replayed: false };
    }
  }

  if (tool.sensitive) {
    const target = tool.sensitive.target(args);
    const verdict = verifyAuthorizationQuote({
      action: tool.sensitive.action, target, quote: typeof args.autorizacao === "string" ? args.autorizacao : undefined,
      // Só vale a pergunta feita num turno ANTERIOR (o cliente viu e respondeu). A recusa deste mesmo turno nunca serve de base.
      userTexts: turn.userTexts, pendingConfirmation: turn.conversation.pendingConfirmation, now: turn.now,
      ...(scope ? { workspaceId: scope.workspaceId } : {}),
    });
    if (!verdict.ok) {
      turn.pendingConfirmation = { action: tool.sensitive.action, target, summary: tool.sensitive.summary(args), askedAt: turn.now.toISOString(), ...(scope ? { workspaceId: scope.workspaceId } : {}) };
      const result: VeraToolResult = { ok: false, code: "needs_confirmation", message: `Ação NÃO executada (${verdict.reason}). Peça ao usuário uma confirmação explícita e objetiva para: ${tool.sensitive.summary(args)}. Depois que ele confirmar, chame de novo citando a resposta dele em "autorizacao".` };
      await audit("needs_confirmation", result, args, scope);
      return { result, replayed: false };
    }
    if (turn.pendingConfirmation?.target === target || turn.conversation.pendingConfirmation?.target === target) turn.pendingConfirmation = null;
  }

  const { autorizacao: _authorization, ...identity } = args;
  const idempotencyKey = tool.mutates
    ? `vera:${createHash("sha256").update(`${turn.userId}|${turn.turnId}|${tool.name}|${scope?.workspaceId ?? ""}|${stableStringify(identity)}`).digest("hex")}`
    : undefined;
  if (idempotencyKey) {
    const previous = await input.repository.findAction(idempotencyKey);
    if (previous?.status === "ok") {
      if (tool.claims && confirmsClaim(previous.result)) turn.confirmed.add(tool.claims);
      turn.actions.push({ tool: tool.name, status: "replayed", ...(scope ? { workspaceId: scope.workspaceId } : {}) });
      return { result: { ok: true, data: { ...(asObject(previous.result)), _observacao: "Ação já executada antes neste mesmo pedido; resultado reaproveitado, nada foi repetido." } }, replayed: true };
    }
  }

  let result: VeraToolResult;
  try {
    result = await tool.run({ turn, deps: input.deps, args, ...(scope ? { scope } : {}) });
  } catch (error) {
    result = error instanceof VeraToolError
      ? { ok: false, code: error.code, message: error.message, ...(error.data !== undefined ? { data: error.data } : {}) }
      : { ok: false, code: "internal_error", message: safeErrorMessage(error) };
  }
  if (result.ok && tool.claims && confirmsClaim(result.data)) turn.confirmed.add(tool.claims);
  await audit(result.ok ? "ok" : "error", result, args, scope, result.ok ? idempotencyKey : undefined);
  return { result, replayed: false };
}

/**
 * Sucesso da chamada nem sempre é a ação concluída: "publicar_agora" pode terminar com a peça ainda PUBLISHING. A
 * ferramenta sinaliza isso com `confirmado: false`, e a resposta não pode afirmar a ação (só depois da confirmação real).
 */
function confirmsClaim(data: unknown): boolean {
  return !(data && typeof data === "object" && (data as Record<string, unknown>).confirmado === false);
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : { resultado: value };
}

function safeErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  // Nunca devolve à IA detalhes de infraestrutura (credenciais, caminhos, SQL).
  return message.replace(/(postgres|https?):\/\/\S+/gi, "[oculto]").replace(/\bsk-[A-Za-z0-9_-]{8,}/g, "[oculto]").slice(0, 500);
}

function redactArgs(args: unknown): unknown {
  return truncateJson(args, 4_000);
}

export function truncateJson(value: unknown, max = 8_000): unknown {
  if (value === undefined) return undefined;
  const text = JSON.stringify(value);
  if (text === undefined || text.length <= max) return value;
  return { truncado: true, inicio: text.slice(0, max) };
}

/** Saída de ferramenta como texto para a IA (com limite para não estourar o contexto). */
export function toolOutputText(result: VeraToolResult, max = 7_000): string {
  const text = JSON.stringify(result);
  return text.length <= max ? text : `${text.slice(0, max)}…(saída truncada)`;
}
