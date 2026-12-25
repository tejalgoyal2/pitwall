// The land: a painted plan of the place laid over its real shape, cut out as a
// block with the earth showing at the sides, on a dark plinth. Water is a
// sheet at its own level behind a hole in the ground with a quay round it.
import * as THREE from "three";
import { clamp, level, mix, smooth, type Place, type V2 } from "./data";
import { palette } from "./sites";
import { patch, type Mood, type Uniforms } from "./light";
import type { Edges } from "./track";
import { groundMark, lineUp } from "./boards";

export interface Keep { <X extends { dispose(): void }>(x: X): X }
const trace = (g: CanvasRenderingContext2D, pts: V2[], close = true) => { pts.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z))); if (close) g.closePath(); };

/** The plan drawing: what the ground is made of, from fields down to parking bays. */
export function paint(p: Place, edges: Edges, small: boolean, official?: string) {
  const { rect: r, lap, W, site, file, m } = p, pal = palette(site), max = small ? 2048 : 4096, s = max / Math.max(r.w, r.h), mk = (k: number) => { const c = document.createElement("canvas"); c.width = Math.round(r.w * s * k); c.height = Math.round(r.h * s * k); const g = c.getContext("2d")!; g.setTransform(s * k, 0, 0, s * k, -r.x0 * s * k, -r.z0 * s * k); g.lineJoin = g.lineCap = "round"; return [c, g] as const; };
  const [c, g] = mk(1), [mc, mg] = mk(.5), R = p.R;
  const fill = (rings: number[][], col: string, on = g) => { on.fillStyle = col; on.beginPath(); for (const q of rings) trace(on, p.ring(q)); on.fill("evenodd"); };
  const tint: Record<string, string> = { hard: pal.hard, farm: pal.farm, grass: pal.grass, scrub: pal.dry, sand: pal.sand, rock: pal.rock, wood: pal.wood, pitch: pal.pitch, park: pal.apron, runway: "#8b8a86", pool: "#3f93a8" };
  // mask: red water, green plants, blue loose stone or sand
  g.fillStyle = pal.base; g.fillRect(r.x0, r.z0, r.w, r.h); mg.fillStyle = site.style === "park" ? "rgb(0,170,0)" : site.style === "desert" ? "rgb(0,0,150)" : "rgb(0,0,0)"; mg.fillRect(r.x0, r.z0, r.w, r.h);
  const HSL = { h: 0, s: 0, l: 0 }, col = new THREE.Color(), shift = (hex: string, a: number) => { col.set(hex).getHSL(HSL, THREE.SRGBColorSpace); col.setHSL((HSL.h + (R() - .5) * .025 * a + 1) % 1, clamp(HSL.s * (1 + (R() - .5) * .35 * a)), clamp(HSL.l * (1 + (R() - .5) * .22 * a)), THREE.SRGBColorSpace); return `#${col.getHexString(THREE.SRGBColorSpace)}`; };
  for (const [k, rings] of file.land) {
    const f = shift(tint[k] ?? pal.base, k === "farm" ? 1.7 : k === "grass" ? .9 : .4); fill(rings, f);
    fill(rings, k === "sand" || k === "rock" ? "rgb(0,0,220)" : k === "hard" || k === "park" || k === "runway" || k === "pool" ? "rgb(0,0,0)" : k === "farm" ? "rgb(0,120,40)" : k === "pitch" ? "rgb(0,90,0)" : "rgb(0,220,0)", mg);
    if (k === "farm" || k === "park" || k === "pitch") {
      const ring = p.ring(rings[0]); let best = 0, ang = 0; ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length], d = Math.hypot(b[0] - a[0], b[1] - a[1]); if (d > best) { best = d; ang = Math.atan2(b[1] - a[1], b[0] - a[0]); } });
      const xs = ring.map((q) => q[0] * Math.cos(ang) + q[1] * Math.sin(ang)), ys = ring.map((q) => -q[0] * Math.sin(ang) + q[1] * Math.cos(ang)), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      g.save(); g.beginPath(); trace(g, ring); g.clip(); g.rotate(ang);
      if (k === "farm") { const st = .16 + R() * .16; g.lineWidth = st * .42; g.strokeStyle = R() < .5 ? "rgba(70,62,30,.16)" : "rgba(236,226,170,.16)"; g.beginPath(); for (let y = y0; y < y1; y += st) { g.moveTo(x0, y); g.lineTo(x1, y); } g.stroke(); }
      else if (k === "park") { g.lineWidth = .022; g.strokeStyle = "rgba(235,235,230,.6)"; g.beginPath(); const row = 5 * m, aisle = 6 * m; for (let y = y0 + .06, n = 0; y < y1; y += n++ % 2 ? aisle : row * 2) { for (let x = x0; x < x1; x += 2.7 * m) { g.moveTo(x, y); g.lineTo(x, y + row * 2); } } g.stroke(); }
      else if (x1 - x0 > 1 && y1 - y0 > .6) { const e = .07; for (let x = x0, n = 0; x < x1; x += (x1 - x0) / 12, n++) if (n % 2) { g.fillStyle = "rgba(255,255,220,.06)"; g.fillRect(x, y0, (x1 - x0) / 12, y1 - y0); } g.lineWidth = .025; g.strokeStyle = "rgba(245,245,238,.75)"; g.strokeRect(x0 + e, y0 + e, x1 - x0 - 2 * e, y1 - y0 - 2 * e); g.beginPath(); g.moveTo((x0 + x1) / 2, y0 + e); g.lineTo((x0 + x1) / 2, y1 - e); g.moveTo((x0 + x1) / 2 + .22, (y0 + y1) / 2); g.arc((x0 + x1) / 2, (y0 + y1) / 2, .22, 0, 7); g.stroke(); }
      g.restore();
    }
    if (k === "runway") { g.strokeStyle = "rgba(60,60,58,.35)"; g.lineWidth = .03; g.beginPath(); for (const q of rings) trace(g, p.ring(q)); g.stroke(); }
  }
  // roads: kerb first, then tarmac, then paint
  const roads = file.road.map(([k, w, q]) => ({ k, w: Math.max((w / 2) * m, k === 9 ? .03 : .09), q: p.ring(q, 2) })), stroke = (sel: (k: number) => boolean, extra: number, style: string | ((k: number) => string), on = g, dash?: number[]) => { on.setLineDash(dash ?? []); for (const q of roads) { if (!sel(q.k)) continue; on.strokeStyle = typeof style === "string" ? style : style(q.k); on.lineWidth = extra < 0 ? -extra : q.w + extra; on.beginPath(); trace(on, q.q, false); on.stroke(); } on.setLineDash([]); };
  const town = site.style === "street";
  stroke((k) => k === 9, 0, town ? "rgba(214,206,190,.75)" : "rgba(190,176,142,.6)"); stroke((k) => k === 5, 0, "#a5946f"); stroke((k) => k === 10, .06, "#8f897c"); stroke((k) => k === 4, 0, pal.walk);
  stroke((k) => k === 7, .05, "#7d766a"); stroke((k) => k === 7, -.02, "#4b4845");
  stroke((k) => k === 8, .06, "#77766f"); stroke((k) => k === 8, 0, "#8a8984"); stroke((k) => k === 8, -.05, "rgba(240,240,235,.7)", g, [.5, .5]);
  stroke((k) => k <= 3, town ? .15 : .05, town ? pal.walk : "rgba(120,112,88,.55)"); stroke((k) => k <= 3 || k === 6, 0, (k) => (k === 6 ? "#5a5b5e" : k === 3 ? (town ? "#8b8b89" : "#7d7e7f") : pal.road)); stroke((k) => k <= 1, -.022, "rgba(238,236,226,.72)", g, [.22, .26]); stroke((k) => k === 6, -.03, "rgba(238,236,226,.35)");
  stroke((k) => k !== 9 && k !== 5, .02, "rgb(0,0,0)", mg); stroke((k) => k === 5, 0, "rgb(0,20,90)", mg);
  // ---- beside the track
  const { N, P, S } = lap, at = (i: number, d: number): V2 => { const q = ((i % N) + N) % N; return [P[q].x + S[q].x * d, P[q].z + S[q].z * d]; }, band = (a: (i: number) => number, b: (i: number) => number, i0: number, i1: number) => { const o: V2[] = []; for (let i = i0; i <= i1; i++) o.push(at(i, a(i))); for (let i = i1; i >= i0; i--) o.push(at(i, b(i))); return o; };
  const lay = (pts: V2[], f: string, mask?: string) => { g.fillStyle = f; g.beginPath(); trace(g, pts); g.fill(); if (mask) { mg.fillStyle = mask; mg.beginPath(); trace(mg, pts); mg.fill(); } };
  const park = site.style !== "street", L = (i: number) => -edges.off[0][((i % N) + N) % N] - .1, Rr = (i: number) => edges.off[1][((i % N) + N) % N] + .1;
  if (park) {
    lay(band(L, Rr, 0, N), pal.verge, site.style === "desert" && !site.pal?.verge ? "rgb(0,0,150)" : "rgb(0,235,0)");
    // mown in stripes, as they are on a race weekend
    if (site.style === "park" || site.pal?.verge) for (let i = 0; i < N; i += 14) lay(band(L, Rr, i, i + 7), "rgba(255,255,205,.075)");
  } else lay(band(L, Rr, 0, N), pal.apron, "rgb(0,0,0)");
  const who = lineUp(official, site);
  for (const q of edges.traps) {
    const sd = q.side ? 1 : -1, in0 = W / 2 + .02, d = (i: number) => sd * (in0 + q.depth[clamp(i - q.a, 0, q.depth.length - 1)]), n = q.a + q.depth.length - 1, half = (i: number) => sd * (in0 + q.depth[clamp(i - q.a, 0, q.depth.length - 1)] * q.hard);
    if (q.hard < 1) lay(band(() => sd * in0, d, q.a, n), pal.gravel, "rgb(0,0,255)");
    if (q.hard > 0) {
      lay(band(() => sd * in0, half, q.a, n), "#6d6e71", "rgb(0,0,0)");
const deep = Math.max(...q.depth); if (site.paint && deep > 1.3) for (const [hex, f0, f1] of site.paint) lay(band((i) => sd * in0 + (half(i) - sd * in0) * f0, (i) => sd * in0 + (half(i) - sd * in0) * f1, q.a, n), hex);
      if (deep > 1.9 && park) { const pk = q.a + q.depth.indexOf(deep), [x, z] = at(pk, sd * (in0 + deep * q.hard * .5)), T = lap.T[((pk % N) + N) % N]; if (deep * q.hard > .7) groundMark(g, who[(q.a * 7 + q.side) % 3], x, z, Math.atan2(T.z, T.x) + (T.x < 0 ? Math.PI : 0), Math.min(3.4, deep * 1.5)); }
    }
    if (q.hard < 1) { g.strokeStyle = "rgba(120,104,74,.22)"; g.lineWidth = .025; for (let k = 1; k < 9; k++) { const f = q.hard + (1 - q.hard) * (k / 9); g.beginPath(); trace(g, Array.from({ length: q.depth.length }, (_, u) => at(q.a + u, sd * (in0 + q.depth[u] * f))), false); g.stroke(); } }
  }
  // the painted strip behind a kerb
  const behind = site.back ?? (park ? "#5c7a4c" : ""); if (behind) for (const [i0, i1, sd, wide] of edges.kerbs) { const e = (i: number) => Math.min(1, (i - i0) / 4, (i1 - i) / 4); lay(band(() => sd * (W / 2), (i) => sd * (W / 2 + wide + .13 * e(i)), i0, i1), behind); }
  // paddock: a hard apron behind the garages, and the pit lane's own tarmac
  const { a, b, lane, side } = lap.pit; lay(band((k) => (Math.abs(lane(k)) > .2 ? lane(k) - side * .55 : 0), (k) => (Math.abs(lane(k)) > .2 ? lane(k) + side * (.6 + 2.6 * smooth(a + 14, a + 40, k) * (1 - smooth(b - 40, b - 14, k))) : 0), a, b), "#8d8c89", "rgb(0,0,0)");
  g.strokeStyle = "#5c5d60"; g.lineWidth = W + .16; g.lineCap = "butt"; g.beginPath(); trace(g, Array.from({ length: N }, (_, i) => at(i, 0))); g.stroke(); mg.strokeStyle = "rgb(0,0,0)"; mg.lineWidth = W + .1; mg.beginPath(); trace(mg, Array.from({ length: N }, (_, i) => at(i, 0))); mg.stroke();
  // darker ground where buildings and trees will stand, so they sit in it
  for (const q of file.bld) if (q[0] !== 5 && !(q[1] & 2)) { g.strokeStyle = town ? "rgba(70,64,56,.32)" : "rgba(80,74,56,.35)"; g.lineWidth = .09; g.beginPath(); trace(g, p.ring(q[6] as number[])); g.stroke(); }
  for (const w of file.water) { mg.globalCompositeOperation = "source-over"; mg.fillStyle = "rgb(255,0,0)"; mg.beginPath(); for (const q of w.r) trace(mg, p.ring(q)); mg.fill("evenodd"); }
  const tex = (e: HTMLCanvasElement, srgb: boolean) => { const t = new THREE.CanvasTexture(e); t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 16; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t; };
  return { plan: tex(c, true), mask: tex(mc, false), maskCanvas: mc };
}

/** A low-resolution lookup of what is where, for planting things. */
export function survey(p: Place) {
  const { rect: r, file } = p, n = 900, s = n / Math.max(r.w, r.h), w = Math.ceil(r.w * s), h = Math.ceil(r.h * s), get = (draw: (g: CanvasRenderingContext2D) => void) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d", { willReadFrequently: true })!; g.setTransform(s, 0, 0, s, -r.x0 * s, -r.z0 * s); draw(g); const d = g.getImageData(0, 0, w, h).data; return (x: number, z: number, ch = 0) => { const i = Math.floor((x - r.x0) * s), j = Math.floor((z - r.z0) * s); return i < 0 || j < 0 || i >= w || j >= h ? 255 : d[(j * w + i) * 4 + ch]; }; };
  const ring = (g: CanvasRenderingContext2D, rs: number[][], c: string) => { g.fillStyle = c; g.beginPath(); for (const q of rs) trace(g, p.ring(q)); g.fill("evenodd"); };
  // red: solid things, green: water
  const solid = get((g) => { for (const b of file.bld) if (!(b[1] & 2)) { ring(g, b.slice(6) as number[][], "rgb(255,0,0)"); g.strokeStyle = "rgb(255,0,0)"; g.lineWidth = .16; g.stroke(); } for (const q of file.stand) { g.fillStyle = "rgb(255,0,0)"; g.beginPath(); trace(g, [...p.ring(q.a), ...p.ring(q.b).reverse()]); g.fill(); } g.globalCompositeOperation = "lighter"; for (const q of file.water) { ring(g, q.r, "rgb(0,255,0)"); g.strokeStyle = "rgb(0,255,0)"; g.lineWidth = .12; g.stroke(); } });
  // red: woods, green: open ground that can take a tree, blue: roads
  const cover = get((g) => { g.fillStyle = "rgb(0,90,0)"; g.fillRect(r.x0, r.z0, r.w, r.h); for (const [k, q] of file.land) ring(g, q, k === "wood" ? "rgb(255,0,0)" : k === "grass" || k === "scrub" ? "rgb(0,255,0)" : k === "farm" || k === "sand" ? "rgb(0,12,0)" : k === "hard" ? "rgb(0,60,0)" : "rgb(0,0,0)"); g.strokeStyle = "rgb(0,0,255)"; for (const [k, wd, q] of file.road) if (k !== 9) { g.lineWidth = (wd / 2) * p.m + .14; g.beginPath(); trace(g, p.ring(q, 2), false); g.stroke(); } });
  return { solid: (x: number, z: number) => solid(x, z, 0) > 80, wet: (x: number, z: number) => solid(x, z, 1) > 80, wood: (x: number, z: number) => cover(x, z, 0) > 128, open: (x: number, z: number) => cover(x, z, 1) / 255, road: (x: number, z: number) => cover(x, z, 2) > 60 };
}
export type Survey = ReturnType<typeof survey>;

export function buildGround(p: Place, art: ReturnType<typeof paint>, U: Uniforms, mood: Mood, keep: Keep, wet: boolean) {
  const { carved: c, rect: r, site } = p, land = new THREE.Group(), base: THREE.Object3D[] = [];
  // ---- the surface
  const g = keep(new THREE.BufferGeometry()), pos = new Float32Array(c.nx * c.nz * 3), idx = new Uint32Array((c.nx - 1) * (c.nz - 1) * 6);
  const X = (i: number) => Math.min(r.x1, r.x0 + i * c.s), Z = (j: number) => Math.min(r.z1, r.z0 + j * c.s);
  for (let j = 0; j < c.nz; j++) for (let i = 0; i < c.nx; i++) pos.set([X(i), c.h[j * c.nx + i], Z(j)], (j * c.nx + i) * 3);
  let q = 0; for (let j = 0; j < c.nz - 1; j++) for (let i = 0; i < c.nx - 1; i++) { const k = j * c.nx + i; idx[q++] = k; idx[q++] = k + c.nx; idx[q++] = k + 1; idx[q++] = k + 1; idx[q++] = k + c.nx; idx[q++] = k + c.nx + 1; }
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeVertexNormals();
  const G = { ...U, uPlan: { value: art.plan }, uMask: { value: art.mask } } as Uniforms;
  const mat = keep(patch(new THREE.MeshStandardMaterial({ roughness: .96 }), G, { key: `land${wet ? 1 : 0}`, flat: true, solid: true, lamp: .4, pars: "uniform sampler2D uPlan, uMask; vec4 mk_; vec4 n1_, n2_;",
    color: `vec2 q0_=mapUv(vW.xz); mk_=texture2D(uMask,q0_); if(mk_.r>.5) discard; n1_=nz(vW.xz*.021); n2_=nz(vW.xz*.23+n1_.xy*.2); vec4 n3_=nz(vW.xz*1.7);
      vec3 pl_=texture2D(uPlan,q0_).rgb; float gr_=mk_.g, sd_=mk_.b;
      float big_=(n1_.r-.5)*.62+(n1_.g-.5)*.5, mid_=(n2_.r-.5)+(n2_.g-.5)*.8, fine_=(n3_.b-.5);
      pl_*=1.+gr_*(big_*.75+mid_*.42+fine_*.34)+sd_*(big_*.3+mid_*.2+fine_*.36)+(1.-gr_)*(1.-sd_)*(big_*.22+mid_*.12+fine_*.14);
      pl_=mix(pl_,pl_*vec3(1.22,1.06,.72),gr_*smoothstep(.02,.34,big_+mid_*.35)*.55); pl_=mix(pl_,pl_*vec3(.74,.92,.72),gr_*smoothstep(.0,.3,-big_-mid_*.3)*.5);
      ${wet ? "pl_*=mix(.62,.8,gr_);" : ""} diffuseColor.rgb=pl_;`,
    normal: `{ float e_=.02; vec2 f_=vW.xz*(3.1); float a0_=nz(f_).b, a1_=nz(f_+vec2(e_,0.)).b, a2_=nz(f_+vec2(0.,e_)).b; float am_=(mk_.g*.55+mk_.b*.4+.06)*(1.-smoothstep(20.,70.,distance(vW,cameraPosition))); vec3 bn_=normalize(vec3((a0_-a1_)*am_*1.5,1.,(a0_-a2_)*am_*1.5)); normal=normalize(normal+(viewMatrix*vec4(bn_.x,0.,bn_.z,0.)).xyz); }`,
    rough: wet ? "roughnessFactor=mix(.34,.8,mk_.g);" : "" }));
  const surface = new THREE.Mesh(g, mat); surface.receiveShadow = true; surface.castShadow = true; land.add(surface);
  // ---- the cut sides
  const floor = -Math.max(2.4, r.w * .024), sp: number[] = [], sn: number[] = [], sa: number[] = [], si: number[] = [], mw = art.maskCanvas.width / r.w, mg = art.maskCanvas.getContext("2d")!, md = mg.getImageData(0, 0, art.maskCanvas.width, art.maskCanvas.height).data, isWet = (x: number, z: number) => { const u = clamp(Math.floor((x - r.x0) * mw), 0, art.maskCanvas.width - 1), v = clamp(Math.floor((z - r.z0) * mw), 0, art.maskCanvas.height - 1); return md[(v * art.maskCanvas.width + u) * 4] > 128; };
  const seaAt = p.sea ?? 0, side = (n: number, f: (k: number) => V2, nx: number, nz: number) => {
    const o = sp.length / 3; for (let k = 0; k < n; k++) { const [x, z] = f(k), ix = clamp(x - nx * .08, r.x0, r.x1), iz = clamp(z - nz * .08, r.z0, r.z1), w = p.file.water.length > 0 && isWet(ix, iz), h = p.ground(x, z); sp.push(x, w ? seaAt - .02 : h, z, x, floor, z); sn.push(nx, 0, nz, nx, 0, nz); sa.push(h, w ? 1 : 0, h, w ? 1 : 0); if (k < n - 1) { const a = o + k * 2; si.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); } }
  };
  const nn = 700; side(nn, (k) => [mix(r.x0, r.x1, k / (nn - 1)), r.z1], 0, 1); side(nn, (k) => [mix(r.x1, r.x0, k / (nn - 1)), r.z0], 0, -1); side(nn, (k) => [r.x1, mix(r.z1, r.z0, k / (nn - 1))], 1, 0); side(nn, (k) => [r.x0, mix(r.z0, r.z1, k / (nn - 1))], -1, 0);
  const sg = keep(new THREE.BufferGeometry()); sg.setAttribute("position", new THREE.Float32BufferAttribute(sp, 3)); sg.setAttribute("normal", new THREE.Float32BufferAttribute(sn, 3)); sg.setAttribute("aTop", new THREE.Float32BufferAttribute(sa, 2)); sg.setIndex(si);
  const st = (site.strata ?? ["#8a7a62", "#a08d70", "#75674f", "#b5a285"]).map((v) => new THREE.Color(v)), wc = site.water ?? ["#2a4a4c", "#597871"];
  const cut = keep(patch(new THREE.MeshStandardMaterial({ roughness: .9 }), { ...U, uS: { value: [...st, ...st, ...st].slice(0, 4) }, uSea: { value: seaAt }, uDeep: { value: new THREE.Color(wc[0]) }, uShal: { value: new THREE.Color(wc[1]) }, uFloor: { value: floor } }, { key: "cut", solid: true, open: true, vertPars: "attribute vec2 aTop; varying vec2 vTop;", vert: "vTop=aTop;", pars: "varying vec2 vTop; uniform vec3 uS[4]; uniform vec3 uDeep, uShal; uniform float uSea, uFloor;",
    color: `{ float s_=vW.x+vW.z*1.37; vec4 a_=nz(vec2(s_*.012,.3)), b_=nz(vec2(s_*.11,vW.y*.5)), c_=nz(vec2(s_*.6,vW.y*2.6)); float dp_=vTop.x-vW.y+(a_.r-.5)*.55+(b_.r-.5)*.10;
      float t_=dp_*1.25+(a_.g-.5)*.5+nz(vec2(s_*.004,.7)).r*.9; float k_=floor(t_), f_=fract(t_), cut_=.25+.5*hash1(vec2(k_,7.)); k_=k_*2.+step(cut_,f_); f_=f_<cut_?f_/cut_:(f_-cut_)/(1.-cut_); float id_=mod(floor(hash1(vec2(k_,1.7))*8.),4.); vec3 l_=id_<1.?uS[0]:id_<2.?uS[1]:id_<3.?uS[2]:uS[3]; vec3 mean_=(uS[0]+uS[1]+uS[2]+uS[3])*.25; l_=mix(mean_,l_,.42)*(.92+.14*hash1(vec2(k_,3.))); vec4 d_=nz(vec2(s_*.22,vW.y*6.)); l_*=1.+(d_.b-.5)*.30+(c_.b-.5)*.26+(b_.g-.5)*.22-.14*smoothstep(.10,.0,f_); l_*=mix(1.12,.78,smoothstep(0.,1.,(vTop.x-vW.y)/(vTop.x-uFloor)));
      float so_=vTop.x-vW.y+(c_.r-.5)*.1; l_=mix(vec3(.105,.078,.05)*(1.+(c_.b-.5)*.6),l_,smoothstep(.16,.26,so_));
      if(vTop.y>.5){ float bed_=uSea-1.05+(a_.r-.5)*.7+(b_.r-.5)*.15; if(vW.y>bed_) l_=mix(uDeep*.75,uShal*.8,smoothstep(bed_,uSea,vW.y))*(1.+.12*smoothstep(uSea-.06,uSea,vW.y)); }
      diffuseColor.rgb=l_; }`, rough: "if(vTop.y>.5 && vW.y>uSea-1.) roughnessFactor=.18;" }));
  const cuts = new THREE.Mesh(sg, cut); cuts.receiveShadow = false; land.add(cuts);
  // ---- the plinth, with the circuit's name let into the front edge
  const over = .7, ph = 1.15, pb = new THREE.Shape(), a = r.w / 2 + over, b = r.h / 2 + over, k = .35; pb.moveTo(-a + k, -b); pb.lineTo(a - k, -b); pb.quadraticCurveTo(a, -b, a, -b + k); pb.lineTo(a, b - k); pb.quadraticCurveTo(a, b, a - k, b); pb.lineTo(-a + k, b); pb.quadraticCurveTo(-a, b, -a, b - k); pb.lineTo(-a, -b + k); pb.quadraticCurveTo(-a, -b, -a + k, -b);
  const eg = keep(new THREE.ExtrudeGeometry(pb, { depth: ph - .16, bevelEnabled: true, bevelSize: .08, bevelThickness: .08, bevelSegments: 3, curveSegments: 6 })); eg.rotateX(Math.PI / 2); eg.translate((r.x0 + r.x1) / 2, floor - .02, (r.z0 + r.z1) / 2);
  const pm = keep(new THREE.MeshStandardMaterial({ color: "#1b1c1e", roughness: .42, metalness: .25 })), plinth = new THREE.Mesh(eg, pm); plinth.castShadow = plinth.receiveShadow = true; base.push(plinth);
  if (site.title) {
    const cv = document.createElement("canvas"); cv.width = 2048; cv.height = 96; const t = cv.getContext("2d")!; t.fillStyle = "#d8d3c8"; t.font = "500 54px 'Special Gothic', system-ui, sans-serif"; t.textBaseline = "middle"; (t as any).letterSpacing = "3px"; t.fillText(site.title, 4, 50); const w1 = t.measureText(site.title).width; if (p.file.len) { t.globalAlpha = .55; t.fillText(`${(p.file.len / 1000).toFixed(1)} km`, w1 + 44, 50); }
    const tx = keep(new THREE.CanvasTexture(cv)); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8; const w = 24, name = new THREE.Mesh(keep(new THREE.PlaneGeometry(w, w * 96 / 2048)), keep(new THREE.MeshStandardMaterial({ map: tx, transparent: true, roughness: .35, metalness: .3, emissive: "#ffffff", emissiveMap: tx, emissiveIntensity: .10 }))); name.position.set(r.x0 + w / 2 + .3, floor - ph / 2 - .02, r.z1 + over + .085); base.push(name);
  }
  // soft contact with whatever the page behind is
  const sh = new THREE.Mesh(keep(new THREE.PlaneGeometry(r.w * 1.7, r.h * 1.9)), keep(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { h: { value: new THREE.Vector2(a, b) }, k: { value: .30 } }, vertexShader: "varying vec2 p; void main(){ p=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }", fragmentShader: "varying vec2 p; uniform vec2 h; uniform float k; void main(){ vec2 q=abs(p-vec2(2.2,-1.2))-h+1.5; float d=length(max(q,0.))+min(max(q.x,q.y),0.)-1.5; float a=k*(.75*exp(-max(d,0.)*.55)+.25*exp(-max(d,0.)*.16)); vec2 e=smoothstep(h*1.68,h*1.2,abs(p)); gl_FragColor=vec4(0.,0.,0.,a*e.x*e.y); }" })));
  sh.rotation.x = -Math.PI / 2; sh.position.set((r.x0 + r.x1) / 2, floor - ph - .04, (r.z0 + r.z1) / 2); sh.renderOrder = -1; base.push(sh);

  // ---- water, one sheet per body, and the quay between it and the land
  const water: THREE.Mesh[] = [], ws: number[] = [], wi: number[] = [], qp: number[] = [], qi: number[] = [], qn: number[] = [];
  for (const w of p.file.water) {
    const y = level(p, w.y), rs = w.r.map((e) => p.ring(e)), v2 = rs.map((e) => e.map(([x, z]) => new THREE.Vector2(x, z))); if (THREE.ShapeUtils.isClockWise(v2[0])) v2[0].reverse(); for (let i = 1; i < v2.length; i++) if (!THREE.ShapeUtils.isClockWise(v2[i])) v2[i].reverse();
    const o = ws.length / 3; for (const e of v2) for (const v of e) ws.push(v.x, y, v.y); for (const t of THREE.ShapeUtils.triangulateShape(v2[0], v2.slice(1))) wi.push(o + t[0], o + t[2], o + t[1]);
    for (const e of rs) for (let i = 0; i < e.length; i++) {
      const [x0, z0] = e[i], [x1, z1] = e[(i + 1) % e.length], on = (x: number, z: number) => x < r.x0 + .06 || x > r.x1 - .06 || z < r.z0 + .06 || z > r.z1 - .06; if (on(x0, z0) && on(x1, z1)) continue; const l = Math.hypot(x1 - x0, z1 - z0); if (l < 1e-4) continue;
      const n = Math.max(1, Math.round(l / 1.2)); let ux = (z1 - z0) / l, uz = -(x1 - x0) / l;
      // the coping reaches onto the land side
      const tx = (x0 + x1) / 2 + ux * .12, tz = (z0 + z1) / 2 + uz * .12; if (isWet(tx, tz)) { ux = -ux; uz = -uz; }
      for (let k = 0; k < n; k++) { const a = [k / n, (k + 1) / n].map((t) => [mix(x0, x1, t), mix(z0, z1, t)]), b = qp.length / 3, h0 = Math.max(p.ground(a[0][0] + ux * .1, a[0][1] + uz * .1), y + .03) + .012, h1 = Math.max(p.ground(a[1][0] + ux * .1, a[1][1] + uz * .1), y + .03) + .012, c1 = .085;
        qp.push(a[0][0], y - .25, a[0][1], a[1][0], y - .25, a[1][1], a[0][0], h0, a[0][1], a[1][0], h1, a[1][1], a[0][0], h0, a[0][1], a[1][0], h1, a[1][1], a[0][0] + ux * c1, h0 - .004, a[0][1] + uz * c1, a[1][0] + ux * c1, h1 - .004, a[1][1] + uz * c1);
        for (let e2 = 0; e2 < 4; e2++) qn.push(-ux, 0, -uz); for (let e2 = 0; e2 < 4; e2++) qn.push(0, 1, 0); qi.push(b, b + 1, b + 2, b + 2, b + 1, b + 3, b + 4, b + 5, b + 6, b + 6, b + 5, b + 7); }
    }
  }
  if (wi.length) {
    const wg = keep(new THREE.BufferGeometry()); wg.setAttribute("position", new THREE.Float32BufferAttribute(ws, 3)); wg.setIndex(wi); const n = new Float32Array(ws.length); for (let i = 1; i < n.length; i += 3) n[i] = 1; wg.setAttribute("normal", new THREE.BufferAttribute(n, 3));
    const uM = { value: null as THREE.Texture | null }, uMM = { value: new THREE.Matrix4() }, uMk = { value: 0 };
    const wm = keep(patch(new THREE.MeshStandardMaterial({ roughness: .09, metalness: 0, side: THREE.DoubleSide }), { ...G, uDeep: { value: new THREE.Color(wc[0]) }, uShal: { value: new THREE.Color(wc[1]) }, uMirror: uM, uMirrorM: uMM, uMirrorK: uMk, uZen: { value: new THREE.Color(mood.zenith) }, uHor: { value: new THREE.Color(mood.horizon) } }, { key: "water", flat: true, solid: true, lamp: .1, pars: "uniform vec3 uDeep, uShal; uniform sampler2D uMask, uMirror; uniform mat4 uMirrorM; uniform float uMirrorK; uniform vec3 uZen, uHor; float sh_; vec2 rp_;",
      color: `{ vec2 q_=mapUv(vW.xz); float w_=textureLod(uMask,q_,3.).r*.5+textureLod(uMask,q_,5.).r*.5; sh_=1.-smoothstep(.5,1.,w_); vec4 v_=nz(vW.xz*vec2(.011,.034)); diffuseColor.rgb=mix(uDeep,uShal,clamp(sh_*1.1+.10+(v_.b-.5)*.22,0.,1.)); float f_=1.-texture2D(uMask,q_).r; diffuseColor.rgb+=vec3(.12)*smoothstep(.0,.5,f_)*nz(vW.xz*1.3+uTime*.01).b; }`,
      normal: `{ float d_=distance(vW,cameraPosition), k_=mix(.16,.075,smoothstep(14.,160.,d_)); vec2 a_=nz(vW.xz*.55+vec2(uTime*.021,uTime*.013)).ba, b_=nz(vW.xz*.83-vec2(uTime*.017,-uTime*.019)).ab, c_=nz(vW.xz*.09+uTime*.004).rg; rp_=((a_.x+b_.x-1.)*vec2(1.,0.)+(a_.y+b_.y-1.)*vec2(0.,1.))*k_+(c_-.5)*.05; vec3 wn_=normalize(vec3(rp_.x,1.,rp_.y)); normal=normalize((viewMatrix*vec4(wn_,0.)).xyz); }`,
      last: `if(uMirrorK>0.){ vec4 m_=uMirrorM*vec4(vW,1.); vec2 r_=m_.xy/m_.w+rp_*vec2(.35,.7); vec3 e_=normalize(cameraPosition-vW), wn_=normalize(vec3(rp_.x,1.,rp_.y)); float fr_=mix(.045,.17,uNight)+mix(.955,.83,uNight)*pow(1.-clamp(dot(e_,wn_),0.,1.),4.); vec3 rd_=reflect(-e_,wn_); vec3 sk_=mix(uHor,uZen,pow(clamp(rd_.y,0.,1.),.45)); vec4 mi_=texture2D(uMirror,clamp(r_,.002,.998)); reflectedLight.indirectSpecular=(mix(sk_,mi_.rgb/max(mi_.a,.001),mi_.a))*fr_*uMirrorK; }` }));
    const wmesh = new THREE.Mesh(wg, wm); wmesh.receiveShadow = true; wmesh.userData.mirror = { uM, uMM, uMk }; water.push(wmesh);
    const qg = keep(new THREE.BufferGeometry()); qg.setAttribute("position", new THREE.Float32BufferAttribute(qp, 3)); qg.setAttribute("normal", new THREE.Float32BufferAttribute(qn, 3)); qg.setIndex(qi);
    const quay = new THREE.Mesh(qg, keep(patch(new THREE.MeshStandardMaterial({ color: site.style === "street" ? "#a59f93" : "#9a8f78", roughness: .92, side: THREE.DoubleSide }), U, { key: "quay", solid: true, color: "{ vec4 n_=nz(vec2(vW.x+vW.z,vW.y*2.)*.7); diffuseColor.rgb*=.82+.36*n_.g; }" }))); quay.receiveShadow = true; land.add(quay);
  }
  return { land, surface, base, water, floor: floor - ph };
}
