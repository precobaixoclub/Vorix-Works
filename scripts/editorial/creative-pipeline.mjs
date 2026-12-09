// Orquestração de UMA tela da peça: arquétipo planejado → composição/IA → renderização → Quality Gate
// de fidelidade → revisão direcionada pelo motivo da reprovação, com limite de tentativas e de custo.
//
// JavaScript puro, sem acesso ao banco nem ao dist/: usado pelo agendador (no host, que chama o
// renderizador dentro do container) e pelo comparativo local (que chama o renderizador direto).
// Tudo que decide (plano, gate, revisão) vem pronto do núcleo do motor criativo.

/** Ações de revisão que repetem a mesma abordagem (corrigir a cena, recompor o texto, ampliar a captura, trocar a logo). */
const REPEATING_ACTIONS = new Set(["regenerate_scene_with_correction", "recompose_text", "enlarge_capture", "replace_logo_variant"]);
const AI_OPERATIONS = new Set(["ai_edit_with_reference", "ai_generation", "ai_scene_with_composite", "ai_device_composite"]);

/**
 * PREFLIGHT (05/12/2026). No carrossel de software a arte final é decidida quase toda pela ESTRUTURA — janela com a
 * captura real numa posição fixa, texto, véu, logo —; a cena gerada pela IA ocupa só a faixa do meio. Por isso o
 * Quality Gate reprovava por repetição, DEPOIS de gerar, cenas que já nasciam condenadas (Rumo ao Altar CG6B: 7 imagens
 * geradas, 1 aproveitada). Antes de pedir a cena, o renderizador monta a mesma tela com uma cena NEUTRA (custo zero, sem
 * IA) e o mesmo Quality Gate confere só o que não depende da cena: repetição, tela ilegível, tela errada, margem e texto.
 * Previsto o problema, a tela muda de composição ANTES de gastar a geração. Desligável: VORIX_PREFLIGHT=off.
 */
export const PREFLIGHT_SCENE = "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAKCAIAAAAGpYjXAAAAD0lEQVR4nGMowwEYhrsEAAhEbqGRpbYlAAAAAElFTkSuQmCC";
import { contractViolations } from "./creative-contract.mjs";
import { MIN_INTERFACE_WORDS } from "./ocr-check.mjs";

export const PREFLIGHT_CODES = new Set(["CAPTURE_NO_INTERFACE", "REPETITION", "UI_ILLEGIBLE", "UI_ESSENTIAL_CUT", "FEATURE_MISMATCH", "MARGIN", "TEXT_OVERFLOW", "SCREEN_EMPTY", "UI_MISSING", "REFERENCE_MISSING", "CAPTURE_INCOMPLETE", "REQUIRED_ELEMENT_MISSING"]);

/** Medidas da prova (06/12/2026: a prova passava calada e o registro dizia "0 conferidas"). */
export function preflightMeasures(probe) {
  const screen = probe?.evidence?.screen;
  const rect = probe?.evidence?.screenRect;
  return {
    ...(Number.isFinite(screen?.renderedTextPx) ? { textPx: Math.round(screen.renderedTextPx * 10) / 10 } : {}),
    ...(Number.isFinite(screen?.emptyAreaRatio) ? { emptyArea: screen.emptyAreaRatio } : {}),
    ...(rect ? { screenArea: Math.round(((rect.w * rect.h) / (1080 * 1350)) * 100) / 100 } : {}),
    ...(screen?.sourceRegion ? { crop: `${screen.sourceRegion.w}x${screen.sourceRegion.h}@${screen.sourceRegion.x},${screen.sourceRegion.y}` } : {}),
  };
}
/**
 * Variedade visual (REPETITION) é ALERTA: com a cena neutra a estrutura parece repetida, mas a cena real pode resolver.
 * Os demais códigos são BLOQUEIOS OBJETIVOS (qualidade, fidelidade, requisito obrigatório): sem alternativa, não gera.
 */
export const PREFLIGHT_VARIETY_CODES = new Set(["REPETITION"]);

/** Uma renderização de prova da tela com cena neutra: { blocked, codes, reason, nearestDistance }. Falha do render = inconclusivo (segue). */
export async function preflightProbe({ request, spec, transmitted, assets, render, textSide, captureRegion }) {
  const built = compositionRequest(spec, spec.composition.fallback ?? "device_laptop", transmitted, assets);
  const composition = built?.capture && captureRegion ? { ...built, capture: { ...built.capture, region: captureRegion } } : built;
  if (!composition) return { blocked: false, inconclusive: true };
  try {
    const probe = await render({ ...request, base: PREFLIGHT_SCENE, protectedAreas: [], composition: { ...composition, scene: PREFLIGHT_SCENE, ...(textSide ? { textSide } : {}) } });
    const failures = (probe.gate?.failures ?? []).filter((failure) => PREFLIGHT_CODES.has(failure.code));
    return { blocked: failures.length > 0, codes: [...new Set(failures.map((failure) => failure.code))], reason: failures.map((failure) => failure.message).join(" | ").slice(0, 300), nearestDistance: probe.evidence?.variety?.nearestDistance ?? null, measures: preflightMeasures(probe),
      ...(probe.evidence?.screen?.sourceRegion ? { sourceRegion: probe.evidence.screen.sourceRegion, captureId: composition.capture?.id } : {}) };
  } catch (error) {
    return { blocked: false, inconclusive: true, reason: String(error?.message ?? error).slice(0, 200) };
  }
}

/** Monta a composição controlada a partir do arquétipo e dos arquivos originais do plano. */
export function compositionRequest(spec, archetype, transmitted, assets, deviceChoice) {
  if (spec.mode === "physical_product") {
    const products = transmitted.filter((item) => item.role === "product_photo" || item.role === "product_variant")
      .map((item) => ({ id: item.id, data: assets[item.id]?.data, productCode: item.productCode, variantLabel: item.variantLabel }))
      .filter((item) => item.data);
    if (!products.length) return undefined;
    return { mode: spec.mode, archetype, products };
  }
  if (spec.mode === "software") {
    const captures = transmitted.filter((item) => item.role === "software_capture");
    const wantsMobile = archetype === "phone_conversation";
    // Aparelho na cena: a tela que o Diretor escolheu (quando veio); senão a do plano.
    const chosen = archetype === "device_scene" && deviceChoice?.captureId ? captures.find((item) => item.id === deviceChoice.captureId) : undefined;
    const capture = chosen ?? captures.find((item) => (assets[item.id]?.form === "mobile") === wantsMobile) ?? captures[0];
    const asset = capture && assets[capture.id];
    if (!asset) return undefined;
    return { mode: spec.mode, archetype, capture: { id: capture.id, data: asset.data, devicePixelRatio: asset.devicePixelRatio, focus: asset.focus, feature: asset.feature, form: asset.form } };
  }
  return { mode: spec.mode, archetype };
}

const operationOf = (archetypeId, archetypes) => archetypes[archetypeId]?.operation ?? "deterministic_composite";

/** Posição do texto que repetiu ("Mesma composição (concept_scene, texto top) em 2 das 3…"), se foi só isso que reprovou. */
function repeatedLayout(gate) {
  const failures = gate?.failures ?? [];
  if (!failures.length || failures.some((failure) => failure.code !== "REPETITION")) return undefined;
  const messages = failures.map((failure) => failure.message ?? "").join(" ");
  if (/Quase idêntica|praticamente igual/.test(messages)) return undefined;
  return messages.match(/Mesma composição \([^,]+, texto (top|left|bottom)\)/)?.[1];
}

/**
 * Produz uma tela aprovada ou devolve o motivo para revisão manual. `render(request)` executa o
 * renderizador; `generateAi({ spec, instruction, transmitted, correction })` gera a base pela IA
 * (ou `undefined` quando a IA não está disponível/autorizada).
 *
 * `reuse` (refação direcionada): base aprovada da versão anterior desta tela ({ archetype, base, layout,
 * logoPlacement, protectedAreas, aiReview?, sceneReview? }). Enquanto o arquétipo for o mesmo e nenhuma
 * correção de imagem for pedida, a tela é recomposta sobre ela — sem gerar imagem nova (o cliente não
 * criticou esta imagem). A revisão da cena aprovada antes vale para a mesma base.
 */
/** Texto de apoio que só repete a chamada ("Confira no link da bio." + CTA igual) sai: a arte mostrava a frase duas vezes. */
export function withoutRepeatedCta(screen) {
  const norm = (value) => String(value ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (!screen?.body || !screen?.cta) return screen;
  const body = norm(screen.body), cta = norm(screen.cta);
  return body && cta && (body === cta || body.endsWith(cta) && body.length - cta.length < 4) ? { ...screen, body: undefined } : screen;
}

/**
 * 07/12/2026 — contrato e correção por causa raiz:
 * - `contract` (creative-contract.mjs): obrigatórios conferidos POR CÓDIGO depois de cada renderização, antes de pagar a
 *   revisão de IA; violação vai para a etapa responsável (trecho da tela real → corrige o recorte sobre a MESMA cena);
 * - `inspectCapture(captureId, region)` → { count, words }: palavras legíveis (OCR local) no trecho da captura mostrado;
 * - a revisão da cena (formato por critérios) diz a ETAPA responsável por cada defeito; aqui ela vira ação:
 *   conceito → devolve ao chamador (reformulação explícita do Diretor); texto → devolve (Diretor reescreve só o texto,
 *   mesma imagem); ativo real / layout / tipografia / logo → correção local sobre a mesma base; fotografia → nova cena
 *   com a correção específica — modelo mais forte só se o MESMO defeito fotográfico voltar depois de uma correção;
 * - `onRender(info)`: auditoria (cada composição, inclusive reprovada).
 */
export async function produceScreen({ planned, brand, assets, history, render, generateAi, reviewScene, archetypes, maxAttempts = 3, budgetUsd = 0, aiAttemptCostUsd = 0, seriesKey, reuse, preflight = false, initialStrongVeil = false, initialCorrection, contract, inspectCapture, onRender }) {
  const preflightChecked = new Set();
  const preflightLog = { checked: 0, avoided: 0 };
  const { spec, transmitted } = planned;
  const screen = withoutRepeatedCta(planned.screen);
  const fashionCampaign = spec.presentation === "fashion_campaign";
  const attempts = [];
  const tried = new Set();
  let archetype = spec.composition.archetype;
  // Correção vinda da revisão da arte final (informação falsa): a 1ª geração já leva a instrução.
  let correction = initialCorrection;
  let spentUsd = 0;
  let logoConfig = brand.logoConfig;
  let layoutRetried = false;
  // Mesma reprovação (mesmos códigos do Quality Gate) depois da MESMA correção: a tentativa seguinte seria igual — para.
  let lastFailureSignature;
  let deviceRetried = false;
  // Tela de site na variante ESPELHADA (tela no alto, texto embaixo) depois de reprovar só por repetir "texto no topo".
  let textSide;
  let generation;
  // Recomposição de texto (contraste/margem): a MESMA base volta ao renderizador com véu reforçado — sem gerar outra imagem.
  let keepBase;
  let strongVeil = initialStrongVeil === true;
  // CORREÇÃO LOCAL DA MONTAGEM (06/12/2026): defeito só da montagem da tela real (trecho com área vazia, tela pequena
  // demais) é corrigido no renderizador sobre a MESMA cena — outro trecho/zoom da captura —, sem nova geração.
  let captureAvoid = [];
  // Região da tela escolhida pelo Diretor (janela): vale desde a 1ª tentativa.
  let captureRegion = planned.captureRegion;
  const localFixes = [];
  // Causa de cada geração de imagem (auditoria de consumo): primeira, correção pedida, formato, aparelho, etc.
  let generationCause = initialCorrection ? "revisão final: informação falsa" : "primeira geração";
  // Modelo mais forte só com diagnóstico: o mesmo defeito fotográfico voltou depois de uma correção com o modelo atual.
  let escalate = false;
  let lastPhotoProblem;
  let localRounds = 0;
  const captureIdOf = (request) => request.composition?.capture?.id;
  const inspect = async (request, region) => (inspectCapture && region && captureIdOf(request) ? inspectCapture(captureIdOf(request), region).catch(() => undefined) : undefined);
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    tried.add(archetype);
    const operation = operationOf(archetype, archetypes);
    const fidelity = {
      spec: { mode: spec.mode, subject: spec.subject, requiredReferences: spec.requiredReferences, blockers: spec.blockers },
      operation, archetype, transmittedReferenceIds: transmitted.map((item) => item.id), ...(seriesKey ? { seriesKey } : {}),
      revisionContext: { attempt, maxAttempts, spentUsd, budgetUsd, aiAttemptCostUsd },
    };
    const request = { ...brand, logoConfig, ...screen, presentation: spec.presentation, fidelity, history, ...(strongVeil ? { strongVeil: true } : {}) };
    generation = undefined;
    if (AI_OPERATIONS.has(operation)) {
      const kept = keepBase && keepBase.archetype === archetype ? keepBase : undefined;
      keepBase = undefined;
      const reusing = Boolean(reuse?.base) && reuse.archetype === archetype && !correction;
      // PREFLIGHT: cena de software (a tela real entra por composição) conferida com cena neutra antes de gerar.
      const probeKey = `${archetype}|${textSide ?? ""}`;
      if (preflight && !kept && !reusing && generateAi && spec.mode === "software" && operation === "ai_scene_with_composite" && !preflightChecked.has(probeKey)) {
        preflightChecked.add(probeKey);
        preflightLog.checked += 1;
        const probe = await preflightProbe({ request, spec, transmitted, assets, render, textSide, captureRegion });
        const objective = (probe.codes ?? []).filter((code) => !PREFLIGHT_VARIETY_CODES.has(code));
        const next = probe.blocked ? spec.composition.alternatives.find((id) => !tried.has(id)) : undefined;
        if (next) {
          preflightLog.avoided += 1;
          attempts.push({ attempt, archetype, operation, outcome: "preflight", codes: probe.codes, reason: `Preflight (sem gerar): ${probe.reason}` });
          attempt -= 1;
          archetype = next;
          continue;
        }
        if (probe.blocked && objective.length) {
          // BLOQUEIO OBJETIVO sem alternativa (05/12/2026): tela ilegível, tela errada, margem, texto estourado, captura
          // ausente — a geração sairia condenada. Não gasta: devolve ao chamador, que leva a estratégia de volta ao Diretor.
          preflightLog.blocked = (preflightLog.blocked ?? 0) + 1;
          attempts.push({ attempt, archetype, operation, outcome: "preflight_blocked", codes: probe.codes, reason: `Preflight bloqueou sem gerar: ${probe.reason}` });
          return { ok: false, preflightBlocked: true, codes: objective, attempts, preflight: preflightLog, reason: `Preflight: ${objective.join(", ")} sem composição alternativa — ${probe.reason}`.slice(0, 400) };
        }
        // TRECHO SEM INTERFACE (OCR no recorte que a peça vai mostrar): corrige o recorte ANTES de gerar. 1º: o recorte
        // automático (o renderizador escolhe o trecho mais legível); sem interface nem assim → bloqueio objetivo.
        if (!probe.blocked && probe.sourceRegion) {
          let ui = await inspect({ composition: { capture: { id: probe.captureId } } }, probe.sourceRegion);
          if (ui && ui.count < MIN_INTERFACE_WORDS && captureRegion) {
            const before = ui.count;
            captureRegion = undefined;
            const again = await preflightProbe({ request, spec, transmitted, assets, render, textSide });
            ui = again.sourceRegion ? await inspect({ composition: { capture: { id: again.captureId } } }, again.sourceRegion) : ui;
            localFixes.push({ code: "CAPTURE_NO_INTERFACE", fix: `recorte escolhido sem interface (${before} palavra(s)) → recorte legível automático (${ui?.count ?? "?"})`, keptScene: true });
            attempts.push({ attempt, archetype, operation, outcome: "local_fix", reason: `Correção local antes de gerar: o trecho escolhido da tela real não tinha interface (${before} palavra(s) lida(s)); usado o recorte legível automático (${ui?.count ?? "?"} palavra(s): ${(ui?.words ?? []).slice(0, 6).join(", ")}).` });
            Object.assign(probe, again);
          }
          if (ui && ui.count < MIN_INTERFACE_WORDS) {
            preflightLog.blocked = (preflightLog.blocked ?? 0) + 1;
            attempts.push({ attempt, archetype, operation, outcome: "preflight_blocked", codes: ["CAPTURE_NO_INTERFACE"], reason: `Preflight bloqueou sem gerar: o trecho da tela real não mostra interface (${ui.count} palavra(s)).` });
            return { ok: false, preflightBlocked: true, codes: ["CAPTURE_NO_INTERFACE"], attempts, preflight: preflightLog, localFixes, reason: `Preflight: CAPTURE_NO_INTERFACE — nenhum trecho desta captura mostra interface legível (${ui.count} palavra(s)).` };
          }
          if (ui) probe.measures = { ...(probe.measures ?? {}), interfaceWords: ui.count };
        }
        const measured = Object.entries(probe.measures ?? {}).map(([key, value]) => `${key} ${value}`).join(" · ");
        if (!probe.blocked) {
          preflightLog.passed = (preflightLog.passed ?? 0) + 1;
          attempts.push({ attempt, archetype, operation, outcome: probe.inconclusive ? "preflight_inconclusive" : "preflight_pass", measures: probe.measures, reason: probe.inconclusive ? `Preflight inconclusivo (segue): ${probe.reason ?? ""}` : `Preflight aprovado antes de gerar: ${measured || "sem medidas"}` });
        }
        if (probe.blocked) {
          // ALERTA DE VARIEDADE (só repetição de estrutura com cena neutra): a cena real muda a peça — gera, registrando o alerta.
          preflightLog.warnings = (preflightLog.warnings ?? 0) + 1;
          attempts.push({ attempt, archetype, operation, outcome: "preflight_warning", codes: probe.codes, reason: `Preflight (alerta de variedade, gera): ${probe.reason}` });
        }
      }
      const generated = kept
        ? { base: kept.base, layout: kept.layout, logoPlacement: kept.logoPlacement, protectedAreas: kept.protectedAreas ?? [], costUsd: 0, reused: kept.reused === true, ...(kept.aiReview ? { aiReview: kept.aiReview } : {}) }
        : reusing
        ? { base: reuse.base, layout: reuse.layout, logoPlacement: reuse.logoPlacement, protectedAreas: reuse.protectedAreas ?? [], costUsd: 0, reused: true, ...(reuse.aiReview ? { aiReview: reuse.aiReview } : {}) }
        : generateAi ? await generateAi({ spec, archetype, instruction: planned.instruction, transmitted, correction, cause: generationCause, escalate }) : undefined;
      if (!generated) {
        // IA indisponível/sem orçamento: cai na composição controlada equivalente.
        archetype = spec.composition.fallback ?? Object.keys(archetypes).find((id) => archetypes[id].mode === spec.mode && archetypes[id].operation === "deterministic_composite" && !tried.has(id));
        attempts.push({ attempt, archetype: [...tried].at(-1), outcome: "skipped", reason: "IA indisponível ou sem orçamento autorizado — usando composição controlada." });
        attempt -= 1;
        if (!archetype || tried.has(archetype)) break;
        continue;
      }
      spentUsd += generated.costUsd ?? 0;
      generation = { archetype, operation, base: generated.base, layout: generated.layout, logoPlacement: generated.logoPlacement, protectedAreas: generated.protectedAreas ?? [], reused: generated.reused === true, ...(generated.aiReview ? { aiReview: generated.aiReview } : {}) };
      Object.assign(request, { base: generated.base, layout: generated.layout, logoPlacement: generated.logoPlacement, protectedAreas: generated.protectedAreas });
      const primary = transmitted.find((item) => item.role === "product_photo");
      if (spec.mode === "physical_product" && primary && assets[primary.id]) fidelity.reference = assets[primary.id].data;
      if (generated.aiReview) fidelity.aiReview = generated.aiReview;
      if (spec.mode === "software" && operation === "ai_device_composite") {
        // A IA fez a cena COM o aparelho (tela verde): a captura real entra na tela dele, em perspectiva.
        const device = planned.deviceChoice ?? {};
        request.composition = { ...compositionRequest(spec, "device_scene", transmitted, assets, device), scene: generated.base, layout: generated.layout,
          device: { kind: device.kind ?? "laptop", ...(device.region ? { region: device.region } : {}) } };
      } else if (spec.mode === "software") {
        // A IA fez só o cenário: a tela real entra por composição sobre ele.
        request.composition = { ...compositionRequest(spec, spec.composition.fallback ?? "device_laptop", transmitted, assets), scene: generated.base };
      }
    } else {
      const composition = compositionRequest(spec, archetype, transmitted, assets);
      if (!composition) {
        attempts.push({ attempt, archetype, outcome: "failed", reason: "Arquivo original da referência indisponível para compor." });
        return { ok: false, attempts, reason: "Arquivo original da referência indisponível." };
      }
      request.composition = composition;
    }
    if (textSide && spec.mode === "software" && request.composition && request.composition.archetype !== "device_scene") request.composition = { ...request.composition, textSide };
    if (request.composition?.capture && (captureAvoid.length || captureRegion)) {
      request.composition = { ...request.composition, capture: { ...request.composition.capture, ...(captureAvoid.length ? { avoid: captureAvoid } : {}), ...(captureRegion ? { region: captureRegion } : {}) } };
    }
    let result;
    try {
      result = await render(request);
      onRender?.({ attempt, archetype, stage: "render", image: result.image, preview: result.preview, gate: result.gate, generation });
      // CONTRATO (por código, antes de pagar a revisão de IA): obrigatório ausente ou tela real sem interface.
      if (contract && result.gate) {
        const ui = result.evidence?.screen?.composited ? await inspect(request, result.evidence.screen.sourceRegion) : undefined;
        const violations = contractViolations(contract, { evidence: result.evidence, interface: ui, mode: spec.mode });
        if (ui) result.evidence.screen.interface = ui;
        if (violations.length) {
          attempts.push({ attempt, archetype, operation, outcome: "contract_violation", codes: violations.map((item) => item.code), reason: violations.map((item) => item.message).join(" | ").slice(0, 400) });
          const capture = violations.find((item) => item.stage === "ativo_real" && item.code === "CAPTURE_NO_INTERFACE");
          if (capture && localRounds < 2 && result.evidence?.screen?.sourceRegion) {
            // Trecho sem interface: outro trecho da MESMA captura sobre a MESMA cena (recorte automático; depois, evita este).
            localRounds += 1;
            if (captureRegion) captureRegion = undefined; else captureAvoid = [...captureAvoid, result.evidence.screen.sourceRegion];
            if (generation) keepBase = generation;
            localFixes.push({ code: "CAPTURE_NO_INTERFACE", fix: "outro trecho da tela real (com interface)", keptScene: Boolean(generation) });
            attempts.push({ attempt, archetype, operation, outcome: "local_fix", reason: "Correção local (sem gerar): trecho da tela real sem interface → outro trecho da mesma captura." });
            continue;
          }
          // Obrigatório que esta composição não tem como mostrar: a estratégia volta ao Diretor (reformulação explícita).
          return { ok: false, needsDirector: "concept", attempts, localFixes, generation, contractViolations: violations, ...(result.preview ? { preview: result.preview } : {}), reason: `Contrato: ${violations.map((item) => item.message).join(" | ")}`.slice(0, 500) };
        }
      }
      const generatedScene = AI_OPERATIONS.has(operation);
      // Revisão da cena só quando a IA gerou a cena: a composição tipográfica não tem foto para "conferir com a
      // direção visual" (26/11/2026: frase tipográfica reprovada por "faltar a fotografia de home office").
      // Software com cena criada pela IA também passa pela revisão da cena (paleta + direção), como a conceitual.
      const needsSceneReview = ((spec.mode === "conceptual" || spec.mode === "software") && generatedScene && (spec.visualDirection || spec.brandIdentity?.colors?.length || spec.brandIdentity?.notes?.trim()))
        || (fashionCampaign && spec.mode === "physical_product" && generatedScene && spec.visualDirection);
      if (needsSceneReview && result.gate?.approved === true) {
        // Mesma base já aprovada na revisão da cena (só o texto mudou): não gasta outra revisão.
        const sceneReview = generation?.reused && reuse?.sceneReview?.verdict === "approve" ? reuse.sceneReview : await reviewScene?.({ spec, instruction: planned.instruction, image: result.image, preview: result.preview, capturePreview: result.capturePreview });
        if (generation && sceneReview) generation.sceneReview = sceneReview;
        const verified = await render({ ...request, fidelity: { ...fidelity, sceneReviewRequired: true, sceneReview } });
        if (!result.gate.imageSha256 || verified.gate?.imageSha256 !== result.gate.imageSha256) {
          return { ok: false, attempts, reason: "A arte mudou durante a revisão visual da cena." };
        }
        result = verified;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      attempts.push({ attempt, archetype, outcome: "failed", reason: message });
      if (!/QUALITY_/.test(message)) throw error;
      // Contraste do texto abaixo de 4,5:1 na composição: a mesma arte, com véu reforçado atrás do texto.
      if (/QUALITY_CONTRAST/.test(message) && !strongVeil) {
        strongVeil = true;
        if (generation) keepBase = generation;
        continue;
      }
      // Aparelho sem tela verde utilizável: UMA nova geração com a correção; depois, outra composição (janela com a tela real).
      if (/QUALITY_DEVICE/.test(message) && operation === "ai_device_composite" && !deviceRetried) {
        deviceRetried = true;
        generationCause = "aparelho sem tela verde utilizável";
        correction = `A tentativa anterior falhou: ${message.replace(/^.*QUALITY_DEVICE:\s*/, "")} Desenhe o aparelho com a TELA INTEIRA em verde chroma puro (#00FF00) liso, retangular, totalmente visível, ocupando de 30% a 50% do quadro, ângulo suave e nada na frente.`;
        continue;
      }
      // Imagem gerada fora do formato: gera de novo pedindo o retrato, sem trocar a composição.
      if (/QUALITY_ASPECT/.test(message) && AI_OPERATIONS.has(operation)) {
        generationCause = "imagem fora do formato 4:5";
        correction = "A imagem anterior saiu fora do formato. Gere obrigatoriamente em retrato vertical 4:5 (1080 x 1350), nunca quadrada ou horizontal.";
        continue;
      }
      // Composição recusada antes do gate (texto sobre rosto/produto): outro arquétipo.
      const next = spec.composition.alternatives.find((id) => !tried.has(id) && (generateAi || operationOf(id, archetypes) === "deterministic_composite"));
      if (!next) break;
      archetype = next;
      continue;
    }
    // Sem veredito do Quality Gate = inconclusivo: nunca segue como aprovada.
    if (!result.gate) {
      attempts.push({ attempt, archetype, operation, outcome: "failed", reason: "Quality Gate sem veredito (inconclusivo)." });
      return { ok: false, attempts, reason: "Quality Gate sem veredito (inconclusivo) — encaminhada para revisão." };
    }
    attempts.push({ attempt, archetype, operation, outcome: result.gate.approved === true ? "approved" : "rejected", gate: result.gate, revision: result.revision, ...(generation?.reused ? { reused: true } : {}), ...(generation?.sceneReview?.diagnosis?.length ? { diagnosis: generation.sceneReview.diagnosis } : {}) });
    if (result.gate.approved === true) return { ok: true, image: result.image, preview: result.preview, quality: result.quality, gate: result.gate, fingerprint: result.fingerprint, evidence: result.evidence, archetype: result.appliedArchetype ?? archetype, attempts, spentUsd, localFixes, ...(generation ? { generation } : {}) };
    // CORREÇÃO PELA ETAPA RESPONSÁVEL (revisão por critérios): nunca "gerar de novo" por padrão.
    const route = routeDiagnosis(generation?.sceneReview?.diagnosis);
    if (route) {
      // Conceito só depois do defeito local grave (corrigível sem o Diretor) — ver correctionOrder.
      const localPending = (route.localGrave || !route.conceptGrave) && Boolean(route.capture || route.layout || route.logo) && localRounds < 2 && attempt < maxAttempts;
      if (route.concept && !localPending) return { ok: false, needsDirector: "concept", attempts, localFixes, generation, diagnosis: generation.sceneReview.diagnosis, ...(result.preview ? { preview: result.preview } : {}), reason: `Conceito: ${route.concept}`.slice(0, 500) };
      if (route.copy && !route.photo.length) return { ok: false, needsDirector: "copy", attempts, localFixes, generation: { ...generation, archetype }, diagnosis: generation.sceneReview.diagnosis, ...(result.preview ? { preview: result.preview } : {}), reason: `Texto: ${route.copy}`.slice(0, 500) };
      const local = route.capture || route.layout || route.logo;
      if (local && localRounds < 2 && attempt < maxAttempts) {
        localRounds += 1;
        const applied = [];
        if (route.capture && result.evidence?.screen?.sourceRegion) {
          if (captureRegion) captureRegion = undefined; else captureAvoid = [...captureAvoid, result.evidence.screen.sourceRegion];
          applied.push("outro trecho da tela real");
        }
        if (route.layout && !strongVeil) { strongVeil = true; applied.push("véu reforçado atrás do texto"); }
        if (route.layout && spec.mode === "software" && !textSide && !AI_OPERATIONS.has(operation)) { textSide = "bottom"; applied.push("texto embaixo"); }
        if (route.logo) { logoConfig = { ...(logoConfig ?? {}), treatment: "halo" }; applied.push("tratamento da logo"); }
        if (applied.length && !route.photo.length) {
          if (generation) keepBase = generation;
          localFixes.push({ code: "REVIEW_LOCAL", fix: applied.join(" + "), keptScene: Boolean(generation) });
          attempts.push({ attempt, archetype, operation, outcome: "local_fix", reason: `Correção local (sem gerar): ${applied.join(", ")} — ${[route.capture, route.layout, route.logo].filter(Boolean).join(" | ")}`.slice(0, 400) });
          continue;
        }
      }
      if (route.photo.length && generation && !generation.reused) {
        const problem = route.photo.join(" ");
        // Mesmo defeito fotográfico depois de uma correção com o modelo atual = o modelo não deu conta: sobe o modelo.
        escalate = Boolean(lastPhotoProblem) && similarProblem(lastPhotoProblem, problem);
        lastPhotoProblem = problem;
        correction = `Corrija SÓ isto na fotografia, mantendo o conceito, o enquadramento geral e o que já estava bom: ${problem}`.slice(0, 600);
        generationCause = `fotografia: ${problem}`.slice(0, 160);
        continue;
      }
    }
    const action = result.revision?.action ?? "manual_review";
    if (action === "manual_review") break;
    const failureCodes = new Set((result.gate.failures ?? []).map((failure) => failure.code));
    // 06/12/2026 (auditoria: 21 execuções falharam indo até o limite de tentativas): a correção repetida que já não resolveu
    // não gera de novo. Só para ações que repetem a mesma abordagem; troca de arquétipo/foto segue como antes.
    const failureSignature = `${action}|${archetype}|${[...failureCodes].sort().join(",")}`;
    if (failureCodes.size && REPEATING_ACTIONS.has(action) && failureSignature === lastFailureSignature) {
      return { ok: false, attempts, localFixes, generation, repeatedFailure: true, reason: `Reprovação repetida depois da mesma correção (${[...failureCodes].join(", ")}) — tentativas encerradas sem gerar de novo.` };
    }
    lastFailureSignature = failureSignature;
    const shownEmpty = result.evidence?.screen?.emptyAreas ?? [];
    if (action === "enlarge_capture" && failureCodes.has("CAPTURE_INCOMPLETE") && shownEmpty.length && !captureAvoid.length) {
      // Trecho da captura com área vazia: a MESMA cena/arquétipo, com o renderizador escolhendo outro trecho real.
      captureAvoid = shownEmpty;
      if (generation) keepBase = generation;
      localFixes.push({ code: "CAPTURE_INCOMPLETE", fix: "outro trecho da captura, sem as áreas vazias", keptScene: Boolean(generation) });
      attempts.push({ attempt, archetype, operation, outcome: "local_fix", reason: `Correção local (sem gerar): ${shownEmpty.length} área(s) vazia(s) evitada(s) no recorte da tela real.` });
      continue;
    }
    if (action === "enlarge_capture" && generation && !localFixes.some((fix) => fix.code === "COMPOSITION_SCORE_LOW") && failureCodes.has("COMPOSITION_SCORE_LOW") && result.evidence?.screen?.sourceRegion) {
      // Montagem pouco legível sobre uma cena boa: aproxima o trecho da tela (80% da largura, mesmo topo) e reforça o véu.
      const shown = result.evidence.screen.sourceRegion;
      captureRegion = { x: Math.round(shown.x + shown.w * 0.1), y: shown.y, w: Math.round(shown.w * 0.8), h: shown.h };
      strongVeil = true;
      keepBase = generation;
      localFixes.push({ code: "COMPOSITION_SCORE_LOW", fix: "zoom no trecho da tela + véu reforçado", keptScene: true });
      attempts.push({ attempt, archetype, operation, outcome: "local_fix", reason: "Correção local (sem gerar): tela aproximada e véu reforçado sobre a mesma cena." });
      continue;
    }
    if (action === "switch_to_controlled_composite") archetype = spec.composition.fallback ?? (fashionCampaign ? "fashion_poster" : "product_editorial");
    else if (action === "use_original_photo") archetype = fashionCampaign ? "fashion_poster" : tried.has("product_scene") ? "product_editorial" : "product_scene";
    else if (action === "insert_real_capture") archetype = "device_laptop";
    else if (action === "enlarge_capture") archetype = tried.has("ui_focus") ? "browser_window" : "ui_focus";
    else if (action === "replace_logo_variant") logoConfig = { ...(logoConfig ?? {}), treatment: "halo" };
    else if (action === "recompose_text" && !strongVeil && (result.gate.failures ?? []).some((failure) => failure.code === "TEXT_ILLEGIBLE")) {
      // Texto ilegível/encostado: recompõe a MESMA arte com véu reforçado atrás do texto (a cena aprovada não muda).
      strongVeil = true;
      if (generation) keepBase = generation;
    }
    else if (action === "recompose_text" && generation && !strongVeil && failureCodes.has("COMPOSITION_SCORE_LOW")) {
      // Montagem pouco legível sobre imagem boa (cena conceitual): a MESMA imagem, véu reforçado atrás do texto.
      strongVeil = true;
      keepBase = generation;
      localFixes.push({ code: "COMPOSITION_SCORE_LOW", fix: "véu reforçado sobre a mesma imagem", keptScene: true });
      attempts.push({ attempt, archetype, operation, outcome: "local_fix", reason: "Correção local (sem gerar): texto recomposto com véu reforçado sobre a mesma imagem." });
      continue;
    }
    else if (action === "regenerate_scene_with_correction") { correction = result.revision.correction; generationCause = `correção: ${[...failureCodes].join(", ") || "reprovação"}`; }
    else if (action === "switch_archetype" && spec.mode === "software" && !textSide && repeatedLayout(result.gate) === "top") {
      // 04/12/2026 (Rumo ao Altar): toda composição de site punha o texto no topo, então trocar de arquétipo repetia a
      // mesma estrutura 3 vezes. Refaz espelhada (tela no alto, texto embaixo). Cena GERADA pela IA não espelha (ela foi
      // feita para a janela embaixo: espelhada, a janela cobriu os rostos do casal — hierarquia 4/10): vai para a
      // composição controlada equivalente, espelhada.
      textSide = "bottom";
      if (AI_OPERATIONS.has(operation)) archetype = operationOf(spec.composition.fallback, archetypes) === "deterministic_composite" ? spec.composition.fallback : "device_laptop";
    }
    else if (action === "switch_archetype" && AI_OPERATIONS.has(operation) && !layoutRetried && repeatedLayout(result.gate)) {
      // Cena gerada reprovada só porque a POSIÇÃO do texto repetiu as peças recentes: gera de novo com o texto
      // em outra área, em vez de abandonar a cena (antes caía na frase tipográfica — 26/11/2026, Preço Baixo Club).
      const repeated = repeatedLayout(result.gate);
      const other = ["left", "bottom", "top"].filter((layout) => layout !== repeated);
      layoutRetried = true;
      generationCause = "posição do texto repetiu as peças recentes";
      correction = `O texto no layout '${repeated}' repetiu a composição das peças recentes da marca. Use obrigatoriamente o layout '${other[0]}' (ou '${other[1]}'), com a área de respiro nessa posição, e uma cena com enquadramento diferente.`;
    }
    else {
      // Tela quase idêntica a outra do carrossel do mesmo produto (02/12/2026: "4 fotos pra avaliar uma camiseta",
      // distância 4/64): troca para uma composição que MUDA o enquadramento da peça, não outra foto inteira.
      const nearIdentical = (result.gate.failures ?? []).some((failure) => failure.code === "REPETITION" && /Quase idêntica|praticamente igual/.test(failure.message ?? ""));
      const reframe = nearIdentical && spec.mode === "physical_product"
        ? ["print_detail", "product_studio", "product_editorial", "commercial_bold", "variant_lineup"].find((id) => !tried.has(id) && archetypes[id]?.mode === "physical_product" && archetypes[id]?.operation === "deterministic_composite")
        : undefined;
      const next = reframe ?? spec.composition.alternatives.find((id) => !tried.has(id) && (generateAi || operationOf(id, archetypes) === "deterministic_composite"));
      if (!next) break;
      archetype = next;
    }
  }
  const last = attempts.at(-1);
  return { ok: false, attempts, localFixes, generation, reason: last?.revision?.reason ?? last?.reason ?? "Não aprovada pelo Quality Gate." };
}

/** Dois problemas fotográficos "iguais" (mesmas palavras principais): o defeito voltou depois da correção. */
export function similarProblem(a, b) {
  const words = (text) => new Set(String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 4));
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return false;
  let shared = 0;
  for (const word of x) if (y.has(word)) shared += 1;
  return shared / Math.min(x.size, y.size) >= 0.5;
}

/**
 * Diagnóstico da revisão → o que corrigir, por etapa (só defeitos graves/médios mandam; leves ficam registrados).
 * Devolve undefined sem diagnóstico (revisão no formato antigo): segue a revisão direcionada por código.
 */
export function routeDiagnosis(diagnosis) {
  const items = (Array.isArray(diagnosis) ? diagnosis : []).filter((item) => item && item.severity !== "leve");
  if (!items.length) return undefined;
  const at = (...stages) => items.filter((item) => stages.includes(item.stage)).map((item) => `${item.element}: ${item.problem}`).join("; ") || undefined;
  const grave = (...stages) => items.some((item) => item.severity === "grave" && stages.includes(item.stage));
  return {
    concept: at("conceito"),
    copy: at("texto"),
    capture: at("ativo_real"),
    layout: at("layout", "tipografia"),
    logo: at("logo"),
    photo: items.filter((item) => item.stage === "fotografia").map((item) => `${item.element}: ${item.problem}.`),
    // Severidade por etapa (causa 3 da prova VWX-028b: um defeito GRAVE corrigível localmente foi ignorado e o motor
    // gastou a única reformulação do Diretor num conceito MÉDIO).
    conceptGrave: grave("conceito"),
    localGrave: grave("ativo_real", "layout", "tipografia", "logo"),
  };
}

/**
 * ORDEM DA CORREÇÃO (08/12/2026): local (recorte, posição, tamanho, contraste, sobreposição, logo) → fotografia (só quando
 * o ativo gerado precisa mudar) → conceito (só quando o conceito é o defeito grave e não há defeito local a corrigir
 * antes, ou depois que a correção local já foi tentada). Devolve "local" | "photo" | "concept" | "copy" | undefined.
 */
export function correctionOrder(route, { localTried = false, canGenerate = true } = {}) {
  if (!route) return undefined;
  const hasLocal = Boolean(route.capture || route.layout || route.logo);
  if (hasLocal && !localTried) return "local";
  if (route.concept && (route.conceptGrave || localTried || !hasLocal) && !(route.photo.length && !route.conceptGrave && canGenerate)) return "concept";
  if (route.photo.length && canGenerate) return "photo";
  if (route.copy) return "copy";
  if (route.concept) return "concept";
  return hasLocal ? "local" : undefined;
}

// ---------------------------------------------------------------- revisão manual

/**
 * Fila de revisão do piloto (arquivo no host, sem tabela nova): peça reprovada sem correção automática,
 * referência que não carregou ou pauta sem o material obrigatório. A pauta entra uma vez (alerta único),
 * deixa de ser escolhida automaticamente e volta quando a pessoa a remove da fila depois de corrigir.
 */
export function addToReviewQueue(queue, entry) {
  const list = Array.isArray(queue) ? queue : [];
  if (list.some((item) => item.workspaceId === entry.workspaceId && item.ideaId === entry.ideaId)) return { queue: list, added: false };
  return { queue: [...list, { ...entry, reason: String(entry.reason ?? "").slice(0, 600) }], added: true };
}

export function reviewSkipIds(queue, workspaceId) {
  return (Array.isArray(queue) ? queue : []).filter((item) => item.workspaceId === workspaceId).map((item) => item.ideaId);
}

/** Aprovações por tela no formato que a trava do backend confere (veredito + hash da imagem aprovada). */
export function screenApprovals(results) {
  return results.map((result, index) => ({ screen: index + 1, approved: result.gate?.approved === true, imageSha256: result.gate?.imageSha256, failures: result.gate?.failures ?? [] }));
}

// ---------------------------------------------------------------- revisão visual da IA

/**
 * Pergunta da revisão visual: compara SÓ o produto da foto original com o da imagem gerada, separando
 * diferença MATERIAL (o cliente receberia outra peça: elemento a mais/a menos, desenho ou texto diferente,
 * outra cor de tecido, estampa em outro lugar) de variação aceitável de fotografia (luz, ângulo, caimento,
 * pose, espessura de traço). Calibração de 25/11/2026: a 1ª versão reprovava variação de luz e traço como
 * "estampa diferente" mesmo com a estampa idêntica à vista.
 */
export function productReviewPrompt({ productCode, variantLabel }) {
  return `Você é um revisor de fidelidade de produto para anúncios de moda. A Imagem 1 é a FOTO ORIGINAL do produto anunciado` +
    `${productCode ? ` (modelo ${productCode}${variantLabel ? `, cor ${variantLabel}` : ""})` : ""}. A Imagem 2 é a peça publicitária gerada por IA. ` +
    `Compare SOMENTE o produto, elemento por elemento da estampa (cada desenho, cada palavra, cada cor da estampa) e a cor do tecido. ` +
    `DIFERENÇA MATERIAL (reprova): elemento da estampa faltando ou a mais; desenho trocado por outro; texto com palavras/letras diferentes; ` +
    `cor do tecido claramente diferente (outra cor comercial); estampa em outro lugar da peça ou com tamanho muito diferente; outro tipo de peça. ` +
    `VARIAÇÃO ACEITÁVEL (não reprova): luz, sombra, ângulo, pose, caimento no corpo, dobras, corpo masculino/feminino, leve diferença de espessura ou nitidez do traço. ` +
    `Responda só JSON: {"garmentMatches":bool,"fabricColorMatches":bool,"printElementsMatch":bool,"printPositionMatches":bool,` +
    `"materialDifferences":[string em português, só diferenças materiais],"acceptableVariations":[string em português],"verdict":"approve"|"reject"}. ` +
    `verdict = "reject" se e somente se houver alguma diferença material.`;
}

/** Converte a resposta da revisão visual no formato do Quality Gate (aprovação só sem diferença material). */
export function aiReviewFromVerdict(review) {
  if (!review || typeof review !== "object") return { verdict: "unavailable" };
  // Aceita também o formato anterior (sameGarment/sameColor/samePrint/samePrintPosition).
  const garment = review.garmentMatches ?? review.sameGarment;
  const color = review.fabricColorMatches ?? review.sameColor;
  const print = review.printElementsMatch ?? review.samePrint;
  const position = review.printPositionMatches ?? review.samePrintPosition;
  const material = Array.isArray(review.materialDifferences) ? review.materialDifferences : review.verdict === "reject" ? (review.findings ?? []) : [];
  const same = garment === true && color === true && print === true && position === true;
  if (same && material.length === 0 && review.verdict === "approve") {
    return { verdict: "approve", ...(Array.isArray(review.acceptableVariations) && review.acceptableVariations.length ? { notes: review.acceptableVariations.slice(0, 5) } : {}) };
  }
  const details = material.join("; ").slice(0, 200);
  const findings = [
    ...(garment === true ? [] : [{ code: "PRODUCT_MISMATCH", message: "Revisão visual: a peça não é a mesma do produto anunciado." }]),
    ...(color === true ? [] : [{ code: "COLOR_MISMATCH", message: "Revisão visual: a cor do produto mudou." }]),
    ...(print === true && position === true ? [] : [{ code: "PRINT_ALTERED", message: `Revisão visual: estampa diferente da original${details ? ` (${details})` : ""}.` }]),
  ];
  return { verdict: "reject", findings: findings.length ? findings : [{ code: "AI_REVIEW_REJECTED", message: details || "Revisão visual reprovou." }] };
}

/** Critérios de agência: algum abaixo de 6, ou média abaixo de 7, reprova (com o nome do critério para a correção). */
export const SCORE_LABELS = { integracao: "integração da tela no aparelho", perspectiva: "perspectiva e alinhamento", legibilidade: "legibilidade", fidelidade: "fidelidade da interface", hierarquia: "hierarquia e tipografia", marca: "identidade da marca", comercial: "potencial comercial", formato: "adequação ao formato" };
export function lowScores(scores) {
  if (!scores || typeof scores !== "object") return [];
  const values = Object.entries(SCORE_LABELS).map(([key, label]) => ({ key, label, value: Number(scores[key]) })).filter((item) => Number.isFinite(item.value));
  if (!values.length) return [];
  const low = values.filter((item) => item.value < 6);
  const mean = values.reduce((sum, item) => sum + item.value, 0) / values.length;
  return low.length ? low : mean < 7 ? values.filter((item) => item.value < 7) : [];
}

/**
 * Notas que medem a MONTAGEM (texto, tela real, formato) e não a imagem gerada. 06/12/2026 (Rumo ao Altar): 3 cenas boas
 * foram descartadas por "legibilidade 5/10, hierarquia 5/10" — defeito da composição, corrigível sem gerar outra imagem.
 */
export const COMPOSITION_SCORE_KEYS = new Set(["legibilidade", "hierarquia", "formato"]);
/** Achado da revisão que aponta dado desenhado pela IA (gráfico, número, preço, estatística fora da captura real). */
const INVENTED_DATA_FINDING = /^\s*dado inventado\b/i;

/**
 * REVISÃO POR CRITÉRIOS (07/12/2026). A revisão antiga tinha 8 notas de montagem/estética e um texto livre: aprovou uma
 * peça sem a tela obrigatória e fora do conceito, e o motivo das reprovações nem era registrado. Agora: critérios
 * independentes (pauta, obrigatórios, produto, ativo real, conceito, comunicação, headline, persuasão, fotografia,
 * composição, marca, naturalidade) e cada defeito com o ELEMENTO, a severidade e a ETAPA que corrige.
 */
export const REVIEW_CRITERIA = {
  pauta: "fidelidade à pauta", obrigatorios: "requisitos obrigatórios", produto: "fidelidade ao produto/serviço anunciado", ativo_real: "fidelidade aos ativos reais",
  conceito: "coerência com o conceito aprovado", comunicacao: "clareza da comunicação comercial", headline: "qualidade da headline", persuasao: "potencial persuasivo",
  fotografia: "qualidade fotográfica", composicao: "composição, hierarquia e legibilidade", marca: "identidade visual", naturalidade: "naturalidade e contemporaneidade dos elementos",
};
/**
 * EXCELÊNCIA ARTÍSTICA (09/12/2026, prova 028c): a revisão deu 8,6 a uma peça que o cliente avaliou em 6,7 ("funcional,
 * limpa e legível, mas parece apresentação de sistema"). Causa: 10 dos 12 critérios medem fidelidade/correção (uma peça
 * correta tira 9 em quase todos), "fotografia" levou 9 numa peça sem foto ("10 quando não se aplica") e o revisor lia a
 * justificativa do Diretor. Agora a ARTE tem notas próprias, com régua ancorada, e não se mistura à média técnica:
 * correto ≠ excelente. A aprovação técnica continua a mesma; a nota de arte decide a revisão de direção de arte.
 */
export const ART_CRITERIA = {
  direcao_arte: "direção de arte (peça de agência × apresentação de sistema)", originalidade: "originalidade da solução visual", impacto: "impacto no feed (para o scroll)",
  tipografia: "tipografia profissional e hierarquia", equilibrio: "equilíbrio e aproveitamento do espaço", integracao: "integração entre os elementos (real, gerado, gráfico)",
};
/**
 * PERSPECTIVA DO CONSUMIDOR (09/12/2026, investigação RAA): a revisão julgava a peça contra o contrato — execução fiel de um
 * conceito fraco tirava nota alta (RA-040c: técnica 7,8 × cliente 5,0). Agora a mesma chamada dá notas como quem rola o
 * feed, separadas das técnicas e das de arte. Não decidem o verdict da revisão; são conferidas em approvalDimensions.
 */
export const CONSUMER_CRITERIA = {
  entendimento: "entendimento rápido", beneficio: "benefício claro", foco: "ponto focal", equilibrio: "equilíbrio", produto: "produto bem apresentado",
  informacao: "quantidade de informação", marca: "marca integrada", interesse: "interesse", acabamento: "acabamento profissional",
};
/** Notas do consumidor (média, as mais baixas e a frase do revisor). */
export function consumerScores(review) {
  const scores = review?.consumer && typeof review.consumer === "object" ? review.consumer : undefined;
  if (!scores) return undefined;
  const values = Object.keys(CONSUMER_CRITERIA).map((key) => ({ key, label: CONSUMER_CRITERIA[key], value: Number(scores[key]) })).filter((item) => Number.isFinite(item.value));
  if (!values.length) return undefined;
  const mean = Math.round((values.reduce((sum, item) => sum + item.value, 0) / values.length) * 10) / 10;
  const weakest = [...values].sort((a, b) => a.value - b.value).slice(0, 2).map((item) => `${item.label} (${item.value}/10)`);
  return { scores: Object.fromEntries(values.map((item) => [item.key, item.value])), mean, weakest, critique: String(review.consumerCritique ?? "").slice(0, 400) };
}
/** Nota de arte abaixo deste alvo pede uma revisão de direção de arte (quando há orçamento). */
export const ART_TARGET = 7.5;

/** Etapa que corrige cada critério quando a nota é baixa e a revisão não apontou o elemento. */
export const CRITERION_STAGE = { pauta: "conceito", obrigatorios: "ativo_real", produto: "fotografia", ativo_real: "ativo_real", conceito: "conceito", comunicacao: "texto", headline: "texto", persuasao: "conceito", fotografia: "fotografia", composicao: "layout", marca: "fotografia", naturalidade: "fotografia" };
export const REVIEW_STAGES = ["texto", "tipografia", "layout", "logo", "ativo_real", "fotografia", "conceito"];
/**
 * CAUSA DO DEFEITO (07/12/2026, PBC-020): a etapa diz QUEM corrige; a causa diz O QUE está errado — e decide se uma rodada
 * de melhoria de layout adianta. "ativo_real" cobria tanto "a tela escolhida contradiz a mensagem" (seleção do ativo)
 * quanto "o print está pequeno" (composição): a peça foi refeita no layout e o problema comercial continuou.
 * ativo = o arquivo/trecho escolhido não prova ou contradiz a mensagem; conceito = a ideia não funciona com a verdade da
 * tela; comunicacao_comercial = o texto afirma o que a peça não demonstra (ou demonstra outra coisa); composicao =
 * escala, posição, hierarquia, respiro; acabamento = tipografia, logo, detalhes de execução.
 */
export const REVIEW_CAUSES = ["ativo", "conceito", "comunicacao_comercial", "composicao", "acabamento"];
/** Causas que uma rodada de layout/acabamento NÃO resolve: voltam para a escolha do ativo, o conceito ou o texto. */
export const COMMERCIAL_CAUSES = ["ativo", "conceito", "comunicacao_comercial"];
const STAGE_CAUSE = { texto: "comunicacao_comercial", tipografia: "acabamento", layout: "composicao", logo: "acabamento", ativo_real: "ativo", fotografia: "acabamento", conceito: "conceito" };
/** Causa de um defeito: a declarada pelo revisor; sem ela, a da etapa. */
export const causeOf = (item) => (REVIEW_CAUSES.includes(item?.cause) ? item.cause : STAGE_CAUSE[item?.stage] ?? "composicao");

/** Notas de arte (média, a mais baixa e a crítica do revisor). */
export function artScores(review) {
  const scores = review?.art && typeof review.art === "object" ? review.art : undefined;
  if (!scores) return undefined;
  const values = Object.keys(ART_CRITERIA).map((key) => ({ key, label: ART_CRITERIA[key], value: Number(scores[key]) })).filter((item) => Number.isFinite(item.value));
  if (!values.length) return undefined;
  const mean = Math.round((values.reduce((sum, item) => sum + item.value, 0) / values.length) * 10) / 10;
  const weakest = [...values].sort((a, b) => a.value - b.value).slice(0, 2).map((item) => `${item.label} (${item.value}/10)`);
  return { scores: Object.fromEntries(values.map((item) => [item.key, item.value])), mean, weakest, critique: String(review.artCritique ?? "").slice(0, 500) };
}

/**
 * EVIDÊNCIA DO DEFEITO (06/12/2026, prova 028d): "Fale com a gente" foi dado como ausente porque o revisor não recebeu o
 * trecho onde ele estava — e a peça foi recomposta duas vezes por isso. Cada defeito agora diz a evidência: visto na arte
 * (presente e inadequado), ausente comprovado (conferido na arte e no original) ou não verificável. Falta de evidência
 * não é erro: o não verificável fica registrado e NÃO reprova (dado inventado nunca entra nessa exceção).
 */
export const REVIEW_EVIDENCE = ["visto_na_arte", "ausente_comprovado", "nao_verificavel"];

export function sceneReviewV2(review, { skip = [], missingPhoto } = {}) {
  // FOTO ESSENCIAL AUSENTE (08/12/2026, YJ6G aprovada pela revisão): o conceito pedia fotografia e a peça saiu sem ela —
  // antes o critério "fotografia" saía da conta justamente quando a foto faltava. Agora a ausência é nota 1 e defeito grave
  // (a peça não é aprovada), seja qual for a nota que o revisor deu ao resto.
  if (missingPhoto) skip = skip.filter((key) => key !== "fotografia");
  const scores = { ...(review.criteria && typeof review.criteria === "object" ? review.criteria : {}), ...(missingPhoto ? { fotografia: 1 } : {}) };
  // Critério que não se aplica a esta peça (ex.: fotografia numa peça sem foto) fica fora da média — antes valia "10".
  const values = Object.keys(REVIEW_CRITERIA).filter((key) => !skip.includes(key)).map((key) => ({ key, label: REVIEW_CRITERIA[key], value: Number(scores[key]) })).filter((item) => Number.isFinite(item.value));
  if (!values.length || !["approve", "reject"].includes(review.verdict)) return { verdict: "unavailable" };
  const unverifiable = (item) => item?.evidence === "nao_verificavel" && item.code !== "informacao_falsa";
  const unverified = [...(Array.isArray(review.elements) ? review.elements : []), ...(Array.isArray(review.objective) ? review.objective : [])].filter(unverifiable)
    .map((item) => `${String(item.element ?? item.code ?? "").slice(0, 80)}: ${String(item.problem ?? item.detail ?? "").slice(0, 200)}`).slice(0, 6);
  const elements = (Array.isArray(review.elements) ? review.elements : []).filter((item) => item && REVIEW_STAGES.includes(item.stage) && !unverifiable(item))
    .map((item) => ({ element: String(item.element ?? "").slice(0, 80), problem: String(item.problem ?? "").slice(0, 220), severity: ["grave", "media", "leve"].includes(item.severity) ? item.severity : "media", stage: item.stage, cause: causeOf(item) })).slice(0, 8);
  if (missingPhoto) elements.unshift({ element: "fotografia essencial do conceito", problem: `ausente — ${String(missingPhoto).slice(0, 180)}`, severity: "grave", stage: "fotografia", cause: "conceito" });
  const objective = (Array.isArray(review.objective) ? review.objective : []).filter((item) => item && typeof item.code === "string" && !unverifiable(item)).map((item) => ({ code: item.code, detail: String(item.detail ?? "").slice(0, 200) })).slice(0, 6);
  const mean = values.reduce((sum, item) => sum + item.value, 0) / values.length;
  const low = values.filter((item) => item.value < 6);
  const belowMean = mean < 7 ? values.filter((item) => item.value < 7) : [];
  const weak = low.length ? low : belowMean;
  // Nota baixa sem elemento apontado: a etapa vem do critério (ninguém fica sem dono).
  const diagnosis = [...elements, ...weak.filter((item) => !elements.some((element) => element.stage === CRITERION_STAGE[item.key]))
    .map((item) => ({ element: item.label, problem: `nota ${item.value}/10`, severity: item.value < 5 ? "grave" : "media", stage: CRITERION_STAGE[item.key] }))];
  // Erro objetivo que não é dado inventado também tem dono: obrigatório ausente → ativo real; texto cortado/coberto → layout.
  // sobreposicao_objeto (08/12/2026, prova VWX-028b): título sobre a poltrona/bule — antes nem era defeito.
  // restricao_violada (06/12/2026): o texto afirma o que a pauta proíbe (ex.: integração inexistente) — corrige o texto.
  const OBJECTIVE_STAGE = { obrigatorio_ausente: "ativo_real", texto_cortado: "layout", sobreposicao_leitura: "layout", sobreposicao_objeto: "layout", restricao_violada: "texto" };
  for (const item of objective) {
    if (OBJECTIVE_STAGE[item.code] && !diagnosis.some((entry) => entry.stage === OBJECTIVE_STAGE[item.code] && entry.severity === "grave")) {
      diagnosis.push({ element: item.code.replace(/_/g, " "), problem: item.detail || item.code, severity: "grave", stage: OBJECTIVE_STAGE[item.code] });
    }
  }
  const graves = diagnosis.filter((item) => item.severity === "grave");
  const invented = objective.filter((item) => item.code === "informacao_falsa");
  const summary = String(review.summary ?? "").slice(0, 300);
  const art = artScores(review);
  const consumer = consumerScores(review);
  // Reprovação SÓ pelo que não pôde ser verificado (sem grave, sem erro objetivo, sem nota abaixo do padrão comprovados):
  // vale a régua escrita do próprio revisor ("reject se houver defeito grave, erro objetivo ou nota técnica abaixo de 6").
  const onlyUnverified = review.verdict === "reject" && unverified.length > 0 && !weak.length && !graves.length && !invented.length;
  if ((review.verdict === "approve" || onlyUnverified) && !weak.length && !graves.length && !invented.length) return { verdict: "approve", scores, diagnosis, objective, summary, mean: Math.round(mean * 10) / 10, ...(art ? { art } : {}), ...(consumer ? { consumer } : {}), ...(skip.length ? { skipped: skip } : {}), ...(unverified.length ? { unverified } : {}), ...(onlyUnverified ? { approvedDespiteUnverified: true } : {}) };
  const localOnly = diagnosis.length && diagnosis.every((item) => ["ativo_real", "layout", "tipografia", "logo"].includes(item.stage));
  const message = `${weak.length ? `Abaixo do padrão em: ${weak.map((item) => `${item.label} (${item.value}/10)`).join(", ")}. ` : ""}${diagnosis.filter((item) => item.severity !== "leve").map((item) => `[${item.stage}] ${item.element}: ${item.problem}`).join(" | ")}${summary ? ` — ${summary}` : ""}`.slice(0, 600);
  return {
    verdict: "reject", scores, diagnosis, objective, summary, mean: Math.round(mean * 10) / 10, ...(art ? { art } : {}), ...(consumer ? { consumer } : {}), ...(unverified.length ? { unverified } : {}),
    findings: invented.length
      ? [{ code: "INVENTED_DATA", message: `A cena desenhou dado que parece verificado e não vem da pauta/captura: ${invented.map((item) => item.detail).join(" ")}` }]
      : [{ code: localOnly ? "COMPOSITION_SCORE_LOW" : "QUALITY_SCORE_LOW", message: message || "Reprovada na revisão por critérios." }],
  };
}

export function sceneReviewFromVerdict(review, options) {
  if (review && review.criteria && typeof review.criteria === "object") return sceneReviewV2(review, options);
  if (!review || typeof review.paletteMatches !== "boolean" || typeof review.directionMatches !== "boolean" || !["approve", "reject"].includes(review.verdict)) return { verdict: "unavailable" };
  const all = Array.isArray(review.findings) ? review.findings.filter((item) => typeof item === "string") : [];
  const invented = all.filter((item) => INVENTED_DATA_FINDING.test(item.normalize("NFD").replace(/[̀-ͯ]/g, "")));
  const details = all.filter((item) => !invented.includes(item)).join(" ").slice(0, 350);
  // Dado inventado na cena (gráfico/preço/estatística que parece verificado) é defeito da IMAGEM: reprova sempre.
  if (invented.length) return { verdict: "reject", ...(review.scores ? { scores: review.scores } : {}), findings: [{ code: "INVENTED_DATA", message: `A cena desenhou dado que parece verificado e não vem da captura real: ${invented.join(" ").slice(0, 300)} Gere a cena SEM gráficos, números, preços ou estatísticas.` }] };
  const low = lowScores(review.scores);
  if (low.length) {
    const compositionOnly = review.paletteMatches && review.directionMatches && low.every((item) => COMPOSITION_SCORE_KEYS.has(item.key));
    return { verdict: "reject", scores: review.scores, findings: [{ code: compositionOnly ? "COMPOSITION_SCORE_LOW" : "QUALITY_SCORE_LOW", message: `${compositionOnly ? "Montagem abaixo do padrão" : "Abaixo do padrão de agência"} em: ${low.map((item) => `${item.label} (${item.value}/10)`).join(", ")}.${details ? ` ${details}` : ""}`.slice(0, 450) }] };
  }
  if (review.verdict === "approve" && review.paletteMatches && review.directionMatches && !details) return { verdict: "approve", ...(review.scores ? { scores: review.scores } : {}) };
  const findings = [];
  if (!review.paletteMatches) findings.push({ code: "BRAND_PALETTE_MISMATCH", message: details || "Cores ou hierarquia da paleta divergentes do perfil da marca." });
  if (!review.directionMatches || !findings.length) findings.push({ code: "VISUAL_DIRECTION_MISMATCH", message: details || "Cena divergente da direção visual da pauta." });
  return { verdict: "reject", findings };
}

// ---------------------------------------------------------------- refação direcionada: logo

/**
 * Motivo da reprovação que falou da logo → ajuste do renderizador (sem IA): tamanho ou tratamento.
 * "logo muito grande" → menor; "pequena" → maior; "apagada/sumiu/sem contraste" → halo; "caixa/fundo" → sem caixa.
 */
export function logoAdjustment(reason, current = {}) {
  const text = String(reason ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const scale = Number(current.scale) || 1;
  if (/\b(grande|enorme|exagerad\w*|chamativ\w*)\b/.test(text)) return { ...current, scale: Math.max(0.6, Number((scale * 0.75).toFixed(2))) };
  if (/\b(pequen\w*|minuscul\w*|miud\w*)\b/.test(text)) return { ...current, scale: Math.min(1.6, Number((scale * 1.3).toFixed(2))) };
  if (/\b(caixa|fundo|quadrado|retangulo|tarja)\b/.test(text)) return { ...current, treatment: "none" };
  return { ...current, treatment: "halo" };
}

// ---------------------------------------------------------------- composição livre (08/12/2026)

/** Códigos da prova sem custo da composição livre que voltam para o Diretor corrigir (nada é descartado em silêncio). */
export const FREE_LAYOUT_BLOCKING = new Set(["MUST_SHOW_ABSENT", "MUST_SHOW_OFF_CANVAS", "INTERFACE_ILLEGIBLE", "INTERFACE_TRIMMED", "TEXT_OVERFLOW", "OVERLAP", "FOCAL_COMPETITION", "MISSING_HEADLINE", "MISSING_INTERFACE", "SOURCE_UNKNOWN", "OUT_OF_CANVAS", "TOO_SMALL", "PHOTO_MISSING_AREA", "LAYOUT_MISSING", "CAPTURE_NO_INTERFACE", "CAPTURE_TEXT_COVERED"]);

/**
 * Deslocamento da foto para tirar o assunto de baixo do texto (correção local, sem gerar): empurra a foto no sentido
 * oposto ao texto, até a folga do recorte. `hits` = [{ text: ink do texto, area: retângulo do assunto }].
 */
export function sceneShiftAway(hits, current = { x: 0, y: 0 }) {
  if (!hits.length) return current;
  let dx = 0, dy = 0;
  for (const { text, area } of hits) {
    dx += Math.sign((area.x + area.w / 2) - (text.x + text.w / 2));
    dy += Math.sign((area.y + area.h / 2) - (text.y + text.h / 2));
  }
  // O recorte anda no sentido CONTRÁRIO ao que se quer mover o assunto: assunto para a direita = recorte para a esquerda.
  const clamp = (value) => Math.max(-1, Math.min(1, value));
  return { x: clamp(current.x - Math.sign(dx) * 0.8), y: clamp(current.y - Math.sign(dy) * 0.8) };
}

/**
 * UMA tela pela COMPOSIÇÃO LIVRE do Diretor (layout-spec.ts). Diferente de produceScreen, não há molde: a especificação
 * conferida é executada exatamente. Ordem:
 * 1) o que a tela precisa mostrar (mustShow): frases localizadas na captura (OCR); ausentes → recaptura local (quando a
 *    captura tem origem) → senão volta ao Diretor;
 * 2) prova sem custo (sem a foto): legibilidade, corte, texto que não cabe, interface no trecho — bloqueio volta ao Diretor
 *    ANTES de gerar (`layoutBlocked`);
 * 3) foto gerada só quando a composição tem foto (background.kind "photo"), no máximo `maxGenerations`; base reaproveitada
 *    entre composições (`reuse`);
 * 4) texto sobre objeto da foto: correção local (deslocar a foto; véu/painel) antes da revisão;
 * 5) revisão por critérios com a composição planejada; reprovação → correção na ordem local → foto → conceito.
 * Devolve o mesmo formato de produceScreen (+ `layoutBlocked`/`needsLayout` com os problemas para o Diretor).
 */
export async function produceFreeScreen({ planned, brand, layout, captures, products = {}, history, render, generateAi, reviewScene, contract, locateMustShow, recapture, inspectCapture, captureWords, reuse, maxGenerations = 2, maxRenders = 3, onRender, seriesKey, contested = [], previewOnly = false }) {
  const attempts = [];
  // LEITURA INCERTA (09/12/2026, prova 028c): o que o OCR não confirmou NÃO é dado como ausente — vira item que a revisão
  // visual confere na captura original (imagem 2). `contested`: códigos de leitura que o Diretor contestou na revisão.
  const checks = [];
  const localFixes = [];
  const screen = withoutRepeatedCta(planned.screen);
  const { spec: planSpec } = planned;
  let spec = layout?.spec;
  const blockingOf = (issues) => (issues ?? []).filter((item) => item.blocking && FREE_LAYOUT_BLOCKING.has(item.code));
  const initial = blockingOf(layout?.issues);
  if (!spec || initial.length) {
    attempts.push({ attempt: 0, archetype: "livre", outcome: "preflight_blocked", codes: initial.map((item) => item.code), reason: `Composição conferida antes de gerar: ${initial.map((item) => item.message).join(" | ") || "sem composição"}`.slice(0, 600) });
    return { ok: false, layoutBlocked: true, issues: initial.length ? initial : [{ code: "LAYOUT_MISSING", message: "o Diretor não devolveu a composição", blocking: true }], attempts, localFixes, reason: `Composição: ${initial.map((item) => item.message).join(" | ") || "ausente"}`.slice(0, 500) };
  }
  const available = { ...captures };
  // O que a correção precisa ver (editor de layout): a prévia montada e a folha com os trechos de tela real.
  const shown = (rendered) => ({ ...(rendered?.preview ? { preview: rendered.preview } : {}), ...(rendered?.capturePreview ? { capturePreview: rendered.capturePreview } : {}) });
  const interfaces = () => spec.elements.filter((item) => item.role === "interface");
  // 1) O QUE A TELA PRECISA MOSTRAR: frases localizadas na captura real.
  const mustShowFound = {};
  for (const element of interfaces()) {
    if (!element.mustShow?.length || !locateMustShow) continue;
    let found = await locateMustShow(element.source, element.mustShow).catch(() => undefined);
    if (!found) continue;
    const missing = found.filter((item) => !item.box).map((item) => item.text);
    if (missing.length && recapture) {
      // Recaptura LOCAL (gravador da marca, só o domínio dela) rolando até o texto pedido; vale só nesta peça.
      const fresh = await recapture(element.source, missing).catch((error) => ({ error: String(error?.message ?? error).slice(0, 200) }));
      if (fresh?.id && fresh.data) {
        const again = await locateMustShow(fresh.id, element.mustShow, fresh).catch(() => undefined);
        if (again && again.filter((item) => !item.box).length < missing.length) {
          available[fresh.id] = fresh;
          spec = { ...spec, elements: spec.elements.map((item) => (item.id === element.id ? { ...item, source: fresh.id, region: undefined } : item)) };
          found = again;
          localFixes.push({ code: "MUST_SHOW_RECAPTURED", fix: `nova captura local de ${element.sourceKey ?? element.source} rolada até ${missing.map((text) => `"${text}"`).join(", ")}`, keptScene: true });
          attempts.push({ attempt: 0, archetype: "livre", outcome: "local_fix", reason: `Recaptura local (sem gerar): a captura não mostrava ${missing.join(", ")}; nova foto do site com o trecho pedido (${fresh.width}×${fresh.height}).` });
        }
      } else if (fresh?.error) attempts.push({ attempt: 0, archetype: "livre", outcome: "failed", reason: `Recaptura local indisponível: ${fresh.error}` });
    }
    mustShowFound[element.id] = found;
  }
  // TEXTO REAL DAS CAPTURAS (08/12/2026): palavras de cada tela usada (OCR local, com relevância) — o compositor confere se
  // texto, anotação ou logo ficou por cima de texto relevante (CAPTURE_TEXT_COVERED, bloqueia já na prova sem custo).
  const captureWordsById = {};
  if (captureWords) {
    for (const element of interfaces()) {
      if (captureWordsById[element.source] || !available[element.source]?.data) continue;
      const words = await captureWords(element.source, available[element.source], element.mustShow ?? []).catch(() => undefined);
      if (words?.length) captureWordsById[element.source] = words.slice(0, 600).map(({ text, x, y, w, h, relevant }) => ({ text, x, y, w, h, relevant: Boolean(relevant) }));
    }
  }
  const requestBase = (extra = {}) => {
    const used = Object.fromEntries(interfaces().map((item) => [item.source, available[item.source]]).filter(([, item]) => item?.data));
    const ids = interfaces().map((item) => item.source);
    // PRODUTO NA COMPOSIÇÃO LIVRE (06/12/2026, VORIX_FREE_LAYOUT_PRODUCTS): a foto oficial vai ao compositor e conta como
    // referência usada (o Quality Gate confere a peça contra a foto exigida pela pauta, não contra a tela).
    const productIds = spec.elements.filter((item) => item.role === "product" && products[item.source]?.data).map((item) => item.source);
    const productPhotos = Object.fromEntries(productIds.map((id) => [id, products[id]]));
    const first = available[ids[0]];
    const operation = spec.background.kind === "photo" ? "ai_scene_with_composite" : "deterministic_composite";
    // Produto em destaque escolhido pelo Diretor entre as fotos oficiais oferecidas (P1…, todas do mesmo produto da pauta):
    // o Gate confere a VARIANTE que está na arte contra a foto dela — o código do produto continua o do plano (06/12/2026,
    // prova CMKV-030: o Diretor pôs a preta no centro e o Gate exigia a bege só porque era a primeira do plano).
    const focalProductId = planSpec.mode === "physical_product" && productIds.length
      ? (productIds.find((id) => spec.elements.some((item) => item.id === spec.focal && item.source === id)) ?? productIds[0]) : undefined;
    const focalPhoto = focalProductId ? products[focalProductId] : undefined;
    const productSubject = focalPhoto && planSpec.subject?.kind === "product" ? { ...planSpec.subject, ...(focalPhoto.variantLabel ? { variant: focalPhoto.variantLabel } : {}) } : planSpec.subject;
    const productRefs = focalProductId ? [focalProductId, ...productIds.filter((id) => id !== focalProductId)].map((id) => ({ id, role: "product_photo" })) : undefined;
    // Gate: a referência exigida é a tela (ou a foto oficial) que a composição usa (não a do plano original).
    const fidelity = {
      spec: { mode: planSpec.mode, subject: first?.feature ? { kind: "feature", key: first.feature, label: first.label ?? planSpec.subject?.label } : productSubject,
        requiredReferences: ids.length ? ids.map((id) => ({ id, role: "software_capture", ...(available[id]?.label ? { label: available[id].label } : {}) })) : productRefs ?? (planSpec.mode === "software" ? [] : planSpec.requiredReferences), blockers: planSpec.blockers },
      operation, archetype: "livre", transmittedReferenceIds: [...ids, ...productIds], ...(seriesKey ? { seriesKey } : {}), revisionContext: { attempt: attempts.length + 1, maxAttempts: maxRenders, spentUsd: 0, budgetUsd: 0, aiAttemptCostUsd: 0 },
    };
    return { ...brand, ...screen, presentation: planSpec.presentation, history, fidelity, layoutSpec: spec, layoutAdjustments: layout.adjustments ?? [], captures: used, ...(productIds.length ? { productPhotos } : {}), ...(Object.keys(captureWordsById).length ? { captureWords: captureWordsById } : {}), ...extra };
  };
  // 2) PROVA SEM CUSTO: geometria, texto, mustShow e interface no trecho — sem a foto.
  let probe;
  try { probe = await render(requestBase({ layoutPreflight: true, mustShowFound, fidelity: undefined })); }
  catch (error) { attempts.push({ attempt: 0, archetype: "livre", outcome: "preflight_inconclusive", reason: `Prova da composição falhou (segue): ${String(error?.message ?? error).slice(0, 200)}` }); }
  if (probe?.feasibility) {
    // Contraste do texto sobre a FOTO não se mede sem ela (o marcador é neutro): só os outros bloqueios contam aqui.
    const overPhoto = new Set((probe.quality?.texts ?? []).filter((item) => probe.feasibility.photo && intersects(item.ink, probe.feasibility.photo.rect)).map((item) => item.id));
    const blocking = blockingOf(probe.feasibility.issues).filter((item) => !(item.code === "TEXT_ILLEGIBLE" && overPhoto.has(item.element)));
    if (probe.feasibility.layoutSpec) spec = probe.feasibility.layoutSpec;
    for (const fix of probe.feasibility.adjustments ?? []) if (/trecho ampliado/.test(fix)) localFixes.push({ code: "MUST_SHOW_REGION", fix, keptScene: true });
    for (const item of probe.feasibility.issues ?? []) if (item.code === "MUST_SHOW_UNCONFIRMED") checks.push(item.message);
    // Interface de verdade no trecho mostrado (OCR): trecho só com foto/fundo da página não prova nada. Nenhuma palavra
    // lida = bloqueio; poucas palavras = leitura incerta (letra espaçada, texto claro em botão escuro) → a revisão confere.
    for (const shown of probe.feasibility.screens ?? []) {
      const ui = inspectCapture ? await inspectCapture(shown.captureId, shown.sourceRegion, available[shown.captureId]).catch(() => undefined) : undefined;
      if (ui) shown.interfaceWords = ui.count;
      if (!ui || ui.count >= MIN_INTERFACE_WORDS) continue;
      if (ui.count === 0 && !contested.includes("CAPTURE_NO_INTERFACE")) blocking.push({ code: "CAPTURE_NO_INTERFACE", element: shown.element, blocking: true, message: `${shown.element}: o trecho mostrado da tela real não tem interface legível (nenhuma palavra lida)` });
      else checks.push(`${shown.element}: a leitura automática achou só ${ui.count} palavra(s) de interface no trecho${ui.words?.length ? ` (${ui.words.join(", ")})` : ""} — confirme que é interface legível de verdade`);
    }
    attempts.push({ attempt: 0, archetype: "livre", outcome: blocking.length ? "preflight_blocked" : "preflight_pass", codes: blocking.map((item) => item.code),
      measures: { screens: (probe.feasibility.screens ?? []).map((item) => `${item.element} ${item.renderedTextPx}px${item.interfaceWords !== undefined ? ` ${item.interfaceWords} palavras` : ""}`).join("; ") },
      reason: blocking.length ? `Composição barrada antes de gerar: ${blocking.map((item) => item.message).join(" | ")}`.slice(0, 600) : `Composição conferida antes de gerar (${(probe.feasibility.adjustments ?? []).length} ajuste(s) registrado(s))` });
    if (blocking.length) return { ok: false, layoutBlocked: true, issues: blocking, attempts, localFixes, layoutSpec: spec, ...shown(probe), reason: `Composição: ${blocking.map((item) => item.message).join(" | ")}`.slice(0, 500) };
  }
  // SÓ PRÉVIA (06/12/2026): quem vai corrigir a composição VÊ a montagem — sem foto, sem render final, sem revisão (sem IA).
  if (previewOnly) return { ok: false, previewOnly: true, issues: [], attempts, localFixes, layoutSpec: spec, ...shown(probe) };
  // 3) BASE: foto gerada só quando a composição tem foto.
  let generation = reuse?.base ? { ...reuse, reused: true } : undefined;
  let generations = 0;
  let correction;
  let generationCause = "primeira geração";
  let lastPhotoProblem;
  let escalate = false;
  let sceneShift;
  let scrimFloor;
  let localRounds = 0;
  for (let attempt = 1; attempt <= maxRenders; attempt += 1) {
    if (spec.background.kind === "photo" && (!generation || correction)) {
      if (generations >= maxGenerations || !generateAi) {
        attempts.push({ attempt, archetype: "livre", outcome: "failed", reason: `Orçamento de geração esgotado (${generations}/${maxGenerations}) para a foto da composição.` });
        break;
      }
      generations += 1;
      const generated = await generateAi({ spec: planSpec, archetype: "livre", instruction: planned.instruction, layoutSpec: spec, transmitted: [], correction, cause: generationCause, escalate });
      if (!generated) { attempts.push({ attempt, archetype: "livre", outcome: "failed", reason: "IA indisponível para a foto da composição." }); break; }
      generation = { archetype: "livre", operation: "ai_scene_with_composite", base: generated.base, layout: generated.layout, logoPlacement: generated.logoPlacement, protectedAreas: generated.protectedAreas ?? [], reused: false };
      correction = undefined;
      sceneShift = undefined;
    }
    const scrim = scrimFloor && ["none", "soft", "panel"].indexOf(scrimFloor) > ["none", "soft", "panel"].indexOf(spec.scrim) ? scrimFloor : spec.scrim;
    const request = requestBase({ layoutSpec: { ...spec, scrim }, ...(generation ? { base: generation.base, protectedAreas: generation.protectedAreas ?? [] } : {}), ...(sceneShift ? { sceneShift } : {}) });
    let result;
    try {
      result = await render(request);
    } catch (error) {
      const message = String(error?.message ?? error);
      attempts.push({ attempt, archetype: "livre", outcome: "failed", reason: message.slice(0, 300) });
      if (!/QUALITY_/.test(message)) throw error;
      break;
    }
    onRender?.({ attempt, archetype: "livre", stage: "render", image: result.image, preview: result.preview, gate: result.gate, generation });
    const blocking = blockingOf(result.feasibility?.blocking);
    // 4) TEXTO SOBRE OBJETO DA FOTO (assunto, rosto, produto) sem declaração: desloca a foto; depois, painel atrás do texto.
    const underText = (result.quality?.objectsUnderText ?? []).filter((item) => ["face", "person", "product", "key_object"].includes(item.kind) && !item.element);
    if (underText.length && localRounds < 2 && attempt < maxRenders && generation) {
      localRounds += 1;
      const texts = result.quality.texts ?? [];
      const areas = result.quality.protectedAreas ?? [];
      const hits = underText.map((item) => ({ text: texts.find((entry) => entry.id === item.text)?.ink, area: areas.find((entry) => entry.kind === item.kind) })).filter((item) => item.text && item.area);
      const fix = !sceneShift && hits.length ? "foto deslocada para tirar o assunto de baixo do texto" : "painel atrás do texto sobre a foto";
      if (!sceneShift && hits.length) sceneShift = sceneShiftAway(hits); else scrimFloor = "panel";
      localFixes.push({ code: "TEXT_OVER_OBJECT", fix, keptScene: true });
      attempts.push({ attempt, archetype: "livre", outcome: "local_fix", reason: `Correção local (sem gerar): texto sobre ${underText.map((item) => `${item.kind} (${item.text})`).join(", ")} → ${fix}.` });
      continue;
    }
    if (blocking.length) {
      attempts.push({ attempt, archetype: "livre", outcome: "rejected", codes: blocking.map((item) => item.code), reason: blocking.map((item) => item.message).join(" | ").slice(0, 400) });
      return { ok: false, needsLayout: true, issues: blocking, attempts, localFixes, generation, layoutSpec: spec, ...shown(result), reason: `Composição: ${blocking.map((item) => item.message).join(" | ")}`.slice(0, 500) };
    }
    // CONTRATO por código (obrigatórios) antes de pagar a revisão.
    if (contract && result.gate) {
      const screenEvidence = result.evidence?.screen;
      const read = screenEvidence?.composited && inspectCapture ? await inspectCapture(screenEvidence.captureId ?? interfaces()[0]?.source, screenEvidence.sourceRegion, available[screenEvidence.captureId ?? interfaces()[0]?.source]).catch(() => undefined) : undefined;
      // Leitura parcial (1–3 palavras) já virou item de conferência da revisão; só "nenhuma palavra" viola o contrato aqui.
      const ui = read && read.count > 0 && read.count < MIN_INTERFACE_WORDS ? undefined : read;
      const violations = contractViolations(contract, { evidence: result.evidence, interface: ui, mode: planSpec.mode });
      if (violations.length) {
        attempts.push({ attempt, archetype: "livre", outcome: "contract_violation", codes: violations.map((item) => item.code), reason: violations.map((item) => item.message).join(" | ").slice(0, 400) });
        return { ok: false, needsLayout: true, issues: violations.map((item) => ({ code: item.code, message: item.message, blocking: true })), attempts, localFixes, generation, layoutSpec: spec, ...shown(result), contractViolations: violations, reason: `Contrato: ${violations.map((item) => item.message).join(" | ")}`.slice(0, 500) };
      }
    }
    if (!result.gate) {
      attempts.push({ attempt, archetype: "livre", outcome: "failed", reason: "Quality Gate sem veredito (inconclusivo)." });
      return { ok: false, attempts, localFixes, generation, reason: "Quality Gate sem veredito (inconclusivo) — encaminhada para revisão." };
    }
    // 5) REVISÃO POR CRITÉRIOS com a composição planejada (a composição é decisão criativa: sempre revisada).
    // SANGRIA A DECIDIR (06/12/2026): se a única pendência do Gate é o enquadramento de uma foto cujo produto não se separa
    // da modelo/cena, a revisão visual recebe os fatos medidos e decide — o Gate da versão revisada só aprova com ela.
    const framingPending = result.gate.approved !== true && (result.gate.failures ?? []).length > 0 && result.gate.failures.every((item) => item.code === "PRODUCT_FRAMING_UNVERIFIED");
    if ((result.gate.approved === true || framingPending) && reviewScene) {
      const framingChecks = framingPending ? result.gate.failures.map((item) => `ENQUADRAMENTO A DECIDIR (medido): ${item.message} Olhe a arte: o corte é intencional e preserva o produto e o que o vende — o que o identifica e diferencia (estampa, rótulo, logo, forma, detalhe, a parte que mostra o benefício)? Se cortar uma parte que o cliente precisa ver, aponte como defeito de layout (média ou grave) e reprove; se o que sai do quadro é só modelo, fundo ou sobra da foto, o corte é válido.`) : [];
      const sceneReview = await reviewScene({ spec: planSpec, instruction: planned.instruction, image: result.image, preview: result.preview, capturePreview: result.capturePreview, layout: spec, quality: result.quality, checks: [...framingChecks, ...new Set(checks)].slice(0, 4 + framingChecks.length), hasPhoto: spec.background.kind === "photo" });
      if (generation) generation.sceneReview = sceneReview;
      const verified = await render({ ...request, fidelity: { ...request.fidelity, sceneReviewRequired: true, sceneReview } });
      if (!result.gate.imageSha256 || verified.gate?.imageSha256 !== result.gate.imageSha256) return { ok: false, attempts, localFixes, generation, reason: "A arte mudou durante a revisão visual." };
      result = { ...verified, sceneReview };
    }
    attempts.push({ attempt, archetype: "livre", outcome: result.gate.approved === true ? "approved" : "rejected", gate: result.gate, revision: result.revision, ...(generation?.reused ? { reused: true } : {}), ...(result.sceneReview?.diagnosis?.length ? { diagnosis: result.sceneReview.diagnosis } : {}) });
    if (result.gate.approved === true) return { ok: true, image: result.image, preview: result.preview, quality: result.quality, gate: result.gate, fingerprint: result.fingerprint, evidence: result.evidence, archetype: result.quality?.structure?.archetype ?? "livre", attempts, spentUsd: 0, localFixes, layoutSpec: spec, sceneReview: result.sceneReview, ...(generation ? { generation } : {}) };
    const diagnosis = result.sceneReview?.diagnosis;
    const route = routeDiagnosis(diagnosis);
    const order = correctionOrder(route, { localTried: localRounds > 0 || localFixes.some((fix) => fix.code === "REVIEW_LAYOUT"), canGenerate: spec.background.kind === "photo" && generations < maxGenerations });
    if (order === "local") {
      // Defeito de montagem (recorte, posição, tamanho, sobreposição, logo): o Diretor corrige a COMPOSIÇÃO com o mesmo
      // conceito e a mesma foto (base reaproveitada) — sem gerar e sem gastar a reformulação de conceito.
      localFixes.push({ code: "REVIEW_LAYOUT", fix: "composição devolvida ao Diretor (mesma foto, mesmo conceito)", keptScene: Boolean(generation) });
      return { ok: false, needsLayout: true, attempts, localFixes, generation, layoutSpec: spec, diagnosis, ...shown(result), sceneReview: result.sceneReview, issues: (diagnosis ?? []).filter((item) => item.severity !== "leve" && ["ativo_real", "layout", "tipografia", "logo"].includes(item.stage)).map((item) => ({ code: `REVIEW_${item.stage.toUpperCase()}`, message: `${item.element}: ${item.problem}`, blocking: true })),
        reason: `Montagem: ${[route.capture, route.layout, route.logo].filter(Boolean).join(" | ")}`.slice(0, 500) };
    }
    if (order === "photo") {
      const problem = route.photo.join(" ");
      escalate = Boolean(lastPhotoProblem) && similarProblem(lastPhotoProblem, problem);
      lastPhotoProblem = problem;
      correction = `Corrija SÓ isto na fotografia, mantendo o conceito, o enquadramento geral e o que já estava bom: ${problem}`.slice(0, 600);
      generationCause = `fotografia: ${problem}`.slice(0, 160);
      continue;
    }
    if (order === "concept") return { ok: false, needsDirector: "concept", attempts, localFixes, generation, diagnosis, layoutSpec: spec, ...shown(result), sceneReview: result.sceneReview, reason: `Conceito: ${route.concept}`.slice(0, 500) };
    if (order === "copy") return { ok: false, needsDirector: "copy", attempts, localFixes, generation, diagnosis, layoutSpec: spec, ...shown(result), sceneReview: result.sceneReview, reason: `Texto: ${route.copy}`.slice(0, 500) };
    break;
  }
  const last = attempts.at(-1);
  return { ok: false, attempts, localFixes, generation, layoutSpec: spec, reason: last?.revision?.reason ?? last?.reason ?? "Não aprovada pelo Quality Gate." };
}

// ---------------------------------------------------------------- edição de composição (06/12/2026, prova 028d)

/**
 * EDIÇÃO DE COMPOSIÇÃO SEM O DIRETOR (prova 028d): cada correção de recorte/posição/tamanho chamava o Diretor inteiro —
 * 3 conceitos, texto e legenda refeitos e descartados (~18,5 mil tokens e 80 s por correção, ~51% da saída jogada fora)
 * — e a 3ª tentativa repetiu a mesma estratégia. Agora a correção de MONTAGEM é uma edição: só os parâmetros dos
 * elementos apontados mudam (caixa, trecho, tela, moldura, alinhamento, corpo, camada, opacidade, perspectiva, estilo,
 * cor, preenchimento); conceito, texto, legenda, ativos e identidade ficam. Primeiro o ajuste determinístico (sem
 * modelo); depois o editor no modelo econômico; o Diretor só quando o CONCEITO precisa ser reconsiderado.
 */
export const LAYOUT_EDITABLE = ["rect", "source", "region", "frame", "align", "size", "layer", "opacity", "tilt", "rotate", "style", "color", "fill"];
const ZERO_BOX = { x: 0, y: 0, w: 0, h: 0 };

/** Composição conferida → forma do Diretor (tela por chave S1…, campos ausentes no valor neutro) para reconferir. */
export function rawLayoutFrom(spec) {
  if (!spec) return undefined;
  const bg = spec.background ?? {};
  return {
    background: { kind: bg.kind, tone: bg.tone, photo: bg.photo ?? ZERO_BOX, subject: bg.subject ?? "", subjectArea: bg.subjectArea ?? ZERO_BOX },
    elements: spec.elements.map((item) => ({ ...item, source: item.sourceKey ?? item.source ?? "", region: item.region ?? ZERO_BOX, text: item.text ?? "", tilt: item.tilt ?? "none", rotate: item.rotate ?? 0, style: item.style ?? "plain", pointTo: item.pointTo ?? { x: 0, y: 0 }, fill: item.fill ?? "solid" })),
    focal: spec.focal, overlaps: spec.overlaps ?? [], scrim: spec.scrim ?? "none", rationale: spec.rationale ?? "",
  };
}

/**
 * Aplica as alterações do editor (só os campos editáveis; `remove` só para forma ou rótulo decorativo; tela só entre as
 * `sources` permitidas). Devolve a forma do Diretor para reconferir + o que foi aplicado e recusado (registrado).
 */
export function applyLayoutPatch(spec, changes = [], { sources } = {}) {
  const raw = rawLayoutFrom(spec);
  const applied = [];
  const refused = [];
  for (const change of Array.isArray(changes) ? changes : []) {
    const index = raw.elements.findIndex((item) => item.id === change?.id);
    if (index < 0) { refused.push(`${change?.id ?? "?"}: elemento inexistente`); continue; }
    const element = raw.elements[index];
    if (change.remove === true) {
      if (["shape", "label"].includes(element.role)) { raw.elements.splice(index, 1); applied.push(`${element.id}: removido`); }
      else refused.push(`${element.id}: só forma ou rótulo decorativo pode ser removido (${element.role} fica)`);
      continue;
    }
    const fields = [];
    for (const key of LAYOUT_EDITABLE) {
      const value = change[key];
      if (value === null || value === undefined || value === "") continue;
      if ((key === "source" || key === "region") && element.role !== "interface") { refused.push(`${element.id}: ${key} só vale para tela real`); continue; }
      if (key === "source" && sources && !sources.includes(String(value).toUpperCase())) { refused.push(`${element.id}: tela ${value} não está entre as anexadas`); continue; }
      element[key] = key === "source" ? String(value).toUpperCase() : value;
      fields.push(key);
    }
    if (fields.length) applied.push(`${element.id}: ${fields.join(", ")}`);
  }
  return { raw, applied, refused };
}

/** Estratégia de uma edição (para não repetir): elemento + campos alterados (+ tela de origem). */
export function strategyKey(changes = []) {
  return (Array.isArray(changes) ? changes : []).map((change) => `${change?.id}:${change?.remove === true ? "remove" : LAYOUT_EDITABLE.filter((key) => change?.[key] !== null && change?.[key] !== undefined && change?.[key] !== "").join("+")}${change?.source ? `@${String(change.source).toUpperCase()}` : ""}`).sort().join("|");
}

/**
 * O que uma edição mudou, POR ELEMENTO ("id:campo+campo"; "id:remove"; "id:add"), comparando a forma do Diretor antes e
 * depois — vale para o editor e para o ajuste determinístico, sem depender da lista de alterações que o modelo mandou.
 */
export function changedParts(raw, baseSpec) {
  const before = rawLayoutFrom(baseSpec);
  if (!raw?.elements || !before) return [];
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const parts = [];
  for (const element of raw.elements) {
    const old = before.elements.find((item) => item.id === element.id);
    if (!old) { parts.push(`${element.id}:add`); continue; }
    const fields = LAYOUT_EDITABLE.filter((key) => !same(element[key], old[key]));
    if (fields.length) parts.push(`${element.id}:${fields.join("+")}`);
  }
  for (const old of before.elements) if (!raw.elements.some((item) => item.id === old.id)) parts.push(`${old.id}:remove`);
  return parts;
}

/** Resultado de uma estratégia já montada (ou barrada na conferência), para o editor saber o que aconteceu com ela. */
export function strategyOutcome(result) {
  if (!result) return undefined;
  const blocking = (result.issues ?? []).filter((item) => item.blocking !== false);
  if (result.layoutBlocked) return { blocked: blocking.slice(0, 4).map((item) => ({ code: item.code, element: item.element ?? "", message: String(item.message ?? "").slice(0, 200) })) };
  const review = result.sceneReview;
  if (review) return { review: { mean: review.mean ?? null, art: review.art?.mean ?? null, reasons: (result.issues ?? []).slice(0, 3).map((item) => String(item.message ?? "").slice(0, 160)) } };
  return { reason: String(result.reason ?? "").slice(0, 200) };
}
export function outcomeText(outcome) {
  if (!outcome) return "resultado não registrado";
  if (outcome.blocked?.length) return `barrada antes de montar: ${outcome.blocked.map((item) => item.message).join("; ")}`;
  if (outcome.review) return `montada e reprovada (média ${outcome.review.mean ?? "-"}, arte ${outcome.review.art ?? "-"})${outcome.review.reasons.length ? `: ${outcome.review.reasons.join("; ")}` : ""}`;
  return outcome.reason ? `não aprovada: ${outcome.reason}` : "não aprovada";
}

/**
 * REPETIÇÃO POR ELEMENTO: a edição nova mexe, nos MESMOS campos, num elemento cuja edição anterior foi barrada — e a
 * conferência barra de novo pelo MESMO defeito no MESMO elemento. Devolve o motivo (texto) ou undefined.
 */
export function repeatedFailure(tried, parts, blocking) {
  for (const entry of tried ?? []) {
    for (const failed of entry.outcome?.blocked ?? []) {
      if (!failed.element) continue;
      const before = (entry.parts ?? []).find((part) => part.startsWith(`${failed.element}:`));
      if (!before || !(parts ?? []).includes(before)) continue;
      const again = (blocking ?? []).find((item) => item.code === failed.code && item.element === failed.element);
      if (again) return `${failed.element} mexido de novo da mesma forma (${before.split(":")[1]}) e barrado outra vez por ${failed.code}: ${String(again.message ?? "").slice(0, 160)} — a estratégia "${String(entry.strategy ?? "").slice(0, 100)}" já tinha dado nisso`;
    }
  }
  return undefined;
}

/** Impressão digital da composição (geometria e fontes, arredondadas): a mesma composição não é montada duas vezes. */
export function layoutFingerprint(spec) {
  if (!spec) return "";
  const r8 = (value) => Math.round((Number(value) || 0) / 8);
  const r2 = (value) => Math.round((Number(value) || 0) * 50);
  return [`${spec.background?.kind}/${spec.background?.tone}/${spec.scrim}`, ...[...spec.elements].sort((a, b) => String(a.id).localeCompare(String(b.id))).map((item) =>
    `${item.id}:${item.role}:${r8(item.rect?.x)},${r8(item.rect?.y)},${r8(item.rect?.w)},${r8(item.rect?.h)}:${item.sourceKey ?? item.source ?? ""}:${item.region ? `${r2(item.region.x)},${r2(item.region.y)},${r2(item.region.w)},${r2(item.region.h)}` : "-"}:${item.frame}:${item.size}:${item.align}:${item.tilt ?? ""}:${item.rotate ?? ""}:${item.style ?? ""}`)].join("|");
}

/**
 * AJUSTE DETERMINÍSTICO (sem modelo): tela ilegível cuja medida já diz o trecho máximo ("use um trecho de até N px de
 * largura (F da captura)") → o trecho encolhe para F (mantendo a proporção e o canto de origem) e a perspectiva sai quando
 * a medida pede a tela reta. Devolve `{ raw, fixes, remaining }` (os problemas que o ajuste não resolve vão ao editor).
 */
export function deterministicLayoutFix(spec, issues = []) {
  if (!spec) return undefined;
  const raw = rawLayoutFrom(spec);
  const fixes = [];
  const remaining = [];
  // Frase exigida cortada pela sangria (MUST_SHOW_OFF_CANVAS): a medida traz o deslocamento — a caixa anda o mínimo para
  // a frase entrar no quadro, mantendo o resto da sangria. Direções opostas no mesmo elemento ficam para o editor.
  const shifts = new Map();
  for (const issue of issues) {
    if (issue?.code !== "MUST_SHOW_OFF_CANVAS" || !issue.shift || !issue.element) continue;
    const entry = shifts.get(issue.element) ?? { dx: [], dy: [], issues: [] };
    entry.dx.push(Number(issue.shift.dx) || 0); entry.dy.push(Number(issue.shift.dy) || 0); entry.issues.push(issue);
    shifts.set(issue.element, entry);
  }
  const pick = (values) => (values.some((v) => v > 0) && values.some((v) => v < 0) ? undefined : values.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0));
  for (const [id, entry] of shifts) {
    const element = raw.elements.find((item) => item.id === id);
    const dx = pick(entry.dx), dy = pick(entry.dy);
    if (!element?.rect || dx === undefined || dy === undefined || (!dx && !dy) || Math.abs(dx) > 400 || Math.abs(dy) > 400) { remaining.push(...entry.issues); continue; }
    // O deslocamento também respeita os vizinhos (replay PBC-020: −133 px levava a tela para cima da anotação, 63%).
    const moved = { ...element.rect, x: Math.round(element.rect.x + dx), y: Math.round(element.rect.y + dy) };
    const covered = newlyCovered(raw, element, moved);
    if (covered.length) { remaining.push(...entry.issues.map((item) => ({ ...item, message: `${item.message} — deslocar a caixa ${dx ? `${dx} px na horizontal` : `${dy} px na vertical`} cobriria ${covered.map((other) => `${other.id} (${Math.round(overlapShareOf(moved, other.rect) * 100)}%)`).join(", ")}: mude o trecho, a caixa ou afaste esses elementos` }))); continue; }
    element.rect = moved;
    fixes.push(`${id}: caixa deslocada ${dx ? `${dx > 0 ? "+" : ""}${dx} px na horizontal` : ""}${dx && dy ? " e " : ""}${dy ? `${dy > 0 ? "+" : ""}${dy} px na vertical` : ""} (frase exigida dentro do quadro)`);
  }
  for (const issue of issues) {
    if (issue?.code === "MUST_SHOW_OFF_CANVAS" && issue.shift && issue.element) continue;
    // Texto da tela pequeno na arte MONTADA ("texto da tela com 12.0 px na arte (mínimo 12,5)", 07/12/2026, prova PBC):
    // o trecho não pode encolher (as frases exigidas precisam caber) — a CAIXA cresce na proporção que falta (+4% de folga),
    // em torno do mesmo centro, sem sair do quadro (ou da sangria que já tinha). Acima de 25% fica para o editor.
    const small = issue?.code === "INTERFACE_ILLEGIBLE" ? /texto da tela com ([\d.]+) px na arte \(mínimo ([\d.,]+)\)/.exec(String(issue.message ?? "")) : null;
    const grow = small && raw.elements.find((item) => item.id === issue.element && item.role === "interface" && item.rect);
    if (grow) {
      const ratio = (Number(small[2].replace(",", ".")) / Number(small[1])) * 1.04;
      const r = grow.rect;
      if (!(ratio > 1) || ratio > 1.25) { remaining.push(issue); continue; }
      const w = Math.round(r.w * ratio), h = Math.round(r.h * ratio);
      const minX = Math.min(0, r.x), maxX = Math.max(1080, r.x + r.w), minY = Math.min(0, r.y), maxY = Math.max(1350, r.y + r.h);
      if (w > maxX - minX || h > maxY - minY) { remaining.push(issue); continue; }
      // RESPEITA OS VIZINHOS (prova PBC-020, 07/12/2026: a caixa ampliada em torno do centro cobriu apoio 36%, anotação 95% e
      // logo 15%): a caixa nova contém a antiga e escolhe, entre as posições possíveis, a mais próxima do centro que não
      // cobre texto nem logo além do limite da regra OVERLAP (sobreposições declaradas e as que já existiam ficam de fora).
      const placed = growWithoutCovering(raw, grow, { w, h }, { minX, maxX, minY, maxY });
      if (!placed.rect) {
        remaining.push({ ...issue, message: `${issue.message} — ampliar a caixa para ${w}×${h} px cobriria ${placed.blockers.join(", ")}: afaste esses elementos, reduza o trecho ou mude a composição` });
        continue;
      }
      grow.rect = placed.rect;
      fixes.push(`${grow.id}: caixa ${r.w}×${r.h} → ${w}×${h} px (texto da tela ${small[1]} → ≥ ${small[2]} px${placed.moved ? ", deslocada para não cobrir os vizinhos" : ""})`);
      continue;
    }
    const match = issue?.code === "INTERFACE_ILLEGIBLE" ? /até (\d+) px de largura \(([\d.]+) da captura\)/.exec(String(issue.message ?? "")) : null;
    const element = match && raw.elements.find((item) => item.id === issue.element && item.role === "interface");
    if (!element) { remaining.push(issue); continue; }
    const fraction = Number(match[2]) * 0.96;
    const region = element.region && element.region.w > 0.02 ? element.region : { x: 0, y: 0, w: 1, h: 1 };
    if (!(fraction > 0.05) || fraction >= region.w) { remaining.push(issue); continue; }
    const scale = fraction / region.w;
    element.region = { x: region.x, y: region.y, w: Math.round(fraction * 1000) / 1000, h: Math.round(region.h * scale * 1000) / 1000 };
    const straight = /a tela reta/.test(String(issue.message)) && element.tilt && element.tilt !== "none";
    if (straight) element.tilt = "none";
    fixes.push(`${element.id}: trecho ${Math.round(region.w * 100)}% → ${Math.round(fraction * 100)}% da largura da captura (texto da tela legível)${straight ? ", tela reta" : ""}`);
  }
  // Sem ajuste, mas com o motivo de não ajustar (vizinhos que seriam cobertos): volta sem alteração, com o motivo — o
  // editor recebe a mensagem enriquecida em vez da original.
  const explained = remaining.some((item) => / cobriria /.test(String(item.message ?? "")));
  return fixes.length || explained ? { raw, fixes, remaining } : undefined;
}

/** Problemas com o motivo do ajuste que não coube (ex.: "cobriria apoio (36%)") no lugar da mensagem original. */
export function explainIssues(issues, fixed) {
  return (issues ?? []).map((item) => fixed?.remaining?.find((left) => left.code === item.code && left.element === item.element && left.message !== item.message && String(left.message).startsWith(String(item.message))) ?? item);
}

/**
 * Medida da regra OVERLAP de layout-spec.ts (overlapShare/overlapGuarded/OVERLAP_LIMIT), espelhada aqui porque o piloto
 * no host não carrega o dist/ — tests/layout-fixes-neighbors.test.mjs confere que as duas dão o mesmo resultado. A
 * conferência que vale continua sendo a do contêiner (layout_check), feita depois de todo ajuste.
 */
export const OVERLAP_LIMIT = 0.04;
const TEXT_ROLES = new Set(["headline", "support", "cta", "label"]);
const visiblePart = (b) => { const x0 = Math.max(0, b.x), y0 = Math.max(0, b.y), x1 = Math.min(1080, b.x + b.w), y1 = Math.min(1350, b.y + b.h); return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) }; };
export function overlapShareOf(a, b) {
  const va = visiblePart(a), vb = visiblePart(b);
  const smaller = Math.min(va.w * va.h, vb.w * vb.h);
  const w = Math.min(va.x + va.w, vb.x + vb.w) - Math.max(va.x, vb.x), h = Math.min(va.y + va.h, vb.y + vb.h) - Math.max(va.y, vb.y);
  return smaller > 0 && w > 0 && h > 0 ? (w * h) / smaller : 0;
}
export const overlapGuardedOf = (a, b) => a.role !== "shape" && b.role !== "shape" && (TEXT_ROLES.has(a.role) || TEXT_ROLES.has(b.role) || a.role === "logo" || b.role === "logo");

/**
 * Ampliação que respeita os vizinhos: posições em que a caixa nova (w×h) contém a antiga, dentro dos limites; a escolhida
 * é a mais próxima da ampliação centrada sem cobrir (acima de OVERLAP_LIMIT) texto ou logo não declarados. Sem posição
 * possível: `{ blockers }` com quem seria coberto pela ampliação centrada.
 */
/** Vizinhos (texto/logo, sobreposição não declarada) que a caixa nova cobriria acima do limite e a atual não cobre. */
export function newlyCovered(raw, element, box) {
  const declared = (a, b) => (raw.overlaps ?? []).some((item) => (item?.a === a && item?.b === b) || (item?.a === b && item?.b === a));
  return (raw.elements ?? []).filter((item) => item !== element && item?.id !== element.id && item?.rect && overlapGuardedOf(element, item) && !declared(element.id, item.id)
    && overlapShareOf(element.rect, item.rect) <= OVERLAP_LIMIT && overlapShareOf(box, item.rect) > OVERLAP_LIMIT);
}
export function growWithoutCovering(raw, element, size, bounds) {
  const r = element.rect;
  const covers = (box) => newlyCovered(raw, element, box);
  const cx = r.x - (size.w - r.w) / 2, cy = r.y - (size.h - r.h) / 2;
  const lo = { x: Math.max(bounds.minX, r.x + r.w - size.w), y: Math.max(bounds.minY, r.y + r.h - size.h) };
  const hi = { x: Math.min(bounds.maxX - size.w, r.x), y: Math.min(bounds.maxY - size.h, r.y) };
  let best;
  for (let x = lo.x; x <= hi.x; x += 4) {
    for (let y = lo.y; y <= hi.y; y += 4) {
      const box = { x: Math.round(x), y: Math.round(y), w: size.w, h: size.h };
      if (covers(box).length) continue;
      const distance = Math.hypot(box.x - cx, box.y - cy);
      if (!best || distance < best.distance) best = { box, distance };
    }
  }
  if (best) return { rect: best.box, moved: best.distance > 3 };
  const centered = { x: Math.round(Math.min(Math.max(cx, bounds.minX), bounds.maxX - size.w)), y: Math.round(Math.min(Math.max(cy, bounds.minY), bounds.maxY - size.h)), w: size.w, h: size.h };
  return { blockers: covers(centered).map((item) => `${item.id} (${Math.round(overlapShareOf(centered, item.rect) * 100)}%)`).concat(lo.x > hi.x || lo.y > hi.y ? ["a borda do quadro"] : []) };
}

/**
 * MELHOR VERSÃO (prova 028d: a 3ª tentativa piorou a peça e ela foi a que ficou). Ordem: aprovada > menos defeitos graves
 * (inclui erro objetivo) > maior nota técnica > maior nota de arte. Defeito crítico NUNCA é trocado por estética: uma
 * versão com grave perde para outra sem grave, qualquer que seja a nota de arte.
 */
export function versionRank(version) {
  return [version.ok ? 1 : 0, -(version.graves ?? 99), version.mean ?? 0, version.art ?? 0];
}
/** 1 = `a` melhor, −1 = `b` melhor, 0 = empate. */
export function compareVersions(a, b) {
  const ra = versionRank(a), rb = versionRank(b);
  for (let i = 0; i < ra.length; i += 1) if (ra[i] !== rb[i]) return ra[i] > rb[i] ? 1 : -1;
  return 0;
}
export function betterVersion(a, b) {
  if (!b) return a;
  if (!a) return b;
  return compareVersions(a, b) >= 0 ? a : b;
}
/** Resumo de uma versão montada para comparar (graves = defeitos graves de montagem/conceito + erros objetivos). */
export function versionOf(result, extra = {}) {
  const review = result?.sceneReview;
  const graves = review ? (review.diagnosis ?? []).filter((item) => item.severity === "grave").length + (review.objective ?? []).length : result?.layoutBlocked ? 99 : (result?.issues ?? []).length * 10;
  return { ok: result?.ok === true, graves, mean: review?.mean, art: review?.art?.mean, ...extra };
}

const intersects = (a, b) => Boolean(a && b) && Math.min(a.x + a.w, b.x + b.w) > Math.max(a.x, b.x) && Math.min(a.y + a.h, b.y + b.h) > Math.max(a.y, b.y);
