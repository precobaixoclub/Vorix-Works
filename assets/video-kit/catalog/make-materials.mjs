// Gera os materiais GENÉRICOS do catálogo visual (nenhuma marca real): foto de produto com estampa, segunda variação,
// estampa recortada (PNG transparente), interface e logo. Uso: node make-materials.mjs <pasta de saída>
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const sharp = require(process.env.SHARP_PATH || "sharp");
const out = process.argv[2] ?? "public";
mkdirSync(out, { recursive: true });

const print = (stroke) => `<g fill="none" stroke="${stroke}" stroke-width="9" stroke-linecap="round"><path d="M560 760 c-60-70 -170-20 -110 70 l110 110 110-110 c60-90 -50-140 -110-70z"/><path d="M700 700 c40 120 -20 260 10 300 M700 820 h120 M760 760 c30 -40 90 -20 60 30"/></g>`;
const shirt = (fabric, stroke, bg) => `<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="1920"><rect width="1440" height="1920" fill="${bg}"/>
  <ellipse cx="720" cy="330" rx="150" ry="180" fill="#c9a183"/><path d="M380 520 l220-90 h240 l220 90 l120 330 -150 60 -40-120 v930 h-560 v-930 l-40 120 -150-60z" fill="${fabric}"/>
  <g transform="translate(-40 40)">${print(stroke)}</g></svg>`;
await sharp(Buffer.from(shirt("#1f2b4d", "#ffffff", "#e9e4dc"))).png().toFile(join(out, "foto.png"));
await sharp(Buffer.from(shirt("#7c1f2b", "#f3d36b", "#e2e6ea"))).png().toFile(join(out, "foto2.png"));
await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="420" height="380" viewBox="410 640 420 380">${print("#ffffff")}</svg>`)).png().toFile(join(out, "estampa.png"));
const cards = Array.from({ length: 6 }, (_, i) => `<rect x="80" y="${360 + i * 260}" width="920" height="220" rx="24" fill="#fff" stroke="#e3e3ea" stroke-width="3"/><rect x="120" y="${400 + i * 260}" width="${300 + (i % 3) * 120}" height="34" rx="8" fill="#20232b"/><rect x="120" y="${460 + i * 260}" width="560" height="24" rx="8" fill="#b7bcc8"/><rect x="760" y="${420 + i * 260}" width="200" height="70" rx="35" fill="${i === 2 ? "#5b5bf0" : "#eceff6"}"/>`).join("");
await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="2000"><rect width="1080" height="2000" fill="#f5f6fa"/><rect width="1080" height="260" fill="#20232b"/><rect x="80" y="110" width="360" height="44" rx="10" fill="#fff"/>${cards}</svg>`)).png().toFile(join(out, "interface.png"));
await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="220"><text x="300" y="150" text-anchor="middle" font-family="Arial" font-weight="900" font-size="130" fill="#111">MARCA</text></svg>`)).png().toFile(join(out, "logo.png"));
const materials = [
  { file: "foto.png", kind: "photo", width: 1440, height: 1920, label: "foto de produto (exemplo)", print: { x: 0.26, y: 0.355, w: 0.3, h: 0.2 } },
  { file: "foto2.png", kind: "photo", width: 1440, height: 1920, label: "variação (exemplo)", print: { x: 0.26, y: 0.355, w: 0.3, h: 0.2 } },
  { file: "estampa.png", kind: "print_cutout", width: 420, height: 380, label: "estampa recortada (exemplo)" },
  { file: "interface.png", kind: "image", width: 1080, height: 2000, label: "interface (exemplo)" },
  { file: "logo.png", kind: "logo", width: 600, height: 220, label: "logo (exemplo)" },
];
writeFileSync(join(out, "materials.json"), JSON.stringify(materials, null, 1));
console.log(JSON.stringify({ ok: true, files: materials.length }));
