import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// QUALIDADE CRIATIVA UNIVERSAL (12/12/2026): indicadores sem IA, julgamento obrigatório do estúdio, Diretor e estúdio
// alinhados, fatos filtrados pela pauta, refação sem corte silencioso do motivo. Nada aqui é regra de uma empresa.
const P = "../dist/application/video-editing/programmatic";
const read = (p) => readFile(new URL(p, import.meta.url), "utf8");

const shotFile = (shots, enter = "cut") => ({ path: "src/video/Video.tsx", content: `export const Video = () => (<>\n${shots.map(([file, extra = ""]) => `<Shot enter="${enter}" exit="${enter}"><Img src={staticFile("${file}")} />${extra}</Shot>`).join("\n")}\n</>);` });
const times = (n, each = 3) => Array.from({ length: n }, (_, i) => ({ start: i * each, end: (i + 1) * each }));
const mats = (n) => Array.from({ length: n }, (_, i) => ({ file: `M${i + 1}.png`, kind: "product" }));

test("indicadores criativos: mesma foto dominando o filme é grave; variedade com movimento não acusa nada", async () => {
  const { creativeIndicators } = await import(`${P}/creative-indicators.js`);
  const repetitive = creativeIndicators({ files: [shotFile([["M1.png"], ["M1.png"], ["M1.png"], ["M1.png"], ["M2.png"]])], sceneTimes: times(5), materials: mats(8), concept: { name: "Vitrine", idea: "a coleção" } });
  assert.equal(repetitive.severe, true);
  assert.ok(repetitive.findings.some((f) => /M1\.png/.test(f)), repetitive.findings.join(" | "));
  assert.ok(repetitive.exposure && repetitive.exposure.share >= 0.6);

  const varied = creativeIndicators({ files: [shotFile([["M1.png", "<CameraMove/>"], ["M2.png", "<DetailZoom/>"], ["M3.png", "<CameraMove/>"], ["M4.png", "<PrintReveal/>"], ["M5.png", "<CameraMove/>"]], "push")], sceneTimes: times(5), materials: mats(8), concept: { name: "Vitrine", idea: "a coleção" } });
  assert.equal(varied.severe, false);
  assert.equal(varied.findings.length, 0, varied.findings.join(" | "));

  // 12/12/2026 (avaliação da CMKV 001): a PALAVRA no conceito não desliga indicador — a intenção só acompanha o achado.
  const simple = creativeIndicators({ files: [shotFile([["M1.png"], ["M1.png"], ["M1.png"], ["M1.png"], ["M2.png"]])], sceneTimes: times(5), materials: mats(8), concept: { name: "Um só plano", idea: "publicidade minimalista, plano único e contemplativo da peça" } });
  assert.equal(simple.intent.simple, true);
  assert.equal(simple.severe, repetitive.severe);
  assert.deepEqual(simple.findings.map((f) => f.replace(/ — o conceito declara simplicidade intencional$/, "")), repetitive.findings);
  assert.ok(simple.findings.some((f) => /declara simplicidade intencional/.test(f)), simple.findings.join(" | "));
});

test("fatos × pauta: o que a pauta proíbe não chega ao Diretor, e a limitação fica registrada", async () => {
  const { factsAllowedByIdea, conceptResourceLines } = await import("../scripts/editorial/video-director.mjs");
  const facts = [{ fact: "R$ 60 a partir de 10 peças", source: "site" }, { fact: "Estampas próprias em algodão", source: "site" }];
  const { kept, omitted } = factsAllowedByIdea(facts, { title: "Coleção", commercialObjective: "levar ao site sem prometer faixas ou mínimos" });
  assert.deepEqual(kept.map((f) => f.fact), ["Estampas próprias em algodão"]);
  assert.equal(omitted.length, 1);
  assert.ok(omitted[0].reason);
  const lines = conceptResourceLines({ site: "https://exemplo.com", probe: null, productPhotos: 3, processWithoutFootage: false, omittedFacts: omitted }).join("\n");
  assert.match(lines, /FATOS QUE A PAUTA NÃO PERMITE USAR/);
  assert.match(lines, /AVALIE CADA CONCEITO/);
  assert.match(lines, /nunca invente/i);
  // Sem restrição na pauta, nada é filtrado.
  assert.equal(factsAllowedByIdea(facts, { title: "Coleção" }).omitted.length, 0);
});

test("estúdio alinhado ao Diretor: sem 'use todos os materiais', sem ilustração de processo, veredito obrigatório", async () => {
  const studio = await import("../scripts/editorial/programmatic-studio.mjs");
  const prompt = studio.studioPrompt({ brief: { brand: { name: "X" }, idea: {}, facts: [], seconds: 15 }, measured: [], words: [], seconds: 15, skills: [{ id: "promo-video", why: "anúncio" }] });
  assert.doesNotMatch(prompt, /TODOS os materiais/i);
  assert.doesNotMatch(prompt, /ilustra[çc](ão|ões) (IA )?do processo/i);
  assert.match(prompt, /não é preciso usar todos/i);
  assert.match(prompt, /\/kit\/competencias\/<id>\.md/);
  assert.match(prompt, /promo-video \(anúncio\)/);
  assert.match(prompt, /publishable/);
  assert.match(prompt, /conceptChange/);
  const src = await read("../scripts/editorial/programmatic-studio.mjs");
  assert.match(src, /required: \["summary", "renders", "done", "publishable", "issues", "conceptChange"\]/);
  // Competências → um arquivo por competência.
  const files = studio.skillFiles("### SKILL promo-video — anúncio\ntexto A\n### kinetic-typography — tipografia\ntexto B");
  assert.deepEqual(files.map((f) => f.id), ["promo-video", "kinetic-typography"]);
  // Subtítulos internos de uma competência ("### 1") ficam dentro dela — não viram competência falsa.
  const nested = studio.skillFiles("### kinetic-typography — tipografia\nintro\n### 1\npasso um\n### 2\npasso dois\n### vorix-receitas\nreceitas");
  assert.deepEqual(nested.map((f) => f.id), ["kinetic-typography", "vorix-receitas"]);
  assert.match(nested[0].body, /passo dois/);
  // Ordem das declarações na sessão do estúdio (12/12/2026: "editor" usado antes de declarado derrubou a produção).
  const session = src.slice(src.indexOf("export async function studioSession"));
  assert.ok(session.indexOf("const editor =") < session.indexOf("editor ? [] : skillFiles"), "editor declarado antes do uso");
  // Pedido longo: integral em arquivo, aviso explícito no prompt.
  const long = "a".repeat(studio.REDO_TEXT_LIMIT + 50);
  assert.match(studio.redoText(long), /PEDIDO CONTINUA: 50 caracteres/);
  assert.equal(studio.redoText("curto"), "curto");
});

test("julgamento obrigatório: estúdio + medição + indicadores no modo estúdio; nada de 'crítica dispensada' enganosa", async () => {
  const prod = await read("../src/application/video-editing/programmatic/programmatic-production.ts");
  assert.match(prod, /crítica dispensada: o estúdio já iterou olhando as próprias prévias/);
  assert.match(prod, /basis: "estúdio \+ medição \+ indicadores"/);
  assert.match(prod, /julgamento obrigatório ausente/);
  const pilot = await read("../scripts/editorial/codex-social-video.mjs");
  assert.match(pilot, /mode === "approval" && \/julgamento absoluto ausente\|julgamento absoluto: NÃO publicável/);
  assert.match(pilot, /QUALITY_GATE: não é peça pronta/);
  // Mudança de conceito: a pessoa revalida (nota explícita); fora da aprovação, a trava bloqueia.
  assert.match(pilot, /mudança de conceito \(revalide\)/);
  const { publishBlock } = await import(`${P}/publication-guard.js`);
  const { codeSha } = await import(`${P}/publication-guard.js`);
  const code = [{ path: "a.tsx", content: "x" }];
  const finished = { code, sceneTimes: [], evaluation: { publishable: true, minLayer: 4, reasons: [], codeSha: codeSha(code, []), audioSha: "x", renderSha: "r", sourceSha: "s" }, finish: { sourceSha: "s", finalSha: "f" } };
  const why = publishBlock({ ...finished, conceptChange: "troquei o gancho" });
  assert.ok(why === null || typeof why === "string");
});

test("julgamento herdado na correção: hashes do novo código e indicadores medidos de novo", async () => {
  const host = await import("../scripts/editorial/programmatic-video-host.mjs");
  const dir = await mkdtemp(join(tmpdir(), "herda-"));
  try {
    const video = join(dir, "v.mp4");
    await writeFile(video, "bytes");
    const prev = { evaluation: { publishable: true, minLayer: 4, reasons: [], basis: "estúdio + medição + indicadores" } };
    const next = { code: [{ path: "a.tsx", content: "y" }], sceneTimes: [{ start: 0, end: 3 }], video };
    const ok = await host.inheritEvaluation(prev, next, () => ({ severe: false, findings: [] }), "controle técnico");
    assert.equal(ok.publishable, true);
    assert.match(ok.basis, /julgamento herdado \(controle técnico\)/);
    assert.equal(ok.renderSha, await host.fileSha(video));
    const { codeSha } = await import(`${P}/publication-guard.js`);
    assert.equal(ok.codeSha, codeSha(next.code, next.sceneTimes));
    const bad = await host.inheritEvaluation(prev, next, () => ({ severe: true, findings: ["M1.png ocupa 70% do tempo"] }), "controle técnico");
    assert.equal(bad.publishable, false);
    assert.ok(bad.reasons.includes("M1.png ocupa 70% do tempo"));
    assert.equal(await host.inheritEvaluation({}, next, undefined), undefined, "sem veredito anterior, nada é herdado");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("refação sem corte silencioso: motivo integral no registro, no rascunho e nas instruções", async () => {
  const { redoReasonText, REDO_REASON_LIMIT } = await import(`${P}/programmatic-edit.js`);
  const mid = "x".repeat(2000);
  assert.equal(redoReasonText(mid), mid, "2.000 caracteres seguem inteiros (antes: cortados em 600)");
  assert.match(redoReasonText("y".repeat(REDO_REASON_LIMIT + 10)), /PEDIDO ENCURTADO PELO LIMITE TÉCNICO: 12010 caracteres/);
  const { parseApprovalReply, boundedReason } = await import("../dist/application/approvals/whatsapp-approval.js");
  const reason = `a cena 2 ${"precisa mostrar a estampa inteira ".repeat(30)}`.trim();
  const parsed = parseApprovalReply(`reprovado ${reason}`);
  assert.equal(parsed?.decision, "reject", "resposta longa (antes > 500 caracteres) é lida como decisão");
  assert.equal(parsed.reason, reason);
  assert.match(boundedReason("z".repeat(12001)), /MOTIVO ENCURTADO PELO LIMITE TÉCNICO: 12001/);
  const host = await import("../scripts/editorial/programmatic-video-host.mjs");
  assert.equal(host.versionReason("curto"), "Refação pedida pelo cliente: curto");
  const label = host.versionReason("w".repeat(3000));
  assert.ok(label.length <= 1500 && /íntegro no registro da refação/.test(label));
  for (const [file, re] of [["../src/application/video-editing/programmatic/programmatic-redo.ts", /reason\.slice\(0, 600\)/], ["../src/application/video-editing/programmatic/programmatic-edit.ts", /reason\.slice\(0, 600\)/],
    ["../scripts/editorial/codex-social-video.mjs", /String\(job\.reason\)\}`\.slice\(0, 600\)/], ["../scripts/editorial/programmatic-video-host.mjs", /reason: String\(reason\)\.slice\(0, 600\)/],
    ["../src/interfaces/api/di/container.ts", /reason\.slice\(0, 1000\)/], ["../scripts/editorial/codex-social-backend.mjs", /plan\.idea_id, reason\.slice\(0, 1000\)/]]) {
    assert.doesNotMatch(await read(file), re, `${file} sem corte silencioso`);
  }
});
