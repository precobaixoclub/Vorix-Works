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
  limits: { runUsd: number; dayUsd: number; monthUsd: number };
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
};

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
