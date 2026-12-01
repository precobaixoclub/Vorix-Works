/**
 * Verificação automática de QUEDA DE CONTEÚDO nas transições (sem IA): procura "buracos" curtos de brilho — o quadro
 * esvazia/escurece entre duas cenas e volta — que indicam que o elemento anterior sumiu antes do próximo entrar.
 * Cena escura INTENCIONAL não é reprovada: só quedas curtas (≤ maxDipSeconds) e fundas em relação aos dois lados.
 * Entrada: brilho médio (luma 0–255) por quadro, numa taxa conhecida.
 */
export type ContentDip = { at: number; seconds: number; depth: number; before: number; after: number };

export function findContentDips(luma: readonly number[], fps: number, opts: { maxDipSeconds?: number; minDepth?: number; context?: number } = {}): ContentDip[] {
  const maxDip = Math.max(1, Math.round((opts.maxDipSeconds ?? 0.6) * fps));
  const minDepth = opts.minDepth ?? 0.45; // brilho na queda ≤ 55% do menor dos dois lados
  const ctx = Math.max(2, Math.round((opts.context ?? 0.4) * fps));
  const mean = (a: number, b: number) => { const s = luma.slice(Math.max(0, a), Math.max(0, b)); return s.length ? s.reduce((x, y) => x + y, 0) / s.length : 0; };
  const dips: ContentDip[] = [];
  let i = ctx;
  while (i < luma.length - ctx) {
    const before = mean(i - ctx, i);
    // início de queda: o quadro cai abaixo do limite em relação ao trecho anterior (e o anterior tem conteúdo)
    if (before > 12 && luma[i]! < before * (1 - minDepth)) {
      let j = i;
      while (j < luma.length && j - i <= maxDip && luma[j]! < before * (1 - minDepth)) j += 1;
      const len = j - i;
      if (len >= 1 && len <= maxDip && j < luma.length - 1) {
        const after = mean(j, j + ctx);
        const lowest = Math.min(...luma.slice(i, j));
        const ref = Math.min(before, after);
        if (after > 12 && lowest < ref * (1 - minDepth)) dips.push({ at: +(i / fps).toFixed(2), seconds: +(len / fps).toFixed(2), depth: +(1 - lowest / ref).toFixed(2), before: +before.toFixed(1), after: +after.toFixed(1) });
      }
      i = Math.max(j, i + 1);
      continue;
    }
    i += 1;
  }
  return dips;
}

/**
 * Maior trecho PARADO (imagem sem mudança): entrada = diferença média absoluta entre quadros consecutivos
 * (miniatura 16×16 em cinza, 0–255). Abaixo de `threshold` conta como parado.
 */
export function longestStill(motion: readonly number[], fps: number, threshold = 0.2): { at: number; seconds: number } {
  let best = { start: 0, len: 0 }, start = -1;
  for (let i = 1; i <= motion.length; i += 1) {
    const still = i < motion.length && motion[i]! < threshold;
    if (still && start < 0) start = i;
    if (!still && start >= 0) { if (i - start > best.len) best = { start, len: i - start }; start = -1; }
  }
  return { at: +(best.start / fps).toFixed(2), seconds: +(best.len / fps).toFixed(2) };
}
