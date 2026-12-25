# Spectators as cards: eight people, each sitting, standing and cheering, seen from four sides.
#   MH_DATA=... blender -b -t 4 --factory-startup --python crowd.py -- out_dir
# crowd-n.webp: normal x, normal y, light and dark of the cloth; alpha is the outline. crowd-m.webp: shirt, trousers, skin (what is left is hair or hat).
import bpy, sys, os, subprocess
import numpy as np
from mathutils.bvhtree import BVHTree
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import human as H, rig as K, dress as D
OUT = sys.argv[sys.argv.index("--") + 1]; CW, CH, SS = 128, 224, 3; PPM = CH / 2.32; YAWS = (0, 50, 100, 180); COLS = 16
S = "makehuman_system_assets/clothes/"; HA = "makehuman_system_assets/hair/"; CAP = ("hats01/clothes/toigo_maga_hat", "head"); TEE = ("shirts01/clothes/elvs_crude_t-shirt_male", "top"); POLO = ("shirts01/clothes/namuhekam_male_polo_shirt", "top"); SHORTS = ("pants01/clothes/toigo_wool_pants", "shorts"); FTEE = ("shirts01/clothes/joepal_crude_t-shirt_female", "top"); WOOL = ("pants01/clothes/toigo_wool_pants", "bottom"); SH = lambda i: (S + f"shoes0{i}", "shoes"); SUN = ("glasses01/clothes/spamrakuen_sagerfrogs_glasses_01", "shoes")
PEOPLE = [
    dict(skin="young_caucasian_male", wear=[TEE, SHORTS, CAP, SH(5)], sex="male", muscle=.55, weight=.5, height=.2),
    dict(skin="middleage_caucasian_male", wear=[POLO, WOOL, (HA + "short02", "head"), SUN, SH(2)], sex="male", age="middle", muscle=.5, weight=.62, height=0),
    dict(skin="young_african_male", wear=[(S + "male_casualsuit01", "suit"), CAP, SH(5)], sex="male", muscle=.6, weight=.45, height=.35, race=(1, 0, 0)),
    dict(skin="middleage_caucasian_male", wear=[TEE, SHORTS, CAP, SUN, SH(5)], sex="male", age="middle", muscle=.45, weight=.92, height=.05),
    dict(skin="young_caucasian_female", wear=[(S + "female_casualsuit01", "suit"), (HA + "ponytail01", "head"), SUN, SH(5)], sex="female", muscle=.45, weight=.45, height=0),
    dict(skin="young_asian_female", wear=[FTEE, SHORTS, (HA + "long01", "head"), SH(5)], sex="female", muscle=.45, weight=.5, height=-.1, race=(0, 1, 0)),
    dict(skin="middleage_caucasian_female", wear=[FTEE, WOOL, (HA + "bob01", "head"), SH(5)], sex="female", age="middle", muscle=.45, weight=.6, height=0),
    dict(skin="old_caucasian_male", wear=[POLO, WOOL, CAP, SH(2)], sex="male", age="old", muscle=.4, weight=.7, height=-.1),
]
A = K.axis; X = (1, 0, 0); Z = (0, 0, 1)
def stance(rg, seat, lean, turn, arms, wide=.08, crook=0.):
    """arms: for the left and the right side (upper, fore) with + x outwards"""
    R = {"pelvis": A(X, lean * .3)}; T = A(Z, turn)
    for b, k in (("spine_01", .5), ("spine_02", .75), ("spine_03", 1)): R[b] = A(Z, turn * k) @ A(X, lean * k)
    R["neck_01"] = A(Z, turn * 1.2) @ A(X, lean * .6); R["head"] = A(Z, turn * 1.4) @ A(X, lean * .25)
    hip = rg.head[rg.ix["pelvis"]].copy()
    for s, m in (("l", 1), ("r", -1)):
        if seat: K.legs(rg, R, s, (m * (.10 + wide), -1, -.06), (m * .02, -.04 - crook * m, -1), knee=(1, m * .1, 0))
        else: K.legs(rg, R, s, (m * wide, -.03 - crook * (m > 0), -1), (m * .02, .02 + crook * (m > 0), -1))
        u, f = arms[0 if m > 0 else 1]; u, f = [T @ np.array([m * q[0], q[1], q[2]], float) for q in (u, f)]; up = max(0, K.norm(u)[2] + .2); R["clavicle_" + s] = R["spine_03"] @ A((0, 1, 0), -m * 26 * up); K.arms(rg, R, s, u, f)
        R["hand_" + s] = R["lowerarm_" + s]
    if seat: hip[2] = .54; hip[1] += .06
    return R, hip
REST = ((.10, .05, -1), (.05, -.25, -1)); KNEE = ((.16, -.42, -.9), (-.08, -.95, -.28)); FOLD = ((.24, -.18, -1), (-.95, -.50, .16)); CLAP = ((.20, -.40, -.95), (-.42, -.72, .62)); UP = ((.42, -.12, .95), (.02, -.10, 1)); FIST = ((.30, -.25, .9), (-.15, -.10, 1)); PHONE = ((.10, -.82, -.35), (-.26, -.50, .95)); HIPS = ((.62, .30, -1), (-.80, -.18, -.62)); ELBOW = ((.20, -.62, -.80), (-.25, -.90, .12)); SHADE = ((.55, -.75, .10), (-.80, -.10, .75)); WIDE = ((.75, -.10, .75), (.25, -.10, 1))
# for each person: sitting, standing, cheering
POSES = [
    [(1, 12, 6, (KNEE, KNEE)), (0, 2, -8, (REST, HIPS), .11, .06), (0, -5, 5, (UP, UP), .15)],
    [(1, 6, -10, (FOLD, FOLD)), (0, 3, 6, (FOLD, FOLD), .10), (0, 2, 0, (CLAP, CLAP), .10)],
    [(1, 26, 0, (ELBOW, ELBOW), .16), (0, 4, 10, (PHONE, PHONE), .10), (0, -4, -8, (REST, FIST), .16)],
    [(1, 4, 8, (KNEE, REST), .16), (0, -2, 0, (HIPS, HIPS), .16), (0, -4, 0, (WIDE, WIDE), .16)],
    [(1, 8, -6, (KNEE, SHADE)), (0, 2, -6, (REST, SHADE), .06, .05), (0, -5, 6, (UP, UP), .07)],
    [(1, 14, 4, (PHONE, PHONE)), (0, 3, 4, (CLAP, CLAP), .06), (0, -3, -10, (FIST, REST), .09)],
    [(1, 9, 10, (FOLD, FOLD)), (0, 2, 0, (REST, REST), .06, .06), (0, 1, 8, (CLAP, CLAP), .08)],
    [(1, 10, -4, (KNEE, KNEE), .12), (0, 5, 4, (FOLD, FOLD), .10), (0, 0, -4, (REST, UP), .12)],
]
rays = np.array([(np.cos(i * 2.39996) * np.sqrt(1 - z * z), np.sin(i * 2.39996) * np.sqrt(1 - z * z), z) for i in range(26) for z in [1 - (i + .5) / 26]])
def render(parts, seat, name=""):
    """two sheets per view, straight from a small z-buffer: no shading, only what a shader needs to light it later"""
    V = np.concatenate([p["V"] for p in parts]); off = np.cumsum([0] + [len(p["V"]) for p in parts]); T = np.concatenate([p["T"] + o for p, o in zip(parts, off)]); own = np.concatenate([np.full(len(p["T"]), i) for i, p in enumerate(parts)]); uv = np.concatenate([p["UV"] for p in parts])
    n = np.zeros_like(V); c = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); [np.add.at(n, T[:, k], c) for k in range(3)]; n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    ex = [(-3, -.28, .43), (3, -.28, .43), (3, .5, .43), (-3, .5, .43)] if seat else []; q = len(V); vs = [tuple(v) for v in V] + ex; fs = [tuple(map(int, t)) for t in T] + ([(q, q + 1, q + 2), (q, q + 2, q + 3)] if seat else []); B = BVHTree.FromPolygons(vs, fs)
    ao = np.zeros(len(V))
    for i in range(len(V)):
        N = Vector(n[i]); a = N.orthogonal().normalized(); b = N.cross(a); o = Vector(V[i]) + N * .012; h = w = 0
        for d in rays: r = B.ray_cast(o, a * d[0] + b * d[1] + N * d[2], .5); w += d[2]; h += d[2] * (1 if r[0] is None else .8 * (r[3] / .5) ** .6)
        ao[i] = h / w
    tone = np.ones((len(T), 3)); reg = np.zeros((len(T), 3, 3)); low = V[T][..., 2]
    for i, p in enumerate(parts):
        m = own == i; r = p["region"]; t = None
        if p["tex"]: t = D.texel(D.image(p["tex"]), p["UV"])[..., :3] @ np.array([.3, .55, .15])
        rest_z = p["rz"][p["T"]] if "rz" in p else None
        if r == "suit": top = rest_z > p["waist"]; reg[m] = np.stack([top, ~top, np.zeros_like(top)], -1); md = np.where(top, np.median(t[top]) if top.any() else .5, np.median(t[~top]) if (~top).any() else .5); tone[m] = np.clip(t / np.maximum(md, .06), .45, 1.6)
        elif r == "skin": reg[m] = (0, 0, 1); tone[m] = np.clip(t / np.median(t), .3, 1.4)
        elif r == "shoes": reg[m] = (0, 1, 0); tone[m] = .35
        elif r == "head": reg[m] = (0, 0, 0); tone[m] = np.clip(t / max(np.median(t), .05), .5, 1.5) if t is not None else 1
        else: reg[m] = (1, 0, 0) if r == "top" else (0, 1, 0); tone[m] = np.clip(t / max(np.median(t), .06), .55, 1.45) if t is not None else 1
    out = []; W, HH = CW * SS, CH * SS; k = PPM * SS; bias = np.array([.014 if p["region"] == "skin" else .006 if p["region"] == "suit" or p["region"] == "bottom" else 0 for p in parts])
    for yaw in YAWS:
        a = np.radians(yaw); fw = np.array([np.sin(a), -np.cos(a), 0.]); rt = np.array([np.cos(a), np.sin(a), 0.]); sx = V @ rt * k + W / 2; sy = HH - (V[:, 2] + .02) * k; dz = V @ fw; vn = np.stack([n @ rt, n[:, 2], n @ fw], 1)
        Zb = np.full((HH, W), -9.); G = np.zeros((HH, W, 6), np.float32); P2 = np.stack([sx, sy], 1)[T]; lo = np.floor(P2.min(1)).astype(int); hi = np.ceil(P2.max(1)).astype(int); D2 = dz[T] - bias[own][:, None]; e = (P2[:, 1] - P2[:, 0])[:, 0] * (P2[:, 2] - P2[:, 0])[:, 1] - (P2[:, 1] - P2[:, 0])[:, 1] * (P2[:, 2] - P2[:, 0])[:, 0]
        for t in np.where(np.abs(e) > 1e-6)[0]:
            x0, y0, x1, y1 = max(0, lo[t, 0]), max(0, lo[t, 1]), min(W, hi[t, 0] + 1), min(HH, hi[t, 1] + 1)
            if x1 <= x0 or y1 <= y0: continue
            A_, B_, C_ = P2[t]; gx, gy = np.meshgrid(np.arange(x0, x1) + .5, np.arange(y0, y1) + .5); w1 = ((gx - A_[0]) * (C_[1] - A_[1]) - (gy - A_[1]) * (C_[0] - A_[0])) / e[t]; w2 = ((B_[0] - A_[0]) * (gy - A_[1]) - (B_[1] - A_[1]) * (gx - A_[0])) / e[t]; w0 = 1 - w1 - w2; ok = (w0 >= -.002) & (w1 >= -.002) & (w2 >= -.002)
            if not ok.any(): continue
            w = np.stack([w0, w1, w2], -1); d = w @ D2[t]; zb = Zb[y0:y1, x0:x1]; ok &= d > zb
            if not ok.any(): continue
            N = w @ vn[T[t]]; N *= np.where(N[..., 2:] < 0, -1, 1); sh = (w @ (ao[T[t]] * tone[t])); zb[ok] = d[ok]; G[y0:y1, x0:x1][ok] = np.concatenate([N[..., :2], sh[..., None], w @ reg[t]], -1)[ok]
        cov = (Zb > -8).astype(np.float32); f = lambda I: I.reshape(CH, SS, CW, SS, -1).mean((1, 3)); c = f(cov[..., None]); g = f(G * cov[..., None]) / np.maximum(c, 1e-4); out.append((g, c[..., 0]))
    return out
def grow(I, c, it=6):
    """spread colours past the outline so small mips stay clean"""
    I, m = I.copy(), c > .02
    for _ in range(it):
        s = np.zeros_like(I); w = np.zeros(m.shape)
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)): q = np.roll(m, (dy, dx), (0, 1)); s += np.roll(I, (dy, dx), (0, 1)) * q[..., None]; w += q
        n = ~m & (w > 0); I[n] = s[n] / w[n][:, None]; m |= n
    return I
cells = []
for i, spec in enumerate(PEOPLE):
    spec = dict(spec); pr = D.Person(spec.pop("skin"), spec.pop("wear"), **spec); waist = pr.bone("spine_01")[2] - .02
    for p in pr.parts:
        p["rz"] = p["V"][:, 2].copy(); p["waist"] = waist
        if p["region"] == "shorts": m = p["rz"][p["T"]].mean(1) > pr.bone("calf_l")[2] + .02; p["T"], p["UV"], p["region"] = p["T"][m], p["UV"][m], "bottom"   # trousers cut at the knee
    for j, q in enumerate(POSES[i]):
        seat, lean, turn, arms, *more = q; R, hip = stance(pr.rig, seat, lean, turn, arms, *more); cells += render(pr.pose(R, hip), seat)
    print("[crowd] person", i, "done", flush=True)
rows = -(-len(cells) // COLS); A1 = np.zeros((rows * CH, COLS * CW, 4), np.float32); A2 = np.zeros((rows * CH, COLS * CW, 3), np.float32)
for i, (g, c) in enumerate(cells): g = grow(g, c); y, x = (i // COLS) * CH, (i % COLS) * CW; A1[y:y + CH, x:x + CW] = np.concatenate([g[..., :2] * .5 + .5, np.clip(g[..., 2:3] / 1.6, 0, 1), c[..., None]], -1); A2[y:y + CH, x:x + CW] = np.clip(g[..., 3:6], 0, 1)
def png(path, I): h, w, c = I.shape; im = bpy.data.images.new("o", w, h, alpha=c == 4); im.alpha_mode = "CHANNEL_PACKED"; px = np.ones((h, w, 4), np.float32); px[..., :c] = I; im.colorspace_settings.name = "Non-Color"; im.pixels.foreach_set(px[::-1].ravel()); im.filepath_raw = path; im.file_format = "PNG"; im.save()
png(OUT + "/_n.png", A1); png(OUT + "/_m.png", A2)
for a, b, q in (("_n", "crowd-n", "84"), ("_m", "crowd-m", "72")): subprocess.run(["cwebp", "-quiet", "-m", "6", "-q", q, "-alpha_q", "80", "-exact", f"{OUT}/{a}.png", "-o", f"{OUT}/{b}.webp"], check=True); os.remove(f"{OUT}/{a}.png"); print("[crowd]", b, os.path.getsize(f"{OUT}/{b}.webp") // 1024, "KB", A1.shape)
