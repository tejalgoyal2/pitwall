"""What every pit entry has: road, paint, kerbs, walls, garages, timing stands, grandstands. Each place dresses them differently."""
import math
from kit import lerp, smooth

def materials(P, asphalt=(.62, .62, .64), lane=(.72, .72, .74), conc=(.86, .85, .82), grass=(.62, .95, .50), team=(.35, .36, .38), led=1.):
    M = P.material
    M("asphalt", rough=.85, tex="clean_asphalt", tile=5, tint=asphalt); M("lane", rough=.8, tex="clean_asphalt", tile=4, tint=lane)
    M("white", (.82, .82, .79), .6); M("yellow", (.95, .62, .04), .6); M("red", (.62, .035, .03), .55); M("green", (.06, .23, .11), .7); M("blue", (.03, .12, .42), .55)
    M("conc", rough=.9, tex="concrete_floor_worn_001", tile=4, tint=(conc[0] * 1.9, conc[1] * 1.9, conc[2] * 1.9)); M("plaster", rough=.9, tex="concrete_wall_008", tile=5, tint=(1.25, 1.22, 1.18))
    M("grass", rough=1, tex="grass_ground", tile=4, tint=grass); M("gravel", rough=1, tex="gravel_floor", tile=3); M("sand", rough=1, tex="aerial_sand", tile=8)
    M("steel", (.55, .56, .58), .4, .8); M("dark", (.025, .027, .03), .5); M("mid", (.18, .19, .2), .6); M("glass", (.03, .035, .04), .08); M("roof", (.8, .8, .8), .5); M("panel", (.62, .63, .65), .5); M("epoxy", (.55, .56, .57), .25)
    M("rubber", (.012, .012, .013), .8); M("board", (.3, .3, .32), .6); M("seat", (.45, .46, .48), .7)
    for i in range(5): M(f"banner{i}", (.5, .5, .5), .5)
    M("mural", (.4, .4, .42), .6)
    for i in range(11): M(f"team{i}", team, .5)
    M("glow_led", (1, .97, .92), emit=led); M("glow_screen", (.35, .6, .9), emit=.6); M("glow_warm", (1, .72, .38), emit=3)

def road(P, x0=-160, x1=520, kerb=(-22, 60), kerbs=("red", "white"), wedge="white", verge="grass", shoulder=3.2):
    L = P.L; a, b = L["road"]; W = L["lane"]["w"]; ln = P.lane; op = L["open"]; g = L["garage"]
    P.ribbon("ground", "asphalt", x0, x1, a, b, 0, 40)
    P.ribbon("ground", "lane", x0, op, lambda x: ln(x) - W / 2, lambda x: ln(x) + W / 2, .012, 180)
    P.ribbon("ground", "lane", op, x1, lambda x: ln(op) - W / 2, g["z"] + .3, .012, 20)
    P.ribbon("ground", "lane", 33, op, L["wall"], lambda x: max(L["wall"], ln(x) - W / 2), .011, 20); P.ribbon("ground", "lane", op, x1, L["wall"], ln(op) - W / 2, .011, 4)   # up to the pit wall
    # edge lines
    for z in (a + .18, b - .38): P.ribbon("ground", "white", x0 if z < 0 else -160, x1 if z < 0 else -1, z, z + .2, .024, 30)
    P.ribbon("ground", "white", 34, x1, b - .38, b - .18, .024, 20)
    x = -150
    while x < L["lane"]["x0"] - 6: z = ln(-40) - W / 2 - .05; P.ribbon("ground", "white", x, x + 3, z, z + .2, .026, 1); x += 6
    P.ribbon("ground", "white", L["lane"]["x0"] - 5, op, lambda x: ln(x) - W / 2 - .05, lambda x: ln(x) - W / 2 + .15, .026, 140)
    P.ribbon("ground", "white", L["lane"]["x0"] - 2, op, lambda x: ln(x) + W / 2 - .2, lambda x: ln(x) + W / 2, .026, 100)
    zf = ln(op) + W / 2 - .35; P.ribbon("ground", "white", op - 3, x1, zf, zf + .12, .026, 6); z = ln(op) - W / 2 + .1; P.ribbon("ground", "white", op, x1, z, z + .16, .026, 6)
    # the painted wedge where the two roads part
    for i in range(16):
        x = L["lane"]["x0"] + 9 + i * 2.6; p, q = b + .1, ln(x) - W / 2 - .25
        if q - p < .5: continue
        q = min(q, L["wall"] - .8); P.face("ground", wedge, [(x + 2.2, .02, q), (x + 2.75, .02, q), (x + .55, .02, p), (x, .02, p)])
    # grid slots
    for i in range(14):
        z = 2.7 if i % 2 else a + 2.6; x = 30 + i * 8
        P.ribbon("ground", "white", x - .08, x + .08, z - 1.25, z + 1.25, .027, 1)
        for s in (-1.25, 1.09): P.ribbon("ground", "white", x - 1.4, x, z + s, z + s + .16, .027, 1)
    # kerb: a real one, ramped, in blocks
    x, i = kerb[0], 0
    while x < kerb[1]:
        P.sweep("ground", kerbs[i % len(kerbs)], x, x + 1.6, [(a - 1.15, 0), (a - 1.05, .065), (a - .62, .055), (a, .004)], caps=False); x += 1.6; i += 1
    return ln

def box_marks(P):
    """where the car stops, painted on the pit lane"""
    L = P.L; B = L["box"]; z = P.pitz(B)
    for s in (-1, 1):
        P.ribbon("ground", "team0", B + s * 3.35 - .09, B + s * 3.35 + .09, z - 1.55, z + 1.55, .03, 1)
        for t in (-1.55, 1.4): P.ribbon("ground", "team0", B + s * 2.55 - .85, B + s * 2.55 + .85, z + t, z + t + .15, .03, 1)
    P.ribbon("ground", "yellow", B + 2.9, B + 3.12, z - 1.2, z + 1.2, .032, 1)
    for wx in (-1.62, 1.72):
        for s in (-1, 1): P.ribbon("ground", "yellow", B + wx - .5, B + wx + .5, z + s * 1.12 - .04, z + s * 1.12 + .04, .031, 1)

def armco(P, g, x0, x1, z, step=2.0, h=.95, face=1, yf=lambda x: 0):
    """three-rail steel barrier on posts"""
    for r in range(3):
        y = .12 + r * .3; P.sweep(g, "steel", x0, x1, [(z, y), (z + .07 * face, y + .05), (z + .02 * face, y + .13), (z + .07 * face, y + .21), (z, y + .26)][::face], n=max(1, int((x1 - x0) / 30)), caps=False)
    x = x0
    while x < x1: P.box(g, "steel", x, 0, z - .09 * face, .1, h + .05, .12, skip="b"); x += step

def wall(P, g, x0, x1, z, h=1.0, t=.32, m="conc", joints=4.0, cap=None):
    P.sweep(g, m, x0, x1, [(z + t / 2 + .1, 0), (z + t / 2 + .1, .1), (z + t / 2, .24), (z + t / 2, h), (z - t / 2, h), (z - t / 2, .24), (z - t / 2 - .1, .1), (z - t / 2 - .1, 0)], n=max(1, int((x1 - x0) / 40)))
    if joints:
        x = x0 + joints
        while x < min(x1, 200): P.box(g, "dark", x, .02, z, .03, h - .015, t + .012, skip="b"); x += joints

def catch(P, g, x0, x1, z, y=1.0, h=2.9, lean=.7, face=1, step=4.):
    """debris fence: posts that lean over the road at the top, cables, mesh"""
    x = x0
    while x <= x1:
        P.tube(g, "steel", (x, 0, z), (x, y + h * .72, z), .05, 5); P.tube(g, "steel", (x, y + h * .72, z), (x, y + h, z + lean * face), .045, 5); x += step
    for k in range(5): yy = y + h * .72 * (k + .5) / 5; P.tube(g, "steel", (x0, yy, z), (x1, yy, z), .012, 3)
    n = max(1, int((x1 - x0) / 60))
    for i in range(n):
        p, q = lerp(x0, x1, i / n), lerp(x0, x1, (i + 1) / n); t = h * .72
        P.face("fence", "fence", [(p, y, z), (q, y, z), (q, y + t, z), (p, y + t, z)], [(p, 0), (q, 0), (q, t), (p, t)]); P.face("fence", "fence", [(p, y + t, z), (q, y + t, z), (q, y + h, z + lean * face), (p, y + h, z + lean * face)], [(p, t), (q, t), (q, t + 1), (p, t + 1)])

def boards(P, x0, x1, z, y, h, face=-1, m="board", per=32.):
    """advertising: one long strip of names, uv in lengths of the strip, reading the right way round"""
    k = face * P.S / per; a, b = (x1, x0) if face < 0 else (x0, x1)
    P.face("boards", m, [(a, y, z), (b, y, z), (b, y + h, z), (a, y + h, z)], [(a * k, 0), (b * k, 0), (b * k, 1), (a * k, 1)])

def tyres(P, g, x, z, n=4, y=0, ring="red", r=.36, w=.38):
    for i in range(n):
        yy = y + i * (w + .01); P.tube(g, "rubber", (x, yy, z), (x, yy + w, z), r, 14); P.face(g, "rubber", [(x + r * math.cos(-a * math.tau / 14), yy + w, z + r * math.sin(-a * math.tau / 14)) for a in range(14)])
    yy = y + n * (w + .01) + .002
    for a in range(14):
        c = lambda k, R: (x + R * math.cos(-k * math.tau / 14), yy, z + R * math.sin(-k * math.tau / 14)); P.face(g, ring, [c(a, .33), c(a + 1, .33), c(a + 1, .29), c(a, .29)])

def cabinet(P, g, x, z, w=1.4, h=1.0, d=.7, m="dark", ry=0, drawers=4, top="steel"):
    P.box(g, m, x, .1, z, w, h - .14, d, ry, "b"); P.box(g, top, x, h - .04, z, w + .06, .05, d + .06, ry)
    c, s = math.cos(ry), math.sin(ry)
    for i in range(drawers):
        y = .16 + i * (h - .24) / drawers
        for k in (-1, 1): f = -(d / 2 + .012); P.box(g, "mid", x + k * w / 4 * c + f * s, y, z - k * w / 4 * s + f * c, w / 2 - .05, (h - .24) / drawers - .03, .02, ry); f -= .02; P.box(g, "steel", x + k * w / 4 * c + f * s, y + (h - .24) / drawers - .09, z - k * w / 4 * s + f * c, w / 2 - .2, .02, .02, ry)

def garages(P, first=1, height=4.0, depth=9.0, fascia=1.0, door=3.35):
    """the bays: lit inside, panelled in team colours, full of the things that are really in there"""
    G = P.L["garage"]; z0 = G["z"]; R = P.R
    for i in range(G["n"]):
        x = P.L["box"] + (i - 1) * G["pitch"]; w = G["w"]; g = "near" if i < 4 else "far"; T = f"team{[10, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10][i % 12]}"; full = i < 5; x0, x1 = x - w / 2, x + w / 2; zb = z0 + depth
        # pier between bays
        P.box(g, "panel", x1 + (G["pitch"] - w) / 2, 0, z0 + depth / 2, G["pitch"] - w, height, depth + .2, skip="bt"); P.box(g, "steel", x1 + (G["pitch"] - w) / 2, 0, z0 - .14, .5, height, .08, skip="b")
        if i == 0: P.box(g, "panel", x0 - (G["pitch"] - w) / 2, 0, z0 + depth / 2, G["pitch"] - w, height, depth + .2, skip="bt")
        P.face("floor", "epoxy", [(x0, .05, zb), (x1, .05, zb), (x1, .05, z0), (x0, .05, z0)]); P.ribbon("floor", T, x0, x1, z0 + .02, z0 + .14, .056, 1)
        P.face(g, "dark", [(x0, height, z0), (x1, height, z0), (x1, height, zb), (x0, height, zb)])
        # back wall and side walls: a pale panel, a band of colour, a dark foot
        for (ya, yb, m) in ((0, .35, "dark"), (.35, 1.25, T), (1.25, 1.31, "white"), (1.31, height, "panel")):
            P.face(g, m, [(x1, ya, zb), (x0, ya, zb), (x0, yb, zb), (x1, yb, zb)])
            for xx, s in ((x0, 1), (x1, -1)): xs = xx + s * .012; P.face(g, m, ([(xs, ya, zb), (xs, ya, z0), (xs, yb, z0), (xs, yb, zb)] if s > 0 else [(xs, ya, z0), (xs, ya, zb), (xs, yb, zb), (xs, yb, z0)]))
        # panel joints
        if full:
            for k in range(1, 8): P.box(g, "mid", x0 + k * w / 8, .35, zb - .01, .02, height - .35, .02, skip="bt")
        # door head: the fascia carries the team's name
        P.box(g, T, x, door, z0 - .02, w, fascia, .22); P.box(g, "steel", x, door - .06, z0 - .02, w, .06, .26); P.box(g, "mid", x, door - .02, z0 + .35, w, .5, .42)
        # light: a frame over each car, and a strip across the back
        for cx in (x - w * .25, x + w * .25):
            P.area((cx, height - .24, z0 + 4.2), (cx, 0, z0 + 4.2), 4.6, 4.2, P.garage_watts)
            for dz in (2.0, 6.4): P.box("light", "glow_led", cx, height - .2, z0 + dz, 4.9, .05, .12)
            for dx in (-2.45, 2.45): P.box("light", "glow_led", cx + dx, height - .2, z0 + 4.2, .12, .05, 4.3)
            P.truss(g, "steel", (cx - 2.8, height - .32, z0 + 1.2), (cx - 2.8, height - .32, zb - .4), .28, .015, .6) if full else None
        if not full: continue
        # the team's own wall: its name and its partners, between the screens and the ceiling
        P.face("boards", f"banner{i}", [(x + 7.2, 1.42, zb - .03), (x - 7.2, 1.42, zb - .03), (x - 7.2, 3.62, zb - .03), (x + 7.2, 3.62, zb - .03)], [(0, 0), (1, 0), (1, 1), (0, 1)] if P.S > 0 else [(1, 0), (0, 0), (0, 1), (1, 1)])
        # cabinets round the walls, screens, a timing island between the two cars
        for k in range(5): cabinet(P, g, x0 + 1.2 + k * 1.55, zb - .5, 1.45, 1.02 if k % 2 else 1.25, .75, T if k in (1, 3) else "dark", 0)
        for k in range(4): cabinet(P, g, x1 - 1.2 - k * 1.55, zb - .5, 1.45, 1.02 if k % 2 else 1.25, .75, T if k in (1, 2) else "dark", 0)
        for sx, xx in ((1, x0 + .5), (-1, x1 - .5)):
            for k in range(3): cabinet(P, g, xx, z0 + 2.2 + k * 1.7, 1.55, 1.0, .75, "dark" if k != 1 else T, -sx * math.pi / 2)
            for k in range(3): P.box("light", "glow_screen", xx - sx * .43, 1.75, z0 + 2.2 + k * 1.7, .04, .5, .9); P.box(g, "dark", xx - sx * .47, 1.7, z0 + 2.2 + k * 1.7, .05, .6, 1.0)
        P.box(g, "dark", x, 0, z0 + 5.2, 1.0, 1.05, 4.4, skip="b"); P.box(g, T, x, 1.05, z0 + 5.2, 1.06, .06, 4.46)
        for k in range(4): zz = z0 + 3.6 + k * 1.05; P.box(g, "dark", x, 1.4, zz, .08, .56, .92); P.box("light", "glow_screen", x - .045, 1.43, zz, .01, .5, .86); P.box("light", "glow_screen", x + .045, 1.43, zz, .01, .5, .86); P.box(g, "steel", x, 1.1, zz, .06, .32, .06)
        for k, ring in enumerate(("red", "yellow", "white", "red")): tyres(P, g, x0 + 1.6 + (k % 2) * .8, z0 + .75 + (k // 2) * .8, 3 + (k % 2), ring=ring)
        tyres(P, g, x1 - 1.3, z0 + .8, 4, ring="yellow"); tyres(P, g, x1 - 2.1, z0 + .9, 3, ring="white")
        # booms over the box for the guns' air lines
        if i != 1:
            for s in (-2.4, 2.4): P.truss(g, "dark", (x + s, 3.05, z0 + .4), (x + s, 3.05, z0 - 4.6), .24, .014, .5)
            P.box(g, "dark", x, 2.95, z0 - 4.6, 5.4, .22, .22)

def timing_stands(P, n=8, first=1):
    """the pit wall itself: a roof, a row of stools and a bank of screens for each team, looking at the track"""
    G = P.L["garage"]; z = P.L["wall"]
    for i in range(first, n):
        if i == 1: continue   # the camera looks over the wall here
        x = P.L["box"] + (i - 1) * G["pitch"] + 3.5; g = "near" if i < 5 else "far"; T = f"team{[10, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10][i % 12]}"; w = 5.6
        P.box(g, "mid", x, .02, z + 1.25, w, .16, 1.7); P.box(g, T, x, .18, z + .32, w, 1.0, .16, skip="b"); P.box(g, "dark", x, 1.18, z + .42, w, .05, .55)
        for k in range(6):
            xx = x - w / 2 + .5 + k * .92; P.box(g, "dark", xx, 1.42, z + .3, .84, .5, .06); P.box("light", "glow_screen", xx, 1.45, z + .336, .78, .44, .01); P.box("light", "glow_screen", xx, 1.98, z + .336, .78, .40, .01) if k % 2 else None
            P.tube(g, "steel", (xx, .18, z + 1.15), (xx, .78, z + 1.15), .035, 6); P.box(g, "dark", xx, .78, z + 1.15, .42, .08, .4); P.box(g, "dark", xx, .86, z + 1.33, .4, .34, .05)
        P.sweep(g, T, x - w / 2 - .15, x + w / 2 + .15, [(z - .35, 2.62), (z - .1, 2.76), (z + 1.0, 2.86), (z + 2.1, 2.74), (z + 2.1, 2.64), (z - .35, 2.56)][::-1], caps=True)
        for s in (-1, 1): P.box(g, "dark", x + s * (w / 2 - .06), .18, z + .34, .1, 2.45, .1); P.box(g, "dark", x + s * (w / 2 - .06), .18, z + 1.9, .1, 2.5, .1)
        P.box("light", "glow_led", x, 2.60, z + .9, w - .6, .03, .08)

def stand(P, s, m="conc", roof=True, roofm="roof", back="conc", g=None, front=None):
    """raked concrete, stairs, seats' risers and a cantilever roof. People are added in the browser."""
    x0, x1, z, y, rows, run, rise = s["x0"], s["x1"], s["z"], s["y"], s["rows"], s["run"], s["rise"]; g = g or ("stand" if x0 < 90 else "far"); f = -1  # rows go away from the road
    prof = [(z, 0), (z, y)]
    for r in range(rows): prof += [(z + f * (r + 1) * run, y + r * rise), (z + f * (r + 1) * run, y + (r + 1) * rise)]
    zb = z + f * rows * run; top = y + rows * rise; prof += [(zb - .3, top + .9), (zb - .3, 0)]
    for (za, ya), (zz, yb) in zip(prof, prof[1:]): P.face(g, m, [(x0, ya, za), (x1, ya, za), (x1, yb, zz), (x0, yb, zz)])
    for xx, k in ((x0, 0), (x1, 1)):
        for r in range(rows): a, b = z + f * r * run, z + f * (r + 1) * run; q = [(xx, 0, a), (xx, 0, b), (xx, y + r * rise, b), (xx, y + r * rise, a)]; P.face(g, m, q if not k else q[::-1]); P.face(g, m, (q if not k else q[::-1]))
    # gangways, hand rails and a front parapet
    x = x0 + 9
    while x < x1 - 4:
        for r in range(rows): P.box(g, "white", x, y + r * rise, z + f * (r + .28) * run, 1.1, rise * .5, run * .5, skip="b")
        P.tube(g, "steel", (x + .6, y + 1, z), (x + .6, top + 1, zb), .025, 4); x += 14
    P.tube(g, "steel", (x0, y + 1.0, z + .06), (x1, y + 1.0, z + .06), .03, 4); x = x0
    while x < x1: P.tube(g, "steel", (x, y, z + .06), (x, y + 1, z + .06), .02, 3); x += 2.5
    if roof:
        n = max(2, round((x1 - x0) / 12)); H = top + 4.4; tip = z + 1.5
        for i in range(n + 1):
            x = lerp(x0 + .6, x1 - .6, i / n); P.box(g, "steel", x, 0, zb - .8, .34, H + 1.6, .5, skip="b")
            P.truss(g, "steel", (x, H + .55, zb - .8), (x, H + .1, tip), .7, .03, 1.5); P.tube(g, "steel", (x, H + 1.5, zb - .8), (x, H + .4, lerp(zb, tip, .62)), .05, 5)
        P.sweep(g, roofm, x0 - 1, x1 + 1, [(tip + .6, H - .30), (tip + .6, H + .02), (zb - 1.6, H + .62), (zb - 1.6, H + .5), (tip + .4, H - .1)][::-1], n=max(1, int((x1 - x0) / 24)))
        P.box(g, front or roofm, (x0 + x1) / 2, H - .55, tip + .62, x1 - x0 + 2, .75, .1)

def lamp_mast(P, g, x, z, h=22, heads=8, face=1, glow="glow_led"):
    P.tube(g, "steel", (x, 0, z), (x, h, z), .26, 8, .14); P.box(g, "steel", x, h - .2, z, 4.4, .16, .3)
    for r in range(2):
        for k in range(heads // 2): xx = x + (k - (heads / 2 - 1) / 2) * 1.05; yy = h - .1 + r * .85; P.box(g, "dark", xx, yy, z + .1 * face, .8, .6, .35); P.box("light", glow, xx, yy + .05, z + .29 * face, .7, .5, .03)

def facade(P, g, x0, x1, z, y=0, floors=4, fh=4.2, bay=3.4, face=-1, m="stone", trim="stone2", ground="arch", depth=14, top="balustrade", glassm="glass", ww=.42, seed=0):
    """a stone street front: arches at street level, windows with sills and hoods, cornices, a balustrade. face=-1 looks towards the road"""
    n = max(1, round((x1 - x0) / bay)); w = (x1 - x0) / n; f = face; Q = lambda pts: pts if f < 0 else pts[::-1]
    def quad(mm, xa, ya, xb, yb, zz): P.face(g, mm, Q([(xb, ya, zz), (xa, ya, zz), (xa, yb, zz), (xb, yb, zz)]))
    H = floors * fh; R = P.R
    for j in range(floors):
        yy = y + j * fh; gr = j == 0 and ground == "arch"
        for i in range(n):
            a, b = x0 + i * w, x0 + (i + 1) * w; o = w * (.31 if gr else ww / 2); c = (a + b) / 2; p, q = c - o, c + o; s, t = (yy + .05, yy + fh * .60) if gr else (yy + fh * .24, yy + fh * (.80 if j < floors - 1 else .72)); d = .55 if gr else .32; zi = z - f * d
            quad(m, a, yy, p, yy + fh, z); quad(m, q, yy, b, yy + fh, z); quad(m, p, yy, q, s, z)
            arch = gr or j == floors - 1
            if arch:
                k = 6; pts = [(c + o * math.cos(math.pi * u / k), t + o * math.sin(math.pi * u / k)) for u in range(k + 1)]
                for (xa, ya), (xb, yb) in zip(pts, pts[1:]):
                    P.face(g, m, Q([(xa, ya, z), (xb, yb, z), (xb, yy + fh, z), (xa, yy + fh, z)])); P.face(g, m, Q([(xb, yb, z), (xa, ya, z), (xa, ya, zi), (xb, yb, zi)]))
                P.face(g, glassm, Q([(q, s, zi), (p, s, zi)] + [(xx, yq, zi) for xx, yq in pts[::-1]]))
            else: quad(m, p, t, q, yy + fh, z); P.face(g, m, Q([(p, t, z), (q, t, z), (q, t, zi), (p, t, zi)])); quad(glassm, p, s, q, t, zi)
            for xx, k in ((p, 1), (q, -1)): e = [(xx, s, z), (xx, s, zi), (xx, t, zi), (xx, t, z)]; P.face(g, m, e if k * f < 0 else e[::-1])
            if not gr:
                P.box(g, trim, c, s - .16, z + f * .10, 2 * o + .4, .16, .3); P.box(g, "dark", c, s, zi + f * .03, .07, t - s, .05, skip="tb"); P.box(g, "dark", c, s + (t - s) * .62, zi + f * .03, 2 * o, .06, .05)
                if not arch: P.box(g, trim, c, t + .06, z + f * .10, 2 * o + .5, .2, .34); P.box(g, trim, c - o - .13, s, z + f * .05, .2, t - s, .14, skip="tb"); P.box(g, trim, c + o + .13, s, z + f * .05, .2, t - s, .14, skip="tb")
                if j == 1 and i % 3 == seed % 3: P.box(g, trim, c, yy - .05, z + f * .55, 2 * o + 1.0, .16, 1.1); [P.tube(g, "dark", (c - o - .4 + r * (2 * o + .8) / 7, yy + .1, z + f * 1.02), (c - o - .4 + r * (2 * o + .8) / 7, yy + 1.0, z + f * 1.02), .02, 3) for r in range(8)]; P.box(g, "dark", c, yy + 1.0, z + f * 1.02, 2 * o + .9, .05, .05)
        P.box(g, trim, (x0 + x1) / 2, yy + fh - .22, z + f * .14, x1 - x0 + .3, .22, .44) if j < floors - 1 else None
    Y = y + H; P.box(g, trim, (x0 + x1) / 2, Y, z + f * .22, x1 - x0 + .7, .38, .9); P.box(g, trim, (x0 + x1) / 2, Y - .3, z + f * .1, x1 - x0 + .4, .3, .5)
    if top == "balustrade":
        k = n * 5
        for i in range(k): P.box(g, trim, x0 + (i + .5) * (x1 - x0) / k, Y + .38, z + f * .1, .2, .75, .2, skip="tb")
        P.box(g, trim, (x0 + x1) / 2, Y + 1.13, z + f * .1, x1 - x0 + .2, .16, .4); [P.box(g, trim, x0 + i * w, Y + .38, z + f * .1, .5, 1.1, .5) for i in range(0, n + 1, 3)]
    zb = z - f * depth; cz = (z + zb) / 2; P.box(g, m, (x0 + x1) / 2, y, cz - f * .35, x1 - x0, H + .1, depth - .7, skip="b" + ("n" if f < 0 else "f"))

def scaffold(P, g, s):
    """the underneath and back of a temporary stand, as street circuits have"""
    z, y, rows, run, rise = s["z"], s["y"], s["rows"], s["run"], s["rise"]; x = s["x0"]
    while x <= s["x1"] + .1:
        for r in range(0, rows + 1, 3): zz = z - r * run; P.tube(g, "steel", (x, 0, zz), (x, y + r * rise, zz), .045, 5)
        x += 3
def lamp(P, g, x, z, h=9, arm=2.2, face=1, old=False):
    if old:
        P.tube(g, "dark", (x, 0, z), (x, h, z), .09, 7, .05); P.tube(g, "dark", (x, 0, z), (x, .8, z), .2, 8, .12)
        for k in (-1, 1): P.tube(g, "dark", (x, h - .5, z), (x + k * .7, h - .2, z), .03, 5); P.box("light", "glow_warm", x + k * .7, h - .25, z, .28, .42, .28); P.box(g, "dark", x + k * .7, h + .17, z, .4, .08, .4)
    else: P.tube(g, "steel", (x, 0, z), (x, h, z), .11, 7, .07); P.tube(g, "steel", (x, h, z), (x, h + .35, z + arm * face), .05, 5); P.box(g, "dark", x, h + .3, z + arm * face, .3, .1, .8); P.box("light", "glow_warm", x, h + .28, z + arm * face, .22, .02, .6)

def mural(P, x, z0, z1, y0, y1):
    """a big painted advert on an end wall, facing the cars as they arrive"""
    P.face("boards", "mural", [(x, y0, z1), (x, y0, z0), (x, y1, z0), (x, y1, z1)][::-1] if False else [(x, y0, z0), (x, y0, z1), (x, y1, z1), (x, y1, z0)], [(0, 0), (1, 0), (1, 1), (0, 1)] if P.S > 0 else [(1, 0), (0, 0), (0, 1), (1, 1)])
