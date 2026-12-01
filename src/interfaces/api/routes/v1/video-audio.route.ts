/**
 * F3 — Áudio do vídeo no Bolsão: configuração por ideia (narração, voz, música), catálogo com prévias de voz e de
 * música (ouvir antes de escolher) e músicas enviadas pelo cliente (com confirmação de direitos). Sempre por empresa.
 */
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { ObjectStoragePort } from "../../../../application/ports/object-storage.port.js";
import type { EditorialIdeaRepositoryPort } from "../../../../application/ports/editorial-idea-repository.port.js";
import type { WorkspaceRepositoryPort } from "../../../../application/ports/workspace-repository.port.js";
import { DEFAULT_AUDIO_SETTINGS, parseVideoAudioSettings, VideoAudioSettingsError, VOICES, type VideoAudioSettings } from "../../../../domain/video-editing/video-audio-settings.js";
import { OBJECT_URL_TTL, signOwnedUrl } from "../../../../shared/utils/object-url-signing.js";
import { NotFoundError, ValidationError } from "../../http/app-error.js";
import { requirePermission } from "../../http/require-principal.js";
import { successEnvelope } from "../../http/response-envelope.js";
import { assertWorkspaceBelongsToTenant } from "./workspace-ownership.js";

export type ClientMusicTrack = { id: string; tenantId: string; workspaceId: string; objectKey: string; title: string; contentType: string; sizeBytes: number; sha256: string; rightsStatement: string; rightsConfirmedBy: string; rightsConfirmedAt: string; createdAt: string };
export interface VideoAudioRepository {
  getSettings(tenantId: string, workspaceId: string, ideaId: string): Promise<VideoAudioSettings | undefined>;
  putSettings(tenantId: string, workspaceId: string, ideaId: string, settings: VideoAudioSettings, userId: string): Promise<void>;
  listTracks(tenantId: string, workspaceId: string): Promise<ClientMusicTrack[]>;
  addTrack(track: ClientMusicTrack): Promise<ClientMusicTrack>;
  deleteTrack(tenantId: string, workspaceId: string, id: string): Promise<boolean>;
}

export class PostgresVideoAudioRepository implements VideoAudioRepository {
  constructor(private readonly pool: pg.Pool) {}
  async getSettings(t: string, w: string, i: string) { return (await this.pool.query<{ settings: VideoAudioSettings }>("select settings from video_idea_audio_settings where tenant_id=$1 and workspace_id=$2 and idea_id=$3", [t, w, i])).rows[0]?.settings; }
  async putSettings(t: string, w: string, i: string, s: VideoAudioSettings, u: string) {
    await this.pool.query(`insert into video_idea_audio_settings (tenant_id, workspace_id, idea_id, settings, updated_by) values ($1,$2,$3,$4::jsonb,$5)
      on conflict (workspace_id, idea_id) do update set settings=excluded.settings, updated_by=excluded.updated_by, updated_at=now() where video_idea_audio_settings.tenant_id=excluded.tenant_id`, [t, w, i, JSON.stringify(s), u]);
  }
  async listTracks(t: string, w: string) {
    const r = await this.pool.query("select * from client_music_tracks where tenant_id=$1 and workspace_id=$2 and deleted_at is null order by created_at desc limit 50", [t, w]);
    return r.rows.map((x: Record<string, unknown>) => ({ id: x.id as string, tenantId: x.tenant_id as string, workspaceId: x.workspace_id as string, objectKey: x.object_key as string, title: x.title as string, contentType: x.content_type as string, sizeBytes: x.size_bytes as number, sha256: x.sha256 as string, rightsStatement: x.rights_statement as string, rightsConfirmedBy: x.rights_confirmed_by as string, rightsConfirmedAt: (x.rights_confirmed_at as Date).toISOString(), createdAt: (x.created_at as Date).toISOString() }));
  }
  async addTrack(k: ClientMusicTrack) {
    await this.pool.query(`insert into client_music_tracks (id, tenant_id, workspace_id, object_key, title, content_type, size_bytes, sha256, rights_statement, rights_confirmed_by, rights_confirmed_at)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict do nothing`, [k.id, k.tenantId, k.workspaceId, k.objectKey, k.title, k.contentType, k.sizeBytes, k.sha256, k.rightsStatement, k.rightsConfirmedBy, k.rightsConfirmedAt]);
    return k;
  }
  async deleteTrack(t: string, w: string, id: string) { return ((await this.pool.query("update client_music_tracks set deleted_at=now() where tenant_id=$1 and workspace_id=$2 and id=$3 and deleted_at is null", [t, w, id])).rowCount ?? 0) > 0; }
}

export class InMemoryVideoAudioRepository implements VideoAudioRepository {
  private settings = new Map<string, VideoAudioSettings>();
  private tracks: ClientMusicTrack[] = [];
  async getSettings(t: string, w: string, i: string) { return this.settings.get(`${t}|${w}|${i}`); }
  async putSettings(t: string, w: string, i: string, s: VideoAudioSettings) { this.settings.set(`${t}|${w}|${i}`, s); }
  async listTracks(t: string, w: string) { return this.tracks.filter((k) => k.tenantId === t && k.workspaceId === w); }
  async addTrack(k: ClientMusicTrack) { if (!this.tracks.some((x) => x.workspaceId === k.workspaceId && x.sha256 === k.sha256)) this.tracks.push(k); return k; }
  async deleteTrack(t: string, w: string, id: string) { const n = this.tracks.length; this.tracks = this.tracks.filter((k) => !(k.tenantId === t && k.workspaceId === w && k.id === id)); return this.tracks.length < n; }
}

export type MusicCatalogTrack = { id: string; title: string; mood: string; bpm: number; seconds: number; file: string; preview: string; license: string };
export type VideoAudioRoutesDeps = {
  repository: VideoAudioRepository;
  editorialIdeaRepository: EditorialIdeaRepositoryPort;
  workspaceRepository: WorkspaceRepositoryPort;
  objectStorage: ObjectStoragePort;
  /** Pasta com catalog.json + prévias (biblioteca original Vorix) e voice-previews/. */
  assetsDir?: string;
  now?: () => Date;
  /** Mesma ativação gradual do motor de vídeo (VIDEO_ENGINE_WORKSPACES): fora dela o áudio do vídeo não existe. */
  isEnabled?: (workspaceId: string) => boolean;
};

export const RIGHTS_STATEMENT = "Confirmo que a empresa tem os direitos de uso comercial desta música em anúncios e redes sociais (Instagram, Facebook, TikTok e YouTube), e que ela pode ser usada pela Vorix para produzir os vídeos desta empresa.";
const MAX_MUSIC_BYTES = 15 * 1024 * 1024;

/** Tipo de áudio pelos BYTES (não pela extensão declarada). */
export function sniffAudio(bytes: Buffer): { contentType: "audio/mpeg" | "audio/wav" | "audio/mp4"; ext: "mp3" | "wav" | "m4a" } | undefined {
  if (bytes.length < 12) return undefined;
  if (bytes.subarray(0, 3).toString("latin1") === "ID3" || (bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0)) return { contentType: "audio/mpeg", ext: "mp3" };
  if (bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WAVE") return { contentType: "audio/wav", ext: "wav" };
  if (bytes.subarray(4, 8).toString("latin1") === "ftyp" && /M4A|mp42|isom|M4B/.test(bytes.subarray(8, 12).toString("latin1"))) return { contentType: "audio/mp4", ext: "m4a" };
  return undefined;
}

export async function registerVideoAudioRoutes(app: FastifyInstance, deps: VideoAudioRoutesDeps): Promise<void> {
  const assets = resolve(deps.assetsDir ?? join(process.cwd(), "assets"));
  const now = deps.now ?? (() => new Date());
  const scopeOf = async (request: Parameters<typeof requirePermission>[0], permission: Parameters<typeof requirePermission>[1], workspaceId: unknown) => {
    if (typeof workspaceId !== "string" || !workspaceId) throw new ValidationError("workspaceId obrigatório.");
    const principal = requirePermission(request, permission);
    await assertWorkspaceBelongsToTenant(deps.workspaceRepository, { tenantId: principal.tenantId, workspaceId });
    return { principal, tenantId: principal.tenantId, workspaceId };
  };
  const enabled = (workspaceId: string) => (deps.isEnabled ? deps.isEnabled(workspaceId) : true);
  /** Escrita e leitura das configurações SÓ onde o motor de vídeo está ativo (empresas de teste até a homologação). */
  const enabledScope = async (...args: Parameters<typeof scopeOf>) => {
    const s = await scopeOf(...args);
    if (!enabled(s.workspaceId)) throw new NotFoundError("Áudio do vídeo indisponível nesta empresa.");
    return s;
  };
  let catalogCache: MusicCatalogTrack[] | undefined;
  const catalog = async () => {
    if (!catalogCache) { try { catalogCache = (JSON.parse(await readFile(join(assets, "music-library", "catalog.json"), "utf8")) as { tracks: MusicCatalogTrack[] }).tracks; } catch { catalogCache = []; } }
    return catalogCache;
  };
  const trackView = (k: ClientMusicTrack) => ({ id: k.id, title: k.title, contentType: k.contentType, sizeBytes: k.sizeBytes, rightsConfirmedAt: k.rightsConfirmedAt, previewUrl: signOwnedUrl(deps.objectStorage.resolvePublicUrl(k.objectKey), OBJECT_URL_TTL.preview) });

  app.get("/video-audio/catalog", async (request) => {
    const s = await scopeOf(request, "asset:read", (request.query as { workspaceId?: string }).workspaceId);
    if (!enabled(s.workspaceId)) return successEnvelope({ enabled: false, voices: [], music: [], clientTracks: [], rightsStatement: RIGHTS_STATEMENT });
    const music = await catalog();
    return successEnvelope({
      enabled: true,
      voices: VOICES.map((v) => ({ ...v, previewUrl: `/v1/video-audio/preview/voice/${v.id}` })),
      music: music.map((t) => ({ id: t.id, title: t.title, mood: t.mood, bpm: t.bpm, seconds: t.seconds, license: t.license, previewUrl: `/v1/video-audio/preview/music/${t.id}` })),
      clientTracks: (await deps.repository.listTracks(s.tenantId, s.workspaceId)).map(trackView),
      rightsStatement: RIGHTS_STATEMENT,
    }, request.id);
  });

  // Prévias (arquivos fixos da Vorix): só ids do catálogo, nunca um caminho vindo da requisição.
  app.get("/video-audio/preview/:kind/:id", async (request, reply) => {
    requirePermission(request, "asset:read");
    const { kind, id } = request.params as { kind: string; id: string };
    let file: string | undefined;
    if (kind === "voice" && VOICES.some((v) => v.id === id)) file = join(assets, "voice-previews", `${id}.mp3`);
    if (kind === "music") { const t = (await catalog()).find((x) => x.id === id); if (t) file = join(assets, "music-library", t.preview); }
    if (!file || !existsSync(file)) throw new NotFoundError("Prévia não encontrada.");
    return reply.header("content-type", "audio/mpeg").header("cache-control", "private, max-age=86400").send(createReadStream(file));
  });

  app.get("/editorial-ideas/:id/video-audio", async (request) => {
    const s = await enabledScope(request, "asset:read", (request.query as { workspaceId?: string }).workspaceId);
    const { id } = request.params as { id: string };
    const idea = await deps.editorialIdeaRepository.get(s.workspaceId, id);
    if (!idea) throw new NotFoundError("Pauta não encontrada neste workspace.");
    const saved = await deps.repository.getSettings(s.tenantId, s.workspaceId, id);
    return successEnvelope({ settings: saved ?? DEFAULT_AUDIO_SETTINGS, custom: Boolean(saved) }, request.id);
  });

  app.put("/editorial-ideas/:id/video-audio", async (request) => {
    const body = (request.body ?? {}) as { workspaceId?: string; settings?: unknown };
    const s = await enabledScope(request, "asset:update", body.workspaceId);
    const { id } = request.params as { id: string };
    const idea = await deps.editorialIdeaRepository.get(s.workspaceId, id);
    if (!idea) throw new NotFoundError("Pauta não encontrada neste workspace.");
    if (idea.format !== "video") throw new ValidationError("Áudio só se aplica a pautas de vídeo.");
    let settings: VideoAudioSettings;
    try { settings = parseVideoAudioSettings(body.settings); } catch (e) { throw new ValidationError(e instanceof VideoAudioSettingsError ? e.message : "Configuração de áudio inválida."); }
    if (settings.music.mode === "library" && !(await catalog()).some((t) => t.id === settings.music.trackId)) throw new ValidationError("Faixa da biblioteca não encontrada.");
    if (settings.music.mode === "upload" && !(await deps.repository.listTracks(s.tenantId, s.workspaceId)).some((k) => k.id === settings.music.clientTrackId)) throw new ValidationError("Música enviada não encontrada nesta empresa.");
    await deps.repository.putSettings(s.tenantId, s.workspaceId, id, settings, s.principal.userId);
    return successEnvelope({ settings, custom: true }, request.id);
  });

  app.post("/video-audio/client-music", { bodyLimit: 22 * 1024 * 1024 }, async (request) => {
    const body = (request.body ?? {}) as { workspaceId?: string; title?: string; data?: string; rightsConfirmed?: boolean };
    const s = await enabledScope(request, "asset:update", body.workspaceId);
    if (body.rightsConfirmed !== true) throw new ValidationError("Confirme os direitos de uso comercial da música para enviar.");
    const title = String(body.title ?? "").trim().slice(0, 80);
    if (!title) throw new ValidationError("Dê um nome à música.");
    if (typeof body.data !== "string") throw new ValidationError("Arquivo ausente.");
    const bytes = Buffer.from(body.data, "base64");
    if (bytes.length < 1000 || bytes.length > MAX_MUSIC_BYTES) throw new ValidationError("A música precisa ter até 15 MB.");
    const kind = sniffAudio(bytes);
    if (!kind) throw new ValidationError("Envie MP3, WAV ou M4A.");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const existing = (await deps.repository.listTracks(s.tenantId, s.workspaceId)).find((k) => k.sha256 === sha256);
    if (existing) return successEnvelope(trackView(existing), request.id);
    // Chave de 3 níveis da EMPRESA: o worker só aceita client-music-<hash> do mesmo workspace.
    const objectKey = `${s.tenantId}/${s.workspaceId}/client-music-${sha256.slice(0, 24)}.${kind.ext}`;
    await deps.objectStorage.put({ key: objectKey, body: bytes, contentType: kind.contentType });
    const at = now().toISOString();
    const track = await deps.repository.addTrack({ id: `cmus_${randomUUID().replace(/-/g, "").slice(0, 20)}`, tenantId: s.tenantId, workspaceId: s.workspaceId, objectKey, title, contentType: kind.contentType, sizeBytes: bytes.length, sha256, rightsStatement: RIGHTS_STATEMENT, rightsConfirmedBy: s.principal.userId, rightsConfirmedAt: at, createdAt: at });
    return successEnvelope(trackView(track), request.id);
  });

  app.delete("/video-audio/client-music/:id", async (request) => {
    const s = await enabledScope(request, "asset:update", (request.query as { workspaceId?: string }).workspaceId);
    const { id } = request.params as { id: string };
    if (!(await deps.repository.deleteTrack(s.tenantId, s.workspaceId, id))) throw new NotFoundError("Música não encontrada nesta empresa.");
    return successEnvelope({ deleted: true }, request.id);
  });
}
