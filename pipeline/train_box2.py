"""BOX-1 v2: three small networks that read the whole grid.

  when    will this car stop at the end of each of the next 12 laps?   one car at a time
  tyre    which tyre would it take?                                    attention across the grid
  finish  who finishes where?                                          attention across the grid

Inputs come from scripts/export-grid.ts, which calls the same gridAt() the site
runs. Everything was chosen on 2023-2025, always predicting later races from
earlier ones. This file never opens 2026: the test is scripts/backtest.ts.

  python pipeline/train_box2.py cv     score it on 2024-25, half a season at a time
  python pipeline/train_box2.py cv swap    the same with attention for `when` and without it for the others
  python pipeline/train_box2.py fit    train on 2023-25 and write the model
  UNTIL=2024 ... fit                   the same without 2025, to rehearse the test on it
  SEED=1 ... fit                       from another starting point, to see how much that matters
"""
import json
import os
import sys
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from sklearn.metrics import average_precision_score

torch.set_num_threads(int(os.environ.get("THREADS", "2")))
ROOT = Path(__file__).resolve().parent.parent
D = ROOT / "data" / "ml" / "grid"
INDEX = json.loads((D / "index.json").read_text())
CAR, PAIR_NAMES, LABELS, RACES = INDEX["features"], INDEX["pair"], INDEX["labels"], INDEX["races"]
R, M, K = INDEX["rows"], INDEX["max"], INDEX["horizon"]
LAST_YEAR = 2025
SWAP = "swap" in sys.argv  # give each task the other kind of network, to see what attention is worth


def read(name, dtype, *shape):
    """The laps, then the same laps asked again under a new safety car."""
    return np.concatenate([np.fromfile(D / f"{p}{name}.bin", dtype).reshape(-1, *shape) for p in ("", "late_")])


X, PAIR = read("x", np.float32, M, len(CAR)), read("pair", np.float32, M, M, len(PAIR_NAMES))
SEEN, Y = read("seen", np.uint8, M, M).astype(bool), read("y", np.int16, M, len(LABELS)).astype(int)
Y = {k: Y[..., i] for i, k in enumerate(LABELS)}
VALID, AT = Y["ci"] >= 0, {f: i for i, f in enumerate(CAR)}
RACE, LAP = np.zeros(len(X), int), np.zeros(len(X), int)
for k, r in enumerate(RACES):
    s = slice(r["first"], r["first"] + r["rows"])
    RACE[s], LAP[s] = k, np.arange(1, r["rows"] + 1)
for i, l in enumerate(INDEX["late"]):
    RACE[R + i], LAP[R + i] = l["race"], l["lap"]
LAPS = np.array([r["laps"] for r in RACES])[RACE]
DEV = [k for k, r in enumerate(RACES) if r["year"] <= LAST_YEAR]


def rows_of(races, late=False):
    a = np.concatenate([np.arange(RACES[k]["first"], RACES[k]["first"] + RACES[k]["rows"]) for k in races])
    return np.concatenate([a, R + np.array([i for i, l in enumerate(INDEX["late"]) if l["race"] in set(races)], int)]) if late else a


def rolling():
    """Predict each half season from every race before it."""
    a, b = [[k for k in DEV if RACES[k]["year"] == y] for y in (LAST_YEAR - 1, LAST_YEAR)]
    return [([k for k in DEV if k < h[0]], h) for h in (a[: len(a) // 2], a[len(a) // 2 :], b[: len(b) // 2], b[len(b) // 2 :])]


# ---------------------------------------------------------------- the networks
class When(nn.Module):
    """One car at a time."""

    def __init__(s, n, d=32, h=32, out=K):
        super().__init__()
        s.enc, s.mix, s.head = nn.Linear(n, d), nn.Linear(d, h), nn.Linear(h, out)

    def forward(s, x, *_):
        return s.head(F.relu(s.mix(F.relu(s.enc(x)))))


class Field(nn.Module):
    """One round of attention. Every car asks the others; gaps and places bias who it listens to,
    and it can also listen to nobody."""

    def __init__(s, n, out, d=24, heads=3, dh=8, h=32, drop=0.2):
        super().__init__()
        g = len(PAIR_NAMES)
        s.H, s.dh, s.drop = heads, dh, nn.Dropout(drop)
        s.enc, s.q, s.k, s.v = nn.Linear(n, d), nn.Linear(d, heads * dh), nn.Linear(d, heads * dh), nn.Linear(d, heads * dh)
        s.pb, s.pv = nn.Linear(g, heads, bias=False), nn.Linear(g, heads * dh, bias=False)
        s.nobody = nn.Parameter(torch.zeros(heads))
        s.mix, s.head = nn.Linear(d + heads * dh, h), nn.Linear(h, out)

    def forward(s, x, pair, seen, valid):
        B, n, _ = x.shape
        h = s.drop(F.relu(s.enc(x)))
        q, k, v = (f(h).view(B, n, s.H, s.dh) for f in (s.q, s.k, s.v))
        a = torch.einsum("bihd,bjhd->bijh", q, k) / s.dh**0.5 + s.pb(pair)
        ok = seen & valid[:, None] & ~torch.eye(n, dtype=torch.bool)
        w = torch.cat([a.masked_fill(~ok[..., None], -1e9), s.nobody.expand(B, n, 1, s.H)], 2).softmax(2)[:, :, :n]
        c = torch.einsum("bijh,bjhd->bihd", w, v) + torch.einsum("bijh,bijhd->bihd", w, s.pv(pair).view(B, n, n, s.H, s.dh))
        s.watch = w
        return s.head(s.drop(F.relu(s.mix(torch.cat([h, c.reshape(B, n, -1)], -1)))))


FRONT = [6, 3, 3, 1, 1, 1, 0.5, 0.5, 0.5, 0.5] + [0.2] * 20


def order_loss(score, place, use):
    """Plackett-Luce: the winner is drawn from the field in proportion to exp(score), then second from
    the rest, and so on. The front places count for more; cars that later retired are left out."""
    o = torch.where(use, place, 999).argsort(1)
    s, m = score.gather(1, o), use.gather(1, o)
    s = s.masked_fill(~m, -1e9)
    top = torch.tensor(FRONT[:M])
    return ((torch.logcumsumexp(s.flip(1), 1).flip(1) - s) * m * top).sum(1).div(m.sum(1).clamp(min=1)).mean()


PER_LAP = {"leader_per_lap", "ahead_per_lap", "behind_per_lap"}
NOT_WHEN = {"grid", "gained"} | PER_LAP
NOT_TYRE = {"grid", "gained", "pace_recent", "pace_race"} | PER_LAP
TASKS = dict(
    when=dict(features=[f for f in CAR if f not in NOT_WHEN], ranges=4, epochs=12, batch=16, lr=1e-3, wd=0.1, noise=0.2, late=True),
    tyre=dict(features=[f for f in CAR if f not in NOT_TYRE], ranges=0, epochs=7, batch=32, lr=2e-3, wd=0.01, noise=0.1, late=False),
    finish=dict(features=CAR, ranges=0, epochs=12, batch=32, lr=2e-3, wd=0.01, noise=0.1, late=False),
)


def encode(x, mu, sd, knots):
    """Standardise; for `when`, also cut each input into ranges so each gets its own slope."""
    z = np.clip((x - mu) / sd, -6, 6)
    if not knots:
        return z.astype(np.float32)
    out = [z * 0.5]
    for j, k in enumerate(knots):
        for a, b in zip(k[:-1], k[1:]) if k is not None else []:
            out.append(np.clip((x[..., j : j + 1] - a) / (b - a), 0, 1) - 0.5)
    return np.concatenate(out, -1).astype(np.float32)


def fit(task, races, seed):
    t, timing = TASKS[task], task in ("when", "policy")  # policy: a smaller timing network, for pipeline/fit_race.py
    torch.manual_seed(seed)
    rng = np.random.default_rng(seed)
    rows = rows_of(races, t["late"])
    x, valid = X[rows][:, :, [AT[f] for f in t["features"]]], VALID[rows]
    mu, sd, knots = x[valid].mean(0), x[valid].std(0) + 1e-3, None
    if t["ranges"]:
        cut = lambda v: None if len(np.unique(v)) <= 2 else np.unique(np.quantile(v, np.linspace(0, 1, t["ranges"] + 1)))
        knots = [cut(x[valid][:, j]) for j in range(x.shape[-1])]
    x = torch.tensor(encode(x, mu, sd, knots))
    pair, seen, ok = torch.tensor(PAIR[rows]), torch.tensor(SEEN[rows]), torch.tensor(valid)
    y = {k: torch.tensor(v[rows]) for k, v in Y.items()}
    outs = dict(tyre=5, finish=1).get(task, K)
    net = Field(x.shape[-1], outs) if timing == SWAP else When(x.shape[-1], *((24, 16) if task == "policy" else (32, 32)), outs)
    if timing:
        nn.init.constant_(net.head.bias, -3.6)  # start from how rare a stop is
    net.mu, net.sd, net.knots, net.task = mu, sd, knots, task
    opt = torch.optim.AdamW(net.parameters(), t["lr"], weight_decay=t["wd"])
    steps = t["epochs"] * (len(rows) // t["batch"])
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, t["lr"], total_steps=steps + 1, pct_start=0.1)
    smooth, n = {k: v.detach().clone() for k, v in net.state_dict().items()}, 0
    laps = torch.arange(1, K + 1)
    near = torch.tensor([1.0] + [0.0] * (K - 1) if task == "policy" else [1.0] * 5 + [0.5] * (K - 5))
    net.train()
    for _ in range(t["epochs"]):
        order = rng.permutation(len(rows))
        for i in range(0, len(rows) - t["batch"] + 1, t["batch"]):
            b = torch.tensor(order[i : i + t["batch"]])
            sb = seen[b] if timing and not SWAP else seen[b] & (torch.rand(len(b), M, M) > 0.15)  # hide some rivals
            z = net(x[b] + t["noise"] * torch.randn_like(x[b]), pair[b], sb, ok[b])
            stop, known = y["stop_in"][b], y["seen_for"][b]
            if timing:  # each lap until the stop is a "no", the stop is a "yes", the rest is unknown
                w = (ok[b][..., None] & (laps <= known[..., None])) * near
                loss = (F.binary_cross_entropy_with_logits(z, (laps == stop[..., None]).float(), reduction="none") * w).sum() / w.sum()
            elif task == "tyre":  # the tyre at the next stop, counting laps close to it most
                m = ok[b] & (y["next_tyre"][b] >= 0) & (stop > 0)
                if not m.any():
                    continue
                w = torch.where(stop[m] == 1, 1.0, 0.6 / stop[m].float())
                loss = (F.cross_entropy(z[m], y["next_tyre"][b][m], reduction="none") * w).sum() / w.sum()
            else:
                loss = order_loss(z[..., 0], y["finish"][b], ok[b] & (y["finish"][b] > 0) & (y["dnf"][b] == 0))
            opt.zero_grad()
            loss.backward()
            nn.utils.clip_grad_norm_(net.parameters(), 1.0)
            opt.step()
            sched.step()
            n += 1
            keep = min(0.995, (1 + n) / (10 + n))
            with torch.no_grad():
                for k, v in net.state_dict().items():
                    smooth[k].mul_(keep).add_(v, alpha=1 - keep)
    net.load_state_dict(smooth)
    if task == "finish":  # a loss that leans on the front places leaves the odds a little timid; 1.15 was best on 2024-25
        with torch.no_grad():
            net.head.weight.mul_(1.15)
            net.head.bias.mul_(1.15)
    return net.eval()


def predict(net, rows):
    x = torch.tensor(encode(X[rows][:, :, [AT[f] for f in TASKS[net.task]["features"]]], net.mu, net.sd, net.knots))
    with torch.no_grad():
        return np.concatenate([net(x[i : i + 256], *(torch.tensor(a[rows[i : i + 256]]) for a in (PAIR, SEEN, VALID))).numpy() for i in range(0, len(rows), 256)]).astype(float)


# ---------------------------------------------------------------- scoring
sig = lambda z: 1 / (1 + np.exp(-z))


def log_loss(p, y):
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return float(-(y * np.log(p) + (1 - y) * np.log(1 - p)).mean())


def scored(rows):
    """The car-laps scripts/backtest.ts asks about."""
    return VALID[rows] & (LAP[rows][:, None] <= LAPS[rows][:, None] - 2) & (LAP[rows][:, None] <= Y["last_lap"][rows] - 1)


def event_f1(rows, call):
    """Same rule as scripts/backtest.ts: a run of calls counts once, and is right if a real stop is within two laps."""
    i, j = np.where(scored(rows))
    W = 90
    at = (RACE[rows][i] * 24 + Y["ci"][rows[i], j]) * W + LAP[rows][i] + 3
    real, on = np.zeros((len(RACES) + 1) * 24 * W, bool), np.zeros((len(RACES) + 1) * 24 * W, bool)
    real[at + 1], on[at] = Y["stop_in"][rows][i, j] == 1, call[i, j]
    start = on.copy()
    start[1:] &= ~on[:-1]
    e, a = np.where(start)[0], np.where(real)[0]
    hit, got = np.any([real[e + 1 + d] for d in range(-2, 3)], 0), np.any([start[a + d - 1] for d in range(-2, 2)], 0)
    p, r = hit.mean() if len(e) else 0, got.mean()
    return 2 * p * r / max(1e-9, p + r), p, r


def rules(rows):
    """The two calls made by rule: the wrong kind of tyre for the weather, and a second dry tyre before the end."""
    x = X[rows]
    return (x[..., AT["wrong_tyre"]] > 0.4) | ((x[..., AT["must_change"]] > 0) & ((LAPS[rows] - LAP[rows])[:, None] <= 3))


def threshold(rows, p):
    ts = np.quantile(p[scored(rows)], np.linspace(0.85, 0.995, 40))
    f = np.array([event_f1(rows, (p >= t) | rules(rows))[0] for t in ts])
    s = np.convolve(np.pad(f, 2, mode="edge"), np.ones(5) / 5, "valid")  # smoothed, so one lucky value can't win
    return float(ts[s.argmax()]), float(s.max())


def retire_rate(races):
    """How often a running car retires, per lap."""
    r = rows_of(races)
    gone = sum(len({int(c) for c, d in zip(Y["ci"][q][VALID[q]], Y["dnf"][q][VALID[q]]) if d}) for q in (rows_of([k]) for k in races))
    return gone / VALID[r].sum()


def place_odds(rows, s, retire):
    """Same as placeOdds() in src/shared/box2.ts: strength plus Gumbel luck, and anyone may retire."""
    v, run = VALID[rows], ((1 - retire) ** (LAPS[rows] - LAP[rows]))[:, None]
    s, win, podium = np.where(v, s, -1e9), np.zeros((len(rows), M)), np.zeros((len(rows), M))
    for i in range(M):
        for u in np.arange(-3, 16, 0.5):
            b = np.where(v, -run * np.expm1(-np.exp(np.clip(s - s[:, i : i + 1], -500, 500) - u)), 0)
            b[:, i] = 0
            none, one, two = np.ones(len(rows)), np.zeros(len(rows)), np.zeros(len(rows))
            for j in range(M):
                none, one, two = none * (1 - b[:, j]), one * (1 - b[:, j]) + none * b[:, j], two * (1 - b[:, j]) + one * b[:, j]
            g = np.exp(-u - np.exp(-u)) * 0.5
            win[:, i] += g * none
            podium[:, i] += g * (none + one + two)
    d = np.clip(s[:, None] - s[:, :, None], -50, 50)
    return np.where(v, run * win, 0), np.clip(np.where(v, run * podium, 0), 0, 1), 0.5 + (sig(d) * v[:, None]).sum(2)


def score(rows, when=None, tyre=None, finish=None):
    out, m, stop, known = {}, scored(rows), Y["stop_in"][rows], Y["seen_for"][rows]
    if when is not None:
        h = sig(when)
        laps = np.arange(1, K + 1)
        t, f, p, r = *threshold(rows, h[..., 0]), 0, 0
        f, p, r = event_f1(rows, (h[..., 0] >= t) | rules(rows))
        seen = VALID[rows][..., None] & (laps <= known[..., None])
        out |= dict(log_loss=log_loss(h[..., 0][m], stop[m] == 1), auc_pr=float(average_precision_score(stop[m] == 1, h[..., 0][m])), hazard=log_loss(h[seen], (laps == stop[..., None])[seen]), event_f1=f, precision=p, recall=r, threshold=t)
    if tyre is not None:
        x, q = X[rows], m & (stop == 1) & (Y["next_tyre"][rows] >= 0)
        w = x[..., AT["wet_tyre"]]
        wet = np.where(w > 0, 1 - x[..., AT["wrong_tyre"]], x[..., AT["wrong_tyre"]]) > 0.4
        z = np.where((np.arange(5) >= 3) == wet[..., None], tyre, -99)
        e = np.exp(z - z.max(-1, keepdims=True))
        e /= e.sum(-1, keepdims=True)
        out |= dict(tyre=float((e[q].argmax(-1) == Y["next_tyre"][rows][q]).mean()), tyre_ce=float(-np.log(np.clip(e[q][np.arange(q.sum()), Y["next_tyre"][rows][q]], 1e-4, 1)).mean()))
    if finish is not None:
        w, p, e = place_odds(rows, finish[..., 0], 0.002)
        place = Y["finish"][rows]
        v = VALID[rows] & (place > 0)
        out |= dict(win=float(-np.log(np.clip(w[(place == 1) & v], 1e-6, 1)).mean()), podium=log_loss(p[v], place[v] <= 3), places_off=float(np.abs(e - place)[v].mean()))
    return out


# ---------------------------------------------------------------- export
def sf(v, n=5):
    return float(f"{v:.{n}g}")


def rounded(net):
    """Round the weights first, so the numbers we check against are the ones we ship."""
    with torch.no_grad():
        for p in net.parameters():
            p.copy_(torch.tensor(np.vectorize(lambda v: sf(v, 3))(p.numpy()), dtype=torch.float32))
    net.mu, net.sd = np.vectorize(sf)(net.mu), np.vectorize(sf)(net.sd)
    if net.knots:
        net.knots = [None if k is None or len(k) < 2 else np.vectorize(sf)(k) for k in net.knots]
    return net


def export(net):
    m = lambda a: [[sf(v, 3) for v in r] for r in np.atleast_2d(a.detach().numpy())]
    v = lambda a: [sf(x, 3) for x in a.detach().numpy()]
    layer = lambda l: dict(W=m(l.weight.T), b=v(l.bias))
    base = dict(features=TASKS[net.task]["features"], mu=[sf(x) for x in net.mu], sd=[sf(x) for x in net.sd])
    if isinstance(net, When):
        return base | dict(knots=[None if k is None else [sf(x) for x in k] for k in net.knots], W0=m(net.enc.weight.T), b0=v(net.enc.bias), layers=[layer(net.mix), layer(net.head)])
    return base | dict(heads=net.H, dim=net.dh, enc=layer(net.enc), q=layer(net.q), k=layer(net.k), v=layer(net.v), pb=m(net.pb.weight.T), pv=m(net.pv.weight.T), nobody=v(net.nobody), mix=layer(net.mix), head=layer(net.head))


def main():
    if "cv" in sys.argv:
        name = "box2_cv_swap.json" if SWAP else "box2_cv.json"
        tasks = [t for t in TASKS if t in sys.argv] or list(TASKS)
        seeds, folds = range(int(os.environ.get("SEEDS", "5"))), rolling()
        rows = np.concatenate([rows_of(te) for _, te in folds])
        runs = {t: [np.concatenate([predict(fit(t, tr, s), rows_of(te)) for tr, te in folds]) for s in seeds] for t in tasks}
        each = [score(rows, **{t: runs[t][s] for t in tasks}) for s in seeds]
        rep = {k: [round(float(np.mean([e[k] for e in each])), 4), round(float(np.std([e[k] for e in each])), 4)] for k in each[0]}
        print(json.dumps(rep))
        if len(tasks) < len(TASKS):
            return
        thr = float(np.mean([e["threshold"] for e in each]))
        (ROOT / "data" / "ml" / name).write_text(json.dumps(dict(races=len({k for _, te in folds for k in te}), seeds=len(seeds), mean_and_spread=rep, threshold=round(thr, 3)), indent=1))
    if "fit" in sys.argv:
        cv = json.loads((ROOT / "data" / "ml" / "box2_cv.json").read_text())
        until = int(os.environ.get("UNTIL", LAST_YEAR))
        races = [k for k in DEV if RACES[k]["year"] <= until]
        seed = int(os.environ.get("SEED", 0))
        nets = {t: rounded(fit(t, races, seed)) for t in TASKS}
        size = sum(p.numel() for n in nets.values() for p in n.parameters())
        model = dict(name="box-1", version=2, trained_on=f"2023–{until}", params=size, compounds=INDEX["compounds"], pair=PAIR_NAMES, horizon=K, threshold=cv["threshold"], retire=sf(retire_rate(races), 3), **{t: export(n) for t, n in nets.items()})
        # what a typical car adds to each unit of the first layer: the yardstick for explanations
        w, rows = nets["when"], rows_of(races)
        x = encode(X[rows][VALID[rows]][:, [AT[f] for f in TASKS["when"]["features"]]], w.mu, w.sd, w.knots).mean(0)
        W, n, at = w.enc.weight.detach().numpy().T, len(w.mu), len(w.mu)
        typical = []
        for i in range(n):
            e = x[i] * W[i]
            for _ in range(len(w.knots[i]) - 1 if w.knots[i] is not None else 0):
                e, at = e + x[at] * W[at], at + 1
            typical.append([sf(v, 3) for v in e])
        model["typical"] = typical
        out = ROOT / "public" / "data" / "model" / "box2.json" if until == LAST_YEAR and not seed else D / f"box2_{until}{f'_seed{seed}' if seed else ''}.json"
        out.write_text(json.dumps(model, separators=(",", ":"), ensure_ascii=False))
        print(f"{size} parameters, {out.stat().st_size / 1024:.0f} KB")
        if until < LAST_YEAR or seed:
            return
        # answers to check the TypeScript against, from races it was trained on
        pick = [rows_of([k])[l] for k, l in ((3, 20), (30, 11), (47, 33), (60, 45), (69, 5))]
        z = {t: predict(n, np.array(pick)) for t, n in nets.items()}
        check = [dict(race=RACES[RACE[r]]["id"], lap=int(LAP[r]), cars=[dict(ci=int(Y["ci"][r, j]), when=[round(float(v), 6) for v in z["when"][i, j]], tyre=[round(float(v), 6) for v in z["tyre"][i, j]], finish=round(float(z["finish"][i, j, 0]), 6)) for j in np.where(VALID[r])[0]]) for i, r in enumerate(pick)]
        (ROOT / "test" / "box2.parity.json").write_text(json.dumps(check, separators=(",", ":")))


if __name__ == "__main__":
    main()
