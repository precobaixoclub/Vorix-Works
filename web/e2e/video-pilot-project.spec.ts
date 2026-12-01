import { expect, test, type Page } from "@playwright/test";
import { OWNER_PERMISSIONS } from "./fixtures/access-fixture";
import { loginCookie, mockConversasBackend, TENANT_ID, WORKSPACE_ID } from "./fixtures/mock-backend";

/**
 * Vídeo do piloto (pauta do Bolsão) na tela "Criar vídeo com IA": aprovação e ajustes são pelo WhatsApp, então
 * a tela não oferece "Pedir alteração" nem "Aprovar versão" (a API já recusa). Vídeo manual segue igual.
 */
const now = new Date().toISOString();
const ws = { id: WORKSPACE_ID, tenantId: TENANT_ID, name: "CMKV Wears", status: "active", settings: {}, createdAt: now, updatedAt: now, campaignIds: [], integrations: [], members: [] };
const version = { id: "vver-1", number: 1, request: "Pauta CMKV", status: "ready_for_review", progress: 100, warnings: [], durationSeconds: 13, createdAt: now };
const project = (id: string, settings: Record<string, unknown>) => ({ id, title: `Projeto ${id}`, mode: "images_ad", aspect: "9:16", settings: { editing: "dinamico", transitions: "moderadas", captions: false, music: true, ...settings }, materials: [], createdAt: now, versions: [version] });

async function setup(page: Page) {
  const writes: string[] = [];
  await loginCookie(page.context());
  await mockConversasBackend(page);
  await page.route("**/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { ok: true, data } });
    if (!["GET", "HEAD"].includes(request.method()) && /^\/v1\/video-(projects|versions)/.test(path)) writes.push(`${request.method()} ${path}`);
    if (path === "/v1/auth/refresh") return ok({ accessToken: "qa", expiresIn: 900, tenantId: TENANT_ID, role: "owner" });
    if (path === "/v1/auth/me") return ok({ user: { id: "user-qa", email: "qa@vorix.dev", name: "Marina Costa", isPlatformAdmin: false }, tenantId: TENANT_ID, role: "owner", permissions: OWNER_PERMISSIONS, teams: [], isAccountOwner: true });
    if (path === "/v1/solutions") return ok({ solutions: ["conversations", "marketing"].map((key) => ({ key, name: key, internal: false })) });
    if (path === "/v1/workspaces") return ok([ws]);
    if (path === `/v1/workspaces/${WORKSPACE_ID}`) return ok(ws);
    if (path === "/v1/video-projects/status") return ok({ enabled: true, musicLibraryAvailable: true, limits: { maxMaterials: 8, maxVideos: 2, maxRequestChars: 1500 } });
    if (path === "/v1/video-projects") return ok([]);
    if (path === "/v1/video-projects/vprj-piloto") return ok(project("vprj-piloto", { origin: { kind: "editorial_pilot", ideaId: "edi-1" } }));
    if (path === "/v1/video-projects/vprj-manual") return ok(project("vprj-manual", {}));
    if (path === "/v1/brand-profile") return ok({ workspaceId: WORKSPACE_ID, brandName: "CMKV Wears" });
    return route.fallback();
  });
  return writes;
}

test("vídeo do piloto: sem 'Pedir alteração' nem 'Aprovar versão'; orienta o WhatsApp. Vídeo manual: inalterado", async ({ page }) => {
  const writes = await setup(page);
  await page.goto(`/workspaces/${WORKSPACE_ID}/create?modo=video&projeto=vprj-piloto`);
  await expect(page.getByTestId("video-project")).toBeVisible();
  await expect(page.getByTestId("pilot-whatsapp-note")).toContainText("Responda no WhatsApp do aprovador da marca");
  await expect(page.getByLabel("Pedir alteração")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Aprovar versão" })).toHaveCount(0);

  await page.goto(`/workspaces/${WORKSPACE_ID}/create?modo=video&projeto=vprj-manual`);
  await expect(page.getByTestId("video-project")).toBeVisible();
  await expect(page.getByTestId("pilot-whatsapp-note")).toHaveCount(0);
  await expect(page.getByLabel("Pedir alteração")).toBeVisible();
  await expect(page.getByRole("button", { name: "Aprovar versão" })).toBeVisible();
  expect(writes).toEqual([]);
});
