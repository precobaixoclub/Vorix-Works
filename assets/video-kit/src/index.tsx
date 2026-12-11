// Raiz do kit de composição programática: registra a composição escrita pela IA em ./video/Video.tsx (executa só no contêiner isolado).
// A MEDIÇÃO DE LAYOUT é desta raiz (código da Vorix): a cada 0,5 s (ou em todo quadro de prévia) registra as caixas de
// texto visíveis com fonte efetiva, opacidade e FRAÇÃO REALMENTE VISÍVEL (recortes por overflow, clip-path e borda do
// quadro), e as imagens visíveis (ex.: logo no fecho). O render.mjs coleta pelo console do navegador; a IA não pode usar console.
import React, { useLayoutEffect, useRef, useState } from "react";
import { Composition, registerRoot, useCurrentFrame, useVideoConfig } from "remotion";
import { Video, DURATION_IN_FRAMES } from "./video/Video";
import { FontsLoader } from "./lib/vorix/fonts";
import { FITS } from "./lib/vorix/fit";

type Rect = { l: number; t: number; r: number; b: number };

/** Caminho do elemento a partir da raiz medida: índices entre os irmãos ("0.2.1"). Mesmo formato do planejador de ajuste. */
const pathOf = (el: Element, host: Element): string => {
  const out: number[] = [];
  for (let e: Element | null = el; e && e !== host; e = e.parentElement) {
    const parent: Element | null = e.parentElement;
    if (!parent) return "";
    out.push(Array.prototype.indexOf.call(parent.children, e));
  }
  return out.reverse().join(".");
};
const normText = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase().slice(0, 80);

// AJUSTES MEDIDOS (lib/vorix/fit.ts, gravado pelo sistema, sem IA): escala/deslocamento do GRUPO com texto fora da área
// segura ou pequeno, e cor do texto sem contraste. Usa as propriedades CSS `scale`/`translate` (compõem com o `transform`
// da composição — a rotação da roleta continua), com o valor original guardado para voltar fora da janela do ajuste.
const original = new WeakMap<HTMLElement, { scale: string; translate: string; color: string }>();
const touched = new Set<HTMLElement>();
const FitApplier: React.FC<{ root: React.RefObject<HTMLDivElement | null> }> = ({ root }) => {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  useLayoutEffect(() => {
    const host = root.current;
    if (!host) return;
    const t = frame / fps;
    const active = FITS.filter((f) => t >= f.from && t < f.to);
    const geo = new Map<HTMLElement, { S: number; Tx: number; Ty: number }>();
    const colors = new Map<HTMLElement, string>();
    if (active.length) {
      const byText = new Map<string, HTMLElement[]>();
      const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const el = n.parentElement, tx = normText(n.textContent ?? "");
        if (el && tx) { const list = byText.get(tx) ?? []; list.push(el); byText.set(tx, list); }
      }
      const imgsNow = active.some((f) => f.imgs?.length) ? Array.from(host.querySelectorAll("img")) : [];
      const srcOf = (img: Element) => (img.getAttribute("src") ?? "").split("/").pop()!.split("?")[0]!.slice(0, 60);
      for (const f of active) {
        // Aparelho/imagem cortada (12/12/2026): ancorado pela IMAGEM; a moldura é o ancestral `up` níveis acima dela.
        if (f.kind === "geometry" && f.imgs?.length) {
          for (const img of imgsNow.filter((im) => f.imgs!.includes(srcOf(im)))) {
            let target: Element | null = img;
            for (let k = 0; k < (f.up ?? 0) && target; k += 1) target = target.parentElement === host ? null : target.parentElement;
            if (!(target instanceof HTMLElement)) continue;
            const s = f.scale ?? 1, cx = f.cx ?? 0, cy = f.cy ?? 0, dx = f.dx ?? 0, dy = f.dy ?? 0;
            const prev = geo.get(target) ?? { S: 1, Tx: 0, Ty: 0 };
            geo.set(target, { S: prev.S * s, Tx: s * prev.Tx + (1 - s) * cx + dx, Ty: s * prev.Ty + (1 - s) * cy + dy });
          }
          continue;
        }
        const els = f.texts.flatMap((x) => byText.get(normText(x)) ?? []);
        if (!els.length) continue;
        if (f.kind === "contrast") { for (const el of els) colors.set(el, f.color ?? ""); continue; }
        // Grupo = ancestral comum na profundidade medida (estrutura diferente = não aplica: nunca move outra coisa).
        const paths = els.map((el) => pathOf(el, host).split("."));
        const common: string[] = [];
        for (let i = 0; i < paths[0]!.length; i += 1) { const v = paths[0]![i]; if (paths.every((p) => p[i] === v)) common.push(v!); else break; }
        const depth = f.depth ?? common.length;
        if (common.length < depth || depth < 1) continue;
        let target: Element | undefined = host;
        for (const idx of common.slice(0, depth)) target = target?.children[Number(idx)];
        if (!(target instanceof HTMLElement)) continue;
        // Afim acumulado p → S·p + T (px da composição), na ordem dos ajustes.
        const s = f.scale ?? 1, cx = f.cx ?? 0, cy = f.cy ?? 0, dx = f.dx ?? 0, dy = f.dy ?? 0;
        const prev = geo.get(target) ?? { S: 1, Tx: 0, Ty: 0 };
        geo.set(target, { S: prev.S * s, Tx: s * prev.Tx + (1 - s) * cx + dx, Ty: s * prev.Ty + (1 - s) * cy + dy });
      }
    }
    const remember = (el: HTMLElement) => { if (!original.has(el)) original.set(el, { scale: el.style.scale, translate: el.style.translate, color: el.style.color }); touched.add(el); };
    for (const el of [...touched]) {
      if (geo.has(el) || colors.has(el)) continue;
      const o = original.get(el);
      if (o) { el.style.scale = o.scale; el.style.translate = o.translate; el.style.color = o.color; }
      touched.delete(el);
    }
    const box = host.getBoundingClientRect();
    const k = width / (box.width || width);
    for (const [el, a] of geo) {
      remember(el);
      el.style.scale = ""; el.style.translate = "";
      // Origem da transformação do elemento (ponto fixo da escala) em px da composição, sem a transformação dele.
      const saved = el.style.transform;
      el.style.transform = "none";
      const r = el.getBoundingClientRect();
      const [ox = "0", oy = "0"] = getComputedStyle(el).transformOrigin.split(" ");
      el.style.transform = saved;
      const Ox = (r.left - box.left + parseFloat(ox)) * k, Oy = (r.top - box.top + parseFloat(oy)) * k;
      // p' = S·p + T, com a escala em torno de O: translate = T − (1 − S)·O (px da composição → px CSS).
      el.style.scale = String(a.S);
      el.style.translate = `${((a.Tx - (1 - a.S) * Ox) / k).toFixed(2)}px ${((a.Ty - (1 - a.S) * Oy) / k).toFixed(2)}px`;
    }
    for (const [el, c] of colors) { remember(el); el.style.color = c; }
  });
  return null;
};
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
    const items: { text: string; p: string; x: number; y: number; w: number; h: number; fs: number; color: string; o: number; vis: number; visible?: { x: number; y: number; w: number; h: number } }[] = [];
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
      items.push({ text: text.slice(0, 80), p: pathOf(el, host), x: Math.round((r.left - box.left) * k), y: Math.round((r.top - box.top) * k), w: Math.round(r.width * k), h: Math.round(r.height * k), fs: Math.round(fs), color: getComputedStyle(el).color, o: Math.round(o * 100) / 100, vis: Math.round(vis * 100) / 100, ...(vis > 0 && vis < 0.999 ? { visible: { x: Math.round((c.l - box.left) * k), y: Math.round((c.t - box.top) * k), w: Math.round(Math.max(0, c.r - c.l) * k), h: Math.round(Math.max(0, c.b - c.t) * k) } } : {}) });
    }
    const px = (r: DOMRect) => ({ x: Math.round((r.left - box.left) * k), y: Math.round((r.top - box.top) * k), w: Math.round(r.width * k), h: Math.round(r.height * k) });
    type B = { x: number; y: number; w: number; h: number };
    const imgs: (B & { src: string; o: number; z: number; blur?: number; clip?: B; p: string; nw?: number; nh?: number; dev?: B & { up: number; p: string } })[] = [];
    // MOLDURA do aparelho: maior ancestral que ainda "abraça" a imagem (área ≤ 1,8× a da imagem e contendo-a) — a tela
    // do celular + o corpo dele; nunca a cena inteira. Caixa inteira (sem recorte): mede o quanto passa da borda.
    const deviceOf = (img: HTMLImageElement, r: DOMRect) => {
      let up = 0, el: Element = img, best: DOMRect | null = null, bestUp = 0, bestEl: Element = img;
      for (let e = img.parentElement; e && e !== host; e = e.parentElement) {
        up += 1;
        const q = e.getBoundingClientRect();
        const contains = q.left <= r.left + 2 && q.top <= r.top + 2 && q.right >= r.right - 2 && q.bottom >= r.bottom - 2;
        if (!contains || q.width * q.height > 1.8 * r.width * r.height) break;
        best = q; bestUp = up; bestEl = e; el = e;
      }
      return best && el ? { ...px(best), up: bestUp, p: pathOf(bestEl, host) } : undefined;
    };
    for (const img of Array.from(host.querySelectorAll("img")).slice(0, 30)) {
      const r = img.getBoundingClientRect();
      const o = effectiveOpacity(img, host);
      if (r.width < 4 || r.height < 4 || o < 0.05 || r.right < box.left || r.left > box.right || r.bottom < box.top || r.top > box.bottom) continue;
      const c = clipRect(img, host, { l: Math.max(r.left, frameRect.l), t: Math.max(r.top, frameRect.t), r: Math.min(r.right, frameRect.r), b: Math.min(r.bottom, frameRect.b) });
      const dev = deviceOf(img, r);
      imgs.push({ src: (img.getAttribute("src") ?? "").split("/").pop()!.split("?")[0]!.slice(0, 60), ...px(r), o: Math.round(o * 100) / 100, z: zOf.get(img) ?? 0, ...(blurOf(img, host) >= 12 ? { blur: Math.round(blurOf(img, host)) } : {}), clip: { x: Math.round((c.l - box.left) * k), y: Math.round((c.t - box.top) * k), w: Math.round(Math.max(0, c.r - c.l) * k), h: Math.round(Math.max(0, c.b - c.t) * k) },
        p: pathOf(img, host), ...(img.naturalWidth ? { nw: img.naturalWidth, nh: img.naturalHeight } : {}), ...(dev ? { dev } : {}) });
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
      {ready ? <FitApplier root={root} /> : null}
      {ready ? <LayoutProbe root={root} step={probeEvery ? 1 : probeStep} /> : null}
    </>
  );
};

const Root: React.FC = () => (
  <Composition id="Video" component={Measured} durationInFrames={DURATION_IN_FRAMES} fps={30} width={1080} height={1920} defaultProps={{ probeEvery: false, probeStep: 15, hideText: false }} />
);
registerRoot(Root);
