"""Writes the forged 9-slice frames (the --ff-* tokens) into src/ui/styles.css.  python3 scripts/ui_frames.py

Each frame is a 48x48 chamfered octagon: an ink line, a bevelled metal rim cut into eight facets that are lit from the upper
left (so an edge reads as solid steel instead of a glowing outline), a dark groove, and a body with inner light. Buttons add
a thick lower lip. Slices: plates and chips 12, buttons 14, panels 16.
"""
import os, re

CSS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'src', 'ui', 'styles.css')


def hx(c): return tuple(int(c[i:i + 2], 16) for i in (1, 3, 5))
def mix(a, b, t): return '#%02x%02x%02x' % tuple(round(x + (y - x) * t) for x, y in zip(hx(a), hx(b)))


def octa(i, c, y1=48):
    """corner points of an octagon inset by i (chamfer c on the outer edge), clockwise from the top edge"""
    k = c - i * .586 + i * .0 if i else c   # parallel inset of a 45 degree chamfer
    a, b, t = i, 48 - i, y1 - i
    k = i + max(c - i * .586, .5)
    return [(k, a), (48 - k, a), (b, k), (b, t - (k - i)), (48 - k, t), (k, t), (a, t - (k - i)), (a, k)]


n = lambda v: ('%.1f' % v).rstrip('0').rstrip('.')
def d(p): return 'M' + 'L'.join(f'{n(x)} {n(y)}' for x, y in p) + 'Z'


# facet light, clockwise from the top edge: top, TR, right, BR, bottom, BL, left, TL
LIGHT = (.92, .62, .34, .06, .0, .16, .5, 1)


def frame(c, rim, w, body, groove='#060c15', ink='#050a12', lip=None, lip_h=0, glow=None, ink_o=.9):
    hi, lo = rim
    y1 = 48 - lip_h
    s = [f"<path d='{d(octa(0, c))}' fill='{ink}' fill-opacity='{ink_o}'/>"]
    if lip:
        s.append(f"<path d='{d(octa(1, c))}' fill='{lip}'/>")
        s.append(f"<path d='M{n(c + .5)} 46.4H{n(47.5 - c)}' stroke='#fff' stroke-opacity='.22' stroke-width='.8'/>")
    o, i = octa(1, c, y1), octa(1 + w, c, y1)
    s.append(f"<path d='{d(o)}' fill='{mix(lo, hi, .4)}'/>")
    for k in range(8):
        q = (k + 1) % 8
        s.append(f"<path d='{d([o[k], o[q], i[q], i[k]])}' fill='{mix(lo, hi, LIGHT[k])}'/>")
    if groove:
        s.append(f"<path d='{d(i)}' fill='{groove}'/>")
        i = octa(1 + w + .9, c, y1)
    st = ''.join(f"<stop offset='{o_}' stop-color='{col}'" + (f" stop-opacity='{al}'" if al != 1 else '') + '/>' for o_, col, al in body)
    s.append(f"<path d='{d(i)}' fill='url(#g)'/>")
    if glow:  # light caught on the inner top edge
        s.append(f"<path d='M{n(i[7][0])} {n(i[7][1])}L{n(i[0][0])} {n(i[0][1] + .5)}H{n(i[1][0])}L{n(i[2][0])} {n(i[2][1])}' fill='none' stroke='{glow[0]}' stroke-opacity='{glow[1]}' stroke-width='1'/>")
    svg = (f"<svg xmlns='http://www.w3.org/2000/svg' width='48' height='48' viewBox='0 0 48 48'><defs><linearGradient id='g' x1='0' y1='0' x2='0' y2='1'>{st}"
           f"</linearGradient></defs>{''.join(s)}</svg>")
    return 'url("data:image/svg+xml;utf8,' + svg.replace('#', '%23') + '")'


def g(*cols, a=1): return [(o, c, a) for o, c in zip((0, .5, 1) if len(cols) == 3 else (0, .34, .62, 1), cols)]


STEEL, COOL, HOT = ('#86a3c4', '#1c2c42'), ('#c9f3ff', '#0f6c9b'), ('#ffd9bd', '#a03f12')
F = {
    # buttons: bright bevel, saturated body with a lit upper half, thick lower lip
    'btn': frame(9, ('#e6faff', '#1c95cf'), 1.6, g('#74dcff', '#35bdf2', '#17a0dc', '#0f83bb'), None, lip='#07476b', lip_h=4, glow=('#ffffff', .55)),
    'btn-ember': frame(9, ('#fff0e2', '#d9581c'), 1.6, g('#ffc294', '#ff9c60', '#ff8240', '#ea6423'), None, lip='#7c290a', lip_h=4, glow=('#ffffff', .6)),
    'btn-steel': frame(9, ('#a9c4e0', '#2b415c'), 1.6, g('#4c6888', '#3a536f', '#304761', '#263a52'), None, lip='#0b1420', lip_h=4, glow=('#d9efff', .28)),
    'btn-danger': frame(9, ('#ffcfc6', '#97302f'), 1.6, g('#e2736a', '#c44d48', '#ab3b3b', '#8b2a30'), None, lip='#46121a', lip_h=4, glow=('#ffffff', .4)),
    'btn-quiet': frame(9, ('#3d5571', '#17263a'), 1.4, g('#1b2a3e', '#17243a', '#121d2d'), None, lip='#0a121d', lip_h=2),
    # panels: a steel frame around a deep, softly lit body
    'panel': frame(11, STEEL, 1.9, g('#2a3d58', '#1d2c42', '#152132'), glow=('#bfe4ff', .16)),
    'panel-hi': frame(11, ('#c4e9fb', '#2d6d94'), 2, g('#31506f', '#213652', '#172940'), glow=('#d6f4ff', .3)),
    'panel-ember': frame(11, HOT, 2, g('#3b2b2a', '#1f2736', '#161f2d'), glow=('#ffd9bd', .26)),
    # plates: recessed rows and pills; chips: small raised keys
    'plate': frame(7, ('#5f7c9d', '#1a2a3f'), 1.5, g('#1a283b', '#131f30', '#0e1826', a=.94), glow=('#bfe4ff', .1), ink_o=.7),
    'plate-ready': frame(7, ('#aee9ff', '#1c6f9b'), 1.7, g('#2b5273', '#1f3d5a', '#17304a'), glow=('#d6f4ff', .32)),
    'plate-ember': frame(7, HOT, 1.7, g('#50342a', '#2a2629', '#1a1c24'), glow=('#ffd9bd', .3)),
    'chip': frame(7, ('#7893b3', '#1f3149'), 1.5, g('#30455f', '#253750', '#1b2a3f'), None, glow=('#d9efff', .16)),
    'chip-on': frame(7, ('#e6faff', '#1c8cc2'), 1.7, g('#38b6e8', '#1b93c9', '#1272a2'), None, glow=('#ffffff', .45)),
}

css = open(CSS).read()
for k, v in F.items():
    css, hit = re.subn(r'(--ff-%s: )url\(".*?"\);' % re.escape(k), lambda m: m.group(1) + v + ';', css, count=1)
    assert hit, k
open(CSS, 'w').write(css)
print('frames', len(F), 'bytes', sum(map(len, F.values())))
