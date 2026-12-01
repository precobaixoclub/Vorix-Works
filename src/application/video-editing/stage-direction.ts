/**
 * DIREÇÃO POR CAMADAS (Reestruturação F1, 29/11/2026) — a IA dirige o vídeo inteiro numa linha do tempo única
 * (Remotion/Spot), em vez de escolher uma de 10 cenas prontas e preencher campos de texto.
 *
 * Cada plano é uma COMPOSIÇÃO: fundo + camadas (mídia real com câmera sobre elementos MEDIDOS, tipografia com
 * fonte/peso/tamanho/posição/animação, formas gráficas) + movimento de câmera do quadro + transição. Os componentes
 * antigos do Spot (montagem da estampa, traço, faixas, variantes, assinatura…) continuam disponíveis como BASE de um
 * plano, combináveis com camadas por cima — não determinam o formato do vídeo.
 *
 * O que é decidido pela IA: composição, tipografia, posição, hierarquia, animação, transição, enquadramento e
 * progressão. O que o motor garante (stage-fit.ts): legibilidade no celular, área segura, contraste, fidelidade do
 * material (sem distorcer/recriar) e sincronia com a fala — corrigindo e registrando, sem vetar a ideia.
 */
import type { AdCopy } from "./ad-copy.js";

export type Box = { x: number; y: number; w: number; h: number };
export const STAGE_FONTS = {
  inter: { family: "Inter", character: "neutra, precisa, interface/tecnologia; ótima em pesos 400–800" },
  manrope: { family: "Manrope", character: "geométrica moderna, SaaS e serviços, amigável e clara" },
  space_grotesk: { family: "Space Grotesk", character: "técnica com personalidade, startups, dados" },
  archivo: { family: "Archivo", character: "grotesca de impacto (larguras de condensada a expandida), varejo e ofertas" },
  bricolage: { family: "Bricolage Grotesque", character: "contemporânea expressiva, publicidade jovem, títulos gigantes" },
  sora: { family: "Sora", character: "geométrica limpa e larga, tecnologia premium" },
  dm_sans: { family: "DM Sans", character: "sans discreta para apoio e legendas" },
  fraunces: { family: "Fraunces", character: "serifada suave e editorial, calor humano, moda autoral" },
  playfair: { family: "Playfair Display", character: "serifada de alto contraste, luxo e moda" },
  dm_serif: { family: "DM Serif Display", character: "serifada display elegante (só peso 400)" },
  barlow_condensed: { family: "Barlow Condensed", character: "condensada (só peso 700) — já usada em excesso nos vídeos anteriores; só como acento" },
} as const;
export type StageFontId = keyof typeof STAGE_FONTS;
export const STAGE_FONT_IDS = Object.keys(STAGE_FONTS) as StageFontId[];

export const STAGE_ANIMS = ["none", "lockup", "fade", "rise", "drop", "slide_left", "slide_right", "scale_up", "scale_down", "mask_up", "mask_down", "mask_left", "mask_right", "blur_in", "pop", "draw", "type"] as const;
export type StageAnim = (typeof STAGE_ANIMS)[number];
export const STAGE_TRANSITIONS = ["cut", "dissolve", "push_left", "push_up", "slide_over", "mask_wipe", "zoom_through", "color_wipe", "match", "whip"] as const;
export type StageTransition = (typeof STAGE_TRANSITIONS)[number];
export const STAGE_CAMERAS = ["still", "push", "pull", "pan_up", "pan_down", "pan_left", "pan_right", "track"] as const;
export const STAGE_FRAMES = ["none", "phone", "card", "circle", "window"] as const;
export const STAGE_SHAPES = ["rect", "circle", "line", "ring", "underline", "bracket", "glow", "arrow"] as const;
/** Componentes do Spot reutilizáveis como BASE de um plano (precisam de foto de produto analisada, exceto logo_resolve). */
export const STAGE_BASES = ["print_assemble", "trace_draw", "fullbleed", "macro", "bands", "variant_cycle", "editorial_split", "logo_resolve"] as const;
export type StageBase = (typeof STAGE_BASES)[number];

export type StageLayer = {
  kind: "text" | "media" | "shape";
  id: string;
  box: Box;
  // texto
  text: string | null; font: StageFontId | null; weight: number | null; size: number | null; case: "none" | "upper" | null;
  color: string | null; align: "left" | "center" | "right" | null; reveal: "block" | "line" | "word" | "letter" | "lead_zoom" | null;
  highlight: { words: string[]; style: "color" | "marker" | "underline" | "box" | "weight" } | null; plate: string | null;
  // mídia
  material: string | null; fit: "cover" | "contain" | null; frame: (typeof STAGE_FRAMES)[number] | null; focus: string[];
  camera: (typeof STAGE_CAMERAS)[number] | null; sourceStart: number | null; freeze: boolean | null; spotlight: boolean | null; conceal: string | null;
  /** Mídia: varredura com cantoneiras nos elementos em foco. */ annotate?: boolean | null;
  // forma
  shape: (typeof STAGE_SHAPES)[number] | null; target: string | null;
  // tempo
  enter: StageAnim; cue: string | null; exit: StageAnim | null; exitCue: string | null; depth: number;
  /** Tempo explícito (s desde o início do plano) quando não há fala para disparar: entrada e saída. */
  delay?: number | null; exitDelay?: number | null;
};
export type StageShot = {
  id: string;
  beat: string | null;
  /** Palavra da fala do beat em que o plano começa (null = começo do beat). Vários planos podem dividir um beat. */
  cue: string | null;
  seconds: number;
  background: { kind: "color" | "gradient" | "material_blur"; colors: string[]; material: string | null };
  base: { component: StageBase; materials: string[]; from: string | null; to: string | null } | null;
  layers: StageLayer[];
  camera: { move: "none" | "push" | "pull" | "drift_left" | "drift_right" | "rise"; amount: number };
  transitionIn: StageTransition;
  why: string;
};
export type StageConcept = { name: string; idea: string; structure: string; why: string };
export type StageDirection = {
  concepts: StageConcept[];
  chosen: number;
  selectionReason: string;
  typography: { display: StageFontId; text: StageFontId; why: string };
  shots: StageShot[];
  music: { mood: "elegant" | "energetic" | "warm" | "tech" | "minimal" | "cinematic"; bpm: number; why: string };
  /** Skills aplicadas e o que mudou por causa delas (evidência de uso). */
  skillsApplied?: { skill: string; how: string }[];
};

/** Material visto pela direção: elementos MEDIDOS (nome → região 0–1) e, em gravações, as paradas no tempo. */
export type StageMaterial = {
  id: string;
  kind: "screen_recording" | "screenshot" | "product_photo" | "photo" | "logo";
  label: string;
  width: number; height: number;
  durationSeconds?: number;
  /** Elementos por parada (gravação) ou um único conjunto (imagem). */
  stops: { at: number; elements: Record<string, Box> }[];
  /** Foto de produto analisada (estampa, tecido): habilita os componentes do Spot de produto. */
  analyzed?: boolean;
  /** Gravação: o que acontece e quando (digitação, clique, rolagem) — a direção escolhe o trecho certo. */
  actions?: { at: number; action: string; detail: string; until?: number }[];
};
export type StageBrand = { name: string; palette: { dark: string; light: string; accent: string; ink: string; extra?: string[] }; tone?: string; logoTone?: "light" | "dark" };

const str = { type: "string" } as const;
const nstr = { type: ["string", "null"] } as const;
const num = { type: "number" } as const;
const box = { type: "object", additionalProperties: false, required: ["x", "y", "w", "h"], properties: { x: num, y: num, w: num, h: num } };
const enumN = (values: readonly string[]) => ({ type: ["string", "null"], enum: [...values, null] });

export function stageDirectionSchema(materialIds: readonly string[], beatIds: readonly string[]) {
  const layer = {
    type: "object", additionalProperties: false,
    required: ["kind", "id", "box", "text", "font", "weight", "size", "case", "color", "align", "reveal", "highlight", "plate", "material", "fit", "frame", "focus", "camera", "sourceStart", "freeze", "spotlight", "conceal", "annotate", "shape", "target", "enter", "cue", "exit", "exitCue", "depth", "delay", "exitDelay"],
    properties: {
      kind: { type: "string", enum: ["text", "media", "shape"] }, id: str, box,
      text: nstr, font: enumN(STAGE_FONT_IDS), weight: { type: ["integer", "null"] }, size: { type: ["number", "null"] }, case: enumN(["none", "upper"]),
      color: nstr, align: enumN(["left", "center", "right"]), reveal: enumN(["block", "line", "word", "letter", "lead_zoom"]),
      highlight: { type: ["object", "null"], additionalProperties: false, required: ["words", "style"], properties: { words: { type: "array", maxItems: 3, items: str }, style: { type: "string", enum: ["color", "marker", "underline", "box", "weight"] } } },
      plate: nstr,
      material: enumN(materialIds), fit: enumN(["cover", "contain"]), frame: enumN(STAGE_FRAMES), focus: { type: "array", maxItems: 4, items: str },
      camera: enumN(STAGE_CAMERAS), sourceStart: { type: ["number", "null"] }, freeze: { type: ["boolean", "null"] }, spotlight: { type: ["boolean", "null"] }, conceal: nstr, annotate: { type: ["boolean", "null"] },
      shape: enumN(STAGE_SHAPES), target: nstr,
      enter: { type: "string", enum: [...STAGE_ANIMS] }, cue: nstr, exit: enumN(STAGE_ANIMS), exitCue: nstr, depth: num, delay: { type: ["number", "null"] }, exitDelay: { type: ["number", "null"] },
    },
  };
  const shot = {
    type: "object", additionalProperties: false,
    required: ["id", "beat", "cue", "seconds", "background", "base", "layers", "camera", "transitionIn", "why"],
    properties: {
      id: str, beat: enumN(beatIds), cue: nstr, seconds: num,
      background: { type: "object", additionalProperties: false, required: ["kind", "colors", "material"], properties: { kind: { type: "string", enum: ["color", "gradient", "material_blur"] }, colors: { type: "array", minItems: 1, maxItems: 3, items: str }, material: enumN(materialIds) } },
      base: { type: ["object", "null"], additionalProperties: false, required: ["component", "materials", "from", "to"], properties: { component: { type: "string", enum: [...STAGE_BASES] }, materials: { type: "array", maxItems: 3, items: str }, from: nstr, to: nstr } },
      layers: { type: "array", maxItems: 7, items: layer },
      camera: { type: "object", additionalProperties: false, required: ["move", "amount"], properties: { move: { type: "string", enum: ["none", "push", "pull", "drift_left", "drift_right", "rise"] }, amount: num } },
      transitionIn: { type: "string", enum: [...STAGE_TRANSITIONS] }, why: str,
    },
  };
  return {
    type: "object", additionalProperties: false, required: ["concepts", "chosen", "selectionReason", "typography", "shots", "music", "skillsApplied"],
    properties: {
      concepts: { type: "array", minItems: 3, maxItems: 3, items: { type: "object", additionalProperties: false, required: ["name", "idea", "structure", "why"], properties: { name: str, idea: str, structure: str, why: str } } },
      chosen: { type: "integer", minimum: 0, maximum: 2 }, selectionReason: str,
      typography: { type: "object", additionalProperties: false, required: ["display", "text", "why"], properties: { display: { type: "string", enum: STAGE_FONT_IDS }, text: { type: "string", enum: STAGE_FONT_IDS }, why: str } },
      shots: { type: "array", minItems: 4, maxItems: 14, items: shot },
      music: { type: "object", additionalProperties: false, required: ["mood", "bpm", "why"], properties: { mood: { type: "string", enum: ["elegant", "energetic", "warm", "tech", "minimal", "cinematic"] }, bpm: num, why: str } },
      skillsApplied: { type: "array", maxItems: 8, items: { type: "object", additionalProperties: false, required: ["skill", "how"], properties: { skill: str, how: str } } },
    },
  };
}

const fmtBox = (b: Box) => `x${b.x.toFixed(2)} y${b.y.toFixed(2)} w${b.w.toFixed(2)} h${b.h.toFixed(2)}`;
function materialLine(m: StageMaterial): string {
  const head = `- ${m.id} (${m.kind}, ${m.width}×${m.height}${m.durationSeconds ? `, ${m.durationSeconds.toFixed(1)} s` : ""}${m.analyzed ? ", estampa analisada" : ""}) ${m.label}`;
  const stops = m.stops.map((s) => `    ${m.durationSeconds ? `em ${s.at.toFixed(1)} s: ` : ""}${Object.entries(s.elements).map(([name, b]) => `${name} [${fmtBox(b)}]`).join("; ") || "(sem elementos medidos)"}`);
  const acts = m.actions?.length ? [`    ações na gravação: ${m.actions.map((a) => `${a.at.toFixed(1)} s ${a.action}${a.detail ? ` (${a.detail.slice(0, 30)})` : ""}`).join("; ")}`] : [];
  return [head, ...stops, ...acts].join("\n");
}

/** Princípios (F0) — extraídos de referências profissionais; orientam, não engessam. */
export const STAGE_PRINCIPLES = [
  "Uma ideia por plano e UM elemento dominante; o olho sabe para onde ir em 0,3 s.",
  "Os 2 primeiros segundos mostram a tensão ou o produto em ação — nada de logo, nada de quadro vazio.",
  "Tipografia é imagem: escala com contraste forte (título gigante + apoio pequeno), poucas palavras, quebra de linha intencional, alinhamento consistente por plano.",
  "Movimento sempre motivado: a câmera vai até a informação que a fala cita; a animação revela na ordem da leitura; nada se mexe só por mexer.",
  "Continuidade entre planos (match): o elemento que fecha um plano abre o próximo (mesma posição, cor ou forma) — corte vira fluxo.",
  "Ritmo variado: planos curtos de impacto alternados com um plano de respiro onde a prova é lida; o ritmo segue a fala e a trilha.",
  "Interface real ampliada até ficar legível (o celular inteiro só para localizar); destaque por luz/foco, não por caixas sobrepostas genéricas.",
  "Produto valorizado: escala, recorte, profundidade, luz; detalhe → peça inteira; nunca deformar ou recriar.",
  "Cor com função: a cor de destaque da marca marca a palavra/elemento que importa — não pinta tudo.",
  "Fechamento curto e firme: benefício + chamada + marca, sem repetir o gancho.",
];
/**
 * RECEITAS CONCRETAS (régua refeita com referências reais: demonstrações de SaaS como Stripe/Linear, comparadores de
 * preço, Reels de vestuário em tela cheia). Usadas pela direção e pela crítica visual — orientam, não engessam.
 */
export const STAGE_RECIPES = [
  "INTERFACE: o componente em foco ocupa 75–90% da largura e fica NÍTIDO; destaque por ELEVAÇÃO (spotlight=true faz o componente real sair da página como cartão flutuante, com sombra) — nunca escurecer a tela inteira; mostrar acontecendo (digitar → resultados → abrir → veredito); telas de carregamento nunca entram.",
  "INTERFACE: título e interface não disputam espaço — título grande (2–6 palavras) numa área limpa, em geral o terço superior; interface abaixo, grande. Uma promessa só no vídeo inteiro.",
  "MODA: produto em TELA CHEIA vertical, protagonista, sem moldura, cartão ou caixa atrás do texto; macro do detalhe → peça inteira com câmera lenta e contínua; em quiz/comparação as alternativas aparecem JUNTAS e grandes (lado a lado) ANTES da pergunta; texto mínimo e editorial; código de produto não é texto publicitário.",
  "ABERTURA: nos 2 primeiros segundos, a dor ou o produto concreto — não formas abstratas nem quadro vazio.",
  "ENCERRAMENTO: marca GRANDE e centralizada com a chamada, em fundo limpo da marca — nunca a logo pequena sobre uma tela cheia de informação, nunca fundo vazio sem composição.",
  "ESPAÇO: nada de grandes áreas vazias sem intenção; cada quadro tem um elemento dominante ocupando o espaço.",
];
/** O que o cliente já apontou como amador (avaliação humana) — evitar, com julgamento. */
export const STAGE_AVOID = [
  "aparência de apresentação de slides (cartela parada → corte → cartela parada)",
  "gravação de tela parada com caixa de texto por cima, sem direção de arte",
  "o mesmo esqueleto de sempre: cartela de abertura → tela → tela → cartela final",
  "tipografia condensada usada em tudo; caixa alta em todos os textos",
  "elemento cortado, texto ilegível no celular, excesso de elementos disputando atenção",
  "animação sem propósito; efeito no lugar de ideia",
];

export function stageDirectionPrompt(input: {
  brand: StageBrand; copy: AdCopy; materials: StageMaterial[]; targetSeconds: number; narration: boolean;
  approach?: string; recent?: string[]; correction?: string;
}): string {
  const { brand, copy } = input;
  const beats = copy.beats.map((b) => `- ${b.id} [${b.role}] voz: "${b.voice}" | tela: "${b.screen.headline}"${b.screen.support ? ` / "${b.screen.support}"` : ""}${b.screen.emphasis.length ? ` (ênfase: ${b.screen.emphasis.join(", ")})` : ""} | provar: ${b.shows}${b.material ? ` (${b.material})` : ""}`);
  return [
    `Você é diretor(a) de arte e motion designer sênior. Dirija um anúncio vertical 1080×1920 (~${input.targetSeconds} s) de ${brand.name}. Um motor (Remotion) executa EXATAMENTE a sua composição, plano a plano, numa linha do tempo única. Responda só o JSON.`,
    input.approach ? `\nABORDAGEM PEDIDA: ${input.approach}` : undefined,
    ``,
    `ESTRATÉGIA E TEXTOS (aprovados pelo redator — use estes textos de tela; pode quebrar em linhas/camadas, não reescreva o sentido):`,
    `Público: ${copy.audience} · Dor: ${copy.problem} · Benefício: ${copy.benefit} · Prova: ${copy.proof} · Diferencial: ${copy.differentiator}`,
    `Gancho escolhido: "${copy.hooks[copy.chosenHook]?.text ?? ""}"`,
    ...beats,
    `Chamada: voz "${copy.cta.voice}" | tela "${copy.cta.screen}"`,
    input.narration ? `A locução é contínua; cada plano começa na fala do seu beat (cue = palavra da fala do beat onde o plano entra, para dividir um beat em 2–3 planos). Texto entra quando a palavra é dita (cue da camada).` : `Sem narração: o tempo é seu (seconds) e o texto conta a história; dê tempo de leitura.`,
    ``,
    `MARCA: ${brand.name}${brand.tone ? ` · tom: ${brand.tone}` : ""} · cores: fundo escuro ${brand.palette.dark}, claro ${brand.palette.light}, destaque ${brand.palette.accent}, tinta ${brand.palette.ink}${brand.palette.extra?.length ? `, extras ${brand.palette.extra.join(", ")}` : ""}. Use só estas cores (e preto/branco). Logo oficial: material LOGO (nunca redesenhar).`,
    ``,
    `MATERIAL REAL (anexos na mesma ordem). Elementos MEDIDOS: região x,y,w,h em frações do quadro do material. Em gravações, cada parada diz quais elementos estão na tela naquele segundo — use sourceStart perto da parada.`,
    ...input.materials.map(materialLine),
    ``,
    `LINGUAGEM DO MOTOR`,
    `- Quadro: 1080×1920; box em frações (x,y,w,h). Áreas da interface do Reels a evitar para texto: topo 0–0,08, base 0,82–1, direita 0,90–1.`,
    `- Plano = background (color/gradient com cores da marca, ou material_blur de um material) + base opcional + layers (até 7) + camera do quadro (move + amount 0–1) + transitionIn.`,
    `- Camada text: text, font (${STAGE_FONT_IDS.join(", ")}), weight (100–900, se a fonte tiver), size em px (título 90–220, apoio 44–70; o motor garante o mínimo legível), case, color (hex da marca), align, reveal (block/line/word/letter, ou lead_zoom = a 1ª palavra domina o quadro e a frase se monta), material (se preenchido numa camada de TEXTO: texto-máscara, o material real aparece por dentro das letras — use letras grossas e grandes), highlight (palavras + estilo), plate (cor de placa atrás, ou null), enter/exit + cue/exitCue (palavra falada que dispara) ou delay/exitDelay (segundos desde o início do plano, para sequenciar sem fala), depth (0 fundo – 1 frente, para paralaxe).`,
    `- Camada media: material, box, fit, frame (none/phone/card/circle/window), focus (nomes de elementos medidos, em ordem: a câmera viaja por eles — use para ampliar a interface até ficar legível), camera, sourceStart (segundo da gravação; a gravação RODA a partir dali — digitação, rolagem e resultados acontecem de verdade), freeze (congela o quadro), spotlight (o elemento em foco sai da página como cartão flutuante, com sombra; a página fica levemente desfocada), conceal (elemento escondido por curiosidade, revelado em plano seguinte), annotate (varredura: linha de leitura desce e cantoneiras se encaixam em cada elemento do focus — 'o sistema está lendo a página'). Entrada "lockup" = encaixe de marca com freio.`,
    `  · camera: still = quadro FIXO no 1º foco (só para pausa curta de leitura); push = aproxima devagar do 1º foco; pull = abre do 1º foco para a tela; pan_* = desliza; track = viaja de foco em foco (2+ focos: do campo de busca aos resultados, da nota ao veredito). Em anúncio, a câmera quase sempre está indo para algum lugar.`,
    `- Câmera do QUADRO (shot.camera): push/pull/drift/rise com amount 0–1 movem todas as camadas com paralaxe por depth — dá vida a composições tipográficas.`,
    `- Camada shape: rect/circle/line/ring/underline/bracket/glow/arrow, color, target (id de camada ou nome de elemento medido para envolver/sublinhar/apontar), enter draw para traçar.`,
    `- base (opcional, componentes prontos do Spot, combináveis com camadas por cima): print_assemble (estampa monta-se), trace_draw (traço desenhado sobre a estampa), fullbleed/macro (foto com câmera de "from" para "to": full, print, chest, top, bottom, macro, detail), bands (faixas de variantes), variant_cycle (troca de cor), editorial_split (foto + texto editorial), logo_resolve (assinatura com logo). Os de produto exigem foto analisada.`,
    `- Transições: cut, dissolve, push_left, push_up, slide_over, mask_wipe, zoom_through, color_wipe, match (a câmera continua do elemento em que o plano anterior terminou), whip.`,
    ``,
    `PRINCÍPIOS (referências profissionais — orientam, não são regras fixas):`,
    ...STAGE_PRINCIPLES.map((p) => `- ${p}`),
    ``,
    `RECEITAS DE REFERÊNCIA (peças profissionais reais; a crítica visual vai cobrar estes pontos):`,
    ...STAGE_RECIPES.map((r) => `- ${r}`),
    `\nEVITAR (o cliente já reprovou isto):`,
    ...STAGE_AVOID.map((a) => `- ${a}`),
    input.recent?.length ? `\nESTRUTURAS RECENTES DESTA MARCA (não repita o mesmo esqueleto): ${input.recent.join(" | ")}` : undefined,
    ``,
    `ENTREGA: concepts = 3 conceitos de direção REALMENTE diferentes (estrutura, linguagem visual, ritmo), chosen = o mais forte para este público e esta prova, com o motivo. typography = par de fontes do vídeo inteiro (display para títulos, text para apoio) e por quê. shots = o conceito escolhido, plano a plano, com why (a função narrativa/comercial de cada recurso). music = clima e andamento.`,
    input.correction ? `\nCORREÇÃO OBRIGATÓRIA (a versão anterior tinha estes defeitos): ${input.correction}` : undefined,
  ].filter((line) => line !== undefined && line !== null).join("\n");
}

const HEX = /^#[0-9a-f]{6}$/i;
const nw = (w: string) => w.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Defeitos OBJETIVOS (executabilidade, fidelidade, verdade) — vazio = o motor executa. Gosto não é verificado aqui. */
export function stageDirectionIssues(d: StageDirection, ctx: { brand: StageBrand; copy: AdCopy; materials: StageMaterial[]; narration: boolean }): string[] {
  const issues: string[] = [];
  const mats = new Map(ctx.materials.map((m) => [m.id, m]));
  const colors = new Set([ctx.brand.palette.dark, ctx.brand.palette.light, ctx.brand.palette.accent, ctx.brand.palette.ink, ...(ctx.brand.palette.extra ?? []), "#000000", "#ffffff"].map((c) => c.toLowerCase()));
  const beatOf = new Map(ctx.copy.beats.map((b) => [b.id, b]));
  // Palavras permitidas na tela: textos do redator, chamada, marca, site.
  const allowed = new Set([...ctx.copy.beats.flatMap((b) => [b.screen.headline, b.screen.support ?? ""]), ctx.copy.cta.screen, ctx.brand.name].join(" ").split(/\s+/).map(nw).filter(Boolean));
  if (d.chosen < 0 || d.chosen >= d.concepts.length) issues.push("conceito escolhido inválido");
  if (!d.shots.length) issues.push("sem planos");
  for (const [i, s] of d.shots.entries()) {
    const n = `plano ${i + 1}`;
    if (s.beat && !beatOf.has(s.beat)) issues.push(`${n}: beat ${s.beat} não existe`);
    if (ctx.narration && s.cue && s.beat && !beatOf.get(s.beat)!.voice.split(/\s+/).map(nw).includes(nw(s.cue.split(/\s+/)[0] ?? ""))) issues.push(`${n}: cue "${s.cue}" não é palavra da fala do beat ${s.beat}`);
    for (const c of s.background.colors) if (!HEX.test(c) || !colors.has(c.toLowerCase())) issues.push(`${n}: cor de fundo ${c} fora da paleta da marca`);
    if (s.background.kind === "material_blur" && (!s.background.material || !mats.has(s.background.material))) issues.push(`${n}: fundo material_blur sem material válido`);
    if (s.base) {
      for (const id of s.base.materials) {
        const m = mats.get(id);
        if (!m) issues.push(`${n}: base com material ${id} inexistente`);
        else if (s.base.component !== "logo_resolve" && !m.analyzed) issues.push(`${n}: ${s.base.component} exige foto de produto analisada (${id} não é)`);
      }
      if (s.base.component !== "logo_resolve" && !s.base.materials.length) issues.push(`${n}: base ${s.base.component} sem material`);
    }
    if (!s.base && !s.layers.length) issues.push(`${n}: plano vazio`);
    const ids = new Set(s.layers.map((l) => l.id));
    for (const l of s.layers) {
      const ln = `${n} camada ${l.id}`;
      if (!(l.box.w > 0 && l.box.h > 0)) issues.push(`${ln}: caixa sem tamanho`);
      if (l.color && (!HEX.test(l.color) || !colors.has(l.color.toLowerCase()))) issues.push(`${ln}: cor ${l.color} fora da paleta`);
      if (l.kind === "text") {
        if (!l.text?.trim()) { issues.push(`${ln}: texto vazio`); continue; }
        const invented = l.text.split(/\s+/).map(nw).filter((w) => w && !allowed.has(w));
        const unknown = invented.filter((w) => /\d/.test(w));
        if (invented.length > Math.max(1, Math.floor(l.text.split(/\s+/).length / 3))) issues.push(`${ln}: texto "${l.text.slice(0, 40)}" não vem do redator`);
        if (unknown.length) issues.push(`${ln}: número fora do texto aprovado`);
        if (!l.font) issues.push(`${ln}: sem fonte`);
        if (l.material && !mats.has(l.material)) issues.push(`${ln}: texto-máscara com material inexistente`);
        if (ctx.narration && l.cue && s.beat && beatOf.get(s.beat)?.voice && !beatOf.get(s.beat)!.voice.split(/\s+/).map(nw).includes(nw(l.cue.split(/\s+/)[0] ?? ""))) issues.push(`${ln}: cue "${l.cue}" não é dito no beat`);
      }
      if (l.kind === "media") {
        const m = l.material ? mats.get(l.material) : undefined;
        if (!m) { issues.push(`${ln}: material inexistente`); continue; }
        const stop = m.stops.length ? m.stops.reduce((best, x) => (Math.abs(x.at - (l.sourceStart ?? 0)) < Math.abs(best.at - (l.sourceStart ?? 0)) ? x : best)) : undefined;
        for (const f of [...l.focus, ...(l.conceal ? [l.conceal] : [])]) if (!stop?.elements[f]) issues.push(`${ln}: elemento "${f}" não está medido em ${m.id}${m.durationSeconds ? ` perto de ${l.sourceStart ?? 0}s` : ""}`);
        if (m.durationSeconds && l.sourceStart != null && (l.sourceStart < 0 || l.sourceStart > m.durationSeconds)) issues.push(`${ln}: sourceStart fora da gravação`);
      }
      if (l.kind === "shape" && l.target && !ids.has(l.target)) {
        const anyMedia = s.layers.find((x) => x.kind === "media");
        const m = anyMedia?.material ? mats.get(anyMedia.material) : undefined;
        if (!m || !m.stops.some((st) => st.elements[l.target!])) issues.push(`${ln}: alvo "${l.target}" não existe`);
      }
    }
  }
  // O material que o redator escolheu como prova de um trecho precisa aparecer nos planos daquele trecho.
  for (const b of ctx.copy.beats) {
    if (!b.material || !mats.has(b.material) || b.role === "cta") continue; // a chamada pode ser só tipográfica + logo
    const shots = d.shots.filter((s) => s.beat === b.id);
    if (!shots.length) continue;
    const shown = shots.some((s) => s.base?.materials.includes(b.material!) || s.background.material === b.material || s.layers.some((l) => l.material === b.material));
    if (!shown) issues.push(`trecho ${b.id}: a prova ${b.material} não aparece nos planos desse trecho`);
  }
  const last = d.shots.at(-1);
  if (last && !(last.base?.component === "logo_resolve" || last.layers.some((l) => l.kind === "media" && l.material === "LOGO"))) issues.push("o último plano precisa assinar com o logo oficial");
  return [...new Set(issues)];
}
