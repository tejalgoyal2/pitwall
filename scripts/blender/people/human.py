# People start from the MakeHuman base mesh (CC0): real anatomy, a skeleton and
# skin weights, read here as plain data. No MakeHuman or MPFB code is run.
#   data: mpfb2/src/mpfb/data -> base.obj, targets/*.target.gz, rigs/standard/*game_engine*.json
#   clothes, hair, skins: makehuman_system_assets_cc0.zip and friends, see docs/credits/people.md
# Frame after loading: metres, z up, facing -y, feet on z = 0.
import gzip, json, math, os
import numpy as np

ROOT = os.environ.get("MH_DATA", "/tmp/mh")
M = os.path.join(ROOT, "mpfb")


def _obj(path):
    V, UV, F, FT, G, grp = [], [], [], [], [], ""
    for ln in open(path, errors="ignore"):
        if ln.startswith("v "): V.append([float(q) for q in ln.split()[1:4]])
        elif ln.startswith("vt "): UV.append([float(q) for q in ln.split()[1:3]])
        elif ln.startswith("g "): grp = ln.split()[1] if len(ln.split()) > 1 else ""
        elif ln.startswith("f "):
            c = [q.split("/") for q in ln.split()[1:]]
            F.append([int(q[0]) - 1 for q in c]); FT.append([int(q[1]) - 1 if len(q) > 1 and q[1] else 0 for q in c]); G.append(grp)
    return np.array(V, float), np.array(UV, float) if UV else np.zeros((1, 2)), F, FT, G


_base = None
def base():
    global _base
    if _base is None: _base = _obj(os.path.join(M, "base.obj"))
    return _base


def _target(name):
    d = {}
    with gzip.open(os.path.join(M, "targets", name.replace("/", "__") + ".target.gz"), "rt") as f:
        for ln in f:
            q = ln.split()
            if len(q) == 4 and q[0] != "#": d[int(q[0])] = [float(k) for k in q[1:]]
    i = np.array(list(d), int); return i, np.array(list(d.values()), float).reshape(-1, 3)


def shape(sex="male", age="young", muscle=.5, weight=.5, height=0., prop=.5, race=(0, 0, 1), extra=()):
    """Vertices of the whole base mesh for one person. muscle and weight run 0..1 with .5 average, height -1..1."""
    V = base()[0].copy()
    def add(name, k):
        if abs(k) > 1e-4: i, d = _target(name); V[i] += d * k
    ages = {"young": {"young": 1}, "old": {"old": 1}, "middle": {"young": .5, "old": .5}}[age] if isinstance(age, str) else {"young": 1 - age, "old": age}
    three = lambda v, lo, hi: {lo: max(0, 1 - v * 2), "average" + lo[3:]: 1 - abs(v - .5) * 2, hi: max(0, v * 2 - 1)}
    mu, we = three(muscle, "minmuscle", "maxmuscle"), three(weight, "minweight", "maxweight")
    for a, ka in ages.items():
        for r, kr in zip(("african", "asian", "caucasian"), race): add(f"macrodetails/{r}-{sex}-{a}", ka * kr)
        for m, km in mu.items():
            for w, kw in we.items():
                k = ka * km * kw
                add(f"macrodetails/universal-{sex}-{a}-{m}-{w}", k)
                add(f"macrodetails/height/{sex}-{a}-{m}-{w}-{'max' if height > 0 else 'min'}height", k * abs(height))
                add(f"macrodetails/proportions/{sex}-{a}-{m}-{w}-idealproportions", k * prop)
    for n, k in extra: add(n, k)
    P = np.stack([V[:, 0], -V[:, 2], V[:, 1]], 1) * .1
    P[:, 2] -= P[:13380, 2].min()
    return P


def groups():
    return {k: np.concatenate([np.arange(a, b + 1) for a, b in v]) for k, v in json.load(open(os.path.join(M, "basemesh_vertex_groups.json"))).items()}


def skeleton(P):
    """{bone: (parent, head, tail)} in the order parents first."""
    r, g = json.load(open(os.path.join(M, "rig.game_engine.json"))), groups()
    at = lambda q: P[g[q["cube_name"]]].mean(0) if q["strategy"] == "CUBE" else P[q["vertex_indices"]].mean(0)
    out, todo = {}, dict(r)
    while todo:
        for k, v in list(todo.items()):
            if not v["parent"] or v["parent"] in out: out[k] = (v["parent"], at(v["head"]), at(v["tail"])); del todo[k]
    return out


def weights(bones):
    w = json.load(open(os.path.join(M, "weights.game_engine.json")))["weights"]; n = len(base()[0]); W = np.zeros((n, len(bones)))
    for j, b in enumerate(bones):
        for i, k in w.get(b, []): W[int(i), j] = k
    s = W.sum(1, keepdims=True); W = np.where(s > 0, W / np.maximum(s, 1e-9), 0); W[s[:, 0] <= 0, list(bones).index("pelvis")] = 1
    return W


def clothes(folder, P):
    """An .mhclo item fitted to a body: vertices, uvs, faces, face uvs, weights of base vertices (index, weight) and the folder's texture."""
    f = [q for q in os.listdir(folder) if q.endswith(".mhclo")][0]; sc = {}; rows = []; on = False; obj = None; mat = None
    for ln in open(os.path.join(folder, f), errors="ignore"):
        q = ln.split()
        if not q or q[0] == "#": continue
        if q[0] == "obj_file": obj = q[1]
        elif q[0] == "material": mat = q[1]
        elif q[0] in ("x_scale", "y_scale", "z_scale"): sc[q[0][0]] = (int(q[1]), int(q[2]), float(q[3]))
        elif q[0] == "verts": on = True; continue
        elif on:
            if q[0][0] not in "-0123456789": on = q[0] != "delete_verts"; continue
            if len(q) == 1: rows.append((int(q[0]),) * 3 + (1., 0., 0., 0., 0., 0.))
            elif len(q) >= 9: rows.append(tuple(int(k) for k in q[:3]) + tuple(float(k) for k in q[3:9]))
    R = np.array(rows); I = R[:, :3].astype(int); w = R[:, 3:6]; o = R[:, 6:9]
    B = np.stack([P[:, 0], P[:, 2], -P[:, 1]], 1) * 10
    s = np.array([abs(B[sc[a][0]][k] - B[sc[a][1]][k]) / sc[a][2] if a in sc else 1. for k, a in enumerate("xyz")])
    Q = (B[I] * w[..., None]).sum(1) + o * s; V = np.stack([Q[:, 0], -Q[:, 2], Q[:, 1]], 1) * .1
    _, UV, F, FT, G = _obj(os.path.join(folder, obj)); tex = None
    if mat and os.path.exists(os.path.join(folder, mat)):
        for ln in open(os.path.join(folder, mat), errors="ignore"):
            if ln.startswith("diffuseTexture"): tex = os.path.join(folder, ln.split(None, 1)[1].strip())
    return dict(V=V, UV=UV, F=F, FT=FT, I=I, w=w, tex=tex)
