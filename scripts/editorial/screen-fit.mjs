// TELA REAL NA PEÇA — orquestração do piloto (09/12/2026, RA-NOVA-2026-040b: página de computador inteira espremida na
// tela de um notebook desenhado menor que o planejado — texto 7,5 px, título cortado; o logo foi para cima de flores).
// A conta é UMA só, no dist (layout-spec.ts: planScreenInsert / screenContentLines / screenFeasibilityLines, chamada pela
// ação "screen_fit" do backend); aqui ficam só a leitura local da captura (OCR das palavras + rótulo dos botões achados
// pelos pixels) e a costura das etapas: Diretor → pré-checagem antes do gasto → tela realmente desenhada → colagem.
// Puro onde dá (testado); o resto recebe as funções de leitura por parâmetro.

import { locatePhrase, normalizeWords, sameWord } from "./ocr-check.mjs";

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
  // BOTÃO LARGO (09/12/2026): a forma sozinha não basta para um controle que ocupa quase a largura da tela — ele só conta
  // (e protege o trecho) com o rótulo CONFIRMADO pelo OCR do recorte dele (≥ 1 palavra de 3+ letras). Os estreitos, como antes.
  const labelled = (index) => (reads[index] ?? []).some((word) => /\p{L}{3,}/u.test(String(word?.word ?? "")));
  const kept = elements.map((element, index) => ({ element, read: reads[index] })).filter(({ element }, index) => !element.wide || labelled(index));
  return { words: [...words, ...controlWords(kept.map((item) => item.element), kept.map((item) => item.read))], elements: kept.map(({ element: { x, y, w, h } }) => ({ x, y, w, h })), read: words.length > 0 };
}

/**
 * LEITURA COMPLEMENTAR DA INTERFACE (09/12/2026, RA-NOVA-2026-043): a leitura principal (página em psm 11 + rótulo dos
 * controles achados pelos pixels) não lia "Adicionar à sacola" — texto branco sobre o botão rosé, largo demais para contar
 * como controle — e a pré-checagem acusou "a captura não mostra". `extra` = palavras lidas nas variantes preparadas da
 * MESMA captura (imgtool ocrprep: ampliada, normalizada, invertida e em faixas; coordenadas da captura). Confirma só as
 * frases que a leitura principal não achou, com regra MAIS RÍGIDA que a dela: TODAS as palavras significativas da frase
 * lidas, em ordem, na mesma linha, dentro da caixa localizada. Devolve a caixa real e as palavras (uma por posição) que a
 * comprovam — nada é aceito porque o Diretor disse ver; frase não lida continua sem caixa (bloqueia como antes).
 */
export function confirmPhrases(phrases = [], extra = []) {
  const words = (Array.isArray(extra) ? extra : []).filter((item) => item?.word && Number.isFinite(item.x) && Number.isFinite(item.y));
  return (Array.isArray(phrases) ? phrases : []).map((text) => String(text ?? "").trim()).filter(Boolean).map((text) => {
    const box = locatePhrase(words, text);
    if (!box) return { text };
    const pad = Math.max(2, box.h * 0.25);
    const inside = words.filter((item) => {
      const cx = item.x + item.w / 2, cy = item.y + item.h / 2;
      return cx >= box.x - pad && cx <= box.x + box.w + pad && cy >= box.y - pad && cy <= box.y + box.h + pad;
    });
    const wanted = normalizeWords(text).filter((word) => word.length >= 3);
    const seen = inside.map((item) => item.word);
    if (!wanted.every((word) => seen.some((read) => sameWord(read, word)))) return { text };
    // Uma palavra por posição (as variantes leem a mesma palavra mais de uma vez), na ordem de leitura.
    const unique = [];
    for (const item of [...inside].sort((a, b) => a.x - b.x)) if (!unique.some((kept) => kept.word === item.word && Math.abs(kept.x - item.x) < Math.max(kept.w, item.w) / 2)) unique.push(item);
    return { text, box: { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.w), h: Math.round(box.h) }, words: unique.map(({ word, x, y, w, h }) => ({ word, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), complementary: true })) };
  });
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
export async function preflightScreen({ insert, capture, layout, fit, complement, frame = { w: 1080, h: 1350 } }) {
  const box = insert?.box ?? {};
  const planned = { w: Math.max(1, Number(box.w) * frame.w), h: Math.max(1, Number(box.h) * frame.h) };
  let words = layout?.words ?? [];
  let essential = essentialOnCapture(insert?.essential, words);
  // LEITURA COMPLEMENTAR só quando a principal não confirmou um essencial (o caminho normal não muda nem fica mais lento).
  // `complement()` = palavras das variantes da mesma captura (coordenadas dela); só as palavras da frase confirmada entram.
  let complemented;
  const missing = essential.filter((item) => !item.box).map((item) => item.text);
  if (missing.length && typeof complement === "function") {
    const started = Date.now();
    const extra = (await Promise.resolve().then(complement).catch(() => undefined)) ?? [];
    const confirmed = confirmPhrases(missing, extra).filter((item) => item.box);
    if (confirmed.length) {
      words = [...words, ...confirmed.flatMap((item) => item.words)];
      essential = essential.map((item) => item.box ? item : (() => { const hit = confirmed.find((entry) => entry.text === item.text); return hit ? { text: item.text, box: hit.box } : item; })());
    }
    complemented = { tried: missing, read: extra.length, confirmed: confirmed.map(({ text, box: found, words: proof }) => ({ text, box: found, words: proof.map((item) => item.word) })), words: confirmed.flatMap((item) => item.words), ms: Date.now() - started };
  }
  const extraOut = complemented ? { complemented } : {};
  const base = { capture: { width: capture.width, height: capture.height, devicePixelRatio: capture.devicePixelRatio ?? 1 }, region: insert?.crop, essential, words, elements: layout?.elements ?? [], images: layout?.images ?? [], ...(insert?.purpose ? { purpose: insert.purpose } : {}) };
  const first = (await fit({ ...base, viewport: planned }))?.plan;
  if (!first) return { ok: false, blocking: true, reason: "a conta da tela não respondeu (nada foi gasto)", essential, planned, ...extraOut };
  if (first.ok) return { ok: true, plan: first, essential, planned, minShare: generatorMinShare(first, planned.w, frame.w), ...extraOut };
  // Essencial que a captura não mostra: nenhuma tela maior resolve.
  if (essential.some((item) => !item.box)) return { ok: false, blocking: true, reason: first.reason, plan: first, essential, planned, ...extraOut };
  const want = Number(first.minViewportWidth) || 0;
  if (want > 0 && want <= frame.w * 0.95) {
    const k = want / planned.w;
    const bigger = { w: want, h: planned.h * k };
    const second = bigger.h <= frame.h * 0.95 ? (await fit({ ...base, viewport: bigger }))?.plan : undefined;
    if (second?.ok) return { ok: true, plan: second, essential, planned, enlarged: bigger, minShare: generatorMinShare(second, bigger.w, frame.w), note: `tela planejada com ${Math.round(planned.w)} px não deixa o essencial legível — o gerador recebe o mínimo de ${Math.round(bigger.w)} px de largura`, ...extraOut };
  }
  return { ok: false, blocking: true, reason: first.reason, plan: first, essential, planned, ...extraOut };
}
