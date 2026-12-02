import { InMemoryWorkspaceRepository } from "../dist/infrastructure/storage/in-memory-workspace-repository.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { buildApp } from "../dist/interfaces/api/app.js";
import { loadApiConfig } from "../dist/interfaces/api/config/api-config.js";
import { isPrincipalAuthorizedForRequest } from "../dist/interfaces/api/middleware/auth.middleware.js";
import { JsonWebTokenJwtAdapter } from "../dist/infrastructure/auth/jsonwebtoken-jwt-adapter.js";
import { JwtAuthAdapter } from "../dist/infrastructure/auth/jwt-auth-adapter.js";
import { LocalInboxMediaStorage } from "../dist/infrastructure/storage/local-inbox-media-storage.js";

/**
 * Fase 10 (Pre-Pilot Hardening) — fecha os riscos residuais documentados em
 * `docs/vorix-visual-qa-producao-fechamento.md`: (1) `GET /v1/inbox/status` sempre disponível,
 * nunca 404, mesmo com o módulo desligado; (2) o access token de sessão nunca mais autentica via
 * querystring — só um token de curtíssima duração e escopo único (`purpose: "inbox_stream"`,
 * emitido por `POST /v1/inbox/stream-token`), e só na própria rota de stream.
 *
 * Usa um `JsonWebTokenJwtAdapter` REAL (não o `fakeAuthPortFor` das outras suítes de Inbox) —
 * testar assinatura/expiração/purpose de verdade exige um JWT de verdade, não um dublê que
 * autentica sem olhar o token.
 */

const TEST_SECRET = "test-secret-fase10-pre-pilot-hardening";

function testJwtPort() {
  return new JsonWebTokenJwtAdapter(TEST_SECRET);
}

async function buildRealJwtTestApp({ conversationsModuleEnabled, inboxMediaStorage }) {
  const jwt = testJwtPort();
  const config = loadApiConfig({ ZUNO_LOG_LEVEL: "silent", AUTH_MODE: "noop", CONVERSATIONS_MODULE_ENABLED: String(conversationsModuleEnabled) });
  const app = await buildApp({
    config,
    // `app.js` registra um hook `onClose` que chama `container.identity.pool.end()` sempre que
    // `container.identity` existe — precisa de um pool (mesmo que fake/no-op) pra não quebrar o
    // `app.close()` no fim de cada teste; nenhum destes testes toca Postgres de verdade.
    // `inboxMediaStorage` PRECISA ser passado aqui (nunca reatribuído em `app.zunoContainer` depois
    // do boot) — `registerInboxRoutes` captura a referência uma única vez ao montar as rotas.
    container: { workspaceRepository: new InMemoryWorkspaceRepository({ idGenerator: () => "ws-1" }), authPort: new JwtAuthAdapter(jwt), identity: { jwt, platformBillingRepository: { getTenantControls: async () => undefined }, pool: { end: async () => {} } }, ...(inboxMediaStorage ? { inboxMediaStorage } : {}) },
  });
  return { app, jwt };
}

function accessPayload({ tenantId = "tenant-hardening", role = "admin", userId = "user-hardening" } = {}) {
  return { userId, tenantId, role, sessionId: "session-hardening", isPlatformAdmin: false };
}

// ------------------------------------------------------------------------------------------
// GET /inbox/status — sempre disponível
// ------------------------------------------------------------------------------------------

test("GET /v1/inbox/status responde 200 com enabled:true quando o módulo está ligado", async () => {
  const { app, jwt } = await buildRealJwtTestApp({ conversationsModuleEnabled: true });
  const token = jwt.sign(accessPayload(), 3600);
  const response = await app.inject({ method: "GET", url: "/v1/inbox/status", headers: { authorization: `Bearer ${token}` } });
  assert.equal(response.statusCode, 200);
  assert.equal(JSON.parse(response.body).data.enabled, true);
  await app.close();
});

test("GET /v1/inbox/status responde 200 com enabled:false quando o módulo está desligado — NUNCA 404", async () => {
  const { app, jwt } = await buildRealJwtTestApp({ conversationsModuleEnabled: false });
  const token = jwt.sign(accessPayload(), 3600);
  const response = await app.inject({ method: "GET", url: "/v1/inbox/status", headers: { authorization: `Bearer ${token}` } });
  assert.equal(response.statusCode, 200, "o sinal de feature flag precisa existir mesmo com o módulo desligado, nunca 404");
  assert.equal(JSON.parse(response.body).data.enabled, false);

  // Confirma que o resto de /v1/inbox/* continua genuinamente ausente (comportamento antigo,
  // preservado) — só /status é a exceção deliberada.
  const conversations = await app.inject({ method: "GET", url: "/v1/inbox/conversations?workspaceId=ws-1", headers: { authorization: `Bearer ${token}` } });
  assert.equal(conversations.statusCode, 404);
  await app.close();
});

test("GET /v1/inbox/status exige autenticação (401 sem token)", async () => {
  const { app } = await buildRealJwtTestApp({ conversationsModuleEnabled: false });
  const response = await app.inject({ method: "GET", url: "/v1/inbox/status" });
  assert.equal(response.statusCode, 401);
  await app.close();
});

// ------------------------------------------------------------------------------------------
// POST /inbox/stream-token — mint do token de curta duração
// ------------------------------------------------------------------------------------------

test("POST /v1/inbox/stream-token emite um token de escopo único, autenticado normalmente por header", async () => {
  const { app, jwt } = await buildRealJwtTestApp({ conversationsModuleEnabled: true });
  const accessToken = jwt.sign(accessPayload(), 3600);
  const response = await app.inject({ method: "POST", url: "/v1/inbox/stream-token", headers: { authorization: `Bearer ${accessToken}` } });
  assert.equal(response.statusCode, 200);
  const body = JSON.parse(response.body).data;
  assert.ok(typeof body.streamToken === "string" && body.streamToken.length > 0);
  assert.equal(body.expiresIn, 60);

  const verified = jwt.verify(body.streamToken);
  assert.equal(verified.valid, true);
  assert.equal(verified.payload.purpose, "inbox_stream", "o token emitido precisa carregar purpose=inbox_stream");
  assert.equal(verified.payload.tenantId, "tenant-hardening");
  await app.close();
});

test("POST /v1/inbox/stream-token exige autenticação (401 sem token)", async () => {
  const { app } = await buildRealJwtTestApp({ conversationsModuleEnabled: true });
  const response = await app.inject({ method: "POST", url: "/v1/inbox/stream-token" });
  assert.equal(response.statusCode, 401);
  await app.close();
});

// ------------------------------------------------------------------------------------------
// GET /inbox/stream — o access token normal NUNCA mais autentica via querystring
// ------------------------------------------------------------------------------------------

test("GET /v1/inbox/stream com o access token NORMAL na querystring (?stream_token=) é rejeitado — nunca mais aceita o token de sessão ali", async () => {
  const { app, jwt } = await buildRealJwtTestApp({ conversationsModuleEnabled: true });
  const accessToken = jwt.sign(accessPayload(), 3600); // sem purpose — token de sessão normal
  const response = await app.inject({ method: "GET", url: `/v1/inbox/stream?workspaceId=ws-1&stream_token=${accessToken}` });
  assert.equal(response.statusCode, 401, "access token normal na querystring precisa ser recusado, mesmo na rota de stream");
  await app.close();
});

test("GET /v1/inbox/stream com um stream_token EXPIRADO é rejeitado", async () => {
  const { app, jwt } = await buildRealJwtTestApp({ conversationsModuleEnabled: true });
  const expiredStreamToken = jwt.sign({ ...accessPayload(), purpose: "inbox_stream" }, -10); // já expirado
  const response = await app.inject({ method: "GET", url: `/v1/inbox/stream?workspaceId=ws-1&stream_token=${expiredStreamToken}` });
  assert.equal(response.statusCode, 401);
  await app.close();
});

test("GET /v1/inbox/stream sem nenhum token é rejeitado", async () => {
  const { app } = await buildRealJwtTestApp({ conversationsModuleEnabled: true });
  const response = await app.inject({ method: "GET", url: "/v1/inbox/stream?workspaceId=ws-1" });
  assert.equal(response.statusCode, 401);
  await app.close();
});

test("um stream_token válido (purpose=inbox_stream) usado via header Authorization em OUTRA rota é rejeitado — nunca autoriza mais nada além do stream", async () => {
  const { app, jwt } = await buildRealJwtTestApp({ conversationsModuleEnabled: true });
  const streamToken = jwt.sign({ ...accessPayload(), purpose: "inbox_stream" }, 60);
  const response = await app.inject({ method: "GET", url: "/v1/inbox/conversations?workspaceId=ws-1", headers: { authorization: `Bearer ${streamToken}` } });
  assert.equal(response.statusCode, 401, "um token de escopo único pra SSE nunca pode autenticar outra rota, mesmo com role admin dentro do payload");
  await app.close();
});

test("um stream_token válido usado via header Authorization NA PRÓPRIA rota de stream (em vez de querystring) também é rejeitado — só a querystring é aceita", async () => {
  const { app, jwt } = await buildRealJwtTestApp({ conversationsModuleEnabled: true });
  const streamToken = jwt.sign({ ...accessPayload(), purpose: "inbox_stream" }, 60);
  const response = await app.inject({ method: "GET", url: "/v1/inbox/stream?workspaceId=ws-1", headers: { authorization: `Bearer ${streamToken}` } });
  assert.equal(response.statusCode, 401);
  await app.close();
});

// ------------------------------------------------------------------------------------------
// isPrincipalAuthorizedForRequest — predicado puro, testado exaustivamente (mesmo racional de
// shouldDeliverInboxNotification em inbox.route.ts)
// ------------------------------------------------------------------------------------------

test("isPrincipalAuthorizedForRequest: matriz completa de decisão", () => {
  const normalPrincipal = { userId: "u1", tenantId: "t1", role: "admin", sessionId: "s1", isPlatformAdmin: false };
  const streamPrincipal = { ...normalPrincipal, purpose: "inbox_stream" };

  // Access token normal: só autentica via header, em qualquer rota.
  assert.equal(isPrincipalAuthorizedForRequest(normalPrincipal, { isStreamRoute: false, tokenSource: "header" }), true);
  assert.equal(isPrincipalAuthorizedForRequest(normalPrincipal, { isStreamRoute: true, tokenSource: "header" }), true);
  assert.equal(isPrincipalAuthorizedForRequest(normalPrincipal, { isStreamRoute: false, tokenSource: "query" }), false, "access token normal nunca mais autentica via querystring, rota nenhuma");
  assert.equal(isPrincipalAuthorizedForRequest(normalPrincipal, { isStreamRoute: true, tokenSource: "query" }), false, "nem na própria rota de stream");

  // Token de escopo único (purpose=inbox_stream): só autentica a rota de stream, só via querystring.
  assert.equal(isPrincipalAuthorizedForRequest(streamPrincipal, { isStreamRoute: true, tokenSource: "query" }), true);
  assert.equal(isPrincipalAuthorizedForRequest(streamPrincipal, { isStreamRoute: true, tokenSource: "header" }), false);
  assert.equal(isPrincipalAuthorizedForRequest(streamPrincipal, { isStreamRoute: false, tokenSource: "query" }), false);
  assert.equal(isPrincipalAuthorizedForRequest(streamPrincipal, { isStreamRoute: false, tokenSource: "header" }), false);

  // Token de mídia (purpose=inbox_media): só autentica a rota de mídia, só via querystring, e só
  // para o messageId exato gravado no token — nunca para outra mensagem.
  const mediaPrincipal = { ...normalPrincipal, purpose: "inbox_media", messageId: "msg-1" };
  assert.equal(isPrincipalAuthorizedForRequest(mediaPrincipal, { mediaRouteMessageId: "msg-1", tokenSource: "query" }), true);
  assert.equal(isPrincipalAuthorizedForRequest(mediaPrincipal, { mediaRouteMessageId: "msg-2", tokenSource: "query" }), false, "token minted pra mensagem A nunca autentica a mensagem B");
  assert.equal(isPrincipalAuthorizedForRequest(mediaPrincipal, { mediaRouteMessageId: "msg-1", tokenSource: "header" }), false, "token de mídia nunca via header");
  assert.equal(isPrincipalAuthorizedForRequest(mediaPrincipal, { tokenSource: "query" }), false, "fora da rota de mídia (sem mediaRouteMessageId) nunca autentica");

  // Token de foto (purpose=inbox_avatar) — mesmo racional de inbox_media: só a rota de avatares,
  // só via querystring, e só para o kind+id exatos gravados no token.
  const avatarPrincipal = { ...normalPrincipal, purpose: "inbox_avatar", avatarKind: "contact", avatarTargetId: "contact-1" };
  assert.equal(isPrincipalAuthorizedForRequest(avatarPrincipal, { avatarRouteTarget: { kind: "contact", id: "contact-1" }, tokenSource: "query" }), true);
  assert.equal(isPrincipalAuthorizedForRequest(avatarPrincipal, { avatarRouteTarget: { kind: "contact", id: "contact-2" }, tokenSource: "query" }), false, "token minted pro contato A nunca autentica o contato B");
  assert.equal(isPrincipalAuthorizedForRequest(avatarPrincipal, { avatarRouteTarget: { kind: "conversation", id: "contact-1" }, tokenSource: "query" }), false, "mesmo id, kind diferente — nunca autentica");
  assert.equal(isPrincipalAuthorizedForRequest(avatarPrincipal, { avatarRouteTarget: { kind: "contact", id: "contact-1" }, tokenSource: "header" }), false, "token de foto nunca via header");
  assert.equal(isPrincipalAuthorizedForRequest(avatarPrincipal, { tokenSource: "query" }), false, "fora da rota de avatares (sem avatarRouteTarget) nunca autentica");

  // Token de stream do sino de notificações (purpose=notification_stream) — mesmo racional exato
  // de inbox_stream, contexto diferente (Central de Notificações, réplica adaptada do CMDesk).
  const notificationStreamPrincipal = { ...normalPrincipal, purpose: "notification_stream" };
  assert.equal(isPrincipalAuthorizedForRequest(notificationStreamPrincipal, { isNotificationStreamRoute: true, tokenSource: "query" }), true);
  assert.equal(isPrincipalAuthorizedForRequest(notificationStreamPrincipal, { isNotificationStreamRoute: true, tokenSource: "header" }), false);
  assert.equal(isPrincipalAuthorizedForRequest(notificationStreamPrincipal, { isNotificationStreamRoute: false, tokenSource: "query" }), false);
  assert.equal(isPrincipalAuthorizedForRequest(notificationStreamPrincipal, { tokenSource: "query" }), false, "fora da rota de stream de notificações (sem isNotificationStreamRoute) nunca autentica");
  // Nunca cross-autentica a rota de stream da Inbox, nem o inverso.
  assert.equal(isPrincipalAuthorizedForRequest(notificationStreamPrincipal, { isStreamRoute: true, isNotificationStreamRoute: false, tokenSource: "query" }), false, "token do sino nunca autentica o stream da Inbox");
  assert.equal(isPrincipalAuthorizedForRequest(streamPrincipal, { isStreamRoute: false, isNotificationStreamRoute: true, tokenSource: "query" }), false, "token da Inbox nunca autentica o stream do sino");
});

// ------------------------------------------------------------------------------------------
// Redesign operacional (mídia real) — POST /inbox/media-token + GET /inbox/media/:id
// ------------------------------------------------------------------------------------------

async function seedMediaMessage(app, { tenantId, workspaceId }) {
  if (!await app.zunoContainer.workspaceRepository.getById(workspaceId)) await app.zunoContainer.workspaceRepository.create({ tenantId, name: "Media fixture" });
  const connection = await app.zunoContainer.messagingConnectionRepository.create({ tenantId, workspaceId, provider: "wuzapi", displayName: "Canal de teste" });
  const contact = await app.zunoContainer.inboxContactRepository.upsertByPhone({ tenantId, workspaceId, phoneNormalized: "+5511999998888", name: "Cliente" });
  const conversation = await app.zunoContainer.inboxConversationRepository.findOrCreate({ tenantId, workspaceId, connectionId: connection.id, chatType: "direct", externalChatId: "+5511999998888", contactId: contact.id });
  const objectKey = `${tenantId}/${workspaceId}/media-test-object`;
  const { message } = await app.zunoContainer.inboxMessageRepository.create({
    tenantId, workspaceId, conversationId: conversation.id, connectionId: connection.id,
    externalMessageId: "wamid-media-1", direction: "inbound", type: "image",
    mediaStorageRef: { provider: "inbox-media", objectKey }, mimeType: "image/jpeg",
  });
  return { message, objectKey };
}

test("POST /v1/inbox/media-token exige autenticação (401 sem token)", async () => {
  const { app } = await buildRealJwtTestApp({ conversationsModuleEnabled: true });
  const response = await app.inject({ method: "POST", url: "/v1/inbox/media-token", payload: { workspaceId: "ws-1", messageId: "msg-1" } });
  assert.equal(response.statusCode, 401);
  await app.close();
});

test("POST /v1/inbox/media-token para mensagem inexistente responde 404 (nunca vaza existência)", async () => {
  const { app, jwt } = await buildRealJwtTestApp({ conversationsModuleEnabled: true });
  const accessToken = jwt.sign(accessPayload(), 3600);
  const response = await app.inject({
    method: "POST", url: "/v1/inbox/media-token",
    headers: { authorization: `Bearer ${accessToken}` },
    payload: { workspaceId: "ws-1", messageId: "msg-inexistente" },
  });
  assert.equal(response.statusCode, 404);
  await app.close();
});

test("POST /v1/inbox/media-token emite token escopado (purpose=inbox_media + messageId) e GET /inbox/media/:id serve os bytes reais", async () => {
  const mediaDir = mkdtempSync(join(tmpdir(), "inbox-media-test-"));
  const inboxMediaStorage = new LocalInboxMediaStorage({ rootDir: mediaDir });
  const { app, jwt } = await buildRealJwtTestApp({ conversationsModuleEnabled: true, inboxMediaStorage });

  const accessToken = jwt.sign(accessPayload(), 3600);
  const { message, objectKey } = await seedMediaMessage(app, { tenantId: "tenant-hardening", workspaceId: "ws-1" });
  await inboxMediaStorage.put({ key: objectKey, body: Buffer.from("fake-jpeg-bytes"), contentType: "image/jpeg" });

  const tokenResponse = await app.inject({
    method: "POST", url: "/v1/inbox/media-token",
    headers: { authorization: `Bearer ${accessToken}` },
    payload: { workspaceId: "ws-1", messageId: message.id },
  });
  assert.equal(tokenResponse.statusCode, 200);
  const { mediaToken, expiresIn } = JSON.parse(tokenResponse.body).data;
  assert.equal(expiresIn, 60);
  const verified = jwt.verify(mediaToken);
  assert.equal(verified.payload.purpose, "inbox_media");
  assert.equal(verified.payload.messageId, message.id);

  const mediaResponse = await app.inject({ method: "GET", url: `/v1/inbox/media/${message.id}?media_token=${mediaToken}` });
  assert.equal(mediaResponse.statusCode, 200);
  assert.equal(mediaResponse.headers["content-type"], "image/jpeg");
  assert.equal(mediaResponse.body, "fake-jpeg-bytes");
  await app.close();
});

test("GET /inbox/media/:id com media_token válido para OUTRA mensagem é rejeitado (401)", async () => {
  const mediaDir = mkdtempSync(join(tmpdir(), "inbox-media-test-"));
  const { app, jwt } = await buildRealJwtTestApp({ conversationsModuleEnabled: true, inboxMediaStorage: new LocalInboxMediaStorage({ rootDir: mediaDir }) });
  const { message: messageA } = await seedMediaMessage(app, { tenantId: "tenant-hardening", workspaceId: "ws-1" });
  const { message: messageB } = await seedMediaMessage(app, { tenantId: "tenant-hardening", workspaceId: "ws-1" });

  const tokenForA = jwt.sign({ ...accessPayload(), purpose: "inbox_media", messageId: messageA.id }, 60);
  const response = await app.inject({ method: "GET", url: `/v1/inbox/media/${messageB.id}?media_token=${tokenForA}` });
  assert.equal(response.statusCode, 401, "token minted para a mídia de A nunca serve para ler a mídia de B");
  await app.close();
});

test("GET /inbox/media/:id de mensagem de OUTRO tenant responde 404 (IDOR)", async () => {
  const mediaDir = mkdtempSync(join(tmpdir(), "inbox-media-test-"));
  const { app, jwt } = await buildRealJwtTestApp({ conversationsModuleEnabled: true, inboxMediaStorage: new LocalInboxMediaStorage({ rootDir: mediaDir }) });
  const { message } = await seedMediaMessage(app, { tenantId: "tenant-outro", workspaceId: "ws-1" });

  const accessToken = jwt.sign(accessPayload({ tenantId: "tenant-hardening" }), 3600); // tenant DIFERENTE do dono da mensagem
  const response = await app.inject({ method: "GET", url: `/v1/inbox/media/${message.id}`, headers: { authorization: `Bearer ${accessToken}` } });
  assert.equal(response.statusCode, 404);
  await app.close();
});

test("GET /inbox/media/:id sem storage de mídia configurado (DisabledInboxMediaStorage, o padrão) responde 404, nunca 500", async () => {
  // Sem `INBOX_MEDIA_STORAGE_ENABLED=true`, o container sempre injeta um `DisabledInboxMediaStorage`
  // real (nunca deixa o campo undefined) — `.get()` sempre devolve `undefined`, indistinguível de
  // "arquivo não encontrado" pela rota, então o resultado correto é 404, não 503.
  const { app, jwt } = await buildRealJwtTestApp({ conversationsModuleEnabled: true });
  const { message } = await seedMediaMessage(app, { tenantId: "tenant-hardening", workspaceId: "ws-1" });
  const accessToken = jwt.sign(accessPayload(), 3600);
  const response = await app.inject({ method: "GET", url: `/v1/inbox/media/${message.id}`, headers: { authorization: `Bearer ${accessToken}` } });
  assert.equal(response.statusCode, 404);
  await app.close();
});

// ------------------------------------------------------------------------------------------
// Fotos de grupo/contato (pedido explícito do usuário em produção) — POST /inbox/avatar-token +
// GET /inbox/avatars/:kind/:id. Mesmo racional/estrutura dos testes de mídia acima.
// ------------------------------------------------------------------------------------------

async function seedContact(app, { tenantId, workspaceId }) {
  if (!await app.zunoContainer.workspaceRepository.getById(workspaceId)) await app.zunoContainer.workspaceRepository.create({ tenantId, name: "Avatar fixture" });
  const contact = await app.zunoContainer.inboxContactRepository.upsertByPhone({ tenantId, workspaceId, phoneNormalized: "+5511988887777", name: "Cliente com foto" });
  const connection = await app.zunoContainer.messagingConnectionRepository.create({ tenantId, workspaceId, provider: "wuzapi", displayName: "Avatar channel" });
  await app.zunoContainer.inboxConversationRepository.findOrCreate({ tenantId, workspaceId, connectionId: connection.id, contactId: contact.id, chatType: "direct", externalChatId: "+5511988887777" });
  return contact;
}

test("POST /v1/inbox/avatar-token emite token escopado (purpose=inbox_avatar) e GET /inbox/avatars/:kind/:id serve os bytes reais", async () => {
  const mediaDir = mkdtempSync(join(tmpdir(), "inbox-avatar-test-"));
  const inboxMediaStorage = new LocalInboxMediaStorage({ rootDir: mediaDir });
  const { app, jwt } = await buildRealJwtTestApp({ conversationsModuleEnabled: true, inboxMediaStorage });

  const accessToken = jwt.sign(accessPayload(), 3600);
  const contact = await seedContact(app, { tenantId: "tenant-hardening", workspaceId: "ws-1" });
  const objectKey = "tenant-hardening/ws-1/avatar-contact-test";
  await inboxMediaStorage.put({ key: objectKey, body: Buffer.from("fake-avatar-bytes"), contentType: "image/jpeg" });
  await app.zunoContainer.inboxContactRepository.updateProfilePicture(contact.id, { storageRef: { provider: "inbox-media", objectKey }, syncedAt: new Date().toISOString() });

  const tokenResponse = await app.inject({
    method: "POST", url: "/v1/inbox/avatar-token",
    headers: { authorization: `Bearer ${accessToken}` },
    payload: { workspaceId: "ws-1", kind: "contact", targetId: contact.id },
  });
  assert.equal(tokenResponse.statusCode, 200);
  const { avatarToken, expiresIn } = JSON.parse(tokenResponse.body).data;
  assert.equal(expiresIn, 60);
  const verified = jwt.verify(avatarToken);
  assert.equal(verified.payload.purpose, "inbox_avatar");
  assert.equal(verified.payload.avatarKind, "contact");
  assert.equal(verified.payload.avatarTargetId, contact.id);

  const avatarResponse = await app.inject({ method: "GET", url: `/v1/inbox/avatars/contact/${contact.id}?avatar_token=${avatarToken}` });
  assert.equal(avatarResponse.statusCode, 200);
  assert.equal(avatarResponse.headers["content-type"], "image/jpeg");
  assert.equal(avatarResponse.body, "fake-avatar-bytes");
  await app.close();
});

test("GET /inbox/avatars/:kind/:id com avatar_token válido para OUTRO alvo é rejeitado (401)", async () => {
  const mediaDir = mkdtempSync(join(tmpdir(), "inbox-avatar-test-"));
  const { app, jwt } = await buildRealJwtTestApp({ conversationsModuleEnabled: true, inboxMediaStorage: new LocalInboxMediaStorage({ rootDir: mediaDir }) });
  const contactA = await seedContact(app, { tenantId: "tenant-hardening", workspaceId: "ws-1" });

  const tokenForA = jwt.sign({ ...accessPayload(), purpose: "inbox_avatar", avatarKind: "contact", avatarTargetId: contactA.id }, 60);
  const response = await app.inject({ method: "GET", url: `/v1/inbox/avatars/contact/outro-contato-qualquer?avatar_token=${tokenForA}` });
  assert.equal(response.statusCode, 401, "token minted pro contato A nunca serve para ler a foto de outro alvo");
  await app.close();
});

test("POST /v1/inbox/avatar-token para contato de OUTRO tenant responde 404 (nunca vaza existência)", async () => {
  const { app, jwt } = await buildRealJwtTestApp({ conversationsModuleEnabled: true });
  const contact = await seedContact(app, { tenantId: "tenant-outro", workspaceId: "ws-1" });
  const accessToken = jwt.sign(accessPayload({ tenantId: "tenant-hardening" }), 3600); // tenant DIFERENTE do dono do contato
  const response = await app.inject({
    method: "POST", url: "/v1/inbox/avatar-token",
    headers: { authorization: `Bearer ${accessToken}` },
    payload: { workspaceId: "ws-1", kind: "contact", targetId: contact.id },
  });
  assert.equal(response.statusCode, 404);
  await app.close();
});

test("GET /inbox/avatars/:kind/:id sem storage de mídia configurado responde 404, nunca 500", async () => {
  const { app, jwt } = await buildRealJwtTestApp({ conversationsModuleEnabled: true });
  const contact = await seedContact(app, { tenantId: "tenant-hardening", workspaceId: "ws-1" });
  const accessToken = jwt.sign(accessPayload(), 3600);
  const response = await app.inject({ method: "GET", url: `/v1/inbox/avatars/contact/${contact.id}`, headers: { authorization: `Bearer ${accessToken}` } });
  assert.equal(response.statusCode, 404);
  await app.close();
});

test("token do sino (purpose=notification_stream) sobrevive à verificação do JWT — sem isto o SSE de notificações caía em 401 e reconectava a cada 6 s", async () => {
  const jwt = new JsonWebTokenJwtAdapter(TEST_SECRET);
  const token = jwt.sign({ userId: "u1", tenantId: "t1", role: "owner", sessionId: "s1", isPlatformAdmin: false, purpose: "notification_stream" }, 60);
  const result = jwt.verify(token);
  assert.equal(result.valid, true);
  assert.equal(result.payload.purpose, "notification_stream");
  assert.equal(isPrincipalAuthorizedForRequest(result.payload, { isStreamRoute: false, isNotificationStreamRoute: true, tokenSource: "query" }), true);
  assert.equal(isPrincipalAuthorizedForRequest(result.payload, { isStreamRoute: false, isNotificationStreamRoute: false, tokenSource: "header" }), false, "nunca autentica outra rota");
});

test("SSE do sino e da Inbox levam os cabeçalhos CORS — sem eles o navegador bloqueia o EventSource de outra origem e reconecta para sempre", async () => {
  const { app, jwt } = await buildRealJwtTestApp({ conversationsModuleEnabled: true });
  const origin = [loadApiConfig({ ZUNO_LOG_LEVEL: "silent", AUTH_MODE: "noop" }).corsOrigin].flat()[0];
  await app.zunoContainer.workspaceRepository.create({ tenantId: accessPayload().tenantId, name: "W" });
  await app.listen({ port: 0, host: "127.0.0.1" });
  const { port } = app.server.address();
  const { get } = await import("node:http");
  const headersOf = (path) => new Promise((resolve, reject) => {
    const req = get({ host: "127.0.0.1", port, path, headers: { origin } }, (res) => { resolve({ status: res.statusCode, headers: res.headers }); req.destroy(); });
    req.on("error", (error) => { if (error.code !== "ECONNRESET") reject(error); });
  });
  try {
    const notif = jwt.sign({ ...accessPayload(), purpose: "notification_stream" }, 60);
    const inbox = jwt.sign({ ...accessPayload(), purpose: "inbox_stream" }, 60);
    for (const path of [`/v1/notifications/stream?workspaceId=ws-1&stream_token=${notif}`, `/v1/inbox/stream?workspaceId=ws-1&stream_token=${inbox}`]) {
      const res = await headersOf(path);
      assert.equal(res.status, 200, path);
      assert.equal(res.headers["content-type"], "text/event-stream", path);
      assert.equal(res.headers["access-control-allow-origin"], origin, path);
      assert.equal(res.headers["access-control-allow-credentials"], "true", path);
    }
  } finally { await app.close(); }
});
