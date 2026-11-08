// A small garage: one or more cars parked in painted pit boxes on the page's
// paper, lit like a studio, slowly turning. Used by the Garage page, the race
// briefing and the multiplayer lobby (you and your friends side by side).
// Transparent canvas, shadows only, so it sits on the page like a print.
import * as THREE from "three";
import { OutlineEffect } from "three/examples/jsm/effects/OutlineEffect.js";
import { buildCar, carFonts, studioEnv, type CarSpec } from "./car";

export interface StageCar { spec: CarSpec; plate?: { title: string; sub?: string; color: string } }
export interface StageOptions {
  canvas: HTMLCanvasElement; overlay: HTMLElement;
  cars: StageCar[];
  view?: "three-quarter" | "side" | "front" | "top";
  spin?: boolean;          // slow turntable when idle
  ink?: boolean;           // thin ink outlines, to match the illustrated pages
  boxes?: boolean;         // painted pit-box floor markings with names
  reflect?: boolean;       // a glossy showroom floor (a mirrored car under a veil of the page colour)
}
export interface StageHandle { set(cars: StageCar[]): void; view(v: StageOptions["view"]): void; dispose(): void }

const sm = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const VIEWS = {
  "three-quarter": { yaw: 0.75, pitch: 0.32 },
  side: { yaw: Math.PI / 2, pitch: 0.08 },
  front: { yaw: 0.02, pitch: 0.12 },
  top: { yaw: Math.PI / 2, pitch: 1.45 },
} as const;

/** Floor markings for one pit box: an ink outline, corner ticks and the name painted at the front. */
function boxTexture(title: string, color: string) {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 1720;
  const g = c.getContext("2d")!;
  g.strokeStyle = "rgba(26,24,20,.75)";
  g.lineWidth = 6;
  g.strokeRect(10, 10, 492, 1700);
  g.fillStyle = color;
  g.fillRect(10, 10, 492, 22);
  g.fillStyle = "rgba(26,24,20,.75)";
  g.font = "800 92px 'Barlow Condensed', 'Arial Narrow', sans-serif";
  g.textAlign = "center"; g.textBaseline = "middle";
  g.save(); g.translate(256, 110); g.rotate(Math.PI); g.fillText(title.toUpperCase().slice(0, 10), 0, 0); g.restore();
  // tyre-change marks
  for (const y of [560, 1090]) for (const x of [70, 442]) { g.fillRect(x - 30, y - 3, 60, 6); g.fillRect(x - 3, y - 30, 6, 60); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export async function createStage(o: StageOptions): Promise<StageHandle> {
  await carFonts();
  const { canvas, overlay } = o;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.toneMappingExposure = 0.95;
  const effect = o.ink ? new OutlineEffect(renderer, { defaultThickness: 0.0028, defaultColor: [0.08, 0.075, 0.07], defaultAlpha: 0.9, defaultKeepAlive: true }) : null;

  const scene = new THREE.Scene();
  scene.environment = await studioEnv(renderer);
  scene.environmentIntensity = 1.0;
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x8a8274, 0.55);
  const key = new THREE.DirectionalLight(0xffffff, 2.0);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.radius = 6;
  key.shadow.bias = -0.0004;
  const rim = new THREE.DirectionalLight(0xfff4e6, 1.1);
  rim.position.set(-6, 4, -5);
  scene.add(hemi, key, key.target, rim);
  const catcher = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.ShadowMaterial({ color: 0x3b2f22, opacity: 0.26, depthWrite: false }));
  catcher.material.userData.outlineParameters = { visible: false };
  catcher.rotation.x = -Math.PI / 2; catcher.receiveShadow = true;
  scene.add(catcher);
  if (o.reflect) {
    // the veil is the page colour, so the floor is invisible except for what it reflects
    const bg = getComputedStyle(canvas.closest(".car-stage")?.parentElement ?? document.body).backgroundColor;
    const solid = bg && !bg.includes("rgba(0, 0, 0, 0)") ? bg : getComputedStyle(document.body).backgroundColor;
    const veil = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshBasicMaterial({ color: new THREE.Color(solid), transparent: true, opacity: 0.84, depthWrite: false }));
    veil.material.userData.outlineParameters = { visible: false };
    veil.rotation.x = -Math.PI / 2; veil.position.y = -0.001; veil.renderOrder = -2;
    scene.add(veil);
  }

  const root = new THREE.Group();
  scene.add(root);
  let parked: { g: THREE.Group; car: THREE.Group; plate?: HTMLElement; box?: THREE.Mesh }[] = [];
  let spread = 0;

  const set = (cars: StageCar[]) => {
    for (const p of parked) {
      root.remove(p.g);
      p.g.traverse((ob) => { const m = ob as THREE.Mesh; m.geometry?.dispose?.(); const mat = m.material as THREE.Material | THREE.Material[] | undefined; (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => { (x as any).map?.dispose?.(); x.dispose(); }); });
      p.plate?.remove();
    }
    const gap = 2.9;
    spread = (cars.length - 1) * gap;
    parked = cars.map((c, i) => {
      const g = new THREE.Group();
      const car = buildCar(c.spec);
      g.add(car);
      if (o.reflect) {
        const m = car.clone(true);
        m.scale.y = -1;
        m.traverse((x) => { x.castShadow = false; if (x.name === "contact") x.visible = false; });
        g.add(m);
      }
      g.position.z = -spread / 2 + i * gap;
      let box: THREE.Mesh | undefined;
      if (o.boxes && c.plate) {
        const mat = new THREE.MeshBasicMaterial({ map: boxTexture(c.plate.title, c.plate.color), transparent: true, depthWrite: false });
        mat.userData.outlineParameters = { visible: false };
        box = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 8.4), mat);
        box.rotation.x = -Math.PI / 2; box.rotation.z = -Math.PI / 2;
        box.position.set(0.55, 0.003, 0);
        box.renderOrder = -1;
        g.add(box);
      }
      root.add(g);
      let plate: HTMLElement | undefined;
      if (c.plate) {
        plate = document.createElement("div");
        plate.className = "stage-plate";
        plate.style.setProperty("--c", c.plate.color);
        plate.innerHTML = `<b></b>${c.plate.sub ? "<span></span>" : ""}`;
        (plate.querySelector("b") as HTMLElement).textContent = c.plate.title;
        if (c.plate.sub) (plate.querySelector("span") as HTMLElement).textContent = c.plate.sub;
        overlay.appendChild(plate);
      }
      return { g, car, plate, box };
    });
    fit();
  };

  // ---- camera: orbit around the middle of the cars; drag to turn, idle spin
  let yaw: number = VIEWS[o.view ?? "three-quarter"].yaw, pitch: number = VIEWS[o.view ?? "three-quarter"].pitch, dist = 9;
  let tYaw = yaw, tPitch = pitch;
  let lastInput = -1e9;
  const fit = () => {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    camera.aspect = w / h;
    // fit the group's bounding radius into the narrower field of view
    const rad = Math.hypot(3.2, 1.2 + spread / 2);
    const vfov = THREE.MathUtils.degToRad(camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
    dist = (rad / Math.sin(Math.min(vfov, hfov) / 2)) * (parked.length > 1 ? 0.8 : 0.66) * (camera.aspect < 1.2 ? 1.35 : 1);
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };
  const ro = new ResizeObserver(fit);
  ro.observe(canvas);

  let drag: { x: number; y: number; yaw: number; pitch: number } | null = null;
  const down = (e: PointerEvent) => { drag = { x: e.clientX, y: e.clientY, yaw: tYaw, pitch: tPitch }; canvas.setPointerCapture(e.pointerId); lastInput = performance.now(); };
  const move = (e: PointerEvent) => {
    if (!drag) return;
    tYaw = drag.yaw - (e.clientX - drag.x) * 0.008;
    tPitch = Math.max(0.03, Math.min(1.45, drag.pitch + (e.clientY - drag.y) * 0.005));
    lastInput = performance.now();
  };
  const up = () => { drag = null; lastInput = performance.now(); };
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.style.touchAction = "pan-y";

  let visible = true;
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
  io.observe(canvas);

  const v = new THREE.Vector3();
  let raf = 0, last = performance.now();
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (!visible || document.hidden) { last = now; return; }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    draw(dt);
  };
  const draw = (dt: number) => {
    if (o.spin !== false && !drag && performance.now() - lastInput > 2500) tYaw += dt * 0.18;
    yaw += (tYaw - yaw) * Math.min(1, dt * 8);
    pitch += (tPitch - pitch) * Math.min(1, dt * 8);
    const tgt = new THREE.Vector3(0.1, 0.45, 0);
    camera.position.set(tgt.x + Math.cos(pitch) * Math.cos(yaw) * dist, tgt.y + Math.sin(pitch) * dist, tgt.z + Math.cos(pitch) * Math.sin(yaw) * dist);
    camera.lookAt(tgt);
    key.position.set(4, 9, 3 + spread * 0.2);
    Object.assign(key.shadow.camera, { left: -5 - spread / 2, right: 5 + spread / 2, top: 6 + spread / 2, bottom: -6 - spread / 2, near: 1, far: 30 });
    key.shadow.camera.updateProjectionMatrix();
    // plates follow the cars
    const W = canvas.clientWidth, H = canvas.clientHeight;
    for (const p of parked) {
      if (!p.plate) continue;
      v.set(0, 1.55, 0).applyMatrix4(p.g.matrixWorld).project(camera);
      p.plate.style.transform = `translate3d(${(v.x * 0.5 + 0.5) * W}px, ${(-v.y * 0.5 + 0.5) * H}px, 0) translate(-50%, -100%)`;
      p.plate.style.opacity = String(sm(-1.2, -0.9, -Math.abs(v.x)));
    }
    if (effect) effect.render(scene, camera); else renderer.render(scene, camera);
  };

  set(o.cars);
  raf = requestAnimationFrame(frame);
  if (import.meta.env.DEV) {
    const shot = (y: number, p: number, d = 1) => { lastInput = performance.now() + 1e9; tYaw = yaw = y; tPitch = pitch = p; const k = dist; dist *= d; draw(0); dist = k; };
    // look: blow the stage up to the whole viewport for close inspection (hidden panes don't animate)
    const look = async (y: number, p: number, d = 1) => {
      const st = canvas.parentElement as HTMLElement;
      for (const [k, v] of Object.entries({ position: "fixed", left: "0", top: "0", height: "100vh", width: "100vw", "z-index": "9999", background: "#ECEAE4", opacity: "1", transition: "none" })) st.style.setProperty(k, v, "important");
      document.documentElement.style.overflow = "hidden";
      await new Promise((r) => setTimeout(r, 300));
      shot(y, p, d);
    };
    (window as any).__stage = { shot, look, scene };
  }

  return {
    set,
    view(vw) { const k = VIEWS[vw ?? "three-quarter"]; tYaw = k.yaw + Math.round((tYaw - k.yaw) / (Math.PI * 2)) * Math.PI * 2; tPitch = k.pitch; lastInput = performance.now() + 4000; },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect(); io.disconnect();
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
      set([]);
      scene.traverse((ob) => { const m = ob as THREE.Mesh; m.geometry?.dispose?.(); });
      renderer.dispose();
      overlay.innerHTML = "";
    },
  };
}
