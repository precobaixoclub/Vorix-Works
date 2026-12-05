/**
 * Repertório especializado do Diretor Criativo, carregado SELETIVAMENTE: só as linhas do segmento, do modo
 * e do formato desta pauta (poucas linhas, poucos tokens). São princípios de direção de arte, não modelos —
 * o Diretor decide o que serve; nada aqui fixa layout, fonte ou arquétipo.
 */
import type { MemoryPlanRules } from "./creative-memory.js";

export interface ExpertiseInput {
  businessKind?: string;
  presentation?: string;
  mode?: string;
  format?: string;
  rules?: Partial<MemoryPlanRules>;
}

const FASHION = [
  "Moda: a peça é a protagonista — enquadramento editorial (corpo inteiro, meio corpo ou detalhe do tecido/estampa), luz que revela textura; nunca peça genérica inventada.",
  "Moda: cor e atitude contam a história; o texto curto acompanha a imagem, não disputa com ela.",
];
const PRODUCT = [
  "Produto físico: mostre o produto real do catálogo, inteiro e reconhecível; contexto de uso só se ajudar a entender o benefício.",
];
const SOFTWARE = [
  "Software: o produto real é a prova — a tela verdadeira, legível, no ponto que o texto promete; ampliar o trecho certo vale mais que mostrar a página inteira.",
  "Software: a cena mostra o RESULTADO para quem usa (tempo ganho, cliente atendido, venda feita), reconhecível em 1 segundo.",
];
const SOFTWARE_CONCEPTUAL = [
  "Sem tela nesta peça: a imagem precisa ser uma situação concreta do público (pessoa, lugar, momento) ligada ao texto — não um símbolo que precise de explicação.",
];
const CAROUSEL = [
  "Carrossel: uma linha visual contínua (mesma paleta, mesma família tipográfica, ritmo de composição) e cada tela com conteúdo próprio — nenhuma imagem repetida entre telas.",
  "Carrossel: a capa promete, as telas do meio provam com material diferente, a última fecha com a chamada.",
];

export function expertiseFor(input: ExpertiseInput): string[] {
  const out: string[] = [];
  const physical = input.businessKind === "physical_products" || input.mode === "physical_product";
  if (physical) out.push(...(input.presentation === "fashion_campaign" ? FASHION : PRODUCT));
  else if (input.businessKind === "software") {
    out.push(...SOFTWARE);
    if (input.mode === "conceptual") out.push(...SOFTWARE_CONCEPTUAL);
  }
  if (input.format === "carousel") out.push(...(input.rules?.distinctAssets ? CAROUSEL : CAROUSEL.slice(0, 1)));
  return out.slice(0, 5);
}
