/**
 * PREPARO DE MATERIAIS DO ESTÚDIO (12/12/2026) — capacidade da Vorix usada pelo agente de vídeo SOB PEDIDO.
 *
 * Na "Gola primeiro" o agente tentou recortar 5 fotos DENTRO da própria sessão (contêiner de 5 GB com o CLI, o Chromium e
 * o render) e o recorte morreu por falta de memória todas as vezes. Aqui o preparo roda FORA da sessão: o agente grava um
 * pedido em /kit/pedidos (ferramenta kit/preparar.mjs) e este serviço — no orquestrador, enquanto a sessão roda — executa
 * num contêiner próprio (sem rede, memória dedicada), guarda o resultado em cache pelo sha256 do original e responde.
 *
 *  - recorte: pessoa/peça sem o fundo, com os MESMOS pixels da foto (o original nunca muda);
 *  - gravação do site com ações reais (mesmo gravador da produção, domínio travado; nada de compra/pagamento/formulário);
 *  - versões clara/escura da logo transparente (mesmas formas, só a cor) — geradas uma vez por vídeo.
 * Nada é obrigatório: o agente decide se e o que preparar.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { chown, cp, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, posix } from "node:path";

export const PREPARO_CACHE = process.env.VORIX_PREPARO_CACHE || "/var/cache/vorix-preparo";
/** Modelo do recorte (versão entra na chave do cache: outro modelo = outro arquivo). */
export const RECORTE_VERSAO = "isnet-v1";
export const LIMITES = { recortes: 16, gravacoes: 2, recorteMs: 10 * 60_000 };
const BLOCKED_SITE_TEXT = /(finalizar|fechar pedido|pagar|pagamento|checkout|comprar agora|enviar|cadastr|login|entrar|senha|cart[aã]o|pix|boleto)/i;

/** Pedido do agente → pedido validado com caminhos do HOST (puro, testado). Nada fora do kit é aceito. */
export function validateRequest(req, kit) {
  if (!req || typeof req !== "object") return { error: "pedido vazio" };
  if (req.tipo === "recorte") {
    const rel = String(req.arquivo ?? "").replace(/^\/kit\//, "");
    if (!/^(acervo|public)\//.test(rel) || /(^|\/)\.\.(\/|$)/.test(rel) || !/\.(jpe?g|png|webp)$/i.test(rel)) return { error: "original fora de /kit/acervo ou /kit/public" };
    if (!/^[\w.-]{1,80}\.png$/.test(String(req.saida ?? "")) || /^M1/.test(req.saida)) return { error: "saída inválida (nome .png; a logo oficial não pode ser sobrescrita)" };
    if (!["pessoa", "peca", "peca-inteira"].includes(req.modo)) return { error: "modo inválido" };
    // Caminho do servidor (Linux): o kit é absoluto e o relativo já foi conferido (sem "..").
    return { tipo: "recorte", src: posix.join(kit, rel), saida: req.saida, modo: req.modo };
  }
  if (req.tipo === "gravacao") {
    const passos = (Array.isArray(req.passos) ? req.passos : []).slice(0, 16);
    if (!passos.length) return { error: "receita sem passos" };
    const bad = passos.find((p) => ["click", "type", "press"].includes(p?.action) && BLOCKED_SITE_TEXT.test(`${p.text ?? ""} ${p.selector ?? ""}`));
    if (bad) return { error: `ação bloqueada na gravação (compra, pagamento, login ou formulário): ${bad.action} "${String(bad.text ?? bad.selector ?? "").slice(0, 60)}"` };
    return { tipo: "gravacao", passos };
  }
  return { error: `tipo de pedido desconhecido: ${req.tipo}` };
}

/** Chave do cache do recorte (pura): sha256 do original + modo + versão do modelo. */
export const recorteKey = (sha, modo) => `${sha}-${modo}-${RECORTE_VERSAO}.png`;

function run(cmd, args, timeoutMs) {
  return new Promise((ok) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    const o = [], e = [];
    const timer = setTimeout(() => p.kill("SIGKILL"), timeoutMs);
    p.stdout.on("data", (b) => o.push(b)); p.stderr.on("data", (b) => e.push(b));
    p.on("close", (code) => { clearTimeout(timer); ok({ code, stdout: Buffer.concat(o).toString(), stderr: Buffer.concat(e).toString() }); });
  });
}
const lastJson = (t) => { try { return JSON.parse(String(t).trim().split("\n").filter((l) => l.startsWith("{")).at(-1) ?? "null"); } catch { return null; } };

/** Recorte num contêiner próprio (sem rede, só leitura, memória dedicada). Cache pelo sha256 do original. */
export async function recortar({ src, modo, image, work, cacheDir = PREPARO_CACHE }) {
  const bytes = await readFile(src);
  const sha = createHash("sha256").update(bytes).digest("hex");
  const cached = join(cacheDir, "recortes", recorteKey(sha, modo));
  if (existsSync(cached)) return { ok: true, file: cached, cache: true, sha };
  await mkdir(work, { recursive: true });
  const inName = `original${src.match(/\.[a-z0-9]+$/i)[0].toLowerCase()}`;
  await cp(src, join(work, inName));
  await mkdir(join(work, "out"), { recursive: true });
  await chown(join(work, "out"), 1000, 1000).catch(() => undefined);
  const id = `vorix-sbx-recorte-${Date.now()}`;
  const t0 = Date.now();
  const r = await run("timeout", [String(Math.ceil(LIMITES.recorteMs / 1000)), "docker", "run", "--rm", "--name", id, "--network", "none", "--read-only", "--tmpfs", "/tmp:rw,exec,size=1g",
    "--cpus", "4", "--memory", "3g", "--memory-swap", "3g", "--pids-limit", "256", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--user", "1000:1000",
    "-e", "HOME=/tmp", "-e", "OMP_NUM_THREADS=4", "-v", `${join(work, inName)}:/in/${inName}:ro`, "-v", `${join(work, "out")}:/out:rw`,
    "--entrypoint", "recortar", image, `/in/${inName}`, "/out/recorte.png", modo], LIMITES.recorteMs + 30_000);
  await run("docker", ["rm", "-f", id], 30_000);
  const res = lastJson(r.stdout);
  if (!res?.ok || !existsSync(join(work, "out", "recorte.png"))) return { ok: false, error: res?.error ?? (r.code === 137 ? "recorte sem memória" : r.stderr.slice(-300)), ms: Date.now() - t0 };
  await mkdir(dirname(cached), { recursive: true });
  await cp(join(work, "out", "recorte.png"), cached);
  return { ok: true, file: cached, cache: false, sha, ms: Date.now() - t0, recorte: res.recorte, cobertura: res.cobertura, modelo: res.modelo };
}

/**
 * Versões clara e escura da logo TRANSPARENTE (mesmas formas; a cor vira branco ou a tinta da marca). Logo sem
 * transparência não ganha versões (trocar a cor de uma logo com fundo seria redesenhá-la). Contêiner isolado com sharp.
 */
export async function logoVariants({ publicDir, host, ink = "#111111" }) {
  if (!existsSync(join(publicDir, "M1.png"))) return { ok: false, reason: "sem logo oficial em PNG" };
  const hex = /^#[0-9a-f]{6}$/i.test(ink) ? ink : "#111111";
  const script = `const sharp=require("node:module").createRequire("/app/package.json")("sharp");(async()=>{const s=sharp("/kit/M1.png");const m=await s.metadata();if(!m.hasAlpha){console.log(JSON.stringify({ok:false,reason:"logo sem transparência"}));return}const {data,info}=await sharp("/kit/M1.png").ensureAlpha().raw().toBuffer({resolveWithObject:true});let clear=0;for(let i=3;i<data.length;i+=4)if(data[i]<250)clear++;if(clear/(data.length/4)<0.05){console.log(JSON.stringify({ok:false,reason:"logo quase sem área transparente"}));return}const ink=[${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)}];const w=async(rgb,f)=>{const out=Buffer.from(data);for(let i=0;i<out.length;i+=4){out[i]=rgb[0];out[i+1]=rgb[1];out[i+2]=rgb[2]}await sharp(out,{raw:info}).png().toFile("/out/"+f)};await w([255,255,255],"M1-clara.png");await w(ink,"M1-escura.png");console.log(JSON.stringify({ok:true}))})().catch(e=>console.log(JSON.stringify({ok:false,reason:String(e.message).slice(0,200)})))`;
  const out = join(dirname(publicDir), "logo-variantes");
  await mkdir(out, { recursive: true }); await chown(out, 1000, 1000).catch(() => undefined);
  const r = await host.isolatedRun({ name: "logo", mounts: [{ host: join(publicDir, "M1.png"), at: "/kit/M1.png" }, { host: out, at: "/out", rw: true }], args: ["-e", script], timeoutMs: 120_000, memory: "1g" });
  if (r.result?.ok !== true) return { ok: false, reason: r.result?.reason ?? r.stderr.slice(-200) };
  for (const f of ["M1-clara.png", "M1-escura.png"]) await cp(join(out, f), join(publicDir, f));
  await rm(out, { recursive: true, force: true });
  return { ok: true, files: ["M1-clara.png", "M1-escura.png"] };
}

/**
 * Serviço de pedidos durante a sessão do agente: lê /kit/pedidos/*.json, executa um por vez e responde em
 * <id>.resposta.json. stop() encerra e devolve o registro do que foi feito (vai para o relatório).
 */
export function startPreparo({ kit, image, site, host, work, uid = 1000, log = () => undefined, cacheDir = PREPARO_CACHE }) {
  const dir = join(kit, "pedidos");
  const seen = new Set();
  const record = [];
  let stopped = false, busy = false, timer;
  const counts = { recorte: 0, gravacao: 0 };
  const answer = async (id, body) => {
    const tmp = join(dir, `${id}.resposta.tmp`);
    await writeFile(tmp, JSON.stringify(body));
    await chown(tmp, uid, uid).catch(() => undefined);
    await rename(tmp, join(dir, `${id}.resposta.json`));
  };
  const handle = async (id) => {
    const t0 = Date.now();
    let req;
    try { req = JSON.parse(await readFile(join(dir, `${id}.json`), "utf8")); } catch { return answer(id, { ok: false, error: "pedido ilegível" }); }
    const v = validateRequest(req, kit);
    if (v.error) { record.push({ tipo: req?.tipo ?? "?", ok: false, error: v.error }); return answer(id, { ok: false, error: v.error }); }
    if (counts[v.tipo] >= (v.tipo === "recorte" ? LIMITES.recortes : LIMITES.gravacoes)) { const error = `limite de ${v.tipo === "recorte" ? LIMITES.recortes : LIMITES.gravacoes} pedidos de ${v.tipo} por vídeo`; record.push({ tipo: v.tipo, ok: false, error }); return answer(id, { ok: false, error }); }
    counts[v.tipo] += 1;
    if (v.tipo === "recorte") {
      const r = await recortar({ src: v.src, modo: v.modo, image, work: join(work, `recorte-${id}`), cacheDir }).catch((e) => ({ ok: false, error: String(e?.message ?? e).slice(0, 300) }));
      await rm(join(work, `recorte-${id}`), { recursive: true, force: true });
      if (r.ok) { const dst = join(kit, "public", v.saida); await cp(r.file, dst); await chown(dst, uid, uid).catch(() => undefined); }
      const entry = { tipo: "recorte", original: basename(v.src), modo: v.modo, ok: r.ok, ms: Date.now() - t0, cache: Boolean(r.cache), ...(r.ok ? { saida: `/kit/public/${v.saida}`, recorte: r.recorte } : { error: r.error }) };
      record.push(entry); log("preparo", entry);
      return answer(id, r.ok ? { ok: true, saida: `/kit/public/${v.saida}`, cache: Boolean(r.cache), ms: entry.ms, ...(r.recorte ? { tamanho: r.recorte } : {}) } : { ok: false, error: r.error });
    }
    if (!site) { record.push({ tipo: "gravacao", ok: false, error: "marca sem site" }); return answer(id, { ok: false, error: "a marca não tem site cadastrado" }); }
    const n = counts.gravacao;
    try {
      const shot = await host.captureSite(join(work, `gravacao-${n}`), host.recipeFromPlan(site, v.passos));
      const dst = join(kit, "acervo", "site", `gravacao-${n}.mp4`);
      await mkdir(dirname(dst), { recursive: true });
      await cp(shot.video, dst);
      const frames = await host.referenceFrames(join(work, `gravacao-${n}-quadros`), [{ path: shot.video, kind: "video", label: `gravação ${n}` }]);
      if (frames[0]) await cp(frames[0].path, join(kit, "acervo", "site", `gravacao-${n}-quadros.jpg`));
      await run("chown", ["-R", `${uid}:${uid}`, join(kit, "acervo", "site")], 60_000);
      const entry = { tipo: "gravacao", ok: true, ms: Date.now() - t0, segundos: shot.capture.seconds, acoes: shot.capture.actions ?? v.passos.length };
      record.push(entry); log("preparo", entry);
      return answer(id, { ok: true, arquivo: `/kit/acervo/site/gravacao-${n}.mp4`, quadros: frames[0] ? `/kit/acervo/site/gravacao-${n}-quadros.jpg` : null, segundos: shot.capture.seconds, largura: shot.capture.width, altura: shot.capture.height });
    } catch (e) {
      const error = String(e?.message ?? e).slice(0, 300);
      record.push({ tipo: "gravacao", ok: false, ms: Date.now() - t0, error }); log("preparo", { tipo: "gravacao", error });
      return answer(id, { ok: false, error });
    }
  };
  const tick = async () => {
    if (stopped) return;
    if (!busy) {
      busy = true;
      try {
        const names = existsSync(dir) ? (await readdir(dir)).filter((f) => /^[\w-]+\.json$/.test(f) && !f.endsWith(".resposta.json")).sort() : [];
        for (const f of names) { const id = f.slice(0, -5); if (seen.has(id)) continue; seen.add(id); await handle(id); if (stopped) break; }
      } catch (e) { log("preparo: erro", String(e?.message ?? e).slice(0, 200)); }
      busy = false;
    }
    if (!stopped) timer = setTimeout(tick, 2500);
  };
  timer = setTimeout(tick, 2500);
  return {
    record,
    async stop() {
      stopped = true; clearTimeout(timer);
      // Pedido em andamento termina (o resultado entra no kit para a próxima etapa da sessão).
      for (let i = 0; busy && i < 400; i += 1) await new Promise((r) => setTimeout(r, 1500));
      return record;
    },
  };
}
