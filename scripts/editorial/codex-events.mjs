// Leitura dos eventos `codex exec --json`: a última mensagem do agente e o CONSUMO REAL somado dos `turn.completed`
// (input_tokens, cached_input_tokens, output_tokens). Usado pelo piloto e pelas provas — antes os tokens eram descartados.
export function parseCodexEvents(stdout) {
  let text;
  // Sessão do Codex (thread.started): as imagens da ferramenta nativa ficam em generated_images/<threadId>/ — é por ela
  // que o piloto acha a imagem quando a resposta aponta um arquivo errado (prova VWX-028b: imagem válida perdida).
  let threadId;
  const usage = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, turns: 0 };
  const skillReads = [];
  for (const line of String(stdout).split("\n")) {
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (event.type === "thread.started" && typeof event.thread_id === "string") threadId = event.thread_id;
    if (event.type === "item.completed" && event.item?.type === "agent_message") text = event.item.text;
    // Evidência de uso de Skill: comandos de leitura sobre .agents/skills/<nome>/...
    if (event.type === "item.completed" && event.item?.type === "command_execution") for (const m of String(event.item.command ?? "").matchAll(/\.agents\/skills\/([^\s'"]+)/g)) skillReads.push(m[1]);
    if (event.type === "turn.completed" && event.usage) {
      usage.turns += 1;
      usage.inputTokens += Number(event.usage.input_tokens ?? 0);
      usage.cachedInputTokens += Number(event.usage.cached_input_tokens ?? 0);
      usage.outputTokens += Number(event.usage.output_tokens ?? 0);
      // Raciocínio (08/12/2026): só quando o Codex informa — ausente = indisponível, nunca zero inventado.
      if (event.usage.reasoning_output_tokens !== undefined) usage.reasoningTokens = (usage.reasoningTokens ?? 0) + Number(event.usage.reasoning_output_tokens ?? 0);
    }
  }
  return { text, usage, skillReads: [...new Set(skillReads)], ...(threadId ? { threadId } : {}) };
}
