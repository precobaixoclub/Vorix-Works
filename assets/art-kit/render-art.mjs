// Executado DENTRO do contêiner isolado (imagem do worker: Remotion + Chromium). Renderiza a arte estática e MEDE.
//   node /kit/render-art.mjs            → /out/art.png (1080×1350), /out/art-preview.jpg (540×675), /out/checks.json
// Validações determinísticas (código da Vorix, não opinião): dimensões, texto cortado/fora da margem, corpo mínimo,
// textos sobrepostos, texto sobre área protegida, logo presente e legível, textos obrigatórios presentes, imagem ampliada.
// Sempre termina com UMA linha JSON: { ok, checks, problems } ou { ok:false, kind, error }.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { bundle } from "/app/motion-graphics/node_modules/@remotion/bundler/dist/index.js";
import { renderStill, selectComposition } from "/app/motion-graphics/node_modules/@remotion/renderer/dist/index.js";

const W = 1080, H = 1350;
const MARGIN = 40;            // nenhum texto a menos de 40 px da borda
const MIN_FONT = 26;          // corpo mínimo no feed (1080 px de largura, lido no celular)
const done = (r, code = 0) => { console.log(JSON.stringify(r)); process.exit(code); };
const INFRA = /ENOSPC|ENOMEM|Failed to launch|Target closed|SIGKILL|out of memory/i;
const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9%$,.]+/g, " ").trim();
const inter = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

try {
  const brief = JSON.parse(readFileSync("/kit/src/brief.json", "utf8"));
  const serveUrl = await bundle({ entryPoint: "/kit/src/index.tsx", outDir: "/tmp/bundle", publicDir: "/kit/public", enableCaching: false,
    webpackOverride: (c) => ({ ...c, resolve: { ...c.resolve, modules: ["/app/motion-graphics/node_modules", "node_modules"] }, resolveLoader: { ...c.resolveLoader, modules: ["/app/motion-graphics/node_modules", "node_modules"] } }) });
  const CHROME_ROOT = "/app/motion-graphics/node_modules/.remotion/chrome-headless-shell";
  const browserExecutable = existsSync(CHROME_ROOT) ? readdirSync(CHROME_ROOT).map((v) => `${CHROME_ROOT}/${v}/linux64/chrome-headless-shell-linux64/chrome-headless-shell`).find((p) => existsSync(p)) : undefined;
  const chromiumOptions = { gl: "swangle" };
  let probe;
  const onBrowserLog = (log) => { const t = String(log?.text ?? ""); if (t.startsWith("VORIX_ART ")) { try { probe = JSON.parse(t.slice(10)); } catch { /* ilegível */ } } };
  const composition = await selectComposition({ serveUrl, id: "Art", chromiumOptions, browserExecutable });
  await renderStill({ serveUrl, composition, frame: 0, output: "/out/art.png", imageFormat: "png", scale: 1, chromiumOptions, browserExecutable, onBrowserLog });
  const sharp = createRequire("/app/package.json")("sharp");
  const meta = await sharp("/out/art.png").metadata();
  await sharp("/out/art.png").resize(540, 675).jpeg({ quality: 85 }).toFile("/out/art-preview.jpg");

  const problems = [];
  if (meta.width !== W || meta.height !== H) problems.push(`dimensão ${meta.width}x${meta.height} (esperado ${W}x${H})`);
  if (!probe) problems.push("medição do layout indisponível");
  const texts = probe?.texts ?? [], images = probe?.images ?? [], prot = probe?.protectedAreas ?? [];
  for (const t of texts) {
    const b = t.box;
    if (t.clipped) problems.push(`texto cortado pela caixa: "${t.text.slice(0, 50)}"`);
    if (b.x < MARGIN || b.y < MARGIN || b.x + b.w > W - MARGIN || b.y + b.h > H - MARGIN) problems.push(`texto a menos de ${MARGIN}px da borda ou fora do quadro: "${t.text.slice(0, 50)}" (${b.x},${b.y} ${b.w}x${b.h})`);
    if (t.fontSize < MIN_FONT) problems.push(`texto pequeno demais para celular (${t.fontSize}px < ${MIN_FONT}px): "${t.text.slice(0, 50)}"`);
  }
  for (let i = 0; i < texts.length; i += 1) for (let j = i + 1; j < texts.length; j += 1) {
    const a = texts[i].box, b = texts[j].box, overlap = inter(a, b);
    if (overlap > 0.12 * Math.min(a.w * a.h, b.w * b.h)) problems.push(`textos sobrepostos: "${texts[i].text.slice(0, 30)}" × "${texts[j].text.slice(0, 30)}"`);
  }
  for (const p of prot.filter((p) => p.kind !== "logo")) for (const t of texts) {
    if (inter(p.box, t.box) > 0.15 * t.box.w * t.box.h) problems.push(`texto sobre área protegida (${p.kind}): "${t.text.slice(0, 40)}"`);
  }
  // Textos OBRIGATÓRIOS da pauta (exatos, sem inventar): título e chamada precisam aparecer.
  const all = norm(texts.map((t) => t.text).join(" "));
  for (const [k, v] of Object.entries(brief.mustInclude ?? {})) if (v && !all.includes(norm(v))) problems.push(`texto obrigatório ausente ou alterado (${k}): "${String(v).slice(0, 60)}"`);
  // Logo oficial: presente, inteiro no quadro, com largura legível.
  if (brief.logo) {
    const logo = images.find((i) => i.src === brief.logo.split("/").pop());
    if (!logo) problems.push("logo oficial ausente");
    else {
      if (logo.box.w < 110 && logo.box.h < 60) problems.push(`logo pequeno demais (${logo.box.w}x${logo.box.h}px)`);
      if (logo.box.x < 0 || logo.box.y < 0 || logo.box.x + logo.box.w > W || logo.box.y + logo.box.h > H) problems.push("logo cortado pela borda");
    }
  }
  for (const i of images) if (i.upscale > 1.6 && i.box.w * i.box.h > 0.08 * W * H) problems.push(`imagem ampliada ${i.upscale}x além do arquivo original (perde nitidez): ${i.src}`);
  const checks = { width: meta.width, height: meta.height, texts: texts.length, images: images.length, protectedAreas: prot.length, minFont: texts.length ? Math.min(...texts.map((t) => t.fontSize)) : null };
  writeFileSync("/out/checks.json", JSON.stringify({ checks, problems, probe }, null, 1));
  done({ ok: true, checks, problems });
} catch (error) {
  const message = String(error?.stack ?? error).slice(0, 4000);
  done({ ok: false, kind: INFRA.test(message) ? "infra" : "code", error: message }, 2);
}
