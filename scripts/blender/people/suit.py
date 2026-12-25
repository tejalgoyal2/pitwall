# The overalls: a loose shell round the body, draped by Blender's cloth solver in two poses.
#   MH_DATA=... blender -b -t 4 --factory-startup --python suit.py -- work_dir
import bpy, sys, os, time
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import human as H, rig as K
OUT = sys.argv[sys.argv.index("--") + 1]; FAST = "fast" in sys.argv
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene

BODY = dict(sex="male", age="young", muscle=.58, weight=.52, height=.05, prop=.6)
P = H.shape(**BODY); sk = H.skeleton(P); R = K.Rig(sk); W = H.weights(R.names); V0, UV0, F, FT, G = H.base()
g = H.groups()

# ---- the cage: the outer shell of the base mesh, cut above the boots, with a short stand-up collar
def dom(b): return W[:, [R.ix[q] for q in b]].sum(1)
foot = dom(["foot_l", "ball_l", "foot_r", "ball_r"]); neck_z = P[g["joint-neck"]].mean(0)[2]
keep = [f for f, q in zip(F, G) if q == "helper-tights" and np.mean(foot[f]) < .5 and P[f, 2].mean() > .085 and P[f, 2].mean() < 1.545]
ids = sorted({i for f in keep for i in f}); m = {i: k for k, i in enumerate(ids)}; C = P[ids].copy(); CW = W[ids]; CF = [[m[i] for i in f] for f in keep]
me = bpy.data.meshes.new("cage"); me.from_pydata([tuple(p) for p in C], [], CF); me.update()
nb = [[] for _ in C]
for e in me.edges: a, b = e.vertices; nb[a].append(b); nb[b].append(a)
cnt = {}
for f in CF:
    for a, b in zip(f, f[1:] + f[:1]): cnt[tuple(sorted((a, b)))] = cnt.get(tuple(sorted((a, b))), 0) + 1
rim = sorted({i for e, c in cnt.items() if c == 1 for i in e}); rimset = set(rim)
bn = [np.array([j for j in n if (j in rimset) == (i in rimset)] or n) if i in rimset else np.array(n) for i, n in enumerate(nb)]
def smooth(X, it, k=.5):
    for _ in range(it): X = X + k * (np.stack([X[n].mean(0) for n in bn]) - X)
    return X
def normals(X, F):
    N = np.zeros_like(X); T = np.array([(f[0], f[1], f[2]) for f in F] + [(f[0], f[2], f[3]) for f in F if len(f) == 4]); c = np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]])
    for k in range(3): np.add.at(N, T[:, k], c)
    return N / np.maximum(1e-9, np.linalg.norm(N, axis=1, keepdims=True))
# how loose, by where it is on the body
b = lambda *q: CW[:, [R.ix[k] for k in q]].sum(1); z = C[:, 2]
along = lambda a, c: np.clip(((C - R.head[R.ix[a]]) @ (R.head[R.ix[c]] - R.head[R.ix[a]])) / np.sum((R.head[R.ix[c]] - R.head[R.ix[a]]) ** 2), 0, 1)
arm_t = np.where(C[:, 0] > 0, along("lowerarm_l", "hand_l"), along("lowerarm_r", "hand_r")) * (b("lowerarm_l", "lowerarm_r", "hand_l", "hand_r") > .3); leg_t = np.where(C[:, 0] > 0, along("calf_l", "foot_l"), along("calf_r", "foot_r")) * (b("calf_l", "calf_r", "foot_l", "foot_r") > .3)
loose = .014 + .020 * b("thigh_l", "thigh_r", "calf_l", "calf_r") + .012 * b("upperarm_l", "upperarm_r", "lowerarm_l", "lowerarm_r") + .014 * b("pelvis", "spine_01") + .012 * b("spine_02", "spine_03")
loose *= 1 - .85 * np.clip((arm_t - .80) / .15, 0, 1); loose *= 1 - .75 * np.clip((leg_t - .84) / .12, 0, 1); loose *= 1 - .7 * np.clip((z - 1.47) / .05, 0, 1)
S = smooth(C, 10); S = S + normals(S, CF) * (loose + .006)[:, None]
for _ in range(12):  # smoothing pulls it in at the convex parts: push back out until it clears the body everywhere
    d = np.einsum("ij,ij->i", S - C, normals(C, CF)); S += normals(C, CF) * np.maximum(0, loose * .8 - d)[:, None]; S = smooth(S, 1, .3)
S[:, 0] = np.where(C[:, 0] > 1e-4, np.maximum(S[:, 0], .004), np.where(C[:, 0] < -1e-4, np.minimum(S[:, 0], -.004), 0))   # the legs of the trousers never start inside each other
# belt height and cuffs hold the cloth; everything else hangs
waist = np.exp(-((z - 1.045) / .022) ** 2) * (1 - np.clip(b("upperarm_l", "upperarm_r", "lowerarm_l", "lowerarm_r", "hand_l", "hand_r") * 3, 0, 1))
pin = np.clip((arm_t - .93) / .05, 0, 1) + np.clip((leg_t - .945) / .04, 0, 1) + np.clip((z - 1.49) / .03, 0, 1) * (b("neck_01", "spine_03", "head") > .5); pin = np.clip(pin, 0, 1)
print("[suit] cage", len(C), "verts", len(CF), "quads, rim", len(rim), "waist", (waist > .5).sum(), "pins", (pin > .5).sum(), flush=True)

# ---- the dense mesh the solver sees: the cage split twice, so every cage corner is one of its points
def obj(name, X, F):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(map(float, p)) for p in X], [], F); me.update(); o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); return o
# even out the spacing, or the tight rows across the chest crumple like silk
from mathutils.bvhtree import BVHTree
tr = BVHTree.FromPolygons([tuple(p) for p in S], CF); Q = S.copy()
for _ in range(60):
    Q2 = smooth(Q, 1, .5); Q2[rim] = S[rim]; Q = np.array([tr.find_nearest(tuple(p))[0] for p in Q2]); Q[rim] = S[rim]
Q[:, 0] = np.where(np.abs(C[:, 0]) < 1e-4, 0, Q[:, 0]); S = Q
cage = obj("cage", S, CF); LV = 1   # the cloth is thick: points 1.5 cm apart fold the way three layers of Nomex do
def dense(attr):
    """carry a per-corner value through the same subdivision"""
    o = obj("tmp", np.stack([attr, attr * 0, attr * 0], 1) if attr.ndim == 1 else attr, CF); md = o.modifiers.new("s", "SUBSURF"); md.levels = LV; md.subdivision_type = "SIMPLE"; me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); q = np.zeros(len(me.vertices) * 3); me.vertices.foreach_get("co", q); bpy.data.objects.remove(o); q = q.reshape(-1, 3); return q[:, 0] if attr.ndim == 1 else q
md = cage.modifiers.new("s", "SUBSURF"); md.levels = LV; md.boundary_smooth = "ALL"; hm = bpy.data.meshes.new_from_object(cage.evaluated_get(bpy.context.evaluated_depsgraph_get()))
HX = np.zeros(len(hm.vertices) * 3); hm.vertices.foreach_get("co", HX); HX = HX.reshape(-1, 3); HF = [tuple(p.vertices) for p in hm.polygons]
HW = np.stack([dense(CW[:, j]) for j in range(CW.shape[1])], 1); HW /= HW.sum(1, keepdims=True); Hpin, Hwaist = dense(pin), dense(waist); sc.collection.objects.unlink(cage)
print("[suit] cloth", len(HX), "verts", flush=True)

# ---- the body it falls on
body = [f for f, q in zip(F, G) if q == "body" and dom(["head", "neck_01"])[f].mean() < .75 and sum(W[f][:, [i for i, n in enumerate(R.names) if any(k in n for k in ("index", "middle", "ring", "pinky", "thumb"))]].sum(1)) < 1]
bi = sorted({i for f in body for i in f}); bm = {i: k for k, i in enumerate(bi)}; BX, BW, BF = P[bi], W[bi], [[bm[i] for i in f] for f in body]
# underwear, not skin: ease the creases of the bare body so the cloth never reads as painted on
bnb = [set() for _ in BX]
for f in BF:
    for a_, b_ in zip(f, f[1:] + f[:1]): bnb[a_].add(b_); bnb[b_].add(a_)
bnb = [np.array(sorted(n)) for n in bnb]; trunk = BW[:, [R.ix[q] for q in ("pelvis", "spine_01", "spine_02", "spine_03")]].sum(1) + .6 * BW[:, [R.ix[q] for q in ("thigh_l", "thigh_r")]].sum(1); n0 = normals(BX, BF); Y0 = BX.copy()
for _ in range(40): BX = BX + (.5 * np.clip(trunk, 0, 1))[:, None] * (np.stack([BX[n].mean(0) for n in bnb]) - BX)
BX = BX + n0 * np.clip(np.einsum("ij,ij->i", Y0 - BX, n0), 0, .02)[:, None]
def split(X, F, kind):
    o = obj("tmp", X, F); md = o.modifiers.new("s", "SUBSURF"); md.levels = 1; md.subdivision_type = kind; md.boundary_smooth = "ALL"; me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); q = np.zeros(len(me.vertices) * 3); me.vertices.foreach_get("co", q); f = [tuple(p.vertices) for p in me.polygons]; bpy.data.objects.remove(o); return q.reshape(-1, 3), f
S1, SF1 = split(S, CF, "SIMPLE"); SX, DF = split(S1, SF1, "SIMPLE")
np.savez(os.path.join(OUT, "cage.npz"), S=S, CF=np.array(CF, dtype=np.int32), CW=CW, C=C, pin=pin, waist=waist, SX=SX, HF=np.array(DF, dtype=np.int32), P=P, W=W, names=np.array(R.names), head=R.head, tail=R.tail, parent=np.array(R.parent), ids=np.array(ids))

def drape(name, k1, move, settle):
    KEYS = max(2, move // 2); ks = np.linspace(0, 1, KEYS + 1); e = ks * ks * (3 - 2 * ks)
    def keyed(o, X, w, fn):
        o.shape_key_add(name="r"); 
        for j, t in enumerate(e):
            # from the pose the body was modelled in, to the one we want
            T = R.pose({b: mix(np.eye(3), r, t) for b, r in K.training(R, k1).items()}); Y = fn(X, w, T); s = o.shape_key_add(name=f"k{j}"); s.data.foreach_set("co", Y.reshape(-1))
        sk = o.data.shape_keys; sk.use_relative = False
        fr = [kb.frame for kb in sk.key_blocks]
        sk.eval_time = fr[1]; sk.keyframe_insert("eval_time", frame=1); sk.eval_time = fr[-1]; sk.keyframe_insert("eval_time", frame=1 + move)
        for fc in curves(sk):
            for kp in fc.keyframe_points: kp.interpolation = "LINEAR"
    bo = obj("body", BX, BF); keyed(bo, BX, BW, K.dqs); bo.modifiers.new("c", "COLLISION"); bo.collision.thickness_outer = .004; bo.collision.thickness_inner = .05; bo.collision.cloth_friction = 12; bo.collision.damping = .6
    co = obj("cloth", HX, HF); keyed(co, HX, HW, K.dqs)
    vp, vs = co.vertex_groups.new(name="pin"), co.vertex_groups.new(name="shrink")
    for i in range(len(HX)):
        if Hpin[i] > .01: vp.add([i], float(Hpin[i]), "REPLACE")
        vs.add([i], float(np.clip(Hwaist[i] + Hpin[i], 0, 1)), "REPLACE")
    cl = co.modifiers.new("cloth", "CLOTH"); s = cl.settings; c = cl.collision_settings
    s.quality = 12; s.mass = .45; s.air_damping = 2.; s.tension_stiffness = s.compression_stiffness = 35; s.shear_stiffness = 14; s.bending_stiffness = 3.; s.tension_damping = s.compression_damping = 12; s.shear_damping = 8; s.bending_damping = 1.
    s.vertex_group_mass = "pin"; s.pin_stiffness = 3; s.vertex_group_shrink = "shrink"; s.shrink_min = -.06; s.shrink_max = .04
    c.collision_quality = 5; c.distance_min = .006; c.use_self_collision = True; c.self_distance_min = .006; c.self_friction = 8; c.damping = .5
    end = 1 + move + settle; sc.frame_end = end; cl.point_cache.frame_start = 1; cl.point_cache.frame_end = end; t0 = time.time()
    for f in range(1, end + 1):
        sc.frame_set(f)
        if f % 10 == 0: print("[suit]", name, f, "/", end, round(time.time() - t0), "s", flush=True)
    ev = co.evaluated_get(bpy.context.evaluated_depsgraph_get()); q = np.zeros(len(HX) * 3); ev.data.vertices.foreach_get("co", q); eb = bo.evaluated_get(bpy.context.evaluated_depsgraph_get()); bq = np.zeros(len(BX) * 3); eb.data.vertices.foreach_get("co", bq)
    np.savez(os.path.join(OUT, f"drape_{name}.npz"), X=split(q.reshape(-1, 3), HF, "CATMULL_CLARK")[0], body=bq.reshape(-1, 3), BF=np.array(BF, dtype=np.int32), T=R.pose(K.training(R, k1))); bpy.data.objects.remove(co); bpy.data.objects.remove(bo)
def mix(A, B, t):
    q = K._quat(np.stack([A, B])); 
    if q[0] @ q[1] < 0: q[1] *= -1
    th = np.arccos(np.clip(q[0] @ q[1], -1, 1)); r = q[0] * (1 - t) + q[1] * t if th < 1e-4 else (np.sin((1 - t) * th) * q[0] + np.sin(t * th) * q[1]) / np.sin(th); w, x, y, z = r / np.linalg.norm(r)
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)], [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]])
def curves(sk):
    a = sk.animation_data.action
    try: return list(a.fcurves)
    except AttributeError: return [fc for l in a.layers for st in l.strips for cb in st.channelbags for fc in cb.fcurves]
for name, k, mv, st in (("stand", 0, 30, 50), ("crouch", 1, 110, 50)):
    if "only" not in sys.argv or name in sys.argv: drape(name, k, mv, st)
