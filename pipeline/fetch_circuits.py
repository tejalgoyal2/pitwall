"""Fetch the map around each circuit: OpenStreetMap (ODbL) and Terrain Tiles
elevation (open data on AWS). Cached, resumable, one slow request at a time.

  python pipeline/fetch_circuits.py [key ...]   (cache in $GEO or data/geo)
"""
import json, math, os, sys, time, urllib.parse, urllib.request, urllib.error
from pathlib import Path

from circuit_sites import SITES

GEO = Path(os.environ.get("GEO") or Path(__file__).resolve().parent.parent / "data" / "geo")
HOSTS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"]
UA = {"User-Agent": "circuit-model-builder/1.0"}
HALF = 2100  # metres from the site centre to each edge of the query


def overpass(q: str):
    for n in range(6):
        host = HOSTS[n % len(HOSTS)]
        try:
            req = urllib.request.Request(host, data=urllib.parse.urlencode({"data": q}).encode(), headers=UA)
            with urllib.request.urlopen(req, timeout=240) as r:
                return json.loads(r.read())
        except Exception as e:
            print("  retry", host.split("/")[2], repr(e)[:90], flush=True)
            time.sleep(min(40, 5 * 1.4 ** n))
    raise RuntimeError("overpass")


def main(keys):
    GEO.mkdir(parents=True, exist_ok=True)
    (GEO / ".gitignore").write_text("*\n")
    for k in keys:
        _, _, lat, lon = SITES[k]
        dy, dx = HALF / 111320, HALF / (111320 * math.cos(math.radians(lat)))
        bb = f"{lat - dy:.5f},{lon - dx:.5f},{lat + dy:.5f},{lon + dx:.5f}"
        f = GEO / f"{k}.osm.json"
        if not f.exists():
            wr = lambda t: f'way{t};relation{t};'
            asks = [wr('["building"]') + wr('["building:part"]'),
                    wr('["natural"]') + wr('["landuse"]') + wr('["leisure"]') + wr('["waterway"]') + wr('["aeroway"]') + 'way["barrier"~"wall|city_wall"];',
                    'way["highway"];way["railway"];', 'node["natural"="tree"];way["man_made"];way["amenity"];way["tourism"];way["historic"];nwr["attraction"];']
            seen, data = set(), []
            for i, a in enumerate(asks):
                part = GEO / f"{k}.part{i}.json"  # kept, so a busy server only costs the part it refused
                if not part.exists():
                    part.write_text(json.dumps(overpass(f"[out:json][timeout:90][bbox:{bb}];({a});out geom qt;")["elements"]))
                    print("  ", part.name, part.stat().st_size // 1024, "KB", flush=True)
                    time.sleep(3)
                for e in json.loads(part.read_text()):
                    if (e["type"], e["id"]) not in seen:
                        seen.add((e["type"], e["id"])); data.append(e)
            f.write_text(json.dumps(data))
            print(k, len(data), f.stat().st_size // 1024, "KB", flush=True)
            time.sleep(5)
        z = 14
        n = 2 ** z
        fx = lambda lo: int((lo + 180) / 360 * n)
        fy = lambda la: int((1 - math.asinh(math.tan(math.radians(la))) / math.pi) / 2 * n)
        for x in range(fx(lon - dx), fx(lon + dx) + 1):
            for y in range(fy(lat + dy), fy(lat - dy) + 1):
                t = GEO / "dem" / f"{z}_{x}_{y}.png"
                if t.exists():
                    continue
                t.parent.mkdir(exist_ok=True)
                req = urllib.request.Request(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png", headers=UA)
                with urllib.request.urlopen(req, timeout=60) as r:
                    t.write_bytes(r.read())
                time.sleep(.15)


if __name__ == "__main__":
    main(sys.argv[1:] or list(SITES))
