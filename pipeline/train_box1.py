"""BOX-1: Pit Wall's own decision-only model (the stand-in for TypeSafe Jev).

Jev answers typed multiple-choice questions with calibrated probabilities
instead of generating text. BOX-1 does the same for the two questions a pit
wall actually asks every lap:

  pit_call   box | stay              (sigmoid head, every car-lap)
  compound   soft | medium | hard | inter | wet   (softmax head, real stops only)

It is a small multi-task MLP written in plain numpy (no framework), trained on
the same features and the same season split as the GBM:
  train 2023–2024 · validate 2025 (early stopping, temperature, threshold) · test 2026
Both heads are temperature-scaled on 2025 so the probabilities mean what they
say; calibration (ECE) is reported on 2026. The weights ship as JSON (~10 KB)
and src/shared/box1.ts runs them in the browser and the Worker.
"""
import json
import os
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.metrics import average_precision_score, roc_auc_score

ROOT = Path(__file__).resolve().parent.parent
TEST_YEAR = int(sys.argv[1]) if len(sys.argv) > 1 else 2026
df = pd.read_csv(ROOT / "data" / "ml" / "features.csv")
META = ["race", "year", "lap", "car", "code", "y", "cat"]
FEATS = [c for c in df.columns if c not in META]
CMPS = ["S", "M", "H", "I", "W"]

# the compound actually fitted at each real stop (label for the second head)
packs = {}
def fitted(row):
    if row.y != 1:
        return -1
    p = packs.get(row.race)
    if p is None:
        p = packs[row.race] = json.loads((ROOT / "public" / "data" / "races" / f"{row.race}.json").read_text())
    car = next(c for c in p["cars"] if c["n"] == row.car)
    i = int(row.lap) + 1
    c = car["cmp"][i] if i < len(car["cmp"]) else None
    return CMPS.index(c) if c in CMPS else -1
df["ncmp"] = [fitted(r) for r in df.itertuples()]

tr, va, te = df[df.year < TEST_YEAR - 1], df[df.year == TEST_YEAR - 1], df[df.year == TEST_YEAR]
fill = tr[FEATS].median()
mu = tr[FEATS].fillna(fill).mean()
sd = tr[FEATS].fillna(fill).std().replace(0, 1)
X = lambda d: ((d[FEATS].fillna(fill) - mu) / sd).clip(-6, 6).values.astype(np.float64)
Xtr, Xva, Xte = X(tr), X(va), X(te)
ytr, yva, yte = tr.y.values, va.y.values, te.y.values
ctr, cva, cte = tr.ncmp.values, va.ncmp.values, te.ncmp.values
print(f"rows train={len(tr)} val={len(va)} test={len(te)}; stops with compound train={int((ctr >= 0).sum())}")

rng = np.random.default_rng(7)
HP = {k: float(v) for k, v in (a.split("=") for a in os.environ.get("BOX1_HP", "").split(",") if a)}  # tuning only
D, H1, H2 = len(FEATS), int(HP.get("h1", 48)), int(HP.get("h2", 24))
def init(i, o):
    return rng.normal(0, np.sqrt(2 / i), (i, o)), np.zeros(o)
P = {}
P["W1"], P["b1"] = init(D, H1)
P["W2"], P["b2"] = init(H1, H2)
P["Wp"], P["bp"] = init(H2, 1)
P["Wc"], P["bc"] = init(H2, len(CMPS))
P["bp"][:] = np.log(ytr.mean() / (1 - ytr.mean()))  # start at the base rate


def forward(P, x):
    a1 = x @ P["W1"] + P["b1"]; h1 = np.maximum(a1, 0)
    a2 = h1 @ P["W2"] + P["b2"]; h2 = np.maximum(a2, 0)
    zp = (h2 @ P["Wp"] + P["bp"])[:, 0]
    zc = h2 @ P["Wc"] + P["bc"]
    return zp, zc, (x, a1, h1, a2, h2)


def softmax(z):
    z = z - z.max(1, keepdims=True); e = np.exp(z); return e / e.sum(1, keepdims=True)


def sig(z):
    return 1 / (1 + np.exp(-z))


def loss_grads(P, x, y, c, lam_c=0.5, l2=None):
    l2 = HP.get("l2", 3e-4) if l2 is None else l2
    """Pit head on every row; compound head only on rows that are real stops (c >= 0)."""
    zp, zc, (x, a1, h1, a2, h2) = forward(P, x)
    wp = (c < 0) | (y >= 0)  # every row trains the pit head except the extra stop rows (y = -1)
    p = sig(zp)
    dzp = np.where(wp, p - np.maximum(y, 0), 0)[:, None] / max(1, wp.sum())
    m = c >= 0
    dzc = np.zeros_like(zc)
    if m.any():
        q = softmax(zc[m]); q[np.arange(m.sum()), c[m]] -= 1
        dzc[m] = lam_c * q / max(1, m.sum())
    g = {"Wp": h2.T @ dzp, "bp": dzp.sum(0), "Wc": h2.T @ dzc, "bc": dzc.sum(0)}
    dh2 = dzp @ P["Wp"].T + dzc @ P["Wc"].T
    da2 = dh2 * (a2 > 0)
    g["W2"], g["b2"] = h1.T @ da2, da2.sum(0)
    dh1 = da2 @ P["W2"].T
    da1 = dh1 * (a1 > 0)
    g["W1"], g["b1"] = x.T @ da1, da1.sum(0)
    for k in ("W1", "W2", "Wp", "Wc"):
        g[k] += l2 * P[k]
    return g


def bce(p, y):
    p = np.clip(p, 1e-7, 1 - 1e-7); return float(-(y * np.log(p) + (1 - y) * np.log(1 - p)).mean())


def ce(z, c):
    m = c >= 0
    if not m.any():
        return 0.0
    q = softmax(z[m]); return float(-np.log(np.clip(q[np.arange(m.sum()), c[m]], 1e-7, 1)).mean())


def train(Xs, ys, cs, epochs, val=None, lr=None, bs=512, bc=64):
    lr = lr or HP.get("lr", 1e-3)
    P_ = {k: v.copy() for k, v in P.items()}
    M = {k: np.zeros_like(v) for k, v in P_.items()}; V = {k: np.zeros_like(v) for k, v in P_.items()}
    best, best_ep, hist, t = (1e9, None), 0, [], 0
    stops = np.where(cs >= 0)[0]
    for ep in range(epochs):
        idx = rng.permutation(len(Xs))
        for s in range(0, len(idx), bs):
            b = idx[s:s + bs]; t += 1
            # every step also sees a fresh batch of real stops for the compound head,
            # without changing the base rate the pit head learns from
            e = rng.choice(stops, bc)
            xb = np.vstack([Xs[b], Xs[e]])
            yb = np.concatenate([ys[b], -np.ones(bc)])
            cb = np.concatenate([np.full(len(b), -1), cs[e]])
            g = loss_grads(P_, xb, yb, cb)
            for k in P_:
                M[k] = 0.9 * M[k] + 0.1 * g[k]; V[k] = 0.999 * V[k] + 0.001 * g[k] ** 2
                P_[k] -= lr * (M[k] / (1 - 0.9 ** t)) / (np.sqrt(V[k] / (1 - 0.999 ** t)) + 1e-8)
        if val is not None:
            zp, zc, _ = forward(P_, val[0])
            l = bce(sig(zp), val[1]) + 0.05 * ce(zc, val[2])
            hist.append(l)
            if l < best[0]:
                best, best_ep = (l, {k: v.copy() for k, v in P_.items()}), ep + 1
    return P_, best, best_ep, hist


# 1) fit on 2023–24, early-stop on 2025
_, (vl, Pbest), best_ep, hist = train(Xtr, ytr, ctr, 60, val=(Xva, yva, cva))
print(f"best epoch {best_ep}  val loss {vl:.4f}")


def fit_temperature(z, target, kind):
    best = (1e9, 1.0)
    for T in np.linspace(0.5, 3, 126):
        l = bce(sig(z / T), target) if kind == "bin" else ce(z / T, target)
        if l < best[0]:
            best = (l, float(T))
    return best[1]


def best_threshold(y, p):
    best = (0, 0.5)
    for t in np.linspace(0.05, 0.9, 86):
        pr = p >= t; tp = (pr & (y == 1)).sum()
        f1 = 2 * tp / max(1, pr.sum() + (y == 1).sum())
        if f1 > best[0]:
            best = (f1, float(t))
    return best[1]


zp_va, zc_va, _ = forward(Pbest, Xva)
Tp, Tc = fit_temperature(zp_va, yva, "bin"), fit_temperature(zc_va, cva, "cat")
thr = best_threshold(yva, sig(zp_va / Tp))
print(f"temperature pit={Tp:.2f} compound={Tc:.2f} threshold={thr:.2f}")

# 2) refit on 2023–25 for the validated number of epochs, keep T and threshold
Xtrva = np.vstack([Xtr, Xva]); ytrva = np.concatenate([ytr, yva]); ctrva = np.concatenate([ctr, cva])
Pf, _, _, _ = train(Xtrva, ytrva, ctrva, best_ep)

# 3) evaluate once on the held-out season
zp, zc, _ = forward(Pf, Xte)
pt, pc = sig(zp / Tp), softmax(zc / Tc)
raw = sig(zp)


def ece(p, y, k=10):
    bins = np.clip((p * k).astype(int), 0, k - 1); e = 0.0
    for b in range(k):
        m = bins == b
        if m.any():
            e += m.mean() * abs(p[m].mean() - y[m].mean())
    return float(e)


bins = np.clip((pt * 10).astype(int), 0, 9)
rel = [[float(pt[bins == k].mean()) if (bins == k).any() else None, float(yte[bins == k].mean()) if (bins == k).any() else None, int((bins == k).sum())] for k in range(10)]
mc = cte >= 0
cacc = float((pc[mc].argmax(1) == cte[mc]).mean()) if mc.any() else None
report = {
    "name": "box-1", "trained_on": f"2023–{TEST_YEAR - 1}", "epochs": best_ep, "threshold": thr,
    "temperature": {"pit_call": Tp, "compound": Tc},
    "params": int(sum(v.size for v in Pf.values())),
    "test_auc_roc": float(roc_auc_score(yte, pt)), "test_auc_pr": float(average_precision_score(yte, pt)),
    "test_ece": ece(pt, yte), "test_ece_uncalibrated": ece(raw, yte),
    "test_compound_acc_at_real_stops": cacc, "test_compound_n": int(mc.sum()),
    "reliability": rel, "val_curve": [round(h, 5) for h in hist],
}
print(json.dumps({k: v for k, v in report.items() if k not in ("reliability", "val_curve")}, indent=1))
r6 = lambda a: np.round(a, 5).tolist()
if HP:
    sys.exit(0)
model = {
    "name": "box-1", "version": 1, "trained_on": report["trained_on"], "features": FEATS, "compounds": CMPS,
    "fill": r6(fill.values), "mu": r6(mu.values), "sd": r6(sd.values),
    "W1": r6(Pf["W1"]), "b1": r6(Pf["b1"]), "W2": r6(Pf["W2"]), "b2": r6(Pf["b2"]),
    "Wp": r6(Pf["Wp"][:, 0]), "bp": float(Pf["bp"][0]), "Wc": r6(Pf["Wc"]), "bc": r6(Pf["bc"]),
    "Tp": Tp, "Tc": Tc, "threshold": thr,
}
(ROOT / "public" / "data" / "model" / "box1.json").write_text(json.dumps(model, separators=(",", ":")))
(ROOT / "data" / "ml" / "box1_report.json").write_text(json.dumps(report, indent=1))
print("wrote public/data/model/box1.json", round(len(json.dumps(model, separators=(",", ":"))) / 1024, 1), "KB")
