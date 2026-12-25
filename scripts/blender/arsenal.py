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


def flip(pts, H):
    """Upside down copy of a point list (the lower limb of a bow)."""
    return [(p[0], H - p[1], *p[2:]) for p in pts]


def arm(name, mat, top, bot, depth=16, y=-12, cols=DIAMOND, two=True, n=30):
    """A ridged horn between a top and a bottom edge line; mirrored to the left when `two`."""
    A, B = spline(top, 8), spline(bot, 8)
    loft(name, mat, A, B, cols, depth, y, n)
    if two:
        loft(name + '_l', mat, m(A), m(B), cols, depth, y, n)


def feather(name, mat, x, z, ang, length, w, bend=0.0, y=0.0, depth=6, fat=.38, wave=0.0, n=26, cols=DIAMOND):
    """A curved leaf or flame from (x, z): ang clockwise from up, bend = sideways drift of the tip as a share of the length."""
    ca, sa = math.cos(math.radians(ang)), math.sin(math.radians(ang))
    A, B = [], []
    for i in range(n):
        t = i / (n - 1)
        c = bend * length * t * t + wave * math.sin(t * 6.283) * w
        hw = w / 2 * min(1, .45 + t / fat * .55) * (1 - max(0, (t - fat) / (1 - fat)) ** 1.7)
        for L, q in ((A, c - hw), (B, c + hw)):
            v = t * length
            L.append((x + q * ca + v * sa, z - q * sa + v * ca))
    v, f = [], []
    k = len(cols)
    for i in range(n):
        t = i / (n - 1)
        d = depth * (1 - t ** 3)
        for u, e in cols:
            q = (u + 1) / 2
            v.append((A[i][0] + (B[i][0] - A[i][0]) * q, -e * d, A[i][1] + (B[i][1] - A[i][1]) * q))
    for i in range(n - 1):
        for j in range(k - 1):
            a = i * k + j
            f.append((a, a + 1, a + k + 1, a + k))
    return mesh(name, mat, v, f, y)


def star(name, mat, x, z, R, r, n=4, depth=10, y=0.0, rot=0.0, long=None):
    """Faceted star: a raised centre and n points; `long` = {point index: factor} stretches some rays."""
    v = [(x, -depth, z)]
    for i in range(2 * n):
        q = (R * (long or {}).get(i // 2, 1)) if i % 2 == 0 else r
        a = math.pi * i / n + rot
        v.append((x + q * math.sin(a), 0, z + q * math.cos(a)))
    return mesh(name, mat, v, [(0, 1 + i, 1 + (i + 1) % (2 * n)) for i in range(2 * n)], y)


BEVEL5 = [(-1, 0), (-.56, 1), (.56, 1), (1, 0)]


def frostbrand():
    # broad glacier blade: steel bevels around a channel of ice
    L = [(-31, 172), (-33, 200), (-27, 214), (-35, 232), (-34, 330), (-40, 414), (0, 508)]
    loft('blade', 'frost', L, m(L), [(-1, 0), (-.52, 1), (-.3, 1), (.3, 1), (.52, 1), (1, 0)], 15, n=90, dfun=lambda t: 1 if t < .8 else max(.1, (1 - t) / .2))
    core = [(-12, 176), (-13, 330), (-14, 400), (0, 440)]
    loft('channel', 'deepice', core, m(core), DIAMOND, 5, y=-13, n=40)
    # ice growing out of the shoulders
    for i, (x, z, a, l, w) in enumerate([(19, 172, 32, 66, 21), (28, 166, 58, 56, 19), (14, 176, 12, 80, 19)]):
        crystal('ice%d' % i, 'ice', x, z, a, l, w, y=-8 - i * 3, seed=i)
        crystal('icel%d' % i, 'ice', -x, z, -a, l * [.92, 1.08, .86][i], w, y=-8 - i * 3, seed=i + 7)
    arm('guard', 'steel', [(0, 184), (30, 178), (62, 184), (90, 226, 1)], [(0, 136), (34, 138), (76, 158), (90, 226, 1)], 17, -14)
    arm('claw', 'dksteel', [(8, 146), (36, 140), (54, 116, 1)], [(8, 128), (28, 124), (54, 116, 1)], 9, -10)
    plate('gemset', 'dksteel', ngon(0, 160, 30, 6, 0, .84, 1.12), y=-28, thick=4, bev=4)
    gem('gem', 'ice', ngon(0, 160, 23, 6, 0, .84, 1.12), y=-37, depth=10)
    lathe('collar', 'steel', [(14, 112), (19, 115), (19, 125), (14, 130)])
    grip('grip', 'blueleather', 50, 116, 13, 17, 3)
    lathe('ferrule', 'steel', [(14, 40), (19, 43), (19, 52), (14, 55)])
    gem('pommel', 'ice', ngon(0, 22, 23, 6, 0, .86, 1), y=-3, depth=14)
    return 210, 516


def gloomhooks():
    # a marsh reaper's hook: heavy spine outside, a wide bevel honed toward the crook
    out = spline([(-30, 182, 1), (-50, 246), (-60, 318), (-48, 396), (-8, 464), (48, 494), (102, 466), (124, 378, 1)], 10)
    inn = spline([(26, 182, 1), (10, 246), (2, 312), (16, 366), (48, 398), (84, 404), (108, 396), (124, 378, 1)], 10)
    loft('blade', 'marsh', out, inn, [(-1, 0), (-.72, .85), (-.05, 1), (1, 0)], 17, n=80)
    for i, (x, z, a, l, w) in enumerate([(-50, 262, -68, 44, 24), (-55, 344, -62, 46, 24), (-28, 428, -42, 42, 22)]):
        crystal('barb%d' % i, 'bog', x + 8, z, a, l, w, y=6, seed=i, tip=.72)
    arm('root', 'bog', [(0, 206), (34, 200), (62, 206), (84, 240, 1)], [(0, 158), (36, 160), (74, 178), (84, 240, 1)], 20, -14)
    arm('claw', 'bog', [(8, 170), (44, 160), (60, 128, 1)], [(8, 146), (32, 142), (60, 128, 1)], 12, -8)
    plate('set', 'dkgold', ngon(0, 184, 38, 8, math.pi / 8), y=-30, thick=5, bev=6)
    gem('eye', 'wisp', ngon(0, 184, 26, 8, math.pi / 8), y=-41, depth=12)
    lathe('collar', 'dkgold', [(20, 134), (27, 138), (27, 152), (20, 158)])
    grip('grip', 'tealleather', 54, 138, 20, 23, 4)
    lathe('ferrule', 'dkgold', [(20, 42), (28, 46), (28, 58), (20, 63)])
    lathe('pommel', 'dkgold', [(6, 2), (22, 8), (28, 24), (24, 40), (18, 46)])
    gem('wispgem', 'wisp', ngon(0, 24, 14, 6), y=-26, depth=8)
    return 300, 516


def emberwing():
    H = 516
    ups = [(-30, 306, 1), (-44, 346), (-34, 410), (2, 458), (46, 492, 1)]
    dns = [(-8, 306, 1), (-22, 346), (-12, 398), (18, 438), (46, 492, 1)]
    F = [(-30, 322, -84, 62, 34, -.20), (-36, 344, -66, 84, 36, -.20), (-34, 372, -50, 100, 38, -.18), (-24, 402, -34, 104, 36, -.16), (-4, 432, -17, 92, 32, -.14)]
    for lo in (0, 1):
        s = 'l' if lo else 'u'
        q = (lambda p: flip(p, H)) if lo else (lambda p: p)
        for i, (x, z, a, l, w, b) in enumerate(F):
            if lo:
                z, a, b = H - z, 180 - a, -b
            y = -3 - (4 - i) * 5
            wv = -.34 if lo else .34
            feather(f'fa{s}{i}', 'fire3', x, z, a, l * 1.08, w * 1.06, b, y, 7, .32, wv)
            feather(f'fb{s}{i}', 'fire2', x, z, a, l * .84, w * .74, b, y - 5, 5, .30, wv)
            feather(f'fc{s}{i}', 'fire', x, z, a, l * .60, w * .44, b, y - 9, 4, .30, wv)
        loft('limb' + s, 'gold', q(spline(ups, 10)), q(spline(dns, 10)), DIAMOND, 14, -34, 40)
        z = 318 if not lo else H - 318
        d = -1 if lo else 1
        plate('set' + s, 'gold', [(-19 + a, z + d * b) for a, b in [(0, 36), (15, 12), (30, 18), (19, -8), (10, -17), (-10, -17), (-19, -8), (-32, 16), (-14, 12)]], y=-46, thick=4, bev=5)
        gem('gem' + s, 'ember', ngon(-19, z, 14, 4, 0, .8, 1.1), y=-56, depth=8)
        star('tip' + s, 'gold', 46, 492 if not lo else H - 492, 13, 6, 4, 8, -36)
    grip('grip', 'crimleather', 214, 302, 12, 16, 3, x=-19, y=-20)
    return 320, H


def galeglaive():
    H = 564
    bel = spline([(-14, 392, 1), (-44, 420), (-60, 462), (-48, 514), (8, 560, 1)], 10)
    spi = spline([(14, 392, 1), (14, 424), (2, 462), (-4, 510), (8, 560, 1)], 10)
    loft('blade', 'gale', bel, spi, [(-1, 0), (-.25, .95), (.35, 1), (1, .2)], 14, -6, 60)
    arm('back', 'platinum', [(4, 398), (48, 400), (76, 436), (60, 500, 1)], [(4, 422), (34, 424), (50, 446), (60, 500, 1)], 11, -8, two=False)
    arm('hook', 'platinum', [(6, 396), (38, 388), (56, 352, 1)], [(6, 374), (32, 370), (56, 352, 1)], 9, -12)
    star('burst', 'gold', 0, 390, 34, 15, 4, 10, -22)
    gem('gem', 'galegem', ngon(0, 390, 15, 8, math.pi / 8), y=-30, depth=8)
    lathe('neck', 'gold', [(8, 346), (14, 350), (14, 360), (10, 366), (12, 376)])
    lathe('shaft', 'navy', [(8.5, 40), (8.5, 350)])
    grip('wrap', 'whiteleather', 170, 262, 10.5, 15, 2.4)
    for i, z in enumerate((164, 262, 306)):
        lathe('band%d' % i, 'gold', [(9, z - 6), (13, z - 4), (13, z + 4), (9, z + 6)])
    lathe('butt', 'gold', [(8, 38), (14, 42), (14, 52), (9, 57)])
    gem('spike', 'galegem', [(0, 0), (-12, 24), (-9, 40), (9, 40), (12, 24)], y=-4, depth=9)
    # storm ribbons tied under the blade
    for i, (pts, w) in enumerate([([(4, 350), (30, 336), (32, 306), (48, 280), (42, 244)], 15), ([(4, 348), (24, 322), (18, 292), (30, 262)], 13)]):
        P = np.array(spline(pts, 10))
        T = np.gradient(P, axis=0)
        T /= np.hypot(*T.T)[:, None]
        N = np.c_[-T[:, 1], T[:, 0]]
        t = np.linspace(0, 1, len(P))[:, None]
        hw = w / 2 * (.5 + .9 * t) * np.where(t > .97, .1, 1)
        loft('rib%d' % i, 'ribbon', [tuple(p) for p in P + N * hw], [tuple(p) for p in P - N * hw], [(-1, 0), (0, 1), (1, .2)], 7, -14 - i * 4, 50, taper=False)
    return 190, H


def hoarfrost_fangs():
    out = spline([(34, 186, 1), (62, 250), (80, 330), (76, 414), (38, 508, 1)], 10)
    inn = spline([(-32, 186, 1), (-10, 250), (4, 330), (12, 414), (38, 508, 1)], 10)
    loft('fang', 'frost', inn, out, [(-1, 0), (-.4, .9), (.05, 1), (.55, .85), (1, 0)], 18, n=70)
    ci = spline([(-8, 200, 1), (12, 262), (26, 330), (32, 400), (36, 452, 1)], 10)
    co = spline([(12, 200, 1), (34, 262), (48, 330), (48, 392), (36, 452, 1)], 10)
    loft('marrow', 'deepice', ci, co, DIAMOND, 5, -17, 40)
    for i, (x, z, a, l, w) in enumerate([(40, 212, 74, 52, 25), (56, 258, 60, 52, 25), (68, 308, 46, 46, 22)]):
        crystal('spur%d' % i, 'ice', x - 8, z, a, l, w, y=4 - i * 2, seed=i + 2)
    # the lesser fang closes the jaw
    loft('fang2', 'ice', spline([(-60, 182, 1), (-74, 226), (-68, 276), (-36, 330, 1)], 10), spline([(-22, 182, 1), (-36, 226), (-40, 270), (-36, 330, 1)], 10), [(-1, 0), (-.2, 1), (1, 0)], 13, -4, 40)
    arm('horn', 'platinum', [(0, 212), (44, 206), (82, 190), (100, 132, 1)], [(0, 158), (42, 164), (70, 162), (100, 132, 1)], 20, -14)
    for i, (x, a, l) in enumerate([(-22, 200, 40), (22, 160, 40), (-9, 188, 48), (10, 172, 48)]):
        feather('fur%d' % i, 'snow', x, 166, a, l, 24, 0, -20 - i * 3, 8, .3)
    plate('set', 'dksteel', ngon(0, 186, 41, 10, 0, .84, 1), y=-36, thick=4, bev=6)
    gem('eye', 'cyan', ngon(0, 186, 30, 10, 0, .82, 1), y=-46, depth=13, table=.5)
    grip('grip', 'blueleather', 56, 146, 20, 23, 4)
    lathe('ferrule', 'platinum', [(20, 44), (28, 48), (28, 60), (20, 65)])
    crystal('pom', 'ice', 0, 50, 180, 50, 38, y=-6, seed=5, tip=.5)
    crystal('pom1', 'ice', 16, 48, 156, 34, 20, y=-2, seed=6)
    crystal('pom2', 'ice', -16, 48, 204, 34, 20, y=-2, seed=8)
    return 260, 516


def rimeforge():
    H = 520
    for i, (x, a, l, w) in enumerate([(62, 24, 46, 26), (34, 12, 62, 30), (0, 0, 78, 36)]):
        crystal('crown%d' % i, 'ice', x, 440, a, l, w, y=-2 - i * 5, seed=i)
        if x:
            crystal('crownl%d' % i, 'ice', -x, 440, -a, l * .94, w, y=-2 - i * 5, seed=i + 5)
    for i, (x, l, w) in enumerate([(116, 34, 16), (100, 56, 20), (84, 38, 16)]):
        crystal('icl%d' % i, 'ice', x, 362, 180, l, w, y=6, seed=i, tip=.8)
        crystal('icll%d' % i, 'ice', -x, 362, 180, l * [1.3, .8, 1.1][i], w, y=6, seed=i + 3, tip=.8)
    plate('core', 'dksteel', [(-84, 362), (84, 362), (84, 462), (56, 470), (-56, 470), (-84, 462)], y=0, thick=20, bev=9)
    face = [(74, 354), (112, 350), (138, 378), (140, 444), (114, 474), (74, 472)]
    gem('faceR', 'ice', face, y=-10, depth=36, table=.5, mid=.82)
    gem('faceL', 'ice', [(-x, z) for x, z in face][::-1], y=-10, depth=36, table=.5, mid=.82)
    for sx in (1, -1):
        b = [(sx * x, z) for x, z in [(56, 350), (80, 346), (80, 480), (56, 476)]]
        plate('band%d' % sx, 'platinum', b if sx > 0 else b[::-1], y=-34, thick=6, bev=6)
        for z in (368, 458):
            star('riv%d%d' % (sx, z), 'gold', sx * 68, z, 9, 7, 4, 6, -48)
    plate('set', 'platinum', ngon(0, 414, 50, 6, 0, .92, 1), y=-24, thick=6, bev=7)
    gem('heart', 'cyan', ngon(0, 414, 37, 6, 0, .92, 1), y=-38, depth=16, table=.5)
    lathe('neck', 'platinum', [(16, 318), (28, 324), (28, 338), (20, 344), (32, 364)])
    grip('grip', 'blueleather', 196, 320, 14.5, 19, 3.2)
    lathe('mid', 'platinum', [(15, 180), (23, 185), (23, 197), (15, 202)])
    grip('grip2', 'blueleather', 62, 182, 14.5, 19, 3.2)
    lathe('ferrule', 'platinum', [(15, 48), (24, 53), (24, 66), (15, 71)])
    gem('pommel', 'ice', ngon(0, 28, 29, 6, 0, .9, 1), y=-4, depth=18)
    arm('pomclaw', 'platinum', [(0, 58), (18, 56), (32, 40), (24, 12, 1)], [(0, 44), (12, 44), (20, 34), (24, 12, 1)], 8, -16)
    return 320, H


def starfall():
    H = 520
    ups = [(-44, 304, 1), (-74, 352), (-64, 424), (-14, 476), (54, 512, 1)]
    dns = [(-14, 304, 1), (-38, 352), (-28, 410), (10, 450), (54, 512, 1)]
    iu = [(-36, 312, 1), (-65, 354), (-56, 420), (-12, 466), (36, 494, 1)]
    ind = [(-21, 312, 1), (-46, 354), (-36, 412), (4, 454), (36, 494, 1)]
    F = [(-50, 316, -62, 72, 24), (-64, 340, -42, 104, 26), (-62, 384, -24, 116, 26), (-38, 428, -9, 88, 22)]
    for lo in (0, 1):
        s = 'l' if lo else 'u'
        q = (lambda p: flip(p, H)) if lo else (lambda p: p)
        for i, (x, z, a, l, w) in enumerate(F):
            if lo:
                z, a = H - z, 180 - a
            crystal(f'ray{s}{i}', 'cyan' if lo else 'crimson', x, z, a, l, w, y=-2 - (3 - i) * 5, seed=i + 3 * lo, tip=.62)
        loft('limb' + s, 'platinum', q(spline(ups, 10)), q(spline(dns, 10)), BEVEL5, 13, -22, 50)
        loft('sky' + s, 'night', q(spline(iu, 10)), q(spline(ind, 10)), DIAMOND, 6, -33, 50)
        z = 486 if not lo else H - 486
        crystal('nock' + s, 'cyan' if lo else 'crimson', 40, z, 48 if not lo else 132, 40, 18, y=-30, seed=4)
    grip('grip', 'navy', 208, 312, 13, 17, 3, x=-29, y=-22)
    for i, z in enumerate((208, 312)):
        lathe('col%d' % i, 'platinum', [(13, z - 8), (19, z - 4), (19, z + 4), (13, z + 8)], x=-29, y=-24)
    star('halo', 'platinum', -29, 260, 40, 17, 8, 10, -44, long={0: 1.45, 4: 1.45, 2: .95, 6: 1.25})
    star('core', 'star', -29, 260, 34, 10, 4, 12, -54, long={0: 1.15, 2: 1.15})
    return 330, H


def auroracleave():
    L = [(-38, 176), (-34, 204), (-50, 232), (-44, 300), (-58, 386), (-46, 438), (0, 512)]
    loft('shell', 'platinum', L, m(L), BEVEL5, 15, n=90, dfun=lambda t: 1 if t < .82 else max(.1, (1 - t) / .18))
    C = [(-26, 178), (-24, 208), (-35, 238), (-30, 300), (-41, 384), (-31, 430), (0, 484)]
    loft('sky', 'prism', C, m(C), [(-1, 0), (-.35, .8), (0, 1), (.35, .8), (1, 0)], 9, y=-15, n=80, dfun=lambda t: 1 if t < .82 else max(.1, (1 - t) / .18))
    # shards torn from the edges: crimson on the left, cyan on the right
    for i, (x, z, a, l, w) in enumerate([(68, 330, 7, 76, 21), (80, 402, 13, 56, 17), (62, 462, 24, 44, 14)]):
        for sx, nm, mt in ((1, 'shR', 'cyan'), (-1, 'shL', 'crimson')):
            c, q = math.cos(math.radians(a * sx)), math.sin(math.radians(a * sx))
            k, dz = (1, 0) if sx > 0 else (.92, 12 - i * 4)
            pts = [(0, l * .56), (w / 2, l * .06), (0, -l * .5), (-w / 2, l * .06)]
            gem(f'{nm}{i}', mt, [(sx * x + (u * c + v * q) * k, z + dz + (-u * q + v * c) * k) for u, v in pts], y=0, depth=8, table=.3, mid=.6)
    for i, (x, z, a, l, w) in enumerate([(26, 178, 44, 92, 26), (36, 170, 68, 84, 24), (18, 186, 20, 96, 24)]):
        crystal('fanR%d' % i, 'cyan', x, z, a, l, w, y=-10 - i * 3, seed=i + 1)
        crystal('fanL%d' % i, 'crimson', -x, z, -a, l, w, y=-10 - i * 3, seed=i + 9)
    arm('wing', 'platinum', [(0, 190), (44, 182), (88, 190), (124, 246, 1)], [(0, 134), (46, 136), (104, 162), (124, 246, 1)], 20, -20)
    arm('claw', 'platinum', [(8, 150), (48, 140), (76, 98, 1)], [(8, 126), (38, 122), (76, 98, 1)], 12, -12)
    star('halo', 'platinum', 0, 164, 46, 21, 8, 11, -40, long={0: 1.35, 4: 1.0, 2: 1.05, 6: 1.05})
    star('core', 'star', 0, 164, 36, 11, 4, 13, -52, long={0: 1.15})
    lathe('collar', 'platinum', [(15, 106), (21, 110), (21, 121), (15, 126)])
    grip('grip', 'navy', 52, 112, 14, 17, 3)
    lathe('ferrule', 'platinum', [(15, 42), (21, 46), (21, 55), (15, 59)])
    star('pomhalo', 'platinum', 0, 26, 27, 15, 6, 9, -12)
    star('pommel', 'star', 0, 26, 19, 8, 4, 9, -22)
    return 290, 516


if __name__ == '__main__':
    for n in sys.argv[2:]:
        reset()
        w, h = globals()[n]()
        render(os.path.join(OUT, n), w, h, 3, 20)
