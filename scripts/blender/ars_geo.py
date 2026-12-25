"""Arsenal geometry toolkit (Blender as a module): builds a weapon from simple parts seen from the front and renders the
buffers the paint pass needs (scripts/blender/ars_paint.py): part ids, normals and a soft clay light with contact shadows.

Units: x and z are pixels of the final sprite (z up from the bottom edge); y is depth in the same unit, negative = nearer.
"""
import bpy, math, json, sys, os
import numpy as np
from mathutils import Matrix

S = 1 / 50.0           # sprite px -> Blender units
PARTS = []


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    PARTS.clear()


def _add(name, mat, me, y=0.0):
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.location.y = y * S
    PARTS.append((name, mat))
    ob.pass_index = len(PARTS)
    return ob


def mesh(name, mat, verts, faces, y=0.0, smooth=False):
    me = bpy.data.meshes.new(name)
    me.from_pydata([(a * S, b * S, c * S) for a, b, c in verts], [], faces)
    me.validate()
    me.update()
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    return _add(name, mat, me, y)


def spline(pts, n=12, closed=False):
    """Catmull-Rom through the points; a point given as (x, z, 1) is a hard corner."""
    P = [(p[0], p[1]) for p in pts]
    hard = [len(p) > 2 and p[2] for p in pts]
    out = []
    m = len(P)
    rng = range(m) if closed else range(m - 1)
    for i in rng:
        p1, p2 = np.array(P[i]), np.array(P[(i + 1) % m])
        p0 = np.array(P[(i - 1) % m]) if (closed or i > 0) and not hard[i] else 2 * p1 - p2
        p3 = np.array(P[(i + 2) % m]) if (closed or i + 2 < m) and not hard[(i + 1) % m] else 2 * p2 - p1
        if hard[i]:
            p0 = p1 - (p2 - p1)
        for k in range(n):
            t = k / n
            q = 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3)
            out.append((float(q[0]), float(q[1])))
    if not closed:
        out.append(P[-1])
    return out


def resample(pts, n):
    P = np.array([(p[0], p[1]) for p in pts], float)
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
    t = np.linspace(0, d[-1], n)
    return np.c_[np.interp(t, d, P[:, 0]), np.interp(t, d, P[:, 1])]


def plate(name, mat, pts, y=0.0, thick=5, bev=5, seg=0, mirror=False):
    """A flat shape cut from thick stock with a chamfered (seg=0) or rounded edge."""
    if mirror:
        pts = [(-p[0], *p[1:]) for p in pts][::-1]
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '2D'
    cu.fill_mode = 'BOTH'
    sp = cu.splines.new('POLY')
    sp.points.add(len(pts) - 1)
    for i, p in enumerate(pts):
        sp.points[i].co = (p[0] * S, p[1] * S, 0, 1)
    sp.use_cyclic_u = True
    cu.extrude = max(0, thick) * S
    cu.bevel_depth = bev * S
    cu.bevel_resolution = seg
    cu.offset = -bev * S
    ob = bpy.data.objects.new(name, cu)
    bpy.context.scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bpy.data.objects.remove(ob)
    # curve plane (x, y) -> (x, z): rotate so that the face looks at the camera (-y)
    me.transform(Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1))))
    me.update()
    if seg:
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
        try:
            me.set_sharp_from_angle(angle=math.radians(38))
        except Exception:
            pass
    return _add(name, mat, me, y)


DIAMOND = [(-1, 0), (0, 1), (1, 0)]
FULLER = [(-1, 0), (-.5, .95), (-.2, 1), (-.1, .45), (.1, .45), (.2, 1), (.5, .95), (1, 0)]
FLAT = [(-1, 0), (-.55, 1), (.55, 1), (1, 0)]
ROUND = [(-1, 0), (-.85, .55), (-.5, .88), (0, 1), (.5, .88), (.85, .55), (1, 0)]
KNIFE = [(-1, 0), (-.1, .8), (.35, 1), (.7, .95), (1, .3)]


def loft(name, mat, left, right, cols=DIAMOND, depth=10, y=0.0, n=24, smooth=False, taper=True, dfun=None):
    """Skin between a left and a right edge line; `cols` is the cross section as (position -1..1, height 0..1)."""
    A, B = resample(left, n), resample(right, n)
    w = np.hypot(*(B - A).T)
    wm = w.max() or 1
    verts, faces = [], []
    m = len(cols)
    for i in range(n):
        k = min(1, (w[i] / wm) ** 0.8) if taper else 1
        if dfun:
            k = dfun(i / (n - 1))
        for u, d in cols:
            p = A[i] + (B[i] - A[i]) * ((u + 1) / 2)
            verts.append((p[0], -d * depth * k, p[1]))
    for i in range(n - 1):
        for j in range(m - 1):
            a = i * m + j
            faces.append((a, a + 1, a + m + 1, a + m))
    return mesh(name, mat, verts, faces, y, smooth)


def lathe(name, mat, prof, x=0.0, y=0.0, seg=48, smooth=True, facets=0):
    """Turned part: prof = [(radius, z)...] bottom to top. facets = n makes an n-sided prism instead."""
    seg = facets or seg
    verts, faces = [], []
    off = math.pi / seg if facets else 0
    for r, z in prof:
        for k in range(seg):
            a = 2 * math.pi * k / seg + off
            verts.append((x + r * math.sin(a), r * math.cos(a), z))
    for i in range(len(prof) - 1):
        for k in range(seg):
            a, b = i * seg + k, i * seg + (k + 1) % seg
            faces.append((a, b, b + seg, a + seg))
    ob = mesh(name, mat, verts, faces, y, smooth and not facets)
    if smooth and not facets:
        try:
            ob.data.set_sharp_from_angle(angle=math.radians(32))
        except Exception:
            pass
    return ob


def grip(name, mat, z0, z1, r=9, pitch=15, amp=2.0, x=0.0, y=0.0, belly=1.0):
    """Leather wrap: a cylinder with a spiral seam."""
    n, seg = int((z1 - z0) * 1.6), 72
    verts, faces = [], []
    for i in range(n + 1):
        t = i / n
        z = z0 + (z1 - z0) * t
        rb = r * (1 + (belly - 1) * math.sin(math.pi * t))
        for k in range(seg):
            a = 2 * math.pi * k / seg
            f = ((z / pitch) + a / (2 * math.pi)) % 1
            q = min(f, 1 - f) * 2
            rr = rb - amp * max(0, 1 - q * 3.4) ** 1.4
            verts.append((x + rr * math.sin(a), rr * math.cos(a), z))
    for i in range(n):
        for k in range(seg):
            a, b = i * seg + k, i * seg + (k + 1) % seg
            faces.append((a, b, b + seg, a + seg))
    return mesh(name, mat, verts, faces, y, True)


def gem(name, mat, pts, y=0.0, depth=8, table=.45, mid=.8):
    """Faceted stone from its outline."""
    P = np.array([(p[0], p[1]) for p in pts], float)
    c = P.mean(0)
    n = len(P)
    verts = [(p[0], 0, p[1]) for p in P]
    verts += [(*(c + (p - c) * mid),) for p in P]
    verts = [v if len(v) == 3 else (v[0], -depth * .62, v[1]) for v in verts]
    for i in range(n):
        a, b = P[i], P[(i + 1) % n]
        q = c + ((a + b) / 2 - c) * table * 1.15
        verts.append((q[0], -depth, q[1]))
    faces = []
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, j, n + j, n + i))
        faces.append((n + i, n + j, 2 * n + i))
        faces.append((n + j, 2 * n + j, 2 * n + i))
    faces.append(tuple(2 * n + i for i in range(n)))
    return mesh(name, mat, verts, faces, y)


def crystal(name, mat, x, z, ang, length, w, y=0.0, depth=None, tip=.35, seed=0):
    """Pointed prism growing from (x, z); ang in degrees clockwise from up."""
    r = np.random.RandomState(seed + int(abs(x * 7 + z * 3)))
    d = depth or w * .55
    ca, sa = math.cos(math.radians(ang)), math.sin(math.radians(ang))
    def P(u, v):          # u across, v along
        return (x + u * ca + v * sa, z - u * sa + v * ca)
    hw = w / 2
    s = length * (1 - tip)
    k = r.uniform(.85, 1.1)
    m1, m2 = r.uniform(-.45, -.15), r.uniform(.2, .55)
    ring0 = [(-hw * .8, 0, 0), (m1 * hw * .8, 0, d * .8), (m2 * hw * .8, 0, d * .8), (hw * .8, 0, 0)]
    ring1 = [(-hw, s * k, 0), (m1 * hw, s * .96, d), (m2 * hw, s * 1.02, d), (hw, s * (2 - k), 0)]
    top = (r.uniform(-.2, .2) * hw, length, d * .2)
    v = [(*P(a, b), c) for a, b, c in ring0 + ring1 + [top]]
    verts = [(p[0], -p[2], p[1]) for p in v]
    faces = [(i, i + 1, i + 5, i + 4) for i in range(3)] + [(4 + i, 5 + i, 8) for i in range(3)]
    return mesh(name, mat, verts, faces, y)


def tube(name, mat, pts, r0, r1=None, y=0.0, seg=20, n=60, depth=None, rf=None):
    """Tapered rod along a 2D line."""
    P = resample(pts, n)
    T = np.gradient(P, axis=0)
    T /= np.hypot(*T.T)[:, None] + 1e-9
    N = np.c_[-T[:, 1], T[:, 0]]
    r1 = r0 if r1 is None else r1
    verts, faces = [], []
    for i in range(n):
        t = i / (n - 1)
        r = rf(t) if rf else r0 + (r1 - r0) * t
        for k in range(seg):
            a = 2 * math.pi * k / seg
            q = P[i] + N[i] * r * math.cos(a)
            verts.append((q[0], (depth or 1) * r * math.sin(a), q[1]))
    for i in range(n - 1):
        for k in range(seg):
            a, b = i * seg + k, i * seg + (k + 1) % seg
            faces.append((a, b, b + seg, a + seg))
    faces.append(tuple(range(seg)))
    faces.append(tuple((n - 1) * seg + k for k in range(seg)))
    return mesh(name, mat, verts, faces, y, True)


def _emit_ids():
    m = bpy.data.materials.new('ids')
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    em = nt.nodes.new('ShaderNodeEmission')
    ge = nt.nodes.new('ShaderNodeNewGeometry')
    oi = nt.nodes.new('ShaderNodeObjectInfo')
    sx = nt.nodes.new('ShaderNodeSeparateXYZ')
    cx = nt.nodes.new('ShaderNodeCombineXYZ')
    ad = nt.nodes.new('ShaderNodeVectorMath')
    ad.operation = 'ADD'
    ad.inputs[1].default_value = (2, 0, 2)
    nt.links.new(ge.outputs['Normal'], ad.inputs[0])
    nt.links.new(ad.outputs[0], sx.inputs[0])
    nt.links.new(oi.outputs['Object Index'], cx.inputs[0])
    nt.links.new(sx.outputs[0], cx.inputs[1])
    nt.links.new(sx.outputs[2], cx.inputs[2])
    nt.links.new(cx.outputs[0], em.inputs[0])
    nt.links.new(em.outputs[0], out.inputs[0])
    return m


def _clay():
    m = bpy.data.materials.new('clay')
    m.use_nodes = True
    p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (.7, .7, .7, 1)
    p.inputs['Roughness'].default_value = .55
    p.inputs['Specular IOR Level'].default_value = .3
    return m


def _read(path, w, h):
    im = bpy.data.images.load(path)
    im.colorspace_settings.name = 'Non-Color'
    a = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(a)
    bpy.data.images.remove(im)
    return a.reshape(h, w, 4)[::-1]


def render(out, w, h, k=3, samples=20):
    """Render a w x h px sprite window (x centred on 0, z from 0) at k x and save <out>.npz + <out>.json."""
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.device = 'CPU'
    s.render.threads_mode = 'FIXED'
    s.render.threads = 2
    s.render.film_transparent = True
    s.render.resolution_x, s.render.resolution_y = w * k, h * k
    s.view_settings.view_transform = 'Raw'
    s.render.image_settings.file_format = 'OPEN_EXR'
    s.render.image_settings.color_depth = '32'
    s.render.image_settings.color_mode = 'RGBA'
    cam = bpy.data.cameras.new('c')
    cam.type = 'ORTHO'
    cam.ortho_scale = max(w, h) * S
    co = bpy.data.objects.new('c', cam)
    s.collection.objects.link(co)
    co.location = (0, -20, h / 2 * S)
    co.rotation_euler = (math.pi / 2, 0, 0)
    s.camera = co
    wd = bpy.data.worlds.new('w')
    s.world = wd
    wd.use_nodes = True
    bg = wd.node_tree.nodes['Background']
    vl = s.view_layers[0]
    # pass 1: ids + normals, one centred sample per pixel
    bg.inputs[1].default_value = 0
    vl.material_override = _emit_ids()
    s.cycles.samples = 1
    s.cycles.use_denoising = False
    s.cycles.pixel_filter_type = 'BOX'
    s.cycles.filter_width = .01
    f = out + '_ids.exr'
    s.render.filepath = f
    bpy.ops.render.render(write_still=True)
    ids = _read(f, w * k, h * k)
    # pass 2: clay light
    vl.material_override = _clay()
    s.cycles.samples = samples
    s.cycles.use_denoising = True
    s.cycles.filter_width = 1.5
    bg.inputs[0].default_value = (1, 1, 1, 1)
    bg.inputs[1].default_value = .42
    for loc, e, size, col in [((-6, -9, h * S + 3), 2.4, 14, 1)]:
        L = bpy.data.lights.new('k', 'SUN')
        L.energy = e
        L.angle = math.radians(size)
        lo = bpy.data.objects.new('k', L)
        s.collection.objects.link(lo)
        lo.rotation_euler = (math.radians(52), 0, math.radians(-38))
    f2 = out + '_clay.exr'
    s.render.filepath = f2
    bpy.ops.render.render(write_still=True)
    clay = _read(f2, w * k, h * k)
    idx = np.where(ids[..., 3] > .5, np.rint(ids[..., 0]), 0).astype(np.uint8)
    nx = np.where(idx > 0, ids[..., 1] - 2, 0).astype(np.float16)
    nz = np.where(idx > 0, ids[..., 2] - 2, 0).astype(np.float16)
    np.savez_compressed(out + '.npz', idx=idx, nx=nx, nz=nz, clay=clay[..., 0].astype(np.float16))
    json.dump({'w': w, 'h': h, 'k': k, 'parts': PARTS}, open(out + '.json', 'w'))
    os.remove(f)
    os.remove(f2)
    print('RENDERED', out, len(PARTS), 'parts')
