// VOZ POR EMPRESA (11/12/2026): cada empresa tem a SUA voz no VoxCPM2 — referência de timbre autorizada (locução sintética
// aprovada pela própria empresa, nunca uma pessoa real sem consentimento), estilo de interpretação, ritmo, pausas e
// expressividade. Registro por workspace em /var/lib/vorix-codex/brand-voices/<workspaceId>.json (mesmo padrão do
// brand-facts); NÃO existe voz global. A referência fixa o TIMBRE; o estilo e o próprio texto guiam a entonação, e as
// metas de ritmo/pausa são REFERÊNCIA para escolher entre tomadas (nada acelera nem estica a fala).
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const BRAND_VOICES_DIR = "/var/lib/vorix-codex/brand-voices";
const clampN = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : d);

/** Valida o registro (puro). Devolve { ok, profile } ou { ok:false, error }. Referência = caminho absoluto de WAV. */
export function parseBrandVoice(raw, workspaceId) {
  if (!raw || typeof raw !== "object") return { ok: false, error: "registro de voz vazio" };
  if (raw.workspaceId !== workspaceId) return { ok: false, error: `registro de voz de outra empresa (${raw.workspaceId ?? "?"})` };
  if (raw.engine !== "voxcpm2") return { ok: false, error: `motor de voz não suportado: ${raw.engine ?? "?"}` };
  const ref = raw.reference ?? {};
  if (typeof ref.file !== "string" || !ref.file.startsWith("/") || !/\.wav$/i.test(ref.file) || /(^|\/)\.\.(\/|$)/.test(ref.file)) return { ok: false, error: "referência de voz inválida (WAV com caminho absoluto)" };
  if (!/^[0-9a-f]{64}$/.test(String(ref.sha256 ?? ""))) return { ok: false, error: "referência de voz sem sha256" };
  if (!String(ref.authorization ?? "").trim()) return { ok: false, error: "referência de voz sem registro de autorização" };
  const gender = raw.gender === "f" ? "f" : "m";
  const style = String(raw.style ?? "").trim();
  if (style.length > 600) return { ok: false, error: "estilo de voz longo demais (máx. 600)" };
  const pace = raw.pace ?? {};
  return {
    ok: true,
    profile: {
      workspaceId, brand: String(raw.brand ?? ""), engine: "voxcpm2", gender,
      reference: { file: ref.file, sha256: ref.sha256, origin: String(ref.origin ?? ""), authorization: String(ref.authorization) },
      ...(style ? { style } : {}),
      // Expressividade: cfg do VoxCPM2 (aderência ao estilo/referência). Faixa segura medida: 1,5–3,0.
      cfg: clampN(raw.expressiveness?.cfg, 1.5, 3, 2),
      pace: {
        syllablesPerSecond: clampN(pace.syllablesPerSecond, 4, 9, 6.5),
        pauseShare: clampN(pace.pauseShare, 0, 0.4, 0.12),
        tolerance: clampN(pace.tolerance, 0.05, 0.4, 0.12),
      },
      maxTakes: Math.round(clampN(raw.maxTakes, 1, 4, 2)),
    },
  };
}

/** Lê e confere o registro da empresa. Sem registro = undefined (a empresa usa o padrão do motor). Inválido = erro. */
export async function loadBrandVoice(workspaceId, { root = BRAND_VOICES_DIR, verifyFile = true } = {}) {
  if (!/^[\w-]+$/.test(String(workspaceId ?? ""))) throw new Error("empresa inválida para a voz");
  const file = join(root, `${workspaceId}.json`);
  if (!existsSync(file)) return undefined;
  const parsed = parseBrandVoice(JSON.parse(await readFile(file, "utf8")), workspaceId);
  if (!parsed.ok) throw new Error(`voz da empresa inválida: ${parsed.error}`);
  if (verifyFile) {
    if (!existsSync(parsed.profile.reference.file)) throw new Error(`referência de voz da empresa não encontrada: ${parsed.profile.reference.file}`);
    const sha = createHash("sha256").update(await readFile(parsed.profile.reference.file)).digest("hex");
    if (sha !== parsed.profile.reference.sha256) throw new Error("referência de voz da empresa alterada (sha256 não confere)");
  }
  return parsed.profile;
}

const SYL = /[aeiouáéíóúâêôãõàüy]+/gi;
export const syllables = (text) => (String(text ?? "").toLowerCase().match(SYL) ?? []).length;
const questions = (text) => (String(text ?? "").match(/\?/g) ?? []).length;

/**
 * Medidas de naturalidade de UMA tomada (puro): sílabas do roteiro por segundo de fala (sem pausas), fração do tempo em
 * pausas > 0,25 s, perguntas do roteiro × perguntas que o Whisper ouviu (entonação de pergunta). null = sem palavras.
 */
export function speechMeasures(words, heard, script) {
  const w = (words ?? []).filter((x) => Number.isFinite(x?.start) && Number.isFinite(x?.end) && x.end > x.start).sort((a, b) => a.start - b.start);
  if (w.length < 2) return null;
  const talk = w.reduce((a, x) => a + (x.end - x.start), 0);
  const gaps = w.slice(1).map((x, i) => x.start - w[i].end).filter((g) => g > 0.25);
  const span = w.at(-1).end - w[0].start;
  const pauses = gaps.reduce((a, g) => a + g, 0);
  return {
    syllablesPerSecond: +(syllables(script) / Math.max(0.1, talk)).toFixed(2),
    pauseShare: +(pauses / Math.max(0.1, span)).toFixed(3),
    pauses: +pauses.toFixed(2),
    questionsScript: questions(script),
    questionsHeard: questions(heard),
  };
}

/**
 * META DE RITMO PARA ESTE TEXTO (12/12/2026): as metas da empresa são REFERÊNCIA, não limite. O ritmo (sílabas/s) é o da
 * referência; a fração de pausas é limitada ao que o texto permite — cada fim de frase interno ≈ 0,4 s de respiro e cada
 * vírgula ≈ 0,15 s. Um roteiro de duas frases não tem como ter as pausas de um de seis; nada é acelerado nem esticado.
 * Puro (testado). Devolve a própria referência quando o texto comporta as pausas dela.
 */
export function paceFor(pace, script) {
  if (!pace) return pace;
  const text = String(script ?? "");
  const breaks = (text.match(/[.!?;:]+\s+(?=\S)/g) ?? []).length, commas = (text.match(/,\s+(?=\S)/g) ?? []).length;
  const pauseTime = breaks * 0.4 + commas * 0.15;
  const talk = syllables(text) / pace.syllablesPerSecond;
  const possible = pauseTime / Math.max(0.1, talk + pauseTime);
  const pauseShare = +Math.min(pace.pauseShare, possible).toFixed(3);
  return pauseShare >= pace.pauseShare ? pace : { ...pace, pauseShare, basis: `pausas ajustadas ao texto (${breaks} fim(ns) de frase, ${commas} vírgula(s))` };
}

/** Distância da naturalidade às metas da empresa (0 = dentro). Acima do ritmo e falta de pausa pesam; perguntas ajudam a desempatar. */
export function naturalPenalty(m, pace) {
  if (!m || !pace) return 0;
  const fast = Math.max(0, m.syllablesPerSecond / pace.syllablesPerSecond - (1 + pace.tolerance));
  const slow = Math.max(0, (1 - pace.tolerance * 1.5) - m.syllablesPerSecond / pace.syllablesPerSecond);
  const pause = pace.pauseShare > 0 ? Math.max(0, (1 - pace.tolerance * 2.5) - m.pauseShare / pace.pauseShare) : 0;
  const q = m.questionsScript ? Math.max(0, m.questionsScript - m.questionsHeard) / m.questionsScript : 0;
  return +(fast * 3 + slow * 2 + pause + q * 0.2).toFixed(3);
}
/** Tomada dentro do conforto (ritmo e pausas); perguntas não reprovam sozinhas (Whisper é sinal fraco de entonação). */
export const naturalOk = (m, pace) => !pace || !m || naturalPenalty({ ...m, questionsScript: 0 }, pace) === 0;

/** Melhor tomada: palavras certas primeiro (cobertura, som a mais), depois naturalidade, depois a mais curta. */
export const bestNaturalTake = (measured, pace) => [...measured].sort((a, b) => (b.coverage ?? 0) - (a.coverage ?? 0) || (a.extra ?? 0) - (b.extra ?? 0) || breakWeight(a.breaks) - breakWeight(b.breaks) || naturalPenalty(a.natural, pace) - naturalPenalty(b.natural, pace) || a.seconds - b.seconds)[0];

export const describeNatural = (m) => (m ? `${m.syllablesPerSecond} síl/s, pausas ${Math.round(m.pauseShare * 100)}%, perguntas ${m.questionsHeard}/${m.questionsScript}` : "não medido");

/** Silêncios do `silencedetect` do ffmpeg (stderr) → [{ start, end }]. Puro (testado). */
export function parseSilences(stderr) {
  const out = [];
  let open;
  for (const m of String(stderr ?? "").matchAll(/silence_(start|end): (-?[\d.]+)/g)) {
    const t = Math.max(0, Number(m[2]));
    if (m[1] === "start") open = t;
    else if (open !== undefined) { out.push({ start: open, end: t }); open = undefined; }
  }
  return out;
}

const PUNCT_END = /[.,;:!?…][”"')\]]*$/;
/**
 * QUEBRAS NO MEIO DA FRASE (12/12/2026). Na "Gola primeiro" a voz cortou dentro de "o | preço", "Em | todas" e
 * "a | preço": o VoxCPM2 (sem referência de timbre) soltou silêncios de 0,10–0,16 s entre palavras da mesma frase. A
 * montagem não criou nada (a reposição corta só em silêncio real) e a cobertura do Whisper era 100% — por isso a tomada
 * passava. Aqui o silêncio é MEDIDO no áudio e comparado com as fronteiras de palavras do alinhamento: silêncio que não
 * fica perto de uma pontuação (vírgula, ponto, dois-pontos…) é quebra indevida. Puro (testado).
 */
export function phraseBreaks(words, silences, { minGap = 0.09, window = 0.2 } = {}) {
  const w = (words ?? []).filter((x) => Number.isFinite(x?.start) && Number.isFinite(x?.end)).sort((a, b) => a.start - b.start);
  if (w.length < 2) return [];
  const bounds = w.slice(1).map((x, i) => ({ at: (w[i].end + x.start) / 2, between: `${w[i].word} ${x.word}`, punct: PUNCT_END.test(String(w[i].word)) }));
  const out = [];
  for (const s of silences ?? []) {
    const len = s.end - s.start;
    if (!(len >= minGap)) continue;
    const mid = (s.start + s.end) / 2;
    if (mid <= w[0].start + 0.05 || mid >= w.at(-1).end - 0.05) continue;
    if (bounds.some((b) => b.punct && b.at >= s.start - window && b.at <= s.end + window)) continue;
    const near = bounds.reduce((best, b) => (Math.abs(b.at - mid) < Math.abs(best.at - mid) ? b : best));
    out.push({ at: +s.start.toFixed(2), seconds: +len.toFixed(2), between: near.between });
  }
  return out;
}
/** Tomada fluente: nenhuma quebra ≥ 0,12 s dentro de frase e no máximo 2 micro-quebras. */
export const fluentTake = (breaks) => Array.isArray(breaks) && breaks.every((b) => b.seconds < 0.12) && breaks.length <= 2;
/** Peso das quebras para escolher entre tomadas (soma dos segundos cortados; 0 = fluente). */
export const breakWeight = (breaks) => +(breaks ?? []).reduce((a, b) => a + b.seconds, 0).toFixed(2);
