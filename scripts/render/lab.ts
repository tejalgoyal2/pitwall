// Dev only. Renders the real three.js car without opening a page, for judging it and for the still images.
//   in the dev server's tab:  const L = await import("/scripts/render/lab.ts"); await L.shoot({ teams: ["Ferrari"], views: ["f34"] })
// Pictures are posted to a small local receiver (see RECV) that writes them to disk.
import * as THREE from "three";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import { buildCar, groundShadow, type Car, type CarSpec } from "../../src/client/three/car";
import { TEAMS } from "../../src/client/teams";
import { createPost, type Post } from "../../src/client/three/post";

export const RECV = "http://127.0.0.1:5293/";
type V3 = [number, number, number];
/** yaw from the nose, pitch, distance, look-at, lens (degrees across the width) */
export const VIEWS: Record<string, { yaw: number; pitch: number; dist: number; at: V3; fov: number }> = {
  f34: { yaw: -36, pitch: 11, dist: 13, at: [.25, .40, 0], fov: 23 }, f34l: { yaw: 40, pitch: 16, dist: 12.5, at: [.25, .38, 0], fov: 24 },
  r34: { yaw: -146, pitch: 13, dist: 11, at: [-.1, .42, 0], fov: 26 }, chase: { yaw: -168, pitch: 14, dist: 8, at: [.6, .45, 0], fov: 32 }, back: { yaw: 180, pitch: 9, dist: 8, at: [-1, .5, 0], fov: 20 },
  side: { yaw: 90, pitch: 4, dist: 26, at: [.24, .52, 0], fov: 12.0 }, sidel: { yaw: -90, pitch: 4, dist: 26, at: [.24, .52, 0], fov: 12.0 }, front: { yaw: 0, pitch: 9, dist: 12, at: [1, .42, 0], fov: 14 }, top: { yaw: -90, pitch: 89, dist: 26, at: [.3, .2, 0], fov: 12.4 },
  nose: { yaw: -22, pitch: 20, dist: 5.4, at: [2.25, .22, 0], fov: 25 }, wheel: { yaw: -68, pitch: 8, dist: 3.6, at: [1.7, .36, -.8], fov: 25 }, wheelr: { yaw: -112, pitch: 8, dist: 3.6, at: [-1.7, .36, -.8], fov: 26 },
  cockpit: { yaw: -48, pitch: 24, dist: 4.4, at: [.25, .72, 0], fov: 26 }, onboard: { yaw: 180, pitch: 22, dist: 1.9, at: [.6, .66, 0], fov: 50 }, pod: { yaw: -70, pitch: 14, dist: 5, at: [.1, .42, -.4], fov: 28 }, rwing: { yaw: -150, pitch: 14, dist: 4.6, at: [-1.95, .58, 0], fov: 26 }, floor: { yaw: -58, pitch: 7, dist: 5, at: [.55, .25, -.5], fov: 25 }, diff: { yaw: -165, pitch: 3, dist: 4.4, at: [-2, .40, 0], fov: 24 },
};
let R: THREE.WebGLRenderer | null = null, P: Post | null = null, cars = new Map<string, Car>();
const envs = new Map<string, { env: THREE.Texture; bg: THREE.Texture | THREE.Color }>();
const renderer = (w: number, h: number) => { if (!R) { R = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); R.toneMapping = THREE.NoToneMapping; P = createPost(R, 8); R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFShadowMap; } R.setPixelRatio(1); R.setSize(w, h, false); P!.size(w, h); return R; };
const post = (c: HTMLCanvasElement, name: string, type = "image/png", q?: number) => new Promise<void>((ok) => c.toBlob(async (b) => { await fetch(RECV + name, { method: "POST", body: b }); ok(); }, type, q));

/** A dark garage under a hanging frame of light, close to the site's own. */
function garage() {
  const s = new THREE.Scene(), box = (w: number, h: number, d: number, x: number, y: number, z: number, c: string, k = 1, side: THREE.Side = THREE.FrontSide) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side })); m.position.set(x, y, z); s.add(m); };
  box(14, 4.6, 9, 0, 2.3, 0, "#202327", 1, THREE.BackSide); box(13.9, .02, 8.9, 0, .0, 0, "#5a5c5f", .8);
  for (const z of [-1.9, 1.9]) box(6.6, .05, .16, 0, 3.4, z, "#fff6ea", 34); for (const x of [-3.3, 3.3]) box(.16, .05, 3.8, x, 3.4, 0, "#fff6ea", 34); box(6.2, .05, .10, 0, 3.4, 0, "#fff6ea", 20);
  box(.05, 1.2, 5, -6.8, 1.6, 0, "#cfd8e2", 1.4); return s;
}
async function light(kind: string, _team: string) {
  let e = envs.get(kind);
  if (!e) {
    const p = new THREE.PMREMGenerator(R!);
    if (kind === "studio") e = { env: p.fromScene(garage(), .01, .1, 40).texture, bg: new THREE.Color("#1a1c1f") };
    else { const t = await new RGBELoader().loadAsync(RECV + kind + ".hdr"); t.mapping = THREE.EquirectangularReflectionMapping; e = { env: p.fromEquirectangular(t).texture, bg: t }; }
    p.dispose(); envs.set(kind, e);
  }
  return e;
}
export interface Shoot { teams?: string[]; views?: string[]; light?: string; w?: number; h?: number; tag?: string; second?: boolean; tyre?: CarSpec["tyre"]; tweak?: (c: Car) => void; expo?: number; view?: (typeof VIEWS)[string] }
export async function shoot(o: Shoot) {
  const w = o.w ?? 1400, h = o.h ?? 700, r = renderer(w, h), kind = o.light ?? "studio", out: string[] = [];
  for (const t of TEAMS.filter((x) => !o.teams || o.teams.some((k) => x.slug.startsWith(k) || x.team === k))) {
    const d = t.drivers[o.second ? 1 : 0], spec: CarSpec = { team: t.team, code: d.code, n: d.n, tyre: o.tyre ?? "M" };
    let car = cars.get("one"); if (!car) { car = await buildCar(spec); cars.set("one", car); } else car.paint(spec);
    await (car as any).ready; o.tweak?.(car);
    const s = new THREE.Scene(), e = await light(kind, t.team); s.environment = e.env; s.background = e.bg; s.environmentIntensity = kind === "studio" ? 1.25 : kind === "night" ? 1.6 : 1; s.backgroundBlurriness = .25; P!.set({ expo: o.expo ?? (kind === "night" ? 1.1 : kind === "studio" ? 1.15 : 1) });
    const g = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: kind === "studio" ? "#66686b" : "#4a4a4a", roughness: kind === "studio" ? .55 : .92 })); g.rotation.x = -Math.PI / 2; g.receiveShadow = true; s.add(g);
    const sh = groundShadow(1); s.add(sh, car.group);
    const sun = new THREE.DirectionalLight(kind === "night" ? "#fff4e2" : "#fff3df", kind === "studio" ? 1.35 : kind === "night" ? 2.2 : 3.2); sun.position.set(3.4, 7.5, -4.2); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 3, bottom: -3, near: 1, far: 18 }); sun.shadow.bias = -.0004; sun.shadow.normalBias = .012; sun.shadow.radius = 3; s.add(sun);
    for (const v of o.view ? ["custom"] : o.views ?? ["f34"]) {
      const c = o.view ?? VIEWS[v], y = THREE.MathUtils.degToRad(c.yaw), p = THREE.MathUtils.degToRad(c.pitch), cam = new THREE.PerspectiveCamera(2 * Math.atan(Math.tan(c.fov * Math.PI / 360) * h / w) * 180 / Math.PI, w / h, .05, 200);
      cam.position.set(c.at[0] + c.dist * Math.cos(y) * Math.cos(p), c.at[1] + c.dist * Math.sin(p), c.at[2] + c.dist * Math.sin(y) * Math.cos(p)); cam.lookAt(...c.at);
      sun.position.z = 4.2 * (Math.sin(y) >= 0 ? 1 : -1); r.shadowMap.needsUpdate = true;
      P!.render(s, cam, 0); const name = `${o.tag ? o.tag + "-" : ""}${t.slug}-${v}.png`; await post(r.domElement, name); out.push(name);
    }
    s.remove(car.group);
  }
  return { out, info: { calls: R!.info.render.calls, tris: R!.info.render.triangles, tex: R!.info.memory.textures } };
}

/** The top-down stills in public/cars: nose up, 6 m tall, see-through ground with a shadow, lit from the upper left. */
export async function stills(o: { only?: string[]; w?: number } = {}) {
  const W = o.w ?? 480, H = W * 2, k = 4, r = renderer(W * k, H * k), out: string[] = [], pm = new THREE.PMREMGenerator(r), room = new THREE.Scene();
  const wall = (c: number, g: THREE.BufferGeometry, x = 0, y = 0, z = 0, side: THREE.Side = THREE.BackSide) => { const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(c), side })); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m); };
  wall(.42, new THREE.SphereGeometry(20, 24, 12)); wall(9, new THREE.PlaneGeometry(9, 7), 6, 7, -7, THREE.DoubleSide); wall(1.6, new THREE.PlaneGeometry(9, 9), -6, 8, 7, THREE.DoubleSide); const env = pm.fromScene(room, .02, .1, 60).texture;
  const cam = new THREE.OrthographicCamera(-1.5, 1.5, 3, -3, .1, 30); cam.up.set(1, 0, 0); cam.position.set(.22, 12, 0); cam.lookAt(.22, 0, 0);
  const grab = () => { const c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d")!; g.imageSmoothingQuality = "high"; g.drawImage(r.domElement, 0, 0, W, H); return g.getImageData(0, 0, W, H); };
  for (const t of TEAMS.filter((x) => !o.only || o.only.includes(x.slug))) {
    const d = t.drivers[0], car = await buildCar({ team: t.team, code: d.code, n: d.n, tyre: "M" }), s = new THREE.Scene(); s.environment = env; s.environmentIntensity = 1; s.add(car.group);
    const sun = new THREE.DirectionalLight("#fff6ea", 2.6); sun.position.set(2.6, 9, -3.4); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 18 }); sun.shadow.bias = -.0004; sun.shadow.normalBias = .012; sun.shadow.radius = 6; s.add(sun);
    P!.set({ expo: 1.05, bloom: 0 }); s.background = new THREE.Color("#000"); r.shadowMap.needsUpdate = true;
    // the film grain would treble the file: average it away
    const N = 12, sum = new Float32Array(W * H * 4); for (let q = 0; q < N; q++) { P!.render(s, cam, q * .37); const a = grab().data; for (let i = 0; i < a.length; i++) sum[i] += a[i] / N; } const col = { data: sum };
    // coverage: the car in flat white on nothing
    s.background = null; r.setClearColor("#000", 0); r.setRenderTarget(null); s.overrideMaterial = new THREE.MeshBasicMaterial({ color: "#fff" }); r.clear(); r.render(s, cam); const cov = grab(); s.overrideMaterial = null;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.ShadowMaterial({ opacity: .42 })); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; s.add(ground, groundShadow(.55)); await new Promise((q) => setTimeout(q, 250));
    const none = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }); car.group.traverse((q) => { const m = q as THREE.Mesh; if (m.isMesh) m.material = none; }); r.shadowMap.needsUpdate = true; r.clear(); r.render(s, cam); const sh = grab();
    const im = new ImageData(W, H); for (let i = 0; i < im.data.length; i += 4) { const a = cov.data[i + 3] / 255, b = sh.data[i + 3] / 255; for (let j = 0; j < 3; j++) im.data[i + j] = a > .004 ? Math.min(255, col.data[i + j] / a) * (a / (a + (1 - a) * b)) : 0; im.data[i + 3] = 255 * (a + (1 - a) * b); }
    const c = document.createElement("canvas"); c.width = W; c.height = H; c.getContext("2d")!.putImageData(im, 0, 0); await post(c, `${t.slug}.webp`, "image/webp", .86); out.push(t.slug); car.dispose();
  }
  P!.set({ bloom: .1 }); return out;
}
