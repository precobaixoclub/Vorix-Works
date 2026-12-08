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
  limits: { runUsd: number; dayUsd: number; monthUsd: number };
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
};

export interface EditorialAiRepositoryPort {
  getSettings(): Promise<EditorialAiSettings>;
  updateSettings(patch: Partial<Pick<EditorialAiSettings, "apiContingencyEnabled" | "apiImagesEnabled" | "imageModel" | "imageQuality" | "providerPriority" | "limits">>, actor: string): Promise<EditorialAiSettings>;
  setKeyState(state: { status: EditorialKeyStatus; masked?: string | null; checkMessage?: string | null; touchUpdated?: boolean; touchChecked?: boolean }, actor: string): Promise<void>;
  spendSummary(period: { start: Date; end: Date }): Promise<EditorialSpendSummary>;
}
