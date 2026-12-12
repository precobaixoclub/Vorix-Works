// INVENTÁRIO VISUAL NAVEGÁVEL (estúdio oficial, 12/12/2026) — roda num contêiner isolado (sem rede) com o sharp da imagem.
//   node /kit/inventario.mjs /job/itens.json /job/acervo /out
// itens.json = [{ id, file, label, group }] (file relativo ao acervo). Gera páginas de miniaturas POR GRUPO
// (inventario-<grupo>-N.jpg, 24 por página, com id + legenda + resolução REAL) e inventario.json com as dimensões medidas. O agente olha as páginas e abre o original
// (resolução real) só do que escolher — nada é carregado em todas as chamadas.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const done = (r, code = 0) => { console.log(JSON.stringify(r)); process.exit(code); };
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Páginas: grupos em ordem, até `per` miniaturas por página (puro, testado). */
export function paginate(items, per = 24) {
  const pages = [];
  for (let i = 0; i < items.length; i += per) pages.push(items.slice(i, i + per));
  return pages;
}

async function main() {
  const [listFile, base, out] = process.argv.slice(2);
  const sharp = createRequire("/app/package.json")("sharp");
  const items = JSON.parse(readFileSync(listFile, "utf8"));
  const measured = [], sizes = new Map();
  for (const it of items) {
    if (!sizes.has(it.file)) { try { const m = await sharp(join(base, it.file)).metadata(); sizes.set(it.file, { width: m.width, height: m.height }); } catch (e) { sizes.set(it.file, { error: String(e?.message ?? e).slice(0, 120) }); } }
    measured.push({ ...it, ...sizes.get(it.file) });
  }
  const ok = measured.filter((m) => !m.error);
  const tw = 240, th = 300, cap = 62, cols = 6;
  const groups = [...new Set(ok.map((m) => m.group ?? "acervo"))];
  const pages = groups.flatMap((g) => paginate(ok.filter((m) => (m.group ?? "acervo") === g)).map((page, n) => ({ name: `inventario-${g}-${n + 1}.jpg`, page })));
  const files = [];
  for (const { name, page } of pages) {
    const rows = Math.ceil(page.length / cols);
    const tiles = await Promise.all(page.map(async (it, i) => {
      const img = await sharp(join(base, it.file)).rotate().resize({ width: tw, height: th, fit: "contain", background: "#e9e9e9" }).toBuffer();
      const label = `<svg width="${tw}" height="${cap}"><rect width="${tw}" height="${cap}" fill="#111"/><text x="6" y="22" font-family="DejaVu Sans, Arial" font-size="19" font-weight="bold" fill="#ffd84d">${esc(it.id)}</text><text x="${tw - 6}" y="22" text-anchor="end" font-family="DejaVu Sans, Arial" font-size="15" fill="#bbb">${it.width}×${it.height}</text><text x="6" y="48" font-family="DejaVu Sans, Arial" font-size="15" fill="#fff">${esc(String(it.label).slice(0, 30))}</text></svg>`;
      return [{ input: img, left: (i % cols) * (tw + 6), top: Math.floor(i / cols) * (th + cap + 6) }, { input: Buffer.from(label), left: (i % cols) * (tw + 6), top: Math.floor(i / cols) * (th + cap + 6) + th }];
    }));
    await sharp({ create: { width: cols * (tw + 6), height: rows * (th + cap + 6), channels: 3, background: "#ffffff" } }).composite(tiles.flat()).jpeg({ quality: 80 }).toFile(join(out, name));
    files.push(name);
  }
  writeFileSync(join(out, "inventario.json"), JSON.stringify(measured.filter((m) => m.group !== "resumo"), null, 1));
  done({ ok: true, items: ok.length, failed: measured.length - ok.length, pages: files });
}

if (process.argv[1] && process.argv[1].endsWith("inventario.mjs")) main().catch((e) => done({ ok: false, error: String(e?.stack ?? e).slice(0, 800) }, 1));
