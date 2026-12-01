// TIPOGRAFIA E LAYOUT COMPARTILHADOS — uma fonte única para todas as famílias. Um defeito corrigido aqui não reaparece em
// outra família (a máscara estreita corrigida em "moda" tinha voltado em "campanha"). Nenhuma família escreve a própria
// máscara de texto: um teste de código impede.
//  - MaskLine: máscara com folga real para acento/cedilha/descendente em QUALQUER fonte do kit;
//  - fitLines/textWidth: quebra equilibrada e corpo pela largura MEDIDA na fonte carregada (a raiz só renderiza depois);
//  - printOnScreen/placeBlock: onde a estampa está na tela durante o plano inteiro e onde o texto cabe SEM cobri-la;
//  - KineticLines, Eyebrow, CtaBand, BrandMark: peças prontas, com entrada curta e legíveis.
import React from "react";
import { Img, staticFile } from "remotion";
import { COLORS, FONT, SAFE, W, H, EASE, material, useShot, beatPulse, cameraBox, type CamKey } from "./recipes";

export type Rect = { x: number; y: number; w: number; h: number };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const p01 = (t: number, a: number, d: number, e: (x: number) => number = EASE.out) => e(clamp((t - a) / Math.max(0.01, d), 0, 1));
/** Folga da máscara: a área de conteúdo das fontes do kit chega a 1,40 em; com lineHeight 1,08 sobram 0,16 em por lado. */
export const MASK_PAD = 0.32;
export const LINE = 1.08;
/** Menor corpo de texto que a biblioteca usa (o controle reprova < 28 e alerta < 36). */
export const MIN_TEXT = 40;

let ctx: CanvasRenderingContext2D | null = null;
/** Largura do texto na fonte real (px). `em` = espaçamento entre letras. */
export function textWidth(text: string, size: number, weight = 800, em = -0.02): number {
  if (!ctx) ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return text.length * size * 0.66;
  ctx.font = `${weight} 100px "${FONT}"`;
  return (ctx.measureText(text).width / 100 + text.length * em) * size;
}
/** Todas as quebras em 1..max linhas (respeita \n explícito); devolve a que permite o MAIOR corpo. */
export function fitLines(text: string, o: { width: number; max: number; min?: number; lines?: number; height?: number; weight?: number; em?: number }): { lines: string[]; size: number } {
  const min = o.min ?? MIN_TEXT, maxLines = o.lines ?? 2;
  const words = text.replace(/[ \t]+/g, " ").trim().split(" ").filter(Boolean);
  const options: string[][] = text.includes("\n") ? [text.split(/\n/).map((l) => l.trim()).filter(Boolean)] : [];
  const cut = (from: number, left: number, acc: string[]) => {
    if (left === 1) { options.push([...acc, words.slice(from).join(" ")]); return; }
    for (let i = from + 1; i <= words.length - (left - 1); i += 1) cut(i, left - 1, [...acc, words.slice(from, i).join(" ")]);
  };
  if (!options.length) for (let n = 1; n <= Math.min(maxLines, words.length); n += 1) cut(0, n, []);
  let best = { lines: options[0] ?? [text], size: 0 };
  for (const lines of options) {
    const byWidth = o.width / Math.max(1e-6, ...lines.map((l) => textWidth(l, 1, o.weight, o.em)));
    const byHeight = o.height ? o.height / (lines.length * LINE) : Infinity;
    const size = Math.min(o.max, byWidth, byHeight);
    if (size > best.size + 0.5) best = { lines, size };
  }
  return { lines: best.lines, size: Math.floor(Math.max(min, best.size)) };
}

/** Linha que sobe por máscara. `p` 0→1. A folga não altera o layout (margem negativa). */
export const MaskLine: React.FC<{ p: number; style?: React.CSSProperties; children: React.ReactNode }> = ({ p, style, children }) => (
  <div style={{ overflow: "hidden", padding: `${MASK_PAD}em 0.08em`, margin: `-${MASK_PAD}em -0.08em` }}>
    <div style={{ lineHeight: LINE, whiteSpace: "nowrap", ...style, transform: `translateY(${(1 - p) * 165}%)` }}>{children}</div>
  </div>
);

export type Entry = "mask" | "slide" | "scale" | "track";
const ENTRIES: Entry[] = ["mask", "slide", "scale", "track"];
/**
 * LINHAS CINÉTICAS: entram em instantes dados (batidas), com entradas que variam. Sempre preenchidas (contorno fino não
 * tem contraste garantido). `fitEach`: cada linha ocupa a largura (bloco editorial justificado). `exitAt`: saída curta.
 */
export const KineticLines: React.FC<{ lines: string[]; times: number[]; box: Rect; size: number; sizes?: number[]; align?: "left" | "center" | "right"; color?: string; accent?: number[]; beats?: number[]; entry?: Entry; exitAt?: number; weight?: number }> = ({ lines, times, box, size, sizes, align = "left", color = "#FFFFFF", accent = [], beats = [], entry, exitAt, weight = 800 }) => {
  const { t } = useShot();
  const out = exitAt === undefined ? 0 : p01(t, exitAt, 0.22, EASE.inOut);
  return (
    <div style={{ position: "absolute", left: box.x, top: box.y, width: box.w, textAlign: align, fontFamily: `"${FONT}", sans-serif`, fontWeight: weight, opacity: 1 - out, transform: out ? `translateY(${-24 * out}px)` : undefined }}>
      {lines.map((l, i) => {
        const fs = sizes?.[i] ?? size, at = times[i] ?? i * 0.3, p = p01(t, at, 0.38), e = entry ?? ENTRIES[i % 4]!;
        const punch = 1 + 0.03 * beatPulse(t, beats.filter((b) => b > at + 0.4));
        const c = accent.includes(i) ? COLORS.accent : color;
        const origin = align === "right" ? "right center" : align === "center" ? "center" : "left center";
        if (e === "mask") return <div key={i} style={{ fontSize: fs, color: c, letterSpacing: "-0.02em" }}><MaskLine p={p}>{l}</MaskLine></div>;
        const tf = e === "slide" ? `translateX(${(1 - p) * -70}px)` : e === "scale" ? `scale(${(1.18 - 0.18 * p) * punch})` : `scale(${punch})`;
        return <div key={i} style={{ fontSize: fs, lineHeight: LINE, whiteSpace: "nowrap", color: c, opacity: p, transform: tf, transformOrigin: origin, letterSpacing: e === "track" ? `${(1 - p) * 0.16 - 0.02}em` : "-0.02em" }}>{l}</div>;
      })}
    </div>
  );
};
export const blockHeight = (n: number, size: number) => n * size * LINE;

/** 1ª palavra logo no início; as demais nas batidas seguintes, mas nunca depois de `latest` (tempo de leitura garantido). */
export function lineTimes(n: number, beats: readonly number[], first = 0.08, gap = 0.36, latest = Infinity): number[] {
  const out = [first];
  for (let i = 1; i < n; i += 1) out.push(Math.min(latest, beats.find((b) => b >= out[i - 1]! + gap) ?? out[i - 1]! + gap));
  return out;
}

/** Retângulo da ESTAMPA na tela em TODO o plano (união das posições da câmera), já recortado pela área. */
export function printOnScreen(src: string, keys: CamKey[], dur: number, area: { left: number; top: number; width: number; height: number } = { left: 0, top: 0, width: W, height: H }, ease?: (t: number) => number, until?: { from: number; to: number }): Rect {
  const pr = material(src).print ?? { x: 0.32, y: 0.26, w: 0.38, h: 0.22 };
  const a = until?.from ?? 0, z = until?.to ?? dur;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i <= 12; i += 1) {
    const c = cameraBox(src, keys, a + ((z - a) * i) / 12, area, ease);
    const l = clamp(area.left + c.tx + pr.x * c.iw, area.left, area.left + area.width), r = clamp(area.left + c.tx + (pr.x + pr.w) * c.iw, area.left, area.left + area.width);
    const tp = clamp(area.top + c.ty + pr.y * c.ih, area.top, area.top + area.height), b = clamp(area.top + c.ty + (pr.y + pr.h) * c.ih, area.top, area.top + area.height);
    x0 = Math.min(x0, l); x1 = Math.max(x1, r); y0 = Math.min(y0, tp); y1 = Math.max(y1, b);
  }
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}
/** Maior faixa livre (acima/abaixo do protegido), dentro da área segura. `null` = não há faixa de `need` px. */
export function freeBand(protect: Rect[], need: number, prefer: "above" | "below" = "below", pad = 28): { top: number; bottom: number } | null {
  const top = Math.min(...protect.map((r) => r.y)), bottom = Math.max(...protect.map((r) => r.y + r.h));
  const above = { top: SAFE.top + 10, bottom: top - pad }, below = { top: bottom + pad, bottom: SAFE.bottom - 10 };
  const order = prefer === "above" ? [above, below] : [below, above];
  return order.find((b) => b.bottom - b.top >= need) ?? null;
}

export const Eyebrow: React.FC<{ text: string; at: number; x?: number; y: number; width?: number; align?: "left" | "center" }> = ({ text, at, x = SAFE.left + 6, y, width = SAFE.buttonsX - SAFE.left, align = "left" }) => {
  const { t } = useShot();
  return <div style={{ position: "absolute", left: x, top: y, width, textAlign: align, fontFamily: `"${FONT}", sans-serif`, fontSize: MIN_TEXT, fontWeight: 600, letterSpacing: "0.22em", textTransform: "uppercase", color: COLORS.accent }}><MaskLine p={p01(t, at, 0.4)}>{text}</MaskLine></div>;
};

/** CHAMADA legível: faixa sólida de alto contraste, corpo ≥ 52 px sempre que couber, seta com acento na batida. */
export const CTA_H = 128;
export const CtaBand: React.FC<{ text: string; at: number; box: Rect; tone?: "ink" | "accent"; beats?: number[] }> = ({ text, at, box, tone = "ink", beats = [] }) => {
  const { t } = useShot();
  const p = p01(t, at, 0.34);
  const fs = fitLines(text, { width: box.w - 190, max: 62, lines: 1, weight: 800, em: 0.01 }).size;
  return (
    <div style={{ position: "absolute", left: box.x, top: box.y, width: box.w, height: CTA_H, background: tone === "ink" ? COLORS.ink : COLORS.accent, color: tone === "ink" ? COLORS.paper : COLORS.ink, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 40px", boxSizing: "border-box", fontFamily: `"${FONT}", sans-serif`, fontWeight: 800, fontSize: fs, letterSpacing: "0.01em", lineHeight: 1.2, whiteSpace: "nowrap", clipPath: `inset(0 ${(1 - p) * 100}% 0 0)` }}>
      <span>{text}</span><span style={{ fontSize: fs * 1.15, color: tone === "ink" ? COLORS.accent : COLORS.ink, transform: `translateX(${10 * beatPulse(t, beats.filter((b) => b > at + 0.4))}px)` }}>→</span>
    </div>
  );
};

/** MARCA oficial sem alteração. `at` 0 = já presente no 1º quadro da cena (entra junto com o impacto, nunca depois). */
export const BrandMark: React.FC<{ logo: string; box: Rect; at?: number; align?: "left" | "center" }> = ({ logo, box, at = 0, align = "left" }) => {
  const { t } = useShot();
  const m = material(logo), s = Math.min(box.w / m.width, box.h / m.height), w = m.width * s, h = m.height * s;
  const p = at <= 0 ? 1 : p01(t, at, 0.2);
  const settle = 1 + 0.06 * (1 - p01(t, at, 0.5));
  return <div style={{ position: "absolute", left: align === "center" ? box.x + (box.w - w) / 2 : box.x, top: box.y + (box.h - h) / 2, width: w, height: h, opacity: p, transform: `scale(${settle})`, transformOrigin: align === "center" ? "center" : "left center" }}><Img src={staticFile(logo)} style={{ width: "100%", height: "100%", display: "block" }} /></div>;
};
