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

/** Linhas para o Diretor: princípios (todos os escopos que valem para o modo) e capacidades do modo. */
export function referenceLines(references, { mode, maxPrinciples = 2 } = {}) {
  const fits = (item) => item.scope === "all" || item.scope === mode || (mode === "conceptual" && item.scope === "software");
  const principles = references.filter((item) => item.kind === "principle" && fits(item)).slice(0, maxPrinciples);
  const capabilities = references.filter((item) => item.kind === "capability" && fits(item));
  return [
    ...(principles.length ? [`PRINCÍPIOS DE REFERÊNCIA (inspiração de agência — NÃO são modelo nem aprovação; não copie cena, texto ou layout): ${principles.map((item) => `${item.principle}${item.doNotCopy ? ` (${item.doNotCopy})` : ""}`).join(" | ")}`] : []),
    ...(capabilities.length ? [`O QUE O COMPOSITOR SABE FAZER COM O MATERIAL REAL (opções, não obrigação): ${capabilities.map((item) => item.principle).join(" | ")}`] : []),
  ];
}
