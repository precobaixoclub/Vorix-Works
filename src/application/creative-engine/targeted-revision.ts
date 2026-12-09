import type { CompositionOperation } from "./creative-spec.js";
import type { GateCode, GateFinding } from "./creative-fidelity-gate.js";

/**
 * Revisão direcionada — quando o Quality Gate reprova, decide a CORREÇÃO pelo motivo, em vez de
 * repetir a mesma solicitação. Achado da auditoria (25/11/2026): o piloto refazia a geração inteira
 * com uma frase de correção genérica (no máximo 2 vezes), mesmo quando o defeito era de produto
 * alterado — que a IA tende a repetir. Aqui:
 * - produto alterado/ignorado → recompõe com a fotografia original (barato e fiel por construção);
 * - tela vazia/fictícia → insere a captura real;
 * - texto/margem → só recompõe o texto (não regenera a imagem);
 * - repetição → troca o arquétipo de composição;
 * - falta de referência ou limites estourados → revisão manual. Nunca marca como pronta.
 */

export type RevisionActionKind =
  | "switch_to_controlled_composite"
  | "use_original_photo"
  | "insert_real_capture"
  | "enlarge_capture"
  | "recompose_text"
  | "switch_archetype"
  | "replace_logo_variant"
  | "regenerate_scene_with_correction"
  | "manual_review";

export type RevisionPlan = {
  action: RevisionActionKind;
  reason: string;
  /** Instrução curta e específica para a próxima tentativa (quando houver IA envolvida). */
  correction?: string;
  /** Custo estimado da próxima tentativa (US$); 0 para composição controlada. */
  estimatedCostUsd: number;
};

export type RevisionInput = {
  failures: readonly GateFinding[];
  operation: CompositionOperation;
  attempt: number;
  maxAttempts: number;
  spentUsd: number;
  budgetUsd: number;
  /** Custo de uma nova geração por IA neste pipeline. */
  aiAttemptCostUsd: number;
};

const has = (failures: readonly GateFinding[], ...codes: GateCode[]) => failures.some((failure) => codes.includes(failure.code));

export function planRevision(input: RevisionInput): RevisionPlan {
  const { failures } = input;
  const reasons = failures.map((failure) => failure.message).join(" ");
  if (has(failures, "REFERENCE_MISSING")) {
    return { action: "manual_review", reason: `Falta material obrigatório — precisa de ação do usuário. ${reasons}`, estimatedCostUsd: 0 };
  }
  if (has(failures, "SCENE_REVIEW_INCONCLUSIVE")) {
    return { action: "manual_review", reason: reasons, estimatedCostUsd: 0 };
  }
  if (input.attempt >= input.maxAttempts) {
    return { action: "manual_review", reason: `Limite de ${input.maxAttempts} tentativas atingido sem aprovação. ${reasons}`, estimatedCostUsd: 0 };
  }
  const usesAi = input.operation === "ai_edit_with_reference" || input.operation === "ai_generation" || input.operation === "ai_scene_with_composite" || input.operation === "ai_device_composite";
  // Aparelho da cena: a tela real encaixa por construção; o que falha é a CENA (tela verde mal feita, ângulo, algo na frente).
  if (input.operation === "ai_device_composite" && has(failures, "DEVICE_INTEGRATION", "DEVICE_PERSPECTIVE", "DEVICE_OCCLUSION", "UI_ILLEGIBLE")) {
    const correction = [
      has(failures, "DEVICE_INTEGRATION") ? "A tela do aparelho precisa ser UM retângulo inteiro de verde chroma puro (#00FF00), liso, sem reflexos, sem bordas arredondadas exageradas e totalmente dentro do quadro." : "",
      has(failures, "DEVICE_PERSPECTIVE") ? "Mostre o aparelho mais de frente (ângulo de no máximo ~25°), com a tela bem visível." : "",
      has(failures, "DEVICE_OCCLUSION") ? "Nada pode ficar na frente da tela (mãos, objetos, reflexos)." : "",
      has(failures, "UI_ILLEGIBLE") ? "O aparelho precisa ser maior no quadro: a tela deve ocupar entre 30% e 50% da imagem." : "",
    ].filter(Boolean).join(" ");
    return { action: "regenerate_scene_with_correction", reason: reasons, correction, estimatedCostUsd: input.aiAttemptCostUsd };
  }
  if (has(failures, "CUTOUT_ARTIFACT")) {
    return { action: "use_original_photo", reason: `Recorte com artefato — usando a fotografia original inteira, sem recorte. ${reasons}`, estimatedCostUsd: 0 };
  }
  if (has(failures, "PRODUCT_MISMATCH", "PRINT_ALTERED", "COLOR_MISMATCH", "VARIANT_WRONG", "REFERENCE_IGNORED", "SITE_CAPTURE_AS_PRODUCT", "AI_REVIEW_REJECTED", "FIDELITY_INCONCLUSIVE") && input.operation === "ai_edit_with_reference") {
    return { action: "switch_to_controlled_composite", reason: `A IA não preservou o produto — recompondo com a fotografia original. ${reasons}`, estimatedCostUsd: 0 };
  }
  if (has(failures, "UI_FICTIONAL", "SCREEN_EMPTY", "UI_MISSING")) {
    return { action: "insert_real_capture", reason: `Interface ausente/fictícia — inserindo a captura real por composição. ${reasons}`, estimatedCostUsd: 0 };
  }
  // Defeito da MONTAGEM (06/12/2026, Rumo ao Altar M4H4: 3 cenas geradas, todas barradas por legibilidade 5/10 da
  // captura — a cena estava boa). Elemento obrigatório faltando, captura ilegível ou nota baixa só em legibilidade/
  // hierarquia: corrige na composição, sem gerar outra imagem.
  if (has(failures, "REQUIRED_ELEMENT_MISSING")) {
    return { action: "switch_archetype", reason: `Composição não desenhou um elemento obrigatório — trocando por uma que suporte. ${reasons}`, estimatedCostUsd: 0 };
  }
  if (has(failures, "CAPTURE_INCOMPLETE")) {
    return { action: "enlarge_capture", reason: `Captura com áreas vazias — mostrando outro trecho da tela real. ${reasons}`, estimatedCostUsd: 0 };
  }
  if (has(failures, "COMPOSITION_SCORE_LOW") && !has(failures, "BRAND_PALETTE_MISMATCH", "VISUAL_DIRECTION_MISMATCH", "QUALITY_SCORE_LOW", "INVENTED_DATA")) {
    return input.operation === "ai_scene_with_composite" || input.operation === "ai_device_composite"
      ? { action: "enlarge_capture", reason: `Legibilidade/hierarquia baixas na montagem — ampliando o trecho da tela real sobre a MESMA cena. ${reasons}`, estimatedCostUsd: 0 }
      : { action: "recompose_text", reason: `Legibilidade/hierarquia baixas na montagem — recompondo o texto sobre a MESMA imagem. ${reasons}`, estimatedCostUsd: 0 };
  }
  if (has(failures, "UI_ESSENTIAL_CUT")) {
    return { action: "enlarge_capture", reason: `Trecho essencial da tela partido no recorte — novo recorte da MESMA captura com o bloco inteiro. ${reasons}`, estimatedCostUsd: 0 };
  }
  if (has(failures, "UI_ILLEGIBLE")) {
    return { action: "enlarge_capture", reason: `Captura pequena demais — usando enquadramento maior/recorte da funcionalidade. ${reasons}`, estimatedCostUsd: 0 };
  }
  const sceneMismatch = has(failures, "BRAND_PALETTE_MISMATCH", "VISUAL_DIRECTION_MISMATCH");
  if (!sceneMismatch && has(failures, "REPETITION")) {
    return { action: "switch_archetype", reason: `Composição repetida — trocando o arquétipo. ${reasons}`, estimatedCostUsd: 0 };
  }
  if (!sceneMismatch && has(failures, "PRODUCT_CROPPED", "PRODUCT_FRAMING_UNVERIFIED", "PRODUCT_TOO_SMALL", "TEXT_OVER_PRODUCT", "TEXT_OVERFLOW", "TEXT_ILLEGIBLE", "MARGIN", "CAPTURE_TEXT_COVERED")) {
    return { action: "recompose_text", reason: `Ajuste de enquadramento/texto sem gerar nova imagem. ${reasons}`, estimatedCostUsd: 0 };
  }
  if (!sceneMismatch && has(failures, "LOGO")) {
    return { action: "replace_logo_variant", reason: `Logotipo inadequado — trocando a versão/tratamento. ${reasons}`, estimatedCostUsd: 0 };
  }
  if (usesAi) {
    if (input.spentUsd + input.aiAttemptCostUsd > input.budgetUsd) {
      return { action: "manual_review", reason: `Nova geração ultrapassaria o orçamento (US$ ${input.budgetUsd.toFixed(2)}). ${reasons}`, estimatedCostUsd: 0 };
    }
    return { action: "regenerate_scene_with_correction", reason: reasons, correction: failures.map((failure) => failure.message).join(" "), estimatedCostUsd: input.aiAttemptCostUsd };
  }
  return { action: "manual_review", reason: `Defeito sem correção automática segura. ${reasons}`, estimatedCostUsd: 0 };
}
