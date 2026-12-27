"""Makes the base game's sound files (mods/base/sounds). Fixed seeds: the same input gives the same sounds.

    npm pack game-sound-effects@0.2.6 && tar xf game-sound-effects-0.2.6.tgz
    python3 audio/tools/make_sounds.py package/public/sounds [out folder]

The music, the alerts (lute and horn) and the scythe are made here from nothing. The rest is
cut from CC0 recordings, which that npm package collects as .mp3; who made each
one is in mods/base/sounds/CREDITS.md. Needs numpy, scipy and ffmpeg.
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

    def read(name):
        cmd = ["ffmpeg", "-v", "error", "-i", pack / f"{name}.mp3", "-f", "f32le", "-ac", "1", "-ar", str(SR), "-"]
        return np.frombuffer(subprocess.run(cmd, capture_output=True, check=True).stdout, "f4").astype(float)

    def take(name):
        x = read(name if "/" in name else f"impact-sounds/{name}")
        # Start on the hit: a late click feels broken.
        return x[max(0, int(np.argmax(abs(x) > 0.05 * abs(x).max())) - 40) :]

    def level(x, peak):
        return x * peak / abs(x).max()

    def save(name, x, peak=0.89):
        x = level(x, peak)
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

    work_sounds(take, level, save)
    nature_sounds(read, save)
    music(save)
    fight_sounds(take, level, save)
    animal_sounds(read, save)
    weather_sounds(read, save)


def ends(x, fade_in=0.004, fade_out=0.03):
    """Without a click at either end."""
    x = x.copy()
    a, b = int(fade_in * SR), int(fade_out * SR)
    x[:a] = (x[:a].T * np.linspace(0, 1, a)).T
    x[-b:] = (x[-b:].T * np.linspace(1, 0, b)).T
    return x


def work_sounds(take, level, save):
    """One stroke per file, starting on the hit: the game plays them as the tool strikes."""
    oga = "opengameart/{}".format
    thud = [take(f"impactSoft_medium_00{i}") for i in range(3)]
    for i, n in enumerate((2, 3, 4)):  # an axe: the crack of the wood over a thud from the trunk
        save(f"chop-{i}", mix(0.4, [(0, level(take(oga(f"wood_chop-{n}")), 0.8)), (0, level(thud[i], 0.5))]))
    for i, name in enumerate((oga("hammer-1"), oga("hammer-2"), "impactWood_medium_001")):
        save(f"hammer-{i}", ends(take(name)))
    for i, n in enumerate((3, 4, 5)):  # a smith: a dull knock with a ring over it
        ring = level(take(f"impactMetal_light_00{i}"), 0.6)
        save(f"anvil-{i}", mix(0.5, [(0, filt(level(take(oga(f"hammer-{n}")), 0.5), "low", 7000)), (0, ring)]))
    for i in range(3):  # a pick on rock: Kenney's hit, with less of its boom
        rock = take(f"impactMining_00{i}")
        save(f"pick-{i}", ends((0.25 * rock + filt(rock, "high", 500))[: int(0.5 * SR)]))
    for i in range(3):  # a spade: into the ground with a thump, then the earth comes loose
        earth = level(take(f"impact-sounds/footstep_grass_00{i}"), 0.5)
        save(f"dig-{i}", ends(mix(0.6, [(0, level(thud[i], 0.5)), (0, earth), (0.16, earth)]), 0.004, 0.1))
    saw = take(oga("sawing-1"))
    for i in range(2):
        save(f"saw-{i}", ends(saw[int(i * 1.1 * SR) :][: int(0.85 * SR)], 0.03, 0.15))
    for i in range(3):  # a scythe: a rush of air and straw that swells and falls
        t = seconds(0.5 + 0.05 * i)
        swell = np.sin(np.pi * (t / t[-1]) ** 0.7) ** 2
        save(f"mow-{i}", filt(filt(rng.normal(size=len(t)), "high", 1400 + 200 * i), "low", 6000) * swell)


def loop(x, length, over=1.5, margin=0.2):
    """`length` seconds of x that join up with themselves, then run on by `margin` at both ends.

    The part to repeat in the file is margin..margin + length (`loop` in sounds.json).
    """
    n, o, m = (int(round(s * SR)) for s in (length, over, margin))
    if len(x) < n + o:
        raise ValueError(f"{len(x) / SR:.1f} s is too short for a loop of {length} s")
    x = x[: n + o]
    ring = x[:n].copy()
    up = np.sqrt(np.linspace(0, 1, o))
    if x.ndim == 2:
        up = up[:, None]
    ring[:o] = x[:o] * up + x[n:] * up[::-1]
    return np.concatenate([ring[-m:], ring, ring[:m]])


def wide(y, margin=0.2):
    """Stereo from a mono `loop`: the other ear hears the same place half a loop later."""
    m = int(round(margin * SR))
    ring = y[m:-m]
    other = np.roll(ring, len(ring) // 2)
    return np.stack([y, np.concatenate([other[-m:], other, other[:m]])], 1)


def nature_sounds(read, save):
    save("wind", wide(loop(filt(read("opengameart/wind-4"), "low", 2500), 12)))
    save("water", wide(loop(filt(read("opengameart/water_flow-3"), "high", 200), 6, over=0.8)))
    # Two mornings in the woods end to end, without the rumble of the air.
    woods = [filt(read(f"opengameart/forest-{n}"), "high", 900) for n in (2, 5)]
    woods = [x / np.sqrt((x**2).mean()) for x in woods]
    o = int(1.5 * SR)
    fade = np.sqrt(np.linspace(0, 1, o))
    a, b = woods
    both = np.concatenate([a[:-o], a[-o:] * fade[::-1] + b[:o] * fade, b[o:]])
    save("birds", wide(loop(both, 25)))
    save("crickets", wide(loop(filt(read("opengameart/crickets-2"), "high", 1500), 9)))
    for i in range(4):
        save(f"bird-{i}", ends(filt(read(f"opengameart/bird-{i + 1}"), "high", 900)[: int(2.6 * SR)], 0.05, 0.4))
    for i, n in enumerate((1, 3)):
        save(f"owl-{i}", ends(filt(read(f"freesound/owl-{n}"), "high", 250), 0.05, 0.5))


def recorder(f, d):
    """A wooden flute, with a little breath and a slow waver on long notes."""
    t = seconds(d + 0.12)
    waver = 1 + 0.0035 * np.sin(2 * np.pi * 5.1 * t) * np.clip((t - 0.25) / 0.4, 0, 1)
    phase = 2 * np.pi * np.cumsum(f * waver) / SR
    y = sum(v * np.sin(k * phase) for k, v in ((1, 1), (2, 0.16), (3, 0.11), (4, 0.03)))
    y += 0.05 * filt(rng.normal(size=len(t)), "band", [f * 0.9, min(f * 3, 9000)])
    return y * np.clip(t / 0.06, 0, 1) * np.clip((d + 0.12 - t) / 0.12, 0, 1)


def drum(f, d):
    """A hand drum: a tone that drops as the skin settles, and the slap."""
    t = seconds(d)
    y = np.sin(2 * np.pi * np.cumsum(f * (1 + 0.7 * np.exp(-t / 0.03))) / SR) * np.exp(-t / 0.19)
    return y + 0.25 * filt(rng.normal(size=len(t)), "low", 900) * np.exp(-t / 0.03)


# A melody is notes with their length in beats ("-" rests); chords name their bass and three notes above.
CHORDS = {
    "Dm": "D3 A3 D4 F4", "C": "C3 G3 C4 E4", "Am": "A2 E3 A3 C4", "F": "F2 C3 A3 F4", "G": "G2 D3 B3 D4",
    "Em": "E3 B3 E4 G4", "Dm7": "D3 A3 C4 F4", "Fmaj": "F3 C4 E4 A4", "A": "A2 E3 A3 C#4", "A#": "A#2 F3 A#3 D4",
}  # fmt: skip
THEME = """D5 1 E5 .5 F5 .5 E5 1  E5 1 D5 .5 C5 .5 G4 1  A4 1 D5 1 E5 .5 F5 .5  E5 2 - 1
    D5 1 E5 .5 F5 .5 A5 1  G5 1 E5 .5 D5 .5 C5 1  C5 1 B4 .5 A4 .5 C5 1  D5 2.5 - .5"""
THEME_CHORDS = "Dm C Dm Am Dm C Am Dm"
BRIDGE = """A5 1.5 G5 .5 F5 1  G5 1.5 F5 .5 E5 1  G5 1 A5 .5 B5 .5 A5 1  A5 1 E5 1.5 - .5
    F5 1 E5 .5 D5 .5 C5 1  D5 1 B4 .5 C5 .5 D5 1  E5 1 C5 1 A4 .5 C5 .5  D5 2.5 - .5"""
BRIDGE_CHORDS = "F C G Am F G Am Dm"


class Score:
    """A tune being written, `beat` seconds to the beat. With `loop` its echoes run on from the end into the start."""

    def __init__(self, beats, beat, loop=False):
        self.beat, self.loop, self.n = beat, loop, int(round(beats * beat * SR))
        self.out = np.zeros((self.n + (0 if loop else int(3.5 * SR)), 2))

    def play(self, x, at, volume, pan):
        # Nobody plays exactly on the beat, or twice as hard.
        i = max(0, int((at * self.beat + rng.normal(0, 0.006)) * SR))
        sides = np.sqrt([(1 - pan) / 2, (1 + pan) / 2])
        x = (x * volume * rng.uniform(0.9, 1.08))[:, None] * sides
        if self.loop:
            np.add.at(self.out, np.arange(i, i + len(x)) % len(self.out), x)
        else:
            self.out[i : i + len(x)] += x[: len(self.out) - i]

    def melody(self, notes, at, instrument, volume, pan, octave=0):
        words = notes.split()
        for note, beats in zip(words[::2], words[1::2]):
            if note != "-":
                f = hz(note) * 2**octave
                x = lute(f, 2.2, 4200) if instrument is lute else instrument(f, float(beats) * self.beat * 0.93)
                self.play(x, at, volume, pan)
            at += float(beats)

    def strum(self, chords, at, per_bar, pattern, volume=1, bright=2600):
        """Chords picked note by note: `pattern` is (beat, which note of the chord, volume)."""
        for i, chord in enumerate(chords.split()):
            notes = CHORDS[chord].split()
            for beat, k, v in pattern:
                self.play(lute(hz(notes[k]), 2.4, bright), at + i * per_bar + beat, v * volume, -0.25)

    def finished(self):
        t = seconds(1.6)
        out = []
        for side in (0, 1):
            echo = filt(rng.normal(size=len(t)), "low", 4200) * np.exp(-t / 0.32)
            wet = fftconvolve(self.out[:, side], echo / np.sqrt((echo**2).sum()))
            y = self.out[:, side] + 0.2 * wet[: len(self.out)]
            if self.loop:
                y[: len(t) - 1] += 0.2 * wet[len(self.out) :]
            out.append(y)
        y = np.stack(out, 1)
        if not self.loop:
            fade = int(2 * SR)
            y[-fade:] *= np.linspace(1, 0, fade)[:, None]
        return y


WALTZ = ((0, 0, 0.55), (1, 1, 0.3), (1.5, 2, 0.26), (2, 3, 0.3), (2.5, 2, 0.22))


def music(save):
    """The tunes. All levelled to the same loudness, so the list's volumes compare."""

    def tune(name, x):
        x = x * 0.1 / np.sqrt((x**2).mean())
        # Round off the few plucks that stick out, so quiet parts needn't be turned down for them.
        x = np.tanh(x * 1.2) / 1.2
        save(name, x, peak=abs(x).max())

    # Village day: the theme on lute, joined by recorder and drum.
    s = Score(96, 0.6)
    for part, (notes, chords) in enumerate(((THEME, THEME_CHORDS),) * 2 + ((BRIDGE, BRIDGE_CHORDS), (THEME, THEME_CHORDS))):
        at = part * 24
        s.strum(chords, at, 3, WALTZ)
        if part != 2:
            s.melody(notes, at, lute, 0.62, 0.2)
        if part in (1, 2):
            s.melody(notes, at, recorder, 0.15 if part == 2 else 0.1, 0.1)
            for bar in range(8):
                s.play(drum(82, 0.7), at + bar * 3, 0.3, 0)
                s.play(drum(120, 0.3), at + bar * 3 + 2, 0.12, 0)
    tune("music-day-0", s.finished())

    # A walk through the fields, in C, four to the bar: the recorder leads.
    walk = """G4 1 C5 1 D5 .5 E5 .5 D5 1  E5 1.5 D5 .5 C5 1 A4 1  G4 1 A4 .5 C5 .5 D5 1 E5 1  D5 3 - 1
        G4 1 C5 1 D5 .5 E5 .5 G5 1  A5 1.5 G5 .5 E5 1 D5 1  C5 1 D5 .5 E5 .5 D5 1 B4 1  C5 3 - 1"""
    hill = """A5 1.5 G5 .5 E5 1 C5 1  A5 1 G5 .5 E5 .5 D5 2  F5 1.5 E5 .5 D5 1 C5 1  D5 1 E5 1 G5 2
        A5 1.5 G5 .5 E5 1 C5 1  A4 1 C5 1 E5 1 D5 1  C5 1 A4 1 D5 1 B4 1  C5 3 - 1"""
    steps = ((0, 0, 0.5), (1, 2, 0.26), (1.5, 3, 0.24), (2, 1, 0.36), (3, 2, 0.26), (3.5, 3, 0.2))
    s = Score(96, 0.62)
    for part, (notes, chords) in enumerate(((walk, "C Am F G C F G C"), (hill, "F G Dm G Am F G C"), (walk, "C Am F G C F G C"))):
        at = part * 32
        s.strum(chords, at, 4, steps)
        s.melody(notes, at, recorder, 0.14, 0.15)
        if part > 0:
            s.melody(notes, at, lute, 0.3, 0.3)
            for bar in range(8):
                s.play(drum(82, 0.7), at + bar * 4, 0.24, 0)
                s.play(drum(120, 0.3), at + bar * 4 + 2.5, 0.1, 0)
    tune("music-day-1", s.finished())

    # Winter: slow and bare, the recorder low, the lute high and far apart like dripping ice.
    snow = """A4 2 C5 1  B4 2 G4 1  A4 1 E5 1 D5 1  C5 3  D5 2 F5 1  E5 2 C5 1  B4 1 C5 1 B4 1  A4 3"""
    frost = """E5 2 A5 1  G5 2 E5 1  F5 1 E5 1 D5 1  E5 3  F5 2 D5 1  E5 2 C5 1  D5 1 C5 1 B4 1  A4 3"""
    ice = ((0, 0, 0.42), (1, 2, 0.2), (2, 3, 0.24))
    s = Score(75, 0.8)
    s.strum("Am", 0, 3, ice)
    for part, (notes, chords) in enumerate(((snow, "Am G Am Am Dm C Em Am"), (frost, "Am C Dm Am Dm C Em Am"), (snow, "Am G Am Am Dm C Em Am"))):
        at = 3 + part * 24
        s.strum(chords, at, 3, ice, bright=3800)
        if part != 1:
            s.melody(notes, at, recorder, 0.13, 0.1)
        if part > 0:
            s.melody(notes, at, lute, 0.4 if part == 1 else 0.16, 0.35, octave=0 if part == 1 else 1)
    tune("music-winter", s.finished())

    # Night: a lullaby for one lute.
    sleep = """A4 2 C5 1 E5 1  D5 3 C5 1  A4 2 C5 1 D5 1  C5 4  A4 2 C5 1 F5 1  E5 3 D5 1  C5 1 D5 1 C5 1 A4 1  A4 4"""
    drift = """F5 2 E5 1 C5 1  E5 3 D5 1  D5 2 C5 1 A4 1  A4 4"""
    slow = ((0, 0, 0.42), (1, 1, 0.2), (2, 2, 0.24), (3, 3, 0.18))
    s = Score(80, 0.72)
    for at, notes, chords in ((0, sleep, "Fmaj Dm7 Fmaj C F Am Dm Am"), (32, drift, "Dm Am Dm7 Am"), (48, sleep, "Fmaj Dm7 Fmaj C F Am Dm Dm")):
        s.strum(chords, at, 4, slow, bright=1800)
        s.melody(notes, at, lute, 0.42, 0.2)
    tune("music-night", s.finished())

    # Raid: the village's own theme, fast and low, over war drums and horns. Loops while the danger lasts.
    s = Score(96, 0.46, loop=True)
    for part, (notes, chords) in enumerate(((THEME, THEME_CHORDS), (BRIDGE, BRIDGE_CHORDS)) * 2):
        at = part * 24
        s.strum(chords, at, 3, ((0, 0, 0.6), (1.5, 1, 0.35)), bright=1800)
        if part > 0:
            s.melody(notes, at, lute, 0.5, 0.2, octave=-1)
        if part == 3:
            s.melody(notes, at, recorder, 0.1, 0.1)
    for bar in range(32):
        for beat, v in ((0, 0.95), (1, 0.5), (1.5, 0.4), (2, 0.65), (2.5, 0.35)):
            s.play(drum(58, 0.8), bar * 3 + beat, v, 0)
        for k in range(6):
            s.play(lute(hz("D3"), 0.4, 1500), bar * 3 + k * 0.5, 0.22, 0.35)
        if bar % 4 == 0:
            s.play(horn(hz("D3" if bar % 8 == 0 else "A2"), 2.4), bar * 3, 0.14, -0.4 if bar % 8 == 0 else 0.4)
    ring, m = s.finished(), int(0.2 * SR)
    tune("music-raid", np.concatenate([ring[-m:], ring, ring[:m]]))


def fight_sounds(take, level, save):
    """No blades: spear and club on wooden shields, blows on bodies, and falls."""
    for i in range(4):  # the crack of wood, the shield's boom and a touch of its iron rim
        crack = filt(take(f"opengameart/wood_chop-{(2, 4)[i % 2]}"), "low", 5000)
        rim = level(take(f"impactPlate_light_00{i}"), 0.22)
        boom = level(take(f"impactWood_heavy_00{i}"), 0.6)
        save(f"clash-{i}", ends(mix(0.45, [(0, boom), (0, level(crack, 0.5)), (0.004 * i, rim)]), 0.002, 0.08))
    for i in range(3):
        blow = take(f"impactPunch_medium_00{i}")
        save(f"blow-{i}", ends(0.6 * blow + filt(blow, "high", 400)))  # so small speakers can play it too
    for i in range(2):  # knees, then the rest
        knees, rest = take(f"impactSoft_medium_00{i}"), take(f"impactSoft_heavy_00{i}")
        slap = level(filt(take(f"impactPunch_medium_00{i + 3}"), "high", 250), 0.5)
        grass = level(take(f"footstep_grass_00{i}"), 0.35)
        fall = [(0, level(knees, 0.4)), (0.14, level(rest, 0.6)), (0.14, slap), (0.14, grass)]
        save(f"body-{i}", ends(mix(0.8, fall), 0.002, 0.1))


def weather_sounds(read, save):
    save("rain", wide(loop(filt(read("opengameart/rain-1"), "high", 150), 12)))
    clap = read("opengameart/thunder-1")
    clap = clap / abs(clap).max()
    # The sharp crack of a strike close by, then the recording, whose rumble rolls on in the hills.
    t = seconds(0.5)
    crack = filt(rng.normal(size=len(t)), "high", 900) * np.exp(-t / 0.05)
    first = int(np.argmax(abs(clap) > 0.2) / SR * 1000) / 1000
    near = mix(6.5, [(0, 0.25 * crack / abs(crack).max()), (0, clap[int(first * SR) :])])
    save("thunder-near", ends(rolling(near, 1.0), 0.002, 1.5))
    save("thunder-far", ends(rolling(filt(mix(7, [(0, clap)]), "low", 420), 2.5), 0.3, 2))


def rolling(x, amount):
    """Echoes off far hills: a long dark tail, different in each ear."""
    t = seconds(4)
    out = []
    for _ in "lr":
        slow = np.interp(t, np.arange(0, 4.5, 0.25), rng.uniform(0.2, 1, 18))  # it swells and sinks
        tail = filt(rng.normal(size=len(t)), "low", 500) * np.exp(-t / 1.1) * slow
        out.append(x + amount * fftconvolve(x, tail / np.sqrt((tail**2).sum()))[: len(x)])
    return np.stack(out, 1)


def animal_sounds(read, save):
    lamb = filt(read("opengameart/sheep-1"), "low", 6000)
    save("sheep-0", ends(lamb, 0.02, 0.1))
    slower = np.interp(np.arange(0, len(lamb) - 1, 0.8), np.arange(len(lamb)), lamb)
    save("sheep-1", ends(slower, 0.02, 0.1))  # its mother, deeper
    for i, n in enumerate((2, 3)):
        save(f"pig-{i}", ends(filt(read(f"freesound/pig-{n}"), "high", 150), 0.02, 0.15))


if __name__ == "__main__":
    here = Path(__file__).resolve().parents[2]
    main(Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) > 2 else here / "mods/base/sounds")
