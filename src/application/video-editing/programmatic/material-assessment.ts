/**
 * INTELIGÊNCIA DE MATERIAIS (01/12/2026): antes de dirigir, medir o que existe. A partir de medidas de pixel (sem IA)
 * classifica variedade, resolução, nitidez, enquadramento, margem de movimento, recorte, composição em camadas,
 * diversidade de cenas e filmagens — e diz qual LINGUAGEM é honesta com esse material e o que fotografar/filmar para
 * subir de patamar. Nunca promete o que o pixel não sustenta: "camadas" de uma base idêntica são troca de elemento 2D,
 * não parallax; recorte só com fundo uniforme medido.
 */
export type ImageFeatures = {
  id: string; width: number; height: number;
  /** Variância do Laplaciano (cinza, 512 px): nitidez. */
  sharpness: number;
  /** Desvio padrão da luminância na borda (4%): fundo liso → recortável. */
  borderStd: number;
  /** Hash perceptual (64 bits em hex). */
  dhash: string;
  /** Fração do quadro ocupada pelo que difere da borda (enquadramento: produto pequeno × cheio). */
  subjectFill: number;
};
/** Relação medida entre duas imagens do mesmo tamanho: fração diferente FORA da região que muda. */
export type SharedBase = { a: string; b: string; region: { x: number; y: number; w: number; h: number }; outsideDiff: number };
export type VideoFeatures = { id: string; width: number; height: number; seconds: number };

export const MATERIAL_LIMITS = {
  minVerticalWidth: 1080, sharp: 120, bgUniform: 7, duplicateBits: 6, sharedBaseOutside: 0.02, sharedRegionMax: 0.4,
  /** Zoom de câmera sem ampliar além da resolução nativa num quadro 1080×1920. */
  motionScale: 1.15,
} as const;

const hamming = (a: string, b: string) => { let d = 0; for (let i = 0; i < a.length; i += 1) { let x = parseInt(a[i]!, 16) ^ parseInt(b[i]!, 16); while (x) { d += x & 1; x >>= 1; } } return d; };

export type MaterialAssessment = {
  images: number; videos: number;
  resolution: { belowVertical: string[]; minWidth: number };
  sharpness: { soft: string[] };
  duplicates: string[][];
  /** Grupos com a MESMA base (fotos idênticas fora de uma região): camadas possíveis, por troca de elemento 2D. */
  sharedBase: { ids: string[]; region: SharedBase["region"] }[];
  cutout: string[];
  /** Imagens realmente diferentes (duplicatas e mesma base contam como uma cena). */
  distinctScenes: number;
  motionHeadroom: { ok: string[]; tight: string[] };
  framing: { tight: number; loose: number };
  capabilities: { layers: string; cutout: string; camera: string; footage: string; parallax: string };
  language: { recommended: string[]; avoid: string[] };
  shoots: string[];
};

export function assessMaterials(images: readonly ImageFeatures[], pairs: readonly SharedBase[], videos: readonly VideoFeatures[] = []): MaterialAssessment {
  const L = MATERIAL_LIMITS;
  const ids = images.map((i) => i.id);
  // Grupos: duplicata perceptual OU mesma base (union-find).
  const parent = new Map(ids.map((i) => [i, i]));
  const find = (x: string): string => (parent.get(x) === x ? x : (parent.set(x, find(parent.get(x)!)), parent.get(x)!));
  const union = (a: string, b: string) => parent.set(find(a), find(b));
  // Duplicata = a MESMA imagem (diferença medida desprezível); o hash perceptual só decide entre tamanhos diferentes —
  // ele não enxerga a estampa no peito, então mesma pose com outra estampa NÃO é duplicata (é "mesma base").
  const dups: string[][] = [];
  const pairOf = (a: string, b: string) => pairs.find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));
  for (let i = 0; i < images.length; i += 1) for (let j = i + 1; j < images.length; j += 1) {
    const A = images[i]!, B = images[j]!, pr = pairOf(A.id, B.id);
    const same = pr ? pr.region.w * pr.region.h <= 0.01 && pr.outsideDiff <= L.sharedBaseOutside : hamming(A.dhash, B.dhash) <= 2;
    if (same) { dups.push([A.id, B.id]); union(A.id, B.id); }
  }
  const isDup = (p: SharedBase) => dups.some(([a, b]) => (a === p.a && b === p.b) || (a === p.b && b === p.a));
  const shared = pairs.filter((p) => !isDup(p) && p.outsideDiff <= L.sharedBaseOutside && (p.region.w * p.region.h) <= L.sharedRegionMax && p.region.w * p.region.h > 0.01);
  const baseParent = new Map(ids.map((i) => [i, i]));
  const bfind = (x: string): string => (baseParent.get(x) === x ? x : (baseParent.set(x, bfind(baseParent.get(x)!)), baseParent.get(x)!));
  for (const p of shared) { union(p.a, p.b); baseParent.set(bfind(p.a), bfind(p.b)); }
  const bgroups = new Map<string, string[]>();
  for (const i of ids) bgroups.set(bfind(i), [...(bgroups.get(bfind(i)) ?? []), i]);
  const sharedBase = [...bgroups.values()].filter((g) => g.length > 1).map((g) => {
    const rs = shared.filter((p) => g.includes(p.a)).map((p) => p.region);
    const x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y));
    return { ids: g, region: { x: +x.toFixed(3), y: +y.toFixed(3), w: +(Math.max(...rs.map((r) => r.x + r.w)) - x).toFixed(3), h: +(Math.max(...rs.map((r) => r.y + r.h)) - y).toFixed(3) } };
  });
  const distinctScenes = new Set(ids.map(find)).size;
  const cutout = images.filter((i) => i.borderStd <= L.bgUniform).map((i) => i.id);
  const fits = (i: ImageFeatures) => Math.min(i.width / 1080, i.height / 1920);
  const motionOk = images.filter((i) => fits(i) >= L.motionScale).map((i) => i.id);
  const belowVertical = images.filter((i) => i.width < L.minVerticalWidth && i.height < 1920).map((i) => i.id);
  const soft = images.filter((i) => i.sharpness < L.sharp).map((i) => i.id);
  const tight = images.filter((i) => i.subjectFill >= 0.45).length;
  const layerIds = sharedBase.flatMap((g) => g.ids);
  const capabilities = {
    layers: sharedBase.length ? `troca/animação de elemento 2D sobre base idêntica em ${layerIds.length} imagem(ns) (${sharedBase.length} grupo(s)); fidelidade medida: ≤ ${L.sharedBaseOutside * 100}% de pixels diferentes fora da região` : "não: nenhuma base idêntica medida (separar camadas inventaria pixels)",
    cutout: cutout.length ? `${cutout.length} imagem(ns) com fundo liso medido (recorte confiável)` : "não: nenhum fundo liso (recorte automático arriscaria o produto)",
    camera: `${motionOk.length}/${images.length} aguentam zoom de ${L.motionScale}× sem ampliar além da resolução`,
    footage: videos.length ? `${videos.length} filmagem(ns) (${videos.reduce((a, v) => a + v.seconds, 0).toFixed(0)} s)` : "nenhuma filmagem: movimento real (pessoa, tecido, uso) não pode ser mostrado",
    parallax: "não demonstrável: exige recorte com profundidade (primeiro plano + fundo reconstruído); troca de estampa NÃO é parallax",
  };
  const recommended: string[] = [], avoid: string[] = [];
  if (sharedBase.length) recommended.push("motion design de produto: estampa/elemento animado sobre a base real (desenho, troca, cor)");
  recommended.push("tipografia cinética e editorial sobre as fotos reais");
  if (distinctScenes >= 5) recommended.push("montagem por cortes entre cenas distintas"); else avoid.push(`montagem "cinematográfica" de muitas cenas: só ${distinctScenes} cena(s) realmente diferente(s)`);
  if (!videos.length) avoid.push("linguagem cinematográfica com pessoas, uso ou bastidor (não há filmagem: seria fingir)");
  if (!cutout.length) avoid.push("produto recortado flutuando / tipografia atrás do produto");
  avoid.push("parallax 2,5D (sem profundidade medida)");
  const shoots: string[] = [];
  if (distinctScenes <= Math.max(2, images.length / 4)) shoots.push(`${images.length} imagens mas ${distinctScenes} cena(s) distinta(s): fotografar a peça VESTIDA em 3–5 situações reais (rua, academia, encontro), com pessoas diferentes e em movimento`);
  if (!videos.length) shoots.push("gravar 3–4 tomadas verticais de 5–10 s: tecido em movimento, close da estampa com luz rasante, alguém vestindo/ajustando a peça, detalhe da etiqueta");
  if (!cutout.length) shoots.push("fotos de produto em fundo liso (still) para recorte limpo e composições com profundidade");
  if (soft.length) shoots.push(`refazer ${soft.length} foto(s) sem nitidez: ${soft.slice(0, 5).join(", ")}`);
  if (tight / Math.max(1, images.length) > 0.8) shoots.push("planos abertos (corpo inteiro e ambiente) para variar a escala: hoje quase tudo é plano fechado igual");
  return { images: images.length, videos: videos.length, resolution: { belowVertical, minWidth: Math.min(...images.map((i) => i.width)) }, sharpness: { soft }, duplicates: dups, sharedBase, cutout, distinctScenes, motionHeadroom: { ok: motionOk, tight: images.filter((i) => fits(i) < L.motionScale).map((i) => i.id) }, framing: { tight, loose: images.length - tight }, capabilities, language: { recommended, avoid }, shoots };
}

export type MaterialKinds = { screenRecordings?: number; uiScreens?: number; footage?: number };
/**
 * GUIA DE LINGUAGEM para o diretor audiovisual, derivado da medição (nunca do desejo): quando usar motion design,
 * filmagem, tipografia cinética, fotos em camadas, demonstração real de software — e quando o material LIMITA a peça.
 * Regra explícita: não compensar material repetitivo com dezenas de efeitos genéricos.
 */
export function languageGuide(a: MaterialAssessment, k: MaterialKinds = {}): string {
  const lines: string[] = [];
  const footage = (k.footage ?? 0) + a.videos;
  if (footage) lines.push(`FILMAGEM: ${footage} vídeo(s) real(is) — use-os como protagonistas (pessoa, uso, movimento real); o grafismo serve a eles.`);
  else lines.push("FILMAGEM: nenhuma — não simule pessoas, uso, bastidor nem fabricação; o movimento vem do design.");
  if (k.screenRecordings) lines.push(`DEMONSTRAÇÃO DE SOFTWARE: ${k.screenRecordings} gravação(ões) de tela — mostre a interface real funcionando (zoom no que importa, cursor/realce), nunca uma interface inventada.`);
  else if (k.uiScreens) lines.push(`DEMONSTRAÇÃO DE SOFTWARE: só ${k.uiScreens} captura(s) estática(s) — anime a interface real por partes (realce, zoom), sem fingir uso ao vivo.`);
  if (a.sharedBase.length) lines.push(`FOTOS EM CAMADAS: ${a.sharedBase.reduce((n, g) => n + g.ids.length, 0)} foto(s) com a MESMA base — o elemento que muda (região ${Math.round(a.sharedBase[0]!.region.w * 100)}%×${Math.round(a.sharedBase[0]!.region.h * 100)}% do quadro) pode ser trocado/desenhado/animado sobre a base real. É troca 2D: não chame de parallax nem de "cena nova".`);
  lines.push(`MOTION DESIGN E TIPOGRAFIA CINÉTICA: ${a.distinctScenes <= 4 ? "principal linguagem possível (poucas cenas reais) — use ritmo, cor e palavra com intenção, um recurso por ideia" : "apoio à montagem entre as cenas reais"}.`);
  lines.push(`CÂMERA: ${a.motionHeadroom.ok.length ? `${a.motionHeadroom.ok.length} imagem(ns) aguentam zoom de 1,15× sem perder nitidez` : "nenhuma imagem aguenta zoom forte sem perder nitidez — movimento de câmera curto e lento, ou recorte em quadro menor"}.`);
  if (a.distinctScenes <= Math.max(2, a.images / 4)) lines.push(`LIMITE DO MATERIAL: ${a.images} imagem(ns) mas só ${a.distinctScenes} cena(s) realmente diferente(s). NÃO compense com dezenas de efeitos genéricos: menos planos, cada um com função; declare em "missing" o que fotografar/filmar.`);
  return lines.join("\n");
}
