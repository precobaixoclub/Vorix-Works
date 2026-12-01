"use client";

/**
 * F3 — Áudio do vídeo na ideia do Bolsão. Tudo começa automático (não precisa mexer); quem quiser escolhe a voz,
 * a música da biblioteca ou envia a própria música — sempre ouvindo antes de escolher.
 */
import { useEffect, useRef, useState } from "react";
import { Pause, Play, Upload } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";

type Voice = { id: string; label: string; gender: string; style: string; license: string; previewUrl: string };
type Track = { id: string; title: string; mood: string; bpm: number; license: string; previewUrl: string };
type ClientTrack = { id: string; title: string; previewUrl: string; rightsConfirmedAt: string };
type Catalog = { voices: Voice[]; music: Track[]; clientTracks: ClientTrack[]; rightsStatement: string };
type Settings = { narration: "auto" | "on" | "off"; voice: string; music: { mode: "none" | "auto" | "library" | "upload"; trackId?: string; clientTrackId?: string }; musicGainDb?: number };

const q = (workspaceId: string) => `workspaceId=${encodeURIComponent(workspaceId)}`;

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

export function VideoAudioPanel({ workspaceId, ideaId }: { workspaceId: string; ideaId: string }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [upload, setUpload] = useState<{ file: File; title: string; rights: boolean } | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const { playing, toggle } = usePreview();

  useEffect(() => {
    let alive = true;
    Promise.all([apiClient.get<Catalog>(`/v1/video-audio/catalog?${q(workspaceId)}`), apiClient.get<{ settings: Settings }>(`/v1/editorial-ideas/${encodeURIComponent(ideaId)}/video-audio?${q(workspaceId)}`)])
      .then(([c, s]) => { if (alive) { setCatalog(c); setSettings(s.settings); } })
      .catch(() => alive && setError("Não foi possível carregar as opções de áudio."));
    return () => { alive = false; };
  }, [workspaceId, ideaId]);

  const save = async (next: Settings) => {
    setSettings(next); setState("saving"); setError(null);
    try { await apiClient.put(`/v1/editorial-ideas/${encodeURIComponent(ideaId)}/video-audio`, { workspaceId, settings: next }); setState("saved"); }
    catch (e) { setState("error"); setError(e instanceof Error ? e.message : "Não foi possível salvar."); }
  };

  const sendMusic = async () => {
    if (!upload || !settings) return;
    setState("saving"); setError(null);
    try {
      const data = await new Promise<string>((ok, fail) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] ?? ""); r.onerror = () => fail(r.error); r.readAsDataURL(upload.file); });
      const track = await apiClient.post<ClientTrack>(`/v1/video-audio/client-music`, { workspaceId, title: upload.title || upload.file.name.replace(/\.[^.]+$/, ""), data, rightsConfirmed: upload.rights });
      setCatalog((c) => (c ? { ...c, clientTracks: [track, ...c.clientTracks.filter((t) => t.id !== track.id)] } : c));
      setUpload(null);
      setUploadOpen(false);
      await save({ ...settings, music: { mode: "upload", clientTrackId: track.id } });
    } catch (e) { setState("error"); setError(e instanceof Error ? e.message : "Não foi possível enviar a música."); }
  };

  if (error && !settings) return <p className="text-sm text-destructive">{error}</p>;
  if (!catalog || !settings) return <p className="text-sm text-muted-foreground">Carregando opções de áudio…</p>;
  const music = settings.music;

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">Começa tudo automático: a Vorix decide pela marca e pelo material. Mude só se quiser.</p>

      <section className="space-y-2">
        <h4 className="text-sm font-medium text-foreground">Narração</h4>
        <div className="flex flex-wrap gap-2">
          <Choice active={settings.narration === "auto"} onClick={() => void save({ ...settings, narration: "auto" })}>Automática</Choice>
          <Choice active={settings.narration === "on"} onClick={() => void save({ ...settings, narration: "on" })}>Com narração</Choice>
          <Choice active={settings.narration === "off"} onClick={() => void save({ ...settings, narration: "off" })}>Sem narração</Choice>
        </div>
      </section>

      {settings.narration !== "off" ? (
        <section className="space-y-2">
          <h4 className="text-sm font-medium text-foreground">Voz</h4>
          <div className="flex flex-wrap gap-2">
            <Choice active={settings.voice === "auto"} onClick={() => void save({ ...settings, voice: "auto" })}>Automática</Choice>
            {catalog.voices.map((v) => (
              <span key={v.id} className="inline-flex items-center gap-1.5">
                <Choice active={settings.voice === v.id} onClick={() => void save({ ...settings, voice: v.id })}>{v.label} <span className="text-xs text-muted-foreground">· {v.style}</span></Choice>
                <PlayButton playing={playing === `voz:${v.id}`} label={`a voz ${v.label}`} onClick={() => void toggle(`voz:${v.id}`, v.previewUrl)} />
              </span>
            ))}
          </div>
        </section>
      ) : null}

      <section className="space-y-2">
        <h4 className="text-sm font-medium text-foreground">Música</h4>
        <div className="flex flex-wrap gap-2">
          <Choice active={music.mode === "auto"} onClick={() => void save({ ...settings, music: { mode: "auto" } })}>Automática (composta para o vídeo)</Choice>
          <Choice active={music.mode === "library"} onClick={() => void save({ ...settings, music: { mode: "library", trackId: music.trackId ?? catalog.music[0]?.id } })}>Biblioteca</Choice>
          <Choice active={music.mode === "upload"} onClick={() => catalog.clientTracks[0] ? void save({ ...settings, music: { mode: "upload", clientTrackId: music.clientTrackId ?? catalog.clientTracks[0].id } }) : setUploadOpen(true)}>Música da empresa</Choice>
          <Choice active={music.mode === "none"} onClick={() => void save({ ...settings, music: { mode: "none" } })}>Sem música</Choice>
        </div>

        {music.mode === "library" ? (
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {catalog.music.map((t) => (
              <li key={t.id} className="flex items-center gap-2">
                <PlayButton playing={playing === `mus:${t.id}`} label={t.title} onClick={() => void toggle(`mus:${t.id}`, t.previewUrl)} />
                <Choice active={music.trackId === t.id} onClick={() => void save({ ...settings, music: { mode: "library", trackId: t.id } })}>{t.title} <span className="text-xs text-muted-foreground">· {t.bpm} bpm</span></Choice>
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
                <Choice active={music.mode === "upload" && music.clientTrackId === t.id} onClick={() => void save({ ...settings, music: { mode: "upload", clientTrackId: t.id } })}>{t.title}</Choice>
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
                  <Button size="sm" disabled={!upload.rights || state === "saving"} onClick={() => void sendMusic()}>Enviar e usar</Button>
                </>
              ) : null}
            </div>
          </div>
        ) : null}

        {music.mode !== "none" ? (
          <label className="flex items-center gap-3 text-sm text-foreground">Volume da música
            <input type="range" min={-12} max={6} step={1} value={settings.musicGainDb ?? 0} onChange={(e) => setSettings({ ...settings, musicGainDb: Number(e.target.value) })} onMouseUp={() => void save(settings)} onTouchEnd={() => void save(settings)} onKeyUp={() => void save(settings)} />
            <span className="w-14 text-xs tabular-nums text-muted-foreground">{(settings.musicGainDb ?? 0) > 0 ? "+" : ""}{settings.musicGainDb ?? 0} dB</span>
          </label>
        ) : null}
        {settings.narration !== "off" && music.mode !== "none" ? <p className="text-xs text-muted-foreground">A música abaixa sozinha enquanto a voz fala e volta nas pausas.</p> : null}
      </section>

      <p className="text-xs text-muted-foreground" aria-live="polite">{state === "saving" ? "Salvando…" : state === "saved" ? "Salvo." : error ?? ""}</p>
    </div>
  );
}
