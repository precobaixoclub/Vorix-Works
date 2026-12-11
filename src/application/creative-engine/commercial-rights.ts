/**
 * AUTORIZAÇÃO COMERCIAL DO CATÁLOGO, POR EMPRESA (12/12/2026). Substitui as listas fixas de produtos liberados/bloqueados
 * que existiam só para uma marca. A regra é universal:
 *  - a empresa declara (registro por workspace, guardado no servidor) que pode divulgar o catálogo: TODO o catálogo
 *    ("all", produtos novos herdam a autorização) ou só os códigos listados ("listed");
 *  - o escopo diz em que MODALIDADES (orgânico, anúncio pago) e CANAIS a divulgação vale — nada fora dele é presumido;
 *  - exceções individuais (bloqueio de um código, com motivo) só quando necessário;
 *  - sem registro: o catálogo PRÓPRIO da empresa vale para divulgação orgânica nos canais dela (anúncio pago, não).
 * Produto de marca conhecida não é descartado por isso: o que decide é a autorização. As peças preservam a foto, a estampa
 * e a marca como são, e nunca afirmam licenciamento, parceria ou patrocínio (não é preciso mencionar licenciamento).
 */

export type CommercialUse = "organic" | "paid";

export type CommercialRights = {
  workspaceId: string;
  /** "all" = todo o catálogo ativo (novos produtos herdam); "listed" = só os códigos em `allowed`. */
  catalog: "all" | "listed";
  allowed: string[];
  uses: { organic: boolean; paid: boolean };
  /** Canais cobertos (minúsculas: instagram, facebook, tiktok, youtube…). Vazio = os canais próprios da empresa. */
  channels: string[];
  exceptions: Array<{ code: string; reason: string }>;
  declaration?: { by: string; role: string; at: string; statement: string };
  /** "declarada" (registro da empresa) ou "padrão" (sem registro). */
  basis: "declarada" | "padrão";
};

const code = (value: unknown) => String(value ?? "").trim();
const CODE_RE = /^[\w.-]{1,40}$/;

/** Sem registro: catálogo próprio, divulgação orgânica nos canais da empresa; anúncio pago não é presumido. */
export function defaultCommercialRights(workspaceId: string): CommercialRights {
  return { workspaceId, catalog: "all", allowed: [], uses: { organic: true, paid: false }, channels: [], exceptions: [], basis: "padrão" };
}

/** Confere o registro da empresa (puro). Registro de outra empresa ou malformado = erro (nunca vira autorização). */
export function parseCommercialRights(raw: unknown, workspaceId: string): { ok: true; rights: CommercialRights } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, rights: defaultCommercialRights(workspaceId) };
  if (typeof raw !== "object") return { ok: false, error: "registro de autorização comercial inválido" };
  const r = raw as Record<string, unknown>;
  if (r.workspaceId !== workspaceId) return { ok: false, error: `registro de autorização de outra empresa (${String(r.workspaceId ?? "?")})` };
  const catalog = r.catalog === "listed" ? "listed" : r.catalog === "all" ? "all" : undefined;
  if (!catalog) return { ok: false, error: "abrangência do catálogo ausente (all|listed)" };
  const allowed = Array.isArray(r.allowed) ? r.allowed.map(code).filter((c) => CODE_RE.test(c)) : [];
  if (catalog === "listed" && !allowed.length) return { ok: false, error: "catálogo \"listed\" sem códigos autorizados" };
  const uses = (r.uses ?? {}) as Record<string, unknown>;
  const channels = Array.isArray(r.channels) ? r.channels.map((c) => code(c).toLowerCase()).filter((c) => /^[a-z]{2,20}$/.test(c)) : [];
  const exceptions = Array.isArray(r.exceptions)
    ? r.exceptions.flatMap((e) => { const item = (e ?? {}) as Record<string, unknown>; const c = code(item.code); return CODE_RE.test(c) ? [{ code: c, reason: code(item.reason).slice(0, 200) || "exceção registrada" }] : []; })
    : [];
  const d = (r.declaration ?? {}) as Record<string, unknown>;
  const statement = code(d.statement);
  if (!statement) return { ok: false, error: "autorização comercial sem a declaração do responsável" };
  return {
    ok: true,
    rights: {
      workspaceId, catalog, allowed, channels, exceptions, basis: "declarada",
      // Modalidade não declarada = não autorizada (nada é presumido).
      uses: { organic: uses.organic === true, paid: uses.paid === true },
      declaration: { by: code(d.by).slice(0, 120), role: code(d.role).slice(0, 120), at: code(d.at).slice(0, 40), statement: statement.slice(0, 1200) },
    },
  };
}

/**
 * Produtos elegíveis para UMA modalidade e os canais de destino (puro). Devolve os códigos elegíveis (na ordem recebida)
 * e o motivo de cada exclusão — a exclusão é sempre explicável (escopo, exceção registrada ou fora da lista declarada).
 */
export function catalogEligibility(rights: CommercialRights, codes: readonly string[], target: { use: CommercialUse; channels?: readonly string[] }): { eligible: string[]; excluded: Array<{ code: string; reason: string }>; scope: string } {
  const unique = [...new Set(codes.map(code).filter(Boolean))];
  const useOk = rights.uses[target.use] === true;
  const outside = rights.channels.length ? (target.channels ?? []).map((c) => c.toLowerCase()).filter((c) => !rights.channels.includes(c)) : [];
  const scope = `${rights.basis}: ${rights.catalog === "all" ? "todo o catálogo" : `${rights.allowed.length} produto(s) listado(s)`}; ${[rights.uses.organic ? "orgânico" : "", rights.uses.paid ? "anúncio pago" : ""].filter(Boolean).join(" + ") || "nenhuma modalidade"}${rights.channels.length ? `; canais ${rights.channels.join(", ")}` : "; canais próprios da empresa"}`;
  if (!useOk) return { eligible: [], excluded: unique.map((c) => ({ code: c, reason: `modalidade ${target.use === "paid" ? "anúncio pago" : "orgânica"} fora da autorização` })), scope };
  if (outside.length) return { eligible: [], excluded: unique.map((c) => ({ code: c, reason: `canal fora da autorização: ${outside.join(", ")}` })), scope };
  const blocked = new Map(rights.exceptions.map((e) => [e.code, e.reason]));
  const listed = new Set(rights.allowed);
  const eligible: string[] = [];
  const excluded: Array<{ code: string; reason: string }> = [];
  for (const c of unique) {
    if (blocked.has(c)) excluded.push({ code: c, reason: `exceção registrada: ${blocked.get(c)}` });
    else if (rights.catalog === "listed" && !listed.has(c)) excluded.push({ code: c, reason: "fora da lista declarada" });
    else eligible.push(c);
  }
  return { eligible, excluded, scope };
}

/** Regra de texto das peças com produtos do catálogo (vale para imagem, carrossel e vídeo). */
export const CATALOG_CLAIMS_RULE = "Produtos do catálogo aparecem como são: foto, estampa, marca e cores reais, sem redesenhar nem trocar. Não afirme licenciamento, parceria oficial, patrocínio ou endosso de nenhuma marca (não é preciso mencionar licenciamento).";
