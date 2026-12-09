import type { CompositionOperation, CreativeSpec } from "./creative-spec.js";
import type { VarietyAssessment } from "./visual-variety.js";

/**
 * Quality Gate de fidelidade — compara briefing, referências e resultado final, por modo.
 *
 * Achado da auditoria (25/11/2026): a verificação do piloto media só contraste do texto, rosto
 * coberto e logo. Uma arte com cabides vazios (sem a camiseta anunciada) ou um monitor com painel
 * genérico passava, porque as cores e o tamanho estavam certos. Regra deste módulo: aprovação de
 * paleta/tamanho NUNCA compensa falha de fidelidade — qualquer falha reprova a peça, com motivo.
 *
 * As medições vêm da infraestrutura (`measure-fidelity.ts`: dHash e ΔE da região do produto,
 * proveniência da composição, vazio da tela, legibilidade) e, quando disponível, de uma revisão
 * visual por IA. Este módulo só decide — é puro e testável.
 */

export type GateCode =
  // produto físico
  | "PRODUCT_MISSING" | "PRODUCT_MISMATCH" | "PRINT_ALTERED" | "COLOR_MISMATCH" | "VARIANT_WRONG"
  | "REFERENCE_IGNORED" | "SITE_CAPTURE_AS_PRODUCT" | "PRODUCT_CROPPED" | "PRODUCT_TOO_SMALL" | "CUTOUT_ARTIFACT" | "FIDELITY_INCONCLUSIVE"
  // sangria de foto cujo produto não se separa da modelo/cena: a revisão visual decide (06/12/2026)
  | "PRODUCT_FRAMING_UNVERIFIED"
  // software
  | "UI_MISSING" | "SCREEN_EMPTY" | "UI_FICTIONAL" | "UI_ILLEGIBLE" | "UI_ESSENTIAL_CUT" | "FEATURE_MISMATCH"
  // tela real dentro de um aparelho da cena
  | "DEVICE_INTEGRATION" | "DEVICE_PERSPECTIVE" | "DEVICE_OCCLUSION"
  // revisão por critérios (agência): nota baixa em algum critério
  | "QUALITY_SCORE_LOW"
  // nota baixa SÓ em legibilidade/hierarquia/formato: defeito da MONTAGEM, não da cena — corrige sem gerar (06/12/2026)
  | "COMPOSITION_SCORE_LOW"
  // contrato de composição: elemento que o Diretor/texto exigiu (preço, nome) não foi desenhado (06/12/2026)
  | "REQUIRED_ELEMENT_MISSING"
  // cena desenhou dado (gráfico, número, preço) que parece informação real e não é (06/12/2026, PBC 8V3X)
  | "INVENTED_DATA"
  // captura real com áreas vazias/placeholder, carregamento ou conteúdo incompleto (06/12/2026, Vorix ZA9R)
  | "CAPTURE_INCOMPLETE"
  // todos
  | "TEXT_ILLEGIBLE" | "TEXT_OVERFLOW" | "TEXT_OVER_PRODUCT" | "MARGIN" | "LOGO" | "REPETITION" | "REFERENCE_MISSING" | "AI_REVIEW_REJECTED"
  | "BRAND_PALETTE_MISMATCH" | "VISUAL_DIRECTION_MISMATCH" | "SCENE_REVIEW_INCONCLUSIVE"
  // texto desenhado pelo gerador (09/12/2026): o OCR não confirmou a palavra (pendente da leitura visual — NÃO é erro de
  // grafia) × a leitura visual transcreveu outra coisa (erro real: grafia, palavra trocada, texto a mais)
  | "TEXT_UNCONFIRMED" | "TEXT_MISMATCH"
  // texto RELEVANTE de uma tela real coberto por outro elemento da peça (cursor, seta, ícone, anotação) — medido sobre o
  // recorte, a escala, a rotação e a perspectiva reais (08/12/2026, PBC-036: cursor sobre "Ver oferta no Mercado Livre")
  | "CAPTURE_TEXT_COVERED";

/**
 * Pendências que a REVISÃO VISUAL resolve (09/12/2026): não reprovam antes dela — a revisão roda e o Gate dá o veredito
 * definitivo com o resultado dela. Sem revisão (ou revisão inconclusiva), continuam reprovando.
 */
export const REVIEW_RESOLVABLE_CODES: readonly GateCode[] = ["SCENE_REVIEW_INCONCLUSIVE", "FIDELITY_INCONCLUSIVE", "TEXT_UNCONFIRMED"];

export type GateFinding = { code: GateCode; message: string };

export type ProductEvidence = {
  /** O produto entrou na arte como pixels da foto original (composição controlada). */
  composited: boolean;
  /** Distância dHash (0–64) entre o recorte do produto na arte e a foto original. */
  shapeDistance?: number;
  /** ΔE (CIE76) entre a cor dominante do produto na arte e a da foto original. */
  colorDeltaE?: number;
  /** Distância dHash (0–64) da região da estampa. */
  printDistance?: number;
  /** Fração da arte ocupada pelo produto. */
  coverage?: number;
  /** A caixa do produto encosta na borda da arte. Sem `framing` (arquétipos), vale como corte indevido. */
  touchesEdge?: boolean;
  /** Enquadramento medido (composição livre): ver ProductFramingEvidence. Com ele, tocar a borda não é defeito por si. */
  framing?: ProductFramingEvidence;
  /** Os demais produtos da composição (laterais de um leque, por exemplo), com o mesmo critério. */
  otherFramings?: Array<{ element: string; label?: string; framing: ProductFramingEvidence }>;
  /** Código/variante efetivamente usados vs. anunciados. */
  usedProductCode?: string;
  usedVariant?: string;
  /** A imagem usada como produto foi detectada como captura de tela/site. */
  sourceLooksLikeCapture?: boolean;
  /** Recorte usado na composição e sua qualidade (buracos, fragmentos, halo, bloco de fundo). */
  cutout?: { used: boolean; ok: boolean; reasons: string[] };
  /**
   * PEÇA COMPLETA (09/12/2026): o gerador recebeu as fotos oficiais como REFERÊNCIA e fotografou o produto de novo (não há
   * região de pixels para medir). `referenceIds` = as fotos efetivamente anexadas ao pedido. Referência enviada ≠
   * fidelidade comprovada: a fidelidade (estampa, cor, modelagem, acabamento) vem só da revisão visual contra a foto.
   */
  generatedFromReference?: boolean;
  referenceIds?: string[];
};

/**
 * Enquadramento do produto (06/12/2026): o ASSUNTO da foto (separado do fundo de estúdio) medido na arte — quanto
 * aparece, quanto a moldura cortou, quanto saiu por cada borda. `subjectCutInSource` = o assunto já encosta na borda da
 * própria foto (peça vestida, cena): a região do produto não é separável e a decisão fica com a revisão visual.
 */
export type ProductFramingEvidence = {
  bleeds: boolean; edges: Array<"top" | "right" | "bottom" | "left">; measured: boolean; subjectCutInSource: boolean;
  visibleShare?: number; lostToFrame?: number; lostByEdge?: { top: number; right: number; bottom: number; left: number };
};

const EDGE_NAMES = { top: "de cima", right: "direita", bottom: "de baixo", left: "esquerda" } as const;
/** Fato medido do enquadramento, em texto (vai ao registro e, quando falta decidir, à revisão visual). */
export function framingFact(label: string, framing: ProductFramingEvidence): string {
  const lost = framing.lostByEdge ? (Object.entries(framing.lostByEdge) as Array<[keyof typeof EDGE_NAMES, number]>).filter(([, share]) => share >= 0.005).map(([edge, share]) => `${Math.round(share * 100)}% pela borda ${EDGE_NAMES[edge]}`) : [];
  const parts = [
    framing.bleeds ? `sangra pela borda ${framing.edges.map((edge) => EDGE_NAMES[edge]).join(" e ")}` : "dentro do quadro",
    framing.visibleShare !== undefined ? `${Math.round(framing.visibleShare * 100)}% do assunto da foto aparece` : "assunto da foto não separável do fundo (sem medida)",
    ...(framing.lostToFrame ? [`${Math.round(framing.lostToFrame * 100)}% cortado pela moldura`] : []),
    ...(lost.length ? [`perde ${lost.join(", ")}`] : []),
    ...(framing.measured && framing.subjectCutInSource ? ["o assunto já chega cortado na foto (peça vestida/cena): a parte do produto não é separável da modelo"] : []),
  ];
  return `${label}: ${parts.join("; ")}`;
}

export type ScreenEvidence = {
  /** A captura real foi inserida por composição (prova de proveniência). */
  composited: boolean;
  captureId?: string;
  /** Desvio-padrão de luminância (0–1) dentro da tela. */
  luminanceStd?: number;
  /** Densidade de bordas (0–1) dentro da tela — interface tem muitas. */
  edgeDensity?: number;
  /** Escala da captura na arte (px da arte por px da captura). */
  legibilityScale?: number;
  /** Altura aproximada (px na arte) de uma linha de texto da interface. */
  renderedTextPx?: number;
  /**
   * TEXTO ESSENCIAL × DEMONSTRATIVO (09/12/2026, RA-NOVA-2026-040b): o trecho da tela que carrega a mensagem (declarado
   * pelo Diretor e localizado na captura, ou o bloco principal do recorte) medido NA ARTE — menor corpo das linhas
   * essenciais (altura lida no OCR × escala). Presente só quando o recorte foi planejado com o conteúdo lido.
   */
  essentialTextPx?: number;
  /** Todo o texto essencial ficou dentro do recorte, sem frase, bloco ou botão partido. */
  essentialComplete?: boolean;
  /** O que é essencial (para o relatório). */
  essential?: string[];
  /** Funcionalidade da captura usada vs. a do briefing. */
  captureFeature?: string;
  /** Tela real encaixada num aparelho da cena: medições do encaixe (device-screen.ts). */
  device?: { kind: string; fill: number; areaRatio: number; aspectError: number; perspective: number; convex: boolean; occludedRatio: number; residualKeyRatio: number };
  /** Qualidade da captura NA REGIÃO MOSTRADA (capture-quality.ts): fração ocupada por áreas vazias/placeholder. */
  emptyAreaRatio?: number;
  emptyAreaCount?: number;
};

export type TextEvidence = {
  contrast?: number; issues?: string[]; overflow?: boolean; marginOk?: boolean; coversProduct?: boolean;
  /** Texto relevante de captura real coberto por outro elemento (medição determinística do render/composição). */
  captureCovered?: string[];
  /** Palavras do texto aprovado que a leitura automática não confirmou (pendente da leitura visual; não é erro). */
  unconfirmed?: string[];
  /** Divergências REAIS confirmadas pela leitura visual (grafia, palavra trocada, texto não aprovado). */
  mismatch?: string[];
};

export type AiReviewEvidence = { verdict: "approve" | "reject" | "unavailable"; findings?: GateFinding[] };

export type GateEvidence = {
  operation: CompositionOperation;
  /** Contrato de composição: o que a tela precisa mostrar × o que o renderizador desenhou. */
  contract?: { required: string[]; rendered: string[] };
  transmittedReferenceIds: string[];
  product?: ProductEvidence;
  screen?: ScreenEvidence;
  text?: TextEvidence;
  logo?: { ok: boolean; warnings?: string[] };
  variety?: VarietyAssessment;
  aiReview?: AiReviewEvidence;
  scene?: { paletteIssue?: string; reviewRequired: boolean; review?: AiReviewEvidence };
};

export type GateResult = {
  approved: boolean;
  failures: GateFinding[];
  passes: string[];
  warnings: string[];
};

/** Limites — conservadores: na dúvida, reprova e corrige (composição controlada é barata). */
export const FIDELITY_LIMITS = {
  maxShapeDistance: 14,
  maxPrintDistance: 16,
  maxColorDeltaE: 18,
  minProductCoverage: 0.12,
  // Produto isolado na foto (recorte de estúdio, sem encostar na borda da foto): fração mínima dele na arte depois de
  // moldura e sangria. Abaixo disso o corte come o produto (sangria editorial típica perde só uma ponta).
  minVisibleProductShare: 0.9,
  minScreenLuminanceStd: 0.04,
  minScreenEdgeDensity: 0.035,
  // 06/12/2026 — calibrado na 1ª rodada real: captura sem foco numa janela de 920 px (texto ≈ 9,3 px, Rumo ao Altar M4H4)
  // tirou legibilidade 5/10 três vezes; janelas com foco (≈ 15,5 px, Vorix e PBC) foram aprovadas. Antes: 7 px.
  minRenderedTextPx: 12,
  // Placeholder/área vazia ocupando mais que isto da tela mostrada (Vorix ZA9R: cards com a miniatura vazia).
  maxCaptureEmptyArea: 0.12,
  minTextContrast: 4.5,
  // Aparelho da cena: a tela detectada precisa ser um quadrilátero cheio, visível, sem perspectiva extrema nem verde sobrando.
  minDeviceFill: 0.72,
  minDeviceArea: 0.035,
  maxDevicePerspective: 2.3,
  maxDeviceAspectError: 0.35,
  maxDeviceOcclusion: 0.3,
  maxDeviceResidualKey: 0.012,
} as const;

export function evaluateFidelityGate(spec: Pick<CreativeSpec, "mode" | "subject" | "requiredReferences" | "blockers">, evidence: GateEvidence): GateResult {
  const failures: GateFinding[] = [];
  const passes: string[] = [];
  const warnings: string[] = [];
  const fail = (code: GateCode, message: string) => failures.push({ code, message });

  for (const blocker of spec.blockers) fail("REFERENCE_MISSING", blocker.message);

  const required = spec.requiredReferences.map((reference) => reference.id);
  const primaryId = required[0];
  // Referência ENVIADA (o que foi de fato anexado ao gerador ou composto) — a fidelidade é outra pergunta, abaixo.
  const sent = new Set([...evidence.transmittedReferenceIds, ...(evidence.product?.referenceIds ?? [])]);
  if (primaryId && !sent.has(primaryId) && !(evidence.product?.composited || evidence.screen?.composited)) {
    fail("REFERENCE_IGNORED", "A referência principal selecionada não foi enviada ao gerador nem composta na arte.");
  } else if (primaryId) {
    passes.push(evidence.product?.generatedFromReference ? "Foto oficial do produto enviada ao gerador como referência (fidelidade decidida pela revisão visual)." : "Referência principal efetivamente usada (enviada ao gerador ou composta).");
  }

  if (spec.mode === "physical_product") {
    const product = evidence.product;
    if (!product) {
      fail("PRODUCT_MISSING", "Não há evidência do produto anunciado na arte.");
    } else {
      if (product.sourceLooksLikeCapture) fail("SITE_CAPTURE_AS_PRODUCT", "A imagem usada como produto é uma captura de site/catálogo, não a fotografia original.");
      const expected = spec.subject.kind === "product" ? spec.subject : undefined;
      if (expected?.productCode && product.usedProductCode && product.usedProductCode !== expected.productCode) fail("PRODUCT_MISMATCH", `Produto ${product.usedProductCode} usado no lugar de ${expected.productCode}.`);
      if (expected?.variant && product.usedVariant && product.usedVariant !== expected.variant) fail("VARIANT_WRONG", `Variante ${product.usedVariant} usada no lugar de ${expected.variant}.`);
      if (product.composited) {
        if (product.cutout?.used && !product.cutout.ok) {
          fail("CUTOUT_ARTIFACT", `Recorte do produto com artefato: ${product.cutout.reasons.join("; ") || "qualidade insuficiente"}.`);
        } else {
          passes.push(product.cutout?.used ? "Produto recortado da fotografia original sem artefatos (fidelidade por construção)." : "Produto com a fotografia original inteira, sem recorte (fidelidade por construção).");
        }
      } else {
        // Produto gerado pela IA: sem a revisão visual contra a foto original, a fidelidade não está
        // comprovada — inconclusivo reprova (o caminho seguro é recompor com a foto original).
        if (!evidence.aiReview || evidence.aiReview.verdict === "unavailable") {
          fail("FIDELITY_INCONCLUSIVE", product.generatedFromReference
            ? "Produto fotografado de novo pelo gerador a partir da foto oficial: referência enviada, fidelidade (estampa, cor, modelagem, acabamento) pendente da revisão visual."
            : "Produto gerado pela IA sem revisão visual contra a fotografia original — fidelidade não comprovada.");
        }
        // Com revisão visual (elemento por elemento) a forma e a estampa são julgadas por ela: as distâncias
        // de pixel variam de propósito com pose, corpo e enquadramento (achado de 25/11/2026: close-up com a
        // estampa idêntica reprovava por "forma"). Sem revisão, as distâncias decidem. A cor medida é sempre regra.
        const reviewed = evidence.aiReview?.verdict === "approve" || evidence.aiReview?.verdict === "reject";
        const shapeOrPrint = (code: GateCode, message: string) => (reviewed ? warnings.push(`${message} (pose/enquadramento — decidido pela revisão visual)`) : fail(code, message));
        if (product.shapeDistance === undefined || product.colorDeltaE === undefined) {
          // Peça completa: nova fotografia do produto, sem região de pixels comparável à foto de catálogo — a medição por
          // pixels não se aplica e a revisão visual (obrigatória, acima) é a única prova aceita. Nos demais caminhos, sem
          // medição continua reprovando.
          if (!product.generatedFromReference) fail("REFERENCE_IGNORED", "Sem medição de fidelidade para um produto gerado pela IA — não é possível comprovar que é o mesmo.");
        } else {
          if (product.shapeDistance > FIDELITY_LIMITS.maxShapeDistance) shapeOrPrint("PRODUCT_MISMATCH", `Forma do produto diferente da foto original (distância ${product.shapeDistance}/64)`);
          if (product.colorDeltaE > FIDELITY_LIMITS.maxColorDeltaE) fail("COLOR_MISMATCH", `Cor comercial diferente da foto original (ΔE ${product.colorDeltaE.toFixed(1)}).`);
          else passes.push(`Cor do tecido igual à da foto original (ΔE ${product.colorDeltaE.toFixed(1)}).`);
        }
        if (product.printDistance !== undefined && product.printDistance > FIDELITY_LIMITS.maxPrintDistance) shapeOrPrint("PRINT_ALTERED", `Estampa com distância de pixel ${product.printDistance}/64 da original`);
        if (evidence.aiReview?.verdict === "approve") passes.push("Revisão visual elemento por elemento: mesma peça, mesma cor e mesma estampa da foto original.");
      }
      if (product.coverage !== undefined && product.coverage < FIDELITY_LIMITS.minProductCoverage) fail("PRODUCT_TOO_SMALL", `O produto ocupa só ${(product.coverage * 100).toFixed(0)}% da arte — não é o protagonista.`);
      // ENQUADRAMENTO (06/12/2026): com a medida da composição livre, tocar a borda não é defeito por si — sangria e
      // recorte editorial são recursos do Diretor. Produto isolado na foto: decide a fração dele que aparece. Produto que
      // não se separa da modelo/cena: a revisão visual decide (sem ela, não aprova). Arquétipos: regra antiga.
      if (product.framing) {
        const all = [{ element: "produto em destaque", label: product.usedVariant ? `produto em destaque (${product.usedVariant})` : "produto em destaque", framing: product.framing }, ...(product.otherFramings ?? [])];
        const reviewApproved = evidence.scene?.reviewRequired === true && evidence.scene.review?.verdict === "approve";
        for (const item of all) {
          const f = item.framing;
          const label = item.label ?? item.element;
          const isolated = f.measured && !f.subjectCutInSource && f.visibleShare !== undefined;
          if (isolated) {
            if (f.visibleShare! < FIDELITY_LIMITS.minVisibleProductShare) fail("PRODUCT_CROPPED", `O produto foi cortado: ${framingFact(label, f)}.`);
            else if (f.bleeds || (f.lostToFrame ?? 0) > 0) passes.push(`Enquadramento intencional preserva o produto — ${framingFact(label, f)}.`);
          } else if (f.bleeds) {
            if (reviewApproved) passes.push(`Sangria confirmada pela revisão visual (região do produto não separável da modelo/cena) — ${framingFact(label, f)}.`);
            else fail("PRODUCT_FRAMING_UNVERIFIED", `Sangria a confirmar na revisão visual — ${framingFact(label, f)}.`);
          }
        }
      } else if (product.touchesEdge) fail("PRODUCT_CROPPED", "O produto foi cortado pela borda da arte.");
    }
  }

  if (spec.mode === "software") {
    const screen = evidence.screen;
    if (!screen) {
      fail("UI_MISSING", "A interface obrigatória não aparece na arte.");
    } else {
      if (!screen.composited) fail("UI_FICTIONAL", "A tela não veio de uma captura real — interface gerada pela IA não representa o produto.");
      else passes.push("Interface composta a partir da captura real.");
      if ((screen.luminanceStd ?? 1) < FIDELITY_LIMITS.minScreenLuminanceStd && (screen.edgeDensity ?? 1) < FIDELITY_LIMITS.minScreenEdgeDensity) fail("SCREEN_EMPTY", "A tela do dispositivo está praticamente vazia.");
      // LIMITE DE 12 px PRESERVADO para o que o leitor PRECISA ler: o texto essencial da tela (medido) e, sem essa medida, o
      // corpo nominal da interface inteira. Texto só DEMONSTRATIVO (o resto da página, que compõe a cena) abaixo de 12 px
      // não reprova quando o essencial passou — é texto incidental de imagem (WCAG 1.4.3, exceção "incidental"), como em
      // qualquer anúncio com um aparelho na cena; fica como aviso. Essencial cortado ou ausente do recorte = reprovação.
      const essentialMeasured = screen.essentialTextPx !== undefined;
      const minText = FIDELITY_LIMITS.minRenderedTextPx;
      if (essentialMeasured && screen.essentialComplete === false) fail("UI_ESSENTIAL_CUT", `O trecho essencial da tela não ficou inteiro no recorte${screen.essential?.length ? ` (${screen.essential.slice(0, 3).map((item) => `"${item}"`).join(", ")})` : ""}.`);
      if (essentialMeasured && screen.essentialTextPx! < minText) fail("UI_ILLEGIBLE", `O texto essencial da tela ficou pequeno demais para ler (≈ ${screen.essentialTextPx!.toFixed(1)} px; mínimo ${minText}).`);
      else if (!essentialMeasured && screen.renderedTextPx !== undefined && screen.renderedTextPx < minText) fail("UI_ILLEGIBLE", `A captura ficou pequena demais para ler (texto ≈ ${screen.renderedTextPx.toFixed(1)} px).`);
      else if (essentialMeasured && screen.renderedTextPx !== undefined && screen.renderedTextPx < minText) warnings.push(`Texto demonstrativo da tela abaixo de ${minText} px (≈ ${screen.renderedTextPx.toFixed(1)} px); o essencial está legível (≈ ${screen.essentialTextPx!.toFixed(1)} px) e inteiro.`);
      else if (essentialMeasured) passes.push(`Texto essencial da tela legível (≈ ${screen.essentialTextPx!.toFixed(1)} px) e inteiro no recorte.`);
      const device = screen.device;
      if (device) {
        const L = FIDELITY_LIMITS;
        if (!device.convex || device.fill < L.minDeviceFill) fail("DEVICE_INTEGRATION", `A tela real não encaixou como um quadrilátero cheio no aparelho (preenchimento ${(device.fill * 100).toFixed(0)}%).`);
        if (device.residualKeyRatio > L.maxDeviceResidualKey) fail("DEVICE_INTEGRATION", `Sobrou verde da tela fora da captura (${(device.residualKeyRatio * 100).toFixed(1)}% da tela) — encaixe desalinhado.`);
        if (device.areaRatio < L.minDeviceArea) fail("UI_ILLEGIBLE", `O aparelho ocupa pouco do quadro (${(device.areaRatio * 100).toFixed(1)}%) para a tela ser lida.`);
        if (device.perspective > L.maxDevicePerspective || device.aspectError > L.maxDeviceAspectError) fail("DEVICE_PERSPECTIVE", `Perspectiva do aparelho forte demais para a tela ser lida sem distorção (lados ${device.perspective.toFixed(2)}×, proporção ${(device.aspectError * 100).toFixed(0)}% fora).`);
        if (device.occludedRatio > L.maxDeviceOcclusion) fail("DEVICE_OCCLUSION", `Algo cobre ${(device.occludedRatio * 100).toFixed(0)}% da tela do aparelho.`);
        if (!failures.some((item) => item.code.startsWith("DEVICE"))) passes.push(`Tela real encaixada no ${device.kind} (perspectiva ${device.perspective.toFixed(2)}×, preenchimento ${(device.fill * 100).toFixed(0)}%).`);
      }
      if ((screen.emptyAreaRatio ?? 0) > FIDELITY_LIMITS.maxCaptureEmptyArea) fail("CAPTURE_INCOMPLETE", `A captura mostrada tem ${screen.emptyAreaCount ?? "várias"} área(s) vazia(s)/placeholder ocupando ${((screen.emptyAreaRatio ?? 0) * 100).toFixed(0)}% da tela — parece interface incompleta.`);
      const expectedFeature = spec.subject.kind === "feature" ? spec.subject.key : undefined;
      if (expectedFeature && screen.captureFeature && screen.captureFeature !== expectedFeature) fail("FEATURE_MISMATCH", `A tela mostra "${screen.captureFeature}", mas a peça divulga "${expectedFeature}".`);
    }
  }

  if (evidence.scene?.paletteIssue) fail("BRAND_PALETTE_MISMATCH", evidence.scene.paletteIssue);
  if (evidence.scene?.reviewRequired) {
    const review = evidence.scene.review;
    if (review?.verdict === "approve") {
      // 06/12/2026: o rótulo antigo dizia "conforme a direção visual da pauta" — a revisão julga o CONTRATO (conceito do
      // Diretor, pauta, marca), não confere a sugestão visual do Bolsão. O registro diz o que foi de fato conferido.
      passes.push("Cena aprovada na revisão por critérios contra o contrato da peça (conceito do Diretor, pauta e marca).");
    } else if (review?.verdict === "reject") {
      for (const finding of review.findings ?? [{ code: "VISUAL_DIRECTION_MISMATCH" as const, message: "A cena foi reprovada na revisão visual." }]) fail(finding.code, finding.message);
    } else {
      fail("SCENE_REVIEW_INCONCLUSIVE", "A aderência da cena à paleta e à direção visual precisa de revisão.");
    }
  }

  if (evidence.contract?.required.length) {
    const rendered = new Set(evidence.contract.rendered);
    const missing = evidence.contract.required.filter((element) => !rendered.has(element));
    if (missing.length) fail("REQUIRED_ELEMENT_MISSING", `Elemento obrigatório não desenhado: ${missing.join(", ")} (o texto/Diretor promete e a arte não mostra).`);
    else passes.push(`Contrato de composição cumprido: ${evidence.contract.required.join(", ")} desenhados.`);
  }

  const text = evidence.text;
  if (text) {
    if (text.overflow) fail("TEXT_OVERFLOW", "O texto não coube na área segura.");
    if (text.contrast !== undefined && text.contrast < FIDELITY_LIMITS.minTextContrast) fail("TEXT_ILLEGIBLE", `Contraste do texto ${text.contrast.toFixed(2)}:1 (mínimo 4,5:1).`);
    if (text.coversProduct) fail("TEXT_OVER_PRODUCT", "O texto cobre o produto.");
    if (text.marginOk === false) fail("MARGIN", "Texto ou logo fora das margens seguras.");
    for (const issue of text.issues ?? []) fail("TEXT_ILLEGIBLE", issue);
    for (const item of text.captureCovered ?? []) fail("CAPTURE_TEXT_COVERED", item);
    for (const item of text.mismatch ?? []) fail("TEXT_MISMATCH", item);
    if (text.unconfirmed?.length) fail("TEXT_UNCONFIRMED", `Texto não confirmado pela leitura automática (pendente da leitura visual, não é erro de grafia): ${text.unconfirmed.slice(0, 8).join(", ")}.`);
    if (!failures.some((item) => item.code.startsWith("TEXT") || item.code === "MARGIN")) passes.push("Texto legível, dentro das margens e fora do produto.");
  }
  if (evidence.logo) {
    if (!evidence.logo.ok) fail("LOGO", "Logotipo oficial ausente ou ilegível.");
    warnings.push(...(evidence.logo.warnings ?? []));
  }
  if (evidence.variety && !evidence.variety.ok) {
    for (const finding of evidence.variety.findings) fail("REPETITION", finding.message);
  } else if (evidence.variety) {
    passes.push(`Diferente das ${evidence.variety.compared} peças recentes${evidence.variety.nearestDistance !== null ? ` (distância mínima ${evidence.variety.nearestDistance}/64)` : ""}.`);
  }
  if (evidence.aiReview?.verdict === "reject") {
    for (const finding of evidence.aiReview.findings ?? [{ code: "AI_REVIEW_REJECTED" as const, message: "Revisão visual por IA reprovou a peça." }]) fail(finding.code, finding.message);
  } else if (evidence.aiReview?.verdict === "unavailable" && evidence.operation !== "deterministic_composite" && evidence.operation !== "ai_scene_with_composite") {
    warnings.push("Revisão visual por IA indisponível — a fidelidade foi decidida só pelas medições determinísticas.");
  }

  return { approved: failures.length === 0, failures, passes, warnings };
}
