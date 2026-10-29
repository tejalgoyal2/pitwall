// Procedural ground-effect era F1 car, built from lofted superellipse
// sections, so there are no model files to license or download.
// Car frame: +X forward, +Y up, +Z to the driver's right. Units are metres
// (a real car is ~5.6 m long, 2.0 m wide, 0.95 m tall).
import * as THREE from "three";

export interface Livery {
  body: string;      // main paint
  accent: string;    // nose tip / fin / stripes
  accent2?: string;  // a second accent (tiny details)
  carbon?: string;   // floor, wing elements
  helmet: string;
  gloss: number;     // 0 matte … 1 gloss
  tyre: string;      // compound stripe colour
}

interface Station { x: number; w: number; h: number; y: number; z?: number; n?: number }

/** Skin a closed tube through cross-sections; superellipse exponent n (2 = ellipse, 4+ = boxy). */
function loft(st: Station[], seg = 28, capEnds = true): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  for (const s of st) {
    const n = s.n ?? 2.6;
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      const c = Math.cos(a), si = Math.sin(a);
      const yy = Math.sign(si) * Math.pow(Math.abs(si), 2 / n) * (s.h / 2);
      const zz = Math.sign(c) * Math.pow(Math.abs(c), 2 / n) * (s.w / 2);
      pos.push(s.x, s.y + yy, (s.z ?? 0) + zz);
    }
  }
  for (let i = 0; i < st.length - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * seg + j, b = i * seg + ((j + 1) % seg), c = (i + 1) * seg + j, d = (i + 1) * seg + ((j + 1) % seg);
      idx.push(a, c, b, b, c, d);
    }
  }
  if (capEnds) {
    for (const [i, flip] of [[0, true], [st.length - 1, false]] as const) {
      const s = st[i];
      const ci = pos.length / 3;
      pos.push(s.x, s.y, s.z ?? 0);
      for (let j = 0; j < seg; j++) {
        const a = i * seg + j, b = i * seg + ((j + 1) % seg);
        if (flip) idx.push(ci, b, a); else idx.push(ci, a, b);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Thin aerofoil extruded across the car (span along Z). */
function aerofoil(chord: number, thick: number, span: number, camber = 0.08): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const N = 14;
  const up: [number, number][] = [], lo: [number, number][] = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const x = -u * chord;
    const t = thick * 5 * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4);
    const c = camber * chord * 4 * u * (1 - u);
    up.push([x, c + t]); lo.push([x, c - t]);
  }
  s.moveTo(up[0][0], up[0][1]);
  for (const p of up.slice(1)) s.lineTo(p[0], p[1]);
  for (const p of lo.reverse()) s.lineTo(p[0], p[1]);
  const g = new THREE.ExtrudeGeometry(s, { depth: span, bevelEnabled: false, curveSegments: 4 });
  g.translate(0, 0, -span / 2);
  return g;
}

/** Flat plate from an XY outline, given thickness along Z. */
function plate(pts: [number, number][], thick: number): THREE.BufferGeometry {
  const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.004, bevelSegments: 1 });
  g.translate(0, 0, -thick / 2);
  return g;
}

/** Floor outline in the XZ plane, extruded upward. */
function floor(pts: [number, number][], thick: number): THREE.BufferGeometry {
  const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.008, bevelSegments: 2 });
  g.rotateX(Math.PI / 2); // shape XY -> XZ, extrude toward -Y
  g.translate(0, thick, 0);
  return g;
}

function tube(points: [number, number, number][], r: number, closed = false): THREE.BufferGeometry {
  const c = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed, "centripetal");
  return new THREE.TubeGeometry(c, Math.max(8, points.length * 8), r, 8, closed);
}

function rod(a: [number, number, number], b: [number, number, number], r: number): THREE.BufferGeometry {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
  const len = va.distanceTo(vb);
  const g = new THREE.CylinderGeometry(r, r, len, 6, 1);
  g.translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
  g.applyQuaternion(q);
  g.translate(va.x, va.y, va.z);
  return g;
}

function wheel(radius: number, width: number, stripe: THREE.Material, rubber: THREE.Material, rim: THREE.Material) {
  const g = new THREE.Group();
  // tyre cross-section revolved: rounded shoulders, slightly bulged sidewall
  const prof: THREE.Vector2[] = [];
  const rIn = radius * 0.64, hw = width / 2;
  const sh = Math.min(0.06, hw * 0.4);
  prof.push(new THREE.Vector2(rIn, -hw));
  prof.push(new THREE.Vector2(radius - sh, -hw - 0.004));
  for (let i = 0; i <= 6; i++) { const a = -Math.PI / 2 + (i / 6) * (Math.PI / 2); prof.push(new THREE.Vector2(radius - sh + Math.cos(a) * sh, -hw + sh + Math.sin(a) * sh)); }
  for (let i = 0; i <= 6; i++) { const a = (i / 6) * (Math.PI / 2); prof.push(new THREE.Vector2(radius - sh + Math.cos(a) * sh, hw - sh + Math.sin(a) * sh)); }
  prof.push(new THREE.Vector2(radius - sh, hw + 0.004));
  prof.push(new THREE.Vector2(rIn, hw));
  const tyre = new THREE.Mesh(new THREE.LatheGeometry(prof, 40), rubber);
  tyre.rotation.x = Math.PI / 2;
  g.add(tyre);
  // compound stripe on the outer sidewall (both faces, so it reads from either side)
  for (const s of [-1, 1]) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(radius * 0.8, radius * 0.86, 48), stripe);
    ring.position.z = s * (hw + 0.006);
    if (s < 0) ring.rotation.y = Math.PI;
    g.add(ring);
    const cover = new THREE.Mesh(new THREE.CircleGeometry(rIn, 32), rim);
    cover.position.z = s * (hw - 0.01);
    if (s < 0) cover.rotation.y = Math.PI;
    g.add(cover);
  }
  return g;
}

export function buildCar(l: Livery): THREE.Group {
  const car = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({ color: l.body, roughness: 0.55 - l.gloss * 0.35, metalness: 0.15, clearcoat: l.gloss, clearcoatRoughness: 0.12 });
  const accent = new THREE.MeshPhysicalMaterial({ color: l.accent, roughness: 0.4, metalness: 0.1, clearcoat: l.gloss * 0.8 });
  const accent2 = new THREE.MeshPhysicalMaterial({ color: l.accent2 ?? l.accent, roughness: 0.4, metalness: 0.1, clearcoat: l.gloss * 0.8 });
  const carbon = new THREE.MeshStandardMaterial({ color: l.carbon ?? "#0d0e11", roughness: 0.42, metalness: 0.35 });
  const black = new THREE.MeshStandardMaterial({ color: "#050506", roughness: 0.8 });
  const rubber = new THREE.MeshStandardMaterial({ color: "#121214", roughness: 0.92, metalness: 0 });
  const rim = new THREE.MeshStandardMaterial({ color: "#16181c", roughness: 0.45, metalness: 0.5 });
  const stripe = new THREE.MeshStandardMaterial({ color: l.tyre, roughness: 0.6, emissive: l.tyre, emissiveIntensity: 0.15, side: THREE.DoubleSide });
  const helmet = new THREE.MeshPhysicalMaterial({ color: l.helmet, roughness: 0.25, clearcoat: 1 });
  const visor = new THREE.MeshPhysicalMaterial({ color: "#0a0a0c", roughness: 0.05, metalness: 0.9, clearcoat: 1 });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, cast = true) => { const me = new THREE.Mesh(g, m); me.castShadow = cast; car.add(me); return me; };

  // ---- monocoque + nose + engine cover
  add(loft([
    { x: 2.78, w: 0.13, h: 0.09, y: 0.25, n: 2.2 },
    { x: 2.55, w: 0.2, h: 0.14, y: 0.29 },
    { x: 2.1, w: 0.29, h: 0.22, y: 0.36 },
    { x: 1.55, w: 0.39, h: 0.33, y: 0.44 },
    { x: 1.0, w: 0.52, h: 0.44, y: 0.5 },
    { x: 0.5, w: 0.62, h: 0.5, y: 0.52, n: 3 },
    { x: 0.0, w: 0.7, h: 0.5, y: 0.51, n: 3.2 },
    { x: -0.5, w: 0.66, h: 0.52, y: 0.53, n: 3 },
    { x: -1.05, w: 0.5, h: 0.5, y: 0.55 },
    { x: -1.6, w: 0.36, h: 0.42, y: 0.53 },
    { x: -2.1, w: 0.24, h: 0.3, y: 0.46 },
    { x: -2.45, w: 0.15, h: 0.18, y: 0.4 },
    { x: -2.6, w: 0.08, h: 0.08, y: 0.38 },
  ], 32), paint);
  // nose tip accent
  add(loft([
    { x: 2.8, w: 0.135, h: 0.095, y: 0.25, n: 2.2 },
    { x: 2.62, w: 0.185, h: 0.13, y: 0.28 },
    { x: 2.45, w: 0.215, h: 0.16, y: 0.305 },
  ], 24), accent);
  // airbox / roll hoop and spine
  add(loft([
    { x: 0.02, w: 0.22, h: 0.08, y: 0.77 },
    { x: -0.18, w: 0.34, h: 0.36, y: 0.86, n: 3 },
    { x: -0.5, w: 0.32, h: 0.4, y: 0.85, n: 3 },
    { x: -0.95, w: 0.22, h: 0.3, y: 0.79 },
    { x: -1.45, w: 0.14, h: 0.2, y: 0.71 },
    { x: -1.95, w: 0.07, h: 0.08, y: 0.62 },
  ], 24), paint);
  // airbox intake (dark)
  const intake = add(new THREE.CircleGeometry(0.1, 20), black);
  intake.position.set(-0.13, 0.96, 0); intake.rotation.y = Math.PI / 2; intake.scale.set(1, 0.7, 1);
  // shark fin
  const fin = add(plate([[-0.55, 1.02], [-2.3, 0.92], [-2.3, 0.62], [-0.9, 0.82]], 0.012), accent);
  fin.position.z = 0;

  // ---- sidepods (downwash ramp, undercut)
  for (const side of [-1, 1]) {
    add(loft([
      { x: 0.62, w: 0.24, h: 0.26, y: 0.47, z: side * 0.52, n: 3.4 },
      { x: 0.4, w: 0.36, h: 0.36, y: 0.46, z: side * 0.55, n: 3.4 },
      { x: -0.15, w: 0.4, h: 0.36, y: 0.44, z: side * 0.53, n: 3 },
      { x: -0.75, w: 0.36, h: 0.27, y: 0.38, z: side * 0.47 },
      { x: -1.35, w: 0.26, h: 0.17, y: 0.3, z: side * 0.4 },
      { x: -1.8, w: 0.14, h: 0.09, y: 0.24, z: side * 0.33 },
    ], 24), paint);
    // inlet mouth
    const mouth = add(new THREE.PlaneGeometry(0.2, 0.18), black, false);
    mouth.position.set(0.63, 0.48, side * 0.53); mouth.rotation.y = Math.PI / 2;
    // stripe along the sidepod top (accent)
    add(loft([
      { x: 0.35, w: 0.06, h: 0.02, y: 0.645, z: side * 0.6, n: 2 },
      { x: -0.4, w: 0.06, h: 0.02, y: 0.6, z: side * 0.56, n: 2 },
      { x: -1.1, w: 0.05, h: 0.02, y: 0.45, z: side * 0.46, n: 2 },
    ], 10), accent2);
    // mirrors
    add(rod([0.42, 0.72, side * 0.3], [0.38, 0.8, side * 0.44], 0.012), carbon);
    const mir = add(loft([
      { x: 0.44, w: 0.12, h: 0.06, y: 0.82, z: side * 0.47, n: 3 },
      { x: 0.33, w: 0.14, h: 0.07, y: 0.82, z: side * 0.47, n: 3 },
    ], 12), paint);
    mir.castShadow = false;
  }

  // ---- floor, edge wings, diffuser, plank
  add(floor([
    [1.45, -0.28], [1.1, -0.62], [0.75, -0.8], [-1.4, -0.8], [-1.75, -0.62], [-2.35, -0.52],
    [-2.35, 0.52], [-1.75, 0.62], [-1.4, 0.8], [0.75, 0.8], [1.1, 0.62], [1.45, 0.28],
  ], 0.035), carbon).position.y = 0.045;
  const diff = add(plate([[-1.7, 0.09], [-2.55, 0.3], [-2.55, 0.33], [-1.7, 0.12]], 1.0), carbon);
  diff.position.y = 0;
  const plank = add(new THREE.BoxGeometry(3.2, 0.012, 0.3), new THREE.MeshStandardMaterial({ color: "#3a2a1a", roughness: 0.9 }));
  plank.position.set(-0.4, 0.04, 0);

  // ---- front wing: four elements, spoon-shaped, plus endplates
  for (let i = 0; i < 4; i++) {
    const span = 1.84 - i * 0.04;
    const e = add(aerofoil(0.24 - i * 0.03, 0.06, span, 0.1), i === 0 ? carbon : i === 3 ? accent : paint);
    e.position.set(3.05 - i * 0.08, 0.085 + i * 0.045, 0);
    e.rotation.z = -0.08 - i * 0.12;
  }
  for (const side of [-1, 1]) {
    const ep = add(plate([[3.08, 0.06], [2.6, 0.06], [2.55, 0.3], [2.9, 0.32], [3.1, 0.18]], 0.018), carbon);
    ep.position.z = side * 0.93;
  }
  // nose pylons into the wing
  for (const side of [-1, 1]) add(rod([2.72, 0.22, side * 0.05], [2.8, 0.12, side * 0.09], 0.015), carbon);

  // ---- rear wing: mainplane + DRS flap, swan neck, beam wing, endplates
  const main = add(aerofoil(0.3, 0.07, 1.0, 0.1), carbon);
  main.position.set(-2.6, 0.88, 0); main.rotation.z = -0.22;
  const flap = add(aerofoil(0.2, 0.06, 1.0, 0.08), paint);
  flap.position.set(-2.8, 0.97, 0); flap.rotation.z = -0.5;
  const beam = add(aerofoil(0.22, 0.07, 0.86, 0.06), carbon);
  beam.position.set(-2.55, 0.42, 0); beam.rotation.z = -0.15;
  for (const side of [-1, 1]) {
    const ep = add(plate([[-2.42, 0.42], [-2.42, 0.95], [-2.62, 1.06], [-3.0, 1.06], [-3.0, 0.62], [-2.7, 0.42]], 0.02), paint);
    ep.position.z = side * 0.51;
    const tip = add(plate([[-2.62, 1.0], [-3.0, 1.0], [-3.0, 1.06], [-2.62, 1.06]], 0.024), accent);
    tip.position.z = side * 0.51;
  }
  add(rod([-2.15, 0.55, 0], [-2.55, 0.9, 0], 0.025), carbon);
  // rain light
  const lamp = add(new THREE.BoxGeometry(0.02, 0.05, 0.14), new THREE.MeshStandardMaterial({ color: "#300", emissive: "#ff2a2a", emissiveIntensity: 1.2 }), false);
  lamp.position.set(-2.62, 0.38, 0);
  lamp.name = "rainlight";

  // ---- cockpit, driver, halo
  const hole = add(new THREE.CircleGeometry(0.5, 32), black, false);
  hole.rotation.x = -Math.PI / 2; hole.scale.set(0.62, 0.42, 1); hole.position.set(0.12, 0.771, 0);
  const head = add(new THREE.SphereGeometry(0.13, 28, 20), helmet);
  head.position.set(0.02, 0.82, 0); head.scale.set(1.08, 0.95, 0.95);
  const vis = add(new THREE.SphereGeometry(0.132, 24, 12, -0.9, 1.8, 1.1, 0.55), visor, false);
  vis.position.copy(head.position); vis.scale.copy(head.scale); vis.rotation.y = 0;
  vis.rotation.z = 0;
  add(tube([[-0.32, 0.72, 0.33], [-0.18, 0.92, 0.32], [0.18, 0.96, 0.27], [0.46, 0.95, 0.11], [0.54, 0.95, 0], [0.46, 0.95, -0.11], [0.18, 0.96, -0.27], [-0.18, 0.92, -0.32], [-0.32, 0.72, -0.33]], 0.026), carbon);
  add(tube([[0.53, 0.95, 0], [0.62, 0.86, 0], [0.74, 0.74, 0]], 0.028), carbon);

  // ---- wheels + suspension
  const FX = 1.8, RX = -1.82, R = 0.36;
  const wheels: THREE.Group[] = [];
  for (const [x, z, w] of [[FX, 0.78, 0.3], [RX, 0.76, 0.4]] as const) {
    for (const side of [-1, 1]) {
      const wh = wheel(R, w, stripe, rubber, rim);
      wh.position.set(x, R, side * z);
      wh.name = "wheel";
      car.add(wh); wheels.push(wh);
      const inner = side * 0.22, hub = side * (z - w / 2 - 0.02);
      const isF = x > 0;
      // wishbones (upper + lower, two legs each) and a push/pull rod
      add(rod([x + 0.22, isF ? 0.4 : 0.35, inner], [x, 0.4, hub], 0.013), carbon);
      add(rod([x - 0.22, isF ? 0.4 : 0.35, inner], [x, 0.4, hub], 0.013), carbon);
      add(rod([x + 0.2, 0.22, inner], [x, 0.26, hub], 0.013), carbon);
      add(rod([x - 0.25, 0.22, inner], [x, 0.26, hub], 0.013), carbon);
      add(rod([x - 0.05, isF ? 0.58 : 0.2, side * 0.18], [x, isF ? 0.27 : 0.42, hub * 0.9], 0.011), carbon);
    }
  }
  car.userData.wheels = wheels;
  car.userData.radius = R;
  return car;
}

export const LIVERY: Record<string, Livery> = {
  // inspired by the teams' colour schemes; no marks or logos
  "Red Bull Racing": { body: "#1b2440", accent: "#d81f30", accent2: "#f2c230", carbon: "#0c0e14", helmet: "#24315e", gloss: 0.25, tyre: "#f0f0f0" },
  Ferrari: { body: "#c4101c", accent: "#141414", accent2: "#f4f4f4", carbon: "#111", helmet: "#d71a28", gloss: 1, tyre: "#f0f0f0" },
};
