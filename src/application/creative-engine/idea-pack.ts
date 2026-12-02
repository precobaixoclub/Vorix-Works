/**
 * PACOTE DE PAUTAS DIVERSO (01/12/2026): a diversidade é imposta pela ESTRUTURA, não pedida por favor. Antes de chamar
 * a IA, o sistema distribui VAGAS (linha comercial × objetivo × abordagem × linguagem × público) dando prioridade ao que
 * o Bolsão atual menos cobre; a IA preenche cada vaga. Depois, a análise sem IA (idea-diversity.ts) confere o pacote
 * contra si mesmo e contra o Bolsão existente. Nada é importado: o pacote é uma proposta para comparação.
 */
import { APPROACH_FAMILIES, approachFamilies, diversityReport, IDEA_DIVERSITY_MATRIX, type ApproachFamily, type DiversityIdea } from "../../domain/editorial/idea-diversity.js";

export type IdeaSlot = { slot: number; line: string; objective: string; approach: ApproachFamily; language: string; format: "single_image" | "carousel" | "video"; audience: string };
/** Formato do Bolsão que cada linguagem pede (a vaga fixa o formato — a IA não escolhe sempre carrossel). */
export const formatOf = (language: string): IdeaSlot["format"] => /vídeo|video|tipografia cinética|bastidor/i.test(language) ? "video" : /carrossel|comparação|antes/i.test(language) ? "carousel" : "single_image";

/** Vagas: abordagens e linguagens menos usadas no Bolsão primeiro; nenhuma combinação se repete; linhas alternadas. */
export function diversitySlots(n: number, existing: readonly DiversityIdea[], opts: { lines: readonly string[]; audiences: readonly string[]; languages?: readonly string[]; avoidApproaches?: readonly ApproachFamily[] }): IdeaSlot[] {
  const use = Object.fromEntries((Object.keys(APPROACH_FAMILIES) as ApproachFamily[]).map((f) => [f, 0])) as Record<ApproachFamily, number>;
  for (const i of existing) for (const f of approachFamilies(i)) use[f] += 1;
  const approaches = (Object.keys(APPROACH_FAMILIES) as ApproachFamily[]).filter((f) => !(opts.avoidApproaches ?? []).includes(f)).sort((a, b) => use[a] - use[b]);
  const languages = [...(opts.languages ?? IDEA_DIVERSITY_MATRIX.languages)];
  const objectives = [...IDEA_DIVERSITY_MATRIX.objectives];
  return Array.from({ length: n }, (_, i) => ({
    slot: i + 1,
    line: opts.lines[i % opts.lines.length]!,
    approach: approaches[i % approaches.length]!,
    objective: objectives[(i * 2) % objectives.length]!,
    // Defeito corrigido 02/12: "(i*3+1) % 6" só alternava 2 linguagens (todas as pautas saíram carrossel).
    language: languages[i % languages.length]!,
    format: formatOf(languages[i % languages.length]!),
    audience: opts.audiences[i % opts.audiences.length]!,
  }));
}

const s = { type: "string" } as const;
export const ideaPackSchema = {
  type: "object", additionalProperties: false, required: ["ideas"],
  properties: { ideas: { type: "array", minItems: 1, maxItems: 12, items: { type: "object", additionalProperties: false,
    required: ["slot", "title", "commercialObjective", "targetAudience", "concept", "keyMessage", "format", "approach", "visualDirection", "narrativeStructure", "creativePrompt", "cta"],
    properties: { slot: { type: "integer" }, title: s, commercialObjective: s, targetAudience: s, concept: s, keyMessage: s, format: { type: "string", enum: ["single_image", "carousel", "video"] }, approach: s, visualDirection: s, narrativeStructure: s, creativePrompt: s, cta: s } } } },
} as const;
export type PackIdea = DiversityIdea & { slot: number; format: string; cta: string };

export function ideaPackPrompt(input: { brandName: string; intelligence: string; facts: readonly string[]; materials: string; slots: readonly IdeaSlot[]; existingTitles: readonly string[]; forbidden: readonly string[] }): string {
  return `Você é planejador(a) e redator(a) de uma agência. Crie ${input.slots.length} pautas para o Bolsão de Ideias de ${input.brandName}, UMA POR VAGA, respeitando a vaga (linha comercial, objetivo, abordagem, linguagem, público).
MARCA:\n${input.intelligence}
FATOS (só estes): ${input.facts.join(" | ")}.
MATERIAIS QUE EXISTEM: ${input.materials}.
VAGAS: ${input.slots.map((v) => `[${v.slot}] linha=${v.line}; objetivo=${v.objective}; abordagem=${v.approach}; linguagem=${v.language}; formato=${v.format}; público=${v.audience}`).join(" | ")}.
JÁ EXISTEM NO BOLSÃO (não repita tema nem estrutura): ${input.existingTitles.slice(0, 60).join(" | ")}.
PROIBIDO: ${input.forbidden.join(" | ")}.
REGRAS: cada pauta é uma IDEIA diferente (não a mesma ideia com outra estampa); "targetAudience" é uma pessoa numa situação concreta (não "quem gosta de camiseta"); "visualDirection" e "creativePrompt" são PRÓPRIOS de cada pauta (nunca o mesmo texto); "narrativeStructure" com estrutura própria (não sempre gancho→detalhe→cor→site); "approach" descreve COMO a pauta conta (com a palavra da abordagem da vaga). Não invente preço, prazo, desconto, estoque, diferencial ou condição comercial. Responda só o JSON.`;
}

/** Confere o pacote sem IA: vagas respeitadas, diversidade interna, e distância do Bolsão existente. */
export function checkIdeaPack(pack: readonly PackIdea[], slots: readonly IdeaSlot[], existing: readonly DiversityIdea[]) {
  const internal = diversityReport(pack);
  const all = [...existing, ...pack], E = existing.length;
  // Pares (antiga, nova) parecidos por tema ou molde: a pauta nova repete algo que o Bolsão já tem.
  const clashes = diversityReport(all).pairs.filter((p) => (p.kind === "tema" || p.kind === "molde") && p.a < E && p.b >= E)
    .map((p) => ({ nova: all[p.b]!.title, existente: all[p.a]!.title, kind: p.kind, score: p.score }));
  const slotMiss = [
    ...pack.filter((p) => { const v = slots.find((x) => x.slot === p.slot); return v && !approachFamilies(p).includes(v.approach); }).map((p) => `vaga ${p.slot}: abordagem pedida não reconhecida em "${p.approach}"`),
    ...pack.filter((p) => { const v = slots.find((x) => x.slot === p.slot); return v && v.format !== p.format; }).map((p) => `vaga ${p.slot}: formato ${p.format} (pedido ${slots.find((x) => x.slot === p.slot)!.format})`),
  ];
  return { internal: { distinct: internal.distinctIdeas, total: internal.total, coverage: internal.coverage, recommendations: internal.recommendations }, clashesWithExisting: clashes, slotMiss };
}
