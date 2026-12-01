"use client";

/**
 * F3 — Áudio do vídeo na ideia do Bolsão. Tudo começa automático (não precisa mexer); quem quiser escolhe a voz,
 * a música da biblioteca ou envia a própria música — sempre ouvindo antes de escolher.
 * Os MESMOS campos aparecem no cadastro (seção recolhível, salva junto com a ideia) e no detalhe (salva na hora).
 * O volume aparece em porcentagem para a pessoa; internamente continua em dB (controle técnico do mixer).
 */
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Pause, Play, Upload } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";

type Voice = { id: string; label: string; gender: string; style: string; license: string; previewUrl: string };
type Track = { id: string; title: string; mood: string; bpm: number; license: string; previewUrl: string };
type ClientTrack = { id: string; title: string; previewUrl: string; rightsConfirmedAt: string };
export type AudioCatalog = { enabled?: boolean; voices: Voice[]; music: Track[]; clientTracks: ClientTrack[]; rightsStatement: string };
export type VideoAudioSettings = { narration: "auto" | "on" | "off"; voice: string; music: { mode: "none" | "auto" | "library" | "upload"; trackId?: string; clientTrackId?: string }; musicGainDb?: number };

export const DEFAULT_VIDEO_AUDIO: VideoAudioSettings = { narration: "auto", voice: "auto", music: { mode: "auto" } };
const q = (workspaceId: string) => `workspaceId=${encodeURIComponent(workspaceId)}`;

/** dB (técnico) → porcentagem do volume original (o que a pessoa entende): 0 dB = 100%, −6 dB ≈ 50%. */
export const gainPercent = (db: number) => Math.round(10 ** (db / 20) * 100);
export const isDefaultAudio = (s: VideoAudioSettings) => s.narration === "auto" && s.voice === "auto" && s.music.mode === "auto" && (s.musicGainDb ?? 0) === 0;

export function saveVideoAudio(workspaceId: string, ideaId: string, settings: VideoAudioSettings) {
  return apiClient.put(`/v1/editorial-ideas/${encodeURIComponent(ideaId)}/video-audio`, { workspaceId, settings });
}

/** Catálogo de vozes/músicas desta empresa (null enquanto carrega; `enabled: false` = motor não ativo aqui). */
export function useAudioCatalog(workspaceId: string) {
  const [catalog, setCatalog] = useState<AudioCatalog | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    apiClient.get<AudioCatalog>(`/v1/video-audio/catalog?${q(workspaceId)}`).then((c) => { if (alive) setCatalog(c); }).catch(() => alive && setError("Não foi possível carregar as opções de áudio."));
    return () => { alive = false; };
  }, [workspaceId]);
  return { catalog, setCatalog, error };
}

/** Resumo curto (cabeçalho da seção recolhível). */
export function audioSummary(s: VideoAudioSettings, catalog: AudioCatalog | null): string {
  if (isDefaultAudio(s)) return "Automático";
  const parts = [s.narration === "off" ? "sem narração" : s.voice === "auto" ? "voz automática" : `voz ${catalog?.voices.find((v) => v.id === s.voice)?.label ?? s.voice}`];
  parts.push(s.music.mode === "none" ? "sem música" : s.music.mode === "auto" ? "música automática" : s.music.mode === "library" ? `música: ${catalog?.music.find((t) => t.id === s.music.trackId)?.title ?? "biblioteca"}` : "música da empresa");
  if (s.music.mode !== "none" && (s.musicGainDb ?? 0) !== 0) parts.push(`volume ${gainPercent(s.musicGainDb ?? 0)}%`);
  return parts.join(" · ");
}

function usePreview() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const stop = () => { audio.current?.pause(); setPlaying(null); };
  useEffect(() => () => { audio.current?.pause(); }, []);
  const toggle = async (key: string, url: string) => {
    if (playing === key) return stop();
    stop();
    // Prévias da Vorix exigem login (blob); a música do cliente vem com link assinado.
    const src = url.startsWith("/v1/") ? URL.createObjectURL(await apiClient.download(url)) : url;
    const el = new Audio(src);
    audio.current = el;
    el.onended = () => setPlaying(null);
    setPlaying(key);
    await el.play().catch(() => setPlaying(null));
  };
  return { playing, toggle };
}

function Choice({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} className={`rounded-md border px-3 py-1.5 text-sm transition ${active ? "border-primary bg-primary/10 font-medium text-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}>{children}</button>;
}

function PlayButton({ playing, onClick, label }: { playing: boolean; onClick: () => void; label: string }) {
  return <button type="button" onClick={onClick} aria-label={playing ? `Parar ${label}` : `Ouvir ${label}`} className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-border text-foreground hover:bg-muted">{playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}</button>;
}

/**
 * Campos de áudio (controlados). `onChange(next, commit)`: commit=false enquanto o volume é arrastado (só exibe);
 * commit=true quando a escolha está feita (o detalhe salva; o cadastro guarda para salvar com a ideia).
 */
export function VideoAudioFields({ workspaceId, catalog, onCatalog, settings, onChange, status }: {
  workspaceId: string; catalog: AudioCatalog; onCatalog: (next: AudioCatalog) => void; settings: VideoAudioSettings;
  onChange: (next: VideoAudioSettings, commit: boolean) => void; status?: React.ReactNode;
}) {
  const [upload, setUpload] = useState<{ file: File; title: string; rights: boolean } | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const { playing, toggle } = usePreview();
  const set = (next: VideoAudioSettings) => onChange(next, true);
  const music = settings.music;
  const gain = settings.musicGainDb ?? 0;

  const sendMusic = async () => {
    if (!upload) return;
    setSending(true); setUploadError(null);
    try {
      const data = await new Promise<string>((ok, fail) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] ?? ""); r.onerror = () => fail(r.error); r.readAsDataURL(upload.file); });
      const track = await apiClient.post<ClientTrack>(`/v1/video-audio/client-music`, { workspaceId, title: upload.title || upload.file.name.replace(/\.[^.]+$/, ""), data, rightsConfirmed: upload.rights });
      onCatalog({ ...catalog, clientTracks: [track, ...catalog.clientTracks.filter((t) => t.id !== track.id)] });
      setUpload(null); setUploadOpen(false);
      set({ ...settings, music: { mode: "upload", clientTrackId: track.id } });
    } catch (e) { setUploadError(e instanceof Error ? e.message : "Não foi possível enviar a música."); }
    finally { setSending(false); }
  };

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">Começa tudo automático: a Vorix decide pela marca e pelo material. Mude só se quiser.</p>

      <section className="space-y-2">
        <h4 className="text-sm font-medium text-foreground">Narração</h4>
        <div className="flex flex-wrap gap-2">
          <Choice active={settings.narration === "auto"} onClick={() => set({ ...settings, narration: "auto" })}>Automática</Choice>
          <Choice active={settings.narration === "on"} onClick={() => set({ ...settings, narration: "on" })}>Com narração</Choice>
          <Choice active={settings.narration === "off"} onClick={() => set({ ...settings, narration: "off" })}>Sem narração</Choice>
        </div>
      </section>

      {settings.narration !== "off" ? (
        <section className="space-y-2">
          <h4 className="text-sm font-medium text-foreground">Voz</h4>
          <div className="flex flex-wrap gap-2">
            <Choice active={settings.voice === "auto"} onClick={() => set({ ...settings, voice: "auto" })}>Automática</Choice>
            {catalog.voices.map((v) => (
              <span key={v.id} className="inline-flex items-center gap-1.5">
                <Choice active={settings.voice === v.id} onClick={() => set({ ...settings, voice: v.id })}>{v.label} <span className="text-xs text-muted-foreground">· {v.style}</span></Choice>
                <PlayButton playing={playing === `voz:${v.id}`} label={`a voz ${v.label}`} onClick={() => void toggle(`voz:${v.id}`, v.previewUrl)} />
              </span>
            ))}
          </div>
        </section>
      ) : null}

      <section className="space-y-2">
        <h4 className="text-sm font-medium text-foreground">Música</h4>
        <div className="flex flex-wrap gap-2">
          <Choice active={music.mode === "auto"} onClick={() => set({ ...settings, music: { mode: "auto" } })}>Automática (composta para o vídeo)</Choice>
          <Choice active={music.mode === "library"} onClick={() => set({ ...settings, music: { mode: "library", trackId: music.trackId ?? catalog.music[0]?.id } })}>Biblioteca</Choice>
          <Choice active={music.mode === "upload"} onClick={() => catalog.clientTracks[0] ? set({ ...settings, music: { mode: "upload", clientTrackId: music.clientTrackId ?? catalog.clientTracks[0].id } }) : setUploadOpen(true)}>Música da empresa</Choice>
          <Choice active={music.mode === "none"} onClick={() => set({ ...settings, music: { mode: "none" } })}>Sem música</Choice>
        </div>

        {music.mode === "library" ? (
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {catalog.music.map((t) => (
              <li key={t.id} className="flex items-center gap-2">
                <PlayButton playing={playing === `mus:${t.id}`} label={t.title} onClick={() => void toggle(`mus:${t.id}`, t.previewUrl)} />
                <Choice active={music.trackId === t.id} onClick={() => set({ ...settings, music: { mode: "library", trackId: t.id } })}>{t.title} <span className="text-xs text-muted-foreground">· {t.bpm} bpm</span></Choice>
              </li>
            ))}
          </ul>
        ) : null}
        {music.mode === "library" ? <p className="text-xs text-muted-foreground">Composições originais da Vorix: uso comercial liberado em Instagram, Facebook, TikTok e YouTube.</p> : null}

        {music.mode === "upload" || uploadOpen || upload ? (
          <div className="space-y-2">
            {catalog.clientTracks.map((t) => (
              <div key={t.id} className="flex items-center gap-2">
                <PlayButton playing={playing === `cli:${t.id}`} label={t.title} onClick={() => void toggle(`cli:${t.id}`, t.previewUrl)} />
                <Choice active={music.mode === "upload" && music.clientTrackId === t.id} onClick={() => set({ ...settings, music: { mode: "upload", clientTrackId: t.id } })}>{t.title}</Choice>
              </div>
            ))}
            <div className="space-y-2 rounded-md border border-dashed border-border p-3">
              <label className="flex items-center gap-2 text-sm text-foreground"><Upload className="h-4 w-4" aria-hidden="true" /> Enviar música (MP3, WAV ou M4A, até 15 MB)
                <input type="file" accept="audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,.mp3,.wav,.m4a" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) setUpload({ file: f, title: f.name.replace(/\.[^.]+$/, ""), rights: false }); }} />
              </label>
              {upload?.file ? (
                <>
                  <p className="text-xs text-muted-foreground">{upload.file.name}</p>
                  <label className="flex items-start gap-2 text-xs text-foreground"><input type="checkbox" checked={upload.rights} onChange={(e) => setUpload({ ...upload, rights: e.target.checked })} className="mt-0.5" /> {catalog.rightsStatement}</label>
                  <Button type="button" size="sm" disabled={!upload.rights || sending} onClick={() => void sendMusic()}>{sending ? "Enviando…" : "Enviar e usar"}</Button>
                </>
              ) : null}
              {uploadError ? <p className="text-xs text-destructive">{uploadError}</p> : null}
            </div>
          </div>
        ) : null}

        {music.mode !== "none" ? (
          <label className="flex items-center gap-3 text-sm text-foreground">Volume da música
            <input type="range" min={-12} max={6} step={1} value={gain} aria-valuetext={`${gainPercent(gain)}%`}
              onChange={(e) => onChange({ ...settings, musicGainDb: Number(e.target.value) }, false)}
              onMouseUp={() => set(settings)} onTouchEnd={() => set(settings)} onKeyUp={() => set(settings)} />
            <span className="w-12 text-xs tabular-nums text-muted-foreground" title={`${gain > 0 ? "+" : ""}${gain} dB`}>{gainPercent(gain)}%</span>
          </label>
        ) : null}
        {settings.narration !== "off" && music.mode !== "none" ? <p className="text-xs text-muted-foreground">A música abaixa sozinha enquanto a voz fala e volta nas pausas.</p> : null}
      </section>
      {status}
    </div>
  );
}

/**
 * Seção RECOLHÍVEL do cadastro: tudo automático por padrão; o que for escolhido é salvo junto com a ideia.
 * Some onde o motor de vídeo não está ativo para a empresa.
 */
export function VideoAudioSection({ workspaceId, value, onChange }: { workspaceId: string; value: VideoAudioSettings; onChange: (next: VideoAudioSettings) => void }) {
  const { catalog, setCatalog } = useAudioCatalog(workspaceId);
  const [open, setOpen] = useState(false);
  if (!catalog || catalog.enabled === false) return null;
  return (
    <section className="rounded-xl border border-border">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left">
        <span>
          <span className="block text-sm font-medium text-foreground">Áudio do vídeo</span>
          <span className="block text-xs text-muted-foreground">{audioSummary(value, catalog)}{isDefaultAudio(value) ? " — narração, voz e música pela marca" : ""}</span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open ? <div className="border-t border-border px-4 py-4"><VideoAudioFields workspaceId={workspaceId} catalog={catalog} onCatalog={setCatalog} settings={value} onChange={(next) => onChange(next)} /></div> : null}
    </section>
  );
}

/** Detalhe da ideia: mesmos campos, salvos na hora. `frame` envolve o painel (título do bloco). */
export function VideoAudioPanel({ workspaceId, ideaId, frame = (c) => c }: { workspaceId: string; ideaId: string; frame?: (children: React.ReactNode) => React.ReactNode }) {
  const { catalog, setCatalog, error: catalogError } = useAudioCatalog(workspaceId);
  const [settings, setSettings] = useState<VideoAudioSettings | null>(null);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!catalog || catalog.enabled === false) return;
    let alive = true;
    apiClient.get<{ settings: VideoAudioSettings }>(`/v1/editorial-ideas/${encodeURIComponent(ideaId)}/video-audio?${q(workspaceId)}`)
      .then((s) => { if (alive) setSettings(s.settings); })
      .catch(() => alive && setError("Não foi possível carregar as opções de áudio."));
    return () => { alive = false; };
  }, [catalog, workspaceId, ideaId]);

  const save = async (next: VideoAudioSettings) => {
    setSettings(next); setState("saving"); setError(null);
    try { await saveVideoAudio(workspaceId, ideaId, next); setState("saved"); }
    catch (e) { setState("error"); setError(e instanceof Error ? e.message : "Não foi possível salvar."); }
  };

  if (catalog?.enabled === false) return null;
  const loadError = error ?? catalogError;
  if (loadError && !settings) return frame(<p className="text-sm text-destructive">{loadError}</p>);
  if (!catalog || !settings) return frame(<p className="text-sm text-muted-foreground">Carregando opções de áudio…</p>);
  return frame(
    <VideoAudioFields workspaceId={workspaceId} catalog={catalog} onCatalog={setCatalog} settings={settings}
      onChange={(next, commit) => (commit ? void save(next) : setSettings(next))}
      status={<p className="text-xs text-muted-foreground" aria-live="polite">{state === "saving" ? "Salvando…" : state === "saved" ? "Salvo." : error ?? ""}</p>} />,
  );
}
