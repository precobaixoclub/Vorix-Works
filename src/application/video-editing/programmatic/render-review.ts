/**
 * REVISÃO MEDIDA DO VÍDEO RENDERIZADO (sem IA, pura — copiada ao piloto). Entradas medidas no contêiner isolado:
 * - movimento quadro a quadro e mudança em relação a 1 s antes (miniatura 16×16 cinza do MP4 final);
 * - layout REAL do DOM renderizado a cada 0,5 s (caixas de texto visíveis, fonte efetiva, opacidade) — registrado pela
 *   raiz do kit (código da Vorix), não pela IA;
 * - tempos da fala (Whisper) e das cenas.
 *
 * O "trecho parado" deixa de ser um número único: cada pausa é CLASSIFICADA.
 * - pausa curta (≤ 2 s) e pausa de leitura (o texto visível pede o tempo; ou a voz fala sobre a imagem) → aceitas;
 * - tela estática excessiva (passa do tempo de leitura) → reprovada;
 * - encerramento prolongado (sobra depois da última palavra) → reprovado;
 * - falta de progressão (muito tempo sem informação nova, mesmo com algo se mexendo) → reprovada;
 * - animação decorativa sem propósito → NÃO é medível: fica com a crítica da IA/pessoa (rótulo "manual").
 * Limites fixados em 01/12/2026 ANTES das provas desta rodada (calibração nos vídeos anteriores):
 * novidade visual = mudança média ≥ 10 (0–255) contra 1 s antes (troca de conteúdo medida 13–130; deriva/movimento 0,6–9).
 */
export const PACING = {
  stillThreshold: 0.2,
  minStill: 0.7,
  shortHold: 2.0,
  readingWordsPerSecond: 3,
  readingBase: 0.8,
  readingMax: 4.0,
  speechCoverForHold: 0.5,
  endingMax: 2.0,
  noveltyChange: 10,
  maxProgressionGap: 5.0,
} as const;

/** Zonas cobertas pela interface dos apps em 9:16 (Reels/TikTok/Shorts), em fração do quadro. */
export const SAFE_AREA = { top: 0.1, bottom: 0.18, side: 0.05, rightRail: { x: 0.88, from: 0.45, to: 0.85 } } as const;
export const MIN_FONT_PX = { fail: 28, warn: 36 } as const;

/** `vis`: fração do texto realmente visível (recortes de overflow, clip-path e borda do quadro), medida pela sonda. */
/** `visible`: parte do texto que NÃO está escondida por máscara/recorte (só quando parcial) — zona e área segura usam ela. */
export type LayoutItem = { text: string; x: number; y: number; w: number; h: number; fs: number; o: number; vis?: number; z?: number; visible?: { x: number; y: number; w: number; h: number } };
type Box = { x: number; y: number; w: number; h: number };
export type LayoutImage = Box & { src: string; o: number; z?: number; clip?: Box; /** Desfoque (px): ≥ 12 = fundo fotográfico, não produto. */ blur?: number;
  /** Caminho no DOM, tamanho natural do arquivo e o APARELHO/moldura que envolve a imagem (caixa inteira, sem recorte; `up` = níveis acima da imagem). */
  p?: string; nw?: number; nh?: number; dev?: Box & { up: number; p?: string } };
/** Bloco de cor SÓLIDA (≥ 1,5% do quadro) — base para detectar região opaca indevida sobre o produto. */
export type LayoutBlock = Box & { o: number; z?: number; color?: string };
export type LayoutSample = { t: number; items: LayoutItem[]; imgs?: LayoutImage[]; blocks?: LayoutBlock[] };
export type Word = { start: number; end: number };
export type SceneSpan = { scene: number; start: number; end: number };

export type PauseKind = "curta" | "leitura" | "fala" | "encerramento" | "estatica-excessiva" | "encerramento-prolongado";
export type Pause = { at: number; seconds: number; kind: PauseKind; ok: boolean; words: number; allowed: number; scene?: number };
export type PacingReview = {
  pauses: Pause[];
  ending: { tail: number; ok: boolean; basis: "fala" | "ultima-cena" | "nao-medido" };
  progression: { maxGap: number; at: number; ok: boolean; measured: boolean };
};

const round = (n: number) => +n.toFixed(2);
const wordsIn = (text: string) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

export function stillSegments(motion: readonly number[], fps: number, threshold: number = PACING.stillThreshold, min: number = PACING.minStill): { at: number; seconds: number }[] {
  const out: { at: number; seconds: number }[] = [];
  let start = -1;
  for (let i = 1; i <= motion.length; i += 1) {
    const still = i < motion.length && motion[i]! < threshold;
    if (still && start < 0) start = i;
    if (!still && start >= 0) { if ((i - start) / fps >= min) out.push({ at: round(start / fps), seconds: round((i - start) / fps) }); start = -1; }
  }
  return out;
}

/** Palavras de texto visível (opacidade ≥ 0,6) na amostra de layout mais próxima dentro do trecho. */
function visibleWordsDuring(layout: readonly LayoutSample[] | undefined, from: number, to: number): number {
  if (!layout?.length) return 0;
  const inside = layout.filter((s) => s.t >= from - 0.05 && s.t <= to + 0.05);
  const samples = inside.length ? inside : [layout.reduce((a, b) => (Math.abs(b.t - from) < Math.abs(a.t - from) ? b : a))];
  return Math.max(...samples.map((s) => s.items.filter((i) => i.o >= 0.6).reduce((n, i) => n + wordsIn(i.text), 0)));
}

function speechCover(words: readonly Word[] | undefined, from: number, to: number): number {
  if (!words?.length || to <= from) return 0;
  let covered = 0;
  for (const w of words) covered += Math.max(0, Math.min(to, w.end + 0.25) - Math.max(from, w.start));
  return Math.min(1, covered / (to - from));
}

export function reviewPacing(input: { motion: readonly number[]; change1s?: readonly number[]; fps: number; seconds: number; words?: readonly Word[]; sceneTimes?: readonly SceneSpan[]; layout?: readonly LayoutSample[] }): PacingReview {
  const { fps, seconds } = input;
  const lastWord = input.words?.length ? Math.max(...input.words.map((w) => w.end)) : undefined;
  // Sem fala, o fecho é a última cena — só quando há cenas de verdade (com uma cena só, o vídeo inteiro não é "fecho").
  const lastScene = input.sceneTimes && input.sceneTimes.length >= 2 ? input.sceneTimes[input.sceneTimes.length - 1]! : undefined;
  const endingStart = lastWord ?? lastScene?.start;
  const pauses: Pause[] = stillSegments(input.motion, fps).map((s) => {
    const end = s.at + s.seconds;
    const scene = input.sceneTimes?.find((t) => s.at >= t.start - 0.05 && s.at < t.end)?.scene;
    const words = visibleWordsDuring(input.layout, s.at, end);
    const reading = Math.min(PACING.readingMax, PACING.readingBase + words / PACING.readingWordsPerSecond);
    const base = { at: s.at, seconds: s.seconds, words, ...(scene !== undefined ? { scene } : {}) };
    // Encerramento: a pausa começa depois da última palavra (ou na última cena sem fala) e vai até o fim.
    if (endingStart !== undefined && s.at >= endingStart - 0.2 && end >= seconds - 1 / fps - 0.05) {
      return { ...base, kind: s.seconds <= PACING.endingMax ? "encerramento" : "encerramento-prolongado", ok: s.seconds <= PACING.endingMax, allowed: PACING.endingMax };
    }
    // Cartela final que entra DURANTE a fala da chamada e vai até o fim: a parte falada vale como leitura (até o máximo)
    // e a sobra depois da última palavra, como encerramento. Antes virava "tela estática excessiva" (02/12/2026: CMKV,
    // 4,3 s com a locução do CTA por cima). Passou de qualquer um dos limites, continua reprovada.
    if (lastWord !== undefined && s.at < lastWord - 0.2 && end >= seconds - 1 / fps - 0.05) {
      const spoken = lastWord - s.at;
      const ok = spoken <= PACING.readingMax && seconds - lastWord <= PACING.endingMax + 0.3;
      return { ...base, kind: ok ? "encerramento" : "estatica-excessiva", ok, allowed: round(PACING.readingMax + PACING.endingMax) };
    }
    if (s.seconds <= PACING.shortHold) return { ...base, kind: "curta", ok: true, allowed: PACING.shortHold };
    if (s.seconds <= reading) return { ...base, kind: "leitura", ok: true, allowed: round(reading) };
    if (speechCover(input.words, s.at, end) >= PACING.speechCoverForHold && s.seconds <= PACING.readingMax) return { ...base, kind: "fala", ok: true, allowed: PACING.readingMax };
    return { ...base, kind: "estatica-excessiva", ok: false, allowed: round(Math.max(PACING.shortHold, reading)) };
  });
  const tail = endingStart !== undefined ? round(seconds - endingStart) : 0;
  const ending = { tail, ok: endingStart === undefined || tail <= (lastWord !== undefined ? PACING.endingMax + 0.3 : 4), basis: (lastWord !== undefined ? "fala" : lastScene ? "ultima-cena" : "nao-medido") as PacingReview["ending"]["basis"] };
  // Progressão: novidade = troca visual grande (contra 1 s antes) OU texto novo visível. Movimento contínuo NÃO conta.
  let progression = { maxGap: 0, at: 0, ok: true, measured: false };
  if (input.change1s?.length) {
    const events: number[] = [0];
    for (let i = fps; i < input.change1s.length; i += 1) if (input.change1s[i]! >= PACING.noveltyChange && input.change1s[i - 1]! < PACING.noveltyChange) events.push((i - fps) / fps);
    if (input.layout?.length) {
      const seen = new Set<string>();
      for (const s of input.layout) for (const it of s.items) {
        const key = it.text.trim().toLowerCase();
        if (it.o >= 0.6 && key && !seen.has(key)) { seen.add(key); events.push(s.t); }
      }
    }
    events.push(endingStart !== undefined ? Math.min(seconds, endingStart + PACING.endingMax) : seconds);
    events.sort((a, b) => a - b);
    let maxGap = 0, at = 0;
    for (let i = 1; i < events.length; i += 1) if (events[i]! - events[i - 1]! > maxGap) { maxGap = events[i]! - events[i - 1]!; at = events[i - 1]!; }
    progression = { maxGap: round(maxGap), at: round(at), ok: maxGap <= PACING.maxProgressionGap, measured: true };
  }
  return { pauses, ending, progression };
}

export type LayoutReview = {
  measured: boolean;
  samples: number;
  unsafe: { t: number; text: string; zone: string }[];
  overflow: { t: number; text: string }[];
  minFont: { px: number; text: string; t: number } | null;
  overlaps: { t: number; a: string; b: string }[];
  /** Sobreposição que PERSISTE ≥ 2 amostras seguidas (≈1 s): texto escondido por texto. Troca de título na transição não entra. */
  persistentOverlaps: { t: number; a: string; b: string; seconds: number }[];
};

const W = 1080, H = 1920;
function zoneOf(item: LayoutItem): string | null {
  const tol = 6;
  // Texto entrando por máscara: o que fica escondido não está "na zona da interface" — mede-se a parte visível.
  const i = item.visible && item.visible.w > 0 && item.visible.h > 0 ? item.visible : item;
  if (i.y < SAFE_AREA.top * H - tol) return "topo";
  if (i.y + i.h > (1 - SAFE_AREA.bottom) * H + tol) return "base";
  if (i.x < SAFE_AREA.side * W - tol || i.x + i.w > (1 - SAFE_AREA.side) * W + tol) return "lateral";
  const r = SAFE_AREA.rightRail;
  if (i.x + i.w > r.x * W + tol && i.y + i.h > r.from * H && i.y < r.to * H) return "coluna de botões";
  return null;
}

/** Layout medido nos quadros renderizados: área segura, texto cortado, fonte mínima e sobreposição de textos. */
export function reviewLayout(layout: readonly LayoutSample[] | undefined): LayoutReview {
  if (!layout?.length) return { measured: false, samples: 0, unsafe: [], overflow: [], minFont: null, overlaps: [], persistentOverlaps: [] };
  const unsafe: LayoutReview["unsafe"] = [], overflow: LayoutReview["overflow"] = [], overlaps: LayoutReview["overlaps"] = [];
  let minFont: LayoutReview["minFont"] = null;
  const sampleStep = layout.length > 1 ? Math.max(0.03, Math.min(0.5, layout[1]!.t - layout[0]!.t)) : 0.5;
  // Persistência por TEMPO (≥ 0,45 s): vale igual a 2, 10 ou 30 medições por segundo e na prévia irregular.
  const persistent = new Map<string, { since: number; n: number; hit: boolean }>();
  const lasts = (key: string, t: number): boolean => {
    const r = persistent.get(key) ?? { since: t, n: 0, hit: false };
    r.n += 1; persistent.set(key, r);
    if (r.hit || r.n < 2 || t - r.since < 0.45) return false;
    r.hit = true; return true;
  };
  const overlapRun = new Map<string, { since: number; n: number }>();
  const persistentOverlaps: LayoutReview["persistentOverlaps"] = [];
  for (const s of layout) {
    // Texto ainda escondido pela máscara (nada visível) não está na tela: não conta em zona, quadro nem sobreposição.
    const vis = s.items.filter((i) => i.o >= 0.6 && i.w > 2 && i.h > 2 && (i.vis ?? 1) > 0.05 && wordsIn(i.text) > 0);
    for (const i of vis) {
      // Fora do quadro: só o que o espectador veria (não mascarado) e que PERSISTE ≥ 2 amostras — o empurrão de uma
      // transição atravessa a borda por alguns quadros e não é defeito.
      const out = (i.x < -4 || i.y < -4 || i.x + i.w > W + 4 || i.y + i.h > H + 4) && (i.vis === undefined || i.vis >= 0.08);
      const okey = `out|${i.text}`;
      if (out && lasts(okey, s.t)) overflow.push({ t: s.t, text: i.text.slice(0, 40) });
      const zone = zoneOf(i);
      // Só conta texto que fica na zona por ≥ 2 amostras seguidas (≈1 s): entrada/saída animada atravessa a borda.
      const key = `${zone}|${i.text}`;
      if (zone && lasts(key, s.t)) unsafe.push({ t: s.t, text: i.text.slice(0, 40), zone });
      if (i.text.trim().length >= 3 && (!minFont || i.fs < minFont.px)) minFont = { px: Math.round(i.fs), text: i.text.slice(0, 40), t: s.t };
    }
    for (const k of [...persistent.keys()]) if (!vis.some((i) => `${zoneOf(i)}|${i.text}` === k || (k === `out|${i.text}` && (i.x < -4 || i.y < -4 || i.x + i.w > W + 4 || i.y + i.h > H + 4)))) persistent.delete(k);
    const seen = new Set<string>();
    for (let a = 0; a < vis.length; a += 1) for (let b = a + 1; b < vis.length; b += 1) {
      const A = vis[a]!, B = vis[b]!;
      const ix = Math.max(0, Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x)), iy = Math.max(0, Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y));
      if (ix * iy > 0.3 * Math.min(A.w * A.h, B.w * B.h)) {
        overlaps.push({ t: s.t, a: A.text.slice(0, 30), b: B.text.slice(0, 30) });
        const key = `${A.text.slice(0, 30)}|${B.text.slice(0, 30)}`;
        seen.add(key);
        const run = overlapRun.get(key) ?? { since: s.t, n: 0 };
        run.n += 1; overlapRun.set(key, run);
        let rec = persistentOverlaps.find((o) => `${o.a}|${o.b}` === key && o.t === run.since);
        if (!rec && run.n >= 2 && s.t - run.since >= 0.3) { rec = { t: run.since, a: A.text.slice(0, 30), b: B.text.slice(0, 30), seconds: 0 }; persistentOverlaps.push(rec); }
        if (rec) rec.seconds = +(s.t - run.since + sampleStep).toFixed(2);
      }
    }
    for (const k of [...overlapRun.keys()]) if (!seen.has(k)) overlapRun.delete(k);
  }
  return { measured: true, samples: layout.length, unsafe, overflow, minFont, overlaps, persistentOverlaps };
}

// ------------------------------------------------------------------------------- texto VISÍVEL nos quadros renderizados
export type TextReview = {
  measured: boolean;
  /** Código interno/SKU/identificador visível na tela (não pedido pela ideia). */
  codes: { t: number; text: string }[];
  /** Texto cortado por máscara/borda que PERSISTE ≥ 1 s (entrada animada não conta). */
  clipped: { t: number; text: string; vis: number; seconds: number }[];
  /** Palavra incompleta parada na tela (máquina de escrever interrompida, rótulo truncado) por ≥ 1 s. */
  partial: { t: number; text: string; full: string; seconds: number }[];
  /** Fecho: chamada e marca/logo visíveis nos últimos segundos. */
  ending: { cta: boolean; brand: boolean; checkedFrom: number };
  /** Logo oficial cortado pela borda do quadro (≥ 2 amostras). */
  logoClipped?: { t: number; src: string; visible: number }[];
};
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
/** Padrões de identificador interno: códigos numéricos longos, SKU/ref/código explícitos (independe da marca). */
export const INTERNAL_CODE_RE = /\b\d{5,}\b|\b(?:sku|ref\.?|c[oó]d(?:igo)?\.?|modelo)\s*[#:nº°.-]*\s*\d{3,}\b/i;

/**
 * O QUE O ESPECTADOR LÊ, medido no DOM de cada quadro amostrado (não no roteiro nem no código): códigos internos,
 * texto cortado, palavra incompleta e presença de chamada + marca no fecho.
 */
export function reviewText(layout: readonly LayoutSample[] | undefined, ctx: { seconds: number; cta?: string; brand?: string; logoFiles?: readonly string[]; internalCodes?: readonly string[]; allowCodes?: boolean }): TextReview {
  const empty: TextReview = { measured: false, codes: [], clipped: [], partial: [], ending: { cta: false, brand: false, checkedFrom: 0 } };
  if (!layout?.length) return empty;
  const step = layout.length > 1 ? Math.max(0.05, Math.min(0.5, layout[1]!.t - layout[0]!.t)) : 0.5;
  const minRun = Math.max(2, Math.ceil(1 / step));
  const codes: TextReview["codes"] = [], clipped: TextReview["clipped"] = [], partial: TextReview["partial"] = [];
  const seenCode = new Set<string>();
  const clipRun = new Map<string, { since: number; n: number; vis: number }>();
  const allTexts = layout.flatMap((s) => s.items.map((i) => i.text.trim()));
  const internal = (ctx.internalCodes ?? []).filter((c) => c.length >= 3);
  for (const s of layout) {
    const vis = s.items.filter((i) => i.o >= 0.6 && i.w > 2 && i.h > 2);
    const clipKeys = new Set<string>();
    for (const i of vis) {
      const txt = i.text.trim();
      if (!ctx.allowCodes && (INTERNAL_CODE_RE.test(txt) || internal.some((c) => txt.includes(c))) && !seenCode.has(txt)) { seenCode.add(txt); codes.push({ t: s.t, text: txt.slice(0, 40) }); }
      if (i.vis !== undefined && i.vis > 0.08 && i.vis < 0.9 && wordsIn(txt) > 0) {
        const key = txt.slice(0, 40);
        clipKeys.add(key);
        const run = clipRun.get(key) ?? { since: s.t, n: 0, vis: i.vis };
        run.n += 1; run.vis = Math.min(run.vis, i.vis); clipRun.set(key, run);
        if (run.n === minRun) clipped.push({ t: run.since, text: key, vis: run.vis, seconds: 0 });
        const rec = clipped.find((c) => c.text === key && c.t === run.since);
        if (rec) rec.seconds = +(s.t - run.since + step).toFixed(2);
      }
    }
    for (const k of [...clipRun.keys()]) if (!clipKeys.has(k)) clipRun.delete(k);
  }
  // Palavra incompleta: um texto curto que é PREFIXO de um texto mais longo mostrado no vídeo e fica parado ≥ 1 s.
  const prefixRun = new Map<string, { since: number; n: number; full: string }>();
  for (const s of layout) {
    const here = new Set<string>();
    for (const i of s.items.filter((x) => x.o >= 0.6)) {
      const txt = i.text.trim();
      if (txt.length < 2 || txt.length > 40) continue;
      const full = allTexts.find((o) => o.length > txt.length + 1 && o.startsWith(txt) && /[\p{L}\d]/u.test(o[txt.length]!) && /[\p{L}\d]$/u.test(txt));
      if (!full) continue;
      here.add(txt);
      const run = prefixRun.get(txt) ?? { since: s.t, n: 0, full };
      run.n += 1; prefixRun.set(txt, run);
      if (run.n === minRun) partial.push({ t: run.since, text: txt, full: full.slice(0, 40), seconds: 0 });
      const rec = partial.find((p) => p.text === txt && p.t === run.since);
      if (rec) rec.seconds = +(s.t - run.since + step).toFixed(2);
    }
    for (const k of [...prefixRun.keys()]) if (!here.has(k)) prefixRun.delete(k);
  }
  // Fecho: nos últimos 2,5 s, a chamada (≥ 60% das palavras) e a marca (nome escrito ou arquivo de logo visível).
  const from = Math.max(0, ctx.seconds - 2.5);
  const tail = layout.filter((s) => s.t >= from);
  const tailText = norm(tail.flatMap((s) => s.items.filter((i) => i.o >= 0.6 && (i.vis ?? 1) >= 0.9).map((i) => i.text)).join(" "));
  const ctaWords = norm(ctx.cta ?? "").split(" ").filter((w) => w.length > 2);
  const cta = !ctaWords.length || ctaWords.filter((w) => tailText.includes(w)).length >= Math.ceil(ctaWords.length * 0.6);
  const logos = new Set((ctx.logoFiles ?? []).map((f) => f.toLowerCase()));
  const brand = (!!ctx.brand && tailText.includes(norm(ctx.brand))) || tail.some((s) => (s.imgs ?? []).some((im) => logos.has(im.src.toLowerCase()) && im.o >= 0.6 && im.w >= 200)) || !ctx.brand;
  // Logo cortado pela borda (a marca nunca sai pela metade): fração da imagem dentro do quadro, persistente.
  const logoClipped: NonNullable<TextReview["logoClipped"]> = [];
  let logoRun = 0;
  for (const s of layout) {
    const cut = (s.imgs ?? []).find((im) => logos.has(im.src.toLowerCase()) && im.o >= 0.6 && im.w > 0 && ((Math.min(1080, im.x + im.w) - Math.max(0, im.x)) * (Math.min(1920, im.y + im.h) - Math.max(0, im.y))) / (im.w * im.h) < 0.97);
    logoRun = cut ? logoRun + 1 : 0;
    if (cut && logoRun === 2 && logoClipped.length < 2) logoClipped.push({ t: s.t, src: cut.src, visible: +(((Math.min(1080, cut.x + cut.w) - Math.max(0, cut.x)) * (Math.min(1920, cut.y + cut.h) - Math.max(0, cut.y))) / (cut.w * cut.h)).toFixed(2) });
  }
  return { measured: true, codes, clipped, partial, ending: { cta, brand, checkedFrom: round(from) }, logoClipped };
}

/**
 * OCUPAÇÃO do quadro (medida no DOM): maior faixa horizontal sem imagem nem texto visível. Faixa vazia ≥ 40% da altura
 * em 2 amostras seguidas = "metade da tela vazia" (fundo liso conta como vazio; foto em tela cheia ocupa tudo).
 */
export function emptyBands(layout: readonly LayoutSample[] | undefined, minShare = 0.4): { t: number; from: number; to: number; share: number }[] {
  if (!layout?.length) return [];
  const H = 1920, out: { t: number; from: number; to: number; share: number }[] = [];
  let prev: { from: number; to: number } | undefined;
  for (const s of layout) {
    const boxes = [...(s.imgs ?? []).filter((i) => i.o >= 0.3 && i.w >= 200), ...s.items.filter((i) => i.o >= 0.6)].map((b) => [Math.max(0, b.y), Math.min(H, b.y + b.h)] as const).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
    let cursor = 0, best = { from: 0, to: 0 };
    for (const [a, b] of boxes) { if (a - cursor > best.to - best.from) best = { from: cursor, to: a }; cursor = Math.max(cursor, b); }
    if (H - cursor > best.to - best.from) best = { from: cursor, to: H };
    const share = (best.to - best.from) / H;
    // Desconta as zonas do app (topo 10%, base 18%): vazio útil só dentro da área de conteúdo.
    const useful = Math.max(0, Math.min(best.to, H * 0.82) - Math.max(best.from, H * 0.1)) / H;
    if (useful >= minShare && prev && Math.min(prev.to, best.to) - Math.max(prev.from, best.from) > H * 0.2) out.push({ t: s.t, from: Math.round(best.from), to: Math.round(best.to), share: +share.toFixed(2) });
    prev = useful >= minShare ? best : undefined;
  }
  return out.filter((b, i, all) => i === 0 || b.t - all[i - 1]!.t > 1.5).slice(0, 3);
}

// ------------------------------------------------------------------------- OBSTRUÇÃO do produto (quadros renderizados)
const inter = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const crop = (a: Box, b?: Box): Box => { if (!b) return a; const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y); return { x, y, w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y) }; };
export type ProductMaterial = { file: string; kind: string; print?: { x: number; y: number; w: number; h: number } };
export type Obstruction = { t: number; kind: "bloco opaco" | "logo" | "texto"; what: string; cover: number; seconds: number };
/**
 * O que COBRE o produto (estampa) nos quadros renderizados: bloco opaco (≥ 20%), logo (≥ 10%) ou texto (≥ 35% da
 * estampa visível) DESENHADO POR CIMA (ordem de empilhamento). Degradês, translúcidos, rótulos pequenos e texto
 * encostado no produto são sobreposições intencionais e não contam. Só o que persiste ≥ 1 s.
 */
export function reviewObstruction(layout: readonly LayoutSample[] | undefined, materials: readonly ProductMaterial[]): Obstruction[] {
  if (!layout?.length || !materials.length) return [];
  const byFile = new Map(materials.map((m) => [m.file.toLowerCase(), m]));
  const step = layout.length > 1 ? Math.max(0.05, Math.min(0.5, layout[1]!.t - layout[0]!.t)) : 0.5;
  const minRun = Math.max(2, Math.ceil(1 / step));
  const runs = new Map<string, { since: number; n: number; cover: number }>();
  const out: Obstruction[] = [];
  for (const s of layout) {
    const seen = new Set<string>();
    for (const im of s.imgs ?? []) {
      const m = byFile.get(im.src.toLowerCase());
      if (!m || im.o < 0.5 || (im.blur ?? 0) >= 12 || (m.kind !== "photo" && m.kind !== "print_cutout" && m.kind !== "detail" && m.kind !== "product_cutout")) continue;
      const pr = m.kind === "photo" && m.print ? { x: im.x + m.print.x * im.w, y: im.y + m.print.y * im.h, w: m.print.w * im.w, h: m.print.h * im.h }
        : m.kind === "detail" ? { x: im.x + im.w * 0.2, y: im.y + im.h * 0.2, w: im.w * 0.6, h: im.h * 0.6 } : { x: im.x, y: im.y, w: im.w, h: im.h };
      const vis = crop(crop(pr, im.clip), { x: 0, y: 0, w: 1080, h: 1920 });
      const area = vis.w * vis.h;
      if (area < 1080 * 1920 * 0.01) continue;
      const above = (z?: number) => (z ?? 0) > (im.z ?? 0);
      const check = (kind: Obstruction["kind"], what: string, box: Box, z: number | undefined, min: number) => {
        if (!above(z)) return;
        const cover = inter(vis, box) / area;
        if (cover < min) return;
        const key = `${kind}|${what}|${im.src}`;
        seen.add(key);
        const run = runs.get(key) ?? { since: s.t, n: 0, cover };
        run.n += 1; run.cover = Math.max(run.cover, cover); runs.set(key, run);
        if (run.n === minRun) out.push({ t: run.since, kind, what, cover: +run.cover.toFixed(2), seconds: 0 });
        const rec = out.find((o) => o.kind === kind && o.what === what && o.t === run.since);
        if (rec) { rec.seconds = +(s.t - run.since + step).toFixed(2); rec.cover = +run.cover.toFixed(2); }
      };
      for (const b of s.blocks ?? []) if (b.o >= 0.6) check("bloco opaco", b.color ?? "cor sólida", b, b.z, 0.2);
      for (const lg of s.imgs ?? []) if (byFile.get(lg.src.toLowerCase())?.kind === "logo" && lg.o >= 0.6) check("logo", lg.src, crop(lg, lg.clip), lg.z, 0.1);
      for (const it of s.items) if (it.o >= 0.6 && (it.vis ?? 1) > 0.5) {
        // Texto SOBRE o desenho: cobre ≥ 35% da estampa, ou ≥ 25% do próprio texto está em cima dela (gancho em macro).
        const box = it.visible && it.visible.w > 0 ? it.visible : it;
        const inside = inter(vis, box) / Math.max(1, box.w * box.h);
        // Rótulo curto (A, B, 1) sobre o produto é intencional.
        check("texto", it.text.slice(0, 30), box, it.z, inside >= 0.25 && it.text.trim().length >= 4 ? 0.01 : 0.35);
      }
    }
    for (const k of [...runs.keys()]) if (!seen.has(k)) runs.delete(k);
  }
  return out.slice(0, 5);
}
export const obstructionProblems = (o: readonly Obstruction[]) => o.map((x) => x.kind === "bloco opaco"
  ? `região OPACA (${x.what}) cobre ${Math.round(x.cover * 100)}% do produto/estampa por ${x.seconds}s a partir de ${x.t}s`
  : x.kind === "logo" ? `logo sobreposto ao produto (${Math.round(x.cover * 100)}% da estampa) por ${x.seconds}s a partir de ${x.t}s`
  : `texto "${x.what}" sobre a estampa (${Math.round(x.cover * 100)}% dela) por ${x.seconds}s a partir de ${x.t}s`);

/**
 * ENTRADA DA MARCA no fecho: segundos entre o início da última cena e o 1º quadro com o logo visível. `null` = não
 * medível (amostragem esparsa) ou sem logo. A marca entra COM a virada/impacto, não depois.
 */
export function brandDelay(layout: readonly LayoutSample[] | undefined, lastStart: number | undefined, logoFiles: readonly string[]): number | null {
  if (!layout || layout.length < 8 || lastStart === undefined || !logoFiles.length) return null;
  const logos = new Set(logoFiles.map((f) => f.toLowerCase()));
  const tail = layout.filter((s) => s.t >= lastStart - 1e-6);
  if (tail.length < 4 || tail[1]!.t - tail[0]!.t > 0.2) return null;
  const hit = tail.find((s) => (s.imgs ?? []).some((i) => logos.has(i.src.toLowerCase()) && i.o >= 0.6 && i.w >= 160));
  return hit ? +(hit.t - lastStart).toFixed(2) : null;
}
export const BRAND_DELAY_MAX = 0.4;

export function textProblems(r: TextReview | undefined): string[] {
  if (!r?.measured) return [];
  const out: string[] = [];
  for (const c of r.codes.slice(0, 3)) out.push(`código interno visível na tela: "${c.text}" em ${c.t}s (identificadores, SKU e números de modelo não aparecem para o consumidor)`);
  for (const c of r.clipped.slice(0, 3)) out.push(`texto "${c.text}" cortado (só ${Math.round(c.vis * 100)}% visível) por ${c.seconds}s a partir de ${c.t}s — a máscara/borda corta letras`);
  for (const p of r.partial.slice(0, 3)) out.push(`palavra incompleta "${p.text}" parada por ${p.seconds}s em ${p.t}s (o texto completo é "${p.full}")`);
  for (const l of r.logoClipped ?? []) out.push(`logo oficial CORTADO pela borda do quadro em ${l.t}s (só ${Math.round(l.visible * 100)}% visível)`);
  if (!r.ending.cta) out.push(`a chamada não aparece inteira e legível nos últimos 2,5 s (a partir de ${r.ending.checkedFrom}s)`);
  if (!r.ending.brand) out.push(`a marca (nome ou logo oficial) não aparece no fecho (a partir de ${r.ending.checkedFrom}s)`);
  return out;
}

/** Problemas REPROVADOS pela revisão medida, já em forma de instrução de correção (para a IA e para o relatório). */
export function renderProblems(p: PacingReview, l: LayoutReview): string[] {
  const out: string[] = [];
  for (const x of p.pauses.filter((q) => !q.ok)) {
    out.push(x.kind === "encerramento-prolongado"
      ? `encerramento parado por ${x.seconds}s (máx. ${PACING.endingMax}s depois da última palavra)`
      : `tela estática de ${x.at}s a ${round(x.at + x.seconds)}s (${x.seconds}s; o texto visível pede no máximo ${x.allowed}s de leitura)`);
  }
  if (!p.ending.ok) out.push(`encerramento de ${p.ending.tail}s depois da última palavra (máx. ${PACING.endingMax + 0.3}s)`);
  if (!p.progression.ok) out.push(`${p.progression.maxGap}s sem informação nova a partir de ${p.progression.at}s (máx. ${PACING.maxProgressionGap}s; movimento contínuo não conta)`);
  for (const u of l.unsafe) out.push(`texto "${u.text}" na zona coberta pela interface (${u.zone}) em ${u.t}s`);
  for (const o of l.overflow.slice(0, 3)) out.push(`texto "${o.text}" sai do quadro em ${o.t}s`);
  for (const o of (l.persistentOverlaps ?? []).slice(0, 3)) out.push(`texto "${o.a}" sobreposto a "${o.b}" por ${o.seconds}s a partir de ${o.t}s (um esconde o outro)`);
  if (l.minFont && l.minFont.px < MIN_FONT_PX.fail) out.push(`texto "${l.minFont.text}" com ${l.minFont.px}px (mín. ${MIN_FONT_PX.fail}px em 1080×1920)`);
  return out;
}
