"""Ingest race data from OpenF1 into data/raw/<session_key>/<endpoint>.json.

Respects the free-tier limit (~30 req/min) and is resumable: files already
on disk are skipped, so it can be re-run after a 429 or a crash.
"""
import json, sys, time, urllib.request, urllib.error
from pathlib import Path

BASE = "https://api.openf1.org/v1"
RAW = Path(__file__).resolve().parent.parent / "data" / "raw"
ENDPOINTS = ["drivers", "laps", "stints", "pit", "race_control", "weather", "session_result", "position"]
MIN_GAP = 2.2  # seconds between requests
_last = 0.0


def get(path: str):
    global _last
    for attempt in range(6):
        wait = MIN_GAP - (time.time() - _last)
        if wait > 0:
            time.sleep(wait)
        _last = time.time()
        try:
            with urllib.request.urlopen(f"{BASE}/{path}", timeout=90) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return []
            if e.code == 429 or e.code >= 500:
                time.sleep(15 * (attempt + 1))
                continue
            raise
        except Exception:
            time.sleep(10 * (attempt + 1))
    raise RuntimeError(f"failed: {path}")


def main(years):
    sessions = []
    for y in years:
        s = get(f"sessions?session_name=Race&year={y}")
        sessions += [x for x in s if not x.get("is_cancelled")]
    (RAW / "sessions.json").write_text(json.dumps(sessions))
    now = time.strftime("%Y-%m-%dT%H:%M:%S")
    for s in sessions:
        if s["date_end"][:19] > now:
            continue
        k = s["session_key"]
        d = RAW / str(k)
        d.mkdir(parents=True, exist_ok=True)
        (d / "session.json").write_text(json.dumps(s))
        for ep in ENDPOINTS:
            f = d / f"{ep}.json"
            if f.exists():
                continue
            data = get(f"{ep}?session_key={k}")
            if isinstance(data, dict):  # {"detail": "No results found."}
                data = []
            f.write_text(json.dumps(data))
        # Track outline: one lap of location samples for the race winner.
        f = d / "track.json"
        if not f.exists():
            laps = json.loads((d / "laps.json").read_text())
            res = json.loads((d / "session_result.json").read_text())
            win = next((r["driver_number"] for r in res if r.get("position") == 1), None)
            cand = [l for l in laps if l["driver_number"] == win and l.get("date_start") and l.get("lap_duration") and 8 < l["lap_number"] < 30]
            pts = []
            if cand:
                lap = min(cand, key=lambda l: l["lap_duration"])
                t0 = lap["date_start"][:23]
                from datetime import datetime, timedelta
                start = datetime.fromisoformat(lap["date_start"])
                end = start + timedelta(seconds=lap["lap_duration"] + 0.5)
                fmt = "%Y-%m-%dT%H:%M:%S.%f"
                pts = get(f"location?session_key={k}&driver_number={win}&date>{start.strftime(fmt)[:23]}&date<{end.strftime(fmt)[:23]}")
                if isinstance(pts, dict):
                    pts = []
            f.write_text(json.dumps(pts))
        print(f"ok {k} {s['year']} {s['location']}", flush=True)


if __name__ == "__main__":
    main([int(y) for y in sys.argv[1:]] or [2023, 2024, 2025, 2026])
