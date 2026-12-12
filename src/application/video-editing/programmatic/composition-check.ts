/**
 * Análise estática do código escrito pela IA (defesa em profundidade — a barreira REAL é o contêiner sem rede,
 * sem credenciais, raiz só leitura e limites). Pura (sem fs): roda no piloto, no worker e nos testes.
 * Recusa caminhos fora de src/video, imports fora da lista e APIs de rede/execução dinâmica/armazenamento.
 */
export type CompositionFile = { path: string; content: string };

const ALLOWED_IMPORT = [/^react$/, /^remotion$/, /^\.\.?\//];
/**
 * ARQUITETURA CRIATIVA UNIFICADA (oficial desde 12/12/2026): pacotes OFICIAIS do Remotion na mesma versão do núcleo,
 * three.js/react-three-fiber (3D) — instalados na imagem do worker para o estúdio (arquitetura unificada). A barreira real continua sendo o contêiner
 * (sem rede, raiz só leitura); a lista é fechada: nada além destes nomes exatos.
 */
export const EXPERIMENTAL_IMPORTS: readonly RegExp[] = [
  /^@remotion\/(transitions|motion-blur|three|paths|shapes|noise|media-utils)(\/[a-z0-9-]+)*$/, /^three$/, /^@react-three\/fiber$/,
];
export type CompositionCheckOptions = { /** Importações liberadas além da lista padrão (caminho experimental). */ extraImports?: readonly RegExp[]; /** Máx. de arquivos (padrão 8). */ maxFiles?: number };
const BANNED: [RegExp, string][] = [
  [/\bfetch\s*\(/, "rede (fetch)"], [/XMLHttpRequest|WebSocket|EventSource|navigator\.sendBeacon|RTCPeerConnection/, "rede"],
  [/\beval\s*\(|new\s+Function\s*\(|\bFunction\s*\(/, "execução dinâmica"], [/\bimport\s*\(/, "import dinâmico"], [/\brequire\s*\(/, "require"],
  [/\bprocess\.|globalThis|child_process|__non_webpack_require__/, "ambiente do processo"],
  [/localStorage|sessionStorage|indexedDB|document\.cookie|caches\./, "armazenamento"], [/window\.(location|open)|location\.href/, "navegação"],
  [/new\s+Worker\s*\(|SharedWorker|importScripts|serviceWorker/, "workers"], [/dangerouslySetInnerHTML/, "HTML bruto"],
  [/https?:\/\/|\/\/[a-z0-9-]+\.[a-z]{2,}\//i, "URL externa (materiais só por staticFile)"],
  [/<Audio\b|<Html5Audio\b/, "áudio na composição (voz e trilha são mixadas depois)"],
  [/\bconsole\s*\.|VORIX_LAYOUT/, "console (o registro de layout é exclusivo da raiz do kit)"],
  [/\bdocument\.|createTreeWalker|getComputedStyle/, "acesso direto ao DOM (use React/Remotion)"],
];
export const MAX_COMPOSITION_BYTES = 120_000;

/** Caminho relativo a src/video permitido (Video.tsx ou parts/<nome>.tsx), ou null. */
export function compositionPath(path: string): string | null {
  const rel = path.replace(/\\/g, "/").replace(/^\/+/, "").replace(/^src\/video\//, "");
  return /^(Video\.tsx|parts\/[A-Za-z0-9_-]+\.tsx?)$/.test(rel) ? rel : null;
}

export function checkComposition(files: readonly CompositionFile[], options: CompositionCheckOptions = {}): { ok: boolean; issues: string[]; bytes: number } {
  const issues: string[] = [];
  const allowed = [...ALLOWED_IMPORT, ...(options.extraImports ?? [])];
  const maxFiles = options.maxFiles ?? 8;
  let bytes = 0;
  if (!files.some((f) => compositionPath(f.path) === "Video.tsx")) issues.push("falta src/video/Video.tsx");
  if (files.length > maxFiles) issues.push(`arquivos demais (máx. ${maxFiles})`);
  for (const f of files) {
    const rel = compositionPath(f.path);
    if (!rel) { issues.push(`${f.path}: caminho não permitido`); continue; }
    bytes += Buffer.byteLength(f.content, "utf8");
    for (const m of f.content.matchAll(/(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]/g)) {
      const spec = (m[1] ?? m[2])!;
      if (!allowed.some((re) => re.test(spec))) issues.push(`${rel}: import não permitido "${spec}"`);
      const depth = rel.split("/").length - 1; // Video.tsx → 0; parts/x.tsx → 1
      if (spec.startsWith(".") && (spec.match(/\.\.\//g)?.length ?? 0) > depth + 1) issues.push(`${rel}: caminho relativo fora do kit "${spec}"`);
    }
    for (const [re, why] of BANNED) if (re.test(f.content)) issues.push(`${rel}: ${why}`);
  }
  if (bytes > MAX_COMPOSITION_BYTES) issues.push(`código grande demais (${bytes} bytes)`);
  return { ok: issues.length === 0, issues, bytes };
}
