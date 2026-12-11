import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// 11/12/2026: AJUSTE DETERMINÍSTICO de layout (sem IA). Na PBC-029 duas rodadas de IA (~US$ 2) só acharam o tamanho da roleta.
const P = "../dist/application/video-editing/programmatic";
const item = (text, p, x, y, w, h, fs = 40, extra = {}) => ({ text, p, x, y, w, h, fs, o: 1, vis: 1, ...extra });
// Roleta de ~1010 px centrada em y=1110: rótulos nas bordas caem na base (y > 1574) e nas laterais.
const wheelSample = (t) => ({ t, items: [
  item("R$ 9,99", "0.1.0.0", 420, 560, 240, 60), item("R$ 39,90", "0.1.0.1", 20, 1080, 240, 60),
  item("R$ 19,90", "0.1.0.2", 820, 1080, 240, 60), item("R$ 4,99", "0.1.0.3", 420, 1560, 240, 60),
  item("QUANTO CUSTA?", "0.0.0", 240, 260, 600, 90, 64),
] });

test("roleta fora da área segura: o GRUPO inteiro é reduzido/deslocado para dentro, texto ≥ mínimo", async () => {
  const { planLayoutFit, zoneOfBox, SAFE_RECT } = await import(`${P}/layout-fit.js`);
  const layout = [0, 0.5, 1, 1.5].map(wheelSample);
  const plan = planLayoutFit(layout, [{ start: 0, end: 2 }]);
  assert.equal(plan.unresolved.length, 0, plan.unresolved.join("; "));
  const fit = plan.fits.find((f) => f.kind === "geometry");
  assert.ok(fit, "ajuste geométrico planejado");
  assert.equal(fit.depth, 3, "ancestral comum = a roleta (0.1.0), não o quadro");
  assert.ok(fit.scale < 1 && fit.scale * 40 >= 28, `escala ${fit.scale} mantém a fonte ≥ 28 px`);
  // Caixa da roleta depois do ajuste (p' = s·(p − c) + c + d) fica inteira na área segura e longe do título.
  const U = { x: 20, y: 560, w: 1040, h: 1060 };
  const nx = fit.scale * (U.x - fit.cx) + fit.cx + fit.dx, ny = fit.scale * (U.y - fit.cy) + fit.cy + fit.dy;
  const box = { x: nx, y: ny, w: U.w * fit.scale, h: U.h * fit.scale };
  assert.equal(zoneOfBox(box), null);
  assert.ok(box.y >= 350, "não cobre o título (y 260–350)");
  assert.ok(box.y + box.h <= SAFE_RECT.y1 + 6);
});

test("texto pequeno sobe para o corpo recomendado quando cabe; impossível vira diagnóstico", async () => {
  const { planLayoutFit } = await import(`${P}/layout-fit.js`);
  const small = [0, 0.5].map((t) => ({ t, items: [item("oferta relâmpago", "0.2.0", 400, 900, 200, 30, 24), item("hoje", "0.2.1", 400, 940, 100, 30, 24)] }));
  const plan = planLayoutFit(small, [{ start: 0, end: 1 }]);
  const fit = plan.fits[0];
  assert.equal(fit.kind, "geometry");
  assert.ok(fit.scale * 24 >= 36 - 0.01, `escala ${fit.scale}: 24 px → ${(fit.scale * 24).toFixed(1)} px`);
  // Bloco enorme com fonte mínima: não cabe com 28 px → diagnóstico, nenhum ajuste.
  const huge = [0, 0.5].map((t) => ({ t, items: [item("A", "0.3.0", 0, 0, 1080, 1900, 20), item("texto longo", "0.3.1", 0, 100, 1080, 40, 20)] }));
  const p2 = planLayoutFit(huge, [{ start: 0, end: 1 }]);
  assert.equal(p2.fits.length, 0);
  assert.match(p2.unresolved.join(" "), /não cabe na área segura/);
});

test("texto solto na raiz não é ajustado (nunca escala o quadro inteiro)", async () => {
  const { planLayoutFit } = await import(`${P}/layout-fit.js`);
  const layout = [0, 0.5].map((t) => ({ t, items: [item("rodapé", "0", 300, 1800, 400, 60)] }));
  const plan = planLayoutFit(layout, [{ start: 0, end: 1 }]);
  assert.equal(plan.fits.length, 0);
  assert.match(plan.unresolved[0], /raiz da composição/);
});

test("contraste baixo sobre bloco sólido: troca para a cor com contraste ≥ 4,5:1", async () => {
  const { planLayoutFit, contrastRatio } = await import(`${P}/layout-fit.js`);
  assert.equal(contrastRatio("rgb(255, 255, 255)", "#000"), 21);
  const layout = [0, 0.5].map((t) => ({ t, items: [item("A SUA?", "0.1.0", 400, 900, 280, 90, 64, { color: "rgb(40, 40, 60)", z: 10 })], blocks: [{ x: 0, y: 0, w: 1080, h: 1920, o: 1, z: 2, color: "rgb(20, 20, 40)" }] }));
  const plan = planLayoutFit(layout, [{ start: 0, end: 1 }]);
  const c = plan.fits.find((f) => f.kind === "contrast");
  assert.ok(c); assert.equal(c.color, "rgb(255, 255, 255)");
  // Foto por cima do bloco = fundo desconhecido: não mexe.
  const photo = layout.map((s) => ({ ...s, imgs: [{ src: "x.jpg", x: 0, y: 0, w: 1080, h: 1920, o: 1, z: 5 }] }));
  assert.equal(planLayoutFit(photo, [{ start: 0, end: 1 }]).fits.length, 0);
});

test("rodada de ajuste: fica só se reduzir os defeitos; no máximo 2 renders; nunca IA", async () => {
  const { fitPass, gridFrames } = await import(`${P}/layout-fit.js`);
  assert.deepEqual(gridFrames(2), [8, 23, 38, 53]);
  assert.ok(gridFrames(40).length <= 40);
  const bad = { layout: [0, 0.5, 1, 1.5].map(wheelSample) };
  const good = { layout: [0, 0.5].map((t) => ({ t, items: [item("ok", "0.1", 400, 900, 200, 60)] })) };
  let calls = 0;
  const r = await fitPass({ scenes: [{ start: 0, end: 2 }], fits: [], measure: async (f) => { calls += 1; return f.length ? good : bad; } });
  assert.equal(r.applied, true); assert.equal(r.renders, 2); assert.equal(calls, 2); assert.equal(r.after, 0);
  const worse = await fitPass({ scenes: [{ start: 0, end: 2 }], fits: [], measure: async () => bad });
  assert.equal(worse.applied, false); assert.equal(worse.fits.length, 0);
  assert.match(worse.unresolved[0], /não reduziu/);
  const clean = await fitPass({ scenes: [{ start: 0, end: 1 }], fits: [], measure: async () => good });
  assert.equal(clean.renders, 1); assert.equal(clean.applied, false);
});

test("módulo do kit e raiz: ajustes gravados a cada render e aplicados por scale/translate", async () => {
  const { fitModule } = await import(`${P}/layout-fit.js`);
  assert.match(fitModule([]), /export const FITS: readonly Fit\[\] = \[\];/);
  const kit = readFileSync(new URL("../assets/video-kit/src/index.tsx", import.meta.url), "utf8");
  assert.match(kit, /import \{ FITS \} from "\.\/lib\/vorix\/fit"/);
  assert.match(kit, /el\.style\.scale = String\(a\.S\)/);
  assert.match(kit, /p: pathOf\(el, host\)/);
  const host = readFileSync(new URL("../scripts/editorial/programmatic-video-host.mjs", import.meta.url), "utf8");
  assert.match(host, /writeFile\(join\(dirs\.kit, "src", "lib", "vorix", "fit\.ts"\), fitModule\(fits\)\)/);
});

test("refação: defeito medido de layout = só ajuste, sem IA; sem solução = diagnóstico sem gastar IA", async () => {
  const { classifyRedo, planRedo, redoProgrammaticVideo } = await import(`${P}/programmatic-redo.js`);
  const c = classifyRedo("a roleta ficou fora da área segura e o texto pequeno na cena 3", 5);
  assert.deepEqual(c.targets.sort(), ["fit", "scene"]);
  assert.equal(planRedo(c).fitOnly, true);
  assert.equal(planRedo(classifyRedo("troque o título da cena 2 e o texto está fora do quadro", 5)).aiEdit, true, "pedido misto continua com a IA");
  assert.deepEqual(classifyRedo("refaça a cena 2", 5).targets, ["scene"], "regra antiga intacta");
  const files = [{ path: "src/video/Video.tsx", content: "export const DURATION_IN_FRAMES = 60; export const Video = () => null;" }];
  const prev = { files, copy: { hook: "h", cta: "c", scenes: [{ headline: "a", voice: "" }] }, seconds: 2, sceneTimes: [{ scene: 1, start: 0, end: 2 }] };
  const brief = { seconds: 2, brand: { name: "X", tone: "", palette: {} }, facts: [] };
  let asked = 0, finals = 0;
  const bad = { layout: [0, 0.5, 1, 1.5].map(wheelSample) };
  const good = { layout: [0, 0.5].map((t) => ({ t, items: [item("ok", "0.1", 400, 900, 200, 60)] })) };
  let current = [];
  const ports = {
    ask: async () => { asked += 1; throw new Error("não deveria chamar IA"); },
    setFits: (f) => { current = f; },
    renderPreview: async () => ({ ok: true, sheet: "s.jpg", ...(current.length ? good : bad) }),
    renderFinal: async () => { finals += 1; return { ok: true, video: `v${finals}.mp4`, ...(current.length ? good : bad) }; },
  };
  const r = await redoProgrammaticVideo({ brief, reason: "texto fora da área segura", prev }, ports);
  assert.equal(r.ok, true, r.ok ? "" : r.blocked.reason);
  assert.equal(asked, 0); assert.equal(finals, 1, "render completo só depois da verificação");
  assert.ok(r.fits.length > 0);
  // Prévia já sem defeito: nada a ajustar → diagnóstico, sem IA e sem render completo.
  const none = await redoProgrammaticVideo({ brief, reason: "contraste baixo", prev }, { ...ports, renderPreview: async () => ({ ok: true, sheet: "s.jpg", ...good }) });
  assert.equal(none.ok, false); assert.equal(none.blocked.stage, "ajuste"); assert.match(none.blocked.reason, /Nenhuma chamada de IA/);
});
