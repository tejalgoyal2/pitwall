"""Lusail at night: a wide desert track under floodlights, a long lit building with a roof like a wave, the new city glowing behind."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *; import furniture as F
P = Place("Qatar", 37); L = P.L; R = P.R; G = L["garage"]; P.garage_watts = 170
F.materials(P, asphalt=(.55, .55, .57), lane=(.62, .62, .64), conc=(.86, .86, .87), grass=(.40, .95, .42)); P.material("maroon", (.23, .015, .045), .5); P.material("turf", rough=1, tex="grass_ground", tile=3, tint=(.34, .78, .30))
P.ribbon("ground", "sand", -400, 900, -340, 340, -.05, 2)
F.road(P, kerb=(-40, 70), kerbs=("maroon", "white")); F.box_marks(P); a, b = L["road"]; ln = P.lane; W = L["lane"]["w"]
P.ribbon("ground", "lane", -160, 520, b - .5, L["wall"], .002, 6); P.ribbon("ground", "lane", -160, 46, lambda x: ln(x), lambda x: ln(x) + W / 2 + 1.0, .003, 60)
P.ribbon("ground", "turf", -160, 520, a - 5.6, a - 1.15, .006, 6); P.ribbon("ground", "lane", -160, 520, a - 13.5, a - 5.6, .004, 6)
P.ribbon("ground", "turf", -160, 44, lambda x: ln(x) + W / 2 + .9, lambda x: ln(x) + W / 2 + 4.6, .006, 60); P.ribbon("ground", "lane", -160, 44, lambda x: ln(x) + W / 2 + 4.6, 27, .004, 40)
for i in range(7): x = -96 + i * 18; P.face("ground", "maroon", [(x + 9, .012, 26.6), (x + 13, .012, 26.6), (x + 4, .012, ln(x) + W / 2 + 5), (x, .012, ln(x) + W / 2 + 5)])
# barriers
zl = a - 14; F.wall(P, "stand", -150, 380, zl, 1.05); F.catch(P, "stand", -148, 250, zl - .1, 1.05, 3.0); F.boards(P, -148, 380, zl + .175, .2, .78, face=1)
F.wall(P, "near", -150, 46, 27.4, 1.05); F.boards(P, -148, 45, 27.4 - .175, .2, .78, face=-1); F.catch(P, "near", -148, 44, 27.5, 1.05, 3.0, face=-1)
for i in range(38):                                                                                       # tyre wall, wrapped, on the outside
    P.box("near", "maroon" if i % 6 < 3 else "white", -44 + i * 2.02, 0, 26.7, 1.96, 1.0, .8, skip="b")
z = L["wall"]; F.wall(P, "near", 40, 420, z, 1.1, joints=0); F.boards(P, 41, 420, z - .175, .2, .85, face=-1)
for i in range(3):
    for zz in (z - .45, z + .3): F.tyres(P, "near", 39.2 - i * .72, zz, 3, ring="white")
F.garages(P); F.timing_stands(P)
# the building: two lit floors behind glass, and a white roof that swells over them, edged with light
gx0, gx1, gz = G["x0"] + .5, G["x0"] + G["pitch"] * G["n"] + 20, G["z"]; roof = lambda x: 14.2 + 3.6 * math.sin((x - 60) * .034) + 1.2 * math.sin((x - 20) * .011)
tip = lambda x: gz - 6.5 - 2.6 * math.sin((x - 60) * .034 + .7)
for g, p, q in (("near", gx0, 112), ("far", 112, gx1)):
    n = int((q - p) / 4)
    for y0, y1, back in ((4.34, 4.95, -.4), (8.35, 8.85, -1.2)): P.sweep(g, "roof", p, q, [(gz + back, y0), (gz + back, y1), (gz + 12, y1), (gz + 12, y0)][::-1], n=max(1, n // 6)); P.sweep(g, "roof", p, q, [(gz + 12, y0), (gz + back, y0)], n=max(1, n // 6), caps=False)
    for y0, y1 in ((4.95, 8.35), (8.85, 12.2)):
        P.sweep(g, "glass", p, q, [(gz + 2.0, y0), (gz + 2.0, y0 + .02)][::-1], n=1, caps=False)
        P.face(g, "panel", [(q, y0, gz + 9), (p, y0, gz + 9), (p, y1, gz + 9), (q, y1, gz + 9)]); P.box("light", "glow_led", (p + q) / 2, y1 - .22, gz + 4.0, q - p - 2, .05, .3); P.box("light", "glow_led", (p + q) / 2, y1 - .22, gz + 7.0, q - p - 2, .05, .3)
        x = p
        while x < q: P.box(g, "steel", x, y0, gz + 2, .09, y1 - y0, .16, skip="tb"); P.box(g, "panel", x + 4, y0, gz + 6.5, .2, y1 - y0, 4.4, skip="tb") if int((x - p) / 2.4) % 8 == 0 else None; x += 2.4
        x = p + 6
        while x < q: P.area((x, y1 - .3, gz + 5.5), (x, y0, gz + 5.5), 11, 5, 190, (1, .86, .70)); x += 12
        P.box(g, "steel", (p + q) / 2, y0 + 1.0, gz + 2 - 2.0 if y0 < 6 else gz + 1.0, q - p, .05, .05)
        for k in range(3): P.box(g, "steel", (p + q) / 2, y0 + .25 + k * .25, gz + 2 - 2.0 if y0 < 6 else gz + 1.0, q - p, .02, .02)
    for i in range(n):
        u, v = lerp(p, q, i / n), lerp(p, q, (i + 1) / n); prof = lambda x: [(tip(x), roof(x) - .1), (tip(x) + 1.2, roof(x) + .62), (gz + 6, roof(x) + 1.4), (gz + 16, roof(x) - 2.2), (gz + 16, roof(x) - 3.0), (gz + 6, roof(x) + .4), (tip(x) + 1.2, roof(x) - .2), (tip(x), roof(x) - .1)]
        for (za, ya), (zb, yb), (zc, yc), (zd, yd) in zip(prof(u), prof(u)[1:], prof(v), prof(v)[1:]): P.face(g, "roof", [(u, ya, za), (v, yc, zc), (v, yd, zd), (u, yb, zb)][::-1])
        P.face("light", "glow_led", [(v, roof(v) - .22, tip(v) - .05), (u, roof(u) - .22, tip(u) - .05), (u, roof(u) - .02, tip(u) - .05), (v, roof(v) - .02, tip(v) - .05)])
        if i % 3 == 0: P.tube(g, "roof", (u, 4.6, gz + 1.2), (u, roof(u) + .1, tip(u) + 4.5), .16, 8, .10); P.area((u, 12.0, gz - 1), (u, roof(u), gz - 2.5), 8, 3, 260, (1, .92, .84))
P.box("near", "roof", gx0 - .4, 0, gz + 6, .8, 12.4, 13); F.mural(P, gx0 - .82, gz + .2, gz + 11.8, 4.4, 11.6)
# the grandstand over the road and its own long canopy
for s in L["stands"]:
    F.stand(P, s, roof=False); x0, x1 = s["x0"], s["x1"]; zb = s["z"] - s["rows"] * s["run"]; top = s["y"] + s["rows"] * s["rise"]; n = 40; rf = lambda x: top + 7 + 2.6 * math.sin((x - x0) * .045)
    for i in range(n):
        u, v = lerp(x0 - 3, x1 + 3, i / n), lerp(x0 - 3, x1 + 3, (i + 1) / n); prof = lambda x: [(s["z"] + 4, rf(x) + 1.5), (zb - 1, rf(x)), (zb - 1, rf(x) - .6), (s["z"] + 3.6, rf(x) + 1.0), (s["z"] + 4, rf(x) + 1.5)]
        for (za, ya), (zb_, yb), (zc, yc), (zd, yd) in zip(prof(u), prof(u)[1:], prof(v), prof(v)[1:]): P.face("stand" if u < 90 else "far", "roof", [(u, ya, za), (v, yc, zc), (v, yd, zd), (u, yb, zb_)])
        P.face("light", "glow_led", [(u, rf(u) + 1.12, s["z"] + 4.06), (v, rf(v) + 1.12, s["z"] + 4.06), (v, rf(v) + 1.34, s["z"] + 4.06), (u, rf(u) + 1.34, s["z"] + 4.06)])
        if i % 4 == 0: P.tube("stand" if u < 90 else "far", "steel", (u, 0, zb - 1), (u, rf(u), zb - 1), .28, 8); P.truss("stand" if u < 90 else "far", "steel", (u, rf(u) - .3, zb - 1), (u, rf(u) + .9, s["z"] + 3), .8, .04, 1.6); P.area((u, rf(u) - .6, s["z"] - 8), (u, 6, s["z"] - 11), 6, 3, 900, (1, .96, .9))
# floodlights, the reason anyone can see
for i in range(10):
    x = -110 + i * 44
    for zz, f in ((-24.5, 1), (30.5 if x < 40 else None, -1)):
        if zz is None: continue
        F.lamp_mast(P, "stand" if f > 0 else "near", x, zz, 27, 12, f); P.area((x, 27.5, zz + .5 * f), (x + 6, 0, 0), 5, 1.6, 17000, (.93, .96, 1), 92)
for i in range(6): x = 60 + i * 44; F.lamp_mast(P, "far", x, G["z"] + 20, 30, 12, -1); P.area((x, 31, G["z"] + 19), (x, 0, 2), 5, 1.6, 15000, (.93, .96, 1), 90)
# gantry
gx = 104
for zz in (a - 2.2, 8.6): P.truss("far", "steel", (gx, 0, zz), (gx, 8.6, zz), .8, .05, 1.0)
P.truss("far", "steel", (gx, 8.1, a - 2.4), (gx, 8.1, 8.8), .9, .05, 1.0); P.material("gantry", (.02, .02, .02)); P.face("boards", "gantry", [(gx - .6, 6.9, 8.4), (gx - .6, 6.9, a - 2), (gx - .6, 8.7, a - 2), (gx - .6, 8.7, 8.4)], [(1, 0), (0, 0), (0, 1), (1, 1)][::1])
P.material("fence", (.5, .5, .5)); O = P.finish(); O["fence"].hide_render = True; cards = []
exec(open(f"{HERE}/palm.py").read())
for i in range(12):
    x, zz = -100 + i * 11.6 + R.uniform(-1, 1), 33.5 + R.uniform(-1, 1); h = R.uniform(8.5, 11); o = palm(x, zz, h); o["far"] = 0; cards.append((x, zz, h, 3))
exec(open(f"{HERE}/lusail_far.py").read())
RANGE = 3.0; FARGROUND = (.30, .25, .19); PLATETOP = 40; EXPO = 0; ASK = dict(yaw=-152, pitch=14, dist=15.5, at=(2.8, .1, 2.8), fov=35, shift=(.0356, .17))
exec(open(f"{HERE}/output.py").read())
