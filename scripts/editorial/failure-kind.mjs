/**
 * TIPO DE FALHA E SAÍDA DA FILA DE REVISÃO (10/12/2026, consolidação do motor de imagens). JavaScript puro (host).
 *
 * Toda execução que não termina em peça aprovada recebe UM tipo de falha, que diz o que a libera:
 * - "tecnica"   — provedor, cota, tempo, orçamento, credencial, código: espera e tenta de novo; não ensina a memória.
 * - "material"  — falta captura/foto/ativo, a tela não cabe, a pauta pede o que a Biblioteca não tem: volta quando a
 *                 Biblioteca ou a pauta mudam.
 * - "artistica" — execução visual abaixo do padrão (nota de arte < 7,0, paleta, legibilidade, montagem, tela ilegível):
 *                 nova tentativa da MESMA ideia depois de um intervalo.
 * - "criativa"  — conceito fraco ou refação que não resolveu: nova tentativa depois de um intervalo.
 * - "comercial" — texto não comprovado, informação falsa, produto infiel, pauta vencida: nunca publica; volta quando a
 *                 pauta é corrigida no Bolsão (ou depois de 14 dias, para uma nova tentativa com o Diretor).
 * - "decisao"   — reservada pelo usuário ou aguardando uma decisão dele (exceção artística): só sai pela decisão.
 * O vídeo tem fila própria nas mesmas entradas e NÃO é tocado aqui.
 */

export const FAILURE_KINDS = ["tecnica", "material", "artistica", "criativa", "comercial"];
export const FAILURE_LABELS = { tecnica: "técnica", material: "material", artistica: "artística", criativa: "criativa", comercial: "comercial", decisao: "decisão do usuário", video: "vídeo" };

const TECHNICAL = /COTA_|\bcota\b|usage limit|weekly limit|ORCAMENTO_IA|orçamento de chamadas|LIMITE_IMAGENS_PAGAS|GERACAO_INDISPONIVEL|PERFIL_PRODUCAO|CLAUDE_API_SEM_CHAVE|DIRETOR_INDISPONIVEL|ferramenta essencial|timeout|ETIMEDOUT|ECONNRESET|ENOENT|SIGTERM|SIGKILL|excedeu o horário|Conta social da marca indisponível|indisponível no momento|overloaded|\b5\d\d\b|API_OPENAI|não devolveu/i;
const MATERIAL = /MATERIAL_PENDENTE|IMPEDIMENTO|ATIVO_ESSENCIAL|PAUTA_INVIAVEL|material insuficiente|falta (?:a |o )?(?:foto|captura|material|ativo)|CAPTURE_NO_INTERFACE|CAPTURE_INCOMPLETE|texto essencial que a captura não mostra|palavra fatiada|não cabe|largura mínima|nenhuma largura|Material fora do workspace|PREFLIGHT: (?:a )?tela real|replanejamento da tela recusado/i;
const COMMERCIAL = /PAUTA_VENCIDA|TEXT_MISMATCH|TEXT_UNCONFIRMED|TEXT_IS_INSTRUCTION|INVENTED_DATA|reescreva no Bolsão|não comprovad|produto (?:infiel|diferente)|diferença material|QUALIDADE_MINIMA:[^—]*\bcomercial\b|fidelidade comercial/i;
const CREATIVE = /QUALIDADE_MINIMA:[^—]*\bcriativa\b|REFACAO_NAO_COMPROVADA|REFACAO_|conceito fraco|resgate conceitual|REPETITION|repetid[ao]|praticamente igual/i;
const ARTISTIC = /QUALIDADE_MINIMA:[^—]*\b(?:artística|consumidor)\b|BRAND_PALETTE_MISMATCH|paleta|UI_ILLEGIBLE|UI_MISSING|UI_ESSENTIAL_CUT|TEXT_ILLEGIBLE|TEXT_OVERFLOW|TEXT_OVER_OBJECT|OVERLAP|COMPOSITION_SCORE_LOW|QUALITY_SCORE_LOW|QUALITY_DEVICE|TOO_SMALL|SCENE_REVIEW_INCONCLUSIVE|Montagem:|contraste|ilegível|recorte|logo|Limite de \d tentativas|padrão de agência|domina o fundo|hierarquia/i;

/** Tipo de UMA falha pelo texto final (código + motivo). Sem sinal reconhecido: técnica (erro de execução). */
export function failureKindOf(message) {
  const text = String(message ?? "");
  // Ordem: o que impede de vez a comunicação vem antes da estética; a técnica só quando nada da peça foi julgado.
  if (MATERIAL.test(text) && !/^QUALITY_GATE:.*QUALIDADE_MINIMA/.test(text)) return "material";
  if (COMMERCIAL.test(text)) return "comercial";
  if (CREATIVE.test(text)) return "criativa";
  if (ARTISTIC.test(text)) return "artistica";
  if (TECHNICAL.test(text)) return "tecnica";
  return /^QUALITY_GATE/.test(text) ? "artistica" : "tecnica";
}

/** Tipo de uma entrada da fila de revisão (as antigas não têm o campo: lido do motivo). */
export function reviewHoldKind(entry) {
  const reason = String(entry?.reason ?? "");
  if (/^v[íi]deo:/i.test(reason)) return "video";
  if (/RESERVADA|pedido do usu[áa]rio|pelo cliente|exce[çc][ãa]o art[íi]stica pendente|aguarda (?:a )?decis[ãa]o/i.test(reason)) return "decisao";
  return FAILURE_KINDS.includes(entry?.failureKind) ? entry.failureKind : failureKindOf(reason);
}

/** Intervalos de nova tentativa (horas). */
export const RELEASE_HOURS = { tecnica: 24, artistica: 72, criativa: 72, comercial: 14 * 24, material: 14 * 24 };

/**
 * A pauta sai da fila? `facts` = { ideaUpdatedAt, libraryChangedAt } (ISO ou null), vindos do banco. Devolve
 * { release: boolean, kind, why }. Decisão do usuário e vídeo nunca saem sozinhos.
 */
export function reviewRelease(entry, facts = {}, nowMs = Date.now()) {
  const kind = reviewHoldKind(entry);
  if (kind === "video") return { release: false, kind, why: "fila do vídeo (fora desta regra)" };
  if (kind === "decisao") return { release: false, kind, why: "aguarda decisão do usuário" };
  const at = Date.parse(entry?.at ?? "");
  if (!Number.isFinite(at)) return { release: false, kind, why: "entrada sem data" };
  const after = (iso) => Number.isFinite(Date.parse(iso ?? "")) && Date.parse(iso) > at;
  if (after(facts.ideaUpdatedAt)) return { release: true, kind, why: "a pauta foi editada no Bolsão depois da retenção" };
  if (kind === "material" && after(facts.libraryChangedAt)) return { release: true, kind, why: "a Biblioteca da empresa recebeu material novo depois da retenção" };
  const hours = (nowMs - at) / 3_600_000;
  if (hours >= RELEASE_HOURS[kind]) return { release: true, kind, why: `${FAILURE_LABELS[kind]}: nova tentativa depois de ${Math.round(RELEASE_HOURS[kind] / 24 * 10) / 10} dia(s)` };
  return { release: false, kind, why: `${FAILURE_LABELS[kind]}: aguarda ${kind === "material" ? "material novo, edição da pauta ou " : kind === "comercial" ? "correção da pauta ou " : ""}o prazo de nova tentativa` };
}

/** Separa a fila: o que continua retido e o que volta ao Bolsão (com o motivo). */
export function splitReviewQueue(queue, factsByIdea = {}, nowMs = Date.now()) {
  const keep = [];
  const released = [];
  for (const entry of Array.isArray(queue) ? queue : []) {
    const decision = reviewRelease(entry, factsByIdea[entry?.ideaId] ?? {}, nowMs);
    if (decision.release) released.push({ ...entry, releasedAt: new Date(nowMs).toISOString(), releaseKind: decision.kind, releaseWhy: decision.why });
    else keep.push(entry);
  }
  return { keep, released };
}
