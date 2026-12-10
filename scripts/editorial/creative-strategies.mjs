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

import { causeOf, COMMERCIAL_CAUSES } from "./creative-pipeline.mjs";

export const STRATEGIES = {
  composicao_ativos: {
    label: "Composição livre com os ativos reais",
    flag: undefined,
    needs: [],
    engine: "compositor livre",
    strengths: "fidelidade por construção: tela, produto e logo entram pelo arquivo; texto medido caixa a caixa; previsível",
    cost: "sem imagem paga quando não há foto; Diretor + revisões",
    risks: "linguagem presa ao que o compositor desenha (caixas, véus, molduras) — tende a parecer apresentação de sistema quando a ideia pede imagem",
  },
  composicao_deterministica: {
    label: "Composição determinística por arquétipo",
    flag: undefined,
    needs: [],
    engine: "arquétipos",
    strengths: "o caminho mais seguro; série consistente (carrossel); funciona sem direção de layout",
    cost: "sem imagem paga quando não há foto; Diretor + revisões",
    risks: "pouca autonomia artística; repetição de estrutura",
  },
  peca_completa_ia: {
    label: "Peça completa pelo gerador de imagem",
    flag: "VORIX_STRATEGY_FULL_AD",
    needs: ["fullAdImage"],
    engine: "GPT Image (anúncio inteiro) + ativos oficiais aplicados depois",
    strengths: "imagem, luz, cena e tipografia nascem juntas — maior impacto e sofisticação visual (melhor nota artística nas provas: 8,5)",
    risks: "o texto é desenhado pelo gerador (conferido por OCR; erro de grafia reprova); tela real só como encaixe declarado",
    cost: "1 imagem paga por rodada (alta ≈ US$ 0,09–0,36) + Diretor + revisão; sessão curta",
  },
  designer_programatico: {
    label: "Designer programático (código)",
    flag: "VORIX_STRATEGY_DESIGNER",
    needs: ["programmaticDesign"],
    engine: "designer em React/CSS/SVG com os ativos reais, renderizado, visto e corrigido por ele mesmo",
    strengths: "tipografia e hierarquia de agência, ativos reais exatos (tela, produto, logo), recortes, máscaras, perspectiva e profundidade sem gerar imagem; desenha em SVG/CSS ilustração vetorial, símbolos e objetos simples, tipografia como imagem, colagem, luz, gradientes e texturas",
    risks: "sem fotografia gerada não há pessoa nem ambiente fotográfico realista — a cena se faz com os ativos reais, desenho vetorial e tipografia; sessão mais longa (várias renderizações)",
    cost: "nenhuma imagem paga, mas a sessão do designer (várias renderizações e leituras de imagem) consome muitos tokens — o custo TOTAL pode passar o de uma imagem paga",
  },
  producao_hibrida: {
    label: "Produção híbrida",
    flag: "VORIX_STRATEGY_HYBRID",
    needs: ["programmaticDesign", "imageGeneration"],
    engine: "o designer encomenda imagens ao gerador (sem texto, sem interface) e compõe em código com os ativos reais",
    strengths: "fotografia gerada com presença + texto, logo e telas exatos — junta o impacto da imagem ao controle do código",
    risks: "duas etapas (geração + composição) — mais tempo e consumo",
    cost: "1 imagem paga + a sessão do designer",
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
/**
 * Alguma estratégia que monta o PRÓPRIO kit (designer, peça completa, híbrida) está ligada? Então a seleção precisa trazer
 * as fotos oficiais do produto para o kit (07/12/2026, CMKV-020: o catálogo só vinha com as chaves do layout livre e o
 * designer recebeu o kit sem a camiseta).
 */
export const ownKitStrategiesOn = (env = process.env) => Object.values(STRATEGIES).some((item) => item.flag && on(env[item.flag]));

/**
 * KIT COMPLETO ANTES DE QUALQUER SESSÃO CRIATIVA (07/12/2026, CMKV-020: o Diretor e o designer r1 rodaram — US$ 0,52 — antes
 * de se descobrir que o kit não tinha a camiseta). Com estratégia de kit próprio numa peça única, os ativos REAIS que a
 * pauta exige precisam ter chegado da seleção: fotos oficiais do produto (com o arquivo) e telas reais do sistema. Devolve
 * a lista do que falta (vazia = pode seguir). Determinístico, sem IA.
 */
export function kitAssetGaps(selection, { env = process.env } = {}) {
  const plan = selection?.plan;
  if (!plan || !ownKitStrategiesOn(env)) return [];
  if (selection.idea?.format === "carousel" || (plan.screens?.length ?? 0) !== 1) return [];
  const refs = plan.screens.flatMap((screen) => [...(screen.spec?.requiredReferences ?? []), ...(screen.transmitted ?? [])]);
  const gaps = [];
  if (plan.mode === "physical_product") {
    const loaded = (selection.productCatalog ?? []).filter((item) => selection.assets?.[item.id]?.data);
    if (!loaded.length) gaps.push("foto oficial do produto ausente no catálogo do kit (a peça de produto físico não pode ser composta sem ela)");
    const wanted = [...new Set(refs.filter((ref) => ref.role === "product_photo" || ref.role === "product_variant").map((ref) => ref.id))];
    const missing = loaded.length ? wanted.filter((id) => !loaded.some((item) => item.id === id)) : [];
    if (missing.length && missing.length === wanted.length) gaps.push(`nenhuma das fotos exigidas pela pauta chegou ao kit (${missing.join(", ")})`);
  }
  if (plan.mode === "software") {
    const catalog = selection.screenCatalog ?? [];
    if (!catalog.length) gaps.push("tela real do sistema ausente no catálogo do kit (pauta de software)");
    const wanted = [...new Set(refs.filter((ref) => ref.role === "software_capture").map((ref) => ref.id))];
    const missing = wanted.filter((id) => !catalog.some((item) => item.id === id));
    if (catalog.length && missing.length) gaps.push(`tela exigida pela pauta fora do catálogo do kit (${missing.join(", ")})`);
  }
  return gaps;
}

/**
 * CAPACIDADE VISUAL DOS ATIVOS (07/12/2026, CMKV-020: o conceito prometia mostrar a costura "de perto" e a foto oficial,
 * 1281×1600, não sustenta um macro — a peça saiu com ampliação de 1,05× e a promessa sem prova). O Diretor conhece, antes de
 * escolher o conceito, até onde cada foto/tela pode ser ampliada com nitidez (a medição acusa acima de 1,6× do arquivo).
 */
export const MAX_ASSET_UPSCALE = 1.6;
export function assetCapacityLines({ products = [], screens = [], canvas = { w: 1080, h: 1350 } } = {}) {
  const fill = (item) => {
    const w = Math.ceil(canvas.w / MAX_ASSET_UPSCALE), h = Math.ceil(canvas.h / MAX_ASSET_UPSCALE);
    const share = Math.min(1, Math.max(w / item.width, h / item.height));
    return { w, h, share };
  };
  const lines = [];
  const sized = (list) => list.filter((item) => Number(item.width) > 0 && Number(item.height) > 0);
  for (const item of sized(products)) {
    const { w, h, share } = fill(item);
    lines.push(`- ${item.key} (${item.width}×${item.height}): ${share >= 0.95 ? "a foto inteira já é o limite — não há close nítido além dela" : `o maior close nítido em arte inteira é um trecho de ${w}×${h} px da foto (≈ ${Math.round(share * 100)}% da largura)`}; num quadro menor, o trecho pode ser proporcionalmente menor.`);
  }
  // 08/12/2026 (contexto do Diretor): a mesma frase ia repetida para cada tela (6× na PBC) — vai uma vez, com as chaves
  // (tamanho e densidade de cada tela já estão em TAMANHO E VIABILIDADE DAS TELAS).
  const shots = sized(screens);
  if (shots.length) lines.push(`- ${shots.map((item) => item.key).join(", ")}: textos pequenos da interface só ficam legíveis com ampliação de até ${MAX_ASSET_UPSCALE}× do arquivo — um trecho estreito esticado para a arte inteira fica borrado.`);
  if (!lines.length) return [];
  // 08/12/2026 (custo do Diretor): a regra do detalhe fino ia repetida em cada foto de produto (3× na CMKV) — vai uma vez.
  const productRule = sized(products).length ? ["Em qualquer foto de produto: detalhe que ocupa menos do que o trecho indicado (costura, textura do tecido, etiqueta, acabamento fino) NÃO aparece com nitidez."] : [];
  return [
    "CAPACIDADE VISUAL DOS ATIVOS (o que cada um consegue provar com nitidez; ampliação máxima " + `${MAX_ASSET_UPSCALE}× do arquivo):`,
    ...lines,
    ...productRule,
    "A PROMESSA VISUAL CABE NO MATERIAL: se a mensagem depende de um detalhe que nenhum ativo mostra com nitidez nessa escala, escolha outro ativo ou outra abordagem comercial (benefício, uso, estilo, resultado). Nunca amplie além disso, nunca desenhe o detalhe que a foto não tem e nunca prometa mostrar o que a imagem não sustenta.",
  ];
}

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
  // ESTRATÉGIA EXCLUSIVA (09/12/2026, configurável — antes só existia como remendo da cópia de prova): com
  // VORIX_STRATEGY_ONLY=<id> e a estratégia disponível nesta pauta, ela é a única oferecida (o Diretor não recebe as
  // outras nem o schema delas). Indisponível: a oferta normal continua, com o motivo registrado — nada para em silêncio.
  const only = String(env.VORIX_STRATEGY_ONLY ?? "").trim();
  if (only && STRATEGIES[only]) {
    if (offered.includes(only)) {
      for (const id of offered.filter((item) => item !== only)) refused.push({ id, reason: `execução fixada em ${only} (VORIX_STRATEGY_ONLY)` });
      return { offered: [only], refused, choosing: NEW_STRATEGIES.includes(only), exclusive: only };
    }
    refused.push({ id: only, reason: `fixada (VORIX_STRATEGY_ONLY) mas indisponível nesta pauta — oferta normal` });
  }
  return { offered, refused, choosing: offered.some((id) => NEW_STRATEGIES.includes(id)) };
}

/**
 * A execução vai rodar SÓ a peça completa? (decidido antes da seleção, para não pedir ao backend a composição programática
 * — layout livre, schema e instruções do compositor — que essa estratégia não usa.)
 */
export const fullAdExclusive = (env = process.env, capabilities = {}) => String(env.VORIX_STRATEGY_ONLY ?? "").trim() === "peca_completa_ia" && on(env.VORIX_STRATEGY_FULL_AD) && capabilities.fullAdImage === true;

/**
 * Linhas do pedido ao Diretor — só quando há escolha de verdade (alguma estratégia nova oferecida).
 * `evidence` (08/12/2026): linhas de strategy-history.mjs (nota, aprovação, tempo, chamadas e custo TOTAL por estratégia).
 */
export function strategyBriefLines(offered, { evidence = [] } = {}) {
  if (!offered.some((id) => NEW_STRATEGIES.includes(id))) return [];
  // ESTRATÉGIA FIXADA (09/12/2026, PBC-036c): uma só oferecida = não há escolha — o menu, o custo comparativo e a evidência
  // por estratégia (feitos para decidir entre caminhos) saem; ficam o que a estratégia faz bem, o risco e as regras que valem.
  if (offered.length === 1) {
    const id = offered[0];
    return [
      `ESTRATÉGIA DE PRODUÇÃO DESTA EXECUÇÃO (fixada): ${id} — ${STRATEGIES[id].label} (${STRATEGIES[id].engine}). Forte em: ${STRATEGIES[id].strengths}. Risco: ${STRATEGIES[id].risks}. Em strategy.id "${id}"; em strategy.reason por que ela serve a ESTA ideia (1 frase); strategy.discarded = [].`,
      `Valem o conceito, o texto (título, apoio e chamada que você escreve), o contrato, a marca, o logo oficial e a fidelidade dos ativos reais.${id.startsWith("composicao_") || id === "designer_programatico" || id === "producao_hibrida" ? " A composição (layout) que você devolve é obrigatória para o compositor e serve de INTENÇÃO para o designer." : ""}`,
    ];
  }
  return [
    "ESTRATÉGIA DE PRODUÇÃO DA ARTE (decisão sua, sem regra fixa): escolha COMO esta peça será produzida, pela ideia, pela empresa, pelos ativos que existem e pelo que cada caminho faz bem. Em strategy.id a escolhida; em strategy.reason por que ela serve a ESTA ideia (1–2 frases); em strategy.discarded, para CADA outra estratégia oferecida, o motivo de não usá-la (1 frase).",
    // CUSTO TOTAL (08/12/2026, PBC-036: designer sem imagem paga = US$ 1,23 de equivalente; peça completa da CMKV-030b = US$ 0,62).
    "CUSTO TOTAL, NÃO SÓ O GASTO DIRETO: não gerar imagem paga não torna um caminho barato — sessão longa de código, renderizações e leituras de imagem também custam. Pese o potencial artístico do conceito, a chance de aprovação e o custo total pela evidência abaixo; o mais barato só vence entre caminhos de qualidade equivalente, e nenhuma execução isolada é regra.",
    ...offered.map((id) => `- ${id} — ${STRATEGIES[id].label} (${STRATEGIES[id].engine}). Forte em: ${STRATEGIES[id].strengths}. Risco: ${STRATEGIES[id].risks}.${STRATEGIES[id].cost ? ` Custo: ${STRATEGIES[id].cost}.` : ""}`),
    ...evidence,
    `Em qualquer estratégia valem o conceito, o texto (título, apoio e chamada que você escreve), o contrato, a marca, o logo oficial e a fidelidade dos ativos reais.${offered.some((id) => id.startsWith("composicao_") || id === "designer_programatico" || id === "producao_hibrida") ? ` A composição (layout) que você devolve é obrigatória para o compositor e serve de INTENÇÃO para o designer${offered.includes("peca_completa_ia") ? "; na peça completa ela NÃO vai ao gerador (vale a direção publicitária de full_ad)" : ""}.` : ""}`,
  ];
}

/**
 * APROVAÇÃO EM QUATRO DIMENSÕES (09/12/2026) — separadas, cada uma com o motivo:
 *   - técnica: Quality Gate + revisão sem defeito grave, erro objetivo nem nota técnica abaixo do padrão;
 *   - artística: média das notas de arte ≥ mínimo (VORIX_ART_MIN, padrão 7,0 — o alvo de melhoria continua 7,5);
 *   - criativa: conceito encenado (≥ 7) e solução visual própria (originalidade ≥ 6);
 *   - comercial: pauta e comunicação ≥ 7, persuasão ≥ 6 e nenhum problema comercial (ativo/conceito/comunicação).
 * Antes, terminado o orçamento de correções, a melhor versão aprovada só tecnicamente seguia para aprovação/publicação
 * com arte insuficiente. Agora a peça que não atinge o mínimo é RETIDA: a melhor versão fica preservada e o motivo,
 * registrado — sem aprovação automática. A régua do cliente e as referências calibram as notas na revisão (escala, não
 * modelo). Sem notas de arte (revisão indisponível), a dimensão fica "sem medida" e não retém sozinha.
 */
export const ART_MINIMUM = 7.0;
/**
 * CONSUMIDOR (09/12/2026): as âncoras do prompt definem ≤ 4 = "compromete" e 5–6 = "funciona, mas fraca". Retém só o que
 * COMPROMETE: um item que decide a comunicação (entendimento, benefício, foco, produto) ≤ 4, ou a média abaixo de
 * "funciona" (< 5). Um item médio isolado não retém (não é veto). Sem notas do consumidor, "sem medida".
 * Reavaliação das peças gravadas (Sonnet, sem imagem nova): CMKV-030b e PBC-036c (aprovadas pelo cliente) tiraram 6,8–7,3
 * e o RA-040c (5,0 do cliente) 6,8–7,0 — a média não separa a boa da mediana, e um mínimo de 6,5 cairia no ruído das
 * aprovadas. Por isso o mínimo segue a âncora, não um número ajustado às peças.
 */
export const CONSUMER_MINIMUM = 5;
export const CONSUMER_CRITICAL = ["entendimento", "beneficio", "foco", "produto"];
export const CONSUMER_COMPROMISES = 4;
export function approvalDimensions({ gate, review, env = process.env } = {}) {
  const artMin = Number.isFinite(Number(env.VORIX_ART_MIN)) && Number(env.VORIX_ART_MIN) > 0 ? Number(env.VORIX_ART_MIN) : ART_MINIMUM;
  const scores = review?.scores ?? {};
  const has = (key) => Number.isFinite(Number(scores[key]));
  const art = review?.art;
  const technical = { ok: Boolean(gate?.approved ?? true) && (!review || review.verdict === "approve"), why: !review ? "sem revisão por critérios" : review.verdict === "approve" ? "Gate e revisão aprovados" : `revisão ${review.verdict ?? "sem veredito"}` };
  const artistic = !art || !Number.isFinite(art.mean) ? { ok: true, measured: false, why: "sem notas de arte (não medido)" } : { ok: art.mean >= artMin, measured: true, mean: art.mean, why: `arte ${art.mean} (mínimo ${artMin})${art.weakest?.length ? `; mais fracos: ${art.weakest.join(", ")}` : ""}` };
  const originality = Number(art?.scores?.originalidade);
  const creativeKnown = has("conceito") || Number.isFinite(originality);
  const conceptIssues = conceptProblems(review);
  const creative = !creativeKnown ? { ok: conceptIssues.length === 0, measured: false, why: conceptIssues.length ? `conceito com defeito grave: ${conceptIssues[0].element}` : "sem notas de conceito/originalidade (não medido)" }
    : { ok: !conceptIssues.length && (!has("conceito") || scores.conceito >= 7) && (!Number.isFinite(originality) || originality >= 6), measured: true,
      why: `conceito ${scores.conceito ?? "?"} (mín. 7), originalidade ${Number.isFinite(originality) ? originality : "?"} (mín. 6)${conceptIssues.length ? `; defeito grave de conceito: ${conceptIssues[0].element} — ${conceptIssues[0].problem}` : ""}` };
  const commercialIssues = commercialProblems(review);
  const commercialKnown = has("pauta") || has("comunicacao") || has("persuasao");
  const commercial = !commercialKnown ? { ok: commercialIssues.length === 0, measured: false, why: commercialIssues.length ? `problema comercial: ${commercialIssues[0].element}` : "sem notas comerciais (não medido)" }
    : { ok: !commercialIssues.length && (!has("pauta") || scores.pauta >= 7) && (!has("comunicacao") || scores.comunicacao >= 7) && (!has("persuasao") || scores.persuasao >= 6), measured: true,
      why: `pauta ${scores.pauta ?? "?"}, comunicação ${scores.comunicacao ?? "?"} (mín. 7), persuasão ${scores.persuasao ?? "?"} (mín. 6)${commercialIssues.length ? `; problema comercial: ${commercialIssues[0].element} — ${commercialIssues[0].problem}` : ""}` };
  const seen = review?.consumer;
  const compromised = CONSUMER_CRITICAL.filter((key) => Number.isFinite(Number(seen?.scores?.[key])) && Number(seen.scores[key]) <= CONSUMER_COMPROMISES);
  const consumer = !seen || !Number.isFinite(seen.mean) ? { ok: true, measured: false, why: "sem notas do consumidor (não medido)" }
    : { ok: seen.mean >= CONSUMER_MINIMUM && !compromised.length, measured: true,
      why: `consumidor ${seen.mean} (mínimo ${CONSUMER_MINIMUM})${compromised.length ? `; compromete: ${compromised.map((key) => `${key} ${seen.scores[key]}`).join(", ")}` : ""}${seen.weakest?.length ? `; mais fracos: ${seen.weakest.join(", ")}` : ""}` };
  const failed = Object.entries({ técnica: technical, artística: artistic, criativa: creative, comercial: commercial, consumidor: consumer }).filter(([, item]) => !item.ok).map(([name, item]) => `${name} (${item.why})`);
  return { technical, artistic, creative, commercial, consumer, ok: failed.length === 0, failed, artMinimum: artMin };
}

/**
 * RETIDA SÓ PELA NOTA ARTÍSTICA (10/12/2026): a única dimensão reprovada é a artística, MEDIDA, e todas as outras
 * (técnica = Gate + revisão, criativa, comercial, consumidor) aprovaram. Só neste caso existe a autorização artística
 * excepcional (decisão humana no painel) — qualquer outra falha continua retendo, sem exceção possível.
 */
export function artOnlyRetention(dims) {
  return Boolean(dims && !dims.ok && dims.artistic?.measured === true && dims.artistic.ok === false
    && dims.technical?.ok === true && dims.creative?.ok === true && dims.commercial?.ok === true && dims.consumer?.ok === true);
}

/** Schema do Diretor com o campo `strategy` (cópia) — só quando há escolha. */
export function withStrategy(schema, offered) {
  if (!schema || !offered.some((id) => NEW_STRATEGIES.includes(id))) return schema;
  const copy = structuredClone(schema);
  // 08/12/2026: o motivo de cada estratégia descartada fica registrado (auditoria da escolha).
  copy.properties = { ...(copy.properties ?? {}), strategy: { type: "object", additionalProperties: false, required: ["id", "reason", "discarded"], properties: { id: { type: "string", enum: offered }, reason: { type: "string" },
    discarded: { type: "array", maxItems: 6, items: { type: "object", additionalProperties: false, required: ["id", "reason"], properties: { id: { type: "string", enum: offered }, reason: { type: "string" } } } } } } };
  copy.required = [...new Set([...(copy.required ?? []), "strategy"])];
  // 09/12/2026: a estratégia é decidida ANTES do layout em px (a resposta segue a ordem do schema) — ver decisionFirst.
  if (copy.properties.layout) {
    const { strategy, ...rest } = copy.properties;
    copy.properties = Object.fromEntries(Object.entries(rest).flatMap(([key, value]) => key === "layout" ? [["strategy", strategy], [key, value]] : [[key, value]]));
  }
  return copy;
}

/**
 * Estratégia que a peça segue. Escolha do Diretor quando válida e oferecida; senão o caminho de antes (composição livre
 * quando disponível, arquétipos senão) — registrado com a origem.
 */
export function pickStrategy(raw, offered, { freeLayout = true } = {}) {
  const fallback = freeLayout && offered.includes("composicao_ativos") ? "composicao_ativos" : "composicao_deterministica";
  const id = raw?.strategy?.id;
  const discarded = (Array.isArray(raw?.strategy?.discarded) ? raw.strategy.discarded : []).filter((item) => item && offered.includes(item.id) && item.id !== id)
    .map((item) => ({ id: item.id, reason: String(item.reason ?? "").slice(0, 300) }));
  if (id && offered.includes(id)) return { id, reason: String(raw.strategy.reason ?? "").slice(0, 400), source: "diretor", ...(discarded.length ? { discarded } : {}) };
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
/** Defeitos (média ou grave) cuja causa é o ativo, o conceito ou a comunicação comercial. */
/**
 * PROBLEMA COMERCIAL (10/12/2026, consolidação): só o que compromete a COMUNICAÇÃO — ativo errado/insuficiente (o que a peça
 * mostra não prova o que diz) e texto/oferta (comunicação comercial). Conceito convencional ou previsível é questão CRIATIVA,
 * não incorreção comercial: sai daqui e só retém quando o revisor o marca como GRAVE (ver conceptProblems).
 */
export function commercialProblems(review) {
  return (review?.diagnosis ?? []).filter((item) => item && item.severity !== "leve" && COMMERCIAL_CAUSES.includes(causeOf(item)) && causeOf(item) !== "conceito");
}

/** Defeito GRAVE de conceito apontado pelo revisor (preferência estética de grau "média" não retém a peça). */
export function conceptProblems(review) {
  return (review?.diagnosis ?? []).filter((item) => item && item.severity === "grave" && causeOf(item) === "conceito");
}

/** Critérios de FIDELIDADE (a peça diz e prova a coisa certa) — uma melhoria estética não pode piorá-los. */
export const FIDELITY_CRITERIA = ["pauta", "obrigatorios", "produto", "ativo_real", "conceito", "comunicacao"];

/**
 * MELHOR VERSÃO (07/12/2026, PBC-020): a escolha somava arte × 10 + média — a rodada de melhoria foi adotada com arte
 * 5,8→6,0 e média técnica 7,9→7,0. Agora, em ordem, como CONDIÇÕES (não pesos):
 *   1. aprovada vence reprovada;
 *   2. menos defeitos graves e menos problemas comerciais (ativo/conceito/comunicação) vence — fidelidade antes de estética;
 *   3. a nova não pode piorar um critério de fidelidade em 1 ponto ou mais, nem a média técnica em mais de `maxMeanDrop`;
 *   4. a nova precisa resolver: não pode manter mais problemas (média/grave) do que a anterior;
 *   5. só então a arte decide, e com ganho mínimo `minArtGain` (ganho menor = ruído do revisor, mantém a anterior).
 * Devolve { adopt, why }. `before`/`after` = { gate, sceneReview }.
 */
/** Notas (critérios + arte) que subiram, quando NENHUMA caiu; undefined se alguma caiu, nada subiu ou faltam notas. */
function dominance(before, after) {
  const pairs = [["", before?.scores, after?.scores], ["arte.", before?.art?.scores, after?.art?.scores]]
    .flatMap(([prefix, a, b]) => Object.keys(a ?? {}).filter((key) => Number.isFinite(a[key]) && Number.isFinite(b?.[key])).map((key) => [`${prefix}${key}`, a[key], b[key]]));
  if (!pairs.length || pairs.some(([, a, b]) => b < a)) return undefined;
  const up = pairs.filter(([, a, b]) => b > a);
  return up.length ? up.map(([key, a, b]) => `${key} ${a}→${b}`).join(", ") : undefined;
}

export function versionChoice(before, after,{ minArtGain = 0.3, maxMeanDrop = 0.3 } = {}) {
  if (!before) return { adopt: true, why: "primeira versão" };
  if (!after) return { adopt: false, why: "sem versão nova" };
  const approved = (item) => Boolean(item?.gate?.approved);
  if (approved(before) !== approved(after)) return { adopt: approved(after), why: approved(after) ? "a nova foi aprovada e a anterior não" : "a anterior foi aprovada e a nova não" };
  const graves = (item) => (item?.sceneReview?.diagnosis ?? []).filter((entry) => entry.severity === "grave").length + (item?.sceneReview?.objective ?? []).length;
  if (graves(before) !== graves(after)) return { adopt: graves(after) < graves(before), why: `defeitos graves: ${graves(before)} → ${graves(after)}` };
  const commercial = (item) => commercialProblems(item?.sceneReview).length;
  if (commercial(before) !== commercial(after)) return { adopt: commercial(after) < commercial(before), why: `problemas comerciais (ativo/conceito/comunicação): ${commercial(before)} → ${commercial(after)}` };
  const scoresBefore = before.sceneReview?.scores ?? {}, scoresAfter = after.sceneReview?.scores ?? {};
  const worse = FIDELITY_CRITERIA.filter((key) => Number.isFinite(scoresBefore[key]) && Number.isFinite(scoresAfter[key]) && scoresAfter[key] <= scoresBefore[key] - 1);
  if (worse.length) return { adopt: false, why: `a nova piora a fidelidade em ${worse.map((key) => `${key} ${scoresBefore[key]}→${scoresAfter[key]}`).join(", ")}` };
  const meanBefore = before.sceneReview?.mean, meanAfter = after.sceneReview?.mean;
  if (Number.isFinite(meanBefore) && Number.isFinite(meanAfter) && meanAfter < meanBefore - maxMeanDrop) return { adopt: false, why: `a nova piora a média técnica ${meanBefore}→${meanAfter}` };
  const open = (item) => (item?.sceneReview?.diagnosis ?? []).filter((entry) => entry.severity !== "leve").length;
  if (open(after) > open(before)) return { adopt: false, why: `a nova tem mais problemas abertos (${open(before)}→${open(after)})` };
  const artBefore = before.sceneReview?.art?.mean ?? 0, artAfter = after.sceneReview?.art?.mean ?? 0;
  if (artAfter >= artBefore + minArtGain) return { adopt: true, why: `arte ${artBefore}→${artAfter}, sem piora de fidelidade nem da média` };
  if (open(after) < open(before) && artAfter >= artBefore) return { adopt: true, why: `resolve problemas (${open(before)}→${open(after)}) sem perder arte` };
  // MELHORA SEM PIORAR NADA (07/12/2026, RAA-036): a r2 subiu conceito, persuasão, composição e integração (média 8,0→8,3,
  // arte 6,0→6,2) sem baixar nenhuma nota, e ficou a r1 por "ganho insuficiente". Nota a nota, se nenhuma cai e alguma sobe,
  // a nova é melhor por definição — o limiar de ganho só existe para não trocar uma nota por outra.
  const gains = dominance(before.sceneReview, after.sceneReview);
  if (gains) return { adopt: true, why: `melhora sem piorar nenhuma nota (${gains})` };
  return { adopt: false, why: `ganho insuficiente (arte ${artBefore}→${artAfter}, problemas ${open(before)}→${open(after)})` };
}

export function artImprovement(review, { target, round, maxRounds, budgetLeft = true, improvedAlready = false } = {}) {
  const art = review?.art;
  const base = { improve: false, technical: review?.verdict === "approve", art: art?.mean ?? null, target };
  if (review?.verdict !== "approve") return { ...base, why: "sem aprovação técnica — a correção segue o caminho de reprovação" };
  if (!art || !Number.isFinite(art.mean)) return { ...base, why: "revisão sem notas de arte" };
  if (art.mean >= target) return { ...base, why: `arte ${art.mean} já no alvo (${target})` };
  if (improvedAlready) return { ...base, why: "a rodada de melhoria já foi usada (uma por peça)" };
  if (round >= maxRounds) return { ...base, why: `sem rodada disponível (${round}/${maxRounds})` };
  if (!budgetLeft) return { ...base, why: "orçamento de chamadas da execução não cobre designer + revisão" };
  // CAUSA ANTES DA MELHORIA (07/12/2026, PBC-020): a revisão apontou que a tela escolhida contradizia a mensagem e a rodada
  // de melhoria mexeu só no layout — arte 5,8→6,0, o problema comercial ficou. Defeito de ativo, conceito ou comunicação
  // comercial não se resolve no layout: sem rodada de designer, a causa volta para quem a resolve.
  const commercial = commercialProblems(review);
  if (commercial.length) return { ...base, cause: causeOf(commercial[0]), why: `causa ${commercial.map((item) => causeOf(item)).join("/")} (${commercial[0].element}: ${commercial[0].problem}) — melhoria de layout não resolve; volta para a escolha do ativo/conceito`.slice(0, 400) };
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
