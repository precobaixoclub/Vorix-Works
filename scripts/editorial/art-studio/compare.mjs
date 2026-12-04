/**
 * Comparação da prova (roda LOCAL, sobre a pasta baixada do servidor): para cada marca, imagem lado a lado
 * (motor atual × estúdio novo) e os dados que entram na página de avaliação.
 *   node compare.mjs <pasta-resultados> → <pasta>/lado-a-lado-<marca>.jpg + <pasta>/comparacao.json
 */
import { readFile, writeFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const base = process.argv[2];
const out = [];
for (const ws of (await readdir(base, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name)) {
  const dir = join(base, ws);
  const sel = existsSync(join(dir, "selecao-resumo.json")) ? JSON.parse(await readFile(join(dir, "selecao-resumo.json"), "utf8")) : {};
  const novo = existsSync(join(dir, "novo", "relatorio.json")) ? JSON.parse(await readFile(join(dir, "novo", "relatorio.json"), "utf8")) : undefined;
  const antigo = existsSync(join(dir, "antigo.json")) ? JSON.parse(await readFile(join(dir, "antigo.json"), "utf8")) : undefined;
  const oldDir = existsSync(join(dir, "antigo")) ? (await readdir(join(dir, "antigo")))[0] : undefined;
  const oldImg = oldDir && existsSync(join(dir, "antigo", oldDir, "tela-1.jpg")) ? join(dir, "antigo", oldDir, "tela-1.jpg") : undefined;
  const oldReport = oldDir && existsSync(join(dir, "antigo", oldDir, "relatorio.json")) ? JSON.parse(await readFile(join(dir, "antigo", oldDir, "relatorio.json"), "utf8")) : undefined;
  const newImg = novo?.final && existsSync(join(dir, "novo", novo.final)) ? join(dir, "novo", novo.final) : undefined;
  const W = 720, H = 900, pad = 24, label = 70;
  const tile = async (path, title) => {
    const img = path ? await sharp(path).resize(W, H, { fit: "contain", background: "#ffffff" }).toBuffer() : await sharp({ create: { width: W, height: H, channels: 3, background: "#eeeeee" } }).png().toBuffer();
    const head = Buffer.from(`<svg width="${W}" height="${label}"><rect width="${W}" height="${label}" fill="#111"/><text x="24" y="46" font-family="Arial" font-size="30" font-weight="700" fill="#fff">${title}</text></svg>`);
    return sharp({ create: { width: W, height: H + label, channels: 3, background: "#fff" } }).composite([{ input: head, top: 0, left: 0 }, { input: img, top: label, left: 0 }]).jpeg().toBuffer();
  };
  const name = (novo?.brand ?? sel.brand ?? ws).replace(/[^\w]+/g, "-").toLowerCase();
  const side = join(base, `lado-a-lado-${name}.jpg`);
  await sharp({ create: { width: W * 2 + pad * 3, height: H + label + pad * 2, channels: 3, background: "#ffffff" } })
    .composite([{ input: await tile(oldImg, oldImg ? "Motor atual" : "Motor atual — sem arte"), top: pad, left: pad }, { input: await tile(newImg, newImg ? `Estúdio novo — ${novo.verdict === "approve" ? "aprovada" : "REPROVADA pela revisão"}` : "Estúdio novo — sem arte"), top: pad, left: W + pad * 2 }])
    .jpeg({ quality: 88 }).toFile(side);
  out.push({ workspaceId: ws, brand: novo?.brand ?? sel.brand, idea: novo?.idea ?? sel.idea, side, oldImg, newImg, novo, antigo, oldReport });
}
await writeFile(join(base, "comparacao.json"), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out.map((o) => ({ brand: o.brand, old: Boolean(o.oldImg), new: Boolean(o.newImg), verdict: o.novo?.verdict }))));
