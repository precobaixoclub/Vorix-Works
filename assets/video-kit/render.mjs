// Executado DENTRO do contêiner isolado (sem rede, raiz só leitura, /kit só leitura, saída só em /out).
// Código confiável da Vorix: empacota /kit/src (composição escrita pela IA) com o Remotion da imagem e renderiza.
//   node /kit/render.mjs preview <quadros,separados> → /out/q-*.jpg + /out/sheet.jpg (prancha que a IA vê na crítica)
//   node /kit/render.mjs final                        → /out/video.mp4 (mudo) + /out/luma.json (brilho por quadro)
// Sempre termina com UMA linha JSON: { ok, ... } ou { ok:false, kind:"code"|"infra", error }.
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { bundle } from "/app/motion-graphics/node_modules/@remotion/bundler/dist/index.js";
import { openBrowser, renderMedia, renderStill, selectComposition } from "/app/motion-graphics/node_modules/@remotion/renderer/dist/index.js";

const [mode = "final", frames = ""] = process.argv.slice(2);
const FFMPEG = "/opt/vorix/ffmpeg/ffmpeg";
// Falha do PRÓPRIO executor (módulo da imagem, disco, memória, navegador) é infraestrutura — não gasta correção da IA.
const INFRA = /ENOSPC|ENOMEM|EACCES|EROFS|navegador do Remotion|Failed to launch|Target closed|SIGKILL|out of memory|imported from \/kit\/render\.mjs|Cannot find module .\/app\//i;
const done = (result, code = 0) => { console.log(JSON.stringify(result)); process.exit(code); };

try {
  const t0 = Date.now();
  const serveUrl = await bundle({
    entryPoint: "/kit/src/index.tsx", outDir: "/tmp/bundle", publicDir: "/kit/public", enableCaching: false,
    webpackOverride: (c) => ({ ...c, resolve: { ...c.resolve, modules: ["/app/motion-graphics/node_modules", "node_modules"] }, resolveLoader: { ...c.resolveLoader, modules: ["/app/motion-graphics/node_modules", "node_modules"] } }),
  });
  const bundleMs = Date.now() - t0;
  const chromiumOptions = { gl: "swangle" };
  // Navegador da imagem (a raiz é só leitura: o Remotion não pode baixar nem criar pastas). Sem versão fixa no código.
  const CHROME_ROOT = "/app/motion-graphics/node_modules/.remotion/chrome-headless-shell";
  const browserExecutable = existsSync(CHROME_ROOT) ? readdirSync(CHROME_ROOT).map((v) => `${CHROME_ROOT}/${v}/linux64/chrome-headless-shell-linux64/chrome-headless-shell`).find((p) => existsSync(p)) : undefined;
  if (!browserExecutable) done({ ok: false, kind: "infra", error: "navegador do Remotion não encontrado na imagem" }, 3);
  // Layout MEDIDO no DOM renderizado (registrado pela raiz do kit): caixas de texto, fonte, opacidade, fração visível, imagens.
  const layout = [];
  const onBrowserLog = (log) => { const t = String(log?.text ?? ""); if (t.startsWith("VORIX_LAYOUT ") && layout.length < 900) { try { layout.push(JSON.parse(t.slice(13))); } catch { /* amostra ilegível: ignora */ } } };
  const t1 = Date.now();
  // Paralelismo do render (abas do mesmo navegador), limitado pelas CPUs do contêiner. Padrão 3 (contêiner com 4 CPUs).
  const parallel = Math.max(1, Math.min(4, Number(process.env.RENDER_CONCURRENCY) || 3));
  if (mode === "preview") {
    // PRÉVIA ANIMADA DE BAIXO CUSTO: quadros escolhidos ao longo do tempo (início/meio/fim de cada plano + cada
    // transição), em 0,4×, com o tempo carimbado e o texto medido em TODO quadro da prévia (probeEvery).
    // UM navegador para a prévia inteira (antes: um navegador aberto e fechado por quadro, até 40 vezes) e quadros em
    // lotes paralelos; a ordem da prancha segue a lista pedida.
    const browser = await openBrowser("chrome", { browserExecutable, chromiumOptions });
    let composition, files;
    try {
      composition = await selectComposition({ serveUrl, id: "Video", chromiumOptions, browserExecutable, puppeteerInstance: browser, inputProps: { probeEvery: true } });
      const list = frames.split(",").map(Number).filter((n) => Number.isFinite(n)).slice(0, 40);
      files = list.map((f) => { const frame = Math.min(composition.durationInFrames - 1, Math.max(0, f)); return { output: `/out/q-${String(frame).padStart(4, "0")}.jpg`, frame }; });
      for (let i = 0; i < files.length; i += parallel) {
        await Promise.all(files.slice(i, i + parallel).map(({ output, frame }) => renderStill({ serveUrl, composition, frame, output, imageFormat: "jpeg", jpegQuality: 82, scale: 0.4, chromiumOptions, browserExecutable, puppeteerInstance: browser, inputProps: { probeEvery: true }, onBrowserLog })));
      }
    } finally { await browser.close({ silent: true }).catch(() => undefined); }
    // Prancha: quadros em ordem, sem corte (contain), até 6 por linha, com o segundo de cada quadro.
    const sharp = createRequire("/app/package.json")("sharp");
    const tw = 270, th = 480, cols = Math.min(6, files.length);
    const tag = (s) => Buffer.from(`<svg width="${tw}" height="30"><rect width="${tw}" height="30" fill="rgba(0,0,0,.72)"/><text x="8" y="22" font-family="DejaVu Sans, Arial" font-size="19" fill="#ffd84d">${s}</text></svg>`);
    await sharp({ create: { width: cols * (tw + 6), height: Math.ceil(files.length / 6) * (th + 6), channels: 3, background: "#ffffff" } })
      .composite(await Promise.all(files.map(async ({ output, frame }, i) => ({ input: await sharp(output).resize({ width: tw, height: th, fit: "contain", background: "#000000" }).composite([{ input: tag(`${(frame / composition.fps).toFixed(2)} s`), top: 0, left: 0 }]).toBuffer(), left: (i % 6) * (tw + 6), top: Math.floor(i / 6) * (th + 6) }))))
      .jpeg({ quality: 82 }).toFile("/out/sheet.jpg");
    const byT = new Map(layout.map((s) => [s.t, s]));
    writeFileSync("/out/layout.json", JSON.stringify([...byT.values()].sort((a, b) => a.t - b.t)));
    done({ ok: true, mode, durationInFrames: composition.durationInFrames, frames: files.length, layoutSamples: byT.size, bundleMs, renderMs: Date.now() - t1, parallel });
  }
  // Final medido 10×/s (antes 2×/s: defeitos curtos e entradas/saídas passavam entre as amostras).
  const inputProps = { probeStep: 3 };
  const composition = await selectComposition({ serveUrl, id: "Video", chromiumOptions, browserExecutable, inputProps });
  await renderMedia({ serveUrl, composition, codec: "h264", outputLocation: "/out/video.mp4", concurrency: parallel, chromiumOptions, browserExecutable, crf: 18, muted: true, onBrowserLog, inputProps });
  const byT = new Map(layout.map((s) => [s.t, s]));
  writeFileSync("/out/layout.json", JSON.stringify([...byT.values()].sort((a, b) => a.t - b.t)));
  const renderMs = Date.now() - t1;
  // Por quadro, miniatura 16×16 cinza: brilho médio (quedas nas transições) e mudança em relação ao anterior (trecho parado).
  const probe = spawnSync(FFMPEG, ["-hide_banner", "-nostdin", "-i", "/out/video.mp4", "-vf", "scale=16:16:flags=area,format=gray", "-f", "rawvideo", "-"], { maxBuffer: 256 * 1024 * 1024 });
  const raw = probe.status === 0 ? probe.stdout : Buffer.alloc(0);
  const N = 256, luma = [], motion = [], change1s = [];
  const lag = composition.fps;
  for (let f = 0; (f + 1) * N <= raw.length; f += 1) {
    let sum = 0, diff = 0, far = 0;
    for (let k = 0; k < N; k += 1) { const v = raw[f * N + k]; sum += v; if (f > 0) diff += Math.abs(v - raw[(f - 1) * N + k]); if (f >= lag) far += Math.abs(v - raw[(f - lag) * N + k]); }
    luma.push(+(sum / N).toFixed(2)); motion.push(f > 0 ? +(diff / N).toFixed(3) : 99); change1s.push(f >= lag ? +(far / N).toFixed(2) : 0);
  }
  // change1s: mudança contra 1 s antes (novidade de conteúdo × movimento contínuo) — progressão narrativa.
  writeFileSync("/out/luma.json", JSON.stringify({ fps: composition.fps, values: luma, motion, change1s }));
  done({ ok: true, mode, durationInFrames: composition.durationInFrames, fps: composition.fps, lumaFrames: luma.length, layoutSamples: byT.size, bundleMs, renderMs });
} catch (error) {
  const message = String(error?.stack ?? error).slice(0, 6000);
  done({ ok: false, kind: INFRA.test(message) ? "infra" : "code", error: message }, 2);
}
