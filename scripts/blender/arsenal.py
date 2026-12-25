"""The eight Frostforge weapons and the rune stones as geometry. Run inside Blender's Python:
    python arsenal.py OUT_DIR name [name...]      renders the buffers; scripts/blender/arsenal_paint.py paints them.
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ars_geo import *

OUT = sys.argv[1]


def ngon(x, z, r, n=6, rot=0, sx=1.0, sz=1.0):
    return [(x + r * sx * math.sin(2 * math.pi * i / n + rot), z + r * sz * math.cos(2 * math.pi * i / n + rot)) for i in range(n)]


def both(f, *a, **k):
    f(*a, **k)
    k['mirror'] = True
    f(*a, **k)


def m(pts):
    return [(-p[0], *p[1:]) for p in pts]


def frostbrand():
    # broad glacier blade: steel bevels around a channel of ice
    L = [(-27, 172), (-29, 200), (-24, 214), (-31, 232), (-30, 330), (-34, 418), (0, 508)]
    loft('blade', 'frost', L, m(L), [(-1, 0), (-.52, 1), (-.3, 1), (.3, 1), (.52, 1), (1, 0)], 15, n=90, dfun=lambda t: 1 if t < .8 else max(.1, (1 - t) / .2))
    core = [(-10, 176), (-11, 330), (-12, 404), (0, 452)]
    loft('channel', 'deepice', core, m(core), DIAMOND, 5, y=-13, n=40)
    # ice growing out of the shoulders
    for i, (x, z, a, l, w) in enumerate([(17, 168, 34, 62, 19), (24, 160, 62, 50, 17), (13, 172, 14, 74, 17)]):
        crystal('ice%d' % i, 'ice', x, z, a, l, w, y=-8 - i * 3, seed=i)
        crystal('icel%d' % i, 'ice', -x, z, -a, l * [.92, 1.08, .86][i], w, y=-8 - i * 3, seed=i + 7)
    g = [(0, 178, 1), (18, 170), (44, 168), (66, 184), (74, 206, 1), (80, 176), (70, 150), (46, 140), (16, 138), (0, 126, 1)]
    g = spline(g, 8)
    plate('guard', 'steel', g + [(-x, z) for x, z in g[::-1][1:-1]], y=-16, thick=7, bev=7)
    gem('gem', 'ice', ngon(0, 156, 17, 6, 0, .82, 1.15), y=-28, depth=9)
    plate('gemset', 'dksteel', ngon(0, 156, 23, 6, 0, .84, 1.15), y=-22, thick=4, bev=4)
    lathe('collar', 'steel', [(12, 116), (15, 118), (15, 126), (11, 130)])
    grip('grip', 'blueleather', 44, 120, 10.5, 15, 2.6)
    lathe('ferrule', 'steel', [(11, 36), (15, 38), (15, 46), (11, 49)])
    gem('pommel', 'ice', ngon(0, 21, 20, 6, 0, .8, 1), y=-3, depth=12)
    plate('pomset', 'steel', [(-17, 40), (17, 40), (20, 24), (11, 28), (0, 34), (-11, 28), (-20, 24)], y=-8, thick=4, bev=4)
    return 190, 516


if __name__ == '__main__':
    for n in sys.argv[2:]:
        reset()
        w, h = globals()[n]()
        render(os.path.join(OUT, n), w, h, 3, 20)
