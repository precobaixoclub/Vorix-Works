/**
 * PERFIL DE PRODUÇÃO NO PILOTO (10/12/2026, consolidação do motor de imagens). JavaScript puro (host).
 *
 * O perfil (validado pela API — src/domain/editorial/production-profile.ts, a única validação) chega pelo backend e é
 * TRADUZIDO aqui para as mesmas chaves que os scripts do operador ligavam à mão. O motor não ganha um caminho novo: cada
 * chave continua lida onde sempre foi lida. O que muda é a origem — o perfil versionado da empresa, registrado na peça.
 *
 * Ordem de resolução: variável definida pelo operador nesta execução → perfil da empresa → comportamento atual.
 * `VORIX_PROFILE=off` desliga a leitura (execução exatamente como antes). `VORIX_PROFILE_ID=<id>` (só com a marca indicada)
 * usa um perfil específico — rascunho ou sombra — numa execução avulsa do operador.
 */

/** Chaves que o perfil controla. Uma variável dessas já definida pelo operador nunca é trocada (fica registrada). */
export const PROFILE_KEYS = [
  "VORIX_AI_PROVIDER", "VORIX_RELAY_CREATIVE_MODEL", "VORIX_RELAY_ROUTINE_MODEL", "VORIX_CLAUDE_FALLBACK", "VORIX_CLAUDE_LEAN", "VORIX_CLAUDE_ACCESS",
  "VORIX_CODEX_CREATIVE_MODEL", "VORIX_CODEX_CREATIVE_EFFORT", "VORIX_CODEX_ROUTINE_MODEL", "VORIX_CODEX_AUTH", "VORIX_CODEX_ACCESS", "VORIX_API_PURPOSE",
  "VORIX_IMAGE_ROUTE", "VORIX_IMAGE_MODEL", "VORIX_IMAGE_QUALITY", "VORIX_MAX_PAID_IMAGES", "VORIX_AI_MAX_CALLS",
  "VORIX_BRIEF_LAYERS", "VORIX_STRATEGY_FULL_AD", "VORIX_STRATEGY_DESIGNER", "VORIX_STRATEGY_HYBRID", "VORIX_STRATEGY_ONLY",
  "VORIX_STRATEGY_ROUNDS", "VORIX_STRATEGY_FALLBACK", "VORIX_SCREEN_REFERENCE", "VORIX_EDITORIAL_FORMAT",
];

/** Modos do piloto em que o perfil vale (produção, recuperação imediata e validação). Conferência e seleção: não. */
export const PROFILE_MODES = ["schedule", "publish", "validate"];

/** Rótulo gravado na peça e no consumo. */
export const profileLabelOf = (profile) => `${profile.profileKey}@v${profile.version}`;

/**
 * Ambiente da execução a partir do perfil. `redo` = refação: o formato vem da pauta original (não força imagem única).
 * Nada aqui escolhe modelo: tudo vem do perfil; o que o perfil não declara fica como o motor já fazia.
 */
export function profileEnv(profile, { redo = false } = {}) {
  const config = profile?.config;
  if (!config || config.schema !== 1) throw new Error("PERFIL_INVALIDO: perfil sem configuração reconhecida");
  const allowed = config.strategy.allowed;
  const env = {
    VORIX_PROFILE_ID: String(profile.id), VORIX_PROFILE_LABEL: profileLabelOf(profile), VORIX_PROFILE_STATUS: String(profile.status),
    VORIX_AI_MAX_CALLS: String(config.limits.maxAiCallsPerRun),
    VORIX_MAX_PAID_IMAGES: String(config.limits.maxPaidImagesPerRun),
    VORIX_BRIEF_LAYERS: config.brief.layers ? "on" : "off",
    VORIX_STRATEGY_FULL_AD: allowed.includes("peca_completa_ia") ? "on" : "off",
    VORIX_STRATEGY_DESIGNER: allowed.includes("designer_programatico") ? "on" : "off",
    VORIX_STRATEGY_HYBRID: allowed.includes("producao_hibrida") ? "on" : "off",
    ...(allowed.length === 1 ? { VORIX_STRATEGY_ONLY: allowed[0] } : {}),
    VORIX_STRATEGY_ROUNDS: String(config.strategy.rounds),
    VORIX_STRATEGY_FALLBACK: config.strategy.fallback ? "on" : "off",
    // Referência da tela para o gerador (D10): experimento desligado — o perfil o mantém desligado.
    VORIX_SCREEN_REFERENCE: "off",
    ...(redo ? {} : { VORIX_EDITORIAL_FORMAT: config.formats[0] }),
  };
  if (config.director.provider === "claude") {
    Object.assign(env, { VORIX_AI_PROVIDER: "claude", VORIX_RELAY_CREATIVE_MODEL: config.director.model, VORIX_RELAY_ROUTINE_MODEL: config.review.model,
      // Contingência do perfil decide (nunca a reserva automática antiga); contexto enxuto do Claude, como nas peças aprovadas.
      VORIX_CLAUDE_FALLBACK: "off", VORIX_CLAUDE_LEAN: "on",
      // Acesso por CHAMADA (ai-relay.mjs): assinatura, chave de API ou híbrido (assinatura → API na falta de cota → volta).
      VORIX_CLAUDE_ACCESS: ["api", "hybrid"].includes(config.director.access) ? config.director.access : "subscription" });
  } else {
    Object.assign(env, { VORIX_CODEX_CREATIVE_MODEL: config.director.model, VORIX_CODEX_ROUTINE_MODEL: config.review.model, VORIX_CLAUDE_FALLBACK: "off",
      ...(config.director.effort ? { VORIX_CODEX_CREATIVE_EFFORT: config.director.effort } : {}),
      ...(config.director.access === "api" ? { VORIX_CODEX_AUTH: "api", VORIX_API_PURPOSE: "perfil" } : {}),
      // HÍBRIDO DO CODEX (10/12/2026): decidido por EXECUÇÃO no lançamento da marca (codex-social-schedule.mjs) — cota da
      // assinatura gravada como esgotada → a execução inteira vai pela chave; cota livre → assinatura.
      ...(config.director.access === "hybrid" ? { VORIX_CODEX_ACCESS: "hybrid" } : {}) });
  }
  if (config.image.provider === "openai_images") Object.assign(env, { VORIX_IMAGE_ROUTE: "openai", VORIX_IMAGE_MODEL: config.image.model, VORIX_IMAGE_QUALITY: config.image.quality });
  else if (config.image.provider === "none") env.VORIX_IMAGE_ROUTE = "off";
  return env;
}

/**
 * Soma o perfil ao ambiente: o que o operador já definiu PERMANECE (e é listado em `kept`), o resto vem do perfil.
 * Exceção: as marcas do próprio perfil (id, rótulo, estado) sempre vêm dele.
 */
export function mergeProfileEnv(env, overlay) {
  const kept = [];
  const applied = {};
  for (const [key, value] of Object.entries(overlay)) {
    const own = key.startsWith("VORIX_PROFILE_");
    if (!own && env[key] !== undefined && env[key] !== "") { if (env[key] !== value) kept.push(key); continue; }
    applied[key] = value;
  }
  return { env: { ...env, ...applied }, applied, kept };
}

/**
 * Hora e modo efetivos da linha de comando, iguais aos do piloto (`auto` às 11h/18h = produção do horário seguinte; fora
 * disso = conferência). Usado antes de qualquer outro trabalho, para decidir se o perfil vale nesta execução.
 */
export function commandOf(argv, currentHour) {
  const [requestedHour, requestedMode = "schedule", workspace] = argv;
  const hour = requestedHour === "auto" ? String(currentHour === 11 || currentHour === 18 ? currentHour + 1 : currentHour) : requestedHour;
  const mode = requestedHour === "auto" && currentHour !== 11 && currentHour !== 18 ? "reconcile" : requestedMode;
  return { hour, mode, workspace };
}

/**
 * Plano da execução: `relaunch` = marcas que rodam num processo próprio com o perfil (ambiente somado); `stay` = marcas que
 * seguem neste processo pelo caminho atual; `shadow` = perfis em sombra (só registro). `resolved` = { [workspaceId]: { profile, source } }.
 */
export function profilePlan({ targets, resolved }) {
  const relaunch = [];
  const stay = [];
  const shadow = {};
  for (const workspaceId of targets) {
    const entry = resolved[workspaceId];
    if (entry?.profile && entry.source !== "sombra") relaunch.push(workspaceId);
    else stay.push(workspaceId);
    if (entry?.profile && entry.source === "sombra") shadow[workspaceId] = profileLabelOf(entry.profile);
  }
  return { relaunch, stay, shadow };
}
