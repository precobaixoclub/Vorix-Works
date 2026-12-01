/**
 * TRAVA DE PUBLICAÇÃO do vídeo programático — a MESMA regra no piloto e no backend (última porta). Nenhum caminho
 * automático (agendamento, publicar agora, refação) segue sem `publishable: true` emitido para ESTE código: o veredito
 * carrega o hash das composições julgadas, então uma correção/refação que muda o vídeo não herda a aprovação anterior.
 */
import { createHash } from "node:crypto";

export type PublishVerdict = { publishable: boolean; minLayer?: number; reasons?: readonly string[]; codeSha?: string };
/** Identidade do vídeo julgado: composições + tempos das cenas (mesmo código com outros tempos é outro vídeo). */
export const codeSha = (files: readonly { path: string; content: string }[], times: readonly { start: number; end: number }[] = []): string =>
  createHash("sha256").update(`${[...files].sort((a, b) => (a.path < b.path ? -1 : 1)).map((f) => `${f.path}\n${f.content}`).join("\n---\n")}\n#${times.map((t) => `${t.start.toFixed(2)}-${t.end.toFixed(2)}`).join("|")}`).digest("hex");

/** Motivo do bloqueio (null = liberado). Vídeo não programático não é afetado. */
export function publishBlock(programmatic: { code?: readonly { path: string; content: string }[]; sceneTimes?: readonly { start: number; end: number }[]; evaluation?: PublishVerdict } | undefined | null): string | null {
  if (!programmatic) return null;
  const ev = programmatic.evaluation;
  if (!ev) return "julgamento absoluto ausente: NÃO publicável";
  if (ev.publishable !== true) return `julgamento absoluto: NÃO publicável (menor camada ${ev.minLayer ?? "?"}) — ${(ev.reasons ?? ["sem motivo registrado"]).slice(0, 2).join("; ")}`.slice(0, 300);
  if (!ev.codeSha || !programmatic.code?.length || ev.codeSha !== codeSha(programmatic.code, programmatic.sceneTimes ?? [])) return "o vídeo mudou depois do julgamento absoluto: NÃO publicável";
  return null;
}
export type GuardMode = "run" | "redo" | "approval" | "validate";
/** Piloto/refação bloqueiam; "somente aprovação" leva o veredito à pessoa; validate não agenda. */
export function publicationGuard(programmatic: Parameters<typeof publishBlock>[0], mode: GuardMode): { action: "allow" | "block" | "note"; why?: string } {
  const why = mode === "validate" ? null : publishBlock(programmatic);
  return why ? { action: mode === "approval" ? "note" : "block", why } : { action: "allow" };
}
