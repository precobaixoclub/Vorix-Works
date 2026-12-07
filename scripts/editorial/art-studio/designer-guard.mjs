// GUARDA DE FERRAMENTAS DO DESIGNER (07/12/2026, eficiência; antes read-once-hook.mjs): gancho PreToolUse do Claude Code na
// sessão do designer. Bloqueia (código 2, motivo no stderr, que o modelo recebe) as operações que o rastro da CMKV-030b
// mostrou gastarem chamadas sem produzir arte — cada chamada reenvia todo o histórico, então uma chamada inútil custa o
// contexto inteiro (~35 mil tokens em média na 030b):
//   1. LIMITE: na última chamada permitida pelo executor, só a resposta final (StructuredOutput) — a última versão válida
//      já está guardada; sem isso a sessão é morta no limite e a resposta (conceito, texto, decisões) se perde.
//   2. RESERVA DE RENDER: nenhum render até 40% das chamadas → só escrever o código e renderizar (na 030b-T2 a melhoria
//      gastou o orçamento inteiro lendo e explorando, sem render — nada aproveitado).
//   3. CONTEÚDO QUE JÁ ESTÁ NO PEDIDO OU NA SAÍDA DO RENDER: texto.json, brief.*, inventario.json, limites, código do
//      kit (index.tsx, render*.mjs, imagem.mjs) e checks.json (as medidas saem na linha do render) — 4 chamadas na 030b.
//   4. EXPLORAÇÃO PELO SHELL: ls/find/cat/head/tail… (a lista de arquivos está no pedido; Glob/Grep/LS ficam desligados
//      pelo executor).
//   5. RELEITURA de arquivo que não mudou (mesmo trecho, mesmos mtime e tamanho) — a prévia relida 3 vezes na 030b.
// Estado: <out>/_orcamento.json (escrito pelo monitor do executor a cada chamada) e <out>/_renders.json (guarda do render).
// VORIX_KIT_DIR (padrão: diretório atual), VORIX_OUT_DIR (padrão: <kit>/out), VORIX_READ_STATE (estado das leituras).
// Não é fronteira de segurança (isso é a adoção restrita do piloto): só evita desperdício previsível.
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const KIT = resolve(process.env.VORIX_KIT_DIR || process.cwd());
const OUT = resolve(process.env.VORIX_OUT_DIR || join(KIT, "out"));
export const RENDER_RESERVE = 0.4;
const PROVIDED = /^(src\/(texto\.json|brief\.(json|ts)|index\.tsx|Root\.tsx)|inventario\.json|_limites\.json|render(-art|-local)?\.mjs|imagem\.mjs|(out\/)?(checks\.json|_renders\.json|_orcamento\.json|render-\d+))$/i;
const EXPLORE = /^\s*(ls|dir|find|tree|cat|head|tail|less|more|wc|stat|file|du|pwd|grep|rg|identify|type)\b/i;
const RENDER = /\brender(?:-local)?\.mjs\b/;
const FINAL = new Set(["StructuredOutput"]);

const json = (path) => { try { return JSON.parse(readFileSync(path, "utf8")); } catch { return undefined; } };
const deny = (reason) => { process.stderr.write(reason); process.exit(2); };
const rel = (path) => { const abs = isAbsolute(path) ? resolve(path) : resolve(KIT, path); const r = relative(KIT, abs).replace(/\\/g, "/"); return r.startsWith("..") ? undefined : r; };
const outRel = (path) => { const abs = isAbsolute(path) ? resolve(path) : resolve(KIT, path); const r = relative(OUT, abs).replace(/\\/g, "/"); return r.startsWith("..") ? undefined : `out/${r}`; };

/** Decisão pura (testada): undefined = liberado; texto = motivo do bloqueio. */
export function guardDecision({ tool, input = {}, budget, renders = 0, limits = {}, renderCommand = "node render.mjs", kitRel, outRelPath }) {
  if (FINAL.has(tool)) return undefined;
  const maxCalls = Number(limits.modelCalls) || 0;
  const calls = Number(budget?.modelCalls) || 0;
  if (maxCalls && calls >= maxCalls) return `Limite de ${maxCalls} chamadas desta sessão: responda AGORA só com a resposta final (a última versão renderizada sem problems já está guardada e é a que vale).`;
  const command = String(input.command ?? "");
  // O próprio código (src/art) pode ser escrito e LIDO na reserva: o Edit exige ter lido o arquivo antes.
  const writesArt = (tool === "Write" || tool === "Edit" || tool === "MultiEdit" || tool === "Read") && /^src\/art\//.test(kitRel ?? "");
  const isRender = tool === "Bash" && RENDER.test(command);
  if (maxCalls && renders === 0 && calls >= Math.ceil(maxCalls * RENDER_RESERVE) && !writesArt && !isRender) {
    return `Renderize agora: ${calls} de ${maxCalls} chamadas usadas e nenhum render — sem render nada do que foi feito é aproveitado. Nesta resposta: escreva/termine o src/art/Art.tsx (Write/Edit) e rode \`${renderCommand}\`; depois olhe a prévia.`;
  }
  if (tool === "Read") {
    const target = kitRel ?? outRelPath;
    if (target && (PROVIDED.test(target) || /^public\/fonts\//.test(target))) return `Leitura desnecessária (${target}): esse conteúdo já está no pedido (texto aprovado, inventário, limites, fontes) ou na própria linha do render (problems e as medidas de cada texto e imagem). Siga sem abrir.`;
  }
  if (tool === "Bash" && !isRender) {
    if (EXPLORE.test(command) || /\b(checks\.json|inventario\.json|texto\.json|brief\.json)\b/.test(command)) return "Exploração bloqueada: a lista de arquivos, o texto aprovado e as medidas já estão no pedido e na saída do render. Use os nomes do inventário direto no staticFile.";
  }
  return undefined;
}

// Executado como gancho (node designer-guard.mjs); importado nos testes, só expõe guardDecision.
const main = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
let raw = "";
if (main) process.stdin.setEncoding("utf8");
if (main) process.stdin.on("data", (chunk) => { raw += chunk; });
if (main) process.stdin.on("end", () => {
  let event;
  try { event = JSON.parse(raw); } catch { process.exit(0); }
  const tool = String(event?.tool_name ?? "");
  const input = event?.tool_input ?? {};
  const path = String(input.file_path ?? input.path ?? "");
  const status = json(join(OUT, "_orcamento.json"));
  const limits = status?.limits ?? json(join(KIT, "_limites.json")) ?? json(join(OUT, "_limites.json")) ?? {};
  const renders = Number(json(join(OUT, "_renders.json"))?.count) || 0;
  const renderCommand = existsSync(join(KIT, "render-local.mjs")) ? "node render-local.mjs" : existsSync(join(KIT, "render.mjs")) ? `node ${KIT === "/kit" ? "/kit/" : ""}render.mjs` : "node render.mjs";
  const reason = guardDecision({ tool, input, budget: status, renders, limits, renderCommand, kitRel: path ? rel(path) : undefined, outRelPath: path ? outRel(path) : undefined });
  if (reason) deny(reason);
  if (tool !== "Read" || !path || !existsSync(path)) process.exit(0);
  // Releitura de arquivo inalterado (o mesmo trecho).
  const info = statSync(path);
  const signature = `${info.mtimeMs}:${info.size}`;
  const key = `${resolve(path)}|${input.offset ?? ""}|${input.limit ?? ""}|${input.pages ?? ""}`;
  const stateFile = process.env.VORIX_READ_STATE || join(tmpdir(), `vorix-leituras-${String(event.session_id ?? "sessao").replace(/[^\w-]/g, "")}.json`);
  const state = json(stateFile) ?? {};
  if (state[key] === signature) deny(`Leitura bloqueada: você já leu ${basename(path)} e ele não mudou desde então. Use o que já leu (ele pode ser lido de novo depois de mudar, ex.: a prévia após um novo render).`);
  state[key] = signature;
  writeFileSync(stateFile, JSON.stringify(state));
  process.exit(0);
});
