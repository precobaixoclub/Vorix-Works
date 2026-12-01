/**
 * SINCRONIA MUSICAL (determinística): a partir da análise da faixa (BPM, fase, compassos, impactos) e das durações que
 * a direção pediu para cada cena, escolhe o TRECHO da faixa (início) para que o impacto caia numa virada de cena (de
 * preferência a entrada do fecho/marca) e encaixa cada corte na batida — no tempo forte quando está perto. Nada de IA:
 * a IA decide a intenção (durações, música, onde está o fecho); o sistema garante o encaixe.
 */
export type TrackAnalysis = { bpm: number; beatSeconds: number; phase: number; bars: number[]; barEnergy: number[]; impacts: { at: number; jump: number; energy: number }[]; seconds: number };
export type MusicSync = {
  trackId: string; startAt: number; seconds: number;
  times: { scene: number; start: number; end: number }[];
  /** Batidas no tempo do VÍDEO (para as composições cortarem/acentuarem no ritmo). */
  beats: number[]; bars: number[];
  impact?: { at: number; scene: number; jump: number };
  onBeat: { cuts: number; total: number };
  notes: string[];
};

const nearest = (xs: readonly number[], t: number) => xs.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a), xs[0] ?? t);

/**
 * @param planned durações pedidas (s) por cena; @param impactScene cena onde o impacto deve cair (padrão: a última).
 */
export function syncToMusic(trackId: string, a: TrackAnalysis, planned: readonly number[], impactScene = planned.length - 1): MusicSync {
  const notes: string[] = [];
  const raw: number[] = [0];
  for (const d of planned) raw.push(raw.at(-1)! + d);
  const wanted = raw.at(-1)!;
  // 1) Trecho: o impacto mais forte que cabe vira a entrada da cena-alvo (início da faixa ≥ 0 e trecho dentro da faixa).
  let startAt = 0, impact: MusicSync["impact"];
  // Cena-alvo (o fecho); se o impacto da faixa vier cedo demais, a virada anterior mais tardia que o alcança.
  let candidates: TrackAnalysis["impacts"] = [], target = 0;
  for (let s = Math.max(1, Math.min(impactScene, planned.length - 1)); s >= 1 && !candidates.length; s -= 1) {
    target = raw[s]!;
    candidates = [...a.impacts].sort((x, y) => y.jump - x.jump).filter((i) => i.at - target >= 0 && i.at - target + wanted <= a.seconds - 0.5);
    if (candidates.length && s !== impactScene) notes.push(`o impacto da faixa entra na cena ${s + 1} (não alcança a cena ${impactScene + 1} sem cortar o começo da trilha)`);
  }
  if (candidates[0]) startAt = candidates[0].at - target;
  else {
    const any = [...a.impacts].sort((x, y) => y.jump - x.jump).find((i) => i.at <= wanted + startAt);
    notes.push(any ? `impacto da faixa (${any.at}s) não alcança a cena ${impactScene + 1} sem cortar o começo: cai em ${any.at.toFixed(2)}s do vídeo` : "faixa sem impacto detectado (energia constante): cortes só na batida");
  }
  startAt = Math.max(0, +startAt.toFixed(3));
  // 2) Grade no tempo do vídeo.
  const beats = Array.from({ length: Math.ceil((wanted + 2) / a.beatSeconds) + 4 }, (_, i) => +(a.phase + i * a.beatSeconds - startAt).toFixed(3)).filter((b) => b >= 0);
  const bars = a.bars.map((b) => +(b - startAt).toFixed(3)).filter((b) => b >= 0 && b <= wanted + 2);
  // 3) Cortes: cada virada na batida mais próxima; no tempo forte se estiver a ≤ 0,3 s; nunca cena < 1,2 s.
  const cuts: number[] = [0];
  for (let i = 1; i < raw.length - 1; i += 1) {
    const t = raw[i]!;
    const bar = nearest(bars, t);
    let c = bars.length && Math.abs(bar - t) <= 0.3 ? bar : nearest(beats, t);
    if (c - cuts.at(-1)! < 1.2) c = nearest(beats.filter((b) => b - cuts.at(-1)! >= 1.2), t);
    cuts.push(+c.toFixed(3));
  }
  // Fim: na batida mais próxima do total pedido (mín. 0,6 s depois do último corte).
  let end = nearest(beats.filter((b) => b - cuts.at(-1)! >= 1.5), wanted);
  if (!Number.isFinite(end)) end = wanted;
  const times = cuts.map((start, scene) => ({ scene, start, end: scene + 1 < cuts.length ? cuts[scene + 1]! : +end.toFixed(3) }));
  if (candidates[0]) impact = { at: +(candidates[0].at - startAt).toFixed(3), scene: times.findIndex((x) => Math.abs(x.start - (candidates[0]!.at - startAt)) < 0.35), jump: candidates[0].jump };
  const onBeat = cuts.slice(1).filter((c) => beats.some((b) => Math.abs(b - c) <= 0.04)).length;
  notes.push(`trilha a partir de ${startAt.toFixed(2)}s; ${onBeat}/${cuts.length - 1} cortes na batida (±40 ms); total ${(+end).toFixed(2)}s (pedido ${wanted.toFixed(2)}s)`);
  return { trackId, startAt, seconds: +end.toFixed(3), times, beats: beats.filter((b) => b <= end + 0.05), bars, ...(impact && impact.scene >= 0 ? { impact } : {}), onBeat: { cuts: onBeat, total: cuts.length - 1 }, notes };
}

/** Resumo curto da faixa para a IA escolher (BPM, impactos, curva de energia em 4 trechos). */
export function trackSummary(id: string, a: TrackAnalysis): string {
  const q = (from: number, to: number) => { const xs = a.barEnergy.filter((_, i) => a.bars[i]! >= from && a.bars[i]! < to); return xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 100) : 0; };
  return `${id}: ${a.bpm} bpm; impactos ${a.impacts.length ? a.impacts.map((i) => `${i.at.toFixed(1)}s(+${Math.round(i.jump * 100)}%)`).join(", ") : "nenhum (energia constante)"}; energia 0–5s ${q(0, 5)}%, 5–10s ${q(5, 10)}%, 10–15s ${q(10, 15)}%, 15–20s ${q(15, 20)}%`;
}
