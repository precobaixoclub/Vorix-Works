/**
 * CONTRATO DE COMPOSIÇÃO (06/12/2026) entre o Diretor Criativo, o renderizador e o Quality Gate.
 *
 * Achado da 1ª rodada real (05/12/2026, CMKV UY9L): o Diretor planejou "foto oficial + cartão com nome e preço", o título
 * prometia "o preço confirmado", mas a composição variant_lineup não tinha como desenhar preço — e o renderizador
 * descartava em silêncio os rótulos da composição nas campanhas de moda. A arte saiu sem o preço e foi aprovada assim.
 *
 * Aqui:
 * - o que a peça PRECISA mostrar é derivado do texto da pauta, da arte e da escolha do Diretor (`mustShow`);
 * - cada elemento obrigatório só existe com DADO REAL (preço público do catálogo) — sem dado, o elemento fica
 *   "indisponível" e o texto não pode prometê-lo (nunca se inventa preço);
 * - o renderizador desenha o elemento (cartão de informação, independente da composição) e devolve o que desenhou;
 * - o Quality Gate reprova quando um elemento obrigatório não foi desenhado (REQUIRED_ELEMENT_MISSING): nada some calado.
 */

export type ContractElement = "product_price" | "product_name";

export const CONTRACT_ELEMENT_LABEL: Record<ContractElement, string> = {
  product_price: "preço do produto",
  product_name: "nome do produto",
};

/** Vocabulário fechado que o Diretor usa em `mustShow` (schema JSON do Diretor). */
export const DIRECTOR_MUST_SHOW = ["preco", "nome_produto", "dado_real_da_tela"] as const;
export type DirectorMustShow = (typeof DIRECTOR_MUST_SHOW)[number];

/** `priceFrom` = tamanhos da mesma cor com preços diferentes: mostra "a partir de" o menor (dado real, sem arredondar). */
export type ProductFacts = { code?: string; name?: string; priceCents?: number; priceFrom?: boolean; variantLabel?: string };

export type CompositionContract = {
  required: ContractElement[];
  /** Elementos que a peça pediria, mas sem dado real para mostrar (o texto não pode prometer). */
  unavailable: { element: ContractElement; reason: string }[];
  /** Conteúdo real de cada elemento (vai para o renderizador). */
  content: Partial<Record<ContractElement, string>>;
  /** Origem de cada exigência (auditoria). */
  sources: string[];
};

const norm = (value: unknown) => String(value ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** O texto promete mostrar preço/valor ("o preço confirmado", "R$", "quanto custa", "valor de fábrica"). */
export const PRICE_PROMISE = /\b(preco|precos|valor|valores|r\$|quanto custa|custa so|por apenas)\b|r\$\s?\d/;

export function formatPriceBRL(cents: number): string {
  return `R$ ${(cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Elementos obrigatórios de uma tela. `texts` = o que vai escrito NA ARTE (título, apoio) e a mensagem da pauta;
 * `direction` = gancho/ideia/recurso visual do Diretor (que também promete, como "o valor se lê logo abaixo").
 * Só produto físico tem preço/nome de catálogo; software mostra dado real pela captura (contrato da tela, no gate).
 */
export function compositionContract(input: { mode: string; texts: (string | undefined)[]; direction?: (string | undefined)[]; mustShow?: readonly string[]; product?: ProductFacts }): CompositionContract {
  const contract: CompositionContract = { required: [], unavailable: [], content: {}, sources: [] };
  if (input.mode !== "physical_product") return contract;
  const artText = norm(input.texts.filter(Boolean).join(" \n "));
  const directionText = norm((input.direction ?? []).filter(Boolean).join(" \n "));
  const must = new Set((input.mustShow ?? []).map(String));
  const wantsPrice = must.has("preco") || PRICE_PROMISE.test(artText) || PRICE_PROMISE.test(directionText);
  const wantsName = must.has("nome_produto") || wantsPrice;
  const facts = input.product ?? {};
  if (wantsPrice) {
    contract.sources.push(must.has("preco") ? "diretor: mustShow preco" : PRICE_PROMISE.test(artText) ? "texto da arte promete preço" : "direção promete preço");
    if (Number.isFinite(facts.priceCents) && (facts.priceCents ?? 0) > 0) {
      contract.required.push("product_price");
      contract.content.product_price = `${facts.priceFrom ? "a partir de " : ""}${formatPriceBRL(facts.priceCents!)}`;
    } else {
      contract.unavailable.push({ element: "product_price", reason: "o catálogo não tem preço público para este produto" });
    }
  }
  if (wantsName) {
    const name = String(facts.name ?? "").trim();
    if (name) {
      contract.required.push("product_name");
      contract.content.product_name = [name, facts.variantLabel].filter(Boolean).join(" · ");
    } else if (must.has("nome_produto")) {
      contract.unavailable.push({ element: "product_name", reason: "o catálogo não tem nome para este produto" });
    }
  }
  return contract;
}

/** Elementos obrigatórios que o renderizador não desenhou (evidência do render × contrato). */
export function missingElements(required: readonly string[] | undefined, rendered: readonly string[] | undefined): string[] {
  const done = new Set(rendered ?? []);
  return (required ?? []).filter((element) => !done.has(element));
}
