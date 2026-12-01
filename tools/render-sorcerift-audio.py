"""Render SORCERIFT's original score, environments and cues. Requires NumPy and imageio-ffmpeg."""
from pathlib import Path
import json
import subprocess
import wave

import imageio_ffmpeg
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "audio"
RATE = 32000
SFX_RATE = 24000
RNG = np.random.default_rng(1407)
TAU = 2 * np.pi


def sine(f, t):
    return np.sin(TAU * f * t)


def midi(n):
    return 440 * 2 ** ((n - 69) / 12)


def normalize(signal, level):
    return signal * (level / max(np.max(np.abs(signal)), .0001))


def texture(t, bands):
    raw = RNG.normal(0, 1, len(t))
    bins = np.fft.rfftfreq(len(t), t[1] - t[0])
    lo, hi = bands
    filter_gain = (bins / (bins + lo)) ** 3 / (1 + (bins / hi) ** 4)
    return normalize(np.fft.irfft(np.fft.rfft(raw) * filter_gain, n=len(t)), 1)


def cue(seconds, tones=(), noise=None):
    t = np.arange(round(seconds * SFX_RATE)) / SFX_RATE
    result = np.zeros(len(t))
    for start, lo, hi, strength, decay, overtone in tones:
        u = np.maximum(0, t - start)
        phase = TAU * (hi * u + (lo - hi) * decay * (1 - np.exp(-u / decay)))
        envelope = np.minimum(1, u / .008) * np.exp(-u / decay)
        result += strength * envelope * (np.sin(phase) + overtone * np.sin(2.07 * phase))
    if noise:
        lo, hi, strength, decay = noise
        result += strength * texture(t, (lo, hi)) * np.minimum(1, t / .011) * np.exp(-t / decay)
    end = np.clip((seconds - t) / .033, 0, 1)
    return normalize(np.tanh(result) * end, .72)


def build_cues():
    # Seconds; independent pitch trajectories and resonant layers for each sound family.
    data = {
        "ui": (.12, [(0, 880, 660, .21, .04, .17)], (400, 3400, .09, .021)),
        "select": (.4, [(0, 440, 440, .45, .105, .21), (.075, 659, 659, .35, .105, .13), (.13, 880, 880, .24, .115, .16)], None),
        "unavailable": (.2, [(0, 250, 155, .8, .075, .2)], (240, 1350, .12, .048)),
        "jump": (.27, [(0, 159, 475, .34, .09, .1)], (130, 1600, .7, .10)),
        "double": (.39, [(0, 330, 610, .43, .12, .24), (.045, 620, 980, .24, .10, .13)], (450, 3900, .64, .075)),
        "land": (.20, [(0, 155, 52, .51, .062, .17)], (100, 2200, .61, .064)),
        "land-heavy": (.34, [(0, 106, 43, .75, .10, .18)], (75, 2350, .66, .105)),
        "hurt": (.30, [(0, 157, 72, .63, .103, .21), (.055, 198, 126, .34, .07, .25)], (150, 2500, .39, .075)),
        "shield": (.34, [(0, 700, 294, .58, .10, .33), (.035, 1035, 380, .25, .12, .18)], (580, 2600, .22, .09)),
        "wall": (.21, [(0, 221, 93, .60, .055, .4)], (250, 3700, .64, .055)),
        "prop-damage": (.22, [(0, 112, 72, .45, .057, .42), (.031, 165, 92, .23, .05, .4)], (220, 4900, .76, .067)),
        "prop-break": (.53, [(0, 164, 65, .54, .09, .35), (.09, 194, 82, .25, .11, .43), (.22, 130, 76, .17, .11, .24)], (240, 5600, .85, .16)),
        "enemy-down": (.45, [(0, 420, 180, .62, .12, .23), (.10, 320, 103, .34, .13, .18)], (270, 2100, .34, .105)),
        "player-down": (.68, [(0, 294, 165, .57, .20, .11), (.17, 196, 98, .55, .21, .19), (.3, 163, 82, .29, .20, .13)], (80, 980, .25, .16)),
        "heal": (.58, [(0, 440, 440, .38, .17, .25), (.08, 554, 554, .32, .16, .16), (.17, 659, 659, .37, .19, .23), (.27, 880, 880, .22, .16, .11)], None),
        "regen": (.43, [(0, 392, 392, .50, .12, .13), (.09, 587, 587, .30, .12, .13)], None),
        "alert": (.49, [(0, 294, 294, .58, .14, .33), (.14, 311, 311, .43, .115, .24)], (160, 1500, .20, .14)),
        "wave": (.75, [(0, 147, 147, .6, .26, .4), (.12, 220, 220, .43, .25, .22), (.22, 294, 294, .27, .23, .17)], (110, 720, .31, .22)),
        "wanderer-cast": (.31, [(0, 380, 860, .65, .081, .27), (.019, 860, 440, .37, .088, .14), (.06, 1510, 910, .17, .095, .16)], (670, 4700, .43, .06)),
        "wanderer-hit": (.28, [(0, 819, 340, .56, .08, .31), (.033, 493, 293, .34, .10, .21)], (470, 3900, .46, .067)),
        "fire-cast": (.37, [(0, 168, 68, .72, .13, .37), (.025, 294, 112, .22, .16, .3)], (180, 4800, 1.32, .105)),
        "fire-hit": (.49, [(0, 122, 37, .86, .135, .35), (.044, 161, 64, .32, .14, .27)], (115, 4600, 1.33, .14)),
        "lightning-cast": (.23, [(0, 1310, 790, .56, .050, .53), (.029, 1780, 980, .30, .044, .2), (.062, 960, 620, .24, .050, .39)], (1050, 6400, 1.12, .059)),
        "lightning-hit": (.25, [(0, 1180, 311, .69, .078, .45), (.033, 1590, 540, .19, .07, .25)], (560, 6100, .8, .067)),
        "wizard-cast": (.42, [(0, 261, 348, .59, .18, .28), (.024, 523, 660, .29, .15, .21), (.060, 781, 830, .20, .12, .34)], (220, 1650, .29, .12)),
        "wizard-hit": (.39, [(0, 523, 415, .40, .14, .37), (.047, 697, 524, .30, .13, .24), (.08, 1032, 863, .22, .10, .29)], (580, 5400, .48, .076)),
        "phase-out": (.34, [(0, 520, 120, .6, .12, .15), (.039, 318, 99, .4, .092, .27)], (250, 3100, .79, .13)),
        "phase-in": (.43, [(0, 175, 587, .57, .13, .23), (.057, 386, 587, .40, .15, .38), (.102, 783, 932, .24, .12, .11)], (320, 4750, .64, .083)),
        "meteor-warn": (.63, [(0, 82, 145, .48, .25, .33), (.17, 103, 206, .34, .18, .3), (.32, 155, 290, .23, .14, .28)], (85, 2300, .68, .22)),
        "meteor-fall": (.35, [(0, 680, 91, .56, .105, .47)], (150, 5600, 1.23, .18)),
        "meteor-impact": (.85, [(0, 112, 39, 1.1, .26, .28), (.065, 157, 49, .48, .18, .32)], (80, 5700, 1.45, .26)),
        "chain": (.23, [(0, 1150, 350, .57, .064, .62), (.022, 958, 289, .42, .049, .51)], (660, 6100, 1.15, .07)),
        "prison-open": (.60, [(0, 140, 220, .57, .24, .32), (.092, 277, 330, .43, .19, .18), (.16, 468, 435, .26, .17, .21)], (140, 2300, .45, .15)),
        "prison-close": (.53, [(0, 440, 329, .46, .18, .24), (.12, 329, 165, .32, .17, .15)], (170, 1980, .30, .14)),
    }
    for material, frequency, bands in [
        ("stone", 143, (270, 5900)), ("wood", 185, (190, 3600)), ("earth", 94, (85, 1700))
    ]:
        for take in range(3):
            data[f"step-{material}-{take}"] = (.15, [(0, frequency + take * 17, 53 + take * 14, .36, .037, .34)], (*bands, .82, .047 + .005 * take))
    for mage, tones in {
        "wanderer": [(0, 420, 680, .64, .15, .35), (.1, 260, 520, .42, .17, .21)],
        "fire": [(0, 96, 178, .8, .20, .32), (.09, 164, 182, .44, .19, .26)],
        "lightning": [(0, 661, 880, .66, .10, .5), (.059, 932, 1450, .43, .13, .21)],
        "wizard": [(0, 195, 261, .7, .24, .24), (.10, 389, 440, .35, .19, .19)],
    }.items():
        data[mage + "-ability"] = (.49, tones, (170, 3850, .43, .17))
    for boss, root, grain in [("skywood", 73, 2150), ("marsh", 52, 980), ("citadel", 66, 3700)]:
        notes = {
            "enter": (.94, [(0, root, root, .75, .38, .48), (.13, root * 2.98, root * 3.01, .45, .38, .34)], .27),
            "warning": (.66, [(0, root * 3, root * 5, .61, .21, .48), (.25, root * 4, root * 6, .48, .19, .42)], .19),
            "cast": (.36, [(0, root * 4, root, .71, .14, .58)], .12),
            "special": (.66, [(0, root * 2.2, 43, .9, .26, .40), (.07, root * 4, root, .45, .27, .3)], .24),
            "hurt": (.28, [(0, root * 4.2, root * 2, .76, .09, .48)], .10),
            "phase": (.92, [(0, root, 2 * root, .76, .29, .41), (.23, root * 2.8, root * 4.8, .5, .31, .44)], .21),
            "defeat": (1.10, [(0, root * 3, root, .7, .34, .3), (.22, root * 2, root * .8, .51, .37, .41)], .32),
        }
        for action, (length, tones, decay) in notes.items():
            data[f"boss-{boss}-{action}"] = (length, tones, (85, grain, .63, decay))
    return {name: cue(*args) for name, args in data.items()}


def pcm(signal):
    return np.int16(np.clip(signal, -1, 1) * 32767).astype("<i2").tobytes()


def save_bank():
    clips = build_cues()
    cursor = 0
    index = {}
    data = []
    for name, samples in clips.items():
        index[name] = [cursor / SFX_RATE, len(samples) / SFX_RATE]
        data.append(samples)
        cursor += len(samples)
    with wave.open(str(OUT / "effects.wav"), "wb") as file:
        file.setparams((1, 2, SFX_RATE, 0, "NONE", "not compressed"))
        file.writeframes(pcm(np.concatenate(data)))
    subprocess.run([
        imageio_ffmpeg.get_ffmpeg_exe(), "-hide_banner", "-loglevel", "error", "-y",
        "-i", str(OUT / "effects.wav"), "-c:a", "libvorbis", "-q:a", "4", str(OUT / "effects.ogg")
    ], check=True)
    return index


def instrument(n, length, kind):
    t = np.arange(round(length * RATE)) / RATE
    f = midi(n)
    vibrato = .18 * sine(4.7, t)
    harmonics = np.sin(TAU * f * t + vibrato)
    if kind == "strings":
        signal = harmonics + .38 * sine(f * 1.002, t) + .29 * sine(2 * f, t) + .12 * sine(3 * f, t)
        envelope = np.minimum(1, t / .37) * np.clip((length - t) / .61, 0, 1)
    elif kind == "choir":
        signal = harmonics + .32 * sine(3 * f, t) + .16 * sine(5 * f, t) + .27 * sine(f * .998, t)
        envelope = np.minimum(1, t / .54) * np.clip((length - t) / .85, 0, 1)
    elif kind == "bass":
        signal = harmonics + .23 * sine(2 * f, t) + .09 * sine(3 * f, t)
        envelope = np.minimum(1, t / .022) * np.exp(-t / (length * .58))
    else:
        signal = sine(f, t) + .64 * np.exp(-t / .16) * sine(f * 2.005, t) + .37 * np.exp(-t / .095) * sine(3.02 * f, t)
        envelope = np.minimum(1, t / .006) * np.exp(-t / (.25 if kind == "pluck" else .49))
    return signal * envelope * np.clip((length - t) / .07, 0, 1)


def place(output, signal, at, strength, pan=0):
    start = round(at * RATE) % len(output)
    levels = np.array([np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)])
    for section in range(0, len(signal), len(output)):
        sample = signal[section:section + len(output), None] * levels * strength
        count = min(len(sample), len(output) - start)
        output[start:start + count] += sample[:count]
        output[:len(sample) - count] += sample[count:]


def percussion(kind):
    t = np.arange(round(.46 * RATE)) / RATE
    end = np.clip((.46 - t) / .05, 0, 1)
    if kind == "kick":
        signal = np.sin(TAU * (43 * t + 5 * (1 - np.exp(-t / .047)))) * np.exp(-t / .12)
    elif kind == "frame":
        signal = (sine(124, t) + .38 * sine(192, t) + texture(t, (170, 2800))) * np.exp(-t / .097)
    else:
        signal = texture(t, (2100, 10000)) * np.exp(-t / .050)
    return signal * np.minimum(1, t / .004) * end


THEME = [(0, 0), (.75, 5), (1.5, 7), (2.5, 10), (3.25, 7)]
ANSWER = [(0, 3), (1, 5), (1.75, 2), (2.75, 0), (3.5, -2)]
CHORDS = [(50, 57, 65), (46, 53, 62), (48, 55, 64), (45, 52, 61)]


def score(name, beat, bars, harmony):
    track = np.zeros((round(beat * 4 * bars * RATE), 2))
    energetic = name in {"online", "boss-skywood", "boss-marsh", "boss-citadel"}
    is_boss = name.startswith("boss-")
    stem = name == "survival-stem"
    steps = [percussion(k) for k in ("kick", "frame", "hat")]
    for bar in range(bars):
        onset = bar * beat * 4
        chord = harmony[(bar // 2) % len(harmony)]
        if not stem:
            for i, note in enumerate(chord):
                place(track, instrument(note, beat * 4.7, "strings"), onset - beat * .19, .051, (i - 1) * .63)
            if bar % 4 == 2 or name in {"menu", "mages"}:
                place(track, instrument(chord[2] + 7, beat * 6, "choir"), onset, .022, -.3)
            pattern = THEME if bar % 4 == 0 else ANSWER if bar % 4 == 1 else [(1, 7), (2.5, 3)]
            if name == "training":
                pattern = THEME[::2] if bar % 2 == 0 else [(2, 3)]
            if is_boss:
                pattern = [(0, 0), (.5, 0), (1.25, 6), (2, 5), (3.25, 1)] if bar % 2 == 0 else [(0, 3), (1.5, 2), (2.25, -2), (3, 0)]
            melody = chord[0] + (12 if is_boss else 24)
            for j, (offset, interval) in enumerate(pattern):
                phrase = instrument(melody + interval, beat * 2.2, "bell" if name in {"menu", "mages"} else "pluck")
                place(track, phrase, onset + offset * beat, (.105 if name == "menu" else .072) * (1 - .09 * (j % 3)), -.22 if bar % 2 else .16)
                place(track, phrase, onset + (offset + .72) * beat, .019, .62)
            if name in {"survival", "online"} or is_boss:
                for offset in ([0, 1.5, 2.5, 3.25] if energetic else [0, 2]):
                    place(track, instrument(chord[0] - 12, beat * 1.02, "bass"), onset + offset * beat, .105 if is_boss else .079)
        if energetic or stem:
            for offset in [0, 1.5, 2.75] if bar % 2 else [0, 2, 3.25]:
                place(track, steps[0], onset + offset * beat, .145 if is_boss else .085)
            for offset in [1, 3]:
                place(track, steps[1], onset + offset * beat, .075 if is_boss else .050, .31)
            for j in range(8):
                place(track, steps[2], onset + j * beat / 2, .05 if j % 2 else .025, -.4 if j % 2 else .38)
            if stem:
                for offset in [.75, 1.75, 2.75, 3.75]:
                    place(track, instrument(chord[1] + 12, beat, "pluck"), onset + offset * beat, .032, .44)
    return normalize(track, .65 if not stem else .35)


def atmosphere(name):
    secs = 16 if name != "prison-bed" else 2
    t = np.arange(RATE * secs) / RATE
    f = lambda hz: round(hz * secs) / secs
    output = np.zeros((len(t), 2))
    for ch, sign in enumerate([-1, 1]):
        wind = texture(t, (90 if name == "citadel" else 135, 710 if name == "marsh" else 1120))
        output[:, ch] = wind * (.24 + .095 * sine(2 / secs, t + sign))
        if name == "skywood":
            output[:, ch] += .04 * sine(f(197 + sign * .3), t) * (1 + sine(3 / secs, t))
        elif name == "marsh":
            for moment in [2.2, 7, 11.6]:
                u = t - moment - ch * .09
                output[:, ch] += .087 * sine(1760, np.maximum(u, 0)) * np.exp(-((u - .15) / .082) ** 2)
        elif name == "citadel":
            output[:, ch] += .14 * sine(f(56 + sign * .4), t) * (.65 + .32 * sine(3 / secs, t))
        else:
            output[:, ch] = .22 * sine(f(110 + sign * .5), t) + .025 * sine(f(331), t) + wind * .03
    return normalize(output, .54)


def fanfare(victory):
    seconds = 3.5 if victory else 3
    track = np.zeros((round(seconds * RATE), 2))
    melody = [62, 69, 74, 78] if victory else [65, 62, 57, 50]
    for i, note in enumerate(melody):
        place(track, instrument(note, min(1.58, seconds - i * .37), "bell"), i * .37, .15, i * .18 - .29)
        place(track, instrument(note - 12, min(1.92, seconds - i * .37), "strings"), i * .37, .09)
    return normalize(track, .66)


def encode(name, signal):
    for extension, codec in [("ogg", ["-c:a", "libvorbis", "-q:a", "3"]), ("mp3", ["-c:a", "libmp3lame", "-b:a", "80k"])]:
        subprocess.run([
            imageio_ffmpeg.get_ffmpeg_exe(), "-hide_banner", "-loglevel", "error", "-y",
            "-f", "s16le", "-ar", str(RATE), "-ac", "2", "-i", "pipe:0",
            *codec, str(OUT / f"{name}.{extension}")
        ], input=pcm(signal), check=True)
    return len(signal) / RATE


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    cues = save_bank()
    media = {}
    arrangements = [
        ("menu", .72, CHORDS), ("mages", .76, CHORDS[1:] + CHORDS[:1]),
        ("training", .82, [(50, 57, 64), (45, 52, 60), (46, 53, 62), (48, 55, 62)]),
        ("survival", .61, CHORDS), ("survival-stem", .61, CHORDS), ("online", .51, CHORDS),
        ("boss-skywood", .55, [(38, 45, 53), (43, 50, 57), (46, 53, 62), (45, 52, 61)]),
        ("boss-marsh", .60, [(48, 55, 63), (44, 51, 60), (43, 50, 59), (41, 48, 56)]),
        ("boss-citadel", .50, [(42, 49, 57), (38, 45, 54), (40, 47, 55), (37, 44, 53)]),
    ]
    for name, beat, harmony in arrangements:
        media[name] = encode(name, score(name, beat, 16, harmony))
    for name in ["skywood", "marsh", "citadel"]:
        media["ambient-" + name] = encode("ambient-" + name, atmosphere(name))
    media["prison-bed"] = encode("prison-bed", atmosphere("prison-bed"))
    for name in ["victory", "defeat"]:
        media[name] = encode(name, fanfare(name == "victory"))
    manifest = {"effects": cues, "media": media}
    (ROOT / "src" / "audio" / "assets.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Exported {len(cues)} cues and {len(media)} original music/ambience files with both codecs.")


if __name__ == "__main__":
    main()
