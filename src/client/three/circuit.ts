// The circuit as a scale model. Every board is generated from that race's own
// GPS trace: the ribbon, kerbs where it bends hardest, a pit lane beside the
// line, stands, trees or desert or city blocks depending on where it is. The
// field drives on it in real order with real gaps.
import * as THREE from "three";
import { loadMini } from "./car";
import { inkOn } from "./livery";

export interface TrackCar { key: string; color: string; f: number; /** 0 on track, 1 in the pit lane */ lane: number; size?: number; label?: string; tone?: string; dim?: boolean }
export interface CircuitOptions { canvas: HTMLCanvasElement; labels: HTMLElement; track: [number, number][]; seed: number; country: string; wet?: boolean; interactive?: boolean; reduced?: boolean; cars: () => TrackCar[]; pitch?: number; spin?: number }
export interface Circuit { follow(key: string | null): void; status(s: "G" | "S" | "V" | "R"): void; reset(): void; dispose(): void }

const L = 100, WID = 2.7, UP = new THREE.Vector3(0, 1, 0);
const DESERT = /^(BRN|KSA|QAT|UAE)/, CITY = /^(MON|SGP|AZE)|Vegas|Miami|Jeddah/;
const LOOK = {
  park: { ground: "#b9c9ad", soft: "#cdd8bf", tree: ["#7f9b74", "#8fab80", "#6d8b69"], n: 300, blocks: 0 },
  desert: { ground: "#e3cfa6", soft: "#ecdcb9", tree: ["#a7a878", "#b7b284"], n: 60, blocks: 12 },
  city: { ground: "#cfd4d6", soft: "#dde1e2", tree: ["#8ba58a", "#9ab297"], n: 90, blocks: 90 },
};
const rng = (s: number) => () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

export async function createCircuit(o: CircuitOptions): Promise<Circuit> {
  const { canvas } = o, phone = matchMedia("(max-width: 760px)").matches, R = rng(o.seed);
  const biome = CITY.test(o.country) ? "city" : DESERT.test(o.country) ? "desert" : "park", look = LOOK[biome];
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, phone ? 1.5 : 2)); renderer.toneMapping = THREE.NeutralToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(28, 1, 1, 900);
  scene.add(new THREE.HemisphereLight("#eef6ff", look.ground, 1.55));
  const sun = new THREE.DirectionalLight("#fff3dc", 2.5); sun.position.set(-62, 88, -46); sun.castShadow = true; sun.shadow.mapSize.set(phone ? 1024 : 2048, phone ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -78, right: 78, top: 78, bottom: -78, near: 20, far: 220 }); sun.shadow.bias = -.0005; sun.shadow.normalBias = .12; sun.shadow.radius = 3; scene.add(sun);

  // ---- centre line, resampled evenly and rounded slightly
  const raw = o.track.map(([x, y]) => new THREE.Vector3((x / 1000 - .5) * L, 0, (y / 1000 - .5) * L));
  // the logged lap usually runs a little past the line; drop the overlap so the loop closes cleanly
  const t0 = raw[3].clone().sub(raw[0]).normalize(); while (raw.length > 60 && raw[0].clone().sub(raw[raw.length - 1]).dot(t0) < .5) raw.pop();
  for (let n = 0; n < 2; n++) { const c = raw.map((p) => p.clone()), m = raw.length; raw.forEach((p, i) => p.multiplyScalar(.5).addScaledVector(c[(i + 1) % m], .25).addScaledVector(c[(i - 1 + m) % m], .25)); }
  const box = new THREE.Box3().setFromPoints(raw), mid = box.getCenter(new THREE.Vector3()); raw.forEach((p) => p.sub(mid)); box.translate(mid.clone().negate());
  const curve = new THREE.CatmullRomCurve3(raw, true, "centripetal"); curve.arcLengthDivisions = 2400;
  const N = 900, P = curve.getSpacedPoints(N).slice(0, N);
  // the GPS trace starts at the line, but catmull spacing is not lap fraction exactly; both are by distance, so they agree
  const T = P.map((_, i) => P[(i + 1) % N].clone().sub(P[(i - 1 + N) % N]).normalize()), S = T.map((t) => new THREE.Vector3(-t.z, 0, t.x));
  const bend = T.map((_, i) => { const a = T[(i - 4 + N) % N], b = T[(i + 4) % N]; return Math.atan2(a.x * b.z - a.z * b.x, a.dot(b)); });
  const mat = (c: string, r = .95) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
  const own: { dispose(): void }[] = []; const keep = <X extends { dispose(): void }>(x: X) => (own.push(x), x);

  /** A strip between two sideways offsets, over a range of the lap. */
  const strip = (a: (i: number) => number, b: (i: number) => number, y: number, m: THREE.Material, i0 = 0, i1 = N, colors?: (i: number) => THREE.Color) => {
    const pos: number[] = [], idx: number[] = [], col: number[] = []; let v = 0;
    for (let k = i0; k < i1; k++) {
      const i = ((k % N) + N) % N, j = (i + 1) % N;
      for (const [q, off] of [[i, a(k)], [i, b(k)], [j, a(k + 1)], [j, b(k + 1)]] as const) pos.push(P[q].x + S[q].x * off, y, P[q].z + S[q].z * off);
      if (colors) { const c = colors(k); for (let n = 0; n < 4; n++) col.push(c.r, c.g, c.b); }
      if (a(k) < b(k)) idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); else idx.push(v, v + 2, v + 1, v + 1, v + 2, v + 3); v += 4;
    }
    const g = keep(new THREE.BufferGeometry()); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    if (colors) g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
    const nn = g.attributes.normal; for (let i = 0; i < nn.count; i++) nn.setXYZ(i, 0, 1, 0);
    const me = new THREE.Mesh(g, m); me.receiveShadow = true; scene.add(me); return me;
  };

  // ---- the board
  const pad = 11, bw = box.max.x - box.min.x + pad * 2, bh = box.max.z - box.min.z + pad * 2, r = 7, sh = new THREE.Shape();
  sh.moveTo(-bw / 2 + r, -bh / 2); sh.lineTo(bw / 2 - r, -bh / 2); sh.quadraticCurveTo(bw / 2, -bh / 2, bw / 2, -bh / 2 + r); sh.lineTo(bw / 2, bh / 2 - r); sh.quadraticCurveTo(bw / 2, bh / 2, bw / 2 - r, bh / 2); sh.lineTo(-bw / 2 + r, bh / 2); sh.quadraticCurveTo(-bw / 2, bh / 2, -bw / 2, bh / 2 - r); sh.lineTo(-bw / 2, -bh / 2 + r); sh.quadraticCurveTo(-bw / 2, -bh / 2, -bw / 2 + r, -bh / 2);
  const bg = keep(new THREE.ExtrudeGeometry(sh, { depth: 2.6, bevelEnabled: true, bevelSize: .5, bevelThickness: .5, bevelSegments: 4, curveSegments: 12 })); bg.rotateX(Math.PI / 2);
  const board = new THREE.Mesh(bg, [keep(mat(look.ground)), keep(mat("#f4f6f6", .8))]); board.position.y = -.52; board.receiveShadow = true; scene.add(board);
  const table = new THREE.Mesh(keep(new THREE.PlaneGeometry(420, 420)), keep(new THREE.ShadowMaterial({ opacity: .20 }))); table.rotation.x = -Math.PI / 2; table.position.y = -4; table.receiveShadow = true; scene.add(table);

  // ---- which side has room for the pit lane?
  const pitA = -Math.round(N * .05), pitB = Math.round(N * .045), near = (p: THREE.Vector3, skip0: number, skip1: number) => { let d = 1e9; for (let i = 0; i < N; i += 4) { const k = i > N / 2 ? i - N : i; if (k > skip0 && k < skip1) continue; d = Math.min(d, p.distanceToSquared(P[i])); } return Math.sqrt(d); };
  const room = (s: number) => { let d = 1e9; for (let k = pitA; k <= pitB; k += 6) { const i = (k + N) % N; d = Math.min(d, near(P[i].clone().addScaledVector(S[i], s * 7), pitA - 40, pitB + 40)); } return d; };
  const side = room(1) >= room(-1) ? 1 : -1, PIT = 4.3 * side;
  const lane = (k: number) => { const u = THREE.MathUtils.smoothstep(k, pitA, pitA + 16) * (1 - THREE.MathUtils.smoothstep(k, pitB - 16, pitB)); return u * PIT; };

  // ---- the ribbon
  const soft = keep(mat(look.soft)); strip(() => -WID * 1.35, () => WID * 1.35, .012, soft);
  const asphalt = keep(mat(o.wet ? "#2f353a" : "#454b50", o.wet ? .38 : .88)); strip((k) => lane(k) - .95, (k) => lane(k) + .95, .03, asphalt, pitA, pitB); strip(() => -WID / 2, () => WID / 2, .045, asphalt);
  const edge = keep(new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: .8 })); for (const s of [-1, 1]) strip(() => s * (WID / 2 - .10), () => s * (WID / 2 + .06), .058, edge);
  const kerbM = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8 })), red = new THREE.Color("#d8352a"), wht = new THREE.Color("#ffffff");
  for (let i = 0; i < N;) { if (Math.abs(bend[i]) < .16) { i++; continue; } let j = i; while (j < N && Math.abs(bend[j]) >= .16) j++; const s = Math.sign(bend[(i + j) >> 1]); if (j - i > 5) { strip(() => s * (WID / 2 + .05), () => s * (WID / 2 + .52), .07, kerbM, i, j, (k) => ((k >> 1) % 2 ? wht : red)); } i = j; }
  // chequered line
  const cg = document.createElement("canvas"); cg.width = 64; cg.height = 16; const cx = cg.getContext("2d")!; for (let a = 0; a < 8; a++) for (let b = 0; b < 2; b++) { cx.fillStyle = (a + b) % 2 ? "#111" : "#fff"; cx.fillRect(a * 8, b * 8, 8, 8); }
  const lt = keep(new THREE.CanvasTexture(cg)); lt.colorSpace = THREE.SRGBColorSpace; lt.magFilter = THREE.NearestFilter;
  const line = new THREE.Mesh(keep(new THREE.PlaneGeometry(WID, .7)), keep(new THREE.MeshStandardMaterial({ map: lt }))); line.rotation.set(-Math.PI / 2, 0, 0); const lg = new THREE.Group(); lg.add(line); lg.position.copy(P[0]).setY(.075); lg.rotation.y = Math.atan2(T[0].x, T[0].z); scene.add(lg);

  // ---- white architecture: gantry, pit building, stands, city blocks
  const clay = keep(mat("#fbfcfc", .85)), cube = keep(new THREE.BoxGeometry(1, 1, 1));
  const put = (p: THREE.Vector3, yaw: number, sx: number, sy: number, sz: number, y = 0, m: THREE.Material = clay) => { const b = new THREE.Mesh(cube, m); b.scale.set(sx, sy, sz); b.position.set(p.x, y + sy / 2, p.z); b.rotation.y = yaw; b.castShadow = b.receiveShadow = true; scene.add(b); };
  const yawAt = (i: number) => Math.atan2(-T[i].z, T[i].x);
  const taken: [THREE.Vector3, number][] = [];
  const off = (k: number, d: number) => { const i = ((k % N) + N) % N; return P[i].clone().addScaledVector(S[i], d); };
  put(off(4, WID / 2 + .5), yawAt(4), .22, 2.5, .22); put(off(4, -WID / 2 - .5), yawAt(4), .22, 2.5, .22); put(off(4, 0), yawAt(4), .30, .42, WID + 1.4, 2.3, keep(mat("#14181a", .6)));
  for (let k = -26; k <= 22; k += 6) { const p = off(k, PIT * 1.62); if (near(p, pitA - 30, pitB + 30) > 4) { put(p, yawAt(((k % N) + N) % N), 4.2, 1.35, 2.0); put(p, yawAt(((k % N) + N) % N), 4.2, .16, 2.5, 1.36); taken.push([p, 3.6]); } }
  const stand = (k: number, s: number) => { const i = ((k % N) + N) % N, y = yawAt(i); for (let q = 0; q < 3; q++) { const p = off(k, s * (WID / 2 + 2.3 + q * .75)); if (near(p, k - 16, k + 16) < 2.6) return; put(p, y, 5.0, .5 + q * .55, .74); taken.push([p, 3.2]); } };
  for (const k of [-24, -12, 0, 12, 24]) stand(k, -side);
  for (let c = 0; c < 7; c++) { const k = Math.floor(R() * N); if (k > 60 && k < N - 80 && Math.abs(bend[k]) < .06) stand(k, R() < .5 ? 1 : -1); }
  const free = (p: THREE.Vector3, d: number) => near(p, 1e9, -1e9) > d && taken.every(([q, rr]) => q.distanceTo(p) > rr);
  for (let i = 0, t = 0; i < look.blocks && t < 1500; t++) { const p = new THREE.Vector3((R() - .5) * (bw - 7), 0, (R() - .5) * (bh - 7)); if (!free(p, 5.4)) continue; const w = 1.8 + R() * 2.6, h = biome === "city" ? 1.2 + R() ** 2 * 7.5 : .8 + R() * 1.2; put(p, R() < .5 ? .2 : 1.77, w, h, 1.8 + R() * 2.6); taken.push([p, 3.1]); i++; }
  const tg = keep(new THREE.IcosahedronGeometry(1, 1)), tm = keep(new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true })), trees = new THREE.InstancedMesh(tg, tm, look.n), M = new THREE.Matrix4(), C = new THREE.Color(); let tn = 0;
  for (let t = 0; tn < look.n && t < 6000; t++) {
    const c = new THREE.Vector3((R() - .5) * (bw - 5), 0, (R() - .5) * (bh - 5)); if (!free(c, 4.4)) continue;
    const cl = 1 + Math.floor(R() * 5); for (let q = 0; q < cl && tn < look.n; q++) { const p = c.clone().add(new THREE.Vector3((R() - .5) * 3.2, 0, (R() - .5) * 3.2)); if (!free(p, 3.6) || Math.abs(p.x) > bw / 2 - 2 || Math.abs(p.z) > bh / 2 - 2) continue; const s = .55 + R() * .6; M.compose(p.setY(s * .72), new THREE.Quaternion().setFromAxisAngle(UP, R() * 6), new THREE.Vector3(s, s * (1 + R() * .4), s)); trees.setMatrixAt(tn, M); trees.setColorAt(tn, C.set(look.tree[Math.floor(R() * look.tree.length)])); tn++; }
  }
  trees.count = tn; trees.castShadow = trees.receiveShadow = true; scene.add(trees);

  // ---- the field
  const kit = await loadMini(), MAX = 34, parts: Record<string, THREE.InstancedMesh> = {};
  const pm: Record<string, THREE.MeshStandardMaterial> = { paint: new THREE.MeshStandardMaterial({ roughness: .38 }), flap: new THREE.MeshStandardMaterial({ roughness: .4 }), carbon: mat("#1d1f22", .6), rubber: mat("#121314", .8), helmet: mat("#ffffff", .4) };
  for (const k in kit) { const im = new THREE.InstancedMesh(kit[k], keep(pm[k] ?? pm.carbon), MAX); im.frustumCulled = false; im.castShadow = true; im.receiveShadow = true; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); if (k === "paint" || k === "flap") im.setColorAt(0, C.set("#fff")); scene.add(im); parts[k] = im; }
  const at = (f: number, d: number, pos: THREE.Vector3) => { const q = (((f % 1) + 1) % 1) * N, i = Math.floor(q) % N, j = (i + 1) % N, u = q - Math.floor(q); pos.lerpVectors(P[i], P[j], u); const sx = S[i].x + (S[j].x - S[i].x) * u, sz = S[i].z + (S[j].z - S[i].z) * u; pos.x += sx * d; pos.z += sz * d; return Math.atan2(-(T[i].z + (T[j].z - T[i].z) * u), T[i].x + (T[j].x - T[i].x) * u); };
  const tags = new Map<string, HTMLElement>(), where = new Map<string, THREE.Vector3>(), pos = new THREE.Vector3(), Q = new THREE.Quaternion(), SC = new THREE.Vector3();
  const hash = (s: string) => { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h); };

  // ---- camera
  const r0 = canvas.getBoundingClientRect(), base = { yaw: bh > bw * 1.1 && r0.width > r0.height ? 0 : 90, pitch: o.pitch ?? 50 }; let yaw = base.yaw, pitch = base.pitch, dyaw = 0, dpitch = 0, zoom = 1, zoomTo = 1, W = 1, H = 1, dead = false, raf = 0, last = 0, seen = true, chase: string | null = null, mix = 0;
  const target = new THREE.Vector3(), tgt = new THREE.Vector3(), eye = new THREE.Vector3();
  const size = () => { const b = canvas.getBoundingClientRect(); W = Math.max(1, b.width); H = Math.max(1, b.height); renderer.setSize(W, H, false); }; const ro = new ResizeObserver(size); ro.observe(canvas); size();
  const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; }); io.observe(canvas);
  const ev = new AbortController(), sig = { signal: ev.signal }; let held = false, px = 0, py = 0;
  if (o.interactive !== false) {
    canvas.style.touchAction = "pan-y"; canvas.style.cursor = "grab";
    canvas.addEventListener("pointerdown", (e) => { held = true; px = e.clientX; py = e.clientY; canvas.setPointerCapture(e.pointerId); }, sig);
    canvas.addEventListener("pointermove", (e) => { if (!held) return; dyaw += (e.clientX - px) * .28; dpitch = Math.max(-34, Math.min(38, dpitch + (e.clientY - py) * .16)); px = e.clientX; py = e.clientY; }, sig);
    const up = () => (held = false); canvas.addEventListener("pointerup", up, sig); canvas.addEventListener("pointercancel", up, sig);
    canvas.addEventListener("wheel", (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoomTo = Math.max(.8, Math.min(4, zoomTo * Math.exp(-e.deltaY * .01))); }, { ...sig, passive: false });
  }
  let flag = "G", pulse = 0;

  const frame = (dt: number) => {
    const list = o.cars(); let n = 0; where.clear();
    for (const c of list) {
      if (n >= MAX) break; const k = c.f > .5 ? (c.f - 1) * N : c.f * N, lat = ((hash(c.key) % 5) - 2) * .21;
      const y = at(c.f, c.lane > 0 ? lat * (1 - c.lane) + lane(k) * c.lane : lat, pos), s = .70 * (c.size ?? 1);
      where.set(c.key, pos.clone()); pos.y = .06; M.compose(pos, Q.setFromAxisAngle(UP, y), SC.setScalar(s)); for (const q in parts) parts[q].setMatrixAt(n, M);
      C.set(c.color); parts.paint?.setColorAt(n, C); parts.flap?.setColorAt(n, C); n++;
    }
    for (const q in parts) { parts[q].count = n; parts[q].instanceMatrix.needsUpdate = true; if (parts[q].instanceColor) parts[q].instanceColor!.needsUpdate = true; }
    // camera
    const k = 1 - Math.exp(-dt / 260), go = chase ? where.get(chase) : null; mix += ((go ? 1 : 0) - mix) * k * .55; if (go) tgt.copy(go); target.lerp(go ? tgt : tgt.set(0, 0, 0), k); zoom += (zoomTo - zoom) * k;
    if (o.spin && !o.reduced && !held) base.yaw += o.spin * dt / 1000;
    yaw = base.yaw + dyaw; pitch = Math.max(14, Math.min(88, base.pitch + dpitch - mix * 14));
    const aspect = W / H, need = Math.max((bh * .5 + 6) * (.62 + .38 * Math.sin(THREE.MathUtils.degToRad(pitch))), (Math.abs(Math.sin(THREE.MathUtils.degToRad(yaw))) * bw * .5 + Math.abs(Math.cos(THREE.MathUtils.degToRad(yaw))) * bh * .5 + 5) / aspect), full = need / Math.tan(THREE.MathUtils.degToRad(14)) * 1.02, d = THREE.MathUtils.lerp(full, Math.min(full, 62), mix) / zoom;
    const a = THREE.MathUtils.degToRad(yaw), b = THREE.MathUtils.degToRad(pitch); eye.set(Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b)).multiplyScalar(d).add(target); cam.position.copy(eye); cam.aspect = aspect; cam.lookAt(target.x, target.y - bh * .02 * (1 - mix), target.z); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    // flags: the edge lines carry them
    pulse += dt; const on = flag === "G" ? 0 : .65 + .35 * Math.sin(pulse / 240); edge.color.set("#ffffff").lerp(C.set(flag === "R" ? "#e0261c" : "#ffc400"), on);
    renderer.render(scene, cam);
    // labels
    const live = new Set<string>(); for (const c of list) { if (!c.label) continue; const w = where.get(c.key)!; live.add(c.key); let el = tags.get(c.key); if (!el) { el = document.createElement("div"); el.className = "pin"; el.innerHTML = "<b></b>"; o.labels.appendChild(el); tags.set(c.key, el); }
      const t = el.firstChild as HTMLElement; if (t.textContent !== c.label) t.textContent = c.label; const tn = c.tone ?? c.color; if (el.dataset.c !== tn) { el.dataset.c = tn; el.style.setProperty("--c", tn); el.style.setProperty("--ci", inkOn(tn)); } pos.copy(w).setY(1.1).project(cam); el.style.transform = `translate(${((pos.x * .5 + .5) * W).toFixed(1)}px, ${((-pos.y * .5 + .5) * H).toFixed(1)}px)`; el.style.opacity = c.dim ? ".55" : "1"; }
    for (const [k2, el] of tags) if (!live.has(k2)) { el.remove(); tags.delete(k2); }
  };
  const tick = (n: number) => { if (dead) return; raf = requestAnimationFrame(tick); const dt = Math.min(60, n - (last || n)); last = n; if (seen) frame(dt || 16); }; raf = requestAnimationFrame(tick); frame(16);
  if (import.meta.env.DEV) (window as any).__circuit = { frame, info: () => renderer.info.render };
  return {
    follow(k) { chase = k; }, status(s) { flag = s; }, reset() { dyaw = dpitch = 0; zoomTo = 1; chase = null; },
    dispose() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); ev.abort(); own.forEach((x) => x.dispose()); Object.values(parts).forEach((p) => p.dispose()); trees.dispose(); tags.forEach((e) => e.remove()); renderer.dispose(); },
  };
}
