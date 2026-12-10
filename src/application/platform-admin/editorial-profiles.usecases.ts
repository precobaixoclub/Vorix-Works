import { randomBytes } from "node:crypto";
import {
  PROFILE_STATUSES,
  isValidProfileKey,
  profileChargesUsage,
  validateProfileConfig,
  type ProductionProfileStatus,
} from "../../domain/editorial/production-profile.js";
import type { EditorialProfileRepositoryPort, ProfileApprovalRule, ProfileEvent, StoredProductionProfile } from "../ports/editorial-profile-repository.port.js";

/**
 * PERFIS DE PRODUÇÃO DO MOTOR CRIATIVO (10/12/2026, migração 0221) — painel do administrador da plataforma.
 * - A ÚNICA validação do conteúdo é `validateProfileConfig` (domínio); aqui ficam só as regras de estado.
 * - Uma versão gravada nunca muda: não há caminho de atualização do config — editar = `createProfileVersion`.
 * - Um ativo e um em sombra por empresa: ativar aposenta o ativo atual; pôr em sombra devolve a sombra atual a rascunho.
 * - Ativar perfil com cobrança por uso exige confirmação explícita (com os limites na mensagem).
 * - A regra de aprovação (WhatsApp) é da empresa e é só LIDA aqui.
 */

/** Empresas das peças aprovadas (semente da migração 0221): sempre aparecem no painel, mesmo sem perfil. */
export const PROFILE_SEED_WORKSPACES = ["workspace-mwmumsxd-fmvh3h", "workspace-mscc9pi2-jkvwbo", "workspace-mwmu8kgf-uhe66l", "workspace-cee-prelaunch-mv47cmfh"] as const;

export type EditorialProfilesDeps = {
  repository: EditorialProfileRepositoryPort;
  now: () => Date;
  /** Gerador de id do perfil (testes); padrão `prof-<base36>-<rand>`. */
  newId?: () => string;
};

export type WorkspaceProfiles = {
  workspaceId: string;
  workspaceName: string;
  profiles: StoredProductionProfile[];
  approval: ProfileApprovalRule | null;
  events: ProfileEvent[];
};

/** Transições permitidas. Aposentado não volta. */
export const PROFILE_TRANSITIONS: Record<ProductionProfileStatus, readonly ProductionProfileStatus[]> = {
  draft: ["shadow", "active", "retired"],
  shadow: ["active", "draft", "retired"],
  active: ["retired"],
  retired: [],
};

const STATUS_LABEL: Record<ProductionProfileStatus, string> = { draft: "rascunho", shadow: "sombra", active: "ativo", retired: "aposentado" };
const EVENTS_PER_WORKSPACE = 20;

const defaultId = (now: Date) => `prof-${now.getTime().toString(36)}-${randomBytes(4).toString("hex")}`;
const usd = (value: number) => `US$ ${value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;

export async function listProductionProfiles(deps: EditorialProfilesDeps): Promise<WorkspaceProfiles[]> {
  const workspaces = await deps.repository.listProfileWorkspaces(PROFILE_SEED_WORKSPACES);
  if (!workspaces.length) return [];
  const ids = workspaces.map((workspace) => workspace.id);
  const [profiles, events, rules] = await Promise.all([
    deps.repository.listProfiles(ids),
    deps.repository.listEvents(ids, EVENTS_PER_WORKSPACE),
    deps.repository.listApprovalRules(ids),
  ]);
  return workspaces.map((workspace) => ({
    workspaceId: workspace.id,
    workspaceName: workspace.name,
    profiles: profiles.filter((profile) => profile.workspaceId === workspace.id),
    approval: rules.get(workspace.id) ?? null,
    events: events.filter((event) => event.workspaceId === workspace.id).slice(0, EVENTS_PER_WORKSPACE),
  }));
}

export type CreateProfileVersionInput = { workspaceId: string; profileKey: string; name: string; config: unknown; notes?: string | null; actor: string };

/** Grava uma versão NOVA (rascunho). O config é conferido pelo domínio e gravado já normalizado. */
export async function createProfileVersion(deps: EditorialProfilesDeps, input: CreateProfileVersionInput): Promise<StoredProductionProfile> {
  const errors: string[] = [];
  const profileKey = typeof input.profileKey === "string" ? input.profileKey.trim() : "";
  if (!isValidProfileKey(profileKey)) errors.push("chave do perfil inválida (letras minúsculas, números e hífen; 2 a 60 caracteres)");
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 120) errors.push("nome do perfil obrigatório (até 120 caracteres)");
  const notes = typeof input.notes === "string" && input.notes.trim() ? input.notes.trim() : null;
  if (notes && notes.length > 2000) errors.push("observações com até 2.000 caracteres");
  const validation = validateProfileConfig(input.config);
  if (!validation.ok) errors.push(...validation.errors);
  if (!validation.ok || errors.length) throw new Error(`EDITORIAL_AI_INVALID_PROFILE: ${errors.join("; ")}.`);
  const contingencyKey = validation.config.contingency.profileKey;
  if (contingencyKey && contingencyKey === profileKey) throw new Error("EDITORIAL_AI_INVALID_PROFILE: a contingência precisa apontar para outro perfil.");

  const workspaceId = typeof input.workspaceId === "string" ? input.workspaceId.trim() : "";
  const workspace = workspaceId ? await deps.repository.findWorkspace(workspaceId) : undefined;
  if (!workspace) throw new Error("EDITORIAL_AI_INVALID_WORKSPACE: empresa não encontrada.");

  return deps.repository.insertVersion({
    id: deps.newId?.() ?? defaultId(deps.now()),
    tenantId: workspace.tenantId,
    workspaceId: workspace.id,
    profileKey,
    name,
    config: validation.config,
    notes,
    actor: input.actor,
  });
}

export type ChangeProfileStatusInput = { id: string; status: ProductionProfileStatus; confirmCharges?: boolean; actor: string };

/**
 * Muda o estado de uma versão. Antes de sombra/ativo o config gravado é conferido de novo (o domínio pode ter ficado mais
 * rígido desde que a versão foi salva). Ativar com cobrança por uso exige `confirmCharges`; contingência por perfil exige
 * que o perfil alternativo exista na mesma empresa (qualquer versão não aposentada).
 */
export async function changeProfileStatus(deps: EditorialProfilesDeps, input: ChangeProfileStatusInput): Promise<StoredProductionProfile> {
  if (!(PROFILE_STATUSES as readonly string[]).includes(input.status)) throw new Error("EDITORIAL_AI_INVALID_STATUS: estado inválido.");
  const profile = await deps.repository.getProfile(input.id);
  if (!profile) throw new Error("EDITORIAL_AI_PROFILE_NOT_FOUND: perfil não encontrado.");
  const from = profile.status;
  const to = input.status;
  if (from === to) throw new Error(`EDITORIAL_AI_INVALID_TRANSITION: o perfil já está em ${STATUS_LABEL[to]}.`);
  if (!PROFILE_TRANSITIONS[from].includes(to)) {
    throw new Error(from === "retired"
      ? "EDITORIAL_AI_INVALID_TRANSITION: perfil aposentado não volta — crie uma nova versão."
      : `EDITORIAL_AI_INVALID_TRANSITION: não é possível passar de ${STATUS_LABEL[from]} para ${STATUS_LABEL[to]}.`);
  }

  if (to === "shadow" || to === "active") {
    const validation = validateProfileConfig(profile.config);
    if (!validation.ok) throw new Error(`EDITORIAL_AI_INVALID_PROFILE: a versão gravada não passa mais na validação — ${validation.errors.join("; ")}. Crie uma nova versão.`);
  }

  if (to === "active") {
    const { config } = profile;
    if (profileChargesUsage(config) && input.confirmCharges !== true) {
      throw new Error(`EDITORIAL_AI_CONFIRM_CHARGES: Este perfil usa cobrança por uso (até ${usd(config.limits.runUsd)} por execução, ${usd(config.limits.dayUsd)} por dia, ${usd(config.limits.monthUsd)} por mês). Confirme para ativar.`);
    }
    if (config.contingency.mode === "profile") {
      const key = config.contingency.profileKey;
      const siblings = await deps.repository.listProfiles([profile.workspaceId]);
      const exists = Boolean(key) && key !== profile.profileKey && siblings.some((item) => item.profileKey === key && item.status !== "retired");
      if (!exists) throw new Error(`EDITORIAL_AI_CONTINGENCY_MISSING: o perfil de contingência "${key ?? "—"}" não existe nesta empresa (ou está aposentado). Crie-o antes de ativar.`);
    }
  }

  return deps.repository.changeStatus({
    id: profile.id,
    fromStatus: from,
    toStatus: to,
    actor: input.actor,
    ...(to === "active" && profileChargesUsage(profile.config) ? { detail: { cobrancaConfirmada: true, limites: profile.config.limits } } : {}),
  });
}
