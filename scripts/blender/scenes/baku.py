"""Baku, the last hour of sun: a street circuit between limestone fronts and the Caspian, the Flame Towers over the roofs."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *; import furniture as F
P = Place("Baku", 23); L = P.L; R = P.R; G = L["garage"]
F.materials(P, asphalt=(.70, .70, .71), conc=(.88, .87, .84))
P.material("stone", rough=.9, tex="concrete_wall_008", tile=6, tint=(1.22, 1.08, .86)); P.material("stone2", rough=.85, tex="concrete_wall_008", tile=6, tint=(1.36, 1.24, 1.04)); P.material("paving", rough=.9, tex="concrete_wall_008", tile=3, tint=(.82, .78, .71))
z0 = P.lane(-60) + L["lane"]["w"] / 2; ln = P.lane; W = L["lane"]["w"]
P.ribbon("ground", "paving", -400, 900, -340, 340, -.05, 2)
F.road(P, kerb=(-30, 26), kerbs=("red", "white")); F.box_marks(P)
P.ribbon("ground", "blue", -30, 26, L["road"][0] - 1.9, L["road"][0] - 1.15, .012, 2)
# walls hard against both sides, fences leaning over the road
zr = L["road"][0] - 2.1; F.wall(P, "stand", -150, 330, zr, 1.05, joints=4); F.catch(P, "stand", -148, 250, zr - .1, 1.05, 3.1); F.boards(P, -148, 330, zr + .175, .2, .78, face=1)
zl = lambda x: max(z0 + .9, ln(x) + W / 2 + .9)
xs = [-150, -60, -20, 0, 6, 11, 15, 19, 23, 27, 31, 36, G["x0"] + .3]
for a, b in zip(xs, xs[1:]):
    za, zb = zl(a), zl(b)
    if abs(za - zb) < .02: F.wall(P, "near", a, b, za, 1.05, joints=4); F.boards(P, a, b, za - .18, .2, .78, face=-1); F.catch(P, "near", a, b - 2, za + .1, 1.05, 3.1, face=-1)
    else:
        n = 4
        for i in range(n):
            u, v = lerp(a, b, i / n), lerp(a, b, (i + 1) / n); s, t = zl(u), zl(v); P.face("near", "conc", [(v, 0, t), (u, 0, s), (u, 1.05, s), (v, 1.05, t)]); P.face("near", "conc", [(v, 1.05, t), (u, 1.05, s), (u, 1.05, s + .32), (v, 1.05, t + .32)])
            P.face("boards", "board", [(v, .2, t - .01), (u, .2, s - .01), (u, .98, s - .01), (v, .98, t - .01)], [(-v * P.S / 32, 0), (-u * P.S / 32, 0), (-u * P.S / 32, 1), (-v * P.S / 32, 1)]); P.tube("near", "steel", (u, 1, s + .2), (u, 3.2, s + .2), .05, 5); P.tube("near", "steel", (u, 3.2, s + .2), (u, 4.1, s - .5), .05, 5)
            P.face("fence", "fence", [(v, 1.05, t + .2), (u, 1.05, s + .2), (u, 3.2, s + .2), (v, 3.2, t + .2)], [(v, 0), (u, 0), (u, 2.15), (v, 2.15)]); P.face("fence", "fence", [(v, 3.2, t + .2), (u, 3.2, s + .2), (u, 4.1, s - .5), (v, 4.1, t - .5)], [(v, 0), (u, 0), (u, 1), (v, 1)])
# pit wall, with the barrier at its nose that everybody remembers
z = L["wall"]; F.wall(P, "near", 33, 400, z, 1.15, m="conc", joints=4); F.boards(P, 34, 400, z - .175, .22, .85, face=-1); F.catch(P, "near", 36, 44, z + .02, 1.15, 1.6, lean=.05, face=-1); F.catch(P, "far", 84, 250, z + .02, 1.15, 1.6, lean=.05, face=-1)
for i in range(4): P.box("near", "blue" if i % 2 else "white", 32.3 - i * .62, 0, z, .6, 1.15, 1.3 + (.16 if i < 3 else -.2), skip="b")
F.garages(P); F.timing_stands(P)
# a clean two-storey pit building put up for the race
gx0, gx1, gz = G["x0"] + .5, G["x0"] + G["pitch"] * G["n"], G["z"]
for g, a, b in (("near", gx0, 112), ("far", 112, gx1)):
    n = int((b - a) / 30) + 1; P.sweep(g, "roof", a, b, [(gz - .1, 4.34), (gz - .1, 5.0), (gz + 11, 5.0), (gz + 11, 0)][::-1], n=n); P.sweep(g, "glass", a, b, [(gz + .5, 5.0), (gz + .5, 8.1)][::-1], n=n, caps=False)
    P.sweep(g, "roof", a - .8, b, [(gz - 3.4, 8.55), (gz - 3.4, 8.95), (gz + 11.4, 8.7), (gz + 11.4, 8.1), (gz + .5, 8.1)][::-1], n=n)
    x = a
    while x < b: P.box(g, "roof", x, 5.0, gz + .42, .22, 3.1, .3); P.tube(g, "roof", (x, 5.0, gz - .05), (x, 8.6, gz - 3.1), .07, 6) if int((x - a) / 2.125) % 4 == 0 else None; x += 2.125
P.box("near", "roof", gx0 - .4, 0, gz + 5.2, .8, 8.3, 12); F.mural(P, gx0 - .82, gz - .3, gz + 10.5, 1.0, 7.8)
# the sea side: a temporary stand on scaffolding, then the boulevard's trees and lamps
for s in L["stands"]: F.stand(P, s, m="conc", roof=False); F.scaffold(P, "stand" if s["x0"] < 90 else "far", s)
for i in range(12): F.lamp(P, "stand" if i < 8 else "far", -60 + i * 22, -9.6 if i < 4 else -28, 8.5 if i >= 4 else 9.5, face=1, old=False)
for i in range(6): F.lamp(P, "near", -72 + i * 18, z0 + 4.2, 5.4, old=True)
# the city side: street fronts, then the palace on the square
F.facade(P, "near", -108, -70, 27, floors=5, seed=1); F.facade(P, "near", -66, -26, 25.5, floors=4, fh=4.6, bay=3.8, seed=0); F.facade(P, "near", -22, 14, 27.5, floors=5, fh=4.0, seed=2); F.facade(P, "near", 17.5, 40, 31, floors=4, fh=4.8, bay=4.2, seed=1)
F.facade(P, "far", 74, 98, 58, floors=8, fh=4.6, bay=4, seed=1); F.facade(P, "far", 98, 172, 62, floors=6, fh=5, bay=4.6, ground="arch", seed=0); F.facade(P, "far", 172, 196, 58, floors=8, fh=4.6, bay=4, seed=2)
for xx in (86, 184): F.facade(P, "far", xx - 7, xx + 7, 60, y=37.8, floors=3, fh=4.6, bay=3.5, depth=12); P.box("far", "stone2", xx, 52.6, 66, 9, 4, 9); P.tube("far", "stone2", (xx, 56.6, 66), (xx, 64, 66), 2.6, 10, .2)
# gantry
gx = 96
for zz in (zr - .8, 7.2): P.truss("far", "steel", (gx, 0, zz), (gx, 8.4, zz), .8, .05, 1.0)
P.truss("far", "steel", (gx, 7.9, zr - 1), (gx, 7.9, 7.4), .9, .05, 1.0)
a, b = (gx - .6, 6.7, 6.9), (gx - .6, 6.7, zr); P.material("gantry", (.02, .02, .02)); P.face("boards", "gantry", [a, b, (b[0], 8.5, b[2]), (a[0], 8.5, a[2])], [(0, 0), (1, 0), (1, 1), (0, 1)])
P.material("fence", (.5, .5, .5)); O = P.finish(); O["fence"].hide_render = True
# --- trees
T = P.tree_kinds(["tree_small_02", "jacaranda_tree", "island_tree_03"]); cards = []
def tree(x, zz, h, k, card=True): o = P.plant(T[k], x, zz, h); o["far"] = 0 if card else 1; cards.append((x, zz, h, k)) if card else None
for i in range(11): tree(-96 + i * 13 + R.uniform(-1.5, 1.5), 21.6 + R.uniform(-.4, .6), R.uniform(7, 9.5), 0)
exec(open(f"{HERE}/palm.py").read())
for i in range(26):
    x = -110 + i * 11 + R.uniform(-1, 1); zz = -30 + R.uniform(-1.5, 1.5) if x > 14 else -17.5 + R.uniform(-1, 1); h = R.uniform(8.5, 12); o = palm(x, zz, h); o["far"] = 0; cards.append((x, zz, h, 3))
for i in range(26): tree(-105 + i * 11.4, -38 + R.uniform(-3, 3) if i > 11 else -24 + R.uniform(-2, 2), R.uniform(8, 12), R.choice([0, 1, 1]))
# --- the distance
exec(open(f"{HERE}/baku_far.py").read())
P.sky("qwantani_late_afternoon_puresky", None, 1.0, 5, sun=(1, .74, .47), sunk=6.2, sundeg=1.2)
FARGROUND = (.42, .37, .30); RANGE = 2.6; EYE = (45, 3, 0); ASK = dict(yaw=160 * 0 - 160, pitch=6.5, dist=12.6, at=(2.4, .5, 1.9), fov=38, shift=(.0356, .16))
exec(open(f"{HERE}/output.py").read())
