// RA-NOVA-2026-043 (09/12/2026): largura mínima conferida pela própria validação, botão largo reconhecido como controle,
// controle inteiro junto do essencial que é o rótulo dele, e foto presa ao contorno do card protegida.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import sharp from "sharp";
import { fileURLToPath } from "node:url";

const L = await import("../dist/application/creative-engine/layout-spec.js");
const { uiElements, imageRegions } = await import("../scripts/editorial/art-studio/imgtool.mjs");
const { captureLayout, essentialOnCapture } = await import("../scripts/editorial/screen-fit.mjs");
const S2 = JSON.parse(readFileSync(new URL("./fixtures/screen-fit/captura-ra-presentes-celular.json", import.meta.url), "utf8"));
const FRAME = { w: 1080, h: 1350 };
const planned = { w: S2.director.box.w * FRAME.w, h: S2.director.box.h * FRAME.h }; // 410,4 × 585,9
const aspect = planned.h / planned.w;
const BUTTON = S2.elements[1];
const plan = ({ essential = S2.director.essential, viewport = planned, elements = S2.elements, images = S2.images, region = S2.director.crop } = {}) =>
  L.planScreenInsert({ capture: S2.capture, viewport, region, essential: essentialOnCapture(essential, S2.words), words: S2.words, elements, images, purpose: S2.director.purpose });
const at = (w, extra = {}) => plan({ ...extra, viewport: { w, h: w * aspect } });
const inside = (box, crop) => box.x >= crop.x - 0.5 && box.y >= crop.y - 0.5 && box.x + box.w <= crop.x + crop.w + 0.5 && box.y + box.h <= crop.y + crop.h + 0.5;
const parts = (box, crop) => !inside(box, crop) && box.x < crop.x + crop.w && box.x + box.w > crop.x && box.y < crop.y + crop.h && box.y + box.h > crop.y;

test("largura mínima: o número devolvido passa na própria validação (antes: 439 informado, 439 reprovava)", () => {
  // O caso medido na homologação (densidade 1, sem o botão como controle — a leitura de antes da correção B).
  const capture = { ...S2.capture, devicePixelRatio: 1 };
  const run = (w) => L.planScreenInsert({ capture, viewport: { w, h: w * aspect }, region: S2.director.crop, essential: essentialOnCapture(S2.director.essential, S2.words), words: S2.words, elements: [S2.elements[0]], images: S2.images, purpose: S2.director.purpose });
  const first = run(planned.w);
  assert.equal(first.ok, false);
  assert.ok(first.minViewportWidth > 439, `${first.minViewportWidth}: 439 reprovava`);
  assert.equal(run(first.minViewportWidth).ok, true, `o mínimo ${first.minViewportWidth} tem de passar`);
  assert.equal(run(first.minViewportWidth - 1).ok, false, "e é o menor que passa");
  assert.match(first.reason, new RegExp(`≥ ${first.minViewportWidth} px`));
});

test("densidade real da S2 (2×): sem o botão como controle, o plano original passava cortando o pé do botão; com ele, não passa", () => {
  const before = plan({ elements: [S2.elements[0]] });
  assert.equal(before.ok, true, "o caminho de antes aprovava");
  assert.equal(parts(BUTTON, before.crop), true, `e partia o botão: ${JSON.stringify(before.crop)}`);
  const after = plan();
  assert.equal(after.ok, false);
});

test("largura mínima: propriedade em várias telas, essenciais e regiões da captura real", () => {
  const cases = [["Lista de presentes"], ["Adicionar à sacola"], ["Cota para o noivo não esquecer a aliança"], ["Lista de presentes", "Adicionar à sacola"]];
  let checked = 0;
  for (const essential of cases) for (let w = 160; w <= 640; w += 53) {
    const result = at(w, { essential });
    if (!result.minViewportWidth) continue;
    checked += 1;
    assert.equal(at(result.minViewportWidth, { essential }).ok, true, `${essential.join(" / ")} @${w}: mínimo ${result.minViewportWidth} não passa`);
    if (!result.ok) assert.ok(result.minViewportWidth > w, "reprovado pede tela MAIOR");
  }
  assert.ok(checked >= 10, `verificou ${checked}`);
});

test("plano original da RA-043: título + botão inteiro não cabem na proporção desenhada — diagnóstico exato, nenhuma largura", () => {
  const original = plan();
  assert.equal(original.ok, false);
  assert.equal(original.minViewportWidth, 0, "nenhuma tela maior resolve");
  assert.match(original.reason, /não cabe num trecho com a proporção da tela da peça/);
});

test("botão inteiro: essencial que é rótulo de um controle leva o controle todo ao trecho (nunca o pé cortado)", () => {
  const button = at(450, { essential: ["Adicionar à sacola"] });
  assert.equal(button.ok, true, button.reason);
  assert.equal(inside(BUTTON, button.crop), true, JSON.stringify(button.crop));
  for (const image of S2.images) assert.equal(parts(image, button.crop), false, "a foto do card não é partida");
  // Sem o botão na lista de controles (antes), o mesmo pedido cortava o pé do botão.
  const before = at(450, { essential: ["Adicionar à sacola"], elements: [S2.elements[0]] });
  assert.equal(before.ok, true);
  assert.equal(inside(BUTTON, before.crop) || !parts(BUTTON, before.crop), false, "a leitura antiga deixava o botão pela metade");
});

// ------------------------------------------------------------------ detectores (pixels)

const page = async (body, width = 780, height = 900) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#fafafa"/>${body}</svg>`;
  const { data, info } = await sharp(Buffer.from(svg)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, info };
};

test("botão largo: pílula de 83% da largura com rótulo de uma linha centrado é controle (wide); faixas e avisos não", async () => {
  const { data, info } = await page(`
    <rect x="66" y="700" width="647" height="88" rx="44" fill="#b86f7c"/><text x="390" y="755" font-size="28" font-family="sans-serif" font-weight="bold" fill="#ffffff" text-anchor="middle">Adicionar à sacola</text>
    <rect x="32" y="420" width="712" height="104" rx="40" fill="#e6e6e6"/><text x="64" y="462" font-size="24" font-family="sans-serif" fill="#333">Escolha quantos presentes quiser, coloque</text><text x="64" y="500" font-size="24" font-family="sans-serif" fill="#333">na sacola e pague tudo de uma vez.</text>
    <rect x="40" y="560" width="700" height="80" fill="#1f7a3a"/><text x="60" y="610" font-size="26" font-family="sans-serif" fill="#ffffff">Ofertas da semana</text>
    <rect x="0" y="0" width="780" height="100" fill="#0a0a0a"/><text x="390" y="60" font-size="26" font-family="sans-serif" fill="#ffffff" text-anchor="middle">Modo demonstração</text>`);
  const found = uiElements(data, info.width, info.height, { channels: info.channels });
  const wide = found.filter((item) => item.wide);
  assert.equal(wide.length, 1, JSON.stringify(found));
  assert.ok(Math.abs(wide[0].x - 66) <= 3 && Math.abs(wide[0].y - 700) <= 3 && Math.abs(wide[0].w - 647) <= 4 && Math.abs(wide[0].h - 88) <= 4, JSON.stringify(wide[0]));
  assert.equal(found.some((item) => item.y >= 410 && item.y <= 430), false, "aviso de duas linhas não é botão");
  assert.equal(found.some((item) => item.y >= 550 && item.y <= 570), false, "faixa com texto encostado na lateral não é botão");
});

test("botão estreito: comportamento de antes (sem marca wide)", async () => {
  const { data, info } = await page(`<rect x="120" y="300" width="260" height="56" rx="28" fill="#b46c79"/><text x="250" y="336" font-size="22" font-family="sans-serif" font-weight="bold" fill="#ffffff" text-anchor="middle">Ver lista de presentes</text>`, 800, 500);
  const found = uiElements(data, info.width, info.height, { channels: info.channels });
  assert.equal(found.length, 1);
  assert.equal(found[0].wide, undefined);
});

test("foto presa à linha fina do contorno do card é achada (antes: o card inteiro, vazio por dentro, era recusado)", () => {
  const W = 780, H = 900;
  const data = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
    const p = (y * W + x) * 3;
    let c = [250, 250, 250];
    const border = (x >= 32 && x <= 748 && (y === 200 || y === 820)) || ((x === 32 || x === 748) && y >= 200 && y <= 820);
    if (border) c = [222, 222, 222];
    else if (x > 32 && x < 748 && y > 200 && y < 520) { const t = (x - 32) / 716, u = (y - 200) / 320; c = [Math.round(80 + 140 * t + 30 * Math.sin(y / 7)), Math.round(60 + 110 * u + 25 * Math.cos(x / 9)), Math.round(90 + 60 * Math.sin((x + y) / 13))]; }
    else if (x > 60 && x < 500 && y > 560 && y < 760 && (y % 30) < 12 && (x % 13) < 8) c = [50, 50, 50];
    data[p] = c[0]; data[p + 1] = c[1]; data[p + 2] = c[2];
  }
  const found = imageRegions(data, W, H);
  assert.equal(found.length, 1, JSON.stringify(found));
  assert.ok(Math.abs(found[0].x - 32) <= 16 && Math.abs(found[0].y - 200) <= 16 && Math.abs(found[0].w - 716) <= 24 && Math.abs(found[0].h - 320) <= 24, JSON.stringify(found[0]));
});

test("leitura: controle largo só conta com o rótulo confirmado pelo OCR do recorte; estreito como antes", async () => {
  const ocr = async (file) => file.endsWith("controle-1.png") ? [{ word: "Adicionar", x: 600, y: 90, w: 300, h: 60 }] : file.endsWith("controle-2.png") ? [{ word: "|", x: 10, y: 10, w: 5, h: 40 }] : [];
  const layout = await captureLayout({ file: "/w/tela.png", ocr, elements: [
    { x: 66, y: 1348, w: 647, h: 88, wide: true, scale: 3, path: "/w/controle-1.png" },
    { x: 40, y: 560, w: 700, h: 80, wide: true, scale: 3, path: "/w/controle-2.png" },
    { x: 614, y: 16, w: 134, h: 68, scale: 3, path: "/w/controle-3.png" }] });
  assert.deepEqual(layout.elements, [{ x: 66, y: 1348, w: 647, h: 88 }, { x: 614, y: 16, w: 134, h: 68 }]);
  assert.equal(layout.words.filter((word) => word.control).length, 1);
});

const REAL = fileURLToPath(new URL("../artifacts/producao-raa-20261209/evidencias/S2-captura-ra-presentes-celular.jpg", import.meta.url));
test("S2 real: o botão \"Adicionar à sacola\" e a foto do card são achados nas posições reais", { skip: !existsSync(REAL) }, async () => {
  const { data, info } = await sharp(REAL).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const elements = uiElements(data, info.width, info.height, { channels: info.channels });
  assert.ok(elements.some((item) => item.wide && Math.abs(item.x - 66) <= 3 && Math.abs(item.y - 1348) <= 3 && Math.abs(item.w - 647) <= 4 && Math.abs(item.h - 88) <= 4), JSON.stringify(elements));
  const images = imageRegions(data, info.width, info.height, { channels: info.channels });
  assert.ok(images.some((item) => item.x <= 40 && item.y <= 648 && item.x + item.w >= 744 && item.y + item.h >= 1024), JSON.stringify(images));
});
