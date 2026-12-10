import type { ProductionProfile, ProductionProfileConfig, ProductionProfileStatus } from "../../domain/editorial/production-profile.js";

/**
 * PERFIS DE PRODUÇÃO DO MOTOR CRIATIVO (migração 0221): persistência das versões e do histórico. A validação do conteúdo
 * é do domínio (production-profile.ts) e as regras de transição são dos casos de uso — aqui só a gravação atômica.
 * Não existe caminho para alterar o config de uma versão gravada: editar = nova versão.
 */

/** Ação registrada no histórico. */
export type ProfileEventAction = "criado" | "em_sombra" | "ativado" | "aposentado" | "rascunho";

export type ProfileEvent = {
  id: string;
  profileId: string;
  workspaceId: string;
  action: ProfileEventAction | string;
  fromStatus: ProductionProfileStatus | null;
  toStatus: ProductionProfileStatus | null;
  actor: string | null;
  /** Nome de quem fez (users.name), ou o próprio identificador (ex.: "migracao-0221"). */
  actorName: string | null;
  detail: Record<string, unknown>;
  createdAt: string;
};

/** Regra de aprovação da empresa (whatsapp_approval_rules) — SÓ LEITURA aqui; é editada nas configurações da empresa. */
export type ProfileApprovalRule = { enabled: boolean; onTimeout: "skip" | "publish"; onReject: "redo" | "return" };

export type ProfileWorkspace = { id: string; tenantId: string; name: string };

export type StoredProductionProfile = ProductionProfile & { tenantId: string };

export interface EditorialProfileRepositoryPort {
  findWorkspace(workspaceId: string): Promise<ProfileWorkspace | undefined>;
  /** Empresas com ao menos um perfil, mais as `extraIds` que existirem em `workspaces`. */
  listProfileWorkspaces(extraIds: readonly string[]): Promise<ProfileWorkspace[]>;
  /** Todas as versões das empresas, mais novas primeiro. */
  listProfiles(workspaceIds: readonly string[]): Promise<StoredProductionProfile[]>;
  getProfile(id: string): Promise<StoredProductionProfile | undefined>;
  /** Últimos `perWorkspace` eventos de cada empresa, mais novos primeiro. */
  listEvents(workspaceIds: readonly string[], perWorkspace: number): Promise<ProfileEvent[]>;
  listApprovalRules(workspaceIds: readonly string[]): Promise<Map<string, ProfileApprovalRule>>;
  /** Grava uma versão NOVA em rascunho (versão = maior da empresa+chave + 1) e o evento "criado", numa transação. */
  insertVersion(input: { id: string; tenantId: string; workspaceId: string; profileKey: string; name: string; config: ProductionProfileConfig; notes: string | null; actor: string }): Promise<StoredProductionProfile>;
  /**
   * Muda o estado numa transação: confere que o alvo ainda está em `fromStatus` (senão EDITORIAL_AI_PROFILE_CONFLICT);
   * ao ativar, o ativo atual da empresa é aposentado; ao pôr em sombra, a sombra atual volta a rascunho. Cada mudança
   * (inclusive a do perfil deslocado) gera um evento com de → para e quem fez.
   */
  changeStatus(input: { id: string; fromStatus: ProductionProfileStatus; toStatus: ProductionProfileStatus; actor: string; detail?: Record<string, unknown> }): Promise<StoredProductionProfile>;
}
