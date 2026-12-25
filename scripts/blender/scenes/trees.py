"""Bakes real tree models (Poly Haven, CC0) into picture cards: colour with alpha, and normals, so a wood costs almost nothing.
   blender -b --factory-startup --python trees.py -- <folder with the glTFs> <out folder>"""
import bpy, sys, math, os, random
import numpy as np
from mathutils import Vector
SRC, OUT = sys.argv[sys.argv.index("--") + 1:][:2]
os.makedirs(OUT, exist_ok=True)
CELL = (640, 640)
SETS = [("tree_small_02", 2), ("jacaranda_tree", 2), ("island_tree_03", 2), ("palm", 2)]

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene; s.render.engine = "CYCLES"; s.cycles.samples = 48; s.cycles.use_denoising = False; s.render.film_transparent = True
    p = bpy.context.preferences.addons["cycles"].preferences; p.compute_device_type = "METAL"; p.get_devices()
    for d in p.devices: d.use = d.type == "METAL"
    s.cycles.device = "GPU"; s.view_settings.view_transform = "Standard"; s.render.image_settings.file_format = "PNG"; s.render.image_settings.color_mode = "RGBA"; s.render.image_settings.color_depth = "8"
    s.cycles.transparent_max_bounces = 32; s.cycles.max_bounces = 4
    w = bpy.data.worlds.new("w"); s.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes["Background"].inputs[1].default_value = 1.15
    s.render.resolution_x, s.render.resolution_y = CELL
    return s

meta = []
for name, turns in SETS:
    s = reset()
    if name == "palm": exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "palm.py")).read()); s.collection.objects.link(bpy.data.objects.new("palm", PALM))
    else: bpy.ops.import_scene.gltf(filepath=f"{SRC}/{name}/{name}.gltf")
    roots = [o for o in s.objects if o.type == "MESH"]
    # each file holds one or more separate trees: group meshes by where they stand
    groups = {}
    for o in roots:
        bb = [o.matrix_world @ Vector(c) for c in o.bound_box]; cx = sum(b.x for b in bb) / 8; cy = sum(b.y for b in bb) / 8
        k = next((k for k in groups if math.hypot(k[0] - cx, k[1] - cy) < 1.2), (cx, cy)); groups.setdefault(k, []).append(o)
    print(name, len(roots), "meshes", len(groups), "trees")
    for gi, (k, objs) in enumerate(list(groups.items())[:3]):
        for o in roots: o.hide_render = o not in objs
        P = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
        x0, x1 = min(p.x for p in P), max(p.x for p in P); y0, y1 = min(p.y for p in P), max(p.y for p in P); z0, z1 = min(p.z for p in P), max(p.z for p in P)
        H = z1 - z0; W = max(x1 - x0, y1 - y0); scale = max(H * 1.02, W * 1.02 * CELL[1] / CELL[0])
        for t in range(turns):
            cam = bpy.data.objects.new("c", bpy.data.cameras.new("c")); s.collection.objects.link(cam); s.camera = cam; cam.data.type = "ORTHO"; cam.data.ortho_scale = scale; cam.data.sensor_fit = "VERTICAL"; cam.data.clip_end = 500
            c = Vector(((x0 + x1) / 2, (y0 + y1) / 2, z0 + scale / 2)); a = t * math.pi / 2; d = Vector((math.cos(a), math.sin(a), 0)); cam.location = c + d * 60; cam.rotation_euler = (math.pi / 2, 0, a + math.pi / 2)
            tag = f"{name}_{gi}_{t}"; s.render.filepath = f"{OUT}/{tag}_rgb.png"; s.view_layers[0].material_override = None; s.cycles.samples = 48; bpy.ops.render.render(write_still=True)
            # normals as seen by the camera, through the same alpha
            for m in bpy.data.materials:
                if not m.use_nodes: continue
                nt = m.node_tree; out = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"), None); bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
                if not out or not bsdf: continue
                m["old"] = 1; g = nt.nodes.new("ShaderNodeNewGeometry"); vt = nt.nodes.new("ShaderNodeVectorTransform"); vt.vector_type = "NORMAL"; vt.convert_from = "WORLD"; vt.convert_to = "CAMERA"; nt.links.new(g.outputs["Normal"], vt.inputs[0])
                mad = nt.nodes.new("ShaderNodeVectorMath"); mad.operation = "MULTIPLY_ADD"; mad.inputs[1].default_value = (.5, .5, -.5); mad.inputs[2].default_value = (.5, .5, .5); nt.links.new(vt.outputs[0], mad.inputs[0])
                e = nt.nodes.new("ShaderNodeEmission"); nt.links.new(mad.outputs[0], e.inputs[0]); mix = nt.nodes.new("ShaderNodeMixShader"); tr = nt.nodes.new("ShaderNodeBsdfTransparent")
                al = bsdf.inputs["Alpha"]
                if al.is_linked: nt.links.new(al.links[0].from_socket, mix.inputs[0])
                else: mix.inputs[0].default_value = 1
                nt.links.new(tr.outputs[0], mix.inputs[1]); nt.links.new(e.outputs[0], mix.inputs[2]); m["src"] = out.inputs[0].links[0].from_node.name; nt.links.new(mix.outputs[0], out.inputs[0])
            s.view_settings.view_transform = "Raw"; s.cycles.samples = 16; s.render.filepath = f"{OUT}/{tag}_nor.png"; bpy.ops.render.render(write_still=True); s.view_settings.view_transform = "Standard"
            for m in bpy.data.materials:
                if "src" in m: nt = m.node_tree; out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"); nt.links.new(nt.nodes[m["src"]].outputs[0], out.inputs[0]); del m["src"]
            meta.append((tag, round(H, 2), round(scale, 2)))
print("META", meta)
