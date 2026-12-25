#!/usr/bin/env python3
"""Cut, shape and level the recorded voice lines listed in art/voice_cuts.json.

usage: master_voice.py <raw dir>     writes public/assets/audio/vo/<id>.mp3 and src/game/vo_meta.ts
Every line starts on its first sound, pauses are shortened, speech sits at one loudness per group, peaks stay under
-1.5 dBFS after encoding. Bosses are pitched and layered per character. Needs numpy, scipy and ffmpeg.
"""
import json, os, subprocess, sys
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public/assets/audio/vo')
SR = 24000
# boss: (semitones, under-layer semitones or None, under-layer level, drive, hall level, hall seconds)
BOSS = {
    'c1': (-2.5, -9, 0.25, 1.6, 0.16, 0.5), 'c2': (-0.6, None, 0, 1.1, 0.10, 0.35), 'c3': (-2.0, -8, 0.30, 2.0, 0.10, 0.35),
    'c4': (-3.5, -12, 0.45, 1.8, 0.14, 0.4), 'c5': (-1.5, -7, 0.20, 2.4, 0.10, 0.35), 'c6': (-1.0, 0.25, 0.60, 1.2, 0.16, 0.4),
    'c7': (-3.0, -10, 0.45, 2.8, 0.08, 0.3), 'c8': (0, -5, 0.45, 1.3, 0.20, 0.5), 'c9': (-0.5, None, 0, 1.1, 0.12, 0.4),
    'c10': (-1.5, -12, 0.22, 1.3, 0.22, 0.55), 'c11': (-2.5, -12, 0.42, 1.8, 0.20, 0.5),
}


def ff(args: list, data: bytes | None = None) -> np.ndarray:
    p = subprocess.run(['ffmpeg', '-v', 'error', *args, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], input=data, capture_output=True, check=True)
    return np.frombuffer(p.stdout, np.float32).astype(np.float64)


def pitch(x: np.ndarray, st: float, tempo: float = 1.0) -> np.ndarray:
    """Shift pitch and formants together (a bigger body); `tempo` tightens the read without touching the pitch."""
    if not st and tempo == 1:
        return x
    r = 2 ** (st / 12)
    return ff(['-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-af', f'asetrate={int(SR * r)},aresample={SR},atempo={tempo / r:.5f}'], x.astype(np.float32).tobytes())


def level(x: np.ndarray) -> np.ndarray:
    h = 240
    return np.sqrt(np.array([np.mean(x[i:i + h] ** 2) for i in range(0, len(x) - h + 1, h)]) + 1e-12)


def tighten(x: np.ndarray, keep: float) -> np.ndarray:
    """Shorten every pause to `keep` seconds with a small crossfade."""
    r = level(x)
    quiet = r < np.percentile(r, 95) * 10 ** (-29 / 20)
    out, i, n = [], 0, len(quiet)
    while i < n:
        j = i
        while j < n and quiet[j] == quiet[i]:
            j += 1
        seg = x[i * 240:j * 240]
        lim = int(keep * SR)
        if quiet[i] and len(seg) > lim + 480:
            a, b = seg[:lim // 2].copy(), seg[-(lim - lim // 2):].copy()
            w = np.linspace(0, 1, 240)
            a[-240:] = a[-240:] * (1 - w) + b[:240] * w
            seg = np.concatenate([a, b[240:]])
        out.append(seg)
        i = j
    return np.concatenate(out)


def hall(x: np.ndarray, wet: float, secs: float) -> np.ndarray:
    if not wet:
        return x
    rng = np.random.default_rng(7)
    n = int(secs * SR)
    ir = rng.standard_normal(n) * np.exp(-np.linspace(0, 5.5, n))
    ir = sosfilt(butter(2, [250, 4200], 'band', fs=SR, output='sos'), ir)
    ir[: int(0.012 * SR)] = 0
    ir /= np.sqrt(np.sum(ir ** 2))
    tail = np.concatenate([x, np.zeros(int(secs * 0.55 * SR))])
    return tail + fftconvolve(tail, ir)[: len(tail)] * wet * 1.6


def master(c: dict, raw: str) -> tuple[float, int]:
    vid = c['id']
    boss = vid.split('_')[1] if vid.startswith('boss_') else ''
    story = vid.startswith('story_')
    x = ff(['-i', f"{raw}/{c['take']}.mp3"])
    x = x[max(0, int((c['start'] - 0.02) * SR)): int((c['end'] + 0.09) * SR)]
    x = sosfilt(butter(3, 75 if boss or story else 95, 'high', fs=SR, output='sos'), x)
    x = tighten(x, 0.2 if boss or story else 0.13)
    x = pitch(x, 0, 1.10 if boss else 1.05 if story else 1.03)
    if boss:
        st, under, lv, drive, wet, secs = BOSS[boss]
        y = pitch(x, st)
        if under is not None:
            z = pitch(x, st + under if under > 1 or under < 0 else under + st)[: len(y)]
            d = int(0.011 * SR)
            z = np.concatenate([np.zeros(d), z])[: len(y)]
            y[: len(z)] += z * lv
        y /= np.abs(y).max() + 1e-9
        x = hall(np.tanh(y * drive) / np.tanh(drive), wet, secs)
    elif vid.startswith('ann_'):
        x = hall(x, 0.12, 0.3)
    # presence for phone speakers, then speech loudness with a soft ceiling
    x = x + sosfilt(butter(2, 2600, 'high', fs=SR, output='sos'), x) * 0.32
    r = level(x)
    act = r > r.max() * 10 ** (-24 / 20)
    target = {'a': -15.5, 'b': -17.0, 's': -18.5}.get(vid[0] if vid.startswith(('ann_', 'boss_', 'story_')) else '', -17.0)
    x *= 10 ** (target / 20) / np.sqrt(np.mean(r[act] ** 2))
    knee = 0.55
    a = np.abs(x)
    x = np.where(a > knee, np.sign(x) * (knee + (0.80 - knee) * np.tanh((a - knee) / (0.80 - knee))), x)
    first = int(np.argmax(np.abs(x) > np.abs(x).max() * 10 ** (-21 / 20)))
    x = x[max(0, first - int(0.006 * SR)):]
    r = level(x)
    last = (np.where(r > r.max() * 10 ** (-31 / 20))[0][-1] + 2) * 240
    x = x[: min(len(x), last + int(0.03 * SR))]
    x[: int(0.003 * SR)] *= np.linspace(0, 1, int(0.003 * SR))
    f = int(0.06 * SR)
    x[-f:] *= np.linspace(1, 0, f)
    path = f'{OUT}/{vid}.mp3'
    for _ in range(3):      # low bitrates overshoot: encode, measure the decoded peak, correct
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-map_metadata', '-1', '-c:a', 'libmp3lame',
                        '-b:a', '24k' if boss or story else '32k', '-id3v2_version', '0', path], input=x.astype(np.float32).tobytes(), check=True)
        peak = np.abs(ff(['-i', path])).max()
        if peak <= 0.89:
            break
        x *= 0.86 / peak
    return len(x) / SR, os.path.getsize(path)


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    cuts = json.load(open(os.path.join(ROOT, 'art/voice_cuts.json')))
    meta, size = {}, 0
    for cut in cuts:
        meta[cut['id']], b = master(cut, sys.argv[1])
        size += b
    body = ',\n'.join(f"  {k}: {v:.2f}" for k, v in meta.items())
    with open(os.path.join(ROOT, 'src/game/vo_meta.ts'), 'w') as f:
        f.write('/** Generated by scripts/master_voice.py: seconds per recorded voice line. Do not edit by hand. */\n'
                f'export const VO_META: Record<string, number> = {{\n{body},\n}};\n')
    print(len(meta), 'lines', round(sum(meta.values()), 1), 's', size, 'bytes')
