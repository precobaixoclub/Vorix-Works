// Executado DENTRO do contêiner isolado (imagem do worker, que tem o sharp): operações de imagem do estúdio de arte.
//   node /t/imgtool.mjs /w/ops.json   (caminhos relativos a /w)
// ops: [{ op: "jpeg", in, out, quality? } | { op: "meta", in } | { op: "thumb", in, out, max? }] → uma linha JSON { ok, results }.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const sharp = createRequire("/app/package.json")("sharp");
const at = (p) => `/w/${p}`;
try {
  const ops = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const results = [];
  for (const o of ops) {
    if (o.op === "jpeg") await sharp(at(o.in)).rotate().flatten({ background: "#ffffff" }).jpeg({ quality: o.quality ?? 92 }).toFile(at(o.out));
    if (o.op === "thumb") await sharp(at(o.in)).flatten({ background: "#808080" }).resize({ width: o.max ?? 768, height: o.max ?? 768, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toFile(at(o.out));
    const m = await sharp(at(o.out ?? o.in)).metadata();
    results.push({ file: o.out ?? o.in, width: m.width, height: m.height });
  }
  console.log(JSON.stringify({ ok: true, results }));
} catch (error) {
  console.log(JSON.stringify({ ok: false, error: String(error?.message ?? error).slice(0, 400) }));
}
