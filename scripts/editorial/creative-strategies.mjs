// ESTRATÉGIAS DE PRODUÇÃO DA ARTE (07/12/2026). O motor deixa de ter um caminho só (Diretor → compositor): o Diretor
// Criativo escolhe, por peça, COMO a arte será produzida, entre as estratégias que a execução oferece. Cada estratégia
// declara o que precisa do provedor (capacidades) e a chave que a libera; nenhuma é imposta por regra fixa — o Diretor
// recebe os pontos fortes e os riscos de cada uma e decide pela pauta, pela empresa, pelos ativos e pelo que existe.
//
// Produção fica IDÊNTICA enquanto nenhuma estratégia nova estiver ligada: sem oferta, o Diretor não recebe nem a linha
// nem o campo novo do schema, e o caminho continua o de antes (composição livre com os ativos ou os arquétipos).
// As novas estratégias (peça completa por IA, designer programático, produção híbrida) não usam o compositor atual:
// produzem a arte inteira e passam pelo MESMO Quality Gate, pelas mesmas revisões, OCR, refação e aprovação.
// JavaScript puro (host), sem chamada de IA.

export const STRATEGIES = {
  composicao_ativos: {
    label: "Composição livre com os ativos reais",
    flag: undefined,
    needs: [],
    engine: "compositor livre",
    strengths: "fidelidade por construção: tela, produto e logo entram pelo arquivo; texto medido caixa a caixa; barata e previsível",
    risks: "linguagem presa ao que o compositor desenha (caixas, véus, molduras) — tende a parecer apresentação de sistema quando a ideia pede imagem",
  },
  composicao_deterministica: {
    label: "Composição determinística por arquétipo",
    flag: undefined,
    needs: [],
    engine: "arquétipos",
    strengths: "o caminho mais seguro e barato; série consistente (carrossel); funciona sem direção de layout",
    risks: "pouca autonomia artística; repetição de estrutura",
  },
  peca_completa_ia: {
    label: "Peça completa pelo gerador de imagem",
    flag: "VORIX_STRATEGY_FULL_AD",
    needs: ["fullAdImage"],
    engine: "GPT Image (anúncio inteiro) + ativos oficiais aplicados depois",
    strengths: "imagem, luz, cena e tipografia nascem juntas — maior impacto e sofisticação visual (melhor nota artística nas provas: 8,5)",
    risks: "o texto é desenhado pelo gerador (conferido por OCR; erro de grafia reprova); tela real só como encaixe declarado; custo de geração",
  },
  designer_programatico: {
    label: "Designer programático (código)",
    flag: "VORIX_STRATEGY_DESIGNER",
    needs: ["programmaticDesign"],
    engine: "designer em React/CSS/SVG com os ativos reais, renderizado, visto e corrigido por ele mesmo",
    strengths: "tipografia e hierarquia de agência, ativos reais exatos (tela, produto, logo), recortes, máscaras, perspectiva e profundidade sem gerar imagem",
    risks: "sem fotografia gerada a cena depende dos ativos existentes e de formas/tipografia; sessão mais longa (várias renderizações)",
  },
  producao_hibrida: {
    label: "Produção híbrida",
    flag: "VORIX_STRATEGY_HYBRID",
    needs: ["programmaticDesign", "imageGeneration"],
    engine: "o designer encomenda imagens ao gerador (sem texto, sem interface) e compõe em código com os ativos reais",
    strengths: "fotografia gerada com presença + texto, logo e telas exatos — junta o impacto da imagem ao controle do código",
    risks: "duas etapas (geração + composição) — mais tempo e consumo",
  },
};

export const LEGACY_STRATEGIES = ["composicao_ativos", "composicao_deterministica"];
export const NEW_STRATEGIES = ["peca_completa_ia", "designer_programatico", "producao_hibrida"];

const on = (value) => ["1", "on", "true", "yes", "sim"].includes(String(value ?? "").trim().toLowerCase());

/**
 * Estratégias desta execução: as ligadas (chave) cujo provedor tem as capacidades, numa pauta onde elas se aplicam (arte
 * única; refação usa a estratégia da versão reprovada). Devolve também as recusadas, com o motivo (vai ao registro).
 * `freeLayout`: a composição livre está disponível nesta pauta (senão só os arquétipos).
 */
export function availableStrategies({ env = process.env, capabilities = {}, singleImage = true, redo = false, redoStrategy, freeLayout = true, quotaBlocked = false } = {}) {
  const offered = [];
  const refused = [];
  for (const [id, item] of Object.entries(STRATEGIES)) {
    if (id === "composicao_ativos" && !freeLayout) { refused.push({ id, reason: "composição livre indisponível nesta pauta" }); continue; }
    if (!item.flag) { offered.push(id); continue; }
    if (!on(env[item.flag])) { refused.push({ id, reason: `desligada (${item.flag})` }); continue; }
    if (!singleImage) { refused.push({ id, reason: "carrossel usa a série do compositor" }); continue; }
    // REFAÇÃO (07/12/2026): a versão reprovada feita por uma estratégia nova volta para ELA (com o código, a arte e o motivo);
    // as outras estratégias novas não entram na refação. Antes toda estratégia nova era recusada e a peça caía no compositor.
    if (redo && id !== redoStrategy) { refused.push({ id, reason: "refação segue a estratégia da versão reprovada" }); continue; }
    const missing = item.needs.filter((need) => capabilities[need] !== true);
    if (missing.length) { refused.push({ id, reason: `o provedor não tem ${missing.join(", ")}` }); continue; }
    if (quotaBlocked && item.needs.includes("imageGeneration")) { refused.push({ id, reason: "cota de geração de imagem esgotada" }); continue; }
    if (quotaBlocked && item.needs.includes("fullAdImage")) { refused.push({ id, reason: "cota de geração de imagem esgotada" }); continue; }
    offered.push(id);
  }
  return { offered, refused, choosing: offered.some((id) => NEW_STRATEGIES.includes(id)) };
}

/** Linhas do pedido ao Diretor — só quando há escolha de verdade (alguma estratégia nova oferecida). */
export function strategyBriefLines(offered) {
  if (!offered.some((id) => NEW_STRATEGIES.includes(id))) return [];
  return [
    "ESTRATÉGIA DE PRODUÇÃO DA ARTE (decisão sua, sem regra fixa): escolha COMO esta peça será produzida, pela ideia, pela empresa, pelos ativos que existem e pelo que cada caminho faz bem. Em strategy.id a escolhida; em strategy.reason por que ela serve a ESTA ideia (1–2 frases).",
    ...offered.map((id) => `- ${id} — ${STRATEGIES[id].label} (${STRATEGIES[id].engine}). Forte em: ${STRATEGIES[id].strengths}. Risco: ${STRATEGIES[id].risks}.`),
    "Em qualquer estratégia valem o conceito, o texto (título, apoio e chamada que você escreve), o contrato, a marca, o logo oficial e a fidelidade dos ativos reais. A composição (layout) que você devolve é obrigatória para o compositor e serve de INTENÇÃO para as outras estratégias (o designer ou o gerador executam a ideia com liberdade).",
  ];
}

/** Schema do Diretor com o campo `strategy` (cópia) — só quando há escolha. */
export function withStrategy(schema, offered) {
  if (!schema || !offered.some((id) => NEW_STRATEGIES.includes(id))) return schema;
  const copy = structuredClone(schema);
  copy.properties = { ...(copy.properties ?? {}), strategy: { type: "object", additionalProperties: false, required: ["id", "reason"], properties: { id: { type: "string", enum: offered }, reason: { type: "string" } } } };
  copy.required = [...new Set([...(copy.required ?? []), "strategy"])];
  return copy;
}

/**
 * Estratégia que a peça segue. Escolha do Diretor quando válida e oferecida; senão o caminho de antes (composição livre
 * quando disponível, arquétipos senão) — registrado com a origem.
 */
export function pickStrategy(raw, offered, { freeLayout = true } = {}) {
  const fallback = freeLayout && offered.includes("composicao_ativos") ? "composicao_ativos" : "composicao_deterministica";
  const id = raw?.strategy?.id;
  if (id && offered.includes(id)) return { id, reason: String(raw.strategy.reason ?? "").slice(0, 400), source: "diretor" };
  return { id: fallback, reason: id ? `escolha "${id}" indisponível nesta execução — caminho padrão` : "caminho padrão (sem escolha do Diretor)", source: "padrão" };
}

/** Uma estratégia nova (fora do compositor)? */
export const usesOwnProduction = (id) => NEW_STRATEGIES.includes(id);

/**
 * RODADA DE MELHORIA ARTÍSTICA (07/12/2026, prova RA-NOVA-2026-038: aprovada com arte 6,5 < alvo 7,5, e a rodada de
 * correção disponível não rodou porque o laço parava na aprovação técnica). Quatro coisas separadas:
 *   - aprovação técnica (Quality Gate + revisão sem defeito grave nem erro objetivo) — condição para PUBLICAR;
 *   - fidelidade comercial (erro objetivo de informação ou restrição) — reprova, não é "melhoria";
 *   - qualidade artística (notas de arte contra o alvo);
 *   - potencial de melhoria: só existe com apontamento CONCRETO e verificável (elemento + problema visto na arte, ou a
 *     crítica de arte) — nota baixa sem o que mudar não abre rodada (nada de revisão repetida por nota).
 * Uma rodada no máximo, dentro do orçamento; a melhor versão é preservada por quem chama.
 */
export function artImprovement(review, { target, round, maxRounds, budgetLeft = true, improvedAlready = false } = {}) {
  const art = review?.art;
  const base = { improve: false, technical: review?.verdict === "approve", art: art?.mean ?? null, target };
  if (review?.verdict !== "approve") return { ...base, why: "sem aprovação técnica — a correção segue o caminho de reprovação" };
  if (!art || !Number.isFinite(art.mean)) return { ...base, why: "revisão sem notas de arte" };
  if (art.mean >= target) return { ...base, why: `arte ${art.mean} já no alvo (${target})` };
  if (improvedAlready) return { ...base, why: "a rodada de melhoria já foi usada (uma por peça)" };
  if (round >= maxRounds) return { ...base, why: `sem rodada disponível (${round}/${maxRounds})` };
  if (!budgetLeft) return { ...base, why: "orçamento de chamadas da execução não cobre designer + revisão" };
  const concrete = (review.diagnosis ?? []).filter((item) => item?.element && item?.problem && item.evidence !== "nao_verificavel" && item.severity !== "grave");
  const critique = String(review.artCritique ?? art.critique ?? "").trim();
  if (!concrete.length && !critique) return { ...base, why: `arte ${art.mean} abaixo do alvo, mas a revisão não apontou o que mudar — sem rodada às cegas` };
  const weakest = Object.entries(art.scores ?? {}).filter(([, value]) => Number.isFinite(value)).sort((a, b) => a[1] - b[1]).slice(0, 3);
  const strong = Object.entries(review.scores ?? {}).filter(([, value]) => Number.isFinite(value) && value >= 8).map(([key]) => key);
  return {
    ...base, improve: true,
    why: `aprovada tecnicamente, arte ${art.mean} < alvo ${target}, ${concrete.length} apontamento(s) concreto(s)${critique ? " + crítica de arte" : ""}`,
    fixes: [
      `[melhoria artística] arte ${art.mean}/10, alvo ${target}${weakest.length ? `; mais fracos: ${weakest.map(([key, value]) => `${key} ${value}`).join(", ")}` : ""}`,
      ...concrete.slice(0, 6).map((item) => `[revisão·${item.severity ?? "leve"}·${item.stage ?? "arte"}] ${item.element}: ${item.problem}`),
      ...(critique ? [`[direção de arte] ${critique.slice(0, 400)}`] : []),
    ].slice(0, 8),
    preserve: ["o conceito aprovado", "o texto aprovado (palavra por palavra)", "a fidelidade dos ativos reais e do logo", ...(strong.length ? [`o que a revisão aprovou bem (${strong.join(", ")})`] : []), "tudo que a revisão não criticou"],
  };
}
