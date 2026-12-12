// MODO REGRESSÃO (10/12/2026, fase 1 da consolidação — bateria determinística): VORIX_REGRESSION=1 reproduz uma execução
// GRAVADA só para conferir o veredito do código atual. Reaproveita a retomada gravada (respostas de IA e imagem original da
// auditoria, sha256 conferido) e a homologação (saída em pasta própria), e acrescenta travas que a produção não tem:
//   • nenhuma chamada de IA — nem a de retomada com geração (sem provedor "ao vivo"; etapa sem gravação falha);
//   • nenhuma imagem paga — rota de imagem desligada e limite de imagens pagas 0;
//   • nenhuma escrita na produção — modo validate, registro e auditoria na pasta da regressão, sem relatório do painel;
//   • a pauta é escolhida mesmo publicada (a referência positiva já foi ao ar), e a própria publicação dela não conta
//     como repetição/vizinha — sem isso a peça seria comparada com ela mesma.
// O que NÃO muda: Diretor, critérios, prompts, avaliação, piso 7,0, Gate, OCR, logo, enquadramento — o código roda igual.
// JavaScript puro (host).

/** Variáveis que a regressão nunca aceita: ligariam IA ao vivo, recomposição com revisões ao vivo, chave ou envio. */
const FORBIDDEN = ["VORIX_RESUME_RECOMPOSE", "VORIX_CODEX_AUTH", "VORIX_APPROVAL_ONLY", "VORIX_RELAY_DIR"];

/** Problemas que impedem a execução em modo regressão (lista vazia = pode rodar). Sem VORIX_REGRESSION=1: sempre vazia. */
export function regressionProblems(env, { mode, workspace, onlyIdea } = {}) {
  if (env.VORIX_REGRESSION !== "1") return [];
  const problems = [];
  if (!env.VORIX_RESUME_AUDIT) problems.push("exige VORIX_RESUME_AUDIT (execução gravada)");
  if (mode !== "validate") problems.push("exige o modo validate");
  if (!workspace || !onlyIdea) problems.push("exige a marca e a pauta (VORIX_EDITORIAL_IDEA) indicadas");
  if (!env.VORIX_HOMOLOG_OUT) problems.push("exige VORIX_HOMOLOG_OUT (pasta própria da regressão)");
  if (!env.VORIX_LEDGER_DIR) problems.push("exige VORIX_LEDGER_DIR (registro fora da produção)");
  if (env.VORIX_HOMOLOG_OUT && env.VORIX_LEDGER_DIR && [env.VORIX_HOMOLOG_OUT, env.VORIX_LEDGER_DIR].some((dir) => /^\/var\/lib\/vorix-codex(\/|$)/.test(dir)))
    problems.push("a pasta da regressão não pode ficar dentro de /var/lib/vorix-codex (produção)");
  if (env.VORIX_MAX_PAID_IMAGES !== "0") problems.push("exige VORIX_MAX_PAID_IMAGES=0");
  for (const name of FORBIDDEN) if (env[name]) problems.push(`${name} não é permitida na regressão`);
  // Replanejamento da tela: só a resposta GRAVADA (a execução reproduzida foi replanejada); "live" chamaria o Diretor.
  if (env.VORIX_SCREEN_REPLAN && env.VORIX_SCREEN_REPLAN !== "recorded") problems.push("VORIX_SCREEN_REPLAN na regressão só aceita \"recorded\"");
  return problems;
}

/** Replanejamento da tela nesta execução: o da retomada com geração (live|recorded) ou, na regressão, só o gravado. */
export function screenReplanModeFor(env, { resumeGenerate, regression }) {
  const value = env.VORIX_SCREEN_REPLAN;
  if (regression) return value === "recorded" ? "recorded" : undefined;
  return resumeGenerate && ["live", "recorded"].includes(value) ? value : undefined;
}

/** Recusa a execução (erro "REGRESSAO:") quando o modo está pedido e alguma trava falta. */
export function assertRegression(env, context) {
  const problems = regressionProblems(env, context);
  if (problems.length) throw new Error(`REGRESSAO: execução recusada — ${problems.join("; ")}`);
  return env.VORIX_REGRESSION === "1";
}

/**
 * BANCO SOMENTE LEITURA NA REGRESSÃO (12/12/2026). A bateria comparava o banco INTEIRO antes e depois: qualquer uso legítimo
 * da plataforma durante o deploy (um cliente pedindo produção à Vera, uma aprovação no WhatsApp) reprovava a bateria e
 * derrubava o deploy. Agora a prova de que a regressão não escreve vem do próprio PostgreSQL: toda chamada ao backend em
 * modo regressão abre a sessão com default_transaction_read_only=on — uma escrita vira erro do caso, nunca alteração
 * silenciosa — e a bateria confere isso (sonda) antes do primeiro caso. Mudanças no banco feitas por outros passam a ser
 * registradas como atividade concorrente; os arquivos do piloto continuam conferidos com rigor.
 */
export const READ_ONLY_DB = "PGOPTIONS=-c default_transaction_read_only=on";
/** Argumentos extras do `docker exec` no contêiner da API: banco somente leitura quando em modo regressão. */
export function containerEnvArgs(env = process.env) {
  return env.VORIX_REGRESSION === "1" ? ["-e", READ_ONLY_DB] : [];
}
