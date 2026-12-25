// Who does what in a stop, and when. Everything is a function of p, the progress
// of the stop: below 0 they wait, 0..1 is pitStop() in room.ts, above 1 they step
// clear. Places are in the car's own metres: +x forwards, z = 0 the centre line.
import * as THREE from "three";
import type { Foot, Hand, Pose } from "./rig";

type T3 = [number, number, number];
export interface Spot { x: number; z: number; yaw: number }
export interface Shape { spot: Spot; pose: Pose }
export type Tool = "gun" | "jackF" | "jackR" | "tablet" | "extinguisher" | "flag" | "tyre" | "adjuster" | "none";
/** what a role does at progress p; t is seconds, for the small restless things */
export type Role = (p: number, t: number) => Shape;

export const ease = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const seg = (p: number, a: number, b: number) => ease((p - a) / (b - a)), lerp = (a: number, b: number, k: number) => a + (b - a) * k, mix3 = (a: T3, b: T3, k: number): T3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
const turn = (a: number, b: number, k: number) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * k; };
/** car space to the figure's own space, and directions */
export const into = (s: Spot, p: T3): T3 => { const c = Math.cos(s.yaw), n = Math.sin(s.yaw), x = p[0] - s.x, z = p[2] - s.z; return [x * c - z * n, p[1], x * n + z * c]; };
const intoD = (s: Spot, d: T3): T3 => into({ ...s, x: 0, z: 0 }, d);
const face = (x: number, z: number, tx: number, tz: number): Spot => ({ x, z, yaw: Math.atan2(tx - x, tz - z) });

const foot = (x: number, z: number, yaw = 0, heel = 0, knee: T3 = [x > 0 ? .12 : -.12, .1, 1]): Foot => ({ at: [x, 0, z], yaw, heel, knee });
const hand = (at: T3, dir: T3, palm: T3, grip: number, elbow: T3): Hand => ({ at, dir, palm, grip, elbow });
const hang = (g: number, fwd = .04, out = .30, y = .80, grip = .42): Hand => hand([g * out, y, fwd], [g * -.05, -1, .16], [-g, -.1, .12], grip, [g * .35, 0, -1]);
export const REST: Pose = { hip: [0, .955, 0], hips: [0, 0, 0], chest: [0, .03, 0], head: [0, .03, 0], L: hang(1), R: hang(-1), l: foot(.125, .10, .16), r: foot(-.125, .08, -.16) };
const pose = (o: Partial<Pose>): Pose => ({ ...REST, ...o });
/** turn the head to look at a point in figure space */
function look(p: Pose, at: T3, k = 1): Pose {
  const pitch = p.hips[1] + p.chest[1], yaw = p.hips[0] + p.chest[0], e: T3 = [p.hip[0] + Math.sin(yaw) * Math.sin(pitch) * .62, p.hip[1] + Math.cos(pitch) * .64, p.hip[2] + Math.cos(yaw) * Math.sin(pitch) * .62], d = [at[0] - e[0], at[1] - e[1], at[2] - e[2]], w = Math.hypot(d[0], d[2]);
  const c = (v: number, m: number) => Math.max(-m, Math.min(m, v)); return { ...p, head: [c(turn(0, Math.atan2(d[0], d[2]) - yaw, 1), 1.05) * k + p.head[0] * (1 - k), c(-Math.atan2(d[1], w) - pitch, .75) * k + p.head[1] * (1 - k), p.head[2]] };
}
/** Walk from a to b between progress t0 and t1: one foot, then the other, each planted while the other moves. */
function walk(p: number, t0: number, t1: number, a: Spot, b: Spot, q: Pose): Shape {
  const k = (p - t0) / (t1 - t0); if (k <= 0) return { spot: a, pose: q }; if (k >= 1) return { spot: b, pose: q };
  const e = ease(k), s: Spot = { x: lerp(a.x, b.x, e), z: lerp(a.z, b.z, e), yaw: turn(a.yaw, b.yaw, e) }, out = (S: Spot, f: T3): T3 => { const c = Math.cos(S.yaw), n = Math.sin(S.yaw); return [S.x + f[0] * c + f[2] * n, f[1], S.z - f[0] * n + f[2] * c]; };
  const step = (f: Foot, u: number, v: number): Foot => { const j = ease((k - u) / (v - u)), at = into(s, mix3(out(a, f.at), out(b, f.at), j)); at[1] += .09 * Math.sin(Math.PI * j); return { ...f, at, yaw: f.yaw + turn(a.yaw, b.yaw, j) - s.yaw, heel: f.heel + .5 * Math.sin(Math.PI * j) }; };
  return { spot: s, pose: { ...q, hip: [q.hip[0], q.hip[1] - .02 * Math.sin(Math.PI * k), q.hip[2]], l: step(q.l, 0, .6), r: step(q.r, .4, 1) } };
}

// ------------------------------------------------------------ the wheels, and how they travel
export interface Hub { x: number; y: number; z: number; /** +1 on the car's right */ s: number; front: boolean }
export const HUBS: Hub[] = [{ x: 1.7, y: .352, z: -.808, s: -1, front: true }, { x: 1.7, y: .352, z: .808, s: 1, front: true }, { x: -1.7, y: .356, z: -.76, s: -1, front: false }, { x: -1.7, y: .356, z: .76, s: 1, front: false }];
/** the end of the car this wheel is at */ const end = (h: Hub) => (h.front ? 1 : -1), lag = (h: Hub) => (h.front ? 0 : .012) + (h.s > 0 ? .006 : 0);
export const oldWheel = (h: Hub, p: number): T3 => {
  p -= lag(h); const out = seg(p, .115, .20), go = seg(p, .18, .42), low = seg(p, .30, .46), d = end(h);
  return [h.x + d * .84 * go, h.y + .10 * Math.sin(Math.PI * go) * (1 - low) + .008 * low, h.z + h.s * (.24 * out + .62 * go)];
};
export const newWheel = (h: Hub, p: number): T3 => {
  p -= lag(h); const come = seg(p, .36, .56), on = seg(p, .56, .68), d = end(h);
  return [h.x - d * .74 * (1 - come), h.y + .11 * (1 - come) + .02 * Math.sin(Math.PI * come), h.z + h.s * (.24 * (1 - on) + .34 * (1 - come))];
};
/** Nose and tail of the car being worked on, and the front flap the drivers reach. */
const SHAPE = { nose: 2.76, tail: -2.39, flap: 2.42, /** top of the sidepod under a hand, by place along the car */ flank: (_x: number) => .60 };
const FLANK = new Map<string, (x: number) => number>(); // looking down on 150 000 triangles is slow, so once per shape of car
/** Measure a car before building its crew: longer noses move the jack, the wing men and the marks. */
export function fitCar(car: { body: THREE.Object3D; wheels: { home: THREE.Vector3 }[] }) {
  const b = new THREE.Box3(), q = new THREE.Box3(), m = new THREE.Matrix4(), inv = new THREE.Matrix4(); car.body.updateWorldMatrix(true, true); inv.copy(car.body.matrixWorld).invert();
  car.body.traverse((o) => { const g = (o as THREE.Mesh).geometry; if (!g) return; if (!g.boundingBox) g.computeBoundingBox(); b.union(q.copy(g.boundingBox!).applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld))); });
  const key = `${b.max.x.toFixed(3)} ${b.min.x.toFixed(3)}`; let flank = FLANK.get(key);
  if (!flank) {
    const ray = new THREE.Raycaster(), from = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0).transformDirection(car.body.matrixWorld), tops = [-.24, .24].map((x) => { ray.set(from.set(x, 1.4, .60).applyMatrix4(car.body.matrixWorld), down); const h = ray.intersectObject(car.body, true)[0]; return h ? 1.4 - h.distance : .60; });
    flank = tops.every((y) => y > .3 && y < .85) ? (x) => lerp(tops[0], tops[1], (x + .24) / .48) : () => .60; FLANK.set(key, flank); }
  SHAPE.flank = flank;
  if (!b.isEmpty()) { SHAPE.nose = b.max.x; SHAPE.tail = b.min.x; SHAPE.flap = 2.42 + (b.max.x - 2.76) * .25; } JACK.F.x = SHAPE.nose + .08; JACK.R.x = SHAPE.tail - .27; car.wheels.forEach((w, i) => { const h = HUBS[i]; h.x = w.home.x; h.y = w.home.y; h.z = w.home.z; });
}
/** both hands on the tread of a wheel held flat towards its axle; near and far are angles on the rim */
function hold(s: Spot, c: T3, side: number, near: number, far: number, reach: number, r = .372): [Hand, Hand] {
  const mk = (a: number): Hand => { const rad: T3 = [Math.cos(a), Math.sin(a), 0], at: T3 = [c[0] + rad[0] * (r + reach), c[1] + rad[1] * (r + reach), c[2] + side * .06]; return hand(into(s, at), intoD(s, [-rad[0] * .15, -rad[1] * .15, -side]), intoD(s, [-rad[0], -rad[1], 0]), .30, [0, -.6, -.5]); };
  const a = mk(near), b = mk(far), [l, q] = a.at[0] > b.at[0] ? [a, b] : [b, a]; l.elbow = [.9, -.45, -.3]; q.elbow = [-.9, -.45, -.3]; return [l, q];
}

// ------------------------------------------------------------ the gun: its tip in car space, and how far it is off the nut
export const NUT = .150;
export const gunBack = (h: Hub, p: number) => { p -= lag(h); return p < .045 ? lerp(.17, 0, seg(p, .0, .028)) : p < .5 ? .40 * seg(p, .10, .155) : p < .86 ? .40 * (1 - seg(p, .655, .715)) : .30 * seg(p, .83, .89); };
export const gunRuns = (h: Hub, p: number) => { p -= lag(h); return (p > .028 && p < .10) || (p > .715 && p < .825); };
export function gunner(h: Hub, left = false): Role {
  const S: Spot = { x: h.x + end(h) * .02, z: h.z + h.s * 1.03, yaw: h.s > 0 ? Math.PI : 0 }, g = left ? -1 : 1;
  return (p, t) => {
    const q = p - lag(h), b = gunBack(h, p), out = b / .40, sig = seg(q, .86, .92) * (1 - seg(q, 1.25, 1.55)), buzz = gunRuns(h, p) ? .0022 * Math.sin(t * 210) : 0, tip: T3 = [0, h.y + .03 * out + buzz, 1.03 - NUT - b], lean = .52 - .26 * out - .10 * sig, rear: T3 = [-.010 * g, tip[1] - .082, tip[2] - .352], fore: T3 = [.045 * g, tip[1] + .035, tip[2] - .145];
    let A = hand(rear, [.10 * g, .30, 1], [g, 0, -.05], .95, [-g * .75, -.7, -.35]), B = hand(fore, [-.72 * g, .15, .75], [-.35 * g, -1, -.1], .72, [g * .95, -.55, -.1]);
    if (sig > 0) B = mixHand(B, hand([.33 * g, 1.42, .20], [.08 * g, 1, .05], [0, -.05, 1], .02, [g * .9, -.3, .1]), sig);
    const o: Pose = { hip: [-.03 * g, .435 + .02 * out, .02 - .06 * out], hips: [0, lean * .55, 0], chest: [.06 * g * (1 - sig), lean * .62, 0], head: [0, 0, 0], L: g > 0 ? B : A, R: g > 0 ? A : B, l: g > 0 ? foot(.235, .34, .18, 0, [.5, .5, 1]) : foot(.13, -.40, .10, 1.22, [.10, -1, .7]), r: g > 0 ? foot(-.13, -.40, -.10, 1.22, [-.10, -1, .7]) : foot(-.235, .34, -.18, 0, [-.5, .5, 1]) };
    return { spot: S, pose: look(o, sig > .5 ? [.3, .9, 2] : [0, h.y, 1.0]) };
  };
}
const mixHand = (a: Hand, b: Hand, k: number): Hand => ({ at: mix3(a.at, b.at, k), dir: mix3(a.dir, b.dir, k), palm: mix3(a.palm, b.palm, k), grip: lerp(a.grip, b.grip, k), elbow: mix3(a.elbow, b.elbow, k) });

const bent = (low: number, lean: number, wide = .20): Partial<Pose> => ({ hip: [0, .955 - low, -.10 - lean * .22], hips: [0, lean * .55, 0], chest: [0, lean * .55, 0], l: foot(wide, .16, .30, 0, [.35, .2, 1]), r: foot(-wide, .02, -.30, 0, [-.35, .2, 1]) });
/** takes the old wheel off and gets it out of the way */
export function wheelOff(h: Hub): Role {
  const d = end(h), A = face(h.x + d * .74, h.z + h.s * .74, h.x + d * .08, h.z + h.s * .12), B = face(h.x + d * 1.14, h.z + h.s * 1.44, h.x + d * .80, h.z + h.s * .84);
  return (p) => {
    const q = p - lag(h), c = oldWheel(h, p), grab = seg(q, .02, .09), low = lerp(.20, .30, seg(q, .30, .46)) - .12 * seg(q, .98, 1.3), st = walk(q, .17, .44, A, B, pose(bent(low, .72 - .16 * seg(q, .13, .2) + .10 * seg(q, .3, .45))));
    const near = d > 0 ? -.10 : Math.PI + .10, far = d > 0 ? 1.95 : Math.PI - 1.95, [L, R] = hold(st.spot, c, h.s, near, far, .09 * (1 - grab)); return { spot: st.spot, pose: look({ ...st.pose, L, R }, into(st.spot, c)) };
  };
}
/** holds the new wheel and puts it on */
export function wheelOn(h: Hub): Role {
  const d = -end(h), A = face(h.x + d * 1.16, h.z + h.s * 1.02, h.x + d * .62, h.z + h.s * .56), B = face(h.x + d * .72, h.z + h.s * .76, h.x + d * .06, h.z + h.s * .16);
  return (p) => {
    const q = p - lag(h), c = newWheel(h, p), let_ = seg(q, .69, .75), st = walk(q, .36, .56, A, B, pose(bent(.16 + .06 * seg(q, .4, .55) - .10 * seg(q, .8, 1.), .52 + .26 * seg(q, .40, .6) - .50 * seg(q, .72, .85)))), back = walk(q, 1.02, 1.4, st.spot, A, st.pose), S = q > 1.02 ? back : st;
    const near = d > 0 ? -.15 : Math.PI + .15, far = d > 0 ? 1.95 : Math.PI - 1.95; let [L, R] = hold(S.spot, c, h.s, near, far, .06 * let_);
    if (q > .72) { const u = seg(q, .74, .88), v = seg(q, 1.0, 1.3), upL = hand(mix3([.40, 1.52, .22], hang(1).at, v), mix3([.1, 1, .1], hang(1).dir, v), mix3([0, 0, 1], hang(1).palm, v), .05 + .3 * v, [.9, -.2, -.2]), upR = hand(mix3([-.40, 1.50, .22], hang(-1).at, v), mix3([-.1, 1, .1], hang(-1).dir, v), mix3([0, 0, 1], hang(-1).palm, v), .05 + .3 * v, [-.9, -.2, -.2]); L = mixHand(L, upL, u); R = mixHand(R, upR, u); }
    return { spot: S.spot, pose: look({ ...S.pose, L, R }, into(S.spot, c)) };
  };
}

// ------------------------------------------------------------ jacks
export const jackUp = (p: number) => seg(p, .0, .075) - seg(p, .875, .925);
/** handle bar in car space, for a jack at the nose (+1) or the tail (-1) */
export const JACK = { F: { x: 2.84, y: .115, l: .86, d: 1 }, R: { x: -2.66, y: .115, l: .86, d: -1 } };
export const jackAngle = (p: number) => lerp(.98, .56, jackUp(p));
export function jack(k: "F" | "R"): Role {
  const J = JACK[k], d = J.d;
  return (p) => {
    const u = jackUp(p), a = jackAngle(p), hx = J.x + d * Math.cos(a) * J.l, hy = J.y + Math.sin(a) * J.l, S: Spot = { x: J.x + d * lerp(1.0, 1.10, u), z: d * .05, yaw: d > 0 ? -Math.PI / 2 : Math.PI / 2 }, bar = (g: number): Hand => hand(into(S, [hx, hy + .012, S.z + g * .17 * -1 * (d > 0 ? 1 : -1) * -1]), [g * -.10, -.25, 1], [0, -1, -.25], .92, [g * .9, -.1, -.6]);
    const o = pose({ ...bent(.10 + .18 * u, .52 + .32 * u, .19), l: foot(.17, .26, .12, 0, [.25, .2, 1]), r: foot(-.20, -.26, -.25, .32, [-.25, .2, 1]) }); const L = bar(1), R = bar(-1); L.at[0] = .17; R.at[0] = -.17;
    return { spot: S, pose: look({ ...o, L, R }, into(S, [J.x - d * .9, .5, 0])) };
  };
}
/** steadies the car while it is up */
export function steady(s: number, x = .02): Role {
  const S: Spot = { x, z: s * 1.30, yaw: s > 0 ? Math.PI : 0 }, B: Spot = { ...S, z: s * 1.75 };
  return (p) => {
    const on = seg(p, -.02, .06) * (1 - seg(p, .92, .99)), lift = .085 * jackUp(p), st = walk(p, 1.0, 1.35, S, B, pose(bent(.06 + .09 * on, .34 + .42 * on, .17))), flat = (g: number): Hand => hand(into(st.spot, [x + (s > 0 ? -g : g) * .24, SHAPE.flank(x + (s > 0 ? -g : g) * .24) + .034 + lift + .16 * (1 - on), s * (.60 + .14 * (1 - on))]), [g * -.12, -.22, 1], [0, -1, -.22], .06, [g * .9, .1, -.4]), free = 1 - seg(p, 1.0, 1.3);
    return { spot: st.spot, pose: look({ ...st.pose, L: mixHand(hang(1, .16), flat(1), free), R: mixHand(hang(-1, .16), flat(-1), free) }, into(st.spot, [x + .9, .4, s * .5])) };
  };
}
/** the flap driver's tip in car space, and its turn */
export const flap = (s: number, p: number, t: number): { at: T3; turn: number; on: number } => { const on = seg(p, .02, .10) * (1 - seg(p, .52, .62)); return { at: [SHAPE.flap, .235 + .16 * (1 - on), s * .60], turn: s * (.6 + on * .5 * Math.sin(t * 9)), on }; };
/** front wing: a turn of flap on each side */
export function wing(s: number): Role {
  const S = face(SHAPE.flap + .60, s * 1.10, SHAPE.flap, s * .60), k = s > 0 ? 1 : -1;
  return (p, t) => {
    const { at, on } = flap(s, p, t), tw = on * .12 * Math.sin(t * 9), tip = into(S, at), grab = into(S, [at[0], at[1] + .212, at[2]]);
    const A = hand(grab, [-.95 * k + tw, -.10, .30], [.15 * k, .05, 1], .92, [k * .9, -.1, -.5]), B = hand([-.17 * k, .30 + .16 * (1 - on), .60 - .12 * (1 - on)], [.1 * k, -.35, 1], [0, -1, -.3], .14, [-k, -.2, -.3]);
    const o: Pose = { ...REST, hip: [0, .43, -.02], hips: [0, .36, 0], chest: [-.12 * k, .30 - .15 * (1 - on), 0], L: k > 0 ? A : B, R: k > 0 ? B : A, l: k > 0 ? foot(.13, -.40, .1, 1.22, [.1, -1, .7]) : foot(.23, .33, .2, 0, [.5, .5, 1]), r: k > 0 ? foot(-.23, .33, -.2, 0, [-.5, .5, 1]) : foot(-.13, -.40, -.1, 1.22, [-.1, -1, .7]) };
    return { spot: S, pose: look(o, [tip[0], .2, tip[2]]) };
  };
}
/** watches the lane and holds the car with a raised hand */
export function chief(x = SHAPE.nose + 1.05, z = 2.75): Role {
  const S = face(x, z, -.4, -.3);
  return (p, t) => { const go = seg(p, .95, 1.0), wave = Math.sin(t * 5) * .03 * go, up = hand(mix3([-.27, 1.93, .16], [-.62, 1.35, .30], go), mix3([-.04, 1, .08], [-.9, .25, .35], go), [0, -.05, 1], .02, [-.9, .1, -.1]); const o = pose({ hip: [.02, .945, 0], hips: [.0, .02, .02], chest: [.05, .02, -.05], R: { ...up, at: [up.at[0], up.at[1] + wave, up.at[2]] }, L: hand([.20, 1.12, .30], [-.55, .25, .8], [-.55, .2, -.8], .80, [.6, -1, -.2]), l: foot(.17, .16, .25), r: foot(-.16, -.04, -.3) }); return { spot: S, pose: look(o, into(S, [-1, .7, 0])) }; };
}
/** arms folded, watching */
export function folded(x: number, z: number, tx = 0, tz = 0): Role {
  const S = face(x, z, tx, tz);
  return () => ({ spot: S, pose: look(pose({ hip: [-.03, .945, 0], hips: [0, -.03, -.03], chest: [0, .06, .03], L: hand([-.105, 1.155, .215], [-1, .16, -.10], [-.1, -.15, -1], .35, [.8, -1, .1]), R: hand([.115, 1.215, .235], [1, .10, -.05], [0, .1, -1], .22, [-.8, -1, .1]), l: foot(.17, .14, .22), r: foot(-.14, .02, -.30) }), into(S, [tx, .6, tz]), .8) });
}
/** hands on hips */
export function hips(x: number, z: number, tx = 0, tz = 0): Role {
  const S = face(x, z, tx, tz);
  return () => ({ spot: S, pose: look(pose({ hip: [.035, .94, 0], hips: [.05, 0, .045], chest: [-.05, .0, -.05], L: hand([.215, 1.035, .055], [-.55, -.45, .55], [-.75, .1, -.55], .30, [1, .05, -.55]), R: hand([-.185, 1.03, .045], [.55, -.45, .55], [.75, .1, -.55], .30, [-1, .05, -.55]), l: foot(.11, .06, .10), r: foot(-.20, .14, -.38, 0, [-.3, .1, 1]) }), into(S, [tx, .6, tz]), .9) });
}
/** a fire extinguisher in one hand, the hose in the other */
export function fire(x: number, z: number, tx = 0, tz = 0): Role {
  const S = face(x, z, tx, tz);
  return () => ({ spot: S, pose: look(pose({ hip: [0, .935, 0], hips: [-.1, .05, -.03], chest: [-.05, .10, .06], R: hand([-.30, .74, .06], [0, -.35, 1], [1, -.2, -.1], .95, [-.4, 0, -1]), L: hand([.02, .98, .32], [-.6, -.3, .7], [-.5, -.2, -.8], .85, [.8, -.8, -.1]), l: foot(.19, .22, .18), r: foot(-.17, -.10, -.32) }), into(S, [tx, .5, tz])) });
}
/** a spare tyre stood upright, one hand resting on it */
export function minder(x: number, z: number, tx = 0, tz = 0): Role {
  const S = face(x, z, tx, tz);
  return () => ({ spot: S, pose: look(pose({ hip: [.03, .93, -.02], hips: [0, .10, .05], chest: [.1, .10, -.02], L: hand([.36, .755, .20], [.1, -.10, 1], [0, -1, -.1], .18, [.7, .2, -.8]), R: hang(-1, .06), l: foot(.12, .06, .12), r: foot(-.17, .14, -.3) }), into(S, [tx, .5, tz])) });
}
/** a tablet held in both hands */
export function reader(x: number, z: number, tx = 0, tz = 0): Role {
  const S = face(x, z, tx, tz);
  return (_, t) => ({ spot: S, pose: look(pose({ hip: [0, .95, 0], chest: [0, .06, 0], L: hand([.125, 1.14, .30], [-.25, .35, 1], [-.75, .5, -.2], .55, [.6, -1, -.2]), R: hand([-.075 + .02 * Math.sin(t * 1.7), 1.20, .335], [.3, -.1, 1], [.1, -1, .1], .35, [-.7, -1, -.1]) }), [0, 1.16, .36], .85) });
}
/** a marshal with a flag, waving it across the body */
export function marshal(x: number, z: number, tx = 0, tz = 0, wave = 1): Role {
  const S = face(x, z, tx, tz);
  return (_, t) => { const a = Math.sin(t * 4.2) * wave, b = Math.cos(t * 4.2) * wave; return { spot: S, pose: look(pose({ hip: [0, .945, 0], hips: [a * .06, .03, 0], chest: [a * .22, .06, a * -.06], R: hand([-.02 - a * .24, 1.30 + .05 * b, .46], [.25 - a * .5, .35, .9], [.7, -.1, -.3], .97, [-.8, -.8, 0]), L: hang(1, .10), l: foot(.19, .18, .2), r: foot(-.17, -.06, -.3) }), into(S, [tx, 1, tz])) }; };
}
/** seated at the pit wall, leaning on the desk */
export function seated(x: number, z: number, yaw: number, y = .62): Role {
  const S: Spot = { x, z, yaw };
  return (_, t) => ({ spot: S, pose: look(pose({ hip: [0, y, 0], hips: [0, .05, 0], chest: [0, .20, 0], L: hand([.17, .98, .44], [-.25, -.05, 1], [-.1, -1, 0], .22, [.8, -.7, 0]), R: hand([-.16, .98 + .006 * Math.sin(t * 3), .43], [.25, -.05, 1], [.1, -1, 0], .28, [-.8, -.7, 0]), l: { ...foot(.13, .52, .05, 0, [.1, .6, 1]), at: [.13, .16, .50] }, r: { ...foot(-.13, .50, -.05, 0, [-.1, .6, 1]), at: [-.13, .16, .48] } }), [.10 * Math.sin(t * .21), 1.12, .9]) });
}
/** a small life of its own: breath, weight shifting from foot to foot, a glance */
export function alive(q: Pose, t: number, seed: number, k = 1): Pose {
  const n = (f: number, o: number) => Math.sin(t * f + seed * o) * .6 + Math.sin(t * f * 1.73 + seed * o * 2.3) * .4, br = Math.sin(t * 1.55 + seed) * k;
  return { ...q, hip: [q.hip[0] + .008 * n(.42, 3.1) * k, q.hip[1] - .003 + .002 * br, q.hip[2] + .006 * n(.37, 5.3) * k], hips: [q.hips[0] + .02 * n(.31, 1.7) * k, q.hips[1], q.hips[2] + .012 * n(.42, 3.1) * k], chest: [q.chest[0] + .02 * n(.27, 4.1) * k, q.chest[1] - .012 * br, q.chest[2]], head: [q.head[0] + .10 * n(.23, 6.7) * k, q.head[1] + .035 * n(.33, 2.9) * k, q.head[2] + .02 * n(.29, 8.1) * k] };
}
export const place = (s: Spot, k = 1) => new THREE.Matrix4().compose(new THREE.Vector3(s.x, 0, s.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw), new THREE.Vector3(k, k, k));

/** The same moment with the garages on the other side: places, bodies and hands are mirrored, the clothes and their lettering are not. */
export function mirror({ spot, pose: p }: Shape): Shape {
  const v = (a: T3): T3 => [-a[0], a[1], a[2]], t = (a: T3): T3 => [-a[0], a[1], -a[2]], h = (a: Hand): Hand => ({ at: v(a.at), dir: v(a.dir), palm: v(a.palm), grip: a.grip, elbow: v(a.elbow) }), f = (a: Foot): Foot => ({ at: v(a.at), yaw: -a.yaw, heel: a.heel, knee: v(a.knee) });
  return { spot: { x: spot.x, z: -spot.z, yaw: Math.PI - spot.yaw }, pose: { hip: v(p.hip), hips: t(p.hips), chest: t(p.chest), head: t(p.head), L: h(p.R), R: h(p.L), l: f(p.r), r: f(p.l) } };
}
/** A taller or shorter person at the same work: hands and feet stay where the tools and the ground are. */
export function fit(p: Pose, k: number): Pose {
  const v = (a: T3): T3 => [a[0] / k, a[1] / k, a[2] / k]; return { ...p, hip: [p.hip[0] / k, p.hip[1], p.hip[2] / k], L: { ...p.L, at: v(p.L.at) }, R: { ...p.R, at: v(p.R.at) }, l: { ...p.l, at: v(p.l.at) }, r: { ...p.r, at: v(p.r.at) } };
}
