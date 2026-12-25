// The road and everything a race puts beside it: kerbs, gravel, barriers with
// the sponsors' boards, catch fencing, the pit lane and garages, gantries,
// marshal posts and lighting masts.
import * as THREE from "three";
import { clamp, mix, smooth, type Place } from "./data";
import { patch, type Lamp, type Mood, type Uniforms } from "./light";
import { boardsTexture, gantryTexture, lineUp } from "./boards";
import type { Keep } from "./ground";
import type { Survey } from "./ground";

export interface Trap { side: 0 | 1; a: number; depth: number[]; /** share of the depth that is tarmac */ hard: number }
export interface Edges { /** barrier distance from the middle: [left, right] */ off: [Float32Array, Float32Array]; traps: Trap[]; corners: { a: number; b: number; s: number; peak: number }[]; /** where kerbs run: from, to, side, width */ kerbs: [number, number, number, number][]; /** is this spot past the barrier, with room to spare? */ outside(x: number, z: number, spare: number): boolean }

/** Decide how much room there is on each side, and where cars can run wide. */
export function plan(p: Place, sv: Survey): Edges {
  const { lap, W, site } = p, { N, P, S, bend } = lap, w = (i: number) => ((i % N) + N) % N, street = site.style === "street", corners: Edges["corners"] = [];
  for (let i = 0; i < N;) { if (Math.abs(bend[i]) < .055) { i++; continue; } let j = i, pk = i; while (j < N && Math.abs(bend[j]) >= .055 && Math.sign(bend[j]) === Math.sign(bend[i])) { if (Math.abs(bend[j]) > Math.abs(bend[pk])) pk = j; j++; } if (j - i > 9 && Math.abs(bend[pk]) > .085) corners.push({ a: i, b: j, s: Math.sign(bend[pk]), peak: pk }); i = j + 1; }
  // how far out a car could go before meeting a building, water or another piece of road
  const most = street ? .30 : 4.6, room = (i: number, sd: number) => { const q = w(i); for (let d = W / 2 + .12; d < W / 2 + most; d += .14) { const x = P[q].x + S[q].x * sd * d, z = P[q].z + S[q].z * sd * d; if (sv.solid(x, z) || sv.wet(x, z)) return d - W / 2 - .12; for (let j = 0; j < N; j += 5) { const g = Math.abs(j - q); if (Math.min(g, N - g) < 40) continue; const e = (P[j].x - x) ** 2 + (P[j].z - z) ** 2; if (e < (d + .1) ** 2 * .98 && e < 25) return Math.max(.1, d - W / 2 - .1); } if (x < p.rect.x0 + .5 || x > p.rect.x1 - .5 || z < p.rect.z0 + .5 || z > p.rect.z1 - .5) return d - W / 2 - .1; } return most; };
  const free = [-1, 1].map((sd) => { const o = new Float32Array(N); for (let i = 0; i < N; i += 2) { o[i] = room(i, sd); o[w(i + 1)] = o[i]; } return o; });
  const want = [new Float32Array(N).fill(street ? .24 : .95), new Float32Array(N).fill(street ? .24 : .95)], traps: Trap[] = [], { a, b, side, lane } = lap.pit;
  if (!street) for (const c of corners) {
    const sd = c.s > 0 ? 0 : 1, sharp = Math.min(1, Math.abs(bend[c.peak]) / .34), g = sd ? 1 : -1, a0 = c.a - 4, b0 = Math.min(c.b + Math.round(10 + 26 * sharp), c.a + 210), max = (.62 + 2.7 * sharp) * (.82 + p.R() * .4), n = b0 - a0 + 1;
    // a car that misses the corner goes straight on, so the far edge follows the line it came in on
    const o0 = P[w(c.a + 3)], n0 = S[w(c.a + 3)], depth = Array.from({ length: n }, (_, k) => { const i = w(a0 + k), dot = (S[i].x * n0.x + S[i].z * n0.z), back = -((P[i].x - o0.x) * n0.x + (P[i].z - o0.z) * n0.z) * g, u = k / (n - 1); return Math.min(max, dot > .3 ? Math.max(0, back / dot + .15) : max) * Math.min(1, (1 - u) / .42) ** .85; });
    let ok = 0; depth.forEach((d, k) => { const i = w(a0 + k), kk = i > N / 2 ? i - N : i, pit = kk > a - 4 && kk < b + 4 && (side > 0 ? 1 : 0) === sd; depth[k] = pit ? 0 : Math.max(0, Math.min(d, free[sd][i] - .35)); if (depth[k] > .5) ok++; });
    if (ok < 8) continue; for (let r = 0; r < 8; r++) for (let k = 1; k < n - 1; k++) depth[k] = (depth[k - 1] + depth[k] * 2 + depth[k + 1]) / 4;
    const kind = site.runoff ?? "gravel", hard = kind === "gravel" ? 0 : kind === "asphalt" ? 1 : p.R() < .6 ? .38 : p.R() < .5 ? 0 : 1; traps.push({ side: sd as 0 | 1, a: a0, depth, hard });
    depth.forEach((d, k) => { const i = w(a0 + k); want[sd][i] = Math.max(want[sd][i], d + .22); });
  }
  const off = [0, 1].map((sd) => { const o = new Float32Array(N), t = new Float32Array(N); for (let i = 0; i < N; i++) { let v = 9; for (let q = -5; q <= 5; q++) v = Math.min(v, Math.max(.1, free[sd][w(i + q)] - .02)); t[i] = Math.min(want[sd][i], v); }
    for (let r = 0; r < 3; r++) for (let i = 0; i < N; i++) { let s = 0; for (let q = -4; q <= 4; q++) s += t[w(i + q)]; o[i] = Math.min(s / 9, t[i] + .5); if (i === N - 1 && r < 2) t.set(o); }
    for (let i = 0; i < N; i++) { const k = i > N / 2 ? i - N : i; o[i] += W / 2; if ((side > 0 ? 1 : 0) === sd && Math.abs(lane(k)) > .3) o[i] = Math.min(o[i], Math.max(W / 2 + .06, Math.abs(lane(k)) - .55)); } return o; }) as [Float32Array, Float32Array];
  const kerbs: Edges["kerbs"] = []; for (const c of corners) { const n = c.b - c.a, sharp = Math.min(1, Math.abs(bend[c.peak]) / .3); kerbs.push([c.peak - Math.round(n * .30) - 3, c.peak + Math.round(n * .30) + 3, c.s, street ? .10 : .15 + .08 * sharp]); if (!street) { kerbs.push([c.b - 6, c.b + 16 + Math.round(12 * sharp), -c.s, .17]); if (sharp > .5) kerbs.push([c.a - 22, c.a - 2, -c.s, .13]); } }
  const outside = (x: number, z: number, spare: number) => { if (p.near(x, z) > 7) return true; let b = 1e9, bi = 0; for (let i = 0; i < N; i += 3) { const e = (P[i].x - x) ** 2 + (P[i].z - z) ** 2; if (e < b) { b = e; bi = i; } } const sd = (x - P[bi].x) * S[bi].x + (z - P[bi].z) * S[bi].z > 0 ? 1 : 0; return Math.sqrt(b) > off[sd][bi] + spare; };
  return { off, traps, corners, kerbs, outside };
}

/** Geometry gathered into one buffer, with a colour per vertex and four spare numbers. */
export class Pile {
  p: number[] = []; n: number[] = []; c: number[] = []; e: number[] = []; i: number[] = [];
  quad(a: number[], b: number[], c: number[], d: number[], nrm: number[], col: THREE.Color, e: number[][] = [[0, 0, 0, 0]]) { const o = this.p.length / 3; this.p.push(...a, ...b, ...c, ...d); for (let k = 0; k < 4; k++) { this.n.push(nrm[0], nrm[1], nrm[2]); this.c.push(col.r, col.g, col.b); this.e.push(...(e[k] ?? e[0])); } this.i.push(o, o + 1, o + 2, o + 2, o + 1, o + 3); }
  /** a box standing on y, turned by yaw; four numbers ride along */
  box(x: number, y: number, z: number, yaw: number, lx: number, ly: number, lz: number, col: THREE.Color, e: number[] = [0, 0, 0, 0], top?: THREE.Color) {
    const c = Math.cos(yaw), s = Math.sin(yaw), P = (u: number, v: number, w: number) => [x + u * c * lx / 2 + w * s * lz / 2, y + v * ly, z - u * s * lx / 2 + w * c * lz / 2], N = (u: number, w: number) => [u * c + w * s, 0, -u * s + w * c], E = [e];
    this.quad(P(-1, 0, 1), P(1, 0, 1), P(-1, 1, 1), P(1, 1, 1), N(0, 1), col, E); this.quad(P(1, 0, -1), P(-1, 0, -1), P(1, 1, -1), P(-1, 1, -1), N(0, -1), col, E); this.quad(P(1, 0, 1), P(1, 0, -1), P(1, 1, 1), P(1, 1, -1), N(1, 0), col, E); this.quad(P(-1, 0, -1), P(-1, 0, 1), P(-1, 1, -1), P(-1, 1, 1), N(-1, 0), col, E); this.quad(P(-1, 1, 1), P(1, 1, 1), P(-1, 1, -1), P(1, 1, -1), [0, 1, 0], top ?? col, E);
  }
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, col: THREE.Color, e: number[] = [0, 0, 0, 0]) { const q = (g.index ? g.toNonIndexed() : g).clone().applyMatrix4(m), o = this.p.length / 3, a = q.attributes.position, b = q.attributes.normal; for (let i = 0; i < a.count; i++) { this.p.push(a.getX(i), a.getY(i), a.getZ(i)); this.n.push(b.getX(i), b.getY(i), b.getZ(i)); this.c.push(col.r, col.g, col.b); this.e.push(...e); this.i.push(o + i); } }
  mesh(m: THREE.Material, keep: Keep, name = "") { const g = keep(new THREE.BufferGeometry()); g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute("aE", new THREE.Float32BufferAttribute(this.e, 4)); g.setIndex(this.i.length > 65535 || this.p.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1)); const q = new THREE.Mesh(g, m); q.castShadow = q.receiveShadow = true; q.name = name; return q; }
  get empty() { return !this.p.length; }
}
const C = (h: string) => new THREE.Color(h);

export function buildTrack(p: Place, edges: Edges, sv: Survey, U: Uniforms, mood: Mood, keep: Keep, wet: boolean, official?: string) {
  const { lap, W, site } = p, { N, P, T, S, bend, line, over } = lap, w = (i: number) => ((Math.round(i) % N) + N) % N, step = lap.length / N, street = site.style === "street", out: THREE.Object3D[] = [], bare: THREE.Object3D[] = [], lamps: Lamp[] = [];
  const uFlag = { value: new THREE.Color(1, 1, 1) }, /** 0 green, 1 while a flag is out: the painted edges widen so it shows from above */ uFlagK = { value: 0 }, at = (i: number, d: number, y = 0) => { const q = w(i); return [P[q].x + S[q].x * d, P[q].y + y, P[q].z + S[q].z * d]; }, yaw = (i: number) => Math.atan2(-T[w(i)].z, T[w(i)].x);
  /** a ribbon between two sideways offsets; u is metres across, v along */
  const strip = (a: (i: number) => number, b: (i: number) => number, ya: (i: number) => number, yb: (i: number) => number, i0: number, i1: number, m: THREE.Material, extra?: (i: number) => number) => {
    const n = i1 - i0 + 1, pos = new Float32Array(n * 6), uv = new Float32Array(n * 6), idx: number[] = []; for (let k = 0; k < n; k++) { const i = i0 + k, x = extra?.(i) ?? 0; pos.set(at(i, a(i), ya(i)), k * 6); pos.set(at(i, b(i), yb(i)), k * 6 + 3); uv.set([a(i), i * step, x, b(i), i * step, x], k * 6); if (k < n - 1) { const o = k * 2; idx.push(o, o + 1, o + 2, o + 2, o + 1, o + 3); } }
    const g = keep(new THREE.BufferGeometry()); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("aT", new THREE.BufferAttribute(uv, 3)); g.setIndex(idx); g.computeVertexNormals(); const nn = g.attributes.normal; if (nn.getY(0) < 0) { idx.reverse(); g.setIndex(idx); g.computeVertexNormals(); } const me = new THREE.Mesh(g, m); me.receiveShadow = true; return me;
  };
  const bank = (i: number) => (site.bank ? clamp(Math.abs(bend[w(i)]) * 1.5) * Math.sign(bend[w(i)]) * .13 : 0);
  // a banked corner is built up on the outside; the inside edge stays on the ground
  const lift = (i: number) => Math.abs(bank(i));
  // ---- tarmac
  const TV = { vertPars: "attribute vec3 aT; varying vec3 vT;", vert: "vT=aT;" };
  const road = keep(patch(new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: wet ? .22 : .86, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), { ...U, uFlag, uFlagK }, { key: `road${wet ? 1 : 0}`, ...TV, solid: true, flat: true, lamp: .4, pars: `varying vec3 vT; uniform vec3 uFlag; uniform float uFlagK; float ln_(float d,float w){ float a=max(fwidth(d),1e-5); return 1.-smoothstep(w-a*.6,w+a*.6,abs(d)); }`,
    color: `{ float x=vT.x, s=vT.y, hw=${(W / 2).toFixed(3)}; vec4 a_=nz(vec2(x*.9,s*.035)), b_=nz(vec2(x*.35,s*.35)), g_=nz(vec2(x,s)*2.3);
      vec3 c=vec3(.052,.056,.062)*(1.+(b_.g-.5)*.5+(a_.b-.5)*.34+(g_.b-.5)*.34); float pt_=step(.80,nz(vec2(floor(x*1.6+.5)*.37,floor(s*.11)*.21)).a); c*=1.-.16*pt_;
      float rl_=exp(-pow((x-vT.z)/.24,2.)); c*=1.-rl_*(.40+.25*(a_.r-.5)); c+=vec3(.016)*smoothstep(hw*.55,hw*.95,abs(x))*(b_.r); 
      ${wet ? "c*=.55;" : ""}
      float pd_=smoothstep(.0,.0,x); vec3 wh_=vec3(.72,.715,.69)*(.86+.28*g_.g); float ew_=max(.013,min(.045,fwidth(x)*.62)); ew_=mix(ew_,max(ew_*1.6,min(.13,fwidth(x)*2.6)),uFlagK); c=mix(c,wh_*uFlag,ln_(abs(x)-(hw-.02-ew_),ew_));
      float l_=${lap.length.toFixed(3)}; float q=s>l_*.5?s-l_:s; if(q<0. && q>-13.4){ float r_=-q-.34; float n_=floor(r_/.58); float side_=mod(n_,2.)<.5?1.:-1.; float cx_=x-side_*hw*.44; float f_=fract(r_/.58)*.58; float in_=step(abs(cx_),.19)*step(0.,r_); c=mix(c,wh_,max(ln_(f_-.03,.014)*in_, ln_(abs(cx_)-.18,.012)*step(f_,.2)*step(0.,r_))); }
      if(abs(q)<.17){ vec2 k_=floor(vec2(x/.085,(q+.17)/.085)); c=mod(k_.x+k_.y,2.)<.5?vec3(.02):vec3(.78); }
      diffuseColor.rgb=c; }`, rough: wet ? "roughnessFactor=mix(.10,.42,nz(vT.xy*.4).r);" : "roughnessFactor=mix(.88,.66,exp(-pow((vT.x-vT.z)/.26,2.)));" }));
  const hw = () => W / 2; out.push(strip((i) => -hw(), () => hw(), (i) => bank(i) + lift(i), (i) => -bank(i) + lift(i), 0, N, road, (i) => line[w(i)]));
  out[0].renderOrder = 1;
  // ---- pit lane
  const { a, b, side, lane } = lap.pit, pitM = keep(patch(new THREE.MeshStandardMaterial({ roughness: wet ? .3 : .84, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), U, { key: "pit", ...TV, solid: true, flat: true, lamp: .4, pars: "varying vec3 vT; float ln_(float d,float w){ float a=max(fwidth(d),1e-5); return 1.-smoothstep(w-a*.6,w+a*.6,abs(d)); }",
    color: `{ float x=vT.z, s=vT.y; vec3 c=vec3(.10,.10,.102)*(1.+(nz(vec2(x,s)*.5).g-.5)*.5+(nz(vec2(x,s)*2.).b-.5)*.3); c=mix(c,vec3(.72),ln_(abs(x)-.40,.014)); c=mix(c,vec3(.62),ln_(x-.05,.010)*step(.5,fract(s*1.4))); diffuseColor.rgb=c; }` }));
  { const g0 = strip((k) => lane(k) - .43, (k) => lane(k) + .43, () => -.012, () => -.012, a, b, pitM); const t = g0.geometry.attributes.aT; for (let i = 0; i < t.count; i++) t.setZ(i, (i % 2 ? .43 : -.43) * side); out.push(g0); }
  // ---- kerbs
  const kc = (site.kerb ?? ["#c8352b", "#ece9e2"]).map(C), kerbM = keep(patch(new THREE.MeshStandardMaterial({ roughness: .7, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), { ...U, uK: { value: [kc[0], kc[1], kc[2] ?? kc[0]] } }, { key: "kerb", ...TV, solid: true, flat: true, lamp: .4, pars: "varying vec3 vT; uniform vec3 uK[3];",
    color: `{ float s_=vT.y/.34, f_=fract(s_), a_=fwidth(s_); float k_=mod(floor(s_),${kc.length === 3 ? "4." : "2."}); vec3 c=k_<1.?uK[0]:k_<2.?uK[1]:k_<3.?uK[2]:uK[1]; diffuseColor.rgb=mix(c,(uK[0]+uK[1]${kc.length === 3 ? "+uK[2]+uK[1])*.25" : ")*.5"},smoothstep(.35,1.1,a_))*(.80+.3*nz(vT.xy*.9).g); }` }));
  const kerb = (i0: number, i1: number, sd: number, wide: number) => { const e = (i: number) => Math.min(1, (i - i0) / 4, (i1 - i) / 4); out.push(strip((i) => sd * (W / 2 - .02), (i) => sd * (W / 2 - .02 + wide * e(i)), (i) => -sd * bank(i) + lift(i) + .003, (i) => -sd * bank(i) + lift(i) + .035 * e(i), i0, i1, kerbM)); };
  if (site.bank) { const bermM = keep(patch(new THREE.MeshStandardMaterial({ color: "#7f8c4c", roughness: .95, side: THREE.DoubleSide }), U, { key: "berm", solid: true, color: "diffuseColor.rgb*=.8+.4*nz(vW.xz*.9).g;" })); for (const sd of [-1, 1]) out.push(strip((i) => sd * (W / 2), (i) => sd * (W / 2 + .05 + lift(i) * 2.2), (i) => -sd * bank(i) + lift(i) - .006, () => -.03, 0, N, bermM)); }
  for (const k of edges.kerbs) kerb(...k);
  // ---- the deck where the lap crosses over itself
  const con = new Pile(), concrete = C("#a5a29b"), dark = C("#34363a"), steel = C("#8f9398"), white = C("#e6e4de");
  for (let i = 0; i < N;) { if (!over[i]) { i++; continue; } let j = i; while (over[w(j)] && j < N + 40) j++; for (let k = i; k < j; k++) for (const sd of [-1, 1]) { const A = at(k, sd * (W / 2 + .12), 0), B = at(k + 1, sd * (W / 2 + .12), 0), n = [S[w(k)].x * sd, 0, S[w(k)].z * sd]; con.quad([A[0], A[1] - .42, A[2]], [B[0], B[1] - .42, B[2]], [A[0], A[1] + .16, A[2]], [B[0], B[1] + .16, B[2]], n, concrete); } for (const e of [i, j]) { const q = at(e, 0); con.box(q[0], q[1] - 1.4, q[2], yaw(e), .35, 1.36, W + .3, concrete); } const under = strip(() => -W / 2 - .12, () => W / 2 + .12, () => -.4, () => -.4, i, j, keep(new THREE.MeshStandardMaterial({ color: "#6d6b66", side: THREE.DoubleSide }))); out.push(under); i = j + 1; }

  // ---- barriers
  const tex = boardsTexture(lineUp(official, site), keep), BM = keep(patch(new THREE.MeshStandardMaterial({ roughness: .62, side: THREE.DoubleSide }), { ...U, uBoards: { value: tex } }, { key: "boards", vertPars: "attribute vec4 aB; varying vec4 vB;", vert: "vB=aB;", pars: "varying vec4 vB; uniform sampler2D uBoards;", lamp: .5,
    color: `{ float u_=vB.x/2.5, id_=floor(u_), f_=fract(u_); vec2 q_=vec2(f_,(mod(floor(id_/3.)*3.+vB.w,8.)+clamp(vB.y,.01,.99))/8.); vec3 b_=textureGrad(uBoards,q_,vec2(dFdx(u_),dFdx(vB.y)/8.),vec2(dFdy(u_),dFdy(vB.y)/8.)).rgb; float v_=vB.y; vec3 p_=${street ? "vec3(.46,.455,.44)*(1.-.22*step(.96,fract(vB.x/.55)))" : "vec3(.42,.43,.44)*(.72+.42*abs(sin(v_*9.4)))*(1.-.3*step(.95,fract(vB.x/.5)))"}*(.85+.3*nz(vB.xy*vec2(.3,1.)).g); diffuseColor.rgb=mix(p_,b_,step(.5,vB.z)); }`, glow: "totalEmissiveRadiance+=diffuseColor.rgb*step(.5,vB.z)*uNight*.16;" }));
  const bp: number[] = [], bb: number[] = [], bn: number[] = [], bi: number[] = [], fp: number[] = [], fb: number[] = [], fi: number[] = [], posts: number[] = [], H = street ? .15 : .12, FH = .42, boardy = (i: number, sd: number) => { if (i > N - 110 || i < 70) return 1; for (const c of edges.corners) if (i > c.a - 30 && i < c.b + 26) return sd === (c.s > 0 ? 0 : 1) || street ? 1 : 0; return street && Math.floor(i / 46) % 4 ? 1 : 0; };
  for (const sd of [0, 1]) {
    const o = edges.off[sd], g = sd ? 1 : -1, hy = (i: number, d: number) => { const q = at(i, g * d); return over[w(i)] || lap.tunnel.has(w(i)) ? q[1] - .02 : mix(q[1] - .03, p.ground(q[0], q[2]), smooth(W / 2 + .3, W / 2 + 1, d)); };
    for (let i = 0; i < N; i++) {
      const j = i + 1, d0 = o[i], d1 = o[w(j)], y0 = hy(i, d0), y1 = hy(j, d1), A = at(i, g * d0), B = at(j, g * d1), A2 = at(i, g * (d0 + .06)), B2 = at(j, g * (d1 + .06)), board = boardy(i, sd), u0 = i * step * g * -1, u1 = j * step * g * -1, k = bp.length / 3, S0 = S[i], row = sd * 3 + (i > N / 2 ? 1 : 0), h = H * (board ? 1.15 : 1);
      bp.push(A[0], y0, A[2], B[0], y1, B[2], A[0], y0 + h, A[2], B[0], y1 + h, B[2], A2[0], y0 + h, A2[2], B2[0], y1 + h, B2[2], A2[0], y0 - .05, A2[2], B2[0], y1 - .05, B2[2]);
      for (let e = 0; e < 4; e++) bn.push(-g * S0.x, 0, -g * S0.z); for (let e = 0; e < 4; e++) bn.push(g * S0.x * .6, .8, g * S0.z * .6);
      bb.push(u0, 1, board, row, u1, 1, board, row, u0, 0, board, row, u1, 0, board, row, u0, .5, 0, 0, u1, .5, 0, 0, u0, .5, 0, 0, u1, .5, 0, 0); bi.push(k, k + 1, k + 2, k + 2, k + 1, k + 3, k + 2, k + 3, k + 4, k + 4, k + 3, k + 5, k + 4, k + 5, k + 6, k + 6, k + 5, k + 7);
      if (street || board || (i % 90) < 64) { const f = fp.length / 3; fp.push(A2[0], y0 + H, A2[2], B2[0], y1 + H, B2[2], A2[0] - g * S0.x * .0, y0 + H + FH, A2[2], B2[0], y1 + H + FH, B2[2]); fb.push(i * step, 0, j * step, 0, i * step, FH, j * step, FH); fi.push(f, f + 1, f + 2, f + 2, f + 1, f + 3); if (i % 5 === 0) posts.push(A2[0], y0, A2[2], yaw(i) + (g < 0 ? Math.PI : 0)); }
    }
  }
  { const g = keep(new THREE.BufferGeometry()); g.setAttribute("position", new THREE.Float32BufferAttribute(bp, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(bn, 3)); g.setAttribute("aB", new THREE.Float32BufferAttribute(bb, 4)); g.setIndex(bi); const m = new THREE.Mesh(g, BM); m.castShadow = m.receiveShadow = true; out.push(m); }
  // catch fence: a real mesh up close, a faint veil from afar
  const FM = keep(patch(new THREE.MeshStandardMaterial({ color: "#8d9194", roughness: .5, metalness: .4, transparent: true, depthWrite: false, side: THREE.DoubleSide }), U, { key: "fence", vertPars: "attribute vec2 aF; varying vec2 vF;", vert: "vF=aF;", pars: "varying vec2 vF;", color: "{ vec2 q=vF/.034, w_=fwidth(q); vec2 d=abs(fract(q)-.5); float t=.10, l_=1.-min(smoothstep(.5-t-w_.x,.5-t+w_.x,.5-abs(.5-d.x))*0.+smoothstep(0.,1.,(.5-d.x)/max(w_.x,t)), smoothstep(0.,1.,(.5-d.y)/max(w_.y,t))); float far_=clamp(max(w_.x,w_.y)*1.2,0.,1.); diffuseColor.a=mix(l_*.7,.10,far_); }" }));
  if (fi.length) { const g = keep(new THREE.BufferGeometry()); g.setAttribute("position", new THREE.Float32BufferAttribute(fp, 3)); g.setAttribute("aF", new THREE.Float32BufferAttribute(fb, 2)); g.setIndex(fi); g.computeVertexNormals(); const m = new THREE.Mesh(g, FM); m.renderOrder = 6; bare.push(m);
    const pg = keep(new THREE.BoxGeometry(.018, H + FH + .06, .018)); pg.translate(0, (H + FH) / 2, 0); const im = new THREE.InstancedMesh(pg, keep(patch(new THREE.MeshStandardMaterial({ color: "#7e8286", roughness: .5, metalness: .5 }), U, { key: "post" })), posts.length / 4), M = new THREE.Matrix4(); for (let i = 0; i < posts.length; i += 4) { M.makeRotationY(posts[i + 3]).setPosition(posts[i], posts[i + 1], posts[i + 2]); im.setMatrixAt(i / 4, M); } im.castShadow = false; bare.push(im); }

  // ---- pit complex: wall, garages, control tower, transporters
  const TEAM = ["#ff7a00", "#d5001c", "#c8ccd0", "#14214d", "#c9ced2", "#00594f", "#e8ebf2", "#22252a", "#1259e0", "#d9dadd", "#0a5fd9"], kit = new Pile(), k0 = a + Math.round((b - a) * .2), k1 = b - Math.round((b - a) * .2), mods = Math.max(8, Math.floor(((k1 - k0) * step) / 1.0)), outer = (k: number) => lane(k) + side * .43;
  const clearAt = (k: number, d0: number, d1: number, half: number) => { for (let d = d0; d <= d1; d += .3) for (const e of [-half, 0, half]) { const q = at(k + e / step, d * side); if (sv.solid(q[0], q[2]) || sv.wet(q[0], q[2])) return false; } return true; };
  let tower = false; const yB = (i: number, d: number) => { const q = at(i, d); return Math.max(q[1] - .02, p.ground(q[0], q[2])); };
  for (let m = 0; m < mods; m++) {
    const k = Math.round(mix(k0, k1, (m + .5) / mods)), len = ((k1 - k0) * step) / mods, d = Math.abs(outer(k)), y = yB(k, outer(k)), ya = yaw(k), team = C(TEAM[Math.floor((m / mods) * 11)]), free = clearAt(k, d + .35, d + 1.35, len / 2);
    // garage fronts: dark openings under a team-coloured header
    const f = at(k, side * (d + .10)); kit.box(f[0], y, f[2], ya, len * .98, .20, .10, dark, [0, 0, 0, 0]); kit.box(f[0], y + .20, f[2], ya, len * .98, .10, .14, team, [.5, 0, 0, 0]); for (const e of [-.5, 0, .5]) { const q = at(k + (e * len) / step, side * (d + .06)); kit.box(q[0], y, q[2], ya, .035, .22, .04, white); }
    if (free) { const q = at(k, side * (d + .78)); kit.box(q[0], y, q[2], ya, len * 1.002, .62, 1.24, white, [1, 0, 0, 0], C("#b7b6b1")); kit.box(q[0], y + .62, q[2], ya, len * 1.002, .05, 1.5, C("#cfcfca")); const g = at(k, side * (d + .32)); kit.box(g[0], y + .31, g[2], ya, len * 1.002, .22, .34, C("#39424a"), [2, 0, 0, 0]); if (!tower && m > mods * .8) { tower = true; kit.box(q[0], y + .6, q[2], ya, .8, 1.15, .7, white, [1, 0, 0, 0]); kit.box(q[0], y + 1.75, q[2], ya, 1.05, .30, .95, C("#39424a"), [2, 0, 0, 0]); kit.box(q[0], y + 2.05, q[2], ya, 1.1, .05, 1.0, white); } }
    if (m % 2 === 0 && clearAt(k, d + 1.7, d + 2.6, .4)) { const q = at(k, side * (d + 2.15)), t2 = C(TEAM[(m * 5) % 11]); kit.box(q[0], y, q[2], ya + Math.PI / 2, .82, .24, .17, t2, [0, 0, 0, 0], C("#dcdcd8")); const q2 = at(k + .30 / step, side * (d + 2.15)); kit.box(q2[0], y, q2[2], ya + Math.PI / 2, .74, .20, .16, C("#d9d9d6")); }
    // pit wall stands
    if (m % 2 && Math.abs(lane(k)) > W / 2 + .75) { const q = at(k, lane(k) - side * .47), b2 = at(k, lane(k) - side * .53); kit.box(q[0], q[1] + .30, q[2], ya, .40, .03, .16, team, [.5, 0, 0, 0]); kit.box(b2[0], q[1] + .17, b2[2], ya, .36, .12, .03, dark); for (const e of [-.17, .17]) { const f = at(k + e / step, lane(k) - side * .53); kit.box(f[0], q[1], f[2], ya, .018, .31, .018, white); } }
  }
  // ---- gantries and a big screen or two
  const gantry = (i: number, h: number, names2: boolean) => { const o0 = -edges.off[0][w(i)] - .16, o1 = edges.off[1][w(i)] + .16, y = P[w(i)].y, ya = yaw(i); for (const o of [o0, o1]) { const q = at(i, o); con.box(q[0], y - .05, q[2], ya, .09, h + .32, .09, steel); } const c = at(i, (o0 + o1) / 2); con.box(c[0], y + h, c[2], ya, .10, .30, o1 - o0 + .1, dark); return { c, y: y + h, w: o1 - o0, ya, names2 }; };
  let start: ReturnType<typeof gantry> | null = null as ReturnType<typeof gantry> | null; const signs: { c: number[]; y: number; w: number; ya: number; row: number }[] = []; for (const [i, h, r] of [[0, .92, 0], [Math.round(N * .29), .84, 1], [Math.round(N * .62), .84, 3], [Math.round(N * .82), .84, 2]] as const) { let q = i; for (let t = 0; t < 40 && (over[w(q)] || lap.tunnel.has(w(q)) || Math.abs(bend[w(q)]) > .05); t++) q += 4; const e = gantry(q, h, true); if (i) signs.push({ ...e, row: r }); else start = e; }
  { const g = keep(new THREE.BufferGeometry()), v: number[] = [], n: number[] = [], e: number[] = [], ix: number[] = []; for (const s of signs) for (const f of [-1, 1]) { const c = Math.cos(s.ya), z = -Math.sin(s.ya), o = v.length / 3, ax = -Math.sin(s.ya) * -1, x0 = s.c[0] + c * f * .056, z0 = s.c[2] + z * f * .056, sx = -z * (s.w / 2 + .02), sz = c * (s.w / 2 + .02); void ax; v.push(x0 + sx * f, s.y + .27, z0 + sz * f, x0 - sx * f, s.y + .27, z0 - sz * f, x0 + sx * f, s.y + .03, z0 + sz * f, x0 - sx * f, s.y + .03, z0 - sz * f); for (let k = 0; k < 4; k++) n.push(c * f, 0, z * f); const wd = Math.min(1.24, s.w / 2); e.push(1.25 - wd, 0, 1, s.row, 1.25 + wd, 0, 1, s.row, 1.25 - wd, 1, 1, s.row, 1.25 + wd, 1, 1, s.row); ix.push(o, o + 1, o + 2, o + 2, o + 1, o + 3); }
    g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(n, 3)); g.setAttribute("aB", new THREE.Float32BufferAttribute(e, 4)); g.setIndex(ix); const m = new THREE.Mesh(g, BM); m.castShadow = true; out.push(m); }
  if (start) { // the title board faces the grid, with the five lights hung under it
    const e = start, c = Math.cos(e.ya), z = -Math.sin(e.ya), wd = e.w + .1, ht = Math.min(.40, wd * .16), g = keep(new THREE.PlaneGeometry(wd, ht)), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i)); const m = keep(patch(new THREE.MeshStandardMaterial({ map: gantryTexture(official, site, keep), roughness: .6 }), U, { key: "gantry", glow: "totalEmissiveRadiance+=diffuseColor.rgb*uNight*.35;" }));
    for (const f of [-1, 1]) { const q = new THREE.Mesh(g, m); q.position.set(e.c[0] + c * f * .062, e.y + .15, e.c[2] + z * f * .062); q.rotation.y = e.ya + (f > 0 ? Math.PI / 2 : -Math.PI / 2); q.castShadow = false; bare.push(q); }
    for (let k = -2; k <= 2; k++) { const x = e.c[0] - Math.sin(e.ya) * 0 + S[0].x * k * .15, y = e.c[2] + S[0].z * k * .15; con.box(x, e.y - .15, y, e.ya, .05, .15, .075, dark); for (const u of [.035, .085]) con.box(x - c * .028, e.y - .15 + u, y - z * .028, e.ya, .01, .032, .036, C("#5a1412")); }
  }
  // ---- marshal posts, tyre walls at the corners
  for (let i = 40; i < N; i += 74) for (const sd of [i % 148 < 74 ? 0 : 1]) { const d = edges.off[sd][i] + .28, q = at(i, (sd ? 1 : -1) * d); if (sv.solid(q[0], q[2]) || sv.wet(q[0], q[2]) || over[i]) continue; const y = yB(i, (sd ? 1 : -1) * d); con.box(q[0], y, q[2], yaw(i), .17, .22, .15, C("#d9782c")); con.box(q[0], y + .22, q[2], yaw(i), .24, .025, .22, white); }
  const tg = keep(new THREE.CylinderGeometry(.028, .028, .11, 7)), tyres: THREE.Matrix4[] = [], tint: THREE.Color[] = []; for (const t of edges.traps) for (let k = 6; k < t.depth.length - 6; k++) { if (t.depth[k] < Math.max(.75, Math.max(...t.depth) * .82)) continue; const i = w(t.a + k), g = t.side ? 1 : -1; for (const e of [0, .5]) for (const r of [0, 1]) { const q = at(i, 0), q1 = at(i + 1, 0), d = (edges.off[t.side][i] - .05 - r * .055) * g, x = mix(q[0], q1[0], e) + S[i].x * d, z = mix(q[2], q1[2], e) + S[i].z * d; tyres.push(new THREE.Matrix4().makeTranslation(x, p.ground(x, z) + .055, z)); tint.push(C((k >> 2) % 5 === 0 ? "#b9b7b0" : (k >> 2) % 5 === 2 ? "#a83329" : "#1d1e20")); } }
  if (tyres.length) { const im = new THREE.InstancedMesh(tg, keep(patch(new THREE.MeshStandardMaterial({ roughness: .9 }), U, { key: "tyre" })), tyres.length); tyres.forEach((m, i) => { im.setMatrixAt(i, m); im.setColorAt(i, tint[i]); }); im.castShadow = false; im.receiveShadow = true; bare.push(im); }

  // ---- light masts, and the pools they throw
  if (site.masts || mood.night > .5) {
    const ivory = C("#fff4e2").multiplyScalar(1), every = Math.round(4.6 / step), heads = new Pile(), pole = C("#6e7276");
    for (let i = Math.round(every / 2), n = 0; i < N; i += every, n++) { const c = at(i, 0); lamps.push({ x: c[0], z: c[2], r: street ? 4.6 : 7.2, color: ivory, power: (street ? .78 : .66) * mood.night }); if (lap.tunnel.has(w(i))) continue;
      const sd = n % 2 ? 1 : 0, g = sd ? 1 : -1, d = edges.off[sd][w(i)] + .22, q = at(i, g * d); if (sv.solid(q[0], q[2]) || sv.wet(q[0], q[2]) || over[w(i)]) continue; const y = yB(i, g * d), hh = 2.5, ya = yaw(i); con.box(q[0], y, q[2], ya, .055, hh, .055, pole); const h = at(i, g * (d - .16)); heads.box(h[0], y + hh - .02, h[2], ya, .50, .17, .10, C("#fff6e6"), [3, 0, 0, 0]); }
    for (let k = a; k < b; k += 24) { const c = at(k, lane(k)); lamps.push({ x: c[0], z: c[2], r: 2.6, color: ivory, power: .5 * mood.night }); }
    if (!heads.empty) { const m = heads.mesh(keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(1, .95, .85).multiplyScalar(mood.night > .5 ? 5 : 1.0) })), keep, "heads"); m.castShadow = false; bare.push(m); }
  }
  const solidM = keep(patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .7 }), U, { key: "kit", vertPars: "attribute vec4 aE; varying vec4 vE;", vert: "vE=aE;", pars: "varying vec4 vE;",
    color: "if(vE.x>.75&&vE.x<1.5&&abs(vWN.y)<.5){ float h_=fract((vW.y)*4.2), u_=fract((abs(vWN.x)>.7?vW.z:vW.x)*2.2); float g_=step(.32,h_)*step(h_,.80)*step(.08,u_); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.045,.055,.065),g_*.85); }", rough: "if(vE.x>1.5) roughnessFactor=.16;", glow: "if(vE.x>.2&&vE.x<.75) totalEmissiveRadiance+=diffuseColor.rgb*uNight*.7; if(vE.x>.75) totalEmissiveRadiance+=vec3(1.,.86,.64)*uNight*(vE.x>1.5?.55:.30*step(diffuseColor.r,.2));" }));
  if (!con.empty) out.push(con.mesh(solidM, keep)); if (!kit.empty) out.push(kit.mesh(solidM, keep));
  return { solid: out, bare, lamps, flag: uFlag, flagK: uFlagK };
}
