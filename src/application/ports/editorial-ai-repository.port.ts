/** Provedores de IA do MOTOR CRIATIVO (08/12/2026) — configuração, estado e consumo financeiro (migração 0217). */

export type EditorialProviderId = "codex_subscription" | "openai_api" | "claude_server";
export const EDITORIAL_PROVIDER_IDS: readonly EditorialProviderId[] = ["codex_subscription", "openai_api", "claude_server"];

export type EditorialKeyStatus = "missing" | "unverified" | "active" | "invalid" | "no_credit" | "disabled";

/** API direta de imagens (migração 0218): modelos e qualidades aceitos — nada fora da lista roda. */
export const EDITORIAL_IMAGE_MODELS = ["gpt-image-2.6-sunburst", "gpt-image-2.6-flare", "gpt-image-2.5-sunburst", "gpt-image-2.5-flare", "gpt-image-2"] as const;
export type EditorialImageModel = (typeof EDITORIAL_IMAGE_MODELS)[number];
export const EDITORIAL_IMAGE_QUALITIES = ["low", "medium", "high", "xhigh", "max"] as const;
export type EditorialImageQuality = (typeof EDITORIAL_IMAGE_QUALITIES)[number];

export type EditorialAiSettings = {
  apiContingencyEnabled: boolean;
  /** Imagens pela API direta da OpenAI (Codex por chave ou Claude raciocinando) — desligada por padrão. */
  apiImagesEnabled: boolean;
  imageModel: EditorialImageModel;
  imageQuality: EditorialImageQuality;
  providerPriority: EditorialProviderId[];
  /**
   * Limites financeiros (US$). runUsd/dayUsd/monthUsd = teto da plataforma (soma de todos os provedores); ACESSO HÍBRIDO
   * (10/12/2026, migração 0222): openaiMonthUsd (gasto 'codex' + 'openai_images') e anthropicMonthUsd ('anthropic') por mês.
   */
  limits: { runUsd: number; dayUsd: number; monthUsd: number; openaiMonthUsd: number; anthropicMonthUsd: number };
  key: { status: EditorialKeyStatus; masked?: string; updatedAt?: string; checkedAt?: string; checkMessage?: string };
  /** Estado reportado pelo piloto: provedor e modalidade em uso, cotas e renovação. */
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
  /**
   * ACESSO HÍBRIDO (10/12/2026): gasto pago do mês atual por provedor, com a MESMA conta das janelas do piloto (reserva
   * aberta = estimativa; acertada = custo, ou a estimativa se o custo não veio) — é o que os limites por provedor comparam.
   */
  monthByProvider: { openaiUsd: number; anthropicUsd: number };
};

/** Provedores com limite mensal próprio e os valores de `provider` de editorial_ai_spend que cada um soma. */
export const EDITORIAL_SPEND_PROVIDERS = { openai: ["codex", "openai_images"], anthropic: ["anthropic"] } as const;

export const EDITORIAL_AUTH_EVENT_KINDS = ["alternancia", "retorno", "limite", "saldo", "modelo", "erro"] as const;
export type EditorialAuthEventKind = (typeof EDITORIAL_AUTH_EVENT_KINDS)[number];

/**
 * ALTERNÂNCIAS E BLOQUEIOS (10/12/2026, migração 0222): troca assinatura ↔ API do modo híbrido e bloqueio de chamada paga
 * (limite, saldo insuficiente, modelo indisponível, erro), gravados pelo piloto.
 */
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

/**
 * REGISTRO UNIFICADO DE CONSUMO (migração 0220): uma linha por chamada de IA do motor. Cobrado (dinheiro, só chamadas
 * por uso) e equivalente de API (estimativa informada pelo provedor) nunca se misturam; o que não foi medido é contado
 * à parte ("sem medição"), nunca somado como zero.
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

export interface EditorialAiRepositoryPort {
  getSettings(): Promise<EditorialAiSettings>;
  updateSettings(patch: Partial<Pick<EditorialAiSettings, "apiContingencyEnabled" | "apiImagesEnabled" | "imageModel" | "imageQuality" | "providerPriority" | "limits">>, actor: string): Promise<EditorialAiSettings>;
  setKeyState(state: { status: EditorialKeyStatus; masked?: string | null; checkMessage?: string | null; touchUpdated?: boolean; touchChecked?: boolean }, actor: string): Promise<void>;
  spendSummary(period: { start: Date; end: Date }): Promise<EditorialSpendSummary>;
  usageSummary(period: { start: Date; end: Date; workspaceId?: string }): Promise<EditorialUsageSummary>;
  /** Mais recentes primeiro. */
  listAuthEvents(limit: number): Promise<EditorialAuthEvent[]>;
}
