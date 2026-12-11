/**
 * REFAÇÃO POR MOTIVO no fluxo programático (pura — copiada ao piloto). O motivo do cliente é interpretado e só a ETAPA
 * responsável é refeita, reaproveitando materiais, código, locução e render sempre que tecnicamente possível:
 * - música (trocar, tirar, volume)  → só o fechamento de áudio (sem IA, sem render);
 * - voz (outra voz, sem narração)   → nova locução; tempos das cenas reajustados no código SEM IA (SCENE_TIMES) e render
 *                                      só se os tempos mudarem além da tolerância; sem narração → só fechamento;
 * - texto / cena / composição / ritmo → 1 chamada de IA que muda SÓ o pedido + render + revisão medida;
 * - defeito MEDIDO de layout (área segura, texto pequeno, contraste, cortado) → AJUSTE DETERMINÍSTICO sem IA (layout-fit):
 *   mede numa prévia, ajusta, confere ANTES do render completo; sem solução = diagnóstico para a pessoa (sem gastar IA).
 * Em toda refação que renderiza, a mesma verificação roda antes do render completo e uma vez depois dele (sem IA).
 * Orçamento próprio (menor que a produção). Histórico e versionamento ficam com a fila (nova versão, a anterior fica).
 */
import { animationPrompt, copyNumbersCheck, lastSpoken, PROGRAMMATIC_BUDGET, sceneTimesFromSpeech, spokenNumbers, usageSummary, type CallUsage, type ProgrammaticBrief, type ProgrammaticOutput } from "./programmatic-brief.js";
import { checkComposition, type CompositionFile } from "./composition-check.js";
import { reviewRender, studioCall, type FinalRender, type Narration, type ProgrammaticPorts, type RenderFailure, type RenderReview, type SceneTime } from "./programmatic-production.js";
import type { ContentDip } from "./transition-check.js";
import { fitPass, gridFrames, type LayoutFit } from "./layout-fit.js";

export const REDO_BUDGET = { creativeCalls: 1, compileFixes: 1, inputTokens: 120_000 } as const;
/** Diferença máxima entre os tempos de cena antigos e os novos para manter o render (s). */
export const RETIME_TOLERANCE = 0.3;

export type RedoTarget = "music" | "voice" | "text" | "scene" | "composition" | "pace" | "fit";
export type MusicChange = { mode?: "none" | "auto" | "library"; mood?: "elegant" | "pop" | "cinematic"; gainDeltaDb?: number };
export type VoiceChange = { voice?: string; off?: boolean; /** Regravar com a MESMA voz (pronúncia, preço lido errado). */ rerecord?: boolean };
export type RedoClassification = { targets: RedoTarget[]; scenes: number[]; music?: MusicChange; voice?: VoiceChange; matched: string[] };

const plain = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const ORDINALS: Record<string, number> = { primeira: 1, segunda: 2, terceira: 3, quarta: 4, quinta: 5, sexta: 6, setima: 7, oitava: 8 };

/** Interpreta o motivo (regras explícitas e auditáveis; o que não casar vira ajuste de composição pela IA). */
export function classifyRedo(reason: string, sceneCount = 6): RedoClassification {
  const full = plain(reason);
  // DEFEITO MEDIDO DE LAYOUT (11/12/2026): frases do controle técnico (área segura, zona da interface, texto pequeno,
  // contraste, fora do quadro) se resolvem pelo código, sem IA. Saem do texto antes das demais regras.
  // O sujeito ("o texto", "a letra", "o preço") vai junto: é o defeito medido, não um pedido de mudar o texto.
  const FIT_RE = /((?:(?:o|os|a|as) )?(?:texto|letra|fonte|titulo|preco|valor|rotulo|legenda)s? (?:(?:esta|estao|ficou|ficaram|saiu|sairam|muito|bem|meio|na|no|da|do) ){0,3}(?:pequen\w*|ilegive\w*|miud\w*|cortad\w*|sobrepost\w*|fora da area segura|fora da area|fora do quadro)|(?:fora da |na )?area segura|zonas? (?:da|de) (?:interface|tela|instagram|tiktok|reels|botoes)|coluna de botoes|pouco contraste|sem contraste|contraste\w*(?: baixo| fraco)?)/g;
  const fitHits = [...full.matchAll(FIT_RE)].map((m) => m[0]);
  const t = full.replace(FIT_RE, " ");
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
  if (fitHits.length) { targets.add("fit"); matched.push(`fit: ${fitHits.slice(0, 3).map((h) => `"${h}"`).join(", ")}`); }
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
  return { targets: [...targets], scenes: [...scenes].filter((n) => n >= 1 && n <= sceneCount).sort(), ...(music ? { music } : {}), ...(voice ? { voice } : {}), matched };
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

export function redoPrompt(b: ProgrammaticBrief, prev: { files: readonly CompositionFile[]; copy: ProgrammaticOutput["copy"]; sceneTimes?: readonly SceneTime[] }, reason: string, c: RedoClassification): string {
  const code = prev.files.map((f) => `--- ${f.path}\n${f.content}`).join("\n");
  return `${animationPrompt(b, code, "", prev.sceneTimes ? [...prev.sceneTimes] : undefined).split("STORYBOARD APROVADO:")[0]}
REFAÇÃO PEDIDA PELO CLIENTE: "${reason.slice(0, 600)}"
Interpretação: ${c.targets.join(", ")}${c.scenes.length ? `; cena(s) ${c.scenes.join(", ")}` : ""}.
Mude SÓ o que o pedido exige${c.scenes.length ? ` (nas cenas ${c.scenes.join(", ")})` : ""}; mantenha IDÊNTICO todo o resto: mesma copy das outras cenas, mesmos materiais, mesma estrutura, mesmas transições e o mesmo SCENE_TIMES. Se a fala de uma cena precisar mudar, mude só a frase dela em "copy.scenes" (o sistema grava a locução de novo e reajusta os tempos). Devolva TODOS os arquivos e a copy completa.

COPY ATUAL: ${JSON.stringify(prev.copy)}
CÓDIGO ATUAL:
${code}`;
}

export type RedoInput = {
  brief: ProgrammaticBrief;
  reason: string;
  prev: { files: CompositionFile[]; copy: ProgrammaticOutput["copy"]; narration?: Narration; sceneTimes?: SceneTime[]; seconds: number; video?: string; voice?: string; fits?: LayoutFit[] };
};
export type RedoResult =
  | { ok: true; classification: RedoClassification; plan: RedoPlan; kind: "finish-only" | "rerender"; video?: string; narration?: Narration; voice?: string; narrationOff?: boolean; music?: MusicChange; code: CompositionFile[]; copy: ProgrammaticOutput["copy"]; sceneTimes?: SceneTime[]; seconds: number; fits: LayoutFit[]; layoutFit?: { fixed: string[]; unresolved: string[]; renders: number }; transitions?: { dips: ContentDip[]; measured: boolean }; review?: RenderReview; copyCheck?: ReturnType<typeof copyNumbersCheck>; usage: ReturnType<typeof usageSummary>; calls: CallUsage[]; notes: string[]; steps: string[] }
  | { ok: false; classification: RedoClassification; blocked: { stage: string; reason: string }; usage: ReturnType<typeof usageSummary>; calls: CallUsage[]; notes: string[]; steps: string[] };

export async function redoProgrammaticVideo(input: RedoInput, ports: ProgrammaticPorts & { narrateWith?(voices: readonly string[], voice: string): ReturnType<NonNullable<ProgrammaticPorts["narrate"]>> }): Promise<RedoResult> {
  const { brief, prev } = input;
  const scenesN = prev.copy.scenes.length;
  const classification = classifyRedo(input.reason, scenesN);
  const plan = planRedo(classification);
  const calls: CallUsage[] = [], notes: string[] = [], steps: string[] = [`interpretação: ${classification.matched.join("; ")}`, `reaproveitado: ${plan.reuse.join(", ")}`];
  const now = ports.now ?? Date.now;
  const spent = () => calls.reduce((a, c) => a + c.inputTokens, 0);
  let creative = 0, fixes = 0;
  const blocked = (stage: string, reason: string): RedoResult => ({ ok: false, classification, blocked: { stage, reason }, usage: usageSummary(calls), calls, notes, steps });
  if (plan.unclear) return blocked("interpretacao", plan.unclear);
  const ask = async (stage: string, prompt: string, images: readonly string[], kind: "creative" | "fix") => {
    if (kind === "creative" ? creative >= REDO_BUDGET.creativeCalls : fixes >= REDO_BUDGET.compileFixes) return null;
    if (spent() >= REDO_BUDGET.inputTokens) return null;
    if (kind === "creative") creative += 1; else fixes += 1;
    const t0 = now();
    const r = await ports.ask(stage, prompt, images);
    calls.push({ stage, ms: now() - t0, ...r.usage });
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
    return { ok: true, classification, plan, kind: "finish-only", ...(prev.video ? { video: prev.video } : {}), ...(prev.narration && !narrationOff ? { narration: prev.narration } : {}), ...(narrationOff ? { narrationOff } : {}), ...(music ? { music } : {}), code: prev.files, copy: prev.copy, ...(prev.sceneTimes ? { sceneTimes: prev.sceneTimes } : {}), seconds: prev.seconds, fits, usage: usageSummary(calls), calls, notes, steps };
  }
  let files = prev.files, copy = prev.copy, narration = prev.narration, sceneTimes = prev.sceneTimes, seconds = prev.seconds;
  const voice = classification.voice?.voice ?? prev.voice;
  const spans = () => (sceneTimes?.length ? sceneTimes : [{ start: 0, end: seconds }]);
  let checkN = 0;
  // VERIFICAÇÃO ANTES DO RENDER COMPLETO (sem IA): prévia em grade de 0,5 s com o layout medido → ajuste → confere.
  const preCheck = async () => {
    if (!ports.setFits) return undefined;
    const timing = sceneTimes ? { times: sceneTimes, seconds } : undefined;
    const r = await fitPass({ scenes: spans(), fits, ...(brandInk ? { brandInk } : {}), measure: async (f) => { ports.setFits!(f); const pv = await ports.renderPreview(files, gridFrames(seconds), `verificacao-${++checkN}`, timing); return pv.ok ? pv : null; } });
    fits = r.fits; ports.setFits(fits);
    fitLog.renders += r.renders; fitLog.fixed.push(...r.fixed); fitLog.unresolved = r.unresolved;
    if (r.applied) steps.push(`ajuste determinístico antes do render (sem IA): ${r.before} → ${r.after} defeito(s) medido(s)`);
    return r;
  };
  // 1b) SÓ DEFEITO MEDIDO DE LAYOUT: nenhuma chamada de IA. Sem solução geométrica = diagnóstico para a pessoa decidir.
  if (plan.fitOnly) {
    if (!ports.setFits) return blocked("ajuste", "ajuste determinístico indisponível neste motor (sem gastar IA)");
    const r = await preCheck();
    if (!r?.applied) return blocked("ajuste", `diagnóstico sem IA — ${r && r.before === 0 ? "nenhum defeito de layout medido na prévia (área segura, fonte mínima, contraste): o pedido precisa de outra mudança" : (r?.unresolved ?? []).slice(0, 4).join("; ") || "sem ajuste possível"}. Nenhuma chamada de IA foi feita; uma edição pela IA depende da sua decisão.`.slice(0, 900));
    steps.push("refeito: só o ajuste geométrico/contraste medido (código, locução e criação reaproveitados)");
  }
  // 2) Edição pela IA (texto/cena/composição/ritmo): 1 chamada, muda só o pedido.
  if (plan.aiEdit) {
    const out = await ask("refacao", redoPrompt(brief, { files, copy, ...(sceneTimes ? { sceneTimes } : {}) }, input.reason, classification), [], "creative");
    if (!out) return blocked("refacao", "orçamento da refação esgotado");
    const st = checkComposition(out.files);
    if (!st.ok) return blocked("refacao", `ANÁLISE ESTÁTICA recusou: ${st.issues.join("; ")}`);
    files = out.files; copy = out.copy;
    // Código novo: ajustes medidos sobre o código anterior deixam de valer (a verificação mede de novo).
    fits = []; ports.setFits?.(fits);
    steps.push("refeito: edição dirigida pela IA (1 chamada)");
  }
  // 3) Locução: grava de novo só se a fala mudou ou a voz mudou.
  const voicesNow = copy.scenes.map((s) => spokenNumbers(s.voice.trim())).filter(Boolean);
  const speechChanged = Boolean(prev.narration) && (voicesNow.join(" ") !== prev.narration!.script || voice !== prev.voice || Boolean(classification.voice?.rerecord));
  if (speechChanged && !narrationOff) {
    const narrate = ports.narrateWith ? (v: readonly string[]) => ports.narrateWith!(v, voice ?? "pf_dora") : ports.narrate;
    if (!narrate) return blocked("locucao", "motor de voz indisponível");
    const n = await narrate(voicesNow);
    const total = Math.max(8, Math.min(brief.seconds + 4, Math.ceil((lastSpoken(n) + 1.6) * 2) / 2));
    const times = sceneTimesFromSpeech(voicesNow, n.words, total);
    narration = { audio: n.audio, seconds: n.seconds, words: n.words, ...(n.coverage !== undefined ? { coverage: n.coverage } : {}), script: voicesNow.join(" ") };
    const shift = maxShift(sceneTimes, times);
    steps.push(`locução regravada (${voice}); maior deslocamento de cena ${Number.isFinite(shift) ? shift.toFixed(2) : "—"}s`);
    // A ÚLTIMA palavra precisa caber no vídeo com folga (03/12/2026: o vídeo do PBC refeito cortou "…link na bio" — a fala
    // nova ficou 0,3 s mais longa e o render antigo, reaproveitado, terminou antes dela).
    const speechFits = lastSpoken(n) + 0.6 <= seconds;
    if (!plan.aiEdit && shift <= RETIME_TOLERANCE && Math.abs(total - seconds) <= RETIME_TOLERANCE && speechFits) {
      steps.push("tempos dentro da tolerância: render visual reaproveitado");
      return { ok: true, classification, plan, kind: "finish-only", ...(prev.video ? { video: prev.video } : {}), narration, ...(voice ? { voice } : {}), ...(music ? { music } : {}), code: files, copy, ...(sceneTimes ? { sceneTimes } : {}), seconds, fits, usage: usageSummary(calls), calls, notes, steps };
    }
    const retimed = retimeCode(files, times, total);
    if (retimed) { files = retimed; steps.push("tempos reajustados no código sem IA (SCENE_TIMES)"); }
    else {
      const out = await ask("refacao-tempos", `${animationPrompt({ ...brief, seconds: total }, files.map((f) => `--- ${f.path}\n${f.content}`).join("\n"), "", times)}\nAJUSTE SÓ OS TEMPOS para os novos tempos da fala (mantenha tudo idêntico) e declare export const SCENE_TIMES. Devolva TODOS os arquivos.`, [], plan.aiEdit ? "fix" : "creative");
      if (!out) return blocked("refacao-tempos", "o código não declara SCENE_TIMES e não há orçamento para reajustar os tempos");
      files = out.files; steps.push("tempos reajustados pela IA (código sem SCENE_TIMES)");
    }
    sceneTimes = times; seconds = total;
  }
  // 3b) ESTÚDIO na refação (03/12/2026): mudança visual pedida pelo cliente passa pelo Claude, que renderiza, OLHA e
  // confere que o pedido ficou resolvido — como no terminal. O kit recebe antes a composição já editada e os tempos.
  if (plan.aiEdit && ports.studio) {
    const base = await ports.renderPreview(files, [0], "refacao-base", sceneTimes ? { times: sceneTimes, seconds } : undefined);
    const tStudio = now();
    const studio = base.ok ? await ports.studio({ measured: [], words: narration?.words ?? [], seconds, redo: input.reason }) : undefined;
    const sc = studioCall("estudio-refacao", studio?.usage, now() - tStudio);
    if (sc) calls.push(sc);
    if (studio?.ok && studio.files?.length && checkComposition(studio.files).ok) {
      files = studio.files; fits = []; ports.setFits?.(fits);
      steps.push(`estúdio do Claude: ${studio.renders ?? "?"} prévia(s) — ${String(studio.summary ?? "").slice(0, 200)}`);
    } else notes.push(`estúdio sem resultado aproveitável (${String(studio?.reason ?? (base.ok ? "composição inválida" : "prévia-base falhou")).slice(0, 160)}): segue a edição da IA`);
  }
  // 4) Verificação medida antes do render completo (o caminho só-ajuste já verificou), render final isolado + revisão
  // medida (uma correção de compilação, se precisar) + UMA rodada determinística depois do render, se ainda houver defeito.
  if (!plan.fitOnly && checkComposition(files).ok) await preCheck();
  let rendered = checkComposition(files).ok ? await ports.renderFinal(files, { seconds, ...(sceneTimes ? { sceneTimes } : {}) }) : ({ ok: false, error: "análise estática", kind: "code" } as RenderFailure);
  if (!rendered.ok && rendered.kind === "code") {
    const out = await ask("refacao-compilacao", `${redoPrompt(brief, { files, copy, ...(sceneTimes ? { sceneTimes } : {}) }, input.reason, classification)}\n\nSEU CÓDIGO NÃO EXECUTOU. Corrija só o necessário.\n${rendered.error.slice(0, 3000)}`, [], "fix");
    if (out && checkComposition(out.files).ok) { files = out.files; fits = []; ports.setFits?.(fits); rendered = await ports.renderFinal(files, { seconds, ...(sceneTimes ? { sceneTimes } : {}) }); }
  }
  if (!rendered.ok) return blocked("render", rendered.error.slice(0, 300));
  if (ports.setFits) {
    const finalPlan = { seconds, ...(sceneTimes ? { sceneTimes } : {}) };
    const post = await fitPass({ scenes: spans(), fits, ...(brandInk ? { brandInk } : {}), measure: async (f) => { ports.setFits!(f); const r = await ports.renderFinal(files, finalPlan); return r.ok ? r : null; } }, rendered);
    fits = post.fits; ports.setFits(fits);
    fitLog.renders += post.renders; fitLog.fixed.push(...post.fixed);
    if (post.applied && post.result) { rendered = post.result; steps.push(`ajuste determinístico depois do render (sem IA): ${post.before} → ${post.after} defeito(s)`); }
    fitLog.unresolved = post.unresolved;
    for (const u of post.unresolved.filter((x) => !/layout não medido/.test(x))) notes.push(`diagnóstico (sem IA): ${u}`.slice(0, 240));
  }
  const rv = reviewRender(rendered as FinalRender, { seconds, ...(narration ? { words: narration.words } : {}), ...(sceneTimes ? { sceneTimes } : {}) });
  for (const x of rv.review?.problems ?? []) notes.push(`medido: ${x}`);
  steps.push("render visual refeito no contêiner isolado");
  return { ok: true, classification, plan, kind: "rerender", video: rendered.video, ...(narration && !narrationOff ? { narration } : {}), ...(voice ? { voice } : {}), ...(narrationOff ? { narrationOff } : {}), ...(music ? { music } : {}), code: files, copy, ...(sceneTimes ? { sceneTimes } : {}), seconds, fits, ...(fitLog.renders ? { layoutFit: fitLog } : {}), transitions: { dips: rv.dips, measured: rv.measured }, ...(rv.review ? { review: rv.review } : {}), copyCheck: copyNumbersCheck(copy, brief.facts), usage: usageSummary(calls), calls, notes, steps };
}

export { PROGRAMMATIC_BUDGET };
