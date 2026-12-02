// KIT VISUAL do comercial PBC 24 s — tudo desenhado em código (sem composições prontas).
import React, { useEffect, useState } from "react";
import { AbsoluteFill, continueRender, delayRender, Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

export const FPS = 30;
export const s2f = (s: number) => Math.round(s * FPS);
export const C = { fundo: "#080E23", fundo2: "#0B1533", neon: "#00E86F", lima: "#A8E82B", ouro: "#FFC928", branco: "#FFFFFF", verdeEsc: "#063B2C", carvao: "#0C100C" };
export const FONT = "Rubik, 'Segoe UI', sans-serif";
export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
export const ease = { out: Easing.bezier(0.16, 1, 0.3, 1), inOut: Easing.bezier(0.65, 0, 0.35, 1), in: Easing.bezier(0.7, 0, 0.84, 0), back: Easing.bezier(0.34, 1.56, 0.64, 1) };

/** Mola a partir do quadro `at` (0 antes). */
export function useSpring(at: number, cfg: { damping?: number; stiffness?: number; mass?: number } = {}) {
  const frame = useCurrentFrame(); const { fps } = useVideoConfig();
  return spring({ frame: frame - at, fps, config: { damping: cfg.damping ?? 12, stiffness: cfg.stiffness ?? 170, mass: cfg.mass ?? 0.7 } });
}
export const lin = (frame: number, a: number, b: number, x: number, y: number, e: (t: number) => number = ease.out) => interpolate(frame, [a, b], [x, y], { ...clamp, easing: e });

/** Fonte do próprio site (Rubik, variável). O render espera carregar. */
export const Fonte: React.FC = () => {
  const [h] = useState(() => delayRender("fonte Rubik"));
  useEffect(() => {
    const f = new FontFace("Rubik", `url(${staticFile("rubik.woff2")}) format("woff2")`, { weight: "300 900" });
    f.load().then((ff) => { (document.fonts as unknown as { add(f: FontFace): void }).add(ff); continueRender(h); }).catch(() => continueRender(h));
  }, [h]);
  return null;
};

/** Tremor de câmera curto depois de cada impacto (decai em ~8 quadros). */
export function shake(frame: number, hits: readonly number[], amp = 14) {
  let x = 0, y = 0, r = 0;
  for (const h of hits) {
    const d = frame - h; if (d < 0 || d > 9) continue;
    const k = Math.exp(-d / 3) * amp;
    x += Math.sin(d * 2.7 + h) * k; y += Math.cos(d * 3.3 + h) * k * 0.8; r += Math.sin(d * 2.1) * k * 0.04;
  }
  return `translate(${x}px, ${y}px) rotate(${r}deg)`;
}

/** Fundo da marca: preto-azulado com luzes verdes que respiram na batida, piso em perspectiva, partículas em paralaxe e grão. */
export const Fundo: React.FC<{ glow?: number; hue?: "verde" | "ouro"; grid?: number }> = ({ glow = 1, hue = "verde", grid = 1 }) => {
  const frame = useCurrentFrame();
  const beat = Math.exp(-((frame % 15) / 6)) * 0.35; // pulso a 120 BPM
  const g1 = hue === "verde" ? "0,232,111" : "255,201,40";
  const parts = Array.from({ length: 46 }, (_, i) => {
    const z = 0.3 + ((i * 37) % 70) / 100; const x = ((i * 211) % 1080); const y0 = ((i * 389) % 1920);
    const y = (y0 - frame * (0.6 + z * 2.2) + 1920 * 4) % 1920; const sz = 3 + z * 7;
    return <div key={i} style={{ position: "absolute", left: x + Math.sin((frame + i * 20) / 30) * 12, top: y, width: sz, height: sz, borderRadius: i % 5 === 0 ? 1 : sz, background: i % 7 === 0 ? C.ouro : i % 3 === 0 ? C.lima : C.neon, opacity: 0.12 + z * 0.35, filter: `blur(${(1 - z) * 2}px)`, transform: i % 5 === 0 ? "rotate(45deg)" : undefined }} />;
  });
  return (
    <AbsoluteFill style={{ background: `radial-gradient(120% 80% at 50% 40%, ${C.fundo2} 0%, ${C.fundo} 60%, #04070F 100%)`, overflow: "hidden" }}>
      <div style={{ position: "absolute", left: -300 + Math.sin(frame / 50) * 80, top: 250 + Math.cos(frame / 60) * 60, width: 1100, height: 1100, borderRadius: "50%", background: `radial-gradient(circle, rgba(${g1},${0.28 * glow + beat * 0.15}) 0%, rgba(${g1},0) 65%)` }} />
      <div style={{ position: "absolute", right: -380 + Math.cos(frame / 45) * 90, top: 900 + Math.sin(frame / 55) * 80, width: 1200, height: 1200, borderRadius: "50%", background: `radial-gradient(circle, rgba(168,232,43,${0.16 * glow + beat * 0.08}) 0%, rgba(168,232,43,0) 62%)` }} />
      {/* piso em perspectiva (grade que corre) */}
      <div style={{ position: "absolute", left: -600, right: -600, bottom: -200, height: 900, opacity: 0.32 * grid, transform: "perspective(700px) rotateX(72deg)", transformOrigin: "50% 100%",
        backgroundImage: `linear-gradient(rgba(0,232,111,0.55) 2px, transparent 2px), linear-gradient(90deg, rgba(0,232,111,0.55) 2px, transparent 2px)`, backgroundSize: "120px 120px", backgroundPosition: `0px ${(frame * 6) % 120}px`,
        maskImage: "linear-gradient(to top, black 0%, transparent 85%)", WebkitMaskImage: "linear-gradient(to top, black 0%, transparent 85%)" }} />
      {parts}
      {/* grão + vinheta */}
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.55) 100%)" }} />
      <AbsoluteFill style={{ opacity: 0.07, mixBlendMode: "overlay", backgroundImage: `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='300' height='300'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' seed='${frame % 6}'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>")` }} />
    </AbsoluteFill>
  );
};

/** Emoji 3D (Noto 3D) com entrada elástica, giro, flutuação e brilho. */
export const Emoji: React.FC<{ nome: string; at: number; x: number; y: number; size: number; spin?: number; sai?: number; z?: number; glow?: string; wobble?: number }> = ({ nome, at, x, y, size, spin = 18, sai, glow = "rgba(0,232,111,0.55)", wobble = 1 }) => {
  const frame = useCurrentFrame();
  const p = useSpring(at, { damping: 9, stiffness: 190, mass: 0.6 });
  if (frame < at) return null;
  const out = sai !== undefined ? lin(frame, sai, sai + 8, 1, 0, ease.in) : 1;
  const d = frame - at;
  const rot = (1 - p) * -spin * 3 + Math.sin(d / 7) * 6 * wobble;
  const sc = p * out * (1 + Math.sin(d / 9) * 0.03);
  const fy = Math.sin(d / 11) * 10 * wobble;
  return (
    <div style={{ position: "absolute", left: x - size / 2, top: y - size / 2 + fy, width: size, height: size, transform: `scale(${sc}) rotate(${rot}deg)`, filter: `drop-shadow(0 ${size * 0.08}px ${size * 0.12}px rgba(0,0,0,0.55)) drop-shadow(0 0 ${size * 0.18}px ${glow})`, opacity: Math.min(1, p * 1.5) * out }}>
      <Img src={staticFile(`emoji/${nome}.png`)} style={{ width: "100%", height: "100%" }} />
    </div>
  );
};

/** Texto em caixa alta com profundidade (extrusão discreta) e brilho opcional. */
export const Titulo: React.FC<{ children: React.ReactNode; size: number; color?: string; glow?: boolean; style?: React.CSSProperties }> = ({ children, size, color = C.branco, glow, style }) => (
  <span style={{ fontFamily: FONT, fontWeight: 900, fontSize: size, lineHeight: 0.95, letterSpacing: "-0.02em", textTransform: "uppercase", color,
    textShadow: `0 2px 0 rgba(0,0,0,0.35), 0 5px 0 rgba(0,0,0,0.25), 0 10px 24px rgba(0,0,0,0.55)${glow ? `, 0 0 38px ${color}88` : ""}`, ...style }}>{children}</span>
);

/** Palavras que entram uma a uma (batida/voz): "slam" (escala+desfoque), "sobe" (máscara) ou "mola". */
export const Palavras: React.FC<{ itens: { t: string; at: number; cor?: string; glow?: boolean }[]; size: number; modo?: "slam" | "sobe" | "mola"; gap?: number; align?: "center" | "left"; sai?: number; saiModo?: "sobe" | "zoom" }> = ({ itens, size, modo = "slam", gap = 0.22, align = "center", sai, saiModo = "sobe" }) => {
  const frame = useCurrentFrame(); const { fps } = useVideoConfig();
  const out = sai !== undefined ? lin(frame, sai, sai + 9, 0, 1, ease.in) : 0;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: align === "center" ? "center" : "flex-start", columnGap: size * gap, rowGap: size * 0.05,
      transform: saiModo === "zoom" ? `scale(${1 + out * 0.6})` : `translateY(${-out * 120}px)`, opacity: 1 - out, filter: out > 0 ? `blur(${out * 12}px)` : undefined }}>
      {itens.map((w, i) => {
        const p = spring({ frame: frame - w.at, fps, config: modo === "mola" ? { damping: 9, stiffness: 200, mass: 0.6 } : { damping: 14, stiffness: 260, mass: 0.5 } });
        if (frame < w.at) return <span key={i} style={{ opacity: 0 }}><Titulo size={size}>{w.t}</Titulo></span>;
        const st: React.CSSProperties = modo === "slam"
          ? { transform: `scale(${1 + (1 - p) * 1.4})`, filter: `blur(${(1 - p) * 10}px)`, opacity: Math.min(1, p * 2) }
          : modo === "sobe" ? { transform: `translateY(${(1 - p) * size * 0.9}px)`, opacity: p, clipPath: "inset(-20% -10% -20% -10%)" }
          : { transform: `scale(${p}) rotate(${(1 - p) * -12}deg)`, opacity: Math.min(1, p * 2) };
        return <span key={i} style={{ display: "inline-block", ...st }}><Titulo size={size} color={w.cor} glow={w.glow}>{w.t}</Titulo></span>;
      })}
    </div>
  );
};

/** Etiqueta de preço 3D (loja + preço real) com cordão até o produto. */
export const Etiqueta: React.FC<{ loja: string; cor: string; preco: string; at: number; x: number; y: number; rot?: number; destaque?: boolean; nota?: string; notaAt?: number; lado?: 1 | -1 }> = ({ loja, cor, preco, at, x, y, rot = 0, destaque, nota, notaAt = 0, lado = 1 }) => {
  const frame = useCurrentFrame();
  const p = useSpring(at, { damping: 10, stiffness: 210, mass: 0.6 });
  const pn = useSpring(notaAt, { damping: 9, stiffness: 220, mass: 0.5 });
  if (frame < at) return null;
  const d = frame - at;
  return (
    <div style={{ position: "absolute", left: x, top: y, transform: `perspective(1200px) translateX(${(1 - p) * lado * 260}px) rotateY(${(1 - p) * lado * -70 + Math.sin(d / 14) * 6}deg) rotateZ(${rot + Math.sin(d / 18) * 1.5}deg) scale(${0.6 + p * 0.4})`, opacity: Math.min(1, p * 1.6), transformStyle: "preserve-3d" }}>
      <div style={{ position: "relative", padding: "26px 40px 28px 66px", borderRadius: 26, background: destaque ? `linear-gradient(135deg, ${C.neon}, ${C.lima})` : "linear-gradient(135deg, #FFFFFF, #E9EEF7)", boxShadow: `0 26px 60px rgba(0,0,0,0.55), 0 0 0 4px rgba(255,255,255,0.18) inset${destaque ? `, 0 0 50px ${C.neon}99` : ""}`, minWidth: 380 }}>
        <div style={{ position: "absolute", left: 22, top: "50%", width: 24, height: 24, marginTop: -12, borderRadius: 12, background: C.fundo, boxShadow: "0 0 0 5px rgba(0,0,0,0.12)" }} />
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 8 }}>
          <span style={{ width: 22, height: 22, borderRadius: 11, background: cor, boxShadow: `0 0 12px ${cor}` }} />
          <span style={{ fontFamily: FONT, fontWeight: 700, fontSize: 36, color: destaque ? C.fundo : "#3A4560", letterSpacing: "-0.01em" }}>{loja}</span>
        </div>
        <div style={{ fontFamily: FONT, fontWeight: 900, fontSize: 80, color: C.fundo, letterSpacing: "-0.03em", lineHeight: 1, whiteSpace: "nowrap" }}>{preco}</div>
        {nota && frame >= notaAt && (
          <div style={{ position: "absolute", right: -26, top: -40, padding: "12px 22px", borderRadius: 40, background: C.ouro, color: C.fundo, fontFamily: FONT, fontWeight: 900, fontSize: 38, transform: `scale(${pn}) rotate(${8 - pn * 4}deg)`, boxShadow: "0 12px 30px rgba(0,0,0,0.45)" }}>{nota}</div>
        )}
      </div>
    </div>
  );
};

/** Celular moderno em perspectiva (moldura metálica, ilha dinâmica, reflexo que varre) com conteúdo real. */
export const Celular: React.FC<{ w: number; children: React.ReactNode; rx?: number; ry?: number; rz?: number; brilho?: number; style?: React.CSSProperties }> = ({ w, children, rx = 0, ry = 0, rz = 0, brilho = 0, style }) => {
  const h = w * 2.06; const r = w * 0.15;
  return (
    <div style={{ width: w, height: h, transform: `perspective(2200px) rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg)`, transformStyle: "preserve-3d", ...style }}>
      <div style={{ position: "absolute", inset: 0, borderRadius: r, background: "linear-gradient(145deg, #F4F6FA 0%, #9AA3B5 35%, #E7EBF2 60%, #6E7689 100%)", boxShadow: `0 60px 120px rgba(0,0,0,0.6), 0 0 80px rgba(0,232,111,0.25)` }} />
      <div style={{ position: "absolute", inset: w * 0.028, borderRadius: r * 0.86, background: "#05070C", overflow: "hidden" }}>
        <div style={{ position: "absolute", inset: w * 0.018, borderRadius: r * 0.74, overflow: "hidden", background: "#FFFFFF" }}>
          {children}
          <div style={{ position: "absolute", left: "50%", top: w * 0.03, width: w * 0.3, height: w * 0.085, marginLeft: -w * 0.15, borderRadius: w, background: "#05070C" }} />
          <div style={{ position: "absolute", inset: 0, background: `linear-gradient(115deg, rgba(255,255,255,0) ${30 + brilho * 60}%, rgba(255,255,255,0.28) ${38 + brilho * 60}%, rgba(255,255,255,0) ${46 + brilho * 60}%)`, pointerEvents: "none" }} />
        </div>
      </div>
    </div>
  );
};

/** Tela real dentro do celular: imagem (largura total) deslocada por `y` (px da imagem original, 1080 de largura). */
export const Tela: React.FC<{ src: string; y?: number; escala?: number; origem?: string }> = ({ src, y = 0, escala = 1, origem = "50% 0%" }) => (
  <div style={{ position: "absolute", inset: 0, overflow: "hidden" }}>
    <Img src={staticFile(src)} style={{ position: "absolute", left: 0, top: 0, width: "100%", transform: `translateY(${-y}%) scale(${escala})`, transformOrigin: origem }} />
  </div>
);

/** Onda de toque (clique) na posição dada (frações da tela). */
export const Toque: React.FC<{ at: number; x: number; y: number }> = ({ at, x, y }) => {
  const frame = useCurrentFrame(); const d = frame - at; if (d < 0 || d > 16) return null;
  const p = d / 16;
  return <div style={{ position: "absolute", left: `${x * 100}%`, top: `${y * 100}%`, width: 160, height: 160, marginLeft: -80, marginTop: -80, borderRadius: 80, border: `6px solid ${C.neon}`, background: "rgba(0,232,111,0.25)", transform: `scale(${0.3 + p * 1.2})`, opacity: 1 - p }} />;
};

/** Clarão de transição (verde/branco) e varredura de luz. */
export const Clarao: React.FC<{ at: number; dur?: number; cor?: string; max?: number }> = ({ at, dur = 10, cor = "#E9FFF2", max = 0.85 }) => {
  const frame = useCurrentFrame(); const d = frame - at; if (d < 0 || d > dur) return null;
  return <AbsoluteFill style={{ background: cor, opacity: max * (1 - d / dur) ** 2, mixBlendMode: "screen" }} />;
};

/** Rastro de movimento (motion blur aproximado): repete o filho nas posições anteriores com opacidade baixa. */
export const Rastro: React.FC<{ n?: number; transformAt: (f: number) => string; ativo: boolean; children: React.ReactNode; style?: React.CSSProperties }> = ({ n = 4, transformAt, ativo, children, style }) => {
  const frame = useCurrentFrame();
  return (
    <>
      {ativo && Array.from({ length: n }, (_, i) => n - i).map((k) => (
        <div key={k} style={{ position: "absolute", ...style, transform: transformAt(frame - k * 0.45), opacity: 0.16 * (1 - k / (n + 1)), filter: "blur(4px)" }}>{children}</div>
      ))}
      <div style={{ position: "absolute", ...style, transform: transformAt(frame) }}>{children}</div>
    </>
  );
};
