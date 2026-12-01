// Raiz do kit de composição programática: registra a composição escrita pela IA em ./video/Video.tsx (executa só no contêiner isolado).
// A MEDIÇÃO DE LAYOUT é desta raiz (código da Vorix): a cada 0,5 s registra caixas de texto visíveis, fonte efetiva e
// opacidade do DOM renderizado. O render.mjs coleta pelo console do navegador; a IA não pode usar console (análise estática).
import React, { useLayoutEffect, useRef } from "react";
import { Composition, registerRoot, useCurrentFrame, useVideoConfig } from "remotion";
import { Video, DURATION_IN_FRAMES } from "./video/Video";
import { FontsLoader } from "./lib/vorix/fonts";

const effectiveOpacity = (el: Element | null, stop: Element): number => {
  let o = 1;
  for (let e = el; e && e !== stop.parentElement; e = e.parentElement) {
    const cs = getComputedStyle(e);
    if (cs.display === "none" || cs.visibility === "hidden") return 0;
    o *= Number(cs.opacity || 1);
  }
  return o;
};

const LayoutProbe: React.FC<{ root: React.RefObject<HTMLDivElement | null> }> = ({ root }) => {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  useLayoutEffect(() => {
    const host = root.current;
    if (!host || frame % Math.max(1, Math.round(fps / 2)) !== 0) return;
    const box = host.getBoundingClientRect();
    const k = width / (box.width || width);
    const items: { text: string; x: number; y: number; w: number; h: number; fs: number; o: number }[] = [];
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
      // Fonte EFETIVA: tamanho declarado × escala aplicada por transformações (altura visual / altura de layout).
      const scale = el.offsetHeight > 0 ? el.getBoundingClientRect().height / el.offsetHeight : 1;
      const fs = parseFloat(getComputedStyle(el).fontSize || "0") * scale * k;
      items.push({ text: text.slice(0, 80), x: Math.round((r.left - box.left) * k), y: Math.round((r.top - box.top) * k), w: Math.round(r.width * k), h: Math.round(r.height * k), fs: Math.round(fs), o: Math.round(o * 100) / 100 });
    }
    // eslint-disable-next-line no-console
    console.log(`VORIX_LAYOUT ${JSON.stringify({ t: Math.round((frame / fps) * 100) / 100, items })}`);
  });
  return null;
};

const Measured: React.FC = () => {
  const root = useRef<HTMLDivElement>(null);
  return (
    <>
      <FontsLoader />
      <div ref={root} style={{ position: "absolute", inset: 0 }}><Video /></div>
      <LayoutProbe root={root} />
    </>
  );
};

const Root: React.FC = () => (
  <Composition id="Video" component={Measured} durationInFrames={DURATION_IN_FRAMES} fps={30} width={1080} height={1920} />
);
registerRoot(Root);
