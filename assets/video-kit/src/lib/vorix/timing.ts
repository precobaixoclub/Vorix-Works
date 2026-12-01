// Tempos dos planos em SEGUNDOS — SOBRESCRITO pelo piloto: estimados antes da locução, REAIS (alinhados à fala)
// depois dela. A composição deriva todos os tempos daqui, então o vídeo é re-cronometrado sem nova chamada de IA.
export const SCENE_TIMES: readonly { start: number; end: number }[] = [{ start: 0, end: 3 }, { start: 3, end: 6 }, { start: 6, end: 9 }, { start: 9, end: 12 }];
export const DURATION_SECONDS = 12;
/** Batidas da trilha no tempo do VÍDEO (s) — gravadas pelo sistema quando há análise musical; vazio = sem grade. */
export const BEATS: readonly number[] = [];
