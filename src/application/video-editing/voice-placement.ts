/**
 * Bordas dos blocos de locução no SILÊNCIO REAL do áudio (11/12/2026).
 *
 * A timeline dirigida recorta a voz em blocos pelos tempos de palavra do Whisper e reposiciona cada bloco no seu plano.
 * O fim de palavra do Whisper costuma vir CEDO (a cauda da última sílaba, sobretudo na entonação final de frase, fica
 * de fora). Com só 60 ms de folga, o recorte decepava o fim das frases: no PBC-029, "sair.", "celular.", "agora." e
 * "bio." terminavam com a voz ainda no volume de fala e caíam para a música em menos de 20 ms.
 *
 * Aqui cada borda é empurrada até o silêncio medido no próprio áudio (sem passar do bloco vizinho nem de um teto), e o
 * deslocamento do início é compensado em `at`: a fala continua EXATAMENTE no mesmo ponto do vídeo (as palavras, as
 * legendas e os cortes de cena não mudam); só entra a cauda/ataque que faltava.
 */
export interface VoicePlacement { from: number; to: number; at: number }
export interface Silence { start: number; end: number }

export const VOICE_EDGE = { maxTail: 0.6, maxHead: 0.3, tailPad: 0.05, headPad: 0.03, gap: 0.02 } as const;

const inside = (t: number, s: readonly Silence[]) => s.some((x) => x.start <= t && t <= x.end);

export function snapPlacementsToSilence(placements: readonly VoicePlacement[], silences: readonly Silence[], audioSeconds: number, videoSeconds = Number.POSITIVE_INFINITY): VoicePlacement[] {
  const sil = [...silences].filter((s) => s.end > s.start).sort((a, b) => a.start - b.start);
  const order = placements.map((p, i) => ({ p, i })).sort((a, b) => a.p.from - b.p.from);
  const out: VoicePlacement[] = placements.map((p) => ({ ...p }));
  order.forEach(({ p, i }, k) => {
    const prevSrcEnd = k > 0 ? out[order[k - 1]!.i]!.to : 0;
    const nextSrcStart = k + 1 < order.length ? order[k + 1]!.p.from : audioSeconds;
    // FIM: até o início do próximo silêncio (a voz já caiu), com teto e sem invadir o bloco seguinte da fonte.
    let to = p.to;
    if (!inside(p.to, sil)) {
      const next = sil.find((s) => s.start > p.to);
      to = Math.min(next ? next.start + VOICE_EDGE.tailPad : audioSeconds, p.to + VOICE_EDGE.maxTail, nextSrcStart, audioSeconds);
    }
    // INÍCIO: recua até o fim do silêncio anterior (ataque da primeira sílaba), sem antes do bloco anterior nem de 0.
    let from = p.from;
    if (!inside(p.from, sil)) {
      const prev = [...sil].reverse().find((s) => s.end < p.from);
      from = Math.max(prev ? prev.end - VOICE_EDGE.headPad : 0, p.from - VOICE_EDGE.maxHead, prevSrcEnd, 0);
    }
    from = Math.max(from, p.from - p.at); // o bloco não pode começar antes de 0 s no vídeo
    out[i] = { from: +from.toFixed(3), to: +Math.max(to, p.to).toFixed(3), at: +(p.at - (p.from - from)).toFixed(3) };
  });
  // No VÍDEO, a cauda de um bloco não pode encostar no ataque do seguinte (nunca menos que o recorte original).
  const placed = out.map((p, i) => ({ p, i })).sort((a, b) => a.p.at - b.p.at);
  for (let k = 0; k + 1 < placed.length; k += 1) {
    const cur = placed[k]!.p, nxt = placed[k + 1]!.p, orig = placements[placed[k]!.i]!;
    const limit = nxt.at - VOICE_EDGE.gap;
    if (cur.at + (cur.to - cur.from) > limit) cur.to = +Math.max(orig.to, cur.from + (limit - cur.at)).toFixed(3);
  }
  const last = placed.at(-1);
  if (last && last.p.at + (last.p.to - last.p.from) > videoSeconds) last.p.to = +Math.max(placements[last.i]!.to, last.p.from + (videoSeconds - last.p.at)).toFixed(3);
  return out;
}

/** Silêncios do `silencedetect` do ffmpeg (stderr). Silêncio aberto no fim vai até `seconds`. */
export function parseSilenceDetect(stderr: string, seconds: number): Silence[] {
  const out: Silence[] = [];
  let start: number | undefined;
  for (const line of stderr.split("\n")) {
    const s = /silence_start: (-?[\d.]+)/.exec(line); if (s) start = Math.max(0, Number(s[1]));
    const e = /silence_end: ([\d.]+)/.exec(line); if (e && start !== undefined) { out.push({ start, end: Number(e[1]) }); start = undefined; }
  }
  if (start !== undefined) out.push({ start, end: seconds });
  return out;
}
