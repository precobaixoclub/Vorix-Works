/**
 * ESTUDO COMPARATIVO DO REVISOR AUDIOVISUAL (12/12/2026 — estudo autorizado; SUBSTITUIÇÃO EM PRODUÇÃO NÃO autorizada).
 * Compara o modelo atual da revisão do vídeo com alternativas mais econômicas sobre VÍDEOS EXISTENTES com AVALIAÇÃO
 * HUMANA (aprovados e reprovados pelo cliente, com o motivo escrito). Puro: recebe os casos já executados e mede.
 *
 * Caso: { id, human: { verdict: "approve" | "reject", reasons: string[] }, results: { [modelo]: { verdict, findings[],
 *   inputTokens, outputTokens, ms } } }. Métricas por modelo:
 *  - defeitos reais identificados (reprovado pelo humano E reprovado pelo modelo com achado que casa o motivo);
 *  - falsos negativos (humano reprovou, modelo aprovou) e falsos positivos (humano aprovou, modelo reprovou);
 *  - composição (motivo humano de composição/enquadramento/legibilidade pego) e identidade da marca;
 *  - consumo (tokens) e tempo;
 *  - PERDAS em relação ao modelo de referência: casos em que a referência pegou o defeito real e o candidato não.
 * Regra de aceitação (não negociável): o candidato só é elegível se NÃO perder nenhum defeito real que a referência pega
 * e não tiver mais falsos negativos; a economia nunca justifica aprovar vídeo com defeito que o atual identificaria.
 */
const plain = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** Termos de defeito (forma reduzida) usados para casar o achado do modelo com o motivo humano. */
const DEFECT_TERMS = ["cortad", "pequen", "ilegiv", "contrast", "area segura", "sobrepost", "repetid", "repeti", "borrad", "desfoc", "ritmo", "rapid", "lent", "voz", "narra", "locu", "logo", "preco", "cor", "enquadr", "fundo", "roleta", "celular", "texto", "legenda", "musica", "corte", "transi", "estampa", "marca"];
const COMPOSITION = /(cortad|pequen|ilegiv|contrast|area segura|sobrepost|enquadr|fundo|borrad|desfoc|celular|tamanho|posi)/;
const BRAND = /(marca|logo|cor|paleta|tom|identidade|fonte)/;
const STOP = new Set(["o", "a", "os", "as", "de", "da", "do", "das", "dos", "e", "em", "no", "na", "que", "um", "uma", "com", "para", "por", "ficou", "esta", "muito", "mais", "cena"]);
const words = (t) => plain(t).split(/[^a-z0-9$]+/).filter((w) => w.length >= 4 && !STOP.has(w));

/** O achado do modelo descreve o mesmo defeito do motivo humano? (termo de defeito em comum ou ≥ 2 palavras em comum). */
export function matchesReason(findings = [], reasons = []) {
  const f = plain(findings.join(" ")), r = plain(reasons.join(" "));
  if (!f || !r) return false;
  if (DEFECT_TERMS.some((t) => f.includes(t) && r.includes(t))) return true;
  const fw = new Set(words(f));
  return words(r).filter((w) => fw.has(w)).length >= 2;
}

const rejects = (v) => v === "reject" || v === "revise" || v === "needs_revision";

/** Métricas por modelo + perdas em relação à referência + elegibilidade. */
export function scoreStudy(cases, { reference } = {}) {
  const models = [...new Set(cases.flatMap((c) => Object.keys(c.results ?? {})))];
  const out = {};
  for (const m of models) {
    const s = { cases: 0, realDefects: 0, caught: 0, falseNegatives: 0, falsePositives: 0, trueNegatives: 0, composition: { total: 0, caught: 0 }, brand: { total: 0, caught: 0 }, inputTokens: 0, outputTokens: 0, ms: 0, missedVsReference: [] };
    for (const c of cases) {
      const r = c.results?.[m];
      if (!r) continue;
      s.cases += 1; s.inputTokens += r.inputTokens ?? 0; s.outputTokens += r.outputTokens ?? 0; s.ms += r.ms ?? 0;
      const humanReject = rejects(c.human?.verdict);
      const modelReject = rejects(r.verdict);
      if (humanReject) {
        s.realDefects += 1;
        const hit = modelReject && matchesReason(r.findings, c.human.reasons);
        if (hit) s.caught += 1;
        if (!modelReject) s.falseNegatives += 1;
        const reason = plain(c.human.reasons.join(" "));
        if (COMPOSITION.test(reason)) { s.composition.total += 1; if (hit) s.composition.caught += 1; }
        if (BRAND.test(reason)) { s.brand.total += 1; if (hit) s.brand.caught += 1; }
        const ref = reference && reference !== m ? c.results?.[reference] : undefined;
        if (ref && rejects(ref.verdict) && matchesReason(ref.findings, c.human.reasons) && !hit) s.missedVsReference.push(c.id);
      } else if (modelReject) s.falsePositives += 1; else s.trueNegatives += 1;
    }
    out[m] = { ...s, avgInputTokens: s.cases ? Math.round(s.inputTokens / s.cases) : null, avgOutputTokens: s.cases ? Math.round(s.outputTokens / s.cases) : null, avgMs: s.cases ? Math.round(s.ms / s.cases) : null };
  }
  if (reference && out[reference]) for (const m of models) {
    if (m === reference) { out[m].eligible = null; continue; }
    const why = [];
    if (out[m].missedVsReference.length) why.push(`perdeu ${out[m].missedVsReference.length} defeito(s) real(is) que a referência pega`);
    if (out[m].falseNegatives > out[reference].falseNegatives) why.push(`mais falsos negativos (${out[m].falseNegatives} × ${out[reference].falseNegatives})`);
    if (out[m].falsePositives > out[reference].falsePositives + 1) why.push(`mais falsos positivos (${out[m].falsePositives} × ${out[reference].falsePositives})`);
    if (out[m].cases < out[reference].cases) why.push("não avaliou todos os casos");
    out[m].eligible = why.length === 0;
    out[m].notEligibleBecause = why;
  }
  return out;
}

/**
 * Casos do estudo a partir do banco (somente leitura): versões programáticas com decisão HUMANA — aprovada pelo cliente ou
 * reprovada com o motivo escrito (pedido de refação da versão filha). Não inclui reprovação só da revisão automática.
 */
export const STUDY_CASES_SQL = `select v.id, v.workspace_id, v.number, v.status,
  (select c.request from video_versions c where c.parent_version_id = v.id and c.request ilike 'Refação pedida pelo cliente:%' order by c.created_at limit 1) as human_reason
from video_versions v where v.draft ? 'programmatic' and (v.status = 'approved' or exists (select 1 from video_versions c where c.parent_version_id = v.id and c.request ilike 'Refação pedida pelo cliente:%'))
order by v.created_at`;
