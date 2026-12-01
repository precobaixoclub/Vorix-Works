// FAMÍLIA "PRODUTOS E MODA" — composições profissionais HOMOLOGÁVEIS (vertical 1080×1920). Cada cena é completa
// (camadas, luz, profundidade, tipografia editorial, câmera e transição) e PARAMETRIZÁVEL dentro de limites seguros:
// a IA escolhe a cena, os materiais, os textos, o enquadramento, a escala e a intensidade — não redesenha a base.
// Linguagem: editorial premium (cantos retos, filetes finos, respiro, profundidade, luz suave, grão). Tempo em segundos do plano.
import React from "react";
import { AbsoluteFill, Easing, Img, interpolate, staticFile } from "remotion";
import { COLORS, FONT, SAFE, W, H, EASE, material, useShot, CameraMove, type CamKey } from "../recipes";
import { Grain, Vignette } from "../../shotcraft/Polish";

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const p01 = (t: number, a: number, d: number, e: (x: number) => number = EASE.out) => e(clamp((t - a) / Math.max(0.01, d), 0, 1));
const CAM = Easing.bezier(0.33, 0, 0.15, 1);
/** Intensidade de movimento (0,5 discreto … 1,5 enérgico) — limitada para nunca virar efeito por efeito. */
const k = (intensity?: number) => clamp(intensity ?? 1, 0.5, 1.5);
const printOf = (src: string) => material(src).print ?? { x: 0.32, y: 0.26, w: 0.38, h: 0.22 };
const printCenter = (src: string) => { const p = printOf(src); return { x: p.x + p.w / 2, y: p.y + p.h / 2 }; };

// ------------------------------------------------------------------------------------------------ peças comuns
/** Palco escuro com luz quente atrás do produto, grão e vinheta (profundidade sem degradê chamativo). */
export const Stage: React.FC<{ light?: { x: number; y: number }; tone?: "dark" | "paper"; children?: React.ReactNode }> = ({ light = { x: 0.5, y: 0.4 }, tone = "dark", children }) => (
  <AbsoluteFill style={{ backgroundColor: tone === "dark" ? COLORS.ink : COLORS.paper }}>
    <AbsoluteFill style={{ background: `radial-gradient(55% 38% at ${light.x * 100}% ${light.y * 100}%, ${COLORS.accent}${tone === "dark" ? "2e" : "1c"}, transparent 72%)` }} />
    {children}
    <Grain opacity={tone === "dark" ? 0.07 : 0.05} />
    <Vignette strength={tone === "dark" ? 0.45 : 0.18} color={tone === "dark" ? "#050505" : "#6b5a3a"} />
  </AbsoluteFill>
);

/** Fundo FOTOGRÁFICO: a própria foto ampliada, desfocada e escurecida (bokeh de estúdio) — dá profundidade real. */
export const PhotoBokeh: React.FC<{ src: string; dim?: number; blur?: number; drift?: number }> = ({ src, dim = 0.62, blur = 38, drift = 1 }) => {
  const { t, dur } = useShot();
  const s = 1.35 + 0.06 * drift * (t / Math.max(1, dur));
  return (
    <AbsoluteFill style={{ overflow: "hidden", backgroundColor: COLORS.ink }}>
      <Img src={staticFile(src)} style={{ position: "absolute", left: "50%", top: "50%", height: "100%", transform: `translate(-50%,-50%) scale(${s})`, filter: `blur(${blur}px) saturate(1.1)` }} />
      <AbsoluteFill style={{ backgroundColor: `rgba(10,10,10,${dim})` }} />
    </AbsoluteFill>
  );
};

/** Varredura de luz (brilho suave que atravessa o produto em diagonal) — valoriza tecido e estampa. */
export const LightSweep: React.FC<{ at?: number; dur?: number; strength?: number; box?: { x: number; y: number; w: number; h: number } }> = ({ at = 0.4, dur = 1.1, strength = 0.32, box = { x: 0, y: 0, w: W, h: H } }) => {
  const { t } = useShot();
  const p = p01(t, at, dur, Easing.inOut(Easing.quad));
  if (p <= 0 || p >= 1) return null;
  const x = -0.6 + 2.2 * p;
  return (
    <div style={{ position: "absolute", left: box.x, top: box.y, width: box.w, height: box.h, overflow: "hidden", mixBlendMode: "soft-light", pointerEvents: "none" }}>
      <div style={{ position: "absolute", top: "-20%", bottom: "-20%", left: `${x * 100}%`, width: "38%", transform: "skewX(-18deg)", background: `linear-gradient(90deg, transparent, rgba(255,240,210,${strength}), transparent)` }} />
    </div>
  );
};

/** Tipografia editorial: sobrelinha dourada espaçada + título forte + filete — entra por máscara linha a linha. */
export const EditorialType: React.FC<{ eyebrow?: string; title: string; at?: number; top?: number; size?: number; align?: "left" | "center"; color?: string; maxWidth?: number }> = ({ eyebrow, title, at = 0.15, top = 1180, size = 104, align = "left", color = "#FFFFFF", maxWidth = SAFE.buttonsX - SAFE.left - 20 }) => {
  const { t } = useShot();
  const lines = title.split(/\n/).filter(Boolean);
  // Cada linha cabe INTEIRA na largura (sem quebra automática que empurra o bloco para a base): corpo ajustado à
  // linha mais longa (≈0,62 em por caractere em peso 800).
  const longest = Math.max(1, ...lines.map((l) => l.length));
  const fs = clamp(Math.min(size, maxWidth / (longest * 0.62)), 56, 150);
  // Altura total do bloco (sobrelinha + linhas + filete) — o bloco inteiro fica na área segura.
  const blockH = (eyebrow ? 36 * 1.3 + 22 : 0) + lines.length * fs * 1.08 + 28;
  const y = clamp(top, SAFE.top, SAFE.bottom - blockH - 10);
  const line = p01(t, at, 0.7);
  return (
    <div style={{ position: "absolute", left: align === "center" ? (W - maxWidth) / 2 : SAFE.left + 10, top: y, width: maxWidth, textAlign: align, fontFamily: `"${FONT}", sans-serif` }}>
      {eyebrow ? (
        <div style={{ overflow: "hidden", marginBottom: 22 }}>
          <div style={{ fontSize: 36, lineHeight: 1.3, fontWeight: 600, letterSpacing: "0.26em", color: COLORS.accent, textTransform: "uppercase", transform: `translateY(${(1 - p01(t, at - 0.1, 0.5)) * 130}%)` }}>{eyebrow}</div>
        </div>
      ) : null}
      {lines.map((l, i) => {
        const p = p01(t, at + 0.08 + i * 0.11, 0.55, EASE.out);
        return (
          <div key={i} style={{ overflow: "hidden", padding: "0.3em 0.06em", margin: "-0.3em -0.06em" }}>
            <div style={{ fontSize: fs, lineHeight: 1.08, fontWeight: 800, letterSpacing: "-0.025em", whiteSpace: "nowrap", color, transform: `translateY(${(1 - p) * 150}%)` }}>{l}</div>
          </div>
        );
      })}
      <div style={{ marginTop: 26, height: 2, width: `${line * 34}%`, marginLeft: align === "center" ? "auto" : 0, marginRight: align === "center" ? "auto" : 0, background: COLORS.accent }} />
    </div>
  );
};

/** Moldura editorial (cantos RETOS, filete fino, sombra suave) para uma foto — sem cartão arredondado. */
const Frame: React.FC<{ x: number; y: number; w: number; h: number; children: React.ReactNode; hairline?: boolean }> = ({ x, y, w, h, children, hairline = true }) => (
  <div style={{ position: "absolute", left: x, top: y, width: w, height: h, overflow: "hidden", boxShadow: "0 40px 90px rgba(0,0,0,.5)", outline: hairline ? `1px solid ${COLORS.accent}55` : undefined }}>{children}</div>
);

// ------------------------------------------------------------------------------------------------ CENAS DA FAMÍLIA
/**
 * 1) REVELAÇÃO DE DETALHE — gancho: macro do traço real da estampa (foto oficial), luz atravessando o tecido; a câmera
 *    recua até mostrar a peça (`pullTo`: "detalhe" mantém o macro; "peça" termina na camiseta inteira).
 */
export const ModaDetalhe: React.FC<{ src: string; eyebrow?: string; title: string; pullTo?: "detalhe" | "peca"; intensity?: number; focus?: { x: number; y: number }; focusIn?: { x: number; y: number }; zoom?: number }> = ({ src, eyebrow, title, pullTo = "detalhe", intensity, focus, focusIn, zoom = 4.2 }) => {
  const { dur } = useShot();
  // `focusIn`: ponto DENTRO da estampa (0–1 da caixa da estampa) — ex.: {x:.85,y:.35} = um detalhe do canto, que
  // intriga sem entregar o desenho inteiro. `focus` (absoluto na foto) só se a estampa não foi analisada.
  const pb = printOf(src);
  const c = focusIn ? { x: pb.x + pb.w * clamp(focusIn.x, 0, 1), y: pb.y + pb.h * clamp(focusIn.y, 0, 1) } : focus ?? printCenter(src);
  const z0 = clamp(zoom, 2.2, 6) * (0.95 + 0.1 * k(intensity));
  const keys: CamKey[] = pullTo === "peca"
    ? [{ t: 0, x: c.x, y: c.y, zoom: z0, rot: -1.5 }, { t: dur * 0.45, x: c.x, y: c.y, zoom: z0 * 0.82, rot: -0.6 }, { t: dur, x: 0.5, y: 0.46, zoom: 1.05, rot: 0 }]
    : [{ t: 0, x: c.x, y: c.y, zoom: z0, rot: -1.5 }, { t: dur, x: c.x + 0.01, y: c.y + 0.01, zoom: z0 * (1 - 0.22 * k(intensity)), rot: 0 }];
  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.ink }}>
      <CameraMove src={src} keys={keys} ease={CAM} />
      <LightSweep at={dur * 0.25} dur={dur * 0.6} strength={0.38} />
      <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(10,10,10,0) 44%, rgba(10,10,10,.6) 62%, rgba(10,10,10,.9) 86%)" }} />
      <Grain opacity={0.06} />
      <EditorialType eyebrow={eyebrow} title={title} at={0.2} top={1190} />
    </AbsoluteFill>
  );
};

/**
 * 2) APRESENTAÇÃO PREMIUM — a peça como herói: fundo fotográfico desfocado (profundidade), foto em moldura editorial
 *    com push-in lento e luz, título editorial. `side` desloca o herói (assimetria editorial).
 */
export const ModaHero: React.FC<{ src: string; eyebrow?: string; title: string; side?: "left" | "center" | "right"; intensity?: number; scale?: number }> = ({ src, eyebrow, title, side = "center", intensity, scale = 1 }) => {
  const { t, dur } = useShot();
  const m = material(src);
  // A moldura cede altura ao bloco de texto (nunca o título sobre a peça): bloco = sobrelinha + linhas + filete.
  const lines = title.split(/\n/).filter(Boolean).length || 1;
  const blockH = (eyebrow ? 36 * 1.3 + 22 : 0) + lines * 92 * 1.08 + 28;
  const w = clamp(scale, 0.8, 1.1) * 800, h = Math.min(1180, (w * m.height) / m.width, SAFE.bottom - 230 - 56 - blockH);
  const x = side === "left" ? SAFE.left : side === "right" ? W - SAFE.left - w : (W - w) / 2;
  const enter = p01(t, 0, 0.7, EASE.out);
  const c = printCenter(src);
  return (
    <AbsoluteFill>
      <PhotoBokeh src={src} />
      <div style={{ position: "absolute", inset: 0, transform: `translateY(${(1 - enter) * 120}px)`, opacity: clamp(enter * 1.6, 0, 1) }}>
        <Frame x={x} y={230} w={w} h={h}>
          <CameraMove src={src} area={{ left: 0, top: 0, width: w, height: h }} keys={[{ t: 0, x: c.x, y: c.y + 0.08, zoom: 1.04 }, { t: dur, x: c.x, y: c.y + 0.04, zoom: 1.04 + 0.1 * k(intensity) }]} ease={CAM} />
          <LightSweep at={0.5} dur={1.2} box={{ x: 0, y: 0, w, h }} />
        </Frame>
      </div>
      <Grain opacity={0.06} />
      <EditorialType eyebrow={eyebrow} title={title} at={0.15} top={230 + h + 50} size={92} />
    </AbsoluteFill>
  );
};

/**
 * 3) COMPARAÇÃO — duas peças em tela CHEIA dividida (cada uma com a estampa no centro do seu lado), letras gigantes
 *    em contorno dourado, filete e selo "ou" no centro. `focus` amplia um lado a partir de `focusAt` (escolha/resposta).
 */
export const ModaComparar: React.FC<{ a: string; b: string; labels?: [string, string]; title?: string; focus?: 0 | 1; focusAt?: number; intensity?: number; layout?: "auto" | "lado" | "empilhado" }> = ({ a, b, labels = ["A", "B"], title, focus, focusAt = 1.6, intensity, layout = "auto" }) => {
  const { t, dur } = useShot();
  // Arranjo: lado a lado só se a ESTAMPA cabe inteira na metade (≤ 86% da largura); senão empilhado (cada estampa
  // inteira e centrada). Nunca corta o produto para caber no layout.
  const fits = (src: string) => { const m = material(src), p = printOf(src); const cover = Math.max((W / 2) / m.width, H / m.height); return p.w * m.width * cover * 1.12 <= (W / 2) * 0.86; };
  const stack = layout === "empilhado" || (layout === "auto" && !(fits(a) && fits(b)));
  const f = focus === undefined ? 0 : p01(t, focusAt, 0.8, Easing.inOut(Easing.cubic));
  const sA = p01(t, 0.7, 0.45, Easing.inOut(Easing.cubic)) * (1 - p01(t, 1.5, 0.45, Easing.inOut(Easing.cubic)));
  const sB = p01(t, 1.5, 0.45, Easing.inOut(Easing.cubic)) * (1 - p01(t, Math.max(2.3, dur - 0.7), 0.45, Easing.inOut(Easing.cubic)));
  const split = focus === undefined ? 0.5 + 0.07 * k(intensity) * (sA - sB) : focus === 0 ? 0.5 + 0.2 * f : 0.5 - 0.2 * f;
  const ins = [p01(t, 0, 0.6), p01(t, 0.14, 0.6)];
  const half = (src: string, i: 0 | 1) => {
    const box = stack
      ? { left: 0, top: i === 0 ? 0 : H * split, width: W, height: i === 0 ? H * split : H * (1 - split) }
      : { left: i === 0 ? 0 : W * split, top: 0, width: i === 0 ? W * split : W * (1 - split), height: H };
    const c = printCenter(src);
    // Sem foco definido: leitura guiada — a luz passa em A, depois em B; o outro lado escurece de leve (olhar dirigido).
    const scanA = p01(t, 0.7, 0.35) * (1 - p01(t, 1.5, 0.35)), scanB = p01(t, 1.5, 0.35) * (1 - p01(t, Math.max(2.3, dur - 0.6), 0.35));
    // Sem foco definido NÃO escurece (o público precisa ver as duas estampas); só a luz e o rótulo guiam o olhar.
    const dim = focus === undefined ? 0 : focus === i ? 0 : 0.55 * f;
    const lift = focus === undefined ? (i === 0 ? scanA : scanB) : focus === i ? f : 0;
    const off = (1 - ins[i]!) * (i === 0 ? -1 : 1) * 240;
    return (
      <div key={i} style={{ position: "absolute", ...box, overflow: "hidden", transform: stack ? `translateX(${off}px)` : `translateY(${off}px)` }}>
        <CameraMove src={src} area={{ left: 0, top: 0, width: Math.max(1, box.width), height: Math.max(1, box.height) }} keys={[{ t: 0, x: c.x + (i === 0 ? -0.015 : 0.015) * k(intensity), y: c.y + (stack ? 0.02 : 0.04), zoom: stack ? 1.04 : 1.12 }, { t: dur, x: c.x + (i === 0 ? 0.015 : -0.015) * k(intensity), y: c.y + (stack ? 0.01 : 0.02), zoom: (stack ? 1.04 : 1.12) + 0.16 * k(intensity) }]} ease={CAM} />
        <LightSweep at={0.7 + i * 0.8} dur={0.9} strength={0.42} box={{ x: 0, y: 0, w: box.width, h: box.height }} />
        <AbsoluteFill style={{ backgroundColor: `rgba(10,10,10,${dim})` }} />
        <AbsoluteFill style={{ background: stack ? "linear-gradient(90deg, rgba(10,10,10,.6) 0%, rgba(10,10,10,0) 38%)" : "linear-gradient(180deg, rgba(10,10,10,.55) 0%, rgba(10,10,10,0) 22%, rgba(10,10,10,0) 70%, rgba(10,10,10,.7) 100%)" }} />
        <div style={{ position: "absolute", left: stack || i === 0 ? 56 : undefined, right: !stack && i === 1 ? 56 : undefined, ...(stack ? { top: i === 0 ? Math.max(330, box.height - 200) : 50 } : { bottom: 330 }), width: 120, height: 140, display: "flex", alignItems: "center", justifyContent: "center", background: COLORS.accent, boxShadow: "0 18px 40px rgba(0,0,0,.45)", fontFamily: `"${FONT}", sans-serif`, fontWeight: 800, fontSize: 104, lineHeight: 1, color: COLORS.ink, opacity: p01(t, 0.35 + i * 0.12, 0.5), transform: `scale(${(0.9 + 0.1 * p01(t, 0.35 + i * 0.12, 0.5, EASE.settle)) * (1 + 0.1 * lift)})`, transformOrigin: "left center" }}>{labels[i]}</div>
      </div>
    );
  };
  const badge = p01(t, 0.55, 0.5, EASE.settle);
  const line = p01(t, 0.2, 0.8);
  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.ink }}>
      {half(a, 0)}{half(b, 1)}
      {stack
        ? <div style={{ position: "absolute", left: 0, top: H * split - 1, width: W * line, height: 2, background: COLORS.accent }} />
        : <div style={{ position: "absolute", left: W * split - 1, top: 0, width: 2, height: H * line, background: COLORS.accent }} />}
      <div style={{ position: "absolute", left: (stack ? W * 0.78 : W * split) - 70, top: (stack ? H * split : 900) - 70, width: 140, height: 140, borderRadius: "50%", background: COLORS.ink, outline: `2px solid ${COLORS.accent}`, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: `"${FONT}", sans-serif`, fontWeight: 700, fontSize: 52, color: COLORS.accent, transform: `scale(${badge})` }}>ou</div>
      {title ? <EditorialType title={title} at={0.4} top={SAFE.top + 20} size={80} /> : null}
      <Grain opacity={0.06} />
    </AbsoluteFill>
  );
};

/**
 * 4) DESTAQUE DE ESTAMPA — o desenho recortado da foto oficial como protagonista: textura REAL do tecido ao fundo
 *    (close desfocado), estampa revelada por máscara e luz, leve flutuação. Legenda opcional.
 */
export const ModaEstampa: React.FC<{ cutout: string; texture?: string; caption?: string; eyebrow?: string; width?: number; intensity?: number }> = ({ cutout, texture, caption, eyebrow, width = 860, intensity }) => {
  const { t, dur } = useShot();
  const m = material(cutout);
  const w = clamp(width, 600, 940), h = (w * m.height) / m.width;
  const reveal = p01(t, 0.1, 0.9, EASE.out);
  const float = Math.sin((t / Math.max(1, dur)) * Math.PI) * 10 * k(intensity);
  const top = clamp(820 - h / 2, SAFE.top + 140, 1100 - h / 2);
  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.ink }}>
      {texture ? <PhotoBokeh src={texture} dim={0.72} blur={22} drift={0.5} /> : <Stage />}
      <AbsoluteFill style={{ background: `radial-gradient(40% 26% at 50% ${(top + h / 2) / H * 100}%, ${COLORS.accent}38, transparent 70%)`, opacity: reveal }} />
      <div style={{ position: "absolute", left: (W - w) / 2, top: top + float, width: w, height: h, filter: "drop-shadow(0 18px 34px rgba(0,0,0,.55))" }}>
        <Img src={staticFile(cutout)} style={{ width: "100%", height: "100%", clipPath: `inset(0 ${(1 - reveal) * 100}% 0 0)`, transform: `scale(${1.05 - 0.05 * reveal})` }} />
        <LightSweep at={0.9} dur={1} strength={0.5} box={{ x: 0, y: 0, w, h }} />
      </div>
      {caption ? <EditorialType eyebrow={eyebrow} title={caption} at={0.5} top={top + h + 120} size={86} align="center" /> : null}
      <Grain opacity={0.06} />
      <Vignette strength={0.4} color="#050505" />
    </AbsoluteFill>
  );
};

/**
 * 5) COLEÇÃO / CORES — as peças em fila com profundidade: a da frente grande e nítida, as laterais menores, escurecidas e
 *    VISÍVEIS (estampa à mostra). A fila sempre DESLIZA (parte do lado oposto à ativa) e pousa na ativa; etiqueta da cor
 *    sob a peça da frente. `labels` = nome de cada peça/cor (mesma ordem de `items`).
 */
export const ModaColecao: React.FC<{ items: string[]; labels?: string[]; title?: string; eyebrow?: string; active?: number; intensity?: number }> = ({ items, labels, title, eyebrow, active = 0, intensity }) => {
  const { t, dur } = useShot();
  const list = items.slice(0, 5);
  const last = Math.max(0, list.length - 1);
  const target = clamp(Math.round(active), 0, last);
  // Começa do lado OPOSTO à ativa (antes: da última até a ativa — com a ativa = última, a fila ficava parada).
  const from = target >= last / 2 ? 0 : last;
  const pos = interpolate(t, [0, dur * 0.8], [from, target], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: CAM });
  const front = 700;
  const cy = 860;
  const nearest = Math.round(pos);
  const labelIn = p01(t, dur * 0.8, 0.4);
  return (
    <Stage light={{ x: 0.5, y: 0.42 }}>
      {list.map((src, i) => {
        const d = i - pos, ad = Math.abs(d);
        const w = front * (1 - Math.min(0.4, ad * 0.36)), m = material(src), h = Math.min((w * m.height) / m.width, w * 1.34);
        const c = printCenter(src);
        return (
          <div key={i} style={{ position: "absolute", left: W / 2 - w / 2 + d * 360 * k(intensity), top: cy - h / 2, width: w, height: h, zIndex: 10 - Math.round(ad * 2), filter: `blur(${Math.min(4, ad * 3)}px) brightness(${1 - Math.min(0.4, ad * 0.32)})`, boxShadow: "0 30px 70px rgba(0,0,0,.5)", outline: ad < 0.3 ? `1px solid ${COLORS.accent}66` : undefined, overflow: "hidden" }}>
            <CameraMove src={src} area={{ left: 0, top: 0, width: w, height: h }} keys={[{ t: 0, x: c.x, y: c.y + 0.08, zoom: 1.04 }, { t: dur, x: c.x, y: c.y + 0.06, zoom: 1.1 }]} ease={CAM} />
          </div>
        );
      })}
      {labels?.[nearest] ? <div style={{ position: "absolute", left: 0, width: W, top: cy + (front * 1.34) / 2 + 24, textAlign: "center", fontFamily: `"${FONT}", sans-serif`, fontWeight: 600, fontSize: 36, letterSpacing: "0.2em", textTransform: "uppercase", color: COLORS.accent, opacity: labelIn }}>{labels[nearest]}</div> : null}
      {title ? <EditorialType eyebrow={eyebrow} title={title} at={0.2} top={SAFE.top + 10} size={80} align="center" /> : null}
    </Stage>
  );
};

/**
 * 6) ENCERRAMENTO COMERCIAL — composição assimétrica: peça à direita em moldura, logo oficial na placa clara,
 *    chamada forte e filete; tudo na área segura. `product` opcional (só marca + chamada).
 */
export const ModaFechamento: React.FC<{ logo: string; cta: string; product?: string; products?: string[]; eyebrow?: string; sub?: string; action?: string }> = ({ logo, cta, product, products, eyebrow, sub, action }) => {
  const { t, dur } = useShot();
  const lm = material(logo);
  // Logo oficial sem alteração, numa placa clara proporcional (logos quadrados com margem ficam contidos).
  const box = action ? 220 : 250, lw = lm.width >= lm.height ? box : (box * lm.width) / lm.height, lh = lm.width >= lm.height ? (box * lm.height) / lm.width : box;
  const plate = p01(t, 0.05, 0.45, EASE.settle);
  const pw = action ? 720 : 780, pm = product ? material(product) : undefined, ph = pm ? Math.min(action ? 800 : 900, (pw * pm.height) / pm.width) : 0;
  const c = product ? printCenter(product) : { x: 0.5, y: 0.5 };
  const rowTop = product ? Math.min(230 + ph + 56, SAFE.bottom - (action ? 450 : 300)) : 700;
  const act = p01(t, 0.35, 0.5, EASE.settle);
  const ctaLines = cta.split(/\n/).filter(Boolean);
  return (
    <Stage light={{ x: 0.5, y: 0.3 }}>
      {product ? (
        <div style={{ transform: `translateY(${(1 - p01(t, 0, 0.6)) * -60}px)` }}>
          <Frame x={(W - pw) / 2} y={230} w={pw} h={ph}>
            <CameraMove src={product} area={{ left: 0, top: 0, width: pw, height: ph }} keys={[{ t: 0, x: c.x, y: c.y + 0.12, zoom: 1.06 }, { t: dur, x: c.x, y: c.y + 0.1, zoom: 1.12 }]} ease={CAM} />
            {/* Outras cores entram por cortina, uma por vez (a vitrine mostra a variedade sem trocar de layout). */}
            {(products ?? []).filter((p) => p !== product).slice(0, 3).map((p, i, all) => {
              const step = Math.max(0.8, (dur - 0.9) / (all.length + 1));
              const r = p01(t, 0.9 + step * (i + 1) - 0.35, 0.45, Easing.inOut(Easing.cubic));
              const pc = printCenter(p);
              return r > 0 ? (
                <div key={p} style={{ position: "absolute", inset: 0, clipPath: `inset(0 0 0 ${(1 - r) * 100}%)` }}>
                  <CameraMove src={p} area={{ left: 0, top: 0, width: pw, height: ph }} keys={[{ t: 0, x: pc.x, y: pc.y + 0.12, zoom: 1.08 }, { t: dur, x: pc.x, y: pc.y + 0.1, zoom: 1.12 }]} ease={CAM} />
                </div>
              ) : null;
            })}
            <LightSweep at={0.6} dur={1.1} box={{ x: 0, y: 0, w: pw, h: ph }} />
          </Frame>
        </div>
      ) : null}
      <div style={{ position: "absolute", left: SAFE.left + 30, top: rowTop, width: box + 40, height: box + 40, background: COLORS.paper, display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${0.88 + 0.12 * plate})`, opacity: clamp(plate * 1.5, 0, 1) }}>
        <Img src={staticFile(logo)} style={{ width: lw, height: lh }} />
      </div>
      <div style={{ position: "absolute", left: SAFE.left + 30 + box + 80, top: rowTop + 6, width: SAFE.buttonsX - (SAFE.left + 30 + box + 80), fontFamily: `"${FONT}", sans-serif` }}>
        {eyebrow ? <div style={{ fontSize: 36, fontWeight: 600, letterSpacing: "0.24em", textTransform: "uppercase", color: COLORS.accent, marginBottom: 16, opacity: p01(t, 0.05, 0.3) }}>{eyebrow}</div> : null}
        {ctaLines.map((l, i) => (
          <div key={i} style={{ overflow: "hidden", padding: "0.3em 0.04em", margin: "-0.3em -0.04em" }}>
            <div style={{ fontSize: 66, lineHeight: 1.08, fontWeight: 800, letterSpacing: "-0.02em", color: "#fff", transform: `translateY(${(1 - p01(t, 0.1 + i * 0.08, 0.45)) * 150}%)` }}>{l}</div>
          </div>
        ))}
        <div style={{ marginTop: 22, height: 2, width: `${p01(t, 0.7, 0.6) * 60}%`, background: COLORS.accent }} />
        {sub ? <div style={{ marginTop: 18, fontSize: 36, fontWeight: 500, lineHeight: 1.25, color: "#d8d2c4", opacity: p01(t, 0.9, 0.5) }}>{sub}</div> : null}
      </div>
      {action ? (
        <div style={{ position: "absolute", left: SAFE.left + 30, top: rowTop + box + 40 + 40, width: SAFE.buttonsX - SAFE.left - 30, height: 124, background: COLORS.accent, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 40px", boxSizing: "border-box", fontFamily: `"${FONT}", sans-serif`, fontWeight: 800, fontSize: 46, color: COLORS.ink, clipPath: `inset(0 ${(1 - act) * 100}% 0 0)` }}>
          <span>{action}</span><span style={{ fontSize: 58 }}>→</span>
        </div>
      ) : null}
    </Stage>
  );
};

/** Catálogo da família (para a IA escolher): nome → para que serve e parâmetros. */
export const MODA_SCENES = {
  ModaDetalhe: "gancho/revelação: macro do traço real + luz + título editorial; focusIn {x,y} escolhe um detalhe dentro da estampa; pullTo 'peca' recua até a camiseta inteira",
  ModaHero: "apresentação premium: peça em moldura sobre fundo fotográfico desfocado, push-in e luz; side left|center|right",
  ModaComparar: "comparação/quiz/variações: tela dividida inteira, letras gigantes em contorno, selo 'ou'; focus 0|1 escolhe um lado",
  ModaEstampa: "destaque do desenho: estampa recortada sobre a textura real, revelação por máscara e luz",
  ModaColecao: "coleção/cores: fila com profundidade que desliza e pousa na ativa; laterais visíveis; labels = nome da cor",
  ModaFechamento: "encerramento comercial: peça + logo oficial na placa + chamada forte; action = faixa do próximo passo (ex.: catálogo)",
} as const;
