# A small texture baker that works in uv space. The runtime rebuilds its tangent frame from position and uv
# derivatives, so the normals are encoded against exactly that frame, per triangle.
import numpy as np

def raster(tri_uv, N, fn, pad=0.):
    """Calls fn(triangle index, rows, cols, barycentrics) for every triangle; uv in 0..1, v up, row 0 at the top."""
    P = np.stack([tri_uv[..., 0] * N - .5, (1 - tri_uv[..., 1]) * N - .5], -1)
    for t in range(len(P)):
        a, b, c = P[t]; x0, y0 = np.floor(P[t].min(0)).astype(int); x1, y1 = np.ceil(P[t].max(0)).astype(int); x0 = max(x0, 0); y0 = max(y0, 0); x1 = min(x1, N - 1); y1 = min(y1, N - 1)
        d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if abs(d) < 1e-9 or x1 < x0 or y1 < y0: continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1)); w1 = ((X - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (Y - a[1])) / d; w2 = ((b[0] - a[0]) * (Y - a[1]) - (X - a[0]) * (b[1] - a[1])) / d; w0 = 1 - w1 - w2
        e = -.02 - pad; m = (w0 >= e) & (w1 >= e) & (w2 >= e)
        if m.any(): fn(t, Y[m], X[m], np.stack([w0[m], w1[m], w2[m]], 1))

def values(tri_uv, tri_val, N, bg=0.):
    """Interpolate per-corner values (T,3,C) over the sheet. Returns image and coverage."""
    C = tri_val.shape[2]; I = np.full((N, N, C), bg, np.float32); M = np.zeros((N, N), bool)
    def f(t, r, c, w): I[r, c] = w @ tri_val[t]; M[r, c] = True
    raster(tri_uv, N, f); return I, M

def unit(v): return v / np.maximum(1e-12, np.linalg.norm(v, axis=-1, keepdims=True))
def frames(tri_P, tri_uv):
    """dP/du and dP/dv of every triangle"""
    e1, e2 = tri_P[:, 1] - tri_P[:, 0], tri_P[:, 2] - tri_P[:, 0]; u1, u2 = tri_uv[:, 1] - tri_uv[:, 0], tri_uv[:, 2] - tri_uv[:, 0]; d = u1[:, 0] * u2[:, 1] - u2[:, 0] * u1[:, 1]; d = np.where(np.abs(d) < 1e-14, 1e-14, d)[:, None]
    return (e1 * u2[:, 1:2] - e2 * u1[:, 1:2]) / d, (e2 * u1[:, 0:1] - e1 * u2[:, 0:1]) / d
def tangent(n_hi, N, Pu, Pv):
    """World normals expressed the way three.js' perturbNormal2Arb will read them back."""
    # T ~ cross(q1,N)*st0.x + cross(N,q0)*st1.x  ==  the part of dP/du that is dual to dP/dv in the plane of N
    n = unit(N); Tu = np.cross(Pv, n); Tv = np.cross(n, Pu); s = np.sign(np.einsum("ij,ij->i", np.cross(Pu, Pv), n)); s[s == 0] = 1; Tu, Tv = Tu * s[:, None], Tv * s[:, None]
    k = 1 / np.sqrt(np.maximum(np.maximum((Tu * Tu).sum(1), (Tv * Tv).sum(1)), 1e-20))[:, None]; Tu, Tv = Tu * k, Tv * k
    A = np.stack([Tu, Tv, n], 2); x = np.linalg.solve(A + np.eye(3) * 1e-9, n_hi[..., None])[..., 0]; x[:, 2] = np.maximum(x[:, 2], .08); return unit(x)

def grow(I, M, it=10):
    """Bleed the edge of every island outward so mipmaps never pick up the background."""
    I = I.copy(); M = M.copy()
    for _ in range(it):
        S = np.zeros_like(I); K = np.zeros(M.shape, np.float32)
        for dy, dx in ((0, 1), (1, 0), (0, -1), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            m = np.roll(M, (dy, dx), (0, 1)); S += np.roll(I, (dy, dx), (0, 1)) * m[..., None]; K += m
        q = ~M & (K > 0); I[q] = S[q] / K[q][:, None]; M |= q
    return I
def blur(I, r):
    k = np.exp(-np.arange(-int(r * 3), int(r * 3) + 1) ** 2 / (2 * r * r)); k /= k.sum()
    for ax in (0, 1): I = np.apply_along_axis(lambda q: np.convolve(q, k, "same"), ax, I)
    return I
def distance(M, R):
    """Rough distance in pixels from inside the mask to its edge, up to R."""
    D = np.where(M, R, 0).astype(np.float32)
    for _ in range(R):
        for dy, dx, w in ((0, 1, 1), (1, 0, 1), (0, -1, 1), (-1, 0, 1), (1, 1, 1.414), (1, -1, 1.414), (-1, 1, 1.414), (-1, -1, 1.414)): D = np.minimum(D, np.roll(D, (dy, dx), (0, 1)) + w)
    return D
