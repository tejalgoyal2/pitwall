# Implicit-surface sculpting for Blender: describe bodywork as a signed field,
# blend the pieces with smooth minimums (that is where the soft, continuous
# surfaces of a real racing car come from), then mesh it with OpenVDB.
import bpy, bmesh, math
import numpy as np
import openvdb as vdb

F = np.float32


def pchip(xs, ys):
    """Monotone cubic through (xs, ys); xs may be given in any order."""
    o = np.argsort(xs)
    x, y = np.asarray(xs, float)[o], np.asarray(ys, float)[o]
    h = np.diff(x); d = np.diff(y) / h
    m = np.zeros_like(y)
    for i in range(1, len(x) - 1):
        if d[i - 1] * d[i] > 0:
            w1, w2 = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])
    m[0], m[-1] = d[0], d[-1]

    def f(q):
        q = np.clip(np.asarray(q, float), x[0], x[-1])
        i = np.clip(np.searchsorted(x, q) - 1, 0, len(h) - 1)
        t = (q - x[i]) / h[i]
        t2, t3 = t * t, t * t * t
        return (2 * t3 - 3 * t2 + 1) * y[i] + (t3 - 2 * t2 + t) * h[i] * m[i] + (-2 * t3 + 3 * t2) * y[i + 1] + (t3 - t2) * h[i] * m[i + 1]
    return f


def spline(xs, ys):
    """Natural cubic spline: curvature-continuous, so highlights flow along the body without kinks."""
    o = np.argsort(xs); x, y = np.asarray(xs, float)[o], np.asarray(ys, float)[o]
    n = len(x)
    if n < 4: return pchip(xs, ys)
    h = np.diff(x); A = np.eye(n); r = np.zeros(n)
    for i in range(1, n - 1):
        A[i, i - 1], A[i, i], A[i, i + 1] = h[i - 1], 2 * (h[i - 1] + h[i]), h[i]
        r[i] = 6 * ((y[i + 1] - y[i]) / h[i] - (y[i] - y[i - 1]) / h[i - 1])
    m = np.linalg.solve(A, r)

    def f(q):
        q = np.clip(np.asarray(q, float), x[0], x[-1])
        i = np.clip(np.searchsorted(x, q) - 1, 0, n - 2)
        a, b = (x[i + 1] - q) / h[i], (q - x[i]) / h[i]
        return a * y[i] + b * y[i + 1] + ((a ** 3 - a) * m[i] + (b ** 3 - b) * m[i + 1]) * h[i] ** 2 / 6
    return f


def blur(f, it=1):
    for _ in range(it):
        for ax in range(3):
            p = np.pad(f, [(1, 1) if a == ax else (0, 0) for a in range(3)], mode="symmetric" if ax == 1 else "edge")
            sl = lambda s: tuple(s if a == ax else slice(None) for a in range(3))
            f = (.25 * p[sl(slice(0, -2))] + .5 * p[sl(slice(1, -1))] + .25 * p[sl(slice(2, None))]).astype(F)
    return f


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return (b + (a - b) * h - k * h * (1 - h)).astype(F)


def smax(a, b, k):
    return -smin(-a, -b, k)


class Field:
    """A half-space grid (y >= 0) that is mirrored when meshed."""

    def __init__(self, x, y, z, vox):
        self.vox = vox
        self.x = np.arange(x[0], x[1], vox, dtype=F)
        self.y = (np.arange(0, y, vox) + vox / 2).astype(F)
        self.z = np.arange(z[0], z[1], vox, dtype=F)
        self.X = self.x[:, None, None]
        self.Y = self.y[None, :, None]
        self.Z = self.z[None, None, :]
        self.shape = (len(self.x), len(self.y), len(self.z))

    def full(self, v=9.0):
        return np.full(self.shape, v, F)

    def dist(self, q):
        """First-order distance from any implicit function."""
        g = np.gradient(q, self.vox)
        n = np.sqrt(g[0] ** 2 + g[1] ** 2 + g[2] ** 2) + 1e-4
        return np.clip(q / n, -0.5, 0.5).astype(F)

    def loft(self, rows, cols=("x", "yc", "w", "zb", "zm", "zt", "nt", "nb"), cap=0.02):
        """Superellipse sections interpolated along x. zm is the height of maximum width."""
        r = {c: [row[i] for row in rows] for i, c in enumerate(cols)}
        p = {c: spline(r["x"], r[c])(self.x).astype(F)[:, None, None] for c in cols[1:]}
        yy = np.abs(self.Y - p["yc"]) / p["w"]
        up = self.Z > p["zm"]
        hz = np.where(up, np.maximum(p["zt"] - p["zm"], 1e-3), np.maximum(p["zm"] - p["zb"], 1e-3))
        n = np.where(up, p["nt"], p["nb"])
        q = (yy ** n + (np.abs(self.Z - p["zm"]) / hz) ** n) ** (1 / n) - 1
        d = self.dist(q.astype(F))
        x0, x1 = min(r["x"]), max(r["x"])
        slab = np.maximum(x0 - self.X, self.X - x1)
        return smax(d, np.broadcast_to(slab, self.shape).astype(F), cap)

    def ellipsoid(self, c, r, n=2.0):
        q = (np.abs((self.X - c[0]) / r[0]) ** n + np.abs((self.Y - c[1]) / r[1]) ** n + np.abs((self.Z - c[2]) / r[2]) ** n) ** (1 / n) - 1
        return self.dist(q.astype(F))

    def capsule(self, a, b, ra, rb=None, squash=(1, 1, 1)):
        rb = ra if rb is None else rb
        s = np.array(squash, F)
        a, b = np.array(a, F) / s, np.array(b, F) / s
        X, Y, Z = self.X / s[0], self.Y / s[1], self.Z / s[2]
        ab = b - a
        t = np.clip(((X - a[0]) * ab[0] + (Y - a[1]) * ab[1] + (Z - a[2]) * ab[2]) / max(float(ab @ ab), 1e-9), 0, 1)
        d = np.sqrt((X - a[0] - t * ab[0]) ** 2 + (Y - a[1] - t * ab[1]) ** 2 + (Z - a[2] - t * ab[2]) ** 2)
        return ((d - (ra + (rb - ra) * t)) * float(min(s))).astype(F)

    def sample(self, f, P):
        v = self.vox
        gx = np.clip((P[:, 0] - self.x[0]) / v, 0, self.shape[0] - 1.001)
        gy = np.clip((np.abs(P[:, 1]) - self.y[0]) / v, 0, self.shape[1] - 1.001)
        gz = np.clip((P[:, 2] - self.z[0]) / v, 0, self.shape[2] - 1.001)
        i, j, k = gx.astype(int), gy.astype(int), gz.astype(int)
        a, b, c = gx - i, gy - j, gz - k
        out = 0
        for di in (0, 1):
            for dj in (0, 1):
                for dk in (0, 1):
                    w = (a if di else 1 - a) * (b if dj else 1 - b) * (c if dk else 1 - c)
                    out = out + w * f[i + di, j + dj, k + dk]
        return out

    def grad(self, f, P, h=None):
        h = h or self.vox
        g = np.zeros_like(P)
        for a in range(3):
            e = np.zeros(3); e[a] = h
            g[:, a] = self.sample(f, P + e) - self.sample(f, P - e)
        return g / (2 * h)

    def mesh(self, f, name, tris, shade=1.2):
        """Mesh the mirrored field, decimate, snap back to the surface, take normals from the field."""
        v = self.vox
        full = np.concatenate([f[:, ::-1, :], f], axis=1)
        band = np.clip(full / v, -3, 3).astype(F)
        g = vdb.FloatGrid(3.0)
        g.copyFromArray(band)
        P, T, Q = g.convertToPolygons(isovalue=0.0, adaptivity=0.0)
        P = P * v + np.array([self.x[0], -self.y[-1], self.z[0]])
        me = bpy.data.meshes.new(name)
        # quads and tris come out facing outwards
        faces = [tuple(int(i) for i in q) for q in Q] + [tuple(int(i) for i in t) for t in T]
        me.from_pydata([tuple(p) for p in P], [], faces)
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        n = len(Q) * 2 + len(T)
        if n > tris:
            mod = ob.modifiers.new("d", "DECIMATE")
            mod.ratio = tris / n
            mod.use_symmetry = True; mod.symmetry_axis = "Y"
            dg = bpy.context.evaluated_depsgraph_get()
            me2 = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
            ob.modifiers.clear(); ob.data = me2; bpy.data.meshes.remove(me); me = me2
        co = np.zeros(len(me.vertices) * 3); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
        for _ in range(3):
            gr = self.grad(f, co); l2 = (gr ** 2).sum(1) + 1e-6
            step = np.clip(self.sample(f, co) / l2, -v, v)
            sg = np.sign(co[:, 1])
            co[:, 0] -= step * gr[:, 0]; co[:, 2] -= step * gr[:, 2]; co[:, 1] -= step * gr[:, 1]
        gr = self.grad(f, co, v * shade)
        nr = gr / (np.linalg.norm(gr, axis=1, keepdims=True) + 1e-9)
        me.vertices.foreach_set("co", co.reshape(-1))
        me.update()
        me.shade_smooth()
        me.normals_split_custom_set_from_vertices([tuple(q) for q in nr])
        print(f"[sculpt] {name}: {n} -> {len(me.polygons)} faces, {len(me.vertices)} verts")
        return ob
