// OCR LOCAL (06/12/2026) — Tesseract 5 com os dados oficiais por + eng do Debian (sem serviço pago, sem rede).
//
// Papel: CORROBORAR achados objetivos da revisão da arte final (texto previsto ausente/cortado, preço obrigatório
// ausente, preço divergente do catálogo). NÃO é validador único: só confirma o que outra verificação apontou.
//
// Limites medidos nas artes reais (05/12/2026): lê bem título e textos da coluna (fonte condensada, caixa alta) e o
// preço; em cenas geradas pela IA devolve só ruído (letras soltas) — por isso nunca acusa "texto inventado" sozinho;
// texto estilizado, curvo, muito fino ou sobre foto movimentada pode faltar. O modo de segmentação muda o resultado:
// usa a UNIÃO dos modos 3, 6 e 11. Ausência no OCR é indício, não prova — por isso a confirmação exige folga
// (cobertura < 50% das palavras do título) e vale só em conjunto com o achado da revisão.

import { execFile } from "node:child_process";

const run = (file, psm) => new Promise((resolve) => {
  execFile("tesseract", [file, "stdout", "-l", "por+eng", "--psm", String(psm)], { timeout: 25000, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => resolve(error ? "" : String(stdout)));
});

export const normalizeWords = (text) => String(text ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/[^a-z0-9$,.\s-]/g, " ").split(/\s+/).map((word) => word.replace(/^[^a-z0-9$]+|[^a-z0-9]+$/g, "")).filter(Boolean);

let available;
/** Tesseract presente no host (o piloto segue sem OCR se não estiver: a corroboração fica "indisponível"). */
export async function ocrAvailable() {
  if (available === undefined) available = await new Promise((resolve) => execFile("tesseract", ["--list-langs"], { timeout: 8000 }, (error, stdout, stderr) => resolve(!error && /\bpor\b/.test(`${stdout}${stderr}`))));
  return available;
}

/** Texto lido da arte (união de 3 modos de segmentação). */
export async function ocrRead(file) {
  const outputs = await Promise.all([3, 6, 11].map((psm) => run(file, psm)));
  const text = outputs.join("\n");
  return { text, words: new Set(normalizeWords(text)) };
}

const close = (a, b) => {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  // Distância de edição ≤ 1 (uma letra trocada/faltando é comum no OCR).
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i += 1; j += 1; continue; }
    edits += 1;
    if (edits > 1) return false;
    if (a.length > b.length) i += 1; else if (b.length > a.length) j += 1; else { i += 1; j += 1; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
};

/** Fração das palavras significativas (≥ 3 letras) do texto previsto encontradas na leitura. */
export function coverage(read, expected) {
  const wanted = normalizeWords(expected).filter((word) => word.length >= 3 && !/^\d+$/.test(word));
  if (!wanted.length) return 1;
  const words = [...read.words];
  const found = wanted.filter((word) => read.words.has(word) || words.some((seen) => close(seen, word)));
  return Math.round((found.length / wanted.length) * 100) / 100;
}

/** Valores em reais lidos na arte ("R$ 60,00" → 6000 centavos). */
export function pricesIn(text) {
  const out = [];
  for (const match of String(text ?? "").matchAll(/R\s?\$\s?(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{2}))?/gi)) {
    const cents = Number(match[1].replace(/\./g, "")) * 100 + Number(match[2] ?? 0);
    if (Number.isFinite(cents) && cents > 0) out.push(cents);
  }
  return [...new Set(out)];
}

/**
 * Checagem de uma tela final: cobertura do título e do apoio previstos, preços lidos e o preço do contrato.
 * `priceCents` = preço obrigatório (contrato). Devolve { available, title, body, prices, priceFound }.
 */
export async function ocrCheck(file, { title, body, priceCents } = {}) {
  if (!(await ocrAvailable())) return { available: false };
  const read = await ocrRead(file);
  const prices = pricesIn(read.text);
  return {
    available: true,
    title: title ? coverage(read, title) : undefined,
    body: body ? coverage(read, body) : undefined,
    prices,
    ...(priceCents ? { priceFound: prices.includes(priceCents) } : {}),
  };
}
