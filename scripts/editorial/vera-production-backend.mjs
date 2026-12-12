/**
 * FILA DE PRODUÇÃO DA VERA — lado do banco (12/12/2026). Roda DENTRO do contêiner da API, pela mesma ponte do piloto
 * (`docker exec -i zuno-zuno-api-1 node --input-type=module`, com `const request = {...};` antes deste código), e só mexe
 * na fila production_requests e em leituras da ideia, da regra de aprovação e das publicações. NÃO conhece o motor:
 * quem produz é o piloto oficial (codex-social-schedule.mjs), chamado por vera-production.mjs. Trocar o motor de imagem ou
 * de vídeo não muda nada aqui — o elo entre o pedido e a peça é a publicação que o motor cria para a ideia.
 *
 * Ações: claim (pega o pedido mais antigo e confere se pode produzir), planned (horário reservado), finish (liga a peça
 * criada ao pedido ou registra a falha com o motivo).
 */

/** Produção que passou disso sem concluir foi interrompida (o piloto tem limite de 45 min). */
export const STALE_CLAIM_MINUTES = 90;

const FAIL = (message) => ({ fail: message });

/** Confere se o pedido pode ir para o motor (puro). Devolve { fail } com o motivo legível, ou {}. */
export function productionBlock({ request, idea, rule, allowVideo = false }) {
  if (!idea) return FAIL("a ideia não existe mais no Bolsão");
  if (!rule?.enabled) return FAIL("a aprovação pelo WhatsApp não está ligada nesta empresa — nada é produzido sem ela");
  if (request.format === "video" && !allowVideo) return FAIL("vídeo sob demanda pausado durante a investigação do motor de vídeo");
  if (!["single_image", "carousel"].includes(request.format) && !(request.format === "video" && allowVideo)) return FAIL(`formato ${request.format} sem produção sob demanda`);
  if (idea.status !== "available") return FAIL(`a ideia não está mais disponível (estado: ${idea.status})`);
  if (idea.format !== request.format) return FAIL(`a ideia mudou de formato (${idea.format}) depois do pedido`);
  return {};
}

/** Motivo legível a partir da saída do piloto (puro): última linha JSON com "error", ou a última linha útil. */
export function failureReason(output, exitCode) {
  const lines = String(output ?? "").split("\n").map((line) => line.trim()).filter(Boolean);
  for (const line of [...lines].reverse()) {
    if (!line.startsWith("{")) continue;
    try {
      const value = JSON.parse(line);
      const error = value?.error ?? value?.erro ?? value?.motivo;
      if (typeof error === "string" && error.trim()) return error.trim().slice(0, 300);
    } catch { /* linha não é JSON */ }
  }
  const known = lines.reverse().find((line) => /^(PAUTA_VENCIDA|MATERIAL_PENDENTE|IMPEDIMENTO|Error:|REFACAO_NAO_COMPROVADA)/.test(line));
  if (known) return known.replace(/^Error:\s*/, "").slice(0, 300);
  return `o motor terminou sem criar a peça (código ${exitCode ?? "?"})`;
}

export async function handleProductionRequest(request, query, nowIso = new Date().toISOString()) {
  const action = request?.action;
  if (action === "claim") {
    const workspaces = Array.isArray(request.workspaces) ? request.workspaces.map(String) : [];
    if (!workspaces.length) return { request: null };
    const staleBefore = new Date(Date.parse(nowIso) - STALE_CLAIM_MINUTES * 60_000).toISOString();
    const { rows: stale } = await query(`update production_requests set status='failed', completed_at=$1, error='a produção foi interrompida antes de terminar', detail=null
      where status='claimed' and claimed_at < $2 returning id`, [nowIso, staleBefore]);
    const { rows } = await query(`update production_requests set status='claimed', claimed_at=$1, detail='em produção no motor oficial'
      where id = (select id from production_requests where status='pending' and workspace_id = any($2::text[]) order by created_at limit 1 for update skip locked)
      returning *`, [nowIso, workspaces]);
    const row = rows[0];
    if (!row) return { request: null, stale: stale.map((item) => item.id) };
    const { rows: ideas } = await query(`select id, external_id, status, format, scheduled_date::text as scheduled_date from editorial_ideas where id=$1 and workspace_id=$2 and tenant_id=$3`, [row.idea_id, row.workspace_id, row.tenant_id]);
    const { rows: rules } = await query(`select enabled from whatsapp_approval_rules where tenant_id=$1 and workspace_id=$2`, [row.tenant_id, row.workspace_id]);
    const idea = ideas[0] ? { id: String(ideas[0].id), externalId: String(ideas[0].external_id ?? ""), status: String(ideas[0].status), format: String(ideas[0].format), scheduledDate: ideas[0].scheduled_date ? String(ideas[0].scheduled_date).slice(0, 10) : undefined } : undefined;
    const blocked = productionBlock({ request: { format: String(row.format) }, idea, rule: rules[0], allowVideo: request.allowVideo === true });
    if (blocked.fail) {
      await query(`update production_requests set status='failed', completed_at=$2, error=$3, detail=null where id=$1`, [row.id, nowIso, blocked.fail]);
      return { request: null, refused: { id: String(row.id), reason: blocked.fail }, stale: stale.map((item) => item.id) };
    }
    return {
      request: { id: String(row.id), tenantId: String(row.tenant_id), workspaceId: String(row.workspace_id), ideaId: idea.id, ideaCode: idea.externalId, format: String(row.format),
        claimedAt: nowIso, ...(row.target_local ? { targetLocal: String(row.target_local) } : {}), ...(idea.scheduledDate ? { ideaDate: idea.scheduledDate } : {}) },
      stale: stale.map((item) => item.id),
    };
  }
  if (action === "planned") {
    await query(`update production_requests set planned_slot=$2, detail=$3 where id=$1 and status='claimed'`, [String(request.id), String(request.slot), `em produção no motor oficial (horário reservado ${String(request.slot).replace("T", " ")})`]);
    return { ok: true };
  }
  if (action === "fail") {
    await query(`update production_requests set status='failed', completed_at=$2, error=$3, detail=null where id=$1 and status='claimed'`, [String(request.id), nowIso, String(request.reason ?? "falha").slice(0, 300)]);
    return { ok: true };
  }
  if (action === "finish") {
    const { rows } = await query(`select * from production_requests where id=$1`, [String(request.id)]);
    const row = rows[0];
    if (!row || row.status !== "claimed") return { ok: false, reason: "pedido não está em produção" };
    // Elo motor → pedido: a publicação que o motor criou para ESTA ideia depois que o pedido foi pego.
    const { rows: plans } = await query(`select id from publication_plans where tenant_id=$1 and workspace_id=$2
      and source_artifacts->0->'payload'->>'editorialIdeaId' = $3 and created_at >= $4 and state <> 'cancelled' order by created_at`,
    [row.tenant_id, row.workspace_id, row.idea_id, new Date(Date.parse(row.claimed_at instanceof Date ? row.claimed_at.toISOString() : row.claimed_at) - 60_000).toISOString()]);
    if (plans.length) {
      await query(`update production_requests set status='done', completed_at=$2, publication_ids=$3::text[], error=null, detail='pronta e enviada para aprovação' where id=$1`, [row.id, nowIso, plans.map((plan) => String(plan.id))]);
      return { ok: true, status: "done", publications: plans.map((plan) => String(plan.id)) };
    }
    const reason = failureReason(request.output, request.exitCode);
    await query(`update production_requests set status='failed', completed_at=$2, error=$3, detail=null where id=$1`, [row.id, nowIso, reason]);
    return { ok: true, status: "failed", reason };
  }
  throw new Error(`ação desconhecida: ${action}`);
}

// Execução pela ponte do contêiner: `request` vem declarado antes deste código.
if (typeof request !== "undefined") {
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  try {
    const result = await handleProductionRequest(request, (sql, params) => pool.query(sql, params));
    console.log(JSON.stringify(result));
  } finally {
    await pool.end();
  }
}
