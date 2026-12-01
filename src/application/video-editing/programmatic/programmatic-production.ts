/**
 * ORQUESTRADOR do fluxo programático (o mesmo para piloto, worker e provas). Puro: só importa módulos irmãos sem
 * dependências, para poder ser copiado ao piloto (/opt/vorix-editorial/lib). Toda execução externa entra por portas:
 * - ask: chamada criativa à IA (com imagens) — o orquestrador conta chamadas e tokens e PARA no orçamento;
 * - renderPreview/renderFinal: render no contêiner ISOLADO (sem rede, sem segredos). Erro de CÓDIGO (empacotar/executar)
 *   consome a única correção de compilação; erro de infraestrutura bloqueia sem gastar IA;
 * - narrate: locução local + alinhamento (os tempos das cenas seguem a fala real).
 * Etapas: storyboard+copy → prancha → crítica+correção → (locução) → animação → render final (+ quedas medidas).
 * Bloqueios são explicados (etapa + motivo); nunca devolve vídeo que não renderizou.
 */
import {
  animationPrompt, critiquePrompt, PROGRAMMATIC_BUDGET, sceneTimesFromSpeech, storyboardPrompt, usageSummary,
  type CallUsage, type ProgrammaticBrief, type ProgrammaticOutput,
} from "./programmatic-brief.js";
import { checkComposition, type CompositionFile } from "./composition-check.js";
import { findContentDips, longestStill, type ContentDip } from "./transition-check.js";

export type AskResult = { output: ProgrammaticOutput; usage: { inputTokens: number; cachedInputTokens: number; outputTokens: number } };
export type RenderFailure = { ok: false; error: string; kind: "code" | "infra" };
export type SceneTime = ReturnType<typeof sceneTimesFromSpeech>[number];
export type Narration = { audio: string; seconds: number; words: { word: string; start: number; end: number }[]; coverage?: number; script: string };
export type ProgrammaticPorts = {
  ask(stage: string, prompt: string, images: readonly string[]): Promise<AskResult>;
  renderPreview(files: readonly CompositionFile[], frames: readonly number[], name: string): Promise<{ ok: true; sheet: string } | RenderFailure>;
  renderFinal(files: readonly CompositionFile[], plan: { seconds: number; sceneTimes?: SceneTime[] }): Promise<{ ok: true; video: string; luma?: { fps: number; values: number[]; motion?: number[] }; dips?: ContentDip[] } | RenderFailure>;
  narrate?(sceneVoices: readonly string[]): Promise<{ audio: string; seconds: number; words: { word: string; start: number; end: number }[]; coverage?: number }>;
  materialThumbs?: readonly string[];
  log?(message: string, data?: unknown): void;
  now?(): number;
};

export type ProgrammaticResult =
  | { ok: true; video: string; narration?: Narration; copy: ProgrammaticOutput["copy"]; code: CompositionFile[]; rationale: string; storyboards: string[]; seconds: number; sceneTimes?: SceneTime[]; transitions: { dips: ContentDip[]; ok: boolean; measured: boolean; longestStill?: { at: number; seconds: number } }; usage: ReturnType<typeof usageSummary>; calls: CallUsage[]; notes: string[] }
  | { ok: false; blocked: { stage: string; reason: string }; usage: ReturnType<typeof usageSummary>; calls: CallUsage[]; notes: string[]; storyboards: string[] };

export const SCENES_RE = /export const SCENES\s*=\s*(\d+)/;
export const sceneCount = (files: readonly CompositionFile[], fallback = 5) => Math.max(1, Math.min(8, Number(files.find((f) => /Video\.tsx$/.test(f.path))?.content.match(SCENES_RE)?.[1] ?? fallback)));
export const keyframes = (scenes: number) => Array.from({ length: scenes }, (_, i) => i * 10 + 5);
const codeOf = (files: readonly CompositionFile[]) => files.map((f) => `--- ${f.path}\n${f.content}`).join("\n");

class Blocked extends Error { constructor(readonly stage: string, reason: string) { super(reason); } }

export async function produceProgrammaticVideo(input: ProgrammaticBrief, ports: ProgrammaticPorts): Promise<ProgrammaticResult> {
  let brief = input;
  const calls: CallUsage[] = [], notes: string[] = [], storyboards: string[] = [];
  const now = ports.now ?? Date.now;
  const log = ports.log ?? (() => undefined);
  let creative = 0, fixes = 0;
  const spent = () => calls.reduce((a, c) => a + c.inputTokens, 0);
  const ask = async (stage: string, prompt: string, images: readonly string[], kind: "creative" | "fix") => {
    if (kind === "creative" && creative >= PROGRAMMATIC_BUDGET.creativeCalls) throw new Blocked(stage, `orçamento de ${PROGRAMMATIC_BUDGET.creativeCalls} chamadas criativas esgotado`);
    if (spent() >= PROGRAMMATIC_BUDGET.inputTokens) throw new Blocked(stage, `orçamento de ${PROGRAMMATIC_BUDGET.inputTokens} tokens de entrada esgotado (${spent()})`);
    if (kind === "creative") creative += 1; else fixes += 1;
    const t0 = now();
    const r = await ports.ask(stage, prompt, images);
    calls.push({ stage, ms: now() - t0, ...r.usage });
    log(`ia ${stage}`, { in: r.usage.inputTokens, cache: r.usage.cachedInputTokens, out: r.usage.outputTokens });
    return r.output;
  };
  /**
   * Análise estática + render. Problema de CÓDIGO usa a única correção (se houver); infraestrutura bloqueia.
   * Devolve null quando não há como seguir com este código (quem chama decide: bloquear ou manter o anterior).
   */
  const attempt = async <T extends { ok: true }>(stage: string, out: ProgrammaticOutput, basePrompt: string, render: (files: readonly CompositionFile[]) => Promise<T | RenderFailure>, allowFix: boolean): Promise<{ out: ProgrammaticOutput; result: T } | null> => {
    for (let round = 0; ; round += 1) {
      const st = checkComposition(out.files);
      const result: T | RenderFailure = st.ok ? await render(out.files) : { ok: false, error: `ANÁLISE ESTÁTICA recusou: ${st.issues.join("; ")}`, kind: "code" };
      if (result.ok) return { out, result: result as T };
      const failure = result as RenderFailure;
      if (failure.kind === "infra") throw new Blocked(stage, `infraestrutura do render isolado: ${failure.error.slice(-300)}`);
      if (round > 0 || !allowFix || fixes >= PROGRAMMATIC_BUDGET.compileFixes) { notes.push(`${stage}: código não executa (${failure.error.slice(0, 200)})`); return null; }
      out = await ask(`${stage}-compilacao`, `${basePrompt}\n\nSEU CÓDIGO NÃO PASSOU NA VERIFICAÇÃO/EXECUÇÃO. Corrija só o necessário e devolva TODOS os arquivos (mesma copy).\n${failure.error.slice(0, 4000)}\n\nCÓDIGO:\n${codeOf(out.files)}`, [], "fix");
    }
  };
  try {
    // 1) estratégia + copy + storyboard (quadros-chave estáticos)
    const p1 = storyboardPrompt(brief);
    const first = await attempt("storyboard", await ask("storyboard", p1, ports.materialThumbs ?? [], "creative"), p1, (files) => ports.renderPreview(files, keyframes(sceneCount(files)), "storyboard-1"), true);
    if (!first) throw new Blocked("storyboard", "o storyboard não executa dentro do limite de correções");
    let sb = first.out;
    storyboards.push(first.result.sheet);
    // 2) crítica da prancha + correção (mesma chamada). Se a revisão não executar, mantém o storyboard 1 (sem nova IA).
    const p2 = critiquePrompt(brief, codeOf(sb.files));
    const revised = await attempt("critica", await ask("critica", p2, [storyboards[0]!], "creative"), p2, (files) => ports.renderPreview(files, keyframes(sceneCount(files)), "storyboard-2"), false);
    if (revised) { sb = revised.out; storyboards.push(revised.result.sheet); } else notes.push("storyboard revisado não executa; segue o 1º");
    // 3) locução (antes da animação: os tempos das cenas seguem a fala real)
    let narration: Narration | undefined, sceneTimes: SceneTime[] | undefined;
    if (brief.narration) {
      if (!ports.narrate) throw new Blocked("locucao", "narração ligada, mas o motor de voz não está disponível");
      const voices = sb.copy.scenes.map((s) => s.voice.trim()).filter(Boolean);
      if (!voices.length) throw new Blocked("locucao", "narração ligada, mas a copy não trouxe locução");
      const n = await ports.narrate(voices);
      // A duração SEGUE A FALA: termina ~2 s depois da última palavra (cartão final com respiro, sem sobra parada).
      const total = Math.max(8, Math.min(brief.seconds + 4, Math.ceil(n.seconds + 2.2)));
      if (total !== brief.seconds) notes.push(`locução de ${n.seconds.toFixed(1)} s: duração ajustada de ${brief.seconds} para ${total} s (o vídeo segue a fala)`);
      sceneTimes = sceneTimesFromSpeech(voices, n.words, total);
      narration = { audio: n.audio, seconds: n.seconds, words: n.words, ...(n.coverage !== undefined ? { coverage: n.coverage } : {}), script: voices.join(" ") };
      brief = { ...brief, seconds: total };
    }
    // 4) animação do storyboard aprovado + render final
    const p3 = animationPrompt(brief, codeOf(sb.files), sb.rationale, sceneTimes);
    const final = await attempt("animacao", await ask("animacao", p3, storyboards.slice(-1), "creative"), p3, (files) => ports.renderFinal(files, { seconds: brief.seconds, sceneTimes }), true);
    if (!final) throw new Blocked("animacao", "a animação não executa dentro do limite de correções");
    // 5) quedas de conteúdo nas transições (medidas, sem IA)
    const measured = Boolean(final.result.dips || final.result.luma);
    const dips = final.result.dips ?? (final.result.luma ? findContentDips(final.result.luma.values, final.result.luma.fps) : []);
    if (dips.length) notes.push(`quedas de conteúdo nas transições: ${dips.map((d) => `${d.at}s (${Math.round(d.depth * 100)}%)`).join(", ")}`);
    if (!measured) notes.push("transições não medidas (sem brilho por quadro)");
    let still = final.result.luma?.motion ? longestStill(final.result.luma.motion, final.result.luma.fps) : undefined;
    // CORREÇÃO DIRIGIDA PELA MEDIÇÃO (usa a única correção do orçamento, se sobrou): o trecho exato vai para a IA.
    if (still && still.seconds > 2 && fixes < PROGRAMMATIC_BUDGET.compileFixes && spent() < PROGRAMMATIC_BUDGET.inputTokens) {
      const scene = sceneTimes?.find((t) => still!.at >= t.start - 0.05 && still!.at < t.end);
      const fixPrompt = `${p3}

MEDIÇÃO DO VÍDEO RENDERIZADO: a imagem fica PARADA de ${still.at.toFixed(1)} s a ${(still.at + still.seconds).toFixed(1)} s (${still.seconds} s)${scene ? `, na cena ${scene.scene + 1}` : ""}. Corrija SÓ isso: mantenha todo o resto idêntico e crie movimento contínuo e elegante nesse trecho até o fim dele (sem novos textos, sem novos dados). Devolva TODOS os arquivos.

CÓDIGO ATUAL:
${codeOf(final.out.files)}`;
      const adjusted = await ask("animacao-ajuste", fixPrompt, storyboards.slice(-1), "fix");
      const st = checkComposition(adjusted.files);
      const again = st.ok ? await ports.renderFinal(adjusted.files, { seconds: brief.seconds, sceneTimes }) : ({ ok: false, error: st.issues.join("; "), kind: "code" } as RenderFailure);
      if (again.ok && again.luma?.motion) {
        const still2 = longestStill(again.luma.motion, again.luma.fps);
        const dips2 = findContentDips(again.luma.values, again.luma.fps);
        if (still2.seconds < still.seconds && dips2.length <= dips.length) {
          notes.push(`ajuste dirigido: trecho parado ${still.seconds}s → ${still2.seconds}s`);
          final.out = adjusted; (final.result as { video: string }).video = again.video; still = still2; dips.splice(0, dips.length, ...dips2);
        } else notes.push(`ajuste dirigido não melhorou (${still2.seconds}s); mantida a versão anterior`);
      } else notes.push(`ajuste dirigido não executou: ${again.ok ? "sem medição" : (again as RenderFailure).error.slice(0, 160)}`);
    }
    if (still && still.seconds > 2) notes.push(`trecho parado de ${still.seconds}s em ${still.at}s`);
    return { ok: true, video: final.result.video, narration, copy: { ...final.out.copy, scenes: sb.copy.scenes }, code: final.out.files, rationale: final.out.rationale, storyboards, seconds: brief.seconds, sceneTimes, transitions: { dips, ok: measured && dips.length === 0, measured, ...(still ? { longestStill: still } : {}) }, usage: usageSummary(calls), calls, notes };
  } catch (e) {
    if (e instanceof Blocked) return { ok: false, blocked: { stage: e.stage, reason: e.message }, usage: usageSummary(calls), calls, notes, storyboards };
    throw e;
  }
}
