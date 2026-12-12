/**
 * EDIÇÃO PARCIAL DA REFAÇÃO (12/12/2026, pura — copiada ao piloto). Antes, cada refação reenviava o pacote criativo
 * inteiro (~63 mil caracteres na PBC-029: competências, receitas, regras e o código todo) e pedia a REESCRITA de todos os
 * arquivos (17–21 mil tokens de saída por chamada). Agora:
 *  - a IA recebe o CONTEXTO EM CAMADAS (motor, marca, briefing, decisões aprovadas, estado atual, trechos relevantes,
 *    motivo e histórico) — cada camada medida, só o indispensável;
 *  - o código vai como RECORTE: as cenas pedidas, o que elas usam e o mapa da composição; cenas não relacionadas ficam
 *    de fora (marcadas como omitidas);
 *  - a resposta é um PATCH: trechos exatos { path, find, replace } — aplicados de forma ATÔMICA (tudo ou nada), cada
 *    `find` precisa existir UMA vez; reescrita de arquivo só com escopo "amplo" e justificativa técnica;
 *  - a diferença entre as versões fica registrada (arquivos, linhas, trechos), para saber exatamente o que mudou.
 */
import type { CompositionFile } from "./composition-check.js";

export type EditOp = { path: string; find: string; replace: string };
export type Rewrite = { path: string; content: string };
export type CopyChange = { scene: number; headline: string; voice: string };
export type EditPatch = { summary: string; scope: "local" | "amplo"; justification: string; edits: EditOp[]; rewrites: Rewrite[]; copy: CopyChange[] };
export type FileDiff = { path: string; added: number; removed: number; status: "alterado" | "novo" | "removido" };
export type DiffStats = { files: number; added: number; removed: number; perFile: FileDiff[] };

/** Parte do arquivo alterada além da qual uma edição "local" deixa de ser local (exige escopo amplo + justificativa). */
export const LOCAL_EDIT_SHARE = 0.4;
/** Justificativa mínima (caracteres) para alteração ampla. */
export const MIN_JUSTIFICATION = 20;

/**
 * LIMITE TÉCNICO EXPLÍCITO DO MOTIVO DA REFAÇÃO (12/12/2026). O pedido do cliente era cortado em 600 caracteres sem
 * aviso — a instrução chegava ao editor pela metade. Agora o motivo segue INTEGRAL até 12.000 caracteres (muito acima de
 * qualquer mensagem real de WhatsApp); só acima disso o texto é encurtado, com um aviso visível do tamanho original,
 * para o editor saber que há mais e o registro guardar o motivo inteiro.
 */
export const REDO_REASON_LIMIT = 12000;
export function redoReasonText(reason: string, limit = REDO_REASON_LIMIT): string {
  const text = String(reason ?? "");
  return text.length <= limit ? text : `${text.slice(0, limit)} [PEDIDO ENCURTADO PELO LIMITE TÉCNICO: ${text.length} caracteres no original, ${limit} enviados]`;
}

const str = { type: "string" } as const;
/** Schema da edição parcial (estrito: todo campo presente; listas vazias quando não se aplica). */
export const partialEditSchema = {
  type: "object", additionalProperties: false, required: ["summary", "scope", "justification", "edits", "rewrites", "copy"],
  properties: {
    summary: str,
    scope: { type: "string", enum: ["local", "amplo"] },
    justification: str,
    edits: { type: "array", maxItems: 40, items: { type: "object", additionalProperties: false, required: ["path", "find", "replace"], properties: { path: str, find: str, replace: str } } },
    rewrites: { type: "array", maxItems: 2, items: { type: "object", additionalProperties: false, required: ["path", "content"], properties: { path: str, content: str } } },
    copy: { type: "array", maxItems: 8, items: { type: "object", additionalProperties: false, required: ["scene", "headline", "voice"], properties: { scene: { type: "integer" }, headline: str, voice: str } } },
  },
} as const;

const count = (hay: string, needle: string) => { let n = 0; for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) n += 1; return n; };
const linesOf = (s: string) => (s === "" ? [] : s.split("\n"));

/** Linhas adicionadas/removidas entre dois textos (LCS por linha). Puro. */
export function lineDiff(a: string, b: string): { added: number; removed: number } {
  const ops = diffOps(linesOf(a), linesOf(b));
  return { added: ops.filter((o) => o.k === "+").length, removed: ops.filter((o) => o.k === "-").length };
}

type Op = { k: " " | "+" | "-"; line: string; a: number; b: number };
function diffOps(A: readonly string[], B: readonly string[]): Op[] {
  // Prefixo e sufixo comuns fora da tabela (arquivos grandes com mudança pequena ficam baratos).
  let p = 0; while (p < A.length && p < B.length && A[p] === B[p]) p += 1;
  let s = 0; while (s < A.length - p && s < B.length - p && A[A.length - 1 - s] === B[B.length - 1 - s]) s += 1;
  const a = A.slice(p, A.length - s), b = B.slice(p, B.length - s);
  const n = a.length, m = b.length;
  const L: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) for (let j = m - 1; j >= 0; j -= 1) L[i]![j] = a[i] === b[j] ? L[i + 1]![j + 1]! + 1 : Math.max(L[i + 1]![j]!, L[i]![j + 1]!);
  const ops: Op[] = [];
  for (let i = 0; i < p; i += 1) ops.push({ k: " ", line: A[i]!, a: i, b: i });
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { ops.push({ k: " ", line: a[i]!, a: p + i, b: p + j }); i += 1; j += 1; }
    else if (j < m && (i >= n || L[i]![j + 1]! >= L[i + 1]![j]!)) { ops.push({ k: "+", line: b[j]!, a: p + i, b: p + j }); j += 1; }
    else { ops.push({ k: "-", line: a[i]!, a: p + i, b: p + j }); i += 1; }
  }
  for (let k = 0; k < s; k += 1) ops.push({ k: " ", line: A[A.length - s + k]!, a: A.length - s + k, b: B.length - s + k });
  return ops;
}

/** Diferença legível (formato unificado, 2 linhas de contexto) de UM arquivo. Puro. */
export function unifiedDiff(path: string, a: string, b: string, context = 2): string {
  const ops = diffOps(linesOf(a), linesOf(b));
  const changed = ops.map((o, i) => (o.k === " " ? -1 : i)).filter((i) => i >= 0);
  if (!changed.length) return "";
  const out = [`--- a/${path}`, `+++ b/${path}`];
  let k = 0;
  while (k < changed.length) {
    let from = Math.max(0, changed[k]! - context), to = Math.min(ops.length - 1, changed[k]! + context);
    while (k + 1 < changed.length && changed[k + 1]! - context <= to + 1) { k += 1; to = Math.min(ops.length - 1, changed[k]! + context); }
    const hunk = ops.slice(from, to + 1);
    const aStart = (hunk.find((o) => o.k !== "+")?.a ?? hunk[0]!.a) + 1, bStart = (hunk.find((o) => o.k !== "-")?.b ?? hunk[0]!.b) + 1;
    out.push(`@@ -${aStart},${hunk.filter((o) => o.k !== "+").length} +${bStart},${hunk.filter((o) => o.k !== "-").length} @@`);
    for (const o of hunk) out.push(`${o.k}${o.line}`);
    k += 1; from = to;
  }
  return out.join("\n");
}

/** O que mudou entre duas versões da composição (arquivos e linhas) + a diferença legível. Puro. */
export function diffFiles(prev: readonly CompositionFile[], next: readonly CompositionFile[]): DiffStats & { patch: string } {
  const before = new Map(prev.map((f) => [f.path, f.content])), after = new Map(next.map((f) => [f.path, f.content]));
  const perFile: FileDiff[] = [], patches: string[] = [];
  for (const path of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    const a = before.get(path), b = after.get(path);
    if (a === b) continue;
    const d = lineDiff(a ?? "", b ?? "");
    perFile.push({ path, ...d, status: a === undefined ? "novo" : b === undefined ? "removido" : "alterado" });
    patches.push(unifiedDiff(path, a ?? "", b ?? ""));
  }
  return { files: perFile.length, added: perFile.reduce((x, f) => x + f.added, 0), removed: perFile.reduce((x, f) => x + f.removed, 0), perFile, patch: patches.filter(Boolean).join("\n") };
}

const COMPOSITION_PATH = /^src\/video\/(?:Video\.tsx|parts\/[A-Za-z0-9_-]+\.tsx?)$/;

/**
 * Aplica o patch de forma ATÔMICA: qualquer trecho ausente, repetido, arquivo inexistente ou reescrita sem justificativa
 * = nada muda (devolve os erros). Edição "local" que altera mais de 40% de um arquivo exige escopo amplo justificado.
 */
export function applyPatch(files: readonly CompositionFile[], patch: Pick<EditPatch, "scope" | "justification" | "edits" | "rewrites">): { ok: true; files: CompositionFile[]; stats: DiffStats; patch: string } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const work = new Map(files.map((f) => [f.path, f.content]));
  const amplo = patch.scope === "amplo" && String(patch.justification ?? "").trim().length >= MIN_JUSTIFICATION;
  if (!(patch.edits?.length || patch.rewrites?.length)) return { ok: false, errors: ["patch vazio: nenhuma alteração"] };
  if (patch.rewrites?.length && !amplo) errors.push(`reescrita de arquivo exige escopo "amplo" com justificativa técnica (≥ ${MIN_JUSTIFICATION} caracteres)`);
  for (const [n, e] of (patch.edits ?? []).entries()) {
    const cur = work.get(e.path);
    if (cur === undefined) { errors.push(`edição ${n + 1}: arquivo inexistente ${e.path}`); continue; }
    if (!e.find) { errors.push(`edição ${n + 1}: trecho a localizar vazio`); continue; }
    const hits = count(cur, e.find);
    if (hits !== 1) { errors.push(`edição ${n + 1} (${e.path}): o trecho a localizar aparece ${hits} vez(es) — precisa ser exato e único`); continue; }
    if (e.find === e.replace) { errors.push(`edição ${n + 1}: substituição idêntica ao original`); continue; }
    work.set(e.path, cur.replace(e.find, () => e.replace));
  }
  for (const r of patch.rewrites ?? []) {
    if (!COMPOSITION_PATH.test(r.path)) { errors.push(`reescrita fora da composição: ${r.path}`); continue; }
    if (!r.content?.trim()) { errors.push(`reescrita vazia: ${r.path}`); continue; }
    work.set(r.path, r.content);
  }
  if (errors.length) return { ok: false, errors };
  const next = [...work].map(([path, content]) => ({ path, content }));
  const order = new Map(files.map((f, i) => [f.path, i]));
  next.sort((a, b) => (order.get(a.path) ?? 999) - (order.get(b.path) ?? 999));
  const d = diffFiles(files, next);
  if (!amplo) for (const f of d.perFile) {
    const total = Math.max(1, linesOf(work.get(f.path) ?? "").length);
    if (Math.max(f.added, f.removed) / total > LOCAL_EDIT_SHARE) return { ok: false, errors: [`${f.path}: a edição "local" altera ${Math.round((Math.max(f.added, f.removed) / total) * 100)}% do arquivo — alteração ampla só com escopo "amplo" e justificativa técnica`] };
  }
  const { patch: text, ...stats } = d;
  return { ok: true, files: next, stats, patch: text };
}

/** Falas/títulos novos SÓ nas cenas pedidas (1-based). Cena fora do pedido = erro (nada muda). Puro. */
export function applyCopyChanges<C extends { scenes: { headline: string; voice: string }[] }>(copy: C, changes: readonly CopyChange[], allowed: readonly number[]): { ok: true; copy: C; changed: number[] } | { ok: false; errors: string[] } {
  const errors: string[] = [], changed: number[] = [];
  const scenes = copy.scenes.map((s) => ({ ...s }));
  for (const c of changes ?? []) {
    const k = Math.trunc(c.scene);
    if (k < 1 || k > scenes.length) { errors.push(`fala da cena ${c.scene}: cena inexistente`); continue; }
    const cur = scenes[k - 1]!;
    const headline = String(c.headline ?? "").trim() || cur.headline, voice = String(c.voice ?? "").trim() || cur.voice;
    if (headline === cur.headline && voice === cur.voice) continue;
    if (allowed.length && !allowed.includes(k)) { errors.push(`a fala/título da cena ${k} mudou, mas o pedido é só para a(s) cena(s) ${allowed.join(", ")}`); continue; }
    scenes[k - 1] = { ...cur, headline, voice }; changed.push(k);
  }
  return errors.length ? { ok: false, errors } : { ok: true, copy: { ...copy, scenes }, changed };
}

// ----------------------------------------------------------------------------------------------------------------
// RECORTE DO CÓDIGO: cenas pedidas + o que elas usam + mapa da composição.

type Decl = { name: string; start: number; end: number; text: string; component: boolean };
const DECL = /^(?:export\s+)?(?:const|let|function|class|type|interface)\s+([A-Za-z_$][\w$]*)/;
/** Declarações de topo de um arquivo TSX (comentários imediatamente acima entram na declaração). Puro. */
export function topDeclarations(src: string): { preamble: string; decls: Decl[] } {
  const lines = src.split("\n");
  const starts: { line: number; name: string }[] = [];
  lines.forEach((l, i) => { const m = DECL.exec(l); if (m) starts.push({ line: i, name: m[1]! }); });
  const begin = (i: number) => { let s = i; while (s > 0 && /^\s*(\/\/|\/\*\*?|\*)/.test(lines[s - 1]!) && !DECL.test(lines[s - 1]!)) s -= 1; return s; };
  const decls: Decl[] = starts.map((d, k) => {
    const s = begin(d.line), e = k + 1 < starts.length ? begin(starts[k + 1]!.line) : lines.length;
    const text = lines.slice(s, e).join("\n");
    return { name: d.name, start: s, end: e, text, component: /^[A-Z]/.test(d.name) && /<[A-Za-z][\w.]*[\s/>]/.test(text) && /=>|function|return/.test(text) };
  });
  return { preamble: lines.slice(0, decls[0]?.start ?? lines.length).join("\n"), decls };
}

/** Componentes de cena na ordem em que a composição (Video) os usa. null = mapa não reconhecido. Puro. */
export function sceneComponents(src: string, sceneCount: number): string[] | null {
  const { decls } = topDeclarations(src);
  const comps = new Set(decls.filter((d) => d.component && d.name !== "Video").map((d) => d.name));
  const video = decls.find((d) => d.name === "Video");
  if (!video) return null;
  const order: string[] = [];
  const scan = (text: string) => { for (const m of text.matchAll(/\b([A-Z][A-Za-z0-9_]*)\b/g)) if (comps.has(m[1]!) && !order.includes(m[1]!)) order.push(m[1]!); };
  scan(video.text);
  // Lista de cenas declarada fora do Video (const SCENES = [S0, S1, …]).
  if (order.length < sceneCount) for (const d of decls) if (!d.component && /=\s*\[/.test(d.text) && video.text.includes(d.name)) scan(d.text);
  const direct = order.filter((n) => !decls.some((d) => d.name !== n && d.component && order.includes(d.name) && new RegExp(`<${n}\\b`).test(d.text) && d.name !== "Video"));
  return direct.length === sceneCount ? direct : order.length === sceneCount ? order : null;
}

/**
 * Recorte do código para a edição: com as cenas pedidas (1-based) e o mapa reconhecido, vão o preâmbulo, as constantes,
 * as cenas pedidas, os componentes que elas (e o Video) usam e o Video; as outras cenas viram uma linha "omitida".
 * Sem cena indicada ou mapa não reconhecido = arquivos inteiros. Puro.
 */
export function codeExcerpt(files: readonly CompositionFile[], scenes: readonly number[], sceneCount: number): { text: string; full: boolean; omitted: string[]; map?: string[] } {
  const whole = () => ({ text: files.map((f) => `--- ${f.path}\n${f.content}`).join("\n"), full: true, omitted: [] as string[] });
  const video = files.find((f) => /(^|\/)Video\.tsx$/.test(f.path));
  if (!video || !scenes.length) return { ...whole(), ...(video ? { map: sceneComponents(video.content, sceneCount) ?? undefined } : {}) } as ReturnType<typeof codeExcerpt>;
  const map = sceneComponents(video.content, sceneCount);
  if (!map) return whole();
  const { preamble, decls } = topDeclarations(video.content);
  const byName = new Map(decls.map((d) => [d.name, d]));
  const keep = new Set<string>(["Video", ...scenes.map((k) => map[k - 1]).filter(Boolean) as string[]]);
  // Fecho transitivo dos componentes usados pelas cenas mantidas (helpers como Wheel, Slam…).
  for (let changed = true; changed;) {
    changed = false;
    for (const name of [...keep]) for (const m of (byName.get(name)?.text ?? "").matchAll(/\b([A-Z][A-Za-z0-9_]*)\b/g)) {
      const d = byName.get(m[1]!);
      if (d?.component && !keep.has(d.name) && !map.includes(d.name)) { keep.add(d.name); changed = true; }
    }
  }
  const omitted: string[] = [];
  const parts = [preamble, ...decls.map((d) => {
    if (!d.component || keep.has(d.name)) return d.text;
    const k = map.indexOf(d.name);
    omitted.push(d.name);
    return `// [OMITIDO: ${d.name}${k >= 0 ? ` = cena ${k + 1}` : ""} — ${d.end - d.start} linhas, fora do pedido; NÃO edite]`;
  })];
  // Outros arquivos (parts/*): só os usados pelo que foi mantido.
  const keptText = parts.join("\n");
  const others = files.filter((f) => f !== video).map((f) => {
    const exported = [...f.content.matchAll(/export\s+(?:const|function)\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1]!);
    const used = exported.some((n) => new RegExp(`\\b${n}\\b`).test(keptText));
    if (!used) omitted.push(f.path);
    return used ? `--- ${f.path}\n${f.content}` : `--- ${f.path}\n// [OMITIDO — ${f.content.split("\n").length} linhas, não usado pelas cenas do pedido]`;
  });
  return { text: [`--- ${video.path}\n${keptText}`, ...others].join("\n"), full: false, omitted, map };
}

// ----------------------------------------------------------------------------------------------------------------
// CONTEXTO EM CAMADAS (medido) e o pedido da edição parcial.

export type RedoBrief = {
  brand: { name: string; tone?: string; palette?: Record<string, string>; design?: { font?: string; ink?: string; paper?: string; accent?: string }; profile?: { logoBackground?: string } };
  idea: { title: string; message?: string; cta?: string };
  concept?: { name?: string; idea?: string };
  facts: readonly string[];
  materials?: readonly { file: string; kind: string; label?: string }[];
  internal?: { codes: readonly string[] };
  narration?: boolean;
};
export type ContextSection = { name: string; text: string; chars: number };

export const EDIT_RULES = `Você é o editor de motion de uma agência e faz uma EDIÇÃO PARCIAL numa composição Remotion (React/TSX, 1080×1920, 30 fps) JÁ APROVADA. Responda só o JSON do schema.
REGRAS DA EDIÇÃO: altere SÓ o necessário para resolver o pedido; o resto (outras cenas, materiais, textos, transições, tempos, direção de arte) fica IDÊNTICO.
- "edits": trechos { path, find, replace }; "find" é um trecho EXATO e ÚNICO copiado do código abaixo (inclua 1–3 linhas de contexto para ser único); "replace" é o trecho novo. Várias edições pequenas > uma grande.
- Nunca edite trechos marcados como OMITIDOS. Os tempos vêm de ../lib/vorix/timing (presos à locução): não altere.
- "rewrites" (reescrever um arquivo inteiro) só com "scope": "amplo" e "justification" técnica; no caso normal "scope": "local", "rewrites": [] e "justification" curta.
- "copy": só se a FALA ou o título de uma cena precisar mudar (cena numerada a partir de 1, frase completa); senão [].
- Materiais: só os arquivos de public/ listados (staticFile). Números e fatos: só os listados em FATOS.
- "summary": o que mudou e por quê (2 frases).`;

/** Camadas do contexto da refação (cada uma medida em caracteres; ausente = não enviada). Puro. */
export function redoContextSections(o: {
  brief: RedoBrief; copy: { hook?: string; cta?: string; scenes: readonly { headline: string; voice: string }[] }; files: readonly CompositionFile[];
  reason: string; interpretation: string; scenes: readonly number[]; sceneTimes?: readonly { start: number; end: number }[];
  measured?: readonly string[]; history?: readonly string[]; direction?: string; rules?: string;
}): { sections: ContextSection[]; excerpt: ReturnType<typeof codeExcerpt> } {
  const b = o.brief, n = o.copy.scenes.length;
  const excerpt = codeExcerpt(o.files, o.scenes, n);
  const map = excerpt.map;
  const sec = (name: string, text: string | undefined | false): ContextSection[] => (text ? [{ name, text, chars: text.length }] : []);
  const design = b.brand.design;
  const sections = [
    ...sec("motor", o.rules ?? EDIT_RULES),
    ...sec("marca", `MARCA ${b.brand.name}${b.brand.tone ? ` — tom: ${b.brand.tone}` : ""}. PALETA: ${Object.entries(b.brand.palette ?? {}).map(([k, v]) => `${k} ${v}`).join(", ")}${design ? `. Design: fonte "${design.font ?? ""}", tinta ${design.ink ?? ""}, papel ${design.paper ?? ""}, destaque ${design.accent ?? ""}` : ""}${b.brand.profile?.logoBackground ? `. LOGO: ${b.brand.profile.logoBackground}` : ""}.`),
    ...sec("briefing", `PAUTA: ${b.idea.title}${b.idea.message ? ` — ${b.idea.message}` : ""}${b.idea.cta ? ` | chamada: ${b.idea.cta}` : ""}.${b.concept?.name ? ` CONCEITO APROVADO: "${b.concept.name}"${b.concept.idea ? ` — ${b.concept.idea}` : ""}.` : ""}\nFATOS (únicos números/dados permitidos): ${b.facts.join(" | ")}${b.internal?.codes.length ? `\nINTERNO (nunca na tela nem na fala): ${b.internal.codes.join(", ")}` : ""}`),
    ...sec("decisoes", `DECISÕES CRIATIVAS APROVADAS (mantenha): ${o.direction ? `conceito de direção: ${o.direction.slice(0, 400)}. ` : ""}${o.copy.scenes.map((s, i) => `cena ${i + 1}: título "${s.headline}" / fala "${s.voice}"`).join(" | ")}${o.copy.cta ? ` | chamada final: "${o.copy.cta}"` : ""}.${b.materials?.length ? `\nMATERIAIS (public/): ${b.materials.map((m) => `${m.file} [${m.kind}]${m.label ? ` ${m.label.slice(0, 60)}` : ""}`).join(" | ")}` : ""}`),
    ...sec("estado", `ESTADO ATUAL: ${o.files.map((f) => `${f.path} (${f.content.split("\n").length} linhas)`).join(", ")}.${map ? ` Mapa das cenas: ${map.map((c, i) => `cena ${i + 1} = ${c}${o.sceneTimes?.[i] ? ` (${o.sceneTimes[i]!.start.toFixed(1)}–${o.sceneTimes[i]!.end.toFixed(1)} s)` : ""}`).join(", ")}.` : ""}${o.measured?.length ? `\nMEDIDO NA VERSÃO ATUAL (sem IA): ${o.measured.slice(0, 12).join(" | ")}` : ""}`),
    ...sec("codigo", `CÓDIGO ${excerpt.full ? "COMPLETO" : "RELEVANTE (cenas fora do pedido omitidas)"}:\n${excerpt.text}`),
    ...sec("motivo", `REFAÇÃO PEDIDA PELO CLIENTE: "${redoReasonText(o.reason)}"\nInterpretação: ${o.interpretation}${o.scenes.length ? `; cena(s) ${o.scenes.join(", ")}` : ""}.`),
    ...sec("historico", o.history?.length ? `PEDIDOS ANTERIORES (já atendidos; não desfaça): ${o.history.slice(-3).map((h) => `"${h.slice(0, 160)}"`).join(" | ")}` : false),
  ];
  return { sections, excerpt };
}

export const joinSections = (sections: readonly ContextSection[]): string => sections.map((s) => s.text).join("\n\n");
export const sectionSizes = (sections: readonly ContextSection[]): string => sections.map((s) => `${s.name} ${s.chars}`).join(", ");

/** Valida a saída da IA no formato do patch (campos e tipos), sem confiar no schema do provedor. Puro. */
export function readPatch(out: unknown): EditPatch | null {
  const o = out as Partial<EditPatch> | null;
  if (!o || typeof o !== "object" || !Array.isArray(o.edits) || !Array.isArray(o.rewrites) || !Array.isArray(o.copy)) return null;
  const okEdit = (e: unknown): e is EditOp => typeof (e as EditOp)?.path === "string" && typeof (e as EditOp)?.find === "string" && typeof (e as EditOp)?.replace === "string";
  if (!o.edits.every(okEdit)) return null;
  if (!o.rewrites.every((r) => typeof r?.path === "string" && typeof r?.content === "string")) return null;
  if (!o.copy.every((c) => Number.isFinite(Number(c?.scene)) && typeof c?.voice === "string" && typeof c?.headline === "string")) return null;
  return { summary: String(o.summary ?? ""), scope: o.scope === "amplo" ? "amplo" : "local", justification: String(o.justification ?? ""), edits: o.edits, rewrites: o.rewrites, copy: o.copy };
}
