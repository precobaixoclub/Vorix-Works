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

// UMA THREAD POR LEITURA (07/12/2026): cada Tesseract abria uma thread por núcleo; dez leituras em paralelo sob carga
// estouravam o limite de tempo e a leitura das telas virava "sem leitura" em silêncio. Com uma thread o tempo de cada
// leitura fica previsível (~3–6 s por captura) e o paralelismo é decidido por quem chama.
const OCR_ENV = { ...process.env, OMP_THREAD_LIMIT: "1" };
const runStrict = (file, psm, timeout = 25000) => new Promise((resolve, reject) => {
  execFile("tesseract", [file, "stdout", "-l", "por+eng", "--psm", String(psm)], { timeout, maxBuffer: 4 * 1024 * 1024, env: OCR_ENV }, (error, stdout) => {
    if (error) reject(new Error(`OCR falhou (${error.killed ? "tempo limite" : error.code ?? "erro"})`));
    else resolve(String(stdout));
  });
});
const run = (file, psm) => runStrict(file, psm).catch(() => "");

export const normalizeWords = (text) => String(text ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/[^a-z0-9$,.\s-]/g, " ").split(/\s+/).map((word) => word.replace(/^[^a-z0-9$]+|[^a-z0-9]+$/g, "")).filter(Boolean);

let available;
/** Tesseract presente no host (o piloto segue sem OCR se não estiver: a corroboração fica "indisponível"). */
export async function ocrAvailable() {
  if (available === undefined) available = await new Promise((resolve) => execFile("tesseract", ["--list-langs"], { timeout: 8000, env: OCR_ENV },(error, stdout, stderr) => resolve(!error && /\bpor\b/.test(`${stdout}${stderr}`))));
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

/**
 * PALAVRAS COM POSIÇÃO (07/12/2026): o OCR em TSV devolve cada palavra com a caixa dela, em pixels do arquivo. Serve para
 * saber se um TRECHO de uma captura real mostra interface (textos de menu, títulos, botões, cards) ou só uma foto/área
 * lisa — prova VWX-028: a janela da "tela real" mostrou só a parede de uma foto da loja (fidelidade 3/10) e o motor
 * regenerou a cena duas vezes, porque nada media o conteúdo do recorte.
 */
export async function ocrWordBoxes(file, { psm = 11 } = {}) {
  if (!(await ocrAvailable())) return undefined;
  // psm 7 (09/12/2026): uma linha só — o rótulo de um botão recortado e ampliado (o psm 11 da página não lê texto claro
  // sobre o botão colorido).
  const tsv = await new Promise((resolve) => execFile("tesseract", [file, "stdout", "-l", "por+eng", "--psm", String([7, 11].includes(psm) ? psm : 11), "tsv"], { timeout: 30000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => resolve(error ? "" : String(stdout))));
  if (!tsv) return undefined;
  const boxes = [];
  for (const line of tsv.split("\n").slice(1)) {
    const cols = line.split("\t");
    if (cols.length < 12) continue;
    const [left, top, width, height, conf] = [6, 7, 8, 9, 10].map((index) => Number(cols[index]));
    const word = normalizeWords(cols[11]).join("");
    // Palavra de verdade: 3+ letras e confiança mínima (ruído de textura vira "ii", "—", "~").
    if (!/[a-z]{3,}/.test(word) || !(conf >= 55)) continue;
    boxes.push({ word, x: left, y: top, w: width, h: height });
  }
  return boxes;
}

/** Palavras cuja caixa está (pelo centro) dentro da região — { count, words } (até 12 para o registro). */
export function wordsInRegion(boxes, region) {
  if (!Array.isArray(boxes) || !region) return { count: 0, words: [] };
  const inside = boxes.filter((box) => {
    const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
    return cx >= region.x && cx <= region.x + region.w && cy >= region.y && cy <= region.y + region.h;
  });
  return { count: inside.length, words: inside.slice(0, 12).map((box) => box.word) };
}

/**
 * FRASE DA INTERFACE (08/12/2026, composição livre): caixa (px da captura) da sequência de palavras lidas na mesma linha
 * que cobre a frase (tolerante a uma letra trocada). undefined = a captura não mostra a frase — o Diretor pediu um texto
 * que a tela real não tem (não se inventa interface). `boxes` = ocrWordBoxes.
 */
/** Palavra lida (a) equivale à pedida (b): igual, uma letra trocada/faltando, ou a pedida sem a última letra (plural/OCR). */
export const sameWord = (a, b) => a === b || close(a, b) || (b.length >= 5 && a.startsWith(b.slice(0, -1)) && a.length <= b.length + 1);

export function locatePhrase(boxes, phrase) {
  const wanted = normalizeWords(phrase).filter((word) => word.length >= 3);
  if (!wanted.length || !Array.isArray(boxes) || !boxes.length) return undefined;
  const near = sameWord;
  let best;
  // A sequência pode começar por QUALQUER palavra da frase (09/12/2026, RA-NOVA-2026-040: o OCR do botão leu "Ver" com
  // confiança 50 < 55 e a frase "Ver lista de presentes" sumiu inteira, embora "lista presentes" estivesse lá). O mínimo de
  // 60% das palavras, em ordem e na mesma linha, continua valendo.
  for (const [index, first] of boxes.entries()) {
    const start = wanted.findIndex((word) => near(first.word, word));
    if (start < 0 || start > wanted.length - Math.ceil(wanted.length * 0.6)) continue;
    let box = { x: first.x, y: first.y, w: first.w, h: first.h };
    let hits = 1;
    let cursor = index;
    for (const word of wanted.slice(start + 1)) {
      const nextIndex = boxes.findIndex((candidate, at) => at > cursor && at <= cursor + 3 && near(candidate.word, word) && Math.abs(candidate.y + candidate.h / 2 - (box.y + box.h / 2)) < Math.max(box.h, candidate.h) * 2.2);
      if (nextIndex < 0) continue;
      const next = boxes[nextIndex];
      box = { x: Math.min(box.x, next.x), y: Math.min(box.y, next.y), w: Math.max(box.x + box.w, next.x + next.w) - Math.min(box.x, next.x), h: Math.max(box.y + box.h, next.y + next.h) - Math.min(box.y, next.y) };
      hits += 1;
      cursor = nextIndex;
    }
    if (hits / wanted.length >= 0.6 && (!best || hits > best.hits)) best = { box, hits };
  }
  return best?.box;
}

/** Mínimo de palavras legíveis para um trecho de captura contar como INTERFACE (não só foto ou fundo). */
export const MIN_INTERFACE_WORDS = 4;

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
export async function ocrCheck(file, { title, body, priceCents, quote, extra = [] } = {}) {
  if (!(await ocrAvailable())) return { available: false };
  const read = await ocrRead(file);
  const prices = pricesIn(read.text);
  return {
    available: true,
    title: title ? coverage(read, title) : undefined,
    body: body ? coverage(read, body) : undefined,
    prices,
    ...(priceCents ? { priceFound: prices.includes(priceCents) } : {}),
    // Trecho citado por um revisor e textos exigidos pela pauta (06/12/2026): fração das palavras lidas na arte.
    ...(quote ? { quote: coverage(read, quote) } : {}),
    ...(extra.length ? { extra: extra.map((text) => coverage(read, text)) } : {}),
  };
}

/**
 * LEITURA DA CAPTURA INTEIRA para qualificar o ativo (07/12/2026, prova PBC-020: o Diretor escolheu um gráfico em que
 * "hoje" era igual ao menor preço para perguntar "quanto acima do menor?" — a tela não demonstrava a mensagem). Linhas
 * como o OCR as lê (segmentação automática), sem interpretação.
 */
export async function ocrLines(file, { timeout = 60000 } = {}) {
  if (!(await ocrAvailable())) return undefined;
  // Falha da leitura (tempo, erro) LANÇA: quem chama distingue "não leu" de "leu e não há números" (07/12/2026).
  const text = await runStrict(file, 3, timeout);
  return text.split("\n").map((line) => line.replace(/\s+/g, " ").trim()).filter((line) => line.length >= 2);
}

/**
 * LEITURA DE TEXTO DE DISPLAY (09/12/2026, prova CMKV-030): uma leitura só (modo 3, escala original) não lia o título
 * grande sobre a foto. Lê a UNIÃO de variantes preparadas no contêiner (ampliada em cinza, invertida e faixas/regiões —
 * imgtool "ocrprep") nos modos 6 e 11, três por vez. Devolve o texto unido (ou undefined sem OCR). Só serve para
 * CONFIRMAR palavras: o que não for lido fica pendente da leitura visual, nunca vira erro de grafia aqui.
 */
export async function ocrReadVariants(files, { psms = [11, 6], parallel = 3 } = {}) {
  if (!(await ocrAvailable())) return undefined;
  const jobs = files.flatMap((file) => psms.map((psm) => ({ file, psm })));
  const out = [];
  for (let start = 0; start < jobs.length; start += parallel) {
    out.push(...await Promise.all(jobs.slice(start, start + parallel).map(({ file, psm }) => run(file, psm))));
  }
  return out.join("\n");
}

const numericLine = (line) => /\d/.test(line ?? "") && /[\p{L}$%]/u.test(line ?? "");
// Rótulo curto sem número ("hoje · menor", "MENOR MÉDIA MAIOR"): é ele que diz O QUE o número ao lado é.
const labelLine = (line) => typeof line === "string" && line.length <= 40 && !/\d/.test(line) && /\p{L}{3,}/u.test(line);

/**
 * Linhas com número (preço, %, data, quantidade) e os RÓTULOS colados a elas (linha anterior/seguinte curta, sem número).
 * Prova PBC-020 (07/12/2026): "hoje · menor" ficava de fora por não ter dígito — e era exatamente o que a tela afirmava.
 * Até `max`, sem repetir, na ordem da tela.
 */
export function factLines(lines, max = 18) {
  const list = lines ?? [];
  const out = [];
  for (const [index, line] of list.entries()) {
    if (!numericLine(line) && !(labelLine(line) && (numericLine(list[index - 1]) || numericLine(list[index + 1])))) continue;
    const clean = line.slice(0, 90);
    if (!out.includes(clean)) out.push(clean);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Bloco do pedido ao Diretor: o que cada tela real MOSTRA (lido), e a regra genérica de qualificação — o ativo só prova a
 * mensagem se demonstra o que o texto afirma. Nada é inferido nem inventado: são as linhas lidas, com o aviso de que o
 * OCR erra. `readings` = [{ key, lines, prices }].
 */
export function assetReadingLines(readings) {
  const useful = (readings ?? []).filter((item) => item.lines?.length);
  // Tela que NÃO foi lida (falha da leitura, não "sem números"): o Diretor sabe que ela não tem leitura conferida.
  const unread = (readings ?? []).filter((item) => item.status === "falhou" || item.status === "sem_imagem");
  if (!useful.length && !unread.length) return [];
  return [
    `O QUE CADA TELA REAL MOSTRA DE FATO (leitura automática da captura INTEIRA: linhas com números e os rótulos junto deles, como aparecem na tela; o OCR pode errar letras — confira na imagem):`,
    ...useful.map((item) => `- ${item.key}: ${item.lines.map((line) => `"${line}"`).join(" · ")}`),
    ...unread.map((item) => `- ${item.key}: NÃO LIDA (${item.status === "sem_imagem" ? "captura indisponível" : "a leitura falhou"}) — só use esta tela para provar um valor ou rótulo que você mesmo leia, nítido, na miniatura.`),
    `QUALIFIQUE O ATIVO ANTES DE USÁ-LO: uma tela (ou o trecho escolhido) só prova a mensagem se o que ela MOSTRA demonstra o que o texto afirma — se o texto fala de diferença, economia, queda, alta, ranking ou resultado, os valores e rótulos visíveis no trecho precisam mostrar exatamente isso (não o contrário, nem um caso neutro). Se nenhuma tela anexada demonstra a afirmação, mude a abordagem (outra tela, outro ângulo verdadeiro da mesma pauta, ou tipografia sem a prova) e diga em layout.rationale qual valor/rótulo da tela sustenta o texto. Nunca afirme o que a tela não mostra e nunca invente número, preço, percentual ou resultado que não esteja lido aqui ou nos fatos verificados.`,
  ];
}
