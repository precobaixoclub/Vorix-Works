/**
 * INTEGRIDADE DA INTENÇÃO CRIATIVA (09/12/2026, prova PBC-036b — nota 6,8: "o próprio motor prejudicou uma criação que
 * tinha condições de ser executada corretamente").
 *
 * O Diretor criou "A placa que aponta", que dependia dos nomes das quatro lojas nas placas; declarou os nomes num texto
 * só; a conferência do copy descartou a lista (limite de um complementar), a limpeza do pedido tirou os nomes, o gerador
 * desenhou placas vazias e a revisão reprovou a peça pela ausência deles. O motor mudou o conceito calado e pagou por isso.
 *
 * Regra: o motor pode recusar o que é proibido e normalizar o que veio num formato incompatível, mas NÃO pode seguir
 * produzindo depois de perder um elemento essencial do conceito aprovado. Este módulo (determinístico, sem IA, sem
 * custo) classifica cada transformação e devolve o que bloqueia — o piloto para ANTES do designer e do gasto pago.
 *
 * Classes (pedido do cliente, 09/12/2026):
 * - comercial_invalida — URL proibida, ranking, promessa fora do sentido da fonte, instrução interna, orientação de produção;
 * - nao_comprovada — número, preço, prazo ou nome que a pauta e os fatos não sustentam;
 * - formato — restrição técnica (tamanho, quantidade, tipo, diagramação): normalizar quando dá, senão registrar;
 * - complementar — texto complementar legítimo (passou nas travas);
 * - essencial — o conceito depende dele (o Diretor declarou ou o conceito o cita);
 * - decorativo — opcional: pode sair, com registro.
 */

export const INTEGRITY_CLASSES = Object.freeze({
  comercial_invalida: "informação comercial inválida",
  nao_comprovada: "informação não comprovada",
  formato: "restrição técnica de formato",
  complementar: "texto complementar legítimo",
  essencial: "elemento essencial do conceito",
  decorativo: "elemento decorativo opcional",
});

const plain = (text) => String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
// Mesmos separadores de lista do backend (advertising-copy.ts#splitLabelList — paridade conferida por teste).
const LIST_SPLIT = /\s*[·•|;]\s*|\s+\/\s+|,\s+/;
const LAST_JOIN = /\s+(?:e|ou|and|or|&)\s+/i;
export function splitLabels(text) {
  const parts = String(text ?? "").split(LIST_SPLIT).map((item) => item.trim()).filter(Boolean);
  if (parts.length < 2) return [];
  const joined = parts[parts.length - 1].split(LAST_JOIN).map((item) => item.trim()).filter(Boolean);
  return joined.length === 2 ? [...parts.slice(0, -1), ...joined] : parts;
}
/** Rótulos de um complementar bruto (lista escrita num texto só, ou o próprio texto). */
const labelsOf = (extra) => {
  const items = Array.isArray(extra?.items) ? extra.items.map(String).filter(Boolean) : [];
  if (items.length) return items;
  const text = String(extra?.text ?? "").trim();
  const split = splitLabels(text);
  return split.length ? split : text ? [text] : [];
};
/** Uma rejeição antiga (sem classe) pelo motivo — mesma regra de advertising-copy.ts#rejectionClassOf. */
export function classOfReason(reason = "") {
  if (/longo demais|além do limite|tipo não declarado|rótulos? (?:demais|vazio)|lista (?:longa|com)|título do Diretor foi descartado/i.test(reason)) return "formato";
  if (/não está na pauta nem nos fatos|sem respaldo/i.test(reason) && !/promessa/i.test(reason)) return "nao_comprovada";
  return "comercial_invalida";
}

/**
 * O texto do conceito aprovado onde um elemento essencial aparece: ideia, gancho, recurso visual, história, revelação,
 * os itens de viabilidade e o que o Diretor disse que cobre da pauta.
 */
function conceptText({ direction, feasibility, raw }) {
  const c = direction?.concept ?? {};
  return plain([c.idea, c.hook, c.visualDevice, c.story, c.reveal, c.closing,
    ...(Array.isArray(feasibility?.needs) ? feasibility.needs.map((item) => item?.what) : []),
    ...(Array.isArray(raw?.requiredCovered) ? raw.requiredCovered : []),
    ...(Array.isArray(raw?.concepts) ? raw.concepts.filter((item) => item?.id === raw?.chosen).flatMap((item) => [item.idea, item.visualDevice, item.hook]) : []),
  ].filter(Boolean).join(" \n "));
}

/**
 * ELEMENTOS ESSENCIAIS do conceito: os complementares que o Diretor marcou `essential` ou que o próprio conceito cita
 * (todos os rótulos aparecem na ideia/recurso/viabilidade), e os textos que a pauta exige literalmente.
 * Devolve [{ text, labels, kind, why }].
 */
export function essentialElements({ raw, direction, feasibility, requiredTexts = [] } = {}) {
  const concept = conceptText({ direction, feasibility, raw });
  const out = [];
  for (const extra of Array.isArray(raw?.copy?.extras) ? raw.copy.extras : []) {
    const text = String(extra?.text ?? "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    const labels = labelsOf(extra);
    const cited = labels.length > 0 && labels.every((label) => plain(label).length >= 3 && ` ${concept} `.includes(` ${plain(label)} `));
    if (extra?.essential === true || cited) out.push({ text, labels, kind: extra?.kind ?? null, why: extra?.essential === true ? "declarado essencial pelo Diretor" : "citado no conceito aprovado" });
  }
  for (const text of requiredTexts.map((item) => String(item ?? "").trim()).filter(Boolean)) out.push({ text, labels: [text], kind: "exigido_pela_pauta", why: "texto exigido literalmente pela pauta" });
  return out;
}

const sameLabels = (a = [], b = []) => a.length === b.length && a.every((item, index) => plain(item) === plain(b[index]));

/**
 * CONFERÊNCIA DO CONCEITO (depois da direção, antes de qualquer produção): o que a conferência do texto e a aplicação do
 * copy fizeram com a criação do Diretor. `applied` = o copy que a peça vai usar (screen) e `copyApplied` = o do Diretor
 * entrou (false = ficou o texto da pauta). Devolve { ok, essentials, blocking, transformations }.
 */
export function conceptIntegrity({ raw, direction, feasibility, requiredTexts = [], applied = {}, copyApplied = true } = {}) {
  const copy = direction?.copy ?? {};
  const essentials = essentialElements({ raw, direction, feasibility, requiredTexts }).filter((item) => item.kind !== "exigido_pela_pauta");
  const blocking = [];
  const transformations = [];
  const accepted = Array.isArray(copy.extras) ? copy.extras : [];
  const live = Array.isArray(applied?.extras) ? applied.extras : copyApplied ? accepted : [];
  for (const item of copy.normalized ?? []) transformations.push({ stage: "texto da peça (conferência do copy)", element: item.from, action: "normalizado", class: "formato", detail: item.reason });
  for (const item of essentials) {
    const kept = live.find((extra) => sameLabels(labelsOf(extra), item.labels) || plain(extra?.text) === plain(item.text));
    if (kept) continue;
    const okButDropped = accepted.find((extra) => sameLabels(labelsOf(extra), item.labels) || plain(extra?.text) === plain(item.text));
    if (okButDropped) {
      blocking.push({ element: item.text, class: "essencial", stage: "aplicação do texto do Diretor", reason: "o texto do Diretor não entrou na peça (ficou o da pauta) e este complementar essencial ficaria de fora" });
      continue;
    }
    const rejection = (copy.rejected ?? []).find((entry) => entry.field === "extra" && (plain(entry.text) === plain(item.text) || plain(entry.reason).includes(plain(item.text).slice(0, 40))));
    blocking.push({ element: item.text, class: rejection?.class ?? classOfReason(rejection?.reason), stage: "texto da peça (conferência do copy)",
      reason: rejection ? rejection.reason : "descartado sem motivo registrado", essentialWhy: item.why });
  }
  for (const entry of copy.rejected ?? []) {
    if (entry.field === "extra" && essentials.some((item) => plain(entry.text) === plain(item.text))) continue;
    transformations.push({ stage: "texto da peça (conferência do copy)", element: entry.text ?? entry.field, action: entry.field === "extra" ? "removido" : "substituído pelo texto da pauta", class: entry.class ?? classOfReason(entry.reason), detail: entry.reason });
  }
  for (const entry of copy.internalRemoved ?? []) transformations.push({ stage: "texto da peça (instrução interna)", element: entry.text, action: "trecho retirado", class: "comercial_invalida", detail: `campo ${entry.field}` });
  for (const entry of direction?.truncated ?? []) transformations.push({ stage: "registro do conceito", element: entry.field, action: "encurtado no fim de palavra", class: "formato", detail: `${entry.from} → ${entry.to} caracteres` });
  if (!copyApplied && copy.headline) transformations.push({ stage: "aplicação do texto do Diretor", element: copy.headline, action: "substituído pelo texto da pauta", class: "formato", detail: "texto do Diretor sem o texto exigido pela pauta" });
  return { ok: !blocking.length, essentials, blocking, transformations };
}

/**
 * CONFERÊNCIA DO PEDIDO FINAL (peça completa, híbrida, designer — antes do gasto/da sessão): todo rótulo essencial está no
 * texto que vai à ferramenta, entre aspas, e nenhuma frase removida da direção levou um essencial embora.
 * `request` = { prompt, removed?, undeclared? }. Devolve { ok, blocking, transformations }.
 */
export function requestIntegrity({ essentials = [], request = {}, stage = "pedido à ferramenta de produção" } = {}) {
  const text = plain(request.prompt);
  const quoted = new Set([...String(request.prompt ?? "").matchAll(/["“”«»]([^"“”«»\n]{1,160})["“”«»]/g)].map((match) => plain(match[1])));
  const blocking = [];
  const transformations = [];
  for (const item of essentials) {
    const missing = item.labels.filter((label) => !quoted.has(plain(label)) && !` ${text} `.includes(` ${plain(label)} `));
    if (missing.length) blocking.push({ element: item.text, class: "essencial", stage, reason: `ausente do pedido final: ${missing.map((label) => `"${label}"`).join(", ")}` });
  }
  for (const item of request.undeclared ?? []) {
    const hit = essentials.find((entry) => entry.labels.some((label) => plain(label) === plain(item.quote)));
    if (hit) blocking.push({ element: item.quote, class: "essencial", stage, reason: `frase da direção com texto essencial retirada por não estar declarada: "${String(item.sentence ?? "").slice(0, 160)}"` });
    else transformations.push({ stage, element: item.quote, action: "frase retirada", class: "decorativo", detail: "texto entre aspas fora do copy declarado" });
  }
  for (const sentence of request.removed ?? []) {
    if ((request.undeclared ?? []).some((item) => item.sentence && String(sentence).startsWith(String(item.sentence).slice(0, 60)))) continue;
    const hit = essentials.find((entry) => entry.labels.some((label) => ` ${plain(sentence)} `.includes(` ${plain(label)} `)));
    if (hit && !hit.labels.every((label) => ` ${text} `.includes(` ${plain(label)} `))) blocking.push({ element: hit.text, class: "essencial", stage, reason: `frase de diagramação removida levava o essencial: "${String(sentence).slice(0, 160)}"` });
    else transformations.push({ stage, element: String(sentence).slice(0, 120), action: "frase retirada", class: "formato", detail: "diagramação/cópia de pixels fora da direção de agência" });
  }
  for (const item of request.normalized ?? []) transformations.push({ stage, element: String(item.from).slice(0, 120), action: "normalizado", class: "formato", detail: `fragmento de diagramação retirado: ${item.removed.join(", ")}` });
  return { ok: !blocking.length, blocking, transformations };
}

/**
 * COMPATIBILIDADE DA ESTRATÉGIA com os essenciais: designer, peça completa e híbrida recebem o texto declarado inteiro
 * (conferido de novo no pedido/pacote); a composição do Diretor (composicao_ativos) só desenha o que está nos elementos do
 * layout; o compositor determinístico não desenha complementares. Essencial que a estratégia não desenha = bloqueio.
 */
export function strategyIntegrity({ strategy, essentials = [], layoutSpec } = {}) {
  const own = ["designer_programatico", "peca_completa_ia", "producao_hibrida"];
  if (!essentials.length || own.includes(strategy)) return { ok: true, blocking: [] };
  const blocking = [];
  if (strategy === "composicao_ativos" && Array.isArray(layoutSpec?.elements)) {
    const texts = ` ${plain(layoutSpec.elements.map((item) => item?.text ?? "").join(" \n "))} `;
    for (const item of essentials) {
      const missing = item.labels.filter((label) => !texts.includes(` ${plain(label)} `));
      if (missing.length) blocking.push({ element: item.text, class: "essencial", stage: "composição do Diretor (composicao_ativos)", reason: `a composição não tem elemento com ${missing.map((label) => `"${label}"`).join(", ")}` });
    }
    return { ok: !blocking.length, blocking };
  }
  for (const item of essentials) blocking.push({ element: item.text, class: "essencial", stage: `estratégia ${strategy ?? "do compositor"}`, reason: "o compositor desta estratégia não desenha textos complementares" });
  return { ok: false, blocking };
}

/** Mensagem única do bloqueio (prefixo PREFLIGHT: o piloto já trata como parada antes do gasto, sem refazer). */
export function integrityError(blocking = []) {
  const what = blocking.slice(0, 4).map((item) => `"${String(item.element).slice(0, 80)}" — ${INTEGRITY_CLASSES[item.class] ?? item.class}; etapa: ${item.stage}; ${item.reason}`).join(" | ");
  return `PREFLIGHT: INTEGRIDADE_CONCEITO — elemento essencial do conceito aprovado foi alterado antes da produção (${what}). A produção não continua: a peça sairia incompleta. Nada foi produzido nem gasto depois da direção.`;
}
