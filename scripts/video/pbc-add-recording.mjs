// Registra a GRAVAÇÃO DE TELA real do site do PBC (busca "air fryer" → resultados) na biblioteca da marca como
// "Gravação de tela": o piloto passa a usá-la como prova do benefício (screen_recording). Idempotente pelo hash.
// Roda no container da API (mesmo dist). Uso: node pbc-add-recording.mjs <arquivo.mp4>
import { readFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import { buildApiContainer } from "/app/dist/interfaces/api/di/container.js";
import { loadApiConfig } from "/app/dist/interfaces/api/config/api-config.js";

const TENANT = "tenant-vorix";
const WORKSPACE = "workspace-mwmu8kgf-uhe66l";
const file = process.argv[2];
if (!file) throw new Error("Uso: node pbc-add-recording.mjs <arquivo.mp4>");
const c = buildApiContainer(loadApiConfig());
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
try {
  const bytes = await readFile(file);
  const key = `assets/${TENANT}/${WORKSPACE}/site-pbc-gravacao-busca-${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}.mp4`;
  const { rows: [existing] } = await db.query("select id from assets where storage_ref->>'objectKey'=$1", [key]);
  if (existing) {
    console.log(JSON.stringify({ reused: existing.id, key }));
  } else {
    const { rows: [library] } = await db.query("select id from asset_libraries where workspace_id=$1", [WORKSPACE]);
    const { url } = await c.objectStorage.put({ key, body: bytes, contentType: "video/mp4" });
    const id = `asset-${Date.now().toString(36)}-${randomUUID().slice(0, 6)}`;
    await db.query(`insert into assets (id, library_id, kind, name, status, created_at, updated_at, tags, storage_ref, material_type, ai_instructions, usage_rule, usage_priority)
      values ($1,$2,'video','Site PBC (celular) — busca e resultados','active',now(),now(),$3,$4,'gravacao_tela',$5,$6,null)`,
      [id, library.id, ["site", "gravação de tela", "celular", "busca"], JSON.stringify({ provider: "object_storage", objectKey: key, metadata: { url, contentType: "video/mp4" } }),
        "Gravação real do site precobaixoclub.com.br no celular (28/11/2026): a pessoa digita “air fryer”, busca e a página de resultados mostra as ofertas das lojas. Use como prova do benefício (buscar num lugar só).",
        "Não aproximar preços, percentuais nem a faixa de campanha (Cyber Monday) — são da data da gravação. Não acelerar nem editar a interface."]);
    console.log(JSON.stringify({ id, key, sizeBytes: bytes.length }));
  }
} finally {
  await db.end();
}
process.exit(0);
