// Executado DENTRO do contêiner isolado (imagem do worker, que tem o sharp): operações de imagem do estúdio de arte.
//   node /t/imgtool.mjs /w/ops.json   (caminhos relativos a /w)
// ops: jpeg | meta | thumb | fit45 (enquadra no feed 1080×1350, recorte central) | logo (aplica o logo OFICIAL exato num
// canto, com placa de contraste quando o fundo pede) | sheet (prancha da série) → uma linha JSON { ok, results }.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const sharp = createRequire("/app/package.json")("sharp");
const at = (p) => `/w/${p}`;
const W = 1080, H = 1350;

async function placeLogo(o) {
  const base = sharp(at(o.in));
  const logos = o.logos; // [{ file, backgrounds: ["LIGHT"|"DARK"] }]
  const width = o.width ?? 220, margin = o.margin ?? 56;
  const corner = o.corner ?? "top_left";
  // Luminância do canto onde o logo entra: escolhe a versão oficial feita para esse fundo.
  const region = { left: corner.endsWith("left") ? margin : W - margin - width, top: corner.startsWith("top") ? margin : H - margin - Math.round(width * 0.6), width, height: Math.round(width * 0.6) };
  const stats = await sharp(at(o.in)).extract(region).stats();
  const lum = (0.2126 * stats.channels[0].mean + 0.7152 * stats.channels[1].mean + 0.0722 * stats.channels[2].mean) / 255;
  const want = lum > 0.5 ? "LIGHT" : "DARK";
  const chosen = logos.find((l) => (l.backgrounds ?? []).includes(want)) ?? logos[0];
  const logo = await sharp(at(chosen.file)).trim({ threshold: 8 }).resize({ width, height: Math.round(width * 0.8), fit: "inside" }).png().toBuffer();
  const meta = await sharp(logo).metadata();
  const left = corner.endsWith("left") ? margin : W - margin - meta.width;
  const top = corner.startsWith("top") ? margin : H - margin - meta.height;
  await base.composite([{ input: logo, left, top }]).png().toFile(at(o.out));
  return { variant: chosen.file, lum: Math.round(lum * 100) / 100, box: { x: left, y: top, w: meta.width, h: meta.height } };
}

try {
  const ops = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const results = [];
  for (const o of ops) {
    let extra = {};
    if (o.op === "jpeg") await sharp(at(o.in)).rotate().flatten({ background: "#ffffff" }).jpeg({ quality: o.quality ?? 92 }).toFile(at(o.out));
    if (o.op === "thumb") await sharp(at(o.in)).flatten({ background: "#808080" }).resize({ width: o.max ?? 768, height: o.max ?? 768, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toFile(at(o.out));
    if (o.op === "fit45") await sharp(at(o.in)).resize(W, H, { fit: "cover", position: "centre" }).png().toFile(at(o.out));
    if (o.op === "logo") extra = await placeLogo(o);
    if (o.op === "sheet") {
      const tw = 432, th = 540, n = o.ins.length, cols = Math.min(3, n), rows = Math.ceil(n / cols);
      await sharp({ create: { width: cols * (tw + 12) + 12, height: rows * (th + 12) + 12, channels: 3, background: "#ffffff" } })
        .composite(await Promise.all(o.ins.map(async (p, i) => ({ input: await sharp(at(p)).resize(tw, th, { fit: "cover" }).toBuffer(), left: 12 + (i % cols) * (tw + 12), top: 12 + Math.floor(i / cols) * (th + 12) }))))
        .jpeg({ quality: 82 }).toFile(at(o.out));
    }
    const m = await sharp(at(o.out ?? o.in)).metadata();
    results.push({ file: o.out ?? o.in, width: m.width, height: m.height, ...extra });
  }
  console.log(JSON.stringify({ ok: true, results }));
} catch (error) {
  console.log(JSON.stringify({ ok: false, error: String(error?.message ?? error).slice(0, 400) }));
}
