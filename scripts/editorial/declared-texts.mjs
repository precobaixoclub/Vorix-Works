/**
 * TEXTOS COMPLEMENTARES DECLARADOS — forma única de lê-los no piloto (09/12/2026, prova PBC-036b).
 *
 * O backend (dist: advertising-copy.ts) confere e devolve `copy.extras`; um complementar pode ser uma LISTA de rótulos
 * (`kind: "rotulos"`, `items: [...]`) — "Mercado Livre · Shopee · KaBuM! · AliExpress" nas quatro placas do conceito.
 * Todo lugar que trata o texto visível da peça (pedido ao gerador, conferência antes do gasto, leitura do texto na arte,
 * enquadramento, contrato, pacote do designer) usa estas funções: cada rótulo é um texto declarado por si.
 * `essential` = o conceito depende deste texto (Diretor declarou ou o conceito o cita) — ver creative-integrity.mjs.
 */

export const EXTRA_ROLES = Object.freeze({
  selo_editorial: "selo editorial",
  chamada_secundaria: "chamada secundária",
  tipografico: "elemento tipográfico",
  informacao_comercial: "informação comercial",
  rotulos: "rótulo",
});

/** Rótulos de um complementar (a lista; ou o próprio texto, quando não é lista). */
export function extraItems(extra) {
  const items = Array.isArray(extra?.items) ? extra.items.map((item) => String(item ?? "").trim()).filter(Boolean) : [];
  if (items.length) return items;
  const text = String(extra?.text ?? "").trim();
  return text ? [text] : [];
}

/** Cada texto visível declarado como complementar: [{ role, text, kind, essential, group }] — um por rótulo. */
export function extraEntries(extras) {
  const out = [];
  for (const extra of Array.isArray(extras) ? extras : []) {
    const items = extraItems(extra);
    for (const text of items) out.push({ role: EXTRA_ROLES[extra?.kind] ?? "texto complementar", text, kind: extra?.kind ?? null, essential: extra?.essential === true, ...(items.length > 1 ? { group: String(extra.text ?? items.join(" · ")) } : {}) });
  }
  return out;
}

/** Os textos (um por rótulo). */
export const extraTexts = (extras) => extraEntries(extras).map((item) => item.text);

/**
 * Como os complementares aparecem num pedido/pacote: lista = "rótulos (um por elemento): "A"; "B""; texto único =
 * `tipo "texto"`. Essencial ≠ opcional: o essencial vai marcado como parte do conceito, o resto continua opcional.
 */
export function describeExtras(extras, { purpose = false } = {}) {
  return (Array.isArray(extras) ? extras : []).map((extra) => {
    const items = extraItems(extra);
    const tag = extra?.essential ? " [essencial ao conceito — obrigatório]" : " [opcional]";
    const why = purpose && extra?.purpose ? ` (${extra.purpose})` : "";
    return items.length > 1
      ? `rótulos${tag}${why}: ${items.map((item) => `"${item}"`).join("; ")}`
      : `${EXTRA_ROLES[extra?.kind] ?? "complementar"}${tag}${why} "${items[0] ?? ""}"`;
  }).join("; ");
}
