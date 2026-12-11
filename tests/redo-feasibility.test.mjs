import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { feasibilityLines, materialResumeLines, redoImpediment } from "../scripts/editorial/redo-feasibility.mjs";
import { BLOCKED_LINE, createDesignerMonitor, designerBlocked, designerLimits, designerPrompt, designerSchema, designPackage, DESIGNER_PROFILES } from "../scripts/editorial/design-studio.mjs";
import { claudeLimitState, createServerClaude, relayUsageRow } from "../scripts/editorial/ai-relay.mjs";
import { claudeFallbackEnv } from "../scripts/editorial/ai-providers.mjs";
import { claudeUsageDetail } from "../scripts/editorial/claude-ask.mjs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

// Caso real (07/12/2026, refação RAA-049): "Foto do casal na capa" sem foto de casal na Biblioteca.
const RAA_INVENTORY = [
  { name: "Painel do casal", type: "screenshot", notes: "captura real da demonstração" },
  { name: "Logo Rumo ao Altar", type: "logo", notes: "" },
];

test("viabilidade: a leitura da refação recebe a Biblioteca e as ferramentas desta execução (qualquer marca)", () => {
  const lines = feasibilityLines(RAA_INVENTORY, { imageGeneration: false }).join("\n");
  assert.match(lines, /VIABILIDADE — antes de qualquer produção/);
  assert.match(lines, /- Painel do casal \(screenshot\) — captura real da demonstração/);
  assert.match(lines, /gerar fotografia nova: NÃO/);
  assert.match(lines, /editar o conteúdo de uma captura real do produto .*: não/);
  assert.match(lines, /banco de imagens licenciadas: não configurado/);
  assert.match(lines, /se ele pediu "foto", desenho não atende/);
  assert.match(lines, /nunca proponha trocar o pedido por outra ideia/);
  assert.match(feasibilityLines([], { imageGeneration: true }).join("\n"), /nenhum cadastrado\.[\s\S]*gerar fotografia nova: sim/);
});

test("viabilidade: impedimento só com item exigido indisponível E pedido ao cliente; alternativa válida não bloqueia", () => {
  const blocked = redoImpediment({
    needs: [{ what: "fotografia realista de um casal feliz", available: false, source: "" }, { what: "captura do painel", available: true, source: "Painel do casal" }],
    blocked: "Falta uma fotografia real de casal para a capa da demonstração.",
    materialRequest: "Envie uma fotografia realista e autorizada de um casal feliz,   na vertical.",
  });
  assert.deepEqual(blocked.missing, ["fotografia realista de um casal feliz"]);
  assert.equal(blocked.request, "Envie uma fotografia realista e autorizada de um casal feliz, na vertical.");
  // Tudo disponível (ex.: "mais destaque no título"): segue para o designer mesmo se a leitura escrever um "blocked".
  assert.equal(redoImpediment({ needs: [{ what: "título maior", available: true, source: "desenho em código" }], blocked: "x", materialRequest: "y" }), undefined);
  // Sem o pedido ao cliente não há o que enviar: não para.
  assert.equal(redoImpediment({ needs: [{ what: "foto", available: false }], blocked: "falta foto", materialRequest: "" }), undefined);
  assert.equal(redoImpediment(undefined), undefined);
});

test("piloto: viabilidade na MESMA leitura da refação; impedimento para ANTES do designer com MATERIAL_PENDENTE", () => {
  const schedule = read("../scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /redoSchema\.required\.push\(/);
  assert.match(schedule, /\.\.\.feasibilityLines\(inventory, \{ imageGeneration: providerCaps\.imageGeneration !== false, focus: /);
  assert.match(schedule, /action: "asset_inventory"/);
  assert.match(schedule, /throw new Error\(`MATERIAL_PENDENTE: /);
  // Designer que declara impedimento: nenhuma outra rodada automática.
  assert.match(schedule, /operation: "designer_blocked"/);
  assert.match(schedule, /\(COTA\|ORCAMENTO_IA\|PREFLIGHT\|IMPEDIMENTO\)/);
});

test("designer: campo blocked obrigatório, impedimento curto vale, vazio não; a linha proíbe trocar o pedido", () => {
  assert.ok(designerSchema.required.includes("blocked"));
  assert.equal(designerSchema.properties.blocked.type, "string");
  assert.equal(designerBlocked({ blocked: "  falta uma fotografia de casal  " }), "falta uma fotografia de casal");
  assert.equal(designerBlocked({ blocked: "" }), undefined);
  assert.equal(designerBlocked({ blocked: "ok" }), undefined);
  assert.equal(designerBlocked(undefined), undefined);
  assert.match(BLOCKED_LINE, /NÃO substitua o pedido por outra ideia/);
  const create = designerPrompt({ pkgText: "PACOTE" });
  assert.ok(create.includes(BLOCKED_LINE));
  assert.match(create, /blocked \(""/);
});

test("refação localizada: perfil próprio, PRESERVAÇÃO no lugar da AUTONOMIA e meta de 2 a 4 respostas", () => {
  const limits = designerLimits({ mode: "refacao_local", inventory: { captures: [1, 2, 3, 4, 5] }, env: {} });
  assert.equal(limits.profile, "refacao");
  assert.equal(limits.renders, DESIGNER_PROFILES.refacao.renders);
  assert.ok(DESIGNER_PROFILES.refacao.modelCalls < DESIGNER_PROFILES.complexa.modelCalls);
  const prompt = designerPrompt({ pkgText: "PACOTE", mode: "refacao_local", budget: limits, redo: { reason: "Foto do casal na capa", code: true } });
  assert.match(prompt, /PRESERVAÇÃO: a versão reprovada/);
  assert.doesNotMatch(prompt, /AUTONOMIA:/);
  assert.match(prompt, /Motivo literal: "Foto do casal na capa"/);
  assert.match(prompt, /Meta: 2 a 4 respostas/);
  // Rodada seguinte (correção) de uma refação: o pedido do cliente continua sendo a tarefa.
  const next = designerPrompt({ pkgText: "PACOTE", fixes: ["[revisão] x"], round: 2, redo: { reason: "Foto do casal na capa" } });
  assert.match(next, /PEDIDO DO CLIENTE \(continua valendo nesta rodada\): "Foto do casal na capa"/);
  assert.match(next, /não autoriza trocar o pedido por outra ideia/);
});

test("pacote compacto da refação: sem texto aprovado repetido, conceito, memória e identidade duplicada", () => {
  const inventory = { logos: [{ file: "logo-1.png" }], captures: [{ file: "M1.png", key: "painel", width: 1080, height: 1350 }], products: [], generated: [], references: [] };
  const args = { contractText: "PAUTA: x\nPÚBLICO: y\nOBRIGATÓRIOS: logo\nRESTRIÇÕES: sem URL", concept: { name: "C", idea: "I" }, layoutIntent: "tela em x 0–50%, y 0–50%", strategyReason: "porque",
    copy: { headline: "Seu casamento organizado", support: "", cta: "Comece grátis" }, identity: { colors: [{ name: "Rosa", hex: "#e8a" }], notes: "diretrizes longas" }, memory: ["varie o enquadramento"], inventory };
  const full = designPackage(args);
  const compact = designPackage({ ...args, compact: true });
  assert.ok(compact.length < full.length * 0.7, `${compact.length} × ${full.length}`);
  assert.equal(compact.match(/Seu casamento organizado/g).length, 1);
  assert.match(compact, /OBRIGATÓRIOS: logo/);
  assert.match(compact, /RESTRIÇÕES: sem URL/);
  assert.match(compact, /CORES DA MARCA: Rosa #e8a/);
  assert.match(compact, /M1\.png/);
  assert.doesNotMatch(compact, /PAUTA: x|CONCEITO APROVADO|INTENÇÃO DO DIRETOR|MEMÓRIA CRIATIVA|DIRETRIZES DA MARCA|varie o enquadramento/);
});

test("limite de renders: o 1º pedido acima do limite fica com a guarda (que recusa e devolve); só o 2º seguido encerra", () => {
  const limits = { profile: "refacao", modelCalls: 50, toolOps: 50, renders: 2, minutes: 60, inputTokens: 0 };
  const hits = [];
  const monitor = createDesignerMonitor(limits, { onLimit: (hit) => hits.push(hit) });
  const render = (n) => monitor.line(JSON.stringify({ type: "assistant", message: { id: `m${n}`, usage: {}, content: [{ type: "tool_use", id: `t${n}`, name: "Bash", input: { command: "node /kit/render.mjs" } }] } }));
  const refuse = (n) => monitor.line(JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: `t${n}`, content: "limite de 2 renders desta sessão atingido — finalize agora com a resposta final (este pedido não contou como render)" }] } }));
  render(1); render(2); render(3);
  assert.equal(hits.length, 0, "a 3ª (guarda recusa) não mata a sessão — caso T1 r2 da RAA-049");
  refuse(3);
  assert.equal(monitor.status().renders, 2);
  render(4); render(5);
  assert.equal(hits.length, 1, "guarda ignorada duas vezes: encerra");
  const guard = read("../scripts/editorial/art-studio/designer-render.mjs");
  assert.match(guard, /finalize agora com a resposta final; a última versão sem problemas está preservada \(este pedido não contou como render\)/);
});

test("cota do Claude: limite de uso vira estado gravado com horário; outro erro não é cota", () => {
  const now = Date.parse("2026-12-07T23:00:00Z");
  const epoch = Math.floor(Date.parse("2026-12-08T03:00:00Z") / 1000);
  const state = claudeLimitState(`Claude falhou (error): Claude AI usage limit reached|${epoch}`, now);
  assert.equal(state.blockedUntil, "2026-12-08T03:00:00.000Z");
  assert.equal(claudeLimitState("You've hit your limit · resets 3am", now).blockedUntil, "2026-12-08T00:00:00.000Z", "sem horário: 60 min");
  assert.equal(claudeLimitState("Claude sem resposta JSON: timeout", now), undefined);
});

test("cota do Claude: a chamada grava o estado e falha como COTA_CLAUDE; o custo de tabela vai para o registro", async () => {
  const written = [];
  const limited = createServerClaude({ env: {}, ask: async () => { throw new Error("Claude falhou (error): Claude AI usage limit reached|9999999999"); }, recordQuota: async (state) => written.push(state) });
  await assert.rejects(limited.ask({ step: "revisao", prompt: "p", schema: {} }), /^Error: COTA_CLAUDE: Cota da assinatura do Claude do servidor esgotada — bloqueada até /);
  assert.equal(written.length, 1);
  const other = createServerClaude({ env: {}, ask: async () => { throw new Error("timeout"); }, recordQuota: async (state) => written.push(state) });
  await assert.rejects(other.ask({ step: "revisao", prompt: "p", schema: {} }), /^Error: timeout$/);
  assert.equal(written.length, 1, "erro comum não grava cota");
  const ok = createServerClaude({ env: {}, ask: async () => ({ output: { a: 1 }, usage: { inputTokens: 10, outputTokens: 2 }, detail: { costUSD: 0.0123, turns: 1 } }) });
  const { meta } = await ok.ask({ step: "leitura", prompt: "p", schema: {} });
  assert.equal(meta.costUSD, 0.0123);
  assert.equal(relayUsageRow(meta).costUSD, 0.0123);
  assert.equal(claudeUsageDetail({ total_cost_usd: 0.25, usage: {} }).costUSD, 0.25);
  assert.equal(claudeUsageDetail({ usage: {}, modelUsage: { a: { costUSD: 0.1 }, b: { costUSD: 0.05 } } }).costUSD, 0.15000000000000002);
});

test("reserva: os dois provedores sem cota = nenhuma alternância (a refação volta à fila sem abrir o piloto)", () => {
  assert.equal(claudeFallbackEnv({}, "cota codex", { claudeReady: false }), undefined);
  const schedule = read("../scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /const claudeReady = existsSync\("\/etc\/vorix-claude\/oauth-token"\) && !quotaBlocked\(await readQuotaState\(CLAUDE_QUOTA_FILE\)/);
  assert.match(schedule, /if \(\/COTA_CLAUDE\/\.test\(String\(error\?\.message\)\)\) codexQuota \?\?= /);
  assert.match(schedule, /const claudeStored = relay\?\.server && !CLAUDE_KEY_ACCESS && \(!relay\.resumed \|\| resumeGenerate\) && !probeImage \? quotaBlocked\(await readQuotaState\(CLAUDE_QUOTA_FILE\)\)/);
  const redo = read("../scripts/editorial/codex-social-redo.mjs");
  assert.match(redo, /const claudeReady = existsSync\("\/etc\/vorix-claude\/oauth-token"\) && !claudeBlocked;/);
  assert.match(redo, /serverClaude \? \(claudeBlocked \? `COTA_CLAUDE: /);
});

test("executor e fila: material pendente guarda o motivo, não repete o pedido e retoma só com material novo", () => {
  const redo = read("../scripts/editorial/codex-social-redo.mjs");
  assert.match(redo, /function materialPending\(stderr\)/);
  assert.match(redo, /\(\?:MATERIAL_PENDENTE\|IMPEDIMENTO\): /);
  const backend = read("../scripts/editorial/codex-social-backend.mjs");
  assert.match(backend, /mode === "asset_inventory"/);
  assert.match(backend, /MATERIAL_PENDENTE/);
  assert.match(backend, /COTA_CLAUDE/);
  assert.match(backend, /greatest\(/);
  // Uma nova leitura que reescreve o pedido não reabre o aviso (o pedido sai uma vez por refação).
  assert.doesNotMatch(backend, /notified_at=case when \$3='pending'/);
  // A recaptura automática do site (2×/dia) só conta como material novo quando a tela muda de verdade.
  const captures = read("../scripts/editorial/refresh-site-captures.mjs");
  assert.match(captures, /kept: "sem mudança"/);
  assert.match(captures, /previous \? "update assets set storage_ref=\$2, updated_at=now\(\) where id=\$1" : "update assets set storage_ref=\$2 where id=\$1"/);
});

test("retomada com material: a leitura recebe o pedido feito e as IMAGENS dos materiais novos, numeradas depois da arte", () => {
  const lines = materialResumeLines({ request: "foto de casal feliz na capa da demonstração", fresh: [{ name: "Captura real — Capa do site do casal (demonstração)", image: "AAA" }, { name: "Logo", image: undefined }] }, 2).join("\n");
  assert.match(lines, /RETOMADA: .*Pedido feito ao cliente: "foto de casal feliz na capa da demonstração"/);
  assert.match(lines, /- Captura real — Capa do site do casal \(demonstração\) \(imagem 2 anexada\)/);
  assert.match(lines, /- Logo \(sem imagem\)/);
  assert.match(lines, /bloqueie de novo só se ainda faltar o essencial/);
  assert.deepEqual(materialResumeLines(undefined, 2), []);
  const schedule = read("../scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /\.\.\.materialResumeLines\(job\.material, firstMaterialImage\)/);
  assert.match(schedule, /material-novo-\$\{index \+ 1\}\.jpg/);
  const backend = read("../scripts/editorial/codex-social-backend.mjs");
  assert.match(backend, /returning r\.id, r\.publication_id, r\.idea_id, r\.reason, r\.attempt, r\.slot, p\.prev_detail, p\.prev_updated/);
  assert.match(backend, /material = \{ request: \(cut >= 0 \? text\.slice\(0, cut\) : text\)\.trim\(\)/);
});
