// Procedural ground-effect era F1 car (v2), built in code from lofted
// superellipse sections, so there are no model files to license or download.
//
// v1 was a toon-shaded blob with two hand-made liveries. v2 is a scale model:
// - shapes follow the 2022–26 cars: a slim high nose, a narrow-waisted
//   monocoque, undercut downwash sidepods, a tall airbox, a floor with edges,
//   four-element front wing, 18-inch wheels with covers;
// - paint is a clear-coated physical material whose livery is drawn by a
//   shader from car-space position (two-tone split, front-to-back fades, a
//   side flash, nose tip), so every team since 2023 gets its own scheme;
// - race numbers are projected decals on the nose and the engine cover.
// Car frame: +X forward, +Y up, +Z to the driver's right. Units are metres.
import * as THREE from "three";
import { DecalGeometry } from "three/examples/jsm/geometries/DecalGeometry.js";

export interface Livery {
  a: string;            // main paint (upper body)
  b: string;            // lower body / second colour
  split?: [number, number]; // height of the a/b split at the rear and front (m)
  fade?: { c: string; x0: number; x1: number }; // colour c in front of x1 fading to a behind x0
  flash?: { c: string; w: number; y0: number; y1: number }; // side flash, a band rising from rear (y0) to front (y1)
  tip: string;          // nose tip
  wing: string;         // front-wing flap + rear-wing upper flap
  fin: string;          // engine-cover fin
  num: string;          // race-number colour
  helmet: string; helmet2: string;
  halo?: string;
  matte?: boolean;
}

export interface CarSpec { team: string; color: string; year?: number; number?: number; tyre: string; tcam?: "black" | "yellow" }

// Inspired by each team's colours; no marks or logos.
const L: Record<string, Livery> = {
  "Red Bull Racing": { a: "#1d2b5e", b: "#141a33", split: [0.36, 0.3], flash: { c: "#d6222f", w: 0.07, y0: 0.42, y1: 0.58 }, tip: "#f2c200", wing: "#d6222f", fin: "#1d2b5e", num: "#f2c200", helmet: "#2a3f9b", helmet2: "#d6222f", matte: true },
  Ferrari: { a: "#d0101c", b: "#151515", split: [0.3, 0.24], flash: { c: "#f3efe6", w: 0.035, y0: 0.38, y1: 0.5 }, tip: "#d0101c", wing: "#f3efe6", fin: "#d0101c", num: "#f3efe6", helmet: "#ffd23c", helmet2: "#d0101c" },
  Mercedes: { a: "#17191c", b: "#0d0e10", fade: { c: "#c3c7cc", x0: -0.6, x1: 1.2 }, flash: { c: "#00d7b6", w: 0.03, y0: 0.36, y1: 0.46 }, tip: "#17191c", wing: "#00d7b6", fin: "#00d7b6", num: "#17191c", helmet: "#c3c7cc", helmet2: "#00d7b6" },
  McLaren: { a: "#ff7a00", b: "#1c1d21", split: [0.46, 0.32], tip: "#ff7a00", wing: "#1c1d21", fin: "#ff7a00", num: "#1c1d21", helmet: "#ff7a00", helmet2: "#1c1d21" },
  "Aston Martin": { a: "#0b5c45", b: "#0c1512", split: [0.32, 0.26], flash: { c: "#cddc00", w: 0.03, y0: 0.4, y1: 0.5 }, tip: "#0b5c45", wing: "#cddc00", fin: "#0b5c45", num: "#f2f2f2", helmet: "#0b5c45", helmet2: "#cddc00" },
  Alpine: { a: "#0a5bc4", b: "#0d1526", split: [0.3, 0.26], fade: { c: "#0a5bc4", x0: -1.4, x1: -0.2 }, flash: { c: "#ff87bc", w: 0.06, y0: 0.4, y1: 0.55 }, tip: "#ff87bc", wing: "#ff87bc", fin: "#ff87bc", num: "#f2f2f2", helmet: "#0a5bc4", helmet2: "#ff87bc" },
  Williams: { a: "#1868db", b: "#0b1a3a", split: [0.42, 0.3], flash: { c: "#00a3e0", w: 0.03, y0: 0.44, y1: 0.52 }, tip: "#0b1a3a", wing: "#00a3e0", fin: "#1868db", num: "#f2f2f2", helmet: "#1868db", helmet2: "#f2f2f2" },
  "Racing Bulls": { a: "#f2f3f5", b: "#1f45c9", split: [0.38, 0.3], flash: { c: "#d6222f", w: 0.025, y0: 0.4, y1: 0.47 }, tip: "#1f45c9", wing: "#1f45c9", fin: "#1f45c9", num: "#1f45c9", helmet: "#1f45c9", helmet2: "#f2f3f5" },
  RB: { a: "#f2f3f5", b: "#1f45c9", split: [0.4, 0.32], flash: { c: "#d6222f", w: 0.025, y0: 0.42, y1: 0.49 }, tip: "#1f45c9", wing: "#d6222f", fin: "#1f45c9", num: "#1f45c9", helmet: "#1f45c9", helmet2: "#f2f3f5" },
  AlphaTauri: { a: "#1e2a46", b: "#f2f3f5", split: [0.3, 0.26], flash: { c: "#f2f3f5", w: 0.05, y0: 0.42, y1: 0.55 }, tip: "#f2f3f5", wing: "#c8102e", fin: "#1e2a46", num: "#f2f3f5", helmet: "#1e2a46", helmet2: "#f2f3f5" },
  "Alfa Romeo": { a: "#9b0f2c", b: "#141414", split: [0.36, 0.28], flash: { c: "#f2f3f5", w: 0.03, y0: 0.42, y1: 0.5 }, tip: "#9b0f2c", wing: "#f2f3f5", fin: "#9b0f2c", num: "#f2f3f5", helmet: "#9b0f2c", helmet2: "#f2f3f5" },
  "Kick Sauber": { a: "#121212", b: "#0a0a0a", fade: { c: "#3ce03c", x0: 0.2, x1: 1.0 }, flash: { c: "#3ce03c", w: 0.06, y0: 0.4, y1: 0.55 }, tip: "#3ce03c", wing: "#3ce03c", fin: "#3ce03c", num: "#121212", helmet: "#3ce03c", helmet2: "#121212", matte: true },
  "Haas F1 Team": { a: "#eeeeef", b: "#141414", split: [0.42, 0.32], flash: { c: "#d62828", w: 0.04, y0: 0.44, y1: 0.54 }, tip: "#141414", wing: "#d62828", fin: "#eeeeef", num: "#141414", helmet: "#eeeeef", helmet2: "#d62828" },
  Audi: { a: "#b9bdc3", b: "#121314", split: [0.36, 0.28], flash: { c: "#f50537", w: 0.04, y0: 0.42, y1: 0.52 }, tip: "#f50537", wing: "#f50537", fin: "#b9bdc3", num: "#121314", helmet: "#b9bdc3", helmet2: "#f50537" },
  Cadillac: { a: "#121212", b: "#f2f2f2", split: [0.28, 0.24], flash: { c: "#f2f2f2", w: 0.045, y0: 0.42, y1: 0.54 }, tip: "#f2f2f2", wing: "#f2f2f2", fin: "#121212", num: "#f2f2f2", helmet: "#121212", helmet2: "#f2f2f2" },
};
// year-specific schemes that differed markedly
const BY_YEAR: Record<string, Partial<Livery>> = {
  "Mercedes:2023": { a: "#17191c", fade: undefined },
  "Williams:2023": { a: "#0b1f4a", b: "#06102a", flash: { c: "#37bedd", w: 0.05, y0: 0.42, y1: 0.55 }, wing: "#37bedd" },
  "Alpine:2023": { fade: { c: "#0a5bc4", x0: -1.4, x1: -0.2 }, flash: { c: "#ff87bc", w: 0.03, y0: 0.4, y1: 0.5 } },
  "Kick Sauber:2024": { flash: { c: "#52e252", w: 0.06, y0: 0.4, y1: 0.55 }, fade: { c: "#52e252", x0: 0.2, x1: 1.0 }, tip: "#52e252", wing: "#52e252", fin: "#52e252" },
};

export const TEAMS = Object.keys(L);

export function liveryFor(team: string, color: string, year?: number): Livery {
  const base = L[team];
  if (!base) {
    const c = new THREE.Color(color);
    const dark = "#" + c.clone().multiplyScalar(0.35).getHexString();
    return { a: color, b: dark, split: [0.34, 0.26], tip: color, wing: dark, fin: color, num: c.getHSL({ h: 0, s: 0, l: 0 }).l > 0.6 ? "#151515" : "#f2f2f2", helmet: color, helmet2: dark };
  }
  return { ...base, ...(year ? BY_YEAR[`${team}:${year}`] : undefined) };
}

interface Station { x: number; w: number; h: number; y: number; z?: number; n?: number; tb?: number }

/** Skin a closed tube through cross-sections; superellipse exponent n (2 = ellipse, 4+ = boxy);
 *  tb narrows the bottom of the section (undercut). */
function loft(st: Station[], seg = 32, capEnds = true): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  for (const s of st) {
    const n = s.n ?? 2.6;
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      const c = Math.cos(a), si = Math.sin(a);
      const yy = Math.sign(si) * Math.pow(Math.abs(si), 2 / n) * (s.h / 2);
      const k = 1 + ((s.tb ?? 1) - 1) * Math.max(0, -yy / (s.h / 2 || 1));
      const zz = Math.sign(c) * Math.pow(Math.abs(c), 2 / n) * (s.w / 2) * k;
      pos.push(s.x, s.y + yy, (s.z ?? 0) + zz);
    }
  }
  for (let i = 0; i < st.length - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * seg + j, b = i * seg + ((j + 1) % seg), c = (i + 1) * seg + j, d = (i + 1) * seg + ((j + 1) % seg);
      idx.push(a, b, c, b, d, c);
    }
  }
  if (capEnds) {
    for (const [i, flip] of [[0, true], [st.length - 1, false]] as const) {
      const s = st[i];
      const ci = pos.length / 3;
      pos.push(s.x, s.y, s.z ?? 0);
      for (let j = 0; j < seg; j++) {
        const a = i * seg + j, b = i * seg + ((j + 1) % seg);
        if (flip) idx.push(ci, a, b); else idx.push(ci, b, a);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Smooth a loft by resampling stations along x with Catmull-Rom (keeps the hand-written list short). */
function smooth(st: Station[], per = 3): Station[] {
  const out: Station[] = [];
  const keys: (keyof Station)[] = ["x", "w", "h", "y", "z", "n", "tb"];
  const get = (s: Station, k: keyof Station) => (s[k] ?? (k === "n" ? 2.6 : k === "tb" ? 1 : 0)) as number;
  for (let i = 0; i < st.length - 1; i++) {
    const p0 = st[Math.max(0, i - 1)], p1 = st[i], p2 = st[i + 1], p3 = st[Math.min(st.length - 1, i + 2)];
    for (let q = 0; q < per; q++) {
      const t = q / per, t2 = t * t, t3 = t2 * t;
      const s: any = {};
      for (const k of keys) {
        const a = get(p0, k), b = get(p1, k), c = get(p2, k), d = get(p3, k);
        s[k] = 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      }
      s.w = Math.max(0.005, s.w); s.h = Math.max(0.005, s.h);
      out.push(s);
    }
  }
  out.push(st[st.length - 1]);
  return out;
}

/** Thin aerofoil extruded across the car (span along Z). */
function aerofoil(chord: number, thick: number, span: number, camber = 0.08): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const N = 14;
  const up: [number, number][] = [], lo: [number, number][] = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const x = -u * chord;
    const t = thick * 5 * chord * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4);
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

/** Bend an aerofoil's span (z) into a spoon: tips sit higher than the middle. */
function spoon(g: THREE.BufferGeometry, lift: number, half: number) {
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) { const z = p.getZ(i) / half; p.setY(i, p.getY(i) + lift * z * z * z * z); }
  g.computeVertexNormals();
  return g;
}

/** Flat plate from an XY outline, given thickness along Z. */
function plate(pts: [number, number][], thick: number): THREE.BufferGeometry {
  const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.004, bevelSegments: 1, curveSegments: 6 });
  g.translate(0, 0, -thick / 2);
  return g;
}

/** Floor outline in the XZ plane, extruded upward. */
function floor(pts: [number, number][], thick: number): THREE.BufferGeometry {
  const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.008, bevelSegments: 2 });
  g.rotateX(Math.PI / 2);
  g.translate(0, thick, 0);
  return g;
}

function tube(points: [number, number, number][], r: number): THREE.BufferGeometry {
  const c = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, "centripetal");
  return new THREE.TubeGeometry(c, Math.max(16, points.length * 10), r, 10, false);
}

function rod(a: [number, number, number], b: [number, number, number], r: number, r2 = r): THREE.BufferGeometry {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
  const len = va.distanceTo(vb);
  const g = new THREE.CylinderGeometry(r2, r, len, 8, 1);
  g.translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
  g.applyQuaternion(q);
  g.translate(va.x, va.y, va.z);
  return g;
}

// ---------------------------------------------------------------- materials
let envTex: THREE.Texture | null = null;
/** A soft studio environment (generated, nothing downloaded) for clear-coat reflections. */
export async function studioEnv(renderer: THREE.WebGLRenderer) {
  if (envTex) return envTex;
  const { RoomEnvironment } = await import("three/examples/jsm/environments/RoomEnvironment.js");
  const pm = new THREE.PMREMGenerator(renderer);
  envTex = pm.fromScene(new RoomEnvironment(), 0.035).texture;
  pm.dispose();
  return envTex;
}

/** Clear-coated paint whose livery is computed from car-space position. */
function paintMaterial(l: Livery): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    color: l.a, roughness: l.matte ? 0.55 : 0.32, metalness: 0.05,
    clearcoat: l.matte ? 0.15 : 1, clearcoatRoughness: l.matte ? 0.5 : 0.07, envMapIntensity: 0.9,
  });
  const u = {
    uA: { value: new THREE.Color(l.a) }, uB: { value: new THREE.Color(l.b) },
    uSplit: { value: new THREE.Vector2(...(l.split ?? [-1, -1])) },
    uFadeC: { value: new THREE.Color(l.fade?.c ?? l.a) }, uFade: { value: new THREE.Vector2(l.fade?.x0 ?? 0, l.fade?.x1 ?? 0) }, uFadeOn: { value: l.fade ? 1 : 0 },
    uFlashC: { value: new THREE.Color(l.flash?.c ?? l.a) }, uFlash: { value: new THREE.Vector3(l.flash?.w ?? 0, l.flash?.y0 ?? 0, l.flash?.y1 ?? 0) },
    uTip: { value: new THREE.Color(l.tip) },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vCarP; varying vec3 vCarN;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCarP = (modelMatrix * vec4(transformed, 1.0)).xyz; vCarN = normalize(mat3(modelMatrix) * objectNormal);");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
varying vec3 vCarP; varying vec3 vCarN;
uniform vec3 uA, uB, uFadeC, uFlashC, uTip; uniform vec2 uSplit, uFade; uniform float uFadeOn; uniform vec3 uFlash;`)
      .replace("vec4 diffuseColor = vec4( diffuse, opacity );", `
vec3 P = vCarP;
float aa = 0.006;
vec3 col = uA;
if (uFadeOn > 0.5) col = mix(col, uFadeC, smoothstep(uFade.x, uFade.y, P.x));
float side = smoothstep(0.25, 0.55, abs(vCarN.z));
// side flash: a band that rises from the rear toward the front
if (uFlash.x > 0.0) {
  float t = clamp((P.x + 2.3) / 3.0, 0.0, 1.0);
  float yc = mix(uFlash.y, uFlash.z, t);
  float d = abs(P.y - yc) - uFlash.x * 0.5 * (0.4 + t);
  float on = (1.0 - smoothstep(-aa, aa, d)) * side * step(-2.3, P.x) * step(P.x, 0.75);
  col = mix(col, uFlashC, on);
}
// two-tone: lower body in the second colour
if (uSplit.x > 0.0) {
  float sy = mix(uSplit.x, uSplit.y, clamp((P.x + 2.4) / 5.2, 0.0, 1.0));
  col = mix(col, uB, 1.0 - smoothstep(sy - aa, sy + aa, P.y));
}
col = mix(col, uTip, smoothstep(2.62, 2.64, P.x));
vec4 diffuseColor = vec4( col, opacity );`);
  };
  m.customProgramCacheKey = () => `pw-paint-${l.a}${l.b}${l.split}${l.fade?.c}${l.flash?.c}${l.tip}`;
  return m;
}

/** Race number painted on a transparent canvas, for decals. */
function numberTexture(n: number, color: string, edge: string) {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 256;
  const g = c.getContext("2d")!;
  g.font = "800 200px 'Barlow Condensed', 'Arial Narrow', sans-serif";
  g.textAlign = "center"; g.textBaseline = "middle";
  g.lineJoin = "round"; g.lineWidth = 14; g.strokeStyle = edge;
  g.strokeText(String(n), 128, 140);
  g.fillStyle = color;
  g.fillText(String(n), 128, 140);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Make sure the display face is ready before numbers are painted. */
export async function carFonts() {
  try { await document.fonts.load("800 100px 'Barlow Condensed'"); } catch { /* fall back to Arial Narrow */ }
}

function wheel(radius: number, width: number, stripe: THREE.Material, rubber: THREE.Material, cover: THREE.Material, coverRing: THREE.Material) {
  const g = new THREE.Group();
  const prof: THREE.Vector2[] = [];
  const rIn = radius * 0.64, hw = width / 2;
  const sh = Math.min(0.07, hw * 0.45);
  prof.push(new THREE.Vector2(rIn, -hw + 0.02));
  prof.push(new THREE.Vector2(radius - sh, -hw - 0.006));
  for (let i = 0; i <= 8; i++) { const a = -Math.PI / 2 + (i / 8) * (Math.PI / 2); prof.push(new THREE.Vector2(radius - sh + Math.cos(a) * sh, -hw + sh + Math.sin(a) * sh)); }
  for (let i = 0; i <= 8; i++) { const a = (i / 8) * (Math.PI / 2); prof.push(new THREE.Vector2(radius - sh + Math.cos(a) * sh, hw - sh + Math.sin(a) * sh)); }
  prof.push(new THREE.Vector2(radius - sh, hw + 0.006));
  prof.push(new THREE.Vector2(rIn, hw - 0.02));
  const tyre = new THREE.Mesh(new THREE.LatheGeometry(prof, 48), rubber);
  tyre.rotation.x = Math.PI / 2;
  tyre.castShadow = true;
  g.add(tyre);
  for (const s of [-1, 1]) {
    const face = (m: THREE.Mesh, z: number) => { m.position.z = s * z; if (s < 0) m.rotation.y = Math.PI; g.add(m); return m; };
    face(new THREE.Mesh(new THREE.RingGeometry(radius * 0.76, radius * 0.86, 64), stripe), hw + 0.007);
    face(new THREE.Mesh(new THREE.RingGeometry(radius * 0.885, radius * 0.9, 64), stripe), hw + 0.007);
    // wheel cover: a shallow dish with a painted ring
    const dish = new THREE.Mesh(new THREE.SphereGeometry(rIn, 32, 8, 0, Math.PI * 2, 0, 0.42), cover);
    dish.rotation.x = s > 0 ? Math.PI / 2 : -Math.PI / 2;
    dish.position.z = s * (hw - 0.02 - rIn * Math.cos(0.42));
    dish.scale.set(1, 1, 1);
    g.add(dish);
    face(new THREE.Mesh(new THREE.RingGeometry(rIn * 0.86, rIn * 0.94, 48), coverRing), hw - 0.02 + 0.004);
    face(new THREE.Mesh(new THREE.CircleGeometry(rIn * 0.16, 20), rubber), hw - 0.02 + 0.016);
  }
  return g;
}

// ---------------------------------------------------------------- the shell
// The body is ONE surface: every cross-section is a designed profile that
// carries the tub, the sidepod shoulder and the undercut together, so the
// nose flows into the pods and the pods into the coke bottle with no seams.
interface Sec {
  x: number;
  ty: number; td: number; tw: number; // tub top height, shoulder drop, tub half-width
  pw: number; ph: number; pr: number; // pod half-width, pod top height, pod shoulder roundness
  yb: number; bw: number; uh: number; // bottom height, bottom half-width, undercut height
}

function profile(s: Sec): [number, number][] {
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const R: [number, number][] = [
    [0, s.ty],
    [s.tw * 0.72, s.ty - s.td * 0.18],
    [s.tw, s.ty - s.td],
    [s.tw + 0.3 * (s.pw - s.tw), mix(s.ty - s.td, s.ph, 0.82)],
    [s.tw + 0.72 * (s.pw - s.tw), s.ph],
    [s.pw, s.ph - s.pr],
    [mix(s.bw, s.pw, 0.72), s.yb + s.uh],
    [s.bw, s.yb],
    [0, s.yb],
  ];
  // right half top→bottom, then the mirror bottom→top (axis points not repeated)
  return [...R, ...R.slice(1, -1).reverse().map(([z, y]) => [-z, y] as [number, number])];
}

function shell(secs: Sec[], perSeg = 5, along = 4): THREE.BufferGeometry {
  // resample sections along x for smooth longitudinal flow
  const keys = ["x", "ty", "td", "tw", "pw", "ph", "pr", "yb", "bw", "uh"] as const;
  const st: Sec[] = [];
  for (let i = 0; i < secs.length - 1; i++) {
    const p0 = secs[Math.max(0, i - 1)], p1 = secs[i], p2 = secs[i + 1], p3 = secs[Math.min(secs.length - 1, i + 2)];
    for (let q = 0; q < along; q++) {
      const t = q / along, t2 = t * t, t3 = t2 * t;
      const o: any = {};
      for (const k of keys) { const a = p0[k], b = p1[k], c = p2[k], d = p3[k]; o[k] = 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3); }
      st.push(o);
    }
  }
  st.push(secs[secs.length - 1]);
  const ring = (s: Sec) => {
    const c = new THREE.CatmullRomCurve3(profile(s).map(([z, y]) => new THREE.Vector3(0, y, z)), true, "centripetal");
    const n = profile(s).length * perSeg;
    return c.getSpacedPoints(n).slice(0, n);
  };
  const rings = st.map((s) => ({ x: s.x, pts: ring(s) }));
  const seg = rings[0].pts.length;
  const pos: number[] = [], idx: number[] = [];
  for (const r of rings) for (const p of r.pts) pos.push(r.x, p.y, p.z);
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < seg; j++) {
    const a = i * seg + j, b = i * seg + ((j + 1) % seg), c = (i + 1) * seg + j, d = (i + 1) * seg + ((j + 1) % seg);
    idx.push(a, c, b, b, c, d);
  }
  for (const [ri, flip] of [[0, false], [rings.length - 1, true]] as const) {
    const r = rings[ri];
    const ci = pos.length / 3;
    const cy = r.pts.reduce((a, p) => a + p.y, 0) / seg;
    pos.push(r.x, cy, 0);
    for (let j = 0; j < seg; j++) { const a = ri * seg + j, b = ri * seg + ((j + 1) % seg); if (flip) idx.push(ci, a, b); else idx.push(ci, b, a); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Soft contact shadow, so the car sits on the paper instead of floating over it. */
let blobTex: THREE.Texture | null = null;
function contactShadow() {
  if (!blobTex) {
    const c = document.createElement("canvas");
    c.width = 64; c.height = 256;
    const g = c.getContext("2d")!;
    const grd = g.createRadialGradient(32, 128, 4, 32, 128, 128);
    grd.addColorStop(0, "rgba(40,30,20,0.55)"); grd.addColorStop(0.35, "rgba(40,30,20,0.3)"); grd.addColorStop(1, "rgba(40,30,20,0)");
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.scale(0.25, 1); g.translate(96, 0);
    g.fillStyle = grd; g.fillRect(-96, 0, 256, 256);
    blobTex = new THREE.CanvasTexture(c);
  }
  const m = new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, toneMapped: false });
  m.userData.outlineParameters = { visible: false };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 6.4), m);
  mesh.rotation.x = -Math.PI / 2; mesh.rotation.z = Math.PI / 2;
  mesh.position.set(-0.05, 0.004, 0);
  mesh.renderOrder = -1;
  mesh.name = "contact";
  return mesh;
}

/** Build a car. Returns a group in the car frame; userData.wheels spin, userData.radius is the tyre radius. */
export function buildCar(spec: CarSpec): THREE.Group {
  const l = liveryFor(spec.team, spec.color, spec.year);
  const car = new THREE.Group();
  const paint = paintMaterial(l);
  const flat = (color: string, rough = 0.45, cc = 0.6) => new THREE.MeshPhysicalMaterial({ color, roughness: rough, metalness: 0.05, clearcoat: cc, clearcoatRoughness: 0.12 });
  const solidA = flat(l.a, l.matte ? 0.5 : 0.28, l.matte ? 0.2 : 1);
  const wingC = flat(l.wing, 0.3, 1), finC = flat(l.fin, 0.3, 1), tipC = flat(l.tip, 0.28, 1);
  const carbon = new THREE.MeshPhysicalMaterial({ color: "#1a1b1f", roughness: 0.38, metalness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.2 });
  const floorM = new THREE.MeshStandardMaterial({ color: "#121215", roughness: 0.6 });
  const black = new THREE.MeshStandardMaterial({ color: "#060607", roughness: 0.9 });
  const rubber = new THREE.MeshPhysicalMaterial({ color: "#1b1b1e", roughness: 0.62, clearcoat: 0.15, clearcoatRoughness: 0.6 });
  const stripe = new THREE.MeshStandardMaterial({ color: spec.tyre, roughness: 0.45, side: THREE.DoubleSide });
  const cover = new THREE.MeshPhysicalMaterial({ color: "#2b2d33", roughness: 0.28, metalness: 0.6, clearcoat: 1, side: THREE.DoubleSide });
  const ring = new THREE.MeshPhysicalMaterial({ color: l.a, roughness: 0.3, clearcoat: 1, side: THREE.DoubleSide });
  const helmet = flat(l.helmet, 0.2, 1), helmet2 = flat(l.helmet2, 0.2, 1);
  const visor = new THREE.MeshPhysicalMaterial({ color: "#1a1e28", roughness: 0.05, metalness: 0.7, clearcoat: 1 });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, cast = true) => { const me = new THREE.Mesh(g, m); me.castShadow = cast; car.add(me); return me; };

  // ---- the shell: nose, tub, sidepods and coke bottle in one surface
  const S = (x: number, ty: number, td: number, tw: number, pw: number, ph: number, pr: number, yb: number, bw: number, uh: number): Sec => ({ x, ty, td, tw, pw, ph, pr, yb, bw, uh });
  const body = add(shell([
    S(3.0, 0.25, 0.02, 0.045, 0.05, 0.215, 0.02, 0.17, 0.035, 0.015),
    S(2.75, 0.3, 0.03, 0.075, 0.08, 0.25, 0.03, 0.175, 0.06, 0.025),
    S(2.35, 0.38, 0.045, 0.11, 0.118, 0.3, 0.04, 0.18, 0.09, 0.035),
    S(1.9, 0.47, 0.06, 0.145, 0.155, 0.37, 0.05, 0.17, 0.12, 0.05),
    S(1.45, 0.58, 0.075, 0.185, 0.2, 0.44, 0.06, 0.15, 0.15, 0.06),
    S(1.05, 0.68, 0.085, 0.225, 0.25, 0.5, 0.07, 0.12, 0.18, 0.08),
    S(0.72, 0.74, 0.09, 0.255, 0.42, 0.56, 0.08, 0.1, 0.22, 0.15),
    S(0.42, 0.76, 0.1, 0.275, 0.58, 0.585, 0.09, 0.09, 0.28, 0.21),
    S(-0.05, 0.77, 0.1, 0.285, 0.6, 0.565, 0.1, 0.09, 0.3, 0.22),
    S(-0.55, 0.74, 0.1, 0.27, 0.53, 0.5, 0.1, 0.09, 0.28, 0.19),
    S(-1.05, 0.67, 0.09, 0.235, 0.43, 0.42, 0.09, 0.1, 0.24, 0.15),
    S(-1.55, 0.57, 0.075, 0.195, 0.31, 0.35, 0.07, 0.12, 0.19, 0.1),
    S(-2.0, 0.49, 0.06, 0.15, 0.2, 0.32, 0.05, 0.15, 0.13, 0.06),
    S(-2.4, 0.43, 0.04, 0.1, 0.11, 0.33, 0.03, 0.22, 0.08, 0.03),
    S(-2.62, 0.39, 0.02, 0.05, 0.055, 0.33, 0.02, 0.28, 0.04, 0.01),
  ]), paint);
  body.name = "tub";

  // ---- engine cover with airbox, flowing out of the shell behind the driver
  const cover1 = add(loft(smooth([
    { x: 0.2, w: 0.16, h: 0.02, y: 0.765 },
    { x: -0.05, w: 0.3, h: 0.22, y: 0.84, n: 3 },
    { x: -0.4, w: 0.32, h: 0.4, y: 0.85, n: 3.2 },
    { x: -0.9, w: 0.27, h: 0.36, y: 0.8, n: 3 },
    { x: -1.45, w: 0.18, h: 0.22, y: 0.7 },
    { x: -2.0, w: 0.08, h: 0.06, y: 0.58 },
  ], 4), 40), paint);
  cover1.name = "cover";
  // airbox mouth: a recessed dark ellipse
  const intake = add(new THREE.CircleGeometry(0.1, 32), black, false);
  intake.position.set(-0.02, 0.92, 0); intake.rotation.y = Math.PI / 2; intake.scale.set(1.1, 0.75, 1);
  const tcam = add(new THREE.CapsuleGeometry(0.03, 0.12, 4, 12), flat(spec.tcam === "yellow" ? "#f6d200" : "#141414", 0.3, 1));
  tcam.rotation.z = Math.PI / 2; tcam.position.set(-0.25, 1.06, 0);
  // fin: a clean swept blade
  add(plate([[-0.75, 1.0], [-1.0, 1.02], [-2.35, 0.94], [-2.4, 0.7], [-1.4, 0.8]], 0.014), finC);

  // ---- sidepod intakes: rounded slots set into the pod shoulders
  const slot = new THREE.Shape();
  { const w = 0.15, h = 0.11, r = 0.04; slot.moveTo(-w / 2 + r, -h / 2); slot.lineTo(w / 2 - r, -h / 2); slot.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r); slot.lineTo(w / 2, h / 2 - r); slot.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2); slot.lineTo(-w / 2 + r, h / 2); slot.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r); slot.lineTo(-w / 2, -h / 2 + r); slot.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2); }
  for (const side of [-1, 1]) {
    const m = add(new THREE.ShapeGeometry(slot, 6), black, false);
    m.position.set(0.7, 0.53, side * 0.36); m.rotation.y = Math.PI / 2 + side * 0.55; m.scale.set(1.25, 1.2, 1);
    // mirrors: wide housings sitting low on the pod shoulders
    add(loft(smooth([
      { x: 0.6, w: 0.04, h: 0.02, y: 0.68, z: side * 0.47 },
      { x: 0.54, w: 0.2, h: 0.07, y: 0.68, z: side * 0.48, n: 3.4 },
      { x: 0.42, w: 0.2, h: 0.07, y: 0.68, z: side * 0.48, n: 3.4 },
      { x: 0.39, w: 0.16, h: 0.05, y: 0.68, z: side * 0.48, n: 3 },
    ], 3), 24), solidA);
    add(rod([0.47, 0.58, side * 0.44], [0.47, 0.66, side * 0.47], 0.015, 0.02), solidA);
  }

  // ---- floor: a dark ground-effect tray, tucked under the body
  add(floor([
    [1.25, -0.22], [0.95, -0.5], [0.7, -0.66], [-1.3, -0.68], [-1.55, -0.5], [-2.45, -0.46],
    [-2.45, 0.46], [-1.55, 0.5], [-1.3, 0.68], [0.7, 0.66], [0.95, 0.5], [1.25, 0.22],
  ], 0.035), floorM).position.y = 0.045;
  add(plate([[-1.75, 0.08], [-2.62, 0.32], [-2.62, 0.35], [-1.75, 0.115]], 0.9), floorM);

  // ---- front wing: three clean elements, spoon-shaped, solid endplates
  for (let i = 0; i < 3; i++) {
    const span = 1.86 - i * 0.06;
    const e = add(spoon(aerofoil(0.28 - i * 0.05, 0.11, span, 0.12), 0.06 + i * 0.04, span / 2), i === 2 ? wingC : i === 1 ? solidA : carbon);
    e.position.set(3.12 - i * 0.13, 0.09 + i * 0.065, 0);
    e.rotation.z = -0.06 - i * 0.2;
  }
  for (const side of [-1, 1]) {
    const ep = add(plate([[3.14, 0.05], [2.64, 0.05], [2.6, 0.22], [2.76, 0.32], [3.04, 0.32], [3.15, 0.2]], 0.02), solidA);
    ep.position.z = side * 0.93;
  }
  add(loft([{ x: 3.06, w: 0.08, h: 0.06, y: 0.2, n: 2.2 }, { x: 2.86, w: 0.11, h: 0.09, y: 0.215, n: 2.4 }], 24), tipC).name = "tip";

  // ---- rear wing: deep mainplane, accent flap, sculpted endplates on one pylon
  const main = add(aerofoil(0.34, 0.11, 1.02, 0.12), carbon);
  main.position.set(-2.6, 0.88, 0); main.rotation.z = -0.18;
  const flap = add(aerofoil(0.22, 0.1, 1.02, 0.1), wingC);
  flap.position.set(-2.86, 0.99, 0); flap.rotation.z = -0.45;
  for (const side of [-1, 1]) {
    const ep = add(plate([[-2.42, 0.36], [-2.38, 0.8], [-2.5, 1.06], [-2.7, 1.12], [-3.06, 1.12], [-3.08, 0.72], [-2.8, 0.36]], 0.024), solidA);
    ep.position.z = side * 0.52;
  }
  add(plate([[-2.05, 0.5], [-2.2, 0.5], [-2.62, 0.92], [-2.5, 0.92]], 0.03), carbon);
  const lampM = new THREE.MeshBasicMaterial({ color: "#ff2b1f", toneMapped: false });
  const lamp = add(new THREE.BoxGeometry(0.02, 0.05, 0.14), lampM, false);
  lamp.position.set(-2.63, 0.36, 0); lamp.name = "rainlight";

  // ---- cockpit, driver, halo
  const hole = add(new THREE.CircleGeometry(0.5, 40), black, false);
  hole.rotation.x = -Math.PI / 2; hole.scale.set(0.6, 0.4, 1); hole.position.set(0.25, 0.772, 0);
  const head = add(new THREE.SphereGeometry(0.13, 40, 28), helmet);
  head.position.set(0.14, 0.83, 0); head.scale.set(1.12, 0.95, 0.92);
  const band = add(new THREE.SphereGeometry(0.1315, 40, 6, 0, Math.PI * 2, 0.55, 0.38), helmet2);
  band.position.copy(head.position); band.scale.copy(head.scale);
  const vis = add(new THREE.SphereGeometry(0.133, 32, 12, -0.95, 1.9, 1.12, 0.48), visor, false);
  vis.position.copy(head.position); vis.scale.copy(head.scale);
  add(tube([[-0.2, 0.77, 0.32], [-0.1, 0.93, 0.31], [0.2, 0.98, 0.26], [0.52, 0.97, 0.1], [0.6, 0.97, 0], [0.52, 0.97, -0.1], [0.2, 0.98, -0.26], [-0.1, 0.93, -0.31], [-0.2, 0.77, -0.32]], 0.033), solidA);
  add(tube([[0.6, 0.97, 0], [0.7, 0.9, 0], [0.84, 0.76, 0]], 0.033), solidA);

  // ---- wheels: big, clean, with covers; suspension as two slim blades
  const FX = 1.78, RX = -1.78, R = 0.37;
  const wheels: THREE.Group[] = [];
  for (const [x, z, w] of [[FX, 0.8, 0.32], [RX, 0.79, 0.42]] as const) {
    for (const side of [-1, 1]) {
      const wh = wheel(R, w, stripe, rubber, cover, ring);
      wh.position.set(x, R, side * z);
      wh.name = "wheel";
      car.add(wh); wheels.push(wh);
      const hub = side * (z - w / 2 - 0.03), inner = side * 0.22;
      add(rod([x + 0.12, 0.5, inner], [x, 0.45, hub], 0.016), carbon);
      add(rod([x - 0.12, 0.5, inner], [x, 0.45, hub], 0.016), carbon);
      add(rod([x + 0.1, 0.24, inner], [x, 0.26, hub], 0.016), carbon);
    }
  }

  car.add(contactShadow());

  // ---- race numbers: decals on the nose and both sides of the engine cover
  if (spec.number != null) {
    car.updateMatrixWorld(true);
    const tex = numberTexture(spec.number, l.num, numberEdge(l));
    const dm = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.3, polygonOffset: true, polygonOffsetFactor: -4, depthWrite: false });
    const decal = (mesh: THREE.Mesh, p: THREE.Vector3, r: THREE.Euler, s: number, depth: number) => {
      const d = new THREE.Mesh(new DecalGeometry(mesh, p, r, new THREE.Vector3(s, s, depth)), dm);
      d.renderOrder = 2;
      car.add(d);
    };
    decal(body, new THREE.Vector3(2.1, 0.5, 0), new THREE.Euler(-Math.PI / 2, 0, Math.PI / 2), 0.28, 0.3);
    decal(cover1, new THREE.Vector3(-0.85, 0.82, 0.12), new THREE.Euler(0, 0, 0), 0.32, 0.14);
    decal(cover1, new THREE.Vector3(-0.85, 0.82, -0.12), new THREE.Euler(0, Math.PI, 0), 0.32, 0.14);
  }

  car.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) m.userData.outlineParameters = { visible: false }; });
  car.userData.wheels = wheels;
  car.userData.radius = R;
  car.userData.livery = l;
  return car;
}

function numberEdge(l: Livery) {
  const c = new THREE.Color(l.num);
  return c.getHSL({ h: 0, s: 0, l: 0 }).l > 0.5 ? "rgba(0,0,0,0.55)" : "rgba(255,255,255,0.35)";
}
