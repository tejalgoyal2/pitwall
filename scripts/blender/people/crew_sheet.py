# Second half of crew_build.py (runs in its namespace): packs the pieces, bakes the sheets, writes the files.
def save_gray(path, I, q=82):
    h, w = I.shape; png = path + ".pgm"; open(png, "wb").write(b"P5\n%d %d\n255\n" % (w, h) + np.clip(I * 255 + .5, 0, 255).astype(np.uint8).tobytes()); subprocess.run(["/opt/homebrew/bin/cwebp", "-quiet", "-q", str(q), "-m", "6", "-sharp_yuv", png, "-o", path], check=True); os.remove(png); return os.path.getsize(path)
def save_rgb(path, I, extra=("-lossless", "-z", "9")):
    h, w, _ = I.shape; png = path + ".ppm"; open(png, "wb").write(b"P6\n%d %d\n255\n" % (w, h) + np.clip(I * 255 + .5, 0, 255).astype(np.uint8).tobytes()); subprocess.run(["/opt/homebrew/bin/cwebp", "-quiet", *extra, png, "-o", path], check=True); os.remove(png); return os.path.getsize(path)

# ---------------------------------------------------------------- packing: real outlines, fitted by correlation
DENS = dict(shell=1.25, visor=1.0, glove=.95, cuff=.8, boot=.9, neck=.55, liner=.25, lead=.6, radio=.7, pad=1.)
boxes = []
for p in parts:
    if "twin" in p: continue
    st = np.cumsum([0] + [len(f) for f in p["F"]]); base = p["name"].rstrip("LR") if p["name"] != "suit" else "suit"
    for i in sorted(set(p["isl"])):
        fi = np.where(p["isl"] == i)[0]; c = np.concatenate([np.arange(st[f], st[f + 1]) for f in fi]); p["U"][c] = (p["U"][c] - p["U"][c].min(0)) * DENS.get(base, 1.); tr = np.array([[st[f], st[f] + k, st[f] + k + 1] for f in fi for k in range(1, len(p["F"][f]) - 1)]); boxes.append(dict(p=p, i=i, c=c, tr=p["U"][tr], area=np.prod(p["U"][c].max(0))))
boxes.sort(key=lambda b: -b["area"])
def pack(side, R=320):
    occ = np.zeros((R, R)); FO = None; pos = []
    for b in boxes:
        s = b["tr"].reshape(-1, 2).max(0); w, h = [int(np.ceil(q / side * R)) + 3 for q in s]
        if w >= R or h >= R: return None
        m = np.zeros((h, w), bool); tuv = b["tr"] / side * R + 1.5
        def f(t, r, c, _): m[r, c] = True
        M_ = max(w, h); q = tuv.copy(); q[..., 1] = h - q[..., 1]; B.raster(np.stack([q[..., 0] / M_, 1 - q[..., 1] / M_], -1), M_, lambda t, r, c, _: m.__setitem__((np.clip(r, 0, h - 1), np.clip(c, 0, w - 1)), True), pad=.6)
        g = m.copy()
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1): g |= np.roll(m, (dy, dx), (0, 1))
        pad = np.zeros((R, R)); pad[:h, :w] = g; C = np.fft.irfft2(np.fft.rfft2(occ) * np.conj(np.fft.rfft2(pad)), (R, R)); ok = C < .5; ok[R - h:, :] = False; ok[:, R - w:] = False
        yx = np.argwhere(ok)
        if not len(yx): return None
        y, x = yx[np.argmin(yx[:, 0] * 1.0 + yx[:, 1] * .35)]; occ[y:y + h, x:x + w] += g; pos.append((x, y, h))
    return pos
side = 1.70
while True:
    r = pack(side)
    if r: break
    side += .02
R_ = 320; print("[sheet] side", round(side, 2), "m; px/m at 2048:", round(2048 / side))
isl_out = {}
for b, (x, y, h) in zip(boxes, r):
    p = b["p"]; off = np.array([(x + 1.5) / R_, 1 - (y + h - 1.5) / R_ + 0.]); q = p["U"][b["c"]] / side; p.setdefault("UV", np.zeros_like(p["U"]))[b["c"]] = q + off
    lo, hi = (q + off).min(0), (q + off).max(0); isl_out.setdefault(p["name"], []).append([float(lo[0]), float(1 - hi[1]), float(hi[0]), float(1 - lo[1])])
for p in parts:
    if "twin" in p:
        s_ = next(q for q in parts if q["name"] == p["twin"]); st = np.cumsum([0] + [len(f) for f in s_["F"]]); p["UV"] = np.concatenate([s_["UV"][st[i]:st[i + 1]][::-1] for i in range(len(s_["F"]))])
    p["T"] = np.array([[a, a + k, a + k + 1] for a, l in zip(np.cumsum([0] + [len(f) for f in p["F"]]), map(len, p["F"])) for k in range(1, l - 1)]); p["lp"] = np.array([i for f in p["F"] for i in f])

# ---------------------------------------------------------------- normals, both states
rt = lambda uv: np.stack([uv[..., 0], 1 - uv[..., 1]], -1)
NS = [np.zeros((N, N, 3), np.float32) for _ in range(2)]; COV = np.zeros((N, N), bool)
suit = parts[0]; sT = suit["T"]; tri_uv = suit["UV"][sT]; vi = suit["lp"][sT]
# the dense cloth in the same uv space: split every corner value the way the solver mesh was split
def split_corner(vals):
    """bilinear 4x4 grid per quad: returns (quads, 5, 5, C)"""
    q = vals.reshape(nS and len(CF), 4, -1); s = np.linspace(0, 1, 5); a, b = np.meshgrid(s, s, indexing="ij"); w = np.stack([(1 - a) * (1 - b), a * (1 - b), a * b, (1 - a) * b], -1); return np.einsum("abk,qkc->qabc", w, q)
gp = split_corner(S[FA.reshape(-1)]); SX = Z["SX"]
# grid points and solver points are the same points of the flat cage, so a tree matches them exactly
kt = KDTree(len(SX)); [kt.insert(p, i) for i, p in enumerate(SX)]; kt.balance()
idx = np.array([kt.find(p)[1] for p in gp.reshape(-1, 3)]).reshape(gp.shape[:3]); guv = split_corner(suit["UV"]); m_ = gp.shape[1] - 1
print("[sheet] grid match error", np.abs(SX[idx] - gp).max().round(6))
quad = np.array([[(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)] for i in range(m_) for j in range(m_)]); tris_ = np.concatenate([quad[:, [0, 1, 2]], quad[:, [0, 2, 3]]])
hiI = idx[:, tris_[..., 0], tris_[..., 1]].reshape(-1, 3); hiU = guv[:, tris_[..., 0], tris_[..., 1]].reshape(-1, 3, 2); HT = tri(HF.tolist())
NR = vnormals(rest, tri(CF)); DN = np.zeros_like(NR)
def corr_n(L, T): return vnormals(L, tri(CF))
n1 = unit(np.linalg.solve(K.blend(CW, T1)[:, :, :3], corr_n(L1, T1)[..., None])[..., 0]); DN = n1 - NR
for s_, (X, T, low_p, nrm) in enumerate(((D0["X"], T0, L0, NR), (D1["X"], T1, unskinback := np.einsum("vij,vj->vi", K.blend(CW, T1)[:, :, :3], rest + d1) + K.blend(CW, T1)[:, :, 3], unit(NR + DN)))):
    hn_ = vnormals(relax(X, hn, 1, .3), HT); IH, MH = B.values(hiU, hn_[hiI], N); ln_ = skin_n(nrm, CW, T); Pu, Pv = B.frames(low_p[vi], rt(tri_uv)); lnI = ln_[vi]
    def f(t, r, c, w):
        nl = unit(w @ lnI[t]); h_ = unit(IH[r, c]); k = np.tile(Pu[t], (len(r), 1)), np.tile(Pv[t], (len(r), 1)); ok = MH[r, c]; o = B.tangent(np.where(ok[:, None], h_, nl), nl, *k); NS[s_][r, c] = o; COV[r, c] = True
    B.raster(tri_uv, N, f)
# hard parts: nearest point on the dense original
shade = np.full((N, N), .5, np.float32); PID = -np.ones((N, N), int); PM = np.zeros((N, N, 3), np.float32); PN = np.zeros((N, N, 3), np.float32)
for pi, p in enumerate(parts):
    if "twin" in p: continue
    tuv = p["UV"][p["T"]]; v3 = p["lp"][p["T"]]; V = S if p["name"] == "suit" else p["V"]; nl_ = vnormals(V, v3); I, M = B.values(tuv, np.concatenate([V[v3], nl_[v3]], 2), N); PM[M] = I[M][:, :3]; PN[M] = unit(I[M][:, 3:]); PID[M] = pi
    p["n"] = nl_
    if p["name"] == "suit": continue
    hv_, ht_, hn_, tree = HI[p["hi"]]; fl = np.array([-1, 1, 1]) if p.get("flip") else np.ones(3); Pu, Pv = B.frames(V[v3], rt(tuv))
    def f(t, r, c, w):
        q = w @ V[v3[t]]; nl = unit(w @ nl_[v3[t]]); out = nl.copy()
        for k in range(len(q)):
            loc, _, fi, _ = tree.find_nearest(tuple(q[k] * fl))
            if fi is None: continue
            a, b, c_ = hv_[ht_[fi]]; l = np.array(loc); d00, d01, d11 = (b - a) @ (b - a), (b - a) @ (c_ - a), (c_ - a) @ (c_ - a); d20, d21 = (l - a) @ (b - a), (l - a) @ (c_ - a); de = d00 * d11 - d01 * d01 or 1e-12; v_ = (d11 * d20 - d01 * d21) / de; u_ = (d00 * d21 - d01 * d20) / de; m = unit(hn_[ht_[fi]].T @ np.array([1 - v_ - u_, v_, u_])) * fl
            if m @ nl[k] > .1: out[k] = m
        o = B.tangent(out, nl, np.tile(Pu[t], (len(r), 1)), np.tile(Pv[t], (len(r), 1))); NS[0][r, c] = o; NS[1][r, c] = o; COV[r, c] = True
    B.raster(tuv, N, f)
print("[sheet] normals baked", flush=True)

# ---------------------------------------------------------------- occlusion inside the folds, by Cycles, at short range
def ao(X, Fs, others, dist):
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    o = mk(X, Fs); m = bpy.data.materials.new("a"); o.data.materials.append(m); o.data.shade_smooth(); ca = o.data.color_attributes.new("AO", "FLOAT_COLOR", "POINT"); o.data.color_attributes.active_color = ca
    for V, Fo in others: mk(V, Fo)
    sc.render.engine = "CYCLES"; sc.cycles.samples = 48; sc.render.threads_mode = "FIXED"; sc.render.threads = 4; w = sc.world or bpy.data.worlds.new("w"); sc.world = w; w.light_settings.distance = dist
    bpy.context.view_layer.objects.active = o; o.select_set(True); bpy.ops.object.bake(type="AO", target="VERTEX_COLORS"); q = np.zeros(len(X) * 4); ca.data.foreach_get("color", q); bpy.data.objects.remove(o); return q.reshape(-1, 4)[:, 0]
AOS = [np.ones((N, N), np.float32) for _ in range(2)]
for s_, D in enumerate((D0, D1)):
    a = ao(D["X"], HF.tolist(), [(D["body"], D["BF"].tolist())], .05); X = relax(D["X"], hn, 1, .5); nn_ = vnormals(X, HT); m = max(map(len, hn)); J = np.array([list(q) + [q[0]] * (m - len(q)) for q in hn]); e_ = X[J] - X[:, None]; cu = np.einsum("vkj,vj->vk", e_, nn_).sum(1) / np.maximum((e_ ** 2).sum(2).sum(1), 1e-9); cu = relax(cu[:, None], hn, 1)[:, 0]
    a = np.clip(a, .42, 1) * (1 - .30 * np.clip(cu / 26, 0, 1)) * (.90 + .10 * np.clip(-cu / 20, 0, 1)); I, M = B.values(hiU, a[hiI][..., None], N); AOS[s_][M] = I[M][:, 0]; print("[sheet] curvature 5..95%", np.percentile(cu, [5, 50, 95]).round(1))
for p in parts:
    if "twin" in p or p["name"] == "suit": continue
    v3 = p["lp"][p["T"]]; a = ao(p["V"], v3.tolist(), [], .06); I, M = B.values(p["UV"][p["T"]], a[v3][..., None], N); AOS[0][M] = I[M][:, 0]; AOS[1][M] = I[M][:, 0]
print("[sheet] occlusion", [float(a[COV].mean().round(3)) for a in AOS], flush=True)

# ---------------------------------------------------------------- where everything is: masks for team colours, stitched seams, zips
px = side / N; isS = PID == 0; X_, Y_, Z_ = PM[..., 0], PM[..., 1], PM[..., 2]; AX = np.abs(X_)
sheetv = lambda q: (lambda I: I[0][..., 0])(B.values(tri_uv, q[vi][..., None], N))
def along(a, c): h, t = rg.head[ix[a]], rg.head[ix[c]]; return np.clip(((S - h) @ (t - h)) / ((t - h) @ (t - h)), 0, 1.15)
side_ = S[:, 0] > 0; armt = np.where(side_, along("upperarm_l", "lowerarm_l") + along("lowerarm_l", "hand_l"), along("upperarm_r", "lowerarm_r") + along("lowerarm_r", "hand_r")) / 2; legt = np.where(side_, along("thigh_l", "calf_l") + along("calf_l", "foot_l"), along("thigh_r", "calf_r") + along("calf_r", "foot_r")) / 2
def around(a, c, ref):
    out = np.zeros(nS)
    for s_, g_ in (("_l", 1), ("_r", -1)):
        h, m, t = rg.head[ix[a[0] + s_]], rg.head[ix[a[1] + s_]], rg.head[ix[c + s_]]; sel_ = side_ == (g_ > 0)
        for p0, p1, hs in ((h, m, True), (m, t, False)):
            d = unit(p1 - p0); u = (S - p0) @ d; r = S - p0 - u[:, None] * d; e = unit(np.array([g_ * ref[0], ref[1], ref[2]]) - d * (np.array([g_ * ref[0], ref[1], ref[2]]) @ d)); b_ = np.cross(d, e) * g_; q = np.arctan2(r @ b_, r @ e); use = sel_ & ((u < np.linalg.norm(p1 - p0)) == hs) if hs else sel_ & ((S - h) @ unit(m - h) >= np.linalg.norm(m - h)); out[use] = q[use]
    return out
armA, legA = around(("upperarm", "lowerarm"), "hand", (.6, 0, .8)), around(("thigh", "calf"), "foot", (1, 0, 0))
arm_t, leg_t = map(sheetv, (armt, legt)); arm_a, leg_a = (np.arctan2(sheetv(np.sin(q)), sheetv(np.cos(q))) for q in (armA, legA)); LAB = np.full((N, N), -1); q_ = np.repeat(lab, 2)
def f(t, r, c, w): LAB[r, c] = q_[t]
B.raster(tri_uv, N, f); arm = (LAB == 1) | (LAB == 2); leg = (LAB == 3) | (LAB == 4); front, back = LAB == 0, LAB == 5; torso = front | back
aa = lambda d: np.clip(d / (px * 1.2) + .5, 0, 1)      # signed distance in metres to an antialiased edge
wst = 1.045; zc = Z_ - wst; ang = np.arctan2(Y_ + .005, AX)  # 0 = facing sideways, -pi/2 = front
sidew = .30 + .55 * np.clip((1.36 - Z_) / .33, 0, 1)
M_ = {}
M_["yoke"] = np.where(torso, aa(Z_ - (1.375 + .16 * np.clip(AX - .02, 0, .2)) + .0 * Y_), np.where(arm, aa((.20 - arm_t) * .5), 0))
M_["side"] = np.where(torso, aa((sidew - np.abs(ang + .10)) * .13) * aa(1.365 - Z_), np.where(leg, aa((.62 - .22 * leg_t - np.abs(leg_a)) * .07), 0))
M_["sleeve"] = np.where(arm, aa((.62 - np.abs(arm_a)) * .05) * aa((arm_t - .02) * .5), 0)
M_["fore"] = np.where(arm, aa((arm_t - .60 - .05 * np.cos(arm_a)) * .52), 0)
M_["shin"] = np.where(leg, aa((leg_t - .60 - .05 * np.cos(leg_a + 1.2)) * .86), 0)
M_["slash"] = np.where(front, aa(.055 - np.abs((Z_ - 1.20) - (X_ * .75))), np.where(back, aa(.055 - np.abs((Z_ - 1.20) - (X_ * .75))), 0)) * np.where(torso, 1, 0)
edge = lambda m, w: np.clip(1 - np.abs((lambda g_: g_)(m)) , 0, 1)
def outline(d, w): return aa(w / 2 - np.abs(d))
M_["pipe"] = np.maximum(np.where(torso, outline((sidew - np.abs(ang + .10)) * .13, .008) * aa(1.365 - Z_), 0), np.where(leg, outline((.62 - .22 * leg_t - np.abs(leg_a)) * .07, .008), 0)); M_["pipe"] = np.maximum(M_["pipe"], np.where(torso, outline(Z_ - (1.375 + .16 * np.clip(AX - .02, 0, .2)), .008), 0)); M_["pipe"] = np.maximum(M_["pipe"], np.where(arm, outline((.20 - arm_t) * .5, .008), 0))
belt = aa(.026 - np.abs(zc)) * (torso | leg); cuffA = np.where(arm, aa((arm_t - .945) * .52), 0); cuffL = np.where(leg, aa((leg_t - .945) * .86), 0); collar = np.where(torso, aa(Z_ - 1.497), 0)
gusset = np.maximum(np.where(arm, aa((np.abs(arm_a) - 2.45) * .05) * aa((.70 - arm_t) * .5), 0), np.where(torso, aa((.20 - np.abs(ang - .05)) * .13) * aa(1.36 - Z_) * aa(Z_ - 1.12), 0)); lumbar = np.where(back, aa(.045 - np.abs(Z_ - 1.115)) * aa(.105 - AX), 0); kneeb = np.where(leg, aa((np.abs(leg_a - 1.57) < .8) * .1 - .05) * aa((.05 - np.abs(leg_t - .52)) * .86), 0)
M_["trim"] = np.maximum.reduce([belt, cuffA, cuffL, collar]); M_["knit"] = np.maximum.reduce([gusset, lumbar])
# the helmet has zones of its own: crown, side flash, chin
hel = np.isin(PID, [i for i, p in enumerate(parts) if p["name"].startswith("shell")]); hy, hz = Y_ - hc[1], Z_ - hc[2]
M_["yoke"] = np.where(hel, aa(.030 - AX + .10 * np.clip(hy + .02, 0, .1)), M_["yoke"]); M_["side"] = np.where(hel, aa(hz - (-.012 + .55 * np.clip(-hy, -.2, .2) ** 1 * -1 - .02)) * aa((.012 + .62 * np.clip(hy + .05, -.2, .2) + .05) - hz), M_["side"]); M_["shin"] = np.where(hel, aa(-.060 - hz + .18 * np.clip(hy, -.2, .2)), M_["shin"]); M_["pipe"] = np.where(hel, np.maximum(outline(-.060 - hz + .18 * np.clip(hy, -.2, .2), .006), outline(.030 - AX + .10 * np.clip(hy + .02, 0, .1), .006)), M_["pipe"])

# stitched seams and hardware as height, added to both states
Hm = np.zeros((N, N), np.float32); groove = lambda d, w, k: -k * np.exp(-(d / w) ** 2)
def seam(d, where, two=True): global Hm; Hm += np.where(where, groove(d, .0020, .0014) + (groove(np.abs(d) - .0065, .0010, .0005) if two else 0), 0)
seam(Z_ - (1.375 + .16 * np.clip(AX - .02, 0, .2)), torso); seam((.20 - arm_t) * .5, arm); seam((sidew - np.abs(ang + .10)) * .13, torso & (Z_ < 1.365)); seam((.62 - .22 * leg_t - np.abs(leg_a)) * .07, leg)
zip_ = front | (leg & (Y_ < 0) & (Z_ > .93)); Hm += np.where(zip_, .0011 * aa(.022 - np.abs(X_ - .006)) + groove(X_ + .016, .0014, .0012) + groove(X_ - .024, .0010, .0005), 0)
Hm += .0022 * belt + .0014 * collar + np.where(collar > .2, 0, 0); rib = lambda t, w: .0009 * np.sin(t * 2 * np.pi / w)
Hm += np.where(cuffA > .5, rib(arm_a * .035, .0052), 0) + np.where(cuffL > .5, rib(leg_a * .045, .0062), 0) + np.where((gusset > .5) & torso, rib(Z_, .009), 0) + np.where(lumbar > .5, rib(Z_, .009), 0) + np.where((gusset > .5) & arm, rib(arm_t * .52, .009), 0)
for sx in (-1, 1):   # chest pocket flap, thigh pocket
    d = np.maximum(np.abs(X_ - sx * .098) - .052, np.abs(Z_ - 1.262) - .0); 
    if sx > 0: Hm += np.where(front, groove(np.maximum(np.abs(X_ - .100) - .055, np.abs(Z_ - 1.215 - .12 * (X_ - .1))), .0018, .0012) * (np.abs(X_ - .100) < .055), 0)
gl = np.isin(PID, [i for i, p in enumerate(parts) if p["name"] == "gloveL"]); gt = (PM - wr) @ ax; gb = (PN @ pn) > .1; Hm += np.where(gl, .0014 * aa(-.004 - gt) + groove(gt + .004, .002, .001) + groove(gt - .075, .0020, .0012) * gb + .0016 * gb * aa(.010 - np.abs(gt - .084)), 0)
bl = [i for i, p in enumerate(parts) if p["name"] == "bootL"][0]; bo = PID == bl; bz = Z_ - GROUND; sole = np.where(bo, aa(.021 - bz), 0); Hm += np.where(bo, .0016 * sole + groove(bz - .095, .002, .0014) + groove(np.maximum(np.abs(bz - .125) - .012, 0), .0016, .0) , 0)
pdm = np.isin(PID, [i for i, p in enumerate(parts) if p["name"] == "padL"]); dp = B.distance(pdm, 40) * px; Hm += np.where(pdm, groove(dp - .012, .003, .002) + .0010 * np.sin(Z_ * 2 * np.pi / .034) * (dp > .016), 0)
vz = np.isin(PID, [i for i, p in enumerate(parts) if p["name"].startswith("visor")]); shellP = np.array([0.] * 3)
gy, gx = np.gradient(Hm); s_ = 1 / px
for A_ in NS:
    A_[..., 0] -= gx * s_ * COV; A_[..., 1] -= gy * s_ * COV; A_[..., 2] = np.maximum(A_[..., 2], .05); A_[COV] = unit(A_[COV])
dirt = np.random.default_rng(3).random((N, N)); dirt = sum(B.blur(np.random.default_rng(i).random((N, N)), r) * k for i, (r, k) in enumerate(((2, 1.), (7, 3.), (22, 9.)))); dirt = (dirt - dirt[COV].mean()) / dirt[COV].std()
sh = np.ones((N, N)) + .022 * dirt; cav = np.clip(-Hm / .0014, 0, 1); sh *= 1 - .38 * cav
knee = np.where(leg, np.exp(-((leg_t - .52) / .09) ** 2) * np.clip(np.cos(leg_a + 1.57), 0, 1), 0); sh *= 1 - (.10 + .05 * dirt) * knee; sh *= 1 - np.where(leg, .10 * np.clip((leg_t - .8) / .15, 0, 1) * (1 + .5 * dirt), 0); sh *= 1 - np.where(arm, .09 * np.clip((arm_t - .82) / .12, 0, 1), 0)
# boot detail comes from the original shoe's drawing
sc_ = H.clothes(f"{PK}/makehuman_system_assets/clothes/shoes05", P); im = bpy.data.images.load(sc_["tex"]); tx = np.array(im.pixels[:], np.float32).reshape(im.size[1], im.size[0], 4)[..., :3].mean(2); STri = [(f[0], f[k], f[k + 1], u_[0], u_[k], u_[k + 1]) for f, u_ in zip(sc_["F"], sc_["FT"]) if sc_["V"][f, 0].mean() > 0 for k in range(1, len(f) - 1)]; SV = sc_["V"].copy(); ST = np.array(STri); tb = BVHTree.FromPolygons([tuple(q) for q in SV], [tuple(map(int, t[:3])) for t in ST])
for r, c_ in np.argwhere(bo):
    loc, _, fi, _ = tb.find_nearest(tuple(PM[r, c_])); 
    a, b, cc = SV[ST[fi][:3]]; l = np.array(loc); d00, d01, d11, d20, d21 = (b - a) @ (b - a), (b - a) @ (cc - a), (cc - a) @ (cc - a), (l - a) @ (b - a), (l - a) @ (cc - a); de = d00 * d11 - d01 * d01 or 1e-12; v_, u_ = (d11 * d20 - d01 * d21) / de, (d00 * d21 - d01 * d20) / de; t_ = np.array([1 - v_ - u_, v_, u_]) @ sc_["UV"][ST[fi][3:]]; sh[r, c_] *= .55 + .75 * tx[int(np.clip(t_[1] % 1, 0, .999) * tx.shape[0]), int(np.clip(t_[0] % 1, 0, .999) * tx.shape[1])]
M_["trim"] = np.where(bo, sole, M_["trim"])
print("[sheet] details painted", flush=True)

os.makedirs(OUT, exist_ok=True); total = 0
fin = lambda I: B.grow(I[..., None] if I.ndim == 2 else I, COV, 9)
n0, n1_ = fin(NS[0]), fin(NS[1]); g_ = lambda I: I * .5 + .5
sz = [save_gray(OUT + "/crew-n.webp", np.block([[g_(n0[..., 0]), g_(n0[..., 1])], [g_(n1_[..., 0]), g_(n1_[..., 1])]]), 80), save_gray(OUT + "/crew-o.webp", np.block([[fin(AOS[0])[..., 0], fin(AOS[1])[..., 0]], [np.clip(fin(sh.astype(np.float32))[..., 0] * .5, 0, 1), np.zeros((N, N))]]), 78)]
zn = ["yoke", "side", "sleeve", "fore", "shin", "slash", "pipe", "trim", "knit"]
for mt in ("helmet", "visor", "glove", "boot", "pad", "plastic", "sock"): zn.append("=" + mt); M_["=" + mt] = np.isin(PID, [i for i, p in enumerate(parts) if p["mat"] == mt]) * 1.
zn += ["=palm", "="]; M_["=palm"] = np.where(gl, ~gb, 0) * 1.; M_["="] = np.zeros((N, N))
Mz = B.grow(np.stack([M_[k] for k in zn], -1).astype(np.float32), COV, 9); Mz[..., 9:] = Mz[..., 9:] > .5; sz.append(save_rgb(OUT + "/crew-z.webp", np.concatenate([Mz[..., i:i + 3] for i in range(0, len(zn), 3)], 1)))

# ---------------------------------------------------------------- where the logos go
def spot(p3, piece_, up=0.):
    m = {"front": front, "back": back, "armL": LAB == 1, "armR": LAB == 2, "legL": LAB == 3, "legR": LAB == 4}.get(piece_); m = m if m is not None else PID == [i for i, p in enumerate(parts) if p["name"] == piece_][0]; rc = np.argwhere(m); d = np.linalg.norm(PM[m] - np.array(p3), axis=1); r, c = rc[np.argmin(d)]; return [round((c + .5) / N, 5), round((r + .5) / N, 5)]
def onlimb(a, c, t, s_, ref, piece_):
    h, q = rg.head[ix[a + s_]], rg.head[ix[c + s_]]; d = unit(q - h); g = 1 if s_ == "_l" else -1; e = np.array([g * ref[0], ref[1], ref[2]]); e = unit(e - d * (e @ d)); return spot(h + (q - h) * t + e * .075, piece_)
yf, yb = S[:, 1].min(), S[:, 1].max(); at = dict(chest=spot((0, yf, 1.30), "front"), chestL=spot((.095, yf, 1.325), "front"), chestR=spot((-.095, yf, 1.325), "front"), belly=spot((0, yf, 1.17), "front"), breastL=spot((.095, yf, 1.255), "front"), breastR=spot((-.095, yf, 1.255), "front"), collarL=spot((.055, yf, 1.42), "front"), collarR=spot((-.055, yf, 1.42), "front"), back=spot((0, yb, 1.30), "back"), backTop=spot((0, yb, 1.425), "back"), backLow=spot((0, yb, 1.20), "back"))
for s_, k in (("_l", "L"), ("_r", "R")):
    at["arm" + k] = onlimb("upperarm", "lowerarm", .52, s_, (.6, 0, .8), "arm" + k); at["armUp" + k] = onlimb("upperarm", "lowerarm", .22, s_, (.6, 0, .8), "arm" + k); at["fore" + k] = onlimb("lowerarm", "hand", .42, s_, (.6, 0, .8), "arm" + k)
    at["thigh" + k] = onlimb("thigh", "calf", .42, s_, (.35, -1, 0), "leg" + k); at["thighOut" + k] = onlimb("thigh", "calf", .55, s_, (1, 0, 0), "leg" + k); at["shin" + k] = onlimb("calf", "foot", .45, s_, (.7, -.7, 0), "leg" + k); at["seat" + k] = onlimb("thigh", "calf", .30, s_, (.3, 1, 0), "leg" + k)
    g = 1 if k == "L" else -1; at["ear" + k] = spot((g * .125, hc[1] + .035, hc[2] - .012), "shell" + k); at["temple" + k] = spot((g * .10, hc[1] + .005, hc[2] + .078), "shell" + k); at["brow" + k] = spot((g * .035, hc[1] - .15, hc[2] + .052), "visor" + k); at["nape" + k] = spot((g * .05, hc[1] + .13, hc[2] - .02), "shell" + k); at["jaw" + k] = spot((g * .09, hc[1] - .08, hc[2] - .075), "shell" + k)

# ---------------------------------------------------------------- the file: one mesh, quantised, planar, gzipped
MAT = ["suit", "helmet", "visor", "glove", "boot", "pad", "knit", "plastic", "sock"]; DRV = ["hipL", "hipR", "kneeL", "kneeR", "shL", "shR", "elL", "elR"]
def drivers(V, W):
    st = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1)); D = np.zeros((len(V), 8)); l = st(-.09, .09, V[:, 0]); g = lambda b: W[:, ix[b]]
    pelv, chest_, mid_ = g("pelvis") + g("spine_01"), g("spine_03") + g("clavicle_l") + g("clavicle_r") + g("neck_01") + g("head"), g("spine_02")
    D[:, 0] += (pelv + .5 * mid_) * l; D[:, 1] += (pelv + .5 * mid_) * (1 - l); D[:, 4] += (chest_ + .5 * mid_) * l; D[:, 5] += (chest_ + .5 * mid_) * (1 - l)
    for k, s_ in enumerate(("_l", "_r")):
        h, t = rg.head[ix["thigh" + s_]], rg.head[ix["calf" + s_]]; q = st(.35, .75, ((V - h) @ (t - h)) / ((t - h) @ (t - h))); D[:, k] += g("thigh" + s_) * (1 - q); D[:, 2 + k] += g("thigh" + s_) * q + g("calf" + s_) + g("foot" + s_)
        h, t = rg.head[ix["upperarm" + s_]], rg.head[ix["lowerarm" + s_]]; q = st(.35, .75, ((V - h) @ (t - h)) / ((t - h) @ (t - h))); D[:, 4 + k] += g("upperarm" + s_) * (1 - q); D[:, 6 + k] += g("upperarm" + s_) * q + g("lowerarm" + s_) + g("hand" + s_)
    return D / np.maximum(D.sum(1, keepdims=True), 1e-6)
def emit(parts, path, mats, meta):
    A = {k: [] for k in ("p", "n", "u", "j", "w", "d", "e", "f", "g", "m")}; I = []; o = 0
    for p in parts:
        T = p["T"]; lp = p["lp"]; key = {}; ids = []; tr = np.zeros(len(lp), int)
        for t in T.reshape(-1):
            k = (lp[t], round(p["UV"][t][0], 5), round(p["UV"][t][1], 5))
            if k not in key: key[k] = len(ids); ids.append(t)
            tr[t] = key[k]
        ids = np.array(ids); v = lp[ids]; n_ = p.get("n") if p["name"] != "suit" else NR
        if n_ is None: n_ = vnormals(p["V"], lp[T])
        W = p["W"][v]; j = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, j, 1); w = w / w.sum(1, keepdims=True); D = drivers(p["V"], p["W"])[v] * (np.linalg.norm(p["d"], axis=1).max() > 0); dj = np.argsort(-D, 1)[:, :4]; dw = np.take_along_axis(D, dj, 1)
        dn = (DN if p["name"] == "suit" else np.zeros_like(n_))[v]
        z = lambda q: np.stack([q[:, 0], q[:, 2], -q[:, 1]], 1)
        A["p"].append(z(p["V"][v] - [0, 0, GROUND])); A["n"].append(z(n_[v])); A["u"].append(rt(p["UV"][ids])); A["j"].append(j); A["w"].append(w); A["d"].append(z(p["d"][v])); A["e"].append(z(dn)); A["f"].append(dj); A["g"].append(dw); A["m"].append(np.full(len(v), mats.index(p["mat"]))); I.append(tr[T] + o); o += len(v)
        print("[mesh]", p["name"], len(v), "verts", len(T), "tris")
    A = {k: np.concatenate(v) for k, v in A.items()}; I = np.concatenate(I); lo, hi_ = A["p"].min(0), A["p"].max(0); dm = max(1e-6, np.abs(A["d"]).max())
    w8 = np.round(A["w"] * 255).astype(int); w8[:, 0] += 255 - w8.sum(1); g8 = np.round(A["g"] * 255).astype(int)
    cols = [("p", np.round((A["p"] - lo) / (hi_ - lo) * 16383), "u2"), ("n", np.round(A["n"] * 127), "i1"), ("u", np.round(A["u"] * 16383), "u2"), ("j", A["j"], "u1"), ("w", w8, "u1"), ("d", np.round(A["d"] / dm * 2047), "i2"), ("e", np.round(np.clip(A["e"] / 2, -1, 1) * 127), "i1"), ("f", A["f"], "u1"), ("g", g8, "u1"), ("m", A["m"], "u1"), ("i", I.reshape(-1, 1), "u2")]
    body = b""; lay = []
    for k, a, ty in cols:
        a = np.asarray(a).reshape(len(a), -1).astype(np.int64); d_ = np.diff(a, axis=0, prepend=np.zeros((1, a.shape[1]), np.int64)); b_ = d_.T.reshape(-1).astype(ty.replace("u", "i")).astype(ty)   # each component runs on its own, as differences
        raw = b_.astype("<" + ty).tobytes(); raw = raw[0::2] + raw[1::2] if ty[1] == "2" else raw; lay.append([k, ty, len(a), a.shape[1]]); body += raw
    meta = dict(meta, layout=lay, lo=lo.tolist(), hi=hi_.tolist(), dm=float(dm), mats=mats, bones=[[b, int(p), *np.round([h[0], h[2] - GROUND, -h[1]], 5).tolist()] for b, p, h in zip(names, rg.parent, rg.head)])
    js = json.dumps(meta, separators=(",", ":")).encode(); js += b" " * (-len(js) % 4); data = gzip.compress(struct.pack("<I", len(js)) + js + body, 9, mtime=0); open(path, "wb").write(data); print("[mesh]", path, len(A["p"]), "verts", len(I), "tris", len(data) // 1024, "KB"); return len(data)
TB = {"T0": T0, "T1": T1}
def flexes(T):
    p = np.array([np.append(T[i][:, :3] @ rg.head[i] + T[i][:, 3], 0)[:3] for i in range(len(names))]); d = lambda a, b: unit(p[ix[b]] - p[ix[a]]); up = lambda b: T[ix[b]][:, :3] @ np.array([0, 0, -1.]); an = lambda a, b: float(np.arccos(np.clip(a @ b, -1, 1)))
    return [an(up("pelvis"), d("thigh_l", "calf_l")), an(up("pelvis"), d("thigh_r", "calf_r")), an(d("thigh_l", "calf_l"), d("calf_l", "foot_l")), an(d("thigh_r", "calf_r"), d("calf_r", "foot_r")), an(up("spine_03"), d("upperarm_l", "lowerarm_l")), an(up("spine_03"), d("upperarm_r", "lowerarm_r")), an(d("upperarm_l", "lowerarm_l"), d("lowerarm_l", "hand_l")), an(d("upperarm_r", "lowerarm_r"), d("lowerarm_r", "hand_r"))]
sz.append(emit(parts, OUT + "/crew.bin", MAT, dict(at=at, isl=isl_out, zones=zn, ppm=1 / side, flex=[np.round(flexes(T0), 4).tolist(), np.round(flexes(T1), 4).tolist()])))
print("[crew] files KB", [q // 1024 for q in sz], "total", sum(sz) // 1024)
