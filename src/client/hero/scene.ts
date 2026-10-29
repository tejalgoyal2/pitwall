// The home-page opening shot.
//
// A real moment: Las Vegas 2023, lap 37, Verstappen passes Leclerc for the
// lead. The circuit is built from the OpenF1 GPS trace. The camera starts as
// a low chase cam, swings round to a head-on tracking shot as the pass
// happens, then cranes up into a top-down map of the whole circuit, where the
// real race carries on from the timing data. The pass itself is choreographed
// (linearly interpolated timing data can't resolve a pass in metres); from the
// crane onward every car is exactly where the data says it is.
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import type { RacePack } from "../../shared/types";
import { COMPOUND_COLOR } from "../../shared/types";
import { progressAt } from "../../shared/state";
import { buildCar, LIVERY } from "./car";

export interface HeroHandle { dispose(): void; replay(): void; skip(): void }
export interface HeroOptions {
  pack: RacePack;
  canvas: HTMLCanvasElement;
  overlay: HTMLElement;          // positioned layer for name tags + lower third
  lengthM: number;               // real circuit length
  lap: number;                   // lap being run when the shot starts (1-based)
  hunter: string; hunted: string; // driver codes
  reduced?: boolean;             // prefers-reduced-motion: start on the map
  onPhase?: (p: "chase" | "crane" | "map") => void;
  layout: () => "wide" | "tall";
}

// ---------------------------------------------------------------- timing (s)
const T_SWING = [2.9, 4.7] as const;
const T_CRANE = [6.6, 11.2] as const;
const RATE_CHASE = 1.2, RATE_MAP = 3.2; // replay speed vs real time

const sm = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function keys(k: [number, number][], x: number) {
  if (x <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) if (x <= k[i][0]) { const u = sm(k[i - 1][0], k[i][0], x); return lerp(k[i - 1][1], k[i][1], u); }
  return k[k.length - 1][1];
}
// VER minus LEC along the track (m) and lateral lines (m, + = right)
const GAP: [number, number][] = [[0, -15], [2.4, -7.5], [3.4, -4.8], [4.6, -0.8], [5.7, 4.5], [6.8, 9], [8.6, 11]];
const LAT_HUNTER: [number, number][] = [[0, 1.6], [1.9, 1.6], [3.2, -2.3], [5.8, -2.3], [7.2, 1.1]];
const LAT_HUNTED: [number, number][] = [[0, 1.6], [5.4, 1.9], [7.2, 1.6]];

// ---------------------------------------------------------------- track
interface Track { n: number; ds: number; L: number; px: Float32Array; pz: Float32Array; tx: Float32Array; tz: Float32Array; curv: Float32Array; center: THREE.Vector3; axis: THREE.Vector3; ext: [number, number] }

function buildTrack(pts: [number, number][], lengthM: number): Track {
  let raw = 0;
  for (let i = 1; i < pts.length; i++) raw += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  raw += Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]);
  const k = lengthM / raw;
  const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3((x - cx) * k, 0, (y - cy) * k)), true, "centripetal");
  const L = curve.getLength();
  const n = Math.round(L / 2);
  const sp = curve.getSpacedPoints(n);
  const px = new Float32Array(n), pz = new Float32Array(n), tx = new Float32Array(n), tz = new Float32Array(n), curv = new Float32Array(n);
  for (let i = 0; i < n; i++) { px[i] = sp[i].x; pz[i] = sp[i].z; }
  for (let i = 0; i < n; i++) {
    const a = (i - 2 + n) % n, b = (i + 2) % n;
    const dx = px[b] - px[a], dz = pz[b] - pz[a], d = Math.hypot(dx, dz) || 1;
    tx[i] = dx / d; tz[i] = dz / d;
  }
  // curvature (heading change per metre), smoothed over ±20 m
  const raw2 = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const j = (i + 3) % n;
    let d = Math.atan2(tz[j], tx[j]) - Math.atan2(tz[i], tx[i]);
    d = Math.atan2(Math.sin(d), Math.cos(d));
    raw2[i] = Math.abs(d) / (6 * (L / n));
  }
  for (let i = 0; i < n; i++) { let s = 0; for (let o = -10; o <= 10; o++) s = Math.max(s, raw2[(i + o + n) % n]); curv[i] = s; }
  // principal axis, so the map lies landscape on wide screens
  let sxx = 0, szz = 0, sxz = 0;
  for (let i = 0; i < n; i++) { sxx += px[i] * px[i]; szz += pz[i] * pz[i]; sxz += px[i] * pz[i]; }
  const th = 0.5 * Math.atan2(2 * sxz, sxx - szz);
  const axis = new THREE.Vector3(Math.cos(th), 0, Math.sin(th));
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (let i = 0; i < n; i++) { const u = px[i] * axis.x + pz[i] * axis.z, v = -px[i] * axis.z + pz[i] * axis.x; a0 = Math.min(a0, u); a1 = Math.max(a1, u); b0 = Math.min(b0, v); b1 = Math.max(b1, v); }
  const center = new THREE.Vector3(axis.x * (a0 + a1) / 2 - axis.z * (b0 + b1) / 2, 0, axis.z * (a0 + a1) / 2 + axis.x * (b0 + b1) / 2);
  return { n, ds: L / n, L, px, pz, tx, tz, curv, center, axis, ext: [a1 - a0, b1 - b0] };
}

/** Point at arc length s (m, any real) with lateral offset (m, + = right of travel). */
function along(tr: Track, s: number, lat: number, out: { x: number; z: number; hx: number; hz: number }) {
  const f = (((s / tr.ds) % tr.n) + tr.n) % tr.n;
  const i = Math.floor(f), j = (i + 1) % tr.n, u = f - i;
  const hx = lerp(tr.tx[i], tr.tx[j], u), hz = lerp(tr.tz[i], tr.tz[j], u);
  const hl = Math.hypot(hx, hz) || 1;
  out.hx = hx / hl; out.hz = hz / hl;
  // right of travel in a Y-up world: (-hz, hx)
  out.x = lerp(tr.px[i], tr.px[j], u) - out.hz * lat;
  out.z = lerp(tr.pz[i], tr.pz[j], u) + out.hx * lat;
  return out;
}

// ---------------------------------------------------------------- materials
const TRACK_VS = /* glsl */ `
attribute vec2 aCenter; attribute vec2 aNormal; attribute float aSide; attribute float aDist; attribute float aCurv;
uniform float uHalf; uniform float uExtra;
varying float vLat; varying float vDist; varying float vCurv; varying vec2 vW;
void main(){
  float w = uHalf + uExtra;
  vec2 p = aCenter + aNormal * aSide * w;
  vLat = aSide * w; vDist = aDist; vCurv = aCurv; vW = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p.x, 0.0, p.y, 1.0);
}`;
const TRACK_FS = /* glsl */ `
uniform float uHalf; uniform float uMap; uniform float uTime;
varying float vLat; varying float vDist; varying float vCurv; varying vec2 vW;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y); }
void main(){
  float a = abs(vLat);
  // ---- broadcast look: asphalt, white edge lines, kerbs in corners, rubbered racing line
  float grain = n2(vW * 3.1) * 0.5 + n2(vW * 0.35) * 0.5;
  vec3 asphalt = vec3(0.016, 0.017, 0.02) + grain * 0.014;
  float line = smoothstep(uHalf - 0.42, uHalf - 0.36, a) * (1. - smoothstep(uHalf - 0.06, uHalf, a));
  vec3 col = mix(asphalt, vec3(0.42), line);
  float rub = 1. - smoothstep(0.0, 2.6, abs(vLat - 1.4));
  col *= 1. - rub * 0.18;
  if (a > uHalf) {
    float kerb = step(0.012, vCurv) * (1. - step(uHalf + 1.5, a));
    float stripe = step(0.5, fract(vDist / 3.0));
    vec3 k = mix(vec3(0.42, 0.015, 0.012), vec3(0.5), stripe);
    vec3 runoff = vec3(0.01, 0.011, 0.013) + grain * 0.008;
    col = mix(runoff, k, kerb);
  }
  // ---- map look: soft graphite ribbon, bright core
  float core = 1. - smoothstep(uHalf * 0.15, uHalf * 0.55, a);
  float edge = smoothstep(uHalf * 0.55, uHalf * 0.9, a) * (1. - smoothstep(uHalf * 0.9, uHalf + 0.001, a));
  vec3 mapc = vec3(0.028, 0.03, 0.036) + core * vec3(0.012) + edge * vec3(0.1, 0.105, 0.115);
  float mapA = 1. - smoothstep(uHalf, uHalf * 1.02 + 0.01, a);
  gl_FragColor = vec4(mix(col, mapc, uMap), mix(1.0, mapA, uMap));
  #include <colorspace_fragment>
}`;

function trackMesh(tr: Track, extra: number) {
  const n = tr.n;
  const c = new Float32Array((n + 1) * 2 * 2), no = new Float32Array((n + 1) * 2 * 2), sd = new Float32Array((n + 1) * 2), di = new Float32Array((n + 1) * 2), cu = new Float32Array((n + 1) * 2);
  const idx: number[] = [];
  for (let k = 0; k <= n; k++) {
    const i = k % n;
    for (let s = 0; s < 2; s++) {
      const v = k * 2 + s;
      c[v * 2] = tr.px[i]; c[v * 2 + 1] = tr.pz[i];
      no[v * 2] = -tr.tz[i]; no[v * 2 + 1] = tr.tx[i];
      sd[v] = s ? 1 : -1; di[v] = k * tr.ds; cu[v] = tr.curv[i];
    }
    if (k < n) { const a = k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array((n + 1) * 2 * 3), 3));
  g.setAttribute("aCenter", new THREE.BufferAttribute(c, 2));
  g.setAttribute("aNormal", new THREE.BufferAttribute(no, 2));
  g.setAttribute("aSide", new THREE.BufferAttribute(sd, 1));
  g.setAttribute("aDist", new THREE.BufferAttribute(di, 1));
  g.setAttribute("aCurv", new THREE.BufferAttribute(cu, 1));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const m = new THREE.ShaderMaterial({
    vertexShader: TRACK_VS, fragmentShader: TRACK_FS, transparent: true, depthWrite: false,
    uniforms: { uHalf: { value: 7.5 }, uExtra: { value: extra }, uMap: { value: 0 }, uTime: { value: 0 } },
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  return mesh;
}

/** A vertical ribbon following the track at a lateral offset (walls, fences). */
function wallMesh(tr: Track, lat: number, h: number, mat: THREE.Material) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const o = { x: 0, z: 0, hx: 0, hz: 0 };
  for (let k = 0; k <= tr.n; k++) {
    along(tr, k * tr.ds, lat, o);
    pos.push(o.x, 0, o.z, o.x, h, o.z);
    uv.push(k * tr.ds, 0, k * tr.ds, 1);
    if (k < tr.n) { const a = k * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  return m;
}

function softDot(size = 64, inner = 0.0) {
  const c = document.createElement("canvas"); c.width = c.height = size;
  const x = c.getContext("2d")!;
  const g = x.createRadialGradient(size / 2, size / 2, size * inner, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.35, "rgba(255,255,255,.55)"); g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g; x.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Top-down silhouette of a car (5.6 m long), used for the field on the map. */
function silhouette(color: string) {
  const g = new THREE.Group();
  const body = new THREE.Shape();
  const P: [number, number][] = [
    [2.82, 0.06], [1.6, 0.2], [1.0, 0.27], [0.62, 0.32], [0.48, 0.74], [-0.55, 0.76], [-1.35, 0.6], [-1.9, 0.38], [-2.5, 0.22],
    [-2.5, -0.22], [-1.9, -0.38], [-1.35, -0.6], [-0.55, -0.76], [0.48, -0.74], [0.62, -0.32], [1.0, -0.27], [1.6, -0.2], [2.82, -0.06],
  ];
  body.moveTo(P[0][0], P[0][1]); for (const p of P.slice(1)) body.lineTo(p[0], p[1]);
  const mk = (s: THREE.Shape | THREE.Shape[], m: THREE.Material, y: number) => { const me = new THREE.Mesh(new THREE.ShapeGeometry(s), m); me.rotation.x = Math.PI / 2; me.position.y = y; g.add(me); return me; };
  const rect = (x0: number, x1: number, z0: number, z1: number) => { const s = new THREE.Shape(); s.moveTo(x0, z0); s.lineTo(x1, z0); s.lineTo(x1, z1); s.lineTo(x0, z1); s.closePath(); return s; };
  const paint = new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide });
  const dark = new THREE.MeshBasicMaterial({ color: "#050506", transparent: true, side: THREE.DoubleSide });
  const outline = new THREE.MeshBasicMaterial({ color: "#000", transparent: true, opacity: 0.6, side: THREE.DoubleSide });
  const o = mk(body, outline, 0.02); o.scale.set(1.12, 1.25, 1);
  mk(body, paint, 0.05);
  mk([rect(2.72, 3.08, -0.96, 0.96)], paint, 0.06);
  mk([rect(-2.98, -2.46, -0.54, 0.54)], paint, 0.06);
  mk([rect(1.44, 2.16, 0.62, 0.94), rect(1.44, 2.16, -0.94, -0.62), rect(-2.18, -1.46, 0.56, 0.96), rect(-2.18, -1.46, -0.96, -0.56)], dark, 0.07);
  const head = new THREE.Mesh(new THREE.CircleGeometry(0.16, 16), dark); head.rotation.x = -Math.PI / 2; head.position.set(0.05, 0.08, 0); g.add(head);
  g.userData.mats = [paint, dark, outline];
  return g;
}

/** Night-race reflections: a dark box with rows of floodlights overhead and a warm city glow. */
function nightEnv() {
  const env = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(200, 60, 200), new THREE.MeshBasicMaterial({ color: 0x040507, side: THREE.BackSide }));
  env.add(room);
  const strip = (w: number, d: number, color: number, x: number, y: number, z: number, rx = Math.PI / 2) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.rotation.x = rx; env.add(m);
  };
  for (let i = -3; i <= 3; i++) { strip(4, 120, 0xfff0dc, i * 14, 28, 0); }
  strip(200, 6, 0x6b4a32, 0, 2, -98, 0); strip(200, 6, 0x34405a, 0, 2, 98, 0);
  strip(90, 3, 0xffffff, 0, 12, -97, 0);
  return env;
}

// ---------------------------------------------------------------- the scene
export function createHero(o: HeroOptions): HeroHandle {
  const { pack, canvas, overlay } = o;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  const small = Math.min(innerWidth, innerHeight) < 600;
  renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x07080b, 0.0042);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(nightEnv(), 0.03).texture;
  scene.environmentIntensity = 0.9;

  const camera = new THREE.PerspectiveCamera(46, 1, 0.3, 30000);
  const hemi = new THREE.HemisphereLight(0x8090b8, 0x0b0a08, 0.55);
  const key = new THREE.DirectionalLight(0xffe6c8, 2.4);
  key.position.set(-40, 80, 30);
  const rim = new THREE.DirectionalLight(0x9fc4ff, 1.4);
  rim.position.set(50, 30, -60);
  scene.add(hemi, key, rim);

  // ---- track + environment
  const tr = buildTrack(pack.track, o.lengthM);
  const HALF = 7.5;
  const track = trackMesh(tr, 6);
  track.renderOrder = 1;
  scene.add(track);
  const glowMat = new THREE.ShaderMaterial({
    vertexShader: TRACK_VS,
    fragmentShader: /* glsl */ `uniform float uHalf; uniform float uMap; varying float vLat; void main(){ float a=abs(vLat)/uHalf; gl_FragColor=vec4(vec3(0.55,0.6,0.7), (1.-smoothstep(0.,1.,a))*0.16*uMap); }`,
    uniforms: { uHalf: { value: 30 }, uExtra: { value: 0 }, uMap: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const glow = new THREE.Mesh(track.geometry, glowMat);
  glow.frustumCulled = false; glow.renderOrder = 0;
  scene.add(glow);

  const ground = new THREE.Mesh(new THREE.CircleGeometry(9000, 64), new THREE.MeshStandardMaterial({ color: 0x060709, roughness: 1, transparent: true, depthWrite: false }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.05;
  scene.add(ground);

  const env = new THREE.Group();
  scene.add(env);
  const concrete = new THREE.MeshStandardMaterial({ color: 0x2a2c31, roughness: 0.9, transparent: true });
  const led = new THREE.MeshBasicMaterial({ color: 0xffe2b8, transparent: true });
  const fence = new THREE.MeshBasicMaterial({ color: 0x9aa4b8, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false });
  for (const side of [-1, 1]) {
    const lat = side * (HALF + 5.5);
    env.add(wallMesh(tr, lat, 1.05, concrete));
    const top = wallMesh(tr, lat, 0.06, led); top.position.y = 1.05; env.add(top);
    const f = wallMesh(tr, lat, 3.2, fence); f.position.y = 1.1; env.add(f);
  }
  // light towers: instanced poles + glowing heads, every 38 m both sides
  const nPost = Math.floor(tr.L / 38) * 2;
  const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.16, 11, 6), new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.7, transparent: true }), nPost);
  const lamp = new THREE.InstancedMesh(new THREE.BoxGeometry(1.6, 0.35, 0.7), new THREE.MeshBasicMaterial({ color: 0xfff1d8, transparent: true }), nPost);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const P = { x: 0, z: 0, hx: 0, hz: 0 };
  for (let i = 0; i < nPost; i++) {
    const side = i % 2 ? 1 : -1;
    along(tr, Math.floor(i / 2) * 38 + (side > 0 ? 19 : 0), side * (HALF + 7.2), P);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.atan2(P.hz, P.hx));
    m4.compose(v3.set(P.x, 5.5, P.z), q, one); pole.setMatrixAt(i, m4);
    m4.compose(v3.set(P.x - P.hz * side * 0.9 * -1, 11, P.z + P.hx * side * 0.9 * -1), q, one); lamp.setMatrixAt(i, m4);
  }
  env.add(pole, lamp);
  // the city: soft bokeh lights far from the track
  const nB = 900, bp = new Float32Array(nB * 3), bc = new Float32Array(nB * 3);
  const palette = [new THREE.Color(0xffc98a), new THREE.Color(0xff8a5c), new THREE.Color(0xa8c8ff), new THREE.Color(0xffe8c8), new THREE.Color(0xd59cff)];
  for (let i = 0; i < nB; i++) {
    along(tr, Math.random() * tr.L, (Math.random() < 0.5 ? -1 : 1) * (60 + Math.random() * 500), P);
    bp[i * 3] = P.x; bp[i * 3 + 1] = 4 + Math.pow(Math.random(), 2) * 160; bp[i * 3 + 2] = P.z;
    const c = palette[(Math.random() * palette.length) | 0]; bc[i * 3] = c.r; bc[i * 3 + 1] = c.g; bc[i * 3 + 2] = c.b;
  }
  const bg = new THREE.BufferGeometry();
  bg.setAttribute("position", new THREE.BufferAttribute(bp, 3));
  bg.setAttribute("color", new THREE.BufferAttribute(bc, 3));
  const bokeh = new THREE.Points(bg, new THREE.PointsMaterial({ size: 26, sizeAttenuation: false, map: softDot(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5 }));
  env.add(bokeh);

  // ---- cars
  const ciH = pack.cars.findIndex((c) => c.code === o.hunter), ciT = pack.cars.findIndex((c) => c.code === o.hunted);
  const shadowTex = softDot(64);
  const mkHero = (ci: number) => {
    const c = pack.cars[ci];
    const liv = { ...(LIVERY[c.team] ?? { body: c.color, accent: "#111", helmet: c.color, gloss: 0.6, tyre: "#fff" }) };
    liv.tyre = COMPOUND_COLOR[(c.cmp[o.lap - 1] ?? "M") as keyof typeof COMPOUND_COLOR] ?? liv.tyre;
    const g = new THREE.Group();
    const body = buildCar(liv);
    g.add(body);
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 2.7), new THREE.MeshBasicMaterial({ map: shadowTex, color: 0x000000, transparent: true, opacity: 0.85, depthWrite: false }));
    sh.rotation.x = -Math.PI / 2; sh.position.y = 0.01;
    g.add(sh);
    scene.add(g);
    return { g, body, ci };
  };
  const heroes = [mkHero(ciH), mkHero(ciT)];

  // field: silhouettes + trails for everyone (the two heroes get silhouettes too, for the map)
  const TRAIL = 46;
  const field = pack.cars.map((c, ci) => {
    const s = silhouette(c.color);
    scene.add(s);
    const tg = new THREE.BufferGeometry();
    tg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(TRAIL * 2 * 3), 3));
    tg.setAttribute("alpha", new THREE.BufferAttribute(new Float32Array(TRAIL * 2), 1));
    const ix: number[] = [];
    for (let k = 0; k < TRAIL - 1; k++) { const a = k * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    tg.setIndex(ix);
    const tm = new THREE.ShaderMaterial({
      vertexShader: `attribute float alpha; varying float vA; void main(){ vA=alpha; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `uniform vec3 uC; uniform float uO; varying float vA; void main(){ gl_FragColor=vec4(uC, vA*uO); }`,
      uniforms: { uC: { value: new THREE.Color(c.color) }, uO: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const trail = new THREE.Mesh(tg, tm);
    trail.frustumCulled = false;
    scene.add(trail);
    return { s, trail, hist: [] as { x: number; z: number; hx: number; hz: number }[], ci };
  });

  // ---- overlay: name tags + lower third
  overlay.innerHTML = "";
  const tag = (ci: number) => {
    const c = pack.cars[ci];
    const el = document.createElement("div");
    el.className = "hero-tag";
    el.style.setProperty("--team", c.color);
    const last = c.name.split(" ").slice(-1)[0].toUpperCase();
    const rest = last.startsWith(c.code) ? last.slice(c.code.length) : "";
    el.innerHTML = `<span class="ht-pos">1</span><span class="ht-name"><b>${c.code}</b><i>${rest}</i></span><span class="ht-tyre" style="--c:${COMPOUND_COLOR[(c.cmp[o.lap - 1] ?? "M") as keyof typeof COMPOUND_COLOR]}"></span>`;
    overlay.appendChild(el);
    return el;
  };
  const tags = [tag(ciH), tag(ciT)];
  const third = document.createElement("div");
  third.className = "hero-third";
  overlay.appendChild(third);
  const setThird = (() => { let last = ""; return (html: string) => { if (html !== last) { third.innerHTML = html; last = html; third.classList.toggle("on", !!html); } }; })();

  // ---- clock: start where the hunted car is just onto the long straight
  const lapIdx = o.lap - 1;
  const xT = pack.cars[ciT].x;
  const tStart = (xT[lapIdx - 1] as number) + 0.655 * ((xT[lapIdx] as number) - (xT[lapIdx - 1] as number));
  let tau = o.reduced ? T_CRANE[1] + 0.01 : 0, tData = tStart;
  if (o.reduced) tData = tStart + T_CRANE[1] * RATE_MAP;
  let last = performance.now(), raf = 0, running = true, phase = "";

  const sOf = (ci: number, t: number) => { const p = progressAt(pack, ci, t); return (p.lap + p.frac) * tr.L; };
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  const onMove = (e: PointerEvent) => { pointer.tx = (e.clientX / innerWidth) * 2 - 1; pointer.ty = (e.clientY / innerHeight) * 2 - 1; };
  addEventListener("pointermove", onMove, { passive: true });

  // ---- post
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.45, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloom.resolution.set(w / 2, h / 2);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  let visible = true;
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; }, { threshold: 0 });
  io.observe(canvas);

  // scratch
  const A = { x: 0, z: 0, hx: 0, hz: 0 }, B = { x: 0, z: 0, hx: 0, hz: 0 }, M = { x: 0, z: 0, hx: 0, hz: 0 };
  const camPos = new THREE.Vector3(), camTgt = new THREE.Vector3(), up = new THREE.Vector3(), tmp = new THREE.Vector3();
  const topUp = new THREE.Vector3(tr.axis.z, 0, -tr.axis.x); // screen-up so the long axis runs left→right
  const topRight = new THREE.Vector3(-topUp.z, 0, topUp.x);

  function topPose(outPos: THREE.Vector3, outTgt: THREE.Vector3) {
    const wide = o.layout() === "wide";
    const fov = THREE.MathUtils.degToRad(camera.fov);
    const aspect = camera.aspect;
    // fraction of the screen the map may use, and where its centre sits (NDC)
    const [fw, fh, cxN, cyN] = wide ? [0.48, 0.74, 0.43, 0.04] : [0.8, 0.5, 0, 0.0];
    const [ew, eh] = aspect >= 1 || !wide ? [tr.ext[0], tr.ext[1]] : [tr.ext[0], tr.ext[1]];
    const hNeed = Math.max(eh / 2 / fh, ew / 2 / fw / aspect) * 1.0;
    const H = hNeed / Math.tan(fov / 2);
    const halfH = H * Math.tan(fov / 2), halfW = halfH * aspect;
    outTgt.copy(tr.center).addScaledVector(topRight, -cxN * halfW).addScaledVector(topUp, -cyN * halfH);
    const scroll = Math.min(1, scrollY / Math.max(1, innerHeight));
    const tilt = 0.12 + pointer.y * 0.05 + scroll * 0.55;
    const yaw = pointer.x * 0.05;
    outPos.copy(outTgt).addScaledVector(topUp, -Math.sin(tilt) * H).add(tmp.set(0, Math.cos(tilt) * H, 0)).addScaledVector(topRight, Math.sin(yaw) * H);
    return H;
  }

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (!visible || !running || document.hidden) { last = now; return; }
    step(now);
  };
  const step = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    tau += dt;
    pointer.x += (pointer.tx - pointer.x) * 0.04; pointer.y += (pointer.ty - pointer.y) * 0.04;
    const rate = lerp(RATE_CHASE, RATE_MAP, sm(T_CRANE[0], T_CRANE[1], tau));
    tData += dt * rate;
    if (tData > (pack.cars[ciT].x[pack.laps - 3] ?? tData + 1)) { tData = tStart; tau = T_CRANE[1]; field.forEach((f) => (f.hist.length = 0)); } // loop before the flag
    const crane = ease(sm(T_CRANE[0], T_CRANE[1], tau));
    const mapW = sm(T_CRANE[0] + 1.2, T_CRANE[1] - 0.6, tau);
    const ph = tau < T_CRANE[0] ? "chase" : tau < T_CRANE[1] ? "crane" : "map";
    if (ph !== phase) { phase = ph; o.onPhase?.(ph as any); third.classList.toggle("map", ph === "map"); }

    // ---- hero car positions (choreographed offset that dissolves into the data)
    const dataH = sOf(ciH, tData), dataT = sOf(ciT, tData);
    const w = sm(T_CRANE[0] + 0.6, T_CRANE[1] - 0.8, tau);
    const sT = dataT;
    const sH = lerp(dataT + keys(GAP, tau), dataH, w);
    const latH = keys(LAT_HUNTER, tau) * (1 - w), latT = keys(LAT_HUNTED, tau) * (1 - w);
    along(tr, sH, latH, A); along(tr, sT, latT, B);
    const gapM = sH - sT;

    // ---- camera
    const fov = lerp(44, 30, crane);
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
    const sMid = (sH + sT) / 2;
    along(tr, sMid, (latH + latT) / 2, M);
    // chase → swing → head-on, all in the moving frame of the duel
    const sw = ease(sm(T_SWING[0], T_SWING[1], tau));
    const ax = lerp(A.x, M.x, sw), az = lerp(A.z, M.z, sw);
    const fx = lerp(A.hx, M.hx, sw), fz = lerp(A.hz, M.hz, sw);
    const rx = -fz, rz = fx;
    const th = lerp(Math.PI - 0.13, 2 * Math.PI - 0.36, sw);
    const R = lerp(9.6, 13.5, sw) - Math.sin(sw * Math.PI) * 2.6;
    const shake = (1 - crane) * 0.025;
    const lx = Math.cos(th) * R, lz = Math.sin(th) * R;
    camPos.set(ax + fx * lx + rx * lz, lerp(1.5, 0.82, sw) + Math.sin(sw * Math.PI) * 0.9 + Math.sin(tau * 31) * shake, az + fz * lx + rz * lz);
    const look = lerp(32, -2.5, sw);
    camTgt.set(ax + fx * look, lerp(0.75, 0.5, sw), az + fz * look);
    up.set(0, 1, 0);
    if (tau > T_CRANE[0]) {
      // Crane in polar form around a moving target: range grows log-linearly
      // (constant perceived zoom speed), pitch tips toward straight down, yaw
      // turns to the map's orientation, and the target only drifts from the
      // cars to the circuit centre once the whole track is in frame.
      const u = sm(T_CRANE[0], T_CRANE[1], tau);
      const tp = new THREE.Vector3(), tt = new THREE.Vector3();
      topPose(tp, tt);
      const d0 = tmp.copy(camPos).sub(camTgt);
      const r0 = d0.length(), p0 = Math.asin(d0.y / r0), y0 = Math.atan2(d0.z, d0.x);
      const d1 = new THREE.Vector3().copy(tp).sub(tt);
      const r1 = d1.length(), p1 = Math.asin(d1.y / r1), y1 = Math.atan2(d1.z, d1.x);
      let dy = y1 - y0; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      const r = Math.exp(lerp(Math.log(r0), Math.log(r1), ease(u)));
      const pitch = lerp(p0, p1, ease(sm(0, 0.75, u)));
      const yaw = y0 + dy * ease(sm(0.05, 0.9, u));
      camTgt.lerp(tt, ease(sm(0.35, 0.97, u)));
      camPos.set(camTgt.x + Math.cos(pitch) * Math.cos(yaw) * r, camTgt.y + Math.sin(pitch) * r, camTgt.z + Math.cos(pitch) * Math.sin(yaw) * r);
    }
    camera.position.copy(camPos);
    const near = Math.max(0.3, camPos.y * 0.02);
    if (Math.abs(camera.near - near) / near > 0.05) { camera.near = near; camera.updateProjectionMatrix(); }
    ground.visible = mapW < 0.99;
    // up vector: world-up while looking along the ground, the camera's own heading
    // as it pitches down, so the crane never rolls the horizon
    const dir = tmp.copy(camTgt).sub(camPos).normalize();
    const hd = new THREE.Vector3(dir.x, 0, dir.z);
    if (hd.lengthSq() > 1e-6) up.lerp(hd.normalize(), sm(0.25, 0.9, -dir.y)).normalize();
    camera.up.copy(up);
    camera.lookAt(camTgt);

    // world size of one screen pixel at the cars
    const dist = camera.position.distanceTo(tmp.set(M.x, 0, M.z));
    const wpp = (2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / Math.max(1, canvas.clientHeight);
    const icon = Math.max(1, (o.layout() === "wide" ? 30 : 24) * wpp / 5.6);

    // ---- place heroes: the real model grows into a map icon as the camera climbs
    heroes.forEach((h, k) => {
      const P2 = k === 0 ? A : B;
      h.g.position.set(P2.x, 0, P2.z);
      h.g.rotation.y = -Math.atan2(P2.hz, P2.hx);
      const s = Math.max(1, icon * sm(0.0, 1.0, mapW) + (1 - mapW));
      h.g.scale.setScalar(lerp(1, icon, mapW));
      void s;
      for (const wh of h.body.userData.wheels as THREE.Group[]) wh.rotation.z -= dt * rate * 60 / 0.36;
    });

    // ---- field on the map
    const fieldA = sm(T_CRANE[0] + 1.6, T_CRANE[1], tau);
    field.forEach((f) => {
      const isHero = f.ci === ciH || f.ci === ciT;
      const pr = progressAt(pack, f.ci, tData);
      const gone = pr.done;
      const P3 = isHero ? (f.ci === ciH ? A : B) : along(tr, (pr.lap + pr.frac) * tr.L, 0, { x: 0, z: 0, hx: 0, hz: 0 });
      f.s.visible = !gone && !isHero && fieldA > 0.001;
      f.s.position.set(P3.x, 0.3, P3.z);
      f.s.rotation.y = -Math.atan2(P3.hz, P3.hx);
      f.s.scale.setScalar(icon);
      for (const m of f.s.userData.mats as THREE.MeshBasicMaterial[]) m.opacity = fieldA * (m.color.getHex() === 0 ? 0.6 : 1);
      // trail
      const h0 = f.hist[0];
      if (h0 && Math.hypot(h0.x - P3.x, h0.z - P3.z) > 400) f.hist.length = 0; // teleport (seek, loop, pit exit): no streak
      f.hist.unshift({ x: P3.x, z: P3.z, hx: P3.hx, hz: P3.hz });
      if (f.hist.length > TRAIL) f.hist.length = TRAIL;
      const pos = f.trail.geometry.getAttribute("position") as THREE.BufferAttribute, al = f.trail.geometry.getAttribute("alpha") as THREE.BufferAttribute;
      const wTrail = icon * 0.62;
      for (let k = 0; k < TRAIL; k++) {
        const hp = f.hist[Math.min(k, f.hist.length - 1)];
        const u = k / (TRAIL - 1), ww = wTrail * (1 - u * 0.7);
        pos.setXYZ(k * 2, hp.x - hp.hz * ww, 0.15, hp.z + hp.hx * ww);
        pos.setXYZ(k * 2 + 1, hp.x + hp.hz * ww, 0.15, hp.z - hp.hx * ww);
        const a = (1 - u) * (1 - u) * 0.8;
        al.setX(k * 2, a); al.setX(k * 2 + 1, a);
      }
      pos.needsUpdate = true; al.needsUpdate = true;
      (f.trail.material as THREE.ShaderMaterial).uniforms.uO.value = gone ? 0 : (isHero ? mapW : fieldA);
    });

    // ---- environment crossfade to the map
    const envA = 1 - sm(T_CRANE[0] + 0.4, T_CRANE[0] + 2.6, tau);
    env.visible = envA > 0.01;
    concrete.opacity = envA; led.opacity = envA; fence.opacity = 0.08 * envA;
    (pole.material as THREE.MeshStandardMaterial).opacity = envA; (lamp.material as THREE.MeshBasicMaterial).opacity = envA;
    (bokeh.material as THREE.PointsMaterial).opacity = 0.5 * envA;
    const tu = (track.material as THREE.ShaderMaterial).uniforms;
    const halfMap = Math.max(HALF, 3.2 * wpp);
    tu.uHalf.value = lerp(HALF, halfMap, mapW);
    tu.uExtra.value = lerp(6, 0, mapW);
    tu.uMap.value = mapW;
    glowMat.uniforms.uHalf.value = halfMap * 5;
    glowMat.uniforms.uMap.value = mapW;
    (ground.material as THREE.MeshStandardMaterial).opacity = 1 - mapW;
    scene.fog!.constructor === THREE.FogExp2 && ((scene.fog as THREE.FogExp2).density = 0.0042 * (1 - crane));
    bloom.strength = lerp(0.5, 0.25, crane);

    // ---- name tags (projected, then nudged apart so they never stack)
    const W = canvas.clientWidth, Hh = canvas.clientHeight;
    const ahead = gapM > 0 ? 0 : 1;
    const k2 = sm(T_CRANE[0] + 0.5, T_CRANE[1] - 1.2, tau);
    const placed = heroes.map((h, k) => {
      const P2 = k === 0 ? A : B;
      v3.set(P2.x, lerp(1.55, 0, mapW), P2.z).project(camera);
      const vis = v3.z < 1 && Math.abs(v3.x) < 1.15 && Math.abs(v3.y) < 1.15 && tau > 0.6;
      const d = camera.position.distanceTo(tmp.set(P2.x, 0, P2.z));
      return { x: (v3.x * 0.5 + 0.5) * W, y: (-v3.y * 0.5 + 0.5) * Hh, vis, d, w: tags[k].offsetWidth || 120 };
    });
    const [p0, p1] = placed;
    const ox = mapW > 0.5 ? 0 : 0.5; // anchor: centred above the car in chase, left-aligned beside the icon on the map
    if (Math.abs(p0.x - p1.x) < (p0.w + p1.w) / 2 + 8 && Math.abs(p0.y - p1.y) < 36) {
      const far = p0.d > p1.d ? p0 : p1, near2 = far === p0 ? p1 : p0;
      far.y = Math.min(far.y, near2.y - 36);
    }
    void ox;
    placed.forEach((p, k) => {
      const el = tags[k];
      const off = lerp(0, 20, mapW);
      // keep tags on screen: anchor point clamped so the whole tag stays inside the canvas
      const left = p.x + off - lerp(0.5, 0, mapW) * p.w;
      const cl = Math.max(8, Math.min(W - p.w - 8, left));
      el.style.transform = `translate3d(${cl}px, ${p.y}px, 0) translate(0, ${lerp(-100, -50, mapW)}%)`;
      el.style.setProperty("--k", k2.toFixed(3));
      el.style.opacity = p.vis ? String(Math.min(1, (tau - 0.6) * 2)) : "0";
      (el.firstChild as HTMLElement).textContent = String((k === 0) === (ahead === 0) ? 1 : 2);
    });

    // ---- lower third
    const passed = gapM > 0;
    const live = progressAt(pack, ciT, tData);
    if (tau < 0.4 || tau > T_CRANE[0] + 0.6) setThird(tau > T_CRANE[1] ? `<span class="h3-k">Live replay</span><span class="h3-v">Lap ${Math.min(pack.laps, live.lap + 1)} / ${pack.laps}</span>` : "");
    else if (!passed) setThird(`<span class="h3-k">Lap ${o.lap} · ${pack.name.replace(" Grand Prix", " GP")} ${pack.year}</span><span class="h3-v">${o.hunter} hunting ${o.hunted} for the lead</span>`);
    else setThird(`<span class="h3-k">Lap ${o.lap} · Strip straight</span><span class="h3-v">${o.hunter} takes the lead</span>`);

    composer.render(dt);
  };
  raf = requestAnimationFrame(frame);
  if (import.meta.env.DEV) (window as any).__hero = { camera, camTgt, scene, track, glow, env, field, heroes, ground, seek: (t: number) => { tau = t; tData = tStart + t * 1.5; field.forEach((f) => (f.hist.length = 0)); last = performance.now() - 16; step(performance.now()); } };

  return {
    dispose() {
      cancelAnimationFrame(raf); running = false;
      ro.disconnect(); io.disconnect();
      removeEventListener("pointermove", onMove);
      scene.traverse((ob) => { const m = ob as THREE.Mesh; m.geometry?.dispose?.(); const mat = m.material as THREE.Material | THREE.Material[] | undefined; if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose?.(); });
      pmrem.dispose(); composer.dispose(); renderer.dispose();
      overlay.innerHTML = "";
    },
    replay() { tau = 0; tData = tStart; field.forEach((f) => (f.hist.length = 0)); },
    skip() { if (tau < T_CRANE[0]) { tau = T_CRANE[0]; } },
  };
}
