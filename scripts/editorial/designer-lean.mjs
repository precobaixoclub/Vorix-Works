// PERFIL ENXUTO DO DESIGNER (08/12/2026, investigação dos ~21,7 mil tokens do 1º turno). OPCIONAL e DESLIGADO por padrão:
// só com VORIX_DESIGNER_LEAN — o perfil completo continua valendo até uma validação comparativa de qualidade.
// Puro (testado): só monta argumentos do CLI do Claude Code (2.1.334). A sessão, a guarda (PreToolUse via --settings), o
// contêiner isolado, a rede com proxy, o kit de trabalho e a adoção restrita continuam exatamente os de
// designerContainerSession.
//
// Medição no servidor (08/12/2026, mesmo contêiner/rede/guarda, pedido trivial, Opus 5.5) — contexto da 1ª chamada:
//   padrão (20 ferramentas, 17 skills, 45 comandos)            15.420 tokens
//   "ferramentas": Read/Write/Edit/Bash + sem comandos/skills    6.380  (−59%)
//   "completo": + instrução de sistema do designer              4.576  (−70%)
// A guarda continua carregando nos dois (ls /kit recusado pelo designer-guard) e o Read de imagem funciona.

/**
 * Ferramentas que o designer usa de fato (rastros RAA-049 T1/T2, CMKV-030b): Read (código, prévia e imagens), Write/Edit
 * (Art.tsx) e Bash (só o render — a guarda recusa o resto). A resposta final (StructuredOutput) entra pelo --json-schema.
 * Fora: Cron*, Worktree, ListAgents, Monitor, RemoteTrigger, ReportFindings, ScheduleWakeup, SendMessage, Skill, TaskStop,
 * ToolSearch, Workflow — o --disallowedTools atual não cobria nenhuma delas.
 */
export const LEAN_TOOLS = ["Read", "Write", "Edit", "Bash"];

/**
 * Instrução de sistema do designer publicitário, no lugar da instrução genérica do Claude Code (engenharia de software,
 * git, tarefas, tom de conversa). O pedido de cada rodada (designerPrompt) continua sendo o conteúdo.
 */
export const LEAN_SYSTEM_PROMPT = [
  "Você é o designer publicitário de uma agência, numa sessão não interativa (ninguém responde perguntas): recebe um pedido e entrega UMA arte em código React/Remotion, renderizada, olhada e corrigida por você.",
  "Ferramentas: Read (arquivos de texto e IMAGENS — use para ver a prévia renderizada e os ativos), Write e Edit (código da arte), Bash (somente o comando de render indicado no pedido; outros comandos são recusados pela guarda). Várias ferramentas numa mesma resposta rodam em ordem.",
  "Siga o pedido do usuário à risca: caminhos, limites de chamadas e renders, texto aprovado, marcações e regras de conteúdo. Uma recusa da guarda ou do render explica o motivo — corrija e siga, sem tentar contornar.",
  "Não explore pastas, não releia arquivo que não mudou e não escreva explicações longas entre as ferramentas. Ao terminar (ou no limite), entregue a resposta final pela ferramenta de saída estruturada, com os campos pedidos.",
].join("\n");

/**
 * Modo do perfil (puro): undefined = desligado (padrão). "ferramentas" (VORIX_DESIGNER_LEAN=on) = corta ferramentas,
 * comandos e skills e MANTÉM a instrução de sistema do Claude Code (menor risco; ~90% da economia). "completo"
 * (VORIX_DESIGNER_LEAN=completo) = também troca a instrução de sistema pela do designer.
 */
export function designerLeanMode(env = process.env) {
  const value = String(env.VORIX_DESIGNER_LEAN ?? "").trim().toLowerCase();
  if (/^(on|1|true|sim|ferramentas)$/.test(value)) return "ferramentas";
  if (value === "completo") return "completo";
  return undefined;
}

/**
 * Argumentos extras do perfil (vão no fim dos argumentos do CLI, depois da imagem do contêiner).
 * NUNCA usa --bare: ele ignora os hooks do --settings (a guarda) e não lê o token OAuth.
 */
export function designerLeanArgs(mode) {
  if (!mode) return [];
  return ["--tools", LEAN_TOOLS.join(","), "--disable-slash-commands", ...(mode === "completo" ? ["--system-prompt", LEAN_SYSTEM_PROMPT] : [])];
}

/** Aplica o perfil aos argumentos do Claude no contêiner quando ligado; desligado devolve os mesmos argumentos. */
export function withDesignerLean(args, env = process.env) {
  const mode = designerLeanMode(env);
  if (!mode) return args;
  if (args.includes("--bare")) throw new Error("perfil enxuto do designer: --bare desligaria a guarda (hooks do --settings)");
  if (!args.includes("--settings")) throw new Error("perfil enxuto do designer: sem --settings a guarda (PreToolUse) não carrega");
  return [...args, ...designerLeanArgs(mode)];
}
