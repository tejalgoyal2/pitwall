# everything too far away to pass: only ever seen in the painted backdrop, so it can be as heavy as it likes
def stuff(name, me, mats): [me.materials.append(m) for m in mats]; o = bpy.data.objects.new(name, me); P.sc.collection.objects.link(o); o["far"] = 1; return o
def winmat(name, wall, lit=.0, sx=3.2, sy=3.4, glass=(.10, .11, .12)):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes["Principled BSDF"]; g = nt.nodes.new("ShaderNodeNewGeometry"); sep = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(g.outputs["Position"], sep.inputs[0]); ns = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(g.outputs["Normal"], ns.inputs[0])
    def op(o, a, b_=None, c=None):
        n = nt.nodes.new("ShaderNodeMath"); n.operation = o
        for i, v in enumerate((a, b_, c)):
            if v is None: continue
            if isinstance(v, (int, float)): n.inputs[i].default_value = v
            else: nt.links.new(v, n.inputs[i])
        return n.outputs[0]
    hor = op("ADD", sep.outputs[0], sep.outputs[1]); fx = op("FRACT", op("DIVIDE", hor, sx)); fy = op("FRACT", op("DIVIDE", sep.outputs[2], sy)); inx = op("MULTIPLY", op("GREATER_THAN", fx, .28), op("LESS_THAN", fx, .74)); iny = op("MULTIPLY", op("GREATER_THAN", fy, .26), op("LESS_THAN", fy, .80)); vert = op("LESS_THAN", op("ABSOLUTE", ns.outputs[2]), .4); k = op("MULTIPLY", op("MULTIPLY", inx, iny), vert)
    mx = nt.nodes.new("ShaderNodeMix"); mx.data_type = "RGBA"; nt.links.new(k, mx.inputs[0]); mx.inputs[6].default_value = (*wall, 1); mx.inputs[7].default_value = (*glass, 1); nt.links.new(mx.outputs[2], b.inputs["Base Color"]); nt.links.new(op("SUBTRACT", .85, op("MULTIPLY", k, .7)), b.inputs["Roughness"])
    if lit:
        wn = nt.nodes.new("ShaderNodeTexWhiteNoise"); cb = nt.nodes.new("ShaderNodeCombineXYZ"); nt.links.new(op("FLOOR", op("DIVIDE", hor, sx)), cb.inputs[0]); nt.links.new(op("FLOOR", op("DIVIDE", sep.outputs[2], sy)), cb.inputs[1]); nt.links.new(cb.outputs[0], wn.inputs[0]); e = op("MULTIPLY", op("MULTIPLY", k, op("GREATER_THAN", wn.outputs[0], .62)), lit); b.inputs["Emission Color"].default_value = (1, .74, .42, 1); nt.links.new(e, b.inputs["Emission Strength"])
    return m
def blocks(n, xr, zr, hr, mats, wr=(14, 34), hill=lambda x, z: 0):
    for _ in range(n):
        x, zz = R.uniform(*xr), R.uniform(*zr); h = lerp(hr[0], hr[1], R.random() ** 2.2); w, d = R.uniform(*wr), R.uniform(*wr); y = hill(x, zz); me = bpy.data.meshes.new("b"); q = [(-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2)]; V = [(a, b, -6) for a, b in q] + [(a, b, h) for a, b in q]; F_ = [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [4, 5, 6, 7]]
        if R.random() < .5: i = len(V); s = .6; V += [(a * s, b * s, h) for a, b in q] + [(a * s, b * s, h + 3.4) for a, b in q]; F_ += [[i, i + 1, i + 5, i + 4], [i + 1, i + 2, i + 6, i + 5], [i + 2, i + 3, i + 7, i + 6], [i + 3, i, i + 4, i + 7], [i + 4, i + 5, i + 6, i + 7]]
        me.from_pydata(V, [], F_); o = stuff("b", me, [R.choice(mats)]); o.location = P.P(x, y, zz); o.rotation_euler = (0, 0, R.uniform(-.25, .25))
if P.name == "Baku":
    S1 = [winmat("w%d" % i, c) for i, c in enumerate([(.56, .49, .39), (.62, .56, .46), (.50, .44, .36), (.66, .61, .53), (.44, .40, .35)])]
    hill = lambda x, z: 46 * smooth((z - 160) / 420) * smooth((x + 200) / 500) + 44 * math.exp(-((x - 680) / 190) ** 2 - ((z - 105) / 110) ** 2)
    # the slope the old city climbs
    n = 40; V = [tuple(P.P(lerp(-500, 1300, i / n), hill(lerp(-500, 1300, i / n), lerp(-60, 1100, j / n)) - 1, lerp(-60, 1100, j / n))) for j in range(n + 1) for i in range(n + 1)]; Fg = [[a := j * (n + 1) + i, a + 1, a + n + 2, a + n + 1][::P.S] for j in range(n) for i in range(n)]
    me = bpy.data.meshes.new("hill"); me.from_pydata(V, [], Fg); m = bpy.data.materials.new("hill"); m.use_nodes = True; m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (.34, .29, .20, 1); stuff("hill", me, [m])
    blocks(230, (-420, 1000), (92, 620), (12, 34), S1, hill=hill); blocks(60, (230, 900), (60, 300), (9, 22), S1, hill=hill); blocks(26, (420, 1000), (-40, 60), (9, 24), S1)
    blocks(14, (300, 1000), (120, 520), (60, 105), [winmat("t1", (.30, .34, .38), sx=2.2, sy=3.6, glass=(.05, .08, .11)), winmat("t2", (.55, .50, .44), sx=2.6, sy=3.6)], wr=(18, 30), hill=hill)
    # the Flame Towers
    gl = bpy.data.materials.new("flame"); gl.use_nodes = True; nt = gl.node_tree; b = nt.nodes["Principled BSDF"]; g = nt.nodes.new("ShaderNodeNewGeometry"); s_ = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(g.outputs["Position"], s_.inputs[0]); mt = nt.nodes.new("ShaderNodeMath"); mt.operation = "DIVIDE"; mt.inputs[1].default_value = 4.2; nt.links.new(s_.outputs[2], mt.inputs[0]); fr = nt.nodes.new("ShaderNodeMath"); fr.operation = "FRACT"; nt.links.new(mt.outputs[0], fr.inputs[0]); gt = nt.nodes.new("ShaderNodeMath"); gt.operation = "GREATER_THAN"; gt.inputs[1].default_value = .78; nt.links.new(fr.outputs[0], gt.inputs[0]); mx = nt.nodes.new("ShaderNodeMix"); mx.data_type = "RGBA"; nt.links.new(gt.outputs[0], mx.inputs[0]); mx.inputs[6].default_value = (.34, .44, .52, 1); mx.inputs[7].default_value = (.62, .66, .68, 1); nt.links.new(mx.outputs[2], b.inputs["Base Color"]); b.inputs["Metallic"].default_value = .85; b.inputs["Roughness"].default_value = .16
    def flame(x, zz, H, W, lean, turn):
        n, k = 48, 28; V, Fc = [], []
        for j in range(n + 1):
            t = j / n; w = W * (1 - t ** 2.6) ** .9 * (.80 + .42 * math.sin(math.pi * min(1, t * 1.05)) ** 1.3) + .15; c = lean * W * (t ** 2.2 - .45 * math.sin(math.pi * t))
            for i in range(k): a = i * math.tau / k; px = math.copysign(abs(math.cos(a)) ** .8, math.cos(a)) * w; py = math.copysign(abs(math.sin(a)) ** .9, math.sin(a)) * w * .62 * (1 + .25 * math.cos(a)); V.append((px + c, py, t * H))
        for j in range(n):
            for i in range(k): Fc.append([j * k + i, j * k + (i + 1) % k, (j + 1) * k + (i + 1) % k, (j + 1) * k + i])
        me = bpy.data.meshes.new("flame"); me.from_pydata(V, [], Fc); o = stuff("flame", me, [gl]); o.location = P.P(x, hill(x, zz) - 3, zz); o.rotation_euler = (0, 0, turn); [setattr(q, "use_smooth", True) for q in me.polygons]
    flame(640, 62, 150, 23, -.55, 1.9); flame(700, 122, 172, 25, .6, .4); flame(620, 140, 138, 22, .5, 2.8)
    # the Caspian
    me = bpy.data.meshes.new("sea"); me.from_pydata([P.P(-3000, -1.5, -62), P.P(4000, -1.5, -62), P.P(4000, -1.5, -5000), P.P(-3000, -1.5, -5000)], [], [[0, 1, 2, 3]]); m = bpy.data.materials.new("sea"); m.use_nodes = True; nt = m.node_tree; b = nt.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = (.035, .07, .075, 1); b.inputs["Roughness"].default_value = .12; no = nt.nodes.new("ShaderNodeTexNoise"); no.inputs["Scale"].default_value = .35; no.inputs["Detail"].default_value = 6; tc = nt.nodes.new("ShaderNodeNewGeometry"); nt.links.new(tc.outputs["Position"], no.inputs["Vector"]); bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = .35; nt.links.new(no.outputs[0], bp.inputs["Height"]); nt.links.new(bp.outputs[0], b.inputs["Normal"]); stuff("sea", me, [m])
    for i in range(40): o = P.plant(T[R.choice([0, 1])], R.uniform(-300, 600), R.uniform(-58, -44), R.uniform(7, 11)); o["far"] = 1
