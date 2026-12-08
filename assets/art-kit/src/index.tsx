// ESTÚDIO DE ARTE (prova de conceito, 04/12/2026): raiz do kit de ARTE ESTÁTICA (1080×1350, feed 4:5). Cada QUADRO é uma
// TELA (carrossel = série: quadro 0 = capa, 1 = tela 2…). O designer escreve ./art/Art.tsx com total liberdade (React/CSS
// no Chromium do Remotion: fontes variáveis, filtros, máscaras, gradientes, sombras, blend modes) e lê a tela atual com
// useCurrentFrame(). Esta raiz é código da Vorix: carrega as fontes e MEDE cada tela renderizada no DOM — textos (caixa,
// corpo efetivo, recorte, cor), imagens (caixa, ampliação sobre o arquivo original) e áreas protegidas
// (data-protect="product|face|screen|logo") — e entrega a medição ao render-art.mjs pelo console do navegador.
import React, { useLayoutEffect, useRef, useState } from "react";
import { Composition, continueRender, delayRender, getInputProps, registerRoot, staticFile, useCurrentFrame } from "remotion";
import { Art } from "./art/Art";
import { BRIEF } from "./brief";

export const WIDTH = 1080;
export const HEIGHT = 1350;

/** Famílias disponíveis (arquivos em public/fonts). As variáveis aceitam qualquer peso dentro da faixa. */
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

/**
 * MODO DO RENDER (08/12/2026, texto real das capturas): "art" = a peça (medida pela Probe); "mask" = só as capturas, cada
 * uma trocada pela MÁSCARA das palavras lidas pelo OCR (cor = número da palavra), sem opacidade/filtro e sem suavização;
 * "captures" = só as capturas reais, como na peça. O Chromium aplica o MESMO recorte, escala, rotação e perspectiva nos três
 * — render-art.mjs compara a peça com "captures" onde a máscara tem palavra: diferença = algo por cima do texto real.
 */
const MODE = String((getInputProps() as { vorixMode?: string })?.vorixMode ?? "art");
type CaptureText = { w: number; h: number; words: [number, number, number, number, number, string][] };
const CAPTURE_TEXT = ((BRIEF as unknown as { captureText?: Record<string, CaptureText> }).captureText ?? {}) as Record<string, CaptureText>;
const fileOf = (img: HTMLImageElement) => (img.getAttribute("src") ?? "").split("/").pop()!.split("?")[0]!;

/** Caixa VISÍVEL (recortada pelos ancestrais com overflow e pelo quadro) — a caixa do <img> inteiro pode passar do quadro. */
const visibleRect = (el: Element, host: Element): DOMRect => {
  let r = el.getBoundingClientRect();
  let left = r.left, top = r.top, right = r.right, bottom = r.bottom;
  for (let e = el.parentElement; e; e = e.parentElement) {
    const s = getComputedStyle(e);
    if (s.overflowX !== "visible" || s.overflowY !== "visible" || e === host) {
      const c = e.getBoundingClientRect();
      if (s.overflowX !== "visible" || e === host) { left = Math.max(left, c.left); right = Math.min(right, c.right); }
      if (s.overflowY !== "visible" || e === host) { top = Math.max(top, c.top); bottom = Math.min(bottom, c.bottom); }
    }
    if (e === host) break;
  }
  return new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
};

/** Prepara os modos "mask" e "captures" (sem medição): esconde o resto e, na máscara, troca a captura pelas palavras. */
const CaptureModes: React.FC<{ root: React.RefObject<HTMLDivElement | null> }> = ({ root }) => {
  const frame = useCurrentFrame();
  const [handle] = useState(() => delayRender("modo-capturas"));
  useLayoutEffect(() => {
    const host = root.current;
    const finish = () => continueRender(handle);
    if (!host) return finish();
    // Só a captura mostrada NÍTIDA e opaca é medida: cópia desfocada ou translúcida (fundo decorativo) não é leitura da tela
    // e daria falso "coberto" (a máscara não tem o mesmo desfoque/transparência da peça).
    const measurable = (img: HTMLImageElement) => {
      let alpha = 1;
      for (let e: Element | null = img; e; e = e.parentElement) {
        const s = getComputedStyle(e);
        alpha *= Number(s.opacity || 1);
        if (/blur\(/.test(s.filter)) return false;
        if (e === host) break;
      }
      return alpha >= 0.95;
    };
    const images = Array.from(host.querySelectorAll("img")).filter((img) => CAPTURE_TEXT[fileOf(img)] && measurable(img));
    const loaded = (list: HTMLImageElement[]) => Promise.all(list.map((img) => (img.complete ? Promise.resolve() : new Promise((ok) => { img.onload = ok; img.onerror = ok; }))));
    loaded(Array.from(host.querySelectorAll("img"))).then(async () => {
      for (const img of images) img.setAttribute("data-vorix-capture", "1");
      const style = document.createElement("style");
      style.textContent = `html, body { background: #000 !important; } * { visibility: hidden !important; } img[data-vorix-capture] { visibility: visible !important; }${MODE === "mask" ? " * { opacity: 1 !important; filter: none !important; mix-blend-mode: normal !important; } img[data-vorix-capture] { image-rendering: pixelated !important; }" : ""}`;
      document.head.appendChild(style);
      if (MODE === "mask") {
        for (const img of images) {
          const data = CAPTURE_TEXT[fileOf(img)]!;
          const canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth || data.w; canvas.height = img.naturalHeight || data.h;
          const kx = canvas.width / (data.w || canvas.width), ky = canvas.height / (data.h || canvas.height);
          const ctx = canvas.getContext("2d")!;
          ctx.fillStyle = "#000"; ctx.fillRect(0, 0, canvas.width, canvas.height);
          const capIndex = Object.keys(CAPTURE_TEXT).indexOf(fileOf(img));
          data.words.forEach(([x, y, w, h], index) => { ctx.fillStyle = `rgb(${index % 256},${Math.floor(index / 256)},${255 - capIndex})`; ctx.fillRect(Math.round(x * kx), Math.round(y * ky), Math.max(1, Math.round(w * kx)), Math.max(1, Math.round(h * ky))); });
          img.src = canvas.toDataURL("image/png");
        }
        await loaded(images);
      }
    }).finally(finish);
  }, [handle, frame]);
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

/** Sobreposições declaradas como intencionais no elemento ou num ancestral: data-overlap-ok="nome outro-nome" ou "*". */
const overlapOk = (el: Element | null): string[] => {
  const out: string[] = [];
  for (let e = el; e; e = e.parentElement) {
    const value = e.getAttribute?.("data-overlap-ok");
    if (value) out.push(...value.split(/[\s,]+/).filter(Boolean));
  }
  return out;
};

/** Medição da tela renderizada (depois das fontes e imagens), com o número da tela. */
const Probe: React.FC<{ root: React.RefObject<HTMLDivElement | null> }> = ({ root }) => {
  const frame = useCurrentFrame();
  const [handle] = useState(() => delayRender("medição"));
  useLayoutEffect(() => {
    const host = root.current;
    const finish = () => continueRender(handle);
    if (!host) return finish();
    const measure = () => {
      const box = host.getBoundingClientRect();
      const k = WIDTH / (box.width || WIDTH);
      const rel = (r: DOMRect): Box => ({ x: Math.round((r.left - box.left) * k), y: Math.round((r.top - box.top) * k), w: Math.round(r.width * k), h: Math.round(r.height * k) });
      const texts: { text: string; box: Box; lines: Box[]; fontSize: number; weight: string; family: string; color: string; opacity: number; clipped: boolean }[] = [];
      // Elemento e linhas de cada texto medido (para as colisões com objetos, abaixo).
      const textNodes: { index: number; el: HTMLElement; lines: DOMRect[] }[] = [];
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
        // TEXTO CORTADO = o PRÓPRIO texto sai da caixa que o recorta (07/12/2026, rastros VWX/RAA/PBC/CMKV): antes bastava o
        // ancestral com overflow ≠ visible ter QUALQUER conteúdo transbordando — fundo com overflow hidden + um elemento
        // sangrando para fora do quadro acusava TODOS os textos da arte como cortados e custava uma rodada de render em
        // cada sessão. Agora compara a caixa do texto com a caixa de cada ancestral que recorta, eixo a eixo (2 px de
        // tolerância no quadro 1080×1350): texto realmente cortado (caixa pequena, reticências, line-clamp) continua acusado.
        let clipped = false;
        const own = rel(r);
        for (let e: HTMLElement | null = el; e && e !== host && !clipped; e = e.parentElement) {
          const s = getComputedStyle(e);
          const clipX = s.overflowX !== "visible", clipY = s.overflowY !== "visible";
          if (!clipX && !clipY) continue;
          const c = rel(e.getBoundingClientRect());
          if (clipX && (own.x < c.x - 2 || own.x + own.w > c.x + c.w + 2)) clipped = true;
          if (clipY && (own.y < c.y - 2 || own.y + own.h > c.y + c.h + 2)) clipped = true;
          if (!clipped && s.textOverflow === "ellipsis" && e.scrollWidth > e.clientWidth + 2) clipped = true;
        }
        const lineRects = Array.from(range.getClientRects()).filter((line) => line.width >= 2 && line.height >= 2);
        // LINHAS do texto (07/12/2026, PBC-023 r2 e VWX-034): palavra destacada (<span>) no meio de um parágrafo que quebra
        // de linha vira 3 textos cujas CAIXAS-ENVELOPE se cruzam sem nenhuma letra sobreposta — a sobreposição é medida
        // linha a linha (render-art.mjs).
        texts.push({ text: text.slice(0, 160), box: rel(r), lines: lineRects.slice(0, 12).map(rel), fontSize: Math.round(parseFloat(cs.fontSize || "0") * scale * k), weight: cs.fontWeight, family: cs.fontFamily.split(",")[0]!.replace(/["']/g, ""), color: cs.color, opacity: Math.round(o * 100) / 100, clipped });
        textNodes.push({ index: texts.length - 1, el, lines: lineRects });
      }
      const images = Array.from(host.querySelectorAll("img")).slice(0, 40).map((img) => {
        const r = img.getBoundingClientRect();
        const src = (img.getAttribute("src") ?? "").split("/").pop()!.split("?")[0]!;
        const o = effectiveOpacity(img, host);
        const cover = getComputedStyle(img).objectFit === "cover";
        const scaleX = img.naturalWidth ? (r.width * k) / img.naturalWidth : 0;
        const scaleY = img.naturalHeight ? (r.height * k) / img.naturalHeight : 0;
        // visible (08/12/2026, PBC-036): a caixa recortada pelo quadro e pelos ancestrais com overflow — a paleta e a medição
        // da tela usam a parte que APARECE (o <img> inteiro tomava 85% do quadro e a paleta acusava falta de fundo).
        return { src, box: rel(r), visible: rel(visibleRect(img, host)), opacity: Math.round(o * 100) / 100, natural: { w: img.naturalWidth, h: img.naturalHeight }, upscale: Math.round((cover ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY)) * 100) / 100 };
      }).filter((i) => i.opacity >= 0.05 && i.box.w >= 4 && i.box.h >= 4);
      const protectedAreas = Array.from(host.querySelectorAll("[data-protect]")).map((el) => ({ kind: el.getAttribute("data-protect") ?? "object", box: rel(el.getBoundingClientRect()), overlapOk: overlapOk(el) }));
      // COLISÕES (07/12/2026, prova RA-NOVA-2026-038: as argolas do calendário encostavam no título e a medição só via texto
      // × texto). Objetos da cena = imagens, SVGs e elementos nomeados (data-el) ou protegidos (data-protect); fundo sem nome
      // (> 55% do quadro) não conta. A conferência é por PONTOS com o hit-test do próprio Chromium (respeita a forma do SVG,
      // não só a caixa): texto sobre objeto, objeto sobre texto e área protegida coberta. Sobreposição INTENCIONAL é
      // declarada pelo designer com data-overlap-ok="nome" (ou "*") e vai à revisão como intencional, sem bloquear.
      const nameOf = (el: Element): string => {
        const file = el instanceof HTMLImageElement ? (el.getAttribute("src") ?? "").split("/").pop()!.split("?")[0]! : "";
        return el.getAttribute("data-el") ?? (el.getAttribute("data-protect") ? `${el.getAttribute("data-protect")}${file ? `:${file}` : ""}` : file ? `imagem:${file}` : el.tagName.toLowerCase());
      };
      const frameArea = WIDTH * HEIGHT;
      const objects = Array.from(host.querySelectorAll("img, svg, [data-el], [data-protect]")).filter((el) => {
        if (el.tagName.toLowerCase() === "svg" && el.parentElement?.closest("svg")) return false;
        const b = rel(el.getBoundingClientRect());
        const area = b.w * b.h;
        if (area < 600 || effectiveOpacity(el, host) < 0.05) return false;
        return area <= 0.55 * frameArea || el.hasAttribute("data-protect");
      }).slice(0, 40);
      const inside = (list: Element[], el: Element) => list.findIndex((item) => item === el || el.contains(item));
      const collisions: { text: string; object: string; kind: string; ratio: number; image: boolean; intentional: boolean }[] = [];
      for (const t of textNodes) {
        const okText = overlapOk(t.el);
        for (const obj of objects) {
          if (obj.contains(t.el) || t.el.contains(obj)) continue;
          const ob = obj.getBoundingClientRect();
          let tested = 0, hits = 0, above = 0;
          for (const line of t.lines) {
            const x0 = Math.max(line.left, ob.left), x1 = Math.min(line.right, ob.right), y0 = Math.max(line.top, ob.top), y1 = Math.min(line.bottom, ob.bottom);
            if (x1 - x0 < 3 || y1 - y0 < 3) continue;
            for (let gx = 0; gx < 4; gx += 1) for (let gy = 0; gy < 3; gy += 1) {
              const stack = document.elementsFromPoint(x0 + ((gx + 0.5) / 4) * (x1 - x0), y0 + ((gy + 0.5) / 3) * (y1 - y0));
              tested += 1;
              const io = inside(stack, obj);
              if (io < 0) continue;
              hits += 1;
              const it = inside(stack, t.el);
              if (it < 0 || io < it) above += 1;
            }
          }
          if (!tested || hits / tested < 0.25) continue;
          const name = nameOf(obj);
          const okObj = overlapOk(obj);
          collisions.push({ text: texts[t.index]!.text.slice(0, 60), object: name, kind: above > hits / 2 ? "objeto_sobre_texto" : "texto_sobre_objeto", ratio: Math.round((hits / tested) * 100) / 100,
            image: obj instanceof HTMLImageElement, intentional: okText.includes("*") || okText.includes(name) || okObj.includes("*") || okObj.includes("texto") });
          if (collisions.length >= 30) break;
        }
      }
      // Área protegida (produto, rosto, tela, logo) coberta por outro objeto que não é texto (texto já foi medido acima).
      const occlusions: { area: string; by: string; ratio: number; intentional: boolean }[] = [];
      for (const area of Array.from(host.querySelectorAll("[data-protect]"))) {
        const ab = area.getBoundingClientRect();
        if (ab.width < 8 || ab.height < 8) continue;
        const by = new Map<string, number>();
        let present = 0;
        for (let gx = 0; gx < 6; gx += 1) for (let gy = 0; gy < 6; gy += 1) {
          const stack = document.elementsFromPoint(ab.left + ((gx + 0.5) / 6) * ab.width, ab.top + ((gy + 0.5) / 6) * ab.height);
          const ia = inside(stack, area);
          if (ia < 0) continue;
          present += 1;
          const top = stack.slice(0, ia).find((el) => host.contains(el) && !area.contains(el) && !el.contains(area) && !textNodes.some((t) => t.el === el || t.el.contains(el)));
          if (!top) continue;
          const owner = objects.find((obj) => obj === top || obj.contains(top));
          const name = owner ? nameOf(owner) : (top.getAttribute("data-el") ?? top.tagName.toLowerCase());
          by.set(name, (by.get(name) ?? 0) + 1);
        }
        const okArea = overlapOk(area);
        for (const [name, count] of by) if (present && count / present >= 0.12) occlusions.push({ area: nameOf(area), by: name, ratio: Math.round((count / present) * 100) / 100, intentional: okArea.includes("*") || okArea.includes(name) || objects.some((obj) => nameOf(obj) === name && (overlapOk(obj).includes("*") || overlapOk(obj).includes(nameOf(area)))) });
      }
      console.log(`VORIX_ART ${JSON.stringify({ frame, texts, images, protectedAreas, objects: objects.map((el) => ({ name: nameOf(el), box: rel(el.getBoundingClientRect()) })).slice(0, 30), collisions, occlusions })}`);
    };
    Promise.all(Array.from(host.querySelectorAll("img")).map((img) => (img.complete ? Promise.resolve() : new Promise((ok) => { img.onload = ok; img.onerror = ok; }))))
      .then(() => { try { measure(); } finally { finish(); } });
  }, [handle, frame]);
  return null;
};

const Root: React.FC = () => {
  const root = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  return (
    <>
      <FontsLoader onReady={() => setReady(true)} />
      <div ref={root} style={{ position: "absolute", inset: 0, width: WIDTH, height: HEIGHT, overflow: "hidden" }}>{ready ? <Art /> : null}</div>
      {ready ? (MODE === "art" ? <Probe root={root} /> : <CaptureModes root={root} />) : null}
    </>
  );
};

const SCREENS = Math.max(1, ((BRIEF as unknown as { screens?: unknown[] }).screens ?? [0]).length);
registerRoot(() => <Composition id="Art" component={Root} durationInFrames={SCREENS} fps={30} width={WIDTH} height={HEIGHT} />);
