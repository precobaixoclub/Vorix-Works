/**
 * ARQUITETURA CRIATIVA UNIFICADA — instruções do agente de vídeo (oficial desde 12/12/2026; prova experimental antes).
 *
 * UM agente (Claude Opus) faz exploração criativa, concepção, direção de arte, storyboard, motion design, código, render,
 * análise e refino numa sessão contínua (etapa 1 → voz gravada → etapa 2 → revisão de nível, na MESMA sessão, por
 * --resume). As instruções dizem o que é um bom anúncio e o que será conferido no resultado; não prescrevem layout,
 * técnica nem quantidade de efeitos. O que é extenso (marca, fatos, direitos, trilhas, ferramentas, competências) fica em
 * arquivos do kit, lidos sob demanda — não no prompt. Puro (sem fs): testado em tests/unified-video.test.mjs.
 */

/** Limites por etapa (turnos/tempo/equivalente de tabela). Referência: CMKV 001 (2,15 M de entrada, 72 mil de saída,
 * US$ 3,51 de equivalente, 46 min, 42 turnos do estúdio) e a prova "Gola primeiro" (12/12). A revisão de nível é UMA
 * rodada — evita laço infinito e gasto de tokens; a decisão artística final é da pessoa. */
export const LIMITS = {
  reference: { inputTokens: 2_154_460, outputTokens: 72_171, usd: 3.51, minutes: 46, studioTurns: 42 },
  etapa1: { turns: 50, budgetUsd: 3.5, minutes: 45 },
  retomada: { turns: 14, budgetUsd: 0.8, minutes: 15, rounds: 1 },
  etapa2: { turns: 45, budgetUsd: 3.0, minutes: 40 },
  nivel: { turns: 30, budgetUsd: 2.2, minutes: 30, rounds: 1 },
  fatos: { turns: 10, budgetUsd: 0.5, minutes: 8, rounds: 1 },
  totalUsd: 10,
};

const str = (min = 0) => ({ type: "string", ...(min ? { minLength: min } : {}) });

const path = { type: "object", additionalProperties: false, required: ["name", "hook", "narrative", "centralDevice", "feasibility", "retention", "quality", "technique"],
  properties: { name: str(2), hook: str(4), narrative: str(10), centralDevice: str(), feasibility: str(4), retention: str(4), quality: str(4), technique: str(4) } };

export const SCHEMA_ETAPA1 = { type: "object", additionalProperties: false,
  required: ["exploration", "choice", "concept", "storyboard", "music", "materials", "tools", "preparation", "previewRenders", "selfCritique", "limitations"],
  properties: {
    // EXPLORAÇÃO (12/12/2026): ≥ 3 caminhos realmente diferentes, cada um com gancho, narrativa, recurso central,
    // viabilidade com o material real, retenção, qualidade publicitária e técnica — antes de escolher e de produzir.
    exploration: { type: "array", minItems: 3, maxItems: 5, items: path },
    choice: { type: "object", additionalProperties: false, required: ["chosen", "why", "abandoned"], properties: { chosen: str(2), why: str(10), abandoned: str() } },
    concept: { type: "object", additionalProperties: false, required: ["name", "idea", "hook", "whySells", "visualDevice"],
      properties: { name: str(2), idea: str(10), hook: str(4), whySells: str(10), visualDevice: str(4) } },
    storyboard: { type: "array", minItems: 2, maxItems: 7, items: { type: "object", additionalProperties: false, required: ["scene", "seconds", "visual", "onScreenText", "voice"],
      properties: { scene: { type: "integer" }, seconds: { type: "number" }, visual: str(4), onScreenText: str(), voice: str(2) } } },
    music: { type: "object", additionalProperties: false, required: ["choice", "reason"], properties: { choice: str(1), reason: str() } },
    materials: { type: "array", maxItems: 24, items: { type: "object", additionalProperties: false, required: ["file", "use"], properties: { file: str(1), use: str() } } },
    tools: { type: "array", maxItems: 24, items: str(1) },
    preparation: { type: "array", maxItems: 20, items: str(1) },
    previewRenders: { type: "integer" },
    selfCritique: str(),
    limitations: str(),
  } };

const SFX_KINDS = ["impact", "impact_soft", "whoosh", "whoosh_soft", "pop", "click", "soft_click", "tick", "reveal", "shimmer", "riser"];
export const SCHEMA_ETAPA2 = { type: "object", additionalProperties: false,
  required: ["summary", "renders", "done", "onScreenText", "materialsUsed", "toolsUsed", "sfx", "conceptEvolution", "strengths", "weaknesses", "limitations"],
  properties: {
    summary: str(), renders: { type: "integer" }, done: { type: "boolean" },
    onScreenText: { type: "array", maxItems: 40, items: str(1) },
    materialsUsed: { type: "array", maxItems: 30, items: str(1) },
    toolsUsed: { type: "array", maxItems: 30, items: str(1) },
    // Efeitos sonoros opcionais (mesmo contrato da produção: cena + deslocamento; o worker mixa). [] = nenhum.
    sfx: { type: "array", maxItems: 12, items: { type: "object", additionalProperties: false, required: ["scene", "offset", "kind", "gainDb"],
      properties: { scene: { type: "integer" }, offset: { type: "number" }, kind: { type: "string", enum: SFX_KINDS }, gainDb: { type: "number" } } } },
    conceptEvolution: str(), strengths: str(), weaknesses: str(), limitations: str(),
  } };

/** Revisão de nível: o mesmo JSON da etapa 2 + o que foi decidido diante das referências e dos fatos medidos. */
export const SCHEMA_NIVEL = { ...SCHEMA_ETAPA2,
  required: [...SCHEMA_ETAPA2.required, "level"],
  properties: { ...SCHEMA_ETAPA2.properties,
    level: { type: "object", additionalProperties: false, required: ["decision", "comparison", "changed"],
      properties: { decision: { type: "string", enum: ["manteve", "revisou a composição", "revisou o conceito"] }, comparison: str(10), changed: str() } } } };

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

/** Escrita da LOCUÇÃO (12/12/2026): a "Gola primeiro" soou lida e robótica — frases-fragmento ("Em todas as cores."),
 * lista de adjetivos e slogan repetido. A voz sintética reinicia a entonação a cada ponto final. */
export const VOICE_WRITING = [
  "LOCUÇÃO — escreva para ser FALADA, como alguém conversando com uma pessoa, não como texto de anúncio lido:",
  "- frases completas que fluem (de 6 a 16 palavras), ligadas umas às outras; evite frases-fragmento de 2 a 4 palavras terminadas em ponto;",
  "- nada de lista de adjetivos (\"premium, conforto e qualidade\") nem slogan repetido; diga o motivo concreto;",
  "- fale com a pessoa (você), use o jeito brasileiro de falar (\"pra\", \"tá\") quando combinar com a marca, e uma pergunta ou reação quando couber;",
  "- a pontuação é a respiração da voz: vírgula = pausa curta, ponto = pausa longa; não ponha vírgula onde ninguém pausaria;",
  "- números como são falados (\"sessenta reais\"); a voz não lê o que já está escrito na tela palavra por palavra.",
].join("\n");

/** Etapa 1: conhecer os materiais → explorar caminhos → escolher → storyboard → prévia econômica validada → roteiro da voz. */
export function promptEtapa1({ brand, idea, seconds = [15, 25], summaryPages = 0, limits = LIMITS.etapa1 }) {
  return [
    `Você é diretor de criação, diretor de arte e motion designer sênior de uma agência de publicidade de alto nível. Vai criar, do início ao fim, UM Reels (vertical 1080×1920, 30 fps, ${seconds[0]}–${seconds[1]} s, com locução e trilha) para a marca ${brand}: você explora caminhos, concebe, escreve, desenha, anima em código (React + Remotion), renderiza, assiste e refina, nesta sessão.`,
    `PAUTA: ${idea.title}${idea.message ? ` — ${idea.message}` : ""}${idea.cta ? ` · chamada: ${idea.cta}` : ""}.`,
    "Comece lendo /kit/BRIEFING.md (pauta, marca, FATOS, direitos, trilhas) e /kit/FERRAMENTAS.md (o que está instalado, testado, e como usar — inclusive o preparo de materiais sob pedido).",
    `CONHEÇA O MATERIAL ANTES DE TER A IDEIA: veja ${summaryPages ? `as ${summaryPages} páginas` : "todas as páginas"} da visão do catálogo (/kit/acervo/inventario-resumo-*.jpg), as cores do que interessar (/kit/acervo/inventario-cores-*.jpg; id, cor e resolução real) e o que mais estiver em /kit/acervo (site, gravação, referências). Abra em resolução real só o que for considerar. Antes de planejar close ou ampliação, confira se a resolução aguenta. Se um detalhe que você queria não existe em foto real, adapte a ideia ao que existe.`,
    "EXPLORE ANTES DE PRODUZIR: a partir do material real, pense em pelo menos 3 caminhos criativos REALMENTE diferentes (não variações do mesmo). Para cada um: gancho comercial, conceito/narrativa, recurso visual ou mecânica central (quando fizer sentido), viabilidade com os materiais que existem (ou que o preparo consegue criar), potencial de retenção, qualidade publicitária e como executar. Escolha o mais forte e diga por quê. Não é para roteirizar nem renderizar os três: é uma exploração objetiva para escolher bem.",
    "Se, ao construir a prévia, o caminho escolhido se mostrar fraco, abandone-o e vá para outro (registre em choice.abandoned). Não force mecânica, jogo, efeito ou gravação de site só porque existem: o recurso certo é o que serve à ideia.",
    "O QUE FAZ UM ANÚNCIO DE AGÊNCIA:",
    "- gancho visual que prende nos primeiros 1–2 s;",
    "- uma ideia clara, com motivo para a pessoa querer o produto;",
    "- composição pensada para a tela vertical inteira;",
    "- hierarquia que se lê de relance;",
    "- ritmo com variação (respiro e aceleração);",
    "- imagem, movimento, texto, música e voz contando a mesma coisa;",
    "- produto real como herói, integrado à cena (nada de elemento \"colado\" sobre placa ou recorte de fundo branco);",
    "- identidade da marca consistente;",
    "- chamada clara no fim.",
    "Simplicidade é escolha válida quando o RESULTADO tem primor — ela é julgada no filme, não pela palavra. Foto parada com câmera lenta e legenda não é simplicidade, é execução pobre.",
    "REPERTÓRIO (tudo disponível; use só o que servir à ideia):",
    "- recorte da pessoa ou da peça (pedido ao preparo) para camadas, profundidade 2.5D, troca de fundo, cenário e plano 3D;",
    "- transições contextualizadas, motion blur, tipografia cinética;",
    "- formas e trajetórias vetoriais, texturas e ruído;",
    "- gravação real do site (a que está no acervo ou uma nova, com ações reais, pedida ao preparo);",
    "- vários produtos, cores e composições do catálogo; logo em versão clara/escura.",
    "Nenhuma técnica é obrigatória e não há quantidade mínima de cortes, fotos ou efeitos.",
    "FIDELIDADE E FATOS (conferidos no resultado): a peça mostrada é a vendida, com estampa, cores e proporções da foto oficial. Números e afirmações comerciais saem só dos FATOS do briefing. Nada de processo, característica ou demonstração que não exista.",
    "TÉCNICO (conferido no fim; considere desde o começo sem deixar que defina o layout): textos fora das zonas da interface do Instagram, fonte ≥ 36 px, texto inteiro no quadro e sem sobreposição, marca e chamada legíveis no fecho, sem <Audio> na composição.",
    VOICE_WRITING,
    "ESTA ETAPA (1 de 2):",
    "1. Conheça o acervo e explore os caminhos.",
    "2. Escolha, decida a ideia e o storyboard. Peça ao preparo o que a ideia precisar (recorte, gravação) — ele roda fora da sua sessão.",
    "3. Construa uma PRÉVIA ECONÔMICA de verdade (animatic em código: composição e movimento reais, tempos estimados, ainda sem a voz).",
    "4. Assista à prévia INTEIRA com `node /kit/ferramentas/movimento.mjs` (sequência densa de todos os trechos + fatos medidos) e, para composição e tipografia em alta, `node /kit/render.mjs preview <quadros>`.",
    "5. Ajuste até a ideia funcionar visualmente. Se descobrir uma solução melhor, evolua a ideia (mantendo o objetivo comercial, os fatos e a intenção da pauta) e diga o que mudou.",
    "Só entregue depois de ter renderizado e assistido à prévia. No fim, entregue o roteiro da LOCUÇÃO por cena e a duração planejada de cada cena. A voz será gravada com esse texto e você continua NESTA sessão para finalizar sobre a voz real.",
    `RITMO DE TRABALHO: cada passo reenvia a sessão inteira, então olhe só o necessário, escreva em poucas reescritas e não renderize sem ter mudado algo. Se duas rodadas seguidas não melhorarem a prévia, pare e registre o que falta em "limitations". Teto desta etapa: ${limits.turns} turnos.`,
    "Devolva o JSON pedido:",
    "- exploration (≥ 3 caminhos: nome, gancho, narrativa, recurso central, viabilidade, retenção, qualidade, técnica);",
    "- choice (escolhido, por quê, o que foi abandonado e por quê — \"\" se nada);",
    "- concept (nome, ideia, gancho, por que vende, recurso visual central);",
    "- storyboard (cena, segundos, visual, texto da tela, voz);",
    "- music (id da trilha ou \"nenhuma\", e o motivo);",
    "- materials (arquivos usados e para quê);",
    "- tools (ferramentas e pacotes usados);",
    "- preparation (o que pediu ao preparo e o resultado; [] se nada);",
    "- previewRenders;",
    "- selfCritique (o que ainda está fraco, com honestidade);",
    "- limitations (o que faltou de material ou de ferramenta).",
  ].join("\n");
}

/** Entregou a etapa 1 sem ter renderizado a prévia (Gola: StructuredOutput com 0 renders). Uma volta curta. */
export function promptRetomada({ limits = LIMITS.retomada } = {}) {
  return [
    "Você entregou a etapa 1 sem renderizar e assistir à prévia. Antes de a voz ser gravada, a ideia precisa estar provada em imagem:",
    "- renderize a prévia e assista com `node /kit/ferramentas/movimento.mjs`;",
    "- ajuste o que não funcionar (ou troque de caminho, se for o caso).",
    `Teto: ${limits.turns} turnos. Devolva o mesmo JSON da etapa 1, completo e atualizado.`,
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
    "- se quiser, peça efeitos sonoros em `sfx` (cena = número da cena do storyboard, começando em 1; offset = segundos dentro da cena; poucos e com motivo: uma virada, um clique, uma revelação; [] = nenhum);",
    "- assista ao filme inteiro com `node /kit/ferramentas/movimento.mjs` (ritmo, trechos parados, visuais repetidos, legibilidade, zonas da interface);",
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
    "- sfx;",
    "- conceptEvolution (\"\" se manteve a ideia da etapa 1);",
    "- strengths e weaknesses (avaliação crítica honesta; quem decide se está publicável é a pessoa, não você);",
    "- limitations.",
  ].join("\n");
}

/**
 * REVISÃO DE NÍVEL (uma rodada, mesma sessão): o filme FINAL medido + referências aprovadas (nível, não estilo) +
 * problemas técnicos que impedem a entrega. O agente pode manter, revisar a composição ou revisar o próprio conceito.
 */
export function promptNivel({ problems = [], facts = [], references = [], limits = LIMITS.nivel }) {
  return [
    "REVISÃO DE NÍVEL — o filme final foi renderizado em resolução cheia e medido.",
    ...(problems.length ? ["PROBLEMAS QUE IMPEDEM A ENTREGA (precisam ser resolvidos):", ...problems.map((p) => `- ${p}`)] : ["Nenhum problema técnico impede a entrega."]),
    ...(facts.length ? ["FATOS MEDIDOS NO FILME RENDERIZADO (informação, não nota nem regra):", ...facts.map((f) => `- ${f}`)] : []),
    references.length
      ? `REFERÊNCIAS DE NÍVEL (peças aprovadas; compare o NÍVEL de acabamento, ideia, ritmo e composição — NÃO copie o estilo): ${references.join(" · ")}`
      : "Sem referência aprovada disponível: compare com o padrão de um anúncio de agência.",
    "Assista ao filme inteiro (`node /kit/ferramentas/movimento.mjs`) e julgue com honestidade, como diretor de criação: isto está no nível de um anúncio de agência?",
    "- Se está: resolva só os problemas que impedem a entrega e mantenha.",
    "- Se não está: você pode revisar a composição ou o PRÓPRIO CONCEITO (não só posição, fonte e tempo). Mantenha a voz gravada e os tempos de SCENE_TIMES (a locução não será regravada).",
    `Esta é a única rodada de revisão: teto ${limits.turns} turnos. Antes de terminar, o filme precisa renderizar sem erro e você precisa ter assistido ao resultado.`,
    "Devolva o mesmo JSON da etapa 2 (com onScreenText e sfx atualizados) e level (decisão, comparação com as referências e o que mudou).",
  ].join("\n");
}

/**
 * FATOS DO FILME RENDERIZADO (12/12/2026) — medidos no vídeo (movimento.mjs), independentes de componente, biblioteca ou
 * template (os indicadores antigos liam o código e não viam nada fora de <Shot>). São INFORMAÇÃO para o agente e para a
 * pessoa — nenhuma vira regra artística nem reprovação. Puro (testado).
 */
export function renderedFacts(m) {
  if (!m || m.ok === false || !Number.isFinite(m.segundos)) return { measured: false, lines: [], summary: null };
  const secs = m.segundos;
  const pct = (x) => `${Math.round(x * 100)}%`;
  const per = Array.isArray(m.porSegundo) ? m.porSegundo : [];
  const still = (m.trechosParados ?? []).reduce((a, t) => a + (Number(t.segundos) || 0), 0);
  const change = per.map((p) => Number(p.mudancaContra1sAntes) || 0);
  const mean = change.length ? change.reduce((a, b) => a + b, 0) / change.length : 0;
  const sd = change.length ? Math.sqrt(change.reduce((a, b) => a + (b - mean) ** 2, 0) / change.length) : 0;
  const flat = Number(m.areaLisaMedia) || 0;
  const flatMax = per.reduce((a, p) => Math.max(a, Number(p.areaLisa) || 0), 0);
  const visuals = m.visuais?.distintos ?? null, returns = m.visuais?.voltasAoMesmoVisual?.length ?? 0;
  const cuts = (m.cortes ?? []).length;
  const t = m.texto ?? {};
  const lines = [
    `duração ${secs.toFixed(1)} s; ${cuts} corte(s) (${(cuts / Math.max(1, secs) * 10).toFixed(1)} a cada 10 s)`,
    `imagem parada: ${still.toFixed(1)} s (${pct(still / Math.max(0.1, secs))} do filme) em ${(m.trechosParados ?? []).length} trecho(s) de 1,2 s ou mais${(m.trechosParados ?? []).length ? ` — ${(m.trechosParados ?? []).slice(0, 4).map((x) => `${x.em}s (${x.segundos}s)`).join(", ")}` : ""}`,
    `ocupação da tela: fundo chapado em ${pct(flat)} da área na média (pico ${pct(flatMax)} num segundo)`,
    visuals !== null ? `visuais distintos: ${visuals} em ${per.length || Math.round(secs)} s${returns ? `; ${returns} volta(s) a um visual já mostrado` : ""}` : "",
    change.length ? `ritmo: mudança visual por segundo ${mean.toFixed(1)} em média, variação ${(mean > 0 ? sd / mean : 0).toFixed(2)} (perto de 0 = ritmo monótono)` : "",
    t.medido ? `legibilidade: menor fonte ${t.menorFonte?.px ?? "?"} px; ${t.naZonaDaInterface?.length ?? 0} texto(s) na zona da interface; ${t.cortadoNoQuadro?.length ?? 0} cortado(s); ${t.sobreposicoes?.length ?? 0} sobreposição(ões)` : "legibilidade: não medida",
  ].filter(Boolean);
  return { measured: true, lines, summary: { seconds: secs, cuts, stillSeconds: +still.toFixed(2), stillShare: +(still / Math.max(0.1, secs)).toFixed(3), flatMean: flat, flatPeak: flatMax, visuals, returns, changeMean: +mean.toFixed(2), changeVariation: +(mean > 0 ? sd / mean : 0).toFixed(2), minFont: t.menorFonte?.px ?? null } };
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

/** CONSUMO REAL da sessão: o histórico do CLI (uma linha por resposta da API, deduplicada pelo id da mensagem). O resumo
 * final do CLI (`usage`, `num_turns`) cobre só a última volta e o `total_cost_usd` ACUMULA numa sessão retomada — por
 * isso cada etapa registra a DIFERENÇA do histórico e do custo acumulado (medido em 12/12: resumo 4 mil × real 39 mil). */
export function transcriptTotals(text) {
  const seen = new Set();
  const t = { calls: 0, newInput: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
  for (const line of String(text).split("\n")) {
    let l; try { l = JSON.parse(line); } catch { continue; }
    const u = l?.type === "assistant" ? l.message?.usage : undefined;
    if (!u || seen.has(l.message.id)) continue;
    seen.add(l.message.id);
    t.calls += 1; t.newInput += u.input_tokens ?? 0; t.cacheWrite += u.cache_creation_input_tokens ?? 0; t.cacheRead += u.cache_read_input_tokens ?? 0; t.output += u.output_tokens ?? 0;
  }
  return t;
}

/** FATOS exatamente como o agente os recebeu (seção "## FATOS" do BRIEFING.md entregue). Puro. */
export function factsFromBriefing(md) {
  const lines = String(md).split("\n");
  const at = lines.findIndex((l) => l.startsWith("## FATOS"));
  if (at < 0) return [];
  const out = [];
  for (const l of lines.slice(at + 1)) { if (l.startsWith("## ") || l.startsWith("Fora desta peça")) break; if (l.startsWith("- ")) out.push(l.slice(2).trim()); }
  return out;
}
