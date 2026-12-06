// PERFIL ENXUTO do Codex CLI para etapas que só devolvem JSON (estúdio, júri, plano de cenas, julgamentos): medido em
// 02/12/2026 no servidor (codex-cli 0.171.0-alpha.13, gpt-6.2-sol, chamada mínima com schema):
//   padrão do piloto ............................................ 17.252 tokens de entrada
//   sem apps/plugins/navegador/computador/imagem/multiagente ..... 13.995
//   + sem ferramentas de shell/visualizar imagem .................. 13.282
//   + instrução-base curta (model_instructions_file) .............. 7.904
//   + sem busca na web ............................................ 5.377
//   + sem instruções de permissão/ambiente/skills/apps ............ 4.713  (−73%)
// NÃO usar em etapas que geram imagem (image_generation) ou que precisam LER arquivos (.agents/skills via shell).
// Opt-in: o piloto só passa a usar depois da comparação de qualidade aprovada (ver relatório da etapa E).
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

export const LEAN_DISABLED = ["apps", "plugins", "remote_plugin", "browser_use", "browser_use_external", "browser_annotation_api", "computer_use", "image_generation", "multi_agent", "goals", "tool_suggest", "sleep_tool", "skill_search", "in_app_browser", "hooks", "guardian_approval", "shell_tool", "unified_exec", "unified_exec_tty", "view_image", "shell_snapshot"];
export const LEAN_INSTRUCTIONS = "Você trabalha numa agência publicitária brasileira. Responda SOMENTE com o JSON pedido, exatamente conforme o schema fornecido. Não execute comandos e não gere imagens.\n";
export const LEAN_CONFIG = ["web_search=\"disabled\"", "tools.web_search=false", "include_permissions_instructions=false", "include_environment_context=false", "skills.include_instructions=false", "include_apps_instructions=false"];

/** Argumentos do perfil enxuto (escreve a instrução-base curta na pasta do job, legível pelo usuário do Codex). */
export async function leanArgs(jobDir) {
  const file = join(jobDir, "instrucao-base.txt");
  await writeFile(file, LEAN_INSTRUCTIONS, { mode: 0o644 });
  return [...LEAN_DISABLED.flatMap((f) => ["--disable", f]), "-c", `model_instructions_file="${file}"`, ...LEAN_CONFIG.flatMap((c) => ["-c", c])];
}

/**
 * PERFIL ENXUTO DA GERAÇÃO DE IMAGEM (07/12/2026, opt-in VORIX_CODEX_LEAN_IMAGE=1): mantém a ferramenta de imagem, o
 * shell e a instrução-base padrão; desliga só o que nunca é usado para desenhar (apps, plugins, navegador, computador,
 * multiagente, busca, memórias). Ainda não medido em geração real — o piloto cai no perfil completo na 2ª tentativa.
 */
export const IMAGE_LEAN_DISABLED = ["apps", "plugins", "remote_plugin", "browser_use", "browser_use_external", "browser_annotation_api", "computer_use", "multi_agent", "goals", "tool_suggest", "sleep_tool", "skill_search", "in_app_browser", "hooks", "guardian_approval"];
export const IMAGE_LEAN_CONFIG = ["web_search=\"disabled\"", "tools.web_search=false", "include_apps_instructions=false"];
export const imageLeanArgs = () => [...IMAGE_LEAN_DISABLED.flatMap((f) => ["--disable", f]), ...IMAGE_LEAN_CONFIG.flatMap((c) => ["-c", c])];
