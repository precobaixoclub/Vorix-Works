// ESTÚDIO DE DESIGN DO MOTOR (07/12/2026) — as estratégias que produzem a arte INTEIRA, fora do compositor:
//   - designer programático: um designer (Claude ou GPT) escreve a peça em React/CSS/SVG (Remotion), renderiza, OLHA e
//     corrige, com os ativos reais da empresa (telas, fotos de produto, logo oficial) e, na produção híbrida, com as
//     imagens que encomendou ao gerador;
//   - peça completa por IA: o GPT Image produz o anúncio inteiro (imagem + tipografia) e os ativos oficiais entram depois,
//     exatos (logo pela luminância do canto, tela real colada no retângulo que o gerador declarou).
// Porta GENÉRICA da prova comparativa de 06/12/2026 (art-studio/comparativa*.mjs, notas 8,5 e 8,2): sem marca, fato ou
// texto fixo — tudo vem do contrato da peça, do Perfil da Marca, dos fatos verificados e do Diretor.
// O render final é SEMPRE do piloto, no contêiner isolado (sem rede, só leitura do kit), e a peça passa pelo mesmo Quality
// Gate (renderFinishedArt), pelas mesmas revisões, OCR, refação e aprovação das outras estratégias.
// JavaScript puro (host). As operações de imagem rodam no contêiner (art-studio/imgtool.mjs, com sharp).

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { copyFile, cp, lstat, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { extname, isAbsolute, join, resolve } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { fileURLToPath } from "node:url";
import { colorRequirementLine, commercialFidelityLines } from "./creative-contract.mjs";
import { withDesignerLean } from "./designer-lean.mjs";
import { relevantCaptureWords, captureTextBrief } from "./capture-text.mjs";
import { describeExtras, extraEntries, extraTexts } from "./declared-texts.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

/** Kit de arte (raiz Remotion que mede o DOM + render-art.mjs): no piloto em ./art-kit; no repositório em assets/art-kit. */
export function artKitSource(env = process.env) {
  if (env.VORIX_ART_KIT) return env.VORIX_ART_KIT;
  return existsSync(here("art-kit/render-art.mjs")) ? here("art-kit/") : here("../../assets/art-kit/");
}
export const IMGTOOL = here("art-studio/imgtool.mjs");
export const DESIGNER_RENDER = here("art-studio/designer-render.mjs");
export const DESIGNER_GUARD = here("art-studio/designer-guard.mjs");
const FONT_DIRS = [here("video-kit/public/fonts"), "/opt/vorix-editorial/video-kit/public/fonts", "/opt/zuno/src/infrastructure/rendering/assets"];
const STATIC_FONTS = ["barlow-condensed-bold.ttf", "dm-serif-display-regular.ttf"];

/**
 * Arquivos que o designer pode devolver: o código dele (só em src/art/) e as imagens que ele preparou (public/, nome novo).
 * A raiz de medição (src/index.tsx, render-art.mjs), o briefing (brief.*), o texto aprovado (texto.json), os ativos
 * oficiais (logo-*, M*, P*, R*, G*) e os arquivos do motor (_*) NUNCA vêm do retorno (07/12/2026, segurança do designer).
 */
export const RETURN_FILES = /^(src\/art\/[\w./-]+\.(tsx|ts|json|css|svg)|public\/[\w.-]+\.(png|jpe?g|webp|svg))$/i;
export const OFFICIAL_PUBLIC = /^public\/(logo-[\w-]+|[MPRG]\d+|_[\w.-]*)\.\w+$/i;
const SAFE_NAME = /^[\w.-]+$/;
export const RETURN_LIMITS = { fileBytes: 12 * 1024 * 1024, totalBytes: 60 * 1024 * 1024, files: 120 };
// Credenciais conhecidas por forma (Anthropic, OpenAI, AWS, chave privada, JWT, tokens OAuth, GitHub, Slack).
const SECRET_PATTERNS = [/sk-ant-[\w-]{10,}/, /\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\bAKIA[0-9A-Z]{16}\b/, /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{8,}/, /"(?:access|refresh|id)_token"\s*:/, /\bghp_[A-Za-z0-9]{30,}/, /\bxox[abp]-[\w-]{10,}/];
// O código do designer roda na MESMA página que mede a arte: nada de mexer no ambiente (console, DOM, protótipos), rede,
// processo ou importação dinâmica. Importa só React, Remotion e arquivos do próprio src/art/.
const CODE_FORBIDDEN = [["console.", /\bconsole\s*\./], ["globalThis", /\bglobalThis\b/], ["window.", /\bwindow\s*\./], ["document.", /\bdocument\s*\./], ["prototype", /\.prototype\b|__proto__/],
  ["defineProperty", /\bdefineProperty\b/], ["eval", /\beval\s*\(|\bnew\s+Function\b/], ["rede", /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/], ["require", /\brequire\s*\(/],
  ["import dinâmico", /\bimport\s*\(/], ["process", /\bprocess\s*\./], ["armazenamento", /\b(?:localStorage|sessionStorage|indexedDB)\b/], ["Reflect/Proxy", /\bReflect\s*\.|\bnew\s+Proxy\b/]];
const ALLOWED_IMPORT = /^(react|react\/jsx-runtime|remotion|@remotion\/[\w-]+|\.\/[\w./-]+|\.\.\/[\w.-]+(?:\/[\w.-]+)*)$/;
const SVG_FORBIDDEN = /<script|<foreignObject|\son[a-z]+\s*=|javascript:|(?:xlink:)?href\s*=\s*["'](?!#|data:image\/)|@import|url\(\s*["']?(?:https?:|\/\/)/i;
const CSS_FORBIDDEN = /@import|url\(\s*["']?(?:https?:|\/\/)|expression\s*\(|behavior\s*:/i;
/** Motivo de um nome RESERVADO em public/ — a mesma frase vai ao designer no render dele, na adoção e na correção. */
export const reservedNameReason = (name) => (/^logo/i.test(name)
  ? `"${name}": derivado do logo feito pelo designer não é aceito — o logo entra SEMPRE por um arquivo do motor (logo-N.png, logo-negativo.png ou a versão "-sem-margem" que o motor já preparou), sem recorte nem edição sua; tamanho e respiro por CSS`
  : `"${name}": nome reservado do motor (logo*, M1…, P1…, R1…, G1…, _*) — dê outro nome à imagem que você preparou (ex.: recorte-P1.png)`);

/** Nome da derivação SEM MARGEM de um logo, produzida pelo próprio motor (trim do arquivo oficial): logo-1.png → logo-1-sem-margem.png. */
export const sansMarginName = (file) => file.replace(/(\.[a-z]+)$/i, "-sem-margem.png");

/** Toda referência staticFile("…") do código em <dir>/src/art: { name, file (src/art/…), line }. */
export async function staticReferences(dir) {
  const refs = [];
  const walk = async (path, rel) => {
    for (const entry of await readdir(path, { withFileTypes: true }).catch(() => [])) {
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) { await walk(join(path, entry.name), `${rel}/${entry.name}`); continue; }
      if (!/[.](tsx?|css)$/.test(entry.name)) continue;
      const code = await readFile(join(path, entry.name), "utf8").catch(() => "");
      for (const match of code.matchAll(/staticFile[(]\s*["'`]([^"'`$]+)["'`]\s*[)]/g)) {
        refs.push({ name: match[1].replace(/^[/]+/, ""), file: `${rel}/${entry.name}`, line: code.slice(0, match.index).split("\n").length });
      }
    }
  };
  await walk(join(dir, "src", "art"), "src/art");
  return refs;
}

/** Arquivos que o código do designer referencia por staticFile("…") e que não existem em public/ do kit. */
export async function missingReferences(kit) {
  const missing = new Set();
  for (const ref of await staticReferences(kit)) if (!existsSync(join(kit, "public", ...ref.name.split("/")))) missing.add(ref.name);
  return [...missing];
}

/**
 * MENSAGEM EXATA de uma referência quebrada (07/12/2026, item 3): arquivo e linha do código, o nome usado, por que não
 * entrou no kit e o que trocar — vai assim ao designer (nunca "a rodada falhou" genérico).
 */
export async function referenceProblems(kit, missing, rejected = [], inventory) {
  const sites = (await staticReferences(kit)).filter((ref) => missing.includes(ref.name));
  const logos = (inventory?.logos ?? []).map((item) => item.file);
  return missing.map((name) => {
    const where = sites.filter((ref) => ref.name === name).map((ref) => `${ref.file}:${ref.line}`).join(", ") || "src/art";
    const refused = rejected.find((item) => item.file === `public/${name}`);
    const fix = /^logo/i.test(name)
      ? `troque por um logo do motor (${logos.join(", ") || "logo-N.png"}) — tamanho e respiro por CSS`
      : refused ? `renomeie a imagem (ex.: recorte-${name.replace(/^[_]+/, "")}) e atualize o staticFile` : `devolva public/${name} ou troque a referência por um arquivo existente`;
    return `ARQUIVO ${where}: staticFile("${name}") — ${refused ? `recusado na adoção: ${refused.reason}` : "o arquivo não foi devolvido"}. CORRIJA: ${fix}.`;
  });
}

/** Tolerância da comparação de logo (média da diferença por canal numa grade 96×96, 0–1) e do tamanho (px). */
export const LOGO_MATCH = { diff: 0.006, sizePx: 2 };

/**
 * REPARO DETERMINÍSTICO DO LOGO (07/12/2026, retomada da prova CMKV-030b): o designer referenciou um logo que ELE recortou
 * (nome reservado, recusado na adoção). Sem chamada de IA, o motor compara a imagem recusada com os logos do próprio motor
 * (oficial, negativo e as versões sem margem que o motor derivou) e, se for o MESMO logo (mesmo tamanho ± LOGO_MATCH.sizePx e
 * pixels iguais dentro de LOGO_MATCH.diff), troca só o nome no staticFile do código. O arquivo recusado nunca entra no kit;
 * imagem diferente (recolorida, distorcida, outro recorte) não é reparada e volta ao designer com a mensagem exata.
 * `compare(pairs)` → [{ a:{w,h}, b:{w,h}, sameSize, diff }] (imgtool "compare", no contêiner).
 */
export async function repairLogoReferences({ kit, missing, inventory, rejectedDir, compare }) {
  const repaired = [];
  const unresolved = [];
  const logos = (inventory?.logos ?? []).map((item) => item.file);
  for (const name of missing) {
    if (!/^logo/i.test(name) || !SAFE_NAME.test(name) || !existsSync(join(rejectedDir, name))) { unresolved.push({ name, reason: "não é um logo recusado disponível para comparação" }); continue; }
    const results = await compare(logos.map((file) => ({ a: name, b: file }))).catch((error) => { unresolved.push({ name, reason: `comparação indisponível: ${String(error?.message ?? error).slice(0, 160)}` }); return undefined; });
    if (!results) continue;
    // O resultado do imgtool traz `file` (= a imagem comparada); o nome do logo do motor vem do par, por último.
    const close = results.map((result, index) => ({ ...result, file: logos[index] }))
      .filter((item) => item.a && item.b && Math.abs(item.a.w - item.b.w) <= LOGO_MATCH.sizePx && Math.abs(item.a.h - item.b.h) <= LOGO_MATCH.sizePx && Number(item.diff) <= LOGO_MATCH.diff)
      .sort((x, y) => x.diff - y.diff);
    if (!close.length) { unresolved.push({ name, reason: "não é idêntico a nenhum logo do motor (oficial, negativo ou sem margem)", nearest: results.map((result, index) => ({ file: logos[index], diff: result?.diff, size: result?.b })).sort((x, y) => x.diff - y.diff)[0] }); continue; }
    // Trava: o destino é SEMPRE um logo do inventário do motor, com nome simples e presente no kit.
    if (!logos.includes(close[0].file) || !SAFE_NAME.test(close[0].file) || !existsSync(join(kit, "public", close[0].file))) { unresolved.push({ name, reason: `destino do reparo inválido (${close[0].file})` }); continue; }
    const files = await replaceStaticFile(kit, name, close[0].file);
    repaired.push({ from: name, to: close[0].file, diff: close[0].diff, size: close[0].a, files });
  }
  return { repaired, unresolved };
}

/**
 * PRODUTO POR DERIVAÇÃO COMPROVADA (07/12/2026, CMKV-020): o designer pode preparar o close do produto num arquivo novo
 * (recorte da foto oficial). Cada imagem nova que a arte usa é localizada DENTRO das fotos oficiais e conferida pixel a
 * pixel no contêiner (imgtool "derivation"); só o recorte fiel (mesma escala, sem retoque, cor ou desenho) passa a valer
 * como aquela foto oficial — mesmo produto, código e variante — para a medição e o Quality Gate. O resto segue como imagem
 * decorativa, exatamente como antes. `locate(pedidos)` → resultados do imgtool. Devolve { derived, unverified }.
 */
export async function verifyDerivedProducts({ kit, inventory, locate }) {
  // TELAS TAMBÉM (09/12/2026, VWX 18:15): o designer recortou a captura obrigatória em arquivos novos (catalogo-recorte.png,
  // lupa-*.png) e, sem produto no inventário, a conferência nem rodava — a tela real presente foi medida como ausente
  // (UI_MISSING). Mesma conferência pixel a pixel: recorte fiel de uma captura vale como ela (mesma tela, mesma chave).
  const products = inventory?.products ?? [];
  const captures = inventory?.captures ?? [];
  const sourcesOf = [...products.map((item) => ({ item, asset: "product" })), ...captures.map((item) => ({ item, asset: "capture" }))];
  if (!sourcesOf.length) return { derived: [], unverified: [] };
  const own = new Set([...(inventory.logos ?? []), ...(inventory.captures ?? []), ...products, ...(inventory.references ?? []), ...(inventory.generated ?? [])].map((item) => item.file));
  const used = [...new Set((await staticReferences(kit)).map((item) => item.name))]
    .filter((name) => !own.has(name) && SAFE_NAME.test(name) && /\.(png|jpe?g|webp)$/i.test(name) && existsSync(join(kit, "public", name)));
  if (!used.length) return { derived: [], unverified: [] };
  const results = await locate(used.map((name) => ({ a: name, sources: sourcesOf.map((entry) => entry.item.file) })));
  const derived = [], unverified = [];
  for (const [index, name] of used.entries()) {
    const result = results?.[index];
    const from = result?.match?.source ? String(result.match.source).split("/").pop() : undefined;
    const source = from && sourcesOf.find((entry) => entry.item.file === from);
    if (source && result.match.region) derived.push({ ...source.item, asset: source.asset, file: name, derivedFrom: source.item.file, region: result.match.region, mean: result.match.mean });
    else unverified.push({ file: name, reason: result?.reason ?? "sem resultado da conferência" });
  }
  return { derived, unverified };
}

/** Troca staticFile("de") por staticFile("para") no código de src/art (só essa string). Devolve os arquivos alterados. */
async function replaceStaticFile(kit, from, to) {
  const changed = [];
  const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`staticFile\\(\\s*(["'\`])/?${escaped}\\1\\s*\\)`, "g");
  for (const ref of [...new Set((await staticReferences(kit)).filter((item) => item.name === from).map((item) => item.file))]) {
    const path = join(kit, ...ref.split("/"));
    const code = await readFile(path, "utf8");
    const next = code.replace(re, (_, quote) => `staticFile(${quote}${to}${quote})`);
    if (next !== code) { await writeFile(path, next); changed.push(ref); }
  }
  return changed;
}

export const ART_MISSING = "src/art/Art.tsx ausente — a arte não foi escrita";
/** Marca do Art.tsx de partida (vazio) que o preparo do kit grava: na cópia de trabalho de uma CRIAÇÃO ele é removido. */
export const PLACEHOLDER_MARK = "Ponto de partida vazio";

/** Problemas do retorno ANTES de adotar (sem escrever no kit): código recusado e referências a imagem recusada ou ausente. */
export async function returnIssues(dir, kit, { secrets = [] } = {}) {
  const dry = await adoptReturn(dir, kit, { secrets, dryRun: true });
  const refused = new Set(dry.rejected.map((item) => item.file));
  const issues = dry.rejected.filter((item) => item.file.startsWith("src/art/")).map((item) => `${item.file}: ${item.reason}`);
  if (!existsSync(join(dir, "src", "art", "Art.tsx"))) issues.push(ART_MISSING);
  for (const ref of await staticReferences(dir)) {
    const rel = `public/${ref.name}`;
    if (refused.has(rel)) issues.push(`${ref.file}:${ref.line} usa ${rel}, recusado`);
    else if (!existsSync(join(dir, "public", ...ref.name.split("/"))) && !existsSync(join(kit, "public", ...ref.name.split("/")))) issues.push(`${ref.file}:${ref.line} usa ${rel}, ausente`);
  }
  return { issues, rejected: dry.rejected };
}

/** Texto útil de uma falha do render: a imagem que deu 404 (o Remotion corta a causa no fim da pilha) antes do resto. */
export function renderErrorDetail(text) {
  const raw = String(text ?? "");
  const image = raw.match(/\/public\/([\w.-]+\.(?:png|jpe?g|webp|svg))/i) ?? raw.match(/staticFile\(\s*["'`]([\w.-]+)["'`]/);
  const status = raw.match(/HTTP status code[^\d]{0,20}(\d{3})|\b(404|403|500)\b/);
  const head = image ? `imagem public/${image[1]} não carregou${status ? ` (HTTP ${status[1] ?? status[2]})` : ""} — o arquivo não está no kit ou é inválido. ` : "";
  return `${head}${raw.slice(-(head ? 360 : 600))}`;
}

const magicOk = (bytes) => (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) || (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) || (bytes.slice(0, 4).toString() === "RIFF" && bytes.slice(8, 12).toString() === "WEBP");

/** Motivo de recusa de UM arquivo do retorno (ou undefined se aceito). `secrets`: valores exatos que nunca podem aparecer. */
export function returnFileProblem(rel, bytes, { secrets = [] } = {}) {
  if (!RETURN_FILES.test(rel) || rel.split("/").some((part) => !SAFE_NAME.test(part) || part === "." || part === "..")) return "caminho fora do permitido";
  if (OFFICIAL_PUBLIC.test(rel)) return reservedNameReason(rel.slice("public/".length));
  const ext = extname(rel).toLowerCase();
  if ([".png", ".jpg", ".jpeg", ".webp"].includes(ext)) return magicOk(bytes) ? undefined : "imagem inválida (conteúdo não é PNG/JPEG/WebP)";
  const text = bytes.toString("utf8");
  for (const value of secrets.filter((item) => typeof item === "string" && item.length >= 12)) if (text.includes(value)) return "contém credencial";
  if (SECRET_PATTERNS.some((re) => re.test(text))) return "contém o que parece credencial";
  if (ext === ".svg") return SVG_FORBIDDEN.test(text) ? "SVG com script, objeto externo ou endereço de rede" : undefined;
  if (ext === ".css") return CSS_FORBIDDEN.test(text) ? "CSS com importação ou endereço de rede" : undefined;
  if (ext === ".json") { try { JSON.parse(text); return undefined; } catch { return "JSON inválido"; } }
  // .ts/.tsx: importações permitidas e nenhuma manipulação do ambiente de medição.
  const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  for (const match of code.matchAll(/(?:\bimport|\bexport)\s[^;'"]*?\bfrom\s*["']([^"']+)["']|\bimport\s*["']([^"']+)["']/g)) {
    const spec = match[1] ?? match[2];
    if (!ALLOWED_IMPORT.test(spec) || spec.includes("../../")) return `importação não permitida: ${spec.slice(0, 60)}`;
  }
  for (const [name, re] of CODE_FORBIDDEN) if (re.test(code)) return `código mexe no ambiente da medição (${name})`;
  return undefined;
}

const list = (items) => items.filter((item) => item !== undefined && item !== null && item !== "").join("\n");
const sniff = (buffer) => (buffer[0] === 0x89 && buffer[1] === 0x50 ? ".png" : buffer[0] === 0xff && buffer[1] === 0xd8 ? ".jpg" : buffer.slice(8, 12).toString() === "WEBP" ? ".webp" : ".png");

/**
 * Prepara o kit de UMA peça: código da raiz (mede o DOM), fontes, logos oficiais, ativos reais (telas M1…, produtos P1…),
 * referências de excelência (R1…) e imagens geradas (G1…), o texto aprovado (texto.json → conferido no render) e um Art.tsx
 * vazio. Devolve o inventário (nome do arquivo, rótulo, tamanho) que o briefing descreve e a evidência usa.
 */
export async function prepareDesignKit({ kit, brandName, palette = [], logos = [], captures = [], products = [], references = [], generated = [], copy, kitSource = artKitSource(), captureWords }) {
  await rm(kit, { recursive: true, force: true });
  await mkdir(join(kit, "public", "fonts"), { recursive: true });
  await cp(join(kitSource, "src"), join(kit, "src"), { recursive: true });
  await copyFile(join(kitSource, "render-art.mjs"), join(kit, "render-art.mjs"));
  let fonts = 0;
  for (const dir of FONT_DIRS) {
    if (!existsSync(dir)) continue;
    for (const file of await readdir(dir)) {
      if (!file.endsWith(".ttf") || (dir.endsWith("assets") && !STATIC_FONTS.includes(file)) || existsSync(join(kit, "public", "fonts", file))) continue;
      await copyFile(join(dir, file), join(kit, "public", "fonts", file));
      fonts += 1;
    }
  }
  const inventory = { logos: [], captures: [], products: [], references: [], generated: [], fonts };
  for (const [index, logo] of logos.entries()) {
    const bytes = Buffer.from(logo.data, "base64");
    const file = `logo-${index + 1}${sniff(bytes)}`;
    await writeFile(join(kit, "public", file), bytes);
    inventory.logos.push({ file, variant: logo.variant, backgrounds: logo.backgrounds ?? [], derived: Boolean(logo.derived) });
  }
  for (const [index, item] of captures.entries()) {
    const bytes = Buffer.from(item.data, "base64");
    const file = `M${index + 1}${sniff(bytes)}`;
    await writeFile(join(kit, "public", file), bytes);
    inventory.captures.push({ file, id: item.id, key: item.key, label: item.label, width: item.width, height: item.height, devicePixelRatio: item.devicePixelRatio ?? 1, feature: item.feature, reading: item.reading, ...(item.seen ? { seen: String(item.seen).slice(0, 260) } : {}) });
  }
  for (const [index, item] of products.entries()) {
    const bytes = Buffer.from(item.data, "base64");
    const file = `P${index + 1}${sniff(bytes)}`;
    await writeFile(join(kit, "public", file), bytes);
    inventory.products.push({ file, id: item.id, key: item.key, label: item.label, width: item.width, height: item.height, productCode: item.productCode, variantLabel: item.variantLabel });
  }
  for (const [index, item] of references.entries()) {
    const file = `R${index + 1}${extname(item.path).toLowerCase() || ".jpg"}`;
    await copyFile(item.path, join(kit, "public", file));
    inventory.references.push({ file, label: item.label });
  }
  for (const [index, item] of generated.entries()) {
    const file = `G${index + 1}${extname(item.path).toLowerCase() || ".png"}`;
    await copyFile(item.path, join(kit, "public", file));
    inventory.generated.push({ file, label: item.label, width: item.width, height: item.height });
  }
  const text = { headline: copy?.headline ?? "", support: copy?.support ?? "", cta: copy?.cta ?? "" };
  const mustInclude = Object.fromEntries(Object.entries(text).filter(([, value]) => value));
  const primary = inventory.logos.find((item) => !(item.backgrounds ?? []).includes("DARK")) ?? inventory.logos[0];
  // TEXTO REAL DAS CAPTURAS (08/12/2026): palavras lidas localmente (OCR, sem IA) com posição e relevância — o render mede,
  // pela máscara no próprio Chromium, se algum elemento da peça ficou por cima de texto relevante da tela real.
  const captureText = {};
  if (typeof captureWords === "function") {
    for (const item of inventory.captures) {
      try {
        const boxes = await captureWords(join(kit, "public", item.file), item);
        if (!boxes?.length) continue;
        const words = relevantCaptureWords(boxes, { lines: item.reading ?? [], mustShow: Object.values(text) });
        captureText[item.file] = captureTextBrief(words, { width: item.width, height: item.height });
      } catch { /* sem leitura: a captura fica sem a medição (a revisão visual segue valendo) */ }
    }
  }
  const brief = { brand: brandName, palette, logo: primary?.file, logos: inventory.logos, materials: inventory.captures.map(({ file, label, width, height }) => ({ file, label, width, height })), screens: [{ mustInclude }], ...(Object.keys(captureText).length ? { captureText } : {}) };
  await writeFile(join(kit, "src", "brief.json"), JSON.stringify(brief));
  await writeFile(join(kit, "src", "brief.ts"), `// Gerado pelo estúdio de design do motor.\nexport const BRIEF = ${JSON.stringify(brief, null, 1)} as const;\n`);
  await writeFile(join(kit, "src", "texto.json"), JSON.stringify(text, null, 1));
  await writeFile(join(kit, "src", "art", "Art.tsx"), `import React from "react";\nimport { AbsoluteFill } from "remotion";\n// ${PLACEHOLDER_MARK}: o designer escreve este arquivo inteiro.\nexport const Art: React.FC = () => <AbsoluteFill style={{ background: "#ffffff" }} />;\n`);
  // Render do designer COM GUARDA (art-studio/designer-render.mjs): nome reservado, referência ausente, render repetido,
  // limite de renders e a última versão válida guardada — antes de gastar um render.
  await copyFile(DESIGNER_RENDER, join(kit, "render.mjs"));
  await writeFile(join(kit, "inventario.json"), JSON.stringify(inventory, null, 1));
  return inventory;
}

/**
 * INTENÇÃO SEM COORDENADAS (07/12/2026, rastros VWX-034, PBC-020, RAA-036, CMKV-020): o designer recebia o plano do
 * Diretor com a posição de cada bloco ("título em x 5–66%, y 5–24%") e reproduziu a geometria quase ao pixel nas 4
 * produções (VWX: título 56,64 → 54,48; tela 400,340 → 431,351; PBC: faixa da tela 0,480 → 0,468) — a 1ª composição
 * ficava presa a um rascunho feito sem ver a arte (na VWX, título à esquerda + coluna de apoio + tela à direita = cara de
 * apresentação de software). Agora vai a HIERARQUIA (quanto do quadro cada elemento ocupa, sangria, foco, sobreposições)
 * e a posição fica com quem vê o render. Nada muda para o compositor programático nem para a revisão.
 */
export function compositionIntent(summary) {
  return String(summary ?? "").replace(/ em x (-?\d+)–(-?\d+)%, y (-?\d+)–(-?\d+)%/g, (_, x0, x1, y0, y1) => {
    const w = Math.max(0, Math.min(100, Number(x1)) - Math.max(0, Number(x0))), h = Math.max(0, Math.min(100, Number(y1)) - Math.max(0, Number(y0)));
    const bleed = [Number(x0) < 0 && "à esquerda", Number(x1) > 100 && "à direita", Number(y0) < 0 && "no topo", Number(y1) > 100 && "na base"].filter(Boolean);
    return ` (~${Math.max(1, Math.round((w * h) / 100))}% do quadro${bleed.length ? `, sangrando ${bleed.join(" e ")}` : ""})`;
  });
}

/** Pacote comum (texto) de uma peça: contrato, intenção do Diretor, marca, fatos, memória, ativos e referências. */
export function designPackage({ contractText, concept, layoutIntent, strategyReason, copy, identity = {}, facts = [], restrictions = [], memory = [], inventory, compact = false, purpose = "designer" }) {
  const colors = (identity.colors ?? []).filter((color) => color?.hex).map((color) => `${color.name ?? color.role ?? "cor"} ${color.hex}${color.role ? ` (${color.role})` : ""}`);
  // TELA EXIGIDA PELO CONTRATO (09/12/2026, VWX 18:15: o pacote dizia "usar tela NÃO é obrigatório" enquanto o contrato
  // listava tela_real em OBRIGATÓRIOS — a arte saiu sem a captura reconhecida e o Quality Gate reprovou por UI_MISSING).
  const screenRequired = screenRequiredBy(contractText);
  // PACOTE DA REFAÇÃO LOCALIZADA (07/12/2026, rastro da RAA-049: 14,3 mil caracteres com o texto aprovado em 3 lugares, a
  // identidade em 2 e memória de "variedade: mude o enquadramento" contradizendo "mude só o que o cliente criticou"). A arte
  // já existe no código: vai só o que a correção usa — obrigatórios e restrições do contrato, texto aprovado, cores, ativos
  // e as regras de conteúdo. Conceito, intenção, estratégia, fidelidade (o texto não muda), diretrizes e memória ficam fora.
  if (compact) {
    const contractLines = String(contractText ?? "").split("\n").filter((line) => /^(OBRIGATÓRIOS|RESTRIÇÕES):/.test(line));
    return list([
      ...contractLines,
      copy ? `TEXTO APROVADO (use EXATAMENTE estas palavras): título "${copy.headline}"${copy.support ? `; apoio "${copy.support}"` : ""}${copy.cta ? `; chamada "${copy.cta}"` : ""}${copy.extras?.length ? `; complementares declarados (exatamente assim): ${describeExtras(copy.extras)}` : ""}. Nenhuma outra frase de venda.` : "",
      `CORES DA MARCA: ${colors.join(", ") || "do Perfil da Marca"}.`,
      inventory ? assetsText(inventory, { screenRequired }) : "",
      `REGRAS DE CONTEÚDO: português do Brasil; sem URL, endereço ou QR code; nada de função, número, preço, depoimento, prazo ou resultado fora da pauta e dos fatos verificados; tela real é sempre a captura (pode recortar, ampliar com nitidez, emoldurar, pôr em perspectiva) — nunca interface inventada ou redesenhada; logo oficial nunca redesenhado, distorcido ou recolorido (fora a versão negativa fornecida).`,
    ]);
  }
  return list([
    `CONTRATO DA PEÇA (o que ela TEM de entregar — pauta, público, objetivo, obrigatórios, restrições):\n${contractText}`,
    concept?.name || concept?.idea ? `CONCEITO APROVADO PELO DIRETOR CRIATIVO: "${concept.name ?? ""}" — ${concept.idea ?? ""}${concept.hook ? ` Gancho: ${concept.hook}.` : ""}` : "",
    layoutIntent ? `INTENÇÃO DO DIRETOR (hierarquia e peso de cada elemento — ele planejou sem ver a arte; posição, escala exata, recorte, ritmo e grid são decisão SUA, olhando o render): ${compositionIntent(layoutIntent)}` : "",
    strategyReason ? `POR QUE ESTA ESTRATÉGIA: ${strategyReason}` : "",
    copy ? `TEXTO APROVADO (já conferido contra os fatos; use EXATAMENTE estas palavras — pode quebrar linhas, mudar a caixa e destacar palavras): título "${copy.headline}"${copy.support ? `; apoio "${copy.support}"` : ""}${copy.cta ? `; chamada "${copy.cta}"` : ""}${copy.extras?.length ? `; complementares declarados (exatamente assim): ${describeExtras(copy.extras)}` : ""}. Nenhuma outra frase de venda. Eles NÃO precisam virar blocos separados empilhados (título, apoio, chamada, logo): título e apoio podem formar um bloco tipográfico só, a chamada pode ser selo, pílula ou assinatura junto ao logo, um texto pode entrar na cena — desde que cada palavra apareça legível.` : "",
    // Mesma regra de fidelidade comercial da direção, do texto, da legenda e da revisão (creative-contract.mjs).
    ...commercialFidelityLines(facts, { max: 14 }),
    restrictions.length ? `RESTRIÇÕES (valem sempre): ${restrictions.slice(0, 10).join(" | ")}` : "",
    `IDENTIDADE: cores ${colors.join(", ") || "do Perfil da Marca"}${identity.typography ? `; tipografia da marca ${JSON.stringify(identity.typography)}` : ""}${identity.toneOfVoice ? `; tom ${identity.toneOfVoice}` : ""}${identity.preferredPatterns?.length ? `; preferir ${identity.preferredPatterns.join(", ")}` : ""}${identity.forbiddenPatterns?.length ? `; evitar ${identity.forbiddenPatterns.join(", ")}` : ""}.`,
    identity.notes ? `DIRETRIZES DA MARCA: ${String(identity.notes).replace(/\s+/g, " ").slice(0, 1200)}` : "",
    memory.length ? `MEMÓRIA CRIATIVA DESTA MARCA (o que o cliente já aprovou ou reprovou — repetir uma reprovação é defeito):\n${memory.slice(0, 8).map((line) => `- ${String(line).slice(0, 240)}`).join("\n")}` : "",
    inventory ? assetsText(inventory, { purpose, screenRequired }) : "",
    `REGRAS DE CONTEÚDO: português do Brasil; sem URL, endereço ou QR code; nada de função, número, preço, depoimento, prazo ou resultado fora da pauta e dos fatos verificados; tela real é sempre a captura (pode recortar, ampliar com nitidez, emoldurar, pôr em perspectiva) — nunca interface inventada ou redesenhada; logo oficial nunca redesenhado, distorcido ou recolorido (fora a versão negativa fornecida).`,
  ]);
}

/** O contrato exige a tela real? (linha OBRIGATÓRIOS com tela_real / captura real) */
export function screenRequiredBy(contractText) {
  return /^OBRIGATÓRIOS:.*\b(?:tela_real|real_capture|dado_real_da_tela)\b/m.test(String(contractText ?? ""));
}

const SCREEN_USE = (required) => required
  ? "A TELA REAL É OBRIGATÓRIA NESTA PEÇA (contrato): ela precisa aparecer com interface legível. Pode usar o arquivo inteiro ou recortar/ampliar um trecho num arquivo novo (o recorte é conferido pixel a pixel contra a captura e vale como ela; sem redesenho, retoque ou ampliação além do limite)."
  : "Usar tela NÃO é obrigatório.";

function assetsText(inventory, { purpose = "designer", screenRequired = false } = {}) {
  // PEÇA COMPLETA (09/12/2026): as fotos oficiais são REFERÊNCIA para uma fotografia nova (o gerador não cola pixels) —
  // a instrução de recorte por CSS do designer levava o diretor de arte a pedir "preserve os pixels de P1" (prova CMKV-030).
  if (purpose === "full_ad") {
    return list([
      `LOGO OFICIAL: aplicado depois pelo arquivo (${inventory.logos.filter((item) => !item.derived).map((item) => item.file).join(", ") || "logo da marca"}) — nunca desenhado pelo gerador.`,
      inventory.captures.length ? `TELAS REAIS DO PRODUTO (capturas): ${inventory.captures.map((item) => `${item.file} = ${item.label ?? item.key}${item.seen ? ` — mostra: ${item.seen}` : ""}`).join(" | ")}. Entram só coladas pelo arquivo num espaço declarado (screen_insert); ${screenRequired ? "a tela real é OBRIGATÓRIA nesta peça (contrato)." : "usar tela NÃO é obrigatório."}` : "",
      inventory.products.length ? `FOTOS OFICIAIS DO PRODUTO: ${inventory.products.map((item) => `${item.file} = ${item.label ?? item.key}`).join(" | ")}. ${PRODUCT_REFERENCE_RULE}` : "",
    ]);
  }
  const logos = inventory.logos.map((item) => `${item.file} = ${item.trimmedFrom ? `${item.trimmedFrom} SEM a margem transparente (mesmo logo, recortado pelo motor — use quando precisar do tamanho visível exato)` : `logo oficial${item.backgrounds?.length ? ` para fundo ${item.backgrounds.join("/").toLowerCase()}` : ""}${item.derived ? " (versão negativa derivada do arquivo oficial)" : ""}`}`);
  return list([
    `LOGO OFICIAL: ${logos.join(" | ")}.`,
    inventory.captures.length ? `TELAS REAIS DO PRODUTO (capturas, ambiente de demonstração): ${inventory.captures.map((item) => `${item.file} = ${item.label ?? item.key} (${item.width}×${item.height}${item.devicePixelRatio > 1 ? `, densidade ${item.devicePixelRatio}×` : ""})${item.seen ? ` — mostra: ${item.seen}` : ""}${item.reading?.length ? ` — leitura: ${item.reading.slice(0, 6).join(" · ")}` : ""}`).join(" | ")}. ${SCREEN_USE(screenRequired)}` : "",
    inventory.products.length ? `FOTOS OFICIAIS DO PRODUTO: ${inventory.products.map((item) => `${item.file} = ${item.label ?? item.key} (${item.width}×${item.height})`).join(" | ")}. A peça mostrada é esta foto (sem redesenho). Close, recorte ou ampliação do produto: recorte o PRÓPRIO arquivo P… por CSS (contêiner com overflow hidden + escala/objectPosition) ou salve um recorte EXATO dele em arquivo novo (crop, sem redimensionar, recolorir, retocar nem tirar o fundo) — o motor confere pixel a pixel que o arquivo novo é recorte da foto oficial e o conta como o produto; qualquer outra transformação não conta. O Quality Gate barra produto abaixo de 12% da arte.` : "",
    inventory.generated.length ? `IMAGENS GERADAS PARA ESTA PEÇA: ${inventory.generated.map((item) => `${item.file} = ${item.label}`).join(" | ")}.` : "",
    inventory.references.length ? `REFERÊNCIAS DE EXCELÊNCIA (nível de acabamento esperado, de OUTRAS pautas — nunca molde: não repita conceito, composição, título nem estrutura): ${inventory.references.map((item) => `${item.file} = ${item.label}`).join(" | ")}.` : "",
  ]);
}

/** Ativos da folha de contato, na ordem em que aparecem nela (o prompt diz a mesma ordem). */
export const contactSheetFiles = (inventory) => [...inventory.captures, ...inventory.products, ...inventory.generated, ...inventory.references, ...inventory.logos.filter((item) => !item.derived)].map((item) => item.file).slice(0, 16);

/**
 * LIMITES EFETIVOS DO DESIGNER (07/12/2026): controlados pelo EXECUTOR, não só pedidos ao modelo. Três contagens diferentes:
 *   - modelCalls: chamadas ao modelo (mensagens distintas do assistente no stream; uma chamada pode pedir várias ferramentas);
 *   - toolOps: operações de ferramenta (cada tool_use: Read, Edit, Bash…; a resposta final estruturada não conta);
 *   - "turnos" do CLI (num_turns) só são registrados — misturam as duas coisas.
 * Mais renders, minutos e tokens de entrada acumulados (contexto de cada chamada somado). No limite o executor ENCERRA a
 * sessão e adota a última versão renderizada sem problemas (<out>/valida). Perfis por complexidade da pauta; ajuste fino
 * por VORIX_DESIGNER_PROFILE (nome) e VORIX_DESIGNER_LIMITS (JSON com os campos). Prova CMKV-030b (criação, 3 ativos):
 * 24 chamadas, 43 operações, 5 renders, 11 min, 896 mil tokens de entrada — cabe no perfil "padrao".
 * COERÊNCIA (retomada CMKV-030b, 07/12): o teto de tokens cobre as chamadas permitidas (≥ TOKENS_PER_CALL por chamada; o
 * contexto medido cresce de ~13 mil para ~45–60 mil). Com 350 mil para 12 chamadas, a rodada de melhoria parou na 12ª
 * chamada SEM nenhum render — o limite de tokens não pode cortar antes do de chamadas. As chamadas são o controle principal.
 */
export const TOKENS_PER_CALL = 45_000;
// EFICIÊNCIA (07/12/2026, rastro da CMKV-030b): das 24 chamadas da r1, 13 não produziram arte (6 contornando o caminho
// curto do Windows, 2 explorando, 2 lendo checks.json, 2 recortando o logo, 1 render recusado). Com o fluxo de UMA resposta
// por iteração (escrever + renderizar + olhar juntos), a verificação prévia e a guarda de ferramentas, a criação cabe em
// 6–10 chamadas; os tetos ficam com folga para uma composição válida terminar, sem esconder desperdício.
export const DESIGNER_PROFILES = {
  simples: { modelCalls: 12, toolOps: 34, renders: 3, minutes: 12, inputTokens: 540_000 },
  padrao: { modelCalls: 16, toolOps: 44, renders: 4, minutes: 15, inputTokens: 720_000 },
  complexa: { modelCalls: 22, toolOps: 60, renders: 5, minutes: 20, inputTokens: 990_000 },
  // Correção pontual e rodada de melhoria: parte do código existente, mudança localizada.
  ajuste: { modelCalls: 8, toolOps: 22, renders: 2, minutes: 8, inputTokens: 360_000 },
  // REFAÇÃO LOCALIZADA (07/12/2026, refação RAA-049): o cliente criticou um ponto e o código da versão reprovada está no kit.
  // Medido: 4–7 chamadas e 1–3 renders por sessão; o perfil "complexa" (22/5) deixava folga de criação do zero.
  refacao: { modelCalls: 10, toolOps: 30, renders: 3, minutes: 10, inputTokens: 450_000 },
  // Erro mecânico que o código não conseguiu reparar (referência, código recusado): pedido mínimo com o erro exato.
  mecanico: { modelCalls: 4, toolOps: 8, renders: 1, minutes: 5, inputTokens: 180_000 },
};
const LIMIT_KEYS = Object.keys(DESIGNER_PROFILES.padrao);

/** Limites da sessão: perfil pela complexidade (ativos que podem entrar, foto gerada) e pelo modo da rodada. */
export function designerLimits({ inventory = {}, mode, env = process.env } = {}) {
  const assets = (inventory.captures?.length ?? 0) + (inventory.products?.length ?? 0) + (inventory.generated?.length ?? 0);
  const byPauta = (inventory.generated?.length ?? 0) > 0 || assets >= 5 ? "complexa" : assets <= 1 ? "simples" : "padrao";
  const profile = DESIGNER_PROFILES[env.VORIX_DESIGNER_PROFILE] ? env.VORIX_DESIGNER_PROFILE : mode === "mecanico" ? "mecanico" : mode === "melhoria" || mode === "correcao" ? "ajuste" : mode === "refacao_local" ? "refacao" : byPauta;
  let override = {};
  try { override = JSON.parse(env.VORIX_DESIGNER_LIMITS || "{}") ?? {}; } catch { override = {}; }
  const limits = { profile, ...DESIGNER_PROFILES[profile] };
  for (const key of LIMIT_KEYS) if (Number(override[key]) > 0) limits[key] = Math.round(Number(override[key]));
  limits.inputTokens = Math.max(limits.inputTokens, limits.modelCalls * TOKENS_PER_CALL);
  return limits;
}
/** Compatibilidade (testes/relatórios antigos): o perfil padrão em "turnos" = chamadas ao modelo. */
export const DESIGNER_BUDGET = { turns: DESIGNER_PROFILES.padrao.modelCalls, renders: DESIGNER_PROFILES.padrao.renders };

const RENDER_CMD = /\brender(?:-local)?\.mjs\b/;
/**
 * Monitor do executor sobre o stream-json do Claude Code: conta chamadas ao modelo (ids distintos), operações de
 * ferramenta (ids de tool_use distintos, sem a resposta final), renders (Bash com render*.mjs), tokens de entrada
 * acumulados e minutos. Passou de um limite → `onLimit({ kind, value, limit }, status)` UMA vez (o executor encerra).
 */
export function createDesignerMonitor(limits, { onLimit, onStatus, now = Date.now } = {}) {
  const started = now();
  const calls = new Map();
  const parts = new Map();
  const toolIds = new Set();
  const renderIds = new Set();
  let toolOps = 0, renders = 0, stopped, pending = "";
  const inputTokens = () => [...calls.values()].reduce((sum, value) => sum + value, 0);
  // Composição do consumo, SEM misturar cache com entrada nova: entrada nova, cache gravado, cache lido e saída por chamada.
  const usageParts = () => [...parts.values()].reduce((sum, item) => ({ newInput: sum.newInput + item.newInput, cacheWrite: sum.cacheWrite + item.cacheWrite, cacheRead: sum.cacheRead + item.cacheRead, output: sum.output + item.output }), { newInput: 0, cacheWrite: 0, cacheRead: 0, output: 0 });
  const status = () => {
    const minutes = Math.round(((now() - started) / 60_000) * 10) / 10;
    const current = { modelCalls: calls.size, toolOps, renders, inputTokens: inputTokens(), minutes, usage: usageParts() };
    const text = `orçamento (${limits.profile}): chamadas ${current.modelCalls}/${limits.modelCalls} · operações ${toolOps}/${limits.toolOps} · renders ${renders}/${limits.renders} · ${minutes}/${limits.minutes} min${limits.inputTokens ? ` · entrada ${Math.round(current.inputTokens / 1000)}/${Math.round(limits.inputTokens / 1000)} mil tokens` : ""}`;
    return { ...current, limits, stopped: stopped ?? null, text };
  };
  const check = () => {
    if (stopped) return;
    const current = { ...status(), minutes: (now() - started) / 60_000 };
    for (const kind of LIMIT_KEYS) {
      // RENDERS (07/12/2026, refação RAA-049 T1 r2: "renders 3 de 2"): o pedido de render é contado quando o designer o
      // EMITE, antes da guarda responder — o executor matava a sessão no 3º pedido e a guarda (que já recusa o excedente com
      // "finalize agora" e o devolve ao orçamento) nunca falava: a sessão morria sem resposta final. Agora o 1º excedente fica
      // com a guarda; só um 2º excedente seguido (guarda ignorada) encerra a sessão.
      const ceiling = kind === "renders" ? limits[kind] + 1 : limits[kind];
      if (limits[kind] && current[kind] > ceiling) { stopped = { kind, value: kind === "minutes" ? Math.round(current.minutes * 10) / 10 : current[kind], limit: limits[kind] }; onLimit?.(stopped, status()); return; }
    }
  };
  const line = (text) => {
    if (!text.startsWith("{")) return;
    let event; try { event = JSON.parse(text); } catch { return; }
    // RENDER QUE NÃO CONTOU (07/12/2026, PBC-023 r2): a guarda do render recusa sem renderizar (nada mudou, arquivo
    // ausente, nome reservado, falha de infraestrutura) e diz ao designer "este pedido não contou como render" — mas aqui
    // toda chamada contava, e a sessão de melhoria (limite 2) foi encerrada "no limite" com 1 render de verdade. O
    // resultado da ferramenta devolve o render ao orçamento, com a mesma regra da guarda.
    if (event.type === "user") {
      for (const block of event.message?.content ?? []) {
        if (block?.type !== "tool_result" || !renderIds.has(block.tool_use_id)) continue;
        const body = typeof block.content === "string" ? block.content : JSON.stringify(block.content ?? "");
        if (/não contou como render/.test(body)) { renderIds.delete(block.tool_use_id); renders = Math.max(0, renders - 1); }
      }
      return;
    }
    if (event.type !== "assistant" || !event.message) return;
    const usage = event.message.usage ?? {};
    const id = event.message.id ?? `m${calls.size}`;
    calls.set(id, Math.max(calls.get(id) ?? 0, Number(usage.input_tokens ?? 0) + Number(usage.cache_read_input_tokens ?? 0) + Number(usage.cache_creation_input_tokens ?? 0)));
    const prev = parts.get(id) ?? { newInput: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
    parts.set(id, { newInput: Math.max(prev.newInput, Number(usage.input_tokens ?? 0)), cacheWrite: Math.max(prev.cacheWrite, Number(usage.cache_creation_input_tokens ?? 0)), cacheRead: Math.max(prev.cacheRead, Number(usage.cache_read_input_tokens ?? 0)), output: Math.max(prev.output, Number(usage.output_tokens ?? 0)) });
    for (const block of event.message.content ?? []) {
      if (block.type !== "tool_use" || block.name === "StructuredOutput") continue;
      const key = block.id ?? `${id}:${toolIds.size}`;
      if (toolIds.has(key)) continue;
      toolIds.add(key);
      toolOps += 1;
      if (block.name === "Bash" && RENDER_CMD.test(String(block.input?.command ?? ""))) { renders += 1; renderIds.add(key); }
    }
    check();
    onStatus?.(status());
  };
  return {
    feed(chunk) { pending += String(chunk); const lines = pending.split("\n"); pending = lines.pop(); for (const item of lines) line(item.trim()); },
    line,
    tick() { check(); return status(); },
    status,
    get stopped() { return stopped; },
  };
}

/** Linha de orçamento do pedido ao designer (os mesmos números que o executor impõe). */
export const budgetLine = (limits) => `até ${limits.modelCalls} chamadas ao modelo, ${limits.toolOps} operações de ferramenta, ${limits.renders} renders e ${limits.minutes} min${limits.inputTokens ? ` (${Math.round(limits.inputTokens / 1000)} mil tokens de entrada somados)` : ""}`;

/** Pedido ao designer programático (Claude ou GPT). `render`/`look`: como ele renderiza e vê o resultado no ambiente dele. */
export function designerPrompt({ pkgText, workdir = "/kit", render = "node /kit/render.mjs", look = "Abra /out/previa.jpg com Read", preview = "/out/previa.jpg", fixes = [], round = 1, tools = "", mode, budget, contact = [], redo, files = [], previous }) {
  const limits = budget?.modelCalls ? budget : { profile: "padrao", ...DESIGNER_PROFILES.padrao };
  // REFAÇÃO LOCALIZADA (07/12/2026): mesma sessão de refação, sem a "autonomia" de criação (que mandava recompor) — o
  // cliente criticou um ponto; o resto fica como está.
  const localRedo = mode === "refacao_local";
  const kind = localRedo ? "refacao" : mode ?? (fixes.length ? "correcao" : "criacao");
  if (kind === "mecanico") return mechanicalPrompt({ workdir, render, fixes, files, previous, limits });
  // O código anterior existe nas rodadas que partem dele; na criação (e na refação sem código) o Art.tsx começa inexistente.
  const fromCode = kind === "melhoria" || kind === "correcao" || (kind === "refacao" && redo?.code !== false);
  const first = fromCode
    ? `1ª resposta: Read de ${workdir}/src/art/Art.tsx${kind === "correcao" ? "" : ` e de ${workdir}/public/_anterior.jpg`}. 2ª resposta: TODOS os Edit que o pedido exige + \`${render}\` + Read da prévia (${preview}).`
    : `1ª resposta: ${contact.length ? `Read de ${workdir}/public/_contato.jpg` : "Read do ativo que você for usar"}${kind === "refacao" ? ` e de ${workdir}/public/_anterior.jpg` : ""} (na MESMA resposta, um ativo individual só se for usá-lo e precisar do detalhe). 2ª resposta: Write do ${workdir}/src/art/Art.tsx COMPLETO (o arquivo ainda não existe; exporte \`export const Art: React.FC\`, importando de react e remotion) + \`${render}\` + Read da prévia (${preview}).`;
  return list([
    `Você é DIRETOR DE ARTE e DESIGNER SÊNIOR de uma grande agência. Crie UM anúncio de feed (1080×1350, 4:5) em código React/CSS/SVG (Remotion, Chromium), como um designer no computador: componha, renderize, OLHE e corrija até estar no nível de campanha de grande agência que vende — não uma apresentação de software, um slide ou um template.`,
    pkgText,
    localRedo ? `PRESERVAÇÃO: a versão reprovada foi aprovada em tudo que o motivo não critica — composição, texto, cores, ativos e tipografia ficam como estão; mude só o que o motivo pede, no nível que ele exige.` : `AUTONOMIA: a linguagem visual, a composição, a tipografia, o uso das cores, dos ativos e dos recursos gráficos são decisão sua. Nada é obrigatório quanto à forma (foto, tela, recorte, metáfora, tipografia pura, profundidade, máscaras, gradientes, blend modes, grid quebrado, perspectiva). Use o que servir à ideia — inclusive quantos e quais ativos usar (nenhum ativo listado é obrigatório; não repita a composição de outra peça só porque os ativos são os mesmos).`,
    `ONDE ESTÁ TUDO: escreva ${workdir}/src/art/Art.tsx (pode criar ${workdir}/src/art/*.tsx). Arquivos em ${workdir}/public (staticFile("nome")) — os nomes estão no inventário acima.${contact.length ? ` ${workdir}/public/_contato.jpg mostra os ativos numa imagem só, nesta ordem (esquerda→direita, cima→baixo): ${contact.join(", ")}.` : ""} Fontes por nome: Inter, Archivo (wdth 62–125%), Bricolage Grotesque, Space Grotesk, Manrope, Sora, DM Sans, Fraunces, Playfair Display, Barlow Condensed (700), DM Serif Display (400).${tools ? ` ${tools}` : ""}`,
    `MARCAÇÕES: logo com <Img src={staticFile("logo-N.png")} data-protect="logo">; cada tela real com data-protect="screen"; produto/rosto com data-protect="product"/"face". Dê nome aos objetos da cena com data-el="nome" (ex.: data-el="calendario"). SOBREPOSIÇÃO INTENCIONAL (texto ou objeto sobre outro, de propósito) é declarada no elemento de cima ou no de baixo: data-overlap-ok="nome-do-outro" (texto = "texto"; "*" = qualquer) — sem declaração, a medição acusa texto encostado ou sobre objeto, objeto cobrindo texto e produto/tela/logo coberto. Use EXATAMENTE as palavras do texto aprovado acima.`,
    `LIMITES DO CÓDIGO: importe só react, remotion, @remotion/* e arquivos seus de src/art/; sem console, window, document, rede, require ou import dinâmico (o código roda na página que mede a arte e seria recusado). Imagens que você preparar ganham NOME NOVO em public/ (ex.: recorte-gola.png); nomes começando por logo, M1…, P1…, R1…, G1… ou _ são reservados do motor e recusados. O LOGO entra sempre por um arquivo do motor (logo-N.png, logo-negativo.png ou as versões "-sem-margem" já recortadas pelo motor), sem recorte nem edição sua — tamanho e respiro por CSS.`,
    `RENDERIZAR: \`${render}\` → a linha final traz os "problems" medidos (margem 40 px, texto cortado, corpo mínimo 26 px, textos sobrepostos, colisão de texto com objeto, área protegida coberta, logo, texto aprovado presente, imagem ampliada), as MEDIDAS de cada tela (cada texto: início, corpo, caixa x,y largura×altura; cada imagem: arquivo, caixa, ampliação) e, quando houver, "toConfirm" (contato com imagem que você confere olhando) e "intentional" (o que você declarou). ${look} (prévia 720×900) a cada rodada e julgue como diretor de arte: impacto, originalidade, sofisticação, clareza comercial, legibilidade no celular, fidelidade à marca e aos ativos. A arte inteira (arte-1.png) só para conferir detalhe fino.`,
    kind === "melhoria" ? `MELHORIA ARTÍSTICA (rodada ${round}): a sua versão anterior foi APROVADA tecnicamente, mas a direção de arte ficou abaixo do alvo. O código dela já está em ${workdir}/src/art/Art.tsx e a arte em ${workdir}/public/_anterior.jpg — parta dela (não recomece do zero) e eleve o que a revisão apontou: ${fixes.slice(0, 9).join(" | ")}. Uma mudança que piore a leitura ou o produto será descartada (a melhor versão é preservada).` : "",
    kind === "refacao" ? `REFAÇÃO — o cliente REPROVOU a versão anterior. Motivo literal: "${String(redo?.reason ?? "").slice(0, 500)}".${redo?.criteria?.length ? ` Critérios verificáveis que a nova arte precisa cumprir: ${redo.criteria.slice(0, 6).join(" | ")}.` : ""}${redo?.keep ? ` Manter igual: ${redo.keep}.` : ""}${redo?.change ? ` Mudar: ${redo.change}.` : ""}${redo?.code === false ? ` O código da versão reprovada não está disponível; a arte reprovada está em ${workdir}/public/_anterior.jpg —` : ` O código da versão reprovada está em ${workdir}/src/art/Art.tsx e a arte reprovada em ${workdir}/public/_anterior.jpg:`} corrija a CAUSA do motivo no nível que ele exige (ajuste pontual, nova composição ou nova ideia visual) e preserve o que o cliente não criticou.${fixes.length ? ` Também: ${fixes.slice(0, 6).join(" | ")}.` : ""}` : "",
    kind === "correcao" ? `CORREÇÃO OBRIGATÓRIA desta rodada ${round} (revisão da versão anterior, cujo código já está em ${workdir}/src/art/Art.tsx): ${fixes.slice(0, 8).join(" | ")} — corrija sem desmontar o que está bom.` : "",
    // Rodadas seguintes de uma REFAÇÃO: o pedido do cliente continua sendo a tarefa (a T2 da RAA-049 trocou a tela por um
    // formulário de cadastro para "variar" e a revisão reprovou: o pedido não foi atendido).
    kind !== "refacao" && redo?.reason ? `PEDIDO DO CLIENTE (continua valendo nesta rodada): "${String(redo.reason).slice(0, 300)}"${redo.criteria?.length ? ` — critérios: ${redo.criteria.slice(0, 4).join(" | ")}` : ""}. Corrigir a rodada não autoriza trocar o pedido por outra ideia.` : "",
    BLOCKED_LINE,
    // FLUXO DE UMA RESPOSTA POR ITERAÇÃO (07/12/2026, rastro da CMKV-030b): cada chamada reenvia o histórico inteiro; na r1
    // "escrever", "renderizar" e "olhar" foram chamadas separadas, e 13 de 24 chamadas não produziram arte. Ferramentas da
    // mesma resposta rodam em ordem (Write → Bash → Read vê o render novo) — testado no CLI.
    `COMO TRABALHAR — cada resposta sua reenvia o histórico inteiro, então o custo cresce com o NÚMERO DE RESPOSTAS: faça cada passo numa ÚNICA resposta com várias ferramentas (elas rodam em ordem). ${first} Cada rodada seguinte = UMA resposta: TODAS as mudanças que a prévia pede (Edit pontual; reescreva o arquivo só se a composição mudar) + \`${render}\` + Read da prévia. Uma resposta só com Edit (sem render) é uma resposta perdida: junte todas as edições da rodada e termine no render + Read. Só rodam \`${render}\`${tools ? " e as ferramentas de imagem citadas acima" : ""}; qualquer outro comando (teste, espera, \`node -e\`, listagem) é recusado e gasta uma resposta inteira. Quando a prévia estiver no nível e o render sem problems → resposta final. Meta: ${localRedo ? "2 a 4" : fromCode ? "3 a 5" : "4 a 8"} respostas. Tudo de que você precisa está neste pedido e na linha de cada render: não liste pastas nem abra texto.json, brief, inventário, checks.json ou o código do kit (o executor bloqueia), e não releia arquivo que não mudou.`,
    `LIMITES DESTA SESSÃO (impostos pelo executor): ${budgetLine(limits)}. Sem nenhum render até a chamada ${Math.ceil(limits.modelCalls * 0.4)}, só escrever o código e renderizar fica liberado; a chamada ${limits.modelCalls} é só para a resposta final; no limite a sessão é encerrada e vale a última versão renderizada sem problems (cada render mostra o orçamento gasto).`,
    `No fim devolva: concept (name, idea, why_it_sells), copy (o texto exato da arte), summary (2 frases), decisions, fixes (o que viu no render e corrigiu), renders, done (true se o último render saiu sem problems), blocked ("" ou o impedimento).`,
  ]);
}

/**
 * PEDIDO MÍNIMO PARA ERRO MECÂNICO (07/12/2026): o código não conseguiu reparar sozinho (referência quebrada, código que o
 * render não compila). Na retomada da CMKV-030b uma sessão completa (pedido de 14 mil caracteres, 9 chamadas, 168 mil
 * tokens) foi gasta trocando um nome de arquivo. Aqui vai só o erro exato, os arquivos disponíveis e a resposta anterior.
 */
function mechanicalPrompt({ workdir, render, fixes, files, previous, limits }) {
  return list([
    `Você é o designer desta peça (anúncio 1080×1350 em React/Remotion). A arte já está pronta em ${workdir}/src/art/. O motor encontrou um ERRO MECÂNICO que o código não conseguiu reparar sozinho. Corrija SÓ isto, sem mudar a composição: ${fixes.slice(0, 4).join(" | ")}`,
    files.length ? `Arquivos disponíveis em ${workdir}/public (staticFile("nome")): ${files.slice(0, 40).join(", ")}. Nomes começando por logo, M1…, P1…, R1…, G1… ou _ são do motor — você não cria arquivo com esses nomes; o logo entra só por um arquivo do motor.` : "",
    `COMO TRABALHAR: 1ª resposta: Read do arquivo citado no erro. 2ª resposta: o Edit + \`${render}\`. Render sem problems → resposta final. Não abra mais nada. Limites: ${budgetLine(limits)}.`,
    `Resposta final: concept e copy IGUAIS aos da sua versão${previous?.concept ? ` (${JSON.stringify({ concept: previous.concept, copy: previous.copy }).slice(0, 900)})` : ""}; summary (1 frase), decisions [], fixes (o que corrigiu), renders, done, blocked "".`,
  ]);
}

const conceptSchema = { type: "object", additionalProperties: false, required: ["name", "idea", "why_it_sells"], properties: { name: { type: "string" }, idea: { type: "string" }, why_it_sells: { type: "string" } } };
const copySchema = { type: "object", additionalProperties: false, required: ["headline", "support", "cta"], properties: { headline: { type: "string" }, support: { type: "string" }, cta: { type: "string" } } };
export const designerSchema = {
  type: "object", additionalProperties: false, required: ["concept", "copy", "summary", "decisions", "fixes", "renders", "done", "blocked"],
  properties: { concept: conceptSchema, copy: copySchema, summary: { type: "string" }, decisions: { type: "array", items: { type: "string" } }, fixes: { type: "array", items: { type: "string" } }, renders: { type: "integer" }, done: { type: "boolean" },
    // IMPEDIMENTO DECLARADO (07/12/2026, refação RAA-049): "" quando a peça foi feita; senão, o que falta (material,
    // capacidade ou ferramenta). Com impedimento o motor PARA — nenhuma outra rodada troca o pedido por outra ideia.
    blocked: { type: "string" } },
};

/** Impedimento declarado pelo designer (texto curto) ou undefined. */
export const designerBlocked = (answer) => {
  const text = typeof answer?.blocked === "string" ? answer.blocked.replace(/\s+/g, " ").trim() : "";
  return text.length >= 8 ? text.slice(0, 400) : undefined;
};

/** Linha do pedido: como declarar impedimento (vale para toda rodada do designer). */
export const BLOCKED_LINE = `IMPEDIMENTO: se o que este pedido exige não puder ser feito com os arquivos e as ferramentas desta sessão (falta um material, uma capacidade ou uma ferramenta), NÃO substitua o pedido por outra ideia nem entregue outra peça só para ter imagem: responda com blocked = o que falta, em uma frase que o cliente entenda (ex.: "falta uma fotografia de casal vestido de noivos"). Sem impedimento, blocked = "".`;

/** Render final no contêiner isolado (sem rede, kit só leitura). `isolatedRun` de programmatic-video-host.mjs. */
/**
 * `cacheDir`: pasta do cache do empacotador DESTA execução (montada em /cache; criada aqui). Só o render do piloto da mesma
 * execução a reaproveita — a sessão do designer não a monta. Sem ela, o render compila tudo (comportamento anterior).
 */
export async function renderDesignKit({ kit, out, isolatedRun, chown, cacheDir }) {
  await mkdir(out, { recursive: true });
  // texto.json → texto obrigatório conferido (o mesmo que o render.mjs do designer faz).
  const brief = JSON.parse(await readFile(join(kit, "src", "brief.json"), "utf8"));
  try {
    const text = JSON.parse(await readFile(join(kit, "src", "texto.json"), "utf8"));
    brief.screens = [{ mustInclude: Object.fromEntries(["headline", "support", "cta"].filter((key) => text[key]).map((key) => [key, text[key]])) }];
    await writeFile(join(kit, "src", "brief.json"), JSON.stringify(brief));
  } catch { /* sem texto.json: fica o do preparo */ }
  if (cacheDir) await mkdir(cacheDir, { recursive: true });
  if (chown) await chown([kit, out, ...(cacheDir ? [cacheDir] : [])]);
  const started = Date.now();
  const run = await isolatedRun({ name: "arte", mounts: [{ host: kit, at: "/kit" }, { host: out, at: "/out", rw: true }, ...(cacheDir ? [{ host: cacheDir, at: "/cache", rw: true }] : [])], args: ["/kit/render-art.mjs"],
    ...(cacheDir ? { env: { VORIX_RENDER_CACHE: "/cache" } } : {}), memory: "4g", timeoutMs: 600_000 });
  if (!run.result?.ok) return { ok: false, ms: Date.now() - started, error: renderErrorDetail(run.result?.error ?? run.stderr ?? "render sem resultado"), kind: run.result?.kind };
  const checks = JSON.parse(await readFile(join(out, "checks.json"), "utf8").catch(() => "{}"));
  return { ok: true, ms: Date.now() - started, file: join(out, "arte-1.png"), problems: run.result.problems ?? [], screens: run.result.screens ?? [], checks };
}

/**
 * Evidência do Quality Gate a partir da MEDIÇÃO do render (checks.json do kit): telas reais (caixa e escala sobre o arquivo),
 * produto, logo e texto. Nada declarado pelo designer entra aqui — só o que o DOM renderizado mostrou.
 */
export function designEvidence(checks, inventory) {
  const probe = (checks?.probes ?? [])[0] ?? {};
  const problems = (checks?.screens?.[0]?.problems ?? checks?.problems ?? []).map(String);
  const images = probe.images ?? [];
  const screens = [];
  for (const item of inventory.captures) {
    const shown = images.filter((image) => image.src === item.file).sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h)[0];
    if (!shown) continue;
    // A parte que APARECE no quadro (08/12/2026, PBC-036: o <img> inteiro passava do quadro e a paleta acusava falta de
    // fundo da marca); render antigo sem `visible` segue com a caixa inteira.
    const visible = shown.visible && shown.visible.w > 0 && shown.visible.h > 0 ? shown.visible : shown.box;
    screens.push({ captureId: item.id, key: item.key, rect: visible, scale: shown.upscale, devicePixelRatio: item.devicePixelRatio ?? 1, feature: item.feature, sourceRegion: { x: 0, y: 0, w: shown.natural?.w ?? item.width, h: shown.natural?.h ?? item.height } });
  }
  // O MAIOR produto mostrado (foto oficial ou recorte comprovado dela) — antes valia o primeiro da lista, e a miniatura
  // da P1 escondia o close em tela cheia.
  const productShown = inventory.products.map((item) => ({ item, image: images.filter((image) => image.src === item.file).sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h)[0] }))
    .filter((entry) => entry.image).sort((a, b) => b.image.box.w * b.image.box.h - a.image.box.w * a.image.box.h)[0];
  const logoFiles = new Set(inventory.logos.map((item) => item.file));
  const logoImage = images.find((image) => logoFiles.has(image.src));
  const logoProblems = problems.filter((item) => /logo/i.test(item));
  const overflow = problems.some((item) => /cortado/i.test(item) && !/logo/i.test(item));
  const margin = problems.some((item) => /borda|fora do quadro/i.test(item) && !/logo/i.test(item));
  // Texto real da captura coberto (medido pela máscara do render) tem código próprio no Gate — não é texto ilegível da peça.
  const captureCovered = problems.filter((item) => /^texto real da captura coberto/i.test(item));
  const issues = problems.filter((item) => !/logo/i.test(item) && !/cortado|borda|fora do quadro/i.test(item) && !captureCovered.includes(item));
  return {
    screens,
    ...(productShown ? { product: { coverage: Math.round(((productShown.image.box.w * productShown.image.box.h) / (1080 * 1350)) * 1000) / 1000, productCode: productShown.item.productCode, variantLabel: productShown.item.variantLabel } } : {}),
    logo: { ok: Boolean(logoImage) && !logoProblems.length, ...(logoImage ? { rect: logoImage.box, file: logoImage.src } : {}), ...(logoProblems.length ? { detail: logoProblems.join("; ") } : {}) },
    text: { overflow, marginOk: !margin, issues, ...(captureCovered.length ? { captureCovered } : {}) },
    ...(checks?.captureText ? { captureText: checks.captureText } : {}),
    texts: (probe.texts ?? []).map((item) => ({ text: item.text, size: item.fontSize, family: item.family, box: item.box })).slice(0, 20),
    // Fotos oficiais que o DOM mostrou (a revisão confere a fidelidade de cada uma contra a miniatura do catálogo).
    productsShown: [...new Set(inventory.products.filter((item) => images.some((image) => image.src === item.file)).map((item) => item.id))],
    // Colisões que a medição não decide sozinha (imagem com transparência) e as declaradas intencionais pelo designer:
    // vão à revisão visual — a primeira para confirmar, a segunda para julgar se está bem resolvida.
    overlaps: { toConfirm: (checks?.screens?.[0]?.toConfirm ?? []).map(String).slice(0, 8), intentional: (checks?.screens?.[0]?.intentional ?? []).map(String).slice(0, 8) },
    problems,
  };
}

/**
 * Copia para o kit só o que o designer pode devolver, de `from` (pasta de retorno ou cópia de trabalho). Recusa link
 * simbólico, arquivo especial, caminho/nome fora do permitido, ativo oficial, imagem inválida, SVG/CSS/código perigoso,
 * credencial e excesso de tamanho/quantidade. Arquivo idêntico ao do kit é ignorado (cópia de trabalho inteira).
 * Devolve { adopted, rejected: [{ file, reason }] }.
 */
export async function adoptReturn(from, kit, { secrets = [], limits = RETURN_LIMITS, dryRun = false } = {}) {
  const adopted = [];
  const rejected = [];
  const accepted = [];
  let total = 0;
  let seen = 0;
  const walk = async (dir, prefix = "", depth = 0) => {
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const rel = `${prefix}${entry.name}`;
      if (entry.isSymbolicLink()) { rejected.push({ file: rel, reason: "link simbólico" }); continue; }
      if (entry.isDirectory()) {
        if (depth < 4 && SAFE_NAME.test(entry.name) && !["fonts", "node_modules", "out", ".git"].includes(entry.name)) await walk(join(dir, entry.name), `${rel}/`, depth + 1);
        continue;
      }
      if (!entry.isFile()) { rejected.push({ file: rel, reason: "arquivo especial" }); continue; }
      if (!/^(src|public)\//.test(rel)) continue; // render.mjs, inventario.json etc.: do motor, nunca do retorno
      seen += 1;
      if (seen > limits.files * 4) break;
      const path = join(dir, entry.name);
      const info = await lstat(path);
      if (!info.isFile()) { rejected.push({ file: rel, reason: "não é arquivo regular" }); continue; }
      if (info.size > limits.fileBytes) { rejected.push({ file: rel, reason: `arquivo grande demais (${Math.round(info.size / 1048576)} MB)` }); continue; }
      const bytes = await readFile(path);
      const current = await readFile(join(kit, ...rel.split("/"))).catch(() => undefined);
      if (current && current.equals(bytes)) continue; // inalterado
      if (/^src\/(texto\.json|brief\.(json|ts)|index\.tsx)$/.test(rel)) { rejected.push({ file: rel, reason: "arquivo protegido (texto aprovado, briefing ou raiz de medição)" }); continue; }
      const problem = returnFileProblem(rel, bytes, { secrets });
      if (problem) { rejected.push({ file: rel, reason: problem }); continue; }
      if (accepted.length >= limits.files) { rejected.push({ file: rel, reason: `mais de ${limits.files} arquivos` }); continue; }
      if (total + bytes.length > limits.totalBytes) { rejected.push({ file: rel, reason: `retorno acima de ${Math.round(limits.totalBytes / 1048576)} MB` }); continue; }
      total += bytes.length;
      accepted.push({ rel, bytes });
    }
  };
  await walk(from);
  if (dryRun) return { adopted: accepted.map((item) => item.rel), rejected };
  for (const { rel, bytes } of accepted) {
    await mkdir(join(kit, ...rel.split("/").slice(0, -1)), { recursive: true });
    await writeFile(join(kit, ...rel.split("/")), bytes);
    adopted.push(rel);
  }
  return { adopted, rejected };
}

/** Arquivos do motor no kit que o render usa e o designer nunca altera (código de medição, briefing, texto aprovado). */
const PROTECTED_CODE = ["render-art.mjs", "src/index.tsx", "src/brief.json", "src/brief.ts", "src/texto.json"];
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** Fotografia do que é protegido no kit (bytes do código e hash dos ativos oficiais), logo depois do preparo. */
export async function snapshotProtected(kit) {
  const code = {};
  for (const rel of PROTECTED_CODE) code[rel] = await readFile(join(kit, ...rel.split("/"))).catch(() => undefined);
  const assets = {};
  for (const file of await readdir(join(kit, "public")).catch(() => [])) {
    if (OFFICIAL_PUBLIC.test(`public/${file}`) && !file.startsWith("_")) assets[file] = sha(await readFile(join(kit, "public", file)));
  }
  return { code, assets };
}

/**
 * Antes de TODO render do piloto: devolve ao kit o código protegido exatamente como no preparo e confere os ativos oficiais.
 * Ativo oficial alterado = erro (a rodada falha; nunca se renderiza com logo, tela ou produto trocado).
 */
export async function restoreProtected(kit, snapshot) {
  const restored = [];
  for (const [rel, bytes] of Object.entries(snapshot.code)) {
    if (!bytes) continue;
    const path = join(kit, ...rel.split("/"));
    const current = await readFile(path).catch(() => undefined);
    if (current && current.equals(bytes)) continue;
    await writeFile(path, bytes);
    restored.push(rel);
  }
  const altered = [];
  for (const [file, digest] of Object.entries(snapshot.assets)) {
    const current = await readFile(join(kit, "public", file)).catch(() => undefined);
    if (!current || sha(current) !== digest) altered.push(file);
  }
  if (altered.length) throw new Error(`ativo oficial alterado no kit: ${altered.join(", ")}`);
  return restored;
}

/**
 * RASTRO DA SESSÃO DO DESIGNER (07/12/2026, item de eficiência): a partir do stream-json do Claude Code — turnos, contexto
 * por turno (entrada nova + cache lido + cache gravado), ferramentas usadas, arquivos lidos mais de uma vez, imagens
 * abertas e renders. Mede onde o consumo vai; não muda nada na sessão.
 */
export function designerTrace(stdout) {
  const turns = new Map();
  const tools = {};
  const reads = {};
  let renders = 0;
  let thinkingEstimate = 0;
  let result;
  for (const line of String(stdout ?? "").split("\n")) {
    if (!line.startsWith("{")) continue;
    let event; try { event = JSON.parse(line); } catch { continue; }
    if (event.type === "result") { result = event; continue; }
    if (event.type === "system" && event.subtype === "thinking_tokens") { thinkingEstimate = Math.max(thinkingEstimate, Number(event.estimated_tokens ?? 0)); continue; }
    if (event.type !== "assistant" || !event.message) continue;
    const id = event.message.id ?? `t${turns.size}`;
    const usage = event.message.usage ?? {};
    const turn = turns.get(id) ?? { newInput: 0, cacheRead: 0, cacheWrite: 0, tools: [] };
    turn.newInput = Number(usage.input_tokens ?? turn.newInput);
    turn.cacheRead = Number(usage.cache_read_input_tokens ?? turn.cacheRead);
    turn.cacheWrite = Number(usage.cache_creation_input_tokens ?? turn.cacheWrite);
    for (const block of event.message.content ?? []) {
      if (block.type !== "tool_use") continue;
      tools[block.name] = (tools[block.name] ?? 0) + 1;
      turn.tools.push(block.name);
      const file = block.input?.file_path ?? block.input?.path;
      if (block.name === "Read" && file) reads[file] = (reads[file] ?? 0) + 1;
      if (block.name === "Bash" && /render/i.test(String(block.input?.command ?? ""))) renders += 1;
    }
    turns.set(id, turn);
  }
  const perTurn = [...turns.values()].map((turn) => ({ context: turn.newInput + turn.cacheRead + turn.cacheWrite, newInput: turn.newInput, cacheRead: turn.cacheRead, cacheWrite: turn.cacheWrite, tools: turn.tools }));
  const images = Object.keys(reads).filter((file) => /\.(png|jpe?g|webp)$/i.test(file));
  return {
    turns: perTurn.length, tools, renders,
    reads: Object.keys(reads).length, repeatedReads: Object.entries(reads).filter(([, count]) => count > 1).map(([file, count]) => ({ file: file.replace(/^.*[\\/](src|public|out)[\\/]/, "$1/"), count })),
    imagesOpened: images.reduce((sum, file) => sum + reads[file], 0),
    contextFirst: perTurn[0]?.context ?? null, contextLast: perTurn.at(-1)?.context ?? null, contextMax: perTurn.reduce((max, turn) => Math.max(max, turn.context), 0) || null,
    thinkingEstimate: thinkingEstimate || null,
    result: result ? { subtype: result.subtype, isError: Boolean(result.is_error), numTurns: result.num_turns ?? null, durationMs: result.duration_ms ?? null, usage: result.usage ?? null, modelUsage: result.modelUsage ?? null } : null,
    perTurn: perTurn.slice(0, 60),
  };
}

// ------------------------------------------------------------------------------------------------ fonte do design (refação)

/** Arquivos do DESIGNER no kit: o código (src/art/**) e as imagens que ele preparou em public/ (nunca oficiais nem _*). */
export async function copyDesignFiles(kit, dest) {
  const files = [];
  await rm(dest, { recursive: true, force: true });
  const walk = async (dir, rel) => {
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const next = `${rel}/${entry.name}`;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) { if (rel.startsWith("src/art") && SAFE_NAME.test(entry.name)) await walk(join(dir, entry.name), next); continue; }
      if (!entry.isFile() || !RETURN_FILES.test(next) || OFFICIAL_PUBLIC.test(next)) continue;
      await mkdir(join(dest, ...next.split("/").slice(0, -1)), { recursive: true });
      await copyFile(join(dir, entry.name), join(dest, ...next.split("/")));
      files.push(next);
    }
  };
  await walk(join(kit, "src", "art"), "src/art");
  await walk(join(kit, "public"), "public");
  return files;
}

const KEY_PART = /^[\w.-]{1,80}$/;
/** Chave da fonte guardada: <workspace>/<pauta>/<hash do código> — só caracteres seguros (vira caminho no disco). */
export function designSourceKey({ workspaceId, ideaId, digest }) {
  const parts = [workspaceId, ideaId, String(digest ?? "").slice(0, 16)].map((part) => String(part ?? "").replace(/[^\w.-]+/g, "-").slice(0, 80));
  if (parts.some((part) => !KEY_PART.test(part) || part === "." || part === "..")) throw new Error("chave da fonte do design inválida");
  return parts.join("/");
}

/**
 * Guarda a fonte da versão USADA (código + imagens do designer + meta) em <base>/<chave>, para a refação partir dela.
 * Mantém as 4 mais recentes por pauta. Devolve { key, files }.
 */
export async function saveDesignSource({ from, base, workspaceId, ideaId, meta = {} }) {
  const hash = createHash("sha256");
  const files = [];
  const collect = async (dir, rel) => {
    for (const entry of (await readdir(dir, { withFileTypes: true }).catch(() => [])).sort((a, b) => a.name.localeCompare(b.name))) {
      const next = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await collect(join(dir, entry.name), next);
      else if (entry.isFile()) { hash.update(next).update(await readFile(join(dir, entry.name))); files.push(next); }
    }
  };
  await collect(from, "");
  if (!files.some((file) => file.startsWith("src/art/"))) throw new Error("sem código do designer para guardar");
  const key = designSourceKey({ workspaceId, ideaId, digest: hash.digest("hex") });
  const dest = join(base, ...key.split("/"));
  await rm(dest, { recursive: true, force: true });
  await mkdir(dest, { recursive: true });
  await cp(from, dest, { recursive: true });
  await writeFile(join(dest, "meta.json"), JSON.stringify({ ...meta, files, savedAt: new Date().toISOString() }, null, 1));
  // Poda: as 4 fontes mais recentes desta pauta.
  const ideaDir = join(dest, "..");
  const entries = [];
  for (const name of await readdir(ideaDir).catch(() => [])) {
    const info = await lstat(join(ideaDir, name)).catch(() => undefined);
    if (info?.isDirectory()) entries.push({ name, at: info.mtimeMs });
  }
  for (const old of entries.sort((a, b) => b.at - a.at).slice(4)) await rm(join(ideaDir, old.name), { recursive: true, force: true });
  return { key, files };
}

/**
 * Carrega no kit a fonte guardada (refação): passa pela MESMA adoção segura do retorno do designer. Devolve
 * { found, adopted, rejected, meta }.
 */
export async function loadDesignSource({ base, key, kit }) {
  const parts = String(key ?? "").split("/");
  if (parts.length !== 3 || parts.some((part) => !KEY_PART.test(part) || part === "." || part === "..")) return { found: false, adopted: [], rejected: [{ file: String(key).slice(0, 80), reason: "chave inválida" }] };
  const dir = join(base, ...parts);
  if (!existsSync(join(dir, "meta.json"))) return { found: false, adopted: [], rejected: [] };
  const meta = JSON.parse(await readFile(join(dir, "meta.json"), "utf8").catch(() => "{}"));
  const { adopted, rejected } = await adoptReturn(dir, kit);
  return { found: true, adopted, rejected, meta };
}

/** Texto aprovado que o designer manteve (texto.json do retorno) — palavras iguais às do Diretor? */
export function keptApprovedText(approved, returned) {
  const norm = (text) => String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9%$,.]+/g, " ").trim();
  return ["headline", "support", "cta"].every((key) => norm(approved?.[key]) === norm(returned?.[key] ?? approved?.[key]));
}

// ------------------------------------------------------------------------------------------------ peça completa por IA

/** Pedido ao GPT Image para o anúncio INTEIRO (porta genérica do método D da comparativa). */
export function fullAdPrompt({ pkgText, brandName, inventory, fixes = [], previous = false }) {
  return list([
    `Você é o DIRETOR DE ARTE de uma grande agência e vai produzir, com a ferramenta nativa de geração de imagem, UM anúncio de feed (4:5) COMPLETO para ${brandName}: imagem, luz, composição, elementos gráficos e a TIPOGRAFIA com o texto aprovado.`,
    pkgText,
    `AUTONOMIA: a cena, a linguagem visual, a composição, a tipografia e o uso das cores são decisão sua. Publicidade de alto nível que vende, não apresentação de software, slide ou template.`,
    `IMAGENS ANEXAS (na ordem): ${[...inventory.captures.map((item) => `${item.file} (tela real: ${item.label ?? item.key})`), ...inventory.products.map((item) => `${item.file} (foto oficial do produto)`), "logo oficial (só para conhecer a marca — NÃO desenhe logotipo)", ...inventory.references.map((item) => `${item.file} (referência de excelência — não copiar)`)].join(" | ")}${previous ? " | por último: a sua versão anterior" : ""}.`,
    `FORMATO: a peça final é 4:5 (1080×1350). Gere em 4:5 se a ferramenta permitir; em retrato 2:3, mantenha texto, produto e rostos dentro da faixa 4:5 com margem de segurança (o motor enquadra pelo texto lido, sem corte central às cegas) e diga em frame_offset a parte preferida (0 topo, 0.5 centro, 1 base).`,
    `INTEGRAÇÃO: a peça é uma criação só — o texto vive na imagem (relação com o assunto, a luz e a profundidade), não é uma legenda posta na área vazia.`,
    `TEXTO NA IMAGEM: escreva SÓ o texto aprovado, com ortografia e acentos corretos, tipografia profissional e legível no celular; nenhuma outra palavra.`,
    `ATIVOS OFICIAIS APLICADOS DEPOIS, COM FIDELIDADE: (1) LOGO — não desenhe logotipo; escolha um canto (logo_corner) e deixe ali uma área limpa (~24% da largura × 10% da altura) — o sistema aplica o arquivo oficial na versão adequada ao fundo. (2) TELA REAL (opcional) — se a ideia mostrar o produto digital, NÃO desenhe interface: deixe um espaço (tela de aparelho, janela, quadro) e declare em screen_insert.use=true o retângulo box (frações 0..1 do quadro FINAL 4:5), a captura (material = nome do arquivo) e o recorte crop (frações 0..1 da captura, mesma proporção do box); o sistema cola ali a captura real, exata. Sem tela: use=false.`,
    fixes.length ? `CORREÇÃO DESTA RODADA (revisão da versão anterior): ${fixes.slice(0, 8).join(" | ")} — corrija sem perder o que estava bom.` : "",
    `Gere UMA imagem. Não leia arquivos nem habilidades antes. Responda JSON: concept, copy (o texto exato da imagem), image (caminho absoluto da imagem gerada), logo_corner, screen_insert, frame_offset (0..1), decisions.`,
  ]);
}

/**
 * PEÇA COMPLETA PELA API DIRETA — DIREÇÃO PUBLICITÁRIA, NÃO DIAGRAMAÇÃO (09/12/2026, prova CMKV-030 de 08/12).
 * Antes: um diretor de arte separado (2ª chamada, US$ 0,19) recebia o pacote com a INTENÇÃO de layout do compositor e
 * escrevia ao GPT Image posições, hex e "preserve os pixels de P1" — a foto de catálogo saiu colada numa capa (arte 5,0).
 * Agora: o Diretor Criativo escreve a direção na MESMA chamada do conceito (fullAdDirectorLines + schema `full_ad`); esta
 * função só existe para as rodadas de CORREÇÃO e a REFAÇÃO (onde há crítica nova a incorporar). Em todos os casos o motor
 * monta o pedido final (fullAdImageRequest): direção limpa de coordenadas + requisitos fixos (texto exato, área do logo,
 * fidelidade do produto, formato), sem que o raciocínio precise repeti-los.
 */
export function fullAdDirectorPrompt({ pkgText, brandName, inventory, fixes = [], previous = false, prior, screenLines = [] }) {
  const products = inventory.products.map((item) => item.key ?? item.file);
  return list([
    `Você é o DIRETOR DE ARTE de uma grande agência. Vai dirigir UM anúncio de feed COMPLETO para ${brandName}, que será GERADO por um modelo de imagem (GPT Image) a partir da DIREÇÃO PUBLICITÁRIA que você escrever.`,
    pkgText,
    prior?.image_prompt ? `DIREÇÃO DA VERSÃO ANTERIOR (base desta correção): ${String(prior.image_prompt).slice(0, 2500)}` : "",
    ...fullAdRuleLines({ products, captures: inventory.captures.map((item) => item.key ?? item.file) }),
    // TELA REAL NA CORREÇÃO/REFAÇÃO (09/12/2026): o mesmo tamanho, legibilidade e conteúdo medidos que o Diretor recebeu.
    ...screenLines,
    `IMAGENS ANEXAS A VOCÊ (na ordem): ${[...inventory.captures.map((item) => `${item.file} (tela real: ${item.label ?? item.key})`), ...inventory.products.map((item) => `${item.file} (foto oficial do produto)`), "logo oficial (só para conhecer a marca)", ...inventory.references.map((item) => `${item.file} (referência de excelência — nível, não modelo)`)].join(" | ")}${previous ? " | por último: a versão anterior" : ""}.`,
    fixes.length ? `CORREÇÃO DESTA RODADA (revisão da versão anterior): ${fixes.slice(0, 8).join(" | ")} — a direção corrige isso sem perder o que estava bom.` : "",
    `Não leia arquivos nem habilidades. Responda JSON: concept, copy (o texto exato), image_prompt (a direção publicitária), references, logo_corner, screen_insert, frame_offset (0..1), decisions.`,
  ]);
}

/** Regra genérica de fidelidade de PRODUTO FÍSICO quando o gerador fotografa o produto de novo (qualquer segmento). */
export const PRODUCT_REFERENCE_RULE = "Essas fotos são REFERÊNCIA DE FIDELIDADE, não imagem a ser colada: o gerador cria uma fotografia publicitária NOVA (cena, pose, luz, ângulo e enquadramento próprios) em que o PRODUTO é o mesmo — desenho/estampa, cores, modelagem/formato, materiais, acabamento e detalhes relevantes iguais aos da foto. Não peça para preservar os pixels, o fundo ou o enquadramento da foto de catálogo; não invente outro modelo, cor ou estampa. Interfaces, telas reais, documentos e logotipos continuam intocáveis: entram depois pelo arquivo, nunca redesenhados.";

/** As regras da direção da peça completa (as mesmas para o Diretor unificado e para a correção). */
function fullAdRuleLines({ products = [], captures = [] }) {
  return [
    `image_prompt = a DIREÇÃO PUBLICITÁRIA para o gerador (português ou inglês, até ~2.500 caracteres): a ideia visual, o assunto e a ação, a cena, a atmosfera, a luz e a linguagem fotográfica, as cores pelo NOME e o clima da marca, o estilo da tipografia e o acabamento — e COMO o texto vive na imagem (a relação dele com o assunto, a luz e a profundidade da cena; o que conduz o olhar até o título e a chamada): a peça é uma criação só, não uma foto com texto posto na área vazia. É direção de agência, não diagramação: NADA de coordenadas, caixas, percentuais, pixels, grades ou posições exatas — a fotografia, a composição, o enquadramento, a tipografia e o acabamento ficam com o gerador, que trabalha melhor com intenção do que com medidas. O motor acrescenta sozinho o TEXTO EXATO aprovado, a área livre do logo, a regra de fidelidade do produto e o formato: não gaste palavras repetindo isso. Descreva a cena com a hierarquia do conceito (o assunto principal e o que o acompanha): cada objeto citado é um objeto que o gerador desenha — cite os que ajudam a entender ou a desejar, não um inventário de acessórios.`,
    products.length ? `references = as fotos oficiais que o gerador recebe (entre ${products.join(", ")}): só as que mostram o produto desta peça, até 3, a principal primeiro. ${PRODUCT_REFERENCE_RULE}` : `references = [] (não há foto oficial de produto).`,
    `TEXTO: tudo o que estiver escrito na imagem é o que você declarou no copy (título, apoio, chamada e os complementares em extras — selo, chamada secundária, elemento tipográfico, rótulos). Na direção, cite entre aspas só esses textos; frase que pede um texto fora do copy é retirada do pedido antes da geração (estampa do produto e tela real vêm do arquivo).`,
    `logo_corner = o canto que fica calmo para o logo oficial (aplicado depois pelo arquivo; se o texto ocupar esse canto, o motor usa outro canto livre). frame_offset = só vale se o gerador não puder entregar o formato final 4:5: a parte preferida do quadro (0 topo, 0.5 centro, 1 base) — o motor enquadra pelo texto lido, nunca cortando o essencial. logo_presence = o peso do logo na composição, pela relação com o título e o resto da peça: "discreta" (assinatura pequena), "padrao" ou "destaque" (a marca é parte forte da mensagem). logo_ground = o tom do fundo calmo que a cena deixa nesse canto para a versão oficial contrastar (principal sobre fundo claro; negativa, quando a marca tem, sobre fundo escuro): "claro", "escuro" ou "livre" (o canto natural da cena já serve). O motor mede o lugar e a versão na imagem pronta — sem placa nem caixa.`,
    captures.length ? `screen_insert: só se a ideia mostrar a tela real — use=true com box (frações 0..1 do quadro final 4:5), material (${captures.join(", ")}), crop (frações da captura, mesma proporção do box), radius, purpose e essential. purpose = a FINALIDADE da tela nesta peça, pela intenção comercial (não por palavra da pauta): "demonstracao" quando a tela mostra a aparência e a experiência do produto (o público vê como fica — fotos, cards e o desenho da página fazem parte; o texto secundário pode ficar pequeno, como demonstração) ou "prova" quando a mensagem afirma uma função que só a tela comprova e que precisa ser LIDA (a mesma decisão do featureIsArgument). essential = as frases da captura que precisam ser lidas, copiadas do CONTEÚDO DAS TELAS: na demonstração, uma prova curta de relance (o título da seção ou um rótulo), nunca um parágrafo; na prova, até 3 frases da função (título, frase do benefício, botão). O motor localiza cada uma na captura e as mantém INTEIRAS e LEGÍVEIS, sem partir frase, botão nem foto; frase que a captura não mostra para a peça antes de gastar. A largura da tela na peça (box.w × 1080 px) decide quanto da captura cabe legível (TAMANHO E LEGIBILIDADE DAS TELAS): página de computador inteira só numa tela grande; tela menor = trecho menor, centrado no essencial. A captura real é colada ali, exata (o motor ajusta o trecho ao tamanho real da tela desenhada sem cortar frase nem botão), e a direção pede só uma tela apagada/lisa nesse lugar. Sem tela: use=false (zeros, purpose "demonstracao", essential []).` : `screen_insert.use = false (zeros, purpose "demonstracao", essential []).`,
    `O título da pauta ("Pauta: …") é rótulo interno de organização, e as sugestões de composição e de direção visual da pauta são opcionais: nenhum dos dois decide o conceito, a cena nem o texto da peça.`,
  ];
}

/**
 * Linhas do pedido ao DIRETOR CRIATIVO quando a peça completa está entre as estratégias oferecidas: ele devolve `full_ad`
 * na mesma resposta do conceito e do texto (elimina a 2ª chamada). `exclusive`: só esta estratégia na execução.
 */
export function fullAdDirectorLines({ products = [], captures = [], exclusive = false } = {}) {
  return [
    `PEÇA COMPLETA PELO GERADOR DE IMAGEM (peca_completa_ia)${exclusive ? " — a estratégia desta execução" : ""}: ${exclusive ? "preencha" : "se for a sua escolha, preencha"} full_ad NESTA resposta, com o conceito e o texto que você aprovou (não haverá outra chamada de direção de arte)${exclusive ? "" : "; em outra estratégia, full_ad = null"}. Campos de full_ad:`,
    ...fullAdRuleLines({ products, captures }).map((line) => `- ${line}`),
    // 09/12/2026 (PBC-036b): a direção herdava a pilha das caixas do layout (título no céu do topo, chamada no rodapé).
    // Exclusiva (09/12/2026): não há layout na resposta — a frase sobre ele sai.
    `- A composição da peça completa nasce do CONCEITO, nesta direção: onde e como o texto vive na cena é decisão da ideia (escala, relação com o assunto, luz, profundidade, superfícies da própria cena).${exclusive ? "" : " O layout em px que você devolve depois serve só ao compositor — não o use como rascunho desta direção."}`,
  ];
}

const fullAdField = () => ({
  type: "object", additionalProperties: false, required: ["image_prompt", "references", "logo_corner", "logo_presence", "logo_ground", "frame_offset", "screen_insert"],
  properties: {
    image_prompt: { type: "string" }, references: { type: "array", items: { type: "string" } },
    logo_corner: { type: "string", enum: ["top_left", "top_right", "bottom_left", "bottom_right"] }, logo_presence: { type: "string", enum: LOGO_PRESENCES }, logo_ground: { type: "string", enum: LOGO_GROUNDS }, frame_offset: { type: "number" },
    screen_insert: { type: "object", additionalProperties: false, required: ["use", "material", "crop", "box", "radius", "purpose", "essential"], properties: { use: { type: "boolean" }, material: { type: "string" }, crop: fraction, box: fraction, radius: { type: "integer" }, purpose: { type: "string", enum: ["demonstracao", "prova"] }, essential: { type: "array", items: { type: "string" } } } },
  },
});

/** Schema do Diretor com `full_ad` (cópia) quando a peça completa é oferecida; obrigatório quando exclusiva, senão anulável. */
/**
 * ORDEM DA DECISÃO (09/12/2026, PBC-036b): o Diretor escrevia o layout em px (caixas do compositor, título no alto, chamada
 * no rodapé) ANTES de escolher a estratégia e de escrever a direção da peça completa — e a direção ao gerador herdava a
 * pilha ("the upper area is calm dark sky where the headline lives"). A resposta é gerada na ordem do schema: estratégia e
 * full_ad vêm logo depois do texto, antes do layout. Só a ordem muda (mesmos campos, mesmas regras).
 */
export function decisionFirst(properties) {
  if (!properties?.layout || (!properties.strategy && !properties.full_ad)) return properties;
  const out = {};
  for (const [key, value] of Object.entries(properties)) {
    if (key === "strategy" || key === "full_ad") continue;
    if (key === "layout") { if (properties.strategy) out.strategy = properties.strategy; if (properties.full_ad) out.full_ad = properties.full_ad; }
    out[key] = value;
  }
  return out;
}

export function withFullAd(schema, offered = [], { exclusive = false } = {}) {
  if (!schema || !offered.includes("peca_completa_ia")) return schema;
  const copy = structuredClone(schema);
  copy.properties = { ...(copy.properties ?? {}), full_ad: exclusive ? fullAdField() : { anyOf: [fullAdField(), { type: "null" }] } };
  copy.required = [...new Set([...(copy.required ?? []), "full_ad"])];
  copy.properties = decisionFirst(copy.properties);
  return copy;
}

// Especificação de diagramação herdada do compositor (não é direção de arte): sai do pedido ao gerador.
const LAYOUT_SPEC = [
  /\b\d{1,3}(?:[.,]\d+)?\s?%/, /\b\d{2,4}\s?px\b/i, /\b[xywh]\s*[=:]\s*-?\d*[.,]?\d+/i, /\b(?:coordenad\w*|bounding[ -]box|caixa (?:de|do|da) (?:texto|layout|t[ií]tulo)|grid de|grade de|margem de \d)/i,
  /\b(?:top|left|width|height)\s*[:=]\s*\d/i, /\bframe_offset\b|\blogo_corner\b|\bscreen_insert\b/i,
  /\b\d{3,4}\s?[×x]\s?\d{3,4}\b/, /\bposi[çc][õo]es (?:a seguir|indicadas)\b|\bcaixa indicada\b/i,
];
// "Preserve os pixels da foto" (prova CMKV-030): o gerador colou a foto de catálogo em vez de fotografar o produto.
const PIXEL_COPY = /\b(?:preserv\w*|mantenha|manter|keep|reproduz\w*|copie|copy)\b[^.;\n]{0,40}\b(?:pixels?|pixel[- ]perfect|a mesma foto|the same photo|foto (?:original|do cat[aá]logo) (?:inteira|intacta|sem altera\w*))/i;
// A mesma ordem em outras palavras (pedido gravado da CMKV-030): "use o próprio arquivo oficial como conteúdo, por recorte",
// "não aplique filtro/luz à foto", "não reconstrua a modelo" — tudo pede a foto de catálogo colada, não uma foto nova.
const CATALOG_COPY = [
  /\b(?:use|usar|aproveite|utilize)\b[^.;\n]{0,40}\b(?:arquivo|foto|imagem)\b[^.;\n]{0,30}\b(?:como conte[úu]do|por recorte|recortad\w*|colad\w*)/i,
  /\brecorte (?:proporcional )?da (?:regi[ãa]o|foto|imagem)\b/i,
  /\bn[ãa]o (?:reconstrua|redesenhe|recrie|refotografe)\b[^.;\n]{0,40}\b(?:modelo|foto|pessoa)/i,
  /\bn[ãa]o aplique\b[^.;\n]{0,80}\s(?:[àa]|na|sobre a) foto\b/i,
];

/**
 * INSTRUÇÃO INTERNA ≠ TEXTO PUBLICITÁRIO (10/12/2026, prova CMKV-030: a sugestão da pauta "escreva Edição de demonstração"
 * virou o apoio da peça). Expressões do funcionamento do motor/organização — demonstração, dados fictícios, material de
 * referência, amostra autorizada, uso interno, só aprovação — nunca entram sozinhas na peça. Aviso legal NECESSÁRIO ao
 * consumidor (simulação, imagem ilustrativa, condição comercial) não está aqui e continua; e o que a pauta EXIGE
 * literalmente (texto obrigatório) é sempre mantido. Mesma lista em src/application/creative-engine/advertising-copy.ts
 * (conferido por teste). Texto normalizado: minúsculo, sem acento.
 */
const INTERNAL_NOTICE = [
  /\bedicao de demonstracao\b/,
  /\bdados de demonstracao\b/,
  /\b(?:dados|informacoes|nomes|numeros|valores|precos) fictici\w*/,
  /\bmaterial de referencia\b/,
  /\bamostra (?:autorizada|interna)\b/,
  /\b(?:para )?uso interno\b|\bmaterial interno\b/,
  /\bsomente (?:para )?aprovacao\b|\bnao publicar\b/,
  /\b(?:peca|publicacao|post) de teste\b/,
  /\bplaceholder\b|\blorem ipsum\b/,
];
export const INTERNAL_NOTICE_PATTERNS = INTERNAL_NOTICE.map((pattern) => pattern.source);
const plainNotice = (text) => String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ");
/** O trecho fala do funcionamento interno (e não é um texto que a pauta exige literalmente)? */
export function internalNotice(text, requiredTexts = []) {
  const plain = plainNotice(text);
  if (!INTERNAL_NOTICE.some((pattern) => pattern.test(plain))) return false;
  return !requiredTexts.some((required) => plainNotice(required).trim() && plain.includes(plainNotice(required).trim()));
}

/**
 * TEXTO DECLARADO × TEXTO PEDIDO AO GERADOR (11/12/2026, prova CMKV-030b: a direção pedia um selo "COLEÇÃO 01" fora do texto
 * aprovado; o gerador desenhou e o Gate reprovou DEPOIS do gasto). Todo texto visível da peça é declarado no copy (título,
 * apoio, chamada e os complementares em `extras`). Antes de gastar, a direção é conferida: cada trecho ENTRE ASPAS é um texto
 * declarado (ou parte dele), o exigido pela pauta, ou uma MENÇÃO ao que vem do arquivo (nome da marca, produto/estampa, tela
 * real) — senão a frase que pede aquele texto sai do pedido e fica registrada. Proibições ("não escreva 'X'") ficam.
 */
const plainText = (text) => String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const QUOTED = /["“”«»]([^"“”«»\n]{1,120})["“”«»]|(?<!\p{L})['‘’]([^'‘’\n]{1,80})['‘’](?!\p{L})/gu;
// Proibição explícita ("não escreva 'X'", "never write 'X'") — "no" fica de fora (é "em o" em português: "no estilo").
const NEGATED = /(?<!\p{L})(?:n[ãa]o|nunca|sem|nenhum\w*|evite|jamais|proib\w*|never|without|avoid|don'?t|do not)(?!\p{L})/iu;
/** Os textos visíveis declarados pelo copy, com o papel de cada um (título, apoio, chamada, complementares). */
export function declaredTexts(copy = {}) {
  return [
    ...(copy.headline ? [{ role: "título", text: copy.headline }] : []),
    ...(copy.support ? [{ role: "apoio", text: copy.support }] : []),
    ...(copy.cta ? [{ role: "chamada", text: copy.cta }] : []),
    // Lista de rótulos (PBC-036b): cada rótulo é um texto declarado por si — vai ao pedido e é conferido um a um.
    ...extraEntries(copy.extras).map((item) => ({ role: item.role, text: item.text, extra: true, ...(item.essential ? { essential: true } : {}) })),
  ];
}
// A frase fala de TEXTO na imagem (o trecho entre aspas é algo a escrever, não uma cor ou um clima citado).
const TEXT_CUE = /(?<!\p{L})(?:text\w*|t[íi]tulo|subt[íi]tulo|selo|carimbo|escri\w*|escreva|palavr\w*|frase|letreiro|lettering|letras?|tipogr\w*|legenda|chamada|r[óo]tulo|etiqueta|slogan|manchete|headline|title|label|badge|stamp|says|reads|written|wordmark|n[úu]mero|edi[çc][ãa]o|tag|caption|copy)(?!\p{L})/iu;
// TEXTO ORIGINAL DA ESTAMPA (CMKV-030b, balão 'HAY'): a frase descreve a estampa/arte do produto REPRODUZIDA da foto de
// referência anexa ("a MESMA estampa das fotos de referência … com o balão 'HAY'") — o trecho é do produto real, não texto novo.
const PRINT_SUBJECT = /(?<!\p{L})(?:estampa\w*|print|arte d[aoe]s? (?:camis\w*|pe[çc]a|produto)|desenho d[aoe]s? (?:camis\w*|pe[çc]a|produto|estampa)|r[óo]tulo d[aoe]s? (?:produto|embalagem)|embalagem)(?!\p{L})/iu;
const PRINT_FROM_REFERENCE = /(?<!\p{L})(?:refer[êe]ncia\w*|fotos? oficia\w*|anex\w*|mesm[ao]s?|id[êe]ntic\w*|fi[ée]is|fiel|original|reproduz\w*|igual|iguais|same|identical|reference)(?!\p{L})/iu;
/** A frase descreve o produto real reproduzido da referência (só vale quando há foto oficial anexa). */
export function describesReferencePrint(sentence) {
  const text = String(sentence ?? "");
  return PRINT_SUBJECT.test(text) && PRINT_FROM_REFERENCE.test(text);
}
/**
 * Trechos entre aspas que NÃO são texto declarado, exigido ou menção a ativo real. Com `reproduces` (há foto oficial anexa),
 * o trecho citado ao descrever a estampa reproduzida da referência é texto ORIGINAL da estampa: fica, e vai para `print`.
 * Devolve [{ quote, sentence }].
 */
export function undeclaredQuotes(sentence, { declared = [], mentions = [], reproduces = false, print = null } = {}) {
  const allowed = [...declared, ...mentions].map(plainText).filter(Boolean);
  const found = [];
  const textual = TEXT_CUE.test(String(sentence ?? ""));
  const fromPrint = reproduces && describesReferencePrint(sentence);
  for (const match of String(sentence ?? "").matchAll(QUOTED)) {
    const quote = (match[1] ?? match[2] ?? "").trim();
    const plain = plainText(quote);
    if (!plain || !/[a-z0-9]/.test(plain)) continue;
    // Só é pedido de texto quando a frase fala de texto ou o trecho vem em CAIXA-ALTA/número (letreiro, selo).
    const shouted = /\p{Lu}{2}/u.test(quote) && quote === quote.toUpperCase() || /\d/.test(quote);
    if (!textual && !shouted) continue;
    if (allowed.some((item) => item === plain || item.includes(plain))) continue;
    if (fromPrint) { print?.push({ quote, sentence: String(sentence).trim().slice(0, 300) }); continue; }
    found.push({ quote, sentence: String(sentence).trim().slice(0, 300) });
  }
  return found;
}

/**
 * Limpa a direção escrita pelo raciocínio: frases com coordenadas, caixas, percentuais, pixels ou ordem de colar a foto de
 * catálogo saem (ficam registradas); hex da paleta vira o NOME da cor. Com `declared` (os textos do copy): frase que pede um
 * texto entre aspas fora do declarado também sai (`undeclared`). Determinístico, sem IA. Devolve { text, removed, undeclared }.
 */
export function cleanImageDirection(text, { palette = [], requiredTexts = [], declared, mentions = [], reproduces = false } = {}) {
  const names = new Map(palette.filter((color) => /^#[\da-f]{6}$/i.test(color?.hex ?? "")).map((color) => [color.hex.toLowerCase(), color.name ?? color.role ?? "cor da marca"]));
  const removed = [];
  const undeclared = [];
  const printTexts = [];
  const normalized = [];
  const kept = [];
  for (const block of String(text ?? "").split(/\n+/)) {
    // FRASES SEM PARTIR DENTRO DE ASPAS (09/12/2026, PBC-036c): `"Você escolhe aqui. Compra direto na loja.", com a palavra
    // "direto" em verde-limão` virava duas frases — a 2ª começava na aspa de fechamento do título, o trecho `", com a palavra "`
    // parecia texto novo e a frase saía levando o fim do título e o destaque de cor que o Diretor decidiu.
    const sentences = splitSentences(block);
    const out = [];
    for (let sentence of sentences) {
      // INTENÇÃO PRESERVADA (09/12/2026): frase com MEDIDA (percentual, pixel, coordenada, tamanho) perde só o fragmento de
      // medida — a instrução criativa (cor, destaque, luz, relação entre texto e cena) fica. Antes só a frase que carregava um
      // texto declarado era preservada (PBC-036b); uma decisão de cor como "verde-limão em até 10% da peça" saía inteira.
      // Cópia da foto de catálogo e instrução interna continuam saindo inteiras (não há intenção criativa a preservar).
      if (LAYOUT_SPEC.some((pattern) => pattern.test(sentence)) && !PIXEL_COPY.test(sentence) && !CATALOG_COPY.some((pattern) => pattern.test(sentence)) && !internalNotice(sentence, requiredTexts)) {
        const softened = withoutLayoutFragments(sentence);
        if (softened && !LAYOUT_SPEC.some((pattern) => pattern.test(softened.text))) { normalized.push({ from: sentence.trim().slice(0, 300), to: softened.text.slice(0, 300), removed: softened.removed }); sentence = softened.text; }
      }
      if (LAYOUT_SPEC.some((pattern) => pattern.test(sentence)) || PIXEL_COPY.test(sentence) || CATALOG_COPY.some((pattern) => pattern.test(sentence)) || internalNotice(sentence, requiredTexts)) { removed.push(sentence.trim().slice(0, 300)); continue; }
      if (declared && !NEGATED.test(sentence)) {
        const quotes = undeclaredQuotes(sentence, { declared: [...declared, ...requiredTexts], mentions, reproduces, print: printTexts });
        if (quotes.length) {
          undeclared.push(...quotes);
          // LIMPEZA CIRÚRGICA (09/12/2026, RA-NOVA-2026-040c): a frase que pede um texto não declarado E um texto aprovado
          // (`a linha "<apoio descartado>" e, em seguida, a chamada "<CTA aprovado>" em rótulo rosewood…`) perdia junto o
          // estilo e a relação da chamada aprovada. Agora sai só o trecho do texto não declarado (e a tipografia dele); o
          // resto da frase fica. Frase que só pede texto não declarado continua saindo inteira.
          const trimmed = withoutUndeclaredClauses(sentence, quotes, [...declared, ...requiredTexts, ...mentions]);
          removed.push(sentence.trim().slice(0, 300));
          if (!trimmed) continue;
          normalized.push({ from: sentence.trim().slice(0, 300), to: trimmed.slice(0, 300), removed: quotes.map((item) => item.quote) });
          sentence = trimmed;
        }
      }
      // Hex da paleta vira o NOME da cor; hex fora da paleta sai quando já vem depois de uma palavra ("dourado #C9A227").
      out.push(sentence.replace(/(\p{L})?(\s*)\(?#([\da-f]{6})\)?/giu, (match, letter, space, hex) => {
        const name = names.get(`#${hex.toLowerCase()}`);
        if (name) return `${letter ?? ""}${space || " "}(${name})`;
        return letter ?? match;
      }));
    }
    if (out.length) kept.push(out.join(" "));
  }
  return { text: kept.join("\n").replace(/[ \t]{2,}/g, " ").trim(), removed, undeclared, printTexts, normalized };
}

/**
 * Trechos de uma frase SEM o texto não declarado: a frase é partida nos separadores de oração fora das aspas (vírgula,
 * ponto e vírgula, dois-pontos, travessão); sai o trecho com a citação não declarada e, antes dele, a descrição tipográfica
 * sem citação que só a ele se aplicava ("em letra serifada pequena"). Só vale quando sobra um texto APROVADO na frase —
 * senão undefined (a frase inteira era sobre o texto retirado). Determinístico.
 */
export function withoutUndeclaredClauses(sentence, quotes = [], allowedTexts = []) {
  const text = String(sentence ?? "");
  const allowed = allowedTexts.map(plainText).filter(Boolean);
  const bad = new Set(quotes.map((item) => plainText(item.quote)));
  const quoted = (part) => [...part.matchAll(QUOTED)].map((match) => plainText(match[1] ?? match[2] ?? "")).filter(Boolean);
  const keepsApproved = (part) => quoted(part).some((item) => !bad.has(item) && allowed.some((entry) => entry === item || entry.includes(item)));
  const hasBad = (part) => quoted(part).some((item) => bad.has(item));
  if (!keepsApproved(text)) return undefined;
  const closer = { "\"": "\"", "“": "”", "«": "»" };
  // Percorre fora das aspas: `cut(index)` decide onde partir.
  const walk = (value, cut) => {
    const pieces = [];
    let start = 0, close = null;
    for (let index = 0; index < value.length; index += 1) {
      const char = value[index];
      if (close) {
        if (char !== close && !(close === "”" && char === "\"")) continue;
        close = null;
        const after = cut(value, index, true);
        if (after) { pieces.push({ body: value.slice(start, index + 1), sep: after }); index += after.length; start = index + 1; }
        continue;
      }
      if (closer[char]) { close = closer[char]; continue; }
      const sep = cut(value, index, false);
      if (sep) { pieces.push({ body: value.slice(start, index), sep }); index += sep.length - 1; start = index + 1; }
    }
    pieces.push({ body: value.slice(start), sep: "" });
    return pieces;
  };
  // SUB-FRASES: a citação que termina em pontuação final seguida de maiúscula fecha uma sub-frase (`…: "Montem… publicar."
  // Near the phone, …: "Casal fictício…"`). Sub-frase só com o texto retirado sai inteira (era toda sobre ele).
  const subs = walk(text, (value, index, closing) => (closing && /[.!?]/.test(value[index - 1] ?? "") ? (/^\s+(?=\p{Lu})/u.exec(value.slice(index + 1))?.[0] ?? "") : ""));
  const trimSub = (sub) => {
    if (!hasBad(sub)) return sub;
    if (!keepsApproved(sub)) return "";
    // ORAÇÕES dentro da sub-frase: sai a que tem o texto retirado e, antes dela, a tipografia sem citação que era dele.
    const parts = walk(sub, (value, index, closing) => (closing ? "" : /^(?:\s+e,\s+|,\s+e\s+|[,;:]\s+|\s+[—–]\s+)/.exec(value.slice(index))?.[0] ?? ""));
    const drop = parts.map((part) => hasBad(part.body));
    for (let index = 0; index < parts.length; index += 1) {
      if (!drop[index]) continue;
      for (let back = index - 1; back >= 0 && !drop[back] && !quoted(parts[back].body).length && TEXT_CUE.test(parts[back].body); back -= 1) drop[back] = true;
    }
    const kept = parts.filter((_, index) => !drop[index]);
    return kept.map((part, index) => part.body + (index < kept.length - 1 ? part.sep : "")).join("")
      .replace(/^\s*(?:e\s+|,\s*)?(?:em seguida|depois|logo abaixo|then|and)\s*,\s*/i, "").replace(/\s*,\s*$/, "").trim();
  };
  let out = subs.map((sub) => trimSub(sub.body)).filter(Boolean).join(" ").replace(/\s{2,}/g, " ").trim();
  if (!keepsApproved(out) || hasBad(out) || out.length < 12) return undefined;
  if (!/[.!?]["”»]?$/.test(out)) out = `${out}.`;
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/**
 * Frases de um bloco de texto SEM partir dentro de aspas ("…", “…”, «…»): o ponto final dentro de um título citado não
 * encerra a frase da direção. Aspas desbalanceadas no bloco (citação mal fechada) → separação simples, como antes (uma
 * aspa solta não pode juntar o resto do bloco numa frase só).
 */
export function splitSentences(block) {
  const text = String(block ?? "");
  const simple = () => text.split(/(?<=[.!?;])\s+/).filter((item) => item.trim());
  const straight = (text.match(/"/g) ?? []).length;
  const opens = (text.match(/[“«]/g) ?? []).length, closes = (text.match(/[”»]/g) ?? []).length;
  if (straight % 2 !== 0 || opens !== closes) return simple();
  const out = [];
  let start = 0;
  let close = null;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (close) { if (char === close) close = null; continue; }
    if (char === "\"") { close = "\""; continue; }
    if (char === "“") { close = "”"; continue; }
    if (char === "«") { close = "»"; continue; }
    if (/[.!?;]/.test(char) && /\s/.test(text[index + 1] ?? "")) {
      out.push(text.slice(start, index + 1));
      start = index + 1;
    }
  }
  if (close) return simple();
  out.push(text.slice(start));
  return out.map((item) => item.trim()).filter(Boolean);
}

// Fragmentos de MEDIDA (o que torna a frase diagramação): saem sozinhos e a instrução criativa da frase fica.
const LAYOUT_FRAGMENTS = [
  /\s*\(?(?:about |around |cerca de |aprox\.? )?\b\d{1,3}(?:[.,]\d+)?\s?%(?:\s+(?:of|da|do|de)\s+(?:the\s+)?(?:frame|width|height|canvas|image|quadro|largura|altura|tela|imagem)(?:\s+(?:width|height|largura|altura))?)?\)?/gi,
  /\s*\(?\b\d{2,4}\s?px\b\)?/gi, /\s*\(?\b[xywh]\s*[=:]\s*-?\d*[.,]?\d+\)?/gi, /\s*\(?\b(?:top|left|width|height)\s*[:=]\s*\d+\w*\)?/gi,
  /\s*\(?\b\d{3,4}\s?[×x]\s?\d{3,4}\b\)?/g, /\s*\b(?:frame_offset|logo_corner|screen_insert)\b[^,.;]*/gi,
];
/** A frase sem os fragmentos de medida: { text, removed }; undefined quando não havia medida ou não sobra frase. */
export function withoutLayoutFragments(sentence) {
  let text = String(sentence ?? "");
  const removedParts = [];
  for (const pattern of LAYOUT_FRAGMENTS) text = text.replace(pattern, (match) => { removedParts.push(match.trim()); return ""; });
  text = text.replace(/\(\s*\)/g, "").replace(/\s+([,.;:!?])/g, "$1").replace(/,\s*,/g, ",").replace(/\s{2,}/g, " ").trim();
  return text.length >= 12 && removedParts.length ? { text, removed: removedParts } : undefined;
}

/**
 * TELA REAL DO screen_insert (09/12/2026, RA-NOVA-2026-040): o Diretor indica o material pela CHAVE que vê no pedido
 * (S1…S6); no kit a captura é gravada como M1.png… — a busca era só pelo arquivo, a colagem nunca acontecia e a peça saía
 * com a tela vazia. Aceita a chave, o arquivo ou o nome sem extensão. Sem correspondência: undefined (o piloto para antes
 * do gasto).
 */
export function screenInsertCapture(insert, captures = []) {
  const material = String(insert?.material ?? "").trim();
  if (!insert?.use || !material) return undefined;
  const list = Array.isArray(captures) ? captures : [];
  return list.find((item) => item?.key && String(item.key).toLowerCase() === material.toLowerCase())
    ?? list.find((item) => item?.file && (item.file === material || material.startsWith(item.file.replace(/\.\w+$/, ""))));
}

/** Orientação da tela planejada pelo Diretor (box em frações do quadro final 1080×1350): retrato, paisagem ou quadrada. */
export function screenOrientation(box, { width = 1080, height = 1350 } = {}) {
  const w = Number(box?.w) * width, h = Number(box?.h) * height;
  if (!(w > 0 && h > 0)) return undefined;
  const aspect = w / h;
  return { orientation: aspect < 0.9 ? "retrato" : aspect > 1.1 ? "paisagem" : "quadrada", aspect: Math.round(aspect * 1000) / 1000 };
}

const decimal = (value) => String(Math.round(value * 10) / 10).replace(".", ",");
/** A forma da tela em palavras, para o gerador (requisito do ativo: a captura real precisa caber nela). */
function screenShapeWords(shape) {
  if (!shape) return "uma tela";
  if (shape.orientation === "retrato") return `um aparelho EM PÉ (orientação retrato: a tela mais alta que larga, proporção de cerca de 1:${decimal(1 / shape.aspect)} entre largura e altura) com a tela`;
  if (shape.orientation === "paisagem") return `um aparelho ou janela na HORIZONTAL (orientação paisagem: a tela mais larga que alta, proporção de cerca de ${decimal(shape.aspect)}:1 entre largura e altura) com a tela`;
  return "uma tela quase quadrada";
}

/**
 * TAMANHO MÍNIMO DA TELA para o gerador (09/12/2026, RA-NOVA-2026-040b: planejada com 821 px, desenhada com 633 px — o texto
 * real caiu para 7,5 px). Não é coordenada nem caixa: a largura mínima da tela acesa, em proporção do quadro, para o
 * trecho real planejado continuar legível (vem de planScreenInsert.minViewportWidth).
 */
function screenSizeWords(share) {
  const value = Number(share);
  if (!(value > 0)) return "";
  const pct = Math.min(95, Math.ceil(value * 100));
  return ` A tela apagada precisa ser GRANDE no quadro: no mínimo cerca de ${pct}% da largura da imagem (o texto real da tela precisa ficar legível no celular) — o aparelho pode ser maior, nunca menor.`;
}

/**
 * REFERÊNCIA DO CONTEÚDO DA TELA (D10, 09/12/2026 — PREPARADA, desligada: VORIX_SCREEN_REFERENCE=on). O gerador desenhava a
 * tela às cegas: uma página clara e plana virava a maior mancha da peça, sem luz nem escala da cena. Com a chave, o trecho
 * planejado da captura vai como a ÚLTIMA imagem anexada, só para a cena ao redor combinar com ele. Não provado sem geração
 * real: o risco é o gerador desenhar o conteúdo na tela em vez de deixá-la apagada (a colagem continua sendo a captura real).
 */
export const SCREEN_REFERENCE_LINE = " A ÚLTIMA imagem anexada é o conteúdo real que será colado nessa tela depois: use-a só para a luz, a escala e a integração da cena ao redor (o brilho da tela, o tom, o reflexo nos objetos próximos) — NÃO desenhe esse conteúdo; a tela continua apagada.";

/**
 * LOGO PLANEJADO PELO DIRETOR (D7, 09/12/2026): antes, só o canto; o tamanho era fixo (230 px) e a cena não sabia que fundo
 * deixar — no Rumo ao Altar o logo fino e rosé caiu sobre tecido rosado claro. Agora o Diretor decide, na mesma chamada, o
 * PESO do logo e o TOM do fundo calmo; o motor continua medindo o lugar e escolhendo a versão oficial pela imagem pronta.
 * Sem os campos (execuções gravadas), o comportamento comprovado: 230 px e nenhum tom pedido.
 */
export const LOGO_PRESENCES = ["discreta", "padrao", "destaque"];
export const LOGO_GROUNDS = ["claro", "escuro", "livre"];
const LOGO_WIDTH = { discreta: 190, padrao: 230, destaque: 280 };
const LOGO_SIZE_WORDS = { discreta: "um quinto", padrao: "um quarto", destaque: "um terço" };
const LOGO_GROUND_WORDS = { claro: ", num trecho de fundo CLARO e uniforme", escuro: ", num trecho de fundo ESCURO e uniforme" };
export const logoWidthFor = (presence) => LOGO_WIDTH[presence] ?? 230;

const CORNER_PT = { top_left: "superior esquerdo", top_right: "superior direito", bottom_left: "inferior esquerdo", bottom_right: "inferior direito" };
/** Região aproximada, em palavras, de um retângulo em frações (para a tela apagada — requisito do ativo, não layout). */
function regionWords(box = {}) {
  const cx = (Number(box.x) || 0) + (Number(box.w) || 0) / 2, cy = (Number(box.y) || 0) + (Number(box.h) || 0) / 2;
  const h = cx < 0.38 ? "à esquerda" : cx > 0.62 ? "à direita" : "ao centro";
  const v = cy < 0.38 ? "na parte de cima" : cy > 0.62 ? "na parte de baixo" : "na altura do meio";
  return `${v}, ${h}`;
}

/**
 * PEDIDO FINAL AO GPT IMAGE (montado pelo motor): a direção publicitária do raciocínio (limpa) + os requisitos que NÃO são
 * escolha criativa — o texto exato aprovado, a área livre do logo oficial, a fidelidade do produto físico pelas
 * referências anexas, o espaço da tela real (quando declarado) e o recorte do formato. Devolve { prompt, removed }.
 */
export function fullAdImageRequest({ direction, copy = {}, brandName, logoCorner, logoPresence, logoGround, frameOffset, screenInsert, screenMinShare, screenReference = false, products = [], palette = [], colorRoles, canvas, requiredTexts = [], mentions = [] }) {
  const declared = declaredTexts(copy);
  const cleaned = cleanImageDirection(direction, { palette, requiredTexts, declared: declared.map((item) => item.text), mentions: [brandName, ...products, ...mentions].filter(Boolean), reproduces: products.length > 0 });
  const offset = Number.isFinite(Number(frameOffset)) ? Number(frameOffset) : 0.5;
  const kept = offset <= 0.25 ? "a parte de cima" : offset >= 0.75 ? "a parte de baixo" : "o centro";
  // Lista de rótulos: um item só no pedido ("rótulos, um em cada elemento da cena: "A", "B"…"), cada rótulo entre aspas.
  const texts = [];
  const groups = new Map(extraEntries(copy.extras).filter((item) => item.group).map((item) => [item.text, item.group]));
  const done = new Set();
  for (const item of declared) {
    const group = item.extra ? groups.get(item.text) : undefined;
    if (!group) { texts.push(`${item.role} "${item.text}"`); continue; }
    if (done.has(group)) continue;
    done.add(group);
    texts.push(`rótulos, um em cada elemento indicado na direção: ${declared.filter((entry) => groups.get(entry.text) === group).map((entry) => `"${entry.text}"`).join(", ")}`);
  }
  // FORMATO (10/12/2026): gerada no formato final (canvas exato) = a imagem É a peça, nada é cortado; senão, a faixa 4:5.
  const format = canvas?.exact
    ? `- Anúncio de feed para ${brandName}, no formato final 4:5 (retrato): a imagem gerada é a peça inteira — nada é cortado depois. Texto, produto e rostos com margem de segurança das bordas.`
    : `- Anúncio de feed para ${brandName}, em retrato. A peça publicada é um quadro 4:5 tirado desta imagem (de preferência ${kept}): texto, produto e rostos ficam todos dentro da faixa 4:5, com margem de segurança.`;
  const prompt = list([
    cleaned.text,
    "",
    "REQUISITOS FIXOS DA PEÇA:",
    format,
    texts.length ? `- TEXTO NA IMAGEM, exatamente como escrito (ortografia e acentos do português do Brasil): ${texts.join("; ")}. Nenhuma outra palavra, letra solta, número, preço, URL ou marca. Tipografia profissional, legível no celular.` : "- Sem texto na imagem.",
    texts.length ? "- O texto faz parte da criação: integrado à fotografia, à luz, à profundidade e à composição como numa campanha de agência — não uma legenda colocada sobre a área que sobrou." : "",
    // CONTRATO DE CORES (09/12/2026): o gerador recebe os papéis do MESMO plano que o Diretor e a revisão usam.
    colorRequirementLine(colorRoles),
    products.length ? `- PRODUTO: as imagens anexas são fotos oficiais de ${products.join("; ")}. Fotografia publicitária NOVA com ESTE produto: estampa/desenho, cores, modelagem/formato, materiais e acabamento idênticos aos da foto; cena, pose, luz e enquadramento livres. Não reproduza o fundo nem o enquadramento da foto de catálogo; não invente outra estampa, cor ou peça.` : "",
    `- LOGO: não desenhe logotipo, marca nem assinatura; deixe o canto ${CORNER_PT[logoCorner] ?? "inferior direito"} limpo e calmo${LOGO_GROUND_WORDS[logoGround] ?? ""} (cerca de ${LOGO_SIZE_WORDS[logoPresence] ?? "um quarto"} da largura) — o logo oficial é aplicado depois.`,
    // ORIENTAÇÃO DO APARELHO (09/12/2026, RA-NOVA-2026-040): só a posição ia ao gerador — o Diretor planejou o celular em pé
    // e o gerador o desenhou deitado; a captura real não caberia. A tela APAGADA é preta e uniforme para a colagem achá-la.
    screenInsert?.use ? `- TELA: ${regionWords(screenInsert.box)}, ${screenShapeWords(screenOrientation(screenInsert.box))} APAGADA: preta, lisa e uniforme, vista de frente, sem reflexo, sem interface desenhada e com as bordas bem definidas — a tela real é aplicada depois exatamente sobre ela.${screenSizeWords(screenMinShare)}${screenReference ? SCREEN_REFERENCE_LINE : ""}` : "- Não desenhe interface de software, site ou tela com conteúdo.",
  ]);
  return { prompt, removed: cleaned.removed, undeclared: cleaned.undeclared, printTexts: cleaned.printTexts, normalized: cleaned.normalized, declared };
}

/**
 * CONSISTÊNCIA ANTES DE GASTAR (11/12/2026): o pedido final ao gerador × os textos aprovados — cada texto entre aspas do
 * pedido é declarado/exigido/menção e cada texto declarado está nos requisitos. Problema = o pedido NÃO é enviado.
 */
export function requestTextConsistency(prompt, { copy = {}, requiredTexts = [], mentions = [], reproduces = false } = {}) {
  const declared = declaredTexts(copy);
  const problems = [];
  const [direction, requirements = ""] = String(prompt ?? "").split("REQUISITOS FIXOS DA PEÇA:");
  for (const block of direction.split(/\n+/)) for (const sentence of splitSentences(block)) {
    if (NEGATED.test(sentence)) continue;
    for (const item of undeclaredQuotes(sentence, { declared: [...declared.map((entry) => entry.text), ...requiredTexts], mentions, reproduces })) problems.push(`texto não declarado pedido ao gerador: "${item.quote}"`);
  }
  for (const item of declared) if (!requirements.includes(`"${item.text}"`)) problems.push(`texto declarado ausente dos requisitos: ${item.role} "${item.text}"`);
  return { ok: !problems.length, problems };
}

/** Fotos oficiais que vão ao gerador: as escolhidas pelo raciocínio (válidas), com a exigida pela pauta primeiro; até 3. */
export function fullAdReferences(products = [], chosen = [], requiredIds = []) {
  const byKey = (key) => products.find((item) => item.key === key || item.file === key || item.id === key || item.file?.replace(/\.\w+$/, "") === key);
  const picked = [...new Set((Array.isArray(chosen) ? chosen : []).map(byKey).filter(Boolean))];
  const required = products.filter((item) => requiredIds.includes(item.id));
  const ordered = [...required, ...picked.filter((item) => !required.includes(item))];
  return (ordered.length ? ordered : products).slice(0, 3);
}

const fraction = { type: "object", additionalProperties: false, required: ["x", "y", "w", "h"], properties: { x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" } } };
export const fullAdSchema = {
  type: "object", additionalProperties: false, required: ["concept", "copy", "image", "logo_corner", "logo_presence", "logo_ground", "screen_insert", "frame_offset", "decisions"],
  properties: {
    concept: conceptSchema, copy: copySchema, image: { type: "string" },
    logo_corner: { type: "string", enum: ["top_left", "top_right", "bottom_left", "bottom_right"] }, logo_presence: { type: "string", enum: LOGO_PRESENCES }, logo_ground: { type: "string", enum: LOGO_GROUNDS }, frame_offset: { type: "number" },
    screen_insert: { type: "object", additionalProperties: false, required: ["use", "material", "crop", "box", "radius", "purpose", "essential"], properties: { use: { type: "boolean" }, material: { type: "string" }, crop: fraction, box: fraction, radius: { type: "integer" }, purpose: { type: "string", enum: ["demonstracao", "prova"] }, essential: { type: "array", items: { type: "string" } } } },
    decisions: { type: "array", items: { type: "string" } },
  },
};
/** Contrato do diretor de arte da peça completa pela API direta: o mesmo de fullAdSchema, com o pedido no lugar da imagem. */
export const fullAdDirectorSchema = {
  ...fullAdSchema,
  required: fullAdSchema.required.map((key) => key === "image" ? "image_prompt" : key),
  properties: Object.fromEntries(Object.entries(fullAdSchema.properties).map(([key, value]) => key === "image" ? ["image_prompt", { type: "string" }] : [key, value])),
};
// Fotos oficiais escolhidas para o gerador (09/12/2026): só as relevantes — a correção também as declara.
fullAdDirectorSchema.properties.references = { type: "array", items: { type: "string" } };
fullAdDirectorSchema.required = [...fullAdDirectorSchema.required, "references"];

/**
 * Montagem da peça completa: enquadra no 4:5 onde o gerador pediu, cola a tela real declarada (arquivo exato) e aplica o
 * logo oficial pela luminância do canto. Devolve as operações para o imgtool (caminhos relativos a `root`) e a leitura da
 * evidência a partir dos resultados.
 */
export function fullAdOps({ raw, answer, inventory, kitPublic, out, frame, screen, logo }) {
  const clamp = (value) => Math.min(1, Math.max(0, Number(value)));
  const fit = join(out, "enquadrada.png");
  // ENQUADRAMENTO PLANEJADO (10/12/2026): com o plano (framing.mjs) — redução pura quando a geração já está em 4:5, recorte
  // pelo conteúdo quando não. Sem plano (chamador antigo): o recorte legado na posição declarada.
  const ops = [frame
    ? { op: "frame", in: raw, out: fit, width: 1080, height: 1350, mode: frame.mode === "resize" ? "resize" : "crop", scaledW: frame.scaledW, scaledH: frame.scaledH, left: frame.left, top: frame.top }
    : { op: "fit45", in: raw, out: fit, ...(Number.isFinite(answer.frame_offset) ? { offset: clamp(answer.frame_offset) } : {}) }];
  let base = fit;
  const insert = answer.screen_insert?.use ? answer.screen_insert : undefined;
  const capture = insert ? screenInsertCapture(insert, inventory.captures) : undefined;
  if (capture && screen?.snap?.found && screen?.plan?.ok) {
    // TELA PLANEJADA NA TELA REAL DESENHADA (09/12/2026, RA-NOVA-2026-040b): a tela apagada já foi localizada e medida e o
    // trecho da captura foi escolhido para ESSE tamanho (planScreenInsert: essencial inteiro e legível, nada partido).
    ops.push({ op: "paste", in: fit, out: join(out, "tela.png"), src: join(kitPublic, capture.file), crop: screen.plan.region, box: screen.snap.box, radius: screen.snap.radius });
    base = join(out, "tela.png");
  } else if (capture && screen) {
    // Plano feito e reprovado (tela desenhada pequena demais ou essencial fora): nada é colado — sem tela ilegível.
  } else if (capture) {
    const box = { x: clamp(insert.box.x), y: clamp(insert.box.y), w: clamp(insert.box.w), h: clamp(insert.box.h) };
    // ENCAIXE NA TELA DESENHADA (09/12/2026, RA-NOVA-2026-040): o gerador desenha o aparelho onde a cena pede, não no
    // retângulo exato — a colagem localiza a tela apagada da orientação planejada e cola ali; sem ela, não cola nada.
    const shape = screenOrientation(box);
    ops.push({ op: "paste", in: fit, out: join(out, "tela.png"), src: join(kitPublic, capture.file), crop: insert.crop, box, radius: insert.radius, ...(shape ? { snap: { orientation: shape.orientation, required: true } } : {}) });
    base = join(out, "tela.png");
  }
  if (logo?.auto) {
    // LOGO NO MELHOR LUGAR MEDIDO (09/12/2026): lógica oficial do render (versão pelo contraste real, negativo/monocromático
    // da própria logo quando preciso), num lugar da borda fora do texto e da tela, com fundo calmo. Sem placa nem caixa.
    const official = inventory.logos.filter((item) => !item.trimmedFrom).map((item) => ({ file: join(kitPublic, item.file), variant: item.variant ?? (item.derived ? "NEGATIVE" : "PRIMARY"), backgrounds: item.backgrounds ?? [] }));
    ops.push({ op: "logo", placement: "auto", in: base, out: join(out, "final.png"), corner: answer.logo_corner, width: logoWidthFor(answer.logo_presence), margin: 54, logos: official, avoid: logo.avoid ?? [], ...(logo.fixed ? { fixed: logo.fixed } : {}), logoConfig: logo.logoConfig ?? {} });
    return { ops, capture };
  }
  const logos = inventory.logos.map((item) => ({ file: join(kitPublic, item.file), backgrounds: item.backgrounds?.length ? item.backgrounds : ["LIGHT"] }));
  ops.push({ op: "logo", in: base, out: join(out, "final.png"), corner: answer.logo_corner, width: 230, margin: 54, logos });
  return { ops, capture };
}

/** Evidência da peça completa a partir dos resultados do imgtool (colagem medida e logo aplicado). */
export function fullAdEvidence(results, capture, { product, plan } = {}) {
  const paste = capture ? results.find((item) => item.box && item.crop) : undefined;
  const logo = results.at(-1);
  // Escala da tela na arte = px da arte por px da captura (a colagem usa "cover": vale o maior fator).
  const scale = paste ? Math.max(paste.box.width / paste.crop.width, paste.box.height / paste.crop.height) : 0;
  // Texto ESSENCIAL medido (planScreenInsert): corpo lido por OCR na captura × escala REAL da colagem; inteiro = todo o
  // essencial dentro do trecho e nada partido. Vai ao Gate (essencial ≥ 12 px; demonstrativo menor vira aviso).
  const essentialHeight = plan?.essentialTextPx && plan?.zoom ? plan.essentialTextPx / plan.zoom : undefined;
  const essential = plan && paste ? { ...(essentialHeight ? { essentialTextPx: Math.round(essentialHeight * scale * 10) / 10 } : {}), essentialComplete: plan.essential.every((item) => item.inside) && !plan.cut.length, essential: plan.essential.map((item) => item.text.slice(0, 80)) } : {};
  const screens = paste ? [{ captureId: capture.id, key: capture.key, rect: { x: paste.box.left, y: paste.box.top, w: paste.box.width, h: paste.box.height },
    scale, devicePixelRatio: capture.devicePixelRatio ?? 1, feature: capture.feature,
    sourceRegion: { x: paste.crop.left, y: paste.crop.top, w: paste.crop.width, h: paste.crop.height }, ...essential }] : [];
  // PRODUTO FÍSICO (09/12/2026): as fotos oficiais EFETIVAMENTE anexadas ao pedido (referência enviada). A fidelidade é
  // outra coisa — decidida pela revisão visual contra a foto (o Gate não a dá por comprovada só porque a foto foi enviada).
  const productEvidence = product?.referenceIds?.length ? { generated: true, referenceIds: product.referenceIds, ...(product.productCode ? { productCode: product.productCode } : {}), ...(product.variantLabel ? { variantLabel: product.variantLabel } : {}) } : undefined;
  return { screens, ...(productEvidence ? { product: productEvidence } : {}), logo: { ok: Boolean(logo?.box), rect: logo?.box ? { x: logo.box.x, y: logo.box.y, w: logo.box.w, h: logo.box.h } : undefined, detail: logo?.placement ? `versão ${String(logo.variant).split("/").pop()}${logo.treatment && logo.treatment !== "none" ? ` (${logo.treatment === "mono" ? "monocromática" : logo.treatment === "negative" ? "negativo" : logo.treatment})` : ""} em ${logo.placement.chosen} — ${logo.placement.why}; fundo ${logo.placement.complexity ?? "?"} de complexidade${logo.logoCheck?.ok === false ? `; ${(logo.warnings ?? []).join("; ")}` : ""}` : logo?.variant ? `versão ${logo.variant.split("/").pop()} (luminância do canto ${logo.lum})` : undefined,
    ...(logo?.placement ? { placement: logo.placement.chosen, calm: logo.placement.calm === true, contrastOk: logo.logoCheck?.ok !== false } : {}) } };
}

/**
 * CONFERÊNCIA DA TELA DESENHADA (10/12/2026, pendência 6 da consolidação): depois da geração, a tela apagada é medida
 * (locateScreen) e o trecho replanejado no tamanho real (screen_fit). Dois casos não podiam sair calados: (1) a tela foi
 * achada mas não comporta a captura legível; (2) o gerador desenhou uma área escura LISA com forma de tela, mas fora da
 * orientação/tamanho planejados — nada é colado e a peça ficaria com uma tela preta vazia. Sem tela desenhada nenhuma não é
 * defeito aqui (a obrigatoriedade da interface é do Gate). Pura, sem IA.
 */
export function drawnScreenProblems(screenFit, { width = 1080, height = 1350 } = {}) {
  const snap = screenFit?.snap;
  if (!snap) return [];
  if (snap.found) return screenFit.plan?.ok ? [] : [`TELA: a tela desenhada não comporta a captura legível — ${screenFit.plan?.reason ?? "conta indisponível"}`];
  const near = snap.nearest;
  const r = near?.rect;
  if (!r || !(Number(near.fill) >= 0.9)) return [];
  const touches = r.x <= 0 || r.y <= 0 || r.x + r.w >= width || r.y + r.h >= height;
  const share = (r.w * r.h) / (width * height);
  if (touches || share < 0.02) return [];
  return [`TELA: o gerador desenhou uma tela apagada fora do planejado e a captura real não foi colada — a peça ficaria com uma tela preta vazia (${r.w}×${r.h} px em ${r.x},${r.y}; ${snap.reason})`];
}

/** Texto desenhado pelo gerador conferido por OCR: o que falta do texto aprovado (palavras ≥ 3 letras). */
export function ocrTextGaps(approved, ocrText) {
  const norm = (text) => String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const read = ` ${norm(ocrText)} `;
  const gaps = [];
  for (const key of ["headline", "support", "cta"]) {
    const words = norm(approved?.[key]).split(" ").filter((word) => word.length >= 3);
    if (!words.length) continue;
    const missing = words.filter((word) => !read.includes(` ${word} `) && !read.includes(word));
    if (missing.length / words.length > 0.25) gaps.push({ field: key, missing });
  }
  return gaps;
}

const plainWords = (text) => String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
/** Distância de edição (Levenshtein) com teto — palavras curtas, custo desprezível. */
function editDistance(a, b, cap = 3) {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

/**
 * ELEMENTO TIPOGRÁFICO SÓ DE SÍMBOLOS (10/12/2026, PBC-044): "?", "!", "%", "●", "=", "&", "R$", "? ?"… não tem palavra —
 * plainWords dá vazio e a conferência por palavras nunca o via (o "?" de cada etiqueta, lido pela revisão, saía como
 * "ausente"). Ele é confirmado SÓ por evidência da imagem e SÓ como elemento INDEPENDENTE: a sequência declarada aparece
 * isolada (separada por espaço/quebra) — "tem?" no título não prova o "?" das etiquetas. A declaração do Diretor nunca basta.
 */
export function symbolOnly(text) {
  const value = String(text ?? "").normalize("NFC").trim();
  // Sinal de moeda é símbolo mesmo com letras grudadas no "$" (R$, US$); número ao lado nunca é.
  return Boolean(value) && !plainWords(value.replace(/\b[A-Z]{1,3}\$/g, " ")).length;
}
const symbolTokens = (text) => String(text ?? "").normalize("NFC").replace(/[“”"'‘’«»]/g, " ").split(/\s+/).filter(Boolean);
// Separadores de lista que a transcrição põe entre repetições ("?, ?, ?") — nunca os que fazem parte do próprio símbolo.
const listTokens = (text, symbol) => {
  const own = new Set([...String(symbol)]);
  const edges = [",", ";", "|", "·", "/"].filter((char) => !own.has(char)).map((char) => `\\${char}`).join("");
  const trim = edges ? new RegExp(`^[${edges}]+|[${edges}]+$`, "g") : undefined;
  return symbolTokens(text).map((token) => (trim ? token.replace(trim, "") : token)).filter(Boolean);
};
/** A sequência de símbolos aparece isolada (como elemento próprio) no texto lido? */
export function symbolShown(symbol, text) {
  const want = symbolTokens(symbol);
  if (!want.length) return false;
  const tokens = listTokens(text, symbol);
  for (let i = 0; i + want.length <= tokens.length; i += 1) if (want.every((token, j) => tokens[i + j] === token)) return true;
  return false;
}
/** Linha do OCR formada SÓ pelo símbolo (uma ou mais repetições da sequência) — elemento visual próprio, sem outro texto. */
export function symbolLine(symbol, readText) {
  const want = symbolTokens(symbol);
  if (!want.length) return false;
  return String(readText ?? "").split(/\n+/).some((line) => {
    const tokens = listTokens(line, symbol);
    return tokens.length > 0 && tokens.length % want.length === 0 && tokens.every((token, index) => token === want[index % want.length]);
  });
}

/**
 * TEXTO DESENHADO PELO GERADOR × LEITURA AUTOMÁTICA (09/12/2026, prova CMKV-030: o título grande, legível a olho nu, não foi
 * lido e a peça foi reprovada como "texto ilegível"). O OCR só CONFIRMA: palavra lida = confirmada; palavra não lida ou
 * lida parecida = NÃO CONFIRMADA (pendente da leitura visual) — nunca "erro de grafia" por conta própria. `readText` =
 * a união das leituras (variantes de escala/contraste/regiões). Devolve { confirmed, unconfirmed: [{ field, words }] }.
 */
export function textVerification(approved, readText) {
  const read = new Set(plainWords(readText));
  const readList = [...read];
  const confirmed = [], unconfirmed = [];
  for (const field of ["headline", "support", "cta"]) {
    const words = plainWords(approved?.[field]).filter((word) => word.length >= 3);
    if (!words.length) continue;
    // Uma letra de diferença em palavra longa é o erro típico do OCR (não da arte): conta como lida.
    const missing = words.filter((word) => !read.has(word) && !(word.length >= 6 && readList.some((seen) => editDistance(seen, word, 1) <= 1)));
    if (missing.length) unconfirmed.push({ field, words: [...new Set(missing)] });
    else confirmed.push(field);
  }
  // Complementares essenciais ao conceito (rótulos): o OCR que lê todas as palavras de um deles o confirma ("extra:<texto>").
  for (const item of extraEntries(approved?.extras).filter((entry) => entry.essential)) {
    const words = plainWords(item.text).filter((word) => word.length >= 3);
    if (words.length && words.every((word) => read.has(word) || (word.length >= 6 && readList.some((seen) => editDistance(seen, word, 1) <= 1)))) confirmed.push(`extra:${item.text}`);
    // Só de símbolos: uma linha do OCR com APENAS ele. Se o mesmo símbolo existe no título/apoio/chamada, a linha pode ser
    // um pedaço deles quebrado pelo OCR — aí só a leitura visual da revisão (texto fora dos campos) o confirma.
    const inMain = ["headline", "support", "cta"].some((field) => String(approved?.[field] ?? "").normalize("NFC").includes(String(item.text).normalize("NFC").trim()));
    if (symbolOnly(item.text) && !inMain && symbolLine(item.text, readText)) confirmed.push(`extra:${item.text}`);
  }
  return { confirmed, unconfirmed };
}

const spelled = (text) => String(text ?? "").normalize("NFC").toLowerCase().replace(/[\s\n]+/g, " ").replace(/[“”"'‘’«»]/g, "").replace(/\s*([.,!?;:…])\s*/g, "$1 ").replace(/[.!…]+\s*$/, "").trim();
/**
 * LEITURA VISUAL (revisão por IA) do texto que está NA ARTE × texto aprovado — acentos contam; caixa, quebra de linha e
 * pontuação final não. Divergência = erro real (bloqueia): grafia, palavra trocada/faltando, texto não aprovado.
 * `reading` = { headline, support, cta, other } transcritos pela revisão. Devolve { mismatch: string[], confirmed: string[] }.
 */
export function transcriptionCheck(approved, reading, { ocrConfirmed = [] } = {}) {
  if (!reading || typeof reading !== "object") return { mismatch: [], confirmed: [], unavailable: true };
  // TEXTOS COMPLEMENTARES DECLARADOS (11/12/2026): o selo/chamada secundária aprovados saem de "other" (são texto aprovado);
  // o que sobra continua sendo texto não aprovado. Declarado e não desenhado não é defeito (o complementar é opcional).
  const extras = extraTexts(approved?.extras);
  const essentials = extraEntries(approved?.extras).filter((item) => item.essential).map((item) => item.text);
  const labels = { headline: "título", support: "apoio", cta: "chamada" };
  const mismatch = [], confirmed = [];
  for (const field of ["headline", "support", "cta"]) {
    const want = spelled(approved?.[field]);
    if (!want) continue;
    const got = spelled(reading[field]);
    if (got === want) { confirmed.push(field); continue; }
    // Campo que o OCR leu palavra por palavra: a transcrição só o contesta em ACENTO (o OCR ignora acento); outra
    // divergência nele é erro da transcrição, não da arte.
    if (ocrConfirmed.includes(field) && plainWords(got).join(" ") !== plainWords(want).join(" ")) { confirmed.push(field); continue; }
    mismatch.push(got ? `${labels[field]} na arte "${String(reading[field]).slice(0, 160)}" ≠ aprovado "${String(approved[field]).slice(0, 160)}"` : `${labels[field]} aprovado ausente na arte ("${String(approved[field]).slice(0, 160)}")`);
  }
  let rest = ` ${plainWords(reading.other).join(" ")} `;
  const extrasRead = [];
  for (const text of extras) {
    // Só de símbolos (10/12/2026): conferido SÓ como símbolo isolado no texto que a revisão leu FORA de título/apoio/chamada
    // ("R" não confirma "R$"). Não consome nada de `rest`: número ao lado de "%"/"R$" continua sobrando e bloqueando abaixo.
    if (symbolOnly(text)) { if (symbolShown(text, reading.other)) extrasRead.push(text); continue; }
    const words = plainWords(text).join(" ");
    if (words && rest.includes(` ${words} `)) { rest = rest.replace(` ${words} `, " "); extrasRead.push(text); }
  }
  const other = String(reading.other ?? "").trim();
  // Algarismo solto também é texto não aprovado (10/12/2026): sem isto, "5 %" passaria com um "%" declarado.
  if (other && rest.trim().split(" ").some((word) => word.length >= 2 || /\d/.test(word))) mismatch.push(`texto não aprovado desenhado na arte: "${(extrasRead.length ? rest.trim() : other).slice(0, 160)}"`);
  if (extrasRead.length) confirmed.push(...extrasRead.map((text) => `complementar "${text}"`));
  // ESSENCIAL AO CONCEITO (PBC-036b): o complementar de que o conceito depende não é opcional — ausente é defeito do texto.
  const absent = essentials.filter((text) => !extrasRead.includes(text) && !ocrConfirmed.includes(`extra:${text}`));
  if (absent.length) mismatch.push(`texto essencial ao conceito ausente na arte: ${absent.map((text) => `"${text}"`).join(", ")}`);
  return { mismatch, confirmed };
}

// ------------------------------------------------------------------------------------------------ preparo e verificação prévia

/**
 * CÓPIA DE TRABALHO do designer (a mesma no contêiner do servidor e no operador local): cópia do kit, limites para a guarda
 * do render e, quando o Art.tsx ainda é o de partida (vazio), ele NÃO vai — na 030b o designer gastou uma chamada lendo o
 * arquivo vazio só porque o Write de um arquivo existente exige leitura antes. Código anterior (correção, melhoria,
 * refação) fica.
 */
export async function prepareWorkCopy({ kit, work, limits }) {
  await rm(work, { recursive: true, force: true });
  await cp(kit, work, { recursive: true });
  const art = join(work, "src", "art", "Art.tsx");
  if ((await readFile(art, "utf8").catch(() => "")).includes(PLACEHOLDER_MARK)) await rm(art, { force: true });
  if (limits) await writeFile(join(work, "_limites.json"), JSON.stringify(limits));
}

const KIT_FILES = ["src/index.tsx", "render-art.mjs", "render.mjs", "src/brief.json", "src/texto.json", "inventario.json"];
const RESERVED_EXTRA = /^(logo|[MPRG][0-9]+[.]|_)/i;
const writeProbe = async (dir) => {
  const probe = join(dir, `.vorix-sonda-${process.pid}-${Date.now()}`);
  try { await writeFile(probe, "ok"); await rm(probe, { force: true }); return undefined; } catch (error) { return String(error?.code ?? error?.message ?? error); }
};

/**
 * VERIFICAÇÃO PRÉVIA DETERMINÍSTICA (07/12/2026): nenhuma sessão criativa começa se um problema mecânico previsível
 * impediria a conclusão. Reaproveita as verificações existentes (adoção em simulação, regra de nomes reservados da guarda,
 * leitura dos ativos pelo cabeçalho, limites coerentes) e acrescenta o que o rastro da CMKV-030b mostrou faltar: caminho real
 * (o nome curto do Windows, CLEVER~1, fez o Claude Code recusar gravações em 17 chamadas somadas), escrita onde o designer
 * grava (código, imagens, saída e versão válida), dependências do render e provedor/orçamento. `provider()` → motivo ou
 * undefined; `smoke()` → { ok, error } (render mínimo com cache diário — designerSmokeRender). Sem custo de IA.
 */
export async function designerPreflight({ kit, work, out, inventory, limits, provider, smoke, platform = process.platform }) {
  const started = Date.now();
  const problems = [], checks = [];
  // 1. caminhos absolutos e reais
  for (const [label, dir] of [["kit", kit], ["cópia de trabalho", work], ["saída", out]]) {
    if (!dir) continue;
    if (!isAbsolute(dir)) { problems.push(`${label}: caminho relativo (${dir})`); continue; }
    if (/(^|[\\/])[^\\/]*~\d/.test(dir)) { problems.push(`${label}: caminho com nome curto do Windows (${dir}) — o Claude Code recusa gravar nele; use o caminho real`); continue; }
    let real;
    try { real = realpathSync.native(dir); } catch { problems.push(`${label}: não existe (${dir})`); continue; }
    const norm = (path) => resolve(path).replace(/\\/g, "/").replace(/\/$/, "");
    if (platform === "win32" && norm(real).toLowerCase() !== norm(dir).toLowerCase()) problems.push(`${label}: o caminho real é ${real}, não ${dir} — use o caminho real`);
  }
  checks.push("caminhos");
  // 2. escrita onde o designer e a guarda gravam
  const base = work ?? kit;
  for (const dir of [join(base, "src", "art"), join(base, "public"), out].filter(Boolean)) {
    if (!existsSync(dir)) { problems.push(`pasta ausente: ${dir}`); continue; }
    const error = await writeProbe(dir);
    if (error) problems.push(`sem escrita em ${dir} (${error})`);
  }
  checks.push("escrita");
  // 3. kit: código de medição, briefing, texto aprovado, inventário, fontes e ativos legíveis
  for (const file of KIT_FILES) if (!existsSync(join(kit, ...file.split("/")))) problems.push(`kit sem ${file}`);
  try { const text = JSON.parse(await readFile(join(kit, "src", "texto.json"), "utf8")); if (!String(text.headline ?? "").trim()) problems.push("texto aprovado sem título (texto.json)"); } catch { problems.push("texto.json ilegível"); }
  const inv = inventory ?? JSON.parse(await readFile(join(kit, "inventario.json"), "utf8").catch(() => "null"));
  if (!inv) problems.push("inventário ilegível");
  else {
    if (!(inv.fonts > 0) && !(await readdir(join(kit, "public", "fonts")).catch(() => [])).some((file) => file.endsWith(".ttf"))) problems.push("nenhuma fonte no kit");
    if (!inv.logos?.length) problems.push("nenhum logo oficial no kit");
    const listed = [...(inv.logos ?? []), ...(inv.captures ?? []), ...(inv.products ?? []), ...(inv.references ?? []), ...(inv.generated ?? [])];
    for (const item of listed) {
      const bytes = await readFile(join(kit, "public", item.file)).catch(() => undefined);
      if (!bytes) problems.push(`ativo do inventário ausente: public/${item.file}`);
      else if (/\.(png|jpe?g|webp)$/i.test(item.file) && !magicOk(bytes)) problems.push(`ativo ilegível (não é PNG/JPEG/WebP): public/${item.file}`);
    }
    const own = new Set(listed.map((item) => item.file).concat(["_contato.jpg", "_anterior.jpg"]));
    for (const dir of [...new Set([kit, base])]) {
      const extra = (await readdir(join(dir, "public"), { withFileTypes: true }).catch(() => [])).filter((entry) => entry.isFile() && !own.has(entry.name) && RESERVED_EXTRA.test(entry.name));
      if (extra.length) problems.push(`nome reservado fora do inventário em ${dir === kit ? "kit" : "cópia"}/public: ${extra.map((entry) => entry.name).join(", ")}`);
    }
  }
  checks.push("kit");
  // 4. adoção em simulação: o que já está na cópia passaria pela adoção do piloto (Art.tsx ausente = criação, esperado)
  if (work) {
    const dry = await returnIssues(work, kit);
    const creation = !existsSync(join(work, "src", "art", "Art.tsx"));
    for (const issue of dry.issues) if (!(creation && issue === ART_MISSING)) problems.push(`adoção: ${issue}`);
  }
  checks.push("adoção");
  // 5. dependências do designer e do motor
  for (const [label, path] of [["guarda do render", DESIGNER_RENDER], ["guarda de ferramentas", DESIGNER_GUARD], ["ferramenta de imagem", IMGTOOL]]) if (!existsSync(path)) problems.push(`${label} ausente (${path})`);
  checks.push("dependências");
  // 6. orçamento coerente (o teto de tokens nunca corta antes do de chamadas; sobra render)
  if (limits && (!(limits.modelCalls > 0) || !(limits.renders >= 1) || (limits.inputTokens && limits.inputTokens < limits.modelCalls * TOKENS_PER_CALL))) problems.push(`limites incoerentes: ${JSON.stringify(limits)}`);
  checks.push("orçamento");
  // 7. provedor (cota, orçamento da execução, credencial) e 8. render mínimo — só com o resto em ordem
  if (!problems.length && provider) { const reason = await provider(); if (reason) problems.push(`provedor: ${reason}`); checks.push("provedor"); }
  if (!problems.length && smoke) { const result = await smoke(); if (!result?.ok) problems.push(`render de teste falhou: ${String(result?.error ?? "sem resultado").slice(0, 400)}`); checks.push(result?.cached ? "render (cache do dia)" : "render"); }
  return { ok: !problems.length, problems, checks, ms: Date.now() - started };
}

/**
 * RENDER MÍNIMO de teste (Remotion + Chromium + fontes + uma imagem do kit + logo) numa cópia descartável do kit. Resultado
 * guardado por dia e pela versão do código de medição: o custo (um render) é pago uma vez por dia, não por peça.
 */
export async function designerSmokeRender({ kit, dir, cacheFile, render, day = new Date().toISOString().slice(0, 10) }) {
  const hash = createHash("sha256").update(day);
  for (const file of ["render-art.mjs", "src/index.tsx"]) hash.update(await readFile(join(kit, ...file.split("/"))).catch(() => Buffer.from("-")));
  const key = hash.digest("hex").slice(0, 16);
  const cached = JSON.parse(await readFile(cacheFile, "utf8").catch(() => "null"));
  if (cached?.key === key && cached.ok) return { ok: true, cached: true };
  const inventory = JSON.parse(await readFile(join(kit, "inventario.json"), "utf8"));
  const logo = inventory.logos?.[0]?.file;
  const image = [...(inventory.products ?? []), ...(inventory.captures ?? []), ...(inventory.generated ?? [])][0]?.file;
  await rm(dir, { recursive: true, force: true });
  await cp(kit, dir, { recursive: true });
  await writeFile(join(dir, "src", "art", "Art.tsx"), `import React from "react";\nimport { AbsoluteFill, Img, staticFile } from "remotion";\nexport const Art: React.FC = () => (<AbsoluteFill style={{ background: "#fff", fontFamily: "Inter" }}>${image ? `<Img src={staticFile(${JSON.stringify(image)})} style={{ position: "absolute", left: 80, top: 300, width: 600 }} />` : ""}${logo ? `<Img src={staticFile(${JSON.stringify(logo)})} data-protect="logo" style={{ position: "absolute", left: 80, top: 80, width: 240 }} />` : ""}<div style={{ position: "absolute", left: 80, bottom: 120, fontSize: 64 }}>teste</div></AbsoluteFill>);\n`);
  const started = Date.now();
  const result = await render({ kit: dir, out: join(dir, "saida") }).catch((error) => ({ ok: false, error: String(error?.message ?? error) }));
  await writeFile(cacheFile, JSON.stringify({ key, ok: Boolean(result.ok), at: new Date().toISOString(), ms: Date.now() - started, error: result.ok ? undefined : String(result.error ?? "").slice(0, 400) })).catch(() => undefined);
  await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  return { ok: Boolean(result.ok), cached: false, error: result.error, ms: Date.now() - started };
}

// ------------------------------------------------------------------------------------------------ sessão no servidor

/**
 * Sessão do designer no CONTÊINER do servidor (porta da prova comparativa): imagem do worker, só leitura, tmpfs, sem
 * capacidades, usuário 1000, kit montado em /kit e saída em /out. Claude: rede do estúdio de vídeo (proxy só para a
 * Anthropic) e token do servidor; GPT: rede própria (proxy só para a OpenAI) e cópia TEMPORÁRIA da credencial do Codex,
 * apagada no fim. Devolve a resposta do designer e o consumo medido. `deps` injeta processo, caminhos e credenciais.
 */
/** Ferramentas fora da sessão do designer: rede, subagentes e EXPLORAÇÃO (a lista de arquivos está no pedido; Glob custou 2 chamadas e 7 mil caracteres na 030b). */
export const DESIGNER_DISALLOWED = "WebSearch,WebFetch,Task,Agent,Glob,Grep,LS,NotebookEdit,TodoWrite";

export async function designerContainerSession({ agent, kit, out, prompt, deps, limits = designerLimits() }) {
  const { run, image = "zuno-video-worker:latest", claude, codex } = deps;
  const minutes = limits.minutes ?? 30;
  const studioOut = join(out, "estudio"), home = join(out, `home-${agent}`), work = join(out, "kit-trabalho"), hooks = join(out, "ganchos");
  for (const dir of [studioOut, home, hooks]) await mkdir(dir, { recursive: true });
  // CÓPIA DE TRABALHO (07/12/2026): o designer edita uma cópia; o kit que o piloto renderiza só recebe o que passa pela
  // adoção (adoptReturn) e o código protegido é restaurado antes do render. Antes o kit era montado com escrita.
  await prepareWorkCopy({ kit, work, limits });
  // Guarda de ferramentas (montada só leitura, fora do kit) e verificação prévia da cópia: nada de sessão se ela não puder terminar.
  await copyFile(DESIGNER_GUARD, join(hooks, "designer-guard.mjs"));
  const pre = await designerPreflight({ kit, work, out: studioOut, limits });
  if (!pre.ok) throw new Error(`PREFLIGHT: ${pre.problems.join(" | ").slice(0, 900)}`);
  const id = `vorix-sbx-design-${agent}-${Date.now()}`;
  const common = ["run", "--rm", "-i", "--name", id, "--read-only", "--tmpfs", "/tmp:rw,exec,size=3g", "--shm-size", "1g", "--cpus", "4", "--memory", "5g", "--memory-swap", "5g", "--pids-limit", "1024",
    "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--user", "1000:1000", "-w", "/kit", "-v", `${work}:/kit:rw`, "-v", `${studioOut}:/out:rw`, "-v", `${hooks}:/opt/ganchos:ro`, "-e", "NO_PROXY=localhost,127.0.0.1",
    // Cache do empacotador DESTA sessão (tmpfs do contêiner: some com ele) — ver render-art.mjs#bundleCacheConfig.
    "-e", "VORIX_RENDER_CACHE=/tmp/render-cache"];
  const env = { PATH: process.env.PATH ?? "/usr/bin:/bin" };
  let args;
  if (agent === "claude") {
    env.CLAUDE_CODE_OAUTH_TOKEN = (await readFile(claude.token, "utf8")).trim();
    const settings = { hooks: { PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command: "node /opt/ganchos/designer-guard.mjs" }] }] } };
    args = [...common, "--network", claude.network, "-e", `HTTPS_PROXY=${claude.proxy}`, "-e", `HTTP_PROXY=${claude.proxy}`, "-e", "HOME=/home/estudio", "-e", "CLAUDE_CONFIG_DIR=/home/estudio/.claude",
      "-e", "DISABLE_AUTOUPDATER=1", "-e", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1", "-e", "CLAUDE_CODE_OAUTH_TOKEN", "-e", "VORIX_READ_STATE=/tmp/vorix-leituras.json", "-e", "VORIX_KIT_DIR=/kit", "-e", "VORIX_OUT_DIR=/out", "-v", `${home}:/home/estudio:rw`, "-v", `${claude.tools}:/opt/claude-tools:ro`,
      "--entrypoint", "/opt/claude-tools/node_modules/.bin/claude", image, "-p", "--output-format", "stream-json", "--verbose", "--json-schema", JSON.stringify(designerSchema), "--permission-mode", "bypassPermissions",
      "--no-session-persistence", "--strict-mcp-config", "--settings", JSON.stringify(settings), "--max-turns", String(limits.modelCalls + 10), "--disallowedTools", DESIGNER_DISALLOWED, "--model", claude.model];
    // PERFIL ENXUTO (08/12/2026, designer-lean.mjs): DESLIGADO por padrão; VORIX_DESIGNER_LEAN=on|completo só após A/B de qualidade.
    args = withDesignerLean(args);
  } else {
    await copyFile(codex.auth, join(home, "auth.json"));
    await writeFile(join(studioOut, "schema.json"), JSON.stringify(designerSchema));
    args = [...common, "--network", codex.network, "-e", `HTTPS_PROXY=${codex.proxy}`, "-e", `HTTP_PROXY=${codex.proxy}`, "-e", "HOME=/codexhome", "-e", "CODEX_HOME=/codexhome", "-v", `${home}:/codexhome:rw`,
      "-v", `${codex.tools}:/opt/codex-tools:ro`, "--entrypoint", "/opt/codex-tools/node_modules/.bin/codex", image,
      "--ask-for-approval", "never", "exec", "-c", `model_reasoning_effort="${codex.effort ?? "medium"}"`, "--model", codex.model, "--sandbox", "danger-full-access", "--skip-git-repo-check", "--cd", "/kit", "--json", "--output-schema", "/out/schema.json", "-"];
  }
  await run("chown", ["-R", "1000:1000", out]);
  const started = Date.now();
  // MONITOR DO EXECUTOR: conta pelo stream (Claude) e encerra o contêiner no limite; o tempo vale para os dois agentes
  // (GPT: tempo e renders — o stream do Codex não traz as mesmas contagens).
  let limitHit;
  const stop = (reason) => { if (limitHit) return; limitHit = reason; run("docker", ["kill", id]).catch(() => undefined); };
  const writeStatus = (status) => writeFile(join(studioOut, "_orcamento.json"), JSON.stringify(status)).catch(() => undefined);
  const monitor = createDesignerMonitor(agent === "claude" ? limits : { ...limits, modelCalls: 0, toolOps: 0, inputTokens: 0, renders: 0 }, { onLimit: (reason) => stop(reason) });
  let lastWrite = 0, lastCalls = -1;
  await writeStatus(monitor.status());
  const timer = setInterval(() => { const status = monitor.tick(); if (Date.now() - lastWrite > 4000) { lastWrite = Date.now(); writeStatus(status); } }, 2000);
  // API DA OPENAI (08/12/2026): teto de CUSTO ao vivo da sessão GPT (registro da sessão do Codex em <home>/sessions);
  // passou do teto → encerra o contêiner como os outros limites (a última versão válida é preservada).
  const costWatch = agent !== "claude" && typeof codex?.costWatch === "function" ? codex.costWatch({ home, sinceMs: started, onLimit: (reason) => stop(reason) }) : undefined;
  let result, apiUsage;
  try {
    result = await run("timeout", [String(minutes * 60 + 30), "docker", ...args], { input: prompt, timeoutMs: minutes * 60_000 + 90_000, env,
      onStdout: (chunk) => { monitor.feed(chunk); const status = monitor.status(); if (status.modelCalls !== lastCalls || Date.now() - lastWrite > 4000) { lastCalls = status.modelCalls; lastWrite = Date.now(); writeStatus(status); } } });
  } finally {
    clearInterval(timer);
    await run("docker", ["rm", "-f", id]);
    await rm(join(home, "auth.json"), { force: true });
    if (costWatch) apiUsage = await costWatch.stop().catch(() => undefined);
  }
  const ms = Date.now() - started;
  if (!limitHit && ms > minutes * 60_000) limitHit = { kind: "minutes", value: Math.round(ms / 6000) / 10, limit: minutes };
  // VALIDAÇÃO DETERMINÍSTICA antes de devolver ao piloto: código recusável, imagem recusada ou ausente. Parou no limite ou a
  // versão final é inválida → adota a ÚLTIMA VERSÃO VÁLIDA (render sem problems guardado pela guarda em /out/valida).
  const secrets = [env.CLAUDE_CODE_OAUTH_TOKEN].filter(Boolean);
  const finalCheck = await returnIssues(work, kit, { secrets });
  const valid = join(studioOut, "valida");
  let source = work, from = "final";
  if ((limitHit || finalCheck.issues.length) && existsSync(join(valid, "src", "art"))) {
    const validCheck = await returnIssues(valid, kit, { secrets });
    if (!validCheck.issues.length) { source = valid; from = "ultima-valida"; }
  }
  const returnedText = JSON.parse(await readFile(join(work, "src", "texto.json"), "utf8").catch(() => "null"));
  const adoption = await adoptReturn(source, kit, { secrets });
  // Imagens recusadas ficam guardadas (fora do kit) para o reparo determinístico comparar com os ativos do motor.
  await keepRejectedImages(source, adoption.rejected, join(out, "recusados"));
  await rm(work, { recursive: true, force: true });
  return { stdout: result.stdout, stderr: result.stderr, code: result.code, ms, ...adoption, returnedText, source: from, limitHit: limitHit ?? null, finalIssues: finalCheck.issues, budget: monitor.status(),
    ...(agent === "claude" ? { trace: designerTrace(result.stdout) } : {}), ...(apiUsage ? { apiUsage } : {}) };
}

/** Copia as imagens recusadas na adoção para `dest` (nome seguro, só PNG/JPEG/WebP) — nunca para o kit. */
export async function keepRejectedImages(from, rejected, dest) {
  const kept = [];
  for (const item of rejected ?? []) {
    const name = item.file.startsWith("public/") ? item.file.slice("public/".length) : undefined;
    if (!name || !SAFE_NAME.test(name) || !/\.(png|jpe?g|webp)$/i.test(name)) continue;
    const bytes = await readFile(join(from, "public", name)).catch(() => undefined);
    if (!bytes || !magicOk(bytes) || bytes.length > RETURN_LIMITS.fileBytes) continue;
    await mkdir(dest, { recursive: true });
    await writeFile(join(dest, name), bytes);
    kept.push(name);
  }
  return kept;
}

/** Processo com saída capturada (nunca rejeita): { code, stdout, stderr }. */
export function runCapture(program, args, { input, timeoutMs = 600_000, env, onStdout } = {}) {
  return new Promise((resolve) => {
    const child = spawn(program, args, { stdio: ["pipe", "pipe", "pipe"], ...(env ? { env } : {}) });
    const out = [], err = [];
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    const decoder = new StringDecoder("utf8");
    child.stdout.on("data", (bytes) => { out.push(bytes); if (onStdout) { try { onStdout(decoder.write(bytes)); } catch { /* o monitor nunca derruba a sessão */ } } });
    child.stderr.on("data", (bytes) => err.push(bytes));
    child.stdin.on("error", () => undefined);
    child.once("error", (error) => { clearTimeout(timer); resolve({ code: -1, stdout: "", stderr: String(error?.message ?? error) }); });
    child.once("close", (code) => { clearTimeout(timer); resolve({ code, stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8") }); });
    child.stdin.end(input ?? "");
  });
}
