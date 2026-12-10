// MODO "API DA OPENAI POR CHAVE" DO PILOTO (08/12/2026). O motor é o MESMO (Codex CLI, mesmos modelos, mesma ferramenta
// de imagem, mesmo designer): muda só a autenticação. A assinatura usa ~/.codex (login do ChatGPT); a API usa um
// CODEX_HOME PRÓPRIO (~/.codex-api) com login por chave — as duas nunca se misturam e a cota da assinatura não é tocada.
// - A chave sai do cofre cifrado só para o login (stdin do `codex login --with-api-key`), nunca em argumento, variável de
//   ambiente, log ou relatório; o auth.json da API é apagado no fim da execução.
// - Toda chamada paga reserva o pior caso ANTES (backend, com trava) e acerta depois com o consumo medido.
// - A sessão do designer (várias chamadas ao modelo) é vigiada AO VIVO pelo registro da sessão do Codex (token_count):
//   passou do teto reservado → o contêiner é encerrado e a última versão válida é preservada.

import { existsSync } from "node:fs";
import { readdir, readFile, rm, stat, writeFile, chown } from "node:fs/promises";
import { join } from "node:path";
import { imageCost, redactKey, stepReserve, tokenCost } from "./openai-api-budget.mjs";

export const API_CODEX_DIR = ".codex-api";
/** Login só por chave e credencial em arquivo (sem chaveiro do sistema): a sessão do ChatGPT nunca é usada aqui. */
export const API_CONFIG_TOML = 'forced_login_method = "api"\ncli_auth_credentials_store = "file"\n';

export const apiMode = (env = process.env) => env.VORIX_CODEX_AUTH === "api";
export const codexHomeFor = (agentHome, env = process.env) => join(agentHome, apiMode(env) ? API_CODEX_DIR : ".codex");

/**
 * Login por chave no CODEX_HOME da API. `exec(program, args, stdin)` roda o processo (o piloto usa processOutput). A chave
 * vai SÓ pelo stdin; qualquer mensagem de erro sai sem ela (redactKey).
 */
export async function provisionApiLogin({ codexHome, agentArgs, apiKey, exec, uid, gid }) {
  if (!/^sk-[A-Za-z0-9_-]{20,}$/.test(String(apiKey ?? ""))) throw new Error("API_OPENAI: chave ausente ou em formato inválido no cofre");
  await writeFile(join(codexHome, "config.toml"), API_CONFIG_TOML, { mode: 0o600 });
  if (Number.isInteger(uid)) await chown(join(codexHome, "config.toml"), uid, gid ?? uid).catch(() => undefined);
  try { await exec("runuser", [...agentArgs, "login", "--with-api-key"], `${apiKey}\n`); }
  catch (error) { throw new Error(`API_OPENAI: login por chave falhou — ${redactKey(error?.message ?? error).slice(0, 300)}`); }
  // Conferência pela credencial gravada (o `codex login status` escreve no stderr — prova de 08/12: a leitura do stdout
  // voltava vazia): precisa ser login por CHAVE e com a MESMA chave do cofre. Nada do arquivo é registrado.
  let auth;
  try { auth = JSON.parse(await readFile(join(codexHome, "auth.json"), "utf8")); } catch { auth = undefined; }
  // Independe do nome dos campos (muda entre versões do Codex): a credencial tem de conter a MESMA chave do cofre.
  const hasKey = auth ? Object.values(auth).some((value) => value === apiKey) : false;
  if (!hasKey || (auth?.auth_mode && !/api/i.test(String(auth.auth_mode)))) throw new Error(`API_OPENAI: o Codex não confirmou o login por chave (${auth ? `modo ${String(auth.auth_mode ?? "não informado")}` : "credencial não gravada"})`);
  return true;
}

/** Fim da execução: a credencial da API não fica no disco. */
export async function removeApiLogin(codexHome) {
  await rm(join(codexHome, "auth.json"), { force: true });
}

/**
 * Consumo AO VIVO de uma sessão do Codex: último `token_count` do registro mais recente em <home>/sessions (o total
 * acumulado da sessão). Sem registro = undefined (nunca zero).
 */
export async function rolloutUsage(home) {
  const files = [];
  const walk = async (dir, depth) => {
    let entries = [];
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory() && depth < 4) await walk(path, depth + 1);
      else if (entry.isFile() && /^rollout-.*\.jsonl$/.test(entry.name)) files.push(path);
    }
  };
  await walk(join(home, "sessions"), 0);
  if (!files.length) return undefined;
  let total;
  for (const file of files) {
    const text = await readFile(file, "utf8").catch(() => "");
    let last;
    for (const line of text.split("\n")) {
      if (!line.includes('"token_count"')) continue;
      try { const event = JSON.parse(line); if (event?.payload?.type === "token_count" && event.payload.info?.total_token_usage) last = event.payload.info; } catch { /* linha parcial */ }
    }
    if (!last) continue;
    const usage = last.total_token_usage;
    total ??= { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, reasoningTokens: 0, reasoningIncluded: true };
    total.inputTokens += usage.input_tokens ?? 0; total.cachedInputTokens += usage.cached_input_tokens ?? 0;
    total.outputTokens += usage.output_tokens ?? 0; total.reasoningTokens += usage.reasoning_output_tokens ?? 0;
    if (last.last_usage_includes_reasoning !== true) total.reasoningIncluded = false;
  }
  return total;
}

/** Imagens gravadas pela ferramenta nativa numa pasta (e subpastas) depois de `sinceMs`. */
export async function countGeneratedImages(dir, sinceMs = 0) {
  let count = 0;
  const walk = async (path, depth) => {
    let entries = [];
    try { entries = await readdir(path, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = join(path, entry.name);
      if (entry.isDirectory() && depth < 3) await walk(full, depth + 1);
      else if (entry.isFile() && /\.(png|jpe?g|webp)$/i.test(entry.name) && (await stat(full).catch(() => undefined))?.mtimeMs >= sinceMs) count += 1;
    }
  };
  if (existsSync(dir)) await walk(dir, 0);
  return count;
}

/**
 * Custo de uma chamada: tokens pela tabela + imagens pelo pior caso. CONSERVADOR: quando não há confirmação de que a
 * saída já inclui o raciocínio, o raciocínio é somado à saída. Modelo sem preço = custo não calculável (undefined).
 */
export function callCost({ model, usage, images = 0 }) {
  const reasoningExtra = usage && usage.reasoningIncluded !== true ? (usage.reasoningTokens ?? 0) : 0;
  const tokens = usage ? tokenCost({ model, inputTokens: usage.inputTokens, cachedInputTokens: usage.cachedInputTokens, outputTokens: (usage.outputTokens ?? 0) + reasoningExtra }) : undefined;
  const image = imageCost({ images });
  if (tokens === undefined) return { costUsd: undefined, tokensUsd: undefined, imageUsd: image.usd, basis: usage ? `modelo sem preço na tabela (${model})` : "consumo não informado" };
  const basis = images ? `tokens calculados pela tabela oficial${reasoningExtra ? " (raciocínio somado à saída, conservador)" : ""}; ${images} imagem(ns) ${image.basis}` : `tokens calculados pela tabela oficial${reasoningExtra ? " (raciocínio somado à saída, conservador)" : ""}`;
  return { costUsd: Math.round((tokens + image.usd) * 1e6) / 1e6, tokensUsd: tokens, imageUsd: image.usd, basis: images ? `estimado: ${basis}` : basis };
}

/**
 * Livro de gasto da execução: reserva no backend (trava + limites por execução/dia/mês) antes de cada chamada paga e
 * acerta depois. `call(request)` = callContainer(backend, …). Também guarda o resumo local para o relatório.
 */
/**
 * LIMITE NATIVO DE IMAGENS PAGAS POR EXECUÇÃO (08/12/2026, PBC-036: o teto de 1 imagem dependia de um vigia externo que zerava
 * o limite da execução). `VORIX_MAX_PAID_IMAGES` = número inteiro ≥ 0; ausente/inválido = sem limite de quantidade (os limites
 * em US$ continuam). Conta como imagem usada TODA reserva de imagem cujo resultado não provou "nenhuma imagem e nenhum custo":
 * em andamento, acertada com imagem, e falha de resultado desconhecido (rede, tempo esgotado — fica o pior caso). Só a recusa
 * da API (4xx com resposta, acerto 0) libera a vaga. Conferido aqui (antes de pedir a reserva) e no backend, sob a trava do
 * livro de gasto (concorrência, chamadas duplicadas e novas tentativas da mesma execução).
 */
export function maxPaidImages(env = process.env) {
  const raw = String(env.VORIX_MAX_PAID_IMAGES ?? "").trim();
  if (!/^\d+$/.test(raw)) return undefined;
  return Number(raw);
}
export const countsAsPaidImage = (entry) => entry?.provider === "openai_images" && !(entry.settledAt && (entry.images ?? 0) === 0 && entry.costUsd === 0);

// `profileId` (10/12/2026): perfil de produção da execução — o backend soma os limites da empresa (dia/mês) e o da execução
// do perfil aos limites globais, sob a mesma trava.
export function createSpendBook({ call, runId, workspaceId, ideaId, format, experimental = false, redo = false, purpose = "prova", maxImages = maxPaidImages(), profileId }) {
  const entries = [];
  return {
    entries, runId, maxImages,
    /** Imagens pagas já usadas/comprometidas nesta execução (ver countsAsPaidImage). */
    paidImages() { return entries.filter(countsAsPaidImage).length; },
    /** Ainda cabe uma imagem paga? (sem limite configurado = sim) */
    canGenerateImage() { return maxImages === undefined || entries.filter(countsAsPaidImage).length < maxImages; },
    // `extra` (08/12/2026, API direta de imagens): { provider: "openai_images", imageQuality, imageSize } — o registro diz o provedor real.
    async reserve(step, model, estimate = stepReserve(step), extra = {}) {
      const image = extra.provider === "openai_images";
      if (image && maxImages !== undefined && entries.filter(countsAsPaidImage).length >= maxImages) {
        throw Object.assign(new Error(`LIMITE_IMAGENS_PAGAS: ${maxImages} imagem(ns) paga(s) por execução já usada(s) ou com resultado desconhecido — nenhuma nova geração (VORIX_MAX_PAID_IMAGES)`), { kind: "limite_imagens" });
      }
      const result = await call({ workspaceId, action: "ai_spend_reserve", runId, ideaId, step, model, format, estimate, experimental, redo, purpose, ...(profileId ? { profileId } : {}), ...extra, ...(image && maxImages !== undefined ? { maxPaidImages: maxImages } : {}) });
      if (!result?.ok && result?.window === "images") throw Object.assign(new Error(`LIMITE_IMAGENS_PAGAS: ${result.reason ?? "limite de imagens pagas da execução"} — nenhuma nova geração`), { kind: "limite_imagens" });
      if (!result?.ok) throw new Error(`ORCAMENTO_IA: ${result?.reason ?? "reserva recusada"} — nenhuma chamada paga feita nesta etapa`);
      const entry = { id: result.id, step, model, estimate, reservedAt: new Date().toISOString(), used: result.used, ...(extra.provider ? { provider: extra.provider } : {}) };
      entries.push(entry);
      return entry;
    },
    // `computed` (API direta de imagens): custo já calculado pelo `usage` da resposta (imageCostFromUsage) — sem ele, o
    // cálculo por modelo de texto do Codex, como antes.
    async settle(entry, { usage, images = 0, ms, error, computed }) {
      const cost = computed ? { costUsd: computed.usd, tokensUsd: computed.usd, imageUsd: computed.usd, basis: computed.basis } : callCost({ model: entry.model, usage, images });
      // Falha sem consumo informado: fica o PIOR CASO reservado (não medido ≠ zero).
      const costUsd = cost.costUsd ?? entry.estimate;
      const basis = cost.costUsd === undefined ? `não medido (${cost.basis}) — mantido o pior caso reservado` : cost.basis;
      Object.assign(entry, { usage: usage ?? null, images, ms, costUsd, tokensUsd: cost.tokensUsd ?? null, imageUsd: cost.imageUsd, basis, error: error ? redactKey(error).slice(0, 300) : undefined, settledAt: new Date().toISOString() });
      await call({ workspaceId, action: "ai_spend_settle", id: entry.id, costUsd, costBasis: basis.slice(0, 300), usage: usage ?? null, images, durationMs: Number.isFinite(ms) ? Math.round(ms) : null, error: entry.error ?? null })
        .catch((failure) => { entry.settleError = String(failure?.message ?? failure).slice(0, 200); });
      return entry;
    },
    totals() {
      const settled = entries.filter((entry) => entry.settledAt);
      return { calls: entries.length, costUsd: Math.round(settled.reduce((sum, entry) => sum + entry.costUsd, 0) * 1e6) / 1e6, imageUsd: Math.round(settled.reduce((sum, entry) => sum + (entry.imageUsd ?? 0), 0) * 1e6) / 1e6,
        images: settled.reduce((sum, entry) => sum + (entry.images ?? 0), 0), estimated: settled.filter((entry) => /estimado|não medido/.test(entry.basis)).length, open: entries.length - settled.length };
    },
  };
}

/**
 * Vigia de custo ao vivo da sessão do designer (API): lê o consumo acumulado a cada `everyMs` e chama `stop` quando o
 * custo calculado passa do teto (reserva da etapa). Devolve { stop(): Promise<último consumo lido> }.
 */
export function watchSessionCost({ home, model, limitUsd, imagesDir, sinceMs, everyMs = 3000, onLimit }) {
  let last, done = false;
  const tick = async () => {
    const usage = await rolloutUsage(home).catch(() => undefined);
    const images = imagesDir ? await countGeneratedImages(imagesDir, sinceMs) : 0;
    if (usage) last = { usage, images };
    const cost = usage ? callCost({ model, usage, images }).costUsd : images ? imageCost({ images }).usd : 0;
    if (!done && Number.isFinite(cost) && cost > limitUsd) { done = true; onLimit?.({ kind: "custo", value: Math.round(cost * 10000) / 10000, limit: limitUsd }); }
  };
  const timer = setInterval(() => { tick().catch(() => undefined); }, everyMs);
  return { async stop() { clearInterval(timer); await tick().catch(() => undefined); return last; } };
}
