// The front page: a car arriving at the pit entry. The road forks, time slows
// to a crawl, and whoever is watching picks the lane. The same shape as the logo.
//
// Each call happens somewhere real, so each has its own light: hazy late sun in
// Baku, floodlights in Qatar, an afternoon in the park at Monza. The sky is
// also what the paint reflects.
//
// World: metres, +x down the road, +z to the driver's right (the pit side).
import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Compound } from "../../shared/types";
import { buildCar, groundShadow, loadCar, loadCrew, loadMini, type CarSpec } from "./car";
import { inkOn, roomFor } from "./livery";
import { pitStop } from "./room";

export type Place = "Baku" | "Qatar" | "Monza";
export interface Approach {
  /** the car takes a lane; resolves when it's worth talking about */ choose(lane: "pit" | "stay", fit: Compound): Promise<void>;
  /** a new car, a new circuit, back up the road */ next(car: CarSpec, place: Place): Promise<void>;
  /** lights a lane while it's being considered */ hint(lane: "pit" | "stay" | null): void;
  /** where a lane is on screen, in CSS pixels */ lane(l: "pit" | "stay"): { x: number; y: number };
  onPick(f: (l: "pit" | "stay") => void, over: (l: "pit" | "stay" | null) => void): void;
  dispose(): void;
}

interface Look { top: string; mid: string; low: string; fog: [string, number, number]; sun: string; sunK: number; dir: [number, number, number]; sky: string; ground: string; fill: number; road: string; verge: string; far: string; build: string; env: number }
const LOOKS: Record<Place, Look> = {
  Baku: { top: "#4f9ab8", mid: "#a9cfd6", low: "#f6e2c0", fog: ["#e9dcc4", 90, 620], sun: "#ffe3b8", sunK: 3.5, dir: [-.50, .50, -.62], sky: "#cfe6ee", ground: "#8f8674", fill: 1.15, road: "#5d5f61", verge: "#c9bfa9", far: "#c4a888", build: "#f0e6d3", env: 1.05 },
  Qatar: { top: "#0a1733", mid: "#33508a", low: "#d9a06f", fog: ["#8f7f86", 70, 560], sun: "#f3f6ff", sunK: 3.3, dir: [-.15, .95, -.5], sky: "#7f93b8", ground: "#40382f", fill: .75, road: "#4b4d52", verge: "#8f7a5c", far: "#3a3d50", build: "#8b8d97", env: .85 },
  Monza: { top: "#3f8ac6", mid: "#a3cfe4", low: "#f1f2dd", fog: ["#dbe6d8", 70, 520], sun: "#fff1d2", sunK: 3.4, dir: [-.35, .72, -.55], sky: "#d6e9f2", ground: "#6d7f55", fill: 1.1, road: "#58595a", verge: "#7f9a58", far: "#9db7a8", build: "#f1efe6", env: 1 },
};
export const inkFor: Record<Place, "dark" | "light"> = { Baku: "dark", Qatar: "light", Monza: "dark" };

const smooth = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }, clamp = (t: number) => Math.max(0, Math.min(1, t)), lerp = THREE.MathUtils.lerp, rad = THREE.MathUtils.degToRad;
const rng = (s: number) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// ---- the road: a straight, and a lane that leaves it
const ROAD = [-7.2, 5.0], LINE = -1.9, LANE_W = 4.7, BOX = 62, HOLD = -11.5;
/** middle of the pit lane at x */ const laneZ = (x: number) => lerp(2.65, 13.2, smooth((x + 2) / 40));
/** where the car goes if it pits */ const pitZ = (x: number) => lerp(LINE, laneZ(x), smooth((x + 9) / 24)) + 1.5 * smooth((x - BOX + 15) / 13);

function asphaltTexture(seed: number) {
  const S = 512, c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d")!, im = g.createImageData(S, S), R = rng(seed);
  for (let i = 0; i < S * S; i++) { const k = R(), v = 208 + (R() - .5) * 44 + (k > .985 ? 40 : k < .02 ? -52 : 0); im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
  g.putImageData(im, 0, 0);
  // slow patches, wrapped so the tile never shows an edge
  for (let i = 0; i < 26; i++) { const x = R() * S, y = R() * S, r = 40 + R() * 90, d = R() < .5 ? "0,0,0" : "255,255,255"; for (const a of [-S, 0, S]) for (const b of [-S, 0, S]) { const q = g.createRadialGradient(x + a, y + b, 0, x + a, y + b, r); q.addColorStop(0, `rgba(${d},.05)`); q.addColorStop(1, `rgba(${d},0)`); g.fillStyle = q; g.fillRect(x + a - r, y + b - r, r * 2, r * 2); } }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function textPlane(text: string, w: number, h: number, color: string, font = "400 300px 'Special Gothic Expanded One', sans-serif") {
  const c = document.createElement("canvas"); c.width = 1024; c.height = 512; const g = c.getContext("2d")!; g.font = font; g.textAlign = "center"; g.textBaseline = "alphabetic"; g.fillStyle = color;
  const m = g.measureText(text), H = m.actualBoundingBoxAscent; g.setTransform(1004 / m.width, 0, 0, 492 / H, 512, 502); g.fillText(text, 0, 0);
  // worn by tyres
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "destination-out"; const R = rng(text.length * 77); for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${R() * .35})`; g.fillRect(R() * 1024, R() * 512, 2 + R() * 26, 1 + R() * 3); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: .8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
}

export async function createApproach(o: { canvas: HTMLCanvasElement; car: CarSpec; place: Place; reduced?: boolean }): Promise<Approach> {
  const { canvas } = o, phone = matchMedia("(max-width: 760px)").matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  let dpr = Math.min(devicePixelRatio, phone ? 1.6 : 1.8); renderer.setPixelRatio(dpr);
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(36, 1, .3, 900);
  const [, crewKit] = await Promise.all([loadCar(), loadCrew().catch(() => null)]);
  const car = await buildCar(o.car), rig = new THREE.Group(); if (phone) { const kit = await loadMini(), ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }); car.group.traverse((q) => { q.castShadow = q.receiveShadow = false; }); for (const k in kit) { const m = new THREE.Mesh(kit[k], ghost); m.castShadow = true; rig.add(m); } } const contact = groundShadow(1); contact.position.y = .045; contact.renderOrder = 3; rig.add(car.group, contact); scene.add(rig);
  const fill = new THREE.DirectionalLight("#dfeef5", .9); fill.position.set(-8, 5, 7); scene.add(fill); const sun = new THREE.DirectionalLight("#fff", 3); sun.castShadow = true; sun.shadow.mapSize.set(phone ? 1024 : 2048, phone ? 1024 : 2048); Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 60 }); sun.shadow.bias = -.0005; sun.shadow.normalBias = .02; sun.shadow.radius = 3.5;
  const hemi = new THREE.HemisphereLight("#fff", "#888", 1); scene.add(sun, sun.target, hemi);

  // ------------------------------------------------------------ the place
  let world = new THREE.Group(), own: { dispose(): void }[] = [], env: THREE.WebGLRenderTarget | null = null, lit: { pit: THREE.MeshBasicMaterial; stay: THREE.MeshBasicMaterial } | null = null, crew: THREE.Group | null = null;
  const build = (place: Place, spec: CarSpec) => {
    scene.remove(world); own.forEach((x) => x.dispose()); own = []; world = new THREE.Group(); scene.add(world);
    const L = LOOKS[place], R = rng(place.length * 991 + 7), keep = <T extends { dispose(): void }>(x: T) => (own.push(x), x);
    const mats = new Map<string, THREE.MeshStandardMaterial>(), mat = (c: string, r = .9, extra: THREE.MeshStandardMaterialParameters = {}) => { const k = c + r + JSON.stringify(extra); let m = mats.get(k); if (!m) mats.set(k, (m = keep(new THREE.MeshStandardMaterial({ color: c, roughness: r, ...extra })))); return m; };
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, p?: [number, number, number], cast = false) => { const q = new THREE.Mesh(keep(g), m); if (p) q.position.set(...p); q.receiveShadow = true; q.castShadow = cast; world.add(q); return q; };
    /** boxes are collected and drawn once per material */ const boxes = new Map<THREE.Material, THREE.BufferGeometry[]>(), box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => { let l = boxes.get(m); if (!l) boxes.set(m, (l = [])); l.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z)); };
    scene.fog = new THREE.Fog(L.fog[0], L.fog[1], L.fog[2]);
    sun.color.set(L.sun); sun.intensity = L.sunK; hemi.color.set(L.sky); hemi.groundColor.set(L.ground); hemi.intensity = L.fill;

    // sky, and the same sky pre-filtered as the light on the paint
    const dome = (r: number) => { const g = new THREE.SphereGeometry(r, 48, 32), p = g.attributes.position, col: number[] = [], a = new THREE.Color(L.top), b = new THREE.Color(L.mid), c = new THREE.Color(L.low), gr = new THREE.Color(L.road).multiplyScalar(.55), q = new THREE.Color(); for (let i = 0; i < p.count; i++) { const y = p.getY(i) / r; if (y < 0) q.copy(c).lerp(gr, smooth(-y * 7)); else if (y < .20) q.copy(c).lerp(b, smooth(y / .20)); else q.copy(b).lerp(a, smooth((y - .20) / .62)); col.push(q.r, q.g, q.b); } g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); return g; };
    const sky = mesh(dome(760), keep(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, toneMapped: false, depthWrite: false }))); sky.renderOrder = -10;
    {
      const s = new THREE.Scene(), m = new THREE.Mesh(dome(30), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })); s.add(m);
      const panel = (w: number, h: number, p: [number, number, number], e: number, c: string) => { const q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(e), side: THREE.DoubleSide })); q.position.set(...p); q.lookAt(0, 0, 0); s.add(q); };
      const d = L.dir; panel(7, 7, [d[0] * 20, d[1] * 20, d[2] * 20], place === "Qatar" ? 7 : 16, L.sun); panel(34, 1.7, [4, 9, 17], place === "Qatar" ? 12 : 3.4, "#ffffff"); panel(34, 1.5, [-4, 8, -17], place === "Qatar" ? 12 : 2.6, "#ffffff"); if (place === "Qatar") panel(20, 2, [0, 18, 0], 10, "#ffffff");
      const pm = new THREE.PMREMGenerator(renderer), rt = pm.fromScene(s, .02); pm.dispose(); env?.dispose(); env = rt; scene.environment = rt.texture; scene.environmentIntensity = L.env; s.traverse((q) => { const k = q as THREE.Mesh; if (k.isMesh) { k.geometry.dispose(); (k.material as THREE.Material).dispose(); } });
    }

    // ground, asphalt and paint
    const noise = keep(asphaltTexture(5)); mesh(new THREE.PlaneGeometry(1500, 900).rotateX(-Math.PI / 2), mat(L.verge, 1), [300, -.06, 0]);
    const roadM = keep(new THREE.MeshStandardMaterial({ color: L.road, map: noise, roughness: place === "Qatar" ? .62 : .86, metalness: 0 }));
    /** a ribbon between two offsets, along x */
    const strip = (x0: number, x1: number, a: (x: number) => number, b: (x: number) => number, y: number, m: THREE.Material, n = 60) => { const pos: number[] = [], uv: number[] = [], idx: number[] = [], nor: number[] = []; for (let i = 0; i <= n; i++) { const x = lerp(x0, x1, i / n), p = a(x), q = b(x); pos.push(x, y, p, x, y, q); uv.push(x / 5, p / 5, x / 5, q / 5); nor.push(0, 1, 0, 0, 1, 0); if (i < n) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } } const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return mesh(g, m); };
    strip(-90, 620, () => ROAD[0], () => ROAD[1], 0, roadM, 40);
    const laneM = keep(roadM.clone()); laneM.color.multiplyScalar(1.05); strip(-90, 46, (x) => laneZ(x) - LANE_W / 2, (x) => laneZ(x) + LANE_W / 2, .012, laneM, 170); strip(46, 420, () => 13.2 - LANE_W / 2, () => 19, .012, laneM, 10); strip(40, 46, (x) => laneZ(x) - LANE_W / 2, (x) => lerp(laneZ(x) + LANE_W / 2, 19, smooth((x - 40) / 6)), .013, laneM, 12);
    // rubber laid down on the line
    const rubber = keep(new THREE.MeshBasicMaterial({ color: "#0c0c0e", transparent: true, opacity: .17, depthWrite: false })); for (const z of [LINE - .95, LINE + .57]) strip(-90, 420, () => z, () => z + .42, .015, rubber, 4); for (const z of [-.95, .57]) strip(-9, BOX + 4, (x) => pitZ(x) + z, (x) => pitZ(x) + z + .36, .024, rubber, 120);
    const white = mat("#f4f3ee", .75), yellow = mat("#ffc400", .75), paint = (x0: number, x1: number, z: (x: number) => number, w = .16, m: THREE.Material = white, n = 60) => strip(x0, x1, (x) => z(x) - w / 2, (x) => z(x) + w / 2, .026, m, n);
    paint(-90, 420, () => ROAD[0] + .25, .2, white, 4); paint(-90, -2, () => ROAD[1] - .2, .2, white, 4); paint(30, 420, () => ROAD[1] - .2, .2, white, 4);
    for (let q = -88; q < -8; q += 6) paint(q, q + 3, () => laneZ(-2) - LANE_W / 2 + .05, .2, white, 2); paint(-6, 46, (x) => laneZ(x) - LANE_W / 2 + .05, .2, white, 130); paint(-2, 46, (x) => laneZ(x) + LANE_W / 2 - .12, .2, white, 90); paint(46, 400, () => 13.2 - LANE_W / 2 + .1, .2, white, 4); paint(42, 400, () => 15.65, .13, white, 4);
    // the painted wedge between track and pit lane
    for (let i = 0; i < 9; i++) { const x = 12 + i * 2.5; const a = ROAD[1] + .15, b = laneZ(x) - LANE_W / 2 - .15; if (b - a < .5) continue; const g = new THREE.BufferGeometry(); const w = .55; g.setAttribute("position", new THREE.Float32BufferAttribute([x, .02, a, x + w, .02, a, x + 2.4, .02, b, x + 2.4 + w, .02, b], 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 2, 1, 1, 2, 3]); mesh(g, white); }
    const word = textPlane("PIT", 2.9, 9.5, "#f6f4ec"); word.rotation.set(-Math.PI / 2, 0, -Math.PI / 2); word.position.set(14, .03, laneZ(14)); word.rotation.z = -Math.PI / 2 - Math.atan2(laneZ(16) - laneZ(12), 4); world.add(word); keep(word.geometry); keep(word.material as THREE.Material);
    // grid slots on the straight, as on any real one
    for (let i = 0; i < 10; i++) { const z = i % 2 ? 2.9 : -4.3, x = 26 + i * 8; box(.16, .005, 2.5, white, x, .024, z); box(1.5, .005, .16, white, x - .75, .024, z - 1.25); box(1.5, .005, .16, white, x - .75, .024, z + 1.25); }
    // the two choices, as light on the road
    lit = { pit: keep(new THREE.MeshBasicMaterial({ color: "#ffd400", transparent: true, opacity: 0, depthWrite: false, toneMapped: false })), stay: keep(new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0, depthWrite: false, toneMapped: false })) };
    const pl = strip(-2, 52, (x) => laneZ(x) - LANE_W / 2 + .2, (x) => laneZ(x) + LANE_W / 2 - .25, .034, lit.pit, 90), st = strip(-2, 120, () => ROAD[0] + .5, (x) => Math.min(ROAD[1] - .4, x < 14 ? laneZ(x) - LANE_W / 2 - .1 : 99), .034, lit.stay, 60); pl.userData.lane = "pit"; st.userData.lane = "stay"; pl.receiveShadow = st.receiveShadow = false;
    // run-off on the right, painted, with a barrier behind it
    { const ro = mat(place === "Baku" ? "#4b8f9f" : place === "Qatar" ? "#7a2f45" : "#6f7274", .85); strip(-90, 30, (x) => laneZ(x) + LANE_W / 2, () => 23, .008, ro, 60); for (let i = 0; i < 9; i++) { const x = -80 + i * 12.4, a = laneZ(x + 3) + LANE_W / 2 + .4; if (23 - a < 2) continue; const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute([x, .014, a, x + 1.1, .014, a, x + 9, .014, 23, x + 10.1, .014, 23], 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 2, 1, 1, 2, 3]); mesh(g, white); }
      for (let i = 0; i < 30; i++) box(3.9, 1.0, .7, i % 2 ? white : ro, -88 + i * 4, .5, 23.4); }
    // kerb on the left edge
    for (let i = 0; i < 36; i++) box(1.9, .05, .75, i % 2 ? white : mat("#c9302a", .7), -20 + i * 1.95, .01, ROAD[0] - .38);

    // ---- pit wall: concrete, fence, and the stand the site is named after
    const conc = mat(L.build, .9), dark = mat("#22252a", .6), glass = mat("#11161d", .15, { metalness: .3 });
    box(330, 1.05, .32, conc, 38 + 165, .52, 8.1); box(330, .16, .34, mat("#ffffff", .7), 38 + 165, 1.02, 8.1);
    const team = (t: string) => mat(roomFor(t), .55), names = ["McLaren", "Mercedes", "Red Bull Racing", "Ferrari", "Williams", "Racing Bulls", "Aston Martin", "Haas F1 Team", "Audi", "Alpine", "Cadillac"], order = [spec.team, ...names.filter((n) => n !== spec.team)];
    for (let i = 1; i < 8; i++) { const x = BOX + 6 + i * 17, m = team(order[i % order.length]); box(5.2, .12, 1.9, m, x, 2.62, 8.1); box(5.2, .5, .1, m, x, 2.4, 9.02); for (const s of [-2.4, 2.4]) { box(.1, 2.6, .1, dark, x + s, 1.3, 8.9); box(.1, 2.6, .1, dark, x + s, 1.3, 7.3); } box(4.4, .7, .08, glass, x, 1.75, 7.5); }
    // ---- garages
    const G = 19, gx0 = 44; box(300, 4.2, 9, conc, gx0 + 150, 6.3, G + 4.6); box(300, .5, 10, mat("#ffffff", .7), gx0 + 150, 8.6, G + 4.2); box(300, 4, .3, mat("#17191d", .9), gx0 + 150, 2, G + 6); box(300, 1.3, .14, glass, gx0 + 150, 6.6, G + .05); box(300, 1.0, .1, mat("#d7dadb", .5), gx0 + 150, 7.75, G - .25);
    for (let i = 0; i < 17; i++) { const x = BOX - 17 + i * 17, tn = order[((i - 1) % order.length + order.length) % order.length], m = team(tn); box(1.1, 4.3, 7, conc, x - 8.5, 2.1, G + 3.4); box(15.6, .95, .2, m, x, 3.95, G - .02); if (x < 230) { const w = textPlane(tn.replace(" Racing", "").replace(" F1 Team", "").toUpperCase(), Math.min(9, tn.length * .62), .55, inkOn(roomFor(tn))); w.position.set(x, 3.95, G - .14); w.rotation.y = Math.PI; world.add(w); keep(w.geometry); keep(w.material as THREE.Material); } const inner = mesh(new THREE.PlaneGeometry(15.6, 3.4), keep(new THREE.MeshBasicMaterial({ color: place === "Qatar" ? "#c6ccd6" : "#8e9298" })), [x, 1.7, G + 5.8]); inner.rotation.y = Math.PI; box(3.2, 1.5, .8, m, x - 4, .75, G + 4.6); box(3.2, 1.5, .8, m, x + 4, .75, G + 4.6); }
    strip(43, 345, () => 18.9, () => 26, .02, mat("#c9c8c1", .85), 4); // the garage floor
    // our box, painted on the lane
    { const m = team(spec.team), z = pitZ(BOX); for (const s of [-1, 1]) { box(.2, .012, 3.1, m, BOX + s * 3.3, .03, z); box(1.6, .012, .2, m, BOX + s * 2.6, .03, z - 1.5); box(1.6, .012, .2, m, BOX + s * 2.6, .03, z + 1.5); } box(.35, .012, 2.6, yellow, BOX + 3.0, .032, z); }

    // ---- left side: fence and stands full of people
    const fence = keep(new THREE.MeshBasicMaterial({ color: "#1b1e22", transparent: true, opacity: .26, depthWrite: false })); box(560, 1.0, .3, conc, 200, .5, -11.4); { const f = mesh(new THREE.PlaneGeometry(560, 2.4), fence, [200, 2.2, -11.4]); f.receiveShadow = false; }
    const posts: THREE.BufferGeometry[] = []; for (let x = -60; x < 420; x += 6) posts.push(new THREE.BoxGeometry(.09, 3.4, .09).translate(x, 1.7, -11.35)); mesh(mergeGeometries(posts)!, dark);
    const seats: [number, number, number][] = []; const stand = (x0: number, x1: number, z0: number, rows: number) => { for (let r = 0; r < rows; r++) { box(x1 - x0, .7, 1, conc, (x0 + x1) / 2, 1.5 + r * .62, z0 - r * 1.0); for (let x = x0 + .5; x < x1; x += .78) if (R() < .82) seats.push([x + R() * .3, 2.2 + r * .62, z0 - r + .1]); } box(x1 - x0, 1.6 + rows * .6, .4, conc, (x0 + x1) / 2, .8 + rows * .3, z0 - rows); if (rows > 9) { box(x1 - x0 + 2, .25, rows * 1.0 + 3, mat("#ffffff", .7), (x0 + x1) / 2, 5.2 + rows * .62, z0 - rows / 2); for (let x = x0; x <= x1; x += 14) box(.25, 6.2 + rows * .5, .25, dark, x, (6.2 + rows * .5) / 2, z0 - rows - .3); } };
    stand(26, 96, -15, phone ? 8 : 13); stand(110, 200, -15, 9); if (place !== "Monza") stand(-46, 10, -16, 5);
    { const g = keep(mergeGeometries([new THREE.CapsuleGeometry(.2, .32, 2, 6).translate(0, .32, 0), new THREE.SphereGeometry(.135, 6, 5).translate(0, .80, 0)])!), im = new THREE.InstancedMesh(g, mat("#ffffff", .9), seats.length), M = new THREE.Matrix4(), C = new THREE.Color(), pal = [roomFor(spec.team), roomFor(spec.team), "#efe9dc", "#d8d4cb", "#c23a2f", "#2f4b7c", "#e6b93c", "#3b3f45", "#8fa9b8"]; seats.forEach((p, i) => { im.setMatrixAt(i, M.makeTranslation(...p)); im.setColorAt(i, C.set(pal[Math.floor(R() * pal.length)]).multiplyScalar(.75 + R() * .3)); }); keep(im); world.add(im); }
    // gantry over the straight
    for (const z of [ROAD[0] - 2, 7.0]) box(.5, 7.2, .5, dark, 92, 3.6, z); box(.9, 1.5, 16.5, dark, 92, 6.8, -1.1); { const w = textPlane(place === "Qatar" ? "LUSAIL" : place.toUpperCase(), 7, 1, "#ffffff"); w.position.set(91.5, 6.8, -1.1); w.rotation.y = -Math.PI / 2; world.add(w); keep(w.geometry); keep(w.material as THREE.Material); }

    // ---- the horizon
    const far = mat(L.far, 1), inst = (g: THREE.BufferGeometry, m: THREE.Material, list: { p: [number, number, number]; s: [number, number, number]; r?: number; c?: string }[]) => { const im = new THREE.InstancedMesh(keep(g), m, list.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), U = new THREE.Vector3(0, 1, 0), C = new THREE.Color(); list.forEach((q, i) => { im.setMatrixAt(i, M.compose(new THREE.Vector3(...q.p), Q.setFromAxisAngle(U, q.r ?? 0), new THREE.Vector3(...q.s))); if (q.c) im.setColorAt(i, C.set(q.c)); }); keep(im); world.add(im); };
    if (place === "Baku") {
      const list: any[] = []; for (let i = 0; i < 190; i++) { const a = R(), x = 170 + a * 300, z = R() < .5 ? -44 - R() * 260 : 46 + R() * 210, h = 7 + R() ** 2 * 26; if (z > 40 && x < 330) { i--; continue; } list.push({ p: [x, h / 2, z], s: [10 + R() * 16, h, 10 + R() * 14], c: ["#e4cfae", "#d9bf9b", "#efdfc4", "#cdb091", "#dcc8ab"][Math.floor(R() * 5)] }); }
      inst(new THREE.BoxGeometry(1, 1, 1), mat("#ffffff", .95), list);
      // the Flame Towers
      const s = new THREE.Shape(); s.moveTo(-10, 0); s.bezierCurveTo(-15, 30, -13, 55, -1, 92); s.bezierCurveTo(2, 74, 12, 60, 13, 34); s.bezierCurveTo(13.5, 20, 12, 8, 10, 0); const g = new THREE.ExtrudeGeometry(s, { depth: 14, bevelEnabled: true, bevelSize: 2, bevelThickness: 3, bevelSegments: 3, curveSegments: 16 }).rotateY(-Math.PI / 2 + .25), fm = mat("#8fa3ad", .35, { metalness: .35 });
      inst(g, fm, [{ p: [440, 0, 62], s: [1.1, 1.1, 1.1], r: .2 }, { p: [455, 0, 100], s: [1.1, .92, 1.1], r: -.4 }, { p: [430, 0, 128], s: [1.1, .84, -1.1], r: .5 }]);
      // the Caspian, a promenade and its palms
      const sea = mesh(new THREE.PlaneGeometry(520, 620).rotateX(-Math.PI / 2), keep(new THREE.MeshStandardMaterial({ color: "#2f8ea3", roughness: .22, metalness: .1 })), [40, -.03, 346]); sea.receiveShadow = false;
      box(140, .7, .5, mat("#ffffff", .8), -36, .35, 35.8);
      const palms: any[] = [], tops: any[] = []; for (let i = 0; i < 11; i++) { const x = -34 + i * 7.4, h = 6 + R() * 1.6; palms.push({ p: [x, h / 2, 33], s: [.34, h, .34], c: "#8a7358" }); for (let q = 0; q < 7; q++) tops.push({ p: [x, h, 33], s: [1, .8 + R() * .3, 1], r: q * .9 + R() * .3, c: ["#4d7d57", "#5c8d5f", "#3f6d4e"][q % 3] }); }
      inst(new THREE.CylinderGeometry(.7, 1, 1, 7), mat("#ffffff", .9), palms);
      const fr = new THREE.PlaneGeometry(.62, 3.0, 1, 6).rotateX(-Math.PI / 2).translate(0, 0, 1.5), fp = fr.attributes.position; for (let i = 0; i < fp.count; i++) { const zz = fp.getZ(i); fp.setY(i, .55 * Math.sin(zz * 1.05) - .16 * zz * zz * .9); fp.setX(i, fp.getX(i) * (1 - (zz / 3.2) ** 2)); } fr.computeVertexNormals(); inst(fr, mat("#ffffff", .9, { side: THREE.DoubleSide }), tops);
    } else if (place === "Qatar") {
      const g = new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2); inst(g, far, Array.from({ length: 24 }, () => ({ p: [260 + R() * 160, -2, (R() - .5) * 620] as any, s: [60 + R() * 60, 6 + R() * 14, 60 + R() * 60] as any })));
      const masts: any[] = [], lamps: any[] = []; for (let i = -3; i < 7; i++) for (const z of [-40, 44]) { if (z > 0 && i > 0) continue; const x = 20 + i * 42; masts.push({ p: [x, 13, z], s: [.5, 26, .5] }); lamps.push({ p: [x, 26, z], s: [.6, 3.4, 6.5] }); } inst(new THREE.BoxGeometry(1, 1, 1), dark, masts); inst(new THREE.BoxGeometry(1, 1, 1), keep(new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffffff").multiplyScalar(1.0), fog: false, toneMapped: false })), lamps);
      // Katara Towers: two crossed crescents
      const s = new THREE.Shape(); s.absarc(0, 0, 40, rad(-68), rad(68), false); s.absarc(-9, 0, 36, rad(62), rad(-62), true); const cg = new THREE.ExtrudeGeometry(s, { depth: 9, bevelEnabled: false, curveSegments: 40 }).rotateZ(Math.PI / 2).translate(0, -14, 0).rotateY(-Math.PI / 2), cm = mat("#c8a98a", .4, { emissive: "#7a5a3c", emissiveIntensity: .5 }); void cg; const s2 = new THREE.Shape(); s2.absarc(0, 40, 40, Math.PI, 0, false); s2.absarc(0, 46, 36.5, 0, Math.PI, true); const g2 = new THREE.ExtrudeGeometry(s2, { depth: 9, bevelEnabled: false, curveSegments: 40 }).rotateY(-Math.PI / 2 + .2); inst(g2, cm, [{ p: [360, 0, -84], s: [1, 1, 1] }]);
      const list: any[] = []; for (let i = 0; i < 40; i++) { const h = 8 + R() ** 2 * 40; list.push({ p: [330 + R() * 110, h / 2, -160 + R() * 150], s: [9 + R() * 9, h, 9 + R() * 9], c: ["#59617a", "#4a5168", "#6b6f82"][Math.floor(R() * 3)] }); } inst(new THREE.BoxGeometry(1, 1, 1), mat("#ffffff", .8), list);
    } else {
      const trees: any[] = [], T = ["#55793f", "#638a4a", "#486b38", "#739955", "#3f6135"]; for (let i = 0; i < (phone ? 260 : 520); i++) { const s = R() < .5 ? -1 : 1, x = -40 + R() * 460, z = s * ((s < 0 ? 34 : 44) + R() * 90), k = 3.4 + R() * 3.6; trees.push({ p: [x, k * .95 + 1.5, z], s: [k * .82, k * 1.25, k * .82], r: R() * 6, c: T[Math.floor(R() * T.length)] }); }
      const ico = new THREE.IcosahedronGeometry(1, 3); ico.deleteAttribute("uv"); ico.deleteAttribute("normal"); const blob = mergeVertices(ico), p = blob.attributes.position; for (let i = 0; i < p.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(p, i), n = 1 + .10 * Math.sin(v.x * 6.1 + v.y * 5.3) * Math.cos(v.z * 5.4 - v.y * 3) + .05 * Math.sin(v.y * 13 + v.x * 11) * Math.sin(v.z * 12); p.setXYZ(i, v.x * n, v.y * n, v.z * n); } blob.computeVertexNormals(); inst(blob, mat("#ffffff", 1), trees);
      // the Alps, faint
      const s = new THREE.Shape(); s.moveTo(-420, 0); let x = -420; while (x < 420) { s.lineTo(x, 22 + 26 * Math.abs(Math.sin(x * .021)) + R() * 16); x += 13 + R() * 16; } s.lineTo(420, 0); const m = mesh(new THREE.ShapeGeometry(s).rotateY(-Math.PI / 2), keep(new THREE.MeshBasicMaterial({ color: "#b9cdd2", fog: false })), [640, 0, 0]); m.receiveShadow = false;
    }

    boxes.forEach((l, m) => { mesh(mergeGeometries(l)!, m); l.forEach((g) => g.dispose()); });

    // ---- the crew, waiting around the box
    crew = null; if (crewKit) {
      crew = new THREE.Group(); const suit = mat(roomFor(spec.team), .7, { vertexColors: true }), hat = mat("#f2f2ef", .3), boot = mat("#1a1b1e", .8), z0 = pitZ(BOX);
      const man = (kind: "crouch" | "stand", x: number, z: number, face: number) => { const g = new THREE.Group(); for (const [k, geo] of Object.entries(crewKit[kind])) { const q = new THREE.Mesh(geo, k === "helmet" ? hat : k === "dark" ? boot : suit); q.castShadow = true; q.receiveShadow = true; g.add(q); } g.position.set(x, 0, z); g.rotation.y = face; crew!.add(g); };
      for (const [wx, s] of [[1.7, 1], [1.7, -1], [-1.7, 1], [-1.7, -1]] as const) { man("crouch", BOX + wx, z0 + s * 1.95, s * Math.PI / 2); if (s > 0) { man("stand", BOX + wx + .8, z0 + 2.4, Math.PI / 2 + .25); man("stand", BOX + wx - .85, z0 + 2.45, Math.PI / 2 - .3); } }
      man("crouch", BOX - 3.1, z0, 0); man("stand", BOX + 3.9, z0 + 1.0, Math.PI - .5); world.add(crew);
    }
  };

  // ------------------------------------------------------------ camera, in polar terms around the car
  interface View { yaw: number; pitch: number; dist: number; at: [number, number, number]; fov: number; off: [number, number] }
  const wide = () => W / H, V = {
    ask: (): View => wide() < .85 ? { yaw: -164, pitch: 13, dist: 17, at: [4.2, .2, 2.2], fov: 44, off: [-.02, .10] } : { yaw: -156, pitch: 10.5, dist: 13.6, at: [2.2, .2, 2.5], fov: 36, off: [-.02, .185] },
    intro: (): View => ({ yaw: -128, pitch: 7, dist: 9, at: [.5, .5, 0], fov: 40, off: [0, .06] }),
    pit: (): View => wide() < .85 ? { yaw: -52, pitch: 15, dist: 16, at: [0, .7, 0], fov: 42, off: [0, -.16] } : { yaw: -44, pitch: 13, dist: 11.2, at: [0, .75, 0], fov: 34, off: [.17, .06] },
    stay: (): View => wide() < .85 ? { yaw: -28, pitch: 7, dist: 15, at: [0, .6, 0], fov: 42, off: [0, -.12] } : { yaw: -31, pitch: 5.5, dist: 10.6, at: [0, .55, 0], fov: 33, off: [.17, .1] },
  };
  let W = 1, H = 1, dead = false, raf = 0, last = 0, seen = true, view: View, x = HOLD, speed = 0, z = LINE, head = 0, mode: "ask" | "go" | "end" = "ask", hot: "pit" | "stay" | null = null, tx = 0, ty = 0, mx = 0, my = 0, t0 = 0;
  const pickF: { pick?: (l: "pit" | "stay") => void; over?: (l: "pit" | "stay" | null) => void } = {};
  const mixV = (a: View, b: View, k: number): View => ({ yaw: lerp(a.yaw, b.yaw, k), pitch: lerp(a.pitch, b.pitch, k) + Math.sin(k * Math.PI) * 2.5, dist: lerp(a.dist, b.dist, k) + Math.sin(k * Math.PI) * 1.4, at: [0, 1, 2].map((i) => lerp(a.at[i], b.at[i], k)) as any, fov: lerp(a.fov, b.fov, k), off: [lerp(a.off[0], b.off[0], k), lerp(a.off[1], b.off[1], k)] });
  const aim = new THREE.Vector3();
  const place = () => {
    rig.position.set(x, 0, z); rig.rotation.y = -head; sun.position.set(x, 0, z).addScaledVector(new THREE.Vector3(...LOOKS[now].dir).normalize(), 30); sun.target.position.set(x, 0, z);
    const y = rad(view.yaw + mx * 1.6), p = rad(view.pitch + my * .8), d = view.dist; aim.set(x + view.at[0], view.at[1], z + view.at[2]);
    cam.fov = view.fov; cam.aspect = W / H; cam.position.set(aim.x + d * Math.cos(y) * Math.cos(p), Math.max(.5, aim.y + d * Math.sin(p)), aim.z + d * Math.sin(y) * Math.cos(p)); cam.lookAt(aim); cam.setViewOffset(W, H, -view.off[0] * W, -view.off[1] * H, W, H); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  };
  let now: Place = o.place; build(now, o.car); view = V.ask();
  const size = () => { const r = canvas.getBoundingClientRect(); W = Math.max(1, r.width); H = Math.max(1, r.height); renderer.setSize(W, H, false); if (mode === "ask" && !anims.length) view = V.ask(); dirty = 3; };

  type Anim = { t: number; ms: number; f: (t: number) => void; done: () => void }; let anims: Anim[] = [], dirty = 3;
  const play = (ms: number, f: (t: number) => void) => new Promise<void>((done) => { if (o.reduced) { f(1); dirty = 3; done(); } else anims.push({ t: 0, ms, f, done }); });
  const go = (nx: number, nz: number, h: number) => { const d = Math.hypot(nx - x, nz - z); car.roll(d); speed = d; x = nx; z = nz; head = h; };
  let slow = 0, frames = 0, spent = 0;
  const step = (dt: number) => {
    if (anims.length) { const cur = anims; anims = []; for (const a of cur) { a.t = Math.min(a.ms, a.t + dt); a.f(a.t / a.ms); if (a.t >= a.ms) a.done(); else anims.push(a); } dirty = 2; }
    // time has almost stopped: the car still creeps, but it never gets there
    if (mode === "ask" && !anims.length && !o.reduced) { t0 += dt; go(HOLD + 3.2 * (1 - Math.exp(-t0 / 9000)), LINE, 0); dirty = 2; }
    if (mode === "end" && slow > 0 && !o.reduced) { go(x + slow * dt, z, 0); slow *= Math.exp(-dt / 9000); dirty = 2; }
    const k = 1 - Math.exp(-dt / 220); mx += (tx - mx) * k; my += (ty - my) * k; if (Math.abs(tx - mx) + Math.abs(ty - my) > .003) dirty = 2;
    if (lit) for (const l of ["pit", "stay"] as const) { const to = mode !== "ask" ? 0 : hot === l ? (l === "pit" ? .5 : .26) : 0, m = lit[l]; if (Math.abs(m.opacity - to) > .004) { m.opacity += (to - m.opacity) * (1 - Math.exp(-dt / 90)); m.visible = true; dirty = 2; } else m.visible = to > 0; }
    if (dirty > 0) { dirty--; place(); renderer.render(scene, cam); }
    // step the resolution down once if this machine can't keep up
    if (dt < 200) { frames++; spent += dt; if (frames === 90) { if (spent / frames > 24 && dpr > 1) { dpr = Math.max(1, dpr * .72); renderer.setPixelRatio(dpr); size(); } frames = 0; spent = 0; } }
  };
  const ro = new ResizeObserver(size); ro.observe(canvas); size();
  const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) dirty = 3; }); io.observe(canvas);
  const tick = (n: number) => { if (dead) return; raf = requestAnimationFrame(tick); const dt = Math.min(50, n - (last || n)); last = n; if (seen) step(dt); };

  const out = (t: number) => 1 - (1 - t) ** 3.4, io3 = (t: number) => (t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
  const arrive = () => { mode = "ask"; t0 = 0; const a = V.intro(), b = V.ask(); return play(2300, (t) => { go(lerp(-78, HOLD, out(t)), LINE, 0); view = mixV(a, b, io3(clamp(t * 1.12 - .06))); }).then(() => { view = V.ask(); }); };

  // ------------------------------------------------------------ hands
  const ev = new AbortController(), ray = new THREE.Raycaster(), over = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / W) * 2 - 1, -((e.clientY - r.top) / H) * 2 + 1), cam); const h = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), aim.clone()); if (!h || h.x < 0) return null; if (Math.abs(h.z - laneZ(h.x)) < LANE_W / 2 && h.x < 60) return "pit" as const; return h.z > ROAD[0] && h.z < ROAD[1] && h.x < 160 ? "stay" as const : null; };
  canvas.addEventListener("pointermove", (e) => { const l = mode === "ask" && e.pointerType === "mouse" ? over(e) : null; canvas.style.cursor = l ? "pointer" : ""; if (l !== hot) { hot = l; pickF.over?.(l); } }, { signal: ev.signal });
  canvas.addEventListener("pointerleave", () => { if (hot) { hot = null; pickF.over?.(null); } }, { signal: ev.signal });
  canvas.addEventListener("click", (e) => { if (mode !== "ask") return; const l = over(e as PointerEvent); if (l) pickF.pick?.(l); }, { signal: ev.signal });
  if (matchMedia("(pointer: fine)").matches && !o.reduced) addEventListener("pointermove", (e) => { tx = (e.clientX / innerWidth - .5) * 2; ty = (e.clientY / innerHeight - .5) * 2; }, { signal: ev.signal, passive: true });

  const v3 = new THREE.Vector3(), api: Approach = {
    async choose(l, fit) {
      mode = "go"; hot = null; canvas.style.cursor = ""; const x0 = x, a = structuredClone(view);
      if (l === "pit") {
        const b = V.pit(); if (o.reduced) { go(BOX, pitZ(BOX), 0); view = b; car.setTyre(fit); mode = "end"; dirty = 3; return; }
        await play(2700, (t) => { const u = 1 - (1 - t) ** 2.1, nx = lerp(x0, BOX, u), h = Math.atan2(pitZ(nx + .4) - pitZ(nx - .4), .8); car.steer(-h * .55 * (1 - smooth((t - .8) / .2))); go(nx, pitZ(nx), h); view = mixV(a, b, io3(clamp((t - .16) / .84))); });
        await pitStop(car, fit, play, 2300); mode = "end";
      } else {
        const b = V.stay(); if (o.reduced) { go(128, LINE, 0); view = b; mode = "end"; dirty = 3; return; }
        await play(3000, (t) => { go(lerp(x0, 132, t < .5 ? .5 * (2 * t) ** 2.4 : 1 - .5 * (2 - 2 * t) ** 1.9), LINE, 0); view = mixV(a, b, io3(clamp((t - .22) / .78))); });
        slow = .0022; mode = "end";
      }
    },
    async next(spec, p) { anims = []; slow = 0; now = p; build(p, spec); car.steer(0); car.paint(spec); x = o.reduced ? HOLD : -78; z = LINE; head = 0; view = V.intro(); dirty = 3; place(); renderer.render(scene, cam); await arrive(); },
    hint(l) { if (mode === "ask") hot = l; dirty = 2; },
    lane(l) { l === "pit" ? v3.set(15, 0, laneZ(15)) : v3.set(24, 0, -2.6); v3.project(cam); return { x: (v3.x * .5 + .5) * W, y: (-v3.y * .5 + .5) * H }; },
    onPick(f, g) { pickF.pick = f; pickF.over = g; },
    dispose() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); ev.abort(); own.forEach((q) => q.dispose()); env?.dispose(); car.dispose(); renderer.dispose(); },
  };
  if (import.meta.env.DEV) (window as any).__app = { api, V, step: (ms: number, n = 1) => { for (let i = 0; i < n; i++) { dirty = 3; step(ms); } }, view: (v: Partial<View>) => { view = { ...view, ...v }; dirty = 3; place(); renderer.render(scene, cam); }, info: () => renderer.info.render, mode: () => mode, at: (nx: number) => { x = nx; z = LINE; } };
  if (o.reduced) { place(); renderer.render(scene, cam); } else { x = -78; view = V.intro(); place(); renderer.render(scene, cam); void arrive(); }
  raf = requestAnimationFrame(tick);
  return api;
}
