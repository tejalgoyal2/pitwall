// The Pit Wall car (v3): a scale model built in Blender from code
// (scripts/blender/build_car.py) and painted here.
//
// v1 was a toon blob, v2 a three.js loft. v3 is modelled properly: a lofted,
// curvature-continuous body with a tented engine cover, undercut downwash
// sidepods with real inlets cut into them, aerofoil wings swept along their
// span (the rear wing's tips roll down into the endplates), a stepped floor
// with fences and a diffuser, 18-inch wheels with covers and suspension. Ambient
// occlusion is baked into vertex colours so it sits right in a cheap renderer.
//
// The model has no colour of its own: materials are names, and the livery is a
// shader computed from car-space position (two-tone split, fades, side flash,
// nose tip), so one ~700 KB file paints every team since 2023.
// Car frame: +X forward, +Y up, +Z to the driver's right. Units are metres.
import * as THREE from "three";
import { DecalGeometry } from "three/examples/jsm/geometries/DecalGeometry.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { COMPOUND_COLOR, COMPOUND_NAME, type Compound } from "../../shared/types";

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



// ---------------------------------------------------------------- environment
let envTex: THREE.Texture | null = null;
/** A photographic studio, generated (nothing downloaded): a warm grey room with
 *  a big overhead softbox and long strip lights, so clear-coat paint picks up
 *  the clean streak highlights you see in car photography. */
export async function studioEnv(renderer: THREE.WebGLRenderer) {
  if (envTex) return envTex;
  const room = new THREE.Scene();
  // walls fade from a warm mid-grey at the horizon to a dark floor, so undersides stay dark
  const sg = new THREE.SphereGeometry(30, 48, 24);
  const pos = sg.getAttribute("position");
  const cols: number[] = [];
  const hi = new THREE.Color(0x9a958c), mid = new THREE.Color(0x6f6a62), lo = new THREE.Color(0x1d1b18);
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / 30;
    const c = t > 0 ? mid.clone().lerp(hi, Math.min(1, t * 1.6)) : mid.clone().lerp(lo, Math.min(1, -t * 4));
    cols.push(c.r, c.g, c.b);
  }
  sg.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  room.add(new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const light = (w: number, h: number, k: number, p: [number, number, number], look: [number, number, number] = [0, 0, 0]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k * 0.97), side: THREE.DoubleSide }));
    m.position.set(...p); m.lookAt(...look);
    room.add(m);
  };
  light(16, 6, 3.2, [0, 12, 0]);            // overhead softbox
  light(1.2, 18, 2.4, [9, 4, -6]);          // strip lights, either side
  light(1.2, 18, 2.4, [-9, 4, 6]);
  light(14, 1.2, 1.8, [0, 3, 12]);          // low front strip: a line along the sidepods
  light(6, 4, 1.1, [-10, 6, -10]);
  const pm = new THREE.PMREMGenerator(renderer);
  envTex = pm.fromScene(room, 0.02).texture;
  pm.dispose();
  room.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose(); });
  return envTex;
}

// ---------------------------------------------------------------- the model
let kit: THREE.Group | null = null;
let kitLoad: Promise<THREE.Group> | null = null;
function loadKit() {
  if (!kitLoad) {
    const draco = new DRACOLoader().setDecoderPath("/draco/");
    const loader = new GLTFLoader().setDRACOLoader(draco);
    kitLoad = loader.loadAsync("/models/car.glb").then((g) => {
      kit = g.scene;
      // soften the baked occlusion a touch; it's there to ground parts, not to dirty them
      kit.traverse((o) => {
        const m = o as THREE.Mesh;
        const c = m.isMesh ? (m.geometry.getAttribute("color") as THREE.BufferAttribute | undefined) : undefined;
        if (!c) return;
        const n = c.itemSize;
        const out = new Float32Array(c.count * 3);
        for (let i = 0; i < c.count; i++) {
          const v = 0.18 + 0.82 * Math.pow(c.getX(i), 0.85);
          out[i * 3] = out[i * 3 + 1] = out[i * 3 + 2] = v;
        }
        void n;
        m.geometry.setAttribute("color", new THREE.BufferAttribute(out, 3));
      });
      draco.dispose();
      return kit;
    });
  }
  return kitLoad;
}

/** Fonts for the numbers and the model itself; await before buildCar. */
export async function carFonts() {
  await Promise.all([
    document.fonts.load("800 100px 'Barlow Condensed'").catch(() => undefined),
    loadKit(),
  ]);
}

// ---------------------------------------------------------------- materials
/** Clear-coated paint whose livery is computed from car-space position. */
function paintMaterial(l: Livery): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    color: l.a, roughness: l.matte ? 0.5 : 0.24, metalness: l.matte ? 0.05 : 0.12,
    clearcoat: l.matte ? 0.2 : 1, clearcoatRoughness: l.matte ? 0.45 : 0.04, vertexColors: true,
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
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCarP = transformed; vCarN = normalize(objectNormal);");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
varying vec3 vCarP; varying vec3 vCarN;
uniform vec3 uA, uB, uFadeC, uFlashC, uTip; uniform vec2 uSplit, uFade; uniform float uFadeOn; uniform vec3 uFlash;`)
      .replace("vec4 diffuseColor = vec4( diffuse, opacity );", `
vec3 P = vCarP;
float aa = fwidth(P.y) * 1.2 + 0.002;
vec3 col = uA;
if (uFadeOn > 0.5) col = mix(col, uFadeC, smoothstep(uFade.x, uFade.y, P.x));
float side = smoothstep(0.2, 0.5, abs(vCarN.z));
if (uFlash.x > 0.0) {
  float t = clamp((P.x + 2.3) / 3.0, 0.0, 1.0);
  float yc = mix(uFlash.y, uFlash.z, t);
  float d = abs(P.y - yc) - uFlash.x * 0.5 * (0.4 + t);
  float on = (1.0 - smoothstep(-aa, aa, d)) * side * step(-2.3, P.x) * step(P.x, 0.72) * step(abs(P.z), 0.62);
  col = mix(col, uFlashC, on);
}
if (uSplit.x > 0.0) {
  float sy = mix(uSplit.x, uSplit.y, clamp((P.x + 2.4) / 5.2, 0.0, 1.0));
  col = mix(col, uB, 1.0 - smoothstep(sy - aa, sy + aa, P.y));
}
float tip = smoothstep(2.5, 2.52, P.x) * step(abs(P.z), 0.13) * step(0.14, P.y);
col = mix(col, uTip, tip);
vec4 diffuseColor = vec4( col, opacity );`);
  };
  m.customProgramCacheKey = () => `pw3-paint-${l.a}${l.b}${l.split}${l.fade?.c}${l.flash?.c}${l.tip}${l.matte}`;
  return m;
}

/** Race number painted on a transparent canvas, for decals. */
function numberTexture(n: number, color: string, edge: string) {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 256;
  const g = c.getContext("2d")!;
  g.font = "800 200px 'Barlow Condensed', 'Arial Narrow', sans-serif";
  g.textAlign = "center"; g.textBaseline = "middle";
  g.lineJoin = "round"; g.lineWidth = 12; g.strokeStyle = edge;
  g.strokeText(String(n), 128, 140);
  g.fillStyle = color;
  g.fillText(String(n), 128, 140);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function numberEdge(l: Livery) {
  const c = new THREE.Color(l.num);
  return c.getHSL({ h: 0, s: 0, l: 0 }).l > 0.5 ? "rgba(0,0,0,0.5)" : "rgba(255,255,255,0.3)";
}

/** Soft contact shadow, so the car sits on the paper instead of floating over it:
 *  a broad soft pool under the floor plus darker pads under the four tyres. */
let blobMat: THREE.ShaderMaterial | null = null;
function contactShadow() {
  if (!blobMat) {
    blobMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: "varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `varying vec2 vP;
        float pad(vec2 p, vec2 c, vec2 r){ vec2 d = (p - c) / r; return exp(-dot(d, d) * 2.2); }
        void main(){
          vec2 p = vP; // x along the car, y across
          vec2 q = vec2(p.x / 2.9, p.y / 0.82);
          float pool = exp(-pow(dot(q, q), 1.6) * 2.4) * 0.42;
          float t = 0.0;
          for (int i = 0; i < 4; i++) {
            float x = i < 2 ? 1.78 : -1.78; float y = (i == 0 || i == 2) ? 0.79 : -0.79;
            t += pad(p, vec2(x, y), vec2(0.42, i < 2 ? 0.2 : 0.25));
          }
          float a = clamp(pool + t * 0.5, 0.0, 0.78);
          gl_FragColor = vec4(0.1, 0.08, 0.05, a);
        }`,
    });
    blobMat.userData.outlineParameters = { visible: false };
  }
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 2.8), blobMat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, 0.003, 0);
  mesh.renderOrder = -1;
  mesh.name = "contact";
  return mesh;
}

/** Tyre rubber with sidewall lettering drawn in polar coordinates around the hub
 *  (no UVs needed): our own mark and the compound, in the compound's colour. */
const letterTex = new Map<string, THREE.Texture>();
function tyreMaterial(color: string) {
  const cmp = (Object.keys(COMPOUND_COLOR) as Compound[]).find((k) => COMPOUND_COLOR[k].toLowerCase() === color.toLowerCase());
  const word = cmp ? COMPOUND_NAME[cmp].toUpperCase() : "";
  const key = color + word;
  let tex = letterTex.get(key);
  if (!tex) {
    const c = document.createElement("canvas");
    c.width = 2048; c.height = 96;
    const g = c.getContext("2d")!;
    g.fillStyle = "#000"; g.fillRect(0, 0, c.width, c.height);
    g.font = "800 64px 'Barlow Condensed', 'Arial Narrow', sans-serif";
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = "#fff";
    // two marks per side, each followed by the compound, like a real sidewall
    for (let i = 0; i < 2; i++) {
      const x0 = i * 1024;
      g.font = "800 70px 'Barlow Condensed', 'Arial Narrow', sans-serif";
      g.fillText("PIT WALL", x0 + 300, 52);
      g.font = "700 50px 'Barlow Condensed', 'Arial Narrow', sans-serif";
      if (word) g.fillText(word, x0 + 700, 52);
    }
    tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    letterTex.set(key, tex);
  }
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, color: "#1c1c1f", roughness: 0.8, sheen: 0.35, sheenRoughness: 0.6, sheenColor: new THREE.Color("#3a3a40") });
  const u = { uLet: { value: tex }, uLetC: { value: new THREE.Color(word ? color : "#d8d8d8") } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vTyP; varying vec3 vTyN;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvTyP = transformed; vTyN = objectNormal;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vTyP; varying vec3 vTyN; uniform sampler2D uLet; uniform vec3 uLetC;")
      .replace("vec4 diffuseColor = vec4( diffuse, opacity );", `
float r = length(vTyP.xy);
float a = atan(vTyP.y, vTyP.x);
float onSide = smoothstep(0.6, 0.85, abs(vTyN.z));
float v = (r - 0.247) / 0.044;
float k = 0.0;
if (v > 0.0 && v < 1.0) k = texture2D(uLet, vec2((sign(vTyP.z) * a) / 6.2831853 + 0.5, v)).r;
vec4 diffuseColor = vec4( mix(diffuse, uLetC, k * onSide * 0.92), opacity );`);
  };
  m.customProgramCacheKey = () => "pw3-tyre";
  return m;
}

const phys = (o: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial({ vertexColors: true, ...o });

/** Build a car. Returns a group in the car frame; userData.wheels spin, userData.radius is the tyre radius. */
export function buildCar(spec: CarSpec): THREE.Group {
  if (!kit) throw new Error("await carFonts() before buildCar()");
  const l = liveryFor(spec.team, spec.color, spec.year);
  const gloss = (color: string, rough = 0.25) => phys({ color, roughness: rough, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05 });
  const mats: Record<string, THREE.Material> = {
    paint: paintMaterial(l),
    carbon: phys({ color: "#0c0d0f", roughness: 0.72, metalness: 0, specularIntensity: 0.35, envMapIntensity: 0.3 }),
    black: phys({ color: "#050506", roughness: 0.85 }),
    rubber: tyreMaterial(spec.tyre),
    stripe: phys({ color: spec.tyre, roughness: 0.55 }),
    rim: phys({ color: "#b9bcc2", roughness: 0.22, metalness: 1 }),
    wheelcover: phys({ color: "#1d1f24", roughness: 0.3, metalness: 0.5, clearcoat: 1, clearcoatRoughness: 0.08 }),
    accent: gloss(l.wing),
    fin: gloss(l.fin),
    helmet: gloss(l.helmet, 0.18),
    helmet2: gloss(l.helmet2, 0.18),
    visor: phys({ color: "#14161c", roughness: 0.04, metalness: 0.9, clearcoat: 1 }),
    mirror: phys({ color: "#dfe3ea", roughness: 0.02, metalness: 1 }),
    lamp: new THREE.MeshBasicMaterial({ color: "#ff2b1f", toneMapped: false }),
    tcam: gloss(spec.tcam === "yellow" ? "#f6d200" : "#141414"),
    metal: phys({ color: "#8a8478", roughness: 0.35, metalness: 1 }),
  };
  const car = kit.clone(true);
  const wheels: THREE.Object3D[] = [];
  let body: THREE.Mesh | null = null;
  car.traverse((o) => {
    if (o.name.startsWith("wheel_")) wheels.push(o);
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const name = (m.material as THREE.Material).name;
    m.material = mats[name] ?? mats.carbon;
    m.castShadow = true;
    m.receiveShadow = false;
    if (name === "paint" && (o.name.startsWith("body") || o.parent?.name.startsWith("body"))) body = m;
  });
  car.add(contactShadow());

  // ---- race numbers: projected onto the nose and both flanks of the engine cover
  if (spec.number != null && body) {
    car.updateMatrixWorld(true);
    const tex = numberTexture(spec.number, l.num, numberEdge(l));
    const dm = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.25, polygonOffset: true, polygonOffsetFactor: -4, depthWrite: false });
    const ray = new THREE.Raycaster();
    const place = (from: THREE.Vector3, to: THREE.Vector3, up: THREE.Vector3, size: number) => {
      ray.set(from, to.clone().sub(from).normalize());
      const hit = ray.intersectObject(body!, false)[0];
      if (!hit?.face) return;
      const n = hit.face.normal.clone();
      const m4 = new THREE.Matrix4().lookAt(hit.point.clone().add(n), hit.point, up);
      const d = new THREE.Mesh(new DecalGeometry(body!, hit.point, new THREE.Euler().setFromRotationMatrix(m4), new THREE.Vector3(size, size, 0.2)), dm);
      d.renderOrder = 2;
      car.add(d);
    };
    place(new THREE.Vector3(2.02, 2, 0), new THREE.Vector3(2.02, 0, 0), new THREE.Vector3(-1, 0, 0), 0.3);
    for (const z of [1, -1]) place(new THREE.Vector3(-0.95, 1.4, z * 1.2), new THREE.Vector3(-0.95, 0.7, 0), new THREE.Vector3(0, 1, 0), 0.4);
  }

  car.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) m.userData.outlineParameters = { visible: false }; });
  car.userData.wheels = wheels;
  car.userData.radius = 0.36;
  car.userData.livery = l;
  return car;
}
