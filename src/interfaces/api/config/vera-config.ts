/**
 * Configuração da Vera (assistente do WhatsApp central). DESLIGADA por padrão: só atende com VERA_ENABLED=true E pelo menos
 * uma conexão em VERA_CONNECTION_IDS. Provedor e modelo são configuração — trocar de fornecedor não exige código.
 *
 *   VERA_ENABLED=true
 *   VERA_CONNECTION_IDS=<id da MessagingConnection do número central>[,<outro>]
 *   VERA_PROVIDER=openai|anthropic          (padrão openai)
 *   VERA_MODEL=gpt-6.2-astra                (padrão; confirmado na API da Vorix em 08/12/2026)
 *   VERA_VISION_MODEL / VERA_SUMMARY_MODEL  (padrão = VERA_MODEL; nada de modelo econômico implícito)
 *   VERA_TRANSCRIPTION_MODEL=whisper-1
 *   VERA_OPENAI_API_KEY / VERA_ANTHROPIC_API_KEY (padrão: OPENAI_API_KEY / ANTHROPIC_API_KEY, ou o cofre do painel)
 *   VERA_PRODUCTION_WORKSPACES=<ids>|*      (pedidos de produção sob demanda; vazio = nenhum)
 *   VERA_MAX_PRODUCTION_PER_DAY=6, VERA_DAILY_USD_PER_USER=5, VERA_MAX_TURNS_PER_HOUR=40, VERA_MATERIAL_RETENTION_DAYS=90
 */
export type VeraRuntimeConfig = {
  enabled: boolean;
  connectionIds: string[];
  provider: "openai" | "anthropic";
  model: string;
  visionModel: string;
  summaryModel: string;
  transcriptionModel: string;
  openaiApiKey?: string;
  anthropicApiKey?: string;
  openaiBaseUrl?: string;
  productionWorkspaces: "all" | string[];
  maxProductionPerDay: number;
  dailyUsdPerUser: number;
  maxTurnsPerHour: number;
  materialRetentionDays: number;
  tickIntervalMs: number;
};

const list = (value: string | undefined) => (value ?? "").split(",").map((item) => item.trim()).filter(Boolean);
const positive = (value: string | undefined, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export function loadVeraConfig(env: NodeJS.ProcessEnv = process.env): VeraRuntimeConfig {
  const provider = env.VERA_PROVIDER?.trim() === "anthropic" ? "anthropic" : "openai";
  const model = env.VERA_MODEL?.trim() || (provider === "openai" ? "gpt-6.2-astra" : "claude-opus-5-5");
  const production = list(env.VERA_PRODUCTION_WORKSPACES);
  return {
    enabled: env.VERA_ENABLED?.trim() === "true",
    connectionIds: list(env.VERA_CONNECTION_IDS),
    provider,
    model,
    visionModel: env.VERA_VISION_MODEL?.trim() || model,
    summaryModel: env.VERA_SUMMARY_MODEL?.trim() || model,
    transcriptionModel: env.VERA_TRANSCRIPTION_MODEL?.trim() || "whisper-1",
    ...(env.VERA_OPENAI_API_KEY?.trim() || env.OPENAI_API_KEY?.trim() ? { openaiApiKey: env.VERA_OPENAI_API_KEY?.trim() || env.OPENAI_API_KEY?.trim() } : {}),
    ...(env.VERA_ANTHROPIC_API_KEY?.trim() || env.ANTHROPIC_API_KEY?.trim() ? { anthropicApiKey: env.VERA_ANTHROPIC_API_KEY?.trim() || env.ANTHROPIC_API_KEY?.trim() } : {}),
    ...(env.OPENAI_API_BASE_URL?.trim() ? { openaiBaseUrl: env.OPENAI_API_BASE_URL.trim() } : {}),
    productionWorkspaces: production.includes("*") ? "all" : production,
    maxProductionPerDay: positive(env.VERA_MAX_PRODUCTION_PER_DAY, 6),
    dailyUsdPerUser: positive(env.VERA_DAILY_USD_PER_USER, 5),
    maxTurnsPerHour: positive(env.VERA_MAX_TURNS_PER_HOUR, 40),
    materialRetentionDays: positive(env.VERA_MATERIAL_RETENTION_DAYS, 90),
    tickIntervalMs: positive(env.VERA_TICK_INTERVAL_MS, 3_000),
  };
}

/** A Vera só atende quando ligada e com o número central definido. */
export function isVeraActive(config: VeraRuntimeConfig | undefined): config is VeraRuntimeConfig {
  return Boolean(config?.enabled && config.connectionIds.length);
}
