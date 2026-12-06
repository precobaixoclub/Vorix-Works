// REVISÃO DA ARTE FINAL — modo SELETIVO (06/12/2026).
//
// 05/12 a revisão só observava (registrava, nunca barrava). Agora, gradualmente:
// - ERRO OBJETIVO COMPROVADO bloqueia o envio automático até ser corrigido: informação obrigatória ausente, texto
//   cortado, informação falsa, sobreposição que prejudica a leitura;
// - "comprovado" = a revisão apontou E uma verificação local independente confirmou (contrato de composição do
//   renderizador, OCR local, medidas do Quality Gate). Achado sem confirmação fica registrado como observação;
// - tudo que é subjetivo/estético continua em observação (registra, não bloqueia);
// - a correção vai para o mecanismo responsável (recompor o texto sobre a MESMA base; gerar de novo só com informação
//   falsa) e a tela é revalidada UMA vez antes do envio; sem correção comprovada, revisão manual.
//
// JavaScript puro (sem dist/, sem rede): o agendador orquestra; aqui só o que decide.

import { pricesIn } from "./ocr-check.mjs";

/** Vocabulário fechado dos problemas (schema da revisão). */
export const FINAL_PROBLEM_CODES = [
  "info_obrigatoria_ausente", "texto_cortado", "informacao_falsa", "sobreposicao_leitura",
  "texto_ilegivel", "interface_inventada", "tela_vazia", "imagem_sem_relacao", "artefato", "logo", "repeticao", "estetica", "outro",
  // 06/12/2026: a peça afirma o que uma restrição comercial da pauta proíbe (ex.: "integração com o ERP" que não existe).
  "restricao_violada",
];
/** Os que podem BLOQUEAR (objetivos e verificáveis localmente). O resto fica em observação. */
export const BLOCKING_CODES = new Set(["info_obrigatoria_ausente", "texto_cortado", "informacao_falsa", "sobreposicao_leitura", "restricao_violada"]);

export const finalReviewSchema = {
  type: "object", additionalProperties: false, required: ["screens", "set", "verdict", "summary"],
  properties: {
    screens: { type: "array", items: { type: "object", additionalProperties: false, required: ["screen", "ok", "problems"],
      properties: { screen: { type: "integer" }, ok: { type: "boolean" },
        problems: { type: "array", items: { type: "object", additionalProperties: false, required: ["code", "detail", "quote"], properties: { code: { type: "string", enum: FINAL_PROBLEM_CODES }, detail: { type: "string" }, quote: { type: "string" } } } } } } },
    set: { type: "object", additionalProperties: false, required: ["ok", "problems"], properties: { ok: { type: "boolean" }, problems: { type: "array", items: { type: "string" } } } },
    verdict: { type: "string", enum: ["approve", "reject"] }, summary: { type: "string" },
  },
};

export function finalReviewPrompt({ title, count, texts = [], contracts = [], restrictions = [], requiredTexts = [] }) {
  return [
    `Você é o diretor de arte que aprova a peça FINAL antes de ir ao cliente (${count > 1 ? `carrossel de ${count} telas, anexadas na ordem` : "arte única"}). Pauta: "${String(title ?? "").slice(0, 160)}".`,
    ...(texts.length ? [`Texto previsto de cada tela: ${texts.map((text, index) => `${index + 1}) ${String(text ?? "").slice(0, 120)}`).join(" | ")}`] : []),
    ...(contracts.some(Boolean) ? [`Informação obrigatória com dado real: ${contracts.map((line, index) => (line ? `tela ${index + 1}: "${line}"` : "")).filter(Boolean).join(" | ")}.`] : []),
    ...(requiredTexts.length ? [`Texto que a pauta exige literalmente (precisa aparecer): ${requiredTexts.map((text) => `"${String(text).slice(0, 120)}"`).join("; ")}.`] : []),
    ...(restrictions.length ? [`RESTRIÇÕES COMERCIAIS DA PAUTA (a peça não pode violar): ${restrictions.map((text) => String(text).slice(0, 220)).join(" | ")}. Violação = restricao_violada, com o trecho EXATO da arte em quote.`] : []),
    `Em cada tela confira só defeitos objetivos e classifique cada um com o código: info_obrigatoria_ausente (texto previsto ou informação obrigatória não aparece); texto_cortado (título/texto cortado na borda ou pela imagem); informacao_falsa (preço, número, gráfico ou dado que contradiz o previsto ou parece verificado sem ser); sobreposicao_leitura (elemento por cima do texto atrapalhando a leitura); texto_ilegivel; interface_inventada (produto, interface ou aparelho inventado/deformado); tela_vazia (fundo liso com texto no canto, aparelho com tela vazia); imagem_sem_relacao (imagem sem relação reconhecível com o texto); artefato (esticado, tremido, mancha); logo (cortado, ilegível ou cobrindo algo); repeticao; estetica (gosto — registre só se for grave); outro.`,
    count > 1 ? `No conjunto (set): a mesma imagem/captura repetida entre telas, quebra de linguagem visual entre as telas, ordem que não faz sentido.` : `set: avalie a peça como um todo (hierarquia e leitura).`,
    `Em detail, uma frase dizendo ONDE e O QUÊ; em quote, o trecho de texto da arte envolvido (vazio se não houver texto). verdict "reject" só com defeito objetivo; summary em uma frase.`,
  ].join("\n");
}

/** Normaliza a resposta (aceita também o formato antigo, com problemas em texto livre → "outro"). */
export function parseFinalReview(raw) {
  const verdict = raw?.verdict === "approve" || raw?.verdict === "reject" ? raw.verdict : "inconclusive";
  const screens = Array.isArray(raw?.screens) ? raw.screens.map((item) => ({
    screen: Number(item?.screen) || 0, ok: item?.ok === true,
    problems: (Array.isArray(item?.problems) ? item.problems : []).map((problem) => typeof problem === "string"
      ? { code: "outro", detail: problem.slice(0, 160) }
      : { code: FINAL_PROBLEM_CODES.includes(problem?.code) ? problem.code : "outro", detail: String(problem?.detail ?? "").slice(0, 160), ...(problem?.quote ? { quote: String(problem.quote).slice(0, 160) } : {}) }).slice(0, 5),
  })) : [];
  const set = raw?.set ? { ok: raw.set.ok === true, problems: (Array.isArray(raw.set.problems) ? raw.set.problems : []).map((p) => String(p).slice(0, 160)).slice(0, 4) } : undefined;
  return { verdict, summary: String(raw?.summary ?? "").slice(0, 240), screens, set };
}

/**
 * Confirmação local de um problema bloqueante numa tela.
 * `ocr` = ocrCheck da tela ({ available, title, body, prices, priceFound }); `contract` = quality.contract do render
 * ({ required, rendered, line }); `mode` = modo da peça. Devolve { confirmed, evidence }.
 */
const plain = (text) => String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const normalizedIncludes = (haystack, needle) => Boolean(plain(needle)) && plain(haystack).includes(plain(needle));

export function corroborate(problem, { ocr, contract, mode, copyText = "" } = {}) {
  const missing = (contract?.required ?? []).filter((element) => !(contract?.rendered ?? []).includes(element));
  const contractPrices = pricesIn(contract?.line ?? "");
  const lowText = ocr?.available && ((ocr.title ?? 1) < 0.5 || (ocr.body ?? 1) < 0.5);
  const textEvidence = ocr?.available ? `OCR leu ${Math.round((ocr.title ?? 1) * 100)}% do título e ${Math.round((ocr.body ?? 1) * 100)}% do apoio previstos` : "OCR indisponível";
  switch (problem.code) {
    case "info_obrigatoria_ausente":
      if (missing.length) return { confirmed: true, evidence: `contrato: ${missing.join(", ")} não desenhado(s)` };
      if (ocr?.available && ocr.priceFound === false) return { confirmed: true, evidence: `OCR não encontrou o preço obrigatório (${contract?.line ?? ""})` };
      if (lowText) return { confirmed: true, evidence: textEvidence };
      return { confirmed: false, evidence: ocr?.available ? `${textEvidence}${contract?.required?.length ? "; contrato cumprido" : ""}` : "sem verificação local disponível" };
    case "texto_cortado":
    case "sobreposicao_leitura":
      return lowText ? { confirmed: true, evidence: textEvidence } : { confirmed: false, evidence: textEvidence };
    case "informacao_falsa": {
      // Só onde há dado real para comparar: preço do catálogo (produto físico). Telas de software mostram preços REAIS
      // da captura — preço lido ali não é prova de nada.
      if (mode === "physical_product" && ocr?.available && contractPrices.length) {
        const foreign = (ocr.prices ?? []).filter((cents) => !contractPrices.includes(cents));
        if (foreign.length) return { confirmed: true, evidence: `OCR leu preço(s) ${foreign.map((cents) => `R$ ${(cents / 100).toFixed(2).replace(".", ",")}`).join(", ")} diferente(s) do catálogo (${contract.line})` };
      }
      return { confirmed: false, evidence: "sem dado real local para confirmar (gráfico/número da cena não é verificável por OCR)" };
    }
    case "restricao_violada": {
      // Comprovado = o trecho apontado está MESMO na arte (OCR) ou no texto que o motor desenhou. O julgamento de que ele
      // viola a restrição é do revisor; por isso a correção é revisão humana (nada é reescrito automaticamente).
      const quoted = String(problem.quote ?? "").trim();
      if (quoted.length < 4) return { confirmed: false, evidence: "revisor não citou o trecho da arte" };
      const inCopy = normalizedIncludes(copyText, quoted);
      const read = ocr?.quote;
      if (inCopy || (typeof read === "number" && read >= 0.8)) return { confirmed: true, evidence: inCopy ? `o trecho "${quoted.slice(0, 80)}" está no texto desenhado` : `OCR leu na arte ${Math.round(read * 100)}% do trecho "${quoted.slice(0, 80)}"` };
      return { confirmed: false, evidence: typeof read === "number" ? `OCR leu só ${Math.round(read * 100)}% do trecho citado` : "trecho citado não encontrado no texto desenhado (OCR indisponível)" };
    }
    default:
      return { confirmed: false, evidence: "não bloqueante (observação)" };
  }
}

/**
 * Decisão por tela: { blocking: [{ screen, code, detail, evidence, fix }], observed: [...] }.
 * fix: "recompose" (mesma base, véu/texto refeitos) | "regenerate" (informação falsa: nova imagem com a correção).
 */
export function finalReviewDecision(review, perScreen) {
  const blocking = [];
  const observed = [];
  for (const item of review.screens ?? []) {
    const context = perScreen[item.screen - 1] ?? {};
    for (const problem of item.problems ?? []) {
      if (!BLOCKING_CODES.has(problem.code)) { observed.push({ screen: item.screen, ...problem, status: "observação" }); continue; }
      const check = corroborate(problem, context);
      if (check.confirmed) blocking.push({ screen: item.screen, ...problem, evidence: check.evidence, fix: problem.code === "informacao_falsa" ? "regenerate" : problem.code === "restricao_violada" ? "manual" : "recompose" });
      else observed.push({ screen: item.screen, ...problem, status: "não confirmado", evidence: check.evidence });
    }
  }
  return { blocking, observed };
}

/**
 * TEXTO EXIGIDO PELA PAUTA (06/12/2026), conferido por código, sem IA: `coverages[screen][text]` = fração das palavras de
 * cada texto exigido lidas pelo OCR em cada tela (undefined = OCR indisponível naquela tela). O texto precisa aparecer em
 * ALGUMA tela (carrossel). Sem OCR em nenhuma tela: nada é acusado (não verificável não reprova).
 */
export function requiredTextsCheck(requiredTexts = [], coverages = [], { minimum = 0.6, copyText = "" } = {}) {
  const read = coverages.filter(Array.isArray);
  if (!requiredTexts.length || !read.length) return { blocking: [], checked: false };
  const blocking = [];
  requiredTexts.forEach((text, index) => {
    const best = Math.max(...read.map((row) => (typeof row[index] === "number" ? row[index] : 0)));
    if (best < minimum) blocking.push({ screen: 1, code: "info_obrigatoria_ausente", detail: `texto exigido pela pauta não aparece: "${String(text).slice(0, 100)}"`, evidence: `OCR leu no máximo ${Math.round(best * 100)}% dele nas telas`,
      // Está no texto desenhado (problema de leitura/legibilidade): recompõe. Não está: o texto mudou — revisão humana.
      fix: normalizedIncludes(copyText, text) ? "recompose" : "manual" });
  });
  return { blocking, checked: true };
}

/** Modo da revisão final: selective (padrão), observe, enforce (bloqueia todo reject) ou off. */
export function finalReviewMode(value) {
  return ["off", "observe", "selective", "enforce"].includes(value) ? value : "selective";
}
