"""Locução em UM bloco contínuo (mesmo runner do worker: scripts/tts/tts_runner.py) + tempos REAIS de cada palavra
(faster-whisper no próprio áudio) + volume por trecho. stdin: {"engine","voice","speed","text","out"}
→ stdout: {"duration", "words": [{"word","start","end"}]}. Ambiente: TTS_PYTHON (venv com kokoro/piper), TTS_MODEL_DIR."""
import json, os, subprocess, sys, wave
RUNNER = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tts", "tts_runner.py")
job = json.load(sys.stdin)
tts = {"engine": job.get("engine", "kokoro"), "voice": job["voice"], "modelDir": os.environ["TTS_MODEL_DIR"], "output": job["out"], "leadMs": 0,
       "segments": [{"text": job["text"], "speed": job.get("speed", 1.0), "pauseAfterMs": 0, "expressiveness": 0.7}]}
r = subprocess.run([os.environ["TTS_PYTHON"], "-I", RUNNER], input=json.dumps(tts), capture_output=True, text=True, encoding="utf-8")
if r.returncode != 0: raise SystemExit(r.stderr[-800:])
from faster_whisper import WhisperModel
model = WhisperModel("small", device="cpu", compute_type="int8")
segs, _ = model.transcribe(job["out"], language="pt", beam_size=1, word_timestamps=True)
words = [{"word": w.word.strip(), "start": round(w.start, 3), "end": round(w.end, 3)} for s in segs for w in (s.words or [])]
with wave.open(job["out"]) as w: duration = w.getnframes() / w.getframerate()
print(json.dumps({"duration": round(duration, 3), "words": words}, ensure_ascii=False))
