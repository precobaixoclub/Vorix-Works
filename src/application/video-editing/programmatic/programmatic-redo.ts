/**
 * REFAÇÃO POR MOTIVO no fluxo programático (pura — copiada ao piloto). O motivo do cliente é interpretado e só a ETAPA
 * responsável é refeita, reaproveitando materiais, código, locução e render sempre que tecnicamente possível:
 * - música (trocar, tirar, volume)  → só o fechamento de áudio (sem IA, sem render);
 * - voz (outra voz, sem narração)   → nova locução; tempos das cenas reajustados no código SEM IA (SCENE_TIMES) e render
 *                                      só se os tempos mudarem além da tolerância; sem narração → só fechamento;
 * - defeito MEDIDO (área segura, texto pequeno/cortado, contraste, aparelho cortado pela borda) → REFAÇÃO TÉCNICA:
 *   ajuste determinístico sem IA (layout-fit), medido numa prévia ANTES do render completo; sem solução = diagnóstico;
 * - texto / cena / composição / ritmo → REFAÇÃO CRIATIVA por UM ÚNICO agente editor (12/12/2026):
 *     estúdio habilitado → o estúdio edita (edição localizada, olha a prévia, para quando o pedido está resolvido);
 *     estúdio indisponível → EDIÇÃO PARCIAL (patch atômico de trechos, programmatic-edit.ts);
 *   nunca os dois em sequência (antes: uma chamada reescrevia TODO o código e o estúdio editava de novo o mesmo código);
 * - pedido misto → o agente faz só a parte criativa; a parte técnica é do ajuste determinístico.
 * Em toda refação que renderiza, a mesma verificação roda antes do render completo e uma vez depois dele (sem IA).
 * Orçamento e tetos próprios; o que muda entre as versões fica registrado (arquivos, linhas, trechos, motivo de parada).
 */
import { animationPrompt, copyNumbersCheck, lastSpoken, PROGRAMMATIC_BUDGET, sceneTimesFromSpeech, spokenNumbers, usageSummary, type CallUsage, type ProgrammaticBrief, type ProgrammaticOutput } from "./programmatic-brief.js";
import { checkComposition, type CompositionFile } from "./composition-check.js";
import { reviewRender, studioCall, type FinalRender, type Narration, type ProgrammaticPorts, type RenderFailure, type RenderReview, type SceneTime } from "./programmatic-production.js";
import type { ContentDip } from "./transition-check.js";
import { fitPass, gridFrames, layoutDefects, layoutDiagnostics, type FitOptions, type LayoutFit } from "./layout-fit.js";
import { applyCopyChanges, applyPatch, diffFiles, joinSections, readPatch, redoContextSections, sectionSizes, LOCAL_EDIT_SHARE, MIN_JUSTIFICATION, redoReasonText, type DiffStats } from "./programmatic-edit.js";

export const REDO_BUDGET = { creativeCalls: 1, compileFixes: 1, inputTokens: 120_000 } as const;
/** Diferença máxima entre os tempos de cena antigos e os novos para manter o render (s). */
export const RETIME_TOLERANCE = 0.3;

export type RedoTarget = "music" | "voice" | "text" | "scene" | "composition" | "pace" | "fit";
export type MusicChange = { mode?: "none" | "auto" | "library"; mood?: "elegant" | "pop" | "cinematic"; gainDeltaDb?: number };
export type VoiceChange = { voice?: string; off?: boolean; /** Regravar com a MESMA voz (pronúncia, preço lido errado). */ rerecord?: boolean };
export type RedoClassification = { targets: RedoTarget[]; scenes: number[]; music?: MusicChange; voice?: VoiceChange; /** O que o ajuste determinístico trata além do padrão. */ fit?: Pick<FitOptions, "media" | "clipText">; matched: string[] };

const plain = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const ORDINALS: Record<string, number> = { primeira: 1, segunda: 2, terceira: 3, quarta: 4, quinta: 5, sexta: 6, setima: 7, oitava: 8 };

/** Interpreta o motivo (regras explícitas e auditáveis; o que não casar vira ajuste de composição pela IA). */
export function classifyRedo(reason: string, sceneCount = 6): RedoClassification {
  const full = plain(reason);
  // DEFEITO MEDIDO DE LAYOUT (11/12/2026): frases do controle técnico (área segura, zona da interface, texto pequeno,
  // contraste, fora do quadro) se resolvem pelo código, sem IA. Saem do texto antes das demais regras.
  // O sujeito ("o texto", "a letra", "o preço") vai junto: é o defeito medido, não um pedido de mudar o texto.
  const FIT_RE = /((?:(?:o|os|a|as) )?(?:texto|letra|fonte|titulo|preco|valor|rotulo|legenda)s? (?:(?:esta|estao|ficou|ficaram|saiu|sairam|muito|bem|meio|na|no|da|do) ){0,3}(?:pequen\w*|ilegive\w*|miud\w*|cortad\w*|sobrepost\w*|fora da area segura|fora da area|fora do quadro)|(?:fora da |na )?area segura|zonas? (?:da|de) (?:interface|tela|instagram|tiktok|reels|botoes)|coluna de botoes|pouco contraste|sem contraste|contraste\w*(?: baixo| fraco)?)/g;
  // APARELHO/IMAGEM CORTADA PELA BORDA (12/12/2026, PBC-029 "celular cortado no final"): geometria medida, sem IA.
  const DEVICE_RE = /((?:(?:o|os|a|as) )?(?:celular|aparelho|smartphone|iphone|mockup|notebook|tablet|monitor|telefone)s? (?:(?:esta|estao|ficou|ficaram|saiu|sairam|muito|bem|meio|um pouco|na|no|da|do) ){0,3}(?:cortad\w*|fora do quadro|saindo do quadro|pela metade))/g;
  const deviceHits = [...full.matchAll(DEVICE_RE)].map((m) => m[0]);
  const fitHits = [...full.replace(DEVICE_RE, " ").matchAll(FIT_RE)].map((m) => m[0]);
  const t = full.replace(DEVICE_RE, " ").replace(FIT_RE, " ");
  const targets = new Set<RedoTarget>(), matched: string[] = [];
  const hit = (target: RedoTarget, re: RegExp) => { const m = re.exec(t); if (m) { targets.add(target); matched.push(`${target}: "${m[0]}"`); } return Boolean(m); };
  let music: MusicChange | undefined, voice: VoiceChange | undefined;
  if (hit("music", /\b(musica|trilha|som de fundo|batida|fundo musical)\b/)) {
    music = {};
    if (/\b(sem|tira\w*|remov\w*)\s+(a\s+)?(musica|trilha)/.test(t)) music.mode = "none";
    else if (/(animad|energi|agitad|alegr|pra cima)/.test(t)) { music.mode = "auto"; music.mood = "pop"; }
    else if (/(calm|suave|tranquil|elegant|leve)/.test(t)) { music.mode = "auto"; music.mood = "elegant"; }
    else if (/(epic|cinemat|intens|dramat)/.test(t)) { music.mode = "auto"; music.mood = "cinematic"; }
    if (/(mais baix|abaix|volume alto|muito alta|atrapalha)/.test(t)) music.gainDeltaDb = -4;
    else if (/(mais alt|aument|muito baix)/.test(t)) music.gainDeltaDb = 3;
  }
  if (hit("voice", /\b(voz|narra\w*|locu\w*|locutor\w*|sotaque)\b/)) {
    voice = {};
    if (/\b(sem|tira\w*|remov\w*)\s+(a\s+)?(voz|narra|locu)/.test(t)) voice.off = true;
    else if (/(masculin|homem)/.test(t)) voice.voice = "pm_alex";
    else if (/(feminin|mulher)/.test(t)) voice.voice = "pf_dora";
    else if (/(grave|madur)/.test(t)) voice.voice = "pm_santa";
    // 03/12/2026: "a narração ao falar os preços não ficou legal" — a fala saiu errada; regrava com a mesma voz.
    if (!voice.off && /(pronunc\w*|falou errad\w*|fala errad\w*|leu errad\w*|lendo errad\w*|errou|precos?|valor\w*|numero\w*|reais|centavos|porcent\w*|ao falar|na fala|falando)/.test(t)) voice.rerecord = true;
  }
  hit("text", /\b(texto|frase|escrit\w*|titulo|palavra|cta|chamada|ortograf\w*|portugues|troca\w* (?!(?:a |o |de )?(?:voz|musica|trilha|narra|locu))\S.{0,40} por|mud\w* (?!(?:a |o |de )?(?:voz|musica|trilha|narra|locu))\S.{0,30} para)\b/);
  hit("composition", /\b(composi\w*|layout|enquadr\w*|tamanho|pequen\w*|grande|cor|cores|fundo|posi\w*|centraliz\w*|vazi\w*|logo|imagem|foto|produto|tela)\b/);
  hit("pace", /\b(ritmo|rapid\w*|devagar|lent\w*|longo|curto|demor\w*|corrid\w*|aceler\w*)\b/);
  if (fitHits.length || deviceHits.length) { targets.add("fit"); matched.push(`fit: ${[...deviceHits, ...fitHits].slice(0, 3).map((h) => `"${h}"`).join(", ")}`); }
  const scenes = new Set<number>();
  for (const m of t.matchAll(/cena\s*(\d)/g)) scenes.add(Number(m[1]));
  for (const [w, n] of Object.entries(ORDINALS)) if (new RegExp(`\\b${w}\\s+cena\\b`).test(t)) scenes.add(n);
  if (/\b(inicio|comeco|abertura)\b/.test(t)) scenes.add(1);
  if (/\b(final|fim|encerramento|ultima cena)\b/.test(t)) scenes.add(sceneCount);
  if (scenes.size) hit("scene", /cena|inicio|comeco|abertura|final|fim|encerramento/);
  // "música"/"voz" puros não pedem IA. Se nada casou, é ajuste de composição pela IA (com o motivo literal).
  if (!targets.size) { targets.add("composition"); matched.push("sem regra: ajuste de composição pela IA com o motivo literal"); }
  // Palavras de composição que só qualificam a música/voz ("música de fundo") não puxam a IA.
  if (targets.has("composition") && (targets.has("music") || targets.has("voice")) && !/(composi|layout|enquadr|tamanho|pequen|posi|centraliz|vazi|logo|imagem|foto|produto|tela)/.test(t)) targets.delete("composition");
  const fit: FitOptions = { ...(deviceHits.length ? { media: true } : {}), ...(fitHits.some((h) => /cortad/.test(h)) ? { clipText: true } : {}) };
  return { targets: [...targets], scenes: [...scenes].filter((n) => n >= 1 && n <= sceneCount).sort(), ...(music ? { music } : {}), ...(voice ? { voice } : {}), ...(Object.keys(fit).length ? { fit } : {}), matched };
}

export type RedoPlan = { aiEdit: boolean; narrate: boolean; finishOnly: boolean; reuse: string[]; unclear?: string; /** Só ajuste determinístico de layout (sem IA). */ fitOnly?: boolean };
export function planRedo(c: RedoClassification): RedoPlan {
  const onlyAudio = c.targets.every((x) => x === "music" || x === "voice");
  if (onlyAudio && c.targets.includes("voice") && !c.voice?.voice && !c.voice?.off && !c.voice?.rerecord) return { aiEdit: false, narrate: false, finishOnly: false, reuse: [], unclear: "pedido sobre a voz sem dizer qual mudança (outra voz? sem narração?): vai para a pessoa decidir" };
  if (onlyAudio && c.targets.includes("music") && !c.music?.mode && c.music?.gainDeltaDb === undefined && !c.targets.includes("voice")) return { aiEdit: false, narrate: false, finishOnly: false, reuse: [], unclear: "pedido sobre a música sem dizer qual mudança (outra? mais baixa? sem música?): vai para a pessoa decidir" };
  // Só defeito medido de layout (com ou sem a cena indicada): ajuste determinístico, sem IA, reaproveitando todo o resto.
  if (c.targets.includes("fit") && c.targets.every((x) => x === "fit" || x === "scene")) return { aiEdit: false, narrate: false, finishOnly: false, fitOnly: true, reuse: ["materiais preparados", "código da composição", "locução", "decisões criativas"] };
  const aiEdit = c.targets.some((x) => x === "text" || x === "scene" || x === "composition" || x === "pace");
  const narrate = !aiEdit && c.targets.includes("voice") && !c.voice?.off && Boolean(c.voice?.voice || c.voice?.rerecord);
  const finishOnly = !aiEdit && !narrate;
  const reuse = ["materiais preparados", ...(aiEdit ? [] : ["código da composição"]), ...(narrate || aiEdit ? [] : ["locução"]), ...(finishOnly ? ["render visual"] : [])];
  return { aiEdit, narrate, finishOnly, reuse };
}

/** Reajusta os tempos no CÓDIGO sem IA: substitui `export const SCENE_TIMES = [...]` e `DURATION_IN_FRAMES`. null = código sem a constante. */
export function retimeCode(files: readonly CompositionFile[], times: readonly SceneTime[], seconds: number): CompositionFile[] | null {
  const video = files.find((f) => /(^|\/)Video\.tsx$/.test(f.path));
  if (!video) return null;
  // Código novo lê os tempos de ../lib/vorix/timing (gravado pelo sistema a cada render): nada a reescrever.
  if (/from\s*["'](?:\.\.\/)+lib\/vorix\/timing["']/.test(video.content)) return [...files];
  const re = /export const SCENE_TIMES(\s*:\s*[^=]+)?\s*=\s*\[[\s\S]*?\];/;
  if (!re.test(video.content)) return null;
  const literal = `[${times.map((t) => `{ start: ${t.start.toFixed(2)}, end: ${t.end.toFixed(2)} }`).join(", ")}]`;
  let content = video.content.replace(re, (_m, type: string | undefined) => `export const SCENE_TIMES${type ? type.trimEnd() : ""} = ${literal};`);
  content = content.replace(/export const DURATION_IN_FRAMES\s*=\s*\d+\s*;/, `export const DURATION_IN_FRAMES = ${Math.round(seconds * 30)};`);
  return files.map((f) => (f === video ? { ...f, content } : f));
}

const maxShift = (a: readonly SceneTime[] | undefined, b: readonly SceneTime[]) => (a && a.length === b.length ? Math.max(...b.map((t, i) => Math.max(Math.abs(t.start - a[i]!.start), Math.abs(t.end - a[i]!.end)))) : Infinity);

/** @deprecated (12/12/2026) pedido de REESCRITA COMPLETA; a refação usa a edição parcial (programmatic-edit.ts). */
export function redoPrompt(b: ProgrammaticBrief, prev: { files: readonly CompositionFile[]; copy: ProgrammaticOutput["copy"]; sceneTimes?: readonly SceneTime[] }, reason: string, c: RedoClassification): string {
  const code = prev.files.map((f) => `--- ${f.path}\n${f.content}`).join("\n");
  return `${animationPrompt(b, code, "", prev.sceneTimes ? [...prev.sceneTimes] : undefined).split("STORYBOARD APROVADO:")[0]}
REFAÇÃO PEDIDA PELO CLIENTE: "${redoReasonText(reason)}"
Interpretação: ${c.targets.join(", ")}${c.scenes.length ? `; cena(s) ${c.scenes.join(", ")}` : ""}.
Mude SÓ o que o pedido exige${c.scenes.length ? ` (nas cenas ${c.scenes.join(", ")})` : ""}; mantenha IDÊNTICO todo o resto: mesma copy das outras cenas, mesmos materiais, mesma estrutura, mesmas transições e o mesmo SCENE_TIMES. Se a fala de uma cena precisar mudar, mude só a frase dela em "copy.scenes" (o sistema grava a locução de novo e reajusta os tempos). Devolva TODOS os arquivos e a copy completa.

COPY ATUAL: ${JSON.stringify(prev.copy)}
CÓDIGO ATUAL:
${code}`;
}

export type RedoMode = "tecnica" | "criativa" | "mista";
export type RedoEditor = "nenhum" | "estudio" | "parcial";
/** Registro da edição (o que mudou e por quê): modo, editor, justificativa, diferença, contexto enviado, motivo de parada. */
export type RedoEdit = { mode: RedoMode; editor: RedoEditor; why: string; stop: string; summary?: string; scope?: "local" | "amplo"; justification?: string; stats?: DiffStats; patch?: string; context?: string; copyChanged?: number[]; renders: number; diagnostics?: string[] };

export type RedoInput = {
  brief: ProgrammaticBrief;
  reason: string;
  prev: { files: CompositionFile[]; copy: ProgrammaticOutput["copy"]; narration?: Narration; sceneTimes?: SceneTime[]; seconds: number; video?: string; voice?: string; fits?: LayoutFit[];
    /** Problemas medidos na revisão da versão anterior, conceito da direção e pedidos anteriores (contexto indispensável). */
    problems?: readonly string[]; direction?: string; history?: readonly string[] };
};
export type RedoResult =
  | { ok: true; classification: RedoClassification; plan: RedoPlan; kind: "finish-only" | "rerender"; video?: string; narration?: Narration; voice?: string; narrationOff?: boolean; music?: MusicChange; code: CompositionFile[]; copy: ProgrammaticOutput["copy"]; sceneTimes?: SceneTime[]; seconds: number; fits: LayoutFit[]; layoutFit?: { fixed: string[]; unresolved: string[]; renders: number }; transitions?: { dips: ContentDip[]; measured: boolean }; review?: RenderReview; copyCheck?: ReturnType<typeof copyNumbersCheck>; usage: ReturnType<typeof usageSummary>; calls: CallUsage[]; notes: string[]; steps: string[]; edit: RedoEdit }
  | { ok: false; classification: RedoClassification; blocked: { stage: string; reason: string }; usage: ReturnType<typeof usageSummary>; calls: CallUsage[]; notes: string[]; steps: string[]; edit: RedoEdit };

/** Alteração além de 40% de um arquivo só com escopo "amplo" e justificativa técnica. null = dentro do escopo. Puro. */
export function scopeViolation(prev: readonly CompositionFile[], stats: DiffStats, scope: "local" | "amplo" | undefined, justification: string | undefined): string | null {
  if (scope === "amplo" && String(justification ?? "").trim().length >= MIN_JUSTIFICATION) return null;
  for (const f of stats.perFile) {
    const total = Math.max(1, (prev.find((p) => p.path === f.path)?.content ?? "").split("\n").length);
    const share = Math.max(f.added, f.removed) / total;
    if (f.status === "alterado" && share > LOCAL_EDIT_SHARE) return `${f.path}: a edição altera ${Math.round(share * 100)}% do arquivo sem justificativa técnica de alteração ampla`;
  }
  return null;
}

export async function redoProgrammaticVideo(input: RedoInput, ports: ProgrammaticPorts & { narrateWith?(voices: readonly string[], voice: string): ReturnType<NonNullable<ProgrammaticPorts["narrate"]>> }): Promise<RedoResult> {
  const { brief, prev } = input;
  const scenesN = prev.copy.scenes.length;
  const classification = classifyRedo(input.reason, scenesN);
  const plan = planRedo(classification);
  const calls: CallUsage[] = [], notes: string[] = [], steps: string[] = [`interpretação: ${classification.matched.join("; ")}`, `reaproveitado: ${plan.reuse.join(", ")}`];
  const now = ports.now ?? Date.now;
  // Todo render da refação é contado (prévias de verificação, base do agente, final e ajustes).
  let renders = 0;
  const renderPreview: ProgrammaticPorts["renderPreview"] = (...a) => { renders += 1; return ports.renderPreview(...a); };
  const renderFinal: ProgrammaticPorts["renderFinal"] = (...a) => { renders += 1; return ports.renderFinal(...a); };
  const spent = () => calls.reduce((a, c) => a + c.inputTokens, 0);
  let creative = 0, fixes = 0;
  const fitOpts: FitOptions = { ...(classification.fit ?? {}) };
  const mode: RedoMode = !plan.aiEdit ? "tecnica" : classification.targets.includes("fit") ? "mista" : "criativa";
  const edit: RedoEdit = { mode, editor: "nenhum", why: plan.aiEdit ? "" : plan.fitOnly ? "defeito medido: ajuste determinístico, sem IA" : "só áudio/locução: sem edição da composição", stop: "", renders: 0 };
  const blocked = (stage: string, reason: string): RedoResult => ({ ok: false, classification, blocked: { stage, reason }, usage: usageSummary(calls), calls, notes, steps, edit: { ...edit, renders, stop: edit.stop || `bloqueado em ${stage}` } });
  if (plan.unclear) return blocked("interpretacao", plan.unclear);
  steps.push(`modo: ${mode === "tecnica" ? "técnica" : mode}`);
  const askEdit = async (stage: string, prompt: string, kind: "creative" | "fix") => {
    if (!ports.askEdit) return null;
    if (kind === "creative" ? creative >= REDO_BUDGET.creativeCalls : fixes >= REDO_BUDGET.compileFixes) return null;
    if (spent() >= REDO_BUDGET.inputTokens) return null;
    if (kind === "creative") creative += 1; else fixes += 1;
    const t0 = now();
    const r = await ports.askEdit(stage, prompt);
    calls.push({ stage, ms: now() - t0, inputTokens: r.usage.inputTokens, cachedInputTokens: r.usage.cachedInputTokens, outputTokens: r.usage.outputTokens });
    return r.output;
  };
  // Ajustes medidos da versão anterior continuam valendo enquanto o código for o mesmo.
  let fits: LayoutFit[] = [...(prev.fits ?? [])];
  ports.setFits?.(fits);
  const fitLog = { fixed: [] as string[], unresolved: [] as string[], renders: 0 };
  const brandInk = brief.brand.design?.ink;
  const music = classification.music;
  const narrationOff = Boolean(classification.voice?.off);
  // 1) Só fechamento: música, volume ou tirar a narração → mesmo render, mesma locução (sem IA, sem render).
  if (plan.finishOnly) {
    steps.push("refeito: só o fechamento de áudio");
    return { ok: true, classification, plan, kind: "finish-only", ...(prev.video ? { video: prev.video } : {}), ...(prev.narration && !narrationOff ? { narration: prev.narration } : {}), ...(narrationOff ? { narrationOff } : {}), ...(music ? { music } : {}), code: prev.files, copy: prev.copy, ...(prev.sceneTimes ? { sceneTimes: prev.sceneTimes } : {}), seconds: prev.seconds, fits, usage: usageSummary(calls), calls, notes, steps, edit: { ...edit, renders, stop: "só fechamento de áudio" } };
  }
  let files = prev.files, copy = prev.copy, narration = prev.narration, sceneTimes = prev.sceneTimes, seconds = prev.seconds;
  const voice = classification.voice?.voice ?? prev.voice;
  const spans = () => (sceneTimes?.length ? sceneTimes : [{ start: 0, end: seconds }]);
  const timing = () => (sceneTimes ? { times: sceneTimes, seconds } : undefined);
  let checkN = 0;
  // VERIFICAÇÃO (sem IA): prévia em grade de 0,5 s com o layout medido → ajuste → confere. `first` = prévia já feita.
  const preCheck = async (first?: { ok: true; sheet: string; layout?: import("./render-review.js").LayoutSample[] }) => {
    if (!ports.setFits) return undefined;
    const r = await fitPass({ scenes: spans(), fits, ...(brandInk ? { brandInk } : {}), ...fitOpts, measure: async (f) => { ports.setFits!(f); const pv = await renderPreview(files, gridFrames(seconds), `verificacao-${++checkN}`, timing()); return pv.ok ? pv : null; } }, first);
    fits = r.fits; ports.setFits(fits);
    fitLog.renders += r.renders; fitLog.fixed.push(...r.fixed); fitLog.unresolved = r.unresolved;
    if (r.applied) steps.push(`ajuste determinístico antes do render (sem IA): ${r.before} → ${r.after} defeito(s) medido(s)`);
    return r;
  };
  // 1b) REFAÇÃO TÉCNICA: nenhuma chamada de IA. Sem solução geométrica = diagnóstico para a pessoa decidir.
  if (plan.fitOnly) {
    if (!ports.setFits) return blocked("ajuste", "ajuste determinístico indisponível neste motor (sem gastar IA)");
    const r = await preCheck();
    if (!r?.applied) { edit.stop = "diagnóstico sem solução determinística"; return blocked("ajuste", `diagnóstico sem IA — ${r && r.before === 0 ? "nenhum defeito medido na prévia (área segura, fonte mínima, contraste, texto ou aparelho cortado): o pedido precisa de outra mudança" : (r?.unresolved ?? []).slice(0, 4).join("; ") || "sem ajuste possível"}. Nenhuma chamada de IA foi feita; uma edição pela IA depende da sua decisão.`.slice(0, 900)); }
    steps.push("refeito: só o ajuste geométrico/contraste medido (código, locução e criação reaproveitados)");
    edit.stop = "defeito medido resolvido sem IA";
  }
  // 2) REFAÇÃO CRIATIVA/MISTA: UM agente editor. Antes dele, o sistema MEDE a versão atual (sem IA): o agente recebe os
  // fatos (o que está cortado, ampliado, repetido…) em vez de procurá-los, e a parte técnica fica com o ajuste.
  if (plan.aiEdit) {
    let measured: string[] = [...(prev.problems ?? [])].map((x) => String(x).slice(0, 200));
    const base = await renderPreview(files, ports.setFits ? gridFrames(seconds) : [0], "refacao-base", timing());
    let baseline: number | undefined;
    if (base.ok && base.layout?.length) {
      baseline = layoutDefects(base.layout, spans()).length;
      const diag = layoutDiagnostics(base.layout, spans());
      const focus = classification.scenes.length ? diag.filter((d) => !/^cena \d/.test(d) || classification.scenes.some((k) => d.startsWith(`cena ${k}:`) || d.startsWith(`cena ${k} `))) : diag;
      measured = [...measured, ...focus].slice(0, 16);
      edit.diagnostics = focus.slice(0, 16);
    }
    const technical = mode === "mista" ? classification.matched.filter((m) => m.startsWith("fit:")).map((m) => m.slice(5).trim()) : [];
    const { sections, excerpt } = redoContextSections({ brief, copy, files, reason: input.reason, interpretation: classification.targets.join(", "), scenes: classification.scenes, ...(sceneTimes ? { sceneTimes } : {}), measured, ...(prev.history?.length ? { history: prev.history } : {}), ...(prev.direction ? { direction: prev.direction } : {}) });
    const tech = technical.length ? `\nPARTE TÉCNICA DO PEDIDO (${technical.join(", ")}): o sistema corrige sozinho, sem IA, depois da sua edição — NÃO mexa nisso.` : "";
    let studioFailed: string | undefined;
    if (ports.studio) {
      // ESTÚDIO = editor único. Contexto em camadas SEM o código (ele lê do kit só o que precisa).
      edit.editor = "estudio"; edit.why = "estúdio habilitado: editor criativo único (sem a chamada que reescrevia o código)";
      const ctx = sections.filter((s) => s.name !== "codigo" && s.name !== "motor");
      edit.context = sectionSizes(ctx);
      const tStudio = now();
      let st: Awaited<ReturnType<NonNullable<ProgrammaticPorts["studio"]>>> | undefined;
      try { st = base.ok ? await ports.studio({ measured, words: narration?.words ?? [], seconds, redo: input.reason, context: joinSections(ctx) + tech, scenes: classification.scenes, technical, times: spans(), ...(baseline !== undefined ? { baseline } : {}) }) : undefined; }
      catch (e) { st = { ok: false, reason: String((e as Error)?.message ?? e).slice(0, 200) }; }
      const sc = studioCall("estudio-refacao", st?.usage, now() - tStudio);
      if (sc) calls.push(sc);
      edit.stop = st?.stop ?? (st?.ok ? "estúdio concluiu" : "estúdio sem resultado");
      if (!st || (!st.ok && !st.usage)) {
        // Sem nenhuma chamada do modelo (sem credencial, contêiner não subiu, prévia-base falhou): fluxo alternativo.
        studioFailed = `estúdio indisponível (${String(st?.reason ?? (base.ok ? "sem resposta" : "prévia-base falhou")).slice(0, 160)})`;
        notes.push(`${studioFailed}: segue a edição parcial — justificativa registrada`);
      } else if (!st.ok || st.resolved === false || !st.files?.length) {
        return blocked("estudio", `diagnóstico — ${String(st.diagnosis || st.reason || "o estúdio não resolveu o pedido").slice(0, 500)} (parada: ${edit.stop}). Nenhuma outra chamada de IA foi feita; a próxima tentativa depende da sua decisão.`);
      } else {
        const stc = checkComposition(st.files);
        if (!stc.ok) return blocked("estudio", `ANÁLISE ESTÁTICA recusou a composição do estúdio: ${stc.issues.join("; ")}`);
        const d = diffFiles(files, st.files);
        const wide = scopeViolation(files, d, st.scope, st.justification);
        if (wide) return blocked("estudio", `alteração fora do escopo: ${wide}. Nenhuma outra chamada de IA foi feita.`);
        const cc = applyCopyChanges(copy, st.copy ?? [], classification.scenes);
        if (!cc.ok) return blocked("estudio", cc.errors.join("; "));
        const { patch, ...stats } = d;
        Object.assign(edit, { summary: String(st.summary ?? "").slice(0, 300), ...(st.scope ? { scope: st.scope } : {}), ...(st.justification ? { justification: st.justification.slice(0, 300) } : {}), stats, patch: patch.slice(0, 20_000), copyChanged: cc.changed });
        files = st.files; copy = cc.copy; fits = []; ports.setFits?.(fits);
        steps.push(`estúdio do Claude (editor único): ${st.renders ?? "?"} prévia(s), ${stats.files} arquivo(s), +${stats.added}/−${stats.removed} linhas — ${String(st.summary ?? "").slice(0, 160)}`);
      }
    }
    if (!ports.studio || studioFailed) {
      // EDIÇÃO PARCIAL: uma chamada → patch → aplicação atômica → validação.
      edit.editor = "parcial"; edit.why = studioFailed ?? "estúdio desabilitado: edição parcial (patch)";
      const prompt = joinSections(sections) + tech;
      edit.context = `${sectionSizes(sections)}${excerpt.full ? "" : ` (omitidos: ${excerpt.omitted.join(", ")})`}`;
      steps.push(`contexto da edição (caracteres): ${edit.context}`);
      const out = await askEdit("refacao-parcial", prompt, "creative");
      if (!out) return blocked("refacao", ports.askEdit ? "orçamento da refação esgotado" : "edição parcial indisponível neste motor");
      const patch = readPatch(out);
      if (!patch) { edit.stop = "patch inválido"; return blocked("refacao", "a IA não devolveu um patch válido (nada foi aplicado)"); }
      const applied = applyPatch(files, patch);
      if (!applied.ok) { edit.stop = "patch recusado"; return blocked("refacao", `patch recusado (nada foi aplicado): ${applied.errors.slice(0, 3).join("; ")}`); }
      const st = checkComposition(applied.files);
      if (!st.ok) { edit.stop = "patch recusado"; return blocked("refacao", `ANÁLISE ESTÁTICA recusou o resultado do patch: ${st.issues.join("; ")}`); }
      const cc = applyCopyChanges(copy, patch.copy, classification.scenes);
      if (!cc.ok) { edit.stop = "patch recusado"; return blocked("refacao", cc.errors.join("; ")); }
      Object.assign(edit, { summary: patch.summary.slice(0, 300), scope: patch.scope, ...(patch.justification ? { justification: patch.justification.slice(0, 300) } : {}), stats: applied.stats, patch: applied.patch.slice(0, 20_000), copyChanged: cc.changed, stop: "patch aplicado" });
      files = applied.files; copy = cc.copy; fits = []; ports.setFits?.(fits);
      steps.push(`edição parcial (1 chamada): ${patch.edits.length} trecho(s), ${applied.stats.files} arquivo(s), +${applied.stats.added}/−${applied.stats.removed} linhas${cc.changed.length ? `; fala nova na(s) cena(s) ${cc.changed.join(", ")}` : ""}`);
    }
  }
  // 3) Locução: grava de novo só se a fala mudou ou a voz mudou (refação só visual reaproveita a locução).
  const voicesNow = copy.scenes.map((s) => spokenNumbers(s.voice.trim())).filter(Boolean);
  const speechChanged = Boolean(prev.narration) && (voicesNow.join(" ") !== prev.narration!.script || voice !== prev.voice || Boolean(classification.voice?.rerecord));
  if (prev.narration && !speechChanged && !narrationOff) steps.push("locução reaproveitada (a fala não mudou)");
  if (speechChanged && !narrationOff) {
    const narrate = ports.narrateWith ? (v: readonly string[]) => ports.narrateWith!(v, voice ?? "pf_dora") : ports.narrate;
    if (!narrate) return blocked("locucao", "motor de voz indisponível");
    const n = await narrate(voicesNow);
    const total = Math.max(8, Math.min(brief.seconds + 4, Math.ceil((lastSpoken(n) + 1.6) * 2) / 2));
    const times = sceneTimesFromSpeech(voicesNow, n.words, total);
    const extra = n as { natural?: Record<string, unknown>; hold?: string };
    narration = { audio: n.audio, seconds: n.seconds, words: n.words, ...(n.coverage !== undefined ? { coverage: n.coverage } : {}), script: voicesNow.join(" "), ...(n.engine ? { engine: n.engine } : {}), ...(n.model ? { model: n.model } : {}), ...(extra.natural ? { natural: extra.natural } : {}), ...(extra.hold ? { hold: extra.hold } : {}) };
    const shift = maxShift(sceneTimes, times);
    steps.push(`locução regravada (${voice}); maior deslocamento de cena ${Number.isFinite(shift) ? shift.toFixed(2) : "—"}s`);
    // A ÚLTIMA palavra precisa caber no vídeo com folga (03/12/2026: o vídeo do PBC refeito cortou "…link na bio" — a fala
    // nova ficou 0,3 s mais longa e o render antigo, reaproveitado, terminou antes dela).
    const speechFits = lastSpoken(n) + 0.6 <= seconds;
    if (!plan.aiEdit && !plan.fitOnly && shift <= RETIME_TOLERANCE && Math.abs(total - seconds) <= RETIME_TOLERANCE && speechFits) {
      steps.push("tempos dentro da tolerância: render visual reaproveitado");
      return { ok: true, classification, plan, kind: "finish-only", ...(prev.video ? { video: prev.video } : {}), narration, ...(voice ? { voice } : {}), ...(music ? { music } : {}), code: files, copy, ...(sceneTimes ? { sceneTimes } : {}), seconds, fits, usage: usageSummary(calls), calls, notes, steps, edit: { ...edit, renders, stop: "locução nova, render reaproveitado" } };
    }
    const retimed = retimeCode(files, times, total);
    if (retimed) { files = retimed; steps.push("tempos reajustados no código sem IA (SCENE_TIMES)"); }
    else return blocked("refacao-tempos", "o código antigo não declara SCENE_TIMES nem lê lib/vorix/timing: reajuste dos tempos exige edição (nenhuma chamada de IA foi feita)");
    sceneTimes = times; seconds = total;
  }
  // 4) Verificação medida antes do render completo (a refação técnica já verificou): a prévia é também a prova de que o
  // código executa; erro de código na edição parcial = UMA correção (patch) — nunca uma reescrita.
  let first: { ok: true; sheet: string; layout?: import("./render-review.js").LayoutSample[] } | undefined;
  if (!plan.fitOnly && checkComposition(files).ok) {
    let pv = await renderPreview(files, ports.setFits ? gridFrames(seconds) : [0], `verificacao-${++checkN}`, timing());
    if (!pv.ok && pv.kind === "code" && edit.editor === "parcial") {
      const { sections } = redoContextSections({ brief, copy, files, reason: input.reason, interpretation: classification.targets.join(", "), scenes: classification.scenes, ...(sceneTimes ? { sceneTimes } : {}) });
      const out = await askEdit("refacao-compilacao", `${joinSections(sections)}\n\nO CÓDIGO ACIMA (já com a sua edição) NÃO EXECUTOU. Corrija só o necessário com edits.\n${pv.error.slice(0, 3000)}`, "fix");
      const patch = out ? readPatch(out) : null;
      const applied = patch ? applyPatch(files, patch) : null;
      if (!applied?.ok || !checkComposition(applied.files).ok) return blocked("render", `o código editado não executou e a correção não foi aplicável: ${pv.error.slice(0, 200)}`);
      files = applied.files; steps.push(`correção de compilação (patch): +${applied.stats.added}/−${applied.stats.removed} linhas`);
      const d = diffFiles(prev.files, files); const { patch: text, ...stats } = d; Object.assign(edit, { stats, patch: text.slice(0, 20_000) });
      pv = await renderPreview(files, ports.setFits ? gridFrames(seconds) : [0], `verificacao-${++checkN}`, timing());
      }
    if (!pv.ok) return blocked("render", pv.error.slice(0, 300));
    first = pv;
    if (ports.setFits) await preCheck(first);
  }
  let rendered = checkComposition(files).ok ? await renderFinal(files, { seconds, ...(sceneTimes ? { sceneTimes } : {}) }) : ({ ok: false, error: "análise estática", kind: "code" } as RenderFailure);
  if (!rendered.ok) return blocked("render", rendered.error.slice(0, 300));
  if (ports.setFits) {
    const finalPlan = { seconds, ...(sceneTimes ? { sceneTimes } : {}) };
    const post = await fitPass({ scenes: spans(), fits, ...(brandInk ? { brandInk } : {}), ...fitOpts, measure: async (f) => { ports.setFits!(f); const r = await renderFinal(files, finalPlan); return r.ok ? r : null; } }, rendered);
    fits = post.fits; ports.setFits(fits);
    fitLog.renders += post.renders; fitLog.fixed.push(...post.fixed);
    if (post.applied && post.result) { rendered = post.result; steps.push(`ajuste determinístico depois do render (sem IA): ${post.before} → ${post.after} defeito(s)`); }
    fitLog.unresolved = post.unresolved;
    for (const u of post.unresolved.filter((x) => !/layout não medido/.test(x))) notes.push(`diagnóstico (sem IA): ${u}`.slice(0, 240));
  }
  const rv = reviewRender(rendered as FinalRender, { seconds, ...(narration ? { words: narration.words } : {}), ...(sceneTimes ? { sceneTimes } : {}) });
  for (const x of rv.review?.problems ?? []) notes.push(`medido: ${x}`);
  steps.push("render visual refeito no contêiner isolado");
  if (!edit.stats) { const { patch, ...stats } = diffFiles(prev.files, files); edit.stats = stats; if (patch) edit.patch = patch.slice(0, 20_000); }
  return { ok: true, classification, plan, kind: "rerender", video: rendered.video, ...(narration && !narrationOff ? { narration } : {}), ...(voice ? { voice } : {}), ...(narrationOff ? { narrationOff } : {}), ...(music ? { music } : {}), code: files, copy, ...(sceneTimes ? { sceneTimes } : {}), seconds, fits, ...(fitLog.renders ? { layoutFit: fitLog } : {}), transitions: { dips: rv.dips, measured: rv.measured }, ...(rv.review ? { review: rv.review } : {}), copyCheck: copyNumbersCheck(copy, brief.facts), usage: usageSummary(calls), calls, notes, steps, edit: { ...edit, renders, stop: edit.stop || "render refeito" } };
}

export { PROGRAMMATIC_BUDGET };
