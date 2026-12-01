// Raiz do kit de composição programática: registra a composição escrita pela IA em ./video/Video.tsx (executa só no contêiner isolado).
// A MEDIÇÃO DE LAYOUT é desta raiz (código da Vorix): a cada 0,5 s (ou em todo quadro de prévia) registra as caixas de
// texto visíveis com fonte efetiva, opacidade e FRAÇÃO REALMENTE VISÍVEL (recortes por overflow, clip-path e borda do
// quadro), e as imagens visíveis (ex.: logo no fecho). O render.mjs coleta pelo console do navegador; a IA não pode usar console.
import React, { useLayoutEffect, useRef } from "react";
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

const LayoutProbe: React.FC<{ root: React.RefObject<HTMLDivElement | null>; every: boolean }> = ({ root, every }) => {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  useLayoutEffect(() => {
    const host = root.current;
    if (!host || (!every && frame % Math.max(1, Math.round(fps / 2)) !== 0)) return;
    const box = host.getBoundingClientRect();
    const k = width / (box.width || width);
    const frameRect = { l: box.left, t: box.top, r: box.right, b: box.bottom };
    const items: { text: string; x: number; y: number; w: number; h: number; fs: number; o: number; vis: number }[] = [];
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
      items.push({ text: text.slice(0, 80), x: Math.round((r.left - box.left) * k), y: Math.round((r.top - box.top) * k), w: Math.round(r.width * k), h: Math.round(r.height * k), fs: Math.round(fs), o: Math.round(o * 100) / 100, vis: Math.round(vis * 100) / 100 });
    }
    const imgs: { src: string; x: number; y: number; w: number; h: number; o: number }[] = [];
    for (const img of Array.from(host.querySelectorAll("img")).slice(0, 30)) {
      const r = img.getBoundingClientRect();
      const o = effectiveOpacity(img, host);
      if (r.width < 4 || r.height < 4 || o < 0.05 || r.right < box.left || r.left > box.right || r.bottom < box.top || r.top > box.bottom) continue;
      imgs.push({ src: (img.getAttribute("src") ?? "").split("/").pop()!.split("?")[0]!.slice(0, 60), x: Math.round((r.left - box.left) * k), y: Math.round((r.top - box.top) * k), w: Math.round(r.width * k), h: Math.round(r.height * k), o: Math.round(o * 100) / 100 });
    }
    // eslint-disable-next-line no-console
    console.log(`VORIX_LAYOUT ${JSON.stringify({ t: Math.round((frame / fps) * 100) / 100, items, imgs })}`);
  });
  return null;
};

const Measured: React.FC<{ probeEvery?: boolean }> = ({ probeEvery = false }) => {
  const root = useRef<HTMLDivElement>(null);
  return (
    <>
      <FontsLoader />
      <div ref={root} style={{ position: "absolute", inset: 0 }}><Video /></div>
      <LayoutProbe root={root} every={probeEvery} />
    </>
  );
};

const Root: React.FC = () => (
  <Composition id="Video" component={Measured} durationInFrames={DURATION_IN_FRAMES} fps={30} width={1080} height={1920} defaultProps={{ probeEvery: false }} />
);
registerRoot(Root);
