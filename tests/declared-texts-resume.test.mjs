// TEXTOS DECLARADOS + RETOMADA GRAVADA (11/12/2026, prova CMKV-030b): a direção do Diretor pediu um selo "COLEÇÃO 01" fora
// do texto aprovado — o gerador desenhou e o Gate reprovou depois do gasto. Agora todo texto visível é DECLARADO no copy
// (título, apoio, chamada e complementares), conferido pelas mesmas travas, e o pedido ao gerador é checado ANTES de gastar.
// E uma execução gravada pode ser retomada sem nova chamada (respostas e imagem original da auditoria), com a autorização
// de texto do cliente passando pela mesma conferência.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { advertisingCopySchema, advertisingCopyWithCtaSchema, copyBriefLines, EXTRA_KINDS, sanitizeAdvertisingCopy, sanitizeExtras } from "../dist/application/creative-engine/advertising-copy.js";
import { directionRecord } from "../dist/application/creative-engine/creative-director.js";
import { cleanImageDirection, declaredTexts, designPackage, fullAdImageRequest, requestTextConsistency, transcriptionCheck, undeclaredQuotes } from "../scripts/editorial/design-studio.mjs";
import { copyWords } from "../scripts/editorial/framing.mjs";
import { buildCreativeContract, contractBrief } from "../scripts/editorial/creative-contract.mjs";
import { authorizedCaptionCleared, loadRecordedRun, parseTextAuthorization, recordedArtMatches, recordedImage, recordedProvider, withAuthorizedTexts } from "../scripts/editorial/resume-run.mjs";

const SOURCE = "Posicionar a CMKV como fábrica para marca independente. Crie a coleção. A CMKV fabrica e estampa na frente, nas costas ou nos dois lados. Converse sobre seu drop pelo link na bio. Camiseta a partir de R$ 49,90.";
const base = { headline: "Sua marca. Sua primeira coleção.", support: "Você cria a coleção. A CMKV fabrica e estampa.", cta: "Fale do seu drop pelo link na bio" };
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

// ------------------------------------------------------------------ contrato do Diretor: complementares declarados

test("o copy do Diretor declara os complementares (schema estrito, tipos fechados)", () => {
  for (const schema of [advertisingCopySchema, advertisingCopyWithCtaSchema]) {
    assert.ok(schema.required.includes("extras"));
    assert.deepEqual(schema.properties.extras.items.properties.kind.enum, [...EXTRA_KINDS]);
    assert.deepEqual(schema.properties.extras.items.required, ["text", "kind", "purpose", "essential"]);
  }
  assert.deepEqual([...EXTRA_KINDS], ["selo_editorial", "chamada_secundaria", "tipografico", "informacao_comercial", "rotulos"]);
});

test("a instrução ao Diretor dá autonomia (selo, chamada secundária, tipografia) e exige declarar todo texto visível", () => {
  const text = copyBriefLines({ slides: 1, keyMessage: "x" }).join("\n");
  assert.match(text, /extras = os textos publicitários VISÍVEIS/);
  assert.match(text, /liberdade criativa total/);
  assert.match(text, /TUDO o que estiver escrito na peça está no copy/);
  assert.match(text, /estampa\/rótulo do próprio produto e o da tela real/);
  // Carrossel: o roteiro é da pauta — sem complementares.
  assert.doesNotMatch(copyBriefLines({ slides: 3 }).join("\n"), /extras =/);
});

test("selo editorial com marcador de edição passa; ranking, preço fora da fonte e instrução interna não", () => {
  const out = sanitizeAdvertisingCopy({ ...base, caption: "", extras: [
    { text: "COLEÇÃO 01", kind: "selo_editorial", purpose: "número da edição da primeira coleção" },
    { text: "Drop 02", kind: "tipografico", purpose: "ritmo" },
    { text: "Nº 1 em vendas", kind: "selo_editorial", purpose: "x" },
    { text: "R$ 39,90", kind: "informacao_comercial", purpose: "preço" },
  ] }, { source: SOURCE });
  assert.deepEqual(out.extras.map((item) => item.text), ["COLEÇÃO 01", "Drop 02"]);
  assert.equal(out.extras[0].source, "diretor");
  assert.ok(out.rejected.some((item) => item.field === "extra" && /ranking/.test(item.reason)));
  assert.ok(out.rejected.some((item) => item.field === "extra" && /39,90/.test(item.reason)));
});

test("informação comercial só como está na fonte; o marcador de edição não vale para ela", () => {
  const ok = sanitizeExtras([{ text: "A partir de R$ 49,90", kind: "informacao_comercial", purpose: "preço" }], { source: SOURCE });
  assert.equal(ok.length, 1);
  const rejected = [];
  assert.equal(sanitizeExtras([{ text: "Coleção 01", kind: "informacao_comercial", purpose: "x" }], { source: SOURCE }, rejected).length, 0);
  assert.match(rejected[0].reason, /não está na pauta/);
});

test("complementar: instrução interna, URL, longo, sem tipo, repetido e acima do limite são barrados", () => {
  const rejected = [];
  const out = sanitizeExtras([
    { text: "Edição de demonstração", kind: "tipografico", purpose: "x" },
    { text: "cmkv.com.br", kind: "chamada_secundaria", purpose: "x" },
    { text: "Uma frase longa demais para um selo de peça", kind: "selo_editorial", purpose: "x" },
    { text: "Novo", kind: "outro", purpose: "x" },
    { text: "Sua marca. Sua primeira coleção.", kind: "tipografico", purpose: "repete o título" },
    { text: "Edição limitada de estúdio", kind: "selo_editorial", purpose: "x" },
    { text: "Feito por você", kind: "chamada_secundaria", purpose: "x" },
    { text: "Streetwear", kind: "tipografico", purpose: "x" },
    { text: "Moda autoral", kind: "tipografico", purpose: "x" },
  ], { source: SOURCE, taken: [base.headline] }, rejected);
  assert.deepEqual(out.map((item) => item.text), ["Edição limitada de estúdio", "Feito por você", "Streetwear"]);
  const reasons = rejected.map((item) => item.reason).join(" | ");
  for (const pattern of [/instrução interna/, /URL/, /longo demais/, /tipo não declarado/, /limite de 3/]) assert.match(reasons, pattern);
});

test("o registro da direção guarda os complementares (memória e auditoria)", () => {
  const record = directionRecord({ concept: { name: "c", language: "l", idea: "i", hook: "h", visualDevice: "v" }, emotion: "e", decision: "codex", score: 1, alternatives: [],
    copy: { headline: "t", support: "a", extras: [{ text: "COLEÇÃO 01", kind: "selo_editorial", source: "cliente" }], rejected: [] } });
  assert.equal(record.copy.extras[0].text, "COLEÇÃO 01");
});

// ------------------------------------------------------------------ pedido ao gerador: consistência antes de gastar

// A direção REAL da prova CMKV-030b (trecho): o selo foi pedido entre aspas sem estar no copy.
const DIRECTION_030B = "Fotografia editorial de moda em estúdio escuro. O título passa levemente atrás da cabeça das modelos, criando profundidade de capa real. Um pequeno selo editorial no estilo número de edição, 'COLEÇÃO 01', fica perto do título. A estampa aparece nítida nas duas camisetas.";

test("texto entre aspas fora do copy sai do pedido ANTES da geração (caso CMKV-030b)", () => {
  const request = fullAdImageRequest({ direction: DIRECTION_030B, copy: base, brandName: "CMKV", products: ["000041 Branco"], canvas: { exact: true } });
  assert.deepEqual(request.undeclared.map((item) => item.quote), ["COLEÇÃO 01"]);
  assert.doesNotMatch(request.prompt, /COLEÇÃO 01/);
  assert.match(request.prompt, /profundidade de capa real/);
  assert.ok(requestTextConsistency(request.prompt, { copy: base, mentions: ["CMKV", "000041 Branco"] }).ok);
});

test("o mesmo selo DECLARADO fica: vai aos requisitos com o papel e a direção continua inteira", () => {
  const copy = { ...base, extras: [{ text: "COLEÇÃO 01", kind: "selo_editorial" }] };
  const request = fullAdImageRequest({ direction: DIRECTION_030B, copy, brandName: "CMKV", products: ["000041 Branco"], canvas: { exact: true } });
  assert.deepEqual(request.undeclared, []);
  assert.match(request.prompt, /'COLEÇÃO 01', fica perto do título/);
  assert.match(request.prompt, /selo editorial "COLEÇÃO 01"/);
  assert.match(request.prompt, /Nenhuma outra palavra/);
  assert.ok(requestTextConsistency(request.prompt, { copy }).ok);
  assert.deepEqual(declaredTexts(copy).map((item) => item.role), ["título", "apoio", "chamada", "selo editorial"]);
});

test("proibição, menção ao produto/marca/tela e citação que não é texto não são removidas", () => {
  const mentions = ["CMKV", "Good Vibes", "Agenda do dia"];
  assert.deepEqual(undeclaredQuotes("Não escreva 'SALE' em lugar nenhum.", { declared: [], mentions }).length, 1, "a função lista; a limpeza mantém proibições");
  const cleaned = cleanImageDirection("Não escreva 'SALE' em lugar nenhum. A estampa 'Good Vibes' aparece no peito. Clima 'streetwear premium' com luz dura. A tela 'Agenda do dia' fica no notebook.", { declared: [base.headline], mentions });
  assert.deepEqual(cleaned.undeclared, []);
  assert.equal(cleaned.removed.length, 0);
});

test("caixa-alta ou número entre aspas conta como texto a desenhar mesmo sem a palavra 'texto'", () => {
  const cleaned = cleanImageDirection("Um letreiro neon ao fundo. Na parede, 'ABERTO 24H'. Luz quente.", { declared: [base.headline] });
  assert.deepEqual(cleaned.undeclared.map((item) => item.quote), ["ABERTO 24H"]);
  assert.match(cleaned.text, /Luz quente/);
});

test("consistência barra pedido com texto não declarado ou declarado ausente dos requisitos", () => {
  const bad = requestTextConsistency("Selo 'COLEÇÃO 01' no alto.\n\nREQUISITOS FIXOS DA PEÇA:\n- título \"Sua marca. Sua primeira coleção.\"", { copy: { headline: base.headline } });
  assert.equal(bad.ok, false);
  assert.match(bad.problems[0], /não declarado.*COLEÇÃO 01/);
  const missing = requestTextConsistency("Cena.\n\nREQUISITOS FIXOS DA PEÇA:\n- nada", { copy: { headline: base.headline } });
  assert.match(missing.problems[0], /ausente dos requisitos/);
});

test("sem declarados (chamador antigo), a limpeza não mexe em aspas", () => {
  assert.deepEqual(cleanImageDirection(DIRECTION_030B).undeclared, []);
});

// ------------------------------------------------------------------ leitura final e enquadramento

test("leitura visual: complementar declarado é texto aprovado; o que sobra continua reprovando", () => {
  const approved = { ...base, extras: [{ text: "COLEÇÃO 01", kind: "selo_editorial" }] };
  const reading = { headline: base.headline, support: base.support, cta: base.cta, other: "COLEÇÃO 01" };
  const ok = transcriptionCheck(approved, reading);
  assert.deepEqual(ok.mismatch, []);
  assert.ok(ok.confirmed.includes('complementar "COLEÇÃO 01"'));
  assert.match(transcriptionCheck(approved, { ...reading, other: "COLEÇÃO 01 NOVIDADE" }).mismatch[0], /"novidade"/);
  // Sem a declaração (o caso da prova), o mesmo selo reprova como antes.
  assert.match(transcriptionCheck(base, reading).mismatch[0], /texto não aprovado desenhado na arte: "COLEÇÃO 01"/);
  // Declarado e não desenhado não é defeito.
  assert.deepEqual(transcriptionCheck(approved, { ...reading, other: "" }).mismatch, []);
});

test("o enquadramento protege também as palavras dos complementares", () => {
  assert.ok(copyWords({ headline: "Sua marca", extras: [{ text: "Edição Especial" }] }).includes("especial"));
});

test("o revisor lê os complementares no contrato; o designer os recebe como opcionais", () => {
  const contract = buildCreativeContract({ idea: { title: "t", keyMessage: "m" }, mode: "physical_product", format: "single_image", screens: [{ headline: "Sua marca", body: "apoio", cta: "chamada", extras: [{ text: "COLEÇÃO 01", kind: "selo_editorial", purpose: "edição", source: "cliente" }], copySource: "diretor" }] });
  assert.match(contractBrief(contract), /complementares declarados \(texto aprovado\): selo editorial \[opcional\] \(edição\) "COLEÇÃO 01"/);
  assert.match(designPackage({ contractText: "x", copy: { headline: "A", extras: [{ text: "Drop 02", kind: "tipografico" }] }, compact: true }), /complementares declarados \(exatamente assim\): elemento tipográfico \[opcional\] "Drop 02"/);
});

// ------------------------------------------------------------------ retomada gravada

async function fakeAudit({ badSha = false } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "retomada-"));
  const original = Buffer.from("imagem-original-do-gerador");
  const art = Buffer.from("arte-final-gravada");
  await writeFile(join(dir, "imagem-api-peca-r1-original-abc.png"), original);
  await writeFile(join(dir, "01-tela1.jpg"), art);
  await writeFile(join(dir, "indice.json"), JSON.stringify([
    { file: "imagem-api-peca-r1-original-abc.png", kind: "original_do_gerador", step: "imagem-api-peca-r1", model: "gpt-image-2.6-sunburst", quality: "high", sizeRequested: "1088x1360", sizeReturned: "1088x1360", requestId: "req_1", sha256: badSha ? "0".repeat(64) : sha(original) },
    { file: "01-tela1.jpg", screen: 1, failures: ["TEXT_MISMATCH"], reviewVerdict: "approve" },
  ]));
  await writeFile(join(dir, "01-diretor.json"), JSON.stringify({ step: "diretor", model: "claude-opus-5-5", usage: { inputTokens: 10 }, response: { copy: { headline: base.headline, caption: "" }, concepts: [] } }));
  await writeFile(join(dir, "revisao-cena-01-tela1.json"), JSON.stringify({ step: "revisao-cena", model: "claude-sonnet-5-5", response: { verdict: "approve" } }));
  await writeFile(join(dir, "contrato.json"), JSON.stringify({ version: 1 }));
  return { dir, original, art };
}

test("retomada: lê a auditoria, confere o sha256 da original e devolve as respostas gravadas sem chamada nova", async () => {
  const { dir, original, art } = await fakeAudit();
  try {
    const run = await loadRecordedRun(dir);
    assert.equal(run.originals.get("imagem-api-peca-r1").sha256, sha(original));
    assert.deepEqual(run.responses.map((item) => item.step).sort(), ["diretor", "revisao-cena"]);
    const provider = recordedProvider(run);
    const asked = await provider.ask({ step: "diretor", prompt: "qualquer", schema: {} });
    assert.equal(asked.output.copy.headline, base.headline);
    assert.equal(asked.meta.inputTokens, 0);
    assert.equal(asked.meta.costUSD, 0);
    // Cada resposta vale uma vez; etapa sem resposta gravada não chama IA nenhuma.
    await assert.rejects(provider.ask({ step: "diretor" }), /RETOMADA: etapa "diretor" sem resposta gravada/);
    await assert.rejects(provider.ask({ step: "revisao-arte-final" }), /nenhuma chamada de IA nova/);
    const made = await recordedImage(run, "imagem-api-peca-r1", dir);
    assert.deepEqual(await readFile(made.asset), original);
    assert.equal(made.cost.usd, 0);
    await assert.rejects(recordedImage(run, "imagem-api-peca-r2", dir), /a retomada não gera imagem/);
    assert.equal(recordedArtMatches(run, art.toString("base64")).ok, true);
    assert.equal(recordedArtMatches(run, Buffer.from("outra arte").toString("base64")).ok, false);
    // Auditoria de produção com só a PRÉVIA gravada: vale a prévia recomposta idêntica (a imagem que a revisão julgou).
    const viaPreview = recordedArtMatches(run, Buffer.from("arte final 1080").toString("base64"), art.toString("base64"));
    assert.equal(viaPreview.ok, true); assert.equal(viaPreview.via, "prévia");
    assert.equal(recordedArtMatches(run, Buffer.from("arte final 1080").toString("base64"), Buffer.from("outra prévia").toString("base64")).ok, false);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("retomada: original adulterada (sha256 diferente) ou auditoria sem original param antes de tudo", async () => {
  const { dir } = await fakeAudit({ badSha: true });
  try { await assert.rejects(loadRecordedRun(dir), /não confere com o sha256 gravado/); } finally { await rm(dir, { recursive: true, force: true }); }
  const empty = await mkdtemp(join(tmpdir(), "retomada-"));
  try {
    await writeFile(join(empty, "indice.json"), "[]");
    await assert.rejects(loadRecordedRun(empty), /sem gerar de novo/);
  } finally { await rm(empty, { recursive: true, force: true }); }
});

test("autorização do cliente: formato, textos como declarados (fonte cliente) e legenda pela mesma conferência", () => {
  assert.throws(() => parseTextAuthorization({ texts: [] }), /nenhum texto/);
  assert.throws(() => parseTextAuthorization({ texts: [{ text: "X", kind: "selo_editorial" }] }), /quem autorizou/);
  const auth = parseTextAuthorization({ texts: [{ text: "COLEÇÃO 01", kind: "selo_editorial", meaning: "a primeira coleção que o cliente poderá criar" }], caption: "Linha um.\r\n\r\nLinha dois #Tag", authorizedBy: "cliente", authorizedAt: "2026-12-08", channel: "chat" });
  assert.equal(auth.caption, "Linha um.\n\nLinha dois #Tag");
  const direction = withAuthorizedTexts({ copy: { headline: base.headline, extras: [{ text: "coleção 01", kind: "tipografico" }] } }, auth);
  assert.equal(direction.copy.extras.length, 1, "a versão do Diretor do mesmo texto não duplica");
  assert.equal(direction.copy.extras[0].source, "cliente");
  assert.match(direction.copy.extras[0].purpose, /autorizado pelo cliente.*primeira coleção/);
  const checked = sanitizeAdvertisingCopy(direction.copy, { source: SOURCE, originalCaption: "outra" });
  assert.deepEqual(checked.extras.map((item) => [item.text, item.source]), [["COLEÇÃO 01", "cliente"]]);
  assert.deepEqual(authorizedCaptionCleared(auth, checked), { applies: true, ok: true });
  assert.equal(authorizedCaptionCleared(auth, { rejected: [{ field: "caption", reason: "promessa" }] }).ok, false);
  assert.equal(authorizedCaptionCleared({ texts: [] }, {}).applies, false);
});

test("a legenda do cliente da CMKV-030b passa nas travas de fato/promessa (sem URL, sem número, sem promessa)", () => {
  const caption = "Toda grande marca começa com uma primeira coleção. 🔥\n\nVocê entra com a criatividade. A CMKV Wears fabrica as camisetas e estampa a sua arte.\n\nTransforme suas ideias em peças de verdade e dê o primeiro passo para lançar sua própria marca.\n\nPersonalização na frente, nas costas ou nos dois lados.\n\nVamos produzir seu primeiro lote? Acesse o link na bio.\n\n#CMKVWears #CrieSuaMarca #ModaAutoral #CamisetasPersonalizadas #MarcaPropria #Streetwear #Empreendedorismo";
  const checked = sanitizeAdvertisingCopy({ ...base, caption, extras: [] }, { source: SOURCE, originalCaption: "outra" });
  assert.equal(checked.rejected.length, 0);
  assert.deepEqual(authorizedCaptionCleared({ caption }, checked), { applies: true, ok: true });
});

// ------------------------------------------------------------------ piloto e backend (fonte)

test("piloto: retomada nunca gera (antes da chave/reserva), confere a arte e a autorização antes de produzir", async () => {
  const src = await readFile(new URL("../scripts/editorial/codex-social-schedule.mjs", import.meta.url), "utf8");
  const gen = src.slice(src.indexOf("async function generateViaApi("));
  const guard = "if (resumeRun && !resumeGenerate) return recordedImage(resumeRun, step, dir);";
  assert.ok(gen.indexOf(guard) > 0);
  assert.ok(gen.indexOf(guard) < gen.indexOf("imageKey"), "a retomada sai antes da chave e da reserva");
  assert.match(src, /const relay = resumeRun \? recordedProvider\(resumeRun[,)]/);
  assert.match(src, /if \(resumeRun && !resumeGenerate && !probeImage\) \{[\s\S]{0,400}route: "openai_images", resumed: true/);
  const art = src.indexOf("const same = recordedArtMatches(resumeRun, gated.image, gated.preview)");
  const review = src.indexOf("sceneReview = await reviewScene(", art);
  assert.ok(art > 0 && review > art, "a arte é conferida antes da revisão (gravada) valer");
  assert.match(src, /AUTORIZACAO: o que o cliente autorizou não passou na conferência/);
  assert.match(src, /captionOverride: textAuthorization\.caption, captionSource: "cliente"/);
  // Consistência do pedido ANTES da geração paga.
  const check = src.indexOf("requestTextConsistency(request.prompt");
  const spend = src.indexOf("await generateViaApi({ dir: out, prompt: request.prompt");
  assert.ok(check > 0 && spend > check);
  assert.match(src, /PREFLIGHT: pedido ao gerador inconsistente com o texto aprovado/);
});

test("retomada com geração: auditoria parada antes do gasto (sem índice/original) carrega só com requireImage=false", async () => {
  const dir = await mkdtemp(join(tmpdir(), "retomada-gera-"));
  try {
    await writeFile(join(dir, "01-diretor.json"), JSON.stringify({ step: "diretor", model: "claude-opus-5-5", usage: { inputTokens: 10 }, response: { copy: { headline: base.headline, caption: "" }, concepts: [] } }));
    await writeFile(join(dir, "contrato.json"), JSON.stringify({ version: 1 }));
    // A retomada antiga (reproduzir sem gerar) continua exigindo índice e original.
    await assert.rejects(loadRecordedRun(dir));
    const run = await loadRecordedRun(dir, { requireImage: false });
    assert.equal(run.originals.size, 0);
    assert.deepEqual(run.responses.map((item) => item.step), ["diretor"]);
    let liveCalls = 0;
    const live = { calls: 0, remaining: 5, async ask({ step }) { liveCalls += 1; return { output: { verdict: "approve", step }, meta: { id: "live", step, model: "claude-sonnet-5-5" } }; } };
    const provider = recordedProvider(run, { live, recordedOnly: /^diretor/ });
    const asked = await provider.ask({ step: "diretor" });
    assert.equal(asked.output.copy.headline, base.headline);
    assert.equal(asked.meta.costUSD, 0);
    // O Diretor NUNCA vai ao vivo (nem uma 2ª vez, nem as variantes); as revisões vão.
    await assert.rejects(provider.ask({ step: "diretor" }), /só com a resposta gravada.*o Diretor não é chamado de novo/);
    await assert.rejects(provider.ask({ step: "diretor-replanejamento" }), /o Diretor não é chamado de novo/);
    await assert.rejects(provider.ask({ step: "diretor-arte-peca-r1" }), /o Diretor não é chamado de novo/);
    assert.equal(liveCalls, 0);
    const review = await provider.ask({ step: "revisao-cena" });
    assert.equal(review.meta.live, true);
    assert.equal(liveCalls, 1);
  } finally { await rm(dir, { recursive: true, force: true }); }
  const none = await mkdtemp(join(tmpdir(), "retomada-gera-"));
  try { await assert.rejects(loadRecordedRun(none, { requireImage: false }), /não tem resposta de IA gravada/); } finally { await rm(none, { recursive: true, force: true }); }
});

test("piloto: retomada com geração reaproveita o Diretor gravado, gera pela rota oficial e não combina com recomposição", async () => {
  const src = await readFile(new URL("../scripts/editorial/codex-social-schedule.mjs", import.meta.url), "utf8");
  assert.match(src, /const resumeGenerate = Boolean\(process\.env\.VORIX_RESUME_AUDIT\) && process\.env\.VORIX_RESUME_GENERATE === "1"/);
  assert.match(src, /VORIX_RESUME_GENERATE e VORIX_RESUME_RECOMPOSE não se combinam/);
  assert.match(src, /loadRecordedRun\(process\.env\.VORIX_RESUME_AUDIT, \{ requireImage: !resumeGenerate \}\)/);
  // O Diretor nunca vai ao vivo; o replanejamento da tela só ao vivo no modo "live" (gravado no modo "recorded").
  assert.match(src, /recordedOnly: screenReplanMode === "recorded" \? \/\^\(diretor\|replanejamento-tela\)\/ : \/\^diretor\//);
  assert.match(src, /const screenReplanMode = resumeGenerate && \["live", "recorded"\]\.includes\(process\.env\.VORIX_SCREEN_REPLAN\)/);
  // A reserva do livro de gasto continua valendo na retomada com geração (nenhum atalho antes do gasto).
  const gen = src.slice(src.indexOf("async function generateViaApi("));
  assert.ok(gen.indexOf("spendBook()") > gen.indexOf("if (resumeRun && !resumeGenerate) return recordedImage"));
});

test("backend: legenda do cliente vai como ele escreveu (sem a chamada da pauta anexada)", async () => {
  const src = await readFile(new URL("../scripts/editorial/codex-social-backend.mjs", import.meta.url), "utf8");
  assert.match(src, /const clientCaption = request\.captionSource === "cliente"/);
  assert.match(src, /const campaignCta = !clientCaption && /);
});

// Evidência REAL (quando a pasta da prova existe no repositório de trabalho): a auditoria da CMKV-030b é retomável.
const REAL = new URL("../artifacts/prova-030b/evidencias/saida/CMKV-FABRICA-2026-030/auditoria/20261208164151-47cmfh-ygs1/", import.meta.url);
test("auditoria real da CMKV-030b: original conferida, Diretor e revisão gravados, arte reprovada só por TEXT_MISMATCH", { skip: !existsSync(REAL) }, async () => {
  const run = await loadRecordedRun(REAL.pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  assert.equal(run.originals.get("imagem-api-peca-r1").sha256.slice(0, 12), "81af025dbbc8");
  assert.deepEqual(run.responses.map((item) => item.step).sort(), ["diretor", "revisao-cena"]);
  assert.deepEqual(run.compositions.map((item) => item.failures), [["TEXT_MISMATCH"]]);
  const director = run.responses.find((item) => item.step === "diretor").response;
  // A direção gravada pedia o selo fora do copy: com a correção, sem declaração, o pedido seria limpo antes de gastar.
  const copy = director.copy;
  const request = fullAdImageRequest({ direction: director.full_ad.image_prompt, copy: { headline: copy.headline, support: copy.support, cta: copy.cta }, brandName: "CMKV", canvas: { exact: true } });
  assert.ok(request.undeclared.some((item) => /COLE[ÇC][ÃA]O 01/i.test(item.quote)));
});

// TEXTO ORIGINAL DA ESTAMPA (ensaio da retomada 030b): o balão 'HAY' descrito na estampa reproduzida da referência não é
// texto novo — a frase fica no pedido (senão a fidelidade do produto perde a descrição). Sem foto anexa, continua saindo.
test("texto original da estampa reproduzida da referência fica; texto novo disfarçado sai", () => {
  const hay = "Uma veste a camiseta marrom e a outra a camiseta branca, as duas com a MESMA estampa das fotos de referência (a fileira de quatro pandinhas em traço preto, com o balão 'HAY'), centralizada no peito, com proporção e cor fiéis.";
  const print = [];
  assert.deepEqual(undeclaredQuotes(hay, { declared: ["Sua marca"], reproduces: true, print }), []);
  assert.equal(print[0].quote, "HAY");
  // Sem produto anexo (nada para reproduzir): o mesmo trecho é pedido de texto fora do copy.
  assert.equal(undeclaredQuotes(hay, { declared: ["Sua marca"] })[0].quote, "HAY");
  // Selo novo na cena (não é a estampa reproduzida) continua saindo mesmo com produto anexo.
  const seal = "No canto, um selo carimbado escrito 'EDIÇÃO LIMITADA' em vermelho.";
  assert.equal(undeclaredQuotes(seal, { declared: ["Sua marca"], reproduces: true })[0].quote, "EDIÇÃO LIMITADA");
  const request = fullAdImageRequest({ direction: `${hay} ${seal}`, copy: { headline: "Sua marca", support: "Feita por você", cta: "Fale com a gente" }, brandName: "CMKV", products: ["Camiseta Pandinhas"], canvas: { exact: true } });
  assert.ok(request.prompt.includes("balão 'HAY'"));
  assert.ok(!request.prompt.includes("EDIÇÃO LIMITADA"));
  assert.deepEqual(request.printTexts.map((item) => item.quote), ["HAY"]);
  assert.equal(requestTextConsistency(request.prompt, { copy: { headline: "Sua marca", support: "Feita por você", cta: "Fale com a gente" }, mentions: ["CMKV"], reproduces: true }).ok, true);
});
