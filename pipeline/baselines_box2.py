"""The simple things BOX-1 v2 has to beat, fitted on the same seasons.

  lasting   how long each tyre usually lasts: chance of a stop by tyre and age
  order     "it stays like this": how often each place, at each stage, becomes a win or a podium
  logistic  place, gap to the leader and laps left
  trees     LightGBM on exactly the inputs the networks get

  python pipeline/baselines_box2.py [last training year]
"""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
args = [a for a in sys.argv[1:] if a.isdigit()]
YEAR = int(args[0]) if args else 2025
OUT = ROOT / "data" / "ml" / ("box2_baselines.json" if YEAR == 2025 else f"grid/box2_baselines_{YEAR}.json")

if "trees" in sys.argv:  # its own process: LightGBM and PyTorch each bring an OpenMP and can't share one
    import lightgbm as lgb

    d = np.load(ROOT / "data" / "ml" / "grid" / "trees.npz")
    p = dict(objective="binary", learning_rate=0.03, num_leaves=31, min_data_in_leaf=60, feature_fraction=0.85, bagging_fraction=0.85, bagging_freq=1, lambda_l2=2.0, verbose=-1, seed=7, num_threads=3)
    grow = lambda m: lgb.train(p, lgb.Dataset(d["x"][m], d["y"][m]), 120)
    ahead = np.concatenate([grow(d["fold"] < f).predict(d["x"][d["fold"] == f]) for f in range(1, 5)])
    trees = []
    for t in grow(d["fold"] >= 0).dump_model()["tree_info"]:
        nodes = []

        def walk(n):
            i = len(nodes)
            nodes.append(None)
            if "leaf_value" in n:
                nodes[i] = [-1, 0, 0, 0, round(n["leaf_value"], 6), 0]
            else:
                l, r = walk(n["left_child"]), walk(n["right_child"])
                nodes[i] = [n["split_feature"], round(n["threshold"], 6), l, r, 0, 1]
            return i

        walk(t["tree_structure"])
        trees.append(nodes)
    np.save(ROOT / "data" / "ml" / "grid" / "trees.npy", ahead)
    (ROOT / "data" / "ml" / "grid" / "trees.json").write_text(json.dumps(trees))
    sys.exit()

import torch  # noqa: E402

import train_box2 as T  # noqa: E402

races = [k for k in T.DEV if T.RACES[k]["year"] <= YEAR]
rows = T.rows_of(races)
v, x, place = T.VALID[rows], T.X[rows], T.Y["finish"][rows]

# ---- how long a tyre lasts, smoothed towards the average chance
age, tyre = np.clip((x[..., T.AT["age"]] * 20).round().astype(int), 0, 59), np.argmax(x[..., [T.AT[f] for f in ("soft", "medium", "hard", "wet_tyre")]], -1)
known, stop = v & (T.Y["seen_for"][rows] >= 1), T.Y["stop_in"][rows] == 1
base, lasting = stop[known].mean(), []
for c in range(4):
    n = np.array([(known & (tyre == c) & (abs(age - a) <= 1)).sum() for a in range(60)])
    s = np.array([(known & stop & (tyre == c) & (abs(age - a) <= 1)).sum() for a in range(60)])
    lasting.append(((s + 20 * base) / (n + 20)).round(5).tolist())

# ---- the order holds
stage, pos = np.minimum((x[..., T.AT["progress"]] * 8).astype(int), 7), np.arange(T.M)[None].repeat(len(rows), 0)
order = [[[], []] for _ in range(8)]
for b in range(8):
    for q in range(T.M):
        m = v & (place > 0) & (stage == b) & (pos == q)
        order[b][0].append(round(((place[m] == 1).sum() + 0.02) / (m.sum() + 1), 5))
        order[b][1].append(round(((place[m] <= 3).sum() + 0.06) / (m.sum() + 1), 5))


# ---- place, gap and laps left
def simple(r):
    p, gap = np.maximum(T.X[r][..., T.AT["position"]] * 20, 1), np.expm1(T.X[r][..., T.AT["gap_leader"]] * 4)
    left, done = T.X[r][..., T.AT["laps_left"]] * 50, T.X[r][..., T.AT["progress"]]
    b = [p / 10, np.log(p), np.minimum(gap, 100) / 30, np.minimum(gap / np.maximum(left, 1), 8)]
    return np.stack(b + [q * done for q in b] + [q * done**4 for q in b], -1).astype(np.float32)


f, w = torch.tensor(simple(rows)), torch.zeros(12, requires_grad=True)
opt = torch.optim.Adam([w], 0.05)
use = torch.tensor(v & (place > 0) & (T.Y["dnf"][rows] == 0))
for _ in range(400):
    loss = T.order_loss((f * w).sum(-1), torch.tensor(place), use) + 1e-4 * (w**2).sum()
    opt.zero_grad()
    loss.backward()
    opt.step()

# ---- the same trees as before, given the same inputs and the same way of choosing a threshold
fold = np.full(len(T.RACES), 0 if YEAR == 2025 else -1)
halves = [h for _, h in T.rolling()]
for n, h in enumerate(halves):
    fold[h] = n + 1
use = np.concatenate([T.rows_of([k for k in T.DEV if fold[k] == n]) for n in range(5)]) if YEAR == 2025 else rows
i, j = np.where(T.scored(use))
if YEAR < 2025:  # rehearsal: the last training year stands in, split in two
    fold = np.array([0 if r["year"] < YEAR else 1 + (n % 4) for n, r in enumerate(T.RACES)])
np.savez(T.D / "trees.npz", x=T.X[use][i, j], y=(T.Y["stop_in"][use][i, j] == 1).astype(np.float32), fold=fold[T.RACE[use]][i])
subprocess.run([sys.executable, __file__, "trees"], check=True)
later = fold[T.RACE[use]] >= 1
p = np.zeros((later.sum(), T.M))
order_of = np.argsort(fold[T.RACE[use]][i][fold[T.RACE[use]][i] >= 1], kind="stable")
flat = np.zeros(len(order_of))
flat[order_of] = np.load(T.D / "trees.npy")
back = np.cumsum(later) - 1
sel = later[i]
p[back[i[sel]], j[sel]] = flat
thr, f1 = T.threshold(use[later], p)
print(f"trees: threshold {thr:.3f}, event F1 {f1:.3f} on later seasons")
OUT.write_text(json.dumps(dict(trained_on=f"2023–{YEAR}", lasting=lasting, order=order, logistic=[round(float(q), 5) for q in w.detach()], trees=dict(name="trees-v2", features=T.CAR, threshold=round(thr, 3), trees=json.loads((T.D / "trees.json").read_text()))), separators=(",", ":")))
print(OUT, OUT.stat().st_size // 1024, "KB")
