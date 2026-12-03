/**
 * TIPOGRAFIA COMO DECISÃO CRIATIVA (03/12/2026). Antes, o título saía num molde fixo: Geist Regular (fina, sem negrito)
 * para quase todas as marcas, Barlow Condensed para moda e DM Serif para serifadas — o cliente viu "letra fina, sem
 * formatação nenhuma" em todas as peças do Preço Baixo. Agora o Diretor Criativo escolhe, por peça, a família do título
 * num repertório de fontes de display (pesos fixos gerados das variáveis, porque o satori não lê fonte variável), a caixa
 * e uma palavra de destaque. Genérico para qualquer empresa; o Perfil da Marca restringe (serifada fica serifada).
 *
 * `lower`/`upper`: largura média das letras (fração do corpo), medida na própria fonte — a quebra de linha usa a fonte
 * escolhida, não um fator único.
 */
export type TypeFace = {
  id: string; label: string; file: string; family: string; weight: number; serif: boolean;
  mood: string; lower: number; upper: number;
  /** Corpo máximo do título (px) — fonte condensada aguenta mais, expandida menos. */
  maxSize: number;
};

export const TYPE_REPERTOIRE: readonly TypeFace[] = [
  { id: "space-grotesk", label: "Space Grotesk Bold", file: "display-space-grotesk-bold.ttf", family: "Vx Space Grotesk", weight: 700, serif: false, mood: "tecnológica, geométrica, digital, com detalhes inesperados", lower: 0.556, upper: 0.62, maxSize: 88 },
  { id: "sora", label: "Sora ExtraBold", file: "display-sora-extrabold.ttf", family: "Vx Sora", weight: 800, serif: false, mood: "futurista, geométrica, de produto digital", lower: 0.604, upper: 0.727, maxSize: 82 },
  { id: "archivo-expanded", label: "Archivo Black Expandida", file: "display-archivo-black-expanded.ttf", family: "Vx Archivo Expanded", weight: 900, serif: false, mood: "larga, tecnológica, de impacto — para títulos curtos", lower: 0.738, upper: 0.915, maxSize: 76 },
  { id: "archivo-condensed", label: "Archivo Black Condensada", file: "display-archivo-black-condensed.ttf", family: "Vx Archivo Condensed", weight: 900, serif: false, mood: "condensada e alta, manchete de impacto, urgência", lower: 0.407, upper: 0.498, maxSize: 112 },
  { id: "bricolage", label: "Bricolage Grotesque ExtraBold Condensada", file: "display-bricolage-extrabold-condensed.ttf", family: "Vx Bricolage", weight: 800, serif: false, mood: "editorial contemporânea, ousada, com personalidade", lower: 0.383, upper: 0.408, maxSize: 112 },
  { id: "inter-black", label: "Inter Black", file: "display-inter-black.ttf", family: "Vx Inter Black", weight: 900, serif: false, mood: "neutra, firme, direta", lower: 0.562, upper: 0.688, maxSize: 86 },
  { id: "barlow-condensed", label: "Barlow Condensed Bold", file: "barlow-condensed-bold.ttf", family: "Barlow Condensed", weight: 700, serif: false, mood: "condensada esportiva/streetwear, enérgica", lower: 0.411, upper: 0.46, maxSize: 120 },
  { id: "fraunces", label: "Fraunces Black", file: "display-fraunces-black.ttf", family: "Vx Fraunces", weight: 900, serif: true, mood: "serifada editorial, expressiva e sofisticada", lower: 0.489, upper: 0.672, maxSize: 90 },
  { id: "playfair", label: "Playfair Display Black", file: "display-playfair-black.ttf", family: "Vx Playfair", weight: 900, serif: true, mood: "serifada clássica, elegante, de luxo", lower: 0.534, upper: 0.701, maxSize: 86 },
  { id: "dm-serif", label: "DM Serif Display", file: "dm-serif-display-regular.ttf", family: "DM Serif Display", weight: 400, serif: true, mood: "serifada romântica e delicada", lower: 0.51, upper: 0.606, maxSize: 86 },
];

export type TypographyChoice = { face: string; case: "upper" | "sentence"; accentWord?: string; reason?: string };

export const typographySchema = {
  type: "object", additionalProperties: false, required: ["face", "case", "accentWord", "reason"],
  properties: { face: { type: "string", enum: TYPE_REPERTOIRE.map((item) => item.id) }, case: { type: "string", enum: ["upper", "sentence"] }, accentWord: { type: "string" }, reason: { type: "string" } },
} as const;

/** Linhas do Diretor: repertório, restrição da marca e as fontes que a marca usou por último (variedade). */
export function typographyLines(input: { serifOnly?: boolean; recent?: readonly string[] }): string[] {
  const allowed = TYPE_REPERTOIRE.filter((item) => !input.serifOnly || item.serif);
  return [
    `TIPOGRAFIA DO TÍTULO (em typography, decisão sua, vale para todas as telas da peça): escolha a fonte que dá personalidade e SURPRESA à peça — busque algo inovador e tecnológico quando combinar com a marca e o conceito, nunca o óbvio. Repertório: ${allowed.map((item) => `${item.id} = ${item.label} (${item.mood})`).join("; ")}.${input.serifOnly ? " O Perfil da Marca pede fonte serifada: escolha só entre as serifadas acima." : ""} case = "upper" (caixa alta) ou "sentence"; accentWord = UMA palavra do título que ganha a cor de destaque da marca ("" para nenhuma); reason = por que essa fonte serve a ESTE conceito.`,
    ...(input.recent?.length ? [`Fontes dos títulos das últimas peças desta marca: ${input.recent.join(", ")} — varie quando fizer sentido, sem perder a identidade.`] : []),
  ];
}

/** Confere a escolha: fonte fora do repertório (ou fora da restrição da marca) cai na mais próxima permitida. */
export function sanitizeTypography(raw: unknown, ctx: { serifOnly?: boolean } = {}): TypographyChoice | undefined {
  const value = raw as Record<string, unknown> | undefined;
  if (!value || typeof value !== "object") return undefined;
  const face = TYPE_REPERTOIRE.find((item) => item.id === value.face && (!ctx.serifOnly || item.serif)) ?? (ctx.serifOnly ? TYPE_REPERTOIRE.find((item) => item.serif) : undefined);
  if (!face) return undefined;
  const accent = String(value.accentWord ?? "").trim().split(/\s+/)[0]?.replace(/[^\p{L}\p{N}-]/gu, "") ?? "";
  const reason = String(value.reason ?? "").trim().slice(0, 200);
  return { face: face.id, case: value.case === "upper" ? "upper" : "sentence", ...(accent ? { accentWord: accent.slice(0, 30) } : {}), ...(reason ? { reason } : {}) };
}

export const typeFaceById = (id: string | undefined) => TYPE_REPERTOIRE.find((item) => item.id === id);
