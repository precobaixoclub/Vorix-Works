# Locução VoxCPM2 (texto inteiro numa tomada = prosódia contínua). Entrada /job/in.json:
# {"text": "...", "voice": "pm_alex|pf_dora|...", "seed": 51, "steps": 12}. Saída /out/voice.wav + última linha JSON.
import json, os, sys, time
os.environ.setdefault("OMP_NUM_THREADS", str(os.cpu_count() or 4))
import torch, soundfile as sf
from voxcpm import VoxCPM

STYLE = {
    "m": "(Brazilian Portuguese male commercial announcer in his thirties, energetic, confident and warm, expressive with natural emphasis on key words, lively intonation, modern advertisement, never robotic, not rushed)",
    "f": "(Brazilian Portuguese female commercial announcer in her late twenties, energetic, confident and warm, expressive with natural emphasis on key words, lively intonation, modern advertisement, never robotic, not rushed)",
}

def main():
    job = json.load(open(sys.argv[1] if len(sys.argv) > 1 else "/job/in.json", encoding="utf-8"))
    text = " ".join(str(job.get("text", "")).split())
    if not text or len(text) > 1200:
        raise SystemExit(json.dumps({"ok": False, "error": "texto da locução vazio ou longo demais"}))
    gender = "f" if str(job.get("voice", "")).startswith("pf_") else "m"
    torch.set_num_threads(int(os.environ.get("OMP_NUM_THREADS", "4")))
    t0 = time.time()
    model = VoxCPM.from_pretrained("/modelo/VoxCPM2", load_denoiser=False)
    load = time.time() - t0
    torch.manual_seed(int(job.get("seed", 51)))
    t1 = time.time()
    wav = model.generate(text=STYLE[gender] + text, cfg_value=2.0, inference_timesteps=int(job.get("steps", 12)))
    sr = model.tts_model.sample_rate
    sf.write("/out/voice.wav", wav, sr)
    print(json.dumps({"ok": True, "engine": "voxcpm2", "gender": gender, "sampleRate": sr, "seconds": round(len(wav) / sr, 3), "loadS": round(load, 1), "genS": round(time.time() - t1, 1)}))

if __name__ == "__main__":
    main()
