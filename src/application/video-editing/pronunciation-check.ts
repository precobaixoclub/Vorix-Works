/**
 * Checagem de pronúncia da locução ANTES do render: o worker transcreve a própria voz e compara cada fala com o
 * roteiro. Fala que o reconhecimento não reconhece (a voz embolou: "Preço Baixo Club, compare" saía "clave, com
 * parientes de comprar" a 1,2×) é regravada em velocidade normal — o erro não chega ao vídeo nem à revisão.
 */
import { alignScriptToAsr, type TimedWord } from "./word-alignment.js";

/** Abaixo disso a fala não foi entendida como escrita (o Whisper "small" erra pouco em fala nítida). */
export const PRONUNCIATION_MIN_COVERAGE = 0.85;

/** Como o reconhecimento escreve nomes que a voz fala certo (a grafia do Whisper não é a da marca). */
export const PRONUNCIATION_ALIAS: Readonly<Record<string, string>> = { kabum: "cabum", shopee: "chopi", club: "clube" };
/** Fala coloquial do roteiro × o que o Whisper escreve (ouve "tá" e escreve "está"): mesma palavra dita. */
export const COLLOQUIAL_ALIAS: Readonly<Record<string, string>> = { "tá": "está", ta: "está", "tô": "estou", to: "estou", pra: "para", pro: "para", "cê": "você", "né": "não", "tamo": "estamos", "tão": "estão" };
export const SPEECH_ALIAS: Readonly<Record<string, string>> = { ...COLLOQUIAL_ALIAS, ...PRONUNCIATION_ALIAS };

/**
 * Índices das falas mal pronunciadas: palavras ouvidas dentro do trecho de cada fala (com folga de 0,15 s)
 * alinhadas ao texto da fala; cobertura abaixo do mínimo = embolou.
 */
export function mispronouncedLines(
  spoken: ReadonlyArray<{ start: number; end: number }>,
  texts: readonly string[],
  heard: readonly TimedWord[],
  minCoverage = PRONUNCIATION_MIN_COVERAGE,
): { index: number; coverage: number; heard: string }[] {
  const out: { index: number; coverage: number; heard: string }[] = [];
  spoken.forEach((segment, index) => {
    const text = texts[index];
    if (!text) return;
    const script = text.split(/\s+/).filter(Boolean);
    const within = heard.filter((word) => word.start >= segment.start - 0.15 && word.end <= segment.end + 0.15);
    const { coverage } = alignScriptToAsr(script, within, PRONUNCIATION_ALIAS);
    if (coverage < minCoverage) out.push({ index, coverage: Math.round(coverage * 100) / 100, heard: within.map((word) => word.word.trim()).join(" ").slice(0, 160) });
  });
  return out;
}
