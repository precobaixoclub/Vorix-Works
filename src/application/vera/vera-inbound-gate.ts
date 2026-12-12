import { randomUUID } from "node:crypto";
import { extractLinkCode } from "../../domain/vera/vera.model.js";
import { parseApprovalReply } from "../approvals/whatsapp-approval.js";
import { canonicalApprovalPhone } from "../approvals/whatsapp-approval-service.js";
import type { VeraPhoneLink } from "../../domain/vera/vera.model.js";
import type { VeraRepositoryPort } from "./vera-ports.js";

export type VeraInboundEvent = {
  connectionId: string; externalMessageId: string; chatId: string; chatPhoneE164?: string; chatPn?: string; chatLid?: string;
  isGroup: boolean; fromMe: boolean; messageType: string; body?: string; caption?: string; fileName?: string; mimeType?: string;
  mediaUrl?: string; mediaDirectPath?: string; mediaKey?: string; fileSha256?: string; fileEncSha256?: string; fileSizeBytes?: number;
  quotedExternalMessageId?: string; occurredAt?: string;
};

export type VeraGateDeps = {
  repository: Pick<VeraRepositoryPort, "isOutbound" | "findVerifiedLink" | "findVerifiedLinkByLid" | "attachLid" | "findPendingLinks" | "getOrCreateConversation" | "insertInbound"> & Partial<Pick<VeraRepositoryPort, "enqueueOutbox">>;
  connectionIds: readonly string[];
  /** Homologação: só estes telefones (dígitos com DDI) falam com a Vera. Vazio = todos os vinculados. */
  allowedPhones?: readonly string[];
  /** Homologação: só estes usuários (ids). Vazio = todos. */
  allowedUsers?: readonly string[];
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
  // Eco do que a própria Vera mandou (pelo id da mensagem; não depende de resolver o telefone).
  if (event.fromMe && await deps.repository.isOutbound(event.connectionId, event.externalMessageId)) return { handled: true, reason: "echo" };
  const identity = await resolveVeraSender(deps.repository, event);
  if (!identity) return { handled: false, reason: "no_phone" };
  const { phoneKey, link: verified } = identity;
  if (!isPhoneAllowed(deps.allowedPhones, phoneKey)) return { handled: false, reason: "not_allowed" };
  if (event.fromMe) {
    // O eco pode chegar antes do id ser gravado: num chat de usuário vinculado, confere de novo depois de uma pausa curta.
    if (verified) {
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
  const link = verified;
  if (link && deps.allowedUsers?.length && !deps.allowedUsers.includes(link.userId)) return { handled: false, reason: "not_allowed" };
  if (link) {
    const conversation = await deps.repository.getOrCreateConversation({ id: id(), userId: link.userId, connectionId: event.connectionId, phoneKey });
    await deps.repository.insertInbound({ ...base, userId: link.userId, conversationId: conversation.id, kind: "message" });
    return { handled: true, reason: "linked" };
  }
  // Vínculo novo só com telefone CONFIRMADO pelo WhatsApp na própria mensagem (nunca por LID).
  const linkCode = extractLinkCode(event.body);
  if (identity.source === "phone" && linkCode && (await deps.repository.findPendingLinks(phoneKey)).length) {
    await deps.repository.insertInbound({ ...base, kind: "link_attempt" });
    return { handled: true, reason: "link_attempt" };
  }
  // Telefone LIBERADO para a Vera, mas ainda sem vínculo: em vez de silêncio, orienta como vincular (sem IA, sem dar
  // acesso a nada). Só para telefones da lista explícita — qualquer outro contato do número central segue intocado.
  // A mensagem continua no fluxo normal (Conversas); a orientação sai no máximo uma vez a cada 6 h por telefone.
  if (identity.source === "phone" && deps.allowedPhones?.length && deps.repository.enqueueOutbox) {
    await deps.repository.enqueueOutbox([linkGuidance({ connectionId: event.connectionId, phoneKey, externalMessageId: event.externalMessageId, invalidCode: Boolean(linkCode), at: now() })])
      .catch(() => undefined);
    return { handled: false, reason: "not_linked_guided" };
  }
  return { handled: false, reason: "not_linked" };
}

const GUIDANCE_WINDOW_MS = 6 * 60 * 60 * 1000;

/** Orientação de vínculo (texto fixo, sem IA). Código inválido/expirado responde a cada tentativa; o resto, 1 vez por janela. */
export function linkGuidance(input: { connectionId: string; phoneKey: string; externalMessageId: string; invalidCode: boolean; at: Date }) {
  const body = input.invalidCode
    ? "Não encontrei esse código de vínculo ativo — ele pode ter expirado ou já ter sido usado. No painel, abra *Meu perfil → WhatsApp com a Vera*, gere um código novo e me envie aqui (ele vale por pouco tempo)."
    : "Oi! Aqui é a Vera. 👋 Para eu responder você por aqui, preciso confirmar que este número é seu: no painel, abra *Meu perfil → WhatsApp com a Vera*, toque em *Gerar código* e me envie o código aqui (ele começa com VERA-). Depois disso já sigo com você.";
  const dedupeKey = input.invalidCode
    ? `vera-vinculo-codigo:${input.connectionId}:${input.externalMessageId}`
    : `vera-vinculo-orientacao:${input.connectionId}:${input.phoneKey}:${Math.floor(input.at.getTime() / GUIDANCE_WINDOW_MS)}`;
  return { id: `vera-${randomUUID()}`, connectionId: input.connectionId, phoneKey: input.phoneKey, dedupeKey, body };
}

/**
 * Resposta CITANDO uma mensagem da Vera ("Responder" no WhatsApp) é da Vera, mesmo que comece com "sim"/"1": sem isto,
 * a captura de aprovação poderia tomar um "sim" dado a uma pergunta da Vera como aprovação de outra peça.
 */
export async function isReplyToVera(repository: Pick<VeraRepositoryPort, "isOutbound">, event: Pick<VeraInboundEvent, "connectionId" | "quotedExternalMessageId" | "fromMe" | "isGroup">): Promise<boolean> {
  if (event.fromMe || event.isGroup || !event.quotedExternalMessageId) return false;
  return repository.isOutbound(event.connectionId, event.quotedExternalMessageId);
}


/** Só dígitos do LID ("123456789012345@lid" → "123456789012345"). */
export function lidKeyOf(lid: string | undefined): string | undefined {
  const digits = String(lid ?? "").split("@")[0]!.replace(/\D/g, "");
  return digits.length >= 6 ? digits : undefined;
}

export function isPhoneAllowed(allowed: readonly string[] | undefined, phoneKey: string): boolean {
  if (!allowed?.length) return true;
  return allowed.some((phone) => { try { return canonicalApprovalPhone(phone) === phoneKey; } catch { return false; } });
}

/**
 * Quem mandou? Telefone só quando o WhatsApp o CONFIRMA na mensagem (chatPn / telefone resolvido) — o identificador do chat
 * pode ser um LID, que NUNCA é tratado como telefone. Mensagem só com LID: vale apenas a associação LID ↔ telefone gravada
 * antes, a partir de uma mensagem em que o próprio WhatsApp entregou os dois juntos para um telefone JÁ VERIFICADO.
 */
export async function resolveVeraSender(
  repository: Pick<VeraRepositoryPort, "findVerifiedLink" | "findVerifiedLinkByLid" | "attachLid">,
  event: Pick<VeraInboundEvent, "chatPhoneE164" | "chatPn" | "chatLid">,
): Promise<{ phoneKey: string; link?: VeraPhoneLink; source: "phone" | "lid" } | undefined> {
  const lidKey = lidKeyOf(event.chatLid);
  const confirmed = event.chatPhoneE164 ?? event.chatPn;
  let phoneKey: string | undefined;
  try { phoneKey = confirmed ? canonicalApprovalPhone(confirmed) : undefined; } catch { phoneKey = undefined; }
  if (phoneKey) {
    const link = await repository.findVerifiedLink(phoneKey);
    if (link && lidKey && link.lidKey !== lidKey) await repository.attachLid(link.id, lidKey).catch(() => undefined);
    return { phoneKey, ...(link ? { link } : {}), source: "phone" };
  }
  if (!lidKey) return undefined;
  const link = await repository.findVerifiedLinkByLid(lidKey);
  return link ? { phoneKey: link.phoneKey, link, source: "lid" } : undefined;
}

/**
 * Aprovação EXPLÍCITA (preservada exatamente como hoje): com o código do pedido ("1 K7QZ") ou começando por 1/2.
 * "sim", "ok", "pode seguir", 👍 são ambíguos — para um usuário da Vera podem responder a ela, não a uma peça.
 */
export function isExplicitApprovalReply(text: string | undefined): boolean {
  const parsed = parseApprovalReply(text);
  if (!parsed) return false;
  if (parsed.code) return true;
  const first = String(text).trim().split(/\s+/)[0]!.replace(/[.,!;:]+$/, "");
  return first === "1" || first === "2";
}

/**
 * Resposta AMBÍGUA de quem é usuário da Vera (telefone verificado e permitido): fica com a Vera e não vira aprovação de
 * outra peça. Respostas explícitas (1/2, código, citar a mensagem do pedido) seguem para a aprovação como sempre.
 */
export async function veraOwnsAmbiguousReply(
  deps: { repository: Pick<VeraRepositoryPort, "findVerifiedLink" | "findVerifiedLinkByLid" | "attachLid">; connectionIds: readonly string[]; allowedPhones?: readonly string[]; allowedUsers?: readonly string[]; isApprovalQuote?: (connectionId: string, quotedExternalMessageId: string) => Promise<boolean> },
  event: Pick<VeraInboundEvent, "connectionId" | "chatPhoneE164" | "chatPn" | "chatLid" | "fromMe" | "isGroup" | "body" | "quotedExternalMessageId">,
): Promise<boolean> {
  if (event.fromMe || event.isGroup || !deps.connectionIds.includes(event.connectionId)) return false;
  if (!parseApprovalReply(event.body) || isExplicitApprovalReply(event.body)) return false;
  if (event.quotedExternalMessageId && deps.isApprovalQuote && await deps.isApprovalQuote(event.connectionId, event.quotedExternalMessageId).catch(() => false)) return false;
  const identity = await resolveVeraSender(deps.repository, event);
  return Boolean(identity?.link && isPhoneAllowed(deps.allowedPhones, identity.phoneKey) && (!deps.allowedUsers?.length || deps.allowedUsers.includes(identity.link.userId)));
}
