# The Pit Wall car, sculpted in Blender from code.
#
#   npm run car                       build + bake + export public/models/car.glb
#   ... -- --preview DIR --views hero,side   render studio previews while iterating
#
# Bodywork is one implicit surface (sculpt.py): nose, tub, sidepods, airbox and
# engine cover are separate superellipse lofts blended with smooth minimums, then
# the inlets, cockpit and tail are carved out of it. Wings are aerofoils swept
# along their span; wheels are lathed; everything else is struts and plates.
# Proportions follow the 2026 rules: 3.4 m wheelbase, 1.9 m wide, and the
# reference volumes of Appendix C2 for the wings, floor boards and engine cover.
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
VOX = float(arg("--vox", "0.0066"))
SAMPLES = int(arg("--samples", "20"))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
COL = scene.collection

XF, XR = 1.70, -1.70                 # axles
RF, RR, WF, WR = 0.3535, 0.3575, 0.285, 0.380
YF, YR = 0.95 - WF / 2, 0.95 - WR / 2

# ------------------------------------------------------------------ materials (preview look only; the site re-paints by name)
PREV = {  # colour, metallic, roughness, coat
    "paint": ((0.80, 0.02, 0.015), 0.0, 0.32, 1.0), "carbon": ((0.018, 0.018, 0.02), 0, .38, .35),
    "black": ((0.004, 0.004, 0.005), 0, .8, 0), "rubber": ((0.014, 0.014, 0.015), 0, .62, 0), "rim": ((0.10, 0.10, 0.11), .9, .28, 0),
    "disc": ((0.05, 0.045, 0.045), .3, .5, 0), "metal": ((0.55, 0.55, 0.57), 1, .25, 0), "titan": ((0.33, 0.28, 0.25), 1, .35, 0),
    "visor": ((0.01, 0.01, 0.015), .6, .06, 1), "mirror": ((0.8, 0.82, 0.85), 1, .03, 0),
    "lamp": ((0.9, 0.02, 0.01), 0, .3, 1), "seat": ((0.03, 0.03, 0.033), 0, .85, 0), "wing": ((0.80, 0.02, 0.015), 0, .32, 1.0), "flap": ((0.80, 0.02, 0.015), 0, .32, 1.0), "helmet": ((0.9, 0.9, 0.9), 0, .2, 1), "kit": ((0.06, 0.06, 0.07), 0, .6, 0), "trim": ((0.80, 0.02, 0.015), 0, .32, 1.0), "cover": ((0.80, 0.80, 0.80), 0, .32, 1.0), "halo": ((0.018, 0.018, 0.02), 0, .38, .35),
    "cam": ((0.02, 0.02, 0.02), 0, .5, .3), "screen": ((0.01, 0.01, 0.015), 0, .2, 1),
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
# Heights are from the ground; the FIA reference plane sits about 40 mm above it.
# Envelope: Article C3 / Appendix C2 of the 2026 technical regulations (issue 17).
def P(*rows): return list(rows)
TUB = P(  # x, yc, half width, bottom, widest, top, n top, n bottom
    (2.958, 0, .072, .194, .220, .244, 3.0, 2.6), (2.90, 0, .093, .180, .224, .276, 3.3, 2.6), (2.75, 0, .106, .182, .258, .338, 3.5, 2.7),
    (2.50, 0, .116, .202, .318, .432, 3.4, 2.8), (2.20, 0, .128, .232, .388, .522, 3.8, 3.0), (1.93, 0, .140, .258, .440, .584, 4.2, 3.2),
    (1.70, 0, .153, .268, .464, .624, 4.4, 3.4), (1.45, 0, .172, .258, .474, .654, 4.4, 3.4), (1.23, 0, .194, .236, .480, .672, 4.2, 3.4),
    (.95, 0, .234, .190, .474, .684, 4.0, 3.4), (.70, 0, .262, .140, .464, .688, 3.8, 3.4), (.40, 0, .284, .100, .460, .690, 3.6, 3.6),
    (.05, 0, .296, .080, .460, .694, 3.2, 3.8), (-.35, 0, .290, .075, .450, .690, 2.8, 3.8), (-.80, 0, .262, .080, .430, .640, 2.4, 3.6),
    (-1.20, 0, .226, .110, .400, .580, 2.2, 3.2), (-1.62, 0, .190, .200, .400, .520, 2.2, 2.6),
)
HEAD = P((.232, 0, .282, .50, .62, .764, 3.8, 2.6), (.10, 0, .286, .50, .62, .786, 3.6, 2.6), (-.08, 0, .280, .50, .63, .800, 3.0, 2.6), (-.28, 0, .262, .48, .63, .806, 2.6, 2.4), (-.55, 0, .235, .44, .60, .790, 2.2, 2.2), (-.80, 0, .20, .42, .56, .74, 2.0, 2.0))
AIRBOX = P((-.060, 0, .116, .842, .925, 1.006, 3.0, 2.8), (-.14, 0, .124, .834, .925, 1.020, 3.0, 2.8), (-.30, 0, .124, .806, .915, 1.026, 2.8, 2.6), (-.46, 0, .112, .76, .885, 1.004, 2.5, 2.4), (-.66, 0, .088, .70, .83, .936, 2.2, 2.2), (-.88, 0, .066, .62, .76, .850, 2.0, 2.0), (-1.12, 0, .05, .58, .69, .762, 2.0, 2.0))
COVER = P(
    (-.270, 0, .190, .50, .70, .880, 2.3, 2.2), (-.50, 0, .232, .43, .63, .925, 2.0, 2.0), (-.78, 0, .262, .37, .555, .868, 1.85, 2.0),
    (-1.08, 0, .276, .335, .495, .776, 1.85, 2.1), (-1.34, 0, .268, .325, .470, .710, 1.95, 2.3), (-1.54, 0, .246, .325, .460, .664, 2.1, 2.5), (-1.665, 0, .226, .330, .455, .634, 2.2, 2.6))
POD = P(
    (.80, .474, .206, .462, .562, .640, 4.4, 3.8), (.60, .474, .228, .432, .552, .646, 4.6, 3.8), (.34, .470, .242, .305, .490, .642, 4.4, 4.0),
    (.02, .456, .256, .220, .435, .628, 3.9, 4.2), (-.34, .426, .264, .172, .380, .592, 3.5, 4.0), (-.70, .376, .254, .145, .330, .532, 3.1, 3.5),
    (-1.04, .306, .222, .134, .322, .462, 2.6, 2.5), (-1.34, .250, .186, .134, .286, .404, 2.4, 2.5), (-1.62, .210, .136, .150, .266, .350, 2.3, 2.3))
INLET = P((.90, .470, .186, .486, .552, .616, 4.0, 3.6), (.55, .470, .186, .486, .552, .616, 4.0, 3.6), (.34, .458, .166, .486, .545, .600, 3.4, 3.2), (.06, .42, .118, .48, .530, .572, 2.8, 2.8))
AIRIN = P((.02, 0, .094, .862, .928, .990, 2.9, 2.7), (-.10, 0, .096, .860, .928, .994, 2.9, 2.7), (-.30, 0, .084, .848, .915, .984, 2.7, 2.5), (-.50, 0, .05, .85, .90, .95, 2.4, 2.4))
TAILIN = P((-1.80, 0, .188, .352, .455, .598, 2.2, 2.6), (-1.60, 0, .196, .352, .457, .612, 2.2, 2.6), (-1.40, 0, .18, .37, .455, .60, 2.2, 2.4))
FIN = spline([-.38, -.55, -.69, -1.14, -1.555], [1.024, 1.024, 1.012, .945, .885])

def front_sweep(S):  # the sidepod mouth is swept back towards the tyre, and its top lip leads
    return (S.X - (.775 - (S.Y - .27) * .50 + (S.Z - .555) * .55)).astype(np.float32)

def build_body():
    S = Field((-1.78, 3.02), .80, (.02, 1.09), VOX)
    f = S.loft(TUB, cap=.022)
    pod = smax(S.loft(POD, cap=.03), front_sweep(S), .022)
    f = smin(f, S.loft(HEAD, cap=.035), .030)
    f = smin(f, S.loft(COVER, cap=.03), .070)
    f = smin(f, pod, .055)
    # the deep undercut: air is swept under the pod and along the floor
    under = S.ellipsoid((.50, .740, .130), (1.08, .320, .195), 2.5)
    f = smax(f, -under, .045)
    f = blur(f, 2)
    skin = f.copy()
    air = S.loft(AIRBOX, cap=.016)
    # a crisp join round the intake, melting into the engine cover behind it
    back = np.clip((-.17 - S.X) / .22, 0, 1); back = (back * back * (3 - 2 * back)).astype(np.float32); soft_join = blur(smin(f, air, .13), 5)
    f = (1 - back) * smin(f, air, .034) + back * soft_join
    # what holds the airbox up: a slim roll-hoop leg with daylight either side
    f = smin(f, np.maximum(S.capsule((-.150, 0, .76), (-.135, 0, .90), .036, .040, (1.9, 1, 1)), S.Z - .92).astype(np.float32), .026)
    global PAINT_FIELD
    # the skin before anything is cut into it: paint is measured on this
    PAINT_FIELD = (S, smin(skin, air, .10))
    # cockpit opening
    q = ((np.abs((S.X - .37) / np.where(S.X > .37, .44, .45)) ** 2.7 + (S.Y / .232) ** 2.7) ** (1 / 2.7) - 1)
    hole = S.dist(np.broadcast_to(q, S.shape).astype(np.float32).copy())
    f = smax(f, -np.maximum(hole, .34 - S.Z).astype(np.float32), .014)
    f = smax(f, -S.loft(INLET, cap=.01), .009)
    f = smax(f, -S.loft(AIRIN, cap=.01), .007)
    f = smax(f, -S.loft(TAILIN, cap=.01), .008)
    # moulded damper cover ahead of the cockpit
    ob = S.mesh(f, "body", int(arg("--tris", "62000")))
    ob.data.materials.append(MATS["paint"]); ob.data.materials.append(MATS["black"])
    # the inside of the engine cover's open tail is not painted
    for q in ob.data.polygons:
        c, n = q.center, q.normal
        if c.x < -1.36 and abs(c.y) < .21 and n.y * c.y + n.z * (c.z - .458) < -.002: q.material_index = 1
    # shark fin: a thin plate standing on the spine, painted on its own strip
    xs = np.linspace(-.40, -1.56, 30); V, Fc = [], []
    top = lambda x: float(FIN(x))
    base = [float(z_top(x)) - .03 for x in xs]
    for i, x in enumerate(xs):
        t = top(x); lean = .062 * (i / 29) ** 6
        for s in (-1, 1): V += [(x - lean, s * .0075, base[i]), (x, s * .0065, t - .006), (x, s * .003, t)]
    n = 6
    for i in range(len(xs) - 1):
        a, b = i * n, (i + 1) * n
        for p, q in ((0, 1), (1, 2), (2, 5), (5, 4), (4, 3)): Fc.append((a + p, a + q, b + q, b + p))
    e = (len(xs) - 1) * n; Fc += [(e, e + 1, e + 4, e + 3), (e + 1, e + 2, e + 5, e + 4), (0, 1, 4, 3), (1, 2, 5, 4)]
    fin = add("fin", V, Fc, "paint", True, 40)
    return ob

def z_top(x, y=.003):
    """Top of the uncut skin on the centre line."""
    S, f = PAINT_FIELD; z = np.linspace(1.06, .1, 500); v = S.sample(f, np.stack([np.full(500, x), np.full(500, y), z], 1))
    return z[np.argmax(v < 0)]

def tube_from_rows(rows, name, scale=.97, mat="black", n=40, x0=None, x1=None, trim=None):
    """Inside skin for a carved duct, so the hole has clean dark walls."""
    r = [pchip([q[0] for q in rows], [q[i] for q in rows]) for i in range(1, 8)]
    xs = np.linspace(rows[1][0] if x0 is None else x0, rows[-1][0] if x1 is None else x1, 14)
    V, Fc = [], []
    for j, x in enumerate(xs):
        yc, w, zb, zm, zt, nt, nb = [float(k(x)) for k in r]
        for i in range(n):
            a = 2 * math.pi * i / n
            c, s = math.cos(a), math.sin(a)
            e = nt if s > 0 else nb
            h = (zt - zm) if s > 0 else (zm - zb)
            y, z = yc + scale * w * math.copysign(abs(c) ** (2 / e), c), zm + scale * h * math.copysign(abs(s) ** (2 / e), s)
            V.append((min(x, trim(y, z)) if trim else x, y, z))
    for j in range(len(xs) - 1):
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n
            Fc.append((a, b, b + n, a + n))
    Fc.append(tuple(range((len(xs) - 1) * n, len(xs) * n)))
    ob = add(name, V, Fc, mat, True, 60)
    ob.data.flip_normals()
    return ob


def sweep_tube(name, pts, sec, mat, n=18, cap=True, up=(0, 0, 1)):
    """Sweep an ellipse along points. sec(t) -> (half width, half height, twist). Keeps arc length and angle for the paint."""
    pts = [Vector(p) for p in pts]; m = len(pts); V, Fc, uv = [], [], []; L = [0]
    for a, b in zip(pts[:-1], pts[1:]): L.append(L[-1] + (b - a).length)
    for i, p in enumerate(pts):
        t = (pts[min(m - 1, i + 1)] - pts[max(0, i - 1)]).normalized(); side = t.cross(Vector(up)).normalized(); u = side.cross(t).normalized()
        w, h = sec(L[i] / L[-1])[:2]
        for k in range(n):
            a = 2 * math.pi * k / n; c, s = math.cos(a), math.sin(a)
            V.append(p + side * (w * math.copysign(abs(c) ** .85, c)) + u * (h * math.copysign(abs(s) ** .85, s))); uv.append((L[i], k / n))
    for i in range(m - 1):
        for k in range(n): Fc.append((i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k))
    if cap: Fc += [tuple(range(n))[::-1], tuple(range((m - 1) * n, m * n))]
    ob = add(name, V, Fc, mat, True, 60); ob["len"] = L[-1]
    return ob, uv


def cockpit():
    n, V, Fc = 48, [], []
    for z, s in ((.672, .965), (.62, .965), (.54, .95), (.44, .90), (.35, .8)):
        for i in range(n):
            a = 2 * math.pi * i / n; c, si = math.cos(a), math.sin(a)
            lx = .44 if c > 0 else .45
            V.append((.37 + s * lx * math.copysign(abs(c) ** .74, c), s * .232 * math.copysign(abs(si) ** .74, si), z + .10 * max(0, -c) * (z > .6)))
    for j in range(4):
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n
            Fc.append((a, b, b + n, a + n))
    Fc.append(tuple(range(4 * n, 5 * n)))
    ob = add("liner", V, Fc, "seat"); ob.data.flip_normals()


HALO = [(-.10, .292, .770), (.02, .291, .800), (.16, .284, .834), (.32, .262, .862), (.47, .222, .878), (.59, .160, .886), (.672, .080, .888), (.700, 0, .888)]
def cockpit_parts():
    """Halo, headrest, helmet, hands and wheel."""
    k = [spline(range(8), [p[i] for p in HALO]) for i in range(3)]
    half = [tuple(float(c(t)) for c in k) for t in np.linspace(0, 7, 34)]
    pts = [(x, -y, z) for x, y, z in half] + [(x, y, z) for x, y, z in half[::-1][1:]]       # from the rear right, round the front, to the rear left
    sweep_tube("halo", pts, lambda t: (.0245 + .010 * abs(2 * t - 1) ** 6, .0275 + .006 * abs(2 * t - 1) ** 6), "halo", 18)
    # the centre pillar is a blade, wide where it meets the chassis
    V, Fc = [], []; A, B = Vector((.690, 0, .884)), Vector((.952, 0, .668)); n = 16; m = 12
    for i in range(m + 1):
        t = i / m; p = A.lerp(B, t); ch = .036 + .030 * t ** 2 + .02 * (1 - t) ** 3; th = .0135 + .010 * t ** 4 + .014 * (1 - t) ** 4
        for q in range(n):
            a = 2 * math.pi * q / n; V.append((p.x + ch * math.cos(a) * .78, th * math.sin(a), p.z + ch * math.cos(a) * .62))
    for i in range(m):
        for q in range(n): Fc.append((i * n + q, i * n + (q + 1) % n, (i + 1) * n + (q + 1) % n, (i + 1) * n + q))
    add("halo_leg", V, Fc, "carbon", True, 60)
    S = Field((-.24, .80), .34, (.46, 1.0), .0052)
    # helmet: long oval shell, chin bar, small spoiler lip at the back
    h = S.ellipsoid((.200, 0, .728), (.146, .116, .128), 2.2)
    h = smin(h, S.ellipsoid((.258, 0, .660), (.094, .086, .060), 2.4), .045)
    h = smax(h, -(S.Z - .604).astype(np.float32) * 1.0, .02)
    helm = S.mesh(h, "helmet", 6200); helm.data.materials.append(MATS["trim"])
    v = np.maximum(h - .0032, np.maximum(np.abs(S.Z - .738 + .12 * (S.X - .30)) - .0335, .185 - S.X)).astype(np.float32)
    vis = S.mesh(v, "visor", 2600); vis.data.materials.append(MATS["visor"])
    # HANS collar and shoulders
    c = S.capsule((.10, .0, .602), (.13, .115, .590), .040, .036, (1.3, 1, .8)); c = smin(c, S.capsule((.13, .115, .590), (.30, .070, .560), .034, .026), .03)
    c = S.mesh(c, "hans", 1500); c.data.materials.append(MATS["kit"]); c["kit"] = "carbon"
    s = S.capsule((.06, 0, .53), (.10, .165, .52), .085, .066)
    s = smin(s, S.capsule((.10, .165, .52), (.42, .125, .575), .045, .034), .04)
    s = S.mesh(s, "driver", 2600); s.data.materials.append(MATS["kit"]); s["kit"] = "suit"
    g = S.capsule((.445, .120, .583), (.475, .126, .625), .030, .024); g = smin(g, S.capsule((.475, .126, .625), (.468, .096, .635), .016, .013), .012)
    for i in range(3): g = smin(g, S.capsule((.492, .108, .596 + i * .018), (.487, .140, .594 + i * .018), .0115, .0115), .006)
    g = S.mesh(g, "gloves", 2400); g.data.materials.append(MATS["kit"]); g["kit"] = "glove"
    # belts over the shoulders
    for sy in (1,):
        V, Fc = [], []
        for t in np.linspace(0, 1, 9):
            x, z = .05 + .27 * t, .622 - .02 * t - .11 * t * t
            V += [(x, .055 - .012 * t, z), (x, .100 - .02 * t, z)]
        Fc = [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(8)]
        b = add("belts", V, Fc, "kit"); b["kit"] = "belt"; m = b.modifiers.new("s", "SOLIDIFY"); m.thickness = .006; apply(b); mirror(b)
    # headrest: padded horseshoe
    pad = S.capsule((-.115, .195, .752), (.205, .222, .728), .040, .028, (1, .74, 1.05))
    pad = smin(pad, S.capsule((-.125, 0, .772), (-.115, .195, .752), .052, .040), .04)
    pad = S.mesh(pad, "headrest", 3000); pad.data.materials.append(MATS["kit"]); pad["kit"] = "seat"
    # steering wheel: a flat carbon box with grips, a screen, coloured buttons and rotaries
    M = Matrix.Translation((.505, 0, .612)) @ Matrix.Rotation(math.radians(-24), 4, "Y")
    ol = rounded([(-.075, .030), (-.075, -.030, .02), (-.128, -.052, .02), (-.138, .012, .03), (-.120, .062, .025), (.120, .062, .025), (.138, .012, .03), (.128, -.052, .02), (.075, -.030, .02), (.075, .030)], .012)
    ol = rounded([(-.138, -.050, .022), (-.134, .058, .028), (.134, .058, .028), (.138, -.050, .022), (.084, -.058, .012), (-.084, -.058, .012)], .02)
    w = plate("swheel", ol, .020, lambda u, v, q: tuple(M @ Vector((q, u, v))), "kit", .004, 0, None, False); w["kit"] = "carbon"
    scr = add("screen", *box((.003, .092, .052)), "screen"); scr.data.transform(M @ Matrix.Translation((-.0115, 0, .012)))
    for i, (u, v, col) in enumerate(((-.075, .040, "red"), (.075, .040, "green"), (-.075, .016, "blue"), (.075, .016, "yellow"), (-.075, -.010, "white"), (.075, -.010, "red"), (-.050, -.034, "yellow"), (.050, -.034, "blue"), (0, -.036, "metal"), (-.025, -.036, "red"), (.025, -.036, "green"))):
        V, Fc = lathe([(0, .008), (.0062, .008), (.0075, 0)], 10, closed=False); b = add(f"btn{i}", V, Fc, "kit"); b["kit"] = col
        b.data.transform(M @ Matrix.Translation((-.010, u, v)) @ Matrix.Rotation(math.radians(90), 4, "Z"))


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
    th = lambda x: 5 * t * (.2969 * math.sqrt(x) - .126 * x - .3516 * x * x + .2843 * x ** 3 - .1015 * x ** 4)
    for i in range(n + 1):
        x = (1 + math.cos(math.pi * i / n)) / 2; pts.append((x, camber * 4 * x * (1 - x) + th(x)))
    for i in range(1, n + 1):
        x = (1 - math.cos(math.pi * i / n)) / 2; pts.append((x, camber * 4 * x * (1 - x) - th(x)))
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


def plate(name, outline, thick, place, mat, bev=.003, div=0, warp=None, sym=True, divv=0):
    """A flat outline (u, v) extruded by `thick`; `place(u, v, w)` puts it in space."""
    bm = bmesh.new()
    vs = [bm.verts.new((u, v, -thick / 2)) for u, v in outline]
    f = bm.faces.new(vs)
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, verts=[e for e in r["geom"] if isinstance(e, bmesh.types.BMVert)], vec=(0, 0, thick))
    for k, cnt in ((0, div), (1, divv)):
        q = [p[k] for p in outline]
        for i in range(1, cnt):
            at = min(q) + (max(q) - min(q)) * i / cnt; co = [0, 0, 0]; no = [0, 0, 0]; co[k] = at; no[k] = 1
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no)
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


def strut(name, a, b, chord=.05, thick=.018, mat="carbon", ends=(1, 1), sym=True, n=14, kit=None):
    """An aerofoil-section arm between two points: round nose, thin tail."""
    a, b = Vector(a), Vector(b); d = (b - a)
    fw = Vector((1, 0, 0)); fw = (fw - d.normalized() * fw.dot(d.normalized())).normalized(); up = d.normalized().cross(fw)
    V, Fc = [], []
    for j, (p, s) in enumerate(((a, ends[0]), (a.lerp(b, .5), (ends[0] + ends[1]) / 2), (b, ends[1]))):
        for i in range(n):
            t = 2 * math.pi * i / n
            V.append(p + fw * (math.cos(t) * chord / 2 * s) + up * (math.sin(t) * thick / 2 * s * (1 + .45 * math.cos(t))))
    for j in (0, 1):
        for i in range(n): Fc.append((j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i))
    Fc += [tuple(range(n))[::-1], tuple(range(2 * n, 3 * n))]
    ob = add(name, V, Fc, "kit" if kit else mat, True, 80)
    if kit: ob["kit"] = kit
    if sym: mirror(ob)
    return ob

def small(name, geo, kit, m=None, bev=0, sym=False):
    """A little hard part that takes its colour from the shared palette."""
    ob = add(name, *geo, "kit", True, 40); ob["kit"] = kit
    if bev: bevel(ob, bev, 2)
    if m is not None: ob.data.transform(m)
    if sym: mirror(ob)
    return ob
T = lambda *p: Matrix.Translation(p)
R = lambda deg, ax: Matrix.Rotation(math.radians(deg), 4, ax)


def front_wing():
    # Article C3.10: up to three elements, swept, inside +-675 mm; endplate just outboard; footplate to 900 mm
    wing("fw_main", [(0, 2.930, .104, .250, 1), (.12, 2.918, .104, .250, 1), (.30, 2.858, .114, .255, 3), (.50, 2.785, .130, .245, 5), (.660, 2.726, .147, .216, 7)], "trim", .085, -.055, 14, 22)
    wing("fw_flap1", [(.112, 2.705, .128, .160, 14), (.25, 2.650, .138, .180, 18), (.45, 2.572, .154, .190, 20), (.653, 2.519, .171, .173, 18)], "trim", .085, -.085, 13, 18)
    wing("fw_flap2", [(.116, 2.560, .180, .125, 26), (.25, 2.492, .202, .155, 32), (.45, 2.408, .222, .170, 34), (.647, 2.366, .224, .156, 30)], "trim", .08, -.09, 13, 18)
    # the trailing edge of the endplate is cut to the tyre's own circle
    arc = [(XF + math.cos(a) * .468, .395 + math.sin(a) * .468) for a in np.linspace(math.radians(1), math.radians(-37), 8)]
    ol = rounded([(2.712, .116, .014), (2.706, .225, .05), (2.610, .318, .08), (2.460, .394, .08), (2.20, .410, .02)], .03) + arc
    bow = lambda u, v: .667 - .017 * math.sin(math.pi * max(0, min(1, (v - .11) / .29))) + .010 * max(0, (2.40 - u) / .25) ** 2
    plate("fw_end", ol, .011, lambda u, v, w: (u, bow(u, v) + w, v), "trim", .003, 14, None, True, 7)
    # outboard footplate: a rolled shelf, arched in the middle, its lip turned down
    ol = rounded([(2.716, .664, .01), (2.690, .700, .03), (2.560, .868, .08), (2.420, .903, .06), (2.140, .903, .025), (2.085, .820, .04), (2.060, .664, .01)], .03)
    def foot(u, v, w):
        b = max(0, min(1, (v - .672) / .230)); r = max(0, min(1, (2.68 - u) / .40))
        return (u, v, .110 + w + r * (.062 * math.sin(math.pi * b ** .85) ** 1.3 - .004 * b) + .018 * max(0, (2.26 - u) / .18) ** 2 * (1 - .3 * b))
    plate("fw_foot", ol, .010, foot, "carbon", .003, 12, None, True, 10)
    wing("fw_dive", [(.672, 2.560, .352, .150, 9), (.72, 2.545, .356, .135, 10), (.775, 2.510, .362, .095, 12)], "carbon", .06, -.05, 8, 5)
    # pylons under the nose, flap linkages, and the slot-gap separators
    ol = rounded([(2.880, .100), (2.890, .225, .02), (2.660, .310, .03), (2.700, .200, .06), (2.640, .115, .03)], .02)
    plate("fw_pylon", ol, .015, lambda u, v, w: (u, .076 + w + .02 * (.2 - v), v), "carbon", .003)
    S = Field((2.34, 2.72), .20, (.12, .36), .005)
    f = S.capsule((2.63, .122, .172), (2.40, .128, .262), .015, .018, (1, .8, 1)); f = smin(f, S.capsule((2.66, .112, .20), (2.58, .110, .30), .010, .012), .01)
    ob = S.mesh(f, "fw_act", 1000); ob.data.materials.append(MATS["carbon"])
    for y in (.27, .47):
        small(f"fwsep{y}", box((.034, .005, .030)), "carbon", T(2.690 - .39 * y + .080, y, .150 + .055 * y) @ R(12, "Y"), 0, True)
        small(f"fwsepb{y}", box((.030, .005, .034)), "carbon", T(2.545 - .39 * y + .068, y, .196 + .055 * y) @ R(20, "Y"), 0, True)
    # inboard strakes under the wing
    ol = rounded([(2.66, .075), (2.64, .15), (2.20, .165), (2.17, .08)], .02)
    plate("fw_strake", ol, .005, lambda u, v, w: (u, .50 + w + .05 * max(0, (2.6 - u) / .4) ** 2, v), "carbon", .001, 6)


def rw_y(v):   # the 2026 endplate folds inwards on its way down to the diffuser
    t = max(0, min(1, (.745 - v) / .335)); return .572 - .200 * t * t * (3 - 2 * t)
def rear_wing():
    wing("rw_main", [(0, -1.872, .802, .262, 6), (.25, -1.872, .802, .262, 6), (.45, -1.882, .814, .255, 5), (.568, -1.898, .838, .238, 3)], "trim", .085, -.075, 14, 20)
    wing("rw_flap1", [(0, -2.112, .842, .150, 21), (.30, -2.112, .843, .150, 21), (.53, -2.118, .852, .142, 19)], "trim", .075, -.085, 12, 16)
    wing("rw_flap2", [(0, -2.234, .8905, .100, 31), (.30, -2.234, .8905, .100, 31), (.53, -2.234, .8925, .098, 30)], "trim", .07, -.085, 12, 16)
    for sy in (1,): wing("rw_tip", [(.536, -2.118, .852, .142, 19), (.568, -2.120, .858, .138, 17)], "trim", .075, -.085, 12, 2); wing("rw_tip2", [(.536, -2.234, .8925, .098, 30), (.568, -2.234, .894, .096, 29)], "trim", .07, -.085, 12, 2)
    ol = rounded([(-1.862, .745, .06), (-1.846, .845, .04), (-1.890, .915, .05), (-2.442, .930, .022), (-2.450, .690, .10), (-2.330, .300, .03), (-2.085, .300, .03), (-2.00, .455, .16)], .04, 6)
    plate("rw_end", ol, .012, lambda u, v, w: (u, rw_y(v) + w, v), "trim", .003, 9, None, True, 12)
    # twin pylons up to the main plane
    ol = rounded([(-1.70, .44, .02), (-1.735, .56, .1), (-1.905, .812, .02), (-2.075, .828, .02), (-1.985, .70, .1), (-1.90, .44, .03)], .03, 6)
    plate("rw_neck", ol, .013, lambda u, v, w: (u, .070 + w, v), "carbon", .004)
    # the flap actuator lives in a small pod on the centre line
    S = Field((-2.36, -1.82), .07, (.78, 1.02), .005)
    f = S.capsule((-1.925, 0, .880), (-2.10, 0, .930), .020, .023, (1.2, .85, 1)); f = smin(f, S.capsule((-2.10, 0, .930), (-2.28, 0, .940), .014, .010), .02); f = smin(f, np.maximum(S.capsule((-1.92, 0, .82), (-2.02, 0, .90), .013, .013, (2, 1, 1)), .82 - S.Z).astype(np.float32), .012)
    ob = S.mesh(f, "rw_pod", 1400); ob.data.materials.append(MATS["carbon"])
    for y in (.20, .43): small(f"rwsep{y}", box((.030, .007, .024)), "metal", T(-2.118, y, .846) @ R(14, "Y"), 0, True); small(f"rwhang{y}", box((.034, .005, .040)), "carbon", T(-2.236, y + .03, .896) @ R(24, "Y"), 0, True)
    # crash structure, brace and lights
    S = Field((-2.52, -1.50), .20, (.14, .56), .006)
    f = S.loft([(-1.52, 0, .130, .185, .33, .47, 3, 3), (-1.80, 0, .108, .195, .33, .445, 3, 3), (-2.10, 0, .076, .225, .33, .400, 3, 3), (-2.40, 0, .050, .265, .325, .385, 3, 3), (-2.445, 0, .044, .272, .325, .378, 3, 3)], cap=.012)
    ob = S.mesh(f, "crash", 2600); ob.data.materials.append(MATS["carbon"])
    wing("rw_brace", [(.04, -2.150, .350, .092, 4), (.374, -2.150, .352, .092, 4)], "carbon", .16, 0, 8, 3)
    ob = add("rain", *box((.010, .056, .078)), "lamp"); bevel(ob, .006, 3); ob.data.transform(T(-2.449, 0, .325))
    small("rain_box", box((.012, .070, .092)), "black", T(-2.4445, 0, .325), .006)
    ob = add("rain_ep", *box((.007, .008, .165)), "lamp"); bevel(ob, .002, 2); ob.data.transform(T(-2.4485, .5715, .815)); mirror(ob)
    # single exhaust between the pylons
    V, Fc = lathe([(.050, 0), (.0535, .006), (.0535, .30), (.049, .30), (.0485, .02), (.02, .015)], 32, closed=False)
    ob = add("exhaust", V, Fc, "titan", True, 40); ob.data.transform(T(-1.925, 0, .515) @ R(7, "Y") @ R(-90, "Z"))
    V, Fc = lathe([(.0, .05), (.047, .05), (.047, .29), (.0, .29)], 24, closed=False); small("exhaust_in", (V, Fc), "black", T(-1.925, 0, .515) @ R(7, "Y") @ R(-90, "Z")).data.flip_normals()


def floor():
    edge = pchip([.62, .58, .50, .20, -.40, -1.00, -1.28, -1.37, -1.46, -1.56, -2.06], [.64, .715, .755, .762, .742, .716, .700, .672, .455, .375, .362])
    xs = np.concatenate([np.linspace(.62, .5, 7), np.linspace(.44, -1.25, 24), np.linspace(-1.29, -1.60, 12), np.linspace(-1.65, -2.06, 12)])
    ny = 20; V, Fc = [], []
    def z(x, u, e):
        front = max(0, (x - .40) / .22)
        lift = .050 * front ** 1.5
        curl = (.016 * max(0, (u - .90) / .10) ** 2) * (1 if x > -1.2 else 0)
        dif = .210 * max(0, (-1.50 - x) / .56) ** 1.12 * (1 - .10 * u ** 4)
        return .052 + lift + curl + dif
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
    m = ob.modifiers.new("s", "SOLIDIFY"); m.thickness = .014; m.offset = 0; apply(ob)
    bevel(ob, .004, 2, 50); soft(ob, 40)
    # the bib under the driver's legs, and the plank with its skids
    ol = rounded([(1.27, 0), (1.26, .05, .02), (.62, .30, .05), (.50, .30), (.50, 0)], .01)
    plate("bib", ol, .020, lambda u, v, w: (u, v, .052 + w + .02 * max(0, (u - .9) / .37) ** 2), "carbon", .004, 6)
    p = small("plank", box((2.55, .25, .012)), "wood", T(-.02, 0, .036)); small("skid", box((.20, .10, .014)), "metal", T(.95, 0, .035))
    strut("bibstay", (1.17, .0, .06), (1.17, .0, .26), .030, .010, sym=False)
    # turning vanes under the nose of each sidepod
    for i, y in enumerate((.36, .46, .56)):
        x0 = .70 - i * .035
        ol = rounded([(x0, .062), (x0 + .015, .175 - i * .008), (x0 - .20, .135), (x0 - .26, .055)], .025)
        plate(f"fence{i}", ol, .006, lambda u, v, w, y=y, x0=x0: (u, y + w + .22 * max(0, x0 - u) ** 1.4 * 1.3, v), "carbon", .0015, 6)
    # the big floor board: one flat panel standing outboard of the floor, with a folded leading edge
    by = lambda u: .748 + .108 * max(0, min(1, (u - .36) / .56)) ** 1.15
    ol = rounded([(1.000, .118, .015), (1.004, .440, .025), (.690, .442, .03), (.372, .252, .03), (.360, .125, .015)], .02)
    plate("board", ol, .008, lambda u, v, w: (u, by(u) + w - .010 * math.sin(math.pi * (v - .11) / .34), v), "trim", .002, 12, None, True, 5)
    ol = rounded([(1.062, .108, .012), (1.066, .436, .02), (1.012, .440, .015), (1.008, .112, .012)], .01)
    plate("board_le", ol, .008, lambda u, v, w: (u, by(u) + w - .20 * max(0, u - 1.018), v), "carbon", .002, 3)
    ol = rounded([(1.080, .700, .03), (1.060, .862, .03), (.88, .880, .05), (.350, .765, .03), (.350, .650, .02), (.98, .650, .05)], .03)
    plate("foot", ol, .009, lambda u, v, w: (u, v, .106 + w - .040 * max(0, min(1, (.75 - u) / .4)) + .012 * max(0, (v - .80) / .08) ** 2), "carbon", .003, 10, None, True, 4)
    for x, z in ((.97, .40), (.94, .17)): strut(f"bstay{z}", (x, by(x), z), (x - .05, .235, z + .035), .036, .008)
    ol = rounded([(1.03, .062), (1.02, .150), (.70, .150), (.66, .060)], .02); plate("foot_leg", ol, .006, lambda u, v, w: (u, .69 + w, v), "carbon", .001)
    # floor edge: a long flick, slots and little canards ahead of the rear tyre
    wing("edgewing", [(.742, .28, .082, .92, 1.2), (.770, .20, .100, .80, 1.6)], "carbon", .018, -.01, 8, 2)
    for i in range(4):
        x = -1.02 - i * .055; ol = rounded([(x, .060), (x - .006, .118), (x - .070, .134), (x - .078, .060)], .012); plate(f"slot{i}", ol, .004, lambda u, v, w, i=i, x=x: (u, .690 - i * .010 + w + .24 * (x - u), v), "carbon", .001)
    # sidewalls and fences of the diffuser
    ol = rounded([(-1.36, .040), (-1.42, .125), (-1.72, .170), (-2.055, .300), (-2.075, .150), (-1.90, .050)], .02)
    plate("diff_wall", ol, .008, lambda u, v, w: (u, .368 + w, v), "carbon", .002)
    for i, y in enumerate((.115, .205, .290)):
        ol = rounded([(-1.52, .045), (-1.60, .080), (-2.050, .245), (-2.06, .090), (-1.92, .045)], .015)
        plate(f"strake{i}", ol, .005, lambda u, v, w, y=y: (u, y + w + .02 * (-1.5 - u) * (i - 1), v), "carbon", 0)
    # winglet stack on the diffuser corner
    for i in range(3): wing(f"dwing{i}", [(.372, -1.93 - i * .012, .170 + i * .045, .105, 16), (.452 - i * .018, -1.945 - i * .012, .176 + i * .045, .085, 18)], "carbon", .06, -.06, 7, 2)


def suspension():
    hF, hR = YF - .075, YR - .12
    for nm, a, b, c, t in (
        ("f_ut", (1.985, .128, .548), (1.745, hF, .522), .078, .017), ("f_ur", (1.375, .165, .560), (1.685, hF, .522), .080, .017),
        ("f_lt", (1.985, .120, .330), (1.750, hF, .200), .078, .018), ("f_lr", (1.330, .165, .322), (1.685, hF, .200), .078, .018),
        ("f_push", (1.600, .150, .560), (1.712, hF - .025, .238), .056, .022), ("f_steer", (2.060, .118, .405), (1.880, hF, .355), .062, .016),
        ("r_ut", (-1.28, .20, .500), (-1.660, hR, .512), .080, .018), ("r_ur", (-1.960, .085, .425), (-1.755, hR, .512), .070, .018),
        ("r_lt", (-1.235, .18, .245), (-1.660, hR, .200), .084, .020), ("r_lr", (-1.985, .085, .262), (-1.765, hR, .200), .074, .018),
        ("r_push", (-1.46, .165, .515), (-1.690, hR - .02, .240), .050, .020), ("r_toe", (-1.90, .10, .300), (-1.88, hR, .330), .052, .015)):
        strut(nm, a, b, c, t)
    V, Fc = lathe([(.0, .10), (.030, .10), (.030, .62), (.0, .62)], 16, closed=False)
    small("driveshaft", (V, Fc), "metal", T(XR, 0, .345), 0, True)
    # gearbox casing seen through the open tail
    small("gearbox", box((.44, .20, .24)), "titan", T(-1.60, 0, .38), .03)


def wheel(tag, x, y, R0, W, front):
    """One wheel around the Y axis with the outside at +y. Pivot at the hub, so it can spin and come off."""
    h = W / 2; rr = .2335; n = 84; Rr = R0
    # tyre: gently crowned tread, tight shoulder, bulged wall tucking into the rim
    side = [(rr, .800), (rr + .006, .872), (rr + .016, .930), (rr + .034, .974), (rr + .058, .996), (Rr - .050, 1.0), (Rr - .034, .990), (Rr - .019, .957), (Rr - .0085, .905), (Rr - .0035, .850), (Rr - .0014, .780)]
    prof = [(r, -h * k) for r, k in side] + [(Rr - .0004, -h * .5), (Rr + .0006, 0), (Rr - .0004, h * .5)] + [(r, h * k) for r, k in side[::-1]]
    root = bpy.data.objects.new(f"wheel_{tag}", None); COL.objects.link(root); root.location = (x, y, R0)
    def part(nm, V, Fc, mat, ang=40, kit=None):
        ob = add(f"{nm}_{tag}", V, Fc, mat, True, ang); ob.parent = root
        if kit: ob["kit"] = kit
        return ob
    V, Fc = lathe(prof, n, closed=False); part("tyre", V, Fc, "rubber", 60)
    # rim: rolled lip, then a deep painted dish down to the wheel face
    zf = h * .56 if front else h * .52                       # where the wheel face sits
    lip = [(rr + .004, h * .84), (rr + .0085, h * .900), (rr + .0060, h * .925), (rr - .002, h * .928), (rr - .008, h * .905)]
    V, Fc = lathe(lip, 72, closed=False); part("lip", V, Fc, "kit", 50, "rim")
    ri = .152
    dish = [(rr - .008, h * .905), (rr - .0135, h * .87), (rr - .028, h * .80), (rr - .050, h * .72), (ri + .014, zf + .010), (ri + .004, zf + .001), (ri, zf - .012)]
    V, Fc = lathe(dish, 72, closed=False); part("dish", V, Fc, "trim", 50).data.flip_normals()      # we look into it
    V, Fc = lathe([(ri, zf - .012), (ri - .003, zf - .06), (.205, -h * .2), (.212, -h * .86), (rr + .004, -h * .88), (rr, -h * .80)], 48, closed=False); part("barrel", V, Fc, "kit", 35, "rimdark").data.flip_normals()
    # face: seven pairs of slim spokes, waisted, running from the hub to the bottom of the dish
    bm = bmesh.new(); ns = 7
    for i in range(ns):
        a = 2 * math.pi * i / ns
        for s in (-1, 1):
            pts = []
            for rad, off, wd, d in ((.030, .006, .0085, zf - .030), (.062, .0135, .0072, zf - .016), (.108, .0225, .0062, zf - .006), (ri + .002, .0300, .0088, zf - .002)):
                for o in (-1, 1):
                    for dz in (0, -.024):
                        ang = a + s * (off + o * wd) / rad if rad > .05 else a + s * (off + o * wd * .8) / rad
                        pts.append(bm.verts.new((rad * math.cos(ang), d + dz, rad * math.sin(ang))))
            for k in range(3):
                q = pts[k * 4:k * 4 + 8]
                for f in ((0, 2, 6, 4), (1, 5, 7, 3), (0, 4, 5, 1), (2, 3, 7, 6)): bm.faces.new([q[j] for j in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("spokes"); bm.to_mesh(me); bm.free(); me.materials.append(MATS["kit"])
    sp = bpy.data.objects.new(f"spokes_{tag}", me); COL.objects.link(sp); bevel(sp, .0020, 2, 30); soft(sp, 40); sp.parent = root; sp["kit"] = "rimdark"
    # some teams close the wheel with a thin domed cover; it is exported on its own so the car can leave it out
    V, Fc = lathe([(.031, zf + .0075), (.085, zf + .0085), (ri + .0015, zf + .0035), (ri + .0015, zf + .0005), (.085, zf + .0055), (.031, zf + .0045)], 56); part("cover", V, Fc, "cover", 50)
    # hub, drive pegs and the ribbed nut
    V, Fc = lathe([(0, zf - .020), (.040, zf - .022), (.047, zf - .032), (.047, zf - .075), (0, zf - .075)], 40, closed=False); part("hub", V, Fc, "kit", 30, "rimdark")
    for i in range(ns):
        a = 2 * math.pi * (i + .5) / ns; V, Fc = lathe([(0, .006), (.0042, .006), (.005, 0)], 8, closed=False)
        p = part(f"peg{i}", V, Fc, "kit", 40, "metal"); p.data.transform(T(.040 * math.cos(a), zf - .022, .040 * math.sin(a)))
    ring = []; m = 40
    for r, d in ((.0255, zf - .024), (.0245, zf + .008), (.0190, zf + .014), (.0130, zf + .014), (.0115, zf + .004), (0, zf + .003)):
        for i in range(m): k = r * (1 - (.085 if i % 4 < 2 and r > .015 else 0)); ring.append((k * math.cos(2 * math.pi * i / m), d, k * math.sin(2 * math.pi * i / m)))
    Fc = [(j * m + i, j * m + (i + 1) % m, (j + 1) * m + (i + 1) % m, (j + 1) * m + i) for j in range(5) for i in range(m)]
    part("nut", ring, Fc, "kit", 25, "nut")
    V, Fc = lathe([(0, zf + .020), (.0060, zf + .019), (.0085, zf + .010), (.0085, zf + .002)], 14, closed=False); part("pin", V, Fc, "kit", 30, "metal")
    # carbon disc with its drilled edge behind the spokes, and the drum that hides the inside
    V, Fc = lathe([(.070, h * .10), (.1455, h * .10), (.1475, h * .06), (.1475, -h * .14), (.1455, -h * .18), (.070, -h * .18)], 56); part("disc", V, Fc, "disc", 30)
    V, Fc = lathe([(.0, -h * .22), (.196, -h * .22), (.200, -h * .30), (.202, -h * .90), (.186, -h * 1.00), (0, -h * 1.00)], 48, closed=False)
    d = add(f"drum_{tag}", V, Fc, "carbon", True, 30); d.data.transform(T(x, y, R0))
    # caliper hugging the back of the disc
    V, Fc = [], []; k = 9
    for i in range(k + 1):
        a = math.radians(145 + 70 * i / k)
        for r in (.092, .160):
            for q in (-h * .20, h * .22): V.append((r * math.cos(a), q, r * math.sin(a)))
    for i in range(k):
        q = i * 4
        for f in ((0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)): Fc.append(tuple(q + j for j in f))
    Fc += [(0, 2, 3, 1), (k * 4, k * 4 + 1, k * 4 + 3, k * 4 + 2)]
    c = small(f"caliper_{tag}", (V, Fc), "caliper", T(x, y, R0), .006)
    return root


def wheels():
    for tag, x, y, R0, W in (("FL", XF, YF, RF, WF), ("RL", XR, YR, RR, WR)):
        root = wheel(tag, x, y, R0, W, tag[0] == "F")
        t2 = tag[0] + "R"
        r2 = bpy.data.objects.new(f"wheel_{t2}", None); COL.objects.link(r2); r2.location = (x, -y, R0)
        for ch in list(root.children) + [bpy.data.objects[f"drum_{tag}"], bpy.data.objects[f"caliper_{tag}"]]:
            me = ch.data.copy()
            bm = bmesh.new(); bm.from_mesh(me)
            for v in bm.verts: v.co.y = -v.co.y
            bmesh.ops.reverse_faces(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
            o = bpy.data.objects.new(ch.name.replace(tag, t2), me); COL.objects.link(o)
            if "kit" in ch: o["kit"] = ch["kit"]
            if ch.parent: o.parent = r2
    # brake ducts: a cheese-wedge fairing with a mouth on the inside of each wheel
    ol = rounded([(1.945, .250, .04), (1.955, .470, .06), (1.80, .545, .06), (1.60, .520, .06), (1.575, .230, .06), (1.70, .170, .05)], .05)
    plate("scoop", ol, .030, lambda u, v, w: (u, YF - WF / 2 - .022 + w - .03 * max(0, (u - 1.86) / .1), v), "carbon", .008, 6)
    small("scoop_in", box((.012, .034, .110)), "black", T(1.958, YF - WF / 2 - .046, .365), .004, True)
    ol = rounded([(-1.46, .24), (-1.45, .47), (-1.58, .545), (-1.80, .52), (-1.82, .24), (-1.70, .17)], .05)
    plate("scoopR", ol, .030, lambda u, v, w: (u, YR - WR / 2 - .018 + w, v), "carbon", .008)
    small("scoopR_in", box((.012, .034, .130)), "black", T(-1.452, YR - WR / 2 - .022, .360), .004, True)
    for i in range(4):   # winglets on the rear drum
        z = .20 + i * .085; wing(f"rdw{i}", [(YR - WR / 2 - .085, -1.80, z, .115, 10), (YR - WR / 2 - .02, -1.78, z, .13, 10)], "carbon", .06, -.05, 7, 1)


def details():
    # mirrors: a wide flat pod on two stays, glass set into the back
    S = Field((.55, .80), .74, (.64, .82), .0045)
    f = S.loft([(.752, .578, .092, .706, .732, .758, 3.4, 3.4), (.715, .578, .104, .700, .732, .764, 4.2, 4.2), (.640, .578, .105, .699, .732, .765, 4.6, 4.6)], cap=.010)
    f = smax(f, -np.maximum(np.maximum(np.abs(S.Y - .578) - .094, np.abs(S.Z - .732) - .0245), S.X - .650).astype(np.float32), .003)
    m = S.mesh(f, "mirrors", 3600); m.data.materials.append(MATS["trim"])
    g = add("mirror_glass", *box((.002, .186, .047)), "mirror"); g.data.transform(T(.6495, .578, .732)); mirror(g)
    strut("mstay_in", (.700, .235, .672), (.700, .486, .728), .044, .009); strut("mstay_r", (.560, .560, .615), (.680, .572, .706), .036, .010)
    wing("mwing", [(.470, .742, .690, .070, 4), (.690, .728, .690, .062, 4)], "carbon", .07, 0, 7, 3)
    # T-bar with its two camera pods and the aerials on top
    S2 = Field((-.36, .02), .19, (.98, 1.19), .0045)
    f = S2.capsule((-.150, .0, 1.108), (-.150, .125, 1.104), .015, .015, (1.9, 1, .62)); f = smin(f, S2.capsule((-.090, .118, 1.106), (-.205, .118, 1.106), .0165, .019), .010)
    f = smin(f, np.maximum(S2.capsule((-.175, 0, 1.00), (-.160, 0, 1.105), .021, .019, (2.1, 1, 1)), S2.Z - 1.108).astype(np.float32), .014)
    c = S2.mesh(f, "tcam", 3000); c.data.materials.append(MATS["cam"])
    strut("ant_a", (-.110, .052, 1.112), (-.118, .052, 1.150), .018, .008, kit="black"); strut("ant_b", (-.200, .052, 1.112), (-.206, .052, 1.150), .018, .008, kit="black")
    for sy in (.118,): small("tcam_lens", lathe([(0, .002), (.010, .002), (.011, -.004)], 14, closed=False), "glass", T(-.0725, sy, 1.106) @ R(-90, "Z"), 0, True)
    # pitot mast, aerials and the marshalling light on the chassis top
    strut("mast", (1.800, 0, .600), (1.775, 0, .815), .020, .006, sym=False)
    for i, z in enumerate((.735, .775, .812)): strut(f"mast{i}", (1.783, 0, z), (1.878 - i * .008, 0, z + .002), .006, .006, kit="metal", sym=False, ends=(1, .7), n=8)
    for x, hh in ((1.32, .17), (1.10, .085)): strut(f"ant{x}", (x, 0, .655), (x - .010, 0, .665 + hh), .008 if hh > .1 else .022, .004, sym=False, kit="black", ends=(1, .5), n=8)
    # camera pods either side of the nose
    S = Field((1.84, 2.14), .26, (.34, .50), .005)
    f = S.capsule((2.075, .186, .420), (1.905, .190, .424), .0165, .021, (1, 1.05, .9)); f = smin(f, S.capsule((1.98, .11, .418), (1.975, .186, .420), .009, .009, (2.4, 1, 1)), .008)
    ob = S.mesh(f, "nosecam", 1200); ob.data.materials.append(MATS["carbon"])
    small("nosecam_lens", lathe([(0, .002), (.010, .002), (.011, -.004)], 14, closed=False), "glass", T(2.0935, .186, .420) @ R(-90, "Z"), 0, True)
    # winglets: on the airbox, beside the cockpit, on the engine cover
    wing("ear", [(.104, -.300, .905, .120, -2), (.205, -.335, .912, .075, -2)], "carbon", .06, .0, 8, 4)
    wing("canard", [(.290, .80, .640, .14, -4), (.370, .755, .648, .09, -4)], "carbon", .06, .02, 8, 3)
    wing("tail_vane", [(.262, -1.44, .432, .16, 2), (.352, -1.47, .440, .10, 2)], "carbon", .06, .0, 8, 3)
    # fasteners along the engine cover and the head-protection pin row are painted, not modelled


body = build_body()
sweepz = lambda y, z: .775 - (abs(y) - .27) * .50 + (z - .555) * .55 + .004
o = tube_from_rows(INLET, "duct_pod", x0=.70, x1=.08, trim=sweepz); mirror(o)
tube_from_rows(AIRIN, "duct_air", x0=-.064, x1=-.48); tube_from_rows(TAILIN, "duct_tail", x0=-1.668, x1=-1.42)
for i in (-1, 1): strut(f"airvane{i}", (-.110, 0, .864), (-.110, i * .062, .985), .05, .006, sym=False)
cockpit(); cockpit_parts(); front_wing(); rear_wing(); floor(); suspension(); wheels(); details()

exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "finish.py")).read())
