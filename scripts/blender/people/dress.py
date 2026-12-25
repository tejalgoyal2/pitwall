# A dressed person as plain arrays: body, clothes, hair and hat from the CC0 MakeHuman packs, on the shared skeleton.
import os
import numpy as np
import bpy
import human as H, rig as K
PK = H.ROOT + "/packs"; SYS = PK + "/makehuman_system_assets"; _img = {}
def image(path, n=512):
    """RGB rows from the top, sRGB, at most n wide"""
    if path not in _img:
        im = bpy.data.images.load(path); w, h = im.size
        if w > n: im.scale(n, max(1, h * n // w)); w, h = im.size
        _img[path] = np.array(im.pixels[:], np.float32).reshape(h, w, 4)[::-1].copy(); bpy.data.images.remove(im)
    return _img[path]
def texel(I, uv): h, w = I.shape[:2]; u = uv - np.floor(uv); return I[np.clip(((1 - u[..., 1]) * h).astype(int), 0, h - 1), np.clip((u[..., 0] * w).astype(int), 0, w - 1)]
class Person:
    def __init__(s, skin, wear, **body):
        """wear: [(folder, region)]"""
        s.P = P = H.shape(**body); sk = H.skeleton(P); s.names = list(sk); s.rig = K.Rig(sk); W = H.weights(s.names); _, UV, F, FT, G = H.base(); s.parts = []
        keep = [i for i, g in enumerate(G) if g == "body"]; s.add(P, W, [F[i] for i in keep], [FT[i] for i in keep], UV, next(f"{SYS}/skins/{skin}/{q}" for q in os.listdir(f"{SYS}/skins/{skin}") if q.endswith((".png", ".jpg")) and "normal" not in q), "skin")
        for folder, region in wear:
            c = H.clothes(folder if "/" in folder and os.path.isabs(folder) else f"{PK}/{folder}", P); w = np.maximum((W[c["I"]] * c["w"][..., None]).sum(1), 0); w /= np.maximum(w.sum(1, keepdims=True), 1e-9); s.add(c["V"], w, c["F"], c["FT"], c["UV"], c["tex"], region)
    def add(s, V, W, F, FT, UV, tex, region):
        T = np.array([(f[0], f[k], f[k + 1]) for f in F for k in range(1, len(f) - 1)]); TT = np.array([(f[0], f[k], f[k + 1]) for f in FT for k in range(1, len(f) - 1)]); s.parts.append(dict(V=V, W=W, T=T, UV=UV[TT], tex=tex, region=region))
    def bone(s, b): return s.rig.head[s.rig.ix[b]]
    def pose(s, R, pelvis):
        M = s.rig.pose(R, pelvis); return [dict(p, V=K.lbs(p["V"], p["W"], M)) for p in s.parts]
