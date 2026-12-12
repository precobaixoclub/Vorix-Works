import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { VeraMediaToolsPort, VeraTranscription } from "../../application/vera/vera-ports.js";

const require = createRequire(import.meta.url);

/**
 * Interpretação de materiais recebidos pela Vera:
 * - áudio: transcrição pela API de transcrição da OpenAI (mesmo motor já usado em Reuniões, `whisper-1` por padrão);
 * - vídeo: o modelo não recebe vídeo direto — extraímos metadados, 4 quadros representativos (10/35/65/90% da duração)
 *   e a trilha de áudio (até 10 min) com o FFmpeg da Vorix; os quadros vão para a descrição visual e o áudio para a
 *   transcrição;
 * - documentos: PDF (`pdf-parse`), DOCX (`mammoth`) e texto puro, com as bibliotecas que a Vorix já usa.
 */
export class VeraMediaTools implements VeraMediaToolsPort {
  constructor(private readonly options: {
    ffmpegPath?: string;
    transcription?: { getApiKey: () => Promise<string | undefined>; model?: string; baseUrl?: string; usdPerMinute?: number; fetchImpl?: typeof fetch };
  }) {}

  get transcribe(): VeraMediaToolsPort["transcribe"] {
    const config = this.options.transcription;
    if (!config) return undefined;
    return async ({ data, mimeType, fileName }): Promise<VeraTranscription> => {
      const key = (await config.getApiKey().catch(() => undefined))?.trim();
      if (!key) throw new Error("chave da OpenAI não configurada para transcrição");
      const model = config.model ?? "whisper-1";
      const started = Date.now();
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(data)], { type: mimeType.split(";")[0] || "audio/ogg" }), fileName);
      form.append("model", model);
      form.append("language", "pt");
      form.append("response_format", model === "whisper-1" ? "verbose_json" : "json");
      const response = await (config.fetchImpl ?? fetch)(`${(config.baseUrl ?? "https://api.openai.com/v1").replace(/\/$/, "")}/audio/transcriptions`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(180_000) });
      const payload = await response.json().catch(() => ({})) as { text?: string; duration?: number; error?: { message?: string } };
      if (!response.ok) throw new Error(`transcrição falhou (${response.status}): ${payload.error?.message?.slice(0, 200) ?? ""}`);
      const durationSeconds = typeof payload.duration === "number" ? payload.duration : undefined;
      return { text: String(payload.text ?? "").trim(), ...(durationSeconds ? { durationSeconds, equivalentUsd: Number(((durationSeconds / 60) * (config.usdPerMinute ?? 0.006)).toFixed(6)) } : {}), model, provider: "openai", latencyMs: Date.now() - started };
    };
  }

  get inspectVideo(): VeraMediaToolsPort["inspectVideo"] {
    const ffmpeg = this.options.ffmpegPath;
    if (!ffmpeg) return undefined;
    return async ({ data }) => {
      const dir = await mkdtemp(join(tmpdir(), "vera-video-"));
      try {
        const input = join(dir, "input.bin");
        await writeFile(input, data);
        const probe = await run(ffmpeg, ["-hide_banner", "-i", input], 30_000, true);
        const duration = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(probe);
        const durationSeconds = duration ? Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3]) : undefined;
        const size = /Video:.*?(\d{2,5})x(\d{2,5})/.exec(probe);
        const frames: Buffer[] = [];
        for (const [index, fraction] of [0.1, 0.35, 0.65, 0.9].entries()) {
          const at = durationSeconds ? Math.max(0, durationSeconds * fraction) : index;
          const out = join(dir, `frame-${index}.jpg`);
          await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-ss", at.toFixed(2), "-i", input, "-frames:v", "1", "-vf", "scale=768:-2", "-q:v", "4", "-y", out], 60_000).catch(() => "");
          const frame = await readFile(out).catch(() => undefined);
          if (frame?.length) frames.push(frame);
        }
        const audioPath = join(dir, "audio.mp3");
        await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-i", input, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k", "-t", "600", "-y", audioPath], 120_000).catch(() => "");
        const audio = (await readdir(dir)).includes("audio.mp3") ? await readFile(audioPath).catch(() => undefined) : undefined;
        return { frames, ...(audio && audio.length > 2_000 ? { audio } : {}), ...(durationSeconds ? { durationSeconds } : {}), ...(size ? { width: Number(size[1]), height: Number(size[2]) } : {}) };
      } finally {
        await rm(dir, { recursive: true, force: true }).catch(() => undefined);
      }
    };
  }

  async extractDocument({ data, mimeType, fileName }: { data: Buffer; mimeType: string; fileName: string }): Promise<{ text: string; pages?: number }> {
    const lower = fileName.toLowerCase();
    if (mimeType === "application/pdf" || lower.endsWith(".pdf")) {
      const pdfParse = require("pdf-parse") as (buffer: Buffer) => Promise<{ text?: string; numpages?: number }>;
      const result = await pdfParse(data);
      return { text: String(result.text ?? "").trim(), ...(result.numpages ? { pages: result.numpages } : {}) };
    }
    if (mimeType.includes("wordprocessingml") || lower.endsWith(".docx")) {
      const mammoth = require("mammoth") as { extractRawText(input: { buffer: Buffer }): Promise<{ value: string }> };
      return { text: (await mammoth.extractRawText({ buffer: data })).value.trim() };
    }
    if (mimeType.startsWith("text/") || /\.(txt|csv|md)$/.test(lower)) return { text: data.toString("utf8").trim() };
    throw new Error(`formato de documento não suportado (${mimeType || fileName})`);
  }
}

function run(binary: string, args: string[], timeoutMs: number, allowFailure = false): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("ffmpeg excedeu o tempo")); }, timeoutMs);
    child.stderr.on("data", (chunk: Buffer) => { if (stderr.length < 200_000) stderr += chunk.toString("utf8"); });
    child.on("error", (error) => { clearTimeout(timer); reject(error); });
    child.on("close", (code) => { clearTimeout(timer); if (code === 0 || allowFailure) resolve(stderr); else reject(new Error(`ffmpeg saiu com ${code}`)); });
  });
}
