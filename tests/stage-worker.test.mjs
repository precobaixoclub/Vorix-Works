// Worker × direção por camadas: rascunho com `stage` produz pelo Spot (render injetado), registra o consumo REAL do
// dossiê na versão (antes ficava 0) e não toca o caminho antigo (planner/executor nunca chamados). Tudo local.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, copyFileSync } from "node:fs";
import { copyFile, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { InMemoryVideoProjectRepository } from "../dist/infrastructure/storage/in-memory-video-project-repository.js";
import { processNextVideoVersion } from "../dist/application/video-editing/process-video-version.js";
import { validateVideoEditDraftStructure, VIDEO_EDIT_DRAFT_SCHEMA_VERSION } from "../dist/application/ai-gateway/schemas/video-edit-draft.v1.js";
import { probeMedia, analyzeVideo, runFfmpegCapture } from "../dist/infrastructure/video-editing/ffmpeg-media-analysis.js";
import { videoBrandStyle } from "../dist/application/video-editing/brand-style.js";

const A = { tenantId: "tenant-a", workspaceId: "ws-a" };
const brand = { name: "Preço Baixo Club", palette: { dark: "#080E23", light: "#FFFFFF", accent: "#A8E82B", ink: "#080E23" } };
const copy = { audience: "a", problem: "p", benefit: "b", proof: "pr", differentiator: "d", hooks: [{ text: "h", angle: "a" }, { text: "h", angle: "b" }, { text: "h", angle: "c" }], chosenHook: 0, cta: { voice: "", screen: "Compare antes de comprar" }, factsUsed: [],
  beats: [{ id: "b1", role: "hook", voice: "", screen: { headline: "Uma busca, todas as lojas", support: null, emphasis: [] }, shows: "x", material: "M1" }, { id: "b2", role: "cta", voice: "", screen: { headline: "Compare antes de comprar", support: null, emphasis: [] }, shows: "y", material: null }] };
const layer = (o) => ({ kind: "text", id: "t", box: { x: 0.08, y: 0.3, w: 0.84, h: 0.2 }, text: null, font: "inter", weight: 800, size: 130, case: "none", color: "#FFFFFF", align: "left", reveal: "word", highlight: null, plate: null, material: null, fit: null, frame: null, focus: [], camera: null, sourceStart: null, freeze: null, spotlight: null, conceal: null, shape: null, target: null, enter: "rise", cue: null, exit: null, exitCue: null, depth: 0.6, ...o });
const direction = { concepts: [{ name: "Uma busca", idea: "", structure: "", why: "" }, { name: "b", idea: "", structure: "", why: "" }, { name: "c", idea: "", structure: "", why: "" }], chosen: 0, selectionReason: "", typography: { display: "inter", text: "dm_sans", why: "" }, music: { mood: "tech", bpm: 100, why: "" },
  shots: [{ id: "s1", beat: "b1", cue: null, seconds: 2, background: { kind: "color", colors: ["#080E23"], material: null }, base: null, layers: [layer({ text: "Uma busca, todas as lojas" })], camera: { move: "push", amount: 0.5 }, transitionIn: "cut", why: "" },
    { id: "s2", beat: "b2", cue: null, seconds: 2.4, background: { kind: "color", colors: ["#080E23"], material: null }, base: { component: "logo_resolve", materials: ["LOGO"], from: null, to: null }, layers: [], camera: { move: "none", amount: 0 }, transitionIn: "dissolve", why: "" }] };
const dossier = { version: "stage-1", idea: { title: "Pauta" }, copy, direction, copyIssues: [[]], directionIssues: [[]],
  usage: { calls: [{ stage: "copy", attempt: 1, ms: 30000, inputTokens: 18000, cachedInputTokens: 0, outputTokens: 1400, model: "gpt-6.2-sol" }, { stage: "direction", attempt: 1, ms: 130000, inputTokens: 26000, cachedInputTokens: 0, outputTokens: 6400, model: "gpt-6.2-sol" }],
    totals: { calls: 2, inputTokens: 44000, cachedInputTokens: 0, outputTokens: 7800, aiMs: 160000 }, renderMs: 0, ttsMs: 0, audioMs: 0, totalMs: 160000, costBasis: "assinatura" } };

test("worker: rascunho com direção por camadas sai pelo Spot, com consumo real na versão e sem o caminho antigo", { timeout: 120_000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), "vorix-stage-"));
  try {
    const bucket = join(root, "bucket");
    mkdirSync(join(bucket, "tenant-a", "ws-a"), { recursive: true });
    await runFfmpegCapture(["-y", "-f", "lavfi", "-i", "testsrc2=s=1080x1920", "-frames:v", "1", join(bucket, "tenant-a", "ws-a", "m1.jpg")]);
    const draft = { schemaVersion: VIDEO_EDIT_DRAFT_SCHEMA_VERSION, strategy: "Uma busca", rationale: "camadas", scenes: [], captions: false, music: "present", logo: "end", warnings: [],
      stage: { dossier, materials: [{ id: "M1", kind: "screenshot", label: "tela", width: 1080, height: 1920, stops: [{ at: 0, elements: {} }] }], brand, audio: { narration: false, music: true }, copy: { brand: brand.name, idea: { title: "Pauta" }, facts: [], materials: [], targetSeconds: 6, narration: false } } };
    assert.equal(validateVideoEditDraftStructure(draft).valid, true, "rascunho com stage e sem cenas é aceito");
    assert.equal(validateVideoEditDraftStructure({ ...draft, stage: undefined }).valid, false, "sem stage, continua exigindo cena");
    const repository = new InMemoryVideoProjectRepository();
    const now = new Date().toISOString();
    await repository.createProject({ id: "p1", ...A, title: "Pauta", mode: "images_ad", aspect: "9:16", settings: { targetDurationSeconds: 6, editing: "dinamico", transitions: "moderadas", captions: false, music: true, origin: { kind: "editorial_pilot", ideaId: "i1" } }, materials: [{ id: "M1", objectKey: "tenant-a/ws-a/m1.jpg", kind: "image", role: "screenshot", label: "tela", contentType: "image/jpeg" }], transcripts: {}, createdBy: "u1", createdAt: now, updatedAt: now },
      { id: "v1", projectId: "p1", ...A, number: 1, request: "Pauta", status: "queued", progress: 0, warnings: [], attempts: 0, maxAttempts: 2, cancelRequested: false, createdAt: now, updatedAt: now, draft });
    const rendered = [];
    const deps = {
      repository,
      planner: { create: async () => { throw new Error("caminho antigo chamado"); }, revise: async () => { throw new Error("caminho antigo chamado"); } },
      executor: { execute: async () => { throw new Error("executor FFmpeg chamado"); } },
      workerId: "w1", leaseMs: 30_000, workDir: join(root, "versions"),
      downloadObject: async (key, destination) => { await mkdir(dirname(destination), { recursive: true }); await copyFile(join(bucket, key), destination); },
      uploadFile: async (key, filePath) => { mkdirSync(dirname(join(bucket, key)), { recursive: true }); copyFileSync(filePath, join(bucket, key)); },
      probe: async (path) => { const p = await probeMedia(path); return { durationSeconds: p.durationSeconds ?? undefined, width: p.video?.width, height: p.video?.height, hasAudio: Boolean(p.audio) }; },
      analyze: (path, hasAudio) => analyzeVideo(path, { hasAudio }),
      poster: async (videoPath, posterPath) => { await runFfmpegCapture(["-y", "-ss", "0.5", "-i", videoPath, "-frames:v", "1", posterPath]); },
      transcribe: async () => ({ segments: [] }),
      resolveBrand: async () => ({ style: videoBrandStyle({ brandName: "PBC" }).style }),
      stage: {
        render: async ({ props, output }) => { rendered.push(props); await runFfmpegCapture(["-y", "-f", "lavfi", "-i", `color=c=0x080E23:s=1080x1920:d=${props.durationInFrames / 30}:r=30`, "-c:v", "libx264", "-pix_fmt", "yuv420p", output]); return { ms: 5 }; },
        assembleVoice: async () => { throw new Error("sem narração"); },
        score: async ({ output, seconds }) => { await runFfmpegCapture(["-y", "-f", "lavfi", "-i", `sine=frequency=220:duration=${seconds}`, "-ac", "2", "-ar", "48000", output]); },
        master: async ({ video, music, output }) => { await runFfmpegCapture(["-y", "-i", video, "-i", music, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-shortest", output]); return { integratedLufs: -14, truePeakDb: -1.5 }; },
      },
    };
    const result = await processNextVideoVersion(deps);
    const done = await repository.getVersion(A, "v1");
    assert.equal(rendered.length, 1, done.error);
    assert.equal(rendered[0].shots[0].stage, true);
    assert.equal(rendered[0].shots[0].layers[0].text.font, "Inter");
    assert.ok(["ready_for_review", "needs_revision"].includes(result.status), done.error);
    assert.deepEqual({ calls: done.usage.calls, inputTokens: done.usage.inputTokens, outputTokens: done.usage.outputTokens }, { calls: 2, inputTokens: 44000, outputTokens: 7800 }, "consumo real do Codex na versão");
    assert.ok(done.draft.stage.dossier.timeline.total > 3, "dossiê atualizado com a linha do tempo");
    assert.ok(done.outputKey);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
