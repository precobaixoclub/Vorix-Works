// Executado DENTRO do contêiner isolado (sem rede, raiz só leitura, /kit só leitura, saída só em /out).
// Empacota /kit/src com o Remotion da imagem e renderiza quadros de prévia ou o MP4.
// Uso: node /kit/render.mjs preview <quadros separados por vírgula> | node /kit/render.mjs final
import { bundle } from "/app/motion-graphics/node_modules/@remotion/bundler/dist/index.js";
import { renderMedia, renderStill, selectComposition } from "/app/motion-graphics/node_modules/@remotion/renderer/dist/index.js";

const [mode = "final", frames = ""] = process.argv.slice(2);
const t0 = Date.now();
const serveUrl = await bundle({
  entryPoint: "/kit/src/index.tsx", outDir: "/tmp/bundle", publicDir: "/kit/public", enableCaching: false,
  webpackOverride: (c) => ({ ...c, resolve: { ...c.resolve, modules: ["/app/motion-graphics/node_modules", "node_modules"] }, resolveLoader: { ...c.resolveLoader, modules: ["/app/motion-graphics/node_modules", "node_modules"] } }),
});
const bundleMs = Date.now() - t0;
const chromiumOptions = { gl: "swangle" };
// Navegador da imagem (caminho explícito: a raiz é só leitura e o Remotion não pode criar pastas).
const browserExecutable = "/app/motion-graphics/node_modules/.remotion/chrome-headless-shell/158.0.8127.2-remotion-v3/linux64/chrome-headless-shell-linux64/chrome-headless-shell";
const composition = await selectComposition({ serveUrl, id: "Video", chromiumOptions, browserExecutable });
const t1 = Date.now();
if (mode === "preview") {
  const list = frames.split(",").map(Number).filter((n) => Number.isFinite(n));
  for (const f of list) await renderStill({ serveUrl, composition, frame: Math.min(composition.durationInFrames - 1, Math.max(0, f)), output: `/out/q-${String(f).padStart(4, "0")}.jpg`, imageFormat: "jpeg", jpegQuality: 82, scale: 0.4, chromiumOptions, browserExecutable });
} else {
  await renderMedia({ serveUrl, composition, codec: "h264", outputLocation: "/out/video.mp4", concurrency: 1, chromiumOptions, browserExecutable, crf: 18 });
}
console.log(JSON.stringify({ ok: true, mode, durationInFrames: composition.durationInFrames, bundleMs, renderMs: Date.now() - t1 }));
