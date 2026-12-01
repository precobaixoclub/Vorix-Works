/**
 * CRÍTICA VISUAL E CORREÇÃO (núcleo antecipado da F4, 29/11/2026): o diretor passa a VER o resultado das próprias
 * decisões antes do render definitivo.
 *
 *   copy → direção → PRÉVIA BARATA (quadros reais do Remotion, baixa resolução: entrada/meio/fim de cada plano e o
 *   meio de cada transição) → crítica multimodal pela régua de referências → problemas com plano, instante, evidência e
 *   componente responsável → correção NA ORIGEM (copy ou direção) → nova prévia → render final.
 *
 * No máximo 2 correções automáticas; se não aprovar, o vídeo sai com o BLOQUEIO e a causa registrados no dossiê.
 * A crítica só julga o que VÊ (quadros): áudio não é avaliado por ela — voz e loudness têm medidas próprias.
 */
import type { AdCopy } from "./ad-copy.js";
import { STAGE_AVOID, STAGE_RECIPES, type StageDirection } from "./stage-direction.js";
import { selectSkills, skillsPromptBlock } from "./skill-selection.js";
import { directStage, finishStage, prepareStage, type AiUsage, type CreativeDossier, type StageProductionDeps, type StageProductionInput, type VoiceCache } from "./stage-production.js";

export const REVIEW_DIMENSIONS = ["composicao", "tipografia", "hierarquia", "enquadramento", "legibilidade", "movimento", "transicoes", "forcaComercial", "encerramento"] as const;
export type ReviewDimension = (typeof REVIEW_DIMENSIONS)[number];
export type ReviewProblem = { shot: string; at: number; evidence: string; component: "copy" | "direction" | "engine"; fix: string };
export type StageReview = { overall: number; dimensions: Record<ReviewDimension, { score: number; evidence: string }>; verdict: "approve" | "revise"; problems: ReviewProblem[]; summary: string };
export type ReviewRound = { round: number; approved: boolean; overall: number; minDimension: number; problems: ReviewProblem[]; summary: string; frames: number; images: number; correctedIn?: "copy" | "direction" | "none" };

/** Aprovação: a crítica aprova E a nota da peça ≥ 7,5 E nenhuma dimensão abaixo de 6,5. */
export const REVIEW_MIN_OVERALL = 7.5;
export const REVIEW_MIN_DIMENSION = 6.5;
export const MAX_CORRECTIONS = 2;

const str = { type: "string" } as const;
const num = { type: "number" } as const;
export function stageReviewSchema(shotIds: readonly string[]) {
  const dim = { type: "object", additionalProperties: false, required: ["score", "evidence"], properties: { score: num, evidence: str } };
  return {
    type: "object", additionalProperties: false, required: ["overall", "dimensions", "verdict", "problems", "summary"],
    properties: {
      overall: num,
      dimensions: { type: "object", additionalProperties: false, required: [...REVIEW_DIMENSIONS], properties: Object.fromEntries(REVIEW_DIMENSIONS.map((d) => [d, dim])) },
      verdict: { type: "string", enum: ["approve", "revise"] },
      problems: { type: "array", maxItems: 8, items: { type: "object", additionalProperties: false, required: ["shot", "at", "evidence", "component", "fix"], properties: { shot: { type: "string", enum: [...shotIds] }, at: num, evidence: str, component: { type: "string", enum: ["copy", "direction", "engine"] }, fix: str } } },
      summary: str,
    },
  };
}

/** Quadros da prévia: entrada, meio e fim de cada plano + o meio de cada transição (sequência temporal). */
export function previewFrames(shots: readonly { id: string; from: number; frames: number; transitionFrames: number }[], fps: number): { frame: number; label: string; shot: string }[] {
  const out: { frame: number; label: string; shot: string }[] = [];
  for (const s of shots) {
    const t = (f: number) => `${s.id} · ${(f / fps).toFixed(1)} s`;
    if (s.transitionFrames > 0) out.push({ frame: s.from + Math.round(s.transitionFrames / 2), label: `${t(s.from + Math.round(s.transitionFrames / 2))} (transição)`, shot: s.id });
    for (const f of [s.from + Math.min(14, Math.round(s.frames / 3)), s.from + Math.round(s.frames / 2), s.from + s.frames - 3]) out.push({ frame: Math.max(s.from, f), label: t(f), shot: s.id });
  }
  return out;
}

export function stageReviewPrompt(input: { brand: string; approach?: string; copy: AdCopy; direction: StageDirection; timeline: { id: string; at: number; seconds: number }[]; round: number; clientBaseline?: string }): string {
  const { copy, direction } = input;
  const beats = new Map(copy.beats.map((b) => [b.id, b]));
  return [
    `Você é diretor(a) de criação revisando a PRÉVIA de um anúncio vertical de ${input.brand} antes do render final. Você vê QUADROS reais do vídeo (baixa resolução). Cada linha das imagens é um plano; cada quadro tem o id do plano e o instante. "(transição)" = quadro no meio da transição. Responda só o JSON.`,
    input.approach ? `Abordagem pedida: ${input.approach}` : undefined,
    input.clientBaseline ? `Referência do cliente: ${input.clientBaseline}` : undefined,
    ``,
    `O QUE O VÍDEO DEVERIA FAZER: público ${copy.audience}; dor: ${copy.problem}; prova: ${copy.proof}. Conceito escolhido: ${direction.concepts[direction.chosen]?.name ?? ""} — ${direction.concepts[direction.chosen]?.idea ?? ""}`,
    `PLANOS (id · início · duração · fala · texto de tela):`,
    ...input.timeline.map((t) => { const s = direction.shots.find((x) => x.id === t.id); const b = s?.beat ? beats.get(s.beat) : undefined; return `- ${t.id} · ${t.at.toFixed(1)} s · ${t.seconds.toFixed(1)} s · "${b?.voice ?? ""}" · ${s?.layers.filter((l) => l.kind === "text").map((l) => `"${l.text}"`).join(" + ") || "(sem texto)"}`; }),
    ``,
    `RÉGUA (referências profissionais reais):`,
    ...STAGE_RECIPES.map((r) => `- ${r}`),
    `O cliente já reprovou: ${STAGE_AVOID.join("; ")}.`,
    ``,
    `AVALIE com rigor de agência (10 = campanha de marca grande; 8 = anúncio pago profissional; 6 = conteúdo orgânico correto; abaixo, amador). Na dúvida, a nota menor. Quantidade de efeitos não sobe nota. Para cada dimensão (${REVIEW_DIMENSIONS.join(", ")}) dê nota e a EVIDÊNCIA vista (plano e instante). Movimento e transições: julgue pela sequência de quadros do mesmo plano e pelos quadros de transição; diga quando a prévia não permite julgar. NÃO avalie áudio (você não ouve).`,
    `problems: os defeitos que mais derrubam a peça (máx. 8), cada um com shot (id), at (s), evidence (o que se vê), component (copy = o texto/roteiro é o problema; direction = composição, enquadramento, escolha de trecho, tipografia, animação; engine = o motor não executou o que a direção pediu, ex.: elemento fora do lugar, recorte errado) e fix (instrução concreta e executável para quem vai corrigir). verdict "approve" só se a peça já está no nível de anúncio pago (≥ ${REVIEW_MIN_OVERALL}).`,
  ].filter((line): line is string => typeof line === "string").join("\n");
}

/** Correção dirigida para a etapa de origem, com o que funcionou preservado. */
export function correctionFrom(review: StageReview, direction: StageDirection): { component: "copy" | "direction"; text: string } {
  const copyProblems = review.problems.filter((p) => p.component === "copy");
  const list = (ps: ReviewProblem[]) => ps.map((p) => `plano ${p.shot} (${p.at.toFixed(1)} s): ${p.evidence} → ${p.fix}`).join("; ");
  const kept = REVIEW_DIMENSIONS.filter((d) => review.dimensions[d].score >= 7).map((d) => d);
  const previous = `Direção anterior (conceito "${direction.concepts[direction.chosen]?.name}"): ${direction.shots.map((s) => `${s.id}[${s.layers.map((l) => l.kind === "text" ? `texto "${(l.text ?? "").slice(0, 24)}"` : l.kind === "media" ? `${l.material}${l.focus.length ? `→${l.focus.join(">")}` : ""}` : l.shape).join(", ")}]`).join(" | ")}`;
  if (copyProblems.length) return { component: "copy", text: `A crítica visual da prévia reprovou o texto: ${list(copyProblems)}.` };
  return { component: "direction", text: `CRÍTICA VISUAL DA PRÉVIA (nota ${review.overall}): ${list(review.problems)}. Preserve o que já funciona${kept.length ? ` (${kept.join(", ")})` : ""}. ${previous}` };
}

export type ReviewDeps = StageProductionDeps & {
  /** Prévia barata: renderiza os quadros pedidos em baixa resolução e devolve as pranchas (imagens) para a crítica. */
  preview: (input: { props: Record<string, unknown>; frames: { frame: number; label: string; shot: string }[]; round: number }) => Promise<{ images: string[]; ms: number }>;
};

/**
 * Cadeia completa com crítica visual: dirigir → preparar → prévia → crítica → (até 2 correções na origem) → render final.
 * O consumo de TODAS as chamadas (copy, direção, crítica, correções) fica no dossiê, por etapa.
 */
export async function produceWithReview(input: StageProductionInput & { clientBaseline?: string }, deps: ReviewDeps): Promise<{ ok: boolean; approved: boolean; dossier: CreativeDossier & { reviews?: ReviewRound[]; previewMs?: number; qualityBlocked?: string } }> {
  const log = deps.log ?? (() => {});
  const fps = input.fps ?? 30;
  const directed = await directStage(input, deps);
  const dossier = directed.dossier as CreativeDossier & { reviews?: ReviewRound[]; previewMs?: number; qualityBlocked?: string; directions?: StageDirection[] };
  dossier.reviews = []; dossier.previewMs = 0; dossier.directions = [];
  if (!directed.ok) return { ok: false, approved: false, dossier };
  const cache: VoiceCache = {};
  const account = (stage: string, attempt: number, usage: Omit<AiUsage, "stage" | "attempt">) => {
    dossier.usage.calls.push({ stage, attempt, ...usage });
    const t = dossier.usage.totals;
    t.calls += 1; t.inputTokens += usage.inputTokens; t.cachedInputTokens += usage.cachedInputTokens; t.outputTokens += usage.outputTokens; t.aiMs += usage.ms;
  };
  let approved = false;
  for (let round = 0; ; round += 1) {
    const ready = await prepareStage(input, dossier, deps, cache);
    if (!ready.ok || !ready.prepared) return { ok: false, approved: false, dossier };
    const shots = (ready.prepared.props.shots as { from: number; frames: number; transitionFrames: number }[]).map((s, i) => ({ ...s, id: dossier.timeline!.shots[i]!.id }));
    const frames = previewFrames(shots, fps);
    const preview = await deps.preview({ props: ready.prepared.props, frames, round });
    dossier.previewMs! += preview.ms;
    const reviewSkills = selectSkills({ segment: input.segment, materialKinds: input.materials.map((m) => m.kind), approach: input.approach, idea: input.copy.idea.title, narration: input.audio.narration, targetSeconds: input.copy.targetSeconds }, "review");
    const { output, usage } = await deps.ask({ stage: "review", skills: reviewSkills.map((s) => s.id), prompt: stageReviewPrompt({ brand: input.brand.name, approach: input.approach, copy: dossier.copy!, direction: dossier.direction!, timeline: dossier.timeline!.shots, round, clientBaseline: input.clientBaseline }) + skillsPromptBlock(reviewSkills), schema: stageReviewSchema(dossier.timeline!.shots.map((s) => s.id)), images: preview.images });
    account("review", round + 1, usage);
    const review = output as StageReview;
    const minDimension = Math.min(...REVIEW_DIMENSIONS.map((d) => review.dimensions[d]?.score ?? 0));
    approved = review.verdict === "approve" && review.overall >= REVIEW_MIN_OVERALL && minDimension >= REVIEW_MIN_DIMENSION;
    const entry: ReviewRound = { round, approved, overall: review.overall, minDimension, problems: review.problems, summary: review.summary, frames: frames.length, images: preview.images.length };
    dossier.reviews.push(entry);
    log("crítica", { round, overall: review.overall, minDimension, approved, problems: review.problems.length });
    if (approved) break;
    if (round >= MAX_CORRECTIONS) {
      dossier.qualityBlocked = `após ${MAX_CORRECTIONS} correções a crítica ainda não aprova (nota ${review.overall}; menor dimensão ${minDimension}): ${review.problems.slice(0, 4).map((p) => `${p.shot}: ${p.evidence}`).join("; ")}`.slice(0, 900);
      entry.correctedIn = "none";
      break;
    }
    // Correção NA ORIGEM: texto → redator (e depois direção); composição → só a direção (copy e voz preservados).
    const correction = correctionFrom(review, dossier.direction!);
    entry.correctedIn = correction.component;
    dossier.directions.push(dossier.direction!);
    const redo = await directStage({ ...input, revise: correction.component === "copy" ? { copyCorrection: correction.text } : { copy: dossier.copy, directionCorrection: correction.text } }, deps);
    for (const call of redo.dossier.usage.calls) account(`${call.stage} (correção ${round + 1})`, call.attempt, call);
    dossier.copyIssues.push(...redo.dossier.copyIssues); dossier.directionIssues.push(...redo.dossier.directionIssues);
    if (!redo.ok) { dossier.qualityBlocked = `a correção ${round + 1} não produziu direção executável: ${redo.dossier.blocked ?? ""}`; break; }
    dossier.copy = redo.dossier.copy; dossier.direction = redo.dossier.direction;
  }
  const ready = await prepareStage(input, dossier, deps, cache);
  if (!ready.ok || !ready.prepared) return { ok: false, approved, dossier };
  const done = await finishStage(input, dossier, deps, ready.prepared);
  return { ok: done.ok, approved, dossier };
}
