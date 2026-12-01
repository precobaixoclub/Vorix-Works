// Mesma trilha (compositor Vorix, obra própria) e master −14 LUFS em todas as provas: comparação justa de áudio.
// Uso: node experiments/composicao-ia/add-music.mjs <video-mudo.mp4> <saida.mp4>
import { composeScoreFile } from "../../dist/infrastructure/video-editing/score-composer.js";
import { masterAudio } from "../../dist/infrastructure/video-editing/audio-master.js";
import { spawnSync } from "node:child_process";

const [input, output] = process.argv.slice(2);
const probe = spawnSync("ffmpeg", ["-i", input], { encoding: "utf8" }).stderr;
const m = probe.match(/Duration: (\d+):(\d+):([\d.]+)/);
const seconds = m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 9;
const music = `${output}.trilha.wav`;
const cuts = [0, seconds * 0.3, seconds * 0.6, seconds * 0.82];
await composeScoreFile(music, { bpm: 104, seconds, mood: "pop", seed: 11, tailSeconds: 0.3,
  sections: cuts.map((at, i) => ({ from: at, to: cuts[i + 1] ?? seconds, energy: i === 3 ? 0.85 : 0.5 + i * 0.1, kind: i === 0 ? "intro" : i === 3 ? "outro" : "body" })),
  events: [{ at: 0.02, kind: "hit", strength: 0.8 }, ...cuts.slice(1).map((at, i) => ({ at, kind: i === 2 ? "logo" : "whoosh", strength: 0.6 }))] });
const master = await masterAudio({ video: input, music, output });
console.log(JSON.stringify({ output, seconds: +seconds.toFixed(2), master }));
