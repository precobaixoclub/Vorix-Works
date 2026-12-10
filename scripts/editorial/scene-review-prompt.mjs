// PROMPT DA REVISÃO POR CRITÉRIOS (09/12/2026): o texto da revisão de cena saiu do agendador para uma função PURA — mesma
// montagem, mesmas linhas, mesma ordem (o teste reproduz byte a byte o prompt gravado da PBC-036c). Assim a revisão pode
// ser reavaliada com as peças gravadas (calibração) sem rodar o piloto inteiro.
import { commercialFidelityLines, contractBrief } from "./creative-contract.mjs";
import { ART_TARGET } from "./creative-pipeline.mjs";

/** Referência de excelência (régua do cliente de outras peças): usada na revisão e na direção. */
export const excellenceLine = (list, first, use) => `REFERÊNCIA DE EXCELÊNCIA PUBLICITÁRIA (experimental) — ${list.length > 1 ? "imagens" : "imagem"} ${list.map((_, index) => first + index).join(", ")}: ${list.map((item, index) => `imagem ${first + index} = nota ${item.grade ?? "?"} do cliente${item.brand ? ` (peça de ${item.brand}, outra pauta)` : ""}: "${item.note}"`).join("; ")}. Elas mostram o NÍVEL que o cliente aprova: sofisticação, composição, integração entre imagem e texto, gancho comercial. ${use === "direcao" ? "NÃO copie layout, tema, objeto, cores nem frase delas: a identidade é a DESTA marca e a ideia tem de nascer DESTA pauta e dos ativos reais dela." : "Compare o NÍVEL de acabamento da imagem 1 com elas (não a semelhança): uma peça que imita o layout delas não ganha nota por isso."}`;

/*
 * DUAS PERSPECTIVAS INDEPENDENTES (09/12/2026, investigação RA-NOVA-2026-040: 7,8 técnica e 6,8 de arte para peças que o
 * cliente avaliou em 5,0, contra 7,2 de arte para as que ele aprovou). A revisão julgava a peça "contra o CONTRATO" — a
 * execução fiel de um conceito fraco saía aprovada. Agora: (A) conformidade (contrato, fatos, ativos reais) e (B) o
 * consumidor no feed, com as perguntas que ele faria; as notas de (B) não entram no verdict técnico (o motor as confere à
 * parte, em approvalDimensions), e "grave" passa a cobrir o que compromete a comunicação ou o produto — o defeito médio
 * continua médio. Os textos antigos ficam registrados (REVIEW_PROMPT_CHANGES) para reavaliar as peças gravadas.
 */
export const REVIEW_OPENING = "Você é diretor de criação de uma agência e assina esta peça de Instagram/Facebook. Julgue-a com rigor por DUAS perspectivas independentes: (A) CONFORMIDADE — contra o CONTRATO abaixo (pauta, obrigatórios, fatos e ativos reais); (B) o CONSUMIDOR no feed — como a peça é percebida por quem não conhece a pauta nem o conceito. Execução fiel de um conceito fraco é nota alta em (A) e baixa em (B). Aprovar uma peça fraca é pior do que reprovar uma boa.";
export const REVIEW_SEVERITY = "grave = impede publicar, inclusive quando compromete a comunicação ou o produto: a mensagem não é entendida, o benefício não aparece ou o produto fica escondido/mal apresentado; media = baixa a qualidade sem comprometer a comunicação; leve = detalhe";
export const REVIEW_CONSUMER = "PERSPECTIVA DO CONSUMIDOR em consumer (inteiros 1–10, separada das notas técnicas e de arte — olhe como alguém rolando o feed, sem saber da pauta nem do conceito; 9–10 = excepcional; 7–8 = boa, publicável; 5–6 = funciona, mas fraca; ≤ 4 = compromete): - entendimento: em 2 segundos se entende o que é e para quem; - beneficio: o ganho para quem vê está claro; - foco: há um ponto focal — o olhar sabe por onde começar; - equilibrio: pesos, respiro e distribuição equilibrados; - produto: o produto/serviço aparece bem apresentado (reconhecível, protagonista quando deve, desejável); - informacao: a quantidade de informação é a que a mensagem precisa — nem poluída nem vazia (riqueza organizada não é excesso); - marca: a marca faz parte da peça (identidade e logo integrados, não carimbados); - interesse: dá vontade de parar e saber mais; - acabamento: acabamento profissional (tipografia, integração, detalhes). consumerCritique: 1 frase — o que o consumidor sente, entende ou deixa de entender.";
export const REVIEW_VERDICT = "verdict \"reject\" se houver defeito grave, erro objetivo ou nota técnica abaixo de 6 (as notas de arte e do consumidor não decidem este verdict: o motor as confere à parte). summary: 1–2 frases com o principal.";
/**
 * SOBREPOSIÇÃO PELO EFEITO NA LEITURA (10/12/2026, CMKV-030b): cabelo de modelo passando por parte das letras do título
 * (leitura preservada) virava "sobreposicao_leitura" — erro objetivo que reprova — em parte das leituras. Agora o código vale
 * para o que PREJUDICA a leitura; a sobreposição intencional legível é julgada na arte. Testes sem imagem nova: falso positivo
 * da 030b 1/3 leituras → 0/2; obstrução total e parcial (montadas sem IA sobre a 030b) continuam acusadas.
 */
export const REVIEW_OVERLAP = "sobreposicao_leitura (algo cobre o texto A PONTO DE PREJUDICAR A LEITURA: letra ou palavra escondida a ponto de ficar ilegível ou ambígua, ou informação comercial/obrigatória comprometida — confira lendo cada palavra; sobreposição artística intencional em que todas as palavras continuam lidas sem esforço, como cabelo, ombro ou objeto passando por parte das letras de um título grande para criar profundidade, NÃO é erro objetivo: julgue-a em art.integracao e, se incomodar sem impedir a leitura, registre em elements como media ou leve)";
/** Texto antigo → novo, na ordem: reaplica as mudanças num prompt de revisão GRAVADO (reavaliação/calibração). */
export const REVIEW_PROMPT_CHANGES = [
  { from: "Você é diretor de criação de uma agência e assina esta peça de Instagram/Facebook. Julgue-a contra o CONTRATO abaixo com rigor: aprovar uma peça fraca é pior do que reprovar uma boa.", to: REVIEW_OPENING },
  { from: "a severidade (grave = impede publicar; media = baixa a qualidade; leve = detalhe)", to: `a severidade (${REVIEW_SEVERITY})` },
  { from: "verdict \"reject\" se houver defeito grave, erro objetivo ou nota técnica abaixo de 6 (as notas de arte não reprovam: elas guiam a revisão de direção de arte). summary: 1–2 frases com o principal.", to: REVIEW_VERDICT },
  { after: "- integracao: os elementos (tela/produto real, foto, formas, texto) formam uma imagem só ou estão apenas colocados lado a lado.", insert: REVIEW_CONSUMER },
  { from: "sobreposicao_leitura (algo cobre o texto)", to: REVIEW_OVERLAP },
];
export function upgradeRecordedReviewPrompt(prompt) {
  let out = String(prompt ?? "");
  for (const change of REVIEW_PROMPT_CHANGES) {
    const anchor = change.from ?? change.after;
    if (out.split(anchor).length !== 2) throw new Error(`trecho do prompt gravado não encontrado uma única vez: ${anchor.slice(0, 60)}`);
    out = change.from ? out.replace(anchor, () => change.to) : out.replace(anchor, () => `${anchor}\n${change.insert}`);
  }
  return out;
}

/**
 * Linhas da revisão de cena. Entradas = o que o agendador conhece na hora da revisão (contrato, encenação, medições,
 * régua do cliente, referências e a escolha de legenda já montada em captionLines).
 */
export function sceneReviewPrompt({ scope = "", capturePreview, contract, index = 0, screen, slide, verifiedFacts = [], layout, direction, quality, checks = [], overlaps, learnedRejections = [], redoCheck = "", photoMissing = false, photoApplies = true, usedProducts = [], fullAd, productStart = 2, anchors = [], anchorStart = 2, reviewExcellence = [], excellenceStart = 2, captionLines = [] }) {
  return [
      `${REVIEW_OPENING} ${scope}`,
      `Imagem 1: a arte final (prévia reduzida; texto e logo já aplicados).${capturePreview ? " Imagem 2: os trechos ORIGINAIS de tela real que entraram na arte — TODOS, cada um rotulado com o elemento e a tela de origem; compare cada interface mostrada na arte com o trecho dela (fidelidade, legibilidade, se é interface de verdade ou só foto/fundo da página). Texto pequeno na prévia que aparece no trecho original ESTÁ na arte." : ""}`,
      ``,
      `CONTRATO:`,
      contractBrief(contract, { screenIndex: index, total: screen?.total ?? 1, scene: slide?.scene }),
      // FIDELIDADE COMERCIAL (07/12/2026): a mesma regra e os mesmos fatos da direção, do texto, do designer e da legenda —
      // antes os fatos só chegavam aqui quando havia legenda proposta, e "informação falsa" não os contava.
      ...commercialFidelityLines(verifiedFacts),
      ...(slide?.framing || slide?.role ? [`ENCENAÇÃO PREVISTA (direção, não texto da arte): ${[slide.role, slide.framing].filter(Boolean).join(" · ")}`] : []),
      // Composição livre: o que o Diretor desenhou (o revisor confere se foi executado E se a composição é boa).
      // 09/12/2026: só a GEOMETRIA do plano (conferir a execução). A justificativa do Diretor ("a margem vazia distingue a
      // vitrine…") ancorava o revisor a defender a decisão que ele deveria julgar — fica fora.
      ...(layout && direction?.layoutSummary ? [`COMPOSIÇÃO PLANEJADA PELO DIRETOR (confira se foi executada; julgue a qualidade dela pelo que vê): ${direction.layoutSummary}`] : []),
      ...(quality?.metrics?.summary ? [`ESTRUTURA MEDIDA (objetiva, pelo código): ${quality.metrics.summary}.`] : []),
      ...(checks.length ? [`CONFIRA NA IMAGEM 2 (a leitura automática não confirmou — pode ser falha dela): ${checks.join(" | ")}. Se o item realmente faltar, registre obrigatorio_ausente; se aparecer, não é defeito.`] : []),
      // COLISÕES (07/12/2026): a medição por pontos decide sozinha só o que é objetivo; o resto chega aqui.
      ...(overlaps?.toConfirm?.length ? [`SOBREPOSIÇÕES MEDIDAS A CONFIRMAR NA ARTE (envolvem imagem com transparência — a medição não decide sozinha): ${overlaps.toConfirm.join(" | ")}. Se o texto realmente passa por cima do objeto ou é coberto por ele sem intenção visível, registre sobreposicao_objeto ou sobreposicao_leitura; se não há contato visível, não é defeito.`] : []),
      ...(overlaps?.intentional?.length ? [`SOBREPOSIÇÕES DECLARADAS INTENCIONAIS pelo designer: ${overlaps.intentional.join(" | ")}. Não são defeito por existirem — julgue se estão bem resolvidas (leitura preservada, intenção clara, profundidade); se prejudicam a leitura ou o produto, registre em elements (etapa layout).`] : []),
      ...(learnedRejections.length ? [`O CLIENTE JÁ REPROVOU NESTA MARCA (repetir é defeito): ${learnedRejections.join(" | ")}`] : []),
      redoCheck,
      ``,
      `NOTAS TÉCNICAS em criteria (inteiros 1–10; 10 = campanha nacional; medem correção e fidelidade${photoMissing ? "; ATENÇÃO: o conceito aprovado pede FOTOGRAFIA e esta peça saiu SEM a foto gerada — a ausência conta como defeito (critério fotografia e conceito), não é estilo" : photoApplies ? "" : "; esta peça NÃO tem foto gerada — a tela real é ativo, não fotografia: não há critério de fotografia"}):`,
      `- pauta: comunica o objetivo e a mensagem da pauta para o público dela;`,
      `- obrigatorios: cada item de OBRIGATÓRIOS está visível e reconhecível;`,
      `- produto: o produto/serviço anunciado aparece como é (não outro, não genérico);`,
      `- ativo_real: tela, produto, logo e dados vêm do arquivo real, sem redesenho, distorção, corte que esconda o conteúdo ou elemento inventado;`,
      `- conceito: a cena encena o CONCEITO APROVADO (interpretação livre vale; ausência não);`,
      `- comunicacao: em 2 segundos se entende o que é oferecido e para quem;`,
      `- headline: o título é frase de anúncio (benefício ou tensão concreta, português natural), não resumo da pauta, instrução ou frase genérica;`,
      `- persuasao: dá vontade de saber mais ou agir;`,
      ...(photoApplies ? [`- fotografia: luz, foco, materiais, anatomia e perspectiva críveis, nível profissional;`] : []),
      `- composicao: hierarquia clara, texto legível, nada importante cortado ou coberto, respiro;`,
      `- marca: cores e clima desta marca;`,
      `- naturalidade: cada elemento da cena é atual e trabalha pela mensagem — nada datado, decorativo, aleatório ou de banco de imagem.`,
      `DEFEITOS em elements: cada problema concreto com o ELEMENTO (o que na imagem), o problema, a severidade (${REVIEW_SEVERITY}) e a ETAPA que corrige: texto (frase do título/apoio), tipografia (fonte, tamanho, peso), layout (posição, respiro, véu, corte), logo (aplicação da logo), ativo_real (trecho ou inserção da tela/produto real), fotografia (a imagem gerada: luz, objeto, pessoa, cenário), conceito (a ideia não funciona ou não é a aprovada). Não liste como defeito o estilo escolhido pelo conceito.`,
      `CAUSA de cada defeito (cause) — o que está errado, não quem corrige: ativo (o arquivo/trecho escolhido não prova ou contradiz a mensagem — outra tela ou outro trecho resolveria), conceito (a ideia não funciona com o que a tela real mostra), comunicacao_comercial (o texto afirma o que a peça não demonstra, ou demonstra outra coisa), composicao (escala, posição, hierarquia, respiro, recorte pequeno), acabamento (tipografia, logo, detalhes de execução). Print pequeno ou ilegível é composicao, não ativo.`,
      `DEMONSTRAÇÃO COMERCIAL (condição para aprovar): o que a tela/produto real MOSTRA tem de provar o que o texto afirma. Se os valores ou rótulos visíveis demonstram o contrário da mensagem, um caso neutro ou outra coisa (ex.: o texto fala de diferença e a tela mostra valores iguais), é defeito GRAVE (cause ativo, conceito ou comunicacao_comercial) e o veredito é reject — mesmo com a arte bonita.`,
      `EVIDÊNCIA de cada defeito e erro (evidence): "visto_na_arte" = está na arte e está inadequado (cortado, ilegível, mal posicionado…); "ausente_comprovado" = você conferiu a arte E os trechos originais e o item não está lá; "nao_verificavel" = as imagens não permitem confirmar (resolução da prévia, trecho não anexado). Falta de evidência NÃO é defeito: item não verificável não reprova a peça${capturePreview ? " — antes de marcar, confira a Imagem 2" : ""}.`,
      `ERROS OBJETIVOS em objective: informacao_falsa (número, preço, gráfico, depoimento, promessa ou função que não vem da pauta, dos FATOS VERIFICADOS nem da tela real — dizer com outra palavra o que a fonte diz não é informação falsa), obrigatorio_ausente, texto_cortado, ${REVIEW_OVERLAP}, sobreposicao_objeto (título, apoio, chamada ou logo passando por cima de pessoa, rosto, produto ou objeto importante da cena — uma cadeira, um bule — sem que isso seja um efeito intencional e bem resolvido), restricao_violada (o texto ou a imagem afirma ou mostra o que uma RESTRIÇÃO do contrato proíbe — em detail, a restrição e o trecho). Lista vazia se não houver.`,
      `NOTAS DE ARTE em art (inteiros 1–10) — régua de AGÊNCIA, independente das técnicas: uma peça pode ser 9 em correção e 6 em arte. Âncoras: 9–10 = peça de campanha premiável, ideia visual própria e memorável; 8 = anúncio de agência forte (protagonista dominante, tipografia trabalhada, tensão ou profundidade, nada sobrando); 6–7 = correta e limpa, mas previsível — estrutura de apresentação de sistema (título + imagem + rodapé empilhados), protagonista tímido, espaço sobrando sem função, pouco impacto; 4–5 = amadora; 1–3 = quebrada. Não dê 8+ sem apontar o que a torna de agência.`,
      `- direcao_arte: parece peça de agência ou slide/apresentação do produto; - originalidade: solução visual própria ou o óbvio do segmento; - impacto: para o scroll no feed; - tipografia: contraste de escala e peso, título trabalhado, hierarquia profissional; - equilibrio: equilíbrio e aproveitamento do espaço (vazio com função × sobra); - integracao: os elementos (tela/produto real, foto, formas, texto) formam uma imagem só ou estão apenas colocados lado a lado.`,
      // PERSPECTIVA DO CONSUMIDOR (09/12/2026): ver REVIEW_CONSUMER.
      REVIEW_CONSUMER,
      ...(usedProducts.length && !fullAd?.product ? [`FIDELIDADE DO PRODUTO — imagens ${usedProducts.map((_, index) => productStart + index).join(" e ")}: foto(s) OFICIAL(is) do catálogo (${usedProducts.map((item) => `${item.key} = ${item.label}`).join("; ")}). O produto da arte tem de ser este: mesma cor, mesma estampa, sem redesenho.`] : []),
      // PEÇA COMPLETA (09/12/2026): o gerador FOTOGRAFOU o produto de novo a partir das fotos oficiais — a fidelidade é
      // conferida aqui, elemento por elemento (antes: Quality Gate reprovava por falta de medição de pixels, sem revisão).
      ...(usedProducts.length && fullAd?.product ? [`FIDELIDADE DO PRODUTO FOTOGRAFADO DE NOVO (productFidelity) — imagens ${usedProducts.map((_, index) => productStart + index).join(" e ")}: fotos OFICIAIS de ${usedProducts.map((item) => `${item.key} = ${item.label}`).join("; ")}. A arte é uma fotografia nova (cena, pose, luz e enquadramento livres); compare SÓ o produto, elemento por elemento (cada desenho, palavra e cor da estampa/rótulo/acabamento) e a cor principal e a modelagem/formato. garmentMatches = é o mesmo produto/modelo; fabricColorMatches = mesma cor principal; printElementsMatch = mesmos elementos de estampa/desenho/rótulo; printPositionMatches = no mesmo lugar e proporção. DIFERENÇA MATERIAL (reprova): elemento faltando ou a mais, desenho ou texto trocado, outra cor comercial, estampa em outro lugar, outro tipo de produto. VARIAÇÃO ACEITÁVEL: luz, sombra, ângulo, pose, caimento, dobras, perspectiva, nitidez do traço. productFidelity.verdict = "reject" se e somente se houver diferença material.`] : []),
      ...(fullAd?.text ? [`LEITURA DO TEXTO (textReading): transcreva EXATAMENTE o que está escrito na imagem 1, letra por letra, com acentos e eventuais erros como estiverem — não corrija nem complete com o texto do contrato. headline = o título como aparece; support = o texto de apoio; cta = a chamada; "" no que não houver. other = qualquer outra palavra desenhada FORA do logo oficial, da estampa/rótulo do próprio produto e da tela real colada — inclusive os complementares declarados no contrato (selo, chamada secundária), transcritos como aparecem ("" se nenhuma).`] : []),
      // 06/12/2026: a régua do cliente ancora a ESCALA, com papel explícito — nota abaixo do alvo é o piso (o que não basta), não o modelo.
      // 08/12/2026: + avaliações GERAIS do cliente (outra marca: calibram a escala, não o estilo) e peças REPROVADAS por ele.
      ...(anchors.length ? [`RÉGUA DO CLIENTE (ESCALA, NÃO MODELO) — imagens ${anchors.map((_, index) => anchorStart + index).join(", ")}: ${anchors.map((item, index) => `imagem ${anchorStart + index} = ${item.verdict === "reprovada" ? "REPROVADA pelo cliente" : `nota ${item.grade} do cliente`}${item.scope === "geral" ? ` (outra marca${item.brand ? `: ${item.brand}` : ""} — vale só a régua, não o estilo)` : " (esta marca)"}${item.note ? ` ("${item.note}")` : ""}${item.reasons?.length ? ` · abaixo por: ${item.reasons.join("; ")}` : ""}${item.strengths?.length ? ` · pontos fortes a preservar: ${item.strengths.join("; ")}` : ""} — ${item.verdict === "reprovada" ? "o que NÃO pode ser aprovado de novo" : item.grade < ART_TARGET ? "PISO: o que o cliente considera mediano" : "nível que o cliente aprova"}`).join("; ")}. Use só para calibrar as notas: não copie composição, cena nem tipografia dessas peças — cada peça tem a solução própria do conceito dela.`] : []),
      ...(reviewExcellence.length ? [excellenceLine(reviewExcellence, excellenceStart, "revisao")] : []),
      `artCritique: 1–2 frases concretas — o que separa a imagem 1 de uma peça de agência excelente (o que mudar na composição, escala, tipografia ou cena).`,
      ...captionLines,
      REVIEW_VERDICT,
  ].filter((line) => line !== undefined).join("\n");
}
