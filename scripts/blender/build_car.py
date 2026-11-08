# Pit Wall car, built in Blender from code.
#
#   /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
#     --python scripts/blender/build_car.py -- [--preview DIR] [--glb public/models/car.glb]
#
# Everything here is parametric: the body is lofted through designed cross
# sections and subdivided, wings are real aerofoils swept along their span (the
# rear wing's tips roll down into the endplates), openings are boolean-cut, and
# ambient occlusion is baked into vertex colours so the car looks grounded in a
# plain WebGL renderer. Materials only carry names; the site paints them (the
# livery is a shader, so one model serves every team).
#
# Car frame (Blender): +X forward, +Y left, +Z up, metres. glTF export turns
# this into three.js +X forward, +Y up, +Z right.
import bpy, bmesh, math, sys, os
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def arg(k, d=None):
    return argv[argv.index(k) + 1] if k in argv else d
PREVIEW = arg("--preview")
GLB = arg("--glb")
BAKE = "--no-bake" not in argv

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
col = scene.collection

# ------------------------------------------------------------------ materials
PREVIEW_COLORS = {
    "paint": (1.0, 0.35, 0.0), "carbon": (0.03, 0.03, 0.035), "black": (0.005, 0.005, 0.005),
    "rubber": (0.02, 0.02, 0.022), "stripe": (0.9, 0.05, 0.05), "rim": (0.25, 0.25, 0.27),
    "wheelcover": (0.05, 0.05, 0.06), "accent": (0.02, 0.4, 0.9), "fin": (1.0, 0.35, 0.0),
    "helmet": (0.95, 0.95, 0.95), "helmet2": (0.02, 0.4, 0.9), "visor": (0.02, 0.02, 0.03),
    "mirror": (0.6, 0.62, 0.66), "lamp": (1, 0.1, 0.05), "tcam": (0.02, 0.02, 0.02), "metal": (0.5, 0.5, 0.52),
}
MATS = {}
for k, c in PREVIEW_COLORS.items():
    m = bpy.data.materials.new(k)
    m.diffuse_color = (*c, 1)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*c, 1)
    MATS[k] = m

def V(x, s, h):
    return Vector((x, s, h))

def link(obj):
    col.objects.link(obj)
    return obj

def mesh_obj(name, bm, mats):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(MATS[m])
    return link(bpy.data.objects.new(name, me))

def apply_all(obj):
    """Bake the modifier stack into the mesh."""
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
    old = obj.data
    obj.modifiers.clear()
    obj.data = me
    bpy.data.meshes.remove(old)
    return obj

def subsurf(obj, lv=2):
    m = obj.modifiers.new("sub", "SUBSURF")
    m.levels = lv
    m.render_levels = lv
    m.quality = 3
    return apply_all(obj)

def bevel(obj, w=0.006, seg=2, angle=0.5):
    m = obj.modifiers.new("bev", "BEVEL")
    m.width = w
    m.segments = seg
    m.limit_method = "ANGLE"
    m.angle_limit = angle
    m.harden_normals = False
    return apply_all(obj)

def boolean(obj, cutter, op="DIFFERENCE"):
    m = obj.modifiers.new("bool", "BOOLEAN")
    m.operation = op
    m.object = cutter
    m.solver = "EXACT"
    try:
        m.material_mode = "TRANSFER"
    except Exception:
        pass
    apply_all(obj)
    print("BOOL", cutter.name, op, len(obj.data.polygons), "cutter", len(cutter.data.polygons))
    bpy.data.objects.remove(cutter)
    return obj

def smooth(obj, angle=math.radians(40)):
    me = obj.data
    for p in me.polygons:
        p.use_smooth = True
    try:
        me.set_sharp_from_angle(angle=angle)
    except Exception:
        pass
    return obj

def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    objs[0].name = name
    objs[0].data.name = name
    return objs[0]

# ------------------------------------------------------------------ geometry helpers
def pchip(xs, ys):
    """Monotone cubic interpolation (no overshoot), xs ascending."""
    n = len(xs)
    h = [xs[i + 1] - xs[i] for i in range(n - 1)]
    d = [(ys[i + 1] - ys[i]) / h[i] for i in range(n - 1)]
    m = [0.0] * n
    m[0], m[-1] = d[0], d[-1]
    for i in range(1, n - 1):
        if d[i - 1] * d[i] <= 0:
            m[i] = 0
        else:
            w1, w2 = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])
    def f(x):
        if x <= xs[0]: return ys[0]
        if x >= xs[-1]: return ys[-1]
        i = max(k for k in range(n - 1) if xs[k] <= x)
        t = (x - xs[i]) / h[i]
        t2, t3 = t * t, t * t * t
        return ((2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i]
                + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1])
    return f

def table(rows, cols):
    """rows: list of tuples (x, *values) in any x order -> dict of interpolators."""
    rows = sorted(rows, key=lambda r: r[0])
    xs = [r[0] for r in rows]
    return {c: pchip(xs, [r[i + 1] for r in rows]) for i, c in enumerate(cols)}

def loft(name, rings, mats, closed=True, caps=True, mat_of=None):
    """rings: list of lists of Vector, same length. Quads between rings."""
    bm = bmesh.new()
    vs = [[bm.verts.new(p) for p in r] for r in rings]
    n = len(rings[0])
    for i in range(len(rings) - 1):
        for j in range(n if closed else n - 1):
            j2 = (j + 1) % n
            f = bm.faces.new((vs[i][j], vs[i][j2], vs[i + 1][j2], vs[i + 1][j]))
            if mat_of:
                f.material_index = mat_of(i, j)
    if caps and closed:
        bm.faces.new(list(reversed(vs[0])))
        bm.faces.new(vs[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return mesh_obj(name, bm, mats)

def naca(chord, t, camber=0.06, n=14):
    """Closed aerofoil outline in (u along chord, v up), LE at u=0, TE at u=-chord."""
    up, lo = [], []
    for i in range(n + 1):
        b = i / n * math.pi
        u = (1 - math.cos(b)) / 2  # cosine spacing
        yt = 5 * t * (0.2969 * math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4)
        yt = max(yt, 0.012 * t * 5) if u > 0.98 else yt
        yc = camber * 4 * u * (1 - u)
        up.append((-u * chord, (yc + yt) * chord))
        lo.append((-u * chord, (yc - yt) * chord))
    return up + lo[::-1][1:-1]

def wing(name, stations, mat, n=12):
    """stations: (x_le, s, y, chord, angle, thick, camber, roll) along span.
    roll tilts the section plane about X (for rolled-down tips)."""
    rings = []
    for (x0, s, y, c, a, t, cam, roll) in stations:
        ring = []
        for (u, v) in naca(c, t, cam, n):
            # rotate in the x-z plane by angle a (positive = trailing edge up)
            ca, sa = math.cos(a), math.sin(a)
            ux, vz = u * ca - v * sa, u * sa + v * ca
            # roll: section plane tilts so its 'up' leans outward
            cr, sr = math.cos(roll), math.sin(roll)
            ring.append(V(x0 + ux, s + vz * sr, y + vz * cr))
        rings.append(ring)
    return loft(name, rings, [mat])

def catmull_closed(pts, per=6):
    """Centripetal Catmull-Rom through closed 2D/3D points."""
    n = len(pts)
    out = []
    for i in range(n):
        p0, p1, p2, p3 = pts[i - 1], pts[i], pts[(i + 1) % n], pts[(i + 2) % n]
        def tj(ti, a, b):
            return ti + max((b - a).length, 1e-6) ** 0.5
        t0 = 0.0; t1 = tj(t0, p0, p1); t2 = tj(t1, p1, p2); t3 = tj(t2, p2, p3)
        for q in range(per):
            t = t1 + (t2 - t1) * q / per
            a1 = p0 * ((t1 - t) / (t1 - t0)) + p1 * ((t - t0) / (t1 - t0))
            a2 = p1 * ((t2 - t) / (t2 - t1)) + p2 * ((t - t1) / (t2 - t1))
            a3 = p2 * ((t3 - t) / (t3 - t2)) + p3 * ((t - t2) / (t3 - t2))
            b1 = a1 * ((t2 - t) / (t2 - t0)) + a2 * ((t - t0) / (t2 - t0))
            b2 = a2 * ((t3 - t) / (t3 - t1)) + a3 * ((t - t1) / (t3 - t1))
            out.append(b1 * ((t2 - t) / (t2 - t1)) + b2 * ((t - t1) / (t2 - t1)))
    return out

def plate(name, outline, s, thick, mat, w=0.006, round_=0):
    """Flat plate from an (x, y) outline in the plane at lateral s; round_ > 0 smooths the outline."""
    if round_:
        outline = [(v.x, v.y) for v in catmull_closed([Vector((x, y, 0)) for (x, y) in outline], round_)]
    bm = bmesh.new()
    vs = [bm.verts.new(V(x, s - thick / 2, y)) for (x, y) in outline]
    f = bm.faces.new(vs)
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    for v in r["geom"]:
        if isinstance(v, bmesh.types.BMVert):
            v.co.y += thick
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = mesh_obj(name, bm, [mat])
    return bevel(o, w, 3, 0.4)

def tube(name, pts, r, mat, flat=1.0, closed=False, res=8):
    """Round (or flattened) tube along a polyline via a curve object."""
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = r
    cu.bevel_resolution = res // 2
    cu.use_fill_caps = True
    sp = cu.splines.new("NURBS" if 2 < len(pts) < 12 else "POLY")
    sp.points.add(len(pts) - 1)
    for p, c in zip(sp.points, pts):
        p.co = (*c, 1)
    sp.use_endpoint_u = True
    sp.use_cyclic_u = closed
    sp.order_u = min(4, len(pts))
    sp.resolution_u = 12
    ob = link(bpy.data.objects.new(name, cu))
    ob.data.materials.append(MATS[mat])
    if flat != 1.0:
        # flatten by scaling the bevel profile via taper is awkward; use a custom profile object
        prof = bpy.data.curves.new(name + "_p", "CURVE")
        ps = prof.splines.new("NURBS")
        k = 10
        ps.points.add(k - 1)
        for i, p in enumerate(ps.points):
            a = i / k * 2 * math.pi
            p.co = (math.cos(a) * r, math.sin(a) * r * flat, 0, 1)
        ps.use_cyclic_u = True
        ps.order_u = 4
        po = link(bpy.data.objects.new(name + "_p", prof))
        cu.bevel_mode = "OBJECT"
        cu.bevel_object = po
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), depsgraph=dg)
    o2 = link(bpy.data.objects.new(name, me))
    bpy.data.objects.remove(ob)
    if flat != 1.0:
        bpy.data.objects.remove(po)
    return smooth(o2, math.radians(70))

def rounded_box(name, center, size, mat, lv=3, rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    o = mesh_obj(name, bm, [mat])
    o.scale = size
    o.rotation_euler = rot
    o.location = center
    bpy.context.view_layer.update()
    o.data.transform(o.matrix_world)
    o.matrix_world = Matrix()
    # rounded corners by bevelling, so boxes stay boxes (subdividing a cube makes a blob)
    r = min(size) * (0.36 if lv >= 3 else 0.26)
    m = o.modifiers.new("bev", "BEVEL")
    m.width = r
    m.segments = 5
    m.affect = "EDGES"
    apply_all(o)
    return smooth(o, math.radians(30))

def lathe(name, prof, center, axis_s=True, segs=64, mats=("rubber",), mat_of=None):
    """Revolve a (r, w) profile around the lateral axis through center."""
    rings = []
    for i in range(segs):
        a = i / segs * 2 * math.pi
        ring = []
        for (r, w) in prof:
            ring.append(V(center.x + r * math.cos(a), center.y + w, center.z + r * math.sin(a)))
        rings.append(ring)
    bm = bmesh.new()
    vs = [[bm.verts.new(p) for p in r] for r in rings]
    n = len(prof)
    for i in range(segs):
        i2 = (i + 1) % segs
        for j in range(n - 1):
            f = bm.faces.new((vs[i][j], vs[i2][j], vs[i2][j + 1], vs[i][j + 1]))
            if mat_of:
                f.material_index = mat_of(j)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = mesh_obj(name, bm, list(mats))
    return smooth(o, math.radians(50))

# ================================================================== BODY
# Each station is a designed cross-section. The tub columns describe the
# monocoque/nose/gearbox; where k > 0 a sidepod grows out of the tub with an
# outer top edge at (pw, ph) and a deep undercut below pl.
T = table([
    # x      top    tw     sh     yb     bw     crown (fraction of tw)
    (2.74, 0.205, 0.024, 0.190, 0.162, 0.018, 0.62),
    (2.66, 0.228, 0.050, 0.208, 0.152, 0.038, 0.62),
    (2.45, 0.275, 0.076, 0.252, 0.148, 0.058, 0.62),
    (2.15, 0.340, 0.100, 0.312, 0.142, 0.078, 0.62),
    (1.80, 0.420, 0.126, 0.385, 0.132, 0.098, 0.62),
    (1.45, 0.505, 0.155, 0.462, 0.118, 0.120, 0.62),
    (1.12, 0.590, 0.190, 0.540, 0.100, 0.142, 0.62),
    (0.86, 0.655, 0.225, 0.600, 0.088, 0.165, 0.62),
    (0.60, 0.690, 0.255, 0.632, 0.082, 0.190, 0.62),
    (0.30, 0.705, 0.272, 0.645, 0.080, 0.215, 0.62),
    (0.08, 0.708, 0.275, 0.645, 0.080, 0.222, 0.60),
    (-0.02, 0.800, 0.276, 0.644, 0.080, 0.225, 0.40),
    (-0.09, 0.950, 0.276, 0.642, 0.080, 0.225, 0.38),
    (-0.16, 0.985, 0.274, 0.640, 0.080, 0.225, 0.46),
    (-0.32, 0.990, 0.270, 0.632, 0.080, 0.225, 0.52),
    (-0.58, 0.950, 0.258, 0.612, 0.081, 0.220, 0.54),
    (-0.95, 0.862, 0.238, 0.574, 0.084, 0.204, 0.52),
    (-1.35, 0.742, 0.200, 0.520, 0.090, 0.170, 0.52),
    (-1.75, 0.620, 0.146, 0.456, 0.108, 0.118, 0.55),
    (-2.05, 0.522, 0.108, 0.420, 0.144, 0.084, 0.58),
    (-2.36, 0.432, 0.072, 0.390, 0.215, 0.055, 0.62),
    (-2.50, 0.400, 0.046, 0.376, 0.268, 0.034, 0.62),
], ["top", "tw", "sh", "yb", "bw", "cr"])
P = table([
    # x      k      pw     ph     pl
    (0.90, 0.00, 0.300, 0.560, 0.440),
    (0.74, 0.00, 0.330, 0.570, 0.440),
    (0.66, 0.70, 0.470, 0.582, 0.432),
    (0.56, 1.00, 0.515, 0.586, 0.428),
    (0.30, 1.00, 0.555, 0.580, 0.418),
    (0.00, 1.00, 0.552, 0.566, 0.400),
    (-0.40, 1.00, 0.522, 0.528, 0.362),
    (-0.80, 1.00, 0.452, 0.462, 0.300),
    (-1.15, 1.00, 0.362, 0.392, 0.240),
    (-1.45, 0.85, 0.272, 0.338, 0.200),
    (-1.70, 0.00, 0.200, 0.330, 0.190),
    (-2.00, 0.00, 0.150, 0.330, 0.190),
], ["k", "pw", "ph", "pl"])

def body_half(x):
    top, tw, sh, yb, bw, cr = (T[c](x) for c in ["top", "tw", "sh", "yb", "bw", "cr"])
    k, pw, ph, pl = (P[c](x) for c in ["k", "pw", "ph", "pl"])
    k = max(0.0, min(1.0, k))
    cw = tw * cr
    rise = top - sh
    tall = max(0.0, min(1.0, (rise - 0.08) / 0.2))  # 0 on the tub, 1 on the engine cover
    head = [(0.0, top), (cw * 0.55, top - min(0.012, rise * 0.1)), (cw, top - rise * (0.14 + 0.06 * tall)),
            (cw + (tw - cw) * (0.55 + 0.1 * tall), sh + rise * (0.3 - 0.12 * tall)), (tw, sh)]
    tail = [(bw, yb + 0.018), (bw * 0.5, yb), (0.0, yb)]
    # tub only: the side falls from the shoulder to the underside
    tub = []
    for f in (0.1, 0.22, 0.36, 0.5, 0.64, 0.77, 0.88, 0.95):
        tub.append((tw + (bw - tw) * f ** 1.6, sh - (sh - yb - 0.018) * f))
    # with a pod: gully, pod top, crisp outer edge, side, then the undercut
    pw = max(pw, tw + 0.04)
    d = pw - tw
    pod = [
        (tw + 0.08 * d, ph + (sh - ph) * 0.55),
        (tw + 0.30 * d, ph + 0.004),
        (pw - 0.07, ph),
        (pw - 0.012, ph - 0.018),
        (pw, ph - 0.06),
        (pw - 0.006, pl + 0.012),
        (pw - 0.05, pl - 0.03),
        (bw + (pw - bw) * 0.3, yb + (pl - yb) * 0.28),
    ]
    mid = [(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k) for a, b in zip(tub, pod)]
    return head + mid + tail

def ring_from_half(x, half, per=0):
    pts = [V(x, s, y) for (s, y) in half]
    mirror = [V(x, -s, y) for (s, y) in half[1:-1]][::-1]
    ring = pts + mirror
    return catmull_closed(ring, per) if per else ring

xs = []
x = 2.74
while x > -2.50:
    xs.append(x)
    x -= 0.045 if -1.9 < x < 1.0 else 0.06
xs.append(-2.50)
shell = loft("body", [ring_from_half(x, body_half(x), 5) for x in xs], ["paint"])
shell.data.transform(Matrix())

def body_at(x):
    return T["tw"](x), T["sh"](x), T["top"](x)

body = shell
# cockpit opening
ck = rounded_box("ck", V(0.47, 0, 0.80), (0.90, 0.46, 0.34), "black", 3)
body = boolean(body, ck)
# airbox mouth, in the steep wall behind the driver's head
ab = rounded_box("ab", V(-0.03, 0, 0.902), (0.16, 0.17, 0.10), "black", 3)
body = boolean(body, ab)
# sidepod inlets: wide letterboxes in the pod fronts, leaning outboard
for sgn in (1, -1):
    cut = rounded_box("pi", V(0.64, sgn * 0.415, 0.512), (0.40, 0.29, 0.135), "black", 3, rot=(0, 0, sgn * -0.2))
    body = boolean(body, cut)
smooth(body, math.radians(35))

# cockpit tub interior and seat back so the opening reads as deep, not empty
link_inner = rounded_box("cockpit_in", V(0.46, 0, 0.58), (0.84, 0.40, 0.12), "black", 2)

# ================================================================== FLOOR
F = table([
    # x      w      y      lip
    (1.30, 0.20, 0.060, 0.000),
    (1.15, 0.34, 0.058, 0.004),
    (0.95, 0.54, 0.056, 0.020),
    (0.75, 0.64, 0.055, 0.034),
    (0.20, 0.665, 0.055, 0.040),
    (-0.70, 0.665, 0.056, 0.040),
    (-1.15, 0.65, 0.058, 0.036),
    (-1.42, 0.60, 0.064, 0.020),
    (-1.58, 0.52, 0.074, 0.008),
    (-1.80, 0.50, 0.100, 0.004),
    (-2.10, 0.49, 0.160, 0.002),
    (-2.38, 0.48, 0.230, 0.000),
], ["w", "y", "lip"])
def floor_ring(x):
    w, y, lip, t = F["w"](x), F["y"](x), F["lip"](x), 0.018
    half = [
        (0.0, y + t), (w - 0.10, y + t), (w - 0.035, y + t + lip * 0.55), (w - 0.006, y + t + lip),
        (w, y + lip * 0.9), (w - 0.03, y + lip * 0.3), (w - 0.10, y), (0.0, y),
    ]
    return ring_from_half(x, half)
fx = [1.30 - i * 0.05 for i in range(int((1.30 + 2.38) / 0.05) + 1)]
floor = loft("floor", [floor_ring(x) for x in fx], ["carbon"])
subsurf(floor, 1)
smooth(floor, math.radians(50))
# diffuser side walls and strakes under the kick-up
for s in (-0.46, -0.24, 0.0, 0.24, 0.46):
    plate("strake", [(-1.60, 0.078), (-2.38, 0.236), (-2.38, 0.16), (-1.80, 0.06)], s, 0.012, "carbon", 0.003)
# floor fences at the leading edge
for s in (0.18, 0.28, 0.38, 0.48):
    for sg in (1, -1):
        plate("fence", [(1.20 - s * 0.6, 0.064), (0.40, 0.064), (0.40, 0.015), (1.05 - s * 0.6, 0.012)], sg * s, 0.008, "carbon", 0.002)

# ================================================================== FRONT WING
FW_X = 2.98
def fw_element(name, i, mat):
    st = []
    N = 26
    for k in range(N + 1):
        s = -0.86 + 1.72 * k / N
        u = abs(s) / 0.86
        spoon = u ** 3
        if i == 0:
            x0 = FW_X + 0.02 - 0.06 * u
            y = 0.072 + 0.022 * spoon
            c = 0.30 - 0.04 * u
            a = 0.04 + 0.06 * u
        else:
            x0 = FW_X - 0.17 - 0.11 * (i - 1) - 0.02 * u + (0.08 * (1 - u) if i == 1 else 0.05 * (1 - u))
            y = 0.118 + 0.065 * (i - 1) + (0.05 + 0.035 * i) * spoon + 0.01 * (1 - u)
            c = 0.17 - 0.03 * (i - 1) + 0.04 * u
            a = 0.30 + 0.24 * (i - 1) + 0.1 * u
        st.append((x0, s, y, c, a, 0.09 if i == 0 else 0.1, 0.07, 0.0))
    return wing(name, st, mat)
fw0 = fw_element("fw0", 0, "carbon")
fw1 = fw_element("fw1", 1, "paint")
fw2 = fw_element("fw2", 2, "accent")
for sg in (1, -1):
    plate("fw_end", [(FW_X + 0.05, 0.035), (FW_X - 0.42, 0.035), (FW_X - 0.47, 0.10), (FW_X - 0.42, 0.29),
                     (FW_X - 0.30, 0.31), (FW_X - 0.10, 0.22), (FW_X + 0.04, 0.10)], sg * 0.875, 0.016, "paint", 0.006, round_=4)
    plate("fw_foot", [(FW_X - 0.02, 0.03), (FW_X - 0.42, 0.03), (FW_X - 0.42, 0.045), (FW_X - 0.02, 0.045)], sg * 0.80, 0.14, "carbon", 0.004)
# nose pillars to the mainplane
for sg in (1, -1):
    plate("fw_pylon", [(2.86, 0.09), (2.60, 0.09), (2.56, 0.18), (2.72, 0.19)], sg * 0.04, 0.012, "carbon", 0.003)

# ================================================================== REAR WING
RW_X = -2.28
def rw_element(name, x_le, y, chord, angle, thick, mat, half=0.47, R=0.11, drop=0.10):
    """Span path: flat centre, then a radius R rolling down into the endplate."""
    st = []
    flat = half - R
    N = 40
    for k in range(N + 1):
        t = -1 + 2 * k / N
        L = abs(t) * (flat + R * math.pi / 2 + drop)
        sg = 1 if t >= 0 else -1
        if L <= flat:
            s, yy, roll = L, 0.0, 0.0
        elif L <= flat + R * math.pi / 2:
            phi = (L - flat) / R
            s, yy, roll = flat + R * math.sin(phi), -R * (1 - math.cos(phi)), phi
        else:
            s, yy, roll = half, -R - (L - flat - R * math.pi / 2), math.pi / 2
        st.append((x_le, sg * s, y + yy, chord, angle, thick, 0.06, sg * roll))
    return wing(name, st, mat, 12)
rw0 = rw_element("rw0", RW_X, 0.87, 0.32, 0.12, 0.10, "carbon")
rw1 = rw_element("rw1", RW_X - 0.25, 0.985, 0.19, 0.42, 0.11, "accent", R=0.09, drop=0.04)
for sg in (1, -1):
    plate("rw_end", [(RW_X + 0.05, 0.60), (RW_X + 0.05, 0.92), (RW_X + 0.03, 1.00), (RW_X - 0.04, 1.07), (RW_X - 0.14, 1.10),
                     (RW_X - 0.44, 1.10), (RW_X - 0.49, 1.09), (RW_X - 0.50, 1.04), (RW_X - 0.50, 0.80), (RW_X - 0.47, 0.72),
                     (RW_X - 0.36, 0.64), (RW_X - 0.18, 0.60), (RW_X - 0.05, 0.595)], sg * 0.485, 0.016, "paint", 0.006, round_=3)
# swan neck pylon and the beam wing
plate("rw_pylon", [(-2.12, 0.46), (-2.30, 0.46), (-2.44, 0.80), (-2.46, 0.95), (-2.34, 0.97), (-2.24, 0.78)], 0.0, 0.026, "carbon", 0.006, round_=4)
for i in range(2):
    st = [(-2.30 - i * 0.13, -0.36 + 0.72 * k / 10, 0.415 + i * 0.05, 0.15 - i * 0.03, 0.2 + i * 0.25, 0.1, 0.06, 0) for k in range(11)]
    wing("beam%d" % i, st, "carbon", 10)
for sg in (1, -1):
    plate("beam_end", [(-2.22, 0.36), (-2.62, 0.36), (-2.62, 0.52), (-2.22, 0.50)], sg * 0.37, 0.012, "carbon", 0.003)
lamp = rounded_box("lamp", V(-2.53, 0, 0.31), (0.03, 0.14, 0.05), "lamp", 1)
exhaust = tube("exhaust", [(-2.30, 0, 0.36), (-2.52, 0, 0.38)], 0.04, "metal")

# ================================================================== FIN, T-CAM, MIRRORS
plate("fin", [(-0.42, 0.95), (-0.60, 1.005), (-1.80, 0.76), (-1.98, 0.64), (-1.90, 0.52), (-0.90, 0.82)], 0.0, 0.01, "fin", 0.004, round_=4)
tcam = rounded_box("tcam", V(-0.20, 0, 1.0), (0.16, 0.05, 0.045), "tcam", 2)
for sg in (1, -1):
    housing = rounded_box("mirror", V(0.60, sg * 0.50, 0.705), (0.075, 0.2, 0.072), "paint", 3)
    glass = rounded_box("glass", V(0.565, sg * 0.50, 0.705), (0.008, 0.17, 0.054), "mirror", 2)
    tube("mstalk", [(0.58, sg * 0.45, 0.57), (0.60, sg * 0.47, 0.67)], 0.014, "carbon", flat=0.4)

# ================================================================== HALO + DRIVER
def catmull_open(pts, per=8):
    P = [Vector(p) for p in pts]
    P = [P[0] * 2 - P[1]] + P + [P[-1] * 2 - P[-2]]
    out = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        for q in range(per):
            t = q / per
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(P[-2])
    return [tuple(v) for v in out]
halo_pts = [(-0.10, 0.278, 0.66), (-0.085, 0.272, 0.80), (-0.05, 0.264, 0.905), (0.06, 0.255, 0.945), (0.26, 0.240, 0.958),
            (0.45, 0.185, 0.962), (0.565, 0.09, 0.962), (0.595, 0.0, 0.962)]
halo_pts = halo_pts + [(x, -s, y) for (x, s, y) in reversed(halo_pts[:-1])]
tube("halo", catmull_open(halo_pts, 6), 0.027, "paint", res=10)
tube("halo_c", catmull_open([(0.59, 0, 0.962), (0.68, 0, 0.92), (0.78, 0, 0.80), (0.84, 0, 0.68), (0.86, 0, 0.62)], 6), 0.026, "paint", flat=0.6, res=10)

bm = bmesh.new()
bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=32, radius=0.13)
for f in bm.faces:
    c = f.calc_center_median()
    if c.x > 0.045 and -0.035 < c.z < 0.035 and abs(c.y) < 0.105:
        f.material_index = 2  # visor
    elif -0.012 < c.z - (-0.25 * c.x) < 0.035 and c.z > -0.02:
        f.material_index = 1  # band
for v in bm.verts:
    v.co.x *= 1.12; v.co.y *= 0.93; v.co.z *= 0.96
    v.co += Vector((0.21, 0, 0.865))
helmet = mesh_obj("helmet", bm, ["helmet", "helmet2", "visor"])
smooth(helmet, math.radians(80))

# ================================================================== WHEELS + SUSPENSION
R, RIM = 0.36, 0.228
FX, RX = 1.78, -1.78
def tyre_profile(w):
    h = w / 2
    pts = [(RIM, h - 0.03), (RIM + 0.012, h - 0.004), (RIM + 0.05, h + 0.008), (RIM + 0.09, h + 0.012)]
    for i in range(7):
        a = i / 6 * math.pi / 2
        pts.append((R - 0.04 + 0.04 * math.sin(a), h - 0.04 + 0.04 * math.cos(a) + 0.012 * (1 - math.sin(a))))
    pts.append((R, h * 0.45)); pts.append((R + 0.002, 0.0))
    full = pts + [(r, -w_) for (r, w_) in reversed(pts[:-1])]
    return full
def tyre_mat(prof):
    def f(j):
        r0, r1 = prof[j][0], prof[j + 1][0]
        r = (r0 + r1) / 2
        side = abs(prof[j][1]) > 0.05
        if side and 0.293 < r < 0.312: return 1
        return 0
    return f
def rim_profile(w):
    h = w / 2
    return [(0.0, h - 0.035), (0.03, h - 0.035), (0.034, h - 0.05), (0.06, h - 0.052), (0.15, h - 0.04), (0.20, h - 0.028),
            (0.214, h - 0.014), (0.222, h - 0.012), (RIM + 0.004, h - 0.02), (RIM, h - 0.06), (RIM - 0.01, -h + 0.06),
            (RIM + 0.004, -h + 0.02), (0.222, -h + 0.012), (0.20, -h + 0.03), (0.06, -h + 0.05), (0.0, -h + 0.05)]
def rim_mat(prof):
    def f(j):
        r = (prof[j][0] + prof[j + 1][0]) / 2
        if r > 0.208: return 1  # metal lip
        if 0.165 < r < 0.19: return 2  # painted ring
        return 0
    return f
wheels = []
for (x, z, w, tag) in ((FX, 0.79, 0.30, "F"), (RX, 0.78, 0.40, "R")):
    for sg, side in ((1, "L"), (-1, "R")):
        c = V(x, sg * z, R)
        tp = tyre_profile(w)
        t = lathe("tyre", tp, c, mats=("rubber", "stripe"), mat_of=tyre_mat(tp), segs=72)
        rp = rim_profile(w)
        if sg < 0:
            rp = [(r, -ww) for (r, ww) in rp]
        rm = lathe("rim", rp, c, mats=("wheelcover", "rim", "accent"), mat_of=rim_mat(rp), segs=72)
        wh = join([t, rm], "wheel_%s%s" % (tag, side))
        # put the origin on the hub so the wheel can spin
        wh.data.transform(Matrix.Translation(-c))
        wh.location = c
        wheels.append(wh)
        # suspension: aerofoil-flat wishbones, push/pull rod, track rod
        hub_s = sg * (z - w / 2 - 0.035)
        d = 0.26
        def pick(xx, frac):
            tw_, sh_, top_ = body_at(xx)
            yb_ = T["yb"](xx)
            return (xx, sg * (tw_ * 0.92), yb_ + (sh_ - yb_) * frac)
        legs = [(pick(x + d, 0.92), (x, hub_s, 0.50)), (pick(x - d, 0.92), (x, hub_s, 0.50)),
                (pick(x + d, 0.25), (x, hub_s, 0.19)), (pick(x - d, 0.25), (x, hub_s, 0.19)),
                (pick(x + 0.12, 0.85), (x + 0.03, hub_s, 0.22)), (pick(x + 0.16, 0.55), (x + 0.12, hub_s, 0.34))]
        for (a, b) in legs:
            tube("susp", [a, b], 0.022, "carbon", flat=0.36)
        # upright, hidden inside the rim but visible behind it
        rounded_box("upright", V(x, hub_s + sg * 0.01, R), (0.12, 0.05, 0.36), "carbon", 2)
        # front: brake duct drum behind the wheel cover
        tube("drum", [(x, sg * (z - w / 2 + 0.02), R), (x, sg * (z - w / 2 - 0.06), R)], 0.15, "carbon")

# ------------------------------------------------------------------ tidy
for o in list(col.objects):
    if o.type == "MESH" and o.data.users == 1 and not o.name.startswith("wheel_"):
        pass
# merge everything static by material-agnostic join into a few named parts
static = [o for o in col.objects if o.type == "MESH" and not o.name.startswith("wheel_") and o.name not in ("body", "helmet")]
parts = join(static, "parts")
for o in (body, parts, helmet):
    smooth(o, math.radians(35)) if o is not parts else None
stats = {o.name: len(o.data.polygons) for o in col.objects if o.type == "MESH"}
print("POLYS", stats, sum(stats.values()))

# ================================================================== AO BAKE
if BAKE:
    ground = bpy.data.meshes.new("ground")
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=8); bm.to_mesh(ground); bm.free()
    gobj = link(bpy.data.objects.new("ground", ground))
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 48
    scene.cycles.device = "CPU"
    world = bpy.data.worlds.new("w"); scene.world = world
    world.light_settings.distance = 0.45
    targets = [o for o in col.objects if o.type == "MESH" and o is not gobj]
    for o in targets:
        a = o.data.color_attributes.new("AO", "BYTE_COLOR", "CORNER")
        o.data.color_attributes.active_color = a
    bpy.ops.object.select_all(action="DESELECT")
    for o in targets:
        o.select_set(True)
    bpy.context.view_layer.objects.active = targets[0]
    scene.render.bake.target = "VERTEX_COLORS"
    bpy.ops.object.bake(type="AO")
    bpy.data.objects.remove(gobj)

# ================================================================== PREVIEW RENDERS
if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    scene.render.engine = "BLENDER_WORKBENCH"
    sh = scene.display.shading
    sh.light = "STUDIO"
    sh.color_type = "VERTEX" if (BAKE and "--ao" in argv) else "MATERIAL"
    sh.show_cavity = True
    sh.cavity_type = "BOTH"
    sh.show_shadows = True
    sh.show_specular_highlight = True
    scene.render.resolution_x, scene.render.resolution_y = 1400, 760
    scene.render.film_transparent = False
    world = scene.world or bpy.data.worlds.new("w"); scene.world = world
    world.color = (0.85, 0.84, 0.8)
    cam = bpy.data.cameras.new("cam"); cam.lens = 55
    co = link(bpy.data.objects.new("cam", cam)); scene.camera = co
    views = {"q34": (35, 14, 8.5), "side": (90, 4, 8.5), "front": (0, 8, 7.5), "top": (90, 80, 9), "rear34": (150, 18, 8.5), "low": (25, 4, 6.0)}
    want = (arg("--views") or ",".join(views)).split(",")
    for name in want:
        yaw, pitch, dist = views[name]
        yr, pr = math.radians(yaw), math.radians(pitch)
        tgt = Vector((0.15, 0, 0.42))
        # yaw measured from the nose (+X) toward the driver's left (+Y)
        pos = tgt + Vector((math.cos(pr) * math.cos(yr), math.cos(pr) * math.sin(yr), math.sin(pr))) * dist
        co.location = pos
        co.rotation_euler = (tgt - pos).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(PREVIEW, name + ".png")
        bpy.ops.render.render(write_still=True)

# ================================================================== EXPORT
if GLB:
    os.makedirs(os.path.dirname(GLB), exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    for o in col.objects:
        if o.type != "MESH":
            o.select_set(False)
    bpy.ops.export_scene.gltf(
        filepath=GLB, export_format="GLB", use_selection=True, export_apply=True,
        export_yup=True, export_texcoords=False, export_normals=True,
        export_vertex_color="ACTIVE", export_materials="EXPORT",
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
        export_draco_position_quantization=14, export_draco_normal_quantization=10, export_draco_color_quantization=8,
    )
    print("GLB", GLB, os.path.getsize(GLB))
