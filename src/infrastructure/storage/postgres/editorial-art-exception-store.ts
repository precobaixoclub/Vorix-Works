import type { Pool } from "pg";

/**
 * AUTORIZAÇÃO ARTÍSTICA EXCEPCIONAL — lado do piloto (10/12/2026, migração 0219). O piloto só REGISTRA o pedido (peça
 * retida SÓ pela nota artística) e CONSOME a autorização que uma pessoa deu no painel; nunca decide. Tudo preso à imagem
 * exata (sha256) e à pauta. As validações de entrada ficam no backend do piloto; aqui, só o SQL (testado contra Postgres).
 */
export type ArtExceptionScope = { tenantId: string; workspaceId: string };
export type ArtExceptionRequestInput = {
  sha256: string; ideaExternalId: string; runId: string; ideaId?: string | null; ideaTitle?: string | null; versionLabel?: string | null;
  width?: number | null; height?: number | null; preview?: Buffer | null; caption?: string | null; artMean: number; artMinimum: number;
  artDetail?: string | null; retentionReason?: string | null; dimensions?: Record<string, unknown>;
};

const text = (value: unknown, max: number) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);

/** Registra o pedido (um por imagem exata em cada empresa). Outra imagem retida para a mesma pauta invalida o pedido antigo. */
export async function requestArtException(pool: Pool, scope: ArtExceptionScope, input: ArtExceptionRequestInput, newId: () => string) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock(hashtext('editorial_art_exceptions'))");
    await client.query(`update editorial_art_exceptions set status='invalidated', invalidated_at=now(), invalidated_reason=$4
      where tenant_id=$1 and workspace_id=$2 and idea_external_id=$3 and image_sha256<>$5 and status in ('pending','authorized')`,
    [scope.tenantId, scope.workspaceId, input.ideaExternalId, `outra imagem retida para a mesma pauta (sha256 ${input.sha256.slice(0, 16)}) — a autorização vale só para a imagem exata`, input.sha256]);
    const id = newId();
    await client.query(`insert into editorial_art_exceptions (id, tenant_id, workspace_id, idea_id, idea_external_id, idea_title, run_id, version_label, image_sha256, image_width, image_height, preview_jpeg,
        caption, engine_art_mean, art_minimum, engine_art_detail, retention_reason, dimensions) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb)
      on conflict (workspace_id, image_sha256) do nothing`,
    [id, scope.tenantId, scope.workspaceId, text(input.ideaId, 120), input.ideaExternalId.slice(0, 120), text(input.ideaTitle, 300), input.runId.slice(0, 120), text(input.versionLabel, 120) ?? "versão retida",
      input.sha256, Number.isInteger(input.width) ? input.width : null, Number.isInteger(input.height) ? input.height : null, input.preview ?? null, text(input.caption, 2200), input.artMean, input.artMinimum,
      text(input.artDetail, 1500), text(input.retentionReason, 1500) ?? "nota artística abaixo do piso", JSON.stringify(input.dimensions && typeof input.dimensions === "object" ? input.dimensions : {}).slice(0, 8000)]);
    const { rows: [row] } = await client.query<{ id: string; status: string; decided_by_name: string | null; decided_at: Date | null; tenant_id: string }>(
      "select id, status, decided_by_name, decided_at, tenant_id from editorial_art_exceptions where workspace_id=$1 and image_sha256=$2", [scope.workspaceId, input.sha256]);
    await client.query("commit");
    if (!row || row.tenant_id !== scope.tenantId) throw new Error("Pedido de exceção artística em conflito com outra conta");
    return { id: row.id, status: row.status, created: row.id === id, ...(row.decided_by_name ? { decidedBy: row.decided_by_name } : {}), ...(row.decided_at ? { decidedAt: new Date(row.decided_at).toISOString() } : {}) };
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Consumo ATÔMICO: só uma execução usa a autorização, e só para a mesma pauta e a mesma imagem. */
export async function claimArtException(pool: Pool, scope: ArtExceptionScope, input: { sha256: string; runId: string; ideaExternalId: string }) {
  const { rows: [row] } = await pool.query<{ id: string; engine_art_mean: string; art_minimum: string; decided_by_user_id: string; decided_by_name: string | null; decided_at: Date | null; decision_channel: string | null; decision_reason: string | null }>(
    `update editorial_art_exceptions set status='consumed', consumed_at=now(), consumed_run_id=$5
      where tenant_id=$1 and workspace_id=$2 and image_sha256=$3 and idea_external_id=$4 and status='authorized'
      returning id, engine_art_mean, art_minimum, decided_by_user_id, decided_by_name, decided_at, decision_channel, decision_reason`,
    [scope.tenantId, scope.workspaceId, input.sha256, input.ideaExternalId, input.runId.slice(0, 120)]);
  if (!row) {
    const { rows: [current] } = await pool.query<{ id: string; status: string }>("select id, status from editorial_art_exceptions where tenant_id=$1 and workspace_id=$2 and image_sha256=$3", [scope.tenantId, scope.workspaceId, input.sha256]);
    return { claimed: false as const, id: current?.id ?? null, status: current?.status ?? null };
  }
  return { claimed: true as const, exception: { id: row.id, engineArtMean: Number(row.engine_art_mean), artMinimum: Number(row.art_minimum), decidedByUserId: row.decided_by_user_id,
    decidedBy: row.decided_by_name ?? row.decided_by_user_id, decidedAt: row.decided_at ? new Date(row.decided_at).toISOString() : null, channel: row.decision_channel, reason: row.decision_reason } };
}

/** A execução que consumiu falhou antes de criar a publicação: a autorização volta a valer (para a mesma imagem). */
export async function releaseArtException(pool: Pool, scope: ArtExceptionScope, input: { id: string; runId: string }) {
  const { rowCount } = await pool.query(`update editorial_art_exceptions set status='authorized', consumed_at=null, consumed_run_id=null
    where id=$1 and tenant_id=$2 and workspace_id=$3 and status='consumed' and consumed_run_id=$4 and publication_id is null`, [input.id, scope.tenantId, scope.workspaceId, input.runId]);
  return { released: rowCount === 1 };
}

/** Na publicação: a autorização consumida por ESTA execução, para ESTA imagem e ESTA pauta, ainda sem publicação. */
export async function consumedArtExceptionMatches(pool: Pool, scope: ArtExceptionScope, input: { id: string; runId: string; sha256: string; ideaExternalId: string }) {
  const { rows: [granted] } = await pool.query(`select id from editorial_art_exceptions where id=$1 and tenant_id=$2 and workspace_id=$3 and status='consumed' and consumed_run_id=$4
    and image_sha256=$5 and idea_external_id=$6 and publication_id is null`, [input.id, scope.tenantId, scope.workspaceId, input.runId, input.sha256, input.ideaExternalId]);
  return Boolean(granted);
}

/** Liga a publicação criada à autorização consumida (auditoria: qual post saiu com a exceção). */
export async function linkArtExceptionPublication(pool: Pool, scope: ArtExceptionScope, input: { id: string; publicationId: string }) {
  const { rowCount } = await pool.query("update editorial_art_exceptions set publication_id=$2 where id=$1 and tenant_id=$3 and workspace_id=$4 and status='consumed' and publication_id is null",
    [input.id, input.publicationId, scope.tenantId, scope.workspaceId]);
  return { linked: rowCount === 1 };
}
