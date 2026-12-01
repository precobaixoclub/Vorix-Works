/**
 * Diretor Criativo para vídeos de DEMONSTRAÇÃO DE INTERFACE (Spot de interface): o Codex escreve TRÊS conceitos
 * completos (locução, planos, linguagem) e indica o melhor; o motor confere cada um com regras objetivas e usa a
 * escolha do Codex se ela passar — senão, o próximo conceito válido. No piloto não há escolha humana antes do
 * render (a aprovação humana acontece depois, pelo WhatsApp); na criação manual a pessoa pode escolher.
 */
import type { SpotUiShotKind } from "../video-editing/spot-ui-timeline.js";

/** Material de tela capturado AGORA: id, elementos medidos (por parada) e quando foi capturado. */
export type SpotUiCapture = { id: string; label: string; capturedAt: string; stops: { at: number; elements: string[] }[] };
export type SpotUiShot = {
  seconds: number; kind: SpotUiShotKind; material: string; sourceStart: number; freeze: boolean; regions: string[]; /** Esconde o 1º elemento (curiosidade) — revelado depois. */ conceal?: boolean;
  headline: string; label: string; voiceLine: string; sfx: string; transitionIn: "cut" | "mask_reveal" | "dissolve" | "slide_up" | "color_wipe"; why: string;
};
export type SpotUiConcept = { name: string; bigIdea: string; attentionTrigger: string; voiceover: { text: string; intent: string }[]; shots: SpotUiShot[]; music: string };
export type SpotUiDirection = { concepts: SpotUiConcept[]; chosen: number; selectionReason: string };

export const SPOT_UI_KINDS: readonly SpotUiShotKind[] = ["hook_type", "ui_device", "ui_focus", "chart_trace", "type_over_ui", "logo_resolve"];
/** Capturas mais velhas que isso não entram: preço, oferta, nota e veredito mudam (nunca reutilizar como atual). */
export const CAPTURE_MAX_AGE_HOURS = 24;

const str = { type: "string" } as const;
export function spotUiDirectionSchema(materials: readonly string[], elements: readonly string[]) {
  const shot = {
    type: "object", additionalProperties: false,
    required: ["seconds", "kind", "material", "sourceStart", "freeze", "regions", "conceal", "headline", "label", "voiceLine", "sfx", "transitionIn", "why"],
    properties: {
      seconds: { type: "number" }, kind: { type: "string", enum: [...SPOT_UI_KINDS] }, material: { type: "string", enum: [...materials, "LOGO", "NENHUM"] },
      sourceStart: { type: "number" }, freeze: { type: "boolean" }, conceal: { type: "boolean" }, regions: { type: "array", maxItems: 3, items: { type: "string", enum: [...elements] } },
      headline: str, label: str, voiceLine: str, sfx: str, transitionIn: { type: "string", enum: ["cut", "mask_reveal", "dissolve", "slide_up", "color_wipe"] }, why: str,
    },
  };
  const concept = {
    type: "object", additionalProperties: false, required: ["name", "bigIdea", "attentionTrigger", "voiceover", "shots", "music"],
    properties: {
      name: str, bigIdea: str, attentionTrigger: str, music: str,
      voiceover: { type: "array", minItems: 2, maxItems: 8, items: { type: "object", additionalProperties: false, required: ["text", "intent"], properties: { text: str, intent: str } } },
      shots: { type: "array", minItems: 4, maxItems: 12, items: shot },
    },
  };
  return { type: "object", additionalProperties: false, required: ["concepts", "chosen", "selectionReason"], properties: { concepts: { type: "array", minItems: 3, maxItems: 3, items: concept }, chosen: { type: "integer", minimum: 0, maximum: 2 }, selectionReason: str } };
}

const words = (t: string) => t.split(/\s+/).filter(Boolean).length;
const MONEY = /R\$\s*\d|\b\d+[.,]?\d*\s*(reais|real|%|por cento)\b|\bnota\s+\d{1,3}\b/i;

/** Problemas objetivos de um conceito (vazio = executável e dentro das regras). */
export function spotUiConceptIssues(concept: SpotUiConcept, captures: readonly SpotUiCapture[], now = new Date()): string[] {
  const issues: string[] = [];
  const byId = new Map(captures.map((c) => [c.id, c]));
  const total = concept.shots.reduce((a, s) => a + s.seconds, 0);
  if (total < 18 || total > 30) issues.push(`duração ${total.toFixed(1)} s fora de 18–30 s`);
  if ((concept.shots[0]?.seconds ?? 9) > 2.2 && concept.shots[0]?.kind === "hook_type") issues.push("gancho com mais de 2,2 s");
  const last = concept.shots.at(-1);
  if (!last || last.kind !== "logo_resolve") issues.push("o último plano precisa ser a assinatura com a chamada");
  for (const [i, s] of concept.shots.entries()) {
    const n = i + 1;
    if (!SPOT_UI_KINDS.includes(s.kind)) issues.push(`plano ${n}: tipo ${s.kind} desconhecido`);
    if (words(s.headline) > 5) issues.push(`plano ${n}: título com mais de 5 palavras`);
    if (words(s.label) > 3) issues.push(`plano ${n}: rótulo com mais de 3 palavras`);
    if (["ui_device", "ui_focus", "chart_trace", "type_over_ui"].includes(s.kind)) {
      const capture = byId.get(s.material);
      if (!capture) { issues.push(`plano ${n}: material ${s.material} não foi capturado`); continue; }
      const age = (now.getTime() - Date.parse(capture.capturedAt)) / 3_600_000;
      if (!(age <= CAPTURE_MAX_AGE_HOURS)) issues.push(`plano ${n}: captura ${s.material} com ${Math.round(age)} h (preço/nota podem ter mudado)`);
      if (s.kind !== "ui_device" && s.kind !== "type_over_ui") {
        if (!s.regions.length) issues.push(`plano ${n}: ${s.kind} sem elemento medido`);
        const stop = capture.stops.reduce((best, x) => (Math.abs(x.at - s.sourceStart) < Math.abs(best.at - s.sourceStart) ? x : best), capture.stops[0] ?? { at: 0, elements: [] });
        for (const r of s.regions) if (!stop.elements.includes(r)) issues.push(`plano ${n}: "${r}" não está medido na parada mais próxima de ${s.sourceStart}s`);
        if (s.kind === "chart_trace" && s.regions[0] !== "grafico") issues.push(`plano ${n}: a varredura começa no gráfico`);
      }
    }
  }
  for (const line of concept.voiceover) if (MONEY.test(line.text)) issues.push(`locução fala valor ("${line.text.slice(0, 50)}")`);
  const voice = concept.voiceover.map((l) => l.text).join(" ");
  if (words(voice) < 25) issues.push("locução curta demais para 18 s");
  return issues;
}

/** A escolha do Codex vale se o conceito passar; senão, o próximo válido (com o motivo registrado). */
export function selectSpotUiConcept(direction: SpotUiDirection, captures: readonly SpotUiCapture[], now = new Date()): { index: number; concept: SpotUiConcept; decision: "codex" | "fallback" | "none"; issues: string[][]; reason: string } {
  const issues = direction.concepts.map((c) => spotUiConceptIssues(c, captures, now));
  const chosen = Math.min(Math.max(0, direction.chosen | 0), direction.concepts.length - 1);
  if (!issues[chosen]?.length) return { index: chosen, concept: direction.concepts[chosen]!, decision: "codex", issues, reason: direction.selectionReason };
  const next = issues.findIndex((list) => !list.length);
  if (next >= 0) return { index: next, concept: direction.concepts[next]!, decision: "fallback", issues, reason: `a escolha do Codex (${direction.concepts[chosen]?.name}) tinha: ${issues[chosen]!.slice(0, 3).join("; ")}` };
  return { index: chosen, concept: direction.concepts[chosen]!, decision: "none", issues, reason: "nenhum conceito passou nas regras" };
}
