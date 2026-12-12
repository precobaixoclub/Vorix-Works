import { apiClient } from "@/lib/api-client";

/** Vera (assistente do WhatsApp central): vínculo do telefone da PESSOA, feito só pela sessão autenticada do painel. */
export type VeraAvailability = { active: boolean; mode: "homologation" | "validation" | "operation"; centralNumbers: string[]; restrictedToAllowedPhones: boolean };
export type VeraPhoneLink = { id: string; phone: string; status: "pending" | "verified" | "revoked" | "expired"; verifiedAt?: string; createdAt: string };
export type VeraLinkCode = { id: string; code: string; expiresAt: string; phone: string; instructions: string };

export const getVeraAvailability = () => apiClient.get<VeraAvailability>("/v1/vera/availability");
export const listVeraPhoneLinks = () => apiClient.get<{ links: VeraPhoneLink[] }>("/v1/vera/phone-links");
export const createVeraPhoneLink = (phone: string) => apiClient.post<VeraLinkCode>("/v1/vera/phone-links", { phone });
export const revokeVeraPhoneLink = (id: string) => apiClient.delete<{ revoked: boolean }>(`/v1/vera/phone-links/${encodeURIComponent(id)}`);
