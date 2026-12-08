// Telas da Biblioteca SEMPRE com o site ao vivo (02/12/2026): o cliente muda o layout do site e o motor de imagem
// continuava compondo a tela antiga. Fotografa as mesmas páginas e enquadramentos do manifesto (contêiner isolado, só o
// domínio da marca) e troca o arquivo de cada captura já cadastrada — só quando a foto nova é válida.
// Roda pelo timer vorix-site-captures (antes das rodadas do piloto), sob a trava do piloto.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { join } from "node:path";

const basedir = new URL("./", import.meta.url);
const host = await import(new URL("programmatic-video-host.mjs", basedir).href);
const container = "zuno-zuno-api-1";
const BRANDS = [
  { workspaceId: "workspace-mwmumsxd-fmvh3h", dir: "rumo-ao-altar" },
  { workspaceId: "workspace-mwmu8kgf-uhe66l", dir: "preco-baixo-club" },
];

// Roda dentro do contêiner da API: confere a imagem (tamanho esperado, não vazia) e troca o arquivo da captura cadastrada.
// SÓ MUDANÇA REAL (07/12/2026): a foto visualmente igual à cadastrada (impressão 24×30) não é regravada e não mexe em
// updated_at — a fila de refação usa a data do material para retomar um pedido que aguarda material (claim_redo). A 1ª
// passada só grava a impressão (sem a anterior não dá para saber se mudou: não conta como material novo).
const UPDATE = `
import sharp from "sharp";
import { buildApiContainer } from "./dist/interfaces/api/di/container.js";
import { loadApiConfig } from "./dist/interfaces/api/config/api-config.js";
const c = buildApiContainer(loadApiConfig());
const out = [];
try {
  const ws = await c.workspaceRepository.getById(request.workspaceId);
  for (const shot of request.shots) {
    const body = Buffer.from(shot.data, "base64");
    const meta = await sharp(body).metadata();
    const stats = await sharp(body).stats();
    const spread = stats.channels.slice(0, 3).reduce((s, ch) => s + ch.stdev, 0) / 3;
    if (meta.width !== shot.width || (meta.height ?? 0) < 400 || spread < 8) { out.push({ file: shot.file, kept: "foto nova inválida", width: meta.width, spread: Math.round(spread) }); continue; }
    const key = \`assets/\${ws.tenantId}/\${ws.id}/captura-\${shot.file}\`;
    const { rows } = await c.pool.query("select a.id, a.storage_ref from assets a join asset_libraries l on l.id=a.library_id where l.workspace_id=$1 and a.status='active' and a.storage_ref->>'objectKey'=$2", [ws.id, key]);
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

function inContainer(request) {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", ["exec", "-i", "-w", "/app", container, "node", "--input-type=module"], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    child.stdout.on("data", (b) => { stdout += b; });
    child.stderr.on("data", (b) => { stderr += b; });
    child.once("close", (code) => (code === 0 ? resolve(JSON.parse(stdout.trim().split("\n").at(-1))) : reject(new Error(stderr.slice(-300) || `código ${code}`))));
    child.stdin.end(`const request = ${JSON.stringify(request)};\n${UPDATE}`);
  });
}

const summary = [];
for (const brand of BRANDS) {
  const manifest = JSON.parse(await readFile(new URL(`library/${brand.dir}/manifest.json`, basedir), "utf8"));
  const captures = manifest.captures.filter((item) => item.sourceUrl);
  const domain = host.siteDomain(captures[0]?.sourceUrl ?? "");
  const dir = await mkdtemp(join("/var/tmp", "vorix-fotos-"));
  try {
    const shots = await host.shootSite(dir, captures.map((item) => ({ file: item.file, url: item.sourceUrl, form: item.form, ...(item.anchor ? { anchor: item.anchor } : {}), ...(item.clipUntil ? { clipUntil: item.clipUntil } : {}) })), domain);
    const ready = [];
    for (const shot of shots.filter((item) => item.ok)) {
      const capture = captures.find((item) => item.file === shot.file);
      ready.push({ file: shot.file, width: capture.width, data: (await readFile(shot.path)).toString("base64") });
    }
    const result = ready.length ? await inContainer({ workspaceId: brand.workspaceId, shots: ready }) : [];
    summary.push({ brand: brand.dir, domain, shot: shots.filter((item) => item.ok).length, failed: shots.filter((item) => !item.ok).map((item) => item.file), result });
  } catch (error) {
    summary.push({ brand: brand.dir, error: String(error?.message ?? error).slice(0, 300) });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
console.log(JSON.stringify({ time: new Date().toISOString(), siteCaptures: summary }));
