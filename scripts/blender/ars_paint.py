"""Paint pass for the arsenal: turns the buffers of ars_geo.render() into an inked, hand-painted sprite.

Every part gets a colour ramp (shadow to light) driven by its normal and the clay light, a metal or ice sheen, light on the
edges that face the key light, ink between parts and a heavier ink outline; glows and carved light are drawn on top.
Coordinates in all drawing calls are sprite px with z up, the same as in ars_geo.
"""
import json
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd


def hx(s):
    s = s.lstrip('#')
    return np.array([int(s[i:i + 2], 16) for i in (0, 2, 4)], float) / 255


INK = hx('1a1020')
# ramp = colours at tone 0, .25, .5, .75, 1
MATS = {
    'gold':    dict(ramp=['5a2408', 'a8540e', 'e8941c', 'ffc64a', 'fff0b0'], sheen=.55, edge='fff3c4'),
    'dkgold':  dict(ramp=['3e1a0c', '7c3c10', 'b86a1c', 'e6a03c', 'ffe09a'], sheen=.5, edge='ffe7b0'),
    'steel':   dict(ramp=['2b2f45', '58607e', '98a3bd', 'd3dcea', 'ffffff'], sheen=.5, edge='ffffff'),
    'dksteel': dict(ramp=['171a2a', '2f364d', '535e7a', '8794b0', 'd6e2f2'], sheen=.5, edge='cfe2f6'),
    'iron':    dict(ramp=['15141f', '2b2a3a', '474759', '6c6f85', 'a9b2c8'], sheen=.25, edge='b9c6dc'),
    'frost':   dict(ramp=['0d3a72', '1f78bd', '55bdf0', 'b2ecff', 'ffffff'], sheen=.6, edge='ffffff', ink='0b1f42'),
    'ice':     dict(ramp=['1258a4', '2f9ce0', '7fdcff', 'd0f7ff', 'ffffff'], sheen=.75, edge='ffffff', ink='0a2850', glass=1),
    'deepice': dict(ramp=['0a2a6a', '1560b0', '3aa8ea', '94e2ff', 'f4feff'], sheen=.7, edge='e8fdff', ink='081c44', glass=1),
    'snow':    dict(ramp=['6f9cc8', 'a6cdea', 'dcf1fc', 'f6fcff', 'ffffff'], sheen=.1, edge='ffffff', ink='22406a'),
    'blueleather': dict(ramp=['0c1a38', '17346a', '26529a', '3f78c4', '7cb0ea'], sheen=.12, edge='8fc0f2'),
    'tealleather': dict(ramp=['06201f', '0f4240', '1d6a64', '35988c', '7ed6c4'], sheen=.12, edge='8fe0d0'),
    'brown':   dict(ramp=['2a100c', '56261a', '8a432c', 'b96a44', 'e2a070'], sheen=.12, edge='eab080'),
    'black':   dict(ramp=['0e0c14', '1e1b28', '35313f', '55505f', '8f8a9a'], sheen=.15, edge='a8a4b4'),
    'whiteleather': dict(ramp=['4b5a78', '8292b0', 'b8c6dc', 'e2ebf6', 'ffffff'], sheen=.12, edge='ffffff'),
    'crimleather': dict(ramp=['280612', '5c0f26', '96203c', 'cc4058', 'ff8a94'], sheen=.14, edge='ff9ca4'),
    'marsh':   dict(ramp=['0c2420', '1c4a3c', '357a5a', '66b487', 'd2f8d8'], sheen=.45, edge='d8ffe0', ink='0a1c1c'),
    'bog':     dict(ramp=['101a18', '22362e', '3b5748', '648570', 'b0d0b4'], sheen=.25, edge='bfe0c4', ink='0a1414'),
    'thorn':   dict(ramp=['1e130c', '3c2a18', '644a2a', '977448', 'd2b480'], sheen=.12, edge='dcc090'),
    'wisp':    dict(ramp=['0a7a4a', '1ec46a', '6cf598', 'c8ffd2', 'ffffff'], sheen=.4, edge='ffffff', ink='08402c', glow='3cf08a'),
    'fire':    dict(ramp=['a01808', 'e04410', 'ff8a1e', 'ffc850', 'fff6c0'], sheen=.2, edge='fff2b4', ink='4a0c08'),
    'fire2':   dict(ramp=['6e0c10', 'b82414', 'f05818', 'ff9430', 'ffe08a'], sheen=.2, edge='ffd98a', ink='3a0810'),
    'fire3':   dict(ramp=['40061a', '80101c', 'c22c1a', 'f0602a', 'ffb060'], sheen=.2, edge='ffb870', ink='2a0616'),
    'ember':   dict(ramp=['c03008', 'ff6a14', 'ffa838', 'ffe07a', 'ffffff'], sheen=.4, edge='ffffff', ink='5a1408', glow='ff7a2a'),
    'gale':    dict(ramp=['1a4a58', '3c8494', '7cc4cc', 'c4f0ee', 'ffffff'], sheen=.55, edge='ffffff', ink='0c2430'),
    'galegem': dict(ramp=['067080', '14b4b8', '58f0e0', 'c4fff4', 'ffffff'], sheen=.6, edge='ffffff', ink='063a44', glow='58f0e0'),
    'navy':    dict(ramp=['0a0e24', '16204a', '26387a', '4562b4', '90b4f4'], sheen=.35, edge='a4c8ff'),
    'night':   dict(ramp=['0a0a2a', '1a1a54', '342e86', '5a56c0', 'b0b8ff'], sheen=.5, edge='ccd4ff', ink='0a0820'),
    'crimson': dict(ramp=['4a0420', '9c0f38', 'e82a58', 'ff7a92', 'ffe4e8'], sheen=.65, edge='fff0f2', ink='2e0418', glass=1),
    'cyan':    dict(ramp=['063c60', '0a86b4', '30d2f4', '9af4ff', 'ffffff'], sheen=.65, edge='ffffff', ink='06203c', glass=1),
    'platinum': dict(ramp=['3c4468', '7c88ac', 'bccae2', 'eef4fc', 'ffffff'], sheen=.6, edge='ffffff', ink='161430'),
    'star':    dict(ramp=['ff9cb0', 'ffe0d8', 'ffffff', 'ffffff', 'ffffff'], sheen=.2, edge='ffffff', ink='4a1440', glow='ffffff'),
    'prism':   dict(ramp=['30204e', '5c4a8c', '9cb4e0', 'e0f4ff', 'ffffff'], sheen=.7, edge='ffffff', ink='180c30', glass=1),
    'ribbon':  dict(ramp=['06343c', '0c6e74', '1fb4ae', '78ecdc', 'e6fffa'], sheen=.12, edge='d8fff6', ink='062028'),
    'stone':   dict(ramp=['23293a', '434d63', '6b7890', '9aa8bd', 'd5deea'], sheen=.1, edge='e6eef8'),
}


def sm(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def ramp(cols, t):
    C = np.array([hx(c) for c in cols])
    x = np.linspace(0, 1, len(C))
    return np.stack([np.interp(t, x, C[:, i]) for i in range(3)], -1)


def noise(shape, scale, seed=1):
    r = np.random.RandomState(seed)
    g = r.rand(max(2, int(shape[0] / scale) + 2), max(2, int(shape[1] / scale) + 2))
    z = nd.zoom(g, (shape[0] / (g.shape[0] - 1) + .01, shape[1] / (g.shape[1] - 1) + .01), order=3)
    return z[:shape[0], :shape[1]] * 2 - 1


class Art:
    def __init__(self, src, mats=None):
        m = json.load(open(src + '.json'))
        d = np.load(src + '.npz')
        self.w, self.h, self.k = m['w'], m['h'], m['k']
        self.parts = m['parts']
        self.idx = d['idx'].astype(np.int32)
        self.nx, self.nz = d['nx'].astype(float), d['nz'].astype(float)
        self.ny = np.sqrt(np.clip(1 - self.nx ** 2 - self.nz ** 2, 0, 1))
        self.clay = d['clay'].astype(float)
        self.H, self.W = self.idx.shape
        self.mats = dict(MATS)
        self.mats.update(mats or {})
        yy, xx = np.mgrid[0:self.H, 0:self.W]
        self.X = xx / self.k - self.w / 2
        self.Z = self.h - yy / self.k
        self.a = (self.idx > 0).astype(float)
        self.rgb = np.zeros((self.H, self.W, 3))
        self.glow = np.zeros((self.H, self.W, 3))   # light added on top at the end (also outside the silhouette)

    # ---- selection
    def mask(self, *names):
        ids = [i + 1 for i, (n, m) in enumerate(self.parts) if any(n == q or (q.endswith('*') and n.startswith(q[:-1])) for q in names)]
        return np.isin(self.idx, ids).astype(float)

    # ---- base paint
    def base(self, edge=1.0, brush=.05):
        L = np.array([-.52, .60, .61])
        L /= np.linalg.norm(L)
        lam = np.clip(self.nx * L[0] + self.ny * L[1] + self.nz * L[2], 0, 1)
        c = self.clay
        hi = np.percentile(c[self.idx > 0], 98)
        cl = np.clip(c / hi, 0, 1.1)
        cl = nd.gaussian_filter(cl, .8)
        tone = .12 + .58 * lam ** 1.15 + .42 * (cl - .42)
        br = noise((self.H, self.W), 9 * self.k, 3) * .6 + noise((self.H, self.W), 3.2 * self.k, 5) * .4
        # brush: stretched along the light diagonal
        tone = tone + br * brush
        # reflected sky for metal and ice: bright where the mirror direction looks up-left, a dark band under the horizon
        rz, rx = 2 * self.ny * self.nz, 2 * self.ny * self.nx
        sky = rz * .75 - rx * .65
        band = sm(.25, .62, sky) - .55 * sm(.02, -.45, sky)
        rim = sm(.45, .9, self.nx) * sm(-.6, .2, self.nz)
        for i, (n, mn) in enumerate(self.parts):
            sel = self.idx == i + 1
            if not sel.any():
                continue
            m = self.mats[mn]
            t = tone[sel] + band[sel] * m['sheen'] * .34
            t = np.clip(t, 0, 1)
            # painted steps: pull the tone toward five plateaus
            q = t * 5
            f = q - np.floor(q)
            t = t * .55 + .45 * (np.floor(q) + sm(.25, .75, f)) / 5
            col = ramp(m['ramp'], np.clip(t, 0, 1))
            r = rim[sel][:, None] * .30
            col = col * (1 - r) + hx(m.get('rim', '7fdcff')) * r
            self.rgb[sel] = col
        self._edges(edge)

    def _edges(self, amt):
        k = self.k
        L2 = np.array([-.62, .78])
        s = .75 * k
        gx = np.zeros((self.H, self.W))
        light = np.zeros_like(gx)
        dark = np.zeros_like(gx)
        for i in range(len(self.parts)):
            sel = self.idx == i + 1
            if not sel.any():
                continue
            ys, xs = np.where(sel)
            p = int(6 * k)
            y0, y1, x0, x1 = max(0, ys.min() - p), ys.max() + p, max(0, xs.min() - p), xs.max() + p
            M = sel[y0:y1, x0:x1].astype(float)
            B = nd.gaussian_filter(M, s * 1.6)
            gy, gx = np.gradient(B)
            out = np.stack([-gx, gy], -1) * s * 1.6 * 2.6           # outward normal in (x, z-up)
            e = np.clip(out @ L2, 0, 1)
            d = np.clip(-(out @ L2), 0, 1)
            light[y0:y1, x0:x1] += M * sm(.25, .85, e)
            dark[y0:y1, x0:x1] += M * sm(.15, .9, d) * .5
        # creases inside a part
        same = self.idx
        def diff(A, ax):
            D = np.roll(A, -1, ax) - np.roll(A, 1, ax)
            ok = (np.roll(same, -1, ax) == same) & (np.roll(same, 1, ax) == same)
            return D * ok
        conv = diff(self.nx, 1) - diff(self.nz, 0)
        cvx = nd.gaussian_filter(np.clip(conv, 0, 1.2) * (conv > .18), .42 * k) * 1.5
        ccv = nd.gaussian_filter(np.clip(-conv, 0, 1.2) * (conv < -.18), .5 * k) * 1.4
        for i, (n, mn) in enumerate(self.parts):
            sel = self.idx == i + 1
            m = self.mats[mn]
            e = np.clip(light[sel] * .85 + cvx[sel] * .75, 0, 1)[:, None] * amt * m.get('ek', .85)
            d = np.clip(dark[sel] + ccv[sel] * .8, 0, 1)[:, None] * .55
            c = self.rgb[sel]
            c = c * (1 - d) + hx(m['ramp'][0]) * d
            self.rgb[sel] = c * (1 - e) + hx(m['edge']) * e

    # ---- local paint
    def _lay(self, a, col, mode='mix'):
        a = np.clip(a, 0, 1)[..., None]
        col = hx(col) if isinstance(col, str) else np.asarray(col)
        if mode == 'mix':
            self.rgb = self.rgb * (1 - a) + col * a
        elif mode == 'mul':
            self.rgb = self.rgb * (1 - a + a * col)
        elif mode == 'screen':
            self.rgb = 1 - (1 - self.rgb) * (1 - col * a)
        elif mode == 'add':
            self.rgb = np.clip(self.rgb + col * a, 0, 1)

    def lines(self, paths, width, taper=False):
        """Antialiased strokes as a 0..1 field. A path is [(x, z)...]; taper thins it to both ends."""
        im = Image.new('L', (self.W, self.H), 0)
        dr = ImageDraw.Draw(im)
        for pth in paths:
            P = [((x + self.w / 2) * self.k, (self.h - z) * self.k) for x, z in pth]
            n = len(P)
            for j in range(n - 1):
                f = 1.0
                if taper:
                    t = (j + .5) / (n - 1)
                    f = .25 + .75 * (np.sin(np.pi * t) if taper == 2 else 1 - t)
                wd = max(1, width * self.k * f)
                dr.line([P[j], P[j + 1]], fill=255, width=int(round(wd)))
                r = wd / 2
                dr.ellipse([P[j + 1][0] - r, P[j + 1][1] - r, P[j + 1][0] + r, P[j + 1][1] + r], fill=255)
        return nd.gaussian_filter(np.asarray(im, float) / 255, .5)

    def poly(self, pts, blur=.5):
        im = Image.new('L', (self.W, self.H), 0)
        ImageDraw.Draw(im).polygon([((x + self.w / 2) * self.k, (self.h - z) * self.k) for x, z in pts], fill=255)
        return nd.gaussian_filter(np.asarray(im, float) / 255, blur)

    def inlay(self, paths, col, width=2.4, on=None, core='ffffff', halo=5, cut=None, taper=False, strength=1.0):
        """Light carved into the surface: dark cut, coloured channel, hot core, bloom."""
        M = self.mask(*on) if on else self.a
        l0 = self.lines(paths, width * 1.9, taper) * M
        l1 = self.lines(paths, width, taper) * M
        l2 = self.lines(paths, width * .42, taper) * M
        if cut:
            self._lay(l0 * .85, cut)
        g = nd.gaussian_filter(l1, halo * self.k * .55)
        g = g / (g.max() + 1e-6)
        self._lay(g * M * .75 * strength, col, 'screen')
        self._lay(l1, col)
        self._lay(l2, core)
        self.glow += g[..., None] * hx(col) * .22 * strength * (1 - M[..., None] * .5)

    def gleam(self, on, pts, amt=.5, col='ffffff', blur=.6):
        self._lay(self.poly(pts, blur * self.k) * self.mask(*on) * amt, col, 'screen')

    def tint(self, on, col, fn, mode='mix'):
        """fn(X, Z) -> 0..1 weight."""
        self._lay(self.mask(*on) * np.clip(fn(self.X, self.Z), 0, 1), col, mode)

    def bloom(self, on, col, size=9, amt=.5):
        M = self.mask(*on)
        g = nd.gaussian_filter(M, size * self.k)
        g = g / (g.max() + 1e-6)
        self.glow += g[..., None] * hx(col) * amt

    def spark(self, x, z, r, col='ffffff', amt=1.0, rot=0, fine=False):
        """A four-point star glint."""
        dx, dz = self.X - x, self.Z - z
        c, s = np.cos(rot), np.sin(rot)
        u, v = np.abs(dx * c + dz * s) / r, np.abs(-dx * s + dz * c) / r
        star = np.clip(1 - (np.sqrt(u + 1e-9) + np.sqrt(v + 1e-9)), 0, 1)
        star = np.clip(star * (1.9 if fine else 3.2), 0, 1)
        hal = np.exp(-(dx ** 2 + dz ** 2) / (r * (.24 if fine else .42)) ** 2) * (.8 if fine else .55)
        f = np.clip(star + hal, 0, 1) * amt
        self.free = getattr(self, 'free', [])
        self.free.append((f, col))

    def aurora(self, on, cols, z0, z1, amt=.85, wave=.09, lean=0.0, seed=4, streak=.22):
        """Northern lights inside glass: a colour ramp along z that hangs in wavy curtains, lit by the facets under it."""
        n1 = noise((self.H, self.W), 34 * self.k, seed)
        t = (self.Z - z0) / (z1 - z0) + wave * np.sin(self.X / 8.5 + self.Z / 31) + wave * .8 * n1 + lean * self.X / 40
        C = ramp(cols, np.clip(t, 0, 1))
        lum = self.rgb @ np.array([.3, .59, .11])
        r = np.random.RandomState(seed)
        col = nd.gaussian_filter1d(r.rand(self.W), 1.5 * self.k) - .5
        col /= np.abs(col).max()
        shift = (6 * self.k * np.sin(self.Z / 26 + 1.3) + 3 * self.k * np.sin(self.Z / 11)).astype(int)
        xx = np.arange(self.W)[None, :]
        cur = col[np.clip(xx + shift, 0, self.W - 1)]
        C = np.clip(C * (.42 + .78 * lum)[..., None] + (streak * cur)[..., None] + .16 * np.clip(lum - .72, 0, 1)[..., None], 0, 1)
        self._lay(self.mask(*on) * amt, C)

    def stars(self, on, n, seed=1, r=(.7, 1.7), col='ffffff', amt=.95):
        M = self.mask(*on)
        ys, xs = np.where(nd.binary_erosion(M > 0, iterations=int(2.5 * self.k)))
        R = np.random.RandomState(seed)
        f = np.zeros_like(M)
        for i in R.choice(len(ys), n, replace=False):
            q = R.uniform(*r) * self.k
            y0, y1, x0, x1 = max(0, ys[i] - 20), ys[i] + 20, max(0, xs[i] - 20), xs[i] + 20
            d = np.hypot(np.arange(y0, min(y1, self.H))[:, None] - ys[i], np.arange(x0, min(x1, self.W))[None] - xs[i])
            f[y0:y1, x0:x1] = np.maximum(f[y0:y1, x0:x1], 1 - sm(q * .6, q, d))
        self._lay(f * M * amt, col, 'screen')

    def cord(self, path, width, col, core='ffffff', ink='1a1020', halo=6, amt=.6):
        """A bow string of light behind the figure, with its own ink; `col` may be a list of colours from the first point to the last."""
        cols = [col] if isinstance(col, str) else col
        z0, z1 = path[0][1], path[-1][1]
        C = ramp(cols * (2 if len(cols) == 1 else 1), np.clip((self.Z - z0) / (z1 - z0 + 1e-6), 0, 1))
        lo, l1, l2 = self.lines([path], width + 3.4), self.lines([path], width), self.lines([path], width * .45)
        c = hx(ink) * np.ones_like(C)
        c = c * (1 - l1[..., None]) + C * l1[..., None]
        c = c * (1 - l2[..., None]) + hx(core) * l2[..., None]
        out = (1 - self.a) * lo
        na = self.a + out
        self.rgb = (self.rgb * self.a[..., None] + c * out[..., None]) / (na[..., None] + 1e-6)
        self.a = na
        g = nd.gaussian_filter(l1, halo * self.k * .5)
        self.glow += (g / g.max())[..., None] * C * amt

    def arc(self, f, width, cols, amt=.9, halo=4, n=120, front=lambda t: True):
        """A band of light along f(t) -> (x, z), thin at both ends. Where front(t) is false it passes behind the figure.
        `cols` runs from the lowest point of the sprite to the highest."""
        im = [Image.new('L', (self.W, self.H), 0) for _ in (0, 1)]
        dr = [ImageDraw.Draw(i) for i in im]
        pts = [f(i / (n - 1)) for i in range(n)]
        P = [((x + self.w / 2) * self.k, (self.h - z) * self.k) for x, z in pts]
        for i in range(n - 1):
            t = (i + .5) / (n - 1)
            r = width * self.k * (.15 + .85 * np.sin(np.pi * t)) / 2
            d = dr[0 if front(t) else 1]
            d.line([P[i], P[i + 1]], fill=255, width=max(1, int(round(2 * r))))
            d.ellipse([P[i + 1][0] - r, P[i + 1][1] - r, P[i + 1][0] + r, P[i + 1][1] + r], fill=255)
        F, B = [nd.gaussian_filter(np.asarray(i, float) / 255, .5) for i in im]
        l = np.maximum(F, B * (1 - self.a) * .8)
        g = nd.gaussian_filter(l, halo * self.k * .5)
        zs = [z for _, z in pts]
        C = ramp(cols, np.clip((self.Z - min(zs)) / (max(zs) - min(zs)), 0, 1)) if len(cols) > 1 else hx(cols[0]) * np.ones((self.H, self.W, 3))
        self.free = getattr(self, 'free', [])
        self.free.append((np.clip(l * amt + g * amt, 0, 1), C))

    # ---- finish
    def ink(self, inner=1.5, outer=3.4, soft=.5, merge=()):
        """Ink between parts and round the figure; parts of one `merge` group (name prefixes) share a line-free fill."""
        k = self.k
        I = self.idx
        E = np.zeros((self.H, self.W), bool)
        J = I
        for grp in merge:
            ids = [i + 1 for i, (n, _) in enumerate(self.parts) if n in grp]
            J = np.where(np.isin(J, ids), ids[0], J)
        for ax in (0, 1):
            d = (np.roll(J, 1, ax) != J)
            E |= d
        dist = nd.distance_transform_edt(~E) / k
        kk = np.ones(len(self.parts) + 1)
        cols = np.array([INK] + [hx(self.mats[m]['ink']) if 'ink' in self.mats[m] else INK for _, m in self.parts])
        for i, (n, m) in enumerate(self.parts):
            kk[i + 1] = self.mats[m].get('inkw', 1)
        # thickness varies a little, like a pen
        pen = 1 + .22 * noise((self.H, self.W), 16 * k, 8)
        a = 1 - sm(inner * .5, inner * .5 + soft, dist / (kk[I] * pen))
        c = cols[I]
        c = np.stack([nd.gaussian_filter(c[..., j], k) for j in range(3)], -1)
        self.rgb = self.rgb * (1 - a[..., None]) + c * a[..., None]
        # outline outside
        sil = I > 0
        do = nd.distance_transform_edt(~sil) / k
        near = nd.distance_transform_edt(~sil, return_distances=False, return_indices=True)
        oc = cols[I[near[0], near[1]]] * .8
        oa = 1 - sm(outer - soft, outer + soft, do)
        self.rgb = np.where(sil[..., None], self.rgb, oc)
        self.a = np.where(sil, 1, oa)

    def save(self, name, height, pad=2, q=72, crop=True, glow=True, grip=(0, 100), sat=1.0, alpha_q=74):
        rgb, a = np.clip(self.rgb, 0, 1), self.a
        if sat != 1:
            g = rgb @ np.array([.3, .59, .11])
            rgb = np.clip(g[..., None] + (rgb - g[..., None]) * sat, 0, 1)
        if glow:
            G = np.clip(self.glow, 0, 1)
            for f, col in getattr(self, 'free', []):
                G = 1 - (1 - G) * (1 - f[..., None] * (hx(col) if isinstance(col, str) else col))
            ga = G.max(-1)
            inside = 1 - (1 - rgb) * (1 - G * .9)
            # over transparency the light keeps its own colour with its own alpha
            na = a + (1 - a) * ga
            gc = G / (ga[..., None] + 1e-6)
            rgb = (inside * a[..., None] + gc * ((1 - a) * ga)[..., None]) / (na[..., None] + 1e-6)
            a = na
        a = np.where(a < .3, a * sm(.03, .3, a), a)       # glows fade out softly instead of ending in a ring
        im = Image.fromarray((np.dstack([rgb * a[..., None], a]) * 255 + .5).astype(np.uint8), 'RGBA')   # premultiplied for clean resampling
        im = im.resize((self.w * height // self.h, height), Image.LANCZOS) if False else im
        # crop to content
        ys, xs = np.where(a > .05)
        x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        im = im.crop((x0, y0, x1, y1))
        W2 = round(im.width * height / im.height)
        im = im.resize((W2, height), Image.LANCZOS)
        A = np.asarray(im, float) / 255
        al = A[..., 3:4]
        c = np.clip(A[..., :3] / np.maximum(al, 1e-4), 0, 1) * (al > .004)
        im = Image.fromarray((np.dstack([c, al[..., 0]]) * 255 + .5).astype(np.uint8), 'RGBA')
        im.save(name + '.png')
        im.save(name + '.webp', quality=q, alpha_quality=alpha_q, method=6)
        gx = ((grip[0] + self.w / 2) * self.k - x0) / (x1 - x0)
        gy = ((self.h - grip[1]) * self.k - y0) / (y1 - y0)
        import os
        print(f"{os.path.basename(name)}: {W2}, {height}, {gx:.3f}, {gy:.3f}  {os.path.getsize(name + '.webp')} bytes")
        return im
