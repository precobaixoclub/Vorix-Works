// Campanha do PBC: troca as capturas paradas que não combinavam com a busca (microfone, video games) por quadros
// REAIS da própria gravação (página "Resultados para air fryer"), para a prova contar a mesma história da busca.
// Registra os quadros como materiais da marca (Screenshot do site), arquiva os dois antigos (o arquivo fica) e
// atualiza os anexos da pauta de teste pelo repositório oficial. Roda no container da API.
// Uso: node pbc-results-stills.mjs <res-a.jpg> <res-b.jpg>
import { readFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import { buildApiContainer } from "/app/dist/interfaces/api/di/container.js";
import { loadApiConfig } from "/app/dist/interfaces/api/config/api-config.js";
import { parseManualEditorialIdea } from "/app/dist/domain/editorial/editorial-idea.model.js";

const TENANT = "tenant-vorix";
const WORKSPACE = "workspace-mwmu8kgf-uhe66l";
const EXTERNAL_ID = "PBC-TESTE-VIDEO-001";
// Uso: node pbc-results-stills.mjs <res-a.jpg> <res-b.jpg> "<busca>" — arquiva os quadros de resultado anteriores.
const files = process.argv.slice(2, 4);
const query = process.argv[4] ?? "air fryer";
const c = buildApiContainer(loadApiConfig());
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
try {
  const idea = (await c.editorialIdeaRepository.listByWorkspace(WORKSPACE)).find((item) => item.externalId === EXTERNAL_ID);
  if (!idea) throw new Error("pauta de teste não encontrada");
  const { rows: [library] } = await db.query("select id from asset_libraries where workspace_id=$1", [WORKSPACE]);
  const { rows: previous } = await db.query(`select id from assets where library_id=$1 and status='active' and (storage_ref->>'objectKey' like $2 or id = any($3))`, [library.id, `assets/${TENANT}/${WORKSPACE}/site-pbc-resultados-%`, ["asset-mx0klx0p-9f0b2b", "asset-mx0klx7b-f0c524"]]);
  const OLD = previous.map((row) => row.id);
  const urls = [];
  for (const [index, file] of files.entries()) {
    const bytes = await readFile(file);
    const key = `assets/${TENANT}/${WORKSPACE}/site-pbc-resultados-${index + 1}-${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}.jpg`;
    const { url } = await c.objectStorage.put({ key, body: bytes, contentType: "image/jpeg" });
    urls.push(url);
    const { rows: [exists] } = await db.query("select id from assets where storage_ref->>'objectKey'=$1", [key]);
    if (!exists) await db.query(`insert into assets (id, library_id, kind, name, status, created_at, updated_at, tags, storage_ref, material_type, ai_instructions, usage_rule, usage_priority)
      values ($1,$2,'mockup',$3,'active',now(),now(),$4,$5,'screenshot_site',$6,$7,null)`,
      [`asset-${Date.now().toString(36)}-${randomUUID().slice(0, 6)}`, library.id, `Site PBC (celular) — resultados da busca por ${query} (${index + 1}/2)`, ["site", "captura real", "celular", "busca"],
        JSON.stringify({ provider: "object_storage", objectKey: key, metadata: { url, contentType: "image/jpeg" } }),
        `Quadro real da gravação do site no celular (28/11/2026): página de resultados da busca por ${query}, com ofertas de lojas diferentes lado a lado (selo da loja em cada card) e o botão Comparar preços. Use como prova de que o site reúne as lojas.`,
        "Não aproximar preços nem percentuais — são da data da gravação. Não redesenhar a interface."]);
  }
  const archived = await db.query(`update assets set status='archived', archived_at=now(), updated_at=now() where id = any($1) and status='active' and storage_ref->>'objectKey' <> all($2) returning id`, [OLD, urls.map((url) => url.slice(url.indexOf("assets/")))]);
  const first = idea.referenceImages[0];
  const content = parseManualEditorialIdea({
    title: idea.title, format: idea.format, priority: idea.priority, category: idea.category, approach: idea.approach, commercialObjective: idea.commercialObjective,
    targetAudience: idea.targetAudience, concept: idea.concept, keyMessage: idea.keyMessage, visualDirection: idea.visualDirection, narrativeStructure: idea.narrativeStructure,
    caption: idea.caption, cta: idea.cta, creativePrompt: idea.creativePrompt, referenceImages: [first, ...urls], referenceVideos: idea.referenceVideos,
  }, EXTERNAL_ID);
  const { externalId, suggestedDate, ...patch } = content;
  const updated = await c.editorialIdeaRepository.replaceContent(WORKSPACE, idea.id, patch);
  console.log(JSON.stringify({ idea: updated?.id, status: updated?.status, referenceImages: updated?.referenceImages.length, archived: archived.rows.map((row) => row.id), urls: urls.length }));
} finally {
  await db.end();
}
process.exit(0);
