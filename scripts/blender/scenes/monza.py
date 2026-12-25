"""Monza, late in the afternoon: a park with a race track in it."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *; import furniture as F
P = Place("Monza", 11); L = P.L; R = P.R; G = L["garage"]
F.materials(P, conc=(.95, .93, .88)); P.material("terracotta", (.42, .16, .08), .8)
# ground
P.ribbon("ground", "grass", -400, 900, -340, 340, -.05, 2)
F.road(P, kerbs=("red", "white"))
P.ribbon("ground", "green", -22, 60, L["road"][0] - 2.9, L["road"][0] - 1.15, .012, 4)       # painted run-off behind the kerb
P.ribbon("ground", "gravel", -160, 24, lambda x: P.lane(x) + 2.3 + 1.2, 20.4, .0, 50)
P.ribbon("ground", "lane", -160, 520, -15.4, -12.6, .01, 8)                                    # service road
F.box_marks(P)
# left: armco, wall, fence, two old stands under a roof
F.wall(P, "stand", -90, 330, -11.6, 1.0, m="conc"); F.catch(P, "stand", -90, 240, -11.7, 1.0, 3.0)
F.boards(P, -88, 330, -11.415, .12, .8, face=1)
for s in L["stands"]: F.stand(P, s, m="conc")
# right, before the pits: gravel, armco, then the park
F.armco(P, "near", -120, 40, 20.8, face=-1)
F.armco(P, "near", 12, 40, 21.0, face=-1)
# pit wall and garages
z = L["wall"]; F.wall(P, "near", 36, 400, z, 1.1, m="plaster", joints=0); F.boards(P, 37, 400, z - .175, .22, .82, face=-1)
for x in (35.2, 34.5, 33.8):                                                                      # tyres round the nose of the wall
    for zz in (z - .45, z + .3): F.tyres(P, "near", x, zz, 3, ring="white")
F.garages(P); F.timing_stands(P)
# the building over them: a strip of glass, a terrace, a thin white roof
gx0, gx1, gz = G["x0"] + .5, G["x0"] + G["pitch"] * G["n"], G["z"]
for g, a, b in (("near", gx0, 112), ("far", 112, gx1)):
    n = int((b - a) / 30) + 1; P.sweep(g, "plaster", a, b, [(gz - 1.3, 4.34), (gz - 1.3, 4.72), (gz + 10, 4.72), (gz + 10, 0)][::-1], n=n); P.sweep(g, "conc", a, b, [(gz + .4, 4.34), (gz - 1.3, 4.34)][::-1], n=n, caps=False)
    P.sweep(g, "glass", a, b, [(gz + 1.6, 4.72), (gz + 1.6, 7.3)][::-1], n=n, caps=False); P.sweep(g, "roof", a - 1, b, [(gz - 2.4, 7.42), (gz - 2.4, 7.66), (gz + 10.4, 7.78), (gz + 10.4, 7.3)][::-1], n=n); P.sweep(g, "roof", a - 1, b, [(gz + 1.6, 7.3), (gz - 2.4, 7.42)][::-1], n=n, caps=False)
    x = a
    while x < b: P.box(g, "steel", x, 4.72, gz + 1.55, .1, 2.6, .14); P.tube(g, "steel", (x, 4.7, gz - 1.1), (x, 7.4, gz - 1.1), .05, 6) if int(x) % 2 == 0 or g == "far" else None; x += 2.125 if g == "near" else 4.25
    P.box(g, "steel", (a + b) / 2, 5.74, gz - 1.22, b - a, .05, .05); 
    for k in range(3): P.box(g, "steel", (a + b) / 2, 4.95 + k * .26, gz - 1.22, b - a, .02, .02)
P.box("near", "plaster", gx0 - .4, 0, gz + 4.5, .8, 7.4, 11.4); F.mural(P, gx0 - .82, gz - .9, gz + 9.9, .9, 7.0)
# the podium that hangs over the pit lane
px = 145; P.truss("far", "steel", (px - 4, 7.2, gz + 1), (px - 4, 7.2, gz - 6.5), .8, .04, 1.2); P.truss("far", "steel", (px + 4, 7.2, gz + 1), (px + 4, 7.2, gz - 6.5), .8, .04, 1.2); P.box("far", "roof", px, 7.7, gz - 4.6, 12, .35, 5.2); P.box("far", "red", px, 8.05, gz - 7.1, 12, .9, .1)
# start gantry
gx = 100
for zz in (L["road"][0] - 2.2, 7.2): P.truss("far", "steel", (gx, 0, zz), (gx, 8.4, zz), .8, .05, 1.0)
P.truss("far", "steel", (gx, 7.9, L["road"][0] - 2.4), (gx, 7.9, 7.4), .9, .05, 1.0); F.boards(P, 0, 0.001, 0, 0, .001)
P.face("boards", "gantry", [(gx - .6, 6.7, 6.9), (gx - .6, 6.7, L["road"][0] - 2), (gx - .6, 8.5, L["road"][0] - 2), (gx - .6, 8.5, 6.9)], [(1, 0), (0, 0), (0, 1), (1, 1)]); P.material("gantry", (.02, .02, .02))
P.material("fence", (.5, .5, .5))
O = P.finish(); O["fence"].hide_render = True
# --- the park
T = P.tree_kinds(["tree_small_02", "jacaranda_tree", "island_tree_03"]); big = [t for t in T]
cards = []
def wood(n, x0, x1, z0, z1, h0, h1, card):
    for _ in range(n): x, zz, h, k = R.uniform(x0, x1), R.uniform(z0, z1), R.uniform(h0, h1), R.randrange(2 if card else 3); o = P.plant(big[k], x, zz, h); cards.append((x, zz, h, k)) if card else None; o["far"] = 0 if card else 1
wood(30, -70, 26, -34, -16, 11, 17, True); wood(46, 20, 250, -46, -31, 14, 21, True); wood(34, -90, 40, 24, 42, 11, 18, True); wood(16, 44, 260, 34, 50, 13, 19, True)
wood(260, -200, 520, -170, -48, 14, 23, False); wood(240, -200, 520, 50, 190, 14, 23, False); wood(150, 330, 640, -120, 140, 14, 24, False); wood(120, -420, -140, -140, 140, 14, 24, False)
for _ in range(150):  # undergrowth, so the wood has a floor and no daylight under it
    q = R.random() < .5; o = P.plant(big[2], R.uniform(-110, 40) if q else R.uniform(-110, 330), R.uniform(44, 60) if q else R.uniform(-62, -48), R.uniform(3, 6)); o["far"] = 1
P.sky("qwantani_late_afternoon_puresky", None, 1.0, 5, sun=(1, .80, .56), sunk=6.0, sundeg=1.0)
exec(open(f"{HERE}/output.py").read())
