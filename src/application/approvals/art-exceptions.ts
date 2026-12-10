/**
 * AUTORIZAÇÃO ARTÍSTICA EXCEPCIONAL (10/12/2026, migração 0219).
 *
 * O motor retém uma peça quando a média das notas de arte fica abaixo do piso (7,0), mesmo que ela tenha passado em todas
 * as outras validações. Aqui uma pessoa AUTENTICADA, com a permissão de aprovar publicações NAQUELA empresa, pode
 * autorizar (ou recusar) uma exceção — só para a dimensão artística e só para a imagem exata (sha256) daquela versão.
 *
 * O que a autorização NÃO faz: não muda o piso global, não apaga a nota do motor nem o motivo da retenção, não vale para
 * outra imagem (imagem modificada = outro sha256), não publica nada. O piloto só a usa quando reencontra a MESMA imagem
 * retida só pela nota artística; a publicação continua dependendo da aprovação explícita no WhatsApp.
 * Nenhuma IA autoriza: a decisão só entra por esta rota, com a sessão da pessoa.
 */
export type ArtExceptionStatus = "pending" | "authorized" | "declined" | "consumed" | "invalidated";
export const ART_EXCEPTION_STATUSES: readonly ArtExceptionStatus[] = ["pending", "authorized", "declined", "consumed", "invalidated"];
export type ArtExceptionDecision = "authorize" | "decline";

export type ArtException = {
  id: string;
  tenantId: string;
  workspaceId: string;
  ideaExternalId: string;
  ideaTitle?: string;
  runId: string;
  versionLabel: string;
  imageSha256: string;
  imageWidth?: number;
  imageHeight?: number;
  previewDataUrl?: string;
  caption?: string;
  engineArtMean: number;
  artMinimum: number;
  engineArtDetail?: string;
  retentionReason: string;
  dimensions: Record<string, unknown>;
  status: ArtExceptionStatus;
  requestedAt: string;
  decidedByUserId?: string;
  decidedByName?: string;
  decidedAt?: string;
  decisionChannel?: string;
  decisionReason?: string;
  consumedAt?: string;
  consumedRunId?: string;
  publicationId?: string;
  invalidatedAt?: string;
  invalidatedReason?: string;
};

export interface ArtExceptionRepositoryPort {
  list(input: { tenantId: string; workspaceId: string; statuses?: readonly ArtExceptionStatus[]; limit: number }): Promise<ArtException[]>;
  /** Decide SÓ o pedido pendente (atômico): devolve undefined se não existe nesta empresa ou se já foi decidido. */
  decide(input: { tenantId: string; workspaceId: string; id: string; status: "authorized" | "declined"; userId: string; channel: string; reason: string; at: Date }): Promise<ArtException | undefined>;
  get(input: { tenantId: string; workspaceId: string; id: string }): Promise<ArtException | undefined>;
}

export type ArtExceptionDeps = { repository: ArtExceptionRepositoryPort; now: () => Date };

export const ART_EXCEPTION_REASON_MIN = 10;
export const ART_EXCEPTION_REASON_MAX = 600;

export async function listArtExceptions(deps: ArtExceptionDeps, input: { tenantId: string; workspaceId: string; status?: ArtExceptionStatus | "all" }) {
  const statuses = !input.status || input.status === "all" ? undefined : [input.status];
  return deps.repository.list({ tenantId: input.tenantId, workspaceId: input.workspaceId, ...(statuses ? { statuses } : {}), limit: 30 });
}

/**
 * Decisão humana sobre UM pedido pendente. Autorizar exige motivo (fica registrado com quem, quando e o canal); recusar
 * também (o motivo explica por que a nota do motor foi mantida). Decisão é definitiva — não há segunda decisão.
 */
export async function decideArtException(deps: ArtExceptionDeps, input: { tenantId: string; workspaceId: string; id: string; decision: ArtExceptionDecision; reason: string; userId: string }) {
  const reason = String(input.reason ?? "").replace(/\s+/g, " ").trim();
  if (reason.length < ART_EXCEPTION_REASON_MIN) throw new Error(`ART_EXCEPTION_REASON: escreva o motivo da decisão (mínimo ${ART_EXCEPTION_REASON_MIN} caracteres).`);
  if (reason.length > ART_EXCEPTION_REASON_MAX) throw new Error(`ART_EXCEPTION_REASON: motivo longo demais (máximo ${ART_EXCEPTION_REASON_MAX} caracteres).`);
  if (input.decision !== "authorize" && input.decision !== "decline") throw new Error("ART_EXCEPTION_DECISION: decisão inválida.");
  const decided = await deps.repository.decide({ tenantId: input.tenantId, workspaceId: input.workspaceId, id: input.id, status: input.decision === "authorize" ? "authorized" : "declined", userId: input.userId, channel: "painel (sessão autenticada)", reason, at: deps.now() });
  if (decided) return decided;
  const current = await deps.repository.get({ tenantId: input.tenantId, workspaceId: input.workspaceId, id: input.id });
  if (!current) throw new Error("ART_EXCEPTION_NOT_FOUND: pedido de exceção artística não encontrado nesta empresa.");
  throw new Error(`ART_EXCEPTION_ALREADY_DECIDED: este pedido já está "${current.status}" — a decisão é definitiva.`);
}
