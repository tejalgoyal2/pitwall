// The place, as numbers: one file per circuit from pipeline/build_circuits.py
// (map from OpenStreetMap, height from terrain tiles and the cars themselves).
// Everything here turns that file into model units: x right, y up, z toward
// the viewer, about 84 units across the lap.
import * as THREE from "three";
import type { Site } from "./sites";

type Ring = number[];
export interface CircuitFile {
  v: 1; key: string; u: number; w?: number; look: number; rect: [number, number, number, number]; len: number;
  line: Ring; alt: number[]; pace: number[]; pit: { a: number; s: number; o: number[] };
  dem: { nx: number; nz: number; step: number; min: number; q: number; b: string };
  water: { y: number; r: Ring[] }[]; land: [string, Ring[]][]; road: [number, number, Ring][];
  bld: [number, number, number, number, number, number, ...Ring[]][]; stand: { a: Ring; b: Ring; h: number }[];
  tree: Ring; boat: number[]; mark: Record<string, [number, number, number, number]>; tunnel: number[]; /** old town walls */ wall?: Ring[];
}
export type V2 = [number, number];
export const rng = (s: number) => () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v)), mix = (a: number, b: number, t: number) => a + (b - a) * t, smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

const files = new Map<string, Promise<CircuitFile | null>>();
export const loadCircuit = (key: string) => { let p = files.get(key); if (!p) { p = fetch(`/data/circuits/${key}.json`).then((r) => (r.ok && /json/.test(r.headers.get("content-type") ?? "") ? r.json() : null)).catch(() => null); files.set(key, p); } return p; };

/** The lap, evenly sampled, with everything a strip or a car needs. */
export interface Lap {
  N: number; P: THREE.Vector3[]; /** along */ T: THREE.Vector3[]; /** sideways, to the right of travel */ S: THREE.Vector3[]; bend: Float32Array; /** racing line, sideways */ line: Float32Array;
  length: number; pit: { a: number; b: number; side: number; lane(k: number): number }; pace: number[]; tunnel: Set<number>;
  /** for each sample, whether the road is carried over another part of the lap */ over: Uint8Array;
}
export interface Place {
  file: CircuitFile; site: Site; lap: Lap; W: number; /** model units per metre */ m: number; /** the same for heights */ mv: number; /** and for buildings */ mb: number;
  rect: { x0: number; z0: number; x1: number; z1: number; w: number; h: number }; R: () => number;
  /** distance to the middle of the nearest road the cars use, pit lane included */ near(x: number, z: number): number;
  /** height of the finished ground */ ground(x: number, z: number): number; carved: { nx: number; nz: number; s: number; h: Float32Array; d: Float32Array };
  ring(r: Ring, q?: number): V2[]; sea: number | null;
}

const flat = (r: Ring, q: number, m: number): V2[] => { const o: V2[] = []; let x = 0, z = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; z += r[i + 1]; o.push([(x / q) * m, (z / q) * m]); } return o; };

function heights(f: CircuitFile) {
  const { nx, nz, min, q, b } = f.dem, s = atob(b), h = new Float32Array(nx * nz); let p = 0, row = 0;
  for (let j = 0; j < nz; j++) { let v = 0; for (let i = 0; i < nx; i++) { let z = 0, sh = 0, c: number; do { c = s.charCodeAt(p++); z |= (c & 127) << sh; sh += 7; } while (c > 127); const d = z & 1 ? -(z + 1) / 2 : z / 2; if (i === 0) { row += d; v = row; } else v += d; h[j * nx + i] = min + v * q; } }
  return h;
}

export function makePlace(f: CircuitFile, site: Site, seed: number): Place {
  const m = 1 / f.u, vy = site.relief ?? 1.35, mv = m * vy, mb = m * (site.tall ?? 1.2), W = f.w ?? 1.5, R = rng(seed);
  const [a0, b0, a1, b1] = f.rect, rect = { x0: a0 * m, z0: b0 * m, x1: a1 * m, z1: b1 * m, w: (a1 - a0) * m, h: (b1 - b0) * m };
  const dem = heights(f), { nx: dx, nz: dz, step } = f.dem, base = f.water.length ? Math.min(f.dem.min, ...f.water.map((w) => w.y)) : f.dem.min, st = step * m;
  const rawH = (x: number, z: number) => {
    const u = clamp((x - rect.x0) / st, 0, dx - 1.001), v = clamp((z - rect.z0) / st, 0, dz - 1.001), i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j, k = j * dx + i;
    return (((dem[k] * (1 - s) + dem[k + 1] * s) * (1 - t) + (dem[k + dx] * (1 - s) + dem[k + dx + 1] * s) * t) - base) * mv;
  };
  // ---- the lap
  const pts = flat(f.line, 40, m).map(([x, z], i) => new THREE.Vector3(x, (f.alt[i] / 20 - base) * mv, z)), curve = new THREE.CatmullRomCurve3(pts, true, "centripetal"); curve.arcLengthDivisions = 3000;
  const N = 1400, P = curve.getSpacedPoints(N).slice(0, N), length = curve.getLength(), w = (i: number) => ((i % N) + N) % N;
  const T = P.map((_, i) => P[w(i + 2)].clone().sub(P[w(i - 2)]).normalize()), S = T.map((t) => new THREE.Vector3(-t.z, 0, t.x).normalize());
  const raw = T.map((_, i) => { const a = T[w(i - 5)], b = T[w(i + 5)]; return Math.atan2(a.x * b.z - a.z * b.x, a.x * b.x + a.z * b.z); }), blur = (src: ArrayLike<number>, r: number) => { const o = new Float32Array(N); let s = 0; for (let i = -r; i <= r; i++) s += src[w(i)]; for (let i = 0; i < N; i++) { o[i] = s / (2 * r + 1); s += src[w(i + r + 1)] - src[w(i - r)]; } return o; };
  const bend = blur(blur(raw, 3), 3), wide = blur(blur(bend, 16), 12), tight = blur(bend, 5), line = new Float32Array(N);
  // out, in, out: the long average of the bend pushes wide, the bend itself pulls to the inside
  for (let i = 0; i < N; i++) line[i] = clamp(tight[i] * 5.2 - (wide[w(i + 34)] + wide[w(i - 34)]) * 2.6, -1, 1) * W * .3;
  const ln = blur(blur(line, 9), 9);
  const po = f.pit.o.map((v) => v / 100), k0 = Math.round((f.pit.a / pts.length) * N), k1 = Math.round(((f.pit.a + po.length - 1) / pts.length) * N);
  const lane = (k: number) => { const u = ((k - k0) / (k1 - k0)) * (po.length - 1); if (u <= 0 || u >= po.length - 1) return 0; const i = Math.floor(u); return mix(po[i], po[i + 1], u - i) * f.pit.s; };
  const over = new Uint8Array(N), tunnel = new Set<number>(); for (const t of f.tunnel) { const c = Math.round((t / pts.length) * N); for (let q = -8; q <= 8; q++) tunnel.add(w(c + q)); }
  for (let i = 0; i < N; i += 2) for (let j = i + 60; j < N; j += 2) { if (i + N - j < 60) continue; const d = (P[i].x - P[j].x) ** 2 + (P[i].z - P[j].z) ** 2; if (d < W * W * .3) { const a = P[i].y > P[j].y ? i : j; for (let q = -16; q <= 16; q++) over[w(a + q)] = 1; } }
  const lap: Lap = { N, P, T, S, bend, line: ln, length, pit: { a: k0, b: k1, side: f.pit.s, lane }, pace: f.pace.map((v) => v / 10000), tunnel, over };
  // ---- the ground: the land, cut and filled to meet the road
  const cs = Math.max(rect.w, rect.h) / 400, nx = Math.ceil(rect.w / cs) + 1, nz = Math.ceil(rect.h / cs) + 1, h = new Float32Array(nx * nz), d = new Float32Array(nx * nz).fill(99), hy = new Float32Array(nx * nz), ws = new Float32Array(nx * nz);
  const reach = 6, stamp = (x: number, y: number, z: number, half: number, low: boolean) => {
    const i0 = Math.max(0, Math.ceil((x - reach - rect.x0) / cs)), i1 = Math.min(nx - 1, Math.floor((x + reach - rect.x0) / cs)), j0 = Math.max(0, Math.ceil((z - reach - rect.z0) / cs)), j1 = Math.min(nz - 1, Math.floor((z + reach - rect.z0) / cs));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const q = Math.hypot(rect.x0 + i * cs - x, rect.z0 + j * cs - z) - half; if (q > reach) continue; const k = j * nx + i; if (q < d[k]) d[k] = q; if (low) continue; const g = 1 / (Math.max(q, 0) + .12) ** 4; hy[k] += y * g; ws[k] += g; }
  };
  for (let i = 0; i < N; i++) stamp(P[i].x, P[i].y, P[i].z, W / 2, !!over[i]);
  for (let k = k0; k <= k1; k++) { const i = w(k), l = lane(k); if (Math.abs(l) > .2) stamp(P[i].x + S[i].x * l, P[i].y, P[i].z + S[i].z * l, .45, false); }
  const shoulder = site.shoulder ?? .55, slope = site.slope ?? 4.2;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i, r = rawH(rect.x0 + i * cs, rect.z0 + j * cs); h[k] = ws[k] ? mix(hy[k] / ws[k] - .035, r, smooth(shoulder, shoulder + slope, d[k])) : r; }
  const bi = (a: Float32Array, x: number, z: number) => { const u = clamp((x - rect.x0) / cs, 0, nx - 1.001), v = clamp((z - rect.z0) / cs, 0, nz - 1.001), i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j, k = j * nx + i; return (a[k] * (1 - s) + a[k + 1] * s) * (1 - t) + (a[k + nx] * (1 - s) + a[k + nx + 1] * s) * t; };
  return { file: f, site, lap, W, m, mv, mb, rect, R, near: (x, z) => bi(d, x, z) + W / 2, ground: (x, z) => bi(h, x, z), carved: { nx, nz, s: cs, h, d }, ring: (r, q = 4) => flat(r, q, m), sea: f.water.length ? (f.water[0].y - base) * mv : null };
}
/** Height in the model of a level given in metres above the sea. */
export const level = (p: Place, y: number) => (y - (p.file.water.length ? Math.min(p.file.dem.min, ...p.file.water.map((w) => w.y)) : p.file.dem.min)) * p.mv;

/** A circuit we have no map for still gets a lap, a gentle landscape and a pit lane. */
export function invent(track: V2[], seed: number): CircuitFile {
  const R = rng(seed), xs = track.map((p) => p[0]), ys = track.map((p) => p[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2, tall = Math.max(...ys) - Math.min(...ys) > Math.max(...xs) - Math.min(...xs);
  const s = 2.1, pts = track.map(([x, y]) => (tall ? [(y - cy) * s, -(x - cx) * s] : [(x - cx) * s, (y - cy) * s]) as V2), hw = Math.max(...pts.map((p) => Math.abs(p[0]))) + 260, hh = Math.max(...pts.map((p) => Math.abs(p[1]))) + 220;
  const t0 = [pts[3][0] - pts[0][0], pts[3][1] - pts[0][1]]; while (pts.length > 60) { const q = pts[pts.length - 1]; if ((pts[0][0] - q[0]) * t0[0] + (pts[0][1] - q[1]) * t0[1] < 0) pts.pop(); else break; }
  const line: number[] = []; let px = 0, py = 0; for (const [x, y] of pts) { const a = Math.round(x * 40), b = Math.round(y * 40); line.push(a - px, b - py); px = a; py = b; }
  const step = 24, nx = Math.ceil((hw * 2) / step) + 2, nz = Math.ceil((hh * 2) / step) + 2, f = [0, 1, 2, 3].map(() => [R() * .006 + .0015, R() * .006 + .0015, R() * 6, 2 + R() * 4]), H = (x: number, y: number) => f.reduce((a, [p, q, r, k]) => a + Math.sin(x * p + y * q + r) * k, 14);
  let bin = "", rowH = 0; for (let j = 0; j < nz; j++) { let v = 0; for (let i = 0; i < nx; i++) { const h = Math.max(0, Math.round(H(-hw + i * step, -hh + j * step) / .2)), d = i ? h - v : h - rowH; if (!i) rowH = h; v = h; let z = d >= 0 ? d * 2 : -d * 2 - 1; while (z > 127) { bin += String.fromCharCode((z & 127) | 128); z >>= 7; } bin += String.fromCharCode(z); } }
  const n = pts.length, a = -Math.round(n * .05), o = Array.from({ length: Math.round(n * .1) }, (_, i, ) => Math.round(165 * smooth(0, 5, i) * smooth(0, 5, Math.round(n * .1) - 1 - i)));
  // no map for this one: countryside with woods, fields, a road each side, villages and a stand on the straight
  const enc = (q: V2[], k: number) => { let u = 0, w = 0; return q.flatMap(([x, y]) => { const c = Math.round(x * k), d = Math.round(y * k), e = [c - u, d - w]; u = c; w = d; return e; }); }, away = (x: number, y: number) => Math.min(...pts.map(([a, b]) => Math.hypot(a - x, b - y))), inn = (x: number, y: number): V2 => [clamp(x, -hw + 2, hw - 2), clamp(y, -hh + 2, hh - 2)];
  const blob = (x: number, y: number, r: number, m = 18): V2[] => { const k = R() * 6, l = R() * 6; return Array.from({ length: m }, (_, i) => { const t = (i / m) * 6.283, d = r * (1 + .28 * Math.sin(t * 2 + k) + .16 * Math.sin(t * 3 + l)); return inn(x + Math.cos(t) * d * 1.3, y + Math.sin(t) * d); }); }, spot = (): V2 => [(R() * 2 - 1) * hw, (R() * 2 - 1) * hh], land: CircuitFile["land"] = [], bld: CircuitFile["bld"] = [];
  for (let i = 0; i < 9; i++) { const [x, y] = spot(), g = R() * .5 - .25, w = 150 + R() * 190, h = 110 + R() * 130, c = Math.cos(g), q = Math.sin(g); land.push(["farm", [enc([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => inn(x + (a * w * c - b * h * q) / 1.4, y + (a * w * q + b * h * c) / 1.4)), 4)]]); }
  for (let i = 0; i < 15; i++) { const [x, y] = spot(); land.push(["wood", [enc(blob(x, y, 70 + R() * 130), 4)]]); }
  const road = [-1, 1].map((sd) => { const k = R() * 6; return [1, 18, enc(Array.from({ length: 40 }, (_, i) => [-hw + (i / 39) * hw * 2, sd * (hh - 85) + Math.sin(i * .16 + k) * 34] as V2), 2)]; }) as unknown as CircuitFile["road"];
  for (let v = 0; v < 4; v++) { let q = spot(); for (let t = 0; t < 40 && (away(...q) < 190 || Math.abs(q[1]) > hh - 150); t++) q = spot(); if (away(...q) < 190) continue; for (let i = 0; i < 22; i++) { const x = q[0] + (Math.floor(i % 6) - 2.5) * 30 + R() * 9, y = q[1] + (Math.floor(i / 6) - 1.5) * 38 + R() * 9, g = R() * .4, w = 7 + R() * 5, h = 5 + R() * 3, c = Math.cos(g), s2 = Math.sin(g); if (away(x, y) < 90) continue; bld.push([0, 0, Math.round((5 + R() * 5) * 5), 0, 0, -1, enc([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [x + a * w * c - b * h * s2, y + a * w * s2 + b * h * c]), 4)] as unknown as CircuitFile["bld"][number]); } }
  const near = Array.from({ length: 13 }, (_, i) => { const k = (Math.round(n * (-.035 + i * .005)) + n) % n, [x0, y0] = pts[(k + n - 2) % n], [x1, y1] = pts[(k + 2) % n], l = Math.hypot(x1 - x0, y1 - y0) || 1; return { x: pts[k][0], y: pts[k][1], nx: -(y1 - y0) / l, ny: (x1 - x0) / l }; }), row = (d: number) => enc(near.map((q) => [q.x - q.nx * d, q.y - q.ny * d] as V2), 4), stand = [{ a: row(27), b: row(50), h: 15 }];
  return { v: 1, key: "", u: (hw * 2 - 520) / 84, look: 0, rect: [-hw, -hh, hw, hh], len: 0, line, alt: pts.map(([x, y]) => Math.round(H(x, y) * 20)), pace: Array.from({ length: 129 }, (_, i) => Math.round((i / 128) * 10000)), pit: { a, s: 1, o }, dem: { nx, nz, step, min: 0, q: .2, b: btoa(bin) }, water: [], land, road, bld, stand, tree: [], boat: [], mark: {}, tunnel: [] };
}
