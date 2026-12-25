// The circuit as an architect's model. The land, the water, the streets and
// the buildings are the real ones around each track (circuits/data.ts); the
// road and its furniture are built along the lap the cars drove; the field
// runs on it in real order with real gaps, quicker on the straights than in
// the corners. Seen whole it is a model on a plinth. Following a car the
// camera drops behind it and the sky comes up.
import * as THREE from "three";
import { loadMini } from "./car";
import { inkOn } from "./livery";
import { invent, loadCircuit, makePlace } from "./circuits/data";
import { buildGround, paint, survey } from "./circuits/ground";
import { buildLandmarks } from "./circuits/landmarks";
import { Links, type Link } from "./circuits/links";
import { bake, makeSky, makeUniforms, MOODS, patch, type Mood } from "./circuits/light";
import { Finish } from "./circuits/post";
import { buildStands, buildTown, clutter, plant } from "./circuits/scenery";
import { siteFor } from "./circuits/sites";
import { buildTrack, plan } from "./circuits/track";

export interface TrackCar { key: string; color: string; f: number; /** 0 on track, 1 in the pit lane */ lane: number; size?: number; label?: string; tone?: string; dim?: boolean; /** on the first lap: the grid box it starts from, 1 is pole */ grid?: number }
export interface CircuitOptions { canvas: HTMLCanvasElement; labels: HTMLElement; track: [number, number][]; seed: number; country: string; /** short circuit name; picks the model */ circuit?: string; /** the event's full name, with its title sponsor: goes on the start gantry */ official?: string; wet?: boolean; interactive?: boolean; reduced?: boolean; cars: () => TrackCar[]; /** arcs between cars, read every frame */ links?: () => Link[]; pitch?: number; spin?: number }
export interface Circuit { /** built from the real map, whose credit must then be shown */ mapped: boolean; follow(key: string | null): void; status(s: "G" | "S" | "V" | "R"): void; reset(): void; dispose(): void }

const UP = new THREE.Vector3(0, 1, 0), RAD = Math.PI / 180, V3 = THREE.Vector3;

export async function createCircuit(o: CircuitOptions): Promise<Circuit> {
  const { canvas } = o, small = matchMedia("(max-width: 760px)").matches, site = siteFor(o.circuit ?? "", o.country), mood: Mood = { ...MOODS[o.wet && !/night|dusk/.test(site.mood) ? "grey" : site.mood], ...(o.wet ? {} : site.tweak) };
  const fonts = Promise.all(["400 40px 'Special Gothic Expanded One'", "600 40px 'Special Gothic'"].map((f) => document.fonts.load(f))).catch(() => null), [found, kit] = await Promise.all([site.key ? loadCircuit(site.key) : null, loadMini(), Promise.race([fonts, new Promise((r) => setTimeout(r, 900))])]), p = makePlace(found ?? invent(o.track, o.seed), site, 1717), { lap, rect, W } = p, { N, P, S, T } = lap;
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, stencil: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 2)); renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false; renderer.info.autoReset = false; renderer.setClearColor(0, 0);
  const own: { dispose(): void }[] = [], keep = <X extends { dispose(): void }>(x: X) => (own.push(x), x), U = makeUniforms(p, mood); U.uWet.value = o.wet ? 1 : 0;
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(17, 1, 1, 900), sky = keep(makeSky(renderer, mood)); scene.environment = sky.env; scene.environmentIntensity = mood.sky;

  // ---- build the place
  const sv = survey(p), edges = plan(p, sv), art = paint(p, edges, small, o.official); keep(art.plan); keep(art.mask);
  const ground = buildGround(p, art, U, mood, keep, !!o.wet), road = buildTrack(p, edges, sv, U, mood, keep, !!o.wet, o.official), town = buildTown(p, sv, U, keep), stands = buildStands(p, town.stands, edges, sv, U, keep), trees = plant(p, edges, sv, U, keep, small), bits = clutter(p, edges, sv, U, keep, mood), marks = await buildLandmarks(p, U, mood, keep);
  const statics: THREE.Object3D[] = [ground.land, ...ground.base, ...road.solid, ...road.bare, ...(town.mesh ? [town.mesh] : []), ...stands.solid, ...stands.bare, ...trees, ...bits.out, ...marks.solid, ...marks.bare]; statics.forEach((x) => scene.add(x)); ground.water.forEach((x) => scene.add(x));
  statics.forEach((x) => { x.updateMatrixWorld(true); });

  // ---- sun: nothing on the land moves, so its shadows are drawn once
  const sun = new THREE.DirectionalLight(mood.sunColor, mood.sunPower); sun.castShadow = true; sun.shadow.mapSize.setScalar(small ? 2048 : 4096); sun.shadow.bias = -.0004; sun.shadow.normalBias = .035; sun.shadow.radius = mood.soft ?? 2.2;
  const mid = new V3((rect.x0 + rect.x1) / 2, 0, (rect.z0 + rect.z1) / 2); sun.position.copy(mid).addScaledVector(sky.dir, 150); sun.target.position.copy(mid); scene.add(sun, sun.target); sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
  { const sc = sun.shadow.camera, m = new THREE.Matrix4().lookAt(sun.position, mid, UP).setPosition(sun.position).invert(), b = new THREE.Box3(), v = new V3(); for (const x of [rect.x0 - 1, rect.x1 + 1]) for (const z of [rect.z0 - 1, rect.z1 + 1]) for (const y of [ground.floor, 9]) b.expandByPoint(v.set(x, y, z).applyMatrix4(m)); Object.assign(sc, { left: b.min.x, right: b.max.x, bottom: b.min.y, top: b.max.y, near: Math.max(1, -b.max.z - 12), far: -b.min.z + 12 }); sc.updateProjectionMatrix(); }
  renderer.shadowMap.needsUpdate = true;
  keep(bake(renderer, scene, [ground.land], [...road.bare, ...stands.bare, ...ground.base, ...ground.water], p, [...road.lamps, ...bits.lamps, ...marks.lamps], U, small));

  // ---- the field
  const MAX = 34, parts: Record<string, THREE.InstancedMesh> = {}, lift = `totalEmissiveRadiance+=diffuseColor.rgb*(.10+.42*uNight);`, std = (c: string, r: number, look = "") => keep(patch(new THREE.MeshStandardMaterial({ color: c, roughness: r }), U, { key: `car${look ? look.length : ""}`, solid: true, glow: lift, lamp: .1, vertPars: "varying vec3 vO;", vert: "vO=position;", pars: "varying vec3 vO;", color: look }));
  // bare carbon where the real cars have it: the floor and lower flanks, the intake, the endplates
  const body = "{ float w_=max(fwidth(vO.y),.004), lo_=.30+.05*smoothstep(-.4,-1.6,vO.x)+.05*smoothstep(1.2,2.6,vO.x), k_=1.-smoothstep(lo_-w_,lo_+w_,vO.y); k_=max(k_,smoothstep(.80,.84,vO.y)*step(-.75,vO.x)*step(vO.x,.25)); float l_=smoothstep(w_*1.5,0.,abs(vO.y-lo_-.022)-.012)*step(-1.7,vO.x)*step(vO.x,1.1); diffuseColor.rgb=mix(mix(diffuseColor.rgb,vec3(.78),l_*.8),vec3(.016,.017,.019),k_); }", wing = "{ float e_=smoothstep(.60,.63,abs(vO.z)); float r_=step(vO.x,-1.6)*(1.-smoothstep(.52,.56,vO.y)); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.016,.017,.019),max(e_*.9,r_)); }";
  const pm: Record<string, THREE.Material> = { paint: std("#ffffff", .30, body), flap: std("#ffffff", .36, wing), carbon: std("#1d1f22", .55), rubber: std("#101112", .85), helmet: std("#ffffff", .4) };
  const shade = keep(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, stencilWrite: true, stencilFunc: THREE.EqualStencilFunc, stencilRef: 0, stencilZPass: THREE.IncrementStencilOp, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, uniforms: { d: { value: sky.dir }, a: { value: mix3(.62, .4, mood.night) } }, vertexShader: "uniform vec3 d; void main(){ mat3 m=mat3(instanceMatrix); vec3 l=transpose(m)*d; vec3 q=position; q.xz-=l.xz/max(l.y,.05)*q.y; q.y=.03; gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(q,1.); }", fragmentShader: "uniform float a; void main(){ gl_FragColor=vec4(0.,0.,0.,a); }" }));
  const ghost = keep(new THREE.MeshBasicMaterial({ color: "#ffffff", depthFunc: THREE.GreaterDepth, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, opacity: .62 })), extras: THREE.InstancedMesh[] = [], C = new THREE.Color();
  for (const k in kit) {
    const im = new THREE.InstancedMesh(kit[k], pm[k] ?? pm.carbon, MAX); im.frustumCulled = false; im.receiveShadow = true; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.renderOrder = 4; if (k === "paint" || k === "flap") im.setColorAt(0, C.set("#fff")); scene.add(im); parts[k] = im;
    const sh = new THREE.InstancedMesh(kit[k], shade, MAX); sh.instanceMatrix = im.instanceMatrix; sh.frustumCulled = false; sh.renderOrder = 3; scene.add(sh); extras.push(sh);
    if (k === "paint") { const gh = new THREE.InstancedMesh(kit[k], ghost, MAX); gh.instanceMatrix = im.instanceMatrix; gh.instanceColor = im.instanceColor; gh.frustumCulled = false; gh.renderOrder = 3; scene.add(gh); extras.push(gh); }
  }
  const ghosts = extras.filter((e) => e.material === ghost);
  // time round the lap to distance round the lap, from the lap this model was measured on
  const pace = lap.pace, along = (f: number) => { const u = (((f % 1) + 1) % 1) * (pace.length - 1), i = Math.floor(u); return pace[i] + (pace[Math.min(i + 1, pace.length - 1)] - pace[i]) * (u - i); };
  const at = (g: number, d: number, pos: THREE.Vector3, fwd?: THREE.Vector3) => { const q = (((g % 1) + 1) % 1) * N, i = Math.floor(q) % N, j = (i + 1) % N, u = q - Math.floor(q); pos.lerpVectors(P[i], P[j], u); pos.x += (S[i].x + (S[j].x - S[i].x) * u) * d; pos.z += (S[i].z + (S[j].z - S[i].z) * u) * d; fwd?.lerpVectors(T[i], T[j], u).normalize(); return i; };
  const tags = new Map<string, HTMLElement>(), where = new Map<string, { p: THREE.Vector3; g: number }>(), pos = new V3(), fw = new V3(), rt = new V3(), nu = new V3(), M = new THREE.Matrix4(), SC = new V3();
  const hash = (s: string) => { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h); };

  // ---- camera and picture
  const post = keep(new Finish(renderer, small ? 0 : 4)), arcs = keep(new Links()), night = mood.night;
  let yawAdd = 0, dyaw = 0, dpitch = 0, zoom = 1, zoomTo = 1, vw = 1, vh = 1, dead = false, raf = 0, last = 0, seen = true, chase: string | null = null, mixv = 0, head = 0, headed = false, clock = 0, held = false, px = 0, py = 0;
  const base = { pitch: (o.pitch ?? 44) + ((site.pitch ?? 44) - 44), yaw: 90 + (site.yaw ?? 0) }, eyeA = new V3(), aimA = new V3(), eyeB = new V3(), aimB = new V3(), eye = new V3(), aim = new V3(), carP = new V3();
  const size = () => { const b = canvas.getBoundingClientRect(); vw = Math.max(1, b.width); vh = Math.max(1, b.height); renderer.setSize(vw, vh, false); const q = renderer.getPixelRatio(); post.size(Math.round(vw * q), Math.round(vh * q)); }, ro = new ResizeObserver(size); ro.observe(canvas); size();
  const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; }); io.observe(canvas);
  const ev = new AbortController(), sig = { signal: ev.signal };
  if (o.interactive !== false) {
    canvas.style.touchAction = "pan-y"; canvas.style.cursor = "grab";
    canvas.addEventListener("pointerdown", (e) => { held = true; px = e.clientX; py = e.clientY; canvas.setPointerCapture(e.pointerId); }, sig);
    canvas.addEventListener("pointermove", (e) => { if (!held) return; dyaw += (e.clientX - px) * .28; dpitch = Math.max(-32, Math.min(42, dpitch + (e.clientY - py) * .16)); px = e.clientX; py = e.clientY; }, sig);
    const up = () => (held = false); canvas.addEventListener("pointerup", up, sig); canvas.addEventListener("pointercancel", up, sig);
    canvas.addEventListener("wheel", (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoomTo = Math.max(.8, Math.min(5, zoomTo * Math.exp(-e.deltaY * .01))); }, { ...sig, passive: false });
  }
  // the highest things as seen from each of four sides, so nothing tall is cut off by the top of the picture
  const crown: THREE.Vector3[] = []; { const best = new Map<number, { k: number; v: THREE.Vector3 }>(), put = (x: number, y: number, z: number) => { if (y < 2.5) return; for (let d = 0; d < 4; d++) { const back = d === 0 ? -z : d === 1 ? z : d === 2 ? -x : x, across = Math.floor((d < 2 ? (x - rect.x0) / rect.w : (z - rect.z0) / rect.h) * 10), k = y * .77 + back * .64, q = best.get(d * 100 + across); if (!q) best.set(d * 100 + across, { k, v: new V3(x, y, z) }); else if (k > q.k) { q.k = k; q.v.set(x, y, z); } } }; const a = town.mesh?.geometry.attributes.position; if (a) for (let i = 0; i < a.count; i += 2) put(a.getX(i), a.getY(i), a.getZ(i)); for (let i = 0; i <= 24; i++) for (let j = 0; j <= 16; j++) { const x = rect.x0 + (rect.w * i) / 24.01, z = rect.z0 + (rect.h * j) / 16.01; put(x, p.ground(x, z) + 1.3, z); } for (const g of marks.solid) { const bb = new THREE.Box3().setFromObject(g); put((bb.min.x + bb.max.x) / 2, bb.max.y, (bb.min.z + bb.max.z) / 2); } crown.push(...[...best.values()].map((q) => q.v)); }
  const corners = [rect.x0 - .7, rect.x1 + .7].flatMap((x) => [rect.z0 - .7, rect.z1 + .7].flatMap((z) => [ground.floor, 1.5].map((y) => new V3(x, y, z)))).concat(crown), dir = new V3(), ax = new V3(), ay = new V3(), v = new V3();
  /** Stand back just far enough that the whole block fits. */
  const frameAll = (yaw: number, pitch: number, fov: number, aspect: number) => {
    const a = yaw * RAD, b = pitch * RAD, ty = Math.tan((fov * RAD) / 2) * .95, tx = ty * aspect; dir.set(Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b)); ax.crossVectors(UP, dir).normalize(); ay.crossVectors(dir, ax);
    aimA.copy(mid); let d = 1; for (let k = 0; k < 5; k++) { d = 1; for (const c of corners) { v.copy(c).sub(aimA); const z = v.dot(dir); d = Math.max(d, Math.abs(v.dot(ax)) / tx + z, Math.abs(v.dot(ay)) / ty + z); } let hi = -9, lo = 9, rt2 = -9, lf = 9; for (const c of corners) { v.copy(c).sub(aimA); const z = d - v.dot(dir), y = v.dot(ay) / z, x = v.dot(ax) / z; hi = Math.max(hi, y); lo = Math.min(lo, y); rt2 = Math.max(rt2, x); lf = Math.min(lf, x); } aimA.addScaledVector(ay, ((hi + lo) / 2) * d * .8).addScaledVector(ax, ((rt2 + lf) / 2) * d * .8); }
    return d / (site.zoom ?? 1.02);
  };
  // ---- sky for the low camera: the same painted sky, brought up as we drop
  const dome = new THREE.Mesh(keep(new THREE.SphereGeometry(300, 32, 16)), keep(new THREE.ShaderMaterial({ side: THREE.BackSide, transparent: true, depthWrite: false, uniforms: { ...sky.dome.m.uniforms, z: { value: new THREE.Color((mood.dome ?? [mood.zenith])[0]) }, h: { value: new THREE.Color(mood.dome?.[1] ?? mood.horizon) }, a: { value: 0 }, hz: { value: new THREE.Color(mood.haze) }, n: U.uNoise }, vertexShader: "varying vec3 v; void main(){ v=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }", fragmentShader: "varying vec3 v; uniform vec3 z,h,g,s,d,hz; uniform float k,a; uniform sampler2D n; void main(){ vec3 q=normalize(v); float y=max(q.y,0.); vec3 md=mix(z/max(max(z.r,z.g),z.b),vec3(1.),.42)*h.g*1.02; vec3 c=mix(mix(h,md,smoothstep(0.,.17,y)),z,smoothstep(.10,.72,y)); vec2 w=q.xz/(q.y+.16); float cl=texture2D(n,w*vec2(.028,.05)).r*.62+texture2D(n,w*vec2(.09,.13)+.3).g*.38, lt=texture2D(n,w*vec2(.028,.05)+d.xz*.012).r; float m=smoothstep(.55,.80,cl)*smoothstep(.02,.18,y); vec3 cc=mix(mix(md,vec3(1.)*max(h.g,.02),.8),md,smoothstep(-.02,.14,lt-cl+.20))*mix(1.,.30,k); c=mix(c,cc,m*.7); float t=max(0.,dot(q,d)); c+=s*(pow(t,6.)*.16+pow(t,40.)*.22+pow(t,900.)*2.)*(1.-k); c=mix(hz,c,smoothstep(-.015,.055,q.y)); gl_FragColor=vec4(c,a); }" }))); dome.renderOrder = -10; dome.visible = false; dome.frustumCulled = false; scene.add(dome);

  // ---- mirror for the water, only redrawn when the camera has moved
  const lake = ground.water[0], wetShare = (() => { let n = 0; for (let i = 0; i < 900; i++) if (sv.wet(rect.x0 + ((i % 30) + .5) / 30 * rect.w, rect.z0 + (Math.floor(i / 30) + .5) / 30 * rect.h)) n++; return n / 900; })(), mirror = lake && wetShare > .04 && !small && p.sea !== null ? keep(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 0 })) : null, mc = new THREE.PerspectiveCamera(), was = new THREE.Matrix4(), bias = new THREE.Matrix4().set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1), pl = new THREE.Plane(), clipV = new THREE.Vector4(), qv = new THREE.Vector4();
  const reflect = () => {
    if (!mirror) return; const now = M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); if (now.equals(was)) return; was.copy(now); const y = p.sea!, w = Math.max(2, Math.round(vw * renderer.getPixelRatio() * .5)), h = Math.max(2, Math.round(vh * renderer.getPixelRatio() * .5)); if (mirror.width !== w || mirror.height !== h) mirror.setSize(w, h);
    mc.position.set(cam.position.x, 2 * y - cam.position.y, cam.position.z); mc.up.set(0, 1, 0).applyQuaternion(cam.quaternion); mc.up.y *= -1; mc.up.negate(); v.set(0, 0, -1).applyQuaternion(cam.quaternion); v.y *= -1; mc.up.set(0, 1, 0); mc.lookAt(v.add(mc.position)); mc.projectionMatrix.copy(cam.projectionMatrix); mc.updateMatrixWorld(); mc.matrixWorldInverse.copy(mc.matrixWorld).invert();
    lake.userData.mirror.uMM.value.copy(bias).multiply(mc.projectionMatrix).multiply(mc.matrixWorldInverse);
    // tilt the near plane onto the water, so nothing below it is drawn
    pl.set(UP, -(y + .01)).applyMatrix4(mc.matrixWorldInverse); clipV.set(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant); const m = mc.projectionMatrix, e = m.elements; qv.set((Math.sign(clipV.x) + e[8]) / e[0], (Math.sign(clipV.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); clipV.multiplyScalar(2 / clipV.dot(qv)); e[2] = clipV.x; e[6] = clipV.y; e[10] = clipV.z + 1; e[14] = clipV.w; mc.projectionMatrixInverse.copy(m).invert();
    const vis = [...ground.water, ...ground.base, ...Object.values(parts), ...extras, dome, ...stands.bare].map((x) => [x, x.visible] as const); vis.forEach(([x]) => (x.visible = false)); renderer.setRenderTarget(mirror); renderer.clear(); renderer.render(scene, mc); renderer.setRenderTarget(null); vis.forEach(([x, b]) => (x.visible = b)); lake.userData.mirror.uM.value = mirror.texture; lake.userData.mirror.uMk.value = 1;
  };

  let flag = "G", pulse = 0;
  const place = (dt: number) => {
    const list = o.cars(); let n = 0; where.clear(); const grow = THREE.MathUtils.lerp(.50, .235, mixv);
    const row = list.slice(0, MAX).map((c) => { let g = along(c.f), box = 0; if (c.grid) { const a = .025, e = (c.f - a * (1 - Math.exp(-c.f / a))) / (1 - a); g = ((along(e) - ((.52 + .58 * (c.grid - 1)) * (1 - e)) / lap.length) % 1 + 1) % 1; box = 1 - THREE.MathUtils.smoothstep(e, .002, .02); } const k = g > .5 ? (g - 1) * N : g * N, i = Math.floor(g * N) % N, h = hash(c.key), lat = lap.line[i] * .8 + ((h % 5) - 2) * .05 * W, inPit = lap.pit.lane(k), pit = c.lane > 0 && Math.abs(inPit) > .05; return { c, g, i, h, pit, box, d: pit ? THREE.MathUtils.lerp(lat, inPit, Math.min(1, c.lane)) : THREE.MathUtils.lerp(lat, (c.grid ?? 1) % 2 ? W * .22 : -W * .22, box) }; });
    // the models are bigger than life, so cars nose to tail would drive through each other: they pull out to run side by side
    const len = 5.4 * grow, wide = 2.0 * grow, lim = Math.max(.1, W / 2 - .55 * wide); for (let r = 0; r < 3; r++) for (let a = 0; a < row.length; a++) for (let b = a + 1; b < row.length; b++) { const p1 = row[a], p2 = row[b]; if (p1.pit || p2.pit) continue; let s = Math.abs(p1.g - p2.g); s = Math.min(s, 1 - s) * lap.length; if (s >= len) continue; const sg = p1.h < p2.h ? -1 : 1; let miss = wide * Math.min(1, (1 - s / len) * 2.6) - sg * (p1.d - p2.d); miss *= 1 - Math.max(p1.box, p2.box); if (miss > 0) { p1.d = Math.max(-lim, Math.min(lim, p1.d + sg * miss * .5)); p2.d = Math.max(-lim, Math.min(lim, p2.d - sg * miss * .5)); } }
    for (const { c, g, i, d } of row) {
      const s = grow * (c.size ?? 1);
      at(g, d, pos, fw); rt.set(-fw.z, 0, fw.x).normalize(); nu.crossVectors(rt, fw).normalize(); if (nu.y < 0) nu.negate(); if (site.bank) { const bk = Math.max(-1, Math.min(1, lap.bend[i] * 1.5)) * .13; pos.y += Math.abs(bk) - bk * (d / (W / 2)); }
      where.set(c.key, { p: pos.clone(), g }); pos.y += .012; M.makeBasis(fw, nu, rt).scale(SC.setScalar(s)).setPosition(pos); for (const q in parts) parts[q].setMatrixAt(n, M);
      C.set(c.color); parts.paint?.setColorAt(n, C); parts.flap?.setColorAt(n, C); n++;
    }
    for (const q in parts) { parts[q].count = n; parts[q].instanceMatrix.needsUpdate = true; if (parts[q].instanceColor) parts[q].instanceColor!.needsUpdate = true; } for (const e of extras) e.count = n; void dt; return list;
  };
  const look = (dt: number) => {
    const k = 1 - Math.exp(-dt / 260), go = chase ? where.get(chase) : null, aspect = vw / vh; mixv += ((go ? 1 : 0) - mixv) * (1 - Math.exp(-dt / 520)); if (!go && mixv < .002) mixv = 0; if (go && mixv > .998) mixv = 1; zoom += (zoomTo - zoom) * k; if (o.spin && !o.reduced && !held) yawAdd += (o.spin * dt) / 1000;
    const m = mixv * mixv * (3 - 2 * mixv), fovA = 17, fovB = 42, d = frameAll(base.yaw + yawAdd + dyaw, Math.max(16, Math.min(88, base.pitch + dpitch)), fovA, aspect) / zoom; eyeA.copy(aimA).addScaledVector(dir, d);
    if (go) {
      // the camera rides the same road a little way behind, so it takes the corners too and never goes through a wall
      carP.copy(go.p); const r = 4.6 / Math.min(2.2, Math.max(.6, zoom)), g = go.g, L = lap.length; at(g - 4.4 / L, 0, v); const want = Math.atan2(carP.z - v.z, carP.x - v.x); if (!headed) { head = want; headed = true; } let dh = want - head; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); head += dh * (1 - Math.exp(-dt / 45));
      at(g + 3 / L, 0, v); const ah = Math.atan2(v.z - carP.z, v.x - carP.x), el = Math.max(5, Math.min(72, 11.5 + dpitch * .8)) * RAD, h = head + Math.PI + (dyaw + (site.style === "street" ? 3 : 7)) * RAD; eyeB.set(carP.x + Math.cos(h) * Math.cos(el) * r, carP.y + Math.sin(el) * r, carP.z + Math.sin(h) * Math.cos(el) * r); eyeB.y = Math.max(eyeB.y, p.ground(eyeB.x, eyeB.z) + .42);
      const on = 1.5 * Math.max(0, Math.cos(dyaw * RAD)) / Math.max(1, zoom); aimB.set(carP.x + (Math.cos(head) + Math.cos(ah)) * .5 * on, carP.y + .12 + on * .09, carP.z + (Math.sin(head) + Math.sin(ah)) * .5 * on);
    } else headed = false;
    if (go || mixv > 0) { eye.lerpVectors(eyeA, eyeB, m); aim.lerpVectors(aimA, aimB, m); } else { eye.copy(eyeA); aim.copy(aimA); }
    cam.position.copy(eye); cam.fov = THREE.MathUtils.lerp(fovA, fovB, m); cam.aspect = aspect; const far = eye.distanceTo(aim); cam.near = Math.max(.08, far * .06); cam.far = m > 0 ? Math.max(640, far + 160) : far + 160; cam.lookAt(aim); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    dome.visible = m > .01; dome.position.copy(eye); (dome.material as THREE.ShaderMaterial).uniforms.a.value = THREE.MathUtils.smoothstep(m, .25, .9); U.uFog.value.set(8, night > .5 ? 85 : 95, m * .92); U.uFocus.value.set(carP.x, carP.y + .12, carP.z, m > .6 ? (m - .6) / .4 : 0); for (const g of ghosts) g.visible = m < .5; ground.base.forEach((b) => (b.visible = m < .98));
    post.u.expo.value = mood.exposure; post.u.focus.value = far; post.u.lens.value = THREE.MathUtils.lerp(.55, .6, m); post.u.range.value = THREE.MathUtils.lerp(far * .42, far * 2.6, m); post.u.bloom.value = .02 + night * .07; post.u.vig.value = m * .2;
  };
  const woods = [...trees, ...stands.bare].filter((t) => t.userData.lod) as THREE.InstancedMesh[], box = new V3();
  const sortTrees = () => { for (const t of woods) { const l = t.userData.lod as { near: THREE.BufferGeometry; far: THREE.BufferGeometry; nearM?: THREE.Material; farM?: THREE.Material; box: THREE.Box3 }, on = mixv > .3 && l.box.clampPoint(cam.position, box).distanceTo(cam.position) < 7, g = on ? l.near : l.far; if (t.geometry === g) continue; t.geometry = g; if (l.nearM) t.material = on ? l.nearM : l.farM!; } };
  const frame = (dt: number) => {
    clock += dt / 1000; U.uTime.value = o.reduced ? 0 : clock; const list = place(dt); look(dt); sortTrees(); marks.tick?.(clock);
    pulse += dt; const on = flag === "G" ? 0 : .65 + .35 * Math.sin(pulse / 240); road.flagK.value += ((flag === "G" ? 0 : 1) - road.flagK.value) * (1 - Math.exp(-dt / 200)); road.flag.value.set("#ffffff").lerp(C.set(flag === "R" ? "#e0261c" : "#ffb400"), on).multiplyScalar(1 + on * (.5 + night));
    renderer.info.reset(); reflect(); post.render(scene, cam); arcs.update(dt, o.links?.() ?? [], where, THREE.MathUtils.lerp(.62, .25, mixv), mixv, clock, cam, vh, !!o.reduced); arcs.render(renderer, cam);
    const live = new Set<string>(); for (const c of list) { if (!c.label) continue; const w = where.get(c.key); if (!w) continue; live.add(c.key); let el = tags.get(c.key); if (!el) { el = document.createElement("div"); el.className = "pin"; el.innerHTML = "<b></b>"; o.labels.appendChild(el); tags.set(c.key, el); }
      const t = el.firstChild as HTMLElement; if (t.textContent !== c.label) t.textContent = c.label; const tn = c.tone ?? c.color; if (el.dataset.c !== tn) { el.dataset.c = tn; el.style.setProperty("--c", tn); el.style.setProperty("--ci", inkOn(tn)); } pos.copy(w.p); pos.y += THREE.MathUtils.lerp(.62, .36, mixv) * (c.size ?? 1); pos.project(cam); el.style.transform = `translate(${((pos.x * .5 + .5) * vw).toFixed(1)}px, ${((-pos.y * .5 + .5) * vh).toFixed(1)}px)`; el.style.opacity = pos.z > 1 ? "0" : c.dim ? ".55" : "1"; }
    for (const [k2, el] of tags) if (!live.has(k2)) { el.remove(); tags.delete(k2); }
  };
  const tick = (n: number) => { if (dead) return; raf = requestAnimationFrame(tick); const dt = Math.min(60, n - (last || n)); last = n; if (seen) frame(dt || 16); }; raf = requestAnimationFrame(tick); frame(16);
  if (import.meta.env.DEV) (window as any).__circuit = {
    frame, scene, cam, renderer, post, U, mood, place: p, statics, info: () => ({ ...renderer.info.render, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures }), people: stands.people,
    set: (q: { dyaw?: number; dpitch?: number; zoom?: number; chase?: string | null; mix?: number }) => { if (q.dyaw !== undefined) dyaw = q.dyaw; if (q.dpitch !== undefined) dpitch = q.dpitch; if (q.zoom !== undefined) zoom = zoomTo = q.zoom; if (q.chase !== undefined) { chase = q.chase; headed = false; } if (q.mix !== undefined) mixv = q.mix; },
  };
  return {
    mapped: !!found, follow(k) { chase = k; }, status(s) { flag = s; }, reset() { dyaw = dpitch = 0; zoomTo = 1; chase = null; },
    dispose() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); ev.abort(); scene.traverse((x) => { if ((x as THREE.InstancedMesh).isInstancedMesh) (x as THREE.InstancedMesh).dispose(); }); own.forEach((x) => x.dispose()); sun.dispose(); tags.forEach((e) => e.remove()); renderer.dispose(); },
  };
}
const mix3 = (a: number, b: number, t: number) => a + (b - a) * t;
