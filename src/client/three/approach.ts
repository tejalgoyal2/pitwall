// The front page: a car arriving at the pit entry. The road forks, time slows
// to a crawl, and whoever is watching picks the lane. The same shape as the logo.
//
// Each call happens somewhere real, on its own set (set.ts). The car, its
// shadow, the crew and the crowd are live; the light around them is baked.
//
// World: metres, +x down the road, +z to the driver's right.
import * as THREE from "three";
import type { Compound } from "../../shared/types";
import { buildCar, groundShadow, loadCar, type CarSpec } from "./car";
import { createPost } from "./post";
import { crewStop, fillStand, makePitBox, type Crowd, type PitBox } from "./people";
import { pitStop } from "./room";
import { loadSet, type Place as AnyPlace, type PlaceSet } from "./set";
import { dressPit } from "./signs";

export type Place = Exclude<AnyPlace, "Garage">;
export interface Approach {
  /** the car takes a lane; resolves when it's worth talking about */ choose(lane: "pit" | "stay", fit: Compound): Promise<void>;
  /** a new car, a new circuit, back up the road */ next(car: CarSpec, place: Place, shown?: () => void): Promise<void>;
  /** fetch the next place while this one is being talked about */ warm(place: Place): void;
  /** lights a lane while it's being considered */ hint(lane: "pit" | "stay" | null): void;
  /** where a lane is on screen, in CSS pixels */ lane(l: "pit" | "stay"): { x: number; y: number };
  onPick(f: (l: "pit" | "stay") => void, over: (l: "pit" | "stay" | null) => void): void;
  dispose(): void;
}

const smooth = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }, clamp = (t: number) => Math.max(0, Math.min(1, t)), lerp = THREE.MathUtils.lerp, rad = THREE.MathUtils.degToRad;

// shared by every copy of the scene, because the car's materials are too
const gobo = { on: { value: 0 }, near: { value: null as THREE.Texture | null }, rn: { value: new THREE.Vector4(0, 0, 1, 1) }, lv: { value: new THREE.Vector3(1, 0, 1) }, dir: { value: new THREE.Vector3(0, 1, 0) }, inv: { value: new THREE.Matrix4() } };
const done = new WeakSet<THREE.Material>();

interface View { yaw: number; pitch: number; dist: number; at: [number, number, number]; fov: number; off: [number, number] }
type Shot = "ask" | "intro" | "pit" | "stay";
/** Where the camera stands, in polar terms around the car, written as if the pits were on the right. */
const SHOTS: Record<Place, Record<Shot, View>> = {
  Monza: { ask: { yaw: -156, pitch: 9.5, dist: 13.4, at: [2.2, .2, 2.4], fov: 36, off: [-.02, .185] }, intro: { yaw: -128, pitch: 7, dist: 9, at: [.5, .5, 0], fov: 40, off: [0, .06] }, pit: { yaw: -44, pitch: 13, dist: 11.2, at: [0, .75, 0], fov: 34, off: [.17, .06] }, stay: { yaw: -31, pitch: 5.5, dist: 10.6, at: [0, .55, 0], fov: 33, off: [.17, .1] } },
  Baku: { ask: { yaw: -160, pitch: 6.5, dist: 12.6, at: [2.4, .5, 1.9], fov: 38, off: [-.02, .16] }, intro: { yaw: -152, pitch: 5, dist: 8.6, at: [.5, .5, 0], fov: 40, off: [0, .06] }, pit: { yaw: -46, pitch: 12, dist: 11.4, at: [0, .75, 0], fov: 34, off: [-.17, .06] }, stay: { yaw: -26, pitch: 4.2, dist: 10.6, at: [0, .6, 0], fov: 34, off: [-.17, .1] } },
  Qatar: { ask: { yaw: -152, pitch: 14, dist: 15.5, at: [2.8, .1, 2.8], fov: 35, off: [-.02, .17] }, intro: { yaw: -138, pitch: 9, dist: 10, at: [.5, .5, 0], fov: 40, off: [0, .06] }, pit: { yaw: -40, pitch: 15, dist: 11.6, at: [0, .75, 0], fov: 34, off: [.17, .06] }, stay: { yaw: -36, pitch: 6.5, dist: 10.8, at: [0, .55, 0], fov: 33, off: [.17, .1] } },
};

/** how the light falls in the stands: under a roof, in the open, or under floodlights */
const CROWD: Record<Place, { sun: number; ambient: number }> = { Monza: { sun: .9, ambient: 1.7 }, Baku: { sun: .9, ambient: 1.7 }, Qatar: { sun: .8, ambient: 2.2 } };

export async function createApproach(o: { canvas: HTMLCanvasElement; car: CarSpec; place: Place; reduced?: boolean }): Promise<Approach> {
  const { canvas } = o, renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" }), post = createPost(renderer, devicePixelRatio >= 1.5 ? 2 : 4);
  let dpr = Math.min(devicePixelRatio, 1.75); renderer.setPixelRatio(dpr); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(36, 1, .3, 1400);
  const first = loadSet(o.place, renderer); await loadCar(); const car = await buildCar(o.car), rig = new THREE.Group(), contact = groundShadow(1); contact.position.y = .045; contact.renderOrder = 3; rig.add(car.group, contact); scene.add(rig);
  const sun = new THREE.DirectionalLight("#fff", 3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 70 }); sun.shadow.bias = -.0005; sun.shadow.normalBias = .02; sun.shadow.radius = 3; scene.add(sun, sun.target);
  // only the live things throw live shadows; this catches them on the baked road
  const shade = new THREE.ShadowMaterial({ opacity: .6, depthWrite: false }), catcher = new THREE.Mesh(new THREE.PlaneGeometry(26, 26).rotateX(-Math.PI / 2), shade); catcher.receiveShadow = true; catcher.renderOrder = 3; catcher.position.y = .04; scene.add(catcher);

  // ------------------------------------------------------------ the light the car stands in
  const cubes = [0, 1].map(() => new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })), eyes = cubes.map((c) => new THREE.CubeCamera(.4, 1300, c)), pm = new THREE.PMREMGenerator(renderer); let envRT: THREE.WebGLRenderTarget | null = null, turn = 0, caught = 1e9;
  const capture = () => {
    if (!set) return; const live = [rig, catcher, extras]; live.forEach((q) => (q.visible = false)); const e = eyes[turn], c = cubes[turn]; e.position.set(x + 1, 1.0, z); const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping; e.update(renderer, scene); renderer.toneMapping = tm; live.forEach((q) => (q.visible = true));
    set.uniforms.env.value = c.texture as THREE.CubeTexture; turn ^= 1; envRT = pm.fromCubemap(c.texture as THREE.CubeTexture, envRT); scene.environment = envRT.texture; caught = x;
  };
  /** sunlight through leaves: the baked light on the road, thrown up onto whatever drives through it */
  const dapple = (root: THREE.Object3D) => root.traverse((q) => { const m = q as THREE.Mesh; if (!m.isMesh) return; for (const k of Array.isArray(m.material) ? m.material : [m.material]) { if (done.has(k) || !(k as THREE.MeshStandardMaterial).isMeshStandardMaterial) continue; done.add(k); const was = k.onBeforeCompile; k.onBeforeCompile = (s, r) => { was?.call(k, s, r); Object.assign(s.uniforms, { gOn: gobo.on, gMap: gobo.near, gR: gobo.rn, gL: gobo.lv, gD: gobo.dir, gI: gobo.inv });
    s.fragmentShader = s.fragmentShader.replace("void main() {", `uniform float gOn; uniform sampler2D gMap; uniform vec4 gR; uniform vec3 gL, gD; uniform mat4 gI;
      float leaf(vec3 vp) { vec3 p = (gI * vec4(-vp, 1.)).xyz; vec2 g = p.xz - gD.xz / gD.y * p.y, a = (g - gR.xy) / (gR.zw - gR.xy); if (gOn < .5 || a.x < 0. || a.y < 0. || a.x > 1. || a.y > 1.) return 1.; float l = dot(texture2D(gMap, a).rgb, vec3(.4, .5, .1)) * gL.z; return smoothstep(0., 1., (l - gL.x) / (gL.y - gL.x)); }
      void main() {`).replace("#include <lights_fragment_begin>", THREE.ShaderChunk.lights_fragment_begin.replace("getDirectionalLightInfo( directionalLight, directLight );", "getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= leaf( vViewPosition );")); }; k.customProgramCacheKey = () => "leaf"; k.needsUpdate = true; } });
  dapple(car.group);

  // ------------------------------------------------------------ the place
  let set: PlaceSet | null = null, extras = new THREE.Group(), pit: ReturnType<typeof dressPit> | null = null; scene.add(extras);
  // the people: the called car's crew at its box, and whoever came to watch. They arrive after the car does; nothing waits for them.
  let box: PitBox | null = null, boxP: Promise<PitBox | null> = Promise.resolve(null), crowds: Crowd[] = [], used: { clear(): void } | null = null, visit = 0;
  const people = (s: PlaceSet, team: string) => {
    const id = ++visit, T = s.track, side = T.side as 1 | -1, stale = () => dead || id !== visit; used?.clear(); used = null; box?.dispose(); box = null; crowds.splice(0).forEach((c) => c.dispose());
    boxP = makePitBox({ team, side, car }).then((b) => { if (stale()) { b.dispose(); return null; } b.group.position.set(T.box, .04, T.pit(T.box)); b.at(-.05); box = b; extras.add(b.group); dirty = 3; return b; }).catch((e) => { console.warn("pit crew", e); return null; });
    for (const q of T.stands) void fillStand(q, { palette: now, side, ...CROWD[now] }).then((c) => { if (stale()) return c.dispose(); crowds.push(c); extras.add(c.group); dirty = 3; }).catch((e) => console.warn("crowd", e));
  };
  const lit = { pit: new THREE.ShaderMaterial(), stay: new THREE.ShaderMaterial() }, lanes = new THREE.Group(); scene.add(lanes);
  for (const k of ["pit", "stay"] as const) lit[k] = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { a: { value: 0 }, c: { value: new THREE.Color(k === "pit" ? "#ffc21a" : "#ffffff").multiplyScalar(k === "pit" ? 1.5 : 1.3) }, t: { value: 0 } }, vertexShader: "varying vec2 u; void main(){ u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }", fragmentShader: "uniform float a,t; uniform vec3 c; varying vec2 u; void main(){ float e=1.-smoothstep(.0,.10,min(u.y,1.-u.y)), v=abs(u.y-.5), w=fract(u.x/6.5+v*.55-t), m=smoothstep(.0,.03,w)*(1.-smoothstep(.16,.19,w)), f=smoothstep(0.,5.,u.x)*(1.-smoothstep(38.,70.,u.x)); gl_FragColor=vec4(c,a*f*(e*.55+m*.62+.10)); }" });
  const ribbon = (x0: number, x1: number, a: (x: number) => number, b: (x: number) => number, y: number, n = 90) => { const pos: number[] = [], uv: number[] = [], idx: number[] = []; for (let i = 0; i <= n; i++) { const q = lerp(x0, x1, i / n); pos.push(q, y, a(q), q, y, b(q)); uv.push(q - x0, 0, q - x0, 1); if (i < n) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } } const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g; };
  const dress = (s: PlaceSet, spec: CarSpec) => {
    if (set && set !== s) set.dispose(); set = s; scene.add(s.group); post.set({ expo: s.mood.expo, bloom: s.mood.bloom, wb: new THREE.Vector3(...s.mood.wb), punch: s.mood.punch ?? 1.2, sat: s.mood.sat ?? 1.2 });
    const T = s.track, S = T.side; pit?.dispose(); pit = dressPit(s, spec.team, now); extras.add(pit.group); people(s, spec.team);
    sun.color.set(s.mood.sun); gobo.near.value = s.gobo.near; gobo.rn.value.copy(s.gobo.rn); gobo.lv.value.set(s.gobo.shade, s.gobo.lit, s.gobo.range); gobo.dir.value.copy(T.sun); gobo.on.value = now === "Qatar" ? 0 : 1;
    lanes.traverse((q) => (q as THREE.Mesh).geometry?.dispose()); lanes.clear(); const p = new THREE.Mesh(ribbon(-3, 60, (q) => S * (T.lane(q) - T.w / 2 + .25), (q) => S * (T.lane(q) + T.w / 2 - .3), .05), lit.pit), y = new THREE.Mesh(ribbon(-3, 90, () => S * (T.road[0] + .5), (q) => S * Math.min(T.road[1] - .5, q < 22 ? T.lane(q) - T.w / 2 - .15 : 99), .05), lit.stay); (p.material as THREE.Material).side = (y.material as THREE.Material).side = THREE.DoubleSide; p.renderOrder = y.renderOrder = 3; lanes.add(p, y);
    caught = 1e9;
  };

  // ------------------------------------------------------------ camera
  let W = 1, H = 1, dead = false, raf = 0, last = 0, seen = true, x = -78, z = 0, head = 0, speed = 0, mode: "ask" | "go" | "end" = "ask", hot: "pit" | "stay" | null = null, tx = 0, ty = 0, mx = 0, my = 0, t0 = 0, now: Place = o.place, clock = 0;
  const V = (k: Shot): View => { const v = SHOTS[now][k], s = set?.track.side ?? 1; return { ...v, at: [...v.at], off: [...v.off], ...(s < 0 ? { yaw: -v.yaw, at: [v.at[0], v.at[1], -v.at[2]] } : {}) } as View; };
  const mixV = (a: View, b: View, k: number): View => ({ yaw: lerp(a.yaw, b.yaw, k), pitch: lerp(a.pitch, b.pitch, k) + Math.sin(k * Math.PI) * 2.5, dist: lerp(a.dist, b.dist, k) + Math.sin(k * Math.PI) * 1.4, at: [0, 1, 2].map((i) => lerp(a.at[i], b.at[i], k)) as any, fov: lerp(a.fov, b.fov, k), off: [lerp(a.off[0], b.off[0], k), lerp(a.off[1], b.off[1], k)] });
  let view = V("ask"); const aim = new THREE.Vector3();
  const place = () => {
    if (!set) return; rig.position.set(x, 0, z); rig.rotation.y = -head; sun.position.set(x, 0, z).addScaledVector(set.track.sun, 34); sun.target.position.set(x, 0, z); catcher.position.x = x; catcher.position.z = z;
    const s = set.sunAt(x, z); sun.intensity = set.mood.sunK * (gobo.on.value ? 1 : .35 + .65 * s); shade.opacity = .25 + .5 * s;
    const y = rad(view.yaw + mx * 1.6), p = rad(view.pitch + my * .8), d = view.dist; aim.set(x + view.at[0], view.at[1], z + view.at[2]);
    cam.fov = view.fov; cam.aspect = W / H; cam.position.set(aim.x + d * Math.cos(y) * Math.cos(p), Math.max(.5, aim.y + d * Math.sin(p)), aim.z + d * Math.sin(y) * Math.cos(p)); cam.lookAt(aim); cam.setViewOffset(W, H, -view.off[0] * W, -view.off[1] * H, W, H); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); gobo.inv.value.copy(cam.matrixWorld); set.update(cam, clock);
  };
  const draw = () => { place(); if (Math.abs(x - caught) > 9) capture(); post.render(scene, cam, clock / 1000); };
  const size = () => { const r = canvas.getBoundingClientRect(); W = Math.max(1, r.width); H = Math.max(1, r.height); renderer.setSize(W, H, false); post.size(Math.round(W * dpr), Math.round(H * dpr)); if (mode === "ask" && !anims.length) view = V("ask"); dirty = 3; };

  type Anim = { t: number; ms: number; f: (t: number) => void; done: () => void }; let anims: Anim[] = [], dirty = 3;
  const play = (ms: number, f: (t: number) => void) => new Promise<void>((done) => { if (o.reduced) { f(1); dirty = 3; done(); } else anims.push({ t: 0, ms, f, done }); });
  const go = (nx: number, nz: number, h: number) => { const d = Math.hypot(nx - x, nz - z); car.roll(d); speed = d; x = nx; z = nz; head = h; };
  let slow = 0, frames = 0, spent = 0;
  const step = (dt: number) => {
    clock += dt; if (!set) return; const T = set.track;
    if (anims.length) { const cur = anims; anims = []; for (const a of cur) { a.t = Math.min(a.ms, a.t + dt); a.f(a.t / a.ms); if (a.t >= a.ms) a.done(); else anims.push(a); } dirty = 2; }
    // time has almost stopped: the car still creeps, but it never gets there
    if (mode === "ask" && !anims.length && !o.reduced) { t0 += dt; go(T.hold + 3.2 * (1 - Math.exp(-t0 / 9000)), T.line, 0); dirty = 2; }
    if (mode === "end" && slow > 0 && !o.reduced) { go(x + slow * dt, z, 0); slow *= Math.exp(-dt / 9000); dirty = 2; }
    const k = 1 - Math.exp(-dt / 220); mx += (tx - mx) * k; my += (ty - my) * k; if (Math.abs(tx - mx) + Math.abs(ty - my) > .003) dirty = 2;
    for (const l of ["pit", "stay"] as const) { const to = mode !== "ask" || anims.length ? 0 : hot === l ? 1 : hot ? .0 : .16, u = lit[l].uniforms; u.t.value = (clock / 1500) % 1000; u.a.value += (to - u.a.value) * (1 - Math.exp(-dt / 90)); lit[l].visible = u.a.value > .004; if (lit[l].visible) dirty = 2; }
    // people breathe and shift, so a scene with people in it never quite stands still
    if (!o.reduced) { if (box && Math.abs(x - T.box) < 95) { box.update(dt / 1000); dirty = Math.max(dirty, 1); } if (crowds.length) { crowds.forEach((c) => c.update(clock / 1000)); dirty = Math.max(dirty, 1); } }
    for (const f of pit?.flash ?? []) { f.uniforms.t.value = clock / 1000; if (!o.reduced) dirty = Math.max(dirty, 1); }
    if (dirty > 0) { dirty--; draw(); }
    // step the resolution down if this machine can't keep up
    if (dt < 200) { frames++; spent += dt; if (frames === 90) { if (spent / frames > 24 && dpr > .7) { dpr = Math.max(.7, dpr * .75); renderer.setPixelRatio(dpr); size(); } frames = 0; spent = 0; } }
  };
  const ro = new ResizeObserver(size); ro.observe(canvas); size();
  const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) dirty = 3; }); io.observe(canvas);
  const tick = (n: number) => { if (dead) return; raf = requestAnimationFrame(tick); const dt = Math.min(50, n - (last || n)); last = n; if (seen) step(dt); };

  const out = (t: number) => 1 - (1 - t) ** 3.4, io3 = (t: number) => (t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
  const arrive = () => { mode = "ask"; t0 = 0; const T = set!.track, a = V("intro"), b = V("ask"); return play(2300, (t) => { go(lerp(-78, T.hold, out(t)), T.line, 0); view = mixV(a, b, io3(clamp(t * 1.12 - .06))); }).then(() => { view = V("ask"); }); };

  // ------------------------------------------------------------ hands
  const ev = new AbortController(), ray = new THREE.Raycaster(), over = (e: PointerEvent) => { if (!set) return null; const T = set.track, r = canvas.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / W) * 2 - 1, -((e.clientY - r.top) / H) * 2 + 1), cam); const h = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), aim.clone()); if (!h || h.x < 0) return null; const q = h.z * T.side; if (Math.abs(q - T.lane(h.x)) < T.w / 2 && h.x < 70) return "pit" as const; return q > T.road[0] && q < T.road[1] && h.x < 170 ? "stay" as const : null; };
  const pickF: { pick?: (l: "pit" | "stay") => void; over?: (l: "pit" | "stay" | null) => void } = {};
  canvas.addEventListener("pointermove", (e) => { const l = mode === "ask" && e.pointerType === "mouse" ? over(e) : null; canvas.style.cursor = l ? "pointer" : ""; if (l !== hot) { hot = l; pickF.over?.(l); } }, { signal: ev.signal });
  canvas.addEventListener("pointerleave", () => { if (hot) { hot = null; pickF.over?.(null); } }, { signal: ev.signal });
  canvas.addEventListener("click", (e) => { if (mode !== "ask") return; const l = over(e as PointerEvent); if (l) pickF.pick?.(l); }, { signal: ev.signal });
  if (matchMedia("(pointer: fine)").matches && !o.reduced) addEventListener("pointermove", (e) => { tx = (e.clientX / innerWidth - .5) * 2; ty = (e.clientY / innerHeight - .5) * 2; }, { signal: ev.signal, passive: true });

  // the next place is fetched while this one is being played
  const ready = new Map<Place, Promise<PlaceSet>>([[o.place, first]]), fetchSet = (p: Place) => { let s = ready.get(p); if (!s) ready.set(p, (s = loadSet(p, renderer))); return s; };
  const v3 = new THREE.Vector3(), api: Approach = {
    async choose(l, fit) {
      mode = "go"; hot = null; canvas.style.cursor = ""; const T = set!.track, x0 = x, a = structuredClone(view), B = T.box;
      if (l === "pit") {
        const b = V("pit"); if (o.reduced) { go(B, T.pit(B), 0); view = b; car.setTyre(fit); mode = "end"; dirty = 3; return; }
        await play(2900, (t) => { const u = 1 - (1 - t) ** 2.1, nx = lerp(x0, B, u), h = Math.atan2(T.pit(nx + .4) - T.pit(nx - .4), .8); car.steer(-h * .55 * (1 - smooth((t - .8) / .2))); go(nx, T.pit(nx), h); view = mixV(a, b, io3(clamp((t - .16) / .84))); });
        if (box) { const b = box; used = await crewStop(car, b, fit, play, 2300); void play(1300, (t) => { if (b === box) b.at(1 + t * .5); }); } else await pitStop(car, fit, play, 2300);
        mode = "end";
      } else {
        crowds.forEach((c) => c.hype(.6)); const b = V("stay"); if (o.reduced) { go(128, T.line, 0); view = b; mode = "end"; dirty = 3; return; }
        await play(3000, (t) => { go(lerp(x0, 132, t < .5 ? .5 * (2 * t) ** 2.4 : 1 - .5 * (2 - 2 * t) ** 1.9), T.line, 0); view = mixV(a, b, io3(clamp((t - .22) / .78))); });
        slow = .0022; mode = "end";
      }
    },
    warm(p) { void fetchSet(p).catch(() => {}); },
    async next(spec, p, shown) { const s = await fetchSet(p); if (dead) return; ready.delete(now); anims = []; slow = 0; now = p; dress(s, spec); car.steer(0); car.paint(spec); dapple(car.group); x = o.reduced ? s.track.hold : -78; z = s.track.line; head = 0; view = V("intro"); dirty = 3; draw(); shown?.(); await arrive(); },
    hint(l) { if (mode === "ask") hot = l; dirty = 2; },
    lane(l) { const T = set!.track; l === "pit" ? v3.set(15, 0, T.side * T.lane(15)) : v3.set(24, 0, T.side * -2.6); v3.project(cam); return { x: (v3.x * .5 + .5) * W, y: (-v3.y * .5 + .5) * H }; },
    onPick(f, g) { pickF.pick = f; pickF.over = g; },
    dispose() { dead = true; visit++; used?.clear(); box?.dispose(); crowds.forEach((c) => c.dispose()); gobo.on.value = 0; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); ev.abort(); set?.dispose(); pit?.dispose(); cubes.forEach((c) => c.dispose()); envRT?.dispose(); pm.dispose(); post.dispose(); car.dispose(); renderer.dispose(); },
  };
  dress(await first, o.car); const T0 = set!.track; z = T0.line; x = o.reduced ? T0.hold : -78; view = V(o.reduced ? "ask" : "intro");
  if (import.meta.env.DEV) (window as any).__app = { api, step: (ms: number, n = 1) => { for (let i = 0; i < n; i++) { dirty = 3; step(ms); } }, view: (v: Partial<View>) => { view = { ...view, ...v }; draw(); }, shot: (k: Shot, nx?: number) => { anims = []; if (nx != null) { x = nx; z = k === "pit" ? set!.track.pit(nx) : set!.track.line; } view = V(k); caught = 1e9; draw(); }, go: async (p: Place, c: CarSpec) => { const s = await fetchSet(p); now = p; dress(s, c); car.paint(c); x = s.track.hold; z = s.track.line; view = V("ask"); mode = "ask"; anims = []; draw(); }, info: () => renderer.info.render, mode: () => mode, post, car, scene, cam, get box() { return box; }, get boxP() { return boxP; }, get crowds() { return crowds; }, get set() { return set; }, renderer };
  draw(); if (!o.reduced) void arrive(); raf = requestAnimationFrame(tick);
  return api;
}
