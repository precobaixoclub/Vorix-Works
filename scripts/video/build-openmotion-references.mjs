// Monta o pacote CURADO de referências do OpenMotion (Apache-2.0) para o Diretor Criativo: poucas decupagens de vídeos
// profissionais (Motion.md) e receitas de estilo, limpas (sem blocos de demo/código nem links de imagem).
// Uso: node build-openmotion-references.mjs <clone do openmotion> <saída> — só LÊ o clone; nada de terceiros é executado.
import { mkdirSync, readFileSync, writeFileSync, copyFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { execSync } from "node:child_process";

const [src, out] = process.argv.slice(2);
const commit = execSync("git rev-parse HEAD", { cwd: src }).toString().trim();
mkdirSync(join(out, "refs"), { recursive: true });

// Seleção (01/12/2026): produto/moda, revelação, tipografia e números — o acervo é forte em software, fraco em moda vertical.
const CATALOG = ["36c45042", "9b6da843", "36220499", "d3b9d255", "5aff0bef", "1f1a40cc"];
const RECIPES = ["mystery-box-reveal", "split-slot-type", "push-in-type", "premium-halo", "light-shadow-product", "dark-premium-poster", "relight-reveal", "ring-mask-reveal"];

const clean = (md) => md
  .replace(/```motion-demo[\s\S]*?```/g, "").replace(/```[\s\S]*?```/g, "")
  .replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/^---[\s\S]*?---\s*/, "")
  .replace(/\*\*Status:\*\*[^\n]*\n/g, "").replace(/\n{3,}/g, "\n\n").trim();

const index = [];
const catDir = join(src, "library", "templates", "catalog");
for (const prefix of CATALOG) {
  const dir = readdirSync(catDir).find((d) => d.startsWith(`motion-${prefix}`));
  if (!dir) continue;
  const t = JSON.parse(readFileSync(join(catDir, dir, "template.json"), "utf8"));
  const o = t.entry.original ?? {};
  const text = clean(readFileSync(join(catDir, dir, "source", "motion.md"), "utf8")).slice(0, 5000);
  const id = `om-${prefix}`;
  writeFileSync(join(out, "refs", `${id}.md`), text);
  index.push({ id, kind: "decupagem de vídeo real", title: o.templateName, summary: String(o.summary ?? "").slice(0, 220), style: String(o.styleDescription ?? "").slice(0, 160), use: o.promotionalUseCases, seconds: Math.round(Number(o.durationSeconds)), source: `library/templates/catalog/${dir}/source/motion.md`, chars: text.length });
}
for (const name of RECIPES) {
  const f = join(src, "library", "skills", `openmotion-${name}`, "SKILL.md");
  if (!existsSync(f)) continue;
  const raw = readFileSync(f, "utf8");
  const desc = (raw.match(/description:\s*>-\s*\n\s*([\s\S]*?)\n---/) ?? [])[1]?.replace(/\s+/g, " ").replace(/^OpenMotion — /, "") ?? "";
  const text = clean(raw).replace(/Build the video as a native OpenMotion[^\n]*\n/, "").slice(0, 3500);
  const id = `om-${name}`;
  writeFileSync(join(out, "refs", `${id}.md`), text);
  index.push({ id, kind: "receita de estilo (rascunho, sem render comprovado)", title: name, summary: desc.slice(0, 240), source: `library/skills/openmotion-${name}/SKILL.md`, chars: text.length });
}
writeFileSync(join(out, "index.json"), JSON.stringify({ source: "https://github.com/nexu-io/openmotion", commit, license: "Apache-2.0", selectedAt: "2026-12-01", refs: index }, null, 1));
copyFileSync(join(src, "LICENSE"), join(out, "LICENSE"));
writeFileSync(join(out, "NOTICE.md"), `# Referências do OpenMotion\n\nTrechos selecionados e LIMPOS (sem código, demos nem imagens) de https://github.com/nexu-io/openmotion, commit ${commit}, licença Apache-2.0 (LICENSE ao lado). Uso: conhecimento criativo para a direção (estrutura, ritmo, câmera, tipografia), adaptado à marca e aos materiais — nunca copiar marcas, textos, imagens ou músicas das referências originais.\n`);
console.log(JSON.stringify({ ok: true, refs: index.length, commit, chars: index.reduce((a, r) => a + r.chars, 0) }));
