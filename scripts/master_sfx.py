#!/usr/bin/env python3
"""Master Ironvale sound effects: isolate the main event, trim, fade, peak-normalise, encode.

Input:  art/sfx_src/<name>.mp3 (generation masters)
Output: public/assets/audio/sfx/<name>.mp3, art/sfx_meta.json, and art/sfx_sheet.png
        (a spectrogram contact sheet used for visual inspection)

Event isolation: compute a 10 ms RMS envelope and find the loudest frame. The event starts
`pre` seconds before the first frame within 24 dB of that peak, searched in the 0.6 s before it.
It ends once the envelope stays 36 dB below the peak, capped at `max` seconds. A 3 ms fade-in
and a 25% (max 120 ms) fade-out remove clicks. Peak targets are set per mix group (see GROUPS).
"""
import json, os, subprocess, sys
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'art', 'sfx_src')
OUT = os.path.join(ROOT, 'public', 'assets', 'audio', 'sfx')
META = os.path.join(ROOT, 'art', 'sfx_meta.json')
SR = 44100

# mix groups -> peak dBFS (relative loudness intent; runtime buses scale further)
GROUPS = {'ui': -9, 'tile': -8, 'clear': -6, 'hit': -3, 'guard': -4, 'threat': -6, 'reward': -5, 'cue': -4}
# name -> (group, max seconds)
SFX = {
    'sfx_ui_press': ('ui', 0.18), 'sfx_ui_back': ('ui', 0.2), 'sfx_equip': ('ui', 0.5),
    'sfx_pick': ('tile', 0.2), 'sfx_place': ('tile', 0.25), 'sfx_invalid': ('tile', 0.3),
    'sfx_clear': ('clear', 0.9), 'sfx_combo': ('clear', 1.6),
    'sfx_hit_greatsword': ('hit', 1.0), 'sfx_hit_twin': ('hit', 0.7), 'sfx_hit_hammer': ('hit', 1.1),
    'sfx_hit_spear': ('hit', 0.7), 'sfx_hit_bow': ('hit', 1.0), 'sfx_enemy_hurt': ('hit', 0.6),
    'sfx_guard': ('guard', 0.6), 'sfx_guard_perfect': ('guard', 1.4), 'sfx_armor_break': ('hit', 1.4),
    'sfx_windup': ('threat', 0.9), 'sfx_phase': ('threat', 2.6),
    'sfx_latch': ('reward', 0.5), 'sfx_chest_open': ('reward', 1.2), 'sfx_reel_tick': ('ui', 0.08),
    'sfx_reveal_rare': ('reward', 1.6), 'sfx_cue': ('cue', 0.5),
}


# taken whole (long evolving sounds), only silence-trimmed
WHOLE = {'sfx_windup', 'sfx_phase'}
# Rejected after inspection: these sources were near-silent noise (peak RMS -38 to -44 dB, broadband
# hiss in the spectrogram). The runtime keeps its procedural WebAudio versions for these events.
REJECTED = {'sfx_windup', 'sfx_phase', 'sfx_pick', 'sfx_ui_press', 'sfx_reel_tick', 'sfx_guard', 'sfx_cue'}


def decode(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()


def isolate(x, max_s, pre=0.01):
    hop = int(0.01 * SR)
    n = len(x) // hop
    env = np.array([np.sqrt((x[i * hop:(i + 1) * hop] ** 2).mean()) + 1e-9 for i in range(n)])
    db = 20 * np.log10(env)
    pk = int(db.argmax())
    lo = max(0, pk - 60)
    start = lo + int(np.argmax(db[lo:pk + 1] > db[pk] - 24))
    end = pk
    quiet = 0
    while end < n - 1 and (end - start) * hop < max_s * SR:
        end += 1
        quiet = quiet + 1 if db[end] < db[pk] - 36 else 0
        if quiet >= 3: break
    a = max(0, start * hop - int(pre * SR)); b = min(len(x), end * hop)
    y = x[a:b].copy()
    fi = int(0.003 * SR); fo = min(int(0.12 * SR), max(1, len(y) // 4))
    y[:fi] *= np.linspace(0, 1, fi)
    y[-fo:] *= np.cos(np.linspace(0, np.pi / 2, fo)) ** 2
    return y, db[pk]


def main(names):
    meta = json.load(open(META)) if os.path.exists(META) else {}
    os.makedirs(OUT, exist_ok=True)
    clips = []
    for name in names:
        group, max_s = SFX[name]
        src = os.path.join(SRC, name + '.mp3')
        if not os.path.exists(src): print('missing', name); continue
        x = decode(src)
        if name in WHOLE:
            hop = int(0.01 * SR); env = np.array([np.abs(x[i:i + hop]).max() for i in range(0, len(x), hop)])
            on = np.where(env > env.max() * 0.03)[0]
            y = x[on[0] * hop:min(len(x), (on[-1] + 1) * hop)].copy()
            fo = min(int(0.2 * SR), len(y) // 4); y[-fo:] *= np.cos(np.linspace(0, np.pi / 2, fo)) ** 2
            y[:132] *= np.linspace(0, 1, 132); peak_rms = 20 * np.log10(np.sqrt((y ** 2).mean()) + 1e-9)
        else:
            y, peak_rms = isolate(x, max_s)
        g = 10 ** (GROUPS[group] / 20) / (np.abs(y).max() + 1e-9)
        y = y * g
        dst = os.path.join(OUT, name + '.mp3')
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-',
                        '-codec:a', 'libmp3lame', '-b:a', '96k', dst], input=y.astype(np.float32).tobytes(), check=True)
        meta[name] = {'group': group, 'duration': round(len(y) / SR, 3), 'gainDb': round(float(20 * np.log10(g)), 1),
                      'srcPeakRmsDb': round(float(peak_rms), 1), 'bytes': os.path.getsize(dst)}
        clips.append((name, y))
        print(name, meta[name])
    json.dump(meta, open(META, 'w'), indent=1)
    sheet(clips)


def sheet(clips):
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        return
    W, H = 300, 120
    cols = 4
    img = Image.new('RGB', (W * cols, (H + 16) * ((len(clips) + cols - 1) // cols)), (20, 16, 28))
    d = ImageDraw.Draw(img)
    for i, (name, y) in enumerate(clips):
        n = 512; hop = 128
        frames = [np.abs(np.fft.rfft(y[j:j + n] * np.hanning(n)))[:200] for j in range(0, max(1, len(y) - n), hop)] or [np.zeros(200)]
        S = 20 * np.log10(np.array(frames).T + 1e-6)
        S = np.clip((S - S.max() + 70) / 70, 0, 1)[::-1]
        im = Image.fromarray((S * 255).astype(np.uint8)).resize((W - 6, H)).convert('RGB')
        x0, y0 = (i % cols) * W, (i // cols) * (H + 16)
        img.paste(im, (x0 + 3, y0 + 14))
        d.text((x0 + 4, y0 + 1), f'{name[4:]} {len(y)/SR:.2f}s', fill=(240, 220, 160))
    img.save(os.path.join(ROOT, 'art', 'sfx_sheet.png'))


if __name__ == '__main__':
    main(sys.argv[1:] or [n for n in SFX if n not in REJECTED])
