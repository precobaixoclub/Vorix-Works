// CONSOLIDAÇÃO 09/12/2026 (relatório da PBC-036c) — só as correções apontadas, sem mudar o fluxo que produziu a CMKV-030b e a
// PBC-036c: (1) limpeza do pedido ao GPT Image sem partir frases dentro de aspas; (2) um só contrato de cores para Diretor,
// gerador e revisor; (3) blocos do compositor fora quando a peça completa é a estratégia exclusiva; (4) contabilidade única das
// imagens; (5) imagens na própria mensagem do Claude (sem uma leitura por turno).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanImageDirection, fullAdImageRequest, requestTextConsistency, splitSentences } from "../scripts/editorial/design-studio.mjs";
import { buildCreativeContract, colorContractLines, colorRequirementLine } from "../scripts/editorial/creative-contract.mjs";
import { strategyBriefLines } from "../scripts/editorial/creative-strategies.mjs";
import { referenceLines } from "../scripts/editorial/creative-references.mjs";
import { imageAccounting } from "../scripts/editorial/image-accounting.mjs";
import { claudeArgs, claudeOutput, claudePrompt, inlineMessage, inlineRetryable, INLINE_LIMITS } from "../scripts/editorial/claude-ask.mjs";
import { createServerClaude } from "../scripts/editorial/ai-relay.mjs";
import { palettePlan, palettePlanLines, palettePlanRoles } from "../dist/application/creative-engine/creative-spec.js";
import { colorGuidance, resolveIdeaBrief } from "../dist/domain/editorial/idea-brief.js";
import { imageUsage } from "../dist/application/creative-engine/creative-metrics.js";

// Direção real do Diretor na produção PBC-036c (09/12/2026), sem alteração.
const DIRECTION_036C = "Campanha premium de tecnologia/e-commerce, cena editorial noturna e cinematográfica. Ideia: o Preço Baixo Club é o ponto de onde a escolha começa, e a compra acontece na loja. Cena: um corredor amplo, moderno e minimalista, em perspectiva central profunda, com paredes e teto em preto azulado profundo (#080E23) e piso de pedra polida carvão esverdeado (#0C100C) com reflexos suaves. No primeiro plano nasce no chão uma trilha de luz neon verde intensa (#00E86F) que avança e, no meio do corredor, se divide com elegância em quatro trilhas. Cada trilha termina num portal iluminado ao fundo, com moldura fina em amarelo-dourado (#FFC928) e luz branca suave saindo pela abertura, como a entrada de uma loja. Sobre cada portal, uma placa discreta e elegante em letras brancas com o nome da loja, da esquerda para a direita: \"Mercado Livre\", \"Shopee\", \"AliExpress\", \"KaBuM!\" (só texto, sem logotipos). Na bifurcação, uma pessoa jovem vista de costas, roupa casual escura e mãos nos bolsos, parada olhando os quatro caminhos com calma: é ela quem decide. Nada de celular, tela ou aparelho na cena. Névoa leve em verde escuro (#063B2C) no ar, luz volumétrica vinda das portas, contraluz recortando a silhueta, profundidade de campo de cinema, lente 35mm, acabamento de fotografia publicitária hiper-realista. Tipografia: no céu escuro acima do corredor, o título em escala de cartaz, sem serifa e extremamente pesado (estilo Inter Black), branco puro, em duas linhas: \"Você escolhe aqui. Compra direto na loja.\", com a palavra \"direto\" em verde-limão (#A8E82B), como se fosse iluminado pela própria luz da cena. O olhar desce do título pela trilha até as portas. Logo abaixo do título, em branco menor e leve: \"O Preço Baixo Club não é uma loja: reúne ofertas para você comparar antes de decidir.\" Na base, à direita, uma pílula neon verde (#00E86F) com o texto escuro \"Confira no link da bio\". Canto inferior esquerdo escuro e calmo, sem elementos. Paleta só nessas cores, fundo escuro dominante, sem outras cores protagonistas, sem moedas, ícones 3D ou objetos soltos.";
const COPY_036C = { headline: "Você escolhe aqui. Compra direto na loja.", support: "O Preço Baixo Club não é uma loja: reúne ofertas para você comparar antes de decidir.", cta: "Confira no link da bio",
  extras: [{ text: "Mercado Livre · Shopee · AliExpress · KaBuM!", kind: "rotulos", items: ["Mercado Livre", "Shopee", "AliExpress", "KaBuM!"], essential: true }] };
const PBC_COLORS = [["Preto azulado (fundo)", "#080E23"], ["Carvão esverdeado", "#0C100C"], ["Verde escuro auxiliar", "#063B2C"], ["Verde neon (marca)", "#00E86F"], ["Amarelo-dourado", "#FFC928"], ["Branco", "#FFFFFF"], ["Verde-limão (destaque)", "#A8E82B", "ACCENT"]]
  .map(([name, hex, role]) => ({ name, hex, ...(role ? { role } : {}) }));

test("frases: ponto DENTRO de aspas não parte a frase; aspas desbalanceadas = divisão simples de antes", () => {
  assert.deepEqual(splitSentences('Título: "Você escolhe aqui. Compra direto na loja.", com a palavra "direto" em verde. Outra frase.'),
    ['Título: "Você escolhe aqui. Compra direto na loja.", com a palavra "direto" em verde.', "Outra frase."]);
  assert.deepEqual(splitSentences("Título “Um. Dois.” em branco. Fim."), ["Título “Um. Dois.” em branco.", "Fim."]);
  assert.deepEqual(splitSentences('Aspa sem par: "abre. Segue. Fim.'), ['Aspa sem par: "abre.', "Segue.", "Fim."]);
  assert.deepEqual(splitSentences("Sem aspas. Duas frases!"), ["Sem aspas.", "Duas frases!"]);
});

test("PBC-036c: o pedido mantém o título inteiro e o destaque 'direto' em verde-limão decidido pelo Diretor", () => {
  const request = fullAdImageRequest({ direction: DIRECTION_036C, copy: COPY_036C, brandName: "Preço Baixo Club", logoCorner: "bottom_left", palette: PBC_COLORS, canvas: { exact: true } });
  assert.deepEqual(request.removed, [], "nenhuma frase retirada");
  assert.deepEqual(request.undeclared, [], "nenhum texto tomado por não declarado");
  assert.match(request.prompt, /em duas linhas: "Você escolhe aqui\. Compra direto na loja\.", com a palavra "direto" em verde-limão \(Verde-limão \(destaque\)\), como se fosse iluminado/);
  assert.match(request.prompt, /"Mercado Livre", "Shopee", "AliExpress", "KaBuM!"/, "rótulos declarados continuam");
  assert.deepEqual(requestTextConsistency(request.prompt, { copy: COPY_036C }), { ok: true, problems: [] });
});

test("limpeza: texto não declarado continua saindo; medida sai só como fragmento e a decisão de cor fica", () => {
  const out = cleanImageDirection('Um selo "EDIÇÃO 01" no canto. Céu noturno.', { declared: ["Título real"] });
  assert.equal(out.undeclared[0].quote, "EDIÇÃO 01");
  assert.equal(out.text, "Céu noturno.");
  const color = cleanImageDirection("A palavra-chave em verde-limão ocupando 10% da peça, como luz da cena.", { declared: [] });
  assert.match(color.text, /verde-limão/, "a decisão de cor não é apagada com a medida");
  assert.doesNotMatch(color.text, /10%/);
});

test("cores: Diretor, gerador e revisor com o MESMO plano; a pauta entra com a camada e a hierarquia", () => {
  const plan = palettePlan({ colors: PBC_COLORS, notes: "fundo escuro" });
  const lines = palettePlanLines(plan);
  const roles = palettePlanRoles(plan);
  assert.deepEqual(roles.support, ["Verde neon (marca)", "Amarelo-dourado", "Branco"]);
  assert.deepEqual(roles.accent, ["Verde-limão (destaque)"]);
  const brief = resolveIdeaBrief({ creativePrompt: "DIREÇÃO FIXA DA MARCA: fundo preto ou azul-marinho muito escuro, verde neon como cor principal de ação, branco para leitura e amarelo/dourado para destaque pontual." });
  const pauta = colorGuidance(brief);
  assert.equal(pauta[0].layer, "opcional");
  const contract = buildCreativeContract({ idea: { id: "PBC-036" }, mode: "software", format: "feed", palette: PBC_COLORS.slice(0, 4).map((c) => `${c.name} ${c.hex}`), colorPlan: { lines, roles }, ideaBrief: { colors: pauta } });
  const reviewer = colorContractLines(contract.identity).join("\n");
  for (const line of lines.slice(1)) assert.ok(reviewer.includes(line), `revisor recebe: ${line}`);
  assert.match(reviewer, /Amarelo-dourado #FFC928/, "o dourado que o Diretor podia usar está no contrato do revisor");
  assert.match(reviewer, /\[sugestão opcional da pauta\] DIREÇÃO FIXA/);
  const generator = colorRequirementLine(roles);
  assert.match(generator, /apoio em Verde neon \(marca\), Amarelo-dourado, Branco/);
  assert.match(generator, /Verde-limão \(destaque\) só como destaque pontual/);
  const request = fullAdImageRequest({ direction: "Cena noturna.", copy: { headline: "Oi" }, brandName: "PBC", palette: PBC_COLORS, colorRoles: roles, canvas: { exact: true } });
  assert.ok(request.prompt.includes(generator), "o gerador recebe a linha de cores nos requisitos");
  // Sem plano (marca sem papéis de cor): o contrato é o de antes.
  assert.deepEqual(colorContractLines({ palette: ["Preto #000000"] }), ["IDENTIDADE (cores da marca): Preto #000000"]);
  assert.doesNotMatch(fullAdImageRequest({ direction: "Cena.", copy: { headline: "Oi" }, brandName: "X", canvas: { exact: true } }).prompt, /CORES DA MARCA/);
});

test("peça completa exclusiva: sem menu de estratégias nem capacidades do compositor; com escolha, tudo como antes", () => {
  const single = strategyBriefLines(["peca_completa_ia"]).join("\n");
  assert.match(single, /ESTRATÉGIA DE PRODUÇÃO DESTA EXECUÇÃO \(fixada\): peca_completa_ia/);
  assert.doesNotMatch(single, /CUSTO TOTAL/);
  const several = strategyBriefLines(["peca_completa_ia", "composicao_ativos"]).join("\n");
  assert.match(several, /CUSTO TOTAL/, "com mais de uma estratégia o Diretor continua comparando");
  const references = [{ id: "p1", scope: "all", principle: "Contraste" }];
  const withCompositor = referenceLines(references, { mode: "software", seed: "x" }).join("\n");
  const without = referenceLines(references, { mode: "software", seed: "x", compositor: false }).join("\n");
  assert.ok(withCompositor.length >= without.length);
  assert.doesNotMatch(without, /O QUE O COMPOSITOR SABE FAZER/);
});

test("contabilidade: PBC-036c (registro antigo, pelo texto) = 1 solicitada, 1 gerada, 1 usada, 0 descartada", () => {
  const ops = [
    { step: "tela 1", operation: "creative_strategy_production", outcome: "ok", detail: "rodada 1: direção publicitária do Diretor Criativo (mesma chamada do conceito)" },
    { step: "tela 1", operation: "creative_strategy_production", outcome: "ok", detail: "rodada 1: GPT Image pela API direta (gpt-image-2.6-sunburst, high, pedido 1088x1360, 32.5 s, US$ 0.0515; referências: nenhuma)" },
    { step: "tela 1", operation: "quality_gate", outcome: "ok", detail: "peca_completa_ia r1: aprovada · revisão approve média 8.2 arte 7.2" },
    { step: "tela 1", operation: "creative_strategy_production", outcome: "kept", detail: "rodada 2: não executada — limite de 1 imagem(ns) paga(s) por execução atingido (VORIX_MAX_PAID_IMAGES)" },
    { step: "tela 1", operation: "creative_strategy_production", outcome: "ok", detail: "peça aprovada na rodada 1 de 1" },
  ];
  const images = imageAccounting(ops);
  assert.deepEqual({ requested: images.requested, generated: images.generated, used: images.used, discarded: images.discarded, rejected: images.rejected, failed: images.failed }, { requested: 1, generated: 1, used: 1, discarded: 0, rejected: 0, failed: 0 });
  assert.match(images.source, /registro anterior/);
  assert.deepEqual(imageUsage({ trace: { operations: ops } }), { generated: 1, used: 1 }, "métricas do mesmo registro antigo");
});

test("contabilidade: campo gravado — reprovada, recusa, falha, retomada e foto do kit híbrido", () => {
  const ops = [
    { operation: "creative_strategy_production", outcome: "ok", image: { event: "generated", round: 1, provider: "openai_images" } },
    { operation: "quality_gate", outcome: "failed", detail: "peca_completa_ia r1: reprovada" },
    { operation: "creative_strategy_production", outcome: "kept", image: { event: "refused", round: 2, provider: "openai_images" } },
    { operation: "creative_strategy_production", outcome: "failed", image: { event: "failed", round: 2, provider: "openai_images" } },
    { operation: "creative_strategy_production", outcome: "ok", image: { event: "generated", round: 3, provider: "openai_images" } },
    { operation: "quality_gate", outcome: "ok", detail: "peca_completa_ia r3: aprovada" },
    { operation: "creative_strategy_production", outcome: "ok", image: { event: "used", round: 3 } },
  ];
  const images = imageAccounting(ops);
  assert.deepEqual({ requested: images.requested, generated: images.generated, used: images.used, discarded: images.discarded, rejected: images.rejected, failed: images.failed, refused: images.refused },
    { requested: 4, generated: 2, used: 1, discarded: 1, rejected: 1, failed: 1, refused: 1 });
  assert.equal(images.source, undefined, "registro novo: nada inferido");
  const resumed = imageAccounting([{ operation: "creative_strategy_production", outcome: "ok", image: { event: "reused", round: 1 } }, { operation: "creative_strategy_production", outcome: "ok", image: { event: "used", round: 1 } }]);
  assert.deepEqual([resumed.requested, resumed.generated, resumed.reused, resumed.used], [0, 0, 1, 1], "retomada: nenhuma solicitada, a original reaproveitada é a usada");
  const hybrid = imageAccounting([{ step: "base visual", outcome: "ok" }, { operation: "creative_strategy_production", outcome: "ok", image: { event: "used", round: 1, kit: 1 } }]);
  assert.deepEqual([hybrid.generated, hybrid.used], [1, 1], "a foto gerada no kit da peça híbrida aprovada conta como usada");
  assert.deepEqual(imageUsage({ runSummary: { images: { version: 2, generated: 2, used: 1 } } }), { generated: 2, used: 1 }, "métricas leem a conta única");
});

test("Claude: imagens na própria mensagem (stream-json), na ordem e com o nome; fora do limite seguem como arquivo", () => {
  const png = Buffer.alloc(64);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0);
  png.write("IHDR", 12, "ascii"); png.writeUInt32BE(1088, 16); png.writeUInt32BE(1360, 20);
  const big = Buffer.alloc(INLINE_LIMITS.bytes + 1); png.copy(big, 0);
  const { line, inline, files } = inlineMessage("PEDIDO", [{ name: "entrada/01-ref.png", bytes: png }, { name: "entrada/02-grande.png", bytes: big }, { name: "entrada/03-tela.png", bytes: png }]);
  assert.equal(inline, 2);
  assert.deepEqual(files, ["entrada/02-grande.png"]);
  const message = JSON.parse(line);
  assert.equal(message.type, "user");
  const content = message.message.content;
  assert.match(content[0].text, /^PEDIDO/);
  assert.match(content[0].text, /2 imagem\(ns\) nesta mensagem/);
  assert.match(content[0].text, /ARQUIVOS A ABRIR[^\n]*\n- entrada\/02-grande\.png/);
  assert.deepEqual(content.slice(1).map((block) => block.type), ["text", "image", "text", "image"]);
  assert.equal(content[1].text, "Imagem 1 — entrada/01-ref.png:");
  assert.equal(content[3].text, "Imagem 2 — entrada/03-tela.png:");
  assert.equal(content[2].source.media_type, "image/png");
  assert.equal(Buffer.from(content[2].source.data, "base64").length, png.length, "a mesma imagem, sem redução");
  // Sem imagens na mensagem: o pedido é o de antes.
  assert.equal(claudePrompt("P", ["a.png"]), claudePrompt("P", ["a.png"], { inline: 0 }));
  assert.match(claudePrompt("P", ["a.png"]), /IMAGENS ANEXAS \(abra TODAS com a ferramenta Read/);
  const args = claudeArgs({ schema: { type: "object" }, streamInput: true });
  assert.deepEqual(args.slice(1, 6), ["--input-format", "stream-json", "--output-format", "stream-json", "--verbose"]);
  assert.deepEqual(claudeArgs({ schema: { type: "object" } }).slice(1, 3), ["--output-format", "json"], "padrão (vídeo) continua em json");
  const stdout = [JSON.stringify({ type: "system" }), JSON.stringify({ type: "result", subtype: "success", is_error: false, structured_output: { ok: 1 }, num_turns: 1 })].join("\n");
  assert.deepEqual(claudeOutput(stdout).output, { ok: 1 });
  // Proteção: entrada recusada pelo CLI (sem resposta do modelo) refaz pelo caminho de antes; cota, tempo e resposta do modelo, nunca.
  assert.equal(inlineRetryable(new Error("Error: invalid stream-json input"), ""), true);
  assert.equal(inlineRetryable(new Error("Claude falhou (init)"), JSON.stringify({ type: "system", subtype: "init" })), true);
  assert.equal(inlineRetryable(new Error("Claude falhou (error_max_turns)"), stdout), false);
  assert.equal(inlineRetryable(new Error("Tempo limite do Claude (900 s)"), ""), false);
  assert.equal(inlineRetryable(new Error("Claude AI usage limit reached|1765000000"), ""), false);
  const source = readFileSync("scripts/editorial/claude-ask.mjs", "utf8");
  assert.match(source, /if \(!inlineRetryable\(error, stdout\)\) throw error;/);
  assert.match(source, /if \(!output\) \{\n\s+stdout = await run\(args\(false\), \{ cwd: dir, env, input: claudePrompt\(prompt \+ web, files\), timeout \}\);/);
});

test("relay do Claude do servidor: imagens na mensagem por padrão; VORIX_CLAUDE_INLINE_IMAGES=off volta à leitura por arquivo", async () => {
  const seen = [];
  const ask = async (options) => { seen.push(options.inlineImages); return { output: { ok: true }, ms: 1, usage: {}, detail: { turns: 1 }, inline: { images: 3, files: 0 } }; };
  const on = createServerClaude({ ask, env: {}, budget: { maxCalls: 5 } });
  const res = await on.ask({ step: "diretor", prompt: "p", schema: {}, images: ["a.png"] });
  assert.equal(res.meta.inlineImages, 3);
  assert.equal(res.meta.toolUses, 0, "um turno, nenhuma leitura");
  await createServerClaude({ ask, env: { VORIX_CLAUDE_INLINE_IMAGES: "off" }, budget: { maxCalls: 5 } }).ask({ step: "diretor", prompt: "p", schema: {} });
  assert.deepEqual(seen, [true, false]);
  const video = readFileSync("scripts/editorial/codex-social-video.mjs", "utf8");
  assert.doesNotMatch(video, /inlineImages/, "o motor de vídeo não muda");
});
