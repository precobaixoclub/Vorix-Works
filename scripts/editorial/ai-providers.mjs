// CONTRATO COMUM DE PROVEDOR DE IA (06/12/2026, depois da prova operacional com o Claude como motor).
// O motor é um só. O provedor (GPT/Codex em produção; Claude por relay, só em homologação) DECLARA o que consegue fazer
// antes da execução, e o motor adapta o que oferece ao Diretor (sem foto gerada → o Diretor nem recebe "photo"/aparelho
// em foto) em vez de descobrir a falta no meio da produção. Nada aqui chama IA; as chamadas continuam em reviewWithCodex
// (julgamentos: instrução + imagens + schema → JSON) e em generate (geração visual, só onde existe).
// JavaScript puro (host).

/** Etapas que o motor pede a um provedor. Composição e seleção de ativos são locais (renderizador e Diretor). */
export const PROVIDER_ROLES = ["creativeDirection", "copywriting", "reviewScene", "reviewFinal", "reviewCaption", "layoutEdit", "imageGeneration", "imageEdit"];

const CATALOG = {
  codex: {
    id: "codex",
    label: "codex",
    automated: true,
    capabilities: {
      creativeDirection: true, copywriting: true, reviewScene: true, reviewFinal: true, reviewCaption: true, layoutEdit: true,
      vision: true, strictSchema: true, imageGeneration: true, imageEdit: true,
      // Estratégias de produção (creative-strategies.mjs): anúncio inteiro pelo GPT Image e designer em código no contêiner.
      fullAdImage: true, programmaticDesign: true,
      composition: "local", assetSelection: "diretor + biblioteca local", webResearch: "claude (pesquisa, fora deste contrato)",
    },
    limitations: [],
    budget: "cota semanal do Codex (codex-quota.json)",
  },
  relay: {
    id: "relay",
    label: "claude-code (relay)",
    // Experimental: um operador leva cada pedido a um agente isolado. Não roda sozinho em produção.
    automated: false,
    capabilities: {
      creativeDirection: true, copywriting: true, reviewScene: true, reviewFinal: true, reviewCaption: true, layoutEdit: true,
      vision: true, strictSchema: false, imageGeneration: false, imageEdit: false,
      // Designer programático: o operador leva o kit ao agente (código + ativos) e devolve o código; o render final é do piloto.
      fullAdImage: false, programmaticDesign: true,
      composition: "local", assetSelection: "diretor + biblioteca local", webResearch: "claude (pesquisa, fora deste contrato)",
    },
    limitations: [
      { capability: "imageGeneration", reason: "o Claude não gera imagem (sem equivalente ao GPT Image)", effect: "sem fundo de foto gerada e sem aparelho dentro de foto; estratégias com tela real, produto real, formas e tipografia" },
      { capability: "fullAdImage", reason: "o Claude não gera imagem", effect: "a estratégia peça completa por IA não é oferecida ao Diretor" },
      { capability: "imageEdit", reason: "sem edição de imagem pelo modelo", effect: "correção visual só por recomposição local" },
      { capability: "strictSchema", reason: "o schema vai no pedido, sem imposição pelo provedor", effect: "o operador valida a resposta contra o schema antes de devolvê-la" },
    ],
    budget: "VORIX_AI_MAX_CALLS chamadas por execução",
  },
};
// Claude do SERVIDOR (07/12/2026, Codex sem cota): mesmas capacidades e limites do relay, mas automático — responde sem
// operador (claude-ask.mjs) e o designer roda no contêiner isolado com o agente Claude. Só com VORIX_AI_PROVIDER=claude.
CATALOG.claude = {
  ...CATALOG.relay,
  id: "claude",
  label: "claude (servidor)",
  automated: true,
  limitations: CATALOG.relay.limitations.map((item) => item.capability === "strictSchema" ? { ...item, reason: "schema imposto pelo CLI do Claude (--json-schema)", effect: "resposta fora do schema falha a etapa" } : item),
  budget: "VORIX_AI_MAX_CALLS chamadas por execução (assinatura do Claude do servidor)",
};

/** Provedor desta execução (padrão: codex — a produção não define VORIX_AI_PROVIDER). */
export function describeProvider(env = process.env) {
  const base = CATALOG[env.VORIX_AI_PROVIDER === "relay" || env.VORIX_AI_PROVIDER === "claude" ? env.VORIX_AI_PROVIDER : "codex"];
  return { ...base, capabilities: { ...base.capabilities }, limitations: base.limitations.map((item) => ({ ...item })) };
}

/**
 * ROTA DE IMAGEM (08/12/2026) — capacidade INDEPENDENTE do provedor do raciocínio: o catálogo acima diz o que o
 * provedor faz sozinho; esta função aplica o que a execução REALMENTE tem (openai-images.mjs#resolveImageRoute), antes
 * de qualquer escolha de estratégia. Codex pela assinatura → nativa (como antes). Codex pela chave → NÃO tem a nativa
 * (o Codex 0.171 não oferece a ferramenta com login por chave — diagnóstico de 08/12): só a API direta, se autorizada.
 * Claude → só a API direta, se autorizada. Muta o provedor (cópia da execução) e devolve a descrição da rota.
 */
export function applyImageRoute(provider, route) {
  const caps = provider.capabilities;
  const has = route?.route === "codex_native" || route?.route === "openai_images";
  caps.imageGeneration = has;
  caps.imageEdit = has;
  caps.fullAdImage = has;
  caps.imageRoute = route?.route ?? null;
  const imageLimits = ["imageGeneration", "fullAdImage", "imageEdit"];
  provider.limitations = provider.limitations.filter((item) => !imageLimits.includes(item.capability));
  if (!has) {
    const reason = route?.reason ?? "sem rota de geração de imagem nesta execução";
    provider.limitations.push(
      { capability: "imageGeneration", reason, effect: "sem fundo de foto gerada e sem aparelho dentro de foto; estratégias com tela real, produto real, formas e tipografia" },
      { capability: "fullAdImage", reason, effect: "a estratégia peça completa por IA não é oferecida ao Diretor" },
      { capability: "imageEdit", reason, effect: "correção visual só por recomposição local" },
    );
  }
  return { route: route?.route ?? null, label: route?.route === "openai_images" ? `API direta da OpenAI (${route.model}, qualidade ${route.quality})` : route?.route === "codex_native" ? "ferramenta nativa do Codex (assinatura)" : "nenhuma", reason: route?.reason ?? "" };
}

/**
 * Capacidades que a execução vai precisar e que o provedor não tem — conferido ANTES de produzir. `needs`: papéis exigidos
 * (ex.: refação de foto exige imageGeneration). Devolve [] quando tudo existe.
 */
export function missingCapabilities(provider, needs = []) {
  return needs.filter((role) => provider.capabilities[role] !== true).map((role) => ({ capability: role, reason: provider.limitations.find((item) => item.capability === role)?.reason ?? "não declarado pelo provedor" }));
}

/** O que vai ao backend no pedido do brief: só quando falta algo (o pedido da produção fica idêntico). */
export function capabilitiesForBrief(provider) {
  return provider.capabilities.imageGeneration ? undefined : { imageGeneration: false };
}

/**
 * Schema do Diretor sem o que o provedor não executa: tira "photo" do fundo e "device" (aparelho dentro de foto gerada)
 * da encenação. Cópia; o original não muda.
 */
export function directorSchemaFor(schema, capabilities) {
  if (!schema || capabilities?.imageGeneration !== false) return schema;
  const copy = structuredClone(schema);
  const strip = (node, value) => { if (Array.isArray(node?.enum) && node.enum.includes(value) && node.enum.length > 1) node.enum = node.enum.filter((item) => item !== value); };
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (node.properties?.kind && node.properties?.photo) strip(node.properties.kind, "photo");
    if (node.properties?.screenUse) strip(node.properties.screenUse, "device");
    for (const value of Object.values(node)) if (value && typeof value === "object") walk(value);
  };
  walk(copy);
  return copy;
}

/**
 * RESERVA AUTOMÁTICA (07/12/2026, pedido do cliente): cota do Codex esgotada → a execução de IMAGEM (piloto e refação) roda
 * com o Claude do servidor, sem ninguém trocar nada; quando a cota volta, o Codex retoma sozinho. Devolve o ambiente a somar
 * (ou undefined = segue no Codex). Não age quando o provedor já foi escolhido (VORIX_AI_PROVIDER), quando desligada
 * (VORIX_CLAUDE_FALLBACK=off) ou sem a credencial do Claude do servidor. Perfil = o das produções reais pelo Claude
 * (designer programático, 2 rodadas, pauta em camadas, contexto enxuto, 10 chamadas); chave já definida não é trocada.
 * Formato: só peça única fora da refação (a refação refaz a pauta que foi reprovada, seja qual for o formato).
 */
export function claudeFallbackEnv(env, quota, { claudeReady = true } = {}) {
  if (!quota || env.VORIX_AI_PROVIDER || env.VORIX_CLAUDE_FALLBACK === "off" || !claudeReady) return undefined;
  const profile = { VORIX_AI_MAX_CALLS: "10", VORIX_BRIEF_LAYERS: "on", VORIX_STRATEGY_DESIGNER: "on", VORIX_STRATEGY_FALLBACK: "off", VORIX_STRATEGY_ROUNDS: "2", VORIX_CLAUDE_LEAN: "on",
    ...(env.VORIX_REDO_JOB ? {} : { VORIX_EDITORIAL_FORMAT: "single_image" }) };
  const keep = Object.fromEntries(Object.entries(profile).filter(([key]) => env[key] === undefined || env[key] === ""));
  return { ...keep, VORIX_AI_PROVIDER: "claude", VORIX_AI_FALLBACK_REASON: String(quota).slice(0, 200) };
}
