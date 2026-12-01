/**
 * Linha do tempo do Spot de INTERFACE guiada pela fala (validada na prova do Preço Baixo Club, 29/11/2026).
 *
 * - A locução é UM bloco contínuo; os cortes de imagem seguem a voz (o plano começa 0,15 s antes da sua 1ª palavra).
 * - Tempo mínimo por tipo de plano: se a fala chegaria antes, a voz ganha um RESPIRO na fronteira entre frases
 *   (um locutor espera a imagem) — o bloco só é cortado ali.
 * - Plano sem fala no meio (pausa de leitura) abre um respiro do tamanho pedido pelo diretor.
 * - O TEXTO DA TELA PUXA A FALA: título que só é dito no plano anterior leva junto a frase que o contém.
 */

export type SpotUiShotKind = "hook_type" | "ui_device" | "ui_focus" | "chart_trace" | "type_over_ui" | "logo_resolve";
export type SpotUiPlannedShot = { kind: SpotUiShotKind | "stage" | string; seconds: number; voiceLine: string; label?: string; headline?: string; /** Tempo mínimo deste plano (direção por camadas); senão, o mínimo do tipo. */ minSeconds?: number };
export type TimedWord = { word: string; start: number; end: number };
export type VoiceRun = { from: number; to: number; at: number };
export type TimedShot<T> = T & { at: number; words: { from: number; to: number } | null };

export const SPOT_UI_MIN_SECONDS: Readonly<Record<SpotUiShotKind, number>> = { hook_type: 1.0, ui_device: 1.8, ui_focus: 3.0, chart_trace: 2.4, type_over_ui: 1.6, logo_resolve: 2.4 };
const LEAD = 0.15;
const minOf = (s: SpotUiPlannedShot, fallback = 1) => s.minSeconds ?? (SPOT_UI_MIN_SECONDS as Record<string, number>)[s.kind] ?? fallback;

export const normWord = (w: string) => w.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const joined = (text: string) => text.split(/\s+/).map(normWord).filter(Boolean).join(" ");

/** O título que só é dito no plano anterior leva junto a frase que o contém (mutável: devolve as mudanças). */
export function pullSpeechToText<T extends SpotUiPlannedShot>(shots: T[]): string[] {
  const changes: string[] = [];
  for (let k = 1; k < shots.length; k += 1) {
    const s = shots[k]!, prev = shots[k - 1]!;
    const label = (s.label || s.headline || "").trim();
    if (!label || s.kind === "logo_resolve") continue;
    const target = joined(label);
    const has = (text: string) => Boolean(target) && joined(text).includes(target);
    if (has(s.voiceLine)) continue;
    const sentences = prev.voiceLine.match(/[^.!?…]+[.!?…]?/g)?.map((x) => x.trim()).filter(Boolean) ?? [];
    const i = sentences.findIndex(has);
    if (i <= 0) continue; // a frase do título é a única/primeira do plano anterior: não esvazia o plano
    prev.voiceLine = sentences.slice(0, i).join(" ");
    s.voiceLine = [sentences.slice(i).join(" "), s.voiceLine].filter(Boolean).join(" ");
    changes.push(`plano ${k + 1} "${label}": a fala "${sentences.slice(i).join(" ")}" passou para onde o título aparece`);
  }
  return changes;
}

/** Trecho do roteiro (índices de palavras) que cada plano fala — busca sequencial pelas palavras da fala do plano. */
export function shotWordRanges(shots: readonly SpotUiPlannedShot[], script: readonly string[]): ({ from: number; to: number } | null)[] {
  let cursor = 0;
  return shots.map((shot) => {
    const tokens = shot.voiceLine.split(/\s+/).map(normWord).filter(Boolean);
    if (!tokens.length) return null;
    let start = -1;
    for (let i = cursor; i < script.length && start < 0; i += 1) if (normWord(script[i]!) === tokens[0]) start = i;
    if (start < 0) return null;
    const end = Math.min(script.length, start + tokens.length);
    cursor = end;
    return { from: start, to: end };
  });
}

/**
 * Tempos finais: quando cada plano começa, os trechos da voz (bloco cortado só nos respiros) e a duração total.
 * `words` = palavras do roteiro já alinhadas ao áudio do bloco (mesma ordem do roteiro).
 */
export function speechGuidedTimeline<T extends SpotUiPlannedShot>(shots: readonly T[], words: readonly TimedWord[], blockSeconds: number, ranges: readonly ({ from: number; to: number } | null)[]): { shots: TimedShot<T>[]; runs: VoiceRun[]; total: number; placed: (t: number) => number } {
  const word = (i: number) => words[i]!;
  let shift = 0, runStart = 0;
  const runs: VoiceRun[] = [];
  const out: TimedShot<T>[] = [];
  for (let k = 0; k < shots.length; k += 1) {
    const s = shots[k]!;
    const w = ranges[k] ?? null;
    if (k === 0) { out.push({ ...s, at: 0, words: w }); continue; }
    const prev = out.at(-1)!;
    if (w) {
      const natural = word(w.from).start + shift - LEAD;
      const need = prev.at + minOf(prev);
      if (natural < need) {
        const cutAt = Math.max(runStart, word(w.from).start - 0.04);
        // Respiro colado no anterior (sem fala entre eles): só aumenta o respiro, sem trecho de voz vazio.
        if (cutAt - runStart > 0.02) runs.push({ from: runStart, to: cutAt, at: runStart + shift });
        shift += need - natural;
        runStart = cutAt;
      }
      out.push({ ...s, at: Math.max(need, word(w.from).start + shift - LEAD), words: w });
      continue;
    }
    // Plano sem fala: respiro inserido depois da última palavra dita até aqui.
    // O corte fica SEMPRE entre o fim de uma palavra e o início da próxima (fala colada não repete áudio).
    const lastSpoken = [...ranges.slice(0, k)].reverse().find(Boolean);
    const lastEnd = lastSpoken ? word(lastSpoken.to - 1).end : 0;
    const nextSpoken = ranges.slice(k + 1).find(Boolean);
    const resumeRaw = nextSpoken ? word(nextSpoken.from).start - 0.06 : blockSeconds;
    const cutAt = Math.min(lastEnd + 0.12, Math.max(lastEnd, resumeRaw));
    const resumeAt = Math.max(cutAt, resumeRaw);
    runs.push({ from: runStart, to: cutAt, at: runStart + shift });
    out.push({ ...s, at: cutAt + shift + 0.1, words: null });
    shift += Math.max(0, s.seconds - 0.2) - (resumeAt - cutAt) + 0.1;
    runStart = resumeAt;
  }
  runs.push({ from: runStart, to: blockSeconds, at: runStart + shift });
  const last = words.at(-1);
  const total = Math.max(out.at(-1)!.at + minOf(out.at(-1)!, 2.4), (last ? last.end : blockSeconds) + shift + 1.2); // assinatura firme, sem prolongar
  const placed = (t: number) => { const r = runs.find((x) => t >= x.from - 1e-3 && t < x.to) ?? runs.at(-1)!; return t + (r.at - r.from); };
  return { shots: out, runs, total, placed };
}

/** Verificação texto × fala: cada título da tela precisa ser dito enquanto aparece (tolerância ±1,2 s). */
export function textSpeechMismatches(shots: readonly { at: number; seconds: number; texts: string[] }[], spoken: readonly TimedWord[], tolerance = 1.2): string[] {
  const issues: string[] = [];
  const heard = spoken.map((w) => ({ w: normWord(w.word), start: w.start }));
  for (const [i, s] of shots.entries()) for (const text of s.texts) {
    const target = text.split(/\s+/).map(normWord).filter(Boolean).join("");
    if (!target || /\.(com|br)\b/i.test(text)) continue;
    const win = heard.filter((h) => h.start >= s.at - tolerance && h.start <= s.at + s.seconds + tolerance);
    let ok = false;
    for (let a = 0; a < win.length && !ok; a += 1) {
      let acc = "";
      for (let b = a; b < win.length; b += 1) { acc += win[b]!.w; if (acc.startsWith(target)) { ok = true; break; } if (acc.length > target.length) break; }
    }
    if (!ok) issues.push(`plano ${i + 1}: "${text}" aparece sem ser dito (±${tolerance} s)`);
  }
  return issues;
}
