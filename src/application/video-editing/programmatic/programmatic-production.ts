/**
 * ORQUESTRADOR do fluxo programático (o mesmo para piloto, worker e provas). Puro: só importa módulos irmãos sem
 * dependências, para poder ser copiado ao piloto (/opt/vorix-editorial/lib). Toda execução externa entra por portas:
 * - ask: chamada criativa à IA (com imagens) — o orquestrador conta chamadas e tokens e PARA no orçamento;
 * - renderPreview/renderFinal: render no contêiner ISOLADO (sem rede, sem segredos). Erro de CÓDIGO (empacotar/executar)
 *   consome a única correção de compilação; erro de infraestrutura bloqueia sem gastar IA;
 * - narrate: locução local + alinhamento (os tempos dos planos seguem a fala real);
 * - record: dossiê da geração (prompts, saídas, prévias, críticas, correções, código).
 * Etapas: direção audiovisual + animação → locução → PRÉVIA ANIMADA (quadros no tempo + texto medido) → crítica
 * audiovisual + correção → render final → revisão medida (ritmo, layout, texto visível) → correções dirigidas (a melhor
 * versão fica). Bloqueios são explicados (etapa + motivo); nunca devolve vídeo que não renderizou.
 */
import {
  assessFrames, assessPrompt, temporalFrames, copyNumbersCheck, correctionPrompt, publishable, critiquePrompt, directedTimeline, directionPrompt, estimatedSceneTimes, judgePrompt, lastSpoken, previewFrames, PROGRAMMATIC_BUDGET, sceneTimesFromSpeech, transitionFrames, usageSummary,
  type AssessOutput, type CallUsage, type JudgeOutput, type MusicTrack, type ProgrammaticBrief, type ProgrammaticOutput, spokenNumbers } from "./programmatic-brief.js";
import { checkComposition, type CompositionFile } from "./composition-check.js";
import { familyPlanPrompt, normalizePlan, planToOutput, type FamilyOptions, type FamilyPlan } from "./family-plan.js";
import { codeSha } from "./publication-guard.js";
import { creativeIndicators, type CreativeIndicators } from "./creative-indicators.js";
import { syncToMusic, type MusicSync, type TrackAnalysis } from "./music-sync.js";
import { findContentDips, longestStill, type ContentDip } from "./transition-check.js";
import { fitPass, type LayoutFit } from "./layout-fit.js";
import { BRAND_DELAY_MAX, brandDelay, emptyBands, obstructionProblems, renderProblems, reviewLayout, reviewObstruction, reviewPacing, reviewText, textProblems, type ProductMaterial, type LayoutReview, type LayoutSample, type PacingReview, type TextReview } from "./render-review.js";

export type AskResult = { output: ProgrammaticOutput; usage: { inputTokens: number; cachedInputTokens: number; outputTokens: number } };
export type RenderFailure = { ok: false; error: string; kind: "code" | "infra" };
export type SceneTime = ReturnType<typeof sceneTimesFromSpeech>[number];
export type Narration = { audio: string; seconds: number; words: { word: string; start: number; end: number }[]; coverage?: number; script: string; engine?: string; model?: string;
  /** Medidas de naturalidade da tomada escolhida e, se ela ficou fora da referência da empresa, o motivo da RETENÇÃO
   * (sem publicação automática até a avaliação humana). */
  natural?: Record<string, unknown>; hold?: string };
export type Timing = { times: readonly { start: number; end: number }[]; seconds: number; beats?: readonly number[] };
export type ProgrammaticPorts = {
  ask(stage: string, prompt: string, images: readonly string[]): Promise<AskResult>;
  /** Modo PLANO DE CENAS: a IA devolve o storyboard estruturado (schema familyPlanSchema), não código. */
  askPlan?(stage: string, prompt: string, images: readonly string[]): Promise<{ output: FamilyPlan; usage: AskResult["usage"] }>;
  /** Prancha da família de composições homologadas (anexa no modo plano). */
  familySheet?: string;
  renderPreview(files: readonly CompositionFile[], frames: readonly number[], name: string, timing?: Timing): Promise<{ ok: true; sheet: string; layout?: LayoutSample[] } | RenderFailure>;
  renderFinal(files: readonly CompositionFile[], plan: { seconds: number; sceneTimes?: SceneTime[]; beats?: readonly number[] }): Promise<FinalRender | RenderFailure>;
  /** ESTÚDIO (03/12/2026): o Claude edita, renderiza e olha a própria prévia num contêiner isolado; devolve a composição. */
  studio?(input: StudioInput): Promise<StudioResult>;
  /** EDIÇÃO PARCIAL (12/12/2026): uma chamada que devolve um PATCH (schema partialEditSchema), sem cache para uso único. */
  askEdit?(stage: string, prompt: string): Promise<{ output: unknown; usage: AskResult["usage"] & { turns?: number } }>;
  narrate?(sceneVoices: readonly string[]): Promise<{ audio: string; seconds: number; words: { word: string; start: number; end: number }[]; coverage?: number; engine?: string; model?: string }>;
  materialThumbs?: readonly string[];
  /** Prancha do CATÁLOGO de receitas (anexa às chamadas criativas). */
  catalogSheet?: string;
  record?(name: string, data: unknown): void | Promise<void>;
  /** Juiz visual antes × depois (prévias nos mesmos tempos). Ausente = decide só a medição. */
  judge?(stage: string, prompt: string, images: readonly string[]): Promise<{ output: JudgeOutput; usage: { inputTokens: number; cachedInputTokens: number; outputTokens: number } }>;
  /** Reposiciona a locução dentro dos planos (timeline dirigida): trechos [from,to] da voz vão para `at`. */
  /** Julgamento ABSOLUTO de publicabilidade (5 camadas) sobre os quadros do vídeo final. */
  assess?(stage: string, prompt: string, images: readonly string[]): Promise<{ output: AssessOutput; usage: { inputTokens: number; cachedInputTokens: number; outputTokens: number } }>;
  respace?(audio: string, placements: readonly { from: number; to: number; at: number }[], total: number): Promise<{ audio: string }>;
  /** AJUSTE DETERMINÍSTICO (11/12/2026): ajustes medidos de layout aplicados pela raiz do kit nos PRÓXIMOS renders. */
  setFits?(fits: readonly LayoutFit[]): void;
  log?(message: string, data?: unknown): void;
  now?(): number;
};

/** Consumo de uma sessão do estúdio (entrada inclui a leitura do cache, como nas demais chamadas). */
export type StudioUsage = { inputTokens: number; cachedInputTokens: number; outputTokens: number; ms?: number; turns?: number };
/**
 * Pedido ao estúdio. Na REFAÇÃO (12/12/2026) o estúdio é o ÚNICO editor criativo: recebe o contexto em camadas
 * (`context`), as cenas do pedido e o que o sistema corrige sozinho (`technical`), com teto operacional próprio.
 */
export type StudioInput = { measured: readonly string[]; words: readonly { word: string; start: number; end: number }[]; seconds: number; redo?: string; context?: string; scenes?: readonly number[]; technical?: readonly string[];
  /** Verificação objetiva do estúdio (check.mjs): tempos das cenas e defeitos medidos ANTES da edição (linha de base). */
  times?: readonly { start: number; end: number }[]; baseline?: number };
export type StudioResult = { ok: boolean; files?: CompositionFile[]; summary?: string; reason?: string; renders?: number; usage?: StudioUsage;
  /** Só na refação: o pedido ficou resolvido? falas novas (cena 1-based), escopo/justificativa, diagnóstico e motivo de encerramento. */
  resolved?: boolean; copy?: { scene: number; headline: string; voice: string }[]; scope?: "local" | "amplo"; justification?: string; diagnosis?: string; stop?: string;
  /** Produção (12/12/2026): veredito do próprio estúdio sobre a última prévia (julgamento obrigatório no modo estúdio,
   * sem chamada extra) e mudança de conceito declarada (vai para a revalidação). */
  publishable?: boolean; issues?: string[]; conceptChange?: string };
/** Sessões do estúdio entram no consumo registrado da versão (04/12/2026: não eram contadas — o maior gasto não aparecia). */
export const studioCall = (stage: string, usage: StudioUsage | undefined, ms: number): CallUsage | undefined =>
  usage ? { stage, ms: usage.ms ?? ms, inputTokens: usage.inputTokens, cachedInputTokens: usage.cachedInputTokens, outputTokens: usage.outputTokens } : undefined;
export type FinalRender = { ok: true; video: string; luma?: { fps: number; values: number[]; motion?: number[]; change1s?: number[] }; layout?: LayoutSample[]; dips?: ContentDip[] };
export type RenderReview = { pacing: PacingReview; layout: LayoutReview; text?: TextReview; problems: string[] };
export type TextContext = { cta?: string; brand?: string; logoFiles?: readonly string[]; internalCodes?: readonly string[]; materials?: readonly ProductMaterial[] };

/** Revisão MEDIDA de um render final (pausas classificadas, encerramento, progressão, layout real, TEXTO VISÍVEL) + quedas. */
export function reviewRender(r: FinalRender, ctx: { seconds: number; words?: Narration["words"]; sceneTimes?: SceneTime[]; text?: TextContext }): { dips: ContentDip[]; measured: boolean; review?: RenderReview } {
  const measured = Boolean(r.dips || r.luma);
  const dips = r.dips ?? (r.luma ? findContentDips(r.luma.values, r.luma.fps) : []);
  if (!r.luma?.motion) return { dips, measured };
  const pacing = reviewPacing({ motion: r.luma.motion, ...(r.luma.change1s ? { change1s: r.luma.change1s } : {}), fps: r.luma.fps, seconds: ctx.seconds, ...(ctx.words ? { words: ctx.words } : {}), ...(ctx.sceneTimes ? { sceneTimes: ctx.sceneTimes } : {}), ...(r.layout ? { layout: r.layout } : {}) });
  const layout = reviewLayout(r.layout);
  const text = ctx.text ? reviewText(r.layout, { seconds: ctx.seconds, ...ctx.text }) : undefined;
  const delay = brandDelay(r.layout, ctx.sceneTimes?.at(-1)?.start, ctx.text?.logoFiles ?? []);
  const late = delay !== null && delay > BRAND_DELAY_MAX ? [`marca ausente nos primeiros ${delay}s do fecho (deve entrar junto com a virada, até ${BRAND_DELAY_MAX}s)`] : [];
  const obstruction = ctx.text?.materials ? obstructionProblems(reviewObstruction(r.layout, ctx.text.materials)) : [];
  const empty = emptyBands(r.layout).map((b) => `tela com faixa VAZIA de ${Math.round(b.share * 100)}% da altura (y ${b.from}–${b.to}px) em ${b.t}s — o elemento dominante deve ocupar 50–80% do quadro`);
  const problems = [...dips.map((d) => `queda de conteúdo na transição em ${d.at}s (−${Math.round(d.depth * 100)}%)`), ...renderProblems(pacing, layout), ...textProblems(text), ...obstruction, ...late, ...empty];
  return { dips, measured, review: { pacing, layout, ...(text ? { text } : {}), problems } };
}

/** Componentes do kit EFETIVAMENTE usados no código (import + uso em JSX ou chamada) — registro do que foi executado. */
export function componentsUsed(files: readonly CompositionFile[]): { imports: string[]; used: string[]; handwritten: string[] } {
  const code = files.map((f) => f.content).join("\n");
  const imports: string[] = [];
  for (const m of code.matchAll(/import\s*\{([^}]*)\}\s*from\s*["'](\.\.\/(?:\.\.\/)?lib\/[^"']+)["']/g)) for (const n of m[1]!.split(",").map((s) => s.trim().split(/\s+as\s+/)[0]!.trim()).filter(Boolean)) imports.push(`${n} (${m[2]!.replace(/^(\.\.\/)+lib\//, "")})`);
  const used = imports.filter((i) => { const n = i.split(" ")[0]!; return new RegExp(`<${n}[\\s/>]|\\b${n}\\(`).test(code); });
  const handwritten = [...new Set([...code.matchAll(/(?:const|function)\s+([A-Z][A-Za-z0-9]+)\s*(?::\s*React\.FC|=\s*\(|\()/g)].map((m) => m[1]!))].filter((n) => n !== "Video");
  return { imports, used, handwritten };
}

export type ProgrammaticResult =
  | { ok: true; video: string; narration?: Narration; copy: ProgrammaticOutput["copy"]; code: CompositionFile[]; rationale: string; direction?: ProgrammaticOutput["direction"]; components?: string[]; skillsApplied?: ProgrammaticOutput["skillsApplied"]; music?: ProgrammaticOutput["music"]; critique?: string; executed: ReturnType<typeof componentsUsed>; previews: string[]; storyboards: string[]; seconds: number; sceneTimes?: SceneTime[]; transitions: { dips: ContentDip[]; ok: boolean; measured: boolean; longestStill?: { at: number; seconds: number } }; review?: RenderReview; copyCheck: ReturnType<typeof copyNumbersCheck>; evaluation?: { assessment?: AssessOutput; publishable: boolean; minLayer: number; reasons: string[]; codeSha?: string; basis?: string }; indicators?: CreativeIndicators; indicatorsFor?: (files: readonly CompositionFile[]) => CreativeIndicators; conceptChange?: string; musicSync?: MusicSync; sfx?: { at: number; kind: string }[]; sfxCues?: ProgrammaticOutput["sfx"]; fits?: LayoutFit[]; layoutFit?: { fixed: string[]; unresolved: string[]; renders: number }; corrections: { round: number; origin: string; problems: string[]; before: number; after: number; kept: boolean }[]; usage: ReturnType<typeof usageSummary>; calls: CallUsage[]; notes: string[] }
  | { ok: false; blocked: { stage: string; reason: string }; usage: ReturnType<typeof usageSummary>; calls: CallUsage[]; notes: string[]; storyboards: string[]; previews: string[] };

export const SCENES_RE = /export const SCENES\s*=\s*(\d+)/;
export const sceneCount = (files: readonly CompositionFile[], fallback = 5) => Math.max(1, Math.min(8, Number(files.find((f) => /Video\.tsx$/.test(f.path))?.content.match(SCENES_RE)?.[1] ?? fallback)));
export const keyframes = (scenes: number) => Array.from({ length: scenes }, (_, i) => i * 10 + 5);
export const codeOf = (files: readonly CompositionFile[]) => files.map((f) => `--- ${f.path}\n${f.content}`).join("\n");

class Blocked extends Error { constructor(readonly stage: string, reason: string) { super(reason); } }

/** Contexto de texto do vídeo (para medir chamada, marca e códigos no que foi renderizado). */
// Trecho de anúncio (prova comparativa) não tem fecho: a régua de chamada/marca não se aplica a ele.
const textCtx = (b: ProgrammaticBrief, copy: ProgrammaticOutput["copy"]): TextContext => ({ ...(b.excerpt ? {} : { cta: copy.cta || b.idea.cta, brand: b.brand.name }), logoFiles: b.materials.filter((m) => m.kind === "logo").map((m) => m.file), internalCodes: b.internal?.codes ?? [], materials: b.materials.map((m) => ({ file: m.file, kind: m.kind, ...(m.print ? { print: m.print } : {}) })) });

export type ProduceOptions = { /** Correções medidas que o orquestrador pode gastar (o resto fica para a revisão editorial). */ measuredCorrections?: number; /** Correção pelo julgamento absoluto (desligar em composição fixa/dirigida). */ assessCorrection?: boolean; /** Modo PLANO DE CENAS sobre a biblioteca homologada (a IA seleciona e parametriza; o sistema gera o código). */ family?: FamilyOptions };

export async function produceProgrammaticVideo(input: ProgrammaticBrief, ports: ProgrammaticPorts, options: ProduceOptions = {}): Promise<ProgrammaticResult> {
  let brief = input;
  const calls: CallUsage[] = [], notes: string[] = [], previews: string[] = [];
  const corrections: Extract<ProgrammaticResult, { ok: true }>["corrections"] = [];
  const now = ports.now ?? Date.now;
  const log = ports.log ?? (() => undefined);
  const record = async (name: string, data: unknown) => { try { await ports.record?.(name, data); } catch { /* dossiê nunca derruba a geração */ } };
  let creative = 0, fixes = 0;
  // O estúdio tem teto próprio (turnos e tempo): não consome o orçamento das chamadas avulsas.
  const spent = () => calls.filter((c) => !c.stage.startsWith("estudio")).reduce((a, c) => a + c.inputTokens, 0);
  const fam = options.family && ports.askPlan ? options.family : undefined;
  const sheet = fam && ports.familySheet ? ports.familySheet : ports.catalogSheet;
  const images = (...extra: (string | undefined)[]) => [...extra.filter((x): x is string => Boolean(x)), ...(sheet ? [sheet] : []), ...(ports.materialThumbs ?? [])];
  // Modo plano: o mesmo funil (direção → prévia → crítica → juiz → final → medição → julgamento), mas cada chamada
  // criativa devolve o PLANO; o sistema valida, registra os ajustes e gera o código. Plano vigente:
  let plan: FamilyPlan | undefined;
  /** O plano vigente é sempre o da versão ESCOLHIDA: um plano vetado pelo juiz ou descartado nunca vira base nem áudio. */
  const adopt = (o: ProgrammaticOutput) => { if (fam && o.familyPlan) plan = o.familyPlan as FamilyPlan; };
  /** A trilha encaixada na timeline é a do vídeo: uma revisão não troca a música (os cortes deixariam de cair na batida). */
  let lockedTrack: string | undefined;
  const lockMusic = (o: ProgrammaticOutput): ProgrammaticOutput => {
    if (!lockedTrack || !o.music || o.music.choice === lockedTrack) return o;
    notes.push(`trilha "${o.music.choice}" ignorada na revisão: a timeline está encaixada em "${lockedTrack}"`);
    const fp = o.familyPlan as FamilyPlan | undefined;
    return { ...o, music: { ...o.music, choice: lockedTrack }, ...(fp ? { familyPlan: { ...fp, music: { ...fp.music, choice: lockedTrack } } } : {}) };
  };
  const askPlan = async (stage: string, ctx: { problems?: readonly string[]; times?: string }, imgs: readonly string[]): Promise<{ output: ProgrammaticOutput; usage: AskResult["usage"]; prompt: string }> => {
    const kind = stage === "direcao" ? "direcao" : stage === "critica" ? "critica" : "correcao";
    const prompt = familyPlanPrompt(brief, fam!, { kind, ...(plan ? { plan } : {}), ...(ctx.problems ? { problems: ctx.problems } : {}), ...(ctx.times ? { times: ctx.times } : {}) });
    const r = await ports.askPlan!(stage, prompt, imgs);
    const norm = normalizePlan(r.output, brief, fam!);
    if (plan && norm.plan.scenes.length !== plan.scenes.length) {
      notes.push(`${stage}: o plano revisado mudou o número de cenas (${plan.scenes.length} → ${norm.plan.scenes.length}) com a locução já gravada; mantido o plano anterior`);
      return { output: planToOutput(plan, [], brief.materials), usage: r.usage, prompt };
    }
    if (norm.adjustments.length) notes.push(`${stage}: ajustes do sistema no plano — ${norm.adjustments.join("; ")}`);
    plan = norm.plan;
    await record(`plano-${stage}`, { plan, adjustments: norm.adjustments });
    return { output: planToOutput(plan, norm.adjustments, brief.materials), usage: r.usage, prompt };
  };
  const ask = async (stage: string, prompt: string, imgs: readonly string[], kind: "creative" | "fix" | "correction", ctx: { problems?: readonly string[]; times?: string } = {}) => {
    if (kind === "creative" && creative >= PROGRAMMATIC_BUDGET.creativeCalls) throw new Blocked(stage, `orçamento de ${PROGRAMMATIC_BUDGET.creativeCalls} chamadas criativas esgotado`);
    if (spent() >= PROGRAMMATIC_BUDGET.inputTokens) throw new Blocked(stage, `orçamento de ${PROGRAMMATIC_BUDGET.inputTokens} tokens de entrada esgotado (${spent()})`);
    if (kind === "creative") creative += 1; else if (kind === "fix") fixes += 1;
    const t0 = now();
    if (fam) {
      const r = await askPlan(stage, ctx, imgs);
      calls.push({ stage, ms: now() - t0, ...r.usage });
      log(`ia ${stage} (plano)`, { in: r.usage.inputTokens, cache: r.usage.cachedInputTokens, out: r.usage.outputTokens });
      await record(`${String(calls.length).padStart(2, "0")}-${stage}`, { prompt: r.prompt, images: imgs.map((i) => i.split(/[\\/]/).pop()), output: r.output, usage: r.usage });
      return r.output;
    }
    const r = await ports.ask(stage, prompt, imgs);
    calls.push({ stage, ms: now() - t0, ...r.usage });
    log(`ia ${stage}`, { in: r.usage.inputTokens, cache: r.usage.cachedInputTokens, out: r.usage.outputTokens });
    await record(`${String(calls.length).padStart(2, "0")}-${stage}`, { prompt, images: imgs.map((i) => i.split(/[\\/]/).pop()), output: r.output, usage: r.usage });
    return r.output;
  };
  /** Juiz visual: compara duas prévias nos mesmos quadros. Sem juiz, devolve undefined (decide a medição). */
  const judge = async (stage: string, motivo: string, before: string, after: string): Promise<JudgeOutput | undefined> => {
    if (!ports.judge || spent() >= PROGRAMMATIC_BUDGET.inputTokens) return undefined;
    const t0 = now();
    try {
      const r = await ports.judge(stage, judgePrompt(brief, motivo), [before, after]);
      calls.push({ stage, ms: now() - t0, ...r.usage });
      log(`ia ${stage}`, { in: r.usage.inputTokens, better: r.output.better });
      await record(`${String(calls.length).padStart(2, "0")}-${stage}`, { motivo, images: [before, after].map((i) => i.split(/[\\/]/).pop()), output: r.output, usage: r.usage });
      return r.output;
    } catch (e) { notes.push(`${stage}: juiz indisponível (${String((e as Error).message).slice(0, 120)})`); return undefined; }
  };
  /** Análise estática + render. Problema de CÓDIGO usa a única correção de compilação; infraestrutura bloqueia. */
  const attempt = async <T extends { ok: true }>(stage: string, out: ProgrammaticOutput, basePrompt: string, render: (files: readonly CompositionFile[]) => Promise<T | RenderFailure>, allowFix: boolean): Promise<{ out: ProgrammaticOutput; result: T } | null> => {
    for (let round = 0; ; round += 1) {
      const st = checkComposition(out.files);
      const result: T | RenderFailure = st.ok ? await render(out.files) : { ok: false, error: `ANÁLISE ESTÁTICA recusou: ${st.issues.join("; ")}`, kind: "code" };
      if (result.ok) return { out, result: result as T };
      const failure = result as RenderFailure;
      if (failure.kind === "infra") throw new Blocked(stage, `infraestrutura do render isolado: ${failure.error.slice(-300)}`);
      if (round > 0 || !allowFix || fam || fixes >= PROGRAMMATIC_BUDGET.compileFixes) { notes.push(`${stage}: código não executa (${failure.error.slice(0, 200)})`); return null; }
      const fixed = await ask(`${stage}-compilacao`, `${basePrompt}\n\nSEU CÓDIGO NÃO PASSOU NA VERIFICAÇÃO/EXECUÇÃO. Corrija só o necessário e devolva TODOS os arquivos e os demais campos (mesma copy).\n${failure.error.slice(0, 4000)}\n\nCÓDIGO:\n${codeOf(out.files)}`, [], "fix");
      out = { ...fixed, copy: out.copy };
    }
  };
  try {
    // 1) DIREÇÃO AUDIOVISUAL plano a plano + composição ANIMADA (com as receitas, as competências e o catálogo)
    const p1 = directionPrompt(brief);
    const raw1 = await ask("direcao", p1, images(), "creative");
    // Roteiro fixo: a fala é a do roteiro (a IA decide só a imagem, o movimento e os títulos).
    const out1: ProgrammaticOutput = brief.script?.length ? { ...raw1, copy: { ...raw1.copy, scenes: brief.script.map((x, i) => ({ voice: x.voice, headline: raw1.copy.scenes[i]?.headline ?? x.headline ?? "" })) } } : raw1;
    // Números falados por extenso (preço, %, quantidade): a voz lê certo e a sincronia conta as mesmas palavras.
    const voices = out1.copy.scenes.map((s) => spokenNumbers(s.voice.trim()));
    // 2) LOCUÇÃO antes da prévia: os tempos dos planos seguem a fala real (o código lê SCENE_TIMES do timing).
    let narration: Narration | undefined;
    let sceneTimes: SceneTime[];
    let musicSync: MusicSync | undefined;
    if (brief.narration) {
      if (!ports.narrate) throw new Blocked("locucao", "narração ligada, mas o motor de voz não está disponível");
      if (!voices.filter(Boolean).length) throw new Blocked("locucao", "narração ligada, mas a copy não trouxe locução");
      const n = await ports.narrate(voices.filter(Boolean));
      const total = Math.max(8, Math.min(brief.seconds + 4, Math.ceil((lastSpoken(n) + 1.6) * 2) / 2));
      if (total !== brief.seconds) notes.push(`locução de ${n.seconds.toFixed(1)} s: duração ajustada de ${brief.seconds} para ${total} s (o vídeo segue a fala)`);
      sceneTimes = sceneTimesFromSpeech(voices.filter(Boolean), n.words, total);
      narration = { audio: n.audio, seconds: n.seconds, words: n.words, ...(n.coverage !== undefined ? { coverage: n.coverage } : {}), script: voices.filter(Boolean).join(" "), ...(n.engine ? { engine: n.engine, model: n.model } : {}) };
      brief = { ...brief, seconds: total };
      // TIMELINE DIRIGIDA: os planos têm a duração que a direção pediu (suspense, câmera, revelação, leitura); a fala
      // é reposicionada dentro deles, com pausas — o vídeo não encolhe até a locução.
      const planned = (out1.direction?.shots ?? []).map((x) => (typeof x.seconds === "number" && x.seconds > 0 ? x.seconds : undefined));
      if (ports.respace && planned.some((x) => x !== undefined)) {
        const counts = voices.filter(Boolean).map((v) => v.split(/\s+/).filter(Boolean).length);
        let k = 0;
        const lines = counts.map((c) => { const ws = n.words.slice(k, k + c); k += c; return { from: Math.max(0, (ws[0]?.start ?? 0) - 0.04), to: (ws.at(-1)?.end ?? ws[0]?.end ?? 0) + 0.06 }; });
        const plan = directedTimeline(lines, planned, { maxTotal: Math.max(input.seconds, total) + 3 });
        // Aplica quando a direção pede, em QUALQUER plano, mais tempo do que a fala daria (suspense, câmera, leitura).
        if (plan.shots.some((x, i) => (x.end - x.start) - ((sceneTimes[i]?.end ?? 0) - (sceneTimes[i]?.start ?? 0)) > 0.4) || plan.total > total + 0.4) {
          const re = await ports.respace(n.audio, plan.placements, plan.total);
          const shift = (w: { start: number; end: number }, i: number) => { const pl = plan.placements[i]!; return { start: +(w.start - pl.from + pl.at).toFixed(3), end: +(w.end - pl.from + pl.at).toFixed(3) }; };
          let j = 0;
          const words = counts.flatMap((c, i) => { const ws = n.words.slice(j, j + c); j += c; return ws.map((w) => ({ ...w, ...shift(w, i) })); });
          sceneTimes = plan.shots.map((x, i) => ({ scene: i, start: x.start, end: x.end, voice: voices.filter(Boolean)[i]! }));
          narration = { ...narration, audio: re.audio, words, seconds: plan.total };
          notes.push(`timeline dirigida: ${total}s pela fala → ${plan.total}s pela direção (planos: ${plan.shots.map((x) => (x.end - x.start).toFixed(1)).join(" / ")} s); locução reposicionada com pausas`);
          brief = { ...brief, seconds: plan.total };
          await record("timeline", { speechTotal: total, planned, plan });
        }
      }
    } else if (fam && brief.music?.catalog?.length) {
      // SEM NARRAÇÃO + PLANO: a MÚSICA guia a timeline — cada virada de cena na batida e o trecho da faixa escolhido para
      // o impacto cair na entrada do fecho (determinístico, sem IA; a IA decidiu durações, trilha e fecho).
      const planned = (out1.direction?.shots ?? []).map((x) => (typeof x.seconds === "number" && x.seconds > 0 ? x.seconds : 3));
      const track = brief.music.catalog.find((t) => t.id === out1.music?.choice) as (MusicTrack & { analysis?: TrackAnalysis }) | undefined;
      if (track?.analysis) {
        musicSync = syncToMusic(track.id, track.analysis, planned);
        sceneTimes = musicSync.times.map((x) => ({ ...x, voice: "" }));
        brief = { ...brief, seconds: musicSync.seconds };
        lockedTrack = musicSync.trackId;
        notes.push(`sincronia musical (${track.id}): ${musicSync.notes.join("; ")}`);
        await record("sincronia-musical", musicSync);
      } else {
        let acc = 0;
        sceneTimes = planned.map((d, i) => { const r = { scene: i, start: +acc.toFixed(2), end: +(acc + d).toFixed(2), voice: "" }; acc += d; return r; });
        brief = { ...brief, seconds: +acc.toFixed(2) };
        notes.push(`trilha "${out1.music?.choice ?? "?"}" sem análise musical: tempos da direção (${planned.join(" / ")} s)`);
      }
    } else sceneTimes = estimatedSceneTimes(out1.copy.scenes.map((s) => s.headline), brief.seconds);
    const timing = { times: sceneTimes, seconds: brief.seconds, ...(musicSync ? { beats: musicSync.beats } : {}) };
    const finalPlan = () => ({ seconds: brief.seconds, sceneTimes, ...(musicSync ? { beats: musicSync.beats } : {}) });
    const copyCheck = copyNumbersCheck(out1.copy, brief.facts);
    if (copyCheck.unknown.length) notes.push(`copy com número fora dos fatos: ${copyCheck.unknown.join(", ")}`);
    if (copyCheck.codes.length) notes.push(`copy com provável código interno: ${copyCheck.codes.join(", ")}`);
    // 3) PRÉVIA ANIMADA de baixo custo: quadros no início/meio/fim de cada plano e ao redor de cada transição + texto medido
    const frames = previewFrames(sceneTimes);
    const prev = await attempt("direcao", out1, p1, (files) => ports.renderPreview(files, frames, "previa-1", timing), true);
    if (!prev) throw new Blocked("direcao", "a composição não executa dentro do limite de correções");
    let current = prev.out;
    previews.push(prev.result.sheet);
    const tctx = textCtx(brief, current.copy);
    const prevText = reviewText(prev.result.layout, { seconds: brief.seconds, ...tctx });
    const prevLayout = reviewLayout(prev.result.layout);
    const measuredPreview = [...textProblems({ ...prevText, ending: { ...prevText.ending, cta: true, brand: true } }), ...prevLayout.unsafe.map((u) => `texto "${u.text}" na zona da interface do app (${u.zone}) em ${u.t}s`), ...(prevLayout.persistentOverlaps ?? []).map((o) => `"${o.a}" sobreposto a "${o.b}" em ${o.t}s`)];
    measuredPreview.push(...obstructionProblems(reviewObstruction(prev.result.layout, tctx.materials ?? [])));
    for (const b of emptyBands(prev.result.layout)) measuredPreview.push(`faixa VAZIA de ${Math.round(b.share * 100)}% da altura (y ${b.from}–${b.to}px) em ${b.t}s: o elemento dominante deve ocupar 50–80% do quadro`);
    const kit = componentsUsed(current.files);
    if (kit.handwritten.length) measuredPreview.push(`kit executado: ${kit.used.map((u) => u.split(" ")[0]).join(", ") || "nenhuma receita"}; escrito à mão: ${kit.handwritten.join(", ")} — onde houver receita equivalente, use-a (Compare para A/B e escolha, DetailZoom/CameraMove para câmera e close, PrintReveal para a estampa recortada, Title para títulos animados, LogoLockup para o fecho)`);
    if (!brief.excerpt && !prevText.ending.cta) measuredPreview.push(`a chamada não aparece legível no fecho`);
    if (!brief.excerpt && !prevText.ending.brand) measuredPreview.push(`a marca/logo não aparece no fecho`);
    // Número fora dos fatos reprova o vídeo no fim (03/12/2026: "0,45" e "01" barraram a CMKV depois de 35 min):
    // a correção recebe a ordem de tirar do texto da tela agora, enquanto ainda dá para corrigir.
    const previewNumbers = copyNumbersCheck(current.copy, brief.facts);
    if (previewNumbers.unknown.length) measuredPreview.push(`número(s) ${previewNumbers.unknown.map((n) => `"${n}"`).join(", ")} no texto da tela não está(ão) nos FATOS: o controle final REPROVA o vídeo — tire esse número dos títulos/textos (troque por palavras) sem inventar dado`);
    await record("previa-1-medicoes", { frames, measured: measuredPreview, text: prevText });
    // 4) CRÍTICA AUDIOVISUAL da prévia + correção (mesma chamada). A locução já foi gravada: a fala não muda.
    const inTransition = new Set(transitionFrames(sceneTimes, frames));
    const p2 = critiquePrompt(brief, codeOf(current.files), { times: `${frames.map((f) => `${(f / 30).toFixed(2)}${inTransition.has(f) ? "(transição)" : ""}`).join(", ")} — quadros "(transição)" estão NO MEIO de uma passagem/entrada: não são estado final`, measured: measuredPreview });
    // Modo plano + prévia SEM defeito medido: a crítica é dispensada (nas provas ela foi barrada pelo juiz ou piorou o
    // vídeo; economiza crítica + prévia 2 + juiz). O julgamento absoluto e a correção fundamentada continuam.
    // ESTÚDIO: quando ligado, substitui a crítica de uma tacada — o Claude itera vendo os próprios renders.
    const tStudio = now();
    const studio = ports.studio ? await ports.studio({ measured: measuredPreview, words: narration?.words ?? [], seconds: brief.seconds }) : undefined;
    const sc = studioCall("estudio", studio?.usage, now() - tStudio);
    if (sc) { calls.push(sc); log("ia estudio", { in: sc.inputTokens, cache: sc.cachedInputTokens, out: sc.outputTokens }); }
    const studioOut = studio?.ok && studio.files?.length && checkComposition(studio.files).ok ? { ...current, files: studio.files } : undefined;
    if (studio) notes.push(studioOut ? `estúdio do Claude: ${studio.renders ?? "?"} prévia(s) — ${String(studio.summary ?? "").slice(0, 200)}` : `estúdio do Claude sem resultado aproveitável (${String(studio.reason ?? "composição inválida").slice(0, 160)}); segue a crítica`);
    const skipCritique = Boolean(studioOut) || (Boolean(fam) && measuredPreview.length === 0);
    // Mensagem fiel ao motivo (12/12/2026: dizia "prévia sem defeito medido" mesmo com defeitos medidos entregues ao estúdio).
    if (skipCritique) notes.push(studioOut ? `crítica dispensada: o estúdio já iterou olhando as próprias prévias${measuredPreview.length ? ` (recebeu ${measuredPreview.length} defeito(s) medido(s) na prévia)` : ""}` : "crítica dispensada: prévia sem defeito medido (o julgamento absoluto continua valendo)");
    const studioVerdict = studioOut && typeof studio?.publishable === "boolean" ? { publishable: studio.publishable, issues: (studio.issues ?? []).map(String).slice(0, 8), files: studioOut.files } : undefined;
    const conceptChange = studioOut ? String(studio?.conceptChange ?? "").trim().slice(0, 600) : "";
    if (conceptChange) notes.push(`MUDANÇA DE CONCEITO declarada pelo estúdio (revalidar): ${conceptChange}`.slice(0, 400));
    const out2 = studioOut ?? (skipCritique ? current : await ask("critica", p2, fam ? [prev.result.sheet] : images(prev.result.sheet), "creative", { problems: measuredPreview, times: frames.map((f) => `${(f / 30).toFixed(2)}${inTransition.has(f) ? "(transição)" : ""}`).join(", ") }));
    const keepVoice = (raw: ProgrammaticOutput): ProgrammaticOutput => { const o = lockMusic(raw); return ({ ...o, copy: { ...o.copy, scenes: current.copy.scenes.map((s, i) => ({ headline: o.copy.scenes[i]?.headline ?? s.headline, voice: s.voice })) } }); };
    // 4b) JUIZ: a versão criticada só substitui a da direção se não for PIOR visualmente (mesmos quadros).
    let chosen = keepVoice(out2);
    if (ports.judge && !skipCritique) {
      const prev2 = checkComposition(chosen.files).ok ? await ports.renderPreview(chosen.files, frames, "previa-2", timing) : ({ ok: false, error: "análise estática", kind: "code" } as RenderFailure);
      if (prev2.ok) {
        previews.push(prev2.sheet);
        const verdict = await judge("juiz-critica", "depois = a versão corrigida pela crítica", prev.result.sheet, prev2.sheet);
        if (verdict?.better === "antes") { chosen = current; notes.push(`juiz: a crítica PIOROU o vídeo (${verdict.reason.slice(0, 160)}); mantida a versão da direção`); }
        else if (verdict) notes.push(`juiz: crítica ${verdict.better === "depois" ? "melhorou" : "empatou"} (${verdict.reason.slice(0, 160)})`);
      }
    }
    adopt(chosen);
    // 5) RENDER FINAL da versão escolhida (se não executar, a da direção)
    let final = await attempt("critica", chosen, p2, (files) => ports.renderFinal(files, finalPlan()), true);
    if (final) current = final.out;
    else {
      notes.push("a versão criticada não executou; segue a da direção");
      final = await attempt("direcao-final", current, p1, (files) => ports.renderFinal(files, finalPlan()), false);
      if (!final) throw new Blocked("render", "nenhuma versão executou no render final");
      adopt(current);
    }
    // 6) REVISÃO MEDIDA do render + CORREÇÕES DIRIGIDAS (a melhor versão fica)
    const ctx = { seconds: brief.seconds, ...(narration ? { words: narration.words } : {}), sceneTimes, text: textCtx(brief, current.copy) };
    let best = { out: current, result: final.result, rv: reviewRender(final.result, ctx) };
    if (!best.rv.measured) notes.push("transições não medidas (sem brilho por quadro)");
    // 6a) AJUSTE DETERMINÍSTICO (11/12/2026, sem IA) ANTES das correções pela IA: área segura, fonte mínima e contraste
    // medidos no render se corrigem pelo código (escala/posição do grupo, cor). Não consome o orçamento de correções.
    // Código novo (correção da IA, estúdio) renderiza sem os ajustes; a versão que fica leva os seus (bestFits).
    let bestFits: LayoutFit[] = [];
    let layoutFit: { fixed: string[]; unresolved: string[]; renders: number } | undefined;
    if (ports.setFits) {
      const brandInk = brief.brand.design?.ink;
      const post = await fitPass({ scenes: sceneTimes, fits: [], ...(brandInk ? { brandInk } : {}), measure: async (f) => { ports.setFits!(f); const r = await ports.renderFinal(best.out.files, finalPlan()); return r.ok ? r : null; } }, best.result);
      if (post.applied && post.result) {
        const rv2 = reviewRender(post.result, ctx);
        if ((rv2.review?.problems.length ?? 0) <= (best.rv.review?.problems.length ?? 0)) { best = { ...best, result: post.result, rv: rv2 }; bestFits = post.fits; notes.push(`ajuste determinístico (sem IA): ${post.before} → ${post.after} defeito(s) de layout — ${post.fixed.slice(0, 3).join("; ")}`.slice(0, 400)); }
        else notes.push("ajuste determinístico descartado: a revisão medida piorou");
      }
      for (const u of post.unresolved.filter((x) => !/layout não medido/.test(x))) notes.push(`diagnóstico do ajuste (sem IA): ${u}`.slice(0, 240));
      layoutFit = { fixed: bestFits.length ? post.fixed : [], unresolved: post.unresolved, renders: post.renders };
      ports.setFits(bestFits);
      await record("ajuste-deterministico", { applied: bestFits.length > 0, fits: bestFits, fixed: post.fixed, unresolved: post.unresolved, before: post.before, after: post.after });
    }
    const withFits = (f: readonly LayoutFit[]) => ports.setFits?.(f);
    const maxMeasured = Math.min(PROGRAMMATIC_BUDGET.corrections, options.measuredCorrections ?? 1);
    for (let round = 1; round <= maxMeasured && (best.rv.review?.problems.length ?? 0) > 0 && spent() < PROGRAMMATIC_BUDGET.inputTokens; round += 1) {
      const problems = best.rv.review!.problems;
      const fixed = keepVoice(await ask(`correcao-${round}`, correctionPrompt(brief, codeOf(best.out.files), problems, round, "medição do vídeo renderizado"), images(), "correction", { problems }));
      const st = checkComposition(fixed.files);
      withFits([]);
      const again = st.ok ? await ports.renderFinal(fixed.files, finalPlan()) : ({ ok: false, error: st.issues.join("; "), kind: "code" } as RenderFailure);
      withFits(bestFits);
      if (!again.ok) { corrections.push({ round, origin: "medição", problems, before: problems.length, after: problems.length, kept: false }); notes.push(`correção ${round} não executou: ${again.error.slice(0, 160)}`); adopt(best.out); continue; }
      const rv2 = reviewRender(again, ctx);
      const after = rv2.review?.problems.length ?? Infinity;
      let kept = after < problems.length;
      // Menos alertas não basta: o juiz compara as prévias (mesmos quadros) e veta uma versão visualmente pior.
      if (kept && ports.judge) {
        const a = await ports.renderPreview(best.out.files, frames, `previa-antes-${round}`, timing);
        withFits([]);
        const b = a.ok ? await ports.renderPreview(fixed.files, frames, `previa-correcao-${round}`, timing) : a;
        withFits(bestFits);
        if (a.ok && b.ok) {
          const verdict = await judge(`juiz-correcao-${round}`, `depois = correção dos problemas medidos: ${problems.slice(0, 3).join("; ")}`, a.sheet, b.sheet);
          if (verdict?.better === "antes") { kept = false; notes.push(`juiz vetou a correção ${round}: ${verdict.reason.slice(0, 160)}`); }
        }
      }
      corrections.push({ round, origin: "medição", problems, before: problems.length, after, kept });
      await record(`correcao-${round}-resultado`, { before: problems, after: rv2.review?.problems ?? [], kept });
      if (kept) { best = { out: fixed, result: again, rv: rv2 }; bestFits = []; withFits(bestFits); }
      else notes.push(`correção ${round} não reduziu os problemas medidos (${problems.length} → ${after}); mantida a melhor versão`);
      adopt(best.out);
    }
    // 6b) INDICADORES CRIATIVOS (sem IA): repetição, exposição, cortes secos, variedade, IA e dinamismo — considerando o conceito.
    const indicatorsOf = (files: readonly CompositionFile[]) => creativeIndicators({ files, sceneTimes, concept: brief.concept ?? null,
      materials: brief.materials.map((m) => ({ file: m.file, kind: m.kind, generated: /\(IA\)|gerad[ao] por IA/i.test(m.label) })) });
    let indicators: CreativeIndicators = indicatorsOf(best.out.files);
    for (const f of indicators.findings) notes.push(f);
    await record("indicadores-criativos", indicators);
    // 7) JULGAMENTO ABSOLUTO (5 camadas) sobre o vídeo final; reprovado com orçamento → 1 correção e novo julgamento.
    const blocking = (rv: typeof best.rv) => (rv.review?.problems ?? []).filter((p) => /OPACA|logo sobreposto|logo oficial CORTADO|cortado|incompleta|código interno|cobre \d+% da estampa|sobre a estampa|sai do quadro|queda de conteúdo|sobreposto a|marca ausente|contraste/.test(p));
    let evaluation: { assessment?: AssessOutput; publishable: boolean; minLayer: number; reasons: string[]; codeSha?: string; basis?: string } | undefined;
    let lastAssessSheets: string[] = [];
    const assessNow = async (files: readonly CompositionFile[], tag: string, rendered?: FinalRender) => {
      if (!ports.assess) return undefined;
      const fr = assessFrames(brief.seconds);
      const sheet = await ports.renderPreview(files, fr, `avaliacao-${tag}`, timing);
      if (!sheet.ok) return undefined;
      previews.push(sheet.sheet);
      // AVALIAÇÃO TEMPORAL: 2ª prancha só com quadros DENTRO das passagens e entradas (defeitos em movimento).
      const tf = temporalFrames(sceneTimes, brief.seconds);
      const motion = tf.length ? await ports.renderPreview(files, tf, `avaliacao-${tag}-movimento`, timing) : undefined;
      if (motion?.ok) previews.push(motion.sheet);
      lastAssessSheets = [sheet.sheet, ...(motion?.ok ? [motion.sheet] : [])];
      const res = rendered ?? best.result;
      const still = res.luma?.motion ? longestStill(res.luma.motion, res.luma.fps) : undefined;
      const temporal = [
        ...(musicSync ? [`sincronia: ${musicSync.onBeat.cuts}/${musicSync.onBeat.total} viradas de cena na batida (±40 ms); trilha ${musicSync.trackId} a partir de ${musicSync.startAt.toFixed(2)}s${musicSync.impact ? `; impacto da faixa em ${musicSync.impact.at.toFixed(2)}s (cena ${musicSync.impact.scene + 1})` : ""}`] : []),
        ...(still ? [`maior trecho sem mudança na imagem: ${still.seconds}s em ${still.at}s`] : []),
        `cenas: ${sceneTimes.map((x) => `${x.start.toFixed(2)}–${x.end.toFixed(2)}`).join(" | ")}`,
      ];
      const t0 = now();
      try {
        const r = await ports.assess(`avaliacao-${tag}`, assessPrompt(brief, best.rv.review?.problems ?? [], fr.map((f) => (f / 30).toFixed(1)).join(", "), motion?.ok ? { motionTimes: tf.map((f) => (f / 30).toFixed(2)).join(", "), temporal } : { temporal }), lastAssessSheets);
        calls.push({ stage: `avaliacao-${tag}`, ms: now() - t0, ...r.usage });
        await record(`${String(calls.length).padStart(2, "0")}-avaliacao-${tag}`, { output: r.output, usage: r.usage });
        return r.output;
      } catch (e) { notes.push(`avaliação indisponível: ${String((e as Error).message).slice(0, 120)}`); return undefined; }
    };
    if (ports.assess) {
      let a = await assessNow(best.out.files, "1");
      evaluation = { ...(a ? { assessment: a } : {}), ...publishable(a, blocking(best.rv)) };
      // Com o ESTÚDIO, o defeito apontado pelo julgamento volta para o Claude que VÊ os quadros (04/12/2026: a CMKV seguiu com
      // "texto sobre a estampa" porque a correção às cegas estava desligada e nada mais corrigia).
      const viaStudio = options.assessCorrection === false && Boolean(ports.studio);
      if (!evaluation.publishable && a && (options.assessCorrection !== false || viaStudio) && corrections.length < PROGRAMMATIC_BUDGET.corrections && spent() < PROGRAMMATIC_BUDGET.inputTokens) {
        const issues = [...blocking(best.rv), ...(["tecnica", "composicao", "movimento", "criativa", "comercial"] as const).flatMap((k) => a![k].issues.map((i) => `${k}: ${i}`))].slice(0, 12);
        let fixed: typeof best.out | undefined;
        if (viaStudio) {
          const base = await ports.renderPreview(best.out.files, [0], "estudio-julgamento", { times: sceneTimes, seconds: sceneTimes.at(-1)?.end ?? brief.seconds });
          const tSt = now();
          const st = base.ok ? await ports.studio!({ measured: issues, words: narration?.words ?? [], seconds: brief.seconds }) : undefined;
          const scj = studioCall("estudio-julgamento", st?.usage, now() - tSt);
          if (scj) calls.push(scj);
          if (st?.ok && st.files?.length && checkComposition(st.files).ok) { fixed = { ...best.out, files: st.files }; notes.push(`estúdio corrigiu o julgamento: ${String(st.summary ?? "").slice(0, 160)}`); }
          else notes.push(`estúdio não corrigiu o julgamento (${String(st?.reason ?? "prévia-base falhou").slice(0, 120)})`);
        }
        if (!viaStudio) fixed = keepVoice(await ask(`correcao-${corrections.length + 1}`, correctionPrompt(brief, codeOf(best.out.files), issues, corrections.length + 1, "julgamento absoluto de publicabilidade"), fam ? [...lastAssessSheets] : images(), "correction", { problems: issues }));
        withFits([]);
        const again = fixed && checkComposition(fixed.files).ok ? await ports.renderFinal(fixed.files, finalPlan()) : ({ ok: false, error: "análise estática", kind: "code" } as RenderFailure);
        if (!again.ok || !fixed) withFits(bestFits);
        if (again.ok && fixed) {
          const rv2 = reviewRender(again, ctx);
          // Defeito MEDIDO grave reprova sozinho: se a correção não o reduziu, o 2º julgamento não mudaria o veredito.
          const measuredBefore = blocking(best.rv).length, measuredAfter = blocking(rv2).length;
          const useless = measuredAfter > 0 && measuredAfter >= measuredBefore;
          if (useless) notes.push(`2º julgamento dispensado: a correção não reduziu os defeitos medidos (${measuredBefore} → ${measuredAfter})`);
          const a2 = useless ? undefined : await assessNow(fixed.files, "2", again);
          const e2 = { ...(a2 ? { assessment: a2 } : {}), ...publishable(a2, blocking(rv2)) };
          const better = (e2.publishable && !evaluation.publishable) || (e2.minLayer > evaluation.minLayer && blocking(rv2).length <= blocking(best.rv).length);
          corrections.push({ round: corrections.length + 1, origin: "julgamento absoluto", problems: issues, before: evaluation.reasons.length, after: e2.reasons.length, kept: better });
          if (better) { best = { out: fixed, result: again, rv: rv2 }; evaluation = e2; bestFits = []; }
          withFits(bestFits);
          if (!better) notes.push(`correção pelo julgamento absoluto não melhorou (mín. ${evaluation.minLayer} → ${e2.minLayer}); mantida a anterior`);
        }
      }
      notes.push(`publicabilidade: ${evaluation.publishable ? "PUBLICÁVEL" : "NÃO publicável"} (menor camada ${evaluation.minLayer})${evaluation.reasons.length ? ` — ${evaluation.reasons.slice(0, 3).join("; ")}` : ""}`);
    }
    else if (studioVerdict && codeSha(studioVerdict.files) === codeSha(best.out.files)) {
      // MODO ESTÚDIO (12/12/2026): o julgamento obrigatório é o veredito do estúdio — que já assiste às próprias prévias —
      // somado aos defeitos MEDIDOS e aos indicadores criativos (nenhuma chamada nova). Não publicável com orçamento →
      // 1 sessão de correção no estúdio com os motivos (condicional: só quando há defeito).
      const verdictOf = (v: { publishable: boolean; issues: string[] }, rv: typeof best.rv, ind: CreativeIndicators) => {
        const reasons = [...blocking(rv).map((x) => `medido: ${x}`), ...(ind.severe ? ind.findings : []), ...(v.publishable ? [] : v.issues.map((x) => `estúdio: ${x}`))];
        if (!v.publishable && !v.issues.length) reasons.push("estúdio: não publicável (sem motivo detalhado)");
        return { publishable: v.publishable && reasons.length === 0, minLayer: reasons.length ? 2 : 4, reasons, basis: "estúdio + medição + indicadores" };
      };
      evaluation = verdictOf(studioVerdict, best.rv, indicators);
      if (!evaluation.publishable && ports.studio && corrections.length < PROGRAMMATIC_BUDGET.corrections) {
        const issues = evaluation.reasons.slice(0, 12);
        const tSt = now();
        const st = await ports.studio({ measured: issues, words: narration?.words ?? [], seconds: brief.seconds });
        const scj = studioCall("estudio-julgamento", st?.usage, now() - tSt);
        if (scj) calls.push(scj);
        if (st?.ok && st.files?.length && checkComposition(st.files).ok) {
          withFits([]);
          const again = await ports.renderFinal(st.files, finalPlan());
          if (again.ok) {
            const rv2 = reviewRender(again, ctx);
            const ind2 = indicatorsOf(st.files);
            const e2 = verdictOf({ publishable: st.publishable === true, issues: (st.issues ?? []).map(String) }, rv2, ind2);
            const better = (e2.publishable && !evaluation.publishable) || e2.reasons.length < evaluation.reasons.length;
            corrections.push({ round: corrections.length + 1, origin: "julgamento do estúdio", problems: issues, before: evaluation.reasons.length, after: e2.reasons.length, kept: better });
            if (better) { best = { out: { ...best.out, files: st.files }, result: again, rv: rv2 }; evaluation = e2; indicators = ind2; bestFits = []; notes.push(`estúdio corrigiu o julgamento: ${String(st.summary ?? "").slice(0, 160)}`); }
            else notes.push("correção do estúdio não melhorou o julgamento; mantida a anterior");
          }
          withFits(bestFits);
        } else notes.push(`estúdio não corrigiu o julgamento (${String(st?.reason ?? "sem resultado").slice(0, 120)})`);
      }
      notes.push(`publicabilidade (estúdio + medição): ${evaluation.publishable ? "PUBLICÁVEL" : "NÃO publicável"}${evaluation.reasons.length ? ` — ${evaluation.reasons.slice(0, 3).join("; ")}` : ""}`.slice(0, 400));
    } else if (ports.studio) notes.push("julgamento obrigatório ausente: o estúdio não devolveu veredito sobre a versão final");
    for (const x of best.rv.review?.problems ?? []) notes.push(`medido: ${x}`);
    const still = best.result.luma?.motion ? longestStill(best.result.luma.motion, best.result.luma.fps) : undefined;
    const out = best.out;
    adopt(out);
    if (evaluation) evaluation = { ...evaluation, codeSha: codeSha(out.files, sceneTimes) };
    const executed = componentsUsed(out.files);
    const sfx = fam && plan ? plan.scenes.flatMap((sc, i) => (sc.sfx && sceneTimes[i] ? [{ at: +Math.max(0, sceneTimes[i]!.start - (sc.sfx === "riser" ? 0.9 : sc.sfx.startsWith("whoosh") ? 0.15 : 0)).toFixed(3), kind: sc.sfx }] : [])).slice(0, 6) : [];
    await record("final", { code: out.files, direction: out.direction, components: out.components, executed, skillsApplied: out.skillsApplied, music: out.music, review: best.rv.review, corrections, notes });
    return { ok: true, video: best.result.video, narration, copy: out.copy, code: out.files, rationale: out.rationale, direction: out.direction ?? out1.direction, components: out.components, skillsApplied: out.skillsApplied, music: out.music ?? out1.music, critique: out.critique, executed, previews, storyboards: previews, seconds: brief.seconds, sceneTimes, transitions: { dips: best.rv.dips, ok: best.rv.measured && best.rv.dips.length === 0, measured: best.rv.measured, ...(still ? { longestStill: still } : {}) }, ...(best.rv.review ? { review: best.rv.review } : {}), copyCheck, corrections, ...(evaluation ? { evaluation } : {}), indicators: indicatorsOf(out.files), indicatorsFor: indicatorsOf, ...(conceptChange ? { conceptChange } : {}), ...(musicSync ? { musicSync } : {}), ...(sfx.length ? { sfx } : {}), ...((out.sfx ?? out1.sfx)?.length ? { sfxCues: out.sfx ?? out1.sfx } : {}), fits: bestFits, ...(layoutFit ? { layoutFit } : {}), usage: usageSummary(calls, brief), calls, notes };
  } catch (e) {
    if (e instanceof Blocked) return { ok: false, blocked: { stage: e.stage, reason: e.message }, usage: usageSummary(calls, brief), calls, notes, storyboards: previews, previews };
    throw e;
  }
}

/**
 * CORREÇÃO por achados EXTERNOS (revisão editorial do Codex sobre a prancha): volta à etapa responsável — reescreve a
 * composição com os achados, renderiza e mede de novo. Quem chama compara e fica com a melhor versão.
 */
export async function correctProgrammaticVideo(input: { brief: ProgrammaticBrief; files: CompositionFile[]; copy: ProgrammaticOutput["copy"]; sceneTimes: SceneTime[]; narration?: Narration; findings: string[]; round: number; origin: string }, ports: ProgrammaticPorts): Promise<{ ok: true; video: string; code: CompositionFile[]; out: ProgrammaticOutput; review?: RenderReview; dips: ContentDip[]; measured: boolean; usage: ReturnType<typeof usageSummary>; calls: CallUsage[] } | { ok: false; reason: string; usage: ReturnType<typeof usageSummary>; calls: CallUsage[] }> {
  const calls: CallUsage[] = [];
  const now = ports.now ?? Date.now;
  const t0 = now();
  const seconds = input.sceneTimes.at(-1)?.end ?? input.brief.seconds;
  const images = [...(ports.catalogSheet ? [ports.catalogSheet] : []), ...(ports.materialThumbs ?? [])];
  let out!: ProgrammaticOutput;
  let rendered!: FinalRender | RenderFailure;
  let codeError: string | undefined;
  // Código da correção que não compila/roda: volta UMA vez à IA com o erro exato (02/12: a correção 2 caiu num
  // "reading 'start'" e era descartada sem nova chance, levando junto o ajuste das pausas pedido pelo controle técnico).
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const findings = codeError ? [...input.findings, `O CÓDIGO DA SUA CORREÇÃO ANTERIOR QUEBROU NO RENDER: ${codeError}. Corrija esse erro; mantenha a mesma quantidade de cenas e os tempos de cena (timing) existentes.`] : input.findings;
    const prompt = correctionPrompt(input.brief, codeOf(input.files), findings, input.round, input.origin);
    const stage = attempt === 1 ? `correcao-${input.round}` : `correcao-${input.round}-erro`;
    const r = await ports.ask(stage, prompt, images);
    calls.push({ stage, ms: now() - t0, ...r.usage });
    try { await ports.record?.(`${stage}-${input.origin.replace(/\W+/g, "-")}`, { prompt, output: r.output, usage: r.usage }); } catch { /* opcional */ }
    out = { ...r.output, copy: { ...r.output.copy, scenes: input.copy.scenes.map((s, i) => ({ headline: r.output.copy.scenes[i]?.headline ?? s.headline, voice: s.voice })) } };
    const st = checkComposition(out.files);
    rendered = st.ok ? await ports.renderFinal(out.files, { seconds, sceneTimes: input.sceneTimes }) : { ok: false, error: `análise estática: ${st.issues.join("; ")}`, kind: "code" };
    if (rendered.ok || rendered.kind === "infra") break;
    codeError = rendered.error.slice(0, 600);
  }
  if (!rendered.ok) return { ok: false, reason: rendered.error.slice(0, 300), usage: usageSummary(calls, input.brief), calls };
  const rv = reviewRender(rendered, { seconds, ...(input.narration ? { words: input.narration.words } : {}), sceneTimes: input.sceneTimes, text: textCtx(input.brief, out.copy) });
  return { ok: true, video: rendered.video, code: out.files, out, ...(rv.review ? { review: rv.review } : {}), dips: rv.dips, measured: rv.measured, usage: usageSummary(calls, input.brief), calls };
}
