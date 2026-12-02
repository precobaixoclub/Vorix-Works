// Pacote EXPERIMENTAL de pautas com a matriz de diversidade (não importa nada no Bolsão). Staging.
// Uso: DIST=<dist> node pautas-diversas.mjs <caso.json> <saida>
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const [caseFile, out] = process.argv.slice(2);
const D = (p) => import(join(process.env.DIST, p));
const bi = await D("application/knowledge/brand-intelligence.js");
const ip = await D("application/creative-engine/idea-pack.js");
const k = JSON.parse(await readFile(caseFile, "utf8"));
await rm(out, { recursive: true, force: true }); const dir = join(resolve(out), "pautas"); await mkdir(join(dir, "imagens"), { recursive: true });
const slots = ip.diversitySlots(k.pack.n, k.ideas, { lines: k.pack.lines, audiences: k.pack.audiences });
const prompt = ip.ideaPackPrompt({ brandName: k.sources.brandName, intelligence: bi.intelligenceForPrompt(bi.brandIntelligence(k.sources), 650), facts: k.brief.facts, materials: k.pack.materials, slots, existingTitles: k.ideas.map((i) => i.title), forbidden: k.pack.forbidden });
await writeFile(join(dir, "prompt.txt"), prompt); await writeFile(join(dir, "schema.json"), JSON.stringify(ip.ideaPackSchema));
const r = await new Promise((ok, fail) => { const p = spawn("node", [join(here, "codex-ask.mjs"), dir, "900000"], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, VORIX_CODEX_LEAN: "1" } }); let o = "", e = ""; p.stdout.on("data", (b) => (o += b)); p.stderr.on("data", (b) => (e += b)); p.on("close", (c) => (c === 0 ? ok(JSON.parse(o.trim().split("\n").at(-1))) : fail(new Error(e.slice(-600))))); });
const check = ip.checkIdeaPack(r.output.ideas, slots, k.ideas);
await writeFile(join(resolve(out), "pautas.json"), JSON.stringify({ slots, ideas: r.output.ideas, check, usage: r.usage }, null, 1));
console.log(JSON.stringify({ ok: true, ideas: r.output.ideas.length, usage: r.usage, check: { distinct: check.internal.distinct, formats: check.internal.coverage.formats, clashes: check.clashesWithExisting.length, slotMiss: check.slotMiss } }));
