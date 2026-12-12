/**
 * DADOS COMERCIAIS REAIS PARA AS PAUTAS (12/12/2026). Antes de pedir uma peça que cite preço, oferta, desconto ou
 * comparação, a Vera consulta as fontes reais da empresa — catálogo da Vorix, fontes públicas do próprio site da empresa
 * (configuradas por empresa) e marketplaces conectados — e leva para a pauta o dado com a fonte e a hora da consulta.
 * O motor só deixa o texto afirmar o que está na pauta ou nos fatos verificados; com o dado lá, a peça pode citá-lo.
 * Mecanismo universal: cada empresa tem as fontes que tem; nenhuma regra é específica de uma marca.
 */
export type CommercialOffer = { store: string; price: number };
export type CommercialProduct = {
  name: string;
  category?: string;
  offers: CommercialOffer[];
  /** O mesmo produto comparado de verdade em lojas diferentes (a fonte afirma). */
  realComparison: boolean;
  /** A fonte considera o preço confiável. */
  trusted: boolean;
  referencePrice?: number;
  discountPct?: number;
};
export type CommercialSourceResult = {
  source: string;
  kind: "site_da_empresa" | "marketplace";
  status: "ok" | "vazio" | "indisponivel";
  consultedAt: string;
  products: CommercialProduct[];
  note?: string;
};

export interface VeraCommercialDataPort {
  /** Fontes configuradas desta empresa ([] = nenhuma além do catálogo). Só leitura. */
  search(scope: { tenantId: string; workspaceId: string }, input: { query: string; limit: number; onlyComparisons: boolean; now: Date }): Promise<CommercialSourceResult[]>;
}

const BRL = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** "R$ 1.299,90" — o mesmo formato que o texto da peça usa, para a conferência do motor reconhecer o número. */
export const priceBR = (value: number) => `R$ ${BRL.format(value)}`;

const STORE_LABEL: Record<string, string> = {
  mercado_livre: "Mercado Livre", mercadolivre: "Mercado Livre", kabum: "KaBuM!", shopee: "Shopee", amazon: "Amazon", magalu: "Magalu",
  magazine_luiza: "Magalu", aliexpress: "AliExpress", casas_bahia: "Casas Bahia", casasbahia: "Casas Bahia", americanas: "Americanas",
  pontofrio: "Ponto Frio", ponto_frio: "Ponto Frio", carrefour: "Carrefour", fast_shop: "Fast Shop", terabyte: "Terabyte", pichau: "Pichau",
};
export const storeLabel = (code: string) => STORE_LABEL[code.toLowerCase()] ?? code.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

/** Fato pronto para a pauta (fatosInformadosAdicionais): produto, preço por loja, fonte e hora — preço muda. */
export function offerFact(product: CommercialProduct, source: string, consultedLabel: string): string {
  const offers = [...product.offers].sort((a, b) => a.price - b.price).map((offer) => `${priceBR(offer.price)} ${offer.store === "o catálogo" ? "no catálogo" : `em ${offer.store}`}`);
  const name = product.name.length > 110 ? `${product.name.slice(0, 107).trimEnd()}...` : product.name;
  const extra = product.discountPct && product.referencePrice && product.offers.length === 1 ? ` (${Math.round(product.discountPct)}% abaixo da referência de ${priceBR(product.referencePrice)})` : "";
  return `${name}: ${offers.join(" e ")}${extra} — preços vistos em ${source} em ${consultedLabel}; podem mudar.`.slice(0, 400);
}

/**
 * Pauta que DEPENDE de número comercial (mostrar/comparar preço, desconto, oferta) sem nenhum valor registrado nela.
 * Frases que negam ("sem preços", "sem comparação numérica") não contam. Devolve o trecho que exige o dado, ou undefined.
 */
export function commercialDataGap(idea: { title?: string; keyMessage?: string; concept?: string; visualDirection?: string; cta?: string; brief?: { mandatoryInfo?: string[] } }): string | undefined {
  const registered = (idea.brief?.mandatoryInfo ?? []).join(" ");
  if (/\d/.test(registered) && /(R\$|pre[cç]o|%|desconto|oferta)/i.test(registered)) return undefined;
  const text = [idea.title, idea.keyMessage, idea.concept, idea.visualDirection].filter((part): part is string => Boolean(part?.trim())).map((part) => part.trim().replace(/[.!?;:]*$/, ".")).join(" ");
  for (const sentence of text.split(/(?<=[.!?;])\s+|\n+/)) {
    if (/\bsem\b[^.]{0,40}(pre[cç]os?|ofertas?|valores?|compara[cç][aã]o num[eé]rica|n[uú]meros?)/i.test(sentence)) continue;
    const demand = sentence.match(/(mostr\w*|exib\w*|destac\w*|lado a lado|compar\w*|diferen[cç]a em|economi\w*)[^.]{0,80}(pre[cç]os?|R\$|valores?|descontos?|ofertas?)|(pre[cç]os?|valores?|descontos?)[^.]{0,40}(lado a lado|comparad\w*|reais|de cada loja)/i);
    if (demand) return sentence.trim().slice(0, 200);
  }
  return undefined;
}
