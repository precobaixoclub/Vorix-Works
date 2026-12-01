// CAMADAS — peça e arte como camadas reais e alinhadas (base sem arte + artes que encaixam pixel a pixel, do preparo). É o
// que fotos achatadas não permitem: a arte nasce fora da peça, viaja, pousa no lugar exato, é trocada ou redesenhada sem a
// peça se mexer. Genérico: serve a qualquer produto com base e camadas (camiseta, caneca, embalagem, tela).
import React from "react";
import { AbsoluteFill, Easing, Img, staticFile } from "remotion";
import { COLORS, H, W, EASE, material, useShot, cameraBox, type CamKey } from "../recipes";
import { p01 } from "../layout";

const IO = Easing.inOut(Easing.cubic);
export type Layer = { src: string; box: { left: number; top: number; width: number; height: number } };
const bez = (a: number, b: number, c: number, u: number) => (1 - u) * (1 - u) * a + 2 * (1 - u) * u * b + u * u * c;

/**
 * Arte que aparece como TRAÇO sendo feito: revelada por uma frente irregular que atravessa o desenho (nunca simula mão ou
 * lápis). `p` 0→1.
 */
export const DrawOn: React.FC<{ src: string; p: number; color?: string; style?: React.CSSProperties; seed?: number }> = ({ src, p, color, style, seed = 1 }) => {
  const n = 14, pts: string[] = ["0% 0%"];
  for (let i = 0; i <= n; i += 1) { const y = (i / n) * 100, j = Math.sin(i * 2.7 + seed) * 5 + Math.sin(i * 1.3 + seed * 2) * 4; pts.push(`${Math.max(0, Math.min(100, p * 116 - 8 + j * (p < 1 ? 1 : 0) + (p >= 1 ? 100 : 0)))}% ${y}%`); }
  pts.push("0% 100%");
  const clipPath = `polygon(${pts.join(",")})`;
  // `color`: a forma da arte (canal alfa) pintada de uma cor — traço escuro no papel claro e branco na peça escura.
  return color
    ? <div style={{ ...style, clipPath, backgroundColor: color, WebkitMaskImage: `url(${staticFile(src)})`, WebkitMaskSize: "100% 100%" }} />
    : <div style={{ ...style, clipPath }}><Img src={staticFile(src)} style={{ width: "100%", height: "100%", display: "block" }} /></div>;
};

/** Onde uma camada está na tela com a câmera da base (mesma conta do CameraMove). */
export function layerOnScreen(base: string, keys: CamKey[], t: number, l: Layer, ease?: (t: number) => number) {
  const m = material(base), c = cameraBox(base, keys, t, { left: 0, top: 0, width: W, height: H }, ease), k = c.iw / m.width;
  return { x: c.tx + l.box.left * k, y: c.ty + l.box.top * k, w: l.box.width * k, h: l.box.height * k, k };
}

/** PEÇA com uma arte (ou nenhuma) sob uma câmera. `art` troca em corte seco; `pulse` = leve assentamento na troca. */
export const PecaCamadas: React.FC<{ base: string; keys: CamKey[]; art?: Layer; ease?: (t: number) => number; children?: React.ReactNode; artOpacity?: number; artScale?: number }> = ({ base, keys, art, ease = EASE.inOut, children, artOpacity = 1, artScale = 1 }) => {
  const { t } = useShot();
  const c = cameraBox(base, keys, t, { left: 0, top: 0, width: W, height: H }, ease);
  const r = art ? layerOnScreen(base, keys, t, art, ease) : null;
  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      <Img src={staticFile(base)} style={{ position: "absolute", left: c.tx, top: c.ty, width: c.iw, height: c.ih, maxWidth: "none" }} />
      {art && r ? <Img src={staticFile(art.src)} style={{ position: "absolute", left: r.x, top: r.y, width: r.w, height: r.h, maxWidth: "none", opacity: artOpacity, transform: `scale(${artScale})` }} /> : null}
      {children}
    </AbsoluteFill>
  );
};

/**
 * DO PAPEL À PEÇA — a arte vive sozinha no papel (traço escuro), e um único movimento contínuo a leva até o lugar exato na
 * peça: ela encolhe numa curva, o papel se abre a partir dela e a peça aparece em volta. Um plano só, sem corte.
 */
export const ArteVirandoPeca: React.FC<{ base: string; art: Layer; keys: CamKey[]; drawAt?: number; drawDur?: number; goAt: number; goDur?: number; paperBox?: { x: number; y: number; w: number }; ink?: string }> = ({ base, art, keys, drawAt = 0, drawDur = 0.9, goAt, goDur = 0.85, paperBox = { x: 120, y: 640, w: 840 }, ink = COLORS.ink }) => {
  const { t } = useShot();
  const g = p01(t, goAt, goDur, IO);
  const end = layerOnScreen(base, keys, Math.max(t, goAt), art);
  const ar = art.box.height / art.box.width, from = { x: paperBox.x, y: paperBox.y, w: paperBox.w, h: paperBox.w * ar };
  const w = from.w + (end.w - from.w) * g, cx = bez(from.x + from.w / 2, W * 0.62, end.x + end.w / 2, g), cy = bez(from.y + from.h / 2, from.y - 120, end.y + end.h / 2, g);
  const rot = Math.sin(g * Math.PI) * -5;
  // O papel abre em círculo a partir da arte (a peça nasce em volta dela, nunca de um quadro vazio).
  const open = p01(t, goAt + goDur * 0.22, goDur * 0.78, IO), R = open * 1500;
  const box: React.CSSProperties = { position: "absolute", left: cx - w / 2, top: cy - (w * ar) / 2, width: w, height: w * ar, transform: `rotate(${rot}deg)` };
  const draw = p01(t, drawAt, drawDur, EASE.inOut);
  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.paper, overflow: "hidden" }}>
      {open < 1 ? <DrawOn src={art.src} p={draw} color={ink} style={box} /> : null}
      {/* Recorte exato: dentro do círculo, a peça e a arte como é; fora, o traço no papel. Sem fusão, o traço nunca some. */}
      {open > 0 ? <AbsoluteFill style={{ clipPath: open < 1 ? `circle(${R}px at ${cx}px ${cy}px)` : undefined }}><PecaCamadas base={base} keys={keys} /><Img src={staticFile(art.src)} style={box} /></AbsoluteFill> : null}
    </AbsoluteFill>
  );
};

/** Filtro que devolve borda nítida a um traço ampliado (limiariza o canal alfa já na escala final). */
const Crisp: React.FC<{ id: string; k: number }> = ({ id, k }) => (
  <svg width={0} height={0} style={{ position: "absolute" }}><filter id={id} colorInterpolationFilters="sRGB"><feComponentTransfer><feFuncA type="linear" slope={1 + k * 1.6} intercept={-k * 0.55} /></feComponentTransfer></filter></svg>
);

/**
 * ARTES EM RITMO — a MESMA peça, imóvel, e as artes trocando em registro exato nos instantes dados (batidas): a montagem é
 * o argumento. Pode abrir num macro que desenha o traço e recua num golpe, e terminar com a peça vazia (`emptyAt`): a
 * ausência é o momento forte. Luz macia percorre o tecido o tempo todo. Genérico para qualquer base + camadas.
 */
export const ArtesEmRitmo: React.FC<{ base: string; arts: Layer[]; cuts: number[]; keys: CamKey[]; emptyAt?: number; drawFirst?: { at: number; dur: number }; ease?: (t: number) => number; light?: { x: number; y: number } }> = ({ base, arts, cuts, keys, emptyAt = Infinity, drawFirst, ease = IO, light = { x: 0.5, y: 0.42 } }) => {
  const { t } = useShot();
  const i = Math.max(0, cuts.filter((c) => c <= t + 1e-6).length - 1), art = t >= emptyAt ? undefined : arts[Math.min(i, arts.length - 1)];
  const since = t - (cuts[i] ?? 0), c = cameraBox(base, keys, t, { left: 0, top: 0, width: W, height: H }, ease);
  const z = c.iw / Math.max(W, (H * material(base).width) / material(base).height);
  const land = i > 0 ? 1 + 0.035 * (1 - p01(since, 0, 0.16)) : 1;
  const r = art ? layerOnScreen(base, keys, t, art, ease) : null;
  const draw = i === 0 && drawFirst ? p01(t, drawFirst.at, drawFirst.dur, EASE.inOut) : 1;
  const breath = p01(t, emptyAt, 1.6, IO);
  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.ink, overflow: "hidden" }}>
      <Crisp id="nitido" k={Math.max(0, Math.min(3, z - 1.4))} />
      <Img src={staticFile(base)} style={{ position: "absolute", left: c.tx, top: c.ty, width: c.iw, height: c.ih, maxWidth: "none" }} />
      <AbsoluteFill style={{ mixBlendMode: "soft-light", background: `radial-gradient(60% 34% at ${(light.x + Math.sin(t * 0.9) * 0.16) * 100}% ${light.y * 100}%, rgba(255,246,232,${0.3 + 0.16 * breath}), transparent 72%)` }} />
      {art && r ? <DrawOn src={art.src} p={draw} style={{ position: "absolute", left: r.x, top: r.y, width: r.w, height: r.h, transform: `scale(${land})`, filter: z > 1.6 ? "url(#nitido)" : undefined }} /> : null}
      {Number.isFinite(emptyAt) && t >= emptyAt ? <AbsoluteFill style={{ backgroundColor: `rgba(255,246,228,${0.1 * (1 - p01(t, emptyAt, 0.22))})` }} /> : null}
    </AbsoluteFill>
  );
};
