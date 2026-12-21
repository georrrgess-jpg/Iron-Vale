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
       python3 -I scripts/recolor_frostforge.py c11 [--preview DIR]   (chapter 11 backdrops, see compose_c11)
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
    # lavender haze left over from the partial mixes (the violet-to-ember glow passes through magenta): cool it to steel blue
    w_haze = band(m.h % 360, 240, 338, 12) * smooth(m.s, 0.06, 0.16)
    m.mix(w_haze, np.full_like(h, 214.0), np.clip(m.s * 0.6, 0, 0.42), np.clip(m.v * 0.96, 0, 1))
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


# Chapter / hub backdrops that were painted in violet, lavender or pink. Each keeps its own identity: a different cool
# target hue, and its warm sunset/forge/rose accents either kept or pushed to ember. Chapters 3, 4, 5, 7 and 8 have no
# violet to speak of (harbour teal, swamp green, forge red, gilded bronze, storm blue) and are left as painted.
#   cool:   target hue for violet stone / sky / cloth (the original hue spread is kept, compressed by `spread`)
#   sat/val: saturation and value scale for that violet
#   pink:   target for pale pinks (clouds, lit stone, petals): 'ember' (warm dusk accent) or a cool hue
#   roses:  keep strongly saturated red-pinks (flowers, awnings) as painted
#   lo:     lower hue edge of the violet mask (frost peaks are painted periwinkle, so they start lower)
# The ember dusk is only allowed in the sky (top `sky` of the frame, soft edge): pink floors and cliffs go cool.
BG_STYLE = {
    1: dict(cool=214, sat=0.72, val=0.92, pink='ember', ember=24),       # Ruins: slate dawn with peach clouds
    2: dict(cool=196, sat=0.70, val=0.95, pink='ember', ember=26, roses=True),  # Rose market: teal morning, roses kept
    6: dict(cool=212, sat=0.70, val=1.0, pink=206, spread=0.3, lo=226),          # Frost peaks: glacier ice
    9: dict(cool=184, sat=0.55, val=1.0, pink=190, spread=0.3),          # Masque palace: silver-aqua marble, teal drapes
    10: dict(cool=220, sat=0.78, val=0.82, pink='ember', ember=12, spread=0.15),      # Crown ruins: midnight with crimson-ember glow
    'hall': dict(cool=210, sat=0.70, val=0.9, pink='ember', ember=22, sky=0.4, warm_floor=True, ground=0.22),
}


def recolor_bg(im: Image.Image, cool=214, sat=0.72, val=0.92, pink='ember', ember=22, spread=0.25, roses=False, lo=240,
               sky=0.5, warm_floor=False, ground=None) -> Image.Image:
    """Violet/lavender/pink backdrop -> Frostforge steel and teal, with soft HSV masks so the paint keeps its texture."""
    mode = im.mode
    rgb, al = to_rgba_array(im)
    h, s, v = hsv(rgb)
    tint = smooth(s, 0.04, 0.12)  # greys stay grey; faint lavender tints in highlights still move
    w_violet = band(h, lo, 318, 14) * tint
    # pink sits between violet and red; strong reds (roses, fire, banners' red) are never touched by it
    w_pink = band(h, 318, 345, 9) * tint
    y = np.linspace(0, 1, im.height)[:, None] * np.ones((1, im.width))
    in_sky = 1 - smooth(y, sky * 0.75, sky)
    if roses:
        # rose petals are deep and saturated; sunlit pink cloud in the sky is as saturated but much brighter
        sunlit = in_sky * smooth(v, 0.78, 0.88)
        w_pink = w_pink * (1 - smooth(s, 0.45, 0.6) * (1 - sunlit))
        w_pink = np.maximum(w_pink, band(h, 340, 358, 6) * tint * sunlit)
    else:
        w_pink = np.maximum(w_pink, band(h, 340, 356, 6) * tint * (1 - smooth(s, 0.5, 0.65)) * smooth(v, 0.6, 0.75))

    # Every target is a full colour and the paint is blended toward it in RGB: violet, cool pink and ember sit on
    # different sides of the wheel, and a hue-arc blend at a soft mask edge would pass through green or magenta.
    def lerp(a, b, w):
        return a + (b - a) * w[..., None]

    # violet: hue spread around 282 is kept (compressed), so shadows and light still differ in temperature; bright,
    # pale violet (sky glow, marble, snow) loses less value than the deep shadow tones
    t_violet = rgb_from_hsv(cool + np.clip(h - 282, -40, 40) * spread, np.clip(s * sat, 0, 0.82),
                            np.clip(v * (val + (1 - val) * smooth(v, 0.6, 0.95)), 0, 1))
    if pink == 'ember':
        # pale pinks in the sky become a soft ember dusk (the palette's one warm accent); pink stone below goes cool
        lit = smooth(v, 0.55, 0.8) * (1 - smooth(s, 0.7, 0.88)) * in_sky
        cool_pink = rgb_from_hsv(np.full_like(h, cool + 4.0), np.clip(s * sat * 0.8, 0, 0.6), np.clip(v * val, 0, 1))
        ember_pink = rgb_from_hsv(ember + np.clip(h - 330, -20, 20) * 0.15, np.clip(s * 0.82 + 0.04, 0, 0.62), v)
        t_pink = lerp(cool_pink, ember_pink, lit)
    else:
        t_pink = rgb_from_hsv(pink + np.clip(h - 330, -20, 20) * 0.1, np.clip(s * sat * 0.9, 0, 0.6), v)
    w_all = np.maximum(w_violet, w_pink)
    f_pink = w_pink / np.maximum(w_violet + w_pink, 1e-6)
    out = lerp(rgb, lerp(t_violet, t_pink, f_pink), w_all)
    if warm_floor:
        # battle floors and hall pillars were painted in sunset-lit salmon stone: below the sky line it goes cool steel,
        # keeping a trace of warmth; saturated reds (roses, awnings) and dark wood are left alone
        g0 = sky if ground is None else ground
        below = smooth(y, g0 * 0.85, g0 + 0.08)
        w_warm = band(h, 350, 34, 8) * smooth(s, 0.08, 0.16) * (1 - smooth(s, 0.42, 0.56)) * smooth(v, 0.45, 0.65) * below
        steel = rgb_from_hsv(np.full_like(h, cool + 2.0), np.clip(s * 0.5, 0, 0.3), np.clip(v * 0.95, 0, 1))
        out = lerp(out, steel, w_warm * 0.85 * (1 - w_all))
    if mode == 'RGB':
        return Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGB')
    res = np.concatenate([out, al[..., None]], -1)
    return Image.fromarray((np.clip(res, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA')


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


def _bg_job(style):
    return lambda im: recolor_bg(im, **style)


JOBS = [(f'garrick_{p}', 'sprite', recolor, 86) for p in POSES] + [
    ('logo', 'sprite', recolor_logo, 86),
    ('title_sky', 'bg', lambda im: recolor_scene(im, sky=True), 80),
    ('title_ruins', 'layer', recolor_scene, 84),
    ('title_fore', 'layer', recolor_scene, 84),
    ('bg_title', 'bg', recolor_scene, 80),
    ('bg_hall', 'bg', _bg_job(BG_STYLE['hall']), 80),
] + [(f'bg_{kind}_c{c}', 'bg', _bg_job({**extra, **BG_STYLE[c]}), 80)
     for c in (1, 2, 6, 9, 10)
     # battle floors are cooled too; map paths keep their warm sand
     for kind, extra in (('battle', {'sky': 0.5, 'warm_floor': True}), ('map', {'sky': 0.2}))]


# ---------------------------------------------------------------- chapter 11: The Frostforge (recomposited, no new paint)
# Chapter 11 used to borrow the chapter 5 forge with a CSS hue-rotate. It now has its own backdrops, built from two painted
# chapters: the chapter 5 forge gives the architecture, furnaces and molten falls; the chapter 6 frost peaks give the snow
# drifts, icicles and ice shards laid over it. The stone goes midnight steel, the furnace sky becomes a glacier-cyan
# aurora, the fire is pulled to ember (never yellow), and a soft rime vignette frosts the edges.
C11 = {
    # sky_end: lower edge of the sky band; snow_from: snow from the peaks starts below this; glow: ember halo strength;
    # frost_s: pale, low-saturation stone up to this saturation takes rime (the map's salmon road needs more)
    # out / q / blur: sized for the single-file budget (scripts/build_single.py re-encodes at q62 anyway): ~60 KB and ~85 KB
    'battle': dict(sky_end=0.32, snow_from=0.5, glow=0.5, frost_s=0.35, out=None, q=62, blur=0.6),
    'map': dict(sky_end=0.14, snow_from=0.0, glow=0.32, frost_s=0.5, out=600, q=62, blur=1.0),
}


def _soft(x, r):
    im = Image.fromarray((np.clip(x, 0, 1) * 255).astype(np.uint8))
    return np.asarray(im.filter(ImageFilter.GaussianBlur(r))).astype(float) / 255.0


def compose_c11(kind: str) -> Image.Image:
    cfg = C11[kind]
    forge = np.asarray(Image.open(os.path.join(RAW, f'bg_{kind}_c5.png')).convert('RGB')).astype(float) / 255.0
    ice = np.asarray(Image.open(os.path.join(RAW, f'bg_{kind}_c6.png')).convert('RGB')).astype(float) / 255.0
    H, W = forge.shape[:2]
    y = np.linspace(0, 1, H)[:, None] * np.ones((1, W))
    x = np.ones((H, 1)) * np.linspace(0, 1, W)[None, :]

    def lerp(a, b, w):
        return a + (b - a) * w[..., None]

    h, s, v = hsv(forge)
    sky = 1 - smooth(y, cfg['sky_end'] - 0.08, cfg['sky_end'])
    fire = band(h, 14, 58, 6) * smooth(s, 0.5, 0.65) * smooth(v, 0.84, 0.95) * (1 - sky * 0.85)
    cold = rgb_from_hsv(212 + np.clip(h - 15, -30, 30) * 0.2, np.clip(0.22 + s * 0.35, 0, 0.55), np.clip(v * 0.56 + 0.02, 0, 1))
    w_cloud = sky * band(h, 330, 40, 10) * smooth(s, 0.3, 0.45) * smooth(v, 0.5, 0.7)
    cold = lerp(cold, rgb_from_hsv(192 + np.clip(h - 10, -25, 25) * 0.4, np.clip(s * 0.7, 0, 0.7), np.clip(v * 0.82, 0, 1)), w_cloud)
    frost = smooth(v, 0.55, 0.82) * (1 - smooth(s, cfg['frost_s'], cfg['frost_s'] + 0.2)) * (1 - fire) * (1 - sky)
    cold = lerp(cold, np.clip(np.array([0.74, 0.88, 0.98]) * (v[..., None] * 0.9 + 0.08), 0, 1), frost * 0.7)
    hot = rgb_from_hsv(16 + np.clip(h - 30, -30, 30) * 0.3, np.clip(s * 1.05, 0, 0.95), v)
    out = lerp(cold, hot, fire)

    ih, isat, iv = hsv(ice)
    icec = rgb_from_hsv(200 + np.clip(ih - 205, -20, 20) * 0.3, np.clip(isat * 1.1 + 0.05, 0, 0.6), np.clip(iv * 0.86, 0, 1))
    snow = smooth(iv, 0.84, 0.94) * (1 - smooth(isat, 0.12, 0.22)) * smooth(y, cfg['snow_from'] - 0.05, cfg['snow_from'])
    out = lerp(out, icec, snow * 0.85)

    glow = _soft(fire, max(H, W) * 0.035)
    out = out + np.array([1.0, 0.54, 0.30]) * (glow * cfg['glow'] * (1 - fire) * (1 - frost * 0.8))[..., None]

    rng = np.random.default_rng(11)
    n = _soft(rng.random((H // 24, W // 24)), 0.8)
    n = np.asarray(Image.fromarray((n * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC)).astype(float) / 255
    d = np.sqrt(((x - 0.5) / 0.5) ** 2 + ((y - 0.5) / 0.5) ** 2) / 1.414
    rime = smooth(d, 0.66, 1.0) * (0.7 + 0.6 * smooth(n, 0.4, 0.65))
    out = lerp(out, np.array([0.80, 0.94, 1.0]) * np.ones_like(out), np.clip(rime * 0.26, 0, 0.32))
    im = Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGB')
    if cfg['blur']:
        im = im.filter(ImageFilter.GaussianBlur(cfg['blur']))
    if cfg['out'] and cfg['out'] < W:
        im = im.resize((cfg['out'], round(H * cfg['out'] / W)), Image.LANCZOS)
    return im


def build_c11(preview=None) -> None:
    log = json.load(open(LOG))
    for kind in ('battle', 'map'):
        name = f'bg_{kind}_c11'
        im = compose_c11(kind)
        if preview:
            im.save(os.path.join(preview, name + '.png'))
            continue
        dst = os.path.join(OUT, name + '.webp')
        im.save(dst, 'WEBP', quality=C11[kind]['q'], method=6)
        log[name] = {'alpha': False, 'bytes': os.path.getsize(dst), 'h': im.height, 'kind': 'bg', 'w': im.width}
        print(f'{name}: {im.width}x{im.height} {os.path.getsize(dst) // 1024}KB')
    if not preview:
        with open(LOG, 'w') as f:
            json.dump(log, f, indent=1, sort_keys=True)
            f.write('\n')


def main() -> None:
    args = sys.argv[1:]
    if args and args[0] == 'c11':
        pv = args[args.index('--preview') + 1] if '--preview' in args else None
        if pv:
            os.makedirs(pv, exist_ok=True)
        build_c11(pv)
        return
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
