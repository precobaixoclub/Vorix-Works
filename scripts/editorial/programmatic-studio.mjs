/**
 * ESTÚDIO DO CLAUDE (03/12/2026): o Claude trabalha como no terminal — edita a composição, renderiza prévias, OLHA os
 * quadros e corrige quantas vezes precisar — num contêiner isolado da imagem do worker (kit, Remotion, Chromium):
 * rede Docker interna cuja única saída é o filtro (studio/egress-proxy.mjs) que só alcança a API do Claude; sem senhas
 * do Vorix, sem banco, sem o servidor. Só a cópia da pasta do job é gravável. Ligado por VORIX_VIDEO_STUDIO=on.
 */
import { spawn } from "node:child_process";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { CLAUDE } from "./claude-ask.mjs";
import { COMMERCIAL_LANGUAGE_RULE, CONCEPT_CHANGE_RULE, KIT_FAMILIES_LINE, PRODUCT_PHOTO_RULE, REFERENCES_RULE } from "./creative-common.mjs";

/** Sessões do estúdio desta execução (medição; lida pelo piloto de vídeo no fim da peça). */
export const STUDIO_CALLS = [];
const envNum = (name, min, max, fallback) => { const n = Number(process.env[name]); return Number.isFinite(n) && n >= min && n <= max ? n : fallback; };
/**
 * TETOS OPERACIONAIS (12/12/2026, configuráveis): produção = como sempre (50 turnos, sem teto de consumo, salvo
 * VORIX_STUDIO_MAX_TURNS / VORIX_STUDIO_BUDGET_USD). REFAÇÃO = editor único com teto próprio: VORIX_STUDIO_REDO_MAX_TURNS
 * (padrão 16; as refações v4–v6 da PBC-029 usaram 7–10 turnos SÓ para conferir uma edição já feita) e
 * VORIX_STUDIO_REDO_BUDGET_USD (padrão US$ 0,90 de equivalente de tabela; v4–v6: US$ 0,25–0,39 por sessão). Ao bater o
 * teto o CLI para e a refação devolve DIAGNÓSTICO (nenhuma outra IA é chamada).
 */
export const STUDIO = { network: "vorix-estudio", proxy: "http://vorix-estudio-proxy:3128", tools: "/opt/vorix-claude/tools", minutes: 30, uid: 1000,
  maxTurns: envNum("VORIX_STUDIO_MAX_TURNS", 4, 80, 50), budgetUsd: envNum("VORIX_STUDIO_BUDGET_USD", 0.05, 20, null),
  redoMaxTurns: envNum("VORIX_STUDIO_REDO_MAX_TURNS", 4, 40, 16), redoBudgetUsd: envNum("VORIX_STUDIO_REDO_BUDGET_USD", 0.05, 10, 0.9), redoMinutes: envNum("VORIX_STUDIO_REDO_MINUTES", 5, 30, 20) };
// Produção (12/12/2026): o estúdio devolve também o VEREDITO sobre a última prévia (julgamento obrigatório do modo estúdio,
// sem chamada extra) e a mudança de conceito, se houve (vai para a revalidação).
const SCHEMA = { type: "object", additionalProperties: false, required: ["summary", "renders", "done", "publishable", "issues", "conceptChange"],
  properties: { summary: { type: "string" }, renders: { type: "integer" }, done: { type: "boolean" }, publishable: { type: "boolean" }, issues: { type: "array", maxItems: 8, items: { type: "string" } }, conceptChange: { type: "string" } } };

/** Pedido do cliente INTEIRO nas instruções (12/12/2026: era cortado em 600 caracteres e a IA perdia itens). Acima do
 * limite técnico o excedente não some em silêncio: o texto integral vai para um arquivo do kit e o prompt avisa. */
export const REDO_TEXT_LIMIT = 12000;
export function redoText(redo) {
  const text = String(redo ?? "");
  return text.length <= REDO_TEXT_LIMIT ? text : `${text.slice(0, REDO_TEXT_LIMIT)} [PEDIDO CONTINUA: ${text.length - REDO_TEXT_LIMIT} caracteres a mais — leia o texto integral em /kit/pedido.txt]`;
}

/** Competências selecionadas (texto do pacote) → arquivos do kit, um por competência (o estúdio lê só a que usar). */
export function skillFiles(text) {
  const out = [];
  // Cabeçalho de competência = id com hífen (motion-art-direction, vorix-receitas); subtítulos internos ("### 1") seguem
  // dentro da competência anterior.
  for (const sec of String(text ?? "").split(/\n(?=### )/)) {
    const m = /^### (?:SKILL )?([a-z][a-z0-9]*(?:-[a-z0-9]+)+)(?: — (.*))?/.exec(sec.trim());
    if (m) out.push({ id: m[1], why: (m[2] ?? "").split("\n")[0].slice(0, 120), body: sec.trim() });
    else if (out.length && /^### /.test(sec.trim())) out[out.length - 1].body += `\n${sec.trim()}`;
  }
  return out;
}
/** Saída do estúdio na REFAÇÃO: pedido resolvido?, falas novas (cena 1-based), escopo/justificativa e diagnóstico. */
export const REDO_SCHEMA = { type: "object", additionalProperties: false, required: ["summary", "renders", "done", "resolved", "diagnosis", "scope", "justification", "copy"],
  properties: { summary: { type: "string" }, renders: { type: "integer" }, done: { type: "boolean" }, resolved: { type: "boolean" }, diagnosis: { type: "string" },
    scope: { type: "string", enum: ["local", "amplo"] }, justification: { type: "string" },
    copy: { type: "array", maxItems: 8, items: { type: "object", additionalProperties: false, required: ["scene", "headline", "voice"], properties: { scene: { type: "integer" }, headline: { type: "string" }, voice: { type: "string" } } } } } };

/**
 * Motivo de encerramento da sessão (puro, testado): resolvido / não resolvido / teto de turnos / teto de consumo /
 * sem progresso (verificação) / erro. `checks` = linhas de /out/checks.jsonl.
 */
export function stopReason(res, output, checks = []) {
  const sub = String(res?.subtype ?? "");
  if (/max_turns/.test(sub)) return "teto de turnos";
  if (/budget/.test(sub)) return "teto de consumo";
  if (!res) return "sem resposta do estúdio";
  if (res.is_error || (sub && sub !== "success")) return `erro (${sub || "desconhecido"})`;
  if (output?.done && output?.resolved !== false) return "resolvido";
  const last = checks.filter((c) => c?.ok).slice(-3);
  if (last.length >= 3 && last[2].defects >= last[0].defects && last[1].defects >= last[0].defects) return "sem progresso";
  return "não resolvido";
}

function run(cmd, args, { timeoutMs, input, env } = {}) {
  return new Promise((ok) => {
    const p = spawn(cmd, args, { shell: false, stdio: ["pipe", "pipe", "pipe"], ...(env ? { env } : {}) });
    const o = [], e = [];
    const timer = setTimeout(() => p.kill("SIGKILL"), timeoutMs ?? 120_000);
    p.stdout.on("data", (b) => o.push(b)); p.stderr.on("data", (b) => e.push(b));
    p.stdin.on("error", () => undefined); // contêiner que morre cedo não derruba o piloto (o erro sai no stderr)
    p.stdin.end(input ?? "");
    p.on("close", (code) => { clearTimeout(timer); ok({ code, stdout: Buffer.concat(o).toString(), stderr: Buffer.concat(e).toString() }); });
  });
}

export function studioPrompt({ brief, measured = [], words = [], seconds, redo, skills = [] }) {
  return [
    `Você é o diretor de motion e editor deste Reels (${seconds ?? brief.seconds}s, 1080x1920, 30 fps) da marca ${brief.brand?.name}. Trabalhe como num estúdio: edite, renderize, OLHE e corrija até ficar com nível de agência — o vídeo que faz a pessoa parar o scroll.`,
    `PAUTA: ${JSON.stringify(brief.idea)}`, brief.concept ? `CONCEITO ESCOLHIDO: ${JSON.stringify(brief.concept)}` : "",
    `FATOS (únicos dados permitidos; número fora daqui reprova o vídeo): ${JSON.stringify(brief.facts ?? [])}`,
    `MARCA: ${JSON.stringify({ palette: brief.brand?.palette, design: brief.brand?.design, tone: brief.brand?.tone })}`,
    `ONDE ESTÁ TUDO: composição atual em /kit/src/video (Video.tsx e parts/*.tsx — SÓ aí você edita). Biblioteca e receitas em /kit/src/lib/vorix (leia antes de reinventar). Materiais reais em /kit/public e a lista em /kit/src/lib/vorix/materials.ts. Tempos das cenas em /kit/src/lib/vorix/timing.ts (presos à locução já gravada: NÃO altere).`,
    words.length ? `LOCUÇÃO GRAVADA (palavra início–fim em s): ${words.map((w) => `${w.word} ${Number(w.start).toFixed(2)}–${Number(w.end).toFixed(2)}`).join(", ")}` : "",
    redo ? `REFAÇÃO PEDIDA PELO CLIENTE (prioridade máxima): "${redoText(redo)}". A composição em /kit/src/video já traz uma primeira edição para isso. Renderize, confira nas prévias que o pedido ficou resolvido de verdade e corrija o que faltar; NÃO mude o que o cliente não pediu (copy das outras cenas, materiais, estrutura).` : "",
    measured.length ? `PROBLEMAS MEDIDOS NA PRÉVIA ATUAL (resolva todos): ${measured.join(" | ")}` : "",
    `RENDERIZAR: node /kit/render.mjs preview 0,15,30,45,60,... (quadros a 30 fps; até 12 por vez) → /out/sheet.jpg (prancha) e /out/q-<quadro>.jpg. Olhe a PRANCHA com Read e de verdade: legibilidade, hierarquia, ritmo, movimento entre quadros, uso das fotos reais (sem distorcer, sem cobrir a estampa/produto), cores da marca, logo no fecho, chamada legível. Quadro individual (q-<quadro>.jpg) só para conferir um detalhe que a prancha não mostra.`,
    `REGRAS: fotos reais nunca são redesenhadas nem esticadas; texto na tela curto e alinhado à fala; nada de número fora dos FATOS; mantenha a ordem e o sentido das cenas (a voz já está gravada); texto, selo ou carimbo nunca em cima da estampa/produto da foto.`,
    // MESMAS capacidades e restrições do Diretor Criativo (creative-common.mjs) — sem instrução oposta entre os dois.
    PRODUCT_PHOTO_RULE, COMMERCIAL_LANGUAGE_RULE, CONCEPT_CHANGE_RULE, REFERENCES_RULE, KIT_FAMILIES_LINE,
    skills.length ? `COMPETÊNCIAS SELECIONADAS PARA ESTE CONCEITO (texto integral em /kit/competencias/<id>.md — abra só a que for aplicar): ${skills.map((k) => `${k.id}${k.why ? ` (${k.why})` : ""}`).join("; ")}.` : "",
    // Liberdade técnica (12/12/2026): sem obrigação de usar todos os materiais nem ilustrações; a proposta é a do conceito.
    `LIBERDADE TÉCNICA (você é o motion designer, não um montador de slides): componentes do kit, composições próprias em código, câmera, profundidade, tipografia cinética, partículas e transições desenhadas — o que servir ao conceito. Cada plano precisa de um motivo para existir; repetição e foto parada com texto por cima só quando forem intenção do conceito.`,
    // 04/12/2026: "tá gastando muito token… fazendo via terminal gasta bem menos" — cada passo reenvia a sessão inteira;
    // o estúdio trabalha como no terminal: lê só o que usa, muda em poucas edições, olha a prancha e para quando está bom.
    `COMO NO TERMINAL (cada passo seu reenvia a sessão inteira — seja econômico sem baixar o nível): leia Video.tsx e só a parte da biblioteca que for usar; planeje tudo o que vai mudar e faça em POUCAS edições (de preferência uma reescrita de cada arquivo por rodada), não em dezenas de edições pequenas; não releia arquivo que não mudou; não renderize de novo sem ter mudado algo. Rodada = editar → renderizar a prancha → olhar → anotar o que está errado. Normalmente 2 rodadas bastam; nunca passe de 4. Pare assim que a prancha estiver com nível de agência. Deixe o código final renderizando sem erro.`,
    `No fim devolva: summary (o que melhorou, 2 frases), renders (quantas prévias renderizou), done (true se a última prévia renderizou sem erro), publishable (o SEU julgamento da última prévia: está pronto para ir ao cliente como anúncio profissional? seja honesto — false se houver defeito visível, execução pobre/repetitiva ou proposta descaracterizada), issues (motivos objetivos quando publishable=false; [] quando true) e conceptChange ("" se o conceito foi executado como proposto).`,
  ].filter(Boolean).join("\n");
}

/**
 * ESTÚDIO NA REFAÇÃO (12/12/2026): EDITOR ÚNICO. Recebe o contexto em camadas (marca, briefing, decisões aprovadas,
 * estado medido, motivo, histórico) — não o pacote criativo inteiro — e edita SÓ os trechos do pedido com a ferramenta
 * de edição localizada. Para pelos critérios objetivos: pedido resolvido na prancha + verificação sem regressão +
 * compilou; sem progresso ou no teto = diagnóstico.
 */
export function studioRedoPrompt({ brief, context = "", measured = [], words = [], seconds, redo, scenes = [], technical = [], maxTurns = STUDIO.redoMaxTurns }) {
  const focus = scenes.length ? ` Foco: cena(s) ${scenes.join(", ")} (mapa das cenas no ESTADO ATUAL).` : "";
  return [
    `Você é o editor de motion responsável por UMA REFAÇÃO pedida pelo cliente num Reels JÁ APROVADO (${seconds ?? brief.seconds}s, 1080x1920, 30 fps) da marca ${brief.brand?.name}. Você é o ÚNICO editor desta refação: ninguém editou o código antes de você e ninguém vai editar depois.`,
    `PEDIDO (prioridade máxima): "${redoText(redo)}".${focus}`,
    context,
    technical.length ? `PARTE TÉCNICA (${technical.join(", ")}): o sistema corrige sozinho, sem IA, depois da sua edição — não gaste turnos nela.` : "",
    measured.length ? `MEDIDO NA VERSÃO ATUAL (sem IA — use, não procure de novo): ${measured.slice(0, 16).join(" | ")}` : "",
    words.length ? `LOCUÇÃO GRAVADA (palavra início–fim em s; tempos presos a ela): ${words.map((w) => `${w.word} ${Number(w.start).toFixed(2)}–${Number(w.end).toFixed(2)}`).join(", ")}` : "",
    `ONDE ESTÁ TUDO: composição em /kit/src/video (só aí você edita). Biblioteca em /kit/src/lib/vorix (leia só a parte que for usar). Materiais em /kit/public e a lista em /kit/src/lib/vorix/materials.ts. Tempos em /kit/src/lib/vorix/timing.ts (NÃO altere).`,
    `COMO EDITAR: leia Video.tsx (e só os trechos/arquivos das cenas do pedido); faça a mudança com a ferramenta Edit, trecho a trecho — NÃO reescreva arquivos inteiros (Write) e NÃO mexa em cenas, textos, materiais ou transições fora do pedido. Reescrita ou mudança ampla só com justificativa técnica (scope "amplo" + justification). Se a FALA de uma cena precisar mudar, NÃO a escreva no código: devolva-a em "copy" (cena a partir de 1, frase completa); o sistema grava a locução de novo.`,
    `VERIFICAR (objetivo, sem achismo): node /kit/check.mjs → renderiza a grade de verificação e responde RESOLVIDO-TÉCNICO / SEM REGRESSÃO / DEFEITOS / SEM PROGRESSO / SEM MUDANÇA / NÃO COMPILA, com a prancha em /out/sheet.jpg. Para OLHAR um detalhe da cena: node /kit/render.mjs preview <quadros a 30 fps, até 12> → /out/sheet.jpg (abra com Read).`,
    `QUANDO PARAR (assim que valer, sem rodada extra): (1) o pedido está resolvido na prancha, (2) check.mjs deu RESOLVIDO-TÉCNICO ou SEM REGRESSÃO, (3) compilou → encerre com done=true, resolved=true. Se check.mjs disser SEM PROGRESSO, se a mudança pedida exigir refazer o conceito, ou se não resolver em 2 rodadas (editar → verificar → olhar) → PARE com resolved=false e "diagnosis" (o que impede, objetivamente). Teto desta sessão: ${maxTurns} turnos.`,
    `No fim devolva: summary (o que mudou, 2 frases), renders, done (a última verificação compilou), resolved, diagnosis ("" se resolvido), scope ("local"), justification ("" se local), copy ([] se nenhuma fala mudou).`,
  ].filter(Boolean).join("\n");
}

/** Argumentos do contêiner do estúdio (separados para teste: rede interna, sem privilégios, só a pasta do job gravável). */
export function studioDockerArgs({ id, kit, out, home, image, cpus = "4", model, redo = false }) {
  const maxTurns = redo ? STUDIO.redoMaxTurns : STUDIO.maxTurns, budget = redo ? STUDIO.redoBudgetUsd : STUDIO.budgetUsd;
  const claudeArgs = ["-p", "--output-format", "json", "--json-schema", JSON.stringify(redo ? REDO_SCHEMA : SCHEMA), "--permission-mode", "bypassPermissions",
    "--no-session-persistence", "--strict-mcp-config", "--max-turns", String(maxTurns), ...(budget ? ["--max-budget-usd", String(budget)] : []), "--disallowedTools", "WebSearch,WebFetch,Task,Agent", ...(model ? ["--model", model] : [])];
  return ["run", "--rm", "-i", "--name", id, "--network", STUDIO.network, "--read-only", "--tmpfs", "/tmp:rw,exec,size=3g", "--shm-size", "1g",
    "--cpus", String(cpus), "--memory", "5g", "--memory-swap", "5g", "--pids-limit", "1024", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
    "--user", `${STUDIO.uid}:${STUDIO.uid}`, "-w", "/kit", "-e", "HOME=/home/estudio", "-e", "CLAUDE_CONFIG_DIR=/home/estudio/.claude",
    "-e", `HTTPS_PROXY=${STUDIO.proxy}`, "-e", `HTTP_PROXY=${STUDIO.proxy}`, "-e", "NO_PROXY=localhost,127.0.0.1", "-e", "DISABLE_AUTOUPDATER=1",
    "-e", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1", "-e", "CLAUDE_CODE_OAUTH_TOKEN", "-e", `RENDER_CONCURRENCY=${Math.max(1, Number(cpus) - 1)}`,
    "-v", `${kit}:/kit:rw`, "-v", `${out}:/out:rw`, "-v", `${home}:/home/estudio:rw`, "-v", `${STUDIO.tools}:/opt/claude-tools:ro`,
    "--entrypoint", "/opt/claude-tools/node_modules/.bin/claude", image, ...claudeArgs];
}

export async function studioSession({ jobDir, kitDir, brief, measured, words, seconds, redo, context, scenes, technical, image, cpus, ops = [] }) {
  const token = (await readFile(CLAUDE.token, "utf8").catch(() => "")).trim();
  if (!token) return { ok: false, reason: "sem credencial do Claude" };
  const dir = join(jobDir, "estudio"), kit = join(dir, "kit"), out = join(dir, "out"), home = join(dir, "home");
  await rm(dir, { recursive: true, force: true });
  await cp(kitDir, kit, { recursive: true });
  // Competências do conceito como arquivos do kit (contexto compacto: o prompt lista, o estúdio abre a que usar).
  const editor = Boolean(redo && context !== undefined);
  const skills = editor ? [] : skillFiles(brief?.skills?.text);
  if (skills.length) { await mkdir(join(kit, "competencias"), { recursive: true }); for (const k of skills) await writeFile(join(kit, "competencias", `${k.id}.md`), k.body); }
  if (redo && String(redo).length > REDO_TEXT_LIMIT) await writeFile(join(kit, "pedido.txt"), String(redo));
  for (const d of [out, home]) await mkdir(d, { recursive: true });
  await run("chown", ["-R", `${STUDIO.uid}:${STUDIO.uid}`, dir], { timeoutMs: 60_000 });
  const id = `vorix-sbx-estudio-${Date.now()}`;
  const t0 = Date.now();
  const minutes = editor ? STUDIO.redoMinutes : STUDIO.minutes;
  const prompt = editor ? studioRedoPrompt({ brief, context, measured, words, seconds, redo, scenes, technical }) : studioPrompt({ brief, measured, words, seconds, redo, skills });
  const r = await run("timeout", [String(minutes * 60), "docker", ...studioDockerArgs({ id, kit, out, home, image, cpus, model: process.env.VORIX_CLAUDE_MODEL, redo: editor })],
    { timeoutMs: minutes * 60_000 + 60_000, input: prompt, env: { PATH: process.env.PATH ?? "/usr/bin:/bin", CLAUDE_CODE_OAUTH_TOKEN: token } });
  await run("docker", ["rm", "-f", id], { timeoutMs: 30_000 });
  let res; try { res = JSON.parse(r.stdout.trim().split("\n").filter((l) => l.startsWith("{")).at(-1) ?? "null"); } catch { res = null; }
  const output = res?.structured_output ?? (() => { try { return JSON.parse(res?.result ?? "null"); } catch { return null; } })();
  const files = [];
  const walk = async (base, rel = "") => { for (const e of await readdir(join(base, rel), { withFileTypes: true })) { const p = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) await walk(base, p); else if (/\.tsx?$/.test(e.name)) files.push({ path: `src/video/${p}`, content: await readFile(join(base, p), "utf8") }); } };
  await walk(join(kit, "src", "video")).catch(() => undefined);
  const u = res?.usage;
  const checks = existsSync(join(out, "checks.jsonl")) ? (await readFile(join(out, "checks.jsonl"), "utf8")).split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : [];
  const stop = stopReason(res, output, checks);
  // Mesmo formato do claudeUsage (claude-ask.mjs): entrada INCLUI a leitura do cache; "cached" = leitura do cache.
  const usage = u ? { inputTokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0), cachedInputTokens: u.cache_read_input_tokens ?? 0, outputTokens: u.output_tokens ?? 0, ms: Date.now() - t0, turns: res?.num_turns ?? 0, model: Object.keys(res?.modelUsage ?? {})[0] ?? process.env.VORIX_CLAUDE_MODEL ?? "claude" } : undefined;
  // MEDIÇÃO (11/12/2026, registro unificado de consumo): a sessão do estúdio entra no registro com os tokens por tipo e o
  // custo de TABELA que o próprio CLI informa (na assinatura não é cobrado — é o equivalente pela API). Só leitura do resultado.
  if (u) STUDIO_CALLS.push({ step: redo ? "estúdio do Claude (refação)" : "estúdio do Claude", model: usage.model, input: usage.inputTokens, cached: usage.cachedInputTokens,
    cacheWrite: u.cache_creation_input_tokens ?? 0, newInput: u.input_tokens ?? 0, output: usage.outputTokens, thinking: u.output_tokens_details?.thinking_tokens ?? null, turns: usage.turns, ms: usage.ms,
    costUSD: Number.isFinite(Number(res?.total_cost_usd)) ? Number(res.total_cost_usd) : null, stop, checks: checks.length });
  const ok = Boolean(output?.done) && files.length > 0 && (!editor || output?.resolved !== false);
  const detail = String(output?.summary ?? res?.result ?? r.stderr.slice(-300)).slice(0, 400);
  ops.push({ step: redo ? "estúdio do Claude (refação)" : "estúdio do Claude", ms: Date.now() - t0, ok, renders: output?.renders, turns: res?.num_turns, stop, checks: checks.length, ...(usage ? { tokens: { input: usage.inputTokens, cached: usage.cachedInputTokens, output: usage.outputTokens } } : {}), detail });
  const sheet = existsSync(join(out, "sheet.jpg")) ? join(out, "sheet.jpg") : undefined;
  const redoFields = editor && output ? { resolved: output.resolved !== false, copy: Array.isArray(output.copy) ? output.copy : [], scope: output.scope === "amplo" ? "amplo" : "local", justification: String(output.justification ?? ""), diagnosis: String(output.diagnosis ?? "").slice(0, 600) } : {};
  const verdictFields = !editor && output && typeof output.publishable === "boolean" ? { publishable: output.publishable, issues: Array.isArray(output.issues) ? output.issues.map(String).slice(0, 8) : [], conceptChange: String(output.conceptChange ?? "").slice(0, 600) } : {};
  return ok ? { ok, files, summary: output.summary, renders: output.renders, stop, ...redoFields, ...verdictFields, ...(sheet ? { sheet } : {}), ...(usage ? { usage } : {}) } : { ok: false, reason: detail, stop, ...redoFields, ...(usage ? { usage } : {}) };
}
