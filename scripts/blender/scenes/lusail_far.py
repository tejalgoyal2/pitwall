# night sky, the far side of the lap, and the new city behind it
exec(open(f"{HERE}/baku_far.py").read())   # its building helpers; the Baku scene itself only builds for Baku
w = bpy.data.worlds.new("w"); P.sc.world = w; w.use_nodes = True; nt = w.node_tree; bg = nt.nodes["Background"]; g = nt.nodes.new("ShaderNodeNewGeometry"); s_ = nt.nodes.new("ShaderNodeSeparateXYZ"); tc = nt.nodes.new("ShaderNodeTexCoord"); nt.links.new(tc.outputs["Generated"], s_.inputs[0]); r_ = nt.nodes.new("ShaderNodeValToRGB"); nt.links.new(s_.outputs[2], r_.inputs[0]); e = r_.color_ramp.elements; e[0].position = 0; e[0].color = (.085, .055, .042, 1); e[1].position = .75; e[1].color = (.0025, .0035, .007, 1)
for p_, c in ((.05, (.055, .040, .036, 1)), (.16, (.020, .020, .028, 1)), (.38, (.007, .009, .016, 1))): q = e.new(p_); q.color = c
nt.links.new(r_.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = 1
def glow(name, c, k): m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = (0, 0, 0, 1); b.inputs["Emission Color"].default_value = (*c, 1); b.inputs["Emission Strength"].default_value = k; return m
GL, GW, GM = glow("fl", (.92, .96, 1), 60), glow("gw", (1, .70, .36), 14), glow("gm", (1, .45, .22), 5)
def prim(kind, m, loc, sc, rot=0, **k): getattr(bpy.ops.mesh, kind)(location=P.P(*loc), **k); o = bpy.context.object; o.scale = sc; o.rotation_euler = (0, 0, rot); o.data.materials.append(m); o["far"] = 1; return o
desert = bpy.data.materials.new("desert"); desert.use_nodes = True; desert.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (.30, .24, .17, 1); prim("primitive_plane_add", desert, (300, -.4, 0), (6000, 6000, 1), size=1)
# the rest of the lap: masts marching away round the corners, each with its own pool
pts = [(260 + 60 * i, -60 - 26 * math.sin(i * .5) * i) for i in range(10)] + [(900 - 34 * i, 260 + 70 * math.sin(i * .4)) for i in range(16)] + [(-160 - 40 * i, -40 + 22 * i) for i in range(8)] + [(300 - 44 * i, 330 + 40 * math.sin(i * .7)) for i in range(14)] + [(280 - 50 * i, -250 - 24 * math.sin(i * .6)) for i in range(16)]
for x, zz in pts:
    prim("primitive_cylinder_add", P.mats["steel"], (x, 14, zz), (.35, .35, 28), vertices=6, radius=1, depth=1); prim("primitive_cube_add", GL, (x, 28.6, zz), (.9, 5, 1.5), R.uniform(-.6, .6), size=1); l = bpy.data.lights.new("p", "SPOT"); l.energy = 42000; l.spot_size = 2.0; l.color = (.93, .96, 1); o = bpy.data.objects.new("p", l); o.location = P.P(x, 28, zz); P.sc.collection.objects.link(o)
# Lusail City: towers with lit windows, the crescent of Katara Towers, the gold bowl of the stadium
LM = [winmat("n%d" % i, c, lit=k, sx=sx) for i, (c, k, sx) in enumerate([((.10, .11, .13), 3.2, 3.4), ((.16, .14, .12), 2.4, 4), ((.07, .08, .10), 4, 2.8)])]
blocks(80, (700, 1500), (-620, -60), (30, 150), LM, wr=(22, 44)); blocks(50, (600, 1300), (60, 760), (14, 60), LM, wr=(20, 44)); blocks(36, (-900, -400), (-300, 600), (10, 40), LM)
def crescent(x, zz, R0, turn):
    V, Fc = [], []; n = 60
    for i in range(n + 1):
        a = lerp(-.12, math.pi + .12, i / n); ro, ri = R0, R0 * .80; cx = R0 * .0; th = lerp(.5, 1, math.sin(max(0, min(math.pi, a)))) ; ri = ro - R0 * .24 * (.35 + .65 * math.sin(max(0, min(math.pi, a))))
        for r_, d in ((ro, 7), (ri, 7), (ri, -7), (ro, -7)): V.append((-math.cos(a) * r_, d, R0 * .30 - math.sin(a) * r_ + R0 * .72))
    for i in range(n):
        for k in range(4): a, b = i * 4 + k, i * 4 + (k + 1) % 4; Fc.append([a, b, b + 4, a + 4])
    me = bpy.data.meshes.new("cres"); me.from_pydata(V, [], Fc); o = stuff("cres", me, [winmat("kat", (.20, .15, .11), lit=5, sx=3, sy=3.4)]); o.location = P.P(x, 0, zz); o.rotation_euler = (0, 0, turn); return o
crescent(980, -150, 118, math.pi / 2 + .25)
o = prim("primitive_uv_sphere_add", GM, (1050, 6, 190), (120, 120, 44), segments=64, ring_count=24, radius=1); m = winmat("bowl", (.34, .22, .09), lit=2.4, sx=6, sy=5); o.data.materials.clear(); o.data.materials.append(m)
for i in range(60): prim("primitive_cube_add", GW, (R.uniform(400, 1200), R.uniform(3, 7), R.choice([-1, 1]) * R.uniform(80, 700)), (1.6, 1.6, .8), 0, size=1)
