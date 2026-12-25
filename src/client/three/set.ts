// A film set for the front page: real geometry whose light was path-traced once
// in Blender (scripts/blender/scenes) and baked to textures. The browser only
// draws it, so the budget goes to the car.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import LAYOUT from "../../../scripts/blender/scenes/layout.json";

export type Place = "Baku" | "Qatar" | "Monza" | "Garage";
const smooth = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }, lerp = THREE.MathUtils.lerp;
export interface Stand { x0: number; x1: number; z: number; y: number; rows: number; run: number; rise: number }
/** The road at a place, in metres: the same numbers the Blender script builds from. */
export class Track {
  L; side: number; road: number[]; line: number; hold: number; box: number; w: number; wall: number; garage; stands: Stand[]; sun: THREE.Vector3;
  constructor(p: Place) { const l = (this.L = LAYOUT[p]); this.side = l.side; this.road = l.road; this.line = l.line * l.side; this.hold = l.hold; this.box = l.box; this.w = l.lane.w; this.wall = l.wall; this.garage = l.garage; this.stands = l.stands; this.sun = new THREE.Vector3(l.sun[0], l.sun[1], l.sun[2] * l.side).normalize(); }
  /** middle of the pit lane at x, measured away from the road */ lane(x: number) { const l = this.L.lane; return lerp(l.z0, l.z1, smooth((x - l.x0) / l.len)); }
  /** where the car drives if it pits, in world z */ pit(x: number) { return this.side * (lerp(this.L.line, this.lane(x), smooth((x + 9) / 24)) + this.L.boxIn * smooth((x - this.box + 15) / 13)); }
}

/** What the camera and the air are like at each place. */
export interface Mood { sun: string; sunK: number; ambient: number; fog: string; fogK: number; expo: number; bloom: number; sheen: number; wb: [number, number, number]; punch?: number; sat?: number; tint?: Record<string, string> }
export const MOOD: Record<Place, Mood> = {
  Monza: { sun: "#ffcf95", sunK: 6.0, ambient: .6, fog: "#cfc9ba", fogK: .0010, expo: 1.52, bloom: .10, sheen: .5, wb: [1.06, 1.0, .91], punch: 1.25 },
  Baku: { sun: "#ffc98a", sunK: 5.4, ambient: .4, fog: "#d9bf9c", fogK: .0010, expo: 1.55, bloom: .14, sheen: .6, wb: [1.05, 1, .92], punch: 1.27 },
  Qatar: { sun: "#f1f4ff", sunK: 5.6, ambient: .3, fog: "#1a1c22", fogK: .0012, expo: 1.32, bloom: .34, sheen: 1.5, wb: [1.02, 1, .97], punch: 1.38, sat: 1.12 },
  Garage: { sun: "#fff4e6", sunK: 1.5, ambient: .3, fog: "#2a2d33", fogK: .0004, expo: 1.5, bloom: .16, sheen: .8, wb: [1.02, 1, .97], punch: 1.26, sat: 1.18, tint: { epoxy: "#434447", lane: "#8a8a8e" } },
};
interface Meta { range: number; ground: { near: number[]; far: number[] }; cards: number[][]; eye: number[]; top: number }

const PARS = /* glsl */ `
  uniform float range, fogK, sheen, rough; uniform vec3 fogC, eye; uniform samplerCube env;
  vec3 air(vec3 c, float d) { return mix(c, fogC, 1. - exp(-pow(d * fogK, 1.35))); }
  float hash(vec2 p) { p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 34.5); return fract(p.x * p.y); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }`;
const VERT = /* glsl */ `
  attribute vec2 uv1; varying vec2 u, l; varying vec3 w, n;
  void main() { u = uv; l = uv1; n = normalize(mat3(modelMatrix) * normal); vec4 q = modelMatrix * vec4(position, 1.); w = q.xyz; gl_Position = projectionMatrix * viewMatrix * q; }`;
/** ground: two maps of light seen from above; asphalt also darkens and shines where the tyres run */
const GROUND = /* glsl */ `${PARS}
  uniform sampler2D map, near, far; uniform vec4 rn, rf; uniform vec3 color; uniform float tile, road, line; uniform vec3 lane; varying vec2 u; varying vec3 w, n;
  #ifdef MIRROR
    uniform sampler2D mirror; uniform vec2 mirrorSize;
  #endif
  vec3 light(vec2 p) { vec2 a = (p - rn.xy) / (rn.zw - rn.xy), b = (p - rf.xy) / (rf.zw - rf.xy); vec2 e = smoothstep(vec2(0.), vec2(.05), a) * smoothstep(vec2(0.), vec2(.05), 1. - a); vec3 f = texture2D(far, b).rgb; return (e.x * e.y > 0. ? mix(f, texture2D(near, a).rgb, e.x * e.y) : f) * range; }
  void main() {
    vec2 at = w.xz;
    #ifdef MIRROR
      if (cameraPosition.z < -6.6) at.y = max(at.y, -5.1); if (cameraPosition.z > 6.6) at.y = min(at.y, 4.9); if (cameraPosition.x < -7.2) at.x = max(at.x, -5.9);
    #endif
    vec3 L = light(at), a = texture2D(map, w.xz / tile).rgb; float d = distance(w, cameraPosition);
    #ifdef DETAIL
      vec3 m = texture2D(map, w.zx / (tile * 5.3)).rgb; a = mix(a, a * m / max(dot(m, vec3(.33)), .02), .5) ;
    #endif
    a *= color; float g = rough;
    if (road > .5) {
      float c = (w.z - line) * 1., q = exp(-c * c / 5.) , s = .72 + .5 * noise(vec2(w.x * .02, w.z * 3.)) , r = q * s;
      if (road > 1.5) { r = .55 * exp(-pow(w.z - lane.x, 2.) / 4.); }
      float t = noise(w.xz * vec2(.05, .4)), k = w.z / 3.9, seam = smoothstep(.012 + fwidth(k), .004, abs(fract(k + .31 + .004 * noise(vec2(w.x * .7, 1.))) - .5)), pass = hash(vec2(floor(k + .81), 3.)); a *= (1. - .36 * r) * (.84 + .16 * t + .12 * pass) * (1. - .30 * seam); a *= mix(1., clamp(dot(texture2D(map, w.zx / 1.37 + .31).rgb, vec3(3.6)), .45, 1.7), .55 * exp(-d * .09)); g = mix(rough, rough * .72, r);
    }
    vec3 v = normalize(w - cameraPosition), N = vec3(0., 1., 0.); float f = pow(1. - max(dot(-v, N), 0.), 5.);
    vec3 R = reflect(v, N), s = textureLod(env, vec3(R.x, max(R.y, .02), R.z), g * 7.).rgb; s = mix(vec3(dot(s, vec3(.3, .5, .2))), s, .55); float o = clamp(dot(L, vec3(.4)) + .25, 0., 1.);
    #ifdef MIRROR
      // the room upside down, blurred more the further it is from the floor would be right; a fixed small blur is close
      vec2 q = gl_FragCoord.xy * mirrorSize; vec3 m2 = vec3(0.); float W2 = 0.; float j = hash(gl_FragCoord.xy) * 6.283;
      for (int i = 0; i < 10; i++) { float k = float(i) + .5, t2 = k * 2.4 + j, r2 = sqrt(k / 10.) * .0065; vec2 e = vec2(cos(t2) * .8, sin(t2) * 2.2) * r2; m2 += min(texture2D(mirror, vec2(q.x + e.x, 1. - q.y + e.y)).rgb, vec3(8.)); W2 += 1.; }
      s = m2 / W2; vec3 c = a * L + s * (.07 + .80 * f);
    #else
      vec3 c = a * L + s * (.02 + .5 * f * (1. - g * .55)) * sheen * o;
    #endif
    gl_FragColor = vec4(air(c, d), 1.);
  }`;
/** things that stand up: one map of light over all of them */
const SOLID = /* glsl */ `${PARS}
  uniform sampler2D map, lm; uniform vec3 color; uniform vec3 trim; uniform float tile, metal, hasMap, uvMap, lamps, pitX; varying vec2 u, l; varying vec3 w, n;
  void main() {
    #ifdef TRIM
      if (w.x < trim.x && ((w.x > trim.x - 14. && w.z * trim.z > trim.y && w.y < 4.75) || (w.x > trim.x - 2.2 && w.z * trim.z > trim.y - 5. && w.y > 2.7 && w.y < 3.4))) discard; // the first garage is wider than the building
    #endif
    vec3 L = texture2D(lm, l).rgb * range, a = color, glowIn = vec3(0.); vec2 q = uvMap > .5 ? u : u / tile; if (uvMap > 1.5 && cameraPosition.x > w.x) q.x = 1. - q.x; /* the overhead sign reads right from both sides */ if (hasMap > .5) a *= texture2D(map, q).rgb;
    #ifdef GLASS
      // rooms behind the windows: curtains half drawn, a few lamps on
      { vec2 q = vec2(w.x + w.z * .7, w.y); vec2 c = floor(q / vec2(.62, 4.2)), k = floor(q / vec2(3.4, 4.2)); float a1 = hash(c + 3.), b1 = hash(k), fold = .93 + .07 * sin(q.x * 24.); float cur = step(.70, a1 * .5 + b1 * .62) * fold * step(w.x, pitX); a = mix(a, vec3(.46, .43, .38) * (.25 + .4 * b1), cur * .6); glowIn = lamps * step(.80, hash(k + 9.)) * vec3(1., .62, .28) * (.5 + .5 * a1) * (.45 + .55 * fract(q.y / 4.2)); }
    #endif
    vec3 v = normalize(w - cameraPosition), N = normalize(n); if (dot(N, v) > 0.) N = -N; float f = pow(1. - max(dot(-v, N), 0.), 5.); vec3 R = reflect(v, N), s = textureLod(env, R, rough * 7.).rgb; float o = clamp(dot(L, vec3(.45)) + .12, 0., 1.);
    vec3 F = mix(vec3(.04), a, metal); F += (1. - F) * f * (1. - rough * .8); vec3 c = a * L * (1. - metal * .45) + s * F * o + glowIn;
    gl_FragColor = vec4(air(c, distance(w, cameraPosition)), 1.);
  }`;

const loader = () => { const d = new DRACOLoader().setDecoderPath("/draco/"); return { l: new GLTFLoader().setDRACOLoader(d), d }; };
const TEX = new Map<string, THREE.Texture>();
const texture = (url: string, srgb = true, wrap = true) => { let t = TEX.get(url); if (!t) { t = new THREE.TextureLoader().load(url); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 12; TEX.set(url, t); } return t; };
const loadTex = async (url: string, flip = true) => { const t = await new THREE.TextureLoader().loadAsync(url); t.colorSpace = THREE.SRGBColorSpace; t.flipY = flip; t.anisotropy = 8; return t; };

export interface PlaceSet {
  group: THREE.Group; track: Track; mood: Mood; meta: Meta;
  /** how much direct sun reaches a spot on the ground, 0 to 1 */ sunAt(x: number, z: number): number;
  /** the light on the ground, for dappling moving things */ gobo: { near: THREE.Texture; rn: THREE.Vector4; range: number; lit: number; shade: number };
  uniforms: { env: { value: THREE.CubeTexture | null } };
  /** meshes that belong to one wall (L, R, B, F) or the ceiling (C) of a room */ sides: Record<string, THREE.Mesh[]>;
  /** a shiny floor: what the camera sees upside down in it */ floor: THREE.Mesh[]; mirror: { value: THREE.Texture | null }; mirrorSize: { value: THREE.Vector2 };
  tint(teams: string[]): void; board(name: string, t: THREE.Texture): void;
  update(cam: THREE.Camera, t: number): void; dispose(): void;
}

/** Surface by material name: [texture, colour, tile in metres, roughness, metal]. */
const SURF: Record<string, [string | null, string, number, number, number]> = {
  asphalt: ["asphalt", "#e2e2e6", 5, .74, 0], lane: ["asphalt", "#f4f4f6", 4, .70, 0], white: [null, "#d9d9d4", 1, .6, 0], yellow: [null, "#f2b41c", 1, .6, 0], red: [null, "#b8231c", 1, .5, 0], green: [null, "#2c5a3c", 1, .8, 0], blue: [null, "#1d4f94", 1, .5, 0],
  conc: ["concrete", "#ffffff", 4, .85, 0], plaster: ["plaster", "#ffffff", 5, .85, 0], grass: ["grass", "#c3dba0", 4, 1, 0], gravel: ["gravel", "#ffffff", 3, 1, 0], sand: ["sand", "#ffffff", 8, 1, 0],
  maroon: [null, "#4a1020", 1, .5, 0], turf: ["grass", "#7fa86c", 3, 1, 0], stone: ["plaster", "#fbe6c6", 6, .85, 0], stone2: ["plaster", "#fff4de", 6, .8, 0], paving: ["plaster", "#cfc4b2", 3, .85, 0], steel: [null, "#a9abad", 1, .42, .75], dark: [null, "#1b1c1e", 1, .5, 0], mid: [null, "#5a5c5f", 1, .55, .2], glass: [null, "#0b0d0f", 1, .06, .15], roof: [null, "#dcdcda", 1, .5, 0], panel: [null, "#c9cacc", 1, .45, 0], epoxy: [null, "#b9babb", 1, .2, 0], rubber: [null, "#19191a", 1, .8, 0], seat: [null, "#77797c", 1, .7, 0], terracotta: [null, "#a5573a", 1, .8, 0], board: [null, "#ffffff", 1, .5, 0], gantry: [null, "#ffffff", 1, .5, 0], mural: [null, "#ffffff", 1, .6, 0], ...Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`banner${i}`, [null, "#ffffff", 1, .45, 0]])),
};

export async function loadSet(place: Place, renderer: THREE.WebGLRenderer): Promise<PlaceSet> {
  const n = place.toLowerCase(), url = (x: string) => `/scenes/${n}${x}`, { l, d } = loader(), own: { dispose(): void }[] = [], keep = <T extends { dispose(): void }>(x: T) => (own.push(x), x);
  const [gltf, meta, near, far, lm0, lm1, plate, sky, trees, treesN] = await Promise.all([l.loadAsync(url(".glb")), fetch(url(".json")).then((r) => r.json() as Promise<Meta>), loadTex(url("_near.webp")), loadTex(url("_far.webp")), loadTex(url("_lm0.webp"), false), place === "Garage" ? null : loadTex(url("_lm1.webp"), false), loadTex(url("_plate.webp")), loadTex(url("_sky.webp")), place === "Garage" ? null : loadTex("/scenes/trees.webp"), place === "Garage" ? null : loadTex("/scenes/trees_n.webp")]); d.dispose();
  [near, far, lm0, lm1, plate, sky].forEach((t) => t && keep(t)); if (treesN) treesN.colorSpace = THREE.NoColorSpace; near.flipY = far.flipY = true;
  const track = new Track(place), mood = MOOD[place], group = new THREE.Group(), env = { value: null as THREE.CubeTexture | null };
  /** a map's corner (u=0,v=0) and far corner in world x,z */ const rect = ([x0, x1, z0, z1]: number[]) => new THREE.Vector4(x0, z0 * track.side, x1, z1 * track.side);
  const common = { range: { value: meta.range }, fogC: { value: new THREE.Color(mood.fog) }, fogK: { value: mood.fogK }, env, eye: { value: new THREE.Vector3() } };
  const sides: Record<string, THREE.Mesh[]> = {}, floor: THREE.Mesh[] = [], mirror = { value: null as THREE.Texture | null }, mirrorSize = { value: new THREE.Vector2(1, 1) };
  const mats = new Map<string, THREE.ShaderMaterial>(), teams: Record<string, THREE.Color> = {};
  const surf = (nm: string, kind: "ground" | "s0" | "s1") => {
    const k = nm + kind; let m = mats.get(k); if (m) return m; const base = nm.split("@")[0], team = /^team(\d+)/.exec(base), S = team ? [null, "#777", 1, .38, 0] as const : SURF[base] ?? SURF.mid, col = team ? (teams[team[0]] ??= new THREE.Color("#777")) : new THREE.Color(mood.tint?.[base] ?? S[1]), t = S[0] ? texture(`/scenes/${S[0]}.webp`) : null;
    const u: Record<string, THREE.IUniform> = { ...common, map: { value: t ?? white() }, color: { value: col }, tile: { value: S[2] }, rough: { value: S[3] }, sheen: { value: mood.sheen } };
    if (kind === "ground") Object.assign(u, { mirror, mirrorSize, near: { value: near }, far: { value: far }, rn: { value: rect(meta.ground.near) }, rf: { value: rect(meta.ground.far) }, road: { value: nm === "asphalt" ? 1 : nm === "lane" ? 2 : 0 }, line: { value: track.line }, lane: { value: new THREE.Vector3(track.pit(track.box), 0, 0) } });
    else Object.assign(u, { lm: { value: kind === "s0" ? lm0 : lm1 }, metal: { value: S[4] }, hasMap: { value: t ? 1 : 0 }, uvMap: { value: 0 }, pitX: { value: track.garage.x0 - 3 }, trim: { value: new THREE.Vector3(track.garage.x0 - .84, track.garage.z - .4, track.side) }, lamps: { value: place === "Qatar" ? 1.4 : .07 } });
    m = keep(new THREE.ShaderMaterial({ name: nm, uniforms: u, vertexShader: VERT, fragmentShader: kind === "ground" ? GROUND : SOLID, side: kind === "ground" ? THREE.FrontSide : THREE.DoubleSide, defines: { ...(place !== "Garage" && kind === "s0" && (team || /^(steel|mid|panel|dark|epoxy|white|rubber|red|yellow|banner0)$/.test(base)) ? { TRIM: "" } : {}), ...(base === "glass" ? { GLASS: "" } : {}), ...(t && kind === "ground" ? { DETAIL: "" } : {}), ...(place === "Garage" && kind === "ground" && (nm === "epoxy" || team) ? { MIRROR: "" } : {}) } })); mats.set(k, m); return m;
  };
  const screens = keep(new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: `varying vec2 u, l; varying vec3 w, n; float h(vec2 p){ p=fract(p*vec2(127.1,311.7)); p+=dot(p,p+34.5); return fract(p.x*p.y); }
    void main(){ vec3 id=floor(w*vec3(1.2,2.,1.2)); float pick=h(id.xz+id.y); vec2 r=vec2(u.x,u.y)/vec2(.018,.034), c=floor(r), f=fract(r); float seg=step(.35,h(vec2(floor(c.x/5.),c.y)+pick)), ink=step(.22,f.y)*step(f.y,.74)*seg*step(.18,h(c+pick)); vec3 k=h(vec2(c.y,7.)+pick)>.86?vec3(1.,.8,.12):h(vec2(c.y,3.)+pick)>.8?vec3(.25,.95,.45):vec3(.75,.85,.95);
      float wave=.5+.22*sin(u.x*17.+pick*9.)+.10*sin(u.x*61.+pick*40.); float line=smoothstep(.05,.0,abs(fract(u.y*2.)-wave)); vec3 g=mix(vec3(.02,.04,.06),k,ink*.9); if(pick>.55) g=vec3(.015,.03,.05)+line*vec3(.2,.9,1.)+step(.96,fract(u.x*8.))*.05+step(.96,fract(u.y*8.))*.05; float far=smoothstep(.4,1.4,max(fwidth(r.x),fwidth(r.y))); gl_FragColor=vec4(mix(g*1.5,vec3(.26,.34,.40),far),1.); }` }));
  const glow = (nm: string) => { if (nm.startsWith("glow_screen")) return screens; const c = nm.startsWith("glow_screen") ? new THREE.Color("#7fb2dc").multiplyScalar(1.1) : nm === "glow_warm" ? new THREE.Color("#ffb45e").multiplyScalar(4) : new THREE.Color("#fff6e8").multiplyScalar(place === "Qatar" ? 14 : 4); return keep(new THREE.MeshBasicMaterial({ color: c, fog: false })); };
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh) return; keep(m.geometry); const kind = (m.name.match(/^(ground|s0|s1|light|fence)/)?.[1] ?? m.parent?.name.match(/^(ground|s0|s1|light|fence)/)?.[1]) as "ground", nm = (m.material as THREE.Material).name.replace(/\.\d{3}(?=@|$)/, ""); /* Blender numbers a name it has seen before */
    if (place !== "Garage" && kind === ("light" as any)) trimLamps(m.geometry, track);
    if (kind === ("fence" as any)) { m.material = fenceMat(common, keep); m.renderOrder = 4; } else if (kind === ("light" as any)) m.material = glow(nm); else { m.material = surf(nm, kind); if (/^(board|gantry|mural|banner)/.test(nm)) { const q = m.material as THREE.ShaderMaterial; q.uniforms.hasMap.value = 1; q.uniforms.uvMap.value = nm === "gantry" ? 2 : 1; } }
    const tag = nm.split("@")[1]; if (tag) (sides[tag] ??= []).push(m);
    if (kind === "ground") { floor.push(m); const y = { asphalt: 0, lane: 1 }[nm] ?? 2; m.renderOrder = y; }
    m.matrixAutoUpdate = false; m.updateMatrix();
  });
  group.add(gltf.scene);
  if (place === "Garage") { const m = new THREE.Mesh(keep(new THREE.PlaneGeometry(36, 60).rotateX(-Math.PI / 2)), surf("epoxy", "ground")); m.position.set(-11.95, -.006, 0); m.renderOrder = 1; floor.push(m); group.add(m); }
  // the distance: a dome far enough away that nobody sees it is flat, near enough that it slides a little as the car moves
  { const R = 420, up = THREE.MathUtils.degToRad(meta.top), dn = THREE.MathUtils.degToRad(3), g = keep(new THREE.SphereGeometry(R, 96, 24, 0, Math.PI * 2, Math.PI / 2 - up, up + dn)), m = keep(new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { t: { value: plate }, s: { value: sky }, range: common.range, up: { value: up }, dn: { value: dn } }, vertexShader: "varying vec3 p; void main(){ p=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }", fragmentShader: `uniform sampler2D t,s; uniform float range,up,dn; varying vec3 p; void main(){ vec3 d=normalize(p); float e=asin(d.y), a=atan(d.z*${track.side.toFixed(1)},d.x)/6.2831853; gl_FragColor=vec4((e>up?texture2D(s,vec2(a+.5,e/3.14159265+.5)).rgb:texture2D(t,vec2(a+.5,(e+dn)/(up+dn))).rgb)*range,1.); }` })), q = new THREE.Mesh(g, m); q.position.set(meta.eye[0], meta.eye[1], 0); q.renderOrder = -10; group.add(q);
    const top = new THREE.Mesh(keep(new THREE.SphereGeometry(R, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2 - up)), m); top.position.copy(q.position); top.renderOrder = -11; group.add(top); plate.wrapS = sky.wrapS = THREE.RepeatWrapping; }
  // trees near enough to pass: pictures of real ones that always face you, lit from their own shape
  if (meta.cards.length) {
    const g = keep(new THREE.PlaneGeometry(1, 1).translate(0, .5, 0)), H = [4.56, 19.47, 2.62, 12.09], SC = [4.65, 24.91, 3.03, 12.34], im = keep(new THREE.InstancedMesh(g, keep(new THREE.ShaderMaterial({
      alphaToCoverage: true, uniforms: { ...common, t: { value: trees }, nm: { value: treesN }, sun: { value: track.sun }, sunC: { value: new THREE.Color(mood.sun).multiplyScalar(mood.sunK / Math.PI) }, amb: { value: mood.ambient } },
      vertexShader: "attribute vec3 cell; varying vec2 u, q; varying vec3 r, w; varying float s, k; void main(){ vec3 o=instanceMatrix[3].xyz; float h=length(instanceMatrix[1].xyz); vec3 f=cameraPosition-o; f.y=0.; f=normalize(f); r=vec3(f.z,0.,-f.x); vec3 p=o+r*position.x*h*cell.z+vec3(0.,position.y*h,0.); w=p; q=uv; s=cell.z; u=(vec2(cell.z<0.?1.-uv.x:uv.x,uv.y)+cell.xy)/vec2(4.,2.); k=cell.x; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }",
      fragmentShader: `${PARS} uniform sampler2D t, nm; uniform vec3 sun, sunC; uniform float amb; varying vec2 u, q; varying vec3 r, w; varying float s, k; void main(){ vec4 c=texture2D(t,u); float a=(c.a-.42)/max(fwidth(c.a),.0001)+.5; if(a<.05) discard; vec3 m=texture2D(nm,u).rgb*2.-1.; vec3 f=normalize(cross(r,vec3(0.,1.,0.))); f=-f; vec3 N=normalize(r*m.x*sign(s)+vec3(0.,m.y,0.)+normalize(vec3(cameraPosition.x-w.x,0.,cameraPosition.z-w.z))*abs(m.z)*.7); float d=dot(N,sun), back=pow(max(dot(normalize(w-cameraPosition),sun),0.),3.); vec3 L=sunC*(max(d*.75+.25,0.)*mix(.35,1.,q.y)+back*.35*vec3(1.,1.05,.5))+vec3(.62,.72,.85)*amb*(.45+.75*(N.y*.5+.5)); vec3 al=pow(c.rgb,vec3(.86))*(k>.5&&k<1.5?mix(vec3(1.1),vec3(1.05,1.55,.75),smoothstep(-.02,.02,c.g-c.r)):k>2.5?vec3(.62,.60,.55):vec3(1.1,1.15,.95)); gl_FragColor=vec4(air(al*L,distance(w,cameraPosition)),clamp(a,0.,1.)); }`,
    })), meta.cards.length)), M = new THREE.Matrix4(), cell = new Float32Array(meta.cards.length * 3);
    meta.cards.forEach(([x, z, h, k], i) => { const H1 = SC[k] * h / H[k]; im.setMatrixAt(i, M.makeScale(1, H1, 1).setPosition(x, -.1, z * track.side)); cell[i * 3] = k; cell[i * 3 + 1] = i % 2; cell[i * 3 + 2] = (i * 7) % 3 ? 1 : -1; });
    g.setAttribute("cell", new THREE.InstancedBufferAttribute(cell, 3)); im.frustumCulled = false; im.renderOrder = 3; group.add(im);
  }
  // a small copy of the light on the ground, to know when the car is in the shade
  const c = document.createElement("canvas"); c.width = 640; c.height = 240; const cx = c.getContext("2d", { willReadFrequently: true })!; cx.drawImage(near.image as CanvasImageSource, 0, 0, 640, 240); const px = cx.getImageData(0, 0, 640, 240).data, lin = (v: number) => ((v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4) * meta.range, [gx0, gx1, gz0, gz1] = meta.ground.near;
  const lum = (x: number, z: number) => { const i = Math.round((x - gx0) / (gx1 - gx0) * 639), j = Math.round((gz1 - z * track.side) / (gz1 - gz0) * 239); if (i < 0 || j < 0 || i > 639 || j > 239) return lit; const o = (j * 640 + i) * 4; return lin(px[o]) * .4 + lin(px[o + 1]) * .5 + lin(px[o + 2]) * .1; };
  const all: number[] = []; for (let i = 0; i < 640 * 240; i += 37) all.push(lin(px[i * 4]) * .4 + lin(px[i * 4 + 1]) * .5 + lin(px[i * 4 + 2]) * .1); all.sort((a, b) => a - b); const lit = all[Math.floor(all.length * .93)], shade = all[Math.floor(all.length * .06)];
  return {
    group, track, mood, meta, sides, floor, mirror, mirrorSize, uniforms: { env }, gobo: { near, rn: rect(meta.ground.near), range: meta.range, lit, shade },
    sunAt: (x, z) => Math.max(0, Math.min(1, (lum(x, z) - shade) / (lit - shade))),
    tint(t) { t.forEach((c, i) => (teams[`team${i}`] ??= new THREE.Color()).set(c)); },
    board(name, t) { for (const [k, m] of mats) if (k.replace(/(@\w)?(s0|s1|ground)$/, "") === name) m.uniforms.map.value = t; },
    update(cam) { common.eye.value.setFromMatrixPosition(cam.matrixWorld); },
    dispose() { own.forEach((x) => x.dispose()); group.removeFromParent(); void renderer; },
  };
}

/** the first garage is wider than the building: leave out the lamps and screens that would hang in the open */
const trimLamps = (g: THREE.BufferGeometry, t: Track) => {
  const p = g.attributes.position, i = g.index; if (!i) return; const keep: number[] = [], x1 = t.garage.x0 - .84;
  for (let k = 0; k < i.count; k += 3) { const v = [i.getX(k), i.getX(k + 1), i.getX(k + 2)], x = (p.getX(v[0]) + p.getX(v[1]) + p.getX(v[2])) / 3; if (!(x < x1 && x > x1 - 14 && p.getZ(v[0]) * t.side > t.garage.z - .4 && p.getY(v[0]) < 4.75)) keep.push(...v); }
  g.setIndex(keep);
};
let W: THREE.DataTexture | null = null; const white = () => { if (!W) { W = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); W.needsUpdate = true; } return W; };
const fenceMat = (common: Record<string, THREE.IUniform>, keep: <T extends { dispose(): void }>(x: T) => T) => keep(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: common, vertexShader: VERT, fragmentShader: `${PARS} varying vec2 u, l; varying vec3 w, n; void main(){ vec2 p=u/.11; p=vec2(p.x+p.y,p.x-p.y)*.5; vec2 f=fwidth(p), g=abs(fract(p)-.5); float t=.022, a=max(smoothstep(.5-t-f.x,.5-t,g.x),smoothstep(.5-t-f.y,.5-t,g.y)); a=mix(a,.13,smoothstep(.25,.8,max(f.x,f.y))); gl_FragColor=vec4(air(vec3(.34,.35,.36),distance(w,cameraPosition)),a*.6); }` }));
