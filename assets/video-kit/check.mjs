// VERIFICAÇÃO OBJETIVA DO ESTÚDIO NA REFAÇÃO (12/12/2026) — código confiável da Vorix, executado DENTRO do contêiner do
// estúdio. `node /kit/check.mjs` renderiza a grade de verificação (0,5 s) da composição atual e mede, sem IA, os mesmos
// defeitos que o sistema confere antes do render completo (área segura, fonte mínima, contraste, texto/aparelho cortado),
// mais o diagnóstico (imagem ampliada, repetição). Guarda o histórico em /out/checks.jsonl e diz quando PARAR:
//   - "RESOLVIDO-TÉCNICO" / "SEM REGRESSÃO": nenhum defeito medido, ou nenhum além dos que já existiam antes da edição
//     (esses o sistema corrige sozinho) — o pedido visual o estúdio confere na prancha e ENCERRA;
//   - "SEM MUDANÇA": o código é o mesmo da última verificação (não renderize de novo);
//   - "SEM PROGRESSO": duas verificações seguidas sem reduzir o defeito que a edição criou → pare e devolva o diagnóstico.
// Configuração em /kit/check.json (gravada pelo sistema): { frames, scenes, focus, media, clipText, baseline }.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

const cfg = JSON.parse(readFileSync("/kit/check.json", "utf8"));
const HISTORY = "/out/checks.jsonl";
const say = (verdict, extra = {}) => { console.log(JSON.stringify({ verdict, ...extra })); process.exit(0); };

const hash = createHash("sha256");
const walk = (dir) => { for (const name of readdirSync(dir).sort()) { const p = join(dir, name); if (statSync(p).isDirectory()) walk(p); else hash.update(`${p}\n${readFileSync(p, "utf8")}`); } };
walk("/kit/src/video");
const code = hash.digest("hex").slice(0, 16);
const history = existsSync(HISTORY) ? readFileSync(HISTORY, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
if (history.at(-1)?.code === code) say("SEM MUDANÇA", { message: "o código não mudou desde a última verificação: não renderize de novo; edite ou encerre", defects: history.at(-1).defects });

const r = spawnSync("node", ["/kit/render.mjs", "preview", cfg.frames.join(",")], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const last = String(r.stdout ?? "").trim().split("\n").filter((l) => l.startsWith("{")).at(-1);
const res = (() => { try { return JSON.parse(last ?? "null"); } catch { return null; } })();
if (!res?.ok) {
  appendFileSync(HISTORY, `${JSON.stringify({ code, ok: false, defects: null })}\n`);
  say("NÃO COMPILA", { error: String(res?.error ?? r.stderr ?? "").slice(-1500) });
}
const layout = JSON.parse(readFileSync("/out/layout.json", "utf8"));
const lf = await import("/app/dist/application/video-editing/programmatic/layout-fit.js");
const defects = lf.layoutDefects(layout, cfg.scenes, { media: Boolean(cfg.media), clipText: Boolean(cfg.clipText) });
const diagnostics = typeof lf.layoutDiagnostics === "function" ? lf.layoutDiagnostics(layout, cfg.scenes) : [];
const entry = { code, ok: true, defects: defects.length };
appendFileSync(HISTORY, `${JSON.stringify(entry)}\n`);
const measured = [...history.filter((h) => h.ok), entry];
// Linha de base = defeitos da versão ANTERIOR (antes da edição). Defeito que já existia é corrigido pelo sistema sem IA;
// a edição do estúdio não pode CRIAR defeito novo (regressão).
const baseline = Number.isFinite(cfg.baseline) ? cfg.baseline : null;
const regression = defects.length > (baseline ?? 0);
// Sem progresso: com regressão, as duas últimas verificações não reduziram os defeitos em relação à anterior a elas.
const stalled = regression && measured.length >= 3 && measured.at(-1).defects >= measured.at(-3).defects && measured.at(-2).defects >= measured.at(-3).defects;
const verdict = defects.length === 0 ? "RESOLVIDO-TÉCNICO" : !regression ? "SEM REGRESSÃO" : stalled ? "SEM PROGRESSO" : "DEFEITOS";
const message = {
  "RESOLVIDO-TÉCNICO": "nenhum defeito técnico medido; confira o PEDIDO na prancha e, se resolvido, ENCERRE",
  "SEM REGRESSÃO": `sua edição não criou defeito técnico (os ${defects.length} restantes já existiam e o sistema corrige sozinho, sem IA); confira o PEDIDO na prancha e, se resolvido, ENCERRE`,
  "SEM PROGRESSO": "duas verificações sem reduzir os defeitos que a sua edição criou: PARE e devolva o diagnóstico (resolved=false)",
  DEFEITOS: "a edição criou defeito técnico medido: corrija os listados",
}[verdict];
say(verdict, { defects, diagnostics: diagnostics.slice(0, 12), baseline, checks: measured.length, sheet: "/out/sheet.jpg", message });
