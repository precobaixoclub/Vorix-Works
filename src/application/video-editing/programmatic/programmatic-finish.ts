/**
 * FECHAMENTO no worker (o worker NUNCA executa o código da IA): recebe o MP4 renderizado no contêiner isolado
 * (com a locução crua numa faixa de áudio, quando houver) e faz voz tratada + trilha conforme o Bolsão
 * (nenhuma / composta / biblioteca / do cliente) + ducking + master −14 LUFS + Quality Gate do fluxo.
 * O Quality Gate só declara o que mede; o resto é rotulado (por construção / crítica da IA / pessoa).
 */
import { audioChecks, type AudioMeasures } from "./audio-review.js";
import type { GateCheck } from "../video-quality-gate.js";
import type { ContentDip } from "./transition-check.js";
import { MIN_FONT_PX, PACING, type LayoutReview, type PacingReview } from "./render-review.js";

/** `startAt`: trecho da faixa (s) escolhido pela sincronia musical (o impacto cai numa virada de cena). */
export type MusicChoice = { mode: "none" | "auto" | "library" | "upload"; trackId?: string; objectKey?: string; mood?: "elegant" | "pop" | "cinematic"; license?: string; startAt?: number };
/** Efeito sonoro da biblioteca própria (sintetizada, sem licença externa) num instante do vídeo. */
export type SfxEvent = { at: number; kind: "whoosh" | "whoosh_soft" | "impact" | "impact_soft" | "riser" | "reveal" | "shimmer" | "tick" | "pop" | "click" | "soft_click"; gainDb?: number };
export type AudioChoice = { narration: boolean; voice?: string; music: MusicChoice; musicGainDb?: number; sfx?: SfxEvent[] };
export type ProgrammaticPayload = {
  v: 1;
  seconds: number;
  audio: AudioChoice;
  narration?: { script: string; seconds: number; words: { word: string; start: number; end: number }[]; coverage: number; voice: string };
  sceneTimes?: { scene: number; start: number; end: number; voice?: string }[];
  transitions: { dips: ContentDip[]; measured: boolean; longestStill?: { at: number; seconds: number } };
  /** Revisão MEDIDA do render (pausas classificadas, encerramento, progressão, layout do DOM renderizado). */
  review?: { pacing: PacingReview; layout: LayoutReview; problems?: string[] };
  /** Números da copy fora dos FATOS e prováveis códigos internos (medido no texto, sem IA). */
  copyCheck?: { unknown: string[]; codes: string[] };
  /** Refação: chave do render DESTA versão (o worker só aceita da mesma empresa). */
  sourceKey?: string;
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
  musicBed(input: { music: string; seconds: number; output: string; speech: { from: number; to: number }[]; offsetDb?: number; startAt?: number }): Promise<void>;
  /** Efeitos sonoros sobre a trilha (mesma faixa, antes do master). */
  mixSfx?(input: { bed: string; events: readonly SfxEvent[]; seconds: number; output: string; dir: string }): Promise<void>;
  /** Mix + AAC + muxagem, MEDIDOS NO ARQUIVO FINAL (pico verdadeiro e loudness depois da codificação). */
  master(input: { video: string; music?: string; voice?: string; output: string }): Promise<MasterMeasure>;
  /** "Sem áudio": remove todas as faixas de áudio (inclusive a locução crua do render e som de materiais). */
  stripAudio(video: string, output: string): Promise<void>;
  /** Quantas faixas de áudio o arquivo FINAL tem (medido). */
  audioTracks(file: string): Promise<number>;
  /** Correlação da envoltória entre o áudio de origem do render e o final (vazamento de locução). null = não medível. */
  leak?(source: string, final: string): Promise<number | null>;
  /** Palavras ouvidas na MIX FINAL (voz sob a trilha): inteligibilidade real. */
  hear?(video: string): Promise<{ word: string; start: number; end: number }[]>;
  coverage(script: readonly string[], heard: readonly { word: string; start: number; end: number }[]): number;
  speechIntervals(words: readonly { start: number; end: number }[]): { from: number; to: number }[];
  /** Medições objetivas de áudio (clipagem, silêncios, voz × trilha na fala) — audio-measures.ts. */
  measureAudio?(input: { voice?: string; music?: string; output: string; seconds: number; speech: readonly { from: number; to: number }[] }): Promise<AudioMeasures>;
};

export type MasterMeasure = { integratedLufs: number; truePeakDb: number; measuredOn: "final"; reencodes?: number; mixTruePeakDb?: number };
export type FinalAudio = { tracks: number; leakCorrelation?: number | null };
export type FinishResult = { output: string; master?: MasterMeasure; finalAudio: FinalAudio; music: { mode: MusicChoice["mode"]; license?: string }; heardCoverage?: number; checks: GateCheck[]; failures: string[]; notes: string[] };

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
    await deps.musicBed({ music: resolved.file, seconds: p.seconds, output: music, speech, offsetDb: p.audio.musicGainDb ?? (voice ? -4 : 0), ...(p.audio.music.startAt ? { startAt: p.audio.music.startAt } : {}) });
    license = resolved.license;
  }
  // Efeitos sonoros (biblioteca própria) sobre a trilha — só os que caem dentro do vídeo; máx. 12.
  const sfx = (p.audio.sfx ?? []).filter((e) => e.at >= 0 && e.at < p.seconds - 0.05).slice(0, 12);
  if (music && sfx.length && deps.mixSfx) {
    const withSfx = work("trilha-sfx.wav");
    await deps.mixSfx({ bed: music, events: sfx, seconds: p.seconds, output: withSfx, dir: work("sfx") });
    music = withSfx;
    notes.push(`efeitos sonoros: ${sfx.map((e) => `${e.kind}@${e.at.toFixed(2)}s`).join(", ")}`);
  }
  const output = work("final.mp4");
  let master: MasterMeasure | undefined;
  if (!music && !voice) await deps.stripAudio(video, output);
  else master = await deps.master({ video, ...(music ? { music } : {}), ...(voice ? { voice } : {}), output });
  // Conferência no ARQUIVO FINAL, não na configuração pedida.
  const finalAudio: FinalAudio = { tracks: await deps.audioTracks(output) };
  if (!p.audio.narration && finalAudio.tracks > 0 && deps.leak && (await deps.audioTracks(video)) > 0) {
    finalAudio.leakCorrelation = await deps.leak(video, output).catch(() => null);
  }
  let heardCoverage: number | undefined;
  let heard: { word: string; start: number; end: number }[] | undefined;
  if (p.narration && deps.hear) {
    try { heard = await deps.hear(output); heardCoverage = deps.coverage(p.narration.script.split(/\s+/).filter(Boolean), heard); }
    catch (e) { notes.push(`inteligibilidade não medida: ${e instanceof Error ? e.message : String(e)}`); }
  }
  let measures: AudioMeasures | undefined;
  if (deps.measureAudio && (music || voice)) {
    try { measures = await deps.measureAudio({ ...(voice ? { voice } : {}), ...(music ? { music } : {}), output, seconds: p.seconds, speech }); }
    catch (e) { notes.push(`áudio não medido: ${e instanceof Error ? e.message : String(e)}`); }
  }
  const checks = [...programmaticChecks({ p, master, heardCoverage, license, finalAudio }), ...audioChecks({ ...(p.narration ? { script: p.narration.script, words: p.narration.words } : {}), ...(heard ? { heard } : {}), ...(p.sceneTimes ? { scenes: p.sceneTimes } : {}), seconds: p.seconds, music: Boolean(music), narration: Boolean(voice), ...(measures ? { m: measures } : {}) })];
  const failures = checks.filter((c) => c.status === "fail").map((c) => `${c.label}: ${c.detail}`);
  return { output, master, finalAudio, music: { mode: p.audio.music.mode, ...(license ? { license } : {}) }, heardCoverage, checks, failures, notes };
}

/** Checagens do fluxo programático. "pass/fail" só para o que é MEDIDO; o resto é "manual" com o rótulo de quem julga. */
export function programmaticChecks(input: { p: ProgrammaticPayload; master?: MasterMeasure; heardCoverage?: number; license?: string; finalAudio?: FinalAudio }): GateCheck[] {
  const { p } = input;
  const checks: GateCheck[] = [];
  const add = (id: string, label: string, status: GateCheck["status"], detail: string) => checks.push({ id, label, status, detail });
  if (!p.transitions.measured) add("transitions", "Transições sem queda de conteúdo", "manual", "não medido (sem brilho por quadro)");
  else if (p.transitions.dips.length) add("transitions", "Transições sem queda de conteúdo", "fail", `medido: ${p.transitions.dips.map((d) => `${d.at}s (−${Math.round(d.depth * 100)}% por ${d.seconds}s)`).join(", ")}`);
  else add("transitions", "Transições sem queda de conteúdo", "pass", "medido: nenhum quadro esvazia entre cenas (cena escura longa intencional não conta)");
  const rv = p.review;
  if (rv) {
    const bad = rv.pacing.pauses.filter((x) => !x.ok);
    const kinds = (k: string) => rv.pacing.pauses.filter((x) => x.kind === k).length;
    const summary = `${rv.pacing.pauses.length} pausa(s): ${kinds("curta")} curta(s), ${kinds("leitura")} de leitura, ${kinds("fala")} sob a fala, ${kinds("encerramento")} de fecho`;
    add("static-screen", "Sem tela estática excessiva", bad.some((x) => x.kind === "estatica-excessiva") ? "fail" : "pass",
      `medido (quadros reais + texto visível): ${summary}${bad.length ? `; reprovadas: ${bad.map((x) => `${x.at}s por ${x.seconds}s (${x.kind}, aceito até ${x.allowed}s)`).join(", ")}` : ""}. Pausa de leitura = até ${PACING.readingBase}s + 1s a cada ${PACING.readingWordsPerSecond} palavras visíveis (máx. ${PACING.readingMax}s)`);
    add("ending", "Encerramento sem sobra", rv.pacing.ending.basis === "nao-medido" ? "manual" : rv.pacing.ending.ok && !bad.some((x) => x.kind === "encerramento-prolongado") ? "pass" : "fail",
      rv.pacing.ending.basis === "fala" ? `medido: ${rv.pacing.ending.tail}s depois da última palavra (máx. ${PACING.endingMax + 0.3}s)` : rv.pacing.ending.basis === "ultima-cena" ? `medido: última cena com ${rv.pacing.ending.tail}s (sem locução; máx. 4s)` : "não medido");
    if (rv.pacing.progression.measured) add("progression", "Progressão narrativa", rv.pacing.progression.ok ? "pass" : "fail", `medido: maior intervalo sem informação nova = ${rv.pacing.progression.maxGap}s (a partir de ${rv.pacing.progression.at}s; máx. ${PACING.maxProgressionGap}s). Novidade = troca visual grande contra 1 s antes ou texto novo visível; movimento contínuo não conta`);
    else add("progression", "Progressão narrativa", "manual", "não medido nesta versão");
    add("decorative-motion", "Animação com propósito", "manual", "não medível: movimento decorativo sem função é julgado pela crítica da IA e pela pessoa");
    const l = rv.layout;
    if (l.measured) {
      add("safe-area", "Texto fora das zonas da interface do app", l.unsafe.length ? "fail" : "pass", `medido no DOM renderizado (${l.samples} amostras, 2 por segundo): ${l.unsafe.length ? l.unsafe.slice(0, 4).map((u) => `"${u.text}" (${u.zone}, ${u.t}s)`).join("; ") : "nenhum texto nas faixas de 10% do topo, 18% da base, 5% laterais e coluna de botões"}`);
      add("text-overflow", "Texto inteiro no quadro", l.overflow.length ? "fail" : "pass", `medido: ${l.overflow.length ? l.overflow.slice(0, 3).map((o) => `"${o.text}" em ${o.t}s`).join("; ") : "nenhum texto visível sai do quadro"}`);
      add("legibility-size", "Tamanho mínimo de texto", !l.minFont ? "pass" : l.minFont.px < MIN_FONT_PX.fail ? "fail" : l.minFont.px < MIN_FONT_PX.warn ? "warn" : "pass", l.minFont ? `medido: menor texto visível = ${l.minFont.px}px ("${l.minFont.text}", ${l.minFont.t}s) em 1080×1920 (mín. ${MIN_FONT_PX.fail}px; recomendado ${MIN_FONT_PX.warn}px)` : "medido: nenhum texto visível");
      const po = l.persistentOverlaps ?? [];
      add("text-overlap", "Textos sem sobreposição", po.length ? "fail" : l.overlaps.length ? "warn" : "pass", `medido: ${po.length ? `sobreposição por ≥1 s: ${po.slice(0, 3).map((o) => `"${o.a}" × "${o.b}" (${o.t}s, ${o.seconds}s)`).join("; ")}` : l.overlaps.length ? `só na troca de cena (≤0,5 s): ${l.overlaps.slice(0, 3).map((o) => `"${o.a}" × "${o.b}" em ${o.t}s`).join("; ")}` : "nenhum par de textos visíveis sobreposto"}`);
    } else add("safe-area", "Texto fora das zonas da interface do app", "manual", "layout não medido nesta versão");
  } else if (p.transitions.longestStill) {
    const st = p.transitions.longestStill;
    add("motion-still", "Sem trecho parado", st.seconds <= 2 ? "pass" : "fail", `medido: maior trecho sem mudança na imagem = ${st.seconds}s (em ${st.at}s; máx. 2s; versão sem revisão classificada)`);
  } else add("motion-still", "Sem trecho parado", "manual", "não medido nesta versão");
  const wantsAudio = p.audio.narration || p.audio.music.mode !== "none";
  const fa = input.finalAudio;
  if (fa) {
    if (!wantsAudio) add("audio-absent", "Sem áudio quando pedido", fa.tracks === 0 ? "pass" : "fail", `medido no arquivo final: ${fa.tracks} faixa(s) de áudio (esperado 0)`);
    else add("audio-present", "Faixa de áudio presente", fa.tracks === 1 ? "pass" : "fail", `medido no arquivo final: ${fa.tracks} faixa(s) de áudio (esperado 1)`);
    if (!p.audio.narration && fa.leakCorrelation !== undefined) {
      if (fa.leakCorrelation === null) add("narration-absent", "Sem locução quando desligada", "manual", "não medível (áudio de origem curto ou ilegível); por construção a mix usa só a trilha");
      else add("narration-absent", "Sem locução quando desligada", fa.leakCorrelation < 0.3 ? "pass" : "fail", `medido: correlação ${Math.round(fa.leakCorrelation * 100)}% entre a locução crua do render e o áudio final (máx. 30%)`);
    }
  }
  if (input.master) {
    const okL = Math.abs(input.master.integratedLufs + 14) <= 1.5, okP = input.master.truePeakDb <= -1;
    const extra = input.master.reencodes ? `; recodificado ${input.master.reencodes}× com folga medida` : "";
    add("loudness", "Volume padrão das plataformas", okL && okP ? "pass" : "fail", `medido no MP4 final (após AAC e muxagem): ${input.master.integratedLufs.toFixed(1)} LUFS (alvo −14 ±1,5), pico verdadeiro ${input.master.truePeakDb.toFixed(1)} dBTP (máx. −1)${extra}`);
  } else if (wantsAudio) add("loudness", "Volume padrão das plataformas", "fail", "áudio pedido, mas não houve masterização medida");
  else add("loudness", "Volume padrão das plataformas", "manual", "não se aplica: vídeo sem áudio por escolha (ausência medida acima)");
  if (p.audio.narration && p.narration) {
    add("narration-alignment", "Locução gravada = roteiro", p.narration.coverage >= 0.85 ? "pass" : "fail", `medido (Whisper na voz isolada): ${Math.round(p.narration.coverage * 100)}% das palavras do roteiro reconhecidas`);
    if (input.heardCoverage === undefined) add("narration-intelligibility", "Locução inteligível sob a trilha", "manual", "não medido nesta versão");
    else add("narration-intelligibility", "Locução inteligível sob a trilha", input.heardCoverage >= 0.85 ? "pass" : input.heardCoverage >= 0.7 ? "warn" : "fail", `medido (Whisper na mix final): ${Math.round(input.heardCoverage * 100)}% das palavras reconhecidas`);
    add("scene-sync", "Cenas no tempo da fala", "manual", "por construção: cada cena começa na 1ª palavra da sua fala (tempos do áudio real); sincronia visual fina não é medida");
  }
  if (p.audio.music.mode !== "none") add("music-license", "Licença da música", input.license ? "pass" : "fail", input.license ? `registro: ${input.license}` : "sem registro de licença");
  add("composition", "Composição, identidade e clareza comercial", "manual", `julgado pela crítica da IA na prancha renderizada (subjetivo; área segura, corte e tamanho de texto são medidos acima)${p.critique ? `: ${p.critique.slice(0, 160)}` : ""}; a pessoa decide`);
  if (p.copyCheck) {
    const c = p.copyCheck;
    add("copy-numbers", "Números da copy comprovados pelos fatos", c.unknown.length ? "fail" : c.codes.length ? "warn" : "pass", `medido no texto: ${c.unknown.length ? `fora dos fatos: ${c.unknown.join(", ")}` : "todo número da tela/locução está nos fatos"}${c.codes.length ? `; provável código interno: ${c.codes.join(", ")}` : ""}`);
  }
  add("fidelity", "Fidelidade dos materiais", "manual", `só pixels dos materiais reais preparados (${(p.materials ?? []).length} arquivos${(p.materials ?? []).some((m) => m.evidence) ? ", com evidência medida dos elementos de interface" : ""}); dados novos não são inventados pelo prompt, mas o texto da tela é conferido na revisão`);
  add("commercial-approval", "Aprovação comercial", "manual", "pela pessoa responsável (WhatsApp); a aprovação técnica deste controle não substitui");
  return checks;
}
