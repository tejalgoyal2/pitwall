"""Turn a circuit's timing-feed lap, OpenStreetMap and terrain tiles into one
small file the browser can build the scale model from.

  GEO=<cache> python pipeline/build_circuits.py [key ...]
  -> public/data/circuits/<key>.json  (ODbL, (c) OpenStreetMap contributors)

Steps: fit the lap (feed units are 0.1 m, own axes) onto the map; settle the
centre line on the mapped raceway; turn everything so the camera's side is
down; correct the terrain with the car's own height; then open up the land
around the track, because the ribbon in the model is wider than life.
"""
# /// script
# dependencies = ["numpy", "scipy", "pillow", "shapely"]
# ///
import base64, json, math, os, re, sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.interpolate import splprep, splev
from scipy.ndimage import gaussian_filter, gaussian_filter1d, distance_transform_edt, map_coordinates
from scipy.spatial import cKDTree
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box
from shapely.ops import polygonize, unary_union
from shapely.validation import make_valid
import shapely

from circuit_sites import SITES, FRAME

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
GEO = Path(os.environ.get("GEO") or ROOT / "data" / "geo")
OUT = ROOT / "public" / "data" / "circuits"
SPAN = 84.0  # model units along the lap's longest side
Q = 4  # coordinates are stored in 1/4 m


def lap(sid):
    f = RAW / str(sid) / "track.json"
    d = json.loads(f.read_text()) if f.exists() else []
    d = [q for q in sorted(d, key=lambda q: q["date"]) if q.get("x") is not None and (q["x"] or q["y"])]
    if len(d) < 50:
        return None, None
    from datetime import datetime
    t = np.array([datetime.fromisoformat(q["date"]).timestamp() for q in d])
    return np.array([[q["x"], q["y"], q["z"]] for q in d], float) / 10, t - t[0]


def laps(name):
    idx = json.loads((ROOT / "public" / "data" / "index.json").read_text())
    out = []
    for r in idx:
        if r["circuit"] != name:
            continue
        p, t = lap(r["id"])
        if p is None:
            continue
        s = np.hypot(*np.diff(p[:, :2], axis=0).T)
        out.append((s.max() + abs(s.sum()) * 0, p, t, r["id"]))
    longest = max(np.hypot(*np.diff(o[1][:, :2], axis=0).T).sum() for o in out)
    out = [o for o in out if np.hypot(*np.diff(o[1][:, :2], axis=0).T).sum() > longest * .975]
    out.sort(key=lambda o: o[0])
    return out


def arc(p):
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p[:, :2], axis=0).T))])
    return s


def close(p, t=None):
    """Drop the overlap past the line so the lap is one clean loop."""
    d0 = p[3, :2] - p[0, :2]
    d0 /= np.hypot(*d0)
    n = len(p)
    while n > 60 and (p[0, :2] - p[n - 1, :2]) @ d0 < 6:
        n -= 1
    return (p[:n], t[:n]) if t is not None else p[:n]


def resample(p, step=4.0):
    q = np.vstack([p, p[:1]])
    s = arc(q)
    n = int(round(s[-1] / step))
    u = np.linspace(0, s[-1], n, endpoint=False)
    return np.stack([np.interp(u, s, q[:, k]) for k in range(q.shape[1])], 1)


def smooth(p, sig):
    return gaussian_filter1d(p, sig, axis=0, mode="wrap")


# ---------------------------------------------------------------- the map
class Map:
    def __init__(self, key):
        _, _, self.lat, self.lon = SITES[key]
        self.kx = 111320 * math.cos(math.radians(self.lat))
        self.ky = 110574 + 1117 * math.sin(math.radians(self.lat)) ** 2
        self.el = json.loads((GEO / f"{key}.osm.json").read_text())

    def xy(self, geom):
        return np.array([[(g["lon"] - self.lon) * self.kx, (g["lat"] - self.lat) * self.ky] for g in geom if g])

    def lines(self, want):
        for e in self.el:
            t = e.get("tags") or {}
            if e["type"] == "way" and want(t) and len(e.get("geometry") or []) > 1:
                yield t, self.xy(e["geometry"])

    def areas(self, want):
        for e in self.el:
            t = e.get("tags") or {}
            if not want(t):
                continue
            if e["type"] == "way":
                g = e.get("geometry") or []
                if len(g) > 3 and g[0] == g[-1]:
                    p = make_valid(Polygon(self.xy(g)))
                    yield t, p
            elif e["type"] == "relation":
                outer, inner = [], []
                for m in e.get("members", []):
                    if m["type"] != "way" or len(m.get("geometry") or []) < 2:
                        continue
                    g = [q for q in m["geometry"] if q]
                    if len(g) > 1:
                        (inner if m.get("role") == "inner" else outer).append(LineString(self.xy(g)))
                try:
                    a = unary_union(list(polygonize(unary_union(outer)))) if outer else None
                    if a is None or a.is_empty:
                        continue
                    if inner:
                        a = a.difference(unary_union(list(polygonize(unary_union(inner)))))
                    yield t, make_valid(a)
                except Exception:
                    continue


def elevation(m, x, y):
    """Terrarium tiles sampled at local metres."""
    lat, lon = m.lat + y / m.ky, m.lon + x / m.kx
    n = 2 ** 14
    fx, fy = (lon + 180) / 360 * n, (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * n
    x0, y0 = int(fx.min()), int(fy.min())
    x1, y1 = int(fx.max()), int(fy.max())
    big = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256))
    for a in range(x0, x1 + 1):
        for b in range(y0, y1 + 1):
            im = np.asarray(Image.open(GEO / "dem" / f"14_{a}_{b}.png").convert("RGB"), float)
            big[(b - y0) * 256:(b - y0 + 1) * 256, (a - x0) * 256:(a - x0 + 1) * 256] = im[..., 0] * 256 + im[..., 1] + im[..., 2] / 256 - 32768
    return map_coordinates(big, [(fy - y0) * 256 - .5, (fx - x0) * 256 - .5], order=1, mode="nearest")


def fit(track, roads):
    """Rotation and shift that lay the lap on the roads: brute force by image correlation, then least squares."""
    PX, N = 6.0, 1024
    img = np.zeros((N, N), bool)
    for ln, w in roads:
        for a, b in zip(ln[:-1], ln[1:]):
            k = max(2, int(np.hypot(*(b - a)) / 3))
            q = a + (b - a) * np.linspace(0, 1, k)[:, None]
            i = np.round(q / PX + N / 2).astype(int)
            i = i[((i >= 0) & (i < N)).all(1)]
            img[i[:, 1], i[:, 0]] = True
    near = np.exp(-(distance_transform_edt(~img) * PX / 14) ** 2)
    F = np.fft.rfft2(near)
    c = track - track.mean(0)
    best = (-1,)
    for deg in np.arange(0, 360, 1.5):
        a = math.radians(deg)
        R = np.array([[math.cos(a), -math.sin(a)], [math.sin(a), math.cos(a)]])
        i = np.round(c @ R.T / PX).astype(int) % N
        t = np.zeros((N, N)); t[i[:, 1], i[:, 0]] = 1
        s = np.fft.irfft2(F * np.conj(np.fft.rfft2(t)), s=(N, N))
        k = np.unravel_index(s.argmax(), s.shape)
        v = s[k] / t.sum()
        if v > best[0]:
            sh = np.array([(k[1] + N // 2) % N - N // 2, (k[0] + N // 2) % N - N // 2]) - np.array([N / 2, N / 2])
            sh = np.where(sh < -N / 2, sh + N, sh)
            best = (v, a, sh * PX)
    v, a, sh = best
    pts = np.vstack([ln[:-1] + (ln[1:] - ln[:-1]) * f for ln, _ in roads for f in np.linspace(0, 1, 6)[:-1]] + [np.vstack([np.linspace(p, q, max(2, int(np.hypot(*(q - p)) / 3))) for p, q in zip(ln[:-1], ln[1:])]) for ln, _ in roads])
    tree = cKDTree(pts)
    A = np.array([[math.cos(a), -math.sin(a)], [math.sin(a), math.cos(a)]]); T = sh
    for it in range(60):
        q = c @ A.T + T
        d, j = tree.query(q)
        lim = max(6, 30 * .93 ** it)
        ok = d < lim
        P, Qq = c[ok], pts[j[ok]]
        mp, mq = P.mean(0), Qq.mean(0)
        U, S, Vt = np.linalg.svd((Qq - mq).T @ (P - mp))
        D = np.diag([1, np.sign(np.linalg.det(U @ Vt))])
        sc = np.clip((S * np.diag(D)).sum() / ((P - mp) ** 2).sum(), .985, 1.015)
        A = sc * U @ D @ Vt; T = mq - A @ mp
    d, _ = tree.query(c @ A.T + T)
    return A, T - A @ track.mean(0), v, float(np.median(d)), float(np.percentile(d, 95))


def ints(a, scale=Q):
    """A ring or line as one flat list: the first point, then steps."""
    q = np.round(np.asarray(a) * scale).astype(int)
    d = np.vstack([q[:1], np.diff(q, axis=0)])
    return d.ravel().tolist()


def polys(g):
    if g is None or g.is_empty:
        return []
    if g.geom_type == "Polygon":
        return [g]
    return [p for h in getattr(g, "geoms", []) for p in polys(h)]


def linestrings(g):
    if g is None or g.is_empty:
        return []
    if g.geom_type == "LineString":
        return [g]
    return [p for h in getattr(g, "geoms", []) for p in linestrings(h)]


def num(s, d=0.0):
    m = re.search(r"[0-9]+(?:\.[0-9]+)?", str(s or ""))
    v = float(m.group()) if m else d
    return v * .3048 if "'" in str(s) or "ft" in str(s) else v


ROAD = {"motorway": (0, 15), "trunk": (0, 14), "primary": (1, 12), "secondary": (1, 10), "tertiary": (1, 8.5), "residential": (2, 7), "unclassified": (2, 6.5), "living_street": (2, 6), "motorway_link": (1, 7), "trunk_link": (1, 7), "primary_link": (1, 7), "secondary_link": (1, 7), "tertiary_link": (2, 6), "service": (3, 5), "pedestrian": (4, 7), "track": (5, 3.5), "busway": (2, 7)}
KIND = {"house": 8, "detached": 8, "semidetached_house": 8, "terrace": 8, "bungalow": 8, "farm": 8, "villa": 8, "cabin": 8, "industrial": 2, "warehouse": 2, "hangar": 2, "barn": 2, "farm_auxiliary": 2, "garage": 2, "garages": 2, "shed": 2, "greenhouse": 2, "supermarket": 2, "retail": 2, "commercial": 1, "office": 1, "hotel": 3, "grandstand": 4, "stadium": 4, "roof": 5, "carport": 5, "canopy": 5, "church": 7, "cathedral": 7, "mosque": 7, "temple": 7, "chapel": 7, "palace": 7, "castle": 7, "civic": 7, "public": 7, "museum": 7, "government": 7}
DEF_H = {8: 7.5, 2: 8, 1: 16, 3: 32, 4: 12, 5: 6, 7: 16, 0: 14}


def land_kind(t):
    n, l, z, a, w = t.get("natural"), t.get("landuse"), t.get("leisure"), t.get("amenity"), t.get("aeroway")
    if n == "wood" or l == "forest": return "wood"
    if n in ("scrub", "heath"): return "scrub"
    if n in ("sand", "beach", "dune") or t.get("surface") in ("sand", "gravel") and not t.get("highway"): return "sand"
    if n in ("bare_rock", "scree", "cliff"): return "rock"
    if z == "pitch" or z == "track": return "pitch"
    if z in ("park", "garden", "golf_course", "nature_reserve", "common", "dog_park") or l in ("grass", "meadow", "village_green", "recreation_ground", "cemetery", "flowerbed", "greenfield") or n in ("grassland", "wetland"): return "grass"
    if l in ("farmland", "vineyard", "orchard", "allotments", "farmyard"): return "farm"
    if a == "parking" or w == "apron": return "park"
    if w in ("runway", "taxiway"): return "runway"
    if z == "swimming_pool" or t.get("amenity") == "fountain": return "pool"
    if l in ("residential", "commercial", "retail", "industrial", "construction", "railway", "brownfield") or t.get("highway") == "pedestrian" or t.get("place") == "square" or t.get("man_made") in ("bridge",): return "hard"
    return None


def build(key):
    F = {"look": 0, "margin": (260, 260, 200, 200), "half": 6.5, "height": 1.0, "soft": 16, "stands": [], "marks": {}, "drop": [], "maxb": 2600, "sea": 0.0, **FRAME.get(key, {})}
    m, L, base, tm, roads, permanent, A, T, q = georef(key)
    # ---- the lap, all years pooled, settled on the mapped road
    c = smooth(resample(base), 1.2)
    n = len(c)
    allp = np.vstack([close(o[1]) for o in L])
    tree = cKDTree(c[:, :2])
    d, j = tree.query(allp[:, :2])
    off, wt, zz = np.zeros((n, 2)), np.zeros(n), np.zeros(n)
    ok = d < 14
    tan = np.roll(c, -2, 0) - np.roll(c, 2, 0)
    nor = np.stack([-tan[:, 1], tan[:, 0]], 1) / np.hypot(tan[:, 0], tan[:, 1])[:, None]
    lat = ((allp[:, :2] - c[j, :2]) * nor[j]).sum(1)
    # a bridge puts two pieces of road at the same place: keep a sample only if its height agrees
    ok &= np.abs(allp[:, 2] - c[j, 2]) < 4
    acc = np.zeros(n)
    np.add.at(acc, j[ok], lat[ok]); np.add.at(wt, j[ok], 1); np.add.at(zz, j[ok], allp[ok, 2])
    g = lambda a: gaussian_filter1d(a, 3.0, mode="wrap")
    w = np.maximum(g(wt), 1e-3)
    c[:, :2] += nor * (g(acc) / w)[:, None]
    c[:, 2] = gaussian_filter1d(g(zz) / w, 2.5, mode="wrap")
    P = np.column_stack([c[:, :2] @ A.T + T, c[:, 2]])
    seg = np.vstack([np.vstack([np.column_stack([np.linspace(a, b, max(2, int(np.hypot(*(b - a)) / 2))), np.tile((b - a) / max(1e-6, np.hypot(*(b - a))), (max(2, int(np.hypot(*(b - a)) / 2)), 1))]) for a, b in zip(l[:-1], l[1:])]) for l, _ in roads])
    rt = cKDTree(seg[:, :2])
    for lim, sg in ((14, 7), (7, 4)):
        tan = np.roll(P, -1, 0)[:, :2] - np.roll(P, 1, 0)[:, :2]; tan /= np.hypot(*tan.T)[:, None]
        D, J = rt.query(P[:, :2], k=24, distance_upper_bound=lim)
        J2 = np.where(np.isfinite(D), J, 0)
        al = np.abs((seg[J2][..., 2:4] * tan[:, None]).sum(-1))
        D = np.where(np.isfinite(D) & (al > .86), D, 1e9)
        b = D.argmin(1); good = D[np.arange(n), b] < 1e8
        dv = np.where(good[:, None], seg[J2[np.arange(n), b], :2] - P[:, :2], 0)
        wv = np.maximum(gaussian_filter1d(good.astype(float), sg, mode="wrap"), .15)
        P[:, :2] += gaussian_filter1d(dv, sg, axis=0, mode="wrap") / wv[:, None]
    # corners keep their shape; straights lose the wobble of the measurement
    P = resample(P, 4.0); n = len(P)
    t_ = np.unwrap(np.arctan2(*(np.roll(P, -3, 0) - np.roll(P, 3, 0))[:, 1::-1].T)); cu = np.abs(gaussian_filter1d(np.gradient(np.unwrap(t_)), 4, mode="wrap"))
    k_ = np.clip(gaussian_filter1d(np.clip(cu / .022, 0, 1), 5, mode="wrap"), 0, 1)[:, None]
    P = resample(smooth(P, 1.6) * k_ + smooth(P, 11) * (1 - k_), 4.0)
    # ---- turn it to face the camera
    b = math.radians(F["look"])
    R = np.array([[math.cos(b), -math.sin(b)], [-math.sin(b), -math.cos(b)]])  # east,north -> right,toward the viewer
    X = P[:, :2] @ R.T
    mid = (X.max(0) + X.min(0)) / 2 + np.array(F.get("shift", (0, 0)))
    X -= mid
    ext = X.max(0) - X.min(0)
    U = max(ext[0], ext[1] * F.get("deep", 1.45)) / SPAN
    W = F.get("wid", 1.45) * U
    # where two parts of the lap run side by side, the widened road would lie over itself: ease them apart
    need = W + .46 * U
    ij = np.arange(len(X)); gap_ = np.abs(ij[:, None] - ij[None]); gap_ = np.minimum(gap_, len(X) - gap_) * 4 > 7.5 * U
    for _ in range(160):
        tg = np.roll(X, -2, 0) - np.roll(X, 2, 0); tg /= np.hypot(*tg.T)[:, None]
        dd_ = np.hypot(X[:, None, 0] - X[None, :, 0], X[:, None, 1] - X[None, :, 1])
        dd_ = np.where(gap_ & (np.abs(tg @ tg.T) > .72), dd_, 1e9)
        near_ = dd_.argmin(1); d_ = dd_[ij, near_]; short = np.clip(need - d_, 0, None)
        if short.max() < .02 * U:
            break
        X = X + gaussian_filter1d((X - X[near_]) / np.maximum(d_, 1)[:, None] * (short * .5)[:, None], 5, axis=0, mode="wrap")
    l, r, nr, fr = F["margin"]
    rect = (X[:, 0].min() - l, X[:, 1].min() - fr, X[:, 0].max() + r, X[:, 1].max() + nr)
    def frame(p):  # written out, so that a ring's first and last point stay identical
        p = np.asarray(p)
        return np.column_stack([p[:, 0] * R[0, 0] + p[:, 1] * R[0, 1] - mid[0], p[:, 0] * R[1, 0] + p[:, 1] * R[1, 1] - mid[1]])
    back = lambda p: (np.asarray(p) + mid) @ R
    n = len(X)
    # ---- open the land up around the wider ribbon
    dense = resample(np.column_stack([X, P[:, 2]]), 2.0)
    dn = len(dense); dt = cKDTree(dense[:, :2])
    amp = max(0, W / 2 + .10 * U - F["half"]); tau = max(amp * 2.4, 18)

    def push(pts, scale=1.0):
        pts = np.asarray(pts, float)
        K = 160
        D, J = dt.query(pts, k=K, distance_upper_bound=tau * 5)
        out = np.zeros_like(pts)
        first = None
        used = np.zeros((len(pts), 3), int) - 10 ** 6
        for r_ in range(3):  # up to three separate pieces of road nearby
            mask = np.isfinite(D)
            for u_ in range(r_):
                gap = np.abs(np.where(mask, J, 0) - used[:, u_:u_ + 1]); gap = np.minimum(gap, dn - gap)
                mask &= gap > 45
            has = mask.any(1)
            k_ = np.where(has, mask.argmax(1), 0)
            jj = np.where(has, np.where(np.isfinite(D[np.arange(len(pts)), k_]), J[np.arange(len(pts)), k_], 0), 0)
            used[:, r_] = np.where(has, jj, -10 ** 6)
            v = pts - dense[jj, :2]; dd = np.maximum(np.hypot(*v.T), .5)
            a = np.where(has, amp * np.exp(-np.maximum(dd - F["half"], 0) / tau) * np.minimum(1, dd / F["half"]), 0) * scale
            out += v / dd[:, None] * a[:, None]
        return pts + out

    R0 = box(*rect); big = R0.buffer(60)

    def warp(g):
        g = shapely.segmentize(g, 14)
        g = shapely.transform(g, push)
        return g if g.geom_type.endswith("LineString") else make_valid(g)
    to = lambda g: shapely.transform(g, frame)
    ring = LineString(np.vstack([X, X[:1]]))
    corridor = ring.buffer(W / 2 + .22 * U)
    core = ring.buffer(W / 2 - .05 * U)

    def rings(g, tol=.5, least=20):
        o = []
        for p in polys(g):
            p = p.simplify(tol)
            if p.area < least or p.is_empty or p.geom_type != "Polygon":
                continue
            o.append([ints(np.array(p.exterior.coords)[:-1])] + [ints(np.array(h.coords)[:-1]) for h in p.interiors if Polygon(h).area > 25])
        return o
    # ---- pace: how far round the lap the car is, at even steps of time
    s0 = arc(base); fr_ = np.interp(np.linspace(0, tm[-1], 129), tm, s0 / s0[-1])
    pace = np.round(fr_ * 10000).astype(int)
    # ---- terrain, corrected by what the car measured
    step = .55 * U
    nx, nz = int((rect[2] - rect[0]) / step) + 2, int((rect[3] - rect[1]) / step) + 2
    gx, gz = np.meshgrid(rect[0] + np.arange(nx) * step, rect[1] + np.arange(nz) * step)
    en = back(np.column_stack([gx.ravel(), gz.ravel()]))
    H = elevation(m, en[:, 0], en[:, 1]).reshape(nz, nx)
    H = gaussian_filter(H, F["soft"] / step)
    ot = elevation(m, *(P[:, :2].T))
    ot = gaussian_filter1d(ot, F["soft"] / 4 + 3, mode="wrap")
    z = P[:, 2] + np.median(ot - P[:, 2])
    tr2 = cKDTree(X)
    dd, jj = tr2.query(np.column_stack([gx.ravel(), gz.ravel()]), k=24)
    res = (z - map_coordinates(H, [(X[:, 1] - rect[1]) / step, (X[:, 0] - rect[0]) / step], order=1, mode="nearest"))
    wv = 1 / (dd + 12) ** 2
    H += ((res[jj] * wv).sum(1) / wv.sum(1) * np.exp(-np.maximum(dd[:, 0] - W / 2, 0) / 170)).reshape(nz, nx)
    # ---- water
    water = []
    coast = [LineString(frame(ln)) for _, ln in m.lines(lambda t: t.get("natural") == "coastline")]
    if coast and not F.get("dry"):
        # a coast that stops just short of the edge would leave the sea open: carry loose ends on
        ends = [tuple(np.round(c_.coords[k], 1)) for c_ in coast for k in (0, -1)]
        def on(c_):
            q = np.array(c_.coords)
            if np.hypot(*(q[0] - q[-1])) < 1 or len(q) < 2:
                return c_
            for a_, b_, at_ in ((0, 1, 0), (-1, -2, len(q))):
                if ends.count(tuple(np.round(q[a_], 1))) == 1:
                    v_ = q[a_] - q[b_]
                    q = np.insert(q, 0 if a_ == 0 else len(q), q[a_] + v_ / max(1e-6, np.hypot(*v_)) * 120, 0)
            return LineString(q)
        coast = [on(c_) for c_ in coast]
        far = Polygon(frame(np.array([[-2150, -2150], [2150, -2150], [2150, 2150], [-2150, 2150]])))
        lines = unary_union([c_.intersection(far.buffer(8)) for c_ in coast] + [far.exterior])
        ct = np.vstack([np.column_stack([np.array(c_.coords)[:-1], np.array(c_.coords)[1:]]) for c_ in coast])
        dv = ct[:, 2:] - ct[:, :2]; ln_ = np.hypot(*dv.T); ct, dv = ct[ln_ > 3], dv[ln_ > 3] / ln_[ln_ > 3][:, None]
        # water is on the right of a coastline; this frame has y down, so that is (-y, x)
        side = np.stack([-dv[:, 1], dv[:, 0]], 1) * 1.5; mp = (ct[:, :2] + ct[:, 2:]) / 2
        wetp, dryp = shapely.points(mp + side), shapely.points(mp - side)
        sea = [f_ for f_ in polygonize(lines) if shapely.contains(f_, wetp).sum() > shapely.contains(f_, dryp).sum()]
        sea = unary_union(sea) if sea else None
        if sea is not None and not sea.is_empty:
            piers = [to(g_) for t, g_ in m.areas(lambda t: t.get("man_made") in ("pier", "breakwater", "quay"))] + [LineString(frame(l_)).buffer(1.6 if t.get("man_made") == "pier" else 5) for t, l_ in m.lines(lambda t: t.get("man_made") in ("pier", "breakwater", "groyne")) if not (np.allclose(l_[0], l_[-1]) and len(l_) > 3)]
            water.append((F["sea"], sea.intersection(big), unary_union(piers) if piers else None))
    sea_g = water[0][1] if water else None
    for t, g_ in m.areas(lambda t: t.get("natural") == "water" or t.get("landuse") in ("reservoir", "basin") or t.get("waterway") in ("riverbank", "dock") or t.get("natural") == "bay" and F.get("bay")):
        g_ = to(g_).intersection(big)
        if t.get("intermittent") == "yes" or g_.is_empty or g_.area < 220:
            continue
        if sea_g is not None:
            g_ = g_.difference(sea_g)
        water.append((None, g_, None))
    wout, wmask = [], None
    water.sort(key=lambda q_: (q_[0] is None, -q_[1].area))
    for lvl, g_, pier in water:
        g_ = make_valid(g_.difference(corridor.buffer(-.05 * U) if F.get("over_water") is None else Polygon()))
        g_ = warp(g_)
        g_ = make_valid(g_).intersection(R0).buffer(0)
        if not F.get("over_water"):
            g_ = g_.difference(corridor)
        if pier is not None:
            g_ = g_.difference(warp(pier))
        g_ = unary_union([p for p in polys(g_) if p.area > 160])
        if g_.is_empty:
            continue
        for p in polys(g_):
            if lvl is None:
                ip = np.array(p.exterior.coords)
                hv = map_coordinates(H, [(ip[:, 1] - rect[1]) / step, (ip[:, 0] - rect[0]) / step], order=1, mode="nearest")
                y = float(np.percentile(hv, 12)) - .6
            else:
                y = lvl
            rr = rings(p, .6, 120)
            if rr:
                wout.append({"y": round(y, 1), "r": rr[0]})
        wmask = g_ if wmask is None else wmask.union(g_)
    if sea_g is not None:
        # land behind the shore never dips below the quay
        H = np.maximum(H, F["sea"] + F.get("quay", 1.6))
    # ---- land cover
    land = {}
    for t, g_ in m.areas(lambda t: land_kind(t) is not None):
        g_ = to(g_).intersection(big)
        if g_.is_empty or g_.area < 60:
            continue
        land.setdefault(land_kind(t), []).append(g_)
    lout = []
    for k_ in ("hard", "farm", "grass", "scrub", "sand", "rock", "wood", "pitch", "park", "runway", "pool"):
        if k_ not in land:
            continue
        if k_ in ("pitch", "park", "pool"):
            for g_ in land[k_]:
                g_ = warp(g_).intersection(R0)
                for rr in rings(g_, .5, 40 if k_ != "park" else 260):
                    lout.append([k_, rr])
        else:
            g_ = make_valid(unary_union(land[k_]).buffer(.4)).simplify(1.6)
            for rr in rings(warp(g_).intersection(R0), 1.6, 300):
                lout.append([k_, rr])
    # ---- roads and rails
    rout = []
    walked = ring.buffer(9)
    for t, ln in m.lines(lambda t: t.get("highway") in ROAD or t.get("highway") == "raceway" or t.get("railway") in ("rail", "light_rail", "monorail", "tram") or t.get("aeroway") in ("runway", "taxiway") or t.get("highway") in ("footway", "path", "cycleway")):
        if t.get("tunnel") in ("yes", "building_passage") or t.get("area") == "yes" or t.get("indoor") == "yes":
            continue
        hw = t.get("highway")
        if hw == "raceway" and re.search(r"sopraelevata|anello", t.get("name", ""), re.I):
            cl, wd = 10, 10
        elif hw == "raceway":
            cl, wd = (6, 9) if "kart" not in json.dumps(t).lower() else (6, 6)
        elif t.get("railway"):
            cl, wd = 7, 3
        elif t.get("aeroway"):
            cl, wd = 8, 45 if t["aeroway"] == "runway" else 14
        elif hw in ("footway", "path", "cycleway"):
            cl, wd = 9, 2.2
        else:
            cl, wd = ROAD[hw]
        if t.get("lanes") and cl <= 2:
            wd = max(wd, 3.2 * num(t["lanes"]) + 1)
        g_ = LineString(frame(ln)).intersection(big)
        for s_ in linestrings(g_):
            if s_.length < (12 if cl != 9 else 25):
                continue
            if (cl <= 6 or cl == 10) and s_.intersection(walked).length > .72 * s_.length and cl != 0:
                continue
            q_ = warp(s_).intersection(R0)
            for v in linestrings(q_):
                v = v.simplify(1.0)
                if v.length > 10:
                    rout.append([cl, round(wd * 2), ints(np.array(v.coords), 2)])
    # ---- pit lane as a sideways offset along the centre line
    pit = None
    pl = [LineString(frame(ln)) for t, ln in m.lines(lambda t: re.search(r"pit[ _-]?(lane|entry|exit|entrance|road|in|out)|voie des stands|sortie des stands|boxengasse|boxes|corsia box|ピット", " ".join([t.get("name", ""), t.get("name:en", ""), t.get("raceway", ""), t.get("service", ""), t.get("description", "")]), re.I) is not None and (t.get("highway") or t.get("raceway")))]
    tan = np.roll(X, -2, 0) - np.roll(X, 2, 0); tan /= np.hypot(*tan.T)[:, None]
    nor = np.stack([-tan[:, 1], tan[:, 0]], 1)
    if pl:
        o_, i_ = [], []
        for l_ in pl:
            q_ = np.array(shapely.segmentize(l_, 5).coords); D, J = tr2.query(q_)
            k_ = np.where(J > n / 2, J - n, J); lo_, hi_ = F.get("pitspan", (-n * .64, n * .64)); keep = (D < 90) & (k_ * 4 > lo_) & (k_ * 4 < hi_)
            o_ += list(((q_ - X[J]) * nor[J]).sum(1)[keep]); i_ += list(k_[keep])
        if len(o_) > 12:
            o_, i_ = np.array(o_), np.array(i_)
            sd = np.sign(np.median(o_[np.abs(o_) > 8])) if (np.abs(o_) > 8).any() else 1
            u_ = o_ * sd > 1
            o_, i_ = o_[u_] * sd, i_[u_]
            a_, b_ = int(np.percentile(i_, .5)), int(np.percentile(i_, 99.5))
            if (b_ - a_) * 4 > 250:
                kk = np.arange(a_, b_ + 1); od = np.argsort(i_)
                raw = np.interp(kk, i_[od], o_[od]); raw = gaussian_filter1d(raw, 6)
                pit = (a_, sd, raw)
    if pit is None:
        a_, b_ = -int(300 / 4), int(280 / 4)
        def room(sg):
            v = X[np.arange(a_, b_) % n] + nor[np.arange(a_, b_) % n] * sg * 34
            D, J = tr2.query(v, k=40); k_ = np.where(J > n / 2, J - n, J)
            D = np.where((k_ > a_ - 60) & (k_ < b_ + 60), 1e9, D); return D.min()
        sd = F.get("pitside") or (1 if room(1) >= room(-1) else -1)
        pit = (a_, sd, np.full(b_ - a_ + 1, 18.0))
    a_, sd, raw = pit
    kk = np.arange(len(raw)); ease = lambda v: v * v * (3 - 2 * v)
    ramp = ease(np.clip(kk / 26, 0, 1)) * ease(np.clip(kk[::-1] / 26, 0, 1))
    lo_l = W / 2 + .78 * U
    lane = np.clip(raw * .4 + lo_l * .7, lo_l, 2.6 * U) * ramp
    pit = {"a": int(a_), "s": int(sd), "o": np.round(lane / U * 100).astype(int).tolist()}
    ip = (np.arange(len(raw)) + a_) % n
    pline = X[ip] + nor[ip] * sd * lane[:, None]
    mask = lane > U * 1.2
    pits = LineString(pline).buffer(.55 * U)
    solid = unary_union([corridor, pits])
    # ---- grandstands drawn by hand where the map has none (temporary circuits)
    extra, sout = [], []
    sea_u = unary_union([w_[1] for w_ in water]) if water else None
    big_b = unary_union([q_ for q_ in (to(g_).buffer(0) for t, g_ in m.areas(lambda t: "building" in t)) if q_.area > 900 and q_.intersects(big)]) if F["stands"] else None
    for f0, f1, depth, rise in F["stands"]:
        i0, i1 = int(f0 * n), int(f1 * n)
        ii = np.arange(i0, i1 + 1) % n
        kk_ = np.where(ii > n / 2, ii - n, ii) - a_
        inl = (kk_ >= 0) & (kk_ < len(lane))
        best = None
        for side in (1, -1):
            o1 = np.full(len(ii), W / 2 + .46 * U)
            if side == sd:
                o1 = np.where(inl, np.maximum(o1, lane[np.clip(kk_, 0, len(lane) - 1)] + 2.4 * U), o1)
            A_ = X[ii] + nor[ii] * side * o1[:, None]; B_ = X[ii] + nor[ii] * side * (o1 + depth)[:, None]
            g_ = Polygon(np.vstack([A_, B_[::-1]])).buffer(0)
            if g_.is_empty:
                continue
            bad = [g_.intersection(q_).area / g_.area if q_ is not None else 0 for q_ in (solid, sea_u, big_b)]
            cost = bad[0] * 6 + bad[1] * 1.5 + bad[2] * 1.2 + (.12 if side == sd and inl.any() else 0)
            if bad[0] < .04 and bad[1] < .5 and (best is None or cost < best[0]):
                best = (cost, A_, B_, g_)
        if best is None or best[0] > .9:
            print("   no room for a stand at", f0)
            continue
        _, A_, B_, g_ = best
        extra.append(g_)
        sout.append({"a": ints(A_[::3] if len(A_) > 12 else A_), "b": ints(B_[::3] if len(B_) > 12 else B_), "h": rise})
    # ---- landmarks we model ourselves: clear the site
    marks, clear = {}, []
    for nm, v in F["marks"].items():
        la, lo, rad, yaw = (*v, 0)[:4]
        p = frame(np.array([[(lo - m.lon) * m.kx, (la - m.lat) * m.ky]]))
        if len(v) > 4:
            p = p + np.array(v[4])
        else:
            p = push(p)
        g_ = map_coordinates(H, [(p[:, 1] - rect[1]) / step, (p[:, 0] - rect[0]) / step], order=1, mode="nearest")[0]
        marks[nm] = [round(float(p[0, 0]), 1), round(float(p[0, 1]), 1), round(float(g_), 1), round(float(math.radians(F["look"] - yaw + 90)), 4)]
        if rad:
            clear.append(Point(p[0]).buffer(rad))
    for d_ in F["drop"]:
        clear.append(Point(push(frame(np.array([[(d_[1] - m.lon) * m.kx, (d_[0] - m.lat) * m.ky]])))[0]).buffer(d_[2]))
    clear = unary_union(clear) if clear else None
    # ---- buildings: whole parts where the map has them, moved clear of the ribbon
    parts = [(t, to(g_)) for t, g_ in m.areas(lambda t: "building:part" in t and t["building:part"] != "no")]
    parts = [(t, g_) for t, g_ in parts if g_.intersects(big) and num(t.get("height"), num(t.get("building:levels")) * 3.3) > 0]
    pu = shapely.STRtree([g_ for _, g_ in parts]) if parts else None
    todo = [(t, g_) for t, g_ in parts]
    for t, g_ in m.areas(lambda t: "building" in t and t["building"] not in ("no", "construction", "ruins") or t.get("leisure") in ("bleachers",)):
        g_ = to(g_)
        if not g_.intersects(R0) or g_.area < 14 or t.get("location") == "underground":
            continue
        if pu is not None:
            hit = [parts[i][1] for i in pu.query(g_, predicate="intersects")]
            if hit and unary_union(hit).intersection(g_).area > .42 * g_.area:
                continue
        todo.append((t, g_))
    tun = []
    for t, ln in m.lines(lambda t: t.get("highway") == "raceway" and t.get("tunnel") in ("yes", "covered")):
        D, J = tr2.query(frame(ln)); tun += [int(v) for v in J[D < 25]]
    rows = []
    for t, g_ in todo:
        kd = t.get("building:part") if t.get("building:part") not in (None, "yes") else t.get("building", "yes")
        kd = "grandstand" if t.get("leisure") == "bleachers" or "tribune" in t.get("name", "").lower() or "grandstand" in t.get("name", "").lower() else kd
        kind = KIND.get(kd, 0)
        if t.get("tourism") == "hotel": kind = 3
        if t.get("office") and not kind: kind = 1
        area = g_.area
        hh = num(t.get("height")) or num(t.get("building:levels")) * (3.9 if kind == 1 else 3.3) + (1 if t.get("building:levels") else 0)
        known = hh > 0
        if not hh:
            rs = (abs(math.sin(area * 12.9898 + g_.centroid.x * 78.233)) * 43758.5453) % 1
            lo_, hi_ = F.get("floors", (2, 4))
            hh = (lo_ + (hi_ - lo_) * rs ** 1.4) * 3.3 + 1 if kind == 0 and area > 120 else DEF_H[kind] * (.8 + .5 * rs)
            if area < 45: hh = min(hh, 4)
        mh = num(t.get("min_height")) or num(t.get("building:min_level")) * 3.3
        if hh - mh < 1.2 or clear is not None and clear.contains(g_.representative_point()):
            continue
        for p in polys(g_):
            if p.area < 14: continue
            cn = np.array(p.centroid.coords)
            near_, jn = tr2.query(np.array(p.exterior.coords)); i0 = near_.argmin()
            if near_.min() < 160:
                ref = np.array(p.exterior.coords)[i0:i0 + 1]
                if core.intersects(p) and p.intersection(core).area > .5 * p.area: ref = cn
                mv = (push(ref) - ref)[0]
                p = shapely.transform(p, lambda v: v + mv)
            over = tun and min(abs(int(jn[i0]) - v) for v in tun) < 30 and p.intersects(core)
            if not over and p.intersects(solid):
                for _ in range(14):  # step it back from the road before cutting into it
                    x_ = p.intersection(solid)
                    if x_.is_empty or x_.area < 1.5: break
                    v = np.array(p.centroid.coords)[0] - np.array(x_.centroid.coords)[0]; dl = np.hypot(*v)
                    if dl < 1e-3: break
                    p = shapely.transform(p, lambda q_: q_ + v / dl * .16 * U)
                p = max(polys(make_valid(p.difference(solid))), key=lambda q_: q_.area, default=None)
                if p is None or p.area < 30: continue
            if not R0.contains(p):
                if not R0.contains(p.centroid): continue
                p = max(polys(p.intersection(R0.buffer(-.15 * U))), key=lambda q_: q_.area, default=None)
                if p is None: continue
            if any(e_.intersects(p) and e_.intersection(p).area > .12 * p.area for e_ in extra): continue
            p = p.simplify(.7 if p.area < 900 else 1.1)
            if p.geom_type != "Polygon" or p.area < 14: continue
            dist = float(tr2.query(np.array(p.centroid.coords))[0][0])
            tag = 0
            for bit, rx in ((1, r"pit|garage|paddock"),):
                if re.search(rx, t.get("name", "") + t.get("name:en", ""), re.I) and dist < 90: tag |= bit
            rf = {"flat": 1, "gabled": 2, "hipped": 3, "pyramidal": 4, "dome": 5, "onion": 5, "skillion": 1}.get(t.get("roof:shape"), 0)
            col = t.get("building:colour") or t.get("building:color") or ""
            col = int(col[1:], 16) if re.fullmatch(r"#[0-9a-fA-F]{6}", col) else -1
            score = p.area * (hh - mh) / (1 + (max(0, dist - 120) / 160) ** 1.3)
            rows.append((score, kind, tag, hh, mh, rf, col, p, "over" if over else ""))
    rows.sort(key=lambda r_: -r_[0]); full_n = len(rows); rows = rows[:F["maxb"]]
    bout = []
    for _, kind, tag, hh, mh, rf, col, p, ov in rows:
        ex = np.array(p.exterior.coords)[:-1]
        if Polygon(ex).exterior.is_ccw: ex = ex[::-1]
        ho = [np.array(h_.coords)[:-1] for h_ in p.interiors if Polygon(h_).area > 40]
        bout.append([kind, tag | (2 if ov else 0), round(hh * 5), round(mh * 5), rf, col, ints(ex)] + [ints(h_) for h_ in ho])
    # ---- single trees
    pts = [frame(np.array([[(e["lon"] - m.lon) * m.kx, (e["lat"] - m.lat) * m.ky]]))[0] for e in m.el if e["type"] == "node" and (e.get("tags") or {}).get("natural") == "tree"]
    for t, ln in m.lines(lambda t: t.get("natural") == "tree_row"):
        pts += list(np.array(shapely.segmentize(LineString(frame(ln)), 11).coords))
    tout = []
    if pts:
        pts = push(np.array(pts)); keep = [R0.contains(Point(v)) and not solid.contains(Point(v)) for v in pts]
        pts = pts[np.array(keep)]
        pts = pts[np.argsort(pts[:, 0].round(-1) * 1e4 + pts[:, 1])]
        tout = ints(pts, 2)
    # ---- boats: moored in rows along the quays and piers of a marina
    boats = []
    mar = [to(g_) for t, g_ in m.areas(lambda t: t.get("leisure") == "marina")]
    if mar and wmask is not None:
        mar = unary_union(mar).buffer(25); rs = np.random.default_rng(7); taken = []
        for p in polys(wmask.intersection(mar.buffer(40))):
            for rg in [p.exterior, *p.interiors]:
                ln_ = LineString(rg.coords); s_ = 6.0
                while s_ < ln_.length:
                    big_ = rs.random() < F.get("yachts", .15)
                    len_ = rs.uniform(38, 74) if big_ else rs.uniform(11, 24); bw = len_ * .235 + 2.4
                    a0, a1 = ln_.interpolate(s_), ln_.interpolate(s_ + 1); dv = np.array([a1.x - a0.x, a1.y - a0.y]); dv /= max(1e-6, np.hypot(*dv))
                    hit_ = False
                    for sg in (1, -1):
                        nn = np.array([-dv[1], dv[0]]) * sg; ce = np.array([a0.x, a0.y]) + nn * (len_ / 2 + 2)
                        hull = Polygon([ce + dv * u_ * bw / 2.3 + nn * v_ * len_ / 2 for u_, v_ in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
                        if wmask.contains(hull) and R0.contains(hull) and all(not hull.intersects(h_) for h_ in taken[-400:]):
                            taken.append(hull); boats += [round(float(ce[0]) * 2), round(float(ce[1]) * 2), round(math.atan2(nn[1], nn[0]) * 100), round(len_)]; hit_ = True; break
                    s_ += bw if hit_ else 5
    walls = [ints(np.array(v.coords)) for t, ln in m.lines(lambda t: t.get("barrier") == "city_wall" or t.get("historic") == "citywalls") for v in linestrings(warp(LineString(frame(ln))).intersection(R0))]
    # ---- pack it up
    lo_ = float(H.min()); qz = .2
    hq = np.round((H - lo_) / qz).astype(int); dl = np.diff(hq, axis=1, prepend=0); dl[:, 0] = np.diff(hq[:, 0], prepend=0)
    zz_ = np.where(dl >= 0, dl * 2, -dl * 2 - 1).ravel()
    by = bytearray()
    for v in zz_:
        while v > 127: by.append(v & 127 | 128); v >>= 7
        by.append(int(v))
    out = {
        "v": 1, "key": key, "u": round(U, 4), "w": F.get("wid", 1.45), "look": F["look"], "rect": [round(v, 1) for v in rect], "len": round(float(arc(np.vstack([P, P[:1]]))[-1])),
        "line": ints(X, 40), "alt": np.round(z * 20).astype(int).tolist(), "pace": pace.tolist(), "pit": pit,
        "dem": {"nx": nx, "nz": nz, "step": round(step, 4), "min": round(lo_, 2), "q": qz, "b": base64.b64encode(bytes(by)).decode()},
        "water": wout, "land": lout, "road": rout, "bld": bout, "stand": sout, "tree": tout, "boat": boats, "mark": marks, **({"wall": walls} if walls else {}), "tunnel": sorted(set(tun))[::4] if tun else [],
        "licence": "Map data (c) OpenStreetMap contributors, ODbL 1.0. Terrain: Mapzen/AWS Terrain Tiles.",
    }
    wout.sort(key=lambda q_: -abs(Polygon(np.cumsum(np.array(q_["r"][0]).reshape(-1, 2), 0)).area))
    s_ = json.dumps(out, separators=(",", ":"))
    (OUT / f"{key}.json").write_text(s_)
    import gzip
    print(f"{key:12s} U={U:.1f}m/u rect={rect[2]-rect[0]:.0f}x{rect[3]-rect[1]:.0f}m len={out['len']} dz={z.max()-z.min():.0f} fit={q[1]:.1f}m bld={len(bout)}/{full_n} water={len(wout)} land={len(lout)} road={len(rout)} trees={len(tout)//2} boats={len(boats)//4} pit={'map' if pl else 'guess'} {len(s_)//1024}KB gz {len(gzip.compress(s_.encode()))//1024}KB", flush=True)


def main(keys):
    OUT.mkdir(parents=True, exist_ok=True)
    for k in keys:
        if not (GEO / f"{k}.osm.json").exists():
            print(k, "no map yet"); continue
        build(k)


def georef(key):
    name = SITES[key][0]
    L = laps(name)
    m = Map(key)
    base, tm = close(L[0][1], L[0][2])
    tr = resample(base)
    race = [(ln, 1) for t, ln in m.lines(lambda t: t.get("highway") == "raceway" and "kart" not in (t.get("sport", "") + t.get("name", "")).lower())]
    length = sum(np.hypot(*np.diff(l, axis=0).T).sum() for l, _ in race)
    full = arc(tr)[-1]
    roads = race if length > full * .8 else [(ln, 1) for t, ln in m.lines(lambda t: t.get("highway") in ("raceway", "motorway", "trunk", "primary", "secondary", "tertiary", "residential", "unclassified", "service", "primary_link", "secondary_link", "tertiary_link", "trunk_link", "living_street", "pedestrian", "busway"))]
    A, T, score, med, p95 = fit(tr[:, :2], roads)
    return m, L, base, tm, roads, length > full * .8, A, T, (score, med, p95, math.degrees(math.atan2(A[1, 0], A[0, 0])), math.sqrt(abs(np.linalg.det(A))))


if __name__ == "__main__":
    if sys.argv[1:2] == ["fit"]:
        for k in sys.argv[2:] or SITES:
            if (GEO / f"{k}.osm.json").exists():
                r = georef(k); print(f"{k:12s} raceway={r[5]} score={r[8][0]:.2f} med={r[8][1]:.1f}m p95={r[8][2]:.1f}m rot={r[8][3]:.1f} scale={r[8][4]:.4f}", flush=True)
    else:
        main(sys.argv[1:] or list(SITES))
