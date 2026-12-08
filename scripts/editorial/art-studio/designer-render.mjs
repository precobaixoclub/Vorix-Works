// RENDER DO DESIGNER com guarda (07/12/2026, limites efetivos do designer): é o `node render.mjs` que o designer chama na
// sessão dele (contêiner do servidor). Antes de gastar um render:
//   - nome reservado em public/ (logo*, M1…, P1…, R1…, G1…, _*) → recusa com o motivo (a mesma regra da adoção do piloto);
//   - staticFile("…") apontando para arquivo inexistente → recusa com arquivo:linha (antes o render dava 404 sem causa);
//   - nada mudou desde o último render → recusa SEM contar (render repetido não melhora nada);
//   - limite de renders da sessão (_limites.json, escrito pelo executor) → recusa e pede para finalizar.
// Depois do render: a versão SEM problems é guardada em <out>/valida (código + imagens novas) — o executor adota essa
// versão se a sessão parar num limite. Imprime o estado do orçamento que o executor mantém em <out>/_orcamento.json.
// Esta guarda ajuda o designer a não desperdiçar; a SEGURANÇA continua no executor (adoção restrita, restauração do kit,
// render final do piloto no contêiner isolado) — mexer aqui não dá acesso a nada.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const K = process.env.VORIX_KIT_DIR || "/kit";
const O = process.env.VORIX_OUT_DIR || "/out";
const say = (result) => { console.log(JSON.stringify(result)); process.exit(0); };
const budgetText = () => { try { return JSON.parse(readFileSync(join(O, "_orcamento.json"), "utf8")).text; } catch { return undefined; } };

const inv = JSON.parse(readFileSync(join(K, "inventario.json"), "utf8"));
const own = new Set([...inv.logos, ...inv.captures, ...inv.products, ...inv.references, ...inv.generated].map((item) => item.file).concat(["_contato.jpg", "_anterior.jpg"]));
const pub = readdirSync(join(K, "public")).filter((file) => file !== "fonts" && statSync(join(K, "public", file)).isFile());
const bad = pub.filter((file) => !own.has(file) && /^(logo|[MPRG][0-9]+[.]|_)/i.test(file));
if (bad.length) say({ ok: false, kind: "code", error: `imagem com nome reservado em public/: ${bad.join(", ")} — o motor recusa: o logo entra só por um arquivo do motor (logo-N.png, logo-negativo.png ou a versão -sem-margem já recortada; tamanho por CSS) e as outras imagens precisam de outro nome (ex.: recorte-P1.png)` });

if (!existsSync(join(K, "src", "art", "Art.tsx"))) say({ ok: false, kind: "code", error: "src/art/Art.tsx ainda não existe — escreva o arquivo inteiro com Write (export const Art: React.FC) e renderize na mesma resposta (este pedido não contou como render)" });
const files = [];
const walk = (dir) => { for (const entry of readdirSync(dir, { withFileTypes: true })) { const path = join(dir, entry.name); if (entry.isDirectory()) walk(path); else if (/[.](tsx?|css)$/.test(entry.name)) files.push(path); } };
walk(join(K, "src", "art"));
files.sort();
const missing = [];
for (const file of files) {
  const code = readFileSync(file, "utf8");
  for (const match of code.matchAll(/staticFile[(]\s*["'`]([^"'`$]+)["'`]\s*[)]/g)) {
    const name = match[1].replace(/^[/]+/, "");
    if (!existsSync(join(K, "public", ...name.split("/")))) missing.push(`${file.slice(K.length + 1).replace(/\\/g, "/")}:${code.slice(0, match.index).split("\n").length} staticFile("${name}")`);
  }
}
if (missing.length) say({ ok: false, kind: "code", error: `a arte usa arquivo que não existe em public/: ${missing.join(", ")} — devolva o arquivo com nome novo ou troque a referência` });

const limits = existsSync(join(K, "_limites.json")) ? JSON.parse(readFileSync(join(K, "_limites.json"), "utf8")) : {};
const stateFile = join(O, "_renders.json");
const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : { count: 0, last: "" };
const hash = createHash("sha256");
for (const file of files) hash.update(file).update(readFileSync(file));
for (const file of pub.filter((item) => !own.has(item)).sort()) hash.update(file).update(readFileSync(join(K, "public", file)));
const digest = hash.digest("hex");
if (digest === state.last) say({ ok: false, kind: "budget", error: "nada mudou desde o último render — mude o código ou as imagens antes de renderizar (este pedido não contou como render)", budget: budgetText() });
if (limits.renders && state.count >= limits.renders) say({ ok: false, kind: "budget", error: `limite de ${limits.renders} renders desta sessão atingido — finalize agora com a resposta final; a última versão sem problemas está preservada (este pedido não contou como render)`, budget: budgetText() });
state.count += 1;
state.last = digest;
mkdirSync(O, { recursive: true });
writeFileSync(stateFile, JSON.stringify(state));

// Texto aprovado (texto.json) → texto obrigatório conferido no render (o mesmo que o render final do piloto faz).
const brief = JSON.parse(readFileSync(join(K, "src", "brief.json"), "utf8"));
if (existsSync(join(K, "src", "texto.json"))) {
  try {
    const text = JSON.parse(readFileSync(join(K, "src", "texto.json"), "utf8"));
    brief.screens = [{ mustInclude: Object.fromEntries(["headline", "support", "cta"].filter((key) => text[key]).map((key) => [key, text[key]])) }];
    writeFileSync(join(K, "src", "brief.json"), JSON.stringify(brief));
  } catch (error) { console.error(`texto.json ilegível: ${error.message}`); }
}
// VORIX_RENDER_ART: outro executor do MESMO render (o operador local da prova renderiza no contêiner do servidor) — a guarda
// acima e a versão válida abaixo são as mesmas. A saída intermediária do render (empacotador, navegador) NÃO volta ao
// designer: só a linha final (cada linha devolvida fica no contexto de todas as chamadas seguintes).
const run = spawnSync(process.execPath, [process.env.VORIX_RENDER_ART || join(K, "render-art.mjs")], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 26 });
const lines = String(run.stdout ?? "").trim().split("\n");
let result;
try { result = JSON.parse(lines.at(-1)); } catch { result = { ok: false, error: `${lines.slice(-3).join(" ")} ${String(run.stderr ?? "").slice(-300)}`.trim().slice(-600) || "render sem resultado" }; }
// RENDER SEM RESULTADO (07/12/2026, PBC-023 r2): a execução voltou "{}" — sem imagem, sem medidas e sem erro — e o
// designer gastou 3 respostas procurando uma prévia que não existia. Resultado sem `ok` (ou falha de infraestrutura) não é
// defeito do código dele: vira erro explícito e o render é DEVOLVIDO ao orçamento (a mesma frase "não contou como render"
// que o monitor do executor reconhece).
if (typeof result?.ok !== "boolean" || (!result.ok && result.kind === "infra")) {
  state.count -= 1;
  state.last = "";
  writeFileSync(stateFile, JSON.stringify(state));
  say({ ok: false, kind: "infra", error: `o render não devolveu resultado (falha de infraestrutura, não do seu código)${result?.error ? `: ${String(result.error).slice(-300)}` : ""} — rode o mesmo render de novo, sem mudar nada (este pedido não contou como render)`, budget: budgetText() });
}
if (!result.ok && result.error) result.error = String(result.error).slice(-900);
// PRODUTO PEQUENO (07/12/2026, CMKV-020): o Quality Gate só reconhece o produto pela foto oficial (P1.png…) e barra abaixo
// de 12% da arte (FIDELITY_LIMITS.minProductCoverage). Na r1 o designer recortou a foto num arquivo novo, o render não
// acusou nada e a peça caiu numa rodada de correção inteira. Agora o próprio render dele acusa, com a mesma conta do Gate.
const productFiles = new Set(inv.products.map((item) => item.file));
if (result.ok && productFiles.size) {
  const shown = (result.screens?.[0]?.images ?? []).map((line) => String(line).match(/^(\S+) @-?\d+,-?\d+ (\d+)x(\d+)/))
    .filter((match) => match && productFiles.has(match[1])).map((match) => ({ file: match[1], share: (Number(match[2]) * Number(match[3])) / (1080 * 1350) }))
    .sort((a, b) => b.share - a.share)[0];
  // Recorte salvo em arquivo novo: o motor confere pixel a pixel se é recorte EXATO da foto oficial (aí conta como o
  // produto). Aqui não há como conferir — vai como lembrete, não como problema.
  const derived = (result.screens?.[0]?.images ?? []).map((line) => String(line).match(/^(\S+) @-?\d+,-?\d+ (\d+)x(\d+)/))
    .filter((match) => match && !own.has(match[1]) && (Number(match[2]) * Number(match[3])) / (1080 * 1350) >= 0.12).map((match) => match[1]);
  if ((!shown || shown.share < 0.12) && derived.length) result.toConfirm = [...(result.toConfirm ?? []), `${derived[0]} só conta como o produto se for recorte EXATO de uma foto P… (sem redimensionar, recolorir, retocar nem tirar o fundo) — o motor confere pixel a pixel; se não for, o Quality Gate barra produto abaixo de 12%`];
  else if (!shown || shown.share < 0.12) result.problems = [...(result.problems ?? []), `produto oficial pequeno: ${shown ? `${shown.file} ocupa ${Math.round(shown.share * 100)}% da arte` : "nenhuma foto oficial (P1.png…) na arte"} — o Quality Gate exige 12%; amplie/recorte o próprio arquivo P… por CSS (overflow hidden + escala/objectPosition) ou use um recorte EXATO dele em arquivo novo`];
}
if (result.ok && !(result.problems ?? []).length) {
  rmSync(join(O, "valida"), { recursive: true, force: true });
  cpSync(join(K, "src", "art"), join(O, "valida", "src", "art"), { recursive: true });
  mkdirSync(join(O, "valida", "public"), { recursive: true });
  for (const file of pub.filter((item) => !own.has(item))) cpSync(join(K, "public", file), join(O, "valida", "public", file));
  writeFileSync(join(O, "valida", "render.json"), JSON.stringify({ render: state.count, digest }));
  result.preserved = `versão válida guardada (render ${state.count})`;
}
result.render = `${state.count}${limits.renders ? ` de ${limits.renders}` : ""}`;
const budget = budgetText();
if (budget) result.budget = budget;
console.log(JSON.stringify(result));
