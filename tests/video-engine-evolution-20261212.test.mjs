import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// EVOLUÇÃO DO MOTOR DE VÍDEO (12/12/2026): voz cortando dentro da frase (medida no áudio), mensagem do WhatsApp que não
// promete refação retida e espelho da pausa para a API.
const read = (p) => readFile(new URL(p, import.meta.url), "utf8");

// Palavras e silêncios REAIS da tomada da "Gola primeiro" (semente 51, sem referência de timbre).
const GOLA_WORDS = [["Antes", 0, 0.36], ["de", 0.36, 0.58], ["perguntar", 0.58, 1.16], ["o", 1.16, 1.26], ["preço,", 1.26, 1.66], ["olha", 2.04, 2.28], ["a", 2.28, 2.48], ["gola.", 2.48, 2.9], ["Veja", 3.24, 3.52], ["a", 3.52, 3.6], ["costura", 3.6, 3.94], ["de", 3.94, 4.06], ["perto.", 4.06, 4.42], ["Em", 4.68, 5], ["todas", 5, 5.36], ["as", 5.36, 5.66], ["cores.", 5.66, 5.92], ["Tecido", 6.44, 6.78], ["premium,", 6.78, 7.16], ["com", 7.16, 7.62], ["conforto", 7.62, 8.38], ["e", 8.38, 8.46], ["qualidade", 8.46, 8.94], ["pro", 8.94, 9.22], ["dia", 9.22, 9.48], ["a", 9.48, 9.56], ["dia.", 9.56, 9.8], ["E", 10.42, 10.48], ["o", 10.48, 10.54], ["preço", 10.54, 10.88], ["é", 10.88, 11.14], ["de", 11.14, 11.24], ["fábrica:", 11.24, 11.78], ["sessenta", 12.08, 12.36], ["reais", 12.36, 12.64], ["a", 12.64, 13.12], ["peça.", 13.12, 13.52], ["Levando", 13.92, 14.24], ["cinco", 14.24, 14.6], ["ou", 14.6, 14.74], ["mais,", 14.74, 15.06], ["sai", 15.3, 15.56], ["por", 15.56, 15.76], ["cinquenta", 15.76, 16.02], ["reais", 16.02, 16.28], ["cada.", 16.28, 16.8], ["Tecido", 17.34, 17.76], ["premium,", 17.76, 18.28], ["a", 18.28, 18.54], ["preço", 18.54, 18.9], ["de", 18.9, 19.08], ["fábrica.", 19.08, 19.64], ["Veja", 20, 20.36], ["os", 20.36, 20.46], ["modelos", 20.46, 20.88], ["pelo", 20.88, 21.06], ["link", 21.06, 21.32], ["na", 21.32, 21.48], ["bio.", 21.48, 21.7]].map(([word, start, end]) => ({ word, start, end }));
const GOLA_SILENCE = `[silencedetect @ 0x1] silence_start: 1.252396
[silencedetect @ 0x1] silence_end: 1.349021 | silence_duration: 0.096
silence_start: 1.855437
silence_end: 2.007437
silence_start: 2.904042
silence_end: 3.180187
silence_start: 4.511208
silence_end: 4.889312
silence_start: 5.067729
silence_end: 5.222854
silence_start: 6.145833
silence_end: 6.491125
silence_start: 7.29825
silence_end: 7.533625
silence_start: 8.310167
silence_end: 8.408958
silence_start: 9.885375
silence_end: 10.37825
silence_start: 11.847354
silence_end: 12.123104
silence_start: 13.549625
silence_end: 13.9385
silence_start: 15.128917
silence_end: 15.276875
silence_start: 17.008229
silence_end: 17.415146
silence_start: 18.374083
silence_end: 18.459354
silence_start: 18.556562
silence_end: 18.691167
silence_start: 19.685271
silence_end: 20.073125
silence_start: 21.805146
silence_end: 21.92`;

test("voz: quebras dentro da frase medidas no áudio — a tomada da Gola não é fluente; pausas de pontuação não contam", async () => {
  const { parseSilences, phraseBreaks, fluentTake, breakWeight, bestNaturalTake } = await import("../scripts/editorial/brand-voice.mjs");
  const silences = parseSilences(GOLA_SILENCE);
  assert.equal(silences.length, 17);
  const breaks = phraseBreaks(GOLA_WORDS, silences);
  assert.deepEqual(breaks.map((b) => b.between), ["o preço,", "Em todas", "conforto e", "a preço"]);
  assert.equal(fluentTake(breaks), false);
  assert.equal(breakWeight(breaks), 0.49);
  // Só pausas de pontuação (vírgula/ponto): fluente.
  const words = [{ word: "Olha", start: 0, end: 0.3 }, { word: "isso,", start: 0.3, end: 0.7 }, { word: "agora.", start: 1.0, end: 1.4 }, { word: "Vem", start: 1.9, end: 2.1 }, { word: "ver", start: 2.1, end: 2.4 }];
  assert.deepEqual(phraseBreaks(words, [{ start: 0.72, end: 0.98 }, { start: 1.42, end: 1.88 }]), []);
  assert.equal(fluentTake([]), true);
  assert.equal(fluentTake([{ seconds: 0.1 }]), true);
  assert.equal(fluentTake([{ seconds: 0.13 }]), false);
  // Entre tomadas com as mesmas palavras certas, fica a mais fluente.
  const pace = { syllablesPerSecond: 6.5, pauseShare: 0.12, tolerance: 0.12 };
  const a = { coverage: 1, extra: 0, seconds: 20, breaks, natural: null }, b = { coverage: 1, extra: 0, seconds: 21, breaks: [], natural: null };
  assert.equal(bestNaturalTake([a, b], pace), b);
});

test("voz: o host mede cada tomada, grava outra se a voz corta, e retém a locução que corta para avaliação", async () => {
  const host = await read("../scripts/editorial/programmatic-video-host.mjs");
  assert.match(host, /phraseBreaks\(speech\.words, silences\)/);
  assert.match(host, /fluentTake\(best\(\)\.breaks\)/);
  assert.match(host, /Math\.max\(3, Number\(process\.env\.VORIX_VOXCPM_TAKES/, "sem voz da empresa: até 3 tomadas");
  assert.match(host, /voz cortando dentro da frase/);
  const { bestTake, narrationHold, describeBreaks } = await import("../scripts/editorial/programmatic-video-host.mjs");
  const cut = [{ at: 5.07, seconds: 0.16, between: "Em todas" }];
  assert.equal(bestTake([{ coverage: 1, extra: 0, seconds: 20, breaks: cut }, { coverage: 1, extra: 0, seconds: 22, breaks: [] }]).seconds, 22);
  assert.match(narrationHold({ coverage: 1, extra: 0, breaks: cut }, undefined), /cortando dentro da frase.*Em todas/);
  assert.equal(narrationHold({ coverage: 1, extra: 0, breaks: [] }, undefined), null);
  assert.match(describeBreaks(undefined), /não medidas/);
});

test("WhatsApp: reprovação de vídeo com refação retida registra o motivo e não promete produção", async () => {
  const { approvalAckText } = await import("../dist/application/approvals/whatsapp-approval.js");
  const held = approvalAckText.redoHeldOnly("CMKV", "narração cortou");
  assert.match(held, /Registrei a reprovação e o motivo/);
  assert.match(held, /aguarda liberação/);
  assert.match(held, /narração cortou/);
  assert.doesNotMatch(held, /Vou refazer/);
  assert.doesNotMatch(approvalAckText.redoHeld("CMKV", "x"), /Vou refazer/);
  const service = await read("../src/application/approvals/whatsapp-approval-service.ts");
  assert.match(service, /redo\?\.queued && redo\.held \? approvalAckText\.redoHeldOnly/);
  assert.match(service, /redo\?\.queued && redo\.held \? approvalAckText\.redoHeld\(/);
  // Imagem/carrossel: caminho inalterado (held só vem para vídeo).
  const container = await read("../src/interfaces/api/di/container.ts");
  assert.match(container, /\(p\.source_artifacts->0->'payload' \? 'videoVersionId'\) and \(/);
  assert.match(container, /key='video_redo_pause'/);
  assert.match(container, /\{programmatic,concept,redo\}' = 'manual'/);
});

test("pausa espelhada: o executor de refação grava o estado para a API (o arquivo continua sendo a fonte)", async () => {
  const backend = await read("../scripts/editorial/codex-social-backend.mjs");
  assert.match(backend, /insert into editorial_runtime_flags \(key, value, updated_at\) values \('video_redo_pause'/);
  assert.match(backend, /if \(typeof request\.videoPause === "boolean"\) await mirrorVideoRedoPause\(request\.videoPause\)/);
  const migration = await read("../db/migrations/0225_editorial_runtime_flags.sql");
  assert.match(migration, /create table if not exists editorial_runtime_flags/);
});

test("rascunho: rótulo do modelo vem de quem produziu", async () => {
  const host = await read("../scripts/editorial/programmatic-video-host.mjs");
  assert.match(host, /model: result\.usage\.model \?\? AI_MODEL/);
});
