# Pit equipment, modelled from measurements, bevelled and with occlusion baked per vertex.
#   blender -b -t 4 --factory-startup --python gear.py -- out_dir
# Everything is in the site's own axes (metres, y up) and goes into one file, so one material can draw all of it.
import bpy, bmesh, sys, os, json, struct, gzip, math
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
OUT = sys.argv[sys.argv.index("--") + 1]
rnd = np.random.default_rng(4)

# places on the 1024 sheet that props.ts paints: x0, y0, x1, y1
AT = dict(boom=(0, 0, 1024, 96), chest=(0, 96, 512, 352), scr1=(512, 96, 768, 256), scr2=(768, 96, 1024, 256), scr3=(512, 256, 768, 416), limiter=(768, 256, 1024, 512), blanket=(0, 352, 512, 480), arrow=(0, 480, 256, 736), ext=(256, 480, 384, 608), gun=(384, 480, 640, 544), bottle=(384, 544, 512, 608), rack=(256, 608, 512, 672), tyreS=(512, 544, 768, 800), tyreM=(768, 512, 1024, 768), tyreH=(0, 736, 256, 992), tyreI=(256, 736, 512, 992), tyreW=(512, 800, 736, 1024), jack=(768, 768, 1024, 832), dhl=(768, 832, 1024, 896), white=(960, 960, 1024, 1024))
# paint slots: 0 as modelled, 1 team colour, 2 second colour, 3 accent. lamps: 0 none, 1 always lit, 2 red light, 3 green light
TEAM, SECOND, ACCENT = 1, 2, 3
ITEMS = {}

class Item:
    def __init__(s, name, ground=False, reach=.6): s.name, s.ground, s.reach, s.V, s.P = name, ground, reach, [], []; ITEMS[name] = s
    def add(s, bm, col, rough=.5, metal=0., slot=0, lamp=0, uv=None, smooth=38, M=None):
        if M is not None: bm.transform(M)
        bm.normal_update(); bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.normal_update(); cs = math.cos(math.radians(smooth)); c = tuple(int(col[i:i + 2], 16) for i in (1, 3, 5)); w = AT["white"]
        whole = getattr(uv, "whole", False)
        for f in bm.faces:
            q = []; mid = f.calc_center_median()
            for l in f.loops:
                n = Vector()
                for g in l.vert.link_faces:
                    if g.normal.dot(f.normal) > cs: n += g.normal * g.calc_area()
                n = n.normalized() if n.length > 1e-12 else f.normal; t = (uv(f.normal, l.vert.co, mid) if whole else uv(f.normal, l.vert.co)) if uv else None; q.append((tuple(l.vert.co), tuple(n), t or ((w[0] + w[2]) / 2048, (w[1] + w[3]) / 2048)))
            s.P.append((q, c, rough, metal, slot, lamp))
        bm.free(); return s

def T(x=0, y=0, z=0): return Matrix.Translation((x, y, z))
def R(a, ax): return Matrix.Rotation(math.radians(a), 4, ax)
def box(w, h, d, bevel=.004, seg=1):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.scale(bm, vec=(w, h, d), verts=bm.verts)
    if bevel: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, .45 * min(w, h, d)), segments=seg, affect="EDGES", profile=.5)
    return bm
def lathe(prof, n=20, ax="Y", arc=360):
    """spin (radius, height) points round an axis"""
    bm = bmesh.new(); rings = []
    for r, y in prof:
        if r < 1e-6: rings.append([bm.verts.new((0, y, 0))]); continue
        rings.append([bm.verts.new((r * math.cos(2 * math.pi * k / n), y, r * math.sin(2 * math.pi * k / n))) for k in range(n)])
    for a, b in zip(rings, rings[1:]):
        for k in range(n):
            j = (k + 1) % n; q = [a[k % len(a)], a[j % len(a)], b[j % len(b)], b[k % len(b)]]; u = []
            for v in q:
                if v not in u: u.append(v)
            if len(u) > 2: bm.faces.new(u[::-1])
    if ax == "Z": bm.transform(R(90, "X"))
    if ax == "X": bm.transform(R(-90, "Z"))
    return bm
def cyl(r, h, n=16, ax="Y", b=.003, r2=None):
    r2 = r if r2 is None else r2; return lathe([(0, -h / 2), (r - b, -h / 2), (r, -h / 2 + b), (r2, h / 2 - b), (r2 - b, h / 2), (0, h / 2)], n, ax)
def tube(pts, r, n=8, closed=False, cap=True):
    bm = bmesh.new(); P = [Vector(p) for p in pts]; m = len(P); rings = []; up = None
    for i, p in enumerate(P):
        d = (P[(i + 1) % m if closed else min(i + 1, m - 1)] - P[i - 1 if (i or closed) else 0]).normalized(); e = (up - d * up.dot(d)) if up else d.orthogonal(); e.normalize(); up = e; f = d.cross(e); rr = r[i] if hasattr(r, "__len__") else r
        rings.append([bm.verts.new(p + (e * math.cos(2 * math.pi * k / n) + f * math.sin(2 * math.pi * k / n)) * rr) for k in range(n)])
    for a, b in list(zip(rings, rings[1:])) + ([(rings[-1], rings[0])] if closed else []):
        for k in range(n): bm.faces.new([a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]])
    if cap and not closed: bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    return bm
def bend(pts, r=.06, k=5):
    """round the corners of a path"""
    P = [Vector(p) for p in pts]; out = [P[0]]
    for a, b, c in zip(P, P[1:], P[2:]):
        u, v = (a - b), (c - b); q = min(r, u.length * .45, v.length * .45); u.normalize(); v.normalize()
        for i in range(k + 1): t = i / k; out.append((b + u * q) * (1 - t) ** 2 + b * 2 * t * (1 - t) + (b + v * q) * t * t)
    return out + [P[-1]]
def decal(name, o, u, v, w, h, flip=False):
    """print part of the sheet on the faces looking along u x v"""
    a = AT[name]; o, u, v = Vector(o), Vector(u), Vector(v); n = u.cross(v)
    def f(fn, p):
        if fn.dot(n) < .8: return None
        x, y = (p - o).dot(u) / w + .5, .5 - (p - o).dot(v) / h; x, y = min(max(x, 0), 1), min(max(y, 0), 1); return ((a[0] + 1.5 + (a[2] - a[0] - 3) * x) / 1024, (a[1] + 1.5 + (a[3] - a[1] - 3) * y) / 1024)
    return f
def many(*fs): return lambda n, p: next((q for q in (f(n, p) for f in fs) if q), None)

CARBON, STEEL, CHROME, BLACK, RUBBER, ALU = "#1b1c1f", "#8f9397", "#c9ccd0", "#151618", "#1c1c1d", "#a9adb2"

# ------------------------------------------------------------- the wheel gun: socket at the origin, +z back towards the man
g = Item("gun", reach=.25)
g.add(lathe([(.044, .004), (.050, 0), (.0565, .002), (.0585, .010), (.0585, .022), (.0545, .034), (.0465, .050), (.0385, .066), (.0365, .086), (.032, .088)], 26, "Z"), CHROME, .16, 1)
g.add(lathe([(.0, .036), (.038, .034), (.044, .004)], 20, "Z"), "#0b0b0c", .7)
g.add(lathe([(.034, .084), (.0415, .085), (.0425, .090), (.0425, .102), (.0405, .107), (.034, .108)], 24, "Z"), "#c01420", .35)
lab = many(decal("gun", (0, 0, .165), (0, 0, -1), (0, 1, 0), .13, .0325), decal("gun", (0, 0, .165), (0, 0, 1), (0, 1, 0), .13, .0325))
g.add(lathe([(.034, .106), (.043, .110), (.0455, .116), (.0455, .206), (.043, .213), (.036, .215)], 24, "Z"), "#1f2023", .42, .35)
for s in (-1, 1): g.add(box(.004, .036, .092, .0015), "#ffffff", .4, 0, uv=decal("gun", (0, 0, 0), (0, 0, -s), (0, 1, 0), .088, .030), M=T(s * .0445, 0, .161))
g.add(lathe([(.036, .213), (.0435, .216), (.0435, .226), (.036, .229)], 24, "Z"), CHROME, .2, 1)
g.add(lathe([(.034, .228), (.041, .232), (.043, .240), (.043, .330), (.041, .350), (.033, .366), (.018, .374), (0, .376)], 24, "Z"), "#2a2c30", .38, .5)
for k in range(5): g.add(lathe([(.0425, .252 + k * .014), (.0445, .254 + k * .014), (.0445, .258 + k * .014), (.0425, .260 + k * .014)], 20, "Z"), "#3a3d42", .4, .6)
g.add(box(.034, .118, .046, .012, 2), RUBBER, .75, M=T(0, -.088, .352) @ R(-14, "X")); g.add(box(.012, .030, .014, .004), "#c01420", .4, M=T(0, -.062, .320) @ R(-14, "X"))
g.add(cyl(.0135, .046, 14), CHROME, .2, 1, M=T(0, -.166, .372) @ R(-14, "X")); g.add(cyl(.018, .016, 6, b=.002), "#b08a3c", .35, .9, M=T(0, -.150, .368) @ R(-14, "X"))
g.add(tube([(0, .043, .262), (0, .066, .268), (0, .072, .285), (0, .066, .302), (0, .043, .308)], .005, 6), STEEL, .3, .9)

# ------------------------------------------------------------- flap driver for the front wing men
g = Item("driver", reach=.2)
g.add(cyl(.006, .13, 8, b=.001), CHROME, .25, 1, M=T(0, .065, 0)); g.add(cyl(.019, .034, 14, r2=.024), "#26282b", .5, M=T(0, .145, 0)); g.add(cyl(.027, .095, 14, b=.006), "#ffffff", .45, 0, ACCENT, M=T(0, .205, 0)); g.add(cyl(.024, .028, 14, b=.006), "#26282b", .6, M=T(0, .262, 0)); g.add(box(.034, .036, .11, .008, 2), RUBBER, .7, M=T(0, .220, -.066))

# ------------------------------------------------------------- jacks: pivot at the axle, handle out along +x, cradle arm the other way
for nm, off, hook in (("jackF", .98, (-.22, -.012)), ("jackR", .98, (-.25, .170))):
    g = Item(nm, reach=.35); c, s_ = math.cos(-off), math.sin(-off); hx, hy = hook[0] * c - hook[1] * s_, hook[0] * s_ + hook[1] * c   # stood at its rest angle the arm must meet the car
    for z in (-1, 1):
        g.add(lathe([(.030, -.021), (.052, -.022), (.066, -.018), (.071, -.008), (.071, .008), (.066, .018), (.052, .022), (.030, .021)], 24, "Z"), RUBBER, .8, M=T(0, 0, z * .185)); g.add(cyl(.050, .036, 18, "Z", .004), ALU, .35, .8, M=T(0, 0, z * .185))
        g.add(tube([(0, 0, z * .115), (.10, 0, z * .112), (.78, 0, z * .055), (.835, 0, z * .055)], .0155, 10), "#ffffff", .38, .1, TEAM)
        g.add(cyl(.0195, .115, 14, "Z", .005), RUBBER, .75, M=T(.86, 0, z * .165))
        g.add(box(math.hypot(hx, hy) + .05, .060, .012, .003), CARBON, .4, .1, M=T(hx / 2, hy / 2, z * .080) @ R(math.degrees(math.atan2(hy, hx)) + 180, "Z"))
    g.add(cyl(.0125, .42, 12, "Z"), CHROME, .25, 1); g.add(cyl(.0135, .44, 12, "Z"), "#2b2d30", .45, .6, M=T(.86, 0, 0))
    for x in (.20, .42, .62): g.add(cyl(.009, .20 - x * .10, 8, "Z", .001), STEEL, .35, .8, M=T(x, 0, 0))
    g.add(box(.30, .008, .155, .003), "#ffffff", .4, 0, TEAM, uv=decal("jack", (.34, 0, 0), (0, 0, -1), (1, 0, 0), .155, .30), M=T(.34, .014, 0)); g.add(box(.05, .018, .05, .004), "#d7b300", .5, M=T(.70, .012, 0))
    e = R(0, "X"); g.add(box(.060, .024, .20, .006, 2), RUBBER, .85, M=T(hx, hy, 0) @ R(math.degrees(off), "Z") @ T(0, .024 if nm == "jackF" else .018, 0)); g.add(cyl(.012, .18, 10, "Z"), STEEL, .3, .9, M=T(hx, hy, 0))
    g.add(tube([(.05, .03, 0), (.16, .055, 0), (.30, .050, 0)], .014, 8), "#d7b300", .45, .1)

# ------------------------------------------------------------- the boom that carries hoses and lights over the car: post at the origin, arm along -z
L = 7.8; H_ = 2.86; g = Item("boom", ground=True, reach=.8)
g.add(box(.62, .05, .62, .008), "#26282b", .5, .4, M=T(0, .025, 0)); g.add(box(.20, H_ + .5, .24, .02, 2), "#ffffff", .42, 0, SECOND, M=T(0, (H_ + .5) / 2, 0))
for x in (-.24, .24):
    for z in (-.24, .24): g.add(cyl(.016, .03, 6, b=.002), CHROME, .3, 1, M=T(x, .062, z))
o = -(L / 2 - .1)
def side(n, p, c):
    if abs(n.x) < .8: return None
    s = 1 if n.x > 0 else -1; z = -p.z; a = AT["boom"]
    for z0 in (2.05, 5.05):
        if abs(-c.z - z0) < 1.4: x = min(max((z - z0) / 2.80 * s + .5, 0), 1); y = min(max(.5 - (p.y - H_) / .26, 0), 1); return ((a[0] + 1.5 + 1021 * x) / 1024, (a[1] + 1.5 + 93 * y) / 1024)
side.whole = True   # a face is printed or it is not; its corners do not decide on their own
bm = box(.13, .26, L - .55, .012, 2); 
for z0 in (2.05, 5.05):
    for e in (-1.4, 1.4): bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, -(z0 + e) - o + .27 * 0 - .175), plane_no=(0, 0, 1))
g.add(bm, "#ffffff", .36, 0, SECOND, uv=side, M=T(0, H_, o + .175))
g.add(box(.136, .266, .55, .014, 2), "#ffffff", .4, 0, ACCENT, M=T(0, H_, -(L - .10) + .175)); g.add(box(.10, .02, L - .9, .004), "#2a2c2f", .5, .5, M=T(0, H_ - .138, o + .1))
g.add(tube([(0, H_ + .46, 0), (0, H_ + .15, -3.4)], .011, 6), STEEL, .35, .9); g.add(tube([(0, H_ + .46, 0), (0, H_ + .15, -6.6)], .011, 6), STEEL, .35, .9)
for z in (-1.55, -3.75, -5.95): g.add(box(.075, .035, 1.25, .008), "#c9ccd0", .4, .6, M=T(0, H_ - .168, z)); g.add(box(.058, .006, 1.19, 0), "#fff3e2", .5, 0, lamp=1, M=T(0, H_ - .189, z))
for z in (-2.42, -5.78): g.add(box(.17, .09, .13, .012, 2), "#2a2c2f", .45, .4, M=T(0, H_ - .16, z)); g.add(cyl(.05, .035, 14, "X"), ALU, .35, .8, M=T(.10, H_ - .165, z)); g.add(cyl(.018, .07, 10), CHROME, .25, 1, M=T(.0, H_ - .225, z))

g = Item("link", reach=.3); g.add(tube([(-2.3, 0, 0), (2.3, 0, 0)], .035, 12), "#ffffff", .4, .1, SECOND)
for x in (-2.3, 2.3): g.add(box(.10, .10, .16, .012, 2), "#2a2c2f", .45, .4, M=T(x, 0, 0))

g = Item("arm", reach=.3); g.add(tube([(0, 0, 0), (2.55, 0, 0)], .028, 12), "#ffffff", .4, .1, SECOND); g.add(box(.09, .09, .12, .010, 2), "#2a2c2f", .45, .4, M=T(0, 0, 0)); g.add(box(.07, .07, .09, .010, 2), "#2a2c2f", .45, .4, M=T(2.55, 0, 0))

# release light, facing the driver (+x is away from the car, so it looks along -x)
g = Item("signal", reach=.25); g.add(box(.10, .20, .46, .016, 2), "#17181a", .5); g.add(cyl(.012, 1.1, 8), STEEL, .4, .8, M=T(0, .64, 0)); g.add(box(.02, .24, .50, .006), "#ffffff", .45, 0, ACCENT, M=T(.058, 0, 0))
for z, l, c_ in ((-.11, 2, "#ff2413"), (.11, 3, "#19e05a")):
    g.add(lathe([(.078, 0), (.086, .004), (.086, .034), (.078, .036)], 20, "X"), "#0c0c0d", .6, M=T(-.084, 0, z)); g.add(lathe([(.077, 0), (.05, .010), (.0, .014)], 20, "X"), c_, .35, 0, lamp=l, M=T(-.062, 0, z) @ R(180, "Y"))

# hi-viz arrow board that marks where the nose stops
g = Item("board", reach=.3); g.add(box(.05, .62, .46, .010, 2), "#ffffff", .55, uv=many(decal("arrow", (0, 0, 0), (0, 0, 1), (0, 1, 0), .46, .62), decal("arrow", (0, 0, 0), (0, 0, -1), (0, 1, 0), .46, .62))); g.add(tube([(0, .30, 0), (0, .62, 0)], .014, 8), "#2a2c2f", .4, .6)

# ------------------------------------------------------------- rolling tool chest, 1.62 m wide, drawers looking along -z
g = Item("chest", ground=True, reach=.4); W, H, D = 1.62, .84, .60; y0 = .14
g.add(box(W, H, D, .012, 2), "#ffffff", .32, .0, TEAM, M=T(0, y0 + H / 2, 0)); g.add(box(W + .03, .035, D + .03, .010, 2), "#1a1b1d", .55, M=T(0, y0 + H + .017, 0)); g.add(box(W - .06, .03, D - .06, 0), "#0d0d0e", .8, M=T(0, y0 - .01, 0))
for x in (-W / 2 + .10, W / 2 - .10):
    for z in (-D / 2 + .09, D / 2 - .09): g.add(cyl(.052, .032, 16, "X", .008), RUBBER, .7, M=T(x, .052, z)); g.add(box(.050, .07, .07, .008), STEEL, .4, .8, M=T(x, .105, z))
for c_, (cx, cw) in enumerate(((-.535, .49), (0, .52), (.535, .49))):
    hs = [.10, .10, .13, .13, .30] if c_ != 1 else [.10, .16, .16, .34]; y = y0 + H - .035
    for k, h in enumerate(hs):
        h2 = h * (H - .06) / sum(hs); g.add(box(cw, h2 - .008, .022, .005), "#ffffff", .30, 0, TEAM, M=T(cx, y - h2 / 2, -D / 2 - .010)); g.add(box(cw - .05, .014, .016, .003), ALU, .3, .9, M=T(cx, y - .022, -D / 2 - .026)); y -= h2
g.add(box(1.10, .42, .012, .003), "#ffffff", .32, 0, TEAM, uv=decal("chest", (0, 0, 0), (-1, 0, 0), (0, 1, 0), .84, .42), M=T(0, .62, D / 2 + .004)); g.add(box(.012, .34, .34, .003), "#ffffff", .32, 0, TEAM, uv=many(decal("chest", (0, 0, 0), (0, 0, -1), (0, 1, 0), .68, .34)), M=T(W / 2 + .004, .64, 0))
g.add(tube(bend([(-W / 2 - .01, .80, -.22), (-W / 2 - .07, .80, -.22), (-W / 2 - .07, .80, .22), (-W / 2 - .01, .80, .22)], .04), .012, 8), CHROME, .25, 1)
yt = y0 + H + .035
g.add(box(.46, .05, .30, .008), "#25272a", .6, M=T(-.50, yt + .025, .06)); g.add(tube([(-.66, yt + .062, -.02), (-.34, yt + .062, .10)], .010, 8), CHROME, .25, 1); g.add(cyl(.018, .06, 10, "X"), RUBBER, .7, M=T(-.34, yt + .062, .10) @ R(-20, "Y"))
for k in range(5): g.add(cyl(.016 + .003 * k, .05, 12), CHROME, .25, 1, M=T(-.02 + k * .052, yt + .026, .16))
g.add(box(.30, .012, .21, .005), "#111214", .4, M=T(.52, yt + .012, -.05) @ R(12, "Y")); g.add(box(.275, .004, .185, 0), "#ffffff", .3, 0, lamp=1, uv=decal("scr1", (0, 0, 0), (1, 0, 0), (0, 0, -1), .275, .185), M=T(.52, yt + .0195, -.05) @ R(12, "Y")); g.add(cyl(.038, .105, 18, b=.006), "#ffffff", .5, 0, ACCENT, M=T(.22, yt + .053, -.12)); g.add(box(.12, .07, .08, .01), "#d9a400", .5, M=T(.14, yt + .036, .12) @ R(25, "Y"))

# ------------------------------------------------------------- wheels as they wait: fronts and rears, the tyre laid on its axle (z)
def wheel(nm, w, comp=True, R0=.36, n=30):
    g = Item(nm, reach=.30); h = w / 2; a = AT["tyreS"]; q = 256
    def sw(nn, p):
        r = math.hypot(p.x, p.y)
        if abs(nn.z) < .35 and r > R0 - .012: return None
        s = 1 if nn.z >= 0 else -1; k = r / R0 * .485; return ("sw", .5 + s * p.x / max(r, 1e-6) * k, .5 - p.y / max(r, 1e-6) * k)
    g.add(lathe([(.236, -h + .012), (.262, -h + .001), (.300, -h - .005), (.330, -h + .002), (.349, -h + .020), (.3585, -h + .045), (R0, -h * .4), (R0, h * .4), (.3585, h - .045), (.349, h - .020), (.330, h - .002), (.300, h + .005), (.262, h - .001), (.236, h - .012)], n, "Z"), "#ffffff", .82, 0, uv=sw, smooth=60)
    for s in (-1, 1):
        M = T(0, 0, 0) if s > 0 else R(180, "Y"); g.add(lathe([(.236, h - .012), (.231, h - .010), (.226, h - .030), (.214, h - .060), (.060, h - .085), (.050, h - .070), (.044, h - .040), (.0, h - .040)], n, "Z"), "#25272b", .38, .55, M=M)
        for k in range(10):
            an = 36 * k; g.add(box(.150, .016, .020, .004), "#33363b", .35, .7, M=M @ R(an, "Z") @ T(.138, 0, h - .058) @ R(9, "Y"))
        g.add(cyl(.026, .03, 6, "Z", .003), "#d8dade", .25, .9, M=M @ T(0, 0, h - .030))
    return g
wheel("wheelF", .30); wheel("wheelR", .38)

# ------------------------------------------------------------- a set in its blankets on a trolley, heaters plugged in
g = Item("trolley", ground=True, reach=.5); W = 1.66
for z in (-.27, .27): g.add(tube([(-W / 2, .17, z), (W / 2, .17, z)], .019, 8), STEEL, .4, .8); g.add(tube(bend([(-W / 2, .17, z), (-W / 2, 1.02, z), (-W / 2, 1.02, 0)], .08), .017, 8), "#ffffff", .4, .1, TEAM)
g.add(tube(bend([(-W / 2, 1.02, -.27), (-W / 2, 1.10, 0), (-W / 2, 1.02, .27)], .05), .017, 8), "#ffffff", .4, .1, TEAM)
for x in (-W / 2 + .05, 0, W / 2 - .05): g.add(cyl(.013, .54, 8, "Z", .001), STEEL, .4, .8, M=T(x, .17, 0))
for x in (-W / 2 + .06, W / 2 - .06):
    for z in (-.27, .27): g.add(cyl(.062, .035, 16, "Z", .008), RUBBER, .7, M=T(x, .062, z)); g.add(box(.06, .08, .05, .008), STEEL, .4, .8, M=T(x, .125, z))
for k, x in enumerate((-.42, .40)):
    M = T(x, .545, 0); prof = [(.185, -.262), (.250, -.268), (.330, -.262), (.372, -.238)]; m = 7
    for i in range(m): a = -.222 + i * .444 / m; b = a + .444 / m; prof += [(.384, a + .008), (.390, (a + b) / 2), (.384, b - .008)]
    prof += [(.372, .238), (.330, .262), (.250, .268), (.185, .262)]; aa = AT["blanket"]
    def bl(n, p, x=x):
        r = math.hypot(p.x - x, p.y - .545)
        if r > .366:  # printed round the tread, twice
            t = math.atan2(p.y - .545, p.x - x) / math.pi; t = t if t >= 0 else t + 1; return ("b", t, .5 - p.z / .50)
        return None
    g.add(lathe(prof, 32, "Z"), "#1d1e20", .88, 0, uv=None, smooth=50, M=M)
    a = AT["blanket"]; bm = bmesh.new(); vs = []
    for i in range(13):
        th = math.radians(28 + i * 124 / 12); vs.append([bm.verts.new((x + .3935 * math.cos(th), .545 + .3935 * math.sin(th), z)) for z in (-.115, .115)])
    for p, q in zip(vs, vs[1:]): bm.faces.new([p[0], p[1], q[1], q[0]][::-1])
    pos = {v: (1 - i / 12, j) for i, r in enumerate(vs) for j, v in enumerate(r)}; key = {tuple(round(c, 5) for c in v.co): t for v, t in pos.items()}
    g.add(bm, "#ffffff", .85, 0, uv=lambda n, p, key=key, a=a: (lambda t: ((a[0] + 2 + 508 * (1 - t[0])) / 1024, (a[1] + 2 + 124 * (1 - t[1])) / 1024))(key[tuple(round(c, 5) for c in p)]), smooth=60)
    for q_ in ([(.185, .262), (.150, .250), (0, .246)], [(0, -.246), (.150, -.250), (.185, -.262)]): g.add(lathe(q_, 24, "Z"), "#141516", .9, smooth=60, M=M)
    g.add(cyl(.030, .06, 10, "Z"), "#d8dade", .3, .8, M=T(x, .545, -.235)); g.add(tube([(x + .1, .84, -.25), (x + .16, .95, -.20), (-W / 2 + .12, .98, -.06)], .006, 6), "#d9a400", .6)
g.add(box(.09, .26, .22, .010, 2), "#26282b", .5, .2, M=T(-W / 2 + .06, .92, 0)); g.add(box(.004, .05, .10, 0), "#ff5a1e", .4, 0, lamp=1, M=T(-W / 2 + .107, .97, 0)); g.add(box(.006, .16, 1.0, .002), "#ffffff", .5, 0)

# ------------------------------------------------------------- timing stand: three screens on a post
g = Item("screens", ground=True, reach=.4); g.add(cyl(.27, .035, 24, b=.01), "#222427", .5, .4, M=T(0, .018, 0)); g.add(cyl(.028, 1.62, 14), "#2b2d30", .45, .5, M=T(0, .83, 0)); g.add(tube([(-.62, 1.52, .05), (0, 1.52, .0), (.62, 1.52, .05)], .018, 10), "#2b2d30", .45, .5)
for k, (x, a) in enumerate(((-.66, 18), (0, 0), (.66, -18))):
    M = T(x, 1.52, -.06 - (.10 if k != 1 else 0)) @ R(a, "Y"); g.add(box(.64, .385, .034, .008, 2), "#121315", .45, M=M); g.add(box(.616, .356, .004, 0), "#ffffff", .25, 0, lamp=1, uv=lambda n, p, M=M, k=k: (lambda q: ((AT[f"scr{k + 1}"][0] + 2 + 252 * min(max(.5 - q.x / .616, 0), 1)) / 1024, (AT[f"scr{k + 1}"][1] + 2 + 156 * min(max(.5 - q.y / .356, 0), 1)) / 1024))(M.inverted() @ p) if n.dot(M.to_3x3() @ Vector((0, 0, -1))) > .8 else None, M=M @ T(0, 0, -.018)); g.add(box(.05, .12, .06, .008), "#2b2d30", .5, .4, M=M @ T(0, 0, .04))
g.add(box(.60, .03, .34, .008), "#222427", .6, M=T(0, 1.06, -.12)); g.add(box(.42, .016, .14, .004), "#101113", .6, M=T(-.02, 1.083, -.14)); g.add(box(.055, .025, .10, .010, 2), "#101113", .5, M=T(.25, 1.088, -.13))

# ------------------------------------------------------------- blower that cools the radiators in the garage
g = Item("fan", ground=True, reach=.35)
g.add(lathe([(.250, -.13), (.268, -.135), (.275, -.125), (.275, .125), (.268, .135), (.250, .13), (.246, .0), (.250, -.13)], 30, "Z"), "#ffffff", .4, .05, TEAM, M=T(0, .92, 0)); g.add(lathe([(.0, -.02), (.07, -.02), (.075, .05), (.03, .075), (0, .078)], 18, "Z"), "#2a2c2f", .5, .3, M=T(0, .92, 0) @ R(180, "Y"))
for k in range(7): g.add(box(.17, .010, .085, .003), "#3a3d41", .45, .3, M=T(0, .92, 0) @ R(k * 360 / 7, "Z") @ T(.155, 0, 0) @ R(32, "X"))
for r in (.10, .15, .20, .245):
    for z in (-.132, .132): g.add(tube([(r * math.cos(t), .92 + r * math.sin(t), z) for t in np.linspace(0, 2 * math.pi, 26)[:-1]], .0028, 4, closed=True), STEEL, .35, .9)
for k in range(6):
    for z in (-.134, .134): c_, s_ = math.cos(k * math.pi / 3), math.sin(k * math.pi / 3); g.add(tube([(c_ * .05, .92 + s_ * .05, z), (c_ * .262, .92 + s_ * .262, z)], .0028, 4), STEEL, .35, .9)
for s in (-1, 1): g.add(tube(bend([(s * .285, .92, 0), (s * .33, .92, 0), (s * .33, .10, 0), (s * .33, .06, .28)], .08), .016, 8), "#2b2d30", .45, .5); g.add(tube([(s * .33, .08, 0), (s * .33, .06, -.28)], .016, 8), "#2b2d30", .45, .5); g.add(cyl(.055, .03, 14, "X", .006), RUBBER, .75, M=T(s * .33, .055, .28))
g.add(cyl(.013, .66, 8, "X"), "#2b2d30", .45, .5, M=T(0, .10, 0)); g.add(box(.14, .10, .08, .01), "#2a2c2f", .5, M=T(.10, .60, 0))

# ------------------------------------------------------------- extinguishers: a hand one and the wheeled one
def ext(nm, r, h, big=False):
    g = Item(nm, ground=not big or True, reach=.3); y = .20 if big else 0; ed = lambda n, p: None
    g.add(lathe([(0, y), (r - .01, y), (r, y + .012), (r, y + h * .80), (r * .93, y + h * .87), (r * .62, y + h * .945), (r * .30, y + h * .975), (r * .30, y + h), (0, y + h)], 22), "#b3121b", .28, .0)
    a = AT["ext"]; bm = bmesh.new(); vs = [[bm.verts.new((r * 1.006 * math.cos(t), yy, r * 1.006 * math.sin(t))) for yy in (y + h * .30, y + h * .62)] for t in np.linspace(-1.1, 1.1, 9)]
    for p, q in zip(vs, vs[1:]): bm.faces.new([p[0], p[1], q[1], q[0]])
    key = {tuple(round(c, 5) for c in v.co): (1 - i / 8, j) for i, q in enumerate(vs) for j, v in enumerate(q)}
    g.add(bm, "#ffffff", .35, uv=lambda n, p: (lambda t: ((a[0] + 2 + 124 * t[0]) / 1024, (a[1] + 2 + 124 * (1 - t[1])) / 1024))(key[tuple(round(c, 5) for c in p)]), smooth=60)
    yy = y + h; g.add(cyl(r * .34, .035, 12), CHROME, .25, 1, M=T(0, yy + .012, 0)); g.add(box(.022, .022, .11, .005), "#17181a", .5, M=T(0, yy + .038, .028)); g.add(box(.020, .012, .12, .004), "#17181a", .5, M=T(0, yy + .066, .034) @ R(-10, "X")); g.add(cyl(.016, .012, 12, "X"), "#e9e7e1", .4, M=T(.025, yy + .012, 0))
    g.add(tube(bend([(-.012, yy + .02, 0), (-r - .035, yy + .01, .0), (-r - .030, y + h * .55, .015), (-r - .012, y + h * .22, .02)], .05), .0085 if not big else .013, 7), "#151618", .6); g.add(cyl(.016, .10, 10, r2=.010), "#151618", .6, M=T(-r - .012, y + h * .16, .02))
    if big:
        for s in (-1, 1): g.add(cyl(.13, .045, 20, "X", .012), RUBBER, .75, M=T(s * (r + .05), .13, -.10)); g.add(cyl(.07, .05, 14, "X"), "#b3121b", .4, M=T(s * (r + .05), .13, -.10)); g.add(tube(bend([(s * (r - .02), .16, -.10), (s * (r - .02), .16, -r - .03), (s * (r - .02), 1.14, -r - .05)], .05), .013, 8), "#17181a", .45, .5)
        g.add(cyl(.013, 2 * r - .02, 8, "X"), "#17181a", .45, .5, M=T(0, 1.14, -r - .05)); g.add(cyl(.012, 2 * r + .10, 8, "X"), STEEL, .4, .8, M=T(0, .13, -.10))
ext("bottle", .080, .52); ext("cart", .150, .92, True)

# ------------------------------------------------------------- air bottles for the guns, four in a frame
g = Item("air", ground=True, reach=.5); g.add(box(1.10, .05, .34, .010), "#26282b", .5, .3, M=T(0, .10, 0))
for k in range(4):
    x = -.39 + .26 * k; g.add(lathe([(0, .125), (.106, .125), (.114, .135), (.114, 1.26), (.102, 1.33), (.060, 1.40), (.034, 1.42), (.034, 1.47), (0, 1.47)], 22), "#ffffff" if False else "#17181b", .35, .15, M=T(x, 0, 0)); g.add(lathe([(.1145, 1.20), (.1150, 1.262), (.1035, 1.331), (.061, 1.402)], 22), "#d8d9da", .4, .1, M=T(x, 0, 0)); g.add(cyl(.020, .06, 10), "#b08a3c", .3, .9, M=T(x, 1.49, 0)); g.add(cyl(.032, .02, 12), "#17181a", .5, M=T(x, 1.53, 0))
    a = AT["bottle"]; g.add(box(.085, .085, .004, .001), "#ffffff", .4, uv=decal("bottle", (0, 0, 0), (-1, 0, 0), (0, 1, 0), .085, .085), M=T(x, .92, -.114)); g.add(cyl(.026, .018, 14, "Z"), "#e9e7e1", .35, M=T(x + .035, 1.50, -.03)) if k % 2 else None
g.add(tube([(-.39, 1.50, .02), (-.26, 1.56, .03), (-.13, 1.50, .02), (0, 1.56, .03), (.13, 1.50, .02), (.26, 1.56, .03), (.39, 1.50, .02), (.50, 1.42, .06), (.52, .5, .12)], .008, 6), "#d9a400", .55)
for y in (.55, 1.06): g.add(tube([(-.53, y, -.128), (.53, y, -.128)], .010, 6), STEEL, .4, .8); g.add(tube([(-.53, y, .128), (.53, y, .128)], .010, 6), STEEL, .4, .8)
for s in (-1, 1):
    g.add(tube(bend([(s * .53, .12, -.14), (s * .53, 1.16, -.14), (s * .53, 1.16, .14), (s * .53, .12, .14)], .05), .015, 8), "#ffffff", .4, .1, TEAM)
    for z in (-.14, .14): g.add(cyl(.045, .03, 14, "X", .006), RUBBER, .7, M=T(s * .46, .045, z))

# ------------------------------------------------------------- the limiter board, cones, a stool
g = Item("limit", ground=True, reach=.4); g.add(box(.60, .04, .42, .010), "#26282b", .6, M=T(0, .02, 0)); g.add(box(.05, 1.9, .05, .006), STEEL, .45, .7, M=T(0, .97, .03)); g.add(box(.86, .86, .03, .012, 2), "#ffffff", .45, uv=many(decal("limiter", (0, 0, 0), (1, 0, 0), (0, 1, 0), .86, .86), decal("limiter", (0, 0, 0), (-1, 0, 0), (0, 1, 0), .86, .86)), M=T(0, 1.72, 0))
g = Item("cone", ground=True, reach=.3); g.add(box(.38, .035, .38, .012, 2), "#c9400c", .7, M=T(0, .018, 0))
for a, b, c_ in ((0, .22, "#d6470d"), (.22, .40, "#e6e6e2"), (.40, .50, "#d6470d"), (.50, .60, "#e6e6e2"), (.60, .70, "#d6470d")): r = lambda y: .138 - .155 * y; g.add(lathe([(r(a), .035 + a), (r(b), .035 + b)] + ([(r(b) - .006, .035 + b + .004), (0, .035 + b - .02)] if b == .70 else []), 22), c_, .55 if c_[1] == "d" else .35, smooth=60)
g = Item("stool", ground=True, reach=.3); g.add(cyl(.17, .06, 22, b=.018), "#ffffff", .6, 0, TEAM, M=T(0, .62, 0)); g.add(cyl(.022, .50, 12), CHROME, .25, 1, M=T(0, .34, 0)); g.add(cyl(.20, .025, 22, b=.008), "#26282b", .5, .4, M=T(0, .02, 0)); g.add(tube([(.16 * math.cos(t), .26, .16 * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 21)[:-1]], .009, 6, closed=True), CHROME, .3, 1)
g = Item("tablet", reach=.15); g.add(box(.20, .012, .275, .005), "#131416", .45); g.add(box(.18, .004, .25, 0), "#ffffff", .25, 0, lamp=1, uv=decal("scr2", (0, 0, 0), (0, 0, 1), (1, 0, 0), .25, .18), M=T(0, .0065, 0))

# ------------------------------------------------------------- occlusion, then the file
dirs = []; n = 44
for i in range(n): z = 1 - (i + .5) / n; a = i * 2.399963; r = math.sqrt(max(0, 1 - z * z)); dirs.append((r * math.cos(a), r * math.sin(a), z))
dirs = [Vector(d) for d in dirs]
def bake(it):
    vs, fs = [], []
    for q, *_ in it.P: k = len(vs); vs += [c[0] for c in q]; fs.append((k, k + 1, k + 2))
    if it.ground: k = len(vs); vs += [(-20, 0, -20), (20, 0, -20), (20, 0, 20), (-20, 0, 20)]; fs += [(k, k + 2, k + 1), (k, k + 3, k + 2)]
    B = BVHTree.FromPolygons(vs, fs); memo = {}
    def ao(p, nr):
        key = tuple(round(c, 4) for c in p) + tuple(round(c, 1) for c in nr)
        if key not in memo:
            nr = Vector(nr); t = nr.orthogonal().normalized(); b = nr.cross(t); o = Vector(p) + nr * .0015; h = w = 0
            for d in dirs: v = t * d.x + b * d.y + nr * d.z; hit = B.ray_cast(o, v, it.reach); w += d.z; h += d.z * (1 if hit[0] is None else min(1, .75 * (hit[3] / it.reach) ** .7))
            memo[key] = h / w
        return memo[key]
    return ao
A = {k: [] for k in ("p", "n", "u", "c", "o", "r", "m", "s", "l")}; I = []; items = {}; tot = 0
for nm, it in ITEMS.items():
    ao = bake(it); ids = {}; i0 = len(I); v0 = len(A["p"])
    for q, c, ro, me, sl, la in it.P:
        for p, nr, t in q:
            if t[0] == "sw": a = AT["tyreS"]; t = ((a[0] + 256 * t[1]) / 1024, (a[1] + 256 * t[2]) / 1024); s2 = 9
            else: s2 = sl
            k = tuple(round(x, 5) for x in p) + tuple(round(x, 2) for x in nr) + tuple(round(x, 5) for x in t) + (c, ro, me, s2, la)
            if k not in ids: ids[k] = len(A["p"]); A["p"].append(p); A["n"].append(nr); A["u"].append(t); A["c"].append(c); A["o"].append(ao(p, nr)); A["r"].append(ro); A["m"].append(me); A["s"].append(s2); A["l"].append(la)
            I.append(ids[k] - v0)
    items[nm] = [v0, len(A["p"]) - v0, i0, len(I) - i0]; tot += (len(I) - i0) // 3; print("[gear]", nm, items[nm][1], "verts", items[nm][3] // 3, "tris")
A = {k: np.array(v, float) for k, v in A.items()}; lo, hi = A["p"].min(0), A["p"].max(0); q = lambda x: np.round(x).astype(int)
cols = [("p", "u2", q((A["p"] - lo) / (hi - lo) * 65535)), ("n", "i1", q(A["n"] * 127)), ("u", "u2", q(A["u"] * 16383)), ("c", "u1", q(A["c"])), ("o", "u1", q(A["o"] * 255)[:, None]), ("r", "u1", q(A["r"] * 255)[:, None]), ("m", "u1", q(A["m"] * 255)[:, None]), ("s", "u1", q(A["s"])[:, None]), ("l", "u1", q(A["l"])[:, None]), ("i", "u2", np.array(I)[:, None])]
out = []; lay = []
for k, ty, a in cols:
    d = np.diff(a, axis=0, prepend=np.zeros((1, a.shape[1]), int)); lay.append([k, ty, *a.shape])
    if ty[1] == "2": d = d & 0xffff; out += [(d & 255).astype(np.uint8).T.tobytes(), (d >> 8).astype(np.uint8).T.tobytes()]
    else: out.append((d & 255).astype(np.uint8).T.tobytes())
h = json.dumps(dict(layout=lay, items=items, lo=lo.tolist(), hi=hi.tolist(), sheet=AT), separators=(",", ":")).encode(); h += b" " * (-len(h) % 4); raw = struct.pack("<I", len(h)) + h + b"".join(out); z = gzip.compress(raw, 9, mtime=0); open(OUT + "/gear.bin", "wb").write(z); print("[gear] total", len(A["p"]), "verts", tot, "tris", len(z) // 1024, "KB")
