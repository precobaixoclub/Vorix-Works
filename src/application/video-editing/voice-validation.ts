/**
 * VALIDAÇÃO DE VOZ antes do render (locução em bloco já gerada): marcas e chamada ditas, inteligibilidade, pausas
 * anormais, consistência de ritmo e de intensidade entre frases. Aponta DEFEITOS objetivos — não mede naturalidade
 * (isso é avaliação humana). Reconhecimento de fala alto ≠ voz natural.
 */
import { normWord } from "./spot-ui-timeline.js";

export type HeardWord = { word: string; start: number; end: number };
export type VoiceValidation = {
  ok: boolean;
  issues: string[];
  metrics: { coverage: number; longestPause: number; pausesOver350ms: number; syllablesPerSecond: number; rhythmSpread: number; loudnessSpreadDb: number };
};

/** Como o reconhecimento escreve o que a voz disse certo ("clube" = Club, "30" = trinta, "esta" = tá). */
const CANON: Readonly<Record<string, string>> = { clube: "club", esta: "ta", "30": "trinta" };
const canon = (w: string) => CANON[w] ?? w;
const compact = (text: string) => text.split(/\s+/).map(normWord).filter(Boolean).map(canon).join("");
const syllables = (word: string) => Math.max(1, (word.toLowerCase().match(/[aeiouáéíóúâêôãõà]+/g) ?? []).length);

/** A frase (ex.: "Preço Baixo Club") foi dita em algum ponto, em ordem e juntas? */
export function phraseSpoken(phrase: string, heard: readonly HeardWord[]): boolean {
  const target = compact(phrase);
  const stream = heard.map((w) => canon(normWord(w.word))).join("");
  return Boolean(target) && stream.includes(target);
}

/**
 * `phrases`: frases do roteiro em ordem; `loudnessDb`: volume RMS (dB) de cada frase no áudio (opcional);
 * `required`: marcas/chamada que PRECISAM ser ditas; `coverage`: fração do roteiro reconhecida (alinhamento).
 */
export function validateVoice(input: { phrases: readonly string[]; heard: readonly HeardWord[]; coverage: number; loudnessDb?: readonly number[]; required?: readonly string[] }): VoiceValidation {
  const { heard } = input;
  const issues: string[] = [];
  if (input.coverage < 0.85) issues.push(`inteligibilidade baixa: ${(input.coverage * 100).toFixed(0)}% do roteiro reconhecido`);
  for (const term of input.required ?? []) if (!phraseSpoken(term, heard)) issues.push(`não reconhecido como dito: "${term}"`);
  const gaps = heard.slice(1).map((w, i) => w.start - heard[i]!.end);
  const longestPause = gaps.length ? Math.max(...gaps) : 0;
  if (longestPause > 0.6) issues.push(`pausa anormal de ${longestPause.toFixed(2)} s no meio da fala`);
  // Ritmo por frase: distribui as palavras ouvidas na proporção das palavras de cada frase do roteiro.
  const counts = input.phrases.map((p) => p.split(/\s+/).filter(Boolean).length);
  const totalWords = counts.reduce((a, b) => a + b, 0) || 1;
  const rates: number[] = [];
  let k = 0;
  for (const c of counts) {
    const part = heard.slice(Math.round((k * heard.length) / totalWords), Math.round(((k + c) * heard.length) / totalWords));
    k += c;
    if (part.length < 2) continue;
    const span = part.at(-1)!.end - part[0]!.start;
    rates.push(part.reduce((a, w) => a + syllables(w.word), 0) / Math.max(0.1, span));
  }
  const mean = (v: readonly number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
  const spread = (v: readonly number[]) => (v.length > 1 ? Math.sqrt(mean(v.map((x) => (x - mean(v)) ** 2))) : 0);
  const rhythmSpread = spread(rates);
  if (rhythmSpread > 1.2) issues.push(`ritmo irregular entre frases (desvio de ${rhythmSpread.toFixed(1)} sílabas/s)`);
  const loudnessSpreadDb = spread(input.loudnessDb ?? []);
  if (loudnessSpreadDb > 2.5) issues.push(`intensidade irregular entre frases (desvio de ${loudnessSpreadDb.toFixed(1)} dB)`);
  const speech = heard.length ? heard.at(-1)!.end - heard[0]!.start : 0;
  const syllablesPerSecond = speech > 0 ? heard.reduce((a, w) => a + syllables(w.word), 0) / speech : 0;
  if (syllablesPerSecond > 7) issues.push(`fala corrida demais (${syllablesPerSecond.toFixed(1)} sílabas/s)`);
  if (syllablesPerSecond > 0 && syllablesPerSecond < 4) issues.push(`fala arrastada (${syllablesPerSecond.toFixed(1)} sílabas/s)`);
  return { ok: issues.length === 0, issues, metrics: { coverage: input.coverage, longestPause, pausesOver350ms: gaps.filter((g) => g > 0.35).length, syllablesPerSecond, rhythmSpread, loudnessSpreadDb } };
}
