// Gravação REAL (alta resolução, 1080×2340) da página de um produto no site público do PBC, via screencast do
// Chromium: topo do produto → veredito/nota → gráfico do histórico. Em cada parada registra a posição MEDIDA (DOM)
// do veredito, da nota e do gráfico, em frações da tela — o motor aponta a câmera para elas. Navegador sempre fechado.
// Uso: node .gravar-produto-pbc.mjs <saida> <idDaOferta>
import { openBrowser } from "@remotion/renderer";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [out, id] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
let browser;
const kill = setTimeout(async () => { console.error("tempo-limite global"); await browser?.close({ silent: true }).catch(() => undefined); process.exit(2); }, 150000);
browser = await openBrowser("chrome", { chromiumOptions: { gl: "swangle" } });
const frames = [], marks = [];
const wait = (ms) => new Promise((d) => setTimeout(d, ms));
try {
  const page = await browser.newPage({ context: () => null, logLevel: "error", indent: false, pageIndex: 0, onBrowserLog: null, onLog: () => undefined });
  await page.setViewport({ width: 432, height: 936, deviceScaleFactor: 2.5, isMobile: true, hasTouch: true });
  await page.goto({ url: `https://precobaixoclub.com.br/geral/oferta/${id}/oferta`, timeout: 20000, options: { waitUntil: "load" } }).catch(() => undefined);
  await wait(5000);
  // Fecha o balão do canal, se aparecer (cobria os cards nas gravações antigas).
  await page.evaluate(() => { for (const el of document.querySelectorAll("button,[role=button]")) if (/fechar|×|close/i.test(el.getAttribute("aria-label") || el.textContent || "") && el.closest("[class*=toast],[class*=popup],[class*=balloon],[class*=bubble]")) el.click(); });
  const client = page._client();
  client.on("Page.screencastFrame", (event) => {
    const name = `f${String(frames.length).padStart(4, "0")}.jpg`;
    writeFileSync(join(out, name), Buffer.from(event.data, "base64"));
    frames.push({ name, t: event.metadata.timestamp });
    client.send("Page.screencastFrameAck", { sessionId: event.sessionId }).catch(() => undefined);
  });
  await client.send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: 1080, maxHeight: 2340, everyNthFrame: 1 });
  // Posição medida de um bloco que contém o texto (o menor bloco "de verdade" em volta dele), em frações da tela.
  const measure = () => page.evaluate(() => {
    const vw = window.innerWidth, vh = window.innerHeight;
    const block = (re, minH) => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (!re.test(node.textContent || "")) continue;
        let el = node.parentElement;
        while (el && el.getBoundingClientRect().height < minH) el = el.parentElement;
        if (!el) continue;
        const r = el.getBoundingClientRect();
        return { x: +(Math.max(0, r.left) / vw).toFixed(4), y: +(r.top / vh).toFixed(4), w: +(Math.min(vw, r.width) / vw).toFixed(4), h: +(r.height / vh).toFixed(4) };
      }
      return null;
    };
    return {
      verdict: block(/Bom momento para comprar|Pode esperar/i, 36),
      score: block(/Pre[çc]o Baixo Score/i, 36),
      chart: block(/Hist[óo]rico do melhor pre[çc]o|Hist[óo]rico de pre[çc]o/i, 220),
      title: block(/.{20,}/, 20) && (() => { const h = document.querySelector("h1"); if (!h) return null; const r = h.getBoundingClientRect(); return { x: +(r.left / vw).toFixed(4), y: +(r.top / vh).toFixed(4), w: +(r.width / vw).toFixed(4), h: +(r.height / vh).toFixed(4) }; })(),
      verdictText: (document.body.innerText.match(/(Bom momento para comprar|Pode esperar)[^\n]{0,80}/i) || [""])[0],
      scoreText: (document.body.innerText.match(/Score\s*\d+\/100/i) || [""])[0],
    };
  });
  const mark = async (label) => marks.push({ label, at: Date.now() / 1000, rects: await measure() });
  const scrollTo = async (re, ratio) => {
    const delta = await page.evaluate((src, ratio) => {
      const rx = new RegExp(src, "i");
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node; while ((node = walker.nextNode())) if (rx.test(node.textContent || "")) break;
      if (!node) return 0;
      const r = node.parentElement.getBoundingClientRect();
      return r.top - window.innerHeight * ratio;
    }, re, ratio);
    const steps = Math.max(1, Math.round(Math.abs(delta) / 16));
    for (let i = 0; i < steps; i += 1) { await page.evaluate((d) => window.scrollBy(0, d), delta / steps); await wait(28); }
  };
  await page.evaluate(() => window.scrollBy(0, 1)); await wait(300); await page.evaluate(() => window.scrollBy(0, -1));
  await mark("topo"); await wait(1800);
  await scrollTo("Bom momento para comprar|Pode esperar", 0.32);
  await wait(400); await mark("veredito"); await wait(2600);
  await scrollTo("Hist[óo]rico do melhor pre[çc]o|Hist[óo]rico de pre[çc]o", 0.2);
  await wait(400); await mark("grafico"); await wait(2800);
  await client.send("Page.stopScreencast").catch(() => undefined);
  await wait(300);
  const lines = ["ffconcat version 1.0"];
  frames.forEach((frame, i) => { lines.push(`file '${frame.name}'`); lines.push(`duration ${Math.max(0.02, ((frames[i + 1]?.t ?? frame.t + 0.5) - frame.t)).toFixed(3)}`); });
  lines.push(`file '${frames.at(-1)?.name}'`);
  writeFileSync(join(out, "frames.ffconcat"), lines.join("\n"));
  const t0 = frames[0]?.t ?? 0;
  const summary = { id, frames: frames.length, seconds: frames.length ? +(frames.at(-1).t - t0).toFixed(2) : 0, marks: marks.map((m) => ({ label: m.label, at: +(m.at - t0).toFixed(2), ...m.rects })) };
  writeFileSync(join(out, "marcas.json"), JSON.stringify(summary, null, 1));
  console.log(JSON.stringify(summary));
  await page.close();
} finally {
  await browser.close({ silent: true }).catch(() => undefined);
  clearTimeout(kill);
}
