/**
 * PROVA DE CORREÇÃO DA REFAÇÃO (05/12/2026). Antes, a refação era reenviada se passasse no Quality Gate e não fosse
 * idêntica (hash) à reprovada — ninguém conferia se o MOTIVO do cliente tinha sido resolvido ("mesmo print" voltou
 * com outro print igual; "imagem sem relação" voltou com outra metáfora). Agora:
 *  1. a reescrita transforma o motivo em critérios verificáveis (o que precisa estar VISÍVEL na nova versão);
 *  2. antes de reenviar, um revisor olha a versão reprovada × a nova, tela a tela, e marca cada critério;
 *  3. não comprovou → 1 nova tentativa com o que faltou; falhou de novo → revisão manual (nunca reenvia no escuro).
 * Revisor indisponível (sem cota, erro) = inconclusivo: a arte produzida fica GUARDADA numa fila de validação pendente e
 * só é enviada depois de comprovada — nunca é reenviada como corrigida sem verificação, nem gerada de novo (05/12/2026).
 */

export const REDO_VERIFY_MODES = ["off", "observe", "enforce"];

/** VORIX_REDO_VERIFY: enforce (padrão) bloqueia o reenvio não comprovado; observe só registra; off desliga. */
export function redoVerifyMode(env = process.env) {
  const value = String(env.VORIX_REDO_VERIFY ?? "enforce").toLowerCase();
  return REDO_VERIFY_MODES.includes(value) ? value : "enforce";
}

/** Critérios vindos da reescrita: frases curtas, sem duplicatas, no máximo 5. Sem critério = usa o próprio motivo. */
export function redoCriteria(raw, reason, previousReasons = []) {
  const list = (Array.isArray(raw) ? raw : []).map((item) => String(item ?? "").replace(/\s+/g, " ").trim()).filter((item) => item.length >= 8);
  const unique = [...new Set(list)].slice(0, 6).map((item) => item.slice(0, 220));
  if (unique.length) return unique;
  // Sem critério da reescrita: o motivo atual e os anteriores desta pauta viram os critérios (nenhum pode voltar).
  return [...new Set([reason, ...previousReasons].map((item) => String(item ?? "").trim()).filter(Boolean))].slice(0, 4)
    .map((item) => `O problema apontado pelo cliente não aparece: "${item.slice(0, 200)}"`);
}

/** Motivos ANTERIORES da mesma pauta (sem o atual), na ordem — continuam valendo em todas as refações seguintes. */
export function previousReasonsOf(reasons, current) {
  const now = String(current ?? "").trim();
  const list = (Array.isArray(reasons) ? reasons : []).map((item) => String(item ?? "").trim()).filter((item) => item && item !== now);
  return [...new Set(list)].slice(-4);
}

export const redoVerifySchema = {
  type: "object", additionalProperties: false, required: ["criteria", "fixed", "problem"],
  properties: {
    criteria: { type: "array", items: { type: "object", additionalProperties: false, required: ["criterion", "met", "evidence"],
      properties: { criterion: { type: "string" }, met: { type: "boolean" }, evidence: { type: "string" } } } },
    fixed: { type: "boolean" },
    problem: { type: "string" },
  },
};

/**
 * Pedido ao revisor. `pairs`: telas comparadas, na ordem das imagens anexadas — para cada uma, a versão reprovada
 * (quando existe) e a nova. O revisor julga só o motivo do cliente, não gosto pessoal.
 */
export function redoVerifyPrompt({ reason, criteria, pairs, reasons = [] }) {
  const order = pairs.flatMap((pair) => [
    ...(pair.before ? [`tela ${pair.screen} — VERSÃO REPROVADA`] : []),
    `tela ${pair.screen} — VERSÃO NOVA`,
  ]);
  return [
    `Você confere se uma refação RESOLVEU o motivo pelo qual o cliente reprovou a arte. Não avalie gosto: avalie só se o problema apontado sumiu na versão nova e se ela não criou o mesmo problema de outra forma.`,
    `Motivo do cliente (literal): "${String(reason ?? "").slice(0, 600)}"`,
    ...(reasons.length > 1 ? [`Motivos de versões anteriores desta mesma pauta (também não podem voltar): ${reasons.slice(0, -1).map((item) => `"${String(item).slice(0, 200)}"`).join("; ")}`] : []),
    `Imagens anexadas, nesta ordem: ${order.map((item, index) => `${index + 1}) ${item}`).join(" | ")}.`,
    `Critérios a verificar (um item em criteria para cada, na mesma ordem, com o texto do critério):`,
    ...criteria.map((item, index) => `${index + 1}. ${item}`),
    `Para cada critério: met = true só se a VERSÃO NOVA mostra isso de forma visível e inequívoca; evidence = o que você vê na imagem que prova (ou nega), citando a tela.`,
    `fixed = true só se TODOS os critérios forem atendidos e o motivo do cliente não se aplicar mais à versão nova. problem = "" se fixed; senão, em uma frase, o que ainda falta corrigir (instrução para a próxima tentativa).`,
    `Exemplos de NÃO resolvido: o cliente reclamou de print repetido e a versão nova repete um print entre telas ou repete o da versão reprovada; reclamou de imagem sem relação com o texto e a nova traz outra metáfora genérica; reclamou de tela vazia e o aparelho continua sem a interface real.`,
  ].join("\n");
}

/** Leitura do veredito: fixed | not_fixed | inconclusive (revisor indisponível ou resposta incoerente). */
export function redoVerdict(raw, { criteria }) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.criteria) || typeof raw.fixed !== "boolean") {
    return { status: "inconclusive", failed: [], problem: "", checked: [] };
  }
  const checked = raw.criteria.slice(0, criteria.length).map((item, index) => ({
    criterion: String(item?.criterion ?? criteria[index] ?? "").slice(0, 220),
    met: item?.met === true,
    evidence: String(item?.evidence ?? "").slice(0, 300),
  }));
  // Critério sem resposta não conta como atendido.
  const failed = [...checked.filter((item) => !item.met).map((item) => item.criterion), ...criteria.slice(checked.length)];
  const fixed = raw.fixed === true && failed.length === 0;
  const problem = fixed ? "" : String(raw.problem ?? "").trim().slice(0, 400) || (failed[0] ? `Ainda não atendido: ${failed[0]}` : "O motivo do cliente continua presente na versão nova.");
  return { status: fixed ? "fixed" : "not_fixed", failed, problem, checked };
}

/**
 * Decisão depois do veredito. `finalAttempt`: já é a nova tentativa (feita com o que faltou na primeira).
 *  - fixed → envia; observe/off → envia (só registra);
 *  - inconclusive (revisor indisponível) → validação pendente: a arte fica guardada e é conferida depois, sem gerar de novo;
 *  - not_fixed na 1ª → nova tentativa (retry);
 *  - not_fixed na última → revisão manual.
 */
export function redoDecision({ mode, verdict, finalAttempt }) {
  if (mode === "off" || mode === "observe" || verdict.status === "fixed") return "submit";
  if (verdict.status === "inconclusive") return "pending_validation";
  return finalAttempt ? "manual_review" : "retry";
}

/** Validação pendente guardada há mais de 3 dias é descartada (a refação já foi substituída ou cancelada). */
export const PENDING_VALIDATION_MAX_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Telas a comparar: as que o motivo criticou (imagem), ou todas quando o escopo não diz. Motivo de REPETIÇÃO
 * ("mesmo print", "imagem igual") olha a série inteira — a repetição pode estar entre telas que o cliente não citou —
 * com a versão reprovada só das telas criticadas (no máximo 10 imagens por revisão).
 */
export function redoPairs({ previousImages = [], finalImages = [], imageScreens, allScreens = false }) {
  const scoped = Array.isArray(imageScreens) && imageScreens.length ? imageScreens : finalImages.map((_, index) => index + 1);
  const screens = allScreens ? finalImages.map((_, index) => index + 1).slice(0, 8) : scoped.slice(0, 5);
  const withBefore = new Set(allScreens ? scoped.slice(0, 2) : scoped);
  return screens.filter((screen) => finalImages[screen - 1]).map((screen) => ({
    screen, before: withBefore.has(screen) ? previousImages[screen - 1] ?? undefined : undefined, after: finalImages[screen - 1],
  }));
}

/** O motivo fala de repetição (mesmo print, mesma imagem, repetida, igual)? */
export const reasonIsRepetition = (reason) => /\b(mesm[oa]s?|repet\w*|igua(?:l|is)|duplicad\w*)\b/i.test(String(reason ?? "").normalize("NFD").replace(/\p{M}/gu, ""));

const drawn = (value) => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * TEXTO PRESERVADO NA REFAÇÃO (07/12/2026, prova CB5H): compara o texto efetivamente DESENHADO pelo renderizador
 * (evidência `quality.texts[].text`) com o texto da arte enviada — não os campos do plano. Sem caixa, acento e
 * pontuação. Devolve as divergências (vazio = igual) ou `undefined` quando a arte não traz o texto desenhado.
 */
export function keptTextDivergence(rendered, expected) {
  if (!Array.isArray(rendered) || !rendered.some((item) => typeof item?.text === "string") || !expected?.headline) return undefined;
  const of = (role) => rendered.filter((item) => item.role === role).map((item) => drawn(item.text)).join(" ").trim();
  const issues = [];
  if (of("headline") !== drawn(expected.headline)) issues.push(`título desenhado "${of("headline")}" ≠ o da arte enviada "${drawn(expected.headline)}"`);
  if (drawn(expected.body) && of("support") !== drawn(expected.body)) issues.push(`apoio desenhado "${of("support") || "(ausente)"}" ≠ o da arte enviada "${drawn(expected.body)}"`);
  return issues;
}
