/**
 * DIVERSIDADE DO BOLSÃO (sem IA, determinístico): mede se as pautas são ideias diferentes ou variações superficiais
 * da mesma. Três sinais independentes:
 *  - TEMA: similaridade TF-IDF do conteúdo (título, conceito, mensagem, narrativa) — mesma ideia com outras palavras;
 *  - MOLDE: o mesmo texto trocando só o nome do produto/estampa (palavras raras mascaradas) — "template";
 *  - VISUAL: direção visual + prompt criativo (TF-IDF) e prompts idênticos.
 * E a COBERTURA dos eixos que o brief pede variar: público, objetivo, formato, linguagem e família de abordagem
 * (emocional, racional, storytelling, demonstração, curiosidade, posicionamento, educação, entretenimento, conversão).
 * Nunca bloqueia importação: informa e recomenda.
 */
export type DiversityIdea = {
  id?: string; externalId?: string; title: string; category?: string; commercialObjective?: string; targetAudience?: string;
  concept?: string; keyMessage?: string; format?: string; approach?: string; visualDirection?: string; narrativeStructure?: string;
  creativePrompt?: string; cta?: string;
};

export const APPROACH_FAMILIES = {
  emocional: ["emocao", "emocional", "sentir", "sente", "memoria", "lembranca", "saudade", "orgulho", "afeto", "homenagem", "nostalgia", "declaracao"],
  racional: ["racional", "tecido", "algodao", "qualidade", "durabilidade", "caimento", "tamanho", "medida", "dtf", "lavagem", "acabamento", "costura", "gramatura", "conforto", "beneficio"],
  storytelling: ["storytelling", "historia", "jornada", "personagem", "dia de", "um dia", "rotina", "cena", "momento", "quando", "conta", "narrativa", "antes e depois"],
  demonstracao: ["demonstracao", "detalhe", "close", "comparacao", "compare", "variacao", "cores", "lado a lado", "mostra", "processo", "passo", "na pratica", "funciona", "aplicacao", "vitrine"],
  curiosidade: ["curiosidade", "quiz", "adivinhe", "qual voce", "pergunta", "segredo", "descubra", "voce sabia", "teste", "enigma", "revela", "misterio"],
  posicionamento: ["posicionamento", "manifesto", "identidade", "atitude", "proposito", "valores", "marca", "streetwear", "estilo proprio", "autenticidade", "comunidade"],
  educacao: ["educacao", "dica", "guia", "como usar", "como combinar", "combinacao", "como cuidar", "cuidados", "aprenda", "tutorial", "erro comum", "como escolher"],
  entretenimento: ["entretenimento", "humor", "meme", "desafio", "trend", "brincadeira", "divertido", "bastidor", "react", "piada", "challenge"],
  conversao: ["conversao", "compre", "comprar", "link", "site", "garanta", "disponivel", "pronta entrega", "encomende", "peca ja", "loja", "pedido", "oferta", "estoque"],
} as const;
export type ApproachFamily = keyof typeof APPROACH_FAMILIES;

const STOP = new Set("a o os as um uma uns umas de do da dos das em no na nos nas por para pra com sem que e ou se ao aos sua seu suas seus sua nao mais muito como quando onde isso essa esse esta este ela ele elas eles voce voces tem ter ser sao foi ja so tambem cada entre sobre ate pela pelo pelas pelos mesma mesmo the and".split(" "));
const fold = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const words = (t: string) => fold(t).replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
const content = (i: DiversityIdea) => [i.title, i.concept, i.keyMessage, i.narrativeStructure, i.approach].filter(Boolean).join(" ");
const visual = (i: DiversityIdea) => [i.visualDirection, i.creativePrompt].filter(Boolean).join(" ");

/** Vetores TF-IDF (log) por documento; termos que aparecem em quase todos (marca, "camiseta") pesam ~0. */
function tfidf(docs: readonly string[][]): Map<string, number>[] {
  const df = new Map<string, number>();
  for (const d of docs) for (const w of new Set(d)) df.set(w, (df.get(w) ?? 0) + 1);
  const n = docs.length;
  return docs.map((d) => {
    const tf = new Map<string, number>();
    for (const w of d) tf.set(w, (tf.get(w) ?? 0) + 1);
    const v = new Map<string, number>();
    for (const [w, c] of tf) { const idf = Math.log((1 + n) / (1 + (df.get(w) ?? 0))); if (idf > 0) v.set(w, (1 + Math.log(c)) * idf); }
    return v;
  });
}
function cosine(a: Map<string, number>, b: Map<string, number>): number {
  let dot = 0, na = 0, nb = 0;
  for (const [w, x] of a) { na += x * x; const y = b.get(w); if (y) dot += x * y; }
  for (const y of b.values()) nb += y * y;
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}
/** MOLDE: palavras que aparecem em ≤ 2 pautas (nome de estampa, cor, produto) viram "_" — sobra a estrutura do texto. */
function masked(docs: readonly string[][]): Set<string>[] {
  const df = new Map<string, number>();
  for (const d of docs) for (const w of new Set(d)) df.set(w, (df.get(w) ?? 0) + 1);
  const limit = docs.length >= 6 ? 2 : 1;
  return docs.map((d) => {
    const m = d.map((w) => ((df.get(w) ?? 0) <= limit ? "_" : w));
    const grams = new Set<string>();
    for (let k = 0; k + 2 < m.length; k += 1) if (m.slice(k, k + 3).some((w) => w !== "_")) grams.add(m.slice(k, k + 3).join(" "));
    return grams;
  });
}
const jaccard = (a: Set<string>, b: Set<string>) => { if (!a.size || !b.size) return 0; let x = 0; for (const g of a) if (b.has(g)) x += 1; return x / (a.size + b.size - x); };

/** Abordagem = COMO a pauta conta (não o assunto — "amor", "família" são temas): lida da abordagem, da estrutura
 * narrativa e da categoria; o conceito só entra quando a pauta não declara abordagem. */
export function approachFamilies(i: DiversityIdea): ApproachFamily[] {
  const t = ` ${fold([i.approach, i.narrativeStructure, i.category, ...(i.approach ? [] : [i.concept])].filter(Boolean).join(" ")).replace(/[^a-z0-9 ]+/g, " ")} `;
  return (Object.keys(APPROACH_FAMILIES) as ApproachFamily[]).filter((f) => APPROACH_FAMILIES[f].some((k) => t.includes(` ${k} `) || t.includes(` ${k}s `)));
}

export const DIVERSITY_LIMITS = { theme: 0.55, template: 0.6, visual: 0.6 } as const;
export type DiversityPair = { a: number; b: number; kind: "tema" | "molde" | "visual" | "prompt idêntico"; score: number };
export type DiversityReport = {
  total: number;
  /** Ideias realmente distintas: grupos ligados por tema OU molde (variações de uma mesma ideia contam uma vez). */
  distinctIdeas: number;
  groups: { ids: string[]; kind: string; example: string }[];
  pairs: DiversityPair[];
  coverage: { audiences: number; objectives: number; visualDirections: number; formats: Record<string, number>; approaches: Record<ApproachFamily, number>; missingApproaches: ApproachFamily[]; identicalPrompts: number; dominantAudienceShare: number };
  recommendations: string[];
};

const norm = (t?: string) => fold(t ?? "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

export function diversityReport(ideas: readonly DiversityIdea[]): DiversityReport {
  const n = ideas.length;
  const id = (k: number) => ideas[k]!.externalId ?? ideas[k]!.id ?? `#${k + 1}`;
  const cw = ideas.map((i) => words(content(i))), vw = ideas.map((i) => words(visual(i)));
  const cv = tfidf(cw), vv = tfidf(vw), mk = masked(cw);
  const pairs: DiversityPair[] = [];
  const parent = ideas.map((_, k) => k);
  const find = (k: number): number => (parent[k] === k ? k : (parent[k] = find(parent[k]!)));
  for (let a = 0; a < n; a += 1) for (let b = a + 1; b < n; b += 1) {
    const theme = cosine(cv[a]!, cv[b]!), tpl = jaccard(mk[a]!, mk[b]!), vis = cosine(vv[a]!, vv[b]!);
    const pa = norm(ideas[a]!.creativePrompt), pb = norm(ideas[b]!.creativePrompt);
    if (theme >= DIVERSITY_LIMITS.theme) pairs.push({ a, b, kind: "tema", score: +theme.toFixed(2) });
    if (tpl >= DIVERSITY_LIMITS.template) pairs.push({ a, b, kind: "molde", score: +tpl.toFixed(2) });
    if (pa && pa === pb) pairs.push({ a, b, kind: "prompt idêntico", score: 1 });
    else if (vis >= DIVERSITY_LIMITS.visual) pairs.push({ a, b, kind: "visual", score: +vis.toFixed(2) });
    if (theme >= DIVERSITY_LIMITS.theme || tpl >= DIVERSITY_LIMITS.template) parent[find(a)] = find(b);
  }
  const clusters = new Map<number, number[]>();
  for (let k = 0; k < n; k += 1) clusters.set(find(k), [...(clusters.get(find(k)) ?? []), k]);
  const groups = [...clusters.values()].filter((g) => g.length > 1).sort((x, y) => y.length - x.length).map((g) => {
    const kinds = new Set(pairs.filter((p) => g.includes(p.a) && g.includes(p.b) && (p.kind === "tema" || p.kind === "molde")).map((p) => p.kind));
    return { ids: g.map(id), kind: [...kinds].join(" + "), example: ideas[g[0]!]!.title };
  });
  const approaches = Object.fromEntries((Object.keys(APPROACH_FAMILIES) as ApproachFamily[]).map((f) => [f, 0])) as Record<ApproachFamily, number>;
  for (const i of ideas) for (const f of approachFamilies(i)) approaches[f] += 1;
  const formats: Record<string, number> = {};
  for (const i of ideas) formats[i.format ?? "?"] = (formats[i.format ?? "?"] ?? 0) + 1;
  const aud = new Map<string, number>();
  for (const i of ideas) aud.set(norm(i.targetAudience), (aud.get(norm(i.targetAudience)) ?? 0) + 1);
  const prompts = new Map<string, number>();
  for (const i of ideas) { const p = norm(i.creativePrompt); if (p) prompts.set(p, (prompts.get(p) ?? 0) + 1); }
  const identicalPrompts = [...prompts.values()].filter((c) => c > 1).reduce((a, c) => a + c, 0);
  const dominantAudienceShare = n ? +(Math.max(0, ...aud.values()) / n).toFixed(2) : 0;
  const recommendations: string[] = [];
  const visualDirections = new Set(ideas.map((i) => norm(i.visualDirection)).filter(Boolean)).size;
  if (n >= 6 && visualDirections <= Math.max(2, Math.round(n / 10))) recommendations.push(`Só ${visualDirections} direções visuais para ${n} pautas: as peças vão parecer a mesma.`);
  const missingApproaches = (Object.keys(approaches) as ApproachFamily[]).filter((f) => approaches[f] === 0);
  const distinctIdeas = clusters.size;
  if (n && distinctIdeas / n < 0.6) recommendations.push(`${n} pautas, mas só ${distinctIdeas} ideias distintas: as demais são variações de tema ou do mesmo molde de texto.`);
  if (dominantAudienceShare >= 0.5 && n >= 6) recommendations.push(`${Math.round(dominantAudienceShare * 100)}% das pautas falam com o MESMO público: varie por persona, momento de vida ou ocasião de compra.`);
  if (identicalPrompts >= 3) recommendations.push(`${identicalPrompts} pautas usam o mesmo prompt criativo: a execução visual sairá parecida mesmo com temas diferentes.`);
  if (missingApproaches.length) recommendations.push(`Abordagens ausentes: ${missingApproaches.join(", ")}.`);
  const top = (Object.keys(approaches) as ApproachFamily[]).sort((x, y) => approaches[y] - approaches[x])[0];
  if (top && n >= 6 && approaches[top] / n >= 0.6) recommendations.push(`A abordagem "${top}" domina (${approaches[top]} de ${n}).`);
  if (Object.keys(formats).length === 1 && n >= 6) recommendations.push(`Todas as pautas no formato "${Object.keys(formats)[0]}".`);
  return { total: n, distinctIdeas, groups, pairs, coverage: { audiences: aud.size, objectives: new Set(ideas.map((i) => norm(i.commercialObjective))).size, visualDirections, formats, approaches, missingApproaches, identicalPrompts, dominantAudienceShare }, recommendations };
}

/** Resumo para a resposta da importação (sem a lista de pares). */
export const diversitySummary = (r: DiversityReport) => ({ total: r.total, distinctIdeas: r.distinctIdeas, groups: r.groups.slice(0, 10), coverage: r.coverage, recommendations: r.recommendations });

/**
 * Matriz para GERAR pautas diversas (usada no pedido à IA): cada pauta ocupa uma combinação diferente de público ×
 * objetivo × abordagem × linguagem; nenhuma combinação se repete antes de todas as outras serem usadas.
 */
export const IDEA_DIVERSITY_MATRIX = {
  objectives: ["descoberta da marca", "consideração (por que esta peça)", "conversão (ir ao site/pedir)", "relacionamento/comunidade", "recompra/indicação"],
  approaches: Object.keys(APPROACH_FAMILIES) as ApproachFamily[],
  languages: ["foto de produto", "carrossel narrativo", "vídeo curto com locução", "tipografia cinética", "comparação/antes-depois", "bastidor real (só se houver material)"],
} as const;
