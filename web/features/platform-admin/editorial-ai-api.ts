import { apiClient } from "@/lib/api-client";

/** Provedores do MOTOR CRIATIVO (08/12/2026). A chave nunca volta do backend — só a máscara e o estado. */
export type EditorialProviderId = "codex_subscription" | "openai_api" | "claude_server";
export type EditorialKeyStatus = "missing" | "unverified" | "active" | "invalid" | "no_credit" | "disabled";

export const EDITORIAL_IMAGE_MODELS = ["gpt-image-2.6-sunburst", "gpt-image-2.6-flare", "gpt-image-2.5-sunburst", "gpt-image-2.5-flare", "gpt-image-2"] as const;
export type EditorialImageModel = (typeof EDITORIAL_IMAGE_MODELS)[number];
export const EDITORIAL_IMAGE_QUALITIES = ["low", "medium", "high", "xhigh", "max"] as const;
export type EditorialImageQuality = (typeof EDITORIAL_IMAGE_QUALITIES)[number];

export type EditorialAiSettings = {
  apiContingencyEnabled: boolean;
  apiImagesEnabled: boolean;
  imageModel: EditorialImageModel;
  imageQuality: EditorialImageQuality;
  providerPriority: EditorialProviderId[];
  /** Teto da plataforma (execução, dia, mês) + limite mensal por provedor (acesso híbrido, 10/12/2026, migração 0222). */
  limits: { runUsd: number; dayUsd: number; monthUsd: number; openaiMonthUsd: number; anthropicMonthUsd: number };
  key: { status: EditorialKeyStatus; masked?: string; updatedAt?: string; checkedAt?: string; checkMessage?: string };
  runtime: Record<string, unknown>;
  updatedAt?: string;
  updatedBy?: string;
};

export type EditorialSpendGroup = { key: string; calls: number; costUsd: number; reservedUsd: number; estimated: number };
export type EditorialSpendSummary = {
  periodStart: string;
  periodEnd: string;
  totals: { calls: number; settledUsd: number; openReservedUsd: number; estimatedCalls: number; experimentalUsd: number };
  byWorkspace: EditorialSpendGroup[];
  byFormat: EditorialSpendGroup[];
  byModel: EditorialSpendGroup[];
  byStep: EditorialSpendGroup[];
  byOutcome: EditorialSpendGroup[];
  byAuthMode: EditorialSpendGroup[];
  today: { settledUsd: number; openReservedUsd: number };
  month: { settledUsd: number; openReservedUsd: number };
  /** Gasto pago do mês por provedor, com a conta dos limites (reserva aberta = estimativa; acertada = custo). */
  monthByProvider: { openaiUsd: number; anthropicUsd: number };
};

/** ALTERNÂNCIAS E BLOQUEIOS (10/12/2026, migração 0222): assinatura ↔ API do modo híbrido e chamadas pagas bloqueadas. */
export type EditorialAuthEventKind = "alternancia" | "retorno" | "limite" | "saldo" | "modelo" | "erro";
export type EditorialAuthEvent = {
  id: string;
  workspaceId?: string;
  workspaceName?: string;
  runId?: string;
  provider: "anthropic" | "openai";
  kind: EditorialAuthEventKind;
  fromRoute?: string;
  toRoute?: string;
  reason: string;
  createdAt: string;
};

export async function fetchEditorialAuthEvents(): Promise<EditorialAuthEvent[]> {
  return (await apiClient.get<{ events: EditorialAuthEvent[] }>("/v1/admin/editorial-ai/auth-events")).events;
}

/**
 * Registro unificado de consumo (migração 0220): uma linha por chamada de IA do motor. Cobrado (dinheiro, chamadas por
 * uso) e equivalente de API nunca se misturam; "sem medição" conta o que não foi medido (nunca somado como zero).
 */
export type EditorialUsageGroup = {
  key: string;
  calls: number;
  chargedUsd: number;
  chargedUnmeasured: number;
  equivalentUsd: number;
  equivalentUnmeasured: number;
  inputTokens: number;
  outputTokens: number;
  tokensUnmeasured: number;
};
export type EditorialUsageRun = {
  runId: string;
  parentRunId?: string;
  workspace: string;
  idea?: string;
  kind: string;
  outcome?: string;
  engineVersion?: string;
  calls: number;
  chargedUsd: number;
  equivalentUsd: number;
  unmeasured: number;
  startedAt: string;
};
export type EditorialUsageSummary = {
  periodStart: string;
  periodEnd: string;
  workspaceId?: string;
  totals: EditorialUsageGroup & { reusedCalls: number; subscriptionCalls: number; paidCalls: number; durationMs: number; runs: number };
  byWorkspace: EditorialUsageGroup[];
  byRunKind: EditorialUsageGroup[];
  byProvider: EditorialUsageGroup[];
  byModel: EditorialUsageGroup[];
  byStep: EditorialUsageGroup[];
  byOutcome: EditorialUsageGroup[];
  byVersion: EditorialUsageGroup[];
  workspaces: { id: string; name: string }[];
  recentRuns: EditorialUsageRun[];
};

export async function fetchEditorialAiUsage(query?: { periodStart?: string; periodEnd?: string; workspaceId?: string }): Promise<EditorialUsageSummary> {
  const search = new URLSearchParams(Object.entries(query ?? {}).filter(([, value]) => Boolean(value)) as Array<[string, string]>).toString();
  return (await apiClient.get<{ usage: EditorialUsageSummary }>(`/v1/admin/editorial-ai/usage${search ? `?${search}` : ""}`)).usage;
}

export async function fetchEditorialAi(): Promise<EditorialAiSettings> {
  return (await apiClient.get<{ settings: EditorialAiSettings }>("/v1/admin/editorial-ai")).settings;
}
export async function setEditorialOpenAiKey(apiKey: string): Promise<EditorialAiSettings> {
  return (await apiClient.put<{ settings: EditorialAiSettings }>("/v1/admin/editorial-ai/openai-key", { apiKey })).settings;
}
export async function recheckEditorialOpenAiKey(): Promise<EditorialAiSettings> {
  return (await apiClient.post<{ settings: EditorialAiSettings }>("/v1/admin/editorial-ai/openai-key/check", {})).settings;
}
export async function updateEditorialAiSettings(patch: { apiContingencyEnabled?: boolean; apiImagesEnabled?: boolean; imageModel?: EditorialImageModel; imageQuality?: EditorialImageQuality; providerPriority?: EditorialProviderId[]; limits?: Partial<EditorialAiSettings["limits"]> }): Promise<EditorialAiSettings> {
  return (await apiClient.patch<{ settings: EditorialAiSettings }>("/v1/admin/editorial-ai/settings", patch)).settings;
}
export async function fetchEditorialAiSpend(period?: { periodStart?: string; periodEnd?: string }): Promise<EditorialSpendSummary> {
  const query = new URLSearchParams(Object.entries(period ?? {}).filter(([, value]) => Boolean(value)) as Array<[string, string]>).toString();
  return (await apiClient.get<{ spend: EditorialSpendSummary }>(`/v1/admin/editorial-ai/spend${query ? `?${query}` : ""}`)).spend;
}
