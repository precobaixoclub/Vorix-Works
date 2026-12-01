// FAMÍLIA "CAMPANHA" — estruturas GENÉRICAS (qualquer produto fotografado, qualquer marca, qualquer ordem e quantidade).
// Todo texto é opcional; nenhuma cena depende de outra. Tipografia, máscara, posição do texto, chamada e marca vêm de
// ../layout (fonte única). Garantias de construção: 1) a cena já começa cheia (nada entra do preto); 2) texto só em faixa
// livre da estampa, calculada com a câmera do plano inteiro; 3) marca presente no 1º quadro do fecho; 4) sem contorno fino.
import React from "react";
import { AbsoluteFill, Easing, Img, staticFile } from "remotion";
import { COLORS, SAFE, W, H, EASE, material, useShot, useBeats, beatPulse, CameraMove, type CamKey } from "../recipes";
import { BrandMark, CTA_H, CtaBand, Eyebrow, KineticLines, MIN_TEXT, blockHeight, fitLines, freeBand, lineTimes, p01, printOnScreen } from "../layout";
import { Grain, Vignette } from "../../shotcraft/Polish";
import { LightSweep, PhotoBokeh } from "./moda";

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const CAM = Easing.bezier(0.33, 0, 0.15, 1);
const IO = Easing.inOut(Easing.cubic);
const k = (intensity?: number) => clamp(intensity ?? 1, 0.5, 1.5);
const TEXT_W = SAFE.buttonsX - SAFE.left - 12;
const X = SAFE.left + 6;
const printOf = (src: string) => material(src).print ?? { x: 0.32, y: 0.26, w: 0.38, h: 0.22 };
const focalOf = (src: string, f?: { x: number; y: number }) => { const p = printOf(src); return f ? { x: p.x + p.w * clamp(f.x, 0, 1), y: p.y + p.h * clamp(f.y, 0, 1) } : { x: p.x + p.w / 2, y: p.y + p.h / 2 }; };
export type CameraMoveKind = "dolly-in" | "dolly-out" | "truck-left" | "truck-right" | "rise";

/** Movimento nomeado → chaves (ponto focal fixo, curva natural). Termina no zoom pedido (corte casado com o seguinte). */
export function cameraKeys(move: CameraMoveKind | undefined, focal: { x: number; y: number }, zoom: number, dur: number, intensity?: number): CamKey[] {
  const a = 0.035 * k(intensity), z = zoom, f = focal;
  switch (move) {
    case "dolly-out": return [{ t: 0, x: f.x, y: f.y, zoom: z * (1 + 0.2 * k(intensity)) }, { t: dur, x: f.x, y: f.y, zoom: z }];
    case "truck-left": return [{ t: 0, x: f.x + a, y: f.y, zoom: z }, { t: dur, x: f.x, y: f.y, zoom: z }];
    case "truck-right": return [{ t: 0, x: f.x - a, y: f.y, zoom: z }, { t: dur, x: f.x, y: f.y, zoom: z }];
    case "rise": return [{ t: 0, x: f.x, y: f.y + a, zoom: z }, { t: dur, x: f.x, y: f.y, zoom: z }];
    default: return [{ t: 0, x: f.x, y: f.y, zoom: z * (1 - 0.14 * k(intensity)) }, { t: dur, x: f.x, y: f.y, zoom: z }];
  }
}

/**
 * MACRO — detalhe real em câmera direcional. Com texto: o texto ocupa uma faixa própria no alto (fundo = a própria foto
 * desfocada) e o macro fica abaixo, inteiro; no fim o texto sai e o macro abre para a tela cheia (a próxima cena continua
 * do mesmo enquadramento). Sem texto: macro em tela cheia.
 */
export const CampImpacto: React.FC<{ src: string; words?: string[]; focusIn?: { x: number; y: number }; zoom?: number; move?: CameraMoveKind; intensity?: number }> = ({ src, words = [], focusIn, zoom = 3.6, move = "dolly-in", intensity }) => {
  const { t, dur } = useShot();
  const beats = useBeats();
  const lines = words.slice(0, 4);
  const size = lines.length ? fitLines(lines.join("\n"), { width: TEXT_W, max: 176, height: 400 }).size : 0;
  const bandH = lines.length ? SAFE.top + 10 + blockHeight(lines.length, size) + 44 : 0;
  const openAt = Math.max(0.6, dur - 0.42);
  const open = lines.length ? p01(t, openAt, 0.42, IO) : 1;
  const top = bandH * (1 - open);
  const keys = cameraKeys(move, focalOf(src, focusIn), clamp(zoom, 1.4, 6.5), dur, intensity);
  const pulse = beatPulse(t, beats.filter((b) => b > 0.3 && b < openAt));
  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.ink, overflow: "hidden" }}>
      {lines.length ? <PhotoBokeh src={src} dim={0.72} blur={46} /> : null}
      <div style={{ position: "absolute", left: 0, top, width: W, height: H - top, overflow: "hidden" }}>
        <div style={{ position: "absolute", inset: 0, transform: `scale(${1 + 0.02 * pulse * k(intensity)})` }}>
          <CameraMove src={src} keys={keys} ease={CAM} area={{ left: 0, top: 0, width: W, height: Math.max(1, H - top) }} />
        </div>
        <LightSweep at={0.05} dur={Math.max(1.1, dur * 0.7)} strength={0.4} />
      </div>
      <Grain opacity={0.06} />
      {lines.length ? <KineticLines lines={lines} times={lineTimes(lines.length, beats, 0.06, 0.34, openAt - 0.9)} box={{ x: X, y: SAFE.top + 10, w: TEXT_W, h: 0 }} size={size} accent={lines.length > 1 ? [lines.length - 1] : []} beats={beats} exitAt={openAt - 0.05} /> : null}
    </AbsoluteFill>
  );
};

/**
 * RECUO — do detalhe à peça, mantendo o ponto focal; a imagem se recolhe numa moldura sobre o fundo fotográfico
 * desfocado (profundidade) e o título (opcional) entra na faixa abaixo, nunca sobre a peça.
 */
export const CampRevelacao: React.FC<{ src: string; title?: string; eyebrow?: string; focusIn?: { x: number; y: number }; fromZoom?: number; intensity?: number }> = ({ src, title, eyebrow, focusIn, fromZoom = 3, intensity }) => {
  const { t, dur } = useShot();
  const beats = useBeats();
  const f = focalOf(src, focusIn);
  const pull = dur * 0.5;
  const end = { x: f.x + (0.5 - f.x) * 0.6, y: f.y + (0.42 - f.y) * 0.5 };
  const keys: CamKey[] = [{ t: 0, x: f.x, y: f.y, zoom: clamp(fromZoom, 1.2, 6.5) }, { t: pull, ...end, zoom: 1.08 }, { t: dur, ...end, zoom: 1.08 + 0.05 * k(intensity) }];
  const hasText = Boolean(title || eyebrow);
  const inset = p01(t, pull * 0.72, 0.6, IO);
  const textTop = 1300;
  const box = hasText ? { top: 0.07, side: 0.07, bottom: 1 - (textTop - 34) / H } : { top: 0.07, side: 0.07, bottom: 0.09 };
  const fit = title ? fitLines(title, { width: TEXT_W, max: 118, lines: 2, height: SAFE.bottom - textTop - (eyebrow ? 66 : 0) - 14 }) : undefined;
  const at = Math.min(dur - 1, beats.find((b) => b >= pull * 0.72 + 0.3) ?? pull + 0.2);
  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.ink }}>
      <div style={{ position: "absolute", inset: 0, transform: `translateX(${(t / Math.max(1, dur)) * -22}px) scale(1.04)` }}><PhotoBokeh src={src} dim={0.6} blur={44} /></div>
      <div style={{ position: "absolute", inset: 0, clipPath: `inset(${box.top * inset * 100}% ${box.side * inset * 100}% ${box.bottom * inset * 100}% ${box.side * inset * 100}%)` }}>
        <CameraMove src={src} keys={keys} ease={CAM} />
        <LightSweep at={pull + 0.15} dur={1} strength={0.34} />
      </div>
      <div style={{ position: "absolute", left: W * box.side * inset - 10, top: H * box.top * inset - 10, width: W * (1 - 2 * box.side * inset) + 20, height: H * (1 - (box.top + box.bottom) * inset) + 20, outline: `2px solid ${COLORS.accent}`, opacity: inset * 0.7, transform: `translateX(${(t / Math.max(1, dur)) * 14}px)` }} />
      {eyebrow ? <Eyebrow text={eyebrow} at={at - 0.1} y={textTop} /> : null}
      {fit ? <KineticLines lines={fit.lines} times={lineTimes(fit.lines.length, beats.filter((b) => b >= at), at, 0.2, at + 0.5)} box={{ x: X, y: textTop + (eyebrow ? 66 : 0), w: TEXT_W, h: 0 }} size={fit.size} beats={beats} /> : null}
      <Grain opacity={0.06} />
    </AbsoluteFill>
  );
};

/**
 * RITMO — várias peças cortando na batida com CORTE CASADO (a estampa no mesmo ponto), escala alternada e mesma direção
 * de câmera. Palavra opcional por peça, sempre na faixa livre; se a estampa não deixa faixa, o enquadramento abre até
 * deixar (o texto nunca cobre o desenho). `counter` opcional, junto da palavra, sem disputar a mesma área.
 */
export const CampRitmo: React.FC<{ items: string[]; words?: string[]; intensity?: number; minSeconds?: number; counter?: boolean }> = ({ items, words = [], intensity, minSeconds = 0.9, counter = false }) => {
  const { t, dur } = useShot();
  const beats = useBeats();
  const list = items.slice(0, 6);
  const cuts: number[] = [0];
  for (let i = 1; i < list.length; i += 1) {
    const ideal = (dur / list.length) * i;
    const ok = beats.filter((b) => b - cuts[i - 1]! >= minSeconds && dur - b >= minSeconds * (list.length - i));
    cuts.push(ok.length ? ok.reduce((a, b) => (Math.abs(b - ideal) < Math.abs(a - ideal) ? b : a)) : ideal);
  }
  const idx = Math.max(0, cuts.filter((c) => c <= t + 1e-6).length - 1);
  const shot = (i: number) => {
    const src = list[i]!, m = material(src), p = printOf(src), word = words[i];
    const cover = Math.max(W / m.width, H / m.height), seg = (cuts[i + 1] ?? dur) - cuts[i]!;
    const need = word ? 190 + (counter ? 70 : 0) : 0;
    const c = { x: p.x + p.w / 2, y: p.y + p.h / 2 };
    let target = (i % 2 === 0 ? 0.74 : 0.5) * W, keys: CamKey[] = [], rect = { x: 0, y: 0, w: 0, h: 0 }, band: { top: number; bottom: number } | null = null;
    // Abre o enquadramento até existir faixa livre para a palavra (determinístico, no máx. 8 passos).
    for (let n = 0; n < 8; n += 1) {
      const z = clamp(Math.min(target / (p.w * m.width * cover), (0.5 * H) / (p.h * m.height * cover)), 1.02, 5);
      const dy = (H * 0.08) / (m.height * cover * z), drift = 0.014 * k(intensity);
      keys = [{ t: cuts[i]!, x: c.x - drift, y: c.y + dy, zoom: z * 1.05 }, { t: cuts[i]! + Math.max(0.5, seg), x: c.x + drift, y: c.y + dy, zoom: z }];
      rect = printOnScreen(src, keys, dur, undefined, Easing.linear, { from: cuts[i]!, to: cuts[i]! + seg });
      band = need ? freeBand([rect], need, i % 2 === 0 ? "below" : "above") : { top: 0, bottom: 0 };
      if (band) break;
      target *= 0.86;
    }
    return { src, keys, rect, band: word ? band : null, word };
  };
  const cur = shot(idx), since = t - cuts[idx]!, style = idx % 3;
  const wipe = idx > 0 && style === 1 ? p01(since, 0, 0.2, IO) : 1;
  const prev = idx > 0 && wipe < 1 ? shot(idx - 1) : undefined;
  const punch = idx > 0 && style !== 1 ? 1 + 0.045 * (1 - p01(since, 0, 0.24)) : 1;
  const flash = idx > 0 && style === 2 ? Math.max(0, 1 - since / 0.1) * 0.35 : 0;
  const fit = cur.word && cur.band ? fitLines(cur.word, { width: TEXT_W, max: 164, lines: 1, height: Math.min(190, cur.band.bottom - cur.band.top) }) : undefined;
  const below = cur.band ? cur.band.top > cur.rect.y : false;
  const y = cur.band && fit ? (below ? cur.band.top + (cur.band.bottom - cur.band.top - blockHeight(1, fit.size)) * 0.35 : cur.band.top) : 0;
  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.ink, overflow: "hidden" }}>
      {prev ? <AbsoluteFill><CameraMove src={prev.src} keys={prev.keys} ease={Easing.linear} /></AbsoluteFill> : null}
      <div key={idx} style={{ position: "absolute", inset: 0, clipPath: wipe < 1 ? `inset(0 0 0 ${(1 - wipe) * 100}%)` : undefined, transform: `scale(${punch})`, transformOrigin: "50% 42%" }}><CameraMove src={cur.src} keys={cur.keys} ease={Easing.linear} /></div>
      {fit ? <div style={{ position: "absolute", left: 0, width: W, top: y - 110, height: blockHeight(1, fit.size) + 220, background: "linear-gradient(180deg, rgba(8,8,8,0) 0%, rgba(8,8,8,.62) 32%, rgba(8,8,8,.62) 68%, rgba(8,8,8,0) 100%)" }} /> : null}
      {flash > 0 ? <AbsoluteFill style={{ backgroundColor: `rgba(255,248,235,${flash})` }} /> : null}
      {fit ? <KineticLines key={`w${idx}`} lines={fit.lines} times={[cuts[idx]! + 0.02]} box={{ x: X, y, w: TEXT_W, h: 0 }} size={fit.size} align={idx % 2 === 0 ? "left" : "right"} accent={idx % 3 === 1 ? [0] : []} entry={(["mask", "slide", "scale"] as const)[idx % 3]} beats={beats} /> : null}
      {counter && fit ? <Eyebrow text={`${String(idx + 1).padStart(2, "0")} / ${String(list.length).padStart(2, "0")}`} at={cuts[idx]!} y={y + blockHeight(1, fit.size) + 18} /> : null}
      <Grain opacity={0.06} />
    </AbsoluteFill>
  );
};

/**
 * PÔSTER EM CAMADAS — fundo fotográfico desfocado, tipografia gigante, foto real na frente (já presente no 1º quadro) e,
 * opcional, o desenho recortado como 3ª camada flutuando à frente. Camadas com paralaxe em sentidos opostos.
 */
export const CampManifesto: React.FC<{ src: string; lines: string[]; cutout?: string; eyebrow?: string; focusIn?: { x: number; y: number }; intensity?: number }> = ({ src, lines, cutout, eyebrow, focusIn, intensity }) => {
  const { t, dur } = useShot();
  const beats = useBeats();
  const f = focalOf(src, focusIn), q = t / Math.max(1, dur), amp = 12 * k(intensity);
  const words = lines.slice(0, 3);
  const top = SAFE.top + 24 + (eyebrow ? 66 : 0);
  // Cada linha ocupa a largura (bloco justificado), com teto para não virar duas escalas muito diferentes.
  const sizes = words.map((w) => fitLines(w, { width: TEXT_W - 2 * amp, max: 190, lines: 1 }).size);
  const cap = Math.min(...sizes) * 1.3;
  const fs = sizes.map((s) => Math.min(s, cap));
  const typeH = fs.reduce((a, s) => a + blockHeight(1, s), 0);
  const last = fs.at(-1) ?? MIN_TEXT;
  // A moldura encosta no respiro sob a última linha: tipografia atrás, nenhuma letra cortada.
  const fy = top + typeH - last * 0.04, fw = 900, fh = Math.min(H - fy - 120, 1290);
  const fx = (W - fw) / 2;
  const cm = cutout ? material(cutout) : undefined;
  const settle = 1 + 0.035 * (1 - p01(t, 0, 0.7));
  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.ink, overflow: "hidden" }}>
      <div style={{ position: "absolute", inset: 0, transform: `translateX(${amp - 2 * amp * q}px) scale(1.05)` }}><PhotoBokeh src={src} dim={0.58} blur={48} /></div>
      <div style={{ position: "absolute", inset: 0, transform: `translateX(${amp * (q * 2 - 1)}px)` }}>
        {eyebrow ? <Eyebrow text={eyebrow} at={0} y={SAFE.top + 18} /> : null}
        <KineticLines lines={words} times={lineTimes(words.length, beats, 0.04, 0.34, Math.max(0.4, dur - 1.4))} box={{ x: X + amp, y: top, w: TEXT_W - 2 * amp, h: 0 }} size={last} sizes={fs} accent={words.length > 1 ? [words.length - 1] : []} beats={beats} />
      </div>
      <div style={{ position: "absolute", left: fx - amp * (q * 2 - 1) * 0.6, top: fy, width: fw, height: fh, overflow: "hidden", boxShadow: "0 36px 80px rgba(0,0,0,.5)", transform: `scale(${settle})`, transformOrigin: "50% 0%" }}>
        <CameraMove src={src} area={{ left: 0, top: 0, width: fw, height: fh }} keys={[{ t: 0, x: f.x, y: f.y + 0.1, zoom: 1.12 }, { t: dur, x: f.x, y: f.y + 0.08, zoom: 1.12 + 0.12 * k(intensity) }]} ease={CAM} />
        <LightSweep at={Math.min(Math.max(0.3, dur - 1.2), beats.find((b) => b > 0.8) ?? 0.8)} dur={1.1} strength={0.38} box={{ x: 0, y: 0, w: fw, h: fh }} />
        {cutout ? <AbsoluteFill style={{ backgroundColor: `rgba(8,8,8,${0.55 * p01(t, 0.5, 0.6)})` }} /> : null}
      </div>
      {cutout && cm ? <div style={{ position: "absolute", left: (W - 700) / 2 + amp * 1.6 * (q * 2 - 1), top: fy + fh * 0.42 - (700 * cm.height) / cm.width / 2 - 24 * q, width: 700, height: (700 * cm.height) / cm.width, opacity: p01(t, 0.45, 0.35), transform: `scale(${0.92 + 0.08 * p01(t, 0.45, 0.6)})`, filter: "drop-shadow(0 26px 40px rgba(0,0,0,.55))" }}><Img src={staticFile(cutout)} style={{ width: "100%", height: "100%" }} /></div> : null}
      <Grain opacity={0.06} />
      <Vignette strength={0.3} color="#050505" />
    </AbsoluteFill>
  );
};

/**
 * FECHO EDITORIAL — tom claro; painel fotográfico no alto, MARCA presente no 1º quadro (entra com o impacto), assinatura
 * grande e chamada em faixa de alto contraste, no ar a tempo de ler (≥ 1,8 s).
 */
export const CampAssinatura: React.FC<{ logo: string; items: string[]; tagline?: string; cta?: string; url?: string; intensity?: number }> = ({ logo, items, tagline, cta, url, intensity }) => {
  const { t, dur } = useShot();
  const beats = useBeats();
  const list = items.slice(0, 4);
  const ctaTop = SAFE.bottom - 14 - CTA_H - (url ? 60 : 0);
  const fit = tagline ? fitLines(tagline, { width: TEXT_W, max: 112, lines: 2, height: 230 }) : undefined;
  const tagH = fit ? blockHeight(fit.lines.length, fit.size) : 0;
  const tagTop = (cta ? ctaTop - 34 : SAFE.bottom - 14) - tagH;
  const logoH = 140, logoTop = tagTop - (fit ? 30 : 0) - logoH;
  const panelH = logoTop - 44;
  // A última peça fica no ar pelo menos 1,4 s: a troca não disputa com a leitura da chamada.
  const lastSwap = Math.max(0.8, dur - 1.6), seg = list.length > 1 ? lastSwap / (list.length - 1) : dur;
  const swaps = list.map((_, i) => (i === 0 ? 0 : Math.min(lastSwap, beats.find((b) => b >= i * seg - 0.2) ?? i * seg)));
  const idx = Math.max(0, swaps.filter((s) => s <= t).length - 1);
  const at = lineTimes(2, beats, 0.12, 0.2, 0.5);
  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.paper, overflow: "hidden" }}>
      {list.map((src, i) => {
        if (i > idx || i < idx - 1) return null;
        const p = printOf(src), reveal = i === 0 ? 1 : p01(t, swaps[i]!, 0.26, IO), y = p.y + p.h / 2;
        return <div key={`${src}${i}`} style={{ position: "absolute", left: 0, top: 0, width: W, height: panelH, overflow: "hidden", clipPath: `inset(0 ${(1 - reveal) * 100}% 0 0)` }}>
          <CameraMove src={src} area={{ left: 0, top: 0, width: W, height: panelH }} keys={[{ t: 0, x: p.x + p.w / 2, y: y + 0.03, zoom: 1.12 }, { t: dur, x: p.x + p.w / 2, y: y + 0.02, zoom: 1.12 + 0.1 * k(intensity) }]} ease={Easing.linear} />
        </div>;
      })}
      <div style={{ position: "absolute", left: 0, top: panelH, width: W, height: 6, background: COLORS.accent }} />
      <BrandMark logo={logo} box={{ x: X, y: logoTop, w: 420, h: logoH }} />
      {fit ? <KineticLines lines={fit.lines} times={fit.lines.map((_, i) => at[0]! + i * 0.08)} box={{ x: X, y: tagTop, w: TEXT_W, h: 0 }} size={fit.size} color={COLORS.ink} entry="mask" /> : null}
      {cta ? <CtaBand text={cta} at={Math.min(at[1]!, Math.max(0.2, dur - 2.4))} box={{ x: X, y: ctaTop, w: TEXT_W, h: CTA_H }} beats={beats} /> : null}
      {url ? <div style={{ position: "absolute", left: X, top: SAFE.bottom - 66, fontSize: MIN_TEXT, fontWeight: 600, color: COLORS.ink, opacity: p01(t, 0.6, 0.3) }}>{url}</div> : null}
      <Grain opacity={0.03} />
    </AbsoluteFill>
  );
};

export const CAMPANHA_SCENES = ["CampImpacto", "CampRevelacao", "CampRitmo", "CampManifesto", "CampAssinatura"] as const;
