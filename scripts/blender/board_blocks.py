"""Ironvale board set, rendered in Cycles: four element gem blocks (rest + charged), sockets, stone, specials, thorn ring,
tumbling shards and the forged tray frame. Every sprite is an orthographic, slightly tilted view on a transparent film.

  render.sh scripts/blender/board_blocks.py OUTDIR [group ...]     groups: blocks sockets stone special thorn shards frame sweep
Then pack with scripts/blender/board_pack.py (plain Python + Pillow).
"""
import bpy, bmesh, math, os, random, sys, time
from mathutils import Vector, Matrix

OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/board'
GROUPS = sys.argv[2:] or ['blocks', 'sockets', 'stone', 'special', 'thorn', 'shards', 'frame', 'sweep']
os.makedirs(OUT, exist_ok=True)
TILT = math.radians(15)
ELS = [int(c) for c in os.environ.get('ELS', '1234')]   # element subset for quick re-renders


def srgb(hexs, a=1.0):
    h = hexs.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c) + (a,)


# ------------------------------------------------------------------ scene
def reset(res=256, ortho=2.0, samples=72, tilt=TILT, cz=0.0, cy=0.0, key=1.0):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.samples = samples
    s.cycles.use_denoising = True; s.cycles.max_bounces = 6; s.cycles.transparent_max_bounces = 6
    s.cycles.caustics_reflective = s.cycles.caustics_refractive = False
    s.render.resolution_x = s.render.resolution_y = res; s.render.film_transparent = True
    s.render.threads_mode = 'FIXED'; s.render.threads = 2
    s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGBA'
    s.view_settings.view_transform = 'Standard'; s.view_settings.look = 'None'
    s.render.filter_size = 1.2
    w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = srgb('#3a5270'); w.node_tree.nodes['Background'].inputs[1].default_value = .55
    # the camera looks down with a small tilt, so every block shows its lit top and a sliver of front wall
    cam = bpy.data.cameras.new('cam'); cam.type = 'ORTHO'; cam.ortho_scale = ortho
    co = bpy.data.objects.new('cam', cam); s.collection.objects.link(co); s.camera = co
    d = Vector((0, -math.sin(tilt), math.cos(tilt))) * 12
    co.location = Vector((0, cy, cz)) + d; co.rotation_euler = (tilt, 0, 0)
    area((-3.2, 3.4, 4.6), 260 * key, '#fff0dc', 2.4)      # warm key, upper left
    area((3.8, 1.2, 2.8), 130 * key, '#8fe4ff', 1.8)       # glacier rim, right
    area((0.4, -5.2, 2.2), 46 * key, '#9cc4ff', 3.4)       # low front fill
    strip((-1.0, 1.9, 5.2), 90 * key, '#ffffff', 2.6, .5)  # window strip: the crisp glass highlight
    return s


def aim(o, tgt=(0, 0, .2)):
    o.rotation_euler = (Vector(tgt) - o.location).to_track_quat('-Z', 'Y').to_euler()


def area(loc, e, col, size):
    L = bpy.data.lights.new('a', 'AREA'); L.energy = e; L.color = srgb(col)[:3]; L.size = size
    o = bpy.data.objects.new('a', L); bpy.context.scene.collection.objects.link(o); o.location = loc; aim(o); return o


def strip(loc, e, col, sx, sy):
    o = area(loc, e, col, sx); o.data.shape = 'RECTANGLE'; o.data.size_y = sy; return o


def shot(name):
    s = bpy.context.scene; s.render.filepath = os.path.join(OUT, name + '.png'); t = time.time()
    bpy.ops.render.render(write_still=True); print(f'{name} {time.time() - t:.1f}s', flush=True)


# ------------------------------------------------------------------ geometry
def link(me, mat=None, smooth=False):
    o = bpy.data.objects.new(me.name, me); bpy.context.scene.collection.objects.link(o)
    if mat: me.materials.append(mat)
    for p in me.polygons: p.use_smooth = smooth
    return o


def rrect(hx, hy, r, seg):
    """rounded rectangle loop, seg steps per corner (seg 1 = cut corner)"""
    pts = []
    for cx, cy, a0 in ((hx - r, hy - r, 0), (-hx + r, hy - r, 90), (-hx + r, -hy + r, 180), (hx - r, -hy + r, 270)):
        for k in range(seg + 1):
            a = math.radians(a0 + 90 * k / seg); pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def loft(loops, cap=True, name='m'):
    """loops: [(z, [(x, y) ...])] with equal counts"""
    bm = bmesh.new(); rings = [[bm.verts.new((x, y, z)) for x, y in pts] for z, pts in loops]
    n = len(rings[0])
    for a, b in zip(rings, rings[1:]):
        for i in range(n): bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    if cap: bm.faces.new(rings[-1])
    bm.normal_update(); me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); return me


def bevel(o, w, seg=3):
    m = o.modifiers.new('b', 'BEVEL'); m.width = w; m.segments = seg; m.limit_method = 'ANGLE'; m.angle_limit = math.radians(30); return m


def curve(polys, z, ext, bev, mat, scale=1.0, off=(0, 0), res=2):
    """filled 2D outline(s) as a bevelled plate; polys in glyph space (32 grid, y down)"""
    cu = bpy.data.curves.new('g', 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'
    cu.extrude = ext; cu.bevel_depth = bev; cu.bevel_resolution = res; cu.offset = -bev
    for pts in polys:
        sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1); sp.use_cyclic_u = True
        for p, (x, y) in zip(sp.points, pts): p.co = ((x - 16) / 16 * scale + off[0], (16 - y) / 16 * scale + off[1], 0, 1)
    cu.materials.append(mat)
    o = bpy.data.objects.new('g', cu); bpy.context.scene.collection.objects.link(o); o.location.z = z + ext + bev; return o


def bez(p0, *segs, n=10):
    out = [p0]; p = p0
    for c1, c2, q in segs:
        for k in range(1, n + 1):
            t = k / n; u = 1 - t
            out.append(tuple(u ** 3 * p[i] + 3 * u * u * t * c1[i] + 3 * u * t * t * c2[i] + t ** 3 * q[i] for i in (0, 1)))
        p = q
    return out


def bar(x0, y0, x1, y1, w, rot=0):
    dx, dy = x1 - x0, y1 - y0; L = math.hypot(dx, dy); nx, ny = -dy / L * w / 2, dx / L * w / 2; ex, ey = dx / L * w * .3, dy / L * w * .3
    pts = [(x0 + nx, y0 + ny), (x0 - ex, y0 - ey), (x0 - nx, y0 - ny), (x1 - nx, y1 - ny), (x1 + ex, y1 + ey), (x1 + nx, y1 + ny)]
    a = math.radians(rot); c, s = math.cos(a), math.sin(a)
    return [((x - 16) * c - (y - 16) * s + 16, (x - 16) * s + (y - 16) * c + 16) for x, y in pts]


def snow(w=3.4):
    out = []
    for r in (0, 60, 120, 180, 240, 300):
        out += [bar(16, 16, 16, 3.4, w, r), bar(16, 10.4, 11.9, 6.3, w * .82, r), bar(16, 10.4, 20.1, 6.3, w * .82, r)]
    return out


GLYPH = {
    1: [[p] for p in snow()],
    2: [[bez((17.2, 2.2), ((18.2, 7), (26.4, 11), (26.4, 19)), ((26.4, 25), (21.8, 29.6), (16, 29.6)), ((10.2, 29.6), (5.6, 25), (5.6, 19)),
             ((5.6, 15), (7.6, 12.2), (9.6, 10)), ((10, 12.4), (10.8, 13.8), (12.4, 14.8)), ((11.8, 10), (13.4, 5.6), (17.2, 2.2)))[:-1],
         bez((16.8, 15.6), ((17.4, 18), (20.4, 19.4), (20.4, 22.6)), ((20.4, 25), (18.4, 26.4), (16, 26.4)), ((13.6, 26.4), (11.6, 25), (11.6, 22.6)),
             ((11.6, 20.6), (12.6, 19.4), (13.6, 18.6)), ((13.9, 19.4), (14.4, 20), (15.2, 20.4)), ((15, 18.6), (15.6, 16.8), (16.8, 15.6)))[:-1]]],
    3: [[[(20, 1.8), (5, 18.4), (13.4, 18.4), (10.6, 30.4), (27, 12.6), (18.2, 12.6)]]],
    4: [[bez((16, 2), ((16, 2), (27.6, 6.4), (27.6, 6.4)), ((27.6, 9), (27.6, 12), (27.6, 15.2)), ((27.6, 22.6), (22.8, 27.8), (16, 30.2)),
             ((9.2, 27.8), (4.4, 22.6), (4.4, 15.2)), ((4.4, 12), (4.4, 9), (4.4, 6.4)))[:-1],
         [(16, 7.2), (9, 9.8), (9, 15.2), (10.2, 19.6), (16, 24.8), (21.8, 19.6), (23, 15.2), (23, 9.8)]],
        [[(16, 9.8), (20.8, 11.8), (20.4, 16.6), (16, 21.6), (11.6, 16.6), (11.2, 11.8)]]],
}


# ------------------------------------------------------------------ materials
def nodes(name):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; return m, nt, nt.nodes['Principled BSDF']


def N(nt, t, **kw):
    n = nt.nodes.new(t)
    for k, v in kw.items(): setattr(n, k, v)
    return n


def ramp(nt, stops, fac=None, mode='LINEAR'):
    r = N(nt, 'ShaderNodeValToRGB'); r.color_ramp.interpolation = mode; e = r.color_ramp.elements
    while len(e) < len(stops): e.new(.5)
    for el, (p, c) in zip(e, stops): el.position = p; el.color = c if len(c) == 4 else (*c, 1)
    if fac is not None: nt.links.new(fac, r.inputs[0])
    return r


def math_(nt, op, a, b=None, clamp=False):
    n = N(nt, 'ShaderNodeMath', operation=op, use_clamp=clamp)
    for i, v in enumerate((a, b)):
        if v is None: continue
        if isinstance(v, (int, float)): n.inputs[i].default_value = v
        else: nt.links.new(v, n.inputs[i])
    return n.outputs[0]


def mix(nt, fac, a, b, blend='MIX'):
    n = N(nt, 'ShaderNodeMix', data_type='RGBA', blend_type=blend)
    for s, v in ((n.inputs[0], fac), (n.inputs[6], a), (n.inputs[7], b)):
        if isinstance(v, (int, float)): s.default_value = v
        elif isinstance(v, tuple): s.default_value = v
        else: nt.links.new(v, s)
    return n.outputs[2]


def steel(name='steel', col='#4b5c72', rough=.34, metal=.9, scratch=True):
    m, nt, p = nodes(name)
    tc = N(nt, 'ShaderNodeTexCoord'); no = N(nt, 'ShaderNodeTexNoise'); no.inputs['Scale'].default_value = 5; no.inputs['Detail'].default_value = 6
    nt.links.new(tc.outputs['Object'], no.inputs['Vector'])
    c = srgb(col); r = ramp(nt, [(.3, tuple(x * .62 for x in c[:3])), (.7, tuple(min(1, x * 1.35) for x in c[:3]))], no.outputs['Fac'])
    nt.links.new(r.outputs[0], p.inputs['Base Color']); p.inputs['Metallic'].default_value = metal; p.inputs['Roughness'].default_value = rough
    if scratch:
        b = N(nt, 'ShaderNodeBump'); b.inputs['Strength'].default_value = .16; b.inputs['Distance'].default_value = .02
        nt.links.new(no.outputs['Fac'], b.inputs['Height']); nt.links.new(b.outputs[0], p.inputs['Normal'])
    return m


def flat(name, col, rough=.5, metal=0.0, emit=0.0, ecol=None, coat=0.0):
    m, nt, p = nodes(name); p.inputs['Base Color'].default_value = srgb(col); p.inputs['Roughness'].default_value = rough; p.inputs['Metallic'].default_value = metal
    p.inputs['Coat Weight'].default_value = coat; p.inputs['Coat Roughness'].default_value = .04
    if emit: p.inputs['Emission Color'].default_value = srgb(ecol or col); p.inputs['Emission Strength'].default_value = emit
    return m


# element -> core (centre), body, deep (edge) and the lit vein colour
EL = {
    1: dict(core='#8ef6ff', mid='#36e0fb', body='#10b2e6', deep='#0668a8', vein='#e6fdff', sig='#ffffff', bed='#05405f', emit=.60),
    2: dict(core='#ffa03a', mid='#ff4f1c', body='#ea1d1a', deep='#8a0614', vein='#ffa03c', sig='#fff1df', bed='#4a0208', emit=.66),
    3: dict(core='#ffd75e', mid='#ffb01c', body='#fb8b06', deep='#ad4700', vein='#fff0b8', sig='#fffaf0', bed='#5a2300', emit=.62),
    4: dict(core='#6f9dff', mid='#2f5fff', body='#1a3aee', deep='#0a1488', vein='#8fb8ff', sig='#eaf2ff', bed='#060d52', emit=.60),
}


def gem_mat(el, hot=0.0, scale=1.0):
    """hand-painted glass: a radial glow (hot core to deep edge) in both colour and emission, inner structure per element, wet coat"""
    e = EL[el]; m, nt, p = nodes(f'gem{el}')
    tc = N(nt, 'ShaderNodeTexCoord'); mp = N(nt, 'ShaderNodeMapping'); mp.inputs['Scale'].default_value = (scale,) * 3
    nt.links.new(tc.outputs['Object'], mp.inputs['Vector']); vec = mp.outputs[0]
    sep = N(nt, 'ShaderNodeSeparateXYZ'); nt.links.new(vec, sep.inputs[0])
    x, y = sep.outputs[0], sep.outputs[1]
    yy = math_(nt, 'ADD', y, .16)  # the glow sits low, as if lit from inside the setting
    rad = math_(nt, 'SQRT', math_(nt, 'ADD', math_(nt, 'MULTIPLY', x, x), math_(nt, 'MULTIPLY', yy, yy)))
    if el == 2:
        no = N(nt, 'ShaderNodeTexNoise'); no.inputs['Scale'].default_value = 1.5; no.inputs['Detail'].default_value = 2; no.inputs['Distortion'].default_value = .8
        nt.links.new(vec, no.inputs['Vector']); rad = math_(nt, 'ADD', rad, math_(nt, 'MULTIPLY', math_(nt, 'SUBTRACT', no.outputs['Fac'], .5), .7))
    base = ramp(nt, [(0.0 + hot * .12, srgb(e['core'])), (.34 + hot * .2, srgb(e['mid'])), (.66 + hot * .16, srgb(e['body'])), (1.0, srgb(e['body'] if hot else e['deep']))], rad)
    col = base.outputs[0]
    if el == 1:   # ice: fracture planes
        vo = N(nt, 'ShaderNodeTexVoronoi', feature='DISTANCE_TO_EDGE'); vo.inputs['Scale'].default_value = 1.7; nt.links.new(vec, vo.inputs['Vector'])
        k = ramp(nt, [(0, (.8, .8, .8)), (.022, (.25, .25, .25)), (.07, (0, 0, 0))], vo.outputs['Distance'])
        away = ramp(nt, [(.45, (0, 0, 0)), (.8, (1, 1, 1))], rad)   # the fractures stay clear of the sigil
        col = mix(nt, math_(nt, 'MULTIPLY', k.outputs[0], away.outputs[0]), col, srgb(e['vein']))
    elif el == 2:  # molten veins
        no2 = N(nt, 'ShaderNodeTexNoise'); no2.inputs['Scale'].default_value = 1.15; no2.inputs['Detail'].default_value = 1.5; no2.inputs['Distortion'].default_value = 1.2
        nt.links.new(vec, no2.inputs['Vector'])
        k = ramp(nt, [(.475, (0, 0, 0)), (.5, (.7, .7, .7)), (.525, (0, 0, 0))], no2.outputs['Fac'])
        col = mix(nt, k.outputs[0], col, srgb(e['vein']))
    elif el == 3:  # charge streaks
        wv = N(nt, 'ShaderNodeTexWave', wave_type='BANDS', bands_direction='DIAGONAL'); wv.inputs['Scale'].default_value = .9; wv.inputs['Distortion'].default_value = 5; wv.inputs['Detail'].default_value = 1.5
        nt.links.new(vec, wv.inputs['Vector'])
        k = ramp(nt, [(.955, (0, 0, 0)), (.995, (.6, .6, .6))], wv.outputs['Fac'])
        away = ramp(nt, [(.5, (0, 0, 0)), (.85, (1, 1, 1))], rad)
        col = mix(nt, math_(nt, 'MULTIPLY', k.outputs[0], away.outputs[0]), col, srgb(e['vein']))
    else:          # tempered plate: concentric pressure lines
        k = ramp(nt, [(.40, (0, 0, 0)), (.43, (.32, .32, .32)), (.46, (0, 0, 0)), (.86, (0, 0, 0)), (.9, (.26, .26, .26)), (.94, (0, 0, 0))], rad)
        col = mix(nt, k.outputs[0], col, srgb(e['vein']))
    nt.links.new(col, p.inputs['Base Color']); nt.links.new(col, p.inputs['Emission Color'])
    p.inputs['Emission Strength'].default_value = e['emit'] * (1 + 1.0 * hot)
    p.inputs['Roughness'].default_value = .16; p.inputs['Specular IOR Level'].default_value = .7
    p.inputs['Coat Weight'].default_value = 1; p.inputs['Coat Roughness'].default_value = .03
    return m


# ------------------------------------------------------------------ blocks
def gem_mesh(el):
    """each cut is its own: ice step-cut, ember cabochon, storm brilliant, ward double plate"""
    if el == 1:
        L = [(.16, rrect(.87, .85, .26, 1)), (.34, rrect(.87, .85, .26, 1)), (.60, rrect(.60, .58, .17, 1))]
        return loft(L), False
    if el == 2:
        L = [(.16, rrect(.87, .85, .34, 8))]
        for k in range(9):
            a = math.pi / 2 * k / 8; q = .52 + .35 * math.cos(a); L.append((.26 + .36 * math.sin(a), rrect(q, q - .02, .34 * q / .87, 8)))
        for q, z in ((.36, .645), (.18, .655)): L.append((z, rrect(q, q, .34 * q / .87, 8)))
        return loft(L), True
    if el == 3:
        g = rrect(.87, .85, .40, 1); bm = bmesh.new()
        lo = [bm.verts.new((x, y, .16)) for x, y in g]; hi = [bm.verts.new((x, y, .30)) for x, y in g]
        n = 8; tb = []
        for i in range(n):  # table points sit over the middle of each girdle side: triangle facets all round
            (x0, y0), (x1, y1) = g[i], g[(i + 1) % n]; mx, my = (x0 + x1) / 2, (y0 + y1) / 2; l = math.hypot(mx, my); r = .60; tb.append(bm.verts.new((mx / l * r, my / l * r, .60)))
        for i in range(n):
            j = (i + 1) % n; bm.faces.new((lo[i], lo[j], hi[j], hi[i])); bm.faces.new((hi[i], hi[j], tb[i])); bm.faces.new((hi[j], tb[j], tb[i]))
        bm.faces.new(tb); bm.normal_update(); me = bpy.data.meshes.new('storm'); bm.to_mesh(me); bm.free(); return me, False
    L = [(.16, rrect(.87, .85, .20, 4)), (.36, rrect(.87, .85, .20, 4)), (.48, rrect(.74, .72, .16, 4)), (.48, rrect(.68, .66, .15, 4)), (.60, rrect(.57, .55, .12, 4))]
    return loft(L), False


def block(el, hot=0.0):
    # bezel: dark steel cup with a bright chamfer, slightly tinted by the light inside
    st = steel('bz', '#7f95b0' if not hot else '#aac0da', .26, .92)
    me = loft([(0, rrect(.955, .955, .24, 6)), (.24, rrect(.975, .97, .25, 6)), (.36, rrect(.95, .945, .24, 6)), (.40, rrect(.91, .905, .22, 6)), (.36, rrect(.885, .88, .21, 6))], cap=False)
    link(me, st, False)
    link(loft([(.365, rrect(.885, .88, .21, 6)), (.18, rrect(.86, .855, .2, 6)), (.18, rrect(.3, .3, .05, 6))]), flat('cup', '#070d18', .6))
    link(loft([(-.02, rrect(.99, .985, .26, 6)), (.05, rrect(.99, .985, .26, 6))]), flat('ink', '#060b13', .9))
    g, sm = gem_mesh(el); o = link(g, gem_mat(el, hot), sm)
    if not sm: bevel(o, .018, 2)
    # sigil: an ink bed, then the raised plate in the element's light
    e = EL[el]; sc = .50 if el != 1 else .54; z = .60 if el != 2 else .655
    ink = flat('sink', e['bed'], .7)
    sg = flat('sig', e['sig'], .22, 0, 1.0 if not hot else 1.7, e['sig'], 1)
    for polys in GLYPH[el]:
        curve(polys, z - .02, .012, .012, ink, sc).data.offset = .045
        curve(polys, z + .02, .03, .022, sg, sc)


def do_blocks():
    for el in ELS:
        for hot in (0, 1):
            reset(256, 2.03, 80, cz=.24); block(el, float(hot)); shot(f'b{el}{"h" if hot else ""}')


# ------------------------------------------------------------------ sockets, hexed socket
def socket(glow=None):
    st = steel('sk', '#22375a', .55, .35)
    me = loft([(.10, rrect(.985, .985, .25, 6)), (.12, rrect(.96, .96, .24, 6)), (.06, rrect(.90, .90, .21, 6)), (-.22, rrect(.80, .80, .16, 6))])
    link(me, st, False)
    fl = steel('fl', '#0c1830', .75, .15); link(loft([(-.215, rrect(.80, .80, .16, 6)), (-.21, rrect(.01, .01, .002, 6))]), fl, False)
    # four shallow engraved ticks: the seat a block drops into
    ln = flat('ln', '#2f4d78', .5, .3)
    for r in range(4):
        me = bpy.data.meshes.new('t'); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bm.to_mesh(me); bm.free()
        o = link(me, ln); o.scale = (.20, .035, .03); a = r * math.pi / 2; o.rotation_euler.z = a + math.pi / 4; o.location = (math.cos(a + math.pi / 4) * .0 + (.5 if r in (0, 3) else -.5), (.5 if r in (0, 1) else -.5), -.2)
        o.rotation_euler.z = math.pi / 4 if r in (1, 3) else -math.pi / 4


def do_sockets():
    reset(256, 2.03, 64, cz=-.02, key=.8); socket(); shot('socket')
    # hexed: a cold iron seal bolted over the seat, a verdigris curse burning in its groove
    reset(256, 2.03, 72, cz=.05); socket()
    iron = steel('ir', '#33404a', .42, .9); gl = flat('gl', '#7dffb0', .4, 0, 2.2, '#35f08a')
    def hexa(r, z0, z1, mat, bev):
        pts = [(math.cos(math.radians(30 + 60 * k)) * r, math.sin(math.radians(30 + 60 * k)) * r) for k in range(6)]
        o = link(loft([(z0, pts), (z1, pts)]), mat); bevel(o, bev, 3); return o
    hexa(.80, -.2, .06, iron, .05); hexa(.62, .0, .075, gl, .01); hexa(.55, .0, .13, steel('ir2', '#232d36', .5, .85), .04)
    for a in (45, -45):
        me = bpy.data.meshes.new('x'); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bm.to_mesh(me); bm.free()
        o = link(me, gl); o.scale = (.62, .10, .10); o.rotation_euler.z = math.radians(a); o.location.z = .12
    shot('hex')


# ------------------------------------------------------------------ stone
def rock_mat(crack):
    m, nt, p = nodes('rock'); tc = N(nt, 'ShaderNodeTexCoord')
    no = N(nt, 'ShaderNodeTexNoise'); no.inputs['Scale'].default_value = 3.4; no.inputs['Detail'].default_value = 8; nt.links.new(tc.outputs['Object'], no.inputs['Vector'])
    col = ramp(nt, [(.28, srgb('#4a5563')), (.55, srgb('#7f8c9c')), (.78, srgb('#b4c0cc'))], no.outputs['Fac']).outputs[0]
    h_ = no.outputs['Fac']; vo = N(nt, 'ShaderNodeTexVoronoi', feature='DISTANCE_TO_EDGE'); vo.inputs['Scale'].default_value = 1.15 if crack else 1.4; vo.inputs['Randomness'].default_value = 1
    wn = N(nt, 'ShaderNodeTexNoise'); wn.inputs['Scale'].default_value = 3; nt.links.new(tc.outputs['Object'], wn.inputs['Vector'])
    vm = N(nt, 'ShaderNodeVectorMath', operation='ADD'); sc = N(nt, 'ShaderNodeVectorMath', operation='SCALE'); sc.inputs[3].default_value = .32
    nt.links.new(wn.outputs['Color'], sc.inputs[0]); nt.links.new(tc.outputs['Object'], vm.inputs[0]); nt.links.new(sc.outputs[0], vm.inputs[1]); nt.links.new(vm.outputs[0], vo.inputs['Vector'])
    if crack:
        k = ramp(nt, [(0, (1, 1, 1)), (.020, (1, 1, 1)), (.040, (0, 0, 0))], vo.outputs['Distance']).outputs[0]
        edge = ramp(nt, [(.02, (0, 0, 0)), (.12, (1, 1, 1))], vo.outputs['Distance']).outputs[0]
        col = mix(nt, k, mix(nt, 1.0, col, edge, 'MULTIPLY'), srgb('#ff7a2e'))
        nt.links.new(k, p.inputs['Emission Strength']); p.inputs['Emission Color'].default_value = srgb('#ff7a2e')
        h_ = math_(nt, 'ADD', math_(nt, 'MULTIPLY', no.outputs['Fac'], .5), ramp(nt, [(0, (0, 0, 0)), (.12, (1, 1, 1))], vo.outputs['Distance']).outputs[0])
    b = N(nt, 'ShaderNodeBump'); b.inputs['Strength'].default_value = .7; b.inputs['Distance'].default_value = .07; nt.links.new(h_, b.inputs['Height']); nt.links.new(b.outputs[0], p.inputs['Normal'])
    nt.links.new(col, p.inputs['Base Color']); p.inputs['Roughness'].default_value = .82
    return m


def do_stone():
    for crack in (0, 1):
        reset(256, 2.03, 72, cz=.24); link(loft([(-.02, rrect(.99, .985, .22, 6)), (.05, rrect(.99, .985, .22, 6))]), flat('ink', '#060b13', .9))
        random.seed(4)
        # a rough-hewn cube: chipped, uneven facets
        bm = bmesh.new(); bmesh.ops.create_cube(bm, size=2); bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=3, use_grid_fill=True)
        for v in bm.verts:
            v.co.x *= .93; v.co.y *= .92; v.co.z = .3 + v.co.z * .3
            edge = sum(abs(abs(c) - t) < .02 for c, t in ((v.co.x, .93), (v.co.y, .92)))
            k = .84 if edge == 2 else 1; v.co.x *= k; v.co.y *= k
            v.co += Vector((random.uniform(-.04, .04), random.uniform(-.04, .04), random.uniform(-.05, .06) if v.co.z > .4 else 0))
        me = bpy.data.meshes.new('rock'); bm.to_mesh(me); bm.free(); o = link(me, rock_mat(crack), False); bevel(o, .06, 2)
        # iron corner staples: this one takes two clears
        ir = steel('st', '#3d4c60', .4, .92)
        if not crack:
            for sx, sy in ((-1, 1), (1, 1), (-1, -1), (1, -1)):
                o = link(loft([(.40, rrect(.17, .17, .05, 2)), (.68, rrect(.17, .17, .05, 2)), (.72, rrect(.13, .13, .04, 2))]), ir); o.location = (sx * .70, sy * .69, 0)
                me = bpy.data.meshes.new('rv'); bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=8, radius=.07); bm.to_mesh(me); bm.free(); r = link(me, ir, True); r.location = (sx * .70, sy * .69, .72)
        shot('stone' if not crack else 'crack')


# ------------------------------------------------------------------ specials: attack gem, heart
def do_special():
    reset(256, 2.03, 96, cz=.3)
    m, nt, p = nodes('dia'); tc = N(nt, 'ShaderNodeTexCoord'); sep = N(nt, 'ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Object'], sep.inputs[0])
    rad = math_(nt, 'SQRT', math_(nt, 'ADD', math_(nt, 'MULTIPLY', sep.outputs[0], sep.outputs[0]), math_(nt, 'MULTIPLY', sep.outputs[1], sep.outputs[1])))
    c = ramp(nt, [(0, srgb('#ffffff')), (.28, srgb('#ffe2cc')), (.55, srgb('#ff9d5c')), (.85, srgb('#e2561b'))], rad).outputs[0]
    nt.links.new(c, p.inputs['Base Color']); nt.links.new(c, p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value = .55; p.inputs['Roughness'].default_value = .08; p.inputs['Coat Weight'].default_value = 1; p.inputs['Coat Roughness'].default_value = .02
    n = 8; bm = bmesh.new(); f = lambda r, z, o=0.0: [bm.verts.new((math.cos(math.tau * (k + o) / n) * r, math.sin(math.tau * (k + o) / n) * r * 1.0, z)) for k in range(n)]
    lo, g, t = f(.70, .12), f(.74, .30), f(.44, .62, .5)
    for i in range(n):
        j = (i + 1) % n; bm.faces.new((lo[i], lo[j], g[j], g[i])); bm.faces.new((g[i], g[j], t[i])); bm.faces.new((g[j], t[j], t[i]))
    bm.faces.new(t); bm.normal_update(); me = bpy.data.meshes.new('dia'); bm.to_mesh(me); bm.free(); o = link(me, m); bevel(o, .012, 2)
    link(loft([(-.02, [(math.cos(math.tau * k / 32) * .84, math.sin(math.tau * k / 32) * .84) for k in range(32)]), (.18, [(math.cos(math.tau * k / 32) * .82, math.sin(math.tau * k / 32) * .82) for k in range(32)]), (.24, [(math.cos(math.tau * k / 32) * .77, math.sin(math.tau * k / 32) * .77) for k in range(32)])]), steel('rg', '#5a6b82', .3, .95))
    sw = [[(16, 4.5), (19, 9), (18, 19.5), (23, 19.5), (23, 22.5), (18, 22.5), (18, 28), (14, 28), (14, 22.5), (9, 22.5), (9, 19.5), (14, 19.5), (13, 9)]]
    curve(sw, .60, .01, .012, flat('i', '#5a1503', .6), .50).data.offset = .045; curve(sw, .63, .03, .022, flat('s', '#ffffff', .2, 0, 1.1, '#ffffff'), .50)
    shot('gem')
    reset(256, 2.03, 96, cz=.3)
    heart = bez((16, 28.6), ((9, 23.6), (2.6, 18), (2.6, 11.6)), ((2.6, 7), (6, 4), (9.8, 4)), ((12.6, 4), (14.8, 5.6), (16, 8)), ((17.2, 5.6), (19.4, 4), (22.2, 4)), ((26, 4), (29.4, 7), (29.4, 11.6)), ((29.4, 18), (23, 23.6), (16, 28.6)), n=14)[:-1]
    rim = curve([heart], .0, .16, .05, steel('rh', '#6a7c94', .28, .95), .88); rim.data.offset = .02
    m2, nt, p = nodes('hrt'); tc = N(nt, 'ShaderNodeTexCoord'); sep = N(nt, 'ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Object'], sep.inputs[0])
    rad = math_(nt, 'SQRT', math_(nt, 'ADD', math_(nt, 'MULTIPLY', sep.outputs[0], sep.outputs[0]), math_(nt, 'MULTIPLY', sep.outputs[1], sep.outputs[1])))
    c = ramp(nt, [(0, srgb('#ffd0da')), (.35, srgb('#ff5a7e')), (.8, srgb('#d3123f'))], rad).outputs[0]
    nt.links.new(c, p.inputs['Base Color']); nt.links.new(c, p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value = .5; p.inputs['Roughness'].default_value = .1; p.inputs['Coat Weight'].default_value = 1; p.inputs['Coat Roughness'].default_value = .02
    curve([heart], .28, .05, .15, m2, .86, res=8)
    shot('heart')


# ------------------------------------------------------------------ thorn ring (an overlay on a marked tile)
def do_thorn():
    reset(256, 2.03, 72, cz=.3); random.seed(11)
    m, nt, p = nodes('vine'); tc = N(nt, 'ShaderNodeTexCoord'); no = N(nt, 'ShaderNodeTexNoise'); no.inputs['Scale'].default_value = 5; nt.links.new(tc.outputs['Object'], no.inputs['Vector'])
    nt.links.new(ramp(nt, [(.3, srgb('#24401c')), (.6, srgb('#4f8a2c')), (.8, srgb('#8fd04a'))], no.outputs['Fac']).outputs[0], p.inputs['Base Color']); p.inputs['Roughness'].default_value = .45
    tip = flat('tip', '#ff3b52', .3, 0, .7, '#ff2a45')
    for s in range(2):
        cu = bpy.data.curves.new('v', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = .075 - s * .012; cu.bevel_resolution = 4
        sp = cu.splines.new('NURBS'); base = rrect(.80, .79, .26, 5); n = len(base); sp.points.add(n - 1); sp.use_cyclic_u = True; sp.order_u = 4
        pts = []
        for k, (x, y) in enumerate(base):
            w = math.sin(k * 1.9 + s * math.pi) * .085; l = math.hypot(x, y); q = (x + x / l * w, y + y / l * w, .5 + math.cos(k * 1.9 + s * math.pi) * .09); sp.points[k].co = (*q, 1); pts.append(q)
        cu.materials.append(m); o = bpy.data.objects.new('v', cu); bpy.context.scene.collection.objects.link(o)
    for k in range(14):
        a = math.tau * (k + .3) / 14; r = .80 / max(abs(math.cos(a)), abs(math.sin(a))); r = min(r, .98)
        me = bpy.data.meshes.new('c'); bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=.075, radius2=0, depth=.30); bm.to_mesh(me); bm.free()
        o = link(me, tip if k % 2 else m, True); d = Vector((-math.cos(a) * (.9 if k % 2 else -.5), -math.sin(a) * (.9 if k % 2 else -.5), .75)).normalized()
        o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler(); o.location = Vector((math.cos(a) * r, math.sin(a) * r, .56)) + d * .12
    shot('thorn')


# ------------------------------------------------------------------ shards: 3 shapes x 8 tumbling frames per element
def do_shards():
    for el in ELS:
        reset(96, 2.2, 40, tilt=0, cz=0); random.seed(20 + el); mat = gem_mat(el, .55, 1.0); obs = []
        for s in range(3):
            bm = bmesh.new()
            n = 9 if s < 2 else 7; sx, sy, sz = ((.95, .62, .42), (.6, .95, .36), (.72, .66, .6))[s]
            for _ in range(n):
                v = Vector((random.gauss(0, 1), random.gauss(0, 1), random.gauss(0, 1))).normalized(); bm.verts.new((v.x * sx, v.y * sy, v.z * sz))
            bmesh.ops.convex_hull(bm, input=bm.verts); me = bpy.data.meshes.new('sh'); bm.to_mesh(me); bm.free()
            o = link(me, mat, False); bevel(o, .03, 1); obs.append(o)
        for s, o in enumerate(obs):
            ax = Vector((random.uniform(-1, 1), random.uniform(-1, 1), .35)).normalized()
            for q in obs: q.hide_render = q is not o
            for f in range(8):
                o.rotation_euler = Matrix.Rotation(math.tau * f / 8, 3, ax).to_euler(); shot(f'sh{el}_{s}{f}')


# ------------------------------------------------------------------ the tray frame: forged steel, riveted corner plates, glacier edge light
def do_frame():
    reset(860, 2.0, 56, tilt=0, key=1.0)
    H = 1.0; w = .052                             # outer half size, rail width (of the half size)
    st = steel('fr', '#46586f', .36, .92)
    link(loft([(0, rrect(H, H, .070, 8)), (.05, rrect(H, H, .070, 8)), (.068, rrect(H - .012, H - .012, .062, 8)), (.068, rrect(H - .030, H - .030, .050, 8)), (.05, rrect(H - .038, H - .038, .046, 8)),
               (.05, rrect(H - w + .004, H - w + .004, .036, 8)), (.0, rrect(H - w, H - w, .034, 8))], cap=False), st)
    # edge light set into the inner lip
    link(loft([(.052, rrect(H - .0395, H - .0395, .045, 8)), (.056, rrect(H - .0430, H - .0430, .042, 8)), (.052, rrect(H - .0465, H - .0465, .040, 8))], cap=False), flat('gl', '#8fe6ff', .4, 0, 2.4, '#4fd4ff'))
    pl = steel('pl', '#6d8199', .3, .94)
    for sx in (-1, 1):
        for sy in (-1, 1):
            # an L-shaped corner strap with three rivets
            L = [(1.004, 1.004 - .05), (1.004 - .05, 1.004), (.80, 1.004), (.775, .982), (.80, .958), (.925, .958), (.958, .925), (.958, .80), (.982, .775), (1.004, .80)]
            pts = [(x * sx, y * sy) for x, y in L]
            if sx * sy < 0: pts.reverse()
            o = link(loft([(.04, pts), (.088, pts)]), pl); bevel(o, .008, 3)
            for rx, ry in ((.965, .965), (.845, .981), (.981, .845)):
                me = bpy.data.meshes.new('rv'); bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=10, radius=.013); bm.to_mesh(me); bm.free()
                r = link(me, steel('rvm', '#a9bdd3', .22, .96), True); r.location = (rx * sx, ry * sy, .088)
    # a small keystone in the middle of the top and bottom rails
    for sy in (-1, 1):
        pts = [(-.11, .962), (.11, .962), (.085, 1.004), (-.085, 1.004)]; pts = [(x, y * sy) for x, y in pts]
        if sy < 0: pts.reverse()
        o = link(loft([(.04, pts), (.082, pts)]), pl); bevel(o, .007, 3)
    shot('frame')


# ------------------------------------------------------------------ the sweep: a forged housing (3-slice, open channel) and the carriage that rides on it
def do_sweep():
    # 324 x 54 css px at 3x; one unit is 27 css px. The channel is open: glass, zones and cursor are live elements underneath
    if not os.environ.get('CAR'):
      housing()
    carriage()


def housing():
    reset(972, 12.0, 72, tilt=0, key=.95); bpy.context.scene.render.resolution_y = 162
    # the strip is six times wider than a block: light it evenly along its length
    for x in (-5, -2.5, 0, 2.5, 5):
        for L, e, col, sz in (((x, 3.2, 3.0), 150, '#ffeedd', 1.6), ((x + .6, -3.0, 2.4), 46, '#8fd8ff', 1.6)):
            o = area(L, e, col, sz); aim(o, (x, 0, .1))
    st, pl = steel('hs', '#7f95b2', .38, .8), steel('hp', '#b4c8de', .32, .82)
    ox, oy, ix, iy = 5.98, .98, 5.56, .741
    link(loft([(0, rrect(ox, oy, .30, 1)), (.16, rrect(ox, oy, .30, 1)), (.22, rrect(ox - .05, oy - .05, .27, 1)), (.22, rrect(ix + .10, iy + .09, .16, 1)),
               (.12, rrect(ix + .03, iy + .03, .11, 1)), (-.1, rrect(ix, iy, .10, 1))], cap=False), st)
    link(loft([(.150, rrect(ix + .075, iy + .070, .13, 1)), (.165, rrect(ix + .055, iy + .050, .12, 1)), (.13, rrect(ix + .030, iy + .028, .11, 1))], cap=False), flat('gl', '#c8f4ff', .4, 0, 2.2, '#8fe6ff'))
    def plate(pts, z0, z1, bev=.03):
        o = link(loft([(z0, pts), (z1, pts)]), pl); bevel(o, bev, 3); return o
    for sx in (-1, 1):
        # end clamp: a C-shaped strap around the cap
        C = [(6.0, -.60), (6.0, .60), (5.62, .99), (4.62, .99), (4.44, .80), (5.50, .80), (5.66, .62), (5.66, -.62), (5.50, -.80), (4.44, -.80), (4.62, -.99), (5.62, -.99)]
        pts = [(x * sx, y) for x, y in C]
        if sx < 0: pts.reverse()
        plate(pts, .10, .34)
        for x, y in ((5.83, .42), (5.83, -.42), (4.86, .895), (4.86, -.895)):
            me = bpy.data.meshes.new('rv'); bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=10, radius=.062); bm.to_mesh(me); bm.free()
            link(me, steel('rvm', '#c3d3e4', .2, .96), True).location = (x * sx, y, .34)
    shot('housing')


def carriage():
    # a small forged arrowhead with a crystal core, pointing at the glass
    reset(192, 2.0, 96, tilt=0, key=1.05)
    pl = steel('hp', '#9db2ca', .3, .85)  # the reset dropped the housing's materials
    A = [(-.92, .80), (.92, .80), (.92, .30), (.10, -.86), (-.10, -.86), (-.92, .30)]; A.reverse()
    link(loft([(-.05, [(x * 1.07, y * 1.07 + .0) for x, y in A]), (0, [(x * 1.07, y * 1.07) for x, y in A])]), flat('ink', '#060b13', .9))
    o = link(loft([(0, A), (.24, A), (.36, [(x * .84, y * .84) for x, y in A])]), pl); bevel(o, .03, 3)
    B = [(-.54, .50), (.54, .50), (.54, .20), (0, -.50), (-.54, .20)]; B.reverse()
    link(loft([(.30, [(x * 1.12, y * 1.12) for x, y in B]), (.37, [(x * 1.12, y * 1.12) for x, y in B])]), flat('ink2', '#0a1626', .7))
    m = flat('cry', '#dff8ff', .06, 0, 1.0, '#a8ecff', 1)
    o = link(loft([(.34, B), (.42, B), (.60, [(x * .42, y * .42 + .04) for x, y in B])]), m); bevel(o, .015, 2)
    shot('carriage')


for g in GROUPS: globals()['do_' + g]()
