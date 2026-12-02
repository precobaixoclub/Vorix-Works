// A/B DO PERFIL ENXUTO DO CODEX (02/12/2026) — staging, nunca na API. Cinco comparações nas etapas elegíveis (só JSON,
// sem geração de imagem nem leitura de skills), registrando tokens (entrada/cache/saída), tempo, validade e consistência:
//  1) estúdio criativo (padrão × enxuto; cada um julgado pelo MESMO júri padrão)   → também é a rodada criativa da CMKV
//  2) júri (mesmo trabalho: padrão ×2, enxuto ×2)                                  → consistência do julgamento
//  3) pacote de pautas (padrão × enxuto; diversidade medida sem IA)                → também é o pacote experimental
//  4) julgamento absoluto COM IMAGEM (prancha real: padrão ×2, enxuto ×2)          → --image funciona sem view_image?
//  5) plano de cenas / seleção de composições (padrão × enxuto; validação do sistema)
// Uso: DIST=<dist> node ab-codex.mjs <caso.json> <saida>
import { mkdir, readFile, writeFile, rm, copyFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const [caseFile, out] = process.argv.slice(2);
const D = (p) => import(join(process.env.DIST, p));
const st = await D("application/video-editing/programmatic/campaign-studio.js");
const bi = await D("application/knowledge/brand-intelligence.js");
const ip = await D("application/creative-engine/idea-pack.js");
const pb = await D("application/video-editing/programmatic/programmatic-brief.js");
const fp = await D("application/video-editing/programmatic/family-plan.js");
const kase = JSON.parse(await readFile(caseFile, "utf8"));
await rm(out, { recursive: true, force: true }); await mkdir(out, { recursive: true });
const calls = []; let n = 0;
const ask = async (stage, prompt, schema, { lean = false, images = [] } = {}) => {
  const dir = join(resolve(out), `${String(++n).padStart(2, "0")}-${stage}${lean ? "-enxuto" : "-padrao"}`); await mkdir(join(dir, "imagens"), { recursive: true });
  await writeFile(join(dir, "prompt.txt"), prompt); await writeFile(join(dir, "schema.json"), JSON.stringify(schema));
  for (const [i, img] of images.entries()) await copyFile(img, join(dir, "imagens", `${i}.jpg`));
  const t0 = Date.now();
  try {
    const r = await new Promise((ok, fail) => { const p = spawn("node", [join(here, "codex-ask.mjs"), dir, "900000"], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, VORIX_CODEX_LEAN: lean ? "1" : "0" } }); let o = "", e = ""; p.stdout.on("data", (b) => (o += b)); p.stderr.on("data", (b) => (e += b)); p.on("close", (c) => (c === 0 ? ok(JSON.parse(o.trim().split("\n").at(-1))) : fail(new Error(e.slice(-600))))); });
    await writeFile(join(dir, "resposta.json"), JSON.stringify(r, null, 1));
    calls.push({ stage, lean, ok: true, input: r.usage.inputTokens, cached: r.usage.cachedInputTokens, output: r.usage.outputTokens, s: Math.round(r.usage.ms / 1000) }); console.error(JSON.stringify(calls.at(-1)));
    return r.output;
  } catch (e) { calls.push({ stage, lean, ok: false, error: String(e.message).slice(0, 300), s: Math.round((Date.now() - t0) / 1000) }); console.error(JSON.stringify(calls.at(-1))); return null; }
};
const intel = bi.intelligenceForPrompt(bi.brandIntelligence(kase.sources), 650);
const brief = { ...kase.brief, brand: { ...kase.brief.brand, intelligence: intel } };
const res = { brief: { line: brief.line, materialGuide: brief.materialGuide } };

// 1) ESTÚDIO: padrão × enxuto, cada um julgado pelo júri PADRÃO (o mesmo juiz para os dois).
res.studio = {};
for (const lean of [false, true]) {
  const o = await ask("estudio", st.studioPrompt(brief), st.studioSchemaFor(brief), { lean });
  const c = o ? st.checkStudio(o, brief) : null;
  const j = o ? await ask("juri-do-estudio", st.studioJudgePrompt(brief, o, [...c.blocking, ...c.warnings]), st.studioJudgeSchema) : null;
  res.studio[lean ? "enxuto" : "padrao"] = { output: o, check: c, judge: j, ready: j ? st.studioReady(j, c.blocking) : null };
}
// 2) JÚRI: mesmo trabalho (o estúdio padrão), padrão ×2 e enxuto ×2.
const work = res.studio.padrao.output;
res.jury = [];
if (work) for (const lean of [false, false, true, true]) { const c = st.checkStudio(work, brief); res.jury.push({ lean, judge: await ask("juri-consistencia", st.studioJudgePrompt(brief, work, [...c.blocking, ...c.warnings]), st.studioJudgeSchema, { lean }) }); }
// 3) PACOTE DE PAUTAS: padrão × enxuto.
const existing = kase.ideas;
const slots = ip.diversitySlots(kase.pack.n, existing, { lines: kase.pack.lines, audiences: kase.pack.audiences });
res.pack = { slots };
for (const lean of [false, true]) {
  const o = await ask("pautas", ip.ideaPackPrompt({ brandName: kase.sources.brandName, intelligence: intel, facts: brief.facts, materials: kase.pack.materials, slots, existingTitles: existing.map((i) => i.title), forbidden: kase.pack.forbidden }), ip.ideaPackSchema, { lean });
  res.pack[lean ? "enxuto" : "padrao"] = o ? { ideas: o.ideas, check: ip.checkIdeaPack(o.ideas, slots, existing) } : null;
}
// 4) JULGAMENTO ABSOLUTO COM IMAGEM (prancha real da prova visual): padrão ×2, enxuto ×2.
res.assess = [];
for (const lean of [false, false, true, true]) res.assess.push({ lean, output: await ask("julgamento-imagem", pb.assessPrompt(kase.assess.brief, [], kase.assess.times), pb.assessSchema, { lean, images: kase.assess.images }) });
// 5) PLANO DE CENAS (seleção e parametrização de composições): padrão × enxuto, validado pelo sistema.
res.plan = {};
const opt = { family: "campanha" };
for (const lean of [false, true]) {
  const o = await ask("plano-de-cenas", fp.familyPlanPrompt(kase.plan.brief, opt, { kind: "direcao" }), fp.familyPlanSchema(fp.allowedOf(opt)), { lean });
  let v = null; try { v = o ? fp.normalizePlan(o, kase.plan.brief, opt) : null; } catch (e) { v = { error: String(e.message) }; }
  res.plan[lean ? "enxuto" : "padrao"] = { output: o, scenes: o?.scenes?.map((x) => x.composition ?? x.scene ?? x.kind), adjustments: v?.adjustments ?? null, error: v?.error ?? null };
}
await writeFile(join(out, "ab.json"), JSON.stringify({ ...res, calls }, null, 1));
console.log(JSON.stringify({ ok: true, calls: calls.length, failed: calls.filter((c) => !c.ok).length }));
