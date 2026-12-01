// Análise estática do código escrito pela IA (defesa em profundidade — a barreira REAL é o contêiner sem rede,
// sem credenciais, raiz só leitura e limites). Recusa imports fora da lista e APIs de rede/execução dinâmica/armazenamento.
// Uso: node check-code.mjs <pasta src/video> → JSON { ok, issues[] }
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ALLOWED = [/^react$/, /^remotion$/, /^\.\.?\//];
const BANNED = [
  [/\bfetch\s*\(/, "rede (fetch)"], [/XMLHttpRequest|WebSocket|EventSource|navigator\.sendBeacon/, "rede"],
  [/\beval\s*\(|new\s+Function\s*\(|\bFunction\s*\(/, "execução dinâmica"], [/\bimport\s*\(/, "import dinâmico"], [/\brequire\s*\(/, "require"],
  [/\bprocess\.|globalThis|child_process|__non_webpack_require__/, "ambiente do processo"],
  [/localStorage|sessionStorage|indexedDB|document\.cookie/, "armazenamento"], [/window\.(location|open)|location\.href/, "navegação"],
  [/new\s+Worker\s*\(|SharedWorker|importScripts/, "workers"], [/dangerouslySetInnerHTML/, "HTML bruto"],
  [/https?:\/\//, "URL externa (materiais só por staticFile)"],
];
const MAX_BYTES = 120_000;

export function checkCode(dir) {
  const issues = [];
  let total = 0;
  const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else check(p); } };
  const check = (file) => {
    const rel = relative(dir, file);
    if (!/\.(tsx?|json)$/.test(file)) { issues.push(`${rel}: tipo de arquivo não permitido`); return; }
    const src = readFileSync(file, "utf8");
    total += src.length;
    for (const m of src.matchAll(/(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]/g)) {
      const spec = m[1] ?? m[2];
      if (!ALLOWED.some((re) => re.test(spec))) issues.push(`${rel}: import não permitido "${spec}"`);
      if (spec.startsWith(".") && /\.\.\/\.\.\/\.\./.test(spec)) issues.push(`${rel}: caminho relativo fora do kit "${spec}"`);
    }
    for (const [re, why] of BANNED) if (re.test(src)) issues.push(`${rel}: ${why}`);
  };
  walk(dir);
  if (total > MAX_BYTES) issues.push(`código grande demais (${total} bytes)`);
  return { ok: issues.length === 0, issues, bytes: total };
}

import { fileURLToPath } from "node:url";
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1] && process.argv[2]) console.log(JSON.stringify(checkCode(process.argv[2])));
