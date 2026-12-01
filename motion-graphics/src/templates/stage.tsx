import React from "react";
import { AbsoluteFill, Freeze, Img, OffthreadVideo, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { easeInOut, ease, progress } from "../lib/theme";

/**
 * STAGE — plano DIRIGIDO POR CAMADAS (Reestruturação F1). A IA decide a composição; aqui só se executa:
 * fundo, mídia real com câmera sobre elementos MEDIDOS (foco, holofote, esconder/revelar, continuidade), tipografia
 * (fonte, peso, tamanho, linhas já quebradas pela largura real, revelação por linha/palavra/letra na palavra falada,
 * destaque), formas gráficas que se desenham, câmera do quadro com paralaxe por profundidade e transição de entrada.
 * Coordenadas em px de 1080×1920 (o encaixe já garantiu área segura, legibilidade e contraste).
 */

export type Box = { x: number; y: number; w: number; h: number };
export type StageTextProps = { /** Texto-máscara: o material aparece por dentro das letras. */ fill?: { material: string; drift: boolean } | null; lines: string[]; font: string; weight: number; size: number; lineHeight: number; upper: boolean; color: string; align: "left" | "center" | "right"; reveal: string; highlight: { words: string[]; style: string; color: string } | null; plate: string | null; scrim?: string | null; wordFrames: (number | null)[] };
export type StageMediaProps = { /** Varredura: linha de leitura + cantoneiras com mola encaixando em cada elemento em foco. */ annotate?: boolean; material: string; fit: "cover" | "contain"; frame: string; focus: Box[]; camera: string; sourceStart: number; freeze: boolean; spotlight: boolean; conceal: Box | null; fromRegion: Box | null };
export type StageLayerProps = { kind: "text" | "media" | "shape"; id: string; box: Box; depth: number; enter: string; enterFrame: number; exit: string | null; exitFrame: number | null; text?: StageTextProps; media?: StageMediaProps; shape?: { shape: string; color: string; target: Box | null } };
export type StageShotProps = { from: number; frames: number; background: { kind: string; colors: string[]; material: string | null }; layers: StageLayerProps[]; camera: { move: string; amount: number }; transition: string; transitionFrames: number };
export type StageSources = { videos: Record<string, { src: string; w: number; h: number }>; photos: Record<string, { src: string; w: number; h: number }>; logo?: string; logoAspect?: number; accent: string; dark: string };

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const nw = (w: string) => w.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");

// ------------------------------------------------------------------ animação de entrada/saída
function animStyle(kind: string, t: number, box: Box, out = false): React.CSSProperties {
  const p = out ? 1 - t : t;
  const e = easeInOut(clamp01(p));
  switch (kind) {
    case "none": return {};
    case "fade": return { opacity: e };
    case "rise": return { opacity: e, transform: `translateY(${(1 - e) * 60}px)` };
    case "drop": return { opacity: e, transform: `translateY(${(e - 1) * 60}px)` };
    case "slide_left": return { opacity: clamp01(p * 2), transform: `translateX(${(1 - e) * 140}px)` };
    case "slide_right": return { opacity: clamp01(p * 2), transform: `translateX(${(e - 1) * 140}px)` };
    case "scale_up": return { opacity: e, transform: `scale(${0.82 + 0.18 * e})` };
    case "scale_down": return { opacity: e, transform: `scale(${1.18 - 0.18 * e})` };
    case "mask_up": return { clipPath: `inset(${(1 - e) * 100}% 0 0 0)` };
    case "mask_down": return { clipPath: `inset(0 0 ${(1 - e) * 100}% 0)` };
    case "mask_left": return { clipPath: `inset(0 0 0 ${(1 - e) * 100}%)` };
    case "mask_right": return { clipPath: `inset(0 ${(1 - e) * 100}% 0 0)` };
    case "blur_in": return { opacity: e, filter: `blur(${(1 - e) * 18}px)` };
    case "lockup": { const k = easeInOut(clamp01(p / 0.8)); const brake = p > 0.7 && p < 1 ? Math.sin(((p - 0.7) / 0.3) * Math.PI) * 0.06 : 0; return { opacity: clamp01(p * 2.5), transform: `scale(${1.35 - 0.35 * k + brake})` }; } // começa em 1,35× (2,6× cortava a logo)
    case "pop": return { opacity: clamp01(p * 3), transform: `scale(${p >= 1 ? 1 : 0.6 + 0.4 * (1 - Math.pow(1 - p, 3)) * (1 + 0.12 * Math.sin(p * Math.PI))})` };
    default: return { opacity: e };
  }
}
const ANIM_FRAMES = 14;
function useLayerAnim(l: StageLayerProps, f: number) {
  const tIn = l.enter === "none" ? 1 : clamp01((f - l.enterFrame) / ANIM_FRAMES);
  const tOut = l.exit && l.exitFrame != null ? clamp01((f - l.exitFrame) / ANIM_FRAMES) : 0;
  const visible = f >= l.enterFrame - (l.enter === "none" ? 0 : 0) && !(tOut >= 1);
  return { tIn, tOut, visible };
}

// ------------------------------------------------------------------ texto
/** TEXTO-MÁSCARA (receita text-as-mask): SVG inline (usa as fontes da página) recorta um painel da cor do fundo, e o material real aparece por dentro das letras. */
const TextMask: React.FC<{ l: StageLayerProps; f: number; src: StageSources; fps: number; bg: string }> = ({ l, f, src, fps, bg }) => {
  const t = l.text!;
  const fill = t.fill!;
  const video = src.videos[fill.material];
  const photo = src.photos[fill.material];
  const { tIn } = useLayerAnim(l, f);
  const lineH = t.size * t.lineHeight;
  const W = 1080, H = 1920;
  const drift = fill.drift ? (f / 120) * 60 : 0;
  const id = `mask-${l.id}`;
  const anchor = t.align === "center" ? "middle" : t.align === "right" ? "end" : "start";
  const x0 = t.align === "center" ? l.box.x + l.box.w / 2 : t.align === "right" ? l.box.x + l.box.w : l.box.x;
  const reveal = easeInOut(clamp01(tIn));
  return (
    <AbsoluteFill>
      {video ? <OffthreadVideo src={video.src} muted style={{ position: "absolute", left: -60 - drift, top: 0, width: W + 120, height: H, objectFit: "cover" }} /> : photo ? <Img src={photo.src} style={{ position: "absolute", left: -60 - drift, top: 0, width: W + 120, height: H, objectFit: "cover" }} /> : null}
      <svg width={W} height={H} style={{ position: "absolute", inset: 0 }}>
        <defs>
          <mask id={id}>
            <rect width={W} height={H} fill="white" />
            {t.lines.map((line, i) => <text key={i} x={x0} y={l.box.y + lineH * (i + 0.82)} textAnchor={anchor} fontFamily={t.font} fontWeight={t.weight} fontSize={t.size} letterSpacing={t.size >= 110 ? "-0.02em" : "0"} fill="black">{t.upper ? line.toLocaleUpperCase("pt-BR") : line}</text>)}
          </mask>
        </defs>
        <rect width={W} height={H} fill={bg} mask={`url(#${id})`} />
        <rect width={W} height={H} fill={bg} style={{ opacity: 1 - reveal }} />
      </svg>
    </AbsoluteFill>
  );
};

const StageText: React.FC<{ l: StageLayerProps; f: number; parallax: { x: number; y: number } }> = ({ l, f, parallax }) => {
  const t = l.text!;
  const { tIn, tOut, visible } = useLayerAnim(l, f);
  if (!visible) return null;
  const hl = new Set((t.highlight?.words ?? []).flatMap((w) => w.split(/\s+/)).map(nw));
  const per = t.reveal === "word" || t.reveal === "letter" || t.reveal === "line";
  let wordIndex = 0;
  const leadZoom = t.reveal === "lead_zoom";
  const lz = leadZoom ? clamp01((f - l.enterFrame - 12) / 14) : 1;
  const blockStyle: React.CSSProperties = leadZoom
    ? { transformOrigin: `${t.align === "center" ? "50%" : "12%"} ${t.size * t.lineHeight * 0.5}px`, transform: `scale(${(2.2 + 0.12 * clamp01((f - l.enterFrame) / 12)) * (1 - easeInOut(lz)) + easeInOut(lz)})`, opacity: clamp01((f - l.enterFrame) / 4) }
    : per ? {} : animStyle(l.enter, tIn, l.box);
  const outStyle = tOut > 0 ? animStyle(l.exit ?? "fade", tOut, l.box, true) : {};
  const justify = t.align === "center" ? "center" : t.align === "right" ? "flex-end" : "flex-start";
  const lineH = t.size * t.lineHeight;
  const blockH = t.lines.length * lineH;
  const padX = t.plate ? t.size * 0.32 : 0, padY = t.plate ? t.size * 0.18 : 0;
  return (
    <div style={{ position: "absolute", left: l.box.x + parallax.x, top: l.box.y + parallax.y, width: l.box.w, height: Math.max(l.box.h, blockH), ...outStyle }}>
      {t.scrim ? <div style={{ position: "absolute", left: -l.box.x - parallax.x - 40, width: 1160, top: -t.size * 1.6, height: blockH + t.size * 3.2, background: `linear-gradient(180deg, ${t.scrim}00 0%, ${t.scrim}B8 30%, ${t.scrim}B8 70%, ${t.scrim}00 100%)`, opacity: clamp01(tIn * 2) * (1 - tOut) }} /> : null}
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", justifyContent: "flex-start", alignItems: justify, ...blockStyle }}>
        {t.plate ? <div style={{ position: "absolute", left: t.align === "left" ? -padX : t.align === "right" ? undefined : "50%", right: t.align === "right" ? -padX : undefined, top: -padY, width: undefined, height: blockH + padY * 2, background: t.plate, borderRadius: t.size * 0.18, transform: t.align === "center" ? "translateX(-50%)" : undefined, minWidth: "100%", boxSizing: "content-box", paddingLeft: padX, paddingRight: padX, opacity: per ? clamp01(tIn * 2) : 1 }} /> : null}
        {t.lines.map((line, li) => {
          const lineStart = l.enterFrame + li * 5;
          const lineT = clamp01((f - lineStart) / ANIM_FRAMES);
          const lineStyle = t.reveal === "line" ? animStyle(l.enter, lineT, l.box) : {};
          const tokens = line.split(/\s+/);
          return (
            <div key={li} style={{ position: "relative", display: "flex", gap: `0 ${t.size * 0.26}px`, flexWrap: "nowrap", justifyContent: justify, height: lineH, alignItems: "center", fontFamily: t.font, fontWeight: t.weight, fontSize: t.size, lineHeight: `${lineH}px`, color: t.color, letterSpacing: t.size >= 110 ? "-0.02em" : "-0.005em", whiteSpace: "nowrap", ...lineStyle }}>
              {tokens.map((token, ti) => {
                const idx = wordIndex++;
                const spokenAt = t.wordFrames[idx];
                const wStart = t.reveal === "word" ? spokenAt ?? l.enterFrame + idx * 3 : t.reveal === "letter" ? l.enterFrame + idx * 4 : lineStart;
                const wt = clamp01((f - wStart) / (t.reveal === "word" ? 9 : ANIM_FRAMES));
                const isHl = hl.has(nw(token));
                const hlT = clamp01((f - (spokenAt ?? wStart) - 2) / 10);
                const style: React.CSSProperties = t.reveal === "word" ? animStyle(l.enter === "type" ? "fade" : l.enter, wt, l.box)
                  : leadZoom && idx > 0 ? { opacity: clamp01((f - l.enterFrame - 12 - idx * 2) / 8), transform: `translateX(${(1 - easeInOut(clamp01((f - l.enterFrame - 12 - idx * 2) / 10))) * t.size * 0.5}px)` } : {};
                const color = isHl && (t.highlight?.style === "color" || t.highlight?.style === "weight") ? t.highlight.color : undefined;
                const weight = isHl && t.highlight?.style === "weight" ? 900 : undefined;
                const content = t.reveal === "letter" || l.enter === "type"
                  ? [...token].map((ch, ci) => <span key={ci} style={{ opacity: f >= wStart + ci * 1.2 ? 1 : 0 }}>{ch}</span>)
                  : token;
                return (
                  <span key={ti} style={{ position: "relative", display: "inline-block", ...style, color, fontWeight: weight }}>
                    {isHl && t.highlight?.style === "marker" ? <span style={{ position: "absolute", left: -t.size * 0.08, right: -t.size * 0.08, top: "14%", bottom: "8%", background: t.highlight.color, transformOrigin: "left", transform: `scaleX(${easeInOut(hlT)})`, zIndex: -1, borderRadius: 6 }} /> : null}
                    {isHl && t.highlight?.style === "underline" ? <span style={{ position: "absolute", left: 0, right: 0, bottom: "6%", height: Math.max(6, t.size * 0.07), background: t.highlight.color, transformOrigin: "left", transform: `scaleX(${easeInOut(hlT)})` }} /> : null}
                    {isHl && t.highlight?.style === "box" ? <span style={{ position: "absolute", left: -t.size * 0.12, right: -t.size * 0.12, top: "2%", bottom: "0%", border: `${Math.max(4, t.size * 0.04)}px solid ${t.highlight.color}`, borderRadius: 10, opacity: hlT }} /> : null}
                    <span style={{ position: "relative", color: isHl && t.highlight?.style === "marker" ? undefined : undefined }}>{content}</span>
                  </span>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ------------------------------------------------------------------ mídia com câmera sobre elementos medidos
type View = { x: number; y: number; w: number; h: number }; // em px da FONTE
function baseView(sw: number, sh: number, A: number, fit: "cover" | "contain"): View {
  if (fit === "contain") return { x: 0, y: 0, w: sw, h: sh };
  if (sw / sh > A) { const w = sh * A; return { x: (sw - w) / 2, y: 0, w, h: sh }; }
  const h = sw / A; return { x: 0, y: 0, w: sw, h }; // vertical: topo (interfaces começam no topo)
}
function regionView(r: Box, sw: number, sh: number, A: number, pad = 1.18, boxW = 1080): View {
  const rw = r.w * sw, rh = r.h * sh;
  let w: number, h: number;
  if (rw / rh > A) { w = rw * pad; h = w / A; } else { h = rh * pad; w = h * A; }
  // Zoom limitado à densidade real da gravação (no máximo 1,6× os pixels da fonte): acima disso o texto borra.
  if (boxW / w > 1.6) { w = boxW / 1.6; h = w / A; }
  if (w > sw) { w = sw; h = w / A; }
  if (h > sh) { h = sh; w = h * A; }
  const cx = (r.x + r.w / 2) * sw, cy = (r.y + r.h / 2) * sh;
  return { x: Math.max(0, Math.min(sw - w, cx - w / 2)), y: Math.max(0, Math.min(sh - h, cy - h / 2)), w, h };
}
function lerpView(a: View, b: View, t: number): View {
  const lw = Math.exp(Math.log(a.w) + (Math.log(b.w) - Math.log(a.w)) * t);
  const k = (lw - a.w) / (b.w - a.w || 1);
  const tt = Math.abs(b.w - a.w) < 1 ? t : k;
  return { x: a.x + (b.x - a.x) * tt, y: a.y + (b.y - a.y) * tt, w: lw, h: a.h + (b.h - a.h) * tt };
}
function cameraView(m: StageMediaProps, sw: number, sh: number, A: number, f: number, D: number, boxW = 1080): { view: View; focusIndex: number } {
  const base = baseView(sw, sh, A, m.fit);
  const regions = m.focus.map((r) => regionView(r, sw, sh, A, 1.18, boxW));
  const start = m.fromRegion ? regionView(m.fromRegion, sw, sh, A, 1.18, boxW) : m.camera === "track" || m.camera === "pull" ? base : regions[0] ?? base;
  if (m.camera === "track" && regions.length) {
    const stops = [start, ...regions];
    const seg = D / regions.length;
    const k = Math.min(regions.length - 1, Math.floor(f / seg));
    const local = f - k * seg;
    const t = easeInOut(clamp01(local / Math.min(26, seg * 0.6)));
    return { view: lerpView(stops[k]!, stops[k + 1]!, t), focusIndex: t > 0.6 ? k : k - 1 };
  }
  const t = ease(clamp01(f / Math.max(1, D)));
  const target = regions[0];
  const shrink = (v: View, s: number, about?: View): View => { const c = about ?? v; const w = v.w * s, h = v.h * s; return { x: Math.max(0, Math.min(sw - w, c.x + c.w / 2 - w / 2)), y: Math.max(0, Math.min(sh - h, c.y + c.h / 2 - h / 2)), w, h }; };
  switch (m.camera) {
    case "push": return { view: target ? lerpView(m.fromRegion ? start : base, target, t) : lerpView(base, shrink(base, 0.86), t), focusIndex: target && t > 0.6 ? 0 : -1 };
    case "pull": return { view: target ? lerpView(target, base, t) : lerpView(shrink(base, 0.86), base, t), focusIndex: target && t < 0.4 ? 0 : -1 };
    case "pan_up": case "pan_down": case "pan_left": case "pan_right": {
      const v = shrink(target ?? base, 0.9);
      const dx = m.camera === "pan_left" ? 1 : m.camera === "pan_right" ? -1 : 0, dy = m.camera === "pan_up" ? 1 : m.camera === "pan_down" ? -1 : 0;
      const amt = 0.08;
      return { view: { ...v, x: Math.max(0, Math.min(sw - v.w, v.x + dx * (0.5 - t) * v.w * amt * 2)), y: Math.max(0, Math.min(sh - v.h, v.y + dy * (0.5 - t) * v.h * amt * 2)) }, focusIndex: target ? 0 : -1 };
    }
    default: return { view: m.fromRegion && target ? lerpView(start, target, easeInOut(clamp01(f / 22))) : target ?? base, focusIndex: target ? 0 : -1 };
  }
}
const FRAME_STYLE: Record<string, (b: Box) => React.CSSProperties> = {
  none: () => ({}),
  phone: (b) => ({ borderRadius: b.w * 0.11, boxShadow: `0 0 0 ${Math.round(b.w * 0.028)}px #0c0d10, 0 40px 90px rgba(0,0,0,0.5)` }),
  card: (b) => ({ borderRadius: b.w * 0.045, boxShadow: "0 30px 80px rgba(0,0,0,0.45)" }),
  circle: () => ({ borderRadius: "50%" }),
  window: (b) => ({ borderRadius: b.w * 0.03, boxShadow: "0 30px 80px rgba(0,0,0,0.45)", borderTop: `${Math.round(b.w * 0.05)}px solid #1d2230` }),
};

const StageMedia: React.FC<{ l: StageLayerProps; f: number; D: number; src: StageSources; fps: number; parallax: { x: number; y: number } }> = ({ l, f, D, src, fps, parallax }) => {
  const m = l.media!;
  const { tIn, tOut, visible } = useLayerAnim(l, f);
  if (!visible) return null;
  const video = src.videos[m.material];
  const photo = src.photos[m.material];
  const isLogo = m.material === "LOGO";
  const sw = video?.w ?? photo?.w ?? (isLogo ? 1000 : 1080), sh = video?.h ?? photo?.h ?? (isLogo ? 1000 / (src.logoAspect ?? 1) : 1920);
  const b = l.box;
  const anim = { ...animStyle(l.enter, tIn, b), ...(tOut > 0 ? animStyle(l.exit ?? "fade", tOut, b, true) : {}) };
  if (isLogo) {
    const scale = Math.min(b.w / sw, b.h / sh);
    return src.logo ? <Img src={src.logo} style={{ position: "absolute", left: b.x + (b.w - sw * scale) / 2 + parallax.x, top: b.y + (b.h - sh * scale) / 2 + parallax.y, width: sw * scale, height: sh * scale, ...anim }} /> : null;
  }
  const local = Math.max(0, f - l.enterFrame);
  const { view, focusIndex } = cameraView(m, sw, sh, b.w / b.h, local, Math.max(1, D - l.enterFrame), b.w);
  const contain = m.fit === "contain" && !m.focus.length && m.camera === "still";
  const scale = contain ? Math.min(b.w / sw, b.h / sh) : b.w / view.w;
  const left = contain ? (b.w - sw * scale) / 2 : -view.x * scale;
  const top = contain ? (b.h - sh * scale) / 2 : -view.y * scale;
  const toBox = (r: Box): Box => ({ x: left + r.x * sw * scale, y: top + r.y * sh * scale, w: r.w * sw * scale, h: r.h * sh * scale });
  const el = video
    ? <OffthreadVideo src={video.src} startFrom={Math.round(m.sourceStart * fps)} muted style={{ position: "absolute", left, top, width: sw * scale, height: sh * scale, objectFit: "fill" }} />
    : photo ? <Img src={photo.src} style={{ position: "absolute", left, top, width: sw * scale, height: sh * scale }} /> : null;
  const focusBox = focusIndex >= 0 && m.focus[focusIndex] ? toBox(m.focus[focusIndex]!) : null;
  const spotOn = m.spotlight && focusBox ? clamp01((local - 8) / 14) : 0;
  return (
    <div style={{ position: "absolute", left: b.x + parallax.x, top: b.y + parallax.y, width: b.w, height: b.h, overflow: "hidden", background: "#000", ...(FRAME_STYLE[m.frame] ?? FRAME_STYLE.none!)(b), ...anim }}>
      {video && m.freeze ? <Freeze frame={0}>{el}</Freeze> : el}
      {focusBox && spotOn > 0 ? (
        <>
          {/* Destaque por ELEVAÇÃO (referência SaaS): a página fica levemente desfocada e o componente real sai como cartão flutuante — nada de escurecer a tela inteira. */}
          <div style={{ position: "absolute", inset: 0, backdropFilter: `blur(${3 * spotOn}px)`, background: `rgba(5,8,18,${0.2 * spotOn})` }} />
          <div style={{ position: "absolute", left: focusBox.x, top: focusBox.y, width: focusBox.w, height: focusBox.h, overflow: "hidden", borderRadius: 18, transform: `scale(${1 + 0.07 * spotOn})`, transformOrigin: "50% 50%", boxShadow: `0 ${34 * spotOn}px ${80 * spotOn}px rgba(0,0,0,${0.55 * spotOn}), 0 0 0 ${2 * spotOn}px ${src.accent}` }}>
            <div style={{ position: "absolute", left: -focusBox.x, top: -focusBox.y, width: b.w, height: b.h }}>{video && m.freeze ? <Freeze frame={0}>{el}</Freeze> : el}</div>
          </div>
        </>
      ) : null}
      {m.annotate ? (() => {
        // Linha de leitura desce em velocidade constante; ao passar pela borda de baixo de um elemento, quatro cantoneiras
        // saem 60 px para fora e se fecham sobre ele com uma passada (mola), em cor da marca.
        const scanEnd = Math.max(20, Math.round((D - l.enterFrame) * 0.6));
        const y = (local / scanEnd) * b.h;
        const marks = m.focus.map((r) => toBox(r)).map((r) => ({ r, at: Math.max(0, Math.round(((r.y + r.h) / b.h) * scanEnd)) }));
        return (
          <>
            {local <= scanEnd ? <div style={{ position: "absolute", left: 0, right: 0, top: y - 2, height: 3, background: src.accent, boxShadow: `0 0 18px ${src.accent}`, opacity: 0.9 }} /> : null}
            {local <= scanEnd ? <div style={{ position: "absolute", left: 0, right: 0, top: Math.max(0, y - 140), height: Math.min(140, y), background: `linear-gradient(180deg, ${src.accent}00, ${src.accent}22)` }} /> : null}
            {marks.map(({ r, at }, i) => {
              if (local < at) return null;
              const s = spring({ frame: local - at, fps, config: { damping: 15, stiffness: 210 } });
              const off = (1 - s) * 60, arm = 26 + (1 - s) * 14, w = 4;
              const c = (x: number, y2: number, sx: number, sy: number) => <div key={`${x}-${y2}`} style={{ position: "absolute", left: x - (sx < 0 ? arm : 0), top: y2 - (sy < 0 ? arm : 0), width: arm, height: arm, borderLeft: sx > 0 ? `${w}px solid ${src.accent}` : undefined, borderRight: sx < 0 ? `${w}px solid ${src.accent}` : undefined, borderTop: sy > 0 ? `${w}px solid ${src.accent}` : undefined, borderBottom: sy < 0 ? `${w}px solid ${src.accent}` : undefined, borderRadius: 4 }} />;
              return <div key={i}>{c(r.x - off, r.y - off, 1, 1)}{c(r.x + r.w + off, r.y - off, -1, 1)}{c(r.x - off, r.y + r.h + off, 1, -1)}{c(r.x + r.w + off, r.y + r.h + off, -1, -1)}</div>;
            })}
          </>
        );
      })() : null}
      {m.conceal ? (() => { const c = toBox(m.conceal!); return <div style={{ position: "absolute", left: c.x, top: c.y, width: c.w, height: c.h, backdropFilter: "blur(22px)", background: "rgba(10,14,30,0.35)", borderRadius: 18, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "Inter", fontWeight: 800, fontSize: Math.min(c.h * 0.6, 160), color: src.accent }}>?</div>; })() : null}
    </div>
  );
};

// ------------------------------------------------------------------ formas
const StageShape: React.FC<{ l: StageLayerProps; f: number; parallax: { x: number; y: number } }> = ({ l, f, parallax }) => {
  const s = l.shape!;
  const { tIn, tOut, visible } = useLayerAnim(l, f);
  if (!visible) return null;
  const b = s.target ? { x: s.target.x - 16, y: s.target.y - 12, w: s.target.w + 32, h: s.target.h + 24 } : l.box;
  const draw = l.enter === "draw" ? easeInOut(tIn) : 1;
  const anim = l.enter === "draw" ? {} : animStyle(l.enter, tIn, b);
  const out = tOut > 0 ? animStyle(l.exit ?? "fade", tOut, b, true) : {};
  const stroke = Math.max(6, Math.min(b.w, b.h) * 0.04);
  const common: React.CSSProperties = { position: "absolute", left: b.x + parallax.x, top: b.y + parallax.y, width: b.w, height: b.h, ...anim, ...out };
  switch (s.shape) {
    case "rect": return <div style={{ ...common, background: s.color, borderRadius: 14, transformOrigin: "left", transform: `${(anim.transform as string) ?? ""} scaleX(${draw})` }} />;
    case "circle": return <div style={{ ...common, background: s.color, borderRadius: "50%", transform: `scale(${draw})` }} />;
    case "glow": return <div style={{ ...common, background: `radial-gradient(closest-side, ${s.color}AA, ${s.color}00)`, opacity: draw * ((anim.opacity as number) ?? 1) }} />;
    case "line": case "underline": return <div style={{ ...common, top: (s.shape === "underline" ? b.y + b.h : b.y + b.h / 2) + parallax.y, height: stroke, background: s.color, borderRadius: stroke, transformOrigin: "left", transform: `scaleX(${draw})` }} />;
    default: {
      // ring/bracket/arrow: traçado SVG que se desenha.
      const perim = 2 * (b.w + b.h);
      const path = s.shape === "ring" ? `M ${stroke} ${stroke} H ${b.w - stroke} V ${b.h - stroke} H ${stroke} Z`
        : s.shape === "bracket" ? `M ${b.w * 0.18} ${stroke} H ${stroke} V ${b.h - stroke} H ${b.w * 0.18} M ${b.w * 0.82} ${stroke} H ${b.w - stroke} V ${b.h - stroke} H ${b.w * 0.82}`
        : `M ${stroke} ${b.h / 2} H ${b.w - stroke * 4} M ${b.w - stroke * 9} ${b.h / 2 - stroke * 5} L ${b.w - stroke * 3} ${b.h / 2} L ${b.w - stroke * 9} ${b.h / 2 + stroke * 5}`;
      return (
        <svg style={{ ...common, overflow: "visible" }} viewBox={`0 0 ${b.w} ${b.h}`}>
          <path d={path} fill="none" stroke={s.color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={perim} strokeDashoffset={perim * (1 - draw)} />
        </svg>
      );
    }
  }
};

// ------------------------------------------------------------------ plano
export const StageScene: React.FC<{ shot: StageShotProps; D: number; src: StageSources; children?: React.ReactNode }> = ({ shot, D, src, children }) => {
  const f = useCurrentFrame();
  const { width: W, height: H, fps } = useVideoConfig();
  const bg = shot.background;
  const tCam = ease(clamp01(f / Math.max(1, D)));
  const amt = Math.max(0, Math.min(1, shot.camera.amount)) * 0.08;
  const cam = { scale: 1, x: 0, y: 0 };
  if (shot.camera.move === "push") cam.scale = 1 + amt * tCam;
  if (shot.camera.move === "pull") cam.scale = 1 + amt * (1 - tCam);
  if (shot.camera.move === "drift_left") cam.x = -amt * W * 0.5 * tCam;
  if (shot.camera.move === "drift_right") cam.x = amt * W * 0.5 * tCam;
  if (shot.camera.move === "rise") cam.y = -amt * H * 0.4 * tCam;
  const background = bg.kind === "gradient" && bg.colors.length > 1 ? `linear-gradient(165deg, ${bg.colors.join(", ")})` : bg.colors[0] ?? src.dark;
  const blurSrc = bg.kind === "material_blur" && bg.material ? src.photos[bg.material]?.src ?? undefined : undefined;
  const blurVideo = bg.kind === "material_blur" && bg.material ? src.videos[bg.material] : undefined;
  const ordered = [...shot.layers].sort((a, b) => a.depth - b.depth);
  return (
    <AbsoluteFill style={{ background, overflow: "hidden" }}>
      {blurSrc ? <Img src={blurSrc} style={{ position: "absolute", inset: -60, width: W + 120, height: H + 120, objectFit: "cover", filter: "blur(40px) brightness(0.45) saturate(0.9)" }} /> : null}
      {blurVideo ? <Freeze frame={0}><OffthreadVideo src={blurVideo.src} muted style={{ position: "absolute", inset: -60, width: W + 120, height: H + 120, objectFit: "cover", filter: "blur(40px) brightness(0.4)" }} /></Freeze> : null}
      {children}
      <AbsoluteFill style={{ transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.scale})`, transformOrigin: "50% 45%" }}>
        {ordered.map((l) => {
          const k = (l.depth - 0.5) * 2; // paralaxe: camadas da frente andam mais
          const parallax = { x: cam.x * k * 0.6, y: cam.y * k * 0.6 };
          if (l.kind === "text" && l.text?.fill) return <TextMask key={l.id} l={l} f={f} src={src} fps={fps} bg={bg.colors[0] ?? src.dark} />;
          if (l.kind === "text" && l.text) return <StageText key={l.id} l={l} f={f} parallax={parallax} />;
          if (l.kind === "media" && l.media) return <StageMedia key={l.id} l={l} f={f} D={D} src={src} fps={fps} parallax={parallax} />;
          if (l.kind === "shape" && l.shape) return <StageShape key={l.id} l={l} f={f} parallax={parallax} />;
          return null;
        })}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/** Transição de ENTRADA do plano (o plano anterior continua por baixo durante `transitionFrames`). */
export const StageTransition: React.FC<{ kind: string; frames: number; accent: string; children: React.ReactNode }> = ({ kind, frames, accent, children }) => {
  const f = useCurrentFrame();
  const { width: W, height: H, fps } = useVideoConfig();
  if (frames <= 0 || kind === "cut" || f >= frames) return <AbsoluteFill>{children}</AbsoluteFill>;
  const t = easeInOut(clamp01(f / frames));
  let style: React.CSSProperties = {};
  let band: React.ReactNode = null;
  switch (kind) {
    case "dissolve": case "match": style = { opacity: t }; break;
    case "push_left": style = { transform: `translateX(${(1 - t) * W}px)` }; break;
    case "push_up": style = { transform: `translateY(${(1 - t) * H}px)` }; break;
    case "slide_over": style = { transform: `translateX(${(1 - t) * W}px)`, boxShadow: "-40px 0 90px rgba(0,0,0,0.45)" }; break;
    case "mask_wipe": style = { clipPath: `polygon(0 ${100 + 40 - t * 140}%, 100% ${100 - t * 140}%, 100% 100%, 0 100%)` }; break;
    case "zoom_through": style = { opacity: clamp01(t * 1.6), transform: `scale(${1.35 - 0.35 * t})`, filter: `blur(${(1 - t) * 10}px)` }; break;
    case "whip": style = { transform: `translateX(${(1 - t) * W * 0.6}px)`, filter: `blur(${(1 - t) * 24}px)`, opacity: clamp01(t * 2) }; break;
    case "color_wipe": {
      const lead = clamp01((f / frames) * 1.4), trail = clamp01((f / frames - 0.35) / 0.65);
      style = { clipPath: `inset(0 0 0 ${(1 - easeInOut(trail)) * 100}%)` };
      band = <div style={{ position: "absolute", top: 0, bottom: 0, left: (1 - easeInOut(lead)) * W, right: easeInOut(trail) * W, background: accent }} />;
      break;
    }
    default: style = { opacity: t };
  }
  void spring; void fps; void interpolate;
  return (<><AbsoluteFill style={style}>{children}</AbsoluteFill>{band}</>);
};
