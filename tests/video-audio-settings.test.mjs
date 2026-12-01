// F3 — áudio do vídeo por ideia: validação, decisão automática, música do cliente (direitos + bytes) e isolamento.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Fastify from "fastify";
import { startTestPostgres } from "./helpers/pglite-test-db.mjs";
import { parseVideoAudioSettings, resolveAudio, DEFAULT_AUDIO_SETTINGS, VOICES } from "../dist/domain/video-editing/video-audio-settings.js";
import { registerVideoAudioRoutes, PostgresVideoAudioRepository, InMemoryVideoAudioRepository, sniffAudio } from "../dist/interfaces/api/routes/v1/video-audio.route.js";

test("configuração: padrões automáticos, validação e decisão sem perguntar", () => {
  assert.deepEqual(parseVideoAudioSettings({}), { narration: "auto", voice: "auto", music: { mode: "auto" } });
  assert.throws(() => parseVideoAudioSettings({ voice: "xx" }), /Voz/);
  assert.throws(() => parseVideoAudioSettings({ music: { mode: "library" } }), /biblioteca/);
  assert.throws(() => parseVideoAudioSettings({ musicGainDb: 20 }), /Volume/);
  assert.equal(parseVideoAudioSettings({ musicGainDb: -3.3 }).musicGainDb, -3.5);
  assert.equal(resolveAudio(DEFAULT_AUDIO_SETTINGS, { hasRecordedSpeech: true, ideaId: "a" }).narration, false, "fala gravada: sem locução por cima");
  assert.equal(resolveAudio(DEFAULT_AUDIO_SETTINGS, { hasRecordedSpeech: false, ideaId: "a" }).narration, true);
  assert.equal(resolveAudio({ ...DEFAULT_AUDIO_SETTINGS, voice: "pm_santa" }, { hasRecordedSpeech: false, ideaId: "a" }).voice, "pm_santa");
  const tech = new Set(["x1", "x2", "x3", "x4", "x5", "x6"].map((id) => resolveAudio(DEFAULT_AUDIO_SETTINGS, { hasRecordedSpeech: false, tone: "tecnologia direta", ideaId: id }).voice));
  assert.ok([...tech].every((v) => v === "pm_alex" || v === "pf_dora"), "tom técnico: Alex/Dora");
  assert.ok(VOICES.every((v) => /Apache-2\.0/.test(v.license)), "toda voz do catálogo tem licença comercial registrada");
});

test("tipo de áudio pelos bytes (não pela extensão)", () => {
  assert.equal(sniffAudio(Buffer.from("ID3\x04\x00\x00\x00\x00\x00\x00\x00\x00", "latin1"))?.ext, "mp3");
  assert.equal(sniffAudio(Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WAVE")]))?.ext, "wav");
  assert.equal(sniffAudio(Buffer.concat([Buffer.alloc(4), Buffer.from("ftypM4A ")]))?.ext, "m4a");
  assert.equal(sniffAudio(Buffer.from("<html><script>alert(1)</script>")), undefined);
});

async function appWith(repository) {
  const ideas = { "idea-v": { id: "idea-v", format: "video" }, "idea-i": { id: "idea-i", format: "single_image" } };
  const stored = new Map();
  const app = Fastify();
  app.decorateRequest("zunoContext", null);
  app.addHook("onRequest", async (req) => { req.zunoContext = { principal: { userId: "u1", tenantId: req.headers["x-tenant"] ?? "tenant-a", role: "owner" } }; });
  app.setErrorHandler((e, _req, reply) => reply.status(e.statusCode ?? 500).send({ error: e.message }));
  await registerVideoAudioRoutes(app, {
    repository,
    editorialIdeaRepository: { get: async (ws, id) => (ws === "ws-a" ? ideas[id] : undefined) },
    workspaceRepository: { getById: async (id) => ({ id, tenantId: id === "ws-a" ? "tenant-a" : "tenant-b" }), findById: async (id) => ({ id, tenantId: id === "ws-a" ? "tenant-a" : "tenant-b" }) },
    objectStorage: { put: async ({ key, body }) => { stored.set(key, body); }, resolvePublicUrl: (k) => `https://api.example/uploads/${k}` },
    assetsDir: "/nao-existe",
  });
  return { app, stored };
}

for (const kind of ["memória", "postgres"]) {
  test(`rotas (${kind}): ideia de vídeo, música do cliente com direitos, empresa alheia bloqueada`, async () => {
    let pg;
    let repository = new InMemoryVideoAudioRepository();
    if (kind === "postgres") {
      pg = await startTestPostgres();
      await pg.pool.query("create table workspaces (id text primary key); create table editorial_ideas (id text primary key); insert into workspaces values ('ws-a'),('ws-b'); insert into editorial_ideas values ('idea-v'),('idea-i');");
      await pg.pool.query(readFileSync(new URL("../db/migrations/0214_video_audio_settings.sql", import.meta.url), "utf8"));
      repository = new PostgresVideoAudioRepository(pg.pool);
    }
    const { app, stored } = await appWith(repository);
    try {
      const get = await app.inject({ method: "GET", url: "/editorial-ideas/idea-v/video-audio?workspaceId=ws-a" });
      assert.equal(get.statusCode, 200); assert.equal(get.json().data.custom, false);
      assert.equal((await app.inject({ method: "PUT", url: "/editorial-ideas/idea-i/video-audio", payload: { workspaceId: "ws-a", settings: {} } })).statusCode, 400, "pauta de imagem não tem áudio");
      const mp3 = Buffer.concat([Buffer.from("ID3\x04\x00\x00\x00\x00\x00\x00", "latin1"), Buffer.alloc(5000, 1)]).toString("base64");
      assert.equal((await app.inject({ method: "POST", url: "/video-audio/client-music", payload: { workspaceId: "ws-a", title: "Hino", data: mp3 } })).statusCode, 400, "sem confirmar direitos não envia");
      assert.equal((await app.inject({ method: "POST", url: "/video-audio/client-music", payload: { workspaceId: "ws-a", title: "x", data: Buffer.alloc(5000, 60).toString("base64"), rightsConfirmed: true } })).statusCode, 400, "não é áudio");
      const up = await app.inject({ method: "POST", url: "/video-audio/client-music", payload: { workspaceId: "ws-a", title: "Hino", data: mp3, rightsConfirmed: true } });
      assert.equal(up.statusCode, 200, up.body);
      const track = up.json().data;
      assert.match([...stored.keys()][0], /^tenant-a\/ws-a\/client-music-[a-f0-9]{24}\.mp3$/);
      const put = await app.inject({ method: "PUT", url: "/editorial-ideas/idea-v/video-audio", payload: { workspaceId: "ws-a", settings: { narration: "on", voice: "pm_alex", music: { mode: "upload", clientTrackId: track.id } } } });
      assert.equal(put.statusCode, 200, put.body);
      assert.equal((await app.inject({ method: "GET", url: "/editorial-ideas/idea-v/video-audio?workspaceId=ws-a" })).json().data.settings.music.clientTrackId, track.id);
      // outra empresa: não vê a ideia, a música, nem consegue usar o id da música
      assert.equal((await app.inject({ method: "GET", url: "/video-audio/catalog?workspaceId=ws-a", headers: { "x-tenant": "tenant-b" } })).statusCode >= 400, true);
      const other = await app.inject({ method: "PUT", url: "/editorial-ideas/idea-v/video-audio", headers: { "x-tenant": "tenant-b" }, payload: { workspaceId: "ws-b", settings: { music: { mode: "upload", clientTrackId: track.id } } } });
      assert.equal(other.statusCode, 404, "ideia de outra empresa");
      assert.equal((await app.inject({ method: "PUT", url: "/editorial-ideas/idea-v/video-audio", payload: { workspaceId: "ws-a", settings: { music: { mode: "upload", clientTrackId: "cmus_naoexiste" } } } })).statusCode, 400);
      assert.equal((await app.inject({ method: "GET", url: "/video-audio/preview/voice/..%2F..%2Fetc" })).statusCode, 404, "prévia só por id do catálogo");
    } finally { await app.close(); await pg?.stop(); }
  });
}
