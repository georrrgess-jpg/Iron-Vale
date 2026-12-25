#!/usr/bin/env python3
"""Master the Ascendant sound-effect takes: trim to the transient, shape for phone speakers, level, fade, encode.

usage: master_sfx_ascend.py <raw dir>      writes public/assets/audio/sfx/*.mp3 and the SFX_FILES line of audio_meta.ts
Needs numpy, scipy and ffmpeg. Raw takes are not committed; the cut list below is the record of what was used.
"""
import glob, os, re, subprocess, sys
import numpy as np
from scipy.signal import butter, sosfilt

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public/assets/audio/sfx')
SR = 32000
# name: (take, start s, length s, high-pass Hz, drive, presence dB above 1.8 kHz, peak dBFS, kbps)
CUTS = {
    'sfx_boss_roar':   ('roar_4',    0.40, 1.60, 90, 2.6, 5, -2.5, 40),
    'sfx_glass':       ('glass_4',   0.452, 0.62, 300, 1.4, 0, -3.5, 48),
    'sfx_el_frost':    ('frost_2',   0.70, 0.90, 160, 2.2, 1, -3.0, 40),
    'sfx_el_ember':    ('ember_1',   0.505, 0.95, 110, 4.5, 9, -3.0, 40),
    'sfx_el_storm':    ('storm_1',   0.37, 0.90, 110, 1.8, 1, -3.0, 40),
    'sfx_el_ward':     ('ward_4',    0.128, 0.90, 100, 3.0, 5, -3.5, 40),
    'sfx_plate_break': ('armor_4',   0.845, 0.85, 120, 1.8, 1, -3.0, 40),
    'sfx_chest_crack': ('crack_1',   0.345, 0.50, 110, 1.8, 2, -3.0, 48),
    'sfx_chest_lid':   ('lid_4',     0.28, 0.55, 90, 3.6, 7, -3.0, 40),
    'sfx_hammer':      ('hammer_4',  0.088, 0.62, 140, 1.5, 1, -3.0, 48),
    'sfx_rune_socket': ('socket_1',  0.152, 0.80, 160, 1.3, 0, -4.5, 48),
    'sfx_ult_boom':    ('ult_4',     0.225, 1.60, 70, 4.0, 8, -2.5, 40),
    'sfx_block_a':     ('place_2',   0.392, 0.18, 110, 1.8, 6, -6.0, 48),
    'sfx_block_b':     ('place_4',   0.243, 0.20, 110, 1.8, 4, -6.0, 48),
    'sfx_shatter_a':   ('shatter_3', 0.366, 0.55, 400, 1.3, -1, -5.0, 48),
    'sfx_shatter_b':   ('shatter_4', 0.371, 0.55, 400, 1.3, -1, -5.0, 48),
    'sfx_coins':       ('coins_2',   0.556, 0.70, 400, 1.5, -2, -6.0, 48),
    'sfx_impact_a':    ('impact_4',  0.348, 0.42, 80, 2.2, 3, -2.5, 48),
    'sfx_impact_b':    ('impact_1',  0.153, 0.36, 80, 2.0, 3, -2.5, 48),
}


def read(path: str) -> np.ndarray:
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64)


def shape(x: np.ndarray, hp: float, drive: float, pres: float) -> np.ndarray:
    x = sosfilt(butter(4, hp, 'high', fs=SR, output='sos'), x)
    x /= np.abs(x).max() + 1e-9
    hi = sosfilt(butter(2, 1800, 'high', fs=SR, output='sos'), x)
    x = x + hi * (10 ** (pres / 20) - 1)
    x /= np.abs(x).max() + 1e-9
    return np.tanh(x * drive) / np.tanh(drive)      # harmonics carry the weight where a phone has no lows


def master(name: str, raw: str) -> None:
    take, start, length, hp, drive, pres, peak, kbps = CUTS[name]
    x = read(f'{raw}/{take}.mp3')
    x = shape(x[int(start * SR):int((start + length + 0.05) * SR)], hp, drive, pres)
    # start on the transient: at most 6 ms before the first sample within 24 dB of the peak
    first = int(np.argmax(np.abs(x) > np.abs(x).max() * 10 ** (-24 / 20)))
    x = x[max(0, first - int(0.006 * SR)):][:int(length * SR)]
    n_in, n_out = int(0.002 * SR), int(min(0.45, length * 0.45) * SR)
    x[:n_in] *= np.linspace(0, 1, n_in)
    x[-n_out:] *= np.cos(np.linspace(0, np.pi / 2, n_out)) ** 2
    x *= 10 ** (peak / 20) / (np.abs(x).max() + 1e-9)
    for _ in range(2):      # low bitrates overshoot: encode, measure the decoded peak, correct
        encode(x, name, kbps)
        x *= min(1.0, 10 ** (peak / 20) / np.abs(read(f'{OUT}/{name}.mp3')).max())
    encode(x, name, kbps)


def encode(x: np.ndarray, name: str, kbps: int) -> None:
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'f64le', '-ar', str(SR), '-ac', '1', '-i', '-', '-map_metadata', '-1',
                    '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', '-id3v2_version', '0', f'{OUT}/{name}.mp3'], input=x.tobytes(), check=True)


if __name__ == '__main__':
    for n in CUTS:
        master(n, sys.argv[1])
    files = sorted(os.path.splitext(os.path.basename(p))[0] for p in glob.glob(OUT + '/*.mp3'))
    meta = os.path.join(ROOT, 'src/game/audio_meta.ts')
    s = open(meta).read()
    line = 'export const SFX_FILES: string[] = [' + ', '.join(f'"{f}"' for f in files) + '];'
    open(meta, 'w').write(re.sub(r'export const SFX_FILES: string\[\] = \[.*?\];', line, s))
    print(len(CUTS), 'effects,', sum(os.path.getsize(f'{OUT}/{n}.mp3') for n in CUTS), 'bytes')
