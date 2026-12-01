// Executado DENTRO do contêiner isolado (sem rede, raiz só leitura, /kit só leitura, saída só em /out).
// Código confiável da Vorix: empacota /kit/src (composição escrita pela IA) com o Remotion da imagem e renderiza.
//   node /kit/render.mjs preview <quadros,separados> → /out/q-*.jpg + /out/sheet.jpg (prancha que a IA vê na crítica)
//   node /kit/render.mjs final                        → /out/video.mp4 (mudo) + /out/luma.json (brilho por quadro)
// Sempre termina com UMA linha JSON: { ok, ... } ou { ok:false, kind:"code"|"infra", error }.
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { bundle } from "/app/motion-graphics/node_modules/@remotion/bundler/dist/index.js";
import { renderMedia, renderStill, selectComposition } from "/app/motion-graphics/node_modules/@remotion/renderer/dist/index.js";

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
  const composition = await selectComposition({ serveUrl, id: "Video", chromiumOptions, browserExecutable });
  const t1 = Date.now();
  if (mode === "preview") {
    const list = frames.split(",").map(Number).filter((n) => Number.isFinite(n)).slice(0, 16);
    const files = [];
    for (const f of list) {
      const output = `/out/q-${String(f).padStart(4, "0")}.jpg`;
      await renderStill({ serveUrl, composition, frame: Math.min(composition.durationInFrames - 1, Math.max(0, f)), output, imageFormat: "jpeg", jpegQuality: 82, scale: 0.4, chromiumOptions, browserExecutable });
      files.push(output);
    }
    // Prancha: quadros em ordem, sem corte (contain), até 6 por linha.
    const sharp = createRequire("/app/package.json")("sharp");
    const tw = 270, th = 480, cols = Math.min(6, files.length);
    await sharp({ create: { width: cols * (tw + 6), height: Math.ceil(files.length / 6) * (th + 6), channels: 3, background: "#ffffff" } })
      .composite(await Promise.all(files.map(async (f, i) => ({ input: await sharp(f).resize({ width: tw, height: th, fit: "contain", background: "#000000" }).toBuffer(), left: (i % 6) * (tw + 6), top: Math.floor(i / 6) * (th + 6) }))))
      .jpeg({ quality: 82 }).toFile("/out/sheet.jpg");
    done({ ok: true, mode, durationInFrames: composition.durationInFrames, frames: files.length, bundleMs, renderMs: Date.now() - t1 });
  }
  // Layout MEDIDO no DOM renderizado (registrado pela raiz do kit a cada 0,5 s): caixas de texto, fonte, opacidade.
  const layout = [];
  const onBrowserLog = (log) => { const t = String(log?.text ?? ""); if (t.startsWith("VORIX_LAYOUT ") && layout.length < 400) { try { layout.push(JSON.parse(t.slice(13))); } catch { /* amostra ilegível: ignora */ } } };
  await renderMedia({ serveUrl, composition, codec: "h264", outputLocation: "/out/video.mp4", concurrency: 1, chromiumOptions, browserExecutable, crf: 18, muted: true, onBrowserLog });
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
