// Recuperação de versão já produzida (07/12/2026, RAA-036): a r2 aprovada pelo Gate e pela revisão ficou de fora pela
// regra de melhor versão e só voltaria com uma refação. Agora cada versão aprovada é guardada pronta para publicar e a
// recuperação só repete o determinístico; o backend troca a publicação que aguarda aprovação sem reprovar em nome do cliente.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { listVersions, loadVersion, MAX_VERSION_AGE_MS, saveVersion, versionKey, versionProblems } from "../scripts/editorial/version-store.mjs";
import { callBackend, verifyVersion } from "../scripts/editorial/recover-version.mjs";

const source = (file) => readFileSync(file, "utf8");

const sha = (buffer) => createHash("sha256").update(buffer).digest("hex");
const art = Buffer.from("arte-final-r2");
const approved = (image = art) => ({ round: 2, image: image.toString("base64"), gate: { approved: true, imageSha256: sha(image), failures: [] },
  sceneReview: { verdict: "approve", mean: 8.3, scores: { pauta: 9 }, art: { mean: 6.2, scores: { integracao: 6 } }, diagnosis: [{ element: "Tapete", problem: "tímido", severity: "media", cause: "composicao" }], objective: [] } });
const copy = { headline: "COMEÇAR É GRÁTIS.", support: "", cta: "link na bio" };

async function withBase(run) {
  const base = await mkdtemp(join(tmpdir(), "versoes-"));
  try { await run(base); } finally { await rm(base, { recursive: true, force: true }); }
}

test("guarda a versão aprovada exatamente como seria publicada e recarrega sem problemas", async () => withBase(async (base) => {
  const src = join(base, "fonte");
  await import("node:fs/promises").then(({ mkdir }) => mkdir(join(src, "src", "art"), { recursive: true }));
  await writeFile(join(src, "src", "art", "Art.tsx"), "export const Art = () => null;");
  const saved = await saveVersion({ base, workspaceId: "ws-1", ideaId: "edi-1", runId: "run-1", strategy: "designer_programatico", copy, version: approved(), sourceDir: src });
  assert.equal(saved.key, versionKey({ workspaceId: "ws-1", ideaId: "edi-1", imageSha256: sha(art) }));
  assert.deepEqual(await readFile(join(saved.dir, "arte.jpg")), art, "bytes exatos da arte aprovada");
  assert.equal(await readFile(join(saved.dir, "fonte", "src", "art", "Art.tsx"), "utf8"), "export const Art = () => null;");
  const loaded = await loadVersion({ base, key: saved.key });
  assert.deepEqual(loaded.problems, []);
  assert.equal(loaded.meta.round, 2);
  assert.equal(loaded.meta.review.art.mean, 6.2);
  assert.deepEqual(loaded.meta.copy, copy);
  const listed = await listVersions({ base, workspaceId: "ws-1", ideaId: "edi-1" });
  assert.equal(listed.length, 1);
  assert.equal(listed[0].key, saved.key);
}));

test("não guarda versão sem Gate desta imagem ou sem revisão aprovada", async () => withBase(async (base) => {
  const other = approved();
  other.gate.imageSha256 = sha(Buffer.from("outra"));
  await assert.rejects(saveVersion({ base, workspaceId: "ws", ideaId: "edi", version: other }), /Quality Gate/);
  const rejected = approved();
  rejected.sceneReview.verdict = "reject";
  await assert.rejects(saveVersion({ base, workspaceId: "ws", ideaId: "edi", version: rejected }), /revisão aprovada/);
  await assert.rejects(saveVersion({ base, workspaceId: "../x", ideaId: "edi", version: approved() }).then(() => loadVersion({ base, key: "../x/edi/abc" })), /chave da versão inválida/);
}));

test("conferência determinística: imagem alterada, grave, revisão reprovada e versão velha bloqueiam", async () => withBase(async (base) => {
  const saved = await saveVersion({ base, workspaceId: "ws", ideaId: "edi", copy, version: approved() });
  await writeFile(join(saved.dir, "arte.jpg"), Buffer.from("adulterada"));
  const tampered = await loadVersion({ base, key: saved.key });
  assert.ok(tampered.problems.some((item) => /SHA-256 diferente/.test(item)));
  const meta = JSON.parse(await readFile(join(saved.dir, "versao.json"), "utf8"));
  assert.ok(versionProblems({ ...meta, review: { ...meta.review, diagnosis: [{ severity: "grave" }] } }, art).some((item) => /grave/.test(item)));
  assert.ok(versionProblems({ ...meta, review: { ...meta.review, verdict: "reject" } }, art).some((item) => /não aprovou/.test(item)));
  assert.ok(versionProblems(meta, art, { now: Date.parse(meta.savedAt) + MAX_VERSION_AGE_MS + 1 }).some((item) => /antiga demais/.test(item)));
  assert.deepEqual(versionProblems(meta, art), []);
}));

test("poda: no máximo 6 versões por pauta", async () => withBase(async (base) => {
  for (let index = 0; index < 8; index += 1) {
    const image = Buffer.from(`arte-${index}`);
    const saved = await saveVersion({ base, workspaceId: "ws", ideaId: "edi", version: approved(image) });
    const at = new Date(Date.now() - (8 - index) * 60000);
    await utimes(saved.dir, at, at);
  }
  assert.equal((await listVersions({ base, workspaceId: "ws", ideaId: "edi" })).length, 6);
}));

test("recuperação: só verificações determinísticas (integridade + OCR do texto aprovado), sem IA", async () => withBase(async (base) => {
  const saved = await saveVersion({ base, workspaceId: "ws", ideaId: "edi", copy, version: approved() });
  const ok = await verifyVersion({ key: saved.key, versionBase: base, ocr: async () => ["COMEÇAR É", "GRÁTIS.", "link na bio"] });
  assert.deepEqual(ok.problems, []);
  assert.ok(ok.checks.some((item) => /SHA-256/.test(item)));
  assert.ok(ok.checks.some((item) => /OCR: texto aprovado lido/.test(item)));
  const missing = await verifyVersion({ key: saved.key, versionBase: base, ocr: async () => ["outra coisa"] });
  assert.ok(missing.problems.some((item) => /texto aprovado ausente/.test(item)));
  const blind = await verifyVersion({ key: saved.key, versionBase: base, ocr: async () => undefined });
  assert.ok(blind.problems.some((item) => /OCR indisponível/.test(item)), "sem OCR não troca às cegas");
  const recover = source("scripts/editorial/recover-version.mjs");
  assert.doesNotMatch(recover, /from "\.\/(ai-relay|claude-ask|programmatic-studio|codex-social-schedule)\.mjs"|createRelay|\.ask\(/, "nenhuma chamada de IA na recuperação");
}));

test("backend: chamada da troca pelo mesmo caminho do piloto", async () => {
  let body;
  const result = await callBackend({ workspaceId: "ws", action: "swap_version", publicationId: "soc-1" }, { run: async (code) => { body = code; return "log\n{\"replaced\":\"soc-1\"}\n"; } });
  assert.deepEqual(result, { replaced: "soc-1" });
  assert.match(body, /^const request = \{"workspaceId":"ws","action":"swap_version","publicationId":"soc-1"\};\n/);
  assert.match(body, /async function swapVersion\(\)/);
});

test("backend swap_version: troca sem reprovar em nome do cliente e com as travas de publicação", () => {
  const backend = source("scripts/editorial/codex-social-backend.mjs");
  const block = backend.slice(backend.indexOf("async function swapVersion()"), backend.indexOf("async function run()"));
  assert.match(backend, /if \(mode === "swap_version"\) return swapVersion\(\);/);
  assert.match(block, /requireCondition\(post\.state === "AWAITING_APPROVAL"/);
  assert.match(block, /payload\.editorialIdeaId === request\.ideaId/);
  assert.match(block, /verifyApprovedArt\(\[body\], request\.approvals\)/);
  assert.match(block, /width === 1080 && height === 1350 && codec === "jpeg"/);
  assert.match(block, /matchesRejectedPiece\(/);
  assert.match(block, /rule\?\.enabled === true/);
  assert.match(block, /Esta versão já é a que aguarda aprovação/);
  // Cancela a anterior ANTES de criar (legenda única por pauta) e cria com chave própria no MESMO horário.
  assert.ok(block.indexOf("c.social.posts.cancel({ ...scope, postId: plan.id") < block.indexOf("c.social.posts.create("));
  assert.match(block, /:versao:\$\{sha\.slice\(0, 12\)\}/);
  assert.match(block, /when: \{ mode: "schedule", localDateTime: slot, timezone \}/);
  // Não é reprovação: nenhum pedido de refação, nenhuma decisão gravada, a pauta não volta ao Bolsão no caminho feliz.
  assert.doesNotMatch(block, /insert into publication_redo_requests|set decision|status='rejected'/i);
  assert.equal((block.match(/status='available'/g) ?? []).length, 1, "a pauta só volta ao Bolsão se a nova versão não nascer aguardando aprovação");
  assert.match(block, /if \(created\.state !== "AWAITING_APPROVAL"\)/);
});

test("piloto: guarda cada versão aprovada (Gate + revisão) e escolhe o formato antes de qualquer IA", () => {
  const schedule = source("scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /if \(gated\.gate\?\.approved && sceneReview\?\.verdict === "approve"\) \{\r?\n\s+const kept = await saveVersion\(/);
  assert.match(schedule, /const designVersionBase = /);
  assert.match(schedule, /action: "select", allowCreate: submitting && !onlyIdea && !onlyFormat, \.\.\.\(onlyFormat \? \{ format: onlyFormat \} : \{\}\),/);
  assert.match(schedule, /\["single_image", "carousel"\]\.includes\(value\)/);
  const backend = source("scripts/editorial/codex-social-backend.mjs");
  assert.match(backend, /&& \(!format \|\| item\.format === format\) && \(only \?/);
});

// CMKV-020 (07/12/2026): o kit do designer saiu SEM a foto da camiseta (o catálogo só vinha com as chaves da composição
// livre e só voltava se o briefing do Diretor listasse produtos); o designer desenhou uma costura vetorial.
test("estratégia com kit próprio pede as fotos oficiais do produto; sem elas, nenhuma sessão do designer", async () => {
  const { ownKitStrategiesOn } = await import("../scripts/editorial/creative-strategies.mjs");
  assert.equal(ownKitStrategiesOn({}), false);
  assert.equal(ownKitStrategiesOn({ VORIX_STRATEGY_DESIGNER: "on" }), true);
  assert.equal(ownKitStrategiesOn({ VORIX_STRATEGY_HYBRID: "1" }), true);
  assert.equal(ownKitStrategiesOn({ VORIX_FREE_LAYOUT: "on" }), false);
  const schedule = source("scripts/editorial/codex-social-schedule.mjs");
  assert.match(schedule, /\.\.\.\(ownKitStrategiesOn\(\) \? \{ strategyProducts: true \} : \{\}\),/);
  const guard = schedule.indexOf('if (plan.mode === "physical_product" && !(inventory.products ?? []).length) throw new Error("PREFLIGHT:');
  assert.ok(guard > 0 && guard < schedule.indexOf("const pre = await designerPreflight("), "a falta do produto barra ANTES da verificação prévia e da sessão");
  const backend = source("scripts/editorial/codex-social-backend.mjs");
  assert.match(backend, /\|\| request\.strategyProducts === true\)/);
  assert.match(backend, /\.\.\.\(productCatalog\.length \? \{ productCatalog \} : \{\}\), calendar,/);
  assert.doesNotMatch(backend, /creativeBrief\?\.products\?\.length \? \{ productCatalog \}/);
});

// CMKV-020 r1 (07/12/2026): o designer recortou a foto oficial num arquivo novo (recorte-gola-manga.png); o render dele não
// acusou nada e o Quality Gate barrou PRODUCT_TOO_SMALL (3%, só a miniatura P1) — uma rodada de correção inteira. Agora o
// render do designer acusa com a mesma conta do Gate, e o briefing manda recortar o próprio P… por CSS.
test("render do designer acusa produto oficial abaixo de 12% (recorte em arquivo novo não conta); briefing orienta o recorte por CSS", async () => {
  const { execFileSync } = await import("node:child_process");
  const { existsSync } = await import("node:fs");
  const { mkdir } = await import("node:fs/promises");
  const { prepareDesignKit } = await import("../scripts/editorial/design-studio.mjs");
  const sharp = (await import("sharp")).default;
  const dir = await mkdtemp(join(tmpdir(), "produto-"));
  try {
    const kit = join(dir, "kit");
    const png = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: "#d8c0a0" } }).png().toBuffer();
    const inventory = await prepareDesignKit({ kit, brandName: "Marca", logos: [{ data: (await png(60, 24)).toString("base64"), variant: "PRIMARY", backgrounds: [] }],
      products: [{ id: "produto:038:Bege", data: (await png(128, 160)).toString("base64"), productCode: "038", variantLabel: "Bege", label: "camiseta bege" }], copy: { headline: "Título", support: "", cta: "" } });
    assert.deepEqual(inventory.products.map((item) => item.file), ["P1.png"]);
    await writeFile(join(kit, "src", "art", "Art.tsx"), "export const Art = () => null;\n");
    const out = join(dir, "out");
    await mkdir(out, { recursive: true });
    const render = async (images) => {
      await writeFile(join(kit, "render-art.mjs"), `console.log(JSON.stringify({ ok: true, problems: [], screens: [{ screen: 1, images: ${JSON.stringify(images)} }] }));\n`);
      await writeFile(join(kit, "src", "art", "Art.tsx"), `export const Art = () => null;\n// ${images.join(" ")}\n`);
      return JSON.parse(execFileSync(process.execPath, [join(kit, "render.mjs")], { encoding: "utf8", env: { ...process.env, VORIX_KIT_DIR: kit, VORIX_OUT_DIR: out } }).trim().split("\n").at(-1));
    };
    // r1 real: o close veio de um arquivo derivado; a foto oficial só na miniatura (≈ 3%).
    const r1 = await render(["recorte-gola-manga.png @0,0 1080x1350 ×1.05", "P1.png @836,1040 200x250", "logo-negativo-sem-margem.png @44,54 178x66"]);
    assert.equal(r1.problems.length, 1);
    assert.match(r1.problems[0], /produto oficial pequeno: P1\.png ocupa 3% da arte — o Quality Gate exige 12%/);
    assert.equal(r1.preserved, undefined, "com o problema, não vira versão válida");
    const none = await render(["recorte-gola-manga.png @0,0 1080x1350"]);
    assert.match(none.problems[0], /nenhuma foto oficial \(P1\.png…\) na arte/);
    // r2 real: o próprio P1.png ampliado por CSS (caixa maior que o quadro) — passa e vira versão válida.
    const r2 = await render(["P1.png @-120,-60 1300x1624 ×1.05", "P1.png @836,1040 200x250"]);
    assert.deepEqual(r2.problems, []);
    assert.match(r2.preserved, /versão válida guardada/);
    assert.ok(existsSync(join(out, "valida", "src", "art", "Art.tsx")));
  } finally { await rm(dir, { recursive: true, force: true }); }
  const studio = source("scripts/editorial/design-studio.mjs");
  assert.match(studio, /use o PRÓPRIO arquivo P… e recorte por CSS/);
  assert.doesNotMatch(studio, /ganham NOME NOVO em public\/ \(ex\.: recorte-P1\.png\)/, "o briefing não sugere mais recorte do produto em arquivo novo");
});
