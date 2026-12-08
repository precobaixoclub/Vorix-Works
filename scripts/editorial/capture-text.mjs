// TEXTO REAL DAS CAPTURAS PROTEGIDO (08/12/2026, PBC-036: o designer desenhou um cursor SVG sobre "Ver oferta no Mercado
// Livre" da página real e nenhuma verificação viu — só a revisão). Leitura LOCAL (Tesseract, sem IA) das palavras da captura
// com a posição no arquivo, e a regra de RELEVÂNCIA: número/preço/percentual, linha que o motor já leu como fato da tela
// (assetReadingLines) e as frases que a peça precisa mostrar (mustShow). Elemento por cima de texto RELEVANTE = defeito
// objetivo, mesmo declarado intencional; por cima de texto não relevante = só registro (sobreposição intencional segue
// permitida). Usado pelo designer (máscara renderizada pelo próprio Chromium: recorte, escala, rotação e perspectiva reais)
// e pelo compositor livre (geometria conhecida da composição). JavaScript puro (host).

import { execFile } from "node:child_process";
import { ocrAvailable, normalizeWords } from "./ocr-check.mjs";

const OCR_ENV = { ...process.env, OMP_THREAD_LIMIT: "1" };
const HAS_NUMBER = /\d|r\$|%/i;

/** Palavras da captura com caixa (px do arquivo) e a linha do OCR: letras (2+) ou qualquer número, confiança ≥ 50. */
export async function ocrTextBoxes(file, { timeout = 30000 } = {}) {
  if (!(await ocrAvailable())) return undefined;
  const tsv = await new Promise((resolve) => execFile("tesseract", [file, "stdout", "-l", "por+eng", "--psm", "11", "tsv"], { timeout, maxBuffer: 8 * 1024 * 1024, env: OCR_ENV }, (error, stdout) => resolve(error ? "" : String(stdout))));
  if (!tsv) return undefined;
  return parseTsvBoxes(tsv);
}

/** TSV do Tesseract → palavras (puro, testável). */
export function parseTsvBoxes(tsv) {
  const boxes = [];
  for (const row of String(tsv ?? "").split("\n").slice(1)) {
    const cols = row.split("\t");
    if (cols.length < 12) continue;
    const [block, par, line] = [2, 3, 4].map((index) => Number(cols[index]));
    const [left, top, width, height, conf] = [6, 7, 8, 9, 10].map((index) => Number(cols[index]));
    const text = String(cols[11] ?? "").trim();
    if (!text || !(conf >= 50) || !(width > 0 && height > 0)) continue;
    if (!/\d/.test(text) && !/\p{L}{2,}/u.test(text)) continue;
    boxes.push({ text: text.slice(0, 40), x: left, y: top, w: width, h: height, line: `${block}.${par}.${line}` });
  }
  return boxes;
}

/**
 * RELEVÂNCIA (puro): cada palavra recebe `relevant` — número/preço/percentual; linha do OCR que corresponde a uma linha de
 * fato lida da tela (`lines`, ≥ 60% das palavras); palavra de uma frase que a peça precisa mostrar (`mustShow`).
 */
export function relevantCaptureWords(boxes, { lines = [], mustShow = [] } = {}) {
  const tokens = (text) => normalizeWords(text).filter((word) => word.length >= 2);
  const factSets = (lines ?? []).map((line) => new Set(tokens(line))).filter((set) => set.size);
  const must = new Set((mustShow ?? []).flatMap((phrase) => tokens(phrase)));
  const byLine = new Map();
  for (const box of boxes ?? []) byLine.set(box.line, [...(byLine.get(box.line) ?? []), box]);
  const lineFact = new Map();
  for (const [id, words] of byLine) {
    const own = words.flatMap((box) => tokens(box.text));
    lineFact.set(id, own.length > 0 && factSets.some((set) => own.filter((word) => set.has(word)).length / own.length >= 0.6));
  }
  return (boxes ?? []).map((box) => ({ ...box, relevant: HAS_NUMBER.test(box.text) || lineFact.get(box.line) === true || tokens(box.text).some((word) => must.has(word)) }));
}

/** Dados compactos para o kit do designer: { w, h, words: [[x, y, w, h, relevante 0|1, texto]] } (até `max` palavras). */
export function captureTextBrief(words, { width, height, max = 500 } = {}) {
  const list = (words ?? []).filter((box) => box.w > 0 && box.h > 0).sort((a, b) => Number(b.relevant) - Number(a.relevant)).slice(0, max);
  return { w: width, h: height, words: list.map((box) => [box.x, box.y, box.w, box.h, box.relevant ? 1 : 0, String(box.text).slice(0, 24)]) };
}

// coveredCaptureWords / coverSummary (compositor livre) ficam em codex-social-render.mjs: o renderizador roda no contêiner
// recebido por stdin, sem imports relativos.
