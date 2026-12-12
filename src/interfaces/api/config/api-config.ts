import { loadVeraConfig, type VeraRuntimeConfig } from "./vera-config.js";
import { DEFAULT_GPT_IMAGE_FAST_MODEL, DEFAULT_GPT_IMAGE_MODEL, DEFAULT_GPT_IMAGE_QUALITY, isGptImageComplexity, isGptImageQuality, type GptImageComplexity, type GptImageQuality } from "../../../shared/utils/gpt-image-models.js";
import type { PersistenceDriver } from "../../../infrastructure/storage/build-platform-repositories.js";
import type { AuthPrincipal } from "../../../domain/identity/identity.model.js";
import { isModelRegisteredAndActive } from "../../../application/ai-gateway/model-registry.js";
import type { ExecutionEnvironment } from "../../../application/execution/execution-operational-policy.js";
import { PUBLICATION_PROVIDERS, type PublicationProvider } from "../../../domain/publication/publication.model.js";

const DEFAULT_ANTHROPIC_BRIEFING_EXTRACTION_MODEL = "claude-haiku-4-5-20251001";
const DEFAULT_ANTHROPIC_COMMERCIAL_COPILOT_MODEL = "claude-haiku-4-5-20251001";

/**
 * Configuração da camada HTTP — lê variáveis de ambiente uma única vez, com padrões seguros.
 * A partir da Sprint 05, `authMode` passou a existir: `"jwt"` (padrão, autenticação real) exige
 * `JWT_SECRET` e `DATABASE_URL` — Identidade sempre vive em Postgres de verdade, mesmo que
 * `PERSISTENCE_DRIVER=memory` para Workspace/Asset Library/Chat continue disponível para testes
 * rápidos desses domínios. `"noop"` é a válvula de escape explícita para dev/teste (mesmo
 * `NoopAuthAdapter` da Sprint 02/03), nunca o padrão silencioso.
 */
export type ApiConfig = {
  sitePublicBaseDomain?: string;
  /** IP (registro A) ou nome (CNAME) para onde o domínio próprio do cliente deve apontar. */
  siteCustomDomainTarget?: string;
  /** Vorix Commerce, Fase 2: pagamento de teste liberado (QA/homologação) e base pública da API para webhooks de pagamento do lojista. */
  commerce?: { sandboxPaymentsEnabled: boolean; sandboxTenantIds?: string[]; webhookBaseUrl?: string };
  port: number;
  host: string;
  persistenceDriver: PersistenceDriver;
  /** Só obrigatório quando `persistenceDriver === "postgres"` OU `authMode === "jwt"` (Identidade sempre precisa de Postgres). */
  databaseUrl?: string;
  logLevel: string;
  corsOrigin: string | string[];

  /** "jwt" (padrão, produção) | "noop" (dev/teste explícito, ver `NoopAuthAdapter`). */
  authMode: "jwt" | "noop";
  /** Obrigatório quando `authMode === "jwt"`. Nunca tem valor padrão — um segredo previsível anularia a assinatura. */
  jwtSecret?: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  /** Cookies HttpOnly (refresh token) só com `Secure` fora de desenvolvimento local (HTTPS obrigatório em produção). */
  cookieSecure: boolean;
  /**
   * `Domain` do cookie de refresh/CSRF. Sem valor (padrão) = host-only, restrito ao host exato que
   * respondeu ao login. Precisa ser configurado quando API e frontend vivem em subdomínios
   * irmãos (ex.: `api.exemplo.com` emitindo login, `exemplo.com` sendo onde o `proxy.ts` do
   * frontend precisa VER o cookie) — sem isso o cookie nunca chega ao domínio do frontend e o
   * portal de navegação redireciona de volta para /login mesmo após login bem-sucedido.
   */
  cookieDomain?: string;

  /** Usado só quando `authMode === "noop"` — mesmo princípio do `devPrincipal` da Sprint 03, agora com `role`/`sessionId` (RBAC). */
  devPrincipal?: AuthPrincipal;

  /**
   * AI Gateway — Sprint 08 (Fase 19). `enabled=false` (padrão) reproduz o comportamento idêntico
   * à Sprint 07 (Fase 37) — o Briefing nunca sequer monta um `AiRequest`. `briefingExtractionEnabled`
   * só tem efeito quando `enabled` também é `true`. Falta de `anthropicApiKey` com `enabled=true`
   * NUNCA impede o startup (Fase 5: "falhar... na primeira chamada" — a escolhida aqui) — o
   * Gateway simplesmente não tem nenhum provider configurado e toda chamada degrada para o
   * fallback determinístico. Já `anthropicBriefingExtractionModel` inválido (fora do Model
   * Registry) É um erro de configuração — falha no startup (decisão obrigatória 24), nunca em
   * runtime.
   */
  aiGateway: {
    enabled: boolean;
    briefingExtractionEnabled: boolean;
    anthropicApiKey?: string;
    anthropicBriefingExtractionModel: string;
    /** CRM/Comercial, Fase 5 — Copiloto Comercial. Mesmo racional de `briefingExtractionEnabled`/
     * `anthropicBriefingExtractionModel`. */
    commercialCopilotEnabled: boolean;
    anthropicCommercialCopilotModel: string;
  };
  /**
   * SaaS Commercialization, Fase 1 — `BillingProviderPort`. `enabled=false` ou sem
   * `stripeSecretKey` → `SandboxBillingProvider` (determinístico, nunca cobra ninguém de
   * verdade), mesmo padrão de degradação graciosa de `aiGateway` sem `anthropicApiKey`. Cobrança
   * real só liga quando uma conta Stripe própria for configurada.
   */
  billing: {
    enabled: boolean;
    /** Pricing/Capacity Etapa C — seleção central do provider ativo, único lugar que decide isto
     * (nunca vários booleans que poderiam divergir). `"sandbox"` quando `enabled=false`, senão o
     * valor explícito de `BILLING_PROVIDER` — cai em `"stripe"` se ausente (compatível com o
     * comportamento anterior a esta variável existir). */
    provider: "sandbox" | "stripe" | "mercadopago";
    stripeSecretKey?: string;
    stripeWebhookSecret?: string;
    mercadoPagoAccessToken?: string;
    mercadoPagoWebhookSecret?: string;
    /** `notification_url` enviado em cada `preapproval` criada — precisa ser o host da API
     * (`/webhooks/billing/mercadopago`), nunca o host do site. */
    mercadoPagoNotificationUrl?: string;
    /** Base para as URLs de sucesso/cancelamento do Checkout (Fase 2) — nunca uma URL vinda do
     * cliente; sempre `APP_BASE_URL` combinada com um `successPath`/`cancelPath` relativo. */
    appBaseUrl: string;
    /** Trial + Product Analytics — kill switch independente de `PlanVersion.trialDays`: mesmo um
     * plano com `trialDays` configurado nunca inicia trial se isto estiver `false`. */
    trialEnabled: boolean;
    /** Intervalo da varredura de expiração de trial (`expireTrials`) — não precisa ser preciso ao
     * minuto (um trial de dias de duração tolera folga de até um ciclo), então o padrão é 1h. */
    trialExpirationCheckIntervalMs: number;
    /** Créditos de IA avulsos: preço por crédito (centavos), moeda e limites por compra. */
    aiCredits: { unitPriceCents: number; currency: string; minPurchase: number; maxPurchase: number; trialCredits: number };
  };
  /** Provedores de IA de mídia (imagem/vídeo) — Sprint 26. Chave estática só serve de bootstrap;
   * o painel admin (`/admin/ai-providers`) pode substituir em runtime (mesmo padrão de
   * `platformAiSettingsRepository` para Anthropic). */
  mediaProviders: {
    openaiEnabled: boolean;
    openaiApiKey?: string;
    openaiApiBaseUrl?: string;
    openaiImageModel: string;
    /** Modelo rápido (iteração/edição rápida) — `OPENAI_IMAGE_FAST_MODEL`. */
    openaiImageFastModel: string;
    /** Qualidade padrão das gerações do motor — `OPENAI_IMAGE_QUALITY`. */
    openaiImageQuality: GptImageQuality;
    /** `complexity` da família 2.6 — `OPENAI_IMAGE_COMPLEXITY` (vazio = padrão do modelo). */
    openaiImageComplexity?: GptImageComplexity;
    googleEnabled: boolean;
    googleApiKey?: string;
    googleApiBaseUrl?: string;
    googleVeoModel: string;
  };
  /** Módulo Conversas (Fase 1) — `enabled=false` (padrão) é o kill switch global: nenhuma rota
   * `/v1/inbox/*` é registrada. Sem `wuzApiBaseUrl`/`rabbitMqUrl` configurados, o container usa
   * `FakeMessagingProvider`/`InMemoryOutboundMessageQueue` (dev/teste, sem infra externa). */
  inbox: {
    enabled: boolean;
    wuzApiBaseUrl?: string;
    wuzApiAdminToken?: string;
    rabbitMqUrl?: string;
  };
  /** Soluções da plataforma (Core). `killSwitches` (`SOLUTION_KILL_SWITCHES`, lista separada por
   * vírgula) desliga uma solução inteira para TODOS os tenants, inclusive acesso interno — é
   * conceito distinto de entitlement (por tenant, no banco) e de disponibilidade comercial
   * (no código). Opcional no tipo só para configs montadas à mão em teste. */
  /** Vorix Meetings — gates de release do ambiente (o acesso por tenant é o entitlement `meetings`). */
  meetings?: {
    /** MEETINGS_REAL_RECORDING_ENABLED — gravação por bot. Padrão desligado. */
    realRecordingEnabled: boolean;
    /** MEETINGS_MAX_UPLOAD_BYTES — teto do upload manual de gravação (padrão 500 MB). */
    maxUploadBytes: number;
    /** MEETINGS_AI_ANALYSIS_ENABLED — resumo por IA das reuniões (padrão ligado). */
    aiAnalysisEnabled: boolean;
    /** Zoom (importar gravações em nuvem): ZOOM_ENABLED + app OAuth do Zoom Marketplace. */
    zoom: { enabled: boolean; clientId?: string; clientSecret?: string; redirectUri?: string };
  };
  solutions?: {
    killSwitches: readonly string[];
  };
  /** Radar de Sentimento (réplica adaptada do CMDesk). Dois kill switches de processo, ambos
   * desligados por padrão: `enabled` (`RADAR_ENABLED`) registra as rotas `/v1/radar/*`;
   * `aiEnabled` (`RADAR_AI_ENABLED`) libera a análise profunda por IA, que consome crédito do
   * cliente. O ajuste fino por workspace/equipe vive no banco (`radar_settings`,
   * `teams.radar_enabled`). Opcional no tipo só para configs montadas à mão em teste. */
  radar?: {
    enabled: boolean;
    aiEnabled: boolean;
  };
  execution: {
    realExecutionEnabled: boolean;
    realExecutionResearchEnabled: boolean;
    realPlanningEnabled: boolean;
    realCopyEnabled: boolean;
    realVisualEnabled: boolean;
    realDistributionEnabled: boolean;
    environment: ExecutionEnvironment;
    /** Migração "GPT como motor criativo único" (PR 6/9) — mutuamente exclusivas por
     * construção, ver `parseCreativeEngineMode` abaixo. */
    creativeEngineGptEnabled: boolean;
    creativeEngineEditorialExperimentalEnabled: boolean;
    creativeEngineEditorialExperimentalQaAllowlist: readonly { tenantId: string; workspaceId: string }[];
    legacyCreativeEngineEnabled: boolean;
  };
  publication: {
    providerEnvironment: "sandbox" | "production";
    productionEnabled: boolean;
    metaPagesSandboxEnabled: boolean;
    metaAppId?: string;
    metaAppSecret?: string;
    metaRedirectUri?: string;
    metaGraphBaseUrl?: string;
    /** Instagram/Facebook reais (não sandbox) — mesmo app do Meta, redirect_uri e produto (Content Publishing API) próprios. */
    metaInstagramEnabled: boolean;
    metaInstagramRedirectUri?: string;
    metaLoginConfigId?: string;
    tiktokEnabled: boolean;
    tiktokClientKey?: string;
    tiktokClientSecret?: string;
    tiktokRedirectUri?: string;
    tiktokApiBaseUrl?: string;
    tiktokAuthorizeBaseUrl?: string;
    tiktokScopes: readonly string[];
    tiktokPkceEnabled: boolean;
    kwaiEnabled: boolean;
    kwaiAppId?: string;
    kwaiAppSecret?: string;
    kwaiRedirectUri?: string;
    kwaiApiBaseUrl?: string;
    youtubeEnabled: boolean;
    youtubeClientId?: string;
    youtubeClientSecret?: string;
    youtubeRedirectUri?: string;
    youtubeApiBaseUrl?: string;
    youtubeUploadBaseUrl?: string;
    youtubeScopes: readonly string[];
    /** Loop em processo que dispara os agendamentos vencidos. */
    schedulerEnabled: boolean;
    schedulerIntervalMs: number;
    canaryEnabled: boolean;
    canaryProviderIds: readonly PublicationProvider[];
    canaryTenantIds: readonly string[];
    canaryWorkspaceIds: readonly string[];
    webhookSecrets: Partial<Record<"meta_pages_sandbox" | "linkedin_sandbox" | "x_sandbox", string>>;
  };
  /**
   * Social Publishing multiprovider (Vorix Marketing). Chaves GLOBAIS (kill switch) por provider,
   * separadas da homologação e da política por tenant: Meta/TikTok oficiais DESLIGADOS por padrão.
   */
  social: {
    gatewayUrl?: string;
    gatewayToken?: string;
    enabled: boolean;
    metaOfficialGlobalEnabled: boolean;
    tiktokOfficialGlobalEnabled: boolean;
    defaultTimezone: string;
    maintenanceIntervalMs: number;
    healthCheckMaxAgeMs: number;
  };
  /** Módulo Meta Ads Manager (Fase 1) — DELIBERADAMENTE separado de `publication.meta*`: mesmo
   * App do Meta pode reutilizar App ID/Secret, mas o fluxo OAuth pede escopos de anúncios
   * (`ads_management`/`business_management`) numa Configuração de Login própria, para nunca
   * arriscar a tela de consentimento já em produção da publicação de conteúdo. */
  metaAds: {
    enabled: boolean;
    appId?: string;
    appSecret?: string;
    redirectUri?: string;
    loginConfigId?: string;
    /** Fase 2 — sync periódico de campanhas/adsets/ads, mesmo padrão de
     * `publication.schedulerEnabled/schedulerIntervalMs`. */
    syncSchedulerEnabled: boolean;
    syncSchedulerIntervalMs: number;
  };
  /** Módulo Instagram DM Automation (Fase 5) — webhook de Mensageria + automação por palavra-chave.
   * Reaproveita a MESMA credencial/App do Instagram de publicação (`publication.metaAppSecret`,
   * `metaInstagramOAuthService`) — mensageria é o mesmo canal/token, nunca um App separado como o
   * módulo de Ads. `webhookVerifyToken` só serve pro handshake `GET` de assinatura do webhook
   * (`hub.verify_token`); a verificação de CADA evento recebido usa HMAC com `metaAppSecret`. */
  instagramDm: {
    enabled: boolean;
    webhookVerifyToken?: string;
  };
  /** Agenda (réplica adaptada do CMDesk, pedido explícito do usuário) — OAuth POR USUÁRIO
   * (nunca por tenant+workspace como os providers de publicação acima), sem watch/webhook nesta
   * rodada (só o scheduler periódico, ver `calendar.model.ts`). */
  calendar: {
    enabled: boolean;
    clientId?: string;
    clientSecret?: string;
    redirectUri?: string;
    scopes: readonly string[];
    syncSchedulerEnabled: boolean;
    syncSchedulerIntervalMs: number;
  };
  /** Trial + Product Analytics — kill switch de `POST /v1/product-events` e de toda
   * instrumentação server-side (`recordProductEvent`/`recordFirstEvent`). `false` = todo registro
   * é um no-op silencioso, nunca afeta a operação principal que o chama. */
  productAnalytics: {
    enabled: boolean;
  };
  scheduling: {
    occurrenceWindowDays: number;
    maxOccurrencesPerRun: number;
    leaseMs: number;
    maxBatch: number;
    missedGraceMs: number;
    lateThresholdMs: number;
    conflictWindowMinutes: number;
  };
  analytics: {
    maxQueryDays: number;
    defaultTimezone: string;
    exportRetentionDays: number;
  };
  operations: {
    secretManagerProvider: "local" | "production";
    rateLimitDefaultLimit: number;
    rateLimitWindowMs: number;
    circuitBreakerFailureThreshold: number;
    circuitBreakerCooldownMs: number;
    publicationQueueMax: number;
    publicationOutboxPendingMax: number;
    publicationDeadLetterMax: number;
    schedulingLateMsMax: number;
    analyticsDeadLetterMax: number;
  };
  /** Marketing › Criar vídeo com IA — ativação gradual por workspace (VIDEO_ENGINE_WORKSPACES = ids
   * separados por vírgula, ou "*"). Vazio = desligado em todo lugar (rollback = apagar a variável). */
  videoEngine: { enabledWorkspaces: readonly string[]; allWorkspaces: boolean; musicLibraryAvailable: boolean };
  /** Vera — assistente operacional pelo WhatsApp central (desligada por padrão; ver vera-config.ts). */
  vera?: VeraRuntimeConfig;
  /** Movimento por IA (motor híbrido). Desligado e com limite US$ 0 por padrão: nenhuma chamada paga sem configuração explícita. */
  videoMotion: { enabled: boolean; workspaces: readonly string[]; monthlyUsdPerWorkspace: number; maxUsdPerGeneration: number; provider: string; model: string; googleApiKey?: string; runwayApiKey?: string };
  /** Upload de mídia (foto/vídeo) para posts — hospeda num bucket S3-compatível (AWS S3, Cloudflare
   * R2, DigitalOcean Spaces, MinIO) para gerar a URL pública que TikTok/Meta exigem. */
  objectStorage: {
    enabled: boolean;
    driver: "s3" | "local";
    endpoint?: string;
    region: string;
    bucket?: string;
    accessKeyId?: string;
    secretAccessKey?: string;
    localDir?: string;
    publicBaseUrl?: string;
    forcePathStyle: boolean;
    acl?: string;
    maxUploadBytes: number;
  };
  /** Redesign operacional (Conversas) — storage PRIVADO de mídia recebida via WhatsApp, deliberadamente
   * separado de `objectStorage` acima (esse é público, para TikTok/Meta puxarem). Sem
   * `resolvePublicUrl`/ACL pública — só lido de volta pelo proxy autenticado
   * `GET /v1/inbox/media/:messageId`. `enabled: false` (padrão) não impede a Inbox de funcionar,
   * só deixa mensagens de mídia sem o arquivo baixado (ver `downloadInboundMediaAndAttach`). */
  inboxMediaStorage: {
    enabled: boolean;
    driver: "s3" | "local";
    endpoint?: string;
    region: string;
    bucket?: string;
    accessKeyId?: string;
    secretAccessKey?: string;
    localDir?: string;
    forcePathStyle: boolean;
  };
};

const DEFAULT_PORT = 3000;
const DEFAULT_HOST = "0.0.0.0";
const PERSISTENCE_DRIVERS: readonly PersistenceDriver[] = ["memory", "postgres"];
const DEFAULT_ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const DEFAULT_REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;

export function loadApiConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const port = parsePort(env.API_PORT) ?? DEFAULT_PORT;
  const host = env.API_HOST?.trim() || DEFAULT_HOST;
  const databaseUrl = env.DATABASE_URL?.trim() || undefined;
  const logLevel = env.ZUNO_LOG_LEVEL?.trim() || "info";
  const persistenceDriver = parsePersistenceDriver(env.PERSISTENCE_DRIVER);
  const corsOrigin = parseCorsOrigin(env.API_CORS_ORIGIN);

  const authMode = env.AUTH_MODE?.trim() === "noop" ? "noop" : "jwt";
  const jwtSecret = env.JWT_SECRET?.trim() || undefined;
  const accessTokenTtlSeconds = parsePositiveInt(env.ACCESS_TOKEN_TTL_SECONDS) ?? DEFAULT_ACCESS_TOKEN_TTL_SECONDS;
  const refreshTokenTtlSeconds = parsePositiveInt(env.REFRESH_TOKEN_TTL_SECONDS) ?? DEFAULT_REFRESH_TOKEN_TTL_SECONDS;
  const cookieSecure = env.COOKIE_SECURE?.trim() === "true";
  const cookieDomain = env.COOKIE_DOMAIN?.trim() || undefined;

  if (authMode === "jwt") {
    if (!jwtSecret) {
      throw new Error(
        'AUTH_MODE="jwt" (padrão) exige JWT_SECRET configurado (ver .env.example). Use AUTH_MODE=noop só para desenvolvimento/teste local sem autenticação real.',
      );
    }
    if (!databaseUrl) {
      throw new Error(
        'AUTH_MODE="jwt" exige DATABASE_URL configurado — Identidade (usuários/sessões/refresh tokens) sempre vive em Postgres real, independente de PERSISTENCE_DRIVER.',
      );
    }
  }

  const devPrincipal = authMode === "noop" ? parseDevPrincipal(env) : undefined;

  const aiGatewayEnabled = env.AI_GATEWAY_ENABLED?.trim() === "true";
  const aiBriefingExtractionEnabled = aiGatewayEnabled && env.AI_BRIEFING_EXTRACTION_ENABLED?.trim() === "true";
  const anthropicApiKey = env.ANTHROPIC_API_KEY?.trim() || undefined;
  const anthropicBriefingExtractionModel = env.ANTHROPIC_BRIEFING_EXTRACTION_MODEL?.trim() || DEFAULT_ANTHROPIC_BRIEFING_EXTRACTION_MODEL;
  const aiCommercialCopilotEnabled = aiGatewayEnabled && env.AI_COMMERCIAL_COPILOT_ENABLED?.trim() === "true";
  const anthropicCommercialCopilotModel = env.ANTHROPIC_COMMERCIAL_COPILOT_MODEL?.trim() || DEFAULT_ANTHROPIC_COMMERCIAL_COPILOT_MODEL;
  const billingProviderEnabled = env.BILLING_PROVIDER_ENABLED?.trim() === "true";
  const billingProviderSelection = env.BILLING_PROVIDER?.trim();
  const billingProvider: "sandbox" | "stripe" | "mercadopago" = !billingProviderEnabled
    ? "sandbox"
    : billingProviderSelection === "mercadopago" || billingProviderSelection === "sandbox"
      ? billingProviderSelection
      : "stripe";
  const stripeSecretKey = env.STRIPE_SECRET_KEY?.trim() || undefined;
  const stripeWebhookSecret = env.STRIPE_WEBHOOK_SECRET?.trim() || undefined;
  const mercadoPagoAccessToken = env.MERCADOPAGO_ACCESS_TOKEN?.trim() || undefined;
  const mercadoPagoWebhookSecret = env.MERCADOPAGO_WEBHOOK_SECRET?.trim() || undefined;
  const mercadoPagoNotificationUrl = env.MERCADOPAGO_NOTIFICATION_URL?.trim() || undefined;
  const billingAppBaseUrl = env.APP_BASE_URL?.trim() || "http://localhost:3001";
  const trialEnabled = env.TRIAL_ENABLED?.trim() === "true";
  const trialExpirationCheckIntervalMs = parsePositiveInt(env.TRIAL_EXPIRATION_CHECK_INTERVAL_MS) ?? 3_600_000;
  const aiCredits = {
    unitPriceCents: parsePositiveInt(env.AI_CREDIT_UNIT_PRICE_CENTS) ?? 10,
    currency: env.AI_CREDIT_CURRENCY?.trim().toUpperCase() || "BRL",
    minPurchase: parsePositiveInt(env.AI_CREDIT_MIN_PURCHASE) ?? 100,
    maxPurchase: parsePositiveInt(env.AI_CREDIT_MAX_PURCHASE) ?? 100_000,
    trialCredits: parsePositiveInt(env.TRIAL_AI_CREDITS) ?? 100,
  };
  const realExecutionEnabled = env.REAL_EXECUTION_ENABLED?.trim() === "true";
  const realExecutionResearchEnabled = realExecutionEnabled && env.REAL_EXECUTION_RESEARCH_ENABLED?.trim() === "true";
  const realPlanningEnabled = realExecutionEnabled && env.REAL_PLANNING_ENABLED?.trim() === "true";
  const realCopyEnabled = realExecutionEnabled && env.REAL_COPY_ENABLED?.trim() === "true";
  const realVisualEnabled = realExecutionEnabled && env.REAL_VISUAL_ENABLED?.trim() === "true";
  const realDistributionEnabled = realExecutionEnabled && env.REAL_DISTRIBUTION_ENABLED?.trim() === "true";
  const executionEnvironment = parseExecutionEnvironment(env.EXECUTION_ENVIRONMENT ?? env.NODE_ENV);
  // Migração "GPT como motor criativo único" (PR 6/9) — UMA única variável escolhe o motor,
  // tornando "os dois ligados" ou "nenhum ligado" impossível por construção (nunca duas
  // variáveis independentes que poderiam divergir). Default "legacy" enquanto o motor GPT não
  // for validado em produção (ver plano de rollout) — o PR 8 muda só este literal para "gpt".
  const creativeEngineMode = env.CREATIVE_ENGINE?.trim() === "gpt" ? "gpt" : "legacy";
  const creativeEngineGptEnabled = creativeEngineMode === "gpt";
  const creativeEngineEditorialExperimentalEnabled = creativeEngineGptEnabled && env.CREATIVE_ENGINE_EDITORIAL_EXPERIMENTAL_ENABLED?.trim() === "true";
  const creativeEngineEditorialExperimentalQaAllowlist = parseTenantWorkspaceAllowlist(env.CREATIVE_ENGINE_EDITORIAL_QA_ALLOWLIST);
  const legacyCreativeEngineEnabled = creativeEngineMode === "legacy";
  const publicationProviderEnvironment = env.PUBLICATION_PROVIDER_ENVIRONMENT?.trim() === "production" ? "production" : "sandbox";
  const publicationProductionEnabled = env.PUBLICATION_PRODUCTION_ENABLED?.trim() === "true";
  const metaPagesSandboxEnabled = env.META_PAGES_SANDBOX_ENABLED?.trim() === "true";
  const metaAppId = env.META_APP_ID?.trim() || undefined;
  const metaAppSecret = env.META_APP_SECRET?.trim() || undefined;
  const metaRedirectUri = env.META_OAUTH_REDIRECT_URI?.trim() || undefined;
  const metaGraphBaseUrl = env.META_GRAPH_BASE_URL?.trim() || undefined;
  // Módulo Meta Ads Manager — variáveis PRÓPRIAS, nunca reaproveita `META_INSTAGRAM_*` (a
  // Configuração de Login é distinta, ver comentário no tipo `metaAds` acima). App ID/Secret podem
  // ser os mesmos do app de publicação (mesmo App do Meta) OU um app dedicado — decisão de quem
  // configura o ambiente, nunca assumida aqui.
  const metaAdsEnabled = env.META_ADS_ENABLED?.trim() === "true";
  const metaAdsAppId = env.META_ADS_APP_ID?.trim() || undefined;
  const metaAdsAppSecret = env.META_ADS_APP_SECRET?.trim() || undefined;
  const metaAdsRedirectUri = env.META_ADS_OAUTH_REDIRECT_URI?.trim() || undefined;
  const metaAdsLoginConfigId = env.META_ADS_LOGIN_CONFIG_ID?.trim() || undefined;
  // Intervalo bem mais longo que o scheduler de publicação (30s): dados de campanha/insights não
  // precisam de frescor de segundos, e sincronizar com frequência demais gasta rate limit da
  // Marketing API à toa. 15 minutos por padrão.
  const metaAdsSyncSchedulerEnabled = env.META_ADS_SYNC_SCHEDULER_ENABLED?.trim() !== "false";
  const metaAdsSyncSchedulerIntervalMs = parsePositiveInt(env.META_ADS_SYNC_SCHEDULER_INTERVAL_MS) ?? 900_000;
  const metaInstagramEnabled = env.META_INSTAGRAM_ENABLED?.trim() === "true";
  const metaInstagramRedirectUri = env.META_INSTAGRAM_OAUTH_REDIRECT_URI?.trim() || undefined;
  const metaLoginConfigId = env.META_LOGIN_CONFIG_ID?.trim() || undefined;
  const instagramDmEnabled = env.META_INSTAGRAM_DM_ENABLED?.trim() === "true";
  const productAnalyticsEnabled = env.PRODUCT_ANALYTICS_ENABLED?.trim() === "true";
  const instagramDmWebhookVerifyToken = env.META_INSTAGRAM_WEBHOOK_VERIFY_TOKEN?.trim() || undefined;
  // Agenda (réplica adaptada do CMDesk, pedido explícito do usuário) — variáveis PRÓPRIAS
  // (GOOGLE_CALENDAR_*), nunca reaproveita client id/secret de outro provider Google (não há
  // nenhum outro hoje, mas o padrão do projeto é sempre credenciais dedicadas por integração).
  const calendarEnabled = env.GOOGLE_CALENDAR_ENABLED?.trim() === "true";
  const calendarClientId = env.GOOGLE_CALENDAR_CLIENT_ID?.trim() || undefined;
  const calendarClientSecret = env.GOOGLE_CALENDAR_CLIENT_SECRET?.trim() || undefined;
  const calendarRedirectUri = env.GOOGLE_CALENDAR_OAUTH_REDIRECT_URI?.trim() || undefined;
  const calendarScopes = parseCsv(env.GOOGLE_CALENDAR_SCOPES);
  // ~2min (seção 2.3 do relatório do usuário: "confirmado por spot-check: default 120_000ms").
  const calendarSyncSchedulerEnabled = env.GOOGLE_CALENDAR_SYNC_SCHEDULER_ENABLED?.trim() !== "false";
  const calendarSyncSchedulerIntervalMs = parsePositiveInt(env.GOOGLE_CALENDAR_SYNC_SCHEDULER_INTERVAL_MS) ?? 120_000;
  const tiktokEnabled = env.TIKTOK_ENABLED?.trim() === "true";
  const tiktokClientKey = env.TIKTOK_CLIENT_KEY?.trim() || undefined;
  const tiktokClientSecret = env.TIKTOK_CLIENT_SECRET?.trim() || undefined;
  const tiktokRedirectUri = env.TIKTOK_OAUTH_REDIRECT_URI?.trim() || undefined;
  const tiktokApiBaseUrl = env.TIKTOK_API_BASE_URL?.trim() || undefined;
  const tiktokAuthorizeBaseUrl = env.TIKTOK_AUTHORIZE_BASE_URL?.trim() || undefined;
  const tiktokScopes = parseCsv(env.TIKTOK_SCOPES);
  const tiktokPkceEnabled = env.TIKTOK_PKCE_ENABLED?.trim() === "true";
  const kwaiEnabled = env.KWAI_ENABLED?.trim() === "true";
  const kwaiAppId = env.KWAI_APP_ID?.trim() || undefined;
  const kwaiAppSecret = env.KWAI_APP_SECRET?.trim() || undefined;
  const kwaiRedirectUri = env.KWAI_OAUTH_REDIRECT_URI?.trim() || undefined;
  const kwaiApiBaseUrl = env.KWAI_API_BASE_URL?.trim() || undefined;
  const youtubeEnabled = env.YOUTUBE_ENABLED?.trim() === "true";
  const youtubeClientId = env.YOUTUBE_CLIENT_ID?.trim() || undefined;
  const youtubeClientSecret = env.YOUTUBE_CLIENT_SECRET?.trim() || undefined;
  const youtubeRedirectUri = env.YOUTUBE_OAUTH_REDIRECT_URI?.trim() || undefined;
  const youtubeApiBaseUrl = env.YOUTUBE_API_BASE_URL?.trim() || undefined;
  const youtubeUploadBaseUrl = env.YOUTUBE_UPLOAD_BASE_URL?.trim() || undefined;
  const youtubeScopes = parseCsv(env.YOUTUBE_SCOPES);
  const publicationSchedulerEnabled = env.PUBLICATION_SCHEDULER_ENABLED?.trim() !== "false";
  const publicationSchedulerIntervalMs = parsePositiveInt(env.PUBLICATION_SCHEDULER_INTERVAL_MS) ?? 30_000;
  const publicationCanaryEnabled = env.PUBLICATION_CANARY_ENABLED?.trim() === "true";
  const publicationCanaryProviderIds = parsePublicationProviders(env.PUBLICATION_CANARY_PROVIDER_IDS);
  const publicationCanaryTenantIds = parseCsv(env.PUBLICATION_CANARY_TENANT_IDS);
  const publicationCanaryWorkspaceIds = parseCsv(env.PUBLICATION_CANARY_WORKSPACE_IDS);
  const schedulingOccurrenceWindowDays = parsePositiveInt(env.SCHEDULING_OCCURRENCE_WINDOW_DAYS) ?? 30;
  const schedulingMaxOccurrencesPerRun = parsePositiveInt(env.SCHEDULING_MAX_OCCURRENCES_PER_RUN) ?? 200;
  const schedulingLeaseMs = parsePositiveInt(env.SCHEDULING_LEASE_MS) ?? 60_000;
  const schedulingMaxBatch = parsePositiveInt(env.SCHEDULING_MAX_BATCH) ?? 10;
  const schedulingMissedGraceMs = parsePositiveInt(env.SCHEDULING_MISSED_GRACE_MS) ?? 15 * 60_000;
  const schedulingLateThresholdMs = parsePositiveInt(env.SCHEDULING_LATE_THRESHOLD_MS) ?? 15 * 60_000;
  const schedulingConflictWindowMinutes = parsePositiveInt(env.SCHEDULING_CONFLICT_WINDOW_MINUTES) ?? 30;
  const analyticsMaxQueryDays = parsePositiveInt(env.ANALYTICS_MAX_QUERY_DAYS) ?? 370;
  const analyticsDefaultTimezone = env.ANALYTICS_DEFAULT_TIMEZONE?.trim() || "America/Sao_Paulo";
  const analyticsExportRetentionDays = parsePositiveInt(env.ANALYTICS_EXPORT_RETENTION_DAYS) ?? 7;
  const secretManagerProvider = env.SECRET_MANAGER_PROVIDER?.trim() === "production" ? "production" : "local";
  const rateLimitDefaultLimit = parsePositiveInt(env.OPERATIONAL_RATE_LIMIT_DEFAULT) ?? 120;
  const rateLimitWindowMs = parsePositiveInt(env.OPERATIONAL_RATE_LIMIT_WINDOW_MS) ?? 60_000;
  const circuitBreakerFailureThreshold = parsePositiveInt(env.OPERATIONAL_CIRCUIT_FAILURE_THRESHOLD) ?? 2;
  const circuitBreakerCooldownMs = parsePositiveInt(env.OPERATIONAL_CIRCUIT_COOLDOWN_MS) ?? 60_000;
  const publicationQueueMax = parsePositiveInt(env.OPERATIONAL_PUBLICATION_QUEUE_MAX) ?? 500;
  const publicationOutboxPendingMax = parsePositiveInt(env.OPERATIONAL_PUBLICATION_OUTBOX_PENDING_MAX) ?? 500;
  const publicationDeadLetterMax = parsePositiveInt(env.OPERATIONAL_PUBLICATION_DEAD_LETTER_MAX) ?? 25;
  const schedulingLateMsMax = parsePositiveInt(env.OPERATIONAL_SCHEDULING_LATE_MS_MAX) ?? 15 * 60_000;
  const analyticsDeadLetterMax = parsePositiveInt(env.OPERATIONAL_ANALYTICS_DEAD_LETTER_MAX) ?? 25;
  const inboxEnabled = env.CONVERSATIONS_MODULE_ENABLED?.trim() === "true";
  const inboxWuzApiBaseUrl = env.INBOX_WUZAPI_BASE_URL?.trim() || undefined;
  const inboxWuzApiAdminToken = env.INBOX_WUZAPI_ADMIN_TOKEN?.trim() || undefined;
  const inboxRabbitMqUrl = env.INBOX_RABBITMQ_URL?.trim() || undefined;
  const objectStorageEnabled = env.OBJECT_STORAGE_ENABLED?.trim() === "true";
  const objectStorageDriver = env.OBJECT_STORAGE_DRIVER?.trim() === "local" ? "local" : "s3";
  const objectStorageEndpoint = env.OBJECT_STORAGE_ENDPOINT?.trim() || undefined;
  const objectStorageRegion = env.OBJECT_STORAGE_REGION?.trim() || "auto";
  const objectStorageBucket = env.OBJECT_STORAGE_BUCKET?.trim() || undefined;
  const objectStorageAccessKeyId = env.OBJECT_STORAGE_ACCESS_KEY_ID?.trim() || undefined;
  const objectStorageSecretAccessKey = env.OBJECT_STORAGE_SECRET_ACCESS_KEY?.trim() || undefined;
  const objectStorageLocalDir = env.OBJECT_STORAGE_LOCAL_DIR?.trim() || undefined;
  const objectStoragePublicBaseUrl = env.OBJECT_STORAGE_PUBLIC_BASE_URL?.trim() || undefined;
  const inboxMediaStorageEnabled = env.INBOX_MEDIA_STORAGE_ENABLED?.trim() === "true";
  const inboxMediaStorageDriver = env.INBOX_MEDIA_STORAGE_DRIVER?.trim() === "s3" ? "s3" : "local";
  const inboxMediaStorageEndpoint = env.INBOX_MEDIA_STORAGE_ENDPOINT?.trim() || undefined;
  const inboxMediaStorageRegion = env.INBOX_MEDIA_STORAGE_REGION?.trim() || "auto";
  const inboxMediaStorageBucket = env.INBOX_MEDIA_STORAGE_BUCKET?.trim() || undefined;
  const inboxMediaStorageAccessKeyId = env.INBOX_MEDIA_STORAGE_ACCESS_KEY_ID?.trim() || undefined;
  const inboxMediaStorageSecretAccessKey = env.INBOX_MEDIA_STORAGE_SECRET_ACCESS_KEY?.trim() || undefined;
  const inboxMediaStorageLocalDir = env.INBOX_MEDIA_STORAGE_LOCAL_DIR?.trim() || undefined;
  const inboxMediaStorageForcePathStyle = env.INBOX_MEDIA_STORAGE_FORCE_PATH_STYLE?.trim() !== "false";
  const objectStorageForcePathStyle = env.OBJECT_STORAGE_FORCE_PATH_STYLE?.trim() !== "false";
  const objectStorageAcl = env.OBJECT_STORAGE_ACL?.trim() || undefined;
  const objectStorageMaxUploadBytes = parsePositiveInt(env.MEDIA_UPLOAD_MAX_BYTES) ?? 100_000_000;
  const openaiEnabled = env.OPENAI_IMAGE_ENABLED?.trim() === "true";
  const openaiApiKey = env.OPENAI_API_KEY?.trim() || undefined;
  const openaiApiBaseUrl = env.OPENAI_API_BASE_URL?.trim() || undefined;
  // Modelos de imagem: catálogo validado em `shared/utils/gpt-image-models.ts`. Um valor fora do
  // catálogo NÃO derruba a API — a geração falha com mensagem clara, sem trocar de modelo em silêncio.
  const openaiImageModel = env.OPENAI_IMAGE_MODEL?.trim() || DEFAULT_GPT_IMAGE_MODEL;
  const openaiImageFastModel = env.OPENAI_IMAGE_FAST_MODEL?.trim() || DEFAULT_GPT_IMAGE_FAST_MODEL;
  const rawImageQuality = env.OPENAI_IMAGE_QUALITY?.trim();
  const openaiImageQuality: GptImageQuality = isGptImageQuality(rawImageQuality) ? rawImageQuality : DEFAULT_GPT_IMAGE_QUALITY;
  const rawImageComplexity = env.OPENAI_IMAGE_COMPLEXITY?.trim();
  const openaiImageComplexity: GptImageComplexity | undefined = isGptImageComplexity(rawImageComplexity) ? rawImageComplexity : undefined;
  const googleEnabled = env.GOOGLE_VEO_ENABLED?.trim() === "true";
  const googleApiKey = env.GOOGLE_AI_API_KEY?.trim() || undefined;
  const googleApiBaseUrl = env.GOOGLE_AI_API_BASE_URL?.trim() || undefined;
  const googleVeoModel = env.GOOGLE_VEO_MODEL?.trim() || "veo-3";

  if (aiGatewayEnabled && !isModelRegisteredAndActive("anthropic", anthropicBriefingExtractionModel)) {
    throw new Error(
      `AI_GATEWAY_ENABLED="true" mas ANTHROPIC_BRIEFING_EXTRACTION_MODEL="${anthropicBriefingExtractionModel}" não está registrado (ou não está ativo) no Model Registry ` +
        "(src/application/ai-gateway/model-registry.ts). Nunca use um alias implícito como \"latest\" — informe um modelId explícito já registrado.",
    );
  }

  if (aiGatewayEnabled && !isModelRegisteredAndActive("anthropic", anthropicCommercialCopilotModel)) {
    throw new Error(
      `AI_GATEWAY_ENABLED="true" mas ANTHROPIC_COMMERCIAL_COPILOT_MODEL="${anthropicCommercialCopilotModel}" não está registrado (ou não está ativo) no Model Registry ` +
        "(src/application/ai-gateway/model-registry.ts). Nunca use um alias implícito como \"latest\" — informe um modelId explícito já registrado.",
    );
  }

  return {
    port,
    host,
    sitePublicBaseDomain: env.SITE_PUBLIC_BASE_DOMAIN?.trim() || undefined,
    siteCustomDomainTarget: env.SITE_CUSTOM_DOMAIN_TARGET?.trim() || undefined,
    commerce: { sandboxPaymentsEnabled: env.COMMERCE_SANDBOX_PAYMENTS_ENABLED?.trim() === "true", sandboxTenantIds: env.COMMERCE_SANDBOX_TENANTS?.split(",").map((item) => item.trim()).filter(Boolean), webhookBaseUrl: env.COMMERCE_WEBHOOK_BASE_URL?.trim() || undefined },
    persistenceDriver,
    databaseUrl,
    logLevel,
    corsOrigin,
    authMode,
    jwtSecret,
    accessTokenTtlSeconds,
    refreshTokenTtlSeconds,
    cookieSecure,
    cookieDomain,
    devPrincipal,
    aiGateway: {
      enabled: aiGatewayEnabled,
      briefingExtractionEnabled: aiBriefingExtractionEnabled,
      anthropicApiKey,
      anthropicBriefingExtractionModel,
      commercialCopilotEnabled: aiCommercialCopilotEnabled,
      anthropicCommercialCopilotModel,
    },
    billing: {
      enabled: billingProviderEnabled,
      provider: billingProvider,
      stripeSecretKey,
      stripeWebhookSecret,
      mercadoPagoAccessToken,
      mercadoPagoWebhookSecret,
      mercadoPagoNotificationUrl,
      appBaseUrl: billingAppBaseUrl,
      trialEnabled,
      trialExpirationCheckIntervalMs,
      aiCredits,
    },
    mediaProviders: {
      openaiEnabled,
      openaiApiKey,
      openaiApiBaseUrl,
      openaiImageModel,
      openaiImageFastModel,
      openaiImageQuality,
      openaiImageComplexity,
      googleEnabled,
      googleApiKey,
      googleApiBaseUrl,
      googleVeoModel,
    },
    execution: {
      realExecutionEnabled,
      realExecutionResearchEnabled,
      realPlanningEnabled,
      realCopyEnabled,
      realVisualEnabled,
      realDistributionEnabled,
      environment: executionEnvironment,
      creativeEngineGptEnabled,
      creativeEngineEditorialExperimentalEnabled,
      creativeEngineEditorialExperimentalQaAllowlist,
      legacyCreativeEngineEnabled,
    },
    publication: {
      providerEnvironment: publicationProviderEnvironment,
      productionEnabled: publicationProductionEnabled,
      metaPagesSandboxEnabled,
      metaAppId,
      metaAppSecret,
      metaRedirectUri,
      metaGraphBaseUrl,
      metaInstagramEnabled,
      metaInstagramRedirectUri,
      metaLoginConfigId,
      tiktokEnabled,
      tiktokClientKey,
      tiktokClientSecret,
      tiktokRedirectUri,
      tiktokApiBaseUrl,
      tiktokAuthorizeBaseUrl,
      tiktokScopes,
      tiktokPkceEnabled,
      kwaiEnabled,
      kwaiAppId,
      kwaiAppSecret,
      kwaiRedirectUri,
      kwaiApiBaseUrl,
      youtubeEnabled,
      youtubeClientId,
      youtubeClientSecret,
      youtubeRedirectUri,
      youtubeApiBaseUrl,
      youtubeUploadBaseUrl,
      youtubeScopes,
      schedulerEnabled: publicationSchedulerEnabled,
      schedulerIntervalMs: publicationSchedulerIntervalMs,
      canaryEnabled: publicationCanaryEnabled,
      canaryProviderIds: publicationCanaryProviderIds,
      canaryTenantIds: publicationCanaryTenantIds,
      canaryWorkspaceIds: publicationCanaryWorkspaceIds,
      webhookSecrets: {
        meta_pages_sandbox: env.META_PAGES_WEBHOOK_SECRET?.trim() || undefined,
        linkedin_sandbox: env.LINKEDIN_SANDBOX_WEBHOOK_SECRET?.trim() || undefined,
        x_sandbox: env.X_SANDBOX_WEBHOOK_SECRET?.trim() || undefined,
      },
    },
    social: {
      gatewayUrl: env.SOCIAL_GATEWAY_URL?.trim() || undefined,
      gatewayToken: env.SOCIAL_GATEWAY_TOKEN?.trim() || undefined,
      enabled: env.SOCIAL_PUBLISHING_ENABLED?.trim() !== "false",
      // Provider só liga com "true" explícito — nunca por omissão.
      metaOfficialGlobalEnabled: env.META_OFFICIAL_GLOBAL_ENABLED?.trim() === "true",
      tiktokOfficialGlobalEnabled: env.TIKTOK_OFFICIAL_GLOBAL_ENABLED?.trim() === "true",
      defaultTimezone: env.SOCIAL_DEFAULT_TIMEZONE?.trim() || "America/Sao_Paulo",
      maintenanceIntervalMs: parsePositiveInt(env.SOCIAL_MAINTENANCE_INTERVAL_MS) ?? 15 * 60_000,
      healthCheckMaxAgeMs: parsePositiveInt(env.SOCIAL_HEALTH_CHECK_MAX_AGE_MS) ?? 6 * 3_600_000,
    },
    metaAds: {
      enabled: metaAdsEnabled,
      appId: metaAdsAppId,
      appSecret: metaAdsAppSecret,
      redirectUri: metaAdsRedirectUri,
      loginConfigId: metaAdsLoginConfigId,
      syncSchedulerEnabled: metaAdsSyncSchedulerEnabled,
      syncSchedulerIntervalMs: metaAdsSyncSchedulerIntervalMs,
    },
    instagramDm: {
      enabled: instagramDmEnabled,
      webhookVerifyToken: instagramDmWebhookVerifyToken,
    },
    calendar: {
      enabled: calendarEnabled,
      clientId: calendarClientId,
      clientSecret: calendarClientSecret,
      redirectUri: calendarRedirectUri,
      scopes: calendarScopes,
      syncSchedulerEnabled: calendarSyncSchedulerEnabled,
      syncSchedulerIntervalMs: calendarSyncSchedulerIntervalMs,
    },
    productAnalytics: {
      enabled: productAnalyticsEnabled,
    },
    scheduling: {
      occurrenceWindowDays: schedulingOccurrenceWindowDays,
      maxOccurrencesPerRun: schedulingMaxOccurrencesPerRun,
      leaseMs: schedulingLeaseMs,
      maxBatch: schedulingMaxBatch,
      missedGraceMs: schedulingMissedGraceMs,
      lateThresholdMs: schedulingLateThresholdMs,
      conflictWindowMinutes: schedulingConflictWindowMinutes,
    },
    analytics: {
      maxQueryDays: analyticsMaxQueryDays,
      defaultTimezone: analyticsDefaultTimezone,
      exportRetentionDays: analyticsExportRetentionDays,
    },
    operations: {
      secretManagerProvider,
      rateLimitDefaultLimit,
      rateLimitWindowMs,
      circuitBreakerFailureThreshold,
      circuitBreakerCooldownMs,
      publicationQueueMax,
      publicationOutboxPendingMax,
      publicationDeadLetterMax,
      schedulingLateMsMax,
      analyticsDeadLetterMax,
    },
    inbox: {
      enabled: inboxEnabled,
      wuzApiBaseUrl: inboxWuzApiBaseUrl,
      wuzApiAdminToken: inboxWuzApiAdminToken,
      rabbitMqUrl: inboxRabbitMqUrl,
    },
    meetings: {
      realRecordingEnabled: env.MEETINGS_REAL_RECORDING_ENABLED?.trim() === "true",
      maxUploadBytes: parsePositiveInt(env.MEETINGS_MAX_UPLOAD_BYTES) ?? 500 * 1024 * 1024,
      aiAnalysisEnabled: env.MEETINGS_AI_ANALYSIS_ENABLED?.trim() !== "false",
      zoom: {
        enabled: env.ZOOM_ENABLED?.trim() === "true",
        ...(env.ZOOM_CLIENT_ID?.trim() ? { clientId: env.ZOOM_CLIENT_ID.trim() } : {}),
        ...(env.ZOOM_CLIENT_SECRET?.trim() ? { clientSecret: env.ZOOM_CLIENT_SECRET.trim() } : {}),
        ...(env.ZOOM_OAUTH_REDIRECT_URI?.trim() ? { redirectUri: env.ZOOM_OAUTH_REDIRECT_URI.trim() } : {}),
      },
    },
    solutions: {
      killSwitches: (env.SOLUTION_KILL_SWITCHES ?? "").split(",").map((item) => item.trim()).filter(Boolean),
    },
    radar: {
      enabled: env.RADAR_ENABLED?.trim() === "true",
      aiEnabled: env.RADAR_AI_ENABLED?.trim() === "true",
    },
    videoMotion: {
      enabled: env.VIDEO_MOTION_ENABLED?.trim() === "true",
      workspaces: (env.VIDEO_MOTION_WORKSPACES ?? "").split(",").map((id) => id.trim()).filter(Boolean),
      monthlyUsdPerWorkspace: Math.max(0, Number(env.VIDEO_MOTION_MONTHLY_USD ?? "0") || 0),
      maxUsdPerGeneration: Math.max(0, Number(env.VIDEO_MOTION_MAX_USD_PER_CLIP ?? "1") || 0),
      provider: env.VIDEO_MOTION_PROVIDER?.trim() || "google-veo",
      model: env.VIDEO_MOTION_MODEL?.trim() || "veo-3.1-fast-generate-preview",
      ...(env.VIDEO_MOTION_GOOGLE_API_KEY?.trim() ? { googleApiKey: env.VIDEO_MOTION_GOOGLE_API_KEY.trim() } : {}),
      ...(env.VIDEO_MOTION_RUNWAY_API_KEY?.trim() ? { runwayApiKey: env.VIDEO_MOTION_RUNWAY_API_KEY.trim() } : {}),
    },
    vera: loadVeraConfig(env),
    videoEngine: {
      enabledWorkspaces: (env.VIDEO_ENGINE_WORKSPACES ?? "").split(",").map((id) => id.trim()).filter((id) => id && id !== "*"),
      allWorkspaces: (env.VIDEO_ENGINE_WORKSPACES ?? "").split(",").map((id) => id.trim()).includes("*"),
      // A biblioteca de trilhas fica no worker; a API só anuncia se a operação a declarou instalada.
      musicLibraryAvailable: env.VIDEO_MUSIC_LIBRARY_AVAILABLE?.trim() === "true",
    },
    objectStorage: {
      enabled: objectStorageEnabled,
      driver: objectStorageDriver,
      endpoint: objectStorageEndpoint,
      region: objectStorageRegion,
      bucket: objectStorageBucket,
      accessKeyId: objectStorageAccessKeyId,
      secretAccessKey: objectStorageSecretAccessKey,
      localDir: objectStorageLocalDir,
      publicBaseUrl: objectStoragePublicBaseUrl,
      forcePathStyle: objectStorageForcePathStyle,
      acl: objectStorageAcl,
      maxUploadBytes: objectStorageMaxUploadBytes,
    },
    inboxMediaStorage: {
      enabled: inboxMediaStorageEnabled,
      driver: inboxMediaStorageDriver,
      endpoint: inboxMediaStorageEndpoint,
      region: inboxMediaStorageRegion,
      bucket: inboxMediaStorageBucket,
      accessKeyId: inboxMediaStorageAccessKeyId,
      secretAccessKey: inboxMediaStorageSecretAccessKey,
      localDir: inboxMediaStorageLocalDir,
      forcePathStyle: inboxMediaStorageForcePathStyle,
    },
  };
}

function parseDevPrincipal(env: NodeJS.ProcessEnv): AuthPrincipal | undefined {
  const tenantId = env.DEV_PRINCIPAL_TENANT_ID?.trim();
  if (!tenantId) return undefined;
  const role = env.DEV_PRINCIPAL_ROLE?.trim();
  return {
    userId: env.DEV_PRINCIPAL_USER_ID?.trim() || "dev-user",
    tenantId,
    role: (["owner", "admin", "editor", "viewer"] as const).includes(role as never) ? (role as AuthPrincipal["role"]) : "owner",
    sessionId: "dev-session",
    isPlatformAdmin: env.DEV_PRINCIPAL_PLATFORM_ADMIN?.trim() === "true",
  };
}

function parseCorsOrigin(raw: string | undefined): string | string[] {
  const trimmed = raw?.trim();
  if (!trimmed) return "http://localhost:3001";
  const origins = trimmed.split(",").map((origin) => origin.trim()).filter(Boolean);
  return origins.length > 1 ? origins : origins[0];
}

function parsePersistenceDriver(raw: string | undefined): PersistenceDriver {
  const trimmed = raw?.trim();
  if (trimmed && (PERSISTENCE_DRIVERS as readonly string[]).includes(trimmed)) return trimmed as PersistenceDriver;
  return "memory";
}

function parsePort(raw: string | undefined): number | undefined {
  if (!raw?.trim()) return undefined;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 65535) return undefined;
  return parsed;
}

function parsePositiveInt(raw: string | undefined): number | undefined {
  if (!raw?.trim()) return undefined;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) return undefined;
  return parsed;
}

function parseCsv(raw: string | undefined): readonly string[] {
  return raw?.split(",").map((item) => item.trim()).filter(Boolean) ?? [];
}

function parseTenantWorkspaceAllowlist(raw: string | undefined): readonly { tenantId: string; workspaceId: string }[] {
  return parseCsv(raw)
    .map((item) => {
      const [tenantId, workspaceId, extra] = item.split(":").map((part) => part.trim());
      return tenantId && workspaceId && !extra ? { tenantId, workspaceId } : undefined;
    })
    .filter((item): item is { tenantId: string; workspaceId: string } => Boolean(item));
}

/** Ignora silenciosamente ids desconhecidos para não derrubar o boot por typo em variável. */
function parsePublicationProviders(raw: string | undefined): readonly PublicationProvider[] {
  const known = new Set<string>(PUBLICATION_PROVIDERS);
  return parseCsv(raw).filter((item): item is PublicationProvider => known.has(item));
}

function parseExecutionEnvironment(raw: string | undefined): ExecutionEnvironment {
  const value = raw?.trim();
  if (value === "test" || value === "staging" || value === "production") return value;
  return "development";
}
