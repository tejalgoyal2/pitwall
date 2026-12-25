// Poses are solved, not stored: say where the hips, hands and feet go and which
// way the chest and head turn, and the limbs follow. Feet stay planted and hands
// stay on the wheel gun whatever happens in between, and a pose costs no bytes.
//
// Figure space: metres, y up, facing +z, the figure's left is +x.
import * as THREE from "three";

type V = THREE.Vector3; type Q = THREE.Quaternion; type T3 = [number, number, number];
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export interface Hand {
  /** the point the fist closes round */ at: T3;
  /** where the fingers point, and where the palm faces */ dir: T3; palm: T3;
  /** 0 flat, 1 a fist */ grip: number;
  /** which way the elbow hangs */ elbow: T3;
}
export interface Foot { /** ball of the foot on the ground */ at: T3; yaw: number; /** heel up, in radians */ heel: number; /** which way the knee points */ knee: T3 }
/** Angles are [yaw, pitch, roll] in radians: + yaw to the figure's left, + pitch forward. */
export interface Pose { hip: T3; hips: T3; chest: T3; head: T3; L: Hand; R: Hand; l: Foot; r: Foot }

const lerp = (a: number, b: number, k: number) => a + (b - a) * k, mix3 = (a: T3, b: T3, k: number): T3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
const mixH = (a: Hand, b: Hand, k: number): Hand => ({ at: mix3(a.at, b.at, k), dir: mix3(a.dir, b.dir, k), palm: mix3(a.palm, b.palm, k), grip: lerp(a.grip, b.grip, k), elbow: mix3(a.elbow, b.elbow, k) });
const mixF = (a: Foot, b: Foot, k: number): Foot => ({ at: mix3(a.at, b.at, k), yaw: lerp(a.yaw, b.yaw, k), heel: lerp(a.heel, b.heel, k), knee: mix3(a.knee, b.knee, k) });
export const mix = (a: Pose, b: Pose, k: number): Pose => k <= 0 ? a : k >= 1 ? b : ({ hip: mix3(a.hip, b.hip, k), hips: mix3(a.hips, b.hips, k), chest: mix3(a.chest, b.chest, k), head: mix3(a.head, b.head, k), L: mixH(a.L, b.L, k), R: mixH(a.R, b.R, k), l: mixF(a.l, b.l, k), r: mixF(a.r, b.r, k) });

export type Bone = [name: string, parent: number, x: number, y: number, z: number];
const FINGERS = ["index", "middle", "ring", "pinky"];

export class Rig {
  readonly n: number; private ix: Record<string, number> = {}; private head: V[]; private par: number[];
  private pos: V[]; private rot: Q[]; private f0: Record<string, Q> = {}; private palm: Record<string, V> = {}; private len: Record<string, number> = {};
  constructor(bones: Bone[], private flex0: number[], private flex1: number[]) {
    this.n = bones.length; bones.forEach((b, i) => (this.ix[b[0]] = i)); this.par = bones.map((b) => b[1]); this.head = bones.map((b) => v3(b[2], b[3], b[4])); this.pos = this.head.map((h) => h.clone()); this.rot = bones.map(() => new THREE.Quaternion());
    const h = (s: string) => this.head[this.ix[s]];
    for (const s of ["_l", "_r"]) {
      const u = h("lowerarm" + s).clone().sub(h("upperarm" + s)), f = h("hand" + s).clone().sub(h("lowerarm" + s)), n = u.clone().cross(f).normalize();
      this.f0["upperarm" + s] = basis(u, n); this.f0["lowerarm" + s] = basis(f, n); this.len["ua" + s] = u.length(); this.len["fa" + s] = f.length();
      const t = h("calf" + s).clone().sub(h("thigh" + s)), c = h("foot" + s).clone().sub(h("calf" + s)), k = v3(1, 0, 0); this.f0["thigh" + s] = basis(t, k); this.f0["calf" + s] = basis(c, k); this.len["th" + s] = t.length(); this.len["ca" + s] = c.length();
      // the palm faces away from the knuckles: across the fingers, towards the thumb's side of the arc
      const d = h("middle_01" + s).clone().sub(h("hand" + s)).normalize(), side = h("index_01" + s).clone().sub(h("pinky_01" + s)), p = d.clone().cross(side).normalize(); if (s === "_r") p.negate(); this.palm["n" + s] = p; this.f0["hand" + s] = basis(d, p); this.palm["d" + s] = d;
      this.palm["g" + s] = d.clone().multiplyScalar(.088).addScaledVector(p, .030); this.palm["toe" + s] = h("foot" + s).clone().sub(h("ball" + s)); this.palm["yaw" + s] = v3().copy(h("ball" + s)).sub(h("foot" + s)).setY(0).normalize();
    }
  }
  /** Solve a pose and write it as rows of 3x4 matrices, then the bend of eight joints, into out at row. */
  write(p: Pose, out: Float32Array, row: number, width: number) {
    const { ix, head, par, pos, rot } = this, I = (s: string) => ix[s];
    const hips = euler(p.hips), chest = hips.clone().multiply(euler(p.chest)), id = new THREE.Quaternion(), put = (b: string, q: Q) => { const i = I(b), a = par[i]; rot[i].copy(q); if (b !== "pelvis") pos[i].copy(head[i]).sub(head[a]).applyQuaternion(rot[a]).add(pos[a]); };
    // hips can't sit higher than the legs reach
    const hip = v3(...p.hip), ank: Record<string, V> = {};
    for (const [s, f] of [["_l", p.l], ["_r", p.r]] as const) {
      const y0 = this.palm["yaw" + s], yaw = new THREE.Quaternion().setFromAxisAngle(UP, f.yaw - Math.atan2(y0.x, y0.z)), q = new THREE.Quaternion().setFromAxisAngle(v3(1, 0, 0).applyAxisAngle(UP, f.yaw), f.heel).multiply(yaw);
      // a boot's sole only bends so far, then the ball comes off the ground and the toecap takes over
      const over = Math.max(0, f.heel - .24), toe = new THREE.Quaternion().setFromAxisAngle(v3(1, 0, 0).applyAxisAngle(UP, f.yaw), over).multiply(yaw);
      ank[s] = this.palm["toe" + s].clone().applyQuaternion(q).add(v3(f.at[0], f.at[1] + head[I("ball" + s)].y + Math.sin(over) * .062, f.at[2])); (ank as any)["q" + s] = q; (ank as any)["b" + s] = toe;
    }
    for (let k = 0; k < 3; k++) for (const s of ["_l", "_r"]) { const o = head[I("thigh" + s)].clone().sub(head[I("pelvis")]).applyQuaternion(hips).add(hip), d = ank[s].clone().sub(o), L = (this.len["th" + s] + this.len["ca" + s]) * .998, w = Math.hypot(d.x, d.z); if (d.length() > L && w < L) hip.y -= -d.y - Math.sqrt(L * L - w * w); }
    pos[I("Root")].set(0, 0, 0); rot[I("Root")].copy(id); pos[I("pelvis")].copy(hip); rot[I("pelvis")].copy(hips);
    put("spine_01", hips.clone().slerp(chest, .30)); put("spine_02", hips.clone().slerp(chest, .66)); put("spine_03", chest);
    const hd = chest.clone().multiply(euler(p.head)); put("neck_01", chest.clone().slerp(hd, .45)); put("head", hd);
    const F: number[] = [];
    [["_l", p.l], ["_r", p.r]].forEach(([s, f]: any, i) => {
      put("thigh" + s, id); const [a, b, n] = limb(pos[I("thigh" + s)], ank[s], this.len["th" + s], this.len["ca" + s], v3(...(f.knee as T3)));
      put("thigh" + s, basis(a, n).multiply(this.f0["thigh" + s].clone().invert())); put("calf" + s, basis(b, n).multiply(this.f0["calf" + s].clone().invert())); put("foot" + s, (ank as any)["q" + s]); put("ball" + s, (ank as any)["b" + s]);
      F[i] = v3(0, -1, 0).applyQuaternion(hips).angleTo(a); F[2 + i] = a.angleTo(b);
    });
    [["_l", p.L, 1], ["_r", p.R, -1]].forEach(([s, h, g]: any, i) => {
      const d = v3(...(h.dir as T3)).normalize(), qh = basis(d, v3(...(h.palm as T3))).multiply(this.f0["hand" + s].clone().invert()), wrist = v3(...(h.at as T3)).sub(this.palm["g" + s].clone().applyQuaternion(qh));
      // the collar bone gives a little towards wherever the arm is going
      put("clavicle" + s, chest); put("upperarm" + s, chest); const want = wrist.clone().sub(pos[I("upperarm" + s)]).normalize(), down = v3(g * .30, -1, .05).normalize().applyQuaternion(chest); put("clavicle" + s, id.clone().slerp(new THREE.Quaternion().setFromUnitVectors(down, want), .17).multiply(chest)); put("upperarm" + s, chest);
      const [a, b, n] = limb(pos[I("upperarm" + s)], wrist, this.len["ua" + s], this.len["fa" + s], v3(...(h.elbow as T3)));
      put("upperarm" + s, basis(a, n).multiply(this.f0["upperarm" + s].clone().invert()));
      // the forearm takes half the twist of the hand, so the wrist never wrings
      const q = basis(b, n).multiply(this.f0["lowerarm" + s].clone().invert()), rel = qh.clone().multiply(q.clone().invert()), pr = rel.x * b.x + rel.y * b.y + rel.z * b.z; let tw = 2 * Math.atan2(pr, rel.w); if (tw > Math.PI) tw -= 2 * Math.PI; if (tw < -Math.PI) tw += 2 * Math.PI;
      put("lowerarm" + s, new THREE.Quaternion().setFromAxisAngle(b, Math.max(-1.3, Math.min(1.3, tw * .5))).multiply(q)); put("hand" + s, qh);
      const ax = d.clone().cross(v3(...(h.palm as T3)).normalize()).normalize(), c = h.grip as number;
      FINGERS.forEach((k, j) => { let q = qh; [.95, 1.25, .85].forEach((m, i2) => { q = new THREE.Quaternion().setFromAxisAngle(ax, c * m * (1 + .05 * j) - (1 - c) * .06).multiply(q); put(`${k}_0${i2 + 1}${s}`, q); }); });
      const p1 = v3(...(h.palm as T3)).normalize(); let t = qh; [.35, .30, .45].forEach((m, i2) => { t = new THREE.Quaternion().setFromAxisAngle(i2 ? ax : p1, i2 ? c * m : c * m * -g).multiply(t); put(`thumb_0${i2 + 1}${s}`, t); });
      F[4 + i] = v3(0, -1, 0).applyQuaternion(chest).angleTo(a); F[6 + i] = a.angleTo(b);
    });
    let o = row * width * 4; const m = new THREE.Matrix4(), e = m.elements;
    for (let i = 0; i < this.n; i++) {
      m.makeRotationFromQuaternion(rot[i]); const h = head[i], q = pos[i];
      for (let r = 0; r < 3; r++) { out[o++] = e[r]; out[o++] = e[4 + r]; out[o++] = e[8 + r]; out[o++] = q.getComponent(r) - (e[r] * h.x + e[4 + r] * h.y + e[8 + r] * h.z); }
    }
    for (let i = 0; i < 8; i++) out[o++] = Math.max(-.15, Math.min(1.15, (F[i] - this.flex0[i]) / (this.flex1[i] - this.flex0[i])));
  }
  /** Where a bone ended up in the last pose written, and how it is turned. */
  bone(name: string) { const i = this.ix[name]; return { p: this.pos[i], q: this.rot[i], h: this.head[i] }; }
}

const UP = v3(0, 1, 0), M = new THREE.Matrix4();
/** Rotation whose x runs along d and whose y is n, squared up. */
function basis(d: V, n: V) { const x = d.clone().normalize(), y = n.clone().addScaledVector(x, -n.dot(x)); if (y.lengthSq() < 1e-8) y.set(-x.y, x.x, 0); y.normalize(); return new THREE.Quaternion().setFromRotationMatrix(M.makeBasis(x, y, x.clone().cross(y))); }
const E = new THREE.Euler(0, 0, 0, "YXZ"); function euler(a: T3) { return new THREE.Quaternion().setFromEuler(E.set(a[1], a[0], a[2])); }
/** Two bones from s to e, bending towards the pole. Returns both directions and the hinge. */
function limb(s: V, e: V, l1: number, l2: number, pole: V): [V, V, V] {
  const d = e.clone().sub(s), L = Math.max(Math.abs(l1 - l2) + .01, Math.min((l1 + l2) * .9995, d.length())), a = d.normalize(), c = (l1 * l1 + L * L - l2 * l2) / (2 * l1 * L), h = Math.sqrt(Math.max(0, 1 - c * c)) * l1;
  const p = pole.addScaledVector(a, -pole.dot(a)); if (p.lengthSq() < 1e-6) p.set(0, 0, 1).addScaledVector(a, -a.z); p.normalize();
  const k = a.clone().multiplyScalar(c * l1).addScaledVector(p, h), u = k.clone().normalize(), f = a.clone().multiplyScalar(L).sub(k).normalize(); return [u, f, p.clone().cross(a).normalize()];
}
