// PEDIDO DE PREPARO DE MATERIAL (estúdio, 12/12/2026) — roda DENTRO do contêiner do estúdio (sem rede).
//   node /kit/ferramentas/preparar.mjs recorte <original> <saida.png> [pessoa|peca|peca-inteira]
//   node /kit/ferramentas/preparar.mjs gravacao <receita.json>
// Grava o pedido em /kit/pedidos/<id>.json e espera a resposta (<id>.resposta.json) do serviço de preparo, que roda FORA
// da sessão (contêiner próprio, memória dedicada). Termina com UMA linha JSON: a resposta do serviço ou o erro.
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";

const DIR = process.env.VORIX_PEDIDOS_DIR || "/kit/pedidos";
const done = (r, code = 0) => { console.log(JSON.stringify(r)); process.exit(code); };

/** Pedido validado a partir dos argumentos (puro, testado). */
export function requestFromArgs(argv) {
  const [kind, ...rest] = argv;
  if (kind === "recorte") {
    const [arquivo, saida, modo = "pessoa"] = rest;
    if (!arquivo || !saida) return { error: "uso: preparar.mjs recorte <original> <saida.png> [pessoa|peca|peca-inteira]" };
    if (!/^\/kit\/(acervo|public)\/[^\0]+\.(jpe?g|png|webp)$/i.test(arquivo) || arquivo.includes("..")) return { error: "o original precisa estar em /kit/acervo ou /kit/public (jpg, png ou webp)" };
    if (!/^[\w.-]{1,80}\.png$/.test(saida.replace(/^\/kit\/public\//, ""))) return { error: "saída = nome de arquivo .png (vai para /kit/public)" };
    if (!["pessoa", "peca", "peca-inteira"].includes(modo)) return { error: `modo desconhecido: ${modo}` };
    return { tipo: "recorte", arquivo, saida: saida.replace(/^\/kit\/public\//, ""), modo };
  }
  if (kind === "gravacao") {
    const [file] = rest;
    if (!file) return { error: "uso: preparar.mjs gravacao <receita.json>" };
    let passos;
    try { passos = JSON.parse(readFileSync(file, "utf8")).passos; } catch (e) { return { error: `receita inválida: ${String(e?.message ?? e).slice(0, 160)}` }; }
    if (!Array.isArray(passos) || !passos.length) return { error: "receita sem passos" };
    return { tipo: "gravacao", passos: passos.slice(0, 16) };
  }
  return { error: "uso: preparar.mjs recorte|gravacao …" };
}

async function main() {
  const req = requestFromArgs(process.argv.slice(2));
  if (req.error) done({ ok: false, error: req.error }, 2);
  mkdirSync(DIR, { recursive: true });
  const id = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  // Escrita atômica: o serviço só vê o pedido completo.
  writeFileSync(join(DIR, `${id}.tmp`), JSON.stringify(req));
  renameSync(join(DIR, `${id}.tmp`), join(DIR, `${id}.json`));
  const answer = join(DIR, `${id}.resposta.json`);
  const deadline = Date.now() + 14 * 60_000;
  while (Date.now() < deadline) {
    if (existsSync(answer)) { try { const r = JSON.parse(readFileSync(answer, "utf8")); done(r, r.ok ? 0 : 1); } catch { /* ainda escrevendo */ } }
    await new Promise((r) => setTimeout(r, 1500));
  }
  done({ ok: false, error: "o serviço de preparo não respondeu em 14 min (o pedido segue na fila; confira depois se o arquivo apareceu)" }, 1);
}

if (process.argv[1] && process.argv[1].endsWith("preparar.mjs")) main();
