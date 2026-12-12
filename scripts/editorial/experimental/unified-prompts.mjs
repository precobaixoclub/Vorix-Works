/**
 * ARQUITETURA CRIATIVA UNIFICADA — instruções do agente (experimental, 12/12/2026).
 *
 * UM agente (Claude Opus) faz concepção, direção de arte, storyboard, motion design, código, render, análise e refino numa
 * sessão contínua (etapa 1 → voz gravada → etapa 2 na MESMA sessão, por --resume). As instruções dizem o que é um bom
 * anúncio e o que será conferido no resultado; não prescrevem layout, técnica nem quantidade de efeitos. O que é extenso
 * (marca, fatos, direitos, trilhas, ferramentas, competências) fica em arquivos do kit, lidos sob demanda — não no prompt.
 * Puro (sem fs): testado em tests/unified-video-experimental.test.mjs.
 */

/** Limites definidos ANTES da prova, com a CMKV 001 como referência (2,15 M de entrada, 72 mil de saída, US$ 3,51 de
 * equivalente, 46 min, 42 turnos do estúdio). Teto total = 2× o equivalente da 001; cada etapa tem turnos/tempo próprios. */
export const LIMITS = {
  reference: { inputTokens: 2_154_460, outputTokens: 72_171, usd: 3.51, minutes: 46, studioTurns: 42 },
  etapa1: { turns: 45, budgetUsd: 3.0, minutes: 40 },
  etapa2: { turns: 45, budgetUsd: 3.0, minutes: 40 },
  correcao: { turns: 16, budgetUsd: 0.8, minutes: 15, rounds: 1 },
  fatos: { turns: 10, budgetUsd: 0.5, minutes: 8, rounds: 1 },
  totalUsd: 7.02,
};

const str = (min = 0) => ({ type: "string", ...(min ? { minLength: min } : {}) });

export const SCHEMA_ETAPA1 = { type: "object", additionalProperties: false,
  required: ["concept", "storyboard", "music", "materials", "tools", "previewRenders", "selfCritique", "limitations"],
  properties: {
    concept: { type: "object", additionalProperties: false, required: ["name", "idea", "hook", "whySells", "visualDevice"],
      properties: { name: str(2), idea: str(10), hook: str(4), whySells: str(10), visualDevice: str(4) } },
    storyboard: { type: "array", minItems: 2, maxItems: 7, items: { type: "object", additionalProperties: false, required: ["scene", "seconds", "visual", "onScreenText", "voice"],
      properties: { scene: { type: "integer" }, seconds: { type: "number" }, visual: str(4), onScreenText: str(), voice: str(2) } } },
    music: { type: "object", additionalProperties: false, required: ["choice", "reason"], properties: { choice: str(1), reason: str() } },
    materials: { type: "array", maxItems: 24, items: { type: "object", additionalProperties: false, required: ["file", "use"], properties: { file: str(1), use: str() } } },
    tools: { type: "array", maxItems: 24, items: str(1) },
    previewRenders: { type: "integer" },
    selfCritique: str(),
    limitations: str(),
  } };

export const SCHEMA_ETAPA2 = { type: "object", additionalProperties: false,
  required: ["summary", "renders", "done", "onScreenText", "materialsUsed", "toolsUsed", "conceptEvolution", "strengths", "weaknesses", "limitations"],
  properties: {
    summary: str(), renders: { type: "integer" }, done: { type: "boolean" },
    onScreenText: { type: "array", maxItems: 40, items: str(1) },
    materialsUsed: { type: "array", maxItems: 30, items: str(1) },
    toolsUsed: { type: "array", maxItems: 30, items: str(1) },
    conceptEvolution: str(), strengths: str(), weaknesses: str(), limitations: str(),
  } };

const line = (label, value) => (value ? `- **${label}:** ${value}` : "");
const list = (items) => items.filter(Boolean).map((x) => `- ${x}`).join("\n");

/** BRIEFING.md do kit: tudo o que o agente consulta sob demanda (marca, pauta, fatos, direitos, trilhas, acervo). */
export function briefingMarkdown({ brief, idea, facts, rights, music = [], references = [], lessons = [], acervo, omittedFacts = [] }) {
  const b = brief.brand ?? {};
  const p = b.profile ?? {};
  return [
    `# Briefing — ${b.name}`,
    "",
    "## A pauta (objetivo comercial desta peça)",
    line("Título", idea.title), line("Mensagem", brief.idea?.message), line("Objetivo", brief.idea?.objective), line("Público", brief.idea?.audience),
    line("Chamada (CTA)", brief.idea?.cta), line("Abordagem sugerida pela pauta (sugestão, não obrigação)", brief.idea?.approach), line("Estrutura sugerida", brief.idea?.narrative),
    "",
    "## A marca",
    line("Tom", b.tone), line("Posicionamento", p.positioning), line("Público", p.audience), line("Estilo", (p.style ?? []).join(", ")), line("Tipografia", p.typography),
    line("Paleta", Object.entries(b.palette ?? {}).map(([k, v]) => `${k} ${v}`).join(" · ")),
    line("Design derivado", b.design ? `fonte ${b.design.font}, tinta ${b.design.ink}, papel ${b.design.paper}, destaque ${b.design.accent}` : ""),
    line("Diferenciais", (p.differentiators ?? []).join(" · ")), line("Padrões preferidos", (p.preferred ?? []).join(" · ")), line("A marca não quer", (p.forbidden ?? []).join(" · ")),
    line("Logo", p.logoBackground ? `/kit/public/M1.png — ${p.logoBackground}` : "/kit/public/M1.png"),
    lessons.length ? `\n### O que a marca já aprovou/reprovou\n${list(lessons)}` : "",
    "",
    "## FATOS (únicos números e afirmações comerciais permitidos na tela e na voz)",
    list(facts),
    omittedFacts.length ? `\nFora desta peça (a pauta não permite): ${omittedFacts.map((f) => f.fact).join(" · ")}` : "",
    "",
    "## Direitos e fidelidade",
    list([
      rights,
      "A peça mostrada é a vendida: estampa, cores e proporções idênticas às da foto oficial. Recortar, mover, girar, iluminar, mudar o fundo e criar cenário pode; redesenhar, recolorir ou inventar estampa não.",
      "Nada de processo de fabricação, característica, prova ou demonstração que não exista nos materiais ou nos FATOS.",
      "Códigos internos (ex.: 000123) servem só para você identificar a foto: nunca aparecem na tela nem na voz.",
      "Estampas com marcas de terceiros podem aparecer como estão (autorização comercial registrada para orgânico no Instagram e Facebook), sem sugerir parceria, patrocínio ou licenciamento.",
    ]),
    "",
    "## Trilhas disponíveis (escolha uma pelo id, ou \"nenhuma\")",
    list(music.map((t) => `${t.id} — ${t.title} (${t.mood}, ${t.bpm} bpm, ${t.seconds}s)`)),
    references.length ? `\n## Referências visuais da marca (inspiram a linguagem; não copie)\n${list(references)}` : "",
    "",
    "## Acervo",
    acervo,
  ].filter((x) => x !== "").join("\n");
}

/** Etapa 1: conhecer os materiais → ideia → storyboard → prévia econômica validada → roteiro da voz. */
export function promptEtapa1({ brand, idea, seconds = [15, 25], limits = LIMITS.etapa1 }) {
  return [
    `Você é diretor de arte e motion designer sênior de uma agência de publicidade de alto nível. Vai criar, do início ao fim, UM Reels (vertical 1080×1920, 30 fps, ${seconds[0]}–${seconds[1]} s, com locução e trilha) para a marca ${brand}: você concebe, escreve, desenha, anima em código (React + Remotion), renderiza, assiste e refina, nesta sessão.`,
    `PAUTA: ${idea.title}${idea.message ? ` — ${idea.message}` : ""}${idea.cta ? ` · chamada: ${idea.cta}` : ""}.`,
    "Comece lendo /kit/BRIEFING.md (pauta, marca, FATOS, direitos, trilhas) e /kit/FERRAMENTAS.md (o que está instalado, testado, e como usar).",
    "CONHEÇA O MATERIAL ANTES DE TER A IDEIA: veja a visão do catálogo (/kit/acervo/inventario-resumo-*.jpg), as cores do que interessar (/kit/acervo/inventario-cores-*.jpg; id, cor e resolução real) e o que mais estiver em /kit/acervo (site, gravação, referências). Escolha a ideia a partir do que existe, inclusive outros produtos, cores e a loja real. Abra em resolução real só o que for considerar. Antes de planejar close ou ampliação, confira se a resolução aguenta. Se um detalhe que você queria não existe em foto real, adapte a ideia ao que existe.",
    "O QUE FAZ UM ANÚNCIO DE AGÊNCIA:",
    "- gancho visual que prende nos primeiros 1–2 s;",
    "- uma ideia clara, com motivo para a pessoa querer o produto;",
    "- composição pensada para a tela vertical inteira;",
    "- hierarquia que se lê de relance;",
    "- ritmo com variação (respiro e aceleração);",
    "- imagem, movimento, texto, música e voz contando a mesma coisa;",
    "- produto real como herói;",
    "- identidade da marca consistente;",
    "- chamada clara no fim.",
    "Simplicidade é escolha válida quando executada com primor. Foto parada com câmera lenta e legenda não é simplicidade, é execução pobre.",
    "REPERTÓRIO (tudo disponível; use só o que servir à ideia):",
    "- recortar a pessoa ou a peça e trabalhar em camadas, com profundidade 2.5D;",
    "- trocar o fundo, criar cenários e plano 3D;",
    "- transições contextualizadas, motion blur, tipografia cinética;",
    "- formas e trajetórias vetoriais, texturas e ruído;",
    "- gravação real do site;",
    "- vários produtos, cores e composições do catálogo.",
    "Nenhuma técnica é obrigatória e não há quantidade mínima de cortes, fotos ou efeitos.",
    "FIDELIDADE E FATOS (conferidos no resultado): a peça mostrada é a vendida, com estampa, cores e proporções da foto oficial. Números e afirmações comerciais saem só dos FATOS do briefing. Nada de processo, característica ou demonstração que não exista.",
    "TÉCNICO (conferido no fim; considere desde o começo sem deixar que defina o layout): textos fora das zonas da interface do Instagram, fonte ≥ 36 px, texto inteiro no quadro e sem sobreposição, marca e chamada legíveis no fecho, sem <Audio> na composição.",
    "ESTA ETAPA (1 de 2):",
    "1. Explore o acervo.",
    "2. Decida a ideia e o storyboard.",
    "3. Construa uma PRÉVIA ECONÔMICA de verdade (animatic em código: composição e movimento reais, tempos estimados, ainda sem a voz).",
    "4. Valide a prévia com `node /kit/ferramentas/movimento.mjs` (sequência densa por trecho + fatos medidos) e, para composição e tipografia em alta, com `node /kit/render.mjs preview <quadros>`.",
    "5. Ajuste até a ideia funcionar visualmente. Se descobrir uma solução visual melhor, evolua a ideia (mantendo o objetivo comercial, os fatos e a intenção da pauta) e diga o que mudou.",
    "No fim, entregue o roteiro da LOCUÇÃO por cena (frases naturais, faladas em português do Brasil; números como devem ser falados) e a duração planejada de cada cena. A voz será gravada com esse texto e você continua NESTA sessão para finalizar sobre a voz real.",
    `RITMO DE TRABALHO: cada passo reenvia a sessão inteira, então olhe só o necessário, escreva em poucas reescritas e não renderize sem ter mudado algo. Se duas rodadas seguidas não melhorarem a prévia, pare e registre o que falta em "limitations". Teto desta etapa: ${limits.turns} turnos.`,
    "Devolva o JSON pedido:",
    "- concept (nome, ideia, gancho, por que vende, recurso visual central);",
    "- storyboard (cena, segundos, visual, texto da tela, voz);",
    "- music (id da trilha ou \"nenhuma\", e o motivo);",
    "- materials (arquivos do acervo usados e para quê);",
    "- tools (ferramentas e pacotes usados);",
    "- previewRenders;",
    "- selfCritique (o que ainda está fraco, com honestidade);",
    "- limitations (o que faltou de material ou de ferramenta).",
  ].join("\n");
}

/** Etapa 2 (mesma sessão): finalizar sobre a voz real. */
export function promptEtapa2({ words = [], times = [], seconds, music, limits = LIMITS.etapa2 }) {
  return [
    "A VOZ FOI GRAVADA. Etapa 2 de 2: finalize o anúncio sobre a locução real, nesta mesma sessão.",
    `- /kit/src/lib/vorix/timing.ts agora tem SCENE_TIMES (início e fim de cada cena, em segundos) e DURATION_SECONDS = ${seconds}, alinhados à fala gravada. Duração total do vídeo = ${Math.round(seconds * 30)} quadros. Cronometre as cenas por eles.`,
    `- Tempos das cenas (s): ${times.map((t, i) => `cena ${i + 1}: ${t.start.toFixed(2)}–${t.end.toFixed(2)}`).join(" · ")}`,
    `- Palavras faladas (início–fim em s): ${words.map((w) => `${w.word} ${Number(w.start).toFixed(2)}–${Number(w.end).toFixed(2)}`).join(", ")}`,
    "- A voz está em /kit/public/audio/locucao.wav, para movimento guiado pelo áudio se quiser. Não ponha <Audio> na composição.",
    `- Trilha: ${music}.`,
    "Finalize com nível de agência:",
    "- sincronize entradas e viradas com a fala;",
    "- refine composição, movimento, tipografia e acabamento;",
    "- confira o filme inteiro com `node /kit/ferramentas/movimento.mjs` (ritmo, trechos parados, legibilidade, zonas da interface);",
    "- corrija o que for técnico sem destruir a composição;",
    "- se uma correção mudar muito a composição, olhe de novo o resultado antes de terminar.",
    `Se duas rodadas seguidas não melhorarem, pare e registre. Teto desta etapa: ${limits.turns} turnos. O código final precisa renderizar sem erro.`,
    "Devolva o JSON pedido:",
    "- summary;",
    "- renders;",
    "- done (a última prévia renderizou);",
    "- onScreenText (TODOS os textos que aparecem na tela, na ordem);",
    "- materialsUsed;",
    "- toolsUsed;",
    "- conceptEvolution (\"\" se manteve a ideia da etapa 1);",
    "- strengths e weaknesses (avaliação crítica honesta; quem decide se está publicável é a pessoa, não você);",
    "- limitations.",
  ].join("\n");
}

/** Correção técnica (mesma sessão, uma rodada): fatos medidos no render final, sem destruir a composição. */
export function promptCorrecao({ problems = [], limits = LIMITS.correcao }) {
  return [
    "O CONTROLE TÉCNICO FINAL mediu, no render em resolução cheia, os problemas abaixo. Eles impedem a entrega:",
    ...problems.map((p) => `- ${p}`),
    "Corrija só o necessário para resolver esses pontos, preservando a ideia e a composição.",
    "Se a correção mudar significativamente a composição, analise o resultado de novo com `node /kit/ferramentas/movimento.mjs` antes de terminar.",
    `Teto: ${limits.turns} turnos. Devolva o mesmo JSON da etapa 2 (com onScreenText atualizado).`,
  ].join("\n");
}

/** Fatos na VOZ (antes de gravar): número fora dos FATOS não pode ser gravado. Uma rodada curta. */
export function promptFatos({ unknown = [], limits = LIMITS.fatos }) {
  return [
    `Antes de gravar a voz: o roteiro tem número(s) fora dos FATOS do briefing: ${unknown.map((n) => `"${n}"`).join(", ")}.`,
    "Reescreva as falas (e os textos da tela) usando só os FATOS, sem perder a ideia.",
    `Teto: ${limits.turns} turnos. Devolva o mesmo JSON da etapa 1 completo.`,
  ].join("\n");
}

/** Receita determinística da gravação do site (sem IA): abrir, percorrer a vitrine e voltar ao topo. */
export function siteRecipeSteps() {
  return [
    { action: "wait", ms: 1500 }, { action: "mark", label: "abertura", elements: [] },
    { action: "scrollBy", px: 700 }, { action: "wait", ms: 900 }, { action: "scrollBy", px: 900 }, { action: "wait", ms: 900 },
    { action: "scrollBy", px: 900 }, { action: "wait", ms: 900 }, { action: "scrollBy", px: 900 }, { action: "wait", ms: 1200 },
    { action: "mark", label: "vitrine", elements: [] },
  ];
}

/** Preço público em FATO: uniforme = uma frase; variado = faixa (mínimo e máximo). Nunca inventa preço. */
export function priceFacts(items, brand) {
  const cents = [...new Set(items.map((i) => i.priceCents).filter((c) => Number.isFinite(c) && c > 0))].sort((a, b) => a - b);
  if (!cents.length) return [];
  const brl = (c) => `R$ ${(c / 100).toFixed(2).replace(".", ",")}`;
  return cents.length === 1
    ? [`Preço público de cada camiseta do catálogo de ${brand}: ${brl(cents[0])} (loja oficial, cadastro de produtos)`]
    : [`Preços públicos das camisetas do catálogo de ${brand}: de ${brl(cents[0])} a ${brl(cents.at(-1))} (loja oficial, cadastro de produtos)`];
}

/** Uso de uma sessão do CLI (mesma conta do estúdio: entrada inclui a leitura do cache). */
export function sessionUsage(res, ms) {
  const u = res?.usage;
  if (!u) return null;
  return {
    input: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
    cached: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, newInput: u.input_tokens ?? 0,
    output: u.output_tokens ?? 0, turns: res?.num_turns ?? 0, ms,
    costUSD: Number.isFinite(Number(res?.total_cost_usd)) ? Number(res.total_cost_usd) : null,
    model: Object.keys(res?.modelUsage ?? {})[0] ?? null, stop: res?.subtype ?? null,
  };
}
