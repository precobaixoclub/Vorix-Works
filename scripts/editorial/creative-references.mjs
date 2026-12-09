// REFERÊNCIAS CRIATIVAS (06/12/2026, só com a pauta em camadas): princípios profissionais e capacidades reais do
// compositor, em TEXTO (sem imagem: custo baixo e nada para copiar). config/creative-references/index.json
// (copiado para /opt/vorix-editorial/creative-references no servidor).
// - "principle": o que fez uma peça funcionar — inspiração, nunca molde; cada item diz o que NÃO copiar;
// - "capability": o que o compositor sabe fazer com o material real (opção, não obrigação);
// - material só próprio ou autorizado (authorized=true); avaliação experimental NUNCA é tratada como aprovação humana
//   de produção (não entra na memória nem na calibração de notas).
// JavaScript puro (host, sem dist/).

import { readFile } from "node:fs/promises";

export async function loadCreativeReferences(file) {
  try {
    const data = JSON.parse(await readFile(file, "utf8"));
    return Array.isArray(data?.references) ? data.references.filter((item) => item?.authorized === true && typeof item.principle === "string") : [];
  } catch { return []; }
}

/**
 * Linhas para o Diretor: princípios (todos os escopos que valem para o modo) e capacidades do modo.
 * 08/12/2026 (PBC-023): os 2 únicos princípios pressupunham foto gerada ("cena real do público") e iam também ao provedor
 * que não gera foto — o caminho parecia inviável e a demonstração vencia. Agora:
 * - `needs: ["imageGeneration"]` sai quando `imageGeneration === false` (princípio e capacidade);
 * - RODÍZIO determinístico por `seed` (id da pauta): cada pauta vê outros princípios do mesmo acervo, sem pesquisa nova.
 */
// `compositor: false` (09/12/2026, peça completa exclusiva): as capacidades do COMPOSITOR programático (janela, cartão,
// aparelho em perspectiva) não valem para esse caminho — a tela real entra pelo screen_insert do full_ad, descrito à parte.
export function referenceLines(references, { mode, maxPrinciples = 3, imageGeneration, seed = "", compositor = true } = {}) {
  const fits = (item) => item.scope === "all" || item.scope === mode || (mode === "conceptual" && item.scope === "software");
  const doable = (item) => !(imageGeneration === false && Array.isArray(item.needs) && item.needs.includes("imageGeneration"));
  const pool = references.filter((item) => item.kind === "principle" && fits(item) && doable(item));
  let offset = 0;
  for (const char of String(seed)) offset = (offset * 31 + char.charCodeAt(0)) >>> 0;
  const principles = pool.length <= maxPrinciples ? pool : Array.from({ length: maxPrinciples }, (_, index) => pool[(offset + index) % pool.length]);
  const capabilities = compositor ? references.filter((item) => item.kind === "capability" && fits(item) && doable(item)) : [];
  return [
    ...(principles.length ? [`PRINCÍPIOS DE REFERÊNCIA (inspiração de agência — NÃO são modelo nem aprovação; não copie cena, texto ou layout): ${principles.map((item) => `${item.principle}${item.doNotCopy ? ` (${item.doNotCopy})` : ""}`).join(" | ")}`] : []),
    ...(capabilities.length ? [`O QUE O COMPOSITOR SABE FAZER COM O MATERIAL REAL (opções, não obrigação): ${capabilities.map((item) => item.principle).join(" | ")}`] : []),
  ];
}
