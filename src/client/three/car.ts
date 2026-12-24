// The car as three.js sees it: loads the Blender export, gives each named part
// a physical material, and paints the livery. Handles that move at runtime are
// exposed: wheels spin, steer and come off; the 2026 front and rear flaps open.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { COMPOUND_COLOR, COMPOUND_NAME, type Compound } from "../../shared/types";
import { bodyCanvas, endplateCanvas, flapCanvas, paintFor, tyreCanvas } from "./livery";

export interface CarSpec { team: string; code: string; n: number; tyre: Compound }

let loader: GLTFLoader | null = null;
function gltf(url: string) {
  if (!loader) { loader = new GLTFLoader(); const d = new DRACOLoader(); d.setDecoderPath("/draco/"); loader.setDRACOLoader(d); }
  return loader.loadAsync(url);
}
let kitP: Promise<THREE.Group> | null = null;
export const loadCar = () => (kitP ??= Promise.all([gltf("/models/car.glb"), fontReady()]).then(([g]) => g.scene).catch((e) => { kitP = null; throw e; }));
let miniP: Promise<Record<string, THREE.BufferGeometry>> | null = null;
export const loadMini = () => (miniP ??= gltf("/models/car-mini.glb").then((g) => {
  const out: Record<string, THREE.BufferGeometry> = {};
  g.scene.updateMatrixWorld(true);
  g.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { const geo = m.geometry.clone().applyMatrix4(m.matrixWorld); out[(m.material as THREE.Material).name] = out[(m.material as THREE.Material).name] ? mergeGeometries([out[(m.material as THREE.Material).name], geo])! : geo; } });
  return out;
}).catch((e) => { miniP = null; throw e; }));
/** Two pit-crew figures, each split by material. */
export type CrewKit = Record<"crouch" | "stand", Record<string, THREE.BufferGeometry>>;
let crewP: Promise<CrewKit> | null = null;
export const loadCrew = () => (crewP ??= gltf("/models/crew.glb").then((g) => {
  const out = { crouch: {}, stand: {} } as CrewKit; g.scene.updateMatrixWorld(true);
  g.scene.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const k = (m.name + " " + (m.parent?.name ?? "")).includes("crouch") ? "crouch" : "stand"; const g2 = m.geometry.clone().applyMatrix4(m.matrixWorld), n = (m.material as THREE.Material).name; out[k][n] = out[k][n] ? mergeGeometries([out[k][n], g2])! : g2; });
  return out;
}).catch((e) => { crewP = null; throw e; }));
export function fontReady() { return document.fonts ? Promise.all([document.fonts.load("400 40px 'Special Gothic Expanded One'"), document.fonts.load("700 40px 'Special Gothic'")]).catch(() => null) : Promise.resolve(null); }

// glTF coordinates start at the top-left, like the canvas
function tex(c: HTMLCanvasElement, flip = false) {
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.flipY = flip; t.generateMipmaps = true; return t;
}

/** Baked occlusion arrives as vertex colour. Use it as light, not as paint. */
function occlude<T extends THREE.MeshStandardMaterial>(m: T, floor = .35): T {
  m.vertexColors = true;
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace("#include <color_fragment>", "").replace("#include <aomap_fragment>", `
      float ao = clamp(vColor.r, 0., 1.);
      reflectedLight.indirectDiffuse *= ao;
      reflectedLight.indirectSpecular *= mix(${floor.toFixed(2)} * ao, 1., ao);
      reflectedLight.directDiffuse *= mix(.45, 1., ao);
      reflectedLight.directSpecular *= ao;
      #ifdef USE_CLEARCOAT
        clearcoatSpecularIndirect *= mix(.12, 1., ao * ao);
      #endif`);
  };
  m.customProgramCacheKey = () => `ao${floor}`;
  return m;
}

const std = (o: THREE.MeshStandardMaterialParameters) => occlude(new THREE.MeshStandardMaterial(o));
const gloss = (o: THREE.MeshPhysicalMaterialParameters) => occlude(new THREE.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: .035, roughness: .36, metalness: 0, ...o }));

let shared: Record<string, THREE.Material> | null = null;
function sharedMats() {
  return (shared ??= {
    carbon: occlude(new THREE.MeshPhysicalMaterial({ color: "#222327", roughness: .46, clearcoat: .55, clearcoatRoughness: .22 })),
    black: std({ color: "#050506", roughness: .9 }), seat: std({ color: "#121214", roughness: .95 }), suit: std({ color: "#25272c", roughness: .9 }),
    rim: std({ color: "#8d9097", metalness: .85, roughness: .34 }), disc: std({ color: "#2b2725", metalness: .35, roughness: .55 }), metal: std({ color: "#b8bcc2", metalness: 1, roughness: .28 }), titan: std({ color: "#8b7a6d", metalness: 1, roughness: .38 }),
    visor: occlude(new THREE.MeshPhysicalMaterial({ color: "#0a0b10", metalness: .4, roughness: .08, clearcoat: 1, iridescence: .7, iridescenceIOR: 1.6 })),
    mirror: std({ color: "#dfe4ea", metalness: 1, roughness: .04 }), lamp: std({ color: "#ff1b10", emissive: "#ff1b10", emissiveIntensity: .5, roughness: .35 }), band: std({ color: "#ffd21f", roughness: .5 }),
  });
}

const tyreCache = new Map<string, THREE.Texture>();
export function tyreTexture(c: Compound) { let t = tyreCache.get(c); if (!t) { t = tex(tyreCanvas(COMPOUND_COLOR[c], COMPOUND_NAME[c]), true); tyreCache.set(c, t); } return t; }

export const WHEELS = ["FL", "FR", "RL", "RR"] as const;
export interface Wheel { root: THREE.Object3D; home: THREE.Vector3; side: number; front: boolean; rubber: THREE.MeshStandardMaterial; spin: THREE.Object3D }
export interface Car {
  group: THREE.Group;
  /** everything but the wheels: lifts on the jacks */
  body: THREE.Group; wheels: Wheel[];
  roll(dist: number): void; steer(a: number): void; setTyre(c: Compound): void;
  /** 0 = corner mode (closed), 1 = straight mode (open) */
  flaps(open: number): void;
  paint(spec: CarSpec): void; dispose(): void; spec: CarSpec;
}

export async function buildCar(spec: CarSpec): Promise<Car> {
  const src = await loadCar();
  const group = new THREE.Group(), body = new THREE.Group(); group.add(body);
  const own: THREE.Material[] = [], S = sharedMats();
  const M: Record<string, THREE.MeshPhysicalMaterial> = {};
  for (const k of ["paint", "wing", "flap", "flapR", "epF", "epR", "helmet"]) own.push((M[k] = gloss({})));
  M.flapR.side = THREE.DoubleSide;
  const wheels: Wheel[] = [], aero: Record<string, THREE.Object3D> = {};
  const rubberFor = () => { const r = std({ color: "#ffffff", roughness: .78 }); own.push(r); return r; };
  const dress = (o: THREE.Object3D, rubber?: THREE.Material) => o.traverse((q) => {
    const m = q as THREE.Mesh; if (!m.isMesh) return;
    const nm = (m.material as THREE.Material).name; m.material = nm === "rubber" ? rubber! : M[nm] ?? S[nm] ?? S.carbon; m.castShadow = true; m.receiveShadow = true;
  });
  for (const child of src.clone(true).children.slice()) {
    if (child.name.startsWith("wheel_")) {
      const tag = child.name.slice(6), rubber = rubberFor(), spin = new THREE.Group(), root = new THREE.Group();
      root.position.copy(child.position); child.position.set(0, 0, 0); spin.add(child); root.add(spin); dress(child, rubber); group.add(root);
      wheels.push({ root, home: root.position.clone(), side: Math.sign(root.position.z), front: tag[0] === "F", rubber, spin });
    } else { dress(child); if (child.name.startsWith("aero")) aero[child.name] = child; body.add(child); }
  }
  const textures: THREE.Texture[] = [];
  const car: Car = {
    group, body, wheels, spec,
    roll(d) { for (const w of wheels) w.spin.rotation.z -= d / (w.front ? .352 : .356); },
    steer(a) { for (const w of wheels) if (w.front) w.root.rotation.y = a; },
    setTyre(c) { const t = tyreTexture(c); for (const w of wheels) { w.rubber.map = t; w.rubber.needsUpdate = true; } car.spec = { ...car.spec, tyre: c }; },
    flaps(o) { if (aero.aeroF) aero.aeroF.rotation.z = o * .30; if (aero.aeroR) aero.aeroR.rotation.z = o * .46; },
    paint(sp) {
      const p = paintFor(sp.team); textures.splice(0).forEach((t) => t.dispose());
      const T = (c: HTMLCanvasElement, flip = false) => { const t = tex(c, flip); textures.push(t); return t; };
      M.paint.map = T(bodyCanvas(sp.team, sp.code, sp.n)); M.epR.map = T(endplateCanvas(sp.team, false)); M.epF.map = T(endplateCanvas(sp.team, true)); M.flapR.map = T(flapCanvas(sp.team), true);
      M.wing.color.set(p.wing); M.flap.color.set(p.flap); M.helmet.color.set(p.helmet[0]);
      for (const k in M) { const m = M[k]; m.roughness = p.rough ?? .42; m.metalness = k === "helmet" ? 0 : p.metal ?? 0; m.clearcoat = p.coat ?? 1; m.needsUpdate = true; }
      car.setTyre(sp.tyre); car.spec = sp;
    },
    dispose() { own.forEach((m) => m.dispose()); textures.forEach((t) => t.dispose()); group.removeFromParent(); },
  };
  car.paint(spec);
  return car;
}

let shadowT: THREE.Texture | null = null;
/** The soft shadow baked in Blender from this exact car. */
export function groundShadow(strength = .85) {
  shadowT ??= new THREE.TextureLoader().load("/models/shadow.jpg");
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { t: { value: shadowT }, k: { value: strength }, c: { value: new THREE.Color("#000000") } },
    vertexShader: "varying vec2 u; void main(){ u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    fragmentShader: "uniform sampler2D t; uniform float k; uniform vec3 c; varying vec2 u; void main(){ float a=1.-texture2D(t,u).r; vec2 e=smoothstep(vec2(0.),vec2(.10,.16),u)*smoothstep(vec2(0.),vec2(.10,.16),1.-u); gl_FragColor=vec4(c, clamp(a*1.12-.02,0.,1.)*k*e.x*e.y); }",
  });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 3.2), m); q.rotation.x = -Math.PI / 2; q.position.y = .004; q.renderOrder = 1;
  return q;
}
