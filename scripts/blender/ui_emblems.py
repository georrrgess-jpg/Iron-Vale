"""League crests (league_iron .. league_frost) and mastery medallions (mastery_iron .. mastery_aurora) for ui_icons.py.

Drawn on the same 64 px grid, but the camera shows -8..72 so wings, blades and crowns can reach past the crest. The league
silhouette grows with the tier: plain shield, laurel, crossed blades, wings, wings and crown, full crystal corona. Medallions
keep a dark recessed centre: the rank number and the progress ring are drawn over them by src/ui/mastery.ts."""
from forge_kit import *  # noqa

# dark, low, mid, light, spark, table
IRON = ['#1f2833', '#3d4a5a', '#6d7d90', '#9eaec0', '#dfe8f1', '#8796a8']
BRONZE = ['#4a1f0b', '#8a451d', '#cf8048', '#f0b27c', '#ffe4c6', '#d98c54']
STEEL = ['#27405a', '#4f7799', '#93bcdc', '#c8e4f8', '#ffffff', '#a9cfec']
SAPPHIRE = ['#0b2576', '#1a4cc4', '#3b8bff', '#86bfff', '#e4f2ff', '#4f9bff']
EMBER = ['#6b1a04', '#b83d10', '#ff7432', '#ffa56e', '#ffe0c6', '#ff8a4c']
FROST = ['#0a567c', '#1696cc', '#4fdcff', '#a4f2ff', '#ffffff', '#6ce6ff']
CRIMSON = ['#6d0528', '#bd1244', '#ff2f5f', '#ff7d9b', '#ffe2ea', '#ff4a75']

CREST = 'M20 5H44L57 17V41L32 60 7 41V17Z'
PLATE = 'M23 13H41L49 21V38L32 51 15 38V21Z'
LAUREL = ['M13 58C6 57 1 53 -1 47c7 0 12 4 14 11z', 'M6 48C0 45-4 40-4 33c7 2 11 8 10 15z', 'M2 36C-3 31-5 25-3 18c6 4 8 11 5 18z',
          'M2 23C-1 17 0 11 5 6c3 6 3 12-3 17z']
# feather tips are cut 3 units wide: a needle point would fold the bevel and the ink hull over itself
WING = ['M15 28C4 26-5 17-7 4L-4.500 2C2 11 9 14 18 16z', 'M14 38C4 37-5 30-7 20L-4.500 18C2 25 8 27 16 27z', 'M16 47C7 47-1 42-4 34L-1.500 32C4 37 10 38 17 37z']


def both(s, d, mat, *a, **k):
    s.shape(d, mat, *a, **k)
    s.shape(mirror(path(d)), mat, *a, **k)


def metal(s, p, m=.5, r=.34, g=0.0):
    return s.mat(p[3], p[1], metal=m, rough=r, glow=g, mid=p[2])


def crest(s, p, field=('#24405f', '#0c1626'), glow=0.0):
    """Bevelled frame, bright inner lip and a recessed field."""
    s.shape([path(CREST)[0]], metal(s, p, g=glow), .26, .085, ink=.06)
    s.shape([path(PLATE)[0]], s.mat(p[4], p[2], metal=.45, rough=.3), .05, .02, z=.235, ink=0)
    s.shape([scale(path(PLATE)[0], .89, (32, 31))], s.mat(*field, metal=.1, rough=.5), .02, .006, z=.28, ink=0)


def rivets(s, p, pts, r=2.4):
    for x, y in pts:
        s.shape([circle(x, y, r, 16)], s.mat(p[4], p[2], metal=.5, rough=.3), .07, .03, z=.24, ink=.02)


def wings(s, p, n=3, glow=0.0, z=-.06):
    m = metal(s, p, .35, .34, glow)
    for i in range(n - 1, -1, -1):
        both(s, WING[i], m, .12, .035, z=z + .04 * (n - i), ink=.036)


def blades(s, p, hilt, ang=43):
    for sg in (-1, 1):
        x = rot2(sg * ang, (32, 32), -.05 if sg < 0 else .03)
        s.shape('M32 -14l5.500 13v40h-11V-1z', metal(s, p, .55, .3), .12, .055, xf=x, ink=.055)
        s.shape('M20 55h24v5.500H20z', metal(s, hilt, .3), .18, .05, xf=x, ink=.055)
        s.shape([circle(32, 71, 4.5)], metal(s, hilt, .3), .18, .07, xf=x, ink=.055)


def crown(s, p, glow=0.0):
    s.shape('M17 10L13 -2l9 4.500 3.500-5.500L32 2l6.500-5L42 2.500l9-4.500-4 12z', metal(s, p, .45, .3, glow), .2, .06, z=.0, ink=.055)


# ------------------------------------------------------------------ league
def league_iron(s):
    crest(s, IRON, ('#33424f', '#151d27'))
    m = s.mat(IRON[4], IRON[2], metal=.55, rough=.36)
    s.shape('M20 25h24v5l-6 1.500V36l4 4v2H22v-2l4-4v-4.500L20 30z', m, .12, .045, z=.29, ink=.04)
    rivets(s, IRON, [(13.5, 17.5), (50.5, 17.5), (13.5, 40), (50.5, 40)])


def league_bronze(s):
    both_m = metal(s, BRONZE, .45)
    for d in LAUREL:
        both(s, d, both_m, .13, .05, z=-.02, ink=.05)
    crest(s, BRONZE, ('#5a3423', '#1d1210'))
    s.shape([ngon(32, 31, 12, 8, 22.5)], metal(s, BRONZE, .5), .1, .04, z=.29, ink=.04)
    s.gem(ngon(32, 31, 7.6, 8, 22.5), .5, EMBER, z=.38, rise=.09, wall=.02, center=u(32, 31), ink=.02)


def league_steel(s):
    blades(s, STEEL, BRONZE)
    crest(s, STEEL)
    s.shape('M32 17l4 4.500V38l4.500 0v4H34v5h-4v-5h-6.500v-4H28V21.500z', s.mat('#ffffff', STEEL[2], metal=.45, rough=.3), .12, .05, z=.29, ink=.04, xf=rot2(180, (32, 31.5)))


def league_sapphire(s):
    wings(s, STEEL, 3)
    crest(s, STEEL, ('#123a86', '#0a1a40'))
    s.gem('M25 18h14l7 9-14 20-14-20z', [u(27.5, 22.5), u(36.5, 22.5), u(40, 27), u(32, 37), u(24, 27)], SAPPHIRE, z=.28, rise=.2, wall=.05,
          center=u(32, 28), ink=.045, mat=s.facet_mat(glow=.5))
    s.gem('M32 -4l6 7-6 8-6-8z', .45, SAPPHIRE, z=.2, rise=.12, center=u(32, 3.5), ink=.045, mat=s.facet_mat(glow=.5))


def league_ember(s):
    wings(s, EMBER, 3, .12)
    crown(s, BRONZE, .05)
    crest(s, BRONZE, ('#7a2a10', '#1f0d0a'))
    s.shape('M19.500 36C19.500 29 23 27 22.800 20L25.300 19.500C28 22 29 24 29.500 27 31 23 31 17 30.300 13.300L33.300 13C36.500 18 37.500 21 38 26 39 25 39.300 23.500 39.500 21.500L42 21.500C44 27 44.700 30 44.700 35 44.700 43 39 48 32 48S19.500 43 19.500 36z', s.mat('#ff9a50', '#f2420c', metal=0, rough=.4, glow=.7), .13, .055, z=.29, ink=.045)
    s.shape('M31 31L33 31C34.500 34 37.500 36.500 37.500 40 37.500 43.200 35.200 45.500 32 45.500S26.500 43.200 26.500 40C26.500 36.500 29.500 34 31 31z', s.mat('#fff0d6', '#ffb060', metal=0, rough=.4, glow=.8), .05, .02, z=.41, ink=0)


def league_frost(s):
    # a crown of ice and crimson shards
    for a, L, w in ((-34, 38, 9), (34, 38, 9), (0, 30, 10)):
        s.gem([u(32 - w / 2, 30), u(32 + w / 2, 30), u(32 + w / 2, 30 - L + 9), u(32, 30 - L), u(32 - w / 2, 30 - L + 9)],
              .35, CRIMSON if a else FROST, z=.02, rise=.1, wall=.05, center=u(32, 30 - L * .7), ink=.05, xf=rot2(a, (32, 34)), mat=s.facet_mat(glow=.4))
    wings(s, FROST, 3, .16, z=.02)
    crest(s, STEEL, ('#0f5c86', '#0a2440'), .05)
    s.gem('M32 12l12 14-3 14-9 9-9-9-3-14z', .46, FROST, z=.28, rise=.24, wall=.05, center=u(32, 29), ink=.05, mat=s.facet_mat(glow=.55))
    s.gem('M32 -4l6.500 8-6.500 9-6.500-9z', .45, CRIMSON, z=.24, rise=.14, center=u(32, 4), ink=.05, mat=s.facet_mat(glow=.5))


# ------------------------------------------------------------------ mastery: hexagon medallions (centre 32,32; ring radius 32)
def medal(s, p, field=('#22395a', '#0a1220'), glow=0.0, inner=None):
    s.shape([ngon(32, 32, 28, 6)], metal(s, p, .5, .32, glow), .26, .085, z=.02, ink=.06)
    s.shape([ngon(32, 32, 21.6, 6)], s.mat((inner or p)[4], (inner or p)[2], metal=.45, rough=.3), .05, .02, z=.25, ink=0)
    s.shape([ngon(32, 32, 19.2, 6)], s.mat(*field, metal=.1, rough=.55), .02, .006, z=.295, ink=0)


SIDE = 'M8 25L-6 32 8 39z'
SPIKE = 'M25 10L32 -6l7 16z'


def spikes(s, p, down=True, glow=0.0):
    m = metal(s, p, .5, .32, glow)
    s.shape(SPIKE, m, .16, .06, ink=.05)
    if down:
        s.shape(SPIKE, m, .16, .06, ink=.05, xf=rot2(180))


def sides(s, p, glow=0.0):
    both(s, SIDE, metal(s, p, .5, .32, glow), .16, .06, ink=.05)


def mastery_iron(s):
    medal(s, IRON)
    rivets(s, IRON, [(32 + 24.6 * math.cos(math.radians(a)), 32 + 24.6 * math.sin(math.radians(a))) for a in range(-90, 270, 60)], 2.1)


def mastery_bronze(s):
    sides(s, BRONZE)
    medal(s, BRONZE, ('#4a2c22', '#160e10'))


def mastery_steel(s):
    sides(s, STEEL)
    spikes(s, STEEL)
    medal(s, STEEL, ('#24557f', '#0a1a2c'))


MWING = ['M14 25C4 23-4 15-6 3L-3.500 1C2 9 9 12 19 14z', 'M11 35C3 34-5 28-7 19L-4.500 17C1 22 7 24 13 24z', 'M13 46C5 46-2 42-5 34L-2.500 32C2 36 7 36 13 34z']


def mwings(s, p, glow=0.0):
    m = metal(s, p, .35, .34, glow)
    for i in (2, 1, 0):
        both(s, MWING[i], m, .12, .035, z=.04 * (3 - i) - .06, ink=.036)


def mastery_ember(s):
    mwings(s, EMBER, .12)
    spikes(s, BRONZE)
    for sg in (-1, 1):
        s.shape(SPIKE, metal(s, EMBER, .4, .32, .1), .13, .05, z=-.03, ink=.05, xf=rot2(sg * 24) @ Matrix.Scale(.92, 4))
    medal(s, EMBER, ('#5c2413', '#160b0c'), .06, BRONZE)


def mastery_aurora(s):
    for k in range(12):
        a, big = k * 30, k % 2 == 0
        L, w = (39, 8) if big else (34, 6)
        s.gem([u(32 - w / 2, 22), u(32 + w / 2, 22), u(32 + w / 2, 32 - L + 8), u(32, 32 - L), u(32 - w / 2, 32 - L + 8)],
              .35, CRIMSON if big else FROST, z=-.08, rise=.1, wall=.05, center=u(32, 32 - L * .75), ink=.05, xf=rot2(a), mat=s.facet_mat(glow=.42))
    medal(s, STEEL, ('#5a1236', '#0a1a2c'), .05, FROST)


def register(I):
    for n, f in list(globals().items()):
        if n.startswith(('league_', 'mastery_')) and callable(f):
            I[n] = f
