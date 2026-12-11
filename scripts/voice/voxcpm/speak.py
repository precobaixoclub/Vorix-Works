# Locução VoxCPM2 (texto inteiro por tomada = prosódia contínua). Entrada /job/in.json:
# {"text": "...", "voice": "pm_alex|pf_dora|...", "seeds": [51, 13], "steps": 12, "reference": "/job/ref.wav"?,
#  "style": "(...)"?, "cfg": 2.0?}  — style/cfg = voz POR EMPRESA (registro brand-voices); ausentes = padrão do motor.
# Saída /out/voice-<seed>.wav + JSON.
# fp32 (03/12/2026): o processador virtual do servidor só tem AVX2 (sem bf16 nativo) — em fp32 a geração ficou 2,3x
# mais rápida com o mesmo modelo (precisão igual ou maior). O modelo carrega UMA vez para todas as tomadas.
import json, os, sys, time
os.environ.setdefault("OMP_NUM_THREADS", str(os.cpu_count() or 4))
import torch, soundfile as sf
from voxcpm import VoxCPM

STYLE = {
    "m": "(Brazilian Portuguese male commercial announcer in his thirties, energetic, confident and warm, expressive with natural emphasis on key words, lively intonation, modern advertisement, never robotic, not rushed)",
    "f": "(Brazilian Portuguese female commercial announcer in her late twenties, energetic, confident and warm, expressive with natural emphasis on key words, lively intonation, modern advertisement, never robotic, not rushed)",
}

def model_dir(src="/modelo/VoxCPM2", dtype="float32"):
    """Mesmos pesos (links), configuração com o formato pedido — o modelo vem configurado em bfloat16."""
    cfg = json.load(open(f"{src}/config.json"))
    if cfg.get("dtype") == dtype:
        return src
    dst = "/tmp/VoxCPM2"
    os.makedirs(dst, exist_ok=True)
    for f in os.listdir(src):
        if f != "config.json" and not os.path.exists(f"{dst}/{f}"):
            os.symlink(f"{src}/{f}", f"{dst}/{f}")
    cfg["dtype"] = dtype
    json.dump(cfg, open(f"{dst}/config.json", "w"))
    return dst

def main():
    job = json.load(open(sys.argv[1] if len(sys.argv) > 1 else "/job/in.json", encoding="utf-8"))
    text = " ".join(str(job.get("text", "")).split())
    if not text or len(text) > 1200:
        print(json.dumps({"ok": False, "error": "texto da locução vazio ou longo demais"})); return
    gender = "f" if str(job.get("voice", "")).startswith("pf_") else "m"
    seeds = [int(s) for s in (job.get("seeds") or [job.get("seed", 51)])][:4]
    torch.set_num_threads(int(os.environ.get("OMP_NUM_THREADS", "4")))
    t0 = time.time()
    model = VoxCPM.from_pretrained(model_dir(dtype=job.get("dtype", "float32")), load_denoiser=False)
    load = time.time() - t0
    # VOZ FIXA DA EMPRESA (11/12/2026): "reference" = locução sintética aprovada da própria marca (gerada pelo VoxCPM2,
    # nunca uma pessoa real sem consentimento). Fixa o TIMBRE; o estilo continua guiando a interpretação. Sem ela, o
    # timbre muda a cada semente (a PBC-029 saiu com outra voz que a do comercial aprovado).
    reference = job.get("reference")
    if reference and not os.path.exists(reference):
        print(json.dumps({"ok": False, "error": f"voz de referência não encontrada: {reference}"})); return
    extra = {"reference_wav_path": reference} if reference else {}
    # ESTILO E EXPRESSIVIDADE DA EMPRESA (11/12/2026): interpretação própria de cada marca; sem registro = padrão do motor.
    style = str(job.get("style") or "").strip()[:600]
    prefix = (style if style.startswith("(") else f"({style})") if style else STYLE[gender]
    try:
        cfg = min(3.0, max(1.5, float(job.get("cfg", 2.0))))
    except (TypeError, ValueError):
        cfg = 2.0
    takes = []
    for seed in seeds:
        torch.manual_seed(seed)
        t1 = time.time()
        wav = model.generate(text=prefix + text, cfg_value=cfg, inference_timesteps=int(job.get("steps", 12)), **extra)
        sr = model.tts_model.sample_rate
        name = f"voice-{seed}.wav"
        sf.write(f"/out/{name}", wav, sr)
        takes.append({"file": name, "seed": seed, "seconds": round(len(wav) / sr, 3), "genS": round(time.time() - t1, 1)})
    print(json.dumps({"ok": True, "engine": "voxcpm2", "dtype": job.get("dtype", "float32"), "gender": gender, "reference": bool(reference), "style": bool(style), "cfg": cfg, "loadS": round(load, 1), "takes": takes}))

if __name__ == "__main__":
    main()
