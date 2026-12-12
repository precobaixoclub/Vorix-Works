/**
 * TRAVA DE PUBLICAÇÃO do vídeo programático — a MESMA regra no piloto e no backend (última porta). Nenhum caminho
 * automático (agendamento, publicar agora, refação) segue sem `publishable: true` emitido para ESTA versão.
 *
 * O veredito fica preso à versão EFETIVAMENTE julgada por uma cadeia de hashes:
 *   código + tempos (codeSha) → render julgado (renderSha, bytes do MP4 cujos quadros foram avaliados)
 *   → fonte enviada à fila (sourceSha: o host só a carimba se o MP4 empacotado saiu do render julgado)
 *   → arquivo final (o worker registra `finish.sourceSha` = fonte que ele de fato fechou e `finish.finalSha`)
 *   + áudio declarado (audioSha: locução, voz, música, ganho, efeitos sonoros).
 * Qualquer elo trocado (material, parâmetro de render, música, locução, efeito, MP4 final) derruba a aprovação.
 */
import { createHash } from "node:crypto";

export type PublishVerdict = { publishable: boolean; minLayer?: number; reasons?: readonly string[]; codeSha?: string; renderSha?: string; sourceSha?: string; audioSha?: string };
const sha = (s: string | Buffer): string => createHash("sha256").update(s).digest("hex");

/** Identidade do vídeo julgado: composições + tempos das cenas (mesmo código com outros tempos é outro vídeo). */
export const codeSha = (files: readonly { path: string; content: string }[], times: readonly { start: number; end: number }[] = []): string =>
  sha(`${[...files].sort((a, b) => (a.path < b.path ? -1 : 1)).map((f) => `${f.path}\n${f.content}`).join("\n---\n")}\n#${times.map((t) => `${t.start.toFixed(2)}-${t.end.toFixed(2)}`).join("|")}`);

/** JSON canônico (chaves ordenadas, undefined fora) — o mesmo áudio sempre gera o mesmo hash. */
function canonical(v: unknown): string {
  if (v === undefined || v === null) return "null";
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (typeof v === "object") return `{${Object.keys(v as object).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v);
}
type AudioPart = { audio?: unknown; narration?: { script?: string; voice?: string; engine?: string; model?: string; /** locução retida (fora dos requisitos) */ hold?: string } | null };
/** Áudio DECLARADO da versão: tudo o que o fechamento usa para gerar o som do MP4 final — inclusive o MOTOR e a VERSÃO
 * do modelo de voz (outro modelo com o mesmo texto é outro áudio). */
export const audioSha = (p: AudioPart): string => sha(canonical({ audio: p.audio ?? null, narration: p.narration ? { script: p.narration.script ?? "", voice: p.narration.voice ?? "", engine: p.narration.engine ?? "", model: p.narration.model ?? "" } : null }));
export const fileSha = (bytes: Buffer): string => sha(bytes);

type Programmatic = AudioPart & {
  code?: readonly { path: string; content: string }[];
  sceneTimes?: readonly { start: number; end: number }[];
  evaluation?: PublishVerdict;
  finish?: { sourceSha?: string; finalSha?: string; audioReview?: { failed: readonly string[]; manual: readonly string[] } } | null;
  /** Mudança de conceito declarada pelo estúdio: só segue com revalidação humana. */
  conceptChange?: string;
};
const wantsAudio = (p: Programmatic) => { const a = p.audio as { narration?: boolean; music?: { mode?: string } } | undefined; return Boolean(a?.narration) || (a?.music?.mode !== undefined && a.music.mode !== "none"); };

/** Voz e mixagem são SUBJETIVAS: sem avaliador automático confiável, vídeo com áudio só segue com aprovação humana. */
export function humanReviewRequired(programmatic: Programmatic | undefined | null): string | null {
  // Locução RETIDA (12/12/2026): fora dos requisitos mínimos (palavra perdida, som a mais, naturalidade fora da referência
  // da empresa) — o motivo medido vai para a pessoa; nunca segue sem avaliação humana.
  const hold = programmatic?.narration?.hold;
  if (hold) return `locução retida para avaliação humana: ${String(hold).slice(0, 200)}`;
  if (!programmatic || !wantsAudio(programmatic)) return null;
  return "naturalidade da voz e qualidade da mixagem exigem aprovação humana (sem avaliador automático confiável)";
}

/**
 * Motivo do bloqueio (null = liberado). `finalSha` = hash dos bytes que vão ser publicados (o backend calcula do
 * storage; o piloto passa o do status). Vídeo não programático não é afetado — mas um rascunho que se declara
 * programático (ou cuja fonte é um render programático) SEM os metadados é bloqueado (ver `isProgrammaticVersion`).
 */
export function publishBlock(programmatic: Programmatic | undefined | null, ctx: { finalSha?: string } = {}): string | null {
  if (!programmatic) return null;
  const ev = programmatic.evaluation;
  if (!ev) return "julgamento absoluto ausente: NÃO publicável";
  if (ev.publishable !== true) return `julgamento absoluto: NÃO publicável (menor camada ${ev.minLayer ?? "?"}) — ${(ev.reasons ?? ["sem motivo registrado"]).slice(0, 2).join("; ")}`.slice(0, 300);
  if (!ev.codeSha || !programmatic.code?.length || ev.codeSha !== codeSha(programmatic.code, programmatic.sceneTimes ?? [])) return "o vídeo mudou depois do julgamento absoluto: NÃO publicável";
  if (!ev.audioSha || ev.audioSha !== audioSha(programmatic)) return "o áudio (locução, voz, música ou efeitos) mudou depois do julgamento: NÃO publicável";
  if (!ev.renderSha || !ev.sourceSha) return "o veredito não está ligado ao render julgado: NÃO publicável";
  const fin = programmatic.finish;
  if (!fin?.sourceSha || fin.sourceSha !== ev.sourceSha) return "o MP4 fechado não saiu do render julgado: NÃO publicável";
  if (!fin.finalSha) return "o arquivo final não foi registrado pelo fechamento: NÃO publicável";
  // A avaliação OBJETIVA do áudio final não pode ser pulada: sem ela (ou com falha medida), nada segue.
  if (wantsAudio(programmatic) && !fin.audioReview) return "avaliação objetiva do áudio final não executada: NÃO publicável";
  if (fin.audioReview?.failed.length) return `áudio final reprovado na medição (${fin.audioReview.failed.join(", ")}): NÃO publicável`;
  if (ctx.finalSha !== undefined && ctx.finalSha !== fin.finalSha) return "o MP4 final mudou depois do fechamento: NÃO publicável";
  // O estúdio declarou que descaracterizou o conceito aprovado: sem revalidação humana, nada é publicado sozinho.
  if (programmatic.conceptChange) return `mudança de conceito declarada pelo estúdio aguarda revalidação: ${String(programmatic.conceptChange).slice(0, 200)}`;
  return null;
}

/** Versão programática? Pelo rascunho OU pela fonte (render programático na fila) — metadados ausentes não liberam. */
export function isProgrammaticVersion(draft: { strategy?: unknown; programmatic?: unknown } | undefined | null, sourceKeys: readonly (string | undefined)[] = []): boolean {
  return Boolean(draft?.programmatic) || draft?.strategy === "programmatic" || sourceKeys.some((k) => typeof k === "string" && /(^|\/)programmatic-[a-f0-9]{12,}\.mp4$/.test(k));
}

/** Trava pela VERSÃO inteira: programática sem metadados = bloqueada; outros tipos de conteúdo seguem como antes. */
export function versionPublishBlock(draft: { strategy?: unknown; programmatic?: Programmatic } | undefined | null, opts: { sourceKeys?: readonly (string | undefined)[]; finalSha?: string } = {}): string | null {
  if (!isProgrammaticVersion(draft, opts.sourceKeys)) return null;
  if (!draft?.programmatic) return "vídeo programático sem os metadados de julgamento: NÃO publicável";
  return publishBlock(draft.programmatic, { ...(opts.finalSha !== undefined ? { finalSha: opts.finalSha } : {}) });
}

export type GuardMode = "run" | "redo" | "approval" | "validate";
/** Piloto/refação bloqueiam; "somente aprovação" leva o veredito à pessoa; validate não agenda. */
export function publicationGuard(version: Parameters<typeof versionPublishBlock>[0], mode: GuardMode, opts: Parameters<typeof versionPublishBlock>[1] = {}): { action: "allow" | "block" | "note"; why?: string } {
  const why = mode === "validate" ? null : versionPublishBlock(version, opts);
  return why ? { action: mode === "approval" ? "note" : "block", why } : { action: "allow" };
}
