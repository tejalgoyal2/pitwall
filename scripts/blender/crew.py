# Two pit-crew figures sculpted the same way as the car: capsules blended with
# smooth minimums. One crouched at a wheel with a gun, one standing ready.
#   blender -b --factory-startup --python scripts/blender/crew.py -- public/models/crew.glb
# Frame: figure faces -Y (towards the car), feet on z = 0, metres.
import bpy, sys, os, math
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sculpt import Field, smin
OUT = sys.argv[sys.argv.index("--") + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
M = {k: bpy.data.materials.new(k) for k in ("suit", "helmet", "dark")}

class Full(Field):
    """The same field without the mirror plane, for poses that aren't symmetrical."""
    def __init__(self, x, y, z, vox):
        super().__init__(x, y[1] - y[0], z, vox); self.y = np.arange(y[0], y[1], vox, dtype=np.float32); self.Y = self.y[None, :, None]; self.shape = (len(self.x), len(self.y), len(self.z))
    def sample(self, f, P):
        Q = P.copy(); v = self.vox; idx = [np.clip((Q[:, a] - s[0]) / v, 0, n - 1.001) for a, s, n in zip(range(3), (self.x, self.y, self.z), self.shape)]
        i, j, k = (q.astype(int) for q in idx); a, b, c = idx[0] - i, idx[1] - j, idx[2] - k; out = 0
        for di in (0, 1):
            for dj in (0, 1):
                for dk in (0, 1): out = out + (a if di else 1 - a) * (b if dj else 1 - b) * (c if dk else 1 - c) * f[i + di, j + dj, k + dk]
        return out
    def mesh2(self, f, name, tris):
        import openvdb as vdb
        g = vdb.FloatGrid(3.0); g.copyFromArray(np.clip(f / self.vox, -3, 3).astype(np.float32)); P, T, Q = g.convertToPolygons(isovalue=0.0, adaptivity=0.0)
        P = P * self.vox + np.array([self.x[0], self.y[0], self.z[0]]); me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(p) for p in P], [], [tuple(int(i) for i in q) for q in Q] + [tuple(int(i) for i in t) for t in T]); ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
        n = len(Q) * 2 + len(T); mod = ob.modifiers.new("d", "DECIMATE"); mod.ratio = min(1, tris / n); me2 = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get())); ob.modifiers.clear(); ob.data = me2; me2.shade_smooth(); return ob

S = Full((-.55, .55), (-.75, .55), (-.02, 1.95), .012)
def limbs(parts, k=.045):
    f = S.full()
    for a, b, ra, rb in parts: f = smin(f, S.capsule(a, b, ra, rb), k)
    return f
def figure(name, body, boots, head, gun=None):
    shell = smin(S.ellipsoid(head, (.135, .16, .155), 2.2), S.ellipsoid((head[0], head[1] - .05, head[2] - .08), (.10, .10, .075), 2.4), .04)
    visor = np.maximum(shell - .007, np.maximum(np.abs(S.Z - head[2] - .012) - .042, S.Y - head[1] + .03)).astype(np.float32)
    belt = np.maximum(limbs(body) - .006, np.maximum(np.abs(S.Z - body[0][0][2] - .10) - .022, 0 * S.X - 1)).astype(np.float32)
    for part, f, mat, n in (("visor", np.minimum(visor, belt), "dark", 420), ("suit", limbs(body), "suit", 1500), ("dark", limbs(boots + (gun or []), .02), "dark", 420), ("helmet", smin(S.ellipsoid(head, (.135, .16, .155), 2.2), S.ellipsoid((head[0], head[1] - .05, head[2] - .08), (.10, .10, .075), 2.4), .04), "helmet", 380)):
        o = S.mesh2(f, f"{name}_{part}", n); o.data.materials.append(M[mat])
        a = o.data.color_attributes.new("AO", "FLOAT_COLOR", "POINT"); co = np.zeros(len(o.data.vertices) * 3); o.data.vertices.foreach_get("co", co); z = co.reshape(-1, 3)[:, 2]
        c = np.clip(.62 + .38 * z / (1.0 if name == "crouch" else 1.5), 0, 1); a.data.foreach_set("color", np.stack([c, c, c, np.ones_like(c)], 1).reshape(-1)); o.data.color_attributes.render_color_index = 0
hip, chest = (0, .10, .47), (0, -.10, .86)
figure("crouch", [(hip, chest, .150, .165), ((-.13, .10, .46), (-.20, -.27, .50), .095, .075), ((-.20, -.27, .50), (-.19, -.12, .10), .072, .055), ((.13, .10, .46), (.21, -.20, .16), .095, .07), ((.21, -.20, .10), (.20, .20, .09), .068, .055),
    ((-.19, -.12, .93), (-.25, -.36, .72), .068, .055), ((-.25, -.36, .72), (-.07, -.56, .52), .054, .043), ((.19, -.12, .93), (.24, -.36, .74), .068, .055), ((.24, -.36, .74), (.08, -.54, .50), .054, .043), (chest, (0, -.15, 1.0), .11, .07)],
    [((-.19, -.24, .045), (-.19, -.05, .05), .045, .05), ((.20, .16, .06), (.20, .27, .05), .05, .042)], (0, -.20, 1.13), [((0, -.50, .50), (0, -.70, .44), .055, .045), ((0, -.50, .50), (0, -.46, .36), .035, .03)])
hip, chest = (0, .04, .95), (0, -.02, 1.36)
figure("stand", [(hip, chest, .140, .165), ((-.10, .04, .92), (-.15, -.04, .50), .092, .070), ((-.15, -.04, .50), (-.17, .03, .10), .068, .052), ((.10, .04, .92), (.16, -.02, .50), .092, .070), ((.16, -.02, .50), (.19, .05, .10), .068, .052),
    ((-.20, -.02, 1.42), (-.29, -.10, 1.16), .068, .055), ((-.29, -.10, 1.16), (-.17, -.34, 1.06), .053, .042), ((.20, -.02, 1.42), (.29, -.10, 1.16), .068, .055), ((.29, -.10, 1.16), (.17, -.34, 1.06), .053, .042), (chest, (0, -.03, 1.52), .11, .07)],
    [((-.17, -.08, .045), (-.17, .07, .05), .046, .05), ((.19, -.06, .045), (.19, .09, .05), .046, .05)], (0, -.05, 1.67))
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_yup=True, export_vertex_color="ACTIVE", export_texcoords=False, export_animations=False, export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7, export_draco_position_quantization=12, export_draco_normal_quantization=8)
print("[crew]", os.path.getsize(OUT) // 1024, "KB")
