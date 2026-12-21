#!/usr/bin/env python3
"""Frostforge recolour of Garrick's default look (no new art generation).

Reads the painted source sprites in art/raw, remaps the palette with soft HSV hue masks and writes the game WebPs in
place (same crop, same size as scripts/process_art.py produces, so rig anchors in src/ui/rig_data.ts still line up):

- purple tabard          -> deep navy / steel blue
- gold trim and studs    -> polished silver with an ice-blue tint
- gold emblem on tabard  -> ember (the one warm accent)
- teal plume and cape    -> glacier cyan
- lavender-tinted steel  -> cool blue-grey steel
Near-black outlines, the leather belt and anything neutral keep their colours.

The title scene (sky, ruins, foreground, bg_title) moves from violet dusk to a midnight-steel night with an ember horizon:
violet stone and sky -> slate / midnight blue, yellow-green ivy -> frost-teal, gold banner emblems -> ember. The logo goes
from gold-on-purple to glacier silver on navy with an ember gem.

Usage: python3 -I scripts/recolor_frostforge.py [--preview DIR] [name ...]
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'art', 'raw')
OUT = os.path.join(ROOT, 'public', 'assets', 'img')
SPEC = os.path.join(ROOT, 'art', 'spec.json')
LOG = os.path.join(ROOT, 'art', 'processed.json')
POSES = ['idle', 'battle', 'attack', 'guard', 'victory']


def hsv(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx = rgb.max(-1)
    mn = rgb.min(-1)
    d = mx - mn
    s = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0.0)
    dd = np.maximum(d, 1e-6)
    h = np.where(mx == r, ((g - b) / dd) % 6, np.where(mx == g, (b - r) / dd + 2, (r - g) / dd + 4)) * 60.0
    return np.where(d > 1e-6, h, 0.0), s, mx


def rgb_from_hsv(h, s, v):
    h = (h % 360.0) / 60.0
    i = np.floor(h).astype(int) % 6
    f = h - np.floor(h)
    p = v * (1 - s)
    q = v * (1 - s * f)
    t = v * (1 - s * (1 - f))
    conds = [i == k for k in range(6)]
    r = np.select(conds, [v, q, p, p, t, v])
    g = np.select(conds, [t, v, v, q, p, p])
    b = np.select(conds, [p, p, t, v, v, q])
    return np.stack([r, g, b], -1)


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def band(h, lo, hi, feather=8.0):
    """Soft membership of hue h in [lo, hi] (degrees, may wrap)."""
    if lo > hi:
        return np.maximum(band(h, lo, 360 + feather, feather), band(h, -feather, hi, feather))
    return smooth(h, lo - feather, lo) * (1 - smooth(h, hi, hi + feather))


def blur(mask, r):
    im = Image.fromarray((np.clip(mask, 0, 1) * 255).astype(np.uint8))
    return np.asarray(im.filter(ImageFilter.BoxBlur(r))).astype(float) / 255.0


def recolor(im: Image.Image) -> Image.Image:
    a = np.asarray(im.convert('RGBA')).astype(float) / 255.0
    rgb, al = a[..., :3], a[..., 3]
    h, s, v = hsv(rgb)
    lit = smooth(v, 0.10, 0.22)  # outlines stay ink-black

    w_purple = band(h, 272, 338, 10) * smooth(s, 0.40, 0.50) * lit
    w_gold = band(h, 26, 64, 6) * smooth(s, 0.34, 0.48) * smooth(v, 0.40, 0.52)
    # the anti-aliased ring where gold meets the ink line: cooled to dark steel so no orange halo is left
    w_gold_dark = band(h, 24, 64, 4) * smooth(s, 0.34, 0.48) * (1 - smooth(v, 0.40, 0.52)) * smooth(v, 0.06, 0.14)
    w_teal = band(h, 150, 200, 10) * smooth(s, 0.20, 0.34) * lit
    w_steel = band(h, 282, 360 + 12, 14) * (1 - smooth(s, 0.40, 0.50)) * lit
    # any other weakly-tinted pixel (iridescent sheen on the plate) is cooled too; the leather belt (red-brown) is left alone
    w_cool = (1 - smooth(s, 0.30, 0.40)) * (1 - w_steel) * (1 - band(h, 0, 24, 6)) * (1 - w_teal) * lit

    # the emblem: gold enclosed by tabard (its non-gold neighbourhood is almost all purple), unlike trim bands
    gold_hard = (w_gold > 0.5).astype(float)
    purple_hard = (w_purple > 0.5).astype(float)
    r = max(4, round(im.height * 0.012))
    other = blur((1 - gold_hard) * (al > 0.5), r)
    ratio = blur(purple_hard, r) / np.maximum(other, 1e-3)
    w_emblem = w_gold * smooth(ratio, 0.72, 0.9)
    w_trim = w_gold - w_emblem

    nh, ns, nv = h.copy(), s.copy(), v.copy()

    def mix(w, th, ts, tv):
        nonlocal nh, ns, nv
        # hue blends on the shortest arc
        dh = ((th - nh + 180) % 360) - 180
        nh = nh + dh * w
        ns = ns + (ts - ns) * w
        nv = nv + (tv - nv) * w

    # tabard: navy, a touch darker and denser
    mix(w_purple, np.full_like(h, 216.0), np.clip(s * 0.85 + 0.12, 0, 0.9), np.clip(v * 0.78, 0, 1))
    # trim: bright silver with an ice tint (value lifted so it still reads as metal edging)
    mix(w_trim, np.full_like(h, 202.0), np.clip(s * 0.24, 0.06, 0.2), np.clip(v * 0.92 + 0.08, 0, 1))
    # emblem: ember
    mix(w_emblem, np.full_like(h, 20.0), np.clip(s * 1.05 + 0.08, 0, 0.95), np.clip(v * 1.02 + 0.04, 0, 1))
    # plume and cape: glacier cyan, brighter and crisper
    mix(w_teal, np.full_like(h, 195.0), np.clip(s * 1.02, 0, 0.92), np.clip(v * 1.2 + 0.06, 0, 1))
    # lavender steel: cool blue steel (saturation trimmed so it stays grey metal)
    mix(w_steel, np.full_like(h, 212.0), np.clip(s * 0.7, 0, 0.24), v)
    mix(w_gold_dark, np.full_like(h, 208.0), np.clip(s * 0.3, 0, 0.25), np.clip(v * 0.9, 0, 1))
    mix(w_cool, np.full_like(h, 210.0), np.clip(s * 0.55, 0, 0.16), v)

    out = rgb_from_hsv(nh, ns, nv)
    res = np.concatenate([out, al[..., None]], -1)
    return Image.fromarray((np.clip(res, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA')


def to_rgba_array(im):
    a = np.asarray(im.convert('RGBA')).astype(float) / 255.0
    return a[..., :3], a[..., 3]


def from_hsv_alpha(nh, ns, nv, al, mode):
    out = rgb_from_hsv(nh, ns, nv)
    if mode == 'RGB':
        return Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGB')
    res = np.concatenate([out, al[..., None]], -1)
    return Image.fromarray((np.clip(res, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA')


class Mixer:
    def __init__(self, h, s, v):
        self.h, self.s, self.v = h.copy(), s.copy(), v.copy()

    def mix(self, w, th, ts, tv):
        dh = ((th - self.h + 180) % 360) - 180
        self.h = self.h + dh * w
        self.s = self.s + (ts - self.s) * w
        self.v = self.v + (tv - self.v) * w


def recolor_scene(im: Image.Image, sky: bool = False) -> Image.Image:
    """Violet dusk -> midnight steel night. `sky` darkens harder and turns the low pink band into an ember horizon."""
    mode = im.mode
    rgb, al = to_rgba_array(im)
    h, s, v = hsv(rgb)
    H = im.height
    y = np.linspace(0, 1, H)[:, None] * np.ones((1, im.width))
    m = Mixer(h, s, v)
    w_gold = band(h, 26, 48, 5) * smooth(s, 0.45, 0.6) * smooth(v, 0.45, 0.6)
    w_green = band(h, 46, 150, 10) * smooth(s, 0.18, 0.32) * (1 - w_gold)
    w_violet = band(h, 228, 322, 14)
    w_pink = band(h, 322, 372, 10) * (1 - w_violet)
    if sky:
        ember = smooth(y, 0.40, 0.49) * (1 - smooth(y, 0.56, 0.68))
        # the low violet glow behind the ruins joins the ember horizon instead of turning blue
        w_low = band(h, 262, 335, 12) * ember * smooth(s, 0.2, 0.35)
        w_violet = w_violet * (1 - w_low)
        w_pink = np.maximum(w_pink, w_low)
        m.mix(w_violet, 222 + (h - 275) * 0.15, np.clip(s * 0.9 + 0.08, 0, 0.85), np.clip(v * 0.5 + 0.03, 0, 1))
        # clouds: upper ones go frosty steel, the low band glows ember behind the ruins
        low = smooth(y, 0.55, 0.7)
        m.mix(w_pink * (1 - ember), 212 - low * 6, np.clip(s * 0.55, 0, 0.45) * (1 - low * 0.35), np.clip(v * (0.62 - low * 0.08), 0, 1))
        glow = 1 - np.abs(y - 0.53) / 0.12
        glow = np.clip(glow, 0, 1)
        m.mix(w_pink * ember, 10 + glow * 10, np.clip(s * 0.9 + 0.1, 0, 0.82), np.clip(v * (0.42 + 0.3 * glow), 0, 1))
    else:
        m.mix(w_violet, 214 + (h - 275) * 0.12, np.clip(s * 0.62, 0, 0.5), np.clip(v * 0.78, 0, 1))
        w_warm = band(h, 322, 386, 8) * (1 - smooth(s, 0.55, 0.7)) * (1 - w_violet)
        m.mix(np.maximum(w_pink, w_warm), np.full_like(h, 210.0), np.clip(s * 0.5, 0, 0.4), np.clip(v * 0.8, 0, 1))
    m.mix(w_gold, np.full_like(h, 20.0), np.clip(s * 1.05, 0, 0.95), v)
    # ivy: frost-teal leaves (rime on the stones)
    m.mix(w_green, 186 + (h - 85) * 0.12, np.clip(s * 0.62, 0, 0.62), np.clip(v * 0.9 + 0.04, 0, 1))
    return from_hsv_alpha(m.h, m.s, m.v, al, mode)


def recolor_logo(im: Image.Image) -> Image.Image:
    rgb, al = to_rgba_array(im)
    h, s, v = hsv(rgb)
    lum = rgb[..., 0] * 0.3 + rgb[..., 1] * 0.59 + rgb[..., 2] * 0.11
    m = Mixer(h, s, v)
    lit = smooth(v, 0.08, 0.18)
    H, W = h.shape
    yy, xx = np.mgrid[0:H, 0:W]
    in_gem = ((xx > W * 0.44) & (xx < W * 0.56) & (yy > H * 0.64) & (yy < H * 0.97)).astype(float)
    w_gem = band(h, 280, 360 + 4, 8) * smooth(s, 0.3, 0.45) * in_gem * smooth(v, 0.4, 0.52)
    w_back = band(h, 250, 360 + 14, 12) * smooth(s, 0.18, 0.32) * lit * (1 - w_gem)
    w_gold = band(h, 18, 70, 8) * smooth(s, 0.25, 0.4) * lit * (1 - in_gem * band(h, 0, 30, 4))
    # letters: glacier silver; the gold's own shading (orange shadow -> yellow light) becomes cyan-steel -> ice white
    dark = np.clip((0.9 - lum) / 0.55, 0, 1)
    m.mix(w_gold, 196 + dark * 14, np.clip(0.06 + dark * 0.62, 0, 0.7), np.clip(0.42 + lum * 0.62, 0, 1))
    m.mix(w_back, np.full_like(h, 216.0), np.clip(s * 0.8 + 0.12, 0, 0.85), np.clip(v * 0.78, 0, 1))
    m.mix(w_gem, np.full_like(h, 14.0) + (1 - v) * 6, np.clip(s * 1.05, 0, 0.95), np.clip(v * 1.08, 0, 1))
    return from_hsv_alpha(m.h, m.s, m.v, al, 'RGBA')


def clean_alpha(im: Image.Image) -> Image.Image:
    r, g, b, a = im.split()
    a = a.point(lambda x: 0 if x < 12 else x)
    return Image.merge('RGBA', (r, g, b, a))


def prepare(name: str, kind: str, sp: dict, fn) -> Image.Image:
    """Same crop / resize as scripts/process_art.py, with the recolour applied at source resolution."""
    im = Image.open(os.path.join(RAW, name + '.png'))
    if kind == 'sprite':
        im = clean_alpha(im.convert('RGBA'))
        bbox = im.getchannel('A').getbbox()
        if bbox:
            pad = 6
            x0, y0, x1, y1 = bbox
            im = im.crop((max(0, x0 - pad), max(0, y0 - pad), min(im.width, x1 + pad), min(im.height, y1 + pad)))
        im = fn(im)
        scale = min(1.0, sp.get('max', 768) / max(im.size))
    elif kind == 'layer':
        im = fn(clean_alpha(im.convert('RGBA')))
        scale = min(1.0, sp.get('max', 768) / im.width)
    else:
        im = im.convert('RGB')
        if 'crop' in sp:
            c = sp['crop']
            im = im.crop((int(c[0] * im.width), int(c[1] * im.height), int(c[2] * im.width), int(c[3] * im.height)))
        im = fn(im)
        scale = min(1.0, sp.get('max', 768) / im.width)
    if scale < 1:
        im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
    return im


JOBS = [(f'garrick_{p}', 'sprite', recolor, 86) for p in POSES] + [
    ('logo', 'sprite', recolor_logo, 86),
    ('title_sky', 'bg', lambda im: recolor_scene(im, sky=True), 80),
    ('title_ruins', 'layer', recolor_scene, 84),
    ('title_fore', 'layer', recolor_scene, 84),
    ('bg_title', 'bg', recolor_scene, 80),
]


def main() -> None:
    args = sys.argv[1:]
    preview = None
    if '--preview' in args:
        i = args.index('--preview')
        preview = args[i + 1]
        del args[i:i + 2]
        os.makedirs(preview, exist_ok=True)
    spec = json.load(open(SPEC))
    log = json.load(open(LOG))
    for name, kind, fn, q in JOBS:
        if args and name not in args:
            continue
        sp = spec.get(name, {})
        im = prepare(name, kind, sp, fn)
        want = log.get(name)
        if want and (want['w'], want['h']) != im.size:
            raise SystemExit(f'{name}: size {im.size} differs from processed.json {want["w"]}x{want["h"]}')
        if preview:
            im.save(os.path.join(preview, name + '.png'))
            continue
        dst = os.path.join(OUT, name + '.webp')
        im.save(dst, 'WEBP', quality=sp.get('q', q), method=6)
        log[name]['bytes'] = os.path.getsize(dst)
        print(f'{name}: {im.width}x{im.height} {os.path.getsize(dst) // 1024}KB')
    if not preview:
        with open(LOG, 'w') as f:
            json.dump(log, f, indent=1, sort_keys=True)
            f.write('\n')


if __name__ == '__main__':
    main()
