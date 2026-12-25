# Quick look at meshes while building: Workbench, a few angles on one sheet.
import bpy, math, os
from mathutils import Vector
def mesh(name, V, F, color=(.7, .7, .7), smooth=True):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(map(float, p)) for p in V], [], [tuple(map(int, f)) for f in F]); ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    if smooth: me.shade_smooth()
    m = bpy.data.materials.new(name); m.diffuse_color = (*color, 1); me.materials.append(m); return ob
def shot(path, views, target=(0, 0, .95), dist=6, lens=85, res=(700, 1000), cavity=True, wire=False):
    sc = bpy.context.scene; sc.render.engine = "BLENDER_WORKBENCH"; sc.render.resolution_x, sc.render.resolution_y = res; sc.display.shading.light = "STUDIO"; sc.display.shading.color_type = "MATERIAL"; sc.display.shading.show_cavity = cavity; sc.display.shading.show_shadows = False; sc.display.render_aa = "8"
    cam = bpy.data.objects.get("vcam") or bpy.data.objects.new("vcam", bpy.data.cameras.new("vcam"))
    if cam.name not in sc.collection.objects: sc.collection.objects.link(cam)
    sc.camera = cam; cam.data.lens = lens; out = []
    for i, (yaw, pitch) in enumerate(views):
        a, b = math.radians(yaw), math.radians(pitch); t = Vector(target); cam.location = t + Vector((math.sin(a) * math.cos(b), -math.cos(a) * math.cos(b), math.sin(b))) * dist; cam.rotation_euler = (t - cam.location).to_track_quat("-Z", "Y").to_euler()
        sc.render.filepath = f"{path}_{i}.png"; bpy.ops.render.render(write_still=True); out.append(sc.render.filepath)
    import numpy as np
    ims = []
    for p in out:
        im = bpy.data.images.load(p); a = np.array(im.pixels[:], "f4").reshape(im.size[1], im.size[0], 4); ims.append(a); bpy.data.images.remove(im); os.remove(p)
    S = np.concatenate(ims, 1); im = bpy.data.images.new("sheet", S.shape[1], S.shape[0]); im.pixels = S.reshape(-1); im.filepath_raw = path + ".png"; im.file_format = "PNG"; im.save()
