/**
 * Dependências REAIS do fechamento programático (voz tratada, trilha composta/biblioteca/cliente com ducking,
 * master −14 LUFS, escuta da mix final). Uma só montagem para o worker e para a ferramenta isolada de prova.
 */
import { mkdir, readFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import type { FinishDeps } from "../../application/video-editing/programmatic/programmatic-finish.js";
import type { ObjectStoragePort } from "../../application/ports/object-storage.port.js";
import { transcriptWords, type Transcript } from "../../application/video-editing/transcript-tools.js";
import { alignScriptToAsr } from "../../application/video-editing/word-alignment.js";
import { SPEECH_ALIAS } from "../../application/video-editing/pronunciation-check.js";
import { classifyObjectKeyOwner } from "../../shared/utils/object-url-signing.js";
import { runFfmpegCapture } from "./ffmpeg-media-analysis.js";
import { envelopeCorrelation, masterAudio, processVoice, stripAudio } from "./audio-master.js";
import { composeScoreFile } from "./score-composer.js";
import { renderMusicBed, speechIntervals } from "./music-bed.js";
import { sfxFile } from "./sfx-library.js";
import { measureAudio } from "./audio-measures.js";

export const MUSIC_LIBRARY_DIR = resolve(process.env.VIDEO_PROGRAMMATIC_MUSIC_DIR?.trim() || join(process.cwd(), "assets", "music-library"));
let catalogCache: { id: string; file: string; license: string }[] | undefined;
export async function musicCatalog(dir = MUSIC_LIBRARY_DIR) {
  if (!catalogCache) { try { catalogCache = (JSON.parse(await readFile(join(dir, "catalog.json"), "utf8")) as { tracks: { id: string; file: string; license: string }[] }).tracks; } catch { catalogCache = []; } }
  return catalogCache;
}

/** Chave de música do cliente aceita: SÓ da mesma empresa e no formato gravado pela rota de envio. */
export function isOwnClientMusicKey(key: string, owner: { tenantId: string; workspaceId: string }): boolean {
  const k = classifyObjectKeyOwner(key);
  return k?.kind === "workspace" && k.tenantId === owner.tenantId && k.workspaceId === owner.workspaceId && /\/client-music-[a-f0-9]{12,}\.(mp3|wav|m4a)$/.test(key);
}

export function buildProgrammaticFinishDeps(input: { storage?: Pick<ObjectStoragePort, "getFile">; transcriber?: { transcribe(file: string, workDir: string): Promise<Transcript> }; musicDir?: string }): FinishDeps {
  const musicDir = input.musicDir ?? MUSIC_LIBRARY_DIR;
  return {
    extractVoice: async (video, output) => (await runFfmpegCapture(["-y", "-i", video, "-map", "0:a:0", "-ac", "1", "-ar", "48000", "-c:a", "pcm_s16le", output], { timeoutMs: 60_000 })).exitCode === 0,
    processVoice,
    composeScore: async ({ output, seconds, mood, cuts, speech }) => {
      const marks = [0, ...cuts.filter((c) => c > 0.3 && c < seconds - 0.3)];
      const events = [{ at: 0.02, kind: "hit" as const, strength: 0.8 }, ...marks.slice(1).map((at) => ({ at, kind: "whoosh" as const, strength: 0.5 })), { at: Math.max(0, seconds - 2.2), kind: "logo" as const, strength: 0.9 }];
      const sections = marks.map((at, i) => ({ from: at, to: marks[i + 1] ?? seconds, energy: i === 0 ? 0.55 : 0.5 + 0.3 * (i / marks.length), kind: i === 0 ? "intro" : i === marks.length - 1 ? "outro" : "body" }));
      await composeScoreFile(output, { bpm: mood === "pop" ? 118 : mood === "elegant" ? 92 : 104, seconds, mood, sections, events, tailSeconds: 0.3, seed: 7, ...(speech.length ? { duck: { intervals: speech, depthDb: 11 } } : {}) });
    },
    resolveMusic: async (choice, owner, destination) => {
      if (choice.mode === "library" && choice.trackId) {
        const track = (await musicCatalog(musicDir)).find((t) => t.id === choice.trackId);
        return track ? { file: join(musicDir, track.file), license: track.license } : null;
      }
      if (choice.mode === "upload" && choice.objectKey && input.storage?.getFile) {
        if (!isOwnClientMusicKey(choice.objectKey, owner)) return null;
        await mkdir(destination, { recursive: true });
        const target = join(destination, basename(choice.objectKey));
        await input.storage.getFile({ key: choice.objectKey, destinationPath: target });
        return { file: target, license: choice.license ?? "música do cliente (direitos confirmados pelo cliente no envio)" };
      }
      return null;
    },
    musicBed: async ({ music, seconds, output, speech, offsetDb, startAt }) => { await renderMusicBed({ music, seconds, output, duck: { intervals: speech, depthDb: 11 }, offsetDb, ...(startAt ? { startAt } : {}) }); },
    mixSfx: async ({ bed, events, seconds, output, dir }) => {
      // Cada efeito atrasado até o seu instante e somado à trilha (amix sem normalizar: a trilha mantém o nível).
      // Um arquivo por TIPO (gerado uma vez), reutilizado por todos os efeitos daquele tipo.
      const byKind = new Map<string, string>();
      for (const kind of new Set(events.map((e) => e.kind))) byKind.set(kind, await sfxFile(dir, kind));
      const files = events.map((e) => byKind.get(e.kind)!);
      const inputs = files.flatMap((f) => ["-i", f]);
      const chains = events.map((e, i) => `[${i + 1}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=${(e.gainDb ?? -6).toFixed(1)}dB,adelay=${Math.round(e.at * 1000)}|${Math.round(e.at * 1000)}[s${i}]`);
      const mix = `[0:a]${events.map((_, i) => `[s${i}]`).join("")}amix=inputs=${events.length + 1}:normalize=0:duration=first[m]`;
      const r = await runFfmpegCapture(["-y", "-i", bed, ...inputs, "-filter_complex", [...chains, mix].join(";"), "-map", "[m]", "-t", String(seconds), "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", output], { timeoutMs: 120_000 });
      if (r.exitCode !== 0) throw new Error(`efeitos sonoros não aplicados: ${r.stderr.slice(-300)}`);
    },
    master: async ({ video, music, voice, output }) => {
      if (!music && !voice) throw new Error("master sem trilha e sem voz: use stripAudio");
      if (!music) {
        const silent = `${output}.silencio.wav`;
        await runFfmpegCapture(["-y", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", "120", silent], { timeoutMs: 60_000 });
        return masterAudio({ video, music: silent, voice, output });
      }
      return masterAudio({ video, music, ...(voice ? { voice } : {}), output });
    },
    stripAudio,
    audioTracks: async (file) => {
      const r = await runFfmpegCapture(["-i", file], { timeoutMs: 30_000 });
      return (r.stderr.match(/Stream #\d+:\d+(?:\[[^\]]*\])?(?:\([^)]*\))?: Audio:/g) ?? []).length;
    },
    leak: envelopeCorrelation,
    ...(input.transcriber ? {
      hear: async (video: string) => {
        const wav = `${video}.ouvido.wav`;
        await runFfmpegCapture(["-y", "-i", video, "-vn", "-ac", "1", "-ar", "16000", wav], { timeoutMs: 60_000 });
        return transcriptWords(await input.transcriber!.transcribe(wav, dirname(wav))).map((w) => ({ word: w.word, start: w.start, end: w.end }));
      },
    } : {}),
    coverage: (script, heard) => alignScriptToAsr(script, heard, SPEECH_ALIAS).coverage,
    measureAudio,
    speechIntervals,
  };
}
