// CONTRATO CRIATIVO (07/12/2026).
//
// Prova VWX-028 (06/12): o Diretor decidiu conceito, narrativa e um obrigatório ("dado real da tela"); a cena falhou 3
// vezes e o RESGATE produziu outra peça (jarra + telefone, sem tela real) — aprovada pelo Quality Gate. O que a pauta e o
// Diretor decidiram não existia como objeto durante a execução: cada etapa recebia um pedaço em texto e o resgate, por
// construção, recebia nenhum.
//
// Aqui o contrato é UM objeto, montado depois da direção e persistido no registro da execução: objetivo comercial,
// público, benefício, conceito, narrativa, texto da peça, ativos obrigatórios (com a origem de cada exigência),
// restrições, identidade e requisitos de composição. Regras:
// - obrigatório nunca sai em silêncio: a conferência é por código (contractViolations) e bloqueia a aprovação;
// - trocar de conceito só com reformulação EXPLÍCITA do Diretor (registrada com justificativa), no máximo uma por peça;
// - indisponibilidade (pesquisa, modelo) vira degradação registrada, com a etapa marcada como obrigatória ou opcional.
// JavaScript puro (o agendador roda no host, sem dist/): genérico para qualquer marca, produto ou formato.

import { MIN_INTERFACE_WORDS } from "./ocr-check.mjs";
import { describeExtras } from "./declared-texts.mjs";

/** A pauta pede tela real do produto/sistema (direção visual, conceito ou mensagem — não o texto-padrão condicional). */
const REAL_SCREEN_RE = /\b(?:telas?|capturas?|prints?|interfaces?)\s+(?:reais?|verdadeiras?|originais?|d[oa]\s+(?:sistema|site|produto|app|aplicativo|plataforma|loja|cat[aá]logo))\b|\btela real\b/i;
const CONDITIONAL_RE = /\b(?:se|caso)\s+n[aã]o\s+houver\b|\bna falta\b/i;

/** Frases da pauta (sem as condicionais "se não houver…"), para detectar exigências. */
function pautaStatements(idea) {
  return [idea?.visualDirection, idea?.concept, idea?.keyMessage, idea?.title, idea?.narrativeStructure]
    .filter(Boolean).flatMap((text) => String(text).split(/(?<=[.!?;])\s+/)).filter((sentence) => !CONDITIONAL_RE.test(sentence));
}

/**
 * Ativos obrigatórios da peça e a origem de cada exigência. `screensAvailable` = há captura real cadastrada para a marca.
 * Tela real: exigida pela pauta (texto afirmativo), pelo Diretor (mustShow dado_real_da_tela) ou pela encenação escolhida
 * (tela na janela ou no aparelho: o conceito depende dela). Produto físico: a foto oficial; preço/nome quando o Diretor pede.
 */
export function mandatoryAssets({ idea, mode, direction, screensAvailable = false, ideaBrief }) {
  const out = [];
  const must = direction?.mustShow ?? [];
  const staging = direction?.staging;
  // PAUTA EM CAMADAS (06/12/2026): a exigência da pauta vem só do requisito classificado (real_capture), nunca da palavra
  // "tela real" solta na sugestão visual; a do Diretor vale em qualquer modo (a estratégia dele depende da tela).
  const layered = ideaBrief?.layered === true;
  const stagedScreen = Boolean(staging && ["window", "device"].includes(staging.screenUse));
  if (screensAvailable && (mode === "software" || (layered && (stagedScreen || must.includes("dado_real_da_tela"))))) {
    const sources = [];
    if (layered ? (ideaBrief.requirements ?? []).some((item) => item.kind === "real_capture") : pautaStatements(idea).some((sentence) => REAL_SCREEN_RE.test(sentence))) sources.push("pauta");
    if (must.includes("dado_real_da_tela")) sources.push("diretor: mustShow");
    if (stagedScreen) sources.push(`diretor: encenação (${staging.screenUse})`);
    if (sources.length) out.push({ id: "tela_real", kind: "real_capture", sources, detail: `tela real do produto com interface legível (mín. ${MIN_INTERFACE_WORDS} palavras no trecho mostrado)` });
  }
  if (mode === "physical_product") {
    out.push({ id: "produto_real", kind: "product_photo", sources: ["catálogo"], detail: "a peça do catálogo (foto oficial ou edição fiel a ela)" });
    if (must.includes("preco")) out.push({ id: "preco", kind: "price", sources: ["diretor: mustShow"], detail: "preço público do catálogo" });
    if (must.includes("nome_produto")) out.push({ id: "nome_produto", kind: "product_name", sources: ["diretor: mustShow"], detail: "nome do produto do catálogo" });
  }
  out.push({ id: "logo", kind: "logo", sources: ["marca"], detail: "logo oficial, sem redesenho" });
  return out;
}

/**
 * Monta o contrato depois da direção. `direction` = resposta conferida do Diretor ({ record, direction }) ou undefined
 * (refação sem Diretor). `screen` = texto final da tela (headline/body/cta já com o texto do Diretor, se aprovado).
 */
/** A pauta proíbe URL/endereço (texto antigo do prompt ou restrição classificada). Antes só "não inclua url"/"sem url":
 * o "Nenhuma URL…" e o "legenda não pode conter URL" do Preço Baixo passavam (06/12/2026). */
const NO_URL_RE = /\bsem (?:url|urls|dom[ií]nio|endere[cç]o)\b|\bn[aã]o (?:\S+\s+){0,2}?(?:urls?|endere[cç]o de site|dom[ií]nio)\b|\bnenhuma url\b|\bn[aã]o inclua url\b|\bn[aã]o escrever urls?\b|n[aã]o pode conter url/i;
export const forbidsUrl = (idea, ideaBrief) => ideaBrief?.noUrl === true || NO_URL_RE.test(idea?.creativePrompt ?? "");
/** Restrições comerciais da pauta (cada uma com até 220 caracteres; no máximo 8): valem sempre, a revisão confere. */
const pautaRestrictions = (ideaBrief) => (ideaBrief?.restrictions ?? []).map((text) => String(text).replace(/\s+/g, " ").trim().replace(/[.;]+$/, "").slice(0, 220)).filter(Boolean).slice(0, 8);

/**
 * FIDELIDADE COMERCIAL — UMA regra para todas as etapas (07/12/2026, prova RA-NOVA-2026-038: o filtro do texto descartou
 * "grátis" que o objetivo da pauta dizia como "gratuita"; a revisão só via os fatos quando havia legenda proposta, e o
 * designer lia os fatos como "as únicas afirmações permitidas"). Direção, texto da arte, designer, legenda e revisão
 * recebem a MESMA formulação: o que pode ser dito (pauta + fatos verificados, em qualquer palavra de mesmo sentido),
 * que nenhum fato é obrigatório e o que continua proibido. O filtro por código (advertising-copy.ts) usa as mesmas
 * famílias de sentido.
 */
export function commercialFidelityLines(facts = [], { max = 12 } = {}) {
  const list = [...new Set(facts.map((fact) => String(fact).replace(/\s+/g, " ").trim()).filter(Boolean))].slice(0, max);
  return [
    `FIDELIDADE COMERCIAL (vale para a arte, o texto e a legenda): pode ser afirmado o que está na PAUTA (objetivo, mensagem, público, chamada, legenda) e nos FATOS VERIFICADOS DA EMPRESA${list.length ? " abaixo" : ""} — com qualquer palavra de mesmo sentido (ex.: "gratuita" = "grátis" = "sem custo"). Mesmo sentido inclui o MESMO OBJETO, as MESMAS CONDIÇÕES e o MESMO ALCANCE: "criação gratuita" não autoriza "publicação grátis"; "grátis por 7 dias" não autoriza "grátis"; o que a fonte diz ser pago nunca vira gratuito; "tudo", "sempre", "ilimitado" só se a fonte disser. Nenhum fato é obrigatório: use só os que fortalecem esta pauta. Continua proibido número, preço, prazo, promessa, função, depoimento ou resultado que não esteja em nenhum dos dois.`,
    ...(list.length ? [`FATOS VERIFICADOS DA EMPRESA (com origem): ${list.map((fact) => fact.slice(0, 220)).join(" | ")}`] : []),
  ];
}

export function buildCreativeContract({ idea, mode, format, direction, screens = [], screensAvailable = false, palette = [], colorPlan, typography, degradations = [], ideaBrief }) {
  const d = direction?.direction;
  const record = direction?.record;
  return {
    version: 1,
    objective: idea?.commercialObjective ?? null,
    audience: idea?.targetAudience ?? null,
    benefit: d?.audienceInsight || idea?.keyMessage || null,
    message: idea?.keyMessage ?? null,
    narrative: d?.concept ? [d.concept.story, d.concept.reveal, d.concept.closing].filter(Boolean).join(" → ").slice(0, 400) : (idea?.narrativeStructure ?? null),
    concept: record ? { name: record.name, language: record.language, idea: record.idea, hook: record.hook, visualDevice: record.visualDevice, emotion: record.emotion } : null,
    copy: screens.map((screen) => ({ headline: screen?.headline ?? null, body: screen?.body ?? null, cta: screen?.cta ?? null, ...(screen?.extras?.length ? { extras: screen.extras.map((item) => ({ text: item.text, kind: item.kind, ...(item.items?.length ? { items: item.items } : {}), ...(item.essential ? { essential: true } : {}), ...(item.purpose ? { purpose: item.purpose } : {}), ...(item.source ? { source: item.source } : {}) })) } : {}), source: screen?.copySource ?? "pauta" })),
    mandatory: mandatoryAssets({ idea, mode, direction: d, screensAvailable, ideaBrief }),
    restrictions: [
      "nenhum preço, número, prazo, depoimento, função ou promessa fora da pauta e dos fatos comprovados",
      "interfaces, produtos cadastrados, logos e dados comerciais entram pelo arquivo real (a IA não redesenha)",
      ...(forbidsUrl(idea, ideaBrief) ? ["sem URL/endereço na peça e na legenda"] : []),
      ...pautaRestrictions(ideaBrief),
    ],
    // Texto que a pauta exige LITERALMENTE (requisito classificado) e a chamada literal, quando houver: a revisão final confere.
    requiredTexts: [...(ideaBrief?.requiredTexts ?? []), ...(ideaBrief?.ctaLiteral ? [ideaBrief.ctaLiteral] : [])].map((text) => String(text).trim()).filter(Boolean).slice(0, 4),
    ctaDestination: ideaBrief?.ctaDestination ?? null,
    // CONTRATO DE CORES (09/12/2026, PBC-036c): a paleta inteira e o MESMO plano do Diretor (papel de cada cor) + o que a
    // pauta diz sobre cores, com a camada — antes eram as 4 primeiras cores sem papel e a revisão julgava por elas.
    identity: { palette: [...palette], ...(colorPlan?.lines?.length ? { plan: colorPlan.lines.map(String), roles: colorPlan.roles ?? null } : {}),
      ...(ideaBrief?.colors?.length ? { pautaColors: ideaBrief.colors.map((item) => ({ layer: item.layer, text: String(item.text) })) } : {}),
      typography: typography ? { face: typography.face, case: typography.case } : null },
    composition: { mode, format, screenUse: d?.staging?.screenUse ?? null, screenId: d?.staging?.screenId ?? null },
    reformulations: [],
    degradations: [...degradations],
  };
}

/** Exige tela real com interface? (atalho usado pelo pipeline e pelo resgate) */
export const requiresRealScreen = (contract) => Boolean(contract?.mandatory?.some((item) => item.kind === "real_capture"));

/**
 * Conferência POR CÓDIGO do que é obrigatório, na arte renderizada (sem IA). `evidence` = evidências do renderizador;
 * `interface` = { count, words } do OCR no trecho da captura mostrado (undefined = OCR indisponível: não acusa).
 * Devolve a lista de violações: [{ id, code, stage, message }] — stage diz quem corrige.
 */
export function contractViolations(contract, { evidence, interface: ui, mode } = {}) {
  const out = [];
  for (const item of contract?.mandatory ?? []) {
    if (item.kind === "real_capture") {
      if (!evidence?.screen?.composited) out.push({ id: item.id, code: "REQUIRED_ELEMENT_MISSING", stage: mode === "conceptual" ? "conceito" : "ativo_real", message: `Obrigatório ausente: ${item.detail} (exigido por ${item.sources.join(", ")}) — a peça não mostra a tela real.` });
      else if (ui && ui.count < MIN_INTERFACE_WORDS) out.push({ id: item.id, code: "CAPTURE_NO_INTERFACE", stage: "ativo_real", message: `A tela real aparece, mas o trecho mostrado não tem interface legível (${ui.count} palavra(s) lida(s); mínimo ${MIN_INTERFACE_WORDS}) — parece só uma foto/fundo da página.` });
    }
    if (item.kind === "product_photo" && mode === "physical_product" && evidence && !evidence.product) {
      out.push({ id: item.id, code: "REQUIRED_ELEMENT_MISSING", stage: "ativo_real", message: `Obrigatório ausente: ${item.detail}.` });
    }
  }
  return out;
}

/** Resumo compacto do contrato para revisores (substitui a instrução inteira do gerador: menos tokens, mais foco). */
export function contractBrief(contract, { screenIndex = 0, total = 1, scene } = {}) {
  const copy = contract?.copy?.[screenIndex] ?? {};
  return [
    `PAUTA: objetivo "${contract?.objective ?? ""}" · público "${contract?.audience ?? ""}" · mensagem a comunicar "${contract?.message ?? ""}".`,
    contract?.concept ? `CONCEITO APROVADO: "${contract.concept.name}" (${contract.concept.language}) — ${contract.concept.idea} Gancho: ${contract.concept.hook} Recurso: ${contract.concept.visualDevice}` : `Sem conceito do Diretor (refação): julgue pela pauta.`,
    ...(total > 1 ? [`Tela ${screenIndex + 1} de ${total}${scene ? ` — cena prevista: ${scene}` : ""}.`] : []),
    `TEXTO DA ARTE: título "${copy.headline ?? ""}"${copy.body ? ` · apoio "${copy.body}"` : ""}${copy.cta ? ` · chamada "${copy.cta}"` : ""}${copy.extras?.length ? ` · complementares declarados (texto aprovado): ${describeExtras(copy.extras, { purpose: true })}` : ""}.`,
    `OBRIGATÓRIOS: ${(contract?.mandatory ?? []).map((item) => `${item.id} (${item.detail})`).join("; ") || "nenhum"}.`,
    `RESTRIÇÕES: ${(contract?.restrictions ?? []).join("; ")}.`,
    ...(contract?.requiredTexts?.length ? [`TEXTO EXIGIDO PELA PAUTA (literal): ${contract.requiredTexts.map((text) => `"${text}"`).join("; ")}.`] : []),
    ...colorContractLines(contract?.identity),
  ].join("\n");
}

const COLOR_LAYER = { exigencia: "exigência da pauta", restricao: "restrição da pauta", a_classificar: "pauta, a classificar", opcional: "sugestão opcional da pauta" };
/**
 * CORES PARA A REVISÃO (09/12/2026, PBC-036c): o plano que o Diretor recebeu, com a hierarquia — exigência e restrição da
 * pauta acima do plano da marca; sugestão da pauta só escolhe o papel de uma cor DO plano. Sem plano: a paleta inteira.
 */
export function colorContractLines(identity) {
  const plan = Array.isArray(identity?.plan) ? identity.plan.filter((line) => !/^PLANO DE CORES/.test(line)) : [];
  const pauta = Array.isArray(identity?.pautaColors) ? identity.pautaColors : [];
  if (!plan.length) return identity?.palette?.length ? [`IDENTIDADE (cores da marca): ${identity.palette.join(" · ")}`] : [];
  return [
    "CORES — o MESMO plano que o Diretor recebeu (cor da lista no papel indicado está dentro da paleta):",
    ...plan,
    ...(pauta.length ? [`O que a pauta diz sobre cores (exigência e restrição da pauta valem acima do plano; sugestão opcional só escolhe o papel de uma cor do plano): ${pauta.map((item) => `[${COLOR_LAYER[item.layer] ?? item.layer}] ${item.text}`).join(" | ")}`] : []),
  ];
}

/**
 * Requisito de cores do pedido ao GERADOR (peça completa): os papéis do MESMO plano, pelos nomes — a direção do Diretor já
 * nomeia as cores; aqui o gerador recebe o contrato inteiro (o que domina, o que apoia e o que é só destaque).
 */
export function colorRequirementLine(roles) {
  if (!roles) return "";
  const list = (names) => (names ?? []).filter(Boolean).join(", ");
  const parts = [
    list(roles.dominant) ? `fundo e superfícies dominantes em ${list(roles.dominant)}${roles.surface === "dark" ? " (fundo escuro)" : roles.surface === "light" ? " (fundo claro)" : ""}` : "",
    roles.primary ? `${roles.primary} como cor principal da marca` : "",
    list(roles.support) ? `apoio em ${list(roles.support)}` : "",
    list(roles.accent) ? `${list(roles.accent)} só como destaque pontual` : "",
  ].filter(Boolean);
  return parts.length ? `- CORES DA MARCA (o mesmo plano da direção): ${parts.join("; ")}; nenhuma cor alheia à marca como fundo ou protagonista.` : "";
}
