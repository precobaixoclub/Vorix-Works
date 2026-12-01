/**
 * F3 — Áudio do vídeo, por IDEIA do Bolsão (e por empresa): narração ligada/desligada, voz automática ou escolhida,
 * música nenhuma / automática / da biblioteca / enviada pelo cliente. Tudo com padrão automático (nada obrigatório).
 * Licenças: só entra no catálogo o que tem licença comercial e multiplataforma verificada.
 */

export const VOICES = [
  { id: "pf_dora", label: "Dora", gender: "feminina", style: "clara e próxima", engine: "kokoro", license: "Kokoro-82M (Apache-2.0): uso comercial permitido, sem restrição de plataforma" },
  { id: "pm_alex", label: "Alex", gender: "masculina", style: "firme e direta", engine: "kokoro", license: "Kokoro-82M (Apache-2.0): uso comercial permitido, sem restrição de plataforma" },
  { id: "pm_santa", label: "Santa", gender: "masculina", style: "grave e calorosa", engine: "kokoro", license: "Kokoro-82M (Apache-2.0): uso comercial permitido, sem restrição de plataforma" },
] as const;
export type VoiceId = (typeof VOICES)[number]["id"];

export const MUSIC_MODES = ["none", "auto", "library", "upload"] as const;
export type MusicMode = (typeof MUSIC_MODES)[number];

export type VideoAudioSettings = {
  narration: "auto" | "on" | "off";
  voice: "auto" | VoiceId;
  music: { mode: MusicMode; trackId?: string; clientTrackId?: string };
  /** Volume da música em relação ao padrão (dB, −12 a +6). */
  musicGainDb?: number;
};

export const DEFAULT_AUDIO_SETTINGS: VideoAudioSettings = Object.freeze({ narration: "auto", voice: "auto", music: { mode: "auto" } }) as VideoAudioSettings;

export class VideoAudioSettingsError extends Error {}

export function parseVideoAudioSettings(input: unknown): VideoAudioSettings {
  const fail = (m: string): never => { throw new VideoAudioSettingsError(m); };
  if (!input || typeof input !== "object") fail("Configuração de áudio inválida.");
  const o = input as Record<string, unknown>;
  const narration = o.narration ?? "auto";
  if (!["auto", "on", "off"].includes(String(narration))) fail("Narração: use automática, ligada ou desligada.");
  const voice = o.voice ?? "auto";
  if (voice !== "auto" && !VOICES.some((v) => v.id === voice)) fail("Voz desconhecida.");
  const m = (o.music ?? { mode: "auto" }) as Record<string, unknown>;
  if (!MUSIC_MODES.includes(m.mode as MusicMode)) fail("Música: use nenhuma, automática, biblioteca ou enviada.");
  const music: VideoAudioSettings["music"] = { mode: m.mode as MusicMode };
  if (music.mode === "library") { if (typeof m.trackId !== "string" || !/^[a-z0-9-]{3,40}$/.test(m.trackId)) fail("Escolha uma faixa da biblioteca."); music.trackId = m.trackId as string; }
  if (music.mode === "upload") { if (typeof m.clientTrackId !== "string" || !/^cmus_[A-Za-z0-9_-]{6,60}$/.test(m.clientTrackId)) fail("Escolha uma música enviada."); music.clientTrackId = m.clientTrackId as string; }
  const out: VideoAudioSettings = { narration: narration as VideoAudioSettings["narration"], voice: voice as VideoAudioSettings["voice"], music };
  if (o.musicGainDb !== undefined) {
    const g = Number(o.musicGainDb);
    if (!Number.isFinite(g) || g < -12 || g > 6) fail("Volume da música entre −12 e +6 dB.");
    out.musicGainDb = Math.round(g * 2) / 2;
  }
  return out;
}

/**
 * Decisão AUTOMÁTICA (sem perguntar): narração automática = ligada quando não há fala gravada no material;
 * voz automática = pela marca (tom) e pelo público, com rodízio estável por ideia para não soar sempre igual.
 */
export function resolveAudio(settings: VideoAudioSettings, ctx: { hasRecordedSpeech: boolean; tone?: string; audience?: string; ideaId: string }) {
  const narration = settings.narration === "on" ? true : settings.narration === "off" ? false : !ctx.hasRecordedSpeech;
  let voice: VoiceId;
  if (settings.voice !== "auto") voice = settings.voice;
  else {
    const t = `${ctx.tone ?? ""} ${ctx.audience ?? ""}`.toLowerCase();
    const candidates: VoiceId[] = /(premium|sofistic|elegan|luxo|casamento|noiv)/.test(t) ? ["pf_dora", "pm_santa"] : /(tecnolog|direto|técnic|empresa|gestão|b2b)/.test(t) ? ["pm_alex", "pf_dora"] : ["pf_dora", "pm_alex"];
    let h = 0; for (const ch of ctx.ideaId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    voice = candidates[h % candidates.length]!;
  }
  return { narration, voice, music: settings.music, musicGainDb: settings.musicGainDb };
}
