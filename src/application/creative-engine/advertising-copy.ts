import { producerInstruction } from "./plan-editorial-creative.js";

/**
 * TEXTO PUBLICITÁRIO DA PEÇA (07/12/2026). Prova VWX-028: a arte saiu com a "mensagem central" do Bolsão como título —
 * "Apresente o catálogo e configure o canal de contato adequado." —, que é a informação a comunicar, escrita como
 * instrução de implantação, não um anúncio. Agora o Diretor (na MESMA chamada em que concebe o conceito) redige o
 * título, o apoio e, opcionalmente, um refinamento da legenda; aqui o código confere, sem IA:
 * - nada de número, preço, percentual, prazo ou promessa ("garantido", "100%") que não esteja na pauta ou nos fatos;
 * - nada de URL/endereço quando a regra da marca não permite (a legenda original da pauta é a referência);
 * - título não pode ser orientação de produção ("Mostre…", "Registre a tela…") nem longo demais para a arte;
 * - o que não passa é descartado campo a campo (vale o texto da pauta) e o motivo fica registrado.
 * Genérico: nenhuma frase fixa, nenhum tratamento por marca.
 */
export type AdvertisingCopy = {
  headline?: string;
  support?: string;
  /** Refinamento proposto da legenda (só é usado quando a marca autoriza — ver VORIX_CAPTION_REFINE no piloto). */
  caption?: string;
  /** Pauta em camadas: a CHAMADA escrita pelo Diretor (o destino é da pauta; texto literal só quando o cliente exige). */
  cta?: string;
  rationale?: string;
  /**
   * TEXTOS COMPLEMENTARES DECLARADOS (11/12/2026, prova CMKV-030b: o Diretor pediu na direção da imagem um selo "COLEÇÃO 01"
   * que não estava no texto aprovado — o gerador desenhou e o Gate reprovou depois do gasto). Todo texto publicitário
   * VISÍVEL além de título, apoio e chamada é declarado aqui, com o tipo e a função, e passa pelas mesmas travas.
   */
  extras?: DeclaredExtra[];
  /** Campos descartados e por quê (auditoria), com a CLASSE do descarte (ver RejectionClass) e o texto original. */
  rejected: CopyRejection[];
  /** Trechos de instrução INTERNA tirados de um campo que continuou (auditoria). */
  internalRemoved?: Array<{ field: "headline" | "support" | "caption" | "cta" | "extra"; text: string }>;
  /** Normalizações de ESTRUTURA feitas sem mudar a intenção (ex.: lista escrita num texto só → rótulos). */
  normalized?: Array<{ field: "extra"; from: string; to: string[]; reason: string }>;
};

/**
 * PRESERVAÇÃO DA INTENÇÃO (09/12/2026, prova PBC-036b): o Diretor declarou "Mercado Livre · Shopee · KaBuM! · AliExpress" —
 * os nomes das placas, essenciais ao conceito — num texto só; o limite de 40 caracteres de um complementar descartou a
 * lista inteira, a conferência do pedido tirou os nomes e a revisão reprovou a peça pela ausência deles. Agora cada
 * descarte diz a sua CLASSE, para o motor distinguir o que é proibido do que só veio num formato incompatível:
 * - comercial_invalida: URL proibida, ranking, promessa fora do sentido da fonte, instrução interna, orientação de produção;
 * - nao_comprovada: número, preço, prazo ou nome que não está na pauta nem nos fatos;
 * - formato: restrição técnica (tamanho, quantidade, tipo) — o motor tenta normalizar antes de descartar.
 * Se o texto descartado era ESSENCIAL ao conceito, a produção não continua (creative-integrity.mjs no piloto).
 */
export type RejectionClass = "comercial_invalida" | "nao_comprovada" | "formato";
export type CopyRejection = { field: "headline" | "support" | "caption" | "cta" | "extra"; reason: string; class?: RejectionClass; text?: string; essential?: boolean };

/**
 * Tipos de texto complementar que o Diretor pode criar. Ficam FORA desta lista (não são texto publicitário do Diretor): o
 * texto da estampa/rótulo do próprio produto e o da tela real (vêm do arquivo), a instrução interna (nunca aparece) e o
 * aviso exigido literalmente pela pauta (texto obrigatório, conferido à parte). `rotulos` = LISTA de rótulos curtos
 * (empresas, categorias, produtos, serviços, etapas) — cada rótulo é conferido sozinho, com as mesmas travas e com
 * respaldo obrigatório na pauta/fatos (a lista não é atalho para nome, número ou promessa novos).
 */
export const EXTRA_KINDS = ["selo_editorial", "chamada_secundaria", "tipografico", "informacao_comercial", "rotulos"] as const;
export type ExtraKind = typeof EXTRA_KINDS[number];
export type DeclaredExtra = { text: string; kind: ExtraKind; purpose?: string; source?: "diretor" | "cliente"; items?: string[]; essential?: boolean };
export const MAX_EXTRAS = 3;
/** Limites de um texto complementar (cada rótulo de uma lista também). */
export const EXTRA_MAX_CHARS = 40;
export const EXTRA_MAX_WORDS = 6;
/** Lista de rótulos: até 8 rótulos e 200 caracteres somados (cabe numa peça de feed). */
export const LIST_MAX_ITEMS = 8;
export const LIST_MAX_CHARS = 200;
/** Separadores de lista: "·", "•", "|", ";", " / " e vírgula (com "e"/"ou" no último). */
const LIST_SPLIT = /\s*[·•|;]\s*|\s+\/\s+|,\s+/;
const LAST_JOIN = /\s+(?:e|ou|and|or|&)\s+/i;

/** Rótulos de uma lista escrita como texto ("A · B · C", "A, B e C"); [] quando não é lista. */
export function splitLabelList(text: string): string[] {
  const parts = String(text ?? "").split(LIST_SPLIT).map((item) => item.trim()).filter(Boolean);
  if (parts.length < 2) return [];
  // "A, B e C": o último pedaço com conjunção vira dois rótulos (só quando já é lista por vírgula/separador).
  const last = parts[parts.length - 1]!;
  const joined = last.split(LAST_JOIN).map((item) => item.trim()).filter(Boolean);
  return joined.length === 2 ? [...parts.slice(0, -1), ...joined] : parts;
}

/**
 * RESPALDO DE UM RÓTULO (lista): toda palavra de conteúdo (4+ letras) precisa ter na fonte (pauta + fatos) uma palavra
 * com o mesmo começo (5 letras — "Pesquise" ↔ "pesquisa", "Shopee" ↔ "Shopee"). Nome de empresa, produto ou categoria
 * que a fonte não cita não entra por lista. Devolve a palavra sem respaldo, ou undefined.
 */
export function ungroundedLabelWord(label: string, source: string): string | undefined {
  const stem = (word: string) => word.slice(0, 5);
  const vocabulary = new Set(norm(source).split(/[^a-z0-9]+/).filter((word) => word.length >= 3).map(stem));
  for (const word of norm(label).split(/[^a-z0-9]+/).filter((item) => item.length >= 4 && !/^\d+$/.test(item))) {
    if (!vocabulary.has(stem(word))) return word;
  }
  return undefined;
}

/** Classe de um motivo de descarte (para textos antigos sem classe). */
export function rejectionClassOf(reason: string): RejectionClass {
  if (/longo demais|além do limite|tipo não declarado|rótulos? (?:demais|vazio)|lista (?:longa|com)/i.test(reason)) return "formato";
  if (/não está na pauta nem nos fatos|sem respaldo/i.test(reason) && !/promessa/i.test(reason)) return "nao_comprovada";
  return "comercial_invalida";
}

/**
 * MARCADOR EDITORIAL (selo/tipografia): "Coleção 01", "Drop 02", "Vol. 3", "Edição 1" — número de EDIÇÃO como recurso de
 * linguagem, sem unidade, preço, prazo nem quantidade. Fora disso, todo número continua precisando estar na pauta/fatos.
 * Ranking ("nº 1", "top 10", "mais vendido") nunca é marcador.
 */
const EDITION_MARKER_RE = /\b(?:colecao|drop|edicao|ed\.?|vol\.?|volume|capitulo|temporada|parte|ato|serie|issue|look)\s*(?:n[ºo°]\.?\s*|#\s*)?0?\d{1,2}\b(?!\s*(?:%|x\b|vezes|dias?|horas?|min|reais|pecas?|unidades?|anos?|meses?|semanas?))/g;
const RANKING_RE = /\b(?:n[ºo°]\.?\s*1|numero 1|top \d+|mais vendid\w*|melhor\w*|lider\w*|primeir[oa] lugar|campea\w*|exclusiv\w*)\b/;

/**
 * INSTRUÇÃO INTERNA ≠ TEXTO PUBLICITÁRIO (10/12/2026, prova CMKV-030: a sugestão da pauta "escreva Edição de demonstração"
 * virou o apoio da peça). Expressões do funcionamento do motor/organização nunca entram sozinhas no texto ao consumidor.
 * Aviso legal necessário (simulação, imagem ilustrativa, condição comercial) não está na lista e continua; o que a pauta
 * EXIGE literalmente é sempre mantido. Mesma lista de scripts/editorial/design-studio.mjs (conferido por teste).
 */
export const INTERNAL_NOTICE: readonly RegExp[] = [
  /\bedicao de demonstracao\b/,
  /\bdados de demonstracao\b/,
  /\b(?:dados|informacoes|nomes|numeros|valores|precos) fictici\w*/,
  /\bmaterial de referencia\b/,
  /\bamostra (?:autorizada|interna)\b/,
  /\b(?:para )?uso interno\b|\bmaterial interno\b/,
  /\bsomente (?:para )?aprovacao\b|\bnao publicar\b/,
  /\b(?:peca|publicacao|post) de teste\b/,
  /\bplaceholder\b|\blorem ipsum\b/,
];
const plainNotice = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ");

/**
 * Tira do texto os TRECHOS de instrução interna (separados por "·", "|", "—", "–", ";", ":" ou ponto final), salvo os
 * exigidos literalmente pela pauta. Devolve { text, removed } — text "" = o campo inteiro era instrução interna.
 */
export function stripInternalNotices(text: string, requiredTexts: readonly string[] = []): { text: string; removed: string[] } {
  const required = requiredTexts.map((item) => plainNotice(item).trim()).filter(Boolean);
  const isInternal = (part: string) => {
    const plain = plainNotice(part);
    return INTERNAL_NOTICE.some((pattern) => pattern.test(plain)) && !required.some((item) => plain.includes(item));
  };
  if (!isInternal(text)) return { text, removed: [] };
  const parts = text.split(/(\s+[·|—–]\s+|;\s+|:\s+|(?<=[.!?])\s+)/);
  const removed: string[] = [];
  let out = "";
  for (let index = 0; index < parts.length; index += 2) {
    const part = parts[index] ?? "";
    const separator = parts[index + 1] ?? "";
    if (part.trim() && isInternal(part)) { removed.push(part.trim()); continue; }
    out += part + separator;
  }
  // Espaços repetidos somem, mas as QUEBRAS DE PARÁGRAFO da legenda ficam (10/12/2026, IDEIA-004 saiu num bloco só).
  const cleaned = out.replace(/^[\s·|—–;:,.-]+|[\s·|—–;:,-]+$/g, "").replace(/[^\S\n]{2,}/g, " ").replace(/[^\S\n]*\n[^\S\n]*/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return { text: cleaned.charAt(0).toUpperCase() + cleaned.slice(1), removed };
}

/** Textos complementares visíveis (lista vazia quando a peça não tem). `essential` = o conceito depende deste texto. */
export const declaredExtrasSchema = {
  type: "array", maxItems: MAX_EXTRAS,
  items: { type: "object", additionalProperties: false, required: ["text", "kind", "purpose", "essential"], properties: { text: { type: "string" }, kind: { type: "string", enum: [...EXTRA_KINDS] }, purpose: { type: "string" }, essential: { type: "boolean" } } },
} as const;

export const advertisingCopySchema = {
  type: "object", additionalProperties: false, required: ["headline", "support", "caption", "rationale", "extras"],
  properties: { headline: { type: "string" }, support: { type: "string" }, caption: { type: "string" }, rationale: { type: "string" }, extras: declaredExtrasSchema },
} as const;

/** Pauta em camadas: + a chamada (cta). */
export const advertisingCopyWithCtaSchema = {
  type: "object", additionalProperties: false, required: ["headline", "support", "cta", "caption", "rationale", "extras"],
  properties: { headline: { type: "string" }, support: { type: "string" }, cta: { type: "string" }, caption: { type: "string" }, rationale: { type: "string" }, extras: declaredExtrasSchema },
} as const;

/**
 * Linhas do pedido ao Diretor sobre o texto da peça. `cta` (pauta em camadas): o destino é obrigatório, a frase é dele,
 * salvo texto literal exigido pelo cliente.
 */
export function copyBriefLines(input: { slides: number; keyMessage?: string; caption?: string; cta?: { destination: string; literal?: string; suggestion?: string } }): string[] {
  const single = input.slides <= 1;
  const ctaLine = input.cta
    ? (input.cta.literal
      ? `A chamada (cta) é exigida literalmente pelo cliente: devolva exatamente "${input.cta.literal}".`
      : `cta = a chamada do anúncio escrita por você (até 60 caracteres), levando a ${input.cta.destination}${input.cta.suggestion ? ` — a da pauta ("${input.cta.suggestion}") é só sugestão` : ""}; sem URL nem endereço.`)
    : "A chamada (CTA) da pauta continua a mesma.";
  return [
    `TEXTO DA PEÇA (em copy): a "Mensagem" da pauta${input.keyMessage ? ` ("${input.keyMessage.slice(0, 200)}")` : ""} é O QUE a peça precisa comunicar, não o texto pronto — pode estar escrita como instrução interna. ${single
      ? `Escreva para o conceito escolhido: headline = título do anúncio (até ~9 palavras, no máximo 70 caracteres), falando com o público da pauta sobre o benefício dele, no tom da marca, coerente com o conceito e com a imagem; support = linha de apoio OPCIONAL (até 110 caracteres): escreva só se acrescentar algo que título e imagem não dizem (uma prova, uma condição, um detalhe concreto); quando título e imagem bastam, "" — menos texto costuma ser mais forte, e o apoio nunca explica a imagem. ${ctaLine}`
      : `Carrossel: o texto dos slides é o da pauta — headline e support ficam "".`}`,
    // LINGUAGEM DE BASTIDOR (07/12/2026, CMKV-020: apoio "direto da foto real do catálogo" falava da produção da peça, não
    // do cliente). Orientação de contexto, não proibição: autenticidade pode ser o argumento quando a pauta pede.
    `Fale com quem compra, não sobre como a peça foi feita: evite linguagem de bastidor (foto do catálogo, arquivo, captura, recorte, "imagem real", nomes internos) quando ela não acrescenta valor ao consumidor — troque pelo benefício real do produto ou da empresa. Use-a só se a prova de autenticidade for o próprio argumento de venda desta pauta.`,
    // INFORMAÇÃO INTERNA × TEXTO AO CONSUMIDOR (10/12/2026, CMKV-030: "Edição de demonstração" virou o apoio da peça).
    `SEPARE O QUE É DO MOTOR DO QUE É DO CONSUMIDOR: (1) instrução interna (funcionamento do motor e da organização: demonstração, dados fictícios, material de referência, amostra autorizada, uso interno, rótulos da pauta) orienta você e NUNCA vira texto da peça; (2) aviso obrigatório ao consumidor (simulação, imagem ilustrativa, condição comercial, prazo, regra exigida pela pauta) — quando a peça precisa dele para não enganar, ele aparece, claro e adequado, sem esconder nem dramatizar; (3) restrição comercial (o que não prometer, o que evitar) orienta o texto e não aparece; (4) argumento de venda — o que o público ganha — é a matéria do título, do apoio e da chamada.`,
    // TEXTOS COMPLEMENTARES (11/12/2026, CMKV-030b): autonomia para selo, chamada secundária e tipografia — DECLARADOS.
    ...(single ? [`extras = os textos publicitários VISÍVEIS além de título, apoio e chamada que a sua criação usa (selo editorial, chamada secundária, elemento tipográfico, informação comercial, rótulos) — liberdade criativa total, com uma regra: TUDO o que estiver escrito na peça está no copy. Cada um com o texto exato (até ${EXTRA_MAX_WORDS} palavras / ${EXTRA_MAX_CHARS} caracteres), kind, purpose (a função dele na peça) e essential (true quando o conceito depende dele); [] quando não houver; até ${MAX_EXTRAS}. kind "rotulos" = uma LISTA de rótulos curtos (empresas, categorias, produtos, serviços, etapas) separados por " · ", até ${LIST_MAX_ITEMS}, cada um no limite acima e citado na pauta ou nos fatos. Texto que não estiver declarado não é desenhado. Número só como marcador de edição do conceito ("Coleção 01", "Drop 02") — nunca ranking, quantidade, preço, percentual ou prazo; informacao_comercial (preço, condição, prazo) só exatamente como está na pauta ou nos fatos comprovados. Não entram aqui o texto da estampa/rótulo do próprio produto e o da tela real (vêm do arquivo) nem instrução interna.`] : []),
    // LEGENDA ORIGINAL (07/12/2026): o Diretor era instruído a refinar a legenda sem nunca vê-la.
    ...(input.caption?.trim() ? [`LEGENDA ORIGINAL DA PAUTA (base para o refinamento): "${input.caption.trim().slice(0, 1200)}"`] : []),
    `caption = a legenda da pauta refinada para publicidade, SÓ se houver ganho real (mesmo conteúdo e intenção, mesma chamada; "" para manter a original). Nunca acrescente URL/endereço se a legenda original não tem, nem benefício, função, número, preço, prazo ou promessa que não estejam na pauta ou nos fatos comprovados. rationale = por que esse texto vende para este público.`,
  ];
}

const norm = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const URL_RE = /\bhttps?:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:com|com\.br|br|net|org|io|app|site|store|shop)\b/i;
/** Números, preços, percentuais e prazos — conferidos contra o texto-fonte (pauta + fatos). */
const NUMBER_RE = /(?:r\$\s?)?\d+(?:[.,]\d+)*\s?(?:%|x\b|vezes\b|dias?\b|horas?\b|min(?:utos)?\b|reais\b)?/gi;
/**
 * FIDELIDADE COMERCIAL POR SENTIDO (07/12/2026, prova RA-NOVA-2026-038): a promessa era conferida pela PALAVRA — o objetivo
 * da pauta dizia "criação gratuita" e o Diretor escreveu "Criem grátis": o apoio e a chamada foram descartados ("promessa
 * 'gratis' não está na pauta"), enquanto a legenda, com "gratuita", passou. Agora cada promessa pertence a uma FAMÍLIA de
 * mesmo sentido; ela pode aparecer quando a fonte (pauta + fatos verificados) afirma QUALQUER forma da mesma família.
 * Continua proibido o que a fonte não diz (nenhuma família nova é liberada por equivalência).
 */
/*
 * EQUIVALÊNCIA NA FONTE (09/12/2026, RA-NOVA-2026-040/040c): o inventário verificado dizia "O casal monta o site inteiro
 * antes de pagar e só paga quando decide publicar" e o texto "Montem o site grátis e só paguem quando decidirem publicar"
 * era descartado como "gratuidade fora da pauta". Fazer algo ANTES DE PAGAR é fazê-lo sem custo: na FONTE, "antes de
 * pagar/do pagamento" afirma a gratuidade do que vem antes (o objeto continua conferido). Só a fonte ganha a equivalência —
 * o texto continua conferido pelas mesmas palavras, e o que a fonte diz ser pago ("só paga quando decide publicar") segue
 * barrado como gratuito.
 */
const PROMISE_FAMILIES: Array<{ name: string; re: RegExp; sourceRe?: RegExp }> = [
  { name: "gratuidade", re: /\b(gratis|gratuit\w*|sem custo\w*|custo zero|de graca|sem pagar nada|nao paga(?:m)? nada)\b/g,
    sourceRe: /\b(gratis|gratuit\w*|sem custo\w*|custo zero|de graca|sem pagar nada|nao paga(?:m)? nada|antes de pagar|antes do pagamento)\b/g },
  { name: "garantia", re: /\b(garantid\w*|garante\w*|garantia\w*)\b/g },
  { name: "totalidade", re: /\b100\s?%/g },
  { name: "liderança", re: /\b(o melhor do (?:brasil|mercado)|lider\w* de mercado|numero 1 do (?:brasil|mercado))\b/g },
  { name: "resultado", re: /\b(resultado certo|resultado garantido|aumente suas vendas em)\b/g },
];

/** Afirmação sem respaldo na fonte (número, preço, prazo, promessa, URL…) — usada também nos rótulos da composição livre. */
export const unsupportedClaim = (text: string, source: string): string | undefined => unsupported(text, source);

/** Famílias de promessa que a FONTE afirma (pauta + fatos verificados): o que o texto pode dizer com qualquer palavra da família. */
export function supportedPromiseFamilies(source: string): string[] {
  const src = norm(source);
  return PROMISE_FAMILIES.filter((family) => (src.match(family.sourceRe ?? family.re) ?? []).length > 0).map((family) => family.name);
}

/*
 * ESCOPO DA PROMESSA (07/12/2026): a família de sentido sozinha liberava demais — "criação gratuita" na fonte deixaria
 * passar "publicação grátis". Agora cada promessa do texto precisa de uma ocorrência na fonte que preserve:
 *   - o OBJETO: as palavras de conteúdo em volta da promessa (mesma frase) cruzam com as da fonte ("Criem grátis" ↔
 *     "criação gratuita"); verbo de entrada sem objeto ("Comece grátis") só com gratuidade incondicional na fonte;
 *   - sem CONFLITO: o que a fonte diz que é pago ("só paga ao publicar") não aparece como gratuito;
 *   - o ALCANCE: "tudo", "sempre", "ilimitado", "completo"… perto da promessa só se a fonte também disser;
 *   - as CONDIÇÕES: "por 7 dias", "no primeiro pedido", "acima de", "no plano X"… da fonte vão junto.
 */
const STOP = new Set(("a o as os e de da do das dos em no na nos nas num numa um uma uns umas para pra pro por pelo pela pelos pelas com que se seu sua seus suas " +
  "voce voces vc nosso nossa ja so mais muito agora aqui la link bio ao aos ou isso esse essa este esta isto quando como hoje ser e eh esta estao fica ficar " +
  "tem ter vai vao pode podem eu nos ele ela eles elas lhe me te tambem ainda bem mesmo entao porque pois sobre entre ate sem custo zero graca pagar nada gratis").split(" "));
const ENTRY = new Set(["comec", "inici", "experiment", "test", "entr", "us", "aproveit", "conhec"]);
const WIDEN_RE = /\b(tudo|tod[oa]s?|qualquer|sempre|ilimitad\w*|sem limites?|vitalici\w*|complet[oa]s?|integral\w*|total(?:mente)?)\b/;
const CONDITION_RE = /\b(?:(?:de|por|durante) (?:\d+|um|uma|dois|duas|tres|sete|quinze|trinta) (?:dias?|mes(?:es)?|semanas?|horas?|anos?)|no primeir[oa] (?:mes|ano|pedido|lote|compra|semana)|na primeira compra|ate (?:o dia |dia )?\d+[\w/]*|para os primeiros \w+|acima de \S+|a partir de \S+|no plano \w+|para novos \w+|por tempo limitado|em pedidos (?:acima|a partir) \S+(?: \S+)?)/g;
const PAID_RE = /\b(paga\w*|pago|pagos|cobrad\w*|cobra\w*|custa\w*|assinatura)\b/g;
const BREAK_RE = /^(paga\w*|pago|pagos|cobra\w*|custa\w*|mas|porem|exceto|menos|so|apenas|depois)$/;
const keyOf = (word: string) => word
  .replace(/(acoes|acao|icoes|icao|amentos?|amente|mente|ando|endo|indo|ados|adas|ado|ada|idos|idas|ido|ida|ar|er|ir|am|em|as|es|os|a|e|o|s)$/, "")
  .replace(/qu/g, "c").slice(0, 5);
const sentencesOf = (text: string) => norm(text).split(/[.!?;:\n]+/).map((part) => part.replace(/[^a-z0-9%$ ]+/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
const contentKeys = (words: string[]) => new Set(words.filter((word) => word.length > 2 && !STOP.has(word) && !/^\d/.test(word)).map(keyOf).filter((key) => key.length >= 2));

type Occurrence = { keys: Set<string>; widen: boolean; conditions: string[]; sentence: string };
/** Ocorrências de uma família: palavras de conteúdo em volta (±span, mesma frase), ampliadores e condições da frase. */
function occurrences(text: string, re: RegExp, span: number): Occurrence[] {
  const found: Occurrence[] = [];
  for (const sentence of sentencesOf(text)) {
    for (const match of sentence.matchAll(new RegExp(re.source, "g"))) {
      // A janela para no contraste ("mas", "só", "paga…"): o que vem depois dele não é o objeto da promessa.
      const words = (part: string) => part.split(" ").filter(Boolean);
      const beforeAll = words(sentence.slice(0, match.index));
      const cut = beforeAll.map((word, index) => (BREAK_RE.test(word) ? index : -1)).filter((index) => index >= 0).at(-1) ?? -1;
      const before = beforeAll.slice(cut + 1).slice(-span);
      const afterAll = words(sentence.slice((match.index ?? 0) + match[0].length));
      const stop = afterAll.findIndex((word) => BREAK_RE.test(word));
      const after = (stop >= 0 ? afterAll.slice(0, stop) : afterAll).slice(0, span);
      const near = [...before, ...after].join(" ");
      found.push({ keys: contentKeys([...before, ...after]), widen: WIDEN_RE.test(near), conditions: [...sentence.matchAll(CONDITION_RE)].map((item) => item[0]), sentence });
    }
  }
  return found;
}
/** O que a FONTE diz que é pago (palavras logo depois de "paga", "cobrado", "assinatura"…). */
function paidKeys(source: string): Set<string> {
  const keys = new Set<string>();
  for (const sentence of sentencesOf(source)) {
    for (const match of sentence.matchAll(PAID_RE)) {
      const after = sentence.slice((match.index ?? 0) + match[0].length).split(" ").filter(Boolean).slice(0, 4);
      for (const key of contentKeys(after)) keys.add(key);
    }
  }
  return keys;
}

/** Promessa do texto sem respaldo NO MESMO SENTIDO, CONDIÇÃO E ALCANCE da fonte — motivo, ou undefined. */
export function promiseScopeProblem(text: string, source: string, family: { name: string; re: RegExp; sourceRe?: RegExp }): string | undefined {
  const inText = occurrences(text, family.re, 5);
  if (!inText.length) return undefined;
  const inSource = occurrences(source, family.sourceRe ?? family.re, 6);
  if (!inSource.length) return `promessa (${family.name}) não está na pauta nem nos fatos verificados`;
  const paid = paidKeys(source);
  for (const claim of inText) {
    const conflict = [...claim.keys].filter((key) => paid.has(key) && !inSource.some((item) => item.keys.has(key)));
    if (conflict.length) return `promessa (${family.name}) sobre o que a fonte diz ser pago: "${claim.sentence.slice(0, 80)}"`;
    const objectKeys = [...claim.keys].filter((key) => !ENTRY.has(key));
    const matches = objectKeys.length
      ? inSource.filter((item) => objectKeys.some((key) => item.keys.has(key)))
      : inSource.filter((item) => !item.conditions.length);
    if (!matches.length) return objectKeys.length
      ? `promessa (${family.name}) com outro objeto: "${claim.sentence.slice(0, 80)}" — a fonte afirma só para "${inSource.map((item) => item.sentence.slice(0, 60)).join(" | ")}"`
      : `promessa (${family.name}) sem objeto, e a fonte só a afirma com condição`;
    if (claim.widen && !matches.some((item) => item.widen)) return `promessa (${family.name}) com alcance maior que o da fonte: "${claim.sentence.slice(0, 80)}"`;
    const kept = matches.find((item) => item.conditions.every((condition) => norm(text).replace(/[^a-z0-9%$ ]+/g, " ").replace(/\s+/g, " ").includes(condition)));
    if (!kept) return `promessa (${family.name}) sem a condição da fonte ("${matches[0].conditions.join("; ")}")`;
  }
  return undefined;
}

function unsupported(text: string, source: string): string | undefined {
  const src = norm(source);
  for (const match of norm(text).matchAll(NUMBER_RE)) {
    const token = match[0].replace(/\s+/g, " ").trim();
    if (token && /\d/.test(token) && !src.includes(token.replace(/^r\$\s?/, ""))) return `número/preço/prazo "${match[0].trim()}" não está na pauta nem nos fatos`;
  }
  const allowed = new Set(supportedPromiseFamilies(source));
  for (const family of PROMISE_FAMILIES) {
    const found = norm(text).match(family.re);
    if (found?.length && !allowed.has(family.name)) return `promessa "${found[0]}" (${family.name}) não está na pauta nem nos fatos verificados`;
    // Família presente na fonte: confere objeto, conflito com o que é pago, alcance e condições.
    if (found?.length && family.name !== "totalidade") {
      const problem = promiseScopeProblem(text, source, family);
      if (problem) return problem;
    }
  }
  return undefined;
}

/**
 * Confere o texto proposto. `source` = todo o texto da pauta + fatos comprovados (o que pode ser dito);
 * `originalCaption` = legenda da pauta (regra de URL); `allowUrl` = a marca permite endereço na legenda.
 */
/** Texto com parágrafos: normaliza quebras (\r\n), espaços dentro da linha e no máximo uma linha em branco entre parágrafos. */
export function cleanParagraphs(input: unknown, max: number): string {
  return String(input ?? "").replace(/\r\n?/g, "\n").split("\n").map((line) => line.replace(/[^\S\n]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max).trimEnd();
}
export function sanitizeAdvertisingCopy(raw: unknown, ctx: { source: string; originalCaption?: string; allowUrl?: boolean; slides?: number; requiredTexts?: readonly string[] }): AdvertisingCopy | undefined {
  const value = raw as Record<string, unknown> | undefined;
  if (!value || typeof value !== "object") return undefined;
  const rejected: AdvertisingCopy["rejected"] = [];
  const internalRemoved: NonNullable<AdvertisingCopy["internalRemoved"]> = [];
  const normalized: NonNullable<AdvertisingCopy["normalized"]> = [];
  const clean = (input: unknown, max: number) => String(input ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const allowUrl = ctx.allowUrl ?? URL_RE.test(ctx.originalCaption ?? "");
  const check = (field: "headline" | "support" | "caption" | "cta", input: string, limit: number) => {
    if (!input) return undefined;
    const reject = (reason: string, cls: RejectionClass) => { rejected.push({ field, reason, class: cls, text: input.slice(0, 300) }); return undefined; };
    // Instrução interna sai ANTES das outras travas: trecho separável sai e o resto segue; o campo inteiro = descartado.
    const stripped = stripInternalNotices(input, ctx.requiredTexts ?? []);
    if (stripped.removed.length) {
      if (!stripped.text) return reject(`instrução interna do motor, não texto para o consumidor ("${stripped.removed.join(" · ").slice(0, 80)}")`, "comercial_invalida");
      internalRemoved.push(...stripped.removed.map((text) => ({ field, text })));
    }
    const text = stripped.text;
    if (text.length > limit) return reject(`longo demais (${text.length} > ${limit} caracteres)`, "formato");
    if (!allowUrl && URL_RE.test(text)) return reject("contém URL/endereço, proibido pela regra da marca", "comercial_invalida");
    const claim = unsupported(text, ctx.source);
    if (claim) return reject(claim, rejectionClassOf(claim));
    if (field !== "caption" && producerInstruction(text)) return reject("é orientação de produção, não texto para o público", "comercial_invalida");
    return text;
  };
  const single = (ctx.slides ?? 1) <= 1;
  const headline = single ? check("headline", clean(value.headline, 200), 70) : undefined;
  // Apoio sem título não vale (a peça ficaria com o título da pauta e um apoio escrito para outro título).
  const support = headline ? check("support", clean(value.support, 300), 110) : undefined;
  // Chamada (pauta em camadas): mesmas travas do título — sem URL, sem promessa/número fora da fonte, não é orientação de produção.
  const cta = single && typeof value.cta === "string" ? check("cta", clean(value.cta, 200), 60) : undefined;
  // LEGENDA (10/12/2026): preserva os parágrafos do Diretor — só espaços dentro da linha e linhas vazias em excesso saem.
  // Título, apoio e chamada continuam numa linha só (são texto da arte).
  const captionText = cleanParagraphs(value.caption, 2600);
  const caption = captionText && norm(captionText).replace(/\s+/g, " ") !== norm(ctx.originalCaption ?? "").replace(/\s+/g, " ").trim() ? check("caption", captionText, 2200) : undefined;
  const extras = single && headline ? sanitizeExtras(value.extras, { ...ctx, allowUrl, taken: [headline, support, cta].filter((item): item is string => Boolean(item)) }, rejected, internalRemoved, normalized) : [];
  // Sem título aprovado, os complementares não são conferidos — e não somem calados: cada um fica registrado.
  if (single && !headline && Array.isArray(value.extras)) {
    for (const item of value.extras as Array<Record<string, unknown>>) {
      const text = String(item?.text ?? "").replace(/\s+/g, " ").trim();
      if (text) rejected.push({ field: "extra", reason: `"${text.slice(0, 60)}": o título do Diretor foi descartado — vale o texto da pauta, sem este complementar`, class: "formato", text, ...(item?.essential === true ? { essential: true } : {}) });
    }
  }
  return { ...(headline ? { headline } : {}), ...(support ? { support } : {}), ...(cta ? { cta } : {}), ...(caption ? { caption } : {}), ...(clean(value.rationale, 300) ? { rationale: clean(value.rationale, 300) } : {}), ...(extras.length ? { extras } : {}), rejected, ...(internalRemoved.length ? { internalRemoved } : {}), ...(normalized.length ? { normalized } : {}) };
}

/**
 * Confere os textos complementares (Diretor ou autorização do cliente) com as MESMAS travas do título: instrução interna sai,
 * sem URL proibida, sem número/preço/prazo/promessa fora da pauta e dos fatos, sem orientação de produção. Diferenças: curto
 * (até 6 palavras / 40 caracteres), tipo declarado e, em selo editorial e elemento tipográfico, o marcador de edição do
 * conceito ("Coleção 01") não é afirmação comercial — ranking nunca é. Informação comercial não tem exceção nenhuma.
 */
export function sanitizeExtras(raw: unknown, ctx: { source: string; allowUrl?: boolean; requiredTexts?: readonly string[]; taken?: readonly string[] },
  rejected: AdvertisingCopy["rejected"] = [], internalRemoved: NonNullable<AdvertisingCopy["internalRemoved"]> = [], normalized: NonNullable<AdvertisingCopy["normalized"]> = []): DeclaredExtra[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: DeclaredExtra[] = [];
  const seen = new Set((ctx.taken ?? []).map((item) => norm(item).replace(/[^a-z0-9]+/g, " ").trim()));
  const tooLong = (text: string) => text.length > EXTRA_MAX_CHARS || text.split(" ").length > EXTRA_MAX_WORDS;
  for (const item of list) {
    const value = item as Record<string, unknown> | undefined;
    const text = String(value?.text ?? "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    let kind = (EXTRA_KINDS as readonly string[]).includes(String(value?.kind)) ? String(value?.kind) as ExtraKind : undefined;
    const purpose = String(value?.purpose ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
    const source = value?.source === "cliente" ? "cliente" as const : "diretor" as const;
    const essential = value?.essential === true;
    const reject = (reason: string, cls: RejectionClass) => { rejected.push({ field: "extra", reason: `"${text.slice(0, 60)}": ${reason}`, class: cls, text, ...(essential ? { essential } : {}) }); };
    if (out.length >= MAX_EXTRAS) { reject(`além do limite de ${MAX_EXTRAS} textos complementares`, "formato"); continue; }
    if (!kind) { reject(`tipo não declarado (${EXTRA_KINDS.join(", ")})`, "formato"); continue; }
    const stripped = stripInternalNotices(text, ctx.requiredTexts ?? []);
    if (stripped.removed.length) {
      if (!stripped.text) { reject("instrução interna do motor, não texto para o consumidor", "comercial_invalida"); continue; }
      internalRemoved.push(...stripped.removed.map((part) => ({ field: "extra" as const, text: part })));
    }
    const kept = stripped.text;
    // NORMALIZAÇÃO DE ESTRUTURA (sem mudar a intenção): uma lista escrita como texto único, longa demais para um
    // complementar, vira lista de rótulos — cada rótulo é conferido sozinho, nos mesmos limites e travas.
    let items = kind === "rotulos" ? splitLabelList(kept) : [];
    if (kind === "rotulos" && !items.length) items = [kept];
    if (kind !== "rotulos" && tooLong(kept)) {
      const split = splitLabelList(kept);
      if (split.length >= 2 && split.every((part) => !tooLong(part))) {
        normalized.push({ field: "extra", from: kept, to: split, reason: `lista escrita como texto único (${kept.length} caracteres) — separada em ${split.length} rótulos, mesma intenção` });
        kind = "rotulos";
        items = split;
      }
    }
    const problemOf = (part: string, list: boolean): [string, RejectionClass] | undefined => {
      if (tooLong(part)) return [list ? `rótulo "${part.slice(0, 40)}" longo demais (até ${EXTRA_MAX_WORDS} palavras / ${EXTRA_MAX_CHARS} caracteres)` : `longo demais para texto complementar (até ${EXTRA_MAX_WORDS} palavras / ${EXTRA_MAX_CHARS} caracteres)`, "formato"];
      if (!ctx.allowUrl && URL_RE.test(part)) return ["contém URL/endereço, proibido pela regra da marca", "comercial_invalida"];
      const plain = norm(part);
      if (RANKING_RE.test(plain)) return ["ranking/superlativo sem comprovação", "comercial_invalida"];
      const editorial = kind === "selo_editorial" || kind === "tipografico";
      const claim = unsupported(editorial ? plain.replace(EDITION_MARKER_RE, " ") : part, ctx.source);
      if (claim) return [list ? `rótulo "${part.slice(0, 40)}": ${claim}` : claim, rejectionClassOf(claim)];
      if (producerInstruction(part)) return ["é orientação de produção, não texto para o público", "comercial_invalida"];
      // Lista não é atalho para nome novo: cada rótulo tem respaldo na pauta ou nos fatos.
      const loose = list ? ungroundedLabelWord(part, ctx.source) : undefined;
      if (loose) return [`rótulo "${part.slice(0, 40)}" sem respaldo na pauta nem nos fatos ("${loose}")`, "nao_comprovada"];
      return undefined;
    };
    if (kind === "rotulos") {
      // A lista vale inteira ou não vale: tirar um rótulo mudaria o sentido (3 de 4 lojas) — o motivo fica registrado.
      if (items.length > LIST_MAX_ITEMS) { reject(`lista com ${items.length} rótulos (até ${LIST_MAX_ITEMS})`, "formato"); continue; }
      if (items.join("").length > LIST_MAX_CHARS) { reject(`lista longa demais (${items.join("").length} > ${LIST_MAX_CHARS} caracteres somados)`, "formato"); continue; }
      const problem = items.map((part) => problemOf(part, true)).find(Boolean);
      if (problem) { reject(problem[0], problem[1]); continue; }
      const key = items.map((part) => norm(part).replace(/[^a-z0-9]+/g, " ").trim()).join(" | ");
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ text: items.join(" · "), kind, items, ...(purpose ? { purpose } : {}), source, ...(essential ? { essential } : {}) });
      continue;
    }
    const problem = problemOf(kept, false);
    if (problem) { reject(problem[0], problem[1]); continue; }
    const key = norm(kept).replace(/[^a-z0-9]+/g, " ").trim();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ text: kept, kind, ...(purpose ? { purpose } : {}), source, ...(essential ? { essential } : {}) });
  }
  return out;
}
