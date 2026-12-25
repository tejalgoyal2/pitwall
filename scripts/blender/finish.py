# Studio previews, baking and export. Runs inside build_car.py's namespace.
def studio(res=(1100, 600), floor_col=(0.80, 0.82, 0.84)):
    scene.render.engine = "CYCLES"
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "METAL"; p.get_devices_for_type("METAL")
    for d in p.devices: d.use = d.type == "METAL"
    scene.cycles.device = "GPU"; scene.cycles.samples = SAMPLES; scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = res
    scene.view_settings.view_transform = "AgX"; scene.view_settings.look = "AgX - Medium High Contrast"
    w = bpy.data.worlds.new("w"); scene.world = w; w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (.75, .80, .86, 1); w.node_tree.nodes["Background"].inputs[1].default_value = .45
    me = bpy.data.meshes.new("ground"); me.from_pydata([(-40, -40, 0), (40, -40, 0), (40, 40, 0), (-40, 40, 0)], [], [(0, 1, 2, 3)])
    g = bpy.data.objects.new("ground", me); COL.objects.link(g)
    m = bpy.data.materials.new("g"); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"].inputs
    b["Base Color"].default_value = (*floor_col, 1); b["Roughness"].default_value = .55; me.materials.append(m)
    def area(loc, rot, size, e):
        l = bpy.data.lights.new("a", "AREA"); l.shape = "RECTANGLE"; l.size, l.size_y = size; l.energy = e
        o = bpy.data.objects.new("a", l); o.location = loc; o.rotation_euler = [math.radians(k) for k in rot]; COL.objects.link(o)
    area((0, 0, 4.2), (0, 0, 0), (6.5, 1.5), 330); area((1.5, 5.5, 2.4), (-66, 0, 0), (7, 1.0), 260); area((-5.5, -3.5, 2.6), (62, 0, -60), (4, 1.6), 240)
    cam = bpy.data.cameras.new("c"); cam.lens = 70; o = bpy.data.objects.new("c", cam); COL.objects.link(o); scene.camera = o
    return o

VIEWS = {  # yaw from the nose (deg), pitch, distance, target, lens
    "hero": (38, 13, 11.5, (.10, 0, .38), 70), "side": (90, 4, 13, (.1, 0, .45), 72), "front": (0, 8, 9.5, (0, 0, .45), 85), "rear": (148, 16, 9.0, (-.1, 0, .40), 72),
    "top": (90, 86, 11, (.1, 0, .3), 70), "low": (24, 5, 7.6, (.3, 0, .42), 60), "nose": (30, 18, 4.6, (1.7, 0, .30), 70), "pod": (62, 20, 4.4, (.2, .2, .45), 65), "wheel": (75, 8, 3.0, (1.7, .8, .35), 80),
    "tail": (150, 16, 4.6, (-1.7, 0, .5), 70),
}

# ------------------------------------------------------------------ paint coordinates
def set_uv(ob, fn):
    me = ob.data
    lay = me.uv_layers.get("UVMap") or me.uv_layers.new(name="UVMap")
    n = len(me.vertices); co = np.zeros(n * 3); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    uv = np.stack(fn(co), 1)
    li = np.zeros(len(me.loops), int); me.loops.foreach_get("vertex_index", li)
    lay.data.foreach_set("uv", uv[li].reshape(-1))

X0, LEN, GIRTH = -2.50, 5.50, 3.50     # exported to src/client/three/skin.data.ts, which the livery painter reads
D0, DS = 1.24, .20
def squash(d):
    """The underside is never seen: past D0 the sheet runs out ever more slowly, and stays below D0 + DS."""
    return np.where(d > D0, D0 + DS * (1 - np.exp(-(np.maximum(d, D0) - D0) / DS)), np.maximum(d, 0))
DMAX = GIRTH / 2                       # the shark fin is painted on the free strip at the very edge of the sheet
BELT = spline([2.96, 2.5, 2.2, 1.7, 1.23, .8, .5, .2, -.34, -.7, -1.04, -1.34, -1.66], [.222, .318, .388, .464, .478, .500, .520, .500, .438, .376, .322, .286, .270])
def skin_distance():
    """Walk the uncut skin of every cross-section and record distance along the surface.

    Measured from a smooth belt line rather than from the spine, because the spine jumps at the
    airbox; a smoothed spine-to-belt length then turns it back into 'distance down from the top'.
    """
    S, f = PAINT_FIELD
    xs = np.arange(-1.66, 2.955, .02); n = len(xs); ds = .006
    def nrm(P):
        g = S.grad(f, P); g = np.stack([np.zeros(n), g[:, 1], g[:, 2]], 1); return g, np.linalg.norm(g, axis=1, keepdims=True) + 1e-6
    # start on the spine: highest crossing at y = 0
    z = np.linspace(1.07, .05, 420); P = np.zeros((n, 3)); P[:, 0] = xs
    vals = np.stack([S.sample(f, np.stack([xs, np.full(n, .004), np.full(n, q)], 1)) for q in z], 1)
    P[:, 2] = z[np.argmax(vals < 0, axis=1)]; P[:, 1] = .004
    path = [P.copy()]
    for _ in range(380):
        g, l = nrm(P); u = g / l
        P = P + ds * np.stack([np.zeros(n), u[:, 2], -u[:, 1]], 1)      # clockwise: out from the spine, then down
        for _ in range(2): g, l = nrm(P); P = P - np.clip(S.sample(f, P)[:, None] / l, -.004, .004) * g / l
        path.append(P.copy())
    path = np.stack(path, 1)                                            # slices x steps x 3
    low = (path[:, :, 1] < .012) & (path[:, :, 2] < np.array([BELT(x) for x in xs])[:, None]); end = np.where(low.any(1), np.argmax(low, 1), np.argmax((path[:, 40:, 1] < .012), axis=1) + 40); end[end == 40] = path.shape[1] - 1
    arc = np.arange(path.shape[1]) * ds
    belt = np.zeros(n)
    for i in range(n):
        k = int(np.argmax(path[i, :, 2] < BELT(xs[i])))
        if k < 1: belt[i] = np.nan; continue
        a, b = path[i, k - 1, 2], path[i, k, 2]; belt[i] = arc[k - 1] + ds * (a - BELT(xs[i])) / max(1e-6, a - b)
    ok = ~np.isnan(belt); belt = np.interp(xs, xs[ok], belt[ok])
    k = np.exp(-.5 * (np.arange(-60, 61) * .02 / .30) ** 2); k /= k.sum()
    smooth = np.convolve(np.pad(belt, 60, mode="edge"), k, "valid")
    return xs, path, end, arc, belt, smooth
_SK = None
def unroll(co):
    global _SK
    if _SK is None: _SK = skin_distance()
    xs, path, end, arc, belt, smooth = _SK
    out = np.zeros(len(co)); fi = np.clip((co[:, 0] - xs[0]) / .02, 0, len(xs) - 1.001); i0 = fi.astype(int); t = fi - i0
    def at(i, sel):
        q = path[i, :end[i] + 1, 1:]; pt = np.stack([np.abs(co[sel, 1]), co[sel, 2]], 1); k = np.argmin(((pt[:, None] - q[None]) ** 2).sum(2), 1)
        a, b = q[np.maximum(k - 1, 0)], q[np.minimum(k + 1, len(q) - 1)]; t = b - a; ln = np.linalg.norm(t, axis=1) + 1e-9      # slide along the curve, so the paint has no steps
        return arc[k] + np.clip(((pt - q[k]) * t).sum(1) / ln, -.006, .006) - belt[i] + smooth[i]
    for i in range(len(xs) - 1):
        sel = np.where(i0 == i)[0]
        if len(sel): out[sel] = (1 - t[sel]) * at(i, sel) + t[sel] * at(i + 1, sel)
    return (co[:, 0] - X0) / LEN, .5 + np.where(co[:, 1] < 0, -1, 1) * squash(out) / GIRTH
_ZT = {}
def ztop(x):
    k = round(float(x), 3)
    if k not in _ZT: _ZT[k] = float(z_top(k))
    return _ZT[k]
def unroll_fin(co):
    d = DMAX - .012 - np.array([max(0, c[2] - ztop(c[0])) for c in co])
    return (co[:, 0] - X0) / LEN, .5 + np.where(co[:, 1] < 0, -1, 1) * d / GIRTH

# ------------------------------------------------------------------ the trim sheet: every painted part that is not the body
# name: (x, y, w, h) in pixels of a 2048 sheet, then what that box covers in metres
SHEET = 2048
RECT = {
    "rwepR": (0, 0, 640, 680), "rwepL": (640, 0, 640, 680), "fwepR": (1280, 0, 576, 320), "fwepL": (1280, 320, 576, 320), "helmet": (1280, 640, 640, 320),
    "rwF": (0, 680, 1160, 256), "rwB": (0, 936, 1160, 256), "fw": (0, 1192, 960, 576), "boardR": (960, 1192, 568, 304), "boardL": (960, 1496, 568, 304),
    "ring": (1536, 960, 512, 512), "halo": (0, 1808, 1840, 168), "mirror": (1536, 1472, 440, 144), "plain": (1536, 1624, 160, 160), "dark": (1720, 1624, 160, 160),
}
BOX = {  # x0, x1, then top, bottom (z, or x for the wings seen from above)
    "rwep": (-2.462, -1.838, .938, .290), "fwep": (2.050, 2.726, .420, .106), "board": (.346, 1.018, .452, .112),
    "rwF": (-.580, .580, -2.340, -1.866), "rwB": (-.580, .580, -2.340, -1.866), "fw": (-.690, .690, 2.180, 2.940), "ring": (-.2375, .2375, .2375, -.2375), "mirror": (.470, .686, .768, .697),
}
def cell(name, u, v):
    x, y, w, h = RECT[name]; return (x + w * min(1, max(0, u))) / SHEET, 1 - (y + h * min(1, max(0, v))) / SHEET
def trim_uv(ob):
    me = ob.data; lay = (me.uv_layers.get("UVMap") or me.uv_layers.new(name="UVMap")).data; nm = ob.name.split(".")[0]
    me.calc_loop_triangles() if False else None
    if nm == "halo":
        k = [spline(range(8), [p[i] for p in HALO]) for i in range(3)]; half = [tuple(float(c(t)) for c in k) for t in np.linspace(0, 7, 90)]
        C = np.array([(x, -y, z) for x, y, z in half] + half[::-1][1:]); L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(C, axis=0), axis=1))]); T_ = np.gradient(C, axis=0); T_ /= np.linalg.norm(T_, axis=1, keepdims=True)
        sd = np.cross(T_, (0, 0, 1)); sd /= np.linalg.norm(sd, axis=1, keepdims=True); up = np.cross(sd, T_); global HALO_LEN; HALO_LEN = float(L[-1])
        vv = []
        for v in me.vertices:
            p = np.array(v.co); i = int(np.argmin(((C - p) ** 2).sum(1))); d = p - C[i]; vv.append(((L[i] + d @ T_[i]) / L[-1], math.atan2(d @ up[i], d @ sd[i]) / (2 * math.pi)))
        for f in me.polygons:
            a = [vv[me.loops[l].vertex_index] for l in f.loop_indices]; wrap = max(q[1] for q in a) - min(q[1] for q in a) > .5
            for l, (u, w) in zip(f.loop_indices, a): lay[l].uv = cell("halo", u, .5 - (w + 1 if wrap and w < 0 else w))
        return
    for f in me.polygons:
        n = f.normal
        a = [ob.data.vertices[me.loops[l].vertex_index].co for l in f.loop_indices]
        if nm.startswith("helmet"):
            az = [math.atan2(p.y, p.x - .200) / (2 * math.pi) for p in a]; wrap = max(az) - min(az) > .5; mid = f.center.y
            for l, p, z in zip(f.loop_indices, a, az):
                if wrap and z * mid < 0: z += math.copysign(1, mid)
                el = math.degrees(math.atan2(p.z - .728, math.hypot(p.x - .2, p.y))); lay[l].uv = cell("helmet", .5 + z, (90 - el) / 150)
            continue
        for l, p in zip(f.loop_indices, a):
            if nm in ("rw_end", "fw_end", "board"):
                b = {"rw_end": "rwep", "fw_end": "fwep", "board": "board"}[nm]; x0, x1, z1, z0 = BOX[b]; u = (p.x - x0) / (x1 - x0); v = (z1 - p.z) / (z1 - z0)
                lay[l].uv = cell(b + "R", u, v) if n.y < 0 else cell(b + "L", 1 - u, v)
            elif nm.startswith("rw_"):
                top = n.z + .4 * n.x > 0; b = "rwF" if top else "rwB"; y0, y1, x0, x1 = BOX[b]; u = (p.y - y0) / (y1 - y0); lay[l].uv = cell(b, u if top else 1 - u, (p.x - x0) / (x1 - x0))
            elif nm.startswith("fw_"):
                y0, y1, x0, x1 = BOX["fw"]; lay[l].uv = cell("fw", (p.y - y0) / (y1 - y0), (p.x - x0) / (x1 - x0)) if n.z > 0 else cell("dark", .5, .5)
            elif nm.startswith(("dish", "cover")):
                s = 1 if nm.endswith("R") else -1; lay[l].uv = cell("ring", .5 + s * p.x / .475, .5 - p.z / .475)
            elif nm.startswith("mirrors"):
                y0, y1, z1, z0 = BOX["mirror"]; u = (abs(p.y) - y0) / (y1 - y0); lay[l].uv = cell("mirror", u if p.y > 0 else 1 - u, (z1 - p.z) / (z1 - z0))
            else: lay[l].uv = cell("plain", .5, .5)

KIT = ["carbon", "black", "rim", "rimdark", "metal", "titan", "seat", "suit", "glove", "belt", "wood", "caliper", "nut", "glass", "red", "green", "blue", "yellow", "white"]
def weave(c):   # metres, so the cloth is the same size everywhere
    return c[:, 0], c[:, 1] + c[:, 2]
for o in list(COL.objects):
    if o.type != "MESH": continue
    mn = o.data.materials[0].name if o.data.materials else ""; nm = o.name.split(".")[0]
    if mn == "paint": set_uv(o, unroll_fin if nm == "fin" else unroll)
    elif mn in ("trim", "halo", "cover"): trim_uv(o)
    elif mn == "rubber": s = 1 if o.name.endswith("R") else -1; set_uv(o, lambda c, s=s: (.5 + s * c[:, 0] / .74, c[:, 2] / .74 + .5))
    elif mn == "kit": k = (KIT.index(o["kit"]) + .5) / 32; set_uv(o, lambda c, k=k: (np.full(len(c), k), np.full(len(c), .5)))
    elif mn == "screen": set_uv(o, lambda c: (.5 - c[:, 1] / .092, .5 + (c[:, 2] - .612) / .052))
    else: set_uv(o, weave)

def write_skin(path):
    """What the livery painter needs to work from a side view: how far round the body each (x, height) lies."""
    import json
    xs, pth, end, arc, belt, smooth = _SK; sx = np.arange(-1.66, 2.941, .04); sz = np.arange(.05, 1.051, .025); rows, tops = [], []
    for x in sx:
        i = int(np.clip(round((x - xs[0]) / .02), 0, len(xs) - 1)); q = pth[i, :end[i] + 1]; d = squash(arc[:end[i] + 1] - belt[i] + smooth[i]); row = []
        for z in sz:
            hit = [(q[k, 1], d[k] + (d[k + 1] - d[k]) * (q[k, 2] - z) / max(1e-6, q[k, 2] - q[k + 1, 2])) for k in range(len(q) - 1) if q[k, 2] >= z > q[k + 1, 2]]
            row.append(round(1000 * (max(hit)[1] if hit else (0 if z > q[0, 2] else d[-1]))))
        rows.append(row); tops.append(round(1000 * float(q[0, 2])))
    ft = [round(1000 * float(FIN(x))) for x in sx]
    s = "// Written by scripts/blender/finish.py (npm run car). Do not edit.\n"
    s += f"export const X0 = {X0}, LEN = {LEN}, GIRTH = {GIRTH}, SHEET = {SHEET}, HALO_LEN = {HALO_LEN:.3f};\n"
    s += f"/** distance round the skin (mm) at x = -1.66 + 0.04 i, height 0.05 + 0.025 j */\nexport const ROUND: number[][] = {json.dumps(rows, separators=(',', ':'))};\n"
    s += f"/** height of the spine, and of the shark fin above it (mm) */\nexport const SPINE = {json.dumps(tops, separators=(',', ':'))};\nexport const FIN = {json.dumps(ft, separators=(',', ':'))};\n"
    s += f"/** boxes on the trim sheet, in pixels */\nexport const RECT = {json.dumps(RECT)} as const;\n/** what each box covers, in metres */\nexport const BOX = {json.dumps(BOX)} as const;\nexport const KIT = {json.dumps(KIT)};\n"
    open(path, "w").write(s)

if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    cam = studio()
    for v in arg("--views", "hero,side").split(","):
        yaw, pitch, d, tg, lens = VIEWS[v]
        a, b = math.radians(yaw), math.radians(pitch); tg = Vector(tg)
        cam.location = tg + Vector((math.cos(a) * math.cos(b), math.sin(a) * math.cos(b), math.sin(b))) * d
        cam.rotation_euler = (tg - cam.location).to_track_quat("-Z", "Y").to_euler(); cam.data.lens = lens
        scene.render.filepath = os.path.join(PREVIEW, v + ".png"); bpy.ops.render.render(write_still=True)
    print("[preview] done")


# ------------------------------------------------------------------ bake + export
def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = name; o.data.name = name
    return o

def tris(o): return sum(len(p.vertices) - 2 for p in o.data.polygons)

def bake_ao(objs, dist, samples=96):
    scene.render.engine = "CYCLES"; scene.cycles.samples = samples
    for o in objs:
        a = o.data.color_attributes.get("AO") or o.data.color_attributes.new("AO", "FLOAT_COLOR", "POINT")
        o.data.color_attributes.active_color = a; o.data.color_attributes.render_color_index = 0
        bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
        bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")

def gpu():
    scene.render.engine = "CYCLES"
    p = bpy.context.preferences.addons["cycles"].preferences; p.compute_device_type = "METAL"; p.get_devices_for_type("METAL")
    for d in p.devices: d.use = d.type == "METAL"
    scene.cycles.device = "GPU"
    w = scene.world or bpy.data.worlds.new("w"); scene.world = w; w.light_settings.distance = .9

if GLB:
    gpu()
    meshes = [o for o in COL.objects if o.type == "MESH"]
    covers = [o for o in meshes if o.name.startswith("cover")]; meshes = [o for o in meshes if o not in covers]
    wheel_parts = {t: [o for o in meshes if o.parent and o.parent.name == f"wheel_{t}"] for t in ("FL", "FR", "RL", "RR")}
    inw = {o for v in wheel_parts.values() for o in v}
    aeroF = [o for o in meshes if o.name in ("fw_flap1", "fw_flap2") or o.name.startswith("fwsepb")]
    aeroR = [o for o in meshes if o.name in ("rw_flap1", "rw_flap2") or o.name.startswith("rwhang")]
    rest = [o for o in meshes if o not in inw and o not in aeroF and o not in aeroR]
    # ---- the miniature: the same sculpt cut down to a few thousand triangles, for a full grid on the circuit model
    def mini(names, mat, n, name):
        cps = []
        for o in meshes:
            if o.name.split(".")[0] in names or any(o.name.startswith(k) for k in names if k.endswith("*") and o.name.startswith(k[:-1])):
                c = o.copy(); c.data = o.data.copy(); COL.objects.link(c); cps.append(c)
        for c in cps:
            k = tris(c)
        j = join(cps, name)
        j.data.materials.clear(); j.data.materials.append(MATS[mat]); j.data.polygons.foreach_set("material_index", [0] * len(j.data.polygons))
        md = j.modifiers.new("d", "DECIMATE"); md.ratio = min(1, n / tris(j)); apply(j); j.data.materials.clear(); j.data.materials.append(MATS[mat])
        soft(j, 50); return j
    minis = [mini(["body", "fin"], "paint", 1700, "m_body"), mini(["fw_main", "fw_flap1", "fw_flap2", "fw_end", "rw_main", "rw_flap1", "rw_flap2", "rw_end"], "flap", 1100, "m_wing"),
             mini(["floor", "halo", "halo_leg", "fw_foot", "board", "rw_neck", "f_ut", "f_lt", "r_ut", "r_lt", "liner"], "carbon", 1100, "m_dark"), mini(["helmet"], "helmet", 160, "m_helmet")]
    ws = []
    for x, y, R, W in ((XF, YF, RF, WF), (XF, -YF, RF, WF), (XR, YR, RR, WR), (XR, -YR, RR, WR)):
        h = W / 2
        V, Fc = lathe([(0, -h * .9), (R - .05, -h), (R, -h * .75), (R, h * .75), (R - .05, h), (0, h * .9)], 18, closed=False)
        w = add("w", V, Fc, "rubber", True, 40); w.data.transform(Matrix.Translation((x, y, R))); ws.append(w)
    minis.append(join(ws, "m_tyres"))
    print("[mini] tris", {o.name: tris(o) for o in minis})
    bpy.ops.object.select_all(action="DESELECT")
    for o in minis: o.select_set(True)
    MINI = GLB.replace(".glb", "-mini.glb")
    bpy.ops.export_scene.gltf(filepath=MINI, export_format="GLB", use_selection=True, export_yup=True, export_texcoords=False, export_animations=False,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7, export_draco_position_quantization=12, export_draco_normal_quantization=8)
    print("[mini]", os.path.getsize(MINI) // 1024, "KB")
    for o in minis: bpy.data.objects.remove(o)
    # ground first: it catches the soft contact shadow of the whole car
    me = bpy.data.meshes.new("ground"); me.from_pydata([(-3.2, -1.6, 0), (3.2, -1.6, 0), (3.2, 1.6, 0), (-3.2, 1.6, 0)], [], [(0, 1, 2, 3)])
    g = bpy.data.objects.new("ground", me); COL.objects.link(g); g.data.uv_layers.new(name="UVMap")
    for l, uv in zip(range(4), ((0, 0), (1, 0), (1, 1), (0, 1))): g.data.uv_layers[0].data[l].uv = uv
    car = join(rest, "car"); aF = join(aeroF, "aeroF"); aR = join(aeroR, "aeroR")
    for o, piv in ((aF, (2.52, 0, .185)), (aR, (-2.27, 0, .905))):
        o.data.transform(Matrix.Translation([-c for c in piv])); o.location = piv
    wheels_j = [join(wheel_parts[t], f"tyre_{t}") for t in wheel_parts]
    # shadow image
    img = bpy.data.images.new("shadow", 1024, 512, float_buffer=False); m = bpy.data.materials.new("gm"); m.use_nodes = True
    n = m.node_tree.nodes.new("ShaderNodeTexImage"); n.image = img; m.node_tree.nodes.active = n; g.data.materials.append(m)
    bpy.ops.object.select_all(action="DESELECT"); g.select_set(True); bpy.context.view_layer.objects.active = g
    scene.cycles.samples = 256; scene.world.light_settings.distance = 1.6
    bpy.ops.object.bake(type="AO", target="IMAGE_TEXTURES", margin=0)
    img.filepath_raw = os.path.join(os.path.dirname(GLB), "shadow.png"); img.file_format = "PNG"; img.save()
    scene.world.light_settings.distance = .42
    for o in covers: o.hide_render = True                       # or the spokes behind them would be baked black
    bake_ao([car, aF, aR] + wheels_j, .7)
    for o in covers: o.hide_render = False
    bake_ao(covers, .7)
    bpy.data.objects.remove(g)
    for o in [car, aF, aR] + wheels_j + covers: o.data.validate()
    # hubs keep their own transform so a wheel can spin and come off
    print("[export] tris:", {o.name: tris(o) for o in [car, aF, aR] + wheels_j + covers})
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(filepath=GLB, export_format="GLB", use_selection=True, export_yup=True, export_apply=True, export_normals=True, export_texcoords=True,
        export_vertex_color="ACTIVE", export_materials="EXPORT", export_animations=False,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7, export_draco_position_quantization=14, export_draco_normal_quantization=10, export_draco_texcoord_quantization=12, export_draco_color_quantization=8)
    print("[export]", GLB, os.path.getsize(GLB) // 1024, "KB")
    write_skin(arg("--skin", os.path.join(os.path.dirname(os.path.abspath(sys.argv[sys.argv.index("--python") + 1])), "../../src/client/three/skin.data.ts")))
