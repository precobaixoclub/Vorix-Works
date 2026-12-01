// PROVA A (experimental) — a IA orquestradora (Codex do servidor) ESCREVE a composição Remotion (TSX) do vídeo,
// usando uma biblioteca permitida (Shotcraft Apache-2.0 + utilitários Vorix). Execução em contêiner ISOLADO.
//   node experiments/composicao-ia/run-prova-a.mjs <caso.json> <pasta-trabalho> <saida.mp4>
// Orçamento: 1 chamada de criação + até 2 correções de compilação + 1 correção de qualidade (por prévia).
import { cp, mkdir, readFile, writeFile, rm, readdir, copyFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkCode } from "./check-code.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, "..", "..");
const [caseFile, workArg, outArg] = process.argv.slice(2);
const work = resolve(workArg), output = resolve(outArg);
const kase = JSON.parse(await readFile(caseFile, "utf8"));
const SHOTCRAFT = process.env.SHOTCRAFT_DIR; // checkout do video-shotcraft (somente leitura)
const SSH = ["-i", `${process.env.USERPROFILE}/.ssh/rumoaoaltar_netcup_ed25519`, "-o", "ConnectTimeout=20"];
const HOST = "root@62.83.93.42";
const metrics = { calls: [], typecheck: [], static: [], sandbox: [], errors: [] };
const log = (m, d) => console.error(`[prova-a] ${m}${d ? " " + JSON.stringify(d).slice(0, 500) : ""}`);
const run = (cmd, args, opts = {}) => new Promise((ok, fail) => { const p = spawn(cmd, args, { ...opts, shell: false }); const o = [], e = []; p.stdout?.on("data", (b) => o.push(b)); p.stderr?.on("data", (b) => e.push(b)); p.stdin?.end(opts.input ?? ""); p.on("close", (c) => (c === 0 ? ok(Buffer.concat(o).toString()) : fail(Object.assign(new Error(Buffer.concat(e).toString().slice(-3000) || Buffer.concat(o).toString().slice(-3000)), { stdout: Buffer.concat(o).toString() })))); });

// ---------------------------------------------------------------- 1) kit (projeto Remotion + biblioteca permitida + materiais)
const kit = join(work, "kit");
await rm(kit, { recursive: true, force: true });
await cp(join(here, "kit-template"), kit, { recursive: true });
const LIB = { "demos/_fixtures/Polish.tsx": "Polish.tsx", "demos/_fixtures/Motion.tsx": "Motion.tsx", "demos/_fixtures/Look.tsx": "Look.tsx", "demos/_fixtures/PageCam2D.tsx": "PageCam2D.tsx", "assets/lib/FlashCut.tsx": "FlashCut.tsx", "assets/lib/PageCam.tsx": "PageCam.tsx", "assets/lib/ClipCard.tsx": "ClipCard.tsx", "assets/lib/DigitRoll.tsx": "DigitRoll.tsx", "assets/lib/helpers/motion.ts": "motion.ts" };
await mkdir(join(kit, "src", "lib", "shotcraft"), { recursive: true });
for (const [from, to] of Object.entries(LIB)) await copyFile(join(SHOTCRAFT, from), join(kit, "src", "lib", "shotcraft", to));
await copyFile(join(SHOTCRAFT, "LICENSE"), join(kit, "src", "lib", "shotcraft", "LICENSE"));
// Onda (MIT): componentes executáveis e parametrizáveis + a biblioteca base deles (importáveis pela IA).
const ONDA = process.env.ONDA_DIR;
const ONDA_COMPONENTS = kase.ondaComponents ?? [];
const ONDA_DEPS = ["draw-on", "scale-in", "underline"];
if (ONDA && ONDA_COMPONENTS.length) {
  // Só os arquivos que os componentes escolhidos importam (fecho transitivo dos imports relativos).
  const { existsSync: ex } = await import("node:fs");
  const queue = [], seen = new Set();
  for (const c of [...ONDA_COMPONENTS, ...ONDA_DEPS]) for (const f of await readdir(join(ONDA, "registry", "components", c))) if (/\.tsx?$/.test(f)) queue.push(join(ONDA, "registry", "components", c, f));
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const src = await readFile(file, "utf8");
    for (const m of src.matchAll(/from\s+['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const base = resolve(dirname(file), m[1]);
      const hit = [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")].find((x) => ex(x) && !(/[\/]$/.test(x)) && (/\.tsx?$/.test(x)));
      if (hit) queue.push(hit);
    }
  }
  for (const file of seen) { const rel = file.slice(ONDA.length + 1); await mkdir(dirname(join(kit, "src", "lib", "onda", rel)), { recursive: true }); await copyFile(file, join(kit, "src", "lib", "onda", rel)); }
  log("onda: arquivos copiados", { n: seen.size });
  // @remotion/motion-blur não existe na imagem fixada: MotionBlur vira passagem direta (alteração local registrada).
  const mb = join(kit, "src", "lib", "onda", "lib", "primitives", "MotionBlur.tsx");
  if (ex(mb)) await writeFile(mb, `// ALTERADO pela Vorix (experimento): @remotion/motion-blur não está disponível no ambiente isolado; renderiza os filhos sem desfoque de movimento.
import React from "react";
export type MotionBlurProps = { children?: React.ReactNode; [k: string]: unknown };
export type MotionTrailProps = MotionBlurProps;
export const MotionBlur: React.FC<MotionBlurProps> = ({ children }) => <>{children}</>;
export const MotionTrail: React.FC<MotionTrailProps> = ({ children }) => <>{children}</>;
export default MotionBlur;
`);
  await copyFile(join(ONDA, "LICENSE"), join(kit, "src", "lib", "onda", "LICENSE"));
}
await mkdir(join(kit, "public", "fonts"), { recursive: true });
for (const f of ["inter-var.ttf", "archivo-var.ttf", "bricolage-var.ttf", "space-grotesk-var.ttf", "manrope-var.ttf", "sora-var.ttf", "dm-sans-var.ttf", "fraunces-var.ttf", "playfair-var.ttf"]) await copyFile(join(ROOT, "src", "infrastructure", "rendering", "assets", f), join(kit, "public", "fonts", f));
const materials = [];
for (const m of kase.materials) {
  await copyFile(resolve(dirname(caseFile), m.file), join(kit, "public", m.public));
  materials.push({ id: m.id, file: m.public, kind: m.kind, width: m.width, height: m.height, durationSeconds: m.durationSeconds ?? null, label: m.label, shows: m.shows ?? [], stops: m.stops ?? [], actions: m.actions ?? [] });
}
await writeFile(join(kit, "src", "lib", "vorix", "materials.ts"), `// Materiais REAIS validados (gerado). Regiões em frações 0–1 do quadro do material, medidas no DOM no instante "at" (s).\nexport const MATERIALS = ${JSON.stringify(materials, null, 1)} as const;\nexport const BRAND = ${JSON.stringify(kase.brand, null, 1)} as const;\n`);

// ---------------------------------------------------------------- 2) Skills + referência da biblioteca para o Codex
const req = join(work, "req");
await rm(req, { recursive: true, force: true });
await mkdir(join(req, "imagens"), { recursive: true });
for (const id of kase.skills) await cp(join(ROOT, "assets", "video-skills", id), join(req, "skills", id), { recursive: true });
const kitSkill = join(req, "skills", "vorix-kit");
await cp(join(kit, "src", "lib"), join(kitSkill, "lib"), { recursive: true });
for (const d of kase.referenceDemos) await cp(join(SHOTCRAFT, "demos", d), join(kitSkill, "demos", d), { recursive: true });
let ondaDoc = "";
if (ONDA && ONDA_COMPONENTS.length) {
  for (const c of ONDA_COMPONENTS) {
    await mkdir(join(kitSkill, "onda", c), { recursive: true });
    for (const f of await readdir(join(ONDA, "registry", "components", c))) if (/README\.md|schema\.ts|\.tsx$/.test(f)) await copyFile(join(ONDA, "registry", "components", c, f), join(kitSkill, "onda", c, f));
  }
  const firstLine = async (c) => ((await readFile(join(ONDA, "registry", "components", c, "README.md"), "utf8").catch(() => "")).split("\n").find((l) => l.trim() && !l.startsWith("#")) ?? "").slice(0, 160);
  ondaDoc = `\n## Componentes Onda (MIT) — prontos e parametrizáveis\nImporte de "../lib/onda/registry/components/<nome>/<Arquivo>" (veja o nome do arquivo .tsx em onda/<nome>/). Props e exemplos: onda/<nome>/README.md e schema.ts. USO OBRIGATÓRIO (aplica os padrões do schema): import { WordStagger, wordStaggerSchema } from "../lib/onda/registry/components/word-stagger/WordStagger"; <WordStagger {...wordStaggerSchema.parse({ kind: "word-stagger", text: "..." })} />.\n${(await Promise.all(ONDA_COMPONENTS.map(async (c) => `- ${c}: ${await firstLine(c)}`))).join("\n")}\n(As transições do Onda dependem de @remotion/transitions, que NÃO está disponível neste ambiente: faça as transições com interpolate/Sequence.)\n`;
}
const exportsOf = async (dir) => (await Promise.all((await readdir(dir)).filter((f) => /\.tsx?$/.test(f)).map(async (f) => `- lib/${basename(dir)}/${f}: ${[...(await readFile(join(dir, f), "utf8")).matchAll(/^export (?:const|function|type) (\w+)/gm)].map((x) => x[1]).join(", ")}`))).join("\n");
await writeFile(join(kitSkill, "SKILL.md"), `---\nname: vorix-kit\ndescription: API da biblioteca PERMITIDA para escrever a composição Remotion do vídeo Vorix (Shotcraft + utilitários Vorix) e código de referência de planos profissionais.\n---\n\n# Kit da composição\n\nVocê escreve src/video/Video.tsx (e, se quiser, src/video/parts/*.tsx). Imports permitidos: "react", "remotion" e caminhos relativos para ../lib/... (ex.: import { springAt, stagger, type, TYPE } from "../lib/shotcraft/Polish"). Nada mais.\n\n## Biblioteca (leia o código em lib/ antes de usar)\n${await exportsOf(join(kit, "src", "lib", "shotcraft"))}\n- lib/vorix/materials.ts: MATERIALS (vídeos/imagens reais com regiões medidas por instante) e BRAND (cores, nome, site)\n- lib/vorix/fonts.tsx: fontes já carregadas — use fontFamily "Inter", "Archivo", "Bricolage Grotesque", "Space Grotesk", "Manrope", "Sora", "DM Sans", "Fraunces", "Playfair Display" (peso 100–900)\n\n## Materiais\nUse staticFile(MATERIALS[i].file) com <OffthreadVideo startFrom={segundos*30} /> (gravações) ou <Img /> (imagens). A região {x,y,w,h} de um elemento vale no instante "at" da parada (a página pode rolar depois): para ampliar um elemento, posicione o vídeo com startFrom no instante da parada e escale/transladе o contêiner para que a região ocupe o quadro.\n\n${ondaDoc}\n## Código de referência (demos/)\nPlanos profissionais completos (Apache-2.0, reescritos do zero pelos autores). Eles importam ../../_fixtures/* — no SEU código importe de ../lib/shotcraft/*. Adapte as técnicas ao conteúdo REAL; não copie textos, marcas ou conteúdo de placeholder dos demos.\n`);
for (const t of kase.thumbs) await copyFile(resolve(dirname(caseFile), t), join(req, "imagens", basename(t)));

const schema = { type: "object", additionalProperties: false, required: ["files", "rationale", "componentsUsed", "skillsApplied"], properties: {
  files: { type: "array", minItems: 1, maxItems: 8, items: { type: "object", additionalProperties: false, required: ["path", "content"], properties: { path: { type: "string" }, content: { type: "string" } } } },
  rationale: { type: "string" }, componentsUsed: { type: "array", maxItems: 20, items: { type: "string" } },
  skillsApplied: { type: "array", maxItems: 10, items: { type: "object", additionalProperties: false, required: ["skill", "how"], properties: { skill: { type: "string" }, how: { type: "string" } } } } } };

const brief = [
  `Você é diretor(a) de arte e motion designer sênior de uma agência, e ESCREVE o vídeo como código Remotion (React/TSX). Um anúncio vertical 1080×1920, 30 fps, de ${kase.seconds} s, para ${kase.brand.name}. Responda só o JSON do schema.`,
  ``, `IDEIA: ${kase.idea}`, `MENSAGEM: ${kase.message}`, `CHAMADA: ${kase.cta}`, `MARCA: ${kase.brand.name} · ${kase.brand.tone} · cores ${JSON.stringify(kase.brand.palette)} · site ${kase.brand.site}`,
  `FATOS (só estes): ${kase.facts.join(" | ")}`,
  `MATERIAIS REAIS VALIDADOS (miniaturas anexas com os elementos medidos marcados): ${materials.map((m) => `${m.id} (${m.kind}, ${m.width}×${m.height}${m.durationSeconds ? `, ${m.durationSeconds}s` : ""}) ${m.label} — mostra: ${m.shows.join("; ")}`).join(" || ")}. As regiões medidas estão em lib/vorix/materials.ts.`,
  `ÁUDIO: sem narração; a trilha é adicionada depois (não use <Audio>).`,
  ``, `PADRÃO (o cliente reprovou tudo abaixo de anúncio pago profissional): gancho forte nos 2 primeiros segundos; tipografia com hierarquia e animação de verdade (não texto parado); interface real AMPLIADA e legível; profundidade, máscaras e transições com motivo; continuidade entre cenas; espaço usado com intenção; encerramento curto e marcante com a logo grande.`,
  `PROIBIDO: aparência de slides; textos estáticos sem propósito; recortes desorganizados; produto ou logo cortados; vazios sem intenção; sobreposição indevida; interface ilegível; encerramento longo; inventar preço, desconto ou funcionalidade; destacar valores em R$.`,
  ``, `COMO TRABALHAR: leia .agents/skills/vorix-kit/SKILL.md (API + código de referência em demos/) e as Skills de motion design disponíveis (shot-recipes, motion-art-direction, kinetic-typography, product-demo-video, shot-composition). Componha livremente: você cria as animações, interpolações, springs, máscaras, câmeras, transições e a coreografia.`,
  `REGRAS DO CÓDIGO: arquivos em src/video/ (path "Video.tsx" ou "parts/<nome>.tsx"); Video.tsx exporta \`export const DURATION_IN_FRAMES = <número>\` e \`export const Video: React.FC\`. Imports só de "react", "remotion" e "../lib/..." (ou "../../lib/..." em parts). Materiais só por staticFile. Sem fetch, rede, eval, armazenamento, process, require ou import dinâmico. TypeScript estrito.`,
].join("\n");

const remoteTools = "/var/tmp/vorix-stage-tools";
await run("ssh", [...SSH, HOST, `mkdir -p ${remoteTools}/video ${remoteTools}/editorial`]);
await run("scp", [...SSH, join(ROOT, "scripts", "video", "codex-ask.mjs"), `${HOST}:${remoteTools}/video/`]);
await run("scp", [...SSH, join(ROOT, "scripts", "editorial", "codex-events.mjs"), `${HOST}:${remoteTools}/editorial/`]);
async function codex(stage, prompt, images = true) {
  await writeFile(join(req, "prompt.txt"), prompt);
  await writeFile(join(req, "schema.json"), JSON.stringify(schema));
  if (!images) await rm(join(req, "imagens"), { recursive: true, force: true }).then(() => mkdir(join(req, "imagens")));
  const remote = `/var/tmp/vorix-provaa-${Date.now()}`;
  await run("scp", [...SSH, "-r", req, `${HOST}:${remote}`]);
  const t0 = Date.now();
  try {
    const out = await run("ssh", [...SSH, HOST, `node ${remoteTools}/video/codex-ask.mjs ${remote} 900000`]);
    const r = JSON.parse(out.trim().split("\n").at(-1));
    metrics.calls.push({ stage, ms: Date.now() - t0, ...r.usage });
    log(`codex ${stage}: ${Math.round((Date.now() - t0) / 1000)} s, in ${r.usage.inputTokens} (cache ${r.usage.cachedInputTokens}) out ${r.usage.outputTokens}, skills lidas [${(r.usage.skillReads ?? []).join(", ")}]`);
    await writeFile(join(work, `codex-${stage}.json`), JSON.stringify(r, null, 1));
    return r.output;
  } finally { await run("ssh", [...SSH, HOST, `rm -rf ${remote}`]).catch(() => undefined); }
}
const videoDir = join(kit, "src", "video");
async function writeFiles(files) {
  await rm(videoDir, { recursive: true, force: true });
  for (const f of files) {
    const rel = f.path.replace(/^src\/video\//, "").replace(/^\/+/, "");
    if (!/^(Video\.tsx|parts\/[A-Za-z0-9_-]+\.tsx?)$/.test(rel)) throw new Error(`caminho não permitido: ${f.path}`);
    await mkdir(dirname(join(videoDir, rel)), { recursive: true });
    await writeFile(join(videoDir, rel), f.content);
  }
}
// Checagem de tipos LOCAL (tsc só analisa; não executa o código).
const MG = join(ROOT, "motion-graphics");
await writeFile(join(kit, "tsconfig.json"), JSON.stringify({ compilerOptions: { target: "ES2022", module: "ESNext", moduleResolution: "Bundler", jsx: "react-jsx", strict: true, noEmit: true, skipLibCheck: true, baseUrl: ".", typeRoots: [join(MG, "node_modules", "@types")], paths: { react: [join(MG, "node_modules", "@types", "react")], "react/jsx-runtime": [join(MG, "node_modules", "@types", "react", "jsx-runtime")], remotion: [join(MG, "node_modules", "remotion")], zod: [join(MG, "node_modules", "zod")], "@remotion/paths": [join(MG, "node_modules", "@remotion", "paths")] } }, include: ["src"] }));
async function verify() {
  const st = checkCode(videoDir); metrics.static.push(st);
  if (!st.ok) return `ANÁLISE ESTÁTICA recusou: ${st.issues.join("; ")}`;
  const t0 = Date.now();
  try { await run(process.execPath, [join(MG, "node_modules", "typescript", "bin", "tsc"), "-p", join(kit, "tsconfig.json")]); metrics.typecheck.push({ ok: true, ms: Date.now() - t0 }); return null; }
  catch (e) { const msg = (e.stdout || e.message).split("\n").filter((l) => /error TS/.test(l)).slice(0, 25).join("\n"); metrics.typecheck.push({ ok: false, ms: Date.now() - t0, errors: msg.split("\n").length }); return `ERROS DE TIPO (tsc):\n${msg}`; }
}

// ---------------------------------------------------------------- 3) contêiner ISOLADO no servidor (sem rede, sem segredos)
async function sandbox(mode, frames = "") {
  const id = `vorix-sbx-${Date.now()}`;
  const base = `/var/tmp/${id}`;
  await run("ssh", [...SSH, HOST, `mkdir -p ${base}/out && chown 1000:1000 ${base}/out`]);
  await run("scp", [...SSH, "-r", kit, `${HOST}:${base}/kit`]);
  const docker = `docker run --rm --name ${id} --network none --read-only --tmpfs /tmp:rw,exec,size=2g --shm-size 1g --cpus 2 --memory 3g --memory-swap 3g --pids-limit 512 --cap-drop ALL --security-opt no-new-privileges --user 1000:1000 -e HOME=/tmp -v ${base}/kit:/kit:ro -v ${base}/out:/out:rw --entrypoint node zuno-video-worker:latest /kit/render.mjs ${mode} ${frames}`;
  const stats = `(for i in $(seq 1 600); do docker stats --no-stream --format '{{.CPUPerc}} {{.MemUsage}}' ${id} >> ${base}/stats.txt 2>/dev/null; [ -f ${base}/done ] && break; sleep 2; done) >/dev/null 2>&1 &`;
  const t0 = Date.now();
  let result, err;
  try { result = await run("ssh", [...SSH, HOST, `${stats} timeout 900 ${docker}; c=$?; touch ${base}/done; exit $c`]); } catch (e) { err = e; }
  const statsTxt = await run("ssh", [...SSH, HOST, `cat ${base}/stats.txt 2>/dev/null; true`]);
  const cpus = [...statsTxt.matchAll(/([\d.]+)%/g)].map((m) => Number(m[1])), mems = [...statsTxt.matchAll(/([\d.]+)(MiB|GiB)\s*\//g)].map((m) => Number(m[1]) * (m[2] === "GiB" ? 1024 : 1));
  const entry = { mode, ms: Date.now() - t0, peakCpuPercent: cpus.length ? Math.max(...cpus) : null, peakMemMiB: mems.length ? Math.round(Math.max(...mems)) : null, ok: !err };
  if (!err) {
    const local = join(work, `out-${mode}-${Date.now()}`);
    await run("scp", [...SSH, "-r", `${HOST}:${base}/out`, local]);
    Object.assign(entry, JSON.parse(result.trim().split("\n").filter((l) => l.startsWith("{")).at(-1) ?? "{}"), { dir: local });
  } else entry.error = err.message.slice(-1500);
  await run("ssh", [...SSH, HOST, `rm -rf ${base}; docker rm -f ${id} >/dev/null 2>&1; true`]);
  metrics.sandbox.push(entry);
  log(`sandbox ${mode}: ${entry.ok ? "ok" : "ERRO"} ${Math.round(entry.ms / 1000)} s, pico CPU ${entry.peakCpuPercent}% mem ${entry.peakMemMiB} MiB`);
  return entry;
}

let out;
if (process.env.STORYBOARD === "1") {
  // AUTÔNOMA COM STORYBOARD VISUAL — orçamento: ≤ 4 chamadas (storyboard, crítica+correção do storyboard, animação, 1 compilação).
  const BUDGET = { calls: 4 };
  const budget = () => { if (metrics.calls.length >= BUDGET.calls) throw new Error(`orçamento de ${BUDGET.calls} chamadas esgotado`); };
  const sharp = (await import("sharp")).default;
  // Catálogo visual dos componentes + miniaturas dos materiais (o que a IA VÊ).
  await rm(join(req, "imagens"), { recursive: true, force: true }); await mkdir(join(req, "imagens"));
  if (process.env.CATALOG_IMG) await copyFile(process.env.CATALOG_IMG, join(req, "imagens", "00-catalogo-componentes.jpg"));
  for (const m of materials.filter((x) => x.kind !== "screen_recording")) await sharp(join(kit, "public", m.file)).resize({ width: 360, height: 360, fit: "inside" }).flatten({ background: "#555" }).jpeg({ quality: 80 }).toFile(join(req, "imagens", `mat-${m.id}.jpg`));
  const sbFrames = (n) => Array.from({ length: n }, (_, i) => i * 10 + 5).join(",");
  const sheetOf = async (dir, out, label) => {
    const q = (await readdir(dir)).filter((f) => f.endsWith(".jpg")).sort();
    const tw = 270, th = 480;
    await sharp({ create: { width: Math.min(6, q.length) * (tw + 6), height: Math.ceil(q.length / 6) * (th + 6), channels: 3, background: "#fff" } })
      .composite(await Promise.all(q.map(async (f, i) => ({ input: await sharp(join(dir, f)).resize({ width: tw, height: th, fit: "contain", background: "#000" }).toBuffer(), left: (i % 6) * (tw + 6), top: Math.floor(i / 6) * (th + 6) })))).jpeg({ quality: 82 }).toFile(out);
    return q.length;
  };
  const compact = `MATERIAIS (arquivos em public/, use staticFile): ${materials.map((m) => `${m.file} — ${m.kind}, ${m.width}×${m.height}: ${m.label}`).join(" | ")}. A imagem 00-catalogo-componentes.jpg mostra como os componentes Onda ficam COM OS PADRÕES (fracos no vertical: precisam de posição/tamanho, ou faça você mesmo com Remotion).`;
  const SB_RULES = `STORYBOARD = arquivo src/video/Video.tsx que exporta \`export const SCENES = <n>\`, \`export const DURATION_IN_FRAMES = SCENES * 10\` e \`export const Video: React.FC\` mostrando, em <Sequence from={i*10} durationInFrames={10}>, o QUADRO-CHAVE ESTÁTICO de cada cena (como a cena fica no seu momento mais importante), sem animação. 4 a 6 cenas. Use os materiais reais em tamanho real de composição (posição, escala, camadas, tipografia final). Em rationale, para cada cena: conceito, elemento dominante, hierarquia, enquadramento, movimento pretendido e transição de saída.`;
  const sbBrief = `${brief}\n\n${compact}\n\nETAPA 1 DE 2 — DIREÇÃO DE ARTE EM QUADROS-CHAVE (não anime ainda).\n${SB_RULES}\nO quadro inteiro (1080×1920) deve ser composto com intenção: nada de título no topo + cartão no meio + metade de baixo vazia; varie enquadramento e escala entre cenas; produto e prova reais grandes e legíveis.`;
  budget();
  let sb = await codex("storyboard", sbBrief);
  await writeFile(join(work, "storyboard-1.json"), JSON.stringify(sb, null, 1));
  await writeFiles(sb.files);
  let v = await verify();
  if (v) { budget(); sb = await codex("storyboard-compilacao", `${sbBrief}\n\nCORRIJA (devolva todos os arquivos):\n${v}\n\nCÓDIGO:\n${sb.files.map((f) => `--- ${f.path}\n${f.content}`).join("\n")}`, false); await writeFiles(sb.files); v = await verify(); }
  if (v) throw new Error(`BLOQUEADO: storyboard não compila: ${v.slice(0, 400)}`);
  const scenes = Number(sb.files.find((f) => /Video\.tsx$/.test(f.path))?.content.match(/export const SCENES\s*=\s*(\d+)/)?.[1] ?? 5);
  let r1 = await sandbox("preview", sbFrames(scenes));
  if (!r1.ok) throw new Error(`BLOQUEADO (infraestrutura?): storyboard não renderiza: ${r1.error?.slice(-400)}`);
  await sheetOf(r1.dir, join(work, "storyboard-1.jpg"));
  // ETAPA 1b — crítica e correção NA MESMA chamada (separação lógica no schema: critique antes de files).
  await rm(join(req, "imagens"), { recursive: true, force: true }); await mkdir(join(req, "imagens"));
  await copyFile(join(work, "storyboard-1.jpg"), join(req, "imagens", "storyboard-1.jpg"));
  budget();
  const sb2 = await codex("storyboard-revisao", `${sbBrief}\n\nA imagem anexa é o SEU storyboard renderizado (um quadro-chave por cena, em ordem). Primeiro critique com rigor de agência (composição, hierarquia, escala, uso do quadro, legibilidade, variedade de enquadramento, força comercial) e escreva a crítica no início do rationale (prefixo "CRÍTICA:"), com o problema de cada cena. Depois devolva o storyboard CORRIGIDO (todos os arquivos).\n\nCÓDIGO ATUAL:\n${sb.files.map((f) => `--- ${f.path}\n${f.content}`).join("\n")}`);
  await writeFiles(sb2.files);
  v = await verify();
  if (!v) { sb = sb2; const sc2 = Number(sb.files.find((f) => /Video\.tsx$/.test(f.path))?.content.match(/export const SCENES\s*=\s*(\d+)/)?.[1] ?? scenes); const r2 = await sandbox("preview", sbFrames(sc2)); if (r2.ok) await sheetOf(r2.dir, join(work, "storyboard-2.jpg")); }
  else { metrics.errors.push(`storyboard revisado não compila; mantém o 1: ${v.slice(0, 200)}`); await writeFiles(sb.files); }
  await writeFile(join(work, "storyboard-aprovado.json"), JSON.stringify(sb, null, 1));
  // ETAPA 2 — animação do storyboard aprovado.
  await rm(join(req, "imagens"), { recursive: true, force: true }); await mkdir(join(req, "imagens"));
  const sbImg = existsSync(join(work, "storyboard-2.jpg")) ? join(work, "storyboard-2.jpg") : join(work, "storyboard-1.jpg");
  await copyFile(sbImg, join(req, "imagens", "storyboard-aprovado.jpg"));
  budget();
  out = await codex("animacao", `${brief}\n\n${compact}\n\nETAPA 2 DE 2 — ANIME O STORYBOARD APROVADO (imagem anexa + código abaixo). Mantenha a direção de arte de cada quadro-chave; crie o movimento DENTRO das cenas (não só entrada e saída), a coreografia dos elementos, as transições com motivo e a continuidade. Duração total ${kase.seconds} s (${kase.seconds * 30} quadros). Devolva todos os arquivos (Video.tsx com DURATION_IN_FRAMES = ${kase.seconds * 30}).\n\nSTORYBOARD APROVADO (código e rationale):\n${sb.rationale}\n${sb.files.map((f) => `--- ${f.path}\n${f.content}`).join("\n")}`, false);
  await writeFiles(out.files);
  v = await verify();
  if (v && metrics.calls.length < BUDGET.calls) { out = await codex("animacao-compilacao", `CORRIJA SÓ O NECESSÁRIO e devolva todos os arquivos:\n${v}\n\nCÓDIGO:\n${out.files.map((f) => `--- ${f.path}\n${f.content}`).join("\n")}`, false); await writeFiles(out.files); v = await verify(); }
  if (v) { await writeFile(join(work, "metricas.json"), JSON.stringify(metrics, null, 1)); throw new Error(`BLOQUEADO: animação não compila dentro do orçamento: ${v.slice(0, 400)}`); }
  const fin2 = await sandbox("final");
  if (!fin2.ok) { await writeFile(join(work, "metricas.json"), JSON.stringify(metrics, null, 1)); throw new Error(`BLOQUEADO: render final: ${fin2.error?.slice(-400)}`); }
  await copyFile(join(fin2.dir, "video.mp4"), join(work, "video-mudo.mp4"));
  await cp(videoDir, join(work, "codigo-final"), { recursive: true });
  await writeFile(join(work, "metricas.json"), JSON.stringify(metrics, null, 1));
  log("autônoma com storyboard pronta", { chamadas: metrics.calls.length });
  process.exit(0);
}
if (process.env.CONTROLLED) {
  // PROVA CONTROLADA: composição escrita pela IA desenvolvedora (referência técnica), mesmo kit, mesmo contêiner.
  await writeFiles([{ path: "Video.tsx", content: await readFile(process.env.CONTROLLED, "utf8") }]);
  const v = await verify(); if (v) { log("controlada não compila", { v: v.slice(0, 1500) }); process.exit(1); }
  const pv0 = await sandbox("preview", Array.from({ length: 12 }, (_, i) => Math.round((i + 0.5) * 270 / 12)).join(","));
  if (!pv0.ok) { log("prévia falhou", { err: pv0.error?.slice(-800) }); process.exit(1); }
  const fin0 = await sandbox("final");
  if (!fin0.ok) { log("final falhou", { err: fin0.error?.slice(-800) }); process.exit(1); }
  await copyFile(join(fin0.dir, "video.mp4"), join(work, "video-mudo.mp4"));
  await writeFile(join(work, "metricas.json"), JSON.stringify(metrics, null, 1));
  log("controlada pronta", { dir: pv0.dir });
  process.exit(0);
}
if (process.env.CATALOG === "1") {
  // CATÁLOGO VISUAL dos componentes (código da Vorix): renderiza cada componente em quadros e monta a prancha rotulada.
  const src = await readFile(join(here, "catalog", "Video.tsx"), "utf8");
  await writeFiles([{ path: "Video.tsx", content: src }]);
  const v = await verify(); if (v) { log("catálogo não compila", { v: v.slice(0, 1500) }); process.exit(1); }
  const names = src.match(/^export const CATALOG = \[(.*)\];/m)[1].split(",").map((x) => x.trim().replace(/"/g, ""));
  const r = await sandbox("preview", names.map((_, i) => i * 30 + 22).join(","));
  if (!r.ok) { log("catálogo falhou no contêiner", { err: r.error?.slice(-800) }); process.exit(1); }
  const sharp = (await import("sharp")).default;
  const files = (await readdir(r.dir)).filter((f) => f.endsWith(".jpg")).sort();
  const tw = 216, th = 384, lab = 30;
  const comps = [];
  for (const [i, f] of files.entries()) {
    comps.push({ input: await sharp(join(r.dir, f)).resize({ width: tw, height: th }).toBuffer(), left: (i % 5) * (tw + 6), top: Math.floor(i / 5) * (th + lab + 6) + lab });
    comps.push({ input: Buffer.from(`<svg width="${tw}" height="${lab}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#111"/><text x="6" y="21" font-family="Arial" font-size="17" fill="#fff">${names[i]}</text></svg>`), left: (i % 5) * (tw + 6), top: Math.floor(i / 5) * (th + lab + 6) });
  }
  const out = join(work, "catalogo-componentes.jpg");
  await sharp({ create: { width: 5 * (tw + 6), height: 2 * (th + lab + 6), channels: 3, background: "#fff" } }).composite(comps).jpeg({ quality: 82 }).toFile(out);
  log("catálogo pronto", { out, quadros: files.length });
  process.exit(0);
}
if (process.env.SMOKE === "1") {
  // Teste de fumaça SEM IA: valida biblioteca, checagem de tipos e contêiner antes de gastar chamadas.
  const dfFile = (await readdir(join(kit, "src", "lib", "onda", "registry", "components", "device-frame"))).find((f) => f.endsWith(".tsx")).replace(/\.tsx$/, "");
  await writeFiles([{ path: "Video.tsx", content: `import React from "react";
import { AbsoluteFill } from "remotion";
import { WordStagger, wordStaggerSchema } from "../lib/onda/registry/components/word-stagger/WordStagger";
import * as DF from "../lib/onda/registry/components/device-frame/${dfFile}";
export const DURATION_IN_FRAMES = 60;
export const Video: React.FC = () => (<AbsoluteFill style={{ background: "#080E23" }}><WordStagger {...wordStaggerSchema.parse({ kind: "word-stagger", text: "teste de fumaça", fontSize: 96, color: "#FFFFFF" })} />{Object.keys(DF).length ? null : null}</AbsoluteFill>);
` }]);
  const v = await verify(); log("smoke verify", { v: v?.slice(0, 1500) ?? "ok" });
  if (!v) { const r = await sandbox("preview", "10,40"); log("smoke sandbox", { ok: r.ok, err: r.error?.slice(-800) }); }
  process.exit(0);
}
// ---------------------------------------------------------------- 4) criação → compilação → prévia → 1 correção → final
// RESUME_FROM=<codex-*.json>: retoma com o último código do Codex (sem nova chamada de criação) — usado quando a falha foi de infraestrutura.
const resume = process.env.RESUME_FROM;
out = resume ? JSON.parse(await readFile(join(work, resume), "utf8")).output : await codex("criacao", brief);
if (resume) for (const f of ["codex-criacao.json", "codex-execucao-1.json", "codex-execucao-2.json"]) { try { const r = JSON.parse(await readFile(join(work, f), "utf8")); metrics.calls.push({ stage: `${f.replace(/codex-|\.json/g, "")} (antes da correção da infraestrutura)`, ...r.usage }); } catch {} }
if (!resume) await writeFile(join(work, "direcao-inicial.json"), JSON.stringify(out, null, 1));
await writeFiles(out.files);
let problem = await verify();
for (let i = 1; problem && i <= 2; i += 1) {
  log(`correção de compilação ${i}`, { problem: problem.slice(0, 300) });
  out = await codex(`compilacao-${i}`, `${brief}\n\nSEU CÓDIGO ANTERIOR NÃO PASSOU NA VERIFICAÇÃO. Corrija só o necessário e devolva TODOS os arquivos.\n${problem}\n\nCÓDIGO ANTERIOR:\n${out.files.map((f) => `--- ${f.path}\n${f.content}`).join("\n")}`, false);
  await writeFiles(out.files); problem = await verify();
}
if (problem) { metrics.errors.push(problem); await writeFile(join(work, "metricas.json"), JSON.stringify(metrics, null, 1)); throw new Error(`BLOQUEADO na compilação: ${problem.slice(0, 600)}`); }
if (process.env.FINAL_ONLY === "1") {
  // Só o render final do código já revisado (falha anterior foi de infraestrutura, sem nova chamada à IA).
  for (const f of ["codex-revisao.json"]) { try { const r = JSON.parse(await readFile(join(work, f), "utf8")); metrics.calls.push({ stage: "revisao", ...r.usage }); } catch {} }
  const fin0 = await sandbox("final");
  if (!fin0.ok) { await writeFile(join(work, "metricas.json"), JSON.stringify(metrics, null, 1)); throw new Error("BLOQUEADO: render final falhou"); }
  await copyFile(join(fin0.dir, "video.mp4"), join(work, "video-mudo.mp4"));
  await cp(videoDir, join(work, "codigo-final"), { recursive: true });
  await writeFile(join(work, "metricas.json"), JSON.stringify(metrics, null, 1));
  console.log(JSON.stringify({ ok: true, video: join(work, "video-mudo.mp4") }));
  process.exit(0);
}
let pv = await sandbox("preview", Array.from({ length: 12 }, (_, i) => Math.round((i + 0.5) * (kase.seconds * 30) / 12)).join(","));
for (let i = 1; !pv.ok && !resume && i <= 2; i += 1) {
  out = await codex(`execucao-${i}`, `${brief}\n\nSEU CÓDIGO FALHOU AO EMPACOTAR/RENDERIZAR. Corrija e devolva TODOS os arquivos.\nERRO:\n${pv.error}\n\nCÓDIGO:\n${out.files.map((f) => `--- ${f.path}\n${f.content}`).join("\n")}`, false);
  await writeFiles(out.files); problem = await verify(); if (problem) continue;
  pv = await sandbox("preview", Array.from({ length: 12 }, (_, i2) => Math.round((i2 + 0.5) * (kase.seconds * 30) / 12)).join(","));
}
if (!pv.ok) { await writeFile(join(work, "metricas.json"), JSON.stringify(metrics, null, 1)); throw new Error("BLOQUEADO: a composição não renderiza no contêiner"); }
// Prancha da prévia → 1 correção de qualidade (a IA vê o resultado do próprio código).
const sharp = (await import("sharp")).default;
const q = (await readdir(pv.dir)).filter((f) => f.endsWith(".jpg")).sort();
const tile = 288, th = 512;
const sheet = join(req, "imagens", "previa.jpg");
await rm(join(req, "imagens"), { recursive: true, force: true }); await mkdir(join(req, "imagens"));
await sharp({ create: { width: 6 * (tile + 6), height: 2 * (th + 6), channels: 3, background: "#fff" } }).composite(await Promise.all(q.map(async (f, i) => ({ input: await sharp(join(pv.dir, f)).resize({ width: tile, height: th, fit: "contain", background: "#000" }).toBuffer(), left: (i % 6) * (tile + 6), top: Math.floor(i / 6) * (th + 6) })))).jpeg({ quality: 82 }).toFile(sheet);
await copyFile(sheet, join(work, "previa-1.jpg"));
const revised = await codex("revisao", `${brief}\n\nA imagem anexa é a PRÉVIA REAL do seu código (12 quadros em ordem, da esquerda para a direita, linha 1 depois linha 2, um a cada ${(kase.seconds / 12).toFixed(2)} s). Avalie com rigor de agência contra o PADRÃO e o PROIBIDO acima. Se estiver no nível de anúncio pago, devolva os MESMOS arquivos; se não, corrija o código (uma única revisão) e explique em rationale o que viu e o que mudou.\n\nCÓDIGO ATUAL:\n${out.files.map((f) => `--- ${f.path}\n${f.content}`).join("\n")}`);
await writeFiles(revised.files);
problem = await verify();
if (!problem) out = revised; else { log("revisão não compila; mantém a versão anterior", { problem: problem.slice(0, 200) }); metrics.errors.push(`revisão descartada: ${problem.slice(0, 300)}`); await writeFiles(out.files); }
const fin = await sandbox("final");
if (!fin.ok) { await writeFile(join(work, "metricas.json"), JSON.stringify(metrics, null, 1)); throw new Error("BLOQUEADO: render final falhou"); }
await copyFile(join(fin.dir, "video.mp4"), join(work, "video-mudo.mp4"));
await cp(videoDir, join(work, "codigo-final"), { recursive: true });
await writeFile(join(work, "metricas.json"), JSON.stringify(metrics, null, 1));
console.log(JSON.stringify({ ok: true, video: join(work, "video-mudo.mp4"), output }));
