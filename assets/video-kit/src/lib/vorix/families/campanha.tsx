// FAMÍLIA "CAMPANHA" — composições de campanha publicitária REUTILIZÁVEIS (qualquer produto fotografado, qualquer marca):
// tipografia cinética na batida, gancho macro com câmera direcional, revelação contínua do detalhe ao produto com
// profundidade, montagem rítmica com corte casado na estampa, manifesto com tipografia atrás do produto e assinatura de
// marca integrada. Tudo parametrizável dentro de limites seguros; batidas vêm da análise musical (useBeats).
// Regras de fidelidade: só pixels das fotos reais (sem distorção, sem recorte inventado, sem sombra que altere a peça);
// texto nunca sobre a estampa; área segura do vertical respeitada.
import React from "react";
import { AbsoluteFill, Easing, Img, staticFile } from "remotion";
import { COLORS, FONT, SAFE, W, H, EASE, material, useShot, useBeats, beatPulse, CameraMove, type CamKey } from "../recipes";
import { Grain, Vignette } from "../../shotcraft/Polish";
import { LightSweep, PhotoBokeh } from "./moda";

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const p01 = (t: number, a: number, d: number, e: (x: number) => number = EASE.out) => e(clamp((t - a) / Math.max(0.01, d), 0, 1));
const CAM = Easing.bezier(0.33, 0, 0.15, 1);
const k = (intensity?: number) => clamp(intensity ?? 1, 0.5, 1.5);
const printOf = (src: string) => material(src).print ?? { x: 0.32, y: 0.26, w: 0.38, h: 0.22 };
const focalOf = (src: string, f?: { x: number; y: number }) => { const p = printOf(src); return f ? { x: p.x + p.w * clamp(f.x, 0, 1), y: p.y + p.h * clamp(f.y, 0, 1) } : { x: p.x + p.w / 2, y: p.y + p.h / 2 }; };
export type CameraMoveKind = "dolly-in" | "dolly-out" | "truck-left" | "truck-right" | "rise";

/** Movimento de câmera nomeado → chaves (ponto focal fixo, curva natural). */
export function cameraKeys(move: CameraMoveKind | undefined, focal: { x: number; y: number }, zoom: number, dur: number, intensity?: number): CamKey[] {
  const a = 0.035 * k(intensity), z = zoom;
  switch (move) {
    case "dolly-out": return [{ t: 0, x: focal.x, y: focal.y, zoom: z * (1 + 0.22 * k(intensity)) }, { t: dur, x: focal.x, y: focal.y, zoom: z }];
    case "truck-left": return [{ t: 0, x: focal.x + a, y: focal.y, zoom: z }, { t: dur, x: focal.x - a, y: focal.y, zoom: z * 1.05 }];
    case "truck-right": return [{ t: 0, x: focal.x - a, y: focal.y, zoom: z }, { t: dur, x: focal.x + a, y: focal.y, zoom: z * 1.05 }];
    case "rise": return [{ t: 0, x: focal.x, y: focal.y + a, zoom: z }, { t: dur, x: focal.x, y: focal.y - a, zoom: z * 1.04 }];
    default: return [{ t: 0, x: focal.x, y: focal.y, zoom: z }, { t: dur, x: focal.x, y: focal.y, zoom: z * (1 + 0.2 * k(intensity)) }];
  }
}

/**
 * TIPOGRAFIA CINÉTICA — palavras/linhas que entram em instantes dados (normalmente batidas), cada uma com uma entrada
 * DIFERENTE (máscara, deslize com desfoque, escala, abertura de espaçamento) e um acento curto nas batidas seguintes.
 * `outline`: índices em contorno (cor de destaque); `accent`: índices na cor de destaque.
 */
export const KineticWords: React.FC<{ words: string[]; times: number[]; top: number; align?: "left" | "center" | "right"; size?: number; accent?: number[]; outline?: number[]; maxWidth?: number; beats?: number[]; color?: string; gap?: number }> = ({ words, times, top, align = "left", size = 150, accent = [], outline = [], maxWidth = SAFE.buttonsX - SAFE.left - 20, beats = [], color = "#FFFFFF", gap = 0.02 }) => {
  const { t } = useShot();
  const em = (w: string) => [...w].reduce((a, ch) => a + (/[A-ZÁÂÃÀÉÊÍÓÔÕÚÇ]/.test(ch) ? 0.74 : /[a-záâãàéêíóôõúç]/.test(ch) ? 0.6 : 0.36), 0);
  const longest = Math.max(1, ...words.map(em));
  const fs = clamp(Math.min(size, (maxWidth - 30) / longest), 56, 220);
  const left = align === "center" ? (W - maxWidth) / 2 : align === "right" ? SAFE.buttonsX - maxWidth : SAFE.left + 6;
  return (
    <div style={{ position: "absolute", left, top, width: maxWidth, textAlign: align, fontFamily: `"${FONT}", sans-serif` }}>
      {words.map((w, i) => {
        const at = times[i] ?? i * 0.4;
        const p = p01(t, at, 0.42, EASE.out);
        if (p <= 0) return <div key={i} style={{ height: fs * (1.02 + gap) }} />;
        const kind = i % 4;
        const punch = 1 + 0.035 * beatPulse(t, beats.filter((b) => b > at + 0.3));
        const style: React.CSSProperties = { fontSize: fs, lineHeight: 1.02, fontWeight: 800, letterSpacing: "-0.02em", whiteSpace: "nowrap", color: accent.includes(i) ? COLORS.accent : outline.includes(i) ? "transparent" : color, WebkitTextStroke: outline.includes(i) ? `3px ${COLORS.accent}` : undefined, display: "inline-block", transformOrigin: align === "right" ? "right center" : align === "center" ? "center" : "left center" };
        let tf = `scale(${punch})`;
        if (kind === 0) tf = `translateY(${(1 - p) * 115}%) ${tf}`;
        if (kind === 1) { tf = `translateX(${(1 - p) * -90}px) ${tf}`; style.filter = `blur(${(1 - p) * 14}px)`; style.opacity = p; }
        if (kind === 2) { tf = `scale(${(1.28 - 0.28 * p) * punch})`; style.opacity = clamp(p * 1.6, 0, 1); }
        if (kind === 3) { style.letterSpacing = `${(1 - p) * 0.3 - 0.02}em`; style.opacity = p; }
        return (
          <div key={i} style={{ overflow: kind === 0 ? "hidden" : "visible", padding: "0.12em 0.04em", margin: `-0.12em -0.04em ${fs * gap}px` }}>
            <span style={{ ...style, transform: tf }}>{w}</span>
          </div>
        );
      })}
    </div>
  );
};

/** Instantes das palavras: a 1ª logo no início (o 1º segundo segura a atenção), as demais nas batidas seguintes. */
export const wordTimes = (n: number, beats: readonly number[], first = 0.12, minGap = 0.38) => {
  const out: number[] = [first];
  for (let i = 1; i < n; i += 1) out.push(beats.find((b) => b >= out[i - 1]! + minGap) ?? out[i - 1]! + minGap * 1.4);
  return out;
};

/**
 * 1) IMPACTO — macro de um detalhe REAL da estampa que toma a tela, câmera direcional (dolly/truck/rise) com acento na
 *    batida, luz atravessando e a frase entrando palavra a palavra na batida. Começa já em movimento (sem tela vazia).
 */
export const CampImpacto: React.FC<{ src: string; words: string[]; focusIn?: { x: number; y: number }; zoom?: number; move?: CameraMoveKind; intensity?: number; outline?: number[] }> = ({ src, words, focusIn, zoom = 4.4, move = "dolly-in", intensity, outline = [1] }) => {
  const { t, dur } = useShot();
  const beats = useBeats();
  const f = focalOf(src, focusIn);
  const keys = cameraKeys(move, f, clamp(zoom, 2.2, 6.5), dur, intensity);
  const pulse = beatPulse(t, beats.filter((b) => b > 0.3));
  const lines = words.slice(0, 4);
  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.ink, overflow: "hidden" }}>
      <div style={{ position: "absolute", inset: 0, transform: `scale(${1 + 0.03 * pulse * k(intensity)})` }}>
        <CameraMove src={src} keys={keys} ease={CAM} />
      </div>
      <LightSweep at={0.1} dur={Math.max(1.2, dur * 0.7)} strength={0.42} />
      <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(10,10,10,.35) 0%, rgba(10,10,10,0) 30%, rgba(10,10,10,0) 48%, rgba(10,10,10,.82) 82%)" }} />
      <Grain opacity={0.07} />
      <KineticWords words={lines} times={wordTimes(lines.length, beats)} top={SAFE.bottom - lines.length * 168 - 40} size={170} outline={outline} beats={beats} />
    </AbsoluteFill>
  );
};

/**
 * 2) REVELAÇÃO — continuidade do macro à peça: a câmera recua mantendo o MESMO ponto focal (dolly-out), a imagem se
 *    recolhe para uma moldura editorial revelando o fundo fotográfico desfocado (profundidade/paralaxe) e o título entra
 *    ABAIXO da peça (nunca sobre a estampa). `fromZoom` = zoom com que a cena anterior terminou (corte casado).
 */
export const CampRevelacao: React.FC<{ src: string; title: string; eyebrow?: string; focusIn?: { x: number; y: number }; fromZoom?: number; intensity?: number }> = ({ src, title, eyebrow, focusIn, fromZoom = 3.4, intensity }) => {
  const { t, dur } = useShot();
  const beats = useBeats();
  const f = focalOf(src, focusIn);
  const pull = dur * 0.55;
  const keys: CamKey[] = [{ t: 0, x: f.x, y: f.y, zoom: clamp(fromZoom, 1.5, 6.5) }, { t: pull, x: f.x + (0.5 - f.x) * 0.5, y: f.y + (0.42 - f.y) * 0.4, zoom: 1.12 }, { t: dur, x: f.x + (0.5 - f.x) * 0.5, y: f.y + (0.42 - f.y) * 0.4, zoom: 1.12 + 0.05 * k(intensity) }];
  const inset = p01(t, pull * 0.8, 0.7, Easing.inOut(Easing.cubic));
  const box = { top: 0.085 * inset, side: 0.075 * inset, bottom: 0.27 * inset };
  const lines = title.split(/\n/).filter(Boolean);
  const titleAt = beats.find((b) => b >= pull * 0.8 + 0.35) ?? pull + 0.3;
  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.ink }}>
      <div style={{ position: "absolute", inset: 0, opacity: inset, transform: `translateX(${(t / Math.max(1, dur)) * -24}px)` }}><PhotoBokeh src={src} dim={0.66} blur={42} /></div>
      <div style={{ position: "absolute", inset: 0, clipPath: `inset(${box.top * 100}% ${box.side * 100}% ${box.bottom * 100}% ${box.side * 100}%)`, boxShadow: "0 40px 90px rgba(0,0,0,.5)" }}>
        <CameraMove src={src} keys={keys} ease={CAM} />
        <LightSweep at={pull + 0.2} dur={1.1} strength={0.36} />
      </div>
      <div style={{ position: "absolute", left: W * box.side - 6, top: H * box.top - 6, width: W * (1 - 2 * box.side) + 12, height: H * (1 - box.top - box.bottom) + 12, outline: `1px solid ${COLORS.accent}88`, opacity: inset, transform: `translateX(${(t / Math.max(1, dur)) * 18}px)` }} />
      {eyebrow ? <div style={{ position: "absolute", left: SAFE.left + 10, top: H * (1 - 0.27) + 34, fontFamily: `"${FONT}", sans-serif`, fontSize: 36, fontWeight: 600, letterSpacing: "0.24em", textTransform: "uppercase", color: COLORS.accent, opacity: p01(t, titleAt - 0.1, 0.4) }}>{eyebrow}</div> : null}
      <KineticWords words={lines} times={wordTimes(lines.length, beats.filter((b) => b >= titleAt), titleAt)} top={H * (1 - 0.27) + (eyebrow ? 92 : 46)} size={86} beats={beats} />
      <Grain opacity={0.06} />
    </AbsoluteFill>
  );
};

/**
 * 3) RITMO — montagem de VÁRIAS peças/estampas cortando nas batidas, com CORTE CASADO: a estampa de cada peça ocupa o
 *    mesmo ponto da tela; o enquadramento alterna macro/médio (mudança de escala), a câmera mantém a mesma direção
 *    (continuidade) e a passagem alterna corte seco com acento, cortina e clarão curto. Uma palavra por peça.
 */
export const CampRitmo: React.FC<{ items: string[]; words?: string[]; intensity?: number; minSeconds?: number }> = ({ items, words = [], intensity, minSeconds = 0.9 }) => {
  const { t, dur } = useShot();
  const beats = useBeats();
  const list = items.slice(0, 6);
  // Cortes: cada peça fica ≥ minSeconds e começa numa batida.
  const cuts: number[] = [0];
  for (let i = 1; i < list.length; i += 1) {
    const ideal = (dur / list.length) * i;
    const c = beats.filter((b) => b - cuts[i - 1]! >= minSeconds && dur - b >= minSeconds * (list.length - i)).reduce((a, b) => (Math.abs(b - ideal) < Math.abs(a - ideal) ? b : a), ideal);
    cuts.push(c);
  }
  const idx = Math.max(0, cuts.filter((c) => c <= t).length - 1);
  const anchor = { x: W / 2, y: H * 0.42 };
  const frameOf = (i: number) => {
    const src = list[i]!; const m = material(src); const p = printOf(src);
    const cover = Math.max(W / m.width, H / m.height);
    const target = (i % 2 === 0 ? 0.74 : 0.44) * W; // macro × médio
    const z = clamp(Math.min(target / (p.w * m.width * cover), (0.46 * H) / (p.h * m.height * cover)), 1.02, 5.5);
    const printTop = anchor.y - (p.h * m.height * cover * z) / 2, printBottom = anchor.y + (p.h * m.height * cover * z) / 2;
    const c = { x: p.x + p.w / 2, y: p.y + p.h / 2 };
    const dy = (H / 2 - anchor.y) / (m.height * cover * z); // estampa sobe para o ponto de casamento
    const lt = Math.max(0, t - cuts[i]!), seg = (cuts[i + 1] ?? dur) - cuts[i]!;
    const drift = 0.018 * k(intensity);
    return { src, keys: [{ t: 0, x: c.x - drift, y: c.y + dy, zoom: z * 1.06 }, { t: Math.max(0.5, seg), x: c.x + drift, y: c.y + dy, zoom: z }] as CamKey[], lt, seg, printTop: printTop - 0.03 * z * p.h * m.height * cover, printBottom: printBottom + 0.03 * z * p.h * m.height * cover };
  };
  const cur = frameOf(idx);
  const style = idx % 3; // 0 corte com acento · 1 cortina · 2 clarão
  const since = t - cuts[idx]!;
  const wipe = idx > 0 && style === 1 ? p01(since, 0, 0.22, Easing.inOut(Easing.cubic)) : 1;
  const prev = idx > 0 && wipe < 1 ? frameOf(idx - 1) : undefined;
  const punch = idx > 0 && style === 0 ? 1 + 0.05 * (1 - p01(since, 0, 0.25)) : 1;
  const flash = idx > 0 && style === 2 ? Math.max(0, 1 - since / 0.12) * 0.55 : 0;
  const word = idx < words.length ? words[idx] : undefined;
  const wordH = 175;
  const above = cur.printTop - 20 - (SAFE.top + 20) >= wordH, below = SAFE.bottom - 20 - (cur.printBottom + 20) >= wordH;
  const wordTop = (idx % 2 === 0 ? above || !below : !below && above) ? Math.min(SAFE.top + 20, cur.printTop - 20 - wordH) : Math.max(cur.printBottom + 20, SAFE.bottom - wordH - 10);
  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.ink, overflow: "hidden" }}>
      {prev ? <div style={{ position: "absolute", inset: 0 }}><CameraMove src={prev.src} keys={prev.keys} ease={CAM} /></div> : null}
      <div key={idx} style={{ position: "absolute", inset: 0, clipPath: wipe < 1 ? `inset(0 0 0 ${(1 - wipe) * 100}%)` : undefined, transform: `scale(${punch})` }}>
        <div style={{ position: "absolute", inset: 0, transform: `translateY(${-0 * cur.lt}px)` }}><CameraMove src={cur.src} keys={cur.keys} ease={Easing.linear} /></div>
      </div>
      <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(10,10,10,.5) 0%, rgba(10,10,10,0) 24%, rgba(10,10,10,0) 66%, rgba(10,10,10,.6) 100%)" }} />
      {flash > 0 ? <AbsoluteFill style={{ backgroundColor: `rgba(255,248,235,${flash})` }} /> : null}
      {word ? <KineticWords key={`w${idx}`} words={[word]} times={[cuts[idx]! + 0.05]} top={wordTop} align={idx % 2 === 0 ? "left" : "right"} size={150} outline={idx % 3 === 1 ? [0] : []} beats={beats} /> : null}
      <div style={{ position: "absolute", left: SAFE.left + 6, bottom: H - SAFE.bottom + 8, fontFamily: `"${FONT}", sans-serif`, fontSize: 36, fontWeight: 600, letterSpacing: "0.3em", color: COLORS.accent, opacity: 0.9 }}>{String(idx + 1).padStart(2, "0")} / {String(list.length).padStart(2, "0")}</div>
      <Grain opacity={0.07} />
    </AbsoluteFill>
  );
};

/**
 * 4) MANIFESTO — a composição mais forte: tipografia gigante ATRÁS da peça (a moldura da foto real fica na frente e
 *    nunca é coberta), camadas com paralaxe em sentidos opostos (texto desliza, foto avança), luz atravessando a peça.
 */
export const CampManifesto: React.FC<{ src: string; lines: string[]; eyebrow?: string; focusIn?: { x: number; y: number }; intensity?: number }> = ({ src, lines, eyebrow, focusIn, intensity }) => {
  const { t, dur } = useShot();
  const beats = useBeats();
  const m = material(src); const f = focalOf(src, focusIn);
  const words = lines.slice(0, 3);
  const typeTop = SAFE.top + 40;
  const em = Math.max(1, ...words.map((w) => [...w].reduce((a, ch) => a + (/[A-ZÁÂÃÀÉÊÍÓÔÕÚÇ]/.test(ch) ? 0.74 : 0.6), 0)));
  const fsz = clamp(Math.min(200, (W - 2 * SAFE.left - 70) / em), 80, 200);
  const typeBottom = typeTop + (eyebrow ? 60 : 0) + words.length * fsz * 1.04;
  const fy = typeBottom - fsz * 0.2; // a moldura cobre só a base da última linha: tipografia ATRÁS da peça, ainda legível
  const fh = Math.min(SAFE.bottom - fy - 10, 1000), fw = Math.min(760, (fh * m.width) / m.height * 1.05);
  const drift = (t / Math.max(1, dur)) * 24 * k(intensity);
  const rise = p01(t, 0, 0.8, EASE.out);
  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.ink, overflow: "hidden" }}>
      <AbsoluteFill style={{ background: `radial-gradient(60% 40% at 50% 62%, ${COLORS.accent}26, transparent 72%)` }} />
      <div style={{ position: "absolute", inset: 0, transform: `translateX(${12 - drift}px)` }}>
        {eyebrow ? <div style={{ position: "absolute", left: SAFE.left + 10, top: typeTop - 4, fontFamily: `"${FONT}", sans-serif`, fontSize: 36, fontWeight: 600, letterSpacing: "0.24em", textTransform: "uppercase", color: COLORS.accent, opacity: p01(t, 0.05, 0.3) }}>{eyebrow}</div> : null}
        <KineticWords words={words} times={wordTimes(words.length, beats, 0.15, 0.4)} top={typeTop + (eyebrow ? 60 : 0)} size={fsz} outline={[1]} beats={beats} maxWidth={W - 2 * SAFE.left - 40} />
      </div>
      <div style={{ position: "absolute", left: (W - fw) / 2 + drift * 0.4, top: fy + (1 - rise) * 140, width: fw, height: fh, overflow: "hidden", boxShadow: "0 40px 90px rgba(0,0,0,.55)", outline: `1px solid ${COLORS.accent}66`, opacity: clamp(rise * 1.5, 0, 1) }}>
        <CameraMove src={src} area={{ left: 0, top: 0, width: fw, height: fh }} keys={[{ t: 0, x: f.x, y: f.y + 0.1, zoom: 1.06 }, { t: dur, x: f.x, y: f.y + 0.08, zoom: 1.06 + 0.1 * k(intensity) }]} ease={CAM} />
        <LightSweep at={Math.min(dur - 1, beats.find((b) => b > 0.9) ?? 1)} dur={1.1} strength={0.4} box={{ x: 0, y: 0, w: fw, h: fh }} />
      </div>
      <Grain opacity={0.07} />
      <Vignette strength={0.4} color="#050505" />
    </AbsoluteFill>
  );
};

/**
 * 5) ASSINATURA — fecho integrado à campanha em tom PAPEL (o logo oficial para fundo claro entra direto, sem placa):
 *    painel fotográfico no alto alternando as peças na batida, logo, assinatura e chamada com filete e seta; `url` só
 *    quando validada no cadastro.
 */
export const CampAssinatura: React.FC<{ logo: string; items: string[]; tagline: string; cta: string; url?: string; intensity?: number }> = ({ logo, items, tagline, cta, url, intensity }) => {
  const { t, dur } = useShot();
  const beats = useBeats();
  const list = items.slice(0, 4);
  const panelH = 1000;
  const seg = Math.max(0.9, dur / Math.max(1, list.length));
  const swaps = list.map((_, i) => (i === 0 ? 0 : beats.find((b) => b >= i * seg - 0.15) ?? i * seg));
  const idx = Math.max(0, swaps.filter((s) => s <= t).length - 1);
  const lm = material(logo);
  const lw = Math.min(520, (150 * lm.width) / Math.max(1, lm.height)), lh = Math.min(150, (lw * lm.height) / lm.width);
  const at = wordTimes(3, beats, 0.25, 0.35);
  // Assinatura em até 2 linhas equilibradas (corpo grande), nunca espremida numa linha.
  const words = tagline.split(/\s+/).filter(Boolean);
  const emOf = (x: string) => [...x].reduce((a, ch) => a + (/[A-ZÁÂÃÀÉÊÍÓÔÕÚÇ]/.test(ch) ? 0.74 : 0.6), 0);
  let tl = [tagline];
  if (tagline.includes("\n")) tl = tagline.split(/\n/);
  else if (words.length > 1 && emOf(tagline) > 13) {
    let best = tl, score = Infinity;
    for (let i = 1; i < words.length; i += 1) { const a = words.slice(0, i).join(" "), b = words.slice(i).join(" "); const sc = Math.max(emOf(a), emOf(b)); if (sc < score) { score = sc; best = [a, b]; } }
    tl = best;
  }
  const tfs = clamp((SAFE.buttonsX - SAFE.left - 40) / Math.max(1, ...tl.map(emOf)), 56, 96);
  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.paper, overflow: "hidden" }}>
      {list.map((src, i) => {
        if (i > idx || i < idx - 1) return null;
        const p = printOf(src); const reveal = i === 0 ? 1 : p01(t, swaps[i]!, 0.3, Easing.inOut(Easing.cubic));
        return (
          <div key={src} style={{ position: "absolute", left: 0, top: 0, width: W, height: panelH, overflow: "hidden", clipPath: `inset(0 ${(1 - reveal) * 100}% 0 0)` }}>
            <CameraMove src={src} area={{ left: 0, top: 0, width: W, height: panelH }} keys={[{ t: 0, x: p.x + p.w / 2, y: p.y + p.h / 2 + 0.06, zoom: 1.08 }, { t: dur, x: p.x + p.w / 2, y: p.y + p.h / 2 + 0.05, zoom: 1.08 + 0.08 * k(intensity) }]} ease={CAM} />
          </div>
        );
      })}
      <div style={{ position: "absolute", left: 0, top: panelH, width: W * p01(t, 0.1, 0.6), height: 3, background: COLORS.accent }} />
      <div style={{ position: "absolute", left: SAFE.left + 10, top: panelH + 70, width: lw, height: lh, opacity: p01(t, at[0]!, 0.4), transform: `translateY(${(1 - p01(t, at[0]!, 0.5)) * 30}px)` }}>
        <Img src={staticFile(logo)} style={{ width: "100%", height: "100%", objectFit: "contain", objectPosition: "left center" }} />
      </div>
      <div style={{ position: "absolute", left: SAFE.left + 10, top: panelH + 90 + lh, width: SAFE.buttonsX - SAFE.left - 20, fontFamily: `"${FONT}", sans-serif` }}>
        {tl.map((line, i) => (
          <div key={i} style={{ overflow: "hidden", padding: "0.12em 0", margin: "-0.12em 0" }}>
            <div style={{ fontSize: tfs, lineHeight: 1.04, fontWeight: 800, letterSpacing: "-0.02em", color: COLORS.ink, whiteSpace: "nowrap", transform: `translateY(${(1 - p01(t, at[1]! + i * 0.08, 0.45)) * 115}%)` }}>{line}</div>
          </div>
        ))}
        <div style={{ marginTop: 26, display: "inline-flex", alignItems: "center", gap: 18, fontSize: 44, fontWeight: 700, letterSpacing: "0.06em", color: COLORS.ink, opacity: p01(t, at[2]!, 0.35), transform: `translateX(${(1 - p01(t, at[2]!, 0.45)) * -40}px)` }}>
          <span style={{ borderBottom: `3px solid ${COLORS.accent}`, paddingBottom: 6 }}>{cta}</span>
          <span style={{ fontSize: 48, transform: `translateX(${8 * beatPulse(t, beats.filter((b) => b > at[2]! + 0.4))}px)` }}>→</span>
        </div>
        {url ? <div style={{ marginTop: 18, fontSize: 32, fontWeight: 500, color: "#5a5346", opacity: p01(t, at[2]! + 0.3, 0.4) }}>{url}</div> : null}
      </div>
      <Grain opacity={0.04} />
    </AbsoluteFill>
  );
};

export const CAMPANHA_SCENES = {
  CampImpacto: "gancho: macro do detalhe real com câmera direcional + frase entrando palavra a palavra na batida",
  CampRevelacao: "revelação: recua do detalhe à peça mantendo o ponto focal, recolhe para moldura com fundo desfocado (profundidade), título abaixo",
  CampRitmo: "montagem: várias peças cortando na batida, corte casado na estampa, escala alternada, uma palavra por peça",
  CampManifesto: "assinatura de posicionamento: tipografia gigante atrás da peça, paralaxe, luz",
  CampAssinatura: "fecho em tom papel: peças alternando no alto, logo oficial direto, assinatura e chamada",
} as const;
