#!/usr/bin/env python3
"""Ovoz + musiqa + effektlarni storyboard/timeline.json bo'yicha yig'adi.
Chiqish: public/audio/mix.wav (to'liq) va public/audio/mix-nomusic.wav (musiqasiz). Kerak: numpy, scipy, ffmpeg."""
import json, subprocess, sys, tempfile
from pathlib import Path
import numpy as np
from scipy.signal import butter, sosfilt

ROOT = Path(__file__).resolve().parent.parent
# python3 scripts/build-audio.py [storyboard/premiere.json]
BOARD = ROOT / (sys.argv[1] if len(sys.argv) > 1 else "storyboard/timeline.json")
TL = json.loads(BOARD.read_text())
PRE = "premiere-" if BOARD.stem == "premiere" else ""
SR, N = 48000, int(48000 * TL["duration"])
rng = np.random.default_rng(11)
db = lambda g: 10 ** (g / 20)


def load(path, ss=0.0, t=None):
    cmd = ["ffmpeg", "-v", "error", "-ss", str(ss), "-i", str(path)] + (["-t", str(t)] if t else [])
    raw = subprocess.run(cmd + ["-ac", "2", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64)


def sweep_noise(d, f0, f1, shape, q=0.7):
    """Chastotasi suriladigan shovqin: qisqa bloklarda band-pass, ustma-ust qo'shiladi."""
    n, w = int(d * SR), 2048
    out, src, win = np.zeros((n + w, 2)), rng.normal(size=(n + w, 2)), np.hanning(w)[:, None]
    fr = np.fft.rfftfreq(w, 1 / SR)
    for i in range(0, n, w // 2):
        u = i / n
        fc = f0 * (f1 / f0) ** (u if f1 > f0 or f0 > f1 else 0)
        m = np.exp(-0.5 * (np.log2(np.maximum(fr, 1) / fc) / q) ** 2)[:, None]
        out[i : i + w] += np.fft.irfft(np.fft.rfft(src[i : i + w] * win, axis=0) * m, axis=0) * shape(u)
    return out[:n]


def norm(x):
    return x / np.abs(x).max()


def sfx(e):
    s, d = e["s"], e.get("d")
    if s == "click":
        return norm(load(ROOT / "public/audio/sfx/fs-528561.mp3"))
    if s == "chop":
        return norm(load(ROOT / "public/audio/sfx/fs-127197.mp3"))
    if s == "whoosh":
        x = sweep_noise(d, 180, 2400, lambda u: np.sin(np.pi * u) ** 2 * (0.4 + u))
        pan = np.linspace(-0.5, 0.5, len(x))
        return norm(x * np.stack([np.sqrt(0.5 - pan / 2), np.sqrt(0.5 + pan / 2)], 1))
    if s == "swish":
        return norm(sweep_noise(0.32, 1500, 6000, lambda u: np.sin(np.pi * u) ** 3))
    if s == "riser":
        x = norm(sweep_noise(d, 300, 7000, lambda u: u**2.4, 0.5))
        t = np.arange(len(x)) / SR
        f = 110 * 2 ** (2 * t / d)
        tone = np.sin(2 * np.pi * np.cumsum(f) / SR) * (t / d) ** 3 * 0.25
        x += tone[:, None]
        x[-240:] *= np.linspace(1, 0, 240)[:, None]
        return norm(x)
    t = np.arange(int(SR * 2.6)) / SR
    if s == "boom":
        f = 38 + 70 * np.exp(-t * 16)
        x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 3.2)
        x += 0.25 * sosfilt(butter(2, 900, "low", fs=SR, output="sos"), rng.normal(size=len(t))) * np.exp(-t * 28)
        return norm(np.stack([x, x], 1) * np.minimum(1, t / 0.003)[:, None])
    # shimmer: pentatonika qo'ng'iroqchalari
    out = np.zeros((len(t), 2))
    for i, f in enumerate([1174.7, 1480, 1760, 2349.3, 2960, 3520]):
        o = int(i * 0.045 * SR)
        v = sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t * k) for a, r, k in ((1, 1, 3), (0.35, 2.76, 6), (0.15, 5.4, 11)))
        p = 0.5 + 0.35 * (-1) ** i
        out[o:] += (np.stack([v * (1 - p), v * p], 1) * np.minimum(1, t / 0.004)[:, None])[: len(t) - o]
    return norm(out)


def place(bus, x, at):
    i = round(at * SR)
    x = x[: max(0, N - i)]
    bus[i : i + len(x)] += x


fx = np.zeros((N, 2))
for e in TL["sfx"]:
    place(fx, sfx(e) * db(e["g"]), e["at"])

with tempfile.TemporaryDirectory() as d:
    subprocess.run(["python3", str(ROOT / "scripts/build-vo.py"), f"{d}/vo.wav", str(BOARD)], check=True)
    vo = load(f"{d}/vo.wav")
vo = np.pad(vo, ((0, max(0, N - len(vo))), (0, 0)))[:N]

m, press = TL["music"], TL["cues"]["boom" if PRE else "press"]
bgm = load(ROOT / m["file"], m["drop"] - press, TL["duration"] + 0.1)[:N]
t = np.arange(N) / SR
low = sosfilt(butter(2, 1400, "low", fs=SR, output="sos"), bgm, axis=0)
mix = np.clip((t - press + 0.02) / 0.02, 0, 1)[:, None]
bgm = (low * 0.8 * (1 - mix) + bgm * mix) * db(-5.5)
bgm *= (np.clip(t / 1.5, 0, 1) * (1 - 0.35 * np.clip((t - (99 if PRE else 27.4)) / 0.4, 0, 1)) * np.clip((TL["duration"] - t) / 3.2, 0, 1) ** 1.3)[:, None]
# Ovoz ostida musiqa pasayadi (ducking)
env = np.abs(vo).max(1)
k = int(0.02 * SR)
env = np.convolve(env, np.ones(k) / k, "same")
on = (env > 0.02).astype(float)
g, a, r, st = np.empty(N), np.exp(-1 / (0.03 * SR)), np.exp(-1 / (0.28 * SR)), 0.0
for i, v in enumerate(on):
    c = a if v > st else r
    st = c * st + (1 - c) * v
    g[i] = st
duck = 10 ** (-7.5 * g / 20)


def save(x, name):
    pk = np.abs(x).max()
    x = np.tanh(x / 0.95) * 0.95 if pk > 0.95 else x
    p = ROOT / "public/audio" / (PRE + name)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-", "-af",
                    "loudnorm=I=-14.5:TP=-1.5:LRA=11,aresample=48000", "-c:a", "pcm_s16le", str(p)], input=x.astype(np.float32).tobytes(), check=True)


save(vo * 1.15 + bgm * duck[:, None] + fx, "mix.wav")
save(vo * 1.15 + fx, "mix-nomusic.wav")
