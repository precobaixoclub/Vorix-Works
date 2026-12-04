// RECEITAS VERTICAIS DA VORIX (1080×1920, 30 fps) — componentes prontos sobre Onda (MIT), Shotcraft (Apache-2.0) e
// Remotion, já calibrados para o formato vertical: tamanho, área segura, fontes carregadas e tempos em SEGUNDOS
// relativos ao plano. A IA compõe o anúncio combinando estas receitas (e escreve à mão só o que não existir aqui).
//
// Tempo: <Shot start end> abre um plano; dentro dele, `at`/`dur` são segundos a partir do início do plano.
// Os planos se encadeiam por MOVIMENTO (enter/exit), com sobreposição curta — nunca dissolve longo nem quadro vazio.
import React, { createContext, useContext } from "react";
import { AbsoluteFill, Easing, Freeze, Img, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import { WordStagger } from "../onda/registry/components/word-stagger/WordStagger";
import { wordStaggerSchema } from "../onda/registry/components/word-stagger/schema";
import { BlurReveal } from "../onda/registry/components/blur-reveal/BlurReveal";
import { blurRevealSchema } from "../onda/registry/components/blur-reveal/schema";
import { Highlight } from "../onda/registry/components/highlight/Highlight";
import { highlightSchema } from "../onda/registry/components/highlight/schema";
import { Spotlight as OndaSpotlight } from "../onda/registry/components/spotlight/Spotlight";
import { spotlightSchema } from "../onda/registry/components/spotlight/schema";
import { FlashCut } from "../shotcraft/FlashCut";
import { DigitRoll } from "../shotcraft/DigitRoll";
import { Grain, Vignette } from "../shotcraft/Polish";
import { MATERIALS, BRAND } from "./materials";
import { BEATS } from "./timing";

export const W = 1080, H = 1920, FPS = 30;
/** Área livre de texto (medida pelo Quality Gate): 10% topo, 18% base, 5% laterais; coluna de botões à direita. */
export const SAFE = { top: 200, bottom: 1570, left: 60, right: 1020, buttonsX: 940, buttonsTop: 864, buttonsBottom: 1632 } as const;
export const EASE = {
  out: Easing.bezier(0.16, 1, 0.3, 1),
  inOut: Easing.bezier(0.65, 0, 0.35, 1),
  snap: Easing.bezier(0.2, 0.9, 0.1, 1),
  settle: Easing.bezier(0.34, 1.36, 0.64, 1),
};
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
export const sec = (s: number) => Math.round(s * FPS);

type Mat = { file: string; kind: string; width: number; height: number; label?: string; print?: { x: number; y: number; w: number; h: number }; of?: string };
const MATS = MATERIALS as unknown as readonly Mat[];
/** Material preparado pelo nome do arquivo (tamanho real, caixa da estampa quando houver). */
export const material = (file: string): Mat => MATS.find((m) => m.file === file) ?? { file, kind: "image", width: 1080, height: 1920 };
const brand = BRAND as unknown as { name?: string; palette?: Record<string, string>; font?: string; accent?: string; ink?: string; paper?: string };
const pal = Object.values(brand.palette ?? {});
/** Cores da marca: tinta (escura), papel (clara), destaque. */
export const COLORS = { ink: brand.ink ?? pal[0] ?? "#0A0A0A", paper: brand.paper ?? "#F5F2EB", accent: brand.accent ?? pal[1] ?? "#C9A227" };
export const FONT = brand.font ?? "Archivo";

// ------------------------------------------------------------------------------------------------ planos e tempo
type ShotState = { t: number; dur: number; inP: number; outP: number; start: number };
const ShotCtx = createContext<ShotState>({ t: 0, dur: 1, inP: 1, outP: 0, start: 0 });
/** Tempo do plano atual em segundos (0 = início do plano) e progresso das transições. */
export const useShot = () => useContext(ShotCtx);
/**
 * BATIDAS da trilha DENTRO do plano (segundos desde o início do plano), da análise musical gravada pelo sistema em
 * ../lib/vorix/timing (BEATS, tempo do vídeo). Sem trilha analisada, devolve uma grade regular de `fallback` s.
 */
export const useBeats = (fallback = 0.5) => {
  const { start, dur } = useShot();
  const inShot = (BEATS ?? []).map((b) => b - start).filter((b) => b >= -0.02 && b <= dur + 0.02);
  if (inShot.length >= 2) return inShot;
  return Array.from({ length: Math.max(2, Math.floor(dur / fallback) + 1) }, (_, i) => i * fallback);
};
/** Pulso 0→1→0 logo depois de cada batida (acento visual curto, ~0,18 s). */
export const beatPulse = (t: number, beats: readonly number[], width = 0.18) => {
  let v = 0;
  for (const b of beats) { const d = t - b; if (d >= 0 && d < width) v = Math.max(v, 1 - d / width); }
  return v;
};
/** Progresso 0→1 de uma animação que começa em `at` s do plano e dura `dur` s (com curva). */
export const useProgress = (at: number, dur: number, ease: (t: number) => number = EASE.out) => {
  const { t } = useShot();
  return ease(clamp01((t - at) / Math.max(0.01, dur)));
};

/** "hold" (só saída): o plano fica parado por baixo da máscara/corte seguinte — nunca abre um buraco escuro. */
export type Transition = "hold" | "cut" | "push-up" | "push-left" | "mask-up" | "mask-left" | "zoom-through" | "flash" | "slide-over";
/**
 * PLANO. `start`/`end` em segundos do vídeo (use SCENE_TIMES de ../lib/vorix/timing). A entrada por MOVIMENTO
 * começa `overlap` quadros ANTES do plano, deslizando por cima do fim do anterior, e termina `overlap` quadros depois;
 * a saída que não é corte estende o plano `overlap` quadros além do fim, por baixo do seguinte.
 * 04/12/2026 (CMKV): a entrada começava no 1º quadro do plano com o conteúdo inteiro fora da tela — se o anterior
 * saía em corte, aquele quadro ficava VAZIO (queda de 84% no controle técnico). Agora sempre há conteúdo na virada.
 */
export const Shot: React.FC<{ start: number; end: number; enter?: Transition; exit?: Transition; overlap?: number; bg?: string; children: React.ReactNode }> = ({ start, end, enter = "cut", exit = "cut", overlap = 8, bg, children }) => {
  const at = sec(start);
  const lead = shotLead(enter, at, overlap);
  const body = Math.max(1, sec(end) - at);
  const dur = lead + body + (exit !== "cut" ? overlap : 0);
  return (
    <Sequence from={at - lead} durationInFrames={dur} layout="none">
      <ShotBody enter={enter} exit={exit} overlap={overlap} lead={lead} body={body} bg={bg} start={start}>{children}</ShotBody>
    </Sequence>
  );
};
/** Quadros de entrada ANTES do início do plano: só entradas por movimento e só quando há um plano anterior. */
export const shotLead = (enter: Transition, startFrame: number, overlap: number) => (enter === "cut" || enter === "flash" || enter === "hold" || startFrame <= 0 ? 0 : Math.min(overlap, startFrame));
const ShotBody: React.FC<{ enter: Transition; exit: Transition; overlap: number; lead: number; body: number; bg?: string; start: number; children: React.ReactNode }> = ({ enter, exit, overlap, lead, body, bg, start, children }) => {
  const raw = useCurrentFrame();
  const f = raw - lead; // quadro desde o INÍCIO do plano (negativo durante a entrada antecipada)
  const inP = enter === "cut" ? 1 : EASE.out(clamp01(raw / Math.max(1, lead + overlap)));
  const outP = exit === "cut" ? 0 : EASE.inOut(clamp01((f - body) / overlap));
  const style: React.CSSProperties = {};
  const t: string[] = [];
  if (enter === "push-up") t.push(`translateY(${(1 - inP) * 100}%)`);
  if (enter === "push-left" || enter === "slide-over") t.push(`translateX(${(1 - inP) * 100}%)`);
  if (enter === "zoom-through") { t.push(`scale(${1.35 - 0.35 * inP})`); style.opacity = clamp01(inP * 2.5); style.filter = `blur(${(1 - inP) * 14}px)`; }
  if (enter === "mask-up") style.clipPath = `inset(${(1 - inP) * 100}% 0 0 0)`;
  if (enter === "mask-left") style.clipPath = `inset(0 0 0 ${(1 - inP) * 100}%)`;
  if (exit === "push-up") t.push(`translateY(${-outP * 32}%) scale(${1 - 0.06 * outP})`);
  if (exit === "push-left") t.push(`translateX(${-outP * 32}%)`);
  if (exit === "zoom-through") { t.push(`scale(${1 + 1.4 * outP})`); style.opacity = 1 - clamp01(outP * 1.6); }
  if (t.length) style.transform = t.join(" ");
  return (
    <ShotCtx.Provider value={{ t: Math.max(0, f) / FPS, dur: body / FPS, inP, outP, start }}>
      <AbsoluteFill style={{ backgroundColor: bg, overflow: "hidden", ...style }}>
        {lead > 0 ? (
          // Durante a entrada antecipada o conteúdo fica no 1º quadro do plano (componentes que leem useCurrentFrame
          // continuam contando do início do plano, como antes).
          <Freeze frame={lead} active={raw < lead}><Sequence from={lead} layout="none">{children}</Sequence></Freeze>
        ) : children}
        {enter === "flash" ? <FlashCut duration={10} /> : null}
      </AbsoluteFill>
    </ShotCtx.Provider>
  );
};

// ------------------------------------------------------------------------------------------------ câmera e imagem
/** Chave de câmera: no segundo `t` do plano, o ponto (x, y) da IMAGEM (frações 0–1) fica no centro da área, com `zoom` (1 = cobre a área). */
export type CamKey = { t: number; x: number; y: number; zoom: number; rot?: number };
/** Onde a câmera põe a imagem no instante `t` (mesma conta do CameraMove): serve para saber onde a estampa está na tela. */
export function cameraBox(src: string, keys: CamKey[], t: number, a: { left: number; top: number; width: number; height: number }, ease: (t: number) => number = EASE.inOut) {
  const m = material(src);
  const ks = [...keys].sort((p, q) => p.t - q.t);
  let k0 = ks[0]!, k1 = ks[ks.length - 1]!;
  for (let i = 0; i < ks.length - 1; i += 1) if (t >= ks[i]!.t && t <= ks[i + 1]!.t) { k0 = ks[i]!; k1 = ks[i + 1]!; break; }
  const p = k1.t > k0.t ? ease(clamp01((t - k0.t) / (k1.t - k0.t))) : t >= k1.t ? 1 : 0;
  const lerp = (u: number, v: number) => u + (v - u) * p;
  const cover = Math.max(a.width / m.width, a.height / m.height);
  const s = cover * Math.max(1, lerp(k0.zoom, k1.zoom));
  const iw = m.width * s, ih = m.height * s;
  const tx = Math.min(0, Math.max(a.width - iw, a.width / 2 - lerp(k0.x, k1.x) * iw));
  const ty = Math.min(0, Math.max(a.height - ih, a.height / 2 - lerp(k0.y, k1.y) * ih));
  return { tx, ty, iw, ih, k0, k1, p };
}
/**
 * CÂMERA sobre uma foto/captura real (substitui o PageCam, que é horizontal): enquadra a área (padrão: tela toda)
 * e percorre as chaves com curva suave, sem nunca mostrar borda vazia. Use para: do todo ao detalhe, percorrer a
 * interface até a área da ação, push-in de impacto (crash zoom), paralaxe (duas câmeras em velocidades diferentes).
 */
export const CameraMove: React.FC<{ src: string; keys: CamKey[]; area?: { left: number; top: number; width: number; height: number }; radius?: number; shadow?: boolean; ease?: (t: number) => number; children?: React.ReactNode }> = ({ src, keys, area, radius = 0, shadow = false, ease = EASE.inOut, children }) => {
  const { t } = useShot();
  const a = area ?? { left: 0, top: 0, width: W, height: H };
  const { tx, ty, iw, ih, k0, k1, p } = cameraBox(src, keys, t, a, ease);
  const lerp = (u: number, v: number) => u + (v - u) * p;
  return (
    <div style={{ position: "absolute", left: a.left, top: a.top, width: a.width, height: a.height, overflow: "hidden", borderRadius: radius, boxShadow: shadow ? "0 30px 80px rgba(0,0,0,.45)" : undefined }}>
      <div style={{ position: "absolute", left: tx, top: ty, width: iw, height: ih, transform: k0.rot || k1.rot ? `rotate(${lerp(k0.rot ?? 0, k1.rot ?? 0)}deg)` : undefined }}>
        <Img src={staticFile(src)} style={{ width: "100%", height: "100%", display: "block" }} />
        {children}
      </div>
    </div>
  );
};

/** DO TODO AO DETALHE: foto inteira e, a partir de `at`, a câmera vai até a ESTAMPA (caixa medida no preparo). */
export const DetailZoom: React.FC<{ src: string; at?: number; dur?: number; fill?: number; area?: { left: number; top: number; width: number; height: number }; radius?: number }> = ({ src, at = 0.3, dur = 1.2, fill = 0.82, area, radius }) => {
  const m = material(src);
  const a = area ?? { left: 0, top: 0, width: W, height: H };
  const pr = m.print ?? { x: 0.32, y: 0.28, w: 0.36, h: 0.22 };
  const cover = Math.max(a.width / m.width, a.height / m.height);
  const zoom = Math.max(1, (fill * a.width) / (pr.w * m.width * cover));
  return <CameraMove src={src} area={a} radius={radius} keys={[{ t: 0, x: 0.5, y: 0.5, zoom: 1 }, { t: at, x: 0.5, y: 0.5, zoom: 1 }, { t: at + dur, x: pr.x + pr.w / 2, y: pr.y + pr.h / 2, zoom }]} />;
};

/** ESTAMPA RECORTADA (PNG transparente do preparo) desenhada por máscara + pouso, com brilho suave da marca atrás. */
export const PrintReveal: React.FC<{ src: string; at?: number; dur?: number; width?: number; top?: number; direction?: "left" | "up"; glow?: string }> = ({ src, at = 0, dur = 0.9, width = 860, top = 560, direction = "left", glow = COLORS.accent }) => {
  const p = useProgress(at, dur, EASE.out);
  const m = material(src);
  const h = (width * m.height) / m.width;
  const clip = direction === "left" ? `inset(0 ${(1 - p) * 100}% 0 0)` : `inset(${(1 - p) * 100}% 0 0 0)`;
  return (
    <div style={{ position: "absolute", left: (W - width) / 2, top, width, height: h }}>
      <div style={{ position: "absolute", inset: "-25%", background: `radial-gradient(closest-side, ${glow}55, transparent)`, opacity: p }} />
      <Img src={staticFile(src)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", clipPath: clip, transform: `scale(${1.06 - 0.06 * p})` }} />
    </div>
  );
};

/**
 * COMPARAÇÃO lado a lado (quiz, A/B, antes/depois, variações): dois painéis que ENTRAM em sequência pelos lados,
 * com rótulo grande; `focus` (0/1) amplia um deles a partir de `focusAt`; `zoomTo: "print"` aproxima a estampa.
 */
export const Compare: React.FC<{ a: { src: string; label?: string }; b: { src: string; label?: string }; at?: number; top?: number; height?: number; focus?: 0 | 1; focusAt?: number; zoomTo?: "print" | "none"; labelColor?: string }> = ({ a, b, at = 0, top = 360, height = 1100, focus, focusAt = 1.4, zoomTo = "none", labelColor = COLORS.accent }) => {
  const { t } = useShot();
  const gap = 24, w = (W - 2 * 60 - gap) / 2;
  const panel = (item: { src: string; label?: string }, i: 0 | 1) => {
    const p = EASE.out(clamp01((t - at - i * 0.18) / 0.55));
    const f = focus === undefined ? 0 : EASE.inOut(clamp01((t - focusAt) / 0.6));
    const mine = focus === i;
    const width = focus === undefined ? w : mine ? w + (W - 120 - w) * f : w * (1 - f);
    const left = 60 + (i === 0 ? 0 : focus === 0 ? W - 120 - (w * (1 - f)) + gap * (1 - f) : w + gap - (focus === 1 ? (w + gap) * f : 0));
    const m = material(item.src), pr = m.print;
    // Painel estreito com foto vertical: enquadra pela ESTAMPA (o produto), nunca pelo centro da foto (cabelo/ombro).
    const fx = pr ? pr.x + pr.w / 2 : 0.5, fy = pr ? pr.y + pr.h / 2 + 0.06 : 0.45;
    const zoomKeys: CamKey[] = zoomTo === "print" && pr ? [{ t: 0, x: fx, y: fy, zoom: 1 }, { t: focusAt, x: fx, y: fy, zoom: 1 }, { t: focusAt + 1, x: pr.x + pr.w / 2, y: pr.y + pr.h / 2, zoom: 2.2 }] : [{ t: 0, x: fx, y: fy, zoom: 1 }, { t: 3, x: fx, y: fy, zoom: 1.06 }];
    return (
      <div key={i} style={{ position: "absolute", left, top, width: Math.max(1, width), height, opacity: p * (focus !== undefined && !mine ? 1 - f : 1), transform: `translateX(${(1 - p) * (i === 0 ? -120 : 120)}px)` }}>
        <CameraMove src={item.src} keys={zoomKeys} area={{ left: 0, top: 0, width: Math.max(1, width), height }} />
        {item.label ? <div style={{ position: "absolute", left: 24, bottom: 24, fontFamily: FONT, fontWeight: 900, fontSize: 120, lineHeight: 1, color: labelColor, textShadow: "0 6px 30px rgba(0,0,0,.55)" }}>{item.label}</div> : null}
      </div>
    );
  };
  return <>{panel(a, 0)}{panel(b, 1)}</>;
};

// ------------------------------------------------------------------------------------------------ tipografia
export type TitleMode = "stagger" | "mask" | "blur" | "highlight" | "lead-zoom";
/**
 * TÍTULO CINÉTICO (Onda): `stagger` palavra a palavra, `mask` (sobe por máscara), `blur` (foco), `highlight`
 * (barra de destaque após o texto), `lead-zoom` (1ª palavra entra grande e a frase se monta). Já posicionado na
 * área segura; `at` em segundos do plano.
 */
export const Title: React.FC<{ text: string; mode?: TitleMode; at?: number; size?: number; color?: string; accent?: string; top?: number; left?: number; width?: number; align?: "left" | "center"; weight?: number; upper?: boolean; font?: string; shadow?: boolean }> = ({ text, mode = "stagger", at = 0, size = 96, color = "#FFFFFF", accent = COLORS.accent, top = 260, left = SAFE.left, width = SAFE.buttonsX - SAFE.left, align = "left", weight = 800, upper = false, font = FONT, shadow = true }) => {
  const delay = sec(at);
  // Altura de linha com folga (acentos, cedilha, descendentes nunca cortados) e posição presa à área segura.
  const lines = text.split(/\n/).map((l) => l.trim()).filter(Boolean);
  const lh = 1.14;
  const y = Math.max(SAFE.top, Math.min(top, SAFE.bottom - lines.length * size * lh));
  const common = { fontFamily: `"${font}", sans-serif`, fontWeight: weight, color, lineHeight: lh, textShadow: shadow ? "0 4px 28px rgba(0,0,0,.45)" : undefined, ...(upper ? { textTransform: "uppercase" as const } : {}) };
  let node: React.ReactNode;
  if (mode === "mask") node = <MaskLines lines={lines} at={at} size={size} style={common} align={align} />;
  else if (mode === "blur") node = lines.map((l, i) => <BlurReveal key={i} {...blurRevealSchema.parse({ text: l, delay: delay + i * 4, fontSize: size, align, ...common })} />);
  else if (mode === "highlight") node = lines.map((l, i) => <Highlight key={i} {...highlightSchema.parse({ text: l, delay: delay + i * 5, fontSize: size, accentColor: accent, ...common })} />);
  else if (mode === "lead-zoom") node = <LeadZoom text={lines.join(" ")} at={at} size={size} color={color} accent={accent} font={font} weight={weight} />;
  else node = lines.map((l, i) => <WordStagger key={i} {...wordStaggerSchema.parse({ text: l, delay: delay + i * 6, fontSize: size, justify: align === "center" ? "center" : "flex-start", stagger: 3, ...common })} />);
  return <div style={{ position: "absolute", top: y, left: Math.max(SAFE.left, left), width: Math.min(width, SAFE.buttonsX - Math.max(SAFE.left, left)), textAlign: align }}>{node}</div>;
};
/** Máscara POR LINHA (sobe por dentro de uma janela com folga): a linha termina 100% visível, acentos inclusos. */
const MaskLines: React.FC<{ lines: string[]; at: number; size: number; style: React.CSSProperties; align: "left" | "center" }> = ({ lines, at, size, style, align }) => {
  const { t } = useShot();
  return (
    <div style={{ ...style, fontSize: size }}>
      {lines.map((l, i) => {
        const p = EASE.out(clamp01((t - at - i * 0.12) / 0.5));
        return (
          <div key={i} style={{ overflow: "hidden", padding: "0.32em 0.08em", margin: "-0.32em -0.08em", textAlign: align }}>
            <div style={{ transform: `translateY(${(1 - p) * 165}%)`, opacity: p > 0 ? 1 : 0 }}>{l}</div>
          </div>
        );
      })}
    </div>
  );
};
const LeadZoom: React.FC<{ text: string; at: number; size: number; color: string; accent: string; font: string; weight: number }> = ({ text, at, size, color, accent, font, weight }) => {
  const lead = useProgress(at, 0.5, EASE.settle);
  const rest = useProgress(at + 0.35, 0.45, EASE.out);
  const [first, ...others] = text.split(/\s+/);
  return (
    <div style={{ fontFamily: `"${font}", sans-serif`, fontWeight: weight, fontSize: size, lineHeight: 1.02, color }}>
      <span style={{ display: "inline-block", color: accent, transform: `scale(${2.2 - 1.2 * lead})`, transformOrigin: "left bottom", opacity: clamp01(lead * 3) }}>{first}</span>
      {others.length ? <span style={{ display: "inline-block", marginLeft: "0.25em", opacity: rest, transform: `translateY(${(1 - rest) * 40}px)` }}>{others.join(" ")}</span> : null}
    </div>
  );
};

/** TEXTO COMO JANELA: a foto/captura aparece DENTRO das letras (abertura de marca/promessa). */
export const TextWindow: React.FC<{ text: string; src: string; at?: number; size?: number; top?: number; font?: string }> = ({ text, src, at = 0, size = 240, top = 620, font = FONT }) => {
  const p = useProgress(at, 1.2, EASE.out);
  return (
    <div style={{ position: "absolute", left: 0, top, width: W, textAlign: "center", fontFamily: `"${font}", sans-serif`, fontWeight: 900, fontSize: size, lineHeight: 0.95,
      backgroundImage: `url(${staticFile(src)})`, backgroundSize: `${110 + 30 * (1 - p)}%`, backgroundPosition: "center", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent", transform: `scale(${1.08 - 0.08 * p})` }}>{text}</div>
  );
};

/** NÚMERO que rola até o valor REAL (odômetro Shotcraft) — só números que estão nos fatos. */
export const NumberRoll: React.FC<{ value: string; at?: number; size?: number; color?: string; top?: number; left?: number }> = ({ value, at = 0, size = 220, color = COLORS.accent, top = 700, left = SAFE.left }) => (
  <div style={{ position: "absolute", top, left, fontFamily: '"Space Grotesk", monospace', fontWeight: 800 }}>
    <DigitRoll value={value} delay={sec(at)} fontSize={size} color={color} />
  </div>
);

// ------------------------------------------------------------------------------------------------ foco, interface, marca
/** HOLOFOTE (Onda) num ponto da tela (frações) — dirige o olhar para o detalhe citado. */
export const Spot: React.FC<{ x: number; y: number; at?: number; radius?: number; color?: string }> = ({ x, y, at = 0, radius = 34, color = "#FFFFFF" }) => (
  <AbsoluteFill style={{ mixBlendMode: "soft-light", pointerEvents: "none" }}><OndaSpotlight {...spotlightSchema.parse({ x, y, radius, delay: sec(at), color })} /></AbsoluteFill>
);

/** CURSOR + TOQUE (demonstração de software): o cursor viaja até (x, y) em px e "clica" com onda. */
export const CursorTap: React.FC<{ from?: { x: number; y: number }; to: { x: number; y: number }; at?: number; travel?: number }> = ({ from = { x: 760, y: 1500 }, to, at = 0, travel = 0.7 }) => {
  const { t } = useShot();
  const m = EASE.inOut(clamp01((t - at) / travel));
  const click = clamp01((t - at - travel) / 0.45);
  const x = from.x + (to.x - from.x) * m, y = from.y + (to.y - from.y) * m;
  return (
    <>
      {click > 0 ? <div style={{ position: "absolute", left: to.x - 70 * click, top: to.y - 70 * click, width: 140 * click, height: 140 * click, borderRadius: "50%", border: `6px solid ${COLORS.accent}`, opacity: 1 - click }} /> : null}
      <svg style={{ position: "absolute", left: x, top: y, width: 64, height: 64, transform: `scale(${click > 0 && click < 0.3 ? 0.88 : 1})`, filter: "drop-shadow(0 6px 10px rgba(0,0,0,.4))" }} viewBox="0 0 24 24"><path d="M3 2l7 19 2.5-7.5L20 11z" fill="#fff" stroke="#111" strokeWidth="1.4" /></svg>
    </>
  );
};

/** DESTAQUE de região (anel que se desenha) sobre uma interface/foto: box em px da tela. */
export const FocusRing: React.FC<{ box: { x: number; y: number; w: number; h: number }; at?: number; color?: string }> = ({ box, at = 0, color = COLORS.accent }) => {
  const p = useProgress(at, 0.5, EASE.out);
  return <div style={{ position: "absolute", left: box.x - 10, top: box.y - 10, width: box.w + 20, height: box.h + 20, border: `6px solid ${color}`, borderRadius: 14, opacity: p, transform: `scale(${1.15 - 0.15 * p})`, boxShadow: `0 0 40px ${color}88` }} />;
};

/**
 * ASSINATURA: logo oficial (sem alteração) encaixando com freio + chamada palavra a palavra + filete de destaque.
 * Logo só para fundo CLARO: use `plate` (placa clara) sobre fundo escuro.
 */
export const LogoLockup: React.FC<{ logo: string; cta?: string; at?: number; position?: "center" | "upper" | "lower"; top?: number; logoWidth?: number; plate?: boolean; ctaColor?: string; size?: number }> = ({ logo, cta, at = 0, position = "center", top, logoWidth: lw = 520, plate = true, ctaColor = "#FFFFFF", size = 72 }) => {
  const p = useProgress(at, 0.6, EASE.settle);
  const line = useProgress(at + 0.35, 0.5, EASE.out);
  const m = material(logo);
  // Assinatura é grande e legível (≥ 360 px) e SEMPRE na área segura, com espaço para a chamada abaixo.
  const logoWidth = Math.max(360, Math.min(780, lw));
  const lh = (logoWidth * m.height) / m.width;
  const block = lh + (cta ? 110 + size * 2.4 : 90);
  const wanted = top ?? (position === "upper" ? SAFE.top + 140 : position === "lower" ? SAFE.bottom - block : (H - block) / 2);
  top = Math.max(SAFE.top + 40, Math.min(wanted, SAFE.bottom - block));
  return (
    <>
      <div style={{ position: "absolute", left: (W - logoWidth) / 2 - (plate ? 40 : 0), top: top - (plate ? 30 : 0), padding: plate ? "30px 40px" : 0, background: plate ? COLORS.paper : undefined, transform: `scale(${0.85 + 0.15 * p})`, opacity: clamp01(p * 2) }}>
        <Img src={staticFile(logo)} style={{ width: logoWidth, height: lh, display: "block" }} />
      </div>
      <div style={{ position: "absolute", left: (W - 420) / 2, top: top + lh + 70, width: 420 * line, height: 3, background: COLORS.accent }} />
      {cta ? <Title text={cta} at={at + 0.45} size={size} color={ctaColor} top={top + lh + 110} left={SAFE.left} width={SAFE.buttonsX - SAFE.left} align="center" weight={700} /> : null}
    </>
  );
};

/** FUNDO da marca: cor + luz suave do destaque + grão e vinheta (Shotcraft) — profundidade sem degradê chamativo. */
export const Backdrop: React.FC<{ color?: string; glow?: string; glowAt?: { x: number; y: number }; grain?: boolean }> = ({ color = COLORS.ink, glow = COLORS.accent, glowAt = { x: 0.5, y: 0.42 }, grain = true }) => (
  <AbsoluteFill style={{ backgroundColor: color }}>
    <AbsoluteFill style={{ background: `radial-gradient(60% 40% at ${glowAt.x * 100}% ${glowAt.y * 100}%, ${glow}33, transparent 70%)` }} />
    {grain ? <><Grain /><Vignette /></> : null}
  </AbsoluteFill>
);

export { FlashCut, DigitRoll };
