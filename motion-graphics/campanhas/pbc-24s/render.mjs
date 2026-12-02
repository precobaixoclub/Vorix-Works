// Render local do comercial (Remotion). Uso: node render.mjs <saida.mp4> [quadros "a-b" para prévia] [--still N arquivo.png]
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const serveUrl = await bundle({ entryPoint: join(here, "src", "index.ts"), publicDir: join(here, "public"), webpackOverride: (c) => c });
const composition = await selectComposition({ serveUrl, id: "PBC24", chromiumOptions: { gl: "angle" } });
if (args[0] === "--still") {
  for (let i = 1; i < args.length; i += 2) {
    await renderStill({ serveUrl, composition, output: resolve(args[i + 1]), frame: Number(args[i]), chromiumOptions: { gl: "angle" }, imageFormat: "jpeg", jpegQuality: 88 });
    console.log("still", args[i]);
  }
} else {
  const range = args[1] ? args[1].split("-").map(Number) : undefined;
  const t0 = Date.now();
  await renderMedia({ serveUrl, composition, codec: "h264", crf: 14, pixelFormat: "yuv420p", x264Preset: "slow", outputLocation: resolve(args[0]), concurrency: 8, chromiumOptions: { gl: "angle" }, muted: true, ...(range ? { frameRange: range } : {}),
    onProgress: ({ progress }) => { if (Math.round(progress * 100) % 10 === 0) process.stdout.write(`\r${Math.round(progress * 100)}%`); } });
  console.log(`\nok ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
