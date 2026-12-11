// CAPTURA DE INTERFACE sob demanda do motor de vídeo (executado DENTRO do contêiner isolado do worker; ÚNICA etapa com
// rede, e só para o domínio do site da marca). Baseado em motion-graphics/record-site.mjs (mesma receita e medição).
//   node /kit/capture.mjs --probe <url> <dominio>        → 1 linha JSON: campos, botões, títulos e texto da página
//   node /kit/capture.mjs /out <receita.json> <dominio>  → /out/frames + captura.json + captura.mp4; 1 linha JSON { ok, ... }
// Navegador sempre fechado. Qualquer endereço fora do domínio permitido é recusado antes de abrir.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { openBrowser } from "/app/motion-graphics/node_modules/@remotion/renderer/dist/index.js";

const CHROME_ROOT = "/app/motion-graphics/node_modules/.remotion/chrome-headless-shell";
const browserExecutable = existsSync(CHROME_ROOT) ? readdirSync(CHROME_ROOT).map((v) => `${CHROME_ROOT}/${v}/linux64/chrome-headless-shell-linux64/chrome-headless-shell`).find((p) => existsSync(p)) : undefined;
const fail = (error) => { console.log(JSON.stringify({ ok: false, error: String(error).slice(0, 400) })); process.exit(1); };
const args = process.argv.slice(2);

// --shots <saída> <telas.json> <domínio>: FOTOS do site AO VIVO (Biblioteca da marca sempre com o layout atual).
// Cada tela: { file, url, form: "desktop"|"mobile", anchor?: texto para rolar até a seção, clipUntil?: texto onde a foto termina }.
if (args[0] === "--shots") {
  const [, outDir, listFile, domain] = args;
  const shots = JSON.parse(readFileSync(listFile, "utf8"));
  const ok = (u) => { try { const h = new URL(u).hostname.toLowerCase(); return Boolean(domain) && (h === domain || h.endsWith(`.${domain}`)); } catch { return false; } };
  for (const s of shots) if (!ok(s.url)) fail(`endereço fora do site da marca: ${s.url}`);
  if (!browserExecutable) fail("navegador do Remotion não encontrado na imagem");
  mkdirSync(outDir, { recursive: true });
  const killer = setTimeout(() => { console.error("tempo-limite global"); process.exit(2); }, 240000);
  const b = await openBrowser("chrome", { browserExecutable, chromiumOptions: { gl: "swangle" } });
  const results = [];
  const pause = (ms) => new Promise((d) => setTimeout(d, ms));
  try {
    for (const s of shots) {
      const page = await b.newPage({ context: () => null, logLevel: "error", indent: false, pageIndex: 0, onBrowserLog: null, onLog: () => undefined });
      try {
        const mobile = s.form === "mobile";
        await page.setViewport({ width: mobile ? 390 : 1280, height: mobile ? 844 : 800, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile });
        await page.goto({ url: s.url, timeout: 25000, options: { waitUntil: "load" } }).catch(() => undefined);
        await pause(4000);
        await page.evaluate(() => { for (const el of document.querySelectorAll("button,[role=button]")) if (/^(fechar|×|close|recusar publicidade|ok|entendi)$/i.test((el.getAttribute("aria-label") || el.textContent || "").trim())) try { el.click(); } catch {} });
        await pause(800);
        const box = await page.evaluate((anchor, clipUntil) => {
          const find = (text) => [...document.querySelectorAll("h1,h2,h3,h4,p,span,div,a,button")].filter((el) => el.children.length < 4 && (el.textContent || "").includes(text)).sort((a, b) => (a.textContent || "").length - (b.textContent || "").length)[0];
          let top = 0;
          if (anchor) { const el = find(anchor); if (el) { top = Math.max(0, el.getBoundingClientRect().top + window.scrollY - 90); window.scrollTo(0, top); } }
          let height = window.innerHeight;
          if (clipUntil) { const el = find(clipUntil); if (el) { let sec = el; while (sec.parentElement && sec.parentElement !== document.body && sec.tagName !== "SECTION") sec = sec.parentElement; height = Math.min(window.innerHeight, Math.floor(sec.getBoundingClientRect().top + window.scrollY - top)); } }
          return { height: Math.max(200, height), y: window.scrollY };
        }, s.anchor ?? null, s.clipUntil ?? null);
        await pause(1200);
        const client = page._client();
        const shot = await client.send("Page.captureScreenshot", { format: "jpeg", quality: 90, clip: { x: 0, y: box.y, width: mobile ? 390 : 1280, height: box.height, scale: 1 } });
        const data = shot.value?.data ?? shot.data;
        writeFileSync(join(outDir, s.file), Buffer.from(data, "base64"));
        results.push({ file: s.file, ok: true, height: box.height * 2 });
      } catch (error) {
        results.push({ file: s.file, ok: false, error: String(error).slice(0, 200) });
      } finally { await page.close().catch(() => undefined); }
    }
  } finally { clearTimeout(killer); await b.close({ silent: true }).catch(() => undefined); }
  console.log(JSON.stringify({ ok: true, results }));
  process.exit(0);
}

const probe = args[0] === "--probe";
const out = probe ? null : args[0];
const recipe = probe ? { url: args[1], steps: [{ action: "wait", ms: 4000 }] } : JSON.parse(readFileSync(args[1], "utf8"));
const allowed = String(args[2] ?? "").toLowerCase();
const inDomain = (u) => { try { const h = new URL(u).hostname.toLowerCase(); return Boolean(allowed) && (h === allowed || h.endsWith(`.${allowed}`)); } catch { return false; } };
if (!inDomain(recipe.url)) fail(`endereço fora do site da marca: ${recipe.url}`);
for (const s of recipe.steps ?? []) if (s.action === "goto" && !inDomain(s.url)) fail(`endereço fora do site da marca: ${s.url}`);
if (!browserExecutable) fail("navegador do Remotion não encontrado na imagem");
if (out) mkdirSync(out, { recursive: true });
let browser;
const kill = setTimeout(async () => { console.error("tempo-limite global"); await browser?.close({ silent: true }).catch(() => undefined); process.exit(2); }, Number(recipe.timeoutMs ?? 180000));
browser = await openBrowser("chrome", { browserExecutable, chromiumOptions: { gl: "swangle" } });
const frames = [], stops = [];
const wait = (ms) => new Promise((d) => setTimeout(d, ms));
try {
  const page = await browser.newPage({ context: () => null, logLevel: "error", indent: false, pageIndex: 0, onBrowserLog: null, onLog: () => undefined });
  const vp = recipe.viewport ?? { width: 432, height: 936, scale: 2.5 };
  await page.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: vp.scale, isMobile: true, hasTouch: true });
  await page.goto({ url: recipe.url, timeout: 25000, options: { waitUntil: "load" } }).catch(() => undefined);
  await wait(recipe.settleMs ?? 4500);
  // Balões/avisos que cobrem a interface.
  const dismiss = () => page.evaluate(() => { for (const el of document.querySelectorAll("button,[role=button]")) if (/^(fechar|×|close|aceitar|ok|entendi)$/i.test((el.getAttribute("aria-label") || el.textContent || "").trim())) try { el.click(); } catch {} });
  await dismiss();
  if (probe) {
    const info = await page.evaluate(() => ({
      title: document.title,
      inputs: [...document.querySelectorAll("input,textarea")].map((e) => ({ tag: e.tagName, type: e.type, name: e.name, id: e.id, placeholder: e.placeholder, aria: e.getAttribute("aria-label") })),
      buttons: [...document.querySelectorAll("button,a[role=button],[type=submit]")].slice(0, 40).map((e) => (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 50)).filter(Boolean),
      headings: [...document.querySelectorAll("h1,h2,h3")].slice(0, 30).map((e) => e.textContent.trim().slice(0, 80)),
      // Links do mesmo site (catálogo, categorias, páginas de produto): o Diretor sabe o que dá para abrir na gravação.
      links: (() => { const seen = new Set(); return [...document.querySelectorAll("a[href]")].map((a) => ({ href: a.href, text: (a.textContent || a.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 60) })).filter((l) => { try { const u = new URL(l.href); if (u.origin !== location.origin || !l.text || seen.has(u.pathname + u.search)) return false; seen.add(u.pathname + u.search); return true; } catch { return false; } }).slice(0, 25); })(),
      text: document.body.innerText.slice(0, 1500),
    }));
    console.log(JSON.stringify({ ok: true, ...info }));
  } else {
    const client = page._client();
    client.on("Page.screencastFrame", (event) => {
      const name = `f${String(frames.length).padStart(4, "0")}.jpg`;
      writeFileSync(join(out, name), Buffer.from(event.data, "base64"));
      frames.push({ name, t: event.metadata.timestamp });
      client.send("Page.screencastFrameAck", { sessionId: event.sessionId }).catch(() => undefined);
    });
    await client.send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: vp.width * vp.scale, maxHeight: vp.height * vp.scale, everyNthFrame: 1 });
    const t0 = Date.now() / 1000;
    // Elemento: o menor bloco "de verdade" em volta do texto (ou o seletor), em frações da tela visível.
    const measure = (elements) => page.evaluate((elements) => {
      const vw = window.innerWidth, vh = window.innerHeight;
      const rectOf = (el) => { const r = el.getBoundingClientRect(); return { x: +(Math.max(0, r.left) / vw).toFixed(4), y: +(r.top / vh).toFixed(4), w: +(Math.min(vw - Math.max(0, r.left), r.width) / vw).toFixed(4), h: +(r.height / vh).toFixed(4) }; };
      const found = {};
      for (const [name, spec] of Object.entries(elements)) {
        let el = null;
        if (spec.selector) el = document.querySelector(spec.selector);
        else {
          const re = new RegExp(spec.text, "i");
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          let node;
          while ((node = walker.nextNode())) {
            if (!re.test(node.textContent || "")) continue;
            const r0 = node.parentElement?.getBoundingClientRect();
            if (!r0 || r0.width < 2 || r0.height < 2 || r0.bottom < 0 || r0.top > vh) continue; // só o que está visível na tela
            el = node.parentElement;
            while (el && el.getBoundingClientRect().height < (spec.minH ?? 0)) el = el.parentElement;
            if (el && el.getBoundingClientRect().height > vh * 1.1) { el = null; continue; } // subiu até a página inteira
            break;
          }
        }
        if (!el) continue;
        const r = rectOf(el);
        if (r.y + r.h > 0 && r.y < 1 && r.w > 0 && r.h > 0) found[name] = r;
      }
      // Vocabulário automático de enquadramento: blocos visíveis relevantes, nomeados pelo tipo + texto curto.
      const slug = (t) => (t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 28);
      const seen = new Set(Object.keys(found));
      const auto = [];
      const consider = (el, kind) => {
        const r = el.getBoundingClientRect();
        if (r.width < vw * 0.18 || r.height < 24 || r.bottom < vh * 0.02 || r.top > vh * 0.98 || r.height > vh * 0.75) return;
        const vis = (Math.min(r.bottom, vh) - Math.max(r.top, 0)) / r.height;
        if (vis < 0.85) return;
        const text = (el.innerText || el.getAttribute("alt") || el.getAttribute("aria-label") || "").trim().split("\n").find((x) => x.trim().length > 2) || "";
        auto.push({ kind, text, r, area: r.width * r.height });
      };
      document.querySelectorAll("h1,h2,h3").forEach((el) => consider(el, "titulo"));
      document.querySelectorAll("img").forEach((el) => consider(el, "imagem"));
      document.querySelectorAll("button,a[role=button],[type=submit]").forEach((el) => consider(el, "botao"));
      document.querySelectorAll("article,li,section,div").forEach((el) => {
        const st = getComputedStyle(el);
        const boxed = (st.backgroundColor && st.backgroundColor !== "rgba(0, 0, 0, 0)") || parseFloat(st.borderTopWidth) > 0 || st.boxShadow !== "none";
        if (boxed && parseFloat(st.borderRadius) >= 6) consider(el, "cartao");
      });
      auto.sort((a, b) => b.area - a.area);
      let n = 0;
      for (const a of auto) {
        if (n >= 14) break;
        const box = { x: +(Math.max(0, a.r.left) / vw).toFixed(4), y: +(a.r.top / vh).toFixed(4), w: +(Math.min(vw - Math.max(0, a.r.left), a.r.width) / vw).toFixed(4), h: +(a.r.height / vh).toFixed(4) };
        if (Object.values(found).some((b) => Math.abs(b.x - box.x) < 0.02 && Math.abs(b.y - box.y) < 0.02 && Math.abs(b.w - box.w) < 0.03 && Math.abs(b.h - box.h) < 0.03)) continue;
        let name = `${a.kind}_${slug(a.text) || n + 1}`;
        while (seen.has(name)) name += "_";
        seen.add(name);
        found[name] = box;
        n += 1;
      }
      return found;
    }, elements);
    const locate = (step) => page.evaluate((step) => {
      let el = step.selector ? document.querySelector(step.selector) : null;
      if (!el && step.text) { const re = new RegExp(step.text, "i"); const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let node; while ((node = walker.nextNode())) if (re.test(node.textContent || "")) { el = node.parentElement; break; } }
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, x: r.left + r.width / 2, y: r.top + r.height / 2, vh: window.innerHeight };
    }, step);
    const actions = [];
    // Depois de clicar/navegar/enviar, espera o site terminar de carregar (sem "carregando…"/spinner), até 10 s.
    const settled = async (min) => { const busyFrom = Date.now() / 1000 - t0; await wait(min); let wasBusy = false; for (let i = 0; i < 40; i += 1) { const busy = await page.evaluate(() => /carregando|loading/i.test(document.body.innerText.slice(0, 20000)) || Boolean(document.querySelector("[aria-busy=true],.animate-spin,.skeleton,[class*=skeleton]"))).catch(() => false); if (!busy) break; wasBusy = true; await wait(250); } await wait(1300); void wasBusy; actions.push({ at: +(busyFrom - 0.2).toFixed(2), action: "loading", detail: `até ${(Date.now() / 1000 - t0).toFixed(2)} s`, until: +(Date.now() / 1000 - t0).toFixed(2) }); }; // a tela de carregamento ainda some com animação depois que o texto sai
    for (const step of recipe.steps) {
      if (step.action !== "wait" && step.action !== "mark") actions.push({ at: +(Date.now() / 1000 - t0).toFixed(2), action: step.action, detail: step.text ?? step.selector ?? step.url ?? step.key ?? String(step.px ?? "") });
      if (step.action === "wait") await wait(step.ms);
      else if (step.action === "goto") { await page.goto({ url: step.url, timeout: 25000, options: { waitUntil: "load" } }).catch(() => undefined); await settled(step.settleMs ?? 2000); await dismiss(); }
      else if (step.action === "mark") stops.push({ label: step.label, at: +(Date.now() / 1000 - t0).toFixed(2), elements: await measure(step.elements ?? {}) });
      else if (step.action === "scrollBy") { const n = Math.max(1, Math.round(Math.abs(step.px) / 16)); for (let i = 0; i < n; i += 1) { await page.evaluate((d) => window.scrollBy(0, d), step.px / n); await wait(28); } }
      else if (step.action === "scrollTo") {
        const at = await locate(step);
        if (!at) { console.error(`scrollTo: não achei ${step.text ?? step.selector}`); continue; }
        const delta = at.top - at.vh * (step.ratio ?? 0.3);
        const n = Math.max(1, Math.round(Math.abs(delta) / 16));
        for (let i = 0; i < n; i += 1) { await page.evaluate((d) => window.scrollBy(0, d), delta / n); await wait(28); }
      } else if (step.action === "type") {
        await page.evaluate((sel) => { const e = document.querySelector(sel); e?.focus(); e?.click?.(); }, step.selector);
        for (const ch of step.text) { await page.evaluate((sel, ch) => { const e = document.querySelector(sel); if (!e) return; const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), "value")?.set; set?.call(e, e.value + ch); e.dispatchEvent(new Event("input", { bubbles: true })); }, step.selector, ch); await wait(step.delayMs ?? 85); }
      } else if (step.action === "press") {
        await page.evaluate((sel, key) => { const e = sel ? document.querySelector(sel) : document.activeElement; const opts = { key, code: key, keyCode: key === "Enter" ? 13 : 0, which: key === "Enter" ? 13 : 0, bubbles: true }; e?.dispatchEvent(new KeyboardEvent("keydown", opts)); e?.dispatchEvent(new KeyboardEvent("keypress", opts)); e?.dispatchEvent(new KeyboardEvent("keyup", opts)); if (key === "Enter" && e?.form) e.form.requestSubmit?.(); }, step.selector ?? null, step.key);
        await settled(step.settleMs ?? 1500);
      } else if (step.action === "click") {
        const ok = await page.evaluate((step) => { let el = step.selector ? document.querySelector(step.selector) : null; if (!el && step.text) { const re = new RegExp(step.text, "i"); el = [...document.querySelectorAll("a,button,[role=button]")].find((e) => re.test(e.textContent || e.getAttribute("aria-label") || "")) ?? null; } if (!el) return false; el.click(); return true; }, step);
        if (!ok) console.error(`click: não achei ${step.text ?? step.selector}`);
        await settled(step.settleMs ?? 1500);
      }
    }
    await client.send("Page.stopScreencast").catch(() => undefined);
    await wait(300);
    const lines = ["ffconcat version 1.0"];
    frames.forEach((frame, i) => { lines.push(`file '${frame.name}'`); lines.push(`duration ${Math.max(0.02, ((frames[i + 1]?.t ?? frame.t + 0.5) - frame.t)).toFixed(3)}`); });
    lines.push(`file '${frames.at(-1)?.name}'`);
    writeFileSync(join(out, "frames.ffconcat"), lines.join("\n"));
    const first = frames[0]?.t ?? t0;
    const shift = +(first - t0).toFixed(2);
    const text = await page.evaluate(() => document.body.innerText.slice(0, 3000)).catch(() => "");
    const links = await page.evaluate(() => [...document.querySelectorAll("a[href]")].map((a) => ({ href: a.href, text: (a.textContent || a.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 90) })).filter((l) => l.text).slice(0, 160)).catch(() => []);
    const summary = { url: recipe.url, capturedAt: new Date().toISOString(), width: vp.width * vp.scale, height: vp.height * vp.scale, frames: frames.length, seconds: frames.length ? +(frames.at(-1).t - first).toFixed(2) : 0, stops: stops.map((s) => ({ ...s, at: +(s.at - shift).toFixed(2) })), actions: actions.map((a) => ({ ...a, at: +(a.at - shift).toFixed(2), ...(a.until ? { until: +(a.until - shift).toFixed(2) } : {}) })), text, links };
    writeFileSync(join(out, "captura.json"), JSON.stringify(summary, null, 1));
    // MP4 da captura (30 fps constantes, H.264): vira material "screen_recording" do vídeo, com as posições medidas.
    const enc = frames.length ? spawnSync("/opt/vorix/ffmpeg/ffmpeg", ["-y", "-hide_banner", "-f", "concat", "-safe", "0", "-i", join(out, "frames.ffconcat"), "-vf", "fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-movflags", "+faststart", join(out, "captura.mp4")], { encoding: "utf8", cwd: out }) : { status: 1, stderr: "nenhum quadro gravado" };
    console.log(JSON.stringify({ ok: enc.status === 0, ...summary, text: undefined, links: undefined, ...(enc.status === 0 ? {} : { error: String(enc.stderr).slice(-300) }) }));
  }
  await page.close();
} finally {
  await browser.close({ silent: true }).catch(() => undefined);
  clearTimeout(kill);
}
