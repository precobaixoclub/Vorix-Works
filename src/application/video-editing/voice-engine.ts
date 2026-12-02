/**
 * ARQUITETURA VOCAL INDEPENDENTE DO SINTETIZADOR (01/12/2026). Cada motor DECLARA o que obedece; a direção vocal é
 * traduzida só para esses controles e o resto fica registrado como "não aplicado" — nunca apresentado como direção
 * efetiva. Fallback é controlado (motor preferido indisponível → o próximo que cumpre os requisitos, registrado), há
 * chave de cache por fala e uma política que NÃO estica o vídeo para caber uma locução inadequada.
 * Motores hoje instalados: Kokoro (padrão) e Piper. Qwen3-TTS/VoxCPM2 entram como entradas DECLARADAS para avaliação,
 * marcadas `installed: false` — nada aqui os ativa.
 */
import { createHash } from "node:crypto";

export type VoiceControl = "speed" | "pause" | "emotion" | "style_instruction" | "pronunciation_alias" | "phonemes" | "voice_blend" | "intonation_noise" | "continuous" | "cloning";
export type VoiceEngineSpec = {
  id: string; label: string; installed: boolean;
  languages: readonly string[];
  voices: readonly { id: string; lang: string; gender?: "f" | "m" }[];
  controls: readonly VoiceControl[];
  speed?: { min: number; max: number };
  pauseMax?: number;
  license: string;
  runtime: { cpu: boolean; gpuGb?: number; ramGb: number; note?: string };
  /** O que o motor promete e NÃO entrega (registrado na decisão; vem de teste, não de marketing). */
  caveats?: readonly string[];
};

export const VOICE_ENGINES: readonly VoiceEngineSpec[] = [
  { id: "kokoro", label: "Kokoro 82M (onnx 0.6.1)", installed: true, languages: ["pt-BR", "en", "es", "fr", "it", "ja", "zh", "hi"],
    voices: [{ id: "pf_dora", lang: "pt-BR", gender: "f" }, { id: "pm_alex", lang: "pt-BR", gender: "m" }, { id: "pm_santa", lang: "pt-BR", gender: "m" }],
    controls: ["speed", "pause", "pronunciation_alias", "voice_blend"], speed: { min: 0.85, max: 1.1 }, pauseMax: 0.8,
    license: "Apache-2.0 (código e pesos)", runtime: { cpu: true, ramGb: 1 },
    caveats: ["`expressiveness` é ignorado", "emoção só pela escrita/pontuação", "geração contínua exige outro export do modelo (não instalado)"] },
  { id: "piper", label: "Piper (pt_BR)", installed: true, languages: ["pt-BR"], voices: [{ id: "pt_BR-faber-medium", lang: "pt-BR", gender: "m" }],
    controls: ["speed", "pause", "pronunciation_alias", "intonation_noise"], speed: { min: 0.7, max: 1.4 }, pauseMax: 1.2,
    license: "MIT (código); voz conforme o cartão de cada modelo", runtime: { cpu: true, ramGb: 0.5 },
    caveats: ["`intonation_noise` = variação aleatória de entonação, NÃO emoção"] },
  { id: "qwen3-tts", label: "Qwen3-TTS 12Hz (0.6B / 1.7B)", installed: false, languages: ["pt", "en", "es", "fr", "de", "it", "ru", "ja", "ko", "zh"],
    voices: [], controls: ["style_instruction", "emotion", "speed", "continuous", "cloning"], license: "Apache-2.0 (código e pesos; vozes clonadas exigem consentimento)",
    runtime: { cpu: true, gpuGb: 4, ramGb: 6, note: "CPU x86 relatado ~1,3× tempo real (0.6B, portas GGUF); oficial é GPU" },
    caveats: ["timbres prontos não são brasileiros: sotaque a verificar na escuta", "VoiceDesign só no 1.7B"] },
  { id: "voxcpm2", label: "VoxCPM2 (2B)", installed: false, languages: ["pt", "en", "es", "fr", "de", "it", "+24"], voices: [],
    controls: ["style_instruction", "emotion", "continuous", "cloning"], license: "Apache-2.0 (pesos e código)",
    runtime: { cpu: true, gpuGb: 8, ramGb: 10, note: "CPU via porta ONNX comunitária relatada ~4,5–9,5× tempo real" } },
];

export type VoiceBlock = { text: string; speed?: number; pauseAfter?: number; emotion?: string; stress?: string; instruction?: string };
export type SynthesisPlan = {
  engine: string; voice: string; mode: "continuous" | "blocks";
  requests: { text: string; speed?: number; pauseAfter?: number; instruction?: string; cacheKey: string }[];
  /** Pedidos da direção que o motor NÃO obedece: registrados, nunca enviados como se valessem. */
  notApplied: { block: number; control: string; value: string; why: string }[];
  fallback?: { from: string; why: string };
};

const spec = (id: string) => VOICE_ENGINES.find((e) => e.id === id);
const has = (e: VoiceEngineSpec, c: VoiceControl) => e.controls.includes(c);
export const speechCacheKey = (engine: string, voice: string, r: { text: string; speed?: number; instruction?: string }) =>
  createHash("sha256").update(JSON.stringify([engine, voice, r.text, r.speed ?? 1, r.instruction ?? ""])).digest("hex").slice(0, 24);

/** Escolhe o motor: o preferido se instalado e capaz; senão o 1º instalado que atende (fallback registrado). */
export function chooseEngine(preferred: string, need: { lang: string; controls?: readonly VoiceControl[] }, available: readonly VoiceEngineSpec[] = VOICE_ENGINES): { engine: VoiceEngineSpec; fallback?: { from: string; why: string } } {
  const ok = (e: VoiceEngineSpec) => e.installed && e.languages.some((l) => need.lang.startsWith(l) || l.startsWith(need.lang.slice(0, 2))) && (need.controls ?? []).every((c) => has(e, c));
  const p = available.find((e) => e.id === preferred);
  if (p && ok(p)) return { engine: p };
  const alt = available.find(ok) ?? available.find((e) => e.installed && e.languages.some((l) => need.lang.startsWith(l.slice(0, 2))));
  if (!alt) throw new Error(`nenhum motor de voz instalado para ${need.lang}`);
  const why = !p ? "motor desconhecido" : !p.installed ? "não instalado" : "não atende aos controles pedidos";
  return { engine: alt, fallback: { from: preferred, why } };
}

/** Pronúncia da marca (ex.: CMKV → "cê eme cá vê"): só por troca de texto, que todos os motores instalados aceitam. */
export function applyPronunciations(text: string, list: readonly { term: string; say: string }[] = []): string {
  return list.reduce((t, p) => t.replace(new RegExp(`(?<![\\p{L}\\d])${p.term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\d])`, "gu"), p.say), text);
}

export function planSynthesis(blocks: readonly VoiceBlock[], opts: { engine: string; voice: string; lang?: string; pronunciations?: readonly { term: string; say: string }[]; continuous?: boolean }): SynthesisPlan {
  const { engine: e, fallback } = chooseEngine(opts.engine, { lang: opts.lang ?? "pt-BR" });
  const notApplied: SynthesisPlan["notApplied"] = [];
  const voice = e.voices.some((v) => v.id === opts.voice) || !e.voices.length ? opts.voice : e.voices[0]!.id;
  const requests = blocks.map((b, i) => {
    let speed = b.speed;
    if (speed !== undefined) {
      if (!has(e, "speed")) { notApplied.push({ block: i + 1, control: "speed", value: String(speed), why: `${e.label} não controla velocidade` }); speed = undefined; }
      else if (e.speed && (speed < e.speed.min || speed > e.speed.max)) { const c = Math.min(e.speed.max, Math.max(e.speed.min, speed)); notApplied.push({ block: i + 1, control: "speed", value: `${speed} → ${c}`, why: `fora da faixa obedecida (${e.speed.min}–${e.speed.max})` }); speed = c; }
    }
    let pauseAfter = b.pauseAfter;
    if (pauseAfter !== undefined && e.pauseMax !== undefined && pauseAfter > e.pauseMax) { notApplied.push({ block: i + 1, control: "pause", value: `${pauseAfter} → ${e.pauseMax}`, why: `pausa acima de ${e.pauseMax}s` }); pauseAfter = e.pauseMax; }
    if (b.emotion && !has(e, "emotion")) notApplied.push({ block: i + 1, control: "emotion", value: b.emotion, why: `${e.label} não recebe emoção: ela tem de nascer do texto` });
    const instruction = b.instruction && has(e, "style_instruction") ? b.instruction : undefined;
    if (b.instruction && !instruction) notApplied.push({ block: i + 1, control: "style_instruction", value: b.instruction.slice(0, 80), why: `${e.label} não obedece instrução de estilo` });
    const text = applyPronunciations(b.text, opts.pronunciations);
    const r = { text, ...(speed !== undefined ? { speed } : {}), ...(pauseAfter !== undefined ? { pauseAfter } : {}), ...(instruction ? { instruction } : {}) };
    return { ...r, cacheKey: speechCacheKey(e.id, voice, r) };
  });
  const wantsContinuous = opts.continuous === true;
  if (wantsContinuous && !has(e, "continuous")) notApplied.push({ block: 0, control: "continuous", value: "true", why: `${e.label}: geração em blocos (contínua indisponível)` });
  return { engine: e.id, voice, mode: wantsContinuous && has(e, "continuous") ? "continuous" : "blocks", requests, notApplied, ...(fallback ? { fallback } : {}) };
}

/**
 * Política de duração: a locução se adapta ao filme, não o contrário. Fala que não cabe com respiro → reescrever o
 * roteiro (nunca esticar o vídeo nem acelerar a voz além da faixa do motor).
 */
export function durationPolicy(speechSeconds: number, videoSeconds: number, opts: { breath?: number; maxShare?: number } = {}): { ok: boolean; action: "manter" | "reescrever_mais_curto" | "pode_falar_mais"; detail: string } {
  const maxShare = opts.maxShare ?? 0.8, budget = videoSeconds * maxShare - (opts.breath ?? 0.6);
  if (speechSeconds > budget) return { ok: false, action: "reescrever_mais_curto", detail: `fala de ${speechSeconds.toFixed(1)}s para ${videoSeconds}s de filme (cabe até ${budget.toFixed(1)}s com respiro): reescrever, não esticar o vídeo` };
  if (speechSeconds < videoSeconds * 0.3) return { ok: true, action: "pode_falar_mais", detail: `fala de ${speechSeconds.toFixed(1)}s ocupa menos de 30% do filme` };
  return { ok: true, action: "manter", detail: `fala de ${speechSeconds.toFixed(1)}s cabe em ${videoSeconds}s com respiro` };
}

export const engineSpec = spec;
