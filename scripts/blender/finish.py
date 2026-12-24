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

X0, LEN, GIRTH = -2.40, 5.20, 2.80     # shared with src/client/three/livery.ts
BELT = spline([2.66, 2.05, 1.70, 1.20, .70, .30, -.10, -.55, -1.0, -1.5, -2.1], [.205, .295, .350, .420, .470, .480, .455, .375, .285, .215, .250])
def skin_distance():
    """Walk the uncut skin of every cross-section and record distance along the surface.

    Measured from a smooth belt line rather than from the spine, because the spine jumps at the
    airbox; a smoothed spine-to-belt length then turns it back into 'distance down from the top'.
    """
    S, f = PAINT_FIELD
    xs = np.arange(-2.10, 2.66, .02); n = len(xs); ds = .006
    def nrm(P):
        g = S.grad(f, P); g = np.stack([np.zeros(n), g[:, 1], g[:, 2]], 1); return g, np.linalg.norm(g, axis=1, keepdims=True) + 1e-6
    # start on the spine: highest crossing at y = 0
    z = np.linspace(1.04, .05, 400); P = np.zeros((n, 3)); P[:, 0] = xs
    vals = np.stack([S.sample(f, np.stack([xs, np.full(n, .004), np.full(n, q)], 1)) for q in z], 1)
    P[:, 2] = z[np.argmax(vals < 0, axis=1)]; P[:, 1] = .004
    path = [P.copy()]
    for _ in range(330):
        g, l = nrm(P); u = g / l
        P = P + ds * np.stack([np.zeros(n), u[:, 2], -u[:, 1]], 1)      # clockwise: out from the spine, then down
        for _ in range(2): g, l = nrm(P); P = P - np.clip(S.sample(f, P)[:, None] / l, -.004, .004) * g / l
        path.append(P.copy())
    path = np.stack(path, 1)                                            # slices x steps x 3
    end = np.argmax((path[:, 40:, 1] < .012), axis=1) + 40; end[end == 40] = path.shape[1] - 1
    arc = np.arange(path.shape[1]) * ds
    belt = np.array([arc[np.argmax(path[i, :, 2] < BELT(xs[i]))] for i in range(n)])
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
        q = path[i, :end[i] + 1]; d2 = (np.abs(co[sel, 1])[:, None] - q[None, :, 1]) ** 2 + (co[sel, 2][:, None] - q[None, :, 2]) ** 2
        return arc[np.argmin(d2, 1)] - belt[i] + smooth[i]
    for i in range(len(xs) - 1):
        sel = np.where(i0 == i)[0]
        if len(sel): out[sel] = (1 - t[sel]) * at(i, sel) + t[sel] * at(i + 1, sel)
    out = np.maximum(out, 0)
    return (co[:, 0] - X0) / LEN, .5 + np.where(co[:, 1] < 0, -1, 1) * np.minimum(out, GIRTH / 2) / GIRTH
for o in list(COL.objects):
    if o.type != "MESH": continue
    mn = o.data.materials[0].name if o.data.materials else ""
    if mn == "paint": set_uv(o, unroll)
    elif mn == "epR": set_uv(o, lambda c: ((c[:, 0] + 2.36) / .54, (c[:, 2] - .38) / .60))
    elif mn == "epF": set_uv(o, lambda c: ((c[:, 0] - 2.04) / .64, (c[:, 2] - .06) / .30))
    elif mn == "flapR": set_uv(o, lambda c: (c[:, 1] / 1.16 + .5, (c[:, 0] + 2.32) / .22))
    elif mn == "rubber": set_uv(o, lambda c: (c[:, 0] / .74 + .5, c[:, 2] / .74 + .5))
    elif mn == "helmet": set_uv(o, lambda c: ((c[:, 0] + .06) / .36, np.abs(c[:, 1]) + (c[:, 2] - .55) * 2.2))
    else: set_uv(o, lambda c: (c[:, 0] * 4, c[:, 1] * 4 + c[:, 2] * 4))
    if mn == "flapR":      # the rear wing is read from behind as well as from the front: mirror the lettering on its back
        me = o.data; lay = me.uv_layers["UVMap"].data
        for f in me.polygons:
            if f.normal.z < 0 or f.normal.x < -.55:
                for li in f.loop_indices: lay[li].uv.x = 1 - lay[li].uv.x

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
    wheel_parts = {t: [o for o in meshes if o.parent and o.parent.name == f"wheel_{t}"] for t in ("FL", "FR", "RL", "RR")}
    inw = {o for v in wheel_parts.values() for o in v}
    aeroF = [o for o in meshes if o.name in ("fw_flap1", "fw_flap2", "fw_flap3")]
    aeroR = [o for o in meshes if o.name in ("rw_flap1", "rw_flap2", "rw_act")]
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
    minis = [mini(["body"], "paint", 1700, "m_body"), mini(["fw_main", "fw_flap1", "fw_flap2", "fw_flap3", "fw_end", "rw_main", "rw_flap1", "rw_flap2", "rw_end"], "flap", 1100, "m_wing"),
             mini(["floor", "halo", "fw_foot", "board0", "board1", "board2", "rw_neck", "f_ut", "f_lt", "r_ut", "r_lt", "liner"], "carbon", 1100, "m_dark"), mini(["helmet"], "helmet", 160, "m_helmet")]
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
    for o, piv in ((aF, (2.33, 0, .19)), (aR, (-2.20, 0, .885))):
        o.data.transform(Matrix.Translation([-c for c in piv])); o.location = piv
    wheels_j = [join(wheel_parts[t], f"tyre_{t}") for t in wheel_parts]
    # shadow image
    img = bpy.data.images.new("shadow", 1024, 512, float_buffer=False); m = bpy.data.materials.new("gm"); m.use_nodes = True
    n = m.node_tree.nodes.new("ShaderNodeTexImage"); n.image = img; m.node_tree.nodes.active = n; g.data.materials.append(m)
    bpy.ops.object.select_all(action="DESELECT"); g.select_set(True); bpy.context.view_layer.objects.active = g
    scene.cycles.samples = 256; scene.world.light_settings.distance = 1.6
    bpy.ops.object.bake(type="AO", target="IMAGE_TEXTURES", margin=0)
    img.filepath_raw = os.path.join(os.path.dirname(GLB), "shadow.png"); img.file_format = "PNG"; img.save()
    scene.world.light_settings.distance = .7
    bake_ao([car, aF, aR] + wheels_j, .7)
    bpy.data.objects.remove(g)
    for o in [car, aF, aR] + wheels_j: o.data.validate()
    # hubs keep their own transform so a wheel can spin and come off
    print("[export] tris:", {o.name: tris(o) for o in [car, aF, aR] + wheels_j})
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(filepath=GLB, export_format="GLB", use_selection=True, export_yup=True, export_apply=True, export_normals=True, export_texcoords=True,
        export_vertex_color="ACTIVE", export_materials="EXPORT", export_animations=False,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7, export_draco_position_quantization=14, export_draco_normal_quantization=10, export_draco_texcoord_quantization=12, export_draco_color_quantization=8)
    print("[export]", GLB, os.path.getsize(GLB) // 1024, "KB")
