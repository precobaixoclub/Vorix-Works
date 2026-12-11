// Ajustes geométricos e de contraste MEDIDOS (sem IA) — SOBRESCRITO pelo sistema a cada render. Vazio = nenhum ajuste.
export type Fit = { kind: "geometry" | "contrast"; from: number; to: number; texts: string[]; depth?: number; scale?: number; cx?: number; cy?: number; dx?: number; dy?: number; color?: string; imgs?: string[]; up?: number };
export const FITS: readonly Fit[] = [];
