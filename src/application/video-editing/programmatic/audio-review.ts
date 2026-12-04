/**
 * REVISÃO OBJETIVA DE ÁUDIO do vídeo programático (01/12/2026). Só o que é MEDIDO no arquivo/stems:
 * clipagem, silêncios inesperados, pausas excessivas na fala, relação voz × música durante a fala, sincronia da fala com
 * as cenas e fidelidade ao roteiro (ordem das palavras ouvidas). Volume integrado/pico verdadeiro e inteligibilidade
 * (Whisper) já são medidos no fechamento.
 * O que NÃO é medível com confiabilidade demonstrada — naturalidade, interpretação, emoção, timbre adequado à marca,
 * mixagem "profissional" — fica SEMPRE como "manual": decisão humana, nunca nota automática.
 */
import type { GateCheck } from "../video-quality-gate.js";
import { spokenNumbers } from "./programmatic-brief.js";

export type Word = { word: string; start: number; end: number };
export type AudioMeasures = {
  /** Amostras no limite digital (|x| ≥ 0,999) — voz tratada e arquivo final decodificado. */
  clipped?: { voice?: number; final: number };
  /** Silêncios no áudio FINAL (limiar −50 dBFS, ≥ 0,5 s). */
  silences?: { start: number; end: number }[];
  /** Loudness (LUFS) de cada stem só nos trechos de fala (voz tratada × trilha já com ducking e efeitos). */
  speechLoudness?: { voice: number; music: number };
};

/** Verificações de áudio do fechamento (objetivas e subjetivas) — o worker resume quais falharam/ficaram manuais. */
export const AUDIO_CHECK_IDS: ReadonlySet<string> = new Set(["loudness", "audio-present", "audio-absent", "narration-absent", "narration-alignment", "narration-intelligibility", "audio-clipping", "audio-silence", "speech-pauses", "speech-sync", "speech-order", "voice-music", "voice-naturalness", "mix-quality"]);

export const AUDIO_LIMITS = {
  /** Pausa dentro da frase (sem pontuação antes) acima disto soa travada. */
  pauseInSentence: 0.75,
  /** Pausa entre frases acima disto soa buraco (fora a última). */
  pauseBetweenSentences: 1.4,
  /** Voz acima da música durante a fala (dB): referência de mixagem de diálogo sob trilha. */
  voiceOverMusic: { pass: 10, warn: 6 },
  /** Silêncio no final com trilha pedida (s). */
  silence: 0.8,
  /** Atraso aceito entre o início da cena e a 1ª palavra da sua fala (s). */
  syncLead: 0.25, syncLate: 0.6,
} as const;

const fold = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const tokens = (t: string) => t.split(/\s+/).filter(Boolean);

/** Pausas entre palavras consecutivas, classificadas pela pontuação do roteiro (dentro × entre frases). */
export function pauseReview(script: string, words: readonly Word[]): { excessive: { at: number; seconds: number; kind: "frase" | "entre-frases" }[]; longest: number } {
  const st = tokens(script);
  const sentenceEnd = st.map((t) => /[.!?…]["»”)]*$/.test(t));
  // Palavra ouvida i ↔ token do roteiro pela ordem (os tempos vêm do alinhamento do próprio roteiro).
  const excessive: { at: number; seconds: number; kind: "frase" | "entre-frases" }[] = [];
  let longest = 0, k = 0;
  for (let i = 0; i + 1 < words.length; i += 1) {
    while (k < st.length && fold(st[k]!) !== fold(words[i]!.word) && fold(st[k]!).length) k += 1;
    const gap = +(words[i + 1]!.start - words[i]!.end).toFixed(2);
    longest = Math.max(longest, gap);
    const between = k < st.length ? sentenceEnd[k] : /[.!?…]$/.test(words[i]!.word);
    const limit = between ? AUDIO_LIMITS.pauseBetweenSentences : AUDIO_LIMITS.pauseInSentence;
    if (gap > limit) excessive.push({ at: +words[i]!.end.toFixed(2), seconds: gap, kind: between ? "entre-frases" : "frase" });
    if (k < st.length) k += 1;
  }
  return { excessive, longest: +longest.toFixed(2) };
}

/** Ordem das palavras ouvidas na mix × roteiro (LCS / tamanho do roteiro): pega fala trocada, cortada ou repetida. */
export function orderFidelity(script: string, heard: readonly Word[]): number {
  // Roteiro e transcrição na MESMA forma falada: preço e número por extenso dos dois lados (o Whisper escreve "R$ 8,90").
  const a = tokens(spokenNumbers(script)).map(fold).filter(Boolean), b = tokens(spokenNumbers(heard.map((w) => w.word).join(" "))).map(fold).filter(Boolean);
  if (!a.length) return 1;
  const prev = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i += 1) {
    let diag = 0;
    for (let j = 1; j <= b.length; j += 1) { const tmp = prev[j]; prev[j] = a[i - 1] === b[j - 1] ? diag + 1 : Math.max(prev[j], prev[j - 1]); diag = tmp; }
  }
  return +(prev[b.length] / a.length).toFixed(2);
}

/** 1ª palavra da fala de cada cena × início da cena (cenas sem fala ficam de fora). */
export function syncReview(scenes: readonly { start: number; end: number; voice?: string }[], words: readonly Word[]): { scene: number; offset: number; ok: boolean }[] {
  const out: { scene: number; offset: number; ok: boolean }[] = [];
  // Locução ALINHADA ao roteiro (uma palavra medida por palavra do roteiro, na ordem): a 1ª palavra de cada cena é a da
  // POSIÇÃO dela no roteiro — sem busca. 03/12/2026, CMKV: "cena 2 −0,77 s" era o "é" de "Será que é igual?" (cena 1)
  // casando com o "É a mesma estampa" da cena 2; a sincronia real era +0,22 s.
  const counts = scenes.map((sc) => tokens(sc.voice ?? "").length);
  if (words.length && words.length === counts.reduce((sum, n) => sum + n, 0)) {
    let cursor = 0;
    for (const [i, sc] of scenes.entries()) {
      if (!counts[i]) continue;
      const offset = +(words[cursor]!.start - sc.start).toFixed(2);
      out.push({ scene: i + 1, offset, ok: offset >= -AUDIO_LIMITS.syncLead && offset <= AUDIO_LIMITS.syncLate });
      cursor += counts[i]!;
    }
    return out;
  }
  let w = 0;
  for (const [i, sc] of scenes.entries()) {
    const first = tokens(sc.voice ?? "")[0];
    if (!first) continue;
    while (w < words.length && fold(words[w]!.word) !== fold(first)) w += 1;
    if (w >= words.length) { out.push({ scene: i + 1, offset: Number.NaN, ok: false }); w = 0; continue; }
    const offset = +(words[w]!.start - sc.start).toFixed(2);
    out.push({ scene: i + 1, offset, ok: offset >= -AUDIO_LIMITS.syncLead && offset <= AUDIO_LIMITS.syncLate });
    // Pula a fala DESTA cena antes de procurar a próxima (folga de 2 palavras para a transcrição): antes avançava uma
    // palavra só, e a 1ª palavra da cena seguinte ("a", "e", "veja"…) casava com uma ocorrência no meio desta —
    // 02/12/2026, CMKV: "cena 5 −1,76 s" com as cenas 2–4 em +0,22 s.
    w += Math.max(1, tokens(sc.voice ?? "").length - 2);
  }
  return out;
}

export function audioChecks(input: { script?: string; words?: readonly Word[]; heard?: readonly Word[]; scenes?: readonly { start: number; end: number; voice?: string }[]; seconds: number; music: boolean; narration: boolean; m?: AudioMeasures }): GateCheck[] {
  const checks: GateCheck[] = [];
  const add = (id: string, label: string, status: GateCheck["status"], detail: string) => checks.push({ id, label, status, detail });
  const m = input.m;
  if (m?.clipped) {
    const v = m.clipped.voice ?? 0, f = m.clipped.final;
    add("audio-clipping", "Sem clipagem", v + f === 0 ? "pass" : "fail", `medido: ${f} amostra(s) no limite digital no MP4 final${m.clipped.voice !== undefined ? ` e ${v} na voz tratada` : ""} (aceito: 0)`);
  } else add("audio-clipping", "Sem clipagem", "manual", "não medido nesta versão");
  if (m?.silences && (input.music || input.narration)) {
    const bad = m.silences.filter((s) => s.end - s.start >= AUDIO_LIMITS.silence && s.start > 0.3 && s.end < input.seconds - 0.3);
    add("audio-silence", "Sem buraco de som", bad.length ? "fail" : "pass", `medido (≤ −50 dBFS): ${bad.length ? bad.map((s) => `${s.start.toFixed(2)}–${s.end.toFixed(2)}s`).join(", ") : `nenhum silêncio ≥ ${AUDIO_LIMITS.silence}s no meio do vídeo`}`);
  }
  if (input.narration && input.script && input.words?.length) {
    const p = pauseReview(input.script, input.words);
    add("speech-pauses", "Pausas da fala no tamanho certo", p.excessive.length ? "fail" : "pass", `medido na voz: maior pausa ${p.longest}s; ${p.excessive.length ? `excessivas: ${p.excessive.map((x) => `${x.seconds}s em ${x.at}s (${x.kind})`).join(", ")}` : "nenhuma"} (máx. ${AUDIO_LIMITS.pauseInSentence}s dentro da frase, ${AUDIO_LIMITS.pauseBetweenSentences}s entre frases)`);
    if (input.scenes?.length) {
      const s = syncReview(input.scenes, input.words);
      const bad = s.filter((x) => !x.ok);
      if (s.length) add("speech-sync", "Fala no tempo da cena", bad.length ? "fail" : "pass", `medido: ${s.map((x) => `cena ${x.scene} ${Number.isNaN(x.offset) ? "fala não encontrada" : `${x.offset >= 0 ? "+" : ""}${x.offset}s`}`).join(", ")} (aceito −${AUDIO_LIMITS.syncLead}s a +${AUDIO_LIMITS.syncLate}s)`);
    }
    if (input.heard) {
      const f = orderFidelity(input.script, input.heard);
      add("speech-order", "Falas na ordem do roteiro", f >= 0.85 ? "pass" : f >= 0.7 ? "warn" : "fail", `medido (Whisper na mix final): ${Math.round(f * 100)}% do roteiro ouvido na ordem`);
    }
  }
  if (input.narration && input.music) {
    if (m?.speechLoudness) {
      const d = +(m.speechLoudness.voice - m.speechLoudness.music).toFixed(1);
      add("voice-music", "Voz acima da música durante a fala", d >= AUDIO_LIMITS.voiceOverMusic.pass ? "pass" : d >= AUDIO_LIMITS.voiceOverMusic.warn ? "warn" : "fail", `medido nos trechos de fala: voz ${m.speechLoudness.voice.toFixed(1)} LUFS × trilha ${m.speechLoudness.music.toFixed(1)} LUFS = ${d} dB (bom ≥ ${AUDIO_LIMITS.voiceOverMusic.pass} dB; mínimo ${AUDIO_LIMITS.voiceOverMusic.warn} dB)`);
    } else add("voice-music", "Voz acima da música durante a fala", "manual", "não medido nesta versão");
  }
  if (input.narration) add("voice-naturalness", "Naturalidade e interpretação da voz", "manual", "SUBJETIVO: exige escuta humana. Nenhum avaliador automático com confiabilidade demonstrada; nenhuma nota é atribuída");
  if (input.narration || input.music) add("mix-quality", "Mixagem profissional (equilíbrio, timbre, emoção)", "manual", "SUBJETIVO: os números acima (volume, pico, clipagem, voz × trilha) são condição necessária, não prova de mixagem profissional; a pessoa decide");
  return checks;
}
