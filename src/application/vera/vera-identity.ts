import { effectivePermissions } from "../../domain/identity/identity.model.js";
import type { TenantMembershipRepositoryPort } from "../ports/tenant-membership-repository.port.js";
import type { UserRepositoryPort } from "../ports/user-repository.port.js";
import type { WorkspaceRepositoryPort } from "../ports/workspace-repository.port.js";
import type { VeraIdentityPort, VeraWorkspaceAccess } from "./vera-ports.js";

/**
 * Identidade da Vera a partir do RBAC REAL da Vorix (o mesmo do painel): vínculos ativos do usuário, espaços de trabalho
 * permitidos por vínculo (`workspaceIds`; dono da conta vê todos) e permissões efetivas (perfil + exceções). Calculado a
 * cada turno — revogar um acesso no painel vale na próxima mensagem, sem cache.
 */
export function buildVeraIdentity(deps: {
  users: Pick<UserRepositoryPort, "getById">;
  memberships: Pick<TenantMembershipRepositoryPort, "listByUser">;
  workspaces: Pick<WorkspaceRepositoryPort, "listByTenant">;
  /** Só tenants com a solução Marketing ativa usam a Vera (separação comercial; opcional). */
  tenantAllowed?: (tenantId: string) => Promise<boolean>;
}): VeraIdentityPort {
  return {
    async getUser(userId) {
      const user = await deps.users.getById(userId);
      return user ? { id: user.id, name: user.name, active: user.status === "active" } : undefined;
    },
    async listAccess(userId) {
      const access: VeraWorkspaceAccess[] = [];
      for (const membership of await deps.memberships.listByUser(userId)) {
        if (membership.status !== "active") continue;
        if (deps.tenantAllowed && !(await deps.tenantAllowed(membership.tenantId).catch(() => false))) continue;
        const allowed = membership.isAccountOwner || membership.workspaceIds === null || membership.workspaceIds === undefined ? undefined : new Set(membership.workspaceIds);
        const permissions = effectivePermissions(membership.role, membership.permissionGrants, membership.permissionRevokes);
        for (const workspace of await deps.workspaces.listByTenant(membership.tenantId)) {
          if (workspace.status !== "active" || (allowed && !allowed.has(workspace.id))) continue;
          access.push({ tenantId: membership.tenantId, workspaceId: workspace.id, workspaceName: workspace.name, role: membership.role, permissions, ...(workspace.settings?.timezone ? { timezone: workspace.settings.timezone } : {}) });
        }
      }
      return access;
    },
  };
}
