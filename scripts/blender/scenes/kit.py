"""Shared pieces for the front page's three pit entries: a small geometry kit, real textures, light baking and export.

World in metres as three.js sees it: x down the road, y up, z towards the pit side ("side" flips it for a circuit whose pits are on the left).
Everything static is lit once by Cycles, so the browser only has to draw it."""
import bpy, json, math, os, sys, random
import numpy as np
from mathutils import Vector, Matrix
HERE = os.path.dirname(os.path.abspath(__file__))
LAYOUT = json.load(open(f"{HERE}/layout.json"))
argv = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT = argv[0], argv[1]                      # downloaded CC0 files, and where results go
MODE = argv[2] if len(argv) > 2 else "preview"   # preview | bake
QUAL = float(argv[3]) if len(argv) > 3 else 1
lerp = lambda a, b, t: a + (b - a) * t
def smooth(t): t = max(0., min(1., t)); return t * t * (3 - 2 * t)

class Place:
    def __init__(self, name, seed):
        self.name = name; self.L = L = LAYOUT[name]; self.S = L["side"]; self.R = random.Random(seed)
        bpy.ops.wm.read_factory_settings(use_empty=True); self.sc = bpy.context.scene
        self.parts = {}       # (group, material) -> [verts, faces, uvs]
        self.mats = {}; self.objs = {}; self.garage_watts = 150
        s = self.sc; s.render.engine = "CYCLES"; p = bpy.context.preferences.addons["cycles"].preferences; p.compute_device_type = "METAL"; p.get_devices()
        for d in p.devices: d.use = d.type == "METAL"
        s.cycles.device = "GPU"; s.cycles.use_denoising = True; s.cycles.max_bounces = 6; s.cycles.transparent_max_bounces = 24; s.cycles.sample_clamp_indirect = 6; s.render.threads_mode = "FIXED"; s.render.threads = 4
    # --- the lane, the same curve the browser drives
    def lane(self, x): l = self.L["lane"]; return lerp(l["z0"], l["z1"], smooth((x - l["x0"]) / l["len"]))
    def pitz(self, x): return lerp(self.L["line"], self.lane(x), smooth((x + 9) / 24)) + self.L["boxIn"] * smooth((x - self.L["box"] + 15) / 13)
    def P(self, x, y, z): return Vector((x, -z * self.S, y))
    tag = ""   # "@L" and so on: faces that belong to one wall, so the browser can hide that wall's furniture
    def _p(self, g, m):
        if self.tag and g in ("near", "light", "boards"):
            if m + self.tag not in self.mats: self.mats[m + self.tag] = q = self.mats[m].copy(); q.name = m + self.tag
            m += self.tag
        return self.parts.setdefault((g, m), [[], [], []])
    def face(self, g, m, pts, uv=None):
        """pts in three.js coordinates, anticlockwise seen from the front (before any mirroring)"""
        v, f, u = self._p(g, m); i = len(v); pts = [self.P(*p) for p in pts]
        if self.S < 0: pts = pts[::-1]; uv = uv[::-1] if uv else None
        if not uv:
            n = (pts[1] - pts[0]).cross(pts[-1] - pts[0]); a = max(range(3), key=lambda k: abs(n[k])); uv = [((p[1], p[2]) if a == 0 else (p[0], p[2]) if a == 1 else (p[0], p[1])) for p in pts]
        v.extend(pts); f.append(list(range(i, i + len(pts)))); u.append(uv)
    def box(self, g, m, x, y, z, w, h, d, ry=0, skip=""):
        """centre x,z and BOTTOM y; skip drops faces nobody can see: t b l r (−x +x) n f (−z +z)"""
        c, s = math.cos(ry), math.sin(ry); q = lambda a, b, e: (x + a * c + e * s, y + b, z - a * s + e * c); W, D = w / 2, d / 2
        F = {"t": [(-W, h, D), (W, h, D), (W, h, -D), (-W, h, -D)], "b": [(-W, 0, -D), (W, 0, -D), (W, 0, D), (-W, 0, D)], "l": [(-W, 0, -D), (-W, 0, D), (-W, h, D), (-W, h, -D)], "r": [(W, 0, D), (W, 0, -D), (W, h, -D), (W, h, D)], "n": [(W, 0, -D), (-W, 0, -D), (-W, h, -D), (W, h, -D)], "f": [(-W, 0, D), (W, 0, D), (W, h, D), (-W, h, D)]}
        for k, pts in F.items():
            if k not in skip: self.face(g, m, [q(*p) for p in pts])
    def ribbon(self, g, m, x0, x1, a, b, y=0, n=60):
        """flat strip between two offsets along x"""
        a = a if callable(a) else (lambda x, a=a: a); b = b if callable(b) else (lambda x, b=b: b); yy = y if callable(y) else (lambda x: y)
        for i in range(n):
            p, q = lerp(x0, x1, i / n), lerp(x0, x1, (i + 1) / n)
            if b(p) - a(p) < .01 and b(q) - a(q) < .01: continue
            self.face(g, m, [(p, yy(p), max(a(p), b(p))), (q, yy(q), max(a(q), b(q))), (q, yy(q), a(q)), (p, yy(p), a(p))])
    def sweep(self, g, m, x0, x1, prof, zf=lambda x: 0, n=1, caps=True, yf=lambda x: 0):
        """a cross-section [(z,y)...] (clockwise looking down +x) drawn along the road"""
        for i in range(n):
            p, q = lerp(x0, x1, i / n), lerp(x0, x1, (i + 1) / n)
            for (z0, y0), (z1, y1) in zip(prof, prof[1:]): self.face(g, m, [(p, y0 + yf(p), z0 + zf(p)), (q, y0 + yf(q), z0 + zf(q)), (q, y1 + yf(q), z1 + zf(q)), (p, y1 + yf(p), z1 + zf(p))])
        if caps:
            self.face(g, m, [(x0, y + yf(x0), z + zf(x0)) for z, y in prof]); self.face(g, m, [(x1, y + yf(x1), z + zf(x1)) for z, y in prof[::-1]])
    def tube(self, g, m, a, b, r, seg=6, r2=None):
        A, B = Vector(a), Vector(b); d = (B - A).normalized(); u = d.cross(Vector((0, 1, 0))); u = u.normalized() if u.length > .01 else Vector((1, 0, 0)); v = d.cross(u); r2 = r if r2 is None else r2
        ring = lambda c, r: [c + (u * math.cos(t) + v * math.sin(t)) * r for t in [i * math.tau / seg for i in range(seg)]]; p, q = ring(A, r), ring(B, r2)
        for i in range(seg): j = (i + 1) % seg; self.face(g, m, [tuple(p[i]), tuple(q[i]), tuple(q[j]), tuple(p[j])])
    def truss(self, g, m, a, b, w=.5, r=.035, step=1.0):
        """a box lattice girder, as gantries and roofs are made of"""
        A, B = Vector(a), Vector(b); d = B - A; n = max(2, round(d.length / step)); up = Vector((0, 1, 0)) if abs(d.normalized().y) < .9 else Vector((1, 0, 0)); s = d.normalized().cross(up).normalized() * w / 2; t = d.normalized().cross(s).normalized() * w / 2
        C = [s + t, s - t, -s - t, -s + t]
        for c in C: self.tube(g, m, A + c, B + c, r * 1.4, 4)
        for i in range(n):
            p, q = A + d * i / n, A + d * (i + 1) / n
            for k in range(4): c, e = C[k], C[(k + 1) % 4]; self.tube(g, m, p + c, q + e if i % 2 else p + e, r, 3); self.tube(g, m, p + (c if i % 2 else e), q + (e if i % 2 else c), r, 3)
    # --- materials: names mean something to the browser, looks are for the light bounce
    def tex(self, name, kind="Diffuse"): p = f"{SRC}/tex/{name}_{kind}.jpg"; im = bpy.data.images.load(p, check_existing=True); return im
    def material(self, name, color=(.8, .8, .8), rough=.8, metal=0., tex=None, tile=3., emit=0., alpha=None, tint=None):
        m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = (*color, 1); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
        if tex:
            uv = nt.nodes.new("ShaderNodeUVMap"); uv.uv_map = "UVMap"; mp = nt.nodes.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (1 / tile,) * 3; im = nt.nodes.new("ShaderNodeTexImage"); im.image = self.tex(tex); nt.links.new(uv.outputs[0], mp.inputs[0]); nt.links.new(mp.outputs[0], im.inputs[0])
            mul = nt.nodes.new("ShaderNodeMix"); mul.data_type = "RGBA"; mul.blend_type = "MULTIPLY"; mul.inputs[0].default_value = 1; mul.inputs[7].default_value = (*(tint or (1, 1, 1)), 1); nt.links.new(im.outputs[0], mul.inputs[6]); nt.links.new(mul.outputs[2], b.inputs["Base Color"])
        if emit: b.inputs["Emission Color"].default_value = (*color, 1); b.inputs["Emission Strength"].default_value = emit
        self.mats[name] = m; return name
    def finish(self):
        """turn the collected faces into one mesh per group"""
        for g in sorted({k[0] for k in self.parts}):
            V, F, U, M, slots = [], [], [], [], []
            for (gg, m), (v, f, u) in self.parts.items():
                if gg != g: continue
                o = len(V); V += v; F += [[i + o for i in q] for q in f]; U += u; M += [len(slots)] * len(f); slots.append(m)
            me = bpy.data.meshes.new(g); me.from_pydata(V, [], F); lay = me.uv_layers.new(name="UVMap"); flat = np.array([c for q in U for c in q], dtype=np.float32); lay.data.foreach_set("uv", flat.ravel()); me.polygons.foreach_set("material_index", M)
            for m in slots: me.materials.append(self.mats[m])
            ob = bpy.data.objects.new(g, me); self.sc.collection.objects.link(ob); self.objs[g] = ob
        print("PARTS", {k: len(o.data.polygons) for k, o in self.objs.items()})
        return self.objs
    # --- light
    def sky(self, hdri, turn=None, strength=1., clamp=6., sun=None, sunk=4., sundeg=.8, camera=None):
        w = bpy.data.worlds.new("w"); self.sc.world = w; w.use_nodes = True; nt = w.node_tree; bg = nt.nodes["Background"]
        co = nt.nodes.new("ShaderNodeTexCoord"); mp = nt.nodes.new("ShaderNodeMapping"); mp.inputs["Rotation"].default_value = (0, 0, turn or 0); e = nt.nodes.new("ShaderNodeTexEnvironment"); e.image = im = bpy.data.images.load(f"{SRC}/hdri/{hdri}_2k.hdr")
        if turn is None:  # turn the photographed sky so its sun stands where ours does
            w_, h_ = im.size; a = np.empty(w_ * h_ * 4, np.float32); im.pixels.foreach_get(a); lum = a.reshape(h_, w_, 4)[..., :3].sum(-1); u = (int(lum.argmax()) % w_ + .5) / w_; d = self.P(*self.L["sun"]); mp.inputs["Rotation"].default_value = (0, 0, math.pi - math.tau * (u - .5) - math.atan2(d.y, d.x))
        nt.links.new(co.outputs["Generated"], mp.inputs[0]); nt.links.new(mp.outputs[0], e.inputs[0]); mn = nt.nodes.new("ShaderNodeVectorMath"); mn.operation = "MINIMUM"; mn.inputs[1].default_value = (clamp,) * 3; nt.links.new(e.outputs[0], mn.inputs[0]); nt.links.new(mn.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = strength
        if sun:
            l = bpy.data.lights.new("sun", "SUN"); l.energy = sunk; l.color = sun; l.angle = math.radians(sundeg); o = bpy.data.objects.new("sun", l); d = Vector(self.L["sun"]); d = self.P(*d); o.rotation_euler = d.to_track_quat("Z", "Y").to_euler(); self.sc.collection.objects.link(o)
    def area(self, p, at, w, h, power, color=(1, 1, 1), spread=180):
        l = bpy.data.lights.new("a", "AREA"); l.shape = "RECTANGLE"; l.size = w; l.size_y = h; l.energy = power; l.color = color; l.spread = math.radians(spread); o = bpy.data.objects.new("a", l); o.location = self.P(*p); o.rotation_euler = (self.P(*p) - self.P(*at)).to_track_quat("Z", "Y").to_euler(); self.sc.collection.objects.link(o); return o
    # --- trees: real ones for the light and for the distance
    def tree_kinds(self, names):
        out = []
        for n in names:
            before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=f"{SRC}/model/{n}/{n}.gltf"); new = [o for o in bpy.data.objects if o not in before and o.type == "MESH"]
            for o in new:
                bb = [o.matrix_world @ Vector(c) for c in o.bound_box]; c = Vector(((min(b.x for b in bb) + max(b.x for b in bb)) / 2, (min(b.y for b in bb) + max(b.y for b in bb)) / 2, min(b.z for b in bb))); o.data.transform(Matrix.Translation(-c) @ o.matrix_world); o.matrix_world = Matrix(); o.hide_render = True; o.location = (0, 0, -500); out.append((o, max(b.z for b in bb) - min(b.z for b in bb)))
            for o in set(bpy.data.objects) - before - {q[0] for q in out}:
                if o.type != "MESH": bpy.data.objects.remove(o)
        return out
    def plant(self, kind, x, z, h, y=0):
        o, H = kind; q = bpy.data.objects.new("tree", o.data); k = h / H; q.scale = (k * self.R.uniform(.9, 1.15), k * self.R.uniform(.9, 1.15), k); q.location = self.P(x, y, z); q.rotation_euler = (0, 0, self.R.random() * 6.28); self.sc.collection.objects.link(q); return q
    # --- pictures
    def shot(self, path, eye, at, fov=36, w=1440, h=810, samples=64, shift=(0, 0)):
        s = self.sc; c = bpy.data.cameras.new("c"); o = bpy.data.objects.new("c", c); s.collection.objects.link(o); o.location = self.P(*eye); o.rotation_euler = (o.location - self.P(*at)).to_track_quat("Z", "Y").to_euler(); c.sensor_fit = "VERTICAL"; c.angle = math.radians(fov); c.clip_end = 5000; c.shift_x, c.shift_y = shift; s.camera = o
        s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = w, h, 100; s.cycles.samples = samples; s.render.filepath = path; s.render.image_settings.file_format = "JPEG"; s.render.image_settings.quality = 90; bpy.ops.render.render(write_still=True)
    def ask(self, path, samples=64, yaw=-156, pitch=10.5, dist=13.6, at=(2.2, .2, 2.5), fov=36, shift=(.0356, .185), **k):
        ax, ay, az = at[0] - 10, at[1], at[2] + self.L["line"]; y, p = math.radians(yaw), math.radians(pitch); self.shot(path, (ax + dist * math.cos(y) * math.cos(p), ay + dist * math.sin(p), az + dist * math.sin(y) * math.cos(p)), (ax, ay, az), fov, samples=samples, shift=shift, **k)
