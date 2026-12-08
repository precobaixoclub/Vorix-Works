// API DIRETA DE IMAGENS DA OPENAI (08/12/2026): rota de imagem independente do provedor do raciocínio, chamada à rota
// oficial com fetch SIMULADO (nenhuma chamada paga), custo pelo usage, erros sem a chave, capacidades aplicadas ao
// provedor antes da estratégia, régua do cliente e a ligação no piloto/backend/painel.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_IMAGE_MODEL, directErrorKind, directImageSize, directPhotoPrompt, generateDirectImage, IMAGE_MODELS, imageCostFromUsage, imageReserveUsd, resolveImageRoute, RETRYABLE_KINDS, scrubKey } from "../scripts/editorial/openai-images.mjs";
import { applyImageRoute, describeProvider, directorSchemaFor, missingCapabilities } from "../scripts/editorial/ai-providers.mjs";
import { availableStrategies, assetCapacityLines } from "../scripts/editorial/creative-strategies.mjs";
import { fullAdDirectorSchema, fullAdSchema, fullAdDirectorPrompt } from "../scripts/editorial/design-studio.mjs";
import { loadCalibration, pickCalibrationAnchors } from "../scripts/editorial/brand-memory-files.mjs";
import { sceneReviewV2 } from "../scripts/editorial/creative-pipeline.mjs";
import { interruptionKind } from "../scripts/editorial/run-ledger.mjs";
import { createSpendBook } from "../scripts/editorial/openai-api-mode.mjs";

const src = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const FAKE_KEY = `sk-proj-${"a1B2c3D4e5".repeat(4)}`;
const PNG_B64 = Buffer.from("imagem-falsa").toString("base64");
const policy = (extra = {}) => ({ available: true, keyStatus: "active", contingency: false, imagesEnabled: false, imageModel: DEFAULT_IMAGE_MODEL, imageQuality: "high", budgetOk: true, ...extra });

// ---------------------------------------------------------------- custo pelo usage (a geração de validação real)
test("custo pelo usage: a geração de validação de 08/12 (23 de texto + 664 de imagem) = US$ 0,020035", () => {
  const cost = imageCostFromUsage({ input_tokens: 23, output_tokens: 664, input_tokens_details: { text_tokens: 23, image_tokens: 0 }, output_tokens_details: { image_tokens: 664 } });
  assert.equal(cost.usd, 0.020035);
  assert.match(cost.basis, /texto 5, imagem entrada 8, imagem saída 30/);
  // Edição com imagem de entrada: imagem a 8 US$/1M; texto de saída cobrado como imagem (pior caso).
  const edit = imageCostFromUsage({ input_tokens: 1100, output_tokens: 1800, input_tokens_details: { text_tokens: 100, image_tokens: 1000 }, output_tokens_details: { image_tokens: 1700, text_tokens: 100 } });
  assert.equal(edit.usd, Math.round((100 * 5 + 1000 * 8 + 1800 * 30) / 1e6 * 1e6) / 1e6);
  // Sem consumo informado: não medido (undefined), nunca zero.
  assert.equal(imageCostFromUsage(undefined), undefined);
  assert.equal(imageCostFromUsage({}), undefined);
});

test("reserva do pior caso cresce com a qualidade e com as referências", () => {
  assert.ok(imageReserveUsd({ quality: "low" }) < imageReserveUsd({ quality: "high" }));
  assert.ok(imageReserveUsd({ quality: "high", references: 3 }) > imageReserveUsd({ quality: "high" }));
  assert.ok(imageReserveUsd({ quality: "low" }) >= 0.020035, "a reserva cobre o custo medido da validação");
});

// ---------------------------------------------------------------- rota de imagem (sem rede)
test("rota: assinatura do Codex preserva a ferramenta nativa (sem API paga)", () => {
  assert.equal(resolveImageRoute({ env: {}, apiMode: false, relay: false }).route, "codex_native");
  assert.equal(resolveImageRoute({ env: {}, apiMode: false, relay: false, policy: policy({ imagesEnabled: true }) }).route, "codex_native");
  assert.equal(resolveImageRoute({ env: { VORIX_IMAGE_ROUTE: "off" } }).route, null);
});

test("rota: Claude ou Codex por chave só usam a API direta quando autorizada", () => {
  // Painel desligado (padrão): nenhuma geração paga automática.
  for (const ctx of [{ relay: true }, { apiMode: true, purpose: "contingencia" }]) {
    const route = resolveImageRoute({ env: {}, ...ctx, policy: policy() });
    assert.equal(route.route, null, JSON.stringify(ctx));
    assert.match(route.reason, /desligad/);
  }
  assert.equal(resolveImageRoute({ env: {}, relay: true, policy: policy({ imagesEnabled: true }) }).route, "openai_images");
  assert.equal(resolveImageRoute({ env: {}, relay: true, policy: policy({ imagesEnabled: true }) }).purpose, "imagens");
  // A prova autorizada (uma pauta, somente aprovação) e a contingência ligada levam a imagem pela mesma autorização.
  assert.equal(resolveImageRoute({ env: {}, apiMode: true, purpose: "prova", policy: policy() }).route, "openai_images");
  assert.equal(resolveImageRoute({ env: {}, apiMode: true, purpose: "contingencia", policy: policy({ contingency: true }) }).route, "openai_images");
  // Chave inativa, política ilegível ou orçamento sem folga: nada.
  assert.equal(resolveImageRoute({ env: {}, relay: true, policy: policy({ imagesEnabled: true, keyStatus: "invalid" }) }).route, null);
  assert.equal(resolveImageRoute({ env: {}, relay: true, policy: undefined }).route, null);
  assert.equal(resolveImageRoute({ env: {}, relay: true, policy: policy({ imagesEnabled: true, budgetOk: false }) }).route, null);
  // Assinatura com a API pedida explicitamente: só se autorizada.
  assert.equal(resolveImageRoute({ env: { VORIX_IMAGE_ROUTE: "openai" }, policy: policy() }).route, null);
});

test("rota: modelo e qualidade do painel, sem troca silenciosa", () => {
  const route = resolveImageRoute({ env: {}, relay: true, policy: policy({ imagesEnabled: true, imageModel: "gpt-image-2.6-flare", imageQuality: "medium" }) });
  assert.equal(route.model, "gpt-image-2.6-flare");
  assert.equal(route.quality, "medium");
  const unknown = resolveImageRoute({ env: {}, relay: true, policy: policy({ imagesEnabled: true, imageModel: "gpt-image-9" }) });
  assert.equal(unknown.route, null);
  assert.match(unknown.reason, /nada é trocado em silêncio/);
  assert.ok(IMAGE_MODELS.includes(DEFAULT_IMAGE_MODEL));
});

// ---------------------------------------------------------------- capacidades antes da estratégia
test("capacidades: a rota de imagem é aplicada ao provedor ANTES da escolha de estratégia", () => {
  const env = { VORIX_STRATEGY_FULL_AD: "on", VORIX_STRATEGY_DESIGNER: "on", VORIX_STRATEGY_HYBRID: "on" };
  const claude = describeProvider({ VORIX_AI_PROVIDER: "claude" });
  assert.equal(availableStrategies({ env, capabilities: claude.capabilities }).offered.includes("peca_completa_ia"), false);
  const described = applyImageRoute(claude, { route: "openai_images", model: DEFAULT_IMAGE_MODEL, quality: "high" });
  assert.match(described.label, /API direta/);
  assert.equal(claude.capabilities.imageGeneration, true);
  assert.equal(claude.limitations.some((item) => item.capability === "imageGeneration"), false);
  const offered = availableStrategies({ env, capabilities: claude.capabilities }).offered;
  assert.ok(offered.includes("peca_completa_ia") && offered.includes("producao_hibrida"), offered.join(","));
  // Codex por chave sem autorização: sem geração — o Diretor nem recebe "photo".
  const codexKey = describeProvider({});
  applyImageRoute(codexKey, { route: null, reason: "imagens pela API direta desligadas no painel" });
  assert.equal(codexKey.capabilities.imageGeneration, false);
  assert.deepEqual(missingCapabilities(codexKey, ["imageGeneration"]).map((item) => item.reason), ["imagens pela API direta desligadas no painel"]);
  const schema = { type: "object", properties: { layout: { type: "object", properties: { kind: { enum: ["photo", "solid"] }, photo: { type: "object" } } } } };
  assert.deepEqual(directorSchemaFor(schema, codexKey.capabilities).properties.layout.properties.kind.enum, ["solid"]);
  // Assinatura: nativa, como antes.
  const sub = describeProvider({});
  applyImageRoute(sub, { route: "codex_native" });
  assert.equal(sub.capabilities.fullAdImage, true);
});

// ---------------------------------------------------------------- chamada à rota oficial (fetch simulado)
function fakeFetch(responses) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    const next = responses.shift();
    return { ok: next.status < 400, status: next.status, headers: { get: (name) => name === "x-request-id" ? "req_teste" : null }, text: async () => typeof next.body === "string" ? next.body : JSON.stringify(next.body) };
  };
  return { fn, calls };
}

test("geração sem referência: /images/generations em JSON, imagem e custo pelo usage", async () => {
  const { fn, calls } = fakeFetch([{ status: 200, body: { data: [{ b64_json: PNG_B64 }], usage: { input_tokens: 23, output_tokens: 664, input_tokens_details: { text_tokens: 23 }, output_tokens_details: { image_tokens: 664 } } } }]);
  const made = await generateDirectImage({ apiKey: FAKE_KEY, prompt: "uma maçã", size: "1024x1536", quality: "low", fetchImpl: fn });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/v1\/images\/generations$/);
  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual({ model: body.model, size: body.size, quality: body.quality, n: body.n }, { model: DEFAULT_IMAGE_MODEL, size: "1024x1536", quality: "low", n: 1 });
  assert.equal(calls[0].init.headers.Authorization, `Bearer ${FAKE_KEY}`);
  assert.equal(made.bytes.toString(), "imagem-falsa");
  assert.equal(made.cost.usd, 0.020035);
  assert.equal(made.requestId, "req_teste");
  assert.equal(made.endpoint, "/images/generations");
});

test("edição com referências: /images/edits em multipart com image[] por arquivo", async () => {
  const dir = await mkdtemp(join(tmpdir(), "img-"));
  await writeFile(join(dir, "produto.jpg"), Buffer.from("jpg"));
  await writeFile(join(dir, "anterior.png"), Buffer.from("png"));
  const { fn, calls } = fakeFetch([{ status: 200, body: { data: [{ b64_json: PNG_B64 }], usage: { input_tokens: 900, output_tokens: 1000, input_tokens_details: { text_tokens: 100, image_tokens: 800 }, output_tokens_details: { image_tokens: 1000 } } } }]);
  const made = await generateDirectImage({ apiKey: FAKE_KEY, prompt: "anúncio", references: [join(dir, "produto.jpg"), join(dir, "anterior.png")], fetchImpl: fn, readFileImpl: (await import("node:fs/promises")).readFile });
  assert.match(calls[0].url, /\/v1\/images\/edits$/);
  const form = calls[0].init.body;
  assert.ok(form instanceof FormData);
  assert.equal(form.getAll("image[]").length, 2);
  assert.equal(form.get("quality"), "high");
  assert.equal(calls[0].init.headers["Content-Type"], undefined, "o multipart define o próprio cabeçalho");
  assert.equal(made.endpoint, "/images/edits");
});

test("erros: tipo pela resposta, chave fora da mensagem, nada repetido", async () => {
  const leaking = `{"error":{"message":"Incorrect API key provided: ${FAKE_KEY} for org-abcdef123456","type":"invalid_request_error"}}`;
  const { fn, calls } = fakeFetch([{ status: 401, body: leaking }]);
  await assert.rejects(generateDirectImage({ apiKey: FAKE_KEY, prompt: "x", fetchImpl: fn }), (error) => {
    assert.equal(error.kind, "autenticacao");
    assert.equal(error.status, 401);
    assert.ok(!error.message.includes(FAKE_KEY), error.message);
    assert.ok(!/org-abcdef123456/.test(error.message));
    return true;
  });
  assert.equal(calls.length, 1, "uma chamada só");
  assert.equal(directErrorKind(403, "organization must be verified"), "verificacao");
  assert.equal(directErrorKind(403, "forbidden"), "permissao");
  assert.equal(directErrorKind(429, "You exceeded your current quota, check billing"), "saldo");
  assert.equal(directErrorKind(429, "rate limit"), "limite");
  assert.equal(directErrorKind(400, "rejected by the safety system"), "moderacao");
  assert.equal(directErrorKind(400, "invalid size"), "pedido");
  assert.equal(directErrorKind(503, ""), "temporario");
  assert.deepEqual(RETRYABLE_KINDS, ["temporario", "limite"]);
  assert.equal(scrubKey(`a ${FAKE_KEY} b`, FAKE_KEY), "a [chave] b");
  assert.equal(scrubKey("sk-outra123456789 proj-XYZ123456"), "sk-[omitida] proj-[omitido]");
});

test("pedido inválido não chega à rede: modelo desconhecido, tamanho fora dos validados, chave ausente", async () => {
  const { fn, calls } = fakeFetch([]);
  await assert.rejects(generateDirectImage({ apiKey: FAKE_KEY, prompt: "x", model: "gpt-image-9", fetchImpl: fn }), /fora da lista conhecida/);
  await assert.rejects(generateDirectImage({ apiKey: FAKE_KEY, prompt: "x", size: "999x999", fetchImpl: fn }), /tamanho fora/);
  await assert.rejects(generateDirectImage({ apiKey: "", prompt: "x", fetchImpl: fn }), /chave ausente/);
  await assert.rejects(generateDirectImage({ apiKey: FAKE_KEY, prompt: " ", fetchImpl: fn }), /pedido vazio/);
  assert.equal(calls.length, 0);
});

test("livro de gasto: reserva com o provedor da imagem e acerto pelo custo calculado", async () => {
  const requests = [];
  const book = createSpendBook({ call: async (request) => { requests.push(request); return request.action === "ai_spend_reserve" ? { ok: true, id: "r1", used: {} } : { ok: true }; }, runId: "run", workspaceId: "ws", purpose: "imagens" });
  const entry = await book.reserve("imagem-api", DEFAULT_IMAGE_MODEL, 0.45, { provider: "openai_images", imageQuality: "high", imageSize: "1024x1536" });
  assert.deepEqual({ provider: requests[0].provider, imageQuality: requests[0].imageQuality, imageSize: requests[0].imageSize, purpose: requests[0].purpose }, { provider: "openai_images", imageQuality: "high", imageSize: "1024x1536", purpose: "imagens" });
  await book.settle(entry, { images: 1, ms: 1000, computed: { usd: 0.020035, basis: "usage × tabela" } });
  assert.equal(requests[1].costUsd, 0.020035);
  // Sem medida: fica o pior caso reservado (não medido ≠ zero).
  const open = await book.reserve("imagem-api", DEFAULT_IMAGE_MODEL, 0.45, { provider: "openai_images" });
  await book.settle(open, { images: 0, error: "rede" });
  assert.equal(requests[3].costUsd, 0.45);
});

// ---------------------------------------------------------------- pedidos
test("pedido da foto pela rota direta: sem texto/logo, composição do Diretor quando existe", () => {
  const prompt = directPhotoPrompt({ instruction: "pessoa vestindo a camiseta", scene: ["fundo: foto em sangria"], redo: ["MOTIVO: foto escura"] });
  assert.match(prompt, /SÓ a imagem: sem nenhum texto/);
  assert.match(prompt, /COMPOSIÇÃO JÁ DECIDIDA PELO DIRETOR/);
  assert.match(prompt, /foto escura/);
  // 10/12/2026: na proporção de onde a foto entra — o quadro 4:5 inteiro nasce em 1088×1360 (só redução, nada cortado).
  assert.equal(directImageSize(undefined), "1088x1360");
  const wide = directImageSize({ background: { kind: "solid" }, elements: [{ role: "photo", rect: { w: 0.9, h: 0.4 } }] }).split("x").map(Number);
  assert.ok(wide[0] > wide[1] && wide[0] % 16 === 0 && wide[1] % 16 === 0 && Math.abs(wide[0] / wide[1] / 2.25 - 1) < 0.02, `paisagem na proporção da camada: ${wide.join("x")}`);
  assert.equal(directImageSize(undefined, { model: "modelo-sem-tamanho-livre" }), "1024x1536", "sem tamanho livre: o padrão de mesma orientação");
});

test("peça completa pela API (correção/refação): o raciocínio escreve a DIREÇÃO publicitária; mesmo contrato, com image_prompt e references", () => {
  assert.deepEqual(fullAdDirectorSchema.required, [...fullAdSchema.required.map((key) => key === "image" ? "image_prompt" : key), "references"]);
  assert.equal(fullAdDirectorSchema.properties.image, undefined);
  const prompt = fullAdDirectorPrompt({ pkgText: "PACOTE", brandName: "Marca", inventory: { captures: [], products: [{ file: "p1.jpg", key: "P1" }], references: [] } });
  assert.match(prompt, /DIREÇÃO PUBLICITÁRIA/);
  assert.match(prompt, /p1\.jpg/);
  assert.match(prompt, /NADA de coordenadas, caixas, percentuais, pixels/);
  assert.match(prompt, /REFERÊNCIA DE FIDELIDADE/);
  assert.doesNotMatch(prompt, /hex da marca|posição da tipografia/, "nada de diagramação herdada do compositor");
});

// ---------------------------------------------------------------- revisão: foto essencial e régua
test("revisão: foto essencial ausente reprova, mesmo com notas altas (inconsistência da YJ6G)", () => {
  const high = Object.fromEntries(["pauta", "obrigatorios", "produto", "ativo_real", "conceito", "comunicacao", "headline", "persuasao", "composicao", "marca", "naturalidade"].map((key) => [key, 8]));
  const raw = { verdict: "approve", criteria: high, elements: [], objective: [], summary: "boa" };
  assert.equal(sceneReviewV2(raw, { skip: ["fotografia"] }).verdict, "approve", "sem foto pedida, o critério fica fora");
  const missing = sceneReviewV2(raw, { skip: ["fotografia"], missingPhoto: "o conceito pede fotografia" });
  assert.equal(missing.verdict, "reject");
  assert.equal(missing.scores.fotografia, 1);
  assert.ok(missing.diagnosis.some((item) => item.severity === "grave" && item.stage === "fotografia" && /essencial/.test(item.element)));
  assert.equal(raw.criteria.fotografia, undefined, "a resposta original não é alterada");
});

test("régua do cliente: marca + avaliações gerais + reprovadas, até 3 âncoras (escala, não modelo)", async () => {
  const root = await mkdtemp(join(tmpdir(), "cal-"));
  const job = await mkdtemp(join(tmpdir(), "job-"));
  await mkdir(join(root, "workspace-cmkv01"));
  await mkdir(join(root, "_geral"));
  await writeFile(join(root, "workspace-cmkv01", "yj6g.jpg"), "x");
  await writeFile(join(root, "workspace-cmkv01", "index.json"), JSON.stringify([{ file: "yj6g.jpg", verdict: "reprovada", note: "montagem genérica" }, { file: "sem-nota.jpg" }]));
  for (const name of ["d.png", "a.png", "c.png"]) await writeFile(join(root, "_geral", name), "x");
  await writeFile(join(root, "_geral", "index.json"), JSON.stringify([{ file: "d.png", grade: 8.5, brand: "VWX" }, { file: "a.png", grade: 8.2 }, { file: "c.png", grade: 6.5 }, { file: "../fora.png", grade: 9 }]));
  const all = await loadCalibration("workspace-cmkv01", job, root);
  assert.equal(all.length, 4);
  assert.deepEqual(all.map((item) => item.scope), ["marca", "geral", "geral", "geral"]);
  assert.equal(all[0].verdict, "reprovada");
  assert.equal(all[0].grade, undefined);
  const anchors = pickCalibrationAnchors(all, 3);
  assert.deepEqual(anchors.map((item) => item.verdict ?? item.grade), ["reprovada", 8.5, 6.5]);
  assert.ok((await readdir(job)).includes("regua-geral-1.png"));
  // Avaliação geral feita sobre peça da própria marca conta como "desta marca".
  await writeFile(join(root, "_geral", "index.json"), JSON.stringify([{ file: "d.png", grade: 8.5, workspaceId: "workspace-cmkv01" }]));
  assert.equal((await loadCalibration("workspace-cmkv01", job, root)).at(-1).scope, "marca");
});

test("Diretor: a regra do detalhe fino vai uma vez, não por foto de produto", () => {
  const lines = assetCapacityLines({ products: [{ key: "P1", width: 1281, height: 1600 }, { key: "P2", width: 1281, height: 1600 }, { key: "P3", width: 1281, height: 1600 }] });
  assert.equal(lines.join("\n").match(/costura, textura do tecido/g).length, 1);
  assert.equal(lines.filter((line) => /^- P\d/.test(line)).length, 3);
});

test("ativo essencial: tipo próprio no registro (retomável, sem e-mail de falha genérica)", () => {
  assert.equal(interruptionKind("ATIVO_ESSENCIAL: fotografia do conceito não produzida"), "ativo_essencial");
});

// ---------------------------------------------------------------- ligação no piloto, backend e painel
test("piloto: rota resolvida antes da pauta, sem Codex como intermediário, peça para sem a foto essencial", () => {
  const pilot = src("scripts/editorial/codex-social-schedule.mjs");
  const route = pilot.indexOf("imageRoute = resolveImageRoute(");
  assert.ok(route > 0 && route < pilot.indexOf("for (const pair of [targets.slice(0,2), targets.slice(2)])"), "rota decidida antes das marcas");
  assert.match(pilot, /applyImageRoute\(provider, imageRoute\)/);
  // A chave nunca é impressa: só modelo/qualidade/rota no registro.
  assert.doesNotMatch(pilot, /console\.(log|error)\([^)]*imageKey/);
  assert.match(pilot, /imageKey = undefined;/);
  // Foto pela API direta (sem generate do Codex) e peça completa pelo diretor de arte + /v1/images.
  assert.match(pilot, /if \(direct\) \{\n\s+const askSize = directImageSize\(layoutSpec, \{ model: imageRoute\.model \}\);\n\s+const made = await generateViaApi\(/);
  assert.match(pilot, /fullAdDirectorPrompt\(/);
  // Nativa só na assinatura.
  assert.match(pilot, /if \(imageRoute\.route !== "codex_native"\) throw new Error\(`GERACAO_INDISPONIVEL/);
  // Ativo essencial: híbrida para antes do designer; não cai no compositor; não manda o e-mail genérico.
  assert.match(pilot, /throw new Error\(`ATIVO_ESSENCIAL: fotografia do conceito não produzida/);
  assert.match(pilot, /if \(\/\^ATIVO_ESSENCIAL:\/\.test\(String\(error\?\.message \?\? ""\)\)\) throw error;/);
  assert.match(pilot, /PAUTA_INVIAVEL\|ATIVO_ESSENCIAL\):/);
  assert.doesNotMatch(pilot, /foto da cena indisponível — o designer compõe só com os ativos reais/);
  // Reserva do Codex só por chave; a assinatura não reserva gasto.
  assert.match(pilot, /const book = API_MODE \? spendBook\(\) : undefined;/);
});

test("backend e painel: imagens pela API desligadas por padrão; chave só com a opção ligada", () => {
  const migration = src("db/migrations/0218_editorial_ai_images.sql");
  assert.match(migration, /api_images_enabled boolean not null default false/);
  const backend = src("scripts/editorial/codex-social-backend.mjs");
  assert.match(backend, /request\.purpose === "imagens"\) requireCondition\(row\.api_images_enabled === true/);
  assert.match(backend, /imagesEnabled: row\.api_images_enabled === true/);
  const page = src("web/app/admin/motor-criativo/page.tsx");
  assert.match(page, /Imagens pela API direta/);
});
