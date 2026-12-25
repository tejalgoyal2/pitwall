# Cutting the overalls into flat pieces the way a tailor would, and laying them out upright on one sheet,
# so logos and stripes can be painted on them as plain 2D drawings.
import bpy, heapq
import numpy as np

def edges(F):
    E = {}
    for i, f in enumerate(F):
        for a, b in zip(f, list(f[1:]) + [f[0]]): E.setdefault((min(a, b), max(a, b)), []).append(i)
    return E
def path(V, E, start, goal, cost):
    nb = {}
    for a, b in E: nb.setdefault(a, []).append(b); nb.setdefault(b, []).append(a)
    D, prev, h = {start: 0}, {}, [(0, start)]; goal = set(goal)
    while h:
        d, i = heapq.heappop(h)
        if d > D[i]: continue
        if i in goal:
            out = [i]
            while i in prev: i = prev[i]; out.append(i)
            return out[::-1]
        for j in nb[i]:
            q = d + cost(i, j)
            if q < D.get(j, 1e18): D[j] = q; prev[j] = i; heapq.heappush(h, (q, j))
    raise ValueError("no path")
def unwrap(V, F, seams, method="ANGLE_BASED"):
    """Per-corner uvs of a mesh cut along seams (a set of vertex pairs), in roughly metres."""
    me = bpy.data.meshes.new("uv"); me.from_pydata([tuple(map(float, p)) for p in V], [], [tuple(map(int, f)) for f in F]); me.update(); o = bpy.data.objects.new("uv", me); bpy.context.scene.collection.objects.link(o)
    me.uv_layers.new(name="UVMap")
    for e in me.edges: a, b = e.vertices; e.use_seam = (min(a, b), max(a, b)) in seams
    for q in bpy.context.selected_objects: q.select_set(False)
    bpy.context.view_layer.objects.active = o; o.select_set(True); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.unwrap(method=method, margin=.0, correct_aspect=False); bpy.ops.object.mode_set(mode="OBJECT")
    uv = np.zeros(len(me.loops) * 2); me.uv_layers[0].data.foreach_get("uv", uv); bpy.data.objects.remove(o); return uv.reshape(-1, 2)
def islands(F, seams):
    E = edges(F); lab = -np.ones(len(F), int); n = 0; nbr = [[] for _ in F]
    for e, fs in E.items():
        if len(fs) == 2 and e not in seams: nbr[fs[0]].append(fs[1]); nbr[fs[1]].append(fs[0])
    for i in range(len(F)):
        if lab[i] >= 0: continue
        st = [i]; lab[i] = n
        while st:
            k = st.pop()
            for j in nbr[k]:
                if lab[j] < 0: lab[j] = n; st.append(j)
        n += 1
    return lab, n
def upright(uv3, X, up):
    """Rotate, unmirror and scale one island to metres. uv3: corner uvs, X: their 3D points, up: which 3D direction is up the page (or a value per corner)."""
    c = uv3.mean(0); U = uv3 - c; u = X @ np.array(up, float) if np.ndim(up) == 1 and len(up) == 3 else np.asarray(up); u = u - u.mean()
    g = np.linalg.lstsq(U, u, rcond=None)[0]; a = np.arctan2(g[0], g[1]); R = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]]); return U @ R.T
