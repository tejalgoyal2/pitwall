"""Fit the race simulator (src/shared/race.ts) to real laps, piece by piece:

  how fast each car is once its tyres are taken out, and how long a reading stays useful
  how often a car that catches another gets past, and what gap it settles at if it doesn't
  what a stop costs, which tyre is fitted, when teams stop
  how often a safety car comes, how long it stays, how often a car retires

  python pipeline/fit_race.py [last training year]     writes public/data/model/race.json
"""
import json
import sys
import warnings

import numpy as np
from scipy.optimize import minimize
from sklearn.linear_model import LogisticRegression

import train_box2 as T

warnings.simplefilter("ignore")
YEAR = int(sys.argv[1]) if len(sys.argv) > 1 else T.LAST_YEAR
RACES = [k for k in T.DEV if T.RACES[k]["year"] <= YEAR]
TYRES = json.loads((T.D / "tyres.json").read_text())
PACKS = [json.loads((T.ROOT / "public" / "data" / "races" / f"{T.RACES[k]['id']}.json").read_text()) for k in RACES]
TRUST = 1.0
col = lambda p, k: np.array([[np.nan if v is None else v for v in c[k]] for c in p["cars"]], float)


class Race:
    def __init__(s, p):
        s.p, s.N, s.med = p, p["laps"], p["medLap"]
        s.x, s.age, s.pit = col(p, "x"), col(p, "age"), col(p, "pit")
        s.cmp = np.array([["SMHIW".index(v) if v and v in "SMHIW" else -1 for v in c["cmp"]] for c in p["cars"]])
        s.wet = (s.cmp >= 3).any()
        s.lt = np.diff(s.x, axis=1, prepend=0)
        green = np.array(list(p["status"])) == "G"
        s.green = green & np.r_[False, green[:-1]]
        out = np.c_[np.ones(len(s.x)), s.pit[:, :-1]] != 0
        s.clean = s.green[None] & (s.pit == 0) & ~out & (s.lt < 1.1 * s.med) & (s.cmp >= 0) & (s.cmp < 3) & ~np.isnan(s.lt)
        s.clean[:, 0] = False
        s.grid = np.array([((c["grid"] or 15) - 10.5) / 10 for c in p["cars"]])
        s.held = np.zeros_like(s.x, bool)
        for l in range(1, s.N):
            t = s.x[:, l - 1]
            for i in np.where(~np.isnan(t))[0]:
                ahead = t[t < t[i]]
                s.held[i, l] = len(ahead) > 0 and t[i] - ahead.max() < 1.5

    def tyre(s, L):
        k = np.array(TYRES[str(s.p["id"])][min(L, s.N) - 1])[np.clip(s.cmp, 0, 2)]
        return TRUST * (k[..., 0] + k[..., 1] * s.age + k[..., 2] * s.age**2)

    def readings(s, L):
        """seconds against the field on each clean lap, tyres taken out with the model known after lap L, per 90 s of lap"""
        u = np.where(s.clean, s.lt - s.tyre(L), np.nan)
        few = (~np.isnan(u)).sum(0) < 4
        r = np.clip((u - np.nanmedian(u, 0)) * 90 / s.med, -3, 4)
        r[:, few] = np.nan
        return r


def pace(r, held, grid, L, p):
    r, held = r[:, :L], held[:, :L]
    w = np.exp(-(L - np.arange(1, L + 1)) / p["tau"])[None] * np.where(held, p["traffic"], 1) * ~np.isnan(r)
    return ((w * (np.nan_to_num(r) - p["dirty"] * held)).sum(1) + p["k"] * p["grid"] * grid) / (w.sum(1) + p["k"])


races = [Race(p) for p in PACKS]
dry = [r for r in races if not r.wet]

# ---- how far to believe the tyre model: over the next 25 laps, how much of the difference it predicts between cars is real?
START = dict(tau=7, k=2, traffic=0.5, grid=0.5, dirty=0.1)
said, real = [], []
for r in dry:
    for L in range(6, r.N - 4, 4):
        p, c = pace(r.readings(L), r.held, r.grid, L, START), r.tyre(L) * 90 / r.med
        lt = np.where(r.clean & ~r.held, r.lt * 90 / r.med, np.nan)
        for l in range(L, min(r.N, L + 25)):
            m = ~np.isnan(lt[:, l])
            if m.sum() >= 6:
                said.append(c[m, l] - np.median(c[m, l]))
                real.append(np.clip(lt[m, l] - np.median(lt[m, l]) - p[m] + np.median(p[m]), -4, 5))
TRUST = round(float(np.polyfit(np.concatenate(said), np.concatenate(real), 1)[0]), 2)
print("tyre model believed at", TRUST)

# ---- pace: pick the settings that best predict each car's next ten clear laps
cases = []
for r in dry:
    for L in range(3, r.N - 6, 4):
        q = r.readings(L)
        ahead = np.where(r.held[:, L : L + 10], np.nan, q[:, L : L + 10])
        n = (~np.isnan(ahead)).sum(1)
        cases.append((q, r.held, r.grid, L, np.where(n >= 3, np.nanmean(ahead, 1), np.nan)))


def miss(p):
    e = np.concatenate([pace(q, h, g, L, p) - want for q, h, g, L, want in cases])
    return np.nanmean(np.minimum(e**2, 4))


rng, best = np.random.default_rng(0), (9, START)
for i in range(160):
    p = {k: float(v * np.exp(rng.normal(0, 0.5 if i < 60 else 0.15))) for k, v in best[1].items()}
    p["traffic"] = min(1.0, p["traffic"])
    if (m := miss(p)) < best[0]:
        best = (m, p)
PACE = {k: round(v, 3) for k, v in best[1].items()}
print("pace", PACE, "error", round(best[0] ** 0.5, 3), "s a lap; taking every car as average:", round(np.nanmean([np.nanmean(np.minimum(c[4] ** 2, 4)) for c in cases]) ** 0.5, 3))

# ---- passing: every pair of cars within 3 s on a normal lap
pairs, made = [], {}
for n, r in enumerate(races):
    for L in range(3, r.N - 1):
        if not (r.green[L] and r.green[L - 1]):
            continue
        free = pace(r.readings(L), r.held, r.grid, L, PACE) * r.med / 90 + r.tyre(L)[:, L]
        t, y = r.x[:, L - 1], r.x[:, L]
        o = [i for i in np.argsort(np.where(np.isnan(t), 1e9, t)) if not np.isnan(t[i]) and not np.isnan(y[i])]
        for a, b in zip(o, o[1:]):
            if not (r.pit[a, L - 1 : L + 1].any() or r.pit[b, L - 1 : L + 1].any()) and t[b] - t[a] < 3:
                pairs.append((n, t[b] - t[a], np.clip(free[b] - free[a], -3, 3), y[b] - y[a]))
P = np.array(pairs)
P = P[~np.isnan(P).any(1)]
g, d, after = P[:, 1], P[:, 2], P[:, 3]
f = np.c_[g, d, g * d, np.exp(-g / 0.4), np.minimum(d + 0.5, 0)]
m = LogisticRegression(C=100, max_iter=3000).fit(f, after < 0)
expected = m.predict_proba(f)[:, 1]
circuits = {}
for n, r in enumerate(races):
    c = circuits.setdefault(r.p["circuit"], [0, 0.0])
    c[0] += int((after[P[:, 0] == n] < 0).sum())
    c[1] = round(c[1] + float(expected[P[:, 0] == n].sum()), 1)
settle = lambda w, e: w[0] + w[1] * np.logaddexp(0, (e - w[0]) / w[1])
stuck = after > 0
w = minimize(lambda w: 9 if w[1] < 0.02 else np.abs(after[stuck] - settle(w, (g + d)[stuck])).mean(), [0.45, 0.3], method="Nelder-Mead").x
spread = np.median(np.abs(after[stuck & (g + d < 1)] - settle(w, (g + d)[stuck & (g + d < 1)]))) * 1.48
print("passes", int((~stuck).sum()), "of", len(P), {k: round(v[0] / max(1, v[1]), 2) for k, v in sorted(circuits.items(), key=lambda v: v[1][0] / max(1, v[1][1]))})

# ---- stops, safety cars, retirements
late, early, choices, chosen, laps, lengths = [], [], [], [], 0, dict(S=[], V=[])
for r in races:
    st, stops = r.p["status"], []
    laps += r.N
    for k in "SV":
        lengths[k] += [len(v) for v in "".join(c if c == k else " " for c in st).split()]
    for c in r.p["cars"]:
        for i, v in enumerate(c["pit"]):
            if v != 1:
                continue
            if i + 1 < r.N and c["cmp"][i] in ("S", "M", "H") and c["cmp"][i + 1] in ("S", "M", "H"):
                stops.append((i + 1, "SMH".index(c["cmp"][i]), "SMH".index(c["cmp"][i + 1])))
            if 4 <= i < r.N - 4 and st[i : i + 2] == "GG" and c["lt"][i] and c["lt"][i + 1]:
                ref = [c["lt"][k] for k in range(i - 3, i) if c["lt"][k] and st[k] == "G" and not c["pit"][k] and not c["pit"][k - 1]]
                if len(ref) >= 2 and 5 < (loss := c["lt"][i] + c["lt"][i + 1] - 2 * np.median(ref)) < 60:
                    late.append(loss - r.p["pitLoss"])
                    early.append((c["lt"][i] - np.median(ref)) / r.p["pitLoss"])
    if not r.wet:
        for L, cur, new in stops:
            so_far = [1 + sum(1 for s in stops if s[0] < L and s[2] == c) for c in range(3)]
            left = (r.N - L) / 50
            choices.append([left, left**2, cur == 0, cur == 1, cur == 2, so_far[2] / sum(so_far), so_far[0] / sum(so_far)])
            chosen.append(new)
late, slow = np.array(late), np.array(late) > 3
tyre = LogisticRegression(C=1.0, max_iter=5000).fit(np.array(choices, float), chosen)

# ---- when teams stop: a smaller timing network, on inputs the simulator can keep up to date
POLICY = ["age", "age_life", "soft", "medium", "hard", "wet_tyre", "model_wear", "laps_left", "progress", "reach_end", "must_change", "stops", "sc", "vsc", "sc_laps", "sc_first_chance", "stop_cost", "stopped_under_sc", "wrong_tyre", "wet_race", "field_stopped_now", "field_stopped_before", "field_more_stops", "stops_vs_field", "age_vs_field", "age_vs_field_known", "mate_stopped", "position"]
T.TASKS["policy"] = dict(features=POLICY, ranges=3, epochs=8, batch=16, lr=2e-3, wd=0.1, noise=0.1, late=True)
net = T.rounded(T.fit("policy", RACES, 0))
policy = T.export(net)
policy["layers"][1] = dict(W=[r[:1] for r in policy["layers"][1]["W"]], b=policy["layers"][1]["b"][:1])
policy.pop("features")

n = {k: len(v) for k, v in lengths.items()}
out = dict(
    trained_on=f"2023–{YEAR}", trust=TRUST, plan=0.5, pace=PACE, noise=dict(lap=0.32, run=0.2, wear=0.3, slowP=0.02, slowS=2.0),
    **{"pass": dict(w=[round(float(v), 3) for v in m.coef_[0]], b=round(float(m.intercept_[0]), 3), race=3, past=10)}, circuits=circuits,
    follow=dict(floor=round(float(w[0]), 3), soft=round(float(w[1]), 3), sd=round(float(spread), 3)),
    stop=dict(inLap=round(float(np.median(early)), 3), sd=round(float(np.median(np.abs(late[~slow])) * 1.48), 2), slowP=round(float(slow.mean()), 3), slowS=round(float(late[slow].mean()), 1)),
    sc=dict(rate=round((n["S"] + n["V"]) / laps, 4), virtual=round(n["V"] / (n["S"] + n["V"]), 2), len=np.bincount(lengths["S"], minlength=9)[:9].tolist(), vlen=np.bincount(lengths["V"], minlength=4)[:4].tolist(), keep=0.42),
    dnf=T.sf(T.retire_rate(RACES), 3), policy=policy, tyre=np.round(np.c_[tyre.intercept_, tyre.coef_], 3).tolist(),
)
# how much luck to add, set by hand on 2024 and 2025 so that simulated finishes spread as widely as real ones
tuned = T.ROOT / "data" / "ml" / "race-noise.json"
if tuned.exists():
    for k, v in json.loads(tuned.read_text()).items():
        a, b = k.split(".")
        out[a][b] = v
path = T.ROOT / "public" / "data" / "model" / "race.json" if YEAR == T.LAST_YEAR else T.D / f"race_{YEAR}.json"
path.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False))
print(path, path.stat().st_size // 1024, "KB", {k: v for k, v in out.items() if k not in ("policy", "circuits")})
