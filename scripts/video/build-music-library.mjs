// Biblioteca musical ORIGINAL Vorix (F3): 10 climas compostos pelo compositor próprio (score-composer, código da
// Vorix, sem amostras de terceiros) → MP3 + catalog.json com licença. Determinística (sementes fixas).
//   npm run build && node scripts/video/build-music-library.mjs [pasta=assets/music-library]
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { composeScoreFile } from "../../dist/infrastructure/video-editing/score-composer.js";
import { runFfmpegCapture } from "../../dist/infrastructure/video-editing/ffmpeg-media-analysis.js";

const out = resolve(process.argv[2] ?? "assets/music-library");
const LICENSE = "Composição original Vorix (obra própria, gerada pelo compositor da Vorix, sem amostras de terceiros): uso comercial livre em anúncios e redes sociais (Instagram, Facebook, TikTok, YouTube), sem atribuição, para os clientes da Vorix.";
const SECONDS = 40;
// Cada clima: base de humor do compositor + andamento + suingue + curva de energia (seções).
const CLIMAS = [
  { id: "elegante-suave", title: "Elegante suave", mood: "elegant", bpm: 84, swing: 0, energy: [0.4, 0.5, 0.55, 0.6, 0.5] },
  { id: "elegante-luz", title: "Elegante com brilho", mood: "elegant", bpm: 96, swing: 0.04, energy: [0.5, 0.65, 0.75, 0.8, 0.6] },
  { id: "pop-alegre", title: "Pop alegre", mood: "pop", bpm: 120, swing: 0, energy: [0.6, 0.8, 0.9, 0.95, 0.7] },
  { id: "pop-groove", title: "Pop com groove", mood: "pop", bpm: 108, swing: 0.08, energy: [0.55, 0.75, 0.85, 0.9, 0.7] },
  { id: "pop-energia", title: "Energia de oferta", mood: "pop", bpm: 128, swing: 0, energy: [0.75, 0.9, 1, 1, 0.8] },
  { id: "cinema-tensao", title: "Cinema — tensão e revelação", mood: "cinematic", bpm: 92, swing: 0, energy: [0.4, 0.6, 0.85, 1, 0.7] },
  { id: "cinema-epico", title: "Cinema — épico", mood: "cinematic", bpm: 100, swing: 0, energy: [0.6, 0.8, 0.95, 1, 0.85] },
  { id: "tech-pulso", title: "Tecnologia — pulso", mood: "pop", bpm: 112, swing: 0.02, energy: [0.5, 0.7, 0.8, 0.85, 0.65] },
  { id: "calmo-confianca", title: "Calmo e confiante", mood: "elegant", bpm: 76, swing: 0, energy: [0.35, 0.45, 0.5, 0.55, 0.45] },
  { id: "celebracao", title: "Celebração", mood: "pop", bpm: 124, swing: 0.06, energy: [0.7, 0.85, 0.95, 1, 0.9] },
];

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const tracks = [];
for (const [i, c] of CLIMAS.entries()) {
  const n = c.energy.length, span = SECONDS / n;
  const sections = c.energy.map((energy, k) => ({ from: k * span, to: (k + 1) * span, energy, kind: k === 0 ? "intro" : k === n - 1 ? "outro" : "body" }));
  const events = [{ at: 0.02, kind: "hit", strength: 0.7 }, ...sections.slice(1).map((s) => ({ at: s.from, kind: "switch", strength: 0.4 }))];
  const wav = join(out, `${c.id}.wav`);
  await composeScoreFile(wav, { bpm: c.bpm, seconds: SECONDS, mood: c.mood, sections, events, tailSeconds: 0.6, seed: 101 + i * 17, swing: c.swing });
  const mp3 = `${c.id}.mp3`;
  const r = await runFfmpegCapture(["-y", "-i", wav, "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "48000", "-c:a", "libmp3lame", "-b:a", "192k", join(out, mp3)], { timeoutMs: 120_000 });
  if (r.exitCode !== 0) throw new Error(`mp3 ${c.id}: ${r.stderr.slice(-300)}`);
  await rm(wav, { force: true });
  tracks.push({ id: c.id, title: c.title, mood: c.mood, bpm: c.bpm, seconds: SECONDS, file: mp3, preview: mp3, license: LICENSE });
  console.error(`ok ${c.id}`);
}
await writeFile(join(out, "catalog.json"), JSON.stringify({ version: 1, generatedBy: "scripts/video/build-music-library.mjs", tracks }, null, 1));
await writeFile(join(out, "LICENSE.txt"), `${LICENSE}\n\nThird-party libraries (Pixabay Music, Free Music Archive, YouTube Audio Library) are NOT included: platform licenses with redistribution to clients require legal review.\n`);
console.log(JSON.stringify({ ok: true, tracks: tracks.length, out }));
