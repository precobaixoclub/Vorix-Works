/**
 * ENCAIXE da direção por camadas (F1): transforma a direção da IA em props do Spot (Remotion) com tempos reais.
 *
 * Garante o que é responsabilidade do motor — legibilidade no celular, área segura do Reels, contraste, tempo de
 * leitura, quebra de linha pela largura REAL dos glifos e entrada do texto na palavra falada — CORRIGINDO e
 * registrando em `notes` (nunca vetando a ideia). Movimento/tempo parado não são travas aqui (são contextuais).
 */
import type { AdCopy } from "./ad-copy.js";
import { STAGE_FONTS, type Box, type StageBrand, type StageDirection, type StageLayer, type StageMaterial, type StageShot } from "./stage-direction.js";
import { normWord, speechGuidedTimeline, type TimedWord, type VoiceRun } from "./spot-ui-timeline.js";

export const FRAME = { W: 1080, H: 1920 };
/** Área segura de TEXTO (interface do Reels/TikTok por cima do vídeo). */
export const TEXT_SAFE = { left: 0.05, right: 0.9, top: 0.08, bottom: 0.82 };
const MIN_TITLE = 64, MIN_TEXT = 44;
export type Measure = (fontFamily: string, weight: number, text: string, sizePx: number) => number;

/** Largura aproximada quando não há métrica real (média de glifo ~0,55 em; mais larga em peso alto). */
export const approxMeasure: Measure = (_f, weight, text, size) => text.length * size * 0.55 * (1 + (Math.max(400, weight) - 400) / 400 * 0.12);

export type FitLayer = {
  kind: "text" | "media" | "shape";
  id: string;
  box: Box; // px
  depth: number;
  enter: string; enterFrame: number; exit: string | null; exitFrame: number | null;
  text?: { fill?: { material: string; drift: boolean } | null; lines: string[]; font: string; weight: number; size: number; lineHeight: number; upper: boolean; color: string; align: "left" | "center" | "right"; reveal: string; highlight: { words: string[]; style: string; color: string } | null; plate: string | null; /** Faixa de sombra suave de borda a borda (contraste sobre imagem sem caixa). */ scrim: string | null; wordFrames: (number | null)[] };
  media?: { annotate?: boolean; material: string; fit: "cover" | "contain"; frame: string; focus: Box[]; camera: string; sourceStart: number; freeze: boolean; spotlight: boolean; conceal: Box | null; fromRegion: Box | null };
  shape?: { shape: string; color: string; target: Box | null };
};
export type FitShot = {
  kind: "stage" | string;
  id: string;
  from: number; frames: number;
  background: { kind: string; colors: string[]; material: string | null };
  base: StageShot["base"];
  layers: FitLayer[];
  camera: StageShot["camera"];
  transition: string; transitionFrames: number;
};

const nw = normWord;
const words = (t: string) => t.split(/\s+/).filter(Boolean);
function luminance(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
export const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };

/** Quebra pela largura real; devolve linhas e se coube. */
export function wrapText(text: string, widthPx: number, font: string, weight: number, size: number, measure: Measure): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\n/)) {
    let line = "";
    for (const w of words(paragraph)) {
      const next = line ? `${line} ${w}` : w;
      if (line && measure(font, weight, next, size) > widthPx) { lines.push(line); line = w; } else line = next;
    }
    if (line) lines.push(line);
  }
  return lines;
}

const TRANS_FRAMES: Record<string, number> = { cut: 0, dissolve: 10, push_left: 12, push_up: 12, slide_over: 14, mask_wipe: 14, zoom_through: 12, color_wipe: 16, match: 14, whip: 8 };
const readSeconds = (chars: number) => 0.5 + chars / 17;

export type StageTimeline = { shots: FitShot[]; runs: VoiceRun[]; total: number; notes: string[]; placed: (t: number) => number };

/**
 * Tempos + encaixe. `spoken` = palavras do roteiro alinhadas ao áudio do bloco (mesma ordem do roteiro = beats
 * concatenados). Sem narração, `spoken` vazio e os tempos vêm de `seconds` (com mínimo de leitura).
 */
export function fitStage(input: {
  direction: StageDirection; copy: AdCopy; brand: StageBrand; materials: StageMaterial[]; fps: number;
  spoken: TimedWord[]; blockSeconds: number; narration: boolean; measure?: Measure;
}): StageTimeline {
  const { direction, copy, brand, fps } = input;
  const measure = input.measure ?? approxMeasure;
  const notes: string[] = [];
  const mats = new Map(input.materials.map((m) => [m.id, m]));
  const script = copy.beats.flatMap((b) => words(b.voice));
  // Índice da 1ª palavra de cada beat no roteiro.
  const beatStart = new Map<string, number>();
  let k = 0;
  for (const b of copy.beats) { beatStart.set(b.id, k); k += words(b.voice).length; }
  const beatEnd = (id: string) => (beatStart.get(id) ?? 0) + words(copy.beats.find((b) => b.id === id)?.voice ?? "").length;

  // 1) Tempo mínimo por plano: leitura de todo o texto + mínimo de respiração da peça.
  const minSeconds = direction.shots.map((s) => {
    const chars = s.layers.filter((l) => l.kind === "text").reduce((a, l) => a + (l.text?.length ?? 0), 0);
    const read = chars ? readSeconds(chars) : 0.8;
    return Math.max(s.base?.component === "logo_resolve" ? 2.2 : 0.9, Math.min(4.5, read));
  });

  // 2) Faixas de palavras por plano (beat + cue): planos do mesmo beat dividem o trecho na palavra de cue.
  const ranges: ({ from: number; to: number } | null)[] = direction.shots.map((s) => {
    if (!input.narration || !s.beat || !beatStart.has(s.beat)) return null;
    let from = beatStart.get(s.beat)!;
    const end = beatEnd(s.beat);
    if (s.cue) {
      const target = nw(words(s.cue)[0] ?? "");
      const at = script.slice(from, end).findIndex((w) => nw(w) === target);
      if (at >= 0) from += at; else notes.push(`plano ${s.id}: cue "${s.cue}" não achado na fala; começa no início do beat`);
    }
    return from < end ? { from, to: end } : null;
  });
  // Um plano termina onde o próximo do mesmo beat começa.
  for (let i = 0; i < ranges.length; i += 1) {
    const r = ranges[i];
    if (!r) continue;
    const next = ranges.slice(i + 1).find(Boolean);
    if (next && next.from < r.to) r.to = Math.max(r.from + 1, next.from);
    if (next && next.from <= r.from) { ranges[i] = null; notes.push(`plano ${direction.shots[i]!.id}: cue fora de ordem; sem fala própria`); }
  }

  let shotsAt: number[];
  let runs: VoiceRun[] = [];
  let total: number;
  let placed = (t: number) => t;
  if (input.narration && input.spoken.length) {
    const planned = direction.shots.map((s, i) => ({ kind: "stage", seconds: Math.max(s.seconds, minSeconds[i]!), voiceLine: "", minSeconds: Math.max(minSeconds[i]!, ranges[i] ? 0 : s.seconds) }));
    const tl = speechGuidedTimeline(planned, input.spoken, input.blockSeconds, ranges);
    shotsAt = tl.shots.map((s) => s.at);
    runs = tl.runs; total = tl.total; placed = tl.placed;
    const lastMin = minSeconds.at(-1)!;
    total = Math.max(total, shotsAt.at(-1)! + lastMin);
  } else {
    shotsAt = [];
    let t = 0;
    for (const [i, s] of direction.shots.entries()) { shotsAt.push(t); t += Math.max(s.seconds, minSeconds[i]!); }
    total = t;
  }

  // 3) Encaixe de cada plano.
  const wordTime = (index: number) => (input.spoken[index] ? placed(input.spoken[index]!.start) : null);
  const findCue = (cue: string | null, range: { from: number; to: number } | null, beat: string | null): number | null => {
    if (!cue || !input.narration) return null;
    const target = words(cue).map(nw);
    const from = range?.from ?? (beat ? beatStart.get(beat) ?? 0 : 0);
    const to = beat ? beatEnd(beat) : script.length;
    for (let i = from; i < to; i += 1) if (nw(script[i]!) === target[0]) return wordTime(i);
    return null;
  };
  let prevFocus: { material: string; name: string } | null = null;
  const shots: FitShot[] = direction.shots.map((s, i) => {
    const at = shotsAt[i]!;
    const end = shotsAt[i + 1] ?? total;
    const from = Math.round(at * fps), frames = Math.max(1, Math.round(end * fps) - from);
    const local = (t: number | null) => (t == null ? null : Math.max(0, Math.min(frames - 1, Math.round(t * fps) - from)));
    const bg = s.background.kind === "material_blur" ? brand.palette.dark : s.background.colors[0] ?? brand.palette.dark;
    const mediaBoxes = s.layers.filter((l) => l.kind === "media").map((l) => l.box);
    const layers: FitLayer[] = s.layers.map((l, j) => {
      const enterFrame = local(findCue(l.cue, ranges[i] ?? null, s.beat)) ?? (l.delay != null ? Math.max(0, Math.min(frames - 1, Math.round(l.delay * fps))) : Math.min(frames - 1, j * 3));
      const exitFrame = l.exit && l.exit !== "none" ? local(findCue(l.exitCue, ranges[i] ?? null, s.beat)) ?? (l.exitDelay != null ? Math.max(0, Math.min(frames - 1, Math.round(l.exitDelay * fps))) : null) : null;
      const base = { kind: l.kind, id: l.id, depth: Math.max(0, Math.min(1, l.depth ?? 0.5)), enter: l.enter, enterFrame, exit: l.exit && l.exit !== "none" ? l.exit : null, exitFrame };
      if (l.kind === "text") return fitText(s, l, base, bg, mediaBoxes, input.spoken, ranges[i] ?? null, placed, fps, from, measure, brand, notes);
      if (l.kind === "media") {
        const m = mats.get(l.material ?? "");
        const stop = m?.stops.length ? m.stops.reduce((best, x) => (Math.abs(x.at - (l.sourceStart ?? 0)) < Math.abs(best.at - (l.sourceStart ?? 0)) ? x : best)) : undefined;
        const focus = l.focus.map((f) => stop?.elements[f]).filter((b): b is Box => Boolean(b));
        const conceal = l.conceal ? stop?.elements[l.conceal] ?? null : null;
        // Continuidade: plano com transição match parte do último elemento focado do MESMO material.
        // (medido na parada DESTE plano: a página pode ter rolado entre um e outro).
        const fromRegion = prevFocus && prevFocus.material === l.material && ["match", "dissolve", "cut"].includes(s.transitionIn) ? stop?.elements[prevFocus.name] ?? null : null;
        if (l.focus.length && l.material) prevFocus = { material: l.material, name: l.focus.at(-1)! };
        // Região medida só vale no instante da medição: holofote, esconder ou viagem por 2+ elementos numa GRAVAÇÃO
        // usam o quadro daquele instante (congelado) — a página pode estar rolando antes/depois.
        // A gravação só tem conteúdo a partir da 1ª medição (antes disso a página ainda pode estar pintando).
        const firstStop = m?.durationSeconds && m.stops.length ? Math.min(...m.stops.map((x) => x.at)) : 0;
        let sourceStart = Math.max(l.sourceStart ?? 0, firstStop > 0 ? firstStop - 0.2 : 0), freeze = Boolean(l.freeze);
        const anchored = Boolean(m?.durationSeconds && stop && (l.spotlight || conceal || focus.length));
        if (anchored && stop) {
          // A região medida vale enquanto a página não muda de lugar: entre a ação de layout anterior e a próxima
          // (rolar, clicar, navegar). Digitar não move os elementos. O trecho só é ajustado se sair desse intervalo.
          const dur = frames / fps;
          const changes = (m!.actions ?? []).filter((a) => /scroll|click|goto|press/.test(a.action)).map((a) => a.at);
          const known = Boolean(m!.actions);
          const prev = Math.max(0, ...changes.filter((c) => c <= stop.at));
          const next = Math.min(m!.durationSeconds!, ...changes.filter((c) => c > stop.at));
          const before = sourceStart;
          if (!known) { sourceStart = stop.at; freeze = true; }
          else if (sourceStart < prev || sourceStart + dur > next) {
            if (next - prev >= dur) sourceStart = Math.min(Math.max(sourceStart, prev), next - dur);
            else { sourceStart = Math.max(prev, Math.min(stop.at, next - 0.3)); freeze = true; }
          }
          if (Math.abs(before - sourceStart) > 0.2 || (freeze && !l.freeze)) notes.push(`plano ${s.id} ${l.id}: trecho da gravação ajustado para o elemento medido estar no lugar (${before.toFixed(1)} → ${sourceStart.toFixed(1)} s${freeze ? ", congelado" : ""})`);
        }
        // Trecho de carregamento/transição da página (gravado pelo gravador) nunca entra em cena.
        if (m?.durationSeconds) {
          const dur = frames / fps;
          for (const a of (m.actions ?? []) as { at: number; action: string; until?: number }[]) {
            if (a.action !== "loading" || a.until == null) continue;
            if (sourceStart < a.until && sourceStart + dur > a.at) {
              const before = sourceStart;
              sourceStart = a.until + dur <= m.durationSeconds ? a.until : Math.max(0, a.at - dur);
              if (sourceStart + dur > m.durationSeconds) freeze = true;
              notes.push(`plano ${s.id} ${l.id}: trecho de carregamento da página evitado (${before.toFixed(1)} → ${sourceStart.toFixed(1)} s)`);
            }
          }
        }
        // Mídia pode sangrar para fora do quadro (composição intencional); só tamanho absurdo é contido.
        let box = { ...l.box, w: Math.min(3, Math.max(0.05, l.box.w)), h: Math.min(3, Math.max(0.03, l.box.h)) };
        const isUi = m?.kind === "screen_recording" || m?.kind === "screenshot";
        // Só com UMA interface em foco no plano: com várias, ampliar todas empilha e sobrepõe (defeito comprovado na prova de 8 s).
        const uiWithFocus = s.layers.filter((x) => x.kind === "media" && x.focus.length && (mats.get(x.material ?? "")?.kind === "screen_recording" || mats.get(x.material ?? "")?.kind === "screenshot")).length;
        if (isUi && focus.length && box.w < 0.8 && uiWithFocus === 1) {
          const k = 0.86 / box.w;
          const w = 0.86, h = Math.min(0.9, box.h * k);
          const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
          box = { w, h, x: Math.max(0.07, Math.min(1 - w - 0.07, cx - w / 2)), y: Math.max(0.05, Math.min(0.95 - h, cy - h / 2)) };
          notes.push(`plano ${s.id} ${l.id}: interface ampliada para leitura (${Math.round(l.box.w * 100)}% → 86% da largura)`);
        }
        return { ...base, box: px(box), media: { annotate: Boolean(l.annotate), material: l.material ?? "", fit: l.fit ?? "cover", frame: l.frame ?? "none", focus, camera: l.camera ?? "still", sourceStart, freeze, spotlight: Boolean(l.spotlight), conceal, fromRegion } };
      }
      const targetLayer = s.layers.find((x) => x.id === l.target);
      return { ...base, box: px(l.box), shape: { shape: l.shape ?? "rect", color: l.color ?? brand.palette.accent, target: targetLayer ? px(targetLayer.box) : null } };
    });
    // O próximo plano entra por cima com transição: os textos deste plano saem antes (senão aparecem duplicados).
    const nextTransition = i + 1 < direction.shots.length ? TRANS_FRAMES[direction.shots[i + 1]!.transitionIn] ?? 0 : 0;
    if (nextTransition > 0) for (const layer of layers) if (layer.kind === "text" && (layer.exitFrame == null || layer.exitFrame > frames - 8)) { layer.exit = layer.exit ?? "fade"; layer.exitFrame = Math.max(layer.enterFrame + 6, frames - 8); }
    return { kind: s.base && s.base.component !== "logo_resolve" ? s.base.component : s.base?.component === "logo_resolve" ? "logo_resolve" : "stage", id: s.id, from, frames, background: s.background, base: s.base, layers, camera: s.camera, transition: s.transitionIn, transitionFrames: i === 0 ? 0 : TRANS_FRAMES[s.transitionIn] ?? 0 };
  });
  return { shots, runs, total, notes, placed };
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
function clampBox(b: Box, left: number, top: number, right: number, bottom: number): Box {
  const w = clamp(b.w, 0.05, right - left), h = clamp(b.h, 0.02, bottom - top);
  return { x: clamp(b.x, left, right - w), y: clamp(b.y, top, bottom - h), w, h };
}
const px = (b: Box): Box => ({ x: Math.round(b.x * FRAME.W), y: Math.round(b.y * FRAME.H), w: Math.round(b.w * FRAME.W), h: Math.round(b.h * FRAME.H) });
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function fitText(s: StageShot, l: StageLayer, base: Omit<FitLayer, "box">, bg: string, mediaBoxes: Box[], spoken: TimedWord[], range: { from: number; to: number } | null, placed: (t: number) => number, fps: number, shotFrom: number, measure: Measure, brand: StageBrand, notes: string[]): FitLayer {
  const fontId = l.font ?? "inter";
  const family = STAGE_FONTS[fontId]?.family ?? "Inter";
  const fixedWeight = fontId === "dm_serif" ? 400 : fontId === "barlow_condensed" ? 700 : null;
  const weight = fixedWeight ?? clamp(Math.round((l.weight ?? 700) / 100) * 100, 300, 900);
  const upper = l.case === "upper";
  const raw = (l.text ?? "").trim();
  const shown = upper ? raw.toLocaleUpperCase("pt-BR") : raw;
  const isTitle = (l.size ?? 100) >= 80;
  const minSize = isTitle ? MIN_TITLE : MIN_TEXT;
  let box = clampBox(l.box, TEXT_SAFE.left, TEXT_SAFE.top, TEXT_SAFE.right, TEXT_SAFE.bottom);
  if (box.x !== l.box.x || box.y !== l.box.y || box.w !== l.box.w || box.h !== l.box.h) notes.push(`plano ${s.id} ${l.id}: texto trazido para a área segura`);
  let size = Math.max(minSize, l.size ?? (isTitle ? 120 : 52));
  if ((l.size ?? 0) < minSize && l.size) notes.push(`plano ${s.id} ${l.id}: tamanho ${l.size}px elevado a ${minSize}px (legibilidade no celular)`);
  const leading = isTitle ? 1.0 : 1.22;
  let lines = wrapText(shown, box.w * FRAME.W, family, weight, size, measure);
  const longest = (ls: string[]) => Math.max(...ls.map((x) => measure(family, weight, x, size)));
  // Palavra única mais larga que a caixa ou bloco mais alto que a caixa: reduz até o mínimo; depois cresce a caixa.
  while (size > minSize && (longest(lines) > box.w * FRAME.W || lines.length * size * leading > box.h * FRAME.H)) {
    size = Math.max(minSize, Math.round(size * 0.92));
    lines = wrapText(shown, box.w * FRAME.W, family, weight, size, measure);
  }
  const needH = (lines.length * size * leading) / FRAME.H;
  if (needH > box.h) {
    const h = Math.min(TEXT_SAFE.bottom - TEXT_SAFE.top, needH + 0.01);
    box = { ...box, h, y: Math.min(box.y, TEXT_SAFE.bottom - h) };
    notes.push(`plano ${s.id} ${l.id}: caixa de texto aumentada para caber`);
  }
  if (longest(lines) > box.w * FRAME.W) {
    const w = Math.min(TEXT_SAFE.right - TEXT_SAFE.left, longest(lines) / FRAME.W + 0.01);
    box = { ...box, w, x: Math.min(box.x, TEXT_SAFE.right - w) };
  }
  // Contraste: sobre mídia sem placa → placa escura translúcida; sobre cor → tinta clara/escura conforme o fundo.
  let color = l.color ?? brand.palette.light;
  let plate = l.plate;
  const pxBox = px(box);
  const overMedia = mediaBoxes.some((m) => overlaps(px(m), pxBox));
  // Sobre imagem sem placa escolhida: faixa de sombra suave (não caixa — caixa de texto sobreposta é o que o cliente reprovou).
  const scrim = overMedia && !plate ? brand.palette.dark : null;
  if (scrim) notes.push(`plano ${s.id} ${l.id}: faixa de sombra suave para contraste sobre a imagem`);
  const against = plate ? plate.slice(0, 7) : scrim ?? bg;
  if (/^#[0-9a-f]{6}$/i.test(against) && /^#[0-9a-f]{6}$/i.test(color) && contrast(color, against) < 3) {
    const alt = [brand.palette.light, brand.palette.ink, brand.palette.dark, "#FFFFFF", "#000000"].sort((a, b) => contrast(b, against) - contrast(a, against))[0]!;
    notes.push(`plano ${s.id} ${l.id}: cor ${color} sem contraste (${contrast(color, against).toFixed(1)}:1); trocada por ${alt}`);
    color = alt;
  }
  // Tempo de cada palavra mostrada (para revelação palavra a palavra sincronizada com a fala).
  const shownWords = words(raw).map(nw);
  const wordFrames: (number | null)[] = shownWords.map((w) => {
    if (!range) return null;
    for (let i = range.from; i < range.to && i < spoken.length; i += 1) if (nw(spoken[i]!.word) === w) return Math.max(0, Math.round(placed(spoken[i]!.start) * fps) - shotFrom);
    return null;
  });
  const highlight = l.highlight ? { words: l.highlight.words, style: l.highlight.style, color: brand.palette.accent } : null;
  return { ...base, box: pxBox, text: { lines, font: family, weight, size, lineHeight: leading, upper, color, align: l.align ?? "left", reveal: l.reveal ?? "line", highlight, plate: l.material ? null : plate, scrim: l.material ? null : scrim, wordFrames, fill: l.material ? { material: l.material, drift: true } : null } } as FitLayer;
}
