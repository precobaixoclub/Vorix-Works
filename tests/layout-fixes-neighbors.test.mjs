import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { layoutBriefLines, overlapGuarded, overlapShare, OVERLAP_LIMIT, sanitizeLayoutSpec, screenFeasibilityLines } from "../dist/application/creative-engine/layout-spec.js";
import { applyLayoutPatch, changedParts, explainIssues, newlyCovered, deterministicLayoutFix, growWithoutCovering, outcomeText, overlapGuardedOf, overlapShareOf, OVERLAP_LIMIT as PIPELINE_LIMIT, repeatedFailure, strategyKey, strategyOutcome } from "../scripts/editorial/creative-pipeline.mjs";
import { assetReadingLines, factLines } from "../scripts/editorial/ocr-check.mjs";
import { claudeUsage, claudeUsageDetail } from "../scripts/editorial/claude-ask.mjs";
import { relayUsageRow } from "../scripts/editorial/ai-relay.mjs";

// PROVA PBC-NOVO-2026-020, tentativa 2 (07/12/2026) — replay determinístico das respostas REAIS (sem IA, sem imagem):
// (1) a ampliação determinística cobriu apoio, anotação e logo; (2) o editor repetiu a mesma estratégia (faixa cada vez
// mais fina) porque, depois da volta à melhor versão, não sabia que a dele tinha parado por "pequeno demais" e a chave da
// estratégia mudava com um elemento a mais; (3) o Diretor não tinha as medidas de legibilidade por tela; (4) não sabia o
// que a tela mostrava de fato (hoje = menor preço numa peça sobre "distância").
const EVIDENCE = "tests/fixtures/prova-pbc-020"; // respostas reais da tentativa 2 (só os campos usados)
const json = (name) => JSON.parse(readFileSync(`${EVIDENCE}/${name}`, "utf8"));
const SCREENS = [{ key: "S1", id: "cap-s1", width: 2560, height: 1600, devicePixelRatio: 1, form: "desktop" }];
const check = (raw) => sanitizeLayoutSpec(raw, { screens: SCREENS });
const blockingOf = (out) => out.issues.filter((item) => item.blocking);

test("espelho da regra OVERLAP no piloto = a regra do contêiner (mesma medida, mesmo limite, mesmos papéis)", () => {
  assert.equal(PIPELINE_LIMIT, OVERLAP_LIMIT);
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  for (let i = 0; i < 400; i += 1) {
    const a = { x: rnd(1400) - 200, y: rnd(1700) - 200, w: 20 + rnd(900), h: 20 + rnd(900) };
    const b = { x: rnd(1400) - 200, y: rnd(1700) - 200, w: 20 + rnd(900), h: 20 + rnd(900) };
    assert.ok(Math.abs(overlapShareOf(a, b) - overlapShare(a, b)) < 1e-9, JSON.stringify({ a, b }));
  }
  const roles = ["headline", "support", "cta", "logo", "interface", "product", "shape", "label"];
  for (const ra of roles) for (const rb of roles) assert.equal(overlapGuardedOf({ role: ra }, { role: rb }), overlapGuarded({ role: ra }, { role: rb }), `${ra}/${rb}`);
});

test("REPLAY PBC-020: a reformulação real — a ampliação NÃO cobre mais apoio, anotação nem logo; sem lugar, vai ao editor com o motivo", () => {
  const raw = json("02-diretor-reformulacao.json").response.layout;
  const spec = check(raw).spec;
  assert.ok(spec);
  const issues = [
    { code: "MUST_SHOW_OFF_CANVAS", element: "historico", blocking: true, message: "historico: \"Hoje\" fica fora do quadro por causa da sangria", shift: { dx: -133, dy: 0 } },
    { code: "INTERFACE_ILLEGIBLE", element: "historico", blocking: true, message: "historico: texto da tela com 11.5 px na arte (mínimo 12,5)" },
  ];
  // Antes: deslocamento −133 px + ampliação centrada → apoio 36%, anotação 95%, logo 15% (barrado e sem orçamento).
  // Agora: nenhum ajuste cria sobreposição; o que não tem lugar volta ao editor/Diretor com quem seria coberto.
  const fixed = deterministicLayoutFix(spec, issues);
  assert.deepEqual(fixed.fixes, [], "nenhum ajuste que cubra vizinhos é aplicado");
  const after = blockingOf(check(fixed.raw)).filter((item) => item.code === "OVERLAP");
  assert.deepEqual(after, [], JSON.stringify(after));
  // O editor recebe o motivo: quem seria coberto pelo deslocamento e pela ampliação.
  const explained = explainIssues(issues, fixed);
  assert.match(explained[0].message, /deslocar a caixa -133 px na horizontal cobriria anotacao \(63%\)/);
  assert.match(explained[1].message, /ampliar a caixa para 1017×848 px cobriria /);
  const remaining = [];
  const shifted = { ...raw, elements: raw.elements.map((item) => (item.id === "historico" ? { ...item } : item)) };
  const tela = shifted.elements.find((item) => item.id === "historico");
  const moved = { ...tela.rect, x: tela.rect.x - 133 };
  assert.deepEqual(newlyCovered(shifted, tela, moved).map((item) => item.id), ["anotacao"]);
  const grown = growWithoutCovering(shifted, tela, { w: 1017, h: 848 }, { minX: 0, maxX: 1140, minY: 0, maxY: 1350 });
  assert.equal(grown.rect, undefined);
  assert.ok(grown.blockers.some((item) => /^apoio|^anotacao|^logo|^chamada/.test(item)), JSON.stringify(grown));
  void remaining;
});

test("ampliação com lugar livre: a caixa cresce para o lado vazio (contendo a antiga), sem cobrir o título", () => {
  const raw = { elements: [
    { id: "tela", role: "interface", rect: { x: 100, y: 400, w: 800, h: 500 } },
    { id: "titulo", role: "headline", rect: { x: 60, y: 120, w: 960, h: 270 } },
    { id: "logo", role: "logo", rect: { x: 60, y: 1220, w: 200, h: 80 } },
  ], overlaps: [] };
  const placed = growWithoutCovering(raw, raw.elements[0], { w: 880, h: 550 }, { minX: 0, maxX: 1080, minY: 0, maxY: 1350 });
  assert.ok(placed.rect, JSON.stringify(placed));
  assert.ok(placed.rect.x <= 100 && placed.rect.x + 880 >= 900 && placed.rect.y <= 400 && placed.rect.y + 550 >= 900);
  for (const other of raw.elements.slice(1)) assert.ok(overlapShareOf(placed.rect, other.rect) <= OVERLAP_LIMIT, other.id);
  // Sobreposição DECLARADA não bloqueia.
  const declared = { ...raw, overlaps: [{ a: "tela", b: "titulo", reason: "título invade a tela de propósito" }] };
  const centered = growWithoutCovering(declared, declared.elements[0], { w: 880, h: 550 }, { minX: 0, maxX: 1080, minY: 0, maxY: 1350 });
  assert.equal(centered.moved, false);
});

test("REPLAY PBC-020: a 2ª edição real do editor (mesma faixa, mais fina) é reconhecida como repetição por elemento", () => {
  const base = check(json("01-diretor.json").response.layout).spec;
  const edit1 = json("editor-layout-01-tela1.json").response;
  const edit2 = json("editor-layout-02-tela1.json").response;
  const first = applyLayoutPatch(base, edit1.changes, { sources: ["S1"] });
  const firstCheck = blockingOf(check(first.raw));
  const tooSmall = firstCheck.find((item) => item.code === "TOO_SMALL" && item.element === "legenda-grafico");
  assert.ok(tooSmall, JSON.stringify(firstCheck));
  // A mensagem agora diz o mínimo e a caixa que este trecho pede (o editor sabe como sair).
  assert.match(tooSmall.message, /menor lado precisa de ≥ 80 px/);
  assert.match(tooSmall.message, /pede caixa de ≥ \d+×80 px/);
  const tried = [{ key: strategyKey(edit1.changes), parts: changedParts(first.raw, base), strategy: edit1.strategy, outcome: { blocked: firstCheck.map((item) => ({ code: item.code, element: item.element ?? "", message: item.message })) } }];
  // A chave antiga mudava com um elemento a mais ("glow: rect") — por isso a repetição passava.
  assert.notEqual(strategyKey(edit2.changes), tried[0].key);
  const second = applyLayoutPatch(base, edit2.changes, { sources: ["S1"] });
  const why = repeatedFailure(tried, changedParts(second.raw, base), blockingOf(check(second.raw)));
  assert.match(String(why), /legenda-grafico mexido de novo da mesma forma \(rect\+region\) e barrado outra vez por TOO_SMALL/);
  // O editor recebe o resultado de cada estratégia tentada.
  assert.match(outcomeText(tried[0].outcome), /^barrada antes de montar: .*pequeno demais/);
  // Mudar de abordagem para o mesmo elemento (ex.: só o trecho, ou outro defeito) não é repetição.
  assert.equal(repeatedFailure(tried, ["legenda-grafico:region"], [{ code: "TOO_SMALL", element: "legenda-grafico" }]), undefined);
  assert.equal(repeatedFailure(tried, tried[0].parts, [{ code: "OVERLAP", element: "cta" }]), undefined);
});

test("resultado de estratégia montada: reprovação da revisão e bloqueio ficam legíveis para o editor", () => {
  assert.match(outcomeText(strategyOutcome({ layoutBlocked: true, issues: [{ code: "OVERLAP", element: "a", blocking: true, message: "a e b se sobrepõem em 9%" }] })), /barrada antes de montar: a e b se sobrepõem em 9%/);
  assert.match(outcomeText(strategyOutcome({ sceneReview: { mean: 7, art: { mean: 5.8 } }, issues: [{ code: "REVIEW_LAYOUT", message: "faixa vazia" }] })), /montada e reprovada \(média 7, arte 5.8\): faixa vazia/);
  assert.equal(outcomeText(undefined), "resultado não registrado");
});

test("viabilidade por tela ANTES de compor: densidade, caixa mínima para a tela inteira e trecho legível por largura", () => {
  const lines = screenFeasibilityLines([{ key: "S1", id: "a", width: 2560, height: 1600, devicePixelRatio: 2 }, { key: "S3", id: "b", width: 780, height: 1688, devicePixelRatio: 3, form: "mobile" }, { key: "S9", id: "c" }]);
  assert.equal(lines.length, 2);
  // 2560 × 12,5 ÷ (13 × 2) = 1231 px → maior que o quadro.
  assert.match(lines[0], /^S1 2560×1600 px, densidade 2×: inteira legível só numa caixa ≥ 1231 px de largura \(maior que o quadro: use um trecho\); caixa 1080 px → trecho até 2246 px \(88%\)/);
  assert.match(lines[1], /S3 780×1688 px, densidade 3×, celular: inteira legível só numa caixa ≥ 250 px/);
  const brief = layoutBriefLines({ screens: [{ key: "S1", id: "a", width: 2560, height: 1600, devicePixelRatio: 2 }], hasCta: true }).join("\n");
  assert.match(brief, /TAMANHO E VIABILIDADE DAS TELAS/);
  assert.match(brief, /menor lado de cada caixa: tela\/produto ≥ 80 px, texto ≥ 18 px, logo ≥ 24 px/);
});

test("qualificação dos ativos: linhas com números lidas da tela + regra genérica (demonstra a mensagem, nada inventado)", () => {
  const lines = factLines(["Histórico de preços", "Hoje R$ 1.299,00", "Menor preço R$ 1.299,00", "Hoje R$ 1.299,00", "Média R$ 1.452,10", "12", "Atualizado em 06/12"]);
  // 07/12/2026: o rótulo colado ao número ("Histórico de preços") também entra — é ele que diz o que o número é.
  assert.deepEqual(lines, ["Histórico de preços", "Hoje R$ 1.299,00", "Menor preço R$ 1.299,00", "Média R$ 1.452,10", "Atualizado em 06/12"]);
  const block = assetReadingLines([{ key: "S1", lines }, { key: "S2", lines: [] }]).join("\n");
  assert.match(block, /- S1: "Histórico de preços" · "Hoje R\$ 1\.299,00" · "Menor preço R\$ 1\.299,00"/);
  assert.doesNotMatch(block, /- S2/);
  assert.match(block, /só prova a mensagem se o que ela MOSTRA demonstra o que o texto afirma/);
  assert.match(block, /nunca invente número, preço, percentual ou resultado/);
  assert.doesNotMatch(block, /Preço Baixo|PBC/i, "regra genérica, sem marca");
  assert.deepEqual(assetReadingLines([]), []);
});

test("consumo detalhado (uso real da reformulação PBC): entrada nova, cache gravado/lido, raciocínio, turnos e o auxiliar separado", () => {
  const raw = json("uso-05-diretor-reformulacao.json");
  const detail = claudeUsageDetail(raw);
  assert.equal(detail.model, "claude-opus-5-5");
  assert.deepEqual([detail.newInputTokens, detail.cacheWriteTokens, detail.cacheReadTokens, detail.outputTokens, detail.thinkingTokens, detail.turns], [4, 23027, 24070, 15520, 8681, 10]);
  assert.deepEqual(detail.auxiliary, [{ model: "claude-haiku-5-5", inputTokens: 15788, outputTokens: 26 }]);
  // claudeUsage (vídeo) inalterado.
  assert.equal(claudeUsage(raw, 1).inputTokens, 4 + 23027 + 24070);
  const row = relayUsageRow({ inputTokens: 47101, cachedInputTokens: 24070, outputTokens: 15520, newInputTokens: 4, cacheWriteTokens: 23027, thinkingTokens: 8681, turns: 10, auxiliary: detail.auxiliary });
  assert.deepEqual([row.newInputTokens, row.cacheWriteTokens, row.thinkingTokens, row.turns], [4, 23027, 8681, 10]);
  assert.deepEqual(row.auxiliary, [{ model: "claude-haiku-5-5", inputTokens: 15788, outputTokens: 26 }]);
  assert.equal(row.inputTokens, 47101, "o auxiliar não entra na soma do motor");
});

test("agendador: estratégia guarda o resultado, repetição por elemento e leitura dos ativos antes do Diretor", () => {
  const schedule = readFileSync("scripts/editorial/codex-social-schedule.mjs", "utf8").replace(/\r\n/g, "\n");
  assert.match(schedule, /if \(tried\.length && !tried\.at\(-1\)\.outcome\) tried\.at\(-1\)\.outcome = strategyOutcome\(result\);/);
  assert.match(schedule, /const repeatedBlock = how === "editor" \? repeatedFailure\(tried, changedParts\(raw, baseSpec\), nextBlocking\) : undefined;/);
  assert.match(schedule, /ESTRATÉGIAS JÁ TENTADAS E O QUE ACONTECEU/);
  assert.match(schedule, /operation: "asset_reading"/);
  assert.match(schedule, /const lines = await ocrLines\(file\);/);
});
