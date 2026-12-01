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

export type LayoutItem = { text: string; x: number; y: number; w: number; h: number; fs: number; o: number };
export type LayoutSample = { t: number; items: LayoutItem[] };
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
  const lastScene = input.sceneTimes?.length ? input.sceneTimes[input.sceneTimes.length - 1]! : undefined;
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
function zoneOf(i: LayoutItem): string | null {
  const tol = 6;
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
  const persistent = new Map<string, number>();
  const overlapRun = new Map<string, { since: number; n: number }>();
  const persistentOverlaps: LayoutReview["persistentOverlaps"] = [];
  for (const s of layout) {
    const vis = s.items.filter((i) => i.o >= 0.6 && i.w > 2 && i.h > 2 && wordsIn(i.text) > 0);
    for (const i of vis) {
      if (i.x < -4 || i.y < -4 || i.x + i.w > W + 4 || i.y + i.h > H + 4) overflow.push({ t: s.t, text: i.text.slice(0, 40) });
      const zone = zoneOf(i);
      // Só conta texto que fica na zona por ≥ 2 amostras seguidas (≈1 s): entrada/saída animada atravessa a borda.
      const key = `${zone}|${i.text}`;
      if (zone) { const n = (persistent.get(key) ?? 0) + 1; persistent.set(key, n); if (n === 2) unsafe.push({ t: s.t, text: i.text.slice(0, 40), zone }); }
      if (i.text.trim().length >= 3 && (!minFont || i.fs < minFont.px)) minFont = { px: Math.round(i.fs), text: i.text.slice(0, 40), t: s.t };
    }
    for (const k of [...persistent.keys()]) if (!vis.some((i) => `${zoneOf(i)}|${i.text}` === k)) persistent.delete(k);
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
        if (run.n === 2) persistentOverlaps.push({ t: run.since, a: A.text.slice(0, 30), b: B.text.slice(0, 30), seconds: 0 });
        const rec = persistentOverlaps.find((o) => `${o.a}|${o.b}` === key && o.t === run.since);
        if (rec) rec.seconds = +(s.t - run.since + 0.5).toFixed(2);
      }
    }
    for (const k of [...overlapRun.keys()]) if (!seen.has(k)) overlapRun.delete(k);
  }
  return { measured: true, samples: layout.length, unsafe, overflow, minFont, overlaps, persistentOverlaps };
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
