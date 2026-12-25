"""Paints the arsenal from the buffers of arsenal.py:  python arsenal_paint.py BUF_DIR OUT_DIR name [name...]"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ars_paint import *

BUF, OUT = sys.argv[1], sys.argv[2]
P = lambda *a: [(x, z) for x, z in a]


def wig(x0, z0, x1, z1, n=9, amp=5, seed=1):
    """A jagged crack between two points."""
    r = np.random.RandomState(seed)
    t = np.linspace(0, 1, n)
    j = r.uniform(-amp, amp, n) * (np.arange(n) % (n - 1) > 0)
    dx, dz = x1 - x0, z1 - z0
    q = (dx * dx + dz * dz) ** .5
    return [(x0 + dx * a - dz / q * b, z0 + dz * a + dx / q * b) for a, b in zip(t, j)]


def curve(f, n=40):
    return [f(i / (n - 1)) for i in range(n)]


def frostbrand():
    a = Art(f'{BUF}/frostbrand')
    a.base()
    a.tint(['blade'], '1a62b4', lambda x, z: .5 * sm(330, 180, z))
    a.tint(['blade'], 'ffffff', lambda x, z: .3 * sm(430, 505, z))
    a.gleam(['blade', 'channel'], P((-46, 296), (46, 376), (46, 396), (-46, 316)), .42)
    a.gleam(['blade', 'channel'], P((-46, 326), (46, 406), (46, 413), (-46, 333)), .35)
    a.inlay([P((0, 190), (0, 430))], '8ff0ff', 2.6, ['channel'], halo=7)
    a.bloom(['channel', 'gem'], '3cc4ff', 8, .30)
    a.ink()
    a.spark(-20, 402, 24)
    a.spark(24, 222, 16, 'c8f6ff')
    a.save(f'{OUT}/wpn_frostbrand', 512, grip=(0, 82))


def gloomhooks():
    a = Art(f'{BUF}/gloomhooks')
    a.base()
    a.tint(['blade'], '0a3038', lambda x, z: .55 * sm(330, 190, z))
    a.tint(['blade'], 'eaffd0', lambda x, z: .35 * sm(40, 118, x) * sm(380, 430, z))
    a.gleam(['blade'], P((-70, 300), (30, 372), (30, 396), (-70, 324)), .32, 'd8ffe0')
    vein = [(-8, 214), (-22, 262), (-28, 318), (-18, 372), (8, 414), (46, 442), (84, 440)]
    v = [vein, wig(-24, 290, 0, 322, 5, 3, 2), wig(-19, 366, 12, 372, 5, 3, 3), wig(14, 420, 40, 414, 5, 3, 4), wig(-14, 240, -38, 262, 5, 3, 5), wig(28, 432, 40, 468, 5, 3, 6)]
    a.inlay(v, '3cf08a', 3.6, ['blade'], core='f2ffe0', halo=8, cut='062420')
    a.bloom(['eye', 'wispgem'], '3cf08a', 9, .45)
    a.ink(outer=3.8)
    a.spark(-8, 194, 20, 'f0ffe8')
    a.spark(108, 434, 20, 'ffffff')
    a.spark(-34, 402, 14, 'd0ffe0')
    a.save(f'{OUT}/wpn_gloomhooks', 512, grip=(0, 96))


def emberwing():
    a = Art(f'{BUF}/emberwing')
    a.base()
    for s, z in (('u', lambda Z: Z), ('l', lambda Z: 516 - Z)):
        # each plume is hottest at its root and cools to wine red at the tip
        a.tint([f'fa{s}*', f'fb{s}*'], 'ffe07a', lambda x, Z: .55 * sm(74, 24, np.hypot(x + 22, z(Z) - 372)))
        a.tint([f'fa{s}*'], 'a80c1c', lambda x, Z: .60 * sm(70, 130, np.hypot(x + 14, z(Z) - 372)))
        a.tint([f'fc{s}*'], 'fff2b8', lambda x, Z: .5 * sm(80, 20, np.hypot(x + 22, z(Z) - 372)))
    a.bloom(['fb*', 'fc*'], 'ff6a14', 10, .34)
    a.bloom(['gem*'], 'ff8a2a', 7, .4)
    a.ink(merge=[(f'fa{s}{i}', f'fb{s}{i}', f'fc{s}{i}') for s in 'ul' for i in range(5)])
    a.cord(P((46, 34), (46, 482)), 3.4, ['ffb040', 'ff7a1e', 'ffb040'], 'fff6c0', '4a0c08', 7, .7)
    for x, z, r in [(-96, 470, 5), (-112, 420, 4), (-62, 512, 4), (-104, 66, 5), (-116, 112, 3.5), (-128, 300, 4.5), (-122, 214, 4), (-70, 8, 3.5), (78, 300, 4), (70, 196, 3.5), (84, 238, 2.6)]:
        a.spark(x, z, r * 3.6, 'ffa040', fine=True)
    a.spark(-14, 324, 17, 'fff6d8')
    a.spark(-14, 204, 15, 'fff6d8')
    a.save(f'{OUT}/wpn_emberwing', 512, grip=(-19, 258), sat=1.28)


def galeglaive():
    a = Art(f'{BUF}/galeglaive')
    a.base()
    a.tint(['blade'], '1a7c8c', lambda x, z: .5 * sm(470, 400, z))
    a.gleam(['blade'], P((-70, 440), (30, 500), (30, 516), (-70, 456)), .5)
    sw = lambda cx, cz, r, t0, t1, k: curve(lambda t: (cx + r * (1 - k * t) * np.cos(t0 + (t1 - t0) * t), cz + r * (1 - k * t) * np.sin(t0 + (t1 - t0) * t)))
    a.inlay([[(-6, 412), (-20, 440), (-22, 470), (-12, 500), (2, 530)], sw(-32, 460, 13, -.8, 5.4, .75)], '58f0e0', 2.8, ['blade'], halo=6, cut='0c3c48')
    a.bloom(['gem', 'spike'], '58f0e0', 8, .42)
    a.ink()
    a.spark(-4, 396, 18)
    a.spark(-50, 486, 18)
    a.spark(66, 470, 12, 'd8fffa')
    a.save(f'{OUT}/wpn_galeglaive', 560, grip=(0, 190))


def hoarfrost_fangs():
    a = Art(f'{BUF}/hoarfrost_fangs')
    a.base()
    a.tint(['fang', 'fang2'], '1458b0', lambda x, z: .5 * sm(320, 190, z))
    a.tint(['fang'], 'ffffff', lambda x, z: .4 * sm(400, 500, z))
    a.gleam(['fang', 'marrow'], P((-20, 300), (90, 370), (90, 392), (-20, 322)), .42)
    a.inlay([[(2, 206), (24, 262), (38, 330), (41, 392), (36, 438)], wig(24, 262, 8, 292, 5, 3, 1), wig(37, 322, 58, 346, 5, 3, 2), wig(41, 380, 22, 408, 5, 3, 3)], '6ae8ff', 3.2, ['marrow', 'fang'], halo=9, cut='0a2a6a')
    a.bloom(['marrow', 'eye'], '36c8ff', 10, .38)
    # the living eye: a slit pupil with a cold ring of light
    e = np.hypot((a.X) / 21, (a.Z - 186) / 25)
    M = a.mask('eye')
    a._lay(M * sm(.35, 1.0, e) * .55, '06406e')
    a._lay(M * np.exp(-((e - .55) / .16) ** 2) * .75, 'c8fbff', 'screen')
    a._lay(a.poly(curve(lambda t: (6.5 * np.sin(np.pi * 2 * t), 186 + 21 * np.cos(np.pi * 2 * t)) if False else ((6.5 * (1 - abs(1 - 2 * ((2 * t) % 1))) * (1 if t < .5 else -1)), 186 + 22 * (1 - 2 * ((2 * t) % 1)) * (1 if t < .5 else -1))), .5 * a.k) * M, '04122c')
    a.ink(outer=3.8)
    a.spark(-9, 199, 13)
    a.spark(30, 466, 26)
    a.spark(-40, 318, 16, 'd8faff')
    a.spark(92, 262, 14, 'd8faff')
    a.save(f'{OUT}/wpn_hoarfrost_fangs', 512, grip=(0, 100))


def rimeforge():
    a = Art(f'{BUF}/rimeforge')
    a.base()
    a.tint(['core'], '0e4a86', lambda x, z: .45 * sm(470, 380, z))
    cr = [wig(-46, 414, -82, 446, 6, 4, 1), wig(-44, 404, -80, 378, 6, 4, 2), wig(46, 414, 82, 448, 6, 4, 3), wig(44, 402, 82, 376, 6, 4, 4), wig(-20, 460, -34, 474, 4, 2, 5), wig(20, 460, 30, 474, 4, 2, 6)]
    a.inlay(cr, '52dcff', 3.2, ['core'], halo=8, cut='081c44')
    a.inlay([wig(92, 380, 128, 424, 7, 5, 7), wig(-92, 384, -130, 420, 7, 5, 8), wig(104, 402, 100, 452, 6, 4, 9), wig(-106, 402, -98, 452, 6, 4, 10)], 'c8f8ff', 1.8, ['faceR', 'faceL'], halo=5)
    # a frozen star burning inside the heart
    d = np.hypot(a.X, a.Z - 414)
    a._lay(a.mask('heart') * np.exp(-(d / 17) ** 2) * .95, 'ffffff', 'screen')
    a._lay(a.lines([[(30 * np.sin(t), 414 + 32 * np.cos(t)), (-30 * np.sin(t), 414 - 32 * np.cos(t))] for t in (0, 1.047, 2.094)], 2.6) * a.mask('heart') * .85, 'eaffff', 'screen')
    a.bloom(['heart'], '36d0ff', 13, .5)
    a.gleam(['faceL'], P((-140, 400), (-80, 446), (-80, 462), (-140, 416)), .45)
    a.gleam(['faceR'], P((80, 396), (140, 440), (140, 456), (80, 412)), .4)
    a.ink(outer=3.8)
    a.spark(-116, 456, 24)
    a.spark(-6, 502, 18)
    a.spark(120, 372, 16, 'd8faff')
    a.spark(0, 414, 34, 'ffffff', .8)
    a.save(f'{OUT}/wpn_rimeforge', 512, grip=(0, 112))


def starfall():
    a = Art(f'{BUF}/starfall')
    a.base()
    sky = ['5cf4ff', '1fa8ec', '2440b0', '5a2496', 'd81e5a', 'ff6a8c']
    a.aurora(['skyu', 'skyl'], sky, 20, 500, .8, .05, streak=.12)
    a.stars(['skyu', 'skyl'], 46, 3)
    a.tint(['rayu*'], 'ffd0dc', lambda x, z: .35 * sm(400, 510, z))
    a.tint(['rayl*'], 'd8fff4', lambda x, z: .35 * sm(120, 10, z))
    a.bloom(['rayu*', 'nocku'], 'ff2f5f', 11, .42)
    a.bloom(['rayl*', 'nockl'], '36e6ff', 11, .42)
    a.bloom(['core'], 'ffffff', 10, .75)
    a.ink()
    a.cord(P((55, 22), (55, 498)), 3.8, ['36e6ff', 'c8fbff', 'ffffff', 'ffc4d4', 'ff3a68'], 'ffffff', '180c30', 9, .8)
    # the falling star circles the grip: an orbit that dips behind the bow
    c, q = np.cos(-.42), np.sin(-.42)
    orb = lambda rx, rz, t0: (lambda t: (-29 + rx * np.cos(t0 + 5.5 * t) * c - rz * np.sin(t0 + 5.5 * t) * q, 260 + rx * np.cos(t0 + 5.5 * t) * q + rz * np.sin(t0 + 5.5 * t) * c))
    a.arc(orb(104, 38, 1.0), 5.2, ['8af4ff', 'ffffff', 'ffa8c0'], .95, 7, front=lambda t: np.sin(1.0 + 5.5 * t) < 0)
    a.spark(-29, 260, 56, 'ffffff', 1)
    a.spark(55, 262, 34, 'ffffff', 1)
    for x, z, r, c in [(-112, 470, 26, 'ff9ab4'), (-126, 112, 26, '8af4ff'), (92, 372, 22, 'ffb0c4'), (92, 160, 24, '9af6ff')]:
        a.spark(x, z, r, c, fine=True)
    a.save(f'{OUT}/wpn_starfall', 512, grip=(-29, 260))


def auroracleave():
    a = Art(f'{BUF}/auroracleave')
    a.base()
    a.aurora(['sky'], ['e8063c', 'ff2f62', 'ff78a8', 'c8c4ff', '3cd8ff', '16e0d0', '30f0a0', 'd8fff0'], 186, 486, .92, .10, .05, 6, .30)
    a.tint(['shell'], 'ff8aa4', lambda x, z: .45 * sm(290, 190, z))
    a.tint(['shell'], '8af4ff', lambda x, z: .42 * sm(330, 440, z))
    a.stars(['sky'], 30, 5, (.7, 1.8))
    a.gleam(['sky', 'shell'], P((-60, 300), (60, 392), (60, 418), (-60, 326)), .34)
    a.gleam(['sky', 'shell'], P((-60, 340), (60, 432), (60, 440), (-60, 348)), .30)
    a.inlay([P((0, 204), (0, 462))], 'ffffff', 1.6, ['sky'], halo=4, strength=.5)
    a.bloom(['sky'], '60e8ff', 12, .30)
    a.bloom(['fanL*', 'shL*'], 'ff2f5f', 11, .45)
    a.bloom(['fanR*', 'shR*'], '36e6ff', 11, .45)
    a.bloom(['core', 'pommel'], 'ffffff', 8, .6)
    a.ink()
    # the lights themselves, wound round the blade: in front on the way right, behind on the way back
    hel = lambda ph, r: (lambda t: (r * (1 - .42 * t) * np.sin(ph + 8.6 * t), 214 + 270 * t + 10 * np.cos(ph + 8.6 * t)))
    a.arc(hel(-1.2, 92), 6.5, ['ff5a86', 'ffc0e0', '7af8f0', '5cf8c0'], .85, 8, 200, front=lambda t: np.cos(-1.2 + 8.6 * t) > 0)
    a.spark(0, 164, 60, 'ffffff', 1)
    a.spark(-40, 392, 32)
    a.spark(38, 262, 20, 'd8fff8')
    a.spark(0, 26, 24, 'ffffff', .9)
    for x, z, r, c in [(-100, 372, 26, 'ff9ab4'), (104, 366, 26, '8af4ff'), (-58, 494, 20, 'ffc4d4'), (108, 280, 20, 'a8ffe4')]:
        a.spark(x, z, r, c, fine=True)
    a.save(f'{OUT}/wpn_auroracleave', 512, grip=(0, 82))


if __name__ == '__main__':
    for n in sys.argv[3:]:
        globals()[n]()
