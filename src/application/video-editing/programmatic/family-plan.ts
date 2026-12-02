/**
 * PLANO DE CENAS (biblioteca de composições homologadas): a IA NÃO escreve código. Ela interpreta a ideia e devolve um
 * storyboard estruturado — quais composições da família, em que ordem, com quais materiais, textos, enquadramento,
 * intensidade, duração, transição e locução — e o SISTEMA valida, limita e gera a composição Remotion. Cada decisão
 * (da IA e de ajuste do sistema) fica registrada. Composição livre continua existindo só como modo experimental.
 */
import type { ProgrammaticBrief, ProgrammaticOutput, ShotDirection } from "./programmatic-brief.js";

type Mat = ProgrammaticBrief["materials"][number];

export const FAMILY_SCENES = {
  ModaDetalhe: { use: "GANCHO/REVELAÇÃO: macro do traço real da estampa (foto oficial), luz atravessando o tecido, câmera recuando; título editorial na base", needs: "photo", params: "material (foto), eyebrow, title (1–2 linhas curtas), zoom 2.2–6 (5 = bem perto), focusX/focusY (0–1 DENTRO da estampa: detalhe que intriga), pullTo 'detalhe' (fica no macro) | 'peca' (recua até a peça inteira), intensity 0.5–1.5" },
  ModaHero: { use: "APRESENTAÇÃO PREMIUM: a peça como heroína em moldura editorial sobre fundo fotográfico desfocado (profundidade), push-in lento, varredura de luz, título editorial", needs: "photo", params: "material (foto), eyebrow, title, side left|center|right (assimetria editorial), scale 0.8–1.1, intensity" },
  ModaEstampa: { use: "VALORIZAÇÃO DA ESTAMPA: o desenho recortado da foto oficial revelado por máscara e luz sobre a textura REAL do tecido desfocada; legenda", needs: "print_cutout", params: "material (recorte da estampa), texture (close/detalhe da MESMA foto), eyebrow, title (legenda curta), width 600–940, intensity" },
  ModaColecao: { use: "COLEÇÃO/CORES: fila com profundidade que desliza e pousa na ativa (a da frente grande e nítida; as laterais menores e visíveis); etiqueta com o nome da cor; título no topo", needs: "photos", params: "items (2–5 fotos, ex.: as cores da mesma estampa), active (índice que termina à frente), eyebrow, title, intensity" },
  ModaFechamento: { use: "ENCERRAMENTO COMERCIAL: peça em moldura (as outras cores entram por cortina, uma a uma) + logo oficial na placa clara + chamada forte + faixa de ação (próximo passo)", needs: "logo", params: "logo, material (foto da peça que abre a vitrine), eyebrow, title (= chamada curta, até 2 linhas), action (faixa do próximo passo, até 28 caracteres)" },
  ModaComparar: { use: "COMPARAÇÃO/QUIZ A–B: tela dividida, rótulos A/B, selo 'ou'", needs: "photos", params: "items (2 fotos), title" },
  CampImpacto: { use: "MACRO: um detalhe REAL toma a tela, câmera direcional, luz atravessando; frase (opcional) em faixa própria, fora do desenho, na batida. Serve para abrir, marcar uma virada ou aproximar um detalhe em qualquer ponto", needs: "photo", params: "material (foto ou close), words (0–4 blocos curtos, na ordem; vazio = só imagem), focusX/focusY (0–1 dentro da estampa), zoom 2.5–6, move dolly-in|dolly-out|truck-left|truck-right|rise, intensity" },
  CampRevelacao: { use: "RECUO: do detalhe à peça inteira mantendo o ponto focal, recolhe para moldura editorial com fundo fotográfico desfocado (profundidade/paralaxe); título ABAIXO da peça", needs: "photo", params: "material (foto; a mesma do plano anterior dá continuidade), title (≤2 linhas, opcional), eyebrow, focusX/focusY, zoom (zoom inicial; igual ao fim do plano anterior = corte casado), intensity" },
  CampRitmo: { use: "MONTAGEM RÍTMICA: várias peças/estampas DIFERENTES cortando nas batidas, corte casado na estampa (mesmo ponto da tela), escala alternada macro/médio, mesma direção de câmera, passagens alternadas (corte com acento, cortina, clarão); palavra opcional por peça", needs: "photos", params: "items (2–6 fotos), words (0 a 1 palavra curta por peça, na ordem), intensity" },
  CampManifesto: { use: "POSTER EM CAMADAS: tipografia gigante atrás da peça (foto real na frente, nunca coberta), fundo fotográfico, paralaxe em sentidos opostos, luz; opcionalmente o desenho recortado flutua como 3ª camada", needs: "photo", params: "material (foto), texture (recorte da estampa da MESMA foto para a 3ª camada, ou null), words (1–3 linhas curtas), eyebrow, focusX/focusY, intensity" },
  CampAssinatura: { use: "FECHO EDITORIAL em tom claro: painel fotográfico (1 peça fixa ou várias alternando na batida), logo oficial presente desde o 1º quadro, assinatura grande e chamada em faixa de alto contraste", needs: "logo", params: "items (1–4 fotos), title (= assinatura), action (= chamada)" },
} as const;
export type FamilyScene = keyof typeof FAMILY_SCENES;
const TRANSITIONS = ["cut", "zoom-through", "push-up", "push-left", "slide-over", "flash", "mask-up", "mask-left"] as const;
const MOVES = ["dolly-in", "dolly-out", "truck-left", "truck-right", "rise"] as const;
const SFX = ["whoosh", "whoosh_soft", "impact", "impact_soft", "riser", "reveal", "shimmer", "tick"] as const;
type Transition = (typeof TRANSITIONS)[number];

const nstr = { type: ["string", "null"] } as const;
const nnum = { type: ["number", "null"] } as const;
const sceneSchema = (allowed: readonly string[]) => ({
  type: "object", additionalProperties: false,
  required: ["composition", "why", "voice", "seconds", "enter", "material", "texture", "items", "eyebrow", "title", "action", "side", "scale", "zoom", "focusX", "focusY", "pullTo", "intensity", "active", "motion", "words", "move", "sfx"],
  properties: {
    composition: { type: "string", enum: allowed }, why: { type: "string" }, voice: { type: "string" }, seconds: { type: "number" },
    enter: { type: "string", enum: TRANSITIONS }, material: nstr, texture: nstr, items: { type: "array", items: { type: "string" } },
    eyebrow: nstr, title: nstr, action: nstr, side: { type: ["string", "null"], enum: ["left", "center", "right", null] }, scale: nnum, zoom: nnum,
    focusX: nnum, focusY: nnum, pullTo: { type: ["string", "null"], enum: ["detalhe", "peca", null] }, intensity: nnum, active: nnum, motion: { type: "string" },
    words: { type: "array", items: { type: "string" } }, move: { type: ["string", "null"], enum: [...MOVES, null] }, sfx: { type: ["string", "null"], enum: [...SFX, null] },
  },
});
export const familyPlanSchema = (allowed: readonly string[] = Object.keys(FAMILY_SCENES)) => ({
  type: "object", additionalProperties: false, required: ["concept", "artDirection", "critique", "hook", "cta", "music", "scenes"],
  properties: {
    concept: { type: "string" }, artDirection: { type: "string" }, critique: { type: "string" }, hook: { type: "string" }, cta: { type: "string" },
    music: { type: "object", additionalProperties: false, required: ["choice", "mood", "reason"], properties: { choice: { type: "string" }, mood: { type: "string", enum: ["elegant", "pop", "cinematic"] }, reason: { type: "string" } } },
    scenes: { type: "array", minItems: 2, maxItems: 8, items: sceneSchema(allowed) },
  },
});
export type PlanScene = {
  composition: FamilyScene; why: string; voice: string; seconds: number; enter: Transition; material: string | null; texture: string | null; items: string[];
  eyebrow: string | null; title: string | null; action: string | null; side: "left" | "center" | "right" | null; scale: number | null; zoom: number | null;
  focusX: number | null; focusY: number | null; pullTo: "detalhe" | "peca" | null; intensity: number | null; active: number | null; motion: string;
  words?: string[]; move?: (typeof MOVES)[number] | null; sfx?: (typeof SFX)[number] | null;
};
export type FamilyPlan = { concept: string; artDirection: string; critique: string; hook: string; cta: string; music: { choice: string; mood: "elegant" | "pop" | "cinematic"; reason: string }; scenes: PlanScene[] };
export type FamilyOptions = { family: "moda" | "campanha"; exclude?: FamilyScene[] };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Família "moda" = só composições de moda; "campanha" = as duas bibliotecas. Menos as excluídas pelo briefing. */
export const allowedOf = (o: FamilyOptions) => (Object.keys(FAMILY_SCENES) as FamilyScene[]).filter((k) => (o.family === "campanha" || !k.startsWith("Camp")) && !(o.exclude ?? []).includes(k));

/** Quebra um texto em linhas de até `max` caracteres (por palavra), no máximo `lines` linhas. */
export function wrapText(text: string, max: number, lines = 2): string {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  // Duas linhas EQUILIBRADAS (sem palavra órfã): o corte que minimiza a linha mais longa, se couber em `max`.
  if (lines >= 2 && words.length > 1 && words.join(" ").length > max) {
    let best: [string, string] | undefined;
    for (let i = 1; i < words.length; i += 1) {
      const a = words.slice(0, i).join(" "), b = words.slice(i).join(" ");
      if (a.length <= max && b.length <= max && (!best || Math.max(a.length, b.length) < Math.max(best[0].length, best[1].length))) best = [a, b];
    }
    if (best) return best.join("\n");
  }
  const out: string[] = [];
  for (const w of words) {
    const last = out.at(-1);
    if (last !== undefined && (last + " " + w).length <= max) out[out.length - 1] = `${last} ${w}`;
    else out.push(w);
  }
  return out.slice(0, lines).join("\n");
}

function materialList(b: ProgrammaticBrief): string {
  return b.materials.map((m: Mat) => `- ${m.file} [${m.kind}] ${m.label ?? ""}${(m as { of?: string }).of ? ` (derivado de ${(m as { of?: string }).of})` : ""}${m.width ? ` ${m.width}×${m.height}` : ""}`).join("\n");
}

/** Prompt do PLANO (direção = storyboard estruturado; crítica/correção = mesmo plano revisado com os problemas). */
export function familyPlanPrompt(b: ProgrammaticBrief, o: FamilyOptions, stage: { kind: "direcao" | "critica" | "correcao"; plan?: FamilyPlan; problems?: readonly string[]; times?: string }): string {
  const p = b.brand.profile;
  const first = stage.kind === "direcao";
  const scenes = allowedOf(o).map((k) => `- ${k}: ${FAMILY_SCENES[k].use}. Parâmetros: ${FAMILY_SCENES[k].params}.`).join("\n");
  const closers = allowedOf(o).filter((k) => k === "ModaFechamento" || k === "CampAssinatura");
  // CONTEXTO POR ETAPA (economia sem perder inteligência): a direção recebe tudo; crítica e correção recebem só o que
  // precisam para revisar o plano (marca, ideia, materiais, biblioteca, plano atual e problemas) — sem competências,
  // catálogo musical nem lições, que já orientaram a direção.
  const music = b.music?.mode === "choose" && b.music.catalog?.length
    ? `TRILHA DA BIBLIOTECA (music.choice = o id exato; análise medida da faixa): ${b.music.catalog.map((t) => (t as { summary?: string }).summary ?? `${t.id} (${t.mood}, ${t.bpm} bpm)`).join(" · ")}. O sistema encaixa cada virada de cena na batida e posiciona o trecho da faixa para o impacto cair na entrada do fecho quando possível.
`
    : "";
  const head = `Você é o DIRETOR DE CRIAÇÃO E MOTION de uma agência premium, dirigindo um anúncio VERTICAL 9:16 (Reels/TikTok/Shorts) de ${b.brand.name}.
MARCA: ${p?.notes ?? b.brand.tone}. Estilo: ${(p?.style ?? []).join(", ")}. Preferências: ${(p?.preferred ?? []).join(", ")}. Proibido: ${(p?.forbidden ?? []).join(", ")}. Tipografia: ${p?.typography ?? ""}.
IDEIA: "${b.idea.title}" — ${b.idea.message}. Objetivo: ${b.idea.objective ?? ""}. Público: ${b.idea.audience ?? ""}. Abordagem: ${b.idea.approach ?? ""}. Chamada: "${b.idea.cta}".
${b.idea.narrative ? `ROTEIRO DE INTENÇÃO (referência, não template — interprete): ${b.idea.narrative}
` : ""}${b.concept ? `CONCEITO DO DIRETOR CRIATIVO: ${b.concept.name} — ${b.concept.idea}
` : ""}FATOS (só estes; nada de preço, desconto, estoque, endereço ou códigos não fornecidos): ${b.facts.join(" | ") || "—"}.
${first ? music : ""}${first && b.lessons?.length ? `APRENDIZADO DA MARCA (reprovações anteriores — não repita): ${b.lessons.join(" | ")}
` : ""}${first && b.skills?.text ? `COMPETÊNCIAS (aplique o que couber): ${b.skills.text.slice(0, 3500)}
` : ""}MATERIAIS REAIS (use os nomes de arquivo exatos; nunca invente produto):
${materialList(b)}${b.materialGuide ? `
LINGUAGEM COMPATÍVEL COM OS MATERIAIS (medida): ${b.materialGuide.replace(/\n/g, " · ")}` : ""}
BIBLIOTECA HOMOLOGADA — você só SELECIONA, COMBINA e PARAMETRIZA estas composições (câmera, luz, profundidade, tipografia e acabamento já profissionais${first ? "; a prancha anexa mostra a família" : ""}):
${scenes}
REGRAS: 2 a 8 cenas — quantidade, ordem e repetição são SUAS (nenhuma sequência é obrigatória; a mesma composição pode voltar com outro papel, e não é preciso usar todas); ${Math.max(10, b.seconds - 2)}–${b.seconds + 3} s no total; o 1º segundo já captura (nada de tela vazia/logo estático); produto protagonista; texto nunca sobre a estampa; cada cena com entrada, desenvolvimento e pouso — diga em "motion" o que se move, em que direção e POR QUÊ, e como a saída prepara a entrada da próxima (continuidade de direção, escala, cor, ponto focal); "move" = movimento de câmera quando a composição aceita; transição MOTIVADA ("enter": zoom-through para mergulhar no detalhe, push-up para avançar, push-left/slide-over para a próxima peça, mask-up/mask-left para revelar, flash só numa batida forte; a 1ª cena entra com "cut"). Textos CURTOS; respeite exatamente a capitalização dos textos dados no briefing. ${b.narration ? `Locução curta e natural (pt-BR falado) por cena, ~${Math.round(b.seconds * 2.1)} palavras no total.` : `SEM NARRAÇÃO: "voice" = "" em todas as cenas — a mensagem vem de imagem, tipografia, movimento e música.`} "sfx" = efeito sonoro próprio na ENTRADA da cena (whoosh na passagem, impact na revelação/marca, riser antes de um impacto, reveal/shimmer em destaque) — com parcimônia, no máximo 4 no vídeo; null quando não agrega. A ÚLTIMA cena é o fecho comercial (${closers.join(" ou ")}). Em "why" registre a decisão de cada cena (composição, material, parâmetros). Seconds por cena: o tempo que a cena PRECISA (leitura, câmera, revelação, nº de peças na montagem), 1,8–5 s.`;
  if (first) return `${head}

ETAPA 1 — CONCEITO, DIREÇÃO DE ARTE, MOTION E STORYBOARD: escreva o conceito (uma frase), a direção de arte/motion language (paleta, luz, ritmo, tipografia, relação com a música), o gancho e a chamada; escolha a trilha; depois o storyboard cena a cena. "critique" = "". Responda só o JSON.`;
  return `${head}

${stage.kind === "critica" ? `ETAPA 2 — CRÍTICA DA PRÉVIA: a imagem anexa é o seu storyboard renderizado (quadros com o segundo carimbado: ${stage.times ?? ""}).` : "CORREÇÃO FUNDAMENTADA — o vídeo final foi avaliado (imagens anexas = quadros do vídeo final):"}
PROBLEMAS MEDIDOS/APONTADOS: ${stage.problems?.length ? stage.problems.join(" | ") : "nenhum"}.
Critique como diretor(a) de criação (cara de slideshow, quadro vazio, texto demais, produto pequeno, transição pobre, fecho fraco, falta de continuidade, falta de conversão) em "critique", com o tempo. Depois devolva o PLANO REVISADO completo (mesma estrutura). ${b.narration ? "A LOCUÇÃO JÁ FOI GRAVADA: mantenha o mesmo número de cenas e o mesmo \"voice\" de cada cena" : "A TIMELINE JÁ FOI ENCAIXADA NA MÚSICA: mantenha o mesmo número de cenas, as mesmas durações e a mesma trilha"}; mude composições, materiais, parâmetros, textos e transições.
PLANO ATUAL: ${JSON.stringify(stage.plan)}
Responda só o JSON.`;
}

/** Valida e limita o plano (material inexistente/tipo errado → troca registrada; textos longos → quebrados). */
export function normalizePlan(plan: FamilyPlan, b: ProgrammaticBrief, o: FamilyOptions): { plan: FamilyPlan; adjustments: string[] } {
  const adj: string[] = [];
  const allowed = allowedOf(o);
  const by = new Map(b.materials.map((m: Mat) => [m.file, m]));
  const of = (kind: string) => b.materials.filter((m: Mat) => m.kind === kind);
  const photos = of("photo").length ? of("photo") : b.materials.filter((m: Mat) => !["logo", "print_cutout", "detail"].includes(m.kind));
  const logo = of("logo")[0];
  const pick = (want: string | null, kinds: string[], fallback: Mat | undefined, where: string): string | null => {
    const m = want ? by.get(want) : undefined;
    if (m && kinds.includes(m.kind)) return m.file;
    if (fallback) { adj.push(`${where}: material "${want ?? "—"}" inválido para ${kinds.join("/")} → ${fallback.file}`); return fallback.file; }
    adj.push(`${where}: sem material ${kinds.join("/")}`);
    return null;
  };
  let scenes = plan.scenes.slice(0, 8).map((s, i) => {
    const where = `cena ${i + 1}`;
    let comp = s.composition;
    if (!allowed.includes(comp)) { adj.push(`${where}: ${comp} fora da biblioteca permitida → ModaHero`); comp = "ModaHero"; }
    const x: PlanScene = { ...s, composition: comp, seconds: clamp(Number(s.seconds) || 3, 1.8, 5), enter: i === 0 ? "cut" : (TRANSITIONS as readonly string[]).includes(s.enter) ? s.enter : "zoom-through" };
    const words = (s.words ?? []).map((w) => String(w).replace(/\s+/g, " ").trim()).filter(Boolean).map((w) => w.slice(0, 18)).slice(0, comp === "CampRitmo" ? 6 : comp === "CampManifesto" ? 3 : 4);
    x.words = words;
    if (s.move && !(MOVES as readonly string[]).includes(s.move)) x.move = null;
    if (s.sfx && !(SFX as readonly string[]).includes(s.sfx)) x.sfx = null;
    if (comp === "CampImpacto" || comp === "CampRevelacao" || comp === "CampManifesto") {
      x.material = pick(s.material, comp === "CampImpacto" ? ["photo", "detail"] : ["photo"], photos[i % Math.max(1, photos.length)], where);
      if (comp === "CampManifesto" && !words.length) { x.words = [(s.title ?? plan.hook ?? b.idea.title).slice(0, 18)]; adj.push(`${where}: sem palavras → título`); }
      if (comp === "CampRevelacao" && !x.title) x.title = words.join("\n") || null;
    }
    if (comp === "CampManifesto") {
      const cut = s.texture ? by.get(s.texture) as (Mat & { of?: string }) | undefined : undefined;
      if (s.texture && !(cut?.kind === "print_cutout" && (!cut.of || cut.of === x.material))) adj.push(`${where}: 3ª camada "${s.texture}" não é recorte da estampa de ${x.material ?? "—"} → sem 3ª camada`);
      x.texture = cut?.kind === "print_cutout" && (!cut.of || cut.of === x.material) ? cut.file : null;
    }
    if (comp === "CampRitmo") {
      const items = (s.items ?? []).filter((f) => by.get(f)?.kind === "photo");
      x.items = items.length >= 2 ? [...new Set(items)].slice(0, 6) : photos.slice(0, 4).map((m: Mat) => m.file);
      if (items.length < 2) adj.push(`${where}: itens inválidos → ${x.items.join(", ")}`);
    }
    if (comp === "CampAssinatura") {
      const items = (s.items ?? []).filter((f) => by.get(f)?.kind === "photo");
      x.items = items.length ? [...new Set(items)].slice(0, 4) : photos.slice(0, 3).map((m: Mat) => m.file);
      x.texture = logo?.file ?? null;
      if (!x.title) x.title = words[0] ?? plan.cta ?? null;
      if (!x.action) x.action = words[1] ?? b.idea.cta;
    }
    // Detalhe aceita o close da estampa (macro real); apresentação aceita foto ou close.
    if (comp === "ModaDetalhe" || comp === "ModaHero") x.material = pick(s.material, ["photo", "detail"], photos[i % Math.max(1, photos.length)], where);
    if (comp === "ModaEstampa") {
      x.material = pick(s.material, ["print_cutout"], of("print_cutout")[0], where);
      const cut = x.material ? by.get(x.material) as Mat & { of?: string } : undefined;
      const tex = s.texture ? by.get(s.texture) : undefined;
      x.texture = tex && tex.kind === "detail" ? tex.file : (b.materials.find((m: Mat & { of?: string }) => m.kind === "detail" && cut?.of && m.of === cut.of) ?? of("detail")[0])?.file ?? null;
      if (!x.material) { adj.push(`${where}: sem recorte de estampa → ModaHero`); x.composition = "ModaHero"; x.material = photos[0]?.file ?? null; }
    }
    if (comp === "ModaColecao" || comp === "ModaComparar") {
      const items = (s.items ?? []).filter((f) => by.get(f)?.kind === "photo");
      x.items = items.length >= 2 ? items.slice(0, comp === "ModaComparar" ? 2 : 5) : photos.slice(0, comp === "ModaComparar" ? 2 : 5).map((m: Mat) => m.file);
      if (items.length < 2) adj.push(`${where}: itens inválidos → ${x.items.join(", ")}`);
      x.active = clamp(Math.round(s.active ?? 0), 0, Math.max(0, x.items.length - 1));
    }
    if (comp === "ModaFechamento") {
      x.material = s.material && by.get(s.material)?.kind === "photo" ? s.material : photos[0]?.file ?? null;
      x.texture = logo?.file ?? null;
      // A vitrine final alterna as outras cores na moldura (movimento com propósito no plano mais longo).
      x.items = [x.material, ...photos.map((m: Mat) => m.file).filter((f) => f !== x.material)].filter((f): f is string => Boolean(f)).slice(0, 4);
    }
    // Textos: curtos e quebrados para caber (a família ajusta o corpo; aqui só o número de linhas).
    if (x.title) x.title = comp === "ModaFechamento" ? wrapText(x.title.replace(/\n/g, " "), 13, 3) : comp === "CampAssinatura" || comp === "CampRevelacao" ? x.title.replace(/\n/g, " ").slice(0, 48) : x.title.includes("\n") ? x.title.split("\n").slice(0, 2).join("\n") : wrapText(x.title, 22, 2);
    if (x.eyebrow) x.eyebrow = x.eyebrow.slice(0, 24);
    if (x.action && x.action.length > 30) { adj.push(`${where}: ação longa (${x.action.length}) → encurtada`); x.action = x.action.slice(0, 30).replace(/\s+\S*$/, ""); }
    return x;
  });
  // O fecho é obrigatório e é o último (o da biblioteca permitida: assinatura de campanha ou fecho comercial).
  const isClose = (c: FamilyScene) => c === "ModaFechamento" || c === "CampAssinatura";
  const closeIdx = scenes.findIndex((s) => isClose(s.composition));
  if (closeIdx === -1 || closeIdx !== scenes.length - 1) {
    const kind: FamilyScene = allowed.includes("CampAssinatura") ? "CampAssinatura" : "ModaFechamento";
    adj.push(`fecho comercial ausente ou fora do fim → ${kind} no fim`);
    const close = closeIdx >= 0 ? scenes.splice(closeIdx, 1)[0]! : { ...scenes.at(-1)!, composition: kind, title: kind === "CampAssinatura" ? (plan.cta || b.idea.cta) : wrapText(plan.cta || b.idea.cta, 13, 3), material: photos[0]?.file ?? null, texture: logo?.file ?? null, items: photos.slice(0, 3).map((m: Mat) => m.file), action: b.idea.cta.slice(0, 28) };
    if (closeIdx === -1) scenes = scenes.slice(0, -1);
    scenes.push(close);
  }
  return { plan: { ...plan, scenes }, adjustments: adj };
}

const q = (v: string) => JSON.stringify(v);
// Saída que a próxima entrada pede: por baixo de uma máscara a cena anterior continua visível (zoom-through suave).
const exitFor = (next: Transition | undefined): string => (next === "zoom-through" ? "zoom-through" : next === "mask-up" || next === "mask-left" ? "hold" : next === "push-up" ? "push-up" : next === "push-left" || next === "slide-over" ? "push-left" : "cut");

/** Plano → composição Remotion (só composições da família + Shot; tempos do SCENE_TIMES). */
export function planToCode(plan: FamilyPlan, materials: readonly { file: string; label?: string }[] = []): string {
  const byLabel = new Map(materials.map((m) => [m.file, m.label]));
  const used = [...new Set(plan.scenes.map((s) => s.composition))];
  const n = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  const prop = (k: string, v: unknown) => (v === undefined || v === null || v === "" ? "" : ` ${k}={${typeof v === "string" ? q(v) : JSON.stringify(v)}}`);
  const body = plan.scenes.map((s, i) => {
    const next = plan.scenes[i + 1]?.enter;
    const shot = `<Shot start={T(${i}).start} end={T(${i}).end}${s.enter !== "cut" ? ` enter="${s.enter}"` : ""}${next && exitFor(next) !== "cut" ? ` exit="${exitFor(next)}"` : ""}>`;
    let el = "";
    const it = n(s.intensity);
    if (s.composition === "ModaDetalhe") el = `<ModaDetalhe src=${q(s.material ?? "")}${prop("eyebrow", s.eyebrow)} title={${q(s.title ?? "")}}${prop("zoom", n(s.zoom))}${n(s.focusX) !== undefined && n(s.focusY) !== undefined ? ` focusIn={{ x: ${n(s.focusX)}, y: ${n(s.focusY)} }}` : ""}${prop("pullTo", s.pullTo)}${prop("intensity", it)} />`;
    if (s.composition === "ModaHero") el = `<ModaHero src=${q(s.material ?? "")}${prop("eyebrow", s.eyebrow)} title={${q(s.title ?? "")}}${prop("side", s.side)}${prop("scale", n(s.scale))}${prop("intensity", it)} />`;
    if (s.composition === "ModaEstampa") el = `<ModaEstampa cutout=${q(s.material ?? "")}${prop("texture", s.texture)}${prop("eyebrow", s.eyebrow)}${prop("caption", s.title)}${prop("intensity", it)} />`;
    const colorOf = (f: string) => { const label = String(byLabel.get(f) ?? ""); const head = label.split(" — ")[0] ?? ""; return head.replace(/^camiset[ao]\s+/i, "").trim(); };
    if (s.composition === "ModaColecao") el = `<ModaColecao items={${JSON.stringify(s.items)}} labels={${JSON.stringify(s.items.map(colorOf))}}${prop("active", n(s.active))}${prop("eyebrow", s.eyebrow)}${prop("title", s.title)}${prop("intensity", it)} />`;
    if (s.composition === "ModaComparar") el = `<ModaComparar a=${q(s.items[0] ?? "")} b=${q(s.items[1] ?? "")}${prop("title", s.title)} />`;
    const fi = n(s.focusX) !== undefined && n(s.focusY) !== undefined ? ` focusIn={{ x: ${n(s.focusX)}, y: ${n(s.focusY)} }}` : "";
    if (s.composition === "CampImpacto") el = `<CampImpacto src=${q(s.material ?? "")} words={${JSON.stringify(s.words ?? [])}}${fi}${prop("zoom", n(s.zoom))}${prop("move", s.move)}${prop("intensity", it)} />`;
    if (s.composition === "CampRevelacao") el = `<CampRevelacao src=${q(s.material ?? "")} title={${q(s.title ?? "")}}${prop("eyebrow", s.eyebrow)}${fi}${prop("fromZoom", n(s.zoom))}${prop("intensity", it)} />`;
    if (s.composition === "CampRitmo") el = `<CampRitmo items={${JSON.stringify(s.items)}} words={${JSON.stringify(s.words ?? [])}}${prop("intensity", it)} />`;
    if (s.composition === "CampManifesto") el = `<CampManifesto src=${q(s.material ?? "")} lines={${JSON.stringify(s.words ?? [])}}${prop("cutout", s.texture)}${prop("eyebrow", s.eyebrow)}${fi}${prop("intensity", it)} />`;
    if (s.composition === "CampAssinatura") el = `<CampAssinatura logo=${q(s.texture ?? "")} items={${JSON.stringify(s.items)}} tagline={${q(s.title ?? "")}} cta={${q(s.action ?? "")}}${prop("intensity", it)} />`;
    if (s.composition === "ModaFechamento") el = `<ModaFechamento logo=${q(s.texture ?? "")}${prop("product", s.material)}${s.items.length > 1 ? ` products={${JSON.stringify(s.items)}}` : ""}${prop("eyebrow", s.eyebrow)} cta={${q(s.title ?? "")}}${prop("action", s.action)} />`;
    return `    {/* cena ${i + 1} — ${s.composition}: ${s.why.replace(/\*\//g, "").slice(0, 140)} */}\n    ${shot}\n      ${el}\n    </Shot>`;
  }).join("\n");
  return `// GERADO PELO SISTEMA a partir do PLANO DE CENAS da IA (bibliotecas homologadas "Produtos e moda" e "Campanha"). Conceito: ${plan.concept.replace(/\n/g, " ").slice(0, 200)}
import React from "react";
import { AbsoluteFill } from "remotion";
import { SCENE_TIMES, DURATION_SECONDS } from "../lib/vorix/timing";
import { Shot } from "../lib/vorix/recipes";
${used.filter((u) => !u.startsWith("Camp")).length ? `import { ${used.filter((u) => !u.startsWith("Camp")).join(", ")} } from "../lib/vorix/families/moda";\n` : ""}${used.filter((u) => u.startsWith("Camp")).length ? `import { ${used.filter((u) => u.startsWith("Camp")).join(", ")} } from "../lib/vorix/families/campanha";\n` : ""}
export const DURATION_IN_FRAMES = Math.round(DURATION_SECONDS * 30);
const T = (i: number) => SCENE_TIMES[Math.min(i, SCENE_TIMES.length - 1)]!;

export const Video: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: "#0A0A0A" }}>
${body}
  </AbsoluteFill>
);
`;
}

/** Plano → saída no formato do orquestrador (arquivos, copy, direção por plano, componentes, música). */
export function planToOutput(plan: FamilyPlan, adjustments: readonly string[], materials: readonly { file: string; label?: string }[] = []): ProgrammaticOutput {
  const shots: ShotDirection[] = plan.scenes.map((s) => ({
    intent: s.why, hero: s.material ?? s.items.join(", "), start: s.enter, progression: s.motion, camera: s.composition, elements: s.composition,
    typography: [s.eyebrow, s.title].filter(Boolean).join(" / "), enter: s.enter, exit: "", continuity: "", rhythm: `${s.seconds}s`, transition: s.enter, sound: s.voice, seconds: s.seconds,
  }));
  return {
    files: [{ path: "src/video/Video.tsx", content: planToCode(plan, materials) }],
    rationale: `PLANO DE CENAS — conceito: ${plan.concept}\nDireção de arte/motion: ${plan.artDirection}\n${plan.scenes.map((s, i) => `${i + 1}. ${s.composition} (${s.seconds}s, ${s.enter}): ${s.why}`).join("\n")}${adjustments.length ? `\nAjustes do sistema: ${adjustments.join("; ")}` : ""}`,
    critique: plan.critique,
    copy: { audience: "", pain: "", benefit: "", hook: plan.hook, cta: (plan.scenes.at(-1)?.composition === "CampAssinatura" ? plan.scenes.at(-1)?.action : plan.scenes.at(-1)?.title)?.replace(/\n/g, " ") ?? plan.cta, scenes: plan.scenes.map((s) => ({ voice: s.voice, headline: (s.title ?? "").replace(/\n/g, " ") })) },
    direction: { concept: plan.concept, shots },
    components: [...new Set(plan.scenes.map((s) => `${s.composition} (vorix/families/${s.composition.startsWith("Camp") ? "campanha" : "moda"})`))],
    skillsApplied: [],
    music: plan.music,
    familyPlan: plan,
  };
}
