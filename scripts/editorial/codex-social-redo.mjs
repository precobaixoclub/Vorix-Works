import { spawn } from "node:child_process";
import { readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { quotaBlocked, readQuotaState } from "./codex-quota.mjs";
import { claudeFallbackEnv } from "./ai-providers.mjs";
import { existsSync } from "node:fs";
import { gateRequeue, materialGate, relevanceSchema } from "./redo-feasibility.mjs";
import { appendAuxUsage, auxUsageEntry } from "./run-ledger.mjs";
import { withCommercialRights } from "./commercial-rights.mjs";
import { VIDEO_REDO_PAUSE_FILE, redoArgs, videoRedoPaused } from "./video-redo-pause.mjs";

/**
 * Refação depois da reprovação no WhatsApp (timer a cada 2 min, mesma trava do piloto).
 * A API grava o pedido de refação quando a pessoa responde "2 motivo"; aqui cada marca pega o seu pedido
 * pendente e roda o piloto só para aquela pauta (VORIX_EDITORIAL_IDEA) com o motivo (VORIX_REDO_JOB): o Codex
 * reescreve o texto / troca a peça / ajusta a cena, o Quality Gate confere e a nova versão volta para aprovação.
 * Horário original ainda com folga → agenda para ele; senão → publica assim que for aprovada.
 */

const basedir = new URL("./", import.meta.url);
const agentHome = "/var/lib/vorix-codex";
const container = "zuno-zuno-api-1";
const timezone = "America/Sao_Paulo";
const workspaces = ["workspace-mwmumsxd-fmvh3h", "workspace-mscc9pi2-jkvwbo", "workspace-mwmu8kgf-uhe66l", "workspace-cee-prelaunch-mv47cmfh"];
const localTime = () => new Intl.DateTimeFormat("sv-SE", { timeZone: timezone, dateStyle: "short", timeStyle: "short", hour12: false }).format(new Date()).replace(" ", "T");
const backend = await readFile(new URL("codex-social-backend.mjs", basedir), "utf8");

function run(program, args, { stdin = "", timeout, env } = {}) {
  return new Promise((resolve) => {
    const child = spawn(program, args, { stdio: ["pipe", "pipe", "pipe"], ...(env ? { env } : {}) });
    const out = [];
    const err = [];
    const timer = setTimeout(() => child.kill(), timeout);
    child.stdout.on("data", (bytes) => out.push(bytes));
    child.stderr.on("data", (bytes) => err.push(bytes));
    child.stdin.on("error", () => undefined);
    child.once("close", (code) => { clearTimeout(timer); resolve({ code, stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8") }); });
    child.stdin.end(stdin);
  });
}

async function callContainer(request) {
  // Autorização comercial da empresa (registro no servidor) vai junto: o backend decide o catálogo elegível com ela.
  request = await withCommercialRights(request);
  const result = await run("docker", ["exec", "-i", container, "node", "--input-type=module"], { stdin: `const request = ${JSON.stringify(request)};\n${backend}`, timeout: 180000 });
  if (result.code !== 0) throw new Error(result.stderr.trim().split("\n").slice(-3).join(" ") || `código ${result.code}`);
  return JSON.parse(result.stdout.trim().split("\n").at(-1));
}

/**
 * Impedimento na saída do piloto (puro): MATERIAL_PENDENTE (leitura provou que falta material — já é o pedido ao cliente) ou
 * IMPEDIMENTO (o designer declarou o que falta). Devolve o texto do pedido ou undefined.
 */
function materialPending(stderr) {
  const found = String(stderr ?? "").match(/(?:MATERIAL_PENDENTE|IMPEDIMENTO): ([^"\n\\]{8,400})/);
  return found ? found[1].trim() : undefined;
}

/**
 * ESPERA MANUAL (08/12/2026): refações que o responsável mandou segurar ({ "ids": ["redo-…"] } em redo-hold.json) não são
 * pegas — nem o portão nem o piloto rodam para elas. Arquivo ausente = nenhuma.
 */
async function heldRedos() {
  try { const held = JSON.parse(await readFile(join(agentHome, "redo-hold.json"), "utf8")); return Array.isArray(held?.ids) ? held.ids.map(String).slice(0, 50) : []; } catch { return []; }
}

/**
 * RETOMADA INTELIGENTE (08/12/2026): antes de abrir o piloto para uma refação que esperava material, perfila SÓ o material
 * novo (Haiku, modo enxuto) e confere, em texto, se ele tem a ver com o pedido feito ao cliente. Cada chamada vai para o
 * registro de auxiliares. Falha do portão → segue como antes (a leitura da refação, que vê as imagens, decide).
 */
async function checkMaterial(workspaceId, job) {
  const ledgerDir = process.env.VORIX_LEDGER_DIR || join(agentHome, "run-ledger");
  const { profileWorkspace } = await import(new URL("asset-profiler.mjs", basedir).href);
  const { claudeAsk } = await import(new URL("claude-ask.mjs", basedir).href);
  return materialGate({
    material: job.material,
    profile: async (assetIds) => {
      const result = await profileWorkspace({ workspaceId, assetIds, max: 3, callContainer });
      for (const call of result.calls) await appendAuxUsage(ledgerDir, { tag: "refacao:perfil-material", workspaceId, redo: job.id, model: call.model ?? null, newInput: call.newInputTokens ?? null,
        cacheWrite: call.cacheWriteTokens ?? null, cacheRead: call.cacheReadTokens ?? null, output: call.outputTokens ?? null, thinking: call.thinkingTokens ?? null, ms: call.ms ?? null, costUSD: call.costUSD ?? null,
        discarded: Boolean(call.discarded), ...(call.waste ? { waste: call.waste } : {}), costNote: "custo de tabela (API), não é cobrança da assinatura" }).catch(() => undefined);
    },
    inventory: async () => (await callContainer({ workspaceId, action: "asset_inventory" })).assets ?? [],
    ask: async (prompt) => {
      const started = Date.now();
      try {
        const res = await claudeAsk({ prompt, schema: relevanceSchema, model: process.env.VORIX_PROFILE_MODEL || "haiku", timeout: 180000, maxTurns: 3, tag: "refacao:relevancia", lean: true });
        await appendAuxUsage(ledgerDir, { ...auxUsageEntry({ tag: "refacao:relevancia", workspaceId, detail: res.detail, ms: Date.now() - started }), redo: job.id }).catch(() => undefined);
        return res.output;
      } catch (error) {
        await appendAuxUsage(ledgerDir, { ...auxUsageEntry({ tag: "refacao:relevancia", workspaceId, ms: Date.now() - started, discarded: true, waste: String(error?.message ?? error).slice(0, 160) }), redo: job.id }).catch(() => undefined);
        throw error;
      }
    },
  });
}

const minutesUntil = (slot) => (Date.parse(`${slot}:00-03:00`) - Date.now()) / 60000;

/**
 * Horário original com pelo menos 15 min de folga hoje: agenda para ele. Horário 12h/19h de OUTRO dia ainda por vir (até 7
 * dias, 07/12/2026): agenda para ele com VORIX_SLOT_DATE — antes caía em "publica quando aprovada" e a peça de amanhã sairia
 * no momento da aprovação. Senão: publica quando aprovada.
 */
function plan(job, today = localTime().slice(0, 10), minutes = minutesUntil) {
  if (job.slot && job.slot.slice(0, 10) === today && minutes(job.slot) > 15) return { hour: job.slot.slice(11, 13), mode: "schedule" };
  const hour = job.slot?.slice(11, 13);
  if (job.slot && job.slot.slice(0, 10) > today && (hour === "12" || hour === "19") && minutes(job.slot) > 15 && minutes(job.slot) <= 7 * 24 * 60) return { hour, mode: "schedule", slotDate: job.slot.slice(0, 10) };
  return { hour: hour === "12" || hour === "19" ? hour : "19", mode: "publish" };
}

// Provedor (07/12/2026): com VORIX_AI_PROVIDER=claude (Claude do servidor, execução avulsa) a cota do Codex não vale e o
// executor pode ser restrito a uma marca (argumento). O timer não define nada disso: comportamento de produção igual.
const serverClaude = process.env.VORIX_AI_PROVIDER === "claude";
const args = redoArgs(process.argv.slice(2));
if (args.error) { console.error(args.error); process.exit(2); }
const onlyWorkspace = args.workspace;
// PAUSA DA REFAÇÃO AUTOMÁTICA DE VÍDEO (12/12/2026, video-redo-pause.mjs): lida a cada execução; o backend retém o pedido de
// vídeo (pendente, motivo intacto) em vez de executá-lo. Pedido manual (--pedido=<redo-id>) roda mesmo retido.
const videoPause = videoRedoPaused(await readFile(join(agentHome, VIDEO_REDO_PAUSE_FILE), "utf8").catch(() => undefined));
const manualRedo = args.redoId;

// Validação pendente guardada há mais de 3 dias (refação substituída ou cancelada): descartada.
try {
  const dir = join(agentHome, "redo-pending");
  for (const name of await readdir(dir)) {
    const info = await stat(join(dir, name)).catch(() => undefined);
    if (info && Date.now() - info.mtimeMs > 3 * 24 * 60 * 60 * 1000) await rm(join(dir, name), { force: true });
  }
} catch { /* sem pasta de validação pendente */ }

for (const workspaceId of onlyWorkspace ? workspaces.filter((item) => item === onlyWorkspace) : workspaces) {
  for (let round = 0; round < (manualRedo ? 1 : 3); round += 1) {
    let job;
    let requeued;
    let retained;
    try {
      ({ job, requeued, retained } = await callContainer({ workspaceId, action: "claim_redo", holdIds: await heldRedos(), videoPause, ...(manualRedo ? { redoId: manualRedo } : {}) }));
    } catch (error) {
      console.error(JSON.stringify({ workspace: workspaceId, error: `refação: ${error.message}`.slice(0, 400) }));
      break;
    }
    // Material "novo" sem mudança real de conteúdo (ex.: captura atualizada só pelo relógio): a refação voltou a esperar
    // no próprio backend, sem abrir o piloto — segue para a próxima refação desta marca.
    if (Array.isArray(retained)) for (const item of retained) console.log(JSON.stringify({ time: new Date().toISOString(), workspace: workspaceId, redo: item.id, retida: item.detail }));
    if (!job && manualRedo) console.error(JSON.stringify({ workspace: workspaceId, redo: manualRedo, error: "pedido manual não encontrado, não pendente ou em espera (redo-hold.json)" }));
    if (!job && requeued) { console.log(JSON.stringify({ time: new Date().toISOString(), workspace: workspaceId, redo: requeued.id, retomada: "aguardar", motivo: requeued.reason, materiais: requeued.unchanged })); continue; }
    if (!job) break;
    // Cota do Codex sabidamente esgotada (estado gravado, codex-quota.mjs): a refação de imagem volta para a fila SEM abrir
    // o piloto — antes cada retomada (a cada 30 min) abria um processo só para descobrir a cota de novo. Vídeo segue.
    // RESERVA AUTOMÁTICA (07/12/2026): com o Claude do servidor disponível, a refação de imagem NÃO volta para a fila — o
    // piloto troca sozinho de provedor (claudeFallbackEnv). Sem o Claude (ou VORIX_CLAUDE_FALLBACK=off), segue como antes.
    // COTA DO CLAUDE (07/12/2026): estado gravado pelo próprio Claude (ai-relay.mjs). Os dois sem cota = a refação volta
    // para a fila SEM abrir o piloto (nada de alternar entre provedores indisponíveis); a fila tenta de novo em 30 min.
    const codexBlocked = job.video || serverClaude ? undefined : quotaBlocked(await readQuotaState(join(agentHome, "codex-quota.json")));
    const claudeBlocked = job.video ? undefined : quotaBlocked(await readQuotaState(join(agentHome, "claude-quota.json")));
    const claudeReady = existsSync("/etc/vorix-claude/oauth-token") && !claudeBlocked;
    // CONTINGÊNCIA PELA API (08/12/2026): sem o Claude, mas com a contingência ligada no painel (chave ativa e folga), o
    // piloto troca sozinho para a API — a refação NÃO volta para a fila. Desligada (padrão): exatamente como antes.
    const apiReady = !serverClaude && codexBlocked && !claudeFallbackEnv(process.env, codexBlocked, { claudeReady }) && !process.env.VORIX_CODEX_AUTH
      ? await callContainer({ action: "ai_provider_policy" }).then((policy) => policy?.available === true && policy.contingency === true && policy.keyStatus === "active" && policy.budgetOk === true).catch(() => false)
      : false;
    const quota = serverClaude ? (claudeBlocked ? `COTA_CLAUDE: ${claudeBlocked}` : undefined)
      : codexBlocked && !apiReady && !claudeFallbackEnv(process.env, codexBlocked, { claudeReady }) ? `COTA_CODEX: ${codexBlocked}${claudeBlocked ? ` | Claude: ${claudeBlocked}` : ""}` : undefined;
    if (quota) {
      await callContainer({ workspaceId, action: "finish_redo", jobId: job.id, status: "pending", detail: quota.slice(0, 600) })
        .catch((error) => console.error(JSON.stringify({ workspace: workspaceId, redo: job.id, error: `falha ao devolver à fila: ${error.message}`.slice(0, 300) })));
      break;
    }
    // RETOMADA INTELIGENTE: material novo que não tem a ver com o pedido não reabre o designer; relevante mas insuficiente
    // → UM retorno ao cliente sobre aquele material (o backend só libera o aviso para um material diferente do último).
    if (job.material && !job.video) {
      const gate = await checkMaterial(workspaceId, job).catch((error) => ({ action: "seguir", reason: `portão indisponível: ${String(error?.message ?? error).slice(0, 160)}` }));
      console.log(JSON.stringify({ time: new Date().toISOString(), workspace: workspaceId, redo: job.id, retomada: gate.action, ...(gate.reason ? { motivo: gate.reason } : {}), ...(gate.by ? { material: gate.by.name } : {}), ...(gate.feedback ? { retorno: gate.feedback } : {}), ...(gate.repeated ? { repetido: true } : {}) }));
      if (gate.action === "aguardar" || gate.action === "retorno") {
        const requeue = gateRequeue(job.material, gate);
        await callContainer({ workspaceId, action: "finish_redo", jobId: job.id, status: "pending", detail: requeue.detail, notifyAgain: requeue.notifyAgain })
          .catch((error) => console.error(JSON.stringify({ workspace: workspaceId, redo: job.id, error: `falha ao devolver à espera do material: ${error.message}`.slice(0, 300) })));
        continue;
      }
    }
    const file = join(agentHome, "jobs", `redo-${job.id}.json`);
    const { hour, mode, slotDate } = plan(job);
    let failure;
    try {
      await writeFile(file, JSON.stringify(job), { mode: 0o600 });
      // Vídeo (Reels) reprovado: o orquestrador de vídeo refaz a partir da versão reprovada (mesmo Codex, mesma trava).
      const video = Boolean(job.video);
      const runOnce = () => run("/usr/bin/node", video ? [new URL("codex-social-video.mjs", basedir).pathname, "redo", workspaceId] : [new URL("codex-social-schedule.mjs", basedir).pathname, hour, mode, workspaceId], {
        timeout: 40 * 60000, env: { ...process.env, VORIX_EDITORIAL_IDEA: job.idea.externalId ?? job.idea.id, VORIX_REDO_JOB: file, ...(slotDate ? { VORIX_SLOT_DATE: slotDate } : {}) },
      });
      let result = await runOnce();
      // IMPEDIMENTO (07/12/2026): a leitura provou que falta material (MATERIAL_PENDENTE) ou o designer declarou o que falta
      // (IMPEDIMENTO) → nenhuma nova tentativa; o pedido fica aguardando material (ver o fim deste laço).
      const impediment = !video && result.code !== 0 ? materialPending(result.stderr) : undefined;
      // PROVA DE CORREÇÃO: a refação não resolveu o motivo (o revisor comparou antes × depois) → UMA nova tentativa com o
      // que faltou. Na segunda, o piloto manda para revisão manual em vez de reenviar (ver redo-verification.mjs).
      const unproven = !video && !impediment && result.code !== 0 ? result.stderr.match(/REFACAO_NAO_COMPROVADA: ([^"\n]{1,400})/) : null;
      if (unproven) {
        console.error(JSON.stringify({ workspace: workspaceId, redo: job.id, retry: "refação não comprovada", feedback: unproven[1].slice(0, 300) }));
        await writeFile(file, JSON.stringify({ ...job, verifyFeedback: unproven[1].slice(0, 400) }), { mode: 0o600 });
        result = await runOnce();
      }
      const last = result.stdout.trim().split("\n").at(-1) ?? "";
      if (result.code !== 0 || !/"(scheduled|submitted)"/.test(last)) {
        const detail = result.stderr.trim().split("\n").at(-1) ?? "";
        let message = detail;
        try { message = JSON.parse(detail).error ?? detail; } catch { /* linha não-JSON */ }
        // Para o aprovador: só a primeira linha, sem rastro técnico ("Error:", pilha, versão do Node).
        failure = (message || `a refação terminou sem publicação (${last.slice(0, 200)})`).replace(/^QUALITY_GATE:\s*/, "")
          .split("\n")[0].replace(/\bError:\s*/g, "").replace(/\bQUALITY_[A-Z_]+:\s*/g, "").trim();
        console.error(JSON.stringify({ workspace: workspaceId, redo: job.id, stderr: result.stderr.trim().split("\n").slice(-25).join("\n").slice(0, 4000) }));
        if (impediment) failure = `MATERIAL_PENDENTE: ${impediment}`;
      }
      console.log(JSON.stringify({ time: new Date().toISOString(), workspace: workspaceId, redo: job.id, attempt: job.attempt, mode, hour, ok: !failure, ...(failure ? { error: failure.slice(0, 400) } : {}) }));
    } catch (error) {
      failure = error.message;
    } finally {
      await rm(file, { force: true });
    }
    // Revisor indisponível na prova de correção: a arte refeita ficou guardada (redo-pending) e NÃO vai ao cliente sem
    // verificação — a refação volta para a fila e a próxima rodada só confere e envia (sem gerar de novo).
    if (failure && /REFACAO_VALIDACAO_PENDENTE/.test(failure)) {
      await callContainer({ workspaceId, action: "finish_redo", jobId: job.id, status: "pending", detail: `VALIDACAO_PENDENTE: ${failure.replace(/^.*REFACAO_VALIDACAO_PENDENTE:\s*/, "")}`.slice(0, 600) })
        .catch((error) => console.error(JSON.stringify({ workspace: workspaceId, redo: job.id, error: `falha ao devolver à fila: ${error.message}`.slice(0, 300) })));
      break;
    }
    // AGUARDANDO MATERIAL: a refação NÃO falha nem volta ao Bolsão — fica pendente com o pedido do material; o aprovador
    // recebe o pedido uma vez pelo WhatsApp e ela só volta quando a Biblioteca receber material novo (claim_redo).
    if (failure && /^MATERIAL_PENDENTE: /.test(failure)) {
      await callContainer({ workspaceId, action: "finish_redo", jobId: job.id, status: "pending", detail: failure.slice(0, 600) })
        .catch((error) => console.error(JSON.stringify({ workspace: workspaceId, redo: job.id, error: `falha ao registrar a espera do material: ${error.message}`.slice(0, 300) })));
      break;
    }
    // Sem cota do Claude (provedor da reserva): mesma espera da cota do Codex.
    if (failure && /COTA_CLAUDE/.test(failure)) {
      await callContainer({ workspaceId, action: "finish_redo", jobId: job.id, status: "pending", detail: `COTA_CLAUDE: ${failure.replace(/^.*COTA_CLAUDE:\s*/, "")}`.slice(0, 600) })
        .catch((error) => console.error(JSON.stringify({ workspace: workspaceId, redo: job.id, error: `falha ao devolver à fila: ${error.message}`.slice(0, 300) })));
      break;
    }
    // Sem cota do Codex: a refação não falha nem sai pior — volta para a fila e é retomada a cada 30 min até a cota voltar.
    if (failure && /COTA_CODEX|Cota do Codex/.test(failure)) {
      await callContainer({ workspaceId, action: "finish_redo", jobId: job.id, status: "pending", detail: `COTA_CODEX: ${failure.replace(/^COTA_CODEX:\s*/, "")}`.slice(0, 600) })
        .catch((error) => console.error(JSON.stringify({ workspace: workspaceId, redo: job.id, error: `falha ao devolver à fila: ${error.message}`.slice(0, 300) })));
      break;
    }
    if (failure) {
      await callContainer({ workspaceId, action: "finish_redo", jobId: job.id, status: "failed", detail: failure.replace(/([?&]sig=)[^&\s]+/g, "$1[redacted]").slice(0, 600) })
        .catch((error) => console.error(JSON.stringify({ workspace: workspaceId, redo: job.id, error: `falha ao registrar: ${error.message}`.slice(0, 300) })));
    }
  }
}
