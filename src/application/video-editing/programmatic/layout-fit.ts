/**
 * AJUSTE GEOMÉTRICO DETERMINÍSTICO (11/12/2026, sem IA): corrige pelo CÓDIGO os defeitos que o controle técnico mede no
 * DOM renderizado — texto nas zonas da interface (Reels/TikTok/Shorts), fora do quadro, menor que o mínimo e com pouco
 * contraste sobre fundo sólido. Na PBC-029 a refação gastou 2 rodadas de IA (~US$ 2) só para achar o tamanho da roleta.
 *
 * Como funciona:
 * - a sonda da raiz do kit grava, para cada texto, o CAMINHO no DOM (`p`, índices dos ancestrais a partir da raiz);
 * - para cada cena com defeito, o GRUPO a ajustar = ancestral comum dos textos com defeito (a roleta inteira, não um
 *   rótulo solto); a caixa do grupo = união de TODOS os textos sob esse ancestral na cena (giro incluso);
 * - escala mínima que cabe na área segura e escala mínima que leva a fonte ao corpo recomendado → se o intervalo existe,
 *   escolhe a mais próxima de 1 (mudar o mínimo) e desloca o grupo para dentro da área segura sem cobrir outro texto;
 * - a raiz do kit aplica `scale`/`translate` (propriedades CSS próprias: compõem com o `transform` da IA, ex. rotação);
 * - contraste: cor do texto × bloco sólido logo abaixo dele (mesma sonda); troca para branco ou tinta da marca.
 * Sem solução geométrica = diagnóstico (nunca inventa; quem decide gastar IA é a pessoa).
 */
import { MIN_FONT_PX, SAFE_AREA, type LayoutImage, type LayoutItem, type LayoutSample } from "./render-review.js";

export type GeometryFit = { kind: "geometry"; from: number; to: number; texts: string[]; depth: number; scale: number; cx: number; cy: number; dx: number; dy: number;
  /** Ancoragem por IMAGEM (aparelho/mockup cortado): arquivos da imagem e quantos níveis acima dela está a moldura. */
  imgs?: string[]; up?: number };
/** O que o ajuste trata além do padrão (área segura, fonte, contraste). Só na REFAÇÃO pedida — nunca às cegas na produção. */
export type FitOptions = { brandInk?: string; /** aparelho/imagem cortada pela borda do quadro */ media?: boolean; /** texto cortado pelo próprio contêiner */ clipText?: boolean };
export type ContrastFit = { kind: "contrast"; from: number; to: number; texts: string[]; color: string };
export type LayoutFit = GeometryFit | ContrastFit;
export type FitPlan = { fits: LayoutFit[]; fixed: string[]; unresolved: string[] };
type Box = { x: number; y: number; w: number; h: number };
type Span = { start: number; end: number };
/** Item da sonda com o caminho no DOM (índices a partir da raiz). */
export type PathItem = LayoutItem & { p?: string; color?: string };

const W = 1080, H = 1920, TOL = 6;
export const SAFE_RECT = { x0: SAFE_AREA.side * W, x1: (1 - SAFE_AREA.side) * W, y0: SAFE_AREA.top * H, y1: (1 - SAFE_AREA.bottom) * H };
const RAIL = { x: SAFE_AREA.rightRail.x * W, y0: SAFE_AREA.rightRail.from * H, y1: SAFE_AREA.rightRail.to * H };
/** Corpo-alvo ao aumentar texto pequeno (o controle reprova < 28 e alerta < 36). */
export const FIT_FONT_TARGET = MIN_FONT_PX.warn;
/** Contraste mínimo (WCAG AA para texto grande). */
export const MIN_CONTRAST = 3;
const norm = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();
const visibleBox = (i: LayoutItem): Box => (i.visible && i.visible.w > 0 && i.visible.h > 0 ? i.visible : i);
const union = (a: Box | undefined, b: Box): Box => (!a ? { ...b } : { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.max(a.x + a.w, b.x + b.w) - Math.min(a.x, b.x), h: Math.max(a.y + a.h, b.y + b.h) - Math.min(a.y, b.y) });
const intersects = (a: Box, b: Box, pad = 8) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
const shown = (i: LayoutItem) => i.o >= 0.6 && i.w > 2 && i.h > 2 && (i.vis ?? 1) > 0.05 && /[\p{L}\p{N}]/u.test(i.text);

/** Zona da interface ocupada pela caixa (mesmas regras do controle técnico). null = área segura. */
export function zoneOfBox(b: Box): string | null {
  if (b.y < SAFE_RECT.y0 - TOL) return "topo";
  if (b.y + b.h > SAFE_RECT.y1 + TOL) return "base";
  if (b.x < SAFE_RECT.x0 - TOL || b.x + b.w > SAFE_RECT.x1 + TOL) return "lateral";
  if (b.x + b.w > RAIL.x + TOL && b.y + b.h > RAIL.y0 && b.y < RAIL.y1) return "coluna de botões";
  return null;
}

/** Ancestral comum (prefixo de caminho) de vários caminhos "0.2.1". */
export function commonPath(paths: readonly string[]): string {
  if (!paths.length) return "";
  const parts = paths.map((p) => p.split("."));
  const out: string[] = [];
  for (let i = 0; i < parts[0]!.length; i += 1) { const v = parts[0]![i]!; if (parts.every((p) => p[i] === v)) out.push(v); else break; }
  return out.join(".");
}
const under = (path: string | undefined, prefix: string) => Boolean(path) && (prefix === "" || path === prefix || path!.startsWith(`${prefix}.`));

/** Escala s ∈ [lo, hi] e deslocamento para a caixa U (escalada em torno do centro) ficar na área segura sem cobrir outros. */
function placeGroup(U: Box, s: number, others: readonly Box[][]): { dx: number; dy: number } | null {
  const w = U.w * s, h = U.h * s, cx = U.x + U.w / 2, cy = U.y + U.h / 2;
  const x0 = cx - w / 2, y0 = cy - h / 2;
  // Limites horizontais: área segura; se a faixa vertical encosta na coluna de botões, a borda direita vai até ela.
  const fits = (dx: number, dy: number) => {
    const b = { x: x0 + dx, y: y0 + dy, w, h };
    if (zoneOfBox(b)) return false;
    return others.every((sample) => sample.every((o) => !intersects(b, o)));
  };
  const xs: number[] = [], ys: number[] = [];
  const clampShift = (v0: number, size: number, lo: number, hi: number) => (size > hi - lo ? null : v0 < lo ? lo - v0 : v0 + size > hi ? hi - (v0 + size) : 0);
  const baseDx = clampShift(x0, w, SAFE_RECT.x0, SAFE_RECT.x1), baseDy = clampShift(y0, h, SAFE_RECT.y0, SAFE_RECT.y1);
  if (baseDx === null || baseDy === null) return null;
  // Candidatos: o mínimo deslocamento e alternativas para fugir da coluna de botões (subir ou recuar) e de outros textos.
  xs.push(baseDx, RAIL.x - (x0 + w) - 2);
  ys.push(baseDy, RAIL.y0 - (y0 + h) - 2);
  for (const sample of others) for (const o of sample) { ys.push(o.y + o.h + 10 - y0, o.y - 10 - (y0 + h)); xs.push(o.x + o.w + 10 - x0, o.x - 10 - (x0 + w)); }
  const cands = xs.flatMap((dx) => ys.map((dy) => ({ dx, dy }))).sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy));
  for (const c of cands) if (fits(c.dx, c.dy)) return { dx: Math.round(c.dx), dy: Math.round(c.dy) };
  return null;
}

/** Contraste WCAG entre duas cores CSS rgb()/rgba(). null = cor ilegível. */
export function contrastRatio(a: string, b: string): number | null {
  const rgb = (c: string) => {
    const h = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c.trim());
    if (h) { const x = h[1]!.length === 3 ? h[1]!.split("").map((d) => d + d).join("") : h[1]!; return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16)); }
    const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return null; const v = m[1]!.split(",").map((x) => parseFloat(x)); return v.length >= 3 ? v.slice(0, 3) : null;
  };
  const lum = (v: number[]) => { const [r, g, bl] = v.map((x) => { const c = x / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!; };
  const A = rgb(a), B = rgb(b);
  if (!A || !B) return null;
  const la = lum(A), lb = lum(B);
  return +((Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)).toFixed(2);
}

/** Fundo SÓLIDO medido logo abaixo do texto (bloco opaco com z menor que cubra o centro do texto; imagem por cima = desconhecido). */
function backgroundOf(i: PathItem, s: LayoutSample): string | null {
  const cx = i.x + i.w / 2, cy = i.y + i.h / 2, z = i.z ?? Infinity;
  const covers = (b: Box) => cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h;
  const block = (s.blocks ?? []).filter((b) => (b.z ?? -1) < z && covers(b) && b.color).sort((a, b) => (b.z ?? 0) - (a.z ?? 0))[0];
  const img = (s.imgs ?? []).filter((m) => (m.z ?? -1) < z && covers(m.clip ?? m)).sort((a, b) => (b.z ?? 0) - (a.z ?? 0))[0];
  if (!block || (img && (img.z ?? 0) > (block.z ?? 0))) return null;
  return block.color ?? null;
}

/**
 * Planeja o ajuste das cenas com defeito medido. `brandInk` = cor de texto escura da marca (contraste em fundo claro).
 * Devolve ajustes (somados aos anteriores) + o que foi corrigido + o que NÃO tem solução geométrica (diagnóstico).
 */
export function planLayoutFit(layout: readonly LayoutSample[] | undefined, scenes: readonly Span[], previous: readonly LayoutFit[] = [], opts: FitOptions = {}): FitPlan {
  const fits: LayoutFit[] = [...previous], fixed: string[] = [], unresolved: string[] = [];
  if (!layout?.length) return { fits, fixed, unresolved: ["layout não medido: sem ajuste geométrico"] };
  const windows = scenes.length ? scenes : [{ start: 0, end: Infinity }];
  windows.forEach((win, si) => {
    const samples = layout.filter((s) => s.t >= win.start && s.t < win.end);
    if (!samples.length) return;
    const label = `cena ${si + 1} (${win.start.toFixed(1)}–${win.end.toFixed(1)} s)`;
    // 1) Defeitos geométricos: zona/fora do quadro (persistente ≥ 2 amostras) e fonte abaixo do mínimo.
    const zoneHits = new Map<string, number>(), small = new Set<string>();
    for (const s of samples) for (const i of (s.items as PathItem[]).filter(shown)) {
      const z = zoneOfBox(visibleBox(i));
      if (z) zoneHits.set(norm(i.text), (zoneHits.get(norm(i.text)) ?? 0) + 1);
      if (i.text.trim().length >= 3 && i.fs < MIN_FONT_PX.fail) small.add(norm(i.text));
    }
    const targets = new Set([...[...zoneHits].filter(([, n]) => n >= 2).map(([t]) => t), ...small]);
    const pathsOf = (set: ReadonlySet<string>) => samples.flatMap((s) => (s.items as PathItem[]).filter((i) => shown(i) && set.has(norm(i.text)) && i.p).map((i) => i.p!));
    // Grupo: ancestral comum dos textos com defeito (a roleta inteira). Se o comum for a raiz ou a cena inteira (textos em
    // blocos diferentes), cada texto vira o seu próprio grupo — nunca escala o quadro todo (mostraria a borda).
    const groups: Set<string>[] = [];
    if (targets.size) {
      const all = pathsOf(targets);
      const common = commonPath([...new Set(all)]);
      if (all.length && common.split(".").filter(Boolean).length >= 2) groups.push(targets);
      else for (const t of targets) groups.push(new Set([t]));
    }
    for (const gTargets of groups) {
      const paths = pathsOf(gTargets);
      if (!paths.length) { unresolved.push(`${label}: texto com defeito sem caminho no DOM (sonda antiga) — sem ajuste geométrico`); continue; }
      {
        const group = commonPath([...new Set(paths)]);
        if (group.split(".").filter(Boolean).length < 2) { unresolved.push(`${label}: "${[...gTargets][0]}" está na raiz da composição — sem bloco próprio para ajustar`); continue; }
        let U: Box | undefined; let minFs = Infinity;
        const others: Box[][] = [];
        const groupTexts = new Set<string>();
        for (const s of samples) {
          const vis = (s.items as PathItem[]).filter(shown);
          const inG = vis.filter((i) => under(i.p, group)), outG = vis.filter((i) => !under(i.p, group));
          for (const i of inG) { U = union(U, i); if (i.text.trim().length >= 3) minFs = Math.min(minFs, i.fs); groupTexts.add(i.text.replace(/\s+/g, " ").trim()); }
          others.push(outG.map((i) => ({ ...visibleBox(i) })));
        }
        if (!U) unresolved.push(`${label}: grupo sem caixa medida`);
        else {
          const hiFit = Math.min((SAFE_RECT.x1 - SAFE_RECT.x0) / U.w, (SAFE_RECT.y1 - SAFE_RECT.y0) / U.h);
          const loFont = Number.isFinite(minFs) ? MIN_FONT_PX.fail / minFs : 0;
          const wantFont = Number.isFinite(minFs) ? FIT_FONT_TARGET / minFs : 0;
          if (loFont > hiFit + 1e-6) unresolved.push(`${label}: o grupo (${Math.round(U.w)}×${Math.round(U.h)} px, menor texto ${Math.round(minFs)} px) não cabe na área segura com texto de ${MIN_FONT_PX.fail} px — precisa mudar a composição (menos texto ou outra disposição)`);
          else {
            // Escala mais próxima de 1 dentro do intervalo; texto pequeno sobe até o recomendado se couber.
            const lo = Math.max(loFont, Math.min(wantFont, hiFit)), hi = Math.min(hiFit, Math.max(1, lo));
            const options = [...new Set([Math.min(hi, Math.max(lo, 1)), hi, lo, (lo + hi) / 2].map((v) => +v.toFixed(3)))].filter((v) => v >= lo - 1e-6 && v <= hiFit + 1e-6);
            let placed: { s: number; dx: number; dy: number } | null = null;
            for (const s of options) { const d = placeGroup(U, s, others); if (d) { placed = { s, ...d }; break; } }
            // Sem lugar livre na escala mínima de mudança: reduz em passos até o PISO da fonte (28 px), não só até o recomendado.
            for (let s = Math.min(hi, 1); !placed && s >= Math.max(loFont, 0.3) - 1e-6; s -= 0.04) { const d = placeGroup(U, s, others); if (d) placed = { s: +s.toFixed(3), ...d }; }
            if (!placed) unresolved.push(`${label}: não há posição livre na área segura para o grupo sem cobrir outro texto da cena`);
            else {
              const depth = group === "" ? 0 : group.split(".").length;
              fits.push({ kind: "geometry", from: +win.start.toFixed(2), to: Number.isFinite(win.end) ? +win.end.toFixed(2) : 9999, texts: [...gTargets].slice(0, 12), depth, scale: placed.s, cx: Math.round(U.x + U.w / 2), cy: Math.round(U.y + U.h / 2), dx: placed.dx, dy: placed.dy });
              fixed.push(`${label}: grupo de ${groupTexts.size} texto(s) ${placed.s === 1 ? "" : `escala ${placed.s} `}deslocado ${placed.dx},${placed.dy} px (${[...gTargets].slice(0, 3).map((t) => `"${t}"`).join(", ")})`);
            }
          }
        }
      }
    }
    // 2) Contraste sobre fundo sólido medido (texto que persiste ≥ 2 amostras com contraste < 3:1).
    const low = new Map<string, { n: number; bg: string; color: string }>();
    for (const s of samples) for (const i of (s.items as PathItem[]).filter(shown)) {
      if (!i.color) continue;
      const bg = backgroundOf(i, s);
      const ratio = bg ? contrastRatio(i.color, bg) : null;
      if (ratio !== null && ratio < MIN_CONTRAST) { const k = norm(i.text); const r = low.get(k) ?? { n: 0, bg: bg!, color: i.color }; r.n += 1; low.set(k, r); }
    }
    for (const [text, r] of low) {
      if (r.n < 2) continue;
      const choices = ["rgb(255, 255, 255)", ...(opts.brandInk ? [opts.brandInk] : []), "rgb(17, 17, 17)"].map((c) => ({ c, k: contrastRatio(c, r.bg) ?? 0 })).sort((a, b) => b.k - a.k);
      const best = choices[0]!;
      if (best.k < 4.5) { unresolved.push(`${label}: "${text}" com contraste baixo e nenhuma cor do kit chega a 4,5:1 sobre ${r.bg}`); continue; }
      fits.push({ kind: "contrast", from: +win.start.toFixed(2), to: Number.isFinite(win.end) ? +win.end.toFixed(2) : 9999, texts: [text], color: best.c });
      fixed.push(`${label}: "${text}" de ${r.color} para ${best.c} (contraste ${contrastRatio(r.color, r.bg)} → ${best.k}:1 sobre ${r.bg})`);
    }
    if (opts.clipText) planClippedText(samples, win, label, fits, fixed, unresolved);
    if (opts.media) planCutMedia(samples, win, label, fits, fixed, unresolved);
  });
  return { fits, fixed, unresolved };
}

const FRAME_MARGIN = 24;
const area = (b: Box) => Math.max(0, b.w) * Math.max(0, b.h);
const inFrameShare = (b: Box) => { const w = Math.min(W, b.x + b.w) - Math.max(0, b.x), h = Math.min(H, b.y + b.h) - Math.max(0, b.y); return area(b) > 0 ? Math.max(0, w) * Math.max(0, h) / area(b) : 1; };
/** Imagem que é FUNDO (desfocada ou ocupando quase todo o quadro): nunca é "aparelho cortado". */
const isBackdrop = (m: LayoutImage) => (m.blur ?? 0) >= 12 || area(m.dev ?? m) >= 0.6 * W * H;

/**
 * APARELHO/IMAGEM CORTADA PELA BORDA DO QUADRO (12/12/2026, PBC-029: "celular cortado no final"). Geometria medida: a
 * moldura do aparelho (caixa inteira, sem recorte) passa da borda do quadro em ≥ 2 amostras com a peça PARADA (não é
 * entrada/saída animada). Ajuste: a menor redução (≥ 0,6) e o menor deslocamento que põem a moldura inteira no quadro
 * (margem 24 px) sem cobrir texto fora dela. Sem solução = diagnóstico.
 */
function planCutMedia(samples: readonly LayoutSample[], win: Span, label: string, fits: LayoutFit[], fixed: string[], unresolved: string[]) {
  const bySrc = new Map<string, { boxes: Box[]; up: number; p?: string }>();
  for (const s of samples) for (const m of s.imgs ?? []) {
    if (m.o < 0.6 || isBackdrop(m)) continue;
    const box = m.dev ?? m;
    const share = inFrameShare(box);
    if (share >= 0.97 || share < 0.35) continue;
    const e = bySrc.get(m.src) ?? { boxes: [], up: m.dev?.up ?? 0, ...(m.dev?.p ?? m.p ? { p: m.dev?.p ?? m.p } : {}) };
    e.boxes.push({ x: box.x, y: box.y, w: box.w, h: box.h }); bySrc.set(m.src, e);
  }
  for (const [src, e] of bySrc) {
    if (e.boxes.length < 2) continue;
    const moved = Math.max(...e.boxes.map((b) => Math.hypot(b.x - e.boxes[0]!.x, b.y - e.boxes[0]!.y)));
    if (moved > 60) { unresolved.push(`${label}: "${src}" sai do quadro em movimento (entrada/saída animada) — sem ajuste geométrico`); continue; }
    let U: Box | undefined; for (const b of e.boxes) U = union(U, b);
    const share = Math.min(...e.boxes.map(inFrameShare));
    const s = +Math.min(1, (W - 2 * FRAME_MARGIN) / U!.w, (H - 2 * FRAME_MARGIN) / U!.h).toFixed(3);
    if (s < 0.6) { unresolved.push(`${label}: "${src}" (${Math.round(U!.w)}×${Math.round(U!.h)} px) só caberia no quadro reduzido abaixo de 60% — precisa mudar a composição`); continue; }
    const w = U!.w * s, h = U!.h * s, cx = U!.x + U!.w / 2, cy = U!.y + U!.h / 2, x0 = cx - w / 2, y0 = cy - h / 2;
    const clamp = (v0: number, size: number, max: number) => (v0 < FRAME_MARGIN ? FRAME_MARGIN - v0 : v0 + size > max - FRAME_MARGIN ? max - FRAME_MARGIN - (v0 + size) : 0);
    const dx = Math.round(clamp(x0, w, W)), dy = Math.round(clamp(y0, h, H));
    const moved2 = { x: x0 + dx, y: y0 + dy, w, h };
    // Texto que NÃO é do aparelho e que a nova caixa passaria a cobrir = diagnóstico (nunca esconde texto).
    const covered = samples.flatMap((sm) => (sm.items as PathItem[]).filter((i) => shown(i) && !(e.p && under(i.p, e.p)) && !intersects(i, U!, 0) && intersects(i, moved2, 0)).map((i) => i.text));
    if (covered.length) { unresolved.push(`${label}: trazer "${src}" para dentro do quadro cobriria o texto "${covered[0]}" — precisa mudar a composição`); continue; }
    fits.push({ kind: "geometry", from: +win.start.toFixed(2), to: Number.isFinite(win.end) ? +win.end.toFixed(2) : 9999, texts: [], imgs: [src], up: e.up, depth: 0, scale: s, cx: Math.round(cx), cy: Math.round(cy), dx, dy });
    fixed.push(`${label}: aparelho/imagem "${src}" ${Math.round((1 - share) * 100)}% fora do quadro → ${s === 1 ? "" : `escala ${s} `}deslocado ${dx},${dy} px (inteiro no quadro)`);
  }
}

/**
 * TEXTO CORTADO PELO PRÓPRIO CONTÊINER (overflow/clip-path), parado ≥ 3 amostras (≥ 1 s — revelação por máscara é
 * passageira). Ajuste: reduz o texto até caber na parte visível, sem passar do piso de 28 px. Letreiro gigante de fundo
 * (> 160 px) é recurso gráfico e fica de fora.
 */
function planClippedText(samples: readonly LayoutSample[], win: Span, label: string, fits: LayoutFit[], fixed: string[], unresolved: string[]) {
  const hits = new Map<string, { n: number; i: PathItem }>();
  for (const s of samples) for (const i of (s.items as PathItem[]).filter(shown)) {
    const v = i.vis ?? 1;
    if (v >= 0.95 || v < 0.2 || !i.visible || i.fs > 160 || i.text.trim().length < 3 || zoneOfBox(i)) continue;
    const k = norm(i.text); const h = hits.get(k) ?? { n: 0, i }; h.n += 1; hits.set(k, h);
  }
  for (const [text, { n, i }] of hits) {
    if (n < 3) continue;
    const v = i.visible!;
    const s = +Math.min(1, v.w / Math.max(1, i.w), v.h / Math.max(1, i.h)).toFixed(3);
    if (i.fs * s < MIN_FONT_PX.fail) { unresolved.push(`${label}: "${text}" cortado pelo contêiner; para caber ficaria com ${Math.round(i.fs * s)} px (< ${MIN_FONT_PX.fail}) — precisa mudar a composição`); continue; }
    if (!i.p) { unresolved.push(`${label}: "${text}" cortado sem caminho no DOM — sem ajuste`); continue; }
    const cx = i.x + i.w / 2, cy = i.y + i.h / 2;
    fits.push({ kind: "geometry", from: +win.start.toFixed(2), to: Number.isFinite(win.end) ? +win.end.toFixed(2) : 9999, texts: [i.text], depth: i.p.split(".").length, scale: s, cx: Math.round(cx), cy: Math.round(cy), dx: Math.round(v.x + v.w / 2 - cx), dy: Math.round(v.y + v.h / 2 - cy) });
    fixed.push(`${label}: "${text}" cortado pelo contêiner (${Math.round((i.vis ?? 1) * 100)}% visível) → escala ${s}`);
  }
}

/**
 * DIAGNÓSTICO MEDIDO (sem ajuste — mudança artística é da pessoa/IA): imagem ampliada além do arquivo (perde nitidez),
 * fundo com desfoque, o mesmo material ou texto repetido em ≥ 3 cenas, e — quando o ajuste não trata — aparelho cortado
 * e texto cortado pelo contêiner. Vai no pedido da edição (a IA não precisa procurar) e nas notas. Puro.
 */
export function layoutDiagnostics(layout: readonly LayoutSample[] | undefined, scenes: readonly Span[]): string[] {
  if (!layout?.length) return [];
  const out: string[] = [];
  const windows = scenes.length ? scenes : [{ start: 0, end: Infinity }];
  const srcScenes = new Map<string, Set<number>>(), textScenes = new Map<string, Set<number>>();
  windows.forEach((win, si) => {
    const samples = layout.filter((s) => s.t >= win.start && s.t < win.end);
    const label = `cena ${si + 1}`;
    const upscaled = new Map<string, number>(), blurred = new Map<string, number>();
    for (const s of samples) {
      for (const m of s.imgs ?? []) {
        if (m.o < 0.6) continue;
        if (area(m) >= 0.05 * W * H) { const set = srcScenes.get(m.src) ?? new Set(); set.add(si + 1); srcScenes.set(m.src, set); }
        if ((m.blur ?? 0) >= 12 && area(m.clip ?? m) >= 0.5 * W * H) blurred.set(m.src, m.blur!);
        if (!m.blur && m.nw && m.nh && area(m.clip ?? m) >= 0.2 * W * H) { const k = Math.max(m.w / m.nw, m.h / m.nh); if (k > 1.6) upscaled.set(m.src, Math.max(upscaled.get(m.src) ?? 0, k)); }
      }
      for (const i of (s.items as PathItem[]).filter(shown)) if (i.text.trim().length >= 4) { const k = norm(i.text); const set = textScenes.get(k) ?? new Set(); set.add(si + 1); textScenes.set(k, set); }
    }
    for (const [src, k] of upscaled) out.push(`${label}: "${src}" ampliada ${k.toFixed(1)}× o tamanho do arquivo (perde nitidez)`);
    for (const [src, b] of blurred) out.push(`${label}: fundo "${src}" com desfoque de ${b} px (escolha da composição)`);
    const cut: string[] = [], unresolvedCut: string[] = [];
    planCutMedia(samples, win, label, [], cut, unresolvedCut);
    planClippedText(samples, win, label, [], cut, unresolvedCut);
    out.push(...cut.map((c) => c.replace(/ → .*$/, "")), ...unresolvedCut);
  });
  for (const [src, set] of srcScenes) if (set.size >= 3) out.push(`material "${src}" aparece em ${set.size} cenas (${[...set].join(", ")})`);
  for (const [t, set] of textScenes) if (set.size >= 3) out.push(`texto "${t}" aparece em ${set.size} cenas (${[...set].join(", ")})`);
  return out;
}

/** Os defeitos que o ajuste geométrico trata continuam no layout? (zonas, fora do quadro, fonte, contraste) */
export function layoutDefects(layout: readonly LayoutSample[] | undefined, scenes: readonly Span[], opts: FitOptions = {}): string[] {
  const plan = planLayoutFit(layout, scenes, [], { ...(opts.media ? { media: true } : {}), ...(opts.clipText ? { clipText: true } : {}) });
  return [...plan.fixed.map((f) => `pendente: ${f}`), ...plan.unresolved.filter((u) => !/layout não medido/.test(u))];
}

/** Módulo do kit com os ajustes (lib/vorix/fit.ts). Vazio = nenhum ajuste. */
export function fitModule(fits: readonly LayoutFit[]): string {
  return `// Gerado pelo sistema: ajustes geométricos e de contraste MEDIDOS (sem IA). Aplicados pela raiz do kit.\nexport type Fit = { kind: "geometry" | "contrast"; from: number; to: number; texts: string[]; depth?: number; scale?: number; cx?: number; cy?: number; dx?: number; dy?: number; color?: string; imgs?: string[]; up?: number };\nexport const FITS: readonly Fit[] = ${JSON.stringify(fits)};\n`;
}

/** Quadros da VERIFICAÇÃO antes do render completo: grade de 0,5 s (no máx. `max` quadros), em frames. */
export function gridFrames(seconds: number, fps = 30, max = 40): number[] {
  const step = Math.max(0.5, seconds / max), out: number[] = [];
  for (let t = 0.25; t < seconds - 0.05 && out.length < max; t += step) out.push(Math.round(t * fps));
  return out;
}

export type FitPassResult<R> = { fits: LayoutFit[]; fixed: string[]; unresolved: string[]; before: number; after: number; applied: boolean; renders: number; result?: R };
/**
 * UMA rodada de ajuste determinístico (sem IA): mede → planeja → mede de novo com o ajuste → fica só se REDUZIU os defeitos.
 * `measure(fits)` renderiza (prévia ou final) com os ajustes dados e devolve o layout medido. `first` = medição já feita.
 * No máximo 2 renders; nunca chama IA. O que não tem solução vira diagnóstico (`unresolved`).
 */
export async function fitPass<R extends { layout?: readonly LayoutSample[] }>(o: { scenes: readonly Span[]; fits: readonly LayoutFit[]; brandInk?: string; media?: boolean; clipText?: boolean; measure: (fits: readonly LayoutFit[]) => Promise<R | null> }, first?: R): Promise<FitPassResult<R>> {
  let renders = 0;
  const r0 = first ?? (renders += 1, await o.measure(o.fits));
  const base = { fits: [...o.fits], fixed: [] as string[], renders, ...(r0 ? { result: r0 } : {}) };
  if (!r0?.layout?.length) return { ...base, unresolved: ["layout não medido: sem ajuste geométrico"], before: 0, after: 0, applied: false };
  const extra = { ...(o.media ? { media: true } : {}), ...(o.clipText ? { clipText: true } : {}) };
  const pending = (l: readonly LayoutSample[] | undefined) => layoutDefects(l, o.scenes, extra);
  const before = pending(r0.layout).length;
  if (!before) return { ...base, unresolved: [], before, after: 0, applied: false };
  const plan = planLayoutFit(r0.layout, o.scenes, o.fits, { ...(o.brandInk ? { brandInk: o.brandInk } : {}), ...extra });
  if (plan.fits.length === o.fits.length) return { ...base, unresolved: plan.unresolved, before, after: before, applied: false };
  renders += 1;
  const r1 = await o.measure(plan.fits);
  const left = r1?.layout?.length ? pending(r1.layout) : null;
  if (r1 && left && left.length < before) return { fits: plan.fits, fixed: plan.fixed, unresolved: left, before, after: left.length, applied: true, renders, result: r1 };
  return { ...base, renders, unresolved: [`o ajuste medido não reduziu os defeitos (${before} → ${left ? left.length : "não medido"}); mantido o anterior`, ...plan.unresolved], before, after: left ? left.length : before, applied: false };
}
