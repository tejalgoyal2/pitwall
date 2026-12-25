// A pit crew: twenty men, one draw call, plus the tools in their hands.
import * as THREE from "three";
import type { Compound } from "../../../shared/types";
import { tyreTexture, type Car } from "../car";
import { Figures, loadSkin, type Skin } from "./figures";
import { kitCanvas, kitFor, type Kit } from "./kits";
import * as R from "./roles";

let skinP: Promise<Skin> | null = null;
export const loadCrewSkin = () => (skinP ??= loadSkin("crew").catch((e) => { skinP = null; throw e; }));

/** One man: what he does, his size, and how far his timing strays from the plan. */
export interface Member { role: R.Role; size?: number; late?: number; still?: number }
export interface Crew {
  group: THREE.Group; figures: Figures; members: Member[];
  /** progress of the stop: 0 waiting for the car, 0..1 the stop as timed by pitStop(), up to 1.5 stepping clear */ at(p: number): void;
  /** Call every frame with seconds since the last one. Everyone breathes and shifts; a stop started with play() moves on. */ update(dt: number): void;
  /** Run the stop by itself, in milliseconds, then step clear. */ play(ms?: number): Promise<void>;
  readonly progress: number; readonly time: number; dispose(): void;
}

/** The full box: who stands where round a car at the origin pointing along +x. */
export function stopCrew(): Member[] {
  const out: Member[] = [];
  R.HUBS.forEach((h, i) => { out.push({ role: R.gunner(h, i % 2 === 1) }, { role: R.wheelOff(h) }, { role: R.wheelOn(h) }); });
  out.push({ role: R.jack("F") }, { role: R.jack("R") }, { role: R.steady(-1) }, { role: R.steady(1, -.06) }, { role: R.wing(-1) }, { role: R.wing(1) }, { role: R.chief() });
  return out;
}

export function makeFigures(skin: Skin, paint: HTMLCanvasElement, members: Member[], side: 1 | -1 = 1) {
  const map = new THREE.CanvasTexture(paint); map.colorSpace = THREE.SRGBColorSpace; map.flipY = false; map.anisotropy = 8;
  const f = new Figures(skin, members.length, map), group = new THREE.Group(); group.add(f.mesh); let time = 0, p = -.05, run: { ms: number; done: () => void } | null = null;
  const pose = () => { members.forEach((m, i) => { const seed = i * 2.39 + 1, q = p + (m.late ?? 0) * (p > 0 && p < 1 ? 1 : 0), s = side < 0 ? R.mirror(m.role(q, time)) : m.role(q, time), k = m.size ?? .965 + ((i * 7919) % 13) / 13 * .075; f.set(i, R.fit(R.alive(s.pose, time + seed * 7, seed, m.still ?? 1), k), R.place(s.spot, k)); }); };
  pose();
  const crew: Crew = {
    group, figures: f, members, get progress() { return p; }, get time() { return time; }, at(v) { run = null; p = v; pose(); },
    update(dt) { time += dt; if (run) { const was = p; p = Math.min(1.5, p + dt * 1000 / run.ms); if (was < 1 && p >= 1) run.done(); if (p >= 1.5) run = null; } pose(); },
    play(ms = 2350) { run?.done(); p = 0; return new Promise((done) => { run = { ms, done }; }); },
    dispose() { run?.done(); map.dispose(); f.dispose(); group.removeFromParent(); },
  };
  return crew;
}
export async function makeCrew(o: { team: string; members?: Member[]; kit?: Kit; size?: number; side?: 1 | -1 }) { const skin = await loadCrewSkin(); return makeFigures(skin, kitCanvas(skin, o.kit ?? kitFor(o.team), o.size), o.members ?? stopCrew(), o.side); }

/** pitStop() from room.ts with people doing it: the same phases, but the wheels go where hands take them. crew: a crew or a whole pit box.
 *  Afterwards the car wears the new set and the old one stays in the men's hands until clear() is called, or the next stop. */
export async function crewStop(car: Pick<Car, "group" | "body" | "wheels" | "setTyre" | "spec">, crew: { at(p: number): void }, c: Compound, play: (ms: number, f: (t: number) => void) => Promise<void>, ms = 2350) {
  const was = car.spec.tyre, mats: THREE.MeshStandardMaterial[] = [];
  const spare = car.wheels.map((w) => { const r = w.root.clone(true); r.traverse((q) => { const m = q as THREE.Mesh; if (m.isMesh && m.material === w.rubber) { const n = w.rubber.clone(); n.map = tyreTexture(c); n.onBeforeCompile = w.rubber.onBeforeCompile; n.customProgramCacheKey = w.rubber.customProgramCacheKey; mats.push(n); m.material = n; } }); car.group.add(r); return r; });
  const put = (p: number) => { const up = .085 * R.jackUp(p); crew.at(p); car.body.position.y = up; car.wheels.forEach((w, i) => { const h = R.HUBS[i], a = R.oldWheel(h, p), b = R.newWheel(h, p); w.root.position.set(a[0], a[1] + (p < .13 ? up : 0), a[2]); spare[i].position.set(b[0], b[1] + (p > .68 ? up : 0), b[2]); }); };
  put(0); await play(ms, put);
  car.setTyre(c); car.body.position.y = 0; car.wheels.forEach((w, i) => { w.root.position.copy(w.home); spare[i].position.set(...R.oldWheel(R.HUBS[i], 1)); }); mats.forEach((m) => { m.map = tyreTexture(was); m.needsUpdate = true; });
  return { clear() { mats.forEach((m) => m.dispose()); spare.forEach((r) => r.removeFromParent()); } };
}
