import type { Pool } from "pg";
import type { ArtException, ArtExceptionRepositoryPort, ArtExceptionStatus } from "../../../application/approvals/art-exceptions.js";

type Row = {
  id: string; tenant_id: string; workspace_id: string; idea_external_id: string; idea_title: string | null; run_id: string; version_label: string; image_sha256: string;
  image_width: number | null; image_height: number | null; preview_jpeg: Buffer | null; caption: string | null; engine_art_mean: string; art_minimum: string; engine_art_detail: string | null;
  retention_reason: string; dimensions: Record<string, unknown> | null; status: ArtExceptionStatus; requested_at: Date; decided_by_user_id: string | null; decided_by_name: string | null;
  decided_at: Date | null; decision_channel: string | null; decision_reason: string | null; consumed_at: Date | null; consumed_run_id: string | null; publication_id: string | null;
  invalidated_at: Date | null; invalidated_reason: string | null;
};

const iso = (value: Date | null) => (value ? value.toISOString() : undefined);
const opt = <T>(value: T | null) => (value === null ? undefined : value);

function toModel(row: Row): ArtException {
  return {
    id: row.id, tenantId: row.tenant_id, workspaceId: row.workspace_id, ideaExternalId: row.idea_external_id, ideaTitle: opt(row.idea_title), runId: row.run_id, versionLabel: row.version_label,
    imageSha256: row.image_sha256, imageWidth: opt(row.image_width), imageHeight: opt(row.image_height),
    previewDataUrl: row.preview_jpeg?.length ? `data:image/jpeg;base64,${row.preview_jpeg.toString("base64")}` : undefined,
    caption: opt(row.caption), engineArtMean: Number(row.engine_art_mean), artMinimum: Number(row.art_minimum), engineArtDetail: opt(row.engine_art_detail), retentionReason: row.retention_reason,
    dimensions: row.dimensions ?? {}, status: row.status, requestedAt: row.requested_at.toISOString(), decidedByUserId: opt(row.decided_by_user_id), decidedByName: opt(row.decided_by_name),
    decidedAt: iso(row.decided_at), decisionChannel: opt(row.decision_channel), decisionReason: opt(row.decision_reason), consumedAt: iso(row.consumed_at), consumedRunId: opt(row.consumed_run_id),
    publicationId: opt(row.publication_id), invalidatedAt: iso(row.invalidated_at), invalidatedReason: opt(row.invalidated_reason),
  };
}

/** Autorizações artísticas excepcionais (migração 0219). Pedido criado pelo piloto; decisão só por aqui, atômica. */
export class PostgresArtExceptionRepository implements ArtExceptionRepositoryPort {
  constructor(private readonly pool: Pool) {}

  async list(input: { tenantId: string; workspaceId: string; statuses?: readonly ArtExceptionStatus[]; limit: number }): Promise<ArtException[]> {
    const { rows } = await this.pool.query<Row>(`select * from editorial_art_exceptions where tenant_id=$1 and workspace_id=$2 and ($3::text[] is null or status = any($3::text[]))
      order by (status='pending') desc, requested_at desc limit $4`, [input.tenantId, input.workspaceId, input.statuses ? [...input.statuses] : null, input.limit]);
    return rows.map(toModel);
  }

  async get(input: { tenantId: string; workspaceId: string; id: string }): Promise<ArtException | undefined> {
    const { rows: [row] } = await this.pool.query<Row>("select * from editorial_art_exceptions where id=$1 and tenant_id=$2 and workspace_id=$3", [input.id, input.tenantId, input.workspaceId]);
    return row ? toModel(row) : undefined;
  }

  async decide(input: { tenantId: string; workspaceId: string; id: string; status: "authorized" | "declined"; userId: string; channel: string; reason: string; at: Date }): Promise<ArtException | undefined> {
    const { rows: [row] } = await this.pool.query<Row>(`update editorial_art_exceptions set status=$4, decided_by_user_id=$5, decided_by_name=(select u.name from users u where u.id=$5), decided_at=$6,
        decision_channel=$7, decision_reason=$8 where id=$1 and tenant_id=$2 and workspace_id=$3 and status='pending' returning *`,
    [input.id, input.tenantId, input.workspaceId, input.status, input.userId, input.at, input.channel, input.reason]);
    return row ? toModel(row) : undefined;
  }
}
