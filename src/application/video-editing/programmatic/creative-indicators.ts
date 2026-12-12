/**
 * INDICADORES CRIATIVOS DETERMINÍSTICOS (12/12/2026, perícia PBC × CMKV): o controle só media o técnico e a CMKV saiu com
 * a mesma foto em 49 quadros, 65% da tela na mesma imagem e 12 cortes secos — sem nenhum alerta. Aqui, sem IA, a partir do
 * código final e dos tempos das cenas:
 *  - repetição de material (em quantos planos o mesmo material aparece);
 *  - tempo de exposição do mesmo material (fração do vídeo);
 *  - predominância de cortes secos (transições de plano "cut" + trocas secas internas) × transições por movimento;
 *  - variedade visual (materiais distintos por plano);
 *  - uso de imagem gerada por IA (fração do tempo);
 *  - dinamismo/continuidade (planos sem nenhum movimento declarado).
 * FATOS, NÃO DISPENSAS (12/12/2026, avaliação da CMKV 001): o texto do conceito NÃO desliga indicador. Antes,
 * "minimalista", "plano único" ou "contemplativo" no conceito silenciavam repetição, exposição, planos parados e
 * variedade — e a peça estática passou sem nenhum alerta. Agora a intenção declarada é só REGISTRADA (intent) e vai junto
 * do achado ("o conceito declara simplicidade"), para a pessoa julgar. Um único material disponível continua sendo
 * falta de material (não defeito de execução). Não exige quantidade de efeitos, 3D ou transições.
 */

export type IndicatorMaterial = { file: string; kind?: string; role?: string; generated?: boolean };
export type IndicatorInput = {
  files: readonly { path: string; content: string }[];
  sceneTimes: readonly { start: number; end: number }[];
  materials: readonly IndicatorMaterial[];
  concept?: { name?: string; idea?: string; language?: string; visualDevice?: string; story?: string } | null;
};
export type CreativeIndicators = {
  shots: number;
  seconds: number;
  repetition: { file: string; shots: number; share: number } | null;
  exposure: { file: string; seconds: number; share: number } | null;
  hardCuts: { cuts: number; motion: number; share: number };
  variety: { distinct: number; perShot: number; available: number };
  generated: { share: number; files: string[] };
  staticShots: { count: number; share: number };
  intent: { simple: boolean; cutRhythm: boolean };
  findings: string[];
  severe: boolean;
};

const MOTION_RE = /CameraMove|DetailZoom|PrintReveal|Compare|interpolate|spring|useProgress|springAt|KenBurns|Moda[A-Z]|Camp[A-Z]|PecaCamadas|ArteVirandoPeca|ArtesEmRitmo|DeviceScreen|OffthreadVideo|<Video\b|translate|rotate|scale\(/;
const SIMPLE_RE = /minimal|simplicidade|plano[- ]?(único|sequência)|still|est[áa]tic|contempla|um s[óo] plano|respiro/i;
const CUTS_RE = /corte seco|jump ?cut|cortes? r[áa]pidos?|stop[- ]?motion|ritmo de cortes|montagem r[áa]pida/i;

/** Componentes definidos nos arquivos (nome → corpo aproximado: até a próxima definição de topo). */
function componentBodies(files: readonly { content: string }[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const f of files) {
    const defs = [...f.content.matchAll(/^(?:export\s+)?(?:const|function)\s+([A-Za-z_]\w*)/gm)];
    defs.forEach((m, i) => { if (/^[A-Z]/.test(m[1]!)) map.set(m[1]!, f.content.slice(m.index!, defs[i + 1]?.index ?? f.content.length)); });
  }
  return map;
}

/** Texto do trecho com os componentes que ele usa expandidos (até 3 níveis, sem ciclo). */
function expand(text: string, comps: ReadonlyMap<string, string>, depth = 0, seen = new Set<string>()): string {
  if (depth > 3) return text;
  let out = text;
  for (const m of text.matchAll(/<([A-Z]\w*)\b/g)) {
    const name = m[1]!;
    if (seen.has(name) || !comps.has(name)) continue;
    seen.add(name);
    out += `\n${expand(comps.get(name)!, comps, depth + 1, seen)}`;
  }
  return out;
}

/** Planos: <Shot …>…</Shot> escritos um a um OU gerados por lista (const CENAS = [A, B]; CENAS.map((Cena) => <Shot>…<Cena/>)). */
function shotBlocks(code: string, comps: ReadonlyMap<string, string>): { enter: string; exit: string; body: string }[] {
  const out: { enter: string; exit: string; body: string }[] = [];
  for (const m of code.matchAll(/<Shot\b([^>]*)>([\s\S]*?)<\/Shot>/g)) {
    const attrs = m[1] ?? "", body = m[2] ?? "";
    const enter = /enter\s*=\s*\{?\s*["']([\w-]+)/.exec(attrs)?.[1] ?? "", exit = /exit\s*=\s*\{?\s*["']([\w-]+)/.exec(attrs)?.[1] ?? "";
    // Plano dentro de um .map sobre uma lista de componentes: um plano por item da lista.
    const before = code.slice(Math.max(0, m.index! - 200), m.index!);
    const mapped = /([A-Z_][A-Z0-9_]*|[a-z]\w*)\.map\(\s*\(\s*([A-Z]\w*)/.exec(before);
    const list = mapped ? new RegExp(`(?:const|let)\\s+${mapped[1]}\\s*=\\s*\\[([^\\]]*)\\]`).exec(code)?.[1] : undefined;
    const items = list ? list.split(",").map((x) => x.trim()).filter((x) => /^[A-Z]\w*$/.test(x)) : [];
    if (mapped && items.length) for (const item of items) out.push({ enter, exit, body: expand(body.replace(new RegExp(`<${mapped[2]}\\b`, "g"), `<${item}`), comps) });
    else out.push({ enter, exit, body: expand(body, comps) });
  }
  return out;
}

/** Materiais citados num trecho já expandido (por nome de arquivo, entre aspas). */
function materialsIn(text: string, files: readonly string[]): Set<string> {
  return new Set(files.filter((f) => text.includes(`"${f}"`) || text.includes(`'${f}'`) || text.includes(`\`${f}\``)));
}

export function creativeIndicators(input: IndicatorInput): CreativeIndicators {
  const main = input.files.find((f) => /src\/video\/Video\.tsx$/.test(f.path)) ?? input.files[0];
  const code = main?.content ?? "";
  const comps = componentBodies(input.files);
  const visual = input.materials.filter((m) => !/logo/.test(`${m.kind ?? ""} ${m.role ?? ""}`));
  const names = visual.map((m) => m.file);
  const shots = shotBlocks(code, comps);
  const n = Math.max(1, shots.length);
  const times = input.sceneTimes;
  const seconds = Math.max(0.01, times.at(-1)?.end ?? 0);
  const conceptText = `${input.concept?.name ?? ""} ${input.concept?.idea ?? ""} ${input.concept?.language ?? ""} ${input.concept?.visualDevice ?? ""} ${input.concept?.story ?? ""}`;
  const intent = { simple: SIMPLE_RE.test(conceptText), cutRhythm: CUTS_RE.test(conceptText) };

  const perShot = shots.map((s) => materialsIn(s.body, names));
  const count = new Map<string, number>(), expo = new Map<string, number>();
  perShot.forEach((set, i) => {
    const d = times[i] ? Math.max(0, times[i]!.end - times[i]!.start) : seconds / n;
    for (const f of set) { count.set(f, (count.get(f) ?? 0) + 1); expo.set(f, (expo.get(f) ?? 0) + d); }
  });
  const top = [...count].sort((a, b) => b[1] - a[1])[0];
  const topExpo = [...expo].sort((a, b) => b[1] - a[1])[0];
  const repetition = top ? { file: top[0], shots: top[1], share: +(top[1] / n).toFixed(2) } : null;
  const exposure = topExpo ? { file: topExpo[0], seconds: +topExpo[1].toFixed(2), share: +Math.min(1, topExpo[1] / seconds).toFixed(2) } : null;

  const transitions = shots.flatMap((s, i) => [i > 0 ? s.enter : "", s.exit].filter(Boolean));
  // Trocas secas DENTRO dos planos (componente local de corte seco + FlashCut), contadas nos planos expandidos.
  const innerCuts = shots.reduce((a, s) => a + (s.body.match(/<(Cut|FlashCut)\b/g) ?? []).length, 0);
  const cuts = transitions.filter((t) => t === "cut").length + innerCuts;
  const motion = transitions.filter((t) => t && t !== "cut").length;
  const hardCuts = { cuts, motion, share: +(cuts / Math.max(1, cuts + motion)).toFixed(2) };

  const distinct = new Set(perShot.flatMap((s) => [...s])).size;
  const variety = { distinct, perShot: +(distinct / n).toFixed(2), available: names.length };
  const genFiles = visual.filter((m) => m.generated).map((m) => m.file);
  const genSeconds = genFiles.reduce((a, f) => a + (expo.get(f) ?? 0), 0);
  const generated = { share: +Math.min(1, genSeconds / seconds).toFixed(2), files: genFiles.filter((f) => count.has(f)) };
  const staticCount = shots.filter((s) => !MOTION_RE.test(s.body)).length;
  const staticShots = { count: staticCount, share: +(staticCount / n).toFixed(2) };

  const findings: string[] = [];
  let severe = false;
  const scarce = names.length <= 1;
  // A intenção declarada acompanha o achado (contexto para a pessoa), mas nunca o apaga.
  const said = intent.simple ? " — o conceito declara simplicidade intencional" : "";
  if (shots.length >= 4 && exposure && exposure.share >= 0.6) {
    findings.push(`indicador criativo: o mesmo material (${exposure.file}) ocupa ${Math.round(exposure.share * 100)}% do tempo${scarce ? " — só há 1 material visual: falta material, não é defeito de execução" : ` com ${names.length} materiais disponíveis`}${said}`);
    if (!scarce) severe = true;
  }
  if (repetition && shots.length >= 4 && repetition.shots >= Math.max(3, Math.ceil(n * 0.6)) && !scarce) findings.push(`indicador criativo: ${repetition.file} aparece em ${repetition.shots} de ${shots.length} planos (repetição)${said}`);
  if (cuts + motion >= 4 && hardCuts.share >= 0.75) {
    findings.push(`indicador criativo: ${cuts} cortes secos × ${motion} transições por movimento (${Math.round(hardCuts.share * 100)}% secos)${intent.cutRhythm ? " — o conceito declara ritmo de cortes" : ""}`);
    if (staticShots.share >= 0.5) severe = true;
  }
  if (shots.length >= 4 && staticShots.share >= 0.5) findings.push(`indicador criativo: ${staticShots.count} de ${shots.length} planos sem nenhum movimento declarado (dinamismo/continuidade)${said}`);
  if (generated.share >= 0.25) findings.push(`indicador criativo: imagens geradas por IA ocupam ${Math.round(generated.share * 100)}% do tempo (${generated.files.join(", ")})`);
  if (shots.length >= 5 && distinct <= 1 && names.length >= 3) { findings.push(`indicador criativo: só 1 material visual em ${shots.length} planos com ${names.length} disponíveis (variedade)${said}`); severe = true; }
  return { shots: shots.length, seconds: +seconds.toFixed(2), repetition, exposure, hardCuts, variety, generated, staticShots, intent, findings, severe };
}
