"""Renders the Ironvale UI icon set. python ui_icons.py OUTDIR [name ...] [--size 320] [--samples 40]"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from forge_kit import *  # noqa

# palettes (dark -> light, last = table)
EMBER = ['#7a2408', '#b8431a', '#ee6f2f', '#ff9a5c', '#ffc79c', '#ff8a4c']
CYAN = ['#0a4a78', '#0f77b4', '#1fa9e6', '#6ddcff', '#d6f7ff', '#38c0f2']
STEEL = ['#1c2a3c', '#33475f', '#5b7593', '#93adc8', '#e3eefa', '#7f9ab8']
DEAD = ['#0e1724', '#152133', '#1c2b40', '#26384f', '#36506e', '#17243a']


def steel(s, **k): return s.mat('#e4eefa', '#7088a6', metal=.55, rough=.36, **k)
def dark(s, **k): return s.mat('#4a6283', '#1f2e44', metal=.45, rough=.42, **k)
def deep(s, **k): return s.mat('#22395a', '#101c2e', metal=.2, rough=.5, **k)
def ember(s, **k): return s.mat('#ffad78', '#e0591f', metal=.25, rough=.36, glow=.12, **k)
def copper(s, **k): return s.mat('#ffc39a', '#b34a1b', metal=.5, rough=.34, **k)
def cyan(s, **k): return s.mat('#8fe8ff', '#1192cf', metal=.15, rough=.3, glow=.14, **k)
def cloth(s, a='#ff9a5c', b='#c4481a', **k): return s.mat(a, b, metal=0, rough=.6, **k)
def paper(s, **k): return s.mat('#f4fbff', '#b9d2e8', metal=0, rough=.6, **k)
def leather(s, **k): return s.mat('#9a6a4c', '#4b2c1e', metal=0, rough=.55, **k)


I = {}
def icon(f): I[f.__name__.rstrip('_')] = f; return f


KEEP = 'M20 47V26l-3-2V15h7v4h4.5v-4h7v4H40v-4h7v9l-3 2v21z'

@icon
def token(s):
    s.shape([circle(32, 32, 29)], s.mat('#ffa15f', '#a63c10', metal=.35, rough=.34), .20, .06, ink=.055)
    s.shape([circle(32, 32, 28.5), circle(32, 32, 22.5)], s.mat('#ffbd8a', '#e8642a', metal=.35, rough=.3, glow=.08), .12, .05, z=.14, ink=0)
    s.shape([circle(32, 32, 22.5)], s.mat('#a83a10', '#6a1f06', metal=.25, rough=.5), .05, .01, z=.17, ink=0)
    s.shape(KEEP, s.mat('#fff1e0', '#ffb27c', metal=.2, rough=.32, glow=.1), .13, .05, z=.2, ink=.03, xf=rot2(0))
    s.shape('M28 47v-7c0-5.4 8-5.4 8 0v7z', s.mat('#6a220a'), .02, .005, z=.33, ink=0)


@icon
def xp(s):
    # a tall cut crystal with two side shards
    s.gem('M14 30l7-7 6 9v17l-8 5-7-9z', .42, CYAN, z=0, rise=.16, center=u(19, 38), xf=rot2(14, (20, 50)))
    s.gem('M50 27l-7-6-6 10v18l8 5 7-9z', .42, CYAN, z=0, rise=.16, center=u(45, 38), xf=rot2(-14, (44, 50)))
    s.gem('M32 3l11 14v28L32 61 21 45V17z', [u(32, 14), u(36.5, 21), u(36.5, 41), u(32, 50), u(27.5, 41), u(27.5, 21)], CYAN, z=.12, rise=.26, ink=.05)


STAR = dict(R=30, r=14.2)

def five(s, colors, ink=.05, glow=.3, tilt=0):
    o = star(32, 34, 30, 14.6)
    s.shape([o], s.mat(colors[3], colors[0], metal=.3, rough=.4), .2, .03, ink=ink)
    s.gem(scale(o, .9, (32, 34)), 0.0, colors, z=.16, rise=.34, wall=.03, center=u(32, 34), ink=0, mat=s.facet_mat(glow=glow))

@icon
def star_on(s): five(s, ['#c2410c', '#ea5a1a', '#ff8a45', '#ffb784', '#fff0e2', '#ff8a4c'], glow=.62)

@icon
def star_off(s):
    o = star(32, 34, 30, 14.6)
    s.shape([o, scale(o, .74, (32, 34))[::-1]], s.mat('#86a4c6', '#456284', metal=.3, rough=.45), .22, .05, ink=.05)
    s.shape([scale(o, .8, (32, 34))], s.mat('#16263c', '#1f3350', metal=0, rough=.8), .04, .01, ink=0)


LAUREL = ['M20 57c-6-1-10-4-12-9 6 0 10 3 12 9z', 'M12 47c-6-3-9-8-9-14 6 2 9 7 9 14z', 'M8 34c-4-5-5-11-3-17 5 4 6 10 3 17z', 'M10 20C8 14 10 8 14 4c3 6 2 12-4 16z']

@icon
def glory(s):
    m = s.mat('#e9f6ff', '#6fa6cf', metal=.45, rough=.3)
    for d in LAUREL:
        s.shape(d, m, .14, .05, ink=.045)
        s.shape(mirror(path(d)), m, .14, .05, ink=.045)
    o = star(32, 33, 22, 10.4)
    s.shape([o], s.mat('#ffb27c', '#a8401a'), .2, .03, z=.1, ink=.05)
    s.gem(scale(o, .88, (32, 33)), 0.0, ['#c2410c', '#ea5a1a', '#ff8a45', '#ffb784', '#fff0e2', '#ff8a4c'], z=.27, rise=.28, wall=.03, center=u(32, 33), ink=0, mat=s.facet_mat(glow=.58))


@icon
def key(s):
    m = steel(s)
    def g(d, **k): s.shape(d, m, **k)
    X = rot2(-42)
    s.shape([[*u_rect(29, 26, 35, 60)]], m, .16, .06, xf=X, ink=.05)
    s.shape('M35 46h9v5h-4v3h4v5h-9z', m, .14, .04, xf=X, ink=.05)
    s.shape([ngon(32, 16, 14, 8, 22.5), circle(32, 16, 7.2)[::-1]], ember(s), .22, .07, z=.0, xf=X, ink=.05)
    s.shape([[*u_rect(26, 28, 38, 33)]], ember(s), .24, .05, xf=X, ink=.045)
    s.gem(ngon(32, 16, 6.6, 6), .5, CYAN, z=.05, rise=.1, ink=0, center=u(32, 16), xf=X)


def u_rect(x0, y0, x1, y1, c=0):
    if not c:
        return [u(x0, y0), u(x1, y0), u(x1, y1), u(x0, y1)]
    return [u(x0 + c, y0), u(x1 - c, y0), u(x1, y0 + c), u(x1, y1 - c), u(x1 - c, y1), u(x0 + c, y1), u(x0, y1 - c), u(x0, y0 + c)]


@icon
def lock(s):
    s.shape('M16 32V20C16 9 23 3 32 3s16 6 16 17v12h-8V20c0-6-3-9-8-9s-8 3-8 9v12z', steel(s), .18, .07, ink=.05)
    s.shape([u_rect(8, 27, 56, 61, 6)], s.mat('#7d98b8', '#33475f', metal=.5, rough=.38), .3, .07, z=.02, ink=.05)
    s.shape([u_rect(13, 32, 51, 56, 4)], s.mat('#3f5675', '#22324a', metal=.4, rough=.45), .05, .02, z=.3, ink=0)
    s.shape('M32 36c-4 0-6 3-6 5.6 0 2 1.200 3.600 2.600 4.600L27 53h10l-1.600-6.800c1.400-1 2.600-2.600 2.600-4.600C38 39 36 36 32 36z', s.mat('#0a1220'), .02, .005, z=.35, ink=0)


SHIELD = 'M32 2C24 7 15 9.500 6 10v20c0 15 10 26 26 32 16-6 26-17 26-32V10C49 9.500 40 7 32 2z'

@icon
def level(s):
    o = path(SHIELD)[0]
    s.shape([o], steel(s), .24, .07, ink=.05)
    s.shape([scale(o, .82, (32, 31))], s.mat('#a9e6ff', '#2b8fc4', metal=.3, rough=.3), .05, .02, z=.21, ink=0)
    s.shape([scale(o, .74, (32, 31))], s.mat('#2a78b4', '#0b2745', metal=.1, rough=.45), .03, .01, z=.25, ink=0)
    s.gem('M32 1l5 5-5 6-5-6z', .45, EMBER, z=.24, rise=.08, center=u(32, 6.5), ink=.035)


# ------------------------------------------------------------------ rarity gems: the silhouette changes with the tier
def rgem(s, o, cols, table=.52, c=(32, 32), rise=.26, **k):
    lp = path(o)[0] if isinstance(o, str) else o
    s.gem(lp, table, cols, rise=rise, wall=.12, center=u(*c), ink=.06, mat=s.facet_mat(glow=.38), **k)

@icon
def gem_common(s): rgem(s, ngon(32, 32, 24, 6, 30), ['#3c4a5b', '#5e7084', '#8ea1b6', '#bccad9', '#f1f7fd', '#a4b2c2'], .55)
@icon
def gem_rare(s): rgem(s, 'M32 4l24 28-24 28L8 32z', ['#0b3a86', '#1a60c4', '#3b9dff', '#83c5ff', '#e2f3ff', '#4aa6ff'], .5)
@icon
def gem_epic(s): rgem(s, 'M20 6h24l15 19-27 34L5 25z', ['#45108a', '#7a2ad0', '#b35cff', '#d59bff', '#f7e8ff', '#bd6dff'], [u(24, 16), u(40, 16), u(47, 25), u(32, 44), u(17, 25)])
@icon
def gem_legendary(s): rgem(s, star(32, 32, 30, 20, 4), ['#8a3d00', '#cc6a05', '#ffa424', '#ffc868', '#fff0cc', '#ffb340'], .46)
@icon
def gem_mythic(s):
    A = ['#7d0630', '#c41347', '#ff2f5f', '#ff7a9a', '#ffe0e8', '#ff4a75']
    B = ['#065a7a', '#0f93bd', '#36e6ff', '#9af3ff', '#eaffff', '#58e9ff']
    s.gem('M13 20l8 9 1 22-9-9-7-10z', .4, B, center=u(14, 34), rise=.18, wall=.1, ink=.06, mat=s.facet_mat(glow=.45))
    s.gem('M51 20l-8 9-1 22 9-9 7-10z', .4, B, center=u(50, 34), rise=.18, wall=.1, ink=.06, mat=s.facet_mat(glow=.45))
    s.gem('M32 2l13 20-3 22-10 18-10-18-3-22z', .46, A, z=.14, center=u(32, 30), rise=.28, wall=.1, ink=.06, mat=s.facet_mat(glow=.42))


# ------------------------------------------------------------------ bottom bar (P = palette switch: active / idle)
class P:
    """Role colours for the bottom-bar props: full colour when active, moonlit steel when idle."""
    def __init__(self, s, on):
        m = s.mat
        if on:
            self.stone, self.dark, self.accent = steel(s), m('#1b3452', '#0c1828', metal=.1, rough=.6), cyan(s)
            self.hot, self.page, self.wood = ember(s), paper(s), m('#2f86bd', '#14527f', metal=.15, rough=.45)
            self.gem = CYAN
        else:
            self.stone, self.dark, self.accent = m('#8ba3bf', '#4b617d', metal=.35, rough=.45), m('#16263c', '#0c1626', metal=0, rough=.7), m('#5f86a8', '#365672', metal=.2, rough=.45)
            self.hot, self.page, self.wood = m('#7b90ab', '#4c617c', metal=.2, rough=.5), m('#a4b8cd', '#6b819c', metal=0, rough=.6), m('#4b6380', '#2c3f58', metal=.2, rough=.5)
            self.gem = ['#1d3148', '#2e4a68', '#47698b', '#6f94b5', '#a9c6de', '#5b80a2']


def nav_home(s, on):
    p = P(s, on)
    s.shape('M32 17V2l14 5-14 6z', p.hot, .08, .03, z=.1, ink=.05)
    s.shape('M6 61V27h16v34z M42 61V27h16v34z', p.stone, .26, .05, ink=.05)
    s.shape('M4 28V16h6v5h4v-5h5v5h5v-5h0v12z M40 28V16h0v5h5v-5h5v5h4v-5h6v12z', p.stone, .32, .04, z=.02, ink=.05)
    s.shape('M17 61V24h30v37z', p.stone, .30, .05, z=.05, ink=.05)
    s.shape('M14 27V13h8v6h6v-6h8v6h6v-6h8v14z', p.stone, .34, .05, z=.08, ink=.05)
    s.shape('M23 61V47c0-12 18-12 18 0v14z', p.dark, .03, .01, z=.36, ink=0)
    s.shape('M23 61V47c0-12 18-12 18 0v14h-3.500V47c0-7-11-7-11 0v14z', p.hot, .06, .02, z=.36, ink=.02)

def nav_campaign(s, on):
    p = P(s, on)
    s.shape('M3 17l17-6v42L3 59z', p.page, .1, .03, ink=.05)
    s.shape('M20 11l24 7v42l-24-7z', p.page, .1, .03, z=.05, ink=.05)
    s.shape('M44 18l17-6v42l-17 6z', p.page, .1, .03, ink=.05)
    s.shape('M3 40c6-7 11-6 17-3v16L3 59z', p.wood, .03, .01, z=.1, ink=0)
    s.shape('M20 38c8 5 16 8 24 3v19l-24-7z', p.wood, .03, .01, z=.15, ink=0)
    s.shape('M44 41c6-5 11-4 17-6v19l-17 6z', p.wood, .03, .01, z=.1, ink=0)
    s.shape('M34 52C22 38 19 31 19 23 19 14 25 8 34 8s15 6 15 15c0 8-3 15-15 29z', p.hot, .26, .09, z=.22, ink=.055, xf=rot2(0))
    s.shape([circle(34, 22.5, 6.4)], p.page, .08, .03, z=.46, ink=.03)

def nav_armory(s, on):
    p = P(s, on)
    for sg in (-1, 1):
        x = rot2(sg * 43, (32, 34), .0 if sg < 0 else .16)
        s.shape('M32 -6l5 7v35h-10V1z', p.stone, .12, .055, xf=x, ink=.05)
        s.shape('M20 35h24v6H20z', p.hot, .18, .05, xf=x, ink=.05)
        s.shape('M29 41h6v13h-6z', p.wood, .14, .05, xf=x, ink=.05)
        s.shape([circle(32, 57, 4.6)], p.hot, .18, .07, xf=x, ink=.05)
    s.shape('M32 14c-5 3-9.500 4.500-14.500 5v12c0 9 6 15.500 14.500 19.500C40.500 46.500 46.500 40 46.500 31V19c-5-.5-9.500-2-14.500-5z', p.stone, .16, .06, z=.34, ink=.055)
    s.shape('M32 20c-3 2-6 3-9.500 3.400v8c0 6 3.800 10.200 9.500 13.200 5.700-3 9.500-7.200 9.500-13.200v-8c-3.500-.4-6.500-1.400-9.500-3.400z', p.accent, .06, .02, z=.48, ink=0)

def nav_heroes(s, on):
    p = P(s, on)
    s.shape('M31 15C28 6 34 1 46 1c8 0 13 5 14 12 1 6-1 11-4 15-2-7-8-12-17-12z', p.accent, .2, .08, ink=.05)
    s.shape('M10 62V32C10 17 19 9 32 9s22 8 22 23v30H41l-4-8H27l-4 8z', p.stone, .3, .1, z=.05, ink=.055)
    s.shape('M15 29h34v10l-13 2v13h-8V41l-13-2z', p.dark, .03, .01, z=.35, ink=0)
    s.shape('M11 24h42v6H11z', p.hot, .1, .04, z=.32, ink=.03)
    s.shape('M29.500 10h5v44h-5z', p.stone, .12, .05, z=.32, ink=.025)

def nav_journal(s, on):
    p = P(s, on)
    s.shape('M2 12c11-3 21-3 30 2 9-5 19-5 30-2v45c-11-3-21-2-30 3-9-5-19-6-30-3z', p.wood, .12, .04, ink=.055)
    s.shape('M6 9c9-2 18-2 26 3v43c-8-5-17-5-26-3z', p.page, .12, .05, z=.1, ink=.035)
    s.shape('M58 9c-9-2-18-2-26 3v43c8-5 17-5 26-3z', p.page, .12, .05, z=.1, ink=.035)
    for y in (20, 28, 36):
        s.shape(f'M11 {y}c5-.8 10-.6 15 1.200v3c-5-1.800-10-2-15-1.200z', p.accent, .02, .005, z=.22, ink=0)
    s.shape('M40 5h11v31l-5.500-5L40 36z', p.hot, .08, .03, z=.24, ink=.045)
    s.shape('M37 42c5-1.600 10-1.800 15-1v3c-5-.8-10-.6-15 1z', p.accent, .02, .005, z=.22, ink=0)

for n, f in list(globals().items()):
    if n.startswith('nav_') and callable(f):
        I[n] = lambda s, f=f: f(s, True)
        I[n + '_off'] = lambda s, f=f: f(s, False)


# ------------------------------------------------------------------ mode and menu props
@icon
def belfry(s):
    s.shape('M27 3h10v9H27z', dark(s), .2, .05, ink=.05)
    s.shape([circle(32, 8, 7.5), circle(32, 8, 3.4)[::-1]], dark(s), .2, .06, z=.02, ink=.05)
    s.shape([circle(32, 54, 7.5)], steel(s), .2, .09, z=.0, ink=.05)
    s.shape('M32 9c13 0 17 9 18 20 .8 10 3 15 9 20v5H5v-5c6-5 8.200-10 9-20C15 18 19 9 32 9z', ember(s), .34, .13, z=.05, ink=.055)
    s.shape('M6 48.500h52v5H6z', s.mat('#ffd2b0', '#d2642c', metal=.4), .4, .05, z=.05, ink=.03)
    s.shape('M16.500 27h31v5h-31z', s.mat('#ffd2b0', '#d2642c', metal=.4), .4, .05, z=.05, ink=.03)

@icon
def grounds(s):
    # an arena shield with crossed blades
    for sg in (-1, 1):
        x = rot2(sg * 45, (32, 32), 0 if sg < 0 else .1)
        s.shape('M32 -7l5 7v44h-10V0z', steel(s), .12, .055, xf=x, ink=.05)
        s.shape('M21 46h22v5H21z', ember(s), .16, .05, xf=x, ink=.05)
        s.shape([u_rect(29, 51, 35, 64)], leather(s), .14, .05, xf=x, ink=.05)
    s.shape([ngon(32, 32, 20, 8, 22.5)], s.mat('#b9cde2', '#51688a', metal=.5, rough=.35), .2, .07, z=.26, ink=.055)
    s.gem(ngon(32, 32, 13, 8, 22.5), .55, CYAN, z=.44, rise=.12, wall=.03, center=u(32, 32), ink=.03)

@icon
def challenge(s):
    bone = s.mat('#f6fbff', '#93a9c2', metal=0, rough=.5)
    for m in (0, 1):
        d = 'M17 25C8 24 3 16 4 4c5 7 11 9 20 10z'
        s.shape(mirror(path(d)) if m else d, ember(s), .18, .08, ink=.05)
    s.shape('M22 46h20v14l-4 2h-3v-5h-6v5h-3l-4-2z', bone, .2, .06, z=.02, ink=.05)
    s.shape('M32 9c14 0 22 9 22 21 0 9-4 14-9 17l-3 6H22l-3-6c-5-3-9-8-9-17C10 18 18 9 32 9z', bone, .3, .13, z=.06, ink=.055)
    s.shape('M16 29l13 4-1 8-8 2-5-5z M48 29l-13 4 1 8 8 2 5-5z', s.mat('#0b1422'), .03, .01, z=.36, ink=0)
    s.shape('M20 33l6 2-1 4-3 .5z M44 33l-6 2 1 4 3 .5z', s.mat('#ff9a5c', '#ff6a24', glow=1.6), .02, .005, z=.39, ink=0)
    s.shape('M32 42l3 6h-6z', s.mat('#0b1422'), .02, .005, z=.36, ink=0)

@icon
def today(s):
    s.shape([u_rect(5, 10, 59, 60, 6)], s.mat('#8aa7c6', '#3d5473', metal=.45, rough=.4), .2, .06, ink=.055)
    s.shape([u_rect(10, 25, 54, 55, 4)], paper(s), .06, .02, z=.18, ink=.02)
    s.shape([u_rect(5, 10, 59, 23, 6)], ember(s), .1, .04, z=.18, ink=.03)
    for x in (18, 46):
        s.shape([u_rect(x - 3.5, 3, x + 3.5, 17, 2)], steel(s), .16, .05, z=.22, ink=.045)
    s.shape('M20 40l5-5 6 6 12-12 5 5-17 17z', s.mat('#38c0f2', '#0f7fb8', metal=.1, rough=.35), .1, .04, z=.24, ink=.035)

@icon
def contract(s):
    s.shape('M14 10h36v44H14z', paper(s), .08, .03, z=.04, ink=.05)
    for y in (4, 48):
        s.shape(f'M7 {y}h50v12H7z', s.mat('#ffffff', '#8fb0cd', metal=0, rough=.5), .22, .10, ink=.05)
        s.shape(f'M3 {y + 2}h6v8H3z M55 {y + 2}h6v8h-6z', ember(s), .2, .06, z=.01, ink=.045)
    for y, w in ((21, 24), (28, 24), (35, 14)):
        s.shape([u_rect(20, y, 20 + w, y + 3.2)], s.mat('#5b7fa3'), .02, .005, z=.12, ink=0)
    s.shape([ngon(41, 40, 9.5, 12)], s.mat('#ff8f52', '#c8430f', metal=0, rough=.4, glow=.1), .14, .06, z=.24, ink=.045)
    s.shape([star(41, 40, 5.4, 2.4, 4)], s.mat('#ffe3cf', '#ffb68a'), .04, .015, z=.38, ink=0)

@icon
def feats(s):
    s.shape('M16 2h13l6 20-10 8z', s.mat('#38b9ef', '#0f6fa8', metal=0, rough=.55), .1, .03, ink=.05)
    s.shape('M48 2H35l-6 20 10 8z', s.mat('#6ddcff', '#1b93cf', metal=0, rough=.55), .1, .03, z=.03, ink=.05)
    s.shape([ngon(32, 41, 21, 12)], copper(s), .2, .07, z=.12, ink=.055)
    s.shape([circle(32, 41, 15)], s.mat('#a53f16', '#7a290b', metal=.3, rough=.5), .03, .01, z=.31, ink=0)
    o = star(32, 42, 13.5, 6.2)
    s.gem(o, 0.0, ['#c4541f', '#ff9a5c', '#ffc79c', '#ffe6d2', '#ffffff', '#ffffff'], z=.32, rise=.16, wall=.04, center=u(32, 42), ink=.025, mat=s.facet_mat(glow=.4))

def cog(n, R, r, w=.52):
    pts = []
    for k in range(n):
        a = 2 * math.pi * k / n
        h_ = math.pi / n
        for f, q in ((-w * 1.05, r), (-w * .72, R), (w * .72, R), (w * 1.05, r)):
            pts.append(u(32 + q * math.sin(a + f * h_), 32 - q * math.cos(a + f * h_)))
    return pts

@icon
def settings(s):
    s.shape([cog(8, 30, 22.5), circle(32, 32, 10)[::-1]], steel(s), .24, .07, ink=.055)
    s.shape([circle(32, 32, 18), circle(32, 32, 10)[::-1]], s.mat('#7f9ab8', '#3f5675', metal=.5, rough=.4), .08, .03, z=.2, ink=.02)

@icon
def gift(s):
    s.shape([u_rect(8, 28, 56, 61, 3)], s.mat('#2fb6ee', '#0e6ba3', metal=.05, rough=.45), .26, .06, ink=.055)
    s.shape([u_rect(4, 19, 60, 32, 3)], s.mat('#74ddff', '#1c97d2', metal=.05, rough=.4), .34, .06, z=.0, ink=.055)
    s.shape([u_rect(27, 19, 37, 61)], ember(s), .1, .03, z=.28, ink=.035)
    for m in (0, 1):
        d = 'M31 20C20 21 11 17 12 9c1-7 12-7 19 11zm-3-4C24 9 18 7 17.500 11c-.4 3 4 5 10.500 5z'
        s.shape(mirror(path(d)) if m else d, ember(s), .18, .06, z=.2, ink=.05)
    s.shape([ngon(32, 19, 6, 8)], s.mat('#ffd2b0', '#e8662a'), .2, .07, z=.28, ink=.045)

@icon
def attack(s):
    x = rot2(-45)
    s.shape('M32 -8l7 9v41H25V1z', steel(s), .16, .075, xf=x, ink=.055)
    s.shape('M31 0h2v40h-2z', s.mat('#9fc4e4', '#4f7196'), .02, .005, z=.16, xf=x, ink=0)
    s.shape('M16 41h32l3 4-4 4H17l-4-4z', ember(s), .24, .07, xf=x, ink=.055)
    s.shape([u_rect(28.5, 49, 35.5, 64)], leather(s), .18, .06, xf=x, ink=.05)
    s.shape([ngon(32, 67, 5.5, 8)], ember(s), .24, .08, xf=x, ink=.05)

@icon
def guard(s):
    o = path(SHIELD)[0]
    s.shape([o], steel(s), .24, .07, ink=.055)
    s.shape([scale(o, .78, (32, 31))], s.mat('#5fd2ff', '#0f7fc0', metal=.1, rough=.32), .08, .03, z=.2, ink=.025)
    s.shape('M29 12h6v11h12v6H35v24l-3 2-3-2V29H17v-6h12z', s.mat('#f4fbff', '#a9cbe6', metal=.3, rough=.35), .08, .03, z=.27, ink=0)


def main():
    out = sys.argv[1]
    a = sys.argv[2:]
    size, samples = 320, 40
    names = []
    while a:
        k = a.pop(0)
        if k == '--size': size = int(a.pop(0))
        elif k == '--samples': samples = int(a.pop(0))
        else: names.append(k)
    import ui_emblems  # registers the crests into I
    ui_emblems.register(I)
    todo = [n for n in I if not names or any(n == q or (q.endswith('*') and n.startswith(q[:-1])) for q in names)]
    os.makedirs(out, exist_ok=True)
    for n in todo:
        t = time.time()
        f = I[n]
        s = Scene(w=getattr(f, 'size', size), samples=samples, scale=2.36 if not n.startswith(('league', 'mastery')) else 2.5)
        f(s)
        s.render(os.path.join(out, n + '.png'))
        print('done', n, round(time.time() - t, 1), flush=True)


if __name__ == '__main__':
    sys.modules.setdefault('ui_icons', sys.modules['__main__'])
    main()
