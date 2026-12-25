# The pose solver, the twin of the one in src/client/three/people.ts. Every bone keeps the world axes at rest,
# so a pose is one world rotation per bone plus the pelvis position; limbs are solved from where hands and feet go.
import numpy as np

norm = lambda v: v / max(1e-9, np.linalg.norm(v))
def basis(d, n):
    d = norm(d); n = norm(n - d * d.dot(n)); return np.stack([d, n, np.cross(d, n)], 1)
def axis(a, deg):
    a = norm(np.array(a, float)); t = np.radians(deg); K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]]); return np.eye(3) + np.sin(t) * K + (1 - np.cos(t)) * K @ K

class Rig:
    def __init__(self, sk):
        self.names = list(sk); self.parent = [self.names.index(sk[b][0]) if sk[b][0] else -1 for b in self.names]
        self.head = np.array([sk[b][1] for b in self.names]); self.tail = np.array([sk[b][2] for b in self.names]); self.ix = {b: i for i, b in enumerate(self.names)}
    def pose(self, R, pelvis=None):
        """R: {bone: 3x3 world delta}; bones not named follow their parent. Returns (n, 3, 4) skin matrices."""
        n = len(self.names); W = np.zeros((n, 3, 3)); p = np.zeros((n, 3))
        for i, b in enumerate(self.names):
            q = self.parent[i]; W[i] = R[b] if b in R else (W[q] if q >= 0 else np.eye(3))
            p[i] = self.head[i] if q < 0 else p[q] + W[q] @ (self.head[i] - self.head[q])
            if b == "pelvis" and pelvis is not None: p[i] = pelvis
        T = np.zeros((n, 3, 4)); T[:, :, :3] = W; T[:, :, 3] = p - np.einsum("nij,nj->ni", W, self.head); self.p = p; self.W = W; return T
    def aim(self, bone, child, d, n, n0):
        """World rotation that sends a bone's rest direction to d, with its hinge axis n0 going to n."""
        d0 = self.head[self.ix[child]] - self.head[self.ix[bone]]; return basis(np.array(d, float), np.array(n, float)) @ basis(d0, np.array(n0, float)).T

def lbs(V, W, T): return np.einsum("vb,bij,vj->vi", W, T[:, :, :3], V) + W @ T[:, :, 3]
def blend(W, T): return np.einsum("vb,bij->vij", W, T)

def _quat(R):
    out = []
    for m in R:
        t = np.trace(m)
        if t > 0: s = np.sqrt(t + 1) * 2; q = [.25 * s, (m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s]
        else:
            i = int(np.argmax(np.diag(m))); j, k = (i + 1) % 3, (i + 2) % 3; s = np.sqrt(max(1e-12, 1 + m[i, i] - m[j, j] - m[k, k])) * 2; q = [0] * 4; q[0] = (m[k, j] - m[j, k]) / s; q[1 + i] = .25 * s; q[1 + j] = (m[j, i] + m[i, j]) / s; q[1 + k] = (m[k, i] + m[i, k]) / s
        out.append(q)
    return np.array(out)
def _mul(a, b):
    w, x, y, z = a.T; W, X, Y, Z = b.T; return np.stack([w * W - x * X - y * Y - z * Z, w * X + x * W + y * Z - z * Y, w * Y - x * Z + y * W + z * X, w * Z + x * Y - y * X + z * W], 1)
def dqs(V, W, T):
    """Dual-quaternion skinning: joints keep their volume, which is what the cloth should fall on."""
    q = _quat(T[:, :, :3]); q[(q @ q[1]) < 0] *= -1; d = .5 * _mul(np.concatenate([np.zeros((len(q), 1)), T[:, :, 3]], 1), q)
    # the same hemisphere as the bone that owns the vertex
    main = W.argmax(1); s = np.sign(np.einsum("ij,vj->vi", q, q[main])); s[s == 0] = 1; Q = np.einsum("vb,bk->vk", W * s, q); D = np.einsum("vb,bk->vk", W * s, d); l = np.linalg.norm(Q, axis=1, keepdims=True); Q /= l; D /= l
    c = Q * [1, -1, -1, -1]; r = _mul(_mul(Q, np.concatenate([np.zeros((len(V), 1)), V], 1)), c)[:, 1:]; return r + 2 * _mul(D, c)[:, 1:]

def legs(rig, R, side, thigh, shin, knee=(1, 0, 0), foot=None):
    s = "_" + side; R["thigh" + s] = rig.aim("thigh" + s, "calf" + s, thigh, knee, (1, 0, 0)); R["calf" + s] = rig.aim("calf" + s, "foot" + s, shin, knee, (1, 0, 0)); R["foot" + s] = np.eye(3) if foot is None else foot
def arms(rig, R, side, upper, fore, twist=0.):
    s = "_" + side; u0 = rig.head[rig.ix["lowerarm" + s]] - rig.head[rig.ix["upperarm" + s]]; f0 = rig.head[rig.ix["hand" + s]] - rig.head[rig.ix["lowerarm" + s]]; n0 = np.cross(u0, f0); n = np.cross(upper, fore)
    R["upperarm" + s] = rig.aim("upperarm" + s, "lowerarm" + s, upper, n, n0); R["lowerarm" + s] = rig.aim("lowerarm" + s, "hand" + s, fore, n, n0) @ axis(f0, twist)

def training(rig, k):
    """Two poses the cloth is draped on: 0 standing at ease, 1 a deep crouch with the arms out in front. In between, a blend."""
    f = lambda a, b: norm(np.array(a, float)) * (1 - k) + norm(np.array(b, float)) * k; R = {"pelvis": axis((1, 0, 0), 20 * k)}
    for i, b in enumerate(("spine_01", "spine_02", "spine_03")): R[b] = axis((1, 0, 0), (20 + 5 * (i + 1)) * k)
    R["neck_01"] = axis((1, 0, 0), 24 * k); R["head"] = axis((1, 0, 0), 5 * k)
    for s, m in (("l", 1), ("r", -1)):
        R["clavicle_" + s] = R["spine_03"] @ axis((0, 0, 1), -m * 10 * k) @ axis((0, 1, 0), m * 4 * (1 - k))
        legs(rig, R, s, f((m * .05, -.02, -1), (m * .30, -.95, -.12)), f((m * .02, .06, -1), (m * -.02, .52, -.85)), knee=(1, m * .30 * k, 0))
        arms(rig, R, s, f((m * .20, .06, -1), (m * .22, -.62, -.62)), f((m * .06, -.26, -1), (m * -.22, -.86, .22)))
    return R
