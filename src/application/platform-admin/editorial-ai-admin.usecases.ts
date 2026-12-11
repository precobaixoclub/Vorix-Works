import type { SecretManagerPort } from "../ports/secret-manager.port.js";
import { EDITORIAL_IMAGE_MODELS, EDITORIAL_IMAGE_QUALITIES, EDITORIAL_PROVIDER_IDS, type EditorialAiRepositoryPort, type EditorialAiSettings, type EditorialAuthEvent, type EditorialImageModel, type EditorialImageQuality, type EditorialKeyStatus, type EditorialProviderId, type EditorialSpendSummary, type EditorialUsageSummary } from "../ports/editorial-ai-repository.port.js";

/**
 * Provedores de IA do MOTOR CRIATIVO (08/12/2026). A chave da API da OpenAI do motor fica SÓ no cofre cifrado
 * (`editorial:openai-api`, separada da chave da plataforma `ai-provider:openai`, que outros recursos usam) — o painel vê
 * apenas a identificação mascarada. A conferência da chave lista os modelos (sem custo); a contingência automática
 * nasce DESLIGADA.
 */
export const EDITORIAL_OPENAI_SECRET = "editorial:openai-api";

export type EditorialKeyCheck = { status: Extract<EditorialKeyStatus, "active" | "invalid" | "no_credit" | "unverified">; message: string };

export type EditorialAiAdminDeps = {
  repository: EditorialAiRepositoryPort;
  secretManager: SecretManagerPort;
  /** Confere a chave sem consumir crédito (lista de modelos). Nunca devolve a chave. */
  verifyKey: (apiKey: string) => Promise<EditorialKeyCheck>;
  now: () => Date;
};

export function maskApiKey(key: string): string {
  const value = key.trim();
  return value.length < 12 ? "…" : `${value.slice(0, 7)}…${value.slice(-4)}`;
}

export async function getEditorialAiOverview(deps: EditorialAiAdminDeps): Promise<EditorialAiSettings> {
  return deps.repository.getSettings();
}

/** Cadastra/substitui (apiKey) ou desativa (apiKey === "") a chave do motor. A chave nunca volta na resposta. */
export async function setEditorialOpenAiKey(deps: EditorialAiAdminDeps, input: { apiKey: string; actor: string }): Promise<EditorialAiSettings> {
  const apiKey = input.apiKey.trim();
  if (apiKey === "") {
    await deps.secretManager.delete(EDITORIAL_OPENAI_SECRET);
    await deps.repository.setKeyState({ status: "disabled", masked: null, checkMessage: "Chave removida pelo painel.", touchUpdated: true }, input.actor);
    // Sem chave, nem a contingência nem as imagens pela API direta podem ficar ligadas.
    await deps.repository.updateSettings({ apiContingencyEnabled: false, apiImagesEnabled: false }, input.actor);
    return deps.repository.getSettings();
  }
  if (!/^sk-[A-Za-z0-9_-]{20,}$/.test(apiKey)) throw new Error("EDITORIAL_AI_INVALID_KEY_FORMAT: a chave da OpenAI começa com sk- e não tem espaços.");
  await deps.secretManager.put(EDITORIAL_OPENAI_SECRET, { value: { apiKey } });
  const check = await deps.verifyKey(apiKey).catch(() => ({ status: "unverified" as const, message: "Não foi possível conferir agora." }));
  await deps.repository.setKeyState({ status: check.status, masked: maskApiKey(apiKey), checkMessage: check.message, touchUpdated: true, touchChecked: true }, input.actor);
  return deps.repository.getSettings();
}

/** Confere de novo a chave guardada (sem custo). */
export async function recheckEditorialOpenAiKey(deps: EditorialAiAdminDeps, actor: string): Promise<EditorialAiSettings> {
  const stored = await deps.secretManager.get(EDITORIAL_OPENAI_SECRET).catch(() => undefined);
  const apiKey = stored?.value?.apiKey;
  if (!apiKey) {
    await deps.repository.setKeyState({ status: "missing", masked: null, checkMessage: "Nenhuma chave cadastrada.", touchChecked: true }, actor);
    return deps.repository.getSettings();
  }
  const check = await deps.verifyKey(apiKey).catch(() => ({ status: "unverified" as const, message: "Não foi possível conferir agora." }));
  await deps.repository.setKeyState({ status: check.status, checkMessage: check.message, touchChecked: true }, actor);
  return deps.repository.getSettings();
}

export type EditorialSettingsPatch = { apiContingencyEnabled?: boolean; apiImagesEnabled?: boolean; imageModel?: string; imageQuality?: string; providerPriority?: string[]; limits?: { runUsd?: number; dayUsd?: number; monthUsd?: number; openaiMonthUsd?: number; anthropicMonthUsd?: number } };

/** Contingência, prioridade e limites. Valida tudo antes de gravar; contingência só liga com chave ativa. */
export async function updateEditorialAiSettings(deps: EditorialAiAdminDeps, patch: EditorialSettingsPatch, actor: string): Promise<EditorialAiSettings> {
  const current = await deps.repository.getSettings();
  const next: Partial<Pick<EditorialAiSettings, "apiContingencyEnabled" | "apiImagesEnabled" | "imageModel" | "imageQuality" | "providerPriority" | "limits">> = {};
  if (patch.providerPriority !== undefined) {
    const list = patch.providerPriority;
    const valid = list.length === EDITORIAL_PROVIDER_IDS.length && new Set(list).size === list.length && list.every((id) => (EDITORIAL_PROVIDER_IDS as readonly string[]).includes(id));
    if (!valid) throw new Error("EDITORIAL_AI_INVALID_PRIORITY: informe os três provedores, sem repetir.");
    next.providerPriority = list as EditorialProviderId[];
  }
  if (patch.limits) {
    const limits = { ...current.limits, ...patch.limits };
    for (const value of [limits.runUsd, limits.dayUsd, limits.monthUsd]) if (!Number.isFinite(value) || value < 0 || value > 10_000) throw new Error("EDITORIAL_AI_INVALID_LIMIT: limites entre US$ 0 e US$ 10.000.");
    // ACESSO HÍBRIDO (10/12/2026, migração 0222): limite mensal por provedor (OpenAI e Anthropic), mesma faixa dos demais.
    // Vale AO MESMO TEMPO que o teto global — não precisa caber nele (o piloto para no primeiro que estourar).
    for (const value of [patch.limits.openaiMonthUsd, patch.limits.anthropicMonthUsd]) {
      if (value !== undefined && (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 10_000)) throw new Error("EDITORIAL_AI_INVALID_LIMIT: limites entre US$ 0 e US$ 10.000.");
    }
    if (limits.runUsd > limits.dayUsd || limits.dayUsd > limits.monthUsd) throw new Error("EDITORIAL_AI_INVALID_LIMIT: o limite por execução não passa do diário, e o diário não passa do mensal.");
    next.limits = limits;
  }
  if (patch.apiContingencyEnabled !== undefined) {
    if (patch.apiContingencyEnabled && current.key.status !== "active") throw new Error("EDITORIAL_AI_KEY_NOT_ACTIVE: cadastre e confira a chave antes de ligar a contingência.");
    next.apiContingencyEnabled = patch.apiContingencyEnabled;
  }
  // API DIRETA DE IMAGENS (08/12/2026): liga só com chave ativa; modelo e qualidade só da lista (nada trocado em silêncio).
  if (patch.imageModel !== undefined) {
    if (!(EDITORIAL_IMAGE_MODELS as readonly string[]).includes(patch.imageModel)) throw new Error("EDITORIAL_AI_INVALID_IMAGE_MODEL: modelo de imagem fora da lista.");
    next.imageModel = patch.imageModel as EditorialImageModel;
  }
  if (patch.imageQuality !== undefined) {
    if (!(EDITORIAL_IMAGE_QUALITIES as readonly string[]).includes(patch.imageQuality)) throw new Error("EDITORIAL_AI_INVALID_IMAGE_QUALITY: qualidade de imagem inválida.");
    next.imageQuality = patch.imageQuality as EditorialImageQuality;
  }
  if (patch.apiImagesEnabled !== undefined) {
    if (patch.apiImagesEnabled && current.key.status !== "active") throw new Error("EDITORIAL_AI_KEY_NOT_ACTIVE: cadastre e confira a chave antes de ligar as imagens pela API.");
    next.apiImagesEnabled = patch.apiImagesEnabled;
  }
  return deps.repository.updateSettings(next, actor);
}

/** Consumo do motor por chamada (registro unificado, migração 0220): período e, opcionalmente, uma empresa. */
export async function getEditorialAiUsage(deps: EditorialAiAdminDeps, query: { start?: string; end?: string; workspaceId?: string }): Promise<EditorialUsageSummary> {
  const now = deps.now();
  const end = query.end ? new Date(query.end) : now;
  const start = query.start ? new Date(query.start) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) throw new Error("EDITORIAL_AI_INVALID_PERIOD: período inválido.");
  const workspaceId = query.workspaceId?.trim() || undefined;
  if (workspaceId && !/^[A-Za-z0-9_-]{1,120}$/.test(workspaceId)) throw new Error("EDITORIAL_AI_INVALID_WORKSPACE: empresa inválida.");
  return deps.repository.usageSummary({ start, end, workspaceId });
}

/** ALTERNÂNCIAS E BLOQUEIOS (10/12/2026, migração 0222): os 50 eventos mais recentes, de todas as empresas. */
export async function getEditorialAuthEvents(deps: EditorialAiAdminDeps): Promise<EditorialAuthEvent[]> {
  return deps.repository.listAuthEvents(50);
}

export async function getEditorialAiSpend(deps: EditorialAiAdminDeps, period: { start?: string; end?: string }): Promise<EditorialSpendSummary> {
  const now = deps.now();
  const end = period.end ? new Date(period.end) : now;
  const start = period.start ? new Date(period.start) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) throw new Error("EDITORIAL_AI_INVALID_PERIOD: período inválido.");
  return deps.repository.spendSummary({ start, end });
}
