// The home-page opening shot, drawn straight onto the page.
//
// A real moment: Las Vegas 2023, lap 37, Verstappen passes Leclerc for the
// lead. The circuit is built from the OpenF1 GPS trace. There is no ground,
// sky or frame: the canvas is transparent, so the track is laid on the page's
// own paper and the cars cast their shadows onto it. The look is illustrated
// rather than photoreal (toon shading in three bands plus ink outlines).
//
// The camera tracks the duel from behind, swings round to a head-on shot as
// the pass happens, then cranes up into a top-down map where the real race
// carries on from the timing data. The pass itself is choreographed (timing
// data interpolated between laps can't resolve a pass in metres); from the
// crane onward every car is where the data says it is.
import * as THREE from "three";
import { OutlineEffect } from "three/examples/jsm/effects/OutlineEffect.js";
import type { RacePack } from "../../shared/types";
import { COMPOUND_COLOR } from "../../shared/types";
import { progressAt } from "../../shared/state";
import { buildCar, studioEnv } from "./car";
export { carFonts } from "./car";

export interface HeroHandle { dispose(): void; replay(): void; skip(): void }
export interface HeroOptions {
  pack: RacePack;
  canvas: HTMLCanvasElement;
  overlay: HTMLElement;          // positioned layer for name tags + caption
  lengthM: number;               // real circuit length
  lap: number;                   // lap being run when the shot starts (1-based)
  hunter: string; hunted: string; // driver codes
  reduced?: boolean;             // prefers-reduced-motion: start on the map
  onPhase?: (p: "chase" | "crane" | "map") => void;
  layout: () => "wide" | "tall";
}

/** Must match --paper in styles.css: the scene has no background of its own. */
const PAPER = "#0a0b0d"; // the page: markers punch a ring of it around each dot

// ---------------------------------------------------------------- timing (s)
const T_SWING = [3.2, 5.4] as const;
const T_CRANE = [7.4, 12.6] as const;
const RATE_CHASE = 1.0, RATE_MAP = 2.6; // replay speed vs real time

const sm = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function keys(k: [number, number][], x: number) {
  if (x <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) if (x <= k[i][0]) { const u = sm(k[i - 1][0], k[i][0], x); return lerp(k[i - 1][1], k[i][1], u); }
  return k[k.length - 1][1];
}
// VER minus LEC along the track (m) and lateral lines (m, + = right)
const GAP: [number, number][] = [[0, -14], [2.6, -7.5], [3.8, -4.6], [5.0, -0.8], [6.2, 4.5], [7.4, 9], [9.4, 11]];
const LAT_HUNTER: [number, number][] = [[0, 1.6], [2.0, 1.6], [3.5, -2.3], [6.3, -2.3], [7.8, 1.1]];
const LAT_HUNTED: [number, number][] = [[0, 1.6], [5.8, 1.9], [7.8, 1.6]];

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
  out.x = lerp(tr.px[i], tr.px[j], u) - out.hz * lat;
  out.z = lerp(tr.pz[i], tr.pz[j], u) + out.hx * lat;
  return out;
}

// ---------------------------------------------------------------- track material
// Colours are written in sRGB and linearised here; three converts back on output.
const TRACK_VS = /* glsl */ `
attribute vec2 aCenter; attribute vec2 aNormal; attribute float aSide; attribute float aDist; attribute float aCurv;
uniform float uHalf; uniform float uExtra;
varying float vLat; varying float vDist; varying float vCurv; varying float vView;
void main(){
  float w = uHalf + uExtra;
  vec2 p = aCenter + aNormal * aSide * w;
  vLat = aSide * w; vDist = aDist; vCurv = aCurv;
  vec4 mv = viewMatrix * vec4(p.x, 0.0, p.y, 1.0);
  vView = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const TRACK_FS = /* glsl */ `
uniform float uHalf; uniform float uMap; uniform float uFar; uniform float uLen; uniform float uPx;
varying float vLat; varying float vDist; varying float vCurv; varying float vView;
vec3 L(vec3 c){ return pow(c, vec3(2.2)); }
void main(){
  float a = abs(vLat);
  float aa = fwidth(vLat);
  // ---- illustrated circuit: flat asphalt, white lines, kerbs, an ink edge
  vec3 asphalt = L(vec3(0.15, 0.155, 0.17));
  float line = smoothstep(uHalf - 0.5 - aa, uHalf - 0.5, a) * (1. - smoothstep(uHalf - 0.15, uHalf - 0.15 + aa, a));
  vec3 col = mix(asphalt, L(vec3(0.9)), line);
  // start / finish: a chequered band across the track
  float sf = step(mod(vDist + 3.0, uLen), 6.0);
  float chk = step(0.5, fract(vDist / 1.5)) == step(0.5, fract((vLat + 20.0) / 1.5)) ? 1. : 0.;
  col = mix(col, L(vec3(mix(0.06, 0.92, chk))), sf * (1. - line));
  float kerbW = 1.5, outer = uHalf + kerbW;
  float alpha = 1.;
  if (a > uHalf) {
    float kerb = step(0.012, vCurv);
    float stripe = step(0.5, fract(vDist / 3.0));
    vec3 k = mix(L(vec3(0.88, 0.05, 0.02)), L(vec3(0.92)), stripe);
    col = k;
    alpha = kerb * (1. - smoothstep(outer - aa, outer, a));
    // where there is no kerb, an ink edge line instead
    float ink = (1. - kerb) * (1. - smoothstep(uHalf + 0.18, uHalf + 0.18 + aa, a));
    col = mix(col, L(vec3(0.42)), ink);
    alpha = max(alpha, ink);
  }
  // fade into the paper with distance, so there is never a horizon line
  alpha *= 1. - smoothstep(uFar * 0.45, uFar, vView);
  // ---- printed map: one ink ribbon, a paper-coloured core line
  float band = 1. - smoothstep(uHalf - aa, uHalf, a);
  float core = 1. - smoothstep(uPx * 0.6, uPx * 0.6 + aa, a);
  vec3 mapc = mix(L(vec3(0.86, 0.87, 0.9)), L(vec3(0.04, 0.045, 0.05)), core * 0.85);
  mapc = mix(mapc, L(vec3(0.88, 0.05, 0.02)), sf * band);
  gl_FragColor = vec4(mix(col, mapc, uMap), mix(alpha, band, uMap));
  #include <colorspace_fragment>
}`;

function trackMesh(tr: Track) {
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
    uniforms: { uHalf: { value: 6 }, uExtra: { value: 1.6 }, uMap: { value: 0 }, uFar: { value: 600 }, uLen: { value: tr.L }, uPx: { value: 1 } },
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  return mesh;
}

/** A map marker: team-colour disc inside a paper ring, like a broadcast track map. */
function marker(color: string) {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.CircleGeometry(1, 28), new THREE.MeshBasicMaterial({ color: PAPER, transparent: true, depthTest: false }));
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.72, 28), new THREE.MeshBasicMaterial({ color, transparent: true, depthTest: false }));
  for (const m of [ring, dot]) { m.rotation.x = -Math.PI / 2; m.renderOrder = 5; g.add(m); }
  dot.position.y = 0.01;
  g.userData.mats = [ring.material, dot.material];
  return g;
}

// ---------------------------------------------------------------- the scene
export function createHero(o: HeroOptions): HeroHandle {
  const { pack, canvas, overlay } = o;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  const small = Math.min(innerWidth, innerHeight) < 600;
  renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 1.75));
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;
  const effect = new OutlineEffect(renderer, { defaultThickness: 0.0026, defaultColor: [0.08, 0.075, 0.07], defaultAlpha: 0.9, defaultKeepAlive: true });

  const scene = new THREE.Scene();
  studioEnv(renderer).then((t) => { scene.environment = t; scene.environmentIntensity = 1.0; });
  const camera = new THREE.PerspectiveCamera(40, 1, 0.3, 30000);
  const hemi = new THREE.HemisphereLight(0xdfe6ff, 0x1a1c20, 0.7);
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 80 });
  key.shadow.radius = 4;
  key.shadow.bias = -0.0005;
  scene.add(hemi, key, key.target);

  // ---- track, and a shadow catcher that is otherwise invisible paper
  const tr = buildTrack(pack.track, o.lengthM);
  const HALF = 6;
  const track = trackMesh(tr);
  track.renderOrder = 1;
  scene.add(track);
  const catcherMat = new THREE.ShadowMaterial({ color: 0x000000, opacity: 0.6, depthWrite: false });
  catcherMat.userData.outlineParameters = { visible: false };
  const catcher = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), catcherMat);
  catcher.rotation.x = -Math.PI / 2; catcher.position.y = 0.02; catcher.receiveShadow = true; catcher.renderOrder = 2;
  scene.add(catcher);

  // ---- the two cars of the duel
  const ciH = pack.cars.findIndex((c) => c.code === o.hunter), ciT = pack.cars.findIndex((c) => c.code === o.hunted);
  const mkHero = (ci: number) => {
    const c = pack.cars[ci];
    const tyre = COMPOUND_COLOR[(c.cmp[o.lap - 1] ?? "M") as keyof typeof COMPOUND_COLOR] ?? "#fff";
    const g = new THREE.Group();
    const body = buildCar({ team: c.team, color: c.color, year: pack.year, number: c.n, tyre, tcam: c.code === "VER" || c.code === "LEC" ? "black" : "yellow" });
    body.traverse((m) => { if ((m as THREE.Mesh).isMesh) { m.castShadow = true; } });
    const blob = body.getObjectByName("contact"); if (blob) blob.visible = false;
    g.add(body);
    scene.add(g);
    return { g, body, ci };
  };
  const heroes = [mkHero(ciH), mkHero(ciT)];

  // ---- the rest of the field, as map markers with short trails
  const TRAIL = 40;
  const field = pack.cars.map((c, ci) => {
    const s = marker(c.color);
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
      uniforms: { uC: { value: new THREE.Color(c.color) }, uO: { value: 0 } }, transparent: true, depthWrite: false, depthTest: false,
    });
    const trail = new THREE.Mesh(tg, tm);
    trail.frustumCulled = false; trail.renderOrder = 4;
    scene.add(trail);
    return { s, trail, hist: [] as { x: number; z: number; hx: number; hz: number }[], ci };
  });

  // ---- overlay: name tags + caption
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
  const cap = document.createElement("div");
  cap.className = "hero-cap";
  overlay.appendChild(cap);
  const setCap = (() => { let last = ""; return (html: string) => { if (html !== last) { cap.innerHTML = html; last = html; } }; })();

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

  // On wide screens the action sits right of centre (the headline is on the
  // left), done with a lens shift so perspective stays correct.
  const shiftX = () => (o.layout() === "wide" ? 0.42 : 0);
  const project = () => {
    camera.updateProjectionMatrix();
    camera.projectionMatrix.elements[8] = -shiftX();
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  };
  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    project();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  let visible = true;
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; }, { threshold: 0 });
  io.observe(canvas);

  // scratch
  const A = { x: 0, z: 0, hx: 0, hz: 0 }, B = { x: 0, z: 0, hx: 0, hz: 0 }, M = { x: 0, z: 0, hx: 0, hz: 0 };
  const camPos = new THREE.Vector3(), camTgt = new THREE.Vector3(), up = new THREE.Vector3(), tmp = new THREE.Vector3(), v3 = new THREE.Vector3();
  const tp = new THREE.Vector3(), tt = new THREE.Vector3(), d1 = new THREE.Vector3(), hd = new THREE.Vector3();
  const topUp = new THREE.Vector3(tr.axis.z, 0, -tr.axis.x); // screen-up so the long axis runs left→right
  const topRight = new THREE.Vector3(-topUp.z, 0, topUp.x);

  function topPose(outPos: THREE.Vector3, outTgt: THREE.Vector3) {
    const wide = o.layout() === "wide";
    const fov = THREE.MathUtils.degToRad(camera.fov);
    // fraction of the half-screen the map may use around the (shifted) centre
    const [fw, fh] = wide ? [0.5, 0.74] : [0.86, 0.66];
    const [ew, eh] = [tr.ext[0], tr.ext[1]];
    const H = Math.max(eh / 2 / fh, ew / 2 / fw / camera.aspect) / Math.tan(fov / 2);
    outTgt.copy(tr.center);
    const scroll = Math.min(1, scrollY / Math.max(1, innerHeight));
    const tilt = 0.1 + pointer.y * 0.04 + scroll * 0.45;
    const yaw = pointer.x * 0.04;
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
    const mapW = sm(T_CRANE[0] + 1.4, T_CRANE[1] - 0.6, tau);
    const ph = tau < T_CRANE[0] ? "chase" : tau < T_CRANE[1] ? "crane" : "map";
    if (ph !== phase) { phase = ph; o.onPhase?.(ph as any); overlay.dataset.phase = ph; if (canvas.parentElement) canvas.parentElement.dataset.phase = ph; }

    // ---- duel positions (choreographed offset that dissolves into the data)
    const dataH = sOf(ciH, tData), dataT = sOf(ciT, tData);
    const w = sm(T_CRANE[0] + 0.6, T_CRANE[1] - 0.8, tau);
    const sT = dataT;
    const sH = lerp(dataT + keys(GAP, tau), dataH, w);
    const latH = keys(LAT_HUNTER, tau) * (1 - w), latT = keys(LAT_HUNTED, tau) * (1 - w);
    along(tr, sH, latH, A); along(tr, sT, latT, B);
    const gapM = sH - sT;

    // ---- camera
    const fov = lerp(40, 28, crane);
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; project(); }
    const sMid = (sH + sT) / 2;
    along(tr, sMid, (latH + latT) / 2, M);
    // a high three-quarter view centred on the duel, swinging from behind the
    // pair to in front of it as the pass happens, so the cars sit on the page
    // like a model on a desk
    const sw = ease(sm(T_SWING[0], T_SWING[1], tau));
    const fx = M.hx, fz = M.hz, rx = -fz, rz = fx;
    const th = lerp(Math.PI - 0.5, 2 * Math.PI - 0.95, sw);
    const R = lerp(17, 15.5, sw) - Math.sin(sw * Math.PI) * 1.5;
    const lx = Math.cos(th) * R, lz = Math.sin(th) * R;
    camPos.set(M.x + fx * lx + rx * lz, lerp(8.6, 6.8, sw) + Math.sin(sw * Math.PI) * 0.8, M.z + fz * lx + rz * lz);
    const look = lerp(2, -1, sw);
    camTgt.set(M.x + fx * look, 0.3, M.z + fz * look);
    up.set(0, 1, 0);
    if (tau > T_CRANE[0]) {
      // Crane in polar form around a moving target: range grows log-linearly
      // (constant perceived zoom speed), pitch tips toward straight down, yaw
      // turns to the map's orientation, and the target drifts from the cars to
      // the circuit centre only once the whole track is in frame.
      const u = sm(T_CRANE[0], T_CRANE[1], tau);
      topPose(tp, tt);
      const d0 = tmp.copy(camPos).sub(camTgt);
      const r0 = d0.length(), p0 = Math.asin(d0.y / r0), y0 = Math.atan2(d0.z, d0.x);
      d1.copy(tp).sub(tt);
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
    if (Math.abs(camera.near - near) / near > 0.05) { camera.near = near; project(); }
    // up vector: world-up while looking along the ground, the camera's own heading
    // as it pitches down, so the crane never rolls the horizon
    const dir = tmp.copy(camTgt).sub(camPos).normalize();
    hd.set(dir.x, 0, dir.z);
    if (hd.lengthSq() > 1e-6) up.lerp(hd.normalize(), sm(0.25, 0.9, -dir.y)).normalize();
    camera.up.copy(up);
    camera.lookAt(camTgt);

    // world size of one screen pixel at the cars
    const dist = camera.position.distanceTo(tmp.set(M.x, 0, M.z));
    const wpp = (2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / Math.max(1, canvas.clientHeight);
    const icon = Math.max(1, (o.layout() === "wide" ? 44 : 34) * wpp / 5.6);

    // ---- light + shadows follow the duel; shadows fade as we leave the ground
    key.position.set(M.x - 9, 22, M.z + 6);
    key.target.position.set(M.x, 0, M.z);
    catcher.position.set(M.x, 0.02, M.z);
    catcherMat.opacity = 0.28 * (1 - sm(T_CRANE[0], T_CRANE[0] + 2.5, tau));
    key.castShadow = catcherMat.opacity > 0.01;

    // ---- the duel cars: the real models shrink into map icons as the camera climbs
    heroes.forEach((h, k) => {
      const P2 = k === 0 ? A : B;
      h.g.position.set(P2.x, 0, P2.z);
      h.g.rotation.y = -Math.atan2(P2.hz, P2.hx);
      h.g.scale.setScalar(lerp(1, icon, mapW));
      for (const wh of h.body.userData.wheels as THREE.Group[]) wh.rotation.z -= dt * rate * 60 / 0.36;
    });

    // ---- field on the map
    const fieldA = sm(T_CRANE[0] + 1.8, T_CRANE[1], tau);
    field.forEach((f) => {
      const isHero = f.ci === ciH || f.ci === ciT;
      const pr = progressAt(pack, f.ci, tData);
      const gone = pr.done;
      const P3 = isHero ? (f.ci === ciH ? A : B) : along(tr, (pr.lap + pr.frac) * tr.L, 0, { x: 0, z: 0, hx: 0, hz: 0 });
      f.s.visible = !gone && !isHero && fieldA > 0.001;
      f.s.position.set(P3.x, 0.4, P3.z);
      f.s.scale.setScalar(icon * 1.25);
      for (const m of f.s.userData.mats as THREE.MeshBasicMaterial[]) m.opacity = fieldA;
      // trail
      const h0 = f.hist[0];
      if (h0 && Math.hypot(h0.x - P3.x, h0.z - P3.z) > 400) f.hist.length = 0; // teleport (seek, loop, pit exit): no streak
      f.hist.unshift({ x: P3.x, z: P3.z, hx: P3.hx, hz: P3.hz });
      if (f.hist.length > TRAIL) f.hist.length = TRAIL;
      const pos = f.trail.geometry.getAttribute("position") as THREE.BufferAttribute, al = f.trail.geometry.getAttribute("alpha") as THREE.BufferAttribute;
      const wTrail = icon * 0.5;
      for (let k = 0; k < TRAIL; k++) {
        const hp = f.hist[Math.min(k, f.hist.length - 1)];
        const u = k / (TRAIL - 1), ww = wTrail * (1 - u * 0.8);
        pos.setXYZ(k * 2, hp.x - hp.hz * ww, 0.3, hp.z + hp.hx * ww);
        pos.setXYZ(k * 2 + 1, hp.x + hp.hz * ww, 0.3, hp.z - hp.hx * ww);
        const a = (1 - u) * (1 - u) * 0.7;
        al.setX(k * 2, a); al.setX(k * 2 + 1, a);
      }
      pos.needsUpdate = true; al.needsUpdate = true;
      (f.trail.material as THREE.ShaderMaterial).uniforms.uO.value = gone ? 0 : (isHero ? mapW : fieldA);
    });

    // ---- the track morphs from circuit to printed map
    const tu = (track.material as THREE.ShaderMaterial).uniforms;
    const halfMap = Math.max(HALF, 4.6 * wpp);
    tu.uHalf.value = lerp(HALF, halfMap, mapW);
    tu.uExtra.value = lerp(1.6, 0, mapW);
    tu.uMap.value = mapW;
    tu.uPx.value = wpp;
    tu.uFar.value = lerp(420, 1e6, crane);

    // ---- name tags (projected, then nudged apart so they never stack)
    const W = canvas.clientWidth, Hh = canvas.clientHeight;
    const ahead = gapM > 0 ? 0 : 1;
    const k2 = sm(T_CRANE[0] + 0.5, T_CRANE[1] - 1.2, tau);
    const placed = heroes.map((h, k) => {
      const P2 = k === 0 ? A : B;
      v3.set(P2.x, lerp(1.6, 0, mapW), P2.z).project(camera);
      const vis = v3.z < 1 && Math.abs(v3.x) < 1.15 && Math.abs(v3.y) < 1.15 && tau > 0.6;
      const d = camera.position.distanceTo(tmp.set(P2.x, 0, P2.z));
      return { x: (v3.x * 0.5 + 0.5) * W, y: (-v3.y * 0.5 + 0.5) * Hh, vis, d, w: tags[k].offsetWidth || 120 };
    });
    const [p0, p1] = placed;
    if (Math.abs(p0.x - p1.x) < (p0.w + p1.w) / 2 + 8 && Math.abs(p0.y - p1.y) < 34) {
      const far = p0.d > p1.d ? p0 : p1, near2 = far === p0 ? p1 : p0;
      far.y = Math.min(far.y, near2.y - 34);
    }
    placed.forEach((p, k) => {
      const el = tags[k];
      const off = lerp(0, 18, mapW);
      const left = p.x + off - lerp(0.5, 0, mapW) * p.w;
      const cl = Math.max(8, Math.min(W - p.w - 8, left));
      el.style.transform = `translate3d(${cl}px, ${p.y}px, 0) translate(0, ${lerp(-100, -50, mapW)}%)`;
      el.style.setProperty("--k", k2.toFixed(3));
      el.style.opacity = p.vis ? String(Math.min(1, (tau - 0.6) * 2)) : "0";
      (el.firstChild as HTMLElement).textContent = String((k === 0) === (ahead === 0) ? 1 : 2);
    });

    // ---- caption
    const passed = gapM > 0;
    const live = progressAt(pack, ciT, tData);
    const where = `${pack.name.replace(" Grand Prix", " GP")} ${pack.year}`;
    if (tau > T_CRANE[0] + 0.6) setCap(`<b>${where}</b><span>Lap ${Math.min(pack.laps, live.lap + 1)} of ${pack.laps} · every car from timing data</span>`);
    else if (!passed) setCap(`<b>${where} · Lap ${o.lap}</b><span>${o.hunter} closing on ${o.hunted} for the lead</span>`);
    else setCap(`<b>${where} · Lap ${o.lap}</b><span>${o.hunter} takes the lead on the Strip</span>`);

    effect.render(scene, camera);
  };
  raf = requestAnimationFrame(frame);
  if (import.meta.env.DEV) (window as any).__hero = { camera, camTgt, scene, track, field, heroes, pause: () => { running = false; }, seek: (t: number) => { tau = t; tData = tStart + t * 1.2; field.forEach((f) => (f.hist.length = 0)); last = performance.now() - 16; step(performance.now()); } };

  return {
    dispose() {
      cancelAnimationFrame(raf); running = false;
      ro.disconnect(); io.disconnect();
      removeEventListener("pointermove", onMove);
      scene.traverse((ob) => { const m = ob as THREE.Mesh; m.geometry?.dispose?.(); const mat = m.material as THREE.Material | THREE.Material[] | undefined; if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose?.(); });
      renderer.dispose();
      overlay.innerHTML = "";
    },
    replay() { tau = 0; tData = tStart; field.forEach((f) => (f.hist.length = 0)); },
    skip() { if (tau < T_CRANE[0]) { tau = T_CRANE[0]; } },
  };
}
