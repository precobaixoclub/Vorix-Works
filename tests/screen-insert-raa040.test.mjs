// TELA REAL NA PEÇA COMPLETA (09/12/2026, RA-NOVA-2026-040 reprovada com a tela vazia): (1) o material "S4" do Diretor vira o
// arquivo do kit (M4.png); (2) tela indicada que não está no kit para antes da geração paga; (3) a orientação planejada vai
// ao gerador e a colagem encaixa a captura na tela apagada desenhada; (4) sem tela compatível, nada é colado no lugar.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fullAdEvidence, fullAdImageRequest, fullAdOps, screenInsertCapture, screenOrientation } from "../scripts/editorial/design-studio.mjs";
import { locateScreen } from "../scripts/editorial/art-studio/imgtool.mjs";

const CAPTURES = [1, 2, 3, 4, 5, 6].map((index) => ({ file: `M${index}.png`, id: `asset-${index}`, key: `S${index}` }));
// screen_insert real do Diretor na RA-NOVA-2026-040.
const INSERT_040 = { use: true, material: "S4", crop: { x: 0, y: 0, w: 1, h: 1 }, box: { x: 0.33, y: 0.3, w: 0.34, h: 0.56 }, radius: 28 };

test("tela real: a chave do Diretor (S4) vira o arquivo do kit (M4.png); arquivo continua valendo; inexistente = nada", () => {
  assert.equal(screenInsertCapture(INSERT_040, CAPTURES).file, "M4.png");
  assert.equal(screenInsertCapture({ ...INSERT_040, material: "s4" }, CAPTURES).file, "M4.png");
  assert.equal(screenInsertCapture({ ...INSERT_040, material: "M2.png" }, CAPTURES).file, "M2.png");
  assert.equal(screenInsertCapture({ ...INSERT_040, material: "S9" }, CAPTURES), undefined);
  assert.equal(screenInsertCapture({ ...INSERT_040, use: false }, CAPTURES), undefined);
  assert.equal(screenInsertCapture(INSERT_040, []), undefined);
});

test("orientação: o quadro em pé da RA-040 é retrato (~1:2,1); paisagem e quadrada; sem medida = indefinida", () => {
  assert.deepEqual(screenOrientation(INSERT_040.box), { orientation: "retrato", aspect: 0.486 });
  assert.equal(screenOrientation({ x: 0.1, y: 0.4, w: 0.8, h: 0.25 }).orientation, "paisagem");
  assert.equal(screenOrientation({ x: 0.2, y: 0.2, w: 0.5, h: 0.4 }).orientation, "quadrada");
  assert.equal(screenOrientation({ x: 0, y: 0, w: 0, h: 0.5 }), undefined);
});

test("gerador: o requisito TELA diz a orientação e a proporção planejadas e pede a tela preta e lisa", () => {
  const request = fullAdImageRequest({ direction: "Livro aberto com um celular sobre as páginas.", copy: { headline: "A história de vocês, em uma página só" }, brandName: "Rumo ao Altar", screenInsert: INSERT_040, canvas: { exact: true } });
  const line = request.prompt.split("\n").find((item) => item.startsWith("- TELA:"));
  assert.match(line, /um aparelho EM PÉ \(orientação retrato: a tela mais alta que larga, proporção de cerca de 1:2,1 entre largura e altura\)/);
  assert.match(line, /APAGADA: preta, lisa e uniforme, vista de frente, sem reflexo/);
  const landscape = fullAdImageRequest({ direction: "Notebook na mesa.", copy: { headline: "Oi" }, brandName: "X", screenInsert: { ...INSERT_040, box: { x: 0.1, y: 0.4, w: 0.8, h: 0.3 } }, canvas: { exact: true } });
  assert.match(landscape.prompt, /na HORIZONTAL \(orientação paisagem/);
  const none = fullAdImageRequest({ direction: "Cena.", copy: { headline: "Oi" }, brandName: "X", canvas: { exact: true } });
  assert.match(none.prompt, /- Não desenhe interface de software, site ou tela com conteúdo\./, "sem tela: como antes");
});

test("composição: a colagem usa M4.png e encaixa na tela da orientação planejada; sem encaixe não há evidência de tela", () => {
  const inventory = { logos: [{ file: "logo-1.png", backgrounds: ["LIGHT"] }], captures: CAPTURES };
  const { ops, capture } = fullAdOps({ raw: "r/bruta.png", answer: { logo_corner: "top_right", screen_insert: INSERT_040 }, inventory, kitPublic: "kit/public", out: "r" });
  assert.equal(capture.key, "S4");
  const paste = ops.find((op) => op.op === "paste");
  assert.equal(paste.src, join("kit/public", "M4.png"));
  assert.deepEqual(paste.snap, { orientation: "retrato", required: true });
  // imgtool não achou a tela: devolve só o snap (sem box) → nenhuma tela na evidência → o Gate barra (UI_MISSING).
  const evidence = fullAdEvidence([{}, { snap: { found: false, reason: "orientação paisagem (planejada retrato)" } }, { variant: "kit/public/logo-1.png", box: { x: 1, y: 1, w: 10, h: 10 } }], capture);
  assert.deepEqual(evidence.screens, []);
});

// Imagem sintética: fundo claro com um retângulo escuro (a tela apagada) — luminância 1 canal.
function canvas(width, height, rects, background = 210) {
  const gray = new Uint8Array(width * height).fill(background);
  for (const { x, y, w, h, value = 20 } of rects) for (let yy = y; yy < y + h; yy += 1) for (let xx = x; xx < x + w; xx += 1) gray[yy * width + xx] = value;
  return gray;
}

test("localização: acha a tela em pé desenhada fora do quadro exato; recusa orientação errada, borda e ausência", () => {
  const width = 216, height = 270;
  const gray = canvas(width, height, [{ x: 90, y: 50, w: 44, h: 96 }, { x: 20, y: 230, w: 60, h: 4 }]);
  const found = locateScreen(gray, width, height, { box: INSERT_040.box, orientation: "retrato" });
  assert.equal(found.found, true);
  assert.deepEqual(found.rect, { x: 89, y: 49, w: 46, h: 98 }, "1 px a mais de cada lado cobre a borda suavizada");
  assert.equal(found.orientation, "retrato");
  const wrong = locateScreen(gray, width, height, { box: INSERT_040.box, orientation: "paisagem" });
  assert.equal(wrong.found, false);
  assert.match(wrong.reason, /orientação retrato \(planejada paisagem\)/);
  const edge = locateScreen(canvas(width, height, [{ x: 0, y: 60, w: 50, h: 110 }]), width, height, { box: INSERT_040.box, orientation: "retrato" });
  assert.equal(edge.found, false);
  assert.match(edge.reason, /encosta na borda do quadro/);
  const empty = locateScreen(canvas(width, height, []), width, height, { box: INSERT_040.box, orientation: "retrato" });
  assert.deepEqual(empty, { found: false, reason: "nenhuma área escura lisa com forma de tela na imagem gerada" });
});

test("piloto: tela indicada fora do kit para ANTES da geração paga; o encaixe (ou o motivo de não colar) fica registrado", () => {
  const schedule = readFileSync("scripts/editorial/codex-social-schedule.mjs", "utf8");
  const preflight = schedule.indexOf("const screenCapture = screenInsertCapture(directed.screen_insert, inventory.captures);");
  const generation = schedule.indexOf("step: `imagem-api-peca-r${round}`");
  assert.ok(preflight > 0 && preflight < generation, "conferência antes da chamada paga");
  assert.match(schedule, /throw new Error\(`PREFLIGHT: \$\{why\} \(nada foi gasto\)`\);/);
  assert.match(schedule, /tela real NÃO colada — \$\{snapped\.reason\}; nenhuma tela genérica no lugar/);
  const tool = readFileSync("scripts/editorial/art-studio/imgtool.mjs", "utf8");
  assert.match(tool, /else \{ await sharp\(at\(o\.in\)\)\.png\(\)\.toFile\(at\(o\.out\)\); extra = \{ snap \}; \}/, "sem tela compatível: a imagem segue sem colagem");
});

test("raio da tela MEDIDO nos cantos: tela de cantos retos com reflexo dentro = raio 0; canto arredondado real = raio medido (RA-NOVA-2026-040c)", () => {
  const width = 400, height = 300;
  const box = { x: 0.2, y: 0.25, w: 0.6, h: 0.42 };
  // Cantos retos + reflexo claro no meio (5% da tela): o cálculo antigo transformava o reflexo em "canto" de raio grande.
  const square = canvas(width, height, [{ x: 80, y: 75, w: 240, h: 126 }, { x: 150, y: 100, w: 60, h: 25, value: 200 }]);
  const flat = locateScreen(square, width, height, { box, orientation: "paisagem", minFill: 0.8 });
  assert.equal(flat.found, true);
  assert.equal(flat.radius, 0);
  // Retângulo de cantos arredondados (raio 20).
  const rounded = new Uint8Array(width * height).fill(210);
  const R = 20, rx = 80, ry = 75, rw = 240, rh = 126;
  for (let y = ry; y < ry + rh; y += 1) for (let x = rx; x < rx + rw; x += 1) {
    const cx = Math.min(Math.max(x, rx + R), rx + rw - 1 - R), cy = Math.min(Math.max(y, ry + R), ry + rh - 1 - R);
    if (Math.hypot(x - cx, y - cy) <= R) rounded[y * width + x] = 20;
  }
  const curved = locateScreen(rounded, width, height, { box, orientation: "paisagem" });
  assert.equal(curved.found, true);
  assert.ok(Math.abs(curved.radius - R) <= 4, `raio ${curved.radius}`);
});
