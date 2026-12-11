/**
 * PERFIL DE PRODUÇÃO DO MOTOR CRIATIVO (10/12/2026, consolidação do motor de imagens).
 *
 * A configuração que produziu as peças aprovadas (CMKV-030b/023, PBC-036c/044, RA-051, IDEIA-004) deixa de existir só em
 * scripts do operador: vira um perfil VERSIONADO por empresa, guardado no banco (migração 0221), editado pelo painel do
 * Motor Criativo e lido pelo piloto no início de cada execução. Esta é a ÚNICA validação do perfil — a API (painel) e o
 * backend do piloto usam este mesmo módulo; o piloto só traduz o perfil já validado para a execução.
 *
 * Princípios:
 * - Modelos NÃO ficam fixos no código: o texto do modelo é livre (formato conferido), só o provedor é de uma lista.
 *   A exceção é a imagem: tamanhos e custos são tabelados por modelo, então só modelos da lista validada.
 * - O perfil decide QUAIS caminhos o Diretor pode usar; os critérios, prompts, notas e o piso 7,0 não estão aqui.
 * - Nunca troca de modelo em silêncio: sem o provedor declarado, a execução ESPERA (contingência "wait"), salvo
 *   outro perfil declarado como contingência — e a troca fica registrada na peça.
 * - Estados: draft (rascunho) → shadow (sombra: o piloto registra o que faria, sem usar) → active (usado) → retired.
 *   Uma versão gravada nunca muda: editar = nova versão.
 */

export const PROFILE_STATUSES = ["draft", "shadow", "active", "retired"] as const;
export type ProductionProfileStatus = (typeof PROFILE_STATUSES)[number];

export const PROFILE_TEXT_PROVIDERS = ["claude", "codex"] as const;
export type ProfileTextProvider = (typeof PROFILE_TEXT_PROVIDERS)[number];
/**
 * subscription = assinatura; api = chave de API com cobrança por uso; hybrid (10/12/2026) = assinatura primeiro e, com a cota
 * da assinatura esgotada (estado gravado), a MESMA chamada pela chave de API — mesmo modelo, esforço, contexto e ferramentas,
 * dentro dos limites financeiros; volta para a assinatura quando a cota libera. Termos (diagnóstico de 10/12/2026): Anthropic e
 * OpenAI não permitem a assinatura para um serviço automatizado que produz para terceiros — a assinatura (e o híbrido) é para
 * validação interna; o uso comercial é por chave de API.
 */
export const PROFILE_ACCESS = ["subscription", "api", "hybrid"] as const;
export type ProfileAccess = (typeof PROFILE_ACCESS)[number];
export const PROFILE_IMAGE_PROVIDERS = ["openai_images", "codex_native", "none"] as const;
export type ProfileImageProvider = (typeof PROFILE_IMAGE_PROVIDERS)[number];
/** Mesma lista validada da API direta de imagens (editorial-ai-repository.port.ts / openai-images.mjs). */
export const PROFILE_IMAGE_MODELS = ["gpt-image-2.6-sunburst", "gpt-image-2.6-flare", "gpt-image-2.5-sunburst", "gpt-image-2.5-flare", "gpt-image-2"] as const;
export const PROFILE_IMAGE_QUALITIES = ["low", "medium", "high", "xhigh", "max"] as const;
export const PROFILE_EFFORTS = ["low", "medium", "high"] as const;
/** Estratégias do motor (creative-strategies.mjs). As duas de composição não têm chave: estão sempre disponíveis. */
export const PROFILE_STRATEGIES = ["peca_completa_ia", "composicao_ativos", "composicao_deterministica", "designer_programatico", "producao_hibrida"] as const;
export type ProfileStrategy = (typeof PROFILE_STRATEGIES)[number];
const ALWAYS_ON_STRATEGIES: readonly ProfileStrategy[] = ["composicao_ativos", "composicao_deterministica"];
/** Formatos validados neste perfil. Carrossel e vídeo seguem nos caminhos atuais até serem validados num perfil próprio. */
export const PROFILE_FORMATS = ["single_image"] as const;
export const PROFILE_CONTINGENCY_MODES = ["wait", "profile"] as const;

export type ProfileTextStep = { provider: ProfileTextProvider; model: string; access: ProfileAccess; effort?: (typeof PROFILE_EFFORTS)[number] | null };
export type ProductionProfileConfig = {
  schema: 1;
  director: ProfileTextStep;
  review: ProfileTextStep;
  image: { provider: ProfileImageProvider; model: string | null; quality: string | null; access: ProfileAccess };
  strategy: { allowed: ProfileStrategy[]; rounds: number; fallback: boolean };
  brief: { layers: boolean };
  formats: Array<(typeof PROFILE_FORMATS)[number]>;
  limits: { runUsd: number; dayUsd: number; monthUsd: number; maxPaidImagesPerRun: number; maxAiCallsPerRun: number };
  contingency: { mode: (typeof PROFILE_CONTINGENCY_MODES)[number]; profileKey: string | null };
};

export type ProductionProfile = {
  id: string;
  workspaceId: string;
  profileKey: string;
  version: number;
  name: string;
  status: ProductionProfileStatus;
  config: ProductionProfileConfig;
  notes?: string | null;
  createdBy?: string | null;
  createdAt?: string;
  activatedBy?: string | null;
  activatedAt?: string | null;
  retiredAt?: string | null;
};

/**
 * Perfil "Peça completa por IA v1" — CÓPIA EXATA da configuração das peças aprovadas (scripts do operador de 08–10/12 e
 * `ambientePadrao` da bateria de regressão). Os limites financeiros são os da execução aprovada (1 imagem, US$ 1,00 por
 * execução); dia e mês por empresa são PROPOSTA para a sua decisão (o teto global do painel continua valendo por cima).
 */
export const PECA_COMPLETA_V1: ProductionProfileConfig = {
  schema: 1,
  director: { provider: "claude", model: "claude-opus-5-5", access: "subscription", effort: null },
  review: { provider: "claude", model: "claude-sonnet-5-5", access: "subscription", effort: null },
  image: { provider: "openai_images", model: "gpt-image-2.6-sunburst", quality: "high", access: "api" },
  strategy: { allowed: ["peca_completa_ia"], rounds: 1, fallback: false },
  brief: { layers: true },
  formats: ["single_image"],
  limits: { runUsd: 1, dayUsd: 1, monthUsd: 10, maxPaidImagesPerRun: 1, maxAiCallsPerRun: 10 },
  contingency: { mode: "wait", profileKey: null },
};

const MODEL_RE = /^[a-z0-9][a-z0-9._-]{1,79}$/;
const CLAUDE_ALIASES = ["opus", "sonnet", "haiku"];
const KEY_RE = /^[a-z0-9][a-z0-9-]{1,59}$/;
const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T => typeof value === "string" && (list as readonly string[]).includes(value);
const money = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? Math.round(value * 10000) / 10000 : Number.NaN);

export type ProfileValidation = { ok: true; config: ProductionProfileConfig } | { ok: false; errors: string[] };

export const isValidProfileKey = (key: unknown): key is string => typeof key === "string" && KEY_RE.test(key);

/** Confere e normaliza o perfil. Nada é completado em silêncio com outro modelo: campo inválido = erro com o motivo. */
export function validateProfileConfig(raw: unknown): ProfileValidation {
  const errors: string[] = [];
  const value = raw as Record<string, any> | undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, errors: ["perfil vazio ou inválido"] };
  if (value.schema !== 1) errors.push("versão do formato do perfil desconhecida (esperado schema 1)");

  const textStep = (name: "director" | "review"): ProfileTextStep | undefined => {
    const step = value[name] as Record<string, unknown> | undefined;
    const label = name === "director" ? "Diretor Criativo" : "Revisão";
    if (!step || typeof step !== "object") { errors.push(`${label}: etapa ausente`); return undefined; }
    if (!isOneOf(PROFILE_TEXT_PROVIDERS, step.provider)) { errors.push(`${label}: provedor inválido (claude ou codex)`); return undefined; }
    const model = typeof step.model === "string" ? step.model.trim() : "";
    if (!MODEL_RE.test(model)) errors.push(`${label}: modelo inválido`);
    else if (step.provider === "claude" && !model.startsWith("claude-") && !CLAUDE_ALIASES.includes(model)) errors.push(`${label}: modelo do Claude deve começar com "claude-" (ou opus/sonnet/haiku)`);
    else if (step.provider === "codex" && !model.startsWith("gpt-")) errors.push(`${label}: modelo do Codex deve começar com "gpt-"`);
    if (!isOneOf(PROFILE_ACCESS, step.access)) errors.push(`${label}: forma de acesso inválida (subscription, api ou hybrid)`);
    const effort = step.effort === undefined || step.effort === null ? null : step.effort;
    if (effort !== null && !isOneOf(PROFILE_EFFORTS, effort)) errors.push(`${label}: esforço inválido`);
    return { provider: step.provider, model, access: step.access as ProfileAccess, effort: effort as ProfileTextStep["effort"] };
  };
  const director = textStep("director");
  const review = textStep("review");
  // Limite da arquitetura atual: Diretor e revisões passam pelo MESMO provedor de texto (o motor troca o provedor da
  // execução inteira). Misturar exigiria outro caminho — recusado em vez de rodar diferente do que o perfil diz.
  if (director && review && director.provider !== review.provider) errors.push("Diretor e Revisão precisam usar o mesmo provedor nesta versão do motor");
  if (director && review && director.access !== review.access) errors.push("Diretor e Revisão precisam usar a mesma forma de acesso nesta versão do motor");

  const imageRaw = (value.image ?? {}) as Record<string, unknown>;
  let image: ProductionProfileConfig["image"] | undefined;
  if (!isOneOf(PROFILE_IMAGE_PROVIDERS, imageRaw.provider)) errors.push("Imagem: provedor inválido (openai_images, codex_native ou none)");
  else if (imageRaw.provider === "openai_images") {
    if (!isOneOf(PROFILE_IMAGE_MODELS, imageRaw.model)) errors.push("Imagem: modelo fora da lista validada");
    if (!isOneOf(PROFILE_IMAGE_QUALITIES, imageRaw.quality)) errors.push("Imagem: qualidade inválida");
    if (imageRaw.access !== "api") errors.push("Imagem: a API direta de imagens é sempre por chave (access = api)");
    image = { provider: "openai_images", model: String(imageRaw.model), quality: String(imageRaw.quality), access: "api" };
  } else {
    if (imageRaw.provider === "codex_native" && director?.provider !== "codex") errors.push("Imagem: a ferramenta nativa só existe com o Codex como provedor");
    // A ferramenta nativa de imagem do Codex não existe pela chave de API (08/12/2026, YJ6G): híbrido ou API = sem imagem.
    if (imageRaw.provider === "codex_native" && director && director.access !== "subscription") errors.push("Imagem: a ferramenta nativa do Codex só existe na assinatura — com acesso api ou hybrid use a API direta de imagens");
    image = { provider: imageRaw.provider, model: null, quality: null, access: director?.access ?? "subscription" };
  }

  const strategyRaw = (value.strategy ?? {}) as Record<string, unknown>;
  const allowed = Array.isArray(strategyRaw.allowed) ? [...new Set(strategyRaw.allowed)] : [];
  if (!allowed.length || !allowed.every((item) => isOneOf(PROFILE_STRATEGIES, item))) errors.push("Estratégia: lista de estratégias permitidas inválida");
  // Várias estratégias: as duas de composição (sempre disponíveis no motor) precisam constar — senão o perfil diria uma
  // coisa e o Diretor receberia outra.
  else if (allowed.length > 1 && !ALWAYS_ON_STRATEGIES.every((item) => allowed.includes(item))) errors.push("Estratégia: com mais de uma estratégia, as duas de composição ficam sempre disponíveis — inclua-as ou deixe só uma");
  if (allowed.some((item) => item === "peca_completa_ia" || item === "producao_hibrida") && image?.provider !== "openai_images" && image?.provider !== "codex_native") errors.push("Estratégia: peça completa e produção híbrida exigem geração de imagem");
  if (allowed.some((item) => item === "designer_programatico" || item === "producao_hibrida") && director?.provider !== "claude") errors.push("Estratégia: o designer programático roda com o Claude");
  const rounds = Number(strategyRaw.rounds);
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 3) errors.push("Estratégia: rodadas entre 1 e 3");
  if (typeof strategyRaw.fallback !== "boolean") errors.push("Estratégia: informe se pode voltar a outro caminho (fallback)");

  const formats = Array.isArray(value.formats) ? [...new Set(value.formats)] : [];
  if (!formats.length || !formats.every((item) => isOneOf(PROFILE_FORMATS, item))) errors.push("Formatos: só imagem única está validada neste perfil");

  const limitsRaw = (value.limits ?? {}) as Record<string, unknown>;
  const limits = { runUsd: money(limitsRaw.runUsd), dayUsd: money(limitsRaw.dayUsd), monthUsd: money(limitsRaw.monthUsd), maxPaidImagesPerRun: Number(limitsRaw.maxPaidImagesPerRun), maxAiCallsPerRun: Number(limitsRaw.maxAiCallsPerRun) };
  if (![limits.runUsd, limits.dayUsd, limits.monthUsd].every((item) => Number.isFinite(item) && item >= 0 && item <= 1000)) errors.push("Limites: valores em US$ entre 0 e 1.000");
  else if (limits.runUsd > limits.dayUsd || limits.dayUsd > limits.monthUsd) errors.push("Limites: execução ≤ dia ≤ mês");
  if (!Number.isInteger(limits.maxPaidImagesPerRun) || limits.maxPaidImagesPerRun < 0 || limits.maxPaidImagesPerRun > 3) errors.push("Limites: imagens pagas por execução entre 0 e 3");
  if (!Number.isInteger(limits.maxAiCallsPerRun) || limits.maxAiCallsPerRun < 3 || limits.maxAiCallsPerRun > 30) errors.push("Limites: chamadas de IA por execução entre 3 e 30");
  if (image?.provider === "openai_images" && limits.maxPaidImagesPerRun < 1) errors.push("Limites: a geração pela API precisa de pelo menos 1 imagem paga por execução");

  const contingencyRaw = (value.contingency ?? {}) as Record<string, unknown>;
  const contingencyMode = contingencyRaw.mode;
  const contingencyKey = contingencyRaw.profileKey === undefined || contingencyRaw.profileKey === null || contingencyRaw.profileKey === "" ? null : contingencyRaw.profileKey;
  if (!isOneOf(PROFILE_CONTINGENCY_MODES, contingencyMode)) errors.push("Contingência: modo inválido (wait ou profile)");
  else if (contingencyMode === "profile" && !isValidProfileKey(contingencyKey)) errors.push("Contingência: informe a chave do perfil alternativo");
  else if (contingencyMode === "wait" && contingencyKey !== null) errors.push("Contingência: em espera não há perfil alternativo");

  const briefRaw = (value.brief ?? {}) as Record<string, unknown>;
  if (typeof briefRaw.layers !== "boolean") errors.push("Pauta: informe se usa a pauta em camadas");

  if (errors.length || !director || !review || !image) return { ok: false, errors };
  return { ok: true, config: {
    schema: 1, director, review, image,
    strategy: { allowed: allowed as ProfileStrategy[], rounds, fallback: strategyRaw.fallback as boolean },
    brief: { layers: briefRaw.layers as boolean },
    formats: formats as ProductionProfileConfig["formats"],
    limits,
    contingency: { mode: contingencyMode as ProductionProfileConfig["contingency"]["mode"], profileKey: contingencyKey as string | null },
  } };
}

/** O perfil depende de cobrança por uso? (API de imagens ou texto por chave) — ativar exige autorização explícita. */
export function profileChargesUsage(config: ProductionProfileConfig): boolean {
  return config.image.provider === "openai_images" || config.director.access !== "subscription" || config.review.access !== "subscription";
}

/** Rótulo estável gravado em cada peça e no registro de consumo: `<chave>@v<versão>`. */
export const profileLabel = (profile: Pick<ProductionProfile, "profileKey" | "version">) => `${profile.profileKey}@v${profile.version}`;
