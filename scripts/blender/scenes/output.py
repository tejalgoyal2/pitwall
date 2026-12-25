# run by each place once its scene is built: a quick look, or the real thing (light baked to textures, a painted distance, geometry)
s = P.sc; s.view_settings.view_transform = "AgX"; s.view_settings.look = "AgX - Medium High Contrast"; s.view_settings.exposure = globals().get("EXPO", 0); n = P.name.lower(); os.makedirs(OUT, exist_ok=True)
if MODE == "preview" and "SHOTS" in globals():
    for k, a in SHOTS.items(): (not os.environ.get("ONLY") or k == os.environ["ONLY"]) and P.shot(f"{OUT}/{n}_{k}.jpg", *a[:2], fov=a[2], samples=int(40 * QUAL))
elif MODE == "preview":
    bpy.ops.mesh.primitive_cube_add(size=1, location=P.P(-10, .5, L["line"])); c = bpy.context.object; c.scale = (5.2, 1.9, .8)
    q = int(40 * QUAL); P.ask(f"{OUT}/{n}_ask.jpg", q, **globals().get("ASK", {}))
    B, bz = L["box"], P.pitz(L["box"]); c.location = P.P(B, .5, bz); P.shot(f"{OUT}/{n}_pit.jpg", (B + 7.85, 3.27, bz - 7.6), (B, .75, bz), 34, samples=q, shift=(-.17 * 1440 / 810, .06))
    X = 128; P.shot(f"{OUT}/{n}_stay.jpg", (X + 9, 1.6, L["line"] - 5.4), (X, .55, L["line"]), 33, samples=q, shift=(-.17 * 1440 / 810, .1))
else:
    import subprocess
    K = globals().get("RANGE", 2.4); SAMP = int(700 * QUAL)
    def save(px, name, k=K, q=84):
        """linear light → a small web image, square-root-ish so shadows keep their steps"""
        a = np.clip(px / k, 0, 1); a = np.where(a <= .0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - .055); h, w = a.shape[:2]
        a = np.clip(a + (np.random.default_rng(1).random(a.shape) - .5) / 255, 0, 1); im = bpy.data.images.new("o", w, h, alpha=False); im.colorspace_settings.name = "Non-Color"; im.pixels.foreach_set(np.dstack([a, np.ones((h, w))]).astype(np.float32).ravel()); im.filepath_raw = f"{OUT}/{name}.png"; im.file_format = "PNG"; im.save(); subprocess.run(["cwebp", "-quiet", "-m", "6", "-q", str(q), f"{OUT}/{name}.png", "-o", f"{OUT}/{name}.webp"], check=True); print("BAKE", name, w, h, os.path.getsize(f"{OUT}/{name}.webp") // 1024, "KB", "max", float(px.max()), "p99", float(np.percentile(px, 99)))
    for m in bpy.data.materials:
        b = m.node_tree.nodes.get("Principled BSDF") if m.node_tree else None
        if b and m.name in P.mats: b.inputs["Metallic"].default_value = 0
    s.cycles.samples = SAMP; s.cycles.use_adaptive_sampling = False; s.render.bake.use_clear = True; s.render.bake.margin = 3; s.render.bake.margin_type = "EXTEND"; s.render.bake.use_pass_direct = True; s.render.bake.use_pass_indirect = True; s.render.bake.use_pass_color = False
    def bake(ob, w, h):
        img = bpy.data.images.new("bake", w, h, float_buffer=True, alpha=False)
        for m in ob.data.materials: nt = m.node_tree; t = nt.nodes.get("BK") or nt.nodes.new("ShaderNodeTexImage"); t.name = "BK"; t.image = img; nt.nodes.active = t
        for o in bpy.context.selected_objects: o.select_set(False)
        ob.select_set(True); bpy.context.view_layer.objects.active = ob; bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}); a = np.empty(w * h * 4, np.float32); img.pixels.foreach_get(a); return a.reshape(h, w, 4)[..., :3]
    def denoise(a):
        """Intel's denoiser only runs on renders, so: show the baked light on a plane, photograph it, and let it clean the photograph"""
        h, w = a.shape[:2]; m0 = float(a.max()) or 1; sc = bpy.data.scenes.new("dn"); sc.render.engine = "CYCLES"; sc.cycles.device = "GPU"; sc.cycles.samples = 1; sc.cycles.use_denoising = True; sc.cycles.denoiser = "OPENIMAGEDENOISE"; sc.cycles.filter_width = .01; sc.view_settings.view_transform = "Raw"; sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100; sc.render.image_settings.file_format = "OPEN_EXR"; sc.render.image_settings.color_depth = "32"
        im = bpy.data.images.new("dnsrc", w, h, float_buffer=True, alpha=False); im.colorspace_settings.name = "Non-Color"; im.pixels.foreach_set(np.dstack([a, np.ones((h, w))]).astype(np.float32).ravel()); im.update(); im.pack()
        me = bpy.data.meshes.new("dn"); r = w / h; me.from_pydata([(-r / 2, -.5, 0), (r / 2, -.5, 0), (r / 2, .5, 0), (-r / 2, .5, 0)], [], [[0, 1, 2, 3]]); uv = me.uv_layers.new(name="u"); [setattr(uv.data[i], "uv", c) for i, c in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)])]; m = bpy.data.materials.new("dn"); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); t = nt.nodes.new("ShaderNodeTexImage"); t.image = im; t.interpolation = "Closest"; e = nt.nodes.new("ShaderNodeEmission"); o = nt.nodes.new("ShaderNodeOutputMaterial"); nt.links.new(t.outputs[0], e.inputs[0]); nt.links.new(e.outputs[0], o.inputs[0]); me.materials.append(m); sc.collection.objects.link(bpy.data.objects.new("dn", me))
        c = bpy.data.cameras.new("dn"); c.type = "ORTHO"; c.sensor_fit = "VERTICAL"; c.ortho_scale = 1; co = bpy.data.objects.new("dnc", c); co.location = (0, 0, 2); sc.collection.objects.link(co); sc.camera = co; sc.render.filepath = f"{OUT}/_dn.exr"; bpy.ops.render.render(write_still=True, scene="dn"); q = bpy.data.images.load(f"{OUT}/_dn.exr"); b = np.empty(w * h * 4, np.float32); q.pixels.foreach_get(b); bpy.data.scenes.remove(sc); b = b.reshape(h, w, 4)[..., :3]; print("BAKE denoised", float(np.abs(b - a).mean() / (a.mean() + 1e-6)), float(b.mean() / a.mean())); return b
    # the ground: two flat maps seen from above, a fine one where the cameras are
    info = {}
    for tag, (x0, x1, z0, z1), (w, h), y in (("far", (-200, 520, -130, 110), (1536, 512), .0), ("near", globals().get("NEAR", (-42, 118, -24, 36)), globals().get("NEARPX", (2560, 960)), .036)):
        me = bpy.data.meshes.new(tag); me.from_pydata([P.P(x0, y, z1), P.P(x1, y, z1), P.P(x1, y, z0), P.P(x0, y, z0)], [], [[0, 1, 2, 3] if P.S > 0 else [3, 2, 1, 0]]); uv = me.uv_layers.new(name="lm"); q = [(0, 1), (1, 1), (1, 0), (0, 0)]
        for i, c in enumerate(q if P.S > 0 else q[::-1]): uv.data[i].uv = c
        ob = bpy.data.objects.new("g" + tag, me); m = bpy.data.materials.new("g" + tag); m.use_nodes = True; m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*((.12, .12, .115) if tag == "near" else globals().get("FARGROUND", (.13, .14, .08))), 1); me.materials.append(m); s.collection.objects.link(ob); info[tag] = [x0, x1, z0, z1]
        if tag == "near": s.render.bake.margin = 0
        if tag == "far": O["ground"].hide_render = True
        save(denoise(bake(ob, w, h)), f"{n}_{tag}")
        s.render.bake.margin = 3
    # everything that stands up: every face gets its own little rectangle in one of two maps
    def charts(names, size, dens):
        obs = [O[k] for k in names if k in O]
        for o in bpy.context.selected_objects: o.select_set(False)
        for o in obs: o.select_set(True)
        bpy.context.view_layer.objects.active = obs[0]; bpy.ops.object.join() if len(obs) > 1 else None; ob = obs[0]; me = ob.data; V = np.array([v.co[:] for v in me.vertices]); polys = [list(p.vertices) for p in me.polygons]; st = [p.loop_start for p in me.polygons]; uv = me.uv_layers.new(name="lm"); U = np.zeros((len(me.loops), 2), np.float32)
        loc = []
        for f in polys:
            q = V[f]; e = q[1] - q[0]; e = e / (np.linalg.norm(e) + 1e-9); nn = np.zeros(3)
            for i in range(len(q)): nn += np.cross(q[i], q[(i + 1) % len(q)])
            nn /= np.linalg.norm(nn) + 1e-9; t = np.cross(nn, e); r = np.stack([(q - q[0]) @ e, (q - q[0]) @ t], 1); r -= r.min(0); loc.append(r)
        ext = np.array([r.max(0) for r in loc])
        while True:
            wh = np.clip(np.ceil(ext * dens), 2, size - 4).astype(int) + 2; order = np.argsort(-wh[:, 1]); X = Y = H = 0; pos = np.zeros((len(polys), 2), int); ok = True
            for i in order:
                w, h = wh[i]
                if X + w > size: X = 0; Y += H; H = 0
                if Y + h > size: ok = False; break
                pos[i] = (X, Y); X += w; H = max(H, h)
            if ok: break
            dens *= .94
        for i, r in enumerate(loc): w, h = wh[i] - 2; c = (r / np.maximum(ext[i], 1e-6)) * (np.array([w, h]) - 1) + .5 + 1 + pos[i]; U[st[i]:st[i] + len(r)] = c / size
        uv.data.foreach_set("uv", U.ravel()); me.uv_layers.active = uv; uv.active_render = False; me.uv_layers["UVMap"].active_render = True; print("BAKE charts", names, len(polys), "faces at", round(dens, 1), "px/m, full to", round((Y + H) / size, 2)); return ob
    a = charts(["near", "floor", "boards"], 2048, 14); save(denoise(bake(a, 2048, 2048)), f"{n}_lm0"); b = charts(["stand", "far"], 1536, 8) if "stand" in O or "far" in O else None; b and save(denoise(bake(b, 1536, 1536)), f"{n}_lm1")
    # the distance, painted once: sky, woods, city
    for o in list(O.values()) + [bpy.data.objects.get("gnear")]:
        try: o.hide_render = True
        except (ReferenceError, AttributeError): pass
    for o in s.objects:
        if o.get("far") == 0: o.hide_render = True
    ex, ey, ez = globals().get("EYE", (45, 3, 0)); c = bpy.data.cameras.new("pano"); o = bpy.data.objects.new("pano", c); s.collection.objects.link(o); o.location = P.P(ex, ey, ez); o.rotation_euler = (math.pi / 2, 0, -math.pi / 2); c.type = "PANO"; c.panorama_type = "EQUIRECTANGULAR"; c.clip_end = 6000; s.camera = o
    top = globals().get("PLATETOP", 34); W = 6144; H = W // 2; s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = W, H, 100; s.render.use_border = True; s.render.use_crop_to_border = True; s.render.border_min_x, s.render.border_max_x = 0, 1; s.render.border_min_y, s.render.border_max_y = .5 - 3 / 180, .5 + top / 180
    s.cycles.samples = int(160 * QUAL); s.cycles.use_denoising = True; s.cycles.use_adaptive_sampling = True; s.view_settings.view_transform = "Raw"; s.view_settings.look = "None"; s.view_settings.exposure = 0; s.render.image_settings.file_format = "OPEN_EXR"; s.render.image_settings.color_depth = "16"; s.render.filepath = f"{OUT}/{n}_plate.exr"; bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(f"{OUT}/{n}_plate.exr"); w, h = im.size; a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); save(a.reshape(h, w, 4)[..., :3], f"{n}_plate", K, 80)
    # a small whole sky for reflections
    s.render.use_border = False; s.render.resolution_x, s.render.resolution_y = 1024, 512; s.cycles.samples = 64; s.render.filepath = f"{OUT}/{n}_sky.exr"; bpy.ops.render.render(write_still=True); im = bpy.data.images.load(f"{OUT}/{n}_sky.exr"); w, h = im.size; a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); save(a.reshape(h, w, 4)[..., :3], f"{n}_sky", K, 85)
    # geometry
    for o in bpy.context.selected_objects: o.select_set(False)
    for nm, o in (("ceil", O.get("ceil")), ("ground", O["ground"]), ("s0", a_ := bpy.data.objects["near"] if "near" in bpy.data.objects else None), ("s1", bpy.data.objects["stand"] if "stand" in bpy.data.objects else None), ("light", O.get("light")), ("fence", O.get("fence"))):
        if o: o.name = nm; o.hide_render = False; o.hide_set(False); o.select_set(True)
    for m in P.mats.values():
        for nd in [q for q in m.node_tree.nodes if q.type in ("TEX_IMAGE",)]: m.node_tree.nodes.remove(nd)
    for nm in [q for q in ("s0", "s1") if q in bpy.data.objects]: bpy.data.objects[nm].data.uv_layers["UVMap"].active_render = True
    bpy.ops.export_scene.gltf(filepath=f"{OUT}/{n}.glb", use_selection=True, export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=8, export_draco_position_quantization=15, export_draco_normal_quantization=8, export_draco_texcoord_quantization=14, export_materials="EXPORT", export_image_format="NONE", export_yup=True, export_normals=True)
    json.dump({"range": K, "ground": info, "cards": [[round(q, 2) for q in c] for c in globals().get("cards", [])], "eye": [ex, ey, ez], "top": top}, open(f"{OUT}/{n}.json", "w"), separators=(",", ":")); print("BAKE glb", os.path.getsize(f"{OUT}/{n}.glb") // 1024, "KB")
