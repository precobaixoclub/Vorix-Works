#!/usr/bin/env node
/**
 * PROVA REAL do motor de vídeo antes da troca (deploy-video-engine.sh): roda na IMAGEM CANDIDATA, no servidor, sem IA,
 * sem rede nos contêineres e sem gerar locução nova.
 *  1) respace (ee26d044): reposiciona uma locução REAL (a referência aprovada da empresa) e confere a saída;
 *  2) ajuste determinístico de layout: uma composição sintética com uma "roleta" fora da área segura é renderizada no
 *     Chromium do worker; o planejador mede, grava lib/vorix/fit.ts e o kit aplica — os defeitos medidos precisam cair;
 *  3) (12/12/2026) APARELHO CORTADO: um celular parado que passa da borda de baixo — a sonda mede a moldura, o ajuste
 *     (só na refação pedida) traz o aparelho inteiro para o quadro; e a VERIFICAÇÃO do estúdio (check.mjs) roda no
 *     contêiner e responde o veredito (e "SEM MUDANÇA" quando o código não mudou).
 * Uso: node video-engine-smoke.mjs --image <img> --kit <kit novo> --fonts <pasta de fontes> --lib <lib nova> --voice <wav> --work <pasta>
 * Saída: uma linha JSON { ok, respace, fit }.
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, chownSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const arg = (k) => { const i = process.argv.indexOf(`--${k}`); if (i < 0 || !process.argv[i + 1]) throw new Error(`falta --${k}`); return process.argv[i + 1]; };
const IMAGE = arg("image"), KIT = resolve(arg("kit")), FONTS = resolve(arg("fonts")), LIB = resolve(arg("lib")), VOICE = resolve(arg("voice")), WORK = resolve(arg("work"));
const UID = 1000;
const own = (p) => { try { chownSync(p, UID, UID); } catch { /* fora do servidor */ } };
const lastJson = (t) => { try { return JSON.parse(String(t).trim().split("\n").filter((l) => l.startsWith("{")).at(-1) ?? "null"); } catch { return null; } };

/** Mesmo isolamento do piloto: sem rede, raiz só leitura, sem capacidades, usuário sem privilégio. */
function sandbox(name, mounts, args, { memory = "3g", env = {} } = {}) {
  const id = `vorix-sbx-prova-${name}-${Date.now()}`;
  const flags = ["run", "--rm", "--name", id, "--network", "none", "--read-only", "--tmpfs", "/tmp:rw,exec,size=2g", "--shm-size", "1g",
    "--cpus", "4", "--memory", memory, "--memory-swap", memory, "--pids-limit", "512", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
    "--user", `${UID}:${UID}`, "-e", "HOME=/tmp", ...Object.entries(env).flatMap(([k, v]) => ["-e", `${k}=${v}`]),
    ...mounts.flatMap((m) => ["-v", `${m.host}:${m.at}:${m.rw ? "rw" : "ro"}`]), "--entrypoint", "node", IMAGE, ...args];
  const r = spawnSync("timeout", ["900", "docker", ...flags], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  spawnSync("docker", ["rm", "-f", id], { encoding: "utf8" });
  return { result: lastJson(r.stdout), stderr: String(r.stderr ?? "").slice(-800) };
}

rmSync(WORK, { recursive: true, force: true });
mkdirSync(WORK, { recursive: true });
const report = { ok: false };
try {
  // 1) respace com áudio real
  const rd = join(WORK, "respace"), ro = join(rd, "out");
  mkdirSync(ro, { recursive: true }); own(ro);
  cpSync(VOICE, join(rd, "voice-in.wav"));
  writeFileSync(join(rd, "in.json"), JSON.stringify({ voice: "voice-in.wav", placements: [{ from: 0, to: 2.5, at: 0.3 }, { from: 2.5, to: 5, at: 3.6 }], total: 9 }));
  const rs = sandbox("respace", [{ host: join(rd, "in.json"), at: "/job/in.json" }, { host: join(rd, "voice-in.wav"), at: "/job/voice-in.wav" }, { host: ro, at: "/out", rw: true }], ["dist/interfaces/worker/programmatic-tools.js", "respace", "/job/in.json", "/out"]);
  report.respace = { ok: rs.result?.ok === true && existsSync(join(ro, "voice.wav")), ...(rs.result?.ok ? {} : { error: rs.result?.error ?? rs.stderr }) };

  // 2) ajuste de layout renderizado de verdade
  const kit = join(WORK, "kit"), out = join(WORK, "out");
  cpSync(join(KIT, "src"), join(kit, "src"), { recursive: true });
  cpSync(join(KIT, "render.mjs"), join(kit, "render.mjs"));
  mkdirSync(join(kit, "public", "fonts"), { recursive: true });
  for (const f of readdirSync(FONTS).filter((x) => x.endsWith(".ttf"))) cpSync(join(FONTS, f), join(kit, "public", "fonts", f));
  rmSync(join(kit, "src", "video"), { recursive: true, force: true });
  mkdirSync(join(kit, "src", "video"), { recursive: true });
  const label = (t, l, top) => `<div style={{ position: "absolute", left: ${l}, top: ${top}, width: 240, fontSize: 40, fontWeight: 700, color: "#ffffff" }}>${t}</div>`;
  writeFileSync(join(kit, "src", "video", "Video.tsx"), `import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
export const DURATION_IN_FRAMES = 60;
// Roleta de prova: ~1040 px, rótulos nas bordas caem na base, nas laterais e na coluna de botões.
export const Video: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: "#1d1d3a" }}>
      <div style={{ position: "absolute", left: 240, top: 260, width: 600, fontSize: 64, fontWeight: 800, color: "#ffffff", textAlign: "center" }}>QUANTO CUSTA?</div>
      <div style={{ position: "absolute", left: 20, top: 560, width: 1040, height: 1060, transform: \`rotate(\${f * 0.2}deg)\` }}>
        ${label("R$ 9,99", 400, 0)}
        ${label("R$ 39,90", 0, 520)}
        ${label("R$ 19,90", 800, 520)}
        ${label("R$ 4,99", 400, 1000)}
      </div>
    </AbsoluteFill>
  );
};
`);
  const lf = await import(pathToFileURL(join(LIB, "layout-fit.js")).href);
  const frames = lf.gridFrames(2).join(",");
  let renders = 0;
  const measure = async (fits) => {
    writeFileSync(join(kit, "src", "lib", "vorix", "fit.ts"), lf.fitModule(fits));
    rmSync(out, { recursive: true, force: true }); mkdirSync(out); own(out);
    renders += 1;
    const r = sandbox(`previa-${renders}`, [{ host: kit, at: "/kit" }, { host: out, at: "/out", rw: true }], ["/kit/render.mjs", "preview", frames], { memory: "5g", env: { RENDER_CONCURRENCY: "3" } });
    if (r.result?.ok !== true || !existsSync(join(out, "layout.json"))) throw new Error(`render da prova falhou: ${r.result?.error ?? r.stderr}`);
    return { layout: JSON.parse(readFileSync(join(out, "layout.json"), "utf8")) };
  };
  const pass = await lf.fitPass({ scenes: [{ start: 0, end: 2 }], fits: [], measure });
  report.fit = { applied: pass.applied, before: pass.before, after: pass.after, renders, fits: pass.fits, fixed: pass.fixed, unresolved: pass.unresolved };

  // 3) aparelho cortado pela borda (moldura medida pela sonda, ancorada pela imagem) + verificação do estúdio
  writeFileSync(join(kit, "public", "tela.svg"), `<svg xmlns="http://www.w3.org/2000/svg" width="540" height="1170"><rect width="540" height="1170" fill="#2bd67b"/></svg>`);
  writeFileSync(join(kit, "src", "video", "Video.tsx"), `import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
export const DURATION_IN_FRAMES = 60;
// Celular de prova: moldura 600×1300 a partir de y=900 — 30% passa da borda de baixo, parado.
export const Video: React.FC = () => (
  <AbsoluteFill style={{ background: "#101828" }}>
    <div style={{ position: "absolute", left: 120, top: 300, width: 840, fontSize: 64, fontWeight: 800, color: "#ffffff", textAlign: "center" }}>ACHOU?</div>
    <div style={{ position: "absolute", left: 240, top: 900, width: 600, height: 1300, borderRadius: 64, background: "#0b0b0b", padding: 30, boxSizing: "border-box" }}>
      <Img src={staticFile("tela.svg")} style={{ width: 540, height: 1240, borderRadius: 40, display: "block" }} />
    </div>
  </AbsoluteFill>
);
`);
  const before3 = renders;
  const device = await lf.fitPass({ scenes: [{ start: 0, end: 2 }], fits: [], media: true, measure });
  report.device = { applied: device.applied, before: device.before, after: device.after, renders: renders - before3, fixed: device.fixed, unresolved: device.unresolved };
  // Verificação objetiva do estúdio no contêiner (mesma imagem; a lib nova montada sobre a da imagem).
  if (existsSync(join(KIT, "check.mjs"))) {
    cpSync(join(KIT, "check.mjs"), join(kit, "check.mjs"));
    writeFileSync(join(kit, "check.json"), JSON.stringify({ frames: lf.gridFrames(2), scenes: [{ start: 0, end: 2 }], focus: [], baseline: device.before }));
    writeFileSync(join(kit, "src", "lib", "vorix", "fit.ts"), lf.fitModule([]));
    rmSync(out, { recursive: true, force: true }); mkdirSync(out); own(out);
    const libMount = [{ host: LIB, at: "/app/dist/application/video-editing/programmatic" }];
    const c1 = sandbox("verifica-1", [{ host: kit, at: "/kit" }, { host: out, at: "/out", rw: true }, ...libMount], ["/kit/check.mjs"], { memory: "5g", env: { RENDER_CONCURRENCY: "3" } });
    const c2 = sandbox("verifica-2", [{ host: kit, at: "/kit" }, { host: out, at: "/out", rw: true }, ...libMount], ["/kit/check.mjs"], { memory: "5g", env: { RENDER_CONCURRENCY: "3" } });
    report.check = { first: c1.result?.verdict ?? c1.stderr, defects: c1.result?.defects?.length ?? null, second: c2.result?.verdict ?? c2.stderr };
  }
  report.ok = report.respace.ok && pass.applied && pass.after < pass.before && device.applied && device.after < device.before
    && (!report.check || (["RESOLVIDO-TÉCNICO", "SEM REGRESSÃO", "DEFEITOS"].includes(report.check.first) && report.check.second === "SEM MUDANÇA"));
} catch (error) {
  report.error = String(error?.message ?? error).slice(0, 600);
} finally {
  rmSync(WORK, { recursive: true, force: true });
}
console.log(JSON.stringify(report));
process.exit(report.ok ? 0 : 1);
