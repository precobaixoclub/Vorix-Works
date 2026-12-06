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
    if (o.op === "fit45" && typeof o.offset !== "number") await sharp(at(o.in)).resize(W, H, { fit: "cover", position: "centre" }).png().toFile(at(o.out));
    // Recorte 4:5 na posição que o MÉTODO escolheu (0 = topo, 1 = base) — ele sabe onde está a chamada.
    if (o.op === "fit45" && typeof o.offset === "number") {
      const m = await sharp(at(o.in)).metadata();
      const k = Math.max(W / m.width, H / m.height), rw = Math.round(m.width * k), rh = Math.round(m.height * k);
      const buf = await sharp(at(o.in)).resize(rw, rh).toBuffer();
      await sharp(buf).extract({ left: Math.round((rw - W) / 2), top: Math.round(o.offset * (rh - H)), width: W, height: H }).png().toFile(at(o.out));
    }
    if (o.op === "logo") extra = await placeLogo(o);
    // Prova comparativa (06/12/2026): ativo oficial colado EXATO num retângulo declarado pelo método (frações do quadro 4:5).
    if (o.op === "paste") {
      const src = await sharp(at(o.src)).metadata();
      const c = o.crop ?? { x: 0, y: 0, w: 1, h: 1 };
      const region = { left: Math.round(c.x * src.width), top: Math.round(c.y * src.height), width: Math.max(8, Math.round(c.w * src.width)), height: Math.max(8, Math.round(c.h * src.height)) };
      region.width = Math.min(region.width, src.width - region.left); region.height = Math.min(region.height, src.height - region.top);
      const box = { left: Math.round(o.box.x * W), top: Math.round(o.box.y * H), width: Math.round(o.box.w * W), height: Math.round(o.box.h * H) };
      let piece = await sharp(at(o.src)).extract(region).resize(box.width, box.height, { fit: "cover", position: "top" }).png().toBuffer();
      const radius = Math.max(0, Math.round(o.radius ?? 0));
      if (radius) piece = await sharp(piece).composite([{ input: Buffer.from(`<svg width="${box.width}" height="${box.height}"><rect width="${box.width}" height="${box.height}" rx="${radius}" ry="${radius}"/></svg>`), blend: "dest-in" }]).png().toBuffer();
      await sharp(at(o.in)).composite([{ input: piece, left: box.left, top: box.top }]).png().toFile(at(o.out));
      extra = { box, crop: region, upscale: Math.round(Math.max(box.width / region.width, box.height / region.height) * 100) / 100 };
    }
    // Versão NEGATIVA (branca) do logo oficial, mesma forma e alfa — para fundo escuro, quando não há versão clara oficial.
    if (o.op === "negative") {
      const { width, height } = await sharp(at(o.in)).metadata();
      const alpha = await sharp(at(o.in)).ensureAlpha().extractChannel(3).raw().toBuffer();
      await sharp({ create: { width, height, channels: 3, background: "#ffffff" } }).joinChannel(alpha, { raw: { width, height, channels: 1 } }).png().toFile(at(o.out));
    }
    // Prancha de contato (inteira, sem cortar): materiais lado a lado, para o avaliador conferir fidelidade.
    if (o.op === "contact") {
      const cw = o.cell?.w ?? 480, ch = o.cell?.h ?? 360, n = o.ins.length, cols = Math.min(o.cols ?? 3, n), rows = Math.ceil(n / cols);
      await sharp({ create: { width: cols * (cw + 12) + 12, height: rows * (ch + 12) + 12, channels: 3, background: o.bg ?? "#d9d9d9" } })
        .composite(await Promise.all(o.ins.map(async (p, i) => ({ input: await sharp(at(p)).resize(cw, ch, { fit: "contain", background: o.bg ?? "#d9d9d9" }).toBuffer(), left: 12 + (i % cols) * (cw + 12), top: 12 + Math.floor(i / cols) * (ch + 12) }))))
        .jpeg({ quality: 85 }).toFile(at(o.out));
    }
    // Assinatura perceptual (dHash 64 bits) para detectar composições repetidas entre peças.
    if (o.op === "dhash") {
      const px = await sharp(at(o.in)).flatten({ background: "#ffffff" }).greyscale().resize(9, 8, { fit: "fill" }).raw().toBuffer();
      let bits = "";
      for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) bits += px[y * 9 + x] > px[y * 9 + x + 1] ? "1" : "0";
      extra = { dhash: BigInt(`0b${bits}`).toString(16).padStart(16, "0") };
    }
    if (o.op === "sheet") {
      const tw = 432, th = 540, n = o.ins.length, cols = Math.min(3, n), rows = Math.ceil(n / cols);
      await sharp({ create: { width: cols * (tw + 12) + 12, height: rows * (th + 12) + 12, channels: 3, background: "#ffffff" } })
        .composite(await Promise.all(o.ins.map(async (p, i) => ({ input: await sharp(at(p)).resize(tw, th, { fit: "cover" }).toBuffer(), left: 12 + (i % cols) * (tw + 12), top: 12 + Math.floor(i / cols) * (th + 12) }))))
        .jpeg({ quality: 82 }).toFile(at(o.out));
    }
    if (o.op === "jpeg" && o.size) await sharp(at(o.in)).rotate().flatten({ background: "#ffffff" }).resize(o.size.w, o.size.h, { fit: "cover" }).jpeg({ quality: o.quality ?? 92 }).toFile(at(o.out));
    const m = await sharp(at(o.out ?? o.in)).metadata();
    results.push({ file: o.out ?? o.in, width: m.width, height: m.height, ...extra });
  }
  console.log(JSON.stringify({ ok: true, results }));
} catch (error) {
  console.log(JSON.stringify({ ok: false, error: String(error?.message ?? error).slice(0, 400) }));
}
