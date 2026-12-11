// AUTORIZAÇÃO COMERCIAL POR EMPRESA (12/12/2026): registro por workspace em
// /var/lib/vorix-codex/commercial-rights/<workspaceId>.json (mesmo padrão de brand-voices e brand-facts — dado da empresa,
// nunca lista fixa no código). O piloto lê o registro e o envia junto do pedido ao backend, que confere com a regra
// universal (dist: creative-engine/commercial-rights.js) e decide quais produtos do catálogo são elegíveis.
// Sem registro = padrão da regra (catálogo próprio, divulgação orgânica). Registro ilegível = erro (nunca vira autorização).
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const COMMERCIAL_RIGHTS_DIR = "/var/lib/vorix-codex/commercial-rights";

/** Registro bruto da empresa (ou undefined). Só lê o arquivo dela; o conteúdo é conferido no backend. */
export async function readCommercialRights(workspaceId, { root = COMMERCIAL_RIGHTS_DIR } = {}) {
  if (!/^[\w-]+$/.test(String(workspaceId ?? ""))) return undefined;
  const file = join(root, `${workspaceId}.json`);
  if (!existsSync(file)) return undefined;
  const raw = JSON.parse(await readFile(file, "utf8"));
  if (raw?.workspaceId !== workspaceId) throw new Error(`autorização comercial de outra empresa no registro de ${workspaceId}`);
  return raw;
}

/** Pedido ao backend com a autorização da empresa anexada (pedidos sem empresa seguem iguais). */
export async function withCommercialRights(request, options) {
  if (!request || typeof request !== "object" || !request.workspaceId || request.commercialRights !== undefined) return request;
  const raw = await readCommercialRights(request.workspaceId, options);
  return raw ? { ...request, commercialRights: raw } : request;
}
