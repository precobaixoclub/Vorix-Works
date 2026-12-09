// Executado DENTRO do contêiner isolado (imagem do worker, que tem o sharp): operações de imagem do estúdio de arte.
//   node /t/imgtool.mjs /w/ops.json   (caminhos relativos a /w)
// ops: jpeg | meta | thumb | fit45 (legado: recorte central/deslocado) | frame (enquadramento planejado) | attention | logo (aplica o logo OFICIAL exato num
// canto, com placa de contraste quando o fundo pede) | sheet (prancha da série) | crop | resize | trim | cutout (preparo de
// imagem do designer) → uma linha JSON { ok, results }.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
// sharp só na execução (o módulo é importável nos testes, que conferem a validação de caminho).
let sharp;
// Caminho SEMPRE relativo a /w (07/12/2026): sem absoluto, sem "..", sem caractere fora do seguro — o pedido vem de um
// designer (IA) e não pode ler nem gravar fora da pasta da operação.
export const safeRel = (p) => {
  const text = String(p ?? "");
  if (!text || text.startsWith("/") || text.includes("\\") || text.split("/").some((part) => !part || part === "." || part === ".." || !/^[\w.-]+$/.test(part))) throw new Error(`caminho recusado: ${text.slice(0, 80)}`);
  return text;
};
// Pasta base e origem do sharp: no contêiner /w e /app; fora dele (operador local da prova) pelo ambiente.
const BASE = process.env.IMGTOOL_BASE || "/w";
const at = (p) => `${BASE}/${safeRel(p)}`;
const W = 1080, H = 1350;

/**
 * TELA APAGADA DESENHADA PELO GERADOR (09/12/2026, RA-NOVA-2026-040): a peça completa pede uma tela preta e lisa e cola a
 * captura real nela — mas o gerador desenha o aparelho onde a cena pede, não no retângulo exato do Diretor. Acha a área
 * escura contínua com forma de tela (preenchimento alto, longe da borda do quadro, tamanho comparável ao planejado e na
 * ORIENTAÇÃO planejada) mais perto do planejado. Pura (luminância 1 canal) — testada. Sem tela compatível: found=false e o
 * motivo (a colagem não acontece; nenhuma tela genérica entra no lugar).
 */
export function locateScreen(gray, width, height, { box, orientation, thresholds = [48, 72], minFill = 0.8 } = {}) {
  const n = width * height;
  const plan = box ? { x: box.x * width, y: box.y * height, w: box.w * width, h: box.h * height } : { x: width * 0.3, y: height * 0.3, w: width * 0.4, h: height * 0.4 };
  const planArea = Math.max(1, plan.w * plan.h);
  const cx = plan.x + plan.w / 2, cy = plan.y + plan.h / 2;
  const shapeOf = (aspect) => (aspect < 0.9 ? "retrato" : aspect > 1.1 ? "paisagem" : "quadrada");
  let best;
  let closest;
  for (const dark of thresholds) {
    const label = new Uint8Array(n);
    const stack = new Int32Array(n);
    for (let start = 0; start < n; start += 1) {
      if (label[start] || gray[start] > dark) continue;
      let top = 0, area = 0, minX = width, minY = height, maxX = -1, maxY = -1;
      stack[top++] = start; label[start] = 1;
      while (top) {
        const p = stack[--top];
        area += 1;
        const x = p % width, y = (p - x) / width;
        if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (x > 0 && !label[p - 1] && gray[p - 1] <= dark) { label[p - 1] = 1; stack[top++] = p - 1; }
        if (x < width - 1 && !label[p + 1] && gray[p + 1] <= dark) { label[p + 1] = 1; stack[top++] = p + 1; }
        if (y > 0 && !label[p - width] && gray[p - width] <= dark) { label[p - width] = 1; stack[top++] = p - width; }
        if (y < height - 1 && !label[p + width] && gray[p + width] <= dark) { label[p + width] = 1; stack[top++] = p + width; }
      }
      if (area < n * 0.004) continue;
      const w = maxX - minX + 1, h = maxY - minY + 1, fill = area / (w * h), aspect = w / h, shape = shapeOf(aspect), size = (w * h) / planArea;
      const problems = [];
      if (minX === 0 || minY === 0 || maxX === width - 1 || maxY === height - 1) problems.push("encosta na borda do quadro");
      if (fill < minFill) problems.push(`preenchimento ${fill.toFixed(2)} (forma irregular, não uma tela lisa)`);
      if (orientation && shape !== orientation) problems.push(`orientação ${shape} (planejada ${orientation})`);
      if (size < 0.2 || size > 4) problems.push(`tamanho ${size.toFixed(2)}× o planejado`);
      const distance = Math.hypot(minX + w / 2 - cx, minY + h / 2 - cy);
      const item = { rect: { x: minX, y: minY, w, h }, fill: Math.round(fill * 1000) / 1000, orientation: shape, aspect: Math.round(aspect * 1000) / 1000, dark, distance, problems, corner: Math.max(0, w * h - area) };
      if (!problems.length) { if (!best || distance < best.distance) best = item; }
      else if (!closest || distance < closest.distance) closest = item;
    }
    if (best) break;
  }
  if (!best) {
    return { found: false, reason: closest ? `área escura mais próxima rejeitada: ${closest.problems.join("; ")} (${closest.rect.w}×${closest.rect.h} px em ${closest.rect.x},${closest.rect.y})` : "nenhuma área escura lisa com forma de tela na imagem gerada", ...(closest ? { nearest: { rect: closest.rect, fill: closest.fill, orientation: closest.orientation } } : {}) };
  }
  // 1 px a mais de cada lado cobre a borda suavizada. O raio é MEDIDO em cada canto (09/12/2026, RA-NOVA-2026-040c: deduzido
  // de toda a área que faltava ao retângulo — reflexo, câmera, degradê — deu 82 px numa tela de cantos retos e a captura
  // ficou "recortada e colada"): anda pela diagonal até a tela escura; num canto de raio R a diagonal vazia mede R·(1 − 1/√2).
  const r = best.rect;
  const rect = { x: Math.max(0, r.x - 1), y: Math.max(0, r.y - 1), w: Math.min(width, r.x + r.w + 1) - Math.max(0, r.x - 1), h: Math.min(height, r.y + r.h + 1) - Math.max(0, r.y - 1) };
  const limit = Math.floor(Math.min(r.w, r.h) * 0.2);
  const diagonal = (x0, y0, dx, dy) => { for (let k = 0; k <= limit; k += 1) { const x = x0 + dx * k, y = y0 + dy * k; if (gray[y * width + x] <= best.dark) return k; } return limit; };
  const corners = [diagonal(r.x, r.y, 1, 1), diagonal(r.x + r.w - 1, r.y, -1, 1), diagonal(r.x, r.y + r.h - 1, 1, -1), diagonal(r.x + r.w - 1, r.y + r.h - 1, -1, -1)].sort((a, b) => a - b);
  const empty = (corners[1] + corners[2]) / 2;
  const radius = empty <= 1 ? 0 : Math.round(Math.min(empty / (1 - Math.SQRT1_2), limit));
  return { found: true, rect, box: { x: rect.x / width, y: rect.y / height, w: rect.w / width, h: rect.h / height }, radius, fill: best.fill, orientation: best.orientation, aspect: best.aspect, dark: best.dark };
}

/**
 * CONTROLES DA INTERFACE REAL (09/12/2026, RA-NOVA-2026-040): botões, selos e campos são áreas de cor sólida com texto
 * dentro — o OCR muitas vezes não lê o texto claro sobre o botão, e o recorte da tela não pode partir um botão ao meio.
 * Acha as áreas de cor uniforme com forma de controle (retângulo cheio, proporção de botão, com rótulo dentro, cor
 * diferente do entorno). Pura (RGB cru) — testada. Caixas em px da captura.
 */
export function uiElements(rgb, width, height, { channels = 3, tolerance = 22, minW = 48, minH = 20 } = {}) {
  const n = width * height;
  const label = new Int32Array(n).fill(-1);
  const stack = new Int32Array(n);
  const found = [];
  const color = (p) => [rgb[p * channels], rgb[p * channels + 1], rgb[p * channels + 2]];
  const near = (p, c) => Math.abs(rgb[p * channels] - c[0]) + Math.abs(rgb[p * channels + 1] - c[1]) + Math.abs(rgb[p * channels + 2] - c[2]) <= tolerance;
  let id = 0;
  for (let start = 0; start < n; start += 1) {
    if (label[start] >= 0) continue;
    const seed = color(start);
    let top = 0, area = 0, minX = width, minY = height, maxX = -1, maxY = -1;
    stack[top++] = start; label[start] = id;
    while (top) {
      const p = stack[--top];
      area += 1;
      const x = p % width, y = (p - x) / width;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (x > 0 && label[p - 1] < 0 && near(p - 1, seed)) { label[p - 1] = id; stack[top++] = p - 1; }
      if (x < width - 1 && label[p + 1] < 0 && near(p + 1, seed)) { label[p + 1] = id; stack[top++] = p + 1; }
      if (y > 0 && label[p - width] < 0 && near(p - width, seed)) { label[p - width] = id; stack[top++] = p - width; }
      if (y < height - 1 && label[p + width] < 0 && near(p + width, seed)) { label[p + width] = id; stack[top++] = p + width; }
    }
    const w = maxX - minX + 1, h = maxY - minY + 1;
    const current = id;
    id += 1;
    // BOTÃO LARGO (09/12/2026, RA-NOVA-2026-043: "Adicionar à sacola" ocupa 83% da largura no celular e era descartado só
    // pela largura — o recorte cortava o pé dele). Largura deixou de excluir sozinha: acima de 60% da tela o controle precisa
    // da geometria e do aspecto de botão (faixa baixa, cor sólida, rótulo de UMA linha centrado e contrastado, longe das
    // bordas) — banner, faixa de aviso com parágrafo, cabeçalho e foto continuam fora.
    const wide = w > width * 0.6;
    if (w < minW || h < minH || h > height * 0.14 || w / h < 1.2 || w / h > 16) continue;
    if (wide && (w > width * 0.96 || w / h < 3)) continue;
    if (minX === 0 || minY === 0 || maxX === width - 1 || maxY === height - 1) continue;
    const fill = area / (w * h);
    // Rótulo dentro: pixels da caixa que não são da cor do controle (texto, ícone). Botão vazio ou mancha cheia de furos não serve.
    const inner = 1 - fill;
    if (fill < 0.55 || inner < 0.02 || inner > 0.45) continue;
    if (wide && fill < 0.8) continue;
    // Entorno (anel de 4 px fora da caixa) de outra cor: é um controle destacado, não um pedaço do fundo.
    let ring = 0, other = 0;
    for (let x = Math.max(0, minX - 4); x <= Math.min(width - 1, maxX + 4); x += 2) for (const y of [Math.max(0, minY - 4), Math.min(height - 1, maxY + 4)]) { ring += 1; if (!near(y * width + x, seed)) other += 1; }
    for (let y = Math.max(0, minY - 4); y <= Math.min(height - 1, maxY + 4); y += 2) for (const x of [Math.max(0, minX - 4), Math.min(width - 1, maxX + 4)]) { ring += 1; if (!near(y * width + x, seed)) other += 1; }
    if (!ring || other / ring < 0.85) continue;
    // A maior parte do miolo da caixa tem de ser desta área (não um contorno vazio em volta de outra coisa).
    let core = 0, own = 0;
    for (let y = minY + Math.floor(h * 0.15); y <= maxY - Math.floor(h * 0.15); y += 2) for (let x = minX + Math.floor(w * 0.05); x <= maxX - Math.floor(w * 0.05); x += 3) { core += 1; if (label[y * width + x] === current) own += 1; }
    if (!core || own / core < 0.5) continue;
    // O rótulo contrasta com a cor do controle (texto de verdade, não um degradê do fundo dentro da caixa).
    const lum = (p) => 0.2126 * rgb[p * channels] + 0.7152 * rgb[p * channels + 1] + 0.0722 * rgb[p * channels + 2];
    const seedLum = 0.2126 * seed[0] + 0.7152 * seed[1] + 0.0722 * seed[2];
    let marks = 0, strong = 0;
    for (let y = minY; y <= maxY; y += 1) for (let x = minX; x <= maxX; x += 1) { const p = y * width + x; if (label[p] === current) continue; marks += 1; if (Math.abs(lum(p) - seedLum) >= 70) strong += 1; }
    if (!marks || strong / marks < 0.25) continue;
    if (wide) {
      // Rótulo de botão: marcas fortes no miolo (fora dos cantos arredondados) formam UMA linha, mais baixa que o botão, e
      // ficam afastadas das duas laterais (rótulo centrado). Parágrafo em duas linhas, texto encostado na lateral = não é botão.
      // Cantos: só a curva de um canto arredondado (raio máximo = meia altura) é ignorada em cada linha — texto encostado na
      // lateral, nas linhas do meio, continua contando.
      const r = h / 2;
      const inset = (y) => { const dy = Math.min(y - minY, maxY - y); return dy >= r ? 0 : Math.ceil(r - Math.sqrt(r * r - (r - dy) ** 2)) + 1; };
      let lx0 = Infinity, lx1 = -Infinity, runs = 0, gap = Infinity, rowsWith = 0;
      for (let y = minY + 2; y <= maxY - 2; y += 1) {
        let hit = false;
        for (let x = minX + inset(y); x <= maxX - inset(y); x += 1) {
          const p = y * width + x;
          if (label[p] === current || Math.abs(lum(p) - seedLum) < 70) continue;
          hit = true; if (x < lx0) lx0 = x; if (x > lx1) lx1 = x;
        }
        if (hit) { if (gap > 2) runs += 1; gap = 0; rowsWith += 1; } else gap += 1;
      }
      if (runs !== 1 || rowsWith > h * 0.75 || lx1 < lx0) continue;
      if (lx0 - minX < w * 0.04 || maxX - lx1 < w * 0.04 || lx1 - lx0 > w * 0.85) continue;
    }
    found.push({ x: minX, y: minY, w, h, fill: Math.round(fill * 1000) / 1000, color: `#${seed.map((v) => v.toString(16).padStart(2, "0")).join("")}`, ...(wide ? { wide: true } : {}) });
  }
  // Controle dentro de outro (rótulo colorido dentro de um card): fica o de fora.
  return found.filter((a) => !found.some((b) => b !== a && b.x <= a.x && b.y <= a.y && b.x + b.w >= a.x + a.w && b.y + b.h >= a.y + a.h)).slice(0, 24);
}

/**
 * FOTOS E IMAGENS DA CAPTURA (09/12/2026, RA-040c: o trecho da tela passou pelo rosto do noivo — o recorte só protegia texto
 * e botões). Medido nas capturas reais: contar cores não separa (a foto tem muitas células lisas — pele, desfoque — e o
 * texto suavizado tem muitas cores). O que separa: (1) FUNDO = células lisas da cor dominante da página; (2) a foto é uma
 * área grande quase SEM fundo dentro (o texto tem vãos de fundo entre letras e linhas); (3) a luz VARIA entre as células
 * (card de cor lisa não é foto). Pura (RGB cru) — testada. Caixas em px da imagem.
 */
export function imageRegions(rgb, width, height, { channels = 3, cell = 8, minSide = 96, maxAspect = 4, minFill = 0.8, minSpread = 14 } = {}) {
  const cols = Math.floor(width / cell), rows = Math.floor(height / cell), n = cols * rows;
  if (!n) return [];
  const mean = new Float32Array(n * 3), lum = new Float32Array(n), flat = new Uint8Array(n);
  for (let cy = 0; cy < rows; cy += 1) for (let cx = 0; cx < cols; cx += 1) {
    let r = 0, g = 0, b = 0, lo = 255, hi = 0, count = 0;
    for (let y = cy * cell; y < (cy + 1) * cell; y += 1) for (let x = cx * cell; x < (cx + 1) * cell; x += 1) {
      const p = (y * width + x) * channels;
      const l = 0.2126 * rgb[p] + 0.7152 * rgb[p + 1] + 0.0722 * rgb[p + 2];
      r += rgb[p]; g += rgb[p + 1]; b += rgb[p + 2]; count += 1;
      if (l < lo) lo = l; if (l > hi) hi = l;
    }
    const i = cy * cols + cx;
    mean[i * 3] = r / count; mean[i * 3 + 1] = g / count; mean[i * 3 + 2] = b / count;
    lum[i] = 0.2126 * mean[i * 3] + 0.7152 * mean[i * 3 + 1] + 0.0722 * mean[i * 3 + 2];
    flat[i] = hi - lo < 10 ? 1 : 0;
  }
  // Cores de fundo: as cores lisas que cobrem ≥ 8% das células (a página pode ter mais de um fundo de seção).
  const tally = new Map();
  for (let i = 0; i < n; i += 1) if (flat[i]) { const key = ((mean[i * 3] >> 3) << 10) | ((mean[i * 3 + 1] >> 3) << 5) | (mean[i * 3 + 2] >> 3); tally.set(key, (tally.get(key) ?? 0) + 1); }
  const backgrounds = [...tally.entries()].filter(([, count]) => count >= n * 0.08).map(([key]) => [((key >> 10) & 31) * 8 + 4, ((key >> 5) & 31) * 8 + 4, (key & 31) * 8 + 4]);
  const isBackground = (i) => flat[i] && backgrounds.some((c) => Math.abs(mean[i * 3] - c[0]) + Math.abs(mean[i * 3 + 1] - c[1]) + Math.abs(mean[i * 3 + 2] - c[2]) <= 18);
  const content = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) content[i] = isBackground(i) ? 0 : 1;
  // Componentes conexos (4-vizinhos) das células marcadas em `mask`.
  const components = (mask) => {
    const seen = new Uint8Array(n), out = [];
    for (let start = 0; start < n; start += 1) {
      if (!mask[start] || seen[start]) continue;
      const stack = [start], members = [];
      seen[start] = 1;
      let minX = cols, minY = rows, maxX = -1, maxY = -1;
      while (stack.length) {
        const p = stack.pop();
        members.push(p);
        const x = p % cols, y = (p - x) / cols;
        if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
        for (const q of [x > 0 ? p - 1 : -1, x < cols - 1 ? p + 1 : -1, y > 0 ? p - cols : -1, y < rows - 1 ? p + cols : -1]) if (q >= 0 && mask[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
      }
      out.push({ members, minX, minY, maxX, maxY });
    }
    return out;
  };
  // Veredito de um componente: { photo } | { reason } (fill = células de `mask` dentro da caixa).
  const judge = ({ members, minX, minY, maxX, maxY }, mask) => {
    const bw = maxX - minX + 1, bh = maxY - minY + 1;
    // Faixa (cabeçalho, rodapé) e botão não são foto: lado mínimo e proporção de imagem.
    if (bw * cell < minSide || bh * cell < minSide || bw / bh > maxAspect || bh / bw > maxAspect) return { reason: "forma" };
    // Cheia: dentro da caixa, quase nada de fundo (conta as células da caixa, não só as do componente).
    let inside = 0;
    for (let y = minY; y <= maxY; y += 1) for (let x = minX; x <= maxX; x += 1) if (mask[y * cols + x]) inside += 1;
    const fill = inside / (bw * bh);
    if (fill < minFill) return { reason: "fill" };
    // Variação da luz no MIOLO (células com os 4 vizinhos no componente): a borda mistura fundo e conteúdo e faria um card
    // de cor lisa parecer foto.
    const own = new Set(members);
    const core = members.filter((i) => { const x = i % cols; return x > 0 && x < cols - 1 && own.has(i - 1) && own.has(i + 1) && own.has(i - cols) && own.has(i + cols); });
    const sample = core.length >= 4 ? core : members;
    const avg = sample.reduce((sum, i) => sum + lum[i], 0) / sample.length;
    const spread = Math.sqrt(sample.reduce((sum, i) => sum + (lum[i] - avg) ** 2, 0) / sample.length);
    if (spread < minSpread) return { reason: "spread" };
    return { photo: { x: minX * cell, y: minY * cell, w: bw * cell, h: bh * cell, fill: Math.round(fill * 1000) / 1000, spread: Math.round(spread) } };
  };
  const found = [];
  for (const component of components(content)) {
    const verdict = judge(component, content);
    if (verdict.photo) { found.push(verdict.photo); continue; }
    // FOTO PRESA AO CONTORNO (09/12/2026, RA-NOVA-2026-043: a foto do card de presente encostava na linha fina da borda do
    // card, que a ligava ao card inteiro — caixa grande, "vazia" por dentro — e a foto não era protegida). Só quando o
    // componente foi recusado por estar vazio: abertura morfológica (tira linhas de 1 célula) e cada parte é julgada de novo.
    if (verdict.reason !== "fill") continue;
    const inComponent = new Uint8Array(n);
    for (const i of component.members) inComponent[i] = 1;
    const solid = (i) => { const x = i % cols; return x > 0 && x < cols - 1 && inComponent[i - 1] && inComponent[i + 1] && inComponent[i - cols] && inComponent[i + cols]; };
    const eroded = new Uint8Array(n);
    for (const i of component.members) if (solid(i)) eroded[i] = 1;
    const opened = new Uint8Array(n);
    for (const i of component.members) { const x = i % cols; if (eroded[i] || (x > 0 && eroded[i - 1]) || (x < cols - 1 && eroded[i + 1]) || eroded[i - cols] || eroded[i + cols]) opened[i] = 1; }
    for (const part of components(opened)) { const again = judge(part, opened); if (again.photo) found.push(again.photo); }
  }
  return found.sort((a, b) => b.w * b.h - a.w * a.h).slice(0, 12);
}

/**
 * LOGO NO MELHOR LUGAR DA BORDA (09/12/2026, RA-NOVA-2026-040: o logo rosa entrou sobre flores e fita porque o canto só
 * fugia do texto). Candidatos ao longo das bordas de cima e de baixo, fora do texto e da tela colada; cada um medido no
 * fundo REAL: complexidade (amplitude de luminância + detalhe) e o pior contraste da melhor versão oficial (p10 e p90).
 * O canto do Diretor vale quando passa; senão o melhor lugar que passa; nenhum passa = o de melhor pontuação, com o
 * tratamento oficial do render (negativo/monocromático) e aviso. Pura — testada.
 */
export const LOGO_SPOT = { maxComplexity: 0.35, minContrast: 3, detailWeight: 4 };
export function logoSpots({ size, margin = 54, avoid = [], prefer, fixed, measure, contrastOf, width = W, height = H, pad = 16 }) {
  // Faixas de cima e de baixo (cantos, centro e pontos intermediários) e as laterais (meia altura) — sempre junto da borda.
  const left = margin, right = width - margin - size.w, top = margin, bottom = height - margin - size.h;
  const along = (f, span, s) => Math.round(f * span - s / 2);
  const places = [
    ...[["top", top], ["bottom", bottom]].flatMap(([v, y]) => [["left", left], ...[0.3, 0.5, 0.7].map((f) => [f === 0.5 ? "center" : `x${Math.round(f * 100)}`, along(f, width, size.w)]), ["right", right]].map(([h, x]) => ({ name: `${v}_${h}`, x, y }))),
    ...[["left", left], ["right", right]].flatMap(([h, x]) => [0.3, 0.45, 0.6, 0.75].map((f) => ({ name: `${h}_y${Math.round(f * 100)}`, x, y: along(f, height, size.h), side: true }))),
  ];
  const cornerName = (corner) => String(corner ?? "");
  const overlaps = (r, a) => r.x < a.x + a.w + pad && r.x + r.w + pad > a.x && r.y < a.y + a.h + pad && r.y + r.h + pad > a.y;
  const spots = [];
  for (const place of places) {
    const rect = { x: place.x, y: place.y, w: size.w, h: size.h };
    const spot = { name: place.name, rect, side: Boolean(place.side) };
    const blocked = avoid.find((a) => overlaps(rect, a));
    if (blocked) { spots.push({ ...spot, ok: false, reason: `sobre ${blocked.kind ?? "área protegida"}` }); continue; }
    const stats = measure(rect);
    const complexity = (stats.p90 - stats.p10) + LOGO_SPOT.detailWeight * stats.detail;
    const contrast = contrastOf(stats);
    const ok = complexity <= LOGO_SPOT.maxComplexity && contrast >= LOGO_SPOT.minContrast;
    spots.push({ ...spot, ok, complexity: Math.round(complexity * 1000) / 1000, contrast: Math.round(contrast * 100) / 100, mean: Math.round(stats.mean * 1000) / 1000,
      ...(ok ? {} : { reason: [complexity > LOGO_SPOT.maxComplexity ? `fundo carregado (${complexity.toFixed(2)})` : "", contrast < LOGO_SPOT.minContrast ? `contraste ${contrast.toFixed(2)}:1` : ""].filter(Boolean).join("; ") }) });
  }
  // Contraste e fundo calmo decidem; canto do Diretor e cantos em geral desempatam; lateral só quando vale claramente mais.
  const score = (s) => Math.min(s.contrast ?? 0, 7) - 8 * (s.complexity ?? 1) + (s.name === cornerName(prefer) ? 0.5 : 0) + (/^(top|bottom)_(left|right)$/.test(s.name) ? 0.3 : 0) - (s.side ? 0.6 : 0);
  const preferred = spots.find((s) => s.name === cornerName(prefer) && s.ok);
  const passing = spots.filter((s) => s.ok).sort((a, b) => score(b) - score(a));
  // Fundo calmo mas de tom parecido com a logo: o lugar serve, e o contraste vem do tratamento oficial do render
  // (negativo ou monocromático da própria logo) — a assinatura fica limpa, sem objeto atrás.
  const calm = spots.filter((s) => s.complexity !== undefined && s.complexity <= LOGO_SPOT.maxComplexity).sort((a, b) => score(b) - score(a));
  const measured = spots.filter((s) => s.complexity !== undefined).sort((a, b) => score(b) - score(a));
  // Posição FIXA da marca (configuração do workspace): vale sempre que não cobre texto nem a tela — a medição vira aviso.
  const brandFixed = fixed ? spots.find((s) => s.name === fixed && s.complexity !== undefined) : undefined;
  if (brandFixed) return { chosen: brandFixed, spots, passed: brandFixed.ok, calm: brandFixed.complexity <= LOGO_SPOT.maxComplexity, why: `posição fixa da marca (${fixed})${brandFixed.ok ? "" : ` — ${brandFixed.reason}`}` };
  const chosen = preferred ?? passing[0] ?? calm[0] ?? measured[0];
  const directorReason = spots.find((s) => s.name === cornerName(prefer))?.reason ?? "fora das bordas medidas";
  return { chosen, spots, passed: Boolean(chosen?.ok), calm: Boolean(chosen && chosen.complexity <= LOGO_SPOT.maxComplexity),
    why: preferred ? "canto do Diretor aprovado na medição" : passing[0] ? `canto do Diretor recusado (${directorReason}); melhor lugar medido`
      : calm[0] ? `canto do Diretor recusado (${directorReason}); fundo calmo com tom próximo da logo — contraste pelo tratamento oficial` : "nenhum lugar calmo: melhor pontuação, com tratamento oficial" };
}

/** Render (lógica oficial de logo do motor) importado dentro do contêiner: cópia em /tmp com node_modules do app. */
async function loadRender() {
  const src = process.env.IMGTOOL_RENDER;
  if (!src) throw new Error("logo automático sem o módulo de render montado");
  const { pathToFileURL } = await import("node:url");
  const modules = process.env.IMGTOOL_NODE_MODULES;
  if (!modules) return import(pathToFileURL(src).href);
  const { mkdtempSync, copyFileSync, symlinkSync } = await import("node:fs");
  const dir = mkdtempSync("/tmp/render-");
  copyFileSync(src, `${dir}/render.mjs`);
  symlinkSync(modules, `${dir}/node_modules`);
  return import(pathToFileURL(`${dir}/render.mjs`).href);
}

async function placeLogoAuto(o) {
  const R = await loadRender();
  const { data, info } = await sharp(at(o.in)).resize(W, H, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const raw = { data, info };
  const logos = [];
  for (const item of o.logos) logos.push(await R.prepareLogo({ data: (await sharp(at(item.file)).png().toBuffer()).toString("base64"), variant: item.variant ?? "PRIMARY", backgrounds: item.backgrounds ?? [] }));
  const main = logos.find((logo) => logo.variant === "PRIMARY") ?? logos[0];
  const width = o.width ?? 230, maxH = Math.round(width * 0.8);
  const size = { w: Math.round(Math.min(width, maxH * main.aspect)), h: Math.round(Math.min(maxH, width / main.aspect)) };
  const measure = (rect) => R.regionStats(raw.data, raw.info.channels, rect);
  // Pior caso da melhor versão oficial sobre o fundo: o tom mais claro E o mais escuro do lugar (p10 e p90).
  const contrastOf = (stats) => Math.max(...logos.map((logo) => Math.min(R.logoLegibility(logo, stats.p10), R.logoLegibility(logo, stats.p90))));
  let pick = logoSpots({ size, margin: o.margin ?? 54, avoid: o.avoid ?? [], prefer: o.corner, fixed: o.fixed, measure, contrastOf });
  // Nenhum lugar no tamanho padrão: a mesma logo oficial 20% menor (proporção intacta) cabe em vãos que a cena deixou.
  if (!pick.passed && !o.fixed) {
    const small = { w: Math.round(size.w * 0.8), h: Math.round(size.h * 0.8) };
    const retry = logoSpots({ size: small, margin: o.margin ?? 54, avoid: o.avoid ?? [], prefer: o.corner, measure, contrastOf });
    if (retry.passed || (retry.calm && !pick.calm)) pick = { ...retry, why: `${retry.why} (logo 20% menor: no tamanho padrão nenhum lugar ${pick.calm ? "passava" : "era calmo"})` };
  }
  const align = pick.chosen.name.endsWith("left") ? "left" : pick.chosen.name.endsWith("right") ? "right" : "center";
  const placed = await R.placeLogo({ raw, box: pick.chosen.rect, align, logos, logoConfig: o.logoConfig ?? {}, darkest: o.darkest ?? "#111111", lightest: o.lightest ?? "#FAFAFA" });
  await sharp(at(o.in)).composite(placed.layers).png().toFile(at(o.out));
  return { variant: o.logos[logos.indexOf(placed.chosen.logo)]?.file ?? o.logos[0].file, box: placed.rect, placement: { chosen: pick.chosen.name, passed: pick.passed, calm: pick.calm, why: pick.why, complexity: pick.chosen.complexity, contrast: pick.chosen.contrast, spots: pick.spots.map((s) => ({ name: s.name, ok: s.ok, ...(s.complexity !== undefined ? { complexity: s.complexity, contrast: s.contrast } : {}), ...(s.reason ? { reason: s.reason } : {}) })) }, treatment: placed.treatment, logoCheck: placed.logoCheck, warnings: [...placed.legibilityWarnings, ...placed.assetWarnings], lum: Math.round((pick.chosen.mean ?? 0) * 100) / 100 };
}

async function placeLogo(o) {
  if (o.placement === "auto") return placeLogoAuto(o);
  const base = sharp(at(o.in));
  const logos = o.logos; // [{ file, backgrounds: ["LIGHT"|"DARK"] }]
  const width = o.width ?? 220, margin = o.margin ?? 56;
  const corner = o.corner ?? "top_left";
  // Luminância do canto onde o logo entra: escolhe a versão oficial feita para esse fundo.
  const region = { left: corner.endsWith("left") ? margin : W - margin - width, top: corner.startsWith("top") ? margin : H - margin - Math.round(width * 0.6), width, height: Math.round(width * 0.6) };
  const stats = await sharp(at(o.in)).extract(region).stats();
  const lum = (0.2126 * stats.channels[0].mean + 0.7152 * stats.channels[1].mean + 0.0722 * stats.channels[2].mean) / 255;
  const want = lum > 0.5 ? "LIGHT" : "DARK";
  const chosen = logos.find((l) => (l.backgrounds ?? []).includes(want)) ?? logos[0];
  const logo = await sharp(at(chosen.file)).trim({ threshold: 8 }).resize({ width, height: Math.round(width * 0.8), fit: "inside" }).png().toBuffer();
  const meta = await sharp(logo).metadata();
  const left = corner.endsWith("left") ? margin : W - margin - meta.width;
  const top = corner.startsWith("top") ? margin : H - margin - meta.height;
  await base.composite([{ input: logo, left, top }]).png().toFile(at(o.out));
  return { variant: chosen.file, lum: Math.round(lum * 100) / 100, box: { x: left, y: top, w: meta.width, h: meta.height } };
}

// Remoção de fundo por limiar: pixels próximos da cor dos cantos (fundo liso de estúdio) viram transparência, com borda suave.
async function cutout(o) {
  const { data, info } = await sharp(at(o.in)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const px = (x, y) => (y * width + x) * 4;
  const corners = [px(0, 0), px(width - 1, 0), px(0, height - 1), px(width - 1, height - 1)];
  const bg = [0, 1, 2].map((c) => corners.reduce((sum, i) => sum + data[i + c], 0) / 4);
  const t = o.threshold ?? 28, soft = o.soft ?? 18;
  let cleared = 0;
  for (let i = 0; i < data.length; i += 4) {
    const d = Math.hypot(data[i] - bg[0], data[i + 1] - bg[1], data[i + 2] - bg[2]);
    const a = d <= t ? 0 : d >= t + soft ? 255 : Math.round(((d - t) / soft) * 255);
    if (a < data[i + 3]) { data[i + 3] = a; if (a === 0) cleared += 1; }
  }
  await sharp(data, { raw: { width, height, channels: 4 } }).png().toFile(at(o.out));
  return { background: bg.map(Math.round), cleared: Math.round((cleared / (width * height)) * 1000) / 1000 };
}

/**
 * DERIVAÇÃO COMPROVADA (07/12/2026, CMKV-020: o designer recortou a foto oficial P1 num arquivo novo e o Quality Gate não
 * reconheceu o produto). Localiza a imagem `a` DENTRO da foto oficial `s` (recorte na mesma escala, sem redimensionar,
 * recolorir nem editar) e confere pixel a pixel. Só "verified" quando a diferença média e a fração de pixels alterados
 * ficam nos limites — qualquer retoque, troca de cor, desenho ou ampliação falha e a imagem continua não sendo produto.
 * Buffers RGBA crus ({ data, width, height }).
 */
export const DERIVATION = { meanDiff: 0.012, changedLevel: 24, changedShare: 0.005, minSide: 48 };
export function locateCrop(a, s) {
  if (a.width > s.width || a.height > s.height) return { verified: false, reason: "maior que a foto oficial (ampliada ou de outra origem)" };
  if (Math.min(a.width, a.height) < DERIVATION.minSide) return { verified: false, reason: "pequena demais para conferir" };
  const k = Math.max(1, Math.min(8, Math.floor(Math.min(a.width, a.height) / 48)));
  const gray = (img) => { const n = img.width * img.height, g = new Float32Array(n); for (let i = 0; i < n; i += 1) g[i] = (img.data[i * 4] + img.data[i * 4 + 1] + img.data[i * 4 + 2]) / 3; return g; };
  const pool = (g, w, h) => {
    const pw = Math.floor(w / k), ph = Math.floor(h / k), out = new Float32Array(pw * ph);
    for (let y = 0; y < ph * k; y += 1) for (let x = 0; x < pw * k; x += 1) out[Math.floor(y / k) * pw + Math.floor(x / k)] += g[y * w + x];
    for (let i = 0; i < out.length; i += 1) out[i] /= k * k;
    return { g: out, w: pw, h: ph };
  };
  const ga = gray(a), gs = gray(s);
  const pa = pool(ga, a.width, a.height), ps = pool(gs, s.width, s.height);
  // 1) busca grossa na grade k×k (as 5 melhores posições)
  const best = [];
  const step = Math.max(1, Math.floor(Math.min(pa.w, pa.h) / 24));
  for (let oy = 0; oy + pa.h <= ps.h; oy += 1) for (let ox = 0; ox + pa.w <= ps.w; ox += 1) {
    let sum = 0, n = 0;
    for (let y = 0; y < pa.h; y += step) for (let x = 0; x < pa.w; x += step) { sum += Math.abs(pa.g[y * pa.w + x] - ps.g[(oy + y) * ps.w + ox + x]); n += 1; }
    const score = sum / n;
    if (best.length < 5 || score < best[best.length - 1].score) { best.push({ ox, oy, score }); best.sort((p, q) => p.score - q.score); if (best.length > 5) best.pop(); }
  }
  // 2) refinamento em resolução cheia (±k px em volta de cada candidata, pixels amostrados)
  const stride = Math.max(1, Math.floor(Math.min(a.width, a.height) / 96));
  let pick;
  for (const cand of best) for (let y0 = Math.max(0, cand.oy * k - k); y0 <= Math.min(s.height - a.height, cand.oy * k + k); y0 += 1) for (let x0 = Math.max(0, cand.ox * k - k); x0 <= Math.min(s.width - a.width, cand.ox * k + k); x0 += 1) {
    let sum = 0, n = 0;
    for (let y = 0; y < a.height; y += stride) for (let x = 0; x < a.width; x += stride) { sum += Math.abs(ga[y * a.width + x] - gs[(y0 + y) * s.width + x0 + x]); n += 1; }
    const score = sum / n;
    if (!pick || score < pick.score) pick = { x: x0, y: y0, score };
  }
  if (!pick) return { verified: false, reason: "sem posição candidata" };
  // 3) conferência completa: cada pixel, cada canal
  let total = 0, changed = 0;
  for (let y = 0; y < a.height; y += 1) for (let x = 0; x < a.width; x += 1) {
    const i = (y * a.width + x) * 4, j = ((pick.y + y) * s.width + pick.x + x) * 4;
    const d = [0, 1, 2].map((c) => Math.abs(a.data[i + c] - s.data[j + c]));
    total += d[0] + d[1] + d[2];
    if (Math.max(...d) > DERIVATION.changedLevel) changed += 1;
  }
  const pixels = a.width * a.height;
  const mean = Math.round((total / (pixels * 3 * 255)) * 10000) / 10000;
  const changedShare = Math.round((changed / pixels) * 10000) / 10000;
  const verified = mean <= DERIVATION.meanDiff && changedShare <= DERIVATION.changedShare;
  return { verified, region: { x: pick.x, y: pick.y, w: a.width, h: a.height }, mean, changedShare, ...(verified ? {} : { reason: `não é recorte fiel (diferença média ${mean}, pixels alterados ${Math.round(changedShare * 1000) / 10}%)` }) };
}

const isMain = Boolean(process.argv[1]) && import.meta.url.endsWith(`/${process.argv[1].replace(/^.*[\\/]/, "")}`);
if (isMain) try {
  sharp = createRequire(process.env.IMGTOOL_SHARP_FROM || "/app/package.json")("sharp");
  const ops = JSON.parse(readFileSync(process.argv[2], "utf8"));
  if (!Array.isArray(ops) || ops.length > 40) throw new Error("lista de operações inválida (máx. 40)");
  const results = [];
  for (const o of ops) {
    let extra = {};
    if (o.op === "jpeg") await sharp(at(o.in)).rotate().flatten({ background: "#ffffff" }).jpeg({ quality: o.quality ?? 92 }).toFile(at(o.out));
    if (o.op === "thumb") await sharp(at(o.in)).flatten({ background: "#808080" }).resize({ width: o.max ?? 768, height: o.max ?? 768, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toFile(at(o.out));
    if (o.op === "fit45" && typeof o.offset !== "number") await sharp(at(o.in)).resize(W, H, { fit: "cover", position: "centre" }).png().toFile(at(o.out));
    // Recorte 4:5 na posição que o MÉTODO escolheu (0 = topo, 1 = base) — ele sabe onde está a chamada.
    if (o.op === "fit45" && typeof o.offset === "number") {
      const m = await sharp(at(o.in)).metadata();
      const k = Math.max(W / m.width, H / m.height), rw = Math.round(m.width * k), rh = Math.round(m.height * k);
      const buf = await sharp(at(o.in)).resize(rw, rh).toBuffer();
      await sharp(buf).extract({ left: Math.round((rw - W) / 2), top: Math.round(o.offset * (rh - H)), width: W, height: H }).png().toFile(at(o.out));
    }
    if (o.op === "logo") extra = await placeLogo(o);
    // Controles da captura (botões, selos): caixas em px que o recorte da tela não pode partir. Só leitura.
    if (o.op === "ui_elements") {
      const m = await sharp(at(o.in)).metadata();
      // Leitura em até 1600 px de largura (rapidez); as caixas voltam à escala da captura.
      const k = Math.min(1, 1600 / m.width);
      const { data, info } = await sharp(at(o.in)).resize({ width: Math.round(m.width * k) }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const boxes = uiElements(data, info.width, info.height, { channels: info.channels }).map((b) => ({ x: Math.round(b.x / k), y: Math.round(b.y / k), w: Math.round(b.w / k), h: Math.round(b.h / k), color: b.color, ...(b.wide ? { wide: true } : {}) }));
      // Rótulo do controle para o OCR do piloto (uma linha, 3× ampliado, cinza normalizado): o texto claro sobre o botão
      // colorido não sai na leitura da página inteira.
      if (o.crops) for (const [index, b] of boxes.entries()) {
        const region = { left: b.x, top: b.y, width: Math.min(b.w, m.width - b.x), height: Math.min(b.h, m.height - b.y) };
        const file = `${o.crops}-${index + 1}.png`;
        await sharp(at(o.in)).extract(region).resize({ width: region.width * 3, kernel: "lanczos3" }).grayscale().normalise().png().toFile(at(file));
        b.file = file; b.scale = 3;
      }
      // Fotos/imagens da página (09/12/2026): o recorte da tela não as parte ao meio (ver imageRegions).
      const images = imageRegions(data, info.width, info.height, { channels: info.channels }).map((b) => ({ x: Math.round(b.x / k), y: Math.round(b.y / k), w: Math.round(b.w / k), h: Math.round(b.h / k) }));
      results.push({ file: o.in, width: m.width, height: m.height, elements: boxes, images });
      continue;
    }
    // Tela apagada desenhada pelo gerador, sem colar (a medida vem antes da colagem: o plano usa o tamanho real dela).
    if (o.op === "locate_screen") {
      const { data, info } = await sharp(at(o.in)).removeAlpha().greyscale().raw().toBuffer({ resolveWithObject: true });
      results.push({ file: o.in, width: info.width, height: info.height, snap: locateScreen(data, info.width, info.height, { box: o.box, orientation: o.orientation }) });
      continue;
    }
    // LEITURA DE TEXTO GRANDE (09/12/2026, prova CMKV-030): o OCR não lia o título de display sobre a foto. Variantes para o
    // Tesseract: a arte inteira ampliada em cinza com contraste normalizado, a mesma invertida (texto claro sobre escuro) e
    // faixas horizontais sobrepostas (regiões) ampliadas, normais e invertidas. Só leitura: a arte não muda.
    if (o.op === "ocrprep") {
      const m = await sharp(at(o.in)).metadata();
      const bands = Math.max(0, Math.min(6, o.bands ?? 4));
      const files = [];
      // regions (10/12/2026): de onde veio cada variante e em que escala — as caixas do OCR voltam às coordenadas da imagem
      // lida (enquadramento planejado e canto do logo pelo texto real).
      const regions = [];
      const variant = async (name, region, scale, invert) => {
        let img = sharp(at(o.in)).flatten({ background: "#ffffff" });
        if (region) img = img.extract(region);
        const width = Math.round((region?.width ?? m.width) * scale);
        img = img.resize({ width, kernel: "lanczos3" }).grayscale().normalise();
        if (invert) img = img.negate({ alpha: false });
        const out = `${o.out}-${name}.png`;
        await img.png().toFile(at(out));
        files.push(out);
        regions.push({ file: out, region: { left: region?.left ?? 0, top: region?.top ?? 0 }, scale: width / (region?.width ?? m.width) });
      };
      await variant("inteira", undefined, o.scale ?? 2, false);
      await variant("inteira-inv", undefined, o.scale ?? 2, true);
      const h = Math.round(m.height / Math.max(1, bands) * 1.5);
      for (let b = 0; b < bands; b += 1) {
        const top = Math.max(0, Math.min(m.height - h, Math.round(b * (m.height - h) / Math.max(1, bands - 1))));
        const region = { left: 0, top, width: m.width, height: Math.min(h, m.height - top) };
        await variant(`faixa${b + 1}`, region, o.bandScale ?? 2.5, false);
        await variant(`faixa${b + 1}-inv`, region, o.bandScale ?? 2.5, true);
      }
      results.push({ file: o.in, width: m.width, height: m.height, files, regions });
      continue;
    }
    // ENQUADRAMENTO PLANEJADO (10/12/2026, framing.mjs planFrame): redução para scaledW×scaledH e recorte no ponto calculado
    // pelo conteúdo (texto lido, áreas protegidas) — nunca o centro às cegas. mode "resize" = a origem já está na proporção.
    if (o.op === "frame") {
      const width = o.width ?? W, height = o.height ?? H;
      if (o.mode === "resize") await sharp(at(o.in)).resize(width, height, { fit: "fill", kernel: "lanczos3" }).png().toFile(at(o.out));
      else {
        const buf = await sharp(at(o.in)).resize(o.scaledW, o.scaledH, { kernel: "lanczos3" }).toBuffer();
        await sharp(buf).extract({ left: Math.max(0, Math.min(o.scaledW - width, o.left)), top: Math.max(0, Math.min(o.scaledH - height, o.top)), width, height }).png().toFile(at(o.out));
      }
      extra = { frame: { mode: o.mode, left: o.left ?? 0, top: o.top ?? 0, scaledW: o.scaledW ?? width, scaledH: o.scaledH ?? height } };
    }
    // PONTO DE ATENÇÃO (desempate do enquadramento): onde o recorte "cover" por atenção (pele, saturação, detalhe) cairia,
    // em fração do eixo cortado (0 = início, 1 = fim). Só leitura.
    if (o.op === "attention") {
      const m = await sharp(at(o.in)).metadata();
      const width = o.width ?? W, height = o.height ?? H;
      const k = Math.max(width / m.width, height / m.height), sw = Math.round(m.width * k), sh = Math.round(m.height * k);
      const { info } = await sharp(at(o.in)).resize(width, height, { fit: "cover", position: sharp.strategy.attention }).toBuffer({ resolveWithObject: true });
      const axisY = sh - height > sw - width;
      const excess = axisY ? sh - height : sw - width;
      const offset = Math.abs(axisY ? info.cropOffsetTop ?? 0 : info.cropOffsetLeft ?? 0);
      results.push({ file: o.in, width: m.width, height: m.height, prefer: excess > 0 ? Math.min(1, offset / excess) : 0.5 });
      continue;
    }
    // Prova comparativa (06/12/2026): ativo oficial colado EXATO num retângulo declarado pelo método (frações do quadro 4:5).
    if (o.op === "paste" && o.snap) {
      // Tela da orientação planejada localizada na imagem: cola ali; não achou = não cola (sem tela genérica no lugar).
      const { data, info } = await sharp(at(o.in)).removeAlpha().greyscale().raw().toBuffer({ resolveWithObject: true });
      const snap = locateScreen(data, info.width, info.height, { box: o.box, orientation: o.snap.orientation });
      if (snap.found) { o.box = snap.box; o.radius = snap.radius; }
      else { await sharp(at(o.in)).png().toFile(at(o.out)); extra = { snap }; }
      o.snapResult = snap;
    }
    if (o.op === "paste" && (!o.snap || o.snapResult?.found)) {
      const src = await sharp(at(o.src)).metadata();
      const c = o.crop ?? { x: 0, y: 0, w: 1, h: 1 };
      const region = { left: Math.round(c.x * src.width), top: Math.round(c.y * src.height), width: Math.max(8, Math.round(c.w * src.width)), height: Math.max(8, Math.round(c.h * src.height)) };
      region.width = Math.min(region.width, src.width - region.left); region.height = Math.min(region.height, src.height - region.top);
      const box = { left: Math.round(o.box.x * W), top: Math.round(o.box.y * H), width: Math.round(o.box.w * W), height: Math.round(o.box.h * H) };
      let piece = await sharp(at(o.src)).extract(region).resize(box.width, box.height, { fit: "cover", position: "top" }).png().toBuffer();
      const radius = Math.max(0, Math.round(o.radius ?? 0));
      if (radius) piece = await sharp(piece).composite([{ input: Buffer.from(`<svg width="${box.width}" height="${box.height}"><rect width="${box.width}" height="${box.height}" rx="${radius}" ry="${radius}"/></svg>`), blend: "dest-in" }]).png().toBuffer();
      await sharp(at(o.in)).composite([{ input: piece, left: box.left, top: box.top }]).png().toFile(at(o.out));
      extra = { box, crop: region, upscale: Math.round(Math.max(box.width / region.width, box.height / region.height) * 100) / 100, ...(o.snapResult ? { snap: o.snapResult } : {}) };
    }
    // Versão NEGATIVA (branca) do logo oficial, mesma forma e alfa — para fundo escuro, quando não há versão clara oficial.
    if (o.op === "negative") {
      const { width, height } = await sharp(at(o.in)).metadata();
      const alpha = await sharp(at(o.in)).ensureAlpha().extractChannel(3).raw().toBuffer();
      await sharp({ create: { width, height, channels: 3, background: "#ffffff" } }).joinChannel(alpha, { raw: { width, height, channels: 1 } }).png().toFile(at(o.out));
    }
    // Prancha de contato (inteira, sem cortar): materiais lado a lado, para o avaliador conferir fidelidade.
    if (o.op === "contact") {
      const cw = o.cell?.w ?? 480, ch = o.cell?.h ?? 360, n = o.ins.length, cols = Math.min(o.cols ?? 3, n), rows = Math.ceil(n / cols);
      await sharp({ create: { width: cols * (cw + 12) + 12, height: rows * (ch + 12) + 12, channels: 3, background: o.bg ?? "#d9d9d9" } })
        .composite(await Promise.all(o.ins.map(async (p, i) => ({ input: await sharp(at(p)).resize(cw, ch, { fit: "contain", background: o.bg ?? "#d9d9d9" }).toBuffer(), left: 12 + (i % cols) * (cw + 12), top: 12 + Math.floor(i / cols) * (ch + 12) }))))
        .jpeg({ quality: 85 }).toFile(at(o.out));
    }
    // Assinatura perceptual (dHash 64 bits) para detectar composições repetidas entre peças.
    if (o.op === "dhash") {
      const px = await sharp(at(o.in)).flatten({ background: "#ffffff" }).greyscale().resize(9, 8, { fit: "fill" }).raw().toBuffer();
      let bits = "";
      for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) bits += px[y * 9 + x] > px[y * 9 + x + 1] ? "1" : "0";
      extra = { dhash: BigInt(`0b${bits}`).toString(16).padStart(16, "0") };
    }
    if (o.op === "sheet") {
      const tw = 432, th = 540, n = o.ins.length, cols = Math.min(3, n), rows = Math.ceil(n / cols);
      await sharp({ create: { width: cols * (tw + 12) + 12, height: rows * (th + 12) + 12, channels: 3, background: "#ffffff" } })
        .composite(await Promise.all(o.ins.map(async (p, i) => ({ input: await sharp(at(p)).resize(tw, th, { fit: "cover" }).toBuffer(), left: 12 + (i % cols) * (tw + 12), top: 12 + Math.floor(i / cols) * (th + 12) }))))
        .jpeg({ quality: 82 }).toFile(at(o.out));
    }
    // Preparo de imagem do designer: recorte (px ou frações 0..1), redimensionamento, aparo da borda lisa e recorte de fundo.
    if (o.op === "crop") {
      const m = await sharp(at(o.in)).metadata();
      const r = o.region ?? {};
      const frac = [r.x, r.y, r.w, r.h].every((v) => typeof v === "number" && v >= 0 && v <= 1);
      const region = frac ? { left: Math.round(r.x * m.width), top: Math.round(r.y * m.height), width: Math.round(r.w * m.width), height: Math.round(r.h * m.height) } : { left: Math.round(r.x), top: Math.round(r.y), width: Math.round(r.w), height: Math.round(r.h) };
      region.left = Math.max(0, Math.min(m.width - 1, region.left)); region.top = Math.max(0, Math.min(m.height - 1, region.top));
      region.width = Math.max(1, Math.min(m.width - region.left, region.width)); region.height = Math.max(1, Math.min(m.height - region.top, region.height));
      await sharp(at(o.in)).extract(region).png().toFile(at(o.out));
      extra = { region };
    }
    if (o.op === "resize") await sharp(at(o.in)).resize({ width: Math.min(4096, o.width ?? undefined) || undefined, height: Math.min(4096, o.height ?? undefined) || undefined, fit: o.fit ?? "inside", withoutEnlargement: o.enlarge !== true }).png().toFile(at(o.out));
    if (o.op === "trim") await sharp(at(o.in)).trim({ threshold: o.threshold ?? 10 }).png().toFile(at(o.out));
    if (o.op === "cutout") extra = await cutout(o);
    // Comparação de duas imagens (reparo determinístico: o arquivo recusado é igual a uma derivação oficial do motor?):
    // tamanhos e diferença média dos pixels (0..1) numa grade 96×96 com a transparência sobre cinza médio.
    if (o.op === "compare") {
      const [ma, mb] = [await sharp(at(o.a)).metadata(), await sharp(at(o.b)).metadata()];
      const grid = (p) => sharp(at(p)).resize(96, 96, { fit: "fill" }).flatten({ background: "#808080" }).removeAlpha().raw().toBuffer();
      const [pa, pb] = [await grid(o.a), await grid(o.b)];
      let sum = 0;
      for (let i = 0; i < pa.length; i += 1) sum += Math.abs(pa[i] - pb[i]);
      extra = { a: { w: ma.width, h: ma.height }, b: { w: mb.width, h: mb.height }, sameSize: ma.width === mb.width && ma.height === mb.height, diff: Math.round((sum / pa.length / 255) * 10000) / 10000 };
      results.push({ file: o.a, ...extra });
      continue;
    }
    // Derivação comprovada (ver locateCrop): a imagem do designer é recorte exato de qual foto oficial, e onde.
    if (o.op === "derivation") {
      const load = async (p) => { const { data, info } = await sharp(at(p)).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data, width: info.width, height: info.height }; };
      const a = await load(o.a);
      let transparent = 0;
      for (let i = 3; i < a.data.length; i += 4) if (a.data[i] < 250) transparent += 1;
      // Recorte de fundo (transparência) não é comprovável pixel a pixel aqui: fica não verificado (segurança primeiro).
      if (transparent > a.width * a.height * 0.001) { results.push({ file: o.a, width: a.width, height: a.height, match: null, reason: "imagem com transparência (recorte de fundo não comprovável)" }); continue; }
      let match = null, reasons = [];
      for (const src of (o.sources ?? []).slice(0, 6)) {
        const found = locateCrop(a, await load(src));
        if (found.verified) { match = { source: src, region: found.region, mean: found.mean, changedShare: found.changedShare }; break; }
        reasons.push(`${src.split("/").pop()}: ${found.reason}`);
      }
      results.push({ file: o.a, width: a.width, height: a.height, match, ...(match ? {} : { reason: reasons.join("; ").slice(0, 300) }) });
      continue;
    }
    if (o.op === "jpeg" && o.size) await sharp(at(o.in)).rotate().flatten({ background: "#ffffff" }).resize(o.size.w, o.size.h, { fit: "cover" }).jpeg({ quality: o.quality ?? 92 }).toFile(at(o.out));
    const m = await sharp(at(o.out ?? o.in)).metadata();
    results.push({ file: o.out ?? o.in, width: m.width, height: m.height, ...extra });
  }
  console.log(JSON.stringify({ ok: true, results }));
} catch (error) {
  console.log(JSON.stringify({ ok: false, error: String(error?.message ?? error).slice(0, 400) }));
}
