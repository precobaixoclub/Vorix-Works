/**
 * FLUXO PROGRAMÁTICO (caminho prioritário, consolidado em 30/11/2026): a IA orquestradora ESCREVE a composição Remotion.
 *   1) storyboard + estratégia/copy (quadros-chave estáticos com os materiais reais)
 *   2) crítica da prancha renderizada + correção (mesma chamada)
 *   3) animação do storyboard aprovado (com os tempos reais da locução, quando houver)
 * ≤ 3 chamadas criativas. Kit e catálogo vão RESUMIDOS no prompt (sem exploração de pastas: era o maior consumo).
 */

export type ProgrammaticMaterial = { file: string; kind: "image" | "screen_recording" | "logo" | "product_cutout" | "ui_element" | "photo"; width: number; height: number; label: string; evidence?: string };
export type ProgrammaticBrief = {
  brand: { name: string; tone: string; palette: Record<string, string>; site?: string };
  idea: { title: string; message: string; cta: string; audience?: string; approach?: string };
  facts: string[];
  materials: ProgrammaticMaterial[];
  seconds: number;
  narration: boolean;
  segment?: string;
  /** Lições da marca (reprovações anteriores) — curtas. */
  lessons?: string[];
};

export const PROGRAMMATIC_BUDGET = { creativeCalls: 3, compileFixes: 1, inputTokens: 250_000 } as const;

/** Guia COMPACTO do kit (substitui ler pastas de demos/Skills: mesmo conhecimento, fração dos tokens). */
export const KIT_GUIDE = `KIT (o único código permitido):
- Imports: "react", "remotion" e "../lib/..." (em parts/: "../../lib/..."). Materiais SÓ por staticFile("<arquivo>") — <Img/> para imagens, <OffthreadVideo startFrom={s*30} muted/> para gravações.
- ../lib/vorix/materials: MATERIALS (arquivos reais, tamanhos) e BRAND (cores, nome, site). Fontes carregadas: "Inter", "Archivo", "Bricolage Grotesque", "Space Grotesk", "Manrope", "Sora", "DM Sans", "Fraunces", "Playfair Display" (peso 100–900).
- ../lib/shotcraft/Motion: E (curvas: E.expoOut, E.inOutCubic…), seg(t,t0,t1,ease), lerp. ../lib/shotcraft/Polish: springAt(frame,start,{damping,stiffness}), stagger(i,n,span), type(size,weight), glow(cor,força), Sheen, Dust, GridFloor, TextReveal. Use-os ou escreva com interpolate/spring/Sequence do Remotion.
- Componentes Onda (../lib/onda/registry/components/<nome>/<Nome>): device-frame, browser-frame, word-stagger, blur-reveal, mask-reveal, highlight, callout, logo-sting, ken-burns, spotlight. Uso: <X {...xSchema.parse({kind:"<nome>", ...props})}/>. ATENÇÃO (catálogo visual): com os padrões eles ficam pequenos/no canto no vertical — só use passando posição/tamanho; na dúvida, componha você mesmo.
- Padrões úteis: cartão real ampliado = <div style={{position:"absolute",left,top,width:≈990,borderRadius:28,overflow:"hidden",boxShadow:"0 40px 90px rgba(0,0,0,.55)"}}><Img src={staticFile("x.png")} style={{width:"100%",display:"block"}}/></div>; desenho de gráfico = clipPath inset(0 X% 0 0) animado + linha de leitura; profundidade = camadas com escala/translate diferentes + sombra; produto recortado = <Img> com drop-shadow e luz radial da marca atrás.`;

/**
 * Regras de qualidade (princípios GERAIS para qualquer cliente — nada específico de uma marca). Vêm das avaliações
 * humanas das provas (6–7,5/10) e do que o sistema MEDE nos quadros reais (ritmo, fecho, progressão, área segura, fonte).
 */
export const QUALITY_RULES = `QUALIDADE (anúncio pago profissional, vertical 1080×1920):
- GANCHO (0–1,5 s): o resultado concreto para o público, já com o material real em cena (produto, tela, dado) e movimento; nunca abrir com logo ou frase genérica.
- Quadro ocupado com intenção: elemento dominante ocupa 50–80% da tela; nada de "título no topo + cartão no meio + metade de baixo vazia". Varie escala e enquadramento entre cenas.
- DADOS/PROVA: o número relevante é o protagonista — amplie a REGIÃO do material real onde ele está (câmera vai até ele), destaque só o que prova a mensagem; série/histórico se DESENHA progressivamente com linha de leitura e rótulo no ponto-chave; o cartão nunca fica pequeno.
- PRODUTO: apresente por movimento com propósito — câmera do todo para o DETALHE (estampa, textura, acabamento), paralaxe entre variações, giro de vitrine; ao menos um close de detalhe por produto quando a resolução permitir. Não mostre código interno, SKU ou número de modelo na tela nem na locução, a menos que a ideia seja sobre isso.
- SOFTWARE: mostre o sistema FUNCIONANDO — elementos reais da interface isolados em alta resolução como protagonistas (≥ 60% da largura), câmera que percorre a interface até a área da ação, destaque/toque indicando o que acontece, e a maior variedade de funcionalidades reais que os materiais permitirem. No máximo 1 cartão só de texto no vídeo (fora o fecho); o título se integra à interface, não vira cartão separado.
- CONTINUIDADE: o próximo elemento já está entrando antes do anterior sair (sobreposição de 6–10 quadros), POR MOVIMENTO — empurrar/deslizar, máscara que revela, zoom que atravessa, elemento que viaja e vira o próximo. NUNCA dissolver uma tela inteira sobre outra por mais de 6 quadros. NUNCA um quadro vazio/escuro entre cenas (o sistema mede o brilho). Cena escura só se for intenção declarada.
- RITMO (medido nos quadros reais): pausa para leitura é bem-vinda quando o texto pede (≈0,8 s + 1 s a cada 3 palavras visíveis); tela parada além disso, mais de 5 s sem informação nova e fecho com sobra são reprovados. A progressão vem de REVELAR a próxima informação quando ela é dita — movimento decorativo (pulsar, balançar, brilho em loop) não conta e deve ser evitado.
- Movimento DENTRO da cena com motivo: câmera que se aproxima do ponto citado, paralaxe entre camadas, elementos que reagem (destaque, contagem, desenho). Números reais podem crescer até o valor real.
- Tempo: cada animação termina em pose firme; nada "morre" cedo deixando a cena sem a informação seguinte.
- FECHO: CTA + marca entram junto da última frase; o vídeo termina ≤ 2 s depois da última palavra.
- ÁREA SEGURA (medida): nenhum texto nos 10% de cima, nos 18% de baixo, a menos de 5% das laterais nem na coluna de botões à direita (45–85% da altura). Fonte mínima 36 px; títulos ≥ 90 px.
- Texto: títulos ≤ 6 palavras, hierarquia clara, palavra-chave na cor de destaque; benefício concreto e comprovado pelo material; nada de clichê; CTA com verbo + destino.
- Fidelidade: materiais reais sem distorção nem recorte de informação; NUNCA inventar preço, desconto, dado, funcionalidade ou característica (o sistema confere os números da copy contra os FATOS); não destacar valores em R$.`;

/**
 * Números da copy conferidos contra os FATOS (medido, sem IA): número que não está nos fatos = possível dado inventado;
 * sequência longa de dígitos = provável código interno/SKU (não deve aparecer, salvo se a ideia for sobre ele).
 */
export function copyNumbersCheck(copy: { hook?: string; cta?: string; scenes: readonly { headline: string; voice: string }[] }, facts: readonly string[]): { unknown: string[]; codes: string[] } {
  const norm = (t: string) => t.replace(/\s+/g, "").replace(/,/g, ".").toLowerCase();
  const factText = norm(facts.join(" "));
  const text = [copy.hook ?? "", copy.cta ?? "", ...copy.scenes.flatMap((x) => [x.headline, x.voice])].join(" ");
  const nums = [...new Set([...text.matchAll(/\d+(?:[.,]\d+)*%?/g)].map((m) => m[0]))];
  const unknown = nums.filter((n) => !factText.includes(norm(n).replace(/%$/, "")));
  const codes = nums.filter((n) => /^\d{5,}$/.test(n));
  return { unknown, codes };
}

function header(b: ProgrammaticBrief) {
  return [
    `Você é diretor(a) de arte, redator(a) e motion designer sênior de agência e escreve o anúncio como código Remotion (React/TSX). Vertical 1080×1920, 30 fps, ${b.seconds} s, para ${b.brand.name}${b.segment ? ` (${b.segment})` : ""}. Responda só o JSON do schema. Não execute comandos.`,
    `IDEIA: ${b.idea.title}. MENSAGEM: ${b.idea.message}. CHAMADA: ${b.idea.cta}.${b.idea.audience ? ` PÚBLICO: ${b.idea.audience}.` : ""}${b.idea.approach ? ` ABORDAGEM: ${b.idea.approach}.` : ""}`,
    `MARCA: ${b.brand.tone}. Cores: ${Object.entries(b.brand.palette).map(([k, v]) => `${k} ${v}`).join(", ")}.${b.brand.site ? ` Site: ${b.brand.site}.` : ""}`,
    `FATOS (só estes): ${b.facts.join(" | ")}`,
    `MATERIAIS REAIS (public/, miniaturas anexas): ${b.materials.map((m) => `${m.file} [${m.kind} ${m.width}×${m.height}] ${m.label}${m.evidence ? ` — prova: ${m.evidence}` : ""}`).join(" | ")}`,
    b.lessons?.length ? `A MARCA JÁ REPROVOU: ${b.lessons.join(" | ")}` : "",
    `ÁUDIO: ${b.narration ? "COM narração (voz local): escreva a locução de cada cena (frases completas, naturais, como gente fala; total ≈ " + Math.round(b.seconds * 2.3) + " palavras)." : "SEM narração: o texto da tela carrega a mensagem; dê tempo de leitura."} Não use <Audio> (a trilha e a voz são mixadas depois).`,
    KIT_GUIDE,
    QUALITY_RULES,
  ].filter(Boolean).join("\n");
}

export function storyboardPrompt(b: ProgrammaticBrief): string {
  return `${header(b)}

ETAPA 1/3 — ESTRATÉGIA + STORYBOARD (sem animar). Em "copy": público, dor, benefício provado pelo material, gancho e, por cena, título da tela${b.narration ? " e locução" : ""}. Em "files": src/video/Video.tsx exportando \`export const SCENES = <4 a 6>\`, \`export const DURATION_IN_FRAMES = SCENES * 10\` e \`export const Video: React.FC\` com, em <Sequence from={i*10} durationInFrames={10}>, o QUADRO-CHAVE ESTÁTICO final de cada cena (composição, escala, camadas e tipografia definitivas). Em "rationale": por cena, elemento dominante, enquadramento, movimento pretendido dentro da cena e como ela se emenda na próxima.`;
}

export function critiquePrompt(b: ProgrammaticBrief, storyboardCode: string): string {
  return `${header(b)}

ETAPA 2/3 — A imagem anexa é o SEU storyboard renderizado (um quadro-chave por cena). Critique com rigor de agência (gancho nos 1,5 s iniciais, composição, uso do quadro, hierarquia, escala, legibilidade, área segura, variedade, demonstração real do produto/sistema, cartões só de texto, força comercial, fidelidade) e escreva a crítica no começo de "rationale" (prefixo "CRÍTICA:"), com o problema de cada cena. Depois devolva o storyboard CORRIGIDO (todos os arquivos, mesmo contrato) e a copy final.

STORYBOARD ATUAL:
${storyboardCode}`;
}

export function animationPrompt(b: ProgrammaticBrief, approvedCode: string, rationale: string, sceneTimes?: { scene: number; start: number; end: number; voice?: string }[]): string {
  const times = sceneTimes?.length
    ? `TEMPOS REAIS DA LOCUÇÃO (a cena i começa quando a fala dela começa — respeite exatamente): ${sceneTimes.map((t) => `cena ${t.scene + 1}: ${t.start.toFixed(2)}–${t.end.toFixed(2)} s${t.voice ? ` "${t.voice}"` : ""}`).join(" | ")}.`
    : `Distribua as cenas em ${b.seconds} s pelo peso de leitura.`;
  return `${header(b)}

ETAPA 3/3 — ANIME o storyboard aprovado (imagem anexa + código abaixo), mantendo a direção de arte de cada quadro-chave. ${times} Video.tsx com \`export const DURATION_IN_FRAMES = ${Math.round(b.seconds * 30)}\`, \`export const SCENE_TIMES = [{ start: <s>, end: <s> }, …]\` (segundos, uma por cena${sceneTimes?.length ? ", iguais aos tempos acima" : ""}) — TODOS os tempos de cena derivam dele (from = Math.round(start * 30)) — e \`export const Video: React.FC\`. Aplique as regras de CONTINUIDADE e MOVIMENTO DENTRO DA CENA acima. Dentro de cada cena, as informações entram QUANDO são ditas (use os tempos da fala). A ÚLTIMA CENA traz CTA + marca junto da última frase e acaba ≤ 2 s depois dela. Cenas de DADO/PROVA: o cartão real ampliado ocupa ≥ 60% da altura útil (sem metade de baixo vazia), a câmera vai até o número citado e ele reage (destaque, contagem, desenho).

STORYBOARD APROVADO:
${rationale.slice(0, 3000)}
${approvedCode}`;
}

const str = { type: "string" } as const;
export const programmaticSchema = {
  type: "object", additionalProperties: false, required: ["files", "rationale", "copy"],
  properties: {
    files: { type: "array", minItems: 1, maxItems: 8, items: { type: "object", additionalProperties: false, required: ["path", "content"], properties: { path: str, content: str } } },
    rationale: str,
    copy: { type: "object", additionalProperties: false, required: ["audience", "pain", "benefit", "hook", "scenes", "cta"], properties: {
      audience: str, pain: str, benefit: str, hook: str, cta: str,
      scenes: { type: "array", minItems: 1, maxItems: 8, items: { type: "object", additionalProperties: false, required: ["headline", "voice"], properties: { headline: str, voice: str } } },
    } },
  },
} as const;

export type ProgrammaticOutput = { files: { path: string; content: string }[]; rationale: string; copy: { audience: string; pain: string; benefit: string; hook: string; cta: string; scenes: { headline: string; voice: string }[] } };

/**
 * Conhecimento EFETIVAMENTE entregue à IA em cada chamada do fluxo programático (registrado no consumo).
 * As Skills curadas (assets/video-skills: iArt MIT, receitas Shotcraft Apache) NÃO são instaladas neste fluxo — por
 * isso `skillReads` fica vazio: ler pastas era o maior consumo (432 mil tokens/geração). O que entra é o guia compacto
 * do kit (APIs reais do Shotcraft/Onda) + as regras de qualidade (avaliações humanas + o que o QG mede).
 */
export const PROMPT_KNOWLEDGE = {
  skillsInstalled: 0,
  blocks: [
    { id: "kit", source: "assets/video-kit (Shotcraft Apache-2.0 + Onda MIT): imports, utilitários e componentes reais", chars: KIT_GUIDE.length },
    { id: "qualidade", source: "regras gerais da Vorix: avaliações humanas das provas + medições do Quality Gate", chars: QUALITY_RULES.length },
  ],
} as const;

/** Consumo separando o que veio do cache do que foi processado de fato. */
export type CallUsage = { stage: string; ms: number; inputTokens: number; cachedInputTokens: number; outputTokens: number };
export function usageSummary(calls: readonly CallUsage[]) {
  const input = calls.reduce((a, c) => a + c.inputTokens, 0), cached = calls.reduce((a, c) => a + c.cachedInputTokens, 0), output = calls.reduce((a, c) => a + c.outputTokens, 0);
  return { knowledge: PROMPT_KNOWLEDGE, calls: calls.length, inputTokens: input, cachedInputTokens: cached, processedInputTokens: input - cached, outputTokens: output, aiMs: calls.reduce((a, c) => a + c.ms, 0), withinBudget: calls.length <= PROGRAMMATIC_BUDGET.creativeCalls + PROGRAMMATIC_BUDGET.compileFixes && input <= PROGRAMMATIC_BUDGET.inputTokens };
}

/** Tempos das cenas a partir da locução alinhada (palavras do roteiro com tempo), com folga mínima por cena. */
export function sceneTimesFromSpeech(sceneVoices: readonly string[], words: readonly { word: string; start: number; end: number }[], totalSeconds: number, minScene = 1.2): { scene: number; start: number; end: number; voice: string }[] {
  const counts = sceneVoices.map((v) => v.split(/\s+/).filter(Boolean).length);
  let k = 0;
  const starts = counts.map((c) => { const w = words[k]; k += c; return w ? w.start : NaN; });
  const out: { scene: number; start: number; end: number; voice: string }[] = [];
  for (let i = 0; i < sceneVoices.length; i += 1) {
    const prevEnd = out.at(-1)?.end ?? 0;
    const start = i === 0 ? 0 : Math.max(prevEnd, Number.isFinite(starts[i]!) ? starts[i]! - 0.15 : prevEnd);
    out.push({ scene: i, start, end: start + minScene, voice: sceneVoices[i]! });
    if (i > 0) out[i - 1]!.end = Math.max(out[i - 1]!.start + minScene, start);
  }
  if (out.length) out.at(-1)!.end = Math.max(out.at(-1)!.start + minScene, totalSeconds);
  return out.map((t) => ({ ...t, start: +t.start.toFixed(2), end: +t.end.toFixed(2) }));
}

/**
 * Fim REAL da fala: última palavra alinhada (o arquivo de voz tem silêncio no fim — usar a duração do arquivo deixava
 * 3,2 s de sobra no fecho, medido na prova do PBC em 01/12). Sem palavras, cai na duração do arquivo.
 */
export function lastSpoken(n: { seconds: number; words: readonly { end: number }[] }): number {
  return n.words.length ? Math.max(...n.words.map((w) => w.end)) : n.seconds;
}
