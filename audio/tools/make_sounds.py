"""Makes the base game's sound files (mods/base/sounds). Fixed seeds: the same input gives the same sounds.

    python3 audio/tools/make_sounds.py <Kenney "Impact Sounds" folder> [out folder]

The alerts (lute and horn) are made here from nothing. Clicks and building
sounds are cut from Kenney's CC0 pack "Impact Sounds" (kenney.nl/assets/impact-sounds),
as .ogg or .mp3. Needs numpy, scipy and ffmpeg.
"""

import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.signal import butter, fftconvolve, lfilter, sosfilt

SR = 44100
NOTES = {n: i for i, n in enumerate("C C# D D# E F F# G G# A A# B".split())}
rng = np.random.default_rng(7)


def hz(note):
    return 440 * 2 ** ((NOTES[note[:-1]] + 12 * (int(note[-1]) + 1) - 69) / 12)


def filt(x, kind, freq):
    return sosfilt(butter(2, freq, kind, fs=SR, output="sos"), x, axis=0)


def seconds(d):
    return np.arange(int(d * SR)) / SR


def lute(f, d, bright):
    """A plucked string: noise going round a delay line, losing its highs (Karplus-Strong)."""
    period, damp, length = SR / f, 0.3, int(d * SR)
    n = int(period - damp)
    s = period - damp - n
    noise = filt(rng.uniform(-1, 1, n * 3), "low", bright)[n : 2 * n]
    x = np.zeros(length)
    x[:n] = (noise - noise.mean()) / abs(noise).max()
    ring = 10 ** (-3 / (f * min(4.2, 900 / f + 0.9)))
    a = np.zeros(n + 3)
    a[0] = 1
    a[n : n + 3] = -ring * np.convolve([1 - s, s], [1 - damp, damp])
    y = lfilter([1], a, x)
    y += 0.35 * filt(y, "band", [180, 420])  # the wooden body
    fade = int(0.03 * SR)
    y[-fade:] *= np.linspace(1, 0, fade)
    return y


def horn(f, d):
    """A blown horn: harmonics that open up as the breath swells, sliding up into the note."""
    t = seconds(d)
    pitch = f * (1 - 0.055 * np.exp(-t / 0.07)) * (1 + 0.003 * np.sin(2 * np.pi * 4.6 * t))
    phase = 2 * np.pi * np.cumsum(pitch) / SR
    breath = np.clip(t / 0.14, 0, 1) ** 1.3 * np.clip((d - t) / 0.35, 0, 1)
    y = 0.03 * filt(rng.normal(size=len(t)), "band", [300, 1500]) * breath
    for k in range(1, 15):
        body = np.exp(-(((k * f - 520) / 900) ** 2))
        y += np.sin(k * phase) / k**0.75 * breath ** (1 + k * 0.28) * body
    return y


def mix(length, parts):
    out = np.zeros(int(length * SR))
    for at, x in parts:
        i = int(at * SR)
        n = min(len(x), len(out) - i)
        out[i : i + n] += x[:n]
    return out


def room(x):
    """Stereo, with a short echo of a small hall."""
    t = seconds(1.2)
    out = []
    for _ in "lr":
        echo = filt(rng.normal(size=len(t)), "low", 4200) * np.exp(-t / 0.24)
        out.append(x + 0.2 * fftconvolve(x, echo / np.sqrt((echo**2).sum()))[: len(x)])
    y = np.stack(out, 1)
    fade = int(0.05 * SR)
    y[-fade:] *= np.linspace(1, 0, fade)[:, None]
    return y


def main(pack, out):
    out.mkdir(parents=True, exist_ok=True)

    def take(name):
        file = next(p for p in (pack / f"{name}.ogg", pack / f"{name}.mp3") if p.exists())
        cmd = ["ffmpeg", "-v", "error", "-i", file, "-f", "f32le", "-ac", "1", "-ar", str(SR), "-"]
        x = np.frombuffer(subprocess.run(cmd, capture_output=True, check=True).stdout, "f4").astype(float)
        # Start on the hit: a late click feels broken.
        return x[max(0, int(np.argmax(abs(x) > 0.05 * abs(x).max())) - 40) :]

    def level(x, peak):
        return x * peak / abs(x).max()

    def save(name, x):
        x = level(x, 0.89)
        channels = 1 if x.ndim == 1 else 2
        cmd = ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ac", str(channels), "-ar", str(SR), "-i", "-"]
        cmd += ["-b:a", "96k" if channels == 1 else "128k", "-map_metadata", "-1", out / f"{name}.mp3"]
        subprocess.run(cmd, input=x.astype("f4").tobytes(), check=True)

    for i in range(5):
        save(f"click-{i}", take(f"impactWood_light_00{i}"))
    for i in range(2):
        save(f"rotate-{i}", take(f"impactPlank_medium_00{i + 1}"))
    save("refuse", take("impactSoft_medium_000"))
    plank, tap, tap2 = (take(n) for n in ("impactPlank_medium_000", "impactWood_medium_000", "impactWood_medium_002"))
    save("place", mix(0.9, [(0, level(plank, 0.8)), (0.22, level(tap, 0.5)), (0.40, level(tap2, 0.4))]))

    run = [("D4", 0, 1.6), ("A4", 0.12, 1.6), ("D5", 0.24, 1.6), ("F5", 0.36, 1.6), ("A5", 0.5, 1.8)]
    save("alert-good", room(mix(2.4, [(at, lute(hz(n), d, 4200)) for n, at, d in run])))
    save("alert-warn", room(mix(1.6, [(at, lute(hz(n), d, 3000)) for n, at, d in [("A4", 0, 1.2), ("E4", 0.2, 1.4)]])))
    save("alert-danger", room(mix(2.3, [(at, horn(hz(n), d)) for n, at, d in [("D3", 0, 0.55), ("A3", 0.5, 1.3)]])))
    call = [("A2", 0, 1.5), ("A2", 1.6, 0.35), ("D3", 1.95, 2.3)]
    save("alert-raid", room(mix(4.8, [(at, horn(hz(n), d)) for n, at, d in call])))


if __name__ == "__main__":
    here = Path(__file__).resolve().parents[2]
    main(Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) > 2 else here / "mods/base/sounds")
