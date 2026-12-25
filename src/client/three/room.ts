// The team's garage, at dusk, with one car in it. The room is a set like the
// front page's (scripts/blender/scenes/garage.py): its light is path-traced and
// baked, its colours and names are the team's. The floor really reflects.
//
// It can do the one thing this site is about: a pit stop.
import * as THREE from "three";
import type { Compound } from "../../shared/types";
import { buildCar, groundShadow, loadCar, tyreTexture, type Car, type CarSpec } from "./car";
import { type Crew, crewStop, makePitBox, makeStaff, type PitBox, roles } from "./people";
import { createPost } from "./post";
import { loadSet } from "./set";
import { dressTeam } from "./signs";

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
  stop(c: Compound): Promise<void>; /** fetch the pit crew before they're needed */ warm(): void; leave(): Promise<void>; arrive(): Promise<void>;
  flaps(open: boolean): void; explode(on: boolean): void; onTurn(f: () => void): void;
  project(p: [number, number, number]): { x: number; y: number };
  dispose(): void;
}

const ease = { out: (t: number) => 1 - (1 - t) ** 3, inOut: (t: number) => (t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2), in: (t: number) => t ** 2.2, back: (t: number) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2 };
const seg = (t: number, a: number, b: number) => Math.max(0, Math.min(1, (t - a) / (b - a)));
const lerp = THREE.MathUtils.lerp, rad = THREE.MathUtils.degToRad;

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
  const { canvas } = o, renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" }), post = createPost(renderer, devicePixelRatio >= 1.5 ? 2 : 4);
  let dpr = Math.min(devicePixelRatio, 1.75); renderer.setPixelRatio(dpr); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(25, 1, .1, 1200), [set] = await Promise.all([loadSet("Garage", renderer), loadCar()]), car = await buildCar(o.car);
  scene.add(set.group); post.set({ expo: set.mood.expo, bloom: set.mood.bloom, wb: new THREE.Vector3(...set.mood.wb), punch: set.mood.punch ?? 1.2, sat: set.mood.sat ?? 1.2 });
  const rig = new THREE.Group(), contact = groundShadow(1); contact.position.y = .006; rig.add(car.group, contact); scene.add(rig);
  const key = new THREE.DirectionalLight(set.mood.sun, set.mood.sunK); key.position.set(1.4, 7.5, -2.6); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -3.6, right: 3.6, top: 2.6, bottom: -2.6, near: 1, far: 16 }); key.shadow.bias = -.0006; key.shadow.normalBias = .012; key.shadow.radius = 7; rig.add(key, key.target);
  const catcher = new THREE.Mesh(new THREE.PlaneGeometry(14, 9), new THREE.ShadowMaterial({ opacity: .34, depthWrite: false })); catcher.rotation.x = -Math.PI / 2; catcher.position.y = .005; catcher.receiveShadow = true; catcher.renderOrder = 3; rig.add(catcher);

  // ------------------------------------------------------------ the light in the room, and the car seen in the floor
  const cube = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), eye = new THREE.CubeCamera(.3, 900, cube), pm = new THREE.PMREMGenerator(renderer); let env: THREE.WebGLRenderTarget | null = null, signs: (() => void) | null = null;
  const dress = (s: CarSpec) => {
    signs?.(); signs = dressTeam(set, s.team); rig.visible = false; walls(null); set.uniforms.env.value = null; eye.position.set(0, 1.1, 0); eye.update(renderer, scene); rig.visible = true;
    set.uniforms.env.value = cube.texture as THREE.CubeTexture; env = pm.fromCubemap(cube.texture as THREE.CubeTexture, env); scene.environment = env.texture; scene.environmentIntensity = 1.25;
  };
  const below = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 2 }), under = new THREE.PerspectiveCamera(), clip = new THREE.Plane(), clip4 = new THREE.Vector4(), q4 = new THREE.Vector4();
  const reflect = () => {
    // the camera, mirrored in the floor, with everything below the floor cut away
    under.copy(cam, false); under.matrixAutoUpdate = false; const M = new THREE.Matrix4().makeScale(1, -1, 1); under.matrixWorld.copy(M).multiply(cam.matrixWorld).multiply(new THREE.Matrix4().makeScale(1, -1, 1)); under.matrixWorldInverse.copy(under.matrixWorld).invert(); under.projectionMatrix.copy(cam.projectionMatrix);
    const e = under.projectionMatrix.elements; e[9] = -e[9]; // the view is offset, and the mirror flips it
    clip.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, .012, 0)).applyMatrix4(under.matrixWorldInverse); clip4.set(clip.normal.x, clip.normal.y, clip.normal.z, clip.constant); q4.set((Math.sign(clip4.x) + e[8]) / e[0], (Math.sign(clip4.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); clip4.multiplyScalar(2 / clip4.dot(q4)); e[2] = clip4.x; e[6] = clip4.y; e[10] = clip4.z + 1; e[14] = clip4.w; under.projectionMatrixInverse.copy(under.projectionMatrix).invert();
    set.floor.forEach((m) => (m.visible = false)); contact.visible = catcher.visible = false; const roof = set.sides.C?.[0]?.visible; set.sides.C?.forEach((m) => (m.visible = true)); const auto = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false; renderer.setRenderTarget(below); renderer.clear(); renderer.render(scene, under); renderer.setRenderTarget(null); renderer.shadowMap.autoUpdate = auto; set.floor.forEach((m) => (m.visible = true)); contact.visible = catcher.visible = true; set.sides.C?.forEach((m) => (m.visible = !!roof));
  };
  /** furniture on a wall the camera is looking through steps out of the way */
  const walls = (p: THREE.Vector3 | null) => { for (const [k, on] of [["L", !p || p.z > -6.6], ["R", !p || p.z < 6.6], ["B", !p || p.x > -7.2], ["F", !p || p.x < 6]] as const) set.sides[k]?.forEach((m) => (m.visible = on)); set.sides.C?.forEach((m) => (m.visible = !p || p.y < 3.6)); };
  dress(o.car);

  // ------------------------------------------------------------ camera
  const from: Shot = { ...SHOTS[o.shot ?? "hero"], at: [...SHOTS[o.shot ?? "hero"].at] }, now: Shot = structuredClone(from); let to: Shot = structuredClone(from), tk = 1, tms = 1;
  let drag = { yaw: 0, pitch: 0, vy: 0, vp: 0, on: false, x: 0, y: 0 }, tilt = { x: 0, y: 0, tx: 0, ty: 0 };
  let off: [number, number] = o.offset ?? [0, 0], offTo = off, zoom = o.zoom ?? 1, zoomTo = zoom, W = 1, H = 1, dirty = 4, dead = false, raf = 0, last = 0, clock = 0;
  const turnCb: (() => void)[] = [];
  const place = () => {
    const aspect = W / H, fit = aspect < 1.25 ? 1.25 / aspect : 1;               // keep the whole car in on tall screens
    const y = rad(now.yaw + drag.yaw + tilt.x * 2.4), p = rad(Math.max(1.5, Math.min(86, now.pitch + drag.pitch + tilt.y * 1.1))), d = (now.dist * (fit ** .82)) / zoom;
    cam.fov = now.fov ?? 25; cam.aspect = aspect;
    cam.position.set(now.at[0] + d * Math.cos(y) * Math.cos(p), now.at[1] + d * Math.sin(p), now.at[2] + d * Math.sin(y) * Math.cos(p));
    cam.lookAt(...now.at); cam.setViewOffset(W, H, -off[0] * W, -off[1] * H, W, H); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); walls(cam.position); set.update(cam, clock);
  };
  const draw = () => { place(); { renderer.toneMapping = THREE.NoToneMapping; reflect(); set.mirror.value = below.texture; set.mirrorSize.value.set(1 / Math.max(1, Math.round(W * dpr)), 1 / Math.max(1, Math.round(H * dpr))); } post.render(scene, cam, clock / 1000); };
  const size = () => { const r = canvas.getBoundingClientRect(); W = Math.max(1, r.width); H = Math.max(1, r.height); renderer.setSize(W, H, false); const a = Math.round(W * dpr), b = Math.round(H * dpr); post.size(a, b); below.setSize(Math.round(a * .5), Math.round(b * .5)); dirty = 4; };
  const ro = new ResizeObserver(size); ro.observe(canvas); size();

  // ------------------------------------------------------------ animation
  type Anim = { t: number; ms: number; f: (t: number) => void; done: () => void }; let anims: Anim[] = [];
  const play = (ms: number, f: (t: number) => void) => new Promise<void>((done) => { if (o.reduced) { f(1); dirty = 4; done(); } else anims.push({ t: 0, ms, f, done }); });
  let frames = 0, spent = 0;
  const step = (dt: number) => {
    if (anims.length) { dirty = 3; const cur = anims; anims = []; for (const a of cur) { a.t = Math.min(a.ms, a.t + dt); a.f(a.t / a.ms); if (a.t >= a.ms) a.done(); else anims.push(a); } }
    if (tk < 1) {
      tk = Math.min(1, tk + dt / tms); const e = ease.inOut(tk); for (const k of ["yaw", "pitch", "dist", "fov"] as const) (now as any)[k] = lerp((from as any)[k] ?? 25, (to as any)[k] ?? 25, e);
      for (let i = 0; i < 3; i++) now.at[i] = lerp(from.at[i], to.at[i], e); dirty = 3;
    }
    if (!drag.on && (Math.abs(drag.vy) > .002 || Math.abs(drag.vp) > .002)) { drag.yaw += drag.vy * dt; drag.pitch += drag.vp * dt; const k = Math.exp(-dt / 170); drag.vy *= k; drag.vp *= k; dirty = 2; }
    const k = 1 - Math.exp(-dt / 160); clock += dt; if (men) { men.update(dt / 1000); dirty = Math.max(dirty, 1); } else if (staff && (beat += dt) > 32) { staff.update(beat / 1000); beat = 0; dirty = Math.max(dirty, 1); }
    if (Math.abs(tilt.tx - tilt.x) + Math.abs(tilt.ty - tilt.y) > .002) { tilt.x += (tilt.tx - tilt.x) * k; tilt.y += (tilt.ty - tilt.y) * k; dirty = 2; }
    if (Math.abs(offTo[0] - off[0]) + Math.abs(offTo[1] - off[1]) + Math.abs(zoomTo - zoom) > .0006) { off = [off[0] + (offTo[0] - off[0]) * k * .6, off[1] + (offTo[1] - off[1]) * k * .6]; zoom += (zoomTo - zoom) * k * .6; dirty = 2; }
    if (dirty > 0) { dirty--; draw(); }
    if (dt < 200 && dirty) { frames++; spent += dt; if (frames === 90) { if (spent / frames > 24 && dpr > .7) { dpr = Math.max(.7, dpr * .75); renderer.setPixelRatio(dpr); size(); } frames = 0; spent = 0; } }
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

  // ------------------------------------------------------------ the crew, sent for when there's a stop
  let crew: { team: string; box: Promise<PitBox | null> } | null = null, men: PitBox | null = null, held: { clear(): void } | null = null;
  const noCrew = () => { held?.clear(); held = null; const was = crew; crew = null; men = null; void was?.box.then((b) => b?.dispose()); };
  const callCrew = () => { const team = car.spec.team; if (crew?.team !== team) { noCrew(); crew = { team, box: makePitBox({ team, side: 1, car, staff: false, items: [] }).then((b) => { b.group.visible = false; rig.add(b.group); return b; }).catch((e) => { console.warn("pit crew", e); return null; }) }; } return crew.box; };
  // engineers about the place: they turn up a moment after the car, and make way for a stop
  let staff: Crew | null = null, shift = 0, beat = 0;
  const callStaff = () => { staff?.dispose(); staff = null; const id = ++shift; if (o.interactive === false || o.reduced) return; void makeStaff({ team: car.spec.team, members: [{ role: roles.reader(-4.4, 4.75, .5, 0) }, { role: roles.folded(-6.0, 1.3, 1.35, 0) }, { role: roles.hips(-5.9, -3.3, 1.1, 0) }] }).then((c) => { if (dead || id !== shift) return c.dispose(); staff = c; scene.add(c.group); dirty = 3; }).catch(() => {}); };
  /** a cut, as in a film: the picture dips, things change places, and it's back */
  const cut = async (f: () => void) => { canvas.style.transition = "opacity 130ms"; canvas.style.opacity = "0"; await play(150, () => {}); f(); dirty = 4; canvas.style.opacity = "1"; };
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
      noCrew(); car.paint(s); dress(s); callStaff(); await (how === "drive" ? room.arrive() : Promise.resolve()); dirty = 4;
    },
    shot(s, ms = 1050) { setTo(typeof s === "string" ? SHOTS[s] : s, ms); },
    frame(a, z) { offTo = a; zoomTo = z; if (o.reduced) { off = a; zoom = z; dirty = 3; } },
    arrive: () => play(1250, (t) => { const e = 1 - (1 - t) ** 3.2; drive(lerp(-19, 0, e)); car.body.rotation.z = -.014 * Math.sin(Math.PI * seg(t, .35, 1)) * (1 - t * .3); if (t === 1) { car.body.rotation.z = 0; rig.position.x = 0; } }),
    leave: () => play(1050, (t) => { drive(lerp(0, 24, ease.in(t))); car.body.rotation.z = .016 * Math.sin(Math.PI * Math.min(1, t * 1.6)); }),
    warm() { if (!o.reduced) void callCrew(); },
    async stop(c) {
      const b = o.reduced ? null : await Promise.race([callCrew(), new Promise<null>((ok) => setTimeout(() => ok(null), 4000))]); if (dead) return;
      if (!b) { await pitStop(car, c, play); dirty = 4; return; }
      await cut(() => { men = b; b.at(-.05); b.group.visible = true; if (staff) staff.group.visible = false; }); await play(500, () => {}); held?.clear(); held = await crewStop(car, b, c, play, 2350); await play(950, (t) => b.at(1 + t * .5)); await cut(() => { held?.clear(); held = null; men = null; b.group.visible = false; if (staff) staff.group.visible = true; });
    },
    flaps(open) { const a = open ? 0 : 1, b = 1 - a; void play(420, (t) => car.flaps(lerp(a, b, ease.inOut(t)))); },
    explode(on) { const a = exploded, b = on ? 1 : 0; void play(760, (t) => { exploded = lerp(a, b, ease.inOut(t)); car.wheels.forEach((w) => w.root.position.set(w.home.x + (w.front ? .18 : -.18) * exploded, w.home.y, w.home.z + w.side * .62 * exploded)); car.body.position.y = .16 * exploded; }); },
    onTurn(f) { turnCb.push(f); },
    project(p) { const v = new THREE.Vector3(...p).project(cam); return { x: (v.x * .5 + .5) * W, y: (-v.y * .5 + .5) * H }; },
    dispose() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); ev.abort(); noCrew(); shift++; staff?.dispose(); car.dispose(); signs?.(); set.dispose(); env?.dispose(); cube.dispose(); below.dispose(); pm.dispose(); post.dispose(); renderer.dispose(); },
  };
  if (import.meta.env.DEV) (window as any).__room = { room, draw, set, cam, post, step: (ms: number, n = 1) => { for (let i = 0; i < n; i++) { dirty = 3; step(ms); } }, scene, car, renderer, info: () => renderer.info.render };
  draw(); setTimeout(() => { if (!dead) callStaff(); }, 600);
  return room;
}
