"""Renders the Forge props: five rune stones (one cut per rarity), the anvil and the hammer.
python forge_props.py OUTDIR [name ...] [--samples 40]"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from forge_kit import *  # noqa


def P(pts, k=.64):
    """Polygon on a 100 grid ('x,y x,y ...') -> unit space loop."""
    return [u(float(a) * k, float(b) * k) for a, b in (p.split(',') for p in pts.split())]


def face(s, loop, a='#34465f', b='#141d2c', z=.2, k=.7, c=(32, 32)):
    """The dark, slightly sunk face the glyph is carved into."""
    f = scale(loop, k, c)
    s.shape([scale(loop, k + .09, c), f[::-1]], s.mat('#0c1420', '#5b7593', metal=.2, rough=.5), .05, .012, z=z, ink=0)
    s.shape([f], s.mat(a, b, metal=.05, rough=.7), .03, .008, z=z - .015, ink=0)


STONE = {
    'common': '30,8 64,5 88,20 94,54 82,85 50,95 17,87 5,56 10,24',
    'rare': '28,5 72,5 95,28 95,72 72,95 28,95 5,72 5,28',
    'epic': '50,3 91,26 91,74 50,97 9,74 9,26',
    'legendary': '50,2 62,14 84,14 84,36 98,50 84,64 84,86 62,86 50,98 38,86 16,86 16,64 2,50 16,36 16,14 38,14',
    'mythic': '50,0 63,20 87,13 80,37 100,50 80,63 87,87 63,80 50,100 37,80 13,87 20,63 0,50 20,37 13,13 37,20',
}
I = {}
def prop(f): I[f.__name__] = f; return f


@prop
def rune_common(s):
    o = P(STONE['common'])
    s.gem(o, .78, ['#28323f', '#3f4c5e', '#66758a', '#98a6b8', '#c8d3e0', '#6f7e92'], z=0, rise=.13, wall=.12, ink=.05, mat=s.facet_mat(rough=.75, glow=.05))
    face(s, o, '#46566c', '#232e3f', z=.24, k=.62)


@prop
def rune_rare(s):
    o = P(STONE['rare'])
    s.shape([o], s.mat('#8cc6ff', '#1a4d92', metal=.5, rough=.3), .24, .08, ink=.05)
    s.shape([scale(o, .86, (32, 32)), scale(o, .77, (32, 32))[::-1]], s.mat('#dff2ff', '#3b86d8', metal=.6, rough=.25), .06, .02, z=.21, ink=0)
    face(s, o, '#2a4166', '#0d1829', z=.245, k=.66)
    for a in (0, 90, 180, 270):
        s.gem([u(32, 3), u(35, 6.4), u(32, 9.800), u(29, 6.4)], .3, ['#0a4a78', '#1fa9e6', '#8ee6ff', '#eafcff', '#bff1ff'], z=.22, rise=.07, wall=.02, center=u(32, 6.4), ink=.018, xf=rot2(a), mat=s.facet_mat(glow=.5))


@prop
def rune_epic(s):
    o = P(STONE['epic'])
    s.shape([o], s.mat('#c79bff', '#4a1d92', metal=.45, rough=.28), .26, .09, ink=.05)
    s.shape([scale(o, .87, (32, 32)), scale(o, .78, (32, 32))[::-1]], s.mat('#f2e4ff', '#8a45e0', metal=.6, rough=.24), .07, .024, z=.23, ink=0)
    face(s, o, '#38285e', '#130d26', z=.265, k=.68)
    for a in range(0, 360, 60):
        s.gem([u(32, 1.500), u(35.6, 6.5), u(32, 11), u(28.4, 6.5)], .3, ['#3c1280', '#7c34e0', '#c08cff', '#f3e6ff', '#dcbcff'], z=.24, rise=.09, wall=.02, center=u(32, 6.4), ink=.02, xf=rot2(a), mat=s.facet_mat(glow=.45))


@prop
def rune_legendary(s):
    o = P(STONE['legendary'])
    s.shape([o], s.mat('#ffd694', '#a8500c', metal=.6, rough=.28), .26, .075, ink=.05)
    inner = [(32 + 21.500 * math.cos(math.radians(22.5 + 45 * i)), 32 + 21.500 * math.sin(math.radians(22.5 + 45 * i))) for i in range(8)]
    ring = [u(*p) for p in inner]
    s.shape([ring, scale(ring, .86, (32, 32))[::-1]], s.mat('#fff2cf', '#d9811d', metal=.65, rough=.22), .09, .03, z=.23, ink=.02)
    face(s, ring, '#4a301d', '#1a100a', z=.275, k=.8)
    for a in (0, 90, 180, 270):
        s.gem([u(32, 2.6), u(36, 8), u(32, 12), u(28, 8)], .3, ['#7a2408', '#e0561c', '#ff9a5c', '#ffe0b8', '#ffb988'], z=.24, rise=.1, wall=.02, center=u(32, 7.4), ink=.02, xf=rot2(a), mat=s.facet_mat(glow=.5))


@prop
def rune_mythic(s):
    o = P(STONE['mythic'])
    s.gem(o, .56, ['#5a0a26', '#b0163f', '#ff3f6c', '#ff9ab0', '#e6fbff', '#2a1530'], z=0, rise=.24, wall=.06, ink=.05, mat=s.facet_mat(glow=.42))
    ring = [u(32 + 19.500 * math.cos(math.radians(22.5 + 45 * i)), 32 + 19.500 * math.sin(math.radians(22.5 + 45 * i))) for i in range(8)]
    s.shape([ring, scale(ring, .84, (32, 32))[::-1]], s.mat('#d8fbff', '#17a6d8', metal=.5, rough=.2, glow=.25), .1, .035, z=.3, ink=.02)
    face(s, ring, '#1d3052', '#0a1122', z=.33, k=.78)


@prop
def anvil(s):
    steel = lambda **k: s.mat('#8ea6c2', '#22324a', metal=.55, rough=.42, **k)
    # stone block under it
    s.shape('M13 52H53L56 61H10z', s.mat('#4a5a70', '#1b2636', metal=0, rough=.85), .95, .06, z=-.5, ink=.045)
    # body: horn to the left, heel to the right
    s.shape('M-4 15C6 15.500 14 15 19 14H62V25C54 26 47 29 45 34C44 39 47 43 54 46V54H12V46C19 43 22 39 21 34C18 27 6 25 -4 15z', steel(), .7, .07, z=-.36, ink=.05)
    # bright working face on top
    s.shape('M17 10.500H63V15.500H17z', s.mat('#f0f7ff', '#93aecb', metal=.6, rough=.24), .78, .035, z=-.4, ink=.04)
    # ember band and carved cyan mark on the front
    s.shape('M20 47H46V50.500H20z', s.mat('#ffb07c', '#d9531a', metal=.3, rough=.35, glow=.35), .05, .015, z=.33, ink=.02)
    s.shape('M33 20.500L39 27L33 40L27 27z', s.mat('#0b1524'), .03, .01, z=.33, ink=0)
    s.gem([u(33, 22.5), u(37, 27.2), u(33, 37), u(29, 27.2)], .35, ['#0a4a78', '#1fa9e6', '#8ee6ff', '#eafcff', '#bff1ff'], z=.34, rise=.05, wall=.01, center=u(33, 28.5), ink=0, mat=s.facet_mat(glow=1.1))


@prop
def hammer(s):
    s.shape([[u(28.6, 26), u(35.4, 26), u(35.8, 70), u(28.2, 70)]], s.mat('#a5714c', '#4b2c1e', metal=0, rough=.6), .2, .08, ink=.045)
    for y in (46, 52, 58):
        s.shape([[u(27.8, y), u(36.2, y - 2), u(36.2, y + 1.500), u(27.8, y + 3.500)]], s.mat('#2b3f5c', '#1a273a', metal=.1, rough=.5), .24, .03, z=-.02, ink=.015)
    s.shape('M8 5L46 5L56 10V22L46 27H8L5 24V8z', s.mat('#dbe8f6', '#4b6484', metal=.55, rough=.32), .5, .08, z=-.15, ink=.05)
    s.shape('M24 4H40V28H24z', s.mat('#ffb58a', '#c9481a', metal=.35, rough=.34, glow=.1), .56, .05, z=-.18, ink=.03)
    s.gem([u(32, 9), u(37, 16), u(32, 23), u(27, 16)], .35, ['#0a4a78', '#1fa9e6', '#8ee6ff', '#eafcff', '#bff1ff'], z=.38, rise=.07, wall=.02, center=u(32, 16), ink=.02, mat=s.facet_mat(glow=.8))


CFG = {'anvil': dict(w=560, h=440, scale=2.72, tilt=(24, -13, 0)), 'hammer': dict(w=280, h=320, scale=2.75, tilt=(12, -16, 0))}


def main():
    out, a, samples, names = sys.argv[1], sys.argv[2:], 40, []
    while a:
        k = a.pop(0)
        if k == '--samples': samples = int(a.pop(0))
        else: names.append(k)
    os.makedirs(out, exist_ok=True)
    for n in names or list(I):
        t = time.time()
        s = Scene(samples=samples, **CFG.get(n, dict(w=260, scale=2.3)))
        I[n](s)
        s.render(os.path.join(out, n + '.png'))
        print('done', n, round(time.time() - t, 1), flush=True)


if __name__ == '__main__':
    main()
