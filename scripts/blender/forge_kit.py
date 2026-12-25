"""Small Blender (bpy) toolkit for Ironvale UI props: extruded, bevelled shapes drawn as SVG paths on a 64 px grid,
faceted gems with painted facets, ink outlines (inverted hull) and one fixed light rig.

Light: warm key from the upper left, glacier rim from the right, cool ambient. Camera: orthographic, straight down -Z,
so the art plane is XY (x -1..1, y -1..1 = the 64 px grid). Props get their depth from a small tilt of the root empty.
"""
import math
import re

import bpy
import bmesh
from mathutils import Matrix, Vector

INK = (0.004, 0.0075, 0.014)


def srgb(h, a=1.0):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c) + (a,)


def mix(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


# ------------------------------------------------------------------ scene
class Scene:
    def __init__(self, w=320, h=None, scale=2.3, samples=40, tilt=(-14, 10, 0), key=1.0, rim=1.0, ambient=1.0):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        s = self.s = bpy.context.scene
        h = h or w
        s.render.engine = 'CYCLES'
        s.cycles.device = 'CPU'
        s.cycles.samples = samples
        s.cycles.use_denoising = True
        s.cycles.max_bounces = 5
        s.cycles.transparent_max_bounces = 12
        s.render.resolution_x, s.render.resolution_y = w, h
        s.render.film_transparent = True
        s.render.threads_mode, s.render.threads = 'FIXED', 2
        s.view_settings.view_transform = 'Standard'
        s.render.image_settings.color_mode = 'RGBA'
        cam = bpy.data.cameras.new('cam')
        cam.type, cam.ortho_scale = 'ORTHO', scale
        co = bpy.data.objects.new('cam', cam)
        co.location = (0, 0, 12)
        s.collection.objects.link(co)
        s.camera = co
        self.root = bpy.data.objects.new('root', None)
        s.collection.objects.link(self.root)
        self.root.rotation_euler = [math.radians(a) for a in tilt]
        self.sun((-2.6, 3.4, 4.2), 3.0 * key, (1, .93, .84), 14)
        self.sun((4.2, -.4, 1.5), 2.5 * rim, (.30, .76, 1), 10)
        self.sun((.5, -3.4, 2.2), .45, (.45, .62, 1), 40)
        w_ = bpy.data.worlds.new('w')
        s.world = w_
        w_.use_nodes = True
        nt = w_.node_tree
        bg = nt.nodes['Background']
        # sky: bright from the upper left, dark below, a glacier band on the right (metals reflect this)
        tc, sep = nt.nodes.new('ShaderNodeTexCoord'), nt.nodes.new('ShaderNodeSeparateXYZ')
        nt.links.new(tc.outputs['Generated'], sep.inputs[0])
        ramp = nt.nodes.new('ShaderNodeValToRGB')
        cr = ramp.color_ramp
        cr.elements[0].position, cr.elements[0].color = .12, (.02, .05, .11, 1)
        cr.elements[1].position, cr.elements[1].color = .95, (1, .97, .92, 1)
        e = cr.elements.new(.5); e.color = (.20, .28, .40, 1)
        e = cr.elements.new(.72); e.color = (.72, .78, .86, 1)
        m = nt.nodes.new('ShaderNodeMath'); m.operation = 'MULTIPLY_ADD'
        m.inputs[1].default_value, m.inputs[2].default_value = .5, .5
        # dir . (−.45,.8,.35)
        dot = nt.nodes.new('ShaderNodeVectorMath'); dot.operation = 'DOT_PRODUCT'
        dot.inputs[1].default_value = Vector((-.5, .78, .37)).normalized()
        nt.links.new(tc.outputs['Generated'], dot.inputs[0])
        nt.links.new(dot.outputs['Value'], m.inputs[0])
        nt.links.new(m.outputs[0], ramp.inputs[0])
        nt.links.new(ramp.outputs[0], bg.inputs[0])
        bg.inputs[1].default_value = .85 * ambient
        self._ink = None

    def sun(self, frm, energy, color, angle):
        d = bpy.data.lights.new('sun', 'SUN')
        d.energy, d.color, d.angle = energy, color, math.radians(angle)
        o = bpy.data.objects.new('sun', d)
        o.rotation_euler = Vector(frm).to_track_quat('Z', 'Y').to_euler()
        self.s.collection.objects.link(o)

    # -------------------------------------------------------------- materials
    def ink(self):
        if self._ink:
            return self._ink
        m = bpy.data.materials.new('ink')
        m.use_nodes = True
        nt = m.node_tree
        nt.nodes.clear()
        out, mx = nt.nodes.new('ShaderNodeOutputMaterial'), nt.nodes.new('ShaderNodeMixShader')
        em, tr, g = nt.nodes.new('ShaderNodeEmission'), nt.nodes.new('ShaderNodeBsdfTransparent'), nt.nodes.new('ShaderNodeNewGeometry')
        em.inputs[0].default_value = INK + (1,)
        nt.links.new(g.outputs['Backfacing'], mx.inputs[0])
        nt.links.new(em.outputs[0], mx.inputs[1])
        nt.links.new(tr.outputs[0], mx.inputs[2])
        nt.links.new(mx.outputs[0], out.inputs[0])
        self._ink = m
        return m

    def mat(self, top, bottom=None, metal=.75, rough=.34, glow=0.0, coat=0.0, spec=.5, mid=None):
        """Painted material: a light-to-dark gradient over the part's own height (hex colours), lit by the rig."""
        m = bpy.data.materials.new('m')
        m.use_nodes = True
        nt = m.node_tree
        p = nt.nodes['Principled BSDF']
        p.inputs['Metallic'].default_value = metal
        p.inputs['Roughness'].default_value = rough
        p.inputs['Specular IOR Level'].default_value = spec
        if coat:
            p.inputs['Coat Weight'].default_value = coat
            p.inputs['Coat Roughness'].default_value = .08
        tc, sep = nt.nodes.new('ShaderNodeTexCoord'), nt.nodes.new('ShaderNodeSeparateXYZ')
        ramp = nt.nodes.new('ShaderNodeValToRGB')
        cr = ramp.color_ramp
        cr.elements[0].position, cr.elements[0].color = .06, srgb(bottom or top)
        cr.elements[1].position, cr.elements[1].color = .94, srgb(top)
        if mid:
            e = cr.elements.new(.5); e.color = srgb(mid)
        nt.links.new(tc.outputs['Generated'], sep.inputs[0])
        nt.links.new(sep.outputs['Y'], ramp.inputs[0])
        nt.links.new(ramp.outputs[0], p.inputs['Base Color'])
        if glow:
            nt.links.new(ramp.outputs[0], p.inputs['Emission Color'])
            p.inputs['Emission Strength'].default_value = glow
        return m

    def facet_mat(self, rough=.16, glow=.35, metal=0.0):
        """Uses the per-face 'col' attribute painted by gem()."""
        m = bpy.data.materials.new('facet')
        m.use_nodes = True
        nt = m.node_tree
        p = nt.nodes['Principled BSDF']
        a = nt.nodes.new('ShaderNodeAttribute')
        a.attribute_name = 'col'
        nt.links.new(a.outputs['Color'], p.inputs['Base Color'])
        nt.links.new(a.outputs['Color'], p.inputs['Emission Color'])
        p.inputs['Emission Strength'].default_value = glow
        p.inputs['Roughness'].default_value = rough
        p.inputs['Metallic'].default_value = metal
        p.inputs['Coat Weight'].default_value = .5
        p.inputs['Coat Roughness'].default_value = .05
        return m

    # -------------------------------------------------------------- geometry
    def _add(self, me, mat, ink, parent=None, xf=None):
        o = bpy.data.objects.new('o', me)
        if mat:
            me.materials.clear()
            me.materials.append(mat)
        self.s.collection.objects.link(o)
        o.parent = parent or self.root
        if xf:
            o.matrix_local = xf
        if ink:
            hull = me.copy()
            hull.materials.clear()
            hull.materials.append(self.ink())
            bm = bmesh.new()
            bm.from_mesh(hull)
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
            bm.normal_update()
            for v in bm.verts:
                # push by the mitred corner amount so sharp corners keep an even line
                n = v.normal
                k = min((abs(n.dot(f.normal)) for f in v.link_faces), default=1)
                v.co += n * ink / max(k, .55)
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
            bm.to_mesh(hull)
            bm.free()
            ho = bpy.data.objects.new('ink', hull)
            self.s.collection.objects.link(ho)
            ho.parent = parent or self.root
            if xf:
                ho.matrix_local = xf
            ho.visible_shadow = ho.visible_diffuse = ho.visible_glossy = ho.visible_transmission = False
        return o

    def shape(self, loops, mat, depth=.12, bevel=.05, z=0.0, seg=3, ink=.035, xf=None, smooth=35):
        """Extruded, bevelled flat shape. loops: [[(x, y)..]..] outer loop first, holes after. z = its base plane."""
        if isinstance(loops, str):
            loops = path(loops)
        cu = bpy.data.curves.new('c', 'CURVE')
        cu.dimensions, cu.fill_mode = '2D', 'BOTH'
        cu.extrude = max(depth / 2 - bevel, .0005)
        cu.bevel_depth, cu.bevel_resolution, cu.offset = bevel, seg, -bevel
        for pts in loops:
            sp = cu.splines.new('POLY')
            sp.points.add(len(pts) - 1)
            for q, (x, y) in zip(sp.points, pts):
                q.co = (x, y, 0, 1)
            sp.use_cyclic_u = True
        o = bpy.data.objects.new('tmp', cu)
        self.s.collection.objects.link(o)
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
        bpy.data.objects.remove(o)
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, z + depth / 2))
        bm.to_mesh(me)
        bm.free()
        for f in me.polygons:
            f.use_smooth = True
        me.set_sharp_from_angle(angle=math.radians(smooth))
        return self._add(me, mat, ink, xf=xf)

    def gem(self, outline, table, colors, z=0.0, rise=.22, wall=.08, center=(0, 0), ink=.035, xf=None, mat=None, light=(-.55, .7), depthk=1.0):
        """Cut stone: girdle `outline`, inner `table` loop (same count, or a scale factor), facets painted by their
        direction to the light. colors: hex list dark -> light, last one is the table top."""
        if isinstance(outline, str):
            outline = path(outline)[0]
        if isinstance(table, (int, float)):
            table = [(center[0] + (x - center[0]) * table, center[1] + (y - center[1]) * table) for x, y in outline]
        n = len(outline)
        area = sum(outline[i][0] * outline[(i + 1) % n][1] - outline[(i + 1) % n][0] * outline[i][1] for i in range(n))
        if area < 0:
            outline, table = outline[::-1], table[::-1]
        bm = bmesh.new()
        b = [bm.verts.new((x, y, z)) for x, y in outline]
        g = [bm.verts.new((x, y, z + wall)) for x, y in outline]
        pointed = max(math.hypot(x - table[0][0], y - table[0][1]) for x, y in table) < 1e-5
        t = [bm.verts.new((table[0][0], table[0][1], z + wall + rise))] * n if pointed else [bm.verts.new((x, y, z + wall + rise)) for x, y in table]
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((b[i], b[j], g[j], g[i]))
            bm.faces.new((g[i], g[j], t[0]) if pointed else (g[i], g[j], t[j], t[i]))
        if not pointed:
            bm.faces.new(t)
        bm.faces.new(b[::-1])
        lay = bm.loops.layers.float_color.new('col')
        bm.normal_update()
        L = Vector((light[0], light[1])).normalized()
        ramp = [srgb(c) for c in colors]
        for f in bm.faces:
            nn = f.normal
            if nn.z > .985:
                c = ramp[-1]
            else:
                d = (Vector((nn.x, nn.y)).normalized().dot(L) + 1) / 2 if (nn.x or nn.y) else .5
                d = d * (len(ramp) - 2)
                i = min(int(d), len(ramp) - 3) if len(ramp) > 2 else 0
                c = mix(ramp[i], ramp[i + 1], d - i)
            for lp in f.loops:
                lp[lay] = c
        me = bpy.data.meshes.new('gem')
        bm.to_mesh(me)
        bm.free()
        return self._add(me, mat or self.facet_mat(), ink, xf=xf)

    def render(self, out):
        self.s.render.filepath = out
        bpy.ops.render.render(write_still=True)


# ------------------------------------------------------------------ 2D helpers (64 px grid, y down -> unit space, y up)
def u(x, y):
    return ((x - 32) / 32, (32 - y) / 32)


def path(d, steps=10):
    """Mini SVG path parser (M L H V C S Q, absolute and relative) -> list of loops in unit space."""
    tk = re.findall(r'[MmLlHhVvCcSsQqZz]|-?\d*\.?\d+', d)
    loops, cur, i, cmd, x, y, sx, sy = [], [], 0, None, 0, 0, 0, 0
    last = None  # previous cubic control point, for S

    def num():
        nonlocal i
        i += 1
        return float(tk[i - 1])
    while i < len(tk):
        if tk[i].isalpha():
            cmd = tk[i]
            i += 1
            if cmd in 'Zz':
                if cur:
                    loops.append(cur)
                cur, x, y = [], sx, sy
                continue
        r = cmd.islower()
        c = cmd.upper()
        if c == 'M':
            nx, ny = num(), num()
            if cur:
                loops.append(cur)
            x, y = (x + nx, y + ny) if r else (nx, ny)
            sx, sy, cur = x, y, [(x, y)]
            cmd = 'l' if r else 'L'
        elif c == 'L':
            nx, ny = num(), num()
            x, y = (x + nx, y + ny) if r else (nx, ny)
            cur.append((x, y))
        elif c == 'H':
            nx = num(); x = x + nx if r else nx
            cur.append((x, y))
        elif c == 'V':
            ny = num(); y = y + ny if r else ny
            cur.append((x, y))
        elif c in 'CSQ':
            p = [(x, y)]
            if c == 'S':
                p.append((2 * x - last[0], 2 * y - last[1]) if last else (x, y))
            for _ in range(3 if c == 'C' else 2):
                px, py = num(), num()
                p.append((x + px, y + py) if r else (px, py))
            for k in range(1, steps + 1):
                t = k / steps
                q = p
                while len(q) > 1:
                    q = [((1 - t) * a[0] + t * b[0], (1 - t) * a[1] + t * b[1]) for a, b in zip(q, q[1:])]
                cur.append(q[0])
            x, y = p[-1]
            last = p[-2]
            continue
        last = None
    if cur:
        loops.append(cur)
    out = []
    for lp in loops:
        cl = []
        for q in lp:
            if not cl or math.hypot(q[0] - cl[-1][0], q[1] - cl[-1][1]) > .05:
                cl.append(q)
        if math.hypot(cl[0][0] - cl[-1][0], cl[0][1] - cl[-1][1]) < .05:
            cl.pop()
        out.append([u(*q) for q in cl])
    return out


def mirror(loops):
    return [[(-x, y) for x, y in lp][::-1] for lp in loops]


def circle(cx, cy, r, n=48, start=0):
    return [u(cx + r * math.cos(start + 2 * math.pi * k / n), cy - r * math.sin(start + 2 * math.pi * k / n)) for k in range(n)]


def ngon(cx, cy, r, n, rot=0):
    return circle(cx, cy, r, n, math.radians(90 + rot))


def star(cx, cy, R, r, n=5, rot=0):
    pts = []
    for k in range(n * 2):
        a = math.radians(90 + rot) + math.pi * k / n
        q = R if k % 2 == 0 else r
        pts.append(u(cx + q * math.cos(a), cy - q * math.sin(a)))
    return pts


def scale(loop, k, c=(32, 32)):
    cx, cy = u(*c)
    return [(cx + (x - cx) * k, cy + (y - cy) * k) for x, y in loop]


def rot2(deg, c=(32, 32), dz=0):
    cx, cy = u(*c)
    return Matrix.Translation((cx, cy, dz)) @ Matrix.Rotation(math.radians(deg), 4, 'Z') @ Matrix.Translation((-cx, -cy, 0))
