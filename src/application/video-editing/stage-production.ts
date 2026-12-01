/**
 * PRODUÇÃO POR CAMADAS (Reestruturação F1/F2): a cadeia nova, de ponta a ponta, num único lugar usado pelo worker
 * e pelas provas — ideia → estratégia e copy → direção por camadas (3 conceitos, escolha autônoma) → locução em
 * bloco → validação da voz → linha do tempo guiada pela fala → encaixe (legibilidade/contraste/área segura) →
 * Spot no Remotion (timeline única) → trilha composta com os mesmos tempos → master.
 *
 * Tudo que a IA decidiu, o que o motor corrigiu e o consumo REAL (chamadas, tokens, tempos) vai para o DOSSIÊ
 * CRIATIVO, salvo junto da versão — nada se perde entre as etapas.
 */
import { adCopyIssues, adCopyPrompt, adCopySchema, type AdCopy, type CopyContext } from "./ad-copy.js";
import { stageDirectionIssues, stageDirectionPrompt, stageDirectionSchema, type StageBrand, type StageDirection, type StageMaterial } from "./stage-direction.js";
import { fitStage, type FitShot, type Measure } from "./stage-fit.js";
import { alignScriptToAsr, type AlignedWord } from "./word-alignment.js";
import { PRONUNCIATION_ALIAS } from "./pronunciation-check.js";
import { validateVoice, type VoiceValidation } from "./voice-validation.js";
import { selectSkills, skillsPromptBlock, type SkillContext } from "./skill-selection.js";

export type AiUsage = { stage: string; attempt: number; ms: number; inputTokens: number; cachedInputTokens: number; outputTokens: number; model: string; /** Skills oferecidas e efetivamente lidas (logs do Codex). */ skills?: string[]; skillReads?: string[] };
export type AskAi = (input: { stage: "copy" | "direction" | "review"; prompt: string; schema: unknown; images: string[]; skills?: string[] }) => Promise<{ output: unknown; usage: Omit<AiUsage, "stage" | "attempt"> }>;

export type StageProductionDeps = {
  ask: AskAi;
  /** Locução em bloco com tempos por palavra (TTS local + reconhecimento). */
  speak?: (input: { text: string; out: string }) => Promise<{ duration: number; words: { word: string; start: number; end: number }[]; loudnessDb?: number[] }>;
  render: (input: { props: Record<string, unknown>; output: string }) => Promise<{ ms: number }>;
  /** Faixa de voz montada pelos trechos (respiros), tratamento, trilha composta e master. */
  assembleVoice: (input: { block: string; runs: { from: number; to: number; at: number }[]; seconds: number; output: string }) => Promise<void>;
  score: (input: { output: string; seconds: number; bpm: number; mood: "elegant" | "pop" | "cinematic"; cuts: { at: number; kind: string }[]; speech: { from: number; to: number }[] }) => Promise<void>;
  master: (input: { video: string; music?: string; voice?: string; output: string }) => Promise<{ integratedLufs: number; truePeakDb: number } | undefined>;
  measure?: Measure;
  now?: () => number;
  log?: (message: string, details?: Record<string, unknown>) => void;
};

export type StageProductionInput = {
  copy: CopyContext;
  brand: StageBrand & { display?: string; site?: string; logo?: string; logoAspect?: number };
  materials: StageMaterial[];
  /** Arquivos (já no diretório de trabalho) por id de material: vídeos, fotos e logo. */
  files: { videos: Record<string, { src: string; w: number; h: number }>; photos: Record<string, { src: string; w: number; h: number; [k: string]: unknown }>; logo?: string; logoAspect?: number; /** Recorte da estampa (componentes de produto do Spot). */ cutout?: unknown };
  /** Miniaturas dos materiais para a direção ver (caminhos locais). */
  images: string[];
  approach?: string;
  recentStructures?: string[];
  audio: { narration: boolean; music: boolean };
  /** Segmento do negócio (Perfil da Marca) — orienta a seleção de Skills. */
  segment?: string;
  /** Termos que a voz PRECISA dizer de forma reconhecível (padrão: o nome da marca). */
  requiredSpoken?: string[];
  /** Como a voz deve LER certos termos (léxico da marca: sigla, loja estrangeira). */
  lexicon?: Record<string, string>;
  workDir: string;
  output: string;
  fps?: number;
  maxAttempts?: number;
};

export type CreativeDossier = {
  version: "stage-1";
  idea: CopyContext["idea"];
  approach?: string;
  copy?: AdCopy; copyIssues: string[][];
  direction?: StageDirection; directionIssues: string[][];
  voice?: { text: string; heard?: string; seconds: number; coverage: number; validation: VoiceValidation };
  timeline?: { total: number; shots: { id: string; at: number; seconds: number; kind: string }[]; notes: string[] };
  usage: { calls: AiUsage[]; totals: { calls: number; inputTokens: number; cachedInputTokens: number; outputTokens: number; aiMs: number }; renderMs: number; ttsMs: number; audioMs: number; totalMs: number; costBasis: string };
  master?: { integratedLufs: number; truePeakDb: number };
  blocked?: string;
};

/** Texto como a voz deve ler (léxico da marca, reticências viram pausa curta). */
export function speakable(text: string, lexicon: Record<string, string> = {}): string {
  let out = text.replace(/…|\.\.\./g, ",");
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, (c) => "\\" + c);
  for (const [term, spoken] of Object.entries(lexicon)) out = out.replace(new RegExp("(^|[^\\p{L}])" + escape(term) + "(?=$|[^\\p{L}])", "gu"), (_m, pre: string) => pre + spoken);
  return out;
}

const MOOD: Record<StageDirection["music"]["mood"], "elegant" | "pop" | "cinematic"> = { elegant: "elegant", warm: "elegant", minimal: "elegant", energetic: "pop", tech: "pop", cinematic: "cinematic" };
const CRITICAL = /número|não existe|nenhum trecho usa o material/;

function newDossier(input: StageProductionInput): CreativeDossier {
  return {
    version: "stage-1", idea: input.copy.idea, approach: input.approach, copyIssues: [], directionIssues: [],
    usage: { calls: [], totals: { calls: 0, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, aiMs: 0 }, renderMs: 0, ttsMs: 0, audioMs: 0, totalMs: 0, costBasis: "Codex (assinatura): custo marginal por chamada não cobrado por token; tokens registrados como medida de consumo." },
  };
}

/** Cadeia inteira (provas e piloto local): dirigir + produzir. */
export async function produceStageVideo(input: StageProductionInput, deps: StageProductionDeps): Promise<{ ok: boolean; dossier: CreativeDossier; props?: Record<string, unknown> }> {
  const directed = await directStage(input, deps);
  if (!directed.ok) return directed;
  return renderStage(input, directed.dossier, deps);
}

/**
 * FASE 1 — DIRIGIR (onde o Codex roda: piloto/servidor): estratégia e copy, depois direção por camadas, cada uma com
 * UMA correção pelos defeitos objetivos. Devolve o dossiê com copy + direção (vai no rascunho da versão).
 */
export async function directStage(input: Pick<StageProductionInput, "copy" | "brand" | "materials" | "images" | "approach" | "recentStructures" | "audio" | "maxAttempts"> & { revise?: { copy?: AdCopy; copyCorrection?: string; directionCorrection?: string } }, deps: Pick<StageProductionDeps, "ask" | "log" | "now">): Promise<{ ok: boolean; dossier: CreativeDossier }> {
  const now = deps.now ?? (() => Date.now());
  const started = now();
  const log = deps.log ?? (() => {});
  const max = Math.max(1, input.maxAttempts ?? 2);
  const dossier = newDossier(input as StageProductionInput);
  const account = (stage: string, attempt: number, usage: Omit<AiUsage, "stage" | "attempt">) => {
    dossier.usage.calls.push({ stage, attempt, ...usage });
    const t = dossier.usage.totals;
    t.calls += 1; t.inputTokens += usage.inputTokens; t.cachedInputTokens += usage.cachedInputTokens; t.outputTokens += usage.outputTokens; t.aiMs += usage.ms;
  };
  const finish = (ok: boolean) => { dossier.usage.totalMs += now() - started; return { ok, dossier }; };
  const narration = input.audio.narration;
  const copyCtx = { ...input.copy, narration };
  const skillCtx: SkillContext = { segment: (input as { segment?: string }).segment, materialKinds: input.materials.map((m) => m.kind), approach: input.approach, idea: `${input.copy.idea.title} ${input.copy.idea.keyMessage ?? ""}`, narration, targetSeconds: input.copy.targetSeconds };
  const copySkills = selectSkills(skillCtx, "copy"), directionSkills = selectSkills(skillCtx, "direction");

  // 1) Estratégia e copy (com UMA correção dirigida pelos defeitos objetivos).
  let copy: AdCopy | undefined = input.revise?.copy;
  if (copy) dossier.copyIssues.push([]);
  for (let attempt = 1; attempt <= max && !input.revise?.copy; attempt += 1) {
    const correction = [input.revise?.copyCorrection, dossier.copyIssues.at(-1)?.join("; ")].filter(Boolean).join(" | ") || undefined;
    const { output, usage } = await deps.ask({ stage: "copy", prompt: adCopyPrompt(copyCtx, correction) + skillsPromptBlock(copySkills), schema: adCopySchema(input.materials.map((m) => m.id)), images: [], skills: copySkills.map((s) => s.id) });
    account("copy", attempt, usage);
    const candidate = output as AdCopy;
    const issues = adCopyIssues(candidate, copyCtx);
    dossier.copyIssues.push(issues);
    copy = candidate;
    log("copy", { attempt, issues });
    if (!issues.length) break;
  }
  dossier.copy = copy;
  const lastCopyIssues = dossier.copyIssues.at(-1) ?? [];
  if (!copy || lastCopyIssues.some((i) => CRITICAL.test(i))) { dossier.blocked = `copy com defeito crítico: ${lastCopyIssues.join("; ")}`; return finish(false); }
  // Material insuficiente: para ANTES da direção (não se tenta corrigir material com composição).
  if (copy.unprovable) { dossier.blocked = `material insuficiente para a promessa: ${copy.unprovable}`; return finish(false); }

  // 2) Direção por camadas: 3 conceitos, escolha autônoma, plano a plano (UMA correção pelos defeitos objetivos).
  let direction: StageDirection | undefined;
  for (let attempt = 1; attempt <= max; attempt += 1) {
    const correction = [input.revise?.directionCorrection, dossier.directionIssues.at(-1)?.join("; ")].filter(Boolean).join(" | ") || undefined;
    const { output, usage } = await deps.ask({ stage: "direction", prompt: stageDirectionPrompt({ brand: input.brand, copy, materials: input.materials, targetSeconds: input.copy.targetSeconds, narration, approach: input.approach, recent: input.recentStructures, correction }) + skillsPromptBlock(directionSkills), skills: directionSkills.map((s) => s.id), schema: stageDirectionSchema([...input.materials.map((m) => m.id), "LOGO"], copy.beats.map((b) => b.id)), images: input.images });
    account("direction", attempt, usage);
    const candidate = output as StageDirection;
    const issues = stageDirectionIssues(candidate, { brand: input.brand, copy, materials: input.materials, narration });
    dossier.directionIssues.push(issues);
    direction = candidate;
    log("direção", { attempt, issues });
    if (!issues.length) break;
  }
  dossier.direction = direction;
  if (!direction || (dossier.directionIssues.at(-1) ?? []).length) { dossier.blocked = `direção não executável: ${(dossier.directionIssues.at(-1) ?? []).join("; ")}`; return finish(false); }

  return finish(true);
}

/**
 * FASE 2 — PRODUZIR (worker de vídeo ou prova local): locução em bloco + validação, linha do tempo pela fala,
 * encaixe, Spot no Remotion, voz montada, trilha composta e master. Usa a copy e a direção do dossiê.
 */
/** Resultado da preparação (voz + linha do tempo + encaixe): o suficiente para a prévia visual e para o render final. */
export type PreparedStage = { props: Record<string, unknown>; fit: ReturnType<typeof fitStage>; spoken: AlignedWord[]; blockSeconds: number; blockWav: string; narration: boolean; voiceText: string };

/** Voz já gravada para um texto (a revisão de direção não regrava a locução se o texto não mudou). */
export type VoiceCache = { text?: string; spoken?: AlignedWord[]; blockSeconds?: number };

/**
 * FASE 2a — PREPARAR: locução em bloco + validação (só se o texto mudou), linha do tempo pela fala e encaixe.
 * Não renderiza: serve à prévia visual (quadros) e ao render final.
 */
export async function prepareStage(input: StageProductionInput, dossier: CreativeDossier, deps: Omit<StageProductionDeps, "ask">, cache: VoiceCache = {}): Promise<{ ok: boolean; prepared?: PreparedStage }> {
  const now = deps.now ?? (() => Date.now());
  const log = deps.log ?? (() => {});
  const fps = input.fps ?? 30;
  const copy = dossier.copy, direction = dossier.direction;
  if (!copy || !direction) { dossier.blocked = "dossiê sem copy ou direção"; return { ok: false }; }
  if (input.audio.narration && !deps.speak) { dossier.blocked = "a peça pede locução, mas a voz local não está configurada"; return { ok: false }; }
  const narration = input.audio.narration;

  // 3) Locução em bloco + validação ANTES do render.
  const blockWav = `${input.workDir}/voz-bloco.wav`;
  let spoken: AlignedWord[] = [];
  let blockSeconds = 0;
  const voiceText = copy.beats.map((b) => b.voice.trim()).filter(Boolean).join(" ");
  if (narration && cache.text === voiceText && cache.spoken) {
    spoken = cache.spoken;
    blockSeconds = cache.blockSeconds ?? 0;
  } else if (narration && deps.speak) {
    const text = voiceText;
    const t0 = now();
    const said = await deps.speak({ text: speakable(text, input.lexicon), out: blockWav });
    dossier.usage.ttsMs += now() - t0;
    const script = copy.beats.flatMap((b) => b.voice.split(/\s+/).filter(Boolean));
    const aligned = alignScriptToAsr(script, said.words, PRONUNCIATION_ALIAS);
    spoken = aligned.words;
    blockSeconds = said.duration;
    const validation = validateVoice({ phrases: copy.beats.map((b) => b.voice).filter(Boolean), heard: said.words, coverage: aligned.coverage, loudnessDb: said.loudnessDb, required: input.requiredSpoken ?? [input.brand.name] });
    dossier.voice = { text, heard: said.words.map((w) => w.word).join(" "), seconds: said.duration, coverage: aligned.coverage, validation };
    log("voz", { coverage: aligned.coverage, issues: validation.issues });
    cache.text = voiceText; cache.spoken = spoken; cache.blockSeconds = blockSeconds;
  }

  // 4) Linha do tempo guiada pela fala + encaixe.
  const fit = fitStage({ direction, copy, brand: input.brand, materials: input.materials, fps, spoken, blockSeconds, narration, measure: deps.measure });
  dossier.timeline = { total: fit.total, shots: fit.shots.map((s) => ({ id: s.id, at: +(s.from / fps).toFixed(2), seconds: +(s.frames / fps).toFixed(2), kind: s.kind })), notes: fit.notes };
  const props = spotProps(input, direction, copy, fit.shots, fit.total, fps);
  return { ok: true, prepared: { props, fit, spoken, blockSeconds, blockWav, narration, voiceText } };
}

/** FASE 2b — FINALIZAR: render do Spot inteiro, voz montada nos respiros, trilha composta com os mesmos tempos, master. */
export async function finishStage(input: StageProductionInput, dossier: CreativeDossier, deps: Omit<StageProductionDeps, "ask">, prepared: PreparedStage): Promise<{ ok: boolean; dossier: CreativeDossier; props?: Record<string, unknown> }> {
  const now = deps.now ?? (() => Date.now());
  const started = now();
  const fps = input.fps ?? 30;
  const direction = dossier.direction!;
  const { props, fit, blockWav, narration } = prepared;

  // 5) Render (timeline única), voz montada nos respiros, trilha com os mesmos tempos, master.
  const video = `${input.workDir}/video.mp4`;
  const r = await deps.render({ props, output: video });
  dossier.usage.renderMs += r.ms;
  const a0 = now();
  let voiceWav: string | undefined;
  if (narration && fit.runs.length) {
    voiceWav = `${input.workDir}/voz.wav`;
    await deps.assembleVoice({ block: blockWav, runs: fit.runs, seconds: fit.total, output: voiceWav });
  }
  let music: string | undefined;
  if (input.audio.music) {
    music = `${input.workDir}/trilha.wav`;
    await deps.score({ output: music, seconds: fit.total, bpm: Math.max(70, Math.min(128, direction.music.bpm || 96)), mood: MOOD[direction.music.mood] ?? "elegant",
      cuts: fit.shots.map((s) => ({ at: s.from / fps, kind: s.kind === "logo_resolve" ? "logo" : s.transition })),
      speech: fit.runs.map((x) => ({ from: x.at - 0.05, to: x.at + (x.to - x.from) + 0.1 })) });
  }
  dossier.master = await deps.master({ video, music, voice: voiceWav, output: input.output });
  dossier.usage.audioMs += now() - a0;
  dossier.usage.totalMs += now() - started;
  return { ok: true, dossier, props };
}


/** FASE 2 — PRODUZIR (worker de vídeo ou prova local): preparar + finalizar, sem ciclo de crítica. */
export async function renderStage(input: StageProductionInput, dossier: CreativeDossier, deps: Omit<StageProductionDeps, "ask">): Promise<{ ok: boolean; dossier: CreativeDossier; props?: Record<string, unknown> }> {
  const now = deps.now ?? (() => Date.now());
  const started = now();
  const ready = await prepareStage(input, dossier, deps);
  dossier.usage.totalMs += now() - started;
  if (!ready.ok || !ready.prepared) return { ok: false, dossier };
  return finishStage(input, dossier, deps, ready.prepared);
}

function spotProps(input: StageProductionInput, direction: StageDirection, copy: AdCopy, shots: FitShot[], total: number, fps: number): Record<string, unknown> {
  const { brand } = input;
  return {
    template: "spot", width: 1080, height: 1920, fps, durationInFrames: Math.round(total * fps),
    brand: { name: brand.name, primary: brand.palette.dark, accent: brand.palette.accent, light: brand.palette.light, dark: brand.palette.dark, display: brand.display ?? "Inter" },
    language: "graphic", emphasis: "color", align: "left", palette: { dark: brand.palette.dark, light: brand.palette.light, accent: brand.palette.accent, ink: brand.palette.ink },
    videos: input.files.videos, photos: input.files.photos, ...(input.files.cutout ? { cutout: input.files.cutout } : {}), logo: input.files.logo, logoAspect: input.files.logoAspect, logoTone: brand.logoTone ?? "light",
    motion: { easing: "expo", textCase: "sentence", grain: 0.05 },
    shots: shots.map((s) => {
      const base = s.base;
      const texts = base?.component === "logo_resolve" && !s.layers.some((l) => l.kind === "text") ? [{ role: "headline", text: copy.cta.screen }, ...(brand.site ? [{ role: "cta", text: brand.site }] : [])] : [];
      return {
        kind: s.kind, from: s.from, frames: s.frames, stage: true, layers: s.layers, background: s.background, stageCamera: s.camera,
        transition: s.transition, transitionFrames: s.transitionFrames, texts,
        ...(base && base.component !== "logo_resolve" ? { photo: base.materials[0], photos: base.materials, camera: { from: base.from ?? "full", to: base.to ?? base.from ?? "full" } } : {}),
      };
    }),
    dossierRef: { approach: input.approach, typography: direction.typography },
  };
}

/** O que o piloto põe no rascunho (`draft.stage`) para o worker produzir: dossiê dirigido + materiais + marca + áudio. */
export type StageDraftPayload = {
  dossier: CreativeDossier;
  materials: StageMaterial[];
  brand: StageProductionInput["brand"];
  audio: StageProductionInput["audio"];
  copy: StageProductionInput["copy"];
  lexicon?: Record<string, string>;
  requiredSpoken?: string[];
  approach?: string;
  /** Análise das fotos de produto (estampa, tecido, luminância) por id — componentes de produto do Spot. */
  photoAnalysis?: Record<string, Record<string, unknown>>;
  cutout?: unknown;
};

/** Monta a entrada da fase 2 a partir do rascunho e dos arquivos já baixados no diretório de trabalho do worker. */
export function stageInputFromDraft(stage: StageDraftPayload, ctx: { workDir: string; output: string; files: { id: string; fileName: string; kind: "video" | "image"; width: number; height: number }[]; logoFile?: string; logoAspect?: number }): StageProductionInput {
  const videos: StageProductionInput["files"]["videos"] = {};
  const photos: StageProductionInput["files"]["photos"] = {};
  for (const f of ctx.files) {
    if (f.kind === "video") videos[f.id] = { src: f.fileName, w: f.width, h: f.height };
    else photos[f.id] = { src: f.fileName, w: f.width, h: f.height, ...(stage.photoAnalysis?.[f.id] ?? {}) };
  }
  return {
    copy: stage.copy, brand: stage.brand, materials: stage.materials, images: [], approach: stage.approach, audio: stage.audio,
    requiredSpoken: stage.requiredSpoken, lexicon: stage.lexicon,
    files: { videos, photos, logo: ctx.logoFile, logoAspect: ctx.logoAspect, ...(stage.cutout ? { cutout: stage.cutout } : {}) },
    workDir: ctx.workDir, output: ctx.output, fps: 30,
  };
}
