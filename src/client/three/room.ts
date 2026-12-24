// The colour room: one car in a seamless studio painted in its team's colour.
// The room is just CSS behind a transparent canvas, so floor and page are the
// same surface and nothing has an edge. The light comes from a tiny studio we
// build and pre-filter per colour, so the paint picks up its surroundings.
//
// It can do the one thing this site is about: a pit stop.
import * as THREE from "three";
import type { Compound } from "../../shared/types";
import { buildCar, groundShadow, loadCar, tyreTexture, type Car, type CarSpec } from "./car";
import { inkOn, roomFor } from "./livery";

export interface Shot { yaw: number; pitch: number; dist: number; at: [number, number, number]; fov?: number }
export const SHOTS = {
  hero: { yaw: -36, pitch: 9, dist: 12.6, at: [.05, .42, 0], fov: 25 },
  front: { yaw: -14, pitch: 7, dist: 11.6, at: [.3, .42, 0], fov: 25 },
  side: { yaw: -90, pitch: 5, dist: 14.2, at: [.12, .42, 0], fov: 23 },
  wheel: { yaw: -62, pitch: 6, dist: 5.6, at: [1.35, .38, -.45], fov: 25 },
  rear: { yaw: -146, pitch: 13, dist: 12, at: [-.1, .42, 0], fov: 25 },
  top: { yaw: -89, pitch: 78, dist: 14.5, at: [.12, .2, 0], fov: 24 },
  stop: { yaw: -58, pitch: 17, dist: 14.4, at: [.1, .36, 0], fov: 25 },
  cockpit: { yaw: -50, pitch: 26, dist: 5.4, at: [.25, .66, 0], fov: 26 },
  fwing: { yaw: -24, pitch: 15, dist: 6, at: [2.05, .22, 0], fov: 25 },
  rwing: { yaw: -142, pitch: 13, dist: 6, at: [-1.95, .6, 0], fov: 25 },
  floor: { yaw: -58, pitch: 6, dist: 6.2, at: [.45, .28, -.3], fov: 25 },
} satisfies Record<string, Shot>;
export type ShotName = keyof typeof SHOTS;

export interface RoomOptions { canvas: HTMLCanvasElement; car: CarSpec; shot?: ShotName; /** where the car sits on screen, as a fraction of the size: +x moves it right, +y down */ offset?: [number, number]; zoom?: number; interactive?: boolean; reduced?: boolean; box?: boolean }
export interface Room {
  car: Car; setCar(s: CarSpec, how?: "drive" | "cut"): Promise<void>;
  shot(s: ShotName | Shot, ms?: number): void; frame(offset: [number, number], zoom: number): void;
  stop(c: Compound): Promise<void>; leave(): Promise<void>; arrive(): Promise<void>;
  flaps(open: boolean): void; explode(on: boolean): void; onTurn(f: () => void): void;
  project(p: [number, number, number]): { x: number; y: number };
  dispose(): void;
}

const ease = { out: (t: number) => 1 - (1 - t) ** 3, inOut: (t: number) => (t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2), in: (t: number) => t ** 2.2, back: (t: number) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2 };
const seg = (t: number, a: number, b: number) => Math.max(0, Math.min(1, (t - a) / (b - a)));
const lerp = THREE.MathUtils.lerp, rad = THREE.MathUtils.degToRad;

/** A small studio: gradient walls in the room colour and long soft panels. */
export function studio(renderer: THREE.WebGLRenderer, room: string) {
  const s = new THREE.Scene(), c = new THREE.Color(room), white = new THREE.Color("#fff");
  const geo = new THREE.SphereGeometry(20, 32, 24), col: number[] = [], p = geo.attributes.position;
  const lo = c.clone().multiplyScalar(.34), mid = c.clone().multiplyScalar(.52).lerp(white, .03), hi = c.clone().multiplyScalar(.42).lerp(white, .10);
  for (let i = 0; i < p.count; i++) { const y = p.getY(i) / 20, k = y < 0 ? lo.clone().lerp(mid, ease.out(Math.max(0, 1 + y * 1.6))) : mid.clone().lerp(hi, y); col.push(k.r, k.g, k.b); }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  s.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const panel = (w: number, h: number, pos: [number, number, number], e: number) => {
    const g = new THREE.PlaneGeometry(w, h, 24, 8), a: number[] = [], q = g.attributes.position;
    for (let i = 0; i < q.count; i++) { const u = Math.abs(q.getX(i) / w) * 2, v = Math.abs(q.getY(i) / h) * 2, k = e * (1 - .75 * u ** 3) * (1 - .8 * v ** 2); a.push(k, k, k); }
    g.setAttribute("color", new THREE.Float32BufferAttribute(a, 3));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })); m.position.set(...pos); m.lookAt(0, .4, 0); s.add(m);
  };
  panel(16, 3.0, [0, 9, -1.5], 17); panel(15, 2.0, [2, 3.6, -10], 15); panel(12, 1.2, [-1, 4.0, 10], 9); panel(3.0, 7, [12, 4.5, -4], 8); panel(3, 5, [-12, 4, 2], 6);
  const pm = new THREE.PMREMGenerator(renderer), rt = pm.fromScene(s, .015); pm.dispose();
  s.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
  return rt;
}

/** Paint on the ground: a pit box and the car's number, lying flat. */
function floorArt(spec: CarSpec, room: string) {
  const c = document.createElement("canvas"); c.width = 2048; c.height = 1024; const g = c.getContext("2d")!, ink = inkOn(room) === "#ffffff" ? "255,255,255" : "10,14,16";
  g.strokeStyle = `rgba(${ink},.5)`; g.lineWidth = 15;
  const x0 = 214, x1 = 1834, y0 = 178, y1 = 846, k = 150;
  for (const [a, b, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) { g.beginPath(); g.moveTo(a + sx * k, b); g.lineTo(a, b); g.lineTo(a, b + sy * k); g.stroke(); }
  g.save(); g.translate(1950, 512); g.rotate(-Math.PI / 2); g.font = "400 230px 'Special Gothic Expanded One', sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = `rgba(${ink},.30)`; g.scale(1.1, .72); g.fillText(String(spec.n), 0, 0); g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

/** Up on the jacks, four wheels off and away, four new ones on, down. Shared by the garage, the game and the front page. */
export async function pitStop(car: Car, c: Compound, play: (ms: number, f: (t: number) => void) => Promise<void>, ms = 2350) {
  const home = () => car.wheels.forEach((w) => w.root.position.copy(w.home)); home();
  const fresh = car.wheels.map((w) => { const r = w.root.clone(true); r.traverse((q) => { const m = q as THREE.Mesh; if (m.isMesh && m.material === w.rubber) { m.material = w.rubber.clone(); (m.material as THREE.MeshStandardMaterial).map = tyreTexture(c); (m.material as any).onBeforeCompile = w.rubber.onBeforeCompile; (m.material as any).customProgramCacheKey = w.rubber.customProgramCacheKey; } }); car.group.add(r); r.visible = false; return r; });
  await play(ms, (t) => {
    const up = ease.out(seg(t, .02, .12)) - ease.in(seg(t, .84, .94)); car.body.position.y = up * .085;
    car.wheels.forEach((w, i) => {
      const L = i * .012, off = ease.out(seg(t, .12 + L, .30 + L)), away = ease.in(seg(t, .30 + L, .60 + L)), inn = ease.out(seg(t, .30 + L, .60 + L)), on = ease.inOut(seg(t, .60 + L, .78 + L));
      // old set: pulled off, then rolled away behind
      w.root.position.set(w.home.x - away * 7.5, w.home.y + up * .085 * (1 - off), w.home.z + w.side * off * .62); w.root.rotation.z = away * 7.5 / .355;
      w.root.visible = away < .999;
      // new set: rolled in from ahead, pushed on
      const f = fresh[i]; f.visible = inn > 0; f.position.set(w.home.x + (1 - inn) * 7.5, w.home.y + up * .085 * on, w.home.z + w.side * (1 - on) * .62); f.rotation.z = (1 - inn) * -7.5 / .355;
    });
  });
  car.setTyre(c); home(); car.wheels.forEach((w) => { w.root.visible = true; w.root.rotation.z = 0; }); fresh.forEach((r) => r.removeFromParent()); car.body.position.y = 0;
}

export async function createRoom(o: RoomOptions): Promise<Room> {
  const { canvas } = o;
  const phone = matchMedia("(max-width: 760px)").matches;
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, phone ? 1.6 : 2));
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(25, 1, .1, 120);
  await loadCar();
  const car = await buildCar(o.car);
  const rig = new THREE.Group(); rig.add(car.group); scene.add(rig);
  const contact = groundShadow(); rig.add(contact);
  const key = new THREE.DirectionalLight("#fff", 1.35); key.position.set(3.4, 7.5, -4.2); key.castShadow = true;
  key.shadow.mapSize.set(phone ? 1024 : 2048, phone ? 1024 : 2048); Object.assign(key.shadow.camera, { left: -3.6, right: 3.6, top: 2.6, bottom: -2.6, near: 1, far: 16 }); key.shadow.bias = -.0006; key.shadow.normalBias = .012; key.shadow.radius = 5;
  rig.add(key, key.target);
  const catcher = new THREE.Mesh(new THREE.PlaneGeometry(14, 9), new THREE.ShadowMaterial({ opacity: .16 })); catcher.rotation.x = -Math.PI / 2; catcher.position.y = .002; catcher.receiveShadow = true; rig.add(catcher);
  const art = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 4.3), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false })); art.rotation.x = -Math.PI / 2; art.position.y = .001; art.visible = o.box !== false; scene.add(art);

  // the floor: a round stage a shade away from the wall, so the car stands on something. It runs on towards
  // the camera and turns with it, so its near edge never comes into view.
  const disc = new THREE.Shape(); disc.moveTo(9.5, -70); disc.lineTo(9.5, 0); disc.absarc(0, 0, 9.5, 0, Math.PI, false); disc.lineTo(-9.5, -70); disc.closePath();
  const stage = new THREE.Mesh(new THREE.ShapeGeometry(disc, 96), new THREE.ShaderMaterial({
    depthWrite: false, uniforms: { c: { value: new THREE.Color() } }, vertexShader: "varying vec2 q; void main(){ q=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    fragmentShader: "uniform vec3 c; varying vec2 q; void main(){ gl_FragColor=vec4(c*mix(1.,.74,smoothstep(1.5,11.,length(q))),1.);\n#include <colorspace_fragment>\n}" }));
  stage.rotation.order = "YXZ"; stage.rotation.x = -Math.PI / 2; stage.position.y = -.004; stage.renderOrder = -5; scene.add(stage);
  const floorC = stage.material.uniforms.c.value as THREE.Color;
  const floorTo = new THREE.Color(), floorFor = (room: string) => { const c = new THREE.Color(room); return inkOn(room) === "#ffffff" ? c.multiplyScalar(.56) : c.lerp(new THREE.Color("#d8d6cf"), .9); };

  let env: THREE.WebGLRenderTarget | null = null;
  const light = (spec: CarSpec) => {
    const room = roomFor(spec.team), e = studio(renderer, room); floorTo.copy(floorFor(room)); if (!env || o.reduced) floorC.copy(floorTo); scene.environment = e.texture; env?.dispose(); env = e; scene.environmentIntensity = .88;
    const m = art.material as THREE.MeshBasicMaterial; m.map?.dispose(); m.map = floorArt(spec, room); m.needsUpdate = true;
  };
  light(o.car);

  // ------------------------------------------------------------ camera
  const from: Shot = { ...SHOTS[o.shot ?? "hero"], at: [...SHOTS[o.shot ?? "hero"].at] }, now: Shot = structuredClone(from); let to: Shot = structuredClone(from), tk = 1, tms = 1;
  let drag = { yaw: 0, pitch: 0, vy: 0, vp: 0, on: false, x: 0, y: 0 }, tilt = { x: 0, y: 0, tx: 0, ty: 0 };
  let off: [number, number] = o.offset ?? [0, 0], offTo = off, zoom = o.zoom ?? 1, zoomTo = zoom, W = 1, H = 1, dirty = 4, dead = false, raf = 0, last = 0;
  const turnCb: (() => void)[] = [];
  const place = () => {
    const aspect = W / H, fit = aspect < 1.25 ? 1.25 / aspect : 1;               // keep the whole car in on tall screens
    const y = rad(now.yaw + drag.yaw + tilt.x * 2.4), p = rad(Math.max(1.5, Math.min(86, now.pitch + drag.pitch + tilt.y * 1.1))), d = (now.dist * (fit ** .82)) / zoom;
    cam.fov = now.fov ?? 25; cam.aspect = aspect; stage.rotation.y = Math.PI / 2 - y;
    cam.position.set(now.at[0] + d * Math.cos(y) * Math.cos(p), now.at[1] + d * Math.sin(p), now.at[2] + d * Math.sin(y) * Math.cos(p));
    cam.lookAt(...now.at); cam.setViewOffset(W, H, -off[0] * W, -off[1] * H, W, H); cam.updateProjectionMatrix();
  };
  const size = () => { const r = canvas.getBoundingClientRect(); W = Math.max(1, r.width); H = Math.max(1, r.height); renderer.setSize(W, H, false); dirty = 4; };
  const ro = new ResizeObserver(size); ro.observe(canvas); size();

  // ------------------------------------------------------------ animation
  type Anim = { t: number; ms: number; f: (t: number) => void; done: () => void }; let anims: Anim[] = [];
  const play = (ms: number, f: (t: number) => void) => new Promise<void>((done) => { if (o.reduced) { f(1); dirty = 4; done(); } else anims.push({ t: 0, ms, f, done }); });
  const step = (dt: number) => {
    if (anims.length) { dirty = 3; const cur = anims; anims = []; for (const a of cur) { a.t = Math.min(a.ms, a.t + dt); a.f(a.t / a.ms); if (a.t >= a.ms) a.done(); else anims.push(a); } }
    if (tk < 1) {
      tk = Math.min(1, tk + dt / tms); const e = ease.inOut(tk); for (const k of ["yaw", "pitch", "dist", "fov"] as const) (now as any)[k] = lerp((from as any)[k] ?? 25, (to as any)[k] ?? 25, e);
      for (let i = 0; i < 3; i++) now.at[i] = lerp(from.at[i], to.at[i], e); dirty = 3;
    }
    if (!drag.on && (Math.abs(drag.vy) > .002 || Math.abs(drag.vp) > .002)) { drag.yaw += drag.vy * dt; drag.pitch += drag.vp * dt; const k = Math.exp(-dt / 170); drag.vy *= k; drag.vp *= k; dirty = 2; }
    const k = 1 - Math.exp(-dt / 160), sc = floorC;
    if (Math.abs(sc.r - floorTo.r) + Math.abs(sc.g - floorTo.g) + Math.abs(sc.b - floorTo.b) > .003) { sc.lerp(floorTo, k * .8); dirty = 2; }
    if (Math.abs(tilt.tx - tilt.x) + Math.abs(tilt.ty - tilt.y) > .002) { tilt.x += (tilt.tx - tilt.x) * k; tilt.y += (tilt.ty - tilt.y) * k; dirty = 2; }
    if (Math.abs(offTo[0] - off[0]) + Math.abs(offTo[1] - off[1]) + Math.abs(zoomTo - zoom) > .0006) { off = [off[0] + (offTo[0] - off[0]) * k * .6, off[1] + (offTo[1] - off[1]) * k * .6]; zoom += (zoomTo - zoom) * k * .6; dirty = 2; }
    if (dirty > 0) { dirty--; place(); renderer.render(scene, cam); }
  };
  let seen = true; const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) dirty = 3; }); io.observe(canvas);
  const tick = (n: number) => { if (dead) return; raf = requestAnimationFrame(tick); const dt = Math.min(50, n - (last || n)); last = n; if (seen) step(dt); };
  raf = requestAnimationFrame(tick);

  // ------------------------------------------------------------ hands
  const ev = new AbortController(), sig = { signal: ev.signal };
  if (o.interactive !== false) {
    canvas.style.touchAction = "pan-y"; canvas.style.cursor = "grab";
    canvas.addEventListener("pointerdown", (e) => { drag = { ...drag, on: true, x: e.clientX, y: e.clientY, vy: 0, vp: 0 }; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = "grabbing"; }, sig);
    canvas.addEventListener("pointermove", (e) => {
      if (!drag.on) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
      drag.yaw += dx * .32; drag.pitch = Math.max(-now.pitch + 2, Math.min(84 - now.pitch, drag.pitch + dy * .18)); drag.vy = dx * .32 / 16; drag.vp = dy * .18 / 30; dirty = 2; if (Math.abs(dx) > 1) turnCb.splice(0).forEach((f) => f());
    }, sig);
    const up = () => { drag.on = false; canvas.style.cursor = "grab"; }; canvas.addEventListener("pointerup", up, sig); canvas.addEventListener("pointercancel", up, sig);
    if (matchMedia("(pointer: fine)").matches && !o.reduced) addEventListener("pointermove", (e) => { tilt.tx = (e.clientX / innerWidth - .5) * 2; tilt.ty = (e.clientY / innerHeight - .5) * 2; }, { ...sig, passive: true });
  }

  const setTo = (s: Shot, ms: number) => {
    Object.assign(from, structuredClone(now)); from.yaw += drag.yaw; from.pitch += drag.pitch; Object.assign(now, structuredClone(from)); drag.yaw = drag.pitch = drag.vy = drag.vp = 0;
    to = structuredClone(s); while (to.yaw - from.yaw > 180) from.yaw += 360; while (to.yaw - from.yaw < -180) from.yaw -= 360;
    tk = 0; tms = o.reduced ? 1 : ms;
  };
  // driving moves the car (and its light rig), not the room
  const drive = (x: number) => { const d = x - rig.position.x; rig.position.x = x; car.roll(d); };
  let exploded = 0;

  const room: Room = {
    car,
    async setCar(s, how = "drive") {
      if (how === "drive" && !o.reduced) { await room.leave(); }
      car.paint(s); light(s); await (how === "drive" ? room.arrive() : Promise.resolve()); dirty = 4;
    },
    shot(s, ms = 1050) { setTo(typeof s === "string" ? SHOTS[s] : s, ms); },
    frame(a, z) { offTo = a; zoomTo = z; if (o.reduced) { off = a; zoom = z; dirty = 3; } },
    arrive: () => play(1250, (t) => { const e = 1 - (1 - t) ** 3.2; drive(lerp(-19, 0, e)); car.body.rotation.z = -.014 * Math.sin(Math.PI * seg(t, .35, 1)) * (1 - t * .3); if (t === 1) { car.body.rotation.z = 0; rig.position.x = 0; } }),
    leave: () => play(1050, (t) => { drive(lerp(0, 24, ease.in(t))); car.body.rotation.z = .016 * Math.sin(Math.PI * Math.min(1, t * 1.6)); }),
    stop: (c) => pitStop(car, c, play).then(() => { dirty = 4; }),
    flaps(open) { const a = open ? 0 : 1, b = 1 - a; void play(420, (t) => car.flaps(lerp(a, b, ease.inOut(t)))); },
    explode(on) { const a = exploded, b = on ? 1 : 0; void play(760, (t) => { exploded = lerp(a, b, ease.inOut(t)); car.wheels.forEach((w) => w.root.position.set(w.home.x + (w.front ? .18 : -.18) * exploded, w.home.y, w.home.z + w.side * .62 * exploded)); car.body.position.y = .16 * exploded; }); },
    onTurn(f) { turnCb.push(f); },
    project(p) { const v = new THREE.Vector3(...p).project(cam); return { x: (v.x * .5 + .5) * W, y: (-v.y * .5 + .5) * H }; },
    dispose() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); ev.abort(); car.dispose(); env?.dispose(); stage.geometry.dispose(); stage.material.dispose(); (art.material as THREE.MeshBasicMaterial).map?.dispose(); renderer.dispose(); },
  };
  if (import.meta.env.DEV) (window as any).__room = { room, step: (ms: number, n = 1) => { for (let i = 0; i < n; i++) { dirty = 3; step(ms); } }, scene, car, renderer, info: () => renderer.info.render };
  place(); renderer.render(scene, cam);
  return room;
}
