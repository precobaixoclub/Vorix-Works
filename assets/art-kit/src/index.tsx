// ESTÚDIO DE ARTE (prova de conceito, 04/12/2026): raiz do kit de ARTE ESTÁTICA (1080×1350, feed 4:5). O Claude escreve a
// composição em ./art/Art.tsx com total liberdade (React/CSS no Chromium do Remotion: fontes variáveis, filtros, máscaras,
// gradientes, sombras, blend modes). Esta raiz é código da Vorix: carrega as fontes e MEDE a arte renderizada no DOM —
// textos (caixa, corpo efetivo, recorte, cor), imagens (caixa, ampliação sobre o arquivo original) e áreas protegidas
// (data-protect="product|face|screen|logo") — e entrega a medição ao render-art.mjs pelo console do navegador.
import React, { useLayoutEffect, useRef, useState } from "react";
import { Composition, continueRender, delayRender, registerRoot, staticFile } from "remotion";
import { Art } from "./art/Art";

export const WIDTH = 1080;
export const HEIGHT = 1350;

/** Famílias disponíveis (arquivos em public/fonts). As variáveis aceitam qualquer peso de 100 a 900. */
export const FONT_FILES: Record<string, { file: string; weight: string; stretch?: string }> = {
  Inter: { file: "inter-var.ttf", weight: "100 900" },
  Archivo: { file: "archivo-var.ttf", weight: "100 900", stretch: "62% 125%" },
  "Bricolage Grotesque": { file: "bricolage-var.ttf", weight: "200 800", stretch: "75% 100%" },
  "Space Grotesk": { file: "space-grotesk-var.ttf", weight: "300 700" },
  Manrope: { file: "manrope-var.ttf", weight: "200 800" },
  Sora: { file: "sora-var.ttf", weight: "100 800" },
  "DM Sans": { file: "dm-sans-var.ttf", weight: "100 1000" },
  Fraunces: { file: "fraunces-var.ttf", weight: "100 900" },
  "Playfair Display": { file: "playfair-var.ttf", weight: "400 900" },
  "Barlow Condensed": { file: "barlow-condensed-bold.ttf", weight: "700" },
  "DM Serif Display": { file: "dm-serif-display-regular.ttf", weight: "400" },
};

const FontsLoader: React.FC<{ onReady: () => void }> = ({ onReady }) => {
  const [handle] = useState(() => delayRender("fontes"));
  React.useEffect(() => {
    Promise.all(Object.entries(FONT_FILES).map(async ([family, f]) => {
      const face = new FontFace(family, `url(${staticFile(`fonts/${f.file}`)})`, { weight: f.weight, ...(f.stretch ? { stretch: f.stretch } : {}) });
      await face.load();
      (document.fonts as unknown as { add(face: FontFace): void }).add(face);
    })).catch(() => undefined).then(() => { onReady(); requestAnimationFrame(() => continueRender(handle)); });
  }, [handle]);
  return null;
};

type Box = { x: number; y: number; w: number; h: number };
const effectiveOpacity = (el: Element | null, stop: Element): number => {
  let o = 1;
  for (let e = el; e && e !== stop.parentElement; e = e.parentElement) {
    const cs = getComputedStyle(e);
    if (cs.display === "none" || cs.visibility === "hidden") return 0;
    o *= Number(cs.opacity || 1);
  }
  return o;
};

/** Medição da arte renderizada (uma vez, depois das fontes e imagens). */
const Probe: React.FC<{ root: React.RefObject<HTMLDivElement | null> }> = ({ root }) => {
  const [handle] = useState(() => delayRender("medição"));
  useLayoutEffect(() => {
    const host = root.current;
    const finish = () => continueRender(handle);
    if (!host) return finish();
    const measure = () => {
      const box = host.getBoundingClientRect();
      const k = WIDTH / (box.width || WIDTH);
      const rel = (r: DOMRect): Box => ({ x: Math.round((r.left - box.left) * k), y: Math.round((r.top - box.top) * k), w: Math.round(r.width * k), h: Math.round(r.height * k) });
      const texts: { text: string; box: Box; fontSize: number; weight: string; family: string; color: string; opacity: number; clipped: boolean }[] = [];
      const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n && texts.length < 80; n = walker.nextNode()) {
        const text = (n.textContent ?? "").replace(/\s+/g, " ").trim();
        const el = n.parentElement;
        if (!text || !el) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        const r = range.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        const o = effectiveOpacity(el, host);
        if (o < 0.05) continue;
        const cs = getComputedStyle(el);
        const scale = el.offsetHeight > 0 ? el.getBoundingClientRect().height / el.offsetHeight : 1;
        // Recorte: o texto passa da caixa de um ancestral com overflow escondido.
        let clipped = false;
        for (let e: HTMLElement | null = el; e && e !== host; e = e.parentElement) {
          const s = getComputedStyle(e);
          if (s.overflow !== "visible" && (e.scrollWidth > e.clientWidth + 2 || e.scrollHeight > e.clientHeight + 2)) { clipped = true; break; }
        }
        texts.push({ text: text.slice(0, 160), box: rel(r), fontSize: Math.round(parseFloat(cs.fontSize || "0") * scale * k), weight: cs.fontWeight, family: cs.fontFamily.split(",")[0]!.replace(/["']/g, ""), color: cs.color, opacity: Math.round(o * 100) / 100, clipped });
      }
      const images = Array.from(host.querySelectorAll("img")).slice(0, 40).map((img) => {
        const r = img.getBoundingClientRect();
        const src = (img.getAttribute("src") ?? "").split("/").pop()!.split("?")[0]!;
        const o = effectiveOpacity(img, host);
        const cover = getComputedStyle(img).objectFit === "cover";
        const scaleX = img.naturalWidth ? (r.width * k) / img.naturalWidth : 0;
        const scaleY = img.naturalHeight ? (r.height * k) / img.naturalHeight : 0;
        return { src, box: rel(r), opacity: Math.round(o * 100) / 100, natural: { w: img.naturalWidth, h: img.naturalHeight }, upscale: Math.round((cover ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY)) * 100) / 100 };
      }).filter((i) => i.opacity >= 0.05 && i.box.w >= 4 && i.box.h >= 4);
      const protectedAreas = Array.from(host.querySelectorAll("[data-protect]")).map((el) => ({ kind: el.getAttribute("data-protect") ?? "object", box: rel(el.getBoundingClientRect()) }));
      console.log(`VORIX_ART ${JSON.stringify({ texts, images, protectedAreas })}`);
    };
    // Espera as imagens decodificarem antes de medir (tamanho natural, ampliação).
    Promise.all(Array.from(host.querySelectorAll("img")).map((img) => (img.complete ? Promise.resolve() : new Promise((ok) => { img.onload = ok; img.onerror = ok; }))))
      .then(() => { try { measure(); } finally { finish(); } });
  }, [handle]);
  return null;
};

const Root: React.FC = () => {
  const root = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  return (
    <>
      <FontsLoader onReady={() => setReady(true)} />
      <div ref={root} style={{ position: "absolute", inset: 0, width: WIDTH, height: HEIGHT, overflow: "hidden" }}>{ready ? <Art /> : null}</div>
      {ready ? <Probe root={root} /> : null}
    </>
  );
};

registerRoot(() => <Composition id="Art" component={Root} durationInFrames={1} fps={30} width={WIDTH} height={HEIGHT} />);
