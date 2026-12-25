#!/usr/bin/env python3
"""Turns logo sources into the small path data that src/client/three/brands.ts draws.

  python3 scripts/brands.py SOURCES [out.ts]      needs: pip install svgelements fonttools

SOURCES holds: si9/ si13/ si16/ (npm simple-icons, CC0), gil/ (gilbarbara/logos, CC0), wm/ (Wikimedia Commons text
logos marked public domain) and fonts/ (Google Fonts, OFL). docs/credits/cars.md lists every source. Wordmarks with no
free vector are set in the closest typeface instead of being copied.

Every logo becomes [width, colour on the car, background, layers]; the height is always 240 units. A layer is a path, drawn
in the caller's ink, or [colour, path] when the colour is part of the mark.
"""
import sys, re, json, math, os
from svgelements import SVG, Path, Shape, Color, Matrix, Move, Line, Close, CubicBezier, QuadraticBezier, Arc
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen

SRC = sys.argv[1]; OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), "../src/client/three/brands.data.ts")
H = 240
fonts = {}
def mul(p, m): q = Path(p) * m; q.reify(); return q

def text(s, font, track=0, skew=0, wide=1, **axes):
    key = (font, tuple(sorted(axes.items())))
    if key not in fonts:
        f = TTFont(f"{SRC}/fonts/{font}.ttf")
        if "fvar" in f: f = instantiateVariableFont(f, {a.axisTag: axes.get(a.axisTag, a.defaultValue) for a in f["fvar"].axes})
        fonts[key] = f
    f = fonts[key]; gs = f.getGlyphSet(); cmap = f.getBestCmap(); upm = f["head"].unitsPerEm; x = 0; p = Path()
    for ch in s:
        g = cmap.get(ord(ch)); pen = SVGPathPen(gs); gs[g].draw(pen)
        d = pen.getCommands()
        if d: p.extend(mul(d, Matrix(wide, 0, math.tan(math.radians(skew)), -1, x, 0)))
        x += gs[g].width * wide + track * upm / 1000
    return [(None, p)]

def svg(file, colors=None, keep=None, drop=None):
    """Read an svg. colors: None = one ink; 'own' = keep its colours; a dict maps source colours to an ink (None = caller's)."""
    out = []
    for i, e in enumerate(q for q in SVG.parse(f"{SRC}/{file}", reify=True).elements() if isinstance(q, Shape)):
        if keep is not None and i not in keep: continue
        if drop is not None and i in drop: continue
        fill = e.fill.hexrgb if isinstance(e.fill, Color) and e.fill.value is not None else None
        if fill is None and e.fill is not None and e.fill.value is None and e.stroke is not None and e.stroke.value is not None: continue
        if str(e.values.get("fill", "")).lower() == "none": continue
        p = Path(e); p.reify()
        if len(p) < 2: continue
        rule = e.values.get("fill-rule") or e.values.get("clip-rule") or ("evenodd" if "evenodd" in str(e.values.get("style", "")) else None)
        c = None if colors is None else ((fill or "#000000") if colors == "own" else colors.get(fill, colors.get("*", fill)) if isinstance(colors, dict) else colors)
        if c == "skip": continue
        out.append((c, p, rule == "evenodd"))
    return out

def si(slug, v=13, color=None): return svg(f"si{v}/package/icons/{slug}.svg", color)
def gil(slug, colors=None, **k): return svg(f"gil/logos-main/logos/{slug}.svg", colors, **k)
def wm(f, colors=None, **k): return svg(f"wm/{f}.svg", colors, **k)

def bbox(ls):
    b = [l[1].bbox() for l in ls]; return min(q[0] for q in b), min(q[1] for q in b), max(q[2] for q in b), max(q[3] for q in b)
def move(ls, m): return [(c, mul(p, m), *r) for c, p, *r in ls]
def fit(ls, h=1.0, y=0.0):
    x0, y0, x1, y1 = bbox(ls); k = h / (y1 - y0); return move(ls, Matrix(k, 0, 0, k, -x0 * k, y - y0 * k))
def row(*parts, gap=.25):
    """Side by side. Each part is (layers, height, vertical centre)."""
    out, x = [], 0
    for ls, h, cy in parts:
        ls = fit(ls, h, cy - h / 2); w = bbox(ls)[2]; out += move(ls, Matrix(1, 0, 0, 1, x, 0)); x += w + gap
    return out
def stack(*parts, gap=.15):
    """One above another, centred. Each part is (layers, height)."""
    out, y, ws = [], 0, []
    for ls, h in parts: ls = fit(ls, h, y); ws.append((ls, bbox(ls)[2])); y += h + gap
    W = max(w for _, w in ws)
    for ls, w in ws: out += move(ls, Matrix(1, 0, 0, 1, (W - w) / 2, 0))
    return out
def ink(ls, c): return [(c, p, *r) for _, p, *r in ls]
def poly(*pts): return Path("M" + "L".join(f"{x} {y}" for x, y in pts) + "Z")
def disc(cx, cy, r): return Path(f"M{cx-r} {cy}A{r} {r} 0 1 1 {cx+r} {cy}A{r} {r} 0 1 1 {cx-r} {cy}Z")
def ring(cx, cy, r, w): return (None, Path(f"M{cx-r} {cy}A{r} {r} 0 1 1 {cx+r} {cy}A{r} {r} 0 1 1 {cx-r} {cy}Z M{cx-r+w} {cy}A{r-w} {r-w} 0 1 1 {cx+r-w} {cy}A{r-w} {r-w} 0 1 1 {cx-r+w} {cy}Z"), True)

exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "brands.list.py")).read())

def ser(p, k, ox, oy):
    """Relative integer path data: small, and accurate to 1/240 of the logo's height."""
    p = Path(p); p.approximate_arcs_with_cubics(); s, cx, cy = "", 0, 0; last = ""
    q = lambda a: (round((a.x - ox) * k), round((a.y - oy) * k))
    def num(vals):
        t = "".join((str(v) if v < 0 else " " + str(v)) for v in vals); return t[1:] if t[0] == " " else t
    for g in p:
        if isinstance(g, Move): x, y = q(g.end); s += f"M{x} {y}"; cx, cy = sx, sy = x, y; last = "M"; continue
        if isinstance(g, Close): s += "Z"; cx, cy = sx, sy; last = "Z"; continue
        pts = [g.end] if isinstance(g, Line) else [g.control, g.end] if isinstance(g, QuadraticBezier) else [g.control1, g.control2, g.end]
        r = [q(a) for a in pts]; v = [c for x, y in r for c in (x - cx, y - cy)]
        if not any(v): continue
        op = {1: "l", 2: "q", 3: "c"}[len(pts)]
        body = num(v); s += body if op == last and body[0] == "-" else (" " + body if op == last else op + body); last = op; cx, cy = r[-1]
    return s

data, total = {}, 0
for name, (ls, fg, bg) in L.items():
    try:
        x0, y0, x1, y1 = bbox(ls); k = H / (y1 - y0); layers = []
        for c, p, *r in ls:
            d = ser(p, k, x0, y0)
            if r and r[0]: d = "e" + d                      # even-odd fill
            if layers and c is None and isinstance(layers[-1], str) and layers[-1].startswith("e") == d.startswith("e"): layers[-1] += d.lstrip("e")
            elif layers and c and isinstance(layers[-1], list) and layers[-1][0] == c and layers[-1][1].startswith("e") == d.startswith("e"): layers[-1][1] += d.lstrip("e")
            else: layers.append([c, d] if c else d)
        data[name] = [round((x1 - x0) * k), fg, bg, layers]
    except Exception as e: print("!!", name, repr(e)[:120])
s = "// Written by scripts/brands.py. Do not edit. [width at 240 high, ink, background, layers]\nexport type Logo = [number, string, string, (string | [string, string])[]];\nexport const LOGOS: Record<string, Logo> = {\n"
for n in sorted(data, key=str.lower): t = json.dumps(data[n], separators=(",", ":"), ensure_ascii=False); total += len(t); s += f"  {json.dumps(n, ensure_ascii=False)}: {t},\n"
open(OUT, "w").write(s + "};\n")
big = sorted(((len(json.dumps(v)), k) for k, v in data.items()), reverse=True)[:12]
print(len(data), "logos,", total // 1024, "KB;", big)
