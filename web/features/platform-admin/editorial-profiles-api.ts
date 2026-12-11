import { apiClient } from "@/lib/api-client";

/**
 * PERFIS DE PRODUÇÃO DO MOTOR CRIATIVO (10/12/2026, migração 0221).
 *
 * FONTE DA VERDADE: src/domain/editorial/production-profile.ts (tipos, listas e a ÚNICA validação). O web não importa
 * src/, então aqui ficam só ESPELHOS das listas de opções dos selects e do formato do config — ao mudar o domínio,
 * atualize este arquivo. A validação é sempre do servidor: o painel só mostra os erros que ele devolve.
 */
export const PROFILE_STATUSES = ["draft", "shadow", "active", "retired"] as const;
export type ProductionProfileStatus = (typeof PROFILE_STATUSES)[number];
export const PROFILE_TEXT_PROVIDERS = ["claude", "codex"] as const;
export const PROFILE_ACCESS = ["subscription", "api", "hybrid"] as const;
export const PROFILE_IMAGE_PROVIDERS = ["openai_images", "codex_native", "none"] as const;
export const PROFILE_IMAGE_MODELS = ["gpt-image-2.6-sunburst", "gpt-image-2.6-flare", "gpt-image-2.5-sunburst", "gpt-image-2.5-flare", "gpt-image-2"] as const;
export const PROFILE_IMAGE_QUALITIES = ["low", "medium", "high", "xhigh", "max"] as const;
export const PROFILE_EFFORTS = ["low", "medium", "high"] as const;
export const PROFILE_STRATEGIES = ["peca_completa_ia", "composicao_ativos", "composicao_deterministica", "designer_programatico", "producao_hibrida"] as const;
export const PROFILE_FORMATS = ["single_image"] as const;
export const PROFILE_CONTINGENCY_MODES = ["wait", "profile"] as const;

export type ProfileTextStep = { provider: (typeof PROFILE_TEXT_PROVIDERS)[number]; model: string; access: (typeof PROFILE_ACCESS)[number]; effort?: (typeof PROFILE_EFFORTS)[number] | null };
export type ProductionProfileConfig = {
  schema: 1;
  director: ProfileTextStep;
  review: ProfileTextStep;
  image: { provider: (typeof PROFILE_IMAGE_PROVIDERS)[number]; model: string | null; quality: string | null; access: (typeof PROFILE_ACCESS)[number] };
  strategy: { allowed: Array<(typeof PROFILE_STRATEGIES)[number]>; rounds: number; fallback: boolean };
  brief: { layers: boolean };
  formats: Array<(typeof PROFILE_FORMATS)[number]>;
  limits: { runUsd: number; dayUsd: number; monthUsd: number; maxPaidImagesPerRun: number; maxAiCallsPerRun: number };
  contingency: { mode: (typeof PROFILE_CONTINGENCY_MODES)[number]; profileKey: string | null };
};

export type ProductionProfile = {
  id: string;
  tenantId: string;
  workspaceId: string;
  profileKey: string;
  version: number;
  name: string;
  status: ProductionProfileStatus;
  config: ProductionProfileConfig;
  notes?: string | null;
  createdBy?: string | null;
  createdAt?: string;
  activatedBy?: string | null;
  activatedAt?: string | null;
  retiredAt?: string | null;
};

export type ProfileEvent = {
  id: string;
  profileId: string;
  workspaceId: string;
  action: string;
  fromStatus: ProductionProfileStatus | null;
  toStatus: ProductionProfileStatus | null;
  actor: string | null;
  actorName: string | null;
  detail: Record<string, unknown>;
  createdAt: string;
};

/** Regra de aprovação da empresa — só leitura aqui (editada nas configurações de aprovação da empresa). */
export type ProfileApprovalRule = { enabled: boolean; onTimeout: "skip" | "publish"; onReject: "redo" | "return" };

export type WorkspaceProfiles = {
  workspaceId: string;
  workspaceName: string;
  profiles: ProductionProfile[];
  approval: ProfileApprovalRule | null;
  events: ProfileEvent[];
};

/**
 * Espelho de `profileChargesUsage` (domínio): ativar exige confirmação explícita da cobrança por uso. HÍBRIDO (10/12/2026)
 * também cobra — a API entra quando a cota da assinatura acaba.
 */
export const profileChargesUsage = (config: ProductionProfileConfig) =>
  config.image.provider === "openai_images" || config.director.access !== "subscription" || config.review.access !== "subscription";

/** Espelho de `profileLabel` (domínio): `<chave>@v<versão>`. */
export const profileLabel = (profile: Pick<ProductionProfile, "profileKey" | "version">) => `${profile.profileKey}@v${profile.version}`;

export async function fetchProductionProfiles(): Promise<WorkspaceProfiles[]> {
  return (await apiClient.get<{ workspaces: WorkspaceProfiles[] }>("/v1/admin/editorial-ai/profiles")).workspaces;
}

export async function createProductionProfileVersion(input: { workspaceId: string; profileKey: string; name: string; config: ProductionProfileConfig; notes?: string | null }): Promise<ProductionProfile> {
  return (await apiClient.post<{ profile: ProductionProfile }>("/v1/admin/editorial-ai/profiles", input)).profile;
}

export async function changeProductionProfileStatus(id: string, input: { status: ProductionProfileStatus; confirmCharges?: boolean }): Promise<ProductionProfile> {
  return (await apiClient.post<{ profile: ProductionProfile }>(`/v1/admin/editorial-ai/profiles/${encodeURIComponent(id)}/status`, input)).profile;
}
