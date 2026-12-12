import type { Pool } from "pg";
import type { VeraActionRecord, VeraOutboxItem, VeraRepositoryPort, VeraUsageRecord, VeraUsageSummaryRow } from "../../application/vera/vera-ports.js";
import type {
  VeraConversation, VeraInbound, VeraMaterial, VeraMemory, VeraMessage, VeraPhoneLink, VeraProductionRequest, VeraTask,
} from "../../domain/vera/vera.model.js";

type Row = Record<string, unknown>;
const iso = (value: unknown): string | undefined => (value instanceof Date ? value.toISOString() : typeof value === "string" ? new Date(value).toISOString() : undefined);
const str = (value: unknown): string | undefined => (value === null || value === undefined ? undefined : String(value));
const num = (value: unknown): number | undefined => (value === null || value === undefined ? undefined : Number(value));
const def = <T extends object>(value: T): T => Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;

function link(row: Row): VeraPhoneLink {
  return def({ id: String(row.id), userId: String(row.user_id), phoneE164: String(row.phone_e164), phoneKey: String(row.phone_key), status: row.status as VeraPhoneLink["status"], codeHash: str(row.code_hash), codeExpiresAt: iso(row.code_expires_at), attempts: Number(row.attempts ?? 0), verifiedAt: iso(row.verified_at), revokedAt: iso(row.revoked_at), lidKey: str(row.lid_key), createdAt: iso(row.created_at)! });
}

function outbox(row: Row): VeraOutboxItem {
  return def({ id: String(row.id), conversationId: str(row.conversation_id), connectionId: String(row.connection_id), phoneKey: String(row.phone_key), dedupeKey: String(row.dedupe_key), body: String(row.body), status: row.status as VeraOutboxItem["status"], attempts: Number(row.attempts ?? 0), nextAttemptAt: iso(row.next_attempt_at)!, lastError: str(row.last_error), externalMessageId: str(row.external_message_id), createdAt: iso(row.created_at)! });
}

function conversation(row: Row): VeraConversation {
  return def({ id: String(row.id), userId: String(row.user_id), connectionId: String(row.connection_id), phoneKey: String(row.phone_key), activeTenantId: str(row.active_tenant_id), activeWorkspaceId: str(row.active_workspace_id), summary: str(row.summary), summarizedUntil: iso(row.summarized_until), pendingConfirmation: (row.pending_confirmation ?? undefined) as VeraConversation["pendingConfirmation"], lastInboundAt: iso(row.last_inbound_at), createdAt: iso(row.created_at)!, updatedAt: iso(row.updated_at)! });
}

function inbound(row: Row): VeraInbound {
  return def({ id: String(row.id), connectionId: String(row.connection_id), externalMessageId: String(row.external_message_id), phoneKey: String(row.phone_key), phoneE164: str(row.phone_e164), userId: str(row.user_id), conversationId: str(row.conversation_id), kind: row.kind as VeraInbound["kind"], messageType: String(row.message_type), body: str(row.body), caption: str(row.caption), fileName: str(row.file_name), mimeType: str(row.mime_type), mediaRef: (row.media_ref ?? undefined) as VeraInbound["mediaRef"], quotedExternalMessageId: str(row.quoted_external_message_id), sentAt: iso(row.sent_at)!, receivedAt: iso(row.received_at)!, status: row.status as VeraInbound["status"], attempts: Number(row.attempts ?? 0), error: str(row.error) });
}

function message(row: Row): VeraMessage {
  return def({ id: String(row.id), conversationId: String(row.conversation_id), turnId: String(row.turn_id), role: row.role as VeraMessage["role"], content: str(row.content), toolCalls: (row.tool_calls ?? undefined) as VeraMessage["toolCalls"], toolCallId: str(row.tool_call_id), toolName: str(row.tool_name), materialIds: (row.material_ids as string[]) ?? [], inboundIds: (row.inbound_ids as string[]) ?? [], externalMessageIds: (row.external_message_ids as string[]) ?? [], workspaceId: str(row.workspace_id), createdAt: iso(row.created_at)! });
}

function material(row: Row): VeraMaterial {
  return def({ id: String(row.id), userId: String(row.user_id), conversationId: String(row.conversation_id), inboundId: str(row.inbound_id), contextTenantId: str(row.context_tenant_id), contextWorkspaceId: str(row.context_workspace_id), kind: row.kind as VeraMaterial["kind"], mimeType: str(row.mime_type), sizeBytes: num(row.size_bytes), sha256: str(row.sha256), storageKey: str(row.storage_key), url: str(row.url), originalName: str(row.original_name), caption: str(row.caption), receivedAt: iso(row.received_at)!, status: row.status as VeraMaterial["status"], analysis: (row.analysis ?? undefined) as VeraMaterial["analysis"], analysisStatus: row.analysis_status as VeraMaterial["analysisStatus"], links: (row.links as VeraMaterial["links"]) ?? [], createdAt: iso(row.created_at)! });
}

function memory(row: Row): VeraMemory {
  return def({ id: String(row.id), userId: String(row.user_id), tenantId: str(row.tenant_id), workspaceId: str(row.workspace_id), kind: row.kind as VeraMemory["kind"], text: String(row.text), refType: str(row.ref_type), refId: str(row.ref_id), sourceMessageId: str(row.source_message_id), importance: Number(row.importance ?? 1), expiresAt: iso(row.expires_at), createdAt: iso(row.created_at)! });
}

function task(row: Row): VeraTask {
  return def({ id: String(row.id), conversationId: String(row.conversation_id), userId: String(row.user_id), tenantId: String(row.tenant_id), workspaceId: String(row.workspace_id), status: row.status as VeraTask["status"], description: String(row.description), waitingFor: row.waiting_for as VeraTask["waitingFor"], action: row.action as VeraTask["action"], authorizationQuote: str(row.authorization_quote), result: (row.result ?? undefined) as VeraTask["result"], attempts: Number(row.attempts ?? 0), createdAt: iso(row.created_at)!, updatedAt: iso(row.updated_at)!, completedAt: iso(row.completed_at) });
}

function production(row: Row): VeraProductionRequest {
  return def({ id: String(row.id), tenantId: String(row.tenant_id), workspaceId: String(row.workspace_id), ideaId: String(row.idea_id), format: row.format as VeraProductionRequest["format"], quantity: Number(row.quantity), notes: str(row.notes), requestedBy: String(row.requested_by), source: String(row.source), approvalOnly: Boolean(row.approval_only), status: row.status as VeraProductionRequest["status"], publicationIds: (row.publication_ids as string[]) ?? [], error: str(row.error), createdAt: iso(row.created_at)!, claimedAt: iso(row.claimed_at), completedAt: iso(row.completed_at), targetLocal: str(row.target_local), plannedSlot: str(row.planned_slot), detail: str(row.detail) });
}

function action(row: Row): VeraActionRecord {
  return def({ id: String(row.id), idempotencyKey: String(row.idempotency_key), conversationId: str(row.conversation_id), turnId: str(row.turn_id), userId: String(row.user_id), tenantId: str(row.tenant_id), workspaceId: str(row.workspace_id), tool: String(row.tool), args: row.args ?? undefined, status: row.status as VeraActionRecord["status"], result: row.result ?? undefined, error: str(row.error), latencyMs: num(row.latency_ms), createdAt: iso(row.created_at) });
}

const json = (value: unknown) => (value === undefined ? null : JSON.stringify(value));

export class PostgresVeraRepository implements VeraRepositoryPort {
  constructor(private readonly pool: Pool) {}

  // ------------------------------------------------------------------------------------------ vínculo
  async createLink(input: { id: string; userId: string; phoneE164: string; phoneKey: string; codeHash: string; codeExpiresAt: string }) {
    // Um código novo substitui os pendentes do mesmo usuário e telefone.
    await this.pool.query(`update vera_phone_links set status='expired', updated_at=now() where user_id=$1 and phone_key=$2 and status='pending'`, [input.userId, input.phoneKey]);
    const { rows } = await this.pool.query(`insert into vera_phone_links (id, user_id, phone_e164, phone_key, status, code_hash, code_expires_at) values ($1,$2,$3,$4,'pending',$5,$6) returning *`, [input.id, input.userId, input.phoneE164, input.phoneKey, input.codeHash, input.codeExpiresAt]);
    return link(rows[0]);
  }
  async listLinksByUser(userId: string) {
    const { rows } = await this.pool.query(`select * from vera_phone_links where user_id=$1 and status in ('pending','verified') order by created_at desc`, [userId]);
    return rows.map(link);
  }
  async revokeLink(input: { id: string; userId: string; at: string }) {
    const { rowCount } = await this.pool.query(`update vera_phone_links set status='revoked', revoked_at=$3, updated_at=$3 where id=$1 and user_id=$2 and status in ('pending','verified')`, [input.id, input.userId, input.at]);
    return (rowCount ?? 0) > 0;
  }
  async findVerifiedLink(phoneKey: string) {
    const { rows } = await this.pool.query(`select * from vera_phone_links where phone_key=$1 and status='verified' limit 1`, [phoneKey]);
    return rows[0] ? link(rows[0]) : undefined;
  }
  async findPendingLinks(phoneKey: string) {
    const { rows } = await this.pool.query(`select * from vera_phone_links where phone_key=$1 and status='pending' and code_expires_at > now() order by created_at desc limit 5`, [phoneKey]);
    return rows.map(link);
  }
  async markLinkAttempt(id: string) {
    await this.pool.query(`update vera_phone_links set attempts=attempts+1, status=case when attempts+1 >= 5 then 'expired' else status end, updated_at=now() where id=$1`, [id]);
  }
  async verifyLink(input: { id: string; at: string }) {
    const client = await this.pool.connect();
    try {
      await client.query("begin");
      const { rows } = await client.query(`select * from vera_phone_links where id=$1 and status='pending' for update`, [input.id]);
      if (!rows[0]) { await client.query("rollback"); return false; }
      // Telefone passa a pertencer só a este usuário: vínculos anteriores (de qualquer usuário) são revogados.
      await client.query(`update vera_phone_links set status='revoked', revoked_at=$2, updated_at=$2 where phone_key=$1 and status='verified'`, [rows[0].phone_key, input.at]);
      await client.query(`update vera_phone_links set status='verified', verified_at=$2, code_hash=null, updated_at=$2 where id=$1`, [input.id, input.at]);
      await client.query("commit");
      return true;
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  // ------------------------------------------------------------------------------------------ conversa
  async getOrCreateConversation(input: { id: string; userId: string; connectionId: string; phoneKey: string }) {
    const { rows } = await this.pool.query(`insert into vera_conversations (id, user_id, connection_id, phone_key) values ($1,$2,$3,$4)
      on conflict (user_id, connection_id) do update set phone_key=excluded.phone_key, updated_at=now() returning *`, [input.id, input.userId, input.connectionId, input.phoneKey]);
    return conversation(rows[0]);
  }
  async getConversation(id: string) {
    const { rows } = await this.pool.query(`select * from vera_conversations where id=$1`, [id]);
    return rows[0] ? conversation(rows[0]) : undefined;
  }
  async updateConversation(id: string, patch: Parameters<VeraRepositoryPort["updateConversation"]>[1]) {
    const sets: string[] = [];
    const values: unknown[] = [id];
    const add = (column: string, value: unknown) => { values.push(value); sets.push(`${column}=$${values.length}`); };
    if (patch.activeTenantId !== undefined) add("active_tenant_id", patch.activeTenantId);
    if (patch.activeWorkspaceId !== undefined) add("active_workspace_id", patch.activeWorkspaceId);
    if (patch.summary !== undefined) add("summary", patch.summary);
    if (patch.summarizedUntil !== undefined) add("summarized_until", patch.summarizedUntil);
    if (patch.lastInboundAt !== undefined) add("last_inbound_at", patch.lastInboundAt);
    if (patch.pendingConfirmation !== undefined) add("pending_confirmation", patch.pendingConfirmation === null ? null : JSON.stringify(patch.pendingConfirmation));
    if (!sets.length) return;
    await this.pool.query(`update vera_conversations set ${sets.join(", ")}, updated_at=now() where id=$1`, values);
  }
  async acquireLease(conversationId: string, owner: string, untilIso: string, nowIso: string) {
    const { rowCount } = await this.pool.query(`update vera_conversations set lease_owner=$2, lease_until=$3 where id=$1 and (lease_until is null or lease_until < $4 or lease_owner=$2)`, [conversationId, owner, untilIso, nowIso]);
    return (rowCount ?? 0) > 0;
  }
  async releaseLease(conversationId: string, owner: string) {
    await this.pool.query(`update vera_conversations set lease_owner=null, lease_until=null where id=$1 and lease_owner=$2`, [conversationId, owner]);
  }

  // ------------------------------------------------------------------------------------------ entrada
  async insertInbound(input: Parameters<VeraRepositoryPort["insertInbound"]>[0]) {
    const { rowCount } = await this.pool.query(`insert into vera_inbound (id, connection_id, external_message_id, phone_key, phone_e164, user_id, conversation_id, kind, message_type, body, caption, file_name, mime_type, media_ref, quoted_external_message_id, sent_at, received_at)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,coalesce($17::timestamptz, now())) on conflict (connection_id, external_message_id) do nothing`,
    [input.id, input.connectionId, input.externalMessageId, input.phoneKey, input.phoneE164 ?? null, input.userId ?? null, input.conversationId ?? null, input.kind, input.messageType, input.body ?? null, input.caption ?? null, input.fileName ?? null, input.mimeType ?? null, json(input.mediaRef), input.quotedExternalMessageId ?? null, input.sentAt, input.receivedAt ?? null]);
    if (rowCount && input.conversationId) await this.pool.query(`update vera_conversations set last_inbound_at=greatest(coalesce(last_inbound_at, $2), $2), updated_at=now() where id=$1`, [input.conversationId, input.sentAt]);
    return { inserted: (rowCount ?? 0) > 0 };
  }
  async listConversationsWithPending(limit: number) {
    const { rows } = await this.pool.query(`select conversation_id, max(received_at) as last_received, max(attempts) as attempts from vera_inbound
      where status='received' and kind='message' and conversation_id is not null group by conversation_id order by min(received_at) limit $1`, [limit]);
    return rows.map((row) => ({ conversationId: String(row.conversation_id), lastReceivedAt: iso(row.last_received)!, attempts: Number(row.attempts ?? 0) }));
  }
  async listPendingInbound(conversationId: string) {
    // "processing" preso (processo caiu no meio) volta a ser tratado — as ações já feitas são reaproveitadas pela idempotência.
    const { rows } = await this.pool.query(`select * from vera_inbound where conversation_id=$1 and kind='message' and status in ('received','processing') order by sent_at, received_at limit 50`, [conversationId]);
    return rows.map(inbound);
  }
  async listPendingLinkAttempts(limit: number) {
    const { rows } = await this.pool.query(`select * from vera_inbound where kind='link_attempt' and status='received' order by received_at limit $1`, [limit]);
    return rows.map(inbound);
  }
  async markInbound(ids: readonly string[], patch: { status: VeraInbound["status"]; error?: string; incrementAttempts?: boolean; at: string }) {
    if (!ids.length) return;
    await this.pool.query(`update vera_inbound set status=$2, error=coalesce($3, error), attempts=attempts + $4, processed_at=$5 where id = any($1)`, [ids, patch.status, patch.error ?? null, patch.incrementAttempts ? 1 : 0, patch.at]);
  }

  // ------------------------------------------------------------------------------------------ histórico
  async appendMessages(messages: readonly VeraMessage[]) {
    for (const item of messages) {
      await this.pool.query(`insert into vera_messages (id, conversation_id, turn_id, role, content, tool_calls, tool_call_id, tool_name, material_ids, inbound_ids, external_message_ids, workspace_id, created_at)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) on conflict (id) do nothing`,
      [item.id, item.conversationId, item.turnId, item.role, item.content ?? null, json(item.toolCalls), item.toolCallId ?? null, item.toolName ?? null, item.materialIds, item.inboundIds, item.externalMessageIds, item.workspaceId ?? null, item.createdAt]);
    }
  }
  async listRecentMessages(conversationId: string, limit: number) {
    const { rows } = await this.pool.query(`select * from (select * from vera_messages where conversation_id=$1 order by created_at desc, id desc limit $2) recent order by created_at, id`, [conversationId, limit]);
    return rows.map(message);
  }
  async listMessagesAfter(conversationId: string, afterIso: string | undefined, limit: number) {
    const { rows } = await this.pool.query(`select * from vera_messages where conversation_id=$1 and ($2::timestamptz is null or created_at > $2) order by created_at, id limit $3`, [conversationId, afterIso ?? null, limit]);
    return rows.map(message);
  }
  async countMessagesAfter(conversationId: string, afterIso: string | undefined) {
    const { rows } = await this.pool.query(`select count(*)::int as total from vera_messages where conversation_id=$1 and role <> 'tool' and ($2::timestamptz is null or created_at > $2)`, [conversationId, afterIso ?? null]);
    return Number(rows[0]?.total ?? 0);
  }

  async findVerifiedLinkByLid(lidKey: string) {
    const { rows } = await this.pool.query(`select * from vera_phone_links where lid_key=$1 and status='verified' limit 1`, [lidKey]);
    return rows[0] ? link(rows[0]) : undefined;
  }
  async attachLid(linkId: string, lidKey: string) {
    // Um LID pertence a um único vínculo verificado: tira de qualquer outro antes (o WhatsApp pode reatribuir).
    await this.pool.query(`update vera_phone_links set lid_key=null, updated_at=now() where lid_key=$1 and id<>$2`, [lidKey, linkId]);
    await this.pool.query(`update vera_phone_links set lid_key=$2, updated_at=now() where id=$1 and status='verified' and lid_key is distinct from $2`, [linkId, lidKey]);
  }

  // ------------------------------------------------------------------------------------------ fila de envio
  async enqueueOutbox(items: Parameters<VeraRepositoryPort["enqueueOutbox"]>[0]) {
    for (const item of items) {
      await this.pool.query(`insert into vera_outbox (id, conversation_id, connection_id, phone_key, dedupe_key, body) values ($1,$2,$3,$4,$5,$6) on conflict (dedupe_key) do nothing`,
        [item.id, item.conversationId ?? null, item.connectionId, item.phoneKey, item.dedupeKey, item.body]);
    }
  }
  async claimNextOutbox(nowIso: string) {
    const { rows } = await this.pool.query(`update vera_outbox set status='sending', attempts=attempts+1, claimed_at=$1 where id = (
        select o.id from vera_outbox o where o.status='pending' and o.next_attempt_at <= $1
          and not exists (select 1 from vera_outbox p where p.connection_id=o.connection_id and p.phone_key=o.phone_key and p.status in ('pending','sending')
            and (p.created_at < o.created_at or (p.created_at = o.created_at and p.dedupe_key < o.dedupe_key)))
        order by o.created_at, o.dedupe_key limit 1 for update skip locked)
      and status='pending' returning *`, [nowIso]);
    return rows[0] ? outbox(rows[0]) : undefined;
  }
  async markOutbox(id: string, patch: Parameters<VeraRepositoryPort["markOutbox"]>[1]) {
    await this.pool.query(`update vera_outbox set status=$2, last_error=coalesce($3, last_error), external_message_id=coalesce($4, external_message_id), next_attempt_at=coalesce($5::timestamptz, next_attempt_at), sent_at=case when $2='sent' then $6::timestamptz else sent_at end where id=$1`,
      [id, patch.status, patch.error ?? null, patch.externalMessageId ?? null, patch.nextAttemptAt ?? null, patch.at]);
  }
  async expireStaleSending(beforeIso: string) {
    const { rows } = await this.pool.query(`update vera_outbox set status='uncertain', last_error=coalesce(last_error, 'envio interrompido no meio: resultado desconhecido, não reenviado') where status='sending' and claimed_at < $1 returning *`, [beforeIso]);
    return rows.map(outbox);
  }

  // ------------------------------------------------------------------------------------------ ecos
  async recordOutbound(connectionId: string, externalMessageIds: readonly string[], conversationId: string) {
    for (const id of externalMessageIds) await this.pool.query(`insert into vera_outbound (connection_id, external_message_id, conversation_id) values ($1,$2,$3) on conflict do nothing`, [connectionId, id, conversationId]);
  }
  async isOutbound(connectionId: string, externalMessageId: string) {
    const { rowCount } = await this.pool.query(`select 1 from vera_outbound where connection_id=$1 and external_message_id=$2`, [connectionId, externalMessageId]);
    return (rowCount ?? 0) > 0;
  }

  // ------------------------------------------------------------------------------------------ materiais
  async insertMaterial(input: VeraMaterial) {
    if (input.sha256) {
      const { rows } = await this.pool.query(`select * from vera_materials where user_id=$1 and sha256=$2 and deleted_at is null limit 1`, [input.userId, input.sha256]);
      if (rows[0]) return { material: material(rows[0]), duplicate: true };
    }
    const { rows } = await this.pool.query(`insert into vera_materials (id, user_id, conversation_id, inbound_id, context_tenant_id, context_workspace_id, kind, mime_type, size_bytes, sha256, storage_key, url, original_name, caption, received_at, status, analysis, analysis_status, links, created_at)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
      on conflict (user_id, sha256) where sha256 is not null and deleted_at is null do nothing returning *`,
    [input.id, input.userId, input.conversationId, input.inboundId ?? null, input.contextTenantId ?? null, input.contextWorkspaceId ?? null, input.kind, input.mimeType ?? null, input.sizeBytes ?? null, input.sha256 ?? null, input.storageKey ?? null, input.url ?? null, input.originalName ?? null, input.caption ?? null, input.receivedAt, input.status, json(input.analysis), input.analysisStatus, JSON.stringify(input.links ?? []), input.createdAt]);
    if (rows[0]) return { material: material(rows[0]), duplicate: false };
    const { rows: again } = await this.pool.query(`select * from vera_materials where user_id=$1 and sha256=$2 and deleted_at is null limit 1`, [input.userId, input.sha256]);
    return { material: material(again[0]), duplicate: true };
  }
  async updateMaterial(id: string, patch: Parameters<VeraRepositoryPort["updateMaterial"]>[1]) {
    const sets: string[] = [];
    const values: unknown[] = [id];
    const add = (column: string, value: unknown) => { values.push(value); sets.push(`${column}=$${values.length}`); };
    if (patch.status !== undefined) add("status", patch.status);
    if (patch.analysis !== undefined) add("analysis", JSON.stringify(patch.analysis));
    if (patch.analysisStatus !== undefined) add("analysis_status", patch.analysisStatus);
    if (patch.links !== undefined) add("links", JSON.stringify(patch.links));
    if (patch.storageKey !== undefined) add("storage_key", patch.storageKey);
    if (patch.url !== undefined) add("url", patch.url);
    if (patch.contextTenantId !== undefined) add("context_tenant_id", patch.contextTenantId);
    if (patch.contextWorkspaceId !== undefined) add("context_workspace_id", patch.contextWorkspaceId);
    if (sets.length) await this.pool.query(`update vera_materials set ${sets.join(", ")} where id=$1`, values);
  }
  async getMaterials(userId: string, ids: readonly string[]) {
    if (!ids.length) return [];
    const { rows } = await this.pool.query(`select * from vera_materials where user_id=$1 and id = any($2) and deleted_at is null`, [userId, ids]);
    return rows.map(material);
  }
  async listMaterials(userId: string, filter: { status?: VeraMaterial["status"]; sinceIso?: string; limit: number }) {
    const { rows } = await this.pool.query(`select * from vera_materials where user_id=$1 and deleted_at is null and ($2::text is null or status=$2) and ($3::timestamptz is null or received_at >= $3) order by received_at desc limit $4`, [userId, filter.status ?? null, filter.sinceIso ?? null, filter.limit]);
    return rows.map(material);
  }
  async deleteMaterialsBefore(beforeIso: string, limit: number) {
    // Retenção: SÓ material temporário — nunca usado e sem vínculo (ideia, Biblioteca). O arquivo só é apagado se estiver na
    // área temporária da Vera (vera-inbox/) e nenhum outro registro vivo apontar para ele. As cópias feitas para o Bolsão e a
    // Biblioteca ficam em outra chave (<tenant>/<workspace>/vera/…) e nunca entram aqui.
    const { rows } = await this.pool.query(`update vera_materials m set deleted_at=now() where m.id in (
        select id from vera_materials where deleted_at is null and status in ('pending','discarded') and links = '[]'::jsonb and received_at < $1 limit $2)
      returning m.id, m.storage_key,
        (m.storage_key like 'vera-inbox/%' and not exists (select 1 from vera_materials o where o.storage_key=m.storage_key and o.id<>m.id and o.deleted_at is null)) as removable`, [beforeIso, limit]);
    return rows.map((row) => def({ id: String(row.id), storageKey: row.removable === true ? str(row.storage_key) : undefined }));
  }

  // ------------------------------------------------------------------------------------------ memória
  async addMemory(input: VeraMemory) {
    await this.pool.query(`insert into vera_memories (id, user_id, tenant_id, workspace_id, kind, text, ref_type, ref_id, source_message_id, importance, expires_at, created_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [input.id, input.userId, input.tenantId ?? null, input.workspaceId ?? null, input.kind, input.text, input.refType ?? null, input.refId ?? null, input.sourceMessageId ?? null, input.importance, input.expiresAt ?? null, input.createdAt]);
  }
  async listMemories(userId: string, filter: { limit: number; kinds?: readonly VeraMemory["kind"][]; nowIso: string }) {
    const { rows } = await this.pool.query(`select * from vera_memories where user_id=$1 and deleted_at is null and (expires_at is null or expires_at > $2) and ($3::text[] is null or kind = any($3)) order by created_at desc limit $4`, [userId, filter.nowIso, filter.kinds ? [...filter.kinds] : null, filter.limit]);
    return rows.map(memory);
  }
  async deleteMemory(userId: string, id: string, at: string) {
    const { rowCount } = await this.pool.query(`update vera_memories set deleted_at=$3 where id=$1 and user_id=$2 and deleted_at is null`, [id, userId, at]);
    return (rowCount ?? 0) > 0;
  }

  // ------------------------------------------------------------------------------------------ tarefas
  async createTask(input: VeraTask) {
    await this.pool.query(`insert into vera_tasks (id, conversation_id, user_id, tenant_id, workspace_id, status, description, waiting_for, action, authorization_quote, attempts, created_at, updated_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [input.id, input.conversationId, input.userId, input.tenantId, input.workspaceId, input.status, input.description, JSON.stringify(input.waitingFor), JSON.stringify(input.action), input.authorizationQuote ?? null, input.attempts, input.createdAt, input.updatedAt]);
  }
  async listTasks(userId: string, status?: VeraTask["status"]) {
    const { rows } = await this.pool.query(`select * from vera_tasks where user_id=$1 and ($2::text is null or status=$2) order by created_at desc limit 50`, [userId, status ?? null]);
    return rows.map(task);
  }
  async listWaitingTasks(limit: number) {
    const { rows } = await this.pool.query(`select * from vera_tasks where status='waiting' order by updated_at limit $1`, [limit]);
    return rows.map(task);
  }
  async updateTask(id: string, patch: Parameters<VeraRepositoryPort["updateTask"]>[1], at: string) {
    await this.pool.query(`update vera_tasks set status=coalesce($2, status), waiting_for=coalesce($3::jsonb, waiting_for), result=coalesce($4::jsonb, result), completed_at=coalesce($5, completed_at), attempts=coalesce($6, attempts), updated_at=$7 where id=$1`,
      [id, patch.status ?? null, patch.waitingFor ? JSON.stringify(patch.waitingFor) : null, patch.result ? JSON.stringify(patch.result) : null, patch.completedAt ?? null, patch.attempts ?? null, at]);
  }

  // ------------------------------------------------------------------------------------------ auditoria
  async findAction(idempotencyKey: string) {
    const { rows } = await this.pool.query(`select * from vera_actions where idempotency_key=$1`, [idempotencyKey]);
    return rows[0] ? action(rows[0]) : undefined;
  }
  async recordAction(input: VeraActionRecord) {
    await this.pool.query(`insert into vera_actions (id, idempotency_key, conversation_id, turn_id, user_id, tenant_id, workspace_id, tool, args, status, result, error, latency_ms) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) on conflict (idempotency_key) do nothing`,
      [input.id, input.idempotencyKey, input.conversationId ?? null, input.turnId ?? null, input.userId, input.tenantId ?? null, input.workspaceId ?? null, input.tool, json(input.args), input.status, json(input.result), input.error ?? null, input.latencyMs ?? null]);
  }
  async listActions(filter: { userId?: string; workspaceId?: string; limit: number }) {
    const { rows } = await this.pool.query(`select * from vera_actions where ($1::text is null or user_id=$1) and ($2::text is null or workspace_id=$2) order by created_at desc limit $3`, [filter.userId ?? null, filter.workspaceId ?? null, filter.limit]);
    return rows.map(action);
  }

  // ------------------------------------------------------------------------------------------ consumo
  async recordUsage(input: VeraUsageRecord) {
    await this.pool.query(`insert into vera_usage (id, conversation_id, turn_id, user_id, tenant_id, workspace_id, operation, provider, model, input_tokens, cached_input_tokens, output_tokens, reasoning_tokens, audio_seconds, equivalent_usd, equivalent_basis, charged_usd, charge_kind, latency_ms, tools, outcome, reasoning_effort, image_inputs, cache_write_tokens)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)`,
    [input.id, input.conversationId ?? null, input.turnId ?? null, input.userId ?? null, input.tenantId ?? null, input.workspaceId ?? null, input.operation, input.provider, input.model ?? null, input.inputTokens ?? null, input.cachedInputTokens ?? null, input.outputTokens ?? null, input.reasoningTokens ?? null, input.audioSeconds ?? null, input.equivalentUsd ?? null, input.equivalentBasis ?? null, input.chargedUsd ?? null, input.chargeKind, input.latencyMs ?? null, input.tools ?? [], input.outcome ?? null, input.reasoningEffort ?? null, input.imageInputs ?? null, input.cacheWriteTokens ?? null]);
  }
  /** Fim da interação: o que ela gastou antes de a empresa ser definida (transcrição, 1ª chamada) passa a ser dessa empresa. */
  async attributeTurnUsage(turnId: string, tenantId: string, workspaceId: string) {
    await this.pool.query(`update vera_usage set workspace_id=$3, tenant_id=coalesce(tenant_id,$2) where turn_id=$1 and workspace_id is null`, [turnId, tenantId, workspaceId]);
  }
  async spentSince(filter: { tenantId?: string; userId?: string; workspaceId?: string; sinceIso: string }) {
    const { rows } = await this.pool.query(`select coalesce(sum(equivalent_usd),0)::float as usd, count(distinct turn_id) filter (where operation='turno')::int as turns from vera_usage where created_at >= $1 and ($2::text is null or tenant_id=$2) and ($3::text is null or user_id=$3) and ($4::text is null or workspace_id=$4)`, [filter.sinceIso, filter.tenantId ?? null, filter.userId ?? null, filter.workspaceId ?? null]);
    return { equivalentUsd: Number(rows[0]?.usd ?? 0), turns: Number(rows[0]?.turns ?? 0) };
  }
  async usageSummary(filter: { sinceIso: string; untilIso: string; tenantId?: string }): Promise<VeraUsageSummaryRow[]> {
    const { rows } = await this.pool.query(`select tenant_id, workspace_id, operation, model, count(*)::int as calls, coalesce(sum(input_tokens),0)::float as input_tokens, coalesce(sum(cached_input_tokens),0)::float as cached, coalesce(sum(output_tokens),0)::float as output_tokens, coalesce(sum(reasoning_tokens),0)::float as reasoning, sum(equivalent_usd)::float as equivalent, sum(charged_usd)::float as charged, avg(latency_ms)::float as latency
      from vera_usage where created_at >= $1 and created_at < $2 and ($3::text is null or tenant_id=$3) group by tenant_id, workspace_id, operation, model order by tenant_id, workspace_id, operation`, [filter.sinceIso, filter.untilIso, filter.tenantId ?? null]);
    return rows.map((row) => ({ tenantId: str(row.tenant_id) ?? null, workspaceId: str(row.workspace_id) ?? null, operation: String(row.operation), model: str(row.model) ?? null, calls: Number(row.calls), inputTokens: Number(row.input_tokens), cachedInputTokens: Number(row.cached), outputTokens: Number(row.output_tokens), reasoningTokens: Number(row.reasoning), equivalentUsd: row.equivalent === null ? null : Number(row.equivalent), chargedUsd: row.charged === null ? null : Number(row.charged), avgLatencyMs: row.latency === null ? null : Math.round(Number(row.latency)) }));
  }

  // ------------------------------------------------------------------------------------------ produção
  async createProductionRequest(input: VeraProductionRequest) {
    const { rows } = await this.pool.query(`insert into production_requests (id, tenant_id, workspace_id, idea_id, format, quantity, notes, requested_by, source, approval_only, status, created_at, target_local)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending',$11,$12) on conflict (workspace_id, idea_id, format) where status in ('pending','claimed') do nothing returning *`,
    [input.id, input.tenantId, input.workspaceId, input.ideaId, input.format, input.quantity, input.notes ?? null, input.requestedBy, input.source, input.approvalOnly, input.createdAt, input.targetLocal ?? null]);
    if (rows[0]) return { request: production(rows[0]), existing: false };
    const { rows: open } = await this.pool.query(`select * from production_requests where workspace_id=$1 and idea_id=$2 and format=$3 and status in ('pending','claimed') limit 1`, [input.workspaceId, input.ideaId, input.format]);
    return { request: production(open[0]), existing: true };
  }
  async getProductionRequest(tenantId: string, workspaceId: string, id: string) {
    const { rows } = await this.pool.query(`select * from production_requests where id=$1 and tenant_id=$2 and workspace_id=$3`, [id, tenantId, workspaceId]);
    return rows[0] ? production(rows[0]) : undefined;
  }
  async listProductionRequests(tenantId: string, workspaceId: string, limit: number) {
    const { rows } = await this.pool.query(`select * from production_requests where tenant_id=$1 and workspace_id=$2 order by created_at desc limit $3`, [tenantId, workspaceId, limit]);
    return rows.map(production);
  }
  async countProductionRequestsSince(workspaceId: string, sinceIso: string) {
    const { rows } = await this.pool.query(`select count(*)::int as total from production_requests where workspace_id=$1 and created_at >= $2 and status <> 'cancelled'`, [workspaceId, sinceIso]);
    return Number(rows[0]?.total ?? 0);
  }
}
