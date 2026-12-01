// Raiz do kit de composição programática: registra a composição escrita pela IA em ./video/Video.tsx (executa só no contêiner isolado).
// A MEDIÇÃO DE LAYOUT é desta raiz (código da Vorix): a cada 0,5 s (ou em todo quadro de prévia) registra as caixas de
// texto visíveis com fonte efetiva, opacidade e FRAÇÃO REALMENTE VISÍVEL (recortes por overflow, clip-path e borda do
// quadro), e as imagens visíveis (ex.: logo no fecho). O render.mjs coleta pelo console do navegador; a IA não pode usar console.
import React, { useLayoutEffect, useRef, useState } from "react";
import { Composition, registerRoot, useCurrentFrame, useVideoConfig } from "remotion";
import { Video, DURATION_IN_FRAMES } from "./video/Video";
import { FontsLoader } from "./lib/vorix/fonts";

type Rect = { l: number; t: number; r: number; b: number };
const effectiveOpacity = (el: Element | null, stop: Element): number => {
  let o = 1;
  for (let e = el; e && e !== stop.parentElement; e = e.parentElement) {
    const cs = getComputedStyle(e);
    if (cs.display === "none" || cs.visibility === "hidden") return 0;
    o *= Number(cs.opacity || 1);
  }
  return o;
};
/** Desfoque acumulado (px): foto desfocada é FUNDO, não é o produto. */
const blurOf = (el: Element | null, stop: Element): number => {
  let b = 0;
  for (let e = el; e && e !== stop.parentElement; e = e.parentElement) { const m = /blur\(([\d.]+)px\)/.exec(getComputedStyle(e).filter || ""); if (m) b += Number(m[1]); }
  return b;
};
const px = (v: string, size: number) => (v.endsWith("%") ? (parseFloat(v) / 100) * size : parseFloat(v) || 0);
/** Retângulo visível do elemento depois dos recortes dos ancestrais (overflow ≠ visible e clip-path inset). */
const clipRect = (el: Element | null, stop: Element, start: Rect): Rect => {
  let c = { ...start };
  for (let e = el; e && e !== stop.parentElement; e = e.parentElement) {
    const cs = getComputedStyle(e);
    const r = e.getBoundingClientRect();
    if (cs.overflow !== "visible" || cs.overflowX !== "visible" || cs.overflowY !== "visible") c = { l: Math.max(c.l, r.left), t: Math.max(c.t, r.top), r: Math.min(c.r, r.right), b: Math.min(c.b, r.bottom) };
    const m = /inset\(([^)]+)\)/.exec(cs.clipPath || "");
    if (m) {
      const parts = m[1]!.split(/\s+/).filter((x) => !/round/.test(x)).slice(0, 4);
      const [top = "0", right = top, bottom = top, left = right] = parts;
      c = { l: Math.max(c.l, r.left + px(left, r.width)), t: Math.max(c.t, r.top + px(top, r.height)), r: Math.min(c.r, r.right - px(right, r.width)), b: Math.min(c.b, r.bottom - px(bottom, r.height)) };
    }
  }
  return c;
};

const LayoutProbe: React.FC<{ root: React.RefObject<HTMLDivElement | null>; step: number }> = ({ root, step }) => {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  useLayoutEffect(() => {
    const host = root.current;
    if (!host || frame % Math.max(1, step) !== 0) return;
    const box = host.getBoundingClientRect();
    const k = width / (box.width || width);
    const frameRect = { l: box.left, t: box.top, r: box.right, b: box.bottom };
    // Ordem de empilhamento ≈ ordem no documento (quem vem depois desenha por cima): z = índice na varredura.
    const all = Array.from(host.querySelectorAll("*")).slice(0, 1500);
    const zOf = new Map(all.map((el, i) => [el, i]));
    const textZ: number[] = [];
    const items: { text: string; x: number; y: number; w: number; h: number; fs: number; color: string; o: number; vis: number; visible?: { x: number; y: number; w: number; h: number } }[] = [];
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n && items.length < 60; n = walker.nextNode()) {
      const text = (n.textContent ?? "").replace(/\s+/g, " ").trim();
      const el = n.parentElement;
      if (!text || !el) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const r = range.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const o = effectiveOpacity(el, host);
      if (o < 0.05) continue;
      const c = clipRect(el, host, { l: Math.max(r.left, frameRect.l), t: Math.max(r.top, frameRect.t), r: Math.min(r.right, frameRect.r), b: Math.min(r.bottom, frameRect.b) });
      const vis = Math.max(0, c.r - c.l) * Math.max(0, c.b - c.t) / (r.width * r.height);
      // Fonte EFETIVA: tamanho declarado × escala aplicada por transformações (altura visual / altura de layout).
      const scale = el.offsetHeight > 0 ? el.getBoundingClientRect().height / el.offsetHeight : 1;
      const fs = parseFloat(getComputedStyle(el).fontSize || "0") * scale * k;
      textZ.push(zOf.get(el) ?? 0);
      items.push({ text: text.slice(0, 80), x: Math.round((r.left - box.left) * k), y: Math.round((r.top - box.top) * k), w: Math.round(r.width * k), h: Math.round(r.height * k), fs: Math.round(fs), color: getComputedStyle(el).color, o: Math.round(o * 100) / 100, vis: Math.round(vis * 100) / 100, ...(vis > 0 && vis < 0.999 ? { visible: { x: Math.round((c.l - box.left) * k), y: Math.round((c.t - box.top) * k), w: Math.round(Math.max(0, c.r - c.l) * k), h: Math.round(Math.max(0, c.b - c.t) * k) } } : {}) });
    }
    const px = (r: DOMRect) => ({ x: Math.round((r.left - box.left) * k), y: Math.round((r.top - box.top) * k), w: Math.round(r.width * k), h: Math.round(r.height * k) });
    const imgs: { src: string; x: number; y: number; w: number; h: number; o: number; z: number; blur?: number; clip?: { x: number; y: number; w: number; h: number } }[] = [];
    for (const img of Array.from(host.querySelectorAll("img")).slice(0, 30)) {
      const r = img.getBoundingClientRect();
      const o = effectiveOpacity(img, host);
      if (r.width < 4 || r.height < 4 || o < 0.05 || r.right < box.left || r.left > box.right || r.bottom < box.top || r.top > box.bottom) continue;
      const c = clipRect(img, host, { l: Math.max(r.left, frameRect.l), t: Math.max(r.top, frameRect.t), r: Math.min(r.right, frameRect.r), b: Math.min(r.bottom, frameRect.b) });
      imgs.push({ src: (img.getAttribute("src") ?? "").split("/").pop()!.split("?")[0]!.slice(0, 60), ...px(r), o: Math.round(o * 100) / 100, z: zOf.get(img) ?? 0, ...(blurOf(img, host) >= 12 ? { blur: Math.round(blurOf(img, host)) } : {}), clip: { x: Math.round((c.l - box.left) * k), y: Math.round((c.t - box.top) * k), w: Math.round(Math.max(0, c.r - c.l) * k), h: Math.round(Math.max(0, c.b - c.t) * k) } });
    }
    // Blocos OPACOS (cor sólida) ≥ 1,5% do quadro: base para detectar região opaca indevida sobre o produto.
    // Degradês (background-image) e fundos translúcidos são sobreposições intencionais e não entram.
    const blocks: { x: number; y: number; w: number; h: number; o: number; z: number; color: string }[] = [];
    for (const el of all) {
      if (blocks.length >= 40 || el.tagName === "IMG") continue;
      const cs = getComputedStyle(el);
      const m = /rgba?\(([^)]+)\)/.exec(cs.backgroundColor || "");
      const a = m ? (m[1]!.split(",").length > 3 ? Number(m[1]!.split(",")[3]) : 1) : 0;
      // Forma recortada por máscara (ex.: traço da arte pintado) não é bloco opaco.
      if (a < 0.85 || (cs.maskImage && cs.maskImage !== "none")) continue;
      const r = el.getBoundingClientRect();
      if (r.width * r.height < box.width * box.height * 0.015) continue;
      const o = effectiveOpacity(el, host) * a;
      if (o < 0.6) continue;
      const c = clipRect(el, host, { l: Math.max(r.left, frameRect.l), t: Math.max(r.top, frameRect.t), r: Math.min(r.right, frameRect.r), b: Math.min(r.bottom, frameRect.b) });
      if (c.r - c.l < 2 || c.b - c.t < 2) continue;
      blocks.push({ x: Math.round((c.l - box.left) * k), y: Math.round((c.t - box.top) * k), w: Math.round((c.r - c.l) * k), h: Math.round((c.b - c.t) * k), o: Math.round(o * 100) / 100, z: zOf.get(el) ?? 0, color: cs.backgroundColor });
    }
    // eslint-disable-next-line no-console
    console.log(`VORIX_LAYOUT ${JSON.stringify({ t: Math.round((frame / fps) * 100) / 100, items: items.map((it, i) => ({ ...it, z: textZ[i] ?? 0 })), imgs, blocks })}`);
  });
  return null;
};

// `probeStep`: mede 1 a cada N quadros (3 = 10×/s no render final; 1 = todo quadro). `hideText`: some com o texto (validação
// local de contraste: compara o fundo real com a cor do texto).
const Measured: React.FC<{ probeEvery?: boolean; probeStep?: number; hideText?: boolean }> = ({ probeEvery = false, probeStep = 15, hideText = false }) => {
  const root = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  return (
    <>
      <FontsLoader onReady={() => setReady(true)} />
      {hideText ? <style>{`#vorix-raiz, #vorix-raiz * { color: transparent !important; -webkit-text-stroke-color: transparent !important; text-shadow: none !important; }`}</style> : null}
      <div id="vorix-raiz" ref={root} style={{ position: "absolute", inset: 0 }}>{ready ? <Video /> : null}</div>
      {ready ? <LayoutProbe root={root} step={probeEvery ? 1 : probeStep} /> : null}
    </>
  );
};

const Root: React.FC = () => (
  <Composition id="Video" component={Measured} durationInFrames={DURATION_IN_FRAMES} fps={30} width={1080} height={1920} defaultProps={{ probeEvery: false, probeStep: 15, hideText: false }} />
);
registerRoot(Root);
