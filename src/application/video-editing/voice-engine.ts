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
  /** Versão exata do modelo/pacote (entra na identidade do cache e no hash de áudio da trava). */
  model: string;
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
  { id: "kokoro", label: "Kokoro 82M (onnx 0.6.1)", installed: true, model: "kokoro-v1.0.onnx+voices-v1.0/kokoro-onnx-0.6.1", languages: ["pt-BR", "en", "es", "fr", "it", "ja", "zh", "hi"],
    voices: [{ id: "pf_dora", lang: "pt-BR", gender: "f" }, { id: "pm_alex", lang: "pt-BR", gender: "m" }, { id: "pm_santa", lang: "pt-BR", gender: "m" }],
    controls: ["speed", "pause", "pronunciation_alias", "voice_blend"], speed: { min: 0.85, max: 1.1 }, pauseMax: 0.8,
    license: "Apache-2.0 (código e pesos)", runtime: { cpu: true, ramGb: 1, note: "MEDIDO 02/12 (Ryzen 7 5700G): 0,38 s por 1 s de fala" },
    caveats: ["`expressiveness` é ignorado", "emoção só pela escrita/pontuação", "geração contínua exige outro export do modelo (não instalado)"] },
  { id: "piper", label: "Piper (pt_BR)", installed: true, model: "piper/pt_BR-faber-medium", languages: ["pt-BR"], voices: [{ id: "pt_BR-faber-medium", lang: "pt-BR", gender: "m" }],
    controls: ["speed", "pause", "pronunciation_alias", "intonation_noise"], speed: { min: 0.7, max: 1.4 }, pauseMax: 1.2,
    license: "MIT (código); voz conforme o cartão de cada modelo", runtime: { cpu: true, ramGb: 0.5 },
    caveats: ["`intonation_noise` = variação aleatória de entonação, NÃO emoção"] },
  // Variantes do Qwen3-TTS são motores DIFERENTES: controles e vozes não se transferem entre elas (README oficial).
  { id: "qwen3-tts-0.6b-customvoice", label: "Qwen3-TTS 12Hz 0.6B CustomVoice", installed: false, model: "Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice",
    languages: ["pt", "en", "es", "fr", "de", "it", "ru", "ja", "ko", "zh"],
    voices: [{ id: "Serena", lang: "zh", gender: "f" }, { id: "Vivian", lang: "zh", gender: "f" }, { id: "Ryan", lang: "en", gender: "m" }, { id: "Aiden", lang: "en", gender: "m" }],
    controls: ["continuous"], license: "Apache-2.0 (pesos); qwen-tts (código) conforme o repositório",
    runtime: { cpu: false, gpuGb: 2.9, ramGb: 2.3, note: "MEDIDO 02/12 (RX 7600, ROCm, bf16): 2,9 s por 1 s de fala; CPU (PyTorch) 41 s por 1 s — inviável sem GPU" },
    caveats: ["timbres prontos NÃO são brasileiros", "PROVADO 02/12: a instrução de estilo é DESCARTADA pelo pacote no 0.6B (\"for 0b6 model, instruct is not supported\"): áudio idêntico byte a byte com e sem instrução"] },
  { id: "qwen3-tts-1.7b-voicedesign", label: "Qwen3-TTS 12Hz 1.7B VoiceDesign", installed: false, model: "Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign",
    languages: ["pt", "en", "es", "fr", "de", "it", "ru", "ja", "ko", "zh"], voices: [],
    controls: ["style_instruction", "emotion", "continuous"], license: "Apache-2.0 (pesos)",
    runtime: { cpu: false, gpuGb: 4.9, ramGb: 2.3, note: "MEDIDO 02/12 (RX 7600, ROCm, bf16): 3,0 s por 1 s de fala; fala mais devagar (≈2,5 palavras/s)" },
    caveats: ["a voz nasce da descrição a cada geração: consistência entre falas só com a mesma descrição e semente", "sem controle numérico de velocidade/pausa"] },
  { id: "voxcpm2", label: "VoxCPM2 (2B)", installed: false, model: "openbmb/VoxCPM2", languages: ["pt", "en", "es", "fr", "de", "it", "+24"], voices: [],
    controls: ["style_instruction", "emotion", "continuous"], license: "Apache-2.0 (pesos e código)",
    runtime: { cpu: false, gpuGb: 6.2, ramGb: 1.7, note: "MEDIDO 02/12 (RX 7600, ROCm, bf16): 2,4 s por 1 s de fala; saída 48 kHz; o pacote 2.0.3 não aceita seed (só via torch.manual_seed)" },
    caveats: ["estilo/voz por prefixo entre parênteses no texto", "varia entre gerações (o README sugere gerar 1–3 vezes)"] },
];

export type VoiceBlock = { text: string; speed?: number; pauseAfter?: number; emotion?: string; stress?: string; instruction?: string };
export type SynthesisPlan = {
  engine: string; voice: string; mode: "continuous" | "blocks";
  requests: { text: string; speed?: number; pauseAfter?: number; instruction?: string; cacheKey: string }[];
  /** Pedidos da direção que o motor NÃO obedece: registrados, nunca enviados como se valessem. */
  notApplied: { block: number; control: string; value: string; why: string }[];
  fallback?: FallbackRecord;
  /** Versão do modelo usada (identidade do áudio). */
  model: string;
};

const spec = (id: string) => VOICE_ENGINES.find((e) => e.id === id);
const has = (e: VoiceEngineSpec, c: VoiceControl) => e.controls.includes(c);
/** Identidade do áudio gerado: motor, VERSÃO do modelo, voz, texto e cada configuração que muda o som. */
export const speechCacheKey = (engine: string, voice: string, r: { text: string; speed?: number; pauseAfter?: number; instruction?: string; seed?: number }, model = spec(engine)?.model ?? "?") =>
  createHash("sha256").update(JSON.stringify([engine, model, voice, r.text, r.speed ?? 1, r.pauseAfter ?? 0, r.instruction ?? "", r.seed ?? null])).digest("hex").slice(0, 24);

export type FallbackRecord = { from: string; why: string; kept: VoiceControl[]; lost: VoiceControl[] };
/**
 * Escolhe o motor: o preferido se instalado e capaz; senão o 1º instalado que atende TUDO o que foi pedido. Se nenhum
 * atende, o fallback para um motor que PERDE controles pedidos (ex.: emoção) só acontece com `allowDegrade` explícito —
 * nunca em silêncio — e registra o que foi mantido e o que foi perdido.
 */
export function chooseEngine(preferred: string, need: { lang: string; controls?: readonly VoiceControl[]; allowDegrade?: boolean }, available: readonly VoiceEngineSpec[] = VOICE_ENGINES): { engine: VoiceEngineSpec; fallback?: FallbackRecord } {
  const langOk = (e: VoiceEngineSpec) => e.languages.some((l) => need.lang.startsWith(l) || l.startsWith(need.lang.slice(0, 2)));
  const wanted = [...(need.controls ?? [])];
  const ok = (e: VoiceEngineSpec) => e.installed && langOk(e) && wanted.every((c) => has(e, c));
  const p = available.find((e) => e.id === preferred);
  if (p && ok(p)) return { engine: p };
  const why = !p ? "motor desconhecido" : !p.installed ? "não instalado" : "não atende aos controles pedidos";
  const full = available.find(ok);
  if (full) return { engine: full, fallback: { from: preferred, why, kept: wanted, lost: [] } };
  const partial = available.find((e) => e.installed && langOk(e));
  if (!partial) throw new Error(`nenhum motor de voz instalado para ${need.lang}`);
  const lost = wanted.filter((c) => !has(partial, c));
  if (!need.allowDegrade) throw new Error(`VOZ_DEGRADADA: ${preferred} ${why}; o substituto disponível (${partial.label}) perderia ${lost.join(", ")} — exige decisão explícita`);
  return { engine: partial, fallback: { from: preferred, why, kept: wanted.filter((c) => has(partial, c)), lost } };
}

/** Pronúncia da marca (ex.: CMKV → "cê eme cá vê"): só por troca de texto, que todos os motores instalados aceitam. */
export function applyPronunciations(text: string, list: readonly { term: string; say: string }[] = []): string {
  return list.reduce((t, p) => t.replace(new RegExp(`(?<![\\p{L}\\d])${p.term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\d])`, "gu"), p.say), text);
}

export function planSynthesis(blocks: readonly VoiceBlock[], opts: { engine: string; voice: string; lang?: string; pronunciations?: readonly { term: string; say: string }[]; continuous?: boolean; seed?: number; allowDegrade?: boolean }): SynthesisPlan {
  // Controles que a DIREÇÃO pede: entram na escolha do motor (o fallback não pode perdê-los em silêncio).
  const asked = [...new Set<VoiceControl>([...blocks.some((b) => b.emotion) ? ["emotion" as const] : [], ...blocks.some((b) => b.instruction) ? ["style_instruction" as const] : []])];
  const { engine: e, fallback } = chooseEngine(opts.engine, { lang: opts.lang ?? "pt-BR", controls: asked, ...(opts.allowDegrade ? { allowDegrade: true } : {}) });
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
    const r = { text, ...(speed !== undefined ? { speed } : {}), ...(pauseAfter !== undefined ? { pauseAfter } : {}), ...(instruction ? { instruction } : {}), ...(opts.seed !== undefined ? { seed: opts.seed } : {}) };
    return { ...r, cacheKey: speechCacheKey(e.id, voice, r, e.model) };
  });
  const wantsContinuous = opts.continuous === true;
  if (wantsContinuous && !has(e, "continuous")) notApplied.push({ block: 0, control: "continuous", value: "true", why: `${e.label}: geração em blocos (contínua indisponível)` });
  return { engine: e.id, model: e.model, voice, mode: wantsContinuous && has(e, "continuous") ? "continuous" : "blocks", requests, notApplied, ...(fallback ? { fallback } : {}) };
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
