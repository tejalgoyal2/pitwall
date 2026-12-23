"""Normalise raw OpenF1 dumps into compact per-race "race packs".

A race pack is everything the replay, the strategy engine and the game need
for one Grand Prix, columnar and keyed by lap so the browser can stream it:

  public/data/races/<session_key>.json
  public/data/index.json            (catalogue)

Design notes
- Line-crossing times are the backbone. OpenF1 `laps.date_start` is when a car
  crossed the line to *start* a lap; the end of lap N is the start of lap N+1
  (or start + duration). Positions, gaps and intervals are all derived from
  those crossings, so they are internally consistent at every lap.
- Missing laps (OpenF1 has gaps) are filled by interpolating crossings.
- Track status per lap comes from race-control SafetyCar / red-flag messages.
- `judge` holds a hindsight tyre model fitted on the whole race. It is only
  used to *score* the game after the flag; the live AI never sees it.
"""
from __future__ import annotations

import json
import math
import re
from datetime import datetime
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "public" / "data"
CMP = {"SOFT": "S", "MEDIUM": "M", "HARD": "H", "INTERMEDIATE": "I", "WET": "W"}


def ts(s: str | None) -> float | None:
    if not s:
        return None
    return datetime.fromisoformat(s).timestamp()


def load(d: Path, name: str):
    f = d / f"{name}.json"
    if not f.exists():
        return []
    v = json.loads(f.read_text())
    return v if isinstance(v, list) else []


def meeting_names():
    names = {}
    for f in RAW.glob("meetings_*.json"):
        for m in json.loads(f.read_text()):
            names[m["meeting_key"]] = m
    return names


def track_status_intervals(rc, t_end):
    """Return [(t0, t1, code)] with code in S (safety car), V (VSC), R (red)."""
    out, open_ = [], {}
    for r in sorted(rc, key=lambda r: r["date"]):
        msg, t = (r.get("message") or "").upper(), ts(r["date"])
        cat, flag = r.get("category"), r.get("flag")
        if cat == "SafetyCar":
            if "VIRTUAL" in msg or "VSC" in msg:
                if "DEPLOYED" in msg:
                    if "S" in open_:  # a stale SC (e.g. ended by a red flag) can't overlap a VSC
                        out.append((open_.pop("S"), t, "S"))
                    open_["V"] = t
                elif ("ENDING" in msg or "END" in msg) and "V" in open_:
                    out.append((open_.pop("V"), t, "V"))
            else:
                if "DEPLOYED" in msg:
                    open_["S"] = t
                elif ("IN THIS LAP" in msg or "ENDING" in msg) and "S" in open_:
                    # SC comes in at the end of the lap; extend ~1 lap later in caller
                    out.append((open_.pop("S"), t, "S+"))
        if "RESUMPTION ORDER" in msg or "WILL RESUME" in msg:
            if "S" in open_:
                out.append((open_.pop("S"), t, "S"))
        if flag == "RED":
            open_["R"] = t
        if flag == "GREEN" and "R" in open_ and "PIT EXIT" not in msg:
            out.append((open_.pop("R"), t, "R"))
        if flag == "GREEN" and "R" in open_ and "PIT EXIT" in msg:
            pass
    for k, t in open_.items():
        out.append((t, t_end, k if k != "S" else "S"))
    return out


FUEL_PRIOR = {2023: -0.06, 2024: -0.06, 2025: -0.06, 2026: -0.05}  # s/lap, fuel burn + track evolution


def fit_tyre_model(rows, compounds, fuel):
    """Hindsight model: lt = driver + fuel*lap + off[c] + lin[c]*age + quad[c]*age^2.

    Within a stint, tyre age and lap number move together, so the fuel term
    and linear degradation are not separately identifiable from lap times.
    We fix fuel (+ track evolution) at a physical prior and fit the rest with
    driver fixed effects, ridge shrinkage and non-negative degradation.
    rows: (driver_idx, lap, compound, age, laptime) for clean green-flag laps.
    """
    if len(rows) < 50:
        return None
    drivers = sorted({r[0] for r in rows})
    di = {d: i for i, d in enumerate(drivers)}
    cs = [c for c in compounds if sum(1 for r in rows if r[2] == c) >= 15]
    if not cs:
        return None
    ci = {c: i for i, c in enumerate(cs)}
    nd, nc = len(drivers), len(cs)
    ncol = nd + (nc - 1) + nc + nc  # drivers | offsets (first compound = ref) | lin | quad
    X, y = [], []
    for d, lap, c, age, lt in rows:
        if c not in ci:
            continue
        x = np.zeros(ncol)
        x[di[d]] = 1
        k = ci[c]
        if k > 0:
            x[nd + k - 1] = 1
        x[nd + nc - 1 + k] = age
        x[nd + nc - 1 + nc + k] = age * age / 10.0
        X.append(x)
        y.append(lt - fuel * lap)
    X, y = np.array(X), np.array(y)
    lam = np.full(ncol, 1e-3)
    lam[nd : nd + nc - 1] = 0.5
    lam[nd + nc - 1 + nc :] = 5.0
    active = np.ones(ncol, bool)
    keep = np.ones(len(y), bool)
    for _ in range(6):
        A = X[keep][:, active]
        beta_a = np.linalg.solve(A.T @ A + np.diag(lam[active]), A.T @ y[keep])
        beta = np.zeros(ncol)
        beta[active] = beta_a
        neg = [j for j in range(nd + nc - 1, ncol) if active[j] and beta[j] < 0]
        res = y - X @ beta
        mad = np.median(np.abs(res[keep] - np.median(res[keep]))) + 1e-6
        keep = np.abs(res) < 4 * 1.4826 * mad
        if neg:
            active[neg] = False
    model = {}
    for c, k in ci.items():
        off = 0.0 if k == 0 else float(beta[nd + k - 1])
        model[c] = {
            "off": round(off, 3),
            "lin": round(float(beta[nd + nc - 1 + k]), 4),
            "quad": round(float(beta[nd + nc - 1 + nc + k]) / 10.0, 5),
            "n": int(sum(1 for r in rows if r[2] == c)),
        }
    mo = min(v["off"] for v in model.values())
    for v in model.values():
        v["off"] = round(v["off"] - mo, 3)
    base = float(np.median([r[4] for r in rows]))
    return {"fuel": fuel, "compounds": model, "base": round(base, 3), "resid_sd": round(float(np.std(res[keep])), 3)}


def build(d: Path, names) -> dict | None:
    s = json.loads((d / "session.json").read_text())
    laps, stints, pits = load(d, "laps"), load(d, "stints"), load(d, "pit")
    drivers, rc, weather = load(d, "drivers"), load(d, "race_control"), load(d, "weather")
    result, position, track = load(d, "session_result"), load(d, "position"), load(d, "track")
    if len(laps) < 200 or not drivers:
        return None

    dnums = sorted({l["driver_number"] for l in laps})
    dinfo = {x["driver_number"]: x for x in drivers}
    res_by = {r["driver_number"]: r for r in result}
    total_laps = max((r.get("number_of_laps") or 0) for r in result) if result else max(l["lap_number"] for l in laps)

    # ---- crossing times -------------------------------------------------
    start = {}  # (d, lap) -> ts of starting lap
    dur = {}
    pitout = {}
    for l in laps:
        k = (l["driver_number"], l["lap_number"])
        start[k] = ts(l.get("date_start"))
        dur[k] = l.get("lap_duration")
        pitout[k] = bool(l.get("is_pit_out_lap"))

    cross = {}  # (d, lap) -> ts at end of lap
    for dn in dnums:
        my = sorted(lp for (dd, lp) in start if dd == dn)
        if not my:
            continue
        last = my[-1]
        for lp in range(1, last + 1):
            nxt = start.get((dn, lp + 1))
            if nxt:
                cross[(dn, lp)] = nxt
            elif start.get((dn, lp)) and dur.get((dn, lp)):
                cross[(dn, lp)] = start[(dn, lp)] + dur[(dn, lp)]
        # interpolate gaps
        known = sorted(lp for (dd, lp) in cross if dd == dn)
        for lp in range(1, (known[-1] if known else 0) + 1):
            if (dn, lp) in cross:
                continue
            lo = max((k for k in known if k < lp), default=None)
            hi = min((k for k in known if k > lp), default=None)
            if lo and hi:
                cross[(dn, lp)] = cross[(dn, lo)] + (cross[(dn, hi)] - cross[(dn, lo)]) * (lp - lo) / (hi - lo)

    # Leading gaps (e.g. lap 1 missing): walk back from the first known crossing
    for dn in dnums:
        known = sorted(lp for (dd, lp) in cross if dd == dn)
        if not known or known[0] == 1:
            continue
        durs = [dur.get((dn, k)) for k in range(known[0], known[0] + 6) if dur.get((dn, k))]
        typ = float(np.median(durs)) if durs else 95.0
        for lp in range(known[0] - 1, 0, -1):
            step = dur.get((dn, lp + 1)) or typ
            cross[(dn, lp)] = cross[(dn, lp + 1)] - step

    # Retired cars: trust classification laps if they're lower than what we see
    for dn in dnums:
        r = res_by.get(dn)
        if r and r.get("number_of_laps") is not None:
            n = r["number_of_laps"]
            for (dd, lp) in list(cross):
                if dd == dn and lp > n:
                    del cross[(dd, lp)]

    # Race start: leader's lap-1 crossing minus a typical first lap
    lap1 = sorted(cross[(dn, 1)] for dn in dnums if (dn, 1) in cross)
    if not lap1:
        return None
    clean_durs = [v for (dn, lp), v in dur.items() if v and lp > 3]
    med_lap = float(np.median(clean_durs)) if clean_durs else 90.0
    lap1_durs = [dur[(dn, 1)] for dn in dnums if dur.get((dn, 1)) and dur[(dn, 1)] < med_lap * 1.6]
    first = float(np.median(lap1_durs)) if lap1_durs else med_lap * 1.12
    t0 = lap1[0] - first

    # ---- stints / tyres -------------------------------------------------
    st_by = {}
    for x in stints:
        if x.get("lap_start") is None:
            continue
        st_by.setdefault(x["driver_number"], []).append(x)
    for v in st_by.values():
        v.sort(key=lambda x: x["stint_number"])

    rebuilt = []
    pit_by = {}
    for p in pits:
        if p.get("lap_number"):
            pit_by.setdefault(p["driver_number"], []).append(p)

    # OpenF1's pit endpoint is empty for early 2023 and patchy for a few later
    # races. The lap records carry their own out-lap flag, so a driver who
    # changed tyres but has no pit records gets them rebuilt from that. No lane
    # time is invented: it stays unknown.
    for dn, v in st_by.items():
        if pit_by.get(dn) or len(v) < 2:
            continue
        starts = [x["lap_start"] for x in v[1:]]
        outs = [lp for (dd, lp), o in pitout.items() if dd == dn and o and lp > 1 and any(abs(lp - b) <= 1 for b in starts)]
        if outs:
            pit_by[dn] = [{"driver_number": dn, "lap_number": lp} for lp in sorted(outs)]
            rebuilt.append((dn, len(outs)))
    if rebuilt:
        print(f"  pit records rebuilt from out-laps: {sum(n for _, n in rebuilt)} stops, {len(rebuilt)} cars")
    # A race can't start on tyres older than a qualifying session can make them.
    for v in st_by.values():
        if v and (v[0].get("tyre_age_at_start") or 0) > 15:
            v[0]["tyre_age_at_start"] = 0

    # Clean stints: a stint boundary is only a real tyre change if a pit-lane
    # record backs it (within a lap). Unbacked boundaries are data artefacts
    # (e.g. a one-lap "SOFT" stint between two mediums) and get merged.
    for dn, v in st_by.items():
        recs = sorted(p["lap_number"] for p in pit_by.get(dn, []))
        used = set()
        cleaned = [dict(v[0])] if v else []
        for x in v[1:]:
            b = x["lap_start"]
            hit = next((r for r in recs if abs(r - b) <= 1 and r not in used), None)
            if hit is not None:
                used.add(hit)
                cleaned.append(dict(x))
                continue
            prev = cleaned[-1]
            ln = (x.get("lap_end") or b) - b + 1
            if ln <= 2 and x is not v[-1]:
                # too short to be real: these laps belong to whatever comes next
                nxt = v[v.index(x) + 1]
                nxt["lap_start"] = b
                if nxt.get("tyre_age_at_start") is not None:
                    nxt["tyre_age_at_start"] = max(0, nxt["tyre_age_at_start"] - ln)
            else:
                prev["lap_end"] = x.get("lap_end")
                if not prev.get("compound"):
                    prev["compound"] = x.get("compound")
        # a next-stint that absorbed laps may now start where a backed stint did; drop empties
        st_by[dn] = [c for c in cleaned if (c.get("lap_end") or 999) >= (c.get("lap_start") or 0)]

    def tyre(dn, lp):
        for x in st_by.get(dn, []):
            if x["lap_start"] <= lp <= (x["lap_end"] or 999):
                c = CMP.get((x.get("compound") or "").upper(), "U")
                return c, (x.get("tyre_age_at_start") or 0) + (lp - x["lap_start"]) + 1, x["stint_number"]
        return "U", None, None


    # ---- per-lap order --------------------------------------------------
    pos = {}
    for lp in range(1, total_laps + 1):
        row = sorted((cross[(dn, lp)], dn) for dn in dnums if (dn, lp) in cross)
        for i, (_, dn) in enumerate(row):
            pos[(dn, lp)] = i + 1

    # Grid: position records before t0+5s
    grid = {}
    for p in sorted(position, key=lambda p: p["date"]):
        if ts(p["date"]) <= t0 + 5:
            grid[p["driver_number"]] = p["position"]

    # ---- track status per lap (leader's lap windows) -------------------
    leader_cross = [t0] + [min((cross[(dn, lp)] for dn in dnums if (dn, lp) in cross), default=None) for lp in range(1, total_laps + 1)]
    for i in range(1, len(leader_cross)):
        if leader_cross[i] is None:
            leader_cross[i] = leader_cross[i - 1] + med_lap
    t_end = leader_cross[-1]
    ivs = track_status_intervals(rc, t_end)
    status = []
    for lp in range(1, total_laps + 1):
        a, b = leader_cross[lp - 1], leader_cross[lp]
        code = "G"
        best = 0.0
        for (x0, x1, c) in ivs:
            if c == "S+":
                x1 = x1 + med_lap * 1.3
                c = "S"
            ov = max(0.0, min(b, x1) - max(a, x0)) / max(1.0, b - a)
            pri = {"R": 3, "S": 2, "V": 1}[c]
            if ov > 0.25 and pri > best:
                code, best = c, pri
        lt_lead = b - a
        if lt_lead > 2.5 * med_lap:
            code = "R"  # suspension shows up as a huge gap between crossings
        elif code in "SV" and lt_lead < 1.1 * med_lap:
            code = "G"  # message said SC/VSC but the leader was at racing pace
        elif code == "R" and lt_lead < 1.6 * med_lap:
            code = "G"  # a red flag that was never closed in the feed (Belgium 2025)
        status.append(code)

    # yellow flags by lap (informational)
    # ---- weather per lap ----------------------------------------------
    wx = sorted(((ts(w["date"]), w) for w in weather), key=lambda x: x[0])
    wlap = []
    for lp in range(1, total_laps + 1):
        a, b = leader_cross[lp - 1], leader_cross[lp]
        ws = [w for t, w in wx if a - 60 <= t <= b]
        if not ws and wx:
            ws = [min(wx, key=lambda x: abs(x[0] - b))[1]]
        if ws:
            wlap.append([
                round(float(np.mean([w["air_temperature"] for w in ws])), 1),
                round(float(np.mean([w["track_temperature"] for w in ws])), 1),
                1 if any(w.get("rainfall") for w in ws) else 0,
            ])
        else:
            wlap.append([None, None, 0])

    # ---- typed in-laps ------------------------------------------------
    # 1 = strategic stop (new tyres), 2 = free tyre change under a red flag,
    # 3 = pit-lane pass without a tyre change (drive-through / stop-go penalty).
    inlaps = {}
    for dn in dnums:
        s_ = st_by.get(dn, [])
        prs = pit_by.get(dn, [])
        for a, b in zip(s_, s_[1:]):
            lap_in = b["lap_start"] - 1
            if lap_in < 1:
                continue
            prev_age_end = (a.get("tyre_age_at_start") or 0) + ((a.get("lap_end") or lap_in) - a["lap_start"] + 1)
            changed = (a.get("compound") != b.get("compound")) or ((b.get("tyre_age_at_start") or 0) < prev_age_end - 1)
            if not changed:
                continue
            near = [p for p in prs if abs((p["lap_number"] - 1) - lap_in) <= 1]
            red = any((p.get("lane_duration") or p.get("pit_duration") or 0) > 60 for p in near) or \
                "R" in status[max(0, lap_in - 1): lap_in + 1]
            inlaps[(dn, lap_in)] = 2 if red else 1
        for p in prs:
            lap_in = p["lap_number"] - 1
            if lap_in < 1 or any((dn, lap_in + k) in inlaps for k in (-1, 0, 1)):
                continue
            if (p.get("lane_duration") or p.get("pit_duration") or 0) > 60:
                continue
            inlaps[(dn, lap_in)] = 3

    # ---- driver columns -------------------------------------------------
    cars = []
    for dn in dnums:
        info = dinfo.get(dn, {})
        X, LT, P, C, A, PI, ST = [], [], [], [], [], [], []
        for lp in range(1, total_laps + 1):
            c = cross.get((dn, lp))
            X.append(round(c - t0, 3) if c else None)
            if c and (dn, lp - 1) in cross:
                LT.append(round(c - cross[(dn, lp - 1)], 3))
            elif c and lp == 1:
                LT.append(round(c - t0, 3))
            else:
                LT.append(None)
            P.append(pos.get((dn, lp)))
            cc, age, sn = tyre(dn, lp)
            C.append(cc if c else None)
            A.append(age if c else None)
            ST.append(sn if c else None)
            PI.append(inlaps.get((dn, lp), 0) if c and lp < total_laps else 0)
        r = res_by.get(dn, {})
        cars.append({
            "n": dn,
            "code": info.get("name_acronym") or str(dn),
            "name": (info.get("first_name") or "") + " " + (info.get("last_name") or ""),
            "team": info.get("team_name") or "",
            "color": "#" + (info.get("team_colour") or "888888"),
            "img": info.get("headshot_url"),
            "grid": grid.get(dn),
            "x": X, "lt": LT, "pos": P, "cmp": C, "age": A, "stint": ST, "pit": PI,
            "pits": [{"lap": p["lap_number"] - 1, "lane": p.get("lane_duration") or p.get("pit_duration"), "stop": p.get("stop_duration")} for p in sorted(pit_by.get(dn, []), key=lambda p: p["lap_number"])],
            "result": {"pos": r.get("position"), "laps": r.get("number_of_laps"), "dnf": bool(r.get("dnf")), "dns": bool(r.get("dns")), "dsq": bool(r.get("dsq")), "time": r.get("duration") if not isinstance(r.get("duration"), list) else None, "gap": r.get("gap_to_leader") if not isinstance(r.get("gap_to_leader"), list) else None, "pts": r.get("points")},
        })

    # ---- pit loss (empirical) ------------------------------------------
    def clean_ref(car, lp):
        vals = []
        for k in range(lp - 4, lp + 5):
            if 1 < k <= total_laps and k not in (lp, lp + 1) and car["lt"][k - 1] and status[k - 1] == "G" and not car["pit"][k - 1] and not (k >= 2 and car["pit"][k - 2]):
                vals.append(car["lt"][k - 1])
        return float(np.median(vals)) if len(vals) >= 2 else None

    loss_g, loss_sc, lanes = [], [], []
    for car in cars:
        for lp in range(2, total_laps):
            if car["pit"][lp - 1] == 1 and car["lt"][lp - 1] and car["lt"][lp]:
                ref = clean_ref(car, lp)
                if not ref:
                    continue
                l = car["lt"][lp - 1] + car["lt"][lp] - 2 * ref
                if status[lp - 1] == "G" and status[lp] == "G":
                    if 8 < l < 45:
                        loss_g.append(l)
                elif status[lp - 1] in "SV":
                    if -5 < l < 40:
                        loss_sc.append(l)
        for p in car["pits"]:
            if p["lane"] and 10 < p["lane"] < 60:
                lanes.append(p["lane"])
    pit_loss = float(np.median(loss_g)) if len(loss_g) >= 3 else (float(np.median(lanes)) - 2 if lanes else 21.0)
    pit_loss_sc = float(np.median(loss_sc)) if len(loss_sc) >= 2 else pit_loss * 0.55
    if not (0.25 * pit_loss < pit_loss_sc < 0.8 * pit_loss):
        pit_loss_sc = pit_loss * 0.55

    # ---- hindsight tyre model (judge) ----------------------------------
    rows = []
    for ci, car in enumerate(cars):
        for lp in range(2, total_laps + 1):
            lt = car["lt"][lp - 1]
            if not lt or status[lp - 1] != "G" or car["pit"][lp - 1] or (lp >= 2 and car["pit"][lp - 2]):
                continue
            if lp >= 2 and status[lp - 2] != "G":
                continue
            c, age = car["cmp"][lp - 1], car["age"][lp - 1]
            if c not in ("S", "M", "H", "I", "W") or age is None:
                continue
            if lt > med_lap * 1.12:
                continue
            if wlap[lp - 1][2]:
                continue
            rows.append((ci, lp, c, age, lt))
    judge = fit_tyre_model(rows, ["S", "M", "H", "I", "W"], FUEL_PRIOR.get(s["year"], -0.06))

    # ---- race control feed ---------------------------------------------
    feed = []
    keep = re.compile(r"SAFETY CAR|VSC|RED FLAG|CHEQUERED|PENALTY|INVESTIGATION|BLACK AND WHITE|DRS|TRACK LIMITS|RETIRED|STOPPED|DEBRIS|YELLOW|RESUME|START|CLEAR", re.I)
    for r in rc:
        m = r.get("message") or ""
        if r.get("category") == "Flag" and r.get("flag") == "BLUE":
            continue
        if "TRACK LIMITS" in m.upper() and "DELETED" in m.upper():
            continue
        if not keep.search(m) and r.get("category") not in ("SafetyCar",):
            continue
        t = ts(r["date"])
        if t < t0 - 120:
            continue
        feed.append({"t": round(t - t0, 1), "lap": r.get("lap_number"), "cat": r.get("category"), "flag": r.get("flag"), "msg": m[:140], "d": r.get("driver_number")})

    # ---- track outline -------------------------------------------------
    pts = [(p["x"], p["y"]) for p in sorted(track, key=lambda p: p["date"]) if p.get("x") is not None]
    outline = []
    if len(pts) > 50:
        xs, ys = np.array([p[0] for p in pts], float), np.array([p[1] for p in pts], float)
        # drop zero glitches
        ok = ~((xs == 0) & (ys == 0))
        xs, ys = xs[ok], ys[ok]
        # resample to fixed count by arc length
        seg = np.hypot(np.diff(xs), np.diff(ys))
        sarc = np.concatenate([[0], np.cumsum(seg)])
        n = 260
        u = np.linspace(0, sarc[-1], n)
        rx, ry = np.interp(u, sarc, xs), np.interp(u, sarc, ys)
        minx, maxx, miny, maxy = rx.min(), rx.max(), ry.min(), ry.max()
        sc = 1000 / max(maxx - minx, maxy - miny)
        outline = [[round(float((x - minx) * sc), 1), round(float((maxy - y) * sc), 1)] for x, y in zip(rx, ry)]

    m = names.get(s["meeting_key"], {})
    return {
        "v": 1,
        "id": s["session_key"],
        "year": s["year"],
        "name": m.get("meeting_name") or f"{s['country_name']} Grand Prix",
        "official": m.get("meeting_official_name"),
        "circuit": s.get("circuit_short_name") or s["location"],
        "location": s["location"],
        "country": s.get("country_name"),
        "cc": s.get("country_code"),
        "date": s["date_start"],
        "laps": total_laps,
        "status": "".join(status),
        "weather": wlap,
        "lead": [round(x - t0, 3) for x in leader_cross],
        "medLap": round(med_lap, 3),
        "pitLoss": round(pit_loss, 2),
        "pitLossSC": round(pit_loss_sc, 2),
        "judge": judge,
        "cars": cars,
        "rc": feed,
        "track": outline,
    }


GLOBAL_PRIOR = {  # used only when no earlier race exists
    "S": {"off": 0.0, "lin": 0.09, "quad": 0.002},
    "M": {"off": 0.35, "lin": 0.06, "quad": 0.001},
    "H": {"off": 0.7, "lin": 0.04, "quad": 0.0005},
    "I": {"off": 0.0, "lin": 0.05, "quad": 0.001},
    "W": {"off": 3.0, "lin": 0.05, "quad": 0.001},
}


def make_prior(pack, earlier):
    """Causal pre-race tyre knowledge: last visit to this circuit, else mean of earlier races."""
    same = [e for e in earlier if e["circuit"] == pack["circuit"] and e["judge"]]
    comp = {}
    src = "global"
    if same:
        j = same[-1]["judge"]["compounds"]
        src = f"{same[-1]['year']} {same[-1]['name']}"
        comp = {c: {k: v[k] for k in ("off", "lin", "quad")} for c, v in j.items()}
    pool = [e["judge"]["compounds"] for e in earlier[-12:] if e["judge"]]
    for c in ("S", "M", "H", "I", "W"):
        if c in comp:
            continue
        vals = [p[c] for p in pool if c in p and p[c].get("n", 0) >= 30]
        if len(vals) >= 3:
            comp[c] = {k: round(float(np.median([v[k] for v in vals])), 4) for k in ("off", "lin", "quad")}
            if src == "global":
                src = "season"
        else:
            comp[c] = dict(GLOBAL_PRIOR[c])
    # keep wet offsets sane relative to dry
    return {"fuel": FUEL_PRIOR.get(pack["year"], -0.06), "compounds": comp, "source": src}


def main():
    names = meeting_names()
    sessions = json.loads((RAW / "sessions.json").read_text())
    by_year = {}
    for s in sorted(sessions, key=lambda s: s["date_start"]):
        by_year.setdefault(s["year"], []).append(s["session_key"])
    (OUT / "races").mkdir(parents=True, exist_ok=True)
    packs = []
    for d in sorted(RAW.iterdir()):
        if not d.is_dir() or not (d / "session.json").exists() or not (d / "track.json").exists():
            continue
        pack = build(d, names)
        if not pack:
            print("skip", d.name)
            continue
        pack["round"] = by_year[pack["year"]].index(pack["id"]) + 1
        packs.append(pack)
    packs.sort(key=lambda p: p["date"])
    # the location feed is missing for a few sessions: borrow the same circuit's outline from another year
    for pack in packs:
        if not pack["track"]:
            twin = next((q for q in reversed(packs) if q["track"] and q["circuit"] == pack["circuit"]), None)
            if twin:
                pack["track"] = twin["track"]
                print(f"{pack['id']} {pack['name']}: outline borrowed from {twin['year']}")
    index = []
    for i, pack in enumerate(packs):
        pack["prior"] = make_prior(pack, packs[:i])
        (OUT / "races" / f"{pack['id']}.json").write_text(json.dumps(pack, separators=(",", ":")))
        win = next((c for c in pack["cars"] if c["result"]["pos"] == 1), None)
        stops = [len(c["pits"]) for c in pack["cars"] if c["result"]["pos"] and c["result"]["pos"] <= 10]
        index.append({
            "id": pack["id"], "year": pack["year"], "round": pack["round"], "name": pack["name"],
            "circuit": pack["circuit"], "country": pack["country"], "cc": pack["cc"], "date": pack["date"],
            "laps": pack["laps"], "winner": win and {"code": win["code"], "team": win["team"], "color": win["color"]},
            "sc": pack["status"].count("S"), "vsc": pack["status"].count("V"), "red": "R" in pack["status"],
            "wet": any(w[2] for w in pack["weather"]) or any(c in ("I", "W") for car in pack["cars"] for c in car["cmp"] if c),
            "stops": round(float(np.mean(stops)), 2) if stops else None,
            "pitLoss": pack["pitLoss"], "track": pack["track"][::4],
        })
        print(f"{pack['id']} {pack['year']} R{pack['round']:02d} {pack['name']:<28} laps={pack['laps']} loss={pack['pitLoss']:.1f}/{pack['pitLossSC']:.1f} status={pack['status'].count('S')}S{pack['status'].count('V')}V{pack['status'].count('R')}R prior={pack['prior']['source']}")
    index.sort(key=lambda x: x["date"], reverse=True)
    (OUT / "index.json").write_text(json.dumps(index, separators=(",", ":")))
    print(len(index), "races")


if __name__ == "__main__":
    main()
