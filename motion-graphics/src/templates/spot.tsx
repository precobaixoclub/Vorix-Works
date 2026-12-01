import React from "react";
import { AbsoluteFill, Freeze, Img, OffthreadVideo, Sequence, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { easeInOut, luminance, progress, type Common } from "../lib/theme";
import { resolveMotion, safeBox } from "../lib/motion";
import { StageScene, StageTransition, type StageLayerProps, type StageSources } from "./stage";
import { bandFrame, clampRect, frame as framing, imageTransform, lerpRect, lumaUnder, toScreen, type Frac, type Shot as Framing } from "../lib/camera";

/**
 * SPOT — a peça inteira numa única linha do tempo (não mais cenas isoladas coladas pelo FFmpeg).
 * Camadas persistentes (identidade, granulação, índice), transições coordenadas entre planos (a
 * entrada de um plano conversa com a saída do anterior), câmera virtual sobre a foto original e
 * tipografia por linguagem. Os tempos (planos, entradas de elementos, trocas) vêm prontos do
 * compilador do storyboard — a trilha é composta com os MESMOS números.
 */

export type SpotPhoto = { src: string; w: number; h: number; print?: Frac; name?: string; fabric?: string; luma?: { cols: number; rows: number; values: number[] } };
export type SpotCutout = { src: string; w: number; h: number; elements: Frac[]; /** Altura do traço (0–1) ao longo da largura: a ponta de luz segue a linha ao desenhar. */ trace?: number[] };
export type SpotText = { text: string; role: "headline" | "kicker" | "label" | "cta" | "body" | "caption" };
export type SpotTransition = "cut" | "color_wipe" | "mask_reveal" | "iris_print" | "match_print" | "dissolve" | "slide_up" | "morph";
export type SpotShotKind = "hook_type" | "type_mask" | "editorial_split" | "print_assemble" | "trace_draw" | "fullbleed" | "macro" | "bands" | "variant_cycle" | "countdown" | "type_card" | "logo_resolve"
  // Demonstração de INTERFACE (gravação real de tela): aparelho, foco num elemento, varredura do gráfico real, frase sobre a tela.
  | "ui_device" | "ui_focus" | "chart_trace" | "type_over_ui" | "stage";
/** Gravação real de tela (vertical) usada pelos planos de interface. */
export type SpotVideo = { src: string; w: number; h: number };
export type SpotShot = {
  kind: SpotShotKind;
  from: number;
  frames: number;
  photo?: string;
  photos?: string[];
  camera?: { from: Framing; to: Framing };
  texts?: SpotText[];
  placement?: "top" | "bottom" | "center";
  field?: string;
  transition?: SpotTransition;
  transitionFrames?: number;
  transitionColor?: string;
  /** Quadros locais: entrada de cada elemento (montagem), troca de variante, revelação de faixa. */
  events?: number[];
  /** Montagem da estampa: retângulo de tela onde a estampa pousa (= posição dela no plano seguinte). */
  land?: Frac;
  /** Palavras faladas (quadros locais, do ALINHAMENTO com o áudio real): texto e legenda seguem a fala. */
  words?: { word: string; start: number; end: number }[];
  /** Morph: retângulo de tela onde a estampa estava no fim do plano anterior (o elemento continua). */
  morphFrom?: Frac;
  /** Colchetes de foco na estampa (plano de produto). */
  focus?: boolean;
  /** Cartão final: fotos em cartões no rodapé. */
  strip?: string[];
  /** Planos de interface: gravação, segundo de início na gravação e se o quadro fica congelado. */
  video?: string;
  sourceStart?: number;
  freeze?: boolean;
  /**
   * Regiões MEDIDAS na gravação (frações 0–1 do quadro da gravação, vindas do DOM no momento da captura): a câmera
   * percorre a sequência (ui_focus/chart_trace); a primeira é a do gráfico na varredura.
   */
  regions?: Frac[];
  /** Curiosidade: o 1º elemento medido fica ESCONDIDO (desfocado, com "?") — revelado num plano seguinte. */
  conceal?: boolean;
  /** Continuidade de câmera: a região (no quadro DESTE plano) onde o plano anterior da mesma página terminou. */
  fromRegion?: Frac;
  /** Direção por camadas (F1): plano do pipeline novo — camadas por cima (ou sem base), câmera do quadro e transição própria. */
  stage?: boolean;
  layers?: StageLayerProps[];
  background?: { kind: string; colors: string[]; material: string | null };
  stageCamera?: { move: string; amount: number };
};
export type SpotLanguage = "editorial" | "graphic" | "cinematic";
export type SpotProps = Common & {
  language: SpotLanguage;
  shots: SpotShot[];
  photos: Record<string, SpotPhoto>;
  videos?: Record<string, SpotVideo>;
  cutout?: SpotCutout;
  logo?: string;
  logoAspect?: number;
  /** Tom da logo oficial (escura/clara): a assinatura escolhe o fundo que a mantém legível, sem recolorir. */
  logoTone?: "dark" | "light";
  palette: { dark: string; light: string; accent: string; ink: string };
  brandLabel?: string;
  /** Ênfase das palavras *marcadas*: cor de destaque ou bloco de destaque atrás da palavra. */
  emphasis?: "color" | "block";
  /** Alinhamento dos títulos (âncora fixa da peça). */
  align?: "left" | "center";
};

type Ctx = { p: SpotProps; W: number; H: number; fps: number; box: ReturnType<typeof safeBox>; m: ReturnType<typeof resolveMotion> };

const SANS = "Geist";
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

// ---------------------------------------------------------------------------------------------
// Tipografia por linguagem
// ---------------------------------------------------------------------------------------------

function wrap(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const total = text.length;
  const lines = Math.max(1, Math.ceil(total / maxChars));
  const target = total / lines;
  const out: string[] = [];
  let cur = "";
  for (const word of words) {
    const next = cur ? `${cur} ${word}` : word;
    if (cur && next.length > target * 1.18 && out.length < lines - 1) { out.push(cur); cur = word; } else cur = next;
  }
  if (cur) out.push(cur);
  return out;
}

function typeSpec(ctx: Ctx, role: SpotText["role"]) {
  const { p } = ctx;
  const display = p.brand.display;
  const serif = display === "DM Serif Display";
  const upperDisplay = !serif;
  const lang = p.language;
  if (role === "headline") {
    const base = lang === "graphic" ? 158 : lang === "cinematic" ? 100 : 116;
    const chars = lang === "graphic" ? 11 : lang === "cinematic" ? 22 : 15;
    return { font: display, weight: serif ? 400 : 700, size: base, chars, upper: upperDisplay || lang === "graphic", tracking: lang === "cinematic" ? 0.04 : serif ? -0.015 : 0.005, lineHeight: serif ? 1.02 : 0.94, factor: serif ? 0.5 : 0.46 };
  }
  if (role === "cta") return { font: SANS, weight: 400, size: 34, chars: 40, upper: true, tracking: 0.26, lineHeight: 1.2, factor: 0.62 };
  if (role === "label") return { font: SANS, weight: 400, size: 30, chars: 30, upper: true, tracking: 0.22, lineHeight: 1.2, factor: 0.62 };
  if (role === "body") return { font: SANS, weight: 400, size: 40, chars: 26, upper: false, tracking: 0, lineHeight: 1.25, factor: 0.55 };
  return { font: SANS, weight: 400, size: lang === "cinematic" ? 26 : 30, chars: 40, upper: true, tracking: lang === "cinematic" ? 0.5 : 0.32, lineHeight: 1.2, factor: 0.64 };
}

/** Palavras marcadas com *asteriscos* são a ÊNFASE (cor de destaque ou bloco, conforme a marca). */
function tokens(text: string): { word: string; em: boolean }[] {
  const out: { word: string; em: boolean }[] = [];
  let em = false;
  for (const raw of text.split(/\s+/).filter(Boolean)) {
    const opens = raw.startsWith("*");
    const closes = raw.endsWith("*") && raw.length > 1;
    if (opens) em = true;
    out.push({ word: raw.replace(/\*/g, ""), em });
    if (closes || (opens && raw.length > 1 && raw.slice(1).includes("*"))) em = false;
  }
  return out;
}

function wrapTokens(list: { word: string; em: boolean }[], maxChars: number) {
  const lines = wrap(list.map((t) => t.word).join(" "), maxChars);
  let k = 0;
  return lines.map((line) => line.split(" ").map(() => list[k++]!));
}

/** Linhas que sobem de trás de uma máscara (editorial), estalam (gráfico) ou ganham foco (cinema). */
const norm = (w: string) => w.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Quadro em que cada palavra do texto é DITA (casando, em ordem, com as palavras alinhadas do plano). */
function spokenFrames(words: { word: string }[], spoken: { word: string; start: number }[] | undefined): (number | undefined)[] {
  if (!spoken?.length) return words.map(() => undefined);
  let k = 0;
  return words.map((w) => {
    for (let j = k; j < spoken.length; j += 1) if (norm(spoken[j]!.word) === norm(w.word) && norm(w.word)) { k = j + 1; return spoken[j]!.start; }
    return undefined;
  });
}

const Lines: React.FC<{ ctx: Ctx; text: SpotText; start: number; end: number; ink: string; align: "left" | "center"; maxWidth: number; scaleIn?: boolean; spoken?: { word: string; start: number }[] }> = ({ ctx, text, start, end, ink, align, maxWidth, scaleIn, spoken }) => {
  const f = useCurrentFrame();
  const spec = typeSpec(ctx, text.role);
  const list = tokens(spec.upper ? text.text.toUpperCase() : text.text);
  const said = spokenFrames(list, spoken);
  const synced = said.filter((x) => x !== undefined).length >= Math.max(1, Math.ceil(list.length * 0.6));
  const lines = wrapTokens(list, spec.chars);
  const longest = Math.max(...lines.map((l) => l.map((t) => t.word).join(" ").length));
  const size = Math.min(spec.size, maxWidth / Math.max(1, longest * (spec.factor + spec.tracking)));
  const lang = ctx.p.language;
  const block = ctx.p.emphasis === "block";
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: align === "center" ? "center" : "flex-start", textAlign: align }}>
      {lines.map((line, i) => {
        // Com fala: a linha está na tela desde o início (esmaecida) e só as palavras acendem — nunca quadro vazio.
        const a = synced ? start - 16 : start + i * (lang === "graphic" ? 3 : 5);
        const pin = progress(f, a, a + (lang === "cinematic" ? 26 : 16), ctx.m.out);
        const pout = progress(f, end - 10 + i * 2, end - 1 + i * 2, easeInOut);
        const pop = lang === "graphic" ? spring({ frame: f - a, fps: ctx.fps, config: { damping: 12, stiffness: 170, mass: 0.7 } }) : pin;
        // Gancho: a frase "chega" de perto, com desfoque de movimento (sem quadro vazio no início).
        const zoom = scaleIn ? spring({ frame: f - a, fps: ctx.fps, config: { damping: 16, stiffness: 120, mass: 0.8 } }) : 1;
        const style: React.CSSProperties = scaleIn
          ? { transform: `scale(${1 + (1 - zoom) * 1.6})`, filter: `blur(${(1 - zoom) * 14}px)`, opacity: Math.min(1, 0.35 + zoom) * (1 - pout), letterSpacing: `${spec.tracking}em` }
          : lang === "cinematic"
            ? { opacity: pin * (1 - pout), filter: `blur(${(1 - pin) * 10 + pout * 6}px)`, letterSpacing: `${spec.tracking + (1 - pin) * 0.25}em` }
            : { transform: `translateY(${(1 - pin) * 112 - pout * 112}%) scale(${lang === "graphic" ? 0.86 + 0.14 * pop : 1})`, letterSpacing: `${spec.tracking}em` };
        const emWipe = progress(f, a + 6, a + 18, ctx.m.out) * (1 - pout);
        return (
          <div key={i} style={{ overflow: scaleIn ? "visible" : "hidden", paddingBottom: size * 0.06 }}>
            <div style={{ fontFamily: spec.font, fontWeight: spec.weight, fontSize: size, lineHeight: spec.lineHeight, color: ink, whiteSpace: "nowrap", transformOrigin: align === "center" ? "50% 60%" : "0% 100%", display: "flex", gap: `0 ${size * 0.26}px`, justifyContent: align === "center" ? "center" : "flex-start", ...style }}>
              {line.map((t, j) => {
                // Sincronizado à fala: a palavra sobe da máscara no quadro em que é dita (não a linha inteira).
                const idx = list.indexOf(t);
                const at = synced ? said[idx] ?? said.slice(0, idx).reverse().find((x) => x !== undefined) ?? a : undefined;
                const wp = at === undefined ? 1 : progress(f, at - 2, at + 6, ctx.m.out);
                const wordStyle: React.CSSProperties = at === undefined ? {} : { display: "inline-block", transform: `translateY(${(1 - wp) * -6}%) scale(${0.96 + 0.04 * wp})`, opacity: 0.28 + 0.72 * wp };
                return <span key={j} style={wordStyle}>{(t.em ? (
                block ? (
                  <span key={j} style={{ position: "relative", padding: `0 ${size * 0.12}px`, color: ctx.p.palette.dark }}>
                    <span style={{ position: "absolute", left: 0, top: size * 0.04, bottom: size * 0.02, width: `${emWipe * 100}%`, background: ctx.p.palette.accent }} />
                    <span style={{ position: "relative", color: emWipe > 0.5 ? ctx.p.palette.dark : ink }}>{t.word}</span>
                  </span>
                ) : <span key={j} style={{ color: ctx.p.palette.accent, fontStyle: spec.font === "DM Serif Display" ? "italic" : "normal" }}>{t.word}</span>
              ) : <span key={j}>{t.word}</span>)}</span>;
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
};

/** Legenda em pílula: as palavras acendem na ordem da leitura (retenção). */
const CaptionPill: React.FC<{ ctx: Ctx; text: string; start: number; end: number; y?: number; spoken?: { start: number; end: number }[] }> = ({ ctx, text, start, end, y, spoken }) => {
  const f = useCurrentFrame();
  const words = text.replace(/\*/g, "").split(/\s+/).filter(Boolean);
  const pin = progress(f, start, start + 10, ctx.m.out) * (1 - progress(f, end - 8, end, easeInOut));
  const per = Math.max(3, Math.min(8, Math.floor((end - start - 16) / Math.max(1, words.length))));
  // Com narração, cada palavra acende quando é DITA (tempos do sintetizador), não num relógio fixo.
  const lit = (i: number) => (spoken && spoken.length === words.length ? f >= spoken[i]!.start : f >= start + 4 + i * per);
  const current = (i: number) => (spoken && spoken.length === words.length ? f >= spoken[i]!.start && f < spoken[i]!.end + 3 : i === Math.floor((f - start - 4) / per));
  return (
    <div style={{ position: "absolute", left: 0, right: 0, ...(y !== undefined ? { top: y - 40 } : { bottom: ctx.H - ctx.box.bottom + 40 }), display: "flex", justifyContent: "center", opacity: pin, transform: `translateY(${(1 - pin) * 20}px)` }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", maxWidth: ctx.box.width, gap: "6px 16px", padding: "18px 34px", borderRadius: 22, background: "rgba(10,10,10,0.8)", backdropFilter: "blur(8px)", fontFamily: SANS, fontSize: 52, color: "#FFFFFF", boxShadow: "0 12px 30px rgba(0,0,0,0.35)" }}>
        {words.map((w, i) => <span key={i} style={{ opacity: lit(i) ? 1 : 0.38, color: lit(i) && current(i) ? ctx.p.palette.accent : "#FFFFFF" }}>{w}</span>)}
      </div>
    </div>
  );
};

/** Colchetes de foco nos cantos do que importa (a estampa), entrando de fora para dentro. */
const FocusBrackets: React.FC<{ rect: Frac; color: string; start: number; end: number }> = ({ rect, color, start, end }) => {
  const f = useCurrentFrame();
  const p = progress(f, start, start + 12, easeInOut) * (1 - progress(f, end - 8, end, easeInOut));
  if (p <= 0) return null;
  const pad = 26 + (1 - p) * 60;
  const L = 44;
  const r = { x: rect.x - pad, y: rect.y - pad, w: rect.w + 2 * pad, h: rect.h + 2 * pad };
  const corner = (x: number, y: number, sx: number, sy: number) => <path d={`M ${x} ${y + sy * L} L ${x} ${y} L ${x + sx * L} ${y}`} fill="none" stroke={color} strokeWidth={5} strokeLinecap="square" />;
  return (
    <svg style={{ position: "absolute", inset: 0, overflow: "visible", opacity: p }} width="100%" height="100%">
      {corner(r.x, r.y, 1, 1)}{corner(r.x + r.w, r.y, -1, 1)}{corner(r.x, r.y + r.h, 1, -1)}{corner(r.x + r.w, r.y + r.h, -1, -1)}
    </svg>
  );
};

/** Bloco de texto do plano: kicker com filete que se desenha + título; tinta escolhida pela luz da foto. */
const TextBlock: React.FC<{ ctx: Ctx; texts: SpotText[]; placement: "top" | "bottom" | "center"; ink: string; start: number; end: number; align?: "left" | "center"; spokenWords?: { word?: string; start: number; end: number }[] }> = ({ ctx, texts, placement, ink, start, end, align, spokenWords }) => {
  const f = useCurrentFrame();
  const { box } = ctx;
  const al = align ?? ctx.p.align ?? (ctx.p.language === "editorial" ? "left" : "center");
  const kicker = texts.find((t) => t.role === "kicker");
  const rest = texts.filter((t) => t.role !== "kicker" && t.role !== "caption");
  const captions = texts.filter((t) => t.role === "caption");
  const rule = progress(f, start, start + 14, ctx.m.out) * (1 - progress(f, end - 10, end - 2, easeInOut));
  const pos: React.CSSProperties = placement === "top" ? { top: box.top + 10 } : placement === "bottom" ? { bottom: ctx.H - box.bottom + 10 } : { top: ctx.H * 0.5, transform: "translateY(-50%)" };
  return (
    <>
    {captions.map((c, i) => <CaptionPill key={`c${i}`} ctx={ctx} text={c.text} start={start + 10} end={end} spoken={spokenWords} />)}
    <div style={{ position: "absolute", left: box.left, width: box.width, display: "flex", flexDirection: "column", alignItems: al === "center" ? "center" : "flex-start", gap: 18, ...pos }}>
      {kicker ? (
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          {ctx.p.language !== "cinematic" ? <div style={{ width: 64 * rule, height: 2, background: ctx.p.palette.accent }} /> : null}
          <Lines ctx={ctx} text={kicker} start={start} end={end} ink={ink} align={al} maxWidth={box.width} />
        </div>
      ) : null}
      {rest.map((t, i) => <Lines key={i} ctx={ctx} text={t} start={start + 6 + i * 8} end={end} ink={ink} align={al} maxWidth={box.width} spoken={spokenWords as { word: string; start: number }[] | undefined} />)}
    </div>
    </>
  );
};

// ---------------------------------------------------------------------------------------------
// Foto com câmera virtual
// ---------------------------------------------------------------------------------------------

const Plate: React.FC<{ photo: SpotPhoto; rect: Frac; W: number; style?: React.CSSProperties }> = ({ photo, rect, W, style }) => {
  const t = imageTransform(photo, rect, W);
  return <Img src={photo.src} style={{ position: "absolute", left: 0, top: 0, width: photo.w, height: photo.h, maxWidth: "none", transform: `translate(${t.left}px, ${t.top}px) scale(${t.scale})`, transformOrigin: "0 0", ...style }} />;
};

function cameraAt(ctx: Ctx, photo: SpotPhoto, shot: SpotShot, t: number, aspect = ctx.W / ctx.H, width = ctx.W): Frac {
  const cam = shot.camera ?? { from: "full", to: "full" };
  const a = framing(photo, cam.from, aspect, width);
  const b = framing(photo, cam.to, aspect, width);
  return lerpRect(a, b, ctx.m.inOut(clamp01(t)));
}

/**
 * Morph: nos primeiros quadros do plano, a câmera parte do enquadramento em que a estampa ocupa EXATAMENTE
 * o lugar que tinha no plano anterior e anda até o enquadramento do plano — o elemento continua.
 */
function cameraMorph(ctx: Ctx, photo: SpotPhoto, shot: SpotShot, f: number, D: number, aspect = ctx.W / ctx.H, width = ctx.W, height = ctx.H): Frac {
  const base = cameraAt(ctx, photo, shot, f / D, aspect, width);
  const T = shot.transitionFrames ?? 0;
  if (shot.transition !== "morph" || !shot.morphFrom || !photo.print || f >= T || T <= 0) return base;
  const R = shot.morphFrom;
  const cw = (photo.print.w * width) / Math.max(1, R.w);
  const ch = (cw * photo.w) / (aspect * photo.h);
  const start = { x: photo.print.x - (R.x / width) * cw, y: photo.print.y - (R.y / height) * ch, w: cw, h: ch };
  return lerpRect(start, base, ctx.m.inOut(clamp01(f / T)));
}

/** Mesma câmera em outra variante: a estampa fica no MESMO lugar da tela (match-cut entre cores). */
function alignRect(rect: Frac, ref: SpotPhoto, photo: SpotPhoto): Frac {
  if (!ref.print || !photo.print) return rect;
  const pr = { cx: (ref.print.x + ref.print.w / 2) * ref.w, cy: (ref.print.y + ref.print.h / 2) * ref.h, w: ref.print.w * ref.w };
  const pv = { cx: (photo.print.x + photo.print.w / 2) * photo.w, cy: (photo.print.y + photo.print.h / 2) * photo.h, w: photo.print.w * photo.w };
  const s = pv.w / pr.w;
  const x = ((rect.x * ref.w - pr.cx) * s + pv.cx) / photo.w;
  const y = ((rect.y * ref.h - pr.cy) * s + pv.cy) / photo.h;
  return clampRect({ x, y, w: (rect.w * ref.w * s) / photo.w, h: (rect.h * ref.h * s) / photo.h });
}

function inkFor(ctx: Ctx, photo: SpotPhoto | undefined, rect: Frac | undefined, placement: "top" | "bottom" | "center") {
  const { W, H, box, p } = ctx;
  const area = placement === "top" ? { x: box.left, y: box.top, w: box.width, h: H * 0.2 } : placement === "bottom" ? { x: box.left, y: box.bottom - H * 0.22, w: box.width, h: H * 0.22 } : { x: box.left, y: H * 0.4, w: box.width, h: H * 0.2 };
  const light = photo && rect ? lumaUnder(photo.luma, area, rect, W, H) : { mean: 30, spread: 0 };
  const dark = light.mean > 140;
  return { ink: dark ? p.palette.ink : p.palette.light, scrim: light.spread > 42 ? (dark ? "rgba(255,255,255,0.55)" : "rgba(0,0,0,0.5)") : undefined, area };
}

const Scrim: React.FC<{ placement: "top" | "bottom" | "center"; color?: string; H: number; opacity: number }> = ({ placement, color, H, opacity }) => {
  if (!color) return null;
  const dir = placement === "top" ? "to bottom" : placement === "bottom" ? "to top" : "to bottom";
  const pos: React.CSSProperties = placement === "top" ? { top: 0, height: H * 0.42 } : placement === "bottom" ? { bottom: 0, height: H * 0.45 } : { top: H * 0.3, height: H * 0.4 };
  return <div style={{ position: "absolute", left: 0, right: 0, ...pos, opacity, background: placement === "center" ? `radial-gradient(ellipse at 50% 50%, ${color} 0%, transparent 70%)` : `linear-gradient(${dir}, ${color} 0%, transparent 100%)` }} />;
};

// ---------------------------------------------------------------------------------------------
// Planos
// ---------------------------------------------------------------------------------------------

type ShotRender = React.FC<{ ctx: Ctx; shot: SpotShot; D: number }>;

const Sheen: React.FC<{ start: number; dur: number; mask?: string; intensity?: number }> = ({ start, dur, mask, intensity = 0.55 }) => {
  const f = useCurrentFrame();
  const t = progress(f, start, start + dur, easeInOut);
  if (t <= 0 || t >= 1) return null;
  const maskStyle: React.CSSProperties = mask ? { WebkitMaskImage: `url(${mask})`, maskImage: `url(${mask})`, WebkitMaskSize: "100% 100%", maskSize: "100% 100%" } : {};
  return <div style={{ position: "absolute", inset: 0, mixBlendMode: "screen", background: `linear-gradient(105deg, transparent ${t * 150 - 50}%, rgba(255,255,255,${intensity}) ${t * 150 - 30}%, transparent ${t * 150 - 10}%)`, ...maskStyle }} />;
};

/** A estampa se monta, elemento por elemento (recortes da FOTO, cores originais), e pousa no produto. */
const PrintAssemble: ShotRender = ({ ctx, shot, D }) => {
  const f = useCurrentFrame();
  const { W, H, p } = ctx;
  const cut = p.cutout;
  if (!cut) return null;
  const gw = W * 0.84;
  const gh = (gw * cut.h) / cut.w;
  const assembled = { x: (W - gw) / 2, y: H * 0.43 - gh / 2, w: gw, h: gh };
  const landStart = shot.frames - 8;
  const lp = shot.land ? ctx.m.inOut(progress(f, landStart, D, easeInOut)) : 0;
  const g = shot.land ? { x: interpolate(lp, [0, 1], [assembled.x, shot.land.x]), y: interpolate(lp, [0, 1], [assembled.y, shot.land.y]), w: interpolate(lp, [0, 1], [assembled.w, shot.land.w]), h: interpolate(lp, [0, 1], [assembled.h, shot.land.h]) } : assembled;
  const events = shot.events ?? cut.elements.map((_, i) => 4 + i * 6);
  const last = events[events.length - 1] ?? 0;
  const glow = progress(f, 0, last + 10, ctx.m.out);
  const texts = shot.texts ?? [];
  const field = shot.field ?? p.palette.dark;
  return (
    <AbsoluteFill style={{ background: field }}>
      <div style={{ position: "absolute", left: W * 0.5 - W * 0.6, top: H * 0.43 - W * 0.6, width: W * 1.2, height: W * 1.2, borderRadius: "50%", opacity: 0.22 * glow * (1 - lp), background: `radial-gradient(circle, ${p.palette.accent} 0%, transparent 62%)` }} />
      <div style={{ position: "absolute", left: g.x, top: g.y, width: g.w, height: g.h }}>
        {cut.elements.map((el, i) => {
          const s = spring({ frame: f - (events[i] ?? 0), fps: ctx.fps, config: { damping: 13, stiffness: 170, mass: 0.7 } });
          const pad = 0.012;
          const bx = Math.max(0, el.x - pad), by = Math.max(0, el.y - pad * 3);
          const bw = Math.min(1 - bx, el.w + 2 * pad), bh = Math.min(1 - by, el.h + pad * 6);
          return (
            <div key={i} style={{ position: "absolute", left: bx * g.w, top: by * g.h, width: bw * g.w, height: bh * g.h, overflow: "hidden", opacity: clamp01(s * 2), transform: `translateY(${(1 - s) * 70}px) scale(${0.55 + 0.45 * s}) rotate(${(1 - s) * (i % 2 ? -12 : 12)}deg)`, transformOrigin: "50% 80%" }}>
              <Img src={cut.src} style={{ position: "absolute", left: -bx * g.w, top: -by * g.h, width: g.w, height: g.h, maxWidth: "none" }} />
            </div>
          );
        })}
        <Sheen start={last + 8} dur={22} mask={cut.src} />
      </div>
      {texts.length ? <TextBlock ctx={ctx} texts={texts} placement={shot.placement ?? "bottom"} ink={luminance(field) > 0.4 ? p.palette.ink : p.palette.light} start={last + 4} end={landStart} align="center" /> : null}
    </AbsoluteFill>
  );
};

/** Foto em tela cheia com câmera com intenção (aproxima, revela, desce), texto legível pela luz. */
const Fullbleed: ShotRender = ({ ctx, shot, D }) => {
  const f = useCurrentFrame();
  const photo = ctx.p.photos[shot.photo ?? ""];
  if (!photo) return null;
  const rect = cameraMorph(ctx, photo, shot, f, D);
  const placement = shot.placement ?? "top";
  const mid = cameraAt(ctx, photo, shot, 0.5);
  const { ink, scrim } = inkFor(ctx, photo, mid, placement);
  const texts = shot.texts ?? [];
  const tIn = (shot.transitionFrames ?? 0) + 4;
  return (
    <AbsoluteFill style={{ background: shot.field ?? ctx.p.palette.dark, overflow: "hidden" }}>
      <Plate photo={photo} rect={rect} W={ctx.W} />
      {shot.kind === "macro" ? <Sheen start={Math.round(D * 0.35)} dur={30} intensity={0.22} /> : null}
      {ctx.p.language === "cinematic" || shot.kind === "macro" ? <div style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse at 50% 46%, transparent 52%, rgba(0,0,0,0.5) 100%)" }} /> : null}
      {shot.focus && photo.print ? <FocusBrackets rect={toScreen(photo.print, rect, ctx.W, ctx.H)} color={ctx.p.palette.accent} start={tIn + 6} end={shot.frames} /> : null}
      {texts.length ? <><Scrim placement={placement} color={scrim} H={ctx.H} opacity={progress(f, tIn - 4, tIn + 10) * (1 - progress(f, shot.frames - 8, shot.frames))} /><TextBlock ctx={ctx} texts={texts} placement={placement} ink={ink} start={tIn} end={shot.frames} spokenWords={shot.words} /></> : null}
    </AbsoluteFill>
  );
};

/** Faixas: as variantes empilhadas, a estampa no centro de cada faixa — a paleta da coleção num quadro. */
const Bands: ShotRender = ({ ctx, shot, D }) => {
  const f = useCurrentFrame();
  const { W, H, p } = ctx;
  const ids = (shot.photos ?? []).slice(0, 3);
  const gap = 10;
  const bandH = (H - gap * (ids.length - 1)) / ids.length;
  const events = shot.kind === "countdown" ? ids.map(() => 0) : shot.events ?? ids.map((_, i) => i * 8);
  const labels = (shot.texts ?? []).filter((t) => t.role === "label").map((t) => t.text);
  return (
    <AbsoluteFill style={{ background: shot.field ?? p.palette.dark }}>
      {ids.map((id, i) => {
        const photo = p.photos[id];
        if (!photo) return null;
        const rp = progress(f, events[i] ?? 0, (events[i] ?? 0) + 14, ctx.m.out);
        const base = bandFrame(photo, W / bandH, W);
        const zoom = 1 - (shot.kind === "countdown" ? 0.22 : 0.06) * progress(f, 0, D, shot.kind === "countdown" ? ctx.m.inOut : easeInOut);
        const rect = { x: base.x + (base.w * (1 - zoom)) / 2, y: base.y + (base.h * (1 - zoom)) / 2, w: base.w * zoom, h: base.h * zoom };
        const fromLeft = i % 2 === 0;
        const label = progress(f, (events[i] ?? 0) + 8, (events[i] ?? 0) + 20, ctx.m.out) * (1 - progress(f, shot.frames - 8, shot.frames, easeInOut));
        return (
          <div key={id} style={{ position: "absolute", left: 0, top: i * (bandH + gap), width: W, height: bandH, overflow: "hidden", clipPath: fromLeft ? `inset(0 ${(1 - rp) * 100}% 0 0)` : `inset(0 0 0 ${(1 - rp) * 100}%)` }}>
            <div style={{ position: "absolute", inset: 0, transform: `translateX(${(1 - rp) * (fromLeft ? -90 : 90)}px)` }}>
              <Plate photo={photo} rect={rect} W={W} />
            </div>
            {labels[i] ? (
              // Rótulo de opção (A/B): bloco de destaque com a letra, embaixo à esquerda (tecido livre, longe da estampa).
              <div style={{ position: "absolute", left: ctx.box.left, bottom: i === ids.length - 1 ? ctx.H * 0.06 : 30, display: "flex", alignItems: "center", gap: 16, opacity: label, transform: `translateX(${(1 - label) * -30}px)` }}>
                <div style={{ minWidth: 92, height: 92, display: "flex", alignItems: "center", justifyContent: "center", background: p.palette.accent, color: p.palette.dark, fontFamily: p.brand.display, fontSize: 72, lineHeight: 1 }}>{labels[i]}</div>
              </div>
            ) : photo.name ? (
              <div style={{ position: "absolute", left: ctx.box.left, bottom: 26, display: "flex", alignItems: "center", gap: 14, opacity: label, transform: `translateY(${(1 - label) * 14}px)` }}>
                <div style={{ width: 22, height: 22, background: photo.fabric ?? "#888", border: "2px solid rgba(255,255,255,0.85)" }} />
                <div style={{ fontFamily: SANS, fontSize: 30, letterSpacing: "0.22em", textTransform: "uppercase", color: "#FFFFFF", textShadow: "0 1px 10px rgba(0,0,0,0.55)" }}>{photo.name}</div>
              </div>
            ) : null}
          </div>
        );
      })}
      {(shot.texts ?? []).filter((t) => t.role === "caption").map((c, i) => <CaptionPill key={i} ctx={ctx} text={c.text} start={(events[ids.length - 1] ?? 0) + 6} end={shot.frames} y={bandH + gap / 2} spoken={shot.words} />)}
    </AbsoluteFill>
  );
};

/** Troca de cor com a estampa travada no mesmo lugar; a faixa da próxima cor varre o quadro. */
const VariantCycle: ShotRender = ({ ctx, shot, D }) => {
  const f = useCurrentFrame();
  const { W, H, p } = ctx;
  const ids = shot.photos ?? [];
  const ref = p.photos[ids[0] ?? ""];
  if (!ref) return null;
  const switches = shot.events ?? ids.slice(1).map((_, i) => Math.round(((i + 1) * shot.frames) / ids.length));
  const rect = cameraAt(ctx, ref, shot, f / D);
  const wipe = 9;
  let idx = 0;
  for (let i = 0; i < switches.length; i += 1) if (f >= switches[i]!) idx = i + 1;
  const current = p.photos[ids[idx]!]!;
  const nextIdx = idx + 1 < ids.length && f >= (switches[idx] ?? Infinity) - wipe ? idx + 1 : -1;
  const wp = nextIdx > 0 ? progress(f, switches[idx]! - wipe, switches[idx]!, easeInOut) : 0;
  const next = nextIdx > 0 ? p.photos[ids[nextIdx]!] : undefined;
  const labelFor = (i: number) => `${String(i + 1).padStart(2, "0")} · ${p.photos[ids[i]!]?.name ?? ""}`;
  const roll = progress(f, (switches[idx - 1] ?? 0), (switches[idx - 1] ?? 0) + 10, ctx.m.out);
  const exit = 1 - progress(f, shot.frames - 8, shot.frames, easeInOut);
  return (
    <AbsoluteFill style={{ background: p.palette.dark, overflow: "hidden" }}>
      <Plate photo={current} rect={alignRect(rect, ref, current)} W={W} />
      {next ? (
        <>
          <div style={{ position: "absolute", inset: 0, clipPath: `inset(${(1 - wp) * 100}% 0 0 0)` }}><Plate photo={next} rect={alignRect(rect, ref, next)} W={W} /></div>
          <div style={{ position: "absolute", left: 0, right: 0, top: (1 - wp) * H - 26, height: 26, background: next.fabric ?? p.palette.accent, opacity: wp < 1 ? 1 : 0 }} />
        </>
      ) : null}
      <div style={{ position: "absolute", left: ctx.box.left, ...((shot.placement ?? "top") === "bottom" ? { top: ctx.box.top } : { bottom: H - ctx.box.bottom + 8 }), overflow: "hidden", height: 44, opacity: exit }}>
        <div style={{ transform: `translateY(${(1 - roll) * 100}%)`, fontFamily: SANS, fontSize: 32, letterSpacing: "0.24em", textTransform: "uppercase", color: "#FFFFFF", textShadow: "0 1px 12px rgba(0,0,0,0.5)" }}>{labelFor(idx)}</div>
      </div>
      {shot.texts?.length ? <TextBlock ctx={ctx} texts={shot.texts} placement={shot.placement ?? "top"} ink={inkFor(ctx, current, alignRect(rect, ref, current), shot.placement ?? "top").ink} start={(shot.transitionFrames ?? 0) + 4} end={shot.frames} /> : null}
    </AbsoluteFill>
  );
};

/** Cartela tipográfica: o texto é a imagem (campo de cor da marca). */
const TypeCard: ShotRender = ({ ctx, shot, D }) => {
  const f = useCurrentFrame();
  const field = shot.field ?? ctx.p.palette.dark;
  // Cartela de respiro: o texto aproxima devagar (tensão), em vez de ficar parado.
  const push = 1 + 0.07 * progress(f, 0, D, easeInOut);
  return (
    <AbsoluteFill style={{ background: field }}>
      <AbsoluteFill style={{ transform: `scale(${push})` }}>
        <TextBlock ctx={ctx} texts={shot.texts ?? []} placement={shot.placement ?? "center"} ink={luminance(field) > 0.4 ? ctx.p.palette.ink : ctx.p.palette.light} start={(shot.transitionFrames ?? 0) + 2} end={shot.frames + 40} spokenWords={shot.words} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/**
 * Cartão final: a logo OFICIAL nasce de uma linha de luz, o título fecha a ideia, o botão pede a ação e
 * as fotos do produto ficam em cartões no rodapé (o produto continua na tela até o último quadro).
 */
const LogoResolve: ShotRender = ({ ctx, shot }) => {
  const f = useCurrentFrame();
  const { W, H, p, box } = ctx;
  const requested = shot.field ?? p.palette.light;
  // Logo escura em fundo escuro (ou clara em fundo claro) some: troca o FUNDO, nunca a logo.
  const field = p.logoTone === "dark" && luminance(requested) < 0.35 ? p.palette.light : p.logoTone === "light" && luminance(requested) > 0.6 ? p.palette.dark : requested;
  const start = (shot.transitionFrames ?? 0) + 1;
  const line = progress(f, start, start + 10, ctx.m.out);
  const open = progress(f, start + 7, start + 22, ctx.m.out);
  const lineFade = 1 - progress(f, start + 18, start + 30, easeInOut);
  const lw = W * 0.56;
  const lh = lw / (p.logoAspect ?? 1);
  const logoY = box.top + 40;
  const headline = shot.texts?.find((t) => t.role === "headline");
  const cta = shot.texts?.find((t) => t.role === "cta");
  const strip = shot.strip ?? [];
  const ink = luminance(field) > 0.4 ? p.palette.ink : p.palette.light;
  const button = spring({ frame: f - (start + 30), fps: ctx.fps, config: { damping: 12, stiffness: 150, mass: 0.8 } });
  const headY = logoY + lh + 70;
  const hs = headline ? typeSpec(ctx, "headline") : undefined;
  const headLines = headline && hs ? wrapTokens(tokens(hs.upper ? headline.text.toUpperCase() : headline.text), hs.chars) : [];
  const headSize = hs && headLines.length ? Math.min(hs.size, box.width / Math.max(1, Math.max(...headLines.map((l) => l.map((t) => t.word).join(" ").length)) * (hs.factor + hs.tracking))) : 0;
  const buttonY = headY + headLines.length * headSize * (hs?.lineHeight ?? 1) * 1.12 + 60;
  const push = 1 + 0.035 * progress(f, start + 20, shot.frames + 30, easeInOut);
  return (
    <AbsoluteFill style={{ background: field }}>
      <AbsoluteFill style={{ transform: `scale(${push})`, transformOrigin: "50% 40%" }}>
      <div style={{ position: "absolute", left: (W - W * 0.84 * line) / 2, top: logoY + lh / 2 - 1, width: W * 0.84 * line, height: 3, background: p.palette.accent, opacity: lineFade, boxShadow: `0 0 24px 4px ${p.palette.accent}` }} />
      {p.logo ? <Img src={p.logo} style={{ position: "absolute", left: (W - lw) / 2, top: logoY, width: lw, height: lh, clipPath: `inset(${(1 - open) * 50}% 0 ${(1 - open) * 50}% 0)` }} /> : null}
      {headline ? (
        <div style={{ position: "absolute", left: box.left, width: box.width, top: headY }}>
          <Lines ctx={ctx} text={headline} start={start + 16} end={shot.frames + 60} ink={ink} align="center" maxWidth={box.width} />
        </div>
      ) : null}
      {cta ? (
        <div style={{ position: "absolute", left: 0, right: 0, top: buttonY, display: "flex", justifyContent: "center", opacity: clamp01(button * 1.5), transform: `scale(${0.7 + 0.3 * button})` }}>
          <div style={{ position: "relative", overflow: "hidden", display: "flex", alignItems: "center", gap: 18, padding: "26px 46px", borderRadius: 14, background: p.palette.accent, color: p.palette.dark, fontFamily: SANS, fontSize: 36, letterSpacing: "0.16em", textTransform: "uppercase", boxShadow: "0 18px 40px rgba(0,0,0,0.22)" }}>
            {cta.text}{/\b(site|link|loja|compr|acess|saiba)/i.test(cta.text) ? <span style={{ fontSize: 34 }}>↗</span> : null}
            <Sheen start={start + 52} dur={24} intensity={0.6} />
          </div>
        </div>
      ) : null}
      {strip.map((id, i) => {
        const photo = p.photos[id];
        if (!photo) return null;
        const s = spring({ frame: f - (start + 20 + i * 4), fps: ctx.fps, config: { damping: 14, stiffness: 120, mass: 0.9 } });
        const cw = 250, ch = cw * 1.28;
        const rect = framing(photo, "chest", cw / ch, cw, 3);
        const x = W / 2 + (i - (strip.length - 1) / 2) * (cw + 30) - cw / 2;
        return (
          <div key={id} style={{ position: "absolute", left: x, top: box.bottom - ch - 10 + (1 - s) * 260, width: cw, height: ch, overflow: "hidden", borderRadius: 10, border: "6px solid #FFFFFF", boxShadow: "0 22px 40px rgba(0,0,0,0.28)", transform: `rotate(${(i - 1) * 4 * s}deg)`, opacity: clamp01(s * 1.4) }}>
            <Plate photo={photo} rect={rect} W={cw} />
          </div>
        );
      })}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/** Gancho: frase curta e GIGANTE já no primeiro quadro, chegando de perto sobre o detalhe do produto. */
const HookType: ShotRender = ({ ctx, shot, D }) => {
  const f = useCurrentFrame();
  const photo = ctx.p.photos[shot.photo ?? ""];
  const rect = photo ? cameraAt(ctx, photo, shot, f / D) : undefined;
  const headline = shot.texts?.find((t) => t.role === "headline");
  // O texto do gancho nunca cruza o traço: vai para baixo da estampa (no fim da câmera) ou para o topo.
  const end = photo ? cameraAt(ctx, photo, shot, 1) : undefined;
  const pr = photo?.print && end ? toScreen(photo.print, end, ctx.W, ctx.H) : undefined;
  // Sem foto (gancho só tipográfico): o texto ocupa o centro óptico da tela.
  const below = pr ? Math.min(ctx.H, pr.y + pr.h) + 40 : photo ? ctx.H * 0.6 : ctx.H * 0.36;
  const top = below + 300 < ctx.box.bottom ? below : ctx.box.top + 10;
  return (
    <AbsoluteFill style={{ background: shot.field ?? ctx.p.palette.dark, overflow: "hidden" }}>
      {photo && rect ? <div style={{ position: "absolute", inset: 0, transform: `scale(${1 + 0.14 * (1 - progress(f, 0, 9, ctx.m.out))})` }}><Plate photo={photo} rect={rect} W={ctx.W} /></div> : null}
      {headline && pr && top < pr.y + pr.h ? <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: top + 360, background: "linear-gradient(to bottom, rgba(0,0,0,0.62) 0%, rgba(0,0,0,0.45) 70%, transparent 100%)" }} /> : null}
      {headline ? (
        <div style={{ position: "absolute", left: ctx.box.left, width: ctx.box.width, top }}>
          <Lines ctx={{ ...ctx, p: { ...ctx.p, language: "graphic" } }} text={{ ...headline, text: headline.text }} start={0} end={shot.frames} ink={ctx.p.palette.light} align="center" maxWidth={ctx.box.width} scaleIn />
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

/** O traço se DESENHA: a estampa real (recorte da foto) é revelada ao longo da linha, com ponta de luz. */
const TraceDraw: ShotRender = ({ ctx, shot, D }) => {
  const f = useCurrentFrame();
  const { W, H, p } = ctx;
  const cut = p.cutout;
  if (!cut) return null;
  const gh = Math.min(H * 0.42, (W * 0.86 * cut.h) / cut.w);
  const gw = (gh * cut.w) / cut.h;
  const assembled = { x: (W - gw) / 2, y: H * 0.42 - gh / 2, w: gw, h: gh };
  const s0 = shot.events?.[0] ?? 4;
  const s1 = shot.events?.[1] ?? Math.round(shot.frames * 0.78);
  const dp = progress(f, s0, s1, ctx.m.out);
  const landStart = shot.frames - 8;
  const lp = shot.land ? ctx.m.inOut(progress(f, landStart, D, easeInOut)) : 0;
  const g = shot.land ? { x: interpolate(lp, [0, 1], [assembled.x, shot.land.x]), y: interpolate(lp, [0, 1], [assembled.y, shot.land.y]), w: interpolate(lp, [0, 1], [assembled.w, shot.land.w]), h: interpolate(lp, [0, 1], [assembled.h, shot.land.h]) } : assembled;
  const trace = cut.trace ?? [];
  const ty = trace.length ? trace[Math.min(trace.length - 1, Math.floor(dp * trace.length))]! : 0.5;
  const edge = dp * 100;
  const mask = `linear-gradient(to right, #000 ${edge - 1.5}%, transparent ${edge + 1.5}%)`;
  const field = shot.field ?? p.palette.dark;
  const texts = shot.texts ?? [];
  const photo = shot.photo ? p.photos[shot.photo] : undefined;
  if (photo?.print) {
    const rect = cameraMorph(ctx, photo, shot, f, D);
    const pr = toScreen(photo.print, rect, W, H);
    const fade = progress(f, s1 + 4, s1 + 22, easeInOut);
    const goldMask: React.CSSProperties = { WebkitMaskImage: `url(${cut.src})`, maskImage: `url(${cut.src})`, WebkitMaskSize: "100% 100%", maskSize: "100% 100%" };
    return (
      <AbsoluteFill style={{ background: field, overflow: "hidden" }}>
        <Plate photo={photo} rect={rect} W={W} />
        <div style={{ position: "absolute", left: pr.x, top: pr.y, width: pr.w, height: pr.h, opacity: 1 - fade, WebkitMaskImage: dp >= 1 ? undefined : mask, maskImage: dp >= 1 ? undefined : mask }}>
          <div style={{ position: "absolute", inset: 0, background: p.palette.accent, filter: "drop-shadow(0 0 10px rgba(255,210,90,0.9))", ...goldMask }} />
        </div>
        {dp > 0 && dp < 1 ? <div style={{ position: "absolute", left: pr.x + dp * pr.w - 12, top: pr.y + ty * pr.h - 12, width: 24, height: 24, borderRadius: "50%", background: "#FFFFFF", boxShadow: `0 0 26px 10px ${p.palette.accent}` }} /> : null}
        {texts.length ? <TextBlock ctx={ctx} texts={texts} placement={shot.placement ?? "top"} ink={inkFor(ctx, photo, rect, shot.placement ?? "top").ink} start={(shot.transitionFrames ?? 0) + 4} end={shot.frames} spokenWords={shot.words} /> : null}
      </AbsoluteFill>
    );
  }
  return (
    <AbsoluteFill style={{ background: field }}>
      <div style={{ position: "absolute", left: W * 0.5 - W * 0.65, top: assembled.y + gh / 2 - W * 0.65, width: W * 1.3, height: W * 1.3, borderRadius: "50%", opacity: 0.2 * (1 - lp), background: `radial-gradient(circle, ${p.palette.accent} 0%, transparent 60%)` }} />
      <div style={{ position: "absolute", left: g.x, top: g.y, width: g.w, height: g.h, WebkitMaskImage: dp >= 1 ? undefined : mask, maskImage: dp >= 1 ? undefined : mask }}>
        <Img src={cut.src} style={{ width: "100%", height: "100%" }} />
      </div>
      {dp > 0 && dp < 1 ? <div style={{ position: "absolute", left: g.x + dp * g.w - 14, top: g.y + ty * g.h - 14, width: 28, height: 28, borderRadius: "50%", background: "#FFFFFF", boxShadow: `0 0 26px 10px ${p.palette.accent}` }} /> : null}
      <div style={{ position: "absolute", left: g.x, top: g.y, width: g.w, height: g.h }}><Sheen start={s1 + 2} dur={20} mask={cut.src} /></div>
      {texts.length ? <TextBlock ctx={ctx} texts={texts} placement={shot.placement ?? "bottom"} ink={luminance(field) > 0.4 ? p.palette.ink : p.palette.light} start={4} end={landStart} /> : null}
    </AbsoluteFill>
  );
};

/** Contagem regressiva sobre a comparação (o produto continua na tela): um número por batida. */
const Countdown: ShotRender = (props) => {
  const f = useCurrentFrame();
  const { ctx, shot } = props;
  const marks = shot.events ?? [0, 15, 30];
  let idx = 0;
  for (let i = 0; i < marks.length; i += 1) if (f >= marks[i]!) idx = i;
  const local = f - (marks[idx] ?? 0);
  const pop = spring({ frame: local, fps: ctx.fps, config: { damping: 11, stiffness: 190, mass: 0.6 } });
  const ring = progress(local, 0, (marks[1] ?? 15) - (marks[0] ?? 0), easeInOut);
  const n = marks.length - idx;
  return (
    <AbsoluteFill>
      <Bands {...props} />
      <div style={{ position: "absolute", left: ctx.W / 2 - 130, top: ctx.H / 2 - 130, width: 260, height: 260, borderRadius: "50%", background: ctx.p.palette.dark, display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${0.6 + 0.4 * pop})`, boxShadow: "0 20px 60px rgba(0,0,0,0.45)" }}>
        <svg style={{ position: "absolute", inset: 0 }} width={260} height={260}><circle cx={130} cy={130} r={118} fill="none" stroke={ctx.p.palette.accent} strokeWidth={6} strokeDasharray={2 * Math.PI * 118} strokeDashoffset={ring * 2 * Math.PI * 118} transform="rotate(-90 130 130)" /></svg>
        <div style={{ fontFamily: ctx.p.brand.display, fontSize: 170, lineHeight: 1, color: ctx.p.palette.light }}>{n}</div>
      </div>
    </AbsoluteFill>
  );
};

/**
 * Tipografia vazada: palavra(s) GIGANTE(S) com a foto real dentro das letras; depois a máscara se abre da
 * faixa do texto até a foto inteira. O produto é revelado pela palavra — não por um zoom.
 */
const TypeMask: ShotRender = ({ ctx, shot, D }) => {
  const f = useCurrentFrame();
  const { W, H, p } = ctx;
  const photo = p.photos[shot.photo ?? ""];
  const headline = shot.texts?.find((t) => t.role === "headline");
  if (!photo || !headline) return null;
  const rect = cameraMorph(ctx, photo, shot, f, D);
  const t = imageTransform(photo, rect, W);
  const word = headline.text.replace(/\*/g, "").toUpperCase();
  const lines = wrap(word, 7);
  const size = Math.min(H * 0.2, (W * 0.92) / Math.max(1, Math.max(...lines.map((l) => l.length)) * 0.62));
  const open = progress(f, Math.round(D * 0.5), Math.round(D * 0.82), ctx.m.inOut);
  const bandTop = H * 0.5 - (lines.length * size * 0.95) / 2;
  const bandH = lines.length * size * 0.95;
  const top = interpolate(open, [0, 1], [bandTop / H, 0]) * 100, bottom = interpolate(open, [0, 1], [(H - bandTop - bandH) / H, 0]) * 100;
  const said = spokenFrames(lines.flatMap((l) => l.split(" ").map((w) => ({ word: w }))), shot.words);
  let k = 0;
  // Letras cheias de foto ESCURA somem num fundo escuro: o fundo vira o claro da marca (e vice-versa).
  const under = lumaUnder(photo.luma, { x: 0, y: bandTop, w: W, h: bandH }, rect, W, H).mean;
  const requested = shot.field ?? p.palette.dark;
  const field = under < 110 && luminance(requested) < 0.35 ? p.palette.light : under > 170 && luminance(requested) > 0.6 ? p.palette.dark : requested;
  return (
    <AbsoluteFill style={{ background: field, overflow: "hidden" }}>
      <div style={{ position: "absolute", inset: 0, clipPath: `inset(${top}% 0 ${bottom}% 0)`, opacity: open > 0 ? 1 : 0 }}><Plate photo={photo} rect={rect} W={W} /></div>
      <div style={{ position: "absolute", left: 0, right: 0, top: bandTop, display: "flex", flexDirection: "column", alignItems: "center", opacity: 1 - open * 0.9 }}>
        {lines.map((line, i) => (
          <div key={i} style={{ display: "flex", gap: size * 0.18, overflow: "hidden", height: size * 0.95 }}>
            {line.split(" ").map((w, j) => {
              const at = said[k++] ?? 2 + i * 4 + j * 3;
              // Letras já presentes (esmaecidas) desde o 1º quadro; ganham corpo quando a palavra é dita.
              const wp = 0.35 + 0.65 * spring({ frame: f - at, fps: ctx.fps, config: { damping: 15, stiffness: 140, mass: 0.8 } });
              return (
                <span key={j} style={{ fontFamily: p.brand.display, fontSize: size, lineHeight: 0.95, letterSpacing: "-0.02em", color: "transparent", backgroundImage: `url(${photo.src})`, backgroundSize: `${photo.w * t.scale}px ${photo.h * t.scale}px`, backgroundPosition: `${t.left}px ${t.top - bandTop - i * size * 0.95}px`, WebkitBackgroundClip: "text", backgroundClip: "text", WebkitTextStroke: `1.5px ${p.palette.accent}`, transform: `translateY(${(1 - wp) * 30}%)`, opacity: wp, display: "inline-block" }}>{w}</span>
              );
            })}
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
};

/**
 * Página editorial assimétrica: a foto num painel deslocado, com PROFUNDIDADE (a foto anda mais devagar que
 * o painel e o painel gira levemente em 3D), e uma coluna tipográfica que segue a fala.
 */
const EditorialSplit: ShotRender = ({ ctx, shot, D }) => {
  const f = useCurrentFrame();
  const { W, H, p, box } = ctx;
  const photo = p.photos[shot.photo ?? ""];
  if (!photo) return null;
  const panel = { x: W * 0.16, y: H * 0.11, w: W * 0.84, h: H * 0.56 };
  const enter = progress(f, (shot.transitionFrames ?? 0), (shot.transitionFrames ?? 0) + 16, ctx.m.out);
  const drift = progress(f, 0, D, easeInOut);
  const rect = cameraMorph(ctx, photo, shot, f, D, panel.w / panel.h, panel.w, panel.h);
  const field = shot.field ?? p.palette.dark;
  const ink = luminance(field) > 0.4 ? p.palette.ink : p.palette.light;
  const texts = shot.texts ?? [];
  return (
    <AbsoluteFill style={{ background: field, perspective: 2200 }}>
      <div style={{ position: "absolute", left: box.left, top: panel.y + panel.h * 0.12, width: 2, height: panel.h * 0.76 * enter, background: p.palette.accent }} />
      <div style={{ position: "absolute", left: panel.x, top: panel.y, width: panel.w, height: panel.h, overflow: "hidden", clipPath: `inset(${(1 - enter) * 100}% 0 0 0)`, transform: `translateY(${-drift * 24}px) rotateY(${(1 - drift) * -4}deg)`, transformOrigin: "100% 50%", boxShadow: "0 40px 90px rgba(0,0,0,0.45)" }}>
        <div style={{ position: "absolute", inset: 0, transform: `translateY(${drift * 18}px) scale(1.04)` }}><Plate photo={photo} rect={rect} W={panel.w} /></div>
      </div>
      {texts.length ? (
        <div style={{ position: "absolute", left: box.left + 28, width: box.width - 28, top: panel.y + panel.h + 56 }}>
          {texts.filter((t) => t.role === "kicker").map((t, i) => <Lines key={`k${i}`} ctx={ctx} text={t} start={(shot.transitionFrames ?? 0) + 4} end={shot.frames} ink={p.palette.accent} align="left" maxWidth={box.width - 28} />)}
          {texts.filter((t) => t.role === "headline").map((t, i) => <Lines key={`h${i}`} ctx={ctx} text={t} start={(shot.transitionFrames ?? 0) + 8} end={shot.frames} ink={ink} align="left" maxWidth={box.width - 28} spoken={shot.words} />)}
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------------------------
// Demonstração de interface (gravação REAL de tela): aparelho, foco num elemento medido, varredura do gráfico
// ---------------------------------------------------------------------------------------------

/** A gravação no tempo certo (ou congelada no 1º quadro do trecho). */
const Screen: React.FC<{ ctx: Ctx; shot: SpotShot; style: React.CSSProperties }> = ({ ctx, shot, style }) => {
  const video = ctx.p.videos?.[shot.video ?? ""];
  if (!video) return null;
  const el = <OffthreadVideo src={video.src} startFrom={Math.round((shot.sourceStart ?? 0) * ctx.fps)} muted style={{ ...style, objectFit: "fill" }} />;
  return shot.freeze ? <Freeze frame={0}>{el}</Freeze> : el;
};

type Placement = { left: number; top: number; scale: number };

/** Celular inteiro (tela da gravação dentro do aparelho), centrado um pouco acima do meio. */
function deviceFit(ctx: Ctx, video: SpotVideo): Placement & { screenW: number; screenH: number } {
  // Aparelho grande (menos vazio em volta): 80% da altura.
  const screenH = ctx.H * 0.8;
  const scale = screenH / video.h;
  const screenW = video.w * scale;
  return { left: (ctx.W - screenW) / 2, top: ctx.H * 0.47 - screenH / 2, scale, screenW, screenH };
}

/** Onde a gravação fica para que a REGIÃO ocupe o alvo (largura ~90% da tela, centro em 42% da altura). */
function regionFit(ctx: Ctx, video: SpotVideo, r: Frac): Placement & { target: Frac } {
  // Legibilidade no celular: o elemento ocupa quase toda a largura (94%) e até 56% da altura.
  const maxW = ctx.W * 0.94, maxH = ctx.H * 0.56;
  const rw = r.w * video.w, rh = r.h * video.h;
  const scale = Math.min(maxW / rw, maxH / rh);
  const target = { x: (ctx.W - rw * scale) / 2, y: ctx.H * 0.42 - (rh * scale) / 2, w: rw * scale, h: rh * scale };
  return { left: target.x - r.x * video.w * scale, top: target.y - r.y * video.h * scale, scale, target };
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Caminho da câmera: aparelho → região 1 → região 2… (entra em 16 quadros; troca de região em 14). */
function focusPath(ctx: Ctx, shot: SpotShot, video: SpotVideo, f: number, D: number) {
  const fit = deviceFit(ctx, video);
  // Mesma página do plano anterior: a câmera parte de onde ele terminou (a dissolvência vira movimento contínuo).
  const whole: Placement & { target: Frac } = shot.fromRegion ? regionFit(ctx, video, shot.fromRegion) : { left: fit.left, top: fit.top, scale: fit.scale, target: { x: fit.left, y: fit.top, w: fit.screenW, h: fit.screenH } };
  const regions = shot.regions?.length ? shot.regions : [{ x: 0, y: 0, w: 1, h: 1 }];
  const stops = regions.map((r) => regionFit(ctx, video, r));
  const n = stops.length;
  let from = whole, to = stops[0]!, t = progress(f, 0, 24, ctx.m.inOut), index = 0;
  for (let k = 1; k < n; k += 1) {
    const at = Math.round((D * k) / n);
    if (f >= at) { from = stops[k - 1]!; to = stops[k]!; t = progress(f, at, at + 22, ctx.m.inOut); index = k; }
  }
  // Escala interpolada em log (aproximação sem "pulo"); posição e moldura acompanham.
  const scale = Math.exp(mix(Math.log(from.scale), Math.log(to.scale), t));
  const target = { x: mix(from.target.x, to.target.x, t), y: mix(from.target.y, to.target.y, t), w: mix(from.target.w, to.target.w, t), h: mix(from.target.h, to.target.h, t) };
  return { left: mix(from.left, to.left, t), top: mix(from.top, to.top, t), scale, target, settled: t >= 1, index, segmentStart: index ? Math.round((D * index) / n) : 0, segmentEnd: Math.round((D * (index + 1)) / n) };
}

/** Textos do plano de interface: título no alto (segue a fala) e rótulo junto do elemento. */
const UiTexts: React.FC<{ ctx: Ctx; shot: SpotShot; target?: Frac; labelAt?: number }> = ({ ctx, shot, target, labelAt = 0 }) => {
  const f = useCurrentFrame();
  const headline = shot.texts?.find((t) => t.role === "headline");
  const label = shot.texts?.find((t) => t.role === "label" || t.role === "kicker");
  const lp = progress(f, labelAt, labelAt + 12, ctx.m.out);
  // O rótulo é o TÍTULO do momento: grande, no alto, acima do elemento em foco (nunca por cima do texto da página).
  // Faixa fixa no alto durante o plano todo: a câmera troca de elemento e o título não pousa em cima da página.
  const labelTop = Math.max(ctx.box.top + 20, ctx.H * 0.1);
  void target;
  return (
    <>
      {headline ? (
        <div style={{ position: "absolute", left: ctx.box.left, width: ctx.box.width, top: ctx.box.top }}>
          <Lines ctx={{ ...ctx, p: { ...ctx.p, language: "graphic" } }} text={headline} start={2} end={shot.frames} ink={ctx.p.palette.light} align="center" maxWidth={ctx.box.width} spoken={shot.words} />
        </div>
      ) : null}
      {label && lp > 0 ? (
        <div style={{ position: "absolute", left: 0, right: 0, top: labelTop, display: "flex", justifyContent: "center", opacity: lp, transform: `translateY(${(1 - lp) * 18}px)` }}>
          <div style={{ fontFamily: ctx.p.brand.display, fontSize: 112, lineHeight: 1, letterSpacing: "0.005em", textTransform: "uppercase", color: ctx.p.palette.dark, background: ctx.p.palette.accent, padding: "14px 34px 6px", borderRadius: 14, boxShadow: `0 18px 50px rgba(0,0,0,0.45)`, clipPath: `inset(0 ${(1 - lp) * 100}% 0 0)` }}>{label.text.replace(/\*/g, "")}</div>
        </div>
      ) : null}
    </>
  );
};

/** Fundo da marca com brilho suave atrás do aparelho (profundidade). */
const UiField: React.FC<{ ctx: Ctx; shot: SpotShot }> = ({ ctx, shot }) => (
  <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 46%, ${ctx.p.palette.accent}2e 0%, ${shot.field ?? ctx.p.palette.dark} 58%)` }} />
);

/** Gravação dentro do celular, entrando em profundidade (giro 3D leve) e com avanço lento de câmera. */
const UiDevice: ShotRender = ({ ctx, shot, D }) => {
  const f = useCurrentFrame();
  const video = ctx.p.videos?.[shot.video ?? ""];
  if (!video) return null;
  const fit = deviceFit(ctx, video);
  // Entrada calma (0,8 s): o olho acompanha o aparelho antes da leitura.
  const enter = progress(f, 0, 24, ctx.m.out);
  const drift = progress(f, 0, D, easeInOut);
  const bezel = 18;
  return (
    <AbsoluteFill style={{ overflow: "hidden", perspective: 2400 }}>
      <UiField ctx={ctx} shot={shot} />
      <div style={{ position: "absolute", left: fit.left - bezel, top: fit.top - bezel, width: fit.screenW + bezel * 2, height: fit.screenH + bezel * 2, borderRadius: 74, background: "#050608", boxShadow: `0 60px 120px rgba(0,0,0,0.55), 0 0 0 2px ${ctx.p.palette.accent}40`, transform: `translateY(${(1 - enter) * 120}px) rotateY(${(1 - enter) * -8}deg) scale(${1 + drift * 0.045})`, transformOrigin: "50% 60%" }}>
        <div style={{ position: "absolute", left: bezel, top: bezel, width: fit.screenW, height: fit.screenH, borderRadius: 58, overflow: "hidden", background: "#000" }}>
          <Screen ctx={ctx} shot={shot} style={{ width: fit.screenW, height: fit.screenH }} />
        </div>
      </div>
      <UiTexts ctx={ctx} shot={shot} />
    </AbsoluteFill>
  );
};

/** A câmera entra no elemento MEDIDO da gravação; o resto escurece (holofote) e o rótulo aparece junto dele. */
const UiFocus: ShotRender = ({ ctx, shot, D }) => {
  const f = useCurrentFrame();
  const video = ctx.p.videos?.[shot.video ?? ""];
  if (!video) return null;
  const cam = focusPath(ctx, shot, video, f, D);
  const spot = progress(f, 10, 24, ctx.m.out) * (cam.index > 0 ? progress(f, cam.segmentStart + 8, cam.segmentStart + 20, ctx.m.out) : 1);
  const scanning = shot.kind === "chart_trace" && cam.index === 0;
  const scan = scanning ? progress(f, 18, Math.max(30, cam.segmentEnd - 6), easeInOut) : 0;
  const t = cam.target;
  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      <UiField ctx={ctx} shot={shot} />
      <div style={{ position: "absolute", left: cam.left, top: cam.top, width: video.w * cam.scale, height: video.h * cam.scale, borderRadius: 24, overflow: "hidden" }}>
        <Screen ctx={ctx} shot={shot} style={{ width: video.w * cam.scale, height: video.h * cam.scale }} />
      </div>
      {/* Holofote: o entorno escurece; a moldura de destaque segue a região. */}
      <div style={{ position: "absolute", left: t.x - 14, top: t.y - 14, width: t.w + 28, height: t.h + 28, borderRadius: 22, boxShadow: `0 0 0 4000px rgba(5,9,24,${0.74 * spot})`, outline: `3px solid ${ctx.p.palette.accent}`, outlineOffset: 0, opacity: 1 }} />
      {shot.conceal && cam.index === 0 ? (
        // Curiosidade: o elemento fica escondido (desfocado) com um "?" pulsando — a resposta vem no plano seguinte.
        <div style={{ position: "absolute", left: t.x, top: t.y, width: t.w, height: t.h, borderRadius: 18, overflow: "hidden", backdropFilter: "blur(16px)", WebkitBackdropFilter: "blur(16px)", background: `${ctx.p.palette.dark}66`, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <div style={{ fontFamily: ctx.p.brand.display, fontSize: Math.min(t.h * 0.9, 220), lineHeight: 1, color: ctx.p.palette.accent, transform: `scale(${1 + 0.06 * Math.sin(f / 5)})`, textShadow: `0 0 40px ${ctx.p.palette.accent}88` }}>?</div>
        </div>
      ) : null}
      {scanning && scan > 0 && scan < 1 ? (
        <>
          <div style={{ position: "absolute", left: t.x, top: t.y, width: t.w * scan, height: t.h, background: `${ctx.p.palette.accent}22`, mixBlendMode: "screen" }} />
          <div style={{ position: "absolute", left: t.x + t.w * scan - 2, top: t.y - 8, width: 4, height: t.h + 16, background: ctx.p.palette.accent, boxShadow: `0 0 24px 8px ${ctx.p.palette.accent}aa` }} />
        </>
      ) : null}
      <UiTexts ctx={ctx} shot={shot} target={cam.settled ? t : undefined} labelAt={shot.kind === "chart_trace" ? Math.max(24, cam.segmentStart + 18) : 20} />
    </AbsoluteFill>
  );
};

/** Frase grande por cima da interface desfocada (virada de ideia sem sair da tela). */
const TypeOverUi: ShotRender = ({ ctx, shot }) => {
  const video = ctx.p.videos?.[shot.video ?? ""];
  const headline = shot.texts?.find((t) => t.role === "headline");
  return (
    <AbsoluteFill style={{ background: ctx.p.palette.dark, overflow: "hidden" }}>
      {/* A página REAL reconhecível (leve desfoque, escurecida no alto) — o gancho mostra a oferta, não um fundo vazio. */}
      {video ? <div style={{ position: "absolute", left: 0, right: 0, top: ctx.H * 0.12, height: ctx.H * 0.88, filter: "blur(2.5px) brightness(0.72)" }}><Screen ctx={ctx} shot={shot} style={{ width: ctx.W, height: ctx.W * (video.h / video.w) }} /></div> : null}
      <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: ctx.H * 0.5, background: `linear-gradient(to bottom, ${ctx.p.palette.dark} 0%, ${ctx.p.palette.dark}ee 45%, transparent 100%)` }} />
      {headline ? (
        <div style={{ position: "absolute", left: ctx.box.left, width: ctx.box.width, top: ctx.H * 0.1 }}>
          <Lines ctx={{ ...ctx, p: { ...ctx.p, language: "graphic" } }} text={headline} start={0} end={shot.frames} ink={ctx.p.palette.light} align="center" maxWidth={ctx.box.width} scaleIn spoken={shot.words} />
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

const RENDER: Record<SpotShotKind, ShotRender> = { stage: () => null, ui_device: UiDevice, ui_focus: UiFocus, chart_trace: UiFocus, type_over_ui: TypeOverUi, hook_type: HookType, type_mask: TypeMask, editorial_split: EditorialSplit, trace_draw: TraceDraw, countdown: Countdown, print_assemble: PrintAssemble, fullbleed: Fullbleed, macro: Fullbleed, bands: Bands, variant_cycle: VariantCycle, type_card: TypeCard, logo_resolve: LogoResolve };

// ---------------------------------------------------------------------------------------------
// Transições coordenadas (a ENTRADA de um plano por cima da saída do anterior)
// ---------------------------------------------------------------------------------------------

function printCenter(ctx: Ctx, shot: SpotShot): { x: number; y: number } {
  const photo = ctx.p.photos[shot.photo ?? shot.photos?.[0] ?? ""];
  if (!photo?.print) return { x: ctx.W / 2, y: ctx.H / 2 };
  const s = toScreen(photo.print, cameraAt(ctx, photo, shot, 0), ctx.W, ctx.H);
  return { x: s.x + s.w / 2, y: s.y + s.h / 2 };
}

const ShotLayer: React.FC<{ ctx: Ctx; shot: SpotShot; D: number; children: React.ReactNode }> = ({ ctx, shot, D, children }) => {
  const f = useCurrentFrame();
  const T = shot.transitionFrames ?? 0;
  const tr = shot.transition ?? "cut";
  const t = T > 0 ? progress(f, 0, T, easeInOut) : 1;
  let style: React.CSSProperties = {};
  let band: React.ReactNode = null;
  if (t < 1) {
    if (tr === "color_wipe") {
      const lead = clamp01((f / T) * 1.35);
      const trail = clamp01((f / T - 0.3) / 0.7);
      style = { clipPath: `inset(${(1 - ctx.m.inOut(trail)) * 100}% 0 0 0)` };
      band = <div style={{ position: "absolute", left: 0, right: 0, top: (1 - ctx.m.inOut(lead)) * ctx.H, bottom: ctx.m.inOut(trail) * ctx.H, background: shot.transitionColor ?? ctx.p.palette.accent }} />;
    } else if (tr === "mask_reveal") {
      style = { clipPath: `inset(${(1 - t) * 46}% ${(1 - t) * 40}% ${(1 - t) * 46}% ${(1 - t) * 40}%)` };
    } else if (tr === "iris_print") {
      const c = printCenter(ctx, shot);
      style = { clipPath: `circle(${t * Math.hypot(ctx.W, ctx.H)}px at ${c.x}px ${c.y}px)` };
    } else if (tr === "slide_up") {
      style = { transform: `translateY(${(1 - t) * 100}%)`, boxShadow: "0 -40px 80px rgba(0,0,0,0.35)" };
    } else if (tr === "dissolve" || tr === "match_print") {
      style = { opacity: t };
    } else if (tr === "morph") {
      style = { opacity: clamp01(f / 5) };
    }
  }
  return (
    <>
      <AbsoluteFill style={style}>{children}</AbsoluteFill>
      {band}
    </>
  );
};

// ---------------------------------------------------------------------------------------------
// Camadas persistentes (identidade)
// ---------------------------------------------------------------------------------------------

const Grain: React.FC<{ amount: number }> = ({ amount }) => {
  const f = useCurrentFrame();
  const { width, height } = useVideoConfig();
  if (amount <= 0) return null;
  return (
    <svg style={{ position: "absolute", left: 0, top: 0, opacity: amount, mixBlendMode: "overlay", transform: "scale(2)", transformOrigin: "0 0", pointerEvents: "none" }} width={Math.ceil(width / 2)} height={Math.ceil(height / 2)}>
      <filter id="spot-grain"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves={2} seed={Math.floor(f / 2) % 9} /></filter>
      <rect width="100%" height="100%" filter="url(#spot-grain)" />
    </svg>
  );
};

const Identity: React.FC<{ ctx: Ctx; total: number }> = ({ ctx, total }) => {
  const f = useCurrentFrame();
  const { p, box, W } = ctx;
  if (p.language !== "editorial") return null;
  const chapters = p.shots.filter((s) => s.kind !== "logo_resolve");
  const idx = chapters.findIndex((s) => f >= s.from && f < s.from + s.frames);
  const logoFrom = p.shots.find((s) => s.kind === "logo_resolve")?.from ?? total;
  const vis = progress(f, 4, 18, ctx.m.out) * (1 - progress(f, logoFrom - 6, logoFrom + 4, easeInOut));
  if (vis <= 0 || idx < 0) return null;
  const shot = chapters[idx]!;
  const photo = p.photos[shot.photo ?? shot.photos?.[0] ?? ""];
  const rect = photo ? cameraAt(ctx, photo, shot, clamp01((f - shot.from) / shot.frames)) : undefined;
  const top = photo && rect ? lumaUnder(photo.luma, { x: 0, y: box.top - 70, w: W, h: 60 }, rect, W, ctx.H).mean : 30;
  const ink = shot.kind === "print_assemble" || shot.kind === "type_card" ? (luminance(shot.field ?? p.palette.dark) > 0.4 ? p.palette.ink : p.palette.light) : top > 140 ? p.palette.ink : p.palette.light;
  const style: React.CSSProperties = { fontFamily: SANS, fontSize: 24, letterSpacing: "0.34em", textTransform: "uppercase", color: ink, opacity: 0.85 * vis };
  return (
    <div style={{ position: "absolute", left: box.left, right: W - box.right, top: box.top - 64, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
      <div style={style}>{`${String(idx + 1).padStart(2, "0")} / ${String(chapters.length).padStart(2, "0")}`}</div>
      <div style={{ flex: 1, height: 1, margin: "0 24px", background: ink, opacity: 0.35 * vis }} />
      <div style={style}>{p.brandLabel ?? p.brand.name}</div>
    </div>
  );
};

export const Spot: React.FC<SpotProps> = (props) => {
  const { width: W, height: H, fps, durationInFrames } = useVideoConfig();
  const ctx: Ctx = { p: props, W, H, fps, box: safeBox(props.safe, W, H), m: resolveMotion(props.motion) };
  const shots = props.shots;
  const sources: StageSources = { videos: props.videos ?? {}, photos: props.photos ?? {}, logo: props.logo, logoAspect: props.logoAspect, accent: props.palette.accent, dark: props.palette.dark };
  return (
    <AbsoluteFill style={{ background: props.palette.dark }}>
      {shots.map((original, i) => {
        let shot = original;
        const tail = shots[i + 1]?.transitionFrames ?? 0;
        const D = Math.min(durationInFrames - shot.from, shot.frames + tail);
        const Render = RENDER[shot.kind];
        // A estampa montada/desenhada POUSA onde ela aparece no plano seguinte (o corte vira continuidade).
        const next = shots[i + 1];
        const nextPhoto = next ? props.photos[next.photo ?? next.photos?.[0] ?? ""] : undefined;
        if ((shot.kind === "print_assemble" || shot.kind === "trace_draw") && !shot.land && next && nextPhoto?.print && (next.transition === "match_print" || next.transition === "dissolve")) {
          if (next.kind === "bands" || next.kind === "countdown") {
            const n = Math.min(3, next.photos?.length ?? 1);
            const bandH = (H - 10 * (n - 1)) / n;
            shot = { ...shot, land: toScreen(nextPhoto.print, bandFrame(nextPhoto, W / bandH, W), W, bandH) };
          } else shot = { ...shot, land: toScreen(nextPhoto.print, cameraAt(ctx, nextPhoto, next, 0), W, H) };
        }
        // Morph: posição da estampa no FIM do plano anterior (faixa, painel editorial ou tela cheia).
        const prev = shots[i - 1];
        const prevPhoto = prev ? props.photos[prev.photo ?? prev.photos?.[0] ?? ""] : undefined;
        if (shot.transition === "morph" && prev && prevPhoto?.print) {
          let from: Frac | undefined;
          if (prev.kind === "bands" || prev.kind === "countdown") {
            const n = Math.min(3, prev.photos?.length ?? 1);
            const bandH = (H - 10 * (n - 1)) / n;
            from = toScreen(prevPhoto.print, bandFrame(prevPhoto, W / bandH, W), W, bandH);
          } else if (prev.kind === "editorial_split") {
            const panel = { x: W * 0.16, y: H * 0.11, w: W * 0.84, h: H * 0.56 };
            const r = toScreen(prevPhoto.print, cameraAt(ctx, prevPhoto, prev, 1, panel.w / panel.h, panel.w), panel.w, panel.h);
            from = { x: panel.x + r.x, y: panel.y + r.y - 24, w: r.w, h: r.h };
          } else if (prev.kind !== "logo_resolve" && prev.kind !== "type_card") {
            from = toScreen(prevPhoto.print, cameraAt(ctx, prevPhoto, prev, 1), W, H);
          }
          if (from) shot = { ...shot, morphFrom: from };
        }
        return (
          <Sequence key={i} from={shot.from} durationInFrames={Math.max(1, D)} layout="none">
            {shot.stage ? (
              <StageTransition kind={shot.transition ?? "cut"} frames={shot.transitionFrames ?? 0} accent={props.palette.accent}>
                <StageScene shot={{ from: shot.from, frames: shot.frames, background: shot.background ?? { kind: "color", colors: [props.palette.dark], material: null }, layers: shot.layers ?? [], camera: shot.stageCamera ?? { move: "none", amount: 0 }, transition: shot.transition ?? "cut", transitionFrames: shot.transitionFrames ?? 0 }} D={D} src={sources}>
                  {shot.kind !== "stage" ? <Render ctx={ctx} shot={shot} D={D} /> : null}
                </StageScene>
              </StageTransition>
            ) : (
              <ShotLayer ctx={ctx} shot={shot} D={D}><Render ctx={ctx} shot={shot} D={D} /></ShotLayer>
            )}
          </Sequence>
        );
      })}
      <Identity ctx={ctx} total={durationInFrames} />
      <Grain amount={props.language === "cinematic" ? 0.16 : 0.08} />
    </AbsoluteFill>
  );
};
