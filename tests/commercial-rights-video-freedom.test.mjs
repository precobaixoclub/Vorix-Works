import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CATALOG_CLAIMS_RULE, catalogEligibility, defaultCommercialRights, parseCommercialRights } from "../dist/application/creative-engine/commercial-rights.js";
import { readCommercialRights, withCommercialRights } from "../scripts/editorial/commercial-rights.mjs";
import { conceptResourceLines, hasProcessFootage, reviewCategory, siteProbeSummary } from "../scripts/editorial/video-director.mjs";
import { defaultCaptures, manifestFor } from "../scripts/editorial/refresh-site-captures.mjs";
import { siteDomain } from "../scripts/editorial/programmatic-video-host.mjs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const CMKV = "workspace-cee-prelaunch-mv47cmfh";
const DECLARED = {
  workspaceId: CMKV, catalog: "all", uses: { organic: true, paid: false }, channels: ["instagram", "facebook"], exceptions: [],
  declaration: { by: "responsável pela empresa", role: "proprietário", at: "2026-12-11", statement: "Como responsável pela empresa, declaro possuir autorização para comercializar e divulgar os produtos do catálogo, dentro do escopo dos respectivos direitos." },
};

test("autorização comercial: catálogo inteiro declarado — todos os produtos (inclusive novos) elegíveis no orgânico", () => {
  const parsed = parseCommercialRights(DECLARED, CMKV);
  assert.equal(parsed.ok, true);
  const result = catalogEligibility(parsed.rights, ["000001", "000049", "000999-novo"], { use: "organic", channels: ["instagram", "facebook"] });
  assert.deepEqual(result.eligible, ["000001", "000049", "000999-novo"]);
  assert.deepEqual(result.excluded, []);
  assert.match(result.scope, /declarada: todo o catálogo; orgânico; canais instagram, facebook/);
  assert.match(parsed.rights.declaration.statement, /declaro possuir autorização/);
});

test("autorização comercial: modalidade e canal não declarados nunca são presumidos", () => {
  const { rights } = parseCommercialRights(DECLARED, CMKV);
  const paid = catalogEligibility(rights, ["000001"], { use: "paid", channels: ["instagram"] });
  assert.deepEqual(paid.eligible, []);
  assert.match(paid.excluded[0].reason, /anúncio pago fora da autorização/);
  const tiktok = catalogEligibility(rights, ["000001"], { use: "organic", channels: ["tiktok"] });
  assert.deepEqual(tiktok.eligible, []);
  assert.match(tiktok.excluded[0].reason, /canal fora da autorização: tiktok/);
  // Uso ausente no registro = falso.
  const { rights: noUses } = parseCommercialRights({ ...DECLARED, uses: {} }, CMKV);
  assert.deepEqual(noUses.uses, { organic: false, paid: false });
});

test("autorização comercial: exceção individual e lista declarada explicam cada exclusão", () => {
  const { rights } = parseCommercialRights({ ...DECLARED, exceptions: [{ code: "000010", reason: "pedido do fornecedor" }] }, CMKV);
  const result = catalogEligibility(rights, ["000010", "000011"], { use: "organic" });
  assert.deepEqual(result.eligible, ["000011"]);
  assert.deepEqual(result.excluded, [{ code: "000010", reason: "exceção registrada: pedido do fornecedor" }]);
  const { rights: listed } = parseCommercialRights({ ...DECLARED, catalog: "listed", allowed: ["000011"] }, CMKV);
  assert.deepEqual(catalogEligibility(listed, ["000010", "000011"], { use: "organic" }).excluded, [{ code: "000010", reason: "fora da lista declarada" }]);
});

test("autorização comercial: sem registro = padrão orgânico; registro de outra empresa, sem declaração ou malformado = erro", () => {
  assert.deepEqual(parseCommercialRights(undefined, CMKV), { ok: true, rights: defaultCommercialRights(CMKV) });
  assert.equal(defaultCommercialRights(CMKV).uses.paid, false);
  assert.equal(parseCommercialRights({ ...DECLARED, workspaceId: "workspace-outra" }, CMKV).ok, false);
  assert.equal(parseCommercialRights({ ...DECLARED, declaration: {} }, CMKV).ok, false);
  assert.equal(parseCommercialRights({ ...DECLARED, catalog: "tudo" }, CMKV).ok, false);
  assert.equal(parseCommercialRights("sim", CMKV).ok, false);
  assert.match(CATALOG_CLAIMS_RULE, /Não afirme licenciamento, parceria oficial/);
});

test("registro no servidor: lê só o arquivo da empresa e anexa ao pedido; arquivo trocado de empresa = erro", async () => {
  const root = await mkdtemp(join(tmpdir(), "rights-"));
  try {
    await writeFile(join(root, `${CMKV}.json`), JSON.stringify(DECLARED));
    assert.deepEqual(await readCommercialRights(CMKV, { root }), DECLARED);
    assert.equal(await readCommercialRights("workspace-sem-registro", { root }), undefined);
    assert.equal(await readCommercialRights("../etc", { root }), undefined);
    const request = await withCommercialRights({ action: "video_select", workspaceId: CMKV }, { root });
    assert.deepEqual(request.commercialRights, DECLARED);
    assert.deepEqual(await withCommercialRights({ action: "ai_runtime_report" }, { root }), { action: "ai_runtime_report" });
    await writeFile(join(root, "workspace-x.json"), JSON.stringify(DECLARED));
    await assert.rejects(readCommercialRights("workspace-x", { root }), /outra empresa/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("CMKV: nenhuma lista fixa de produtos bloqueados/liberados; o catálogo elegível vem da autorização", () => {
  const backend = read("../scripts/editorial/codex-social-backend.mjs");
  assert.doesNotMatch(backend, /cmkvEditorialProducts|cmkvThirdPartyBrandProducts/);
  assert.match(backend, /catalogEligibility\(/);
  assert.match(backend, /if \(mode === "catalog_scope"\)/);
  assert.match(backend, /if \(mode === "site_capture_targets"\)/);
  // Imagem/carrossel e vídeo recebem a regra de fidelidade e de não afirmar parceria.
  assert.ok((backend.match(/CATALOG_CLAIMS_RULE/g) ?? []).length >= 3);
  // Os três pontos que chamam o backend anexam a autorização da empresa.
  for (const file of ["codex-social-schedule.mjs", "codex-social-video.mjs", "codex-social-redo.mjs"]) {
    assert.match(read(`../scripts/editorial/${file}`), /withCommercialRights\(/, file);
    assert.match(read(`../scripts/editorial/${file}`), /import \{ withCommercialRights \} from "\.\/commercial-rights\.mjs"/, file);
  }
});

test("Diretor: recursos do site ao vivo ANTES do conceito, sem obrigar o site e sem prescrever slides", () => {
  const probe = { title: "CMKV Wears", inputs: [{ placeholder: "Buscar camisetas" }], headings: ["Novidades"], buttons: ["Adicionar à sacola"], links: [{ text: "Camisetas", href: "https://vorixworks.com/s/cmkv-wears/c/camisetas" }] };
  const summary = siteProbeSummary(probe);
  assert.match(summary, /campos: Buscar camisetas/);
  assert.match(summary, /páginas: Camisetas → https:\/\/vorixworks\.com\/s\/cmkv-wears\/c\/camisetas/);
  const lines = conceptResourceLines({ site: "https://vorixworks.com/s/cmkv-wears", probe, productPhotos: true }).join("\n");
  assert.match(lines, /nenhum é obrigatório/);
  assert.match(lines, /GRAVAÇÃO REAL DO SITE AO VIVO/);
  assert.match(lines, /NÃO conta como filmagem \(usesRealisticFootage = false\)/);
  assert.match(lines, /tocar em cor\/tamanho\/opção/);
  assert.match(lines, /O que o site tem agora: .*Buscar camisetas/);
  assert.match(lines, /cara de apresentação de slides/);
  assert.doesNotMatch(lines, /quadro\/cartão de foto/);
  // Empresa sem site: os demais recursos continuam (universal).
  const noSite = conceptResourceLines({}).join("\n");
  assert.doesNotMatch(noSite, /GRAVAÇÃO REAL DO SITE/);
  assert.match(noSite, /câmera simulada/);
  assert.match(conceptResourceLines({ processWithoutFootage: true }).join("\n"), /não invente bastidor/);
  const video = read("../scripts/editorial/codex-social-video.mjs");
  assert.match(video, /conceptResourceLines\(\{ site: selection\.site, probe: siteProbe/);
  assert.ok(video.indexOf("siteProbe = await host.probeSite") < video.indexOf("conceito (Diretor Criativo)"), "sondagem antes do conceito");
  assert.doesNotMatch(video, /quadro\/cartão de foto, zoom e câmera/);
  assert.match(video, /links do próprio site/);
});

test("processo físico: nenhuma cena gerada por IA; só com gravação real do cliente", () => {
  assert.equal(hasProcessFootage([{ kind: "video", role: "footage" }]), true);
  assert.equal(hasProcessFootage([{ kind: "video", role: "screen_recording" }, { kind: "image", role: "product_photo" }]), false);
  const video = read("../scripts/editorial/codex-social-video.mjs");
  assert.doesNotMatch(video, /PROCESS_SCENES/);
  assert.match(video, /wantsProcessScenes\(idea\) && !hasProcessFootage\(materials\)/);
  assert.match(video, /outcome: "não geradas"/);
});

test("revisão por categoria: produto físico com gravação do site continua 'apparel'; software com tela segue 'software'", () => {
  assert.equal(reviewCategory({ businessKind: "physical_products", materials: [{ kind: "video", role: "screen_recording" }, { kind: "image", role: "screenshot" }] }), "apparel");
  assert.equal(reviewCategory({ businessKind: "software", materials: [{ kind: "image", role: "screenshot" }] }), "software");
  assert.equal(reviewCategory({ businessKind: "unknown", materials: [{ kind: "image", role: "product_photo" }] }), "apparel");
});

test("capturas do site: todas as empresas com site; manifesto pelo domínio, senão capturas padrão sem duplicar", () => {
  const manifests = [
    { dir: "preco-baixo-club", captures: [{ file: "pbc-home.jpg", sourceUrl: "https://precobaixoclub.com.br/" }] },
    { dir: "rumo-ao-altar", captures: [{ file: "ra.jpg", sourceUrl: "https://www.rumoaoaltar.com.br/demo" }, { file: "ra-home.jpg", sourceUrl: "https://rumoaoaltar.com.br/" }] },
  ];
  assert.equal(manifestFor("https://precobaixoclub.com.br", manifests, siteDomain)?.dir, "preco-baixo-club");
  assert.equal(manifestFor("https://rumoaoaltar.com.br", manifests, siteDomain)?.dir, "rumo-ao-altar");
  assert.equal(manifestFor("https://vorixworks.com/s/cmkv-wears", manifests, siteDomain), undefined);
  assert.equal(manifestFor("https://vorixworks.com", manifests, siteDomain), undefined);
  const defaults = defaultCaptures(CMKV, "https://vorixworks.com/s/cmkv-wears");
  assert.deepEqual(defaults.map((d) => [d.file, d.form, d.width]), [["site-cee-prelaunch-mv47cmfh-inicio.jpg", "desktop", 2560], ["site-cee-prelaunch-mv47cmfh-inicio-celular.jpg", "mobile", 780]]);
  const script = read("../scripts/editorial/refresh-site-captures.mjs");
  assert.doesNotMatch(script, /const BRANDS = \[/);
  assert.match(script, /action: "site_capture_targets"/);
  assert.match(script, /state\.own > 0 && !state\.registered\.length/);
  assert.match(script, /materialType: "screenshot_site"/);
});

test("kit: a sondagem lista os links do próprio site e o deploy do motor de vídeo leva o capture.mjs", () => {
  const capture = read("../assets/video-kit/capture.mjs");
  assert.match(capture, /links: \(\(\) => \{ const seen = new Set\(\)/);
  assert.match(capture, /u\.origin !== location\.origin/);
  assert.match(read("../scripts/deploy/deploy-video-engine.sh"), /^KIT_FILES="[^"]*\bcapture\.mjs\b[^"]*"/m);
});
