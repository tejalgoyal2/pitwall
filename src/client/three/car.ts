// The car as three.js sees it: loads the Blender export, gives each named part
// a physical material, and paints the livery. Handles that move at runtime are
// exposed: wheels spin, steer and come off; the 2026 front and rear flaps open.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { COMPOUND_COLOR, COMPOUND_NAME, type Compound } from "../../shared/types";
import { paintFor } from "./livery";
import { bodyCanvas, camera, covered, screenCanvas, trimCanvas, tyreCanvas } from "./paintshop";
import { GIRTH, KIT, LEN, SHEET } from "./skin.data";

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
export function fontReady() { return document.fonts ? Promise.all([document.fonts.load("400 40px 'Special Gothic Expanded One'"), document.fonts.load("700 40px 'Special Gothic'")]).catch(() => null) : Promise.resolve(null); }

// glTF coordinates start at the top-left, like the canvas
function tex(c: HTMLCanvasElement, aniso = 8) {
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; t.flipY = false; t.generateMipmaps = true; return t;
}

// ------------------------------------------------------------------ surfaces
/** One repeat of 2x2 twill carbon cloth: normal in rg, how much light the tow catches in b. */
let weaveT: THREE.DataTexture | null = null;
function weave() {
  if (weaveT) return weaveT;
  const N = 128, d = new Uint8Array(N * N * 4), tow = N / 4;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = Math.floor(x / tow), j = Math.floor(y / tow), warp = (i + j) % 4 < 2, u = (x % tow) / tow - .5, v = (y % tow) / tow - .5;
    const across = warp ? u : v, along = warp ? (y / tow - j + ((i + j) % 4) - 1) : (x / tow - i + (3 - ((i + j) % 4)) - 0), fibre = Math.sin((warp ? x : y) * 2.4) * .05;
    const nx = warp ? across * 1.5 + fibre : along * .22, ny = warp ? along * .22 : across * 1.5 + fibre, k = (y * N + x) * 4;
    d[k] = 128 + 127 * Math.max(-1, Math.min(1, nx)); d[k + 1] = 128 + 127 * Math.max(-1, Math.min(1, ny)); d[k + 2] = 255 * (warp ? .82 : .30) * (1 - 1.1 * across * across); d[k + 3] = 255;
  }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return (weaveT = t);
}

type Shader = Parameters<THREE.Material["onBeforeCompile"]>[0];
interface Skin { /** how much baked occlusion holds back reflections */ floor?: number; /** weave: metres per uv unit; the map's alpha marks bare carbon when `mask` is set */ cloth?: [number, number]; mask?: boolean; vert?: string; vhead?: string; head?: string; color?: string; rough?: string; normal?: string; glow?: string; uniforms?: Record<string, THREE.IUniform> }
const AO = (floor: number) => `
      // light bounces between bright panels, so occlusion darkens white far less than black (Jimenez 2016)
      float occ = pow(clamp(vColor.r, 0., 1.), .7); vec3 al = diffuseColor.rgb; vec3 ao3 = max(vec3(occ), ((occ * (2.0404 * al - .3324) + (-4.7951 * al + .6417)) * occ + (2.7552 * al + .6903)) * occ); float ao = occ;
      reflectedLight.indirectDiffuse *= ao3;
      reflectedLight.indirectSpecular *= mix(${floor.toFixed(2)} * ao, 1., ao);
      reflectedLight.directDiffuse *= mix(vec3(.45), vec3(1.), ao3);
      reflectedLight.directSpecular *= ao;
      #ifdef USE_CLEARCOAT
        clearcoatSpecularIndirect *= mix(.10, 1., ao * ao);
      #endif`;
/** Baked occlusion arrives as vertex colour: use it as light, not as paint. Everything else a surface needs is added here too. */
function surface<T extends THREE.MeshStandardMaterial>(m: T, k: Skin = {}): T {
  m.vertexColors = true; const key = JSON.stringify({ ...k, uniforms: undefined });
  m.onBeforeCompile = (s: Shader) => {
    Object.assign(s.uniforms, k.uniforms); if (k.cloth) { s.uniforms.weaveMap = { value: weave() }; s.uniforms.clothScale = { value: new THREE.Vector2(...k.cloth) }; }
    const uv = k.mask ? "vMapUv" : "vCloth";
    let f = s.fragmentShader.replace("#include <color_fragment>", (k.color ?? "")).replace("#include <aomap_fragment>", AO(k.floor ?? .35));
    f = f.replace("void main() {", `${k.cloth ? "uniform sampler2D weaveMap; uniform vec2 clothScale; uniform float uGrey; float bare = 1.; vec3 tow = vec3(.5);\n" + (k.mask ? "" : "varying vec2 vCloth;\n") : ""}${k.head ?? ""}\nvoid main() {`);
    if (k.mask) f = f.replace("#include <map_fragment>", `vec4 sheet = texture2D(map, vMapUv); diffuseColor.rgb *= sheet.rgb; bare = 1. - smoothstep(.62, .93, sheet.a);`);
    if (k.cloth) {
      f = f.replace("#include <roughnessmap_fragment>", `tow = texture2D(weaveMap, ${uv} * clothScale / .0125).rgb; diffuseColor.rgb *= mix(1., .55 + .95 * tow.b, bare);
        #include <roughnessmap_fragment>
        ${k.mask ? "roughnessFactor = mix(roughnessFactor, .42, bare);" : ""}`);
      if (k.mask) f = f.replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\n metalnessFactor = mix(metalnessFactor, 0., bare); if (uGrey > .5) { float hi = max(sheet.r, max(sheet.g, sheet.b)), lo = min(sheet.r, min(sheet.g, sheet.b)); metalnessFactor *= (1. - smoothstep(.18, .45, (hi - lo) / max(hi, .001))) * smoothstep(.05, .2, hi) * (1. - smoothstep(.75, .9, lo)); }");
      f = f.replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        { vec2 q = ${uv} * clothScale; vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition); vec2 qx = dFdx(q), qy = dFdy(q); float det = qx.x * qy.y - qx.y * qy.x;
          if (abs(det) > 1e-14) { vec3 tu = (px * qy.y - py * qx.y) / det, tv = (py * qx.x - px * qy.x) / det; vec2 w = (tow.rg - .502) * .62 * bare; normal = normalize(normal + normalize(tu) * w.x + normalize(tv) * w.y); } }`);
      if (k.mask) f = f.replace("#include <clearcoat_normal_fragment_maps>", "#include <clearcoat_normal_fragment_maps>").replace("material.clearcoat = clearcoat;", "material.clearcoat = clearcoat;").replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\n material.clearcoat *= mix(1., .55, bare); material.clearcoatRoughness = max(material.clearcoatRoughness, mix(0., .16, bare));\n#endif");
    }
    if (k.rough) f = f.replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>\n${k.rough}`);
    if (k.normal) f = f.replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${k.normal}`);
    if (k.glow) f = f.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n${k.glow}`);
    s.fragmentShader = f;
    let v = s.vertexShader;
    if (k.cloth && !k.mask) v = v.replace("void main() {", "varying vec2 vCloth;\nvoid main() { vCloth = uv;");
    if (k.vhead) v = v.replace("void main() {", `${k.vhead}\nvoid main() {`);
    if (k.vert) v = v.replace("#include <project_vertex>", k.vert + "\n#include <project_vertex>");
    s.vertexShader = v;
  };
  // a define as well: scenes that patch these materials may replace the cache key, and two skins must never share a program
  let h = 7; for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0; m.defines = { ...m.defines, [`SKIN_${h.toString(36).toUpperCase()}`]: "" }; m.customProgramCacheKey = () => key;
  return m;
}
const std = (o: THREE.MeshStandardMaterialParameters, k?: Skin) => surface(new THREE.MeshStandardMaterial(o), k);
const phys = (o: THREE.MeshPhysicalMaterialParameters, k?: Skin) => surface(new THREE.MeshPhysicalMaterial(o), k);

// little hard parts share one material and take colour, roughness and metalness from a 32 x 1 palette
type Swatch = [string, number, number];
const SWATCH: Record<string, Swatch> = {
  carbon: ["#2b2c2f", .40, 0], black: ["#060607", .85, 0], rim: ["#232427", .30, .6], rimdark: ["#1e1f22", .34, .55], metal: ["#b9bdc3", .26, 1], titan: ["#7d746c", .42, 1], seat: ["#0f0f11", .92, 0], suit: ["#1b1d22", .88, 0], glove: ["#1b1d22", .9, 0],
  belt: ["#b3121d", .75, 0], wood: ["#2a2520", .8, 0], caliper: ["#8c8f94", .34, .9], nut: ["#c9ccd1", .28, .95], glass: ["#050608", .05, .2], red: ["#d8141c", .4, 0], green: ["#13a24a", .4, 0], blue: ["#1556d6", .4, 0], yellow: ["#ffc400", .4, 0], white: ["#e9e9e6", .45, 0],
};
function palette(over: Partial<Record<string, Swatch | string>>) {
  const a = new Uint8Array(32 * 4), b = new Uint8Array(32 * 4), c = new THREE.Color();
  KIT.forEach((k, i) => { const o = over[k], s = Array.isArray(o) ? o : ([o ?? SWATCH[k][0], SWATCH[k][1], SWATCH[k][2]] as Swatch); c.set(s[0]).getRGB(c, THREE.SRGBColorSpace); a.set([c.r * 255, c.g * 255, c.b * 255, 255], i * 4); b.set([255, s[1] * 255, s[2] * 255, 255], i * 4); });
  const mk = (d: Uint8Array, srgb: boolean) => { const t = new THREE.DataTexture(d, 32, 1); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };
  return [mk(a, true), mk(b, false)];
}

let shared: Record<string, THREE.Material> | null = null;
function sharedMats() {
  return (shared ??= {
    carbon: phys({ color: "#333437", roughness: .40, clearcoat: .6, clearcoatRoughness: .14 }, { cloth: [1, 1], floor: .3 }),
    black: std({ color: "#050506", roughness: .9 }), seat: std({ color: "#0f0f11", roughness: .95 }),
    // blued by heat towards the open end
    titan: std({ color: "#ffffff", metalness: 1, roughness: .34 }, { vhead: "varying vec3 vP;", vert: "vP = position;", head: "varying vec3 vP;", color: "{ float h = smoothstep(-1.92, -2.24, vP.x); vec3 a = vec3(.44,.40,.37), b = vec3(.62,.43,.22), c = vec3(.40,.24,.46), d = vec3(.17,.25,.46); diffuseColor.rgb = h < .35 ? mix(a, b, h / .35) : h < .68 ? mix(b, c, (h - .35) / .33) : mix(c, d, (h - .68) / .32); }" }),
    visor: phys({ color: "#07080c", metalness: .55, roughness: .05, clearcoat: 1, clearcoatRoughness: .02, iridescence: 1, iridescenceIOR: 1.9, iridescenceThicknessRange: [260, 420] }),
    mirror: std({ color: "#eef1f4", metalness: 1, roughness: .02 }),
  });
}

/** Rubber: a pressed contact patch, scrubbed tread that is smoother on the inside edge, and grooves on the wet tyres. */
const RUBBER: Skin = {
  floor: .5, vhead: "varying vec3 vR; uniform float uGround; uniform float uPress;",
  vert: "vR = position; { vec4 w = modelMatrix * vec4(transformed, 1.); float h = w.y - uGround; float k = smoothstep(.075, .0, h) * uPress; vec3 ax = normalize(modelMatrix[2].xyz); w.xyz += ax * sign(dot(ax, mat3(modelMatrix) * objectNormal)) * abs(dot(normalize(objectNormal), vec3(0., 0., 1.))) * k * .007; if (h < 0.) w.y += -h * uPress; transformed = (inverse(modelMatrix) * w).xyz; }",
  head: `varying vec3 vR; uniform float uWet; uniform float uWear;
    float hs(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
    float ns(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hs(i), hs(i + vec2(1, 0)), f.x), mix(hs(i + vec2(0, 1)), hs(i + 1.), f.x), f.y); }
    float groove(float a, float w) { if (uWet < .5) return 0.; float n = uWet > 1.5 ? 30. : 36., t = a / 6.28318 * n, z = abs(w); float d = 1.;
      float s = fract(t + z * (uWet > 1.5 ? 9. : 7.)) - .5; d = min(d, abs(s) * .068 / (uWet > 1.5 ? .010 : .0072));
      d = min(d, abs(z - .055) / (uWet > 1.5 ? .0075 : .0045)); if (uWet > 1.5) d = min(d, z / .006); return 1. - smoothstep(.7, 1.15, d); }`,
  color: `float rad = length(vR.xy), tread = smoothstep(.3475, .3500, rad), ang = atan(vR.y, vR.x), gv = groove(ang, vR.z) * tread;
    { float n = ns(vec2(ang * 60., vR.z * 40.)), m = ns(vec2(ang * 9., vR.z * 260.)), g = ns(vec2(ang * 420., vR.z * 520.)); vec3 t = mix(vec3(.025, .0245, .024), vec3(.038, .0365, .035), mix(.55, n * .30 + m * .45 + g * .35, 1. - smoothstep(.15, .6, max(fwidth(vR.z * 260.), fwidth(rad * ang * 60.))))); diffuseColor.rgb = mix(diffuseColor.rgb, t, tread); diffuseColor.rgb *= mix(1., .18, gv);
      float dust = ns(vec2(ang * 14., rad * 90.)); diffuseColor.rgb += vec3(.012, .011, .010) * dust * (1. - tread); }`,
  rough: "roughnessFactor = mix(roughnessFactor, .58 + .22 * ns(vec2(ang * 30., vR.z * 90.)), tread);",
  normal: "if (uWet > .5) { float e = .0012; float gx = groove(ang + e * 3., vR.z) - groove(ang - e * 3., vR.z), gz = groove(ang, vR.z + e) - groove(ang, vR.z - e); normal = normalize(normal + (normalize(dFdx(vR)) * 0.) + vec3(gx, gz, 0.) * tread * .5); }",
};

const tyreCache = new Map<string, THREE.Texture>();
export function tyreTexture(c: Compound) { let t = tyreCache.get(c); if (!t) { t = tex(tyreCanvas(COMPOUND_COLOR[c], COMPOUND_NAME[c])); tyreCache.set(c, t); } return t; }

export const WHEELS = ["FL", "FR", "RL", "RR"] as const;
export interface Wheel { root: THREE.Object3D; home: THREE.Vector3; side: number; front: boolean; rubber: THREE.MeshStandardMaterial; spin: THREE.Object3D }
export interface Car {
  group: THREE.Group;
  /** everything but the wheels: lifts on the jacks */
  body: THREE.Group; wheels: Wheel[];
  roll(dist: number): void; steer(a: number): void; setTyre(c: Compound): void;
  /** 0 = corner mode (closed), 1 = straight mode (open) */
  flaps(open: number): void;
  /** brake discs: 0 cold, 1 glowing */ brakes(heat: number): void;
  /** the rear light: 0 off, 1 full */ rain(on: number): void;
  paint(spec: CarSpec): void; dispose(): void; spec: CarSpec;
}

export async function buildCar(spec: CarSpec): Promise<Car> {
  const src = await loadCar();
  const group = new THREE.Group(), body = new THREE.Group(); group.add(body);
  const own: THREE.Material[] = [], S = sharedMats(), keep = <T extends THREE.Material>(m: T) => (own.push(m), m);
  const coat = { clearcoat: 1, clearcoatRoughness: .03, roughness: .4, metalness: 0 };
  const grey = { value: 0 }, painted = (cloth: [number, number]) => keep(phys(coat, { cloth, mask: true, uniforms: { uGrey: grey } }));
  const M: Record<string, THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial> = {
    paint: painted([LEN, GIRTH]), trim: painted([SHEET / 1000, SHEET / 1000]), cover: painted([SHEET / 1000, SHEET / 1000]),
    kit: keep(std({ roughness: 1, metalness: 1 })), cam: keep(phys({ color: "#0b0b0c", roughness: .45, clearcoat: .5 })),
    disc: keep(std({ color: "#23211f", metalness: .2, roughness: .55, emissive: "#ff3d08", emissiveIntensity: 0 }, { vhead: "varying vec3 vP;", vert: "vP = position;", head: "varying vec3 vP;", glow: "totalEmissiveRadiance *= smoothstep(.075, .135, length(vP.xy));" })),
    // the 2026 rain light is a ring of LEDs, with a strip on each endplate
    lamp: keep(std({ color: "#1a0504", emissive: "#ff1a0a", emissiveIntensity: .6, roughness: .25 }, { vhead: "varying vec3 vP;", vert: "vP = position;", head: "varying vec3 vP;", glow: `vec2 lq = vec2(vP.z, vP.y - .325); float strip = step(.4, abs(vP.z));
      float a_ = atan(lq.y, lq.x) / 6.28318 * 18., el = length(lq * vec2(1., .74)); float led = smoothstep(.0052, .0034, length(vec2((fract(a_) - .5) * 6.28318 / 18. * el, el - .0215)));
      float bar = smoothstep(.0045, .003, length(vec2(0., (fract((vP.y - .73) * 90.) - .5) / 90.))); totalEmissiveRadiance *= mix(led, bar, strip) * 1.6 + .02;` })), screen: keep(std({ color: "#050607", roughness: .2, emissive: "#ffffff", emissiveIntensity: .9 })),
  };
  M.halo = M.trim; M.lamp.toneMapped = true;
  const wheels: Wheel[] = [], aero: Record<string, THREE.Object3D> = {}, ground = { value: 0 }, press = { value: 1 }, wet = { value: 0 }, at = new THREE.Vector3();
  const rubberFor = () => keep(std({ color: "#ffffff", roughness: .66 }, { ...RUBBER, uniforms: { uGround: ground, uPress: press, uWet: wet, uWear: { value: 0 } } }));
  const dress = (o: THREE.Object3D, rubber?: THREE.Material) => o.traverse((q) => {
    const m = q as THREE.Mesh; if (!m.isMesh) return;
    const nm = (m.material as THREE.Material).name; m.material = nm === "rubber" ? rubber! : M[nm] ?? S[nm] ?? S.carbon; m.castShadow = true; m.receiveShadow = true;
    if (nm === "rubber") m.onBeforeRender = () => { ground.value = group.getWorldPosition(at).y; };
  });
  for (const child of src.clone(true).children.slice()) {
    if (child.name.startsWith("wheel_")) {
      const tag = child.name.slice(6), rubber = rubberFor(), spin = new THREE.Group(), root = new THREE.Group();
      root.position.copy(child.position); root.position.y -= .0055; child.position.set(0, 0, 0); spin.add(child); root.add(spin); dress(child, rubber); group.add(root);
      wheels.push({ root, home: root.position.clone(), side: Math.sign(root.position.z), front: tag[0] === "F", rubber, spin });
    } else { dress(child); if (child.name.startsWith("aero")) aero[child.name] = child; body.add(child); }
  }
  const textures: THREE.Texture[] = [];
  const car: Car = {
    group, body, wheels, spec,
    roll(d) { for (const w of wheels) w.spin.rotation.z -= d / (w.front ? .3535 : .3575); },
    steer(a) { for (const w of wheels) if (w.front) w.root.rotation.y = a; },
    setTyre(c) { const t = tyreTexture(c); wet.value = c === "W" ? 2 : c === "I" ? 1 : 0; for (const w of wheels) { w.rubber.map = t; w.rubber.needsUpdate = true; } car.spec = { ...car.spec, tyre: c }; },
    flaps(o) { if (aero.aeroF) aero.aeroF.rotation.z = o * .26; if (aero.aeroR) aero.aeroR.rotation.z = o * .42; },
    brakes(h) { M.disc.emissiveIntensity = h * 5; },
    rain(on) { M.lamp.emissiveIntensity = .25 + on * 5; },
    paint(sp) {
      const p = paintFor(sp.team); textures.splice(0).forEach((t) => t.dispose());
      const T = (c: HTMLCanvasElement, a?: number) => { const t = tex(c, a); textures.push(t); return t; };
      M.paint.map = T(bodyCanvas(sp.team, sp.code, sp.n), 16); M.trim.map = M.cover.map = T(trimCanvas(sp.team, sp.code, sp.n)); M.cover.visible = covered(sp.team); grey.value = p.greyMetal ? 1 : 0; M.screen.emissiveMap = T(screenCanvas(sp.code));
      const [c, r] = palette(p.kit ?? {}); textures.push(c, r); M.kit.map = c; M.kit.roughnessMap = r; M.kit.metalnessMap = r;
      M.cam.color.set(camera(sp.team, sp.n) ? "#d6f000" : "#0b0b0c");
      for (const k of ["paint", "trim", "cover"]) { const m = M[k] as THREE.MeshPhysicalMaterial; m.roughness = p.rough ?? .42; m.metalness = p.metal ?? 0; m.clearcoat = p.coat ?? 1; m.clearcoatRoughness = p.haze ?? .03; }
      for (const k in M) M[k].needsUpdate = true;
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
    const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { t: { value: null as THREE.Texture | null }, k: { value: 0 }, c: { value: new THREE.Color("#000000") } },
    vertexShader: "varying vec2 u; void main(){ u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    fragmentShader: "uniform sampler2D t; uniform float k; uniform vec3 c; varying vec2 u; void main(){ float a=1.-texture2D(t,u).r; vec2 e=smoothstep(vec2(0.),vec2(.10,.16),u)*smoothstep(vec2(0.),vec2(.10,.16),1.-u); gl_FragColor=vec4(c, clamp(a*1.12-.02,0.,1.)*k*e.x*e.y); }",
  });
  // no shadow until its picture has arrived, or the floor flashes black
  const on = (t: THREE.Texture) => { m.uniforms.t.value = t; m.uniforms.k.value = strength; };
  if (shadowT?.image) on(shadowT); else new THREE.TextureLoader().load("/models/shadow.webp", (t) => on((shadowT ??= t)));
  const q = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 3.2), m); q.rotation.x = -Math.PI / 2; q.position.y = .004; q.renderOrder = 1;
  return q;
}
