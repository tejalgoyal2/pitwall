# a date palm: a ringed trunk and drooping fronds with real leaflets (used for the light, the distance and its picture card)
def make_palm(seed=1):
    r = random.Random(seed); V, Fc, M = [], [], []
    def add(pts, m): i = len(V); V.extend(pts); Fc.append(list(range(i, i + len(pts)))); M.append(m)
    H = 10.; seg = 40
    for j in range(seg):
        y0, y1 = H * j / seg, H * (j + 1) / seg; rr = lambda y: .19 + .10 * math.exp(-y * 1.6) + (.05 if j % 2 else 0)
        for i in range(9): a, b = i * math.tau / 9, (i + 1) * math.tau / 9; add([(rr(y0) * math.cos(a), rr(y0) * math.sin(a), y0), (rr(y0) * math.cos(b), rr(y0) * math.sin(b), y0), (rr(y1) * .92 * math.cos(b), rr(y1) * .92 * math.sin(b), y1), (rr(y1) * .92 * math.cos(a), rr(y1) * .92 * math.sin(a), y1)], 0)
    for k in range(46):
        az = k * 2.39996 + r.uniform(-.1, .1); up = 1.25 - 2.0 * (k / 46) ** .9; Lf = r.uniform(3.0, 3.9); n = 34; p = Vector((0, 0, H)); d = Vector((math.cos(az) * math.cos(up), math.sin(az) * math.cos(up), math.sin(up))); side = Vector((-math.sin(az), math.cos(az), 0)); dead = k > 41
        for s in range(n):
            t = s / n; q = p + d * (Lf / n); wid = .022 * (1 - t) + .004; add([p - side * wid, p + side * wid, q + side * wid, q - side * wid], 1)
            if t > .10:
                ll = .72 * math.sin(math.pi * min(1, t * .86 + .14)) ** .7; nn = d.cross(side).normalized()
                for sg in (-1, 1): e = (side * sg * .86 + d * .55 + nn * -.28).normalized() * ll * r.uniform(.85, 1.1) + Vector((0, 0, -.10 * ll)); b = p + d * .02; add([b, b + d * .05, p + e], 2 if dead else 1)
            p = q; d = (d + Vector((0, 0, -.052 - .03 * t))).normalized()
    me = bpy.data.meshes.new("palm"); me.from_pydata([tuple(v) for v in V], [], Fc); me.polygons.foreach_set("material_index", M)
    for nm, c, tr in (("bark", (.20, .14, .09), 0), ("frond", (.10, .17, .045), .25), ("dead", (.32, .22, .10), 0)):
        m = bpy.data.materials.new("palm_" + nm); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = (*c, 1); b.inputs["Roughness"].default_value = .55
        if tr: b.inputs["Transmission Weight"].default_value = 0; nt = m.node_tree; t = nt.nodes.new("ShaderNodeBsdfTranslucent"); t.inputs[0].default_value = (.22, .34, .06, 1); mx = nt.nodes.new("ShaderNodeMixShader"); mx.inputs[0].default_value = .35; nt.links.new(b.outputs[0], mx.inputs[1]); nt.links.new(t.outputs[0], mx.inputs[2]); nt.links.new(mx.outputs[0], nt.nodes["Material Output"].inputs[0])
        me.materials.append(m)
    return me
PALM = make_palm()
def palm(x, zz, h): o = bpy.data.objects.new("palm", PALM); k = h / 12.6; o.scale = (k, k, k); o.location = P.P(x, 0, zz); o.rotation_euler = (R.uniform(-.05, .05), R.uniform(-.05, .05), R.random() * 6.28); P.sc.collection.objects.link(o); return o
