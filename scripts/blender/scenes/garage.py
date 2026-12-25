"""The team's garage at dusk, the car nose-out towards the pit lane. The rest of the site's 3D cars live here.
Walls and ceiling only face inwards, so a camera may stand outside them and still see the car."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *; import furniture as F
P = Place("Garage", 5); R = P.R; F.materials(P, led=1., team=(.30, .31, .33))
M = P.material; M("wall", (.045, .046, .05), .55); M("wall2", (.09, .092, .098), .5); M("epoxy", (.095, .096, .10), .2); M("ceilm", (.02, .02, .022), .8); M("gridm", (.10, .10, .105), .5)
X0, X1, Z, H = -7.6, 6.2, 7.0, 4.3; T = "team0"
# floor: a sheet of grey epoxy with the team's line round it, then the pit lane
P.ribbon("ground", "epoxy", X0, X1, -Z, Z, .0, 1); P.ribbon("ground", "lane", X1, 60, -60, 60, -.012, 1); P.ribbon("ground", "asphalt", 60, 90, -60, 60, -.02, 1)
for a, b in ((-1.62, -1.56), (1.56, 1.62)): P.ribbon("ground", T, -3.6, 3.7, a, b, .003, 1)
for x in (-3.6, 3.64): P.ribbon("ground", T, x, x + .06, -1.62, 1.62, .003, 1)
P.ribbon("ground", T, X1 - .16, X1, -Z, Z, .003, 1); P.ribbon("ground", "white", 13.0, 13.12, -60, 60, .003, 1); P.ribbon("ground", "white", 19.5, 19.65, -60, 60, .003, 1)
# walls: dark panels with a lit slot, a band of team colour, a dark foot
def panel(axis, at, a, b, face):
    n = round((b - a) / 1.75)
    for i in range(n):
        p, q = lerp(a, b, i / n) + .012, lerp(a, b, (i + 1) / n) - .012
        for y0, y1, m, d in ((0, .28, "dark", 0), (.30, 1.18, T, .03), (1.20, 3.28, "wall", .05), (3.42, H, "wall", .05)):
            c = at + face * d
            pts = [(c, y0, p), (c, y0, q), (c, y1, q), (c, y1, p)] if axis == "x" else [(p, y0, c), (q, y0, c), (q, y1, c), (p, y1, c)]
            P.face("near", m, pts if (face > 0) == (axis == "z") else pts[::-1])
        back = [(at, 0, p - .02), (at, 0, q + .02), (at, H, q + .02), (at, H, p - .02)] if axis == "x" else [(p - .02, 0, at), (q + .02, 0, at), (q + .02, H, at), (p - .02, H, at)]; P.face("near", "dark", back if (face > 0) == (axis == "z") else back[::-1])
    s = [(at + .02 * face, 3.31, a), (at + .02 * face, 3.31, b), (at + .02 * face, 3.39, b), (at + .02 * face, 3.39, a)] if axis == "x" else [(a, 3.31, at + .02 * face), (b, 3.31, at + .02 * face), (b, 3.39, at + .02 * face), (a, 3.39, at + .02 * face)]; P.face("light", "glow_slot", s if (face > 0) == (axis == "z") else s[::-1])
M("glow_slot", (1, .97, .93), emit=2)
P.tag = "@B"; panel("x", X0, -Z, Z, 1); P.tag = "@L"; panel("z", -Z, X0, X1 - .5, 1); P.tag = "@R"; panel("z", Z, X0, X1 - .5, -1); P.tag = ""
for s in (-1, 1): P.tag = "@L" if s < 0 else "@R"; P.box("near", "wall2", X1 - .25, 0, s * (Z - .25), .5, H, .5, skip="tb"); P.box("near", T, X1 - .24, 0, s * (Z - .51), .3, 3.4, .03, skip="tb")
P.tag = ""
# the door head, seen from inside; its outside carries the team's name
P.tag = "@F"; P.face("near", "wall2", [(X1 - .3, 3.55, Z), (X1 - .3, 3.55, -Z), (X1 - .3, H, -Z), (X1 - .3, H, Z)]); P.face("near", "wall2", [(X1, 3.55, -Z), (X1, 3.55, Z), (X1 - .3, 3.55, Z), (X1 - .3, 3.55, -Z)][::-1])
P.tag = "@B"
# the team wall behind the car, and its partners down the side
P.face("boards", "banner0", [(X0 + .062, 1.32, 5.6), (X0 + .062, 1.32, -5.6), (X0 + .062, 3.18, -5.6), (X0 + .062, 3.18, 5.6)], [(0, 0), (1, 0), (1, 1), (0, 1)])
P.tag = "@R"; P.face("boards", "banner1", [(-6.2, 1.32, Z - .062)[::1], (4.6, 1.32, Z - .062), (4.6, 3.18, Z - .062), (-6.2, 3.18, Z - .062)][::-1], [(1, 1), (0, 1), (0, 0), (1, 0)][::1])
P.tag = "@L"; P.face("boards", "banner1", [(-6.2, 1.32, -Z + .062), (4.6, 1.32, -Z + .062), (4.6, 3.18, -Z + .062), (-6.2, 3.18, -Z + .062)], [(0, 0), (1, 0), (1, 1), (0, 1)])
P.tag = ""
# ceiling: dark, with cable trays, ducts and the light frame over the car
P.tag = "@C"
P.face("near", "ceilm", [(X0, H, -Z), (X1, H, -Z), (X1, H, Z), (X0, H, Z)])
for z in (-4.6, -2.3, 2.3, 4.6): P.box("near", "gridm", (X0 + X1) / 2, H - .24, z, X1 - X0, .1, .22)
for x in (-5.4, -2.7, 0, 2.7, 5.2): P.box("near", "gridm", x, H - .12, 0, .08, .08, 2 * Z)
for z in (-6.2, 6.2): P.tube("near", "steel", (X0, H - .34, z), (X1, H - .34, z), .2, 14); [P.tube("near", "mid", (x, H - .34, z), (x + .06, H - .34, z), .225, 14) for x in (-6, -3.4, -.8, 1.8, 4.4)]
for z in (-1.75, 1.75): P.box("near", "dark", .1, H - .62, z, 6.4, .07, .34); P.face("light", "glow_led", [(-3.05, H - .625, z + .14), (-3.05, H - .625, z - .14), (3.25, H - .625, z - .14), (3.25, H - .625, z + .14)])
for x in (-3.1, 3.3): P.box("near", "dark", x, H - .62, 0, .34, .07, 3.8); P.face("light", "glow_led", [(x - .14, H - .625, 1.55), (x - .14, H - .625, -1.55), (x + .14, H - .625, -1.55), (x + .14, H - .625, 1.55)])
for z in (-4.9, 4.9): P.box("near", "dark", -.6, H - .5, z, 9.5, .06, .2); P.face("light", "glow_led", [(-5.3, H - .505, z + .08), (-5.3, H - .505, z - .08), (4.1, H - .505, z - .08), (4.1, H - .505, z + .08)])
for x, z in ((-3.1, 1.75), (-3.1, -1.75), (3.3, 1.75), (3.3, -1.75)): P.tube("near", "steel", (x, H - .6, z), (x, H, z), .015, 4)
P.tag = ""
# along the back: cabinets with a steel worktop, things on it
P.tag = "@B"
for i in range(9): F.cabinet(P, "near", X0 + .5, -5.7 + i * 1.42, 1.36, 1.02, .78, "wall2" if i % 3 else T, -math.pi / 2)
P.box("near", "steel", X0 + .52, 1.02, 0, .84, .045, 12.9)
for i, z in enumerate((-4.6, -3.7, 3.4, 4.5)): P.box("near", "dark", X0 + .35, 1.065, z, .06, .5, .8); P.face("light", "glow_screen", [(X0 + .385, 1.10, z + .37), (X0 + .385, 1.10, z - .37), (X0 + .385, 1.53, z - .37), (X0 + .385, 1.53, z + .37)])
for i in range(16): z = -2.6 + i * .33; h = R.uniform(.12, .34); P.box("near", R.choice(["dark", "mid", "red", "steel", T]), X0 + .55 + R.uniform(-.12, .16), 1.065, z, R.uniform(.12, .3), h, R.uniform(.1, .24), skip="b")
# one side: tyres in their blankets on racks. The other: an engineers' desk
M("blanket", (.03, .03, .033), .75)
P.tag = "@L"
for k in range(3):
    x = -4.6 + k * 2.35
    for sx in (-.98, .98):
        for sz in (0, .62): P.box("near", "steel", x + sx, 0, -Z + .35 + sz, .05, 1.92, .05, skip="b")
    for y in (.16, 1.0): [P.box("near", "steel", x, y, -Z + .35 + sz, 2.0, .05, .05) for sz in (.06, .56)]
    for y in (.56, 1.40):
        for i in range(4):
            xx = x - .72 + i * .48; P.tube("near", "blanket", (xx - .2, y, -Z + .66), (xx + .2, y, -Z + .66), .355, 22)
            for s in (-1, 1):
                for a in range(22):
                    c = lambda q, r, d=.202: (xx + s * d, y + r * math.cos(q * math.tau / 22), -Z + .66 + r * math.sin(q * math.tau / 22)); P.face("near", "blanket", [c(a, .355), c(a + 1, .355), c(a + 1, .2), c(a, .2)][::s]); P.face("near", "dark", [c(a, .2), c(a + 1, .2), c(a + 1, .0), c(a, .0)][::s])
            P.box("near", T, xx, y + .33, -Z + .66, .1, .03, .3)
P.tag = "@R"
for k in range(2):
    x = -3.7 + k * 3.6; P.box("near", "wall2", x, .74, Z - .75, 3.2, .05, .8); P.box("near", "dark", x - 1.5, 0, Z - .75, .05, .74, .7); P.box("near", "dark", x + 1.5, 0, Z - .75, .05, .74, .7); P.box("near", T, x, .28, Z - .42, 3.0, .44, .04)
    for i in range(4): xx = x - 1.18 + i * .79; P.box("near", "dark", xx, .96, Z - .55, .74, .44, .05); P.face("light", "glow_screen", [(xx - .35, .985, Z - .58), (xx + .35, .985, Z - .58), (xx + .35, 1.375, Z - .58), (xx - .35, 1.375, Z - .58)][::-1]); P.box("near", "steel", xx, .79, Z - .55, .05, .2, .05); P.box("near", "mid", xx, .79, Z - .95, .44, .02, .15)
    for i in range(3): xx = x - 1.0 + i * 1.0; P.tube("near", "steel", (xx, .05, Z - 1.5), (xx, .5, Z - 1.5), .03, 6); P.box("near", "dark", xx, .5, Z - 1.5, .46, .08, .44); P.box("near", "dark", xx, .62, Z - 1.72, .42, .5, .05); [P.tube("near", "dark", (xx, .07, Z - 1.5), (xx + .28 * math.cos(q * 1.257), .04, Z - 1.5 + .28 * math.sin(q * 1.257)), .02, 4) for q in range(5)]
# trolleys near the car
for x, z, t in ((-4.9, 3.4, "@B"), (4.6, 5.6, "@R")): P.tag = t; F.cabinet(P, "near", x, z, .95, .92, .55, T if x < 0 else "dark", R.uniform(-.4, .4) + (0 if z < 0 else math.pi), drawers=5)
P.tag = ""; P.material("fence", (.5, .5, .5)); O = P.finish(); cards = []
# light: soft boxes above the car, washers down the walls, the last of the day through the door
L_ = [((.1, H - .7, z), (.1, 0, z * .7), 6.2, .5, 330, (1, .97, .93)) for z in (-1.75, 1.75)] + [((x, H - .7, 0), (x, 0, 0), .5, 3.2, 105, (1, .97, .93)) for x in (-3.1, 3.3)] + [((-.6, H - .56, z), (-.6, 1.4, z * 1.35), 9.4, .3, 90, (1, .95, .88)) for z in (-4.9, 4.9)] + [((X0 + 1.7, H - .4, 0), (X0, 1.8, 0), .3, 11, 95, (1, .95, .88))]
for a in L_: P.area(*a)
exec(open(f"{HERE}/baku_far.py").read())
def far(w, h, d, m, x, y, z): bpy.ops.mesh.primitive_cube_add(size=1, location=P.P(x, y + h / 2, z)); o = bpy.context.object; o.scale = (w, d, h); o.data.materials.append(P.mats[m] if isinstance(m, str) else m); o["far"] = 1
gl = bpy.data.materials.new("fl"); gl.use_nodes = True; b = gl.node_tree.nodes["Principled BSDF"]; b.inputs["Emission Color"].default_value = (1, .93, .82, 1); b.inputs["Emission Strength"].default_value = 40
far(.35, 1.15, 160, "conc", 24, 0, 0); far(.4, 1.0, 160, "conc", 46, 0, 0)
crowd = bpy.data.materials.new("crowd"); crowd.use_nodes = True; nt = crowd.node_tree; tc = nt.nodes.new("ShaderNodeTexCoord"); vo = nt.nodes.new("ShaderNodeTexVoronoi"); vo.inputs["Scale"].default_value = 5.2; hs = nt.nodes.new("ShaderNodeSeparateColor"); rp = nt.nodes.new("ShaderNodeValToRGB"); e = rp.color_ramp; e.interpolation = "CONSTANT"
for i, c in enumerate(((.03, .03, .035), (.55, .53, .5), (.45, .02, .02), (.10, .10, .11), (.75, .22, .02), (.02, .05, .2), (.7, .7, .68), (.03, .2, .17), (.05, .05, .05))): q = e.elements[i] if i < 2 else e.elements.new(i / 9); q.position = i / 9; q.color = (*[v * .55 for v in c], 1)
nt.links.new(tc.outputs["Object"], vo.inputs["Vector"]); tc.object = bpy.data.objects.new("origin", None); nt.links.new(vo.outputs["Color"], hs.inputs[0]); nt.links.new(hs.outputs[0], rp.inputs[0]); nt.links.new(rp.outputs[0], nt.nodes["Principled BSDF"].inputs["Base Color"])
for r in range(26): far(1.0, .62, 170, "conc", 52 + r, 1.4 + r * .62, 0); [far(.4, .95, 26, crowd, 52 + r, 2.02 + r * .62, -72 + k * 28.6) for k in range(6)]
far(30, .4, 176, "roof", 65, 23, 0)
for i in range(19): far(.3, 23, .4, "steel", 78, 0, -80 + i * 8.9)
for i in range(15): far(.5, .18, 3.2, gl, 53, 22.7, -78 + i * 11)
for i in range(5): z = -84 + i * 42; far(.6, 34, .6, "steel", 80, 0, z); far(1, 3, 7, gl, 79, 34, z)
for z in (-60, -20, 20, 60): P.area((36, 26, z), (60, 5, z), 14, 30, 15000, (1, .95, .88)); P.area((44, 28, z), (28, 0, z), 14, 30, 6500, (1, .95, .88))
g = bpy.data.materials.new("gnd"); g.use_nodes = True; g.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (.06, .06, .062, 1); far(4000, .02, 4000, g, 0, -.2, 0)
P.sky("qwantani_dusk_1_puresky", 2.2, .55, 5)
NEAR = (-9, 12, -9, 9); NEARPX = (1792, 1536); RANGE = 2.4; EYE = (9, 1.6, 0); PLATETOP = 40; EXPO = .2
def cam(y, p, d, at=(.05, .42, 0)): y, p = math.radians(y), math.radians(p); return (at[0] + d * math.cos(y) * math.cos(p), at[1] + d * math.sin(p), at[2] + d * math.sin(y) * math.cos(p)), at
SHOTS = {k: (*cam(*v), 28) for k, v in dict(hero=(-36, 9, 12.6), rear=(-146, 13, 12), side=(-90, 5, 14)).items()}
for m in [q for q in P.mats if q.split("@")[0] in ("wall", "wall2", T, "dark", "ceilm")]: P.mats[m].use_backface_culling = True
if MODE == "preview":   # stand-in car; and let the camera look through the near walls as the browser does
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, .5)); c = bpy.context.object; c.scale = (5.2, 1.9, .8)
    for m in P.mats.values():
        nt = m.node_tree; out = nt.nodes["Material Output"]; src = out.inputs[0].links[0].from_socket; g_ = nt.nodes.new("ShaderNodeNewGeometry"); mx = nt.nodes.new("ShaderNodeMixShader"); tr = nt.nodes.new("ShaderNodeBsdfTransparent")
        if m.name.split("@")[0] in ("wall", "wall2", "team0", "dark", "ceilm", "banner0", "banner1"): nt.links.new(g_.outputs["Backfacing"], mx.inputs[0]); nt.links.new(src, mx.inputs[1]); nt.links.new(tr.outputs[0], mx.inputs[2]); nt.links.new(mx.outputs[0], out.inputs[0])
exec(open(f"{HERE}/output.py").read())
