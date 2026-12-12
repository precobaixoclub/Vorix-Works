import { randomUUID } from "node:crypto";
import { extractLinkCode } from "../../domain/vera/vera.model.js";
import { canonicalApprovalPhone } from "../approvals/whatsapp-approval-service.js";
import type { VeraRepositoryPort } from "./vera-ports.js";

export type VeraInboundEvent = {
  connectionId: string; externalMessageId: string; chatId: string; chatPhoneE164?: string; chatPn?: string;
  isGroup: boolean; fromMe: boolean; messageType: string; body?: string; caption?: string; fileName?: string; mimeType?: string;
  mediaUrl?: string; mediaDirectPath?: string; mediaKey?: string; fileSha256?: string; fileEncSha256?: string; fileSizeBytes?: number;
  quotedExternalMessageId?: string; occurredAt?: string;
};

export type VeraGateDeps = {
  repository: Pick<VeraRepositoryPort, "isOutbound" | "findVerifiedLink" | "findPendingLinks" | "getOrCreateConversation" | "insertInbound">;
  connectionIds: readonly string[];
  idGenerator?: () => string;
  now?: () => Date;
  echoWaitMs?: number;
};

/**
 * Decide se uma mensagem do WhatsApp pertence à Vera e, se sim, grava (idempotente por conexão + id da mensagem) para o
 * processamento assíncrono. É rápido e não chama IA: roda dentro do worker do inbox, sem segurar a fila.
 * Pertence à Vera só se: a conexão é o número central configurado, não é grupo e o telefone tem VÍNCULO VERIFICADO (ou
 * envia um código de vínculo que está pendente para aquele telefone). Qualquer outra mensagem segue o fluxo normal
 * (aprovações e Conversas) — a Vera nunca "rouba" o atendimento de quem não é usuário vinculado.
 */
export async function routeInboundToVera(deps: VeraGateDeps, event: VeraInboundEvent): Promise<{ handled: boolean; reason: string }> {
  const id = deps.idGenerator ?? (() => `vera-${randomUUID()}`);
  const now = deps.now ?? (() => new Date());
  if (!deps.connectionIds.includes(event.connectionId)) return { handled: false, reason: "connection" };
  if (event.isGroup) return { handled: false, reason: "group" };
  let phoneKey: string;
  try { phoneKey = canonicalApprovalPhone(event.chatPhoneE164 ?? event.chatPn ?? event.chatId); } catch { return { handled: false, reason: "no_phone" }; }
  if (!phoneKey) return { handled: false, reason: "no_phone" };
  if (event.fromMe) {
    // Eco do que a própria Vera mandou: fica fora das Conversas. O eco pode chegar antes do id ser gravado.
    if (await deps.repository.isOutbound(event.connectionId, event.externalMessageId)) return { handled: true, reason: "echo" };
    if (await deps.repository.findVerifiedLink(phoneKey)) {
      await new Promise((resolve) => setTimeout(resolve, deps.echoWaitMs ?? 2_500));
      if (await deps.repository.isOutbound(event.connectionId, event.externalMessageId)) return { handled: true, reason: "echo" };
    }
    return { handled: false, reason: "from_me" };
  }
  const sentAt = event.occurredAt && !Number.isNaN(new Date(event.occurredAt).getTime()) ? new Date(event.occurredAt).toISOString() : now().toISOString();
  const base = {
    id: id(), connectionId: event.connectionId, externalMessageId: event.externalMessageId, phoneKey,
    ...(event.chatPhoneE164 ? { phoneE164: event.chatPhoneE164 } : {}), messageType: event.messageType,
    ...(event.body ? { body: event.body.slice(0, 20_000) } : {}), ...(event.caption ? { caption: event.caption.slice(0, 4_000) } : {}),
    ...(event.fileName ? { fileName: event.fileName.slice(0, 300) } : {}), ...(event.mimeType ? { mimeType: event.mimeType } : {}),
    ...(event.mediaDirectPath || event.mediaUrl ? { mediaRef: { ...(event.mediaUrl ? { url: event.mediaUrl } : {}), ...(event.mediaDirectPath ? { directPath: event.mediaDirectPath } : {}), ...(event.mediaKey ? { mediaKey: event.mediaKey } : {}), ...(event.fileSha256 ? { fileSha256: event.fileSha256 } : {}), ...(event.fileEncSha256 ? { fileEncSha256: event.fileEncSha256 } : {}), ...(event.fileSizeBytes ? { fileSizeBytes: event.fileSizeBytes } : {}) } } : {}),
    ...(event.quotedExternalMessageId ? { quotedExternalMessageId: event.quotedExternalMessageId } : {}), sentAt,
  };
  const link = await deps.repository.findVerifiedLink(phoneKey);
  if (link) {
    const conversation = await deps.repository.getOrCreateConversation({ id: id(), userId: link.userId, connectionId: event.connectionId, phoneKey });
    await deps.repository.insertInbound({ ...base, userId: link.userId, conversationId: conversation.id, kind: "message" });
    return { handled: true, reason: "linked" };
  }
  if (extractLinkCode(event.body) && (await deps.repository.findPendingLinks(phoneKey)).length) {
    await deps.repository.insertInbound({ ...base, kind: "link_attempt" });
    return { handled: true, reason: "link_attempt" };
  }
  return { handled: false, reason: "not_linked" };
}

/**
 * Resposta CITANDO uma mensagem da Vera ("Responder" no WhatsApp) é da Vera, mesmo que comece com "sim"/"1": sem isto,
 * a captura de aprovação poderia tomar um "sim" dado a uma pergunta da Vera como aprovação de outra peça.
 */
export async function isReplyToVera(repository: Pick<VeraRepositoryPort, "isOutbound">, event: Pick<VeraInboundEvent, "connectionId" | "quotedExternalMessageId" | "fromMe" | "isGroup">): Promise<boolean> {
  if (event.fromMe || event.isGroup || !event.quotedExternalMessageId) return false;
  return repository.isOutbound(event.connectionId, event.quotedExternalMessageId);
}
