// HOMOLOGAÇÃO PONTA A PONTA, ISOLADA (sem banco real, sem rede, sem WhatsApp): fila → worker (fechamento real com
// FFmpeg + biblioteca original) → versão → refação por motivo (versão FILHA com o próprio render) → aprovação SIMULADA
// pelas mesmas travas do agendamento (status, QG, formato, hash). Também: render de outra empresa recusado.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync } from "node:fs";
import { copyFile, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { InMemoryVideoProjectRepository } from "../dist/infrastructure/storage/in-memory-video-project-repository.js";
import { processNextVideoVersion } from "../dist/application/video-editing/process-video-version.js";
import { VideoProjectsService } from "../dist/application/video-editing/video-projects.service.js";
import { VIDEO_EDIT_DRAFT_SCHEMA_VERSION } from "../dist/application/ai-gateway/schemas/video-edit-draft.v1.js";
import { probeMedia, analyzeVideo, runFfmpegCapture } from "../dist/infrastructure/video-editing/ffmpeg-media-analysis.js";
import { buildProgrammaticFinishDeps } from "../dist/infrastructure/video-editing/programmatic-finish-deps.js";
import { videoBrandStyle } from "../dist/application/video-editing/brand-style.js";
import { redoDraft } from "../scripts/editorial/programmatic-video-host.mjs";

const A = { tenantId: "tenant-a", workspaceId: "ws-a" };
const MUSIC = new URL("../assets/music-library/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const words = [{ word: "Compare", start: 0.3, end: 0.8 }, { word: "antes", start: 0.8, end: 1.2 }, { word: "de", start: 1.2, end: 1.3 }, { word: "comprar", start: 1.3, end: 1.9 }];

/** Mesmas travas do `video_schedule` (backend do piloto), sem publicar e sem WhatsApp. */
function simulatedApproval(version, bytes, sha256) {
  const problems = [];
  if (version.status !== "ready_for_review" || version.gate?.status !== "ready_for_review") problems.push("não passou no controle de qualidade");
  if (!version.plan || version.plan.aspect !== "9:16" || version.plan.durationSeconds < 5 || version.plan.durationSeconds > 90) problems.push("fora do formato do Reels");
  if (createHash("sha256").update(bytes).digest("hex") !== sha256) problems.push("o vídeo mudou depois da revisão");
  return { approvedTechnically: problems.length === 0, commercialApproval: "pendente (pessoa, WhatsApp)", problems };
}

test("homologação: fila → worker → versão → refação (versão filha) → aprovação simulada; render de outra empresa recusado", { timeout: 300_000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), "vorix-e2e-"));
  try {
    const bucket = join(root, "bucket");
    mkdirSync(join(bucket, "tenant-a", "ws-a"), { recursive: true });
    // Render isolado simulado: vídeo 1080×1920 com movimento + locução crua (tom) como faixa — o mesmo formato do pacote.
    const render = join(bucket, "tenant-a", "ws-a", "programmatic-aaaaaaaaaaaaaaaaaaaaaaaa.mp4");
    assert.equal((await runFfmpegCapture(["-y", "-f", "lavfi", "-i", "testsrc2=s=1080x1920:d=8:r=30", "-f", "lavfi", "-i", "sine=f=200:d=8,volume='if(lt(mod(t,1),0.6),0.8,0)':eval=frame", "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", render], { timeoutMs: 120_000 })).exitCode, 0);
    const programmatic = { v: 1, seconds: 8, audio: { narration: true, voice: "pf_dora", music: { mode: "library", trackId: "pop-energia" } }, narration: { script: "Compare antes de comprar", seconds: 2, words, coverage: 1, voice: "pf_dora" },
      transitions: { dips: [], measured: true }, copy: { hook: "h", cta: "c", scenes: [] }, code: [{ path: "src/video/Video.tsx", content: "export const Video = () => null;" }], fullCopy: { hook: "h", cta: "c", scenes: [] }, brief: { x: 1 }, sources: [] };
    const draft = { schemaVersion: VIDEO_EDIT_DRAFT_SCHEMA_VERSION, strategy: "programmatic", rationale: "r", scenes: [], captions: false, music: "present", logo: "none", warnings: [], usage: { calls: 3, inputTokens: 63000, cachedInputTokens: 30000, outputTokens: 9000, aiMs: 1, model: "gpt-6.2-sol" }, programmatic };
    const repository = new InMemoryVideoProjectRepository();
    const now = new Date().toISOString();
    await repository.createProject({ id: "p1", ...A, title: "Pauta", mode: "images_ad", aspect: "9:16", settings: { targetDurationSeconds: 8, editing: "dinamico", transitions: "moderadas", captions: false, music: true, origin: { kind: "editorial_pilot", ideaId: "i1" } }, materials: [{ id: "M1", objectKey: "tenant-a/ws-a/programmatic-aaaaaaaaaaaaaaaaaaaaaaaa.mp4", kind: "video", role: "generated_motion", label: "composição programática", contentType: "video/mp4" }], transcripts: {}, createdBy: "u1", createdAt: now, updatedAt: now },
      { id: "v1", projectId: "p1", ...A, number: 1, request: "Pauta", status: "queued", progress: 0, warnings: [], attempts: 0, maxAttempts: 2, cancelRequested: false, createdAt: now, updatedAt: now, draft });
    const deps = {
      repository,
      planner: { create: async () => { throw new Error("caminho antigo chamado"); }, revise: async () => { throw new Error("caminho antigo chamado"); } },
      executor: { execute: async () => { throw new Error("executor antigo chamado"); } },
      workerId: "w1", leaseMs: 30_000, workDir: join(root, "versions"),
      downloadObject: async (key, destination) => { await mkdir(dirname(destination), { recursive: true }); await copyFile(join(bucket, key), destination); },
      uploadFile: async (key, filePath) => { mkdirSync(dirname(join(bucket, key)), { recursive: true }); copyFileSync(filePath, join(bucket, key)); },
      probe: async (path) => { const p = await probeMedia(path); return { durationSeconds: p.durationSeconds ?? undefined, width: p.video?.width, height: p.video?.height, hasAudio: Boolean(p.audio) }; },
      analyze: (path, hasAudio) => analyzeVideo(path, { hasAudio }),
      poster: async (videoPath, posterPath) => { await runFfmpegCapture(["-y", "-ss", "0.5", "-i", videoPath, "-frames:v", "1", posterPath]); },
      transcribe: async () => ({ segments: [] }),
      resolveBrand: async () => ({ style: videoBrandStyle({ brandName: "PBC" }).style }),
      programmatic: buildProgrammaticFinishDeps({ musicDir: MUSIC }),
    };
    // 1) Fila → worker: fechamento real (voz tratada + biblioteca + ducking + master medido no MP4 final).
    await processNextVideoVersion(deps);
    const v1 = await repository.getVersion(A, "v1");
    assert.equal(v1.status, "ready_for_review", `${v1.error ?? ""} ${(v1.gate?.failures ?? []).join("; ")}`);
    assert.equal(v1.plan.aspect, "9:16", "a versão guarda o resumo do plano (agendamento e refação dependem dele)");
    const loud = v1.gate.checks.find((c) => c.id === "loudness");
    assert.equal(loud.status, "pass"); assert.match(loud.detail, /MP4 final/);
    assert.equal(v1.gate.checks.find((c) => c.id === "audio-present").status, "pass");
    assert.ok(v1.draft.programmatic.finish.finalAudio.tracks === 1);
    const bytes1 = readFileSync(join(bucket, v1.outputKey));
    const approval1 = simulatedApproval(v1, bytes1, createHash("sha256").update(bytes1).digest("hex"));
    assert.equal(approval1.approvedTechnically, true, approval1.problems.join("; "));
    assert.match(approval1.commercialApproval, /pessoa/, "aprovação técnica ≠ comercial");

    // 2) Refação "sem música" (só fechamento): versão FILHA, mesmo render, histórico preservado.
    const service = new VideoProjectsService({ repository, isEnabled: async () => true, musicLibraryAvailable: true, urlToKey: (u) => u, keyOwner: () => A });
    const redo = { ok: true, kind: "finish-only", classification: { targets: ["music"], scenes: [] }, plan: { reuse: ["materiais preparados", "código da composição", "locução", "render visual"] }, music: { mode: "none" }, narration: { script: "Compare antes de comprar", seconds: 2, words, coverage: 1 }, voice: "pf_dora", code: programmatic.code, copy: programmatic.fullCopy, seconds: 8, usage: { calls: 0, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, aiMs: 0 }, notes: [], steps: ["refeito: só o fechamento de áudio"] };
    const childDraft = redoDraft(v1.draft, redo, "tira a música");
    childDraft.programmatic.sourceKey = "tenant-a/ws-a/programmatic-aaaaaaaaaaaaaaaaaaaaaaaa.mp4";
    const v2ref = await service.reviseWithDraft({ scope: A, userId: "u1", projectId: "p1", fromVersionId: "v1", reason: "Refação pedida pelo cliente: tira a música", draft: childDraft });
    assert.equal(v2ref.parentVersionId, "v1");
    await processNextVideoVersion(deps);
    const v2 = await repository.getVersion(A, v2ref.id);
    assert.equal(v2.status, "ready_for_review", `${v2.error ?? ""} ${(v2.gate?.failures ?? []).join("; ")}`);
    assert.equal(v2.draft.programmatic.audio.music.mode, "none");
    assert.equal(v2.gate.checks.find((c) => c.id === "music-license"), undefined, "sem música: sem licença a registrar");
    assert.equal(v2.draft.programmatic.redo.kind, "finish-only");
    assert.equal((await repository.getVersion(A, "v1")).status, "ready_for_review", "a versão anterior continua (rollback)");
    const bytes2 = readFileSync(join(bucket, v2.outputKey));
    assert.equal(simulatedApproval(v2, bytes2, createHash("sha256").update(bytes2).digest("hex")).approvedTechnically, true);
    assert.equal(simulatedApproval(v2, bytes2, "outro-hash").approvedTechnically, false, "arquivo trocado depois da revisão é barrado");

    // 3) Isolamento: rascunho apontando para render de OUTRA empresa é recusado pelo worker.
    const evil = redoDraft(v2.draft, { ...redo, music: undefined }, "x");
    evil.programmatic.sourceKey = "tenant-b/ws-b/programmatic-bbbbbbbbbbbbbbbbbbbbbbbb.mp4";
    const v3ref = await service.reviseWithDraft({ scope: A, userId: "u1", projectId: "p1", fromVersionId: v2.id, reason: "Refação pedida pelo cliente: teste de isolamento", draft: evil });
    await processNextVideoVersion(deps);
    const v3 = await repository.getVersion(A, v3ref.id);
    assert.equal(v3.status, "failed"); assert.match(v3.error, /fora desta empresa/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
