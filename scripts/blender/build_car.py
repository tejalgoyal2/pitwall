# The Pit Wall car, sculpted in Blender from code.
#
#   npm run car                       build + bake + export public/models/car.glb
#   ... -- --preview DIR --views hero,side   render studio previews while iterating
#
# Bodywork is one implicit surface (sculpt.py): nose, tub, sidepods and engine
# cover are separate superellipse lofts blended with smooth minimums, then the
# inlets, cockpit and airbox are carved out of it. Wings are aerofoils swept
# along their span; wheels are lathed; everything else is struts and plates.
# Proportions follow the 2026 rules: 3.4 m wheelbase, 1.9 m wide.
#
# Car frame (Blender): +X forward, +Y left, +Z up, metres, wheels on z = 0.
import bpy, bmesh, math, sys, os
import numpy as np
from mathutils import Vector, Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sculpt import Field, pchip, spline, blur, smin, smax

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def arg(k, d=None): return argv[argv.index(k) + 1] if k in argv else d
PREVIEW, GLB = arg("--preview"), arg("--glb")
VOX = float(arg("--vox", "0.008"))
SAMPLES = int(arg("--samples", "20"))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
COL = scene.collection

XF, XR = 1.70, -1.70                 # axles
RF, RR, WF, WR = 0.352, 0.356, 0.285, 0.380
YF, YR = 0.95 - WF / 2, 0.95 - WR / 2

# ------------------------------------------------------------------ materials (preview look only; the site re-paints by name)
PREV = {  # colour, metallic, roughness, coat
    "flap": ((0.80, 0.02, 0.015), 0, .32, 1.0), "flapR": ((0.80, 0.02, 0.015), 0, .32, 1.0), "epF": ((0.80, 0.02, 0.015), 0, .32, 1.0), "epR": ((0.80, 0.02, 0.015), 0, .32, 1.0),
    "paint": ((0.80, 0.02, 0.015), 0.0, 0.32, 1.0), "wing": ((0.80, 0.02, 0.015), 0, .32, 1.0), "carbon": ((0.018, 0.018, 0.02), 0, .38, .35),
    "black": ((0.004, 0.004, 0.005), 0, .8, 0), "rubber": ((0.014, 0.014, 0.015), 0, .62, 0), "rim": ((0.10, 0.10, 0.11), .9, .28, 0),
    "disc": ((0.05, 0.045, 0.045), .3, .5, 0), "metal": ((0.55, 0.55, 0.57), 1, .25, 0), "titan": ((0.33, 0.28, 0.25), 1, .35, 0),
    "helmet": ((0.9, 0.9, 0.9), 0, .2, 1), "visor": ((0.01, 0.01, 0.015), .6, .06, 1), "mirror": ((0.8, 0.82, 0.85), 1, .03, 0),
    "lamp": ((0.9, 0.02, 0.01), 0, .3, 1), "seat": ((0.03, 0.03, 0.033), 0, .85, 0), "suit": ((0.06, 0.06, 0.07), 0, .8, 0), "band": ((0.95, .75, .05), 0, .55, 0),
}
MATS = {}
for k, (c, mt, ro, cc) in PREV.items():
    m = bpy.data.materials.new(k); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"].inputs
    b["Base Color"].default_value = (*c, 1); b["Metallic"].default_value = mt; b["Roughness"].default_value = ro
    b["Coat Weight"].default_value = cc; b["Coat Roughness"].default_value = 0.04
    MATS[k] = m


def add(name, verts, faces, mat, smooth=True, angle=35):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(map(float, v)) for v in verts], [], faces)
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    me.materials.append(MATS[mat])
    ob = bpy.data.objects.new(name, me); COL.objects.link(ob)
    if smooth: me.shade_smooth(); soft(ob, angle)
    return ob


def soft(ob, angle=35):
    me = ob.data
    me.shade_smooth()
    me.set_sharp_from_angle(angle=math.radians(angle))


def mirror(ob):
    """Bake a mirrored copy (y -> -y) into the same object."""
    me = ob.data
    bm = bmesh.new(); bm.from_mesh(me)
    g = bmesh.ops.duplicate(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:])["geom"]
    vs = [e for e in g if isinstance(e, bmesh.types.BMVert)]
    fs = [e for e in g if isinstance(e, bmesh.types.BMFace)]
    for v in vs: v.co.y = -v.co.y
    bmesh.ops.reverse_faces(bm, faces=fs)
    bm.to_mesh(me); bm.free()
    return ob


def bevel(ob, w, seg=2, angle=40):
    m = ob.modifiers.new("b", "BEVEL"); m.width = w; m.segments = seg; m.limit_method = "ANGLE"; m.angle_limit = math.radians(angle)
    m.harden_normals = False
    apply(ob); return ob


def apply(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    old = ob.data; ob.modifiers.clear(); ob.data = me; bpy.data.meshes.remove(old)


# ================================================================== bodywork
TUB = [  # x, yc, half width, bottom, widest, top, n top, n bottom
    (2.68, 0, .062, .160, .182, .204, 2.4, 2.3), (2.58, 0, .086, .148, .186, .228, 2.5, 2.4), (2.35, 0, .106, .156, .222, .294, 2.7, 2.5),
    (2.05, 0, .128, .190, .290, .390, 3.0, 2.7), (1.70, 0, .152, .208, .350, .486, 3.6, 3.0), (1.35, 0, .180, .190, .400, .554, 4.0, 3.0),
    (1.05, 0, .232, .140, .430, .592, 3.6, 3.0), (.70, 0, .290, .085, .440, .618, 3.2, 3.2), (.30, 0, .345, .060, .440, .640, 3.0, 3.6),
    (-.10, 0, .365, .050, .440, .665, 2.8, 4.0), (-.50, 0, .340, .050, .430, .660, 2.4, 4.0), (-.90, 0, .280, .050, .400, .600, 2.2, 3.6),
    (-1.30, 0, .205, .060, .350, .500, 2.2, 3.0), (-1.70, 0, .140, .110, .300, .420, 2.2, 2.6), (-2.06, 0, .080, .200, .290, .372, 2.2, 2.2),
]
COVER = [
    (-.215, 0, .118, .500, .850, .957, 2.7, 2.2), (-.33, 0, .138, .470, .830, .968, 2.6, 2.2), (-.55, 0, .146, .430, .770, .950, 2.3, 2.1),
    (-.85, 0, .134, .400, .670, .880, 2.0, 2.0), (-1.15, 0, .110, .360, .570, .778, 1.9, 2.0), (-1.45, 0, .086, .330, .480, .668, 1.9, 2.0),
    (-1.75, 0, .068, .290, .410, .566, 1.9, 2.0), (-2.06, 0, .054, .260, .350, .470, 2.0, 2.0),
]
POD = [
    (.470, .560, .180, .432, .515, .594, 4.2, 3.2), (.36, .556, .198, .412, .520, .609, 4.4, 2.8), (.12, .548, .216, .352, .508, .608, 4.2, 2.4),
    (-.20, .518, .226, .262, .462, .575, 3.8, 2.3), (-.55, .455, .224, .168, .380, .506, 3.2, 2.3), (-.90, .372, .204, .098, .285, .408, 2.7, 2.4),
    (-1.20, .290, .166, .068, .210, .312, 2.4, 2.5), (-1.50, .222, .122, .062, .166, .240, 2.2, 2.4), (-1.80, .175, .090, .080, .160, .222, 2.0, 2.2),
]
INLET = [(.60, .558, .150, .452, .517, .573, 3.6, 3.4), (.47, .556, .150, .452, .517, .573, 3.6, 3.4), (.32, .545, .136, .455, .515, .565, 3.0, 3.0), (.10, .52, .100, .455, .505, .545, 2.6, 2.6)]
AIRIN = [(-.12, 0, .088, .828, .880, .935, 2.8, 2.6), (-.215, 0, .088, .828, .880, .935, 2.8, 2.6), (-.36, 0, .078, .826, .876, .925, 2.6, 2.4), (-.55, 0, .05, .83, .87, .905, 2.4, 2.4)]


def build_body():
    S = Field((-2.24, 2.76), .84, (.02, 1.06), VOX)
    f = S.loft(TUB, cap=.03)
    f = smin(f, S.loft(COVER, cap=.012), .085)
    f = smin(f, S.loft(POD, cap=.018), .052)
    # the deep undercut: air is swept under the pod and along the floor
    under = S.ellipsoid((.36, .71, .205), (.92, .315, .222), 2.3)
    f = smax(f, -under, .05)
    f = blur(f, 3)
    global PAINT_FIELD
    PAINT_FIELD = (S, f.copy())          # the skin before anything is cut into it: paint is measured on this
    # shark fin
    fin_top = spline([-.80, -1.1, -1.5, -1.9, -2.12], [.86, .862, .800, .700, .635])(S.x)[:, None, None]
    fin = np.maximum(np.maximum(np.abs(S.Y) - .0085, S.Z - fin_top), np.maximum(-2.12 - S.X, S.X + .70)).astype(np.float32)
    f = smin(f, np.maximum(fin, .45 - S.Z).astype(np.float32), .028)
    # cockpit opening
    q = ((np.abs((S.X - .235) / np.where(S.X > .235, .47, .40)) ** 2.5 + (S.Y / .247) ** 2.5) ** (1 / 2.5) - 1)
    hole = S.dist(np.broadcast_to(q, S.shape).astype(np.float32).copy())
    f = smax(f, -np.maximum(hole, .30 - S.Z).astype(np.float32), .016)
    f = smax(f, -S.loft(INLET, cap=.01), .009)
    f = smax(f, -S.loft(AIRIN, cap=.01), .007)
    # cooling exits, sliced into the tail beside the gearbox
    f = smax(f, -S.capsule((-1.55, .255, .315), (-2.02, .13, .345), .038, .052, (1, 1, .8)), .02)
    ob = S.mesh(f, "body", int(arg("--tris", "48000")))
    ob.data.materials.append(MATS["paint"])
    return ob


def tube_from_rows(rows, name, scale=.97, mat="black", n=36, close_end=True):
    """Inside skin for a carved duct, so the hole has clean black walls."""
    r = [pchip([q[0] for q in rows], [q[i] for q in rows]) for i in range(1, 8)]
    xs = np.linspace(rows[1][0] - .006, rows[-1][0] + .004, 12)
    V, Fc = [], []
    for x in xs:
        yc, w, zb, zm, zt, nt, nb = [float(k(x)) for k in r]
        for i in range(n):
            a = 2 * math.pi * i / n
            c, s = math.cos(a), math.sin(a)
            e = nt if s > 0 else nb
            h = (zt - zm) if s > 0 else (zm - zb)
            V.append((x, yc + scale * w * math.copysign(abs(c) ** (2 / e), c), zm + scale * h * math.copysign(abs(s) ** (2 / e), s)))
    for j in range(len(xs) - 1):
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n
            Fc.append((a, b, b + n, a + n))
    Fc.append(tuple(range((len(xs) - 1) * n, len(xs) * n)))
    ob = add(name, V, Fc, mat, True, 60)
    ob.data.flip_normals()
    return ob


def cockpit():
    # liner
    n, V, Fc = 48, [], []
    for z, s in ((.655, .965), (.60, .965), (.52, .95), (.42, .90), (.33, .8)):
        for i in range(n):
            a = 2 * math.pi * i / n; c, si = math.cos(a), math.sin(a)
            lx = .47 if c > 0 else .40
            V.append((.235 + s * lx * math.copysign(abs(c) ** .8, c), s * .247 * math.copysign(abs(si) ** .8, si), z - .05 * max(0, c) * (z > .5)))
    for j in range(4):
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n
            Fc.append((a, b, b + n, a + n))
    Fc.append(tuple(range(4 * n, 5 * n)))
    ob = add("liner", V, Fc, "seat"); ob.data.flip_normals()


def small_sculpts():
    """Halo, headrest, helmet, shoulders: a finer grid around the cockpit."""
    S = Field((-.42, 1.02), .42, (.44, 1.0), .0052)
    # halo: tube along a plan curve, elliptical section
    key = [(-.255, .262, .660), (-.18, .268, .738), (-.03, .270, .806), (.16, .257, .842), (.34, .220, .856), (.49, .155, .860), (.585, .076, .860), (.612, 0, .860)]
    k = [spline(range(8), [p[i] for p in key]) for i in range(3)]
    pts = [tuple(float(c(t)) for c in k) for t in np.linspace(0, 7, 40)]
    f = S.full()
    for a, b in zip(pts[:-1], pts[1:]):
        f = np.minimum(f, S.capsule(a, b, .0235, .0235, (1.15, 1.15, 1.0)))
    pillar = S.capsule((.606, 0, .855), (.735, 0, .600), .017, .026, (1.35, .62, 1))
    f = smin(f, pillar, .035)
    f = smin(f, S.capsule((-.250, .262, .668), (-.275, .262, .610), .028, .036), .03)
    halo = S.mesh(f, "halo", 9000); halo.data.materials.append(MATS["carbon"])
    # helmet
    h = S.ellipsoid((.115, 0, .735), (.150, .118, .138), 2.25)
    h = smin(h, S.ellipsoid((.165, 0, .665), (.100, .098, .070), 2.4), .04)
    helm = S.mesh(h, "helmet", 5200); helm.data.materials.append(MATS["helmet"])
    # visor: a shell just proud of the helmet, cut by a band
    v = np.maximum(h - .0035, np.maximum(np.abs(S.Z - .742 + .10 * (S.X - .20)) - .036, .135 - S.X)).astype(np.float32)
    vis = S.mesh(v, "visor", 2400); vis.data.materials.append(MATS["visor"])
    # headrest horseshoe
    r = np.maximum(((np.abs((S.X - .10) / .30)) ** 2.6 + np.abs(S.Y / .232) ** 2.6) ** (1 / 2.6) - 1, 0) * 0
    pad = S.capsule((-.10, .165, .655), (.30, .195, .640), .042, .030, (1, .8, 1))
    pad = smin(pad, S.capsule((-.115, 0, .690), (-.105, .165, .660), .058, .045), .04)
    pad = S.mesh(pad, "headrest", 3000); pad.data.materials.append(MATS["seat"])
    # shoulders and gloves on the wheel
    s = S.capsule((.05, 0, .54), (.08, .16, .53), .085, .07)
    s = smin(s, S.capsule((.08, .16, .53), (.36, .12, .555), .045, .034), .04)
    s = S.mesh(s, "driver", 2400); s.data.materials.append(MATS["suit"])
    # steering wheel
    for sy in (1, -1):
        V, Fc = lathe([( .012, -.012), (.02, 0), (.012, .012), (.0, .0)], 14)
    w = add("swheel", *box((.022, .25, .115)), "carbon"); bevel(w, .012, 3)
    w.data.transform(Matrix.Translation((.415, 0, .585)) @ Matrix.Rotation(math.radians(-22), 4, "Y"))
    scr = add("swheel_screen", *box((.004, .085, .05)), "visor"); scr.data.transform(Matrix.Translation((.399, 0, .592)) @ Matrix.Rotation(math.radians(-22), 4, "Y"))


def box(s):
    x, y, z = (k / 2 for k in s)
    V = [(a * x, b * y, c * z) for a in (-1, 1) for b in (-1, 1) for c in (-1, 1)]
    return V, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]


def lathe(profile, n, axis_y=True, closed=True):
    """profile: (radius, y) pairs, spun around the Y axis."""
    V = [(r * math.cos(2 * math.pi * i / n), y, r * math.sin(2 * math.pi * i / n)) for r, y in profile for i in range(n)]
    m = len(profile); Fc = []
    for j in range(m if closed else m - 1):
        k = (j + 1) % m
        for i in range(n):
            Fc.append((j * n + i, j * n + (i + 1) % n, k * n + (i + 1) % n, k * n + i))
    return V, Fc


# ================================================================== aero surfaces
def naca(n, t, camber):
    """Closed aerofoil outline, chord 0..1, leading edge at 0, upper surface first."""
    pts = []
    for i in range(n + 1):
        x = 1 - (1 - math.cos(math.pi * (1 - i / n))) / 2 if False else (1 + math.cos(math.pi * i / n)) / 2
        yt = 5 * t * (.2969 * math.sqrt(x) - .126 * x - .3516 * x * x + .2843 * x ** 3 - .1036 * x ** 4)
        yc = camber * 4 * x * (1 - x)
        pts.append((x, yc + yt))
    for i in range(1, n):
        x = (1 - math.cos(math.pi * i / n)) / 2
        yt = 5 * t * (.2969 * math.sqrt(x) - .126 * x - .3516 * x * x + .2843 * x ** 3 - .1036 * x ** 4)
        pts.append((x, camber * 4 * x * (1 - x) - yt))
    return pts


def wing(name, stations, mat, t=.10, camber=-.06, n=14, span=26, sym=True):
    """stations: (y, le_x, le_z, chord, angle in degrees). Downforce wings: camber < 0, trailing edge up."""
    c = [pchip([s[0] for s in stations], [s[i] for s in stations]) for i in range(1, 5)]
    y0, y1 = stations[0][0], stations[-1][0]
    ys = [y0 + (y1 - y0) * i / span for i in range(span + 1)]
    foil = naca(n, t, camber); m = len(foil)
    V, Fc = [], []
    for y in ys:
        lx, lz, ch, an = [float(k(y)) for k in c]
        a = math.radians(an)
        for px, pz in foil:
            V.append((lx - ch * (px * math.cos(a) + pz * math.sin(a)) , y, lz + ch * (px * math.sin(a) + pz * math.cos(a))))
    for j in range(span):
        for i in range(m):
            Fc.append((j * m + i, j * m + (i + 1) % m, (j + 1) * m + (i + 1) % m, (j + 1) * m + i))
    Fc.append(tuple(range(span * m, (span + 1) * m)))
    if y0 > 1e-4: Fc.append(tuple(range(m))[::-1])
    ob = add(name, V, Fc, mat, True, 50)
    if sym: mirror(ob); weld(ob)
    soft(ob, 50)
    return ob


def weld(ob, d=1e-4):
    bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=d); bm.to_mesh(ob.data); bm.free()


def plate(name, outline, thick, place, mat, bev=.003, div=0, warp=None, sym=True):
    """A flat outline (u, v) extruded by `thick`; `place(u, v, w)` puts it in space."""
    bm = bmesh.new()
    vs = [bm.verts.new((u, v, -thick / 2)) for u, v in outline]
    f = bm.faces.new(vs)
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, verts=[e for e in r["geom"] if isinstance(e, bmesh.types.BMVert)], vec=(0, 0, thick))
    if div:
        us = [p[0] for p in outline]
        for i in range(1, div):
            u = min(us) + (max(us) - min(us)) * i / div
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(u, 0, 0), plane_no=(1, 0, 0))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    me.materials.append(MATS[mat])
    ob = bpy.data.objects.new(name, me); COL.objects.link(ob)
    if bev: bevel(ob, bev, 2, 50)
    for v in ob.data.vertices: v.co = Vector(place(*v.co))
    if sym: mirror(ob)
    bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(ob.data); bm.free()
    soft(ob, 40)
    return ob


def rounded(pts, r=.02, seg=5):
    """Round the corners of a polygon."""
    out = []; n = len(pts)
    for i in range(n):
        p0, p, p1 = (Vector(pts[(i + k) % n][:2]) for k in (-1, 0, 1))
        rr = pts[i][2] if len(pts[i]) > 2 else r
        a, b = (p0 - p), (p1 - p)
        rr = min(rr, a.length * .48, b.length * .48)
        A, B = p + a.normalized() * rr, p + b.normalized() * rr
        for k in range(seg + 1):
            t = k / seg
            out.append(tuple((1 - t) ** 2 * A + 2 * t * (1 - t) * p + t * t * B))
    return out


def strut(name, a, b, chord=.05, thick=.018, mat="carbon", ends=(1, 1), sym=True, n=10):
    """An aerofoil-section arm between two points."""
    a, b = Vector(a), Vector(b); d = (b - a)
    fw = Vector((1, 0, 0)); fw = (fw - d.normalized() * fw.dot(d.normalized())).normalized(); up = d.normalized().cross(fw)
    V, Fc = [], []
    for j, (p, s) in enumerate(((a, ends[0]), (b, ends[1]))):
        for i in range(n):
            t = 2 * math.pi * i / n
            V.append(p + fw * (math.cos(t) * chord / 2 * s) + up * (math.sin(t) * thick / 2 * s * (1 + .35 * math.cos(t))))
    for i in range(n): Fc.append((i, (i + 1) % n, n + (i + 1) % n, n + i))
    ob = add(name, V, Fc, mat, True, 80)
    if sym: mirror(ob)
    return ob


def front_wing():
    # Issue 17: at most three elements, profiles inside +-675 mm, endplate just outboard, footplate to 900 mm
    wing("fw_main", [(0, 2.760, .118, .200, 1), (.13, 2.758, .118, .200, 1), (.30, 2.735, .092, .215, 3), (.50, 2.690, .084, .205, 5), (.675, 2.635, .094, .185, 7)], "wing", .10, -.06, 16)
    wing("fw_flap1", [(.098, 2.555, .136, .120, 12), (.20, 2.540, .124, .140, 16), (.42, 2.500, .114, .152, 19), (.675, 2.438, .122, .140, 18)], "flap", .10, -.085, 14)
    wing("fw_flap2", [(.104, 2.448, .176, .098, 21), (.21, 2.420, .172, .126, 27), (.43, 2.366, .172, .140, 30), (.675, 2.306, .174, .126, 28)], "flap", .095, -.09, 14)
    wing("fw_flap3", [(.112, 2.366, .222, .070, 30), (.22, 2.318, .238, .104, 38), (.44, 2.254, .250, .118, 42), (.675, 2.204, .240, .104, 38)], "flap", .09, -.09, 14)
    # endplate: low at the front, sweeping up and outwards around the tyre
    ol = rounded([(2.655, .070, .03), (2.640, .125, .05), (2.420, .232, .12), (2.130, .322, .035), (2.075, .19, .07), (2.120, .070, .03)], .03)
    out = lambda u: .055 * max(0, min(1, (2.62 - u) / .56)) ** 1.8
    plate("fw_end", ol, .010, lambda u, v, w: (u, .682 + w + out(u) * (.35 + .65 * min(1, max(0, (v - .07) / .2))), v), "epF", .003, 14)
    # footplate: a curled shelf that carries the wing out to full width
    ol = rounded([(2.600, .690, .03), (2.520, .800, .07), (2.330, .895, .06), (2.080, .900, .04), (2.075, .700, .02)], .03)
    plate("fw_foot", ol, .009, lambda u, v, w: (u, v, .082 + w + .055 * max(0, (v - .78) / .12) ** 1.8), "carbon", .003, 10)
    wing("fw_outer", [(.735, 2.46, .150, .26, 9), (.80, 2.42, .158, .23, 13), (.885, 2.34, .172, .17, 17)], "wing", .07, -.06, 10, 8)
    ol = rounded([(2.36, .10), (2.35, .20, .05), (2.12, .235, .04), (2.09, .10)], .02)
    plate("fw_fence", ol, .007, lambda u, v, w: (u, .886 + w, v), "wing", .002)
    ol = rounded([(2.66, .11), (2.62, .20), (2.36, .21), (2.42, .11)], .02)
    plate("fw_pylon", ol, .013, lambda u, v, w: (u, .080 + w + .02 * (.2 - v), v), "carbon", .003)
    # flap actuator pods either side of the nose
    S = Field((2.24, 2.60), .18, (.10, .30), .005)
    f = S.capsule((2.52, .112, .160), (2.31, .118, .238), .014, .017)
    ob = S.mesh(f, "fw_act", 900); ob.data.materials.append(MATS["carbon"])


def rear_wing():
    # three elements across 1.15 m, 165-630 mm behind the axle, top at 880 mm above the datum
    wing("rw_main", [(0, -1.905, .752, .245, 7), (.30, -1.905, .756, .245, 7), (.50, -1.915, .776, .235, 5), (.568, -1.930, .800, .215, 3)], "wing", .09, -.075)
    wing("rw_flap1", [(0, -2.120, .800, .140, 26), (.33, -2.120, .802, .140, 26), (.568, -2.125, .820, .125, 23)], "flapR", .075, -.09)
    wing("rw_flap2", [(0, -2.222, .868, .115, 42), (.33, -2.222, .868, .115, 42), (.568, -2.222, .874, .108, 39)], "flapR", .07, -.09)
    ol = rounded([(-1.850, .680, .06), (-1.866, .872, .055), (-1.93, .905, .04), (-2.318, .945, .030), (-2.338, .80, .05), (-2.275, .62, .12), (-2.165, .43, .05), (-2.070, .43, .04), (-1.95, .575, .10)], .04)
    plate("rw_end", ol, .011, lambda u, v, w: (u, .574 + w - .050 * max(0, (.66 - v) / .26) ** 1.6, v), "epR", .003, 8)
    ol = rounded([(-2.03, .43), (-2.13, .43), (-2.13, .13), (-1.97, .13)], .02)
    plate("rw_leg", ol, .010, lambda u, v, w: (u, .518 + w + .03 * (v - .43), v), "carbon", .002)
    # twin swan-neck pylons
    ol = rounded([(-1.88, .36, .02), (-1.905, .62, .1), (-1.825, .80, .08), (-1.865, .905, .06), (-2.02, .885, .04), (-2.075, .838, .01), (-1.985, .845, .03), (-1.905, .815, .05), (-1.965, .70, .1), (-2.01, .36, .02)], .03, 6)
    plate("rw_neck", ol, .012, lambda u, v, w: (u, .066 + w, v), "carbon", .003)
    ob = add("rw_act", *box((.15, .030, .034)), "carbon"); bevel(ob, .012, 3); ob.data.transform(Matrix.Translation((-2.14, 0, .905)) @ Matrix.Rotation(math.radians(20), 4, "Y"))
    S = Field((-2.44, -1.9), .16, (.18, .5), .006)
    f = S.loft([(-1.95, 0, .078, .21, .29, .37, 3, 3), (-2.2, 0, .062, .23, .30, .36, 3, 3), (-2.38, 0, .046, .25, .305, .355, 3, 3)], cap=.015)
    ob = S.mesh(f, "crash", 1600); ob.data.materials.append(MATS["carbon"])
    ob = add("rain", *box((.012, .052, .070)), "lamp"); bevel(ob, .006, 3); ob.data.transform(Matrix.Translation((-2.387, 0, .303)))
    ob = add("rain_ep", *box((.010, .010, .15)), "lamp"); bevel(ob, .003, 2); ob.data.transform(Matrix.Translation((-2.343, .574, .82))); mirror(ob)
    V, Fc = lathe([(.052, 0), (.056, .005), (.056, .20), (.047, .20), (.046, .02), (.02, .015)], 28, closed=False)
    ob = add("exhaust", V, Fc, "titan", True, 40)
    ob.data.transform(Matrix.Translation((-1.98, 0, .425)) @ Matrix.Rotation(math.radians(8), 4, "Y") @ Matrix.Rotation(math.radians(90), 4, "Z"))


def floor():
    edge = pchip([.98, .90, .74, .50, .10, -.40, -.80, -1.05, -1.22, -1.50, -2.10], [.30, .47, .62, .70, .725, .725, .705, .64, .555, .515, .50])
    xs = np.concatenate([np.linspace(.98, .5, 14), np.linspace(.44, -1.3, 26), np.linspace(-1.36, -2.10, 16)])
    ny = 18; V, Fc = [], []
    def z(x, u, e):
        front = max(0, (x - .45) / .53)
        lift = .075 * front ** 1.6 * (.35 + .65 * u)
        curl = .022 * max(0, (u - .86) / .14) ** 2 * (1 if x > -1.1 else 0)
        dif = .20 * max(0, (-1.42 - x) / .68) ** 1.25 * (1 - .15 * u)
        return .046 + lift + curl + dif
    for x in xs:
        e = float(edge(x))
        for j in range(ny + 1):
            u = (j / ny) ** .8
            V.append((x, u * e, z(x, u, e)))
    for i in range(len(xs) - 1):
        for j in range(ny):
            a = i * (ny + 1) + j
            Fc.append((a, a + 1, a + ny + 2, a + ny + 1))
    ob = add("floor", V, Fc, "carbon"); mirror(ob); weld(ob)
    m = ob.modifiers.new("s", "SOLIDIFY"); m.thickness = .016; m.offset = 0; apply(ob)
    bevel(ob, .004, 2, 50); soft(ob, 40)
    # plank
    p = add("plank", *box((2.6, .30, .012)), "black"); p.data.transform(Matrix.Translation((-.35, 0, .030)))
    # inlet fences
    for i, y in enumerate((.36, .45, .54)):
        x0 = .99 - i * .06
        ol = rounded([(x0, .055), (x0 + .02, .165 - i * .008), (x0 - .30, .125), (x0 - .36, .05)], .025)
        plate(f"fence{i}", ol, .007, lambda u, v, w, y=y, x0=x0: (u, y + w + .16 * max(0, x0 - u) ** 1.4 * 1.3, v), "carbon", .0015, 6)
    # wake boards: curved turning vanes ahead of the sidepods (650-1350 mm behind the front axle), each with a cut-back foot
    for i, (x0, x1, y, h, out) in enumerate(((1.04, .66, .700, .350, .10), (.76, .42, .770, .245, .070), (.94, .66, .590, .270, .09))):
        ol = rounded([(x0 - .05, .068, .02), (x0, h * .60, .08), (x0 - .055, h, .05), (x1 + .10, h * .62, .10), (x1, h * .44, .03), (x1 - .02, .082, .02)], .02)
        plate(f"board{i}", ol, .0065, lambda u, v, w, y=y, x0=x0, x1=x1, out=out: (u, y + w + out * ((x0 - u) / (x0 - x1)) ** 1.7 - .06 * (v - .1), v), "carbon", .0018, 12)
    strut("boardstay", (.965, .690, .330), (.86, .262, .470), .032, .008); strut("boardfoot", (.60, .800, .10), (.58, .60, .062), .05, .008)
    # diffuser strakes
    for i, y in enumerate((.17, .30, .42)):
        ol = rounded([(-1.50, .035), (-1.55, .06), (-2.09, .235), (-2.10, .07), (-1.95, .035)], .015)
        plate(f"strake{i}", ol, .006, lambda u, v, w, y=y: (u, y + w, v), "carbon", 0)
    # floor-edge winglet
    wing("edgewing", [(.735, -.42, .078, .36, 5), (.765, -.46, .092, .28, 7)], "carbon", .05, -.02, 8, 2)


def suspension():
    I = lambda x, y, z: (x, y, z)
    hubF, hubR = YF - .09, YR - .13
    for nm, a, b, c, t in (
        ("f_ut", (1.86, .13, .470), (1.72, hubF, .490), .062, .017), ("f_ur", (1.38, .16, .505), (1.68, hubF, .490), .062, .017),
        ("f_lt", (1.92, .13, .265), (1.74, hubF, .200), .070, .018), ("f_lr", (1.36, .17, .270), (1.68, hubF, .200), .070, .018),
        ("f_push", (1.62, .15, .485), (1.71, hubF - .02, .235), .050, .020), ("f_steer", (1.98, .13, .300), (1.86, hubF, .285), .050, .015),
        ("r_ut", (-1.36, .12, .435), (-1.66, hubR, .470), .070, .018), ("r_ur", (-1.92, .09, .400), (-1.74, hubR, .470), .060, .018),
        ("r_lt", (-1.30, .13, .215), (-1.66, hubR, .200), .075, .020), ("r_lr", (-1.95, .09, .235), (-1.76, hubR, .200), .065, .018),
        ("r_push", (-1.45, .12, .400), (-1.68, hubR - .02, .225), .045, .020)):
        strut(nm, a, b, c, t)
    V, Fc = lathe([(.0, .10), (.033, .10), (.033, .56), (.0, .56)], 16, closed=False)
    ob = add("driveshaft", V, Fc, "metal", True, 40); ob.data.transform(Matrix.Translation((XR, 0, .345))); mirror(ob)


def wheel(tag, x, y, R, W, mat_side=1):
    """One wheel around the Y axis with the outside at +y. Pivot at the hub, so it can spin and come off."""
    h = W / 2; rr = .236; n = 72
    # tyre: gently crowned tread, tight shoulder, bulged wall tucking into the rim
    prof = [(rr, -h * .80), (rr + .012, -h * .90), (rr + .040, -h * .985), (R - .060, -h * 1.0), (R - .034, -h * .985), (R - .016, -h * .945), (R - .005, -h * .875), (R - .0015, -h * .78), (R - .003, -h * .772), (R - .0005, -h * .764),
            (R, -h * .40), (R + .0008, 0), (R, h * .40), (R - .0005, h * .764), (R - .003, h * .772), (R - .0015, h * .78), (R - .005, h * .875), (R - .016, h * .945), (R - .034, h * .985), (R - .060, h * 1.0), (rr + .040, h * .985), (rr + .012, h * .90), (rr, h * .80)]
    root = bpy.data.objects.new(f"wheel_{tag}", None); COL.objects.link(root); root.location = (x, y, R)
    def part(nm, V, Fc, mat, ang=40):
        ob = add(f"{nm}_{tag}", V, Fc, mat, True, ang); ob.parent = root; return ob
    V, Fc = lathe(prof, n, closed=False); part("tyre", V, Fc, "rubber", 60)
    # compound ring printed on the wall
    V, Fc = lathe([(R - .050, h * 1.004), (R - .040, h * .999), (R - .038, h * .997)], n, closed=False)
    # rim barrel with a rolled lip
    V, Fc = lathe([(rr + .010, h * .86), (rr + .013, h * .905), (rr + .004, h * .925), (rr - .010, h * .90), (rr - .016, h * .80), (rr - .024, h * .30), (rr - .020, -h * .85), (rr + .010, -h * .86)], n, closed=False)
    part("barrel", V, Fc, "rim", 35)
    # face: ten slim spokes that split in two towards the lip
    bm = bmesh.new()
    zf = h * .78; ns = 10
    for i in range(ns):
        a = 2 * math.pi * i / ns
        for s in (-1, 1):
            pts = []
            for rad, off, wd, d in ((.040, .004, .013, zf - .050), (.110, .009, .0085, zf - .018), (.170, .020, .0075, zf - .002), (rr - .012, .034, .0085, zf + .006)):
                for o in (-1, 1):
                    for dz in (0, -.022):
                        ang = a + s * (off + o * wd * (1 if o * s > 0 else .8)) / rad
                        pts.append(bm.verts.new((rad * math.cos(ang), d + dz, rad * math.sin(ang))))
            for k in range(3):
                q = pts[k * 4:k * 4 + 8]
                for f in ((0, 2, 6, 4), (1, 5, 7, 3), (0, 4, 5, 1), (2, 3, 7, 6)):
                    bm.faces.new([q[j] for j in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("spokes"); bm.to_mesh(me); bm.free(); me.materials.append(MATS["rim"])
    sp = bpy.data.objects.new(f"spokes_{tag}", me); COL.objects.link(sp); bevel(sp, .0022, 2, 30); soft(sp, 40); sp.parent = root
    V, Fc = lathe([(0, zf - .03), (.050, zf - .032), (.056, zf - .044), (.056, zf - .075), (0, zf - .075)], 40, closed=False); part("hub", V, Fc, "rim", 30)
    V, Fc = lathe([(0, zf + .012), (.020, zf + .012), (.026, zf + .006), (.028, zf - .032), (0, zf - .034)], 6, closed=False); part("nut", V, Fc, "band", 20)
    # brake disc behind the spokes, and the carbon drum that hides the inside
    V, Fc = lathe([(.085, h * .28), (.168, h * .28), (.170, h * .24), (.170, h * .06), (.168, h * .02), (.085, h * .02)], 56); part("disc", V, Fc, "disc", 30)
    V, Fc = lathe([(.0, h * .0), (.205, h * .0), (.208, -h * .1), (.208, -h * .92), (.19, -h * 1.02), (0, -h * 1.02)], 48, closed=False)
    d = add(f"drum_{tag}", V, Fc, "carbon", True, 30); d.data.transform(Matrix.Translation((x, y, R)))
    return root


def wheels():
    for tag, x, y, R, W in (("FL", XF, YF, RF, WF), ("RL", XR, YR, RR, WR)):
        root = wheel(tag, x, y, R, W)
        t2 = tag[0] + "R"
        r2 = bpy.data.objects.new(f"wheel_{t2}", None); COL.objects.link(r2); r2.location = (x, -y, R)
        for ch in list(root.children) + [bpy.data.objects[f"drum_{tag}"]]:
            me = ch.data.copy()
            bm = bmesh.new(); bm.from_mesh(me)
            for v in bm.verts: v.co.y = -v.co.y
            bmesh.ops.reverse_faces(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
            o = bpy.data.objects.new(ch.name.replace(tag, t2), me); COL.objects.link(o)
            if ch.parent: o.parent = r2
    # brake scoops on the inside of the front wheels
    ol = rounded([(1.93, .25), (1.95, .45), (1.80, .52), (1.62, .50), (1.60, .24)], .05)
    plate("scoop", ol, .035, lambda u, v, w: (u, YF - WF / 2 - .025 + w, v), "carbon", .008)
    ol = rounded([(-1.46, .24), (-1.45, .46), (-1.58, .53), (-1.80, .50), (-1.80, .24)], .05)
    plate("scoopR", ol, .03, lambda u, v, w: (u, YR - WR / 2 - .02 + w, v), "carbon", .008)


def details():
    # mirrors on slim stalks
    S = Field((.40, .72), .74, (.60, .78), .005)
    f = S.loft([(.655, .590, .058, .682, .706, .730, 3, 3), (.60, .590, .074, .672, .706, .740, 3.4, 3.4), (.560, .590, .076, .671, .706, .741, 3.6, 3.6)], cap=.008)
    m = S.mesh(f, "mirrors", 2600); m.data.materials.append(MATS["wing"])
    g = add("mirror_glass", *box((.003, .128, .050)), "mirror"); g.data.transform(Matrix.Translation((.5575, .590, .706))); mirror(g)
    strut("mstalk1", (.60, .325, .610), (.60, .545, .690), .030, .009); strut("mstalk2", (.59, .600, .600), (.59, .600, .680), .030, .008)
    # T-camera and roll-hoop blade
    S2 = Field((-.50, -.12), .20, (.93, 1.06), .005)
    f = S2.loft([(-.19, 0, .115, 1.0, 1.012, 1.024, 2.4, 2.4), (-.26, 0, .125, .994, 1.012, 1.030, 2.6, 2.6), (-.33, 0, .118, 1.002, 1.012, 1.022, 2.2, 2.2)], cap=.008)
    f = smin(f, S2.loft([(-.21, 0, .014, .94, .97, 1.01, 2, 2), (-.33, 0, .018, .94, .97, 1.01, 2, 2)], cap=.005), .02)
    c = S2.mesh(f, "tcam", 1800); c.data.materials.append(MATS["band"])
    # antennae, pitot, nose cameras
    strut("pitot", (1.30, 0, .55), (1.33, 0, .665), .012, .006, "carbon", (1.3, .8), False); strut("pitot2", (1.33, 0, .662), (1.42, 0, .664), .006, .006, "metal", (1, 1), False)
    for x in (.98, 1.12): strut(f"ant{x}", (x, 0, .57), (x - .012, 0, .655), .024, .004, "black", (1, .5), False)
    ob = add("nosecam", *box((.075, .036, .030)), "black"); bevel(ob, .008, 2); ob.data.transform(Matrix.Translation((1.98, .158, .345))); mirror(ob)
    # winglets beside the cockpit
    wing("canard", [(.30, 1.02, .520, .16, -6), (.40, .96, .535, .10, -6)], "carbon", .06, .02, 8, 4)


body = build_body()
for r, nm in ((INLET, "duct_pod"), (AIRIN, "duct_air")):
    o = tube_from_rows(r, nm)
    if nm == "duct_pod": mirror(o)
cockpit(); small_sculpts(); front_wing(); rear_wing(); floor(); suspension(); wheels(); details()

exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "finish.py")).read())
