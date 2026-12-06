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
export function mandatoryAssets({ idea, mode, direction, screensAvailable = false }) {
  const out = [];
  const must = direction?.mustShow ?? [];
  const staging = direction?.staging;
  if (mode === "software" && screensAvailable) {
    const sources = [];
    if (pautaStatements(idea).some((sentence) => REAL_SCREEN_RE.test(sentence))) sources.push("pauta");
    if (must.includes("dado_real_da_tela")) sources.push("diretor: mustShow");
    if (staging && ["window", "device"].includes(staging.screenUse)) sources.push(`diretor: encenação (${staging.screenUse})`);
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
export function buildCreativeContract({ idea, mode, format, direction, screens = [], screensAvailable = false, palette = [], typography, degradations = [] }) {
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
    copy: screens.map((screen) => ({ headline: screen?.headline ?? null, body: screen?.body ?? null, cta: screen?.cta ?? null, source: screen?.copySource ?? "pauta" })),
    mandatory: mandatoryAssets({ idea, mode, direction: d, screensAvailable }),
    restrictions: [
      "nenhum preço, número, prazo, depoimento, função ou promessa fora da pauta e dos fatos comprovados",
      "interfaces, produtos cadastrados, logos e dados comerciais entram pelo arquivo real (a IA não redesenha)",
      ...(/\bn[aã]o inclua url\b|\bsem url\b/i.test(idea?.creativePrompt ?? "") ? ["sem URL/endereço na peça e na legenda"] : []),
    ],
    identity: { palette: palette.slice(0, 4), typography: typography ? { face: typography.face, case: typography.case } : null },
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
    `TEXTO DA ARTE: título "${copy.headline ?? ""}"${copy.body ? ` · apoio "${copy.body}"` : ""}${copy.cta ? ` · chamada "${copy.cta}"` : ""}.`,
    `OBRIGATÓRIOS: ${(contract?.mandatory ?? []).map((item) => `${item.id} (${item.detail})`).join("; ") || "nenhum"}.`,
    `RESTRIÇÕES: ${(contract?.restrictions ?? []).join("; ")}.`,
    ...(contract?.identity?.palette?.length ? [`IDENTIDADE: ${contract.identity.palette.join(" ")}`] : []),
  ].join("\n");
}
