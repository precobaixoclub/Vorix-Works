# TRILHA ORIGINAL + EFEITOS do comercial PBC 24 s (síntese própria em numpy — sem amostras de terceiros).
# 120 BPM. 0–7 s tensão (lá menor, filtrada) · 7 s virada positiva (dó maior, I–V–vi–IV) · 17–20 s construção · 20 s final
# com assinatura sonora. Efeitos nos tempos de ../src/cues.json. Saída: trilha.wav e efeitos.wav (48 kHz estéreo).
import json, os, sys
import numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt, lfilter

SR = 48000; DUR = 24.0; N = int(SR * DUR); BPM = 120; BEAT = 60 / BPM
here = os.path.dirname(os.path.abspath(__file__))
cues = json.load(open(os.path.join(here, "..", "src", "cues.json"), encoding="utf-8"))
rng = np.random.default_rng(7)
t_all = np.arange(N) / SR

def lp(x, f, o=2): return sosfilt(butter(o, min(f, SR / 2 - 100) / (SR / 2), "low", output="sos"), x)
def hp(x, f, o=2): return sosfilt(butter(o, f / (SR / 2), "high", output="sos"), x)
def bp(x, a, b, o=2): return sosfilt(butter(o, [a / (SR / 2), min(b, SR / 2 - 100) / (SR / 2)], "band", output="sos"), x)
def env_ad(n, a, d): e = np.ones(n); na = max(1, int(a * SR)); e[:na] = np.linspace(0, 1, na); e[na:] = np.exp(-np.arange(n - na) / (d * SR)); return e
def place(buf, x, t, g=1.0):
    i = int(t * SR); j = min(len(buf), i + len(x))
    if i < len(buf) and j > i: buf[i:j] += x[: j - i] * g
def saw(f, n, ph=0.0):  # dente de serra limitada em banda (aditiva)
    t = np.arange(n) / SR; out = np.zeros(n); k = 1
    while f * k < SR / 2 * 0.9 and k < 60: out += np.sin(2 * np.pi * f * k * t + ph * k) / k; k += 1
    return out * 0.55
def note(name):
    i = {"C": 0, "C#": 1, "D": 2, "D#": 3, "E": 4, "F": 5, "F#": 6, "G": 7, "G#": 8, "A": 9, "A#": 10, "B": 11}[name[:-1]]
    return 440 * 2 ** ((i - 9) / 12 + int(name[-1]) - 4)
def reverb(x, dec=1.2, mix=0.25):
    n = int(dec * SR); ir = rng.standard_normal(n) * np.exp(-np.arange(n) / (dec * SR / 6)); ir = lp(ir, 6000); ir /= np.sqrt((ir ** 2).sum())
    from scipy.signal import fftconvolve
    return x * (1 - mix) + fftconvolve(x, ir)[: len(x)] * mix

# ------------------------------------------------------------------ bateria
def kick(n=int(0.45 * SR)):
    t = np.arange(n) / SR; f = 48 + 110 * np.exp(-t / 0.035); ph = 2 * np.pi * np.cumsum(f) / SR
    body = np.sin(ph) * np.exp(-t / 0.22); click = hp(rng.standard_normal(n), 3000) * np.exp(-t / 0.003) * 0.35
    return np.tanh((body + click) * 1.6) * 0.95
def clap(n=int(0.35 * SR)):
    x = np.zeros(n); nz = bp(rng.standard_normal(n), 900, 4500)
    for d in (0, 0.011, 0.022): i = int(d * SR); x[i:] += nz[: n - i] * np.exp(-np.arange(n - i) / (0.012 * SR))
    x += nz * np.exp(-np.arange(n) / (0.09 * SR)) * 0.6
    return reverb(x, 0.6, 0.18) * 0.55
def hat(open_=False):
    n = int((0.22 if open_ else 0.05) * SR); return hp(rng.standard_normal(n), 7500, 4) * np.exp(-np.arange(n) / ((0.07 if open_ else 0.012) * SR)) * (0.22 if open_ else 0.18)

drums = np.zeros(N); side = np.ones(N)  # side = envelope de sidechain (bombeamento do kick)
K = kick(); C = clap(); HC = hat(); HO = hat(True)
def add_kick(t):
    place(drums, K, t); i = int(t * SR); n = int(0.28 * SR); j = min(N, i + n)
    side[i:j] = np.minimum(side[i:j], 1 - 0.75 * np.exp(-np.arange(j - i) / (0.07 * SR)))
beats = np.arange(0, DUR, BEAT)
for b in beats:
    sec = b
    if sec < 3:                      # gancho: kick em todo tempo, hat aberto no contratempo
        add_kick(b); place(drums, HO, b + BEAT / 2, 0.8)
    elif sec < 7:                    # problema: tensão — kick 4/4, clap no 2 e 4, hats em 16
        add_kick(b)
        if int(round(b / BEAT)) % 2 == 1: place(drums, C, b)
        for s in range(4): place(drums, HC, b + s * BEAT / 4, 0.7 + 0.3 * (s == 2))
    elif sec < 17:                   # solução + histórico: groove cheio
        add_kick(b)
        if int(round(b / BEAT)) % 2 == 1: place(drums, C, b)
        place(drums, HC, b + BEAT / 4, 0.8); place(drums, HO, b + BEAT / 2, 0.9); place(drums, HC, b + 3 * BEAT / 4, 0.7)
    elif sec < 20:                   # COMPARE / ANALISE / ECONOMIZE: batidas de impacto + rufo de construção
        if sec in (17.0, 18.0, 19.0) or abs(sec - 18.5) < 1e-6: add_kick(b)
        place(drums, HC, b + BEAT / 2, 0.8)
    else:                            # final
        if sec < 23: add_kick(b); place(drums, HO, b + BEAT / 2, 0.8)
        if sec < 23 and int(round(b / BEAT)) % 2 == 1: place(drums, C, b)
add_kick(23.0)
for i, t in enumerate(np.arange(19.0, 20.0, BEAT / 4)):  # rufo de caixa acelerando para o final
    place(drums, C, t, 0.25 + 0.6 * i / 8)
for t in (6.0,): pass

# ------------------------------------------------------------------ harmonia (acordes por compasso de 2 s)
def chord_at(t):
    if t < 7: return ["A2", ["A3", "C4", "E4"]] if (t // 2) % 2 == 0 else ["F2", ["F3", "A3", "C4"]]
    prog = [("C2", ["C4", "E4", "G4"]), ("G2", ["B3", "D4", "G4"]), ("A2", ["A3", "C4", "E4"]), ("F2", ["A3", "C4", "F4"])]
    if t >= 20: return ("F2", ["A3", "C4", "F4"]) if t < 21 else ("G2", ["B3", "D4", "G4"]) if t < 22 else ("C2", ["C4", "E4", "G4"])
    return prog[int((t - 7) // 2) % 4]
bass = np.zeros(N); pad = np.zeros((N, 2)); arp = np.zeros(N)
step = BEAT / 2
for t in np.arange(0, DUR, step):
    if t >= 23.25: break
    root, tones = chord_at(t)
    n = int(step * SR * 0.95); f = note(root)
    x = (saw(f, n) * 0.5 + np.sin(2 * np.pi * f / 2 * np.arange(n) / SR) * 0.8) * env_ad(n, 0.004, 0.18)
    if 17 <= t < 20 and t not in (17.0, 18.0, 19.0): x *= 0.35
    place(bass, x, t)
# pad: um bloco por meio compasso, supersaw em estéreo
for t in np.arange(0, 23.5, 1.0):
    root, tones = chord_at(t); n = int(1.0 * SR)
    for side_i, det in ((0, -1), (1, 1)):
        x = np.zeros(n)
        for tn in tones:
            for d in (-0.12, 0.0, 0.12): x += saw(note(tn) * 2 ** (det * d / 12 * 0.5 + d / 12 * 0.08), n, ph=rng.random() * 6)
        e = env_ad(n, 0.02, 2.0); x *= e / (len(tones) * 3)
        pad[int(t * SR): int(t * SR) + n, side_i] += x[: max(0, min(n, N - int(t * SR)))]
# arpejo (16 avos) na solução/histórico e de volta no final
for t in [*np.arange(7.0, 17.0, BEAT / 4), *np.arange(20.0, 23.0, BEAT / 4)]:
    root, tones = chord_at(t); seq = [tones[0], tones[1], tones[2], tones[1]]
    tn = seq[int(round((t - 7) / (BEAT / 4))) % 4]; f = note(tn) * 2 * (2 if t >= 20 else 1)
    n = int(0.12 * SR); x = np.sign(np.sin(2 * np.pi * f * np.arange(n) / SR)) * 0.5 + saw(f, n) * 0.5
    place(arp, lp(x, 3500) * env_ad(n, 0.002, 0.05) * 0.16, t)

# prato de ataque nas viradas e motivo melódico do final (antecipa a assinatura sonora)
crash = np.zeros(N)
def s_crash(d=2.2):
    n = int(d * SR); x = hp(rng.standard_normal(n), 5000, 2) * np.exp(-np.arange(n) / (0.6 * SR)); return reverb(x, 1.2, 0.3) * 0.35
for tc in (7.0, 20.0): place(crash, s_crash(), tc)
lead = np.zeros(N)
for tl, nm, d in ((20.0, "G5", 0.5), (20.5, "C6", 0.5), (21.0, "E6", 0.75), (21.75, "D6", 0.25), (22.0, "C6", 1.0)):
    n = int(d * SR); f = note(nm); x = (saw(f, n) * 0.6 + np.sin(2 * np.pi * f * np.arange(n) / SR) * 0.6) * env_ad(n, 0.01, d * 0.8)
    place(lead, lp(x, 5000) * 0.22, tl)
lead = reverb(lead, 1.3, 0.3)

# filtros por seção: tenso e fechado até 7 s; abre na virada; abre tudo no final
def section_filter(x, f_lo, f_hi, t0, t1):
    a, b = int(t0 * SR), int(t1 * SR); seg = x[a:b]
    out = np.zeros_like(seg); n = len(seg); chunk = int(0.05 * SR)
    for c in range(0, n, chunk):
        f = f_lo + (f_hi - f_lo) * (c / max(1, n)); out[c:c + chunk] = lp(seg[c:c + chunk], f, 2)
    x[a:b] = out
for ch in range(2):
    section_filter(pad[:, ch], 700, 1600, 0, 7)        # tensão: fechado, abrindo um pouco
    section_filter(pad[:, ch], 2600, 3200, 7, 17)
    section_filter(pad[:, ch], 1400, 5200, 17, 20)     # construção: abre
    section_filter(pad[:, ch], 5200, 5200, 20, 24)
bass = lp(bass, 900)
music = np.zeros((N, 2))
# crescimento progressivo: cada seção um pouco mais cheia (ganho do pad/arpejo por tempo)
grow = np.interp(t_all, [0, 7, 7.01, 17, 20, 24], [0.85, 0.9, 1.0, 1.05, 1.25, 1.25])
music[:, 0] += drums * 0.9 + bass * side * 0.55 + arp * side * 0.9 * grow + pad[:, 0] * side * 0.5 * grow + crash + lead * side
music[:, 1] += drums * 0.9 + bass * side * 0.55 + np.roll(arp, int(0.012 * SR)) * side * 0.9 * grow + pad[:, 1] * side * 0.5 * grow + np.roll(crash, 240) + np.roll(lead, int(0.009 * SR)) * side
# quebra antes do "NUNCA MAIS!" (6,0–6,25) e respiro antes da virada
for a, b, g in ((6.0, 6.25, 0.15),):
    i, j = int(a * SR), int(b * SR); music[i:j] *= g
# fade-out final
fo = int(0.7 * SR); music[-fo:] *= np.linspace(1, 0, fo)[:, None]

# ------------------------------------------------------------------ efeitos sonoros (stem separado)
def s_impacto(seco=False):
    n = int((0.5 if seco else 1.6) * SR); t = np.arange(n) / SR
    sub = np.sin(2 * np.pi * np.cumsum(70 * np.exp(-t / 0.25) + 32) / SR) * np.exp(-t / (0.18 if seco else 0.5))
    nz = lp(rng.standard_normal(n), 2500) * np.exp(-t / (0.05 if seco else 0.25)) * 0.6
    return np.tanh((sub + nz) * 1.5) * 0.9
def s_whoosh(d=0.6, f0=300, f1=4000, grave=False):
    n = int(d * SR); x = rng.standard_normal(n); out = np.zeros(n); ch = int(0.01 * SR)
    for c in range(0, n, ch):
        p = c / n; f = f0 * (f1 / f0) ** p; out[c:c + ch] = bp(x[c:c + ch], max(80, f * 0.6), f * 1.4, 2)
    e = np.sin(np.pi * np.linspace(0, 1, n)) ** 1.5
    if grave: out = lp(out, 1200) * 1.4
    return out * e * 0.7
def s_pop():
    n = int(0.12 * SR); t = np.arange(n) / SR; f = 900 * np.exp(-t / 0.02) + 300
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.03) * 0.7
def s_tick(): n = int(0.03 * SR); return hp(rng.standard_normal(n), 2500) * np.exp(-np.arange(n) / (0.004 * SR)) * 0.6
def tone(f, d, dec, kind="sine"):
    n = int(d * SR); t = np.arange(n) / SR
    x = np.sin(2 * np.pi * f * t + (2.2 * np.sin(2 * np.pi * f * 2.0 * t) * np.exp(-t / 0.2) if kind == "fm" else 0))
    return x * env_ad(n, 0.003, dec)
def s_notif(): return np.concatenate([tone(1318, 0.09, 0.05, "fm"), tone(1760, 0.22, 0.09, "fm")]) * 0.45
def s_ding(): return reverb(tone(1568, 0.9, 0.35, "fm") * 0.4 + tone(2349, 0.9, 0.25) * 0.15, 1.0, 0.3)
def s_confirma(): return reverb(np.concatenate([tone(988, 0.08, 0.05, "fm"), tone(1319, 0.35, 0.15, "fm")]) * 0.5, 0.8, 0.25)
def s_clique(): n = int(0.04 * SR); return bp(rng.standard_normal(n), 1500, 6000) * np.exp(-np.arange(n) / (0.005 * SR)) * 0.8
def s_teclas():
    x = np.zeros(int(0.7 * SR))
    for i in range(10): place(x, s_clique() * (0.5 + 0.3 * rng.random()), i * 0.065 + rng.random() * 0.012)
    return x
def s_boing():
    n = int(0.35 * SR); t = np.arange(n) / SR; f = 260 + 140 * np.sin(2 * np.pi * 9 * t) * np.exp(-t / 0.15)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.12) * 0.5
def s_revelacao(curta=False):
    d = 0.9 if curta else 1.6; n = int(d * SR); t = np.arange(n) / SR; x = np.zeros(n)
    for f in (523.25, 659.25, 783.99, 1046.5): x += np.sin(2 * np.pi * f * t) * np.exp(-t / (d * 0.45)) * (1 - np.exp(-t / 0.01))
    sh = hp(rng.standard_normal(n), 6000) * np.exp(-t / (d * 0.3)) * 0.15
    return reverb((x / 4 + sh) * 0.6, 1.4, 0.35)
def s_riser(d=0.5):
    n = int(d * SR); t = np.arange(n) / SR; f = 200 * (8 ** (t / d))
    x = saw(1, n) * 0; x = np.sin(2 * np.pi * np.cumsum(f) / SR) * 0.3 + bp(rng.standard_normal(n), 2000, 9000) * 0.4
    return x * (t / d) ** 2 * 0.7
def s_blips():
    x = np.zeros(int(0.5 * SR))
    for i, f in enumerate((660, 880, 1100, 1320)): place(x, tone(f, 0.09, 0.04) * 0.4, i * 0.07)
    return x
def s_moedas():
    x = np.zeros(int(0.9 * SR))
    for i in range(7):
        f = 2600 + rng.random() * 1800; place(x, (tone(f, 0.25, 0.08, "fm") * 0.25 + tone(f * 1.5, 0.25, 0.05) * 0.1), i * 0.045 + rng.random() * 0.02)
    return reverb(x, 0.7, 0.2)
def s_brilho():
    n = int(0.8 * SR); x = np.zeros(n)
    for i in range(12): place(x, tone(3000 + 2500 * rng.random(), 0.2, 0.06) * 0.08, rng.random() * 0.5)
    return reverb(x, 0.9, 0.35)
def s_assinatura():
    # assinatura sonora: 3 notas ascendentes (sol–dó–mi) em sino FM + sub, resolvendo em dó maior
    x = np.zeros(int(1.8 * SR))
    for i, f in enumerate((783.99, 1046.5, 1318.5)): place(x, tone(f, 1.4, 0.45 - i * 0.05, "fm") * 0.32, i * 0.11)
    place(x, tone(130.81, 1.2, 0.4) * 0.5, 0.22)
    return reverb(x, 1.6, 0.3)
LIB = {"impacto": lambda: s_impacto(), "impacto_seco": lambda: s_impacto(True), "whoosh": lambda: s_whoosh(), "whoosh_curto": lambda: s_whoosh(0.32, 600, 6000),
       "whoosh_grave": lambda: s_whoosh(0.5, 120, 1500, True), "pop": s_pop, "tick": s_tick, "notif": s_notif, "ding": s_ding, "confirma": s_confirma, "clique": s_clique,
       "teclas": s_teclas, "boing": s_boing, "revelacao": lambda: s_revelacao(), "revelacao_curta": lambda: s_revelacao(True), "riser_curto": lambda: s_riser(0.45),
       "blips": s_blips, "moedas": s_moedas, "brilho": s_brilho, "assinatura": s_assinatura}
fx = np.zeros((N, 2))
for c in cues["sfx"]:
    x = LIB[c["k"]](); g = 10 ** (c["g"] / 20)
    if c["k"].startswith("whoosh"):  # whoosh atravessa o estéreo
        pan = np.linspace(-0.6, 0.6, len(x)); l, r = x * np.sqrt((1 - pan) / 2), x * np.sqrt((1 + pan) / 2)
    else: l = r = x * 0.75
    for ch, y in ((0, l), (1, r)): place(fx[:, ch], y, c["t"], g)

def norm_peak(x, db): p = np.abs(x).max(); return x / p * 10 ** (db / 20) if p > 0 else x
sf.write(os.path.join(here, "trilha.wav"), norm_peak(music, -1.5).astype(np.float32), SR)
sf.write(os.path.join(here, "efeitos.wav"), norm_peak(fx, -3.0).astype(np.float32), SR)
print("ok", N / SR, "s")
