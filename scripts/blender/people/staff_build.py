# People without helmets: engineers at the pit wall, mechanics off duty, flag marshals. One mesh on the crew's skeleton.
#   MH_DATA=... blender -b -t 4 --factory-startup --python staff_build.py -- out_dir
import bpy, sys, os, json, struct, gzip, subprocess
import numpy as np
from mathutils.bvhtree import BVHTree
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import human as H, dress as D, bake as B
OUT = sys.argv[sys.argv.index("--") + 1]; N = 1024; S = "makehuman_system_assets/clothes/"; unit = B.unit
bpy.ops.wm.read_factory_settings(use_empty=True)
pr = D.Person("middleage_caucasian_male", [(S + "male_casualsuit01", "suit"), (S + "shoes02", "shoes"), ("hats01/clothes/toigo_maga_hat", "cap"), ("glasses01/clothes/spamrakuen_sagerfrogs_glasses_01", "glasses")], sex="male", age=.35, muscle=.55, weight=.52, height=.1)
ix = pr.rig.ix; names = pr.names; head = pr.rig.head; P = pr.P; GROUND = min(p["V"][:, 2].min() for p in pr.parts if p["region"] == "shoes")

# ---------------------------------------------------------------- what is kept, and where it goes on the sheet (pixels of 1024)
skin, suit, shoes, cap, gl = pr.parts
wz = lambda p, bs: p["W"][:, [ix[b] for b in bs]].sum(1)[p["T"]].mean(1)
hands = {s: wz(skin, [b for b in names if b.endswith(s) and any(k in b for k in ("hand", "index", "middle", "ring", "pinky", "thumb"))]) > .35 for s in ("_l", "_r")}; fore = {s: (wz(skin, ["lowerarm" + s]) > .55) for s in ("_l", "_r")}
hd = (skin["V"][skin["T"]][..., 2].mean(1) > head[ix["neck_01"]][2] - .035) & (np.abs(skin["V"][skin["T"]][..., 0]).mean(1) < .16)
parts = []
def tile(name, p, sel, dst, mat, tris, own=True):
    T, uv = p["T"][sel], p["UV"][sel]; lo, hi = uv.reshape(-1, 2).min(0), uv.reshape(-1, 2).max(0); x0, y0, x1, y1 = dst; k = (np.array([x1 - x0, y1 - y0]) - 8) / (hi - lo); q = (uv - lo) * k; U = np.stack([x0 + 4 + q[..., 0], y1 - 4 - q[..., 1]], -1) / N
    u, inv = np.unique(T.reshape(-1), return_inverse=True); parts.append(dict(name=name, V=p["V"][u], W=p["W"][u], T=inv.reshape(-1, 3), U=U, src=uv, tex=p["tex"] if own else None, mat=mat, tris=tris, dst=dst))
tile("suit", suit, np.ones(len(suit["T"]), bool), (0, 0, 704, 704), "shirt", 2300)
tile("head", skin, hd, (704, 0, 1024, 320), "skin", 1100); tile("handL", skin, hands["_l"], (704, 320, 864, 512), "skin", 420); tile("handR", skin, hands["_r"], (864, 320, 1024, 512), "skin", 420)
tile("shoes", shoes, np.ones(len(shoes["T"]), bool), (704, 512, 1024, 704), "boot", 620); tile("cap", cap, np.ones(len(cap["T"]), bool), (0, 704, 320, 1024), "cap", 420, False)
# headset: cups on the ears, a band over the cap, a microphone at the corner of the mouth
ear = np.array([.079, head[ix["head"]][1] + .012, head[ix["head"]][2] + .062]); mouth = np.array([.028, skin["V"][skin["T"][hd]][..., 1].min() - .004, head[ix["head"]][2] + .012])
def tube(pts, r, n=7, flat=1.):
    pts = np.array(pts, float); V, T = [], []
    for i, p in enumerate(pts):
        d = unit(pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]); a = unit(np.cross(d, [0, 1, 0.02])); b = np.cross(d, a); V += [p + (a * np.cos(t) + b * np.sin(t) * flat) * r for t in np.linspace(0, 2 * np.pi, n, endpoint=False)]
    for i in range(len(pts) - 1):
        for j in range(n): q = [i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j]; T += [(q[0], q[2], q[1]), (q[0], q[3], q[2])]
    return np.array(V), np.array(T)
def cup(s):
    V, T = [], []; prof = [(0, .034), (.024, .033), (.036, .026), (.040, .014), (.040, .002), (.032, -.008)]; n = 14
    for r, x in prof: V += [ear * [s, 1, 1] + np.array([s * x, np.cos(t) * r * .92, np.sin(t) * r * 1.12]) for t in np.linspace(0, 2 * np.pi, n, endpoint=False)]
    for i in range(len(prof) - 1):
        for j in range(n): q = [i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j]; t = [(q[0], q[1], q[2]), (q[0], q[2], q[3])]; T += [x[::-1] for x in t] if s < 0 else t
    return np.array(V), np.array(T)
top = cap["V"][:, 2].max(); arc = [(np.sin(a) * (ear[0] + .012), ear[1] + .004, ear[2] + .02 + np.cos(a) * (top + .010 - ear[2] - .02)) for a in np.linspace(-1.55, 1.55, 15)]
gv, gt, o = [], [], 0
for V, T in (cup(1), cup(-1), tube(arc, .0085, 6, 1.6), tube([ear + [.026, -.022, -.014], ear + [.016, -.050, -.040], mouth + [.046, .004, -.006], mouth + [.012, -.010, -.002]], .0026, 5), tube([mouth + [.014, -.010, -.002], mouth + [-.002, -.012, 0]], .0062, 7)): gv.append(V); gt.append(T + o); o += len(V)
gv, gt = np.concatenate(gv), np.concatenate(gt); w = np.zeros((len(gv), len(names))); w[:, ix["head"]] = 1; c = np.array([360, 740]) / N; parts.append(dict(name="headset", V=gv, W=w, T=gt, U=np.tile(c, (len(gt), 3, 1)), src=None, tex=None, mat="plastic", tris=None, dst=(330, 710, 390, 770)))
parts.append(dict(name="glasses", V=gl["V"], W=gl["W"], T=gl["T"], U=np.tile(np.array([430, 740]) / N, (len(gl["T"]), 3, 1)), src=None, tex=None, mat="visor", tris=360, dst=(400, 710, 460, 770)))
T_ = skin["T"]; m3 = skin["V"][T_].mean(1); bib = ~hd & (np.abs(m3[:, 0]) < .085) & (m3[:, 1] < .02) & (m3[:, 2] > head[ix["neck_01"]][2] - .150) & (m3[:, 2] < head[ix["neck_01"]][2] + .02); u_, inv = np.unique(T_[bib].reshape(-1), return_inverse=True); neckuv = parts[1]["U"][np.argmin(np.linalg.norm(skin["V"][T_[hd]].mean(1) - [0, -.03, head[ix["neck_01"]][2] + .02], axis=1))].mean(0)
bn = np.zeros_like(skin["V"]); c_ = np.cross(skin["V"][T_[:, 1]] - skin["V"][T_[:, 0]], skin["V"][T_[:, 2]] - skin["V"][T_[:, 0]]); [np.add.at(bn, T_[:, k], c_) for k in range(3)]; low_ = np.clip((head[ix["neck_01"]][2] - .03 - skin["V"][:, 2]) / .05, 0, 1)[:, None]
parts.append(dict(name="bib", V=(skin["V"] - unit(bn) * .010 * low_)[u_], W=skin["W"][u_], T=inv.reshape(-1, 3), U=np.tile(neckuv, (bib.sum(), 3, 1)), src=None, tex=None, mat="skin", tris=160, dst=None))
sb = BVHTree.FromPolygons([tuple(v) for v in suit["V"]], [tuple(map(int, t)) for t in suit["T"]]); PW, PH, pc = .30, .19, 1.335; gx, gz = 12, 7; bv, bw = [], []
for r in range(gz):
    for c in range(gx):
        x, zz = (.5 - c / (gx - 1)) * PW, pc + (.5 - r / (gz - 1)) * PH; h = sb.ray_cast((x, .6, zz), (0, -1, 0)); v = np.array(h[0]) + [0, .0075, 0]; t = suit["T"][h[2]]; d = 1 / (np.linalg.norm(suit["V"][t] - v, axis=1) + 1e-5); bv.append(v); bw.append((suit["W"][t] * d[:, None]).sum(0) / d.sum())
bt = [t for r in range(gz - 1) for c in range(gx - 1) for a in [r * gx + c] for t in ((a, a + gx, a + 1), (a + 1, a + gx, a + gx + 1))]; bt = np.array(bt); bu = np.array([[(484 + 200 * c / (gx - 1)) / N, (716 + 126 * r / (gz - 1)) / N] for r in range(gz) for c in range(gx)]); parts.append(dict(name="patch", V=np.array(bv), W=np.array(bw), T=bt, U=bu[bt], src=None, tex=None, mat="shirt", tris=None, dst=None))
w = np.zeros((len(cap["V"]), len(names))); w[:, ix["head"]] = 1; next(p for p in parts if p["name"] == "cap")["W"] = w; next(p for p in parts if p["name"] == "glasses")["W"] = np.tile(w[:1], (len(gl["V"]), 1))

# ---------------------------------------------------------------- sheets
def normals(V, T): n = np.zeros_like(V); c = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); [np.add.at(n, T[:, k], c) for k in range(3)]; return unit(n)
up = lambda u: np.stack([u[..., 0], 1 - u[..., 1]], -1)   # the baker counts v from the bottom
def full(path, n=2048): return D.image(path, n)
allV = np.concatenate([p["V"] for p in parts]); off = np.cumsum([0] + [len(p["V"]) for p in parts]); allT = np.concatenate([p["T"] + o for p, o in zip(parts, off)]); bvh = BVHTree.FromPolygons([tuple(v) for v in allV], [tuple(map(int, t)) for t in allT])
rays = np.array([(np.cos(i * 2.39996) * np.sqrt(1 - z * z), np.sin(i * 2.39996) * np.sqrt(1 - z * z), z) for i in range(40) for z in [1 - (i + .5) / 40]])
def ao(V, n, reach=.16):
    out = np.zeros(len(V))
    for i in range(len(V)):
        q = Vector(n[i]); a = q.orthogonal().normalized(); b = q.cross(a); o = Vector(V[i]) + q * .003; h = w = 0
        for d in rays: r = bvh.ray_cast(o, a * d[0] + b * d[1] + q * d[2], reach); w += d[2]; h += d[2] * (1 if r[0] is None else (r[3] / reach) ** .7)
        out[i] = h / w
    return out
nx, ny, AO, SH, POS, COV = np.full((N, N), .5), np.full((N, N), .5), np.ones((N, N)), np.full((N, N), .5), np.zeros((N, N, 3)), np.zeros((N, N), bool); COL = np.full((N, N, 3), .5, np.float32); KIND = np.full((N, N), -1)
for k, p in enumerate(parts):
    n = normals(p["V"], p["T"]); a = ao(p["V"], n); val = np.concatenate([p["V"], a[:, None]], 1)[p["T"]]; I, M = B.values(up(p["U"]), val, N); POS[M] = I[M][:, :3]; AO[M] = I[M][:, 3]; KIND[M] = k; COV |= M; p["n"] = n
    if p["tex"]:
        x0, y0, x1, y1 = p["dst"]; Js, _ = B.values(up(p["U"]), p["src"], N); im = full(p["tex"]); t = D.texel(im, Js[M])[:, :3]; COL[M] = t; l = t @ np.array([.3, .59, .11]); p["lum"] = l; p["M"] = M
        if p["name"] == "suit": nm = full(p["tex"].replace("diffuse", "normal")); q = D.texel(nm, Js[M]); nx[M] = q[:, 0]; ny[M] = 1 - q[:, 1]
waist = head[ix["spine_01"]][2] - .055; Zt = POS[..., 2]; isuit = KIND == 0; belt = isuit & (np.abs(Zt - waist) < .021); shirt = isuit & (Zt >= waist + .021); trous = isuit & (Zt < waist - .021)
for m in (shirt, trous, belt):
    l = np.zeros((N, N)); l[parts[0]["M"]] = parts[0]["lum"]; md = np.median(l[m]); SH[m] = np.clip(.5 * (l[m] / max(md, .02)) ** (.55 if m is trous else .8), .22, .80)
m = KIND == 4; l = np.zeros((N, N)); l[parts[4]["M"]] = parts[4]["lum"]; SH[m] = np.clip(.5 * l[m] / np.median(l[m]), .25, .8)
isk = np.isin(KIND, [1, 2, 3]); ez = head[ix["head"]][2]; ey = ear[1]; hy = POS[..., 1]; hz = Zt - ez; hair = (KIND == 1) & (((hy > ey - .012) & (hz > .015 + .9 * np.clip(ey + .03 - hy, 0, 1))) | (hz > .125)); hair &= hz > -.01 - .0 * hy
tape = (trous & (np.abs(Zt - .30) < .026)) | (shirt & ((np.abs(Zt - 1.12) < .026) & (np.abs(POS[..., 0]) < .2)))
armt = np.zeros((N, N), bool)
for s in ("_l", "_r"): h, t = head[ix["upperarm" + s]], head[ix["lowerarm" + s]]; d = t - h; q = ((POS - h) @ d) / (d @ d); r = np.linalg.norm(POS - h - q[..., None] * d, axis=-1); armt |= shirt & (np.abs(q - .72) < .085) & (r < .11) & (np.abs(POS[..., 0]) > .18)
tape |= armt
zones = {"shirt": shirt, "trousers": trous, "belt": belt, "skin": isk & ~hair, "hair": hair, "cap": KIND == 5, "shoes": KIND == 4, "plastic": np.isin(KIND, [6, 7]), "tape": tape}
g = lambda I: B.grow(I[..., None].astype(np.float32), COV, 8)[..., 0]; COL = B.grow(COL.astype(np.float32), COV, 8)
def png(path, I): I = I if I.ndim == 3 else np.repeat(I[..., None], 3, 2); h, w, _ = I.shape; im = bpy.data.images.new("o", w, h, alpha=False); px = np.ones((h, w, 4), np.float32); px[..., :3] = I; im.colorspace_settings.name = "Non-Color"; im.pixels.foreach_set(px[::-1].ravel()); im.filepath_raw = path; im.file_format = "PNG"; im.save()
def webp(name, I, *a): png(OUT + "/_.png", np.clip(I, 0, 1)); subprocess.run(["cwebp", "-quiet", "-m", "6", *a, OUT + "/_.png", "-o", f"{OUT}/{name}.webp"], check=True); os.remove(OUT + "/_.png"); return os.path.getsize(f"{OUT}/{name}.webp")
nxg, nyg = g(nx), g(ny); half = lambda I: I.reshape(I.shape[0] // 2, 2, I.shape[1] // 2, 2, *I.shape[2:]).mean((1, 3)); sz = [webp("staff-n", np.block([[nxg, nyg], [nxg, nyg]]), "-q", "80")]; a_ = g(AO); sz.append(webp("staff-o", half(np.block([[a_, a_], [g(SH), np.ones((N, N))]])), "-q", "78"))
Z = B.grow(np.stack([zones[k] for k in zones], -1).astype(np.float32), COV, 8); Z = half(Z); sz.append(webp("staff-z", np.concatenate([Z[..., i:i + 3] for i in range(0, Z.shape[-1], 3)], 1), "-lossless", "-z", "9")); C2 = COL.copy(); C2[~B.grow(isk[..., None].astype(np.float32), COV, 8)[..., 0].astype(bool)] = .5; sz.append(webp("staff-c", C2[0:512, 704 - 192:1024], "-q", "82"))

# ---------------------------------------------------------------- mesh: fewer triangles, same sheet
def thin(p):
    me = bpy.data.meshes.new("t"); me.from_pydata([tuple(map(float, v)) for v in p["V"]], [], [tuple(map(int, t)) for t in p["T"]]); uv = me.uv_layers.new(name="u"); uv.data.foreach_set("uv", p["U"].reshape(-1).astype(np.float32)); o = bpy.data.objects.new("t", me); bpy.context.scene.collection.objects.link(o)
    if p["tris"] and p["tris"] < len(p["T"]): m = o.modifiers.new("d", "DECIMATE"); m.ratio = p["tris"] / len(p["T"]); m.use_collapse_triangulate = True
    e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); V = np.array([v.co for v in e.vertices]); T, L = [], []; u = np.array([q.uv for q in e.uv_layers[0].data]); e.calc_loop_triangles()
    for t in e.loop_triangles: T.append(tuple(t.vertices)); L.append(u[list(t.loops)])
    return V, np.array(T), np.array(L)
def nearest(V, Q, X):
    from mathutils.kdtree import KDTree
    t = KDTree(len(V)); [t.insert(tuple(v), i) for i, v in enumerate(V)]; t.balance(); out = np.zeros((len(Q), X.shape[1]))
    for i, q in enumerate(Q): h = t.find_n(tuple(q), 3); w = np.array([1 / (k[2] + 1e-6) for k in h]); out[i] = (X[[k[1] for k in h]] * w[:, None]).sum(0) / w.sum()
    return out
MATS = ["shirt", "trousers", "skin", "boot", "cap", "plastic", "visor"]; A = {k: [] for k in "pnujwm"}; I = []; o = 0
z = lambda q: np.stack([q[:, 0], q[:, 2], -q[:, 1]], 1)
for p in parts:
    V, T, U = thin(p); W = nearest(p["V"], V, p["W"]); n = unit(nearest(p["V"], V, p["n"])); key = {}; ids = []; tr = np.zeros((len(T), 3), int)
    for i, t in enumerate(T):
        for c in range(3):
            k = (t[c], round(U[i, c, 0], 4), round(U[i, c, 1], 4))
            if k not in key: key[k] = len(ids); ids.append((t[c], *U[i, c]))
            tr[i, c] = key[k]
    ids = np.array(ids); v = ids[:, 0].astype(int); j = np.argsort(-W[v], 1)[:, :4]; w = np.take_along_axis(W[v], j, 1); w /= w.sum(1, keepdims=True); mat = np.full(len(v), MATS.index(p["mat"]))
    if p["name"] == "suit": mat = np.where(V[v][:, 2] < waist, MATS.index("trousers"), mat)
    A["p"].append(z(V[v] - [0, 0, GROUND])); A["n"].append(z(n[v])); A["u"].append(ids[:, 1:]); A["j"].append(j); A["w"].append(w); A["m"].append(mat); I.append(tr + o); o += len(v); print("[staff]", p["name"], len(v), "verts", len(T), "tris")
A = {k: np.concatenate(v) for k, v in A.items()}; I = np.concatenate(I); lo, hi = A["p"].min(0), A["p"].max(0); nv = len(A["p"]); w8 = np.round(A["w"] * 255).astype(int); w8[:, 0] += 255 - w8.sum(1); zero = np.zeros((nv, 3), int)
cols = [("p", np.round((A["p"] - lo) / (hi - lo) * 16383), "u2"), ("n", np.round(A["n"] * 127), "i1"), ("u", np.round(A["u"] * 16383), "u2"), ("j", A["j"], "u1"), ("w", w8, "u1"), ("d", zero, "i2"), ("e", zero, "i1"), ("f", np.zeros((nv, 4), int), "u1"), ("g", np.zeros((nv, 4), int), "u1"), ("m", A["m"], "u1"), ("i", I.reshape(-1, 1), "u2")]; body = b""; lay = []
for k, a, ty in cols:
    a = np.asarray(a).reshape(len(a), -1).astype(np.int64); d_ = np.diff(a, axis=0, prepend=np.zeros((1, a.shape[1]), np.int64)); raw = d_.T.reshape(-1).astype(ty.replace("u", "i")).tobytes(); raw = raw[0::2] + raw[1::2] if ty[1] == "2" else raw; lay.append([k, ty, len(a), a.shape[1]]); body += raw
def at(m, q, axes=(0, 2), right=(1, 0, 0)):
    """where on the sheet, how far to turn a logo there so it stands upright, and whether it has to be mirrored"""
    ax_ = list(axes); rc = np.argwhere(m); r, c = rc[np.argmin(np.linalg.norm(POS[m][:, ax_] - np.array(q)[ax_], axis=1))]; k = 6; dc = POS[r, min(c + k, N - 1)] - POS[r, c - k]; dr = POS[min(r + k, N - 1), c] - POS[r - k, c]; ux, uy = dc[2], dr[2]; th = float(np.arctan2(ux, -uy)); R = np.array(right, float); f = np.sign((dc @ R) * np.cos(th) + (dr @ R) * np.sin(th)); return [round((c + .5) / N, 5), round((r + .5) / N, 5), round(th, 3), int(f or 1)]
sh = shirt; cp = KIND == 5; fr = lambda x, z_: at(sh & (POS[..., 1] < -.03), (x, 0, z_)); bk = lambda x, z_: at(sh & (POS[..., 1] > .04), (x, 0, z_), right=(-1, 0, 0)); cy = cap["V"][:, 1].min(); cz_ = cap["V"][:, 2].min()
places = dict(breastL=fr(.085, 1.36), breastR=fr(-.085, 1.36), pocketL=fr(.085, 1.29), pocketR=fr(-.085, 1.29), cap=at(cp & (POS[..., 1] < cap["V"][:, 1].mean() - .02) & (np.abs(POS[..., 0]) < .05), (0, 0, cap["V"][:, 2].max() - .055)))
for s, k in (("_l", "L"), ("_r", "R")): h, t = head[ix["upperarm" + s]], head[ix["lowerarm" + s]]; d = unit(t - h); e = np.array([1 if k == "L" else -1, 0, .3]); e = unit(e - d * (e @ d)); places["arm" + k] = at(sh, h + (t - h) * .42 + e * .06, (0, 1, 2), np.cross([0, 0, 1], e))
q = parts[0]; e3 = np.linalg.norm(np.cross(q["V"][q["T"][:, 1]] - q["V"][q["T"][:, 0]], q["V"][q["T"][:, 2]] - q["V"][q["T"][:, 0]]), axis=1).sum(); d1, d2 = q["U"][:, 1] - q["U"][:, 0], q["U"][:, 2] - q["U"][:, 0]; e2 = np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]).sum()
q = parts[5]; f3 = np.linalg.norm(np.cross(q["V"][q["T"][:, 1]] - q["V"][q["T"][:, 0]], q["V"][q["T"][:, 2]] - q["V"][q["T"][:, 0]]), axis=1).sum(); d1, d2 = q["U"][:, 1] - q["U"][:, 0], q["U"][:, 2] - q["U"][:, 0]; f2 = np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]).sum()
meta = dict(at=places, isl={}, zones=list(zones), ppm=float(np.sqrt(e2 / e3)), ppmCap=float(np.sqrt(f2 / f3)), patch=[484 / N, 716 / N, 684 / N, 842 / N], flex=[[0] * 8, [9] * 8], layout=lay, lo=lo.tolist(), hi=hi.tolist(), dm=1e-6, mats=MATS, bones=[[b, int(pa), *np.round([h[0], h[2] - GROUND, -h[1]], 5).tolist()] for b, pa, h in zip(names, pr.rig.parent, head)])
js = json.dumps(meta, separators=(",", ":")).encode(); js += b" " * (-len(js) % 4); data = gzip.compress(struct.pack("<I", len(js)) + js + body, 9, mtime=0); open(OUT + "/staff.bin", "wb").write(data); sz.append(len(data)); print("[staff] total", nv, "verts", len(I), "tris; files KB", [s // 1024 for s in sz], sum(sz) // 1024); [print(k, v) for k, v in places.items()]
