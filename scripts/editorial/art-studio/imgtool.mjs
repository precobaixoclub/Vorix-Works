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
  // 1 px a mais de cada lado cobre a borda suavizada; o raio vem dos cantos que faltam ao retângulo (canto arredondado).
  const r = best.rect;
  const rect = { x: Math.max(0, r.x - 1), y: Math.max(0, r.y - 1), w: Math.min(width, r.x + r.w + 1) - Math.max(0, r.x - 1), h: Math.min(height, r.y + r.h + 1) - Math.max(0, r.y - 1) };
  const radius = Math.round(Math.min(Math.sqrt(best.corner / (4 - Math.PI)), Math.min(r.w, r.h) * 0.2));
  return { found: true, rect, box: { x: rect.x / width, y: rect.y / height, w: rect.w / width, h: rect.h / height }, radius, fill: best.fill, orientation: best.orientation, aspect: best.aspect, dark: best.dark };
}

async function placeLogo(o) {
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
