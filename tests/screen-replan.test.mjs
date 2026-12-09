// Replanejamento único da tela real (09/12/2026, RA-NOVA-2026-043): diagnóstico medido, pedido ao Diretor e travas na aplicação.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { applyScreenReplan, directionKept, screenDiagnosisLines, screenReplanPrompt, screenReplanSchema } from "../scripts/editorial/screen-replan.mjs";

const DIRECTION = "Still life refinado. À esquerda, a mão de uma convidada segura um smartphone com a tela apagada. Uma fita rosewood sai do celular até as mãos do casal. No topo, o título \"O Pix do presente vai direto para vocês.\" e abaixo \"Sem comissão do Rumo ao Altar.\" Muito respiro, luz lateral quente.";
const directed = { image_prompt: DIRECTION, logo_corner: "top_right", screen_insert: { use: true, material: "S2", crop: { x: 0, y: 0.17, w: 1, h: 0.66 }, box: { x: 0.07, y: 0.3, w: 0.38, h: 0.434 }, radius: 28, purpose: "demonstracao", essential: ["Lista de presentes", "Adicionar à sacola"] } };
const newInsert = { use: true, material: "S2", crop: { x: 0, y: 0.17, w: 1, h: 0.45 }, box: { x: 0.06, y: 0.34, w: 0.42, h: 0.31 }, radius: 28, purpose: "demonstracao", essential: ["Lista de presentes"] };

test("diagnóstico: só medidas do motor (veredito, maior trecho, essenciais com o controle inteiro, fotos)", () => {
  const lines = screenDiagnosisLines({
    capture: { key: "S2", width: 780, height: 1688, devicePixelRatio: 2, form: "mobile" }, insert: directed.screen_insert,
    preflight: { reason: "o essencial não cabe", essential: [{ text: "Lista de presentes", box: { x: 34, y: 322, w: 410, h: 55 } }, { text: "Adicionar à sacola", box: { x: 270, y: 1379, w: 286, h: 22 } }], plan: { minViewportWidth: 0 } },
    layout: { elements: [{ x: 66, y: 1348, w: 647, h: 88 }], images: [{ x: 32, y: 640, w: 720, h: 392 }] },
  }).join("\n");
  assert.match(lines, /S2 \(780×1688 px, densidade 2×, celular\)/);
  assert.match(lines, /Veredito do motor: o essencial não cabe/);
  assert.match(lines, /MAIOR trecho possível desta captura tem 780×1114 px/);
  assert.match(lines, /"Adicionar à sacola" em x 270–556, y 1379–1401 px \(rótulo de um controle: o controle inteiro ocupa x 66–713, y 1348–1436 px/);
  assert.match(lines, /1114 px de altura da captura/);
  assert.match(lines, /Fotos dentro da captura .*x 32–752, y 640–1032 px/);
  assert.match(lines, /Nenhuma largura de tela resolve/);
});

test("pedido: direção original, resposta aprovada, diagnóstico, objetivo da própria resposta e a pergunta sobre o essencial", () => {
  const prompt = screenReplanPrompt({ directionPrompt: "DIREÇÃO ORIGINAL COMPLETA", original: { chosen: 1, objective: "Mostrar o Pix direto", benefit: { main: "Pix chega direto ao casal, sem comissão", why: "a mensagem é o ganho" }, copy: { headline: "H" }, full_ad: directed }, diagnosis: ["Veredito do motor: x."] });
  assert.ok(prompt.startsWith("DIREÇÃO ORIGINAL COMPLETA"));
  assert.match(prompt, /APROVADA: conceito, objetivo comercial, benefício, direção artística, identidade visual, textos publicitários, plano do logo e restrições comerciais NÃO mudam/);
  assert.match(prompt, /"essential": \[\s*"Lista de presentes",\s*"Adicionar à sacola"/);
  assert.match(prompt, /- Veredito do motor: x\./);
  assert.match(prompt, /OBJETIVO COMERCIAL DESTA PEÇA: Mostrar o Pix direto · benefício: Pix chega direto ao casal, sem comissão \(a mensagem é o ganho\)/);
  assert.match(prompt, /botão de ação declarado como essencial precisa ser LEGÍVEL/);
  assert.match(prompt, /A decisão é sua/);
  assert.deepEqual(screenReplanSchema.required, ["answer", "essential_reasoning", "screen_insert", "image_prompt"]);
  assert.deepEqual(screenReplanSchema.properties.screen_insert.required, ["use", "material", "crop", "box", "radius", "purpose", "essential"]);
});

test("aplicação: nova tela e cena ajustada só no aparelho = aceita; o resto da direção fica", () => {
  const after = DIRECTION.replace("À esquerda, a mão de uma convidada segura um smartphone com a tela apagada.", "À esquerda, mais baixo, a mão de uma convidada segura um smartphone deitado com a tela apagada.");
  const result = applyScreenReplan(directed, { answer: "a", screen_insert: newInsert, image_prompt: after });
  assert.equal(result.ok, true, JSON.stringify(result.refused));
  assert.equal(result.directed.screen_insert, newInsert);
  assert.equal(result.directed.image_prompt, after);
  assert.equal(result.directed.logo_corner, "top_right", "logo e o resto da direção não mudam");
  assert.deepEqual(result.changed, { screen: true, direction: true });
  // Direção idêntica também vale (só a tela mudou).
  assert.equal(applyScreenReplan(directed, { screen_insert: newInsert, image_prompt: DIRECTION }).changed.direction, false);
});

test("aplicação recusa: texto entre aspas mudado, cena reescrita, sem tela ou sem medidas — nada é aplicado", () => {
  const quote = applyScreenReplan(directed, { screen_insert: newInsert, image_prompt: DIRECTION.replace("vai direto para vocês.", "vai direto pra vocês.") });
  assert.equal(quote.ok, false);
  assert.match(quote.refused.join(), /textos entre aspas/);
  const rewritten = applyScreenReplan(directed, { screen_insert: newInsert, image_prompt: "Fotografia de um casal na praia ao pôr do sol com o celular na areia. No topo \"O Pix do presente vai direto para vocês.\" e \"Sem comissão do Rumo ao Altar.\"" });
  assert.equal(rewritten.ok, false);
  assert.match(rewritten.refused.join(), /reescrita além do aparelho/);
  assert.equal(applyScreenReplan(directed, { screen_insert: { ...newInsert, use: false }, image_prompt: DIRECTION }).ok, false);
  assert.equal(applyScreenReplan(directed, { screen_insert: { ...newInsert, box: { x: 0, y: 0, w: 0, h: 0 } }, image_prompt: DIRECTION }).ok, false);
  assert.equal(applyScreenReplan(directed, undefined).ok, false, "chamada que falhou = recusa (para antes do gasto)");
  assert.ok(directionKept(DIRECTION, DIRECTION) === 1);
});

test("piloto: replanejamento só com autorização (retomada com geração), uma vez, na rodada 1, e a nova tela passa pela mesma conferência", async () => {
  const src = await readFile(new URL("../scripts/editorial/codex-social-schedule.mjs", import.meta.url), "utf8");
  assert.match(src, /const screenReplanMode = resumeGenerate && \["live", "recorded"\]\.includes\(process\.env\.VORIX_SCREEN_REPLAN\) \? process\.env\.VORIX_SCREEN_REPLAN : undefined;/);
  assert.match(src, /for \(let screenAttempt = 0; directed\.screen_insert\?\.use; screenAttempt \+= 1\) \{/);
  assert.match(src, /if \(screenAttempt === 0 && screenReplanMode && round === 1 && lastDirectorRaw\) \{/);
  const loop = src.slice(src.indexOf("for (let screenAttempt = 0;"), src.indexOf("// D10 (preparado, desligado)"));
  assert.ok(loop.includes("continue;") && loop.includes("break;"), "replaneja e volta à MESMA conferência; viável = sai do laço");
  assert.ok(loop.indexOf("preflightScreen({") < loop.indexOf("screenReplanPrompt("), "o diagnóstico vem da conferência");
  assert.match(loop, /step: "replanejamento-tela", engine: CODEX_ENGINE\.creative/);
  assert.match(loop, /PREFLIGHT: replanejamento da tela recusado/);
});
