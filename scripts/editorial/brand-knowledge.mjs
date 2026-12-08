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
/** O que o público GANHA (argumento) × o que a empresa FAZ (produto, serviço, funcionalidade — prova). */
const GAIN = ["beneficio", "diferencial", "problema_resolvido", "publico"];
const plain = (text) => String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const stems = (text) => new Set(plain(text).split(/[^a-z0-9]+/).filter((word) => word.length > 4).map((word) => word.slice(0, 5)));


/**
 * RESTRIÇÕES SEM REPETIÇÃO (08/12/2026): a restrição da empresa já dita pela pauta (ou por outra da empresa) sai do pedido
 * ao Diretor — mesma regra de creative-director.ts (radicais ≥ 75% contidos ou mesmo tema fechado: URL na legenda).
 */
const RESTRICTION_TOPICS = [[/\b(urls?|links?|endere[cç]o)\b/i, /\blegenda\b/i]];
const stems4 = (text) => new Set(plain(text).split(/[^a-z0-9]+/).filter((word) => word.length > 3).map((word) => word.slice(0, 4)));
export function restrictionCovered(line, by) {
  if (RESTRICTION_TOPICS.some((topic) => topic.every((re) => re.test(line) && re.test(by)))) return true;
  const own = stems4(line);
  if (own.size < 3) return false;
  const other = stems4(by);
  let shared = 0;
  for (const stem of own) if (other.has(stem)) shared += 1;
  return shared / own.size >= 0.75;
}
export function dedupeRestrictions(lines, covered = []) {
  const kept = [];
  for (const line of lines) if (![...covered, ...kept].some((other) => restrictionCovered(line, other))) kept.push(line);
  return kept;
}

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

export function knowledgeForIdea(knowledge, subject, { maxFacts = 10, maxGains = 6, maxWorks = 4, maxRestrictions = 12, maxPrices = 4 } = {}) {
  if (!knowledge?.items?.length) return { facts: [], restrictions: [], prices: [] };
  const wanted = stems(subject);
  const score = (item) => [...stems(item.text)].filter((stem) => wanted.has(stem)).length;
  const ranked = knowledge.items.filter((item) => item?.commercial === true && SELLING.includes(item.category) && typeof item.text === "string")
    .map((item, index) => ({ item, index, score: score(item) }))
    .sort((a, b) => b.score - a.score || SELLING.indexOf(a.item.category) - SELLING.indexOf(b.item.category) || a.index - b.index);
  // BENEFÍCIO ANTES DA FUNÇÃO (08/12/2026, PBC-036): as funcionalidades mais ligadas ao assunto tomavam as 10 vagas e os
  // benefícios verificados ficavam de fora. Agora há vaga reservada para o que o público GANHA e para o que a empresa FAZ
  // (prova); a ordem continua pela relação com a pauta.
  const gains = new Set(ranked.filter(({ item }) => GAIN.includes(item.category)).slice(0, maxGains));
  const works = new Set(ranked.filter(({ item }) => !GAIN.includes(item.category)).slice(0, maxWorks));
  const facts = ranked.filter((entry) => gains.has(entry) || works.has(entry))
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
export function knowledgeLines({ facts, restrictions: all, prices = [] }, { covered = [] } = {}) {
  // `covered`: restrições que o Diretor já recebe da pauta — a da empresa que repete uma delas não vai de novo.
  const restrictions = dedupeRestrictions(all, covered);
  if (!facts.length && !restrictions.length && !prices.length) return [];
  const fmt = (list) => list.map((fact) => `${fact.text} [${fact.category}, ${fact.source}]`).join(" | ");
  const gains = facts.filter((fact) => GAIN.includes(fact.category));
  const works = facts.filter((fact) => !GAIN.includes(fact.category));
  const honest = "liberdade artística não é liberdade de inventar informação";
  return [
    ...(gains.length ? [`INTELIGÊNCIA DA EMPRESA — O QUE O PÚBLICO GANHA (benefícios e diferenciais verificados, com origem: o argumento da peça sai daqui; use só o que servir a ESTA pauta — ${honest}): ${fmt(gains)}`] : []),
    ...(works.length ? [`INTELIGÊNCIA DA EMPRESA — O QUE A EMPRESA FAZ (produto e funcionalidades verificados: PROVA do benefício; vira argumento principal só quando a pauta pede a própria função${gains.length ? "" : ` — ${honest}`}): ${fmt(works)}`] : []),
    ...(restrictions.length ? [`RESTRIÇÕES DA EMPRESA (valem sempre): ${restrictions.join(" | ")}`] : []),
    ...(prices.length ? [`PREÇOS VIGENTES (fato de referência para esta pauta de preço — cite só o que servir, exatamente como está, sem arredondar nem inventar desconto): ${prices.join(" | ")}`] : []),
  ];
}
