import type { AccessResolver } from "../../../application/identity/access-resolver.js";
import type { AccessAuditLogPort } from "../../../application/ports/access-audit-log.port.js";
import type {CapacityMutationRepositoryPort} from "../../../application/ports/capacity-mutation-repository.port.js";
import type { CheckoutIntentRepositoryPort } from "../../../application/ports/checkout-intent-repository.port.js";
import type { SolutionEntitlementRepositoryPort } from "../../../application/ports/solution-entitlement-repository.port.js";
import { createHmac, randomBytes } from "node:crypto";
/** Modelo das leituras de texto por visão do motor criativo (ver `visionTextBrain`). */
export const VISION_TEXT_MODEL_ID = "gpt-4.1";
import { configureObjectUrlSigning, deriveObjectUrlSigningKey, signForExternalPublication } from "../../../shared/utils/object-url-signing.js";
import type { PublicObjectRepositoryPort } from "../../../application/ports/public-object-repository.port.js";
import { join } from "node:path";
import type pg from "pg";
import type { AiGatewayPort } from "../../../application/ports/ai-gateway.port.js";
import type { AnalyticsRepositoryPort } from "../../../application/ports/analytics-repository.port.js";
import type { AssetLibraryRepositoryPort } from "../../../application/ports/asset-library-repository.port.js";
import type { ProductionSettingsRepositoryPort } from "../../../application/ports/production-settings-repository.port.js";
import type { AssetMetadataSourcePort } from "../../../application/ports/asset-metadata-source.port.js";
import type { AuditLogPort } from "../../../application/ports/audit-log.port.js";
import type { AuthPort } from "../../../application/ports/auth.port.js";
import type { BriefingFieldValueRepositoryPort } from "../../../application/ports/briefing-field-value-repository.port.js";
import type { BriefingQuestionRepositoryPort } from "../../../application/ports/briefing-question-repository.port.js";
import type { BriefingRepositoryPort } from "../../../application/ports/briefing-repository.port.js";
import type { ChatRepositoryPort } from "../../../application/ports/chat-repository.port.js";
import type { CompanyKnowledgeSourcePort } from "../../../application/ports/company-knowledge-source.port.js";
import type { ConversationEventRepositoryPort } from "../../../application/ports/conversation-event-repository.port.js";
import type { ConversationMemoryRepositoryPort } from "../../../application/ports/conversation-memory-repository.port.js";
import type { BriefingPlanningHook } from "../../../application/briefing/briefing-use-cases.js";
import { ComplianceService } from "../../../application/credential/compliance-service.js";
import { CredentialGovernanceService } from "../../../application/credential/credential-governance-service.js";
import type { ConversationRepositoryPort } from "../../../application/ports/conversation-repository.port.js";
import type { CredentialRepositoryPort } from "../../../application/ports/credential-repository.port.js";
import type { MetaAdAccountRepositoryPort } from "../../../application/ports/meta-ad-account-repository.port.js";
import type { MetaAdsCredentialRepositoryPort } from "../../../application/ports/meta-ads-credential-repository.port.js";
import type { MetaAdCampaignRepositoryPort } from "../../../application/ports/meta-ad-campaign-repository.port.js";
import type { MetaAdSetRepositoryPort } from "../../../application/ports/meta-ad-set-repository.port.js";
import type { MetaAdRepositoryPort } from "../../../application/ports/meta-ad-repository.port.js";
import type { MetaCustomAudienceRepositoryPort } from "../../../application/ports/meta-custom-audience-repository.port.js";
import type { MetaPixelRepositoryPort } from "../../../application/ports/meta-pixel-repository.port.js";
import type { MetaCapiEventRepositoryPort } from "../../../application/ports/meta-capi-event-repository.port.js";
import type { InstagramDmAccountRouteRepositoryPort } from "../../../application/ports/instagram-dm-account-route-repository.port.js";
import type { MessagingConnectionRepositoryPort } from "../../../application/ports/messaging-connection-repository.port.js";
import type { InboxContactRepositoryPort } from "../../../application/ports/inbox-contact-repository.port.js";
import type { InboxConversationRepositoryPort } from "../../../application/ports/inbox-conversation-repository.port.js";
import type { InboxMessageRepositoryPort } from "../../../application/ports/inbox-message-repository.port.js";
import type { InboxTagRepositoryPort } from "../../../application/ports/inbox-tag-repository.port.js";
import type { InboxQuickReplyRepositoryPort } from "../../../application/ports/inbox-quick-reply-repository.port.js";
import type { InboxStickerRepositoryPort } from "../../../application/ports/inbox-sticker-repository.port.js";
import type { InboxServiceSettingsRepositoryPort } from "../../../application/ports/inbox-service-settings-repository.port.js";
import type { InboxAttendanceRepositoryPort } from "../../../application/ports/inbox-attendance-repository.port.js";
import type { InboxClosureCatalogRepositoryPort } from "../../../application/ports/inbox-closure-catalog-repository.port.js";
import type { InboxConversationEventRepositoryPort } from "../../../application/ports/inbox-conversation-event-repository.port.js";
import type { InboxMetricsRepositoryPort } from "../../../application/ports/inbox-metrics-repository.port.js";
import type { MessagingProvider } from "../../../application/ports/messaging-provider.port.js";
import type { OutboundMessageQueuePort } from "../../../application/ports/outbound-message-queue.port.js";
import type { InboxFeatureFlags } from "../../../application/inbox/inbox-feature-flags.js";
import { DEFAULT_INBOX_FEATURE_FLAGS } from "../../../application/inbox/inbox-feature-flags.js";
import { FakeMessagingProvider } from "../../../infrastructure/messaging/fake-messaging-provider.js";
import { InstagramMessagingProvider } from "../../../infrastructure/messaging/instagram/instagram-messaging-provider.js";
import { InMemoryOutboundMessageQueue } from "../../../infrastructure/messaging/in-memory-outbound-message-queue.js";
import { RabbitMqOutboundMessageQueue } from "../../../infrastructure/messaging/rabbitmq/rabbitmq-outbound-message-queue.js";
import { InboxRealtimeSubscriber } from "../../../infrastructure/messaging/rabbitmq/inbox-realtime-subscriber.js";
import { InProcessNotificationRealtimePublisher } from "../../../infrastructure/realtime/notification-event-bus.js";
import type { NotificationRealtimePublisherPort } from "../../../application/ports/notification-realtime-publisher.port.js";
import type { NotificationRepositoryPort } from "../../../application/ports/notification-repository.port.js";
import { PlatformEmailAlerts } from "../../../application/notification/platform-email-alerts.js";
import { PostgresPlatformEmailAlerts } from "../../../infrastructure/storage/postgres/postgres-platform-email-alerts.js";
import { ResendEmailSender } from "../../../infrastructure/operations/resend-email-sender.js";
import { WuzApiClient } from "../../../infrastructure/messaging/wuzapi/wuzapi-client.js";
import { WuzApiMessagingProvider } from "../../../infrastructure/messaging/wuzapi/wuzapi-messaging-provider.js";
import type { AIProviderPort } from "../../../application/ports/ai-provider.port.js";
import type { ExecutionGraphRepositoryPort } from "../../../application/ports/execution-graph-repository.port.js";
import type { ExecutionTaskRepositoryPort } from "../../../application/ports/execution-task-repository.port.js";
import type { JwtPort } from "../../../application/ports/jwt.port.js";
import type { OperationalAuditRepositoryPort } from "../../../application/ports/operational-audit-repository.port.js";
import type { PasswordHasherPort } from "../../../application/ports/password-hasher.port.js";
import type { PlanningArtifactRepositoryPort } from "../../../application/ports/planning-artifact-repository.port.js";
import type { PlanningDecisionRepositoryPort } from "../../../application/ports/planning-decision-repository.port.js";
import type { PlanningRepositoryPort } from "../../../application/ports/planning-repository.port.js";
import type { PlatformBillingRepositoryPort } from "../../../application/ports/platform-billing-repository.port.js";
import type { PlatformAiSettingsRepositoryPort } from "../../../application/ports/platform-ai-settings-repository.port.js";
import type { BillingProviderSettingsRepositoryPort } from "../../../application/ports/billing-provider-settings-repository.port.js";
import type { AiProvidersRepositoryPort } from "../../../application/ports/ai-providers-repository.port.js";
import type { AiMediaProviderAdapterPort } from "../../../application/ports/ai-media-provider-adapter.port.js";
import { createDefaultAiMediaProviderRegistry, type AiMediaProviderRegistry } from "../../../application/ai-providers/ai-media-provider-registry.js";
import { CreditAccountingService } from "../../../application/ai-providers/credit-accounting.service.js";
import { MediaGenerationService } from "../../../application/ai-providers/media-generation.service.js";
import { OpenAiImageProviderAdapter } from "../../../infrastructure/ai-providers/openai-image-provider-adapter.js";
import { removeImageBackgroundViaAI } from "../../../infrastructure/ai-providers/openai-background-removal.js";
import { OpenAiIcaroImageProvider } from "../../../infrastructure/ai-providers/openai-icaro-image-provider.js";
import { OpenAiIcaroTextProvider } from "../../../infrastructure/ai-providers/openai-icaro-text-provider.js";
import { OpenAiCreativeImageProvider } from "../../../infrastructure/ai-providers/openai-creative-image-provider.js";
import { createQualityFeedbackCenter, type QualityFeedbackCenter } from "../../../application/quality-feedback/quality-feedback-center.js";
import { OpenAiVisionDescriber } from "../../../infrastructure/ai-providers/openai-vision-describer.js";
import { OpenAiReferenceIntelligenceExtractor } from "../../../infrastructure/ai-providers/openai-reference-intelligence-extractor.js";
import { OpenAiSemanticOcclusionChecker } from "../../../infrastructure/ai-providers/openai-semantic-occlusion-checker.js";
import type { ReferenceIntelligence } from "../../../shared/utils/reference-intelligence.types.js";
import { GoogleVeoProviderAdapter } from "../../../infrastructure/ai-providers/google-veo-provider-adapter.js";
import { IcaroAIBrain } from "../../../application/ai/icaro-brain.js";
import { InMemoryIcaroCostLedger } from "../../../infrastructure/telemetry/in-memory-icaro-cost-ledger.js";
import { PostgresIcaroCostLedger } from "../../../infrastructure/telemetry/postgres-icaro-cost-ledger.js";
import { InMemoryIcaroLogger } from "../../../infrastructure/telemetry/in-memory-icaro-logger.js";
import { PostgresIcaroLogger } from "../../../infrastructure/telemetry/postgres-icaro-logger.js";
import { ValentinaTenantManager } from "../../../application/tenancy/valentina-tenant-manager.js";
import type { ValentinaTenantPort } from "../../../application/tenancy/valentina-tenant.port.js";
import { ClaraKnowledgeCenter } from "../../../application/knowledge/clara-knowledge-center.js";
import { LocalJsonValentinaTenantRepository } from "../../../infrastructure/storage/local-json-valentina-tenant-repository.js";
import { LocalJsonClaraKnowledgeRepository } from "../../../infrastructure/storage/local-json-clara-knowledge-repository.js";
import type { PublicationRepositoryPort } from "../../../application/ports/publication-repository.port.js";
import type { PreparedCommandRepositoryPort } from "../../../application/ports/prepared-command-repository.port.js";
import type { RefreshTokenRepositoryPort } from "../../../application/ports/refresh-token-repository.port.js";
import type { RuntimeRepositoryPort } from "../../../application/ports/runtime-repository.port.js";
import type { ExecutionRepositoryPort } from "../../../application/ports/execution-repository.port.js";
import { SystemClock, type ClockPort } from "../../../application/ports/clock.port.js";
import type { SchedulingRepositoryPort } from "../../../application/ports/scheduling-repository.port.js";
import type { SessionRepositoryPort } from "../../../application/ports/session-repository.port.js";
import type { TenantMembershipRepositoryPort } from "../../../application/ports/tenant-membership-repository.port.js";
import { createSocialPublishingModule, type SocialPublishingModule } from "../../../infrastructure/social/social-publishing-module.js";
import { MAX_REDO_ATTEMPTS, WhatsappApprovalService } from "../../../application/approvals/whatsapp-approval-service.js";
import { boundedReason } from "../../../application/approvals/whatsapp-approval.js";
import { PostgresWhatsappApprovalRepository } from "../../../infrastructure/storage/postgres/postgres-whatsapp-approval-repository.js";
import { SocialGatewayClient } from "../../../infrastructure/social/gateway/client.js";
import { PostgresSocialRepository } from "../../../infrastructure/storage/postgres/postgres-social-repository.js";
import { InMemorySocialRepository } from "../../../infrastructure/storage/in-memory-social-repository.js";
import { InMemoryOAuthStateStore, PostgresOAuthStateStore } from "../../../infrastructure/storage/oauth-state-stores.js";
import type { TenantMemberInviteRepositoryPort } from "../../../application/ports/tenant-member-invite-repository.port.js";
import type { TeamRepositoryPort, TeamMembershipRepositoryPort } from "../../../application/ports/team-repository.port.js";
import type { ChannelRoutingRepositoryPort } from "../../../application/ports/channel-routing-repository.port.js";
import type { TeamKanbanPhaseRepositoryPort } from "../../../application/ports/team-kanban-phase-repository.port.js";
import type { ConversationTimeEntryRepositoryPort } from "../../../application/ports/inbox-conversation-time-entry-repository.port.js";
import type { AutomationRuleRepositoryPort } from "../../../application/ports/automation-rule-repository.port.js";
import type { AutomationRunLogRepositoryPort } from "../../../application/ports/automation-run-log-repository.port.js";
import type { BillingEventRepositoryPort, InvoiceRepositoryPort, PaymentMethodRepositoryPort, PaymentWebhookEventRepositoryPort } from "../../../application/ports/billing-ops-repository.port.js";
import type { BillingProviderPort } from "../../../application/ports/billing-provider.port.js";
import type { WorkspaceOnboardingRepositoryPort } from "../../../application/ports/workspace-onboarding-repository.port.js";
import type { ProductEventRepositoryPort } from "../../../application/ports/product-event-repository.port.js";
import type { GrowthMetricsRepositoryPort } from "../../../application/ports/growth-metrics-repository.port.js";
import type { AddonDefinitionRepositoryPort, PlanVersionRepositoryPort } from "../../../application/ports/plan-version-repository.port.js";
import type { SubscriptionItemRepositoryPort, SubscriptionPendingChangeRepositoryPort, SubscriptionRepositoryPort } from "../../../application/ports/subscription-repository.port.js";
import type { UsageCounterRepositoryPort } from "../../../application/ports/usage-counter-repository.port.js";
import type { CommercialMetricsRepositoryPort } from "../../../application/ports/commercial-metrics-repository.port.js";
import type { CommercialApprovalRepositoryPort, DealItemRepositoryPort, SalesCatalogRepositoryPort, SalesConfigRepositoryPort } from "../../../application/ports/sales-engine-repository.port.js";
import type { SalesAnalyticsRepositoryPort, SalesGoalRepositoryPort } from "../../../application/ports/sales-goal-repository.port.js";
import type { CommercialSuggestionRepositoryPort } from "../../../application/ports/commercial-suggestion-repository.port.js";
import type { ContactRepositoryPort } from "../../../application/ports/contact-repository.port.js";
import type { ContactIdentityRepositoryPort } from "../../../application/ports/contact-identity-repository.port.js";
import type { DealRepositoryPort } from "../../../application/ports/deal-repository.port.js";
import type { PipelineRepositoryPort, PipelineStageRepositoryPort } from "../../../application/ports/pipeline-repository.port.js";
import type { ProductRepositoryPort } from "../../../application/ports/product-repository.port.js";
import type { ProposalRepositoryPort } from "../../../application/ports/proposal-repository.port.js";
import type { ProposalTemplateRepositoryPort } from "../../../application/ports/proposal-template-repository.port.js";
import type { TaskRepositoryPort } from "../../../application/ports/task-repository.port.js";
import type { TimelineEventRepositoryPort } from "../../../application/ports/timeline-event-repository.port.js";
import type { UserRepositoryPort } from "../../../application/ports/user-repository.port.js";
import type { WorkspaceRepositoryPort } from "../../../application/ports/workspace-repository.port.js";
import type { WebhookEventRepositoryPort } from "../../../application/ports/webhook-event-repository.port.js";
import { BcryptPasswordHasher } from "../../../infrastructure/auth/bcrypt-password-hasher.js";
import { JsonWebTokenJwtAdapter } from "../../../infrastructure/auth/jsonwebtoken-jwt-adapter.js";
import { JwtAuthAdapter } from "../../../infrastructure/auth/jwt-auth-adapter.js";
import { createNoopAuthAdapter } from "../../../infrastructure/auth/noop-auth-adapter.js";
import { buildAiGateway } from "../../../infrastructure/ai-gateway/build-ai-gateway.js";
import { SandboxBillingProvider } from "../../../infrastructure/billing/sandbox-billing-provider.js";
import { StripeBillingProvider } from "../../../infrastructure/billing/stripe-billing-provider.js";
import { MercadoPagoBillingProvider } from "../../../infrastructure/billing/mercadopago-billing-provider.js";
import { CreditGatedAiGateway } from "../../../application/ai-gateway/credit-gated-ai-gateway.js";
import { PostgresMeetingInsightsRepository } from "../../../infrastructure/storage/postgres/postgres-meeting-insights-repository.js";
import { ZoomIntegration } from "../../../infrastructure/meetings/zoom-integration.js";
import { SolutionAccessService } from "../../../application/solutions/solution-access.service.js";
import { resolveEffectiveEntitlements } from "../../../application/billing/entitlement-use-cases.js";
import { resolveTxt } from "node:dns/promises";
import type { SiteEngineDeps } from "../../../application/sites/site-use-cases.js";
import { limitsFromEntitlement, type MeetingUseCaseDeps } from "../../../application/meetings/meeting-use-cases.js";
import { ObjectStorageMeetingMedia } from "../../../infrastructure/meetings/object-storage-meeting-media.js";
import type { CalendarUseCaseDeps } from "../../../application/calendar/calendar-event-use-cases.js";
import type { CalendarConnectionDeps } from "../../../application/calendar/calendar-connection-use-cases.js";
import { MeetingsCalendarLink } from "../../../application/meetings/meeting-processing.js";
import { GoogleCalendarApiClient } from "../../../infrastructure/calendar/google-calendar-api-client.js";
import { GoogleCalendarOAuthService } from "../../../infrastructure/calendar/google-calendar-oauth-service.js";
import { PostgresCalendarConnectionRepository } from "../../../infrastructure/storage/postgres/postgres-calendar-connection-repository.js";
import { PostgresCalendarEventRepository } from "../../../infrastructure/storage/postgres/postgres-calendar-event-repository.js";
import { PostgresMeetingRepository } from "../../../infrastructure/storage/postgres/postgres-meeting-repository.js";
import { PostgresMeetingPlanRepository } from "../../../infrastructure/storage/postgres/postgres-meeting-plan-repository.js";
import { meetingRecordingGate, type MeetingPlanDeps } from "../../../application/meetings/meeting-plans.js";
import { isSolutionKey, type SolutionKey } from "../../../domain/solutions/solution.model.js";
import { PostgresSolutionEntitlementRepository } from "../../../infrastructure/storage/postgres/postgres-solution-entitlement-repository.js";
import type { RadarUseCaseDeps } from "../../../application/radar/radar-use-cases.js";
import { AiGatewayRadarAnalyst } from "../../../infrastructure/ai-gateway/radar-ai-analyst-adapter.js";
import { CreditAccountingRadarCreditGate } from "../../../infrastructure/radar/credit-accounting-radar-credit-gate.js";
import { PostgresRadarRepository } from "../../../infrastructure/storage/postgres/postgres-radar-repository.js";
import { DeterministicExecutionTaskHandler } from "../../../application/execution/deterministic-handlers.js";
import type { ExecutionHandlerResolver } from "../../../application/execution/handler-resolver.js";
import type { ExecutionFeatureFlags } from "../../../application/execution/feature-flags.js";
import { assertCreativeEngineExclusivity, resolveCreativeEngineMode } from "../../../application/creative-engine/creative-engine-mode.js";
import type { CreativeBrandProfile } from "../../../application/creative-engine/build-creative-context.js";
import type { CreativeEngineRunRepositoryPort } from "../../../application/ports/creative-engine-run-repository.port.js";
import type { CreativeEngineEntitlementRepositoryPort } from "../../../application/ports/creative-engine-entitlement-repository.port.js";
import { compositeLogoOntoImage } from "../../../infrastructure/media/logo-compositor.js";
import { compositeScreenshotIntoDeviceMockup } from "../../../infrastructure/media/screenshot-mockup-compositor.js";
import { renderCreativePlanTextZones } from "../../../infrastructure/rendering/render-creative-plan-text-zones.js";
import { createReferenceAssetResolver, type ReferenceAssetResolverPort } from "../../../application/assets/reference-asset-policy.js";
import { preflightEditorialAsset, renderEditorialCreative } from "../../../infrastructure/rendering/editorial-creative-renderer.js";
import { flattenImageForVision, measureImageAlphaCoverage } from "../../../infrastructure/image-processing/image-alpha-coverage.js";
import { computeAssetSuitabilityScore } from "../../../infrastructure/image-processing/product-background.js";
import { computeRegionPixelStats, applyLocalBlur, applyLocalScrim, extractRegionBuffer } from "../../../infrastructure/image-processing/region-pixel-stats.js";
import sharp from "sharp";
import { createDefaultExecutionContractRegistry, type ExecutionContractRegistry } from "../../../application/execution/execution-contract-registry.js";
import { createExecutionEnvironmentPolicy, SideEffectGuard, type ExecutionEnvironmentPolicy } from "../../../application/execution/execution-operational-policy.js";
import { InMemoryHandlerCircuitBreaker, type HandlerCircuitBreakerPort } from "../../../application/execution/handler-circuit-breaker.js";
import { BackpressureController, BackupRestorePlanner, InMemoryTtlCache, OperationalCircuitBreaker, OperationalHealthService, OperationalRateLimiter, ProductionGuard, SecretManagerPublicationSecretStore } from "../../../application/operations/operational-services.js";
import type { OperationalStateRepositoryPort } from "../../../application/ports/operational-state-repository.port.js";
import type { SecretManagerPort } from "../../../application/ports/secret-manager.port.js";
import { DryRunPublicationProvider, FakePublicationProvider } from "../../../application/publication/fake-publication-providers.js";
import type { PublicationProviderAdapterPort } from "../../../application/publication/publication-provider-adapter.port.js";
import type { PublicationProviderPort } from "../../../application/publication/publication-provider.port.js";
import { PublicationProviderPolicy } from "../../../application/publication/publication-provider-policy.js";
import { PublicationGovernancePolicy } from "../../../application/credential/publication-governance-policy.js";
import { createDefaultPublicationProviderRegistry, type PublicationProviderRegistry } from "../../../application/publication/publication-provider-registry.js";
import { InMemoryPublicationQueue, type PublicationQueuePort } from "../../../application/publication/publication-queue.js";
import { CompositePublicationSecretResolver, FakePublicationSecretResolver, StoredPublicationSecretResolver, type PublicationSecretResolverPort } from "../../../application/publication/publication-secret-resolver.js";
import type { PublicationSecretStoragePort } from "../../../application/publication/publication-secret-store.js";
import { PublicationSynchronizationService } from "../../../application/webhook/publication-synchronization-service.js";
import { WebhookIngestionService } from "../../../application/webhook/webhook-ingestion-service.js";
import { AnalyticsMetricRegistry } from "../../../application/analytics/analytics-metric-registry.js";
import { AnalyticsAlertService, AnalyticsDataQualityService, AnalyticsEventConsumer, AnalyticsEventIngestionService, AnalyticsExportService, AnalyticsHealthService, AnalyticsInsightEngine, AnalyticsQueryService, AnalyticsRetentionService, AnalyticsSnapshotBuilder, AnalyticsSnapshotRebuilder } from "../../../application/analytics/analytics-services.js";
import { ScheduleConflictDetector } from "../../../application/scheduling/schedule-conflict-detector.js";
import { ScheduleOccurrenceGenerator } from "../../../application/scheduling/schedule-occurrence-generator.js";
import { SchedulingHealthService } from "../../../application/scheduling/scheduling-health-service.js";
import { SchedulingPublicationDispatcher } from "../../../application/scheduling/scheduling-publication-dispatcher.js";
import { SchedulingRecoveryService } from "../../../application/scheduling/scheduling-recovery-service.js";
import { SchedulingUseCases } from "../../../application/scheduling/schedule-use-cases.js";
import { TemporalDispatcher } from "../../../application/scheduling/temporal-queue.js";
import { MetaPagesOAuthService } from "../../../infrastructure/publication/meta-pages-oauth-service.js";
import { MetaInstagramOAuthService, META_INSTAGRAM_REQUIRED_SCOPES } from "../../../infrastructure/publication/meta-instagram-oauth-service.js";
import { MetaAdsOAuthService, META_ADS_REQUIRED_SCOPES } from "../../../infrastructure/publication/meta-ads-oauth-service.js";
import { MetaContentPostingProvider } from "../../../infrastructure/publication/meta-instagram-content-posting-provider.js";
import { FailClosedProductionSecretManager, InMemorySecretManager } from "../../../infrastructure/operations/secret-managers.js";
import { PostgresSecretManager } from "../../../infrastructure/operations/postgres-secret-manager.js";
import { buildVeraService } from "../../../infrastructure/vera/build-vera.js";
import { EDITORIAL_OPENAI_SECRET } from "../../../application/platform-admin/editorial-ai-admin.usecases.js";
import type { VeraService } from "../../../application/vera/vera-service.js";
import { isVeraActive } from "../config/vera-config.js";
import { resolveFfmpegBinaryPath } from "../../../infrastructure/video-rendering/ffmpeg-binary.js";
import type { ObjectStoragePort } from "../../../application/ports/object-storage.port.js";
import { S3ObjectStorage } from "../../../infrastructure/storage/s3-object-storage.js";
import { LocalObjectStorage } from "../../../infrastructure/storage/local-object-storage.js";
import { DisabledObjectStorage } from "../../../infrastructure/storage/disabled-object-storage.js";
import type { InboxMediaStoragePort } from "../../../application/ports/inbox-media-storage.port.js";
import { S3InboxMediaStorage } from "../../../infrastructure/storage/s3-inbox-media-storage.js";
import { LocalInboxMediaStorage } from "../../../infrastructure/storage/local-inbox-media-storage.js";
import { DisabledInboxMediaStorage } from "../../../infrastructure/storage/disabled-inbox-media-storage.js";
import { MetaPagesSandboxProvider } from "../../../infrastructure/publication/meta-pages-sandbox-provider.js";
import { TikTokContentPostingProvider } from "../../../infrastructure/publication/tiktok-content-posting-provider.js";
import { TikTokOAuthService, TIKTOK_REQUIRED_SCOPES } from "../../../infrastructure/publication/tiktok-oauth-service.js";
import { KwaiContentPostingProvider } from "../../../infrastructure/publication/kwai-content-posting-provider.js";
import { KwaiOAuthService, KWAI_REQUIRED_SCOPES } from "../../../infrastructure/publication/kwai-oauth-service.js";
import { YouTubeContentPostingProvider } from "../../../infrastructure/publication/youtube-content-posting-provider.js";
import { YouTubeOAuthService, YOUTUBE_REQUIRED_SCOPES } from "../../../infrastructure/publication/youtube-oauth-service.js";
import { createLinkedInSandboxProvider, createXSandboxProvider } from "../../../infrastructure/publication/sandbox-social-providers.js";
import { buildExecutionHandlerResolver } from "../../../infrastructure/execution/build-execution-handler-resolver.js";
import { PlanningEngineBriefingHook } from "../../../infrastructure/planning/planning-engine-briefing-hook.js";
import { RuntimeEnginePlanningHook } from "../../../infrastructure/runtime/runtime-engine-planning-hook.js";
import { buildIdentityRepositories } from "../../../infrastructure/storage/build-identity-repositories.js";
import { buildPlatformRepositories } from "../../../infrastructure/storage/build-platform-repositories.js";
import type { ApiConfig } from "../config/api-config.js";
import { buildConservativeDefaultProfile, type BrandVisualProfile } from "../../../shared/utils/brand-visual-profile.types.js";
import { BrandIdentityService } from "../../../application/brand/brand-identity-service.js";
import { extractLogoPalette } from "../../../infrastructure/brand/extract-logo-palette.js";

const DISABLED_AI_GATEWAY_CONFIG: ApiConfig["aiGateway"] = {
  enabled: false,
  briefingExtractionEnabled: false,
  anthropicBriefingExtractionModel: "claude-haiku-4-5-20251001",
  commercialCopilotEnabled: false,
  anthropicCommercialCopilotModel: "claude-haiku-4-5-20251001",
};

const defaultPlanningIdGenerator = () => `planning-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const defaultRuntimeIdGenerator = () => `runtime-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const defaultExecutionIdGenerator = () => `execution-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const defaultGovernanceIdGenerator = () => `governance-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const META_PAGES_REQUIRED_SCOPES = ["pages_manage_posts", "pages_read_engagement", "pages_show_list"] as const;
const PROVIDER_REQUIRED_SCOPES = {
  meta_pages_sandbox: META_PAGES_REQUIRED_SCOPES,
  linkedin_sandbox: ["w_member_social", "r_liteprofile"],
  x_sandbox: ["tweet.write", "tweet.read", "users.read"],
  tiktok: TIKTOK_REQUIRED_SCOPES,
  kwai: KWAI_REQUIRED_SCOPES,
  youtube: YOUTUBE_REQUIRED_SCOPES,
  instagram: META_INSTAGRAM_REQUIRED_SCOPES,
  facebook: META_INSTAGRAM_REQUIRED_SCOPES,
} as const;
const DEFAULT_WEBHOOK_SECRETS = {
  meta_pages_sandbox: "meta-pages-sandbox-webhook-secret",
  linkedin_sandbox: "linkedin-sandbox-webhook-secret",
  x_sandbox: "x-sandbox-webhook-secret",
} as const;

/**
 * Raiz de composição da API — mesmo papel que `buildRuntime()` cumpre para a CLI. Arthur/Caio/
 * Helena/Valentina/Clara/Icaro continuam fora daqui (nenhum endpoint os consome ainda).
 *
 * Sprint 05: `identity` só existe quando `authMode === "jwt"` — é o bloco de dependências que os
 * casos de uso de autenticação (`src/application/identity/`) e a rota `/v1/auth` precisam.
 * `authMode === "noop"` (dev/teste) não constrói nada disso; `identity` fica `undefined` e a rota
 * de auth deve tratar essa ausência explicitamente (não tentar autenticação real sem Postgres).
 */
export type ApiContainer = {
  authPort: AuthPort;
  workspaceRepository: WorkspaceRepositoryPort;
  assetLibraryRepository: AssetLibraryRepositoryPort;
  productionSettingsRepository: ProductionSettingsRepositoryPort;
  editorialIdeaRepository: import("../../../application/ports/editorial-idea-repository.port.js").EditorialIdeaRepositoryPort;
  chatRepository: ChatRepositoryPort;
  conversationRepository: ConversationRepositoryPort;
  conversationEventRepository: ConversationEventRepositoryPort;
  conversationMemoryRepository: ConversationMemoryRepositoryPort;
  briefingRepository: BriefingRepositoryPort;
  briefingFieldValueRepository: BriefingFieldValueRepositoryPort;
  briefingQuestionRepository: BriefingQuestionRepositoryPort;
  preparedCommandRepository: PreparedCommandRepositoryPort;
  companyKnowledgeSource: CompanyKnowledgeSourcePort;
  assetMetadataSource: AssetMetadataSourcePort;
  /** Sprint 08 — `NotConfiguredAiGateway` quando `AI_GATEWAY_ENABLED` não está ligado (idêntico à
   * Sprint 07); um `AiGateway` real, com o provider Anthropic, quando está. */
  aiGateway: AiGatewayPort;
  aiExtractionEnabled: boolean;
  /** CRM/Comercial, Fase 5 — Copiloto Comercial. Mesmo racional de `aiExtractionEnabled`. */
  aiCommercialCopilotEnabled: boolean;
  /** Sprint 09 — Planning Engine (só leitura pela API; escrita só via `planningEngineHook`, chamado
   * internamente por `briefing-use-cases.ts` ao confirmar/corrigir). */
  planningRepository: PlanningRepositoryPort;
  executionTaskRepository: ExecutionTaskRepositoryPort;
  executionGraphRepository: ExecutionGraphRepositoryPort;
  planningArtifactRepository: PlanningArtifactRepositoryPort;
  planningDecisionRepository: PlanningDecisionRepositoryPort;
  planningEngineHook: BriefingPlanningHook;
  /** Migração "GPT como motor criativo único" (PR 1/9) — prova auditável de qual motor produziu
   * cada peça publicável (ver `creative-engine-run-repository.port.ts`). Exposta aqui (já fluía
   * via `...repositories` no retorno, mas sem tipo declarado) para que qualquer leitor legítimo
   * — um endpoint de auditoria futuro, um script de validação — possa consultar
   * `getByExecutionRunId`/`listByWorkspace` sem precisar de um cast. */
  creativeEngineRunRepository: CreativeEngineRunRepositoryPort;
  /** Gate comercial do Creative Engine por workspace, fail-closed. */
  creativeEngineEntitlementRepository: CreativeEngineEntitlementRepositoryPort;
  /** Leitura de texto por visão do motor criativo (scan da base, inventário do screenshot) — ver
   * `VISION_TEXT_MODEL_ID`. Exposta para diagnóstico operacional (estabilidade do scan). */
  visionTextBrain: IcaroAIBrain;
  /** Sprint 10 — Runtime Engine (só leitura pela API; escrita só via `runtimeEngineHook`, chamado
   * internamente por `planning-engine.ts` quando um Planning fica `"ready"`/é superado). */
  runtimeRepository: RuntimeRepositoryPort;
  /** Sprint 12 — Execution Engine híbrido: dry_run determinístico e real controlado por handler resolver. */
  executionRepository: ExecutionRepositoryPort;
  /** Sprint 15/16 — Publication domain e operação assíncrona em memória. */
  publicationRepository: PublicationRepositoryPort;
  credentialRepository: CredentialRepositoryPort;
  operationalAuditRepository: OperationalAuditRepositoryPort;
  webhookEventRepository: WebhookEventRepositoryPort;
  schedulingRepository: SchedulingRepositoryPort;
  analyticsRepository: AnalyticsRepositoryPort;
  clock: ClockPort;
  notificationRepository: NotificationRepositoryPort;
  notificationRealtimePublisher: NotificationRealtimePublisherPort;
  platformEmailAlerts?: PlatformEmailAlerts;
  /** Social Publishing multiprovider (Vorix Marketing). Ausente quando `SOCIAL_PUBLISHING_ENABLED=false`. */
  social?: SocialPublishingModule;
  /** Aprovação de publicações pelo WhatsApp (número da conta, regra por marca). */
  whatsappApprovals?: WhatsappApprovalService;
  /** Vera (assistente do WhatsApp central); `undefined` quando desligada. */
  vera?: VeraService;
  /** Acesso por SOLUÇÃO (Vorix Conversas / Vorix Marketing / futuras) — só existe com identidade
   * real (Postgres). Ausente = guarda de solução desligado (dev/teste em memória). */
  solutionAccess?: SolutionAccessService;
  /** Vorix Meetings — só com identidade real (Postgres). */
  meetings?: MeetingUseCaseDeps & { maxUploadBytes: number; zoom?: ZoomIntegration };
  /** Planos de gravação do Meetings (franquia de horas por ciclo) — só com identidade real. */
  meetingPlans?: MeetingPlanDeps;
  /** Agenda do Meetings + conexão Google Calendar (a sincronização roda no worker). */
  meetingsAgenda?: { calendar: CalendarUseCaseDeps; connection: CalendarConnectionDeps };
  /** Radar de Sentimento — só existe com `RADAR_ENABLED=true` e identidade real (Postgres). A
   * análise profunda (`aiAnalyst`/`creditGate`) só entra com `RADAR_AI_ENABLED=true`, sempre sobre
   * o gateway de IA com gate de crédito. */
  radar?: RadarUseCaseDeps;
  publicationProviders: readonly PublicationProviderPort[];
  publicationProviderAdapters: readonly PublicationProviderAdapterPort[];
  publicationProviderRegistry: PublicationProviderRegistry;
  publicationProviderPolicy: PublicationProviderPolicy;
  publicationGovernancePolicy: PublicationGovernancePolicy;
  credentialGovernanceService: CredentialGovernanceService;
  complianceService: ComplianceService;
  publicationSynchronizationService: PublicationSynchronizationService;
  webhookIngestionService: WebhookIngestionService;
  schedulingUseCases: SchedulingUseCases;
  schedulingTemporalDispatcher: TemporalDispatcher;
  schedulingRecoveryService: SchedulingRecoveryService;
  schedulingHealthService: SchedulingHealthService;
  analyticsMetricRegistry: AnalyticsMetricRegistry;
  analyticsIngestionService: AnalyticsEventIngestionService;
  analyticsEventConsumer: AnalyticsEventConsumer;
  analyticsQueryService: AnalyticsQueryService;
  analyticsSnapshotBuilder: AnalyticsSnapshotBuilder;
  analyticsSnapshotRebuilder: AnalyticsSnapshotRebuilder;
  analyticsDataQualityService: AnalyticsDataQualityService;
  analyticsInsightEngine: AnalyticsInsightEngine;
  analyticsAlertService: AnalyticsAlertService;
  analyticsExportService: AnalyticsExportService;
  analyticsRetentionService: AnalyticsRetentionService;
  analyticsHealthService: AnalyticsHealthService;
  operationalStateRepository: OperationalStateRepositoryPort;
  secretManager: SecretManagerPort;
  productionGuard: ProductionGuard;
  operationalCircuitBreaker: OperationalCircuitBreaker;
  operationalRateLimiter: OperationalRateLimiter;
  operationalBackpressure: BackpressureController;
  operationalCache: InMemoryTtlCache;
  operationalHealthService: OperationalHealthService;
  backupRestorePlanner: BackupRestorePlanner;
  publicationSecretStore: PublicationSecretStoragePort;
  publicationSecretResolver: PublicationSecretResolverPort;
  metaPagesOAuthService: MetaPagesOAuthService;
  tiktokOAuthService: TikTokOAuthService;
  tiktokProvider: TikTokContentPostingProvider;
  kwaiOAuthService: KwaiOAuthService;
  kwaiProvider: KwaiContentPostingProvider;
  youtubeOAuthService: YouTubeOAuthService;
  youtubeProvider: YouTubeContentPostingProvider;
  metaInstagramOAuthService: MetaInstagramOAuthService;
  instagramProvider: MetaContentPostingProvider;
  facebookProvider: MetaContentPostingProvider;
  /** Módulo Meta Ads Manager (Fase 1) — deliberadamente separado de `metaInstagramOAuthService`,
   * ver comentário no topo de `meta-ads-oauth-service.ts`. */
  metaAdsOAuthService: MetaAdsOAuthService;
  /** Módulo Instagram DM Automation (Fase 5) — instância dedicada, ver comentário onde é
   * construída. */
  instagramDmAiReplyProvider: AIProviderPort;
  metaAdAccountRepository: MetaAdAccountRepositoryPort;
  /** Fase 2 — expostos para o scheduler de sync (`meta-ads-sync-scheduler.ts`) e para as rotas de
   * árvore de campanhas. */
  metaAdsCredentialRepository: MetaAdsCredentialRepositoryPort;
  metaAdCampaignRepository: MetaAdCampaignRepositoryPort;
  metaAdSetRepository: MetaAdSetRepositoryPort;
  metaAdRepository: MetaAdRepositoryPort;
  /** Fase 4 — públicos customizados/semelhantes, pixels e log de auditoria da Conversions API. */
  metaCustomAudienceRepository: MetaCustomAudienceRepositoryPort;
  metaPixelRepository: MetaPixelRepositoryPort;
  metaCapiEventRepository: MetaCapiEventRepositoryPort;
  /** Módulo Instagram DM Automation (Fase 5). */
  instagramDmAccountRouteRepository: InstagramDmAccountRouteRepositoryPort;
  /** Módulo Conversas (Fase 1) — ver `db/migrations/0080-0083`. Rotas só são registradas quando
   * `inboxFeatureFlags.enabled === true` (ver `routes/v1/index.ts`). */
  messagingConnectionRepository: MessagingConnectionRepositoryPort;
  inboxContactRepository: InboxContactRepositoryPort;
  inboxConversationRepository: InboxConversationRepositoryPort;
  inboxMessageRepository: InboxMessageRepositoryPort;
  /** Bloco "etiquetas" (pedido explícito do usuário) — ver `db/migrations/0129_inbox_tags.sql`. */
  inboxTagRepository: InboxTagRepositoryPort;
  inboxQuickReplyRepository: InboxQuickReplyRepositoryPort;
  inboxStickerRepository: InboxStickerRepositoryPort;
  inboxServiceSettingsRepository: InboxServiceSettingsRepositoryPort;
  inboxAttendanceRepository: InboxAttendanceRepositoryPort;
  inboxClosureCatalogRepository: InboxClosureCatalogRepositoryPort;
  /** Fase 4 (Atendimento) — auditoria + timeline de eventos operacionais, ver `db/migrations/0084`. */
  inboxConversationEventRepository: InboxConversationEventRepositoryPort;
  /** Fase 7 (Resultados) — relatório agregado de atendimento (read-only). */
  inboxMetricsRepository: InboxMetricsRepositoryPort;
  inboxFeatureFlags: InboxFeatureFlags;
  /** Adapter real (WuzAPI) quando configurado; `FakeMessagingProvider` em dev/teste sem
   * `INBOX_WUZAPI_BASE_URL` — nunca undefined, o módulo sempre tem ALGUM provider funcional. */
  inboxProvider: MessagingProvider;
  /** Instagram DM virou canal de primeira classe do Inbox (pedido explícito do usuário) — sempre
   * construído (nunca depende de config externa própria, reaproveita a MESMA credencial OAuth já
   * usada pra publicação de conteúdo do Instagram, resolvida sob demanda em cada envio). */
  instagramMessagingProvider: MessagingProvider;
  /** `RabbitMqOutboundMessageQueue` quando `INBOX_RABBITMQ_URL` está configurado; senão
   * `InMemoryOutboundMessageQueue` (dev/teste, sem broker). */
  inboxOutboundQueue: OutboundMessageQueuePort;
  /** SSE (Fase 3) — `undefined` sem `INBOX_RABBITMQ_URL` configurado (a rota SSE ainda funciona,
   * só nunca recebe notificação nenhuma nesse caso). Conecta de forma LAZY, só no primeiro
   * cliente SSE (`.start()` chamado pela própria rota) — nunca bloqueia o boot do container. */
  inboxRealtimeSubscriber?: InboxRealtimeSubscriber;
  objectStorage: ObjectStoragePort;
  /** Objetos explicitamente públicos de `/uploads` (0140). */
  publicObjectRepository: PublicObjectRepositoryPort;
  /** Redesign operacional (Conversas) — storage PRIVADO de mídia recebida via WhatsApp, distinto
   * de `objectStorage` acima (público). Ver `inbox-media-storage.port.ts`. */
  inboxMediaStorage: InboxMediaStoragePort;
  /** Remoção de fundo de logo via IA (`POST /v1/images/edits`, `background: "transparent"`) —
   * ver `openai-background-removal.ts`. Nunca registra Asset por conta própria; a rota exige
   * confirmação explícita do usuário antes de salvar o resultado como logo oficial. */
  removeImageBackground: (input: { imageBuffer: Buffer; contentType: string }) => Promise<Buffer>;
  publicationQueue: PublicationQueuePort;
  /** Sprint 26 — Provedores de IA (imagem/vídeo). Registro sempre existe; adapters só entram
   * habilitados quando configurados via env/painel admin. */
  aiMediaProviderAdapters: readonly AiMediaProviderAdapterPort[];
  aiMediaProviderRegistry: AiMediaProviderRegistry;
  /** Só existe em modo "jwt" (precisa de `aiProvidersRepository` real via Postgres). */
  mediaGenerationService?: MediaGenerationService;
  executionHandlers: [DeterministicExecutionTaskHandler];
  executionFeatureFlags: ExecutionFeatureFlags;
  /** Política única de reference assets — `undefined` sem storage gerenciado (falha fechado). */
  referenceAssetResolver?: ReferenceAssetResolverPort;
  creativeEngineEditorialQaAllowlist?: readonly { tenantId: string; workspaceId: string }[];
  executionContractRegistry: ExecutionContractRegistry;
  executionEnvironmentPolicy: ExecutionEnvironmentPolicy;
  executionSideEffectGuard: SideEffectGuard;
  executionCircuitBreaker: HandlerCircuitBreakerPort;
  createExecutionHandlerResolver(): Promise<ExecutionHandlerResolver>;
  /** Perfil "Valentina" (tenant/plano/limites) que os skills reais (Sofia/Bianca/Pedro) exigem —
   * sistema separado do tenant de billing HTTP principal (`identity.platformBillingRepository`).
   * Usado por `production.route.ts` para garantir que a conta interna tenha um perfil antes da
   * primeira geração real. */
  valentina: ValentinaTenantPort;
  /** Garante (idempotente) que a conta interna tenha um perfil Valentina + identidade de marca
   * (a partir da logo real cadastrada em Materiais, quando existir) antes da primeira geração
   * real — ver comentário junto da implementação. */
  ensureHouseTenantProfile(tenantId: string, workspaceId: string): Promise<void>;
  /** Brand Visual Profile (Rodada 2, Fatia 2, Prioridade 5) — busca/cria (idempotente) o perfil
   * visual persistente do workspace, ver comentário junto da implementação. Chamado a cada geração
   * (não só no bootstrap do tenant) porque é a Skill de design quem consome — barato depois da
   * primeira vez (só um `select`). */
  ensureBrandVisualProfile(workspaceId: string): Promise<BrandVisualProfile>;
  /** Brand Profile estruturado (identidade visual por workspace) — API e motor criativo. */
  brandIdentityService: BrandIdentityService;
  /** Migração "Prompt Persistente de Produção" (achado numa autorrevisão) — resolve o perfil de
   * marca real (Clara BrandContext/IdentityContext/BusinessContext/AudienceContext/ProductContext)
   * a partir do `workspaceId`, para o motor GPT e para prova de auditoria/teste. `undefined` =
   * workspace sem nenhum dado de marca cadastrado ainda, nunca inventado. */
  resolveBrandProfile(workspaceId: string): Promise<CreativeBrandProfile | undefined>;
  /** Migração "Marca & Materiais" — grava os campos editáveis do Perfil da Marca (ver
   * `resolveBrandProfile` para o caminho de leitura simétrico). */
  updateBrandProfile(workspaceId: string, patch: { positioning?: string; toneOfVoice?: string; businessDescription?: string; targetAudience?: string; differentiators?: string[] }): Promise<void>;
  /** Exposto para teste/auditoria direta da Clara (ex.: provar que `resolveBrandProfile` lê o
   * dado real corretamente) — uso em produção continua indireto, via `resolveBrandProfile`/
   * `ensureHouseTenantProfile`, nunca uma segunda via de escrita de perfil de marca. */
  clara: ClaraKnowledgeCenter;
  /** Descreve uma imagem pública (referência anexada numa ideia, logo em Materiais) em texto —
   * usado tanto pelo bootstrap de marca acima quanto por `generate-visual-from-idea.ts` para
   * enriquecer o briefing com o que uma imagem de referência mostra. */
  imageDescriber: { describe(imageUrl: string, instruction: string): Promise<string | undefined> };
  /** Extração ESTRUTURADA de fatos de referência (produto, preço, desconto, oferta, o que
   * preservar) — diferente de `imageDescriber`, que só produz prosa de estilo visual. Usado por
   * `generate-visual-from-idea.ts` para popular `referenceIntelligence`. */
  referenceIntelligenceExtractor: { extract(imageUrls: string[]): Promise<ReferenceIntelligence | undefined> };
  /** Registra avaliações/rejeições de peças geradas (endpoint de rejeição estruturada da tela de
   * Revisão) e alimenta a memória editorial via `getRecentRejectionSignalsForWorkspace`. */
  qualityFeedback: QualityFeedbackCenter;
  /** Presente quando `persistenceDriver === "postgres"` — `app.ts` fecha isto no hook `onClose`. */
  pool?: pg.Pool;
  siteEngine?: SiteEngineDeps;

  identity?: {
    userRepository: UserRepositoryPort;
    membershipRepository: TenantMembershipRepositoryPort;
    accessResolver: AccessResolver;
    accessAuditLog: AccessAuditLogPort;
    sessionRepository: SessionRepositoryPort;
    refreshTokenRepository: RefreshTokenRepositoryPort;
    auditLog: AuditLogPort;
    platformBillingRepository: PlatformBillingRepositoryPort;
    platformAiSettingsRepository: PlatformAiSettingsRepositoryPort;
    /** Tela de admin "Mercado Pago" — credenciais do billing provider editáveis em runtime. */
    billingProviderSettingsRepository: BillingProviderSettingsRepositoryPort;
    aiProvidersRepository: AiProvidersRepositoryPort;
    passwordHasher: PasswordHasherPort;
    jwt: JwtPort;
    accessTokenTtlSeconds: number;
    refreshTokenTtlSeconds: number;
    /** CRM/Comercial (Fase 1) — Equipes, convites, Contato 360°/identidade por canal, Timeline. */
    teamRepository: TeamRepositoryPort;
    teamMembershipRepository: TeamMembershipRepositoryPort;
    /** Bloco "roteamento por equipe" (réplica adaptada do CMDesk, pedido explícito do usuário). */
    channelRoutingRepository: ChannelRoutingRepositoryPort;
    /** Bloco "kanban de atendimento" (réplica adaptada do CMDesk, pedido explícito do usuário). */
    teamKanbanPhaseRepository: TeamKanbanPhaseRepositoryPort;
    conversationTimeEntryRepository: ConversationTimeEntryRepositoryPort;
    tenantMemberInviteRepository: TenantMemberInviteRepositoryPort;
    contactRepository: ContactRepositoryPort;
    contactIdentityRepository: ContactIdentityRepositoryPort;
    timelineEventRepository: TimelineEventRepositoryPort;
    /** CRM/Comercial (Fase 2) — Pipelines/Etapas/Negócios (Kanban). */
    pipelineRepository: PipelineRepositoryPort;
    pipelineStageRepository: PipelineStageRepositoryPort;
    dealRepository: DealRepositoryPort;
    /** CRM/Comercial (Fase 3) — Tarefas, Catálogo de produtos, Propostas (com link público). */
    taskRepository: TaskRepositoryPort;
    productRepository: ProductRepositoryPort;
    productEngineRepository: import("../../../application/ports/product-engine-repository.port.js").ProductEngineRepositoryPort;
    siteRepository: import("../../../application/ports/site-repository.port.js").SiteRepositoryPort;
    proposalRepository: ProposalRepositoryPort;
    proposalTemplateRepository: ProposalTemplateRepositoryPort;
    /** CRM/Comercial (Fase 5) — Sugestões do Copiloto Comercial (IA). */
    commercialSuggestionRepository: CommercialSuggestionRepositoryPort;
    /** CRM/Comercial (Fase 6) — Regras de automação e seu log de execução. */
    automationRuleRepository: AutomationRuleRepositoryPort;
    automationRunLogRepository: AutomationRunLogRepositoryPort;
    /** CRM/Comercial (Fase 7) — relatório agregado de resultados comerciais (read-only). */
    commercialMetricsRepository: CommercialMetricsRepositoryPort;
    /** Sales Engine — itens, catálogo estendido, configuração comercial e aprovações. */
    dealItemRepository: DealItemRepositoryPort;
    salesCatalogRepository: SalesCatalogRepositoryPort;
    salesConfigRepository: SalesConfigRepositoryPort;
    commercialApprovalRepository: CommercialApprovalRepositoryPort;
    salesGoalRepository: SalesGoalRepositoryPort;
    salesAnalyticsRepository: SalesAnalyticsRepositoryPort;
    /** SaaS Commercialization (Fase 1) — Billing Foundation. */
    planVersionRepository: PlanVersionRepositoryPort;
    addonDefinitionRepository: AddonDefinitionRepositoryPort;
    subscriptionRepository: SubscriptionRepositoryPort;
    subscriptionItemRepository: SubscriptionItemRepositoryPort;
    checkoutIntentRepository: CheckoutIntentRepositoryPort;
    solutionEntitlementRepository: SolutionEntitlementRepositoryPort;
    capacityMutationRepository:CapacityMutationRepositoryPort;
    subscriptionPendingChangeRepository: SubscriptionPendingChangeRepositoryPort;
    usageCounterRepository: UsageCounterRepositoryPort;
    paymentMethodRepository: PaymentMethodRepositoryPort;
    invoiceRepository: InvoiceRepositoryPort;
    billingEventRepository: BillingEventRepositoryPort;
    paymentWebhookEventRepository: PaymentWebhookEventRepositoryPort;
    /** Relatórios — modelos do cliente. */
    reportTemplateRepository: import("../../../application/ports/report-template-repository.port.js").ReportTemplateRepositoryPort;
    /** Compras avulsas de créditos de IA. */
    aiCreditPurchaseRepository: import("../../../application/ports/ai-credit-purchase-repository.port.js").AiCreditPurchaseRepositoryPort;
    /** Onboarding guiado — progresso por workspace. */
    workspaceOnboardingRepository: WorkspaceOnboardingRepositoryPort;
    /** Trial + Product Analytics — fundação de eventos de produto. */
    productEventRepository: ProductEventRepositoryPort;
    /** Growth Dashboard (Fatia E) — leituras agregadas cross-tenant, só pra uso ADMIN. */
    growthMetricsRepository: GrowthMetricsRepositoryPort;
    /** Pool próprio (independente do `pool` de Workspace/Asset/Chat) — ver `buildIdentityRepositories`. Fechado no hook `onClose` também. */
    pool: pg.Pool;
  };
  /** SaaS Commercialization (Fase 1) — `SandboxBillingProvider` sem `STRIPE_SECRET_KEY`/
   * `BILLING_PROVIDER_ENABLED`; `StripeBillingProvider` real quando configurados. Nunca depende
   * de `identity` (não precisa de Postgres por si só) — só as camadas que o consultam
   * (entitlements/checkout) dependem de `identity` estar presente. */
  billingProvider: BillingProviderPort;
};

export function buildApiContainer(config?: ApiConfig): ApiContainer {
  const repositories = buildPlatformRepositories({
    driver: config?.persistenceDriver ?? "memory",
    databaseUrl: config?.databaseUrl,
  });

  const authMode = config?.authMode ?? "noop";
  // Repos de identidade (inclui `platformAiSettingsRepository`) só existem em modo "jwt". Precisam
  // ser construídos ANTES do buildAiGateway para permitir gestão dinâmica das configs de IA.
  const identityRepositories = authMode === "jwt" && config?.databaseUrl && config?.jwtSecret
    ? buildIdentityRepositories({ databaseUrl: config.databaseUrl, secretsMasterKey: config.jwtSecret })
    : undefined;

  const { aiGateway, aiExtractionEnabled, aiCommercialCopilotEnabled } = buildAiGateway({
    aiConfig: config?.aiGateway ?? DISABLED_AI_GATEWAY_CONFIG,
    executionRepository: repositories.aiExecutionRepository,
    platformAiSettingsRepository: identityRepositories?.platformAiSettingsRepository,
  });

  // SaaS Commercialization (Fase 1) / Pricing-Capacity Etapa C — seleção central via
  // `config.billing.provider` (`BILLING_PROVIDER`, ver `api-config.ts`). Sem configuração
  // explícita (`config?.billing?.provider` ausente, ex.: um teste construindo `config` à mão),
  // cai no comportamento histórico: Stripe só se `enabled` + `stripeSecretKey`, senão Sandbox —
  // nunca derruba o boot (mesmo racional de `aiGateway` sem `anthropicApiKey`).
  const billingProviderSelection = config?.billing?.provider ?? (config?.billing?.enabled && config.billing.stripeSecretKey ? "stripe" : "sandbox");
  // Tela de admin "Mercado Pago" — credenciais editáveis em runtime (mesmo padrão de `getApiKey`
  // em `build-ai-gateway.ts`): com Postgres/identity disponível, cada campo vira uma closure que
  // relê `billingProviderSettingsRepository.get()` (valor da tela vence, cai pro env quando
  // ausente); sem identity (dev/teste sem Postgres), continua o valor de env puro — comportamento
  // idêntico ao anterior a esta mudança, zero regressão.
  const billingProviderSettingsRepository = identityRepositories?.billingProviderSettingsRepository;
  const resolveMercadoPagoAccessToken = billingProviderSettingsRepository
    ? async () => (await billingProviderSettingsRepository.get()).resolvedMercadoPagoAccessToken ?? config?.billing?.mercadoPagoAccessToken
    : config?.billing?.mercadoPagoAccessToken;
  const resolveMercadoPagoWebhookSecret = billingProviderSettingsRepository
    ? async () => (await billingProviderSettingsRepository.get()).resolvedMercadoPagoWebhookSecret ?? config?.billing?.mercadoPagoWebhookSecret
    : config?.billing?.mercadoPagoWebhookSecret;
  const resolveMercadoPagoNotificationUrl = billingProviderSettingsRepository
    ? async () => (await billingProviderSettingsRepository.get()).mercadoPagoNotificationUrl ?? config?.billing?.mercadoPagoNotificationUrl
    : config?.billing?.mercadoPagoNotificationUrl;
  const billingProvider: BillingProviderPort =
    billingProviderSelection === "mercadopago"
      ? new MercadoPagoBillingProvider({
          accessToken: resolveMercadoPagoAccessToken,
          webhookSecret: resolveMercadoPagoWebhookSecret,
          notificationUrl: resolveMercadoPagoNotificationUrl,
        })
      : billingProviderSelection === "stripe"
        ? new StripeBillingProvider({ secretKey: config?.billing?.stripeSecretKey, webhookSecret: config?.billing?.stripeWebhookSecret })
        : new SandboxBillingProvider();

  const runtimeEngineHook = new RuntimeEnginePlanningHook({
    runtimeRepository: repositories.runtimeRepository,
    executionTaskRepository: repositories.executionTaskRepository,
    executionGraphRepository: repositories.executionGraphRepository,
    artifactRepository: repositories.planningArtifactRepository,
    idGenerator: defaultRuntimeIdGenerator,
  });

  const executionHandlers: [DeterministicExecutionTaskHandler] = [new DeterministicExecutionTaskHandler()];
  const executionFeatureFlags: ExecutionFeatureFlags = {
    realExecutionEnabled: config?.execution.realExecutionEnabled ?? false,
    realExecutionResearchEnabled: config?.execution.realExecutionResearchEnabled ?? false,
    realPlanningEnabled: config?.execution.realPlanningEnabled ?? false,
    realCopyEnabled: config?.execution.realCopyEnabled ?? false,
    realVisualEnabled: config?.execution.realVisualEnabled ?? false,
    realDistributionEnabled: config?.execution.realDistributionEnabled ?? false,
    // Migração "GPT como motor criativo único" (PR 6/9) — default do container (sem config)
    // preserva o motor legado, espelhando `DEFAULT_EXECUTION_FEATURE_FLAGS`.
    creativeEngineGptEnabled: config?.execution.creativeEngineGptEnabled ?? false,
    creativeEngineEditorialExperimentalEnabled: config?.execution.creativeEngineEditorialExperimentalEnabled ?? false,
    legacyCreativeEngineEnabled: config?.execution.legacyCreativeEngineEnabled ?? true,
  };
  // Módulo Conversas (Fase 1) — `enabled=false` (padrão) é o kill switch global (ver
  // `routes/v1/index.ts`, que só registra `/v1/inbox/*` quando isto é `true`). Sem
  // `wuzApiBaseUrl`/`rabbitMqUrl` configurados o container usa duplos de teste (Fake/InMemory) em
  // vez de falhar o boot — o módulo pode ficar habilitado num ambiente de dev sem WuzAPI/RabbitMQ
  // rodando, só sem efeito real nenhum.
  const inboxFeatureFlags: InboxFeatureFlags = { enabled: config?.inbox.enabled ?? DEFAULT_INBOX_FEATURE_FLAGS.enabled };
  const inboxProvider: MessagingProvider = config?.inbox.wuzApiBaseUrl && config?.inbox.wuzApiAdminToken
    ? new WuzApiMessagingProvider(new WuzApiClient({ baseUrl: config.inbox.wuzApiBaseUrl, adminToken: config.inbox.wuzApiAdminToken }))
    : new FakeMessagingProvider();
  const inboxOutboundQueue: OutboundMessageQueuePort = config?.inbox.rabbitMqUrl
    ? new RabbitMqOutboundMessageQueue(config.inbox.rabbitMqUrl)
    : new InMemoryOutboundMessageQueue();
  // SSE (Fase 3) — construído sempre que há broker configurado, mas só conecta de fato (`.start()`)
  // no primeiro cliente SSE de verdade (ver `inbox.route.ts`), nunca no boot do container.
  const inboxRealtimeSubscriber: InboxRealtimeSubscriber | undefined = config?.inbox.rabbitMqUrl
    ? new InboxRealtimeSubscriber(config.inbox.rabbitMqUrl)
    : undefined;

  // Falha alto e cedo no boot em vez de deixar uma execução descobrir ambiguidade/ausência de
  // motor criativo no meio do caminho — ver `creative-engine-mode.ts`.
  assertCreativeEngineExclusivity(executionFeatureFlags);
  const creativeEngineMode = resolveCreativeEngineMode(executionFeatureFlags).mode;
  const planningEngineHook = new PlanningEngineBriefingHook({
    planningRepository: repositories.planningRepository,
    executionGraphRepository: repositories.executionGraphRepository,
    executionTaskRepository: repositories.executionTaskRepository,
    artifactRepository: repositories.planningArtifactRepository,
    decisionRepository: repositories.planningDecisionRepository,
    idGenerator: defaultPlanningIdGenerator,
    runtimeEngine: runtimeEngineHook,
    creativeEngine: creativeEngineMode,
  });
  const executionContractRegistry = createDefaultExecutionContractRegistry();
  const executionEnvironmentPolicy = createExecutionEnvironmentPolicy(config?.execution.environment ?? "development");
  const executionSideEffectGuard = new SideEffectGuard(executionEnvironmentPolicy);
  const executionCircuitBreaker = new InMemoryHandlerCircuitBreaker({ now: () => new Date() });
  const secretManager = config?.operations.secretManagerProvider === "production"
    ? repositories.pool && config.jwtSecret
      ? new PostgresSecretManager(repositories.pool, config.jwtSecret)
      : new FailClosedProductionSecretManager()
    : new InMemorySecretManager();
  const objectStorage: ObjectStoragePort = (() => {
    const oss = config?.objectStorage;
    if (oss?.enabled && oss.driver === "local" && oss.localDir && oss.publicBaseUrl) {
      // `/uploads` é servido por ESTA API e é privado por padrão: leitura só com URL assinada
      // (escopo de uma chave, curta) — ver `object-url-signing.ts`. Chave derivada do segredo do
      // servidor; sem segredo configurado (dev), chave aleatória por processo.
      configureObjectUrlSigning({
        publicBaseUrl: oss.publicBaseUrl,
        signingKey: deriveObjectUrlSigningKey(process.env.OBJECT_URL_SIGNING_SECRET?.trim() || config?.jwtSecret || randomBytes(32).toString("hex")),
      });
      return new LocalObjectStorage({
        rootDir: oss.localDir,
        publicBaseUrl: oss.publicBaseUrl,
      });
    }
    if (oss?.enabled && oss.bucket && oss.accessKeyId && oss.secretAccessKey) {
      return new S3ObjectStorage({
        endpoint: oss.endpoint,
        region: oss.region,
        bucket: oss.bucket,
        accessKeyId: oss.accessKeyId,
        secretAccessKey: oss.secretAccessKey,
        publicBaseUrl: oss.publicBaseUrl,
        forcePathStyle: oss.forcePathStyle,
        acl: oss.acl,
      });
    }
    return new DisabledObjectStorage();
  })();
  // Política única de reference assets (ver `reference-asset-policy.ts`): só a base pública do
  // storage gerenciado é aceita e a leitura é pela chave — sem storage configurado não há resolver,
  // e os motores falham fechado quando recebem assets.
  const referenceAssetResolver: ReferenceAssetResolverPort | undefined = (() => {
    if (!objectStorage.read) return undefined;
    let publicBaseUrl: string;
    try {
      publicBaseUrl = objectStorage.resolvePublicUrl("__reference_asset_probe__").replace(/__reference_asset_probe__$/, "");
    } catch {
      return undefined;
    }
    return createReferenceAssetResolver({ publicBaseUrl }, { read: (key, options) => objectStorage.read!(key, options) });
  })();
  const inboxMediaStorage: InboxMediaStoragePort = (() => {
    const ims = config?.inboxMediaStorage;
    if (ims?.enabled && ims.driver === "local" && ims.localDir) {
      return new LocalInboxMediaStorage({ rootDir: ims.localDir });
    }
    if (ims?.enabled && ims.bucket && ims.accessKeyId && ims.secretAccessKey) {
      return new S3InboxMediaStorage({
        endpoint: ims.endpoint,
        region: ims.region,
        bucket: ims.bucket,
        accessKeyId: ims.accessKeyId,
        secretAccessKey: ims.secretAccessKey,
        forcePathStyle: ims.forcePathStyle,
      });
    }
    return new DisabledInboxMediaStorage();
  })();
  const productionGuard = new ProductionGuard(
    {
      environment: config?.execution.environment ?? "development",
      productionEnabled: config?.publication.productionEnabled ?? false,
      providerEnvironment: config?.publication.providerEnvironment ?? "sandbox",
      canaryEnabled: config?.publication.canaryEnabled ?? false,
      canaryTenantIds: config?.publication.canaryTenantIds ?? [],
      canaryWorkspaceIds: config?.publication.canaryWorkspaceIds ?? [],
      allowedProductionProviders: ["instagram", "facebook", "linkedin", "x", "tiktok", "youtube"],
    },
    secretManager,
  );
  const operationalCircuitBreaker = new OperationalCircuitBreaker(repositories.operationalStateRepository, {
    failureThreshold: config?.operations.circuitBreakerFailureThreshold ?? 2,
    cooldownMs: config?.operations.circuitBreakerCooldownMs ?? 60_000,
  });
  const operationalRateLimiter = new OperationalRateLimiter(repositories.operationalStateRepository, {
    defaultLimit: config?.operations.rateLimitDefaultLimit ?? 120,
    windowMs: config?.operations.rateLimitWindowMs ?? 60_000,
  });
  const operationalBackpressure = new BackpressureController(repositories.operationalStateRepository, {
    publicationQueueMax: config?.operations.publicationQueueMax ?? 500,
    publicationOutboxPendingMax: config?.operations.publicationOutboxPendingMax ?? 500,
    publicationDeadLetterMax: config?.operations.publicationDeadLetterMax ?? 25,
    schedulingLateMsMax: config?.operations.schedulingLateMsMax ?? 15 * 60_000,
    analyticsDeadLetterMax: config?.operations.analyticsDeadLetterMax ?? 25,
    idGenerator: defaultGovernanceIdGenerator,
  });
  const operationalCache = new InMemoryTtlCache();
  const backupRestorePlanner = new BackupRestorePlanner();
  const publicationProviders = [new DryRunPublicationProvider(), new FakePublicationProvider()];
  const metaPagesSandboxProvider = new MetaPagesSandboxProvider({ graphBaseUrl: config?.publication.metaGraphBaseUrl });
  const linkedInSandboxProvider = createLinkedInSandboxProvider();
  const xSandboxProvider = createXSandboxProvider();
  // O provider precisa renovar o token antes de publicar, mas o serviço OAuth só nasce adiante
  // (depende da governança de credenciais) — daí a referência tardia resolvida no momento da chamada.
  let tiktokOAuthServiceRef: TikTokOAuthService | undefined;
  const tiktokProvider = new TikTokContentPostingProvider(
    { apiBaseUrl: config?.publication.tiktokApiBaseUrl },
    fetch,
    (input) => (tiktokOAuthServiceRef ? tiktokOAuthServiceRef.refresh(input) : Promise.resolve(undefined)),
  );
  // O provider precisa renovar o Page Access Token antes de publicar, mas o serviço OAuth só nasce
  // adiante (depende da governança de credenciais) — daí a referência tardia, igual ao TikTok.
  let metaInstagramOAuthServiceRef: MetaInstagramOAuthService | undefined;
  const metaRefresh = (input: { tenantId: string; workspaceId: string; credentialReferenceId: string }) =>
    metaInstagramOAuthServiceRef ? metaInstagramOAuthServiceRef.refresh(input) : Promise.resolve(undefined);
  // Carrossel: a Meta baixa cada imagem antes de responder — 15 s por chamada estourou em 28/11 (o Instagram ficou
  // sem o post e o resultado "desconhecido" não repete). 60 s por chamada e até 30 s de processamento da mídia.
  const metaTiming = { timeoutMs: 60_000, containerPollAttempts: 15, containerPollIntervalMs: 2_000 };
  const instagramProvider = new MetaContentPostingProvider("instagram", { graphBaseUrl: config?.publication.metaGraphBaseUrl, ...metaTiming }, fetch, metaRefresh);
  const facebookProvider = new MetaContentPostingProvider("facebook", { graphBaseUrl: config?.publication.metaGraphBaseUrl, ...metaTiming }, fetch, metaRefresh);
  let kwaiOAuthServiceRef: KwaiOAuthService | undefined;
  const kwaiProvider = new KwaiContentPostingProvider(
    { appId: config?.publication.kwaiAppId, apiBaseUrl: config?.publication.kwaiApiBaseUrl },
    fetch,
    (input) => (kwaiOAuthServiceRef ? kwaiOAuthServiceRef.refresh(input) : Promise.resolve(undefined)),
  );
  let youtubeOAuthServiceRef: YouTubeOAuthService | undefined;
  const youtubeProvider = new YouTubeContentPostingProvider(
    { apiBaseUrl: config?.publication.youtubeApiBaseUrl, uploadBaseUrl: config?.publication.youtubeUploadBaseUrl },
    fetch,
    (input) => (youtubeOAuthServiceRef ? youtubeOAuthServiceRef.refresh(input) : Promise.resolve(undefined)),
  );
  const publicationProviderAdapters: readonly PublicationProviderAdapterPort[] = [
    ...publicationProviders,
    ...(config?.publication.metaPagesSandboxEnabled ? [metaPagesSandboxProvider] : []),
    linkedInSandboxProvider,
    xSandboxProvider,
    ...(config?.publication.tiktokEnabled ? [tiktokProvider] : []),
    ...(config?.publication.kwaiEnabled ? [kwaiProvider] : []),
    ...(config?.publication.youtubeEnabled ? [youtubeProvider] : []),
    ...(config?.publication.metaInstagramEnabled ? [instagramProvider, facebookProvider] : []),
  ];
  const publicationProviderRegistry = createDefaultPublicationProviderRegistry(publicationProviderAdapters);
  const tiktokRequiredScopes = config?.publication.tiktokScopes.length
    ? config.publication.tiktokScopes
    : TIKTOK_REQUIRED_SCOPES;
  const providerRequiredScopes = {
    ...PROVIDER_REQUIRED_SCOPES,
    tiktok: tiktokRequiredScopes,
    youtube: config?.publication.youtubeScopes.length ? config.publication.youtubeScopes : YOUTUBE_REQUIRED_SCOPES,
  };

  // Sprint 26 — Provedores de IA de mídia (imagem/vídeo). Mesma filosofia da chave dinâmica da
  // Anthropic (`AnthropicAiModelProvider.getApiKey`): quando há Postgres real, a chave configurada
  // pelo painel admin (`ai_providers.secret_reference`, via `secretManager`) tem prioridade sobre a
  // variável de ambiente — permite trocar/ligar sem restart.
  const resolveMediaProviderKey = (envKey: string | undefined, secretReference: string) => async (): Promise<string | undefined> => {
    const stored = await secretManager.get(secretReference).catch(() => undefined);
    const storedKey = stored?.value?.apiKey;
    return storedKey ?? envKey;
  };
  const openaiImageProvider = new OpenAiImageProviderAdapter({
    enabled: config?.mediaProviders.openaiEnabled ?? false,
    apiBaseUrl: config?.mediaProviders.openaiApiBaseUrl,
    getApiKey: resolveMediaProviderKey(config?.mediaProviders.openaiApiKey, "ai-provider:openai"),
    persistGeneratedImage: async ({ base64, tenantId }) => {
      const result = await objectStorage.put({
        key: `ai-generated/${tenantId}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.png`,
        body: Buffer.from(base64, "base64"),
        contentType: "image/png",
      });
      return result.url;
    },
  });
  const removeImageBackground = (input: { imageBuffer: Buffer; contentType: string }) =>
    removeImageBackgroundViaAI(
      { apiBaseUrl: config?.mediaProviders.openaiApiBaseUrl, getApiKey: resolveMediaProviderKey(config?.mediaProviders.openaiApiKey, "ai-provider:openai"), modelId: config?.mediaProviders.openaiImageModel },
      input,
    );
  const imageDescriber = new OpenAiVisionDescriber({
    apiBaseUrl: config?.mediaProviders.openaiApiBaseUrl,
    getApiKey: resolveMediaProviderKey(config?.mediaProviders.openaiApiKey, "ai-provider:openai"),
  });
  // Reference Intelligence — extração ESTRUTURADA de fatos de referência (produto, preço,
  // desconto, oferta), separada de `imageDescriber` (que só produz prosa de estilo visual). Mesma
  // config/credencial, provider distinto por ter contrato de saída (JSON estruturado) diferente.
  const referenceIntelligenceExtractor = new OpenAiReferenceIntelligenceExtractor({
    apiBaseUrl: config?.mediaProviders.openaiApiBaseUrl,
    getApiKey: resolveMediaProviderKey(config?.mediaProviders.openaiApiKey, "ai-provider:openai"),
  });
  // Repair Loop (Rodada 2, Fatia 3) — checagem barata de oclusão semântica (rosto/olhos/mãos/
  // produto cobertos por um elemento comercial), rodada DENTRO do próprio pipeline visual antes
  // de finalizar o artefato. Mesmo critério do registro oficial do Lucas (`semantic-occlusion.
  // types.ts`), transporte HTTP próprio porque o execution handler não tem `IcaroBrainPort`.
  const semanticOcclusionChecker = new OpenAiSemanticOcclusionChecker({
    apiBaseUrl: config?.mediaProviders.openaiApiBaseUrl,
    getApiKey: resolveMediaProviderKey(config?.mediaProviders.openaiApiKey, "ai-provider:openai"),
  });
  const googleVeoProvider = new GoogleVeoProviderAdapter({
    enabled: config?.mediaProviders.googleEnabled ?? false,
    apiBaseUrl: config?.mediaProviders.googleApiBaseUrl,
    getApiKey: resolveMediaProviderKey(config?.mediaProviders.googleApiKey, "ai-provider:google"),
  });
  const aiMediaProviderAdapters: readonly AiMediaProviderAdapterPort[] = [openaiImageProvider, googleVeoProvider];

  // Ponte real para os skills (Sofia/Bianca/Pedro) rodarem via HTTP — antes disso, nenhuma
  // dependência era passada para `buildExecutionHandlerResolver` e Pedro caía num Proxy que
  // lançava erro no primeiro uso ("IcaroBrainPort não configurado"). `valentina`/`clara` usam
  // armazenamento em JSON (mesma classe que a CLI já usa), dentro do volume de uploads já
  // existente — sem infraestrutura nova. `icaro` reaproveita o `openaiImageProvider` já wireado
  // acima (chave/objectStorage já resolvidos) via `OpenAiIcaroImageProvider`.
  const tenantDataDir = join(config?.objectStorage?.localDir ?? "./data", "vorix-tenant-data");
  const valentinaRepository = new LocalJsonValentinaTenantRepository(join(tenantDataDir, "tenants.json"));
  const valentina = new ValentinaTenantManager({ repository: valentinaRepository });
  const clara = new ClaraKnowledgeCenter({
    repository: new LocalJsonClaraKnowledgeRepository(join(tenantDataDir, "knowledge.json")),
  });
  // Sem o Provider de texto, João/Maria/Lucas nunca tinham NENHUM Provider que respondesse
  // "analysis"/"text_generation"/"review" — só "image_generation" (Pedro) estava registrado. João
  // degrada bem sem IA, mas Maria exige Ícaro (não é opcional na Skill dela): sem isto, toda
  // chamada de copy_generation no grafo `content_request-visual-only-v2` falhava sempre.
  // `costLedger` fecha um gap encontrado na auditoria "GPT como motor criativo único": até aqui,
  // NENHUMA chamada de IA das Skills (João/Maria/Bianca/Pedro/Lucas/Sofia) ficava registrada em
  // lugar nenhum além de memória — perdida a cada reinício. Com Postgres disponível, cada chamada
  // completa vira uma linha em `icaro_ai_calls` (ver `postgres-icaro-cost-ledger.ts`), dando uma
  // baseline real de custo/latência do motor legado antes do corte para o motor GPT.
  const icaroCostLedger = repositories.pool
    ? new PostgresIcaroCostLedger(repositories.pool, { brain: "legacy" })
    : new InMemoryIcaroCostLedger();
  // `logger` persiste só as ações de log com diagnóstico real (Timeout/Error) em
  // `icaro_ai_call_errors` — ver `postgres-icaro-logger.ts`. Complementa `costLedger`, que só
  // guarda status/custo/latência agregados, nunca o motivo de uma falha.
  const icaroLogger = repositories.pool
    ? new PostgresIcaroLogger(repositories.pool, { brain: "legacy" })
    : new InMemoryIcaroLogger();
  const icaro = new IcaroAIBrain({
    providers: [
      new OpenAiIcaroImageProvider(openaiImageProvider, { modelId: config?.mediaProviders.openaiImageModel }),
      new OpenAiIcaroTextProvider({
        apiBaseUrl: config?.mediaProviders.openaiApiBaseUrl,
        getApiKey: resolveMediaProviderKey(config?.mediaProviders.openaiApiKey, "ai-provider:openai"),
      }),
    ],
    costLedger: icaroCostLedger,
    logger: icaroLogger,
  });
  // Módulo de Quality Feedback (`src/application/quality-feedback/*`) já existia mas nunca tinha
  // sido ligado à API/produção — só CLI. Reaproveitado aqui em vez de criar um mecanismo novo,
  // tanto para o endpoint de rejeição estruturada quanto para alimentar a memória editorial
  // (`getRecentRejectionSignalsForWorkspace`).
  const qualityFeedback = createQualityFeedbackCenter({ repository: repositories.qualityFeedbackRepository });
  const contentGenerationHistory = repositories.contentGenerationHistoryRepository;
  // Migração "GPT como motor criativo único" (PR 6/9) — segunda instância do Ícaro, FISICAMENTE
  // separada de `icaro` acima: providers próprios (texto configurado explicitamente para
  // "gpt-4o", nunca o "gpt-4o-mini" padrão da instância legada) e ledger/logger com
  // `brain: "creative"`, para nunca misturar custo/latência do motor novo com o legado em
  // `icaro_ai_calls`. Duas instâncias = fisicamente impossível o diretor criativo cair no modelo
  // econômico "por conveniência".
  const creativeIcaroCostLedger = repositories.pool
    ? new PostgresIcaroCostLedger(repositories.pool, { brain: "creative" })
    : new InMemoryIcaroCostLedger();
  const creativeIcaroLogger = repositories.pool
    ? new PostgresIcaroLogger(repositories.pool, { brain: "creative" })
    : new InMemoryIcaroLogger();
  const creativeIcaro = new IcaroAIBrain({
    providers: [
      new OpenAiCreativeImageProvider(openaiImageProvider, { modelId: config?.mediaProviders.openaiImageModel, fastModelId: config?.mediaProviders.openaiImageFastModel, quality: config?.mediaProviders.openaiImageQuality, complexity: config?.mediaProviders.openaiImageComplexity }),
      new OpenAiIcaroTextProvider({
        apiBaseUrl: config?.mediaProviders.openaiApiBaseUrl,
        getApiKey: resolveMediaProviderKey(config?.mediaProviders.openaiApiKey, "ai-provider:openai"),
        modelId: "gpt-4o",
      }),
    ],
    costLedger: creativeIcaroCostLedger,
    logger: creativeIcaroLogger,
  });
  // Leitura de TEXTO por visão do motor criativo (scan da base da IA, inventário do screenshot):
  // instância dedicada com `VISION_TEXT_MODEL_ID`, mesmo ledger/log de custo do motor. O gpt-4o
  // (diretor/gate) recusa de forma sistemática transcrever texto de algumas bases; gpt-4.1 não.
  const visionTextBrain = new IcaroAIBrain({
    providers: [
      new OpenAiIcaroTextProvider({
        apiBaseUrl: config?.mediaProviders.openaiApiBaseUrl,
        getApiKey: resolveMediaProviderKey(config?.mediaProviders.openaiApiKey, "ai-provider:openai"),
        modelId: VISION_TEXT_MODEL_ID,
      }),
    ],
    costLedger: creativeIcaroCostLedger,
    logger: creativeIcaroLogger,
  });
  // Módulo Instagram DM Automation (Fase 5) — instância DEDICADA de `OpenAiIcaroTextProvider`,
  // nunca `icaro`/`creativeIcaro` acima (mesmo raciocínio: nunca misturar custo/contexto entre
  // papéis). Chamada direta em `generateAiDmReply`, sem passar pelo `IcaroAIBrain` — não há
  // tarefa multi-provider pra rotear numa resposta avulsa de DM.
  const instagramDmAiReplyProvider: AIProviderPort = new OpenAiIcaroTextProvider({
    apiBaseUrl: config?.mediaProviders.openaiApiBaseUrl,
    getApiKey: resolveMediaProviderKey(config?.mediaProviders.openaiApiKey, "ai-provider:openai"),
  });
  const readCreativeImageDimensions = async (buffer: Buffer): Promise<{ width?: number; height?: number }> => {
    const metadata = await sharp(buffer).metadata();
    return { width: metadata.width, height: metadata.height };
  };
  // Migração "Prompt Persistente de Produção + Materiais com Contexto para o GPT" — resolve o
  // Prompt de Produção/Diretrizes Criativas do workspace, sempre best-effort (nunca derruba a
  // geração por falha de leitura; ausência = workspace sem configuração ainda, nunca inventado).
  const resolveProductionSettings = async (workspaceId: string) =>
    repositories.productionSettingsRepository.getByWorkspace(workspaceId).catch(() => undefined);
  // Lista os materiais reais (com arquivo) da Asset Library do workspace, já com URL pública
  // resolvida — a seleção de QUAIS são relevantes para o pedido atual acontece em
  // `select-brand-materials.ts`, nunca aqui (este resolver só lista o que existe).
  //
  // Achado ao vivo (cliente real): `materialType` é aditivo (ver `asset-library.model.ts`) — um
  // asset cadastrado como logo ANTES da migração "Marca & Materiais" (ou via qualquer fluxo que só
  // seta `kind: "logo"`, ex.: `LogoConfigCard` antes desta correção) nunca teve `materialType`
  // preenchido. `select-brand-materials.ts` só reconhece `materialType === "logo_principal"/
  // "logo_secundaria"` para incluir a logo automaticamente — sem esse campo, a logo aparece como
  // "configurada" em toda a UI (que checa só `kind`), mas o motor GPT real nunca a recebe, e a
  // peça gerada sai sem nenhuma logo, em silêncio. Backfill aqui (nunca em `select-brand-
  // materials.ts`, que deve continuar puro/alheio a `AssetKind`): `kind: "logo"` sem `materialType`
  // próprio conta como "logo_principal" — nunca sobrescreve um `materialType` já definido
  // explicitamente (ex.: alguém marcou de propósito como "logo_secundaria").
  // Brand Profile estruturado: logos só da Asset Library do próprio workspace; paleta sugerida lida
  // do storage por CHAVE (nunca por HTTP).
  const brandIdentityService = new BrandIdentityService({
    brandVisualProfileRepository: repositories.brandVisualProfileRepository,
    assetLibraryRepository: repositories.assetLibraryRepository,
    resolveAssetUrl: (objectKey) => objectStorage.resolvePublicUrl(objectKey),
    extractPalette: objectStorage.read
      ? async (objectKey) => extractLogoPalette(await objectStorage.read!(objectKey, { maxBytes: 10 * 1024 * 1024 }))
      : undefined,
  });
  const resolveBrandIdentity = (workspaceId: string) => brandIdentityService.resolveForCreative(workspaceId);
  const resolveBrandMaterials = async (workspaceId: string) => {
    const library = await repositories.assetLibraryRepository.getLibraryByWorkspace(workspaceId).catch(() => undefined);
    if (!library) return [];
    const assets = await repositories.assetLibraryRepository.listAssets(library.id).catch(() => []);
    return assets
      .filter((asset) => asset.status === "active" && asset.storageRef)
      .map((asset) => {
        let url: string | undefined;
        try {
          url = asset.storageRef ? objectStorage.resolvePublicUrl(asset.storageRef.objectKey) : undefined;
        } catch {
          url = undefined;
        }
        const materialType = asset.materialType ?? (asset.kind === "logo" ? "logo_principal" : undefined);
        return {
          id: asset.id,
          name: asset.name,
          materialType,
          usagePriority: asset.usagePriority,
          aiInstructions: asset.aiInstructions,
          usageRule: asset.usageRule,
          url,
        };
      });
  };
  // Migração "Prompt Persistente de Produção" (achado numa autorrevisão) — fecha o gap que
  // deixava `resolveBrandProfile` fora do wiring: `workspaceRepository.getById` resolve o
  // `tenantId` real do workspace (Clara é indexada por `clientId`≈`tenantId`, nunca por
  // `workspaceId` diretamente), e a partir daí reaproveita EXATAMENTE a mesma porta Clara já usada
  // por `ensureHouseBrandContext`/`ensureHouseIdentityContext` acima — nunca uma segunda fonte de
  // perfil de marca. Best-effort em cada leitura (best-effort agregado, não por módulo individual,
  // de propósito: um erro real do Clara para este tenant deveria mesmo derrubar o perfil inteiro
  // em vez de devolver um perfil parcialmente corrompido sem se saber).
  const resolveBrandProfile = async (workspaceId: string): Promise<CreativeBrandProfile | undefined> => {
    const workspace = await repositories.workspaceRepository.getById(workspaceId).catch(() => undefined);
    if (!workspace) return undefined;
    const clientId = workspace.tenantId;

    const [brandRecords, identityRecords, businessRecords, audienceRecords, productRecords] = await Promise.all([
      clara.list({ clientId, module: "BrandContext", status: "active" }).catch(() => []),
      clara.list({ clientId, module: "IdentityContext", status: "active" }).catch(() => []),
      clara.list({ clientId, module: "BusinessContext", status: "active" }).catch(() => []),
      clara.list({ clientId, module: "AudienceContext", status: "active" }).catch(() => []),
      clara.list({ clientId, module: "ProductContext", status: "active" }).catch(() => []),
    ]);

    // Perfil da Marca é POR WORKSPACE: os registros da Clara são keyed por tenant (clientId), então
    // o workspace dono é guardado no próprio payload (`workspaceId`). Cada módulo editável pega o
    // registro DESTE workspace — nunca o `[0]` do tenant, que vazaria a marca de um workspace para
    // os outros do mesmo tenant. Registros antigos sem `workspaceId` (bootstrap genérico da casa)
    // ficam de fora de propósito: ou são o preenchimento genérico (já filtrado), ou foram migrados.
    const forWorkspace = <TPayload>(records: typeof brandRecords): TPayload | undefined =>
      records.find((record) => (record.payload as { workspaceId?: string }).workspaceId === workspaceId)?.payload as TPayload | undefined;
    const brand = forWorkspace<{ brandName?: string; positioning?: string; toneOfVoice?: string }>(brandRecords);
    // Identidade visual derivada da logo: só a DESTE workspace (o registro antigo do tenant vazava a logo/cores de
    // outra marca do mesmo tenant).
    const legacyIdentity = identityRecords.filter((record) => !(record.payload as { workspaceId?: string }).workspaceId);
    const singleWorkspace = legacyIdentity.length > 0 && (await repositories.workspaceRepository.listByTenant(clientId).catch(() => [])).length === 1;
    const identity = forWorkspace<{ colors?: string[]; imageStyle?: string; logoUri?: string }>(identityRecords)
      ?? (singleWorkspace ? legacyIdentity[0]?.payload as { colors?: string[]; imageStyle?: string; logoUri?: string } | undefined : undefined);
    const business = forWorkspace<{ description?: string }>(businessRecords);
    const audience = forWorkspace<{ targetAudience?: string }>(audienceRecords);
    const workspaceProducts = productRecords.filter((record) => (record.payload as { workspaceId?: string }).workspaceId === workspaceId);
    const productsOrServices = workspaceProducts
      .map((record) => (record.payload as { productName?: string; serviceName?: string }).productName ?? (record.payload as { productName?: string; serviceName?: string }).serviceName)
      .filter((name): name is string => Boolean(name));
    const differentiators = workspaceProducts.flatMap((record) => (record.payload as { differentiators?: string[] }).differentiators ?? []);

    // Achado ao vivo numa autorrevisão: `BrandContext.brandName` é SEMPRE o literal "Vorix" nesta
    // base de código — `ensureHouseBrandContext` (acima) escreve esse valor incondicionalmente,
    // nunca o nome real do cliente. Nunca surfar isto como se fosse o nome real da marca —
    // `buildCreativeContext` já usa `input.brandName` (vindo do briefing real) como o nome
    // correto; aqui só `positioning` pode ser real, e só quando não for mais o texto genérico do
    // bootstrap (`GENERIC_BRAND_POSITIONING`, escrito quando ainda não há descrição derivada de
    // logo real). Pelo mesmo motivo, `colors`/`imageStyle` só são reais quando `identity.logoUri`
    // existe — sem logo real, `ensureHouseIdentityContext` grava cores/estilo neutros fixos, nunca
    // identidade visual de verdade — surfar esses valores fixos como "identidade da marca" seria
    // apresentar preenchimento genérico como fato decidido.
    const hasRealPositioning = Boolean(brand?.positioning) && brand?.positioning !== GENERIC_BRAND_POSITIONING;
    const hasRealVisualIdentity = Boolean(identity?.logoUri);
    // Mesmo problema do `positioning`: `ensureHouseBrandContext` grava `toneOfVoice` genérico
    // incondicionalmente (achado nesta migração "Marca & Materiais") — nunca surfar como se a
    // marca tivesse de fato definido um tom de voz.
    const hasRealToneOfVoice = Boolean(brand?.toneOfVoice) && brand?.toneOfVoice !== GENERIC_BRAND_TONE_OF_VOICE;

    if (!hasRealPositioning && !hasRealVisualIdentity && !hasRealToneOfVoice && !business && !audience && productsOrServices.length === 0 && differentiators.length === 0) return undefined;

    return {
      positioning: hasRealPositioning ? brand?.positioning : undefined,
      toneOfVoice: hasRealToneOfVoice ? brand?.toneOfVoice : undefined,
      businessDescription: business?.description,
      targetAudience: audience?.targetAudience,
      productsOrServices: productsOrServices.length > 0 ? productsOrServices : undefined,
      differentiators: differentiators.length > 0 ? differentiators : undefined,
      brandColors: hasRealVisualIdentity ? identity?.colors : undefined,
      visualIdentityNotes: hasRealVisualIdentity ? identity?.imageStyle : undefined,
    };
  };

  /** Migração "Marca & Materiais" — grava os campos editáveis do Perfil da Marca reusando
   * EXATAMENTE o mesmo mecanismo de `ensureHouseBrandContext`/Clara (create/update por módulo),
   * nunca uma segunda fonte de verdade. Corrige na origem o vazamento de `brandName: "Vorix"`: se
   * o registro ainda tem o valor genérico do bootstrap, uma edição real do usuário já substitui
   * pelo nome real do workspace. Campos ausentes do patch preservam o valor já existente (merge
   * parcial, nunca reseta o que não foi editado). */
  const updateBrandProfile = async (
    workspaceId: string,
    patch: { positioning?: string; toneOfVoice?: string; businessDescription?: string; targetAudience?: string; differentiators?: string[] },
  ): Promise<void> => {
    const workspace = await repositories.workspaceRepository.getById(workspaceId);
    if (!workspace) throw new Error("WORKSPACE_NOT_FOUND: workspace inexistente.");
    const clientId = workspace.tenantId;
    const audit = { actor: { id: "human", type: "human" as const }, reason: "Edição manual do Perfil da Marca (Marca & Materiais)." };

    // Cada módulo pega o registro DESTE workspace (não o `[0]` do tenant) — é o que torna o Perfil
    // da Marca por-workspace. Grava sempre `workspaceId` no payload.
    const forWorkspace = (records: Awaited<ReturnType<typeof clara.list>>) =>
      records.find((record) => (record.payload as { workspaceId?: string }).workspaceId === workspaceId);

    if (patch.positioning !== undefined || patch.toneOfVoice !== undefined) {
      const records = await clara.list({ clientId, module: "BrandContext", status: "active" });
      const existing = forWorkspace(records);
      const current = existing?.payload as { brandName?: string; positioning?: string; toneOfVoice?: string } | undefined;
      const payload = {
        clientId,
        workspaceId,
        brandName: current?.brandName && current.brandName !== "Vorix" ? current.brandName : workspace.name,
        positioning: patch.positioning ?? current?.positioning,
        toneOfVoice: patch.toneOfVoice ?? current?.toneOfVoice,
      };
      if (existing) await clara.update({ id: existing.id, patch: payload, audit });
      else await clara.create({ module: "BrandContext", title: "Identidade de marca", payload, audit });
    }

    if (patch.businessDescription !== undefined) {
      const records = await clara.list({ clientId, module: "BusinessContext", status: "active" });
      const existing = forWorkspace(records);
      const current = existing?.payload as { businessName?: string; description?: string } | undefined;
      const payload = { clientId, workspaceId, businessName: current?.businessName ?? workspace.name, description: patch.businessDescription };
      if (existing) await clara.update({ id: existing.id, patch: payload, audit });
      else await clara.create({ module: "BusinessContext", title: "Sobre o negócio", payload, audit });
    }

    if (patch.targetAudience !== undefined && patch.targetAudience.trim().length > 0) {
      const records = await clara.list({ clientId, module: "AudienceContext", status: "active" });
      const existing = forWorkspace(records);
      const payload = { clientId, workspaceId, targetAudience: patch.targetAudience };
      if (existing) await clara.update({ id: existing.id, patch: payload, audit });
      else await clara.create({ module: "AudienceContext", title: "Público-alvo", payload, audit });
    }

    // Diferenciais ficam num registro `ProductContext` DEDICADO (title "Diferenciais", sem
    // productName/serviceName) — `resolveBrandProfile` agrega `differentiators` de todo
    // ProductContext, então este registro surfa os diferenciais SEM entrar na lista de produtos.
    // Editar substitui a lista inteira deste registro (nunca duplica).
    if (patch.differentiators !== undefined) {
      const cleaned = patch.differentiators.map((item) => item.trim()).filter((item) => item.length > 0);
      const records = await clara.list({ clientId, module: "ProductContext", status: "active" });
      const dedicated = records.find((record) => {
        const data = record.payload as { workspaceId?: string; productName?: string; serviceName?: string; differentiators?: string[] };
        return data.workspaceId === workspaceId && (record.title === "Diferenciais" || (Array.isArray(data.differentiators) && !data.productName && !data.serviceName));
      });
      const payload = { clientId, workspaceId, description: "Diferenciais da marca cadastrados no Perfil da Marca.", differentiators: cleaned };
      if (dedicated) await clara.update({ id: dedicated.id, patch: payload, audit });
      else if (cleaned.length > 0) await clara.create({ module: "ProductContext", title: "Diferenciais", payload, audit });
    }
  };
  // Deps exclusivas do motor GPT (`build-execution-handler-resolver.ts`, só lido quando
  // `creativeEngineGptEnabled` está ligado).
  const gptCreativeEngineDeps = {
    creativeBrain: creativeIcaro,
    visionTextBrain,
    objectStorage,
    screenshotTextInventoryStore: repositories.screenshotTextInventoryStore,
    compositeLogo: compositeLogoOntoImage,
    compositeScreenshot: compositeScreenshotIntoDeviceMockup,
    renderTextZones: renderCreativePlanTextZones,
    renderEditorialCreative,
    preflightEditorialAsset,
    referenceAssetResolver,
    computeAssetSuitability: computeAssetSuitabilityScore,
    readImageDimensions: readCreativeImageDimensions,
    measureImageAlpha: measureImageAlphaCoverage,
    flattenImageForVision,
    computeRegionPixelStats,
    applyLocalBlur,
    applyLocalScrim,
    extractRegionBuffer,
    resolveRecentHistory: async (workspaceId: string, limit?: number) => {
      const entries = await contentGenerationHistory.getRecentForWorkspace(workspaceId, limit);
      return entries.map((entry) => ({ headline: entry.headline, cta: entry.cta, visualConcept: entry.visualConcept }));
    },
    referenceIntelligenceExtractor,
    creativeEngineRunRepository: repositories.creativeEngineRunRepository,
    creativeEngineEntitlementRepository: repositories.creativeEngineEntitlementRepository,
    executionRepository: repositories.executionRepository,
    workspaceRepository: repositories.workspaceRepository,
    userRepository: identityRepositories?.userRepository,
    membershipRepository: identityRepositories?.membershipRepository,
    editorialExperimentalEnabled: executionFeatureFlags.creativeEngineEditorialExperimentalEnabled,
    editorialExperimentalQaAllowlist: config?.execution.creativeEngineEditorialExperimentalQaAllowlist ?? [],
    resolveProductionSettings,
    resolveBrandMaterials,
    resolveBrandProfile,
    resolveBrandIdentity,
  };
  const createExecutionHandlerResolver = () =>
    buildExecutionHandlerResolver({
      featureFlags: executionFeatureFlags,
      runtimeDependencies: { valentina, clara, icaro },
      runtimeRepository: repositories.runtimeRepository,
      preparedCommandRepository: repositories.preparedCommandRepository,
      contentGenerationHistory,
      qualityFeedback,
      clara,
      objectStorage,
      referenceAssetResolver,
      ensureBrandVisualProfile,
      semanticOcclusionChecker,
      gptCreativeEngine: gptCreativeEngineDeps,
    });
  // `ValentinaTenantManager.createTenant` sempre gera um `id` novo (nunca aceita um `id`
  // explícito) — mas os skills reais (Pedro/Sofia/Bianca...) chamam
  // `valentina.getClientContext(input.tenantId)` usando o tenantId REAL da plataforma (o mesmo
  // de `principal.tenantId`), que precisa bater exatamente com `TenantRecord.id`. Por isso este
  // bootstrap grava o registro direto no repositório (que aceita `save(record)` com `id` livre)
  // em vez de passar por `createTenant`. Idempotente — não faz nada se o registro já existir.
  const ensureHouseTenantProfile = async (tenantId: string, workspaceId: string): Promise<void> => {
    await ensureHouseValentinaProfile(tenantId);
    await ensureHouseBrandContext(tenantId, workspaceId);
    await ensureHouseIdentityContext(tenantId, workspaceId);
  };
  // Resolve a logo cadastrada em Materiais (Asset Library, `kind: "logo"`) do workspace — usada
  // para descrever a marca de verdade (estilo, cores) em vez de um placeholder genérico, ver
  // `ensureHouseBrandContext`/`ensureHouseIdentityContext` abaixo. `AssetStorageRef` nunca guarda
  // a URL em si (decisão obrigatória do domínio), só `objectKey` — por isso a resolução via
  // `objectStorage.resolvePublicUrl`. Best-effort: qualquer ausência (sem library, sem logo, sem
  // storageRef) devolve `undefined` em vez de lançar — a geração real nunca deveria falhar só
  // porque a marca ainda não tem logo cadastrada.
  const findLogoAssetUrl = async (workspaceId: string): Promise<string | undefined> => {
    const library = await repositories.assetLibraryRepository.getLibraryByWorkspace(workspaceId);
    if (!library) return undefined;
    const logos = await repositories.assetLibraryRepository.listAssets(library.id, { kind: "logo" });
    const active = logos.find((asset) => asset.status === "active" && asset.storageRef);
    if (!active?.storageRef) return undefined;
    try {
      return objectStorage.resolvePublicUrl(active.storageRef.objectKey);
    } catch {
      return undefined;
    }
  };
  const ensureHouseValentinaProfile = async (tenantId: string): Promise<void> => {
    const existing = await valentinaRepository.findById(tenantId);
    if (existing) return;
    const now = new Date().toISOString();
    await valentinaRepository.save({
      id: tenantId,
      clientId: tenantId,
      displayName: "Vorix",
      status: "active",
      subscriptionStatus: "active",
      plan: "ENTERPRISE",
      planLimits: {
        monthlyAiTokens: "unlimited",
        dailyAiTokens: "unlimited",
        specialists: "all",
        features: "all",
        integrations: "all",
        monthlyPublications: "unlimited",
        monthlyCampaigns: "unlimited",
        monthlyImages: "unlimited",
        monthlyVideos: "unlimited",
      },
      createdAt: now,
      updatedAt: now,
      mainObjectives: [],
      connectedSocialNetworks: [],
      integrations: {},
      credits: { addedAiTokens: 0, consumedExtraAiTokens: 0, availableExtraAiTokens: 0 },
      usage: { monthly: [] },
      enabledSpecialists: "all",
      enabledFeatures: "all",
      permissions: {
        canPublish: true,
        canCreateCampaigns: true,
        canUsePaidAds: true,
        canUseImageGeneration: true,
        canUseVideoGeneration: true,
      },
      settings: { timezone: "America/Sao_Paulo", language: "pt-BR", country: "BR", environment: "production", preferences: {} },
      currentVersion: 1,
      versions: [],
      history: [],
    });
  };
  // Sofia (`sofia-art-direction.skill.ts`, `evaluateVisualContextCompleteness`) recusa gerar
  // direção visual (`status: "needs_more_context"`) se a Clara não tiver NENHUM registro
  // "IdentityContext" nem "BrandContext" para o `clientId` — sem isso a geração real falha sempre,
  // mesmo com tudo mais correto. Bootstrap idempotente do mínimo necessário (um BrandContext
  // genérico), mesmo espírito de `ensureHouseValentinaProfile` acima. NÃO idempotente-para-sempre
  // de propósito: se o registro ainda está com o texto genérico (`GENERIC_BRAND_POSITIONING`) e uma
  // logo passou a existir em Materiais depois da primeira chamada, atualiza uma vez — achado real:
  // o bootstrap tinha rodado antes da logo ser cadastrada e nunca mais olhava de novo.
  const GENERIC_BRAND_POSITIONING = "Plataforma de marketing com IA para pequenos e médios negócios.";
  const GENERIC_BRAND_TONE_OF_VOICE = "claro, direto e confiável";
  const ensureHouseBrandContext = async (tenantId: string, workspaceId: string): Promise<void> => {
    const existing = await clara.list({ clientId: tenantId, module: "BrandContext", status: "active" });
    const currentlyGeneric = existing.length === 0 || (existing[0].payload as { positioning?: string }).positioning === GENERIC_BRAND_POSITIONING;
    const logoUrl = await findLogoAssetUrl(workspaceId);
    if (existing.length > 0 && (!currentlyGeneric || !logoUrl)) return;

    const brandDescription = logoUrl
      ? await imageDescriber.describe(logoUrl, "Descreva esta logo de marca em português: personalidade e sensação transmitida (ex.: moderna, acolhedora, premium), em até 2 frases objetivas. Não descreva cores.")
      : undefined;
    const payload = {
      clientId: tenantId,
      brandName: "Vorix",
      positioning: brandDescription ?? GENERIC_BRAND_POSITIONING,
      toneOfVoice: GENERIC_BRAND_TONE_OF_VOICE,
    };
    const audit = { actor: { id: "system", type: "system" as const }, reason: logoUrl ? "Bootstrap automático a partir da logo cadastrada em Materiais." : "Bootstrap automático do tenant interno para geração real de imagem (sem logo cadastrada ainda)." };
    if (existing.length > 0) {
      await clara.update({ id: existing[0].id, patch: payload, audit });
    } else {
      await clara.create({ module: "BrandContext", title: "Identidade de marca", payload, audit });
    }
  };
  // Bianca (`bianca-social-media-design.skill.ts`, `evaluateDesignContextCompleteness`) exige
  // "IdentityContext" especificamente — diferente de Sofia, não aceita "BrandContext" como
  // alternativa. Pedro (`evaluateVisualContextCompleteness`, mesmo formato de Sofia) também
  // consulta os dois; com ambos os registros seed, os três (Sofia/Bianca/Pedro) passam pelo gate
  // de contexto da Clara.
  const ensureHouseIdentityContext = async (tenantId: string, workspaceId: string): Promise<void> => {
    // POR WORKSPACE (02/12/2026): antes havia UM registro por tenant, sobrescrito com a logo do workspace da vez
    // (pingue-pongue entre marcas, uma chamada de visão a cada troca) e lido por TODAS as marcas do tenant. Agora cada
    // workspace tem o seu (payload.workspaceId); o registro antigo do tenant (sem workspaceId) não é mais lido nem escrito.
    const all = await clara.list({ clientId: tenantId, module: "IdentityContext", status: "active" });
    let existing = all.filter((record) => (record.payload as { workspaceId?: string }).workspaceId === workspaceId);
    // Registro antigo (sem workspaceId) só pode ser herdado quando o tenant tem UM workspace — aí não há outra marca
    // para vazar; é migrado no lugar (ganha o workspaceId) sem nova chamada de visão. Com vários workspaces, ignorado.
    if (!existing.length) {
      const legacy = all.filter((record) => !(record.payload as { workspaceId?: string }).workspaceId);
      if (legacy.length && (await repositories.workspaceRepository.listByTenant(tenantId).catch(() => [])).length === 1) {
        await clara.update({ id: legacy[0]!.id, patch: { workspaceId } as never, audit: { actor: { id: "system", type: "system" as const }, reason: "Identidade visual migrada para o workspace (tenant com um único workspace)." } });
        existing = [legacy[0]!];
      }
    }
    const logoUrl = await findLogoAssetUrl(workspaceId);
    // `logoUri` já guarda a URL usada da última vez — se bate com a atual (ou não há logo ainda),
    // não há nada novo a refletir. Evita rechamar a visão computacional a cada geração depois que
    // já está em dia (custo real de API) e ainda assim se recupera sozinho se uma logo cadastrada
    // depois nunca tiver sido vista.
    if (existing.length > 0 && ((existing[0].payload as { logoUri?: string }).logoUri === logoUrl || !logoUrl)) return;

    let colors = ["#4338CA", "#F5F5F4", "#111827"];
    let imageStyle = "Fotografia limpa e moderna, com boa legibilidade de texto sobreposto.";
    let visualGuidelines = ["Priorizar contraste alto entre texto e fundo.", "Manter identidade consistente entre peças."];

    if (logoUrl) {
      const [colorsText, styleText] = await Promise.all([
        imageDescriber.describe(logoUrl, "Liste de 2 a 4 cores predominantes desta logo, em português, separadas só por vírgula (ex.: azul marinho, branco, dourado). Responda só com a lista, sem mais nada."),
        imageDescriber.describe(logoUrl, "Descreva o estilo visual desta logo/marca em português (ex.: moderno e minimalista, divertido, elegante e sério) em uma frase objetiva."),
      ]);
      const parsedColors = colorsText?.split(",").map((color) => color.trim()).filter(Boolean).slice(0, 5);
      if (parsedColors && parsedColors.length > 0) colors = parsedColors;
      if (styleText) {
        imageStyle = styleText;
        visualGuidelines = [
          `Manter consistência com a identidade visual da marca: ${styleText}`,
          "Reservar uma área visualmente limpa (sem elementos importantes) para a logo poder ser posicionada depois.",
          "Priorizar contraste alto entre texto e fundo.",
        ];
      }
    }

    const payload = { clientId: tenantId, workspaceId, colors, fonts: ["Inter"], imageStyle, visualGuidelines, logoUri: logoUrl };
    const audit = { actor: { id: "system", type: "system" as const }, reason: logoUrl ? "Bootstrap automático a partir da logo cadastrada em Materiais." : "Bootstrap automático do tenant interno para geração real de imagem (sem logo cadastrada ainda)." };
    if (existing.length > 0) {
      await clara.update({ id: existing[0].id, patch: payload, audit });
    } else {
      await clara.create({ module: "IdentityContext", title: "Identidade visual", payload, audit });
    }
  };
  // Brand Visual Profile (Rodada 2, Fatia 2, Prioridade 5) — persistente por WORKSPACE (diferente
  // de IdentityContext/BrandContext acima, que ficam por TENANT), Postgres real
  // (`brand_visual_profiles`, migration 0059). Idempotente-em-repouso: uma vez criado, nunca
  // regenerado do zero a cada publicação — só cria quando ainda não existe. Nunca inventa uma
  // identidade "exagerada": sem logo cadastrada, cai no perfil conservador padrão
  // (`buildConservativeDefaultProfile`, mesmos tons neutros já usados como fallback de
  // `ensureHouseIdentityContext` acima); com logo, marca a origem como `bootstrap_from_logo` (sinal
  // de que HÁ identidade real disponível) sem reextrair cor via visão computacional de novo — evita
  // uma segunda chamada de IA pra um dado que `ensureHouseIdentityContext` já resolveu.
  const ensureBrandVisualProfile = async (workspaceId: string): Promise<BrandVisualProfile> => {
    const existing = await repositories.brandVisualProfileRepository.getByWorkspace(workspaceId);
    if (existing) return existing;
    const logoUrl = await findLogoAssetUrl(workspaceId);
    const now = new Date().toISOString();
    const profile: BrandVisualProfile = {
      ...buildConservativeDefaultProfile(workspaceId, now),
      source: logoUrl ? "bootstrap_from_logo" : "bootstrap_conservative",
    };
    return repositories.brandVisualProfileRepository.upsert(profile);
  };
  const aiMediaProviderRegistry = createDefaultAiMediaProviderRegistry(aiMediaProviderAdapters);

  const publicationSecretStore = new SecretManagerPublicationSecretStore(secretManager);
  // Instagram DM como canal de primeira classe do Inbox (pedido explícito do usuário) — reaproveita
  // a MESMA credencial OAuth de publicação de conteúdo (`publicationRepository`/
  // `publicationSecretStore`, construídos acima), nunca uma pilha de credencial separada.
  const instagramMessagingProvider: MessagingProvider = new InstagramMessagingProvider({
    connectionRepository: repositories.messagingConnectionRepository,
    publicationRepository: repositories.publicationRepository,
    publicationSecretStore,
  });
  const publicationSecretResolver = new CompositePublicationSecretResolver(new StoredPublicationSecretResolver(publicationSecretStore), new FakePublicationSecretResolver());
  const publicationProviderPolicy = new PublicationProviderPolicy(
    { environment: config?.publication.providerEnvironment ?? "sandbox", productionEnabled: config?.publication.productionEnabled ?? false },
    { enabled: config?.publication.canaryEnabled ?? false, providerId: "meta_pages_sandbox", providerIds: config?.publication.canaryProviderIds ?? [], tenantIds: config?.publication.canaryTenantIds ?? [], workspaceIds: config?.publication.canaryWorkspaceIds ?? [] },
  );
  const publicationGovernancePolicy = new PublicationGovernancePolicy(
    { environment: config?.publication.providerEnvironment ?? "sandbox", productionEnabled: config?.publication.productionEnabled ?? false },
    { enabled: config?.publication.canaryEnabled ?? false, providerId: "meta_pages_sandbox", providerIds: config?.publication.canaryProviderIds ?? [], tenantIds: config?.publication.canaryTenantIds ?? [], workspaceIds: config?.publication.canaryWorkspaceIds ?? [] },
  );
  const credentialGovernanceService = new CredentialGovernanceService({
    credentialRepository: repositories.credentialRepository,
    auditRepository: repositories.operationalAuditRepository,
    publicationRepository: repositories.publicationRepository,
    secretStore: publicationSecretStore,
    idGenerator: defaultGovernanceIdGenerator,
    requiredScopes: providerRequiredScopes,
  });
  const complianceService = new ComplianceService({
    credentialRepository: repositories.credentialRepository,
    auditRepository: repositories.operationalAuditRepository,
    publicationRepository: repositories.publicationRepository,
    webhookRepository: repositories.webhookEventRepository,
  });
  const publicationSynchronizationService = new PublicationSynchronizationService({
    webhookRepository: repositories.webhookEventRepository,
    publicationRepository: repositories.publicationRepository,
    auditRepository: repositories.operationalAuditRepository,
    idGenerator: defaultGovernanceIdGenerator,
  });
  const webhookIngestionService = new WebhookIngestionService({
    webhookRepository: repositories.webhookEventRepository,
    synchronizationService: publicationSynchronizationService,
    providerDescriptors: () => publicationProviderRegistry.list(),
    webhookSecrets: {
      ...DEFAULT_WEBHOOK_SECRETS,
      ...definedWebhookSecrets(config?.publication.webhookSecrets ?? {}),
    },
    idGenerator: defaultGovernanceIdGenerator,
  });
  const metaPagesOAuthService = new MetaPagesOAuthService({
    config: {
      enabled: config?.publication.metaPagesSandboxEnabled ?? false,
      appId: config?.publication.metaAppId,
      appSecret: config?.publication.metaAppSecret,
      redirectUri: config?.publication.metaRedirectUri,
      graphBaseUrl: config?.publication.metaGraphBaseUrl,
      scopes: META_PAGES_REQUIRED_SCOPES,
    },
    repository: repositories.publicationRepository,
    secretStore: publicationSecretStore,
    credentialGovernanceService,
  });
  // Estado OAuth compartilhado/persistente (sobrevive a restart, deploy e múltiplas instâncias).
  const oauthStateStore = repositories.pool ? new PostgresOAuthStateStore(repositories.pool) : new InMemoryOAuthStateStore();
  const tiktokOAuthService = new TikTokOAuthService({
    stateStore: oauthStateStore,
    config: {
      enabled: config?.publication.tiktokEnabled ?? false,
      clientKey: config?.publication.tiktokClientKey,
      clientSecret: config?.publication.tiktokClientSecret,
      redirectUri: config?.publication.tiktokRedirectUri,
      apiBaseUrl: config?.publication.tiktokApiBaseUrl,
      authorizeBaseUrl: config?.publication.tiktokAuthorizeBaseUrl,
      scopes: tiktokRequiredScopes,
      environment: config?.publication.providerEnvironment ?? "sandbox",
      pkceEnabled: config?.publication.tiktokPkceEnabled ?? false,
    },
    repository: repositories.publicationRepository,
    secretStore: publicationSecretStore,
    credentialGovernanceService,
  });
  tiktokOAuthServiceRef = tiktokOAuthService;
  const kwaiOAuthService = new KwaiOAuthService({
    config: {
      enabled: config?.publication.kwaiEnabled ?? false,
      appId: config?.publication.kwaiAppId,
      appSecret: config?.publication.kwaiAppSecret,
      redirectUri: config?.publication.kwaiRedirectUri,
      apiBaseUrl: config?.publication.kwaiApiBaseUrl,
      scopes: KWAI_REQUIRED_SCOPES,
      environment: config?.publication.providerEnvironment ?? "sandbox",
    },
    repository: repositories.publicationRepository,
    secretStore: publicationSecretStore,
    credentialGovernanceService,
  });
  kwaiOAuthServiceRef = kwaiOAuthService;
  const youtubeOAuthService = new YouTubeOAuthService({
    stateStore: oauthStateStore,
    config: {
      enabled: config?.publication.youtubeEnabled ?? false,
      clientId: config?.publication.youtubeClientId,
      clientSecret: config?.publication.youtubeClientSecret,
      redirectUri: config?.publication.youtubeRedirectUri,
      apiBaseUrl: config?.publication.youtubeApiBaseUrl,
      scopes: config?.publication.youtubeScopes.length ? config.publication.youtubeScopes : YOUTUBE_REQUIRED_SCOPES,
      environment: config?.publication.providerEnvironment ?? "sandbox",
    },
    repository: repositories.publicationRepository,
    secretStore: publicationSecretStore,
    credentialGovernanceService,
  });
  youtubeOAuthServiceRef = youtubeOAuthService;
  const metaInstagramOAuthService = new MetaInstagramOAuthService({
    stateStore: oauthStateStore,
    config: {
      enabled: config?.publication.metaInstagramEnabled ?? false,
      appId: config?.publication.metaAppId,
      appSecret: config?.publication.metaAppSecret,
      redirectUri: config?.publication.metaInstagramRedirectUri,
      graphBaseUrl: config?.publication.metaGraphBaseUrl,
      loginConfigId: config?.publication.metaLoginConfigId,
      scopes: META_INSTAGRAM_REQUIRED_SCOPES,
    },
    repository: repositories.publicationRepository,
    secretStore: publicationSecretStore,
    credentialGovernanceService,
  });
  metaInstagramOAuthServiceRef = metaInstagramOAuthService;
  const metaAdsOAuthService = new MetaAdsOAuthService({
    config: {
      enabled: config?.metaAds.enabled ?? false,
      appId: config?.metaAds.appId,
      appSecret: config?.metaAds.appSecret,
      redirectUri: config?.metaAds.redirectUri,
      loginConfigId: config?.metaAds.loginConfigId,
      scopes: META_ADS_REQUIRED_SCOPES,
    },
    credentialRepository: repositories.metaAdsCredentialRepository,
    adAccountRepository: repositories.metaAdAccountRepository,
    secretManager,
  });
  const publicationQueue = new InMemoryPublicationQueue();
  const clock = new SystemClock();
  // Central de notificações in-app (réplica adaptada do CMDesk, pedido explícito do usuário) —
  // sempre construído, mesmo racional de `clock`: singleton barato, sem dependência de driver de
  // persistência. Ver `infrastructure/realtime/notification-event-bus.ts` (trade-off in-process,
  // não RabbitMQ, documentado lá).
  const notificationRealtimePublisher = new InProcessNotificationRealtimePublisher();
  // Social Publishing multiprovider (Vorix Marketing): o roteador `social` entra no MESMO registry de
  // Publication — agendamento, outbox, retry e reconciliação continuam sendo os do motor existente.
  // Providers oficiais (Meta/TikTok) ficam registrados, mas desligados por kill switch, homologação e
  // política por tenant até liberação explícita.
  // Aprovação de publicações pelo WhatsApp: a regra é lida na criação da publicação (o serviço completo é
  // montado logo abaixo, depois do módulo social, porque ele aprova/cancela pelas mesmas regras do Marketing).
  const whatsappApprovalRepository = repositories.pool ? new PostgresWhatsappApprovalRepository(repositories.pool) : undefined;
  let whatsappApprovals: WhatsappApprovalService | undefined;
  const social = config?.social.enabled === false ? undefined : createSocialPublishingModule({
    approvalRequired: async (input) => (whatsappApprovals ? whatsappApprovals.requiresApproval(input) : false),
    tenantPublishingAllowed: identityRepositories ? async tenantId => {
      if (config?.solutions?.killSwitches.includes("marketing")) return false;
      const access = await resolveEffectiveEntitlements(identityRepositories, tenantId);
      if (access.readOnly) return false;
      const grants = await identityRepositories.solutionEntitlementRepository.listByTenant(tenantId);
      return grants.some(grant => grant.solutionKey === "marketing" && grant.enabled);
    } : undefined,
    gateway: new SocialGatewayClient(config?.social.gatewayUrl, config?.social.gatewayToken),
    repository: repositories.pool ? new PostgresSocialRepository(repositories.pool) : new InMemorySocialRepository(),
    publicationRepository: repositories.publicationRepository,
    credentials: publicationSecretResolver,
    officialAdapters: {
      ...(config?.publication.metaInstagramEnabled ? { instagram: instagramProvider, facebook: facebookProvider } : {}),
      ...(config?.publication.tiktokEnabled ? { tiktok: tiktokProvider } : {}),
      ...(config?.publication.youtubeEnabled ? { youtube: youtubeProvider } : {}),
    },
    oauth: { meta: () => metaInstagramOAuthServiceRef, tiktok: () => tiktokOAuthServiceRef, youtube: () => youtubeOAuthServiceRef },
    memberships: identityRepositories?.membershipRepository,
    notification: { notificationRepository: repositories.notificationRepository, realtimePublisher: notificationRealtimePublisher },
    auditRepository: repositories.operationalAuditRepository,
    platformDefaults: {
      meta_official: { enabled: config?.social.metaOfficialGlobalEnabled ?? false },
      tiktok_official: { enabled: config?.social.tiktokOfficialGlobalEnabled ?? false },
      // YOUTUBE_ENABLED é a ativação explícita pelo operador; switches gravados prevalecem.
      youtube_official: { enabled: config?.publication.youtubeEnabled ?? false, approved: config?.publication.youtubeEnabled ?? false },
    },
    defaultTimezone: config?.social.defaultTimezone,
    timezoneFor: async ({ tenantId, workspaceId }) => {
      const workspace = await repositories.workspaceRepository.getById(workspaceId);
      return workspace && workspace.tenantId === tenantId ? workspace.settings?.timezone : undefined;
    },
  });
  if (social) publicationProviderRegistry.register(social.router);
  if (social && whatsappApprovalRepository) {
    const socialPosts = social.posts;
    whatsappApprovals = new WhatsappApprovalService({
      repository: whatsappApprovalRepository,
      connections: repositories.messagingConnectionRepository,
      workspaces: repositories.workspaceRepository,
      provider: inboxProvider,
      posts: {
        get: async (input) => {
          const view = await socialPosts.get(input);
          const first = view.destinations[0];
          // Marcação "somente aprovação" gravada no payload de origem pelo piloto (campanha de prova): o pedido
          // registra a decisão e nunca agenda nem publica.
          const { rows: [origin] } = repositories.pool
            ? await repositories.pool.query(`select source_artifacts->0->'payload' as payload from publication_plans where id=$1 and tenant_id=$2 and workspace_id=$3`, [input.postId, input.tenantId, input.workspaceId])
            : { rows: [] as { payload?: Record<string, unknown> }[] };
          const only = origin?.payload && (origin.payload as Record<string, unknown>).approvalOnly === true ? origin.payload as Record<string, unknown> : undefined;
          return { state: view.state, scheduledAt: view.scheduledAt, timezone: view.timezone, caption: first?.caption, networks: [...new Set(view.destinations.map((destination) => destination.network))], media: (first?.media ?? []).map((media) => ({ url: media.url, kind: media.kind, mimeType: media.mimeType })),
            ...(only ? { approvalOnly: {
              ...(typeof only.ideaTitle === "string" ? { ideaTitle: only.ideaTitle } : {}), ...(typeof only.videoVersionId === "string" ? { production: only.videoVersionId } : {}),
              ...(typeof only.durationSeconds === "number" ? { durationSeconds: only.durationSeconds } : {}), ...(typeof only.concept === "string" ? { concept: only.concept } : {}),
              ...(typeof only.videoSha256 === "string" ? { sha256: only.videoSha256 } : {}),
              ...(only.programmatic === true ? { redo: true } : {}),
              // Tipo da peça e marcação de teste (06/12/2026): imagem não é anunciada como vídeo; teste é identificado.
              media: typeof only.videoVersionId === "string" ? "video" as const : "image" as const,
              ...(only.experimental === true ? { experimental: true } : {}),
            } } : {}) };
        },
        approve: (input) => socialPosts.approve(input),
        cancel: (input) => socialPosts.cancel(input),
      },
      loadMedia: async (url) => {
        const response = await fetch(signForExternalPublication(url), { signal: AbortSignal.timeout(20_000) });
        if (!response.ok) throw new Error(`mídia indisponível (${response.status})`);
        return { data: Buffer.from(await response.arrayBuffer()), mimeType: response.headers.get("content-type") ?? "image/jpeg" };
      },
      // Vídeo grande para anexar: link assinado (vale até a publicação, como o das plataformas).
      mediaLink: (url) => signForExternalPublication(url),
      // Aprovada: a pauta deixa de ser "Produzida" (aguardando a decisão) e passa a "Aprovada" (07/12/2026).
      onApproved: async ({ tenantId, workspaceId, publicationId }) => {
        await repositories.pool!.query(`update editorial_ideas i set status='approved', status_changed_at=now(), updated_at=now()
          from publication_plans p where p.id=$1 and p.tenant_id=$2 and p.workspace_id=$3
            and i.tenant_id=p.tenant_id and i.workspace_id=p.workspace_id and i.id = p.source_artifacts->0->'payload'->>'editorialIdeaId'
            and i.status='produced'`, [publicationId, tenantId, workspaceId]);
      },
      // Ideia do Bolsão só vira "feita" se aprovada: reprovada/sem resposta, volta a ficar disponível.
      onNotApproved: async ({ tenantId, workspaceId, publicationId }) => {
        await repositories.pool!.query(`update editorial_ideas i set status='available', status_changed_at=now(), updated_at=now()
          from publication_plans p where p.id=$1 and p.tenant_id=$2 and p.workspace_id=$3
            and i.tenant_id=p.tenant_id and i.workspace_id=p.workspace_id and i.id = p.source_artifacts->0->'payload'->>'editorialIdeaId'
            and i.status in ('approved','produced')`, [publicationId, tenantId, workspaceId]);
      },
      // Somente aprovação: a decisão humana vai para a versão do vídeo (aprovada, ou reprovada com o motivo que
      // orienta a refação direcionada) pelo MESMO caminho da avaliação na tela — nada é agendado nem publicado.
      onApprovalOnlyDecision: async ({ tenantId, workspaceId, publicationId, decision, reason, reviewerUserId }) => {
        const pool = repositories.pool;
        if (!pool) return;
        const { rows: [plan] } = await pool.query(`select source_artifacts->0->'payload'->>'videoVersionId' as version_id from publication_plans where id=$1 and tenant_id=$2 and workspace_id=$3`, [publicationId, tenantId, workspaceId]);
        if (!plan?.version_id) return;
        const { buildVideoProjectsService } = await import("../routes/v1/video-projects.route.js");
        const videos = buildVideoProjectsService({ pool, objectStorage, ...(config?.videoEngine ? { videoEngine: config.videoEngine } : {}) });
        await videos.recordFeedback({ tenantId, workspaceId }, plan.version_id, reviewerUserId, decision === "approve" ? { verdict: "approved", ...(reason ? { note: reason } : {}) } : { verdict: "rejected", note: reason?.trim() || "reprovado pelo WhatsApp sem motivo escrito" });
      },
      // Reprovada com motivo: agenda a refação para o piloto (host), que refaz com o Codex e reenvia para aprovação.
      onRejectedForRedo: async ({ tenantId, workspaceId, publicationId, reason }) => {
        const pool = repositories.pool!;
        const { rows: [plan] } = await pool.query(`select idempotency_key, source_artifacts->0->'payload'->>'editorialIdeaId' as idea_id from publication_plans
          where id=$1 and tenant_id=$2 and workspace_id=$3`, [publicationId, tenantId, workspaceId]);
        if (!plan?.idea_id) return { queued: false };
        // Refação que falhou por motivo do sistema (ou foi substituída) não gasta tentativa do cliente.
        const { rows: [count] } = await pool.query(`select count(*)::int as total from publication_redo_requests where idea_id=$1 and created_at > now() - interval '2 days' and status <> 'failed'`, [plan.idea_id]);
        const attempt = (count?.total ?? 0) + 1;
        if (attempt > MAX_REDO_ATTEMPTS) return { queued: false, attempt };
        // 12h/19h: imagens e carrosséis; 20h: vídeos (Reels) do piloto.
        const slot = String(plan.idempotency_key ?? "").match(/\d{4}-\d{2}-\d{2}T(?:12|19|20):00/)?.[0] ?? null;
        await pool.query(`insert into publication_redo_requests (id, tenant_id, workspace_id, publication_id, idea_id, reason, attempt, slot)
          values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (publication_id) do nothing`,
        [`redo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, tenantId, workspaceId, publicationId, plan.idea_id, boundedReason(reason), attempt, slot]);
        // A pauta fica disponível para o piloto refazer (o rodízio normal não a escolhe enquanto a refação estiver aberta).
        await pool.query(`update editorial_ideas set status='available', status_changed_at=now(), updated_at=now()
          where id=$1 and tenant_id=$2 and workspace_id=$3 and status in ('approved','produced')`, [plan.idea_id, tenantId, workspaceId]);
        // VÍDEO com refação RETIDA (12/12/2026): pausa espelhada pelo piloto (editorial_runtime_flags) ou vídeo que só tem
        // refação manual (experimental / arquitetura unificada). O pedido fica registrado; a mensagem não promete produção.
        const { rows: [hold] } = await pool.query(`select (p.source_artifacts->0->'payload' ? 'videoVersionId') and (
            coalesce((select (value->>'active')::boolean from editorial_runtime_flags where key='video_redo_pause'), false)
            or v.draft #>> '{programmatic,concept,experimental}' is not null or v.draft #>> '{programmatic,concept,redo}' = 'manual'
            or p.source_artifacts->0->'payload'->>'experimental' = 'true') as held
          from publication_plans p left join video_versions v on v.id = p.source_artifacts->0->'payload'->>'videoVersionId'
          where p.id=$1 and p.tenant_id=$2 and p.workspace_id=$3`, [publicationId, tenantId, workspaceId])
          .catch(() => ({ rows: [] as { held?: boolean }[] }));
        return { queued: true, attempt, ...(hold?.held === true ? { held: true } : {}) };
      },
      // Publicada em todas as redes (nenhum destino pendente/falho): a ideia do Bolsão vira "publicada" na hora.
      completePublishedIdeas: async () => {
        const { rowCount } = await repositories.pool!.query(`update editorial_ideas i set status='published', status_changed_at=now(), updated_at=now()
          from publication_plans p where p.state='published' and p.published_at > now() - interval '2 days'
            and coalesce(p.source_artifacts->0->'payload'->>'removedFromNetworksAt', '') = ''
            and i.tenant_id=p.tenant_id and i.workspace_id=p.workspace_id and i.id = p.source_artifacts->0->'payload'->>'editorialIdeaId'
            and i.status in ('available','produced','approved')
            and exists (select 1 from publication_targets t where t.publication_id=p.id)
            and not exists (select 1 from publication_targets t where t.publication_id=p.id and t.status <> 'published')`);
        return rowCount ?? 0;
      },
      idGenerator: () => `wap-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    });
  }
  // Vera — assistente operacional pelo WhatsApp central (12/12/2026). Só existe com VERA_ENABLED=true + número central
  // configurado + Postgres + identidade real; caso contrário fica `undefined` e nada muda no comportamento da Vorix.
  const veraConfig = config?.vera;
  const vera = isVeraActive(veraConfig) && repositories.pool && identityRepositories ? buildVeraService({
    config: veraConfig,
    pool: repositories.pool,
    storage: objectStorage,
    messaging: { provider: inboxProvider, connections: repositories.messagingConnectionRepository },
    identity: {
      users: identityRepositories.userRepository,
      memberships: identityRepositories.membershipRepository,
      workspaces: repositories.workspaceRepository,
      // Separação comercial: a Vera vem com a solução Marketing (não exige o módulo Conversas).
      tenantAllowed: async (tenantId) => {
        if (config?.solutions?.killSwitches.includes("marketing")) return false;
        const grants = await identityRepositories.solutionEntitlementRepository.listByTenant(tenantId);
        return grants.some((grant) => grant.solutionKey === "marketing" && grant.enabled);
      },
    },
    ideas: repositories.editorialIdeaRepository,
    assets: repositories.assetLibraryRepository,
    brand: {
      get: async ({ workspaceId }) => (await resolveBrandProfile(workspaceId)) as Record<string, unknown> | undefined,
      addPermanent: async ({ workspaceId, area, text }) => {
        const current = await resolveBrandProfile(workspaceId);
        const append = (base?: string) => [base?.trim(), text].filter(Boolean).join("\n");
        if (area === "diferenciais") return updateBrandProfile(workspaceId, { differentiators: [...(current?.differentiators ?? []), text] });
        if (area === "publico") return updateBrandProfile(workspaceId, { targetAudience: append(current?.targetAudience) });
        if (area === "posicionamento") return updateBrandProfile(workspaceId, { positioning: append(current?.positioning) });
        return updateBrandProfile(workspaceId, { businessDescription: append(current?.businessDescription) });
      },
    },
    products: {
      list: async ({ tenantId, workspaceId, search }) => (await identityRepositories.productRepository.listByWorkspace({ tenantId, workspaceId, ...(search ? { search } : {}) }))
        .map((product) => ({ id: product.id, name: product.name, ...(product.code ? { code: product.code } : {}), ...(product.category ? { category: product.category } : {}), ...(typeof product.priceCents === "number" ? { priceCents: product.priceCents } : {}), active: product.active })),
    },
    ...(social ? { posts: social.posts } : {}),
    ...(whatsappApprovalRepository ? { approvals: whatsappApprovalRepository } : {}),
    keys: {
      // Chave OFICIAL da Vorix (a mesma do Motor Criativo, com estado e tetos no painel) — validada com gpt-6.2-astra em 12/12.
      openai: async () => veraConfig.openaiApiKey ?? (await secretManager.get(EDITORIAL_OPENAI_SECRET).catch(() => undefined))?.value?.apiKey,
      anthropic: async () => veraConfig.anthropicApiKey,
    },
    ffmpegPath: (() => { try { return resolveFfmpegBinaryPath(); } catch { return undefined; } })(),
    ...(config?.social.defaultTimezone ? { defaultTimezone: config.social.defaultTimezone } : {}),
    log: (message, extra) => console.log(message, extra ? JSON.stringify(extra) : ""),
  }) : undefined;
  const scheduleOccurrenceGenerator = new ScheduleOccurrenceGenerator({
    windowDays: config?.scheduling.occurrenceWindowDays ?? 30,
    maxOccurrencesPerRun: config?.scheduling.maxOccurrencesPerRun ?? 200,
  });
  const scheduleConflictDetector = new ScheduleConflictDetector({
    repository: repositories.schedulingRepository,
    idGenerator: defaultGovernanceIdGenerator,
    conflictWindowMinutes: config?.scheduling.conflictWindowMinutes ?? 30,
  });
  const schedulingPublicationDispatcher = new SchedulingPublicationDispatcher({
    publicationRepository: repositories.publicationRepository,
    credentialRepository: repositories.credentialRepository,
    auditRepository: repositories.operationalAuditRepository,
    providerRegistry: publicationProviderRegistry,
    providerPolicy: publicationProviderPolicy,
    publicationGovernancePolicy,
    secretResolver: publicationSecretResolver,
    queue: publicationQueue,
    providers: publicationProviders,
    idGenerator: defaultGovernanceIdGenerator,
    now: () => clock.now(),
  });
  const schedulingUseCases = new SchedulingUseCases({
    repository: repositories.schedulingRepository,
    publicationRepository: repositories.publicationRepository,
    auditRepository: repositories.operationalAuditRepository,
    clock,
    occurrenceGenerator: scheduleOccurrenceGenerator,
    conflictDetector: scheduleConflictDetector,
    idGenerator: defaultGovernanceIdGenerator,
  });
  const schedulingTemporalDispatcher = new TemporalDispatcher({
    repository: repositories.schedulingRepository,
    dispatcher: schedulingPublicationDispatcher,
    auditRepository: repositories.operationalAuditRepository,
    clock,
    idGenerator: defaultGovernanceIdGenerator,
    leaseMs: config?.scheduling.leaseMs ?? 60_000,
    maxBatch: config?.scheduling.maxBatch ?? 10,
    missedGraceMs: config?.scheduling.missedGraceMs ?? 15 * 60_000,
  });
  const schedulingRecoveryService = new SchedulingRecoveryService({
    repository: repositories.schedulingRepository,
    auditRepository: repositories.operationalAuditRepository,
    clock,
    idGenerator: defaultGovernanceIdGenerator,
    missedGraceMs: config?.scheduling.missedGraceMs ?? 15 * 60_000,
  });
  const schedulingHealthService = new SchedulingHealthService({
    repository: repositories.schedulingRepository,
    publicationRepository: repositories.publicationRepository,
    clock,
    lateThresholdMs: config?.scheduling.lateThresholdMs ?? 15 * 60_000,
  });
  const analyticsMetricRegistry = new AnalyticsMetricRegistry();
  const analyticsDeps = {
    repository: repositories.analyticsRepository,
    auditRepository: repositories.operationalAuditRepository,
    clock,
    metricRegistry: analyticsMetricRegistry,
    idGenerator: defaultGovernanceIdGenerator,
    maxQueryDays: config?.analytics.maxQueryDays ?? 370,
  };
  const analyticsIngestionService = new AnalyticsEventIngestionService(analyticsDeps);
  const analyticsEventConsumer = new AnalyticsEventConsumer(analyticsIngestionService);
  const analyticsQueryService = new AnalyticsQueryService(analyticsDeps);
  const analyticsSnapshotBuilder = new AnalyticsSnapshotBuilder(analyticsDeps);
  const analyticsSnapshotRebuilder = new AnalyticsSnapshotRebuilder(analyticsSnapshotBuilder, repositories.analyticsRepository);
  const analyticsDataQualityService = new AnalyticsDataQualityService(analyticsDeps);
  const analyticsInsightEngine = new AnalyticsInsightEngine(analyticsDeps);
  const analyticsAlertService = new AnalyticsAlertService(analyticsDeps);
  const analyticsExportService = new AnalyticsExportService(analyticsDeps);
  const analyticsRetentionService = new AnalyticsRetentionService(analyticsDeps);
  const analyticsHealthService = new AnalyticsHealthService(analyticsDeps);
  const operationalHealthService = new OperationalHealthService({
    repository: repositories.operationalStateRepository,
    secretManager,
    productionGuard,
    publicationQueue,
    pool: repositories.pool,
    persistenceDriver: config?.persistenceDriver ?? "memory",
    publicationRepository: repositories.publicationRepository,
    schedulingRepository: repositories.schedulingRepository,
    analyticsRepository: repositories.analyticsRepository,
    schedulingHealthService,
    analyticsHealthService,
  });

  // Sem config nenhuma (ex.: alguns testes chamam buildApiContainer() sem argumento) equivale a
  // "noop" por segurança — só uma config REAL carregada via loadApiConfig() pode pedir "jwt"
  // (e loadApiConfig já valida jwtSecret/databaseUrl antes de chegar aqui).

  if (authMode === "jwt") {
    if (!config?.jwtSecret || !config.databaseUrl || !identityRepositories) {
      throw new Error('buildApiContainer: authMode "jwt" exige jwtSecret e databaseUrl configurados.');
    }

    const jwtPort = new JsonWebTokenJwtAdapter(config.jwtSecret);

    // Sprint 25/Fase 2 (migrado na Sprint 26 para crédito fixo por operação) — envolve o AI
    // Gateway real com controle de créditos Vorix por Tenant. Só no modo "jwt" (produção) porque
    // só nesse modo temos os repositórios reais configurados; em "noop"/testes locais o Gateway
    // roda "cru" para não exigir setup extra.
    const creditAccounting = new CreditAccountingService({
      resolveEntitlements: tenantId => resolveEffectiveEntitlements(identityRepositories, tenantId),
      platformBillingRepository: identityRepositories.platformBillingRepository,
      aiProvidersRepository: identityRepositories.aiProvidersRepository,
      idGenerator: (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    });
    const gatedAiGateway = new CreditGatedAiGateway({
      inner: aiGateway,
      creditAccounting,
      now: () => new Date(),
    });
    // Entitlement por solução (Core) — alimenta o guarda da API (`solution-access.middleware.ts`)
    // e `GET /v1/solutions`. Kill switches vêm do ambiente; a concessão por tenant, do banco.
    const solutionAccess = new SolutionAccessService({
      cacheTtlMs: 1000,
      administrativeAccess: async tenantId => (await identityRepositories.platformBillingRepository.getTenantControls?.(tenantId))?.accessMode !== "blocked",
      repository: new PostgresSolutionEntitlementRepository(identityRepositories.pool),
      includedCapabilities:async tenantId=>{const access=await resolveEffectiveEntitlements(identityRepositories,tenantId);return {site:!access.readOnly&&access.capabilities.site};},
      killSwitches: new Set<SolutionKey>((config.solutions?.killSwitches ?? []).map(key=>key==="commerce"?"site":key).filter(isSolutionKey)),
    });
    const siteEngine:SiteEngineDeps={publicBaseDomain:config.sitePublicBaseDomain,repository:identityRepositories.siteRepository,productRepository:identityRepositories.productRepository,productEngineRepository:identityRepositories.productEngineRepository,salesCatalogRepository:identityRepositories.salesCatalogRepository,hasAccess:tenantId=>solutionAccess.hasAccess(tenantId,"site"),canPublish:async tenantId=>!(await resolveEffectiveEntitlements(identityRepositories,tenantId)).readOnly,resolveTxt};
    // Vorix Meetings: repositório próprio, gravações no storage privado do Core, limites
    // comerciais lidos do entitlement da solução `meetings`.
    const meetingPlans: MeetingPlanDeps = {
      plans: new PostgresMeetingPlanRepository(identityRepositories.pool),
      entitlements: new PostgresSolutionEntitlementRepository(identityRepositories.pool),
      now: () => new Date(),
      idGenerator: (prefix) => `${prefix}-${Date.now().toString(36)}-${randomBytes(5).toString("hex")}`,
    };
    const meetings: MeetingUseCaseDeps & { maxUploadBytes: number; zoom?: ZoomIntegration } = {
      // Plano de gravação por franquia: barra gravação/upload/importação nova sem saldo ou sem plano vivo.
      recordingGate: meetingRecordingGate(meetingPlans),
      repository: new PostgresMeetingRepository(identityRepositories.pool),
      media: new ObjectStorageMeetingMedia(objectStorage),
      limitsFor: async (tenantId) => limitsFromEntitlement((await solutionAccess.getEntitlement(tenantId, "meetings"))?.limits),
      features: { realRecordingEnabled: config.meetings?.realRecordingEnabled ?? false },
      idGenerator: (prefix) => `${prefix}-${Date.now().toString(36)}-${randomBytes(5).toString("hex")}`,
      now: () => new Date(),
      maxUploadBytes: config.meetings?.maxUploadBytes ?? 500 * 1024 * 1024,
      // Inteligência/colaboração (modelo de resumo, falantes, links, trechos…) + limite de minutos.
      insights: new PostgresMeetingInsightsRepository(identityRepositories.pool),
      // Zoom (gravações em nuvem): só com o app OAuth configurado.
      ...(config.meetings?.zoom.enabled
        ? {
            zoom: new ZoomIntegration({
              config: config.meetings.zoom,
              secretManager,
              stateSigningKey: createHmac("sha256", config.jwtSecret ?? randomBytes(32).toString("hex")).update("vorix:zoom-oauth-state:v1").digest(),
            }),
          }
        : {}),
    };
    const calendarConnections = new PostgresCalendarConnectionRepository(identityRepositories.pool);
    const calendarEvents = new PostgresCalendarEventRepository(identityRepositories.pool);
    const meetingsAgenda = {
      calendar: {
        events: calendarEvents,
        connections: calendarConnections,
        meetings: new MeetingsCalendarLink({ repository: meetings.repository, idGenerator: meetings.idGenerator, limitsFor: meetings.limitsFor }),
        now: () => new Date(),
      },
      connection: {
        connections: calendarConnections,
        auth: new GoogleCalendarOAuthService({
          config: { enabled: config.calendar?.enabled ?? false, clientId: config.calendar?.clientId, clientSecret: config.calendar?.clientSecret, redirectUri: config.calendar?.redirectUri, scopes: config.calendar?.scopes ?? [] },
          connectionRepository: calendarConnections,
          secretManager,
          // State OAuth assinado com chave DERIVADA do segredo do servidor (nunca o segredo cru).
          stateSigningKey: createHmac("sha256", config.jwtSecret ?? randomBytes(32).toString("hex")).update("vorix:google-calendar-oauth-state:v1").digest(),
        }),
        now: () => new Date(),
        calendars: new GoogleCalendarApiClient(),
        events: calendarEvents,
      },
    };

    const mediaGenerationService = new MediaGenerationService({
      registry: aiMediaProviderRegistry,
      creditAccounting,
      aiProvidersRepository: identityRepositories.aiProvidersRepository,
      now: () => new Date(),
    });

    // Radar de Sentimento — a análise profunda ("Analisar agora") usa o MESMO gateway com gate de
    // crédito e o MESMO `CreditAccountingService` das demais operações de IA; nunca um saldo
    // próprio do Radar. Sem `RADAR_AI_ENABLED`, a tela funciona só com a camada heurística.
    const radar: RadarUseCaseDeps | undefined = config.radar?.enabled
      ? {
          radarRepository: new PostgresRadarRepository(identityRepositories.pool),
          aiAnalyst: config.radar.aiEnabled ? new AiGatewayRadarAnalyst(gatedAiGateway) : undefined,
          creditGate: config.radar.aiEnabled ? new CreditAccountingRadarCreditGate({ creditAccounting }) : undefined,
          realtimePublisher: inboxRealtimeSubscriber ? { publish: (event) => inboxRealtimeSubscriber.publish(event) } : undefined,
        }
      : undefined;

    const webOrigin = [config.corsOrigin].flat().find(origin => /^https?:\/\//i.test(origin));
    return {
      radar,
      platformEmailAlerts: new PlatformEmailAlerts(new PostgresPlatformEmailAlerts(identityRepositories.pool, config.jwtSecret), new ResendEmailSender(), webOrigin),
      authPort: new JwtAuthAdapter(jwtPort),
      inboxFeatureFlags,
      inboxProvider,
      instagramMessagingProvider,
      inboxOutboundQueue,
      inboxRealtimeSubscriber,
      notificationRealtimePublisher,
      aiGateway: gatedAiGateway,
      aiExtractionEnabled,
      aiCommercialCopilotEnabled,
      billingProvider,
      aiMediaProviderAdapters,
      aiMediaProviderRegistry,
      mediaGenerationService,
      solutionAccess,
      siteEngine,
      meetings,
      meetingPlans,
      meetingsAgenda,
      executionHandlers,
      executionFeatureFlags,
      referenceAssetResolver,
      creativeEngineEditorialQaAllowlist: config?.execution.creativeEngineEditorialExperimentalQaAllowlist ?? [],
      executionContractRegistry,
      executionEnvironmentPolicy,
      executionSideEffectGuard,
      executionCircuitBreaker,
      social,
      whatsappApprovals,
      vera,
      publicationProviders,
      publicationProviderAdapters,
      publicationProviderRegistry,
      publicationProviderPolicy,
      publicationGovernancePolicy,
      credentialGovernanceService,
      complianceService,
      publicationSynchronizationService,
      webhookIngestionService,
      schedulingUseCases,
      schedulingTemporalDispatcher,
      schedulingRecoveryService,
      schedulingHealthService,
      analyticsMetricRegistry,
      analyticsIngestionService,
      analyticsEventConsumer,
      analyticsQueryService,
      analyticsSnapshotBuilder,
      analyticsSnapshotRebuilder,
      analyticsDataQualityService,
      analyticsInsightEngine,
      analyticsAlertService,
      analyticsExportService,
      analyticsRetentionService,
      analyticsHealthService,
      secretManager,
      productionGuard,
      operationalCircuitBreaker,
      operationalRateLimiter,
      operationalBackpressure,
      operationalCache,
      operationalHealthService,
      backupRestorePlanner,
      publicationSecretStore,
      publicationSecretResolver,
      metaPagesOAuthService,
      tiktokOAuthService,
      tiktokProvider,
      kwaiOAuthService,
      kwaiProvider,
      youtubeOAuthService,
      youtubeProvider,
      metaInstagramOAuthService,
      instagramProvider,
      facebookProvider,
      metaAdsOAuthService,
      instagramDmAiReplyProvider,
      objectStorage,
      visionTextBrain,
      inboxMediaStorage,
      removeImageBackground,
      publicationQueue,
      clock,
      createExecutionHandlerResolver,
      valentina,
      ensureHouseTenantProfile,
      ensureBrandVisualProfile,
      brandIdentityService,
      resolveBrandProfile,
      updateBrandProfile,
      clara,
      imageDescriber,
      referenceIntelligenceExtractor,
      qualityFeedback,
      planningEngineHook,
      ...repositories,
      identity: {
        ...identityRepositories,
        passwordHasher: new BcryptPasswordHasher(),
        jwt: jwtPort,
        accessTokenTtlSeconds: config.accessTokenTtlSeconds,
        refreshTokenTtlSeconds: config.refreshTokenTtlSeconds,
      },
    };
  }

  return {
    authPort: createNoopAuthAdapter({ devPrincipal: config?.devPrincipal }),
    inboxFeatureFlags,
    inboxProvider,
    instagramMessagingProvider,
    inboxOutboundQueue,
    inboxRealtimeSubscriber,
    notificationRealtimePublisher,
    aiGateway,
    aiExtractionEnabled,
    aiCommercialCopilotEnabled,
    billingProvider,
    aiMediaProviderAdapters,
    aiMediaProviderRegistry,
    executionHandlers,
    executionFeatureFlags,
    referenceAssetResolver,
    creativeEngineEditorialQaAllowlist: config?.execution.creativeEngineEditorialExperimentalQaAllowlist ?? [],
    executionContractRegistry,
    executionEnvironmentPolicy,
    executionSideEffectGuard,
    executionCircuitBreaker,
    social,
    whatsappApprovals,
    publicationProviders,
    publicationProviderAdapters,
    publicationProviderRegistry,
    publicationProviderPolicy,
    publicationGovernancePolicy,
    credentialGovernanceService,
    complianceService,
    publicationSynchronizationService,
    webhookIngestionService,
    schedulingUseCases,
    schedulingTemporalDispatcher,
    schedulingRecoveryService,
    schedulingHealthService,
    analyticsMetricRegistry,
    analyticsIngestionService,
    analyticsEventConsumer,
    analyticsQueryService,
    analyticsSnapshotBuilder,
    analyticsSnapshotRebuilder,
    analyticsDataQualityService,
    analyticsInsightEngine,
    analyticsAlertService,
    analyticsExportService,
    analyticsRetentionService,
    analyticsHealthService,
    secretManager,
    productionGuard,
    operationalCircuitBreaker,
    operationalRateLimiter,
    operationalBackpressure,
    operationalCache,
    operationalHealthService,
    backupRestorePlanner,
    publicationSecretStore,
    publicationSecretResolver,
    metaPagesOAuthService,
    tiktokOAuthService,
    tiktokProvider,
    kwaiOAuthService,
    kwaiProvider,
    youtubeOAuthService,
    youtubeProvider,
    metaInstagramOAuthService,
    instagramProvider,
    facebookProvider,
    metaAdsOAuthService,
    instagramDmAiReplyProvider,
    objectStorage,
    visionTextBrain,
    inboxMediaStorage,
    removeImageBackground,
    publicationQueue,
    clock,
    createExecutionHandlerResolver,
    valentina,
    ensureHouseTenantProfile,
    ensureBrandVisualProfile,
    brandIdentityService,
    resolveBrandProfile,
    updateBrandProfile,
    clara,
    imageDescriber,
    referenceIntelligenceExtractor,
    qualityFeedback,
    planningEngineHook,
    ...repositories,
  };
}


function definedWebhookSecrets(input: Partial<Record<keyof typeof DEFAULT_WEBHOOK_SECRETS, string>>): Partial<Record<keyof typeof DEFAULT_WEBHOOK_SECRETS, string>> {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => typeof value === "string" && value.length > 0)) as Partial<Record<keyof typeof DEFAULT_WEBHOOK_SECRETS, string>>;
}
