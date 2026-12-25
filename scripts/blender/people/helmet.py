# A full-face helmet, drawn from scratch as one smooth surface: chin bar, brow, visor port, rear lip.
# The grid runs from the edge of the visor port to the neck rim, so both edges come out clean.
import numpy as np
C = np.array([0, -.052, 1.665])   # middle of the head, metres, z up, facing -y
st = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)
def dirs(az, el): return np.stack([np.sin(az) * np.cos(el), -np.cos(az) * np.cos(el), np.sin(el)], -1)
def shell(d, plain=False):
    """distance of the outer surface along unit directions, then the point"""
    x, y, z = d[..., 0], d[..., 1], d[..., 2]; az, el = np.arctan2(x, -y), np.arcsin(np.clip(z, -1, 1)); p = 2.28; b = .152 + .008 * st(.4, -.4, y) - .006 * st(-.2, .8, y)
    r = (np.abs(x / .1215) ** p + np.abs(y / b) ** p + np.abs(z / np.where(z > 0, .146, .182)) ** p) ** (-1 / p); a = np.abs(az)
    r = r + .010 * np.exp(-(az / .80) ** 2 - ((el + .55) / .24) ** 2)      # chin bar, tucked in underneath
    if plain: return bend(d * r[..., None])
    r = r + .0050 * np.exp(-((el - .43 - .04 * a) / .050) ** 2) * st(1.5, .9, a)                                                   # brow over the port
    r = r + .0075 * np.exp(-((el - .20) / .07) ** 2) * st(1.9, 2.6, a) + .003 * st(.20, .10, el) * st(-.35, .0, el) * st(2.0, 2.7, a)   # lip at the back
    r = r + .0022 * np.exp(-((a - 1.42) / .15) ** 2 - ((el - .07) / .15) ** 2)                                                      # visor pivots
    r = r - .0030 * np.exp(-((a - .30) / .07) ** 2 - ((el + .50) / .035) ** 2) - .0028 * np.exp(-((a - .32) / .10) ** 2 - ((el - .80) / .04) ** 2)   # vents, chin and brow
    return bend(d * r[..., None])
def bend(q): k = 1 - .13 * st(.03, .14, -q[..., 2]) * st(.12, -.06, q[..., 1]) - .07 * st(.02, .13, -q[..., 2]); return q * np.stack([k, np.ones_like(k), np.ones_like(k)], -1)   # jaw narrower than the crown
def port(t):
    """the visor opening, t once round"""
    c, s = np.cos(t), np.sin(t); az = 1.30 * np.sign(c) * np.abs(c) ** .62; el = np.where(s > 0, .300, .285) * np.sign(s) * np.abs(s) ** .72 + .02 + .055 * (az / 1.3) ** 2; return dirs(az, el)
def rim():
    az = np.linspace(-np.pi, np.pi, 720, endpoint=False); a = np.abs(az) / np.pi; want = -.124 + .022 * st(.14, .5, a) + .022 * st(.5, 1, a); lo, hi = np.full_like(az, -1.35), np.full_like(az, .1)
    for _ in range(40): m = (lo + hi) / 2; z = shell(dirs(az, m))[:, 2]; lo, hi = np.where(z < want, m, lo), np.where(z < want, hi, m)
    return dirs(az, (lo + hi) / 2)
flat = lambda d: d[..., :2] / (1 + d[..., 2:3]); C0 = flat(dirs(np.array(0.), np.array(.02)))   # seen from below the chin, the whole helmet is a ring round the port
def ball(p): k = (p ** 2).sum(-1, keepdims=True); return np.concatenate([2 * p, 1 - k], -1) / (1 + k)
def loop(d, n):
    q = flat(d) - C0; a = np.arctan2(q[:, 1], q[:, 0]); r = np.linalg.norm(q, axis=1); o = np.argsort(a); return np.interp(n, a[o], r[o], period=2 * np.pi)
def grid(P):
    m, n = P.shape[:2]; V = P.reshape(-1, 3); F = [[i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j] for i in range(m - 1) for j in range(n)]; return V, F
def out(V, F):
    c = V[[f[0] for f in F]]; a, b = V[[f[1] for f in F]] - c, V[[f[3] for f in F]] - c; w = np.einsum("ij,ij->i", np.cross(a, b), c); return [f[::-1] for f in F] if np.median(np.sign(w)) < 0 else F
def rings(ang, r0, r1, m):
    """m rows from radius r0 to r1 round the port, evenly spaced on the surface itself"""
    t = np.linspace(0, 1, 200); e = np.stack([np.cos(ang), np.sin(ang)], -1); p = C0 + e[None] * (r0 + (r1 - r0) * t[:, None])[..., None]; X = shell(ball(p)); s = np.concatenate([np.zeros((1, len(ang))), np.cumsum(np.linalg.norm(np.diff(X, axis=0), axis=-1), 0)]); s /= s[-1]
    T = np.stack([np.interp(np.linspace(0, 1, m), s[:, j], t) for j in range(len(ang))], 1); p = C0 + e[None] * (r0 + (r1 - r0) * T)[..., None]; return shell(ball(p))
def helmet(n=128, m=54):
    """returns vertices, quads and which vertices belong to the visor"""
    ang = np.linspace(-np.pi, np.pi, n, endpoint=False) + np.pi / n; tt = np.linspace(0, 2 * np.pi, 1440, endpoint=False); a, b = loop(port(tt), ang), loop(rim(), ang); X = rings(ang, a, b, m)
    def edge(row, prev, steps): d = unit(row - prev); nn = unit(row * [1, .8, 1]); return [row + d * u - nn * v for u, v in steps]
    X = np.concatenate([np.stack(edge(X[0], X[1], [(.0015, .012), (.0025, .004), (.0012, .0008)])), X, np.stack(edge(X[-1], X[-2], [(.0022, .0010), (.0045, .0050), (.0030, .0120)]))]); V, F = grid(X); F = out(V, F)
    # the visor is a patch of its own, a little proud of the shell and larger than the port
    nu, nv = 49, 17; a_, b_ = np.meshgrid(np.sin(np.linspace(-1, 1, nu) * np.pi / 2), np.linspace(-1, 1, nv)); x = a_ * np.sqrt(1 - .26 * b_ ** 2); y = b_ * np.sqrt(1 - .66 * a_ ** 4); az = 1.375 * x; el = .02 + .055 * (az / 1.3) ** 2 + y * np.where(y > 0, .325, .310); q = shell(dirs(az, el), True); nn = unit(q * [1, .8, 1]); W = (q + nn * .0052).reshape(-1, 3); G = [[r * nu + c, r * nu + c + 1, r * nu + nu + c + 1, r * nu + nu + c] for r in range(nv - 1) for c in range(nu - 1)]
    ring = list(range(nu)) + [r * nu + nu - 1 for r in range(1, nv)] + [(nv - 1) * nu + c for c in range(nu - 2, -1, -1)] + [r * nu for r in range(nv - 2, 0, -1)]; k = len(W); W = np.concatenate([W, W[ring] - nn.reshape(-1, 3)[ring] * .0060]); G += [[ring[(j + 1) % len(ring)], ring[j], k + j, k + (j + 1) % len(ring)] for j in range(len(ring))]
    f = G[len(G) // 3]; G = [q[::-1] for q in G] if np.dot(np.cross(W[f[1]] - W[f[0]], W[f[2]] - W[f[0]]), W[f[0]]) < 0 else G
    return np.concatenate([V, W]) + C, F + [[i + len(V) for i in f] for f in G], np.concatenate([np.zeros(len(V), bool), np.ones(len(W), bool)])
