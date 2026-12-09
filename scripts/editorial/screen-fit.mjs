// TELA REAL NA PEÇA — orquestração do piloto (09/12/2026, RA-NOVA-2026-040b: página de computador inteira espremida na
// tela de um notebook desenhado menor que o planejado — texto 7,5 px, título cortado; o logo foi para cima de flores).
// A conta é UMA só, no dist (layout-spec.ts: planScreenInsert / screenContentLines / screenFeasibilityLines, chamada pela
// ação "screen_fit" do backend); aqui ficam só a leitura local da captura (OCR das palavras + rótulo dos botões achados
// pelos pixels) e a costura das etapas: Diretor → pré-checagem antes do gasto → tela realmente desenhada → colagem.
// Puro onde dá (testado); o resto recebe as funções de leitura por parâmetro.

import { locatePhrase } from "./ocr-check.mjs";

/** Palavras do rótulo de cada controle (OCR do recorte ampliado) de volta às coordenadas da captura. */
export function controlWords(elements = [], reads = []) {
  const out = [];
  for (const [index, element] of elements.entries()) {
    const scale = Number(element?.scale) || 1;
    for (const word of reads[index] ?? []) {
      if (!word?.word) continue;
      out.push({ word: word.word, x: Math.round(element.x + word.x / scale), y: Math.round(element.y + word.y / scale), w: Math.max(1, Math.round(word.w / scale)), h: Math.max(1, Math.round(word.h / scale)), control: true });
    }
  }
  return out;
}

/**
 * Leitura de uma captura: palavras (OCR da página) + controles (pixels) com o rótulo lido no recorte. `ocr(file, opts)` =
 * ocrWordBoxes; `elements` = resultado da operação ui_elements do imgtool (com `path` absoluto do recorte de cada um).
 */
export async function captureLayout({ file, elements = [], ocr }) {
  const words = (await ocr(file).catch(() => undefined)) ?? [];
  const reads = [];
  for (const element of elements) reads.push(element.path ? (await ocr(element.path, { psm: 7 }).catch(() => undefined)) ?? [] : []);
  return { words: [...words, ...controlWords(elements, reads)], elements: elements.map(({ x, y, w, h }) => ({ x, y, w, h })), read: words.length > 0 };
}

/** Frases essenciais do Diretor localizadas na captura (sem caixa = a captura não mostra — nada é inventado). */
export function essentialOnCapture(phrases = [], words = []) {
  return (Array.isArray(phrases) ? phrases : []).map((text) => String(text ?? "").trim()).filter(Boolean).slice(0, 3).map((text) => {
    const box = locatePhrase(words, text);
    return box ? { text, box } : { text };
  });
}

/**
 * Tamanho mínimo da tela pedido ao gerador (fração da largura do quadro): o maior entre o mínimo que mantém o essencial
 * legível e 85% do planejado (o gerador desenhou 77% do planejado na 040b) — nunca acima de 95% do quadro.
 */
export function generatorMinShare(plan, plannedWidth, frameWidth = 1080) {
  const floor = Number(plan?.minViewportWidth) || 0;
  const share = Math.max(floor, (Number(plannedWidth) || 0) * 0.85) / frameWidth;
  return Math.min(0.95, Math.round(share * 1000) / 1000);
}

/**
 * PRÉ-CHECAGEM ANTES DO GASTO: a tela que o Diretor planejou (box em frações do 4:5, crop da captura, essential) → plano
 * no tamanho planejado. Tela planejada pequena demais mas viável maior = o gerador recebe o tamanho mínimo (o plano é
 * refeito na largura mínima); inviável em qualquer tamanho do quadro ou essencial que a captura não mostra = bloqueia com
 * o motivo exato. `fit(payload)` = ação screen_fit do backend.
 */
export async function preflightScreen({ insert, capture, layout, fit, frame = { w: 1080, h: 1350 } }) {
  const box = insert?.box ?? {};
  const planned = { w: Math.max(1, Number(box.w) * frame.w), h: Math.max(1, Number(box.h) * frame.h) };
  const essential = essentialOnCapture(insert?.essential, layout?.words ?? []);
  const base = { capture: { width: capture.width, height: capture.height, devicePixelRatio: capture.devicePixelRatio ?? 1 }, region: insert?.crop, essential, words: layout?.words ?? [], elements: layout?.elements ?? [], images: layout?.images ?? [], ...(insert?.purpose ? { purpose: insert.purpose } : {}) };
  const first = (await fit({ ...base, viewport: planned }))?.plan;
  if (!first) return { ok: false, blocking: true, reason: "a conta da tela não respondeu (nada foi gasto)", essential, planned };
  if (first.ok) return { ok: true, plan: first, essential, planned, minShare: generatorMinShare(first, planned.w, frame.w) };
  // Essencial que a captura não mostra: nenhuma tela maior resolve.
  if (essential.some((item) => !item.box)) return { ok: false, blocking: true, reason: first.reason, plan: first, essential, planned };
  const want = Number(first.minViewportWidth) || 0;
  if (want > 0 && want <= frame.w * 0.95) {
    const k = want / planned.w;
    const bigger = { w: want, h: planned.h * k };
    const second = bigger.h <= frame.h * 0.95 ? (await fit({ ...base, viewport: bigger }))?.plan : undefined;
    if (second?.ok) return { ok: true, plan: second, essential, planned, enlarged: bigger, minShare: generatorMinShare(second, bigger.w, frame.w), note: `tela planejada com ${Math.round(planned.w)} px não deixa o essencial legível — o gerador recebe o mínimo de ${Math.round(bigger.w)} px de largura` };
  }
  return { ok: false, blocking: true, reason: first.reason, plan: first, essential, planned };
}
