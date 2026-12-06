// IMAGEM GERADA PELO CODEX (08/12/2026). Prova VWX-028b: a ferramenta nativa criou a imagem, mas a resposta do agente
// apontou outro nome de arquivo (mesma pasta). O piloto tratou como falha e gerou outra — imagem válida perdida, uma
// geração a mais. A ferramenta grava em generated_images/<threadId>/ (uma pasta por chamada do `codex exec`), então a
// imagem desta chamada é encontrada pela SESSÃO dela — nunca pela de outra marca ou execução em paralelo.

import { open, readdir, realpath, stat } from "node:fs/promises";
import { basename, isAbsolute, join, relative, sep } from "node:path";

/** Largura/altura de um PNG pelo cabeçalho (IHDR) — o host do piloto não tem sharp (recaptura local). */
export function pngSize(bytes) {
  if (!bytes || bytes.length < 24 || bytes[0] !== 0x89 || bytes.toString("ascii", 12, 16) !== "IHDR") return undefined;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/**
 * Largura/altura de PNG, JPEG ou WEBP pelo cabeçalho (09/12/2026, prova 028c: o gravador do site grava JPEG — com nome
 * .png — e a recaptura, que só lia PNG, descartou uma foto válida como "inválida").
 */
export function imageSize(bytes) {
  if (!bytes || bytes.length < 16) return undefined;
  const png = pngSize(bytes);
  if (png) return { ...png, format: "png" };
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) { offset += 1; continue; }
      const marker = bytes[offset + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { offset += 2; continue; }
      const length = bytes.readUInt16BE(offset + 2);
      // SOF0..SOF15 (exceto DHT 0xC4, JPG 0xC8, DAC 0xCC): altura e largura do quadro.
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        const height = bytes.readUInt16BE(offset + 5), width = bytes.readUInt16BE(offset + 7);
        return width && height ? { width, height, format: "jpeg" } : undefined;
      }
      if (length < 2) return undefined;
      offset += 2 + length;
    }
    return undefined;
  }
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP" && bytes.length >= 30) {
    const chunk = bytes.toString("ascii", 12, 16);
    if (chunk === "VP8X") return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3), format: "webp" };
    if (chunk === "VP8 ") return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff, format: "webp" };
    if (chunk === "VP8L") { const b = bytes.readUInt32LE(21); return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1, format: "webp" }; }
  }
  return undefined;
}

const IMAGE_EXT = /\.(png|jpe?g|webp)$/i;

/** Assinatura do arquivo (PNG, JPEG, WEBP): extensão certa com conteúdo de imagem de verdade. */
export async function isImageFile(path) {
  let handle;
  try {
    handle = await open(path, "r");
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(12), 0, 12, 0);
    if (bytesRead < 12) return false;
    const png = buffer[0] === 0x89 && buffer.toString("ascii", 1, 4) === "PNG";
    const jpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const webp = buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP";
    return png || jpeg || webp;
  } catch { return false; } finally { await handle?.close().catch(() => undefined); }
}

const inside = (root, path) => { const rel = relative(root, path); return Boolean(rel) && !rel.startsWith(`..${sep}`) && rel !== ".." && !isAbsolute(rel); };

/**
 * Caminho da imagem desta geração. 1º o que o Codex informou (dentro de generated_images, imagem válida); se não
 * existir/for inválido, a imagem mais recente DA SESSÃO (threadId) criada depois do início da chamada.
 * Devolve { asset, recovered? } — `recovered` descreve a recuperação (vai para o registro); sem imagem: erro.
 */
export async function resolveGeneratedImage({ claimed, threadId, generatedDir, startedMs }) {
  const root = await realpath(generatedDir);
  let claimedProblem;
  if (claimed && isAbsolute(claimed)) {
    try {
      const asset = await realpath(claimed);
      if (inside(root, asset) && IMAGE_EXT.test(asset) && (await isImageFile(asset))) return { asset };
      claimedProblem = inside(root, asset) ? "arquivo informado não é imagem válida" : "arquivo informado fora do diretório de imagens geradas";
    } catch { claimedProblem = "arquivo informado não existe"; }
  } else claimedProblem = claimed ? "caminho informado não é absoluto" : "resposta sem caminho de imagem";
  if (!threadId || !/^[\w-]{8,80}$/.test(threadId)) throw new Error(`Imagem gerada não localizada: ${claimedProblem} e a sessão do Codex é desconhecida`);
  const dir = join(root, threadId);
  let names = [];
  try { names = await readdir(dir); } catch { throw new Error(`Imagem gerada não localizada: ${claimedProblem} e a sessão ${threadId} não tem imagens`); }
  const candidates = [];
  for (const name of names.filter((item) => IMAGE_EXT.test(item))) {
    const path = join(dir, name);
    const info = await stat(path).catch(() => undefined);
    // Só o que esta chamada criou (folga de 5 s para relógio/arredondamento do sistema de arquivos).
    if (!info?.isFile() || info.mtimeMs < startedMs - 5000) continue;
    if (await isImageFile(path)) candidates.push({ path, mtimeMs: info.mtimeMs });
  }
  const newest = candidates.sort((a, b) => b.mtimeMs - a.mtimeMs)[0];
  if (!newest) throw new Error(`Imagem gerada não localizada: ${claimedProblem}; nenhuma imagem nova na sessão ${threadId}`);
  return { asset: newest.path, recovered: `${claimedProblem}${claimed ? ` ("${basename(claimed)}")` : ""} — usada a imagem criada nesta chamada (${basename(newest.path)}, sessão ${threadId.slice(0, 13)}…; ${candidates.length} imagem(ns) nova(s) na sessão)` };
}
