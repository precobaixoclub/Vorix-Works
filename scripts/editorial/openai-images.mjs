// API DIRETA DE IMAGENS DA OPENAI (08/12/2026). JavaScript puro do host (testado com fetch simulado).
//
// Por quê: o Codex 0.171 autenticado por CHAVE não oferece a ferramenta nativa de imagem ao modelo (captura local de 08/12,
// artifacts/prova-gpt-api/diagnostico-geracao-imagem.md) — a prova YJ6G pagou Diretor + designer sem a foto. Gerar ou
// editar uma imagem não precisa de um agente no meio: o pedido escrito pelo raciocínio (GPT ou Claude) vai direto à rota
// oficial /v1/images (generations sem referência; edits com referências). Validado em 08/12/2026 03:23 UTC:
// gpt-image-2.6-sunburst, 1024×1536, low → HTTP 200, 23 tokens de texto + 664 de imagem, US$ 0,020 (aispend-mxe4x6hz-ktm8n6).
//
// Capacidade INDEPENDENTE do provedor do raciocínio:
//   - Codex pela ASSINATURA → geração nativa do Codex (preservada, sem custo por chamada);
//   - Codex pela CHAVE ou Claude (servidor/relay) → API direta, SÓ quando autorizada (painel: "imagens pela API direta"
//     ligada, ou a prova/contingência autorizadas que já liberam a chave) — sem autorização, a execução NÃO gera imagem e o
//     Diretor fica sabendo antes de escolher a estratégia.
// A chave nunca é impressa: fica só na memória do processo; erros passam por `scrubKey`.

import { canvasFor, isValidCustomSize, STANDARD_SIZES } from "./framing.mjs";

export const IMAGE_PRICE_SOURCE = "developers.openai.com/api/docs/pricing + guia de imagem (lidos em 08/12/2026): gpt-image-2/2.5/2.6 — texto 5, texto em cache 1,25, imagem de entrada 8, imagem em cache 2, imagem de saída 30 US$/1M tokens";
/** USD por 1M de tokens (iguais em gpt-image-2, 2.5 e 2.6 — páginas dos modelos). */
export const IMAGE_TOKEN_PRICES = { textIn: 5, textCached: 1.25, imageIn: 8, imageCached: 2, imageOut: 30 };
/** Modelos de imagem conhecidos, do preferido ao mais antigo (todos listados na conta em 08/12/2026). */
export const IMAGE_MODELS = ["gpt-image-2.6-sunburst", "gpt-image-2.6-flare", "gpt-image-2.5-sunburst", "gpt-image-2.5-flare", "gpt-image-2"];
export const DEFAULT_IMAGE_MODEL = "gpt-image-2.6-sunburst";
export const IMAGE_QUALITIES = ["low", "medium", "high", "xhigh", "max"];
export const DEFAULT_IMAGE_QUALITY = "high";
/** Tamanhos padrão do guia (1024×1536 validado em 08/12/2026). */
export const IMAGE_SIZES = STANDARD_SIZES;
/**
 * TAMANHO LIVRE (10/12/2026): a família GPT Image 2.x aceita WIDTHxHEIGHT nas regras do guia oficial (isValidCustomSize).
 * A peça 4:5 nasce em 1088×1360 e é só reduzida para 1080×1350 — antes era gerada em 2:3 e recortada às cegas (CMKV-030).
 */
export const CUSTOM_SIZE_MODELS = ["gpt-image-2.6-sunburst", "gpt-image-2.6-flare", "gpt-image-2.5-sunburst", "gpt-image-2.5-flare", "gpt-image-2"];
export function imageSizeAllowed(model, size) {
  if (IMAGE_SIZES.includes(size)) return true;
  const match = String(size ?? "").match(/^(\d{2,4})x(\d{2,4})$/);
  return Boolean(match) && CUSTOM_SIZE_MODELS.includes(model) && isValidCustomSize(Number(match[1]), Number(match[2]));
}
/** Canvas de geração da peça no formato final (4:5 por padrão) para o modelo: exato quando o modelo aceita tamanho livre. */
export function directCanvas(model = DEFAULT_IMAGE_MODEL, target = "4:5") {
  return canvasFor(target, { custom: CUSTOM_SIZE_MODELS.includes(model) });
}

/**
 * TETO DA RESERVA por imagem (USD, pior caso — o acerto usa o `usage` real). Medido: low 1024×1536 = 664 tokens de saída
 * (US$ 0,020). O preço por imagem de 2.5/2.6 não é publicado em texto (só a calculadora); os tetos ficam folgados: alta
 * ≈ 15 mil tokens de saída, xhigh/max ainda mais. Referências de entrada: até 4 mil tokens cada (pior caso).
 */
// 09/12/2026 (recalibração): alta medida UMA vez = 1.372 tokens de saída (US$ 0,041 de saída, US$ 0,080 com 3 referências).
// Uma medição não garante as próximas: o teto da alta fica acima do maior preço por imagem publicado para 1024×1536 na
// tabela de referência (IMAGE_PRICES alta = US$ 0,165) com folga de 1,5× → 0,25 (antes 0,45, ~11× o medido). As referências
// continuam no pior caso (4 mil tokens cada). xhigh/max não medidos: tetos mantidos.
export const IMAGE_RESERVE = { low: 0.05, medium: 0.15, high: 0.25, xhigh: 0.9, max: 1.5 };
export function imageReserveUsd({ quality = DEFAULT_IMAGE_QUALITY, references = 0, promptChars = 4000 } = {}) {
  const base = IMAGE_RESERVE[quality] ?? IMAGE_RESERVE.max;
  const textTokens = Math.ceil(Math.max(0, promptChars) / 2) + 200;
  return round6(base + references * 4000 * IMAGE_TOKEN_PRICES.imageIn / 1e6 + textTokens * IMAGE_TOKEN_PRICES.textIn / 1e6);
}

/** Custo calculado pelo `usage` da resposta (campos da API: input_tokens_details / output_tokens_details). */
export function imageCostFromUsage(usage) {
  if (!usage || typeof usage !== "object") return undefined;
  const inDet = usage.input_tokens_details ?? {};
  const outDet = usage.output_tokens_details ?? {};
  const textIn = num(inDet.text_tokens) ?? (num(inDet.image_tokens) === undefined ? num(usage.input_tokens) : 0) ?? 0;
  const imageIn = num(inDet.image_tokens) ?? 0;
  const cached = num(inDet.cached_tokens) ?? 0;
  const imageOut = num(outDet.image_tokens) ?? num(usage.output_tokens) ?? 0;
  // Texto de saída (raro) cobrado como imagem: pior caso, nunca subestimado.
  const textOut = num(outDet.text_tokens) ?? 0;
  if (![textIn, imageIn, imageOut].some((value) => value > 0)) return undefined;
  const p = IMAGE_TOKEN_PRICES;
  const cachedText = Math.min(cached, textIn);
  const usd = ((textIn - cachedText) * p.textIn + cachedText * p.textCached + imageIn * p.imageIn + (imageOut + textOut) * p.imageOut) / 1e6;
  return { usd: round6(usd), tokens: { textIn, imageIn, cached, imageOut, textOut }, basis: `usage da API × tabela (texto ${p.textIn}, imagem entrada ${p.imageIn}, imagem saída ${p.imageOut} US$/1M)` };
}

/**
 * ROTA DE IMAGEM desta execução (determinística, sem rede). `policy` = resposta de ai_provider_policy (painel).
 * Devolve { route: "codex_native" | "openai_images" | null, purpose?, model?, quality?, reason }.
 */
export function resolveImageRoute({ env = process.env, apiMode = false, relay = false, policy, purpose } = {}) {
  const forced = String(env.VORIX_IMAGE_ROUTE ?? "").trim().toLowerCase();
  if (forced === "off") return { route: null, reason: "geração de imagem desligada nesta execução (VORIX_IMAGE_ROUTE=off)" };
  // Assinatura do Codex: a ferramenta nativa (sem custo por chamada) — preservada; a API direta só se pedida explicitamente.
  if (!apiMode && !relay && forced !== "openai") return { route: "codex_native", reason: "Codex pela assinatura: ferramenta nativa de imagem" };
  // Modelo e qualidade do painel; valor fora da lista validada NÃO vira outro em silêncio — a rota fica fechada com o motivo.
  // Perfil de produção (10/12/2026): modelo e qualidade do PERFIL (VORIX_IMAGE_MODEL/QUALITY); sem perfil, os do painel.
  const model = env.VORIX_IMAGE_MODEL || policy?.imageModel || DEFAULT_IMAGE_MODEL;
  const quality = env.VORIX_IMAGE_QUALITY || policy?.imageQuality || DEFAULT_IMAGE_QUALITY;
  if (!IMAGE_MODELS.includes(model)) return { route: null, reason: `modelo de imagem fora da lista validada (${String(model).slice(0, 60)}) — nada é trocado em silêncio` };
  if (!IMAGE_QUALITIES.includes(quality)) return { route: null, reason: `qualidade de imagem inválida (${String(quality).slice(0, 20)})` };
  const keyActive = policy?.keyStatus === "active";
  if (!policy?.available) return { route: null, reason: "política dos provedores ilegível — sem API direta de imagens" };
  if (!keyActive) return { route: null, reason: `chave da API não está ativa (${policy?.keyStatus ?? "desconhecida"})` };
  // Execução já autorizada a usar a chave (prova de uma pauta, contingência ligada): a imagem vem pela mesma autorização.
  if (purpose === "prova" || (purpose === "contingencia" && policy.contingency)) return { route: "openai_images", purpose, model, quality, reason: `API direta de imagens pela autorização da execução (${purpose})` };
  // PERFIL: autorização do perfil da marca (conferida de novo no backend ao entregar a chave); os limites do perfil e os
  // globais são conferidos em cada reserva de gasto.
  if (purpose === "perfil") return { route: "openai_images", purpose, model, quality, reason: `API direta de imagens pelo perfil de produção (${env.VORIX_PROFILE_LABEL ?? "perfil"})` };
  if (policy.imagesEnabled !== true) return { route: null, reason: "imagens pela API direta desligadas no painel (nada pago é usado automaticamente)" };
  if (policy.budgetOk === false) return { route: null, reason: `limites de gasto sem folga (${policy.budgetReason ?? "dia/mês"})` };
  return { route: "openai_images", purpose: "imagens", model, quality, reason: "API direta de imagens ligada no painel" };
}

/** Tamanho padrão (aceito por todo modelo) de mesma orientação — o pedido de reserva quando o provedor recusa o livre. */
export function fallbackSizeFor(size) {
  const match = String(size ?? "").match(/^(\d+)x(\d+)$/);
  return canvasFor(match ? Number(match[1]) / Number(match[2]) : 0.8, { custom: false }).size;
}

/**
 * Tamanho da geração pela composição do Diretor, NA PROPORÇÃO de onde a foto entra (10/12/2026): fundo em foto ou sem
 * desenho = o quadro 4:5 inteiro; camada de foto num retângulo = a proporção desse retângulo. Modelo com tamanho livre →
 * canvas exato (nada é cortado depois); sem ele → o padrão de mesma orientação.
 */
export function directImageSize(layoutSpec, { model = DEFAULT_IMAGE_MODEL } = {}) {
  const photo = layoutSpec && layoutSpec.background?.kind !== "photo" ? (layoutSpec.elements ?? []).find((item) => item?.role === "photo" || item?.kind === "photo") : undefined;
  const rect = photo?.rect;
  const ratio = rect && rect.w > 0 && rect.h > 0 ? rect.w / rect.h : 0.8;
  return directCanvas(model, ratio).size;
}

/**
 * Pedido da FOTOGRAFIA para a rota direta (o gerador não responde JSON nem escolhe área de respiro: o pedido declara tudo).
 * `scene` = linhas da composição do Diretor (camada de foto); `instruction` = plano criativo; `textArea` só nos moldes.
 */
export function directPhotoPrompt({ instruction, scene = [], correction, redo = [], textArea = "top" } = {}) {
  const area = { top: "o terço superior (≈ 40% de cima)", left: "a faixa esquerda (≈ 45%)", bottom: "a faixa de baixo (≈ 43%)" }[textArea] ?? "o terço superior (≈ 40% de cima)";
  return [
    "Fotografia publicitária para um anúncio de Instagram/Facebook. Gere SÓ a imagem: sem nenhum texto, letra, número, logotipo, marca-d'água ou interface desenhada — título, logo e telas reais entram depois, por cima.",
    "O assunto precisa ilustrar de forma EVIDENTE a mensagem da peça (quem vê só a imagem entende do que o texto fala); imagem bonita sem relação com a mensagem é reprovada.",
    scene.length ? `COMPOSIÇÃO JÁ DECIDIDA PELO DIRETOR (esta foto é uma camada dela):\n${scene.join("\n")}` : `Deixe ${area} calmo e sem elementos importantes (ali entra o texto); rostos, pessoas e o produto nunca ficam nessa área.`,
    `PLANEJAMENTO CRIATIVO:\n${String(instruction ?? "").trim()}`,
    redo.length ? redo.join("\n") : "",
    correction ? `CORREÇÃO OBRIGATÓRIA desta nova tentativa: ${correction}` : "",
  ].filter(Boolean).join("\n\n");
}

/** Erros sem nova tentativa: pedido inválido, moderação, autenticação, permissão/verificação, saldo. */
export function directErrorKind(status, body = "") {
  const text = String(body).toLowerCase();
  if (status === 401) return "autenticacao";
  if (status === 403) return /verif/.test(text) ? "verificacao" : "permissao";
  if (status === 429 && /(quota|billing|insufficient|credit)/.test(text)) return "saldo";
  if (status === 429) return "limite";
  if (status === 400 && /moderation|safety|blocked/.test(text)) return "moderacao";
  if (status === 400 || status === 404 || status === 413 || status === 422) return "pedido";
  if (status >= 500 || status === 0) return "temporario";
  return "outro";
}
export const RETRYABLE_KINDS = ["temporario", "limite"];

/** Tira a chave (e identificadores de organização/projeto) de qualquer texto. */
export function scrubKey(text, key) {
  let out = String(text ?? "");
  if (key) out = out.split(key).join("[chave]");
  return out.replace(/sk-[A-Za-z0-9_-]{8,}/g, "sk-[omitida]").replace(/\b(org|proj)-[A-Za-z0-9]{6,}/g, "$1-[omitido]");
}

const MIME = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

/**
 * UMA chamada à rota oficial. Sem referências: /images/generations (JSON). Com referências: /images/edits (multipart,
 * `image[]` por arquivo, a 1ª é a base). Devolve { bytes, usage, cost, ms, requestId, endpoint }. Erro: Error com
 * `kind` (directErrorKind), `status` e a resposta da API sem a chave — o chamador decide; NADA é repetido aqui.
 */
export async function generateDirectImage({ apiKey, model = DEFAULT_IMAGE_MODEL, prompt, size = "1024x1536", quality = DEFAULT_IMAGE_QUALITY, references = [],
  fetchImpl = globalThis.fetch, readFileImpl, timeoutMs = 300_000, baseUrl = "https://api.openai.com/v1" } = {}) {
  if (!apiKey || !String(apiKey).startsWith("sk-")) throw Object.assign(new Error("OPENAI_IMAGES: chave ausente"), { kind: "autenticacao", status: 0 });
  if (!IMAGE_MODELS.includes(model)) throw Object.assign(new Error(`OPENAI_IMAGES: modelo fora da lista conhecida (${model}) — nada é trocado em silêncio`), { kind: "pedido", status: 0 });
  if (!IMAGE_QUALITIES.includes(quality)) throw Object.assign(new Error(`OPENAI_IMAGES: qualidade inválida (${quality})`), { kind: "pedido", status: 0 });
  if (!imageSizeAllowed(model, size)) throw Object.assign(new Error(`OPENAI_IMAGES: tamanho fora das regras do modelo (${size})`), { kind: "pedido", status: 0 });
  const text = String(prompt ?? "").trim();
  if (!text) throw Object.assign(new Error("OPENAI_IMAGES: pedido vazio"), { kind: "pedido", status: 0 });
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const endpoint = references.length ? "/images/edits" : "/images/generations";
  let response;
  try {
    if (references.length) {
      const form = new FormData();
      form.append("model", model);
      form.append("prompt", text);
      form.append("size", size);
      form.append("quality", quality);
      form.append("n", "1");
      form.append("output_format", "png");
      for (const path of references) {
        const ext = String(path).split(".").pop().toLowerCase();
        const bytes = await readFileImpl(path);
        form.append("image[]", new Blob([bytes], { type: MIME[ext] ?? "image/png" }), String(path).split("/").pop());
      }
      response = await fetchImpl(`${baseUrl}${endpoint}`, { method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: form, signal: controller.signal });
    } else {
      response = await fetchImpl(`${baseUrl}${endpoint}`, { method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model, prompt: text, size, quality, n: 1, output_format: "png" }), signal: controller.signal });
    }
  } catch (error) {
    throw Object.assign(new Error(`OPENAI_IMAGES: falha de rede (${scrubKey(error?.name === "AbortError" ? `tempo esgotado em ${timeoutMs} ms` : error?.message ?? error, apiKey).slice(0, 200)})`), { kind: "temporario", status: 0, ms: Date.now() - started });
  } finally { clearTimeout(timer); }
  const ms = Date.now() - started;
  const requestId = response.headers?.get?.("x-request-id") ?? undefined;
  const raw = await response.text();
  if (!response.ok) {
    const kind = directErrorKind(response.status, raw);
    throw Object.assign(new Error(`OPENAI_IMAGES ${response.status} (${kind}): ${scrubKey(raw, apiKey).replace(/\s+/g, " ").slice(0, 600)}`), { kind, status: response.status, ms, requestId });
  }
  let data;
  try { data = JSON.parse(raw); } catch { throw Object.assign(new Error("OPENAI_IMAGES: resposta não é JSON"), { kind: "temporario", status: response.status, ms, requestId }); }
  const b64 = data?.data?.[0]?.b64_json;
  if (!b64) throw Object.assign(new Error("OPENAI_IMAGES: resposta sem imagem"), { kind: "outro", status: response.status, ms, requestId, usage: data?.usage });
  const usage = data.usage ?? undefined;
  return { bytes: Buffer.from(b64, "base64"), usage, cost: imageCostFromUsage(usage), ms, requestId, endpoint, model, size, quality: data.quality ?? quality };
}

function num(value) { const n = Number(value); return value === null || value === undefined || !Number.isFinite(n) ? undefined : n; }
function round6(value) { return Math.round(value * 1e6) / 1e6; }
