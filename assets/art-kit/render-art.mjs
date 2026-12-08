// Executado DENTRO do contêiner isolado (imagem do worker: Remotion + Chromium). Renderiza cada TELA da peça e MEDE.
//   node /kit/render-art.mjs   → /out/arte-<n>.png (1080×1350), /out/prancha.jpg (série inteira), /out/checks.json
// Validações determinísticas (código da Vorix, não opinião): dimensões, texto cortado/fora da margem, corpo mínimo,
// textos sobrepostos, texto sobre área protegida, logo presente e legível, textos obrigatórios da TELA presentes,
// imagem ampliada. Sempre termina com UMA linha JSON: { ok, screens, problems } ou { ok:false, kind, error }.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const W = 1080, H = 1350;
const MARGIN = 40;            // nenhum texto a menos de 40 px da borda
const MIN_FONT = 26;          // corpo mínimo no feed (1080 px de largura, lido no celular)
const done = (r, code = 0) => { console.log(JSON.stringify(r)); process.exit(code); };
const INFRA = /ENOSPC|ENOMEM|Failed to launch|Target closed|SIGKILL|out of memory/i;
const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9%$,.]+/g, " ").trim();
const inter = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

export function checkScreen(probe, must, logoFile) {
  const problems = [];
  const texts = probe?.texts ?? [], images = probe?.images ?? [], prot = probe?.protectedAreas ?? [];
  if (!probe) problems.push("medição do layout indisponível");
  for (const t of texts) {
    const b = t.box;
    if (t.clipped) problems.push(`texto cortado pela caixa: "${t.text.slice(0, 50)}"`);
    if (b.x < MARGIN || b.y < MARGIN || b.x + b.w > W - MARGIN || b.y + b.h > H - MARGIN) problems.push(`texto a menos de ${MARGIN}px da borda ou fora do quadro: "${t.text.slice(0, 50)}"`);
    if (t.fontSize < MIN_FONT) problems.push(`texto pequeno demais para celular (${t.fontSize}px < ${MIN_FONT}px): "${t.text.slice(0, 50)}"`);
  }
  // SOBREPOSIÇÃO LINHA A LINHA (07/12/2026, PBC-023 r2 barrada e VWX-034 sem destaque na chamada): palavra destacada no meio
  // de um parágrafo que quebra de linha gera caixas-envelope que se cruzam sem letra nenhuma sobreposta. Com as linhas
  // medidas, a conta é a mesma (12% da menor área) sobre as LINHAS de cada texto; sem elas (medição antiga), a caixa.
  const parts = (t) => (Array.isArray(t.lines) && t.lines.length ? t.lines : [t.box]);
  const area = (list) => list.reduce((sum, b) => sum + b.w * b.h, 0);
  for (let i = 0; i < texts.length; i += 1) for (let j = i + 1; j < texts.length; j += 1) {
    const a = parts(texts[i]), b = parts(texts[j]);
    const shared = a.reduce((sum, x) => sum + b.reduce((acc, y) => acc + inter(x, y), 0), 0);
    if (shared > 0.12 * Math.min(area(a), area(b))) problems.push(`textos sobrepostos: "${texts[i].text.slice(0, 30)}" × "${texts[j].text.slice(0, 30)}"`);
  }
  // Texto sobre área protegida: a sobreposição DECLARADA intencional (data-overlap-ok na área) não é defeito.
  for (const p of prot.filter((p) => p.kind !== "logo" && !(p.overlapOk ?? []).some((name) => name === "*" || name === "texto"))) for (const t of texts) if (inter(p.box, t.box) > 0.15 * t.box.w * t.box.h) problems.push(`texto sobre área protegida (${p.kind}): "${t.text.slice(0, 40)}"`);
  // COLISÕES medidas por pontos (hit-test do Chromium): objeto desenhado (SVG/forma nomeada) × texto não declarado = defeito
  // objetivo; com IMAGEM a transparência do arquivo pode enganar o hit-test → vai à revisão visual para confirmar.
  const toConfirm = [], intentional = [];
  for (const c of probe?.collisions ?? []) {
    const label = `${c.kind === "objeto_sobre_texto" ? "objeto cobre texto" : "texto passa sobre objeto"}: "${String(c.text).slice(0, 40)}" × ${c.object} (${Math.round(c.ratio * 100)}% dos pontos)`;
    if (c.intentional) intentional.push(label);
    else if (c.image) toConfirm.push(label);
    else problems.push(`colisão — ${label}`);
  }
  for (const o of probe?.occlusions ?? []) {
    const label = `${o.area} coberto por ${o.by} (${Math.round(o.ratio * 100)}% da área)`;
    if (o.intentional) intentional.push(label);
    else problems.push(`área protegida coberta — ${label}`);
  }
  const all = norm(texts.map((t) => t.text).join(" "));
  for (const [k, v] of Object.entries(must ?? {})) if (v && !all.includes(norm(v))) problems.push(`texto obrigatório ausente ou alterado (${k}): "${String(v).slice(0, 60)}"`);
  if (logoFile) {
    const logo = images.find((i) => i.src === logoFile.split("/").pop()) ?? images.find((i) => /^logo-/.test(i.src));
    if (!logo) problems.push("logo oficial ausente");
    else {
      if (logo.box.w < 110 && logo.box.h < 60) problems.push(`logo pequeno demais (${logo.box.w}x${logo.box.h}px)`);
      if (logo.box.x < 0 || logo.box.y < 0 || logo.box.x + logo.box.w > W || logo.box.y + logo.box.h > H) problems.push("logo cortado pela borda");
    }
  }
  for (const i of images) if (i.upscale > 1.6 && i.box.w * i.box.h > 0.08 * W * H) problems.push(`imagem ampliada ${i.upscale}x além do arquivo original: ${i.src}`);
  return { problems, minFont: texts.length ? Math.min(...texts.map((t) => t.fontSize)) : null, texts: texts.length, toConfirm, intentional };
}

/**
 * TEXTO REAL DAS CAPTURAS COBERTO (08/12/2026, PBC-036: cursor desenhado sobre "Ver oferta no Mercado Livre"). Puro, sobre
 * três renders do MESMO quadro em RGBA cru: `art` (a peça), `caps` (só as capturas reais, como na peça) e `mask` (só as
 * capturas trocadas pela máscara das palavras: B = 255 − índice da captura, R + 256·G = índice da palavra). Pixel de palavra
 * em que a peça difere das capturas sozinhas = algo por cima do texto real. Devolve, por palavra vista, os pixels visíveis e
 * os cobertos. `files` = arquivos na ordem de brief.captureText.
 */
export const COVER_DIFF = 72;
export function captureCoverage({ art, caps, mask, channels = 4 }, files, captureText) {
  const tally = new Map();
  for (let i = 0; i + 2 < mask.length; i += channels) {
    const b = mask[i + 2];
    if (b < 248) continue;
    const capIndex = 255 - b;
    const file = files[capIndex];
    const data = file ? captureText[file] : undefined;
    if (!data) continue;
    const index = mask[i] + 256 * mask[i + 1];
    if (index >= data.words.length) continue;
    const key = `${capIndex}:${index}`;
    const item = tally.get(key) ?? { file, index, visible: 0, covered: 0 };
    item.visible += 1;
    if (Math.abs(art[i] - caps[i]) + Math.abs(art[i + 1] - caps[i + 1]) + Math.abs(art[i + 2] - caps[i + 2]) > COVER_DIFF) item.covered += 1;
    tally.set(key, item);
  }
  return [...tally.values()].map((item) => {
    const [, , , , relevant, text] = captureText[item.file].words[item.index];
    return { file: item.file, text, relevant: relevant === 1, visible: item.visible, covered: item.covered, ratio: item.visible ? Math.round((item.covered / item.visible) * 100) / 100 : 0 };
  });
}
/** Problemas (texto RELEVANTE coberto = defeito) e o que vai só à revisão (texto não relevante sob outro elemento). */
export function captureCoverProblems(coverage, { minVisible = 6, minRatio = 0.3 } = {}) {
  const hit = coverage.filter((item) => item.visible >= minVisible && item.ratio >= minRatio);
  const byFile = (list) => { const map = new Map(); for (const item of list) map.set(item.file, [...(map.get(item.file) ?? []), item]); return [...map.entries()]; };
  const words = (list) => list.slice(0, 6).map((item) => `"${item.text}" ${Math.round(item.ratio * 100)}%`).join(", ");
  return {
    problems: byFile(hit.filter((item) => item.relevant)).map(([file, list]) => `texto real da captura coberto por outro elemento (${file}): ${words(list)} — tire o elemento de cima do texto da tela real ou mude o trecho`),
    toConfirm: byFile(hit.filter((item) => !item.relevant)).map(([file, list]) => `texto não relevante da captura sob outro elemento (${file}): ${words(list)}`),
  };
}

// MEDIDAS COMPACTAS na própria saída do render (07/12/2026, eficiência): na 030b o designer gastou 2 chamadas abrindo o
// checks.json (4,5 mil caracteres) para saber onde cada texto e imagem caíram. A saída agora traz o essencial em uma linha
// por elemento — texto (início, corpo, caixa) e imagem (arquivo, caixa, ampliação) —, com teto de tamanho.
const box = (b) => `${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.w)}x${Math.round(b.h)}`;
export function measures(probe, { maxTexts = 16, maxImages = 8 } = {}) {
  const texts = (probe?.texts ?? []).slice(0, maxTexts).map((t) => `"${String(t.text).replace(/\s+/g, " ").slice(0, 28)}" ${t.fontSize}px @${box(t.box)}`);
  const images = (probe?.images ?? []).slice(0, maxImages).map((i) => `${i.src} @${box(i.box)}${i.upscale > 1 ? ` ×${i.upscale}` : ""}`);
  return { texts, images };
}

/**
 * CACHE DO EMPACOTADOR POR SESSÃO (07/12/2026, eficiência: 4 renders = 354 s na PBC-020; medido: o empacotamento é ~95%
 * de cada render, navegador + quadros ~3 s). `VORIX_RENDER_CACHE` = diretório da SESSÃO (tmpfs do contêiner do designer,
 * ou pasta da execução no render do piloto) — nunca compartilhado entre sessões, marcas ou execuções. Usa o cache
 * OFICIAL do Remotion (enableCaching + rootDir = a pasta da sessão; o Remotion grava em <pasta>/.cache/webpack e
 * sobrescreveria qualquer `cache` próprio). A validade de cada módulo é decidida pelo HASH DO CONTEÚDO (snapshot — esta
 * parte o Remotion não sobrescreve): Art.tsx, brief e a raiz do kit alterados sempre recompilam; só o que não mudou
 * (bibliotecas) é reaproveitado. As imagens de public/ são copiadas de novo a cada render (nada de imagem velha).
 * Sem a variável (ou caminho inválido): o comportamento antigo, sem cache.
 */
export function bundleCacheConfig(dir = process.env.VORIX_RENDER_CACHE) {
  if (typeof dir !== "string" || !dir.startsWith("/") || /(^|\/)\.\.(\/|$)/.test(dir)) return { enableCaching: false, override: {} };
  return {
    enableCaching: true, rootDir: dir,
    override: { snapshot: { module: { hash: true, timestamp: false }, resolve: { hash: true, timestamp: false }, resolveBuildDependencies: { hash: true, timestamp: false }, buildDependencies: { hash: true, timestamp: false } } },
  };
}

async function main() {
  const t0 = Date.now();
  const timings = {};
  const lap = (name, since) => { timings[name] = Date.now() - since; return Date.now(); };
  const { bundle } = await import("/app/motion-graphics/node_modules/@remotion/bundler/dist/index.js");
  const { openBrowser, renderStill, selectComposition } = await import("/app/motion-graphics/node_modules/@remotion/renderer/dist/index.js");
  const brief = JSON.parse(readFileSync("/kit/src/brief.json", "utf8"));
  const cacheConfig = bundleCacheConfig();
  if (cacheConfig.rootDir) mkdirSync(cacheConfig.rootDir, { recursive: true });
  let t = Date.now();
  const serveUrl = await bundle({ entryPoint: "/kit/src/index.tsx", outDir: "/tmp/bundle", publicDir: "/kit/public", enableCaching: cacheConfig.enableCaching,
    ...(cacheConfig.rootDir ? { rootDir: cacheConfig.rootDir } : {}),
    webpackOverride: (c) => ({ ...c, resolve: { ...c.resolve, modules: ["/app/motion-graphics/node_modules", "node_modules"] }, resolveLoader: { ...c.resolveLoader, modules: ["/app/motion-graphics/node_modules", "node_modules"] }, ...cacheConfig.override }) });
  t = lap("bundle", t);
  timings.cache = cacheConfig.enableCaching;
  const CHROME_ROOT = "/app/motion-graphics/node_modules/.remotion/chrome-headless-shell";
  const browserExecutable = existsSync(CHROME_ROOT) ? readdirSync(CHROME_ROOT).map((v) => `${CHROME_ROOT}/${v}/linux64/chrome-headless-shell-linux64/chrome-headless-shell`).find((p) => existsSync(p)) : undefined;
  const chromiumOptions = { gl: "swangle" };
  const probes = new Map();
  const onBrowserLog = (log) => { const t = String(log?.text ?? ""); if (t.startsWith("VORIX_ART ")) { try { const p = JSON.parse(t.slice(10)); probes.set(p.frame ?? 0, p); } catch { /* ilegível */ } } };
  const browser = await openBrowser("chrome", { browserExecutable, chromiumOptions });
  t = lap("browser", t);
  const composition = await selectComposition({ serveUrl, id: "Art", chromiumOptions, browserExecutable, puppeteerInstance: browser });
  t = lap("select", t);
  const n = composition.durationInFrames;
  for (let f = 0; f < n; f += 1) await renderStill({ serveUrl, composition, frame: f, output: `/out/arte-${f + 1}.png`, imageFormat: "png", scale: 1, chromiumOptions, browserExecutable, puppeteerInstance: browser, onBrowserLog });
  t = lap("frames", t);
  // TEXTO REAL DAS CAPTURAS: dois renders a mais por quadro que MOSTRA uma captura com palavras lidas (máscara e só capturas).
  const captureText = brief.captureText ?? {};
  const captureFiles = Object.keys(captureText).slice(0, 8);
  const coverRenders = [];
  if (captureFiles.length) {
    for (let f = 0; f < n; f += 1) {
      const shows = (probes.get(f)?.images ?? []).some((image) => captureFiles.includes(image.src));
      if (!shows) continue;
      try {
        await renderStill({ serveUrl, composition, frame: f, output: `/tmp/mascara-${f + 1}.png`, imageFormat: "png", scale: 1, chromiumOptions, browserExecutable, puppeteerInstance: browser, inputProps: { vorixMode: "mask" } });
        await renderStill({ serveUrl, composition, frame: f, output: `/tmp/capturas-${f + 1}.png`, imageFormat: "png", scale: 1, chromiumOptions, browserExecutable, puppeteerInstance: browser, inputProps: { vorixMode: "captures" } });
        coverRenders.push(f);
      } catch (error) { coverRenders.push({ frame: f, error: String(error?.message ?? error).slice(0, 160) }); }
    }
    t = lap("capturas", t);
  }
  await browser.close({ silent: true }).catch(() => undefined);
  const sharp = createRequire("/app/package.json")("sharp");
  // Prancha da série (como o carrossel é visto, tela a tela) para o designer e a revisão olharem de uma vez.
  const tw = 432, th = 540, cols = Math.min(3, n), rows = Math.ceil(n / cols);
  await sharp({ create: { width: cols * (tw + 12) + 12, height: rows * (th + 12) + 12, channels: 3, background: "#ffffff" } })
    .composite(await Promise.all(Array.from({ length: n }, async (_, i) => ({ input: await sharp(`/out/arte-${i + 1}.png`).resize(tw, th).toBuffer(), left: 12 + (i % cols) * (tw + 12), top: 12 + Math.floor(i / cols) * (th + 12) }))))
    .jpeg({ quality: 82 }).toFile("/out/prancha.jpg");
  const screens = [];
  const problems = [];
  const coverage = [];
  const raw = async (file) => (await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true }));
  for (let f = 0; f < n; f += 1) {
    const meta = await sharp(`/out/arte-${f + 1}.png`).metadata();
    const c = checkScreen(probes.get(f), brief.screens?.[f]?.mustInclude ?? brief.mustInclude, brief.logo);
    if (coverRenders.includes(f)) {
      try {
        const [art, caps, mask] = await Promise.all([raw(`/out/arte-${f + 1}.png`), raw(`/tmp/capturas-${f + 1}.png`), raw(`/tmp/mascara-${f + 1}.png`)]);
        if (art.data.length === caps.data.length && art.data.length === mask.data.length) {
          const measured = captureCoverage({ art: art.data, caps: caps.data, mask: mask.data, channels: art.info.channels }, captureFiles, captureText);
          const found = captureCoverProblems(measured);
          c.problems.push(...found.problems);
          c.toConfirm.push(...found.toConfirm);
          coverage.push({ screen: f + 1, words: measured.length, covered: measured.filter((item) => item.ratio >= 0.3).map(({ file, text, relevant, ratio }) => ({ file, text, relevant, ratio })).slice(0, 30) });
        } else coverage.push({ screen: f + 1, error: "renders de tamanhos diferentes" });
      } catch (error) { coverage.push({ screen: f + 1, error: String(error?.message ?? error).slice(0, 160) }); }
    }
    const failed = coverRenders.find((item) => typeof item === "object" && item.frame === f);
    if (failed) coverage.push({ screen: f + 1, error: `render da máscara falhou: ${failed.error}` });
    if (meta.width !== W || meta.height !== H) c.problems.push(`dimensão ${meta.width}x${meta.height}`);
    screens.push({ screen: f + 1, ...c });
    for (const p of c.problems) problems.push(`tela ${f + 1}: ${p}`);
  }
  // PRÉVIA PARA OLHAR (07/12/2026, eficiência do designer): 720×900 em JPEG — cada imagem aberta fica no contexto de todos os
  // turnos seguintes; a arte inteira (1080×1350) só para conferir detalhe fino.
  await sharp("/out/arte-1.png").resize(720, 900).jpeg({ quality: 82 }).toFile("/out/previa.jpg").catch(() => undefined);
  writeFileSync("/out/checks.json", JSON.stringify({ screens, problems, probes: [...probes.values()], ...(coverage.length ? { captureText: coverage } : {}) }, null, 1));
  lap("post", t);
  timings.total = Date.now() - t0;
  // Tempos por fase no arquivo (medição), fora da linha que volta ao designer (cada caractere dela fica no contexto).
  writeFileSync("/out/_tempos.json", JSON.stringify(timings));
  const confirm = screens.flatMap((s) => s.toConfirm.map((item) => `tela ${s.screen}: ${item}`));
  const declared = screens.flatMap((s) => s.intentional.map((item) => `tela ${s.screen}: ${item}`));
  done({ ok: true, screens: screens.map(({ screen, minFont, texts, problems: p }) => ({ screen, minFont, texts, problems: p.length, ...measures(probes.get(screen - 1)) })), problems, ...(confirm.length ? { toConfirm: confirm } : {}), ...(declared.length ? { intentional: declared } : {}) });
}

// Executa sempre (node /kit/render-art.mjs ou importado pelo render.mjs do designer); nos testes (VORIX_ART_CHECKS_ONLY=1)
// só expõe checkScreen.
if (process.env.VORIX_ART_CHECKS_ONLY !== "1") {
  main().catch((error) => {
    const message = String(error?.stack ?? error).slice(0, 4000);
    done({ ok: false, kind: INFRA.test(message) ? "infra" : "code", error: message }, 2);
  });
}
