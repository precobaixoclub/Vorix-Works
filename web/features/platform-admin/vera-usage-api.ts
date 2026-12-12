import { apiClient } from "@/lib/api-client";

/**
 * CONSUMO DA VERA (12/12/2026, migração 0226). Só a inteligência da Vera — conversa, áudio, imagem e memória —,
 * separada do motor de produção de publicidade. Números e nomes de ferramentas; nenhum conteúdo de conversa.
 * "Equivalente" = tabela oficial de preço; "cobrado" fica nulo quando o provedor não informa por chamada.
 */
export type VeraUsageInteraction = {
  turnId: string;
  at: string;
  userName: string;
  company: string;
  effort: string | null;
  aiCalls: number;
  calls: number;
  inputTokens: number;
  cachedTokens: number;
  cacheWriteTokens: number | null;
  outputTokens: number;
  reasoningTokens: number;
  cacheRate: number | null;
  tools: string[];
  audioSeconds: number;
  images: number;
  modelMs: number;
  responseMs: number | null;
  usd: number;
  chargedUsd: number | null;
  legacyLayout: boolean;
};

export type VeraUsageReport = {
  generatedAt: string;
  timezone: string;
  from: string;
  to: string;
  periods: Record<"today" | "week" | "month", { usd: number; interactions: number }>;
  totals: {
    calls: number;
    interactions: number;
    usd: number;
    chargedUsd: number | null;
    unpricedCalls: number;
    failedCalls: number;
    legacyLayoutCalls: number;
    inputTokens: number;
    cachedTokens: number;
    cacheWriteTokens: number;
    cacheWriteMeasuredCalls: number;
    outputTokens: number;
    reasoningTokens: number;
    cacheRate: number | null;
    avgUsdPerInteraction: number | null;
    avgAiCallsPerInteraction: number | null;
    avgModelMs: number | null;
    avgResponseMs: number | null;
  };
  media: {
    audio: { calls: number; seconds: number; usd: number; received: number };
    images: { calls: number; images: number; usd: number; received: number };
    videos: { received: number };
    documents: { received: number; note: string };
  };
  operations: Array<{ operation: string; label: string; calls: number; usd: number; audioSeconds: number; images: number }>;
  models: Array<{ model: string; calls: number; usd: number; inputTokens: number; cachedTokens: number; outputTokens: number }>;
  users: Array<{ userId: string; name: string; calls: number; interactions: number; usd: number }>;
  companies: Array<{ tenantId: string | null; tenantName: string; workspaceId: string | null; workspaceName: string; calls: number; interactions: number; usd: number }>;
  daily: Array<{ day: string; usd: number; interactions: number; calls: number }>;
  interactions: VeraUsageInteraction[];
  limits: {
    model: string;
    totalUsd: number | null;
    totalSpentUsd: number;
    remainingUsd: number | null;
    dailyUsdPerUser: number;
    dailyUsdPerWorkspace: number;
    dailyUsdPlatform: number;
    platformLast24hUsd: number;
    maxTurnsPerHour: number;
  };
  notes: string[];
};

export type VeraUsageQuery = { from?: string; to?: string; tenantId?: string; workspaceId?: string; userId?: string };

export async function fetchVeraUsage(query?: VeraUsageQuery): Promise<VeraUsageReport> {
  const search = new URLSearchParams(Object.entries(query ?? {}).filter(([, value]) => Boolean(value)) as Array<[string, string]>).toString();
  return (await apiClient.get<{ report: VeraUsageReport }>(`/v1/admin/vera/usage${search ? `?${search}` : ""}`)).report;
}
