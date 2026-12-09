#!/usr/bin/env python3
"""Master Ironvale music cues: loudness-normalise, build seamless loops, encode for the web.

Input:  art/audio_src/<cue>.mp3 (generation masters, kept as-is)
Output: public/assets/audio/<cue>.mp3 and art/audio_meta.json

Loop construction (for looping cues):
  1. Estimate tempo from the onset envelope. Candidate loop ends L are beat-aligned, in the last
     third of the track.
  2. Score each L by how closely the 2 s after L matches the 2 s after the start. This compares
     log-spectral envelope and RMS, so the material we jump into resembles what we leave.
  3. Loop body B = x[X:L], with its last X seconds equal-power crossfaded with x[0:X]. Playback
     continues from B's end into B's start (x[X]) without a seam.
  4. File = B[-P:] + B + B[:P], with P = 0.5 s pre/post roll. Runtime loops between
     loopStart = P and loopEnd = P + len(B). A decoder offset shifts both points equally,
     so the seam stays seamless.
Loudness: integrated loudness and true peak come from ffmpeg ebur128/loudnorm (two-pass linear gain).
"""
import json, os, subprocess, sys
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'art', 'audio_src')
OUT = os.path.join(ROOT, 'public', 'assets', 'audio')
META = os.path.join(ROOT, 'art', 'audio_meta.json')
SR = 44100

# cue -> (target LUFS, loop?)
CUES = {
    'mus_title': (-18, True), 'mus_home': (-19, True),
    'mus_battle_plan': (-19, True), 'mus_battle_action': (-18, True),
    'mus_boss': (-17.5, True), 'mus_boss_p2': (-17, True),
    'mus_logo': (-17, False), 'mus_victory': (-16.5, False),
    'mus_discovery': (-18, False), 'mus_defeat': (-19, False),
}
XFADE = 1.5
ROLL = 0.5
TRUE_PEAK = -1.5


def decode(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '2', '-ar', str(SR), '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).copy()


def loudness(x):
    p = subprocess.run(['ffmpeg', '-nostats', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-af',
                        'ebur128=peak=true', '-f', 'null', '-'], input=x.astype(np.float32).tobytes(),
                       capture_output=True)
    lines = p.stderr.decode().splitlines()
    I = [float(l.split()[1]) for l in lines if l.strip().startswith('I:')][-1]
    pk = [float(l.split()[1]) for l in lines if l.strip().startswith('Peak:')][-1]
    return I, pk


def tempo(mono):
    hop = 512
    env = np.sqrt(np.convolve(mono ** 2, np.ones(hop) / hop, 'same')[::hop])
    d = np.maximum(0, np.diff(env)); d -= d.mean()
    ac = np.correlate(d, d, 'full')[len(d) - 1:]
    lags = np.arange(len(ac)) * hop / SR
    m = (lags > 60 / 180) & (lags < 60 / 70)
    return 60 / lags[m][ac[m].argmax()]


def feat(mono, s, w):
    seg = mono[s:s + w]
    if len(seg) < w: return None
    spec = np.abs(np.fft.rfft(seg.reshape(-1, 2048) * np.hanning(2048), axis=1)).mean(0)
    bands = np.log1p(np.add.reduceat(spec, np.unique(np.geomspace(1, len(spec) - 1, 40).astype(int))))
    return bands / (np.linalg.norm(bands) + 1e-9), np.sqrt((seg ** 2).mean())


def make_loop(x):
    mono = x.mean(1)
    bpm = tempo(mono)
    beat = 60 / bpm
    w = int(SR * 2.048) // 2048 * 2048
    X = int(XFADE * SR)
    f0, r0 = feat(mono, X, w)
    best = None
    t = len(x) / SR * 0.62
    while t * SR + w < len(x) - SR * 0.25:
        L = int(round(t * SR))
        f = feat(mono, L, w)
        if f:
            fl, rl = f
            score = float(fl @ f0) - 0.6 * abs(np.log((rl + 1e-6) / (r0 + 1e-6)))
            if best is None or score > best[0]: best = (score, L)
        t += beat
    score, L = best
    body = x[X:L].copy()
    fade = np.linspace(0, np.pi / 2, X)[:, None]
    body[-X:] = x[L - X:L] * np.cos(fade) + x[0:X] * np.sin(fade)
    P = int(ROLL * SR)
    out = np.concatenate([body[-P:], body, body[:P]])
    return out, {'bpm': round(bpm, 1), 'loopStart': ROLL, 'loopEnd': round(ROLL + len(body) / SR, 6),
                 'loopLength': round(len(body) / SR, 3), 'seamScore': round(float(score), 3), 'cutAt': round(L / SR, 3)}


def finish(x, edge_fade=0.012):
    n = int(edge_fade * SR)
    x[:n] *= np.linspace(0, 1, n)[:, None]
    x[-n:] *= np.linspace(1, 0, n)[:, None]
    return x


def main(cues):
    meta = json.load(open(META)) if os.path.exists(META) else {}
    os.makedirs(OUT, exist_ok=True)
    for cue in cues:
        target, loop = CUES[cue]
        src = os.path.join(SRC, cue + '.mp3')
        if not os.path.exists(src):
            print('missing', cue); continue
        x = decode(src)
        I0, pk0 = loudness(x)
        info = {'srcLUFS': I0, 'srcPeak': pk0}
        if loop:
            x, li = make_loop(x); info.update(li)
        else:
            # trim leading/trailing silence below -60 dBFS, keep a short tail
            env = np.abs(x).max(1)
            idx = np.where(env > 10 ** (-60 / 20))[0]
            if len(idx): x = x[max(0, idx[0] - int(0.02 * SR)):min(len(x), idx[-1] + int(0.15 * SR))]
            x = finish(x)
        I1, _ = loudness(x)
        g = 10 ** ((target - I1) / 20)
        x = x * g
        peak = 20 * np.log10(np.abs(x).max() + 1e-9)
        if peak > TRUE_PEAK:  # gentle safety: scale rather than clip
            x *= 10 ** ((TRUE_PEAK - peak) / 20)
        I2, pk2 = loudness(x)
        dst = os.path.join(OUT, cue + '.mp3')
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-',
                        '-codec:a', 'libmp3lame', '-b:a', '128k', dst], input=x.astype(np.float32).tobytes(), check=True)
        info.update({'outLUFS': I2, 'outPeak': pk2, 'loop': loop, 'duration': round(len(x) / SR, 3),
                     'bytes': os.path.getsize(dst), 'targetLUFS': target})
        meta[cue] = info
        print(cue, json.dumps(info))
    json.dump(meta, open(META, 'w'), indent=1)


if __name__ == '__main__':
    main(sys.argv[1:] or list(CUES))
