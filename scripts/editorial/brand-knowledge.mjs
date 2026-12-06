// INTELIGÊNCIA DA EMPRESA (06/12/2026): o que cada empresa vende, faz e promete, VERIFICADO e com a origem de cada item
// (site público, Perfil da Marca, catálogo). Um arquivo por empresa em config/brand-knowledge/<marca>.json (copiado para
// /opt/vorix-editorial/brand-knowledge no servidor). Substitui a pesquisa completa a cada publicação: a pesquisa só entra
// quando falta fato (ver RESEARCH_FRESH_DAYS no piloto).
// Regras: só item com commercial=true é argumento de venda (função que só existe no código NÃO é); nada é inventado;
// os itens mais ligados ao assunto da pauta vão primeiro e o total é limitado (tokens).
// JavaScript puro (host, sem dist/).

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const SELLING = ["beneficio", "diferencial", "funcionalidade", "produto", "servico", "problema_resolvido", "publico"];
const plain = (text) => String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const stems = (text) => new Set(plain(text).split(/[^a-z0-9]+/).filter((word) => word.length > 4).map((word) => word.slice(0, 5)));

/** Inventário da empresa (pelo workspaceId gravado no arquivo) ou undefined. Arquivo inválido = ignorado. */
export async function loadBrandKnowledge(dir, workspaceId) {
  let names;
  try { names = (await readdir(dir)).filter((name) => name.endsWith(".json")); } catch { return undefined; }
  for (const name of names) {
    try {
      const data = JSON.parse(await readFile(join(dir, name), "utf8"));
      if (data?.workspaceId === workspaceId && Array.isArray(data.items)) return data;
    } catch { /* arquivo quebrado: fica fora */ }
  }
  return undefined;
}

/**
 * O que vai ao Diretor: fatos de venda (commercial=true) ordenados pela relação com a pauta, e as restrições da empresa.
 * `subject` = título + mensagem da pauta. Devolve { facts: [{ text, category, source }], restrictions: [text] }.
 */
// Pauta que trata de preço/plano/oferta: só ela recebe a tabela de preços vigente.
const PRICE_SUBJECT = /pre[çc]o|plano|valor|assinatura|mensalidade|custa|r\$|desconto|promo|oferta|parcel/i;

export function knowledgeForIdea(knowledge, subject, { maxFacts = 10, maxRestrictions = 12, maxPrices = 4 } = {}) {
  if (!knowledge?.items?.length) return { facts: [], restrictions: [], prices: [] };
  const wanted = stems(subject);
  const score = (item) => [...stems(item.text)].filter((stem) => wanted.has(stem)).length;
  const facts = knowledge.items.filter((item) => item?.commercial === true && SELLING.includes(item.category) && typeof item.text === "string")
    .map((item, index) => ({ item, index, score: score(item) }))
    .sort((a, b) => b.score - a.score || SELLING.indexOf(a.item.category) - SELLING.indexOf(b.item.category) || a.index - b.index)
    .slice(0, maxFacts)
    .map(({ item }) => ({ text: item.text.slice(0, 220), category: item.category, source: item.source?.kind ?? "inventário" }));
  // 06/12/2026 (prova com o Claude): as 6 primeiras "restrições" da Vorix eram quase todas tabelas de preço e as regras
  // reais (tom, visual, telas demonstrativas) ficavam de fora. Preço vigente agora é a categoria "preco" (fato de
  // referência, só para pauta de preço); as restrições vão todas (até o limite), as mais ligadas à pauta primeiro.
  const restrictions = knowledge.items.filter((item) => item?.category === "restricao" && typeof item.text === "string")
    .map((item, index) => ({ item, index, score: score(item) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, maxRestrictions).map(({ item }) => item.text.slice(0, 220));
  const prices = PRICE_SUBJECT.test(String(subject ?? "")) ? knowledge.items.filter((item) => item?.category === "preco" && item.commercial === true && typeof item.text === "string")
    .map((item, index) => ({ item, index, score: score(item) })).sort((a, b) => b.score - a.score || a.index - b.index).slice(0, maxPrices).map(({ item }) => item.text.slice(0, 260)) : [];
  return { facts, restrictions, prices };
}

/** Linhas para o prompt do Diretor (vazio quando não há inventário). */
export function knowledgeLines({ facts, restrictions, prices = [] }) {
  if (!facts.length && !restrictions.length && !prices.length) return [];
  return [
    ...(facts.length ? [`INTELIGÊNCIA DA EMPRESA (verificada, com origem — use só o que servir a ESTA pauta; liberdade artística não é liberdade de inventar informação): ${facts.map((fact) => `${fact.text} [${fact.category}, ${fact.source}]`).join(" | ")}`] : []),
    ...(restrictions.length ? [`RESTRIÇÕES DA EMPRESA (valem sempre): ${restrictions.join(" | ")}`] : []),
    ...(prices.length ? [`PREÇOS VIGENTES (fato de referência para esta pauta de preço — cite só o que servir, exatamente como está, sem arredondar nem inventar desconto): ${prices.join(" | ")}`] : []),
  ];
}
