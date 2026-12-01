import React, { useEffect, useState } from "react";
import { continueRender, delayRender, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { Motion, MotionProps, Safe } from "./motion";

/** Região normalizada (0–1) da mídia original: estampa do produto ou componente da tela. */
export type Region = { x: number; y: number; w: number; h: number };

export type Brand = {
  name: string;
  primary: string;
  accent: string;
  light: string;
  dark: string;
  display: "Barlow Condensed" | "DM Serif Display";
  logo?: string;
};

/** Base HTTP local (o renderizador serve os arquivos do job e as fontes). */
export type Common = { assetBase: string; brand: Brand; motion?: MotionProps; emotion?: string; safe?: Safe; timeline?: Record<string, number> };

const FONT_FILES: Record<string, string> = { "Barlow Condensed": "barlow-condensed-bold.ttf", "DM Serif Display": "dm-serif-display-regular.ttf", Geist: "geist-regular.ttf" };
/** Biblioteca tipográfica OFL (variáveis: todos os pesos num arquivo) — escolhida pela direção por camadas. */
const VARIABLE_FONTS: Record<string, { file: string; weight: string; stretch?: string }> = {
  Inter: { file: "inter-var.ttf", weight: "100 900" }, Manrope: { file: "manrope-var.ttf", weight: "200 800" }, "Space Grotesk": { file: "space-grotesk-var.ttf", weight: "300 700" },
  Archivo: { file: "archivo-var.ttf", weight: "100 900", stretch: "62% 125%" }, "Bricolage Grotesque": { file: "bricolage-var.ttf", weight: "200 800", stretch: "75% 100%" },
  Sora: { file: "sora-var.ttf", weight: "100 800" }, "DM Sans": { file: "dm-sans-var.ttf", weight: "100 1000" }, Fraunces: { file: "fraunces-var.ttf", weight: "100 900" }, "Playfair Display": { file: "playfair-var.ttf", weight: "400 900" },
};

/** Fontes da marca (TTF do repositório) carregadas antes do primeiro quadro. */
export function useFonts(assetBase: string) {
  const [handle] = useState(() => delayRender("fontes"));
  useEffect(() => {
    Promise.all([...Object.entries(FONT_FILES).map(([family, file]) => [family, file, {}] as const), ...Object.entries(VARIABLE_FONTS).map(([family, v]) => [family, v.file, { weight: v.weight, ...(v.stretch ? { stretch: v.stretch } : {}) }] as const)].map(async ([family, file, descriptors]) => {
      const face = new FontFace(family, `url(${assetBase}/fonts/${file})`, descriptors as FontFaceDescriptors);
      await face.load();
      (document.fonts as unknown as { add(item: FontFace): void }).add(face);
    })).then(() => continueRender(handle), () => continueRender(handle));
  }, [assetBase, handle]);
}

export const ease = Easing.bezier(0.22, 1, 0.36, 1);
export const easeInOut = Easing.bezier(0.65, 0, 0.35, 1);

/** Progresso suavizado entre dois quadros. */
export function progress(frame: number, from: number, to: number, easing = ease) {
  return interpolate(frame, [from, to], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing });
}

export function useSpring(delay = 0, config: { damping?: number; mass?: number; stiffness?: number } = {}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: frame - delay, fps, config: { damping: 18, mass: 0.9, stiffness: 110, ...config } });
}

export function luminance(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
export const onColor = (background: string, brand: Brand) => (luminance(background) > 0.179 ? brand.dark : "#FFFFFF");

/**
 * Título cinético: cada palavra sobe de trás de uma máscara, em sequência (não é fade em bloco).
 * `exitAt` (quadro) faz a saída para cima no fim da cena.
 */
export const KineticText: React.FC<{ text: string; delay: number; size: number; color: string; font: string; weight?: number; stagger?: number; align?: "left" | "center"; exitAt?: number; lineHeight?: number; maxWidth?: number; motion?: Motion }> = ({ text, delay, size, color, font, weight = 700, stagger = 3, align = "center", exitAt, lineHeight = 1.02, maxWidth, motion }) => {
  const frame = useCurrentFrame();
  const words = text.split(/\s+/).filter(Boolean);
  return (
    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: align === "center" ? "center" : "flex-start", gap: `0 ${size * 0.24}px`, fontFamily: font, fontSize: size, fontWeight: weight, color, lineHeight, letterSpacing: motion ? `${motion.letterSpacing}em` : font === "Barlow Condensed" ? "0.01em" : "-0.01em", maxWidth, textTransform: (motion ? motion.upper : font === "Barlow Condensed") ? "uppercase" : "none" }}>
      {words.map((word, index) => {
        const p = progress(frame, delay + index * stagger, delay + index * stagger + 14, motion?.out ?? ease);
        const out = exitAt === undefined ? 0 : progress(frame, exitAt + index * 1.5, exitAt + index * 1.5 + 10, easeInOut);
        return (
          <span key={index} style={{ display: "inline-block", overflow: "hidden", paddingBottom: size * 0.08 }}>
            <span style={{ display: "inline-block", transform: `translateY(${(1 - p) * 110 - out * 110}%) rotate(${(1 - p) * 4}deg)`, opacity: p }}>{word}</span>
          </span>
        );
      })}
    </div>
  );
};

/** Faixa de cor que cresce (acento gráfico que conduz a leitura). */
export const AccentBar: React.FC<{ delay: number; width: number; height: number; color: string; vertical?: boolean }> = ({ delay, width, height, color, vertical }) => {
  const frame = useCurrentFrame();
  const p = progress(frame, delay, delay + 16);
  return <div style={{ width: vertical ? width : width * p, height: vertical ? height * p : height, background: color, borderRadius: Math.min(width, height) / 2 }} />;
};

/** Reflexo de luz que atravessa uma superfície uma vez (acabamento "premium" sem alterar a foto). */
export const LightSweep: React.FC<{ start: number; duration: number; angle?: number; intensity?: number }> = ({ start, duration, angle = 20, intensity = 0.22 }) => {
  const frame = useCurrentFrame();
  const p = progress(frame, start, start + duration, easeInOut);
  if (p <= 0 || p >= 1) return null;
  return (
    <div style={{ position: "absolute", inset: 0, pointerEvents: "none", mixBlendMode: "screen", background: `linear-gradient(${90 + angle}deg, transparent ${p * 140 - 40}%, rgba(255,255,255,${intensity}) ${p * 140 - 20}%, transparent ${p * 140}%)` }} />
  );
};

/** Granulação/vinheta suave: tira a cara de "slide" de fundos chapados. */
export const Atmosphere: React.FC<{ color: string; glow: string; grain?: number; glowStrength?: number }> = ({ color, glow, grain = 0.15, glowStrength = 0.35 }) => {
  const frame = useCurrentFrame();
  const { width, height, durationInFrames } = useVideoConfig();
  const t = frame / Math.max(1, durationInFrames);
  return (
    <div style={{ position: "absolute", inset: 0, background: color, overflow: "hidden" }}>
      <div style={{ position: "absolute", width: width * 1.4, height: width * 1.4, left: width * (-0.2 + 0.25 * t), top: height * (0.05 + 0.1 * t), borderRadius: "50%", background: `radial-gradient(circle, ${glow}${Math.round(Math.min(1, glowStrength) * 160).toString(16).padStart(2, "0")} 0%, ${glow}00 62%)` }} />
      <div style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse at 50% 45%, rgba(0,0,0,0) 55%, rgba(0,0,0,0.35) 100%)" }} />
      {/* Granulação de filme (textura de marca; muda a cada quadro para não "congelar"). */}
      {grain > 0 ? <svg style={{ position: "absolute", left: 0, top: 0, opacity: grain * 0.22, mixBlendMode: "overlay", transform: "scale(3)", transformOrigin: "0 0" }} width={Math.ceil(width / 3)} height={Math.ceil(height / 3)}><filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={2} seed={frame % 7} /></filter><rect width="100%" height="100%" filter="url(#g)" /></svg> : null}
    </div>
  );
};
