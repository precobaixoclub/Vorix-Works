/**
 * ESTÚDIO DE CAMPANHA (antes de qualquer render): entende a marca, propõe caminhos publicitários REALMENTE diferentes,
 * escolhe um e escreve o roteiro em trilhas (mostra / fala / escreve / ouve / sente), com direção vocal limitada ao que o
 * sintetizador obedece. Uma chamada cria; outra, independente, julga contra padrão externo. O que dá para verificar sem
 * IA (clichê, redundância tela×fala, tempo de fala, número inventado, promessa sem material) é verificado aqui, de graça.
 */
export type StudioMaterial = { id: string; what: string; limits?: string };
export type StudioBrief = {
  brand: { name: string; notes?: string; positioning?: string; audience?: string; tone?: string; forbidden?: readonly string[];
    /** Inteligência publicitária (brand-intelligence.ts → intelligenceForPrompt): cada item com CONFIRMADO/HIPÓTESE/NÃO CADASTRADO. */
    intelligence?: string };
  /** Guia de linguagem MEDIDO nos materiais (material-assessment.ts → languageGuide). */
  materialGuide?: string;
  /** UMA linha comercial por campanha (o equilíbrio entre linhas acontece no calendário, não no filme). */
  line?: { name: string; message: string; avoid: string };
  idea: { title: string; message: string; objective?: string; cta?: string };
  facts: readonly string[]; materials: readonly StudioMaterial[]; seconds: { min: number; max: number };
  lessons?: readonly string[]; avoid?: readonly string[];
  /** Referência de linguagem dada pelo cliente: ponto de partida a superar, não texto obrigatório. */
  reference?: string; narration: boolean;
  /** Motor de voz desta campanha (voice-engine.ts): a direção vocal só pede o que ELE obedece. Padrão: Kokoro. */
  voiceEngine?: string;
};
/** Princípios destilados de poucas referências reais (sem copiar obra): o que faz cada uma funcionar. */
export const PRO_PRINCIPLES = [
  "Objeto como retrato (Converse, Made by You): o produto comum vira prova de identidade de quem usa; a marca mostra pessoas pelo objeto, não adjetivos.",
  "Corte que argumenta (Nike, You Can't Stop Us): a montagem É a ideia — duas imagens casadas dizem uma frase que nenhuma diz sozinha.",
  "Economia e contraste de ritmo (Apple, Don't Blink): palavras curtas, uma ideia por golpe; velocidade só impressiona porque há pausas.",
] as const;

import { engineSpec } from "../voice-engine.js";

const s = { type: "string" } as const;
const beat = { type: "object", additionalProperties: false, required: ["seconds", "show", "say", "write", "hear", "feel", "why"], properties: { seconds: { type: "number" }, show: s, say: s, write: s, hear: s, feel: s, why: s } } as const;
const route = {
  type: "object", additionalProperties: false, required: ["name", "insight", "idea", "promise", "language", "hook", "device", "film", "brand_fit", "differentiator", "risk", "materials"],
  properties: { name: s, insight: s, idea: s, promise: s, film: s, language: { type: "string", enum: ["cinematografico", "motion_design", "editorial", "demonstracao", "storytelling", "emocional", "tipografia_cinetica", "hibrido"] }, hook: s, device: s, brand_fit: s, differentiator: s, risk: s, materials: { type: "array", items: s } },
} as const;
export const studioSchema = {
  type: "object", additionalProperties: false, required: ["audience", "tension", "routes", "chosen", "why", "script", "voice", "key_moment", "cta", "missing"],
  properties: {
    audience: s, tension: s, routes: { type: "array", minItems: 3, maxItems: 3, items: route }, chosen: { type: "integer", enum: [0, 1, 2] }, why: s,
    script: { type: "array", minItems: 3, maxItems: 8, items: beat },
    voice: { type: "object", additionalProperties: false, required: ["persona", "intention", "blocks"], properties: { persona: s, intention: s, blocks: { type: "array", minItems: 1, maxItems: 4, items: { type: "object", additionalProperties: false, required: ["text", "speed", "pauseAfter", "stress"], properties: { text: s, speed: { type: "number" }, pauseAfter: { type: "number" }, stress: s } } } } },
    key_moment: s, cta: s, missing: { type: "array", items: s },
  },
} as const;
/** Schema desta campanha: os materiais só podem ser os ids do inventário (nome livre barrava trabalho bom à toa). */
export const studioSchemaFor = (b: StudioBrief) => ({ ...studioSchema, properties: { ...studioSchema.properties, routes: { ...studioSchema.properties.routes, items: { ...route, properties: { ...route.properties, materials: { type: "array", items: { type: "string", enum: b.materials.map((m) => m.id) } } } } } } });
export type StudioBeat = { seconds: number; show: string; say: string; write: string; hear: string; feel: string; why: string };
export type StudioOutput = {
  audience: string; tension: string; routes: { name: string; insight: string; idea: string; promise: string; language: string; hook: string; device: string; film: string; brand_fit: string; differentiator: string; risk: string; materials: string[] }[];
  chosen: number; why: string; script: StudioBeat[]; voice: { persona: string; intention: string; blocks: { text: string; speed: number; pauseAfter: number; stress: string }[] }; key_moment: string; cta: string; missing: string[];
};

const engineOf = (b: StudioBrief) => engineSpec(b.voiceEngine ?? "kokoro") ?? engineSpec("kokoro")!;
/** O que o motor desta campanha obedece, em palavras — vem do contrato, não de um texto fixo. */
export function voiceLimitsText(b: StudioBrief): string {
  const e = engineOf(b);
  const parts = ["texto/pontuação", ...(e.speed ? [`velocidade por bloco (${e.speed.min.toString().replace(".", ",")}–${e.speed.max.toString().replace(".", ",")})`] : []), ...(e.pauseMax !== undefined ? [`pausa depois do bloco (0–${e.pauseMax.toString().replace(".", ",")} s)`] : []), ...(e.controls.includes("style_instruction") ? ["instrução de estilo por bloco"] : [])];
  return `O sintetizador (${e.label}) obedece APENAS a ${parts.join(", ")}; ${e.controls.includes("emotion") ? "emoção pode ser pedida por instrução, mas confira na escuta." : "emoção não é comando, nasce da escrita."}`;
}

export function studioPrompt(b: StudioBrief): string {
  const p = b.brand;
  return `Você é a dupla de criação (redação + direção de arte) de uma agência publicitária brasileira premiada, criando um filme vertical de ${b.seconds.min}–${b.seconds.max} s para ${p.name}.
${p.intelligence ? `INTELIGÊNCIA DA MARCA (CONFIRMADO = fato da empresa; HIPÓTESE = pode inspirar, nunca vira afirmação; NÃO CADASTRADO = não invente, registre em missing):\n${p.intelligence}${p.notes ? `\nDireção visual da marca: ${p.notes}` : ""}` : `MARCA: ${p.notes ?? "—"}. Posicionamento: ${p.positioning ?? "NÃO CADASTRADO (deduza com cuidado e registre em missing)"}. Público: ${p.audience ?? "NÃO CADASTRADO (idem)"}. Tom: ${p.tone ?? "NÃO CADASTRADO (idem)"}.`}
${b.line ? `LINHA COMERCIAL DESTE FILME: ${b.line.name} — mensagem principal: ${b.line.message}. NÃO trate de ${b.line.avoid} (outra campanha cuida disso).\n` : ""}PONTO DE PARTIDA: "${b.idea.title}" — ${b.idea.message}. Objetivo: ${b.idea.objective ?? "—"}.${b.reference ? ` Referência de linguagem (supere se puder; não copie): ${b.reference}` : ""}
FATOS (só estes): ${b.facts.join(" | ")}.
MATERIAIS QUE EXISTEM (nada além): ${b.materials.map((m) => `[${m.id}] ${m.what}${m.limits ? ` — LIMITE: ${m.limits}` : ""}`).join(" | ")}.${b.materialGuide ? `\nLINGUAGEM COMPATÍVEL COM OS MATERIAIS (medida): ${b.materialGuide.replace(/\n/g, " · ")}` : ""}
${b.avoid?.length ? `NÃO REPETIR: ${b.avoid.join(" | ")}.\n` : ""}${b.lessons?.length ? `A MARCA JÁ REPROVOU: ${b.lessons.join(" | ")}.\n` : ""}PRINCÍPIOS (extraia, não copie): ${PRO_PRINCIPLES.join(" ")}
1) audience/tension: quem é a pessoa e a tensão humana concreta (não "quer se expressar").
2) routes: TRÊS conceitos VERDADEIRAMENTE diferentes (outro insight, outra emoção, outra linguagem e outro recurso — não três variações do mesmo). Queremos publicidade INTERESSANTE (gancho, curiosidade, identificação, desejo), não a ideia mais fácil de executar: a execução se resolve depois. "film" = o filme em 4–6 frases, do 1º segundo ao fim. "device" = o UM recurso visual que é a ideia (se tirar o recurso, o filme acaba). "brand_fit" = por que esta ideia é relevante para ESTA marca e ESTE público agora (posicionamento, momento, linhas de negócio) — ser adaptável a outra marca não é defeito; ser genérica é. "differentiator" = qual diferencial CONFIRMADO a ideia põe em cena e como (ou "nenhum" — e então a força tem de vir da verdade humana). Executável com os materiais, sem fingir filmagem, pessoa, fabricação ou bastidor. "risk" = o que pode dar errado.
3) chosen/why: o mais forte, não o mais seguro.
4) script: progressão (algo muda do começo ao fim), cada batida com função. "say" NÃO descreve "show"; "write" NÃO repete "say" (deixe vazio quando a imagem ou a fala bastam). Silêncio é recurso. O 1º segundo cria uma pergunta; o fim paga. Som com papel na ideia.
${b.narration ? `5) voice: para ser DITO por uma pessoa, em português do Brasil falado (contrações naturais, frases curtas e desiguais, nada institucional, sem lista de adjetivos, sem slogan empilhado, sem "não é só X, é Y"). ${voiceLimitsText(b)} Blocos = unidades de sentido inteiras (2 a 3), na ordem, e juntos iguais às falas do script. "stress" = palavra que a frase deve deixar forte (pela posição, no fim). Fale siglas como se pronunciam.` : `5) SEM NARRAÇÃO: "say" vazio e um bloco de voz vazio.`}
6) cta: ação concreta ligada à ideia. key_moment: os 3–5 s decisivos, plano a plano. missing: o que falta cadastrar ou produzir para o filme ser melhor. Responda só o JSON.`;
}

// ---------------------------------------------------------------------------------------------- verificação sem IA
// Clichê e número dependem do CONTEXTO: frase pronta usada como argumento/fecho reprova; a mesma expressão dentro de uma
// ideia forte (ressignificada, com imagem que a paga) vai como alerta para o júri decidir. Número de alegação comercial
// (preço, %, prazo, quantidade) fora dos fatos reprova; número narrativo ("um desenho", "3 segundos") é alerta.
const strip = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const tokens = (t: string) => strip(t).replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 3);
export const CLICHES = ["seja voce", "seu estilo", "suas regras", "vista sua identidade", "vista a sua identidade", "expresse sua personalidade", "mais que uma camiseta", "mais do que uma camiseta", "muito mais que", "nao e so", "nao e apenas", "eleve seu", "transforme seu look", "faca a diferenca", "unico como voce", "atitude em cada", "saia do comum", "nao vista o comum", "qualidade e estilo", "o estilo que voce merece", "descubra o poder", "experiencia unica", "viva o seu", "ouse ser"] as const;
/** Sílabas aproximadas do português (grupos vocálicos, com hiatos comuns contados uma vez): serve para estimar tempo de fala. */
export const syllables = (t: string): number => strip(t).split(/[^a-z]+/).filter(Boolean).reduce((n, w) => n + Math.max(1, (w.match(/[aeiouy]+/g) ?? []).length), 0);
export const speechSeconds = (blocks: StudioOutput["voice"]["blocks"]): number => +blocks.reduce((a, b) => a + syllables(b.text) / (5.6 * Math.max(0.8, Math.min(1.2, b.speed || 1))) + (b.text.match(/[.!?…]+/g) ?? []).length * 0.25 + Math.max(0, Math.min(0.8, b.pauseAfter || 0)), 0).toFixed(2);
const overlap = (a: string, b: string) => { const x = new Set(tokens(a)), y = tokens(b); return y.length ? y.filter((w) => x.has(w)).length / y.length : 0; };

/** Linhas do filme (fala, tela, CTA) com o papel de cada uma. */
const lines = (o: StudioOutput) => [...o.script.flatMap((x, i) => [{ text: x.say, role: i === o.script.length - 1 ? "fecho" : "fala" }, { text: x.write, role: i === o.script.length - 1 ? "fecho" : "tela" }]), { text: o.cta, role: "cta" }].filter((l) => l.text && l.text.trim());
export function clicheFindings(o: StudioOutput): { blocking: string[]; warnings: string[] } {
  const blocking: string[] = [], warnings: string[] = [];
  const hits = lines(o).flatMap((l) => CLICHES.filter((c) => strip(l.text).includes(c)).map((c) => ({ c, l })));
  const distinct = new Set(hits.map((h) => h.c));
  for (const { c, l } of hits) {
    const rest = tokens(strip(l.text).replace(c, " ")).length;
    if (l.role === "cta" || l.role === "fecho") blocking.push(`clichê como ${l.role === "cta" ? "chamada" : "fecho"}: "${c}"`);
    else if (rest < 3) blocking.push(`clichê sozinho na linha (é o argumento): "${l.text.trim()}"`);
    else warnings.push(`clichê em contexto ("${c}" em "${l.text.trim().slice(0, 80)}"): o júri decide se a ideia o ressignifica`);
  }
  if (distinct.size >= 2) blocking.push(`clichês empilhados: ${[...distinct].join(", ")}`);
  return { blocking: [...new Set(blocking)], warnings: [...new Set(warnings)] };
}
const CLAIM = /(r\$\s*\d|\d+(?:[.,]\d+)?\s*(%|por cento|x\b|vezes|mil\b|reais|anos|meses|dias|horas|minutos|pecas|unidades|clientes|modelos|estampas|cores|tamanhos|frete|parcelas|de desconto|off\b))/;
export function numberFindings(text: string, factsText: string): { blocking: string[]; warnings: string[] } {
  const blocking: string[] = [], warnings: string[] = [];
  const nums = (t: string) => new Set(t.match(/\d+(?:[.,]\d+)?/g) ?? []);
  const allowed = nums(factsText);
  for (const sentence of text.split(/(?<=[.!?…])\s+|\s{2,}/)) {
    for (const n of nums(sentence)) {
      if (allowed.has(n)) continue;
      const around = strip(sentence);
      if (CLAIM.test(around)) blocking.push(`número de alegação fora dos fatos: ${n} ("${sentence.trim().slice(0, 60)}")`);
      else warnings.push(`número fora dos fatos (narrativo?): ${n} ("${sentence.trim().slice(0, 60)}")`);
    }
  }
  return { blocking: [...new Set(blocking)], warnings: [...new Set(warnings)] };
}

export function checkStudio(o: StudioOutput, b: StudioBrief): { blocking: string[]; warnings: string[]; speech: number; total: number } {
  const blocking: string[] = [], warnings: string[] = [];
  const total = +o.script.reduce((a, x) => a + Math.max(0, x.seconds), 0).toFixed(2);
  if (total < b.seconds.min - 1 || total > b.seconds.max + 1) blocking.push(`duração ${total}s fora de ${b.seconds.min}–${b.seconds.max}s`);
  const spoken = o.script.map((x) => x.say).join(" "), shown = o.script.map((x) => x.write).join(" "), all = `${spoken} ${shown} ${o.cta}`;
  const found = clicheFindings(o);
  blocking.push(...found.blocking); warnings.push(...found.warnings);
  const nf = numberFindings(all, `${b.facts.join(" ")} ${b.idea.title} ${b.idea.message} ${b.brand.intelligence ?? ""}`);
  blocking.push(...nf.blocking); warnings.push(...nf.warnings);
  for (const [i, x] of o.script.entries()) {
    if (x.write && x.say && overlap(x.say, x.write) >= 0.75 && tokens(x.write).length >= 2) warnings.push(`batida ${i + 1}: o texto na tela repete a fala ("${x.write}")`);
    if (x.say && overlap(x.show, x.say) >= 0.7 && tokens(x.say).length >= 3) warnings.push(`batida ${i + 1}: a fala descreve a imagem`);
    for (const f of x.say.split(/[.!?…]+/)) if (f.trim().split(/\s+/).length > 18) warnings.push(`batida ${i + 1}: frase longa para ser falada (${f.trim().split(/\s+/).length} palavras)`);
  }
  for (let i = 0; i < 3; i += 1) for (let j = i + 1; j < 3; j += 1) {
    const A = o.routes[i], B = o.routes[j]; if (!A || !B) continue;
    if (overlap(`${A.idea} ${A.device} ${A.film ?? ""}`, `${B.idea} ${B.device} ${B.film ?? ""}`) > 0.6) blocking.push(`conceitos ${i + 1} e ${j + 1} são variações do mesmo`);
    else if (overlap(A.insight, B.insight) > 0.6) warnings.push(`conceitos ${i + 1} e ${j + 1} partem do mesmo insight`);
  }
  if (new Set(o.routes.map((r) => r.language)).size < 2) blocking.push("os três conceitos usam a mesma linguagem");
  const ids = new Set(b.materials.map((m) => m.id));
  for (const r of o.routes) for (const m of r.materials) if (!ids.has(m.replace(/[[\]]/g, "").split(" ")[0]!)) blocking.push(`material inexistente em "${r.name}": ${m}`);
  const speech = b.narration ? speechSeconds(o.voice.blocks) : 0;
  if (b.narration) {
    if (speech > total * 0.8) blocking.push(`fala de ~${speech}s para ${total}s: sem respiro para imagem e som`);
    if (speech < total * 0.3) warnings.push(`fala de ~${speech}s para ${total}s: pouca narração`);
    const e = engineOf(b), sp = e.speed ?? { min: 1, max: 1 }, pm = e.pauseMax ?? 0;
    if (o.voice.blocks.some((x) => x.speed < sp.min || x.speed > sp.max || x.pauseAfter < 0 || x.pauseAfter > pm)) blocking.push(`direção vocal fora do que o sintetizador obedece (${e.label}: velocidade ${sp.min}–${sp.max}, pausa 0–${pm}s)`);
    const A = tokens(spoken), B = tokens(o.voice.blocks.map((x) => x.text).join(" "));
    if (A.length && (A.filter((w) => B.includes(w)).length / A.length < 0.8)) warnings.push("os blocos de voz não são as falas do roteiro");
  }
  return { blocking: [...new Set(blocking)], warnings: [...new Set(warnings)], speech, total };
}

// ---------------------------------------------------------------------------------------------- julgamento independente
/** Qualidade publicitária REAL (01/12/2026): "só desta marca" saiu — adaptável não é defeito; genérico, irrelevante ou
 * sem verdade da marca é. Régua inalterada: 7 em TODOS os eixos. */
export const STUDIO_AXES = ["gancho", "originalidade", "curiosidade", "identificacao", "desejo", "persuasao", "narrativa", "potencial_audiovisual", "relevancia_marca", "viabilidade", "fala_natural"] as const;
const axis = { type: "object", additionalProperties: false, required: ["score", "note"], properties: { score: { type: "number" }, note: s } } as const;
const conceptScores = { type: "object", additionalProperties: false, required: ["route", ...STUDIO_AXES.filter((k) => k !== "fala_natural")], properties: { route: { type: "integer", enum: [0, 1, 2] }, ...Object.fromEntries(STUDIO_AXES.filter((k) => k !== "fala_natural").map((k) => [k, { type: "number" }])) } } as const;
/** Júri: nota de CADA conceito (eixos de publicidade) + avaliação completa do roteiro escolhido. */
export const studioJudgeSchema = { type: "object", additionalProperties: false, required: [...STUDIO_AXES, "concepts", "distinct", "best_route", "generic_test", "cliches", "verdict", "fix"], properties: { ...Object.fromEntries(STUDIO_AXES.map((k) => [k, axis])), concepts: { type: "array", minItems: 3, maxItems: 3, items: conceptScores }, distinct: s, best_route: { type: "integer", enum: [0, 1, 2] }, generic_test: s, cliches: s, verdict: { type: "string", enum: ["produzir", "ajustar", "descartar"] }, fix: { type: "array", items: s } } } as const;
export type StudioJudge = Record<(typeof STUDIO_AXES)[number], { score: number; note: string }> & { concepts?: ({ route: number } & Record<string, number>)[]; distinct?: string; best_route: number; generic_test: string; cliches: string; verdict: string; fix: string[] };
export function studioJudgePrompt(b: StudioBrief, o: StudioOutput, measured: readonly string[]): string {
  return `Você preside um júri de publicidade. Não participou da criação e não conhece versões anteriores. Compare com anúncios profissionais de varejo que vão ao ar no Brasil e em festivais: 5 = anúncio comum e esquecível de rede social; 7 = bom anúncio de agência; 9 = eu inscreveria. Notas infladas são erro seu.
CLIENTE: ${b.brand.name}.${b.brand.intelligence ? `\nMARCA (CONFIRMADO/HIPÓTESE/NÃO CADASTRADO):\n${b.brand.intelligence}\n` : ""} FATOS: ${b.facts.join(" | ")}. MATERIAIS: ${b.materials.map((m) => `${m.id}: ${m.what}${m.limits ? ` (${m.limits})` : ""}`).join(" | ")}.
TRABALHO: ${JSON.stringify(o)}
VERIFICAÇÃO AUTOMÁTICA: ${measured.length ? measured.join(" | ") : "nada apontado"}.
Pontue o ROTEIRO ESCOLHIDO em cada eixo com uma frase específica:
gancho = o 1º segundo para o dedo? originalidade = já vimos isto mil vezes? curiosidade = cria uma pergunta que faz ficar até o fim? identificacao = a pessoa do público se reconhece numa situação concreta? desejo = dá vontade de ter a peça (não só entender)? persuasao = a ação é clara e vale a pena? narrativa = progressão, cada batida com função, o fim paga o começo? potencial_audiovisual = vira um filme bonito e memorável (imagem, som, ritmo), não um slide? relevancia_marca = serve ao posicionamento e à linha comercial CONFIRMADOS, sem inventar diferencial/preço/prazo? viabilidade = dá para fazer BEM com estes materiais (sem fingir filmagem)? fala_natural = leia em voz alta: soa gente ou texto de IA? (sem narração: o texto da tela).
concepts = as mesmas notas (sem fala_natural) para CADA um dos três conceitos (route 0, 1, 2), pela ideia e pelo "film". distinct = os três são realmente diferentes ou variações do mesmo? (diga quais se parecem).
generic_test = troque a marca por outra do mesmo setor: a ideia continua boa? Ser adaptável NÃO reprova; reprova a ideia que só funciona por ser vaga. cliches = expressões prontas encontradas e se o contexto as ressignifica ou se são o argumento. best_route: qual caminho VOCÊ escolheria. fix: no máximo 4 correções concretas. Responda só o JSON.`;
}
export const STUDIO_BAR = 7;
/** Só segue para render com todos os eixos ≥ 7, sem bloqueio automático e veredito que não seja "descartar". Não é aprovação: a pessoa decide. */
export function studioReady(j: StudioJudge | undefined, blocking: readonly string[]): { ready: boolean; min: number; reasons: string[] } {
  if (!j) return { ready: false, min: 0, reasons: ["sem julgamento independente"] };
  const min = Math.min(...STUDIO_AXES.map((k) => j[k].score));
  const reasons = [...blocking, ...STUDIO_AXES.filter((k) => j[k].score < STUDIO_BAR).map((k) => `${k} ${j[k].score}: ${j[k].note}`), ...(j.verdict === "descartar" ? ["júri: descartar"] : [])];
  return { ready: !reasons.length, min, reasons };
}
