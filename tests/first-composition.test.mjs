import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compositionIntent, designPackage, designerPrompt } from "../scripts/editorial/design-studio.mjs";

// 07/12/2026 — QUALIDADE DA 1ª COMPOSIÇÃO E RODADAS MECÂNICAS: cada teste reproduz um padrão medido nos rastros das 4
// produções reais de 07/12 (VWX-034, PBC-020, RAA-036, CMKV-020).

const VWX = "Fundo: superfície da marca escura, sem foto. tela real S1 em x 37–104%, y 25–89% (recorte); título em x 5–66%, y 5–24%; apoio em x 5–35%, y 27–44%; chamada em x 5–35%, y 82–90%; logo em x 5–24%, y 93–97%. Ponto focal: tela real. Sobreposições intencionais: glow/tela (Luz difusa roxa).";

test("intenção do Diretor chega ao designer como hierarquia, sem coordenadas (o designer copiava a geometria cega)", () => {
  const intent = compositionIntent(VWX);
  assert.ok(!/x \d+–\d+%/.test(intent), "nenhuma posição x/y");
  assert.match(intent, /tela real S1 \(~40% do quadro, sangrando à direita\) \(recorte\)/);
  assert.match(intent, /título \(~12% do quadro\)/);
  assert.match(intent, /Ponto focal: tela real\. Sobreposições intencionais: glow\/tela/);
  assert.match(compositionIntent("produto P1 em x -16–104%, y -3–78%"), /~78% do quadro, sangrando à esquerda e à direita e no topo/);
  assert.equal(compositionIntent(""), "");
  const pkg = designPackage({ contractText: "PAUTA", layoutIntent: VWX, copy: { headline: "Título" }, inventory: { logos: [], captures: [], products: [], generated: [], references: [] } });
  assert.match(pkg, /INTENÇÃO DO DIRETOR \(hierarquia e peso de cada elemento — ele planejou sem ver a arte; posição, escala exata, recorte, ritmo e grid são decisão SUA/);
  assert.ok(!pkg.includes("x 37–104%"));
});

test("designer: resposta só com Edit e comando fora da lista são desperdício anunciado no pedido", () => {
  const prompt = designerPrompt({ pkgText: "PACOTE", workdir: ".", render: "node render-local.mjs", tools: "Para preparar imagens: node imagem.mjs" });
  assert.match(prompt, /Uma resposta só com Edit \(sem render\) é uma resposta perdida/);
  assert.match(prompt, /Só rodam `node render-local\.mjs` e as ferramentas de imagem citadas acima; qualquer outro comando \(teste, espera, `node -e`, listagem\) é recusado/);
  assert.match(designerPrompt({ pkgText: "PACOTE", render: "node /kit/render.mjs" }), /Só rodam `node \/kit\/render\.mjs`; qualquer outro comando/);
});

test("texto cortado = o próprio texto sai da caixa que recorta (fundo com overflow hidden + sangria não acusa todos)", () => {
  const probe = readFileSync(new URL("../assets/art-kit/src/index.tsx", import.meta.url), "utf8");
  assert.ok(!/e\.scrollWidth > e\.clientWidth \+ 2 \|\| e\.scrollHeight > e\.clientHeight \+ 2\)\) \{ clipped = true/.test(probe), "regra antiga (qualquer transbordo do ancestral) removida");
  assert.match(probe, /const clipX = s\.overflowX !== "visible", clipY = s\.overflowY !== "visible";/);
  assert.match(probe, /if \(clipX && \(own\.x < c\.x - 2 \|\| own\.x \+ own\.w > c\.x \+ c\.w \+ 2\)\) clipped = true;/);
  assert.match(probe, /if \(clipY && \(own\.y < c\.y - 2 \|\| own\.y \+ own\.h > c\.y \+ c\.h \+ 2\)\) clipped = true;/);
  assert.match(probe, /s\.textOverflow === "ellipsis" && e\.scrollWidth > e\.clientWidth \+ 2/);
});

test("sobreposição de textos medida linha a linha: destaque que quebra de linha não é defeito; texto sobre texto continua", async () => {
  process.env.VORIX_ART_CHECKS_ONLY = "1";
  const { checkScreen } = await import("../assets/art-kit/render-art.mjs");
  const t = (text, box, lines) => ({ text, box, lines, fontSize: 40, clipped: false });
  // Medidas reais da PBC-023 r2 (parágrafo com "modelo exato" destacado): caixas-envelope se cruzam, linhas não.
  const inline = [
    t("Termo genérico mistura de tudo.", { x: 60, y: 1090, w: 560, h: 48 }, [{ x: 60, y: 1090, w: 560, h: 48 }]),
    t("Com o modelo exato", { x: 60, y: 1090, w: 960, h: 96 }, [{ x: 625, y: 1090, w: 395, h: 48 }, { x: 60, y: 1138, w: 40, h: 48 }]),
    t(", a comparação fica mais limpa.", { x: 60, y: 1090, w: 960, h: 96 }, [{ x: 1000, y: 1090, w: 20, h: 48 }, { x: 100, y: 1138, w: 420, h: 48 }]),
  ];
  assert.ok(!checkScreen({ texts: inline }, {}).problems.some((p) => /sobrepostos/.test(p)));
  const stacked = [t("Um texto por baixo", { x: 80, y: 200, w: 700, h: 72 }, [{ x: 80, y: 200, w: 700, h: 72 }]), t("Outro por cima", { x: 120, y: 215, w: 600, h: 72 }, [{ x: 120, y: 215, w: 600, h: 72 }])];
  assert.ok(checkScreen({ texts: stacked }, {}).problems.some((p) => /textos sobrepostos: "Um texto por baixo" × "Outro por cima"/.test(p)));
  // Medição antiga (sem linhas): a caixa continua valendo.
  assert.ok(checkScreen({ texts: stacked.map(({ lines, ...rest }) => rest) }, {}).problems.some((p) => /sobrepostos/.test(p)));
  const probe = (await import("node:fs")).readFileSync(new URL("../assets/art-kit/src/index.tsx", import.meta.url), "utf8");
  assert.match(probe, /lines: lineRects\.slice\(0, 12\)\.map\(rel\)/);
});
