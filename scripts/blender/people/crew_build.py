# From draped cloth to the figure the site ships: low mesh, skin weights, corrective shape, texture sheets.
#   MH_DATA=... blender -b -t 4 --factory-startup --python crew_build.py -- work_dir out_dir
import bpy, bmesh, sys, os, json, struct, gzip, subprocess
import numpy as np
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import human as H, rig as K, uvs, bake as B
A = sys.argv[sys.argv.index("--") + 1:]; WORK, OUT = A[0], A[1]; N = 1024; PK = H.ROOT + "/packs"
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
Z = np.load(WORK + "/cage.npz"); names = list(Z["names"]); ix = {b: i for i, b in enumerate(names)}; P, W0 = Z["P"], Z["W"]
rg = K.Rig({n: (names[p] if p >= 0 else "", h, t) for n, p, h, t in zip(names, Z["parent"], Z["head"], Z["tail"])})
D0, D1 = np.load(WORK + "/drape_stand.npz"), np.load(WORK + "/drape_crouch.npz"); T0, T1 = D0["T"], D1["T"]; HF = Z["HF"]
_, _, F, FT, G = H.base()
unit = B.unit
def top4(W, k=4):
    W = W.copy(); o = np.argsort(-W, 1)[:, k:]; np.put_along_axis(W, o, 0, 1); return W / W.sum(1, keepdims=True)
def tri(F): return np.array([(f[0], f[k], f[k + 1]) for f in F for k in range(1, len(f) - 1)])
def vnormals(V, T):
    c = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); n = np.zeros_like(V)
    for k in range(3): np.add.at(n, T[:, k], c)
    return unit(n)
def nbrs(n, F):
    s = [set() for _ in range(n)]
    for f in F:
        for a, b in zip(f, list(f[1:]) + [f[0]]): s[a].add(b); s[b].add(a)
    return [np.array(sorted(q)) for q in s]
def relax(X, nb, it, k=.5):
    m = max(len(q) for q in nb); I = np.array([list(q) + [q[0]] * (m - len(q)) for q in nb]); w = np.array([[1.] * len(q) + [0.] * (m - len(q)) for q in nb]); w /= w.sum(1, keepdims=True)
    for _ in range(it): X = X + k * ((X[I] * w[..., None]).sum(1) - X)
    return X
def unskin(X, W, T):
    A = K.blend(W, T); return np.linalg.solve(A[:, :, :3], (X - A[:, :, 3])[..., None])[..., 0]
def skin_n(n, W, T): return unit(np.einsum("vij,vj->vi", K.blend(W, T)[:, :, :3], n))

# ================================================================ the overalls
S = Z["S"]; CF = [list(map(int, f)) for f in Z["CF"]]; CW = top4(relax(Z["CW"], nbrs(len(S), CF), 2)); nS = len(S)
hn = nbrs(len(Z["SX"]), HF.tolist())
def low(X): return relax(X, hn, 5)[:nS]
L0, L1 = low(D0["X"]), low(D1["X"]); rest = unskin(L0, CW, T0); d1 = unskin(L1, CW, T1) - rest
cn = nbrs(nS, CF); far = np.linalg.norm(d1, axis=1); print("[crew] corrective, mean and max cm", (far.mean() * 100).round(2), (far.max() * 100).round(2)); d1 *= np.minimum(1, .14 / np.maximum(far, 1e-9))[:, None]; d1 = relax(d1, cn, 1)
# pattern pieces
FA = np.array(CF); cen = np.concatenate([Z["C"][FA].mean(1)[:, :1], S[FA].mean(1)[:, 1:]], 1); armw = CW[:, [ix[q + s] for q in ("upperarm", "lowerarm", "hand") for s in ("_l", "_r")]].sum(1); fa = armw[FA].mean(1); fn = np.cross(S[FA[:, 2]] - S[FA[:, 0]], S[FA[:, 3]] - S[FA[:, 1]]); E = uvs.edges(CF)
def label(t):
    l = np.where(fa > .5, np.where(cen[:, 0] > 0, 1, 2), np.where(cen[:, 2] < t, np.where(cen[:, 0] > 0, 3, 4), 0)); l[(l == 0) & (fn[:, 1] > 0)] = 5; return l
def cutlen(t): l = label(t); return sum(1 for f in E.values() if len(f) == 2 and (l[f[0]] in (3, 4)) != (l[f[1]] in (3, 4)))
lab = label(min(np.arange(.99, 1.09, .005), key=lambda t: (cutlen(t), abs(t - 1.045)))); seams = {e for e, f in E.items() if len(f) == 2 and lab[f[0]] != lab[f[1]]}; rim = {}
for e, f in E.items():
    if len(f) == 1: rim.setdefault(lab[f[0]], set()).update(e)
def seg(a, c):
    p, q = rg.head[ix[a]], rg.head[ix[c]]; return lambda m: (p + (q - p) * np.clip((m - p) @ (q - p) / ((q - p) @ (q - p)), 0, 1), unit(q - p))
def tube(k, start, ax, want):
    sub = {e: f for e, f in E.items() if any(lab[j] == k for j in f)}
    def cost(i, j):
        c, a = ax((S[i] + S[j]) / 2); r = (S[i] + S[j]) / 2 - c; r = unit(r - a * (r @ a)); return np.linalg.norm(S[i] - S[j]) * (1 + 6 * np.arccos(np.clip(r @ want, -1, 1)))
    p = uvs.path(S, sub, start, rim[k], cost); return {(min(a, b), max(a, b)) for a, b in zip(p, p[1:])}
base = set(seams)
for k, s, g in ((1, "l", 1), (2, "r", -1)): st = min({i for e in base for i in e if any(lab[j] == k for j in E[e])}, key=lambda i: S[i, 2]); seams |= tube(k, st, seg("upperarm_" + s, "hand_" + s), unit(np.array([-g * .55, .25, -.8])))
crotch = [i for e, f in E.items() if len(f) == 2 and {lab[f[0]], lab[f[1]]} == {3, 4} for i in e]
for k, s, g in ((3, "l", 1), (4, "r", -1)): seams |= tube(k, min(crotch, key=lambda i: S[i, 2]), seg("thigh_" + s, "foot_" + s), unit(np.array([-g, .15, 0.])))
while True:  # scraps left at the crotch go back to the piece they came from
    isl, n = uvs.islands(CF, seams); size = np.bincount(isl); small = [i for i in range(n) if size[i] < 60]
    if not small: break
    print("[crew] scraps", [(int(size[i]), int(lab[np.where(isl == i)[0][0]]), cen[isl == i].mean(0).round(3).tolist(), {(int(lab[b]), int(isl[b])) for e in seams if len(E[e]) == 2 for a, b in (E[e], E[e][::-1]) if isl[a] == i}) for i in small])
    fix = {e for e in seams if len(E[e]) == 2 and lab[E[e][0]] == lab[E[e][1]] and isl[E[e][0]] != isl[E[e][1]] and (isl[E[e][0]] in small or isl[E[e][1]] in small)}
    if not fix: break
    seams -= {sorted(fix)[0]} if len(fix) > 6 else fix
uvc = uvs.unwrap(S, CF, seams); loops = FA.reshape(-1)

def metric(U, X, Fidx):
    """scale uvs so that one unit is one metre; Fidx: corner indices per face"""
    a = np.linalg.norm(X[Fidx[:, 0]] - X[Fidx[:, 1]], axis=1).sum() + np.linalg.norm(X[Fidx[:, 1]] - X[Fidx[:, 2]], axis=1).sum(); b = np.linalg.norm(U[Fidx[:, 0]] - U[Fidx[:, 1]], axis=1).sum() + np.linalg.norm(U[Fidx[:, 1]] - U[Fidx[:, 2]], axis=1).sum(); return U * (a / b)

parts = []   # every part: V rest, tris, corner uv in metres (one island each), W, delta, material id
def part(name, V, F, U, W, mat, hi, delta=None, island=0, mirror=None): parts.append(dict(name=name, V=V, F=[list(map(int, f)) for f in F], U=U, W=top4(W), mat=mat, hi=hi, d=np.zeros_like(V) if delta is None else delta, isl=island if np.ndim(island) else np.full(len(F), island)))
U = np.zeros_like(uvc); piece = {}
for i in range(n):
    fi = np.where(isl == i)[0]; k = lab[fi[0]]; c = (fi[:, None] * 4 + np.arange(4)).reshape(-1); X = S[loops[c]]
    up = (0, 0, 1) if k in (0, 3, 4, 5) else X @ (rg.head[ix["upperarm_" + "lr"[k - 1]]] - rg.head[ix["hand_" + "lr"[k - 1]]])
    q = uvs.upright(uvc[c], X, up); q = metric(q, X, np.arange(len(c)).reshape(-1, 4)); U[c] = q - q.min(0); piece[i] = ("front", "armL", "armR", "legL", "legR", "back")[k]
print("[crew] pieces", {piece[i] + str(i): (int(np.sum(isl == i)), U[(np.where(isl == i)[0][:, None] * 4 + np.arange(4)).reshape(-1)].max(0).round(3).tolist()) for i in range(n)})
part("suit", rest, CF, U, CW, "suit", "suit", d1, isl)

# ================================================================ helper for the hard parts
def mk(V, F):
    me = bpy.data.meshes.new("m"); me.from_pydata([tuple(map(float, p)) for p in V], [], [tuple(map(int, f)) for f in F]); me.update(); o = bpy.data.objects.new("m", me); sc.collection.objects.link(o); return o
def read(o):
    me = o.data; V = np.zeros(len(me.vertices) * 3); me.vertices.foreach_get("co", V); F = [list(p.vertices) for p in me.polygons]; bpy.data.objects.remove(o); return V.reshape(-1, 3), F
def apply(o):
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); o.modifiers.clear(); o.data = me; return o
def decimate(V, F, tris):
    o = mk(V, F); m = o.modifiers.new("d", "DECIMATE"); m.ratio = min(1, tris / len(tri(F))); m.use_collapse_triangulate = True; return read(apply(o))
def compact(V, F, *extra):
    ids = sorted({i for f in F for i in f}); m = {i: k for k, i in enumerate(ids)}; return (V[ids], [[m[i] for i in f] for f in F]) + tuple(e[ids] for e in extra)
def near(V, Q, X):
    t = KDTree(len(V)); [t.insert(p, i) for i, p in enumerate(V)]; t.balance(); return np.stack([sum(X[i] / (d + 1e-5) for _, i, d in t.find_n(q, 3)) / sum(1 / (d + 1e-5) for _, i, d in t.find_n(q, 3)) for q in Q])
def halves(V, F, side, axis_up, method="ANGLE_BASED"):
    """Unwrap a closed shape as two shells split by a sign per face."""
    E = uvs.edges(F); cut = {e for e, f in E.items() if len(f) == 2 and side[f[0]] != side[f[1]]}
    return shells(V, F, cut, axis_up, method)
def shells(V, F, cut, axis_up, method="ANGLE_BASED"):
    isl, n = uvs.islands(F, cut); u = uvs.unwrap(V, F, cut, method); st = np.cumsum([0] + [len(f) for f in F]); out = np.zeros_like(u); lp = np.array([i for f in F for i in f])
    for i in range(n):
        fi = np.where(isl == i)[0]; c = np.concatenate([np.arange(st[f], st[f + 1]) for f in fi]); X = V[lp[c]]; q = uvs.upright(u[c], X, axis_up if np.ndim(axis_up) == 1 and len(axis_up) == 3 else np.asarray(axis_up)[c])
        a3 = a2 = 0; p = 0
        for f in fi:
            l = len(F[f]); a3 += np.linalg.norm(np.cross(X[p + 1] - X[p], X[p + 2] - X[p])); a2 += abs(np.cross(np.append(q[p + 1] - q[p], 0), np.append(q[p + 2] - q[p], 0))[2]); p += l
        q *= np.sqrt(a3 / max(a2, 1e-12)); out[c] = q - q.min(0)
    return out, isl
HI = {"suit": None}
def hires(key, V, F):
    T = tri(F); HI[key] = (V, T, vnormals(V, T), BVHTree.FromPolygons([tuple(p) for p in V], [tuple(map(int, t)) for t in T]))
def mirror(name, src, sx=-1):
    """the right-hand twin: same texture, mirrored shape, weights swapped"""
    p = next(q for q in parts if q["name"] == src); sw = [ix[b[:-2] + ("_r" if b.endswith("_l") else "_l")] if b[-2:] in ("_l", "_r") else ix[b] for b in names]; st = np.cumsum([0] + [len(f) for f in p["F"]])
    parts.append(dict(p, name=name, twin=src, V=p["V"] * [-1, 1, 1], F=[f[::-1] for f in p["F"]], U=np.concatenate([p["U"][st[i]:st[i + 1]][::-1] for i in range(len(p["F"]))]), W=p["W"][:, sw], d=p["d"] * [-1, 1, 1]))
one = lambda V, b: np.tile(np.eye(len(names))[ix[b]], (len(V), 1))

# ================================================================ helmet (helmet.py), cut down the middle so both sides read
import helmet
hc = helmet.C; hv, hf, vis = helmet.helmet(); print("[crew] helmet", len(hf), "faces", (hv - hc).min(0).round(3), (hv - hc).max(0).round(3))
def half(Fs):
    V, F_ = compact(hv, Fs); o = mk(V, F_); bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, 0), plane_no=(1, 0, 0), clear_inner=True, dist=1e-5); bm.to_mesh(o.data); bm.free(); return read(o)
for name, sel, tris, mat in (("shell", ~vis, 560, "helmet"), ("visor", vis, 110, "visor")):
    V, F_ = half([f for f in hf if sel[f[0]]]); hires(name, V, F_)
    v, f = decimate(V, F_, tris); v[np.abs(v[:, 0]) < .0012, 0] = 0; u, il = shells(v, f, set(), (0, 0, 1)); part(name + "L", v, f, u, one(v, "head"), mat, name, island=0)
    # the other side gets its own piece of the sheet, or its lettering would be mirrored
    p = parts[-1]; st = np.cumsum([0] + [len(q) for q in f]); parts.append(dict(p, name=name + "R", V=v * [-1, 1, 1], F=[q[::-1] for q in p["F"]], U=np.concatenate([(p["U"][st[i]:st[i + 1]] * [-1, 1] + [p["U"][:, 0].max(), 0])[::-1] for i in range(len(f))]), flip=True))

# a dark padded lining closes the shell from below, so nobody can look into an empty helmet
p = next(q for q in parts if q["name"] == "shellL"); E3 = uvs.edges(p["F"]); nx = {}
for f in p["F"]:
    for a, b in zip(f, f[1:] + f[:1]):
        if len(E3[(min(a, b), max(a, b))]) == 1 and p["V"][[a, b], 2].max() < 1.606 and max(p["V"][a, 0], p["V"][b, 0]) > 1e-3: nx[a] = b
loop = [next(a for a in nx if a not in nx.values())]
while loop[-1] in nx: loop.append(nx[loop[-1]])
L_ = p["V"][loop]; top = L_ * [.72, .74, 1] + [0, hc[1] * .26, .030]; lv = np.concatenate([L_, top, [[0, hc[1] + .005, L_[:, 2].mean() + .055]]]); k = len(L_); lf = [[i + 1, i, k + i, k + i + 1] for i in range(k - 1)] + [[k + i + 1, k + i, 2 * k] for i in range(k - 1)]
hires("liner", lv, lf); u, il = shells(lv, lf, set(), (0, 1, 0)); part("linerL", lv, lf, u, one(lv, "head"), "sock", "liner"); mirror("linerR", "linerL")

# ================================================================ gloves, from the real hand
hand = [f for f, q in zip(F, G) if q == "body" and W0[f][:, [i for i, b in enumerate(names) if b.endswith("_l") and any(k in b for k in ("hand", "index", "middle", "ring", "pinky", "thumb"))]].sum(1).mean() > .35 or q == "body" and W0[f, ix["lowerarm_l"]].mean() > .5 and ((P[f].mean(0) - rg.head[ix["hand_l"]]) @ unit(rg.head[ix["hand_l"]] - rg.head[ix["lowerarm_l"]])) > -.075]
gv, gf, gw = compact(P, hand, W0); gn = vnormals(gv, tri(gf)); fing = gw[:, [i for i, b in enumerate(names) if any(k in b for k in ("index", "middle", "ring", "pinky", "thumb"))]].sum(1); gv = relax(gv, nbrs(len(gv), gf), 2, .4); tw = (gv - rg.head[ix['hand_l']]) @ unit(rg.head[ix['hand_l']] - rg.head[ix['lowerarm_l']]); gv = gv + gn * (.0034 - .0010 * fing - .0030 * np.clip((-.028 - tw) / .02, 0, 1))[:, None]
wr, el = rg.head[ix["hand_l"]], rg.head[ix["lowerarm_l"]]; ax = unit(wr - el); t = (gv - wr) @ ax
E2 = uvs.edges(gf); rimv = sorted({i for e, q in E2.items() if len(q) == 1 for i in e}); mid = rg.head[ix["middle_01_l"]]; pn = unit(np.cross(rg.head[ix["index_01_l"]] - wr, rg.head[ix["pinky_01_l"]] - wr))
if pn @ np.array([1, 0, 1]) < 0: pn = -pn   # the back of the hand looks out and up in the rest pose
hires("glove", gv, gf); v, f = decimate(gv, gf, 640); w = near(gv, v, gw); fnn = np.array([np.cross(v[q[1]] - v[q[0]], v[q[2]] - v[q[0]]) for q in f]); 
u, il = halves(v, f, (fnn @ pn > 0).astype(int), v[[i for q in f for i in q]] @ -ax); part("gloveL", v, f, u, w, "glove", "glove", island=il); mirror("gloveR", "gloveL")
# ================================================================ boots (CC0 MakeHuman shoe with a high ankle)
c = H.clothes(f"{PK}/makehuman_system_assets/clothes/shoes02", P); bw = (W0[c["I"]] * c["w"][..., None]).sum(1); bw = np.maximum(bw, 0); bw /= bw.sum(1, keepdims=True)
sel = [f for f in c["F"] if c["V"][f, 0].mean() > 0 and c["V"][f, 2].max() < .165]; bv, bf, bw = compact(c["V"], sel, bw); GROUND = bv[:, 2].min(); print("[crew] sole at", GROUND.round(4))
zz = bv[:, 2] - GROUND; fc = np.array([bv[:, 0].mean(), bv[:, 1].mean()]); k = 1 - .16 * np.clip((zz - .085) / .04, 0, 1); an = rg.head[ix["foot_l"]]; bv[:, 0] = an[0] + (bv[:, 0] - an[0]) * np.where(zz > .085, k, 1.04); bv[:, 1] = np.where(zz > .09, an[1] + (bv[:, 1] - an[1]) * k, bv[:, 1])
hires("boot", bv, bf); v, f = decimate(bv, bf, 520); w = near(bv, v, bw); toe = rg.head[ix["ball_l"]] - an; toe[2] = 0; toe = unit(toe); sd = np.cross([0, 0, 1], toe); fm = np.array([v[q].mean(0) for q in f]); fnn = np.array([np.cross(v[q[1]] - v[q[0]], v[q[2]] - v[q[0]]) for q in f])
u, il = halves(v, f, ((fm - an) @ sd > 0).astype(int), (0, 0, 1)); part("bootL", v, f, u, w, "boot", "boot", island=il); mirror("bootR", "bootL")

# ================================================================ knee pads: a rounded pad laid on the trouser leg, moving with the cloth under it
rn = vnormals(rest, tri(CF)); rT = tri(CF); rB = BVHTree.FromPolygons([tuple(q) for q in rest], [tuple(map(int, t)) for t in rT]); kn, th, ft = rg.head[ix["calf_l"]], rg.head[ix["thigh_l"]], rg.head[ix["foot_l"]]; nu, nv_ = 6, 9
def axis_at(z): a, b = (th, kn) if z > kn[2] else (kn, ft); return a + (b - a) * np.clip((z - a[2]) / (b[2] - a[2]), 0, 1)
def lay(a, b, lift):
    x, y = a * np.sqrt(1 - .42 * b * b), b * np.sqrt(1 - .36 * a * a); o_ = axis_at(kn[2] + .004 + y * .098); d = np.array([np.sin(.10 + x * .86), -np.cos(.10 + x * .86), 0]); hit, _, t_, _ = rB.ray_cast(tuple(o_ + d * .3), tuple(-d)); hit = np.array(hit); T3 = rT[t_]; A_ = np.stack([rest[T3[1]] - rest[T3[0]], rest[T3[2]] - rest[T3[0]]], 1); uv, *_r = np.linalg.lstsq(A_, hit - rest[T3[0]], rcond=None); w3 = np.array([1 - uv.sum(), *uv])
    return hit + unit(w3 @ rn[T3] + d) * lift, w3 @ CW[T3], w3 @ d1[T3]
gu, gv2 = np.linspace(-1, 1, nu), np.linspace(-1, 1, nv_); pts = [lay(a, b, .009 + .007 * (1 - a ** 4) * (1 - b ** 6)) for b in gv2 for a in gu]; kf2 = [[r * nu + c_, r * nu + c_ + 1, r * nu + nu + c_ + 1, r * nu + nu + c_] for r in range(nv_ - 1) for c_ in range(nu - 1)]
ring = [c_ for c_ in range(nu)] + [r * nu + nu - 1 for r in range(1, nv_)] + [(nv_ - 1) * nu + c_ for c_ in range(nu - 2, -1, -1)] + [r * nu for r in range(nv_ - 2, 0, -1)]; n0 = len(pts); pts += [lay(gu[q % nu] * 1.05, gv2[q // nu] * 1.04, -.004) for q in ring]; m = len(ring); kf2 += [[ring[(k + 1) % m], ring[k], n0 + k, n0 + (k + 1) % m] for k in range(m)]
kv2 = np.array([q[0] for q in pts]); n_ = np.cross(kv2[kf2[0][1]] - kv2[kf2[0][0]], kv2[kf2[0][2]] - kv2[kf2[0][0]])
if n_[1] > 0: kf2 = [f[::-1] for f in kf2]
hires("pad", kv2, kf2); u, il = shells(kv2, kf2, set(), (0, 0, 1)); part("padL", kv2, kf2, u, np.array([q[1] for q in pts]), "pad", "pad", np.array([q[2] for q in pts])); mirror("padR", "padL")

# ================================================================ balaclava, radio, lead
neck = [f for f, q in zip(F, G) if q == "body" and W0[f][:, [ix["neck_01"], ix["head"], ix["spine_03"]]].sum(1).mean() > .8 and 1.455 < P[f, 2].mean() < 1.625]
nv, nf, nw = compact(P, neck, W0); nn = vnormals(nv, tri(nf)); nv = relax(nv, nbrs(len(nv), nf), 3) + nn * .006; hires("neck", nv, nf); v, f = decimate(nv, nf, 150); fm = np.array([v[q].mean(0) for q in f]); u, il = halves(v, f, (fm[:, 1] > np.median(nv[:, 1])).astype(int), (0, 0, 1)); part("neck", v, f, u, near(nv, v, nw), "sock", "neck", island=il)
o = mk(*read(mk(np.array([[x, y, z] for x in (-.034, .034) for y in (0, .030) for z in (-.055, .055)]), [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]))); bv_ = o.modifiers.new("b", "BEVEL"); bv_.width = .006; bv_.segments = 1; v, f = read(apply(o)); j = np.argmin(np.linalg.norm(S - np.array([-.10, .11, 1.075]), axis=1)); v = v + rest[j] + [0, -.004, 0]
u, il = shells(v, f, set(e for e in uvs.edges(f)), (0, 0, 1)); part("radio", v, f, u, np.tile(CW[j], (len(v), 1)), "plastic", "radio", np.tile(d1[j], (len(v), 1)), island=0); hires("radio", v, f)
a = hv[np.argmin(np.linalg.norm(hv - np.array([.098, -.105, 1.60]), axis=1))]; j1 = np.argmin(np.linalg.norm(S - np.array([.088, -.075, 1.425]), axis=1)); q1 = rest[j1] + rn[j1] * .006; ct = [a, a + [.012, .004, -.028], (a + q1) / 2 + [.018, -.004, -.012], q1 + [.004, -.006, .02], q1, rest[j1] + [0, .012, -.012]]
def cr(p, t):
    n = len(p) - 1; i = min(int(t * n), n - 1); u_ = t * n - i; p0, p1, p2, p3 = p[max(i - 1, 0)], p[i], p[i + 1], p[min(i + 2, n)]; return .5 * (2 * p1 + (p2 - p0) * u_ + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u_ ** 2 + (3 * p1 - p0 - 3 * p2 + p3) * u_ ** 3)
nl = 13; ln = np.array([cr(ct, t) for t in np.linspace(0, 1, nl)]); v = []
for i, p in enumerate(ln):
    d = unit(ln[min(i + 1, nl - 1)] - ln[max(i - 1, 0)]); e1 = unit(np.cross(d, [0, 1, .2])); e2 = np.cross(d, e1); v += [p + (e1 * np.cos(q) + e2 * np.sin(q)) * .0042 for q in np.linspace(0, 2 * np.pi, 4, endpoint=False)]
v = np.array(v); f = [[i * 4 + j, i * 4 + (j + 1) % 4, i * 4 + 4 + (j + 1) % 4, i * 4 + 4 + j] for i in range(nl - 1) for j in range(4)]; k = np.clip(np.repeat(np.linspace(1.15, -.1, nl), 4), 0, 1)[:, None]; w = one(v, "head") * k + CW[j1] * (1 - k)
u, il = shells(v, f, {tuple(sorted((i * 4, i * 4 + 4))) for i in range(nl - 1)}, (0, 0, 1)); hires("lead", v, f); part("lead", v, f, u * .35, w, "plastic", "lead", island=0)

np.save(WORK + "/parts.npy", np.array([parts, lab, isl, HI["suit"]], dtype=object), allow_pickle=True)
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "crew_sheet.py")).read())
