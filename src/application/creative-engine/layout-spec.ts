/**
 * COMPOSIÇÃO LIVRE (08/12/2026). Prova VWX-028b (a72b2dda): o Diretor pediu a tela real "numa coluna alta à direita" e,
 * na reformulação, "sem cenário fotográfico"; o compositor do arquétipo `software_scene` pôs a janela LARGA no RODAPÉ
 * sobre uma foto gerada — sempre, porque a posição era fixa no código. O Diretor só escolhia o NOME do molde (19
 * arquétipos) e uma região da captura; o resto era decidido pelo molde. Conceito 3/10, nenhuma peça aprovada.
 *
 * Agora o Diretor DESENHA a composição numa especificação estruturada — fundo (foto gerada, superfície da marca, cor
 * sólida), e cada elemento com posição, tamanho, camada, alinhamento, corpo e cor: título, apoio, chamada, logo, tela
 * real (qual captura, qual trecho, qual moldura, o que precisa aparecer), produto (recortado ou emoldurado), formas
 * gráficas e rótulos —, o ponto focal e as sobreposições intencionais. Este módulo (puro) confere a especificação ANTES
 * de qualquer geração: limites do quadro, margem segura, legibilidade da tela na caixa pedida, concorrência com o ponto
 * focal e sobreposição não declarada. O renderizador executa exatamente o que passou (free-composition.ts +
 * codex-social-render.mjs). Os arquétipos continuam como ferramentas (carrossel, refação, sem Diretor), não como limite.
 *
 * Genérico: nenhuma marca, pauta ou posição fixa. Unidades: px do quadro 1080×1350; região da captura em frações 0..1.
 */

export const LAYOUT_CANVAS = { width: 1080, height: 1350 } as const;
/** Margem segura do texto e da logo (px). Telas, produtos, fotos e formas podem sangrar até a borda. */
export const SAFE_MARGIN = 40;
/** Altura de linha de texto da interface (px CSS) e o mínimo legível na arte (ver compositions.ts). */
export const UI_TEXT_CSS_PX = 13;
export const MIN_INTERFACE_TEXT_PX = 12.5;
/** Barra da janela de navegador desenhada pela moldura "browser". */
export const BROWSER_BAR = 40;

export type Box = { x: number; y: number; w: number; h: number };
export type LayoutRole = "headline" | "support" | "cta" | "logo" | "interface" | "product" | "shape" | "label";
export type LayoutColor = "auto" | "foreground" | "accent" | "primary" | "inverse" | "muted";
export type LayoutElement = {
  id: string;
  role: LayoutRole;
  rect: Box;
  layer: number;
  align: "left" | "center" | "right";
  /** Corpo do texto (px). 0 = o maior que couber na caixa. */
  size: number;
  color: LayoutColor;
  /** Interface: chave da tela (S1…) → id da captura. Produto: chave da foto (P1…) → id da foto. */
  source?: string;
  sourceKey?: string;
  /** Trecho da captura (frações 0..1). Ausente = a página inteira a partir do topo. */
  region?: Box;
  /** "circle" = lupa: o trecho num círculo (detalhe ampliado que prova o benefício). */
  frame: "browser" | "card" | "phone" | "circle" | "none";
  /** Textos da interface que precisam aparecer no trecho (conferidos por OCR na captura real). */
  mustShow: string[];
  shape: "rect" | "rounded" | "circle" | "line" | "none";
  opacity: number;
  /** Rótulo: texto curto do Diretor (conferido como o texto da peça: nada de número/promessa fora da pauta). */
  text?: string;
  treatment: "cutout" | "framed" | "none";
  // ---- RECURSOS DE DIREÇÃO DE ARTE (09/12/2026, prova 028c: "parece apresentação de sistema, não publicidade") — todos
  // opcionais; o Diretor usa quando servem ao conceito. Nenhum é obrigatório nem vira molde.
  /** Tela/produto em perspectiva (girada para a esquerda ou direita, com profundidade). */
  tilt?: "none" | "left" | "right";
  /** Rotação no plano (graus, −15..15) de tela, produto ou forma — ângulo dinâmico. */
  rotate?: number;
  /** Estilo do texto: "tight" (entrelinha e espaçamento apertados, título como imagem), "caps" (caixa alta espaçada),
   * "pill" (texto dentro de uma pílula na cor da marca — chamada/etiqueta), "marker" (faixa de marca-texto atrás). */
  style?: "plain" | "tight" | "caps" | "pill" | "marker";
  /** Rótulo-anotação: ponto do quadro (px) para onde o rótulo aponta com um fio (o detalhe que prova o benefício). */
  pointTo?: { x: number; y: number };
  /** Forma: "solid", "gradient" (degradê até transparente), "glow" (luz difusa), "outline" (contorno). */
  fill?: "solid" | "gradient" | "glow" | "outline";
};
export type LayoutBackground = {
  kind: "photo" | "brand" | "solid" | "gradient";
  tone: "dark" | "light";
  /** Onde a fotografia gerada entra no quadro (só com kind "photo"). */
  photo?: Box;
  /** O que a fotografia mostra (vai para o gerador) e onde o assunto dela deve ficar no QUADRO. */
  subject?: string;
  subjectArea?: Box;
};
export type LayoutSpec = {
  background: LayoutBackground;
  elements: LayoutElement[];
  /** Id do elemento principal ("photo" = o assunto da fotografia). */
  focal: string;
  overlaps: Array<{ a: string; b: string; reason: string }>;
  /** Tratamento atrás do texto que fica sobre a foto: nenhum, véu suave ou painel sólido. */
  scrim: "none" | "soft" | "panel";
  rationale: string;
};

/** `shift` (px do quadro): deslocamento medido que resolve o problema sozinho (ajuste determinístico no piloto, sem modelo). */
export type LayoutIssue = { code: LayoutIssueCode; element?: string; message: string; blocking: boolean; shift?: { dx: number; dy: number } };
export type LayoutIssueCode =
  | "LAYOUT_MISSING" | "SOURCE_UNKNOWN" | "MISSING_HEADLINE" | "MISSING_INTERFACE" | "OUT_OF_CANVAS" | "TOO_SMALL"
  | "OVERLAP" | "FOCAL_COMPETITION" | "INTERFACE_ILLEGIBLE" | "INTERFACE_TRIMMED" | "TEXT_OVERFLOW" | "LABEL_REJECTED"
  | "MUST_SHOW_ABSENT" | "MUST_SHOW_UNCONFIRMED" | "MUST_SHOW_OFF_CANVAS" | "PHOTO_MISSING_AREA";

// ------------------------------------------------------------------------------------------------ schema do Diretor

const box = { type: "object", additionalProperties: false, required: ["x", "y", "w", "h"], properties: { x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" } } } as const;

/** Schema ESTRITO (todas as chaves obrigatórias; "", 0 e "none" no lugar de ausente). */
export const layoutSpecSchema = {
  type: "object", additionalProperties: false, required: ["background", "elements", "focal", "overlaps", "scrim", "rationale"],
  properties: {
    background: {
      type: "object", additionalProperties: false, required: ["kind", "tone", "photo", "subject", "subjectArea"],
      properties: { kind: { type: "string", enum: ["photo", "brand", "solid", "gradient"] }, tone: { type: "string", enum: ["dark", "light"] }, photo: box, subject: { type: "string" }, subjectArea: box },
    },
    elements: {
      type: "array", items: {
        type: "object", additionalProperties: false,
        required: ["id", "role", "rect", "layer", "align", "size", "color", "source", "region", "frame", "mustShow", "shape", "opacity", "text", "treatment", "tilt", "rotate", "style", "pointTo", "fill"],
        properties: {
          id: { type: "string" }, role: { type: "string", enum: ["headline", "support", "cta", "logo", "interface", "product", "shape", "label"] },
          rect: box, layer: { type: "integer" }, align: { type: "string", enum: ["left", "center", "right"] }, size: { type: "integer" },
          color: { type: "string", enum: ["auto", "foreground", "accent", "primary", "inverse", "muted"] }, source: { type: "string" }, region: box,
          frame: { type: "string", enum: ["browser", "card", "phone", "circle", "none"] }, mustShow: { type: "array", items: { type: "string" } },
          shape: { type: "string", enum: ["rect", "rounded", "circle", "line", "none"] }, opacity: { type: "number" }, text: { type: "string" },
          treatment: { type: "string", enum: ["cutout", "framed", "none"] },
          tilt: { type: "string", enum: ["none", "left", "right"] }, rotate: { type: "number" },
          style: { type: "string", enum: ["plain", "tight", "caps", "pill", "marker"] },
          pointTo: { type: "object", additionalProperties: false, required: ["x", "y"], properties: { x: { type: "number" }, y: { type: "number" } } },
          fill: { type: "string", enum: ["solid", "gradient", "glow", "outline"] },
        },
      },
    },
    focal: { type: "string" },
    overlaps: { type: "array", items: { type: "object", additionalProperties: false, required: ["a", "b", "reason"], properties: { a: { type: "string" }, b: { type: "string" }, reason: { type: "string" } } } },
    scrim: { type: "string", enum: ["none", "soft", "panel"] },
    rationale: { type: "string" },
  },
} as const;

export type LayoutScreen = { key: string; id: string; width?: number; height?: number; devicePixelRatio?: number; form?: "desktop" | "mobile"; label?: string };
export type LayoutProduct = { key: string; id: string; label?: string };

/** Linhas do pedido ao Diretor: a composição é dele, executada exatamente; o que existe e as regras físicas. */
export function layoutBriefLines(input: { screens?: readonly LayoutScreen[]; products?: readonly LayoutProduct[]; hasCta?: boolean }): string[] {
  const screens = input.screens ?? [];
  const products = input.products ?? [];
  return [
    `COMPOSIÇÃO (em layout, decisão sua — o compositor EXECUTA exatamente o que você desenhar; nada de molde fixo): quadro 1080×1350 px (x da esquerda, y do topo). background.kind: "photo" (fotografia gerada para esta peça, só na área background.photo; w = 0 = quadro inteiro), "brand" (superfície da marca com luz suave), "solid" (cor lisa da marca) ou "gradient"; background.tone "dark"/"light" = a superfície do quadro. Com foto: background.subject = o que ela mostra e subjectArea = onde o assunto fica no quadro (o resto da foto fica calmo onde entram texto e tela). Sem foto nenhuma imagem é gerada.`,
    `elements (cada um com id único, rect {x,y,w,h} em px, layer = ordem de empilhamento): "headline" (obrigatório), "support" e "cta" (o texto da peça; ${input.hasCta ? "a chamada da pauta precisa aparecer" : "cta opcional"}), "logo" (uma; a logo oficial cabe dentro do rect, alinhada por align), "interface" (tela real: source = S1, S2…; region = trecho da captura em frações 0..1 — o compositor ajusta o trecho à proporção da caixa SEM cortar o que você pediu; frame = "browser" (janela com barra), "card" (recorte com cantos e sombra), "phone" (celular) ou "none"; mustShow = textos EXATOS que aparecem na captura e precisam estar visíveis — conferidos por leitura da captura), ${products.length ? `"product" (foto real do produto: source = P1…; treatment "cutout" recortado ou "framed" emoldurado), ` : ""}"shape" (forma gráfica da marca: shape, color, opacity) e "label" (rótulo curto em text, sem número nem promessa fora da pauta). align, size (corpo do texto em px; 0 = o maior que couber), color ("auto" escolhe o tom legível sobre o fundo; "accent"/"primary" = cores da marca; "inverse"; "muted"). Campos que não se aplicam: "" , 0, "none", region {0,0,0,0}.`,
    `REGRAS FÍSICAS (o sistema confere ANTES de gerar e devolve para você corrigir): texto e logo dentro de ${SAFE_MARGIN} px da borda; texto que não cabe na caixa no corpo mínimo é recusado; menor lado de cada caixa: tela/produto ≥ 80 px, texto ≥ 18 px, logo ≥ 24 px (trecho fino e largo de tela pede caixa larga na mesma proporção); a tela só é legível se o texto dela ficar com ≥ ${MIN_INTERFACE_TEXT_PX} px na arte — a largura máxima do trecho é ≈ (largura da caixa × ${UI_TEXT_CSS_PX} ÷ ${MIN_INTERFACE_TEXT_PX}) px da captura (ex.: caixa de 600 px mostra até ~${Math.floor((600 * UI_TEXT_CSS_PX) / MIN_INTERFACE_TEXT_PX)} px de largura da captura); texto sobre tela, produto, logo ou outro texto só se declarado em overlaps com o motivo; focal = id do elemento principal (ou "photo") — nenhum outro elemento visual pode ficar maior que ele; scrim = tratamento atrás do texto sobre foto ("none", "soft", "panel").`,
    ...(screens.length ? [`TAMANHO E VIABILIDADE DAS TELAS (px da captura; legibilidade = texto da tela ≥ ${MIN_INTERFACE_TEXT_PX} px na arte; perspectiva tira ~14%) — planeje caixa e trecho com estas medidas ANTES de compor:`, ...screenFeasibilityLines(screens).map((line) => `- ${line}`), ...screens.filter((item) => !item.width || !item.height).map((item) => `- ${item.key} tamanho desconhecido`)] : []),
    ...(products.length ? [`FOTOS DE PRODUTO DISPONÍVEIS: ${products.map((item) => `${item.key} = ${item.label ?? item.id}`).join("; ")}.`] : []),
    `RECURSOS DE DIREÇÃO DE ARTE (opcionais, por elemento): tela e produto podem SANGRAR (rect passando da borda do quadro — o que sai fica cortado; mantenha dentro o que precisa ser lido), tilt "left"/"right" (perspectiva com profundidade), rotate (−15 a 15 graus), frame "circle" (lupa: um detalhe da tela ampliado num círculo, em geral uma 2ª interface da mesma tela com region menor); texto com style "tight" (título como imagem: entrelinha e espaço apertados), "caps" (caixa alta espaçada), "pill" (texto numa pílula na cor da marca — chamada, etiqueta) ou "marker" (faixa de marca-texto atrás); label com pointTo {x,y} = fio do rótulo até o ponto do quadro que ele comenta (anotação que aponta o detalhe que prova o benefício; {0,0} = sem fio); shape com fill "gradient", "glow" (luz difusa da marca), "outline" ou "solid". Sem uso: tilt "none", rotate 0, style "plain", pointTo {0,0}, fill "solid".`,
    `Desenhe a composição que melhor conta ESTE conceito (assimetria, coluna, sangria, close, só tipografia, foto inteira…); o que você não puser em elements não aparece. Explique em layout.rationale como a composição serve à mensagem.`,
  ];
}

/**
 * DIREÇÃO DE ARTE PUBLICITÁRIA (09/12/2026). Prova 028c (65e306c9): composição livre executada à risca, revisão 8,6 —
 * e o cliente deu 6,7: "funcional, limpa e legível, mas parece apresentação de sistema, não publicidade de agência".
 * O Diretor desenhava título no topo + captura centralizada + faixa de rodapé, porque nada no pedido falava de ofício
 * de direção de arte. Princípios de agência (não moldes): o Diretor decide quando cada um serve.
 */
export function artDirectionLines(): string[] {
  return [
    `DIREÇÃO DE ARTE PUBLICITÁRIA — pense como diretor de arte de agência, não como quem monta um slide de apresentação do sistema:`,
    `- Um protagonista domina o quadro (escala é impacto): o elemento principal ocupa grande parte da peça e os secundários ficam claramente menores; três blocos do mesmo peso = nenhuma hierarquia.`,
    `- Tensão e profundidade em vez de pilha: sangria, sobreposição intencional (título encostando ou invadindo a tela de propósito), camadas, perspectiva, diagonal, close num detalhe. Alinhar tudo à esquerda em faixas empilhadas é o padrão de apresentação.`,
    `- Tipografia como imagem: título curto e grande, entrelinha apertada, contraste de peso e tamanho; o destaque de cor numa palavra que carrega a ideia.`,
    `- Espaço negativo é decisão: respiro em volta do protagonista; sobra sem função (coluna vazia, faixa morta) é desperdício.`,
    `- Mostre o benefício, não só o produto: o detalhe que cumpre a promessa ampliado ou em uso, ou o benefício traduzido em imagem (resultado, contraste, emoção). Anotação com fio é um recurso entre vários, não a fórmula da peça.`,
    `- Menos blocos, mais força: título, apoio, chamada e logo não precisam ser faixas separadas — título e apoio podem formar um bloco tipográfico só, a chamada pode ser selo ou assinatura junto ao logo; sem apoio quando imagem e título já dizem tudo.`,
    `- Integração: tela ou produto real dentro de uma atmosfera (luz, sombra, superfície, contexto de uso) quando a emoção ou o contexto vendem mais que o objeto sozinho.`,
    `- FOTO GERADA: gere quando ela traz o que os ativos reais não trazem (pessoa e emoção, uso real, ambiente, atmosfera, escala) e a peça fica claramente melhor; não gere quando a tela/produto real bem dirigido já é a peça mais forte. A decisão é pela comunicação, não pela economia.`,
    `- Antes de fechar, pergunte: no feed, isto parece um anúncio de agência ou um slide de onboarding? Se for slide, redesenhe. "Título no topo + captura no meio + faixa de rodapé" só quando for comprovadamente a melhor ideia — e diga por quê em layout.rationale.`,
  ];
}

// ------------------------------------------------------------------------------------------------ medidas da composição

/** Parte da caixa dentro do quadro. */
export function visibleBox(b: Box): Box {
  const x0 = Math.max(0, b.x), y0 = Math.max(0, b.y), x1 = Math.min(W, b.x + b.w), y1 = Math.min(H, b.y + b.h);
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

export type CompositionMetrics = {
  /** Área visível do protagonista (fração do quadro). */
  focalShare: number;
  /** Maior retângulo vazio (sem elemento nem foto), fração do quadro, e onde fica. */
  emptyShare: number;
  emptyZone?: string;
  bleed: boolean;
  depth: boolean;
  columns: boolean;
  /** Elementos empilhados em faixas, sem coluna, sangria nem profundidade (estrutura de apresentação). */
  stacked: boolean;
  /** Bordas esquerdas iguais na maioria dos elementos. */
  leftAligned: boolean;
  summary: string;
};

/**
 * MEDIDAS OBJETIVAS DA ESTRUTURA (sem IA): protagonista, vazio, sangria, profundidade, colunas, pilha. Não bloqueiam
 * nada — entram na revisão (régua objetiva ao lado do olhar) e na revisão de direção de arte do Diretor.
 */
export function compositionMetrics(spec: LayoutSpec): CompositionMetrics {
  const items = spec.elements.filter((item) => item.role !== "logo");
  const solid = items.filter((item) => item.role !== "shape");
  const focal = spec.focal === "photo" ? (spec.background.subjectArea ?? spec.background.photo) : spec.elements.find((item) => item.id === spec.focal)?.rect;
  const focalShare = focal ? Math.round((area(visibleBox(focal)) / (W * H)) * 100) / 100 : 0;
  // Vazio: grade de 40 px; marca o que tem elemento (formas incluídas) ou foto.
  const cell = 40, cols = Math.ceil(W / cell), rows = Math.ceil(H / cell);
  const used = Array.from({ length: rows }, () => new Array<boolean>(cols).fill(false));
  const mark = (b: Box) => { const v = visibleBox(b); for (let r = Math.floor(v.y / cell); r < Math.min(rows, Math.ceil((v.y + v.h) / cell)); r += 1) for (let c = Math.floor(v.x / cell); c < Math.min(cols, Math.ceil((v.x + v.w) / cell)); c += 1) used[r]![c] = true; };
  if (spec.background.kind === "photo" && spec.background.photo) mark(spec.background.photo);
  for (const item of spec.elements) if (!(item.role === "shape" && item.shape === "line")) mark(item.rect);
  let best = { a: 0, r0: 0, c0: 0, r1: 0, c1: 0 };
  const heights = new Array<number>(cols).fill(0);
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) heights[c] = used[r]![c] ? 0 : heights[c]! + 1;
    for (let c = 0; c < cols; c += 1) {
      let minH = Infinity;
      for (let k = c; k < cols && heights[k]! > 0; k += 1) {
        minH = Math.min(minH, heights[k]!);
        const a = minH * (k - c + 1);
        if (a > best.a) best = { a, r0: r - minH + 1, c0: c, r1: r, c1: k };
      }
    }
  }
  const emptyShare = Math.round(((best.a * cell * cell) / (W * H)) * 100) / 100;
  const emptyZone = best.a ? zone({ x: best.c0 * cell, y: best.r0 * cell, w: (best.c1 - best.c0 + 1) * cell, h: (best.r1 - best.r0 + 1) * cell }) : undefined;
  const bleed = items.some((item) => !isTextRole(item.role) && (item.rect.x < 0 || item.rect.y < 0 || item.rect.x + item.rect.w > W || item.rect.y + item.rect.h > H));
  const depth = items.some((item) => (item.tilt && item.tilt !== "none") || Math.abs(item.rotate ?? 0) >= 2 || item.frame === "circle")
    || spec.overlaps.some((o) => { const a = spec.elements.find((e) => e.id === o.a), b = spec.elements.find((e) => e.id === o.b); return Boolean(a && b && a.role !== "shape" && b.role !== "shape" && a.role !== "logo" && b.role !== "logo"); });
  const columns = solid.some((a, i) => solid.slice(i + 1).some((b) => {
    const v = Math.min(a.rect.y + a.rect.h, b.rect.y + b.rect.h) - Math.max(a.rect.y, b.rect.y);
    const hDisjoint = a.rect.x + a.rect.w <= b.rect.x + 8 || b.rect.x + b.rect.w <= a.rect.x + 8;
    return hDisjoint && v > 0.3 * Math.min(a.rect.h, b.rect.h);
  }));
  const lefts = solid.map((item) => Math.round(item.rect.x / 16));
  const mode = lefts.length ? Math.max(...lefts.map((value) => lefts.filter((other) => Math.abs(other - value) <= 1).length)) : 0;
  const leftAligned = solid.length >= 3 && mode >= Math.ceil(solid.length * 0.75);
  const stacked = !columns && !bleed && !depth;
  const parts = [
    `protagonista ${Math.round(focalShare * 100)}% do quadro`,
    stacked ? `estrutura em pilha (faixas umas sobre as outras, sem coluna, sangria nem profundidade)` : [columns ? "colunas" : "", bleed ? "sangria" : "", depth ? "profundidade/sobreposição" : ""].filter(Boolean).join(" + "),
    leftAligned ? "quase tudo alinhado na mesma margem esquerda" : "",
    emptyShare >= 0.06 ? `maior área vazia ${Math.round(emptyShare * 100)}% do quadro (${emptyZone})` : "sem área vazia relevante",
  ].filter(Boolean);
  return { focalShare, emptyShare, ...(emptyZone ? { emptyZone } : {}), bleed, depth, columns, stacked, leftAligned, summary: parts.join("; ") };
}

// ------------------------------------------------------------------------------------------------ conferência

const W = LAYOUT_CANVAS.width;
const H = LAYOUT_CANVAS.height;
const num = (value: unknown, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const cut = (value: unknown, max: number) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const TEXT_ROLES = new Set<LayoutRole>(["headline", "support", "cta", "label"]);
const VISUAL_ROLES = new Set<LayoutRole>(["interface", "product"]);
export const isTextRole = (role: LayoutRole) => TEXT_ROLES.has(role);

export function intersectionArea(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}
const area = (b: Box) => Math.max(0, b.w) * Math.max(0, b.h);

/** Menor lado aceito por papel (px do quadro): abaixo disso o elemento é recusado (TOO_SMALL). */
export const minSideFor = (role: LayoutRole) => (role === "shape" ? 2 : role === "logo" ? 24 : isTextRole(role) ? 18 : 80);
/** Parte de uma caixa coberta por outra acima da qual a sobreposição de texto/logo precisa ser declarada. */
export const OVERLAP_LIMIT = 0.04;
/** Fração da MENOR das duas caixas (partes visíveis) que as duas dividem — a mesma medida da regra OVERLAP. */
export function overlapShare(a: Box, b: Box): number {
  const va = visibleBox(a), vb = visibleBox(b);
  const smaller = Math.min(area(va), area(vb));
  return smaller > 0 ? intersectionArea(va, vb) / smaller : 0;
}
/** O par só pode se cobrir se declarado: texto ou logo envolvido (forma nunca conta). */
export const overlapGuarded = (a: { role: LayoutRole }, b: { role: LayoutRole }) =>
  a.role !== "shape" && b.role !== "shape" && (isTextRole(a.role) || isTextRole(b.role) || a.role === "logo" || b.role === "logo");

/** Caixa em px dentro do quadro (corta o que sai). */
function clampBox(raw: unknown): Box | undefined {
  const r = raw as Record<string, unknown> | undefined;
  if (!r) return undefined;
  let x = Math.round(num(r.x)), y = Math.round(num(r.y)), w = Math.round(num(r.w)), h = Math.round(num(r.h));
  if (w <= 0 || h <= 0) return undefined;
  const x1 = Math.min(W, x + w), y1 = Math.min(H, y + h);
  x = Math.max(0, x); y = Math.max(0, y);
  w = x1 - x; h = y1 - y;
  return w > 0 && h > 0 ? { x, y, w, h } : undefined;
}
/** Caixa que pode SANGRAR (passar da borda): mantida como pedida se ao menos 35% dela fica dentro do quadro. */
function bleedBox(raw: unknown): Box | undefined {
  const r = raw as Record<string, unknown> | undefined;
  if (!r) return undefined;
  const b = { x: Math.round(num(r.x)), y: Math.round(num(r.y)), w: Math.round(num(r.w)), h: Math.round(num(r.h)) };
  if (b.w <= 0 || b.h <= 0 || b.w > 3 * W || b.h > 3 * H) return undefined;
  const inside = area(visibleBox(b));
  if (inside < 0.35 * area(b)) return undefined;
  return b;
}
/** Região em frações 0..1 (w = 0 → ausente). */
function fractionBox(raw: unknown): Box | undefined {
  const r = raw as Record<string, unknown> | undefined;
  if (!r) return undefined;
  const c = (n: unknown) => Math.max(0, Math.min(1, num(n)));
  const x = c(r.x), y = c(r.y), w = Math.min(c(r.w), 1 - x), h = Math.min(c(r.h), 1 - y);
  return w > 0.02 && h > 0.02 ? { x, y, w, h } : undefined;
}

/** Move texto/logo para dentro da margem segura (sem encolher além do necessário). */
function insideSafe(rect: Box): Box {
  const x = Math.max(SAFE_MARGIN, Math.min(rect.x, W - SAFE_MARGIN - Math.min(rect.w, W - 2 * SAFE_MARGIN)));
  const y = Math.max(SAFE_MARGIN, Math.min(rect.y, H - SAFE_MARGIN - Math.min(rect.h, H - 2 * SAFE_MARGIN)));
  return { x, y, w: Math.min(rect.w, W - SAFE_MARGIN - x), h: Math.min(rect.h, H - SAFE_MARGIN - y) };
}

/** Área visível da tela dentro da caixa (a moldura "browser" usa a barra do alto; o celular, a borda). */
export function interfaceViewport(rect: Box, frame: LayoutElement["frame"]): Box {
  if (frame === "browser") return { x: rect.x, y: rect.y + BROWSER_BAR, w: rect.w, h: Math.max(1, rect.h - BROWSER_BAR) };
  if (frame === "phone") { const inset = Math.round(Math.min(rect.w, rect.h) * 0.036) + 2; return { x: rect.x + inset, y: rect.y + inset, w: rect.w - 2 * inset, h: rect.h - 2 * inset }; }
  return rect;
}

/**
 * Trecho da captura (px) que preenche a caixa SEM distorcer e SEM cortar o que o Diretor pediu: o menor recorte na
 * proporção da caixa que CONTÉM a região pedida, centrado nela e dentro da captura. Só quando a captura não tem
 * altura/largura para isso o trecho é aparado (registrado). Devolve também a altura do texto da interface na arte.
 */
export function fitInterfaceRegion(region: Box | undefined, capture: { width: number; height: number; devicePixelRatio?: number }, viewport: Box, options: { center?: boolean } = {}) {
  const cw = capture.width, ch = capture.height;
  const want = region ? { x: region.x * cw, y: region.y * ch, w: region.w * cw, h: region.h * ch } : { x: 0, y: 0, w: cw, h: ch };
  const aspect = viewport.h / viewport.w;
  // Contém a região: largura pela região ou pela altura dela na proporção da caixa (o que for maior).
  let w = Math.max(want.w, want.h / aspect);
  let h = w * aspect;
  let trimmed = false;
  if (w > cw) { w = cw; h = w * aspect; trimmed = trimmed || want.w > cw + 1; }
  if (h > ch) { h = ch; w = h / aspect; trimmed = true; }
  // Horizontal: centrado na região quando sobra largura; quando FALTA (caixa alta para uma captura larga), a partir do
  // começo da região — a leitura começa à esquerda (demo 08/12: centrado, o título "Escolhidos…" perdia o começo).
  // Vertical: a partir do TOPO da região (o começo do que importa sempre visível). Sem região: a página do topo.
  const x = Math.max(0, Math.min(cw - w, w >= want.w ? want.x + want.w / 2 - w / 2 : want.x));
  // Lente circular (09/12/2026): o círculo corta os cantos — o recorte fica CENTRADO no trecho pedido nos dois eixos.
  const y = region ? Math.max(0, Math.min(ch - h, options.center ? want.y + want.h / 2 - h / 2 : want.y)) : 0;
  const crop = { x: Math.round(x), y: Math.round(y), w: Math.round(Math.min(w, cw)), h: Math.round(Math.min(h, ch)) };
  const zoom = viewport.w / crop.w;
  const textPx = Math.round(UI_TEXT_CSS_PX * (capture.devicePixelRatio ?? 1) * zoom * 10) / 10;
  const lostShare = region ? 1 - intersectionArea(crop, want) / Math.max(1, area(want)) : 0;
  return { crop, zoom: Math.round(zoom * 1000) / 1000, textPx, trimmed: trimmed && lostShare > 0.05, lostShare: Math.round(lostShare * 100) / 100 };
}

/** Lado de trás da tela em perspectiva (tilt): fração da altura do lado da frente. */
export const TILT_SCALE = 0.86;

/** Fração máxima do trecho pedido que pode ficar fora do recorte antes de bloquear. */
export const MAX_REGION_LOSS = 0.25;

/**
 * Garante que o trecho da tela contém o que o Diretor exigiu (`mustShow`): amplia a região (frações) para incluir as
 * frases localizadas na captura. Devolve a nova região e o que ficou de fora (frase inexistente na captura).
 */
export function regionWithMustShow(region: Box | undefined, phrases: ReadonlyArray<{ text: string; box?: Box }>, capture: { width: number; height: number }): { region?: Box; missing: string[]; expanded: boolean } {
  const missing = phrases.filter((item) => !item.box).map((item) => item.text);
  const found = phrases.filter((item) => item.box).map((item) => item.box!);
  if (!found.length) return { ...(region ? { region } : {}), missing, expanded: false };
  const pad = 12;
  const px = region ? { x: region.x * capture.width, y: region.y * capture.height, w: region.w * capture.width, h: region.h * capture.height } : undefined;
  const all = [...(px ? [px] : []), ...found.map((b) => ({ x: b.x - pad, y: b.y - pad, w: b.w + 2 * pad, h: b.h + 2 * pad }))];
  const x0 = Math.max(0, Math.min(...all.map((b) => b.x))), y0 = Math.max(0, Math.min(...all.map((b) => b.y)));
  const x1 = Math.min(capture.width, Math.max(...all.map((b) => b.x + b.w))), y1 = Math.min(capture.height, Math.max(...all.map((b) => b.y + b.h)));
  const next = { x: x0 / capture.width, y: y0 / capture.height, w: (x1 - x0) / capture.width, h: (y1 - y0) / capture.height };
  const expanded = !px || x0 < px.x - 1 || y0 < px.y - 1 || x1 > px.x + px.w + 1 || y1 > px.y + px.h + 1;
  return { region: next, missing, expanded };
}

/** Maior largura de trecho (px da captura) legível numa caixa desta largura. */
export const maxLegibleRegionWidth = (viewportWidth: number, devicePixelRatio = 1) => Math.floor((viewportWidth * UI_TEXT_CSS_PX * devicePixelRatio) / MIN_INTERFACE_TEXT_PX);

export type SanitizeLayoutContext = {
  screens: readonly LayoutScreen[];
  products?: readonly LayoutProduct[];
  /** A peça precisa mostrar a tela real (contrato): sem elemento de interface → bloqueio. */
  requireInterface?: boolean;
  /** Chamada da pauta: sem elemento cta, o compositor a encaixa abaixo do último texto (registrado). */
  cta?: string;
  /** Conferência dos rótulos (mesma regra do texto da peça). */
  checkLabel?: (text: string) => string | undefined;
};

export type SanitizedLayout = { spec?: LayoutSpec; issues: LayoutIssue[]; adjustments: string[] };

/**
 * Como sair do TOO_SMALL (prova PBC-020, 07/12/2026: o editor recortou uma faixa cada vez mais fina — 560×64, depois
 * 480×56 — sem saber o mínimo). Tela com trecho conhecido: a caixa na proporção do trecho com o menor lado no mínimo.
 */
function tooSmallHint(role: LayoutRole, item: Record<string, unknown>, rect: Box, minSide: number, screens: ReadonlyMap<string, LayoutScreen>): string {
  if (role !== "interface") return "";
  const screen = screens.get(String(item.source ?? "").toUpperCase());
  const region = item.region as Box | undefined;
  if (!screen?.width || !screen.height || !region || !(region.w > 0) || !(region.h > 0)) return "";
  const ratio = (region.w * screen.width) / (region.h * screen.height);
  if (!(ratio > 0) || !Number.isFinite(ratio)) return "";
  const need = ratio >= 1 ? { w: Math.ceil(minSide * ratio), h: minSide } : { w: minSide, h: Math.ceil(minSide / ratio) };
  const fits = need.w <= W && need.h <= H;
  return ` — este trecho (proporção ${Math.round(ratio * 10) / 10}:1) pede caixa de ≥ ${need.w}×${need.h} px${fits ? "" : ", maior que o quadro"}; ou um trecho menos ${ratio >= 1 ? "fino (mais alto)" : "estreito (mais largo)"}`;
}

/**
 * VIABILIDADE DE CADA TELA (antes de compor): densidade, a menor caixa em que a captura inteira fica legível e quanto dela
 * cabe legível em caixas típicas. Medida pura (mesma conta de interfaceIssues), sem molde de posição.
 */
export function screenFeasibilityLines(screens: readonly LayoutScreen[]): string[] {
  // 08/12/2026 (contexto do Diretor): telas com o mesmo tamanho, densidade e forma têm as mesmas medidas — uma linha só.
  const groups = new Map<string, LayoutScreen[]>();
  for (const item of screens.filter((entry) => entry.width && entry.height)) {
    const id = `${item.width}x${item.height}@${item.devicePixelRatio ?? 1}:${item.form ?? ""}`;
    groups.set(id, [...(groups.get(id) ?? []), item]);
  }
  return [...groups.values()].map((list) => {
    const item = list[0]!;
    const dpr = item.devicePixelRatio ?? 1;
    const fullBox = Math.ceil((item.width! * MIN_INTERFACE_TEXT_PX) / (UI_TEXT_CSS_PX * dpr));
    const widths = [1080, 800, 540].map((box) => `caixa ${box} px → trecho até ${Math.min(item.width!, maxLegibleRegionWidth(box, dpr))} px (${Math.min(100, Math.round((maxLegibleRegionWidth(box, dpr) / item.width!) * 100))}%)`);
    return `${list.map((entry) => entry.key).join(", ")} ${item.width}×${item.height} px, densidade ${dpr}×${item.form === "mobile" ? ", celular" : ""}: inteira legível só numa caixa ≥ ${fullBox} px de largura${fullBox > W ? " (maior que o quadro: use um trecho)" : ""}; ${widths.join("; ")}.`;
  });
}

// ------------------------------------------------------------------------------------------------ tela real na peça

/**
 * CONTEÚDO DA CAPTURA (09/12/2026, RA-NOVA-2026-040b: a página inteira de computador foi espremida na tela do notebook —
 * texto 7,5 px, título do site cortado à direita). As palavras lidas por OCR (px do arquivo) viram LINHAS e BLOCOS
 * (parágrafo, título, botão): é com eles que o recorte da tela é escolhido sem cortar frase, botão ou informação essencial.
 * Puro (as palavras vêm do OCR do piloto); vale para qualquer empresa, qualquer captura.
 */
export type ScreenWord = { word: string; x: number; y: number; w: number; h: number };
export type ScreenLine = { box: Box; height: number; words: ScreenWord[] };
export type ScreenBlock = { box: Box; height: number; lines: ScreenLine[]; text: string };

const median = (values: number[]) => { const sorted = [...values].sort((a, b) => a - b); return sorted.length ? sorted[Math.floor(sorted.length / 2)]! : 0; };
const unionBox = (boxes: readonly Box[]): Box => {
  const x0 = Math.min(...boxes.map((b) => b.x)), y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w)), y1 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};
const gapX = (a: Box, b: Box) => Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w));

/** Linhas: palavras com o centro na mesma altura e vizinhas na horizontal (duas colunas na mesma altura = duas linhas). */
export function screenTextLines(words: readonly ScreenWord[]): ScreenLine[] {
  const valid = words.filter((item) => item && item.w > 0 && item.h > 0).sort((a, b) => a.x - b.x);
  const lines: ScreenLine[] = [];
  for (const word of valid) {
    const cy = word.y + word.h / 2;
    const line = lines.find((item) => {
      const lcy = item.box.y + item.box.h / 2;
      const ref = Math.max(item.height, word.h);
      // Mesma linha de base: o OCR descarta palavras curtas e números ("em", "2018,"), o que abre buracos na linha —
      // alinhadas de verdade (centro a ≤ 30% da altura) toleram um vão maior que palavras só na mesma faixa.
      const offset = Math.abs(lcy - cy);
      return offset <= ref * 0.5 && gapX(item.box, word) <= ref * (offset <= ref * 0.3 ? 8 : 2.5);
    });
    if (line) { line.words.push(word); line.box = unionBox(line.words); line.height = median(line.words.map((item) => item.h)); }
    else lines.push({ box: { x: word.x, y: word.y, w: word.w, h: word.h }, height: word.h, words: [word] });
  }
  return lines.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
}

/** Blocos: linhas seguidas, alinhadas e do mesmo corpo de letra (um título grande não se junta ao parágrafo abaixo dele). */
export function screenTextBlocks(lines: readonly ScreenLine[]): ScreenBlock[] {
  const blocks: ScreenBlock[] = [];
  for (const line of lines) {
    const block = blocks.find((item) => {
      const last = item.lines[item.lines.length - 1]!;
      // ESPAÇAMENTO DE LINHA (centro a centro) em relação à linha anterior: mesmo corpo (≥ 0,7) = parágrafo, até 2,6 alturas
      // (o próximo parágrafo tem mais espaço e não entra); corpo diferente (0,5–0,7: título de display, em que a linha só de
      // minúsculas mede menos que a com maiúsculas) só junta se for apertado (≤ 1,6 altura) — título e texto abaixo dele não.
      const ratio = Math.min(line.height, last.height) / Math.max(1, line.height, last.height);
      const pitch = (line.box.y + line.box.h / 2) - (last.box.y + last.box.h / 2);
      const tall = Math.max(last.height, line.height);
      // Com 2+ linhas, o próprio espaçamento do bloco é a régua (descendentes mudam a altura medida de uma linha curta).
      const own = item.lines.length >= 2 ? median(item.lines.slice(1).map((entry, index) => (entry.box.y + entry.box.h / 2) - (item.lines[index]!.box.y + item.lines[index]!.box.h / 2))) : 0;
      const limit = ratio >= 0.7 ? (own > 0 ? own * 1.3 : tall * 2.6) : Math.min(tall * 1.6, own > 0 ? own * 1.3 : Infinity);
      const overlapX = Math.min(item.box.x + item.box.w, line.box.x + line.box.w) - Math.max(item.box.x, line.box.x);
      return ratio >= 0.5 && overlapX > 0 && line.box.y >= last.box.y + last.box.h - line.height * 0.5 && pitch <= limit;
    });
    if (block) { block.lines.push(line); block.box = unionBox(block.lines.map((item) => item.box)); block.height = median(block.lines.map((item) => item.height)); }
    else blocks.push({ box: { ...line.box }, height: line.height, lines: [line], text: "" });
  }
  for (const block of blocks) block.text = block.lines.map((line) => line.words.map((item) => item.word).join(" ")).join(" ");
  return blocks;
}

export type ScreenInsertPlan = {
  ok: boolean;
  /** Motivo exato quando não dá para mostrar a tela corretamente (nada deve ser gasto/colado). */
  reason?: string;
  /** Trecho escolhido (px da captura) e em frações — a proporção é a da tela da peça. */
  crop: Box;
  region: Box;
  zoom: number;
  /** Texto da interface na arte pela régua do Quality Gate (UI_TEXT_CSS_PX × densidade × zoom). */
  textPx: number;
  /** Menor corpo MEDIDO (OCR) entre as linhas essenciais, na arte. */
  essentialTextPx?: number;
  essential: Array<{ text: string; box: Box; inside: boolean }>;
  essentialSource: "diretor" | "inferido" | "nenhum";
  /** Palavras fatiadas pela borda do trecho e blocos (frase, parágrafo, botão) que ficariam pela metade. */
  cut: string[];
  /** Todo o texto da interface na régua do Gate (true) ou só o essencial (false: o resto é demonstrativo). */
  fullyLegible: boolean;
  /** Menor largura de tela (px da arte) em que o essencial fica legível — o que o gerador precisa desenhar. */
  minViewportWidth: number;
  adjustments: string[];
};

/**
 * TELA REAL NA PEÇA (planejamento, antes de qualquer gasto e de novo na tela realmente desenhada): escolhe o trecho da
 * captura que cabe na tela da peça com o ESSENCIAL inteiro e legível, sem fatiar palavra nem deixar frase/botão pela metade.
 * Reaproveita a régua da composição livre (fitInterfaceRegion, maxLegibleRegionWidth, MIN_INTERFACE_TEXT_PX). Ordem:
 *  1. o trecho pedido pelo Diretor, se já é legível e não corta nada;
 *  2. o maior trecho com TODO o texto legível na régua do Gate que contém o essencial;
 *  3. o maior trecho em que o ESSENCIAL (medido por OCR) fica legível — o texto secundário vira demonstração da experiência;
 *  4. nenhum: `ok=false` com a largura de tela que o essencial exigiria (o gerador e o Diretor recebem esse número).
 * FINALIDADE (09/12/2026, RA-040c: a tela virou parede de texto e o rosto do noivo foi cortado): "prova" (a mensagem
 * afirma uma função que só a tela prova) segue a ordem acima; "demonstracao" (a tela mostra a aparência e a experiência)
 * troca 2 e 3 — o trecho MAIS AMPLO em que o essencial fica legível vence, e o resto demonstra. Em qualquer finalidade,
 * foto/imagem da captura (images) não é partida pela borda do trecho, como botão; foto de fundo da página inteira não conta.
 * O essencial vem das frases declaradas pelo Diretor (localizadas na captura); sem declaração, o bloco de maior corpo
 * dentro do trecho pedido (o título daquela seção). Nada é inventado: frase declarada e não encontrada → `ok=false`.
 */
type ScreenInsertInput = {
  capture: { width: number; height: number; devicePixelRatio?: number };
  viewport: { w: number; h: number };
  region?: Box;
  essential?: ReadonlyArray<{ text: string; box?: Box }>;
  words?: readonly ScreenWord[];
  /** Controles da interface (botões, selos, campos) achados pelos pixels: nunca partidos pela borda do trecho. */
  elements?: readonly Box[];
  /** Fotos/imagens da captura (imgtool imageRegions): nunca partidas pela borda do trecho. */
  images?: readonly Box[];
  /** Finalidade da tela na peça (decisão do Diretor): sem ela, "prova" (o comportamento de antes). */
  purpose?: "demonstracao" | "prova";
  minTextPx?: number;
};
export function planScreenInsert(input: ScreenInsertInput): ScreenInsertPlan {
  const first = screenInsertCore(input);
  const { plan } = first;
  if (!(plan.minViewportWidth > 0)) return plan;
  // LARGURA MÍNIMA CONFERIDA (09/12/2026, RA-NOVA-2026-043: o mínimo informado — 439 px — reprovava na própria conta, que
  // só passava com 450). A fórmula é o ponto de partida; o número devolvido é a menor largura em que ESTA validação passa
  // de verdade (mesma proporção de tela, mesmos arredondamentos, mesmos cortes). Nenhuma largura resolve (o trecho legível
  // sempre corta bloco/controle/foto) → 0, com o motivo medido na maior largura útil.
  const vw = Math.max(1, input.viewport.w), aspect = Math.max(1, input.viewport.h) / vw;
  const tried = new Map<number, ScreenInsertPlan>();
  const at = (w: number) => { if (!tried.has(w)) tried.set(w, screenInsertCore({ ...input, viewport: { w, h: w * aspect } }).plan); return tried.get(w)!; };
  const candidate = plan.minViewportWidth;
  // Acima de `saturation` o trecho não cresce mais (limitado pela captura) — só o zoom; largura maior não muda o veredito.
  const ceiling = Math.max(candidate, first.saturation);
  let verified = 0;
  if (at(candidate).ok) verified = candidate;
  else {
    let lo = candidate, hi = candidate, step = Math.max(1, Math.ceil(candidate * 0.01));
    while (hi < ceiling && !at(hi).ok) { lo = hi; hi = Math.min(ceiling, hi + step); step *= 2; }
    if (at(hi).ok) {
      while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if (at(mid).ok) hi = mid; else lo = mid; }
      verified = hi;
    }
  }
  if (plan.ok) return { ...plan, minViewportWidth: verified || Math.ceil(vw) };
  if (verified) return { ...plan, minViewportWidth: verified, reason: (plan.reason ?? "").replace(/só fica legível numa tela de ≥ \d+ px/, `só fica legível numa tela de ≥ ${verified} px`) };
  const widest = at(ceiling);
  return { ...plan, minViewportWidth: 0, reason: `nenhuma largura de tela (até ${ceiling} px) mostra o essencial legível sem partir bloco, controle ou foto: ${widest.reason ?? "o trecho legível não preserva o essencial"} — escolha outro trecho, outro essencial ou outra proporção de tela` };
}

function screenInsertCore(input: ScreenInsertInput): { plan: ScreenInsertPlan; saturation: number } {
  const out = { saturation: 0 };
  const plan = screenInsertPlan(input, out);
  return { plan, saturation: out.saturation };
}

function screenInsertPlan(input: ScreenInsertInput, out: { saturation: number }): ScreenInsertPlan {
  const { width: cw, height: ch } = input.capture;
  const dpr = input.capture.devicePixelRatio ?? 1;
  const min = input.minTextPx ?? MIN_INTERFACE_TEXT_PX;
  const vw = Math.max(1, input.viewport.w), vh = Math.max(1, input.viewport.h);
  const aspect = vh / vw;
  const nominal = UI_TEXT_CSS_PX * dpr;
  const round1 = (value: number) => Math.round(value * 10) / 10;
  const lines = screenTextLines(input.words ?? []);
  const demonstration = input.purpose === "demonstracao";
  // Foto de fundo (≥ 70% da captura): todo trecho corta — não é restrição de corte.
  const images = (input.images ?? []).filter((image) => image.w > 0 && image.h > 0 && image.w * image.h < 0.7 * cw * ch);
  const blocks = screenTextBlocks(lines).filter((block) => block.text.replace(/\s/g, "").length >= 3);
  const regionPx = input.region ? { x: input.region.x * cw, y: input.region.y * ch, w: input.region.w * cw, h: input.region.h * ch } : { x: 0, y: 0, w: cw, h: ch };
  const base = fitInterfaceRegion(input.region, input.capture, { x: 0, y: 0, w: vw, h: vh });
  const adjustments: string[] = [];
  const fail = (reason: string, extra: Partial<ScreenInsertPlan> = {}): ScreenInsertPlan => ({ ok: false, reason, crop: base.crop, region: fractionOf(base.crop), zoom: base.zoom, textPx: base.textPx, essential: [], essentialSource: "nenhum", cut: [], fullyLegible: false, minViewportWidth: 0, adjustments, ...extra });
  function fractionOf(crop: Box): Box { return { x: crop.x / cw, y: crop.y / ch, w: crop.w / cw, h: crop.h / ch }; }

  // ESSENCIAL: declarado (localizado na captura) ou inferido (o bloco de maior corpo dentro do trecho pedido).
  const declared = (input.essential ?? []).filter((item) => String(item.text ?? "").trim());
  const missing = declared.filter((item) => !item.box);
  if (missing.length) return fail(`texto essencial que a captura não mostra: ${missing.map((item) => `"${item.text}"`).join(", ")} (nada é inventado — escolha outra captura ou outro texto)`);
  const lineOf = (box: Box) => lines.filter((line) => intersectionArea(line.box, box) >= 0.5 * area(line.box));
  let essential: Array<{ text: string; box: Box; height: number }> = declared.map((item) => {
    const touched = lineOf(item.box!);
    return { text: item.text, box: item.box!, height: touched.length ? Math.min(...touched.map((line) => line.height)) : item.box!.h };
  });
  let source: ScreenInsertPlan["essentialSource"] = essential.length ? "diretor" : "nenhum";
  const pad = 12;
  // Maior trecho que a captura comporta na proporção da tela da peça: um essencial maior que isso não cabe em tela nenhuma.
  const roomW = Math.min(cw, ch / aspect);
  const spanW = (box: Box) => Math.max(box.w + 2 * pad, (box.h + 2 * pad) / aspect);
  if (!essential.length) {
    // Inferido é palpite: o bloco de maior corpo que CABE no trecho possível (um painel inteiro não vira "essencial" impossível).
    const inside = blocks.filter((block) => intersectionArea(block.box, regionPx) >= 0.6 * area(block.box) && spanW(block.box) <= roomW + 0.5);
    const top = inside.sort((a, b) => b.height - a.height || a.box.y - b.box.y)[0];
    if (top) { essential = [{ text: top.text, box: top.box, height: top.height }]; source = "inferido"; }
  }
  // Folga em volta do essencial, presa à captura (essencial colado na borda não pode pedir trecho fora do arquivo).
  // INTEGRIDADE DO COMPONENTE (09/12/2026, RA-NOVA-2026-043: o trecho mostrava o rótulo "Adicionar à sacola" e cortava o pé do
  // botão): essencial que é o rótulo de um controle (botão, selo, campo) leva o controle INTEIRO para o mínimo do trecho.
  const holder = (box: Box) => (input.elements ?? []).filter((element) => element.w > 0 && element.h > 0 && intersectionArea(element, box) >= 0.6 * area(box));
  const padded = (box: Box) => { const x = Math.max(0, box.x - pad), y = Math.max(0, box.y - pad); return { x, y, w: Math.min(cw, box.x + box.w + pad) - x, h: Math.min(ch, box.y + box.h + pad) - y }; };
  const need = essential.length ? unionBox(essential.flatMap((item) => [padded(item.box), ...holder(item.box).map(padded)])) : undefined;
  const needW = need ? Math.max(need.w, need.h / aspect) : 0;
  const essentialHeight = essential.length ? Math.min(...essential.map((item) => item.height)) : undefined;
  const upper = Math.min(cw, ch / aspect, Math.max(base.crop.w, needW));
  const fullLimit = Math.min(upper, maxLegibleRegionWidth(vw, dpr));
  const essentialLimit = essentialHeight ? Math.min(upper, Math.floor((vw * essentialHeight) / min)) : 0;
  const neededViewport = (cropW: number, height: number) => Math.ceil((cropW * min) / height);
  // Largura de tela a partir da qual o trecho legível já é o maior que a captura comporta (a verificação não precisa ir além).
  out.saturation = Math.ceil((roomW * min) / Math.max(1, Math.min(nominal, essentialHeight ?? nominal)));
  // Essencial declarado maior que o trecho possível na proporção da tela: não é questão de tamanho — nenhuma tela resolve.
  if (need && needW > roomW + 0.5) return fail(`o essencial ("${essential.map((item) => item.text).join(" / ").slice(0, 120)}") ocupa ${Math.round(need.w)}×${Math.round(need.h)} px da captura e não cabe num trecho com a proporção da tela da peça (${Math.round(vw)}×${Math.round(vh)}) dentro da captura (${cw}×${ch}) — escolha um essencial menor, outra captura ou uma tela de outra proporção`, { essential: essential.map((item) => ({ text: item.text, box: item.box, inside: false })), essentialSource: source, minViewportWidth: 0 });

  // Corte de uma posição: palavra fatiada pela borda (pior) e bloco com parte dentro e parte fora (frase/botão pela metade).
  const cutsAt = (crop: Box) => {
    const sliced: string[] = [];
    const halves: string[] = [];
    let kept = 0;
    for (const block of blocks) {
      const shared = intersectionArea(block.box, crop);
      if (shared <= 0) continue;
      if (shared >= area(block.box) * 0.999) { kept += 1; continue; }
      // A caixa do bloco inclui o vão entre linhas/colunas: só conta como cortado se alguma PALAVRA dele aparece no trecho.
      let visible = 0;
      for (const line of block.lines) for (const word of line.words) {
        const part = intersectionArea(word, crop);
        if (part > 0) visible += 1;
        if (part > 0 && part < area(word) * 0.98) sliced.push(word.word);
      }
      if (visible) halves.push(block.text.slice(0, 60));
    }
    for (const element of input.elements ?? []) {
      const shared = intersectionArea(element, crop);
      if (shared > 0 && shared < area(element) * 0.999) halves.push(`controle da interface em ${Math.round(element.x)},${Math.round(element.y)}`);
    }
    for (const image of images) {
      const shared = intersectionArea(image, crop);
      if (shared >= area(image) * 0.999) kept += 1;
      // Lasca de foto na borda também parte a foto (só um resto de 0,5% — borda suavizada — conta como fora).
      else if (shared > area(image) * 0.005) halves.push(`foto da captura em ${Math.round(image.x)},${Math.round(image.y)}`);
    }
    return { sliced, halves, kept };
  };
  // Desempate: o trecho centrado no essencial (ou no pedido) — sem lasca de foto/painel vizinho por estar mais perto da borda.
  const focus = need ? { x: need.x + need.w / 2, y: need.y + need.h / 2 } : { x: regionPx.x + regionPx.w / 2, y: regionPx.y + regionPx.h / 2 };
  const place = (w: number) => {
    const h = w * aspect;
    const xs = need ? [Math.max(0, need.x + need.w - w), Math.min(need.x, cw - w)] : [0, cw - w];
    const ys = need ? [Math.max(0, need.y + need.h - h), Math.min(need.y, ch - h)] : [0, ch - h];
    if (xs[0]! > xs[1]! + 0.5 || ys[0]! > ys[1]! + 0.5) return undefined;
    let best: { crop: Box; score: number; cuts: ReturnType<typeof cutsAt> } | undefined;
    const steps = (lo: number, hi: number) => { const n = Math.max(1, Math.min(48, Math.ceil((hi - lo) / 6))); return Array.from({ length: n + 1 }, (_, i) => lo + ((hi - lo) * i) / n); };
    for (const x of steps(xs[0]!, Math.max(xs[0]!, xs[1]!))) for (const y of steps(ys[0]!, Math.max(ys[0]!, ys[1]!))) {
      const crop = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
      const cuts = cutsAt(crop);
      const score = cuts.sliced.length * 100 + cuts.halves.length * 10 - cuts.kept + Math.hypot(crop.x + crop.w / 2 - focus.x, crop.y + crop.h / 2 - focus.y) / Math.max(cw, ch);
      if (!best || score < best.score) best = { crop, score, cuts };
    }
    return best;
  };
  const search = (hi: number, lo: number) => {
    let fallback: ReturnType<typeof place>;
    for (let i = 0; i <= 10; i += 1) {
      const w = hi - ((hi - lo) * i) / 10;
      const found = place(w);
      if (!found) continue;
      if (!found.cuts.sliced.length && !found.cuts.halves.length) return found;
      if (!fallback || found.score < fallback.score) fallback = found;
    }
    return fallback;
  };

  // 1. O trecho do Diretor já serve?
  const baseCuts = cutsAt(base.crop);
  const baseHasEssential = !need || intersectionArea(need, base.crop) >= area(need) * 0.999;
  let chosen: { crop: Box; cuts: ReturnType<typeof cutsAt> } | undefined;
  let fullyLegible = true;
  const baseEssentialLegible = essentialHeight !== undefined && essentialHeight * base.zoom >= min;
  if ((base.textPx >= min || (demonstration && baseEssentialLegible)) && baseHasEssential && !baseCuts.sliced.length && !baseCuts.halves.length) { chosen = { crop: base.crop, cuts: baseCuts }; fullyLegible = base.textPx >= min; }
  // Demonstração: primeiro o trecho mais amplo com o essencial legível (a experiência aparece; o texto secundário demonstra).
  // O trecho do Diretor é ponto de partida, não teto: a seção inteira (foto + título) pode ser a melhor demonstração.
  const demoLimit = essentialHeight ? Math.min(cw, ch / aspect, Math.floor((vw * essentialHeight) / min)) : 0;
  if (!chosen && demonstration && need && demoLimit >= needW) {
    const found = search(demoLimit, needW);
    if (found) { chosen = found; fullyLegible = false; adjustments.push(`demonstração: trecho amplo de ${Math.round(found.crop.w)}×${Math.round(found.crop.h)} px com o essencial legível; o texto secundário fica como demonstração`); }
  }
  // 2. Tudo legível com o essencial inteiro.
  if (!chosen && (!need || fullLimit >= needW)) {
    const found = search(need ? Math.max(fullLimit, needW) : fullLimit, need ? needW : fullLimit * 0.6);
    if (found) { chosen = found; adjustments.push(`trecho ajustado para a tela ficar legível: ${Math.round(found.crop.w)}×${Math.round(found.crop.h)} px da captura (pedido ${base.crop.w}×${base.crop.h})`); }
  }
  // 3. Só o essencial legível (o resto demonstra a experiência).
  if (!chosen && need && essentialLimit >= needW) {
    const found = search(essentialLimit, needW);
    if (found) { chosen = found; fullyLegible = false; adjustments.push(`trecho ajustado ao essencial da tela: ${Math.round(found.crop.w)}×${Math.round(found.crop.h)} px; o texto secundário fica como demonstração`); }
  }
  if (!chosen) {
    const want = need && essentialHeight ? neededViewport(needW, essentialHeight) : neededViewport(base.crop.w, nominal);
    return fail(`a tela da peça tem ${Math.round(vw)} px de largura e o essencial ${need ? `("${essential.map((item) => item.text).join(" / ").slice(0, 120)}", ${Math.round(needW)} px da captura)` : ""} só fica legível numa tela de ≥ ${want} px`, { essential: essential.map((item) => ({ text: item.text, box: item.box, inside: false })), essentialSource: source, minViewportWidth: want });
  }
  const crop = { x: Math.round(chosen.crop.x), y: Math.round(chosen.crop.y), w: Math.round(Math.min(chosen.crop.w, cw)), h: Math.round(Math.min(chosen.crop.h, ch)) };
  const zoom = vw / crop.w;
  const textPx = round1(nominal * zoom);
  const essentialTextPx = essentialHeight ? round1(essentialHeight * zoom) : undefined;
  fullyLegible = fullyLegible && textPx >= min;
  const listed = essential.map((item) => ({ text: item.text, box: item.box, inside: intersectionArea(item.box, crop) >= area(item.box) * 0.999 }));
  const cut = [...chosen.cuts.sliced.map((word) => `palavra fatiada: ${word}`), ...chosen.cuts.halves.map((text) => `bloco pela metade: ${text}`)];
  const minViewportWidth = need ? neededViewport(needW, essentialHeight && !fullyLegible ? essentialHeight : nominal) : neededViewport(crop.w, nominal);
  const reason = listed.some((item) => !item.inside) ? "o essencial da tela não coube inteiro no trecho" : cut.length ? `o trecho deixaria texto pela metade (${cut.slice(0, 4).join("; ")})` : !fullyLegible && !(essentialTextPx !== undefined && essentialTextPx >= min) ? `texto da tela com ${textPx} px (mínimo ${min})` : undefined;
  return { ok: !reason, ...(reason ? { reason } : {}), crop, region: fractionOf(crop), zoom: Math.round(zoom * 1000) / 1000, textPx, ...(essentialTextPx !== undefined ? { essentialTextPx } : {}), essential: listed, essentialSource: source, cut, fullyLegible, minViewportWidth, adjustments };
}

/**
 * CONTEÚDO DE CADA TELA PARA O DIRETOR: os blocos de texto mais visíveis (título, parágrafo, botão) com a posição em frações
 * — é deles que sai o trecho (crop) e o que precisa ficar inteiro (essential). Texto lido por OCR (sem acento, minúsculo).
 */
export function screenContentLines(screens: ReadonlyArray<{ key: string; width: number; height: number; words: readonly ScreenWord[]; images?: readonly Box[] }>): string[] {
  const pct = (value: number) => String(Math.round(value * 100) / 100).replace(".", ",");
  return screens.filter((item) => item.width && item.height && item.words?.length).map((item) => {
    const blocks = screenTextBlocks(screenTextLines(item.words)).filter((block) => block.text.replace(/\s/g, "").length >= 3);
    const top = [...blocks].sort((a, b) => b.height * Math.sqrt(b.lines.length) - a.height * Math.sqrt(a.lines.length)).slice(0, 5).sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
    // Fotos/imagens da página (09/12/2026): o Diretor vê a tela como demonstração, não só como texto.
    const photos = (item.images ?? []).filter((box) => box.w * box.h < 0.7 * item.width * item.height).slice(0, 4);
    const background = (item.images ?? []).some((box) => box.w * box.h >= 0.7 * item.width * item.height);
    const visual = [...photos.map((box) => `foto x ${pct(box.x / item.width)}–${pct((box.x + box.w) / item.width)}, y ${pct(box.y / item.height)}–${pct((box.y + box.h) / item.height)}`), ...(background ? ["foto de fundo na página inteira"] : [])];
    return `${item.key}: ${top.map((block) => `"${block.text.slice(0, 70)}${block.text.length > 70 ? "…" : ""}" (corpo ${Math.round(block.height)} px; x ${pct(block.box.x / item.width)}–${pct((block.box.x + block.box.w) / item.width)}, y ${pct(block.box.y / item.height)}–${pct((block.box.y + block.box.h) / item.height)})`).join("; ")}${visual.length ? ` · imagens: ${visual.join("; ")}` : ""}`;
  });
}

/**
 * Confere e normaliza a especificação do Diretor. Ajustes mecânicos (texto para dentro da margem, logo ausente num canto
 * livre, chamada da pauta encaixada) são feitos e REGISTRADOS; o que muda a decisão criativa vira `issue` bloqueante
 * para o Diretor corrigir — nada é descartado em silêncio.
 */
export function sanitizeLayoutSpec(raw: unknown, ctx: SanitizeLayoutContext): SanitizedLayout {
  const issues: LayoutIssue[] = [];
  const adjustments: string[] = [];
  const value = raw as Record<string, unknown> | undefined;
  if (!value || typeof value !== "object" || !Array.isArray(value.elements)) return { issues: [{ code: "LAYOUT_MISSING", message: "o Diretor não devolveu a composição", blocking: true }], adjustments };
  const block = (code: LayoutIssueCode, message: string, element?: string) => issues.push({ code, message, blocking: true, ...(element ? { element } : {}) });
  const warn = (code: LayoutIssueCode, message: string, element?: string) => issues.push({ code, message, blocking: false, ...(element ? { element } : {}) });
  const screens = new Map(ctx.screens.map((item) => [item.key.toUpperCase(), item]));
  const products = new Map((ctx.products ?? []).map((item) => [item.key.toUpperCase(), item]));

  const bg = (value.background ?? {}) as Record<string, unknown>;
  const kind = ["photo", "brand", "solid", "gradient"].includes(String(bg.kind)) ? (bg.kind as LayoutBackground["kind"]) : "brand";
  const background: LayoutBackground = { kind, tone: bg.tone === "light" ? "light" : "dark" };
  if (kind === "photo") {
    background.photo = clampBox(bg.photo) ?? { x: 0, y: 0, w: W, h: H };
    const subject = cut(bg.subject, 400);
    if (subject) background.subject = subject;
    const subjectArea = clampBox(bg.subjectArea);
    if (subjectArea) background.subjectArea = subjectArea;
    if (area(background.photo) < 0.08 * W * H) block("PHOTO_MISSING_AREA", `a fotografia ocupa só ${Math.round((area(background.photo) / (W * H)) * 100)}% do quadro — pequena demais para justificar gerar uma imagem`);
  }

  const seen = new Set<string>();
  const elements: LayoutElement[] = [];
  for (const [index, item] of (value.elements as Array<Record<string, unknown>>).slice(0, 16).entries()) {
    const role = ["headline", "support", "cta", "logo", "interface", "product", "shape", "label"].includes(String(item?.role)) ? (item.role as LayoutRole) : undefined;
    if (!role) continue;
    let id = cut(item.id, 24).replace(/[^\w-]/g, "") || `${role}${index + 1}`;
    while (seen.has(id)) id = `${id}_${index}`;
    // SANGRIA (09/12/2026): tela, produto e forma podem passar da borda (o que sai é cortado); ao menos 35% dentro.
    const bleeds = role === "interface" || role === "product" || role === "shape";
    const rawRect = bleeds ? bleedBox(item.rect) : clampBox(item.rect);
    if (!rawRect) { block("OUT_OF_CANVAS", `${id} (${role}) sem caixa válida dentro do quadro${bleeds ? " (sangria: ao menos 35% da caixa precisa ficar dentro)" : ""}`, id); continue; }
    let rect = rawRect;
    if (isTextRole(role) || role === "logo") {
      const safe = insideSafe(rect);
      if (safe.x !== rect.x || safe.y !== rect.y || safe.w !== rect.w || safe.h !== rect.h) adjustments.push(`${id}: caixa movida para dentro da margem segura de ${SAFE_MARGIN} px`);
      rect = safe;
    }
    const minSide = minSideFor(role);
    if (Math.min(rect.w, rect.h) < minSide) { block("TOO_SMALL", `${id} (${role}) pequeno demais (${rect.w}×${rect.h} px; o menor lado precisa de ≥ ${minSide} px)${tooSmallHint(role, item, rect, minSide, screens)}`, id); continue; }
    const element: LayoutElement = {
      id, role, rect, layer: Math.round(num(item.layer, index)), align: item.align === "center" || item.align === "right" ? item.align : "left",
      size: Math.max(0, Math.min(200, Math.round(num(item.size)))), color: ["foreground", "accent", "primary", "inverse", "muted"].includes(String(item.color)) ? (item.color as LayoutColor) : "auto",
      frame: ["browser", "card", "phone", "circle"].includes(String(item.frame)) ? (item.frame as LayoutElement["frame"]) : "none",
      mustShow: (Array.isArray(item.mustShow) ? item.mustShow : []).map((text) => cut(text, 80)).filter(Boolean).slice(0, 4),
      shape: ["rect", "rounded", "circle", "line"].includes(String(item.shape)) ? (item.shape as LayoutElement["shape"]) : "none",
      opacity: Math.max(0, Math.min(1, num(item.opacity, 1))) || 1,
      treatment: item.treatment === "cutout" || item.treatment === "framed" ? item.treatment : "none",
    };
    // Recursos de direção de arte (só onde se aplicam; o resto é ignorado e registrado).
    const tilt = item.tilt === "left" || item.tilt === "right" ? item.tilt : "none";
    if (tilt !== "none") { if (role === "interface" || role === "product") element.tilt = tilt; else adjustments.push(`${id}: perspectiva só vale para tela ou produto — ignorada`); }
    const rotate = Math.round(Math.max(-15, Math.min(15, num(item.rotate))) * 10) / 10;
    if (Math.abs(rotate) >= 0.5) { if (role === "interface" || role === "product" || role === "shape") element.rotate = rotate; else adjustments.push(`${id}: rotação só vale para tela, produto ou forma — ignorada`); }
    if (element.tilt && element.rotate) { delete element.rotate; adjustments.push(`${id}: perspectiva e rotação juntas — mantida a perspectiva`); }
    const style = ["tight", "caps", "pill", "marker"].includes(String(item.style)) ? (item.style as LayoutElement["style"]) : "plain";
    if (style !== "plain") { if (isTextRole(role)) element.style = style; }
    const pointRaw = item.pointTo as Record<string, unknown> | undefined;
    const point = pointRaw ? { x: Math.round(num(pointRaw.x)), y: Math.round(num(pointRaw.y)) } : undefined;
    if (role === "label" && point && (point.x > 0 || point.y > 0) && point.x < W && point.y < H) element.pointTo = point;
    const fill = ["gradient", "glow", "outline"].includes(String(item.fill)) ? (item.fill as LayoutElement["fill"]) : "solid";
    if (role === "shape" && fill !== "solid") element.fill = fill;
    if (element.frame === "circle" && role !== "interface") element.frame = "none";
    // Janela de navegador, celular e lupa ficam retos (a moldura não acompanha perspectiva/rotação no compositor).
    if ((element.tilt || element.rotate) && role === "interface" && ["browser", "phone", "circle"].includes(element.frame)) {
      delete element.tilt; delete element.rotate;
      adjustments.push(`${id}: perspectiva/rotação valem para tela em recorte ("card") ou sem moldura — moldura ${element.frame} fica reta`);
    }
    if (element.tilt && role === "product") { delete element.tilt; adjustments.push(`${id}: perspectiva só vale para tela — produto usa rotate`); }
    if (role === "interface") {
      const key = cut(item.source, 8).toUpperCase();
      const screen = screens.get(key);
      if (!screen) { block("SOURCE_UNKNOWN", `${id}: tela "${key || "?"}" não existe entre as telas reais anexadas`, id); continue; }
      element.source = screen.id; element.sourceKey = key;
      const region = fractionBox(item.region);
      if (region) element.region = region;
      if (element.frame === "none" && element.shape === "none") element.frame = "card";
    }
    if (role === "product") {
      const key = cut(item.source, 8).toUpperCase();
      const product = products.get(key);
      if (!product) { block("SOURCE_UNKNOWN", `${id}: foto de produto "${key || "?"}" não existe`, id); continue; }
      element.source = product.id; element.sourceKey = key;
    }
    if (role === "shape" && element.shape === "none") element.shape = "rect";
    if (role === "label") {
      const text = cut(item.text, 60);
      const rejected = text ? ctx.checkLabel?.(text) : "rótulo vazio";
      if (rejected) { warn("LABEL_REJECTED", `${id}: rótulo "${text}" descartado — ${rejected}`, id); continue; }
      element.text = text;
    }
    seen.add(id);
    elements.push(element);
  }

  const texts = elements.filter((item) => isTextRole(item.role));
  if (!elements.some((item) => item.role === "headline")) block("MISSING_HEADLINE", "a composição não tem título (headline)");
  if (ctx.requireInterface && !elements.some((item) => item.role === "interface")) block("MISSING_INTERFACE", "a peça precisa mostrar a tela real e a composição não tem elemento interface");
  // Logo ausente: canto livre (a logo oficial entra sempre) — ajuste registrado.
  if (!elements.some((item) => item.role === "logo")) {
    const size = { w: 220, h: 72 };
    const corners: Box[] = [{ x: SAFE_MARGIN + 8, y: SAFE_MARGIN + 8, ...size }, { x: W - SAFE_MARGIN - 8 - size.w, y: SAFE_MARGIN + 8, ...size }, { x: SAFE_MARGIN + 8, y: H - SAFE_MARGIN - 8 - size.h, ...size }, { x: W - SAFE_MARGIN - 8 - size.w, y: H - SAFE_MARGIN - 8 - size.h, ...size }];
    const free = corners.find((corner) => elements.every((item) => item.role === "shape" || intersectionArea(corner, item.rect) === 0)) ?? corners[3]!;
    elements.push({ id: "logo", role: "logo", rect: free, layer: 99, align: free.x > W / 2 ? "right" : "left", size: 0, color: "auto", frame: "none", mustShow: [], shape: "none", opacity: 1, treatment: "none" });
    adjustments.push("logo ausente na composição: logo oficial posicionada num canto livre");
  } else if (elements.filter((item) => item.role === "logo").length > 1) {
    const [first, ...rest] = elements.filter((item) => item.role === "logo");
    for (const extra of rest) elements.splice(elements.indexOf(extra), 1);
    adjustments.push(`mais de uma logo: mantida só ${first!.id}`);
  }
  // Chamada da pauta sem caixa: abaixo do último texto da coluna do título, se couber.
  if (ctx.cta && !elements.some((item) => item.role === "cta")) {
    const anchor = [...texts].filter((item) => item.role === "headline" || item.role === "support").sort((a, b) => b.rect.y + b.rect.h - (a.rect.y + a.rect.h))[0];
    const slot = anchor ? { x: anchor.rect.x, y: anchor.rect.y + anchor.rect.h + 24, w: anchor.rect.w, h: 64 } : undefined;
    if (slot && slot.y + slot.h <= H - SAFE_MARGIN && elements.every((item) => item.role === "shape" || intersectionArea(slot, item.rect) === 0)) {
      elements.push({ id: "cta", role: "cta", rect: slot, layer: anchor!.layer, align: anchor!.align, size: 0, color: "accent", frame: "none", mustShow: [], shape: "none", opacity: 1, treatment: "none" });
      adjustments.push("chamada da pauta ausente na composição: encaixada abaixo do texto");
    } else block("OVERLAP", "a chamada da pauta não tem lugar na composição (nenhuma caixa cta e não cabe abaixo do texto)");
  }

  const ids = new Set(elements.map((item) => item.id));
  const overlaps = (Array.isArray(value.overlaps) ? (value.overlaps as Array<Record<string, unknown>>) : [])
    .map((item) => ({ a: cut(item?.a, 24), b: cut(item?.b, 24), reason: cut(item?.reason, 160) }))
    .filter((item) => ids.has(item.a) && ids.has(item.b) && item.reason);
  const declared = (a: string, b: string) => overlaps.some((item) => (item.a === a && item.b === b) || (item.a === b && item.b === a));

  // Texto sobre tela, produto, logo ou outro texto: só declarado (a sobreposição intencional tem motivo).
  const solid = elements.filter((item) => item.role !== "shape");
  for (const [i, a] of solid.entries()) {
    for (const b of solid.slice(i + 1)) {
      if (!overlapGuarded(a, b)) continue;
      const share = overlapShare(a.rect, b.rect);
      if (share > OVERLAP_LIMIT && !declared(a.id, b.id)) block("OVERLAP", `${a.id} (${a.role}) e ${b.id} (${b.role}) se sobrepõem em ${Math.round(share * 100)}% sem sobreposição declarada`, a.id);
    }
  }

  // Ponto focal: nenhum outro elemento visual maior que ele.
  const focalId = cut(value.focal, 24);
  const focalElement = elements.find((item) => item.id === focalId);
  const focal = focalElement ? focalId : focalId === "photo" && kind === "photo" ? "photo" : (elements.find((item) => VISUAL_ROLES.has(item.role)) ?? elements.find((item) => item.role === "headline"))?.id ?? "photo";
  if (focal !== focalId) adjustments.push(`ponto focal "${focalId || "vazio"}" inexistente: considerado ${focal}`);
  const focalArea = focal === "photo" ? area(background.subjectArea ?? background.photo ?? { x: 0, y: 0, w: W, h: H }) : area(visibleBox(elements.find((item) => item.id === focal)!.rect));
  if (focalElement && !isTextRole(focalElement.role)) {
    for (const item of elements.filter((entry) => VISUAL_ROLES.has(entry.role) && entry.id !== focal)) {
      const visible = area(visibleBox(item.rect));
      if (visible > focalArea * 1.15) block("FOCAL_COMPETITION", `${item.id} (${item.role}) ocupa ${Math.round(visible / 1000)} mil px², mais que o ponto focal ${focal} (${Math.round(focalArea / 1000)} mil px²) — compete com ele`, item.id);
    }
  }

  // Legibilidade e corte das telas (pura geometria: a captura tem tamanho conhecido).
  issues.push(...interfaceIssues(elements, ctx.screens));

  const spec: LayoutSpec = { background, elements: elements.sort((a, b) => a.layer - b.layer), focal, overlaps, scrim: value.scrim === "soft" || value.scrim === "panel" ? value.scrim : "none", rationale: cut(value.rationale, 400) };
  return { spec, issues, adjustments };
}

export const blockingIssues = (issues: readonly LayoutIssue[]) => issues.filter((item) => item.blocking);

/** Legibilidade e corte de cada tela na caixa dela (puro: a captura tem tamanho conhecido). */
export function interfaceIssues(elements: readonly LayoutElement[], screens: readonly LayoutScreen[]): LayoutIssue[] {
  const issues: LayoutIssue[] = [];
  for (const item of elements.filter((entry) => entry.role === "interface")) {
    const screen = screens.find((entry) => entry.id === item.source);
    if (!screen?.width || !screen.height) continue;
    const viewport = interfaceViewport(item.rect, item.frame);
    const fitted = fitInterfaceRegion(item.region, { width: screen.width, height: screen.height, devicePixelRatio: screen.devicePixelRatio }, viewport, { center: item.frame === "circle" });
    // Perspectiva encolhe o lado de trás da tela (~10%): a legibilidade é medida no lado menor.
    const fit = item.tilt && item.tilt !== "none" ? { ...fitted, textPx: Math.round(fitted.textPx * TILT_SCALE * 10) / 10 } : fitted;
    if (fit.textPx < MIN_INTERFACE_TEXT_PX) {
      // A largura máxima sugerida já desconta a perspectiva — senão a correção indicada continuaria barrada.
      const tilted = fit !== fitted;
      const max = Math.floor(maxLegibleRegionWidth(viewport.w, screen.devicePixelRatio) * (tilted ? TILT_SCALE : 1));
      issues.push({ code: "INTERFACE_ILLEGIBLE", element: item.id, blocking: true, message: `${item.id}: o trecho de ${fit.crop.w} px de largura de ${item.sourceKey ?? item.source} numa caixa de ${viewport.w} px${tilted ? " em perspectiva" : ""} deixa o texto da tela com ${fit.textPx} px (mínimo ${MIN_INTERFACE_TEXT_PX}) — use um trecho de até ${max} px de largura (${(max / screen.width).toFixed(2)} da captura)${tilted ? ", a tela reta" : ""} ou uma caixa mais larga` });
    }
    // Perder parte do trecho pedido é mudar a decisão: acima de 25% bloqueia (o Diretor ajusta trecho ou caixa).
    if (fit.trimmed) issues.push({ code: "INTERFACE_TRIMMED", element: item.id, blocking: fit.lostShare > MAX_REGION_LOSS, message: `${item.id}: a captura ${item.sourceKey ?? item.source} não tem altura para o trecho pedido na proporção desta caixa — ${Math.round(fit.lostShare * 100)}% do trecho fica fora (o que cabe: ${fit.crop.w}×${fit.crop.h} px da captura). Use um trecho mais estreito, uma caixa menos alta ou outra captura` });
  }
  return issues;
}

/**
 * O QUE A TELA PRECISA MOSTRAR (mustShow do Diretor), com as frases localizadas na captura real (OCR com posição, no
 * piloto): a região de cada tela é ampliada para conter as frases (ajuste registrado) e a geometria é conferida de novo.
 * Frase que a captura não tem = bloqueio MUST_SHOW_ABSENT (o Diretor pediu um texto que a tela real não mostra).
 */
export function applyMustShow(spec: LayoutSpec, located: Record<string, ReadonlyArray<{ text: string; box?: Box }>>, screens: readonly LayoutScreen[]): { spec: LayoutSpec; issues: LayoutIssue[]; adjustments: string[] } {
  const issues: LayoutIssue[] = [];
  const adjustments: string[] = [];
  const elements = spec.elements.map((item) => {
    const phrases = located[item.id];
    const screen = screens.find((entry) => entry.id === item.source);
    if (item.role !== "interface" || !phrases?.length || !screen?.width || !screen.height) return item;
    const next = regionWithMustShow(item.region, phrases, { width: screen.width, height: screen.height });
    // 09/12/2026 (prova 028c): o OCR não leu "Todos" (texto claro num botão escuro) e o sistema disse ao Diretor que a
    // tela "não mostra esse texto" — falso; custou uma revisão e a reformulação do conceito. Não ser lido pelo OCR NÃO
    // prova ausência: vira "não confirmado" (sem bloqueio) e a revisão visual, que vê a captura original, confere.
    for (const text of next.missing) issues.push({ code: "MUST_SHOW_UNCONFIRMED", element: item.id, blocking: false, message: `${item.id}: "${text}" não foi confirmado pela leitura automática da captura ${item.sourceKey ?? item.source} (o texto pode existir — a revisão visual confere na captura original)` });
    if (next.expanded && next.region) adjustments.push(`${item.id}: trecho ampliado para mostrar ${phrases.filter((entry) => entry.box).map((entry) => `"${entry.text}"`).join(", ")}`);
    const moved = next.region ? { ...item, region: next.region } : item;
    // Sangria: a frase exigida (localizada) precisa cair DENTRO do quadro — geometria, não leitura: aqui bloqueia.
    const placed = phrases.filter((entry) => entry.box);
    if (placed.length && (item.rect.x < 0 || item.rect.y < 0 || item.rect.x + item.rect.w > W || item.rect.y + item.rect.h > H)) {
      const viewport = interfaceViewport(moved.rect, moved.frame);
      const fit = fitInterfaceRegion(moved.region, { width: screen.width, height: screen.height, devicePixelRatio: screen.devicePixelRatio }, viewport, { center: moved.frame === "circle" });
      const boxes = placed.map((entry) => {
        const b = entry.box!;
        const x0 = viewport.x + (b.x - fit.crop.x) * fit.zoom, y0 = viewport.y + (b.y - fit.crop.y) * fit.zoom;
        return { text: entry.text, x0, y0, x1: x0 + b.w * fit.zoom, y1: y0 + b.h * fit.zoom };
      });
      const outside = boxes.filter((b) => b.x0 < 0 || b.y0 < 0 || b.x1 > W || b.y1 > H);
      if (outside.length) {
        // 06/12/2026 (prova com o Claude): a medida diz quanto a caixa precisa andar (24 px de respiro). 07/12/2026 (prova
        // PBC): o deslocamento era por frase, sem olhar as que JÁ estavam dentro — a caixa andou −297 px, a frase do outro
        // lado saiu, andou +203 px, e assim por diante. Agora UM deslocamento para TODAS as frases exigidas caberem; se elas
        // ocupam mais que o quadro, não há deslocamento possível (o trecho ou a caixa precisa mudar — editor).
        const margin = 24;
        const axis = (lo: number, hi: number, size: number) => {
          const low = margin - lo, high = size - margin - hi;
          return low > high ? undefined : low > 0 ? Math.ceil(low) : high < 0 ? Math.floor(high) : 0;
        };
        const dx = axis(Math.min(...boxes.map((b) => b.x0)), Math.max(...boxes.map((b) => b.x1)), W);
        const dy = axis(Math.min(...boxes.map((b) => b.y0)), Math.max(...boxes.map((b) => b.y1)), H);
        const shift = dx === undefined || dy === undefined ? undefined : { dx, dy };
        for (const entry of outside) issues.push({ code: "MUST_SHOW_OFF_CANVAS", element: item.id, blocking: true, ...(shift ? { shift } : {}), message: `${item.id}: "${entry.text}" fica fora do quadro por causa da sangria — ${shift ? "mova a caixa ou o trecho para que ele apareça" : "as frases exigidas ocupam mais que o quadro: reduza a caixa ou o trecho"}` });
      }
    }
    return moved;
  });
  issues.push(...interfaceIssues(elements, screens));
  return { spec: { ...spec, elements }, issues, adjustments };
}

// ------------------------------------------------------------------------------------------------ uso pelos motores

const pct = (value: number, total: number) => Math.round((value / total) * 100);
const zone = (b: Box) => `x ${pct(b.x, W)}–${pct(b.x + b.w, W)}%, y ${pct(b.y, H)}–${pct(b.y + b.h, H)}%`;
const ROLE_PT: Record<LayoutRole, string> = { headline: "título", support: "apoio", cta: "chamada", logo: "logo", interface: "tela real", product: "produto", shape: "forma gráfica", label: "rótulo" };

/** Orientação da foto pela proporção da área dela (o gerador produz retrato, paisagem ou quadrado). */
export function photoOrientation(photo: Box): "retrato" | "paisagem" | "quadrada" {
  const ratio = photo.w / photo.h;
  return ratio > 1.15 ? "paisagem" : ratio < 0.87 ? "retrato" : "quadrada";
}

/**
 * Instrução do GERADOR quando a composição tem foto: a foto entra numa área conhecida, e o que vai por cima (texto, tela,
 * logo) já está decidido — a foto deixa essas áreas calmas e põe o assunto onde o Diretor quis. Coordenadas em % da
 * PRÓPRIA FOTO (é o que o gerador desenha).
 */
export function sceneInstructionLines(spec: LayoutSpec): string[] {
  const photo = spec.background.photo;
  if (spec.background.kind !== "photo" || !photo) return [];
  const rel = (b: Box) => {
    const x0 = Math.max(0, (b.x - photo.x) / photo.w), y0 = Math.max(0, (b.y - photo.y) / photo.h);
    const x1 = Math.min(1, (b.x + b.w - photo.x) / photo.w), y1 = Math.min(1, (b.y + b.h - photo.y) / photo.h);
    return x1 > x0 && y1 > y0 ? `x ${Math.round(x0 * 100)}–${Math.round(x1 * 100)}%, y ${Math.round(y0 * 100)}–${Math.round(y1 * 100)}%` : undefined;
  };
  const covered = spec.elements.filter((item) => item.role !== "shape").map((item) => [ROLE_PT[item.role], rel(item.rect)] as const).filter(([, where]) => where);
  const focal = spec.elements.find((item) => item.id === spec.focal);
  return [
    `COMPOSIÇÃO JÁ DECIDIDA PELO DIRETOR (o compositor executa exatamente; a foto é UMA camada dela): fotografia ${photoOrientation(photo)}, ocupando ${zone(photo)} do quadro final.`,
    ...(spec.background.subject ? [`A FOTO MOSTRA: ${spec.background.subject}`] : []),
    ...(spec.background.subjectArea && rel(spec.background.subjectArea) ? [`Assunto principal da foto em ${rel(spec.background.subjectArea)} da foto.`] : []),
    ...(covered.length ? [`Por cima da foto entram depois (deixe estas áreas calmas: fundo liso ou desfocado, sem rosto, sem objeto principal, sem detalhe forte, sem texto): ${covered.map(([role, where]) => `${role} em ${where}`).join("; ")}.`] : []),
    ...(focal && !isTextRole(focal.role) && spec.focal !== "photo" ? [`O PONTO FOCAL da peça é ${ROLE_PT[focal.role]} (não a foto): a foto é coadjuvante — nenhum objeto grande ou contrastado disputando a atenção com ele.`] : []),
    `Não desenhe interface, tela, logo, texto nem números: tudo isso entra pelo compositor com os arquivos reais.`,
  ];
}

/** Resumo do plano para a revisão (o revisor julga a execução contra a decisão e a qualidade dela). */
export function layoutSummary(spec: LayoutSpec): string {
  const bg = spec.background.kind === "photo" ? `foto (${spec.background.subject ? spec.background.subject.slice(0, 120) : "cena"}) em ${zone(spec.background.photo!)}` : spec.background.kind === "solid" ? `cor lisa ${spec.background.tone === "dark" ? "escura" : "clara"}, sem foto` : `superfície da marca ${spec.background.tone === "dark" ? "escura" : "clara"}, sem foto`;
  const parts = spec.elements.filter((item) => item.role !== "shape").map((item) => `${ROLE_PT[item.role]}${item.sourceKey ? ` ${item.sourceKey}` : ""} em ${zone(item.rect)}${item.role === "interface" && item.frame !== "none" ? ` (${item.frame === "browser" ? "janela" : item.frame === "phone" ? "celular" : "recorte"})` : ""}`);
  const focal = spec.focal === "photo" ? "a foto" : spec.elements.find((item) => item.id === spec.focal) ? ROLE_PT[spec.elements.find((item) => item.id === spec.focal)!.role] : spec.focal;
  return `Fundo: ${bg}. ${parts.join("; ")}. Ponto focal: ${focal}.${spec.overlaps.length ? ` Sobreposições intencionais: ${spec.overlaps.map((item) => `${item.a}/${item.b} (${item.reason})`).join("; ")}.` : ""}`;
}

/**
 * Assinatura ESTRUTURAL da composição para o controle de variedade (o "arquétipo" das peças livres): onde ficam o texto,
 * a tela/produto e a foto, em grade grossa. Duas peças com a mesma estrutura têm a mesma assinatura.
 */
export function layoutSignature(spec: LayoutSpec): { archetype: string; textLayout: "top" | "left" | "bottom" } {
  const cell = (b: Box) => `${["E", "C", "D"][Math.min(2, Math.floor(((b.x + b.w / 2) / W) * 3))]}${["A", "M", "B"][Math.min(2, Math.floor(((b.y + b.h / 2) / H) * 3))]}`;
  const texts = spec.elements.filter((item) => item.role === "headline" || item.role === "support");
  const union = texts.length ? texts.reduce((acc, item) => ({ x: Math.min(acc.x, item.rect.x), y: Math.min(acc.y, item.rect.y), w: Math.max(acc.x + acc.w, item.rect.x + item.rect.w) - Math.min(acc.x, item.rect.x), h: Math.max(acc.y + acc.h, item.rect.y + item.rect.h) - Math.min(acc.y, item.rect.y) }), texts[0]!.rect) : { x: 0, y: 0, w: W, h: 300 };
  const visual = spec.elements.filter((item) => VISUAL_ROLES.has(item.role)).map((item) => `${item.role[0]}${cell(item.rect)}`).join("");
  const textLayout = union.y + union.h / 2 > H * 0.55 ? "bottom" : union.w < W * 0.55 && union.h > H * 0.3 ? "left" : "top";
  return { archetype: `livre:${spec.background.kind === "photo" ? "f" : "s"}:${cell(union)}:${visual || "-"}`, textLayout };
}

/** Elementos de interface com o que precisa aparecer (para a conferência por OCR no piloto). */
export const interfaceElements = (spec: LayoutSpec) => spec.elements.filter((item) => item.role === "interface");
