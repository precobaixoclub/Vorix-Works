import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { OWNER_PERMISSIONS } from "./fixtures/access-fixture";
import { loginCookie, mockConversasBackend, TENANT_ID, WORKSPACE_ID } from "./fixtures/mock-backend";

/**
 * Homologação do áudio do vídeo no Bolsão (F3). Chromium real com a API mockada (nada é gerado, publicado nem pago):
 * cadastro de ideia de vídeo → detalhe com "Áudio do vídeo" → narração, voz (auto/manual + prévia), música
 * (auto/biblioteca + prévia/da empresa com direitos/sem música), volume → persistência (recarregar e reabrir).
 * Capturas em SHOTS_DIR (desktop e celular). As prévias tocam os MP3 reais de assets/.
 */
const ROOT = join(__dirname, "..", "..");
const SHOTS = process.env.SHOTS_DIR;
const catalog = JSON.parse(readFileSync(join(ROOT, "assets", "music-library", "catalog.json"), "utf8")) as { tracks: { id: string; title: string; mood: string; bpm: number; seconds: number; file: string; license: string }[] };
const VOICES = [
  { id: "pf_dora", label: "Dora", gender: "feminina", style: "calorosa", license: "Kokoro (Apache-2.0)" },
  { id: "pm_alex", label: "Alex", gender: "masculina", style: "direta", license: "Kokoro (Apache-2.0)" },
  { id: "pm_santa", label: "Santa", gender: "masculina", style: "grave", license: "Kokoro (Apache-2.0)" },
];
const now = new Date().toISOString();
const ws = { id: WORKSPACE_ID, tenantId: TENANT_ID, name: "Preço Baixo Club", status: "active", settings: {}, createdAt: now, updatedAt: now, campaignIds: [], integrations: [], members: [] };
const videoIdea = (id: string, title: string) => ({ id, externalId: id.toUpperCase(), title, category: "Ofertas", commercialObjective: "", targetAudience: "", concept: "", keyMessage: "Compare antes de comprar", format: "video", approach: "", visualDirection: "", narrativeStructure: "", caption: "", cta: "Veja no site", priority: "normal", status: "available", statusChangedAt: now, createdAt: now, updatedAt: now, referenceImages: [], referenceVideos: [] });

async function setup(page: Page) {
  const state = {
    ideas: [videoIdea("pbc-v1", "Air fryer: compare antes de comprar")],
    settings: new Map<string, unknown>(),
    tracks: [] as { id: string; title: string; previewUrl: string; rightsConfirmedAt: string }[],
    writes: [] as { method: string; path: string; body: unknown }[],
  };
  page.on("pageerror", (error) => console.log(`PAGEERROR ${error.message} | ${(error.stack ?? "").split(/\r?\n/).slice(0, 4).join(" | ")}`));
  await loginCookie(page.context());
  await mockConversasBackend(page);
  await page.route("https://cdn.example.test/**", (route) => route.fulfill({ contentType: "audio/mpeg", body: readFileSync(join(ROOT, "assets", "music-library", catalog.tracks[1]!.file)) }));
  await page.route("**/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname, method = request.method();
    const ok = (data: unknown) => route.fulfill({ json: { ok: true, data } });
    if (!["GET", "HEAD"].includes(method) && !path.startsWith("/v1/auth/")) state.writes.push({ method, path, body: request.postDataJSON?.() ?? null });
    if (path === "/v1/auth/refresh") return ok({ accessToken: "qa", expiresIn: 900, tenantId: TENANT_ID, role: "owner" });
    if (path === "/v1/auth/me") return ok({ user: { id: "user-qa", email: "qa@vorix.dev", name: "Marina Costa", isPlatformAdmin: false }, tenantId: TENANT_ID, role: "owner", permissions: OWNER_PERMISSIONS, teams: [], isAccountOwner: true });
    if (path === "/v1/solutions") return ok({ solutions: ["conversations", "marketing"].map((key) => ({ key, name: key, internal: false })) });
    if (path === "/v1/workspaces") return ok([ws]);
    if (path === `/v1/workspaces/${WORKSPACE_ID}`) return ok(ws);
    if (path === "/v1/editorial-ideas" && method === "GET") return ok(state.ideas);
    if (path === "/v1/editorial-ideas" && method === "POST") {
      const body = request.postDataJSON() as { idea: { title: string; format: string } };
      const created = { ...videoIdea(`nova-${state.ideas.length}`, body.idea.title), format: body.idea.format };
      state.ideas = [created, ...state.ideas];
      return ok(created);
    }
    const audioMatch = /^\/v1\/editorial-ideas\/([^/]+)\/video-audio$/.exec(path);
    if (audioMatch && method === "GET") return ok({ settings: state.settings.get(audioMatch[1]!) ?? { narration: "auto", voice: "auto", music: { mode: "auto" } } });
    if (audioMatch && method === "PUT") { const body = request.postDataJSON() as { settings: unknown }; state.settings.set(audioMatch[1]!, body.settings); return ok({ settings: body.settings }); }
    if (path === "/v1/video-audio/catalog") return ok({
      enabled: true,
      voices: VOICES.map((v) => ({ ...v, previewUrl: `/v1/video-audio/preview/voice/${v.id}` })),
      music: catalog.tracks.map((t) => ({ id: t.id, title: t.title, mood: t.mood, bpm: t.bpm, seconds: t.seconds, license: t.license, previewUrl: `/v1/video-audio/preview/music/${t.id}` })),
      clientTracks: state.tracks,
      rightsStatement: "Confirmo que a empresa tem os direitos de uso comercial desta música em anúncios e redes sociais (Instagram, Facebook, TikTok e YouTube), e que ela pode ser usada pela Vorix para produzir os vídeos desta empresa.",
    });
    const preview = /^\/v1\/video-audio\/preview\/(voice|music)\/([^/]+)$/.exec(path);
    if (preview) {
      const file = preview[1] === "voice" ? join(ROOT, "assets", "voice-previews", `${preview[2]}.mp3`) : join(ROOT, "assets", "music-library", catalog.tracks.find((t) => t.id === preview[2])!.file);
      return route.fulfill({ contentType: "audio/mpeg", body: readFileSync(file) });
    }
    if (path === "/v1/video-audio/client-music" && method === "POST") {
      const body = request.postDataJSON() as { title: string; rightsConfirmed: boolean };
      expect(body.rightsConfirmed).toBe(true);
      const track = { id: "cmus_qa1", title: body.title, previewUrl: "https://cdn.example.test/musica-da-empresa.mp3", rightsConfirmedAt: now };
      state.tracks = [track];
      return ok(track);
    }
    if (path === "/v1/brand-profile") return ok({ workspaceId: WORKSPACE_ID, brandName: "Preço Baixo Club" });
    if (path === "/v1/production-settings") return ok({ productionPrompt: "" });
    return route.fallback();
  });
  return state;
}

const shot = async (page: Page, name: string, locator?: ReturnType<Page["locator"]>) => {
  if (!SHOTS) return;
  await page.waitForTimeout(250);
  await (locator ?? page).screenshot({ path: join(SHOTS, `${name}.png`), ...(locator ? {} : { fullPage: false }) });
};

for (const device of [{ name: "desktop", width: 1440, height: 900 }, { name: "celular", width: 390, height: 844 }]) {
  test(`áudio do vídeo no Bolsão (${device.name}): cadastro, edição, prévias e persistência`, async ({ page }) => {
    await page.setViewportSize({ width: device.width, height: device.height });
    const state = await setup(page);
    const p = (n: string) => `${device.name}-${n}`;
    await page.goto(`/workspaces/${WORKSPACE_ID}/ideias`);

    // 1) Cadastro: o áudio já aparece no formulário, RECOLHIDO e automático.
    await page.getByRole("button", { name: /Nova ideia|Cadastrar ideia/ }).first().click();
    await page.getByPlaceholder("Ex.: 5 sinais").fill("Air fryer: qual vale a pena?");
    await page.getByRole("radio", { name: /Vídeo curto/ }).click();
    const section = page.getByRole("button", { name: /Áudio do vídeo/ });
    await expect(section).toHaveAttribute("aria-expanded", "false");
    await expect(section).toContainText("Automático");
    await section.scrollIntoViewIfNeeded();
    await shot(page, p("01-cadastro-audio-recolhido-automatico"));

    // 2) Cadastro com escolhas: abre a seção, voz Dora (com prévia), música da biblioteca e volume em %.
    await section.click();
    await page.getByRole("button", { name: /^Dora/ }).click();
    await page.getByRole("button", { name: "Ouvir a voz Dora" }).click();
    await expect(page.getByRole("button", { name: "Parar a voz Dora" })).toBeVisible();
    await page.getByRole("button", { name: "Parar a voz Dora" }).click();
    await page.getByRole("button", { name: "Biblioteca" }).click();
    const first = catalog.tracks[0]!;
    await page.getByRole("button", { name: new RegExp(`^${first.title}`) }).click();
    const slider0 = page.getByRole("slider");
    await slider0.focus();
    for (let i = 0; i < 6; i += 1) await slider0.press("ArrowLeft");
    await expect(page.getByText("50%", { exact: true })).toBeVisible();
    await expect(section).toContainText("voz Dora");
    await expect(section).toContainText("volume 50%");
    await section.scrollIntoViewIfNeeded();
    await shot(page, p("02-cadastro-audio-escolhido-volume-50"));
    await page.getByRole("button", { name: "Cadastrar ideia" }).click();

    // 3) Depois de salvar: o detalhe abre com as escolhas do cadastro já gravadas (e editáveis).
    await expect(page.getByText("Começa tudo automático")).toBeVisible();
    const createdNow = state.ideas[0]!;
    expect(state.settings.get(createdNow.id)).toMatchObject({ narration: "auto", voice: "pf_dora", music: { mode: "library", trackId: first.id }, musicGainDb: -6 });
    await expect(page.getByRole("button", { name: /^Dora/ })).toHaveClass(/border-primary/);
    await page.getByText("Começa tudo automático").scrollIntoViewIfNeeded();
    await shot(page, p("03-detalhe-com-o-audio-do-cadastro"));

    // 4) Narração: desligar (some a voz) e religar.
    await page.getByRole("button", { name: "Sem narração" }).click();
    await expect(page.getByRole("heading", { name: "Voz" })).toHaveCount(0);
    await shot(page, p("04-sem-narracao"));
    await page.getByRole("button", { name: "Com narração" }).click();
    await expect(page.getByRole("heading", { name: "Voz" })).toBeVisible();

    // 5) Voz: manual (Alex) + prévia tocando.
    await page.getByRole("button", { name: /^Alex/ }).click();
    await page.getByRole("button", { name: "Ouvir a voz Alex" }).click();
    await expect(page.getByRole("button", { name: "Parar a voz Alex" })).toBeVisible();
    await page.getByRole("heading", { name: "Voz" }).scrollIntoViewIfNeeded();
    await shot(page, p("05-voz-manual-alex-previa-tocando"));
    await page.getByRole("button", { name: "Parar a voz Alex" }).click();

    // 6) Música: biblioteca com prévia e escolha.
    const track = catalog.tracks[3]!;
    await page.getByRole("button", { name: `Ouvir ${track.title}` }).click();
    await expect(page.getByRole("button", { name: `Parar ${track.title}` })).toBeVisible();
    await page.getByRole("button", { name: new RegExp(`^${track.title}`) }).click();
    await page.getByRole("heading", { name: "Música" }).scrollIntoViewIfNeeded();
    await shot(page, p("06-biblioteca-previa-e-escolha"));
    await page.getByRole("button", { name: `Parar ${track.title}` }).click();

    // 7) Volume da música em porcentagem (internamente em dB): de 50% para 63%.
    const slider = page.getByRole("slider");
    await slider.focus();
    for (let i = 0; i < 2; i += 1) await slider.press("ArrowRight");
    await expect(page.getByText("63%", { exact: true })).toBeVisible();
    await shot(page, p("07-volume-da-musica-63"));

    // 8) Música da empresa: envio com confirmação de direitos obrigatória.
    await page.getByRole("button", { name: "Música da empresa" }).click();
    await page.locator("input[type='file'][accept*='audio']").setInputFiles({ name: "jingle-da-loja.mp3", mimeType: "audio/mpeg", buffer: readFileSync(join(ROOT, "assets", "voice-previews", "pf_dora.mp3")) });
    const send = page.getByRole("button", { name: "Enviar e usar" });
    await expect(send).toBeDisabled();
    await send.scrollIntoViewIfNeeded();
    await shot(page, p("08-musica-da-empresa-direitos-pendentes"));
    await page.getByRole("checkbox").check();
    await expect(send).toBeEnabled();
    await send.click();
    await expect(page.getByRole("button", { name: /^jingle-da-loja/ })).toBeVisible();
    await page.getByRole("button", { name: /^jingle-da-loja/ }).scrollIntoViewIfNeeded();
    await shot(page, p("09-musica-da-empresa-enviada"));

    // 9) Automática e sem música.
    await page.getByRole("button", { name: /Automática \(composta/ }).click();
    await page.getByRole("heading", { name: "Música" }).scrollIntoViewIfNeeded();
    await shot(page, p("10-musica-automatica"));
    await page.getByRole("button", { name: "Sem música" }).click();
    await expect(page.getByRole("slider")).toHaveCount(0);
    await page.getByRole("heading", { name: "Música" }).scrollIntoViewIfNeeded();
    await shot(page, p("11-sem-musica"));

    // 10) Persistência: recarrega e reabre a ideia — o que foi salvo volta.
    const created = state.ideas[0]!;
    const saved = state.settings.get(created.id) as { narration: string; voice: string; music: { mode: string }; musicGainDb?: number };
    expect(saved).toMatchObject({ narration: "on", voice: "pm_alex", music: { mode: "none" }, musicGainDb: -4 });
    await page.reload();
    await page.getByText(created.title).first().click();
    await expect(page.getByRole("button", { name: /^Alex/ })).toHaveClass(/border-primary/);
    await expect(page.getByRole("button", { name: "Sem música" })).toHaveClass(/border-primary/);
    await page.getByText("Começa tudo automático").scrollIntoViewIfNeeded();
    await shot(page, p("12-persistencia-apos-recarregar"));
    const puts = state.writes.filter((w) => w.method === "PUT").map((w) => (w.body as { settings: unknown }).settings);
    expect(puts.length).toBeGreaterThanOrEqual(8);
    expect(state.writes.some((w) => w.path === "/v1/video-audio/client-music")).toBe(true);
  });
}

