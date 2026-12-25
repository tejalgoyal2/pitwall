// People and pit equipment for the 3D scenes. See docs/credits/people.md for where the bodies and clothes come from.
//
//   await loadCrew();                                        // optional: fetch ahead, about 900 KB
//   const box = await makePitBox({ team: "Ferrari", side });  // crew, engineers, booms, guns, jacks; car at the origin, nose on +x
//   rig.add(box.group);
//   each frame: box.update(dt);                              // seconds
//   await crewStop(car, box, "H", play, 2300);               // instead of pitStop(): wheels go where hands take them
//
//   const crowd = await fillStand(stand, { palette: "Monza", side }); scene.add(crowd.group); crowd.update(t);
//
// side is 1 with the garages on +z and -1 on -z. Places and poses are mirrored, lettering never is.
import * as THREE from "three";
import { crewStop, loadCrewSkin, makeCrew, makeFigures, stopCrew, type Crew, type Member } from "./people/crew";
import { fillStand, loadCrowd, makeCrowd, PALETTES, seatsOf, type Crowd, type CrowdOptions, type Palette, type Seat, type Stand } from "./people/crowd";
import { BOX, loadGear, makeEquipment, tyres, type Equipment, type EquipmentOptions, type Placed } from "./people/props";
import * as roles from "./people/roles";
import { loadStaff, makeStaff, MARSHAL_WEAR, outfitFor } from "./people/staff";

export { BOX, crewStop, fillStand, loadCrowd, loadStaff, makeCrew, makeCrowd, makeEquipment, makeFigures, makeStaff, MARSHAL_WEAR, outfitFor, PALETTES, roles, seatsOf, stopCrew, tyres };
export type { Crew, Crowd, CrowdOptions, Equipment, EquipmentOptions, Member, Palette, Placed, Seat, Stand };

/** Fetch everything a pit box needs. */
export const loadCrew = () => Promise.all([loadCrewSkin(), loadGear(), loadStaff()]).then(() => undefined);

/** Engineers and mechanics who watch from the garage door. */
export const watchers = (): Member[] => [{ role: roles.folded(-1.35, 4.65, .4, 0) }, { role: roles.reader(3.95, 4.25, 1, 0) }, { role: roles.hips(.98, 4.6, 0, 0) }, { role: roles.folded(-3.95, 4.55, -1.6, 0) }];

export interface PitBox {
  group: THREE.Group; crew: Crew; gear: Equipment; staff: Crew | null;
  /** 0..1 is the stop, below 0 they wait, up to 1.5 they step clear */ at(p: number): void; /** seconds since the last frame */ update(dt: number): void; /** run a stop on its own clock */ play(ms?: number): Promise<void>; dispose(): void;
}
/** A whole pit box round a car at the origin, nose on +x: crew, engineers, booms, hoses, guns, jacks, lights. */
export async function makePitBox(o: { team: string; side?: 1 | -1; /** pass the car so jacks and hands meet its nose and tail */ car?: Parameters<typeof roles.fitCar>[0]; staff?: boolean; items?: Placed[] }): Promise<PitBox> {
  if (o.car) roles.fitCar(o.car); const side = o.side ?? 1, [crew, gear, staff] = await Promise.all([makeCrew({ team: o.team, side }), makeEquipment({ team: o.team, side, items: o.items }), o.staff === false ? null : makeStaff({ team: o.team, side, members: watchers(), size: 1024 })]);
  const group = new THREE.Group(); group.add(crew.group, gear.group); if (staff) group.add(staff.group);
  const sync = () => { const p = crew.progress; gear.at(p, crew.time); gear.signal(p > .955 ? "green" : "red"); };
  sync(); return { group, crew, gear, staff, at(p) { crew.at(p); sync(); }, update(dt) { crew.update(dt); staff?.update(dt); sync(); }, play: (ms) => crew.play(ms), dispose() { crew.dispose(); gear.dispose(); staff?.dispose(); group.removeFromParent(); } };
}

/** A flag marshal with a real, moving flag. */
export async function makeMarshal(o: { x: number; z: number; /** what they look at */ tx?: number; tz?: number; flag?: "yellow" | "green" | "blue" | "red" | "chequered"; side?: 1 | -1; wave?: number }) {
  const role = roles.marshal(o.x, o.z, o.tx ?? 0, o.tz ?? 0, o.wave ?? 1), side = o.side ?? 1, man = await makeStaff({ team: "marshal", members: [{ role, size: 1 }], side, size: 1024 }), g = new THREE.PlaneGeometry(.86, .66, 14, 9).translate(.43, -.33, 0), base = (g.attributes.position.array as Float32Array).slice(), hue = { yellow: "#f0c400", green: "#159a48", blue: "#1f55c4", red: "#c4121c", chequered: "#ffffff" }[o.flag ?? "yellow"]; let map: THREE.Texture | null = null;
  if (o.flag === "chequered") { const c = document.createElement("canvas"); c.width = 64; c.height = 48; const k = c.getContext("2d")!; for (let y = 0; y < 6; y++) for (let x = 0; x < 8; x++) { k.fillStyle = (x + y) % 2 ? "#111" : "#eee"; k.fillRect(x * 8, y * 8, 8, 8); } map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.magFilter = THREE.NearestFilter; }
  const cloth = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: hue, map, side: THREE.DoubleSide, roughness: .8 })), pole = new THREE.Mesh(new THREE.CylinderGeometry(.011, .011, 1.25, 8).translate(0, .32, 0), new THREE.MeshStandardMaterial({ color: "#c9c4b8", roughness: .5 })), held = new THREE.Group(); cloth.position.y = .93; cloth.castShadow = pole.castShadow = true; held.add(cloth, pole); man.group.add(held);
  const m = new THREE.Matrix4(), x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3(); let t = 0;
  const hold = () => { const s0 = role(0, man.time), s = side < 0 ? roles.mirror(s0) : s0, h = side < 0 ? s.pose.L : s.pose.R; z.set(...h.palm).normalize(); x.set(...h.dir).normalize(); y.crossVectors(x, z).normalize(); if (y.y < 0) y.negate(); x.crossVectors(y, z).normalize(); m.makeBasis(x, y, z).setPosition(...h.at).premultiply(roles.place(s.spot)); held.matrixAutoUpdate = false; held.matrix.copy(m);
    const a = g.attributes.position.array as Float32Array, v = Math.cos(man.time * 4.2); for (let i = 0; i < a.length; i += 3) { const u = base[i] / .86, w = u * 7 - t * 9 + base[i + 1] * 2; a[i + 2] = Math.sin(w) * (.05 + .09 * u) * Math.min(1, u * 4) - v * .34 * u * u; a[i + 1] = base[i + 1] - u * u * .14 + Math.sin(w * .6) * .02 * u; } g.attributes.position.needsUpdate = true; g.computeVertexNormals(); };
  hold(); return { group: man.group, update(dt: number) { t += dt; man.update(dt); hold(); }, dispose() { g.dispose(); (cloth.material as THREE.Material).dispose(); pole.geometry.dispose(); (pole.material as THREE.Material).dispose(); map?.dispose(); man.dispose(); } };
}
