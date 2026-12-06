// Orquestração de UMA tela da peça: arquétipo planejado → composição/IA → renderização → Quality Gate
// de fidelidade → revisão direcionada pelo motivo da reprovação, com limite de tentativas e de custo.
//
// JavaScript puro, sem acesso ao banco nem ao dist/: usado pelo agendador (no host, que chama o
// renderizador dentro do container) e pelo comparativo local (que chama o renderizador direto).
// Tudo que decide (plano, gate, revisão) vem pronto do núcleo do motor criativo.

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

export const PREFLIGHT_CODES = new Set(["CAPTURE_NO_INTERFACE", "REPETITION", "UI_ILLEGIBLE", "FEATURE_MISMATCH", "MARGIN", "TEXT_OVERFLOW", "SCREEN_EMPTY", "UI_MISSING", "REFERENCE_MISSING", "CAPTURE_INCOMPLETE", "REQUIRED_ELEMENT_MISSING"]);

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
          return { ok: false, needsDirector: "concept", attempts, localFixes, generation, contractViolations: violations, reason: `Contrato: ${violations.map((item) => item.message).join(" | ")}`.slice(0, 500) };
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
      if (route.concept) return { ok: false, needsDirector: "concept", attempts, localFixes, generation, diagnosis: generation.sceneReview.diagnosis, reason: `Conceito: ${route.concept}`.slice(0, 500) };
      if (route.copy && !route.photo.length) return { ok: false, needsDirector: "copy", attempts, localFixes, generation: { ...generation, archetype }, diagnosis: generation.sceneReview.diagnosis, reason: `Texto: ${route.copy}`.slice(0, 500) };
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
  return {
    concept: at("conceito"),
    copy: at("texto"),
    capture: at("ativo_real"),
    layout: at("layout", "tipografia"),
    logo: at("logo"),
    photo: items.filter((item) => item.stage === "fotografia").map((item) => `${item.element}: ${item.problem}.`),
  };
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
/** Etapa que corrige cada critério quando a nota é baixa e a revisão não apontou o elemento. */
export const CRITERION_STAGE = { pauta: "conceito", obrigatorios: "ativo_real", produto: "fotografia", ativo_real: "ativo_real", conceito: "conceito", comunicacao: "texto", headline: "texto", persuasao: "conceito", fotografia: "fotografia", composicao: "layout", marca: "fotografia", naturalidade: "fotografia" };
export const REVIEW_STAGES = ["texto", "tipografia", "layout", "logo", "ativo_real", "fotografia", "conceito"];

export function sceneReviewV2(review) {
  const scores = review.criteria && typeof review.criteria === "object" ? review.criteria : {};
  const values = Object.keys(REVIEW_CRITERIA).map((key) => ({ key, label: REVIEW_CRITERIA[key], value: Number(scores[key]) })).filter((item) => Number.isFinite(item.value));
  if (!values.length || !["approve", "reject"].includes(review.verdict)) return { verdict: "unavailable" };
  const elements = (Array.isArray(review.elements) ? review.elements : []).filter((item) => item && REVIEW_STAGES.includes(item.stage))
    .map((item) => ({ element: String(item.element ?? "").slice(0, 80), problem: String(item.problem ?? "").slice(0, 220), severity: ["grave", "media", "leve"].includes(item.severity) ? item.severity : "media", stage: item.stage })).slice(0, 8);
  const objective = (Array.isArray(review.objective) ? review.objective : []).filter((item) => item && typeof item.code === "string").map((item) => ({ code: item.code, detail: String(item.detail ?? "").slice(0, 200) })).slice(0, 6);
  const mean = values.reduce((sum, item) => sum + item.value, 0) / values.length;
  const low = values.filter((item) => item.value < 6);
  const belowMean = mean < 7 ? values.filter((item) => item.value < 7) : [];
  const weak = low.length ? low : belowMean;
  // Nota baixa sem elemento apontado: a etapa vem do critério (ninguém fica sem dono).
  const diagnosis = [...elements, ...weak.filter((item) => !elements.some((element) => element.stage === CRITERION_STAGE[item.key]))
    .map((item) => ({ element: item.label, problem: `nota ${item.value}/10`, severity: item.value < 5 ? "grave" : "media", stage: CRITERION_STAGE[item.key] }))];
  // Erro objetivo que não é dado inventado também tem dono: obrigatório ausente → ativo real; texto cortado/coberto → layout.
  const OBJECTIVE_STAGE = { obrigatorio_ausente: "ativo_real", texto_cortado: "layout", sobreposicao_leitura: "layout" };
  for (const item of objective) {
    if (OBJECTIVE_STAGE[item.code] && !diagnosis.some((entry) => entry.stage === OBJECTIVE_STAGE[item.code] && entry.severity === "grave")) {
      diagnosis.push({ element: item.code.replace(/_/g, " "), problem: item.detail || item.code, severity: "grave", stage: OBJECTIVE_STAGE[item.code] });
    }
  }
  const graves = diagnosis.filter((item) => item.severity === "grave");
  const invented = objective.filter((item) => item.code === "informacao_falsa");
  const summary = String(review.summary ?? "").slice(0, 300);
  if (review.verdict === "approve" && !weak.length && !graves.length && !invented.length) return { verdict: "approve", scores, diagnosis, objective, summary, mean: Math.round(mean * 10) / 10 };
  const localOnly = diagnosis.length && diagnosis.every((item) => ["ativo_real", "layout", "tipografia", "logo"].includes(item.stage));
  const message = `${weak.length ? `Abaixo do padrão em: ${weak.map((item) => `${item.label} (${item.value}/10)`).join(", ")}. ` : ""}${diagnosis.filter((item) => item.severity !== "leve").map((item) => `[${item.stage}] ${item.element}: ${item.problem}`).join(" | ")}${summary ? ` — ${summary}` : ""}`.slice(0, 600);
  return {
    verdict: "reject", scores, diagnosis, objective, summary, mean: Math.round(mean * 10) / 10,
    findings: invented.length
      ? [{ code: "INVENTED_DATA", message: `A cena desenhou dado que parece verificado e não vem da pauta/captura: ${invented.map((item) => item.detail).join(" ")}` }]
      : [{ code: localOnly ? "COMPOSITION_SCORE_LOW" : "QUALITY_SCORE_LOW", message: message || "Reprovada na revisão por critérios." }],
  };
}

export function sceneReviewFromVerdict(review) {
  if (review && review.criteria && typeof review.criteria === "object") return sceneReviewV2(review);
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
