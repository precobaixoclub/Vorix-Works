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
 *   VERA_OPENAI_API_KEY / VERA_ANTHROPIC_API_KEY (padrão: a chave oficial da Vorix no cofre — editorial:openai-api)
 *   VERA_PRODUCTION_WORKSPACES=<ids>|*      (pedidos de produção sob demanda; vazio = nenhum)
 *   VERA_PRODUCTION_VIDEO=true                (vídeo sob demanda; padrão DESLIGADO — investigação do motor de vídeo)
 *   VERA_MAX_PRODUCTION_PER_DAY=6, VERA_MAX_TURNS_PER_HOUR=40, VERA_MATERIAL_RETENTION_DAYS=90
 *
 * HOMOLOGAÇÃO (12/12/2026):
 *   VERA_MODE=homologation|validation|operation (validation = registros reais, ainda sem produção/aprovação/publicação/agenda; padrão homologation: sem produção, publicação, agenda, aprovação nem perfil
 *                                             da marca; ideias e materiais criados nascem fora da seleção dos motores)
 *   VERA_ALLOWED_PHONES=5511999999999[,...]  (só esses telefones falam com a Vera; OBRIGATÓRIO em homologação)
 *   VERA_ALLOWED_USERS=<userId>[,...]        (opcional: só esses usuários veem o vínculo no painel e podem vincular)
 * LIMITES ACUMULADOS (custo equivalente pela tabela oficial; não mexem nos orçamentos dos motores criativos):
 *   VERA_DAILY_USD_PER_USER=5, VERA_DAILY_USD_PER_WORKSPACE=5, VERA_DAILY_USD_PLATFORM=10, VERA_TOTAL_USD=<teto acumulado>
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
  /** Vídeo sob demanda (padrão false: pausado durante a investigação do motor de vídeo). */
  productionVideo: boolean;
  maxProductionPerDay: number;
  mode: "homologation" | "validation" | "operation";
  /** Telefones (só dígitos, com DDI) atendidos. Vazio = qualquer telefone vinculado (só fora da homologação). */
  allowedPhones: string[];
  /** Usuários liberados (ids). Vazio = qualquer usuário (respeitando a lista de telefones). */
  allowedUsers: string[];
  dailyUsdPerUser: number;
  dailyUsdPerWorkspace: number;
  dailyUsdPlatform: number;
  /** Teto acumulado de toda a Vera (desde o primeiro registro de consumo). Ausente = sem teto acumulado. */
  totalUsd?: number;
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
    // Chave só explícita da Vera; sem ela vale a chave OFICIAL do cofre (a mesma validada e com limites no painel).
    ...(env.VERA_OPENAI_API_KEY?.trim() ? { openaiApiKey: env.VERA_OPENAI_API_KEY.trim() } : {}),
    ...(env.VERA_ANTHROPIC_API_KEY?.trim() ? { anthropicApiKey: env.VERA_ANTHROPIC_API_KEY.trim() } : {}),
    ...(env.OPENAI_API_BASE_URL?.trim() ? { openaiBaseUrl: env.OPENAI_API_BASE_URL.trim() } : {}),
    productionWorkspaces: production.includes("*") ? "all" : production,
    productionVideo: env.VERA_PRODUCTION_VIDEO?.trim() === "true",
    maxProductionPerDay: positive(env.VERA_MAX_PRODUCTION_PER_DAY, 6),
    mode: env.VERA_MODE?.trim() === "operation" ? "operation" : env.VERA_MODE?.trim() === "validation" ? "validation" : "homologation",
    allowedPhones: list(env.VERA_ALLOWED_PHONES).map((phone) => phone.replace(/\D/g, "")).filter((phone) => phone.length >= 10),
    allowedUsers: list(env.VERA_ALLOWED_USERS),
    dailyUsdPerUser: positive(env.VERA_DAILY_USD_PER_USER, 5),
    dailyUsdPerWorkspace: positive(env.VERA_DAILY_USD_PER_WORKSPACE, 5),
    dailyUsdPlatform: positive(env.VERA_DAILY_USD_PLATFORM, 10),
    ...(positive(env.VERA_TOTAL_USD, 0) > 0 ? { totalUsd: positive(env.VERA_TOTAL_USD, 0) } : {}),
    maxTurnsPerHour: positive(env.VERA_MAX_TURNS_PER_HOUR, 40),
    materialRetentionDays: positive(env.VERA_MATERIAL_RETENTION_DAYS, 90),
    tickIntervalMs: positive(env.VERA_TICK_INTERVAL_MS, 3_000),
  };
}

/** A Vera só atende quando ligada, com o número central definido e, em homologação, com a lista de telefones permitidos. */
export function isVeraActive(config: VeraRuntimeConfig | undefined): config is VeraRuntimeConfig {
  return Boolean(config?.enabled && config.connectionIds.length && (config.mode === "operation" || config.allowedPhones.length));
}
