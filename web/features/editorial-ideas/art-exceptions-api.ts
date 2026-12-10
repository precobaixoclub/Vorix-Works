import { apiClient } from "@/lib/api-client";

/**
 * AUTORIZAÇÃO ARTÍSTICA EXCEPCIONAL (10/12/2026): peças retidas SÓ pela nota artística do motor, para a decisão de quem
 * aprova publicações nesta empresa. Autorizar não publica nada: a peça volta para a aprovação explícita no WhatsApp.
 */
export type ArtExceptionStatus = "pending" | "authorized" | "declined" | "consumed" | "invalidated";
export type ArtException = {
  id: string;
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
  dimensions: Record<string, { ok?: boolean; why?: string }>;
  status: ArtExceptionStatus;
  requestedAt: string;
  decidedByName?: string;
  decidedAt?: string;
  decisionChannel?: string;
  decisionReason?: string;
  consumedAt?: string;
  publicationId?: string;
  invalidatedReason?: string;
};

export const ART_EXCEPTION_STATUS_LABEL: Record<ArtExceptionStatus, string> = {
  pending: "Aguardando sua decisão",
  authorized: "Autorizada (aguardando o motor)",
  declined: "Recusada — nota do motor mantida",
  consumed: "Usada — enviada para aprovação no WhatsApp",
  invalidated: "Invalidada — a imagem mudou",
};

export async function fetchArtExceptions(workspaceId: string): Promise<ArtException[]> {
  return (await apiClient.get<{ items: ArtException[] }>(`/v1/editorial/art-exceptions?workspaceId=${encodeURIComponent(workspaceId)}&status=all`)).items;
}

export async function decideArtException(workspaceId: string, id: string, decision: "authorize" | "decline", reason: string): Promise<ArtException> {
  return (await apiClient.post<{ item: ArtException }>(`/v1/editorial/art-exceptions/${encodeURIComponent(id)}/decision`, { workspaceId, decision, reason })).item;
}
