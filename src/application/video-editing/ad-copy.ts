/**
 * ESTRATÉGIA E COPY — etapa própria ANTES da direção do vídeo (Reestruturação F2, 29/11/2026).
 *
 * Causa medida na auditoria: a mesma resposta do diretor escrevia conceito, cenas, locução e textos de uma vez, e o
 * texto da tela era "palavra-chave da fala" — resultado: 3 textos fracos em 20 s. Aqui um redator sênior decide
 * público, dor, benefício PROVADO pelo material, diferencial, gancho e progressão, e escreve QUATRO coisas separadas:
 * locução (voz), texto publicitário da tela, o que a imagem precisa demonstrar e a chamada. Legendas saem da voz.
 *
 * A validação aponta só defeitos objetivos (número sem fonte, clichê, repetição, caixa alta, frase solta, ênfase não
 * dita); o gosto é do redator. Nada aqui inventa fato: só o que está na pauta, no Perfil da Marca ou no material.
 */

export type CopyMaterial = { id: string; kind: string; label: string; /** O que este material mostra de verdade (elementos medidos, peça, cor). */ shows: string[]; /** Elementos MEDIDOS no material (nomes) — a prova de cada trecho cita estes nomes. */ elements?: string[] };
export type CopyContext = {
  brand: string;
  idea: { title: string; keyMessage?: string; cta?: string; visualDirection?: string; caption?: string };
  /** Fatos da marca (Perfil da Marca, site oficial). Só eles e a pauta sustentam afirmações. */
  facts: string[];
  tone?: string;
  audience?: string;
  site?: string;
  materials: CopyMaterial[];
  /** Aprendizados do cliente (reprovações anteriores) — evitar repetir. */
  lessons?: string[];
  targetSeconds: number;
  narration: boolean;
  /** Abordagem pedida (pauta ou prova): orienta a construção, não o fato. */
  approach?: string;
};

export const BEAT_ROLES = ["hook", "tension", "turn", "proof", "benefit", "offer", "cta"] as const;
export type BeatRole = (typeof BEAT_ROLES)[number];
export type CopyBeat = {
  id: string;
  role: BeatRole;
  /** Locução deste trecho (frases completas, como gente fala). Vazio quando o vídeo não tem narração. */
  voice: string;
  /** Texto publicitário da tela: título curto e, se precisar, um apoio. NÃO é transcrição da fala. */
  screen: { headline: string; support: string | null; emphasis: string[] };
  /** O que a imagem precisa provar neste trecho (informação demonstrada). */
  shows: string;
  /** Material que prova (id) — null quando o trecho é tipográfico/gráfico. */
  material: string | null;
  /** Elementos medidos do material que comprovam o trecho (nomes da lista do material). */
  evidence?: string[];
};
export type AdCopy = {
  audience: string;
  problem: string;
  benefit: string;
  proof: string;
  differentiator: string;
  hooks: { text: string; angle: string }[];
  chosenHook: number;
  beats: CopyBeat[];
  cta: { voice: string; screen: string };
  factsUsed: { claim: string; source: string }[];
  /** Promessa da pauta que o material NÃO comprova (bloqueia a geração antes da direção); null = comprovada. */
  unprovable?: string | null;
};

const str = { type: "string" } as const;
const nullableStr = { type: ["string", "null"] } as const;
export function adCopySchema(materialIds: readonly string[]) {
  return {
    type: "object", additionalProperties: false,
    required: ["audience", "problem", "benefit", "proof", "differentiator", "hooks", "chosenHook", "beats", "cta", "factsUsed", "unprovable"],
    properties: {
      audience: str, problem: str, benefit: str, proof: str, differentiator: str,
      hooks: { type: "array", minItems: 3, maxItems: 3, items: { type: "object", additionalProperties: false, required: ["text", "angle"], properties: { text: str, angle: str } } },
      chosenHook: { type: "integer", minimum: 0, maximum: 2 },
      beats: {
        type: "array", minItems: 4, maxItems: 7,
        items: {
          type: "object", additionalProperties: false, required: ["id", "role", "voice", "screen", "shows", "material", "evidence"],
          properties: {
            id: str, role: { type: "string", enum: [...BEAT_ROLES] }, voice: str, shows: str,
            material: { type: ["string", "null"], enum: [...materialIds, null] }, evidence: { type: "array", maxItems: 4, items: str },
            screen: { type: "object", additionalProperties: false, required: ["headline", "support", "emphasis"], properties: { headline: str, support: nullableStr, emphasis: { type: "array", maxItems: 3, items: str } } },
          },
        },
      },
      cta: { type: "object", additionalProperties: false, required: ["voice", "screen"], properties: { voice: str, screen: str } },
      unprovable: nullableStr,
      factsUsed: { type: "array", maxItems: 12, items: { type: "object", additionalProperties: false, required: ["claim", "source"], properties: { claim: str, source: str } } },
    },
  };
}

export function adCopyPrompt(ctx: CopyContext, correction?: string): string {
  const words = Math.round(ctx.targetSeconds * 2.4);
  return [
    `Você é redator(a) publicitário(a) sênior escrevendo um anúncio em vídeo vertical (Reels/TikTok, ~${ctx.targetSeconds} s) para ${ctx.brand}. Outra etapa fará a direção de arte; você entrega a ESTRATÉGIA e as PALAVRAS. Responda só o JSON.`,
    ``,
    `PAUTA`,
    `Título: ${ctx.idea.title}`,
    ctx.idea.keyMessage && `Mensagem: ${ctx.idea.keyMessage}`,
    ctx.idea.cta && `Chamada pedida: ${ctx.idea.cta}`,
    ctx.idea.caption && `Contexto do post: ${ctx.idea.caption.slice(0, 500)}`,
    ctx.approach && `Abordagem do vídeo: ${ctx.approach}`,
    ``,
    `FATOS QUE VOCÊ PODE AFIRMAR (e nenhum outro):`,
    ...ctx.facts.map((fact) => `- ${fact}`),
    ctx.site && `- Site: ${ctx.site}`,
    ctx.tone && `Tom da marca: ${ctx.tone}`,
    ctx.audience && `Público informado pela marca: ${ctx.audience}`,
    ``,
    `MATERIAL REAL DISPONÍVEL (é o que a imagem consegue PROVAR):`,
    ...ctx.materials.map((m) => `- ${m.id} (${m.kind}) ${m.label}${m.shows.length ? ` — mostra: ${m.shows.join(", ")}` : ""}${m.elements?.length ? ` — elementos medidos: ${m.elements.join(", ")}` : ""}`),
    ctx.lessons?.length ? `\nO cliente já reprovou (não repita):\n${ctx.lessons.map((l) => `- ${l}`).join("\n")}` : undefined,
    ``,
    `COMO PENSAR`,
    `1. Quem é o público e qual a dor concreta no dia dele (uma cena reconhecível, não um conceito).`,
    `2. Qual benefício o MATERIAL prova na tela (proof = o que o espectador vai ver acontecer). Benefício que o material não mostra não é prometido.`,
    `3. O diferencial frente ao jeito que a pessoa faz hoje.`,
    `4. Três ganchos de ângulos diferentes (ex.: cena da dor, pergunta que incomoda, contraste antes/depois, dado da pauta, provocação). Escolha o mais forte para os 2 primeiros segundos.`,
    `5. Progressão em ${"4–7"} trechos (beats): gancho → tensão/virada → prova na tela → benefício → chamada. Cada beat avança a história; nenhum repete o anterior com outras palavras.`,
    ``,
    `COMO ESCREVER`,
    ctx.narration
      ? `- voice (locução): ~${words} palavras no total, frases completas e encadeadas como uma pessoa fala com outra ("você", conectivos naturais: "e", "aí", "é só"). Ritmo variado: uma frase curta de impacto, uma de explicação. Nada de lista de palavras, nada de frase telegráfica, nada de leitura de anúncio. Números e símbolos por extenso como se falam. Nunca leia endereço de site letra por letra.`
      : `- Sem narração: voice = "" em todos os beats; o texto da tela carrega a história sozinho.`,
    `- screen.headline (texto publicitário da tela): até 6 palavras, forte, específico, em caixa normal (a direção de arte decide caixa alta). Não é a transcrição da fala: é a ideia daquele trecho em forma de título. screen.support: apoio opcional de até 9 palavras (ou null). emphasis: 1–2 palavras do headline que merecem destaque e que a voz DIZ naquele beat.`,
    `- shows: o que a imagem precisa demonstrar naquele beat (ação, elemento, comparação), para a direção saber o que filmar/animar. material: o id que prova (ou null se o beat é tipográfico).`,
    `- cta: a chamada falada (voice) e a escrita (screen), ligadas ao benefício demonstrado.`,
    `- PROIBIDO: clichês ("descubra", "não perca", "venha conferir", "o melhor para você", "solução completa", "experiência única", "incrível", "revolucionário"), frases genéricas que serviriam a qualquer marca, palavras repetidas entre títulos, preço/percentual/prazo/funcionalidade que não esteja nos fatos ou na pauta, comparar produtos diferentes como se fossem o mesmo.`,
    `- factsUsed: cada afirmação factual que você fez e a fonte ("pauta", "marca" ou o id do material).`,
    `- evidence: em cada trecho com material, os ELEMENTOS MEDIDOS que provam o que o trecho diz (nomes exatos da lista). Se a promessa central da pauta exige algo que o material não mostra (ex.: "várias lojas" e só uma loja aparece), escreva a promessa que o material comprova dentro dos fatos; se nenhuma promessa da pauta for comprovável, preencha unprovable explicando o que falta no material (a geração para antes de gastar com a direção). Senão, unprovable = null.`,
    correction ? `\nCORREÇÃO OBRIGATÓRIA (a versão anterior tinha estes defeitos): ${correction}` : undefined,
  ].filter((line): line is string => typeof line === "string").join("\n");
}

const STOP = new Set("a o as os um uma uns umas de do da dos das no na nos nas em e é ou que se por para pra com sem seu sua seus suas você voce mais menos já ja só so não nao num numa ao à aos às isso esse essa este esta tá ta lá la aí ai como quando onde".split(" "));
const CLICHES = [/\bdescubra\b/i, /\bn[ãa]o perca\b/i, /\bvenha conferir\b/i, /\bo melhor para voc[êe]\b/i, /\bsolu[çc][ãa]o completa\b/i, /\bexperi[êe]ncia [úu]nica\b/i, /\bincr[íi]vel\b/i, /\brevolucion/i, /\bconhe[çc]a j[áa]\b/i, /\btudo (o )?que voc[êe] precisa\b/i, /\bclique no link\b/i];
const norm = (w: string) => w.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9%]/g, "");
const wordsOf = (t: string) => t.split(/\s+/).filter(Boolean);
/** Números (inclui por extenso comuns de preço/percentual) presentes num texto. */
function figures(text: string): string[] {
  return [...text.matchAll(/R\$\s*\d[\d.,]*|\d+[.,]?\d*\s*%|\b\d[\d.,]*\b/g)].map((m) => m[0].replace(/\s+/g, ""));
}

/** Defeitos objetivos do copy (vazio = pode seguir para a direção). */
export function adCopyIssues(copy: AdCopy, ctx: CopyContext): string[] {
  const issues: string[] = [];
  const sources = [ctx.idea.title, ctx.idea.keyMessage, ctx.idea.cta, ctx.idea.caption, ...ctx.facts, ...ctx.materials.flatMap((m) => [m.label, ...m.shows])].filter(Boolean).join(" ");
  const known = new Set(figures(sources));
  const allScreen = [...copy.beats.flatMap((b) => [b.screen.headline, b.screen.support ?? ""]), copy.cta.screen];
  const allVoice = [...copy.beats.map((b) => b.voice), copy.cta.voice].join(" ");
  for (const fig of figures([...allScreen, allVoice].join(" "))) if (!known.has(fig)) issues.push(`número "${fig}" não está na pauta nem nos fatos da marca`);
  for (const text of [...allScreen, allVoice]) for (const c of CLICHES) if (c.test(text)) { issues.push(`clichê em "${text.slice(0, 60)}"`); break; }
  const materialIds = new Set(ctx.materials.map((m) => m.id));
  if (!copy.beats.some((b) => b.material && materialIds.has(b.material))) issues.push("nenhum trecho usa o material real como prova");
  // Material que a pauta forneceu e nenhum trecho mostra (ex.: a opção B de um quiz): o redator precisa justificar com o uso.
  const used = new Set(copy.beats.map((b) => b.material).filter(Boolean));
  for (const m of ctx.materials) if (!used.has(m.id) && ctx.materials.length <= 6) issues.push(`material ${m.id} (${m.label.slice(0, 60)}) não aparece em nenhum trecho`);
  // Repetição entre os títulos da tela (palavras de conteúdo, sem a marca).
  const brandWords = new Set(wordsOf(ctx.brand).map(norm));
  const counts = new Map<string, number>();
  for (const text of allScreen) for (const w of new Set(wordsOf(text).map(norm))) if (w.length >= 4 && !STOP.has(w) && !brandWords.has(w)) counts.set(w, (counts.get(w) ?? 0) + 1);
  for (const [w, n] of counts) if (n > 2) issues.push(`"${w}" se repete em ${n} textos da tela`);
  const heads = copy.beats.map((b) => norm(b.screen.headline));
  if (new Set(heads).size < heads.length) issues.push("dois trechos com o mesmo título");
  for (const [i, b] of copy.beats.entries()) {
    const n = i + 1;
    const head = wordsOf(b.screen.headline);
    if (!head.length) issues.push(`trecho ${n}: sem título na tela`);
    if (head.length > 7) issues.push(`trecho ${n}: título com ${head.length} palavras (máx. 6)`);
    if (b.screen.support && wordsOf(b.screen.support).length > 10) issues.push(`trecho ${n}: apoio longo demais`);
    const letters = b.screen.headline.replace(/[^A-Za-zÀ-ÿ]/g, "");
    if (letters.length >= 6 && letters === letters.toUpperCase()) issues.push(`trecho ${n}: título em caixa alta (escreva em caixa normal; a direção decide)`);
    if (ctx.narration) {
      const v = wordsOf(b.voice);
      if (v.length && v.length < 3) issues.push(`trecho ${n}: fala solta ("${b.voice}")`);
      if (v.length > 30) issues.push(`trecho ${n}: fala longa demais (${v.length} palavras)`);
      const spoken = new Set(v.map(norm));
      for (const e of b.screen.emphasis) if (!wordsOf(e).map(norm).every((w) => spoken.has(w))) issues.push(`trecho ${n}: ênfase "${e}" não é dita nesse trecho`);
    }
    if (b.material && !materialIds.has(b.material)) issues.push(`trecho ${n}: material ${b.material} não existe`);
  }
  if (ctx.narration) {
    const total = wordsOf(allVoice).length;
    const target = ctx.targetSeconds * 2.4;
    if (total < target * 0.6 || total > target * 1.45) issues.push(`locução com ${total} palavras (alvo ~${Math.round(target)} para ${ctx.targetSeconds} s)`);
    // Fragmentação: muitas frases muito curtas = texto telegráfico.
    const sentences = allVoice.split(/[.!?…]+/).map((s) => wordsOf(s).length).filter(Boolean);
    if (sentences.length >= 4 && sentences.filter((s) => s <= 3).length > sentences.length / 2) issues.push("locução fragmentada (frases de 1–3 palavras em sequência)");
  }
  if (copy.chosenHook < 0 || copy.chosenHook >= copy.hooks.length) issues.push("gancho escolhido inválido");
  if (copy.beats.at(-1)?.role !== "cta") issues.push("o último trecho precisa ser a chamada (role cta)");
  // Prova verificável: trecho de prova com material cita elementos MEDIDOS desse material.
  const elementsOf = new Map(ctx.materials.map((m) => [m.id, new Set(m.elements ?? [])]));
  for (const [i, b] of copy.beats.entries()) {
    if (!b.material || !["proof", "benefit", "turn"].includes(b.role)) continue;
    const known = elementsOf.get(b.material);
    if (!known?.size) continue;
    const cited = (b.evidence ?? []).filter((e) => known.has(e));
    if (!cited.length) issues.push(`trecho ${i + 1}: a prova não cita nenhum elemento medido de ${b.material} (${[...known].slice(0, 6).join(", ")}…)`);
  }
  return [...new Set(issues)];
}
