/**
 * FECHAMENTO no worker (o worker NUNCA executa o código da IA): recebe o MP4 renderizado no contêiner isolado
 * (com a locução crua numa faixa de áudio, quando houver) e faz voz tratada + trilha conforme o Bolsão
 * (nenhuma / composta / biblioteca / do cliente) + ducking + master −14 LUFS + Quality Gate do fluxo.
 * O Quality Gate só declara o que mede; o resto é rotulado (por construção / crítica da IA / pessoa).
 */
import type { GateCheck } from "../video-quality-gate.js";
import type { ContentDip } from "./transition-check.js";

export type MusicChoice = { mode: "none" | "auto" | "library" | "upload"; trackId?: string; objectKey?: string; mood?: "elegant" | "pop" | "cinematic"; license?: string };
export type AudioChoice = { narration: boolean; voice?: string; music: MusicChoice; musicGainDb?: number };
export type ProgrammaticPayload = {
  v: 1;
  seconds: number;
  audio: AudioChoice;
  narration?: { script: string; seconds: number; words: { word: string; start: number; end: number }[]; coverage: number; voice: string };
  sceneTimes?: { scene: number; start: number; end: number; voice?: string }[];
  transitions: { dips: ContentDip[]; measured: boolean; longestStill?: { at: number; seconds: number } };
  copy?: { hook?: string; cta?: string; scenes?: { headline: string; voice: string }[] };
  critique?: string;
  notes?: string[];
  usage?: { calls: number; inputTokens: number; cachedInputTokens: number; outputTokens: number; aiMs: number; model?: string };
  materials?: { file: string; kind: string; evidence?: string }[];
};

export type FinishDeps = {
  extractVoice(video: string, output: string): Promise<boolean>;
  processVoice(raw: string, output: string): Promise<void>;
  composeScore(input: { output: string; seconds: number; mood: "elegant" | "pop" | "cinematic"; cuts: number[]; speech: { from: number; to: number }[] }): Promise<void>;
  /** Biblioteca: pelo id do catálogo. Do cliente: SÓ se a chave for desta empresa (o dono vem do projeto, não do pacote). */
  resolveMusic(choice: MusicChoice, owner: { tenantId: string; workspaceId: string }, dir: string): Promise<{ file: string; license: string } | null>;
  musicBed(input: { music: string; seconds: number; output: string; speech: { from: number; to: number }[]; offsetDb?: number }): Promise<void>;
  master(input: { video: string; music?: string; voice?: string; output: string }): Promise<{ integratedLufs: number; truePeakDb: number } | undefined>;
  /** Palavras ouvidas na MIX FINAL (voz sob a trilha): inteligibilidade real. */
  hear?(video: string): Promise<{ word: string; start: number; end: number }[]>;
  coverage(script: readonly string[], heard: readonly { word: string; start: number; end: number }[]): number;
  speechIntervals(words: readonly { start: number; end: number }[]): { from: number; to: number }[];
};

export type FinishResult = { output: string; master?: { integratedLufs: number; truePeakDb: number }; music: { mode: MusicChoice["mode"]; license?: string }; heardCoverage?: number; checks: GateCheck[]; failures: string[]; notes: string[] };

export async function finishProgrammatic(p: ProgrammaticPayload, video: string, work: (name: string) => string, deps: FinishDeps, owner: { tenantId: string; workspaceId: string }): Promise<FinishResult> {
  const notes: string[] = [];
  let voice: string | undefined;
  if (p.audio.narration) {
    if (!p.narration) throw new Error("narração ligada sem locução no pacote");
    const raw = work("voz-crua.wav");
    if (!(await deps.extractVoice(video, raw))) throw new Error("o MP4 não trouxe a faixa de locução");
    voice = work("voz.wav");
    await deps.processVoice(raw, voice);
  }
  const speech = p.narration ? deps.speechIntervals(p.narration.words) : [];
  let music: string | undefined, license: string | undefined;
  if (p.audio.music.mode === "auto") {
    music = work("trilha.wav");
    await deps.composeScore({ output: music, seconds: p.seconds, mood: p.audio.music.mood ?? "cinematic", cuts: (p.sceneTimes ?? []).map((t) => t.start), speech });
    license = "composição original Vorix (obra própria; uso comercial em todas as plataformas)";
  } else if (p.audio.music.mode === "library" || p.audio.music.mode === "upload") {
    const resolved = await deps.resolveMusic(p.audio.music, owner, work("musica"));
    if (!resolved) throw new Error(p.audio.music.mode === "upload" ? "música do cliente não encontrada nesta empresa" : "faixa da biblioteca não encontrada");
    music = work("trilha.wav");
    await deps.musicBed({ music: resolved.file, seconds: p.seconds, output: music, speech, offsetDb: p.audio.musicGainDb ?? (voice ? -4 : 0) });
    license = resolved.license;
  }
  const output = work("final.mp4");
  const master = await deps.master({ video, ...(music ? { music } : {}), ...(voice ? { voice } : {}), output });
  let heardCoverage: number | undefined;
  if (p.narration && deps.hear) {
    try { heardCoverage = deps.coverage(p.narration.script.split(/\s+/).filter(Boolean), await deps.hear(output)); }
    catch (e) { notes.push(`inteligibilidade não medida: ${e instanceof Error ? e.message : String(e)}`); }
  }
  const checks = programmaticChecks({ p, master, heardCoverage, license });
  const failures = checks.filter((c) => c.status === "fail").map((c) => `${c.label}: ${c.detail}`);
  return { output, master, music: { mode: p.audio.music.mode, ...(license ? { license } : {}) }, heardCoverage, checks, failures, notes };
}

/** Checagens do fluxo programático. "pass/fail" só para o que é MEDIDO; o resto é "manual" com o rótulo de quem julga. */
export function programmaticChecks(input: { p: ProgrammaticPayload; master?: { integratedLufs: number; truePeakDb: number }; heardCoverage?: number; license?: string }): GateCheck[] {
  const { p } = input;
  const checks: GateCheck[] = [];
  const add = (id: string, label: string, status: GateCheck["status"], detail: string) => checks.push({ id, label, status, detail });
  if (!p.transitions.measured) add("transitions", "Transições sem queda de conteúdo", "manual", "não medido (sem brilho por quadro)");
  else if (p.transitions.dips.length) add("transitions", "Transições sem queda de conteúdo", "fail", `medido: ${p.transitions.dips.map((d) => `${d.at}s (−${Math.round(d.depth * 100)}% por ${d.seconds}s)`).join(", ")}`);
  else add("transitions", "Transições sem queda de conteúdo", "pass", "medido: nenhum quadro esvazia entre cenas (cena escura longa intencional não conta)");
  if (p.transitions.longestStill) {
    const st = p.transitions.longestStill;
    add("motion-still", "Sem trecho parado", st.seconds <= 2 ? "pass" : "fail", `medido: maior trecho sem mudança na imagem = ${st.seconds}s (em ${st.at}s; máx. 2s)`);
  } else add("motion-still", "Sem trecho parado", "manual", "não medido nesta versão");
  if (input.master) {
    const okL = Math.abs(input.master.integratedLufs + 14) <= 1.5, okP = input.master.truePeakDb <= -1;
    add("loudness", "Volume padrão das plataformas", okL && okP ? "pass" : "fail", `medido: ${input.master.integratedLufs.toFixed(1)} LUFS (alvo −14 ±1,5), pico ${input.master.truePeakDb.toFixed(1)} dBTP (máx. −1)`);
  } else add("loudness", "Volume padrão das plataformas", "manual", "vídeo sem áudio por escolha (sem narração e sem música)");
  if (p.audio.narration && p.narration) {
    add("narration-alignment", "Locução gravada = roteiro", p.narration.coverage >= 0.85 ? "pass" : "fail", `medido (Whisper na voz isolada): ${Math.round(p.narration.coverage * 100)}% das palavras do roteiro reconhecidas`);
    if (input.heardCoverage === undefined) add("narration-intelligibility", "Locução inteligível sob a trilha", "manual", "não medido nesta versão");
    else add("narration-intelligibility", "Locução inteligível sob a trilha", input.heardCoverage >= 0.85 ? "pass" : input.heardCoverage >= 0.7 ? "warn" : "fail", `medido (Whisper na mix final): ${Math.round(input.heardCoverage * 100)}% das palavras reconhecidas`);
    add("scene-sync", "Cenas no tempo da fala", "manual", "por construção: cada cena começa na 1ª palavra da sua fala (tempos do áudio real); sincronia visual fina não é medida");
  }
  if (p.audio.music.mode !== "none") add("music-license", "Licença da música", input.license ? "pass" : "fail", input.license ? `registro: ${input.license}` : "sem registro de licença");
  add("composition", "Composição, identidade, legibilidade e clareza comercial", "manual", `julgado pela crítica da IA no storyboard (subjetivo)${p.critique ? `: ${p.critique.slice(0, 160)}` : ""}; a pessoa decide`);
  add("fidelity", "Fidelidade dos materiais", "manual", `só pixels dos materiais reais preparados (${(p.materials ?? []).length} arquivos${(p.materials ?? []).some((m) => m.evidence) ? ", com evidência medida dos elementos de interface" : ""}); dados novos não são inventados pelo prompt, mas o texto da tela é conferido na revisão`);
  add("commercial-approval", "Aprovação comercial", "manual", "pela pessoa responsável (WhatsApp); a aprovação técnica deste controle não substitui");
  return checks;
}
