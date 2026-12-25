"""Ironvale chests: four tiers rendered with one camera so stills, icons and opening frames always line up.

  python chests.py <tier> <out_dir> still [size] [samples]      closed still, full square frame
  python chests.py <tier> <out_dir> seq <size> <samples> <scene frames ..>   opening frames f<scene frame>.png
  python chests.py <tier> <out_dir> frame <i> [size] [samples]  one frame (for look-dev)

Tiers: victory (steel and timber), epic (dark steel, violet crystal), free (frost crate), vault (aurora reliquary).
Look: chunky bevels, hand-painted value ramps, dark ink outline (inverted hull), warm key, glacier rim.
"""
import bpy, math, sys, os
from mathutils import Vector

TIER, OUT, MODE = sys.argv[1], sys.argv[2], sys.argv[3]
REST = [int(a) for a in sys.argv[4:]]
N = 18
# scene frames: 0-5 the seal turns (one step per tap), 6 it breaks, 7-14 the lid swings, 16 at rest
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene

def hexc(h, a=1.0):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4) for v in c) + (a,)

# ------------------------------------------------------------------ materials
MATS = {}
def nodes(name):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    return m, nt, nt.nodes.new, nt.links.new

def ink():
    if 'ink' in MATS: return MATS['ink']
    m, nt, n, l = nodes('ink')
    out = n('ShaderNodeOutputMaterial'); mix = n('ShaderNodeMixShader'); tr = n('ShaderNodeBsdfTransparent'); em = n('ShaderNodeEmission')
    em.inputs[0].default_value = hexc('#060b16'); em.inputs[1].default_value = 1
    geo = n('ShaderNodeNewGeometry'); lp = n('ShaderNodeLightPath')
    inv = n('ShaderNodeMath'); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1; l(geo.outputs['Backfacing'], inv.inputs[1])
    mul = n('ShaderNodeMath'); mul.operation = 'MULTIPLY'; l(inv.outputs[0], mul.inputs[0]); l(lp.outputs['Is Camera Ray'], mul.inputs[1])
    l(mul.outputs[0], mix.inputs[0]); l(tr.outputs[0], mix.inputs[1]); l(em.outputs[0], mix.inputs[2]); l(mix.outputs[0], out.inputs[0])
    MATS['ink'] = m; return m

def paint(name, base, dark, edge, rough=.38, metal=.35, grain=0, edge_amt=.85, zlo=-.2, zhi=2.2, spec=.5):
    """Hand-painted solid: AO and height ramp between dark and base, light on worn edges."""
    if name in MATS: return MATS[name]
    m, nt, n, l = nodes(name)
    out = n('ShaderNodeOutputMaterial'); p = n('ShaderNodeBsdfPrincipled'); l(p.outputs[0], out.inputs[0])
    p.inputs['Roughness'].default_value = rough; p.inputs['Metallic'].default_value = metal; p.inputs['Specular IOR Level'].default_value = spec
    ao = n('ShaderNodeAmbientOcclusion'); ao.samples = 4; ao.inputs['Distance'].default_value = .32
    pw = n('ShaderNodeMath'); pw.operation = 'POWER'; pw.inputs[1].default_value = 1.5; l(ao.outputs['AO'], pw.inputs[0])
    geo = n('ShaderNodeNewGeometry'); sep = n('ShaderNodeSeparateXYZ'); l(geo.outputs['Position'], sep.inputs[0])
    mr = n('ShaderNodeMapRange'); mr.inputs[1].default_value = zlo; mr.inputs[2].default_value = zhi; mr.inputs[3].default_value = .62; mr.inputs[4].default_value = 1.12; l(sep.outputs[2], mr.inputs[0])
    mu = n('ShaderNodeMath'); mu.operation = 'MULTIPLY'; l(pw.outputs[0], mu.inputs[0]); l(mr.outputs[0], mu.inputs[1])
    # brushy value variation
    tc = n('ShaderNodeTexCoord'); mp = n('ShaderNodeMapping'); l(tc.outputs['Object'], mp.inputs[0])
    mp.inputs['Scale'].default_value = (.7, 7, 7) if grain else (1.6, 2.4, 1.6)
    ns = n('ShaderNodeTexNoise'); ns.inputs['Scale'].default_value = 3.2 if grain else 1.7; ns.inputs['Detail'].default_value = 3 if grain else 1; ns.inputs['Distortion'].default_value = .8 if grain else 0; l(mp.outputs[0], ns.inputs['Vector'])
    nr = n('ShaderNodeMapRange'); nr.inputs[1].default_value = .32; nr.inputs[2].default_value = .68; nr.inputs[3].default_value = .52 if grain else .86; nr.inputs[4].default_value = 1.12; l(ns.outputs[0], nr.inputs[0])
    m2 = n('ShaderNodeMath'); m2.operation = 'MULTIPLY'; l(mu.outputs[0], m2.inputs[0]); l(nr.outputs[0], m2.inputs[1])
    mx = n('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.clamp_factor = True; l(m2.outputs[0], mx.inputs[0]); mx.inputs[6].default_value = hexc(dark); mx.inputs[7].default_value = hexc(base)
    # worn bright edges from the difference between the rounded and the true normal
    bv = n('ShaderNodeBevel'); bv.samples = 4; bv.inputs[0].default_value = .035
    dt = n('ShaderNodeVectorMath'); dt.operation = 'DOT_PRODUCT'; l(bv.outputs[0], dt.inputs[0]); l(geo.outputs['True Normal'], dt.inputs[1])
    er = n('ShaderNodeMapRange'); er.inputs[1].default_value = .985; er.inputs[2].default_value = .86; er.inputs[3].default_value = 0; er.inputs[4].default_value = edge_amt; l(dt.outputs['Value'], er.inputs[0])
    aoe = n('ShaderNodeMath'); aoe.operation = 'MULTIPLY'; l(er.outputs[0], aoe.inputs[0]); l(pw.outputs[0], aoe.inputs[1])
    mx2 = n('ShaderNodeMix'); mx2.data_type = 'RGBA'; mx2.clamp_factor = True; l(aoe.outputs[0], mx2.inputs[0]); l(mx.outputs[2], mx2.inputs[6]); mx2.inputs[7].default_value = hexc(edge)
    l(mx2.outputs[2], p.inputs['Base Color'])
    MATS[name] = m; return m

def crystal(name, deep, mid, hi, glow=.9, alpha=1.0):
    """Faceted gem: facing ramp plus self light; `alpha` below 1 lets a core shine through."""
    if name in MATS: return MATS[name]
    m, nt, n, l = nodes(name)
    out = n('ShaderNodeOutputMaterial'); lw = n('ShaderNodeLayerWeight'); lw.inputs[0].default_value = .45
    geo = n('ShaderNodeNewGeometry'); vt = n('ShaderNodeVectorMath'); vt.operation = 'DOT_PRODUCT'; vt.inputs[1].default_value = Vector((-.55, -.45, .7)).normalized(); l(geo.outputs['Normal'], vt.inputs[0])
    mr = n('ShaderNodeMapRange'); mr.inputs[1].default_value = -.35; mr.inputs[2].default_value = .95; l(vt.outputs['Value'], mr.inputs[0])
    cr = n('ShaderNodeValToRGB'); e = cr.color_ramp.elements; e[0].color = hexc(deep); e[1].color = hexc(hi); k = cr.color_ramp.elements.new(.52); k.color = hexc(mid); l(mr.outputs[0], cr.inputs[0])
    fr = n('ShaderNodeMix'); fr.data_type = 'RGBA'; l(lw.outputs['Fresnel'], fr.inputs[0]); l(cr.outputs[0], fr.inputs[6]); fr.inputs[7].default_value = hexc(hi)
    em = n('ShaderNodeEmission'); l(fr.outputs[2], em.inputs[0]); em.inputs[1].default_value = glow
    gl = n('ShaderNodeBsdfPrincipled'); l(cr.outputs[0], gl.inputs['Base Color']); gl.inputs['Roughness'].default_value = .08; gl.inputs['Coat Weight'].default_value = 1
    ad = n('ShaderNodeAddShader'); l(em.outputs[0], ad.inputs[0]); l(gl.outputs[0], ad.inputs[1])
    if alpha < 1:
        tr = n('ShaderNodeBsdfTransparent'); tr.inputs[0].default_value = hexc(hi); ms = n('ShaderNodeMixShader')
        ma = n('ShaderNodeMapRange'); ma.inputs[3].default_value = alpha; ma.inputs[4].default_value = 1; l(lw.outputs['Facing'], ma.inputs[0])
        l(ma.outputs[0], ms.inputs[0]); l(tr.outputs[0], ms.inputs[1]); l(ad.outputs[0], ms.inputs[2]); l(ms.outputs[0], out.inputs[0])
    else: l(ad.outputs[0], out.inputs[0])
    MATS[name] = m; return m

def light_mat(name, col, strength):
    if name in MATS: return MATS[name]
    m, nt, n, l = nodes(name)
    out = n('ShaderNodeOutputMaterial'); em = n('ShaderNodeEmission'); em.inputs[0].default_value = hexc(col); em.inputs[1].default_value = strength; l(em.outputs[0], out.inputs[0])
    em.name = 'E'; MATS[name] = m; return m

# ------------------------------------------------------------------ geometry helpers
def empty(parent=None, loc=(0, 0, 0)):
    e = bpy.data.objects.new('e', None); S.collection.objects.link(e); e.location = loc; e.parent = parent; return e

INK = .02
def finish(o, mat, parent, bevel=.03, seg=3, outline=INK, smooth=True):
    o.data.materials.append(mat); o.parent = parent
    if bevel:
        b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = seg; b.limit_method = 'ANGLE'; b.angle_limit = math.radians(32)
    if outline:
        o.data.materials.append(ink())
        s = o.modifiers.new('o', 'SOLIDIFY'); s.thickness = outline; s.offset = 1; s.use_flip_normals = True; s.use_rim = False; s.material_offset = 1
    if smooth:
        for p in o.data.polygons: p.use_smooth = True
        w = o.modifiers.new('w', 'WEIGHTED_NORMAL') if False else None
        try: bpy.context.view_layer.objects.active = o; o.select_set(True); bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38)); o.select_set(False)
        except Exception: pass
        # the smoothing modifier must come before the hull
        if len(o.modifiers) and o.modifiers[-1].type == 'NODES' and outline: o.modifiers.move(len(o.modifiers) - 1, len(o.modifiers) - 2)
    return o

def mesh(verts, faces, mat, parent, **k):
    me = bpy.data.meshes.new('m'); me.from_pydata(verts, [], faces); me.update()
    import bmesh
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('m', me); S.collection.objects.link(o); return finish(o, mat, parent, **k)

def box(cx, cy, cz, sx, sy, sz, mat, parent, taper=1.0, **k):
    x, y, z = sx / 2, sy / 2, sz / 2; t = taper
    v = [(-x * t, -y * t, -z), (x * t, -y * t, -z), (x * t, y * t, -z), (-x * t, y * t, -z), (-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)]
    o = mesh(v, [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], mat, parent, **k); o.location = (cx, cy, cz); return o

def extrude_yz(poly, x0, x1, mat, parent, **k):
    n = len(poly); v = [(x0, y, z) for y, z in poly] + [(x1, y, z) for y, z in poly]
    f = [tuple(range(n)), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)]
    return mesh(v, f, mat, parent, **k)

def extrude_xz(poly, y0, y1, mat, parent, loc=(0, 0, 0), **k):
    n = len(poly); v = [(x, y0, z) for x, z in poly] + [(x, y1, z) for x, z in poly]
    f = [tuple(range(n)), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)]
    o = mesh(v, f, mat, parent, **k); o.location = loc; return o

def ngon(n, r, rot=0, sx=1, sz=1): return [(math.cos(rot + i * 2 * math.pi / n) * r * sx, math.sin(rot + i * 2 * math.pi / n) * r * sz) for i in range(n)]

def gem(r, depth, n, mat, parent, loc=(0, 0, 0), table=.5, rot=0, sz=1.0, **k):
    """Cut stone facing -y."""
    a = ngon(n, r, rot, 1, sz); b = ngon(n, r * table, rot, 1, sz)
    v = [(x, 0, z) for x, z in a] + [(x, -depth, z) for x, z in b] + [(0, depth * .4, 0)]
    f = [tuple(range(n, 2 * n))] + [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)] + [(i, (i + 1) % n, 2 * n) for i in range(n)]
    o = mesh(v, f, mat, parent, bevel=0, smooth=False, **k); o.location = loc; return o

def shard(h, r, mat, parent, loc, rot=(0, 0, 0), n=6, waist=.62, **k):
    """Standing crystal: hex prism that tapers to a point."""
    v = []; tw = .3
    for rr, z in ((r * .72, 0), (r, h * .22), (r * .86, h * waist)): v += [(math.cos(tw + i * 2 * math.pi / n) * rr, math.sin(tw + i * 2 * math.pi / n) * rr, z) for i in range(n)]
    v.append((r * .12, 0, h)); f = [tuple(range(n))]
    for s in (0, n): f += [(s + i, s + (i + 1) % n, s + (i + 1) % n + n, s + i + n) for i in range(n)]
    f += [(2 * n + i, 2 * n + (i + 1) % n, 3 * n) for i in range(n)]
    o = mesh(v, f, mat, parent, bevel=0, smooth=False, **k); o.location = loc; o.rotation_euler = rot; return o

def dome(x, y, z, r, mat, parent, **k):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, segments=14, ring_count=8); o = bpy.context.object; o.scale = (1, .6, 1)
    o.data.materials.clear(); finish(o, mat, parent, bevel=0, outline=k.get('outline', INK * .8)); o.location = (x, y, z); return o

def ring(R, w, t, mat, parent, seg=48, **k):
    """Flat band ring around z: width w (z), thickness t (radial)."""
    v = []; f = []
    for i in range(seg):
        a = i * 2 * math.pi / seg; c, s = math.cos(a), math.sin(a)
        v += [((R - t) * c, (R - t) * s, -w / 2), (R * c, R * s, -w * .32), (R * c, R * s, w * .32), ((R - t) * c, (R - t) * s, w / 2)]
    for i in range(seg):
        a, b = i * 4, ((i + 1) % seg) * 4
        f += [(a + j, a + (j + 1) % 4, b + (j + 1) % 4, b + j) for j in range(4)]
    return mesh(v, f, mat, parent, bevel=0, **k)

def text_flake(r, mat, parent, loc, y):
    g = empty(parent, loc)
    for i in range(3):
        a = i * math.pi / 3; e = empty(g); e.rotation_euler = (0, a, 0)
        box(0, y, 0, .055, .05, r * 2, mat, e, bevel=.012, outline=INK * .6)
        for s in (-1, 1):
            for q in (-1, 1):
                t = box(q * .055, y, s * r * .66, .04, .045, .15, mat, e, bevel=.01, outline=INK * .5); t.rotation_euler = (0, -q * s * math.radians(48), 0)
    return g

root = empty()
root.rotation_euler = (0, 0, math.radians(-24))
W, D, H = 2.4, 1.5, 1.02

ANIM = []      # callables(frame_time 0..1, f) that pose the scene
def ease(t): t = max(0, min(1, t)); return t * t * (3 - 2 * t)
def back(t, s=1.4): t = max(0, min(1, t)) - 1; return t * t * ((s + 1) * t + s) + 1

def interior(col_in, col_hot, w=W - .3, d=D - .3, z=H - .1):
    """The pool of light inside an open chest and the lamp it throws on the lid."""
    m, nt, n, l = nodes('pool')
    out = n('ShaderNodeOutputMaterial'); em = n('ShaderNodeEmission'); tc = n('ShaderNodeTexCoord'); vl = n('ShaderNodeVectorMath'); vl.operation = 'LENGTH'
    mp = n('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1 / (w * .55), 1 / (d * .55), 1); l(tc.outputs['Object'], mp.inputs[0]); l(mp.outputs[0], vl.inputs[0])
    cr = n('ShaderNodeValToRGB'); e = cr.color_ramp.elements; e[0].color = hexc(col_hot); e[0].position = .1; e[1].color = hexc(col_in); l(vl.outputs['Value'], cr.inputs[0]); l(cr.outputs[0], em.inputs[0]); l(em.outputs[0], out.inputs[0]); em.inputs[1].default_value = 0
    o = mesh([(-w / 2, -d / 2, 0), (w / 2, -d / 2, 0), (w / 2, d / 2, 0), (-w / 2, d / 2, 0)], [(0, 1, 2, 3)], m, root, bevel=0, outline=0, smooth=False); o.location = (0, 0, z)
    ld = bpy.data.lights.new('in', 'AREA'); ld.shape = 'RECTANGLE'; ld.size = w * .8; ld.size_y = d * .7; ld.color = hexc(col_in)[:3]; ld.energy = 0
    lo = bpy.data.objects.new('in', ld); S.collection.objects.link(lo); lo.parent = root; lo.location = (0, 0, z + .04); lo.rotation_euler = (math.pi, 0, 0)
    return lambda k: (setattr(em.inputs[1], 'default_value', 1.5 * k), setattr(ld, 'energy', 150 * k))

def chest_body(frame, panel, trim, rivet, planks=3, feet=True, post=.3, w=W, d=D, h=H, taper=0, panel_dark=None):
    ph = (h - .1) / planks
    for i in range(planks):
        z = .08 + ph * (i + .5)
        box(0, -d / 2 + .05, z, w - .1, .1, ph - .025, panel, root, bevel=.022)
        for s in (-1, 1): box(s * (w / 2 - .05), 0, z, .1, d - .1, ph - .025, panel, root, bevel=.022)
    box(0, 0, .06, w - .06, d - .06, .1, frame, root)
    box(0, d / 2 - .05, h / 2, w - .1, .1, h - .06, panel, root)
    for sx in (-1, 1):
        for sy in (-1, 1): box(sx * (w / 2 - post / 2 + .05), sy * (d / 2 - post / 2 + .05), h / 2, post, post, h, frame, root, bevel=.05)
    for sy in (-1, 1):
        box(0, sy * (d / 2 - .01), h - .09, w - .1, .16, .18, frame, root, bevel=.035)
        box(0, sy * (d / 2 - .01), .1, w - .1, .15, .18, frame, root, bevel=.035)
    for sx in (-1, 1):
        box(sx * (w / 2 - .01), 0, h - .09, .16, d - .1, .18, frame, root, bevel=.035)
        box(sx * (w / 2 - .01), 0, .1, .15, d - .1, .18, frame, root, bevel=.035)
    if feet:
        for sx in (-1, 1):
            for sy in (-1, 1): box(sx * (w / 2 - post / 2 + .06), sy * (d / 2 - post / 2 + .06), .02, post + .12, post + .12, .3, trim, root, taper=1.12, bevel=.05)
    for sx in (-1, 1):
        for z in (.36, .66): dome(sx * (w / 2 - post / 2 + .05), -d / 2 - .05, z, .055, rivet, root)
        for sy in (-1, 1):
            for z in (.36, .66):
                r = dome(sx * (w / 2 + .05), sy * (d / 2 - post / 2 + .05), z, .055, rivet, root); r.rotation_euler = (0, 0, math.pi / 2)

def lid_from(profile, frame, panel, rivet, w=W, d=D, h=H, band=.3, gap=.02, mid=0, grow=.075):
    """Hollow lid from an outer (y, z) polyline that runs front to back; hinge at the back edge."""
    hinge = empty(root, (0, d / 2, h)); L = empty(hinge, (0, -d / 2, 0))
    c = Vector((0, .1))
    sc = lambda p, k: tuple(c + (Vector(p) - c) * k)
    n = len(profile) - 1
    for i in range(n):
        a, b = Vector(profile[i]), Vector(profile[i + 1]); u = (b - a).normalized() * gap
        q = [tuple(a + u), tuple(b - u), sc(tuple(b - u), .86), sc(tuple(a + u), .86)]
        extrude_yz(q, -w / 2 + .1, w / 2 - .1, panel, L, bevel=.018)
    # end walls, recessed, then the heavy arched bands
    for s in (-1, 1):
        extrude_yz([sc(p, .95) for p in profile], s * (w / 2 - .02), s * (w / 2 - .1), panel, L, bevel=.015)
        out = [sc(p, 1 + grow) for p in profile]; inn = [sc(p, .74) for p in profile]
        out[0] = (out[0][0], 0); out[-1] = (out[-1][0], 0); inn[0] = (inn[0][0], 0); inn[-1] = (inn[-1][0], 0)
        for i in range(n): pass
        extrude_yz(out + inn[::-1], s * (w / 2 + .05), s * (w / 2 + .05 - band), frame, L, bevel=.04)
        box(s * (w / 2 - .02), 0, .08, .15, d - .05, .16, frame, L, bevel=.035)
        nn = len(out)
        for i in (1, nn // 2, nn - 2) if nn > 4 else (1, 2):
            p = Vector(sc(profile[i], 1 + grow)); dome(s * (w / 2 + .05 - band / 2), p.x, p.y, .055, rivet, L).rotation_euler = (math.atan2(p.x, p.y - .1) * -1 + math.pi / 2, 0, 0)
    for sy in (-1, 1): box(0, sy * (d / 2 - .01), .08, w - .1, .17, .17, frame, L, bevel=.035)
    if mid:
        out = [sc(p, 1 + grow * .8) for p in profile]; inn = [sc(p, .9) for p in profile]
        extrude_yz(out + inn[::-1], -mid / 2, mid / 2, frame, L, bevel=.03)
    return hinge, L

def lock(plate, gemm, trim, halo, y=-D / 2 - .1, z=H - .06, r=.36, n=6, shape='hex'):
    """The seal: a turning ring over a plate; it splits into two halves and shards when it breaks."""
    g = empty(root, (0, y, z)); turn = empty(g)
    A = []
    for s in (-1, 1):
        h = empty(turn)
        pts = [(x, zz) for x, zz in ngon(n, r, math.pi / 2 if n % 2 == 0 else math.pi / 2)]
        half = [p for p in pts if p[0] * s >= -1e-6]
        half.sort(key=lambda p: -p[1])
        extrude_xz(half, -.02, .1, plate, h, bevel=.03)
        inner = [(x * .72, zz * .72) for x, zz in half]
        extrude_xz(inner, -.06, 0, trim, h, bevel=.02)
        A.append((h, s))
    st = gem(r * .47, .13, 6 if shape != 'star' else 8, gemm, turn, (0, -.07, 0), rot=math.pi / 2, sz=1.18)
    shards = []
    for i in range(7):
        a = i * 2 * math.pi / 7 + .4; q = gem(.07 + .035 * (i % 3), .05, 4, gemm, g, (0, -.1, 0), rot=.4 * i); q.hide_render = True; shards.append((q, a, .8 + .5 * ((i * 37) % 10) / 10))
    ln = bpy.data.lights.new('lk', 'POINT'); ln.color = hexc(halo)[:3]; ln.energy = 6; ln.shadow_soft_size = .1
    lo = bpy.data.objects.new('lk', ln); S.collection.objects.link(lo); lo.parent = g; lo.location = (0, -.45, 0)
    def pose(f):
        turn.rotation_euler = (0, math.radians(-120) * ease(f / 5), 0); push = .05 * math.sin(math.pi * min(1, f / 5)); turn.location = (0, push, 0)
        ln.energy = 6 + 7 * f if f <= 6 else max(0, 60 - 14 * (f - 6))
        k = f - 6
        for h, s in A:
            if k < 0: h.location = (0, 0, 0); h.rotation_euler = (0, 0, 0); h.scale = (1, 1, 1); continue
            t = (k + .6) / 5
            # the turn is -120 deg, so undo it for the flight direction
            dx, dz = s * 1.25 * t, .95 * t - 1.9 * t * t; a = math.radians(120)
            h.location = (dx * math.cos(a) + dz * math.sin(a), -.8 * t, -dx * math.sin(a) + dz * math.cos(a)); h.rotation_euler = (1.8 * t, s * 3.4 * t, s * 1.6 * t)
            kk = max(.001, 1 - max(0, t - .4) * 2.0); h.scale = (kk,) * 3
        st.hide_render = k >= 0
        for q, a, v in shards:
            q.hide_render = k < 0 or k > 5
            if k >= 0: t = (k + .7) / 5; q.location = (math.cos(a) * v * 1.25 * t, -.1 - .9 * t, math.sin(a) * v * 1.35 * t - 1.0 * t * t); q.rotation_euler = (3 * t * v, 4 * t, 2 * t); q.scale = (max(.001, 1 - .16 * k),) * 3
    ANIM.append(pose); return g, turn

def open_lid(hinge, glow, top=108):
    def pose(f):
        rattle = {5: 1.2, 6: 4.5}.get(f, 0); t = (f - 6) / 8
        a = rattle if f <= 6 else 4.5 + (top - 4.5) * back(t, 1.1) if t < 1 else top + [0, -2.4, -.8, 0][min(3, f - 14)]
        hinge.rotation_euler = (math.radians(-a), 0, 0)
        glow(0 if f < 4 else (f - 3) * .14 if f < 7 else min(1, .42 + (f - 6) * .11))
    ANIM.append(pose)

# ------------------------------------------------------------------ tiers
def arc(n, d=D, hh=.78, rise=.16):
    pts = [(-d / 2, 0), (-d / 2, rise)]
    for i in range(1, n): a = math.pi * i / n; pts.append((-d / 2 * math.cos(a), rise + (hh - rise) * math.sin(a) ** .85))
    return pts + [(d / 2, rise), (d / 2, 0)]

if TIER == 'victory':
    steel = paint('steel', '#7fa6d2', '#22406a', '#f2fbff', .3, .3)
    wood = paint('wood', '#b8683a', '#45200f', '#ffc896', .5, 0, grain=1, edge_amt=.7)
    copper = paint('copper', '#ff8a44', '#8a3010', '#ffe6cf', .28, .25)
    ice = crystal('ice', '#0560b4', '#12a8f0', '#c8f6ff', .55)
    chest_body(steel, wood, steel, copper, planks=3, post=.36)
    hinge, L = lid_from(arc(6), steel, wood, copper, band=.36)
    lock(steel, ice, copper, '#62d8ff', r=.4)
    open_lid(hinge, interior('#5fd2ff', '#ffffff'))
elif TIER == 'epic':
    dark = paint('dark', '#7c7ec4', '#24234e', '#e9e2ff', .28, .35)
    slab = paint('slab', '#5a3cae', '#1b1242', '#a892f0', .62, .05, edge_amt=.7, spec=.2)
    trimm = paint('trimm', '#aeb8e4', '#3a4078', '#ffffff', .24, .35)
    vio = crystal('vio', '#4708b0', '#9a2cff', '#e8b8ff', .5)
    prof = [(-D / 2, 0), (-D / 2, .2), (-D / 2 + .3, .62), (0, .8), (D / 2 - .3, .62), (D / 2, .2), (D / 2, 0)]
    chest_body(dark, slab, trimm, vio, planks=2, post=.34)
    hinge, L = lid_from(prof, dark, slab, vio, band=.36, mid=.0, grow=.09)
    # violet inlay: gems set along the lid and the front, shards that grow out of the corners
    for s in (-1, 1):
        gem(.17, .08, 4, vio, root, (s * .62, -D / 2 - .01, .47), rot=0, sz=1.35)
        g = gem(.15, .07, 4, vio, L, (s * .42, -D / 2 + .1, .44), sz=1.2); g.rotation_euler = (math.radians(-36), 0, 0)
        for dx, hgt, rad, ang in ((0, .62, .13, 24), (-.2, .4, .1, 6), (.17, .36, .09, 46)):
            shard(hgt, rad, vio, L, (s * (W / 2 - .14 + dx * .6), -.12 + dx * .8, .62 - abs(dx) * .5), (0, math.radians(s * ang), 0))
        shard(.4, .11, vio, root, (s * (W / 2 + .08), -D / 2 + .02, .12), (math.radians(28), math.radians(s * 52), 0))
    crest = shard(.62, .15, vio, L, (0, -.02, .74)); crest.scale = (1, .8, 1)
    lock(trimm, vio, dark, '#c070ff', r=.42, n=8)
    open_lid(hinge, interior('#b768ff', '#ffffff'))
elif TIER == 'free':
    w = 2.1; d = 1.42; h = .98
    fr = paint('fr', '#a9d3ee', '#35608c', '#ffffff', .32, .3)
    pn = paint('pn', '#3f86bd', '#153a62', '#a8e4ff', .45, .1, grain=1, edge_amt=.5)
    snow = paint('snow', '#bdd6ee', '#4a80c0', '#f4fbff', .9, 0, edge_amt=.12, spec=.1)
    ice = crystal('ice2', '#0a7cc8', '#35ccff', '#dffaff', .55)
    chest_body(fr, pn, fr, snow, planks=3, post=.26, w=w, d=d, h=h)
    pr_h = .62; pr = arc(6, d, pr_h, .16)
    hinge, L = lid_from(pr, fr, pn, snow, w=w, d=d, h=h, band=.26)
    # a cap of snow with drips over the front, icicles under the rim
    def drape(x0, x1, front, back, thick, seed, nx=64, ny=34):
        """Snow lying on the lid: a height field over the barrel with a wavy front edge that rolls over and drips."""
        v = []; f = []
        def edge(x): return front + math.radians(8 * math.sin(x * 5.1 + seed) + 6 * math.sin(x * 11.3 + seed * 2.3) + 3 * math.sin(x * 19 + seed))
        for i in range(nx + 1):
            u = i / nx; x = x0 + (x1 - x0) * u; e0 = edge(x); side = min(u, 1 - u) * (x1 - x0)
            e0 += math.radians(26) * max(0, 1 - side / .22) ** 2      # the drift rounds off towards its ends
            for j in range(ny + 1):
                w_ = j / ny; a_ = e0 + (back - e0) * w_; arc_d = min((a_ - e0) * d / 2, (back - a_) * d / 2, side)
                lip = min(1, max(0, arc_d) / .13); h_ = thick * math.sqrt(max(0, 1 - (1 - lip) ** 2)) * (1 + .16 * math.sin(x * 4.3 + seed) + .1 * math.sin(x * 9 + a_ * 3)) - .02
                y = -d / 2 * math.cos(a_); z = .16 + (pr_h - .16) * math.sin(a_) ** .85; n_ = Vector((0, y / (d / 2) ** 2, (z - .1) / (pr_h - .1) ** 2)).normalized()
                v.append((x, y + n_.y * h_, z + n_.z * h_))
        for i in range(nx):
            for j in range(ny): q = i * (ny + 1) + j; f.append((q, q + 1, q + ny + 2, q + ny + 1))
        mesh(v, f, snow, L, bevel=0, outline=0); return edge
    drape(-w / 2 + .2, w / 2 - .2, math.radians(42), math.radians(150), .13, 1.2)
    for s_ in (-1, 1): drape(s_ * (w / 2 - .08) - .17, s_ * (w / 2 - .08) + .17, math.radians(58), math.radians(140), .2, 3 + s_)
    for sx in (-1, 1): box(sx * (w / 2 - .06), -d / 2 + .0, .2, .34, .3, .07, snow, root, bevel=.035)      # snow on the front feet
    for i, (x, l) in enumerate(((-.8, .3), (-.62, .2), (-.42, .34), (.44, .24), (.6, .36), (.8, .22))):
        shard(l, .05, ice, L, (x, -d / 2 - .06, .02), (math.pi, 0, 0), n=5, waist=.3, outline=INK * .7)
    lock(fr, ice, pn, '#9ff0ff', y=-d / 2 - .1, z=h - .08, r=.36, n=6)
    open_lid(hinge, interior('#8fe8ff', '#ffffff', w - .3, d - .3, h - .1))
else:  # vault
    root.rotation_euler = (0, 0, math.radians(-14))
    st = paint('vst', '#7fa2cc', '#1b2e50', '#e6f8ff', .28, .35)
    dk = paint('vdk', '#3c5784', '#101b32', '#9fd0f4', .32, .3)
    cy = crystal('vcy', '#052f70', '#0888dc', '#6fdcff', .34, .74)
    cr = crystal('vcr', '#520320', '#d80f3c', '#ff7c9c', .36, .74)
    cys = crystal('vcys', '#063c88', '#0c9cec', '#8ce6ff', .4)
    crs = crystal('vcrs', '#66041f', '#e4123f', '#ff90aa', .4)
    lc = light_mat('lc', '#36e6ff', 3.2); lr = light_mat('lr', '#ff2f5f', 3.0)
    def octa(r0, r1, z0, z1, mat, par, n=8, **k):
        o_ = math.pi / n; v = [(math.cos(o_ + i * 2 * math.pi / n) * r0, math.sin(o_ + i * 2 * math.pi / n) * r0, z0) for i in range(n)] + [(math.cos(o_ + i * 2 * math.pi / n) * r1, math.sin(o_ + i * 2 * math.pi / n) * r1, z1) for i in range(n)]
        return mesh(v, [tuple(range(n)), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)], mat, par, **k)
    octa(1.12, 1.02, -.12, .12, st, root, bevel=.04); octa(.99, .99, .12, .17, lr, root, bevel=0, outline=0)
    octa(.98, .84, .17, .38, dk, root, bevel=.04); octa(.8, .8, .38, .43, lc, root, bevel=0, outline=0); octa(.84, .74, .43, .56, st, root, bevel=.035)
    for i in range(8):
        a = i * math.pi / 4 + math.pi / 8 - math.pi / 8
        if i % 2 == 0: b = box(math.cos(a) * 1.0, math.sin(a) * 1.0, .1, .34, .26, .42, st, root, taper=1.15, bevel=.05); b.rotation_euler = (0, 0, a)
    for a in (-2.2, -.94): gem(.13, .07, 6, crs if a < -1.5 else cys, root, (math.cos(a) * 1.07, math.sin(a) * 1.05, .14)).rotation_euler = (0, 0, a + math.pi / 2)
    # petals of crystal around the core
    petals = []
    for i in range(6):
        a = i * math.pi / 3 + math.pi / 6 * 0 - math.pi / 2; e = empty(root, (math.cos(a) * .5, math.sin(a) * .5, .5)); e.rotation_euler = (0, 0, a)
        t = empty(e); big = i % 2 == 0
        s = shard(1.72 if big else 1.42, .36 if big else .31, cy if big else cr, t, (0, 0, 0), n=6, waist=.6); s.rotation_euler = (0, math.radians(-7), .3); s.scale = (.62, 1.1, 1)
        rib = box(.17, 0, .22, .14, .34, .5, st, t, bevel=.04); rib.rotation_euler = (0, math.radians(-7), 0)
        petals.append((t, i))
    # the heart, an aurora flame seen through the crystal
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=.34); core = bpy.context.object; core.scale = (1, 1, 1.7); core.location = (0, 0, 1.16); core.parent = root; core.data.materials.append(light_mat('core', '#ffffff', 1))
    ce = MATS['core'].node_tree.nodes['E']; cn = MATS['core'].node_tree
    tc_ = cn.nodes.new('ShaderNodeTexCoord'); sx_ = cn.nodes.new('ShaderNodeSeparateXYZ'); rp = cn.nodes.new('ShaderNodeValToRGB'); mr_ = cn.nodes.new('ShaderNodeMapRange')
    mr_.inputs[1].default_value = -.34; mr_.inputs[2].default_value = .34; cn.links.new(tc_.outputs['Object'], sx_.inputs[0]); cn.links.new(sx_.outputs[2], mr_.inputs[0]); cn.links.new(mr_.outputs[0], rp.inputs[0])
    re_ = rp.color_ramp.elements; re_[0].color = hexc('#ff1f52'); re_[1].color = hexc('#36e6ff'); k_ = re_.new(.5); k_.color = hexc('#fff2f8'); cn.links.new(rp.outputs[0], ce.inputs[0])
    pl = []
    for col, x in (('#ff2f5f', -.26), ('#36e6ff', .26)):
        ld = bpy.data.lights.new('c', 'POINT'); ld.color = hexc(col)[:3]; ld.energy = 50; ld.shadow_soft_size = .3; lo = bpy.data.objects.new('c', ld); S.collection.objects.link(lo); lo.parent = root; lo.location = (x * 2.4, -.95, 1.3); pl.append(ld)
    # crown spire and two floating rings
    crown = empty(root, (0, 0, 2.32)); s = shard(.62, .2, cys, crown, (0, 0, .1), n=6, waist=.45); s2 = shard(.3, .2, crs, crown, (0, 0, .13), (math.pi, 0, 0), n=6, waist=.3)
    octa(.27, .27, .06, .16, st, crown, n=6, bevel=.03)
    R = []
    for rr, z, tilt, ax, m1, m2 in ((1.26, 1.3, 20, .3, st, lc), (1.1, 1.66, -26, -.5, st, lr)):
        e = empty(root, (0, 0, z)); sp = empty(e); ring(rr, .15, .1, m1, sp); ring(rr + .012, .035, .02, m2, sp, outline=0)
        for j in range(4):
            a = j * math.pi / 2 + ax; q = gem(.12, .08, 4, cys if m2 is lc else crs, sp, (math.cos(a) * (rr + .03), math.sin(a) * (rr + .03), 0), sz=1.35); q.rotation_euler = (0, 0, a + math.pi / 2)
        R.append((e, sp, tilt, z, ax))
    orb = [(shard(.3 + .1 * (i % 2), .07, cys if i % 2 else crs, root, (0, 0, 0)), i) for i in range(5)]
    def pose(f):
        t = f / (N - 1); u = ease((f - 5) / 9); b = back((f - 6) / 9, 1.0) if f > 6 else 0
        for p, i in petals: p.rotation_euler = (0, math.radians((3 if f in (5, 6) else 0) + 56 * b), 0); p.location = (.1 * b, 0, -.06 * b)
        crown.location = (0, 0, 2.32 + .05 * math.sin(f) * (f < 6) + .42 * b); crown.rotation_euler = (0, 0, 3 * t); crown.scale = (1, 1, 1)
        for e, sp, tilt, z, ax in R:
            s = 1 if tilt > 0 else -1; e.rotation_euler = (math.radians(tilt * (1 - u)), math.radians(9 * s * (1 - u)), 0); sp.rotation_euler = (0, 0, s * (f * .16 + 1.6 * ease(f / 8) + 1.2 * u)); e.location = (0, 0, z + (.55 if s < 0 else -.62) * u); k = 1 + .1 * u; e.scale = (k, k, k)
        ce.inputs[1].default_value = 1.05 + f * .03 + .3 * u; core.scale = (1 + .12 * u, 1 + .12 * u, 1.7 + .55 * u)
        for l_ in pl: l_.energy = 34 + 3 * f + 60 * u
        for o, i in orb:
            a = i * 2 * math.pi / 5 + .5 + t * 1.5; rr = 1.28 + .1 * u; o.location = (math.cos(a) * rr, math.sin(a) * rr * .9, .55 + .33 * i + .1 * math.sin(i * 2 + 5 * t)); o.rotation_euler = (.3 * i, .4, a)
    ANIM.append(pose)

# ------------------------------------------------------------------ camera, light, render
TV = TIER == 'vault'
tgt = empty(None, (0, 0, 1.42 if TV else 1.28))
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); S.collection.objects.link(cam); S.camera = cam
cam.data.lens = 85; dist = 11.2 if TV else 10.7; el = math.radians(13 if TV else 19)
cam.location = (0, -dist * math.cos(el), tgt.location.z + dist * math.sin(el)); c = cam.constraints.new('TRACK_TO'); c.target = tgt; c.track_axis = 'TRACK_NEGATIVE_Z'; c.up_axis = 'UP_Y'
cam.data.sensor_width = 36
def area(loc, e, col, size, look=(0, 0, .8)):
    ld = bpy.data.lights.new('a', 'AREA'); ld.energy = e; ld.color = hexc(col)[:3]; ld.size = size; o = bpy.data.objects.new('a', ld); S.collection.objects.link(o); o.location = loc
    o.rotation_euler = (Vector(look) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
area((-3.6, -5.0, 5.4), 1500, '#fff0de', 2.2)          # warm key, upper left
area((5.0, .2, 3.0), 620, '#5fd4ff', 1.6)             # glacier rim, right
area((-4.5, 2.6, 2.4), 200, '#7fb4ff', 1.6)           # cool kicker, left back
area((2.6, -6.5, 1.6), 420, '#bcd6ff', 4)              # soft front fill
world = bpy.data.worlds.new('w'); S.world = world; world.use_nodes = True; bg = world.node_tree.nodes['Background']; bg.inputs[0].default_value = hexc('#5a7cae'); bg.inputs[1].default_value = .85

S.render.engine = 'CYCLES'; S.cycles.device = 'CPU'; S.cycles.use_denoising = True; S.cycles.max_bounces = 4; S.cycles.diffuse_bounces = 2; S.cycles.glossy_bounces = 2; S.cycles.transparent_max_bounces = 24; S.cycles.caustics_reflective = False
S.cycles.use_adaptive_sampling = True; S.cycles.adaptive_threshold = .04
S.render.film_transparent = True; S.render.threads_mode = 'FIXED'; S.render.threads = 2; S.render.use_persistent_data = True
S.view_settings.view_transform = 'Standard'; S.view_settings.look = 'None'; S.view_settings.exposure = 0; S.view_settings.gamma = 1
S.render.image_settings.file_format = 'PNG'; S.render.image_settings.color_mode = 'RGBA'

def shot(f, size, samples, name):
    for a in ANIM: a(f)
    S.render.resolution_x = S.render.resolution_y = size; S.cycles.samples = samples; S.render.filepath = os.path.join(OUT, name)
    bpy.context.view_layer.update(); bpy.ops.render.render(write_still=True)

if MODE == 'still': shot(0, REST[0] if REST else 760, REST[1] if len(REST) > 1 else 72, 'still.png')
elif MODE == 'frame': shot(REST[0], REST[1] if len(REST) > 1 else 320, REST[2] if len(REST) > 2 else 24, f't{REST[0]:02d}.png')
else:
    for f in REST[2:] or [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16]: shot(f, REST[0], REST[1], f'f{f:02d}.png')
