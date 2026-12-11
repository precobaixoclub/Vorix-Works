// Telas da Biblioteca SEMPRE com o site ao vivo (02/12/2026): o cliente muda o layout do site e o motor de imagem
// continuava compondo a tela antiga. Fotografa as mesmas páginas e enquadramentos do manifesto (contêiner isolado, só o
// domínio da marca) e troca o arquivo de cada captura já cadastrada — só quando a foto nova é válida.
// Roda pelo timer vorix-site-captures (antes das rodadas do piloto), sob a trava do piloto.
// TODAS AS EMPRESAS COM SITE (12/12/2026): a lista vem do backend (site cadastrado na automação), não de uma lista fixa.
// Empresa com manifesto na Biblioteca (casado pelo domínio) refaz as telas dele; empresa sem manifesto e SEM nenhuma
// captura de site/app na Biblioteca ganha as capturas padrão da página inicial (computador e celular), cadastradas uma
// vez e depois atualizadas como as demais — sem duplicar (a chave do arquivo é a identidade da captura).
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { join } from "node:path";

const basedir = new URL("./", import.meta.url);
const host = await import(new URL("programmatic-video-host.mjs", basedir).href);
const container = "zuno-zuno-api-1";

/** Capturas padrão da página inicial para quem não tem manifesto (mesmo tamanho das capturas dos manifestos). */
export function defaultCaptures(workspaceId, site) {
  const slug = workspaceId.replace(/^workspace-/, "");
  return [
    { file: `site-${slug}-inicio.jpg`, sourceUrl: site, form: "desktop", width: 2560, label: "Página inicial do site (computador)" },
    { file: `site-${slug}-inicio-celular.jpg`, sourceUrl: site, form: "mobile", width: 780, label: "Página inicial do site (celular)" },
  ];
}

/** Manifesto da Biblioteca do mesmo domínio do site cadastrado (ou nenhum). */
export function manifestFor(site, manifests, domainOf) {
  const domain = domainOf(site);
  return manifests.find((m) => m.captures.some((item) => item.sourceUrl && domainOf(item.sourceUrl) === domain && new URL(item.sourceUrl).pathname.replace(/\/$/, "") === new URL(site).pathname.replace(/\/$/, "")))
    ?? manifests.find((m) => new URL(site).pathname.replace(/\/$/, "") === "" && m.captures.some((item) => item.sourceUrl && domainOf(item.sourceUrl) === domain));
}

// Roda dentro do contêiner da API: confere a imagem (tamanho esperado, não vazia) e troca o arquivo da captura cadastrada.
// SÓ MUDANÇA REAL (07/12/2026): a foto visualmente igual à cadastrada (impressão 24×30) não é regravada e não mexe em
// updated_at — a fila de refação usa a data do material para retomar um pedido que aguarda material (claim_redo). A 1ª
// passada só grava a impressão (sem a anterior não dá para saber se mudou: não conta como material novo).
const UPDATE = `
import sharp from "sharp";
import { buildApiContainer } from "./dist/interfaces/api/di/container.js";
import { loadApiConfig } from "./dist/interfaces/api/config/api-config.js";
const c = buildApiContainer(loadApiConfig());
let out = [];
try {
  const ws = await c.workspaceRepository.getById(request.workspaceId);
  const library = await c.assetLibraryRepository.getLibraryByWorkspace(ws.id);
  // Consulta prévia (sem foto): quais capturas padrão já existem e se a Biblioteca já tem capturas próprias de site/app.
  if (request.check) {
    const { rows } = await c.pool.query("select a.storage_ref->>'objectKey' as key from assets a join asset_libraries l on l.id=a.library_id where l.workspace_id=$1 and a.status='active' and a.material_type in ('screenshot_site','screenshot_app')", [ws.id]);
    const keys = request.check.map((file) => \`assets/\${ws.tenantId}/\${ws.id}/captura-\${file}\`);
    out = { library: Boolean(library), registered: request.check.filter((_, i) => rows.some((r) => r.key === keys[i])), own: rows.filter((r) => !keys.includes(r.key)).length };
  }
  for (const shot of request.shots ?? []) {
    const body = Buffer.from(shot.data, "base64");
    const meta = await sharp(body).metadata();
    const stats = await sharp(body).stats();
    const spread = stats.channels.slice(0, 3).reduce((s, ch) => s + ch.stdev, 0) / 3;
    if (meta.width !== shot.width || (meta.height ?? 0) < 400 || spread < 8) { out.push({ file: shot.file, kept: "foto nova inválida", width: meta.width, spread: Math.round(spread) }); continue; }
    const key = \`assets/\${ws.tenantId}/\${ws.id}/captura-\${shot.file}\`;
    const { rows } = await c.pool.query("select a.id, a.storage_ref from assets a join asset_libraries l on l.id=a.library_id where l.workspace_id=$1 and a.status='active' and a.storage_ref->>'objectKey'=$2", [ws.id, key]);
    if (!rows.length && shot.register && library) {
      // Captura padrão nova: cadastrada uma vez (a próxima passada só atualiza o arquivo, como as demais).
      const print = Buffer.from(await sharp(body).resize(24, 30, { fit: "fill" }).greyscale().raw().toBuffer()).toString("hex");
      await c.objectStorage.put({ key, body, contentType: "image/jpeg" });
      await c.assetLibraryRepository.registerAsset({ libraryId: library.id, kind: "reference", name: \`Captura real — \${shot.label}\`, tags: ["feature:site", \`form:\${shot.form}\`, "dpr:2", \`url:\${shot.url}\`, "site", "captura real"], materialType: "screenshot_site", storageRef: { provider: "object_storage", objectKey: key, metadata: { contentType: "image/jpeg", width: String(meta.width), height: String(meta.height), visualPrint: print } } });
      out.push({ file: shot.file, registered: true, height: meta.height });
      continue;
    }
    if (!rows.length) { out.push({ file: shot.file, kept: "captura não cadastrada" }); continue; }
    // Impressão visual 24×30 em cinza: ruído de JPEG não conta como mudança (diferença média ≤ 3 de 255 e altura igual).
    const print = Buffer.from(await sharp(body).resize(24, 30, { fit: "fill" }).greyscale().raw().toBuffer()).toString("hex");
    const previous = rows[0].storage_ref.metadata?.visualPrint;
    const prevBytes = previous ? Buffer.from(previous, "hex") : undefined;
    const printBytes = Buffer.from(print, "hex");
    const diff = prevBytes?.length === printBytes.length ? printBytes.reduce((sum, value, index) => sum + Math.abs(value - prevBytes[index]), 0) / printBytes.length : Infinity;
    if (diff <= 3 && String(meta.height) === String(rows[0].storage_ref.metadata?.height)) { out.push({ file: shot.file, kept: "sem mudança" }); continue; }
    await c.objectStorage.put({ key, body, contentType: "image/jpeg" });
    const ref = { ...rows[0].storage_ref, metadata: { ...(rows[0].storage_ref.metadata ?? {}), contentType: "image/jpeg", width: String(meta.width), height: String(meta.height), visualPrint: print } };
    await c.pool.query(previous ? "update assets set storage_ref=$2, updated_at=now() where id=$1" : "update assets set storage_ref=$2 where id=$1", [rows[0].id, ref]);
    out.push({ file: shot.file, updated: true, changed: Boolean(previous), height: meta.height });
  }
} finally { await c.pool?.end?.().catch(() => undefined); await c.identity?.pool?.end().catch(() => undefined); }
console.log(JSON.stringify(out));
`;

function inContainer(request, code = UPDATE, workdir = ["-w", "/app"]) {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", ["exec", "-i", ...workdir, container, "node", "--input-type=module"], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    child.stdout.on("data", (b) => { stdout += b; });
    child.stderr.on("data", (b) => { stderr += b; });
    child.once("close", (code) => (code === 0 ? resolve(JSON.parse(stdout.trim().split("\n").at(-1))) : reject(new Error(stderr.slice(-300) || `código ${code}`))));
    child.stdin.end(`const request = ${JSON.stringify(request)};\n${code}`);
  });
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").at(-1))) {
  const backend = await readFile(new URL("codex-social-backend.mjs", basedir), "utf8");
  const { targets } = await inContainer({ action: "site_capture_targets" }, backend, process.env.VORIX_CONTAINER_WORKDIR ? ["-w", process.env.VORIX_CONTAINER_WORKDIR] : []);
  const manifests = [];
  for (const dir of await readdir(new URL("library/", basedir)).catch(() => [])) {
    const manifest = JSON.parse(await readFile(new URL(`library/${dir}/manifest.json`, basedir), "utf8").catch(() => "null"));
    if (manifest?.captures?.length) manifests.push({ dir, captures: manifest.captures.filter((item) => item.sourceUrl) });
  }
  const summary = [];
  for (const target of targets) {
    const manifest = manifestFor(target.site, manifests, host.siteDomain);
    let captures = manifest?.captures;
    let register = false;
    if (!captures) {
      const defaults = defaultCaptures(target.workspaceId, target.site);
      const state = await inContainer({ workspaceId: target.workspaceId, check: defaults.map((item) => item.file) }).catch((error) => ({ error: String(error.message).slice(0, 200) }));
      if (state.error || !state.library) { summary.push({ workspaceId: target.workspaceId, site: target.site, skipped: state.error ?? "sem Biblioteca" }); continue; }
      // Biblioteca com capturas próprias (manifesto antigo, envio do cliente): não duplica com as padrão.
      if (state.own > 0 && !state.registered.length) { summary.push({ workspaceId: target.workspaceId, site: target.site, skipped: `Biblioteca já tem ${state.own} captura(s) própria(s)` }); continue; }
      captures = defaults;
      register = true;
    }
    const domain = host.siteDomain(target.site);
    const dir = await mkdtemp(join("/var/tmp", "vorix-fotos-"));
    try {
      const shots = await host.shootSite(dir, captures.map((item) => ({ file: item.file, url: item.sourceUrl, form: item.form, ...(item.anchor ? { anchor: item.anchor } : {}), ...(item.clipUntil ? { clipUntil: item.clipUntil } : {}) })), domain);
      const ready = [];
      for (const shot of shots.filter((item) => item.ok)) {
        const capture = captures.find((item) => item.file === shot.file);
        ready.push({ file: shot.file, width: capture.width, data: (await readFile(shot.path)).toString("base64"), ...(register ? { register: true, label: capture.label, form: capture.form, url: capture.sourceUrl } : {}) });
      }
      const result = ready.length ? await inContainer({ workspaceId: target.workspaceId, shots: ready }) : [];
      summary.push({ workspaceId: target.workspaceId, brand: manifest?.dir ?? "padrão", domain, shot: shots.filter((item) => item.ok).length, failed: shots.filter((item) => !item.ok).map((item) => item.file), result });
    } catch (error) {
      summary.push({ workspaceId: target.workspaceId, error: String(error?.message ?? error).slice(0, 300) });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  console.log(JSON.stringify({ time: new Date().toISOString(), siteCaptures: summary }));
}
