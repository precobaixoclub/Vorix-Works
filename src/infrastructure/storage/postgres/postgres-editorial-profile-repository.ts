import { randomBytes } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { ProductionProfileConfig, ProductionProfileStatus } from "../../../domain/editorial/production-profile.js";
import type { EditorialProfileRepositoryPort, ProfileApprovalRule, ProfileEvent, ProfileEventAction, ProfileWorkspace, StoredProductionProfile } from "../../../application/ports/editorial-profile-repository.port.js";

type ProfileRow = {
  id: string; tenant_id: string; workspace_id: string; profile_key: string; version: number; name: string; status: ProductionProfileStatus; config: ProductionProfileConfig;
  notes: string | null; created_by: string | null; created_at: Date; activated_by: string | null; activated_at: Date | null; retired_at: Date | null;
};
type EventRow = { id: string; profile_id: string; workspace_id: string; action: string; from_status: ProductionProfileStatus | null; to_status: ProductionProfileStatus | null; actor: string | null; actor_name: string | null; detail: Record<string, unknown> | null; created_at: Date };

const iso = (value: Date | null) => (value ? value.toISOString() : null);

function toProfile(row: ProfileRow): StoredProductionProfile {
  return {
    id: row.id, tenantId: row.tenant_id, workspaceId: row.workspace_id, profileKey: row.profile_key, version: Number(row.version), name: row.name, status: row.status, config: row.config,
    notes: row.notes, createdBy: row.created_by, createdAt: row.created_at.toISOString(), activatedBy: row.activated_by, activatedAt: iso(row.activated_at), retiredAt: iso(row.retired_at),
  };
}

function toEvent(row: EventRow): ProfileEvent {
  return { id: row.id, profileId: row.profile_id, workspaceId: row.workspace_id, action: row.action, fromStatus: row.from_status, toStatus: row.to_status, actor: row.actor, actorName: row.actor_name ?? row.actor, detail: row.detail ?? {}, createdAt: row.created_at.toISOString() };
}

const eventId = () => `pevt-${Date.now().toString(36)}-${randomBytes(4).toString("hex")}`;
const ACTION_BY_STATUS: Record<ProductionProfileStatus, ProfileEventAction> = { draft: "rascunho", shadow: "em_sombra", active: "ativado", retired: "aposentado" };

/** Perfis de produção do motor (migração 0221). Sem update de config: só inserção de versão e mudança de estado. */
export class PostgresEditorialProfileRepository implements EditorialProfileRepositoryPort {
  constructor(private readonly pool: Pool) {}

  async findWorkspace(workspaceId: string): Promise<ProfileWorkspace | undefined> {
    const { rows: [row] } = await this.pool.query<{ id: string; tenant_id: string; name: string }>("select id, tenant_id, name from workspaces where id=$1", [workspaceId]);
    return row ? { id: row.id, tenantId: row.tenant_id, name: row.name } : undefined;
  }

  async listProfileWorkspaces(extraIds: readonly string[]): Promise<ProfileWorkspace[]> {
    const { rows } = await this.pool.query<{ id: string; tenant_id: string; name: string }>(
      `select ids.id, coalesce(w.tenant_id, p.tenant_id) as tenant_id, coalesce(w.name, ids.id) as name
       from (select id from workspaces where id = any($1::text[]) union select distinct workspace_id from editorial_production_profiles) ids
       left join workspaces w on w.id = ids.id
       left join lateral (select tenant_id from editorial_production_profiles where workspace_id = ids.id limit 1) p on true
       order by 3, 1`,
      [[...extraIds]],
    );
    return rows.map((row) => ({ id: row.id, tenantId: row.tenant_id, name: row.name }));
  }

  async listProfiles(workspaceIds: readonly string[]): Promise<StoredProductionProfile[]> {
    if (!workspaceIds.length) return [];
    const { rows } = await this.pool.query<ProfileRow>("select * from editorial_production_profiles where workspace_id = any($1::text[]) order by created_at desc, version desc", [[...workspaceIds]]);
    return rows.map(toProfile);
  }

  async getProfile(id: string): Promise<StoredProductionProfile | undefined> {
    const { rows: [row] } = await this.pool.query<ProfileRow>("select * from editorial_production_profiles where id=$1", [id]);
    return row ? toProfile(row) : undefined;
  }

  async listEvents(workspaceIds: readonly string[], perWorkspace: number): Promise<ProfileEvent[]> {
    if (!workspaceIds.length) return [];
    const { rows } = await this.pool.query<EventRow>(
      `select ranked.id, ranked.profile_id, ranked.workspace_id, ranked.action, ranked.from_status, ranked.to_status, ranked.actor, u.name as actor_name, ranked.detail, ranked.created_at from (
         select e.*, row_number() over (partition by e.workspace_id order by e.created_at desc, e.id desc) as position
         from editorial_production_profile_events e where e.workspace_id = any($1::text[])
       ) ranked left join users u on u.id = ranked.actor
       where ranked.position <= $2 order by ranked.created_at desc, ranked.id desc`,
      [[...workspaceIds], perWorkspace],
    );
    return rows.map(toEvent);
  }

  async listApprovalRules(workspaceIds: readonly string[]): Promise<Map<string, ProfileApprovalRule>> {
    const rules = new Map<string, ProfileApprovalRule>();
    if (!workspaceIds.length) return rules;
    // Só leitura: a regra é da empresa (configurações de aprovação). Coluna on_reject veio na 0207.
    const { rows } = await this.pool.query<{ workspace_id: string; enabled: boolean; on_timeout: string; on_reject: string | null }>(
      "select workspace_id, enabled, on_timeout, on_reject from whatsapp_approval_rules where workspace_id = any($1::text[]) order by updated_at desc",
      [[...workspaceIds]],
    );
    for (const row of rows) {
      if (rules.has(row.workspace_id)) continue;
      rules.set(row.workspace_id, { enabled: row.enabled, onTimeout: row.on_timeout === "publish" ? "publish" : "skip", onReject: row.on_reject === "return" ? "return" : "redo" });
    }
    return rules;
  }

  async insertVersion(input: { id: string; tenantId: string; workspaceId: string; profileKey: string; name: string; config: ProductionProfileConfig; notes: string | null; actor: string }): Promise<StoredProductionProfile> {
    return this.transaction(async (client) => {
      // Trava a sequência de versões desta empresa+chave (duas gravações simultâneas não disputam o mesmo número).
      await client.query("select pg_advisory_xact_lock(hashtext($1))", [`editorial-profile:${input.workspaceId}:${input.profileKey}`]);
      const { rows: [row] } = await client.query<ProfileRow>(
        `insert into editorial_production_profiles (id, tenant_id, workspace_id, profile_key, version, name, status, config, notes, created_by)
         select $1, $2, $3, $4, coalesce(max(version), 0) + 1, $5, 'draft', $6::jsonb, $7, $8
         from editorial_production_profiles where workspace_id = $3 and profile_key = $4
         returning *`,
        [input.id, input.tenantId, input.workspaceId, input.profileKey, input.name, JSON.stringify(input.config), input.notes, input.actor],
      );
      await this.insertEvent(client, { profileId: row.id, workspaceId: row.workspace_id, action: "criado", from: null, to: "draft", actor: input.actor, detail: { versao: Number(row.version), chave: row.profile_key } });
      return toProfile(row);
    });
  }

  async changeStatus(input: { id: string; fromStatus: ProductionProfileStatus; toStatus: ProductionProfileStatus; actor: string; detail?: Record<string, unknown> }): Promise<StoredProductionProfile> {
    return this.transaction(async (client) => {
      const { rows: [current] } = await client.query<ProfileRow>("select * from editorial_production_profiles where id=$1 for update", [input.id]);
      if (!current) throw new Error("EDITORIAL_AI_PROFILE_NOT_FOUND: perfil não encontrado.");
      if (current.status !== input.fromStatus) throw new Error("EDITORIAL_AI_PROFILE_CONFLICT: o perfil mudou enquanto você decidia — recarregue e tente de novo.");
      const label = `${current.profile_key}@v${current.version}`;

      if (input.toStatus === "active" || input.toStatus === "shadow") {
        // Quem ocupa o lugar na empresa sai antes (índice único parcial: um ativo e uma sombra por empresa).
        const displacedTo: ProductionProfileStatus = input.toStatus === "active" ? "retired" : "draft";
        const { rows: displaced } = await client.query<ProfileRow>(
          `update editorial_production_profiles set status = $3, retired_at = case when $3 = 'retired' then now() else retired_at end
           where workspace_id = $1 and status = $2 and id <> $4 returning *`,
          [current.workspace_id, input.toStatus, displacedTo, current.id],
        );
        for (const row of displaced) {
          await this.insertEvent(client, { profileId: row.id, workspaceId: row.workspace_id, action: ACTION_BY_STATUS[displacedTo], from: input.toStatus, to: displacedTo, actor: input.actor, detail: { substituidoPor: label } });
        }
      }

      const { rows: [updated] } = await client.query<ProfileRow>(
        `update editorial_production_profiles set status = $2,
           activated_by = case when $2 = 'active' then $3 else activated_by end,
           activated_at = case when $2 = 'active' then now() else activated_at end,
           retired_at = case when $2 = 'retired' then now() else retired_at end
         where id = $1 returning *`,
        [current.id, input.toStatus, input.actor],
      );
      await this.insertEvent(client, { profileId: updated.id, workspaceId: updated.workspace_id, action: ACTION_BY_STATUS[input.toStatus], from: input.fromStatus, to: input.toStatus, actor: input.actor, detail: { perfil: label, ...(input.detail ?? {}) } });
      return toProfile(updated);
    });
  }

  private async insertEvent(client: PoolClient, event: { profileId: string; workspaceId: string; action: ProfileEventAction; from: ProductionProfileStatus | null; to: ProductionProfileStatus | null; actor: string; detail: Record<string, unknown> }): Promise<void> {
    await client.query(
      `insert into editorial_production_profile_events (id, profile_id, workspace_id, action, from_status, to_status, actor, detail, created_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, clock_timestamp())`,
      [eventId(), event.profileId, event.workspaceId, event.action, event.from, event.to, event.actor, JSON.stringify(event.detail)],
    );
  }

  private async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("begin");
      const result = await work(client);
      await client.query("commit");
      return result;
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}
