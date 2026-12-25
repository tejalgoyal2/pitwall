// Pit equipment in one draw call: every item is in one file, one material paints
// it, and whatever moves (guns, jacks, flap drivers) is a row in a short list of
// matrices. The hoses are the only thing rebuilt as the stop goes on.
import * as THREE from "three";
import { COMPOUND_COLOR, type Compound } from "../../../shared/types";
import { drawBrand, drawTeamSign, teamMark } from "../brands";
import { unpack } from "./figures";
import * as R from "./roles";

type Range = [v0: number, nv: number, i0: number, ni: number]; type Box = [number, number, number, number];
interface GearMeta { layout: [string, string, number, number][]; items: Record<string, Range>; lo: number[]; hi: number[]; sheet: Record<string, Box> }
export interface Gear { meta: GearMeta; A: Record<string, Int32Array> }
let gearP: Promise<Gear> | null = null;
export const loadGear = () => (gearP ??= unpack<GearMeta>("/models/people/gear.bin").catch((e) => { gearP = null; throw e; }));

export type Prop = "boom" | "link" | "arm" | "signal" | "board" | "chest" | "wheelF" | "wheelR" | "trolley" | "screens" | "fan" | "bottle" | "cart" | "air" | "limit" | "cone" | "stool" | "tablet";
/** what it is, x and z in metres (z away from the pit wall, towards the garage), its turn, its height, and the tyres' compound */
export type Placed = [prop: Prop, x: number, z: number, yaw?: number, y?: number, c?: Compound];

/** How each team paints its own kit: boom, boom end, hoses, tape on them, and who is written along the boom. */
interface Trim { boom: string; end: string; hose: string; tape: string; names: [string, string][] }
const HV = "#d9e021", T: Record<string, Trim> = {
  Ferrari: { boom: "#121214", end: "#121214", hose: "#141416", tape: HV, names: [["IBM", "#fff"], ["CEVA", "#fff"]] }, McLaren: { boom: "#14161f", end: "#e8690a", hose: "#141416", tape: HV, names: [["DP World", "#fff"], ["McLaren", "#ff8000"]] },
  Mercedes: { boom: "#0e0f11", end: "#0e0f11", hose: "#141416", tape: HV, names: [["Petronas", "#00a19b"], ["Einhell", "#fff"]] }, "Red Bull Racing": { boom: "#0d1631", end: "#f2b705", hose: "#141416", tape: "#d3202c", names: [["Oracle", "#fff"], ["Red Bull", ""]] },
  Audi: { boom: "#101113", end: "#101113", hose: "#141416", tape: HV, names: [["Audi", ""], ["Visit Qatar", "#fff"]] }, "Aston Martin": { boom: "#024a42", end: "#c4d600", hose: "#141416", tape: "#c4d600", names: [["Aston Martin", "#fff"], ["Aramco", "#fff"]] },
  "Racing Bulls": { boom: "#132a6b", end: "#e9ebee", hose: "#141416", tape: HV, names: [["Visa", "#fff"], ["Cash App", "#fff"]] }, Cadillac: { boom: "#dcdcd8", end: HV, hose: "#b9c21a", tape: "#141416", names: [["Cadillac wordmark", "#101113"], ["TWG AI", "#101113"]] },
  Williams: { boom: "#8fc3de", end: "#e86a24", hose: "#d95f1c", tape: "#141416", names: [["Atlassian", "#0c1938"], ["Gulf", ""]] }, "Haas F1 Team": { boom: "#121314", end: "#c80f22", hose: "#c2ae12", tape: "#141416", names: [["TGR", "#fff"], ["Haas", "#fff"]] }, Alpine: { boom: "#101d48", end: "#e57aab", hose: "#141416", tape: "#e57aab", names: [["BWT", "#fff"], ["Alpine wordmark", "#fff"]] },
};
T.Haas = T["Haas F1 Team"]; T["Red Bull"] = T["Red Bull Racing"]; T.RB = T["Racing Bulls"];

// ------------------------------------------------------------ the sheet everything printed comes from
const type = (g: CanvasRenderingContext2D, s: string, x: number, y: number, px: number, fill: string, w?: number, wide = true) => { g.fillStyle = fill; g.font = wide ? `400 ${px}px 'Special Gothic Expanded One', 'Arial Black', sans-serif` : `700 ${px}px 'Special Gothic', Arial, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(s, x, y, w); };
/** letters set round a circle, feet towards the middle */
function arc(g: CanvasRenderingContext2D, s: string, r: number, mid: number, px: number, gap = 1) { g.font = `italic 700 ${px}px 'Special Gothic', Arial, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; const w = [...s].map((c) => g.measureText(c).width + gap), all = w.reduce((a, b) => a + b, 0); let a = mid - all / 2 / r; [...s].forEach((c, i) => { a += w[i] / 2 / r; g.save(); g.rotate(a); g.translate(0, -r); g.fillText(c, 0, 0); g.restore(); a += w[i] / 2 / r; }); }
function tyre(g: CanvasRenderingContext2D, [x0, y0, x1]: Box, c: Compound) {
  const s = x1 - x0, col = COMPOUND_COLOR[c]; g.save(); g.beginPath(); g.rect(x0, y0, s, s); g.clip(); g.translate(x0 + s / 2, y0 + s / 2); g.scale(s / 256, s / 256); g.fillStyle = "#1b1b1c"; g.fillRect(-128, -128, 256, 256);
  g.strokeStyle = "#29292a"; g.lineWidth = 1; for (const r of [86, 90, 116, 119]) { g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); }
  g.fillStyle = col; for (const m of [0, Math.PI]) { arc(g, "P ZERO", 103, m, 21, 2); arc(g, "PIRELLI", 103, m + Math.PI / 2, 15, 1.5); }
  g.strokeStyle = col; g.lineWidth = 4.2; for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 - Math.PI / 4; g.beginPath(); g.arc(0, 0, 109, a - .20, a + .20); g.stroke(); g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 103, a - .20, a + .20); g.stroke(); g.lineWidth = 4.2; }
  g.restore();
}
const CODES = ["NOR", "VER", "LEC", "PIA", "RUS", "HAM", "ANT", "SAI", "ALB", "ALO", "HUL", "GAS"];
export function gearCanvas(at: Record<string, Box>, team: string, size = 2048) {
  const c = document.createElement("canvas"); c.width = c.height = size; const g = c.getContext("2d")!, t = T[team] ?? T.McLaren, m = teamMark(team), wall = m?.wall ?? "#17181a", ink = m?.ink ?? "#fff"; g.scale(size / 1024, size / 1024); g.fillStyle = "#fff"; g.fillRect(0, 0, 1024, 1024);
  const box = (n: string, fill: string) => { const [x0, y0, x1, y1] = at[n]; g.fillStyle = fill; g.fillRect(x0, y0, x1 - x0, y1 - y0); return [x0, y0, x1 - x0, y1 - y0] as Box; };
  { const [x, y, w, h] = box("boom", t.boom); t.names.forEach(([n, i], k) => drawBrand(g, n, x + w * (.04 + k * .5), y + h * .22, w * .42, h * .56, i ? { fg: i } : {})); }
  { const [x, y, w, h] = box("chest", wall); drawTeamSign(g, team, x + w * .12, y + h * .16, w * .76, h * .68); }
  { // timing
    const [x, y, w, h] = box("scr1", "#07090c"); g.fillStyle = "#12161c"; g.fillRect(x, y, w, 15); type(g, "LAP 27 / 53", x + w / 2, y + 8, 9, "#e8eaec"); CODES.forEach((n, i) => { const q = y + 22 + i * 11.2; g.fillStyle = i % 2 ? "#0b0e13" : "#0f1319"; g.fillRect(x + 4, q - 5, w - 8, 10.4); g.fillStyle = ["#ff8000", "#1e41ff", "#dc0000", "#ff8000", "#00a19b", "#dc0000", "#00a19b", "#64c4ff", "#64c4ff", "#00665e", "#f50537", "#ff87bc"][i]; g.fillRect(x + 20, q - 4, 2.5, 8.4); g.textAlign = "left"; g.font = "700 9px 'Special Gothic', Arial"; g.fillStyle = "#d9dde1"; g.fillText(String(i + 1), x + 8, q + .5); g.fillText(n, x + 28, q + .5); g.fillStyle = i === 0 ? "#b14fff" : i % 4 === 1 ? "#33d17a" : "#d6cf4a"; g.fillText(i ? `+${(i * 1.713 + .404).toFixed(3)}` : "1:21.294", x + 72, q + .5); g.fillStyle = "#9aa3ab"; g.fillText(`${(27.1 + (i * 7 % 5) * .13).toFixed(3)}`, x + 130, q + .5); g.fillText(`${(28.4 + (i * 3 % 7) * .11).toFixed(3)}`, x + 172, q + .5); g.fillStyle = COMPOUND_COLOR[i % 3 ? "M" : "H"]; g.beginPath(); g.arc(x + 226, q, 3.4, 0, 7); g.fill(); });
  }
  { // telemetry
    const [x, y, w, h] = box("scr2", "#06080b"); ["#e8eaec", "#33d17a", "#ff4b3a", "#4aa3ff"].forEach((k, i) => { const q = y + 8 + i * 37; g.strokeStyle = "#171c23"; g.lineWidth = 1; for (let j = 0; j < 9; j++) { g.beginPath(); g.moveTo(x + 8 + j * 30, q); g.lineTo(x + 8 + j * 30, q + 32); g.stroke(); } g.strokeStyle = k; g.lineWidth = 1.3; g.beginPath(); for (let j = 0; j <= 240; j++) { const u = j / 240 * 9, f = i === 0 ? .5 + .42 * Math.sin(u * 1.7 + Math.sin(u * 2.3)) : i === 1 ? (Math.sin(u * 2.1) > -.25 ? .95 : .06) : i === 2 ? Math.max(0, Math.sin(u * 2.1 + 2.6) - .55) * 2 : .5 + .34 * Math.sin(u * 3.1) * Math.sin(u * .7); g.lineTo(x + 8 + j, q + 31 - f * 29); } g.stroke(); });
  }
  { // strategy
    const [x, y, w, h] = box("scr3", "#07090c"); type(g, "PIT WINDOW", x + 46, y + 12, 9, "#e8eaec"); for (let i = 0; i < 9; i++) { const q = y + 26 + i * 14; let u = x + 34; g.textAlign = "left"; g.font = "700 9px 'Special Gothic', Arial"; g.fillStyle = "#c9ced3"; g.fillText(CODES[i], x + 8, q + 5); [.3 + (i * 5 % 4) * .06, .7 - (i * 5 % 4) * .06].forEach((f, k) => { g.fillStyle = COMPOUND_COLOR[(["M", "H", "S"] as Compound[])[(i + k) % 3]]; g.globalAlpha = .85; g.fillRect(u, q, f * 206 - 2, 8); g.globalAlpha = 1; u += f * 206; }); } g.strokeStyle = "#fff"; g.lineWidth = 1.2; g.beginPath(); g.moveTo(x + 142, y + 20); g.lineTo(x + 142, y + h - 6); g.stroke();
  }
  { // the limiter board: 80 in a red ring
    const [x, y, w] = box("limiter", "#f1f1ee"), cx = x + w / 2; g.fillStyle = "#c8102e"; g.beginPath(); g.arc(cx, y + 108, 96, 0, 7); g.fill(); g.fillStyle = "#f4f4f1"; g.beginPath(); g.arc(cx, y + 108, 74, 0, 7); g.fill(); type(g, "80", cx, y + 112, 76, "#101113", 128); type(g, "PIT LANE", cx, y + 230, 27, "#101113");
  }
  { const [x, y, w, h] = box("blanket", "#141415"); drawBrand(g, "Pirelli", x + w * .06, y + h * .24, w * .40, h * .52, { fg: "#f3c400" }); drawBrand(g, "P Zero", x + w * .56, y + h * .24, w * .38, h * .52, { fg: "#fff" }); g.fillStyle = "#c8102e"; g.fillRect(x, y + 4, w, 5); g.fillRect(x, y + h - 9, w, 5); }
  { // arrows point down at the box line
    const [x, y, w, h] = box("arrow", HV); g.fillStyle = "#101113"; for (let i = 0; i < 4; i++) { const q = y + 8 + i * 64; g.beginPath(); g.moveTo(x + 14, q); g.lineTo(x + w / 2, q + 62); g.lineTo(x + w - 14, q); g.lineTo(x + w - 14, q + 30); g.lineTo(x + w / 2, q + 92); g.lineTo(x + 14, q + 30); g.fill(); } g.fillStyle = "#fff"; g.fillRect(x, y + h - 2, 0, 0);
  }
  { const [x, y, w, h] = box("ext", "#b3121b"); g.fillStyle = "#f2f1ec"; g.fillRect(x + 12, y + 10, w - 24, h - 20); type(g, "FIRE", x + w / 2, y + 28, 19, "#b3121b", w - 34); type(g, "EXTINGUISHER", x + w / 2, y + 46, 11, "#b3121b", w - 34); g.fillStyle = "#17181a"; for (let i = 0; i < 4; i++) g.fillRect(x + 22, y + 60 + i * 9, i === 3 ? 44 : w - 44, 3); g.fillStyle = "#1d57a5"; g.fillRect(x + 22, y + 98, w - 44, 10); }
  { const [x, y, w, h] = box("gun", "#a8111b"); type(g, "HURRICANE 2.0", x + w / 2, y + h / 2 + 1, 25, "#fff", w - 22); }
  { const [x, y, w, h] = box("bottle", "#f0efea"); g.fillStyle = "#2f8f4e"; g.beginPath(); g.moveTo(x + w / 2, y + 5); g.lineTo(x + w / 2 + 25, y + 30); g.lineTo(x + w / 2, y + 55); g.lineTo(x + w / 2 - 25, y + 30); g.fill(); type(g, "N2", x + w / 2, y + 31, 15, "#fff"); }
  { const [x, y, w, h] = box("rack", "#d9101e"); drawBrand(g, "Pirelli", x + 14, y + 10, w - 28, h - 20, { fg: "#ffde00" }); }
  { const [x, y, w, h] = box("jack", wall); drawTeamSign(g, team, x + 14, y + 8, w - 28, h - 16, { strip: true, fg: ink }); }
  { const [x, y, w, h] = box("dhl", "#ffcc00"); drawBrand(g, "DHL", x + 14, y + 10, w - 28, h - 20); }
  for (const k of ["S", "M", "H", "I", "W"] as Compound[]) tyre(g, at["tyre" + k], k);
  return { canvas: c, wall, trim: t };
}

// ------------------------------------------------------------ building
/** The parts of a stop that move. Each is a matrix in the shader; 0 stays still. */
const PARTS = 12;
const HEAD = `attribute float aPart; attribute vec4 aStuff; uniform mat4 uPart[${PARTS}]; varying vec4 vStuff; varying float vAo;`;
export interface Lamps { red: number; green: number; screens: number }

/** What stands round the car by default. Garage on +z. */
export const BOX: Placed[] = [
  ["boom", 2.35, 4.35], ["boom", -2.35, 4.35], ["link", 0, -3.0, 0, 2.86], ["arm", 2.35, .95, 0, 2.86], ["signal", 4.9, .95, 0, 1.72], ["board", 2.35, 2.95, Math.PI / 2, 2.08], ["board", -2.35, 2.95, Math.PI / 2, 2.08],
  ["air", 3.35, 4.75, 0], ["air", -3.35, 4.75, 0], ["chest", -.05, 5.35, 0], ["screens", -5.0, 5.05, -.25], ["trolley", 5.1, 5.2, .06], ["fan", 1.65, 5.35, .5], ["cart", -1.75, 5.1, .4], ["bottle", 2.35, 4.95, 0], ["cone", 6.2, -2.4], ["cone", -5.6, -2.4],
];
/** a stack or a row of wheels as they wait for a stop; laid flat or stood up */
export function tyres(x: number, z: number, c: Compound, o: { rear?: boolean; flat?: number; yaw?: number } = {}): Placed[] { const n = o.flat ?? 1, w = o.rear ? .385 : .305; return Array.from({ length: n }, (_, i) => [o.rear ? "wheelR" : "wheelF", x, z, (o.yaw ?? 0) + (o.flat ? i * .9 : 0), o.flat ? w * (i + .5) : -.36, c] as Placed); }

export interface EquipmentOptions { team: string; /** 1 garages on +z, -1 on -z */ side?: 1 | -1; items?: Placed[]; compound?: Compound; /** guns, hoses, jacks and flap drivers for a stop */ tools?: boolean; size?: number }
export interface Equipment { group: THREE.Group; mesh: THREE.Mesh; /** where the tools are at this point of the stop, as Crew.at */ at(p: number, t?: number): void; lamps: Lamps; signal(s: "red" | "green" | "off"): void; dispose(): void }

export function buildEquipment(gear: Gear, o: EquipmentOptions): Equipment {
  const { meta, A } = gear, side = o.side ?? 1, { canvas, wall, trim } = gearCanvas(meta.sheet, o.team, o.size), group = new THREE.Group();
  const lin = (h: string) => new THREE.Color(h), tint = [null, lin(wall), lin(trim.boom), lin(trim.end)], list: { item: string; m: THREE.Matrix4; part: number; c: Compound }[] = [], I = new THREE.Matrix4();
  for (const [item, x, z, yaw = 0, y = 0, c = o.compound ?? "H"] of o.items ?? BOX) {
    // -y on a wheel means "stood up": its axle lies along z and it rests on the ground
    const m = new THREE.Matrix4(), wheel = item === "wheelF" || item === "wheelR", turn = side > 0 ? yaw : Math.PI - yaw; if (wheel && y >= 0) m.makeRotationX(-Math.PI / 2).premultiply(new THREE.Matrix4().makeRotationY(turn)); else m.makeRotationY(wheel || item !== "arm" && item !== "signal" && item !== "link" ? turn : 0);
    list.push({ item, m: m.setPosition(x, wheel ? Math.abs(y) : y, z * side), part: 0, c });
  }
  if (o.tools !== false) { for (let i = 0; i < 4; i++) list.push({ item: "gun", m: I, part: 1 + i, c: "H" }); list.push({ item: "jackF", m: I, part: 5, c: "H" }, { item: "jackR", m: I, part: 6, c: "H" }, { item: "driver", m: I, part: 7, c: "H" }, { item: "driver", m: I, part: 8, c: "H" }); }
  let nv = 0, ni = 0; for (const q of list) { nv += meta.items[q.item][1]; ni += meta.items[q.item][3]; }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), C = new Float32Array(nv * 3), U = new Float32Array(nv * 2), S = new Uint8Array(nv * 4), Q = new Uint8Array(nv * 2), X = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni), v = new THREE.Vector3(), col = new THREE.Color(), nm = new THREE.Matrix3(); let a = 0, b = 0;
  for (const { item, m, part, c } of list) {
    const [v0, n, i0, k] = meta.items[item], T0 = meta.sheet.tyreS, T1 = meta.sheet["tyre" + (c === "U" ? "H" : c)]; nm.getNormalMatrix(m);
    for (let i = 0; i < n; i++) {
      const s = v0 + i, d = a + i, slot = A.s[s]; for (let j = 0; j < 3; j++) v.setComponent(j, meta.lo[j] + A.p[s * 3 + j] / 65535 * (meta.hi[j] - meta.lo[j])); v.applyMatrix4(m).toArray(P, d * 3); v.set(A.n[s * 3], A.n[s * 3 + 1], A.n[s * 3 + 2]).applyMatrix3(nm).normalize().toArray(N, d * 3);
      col.setRGB(A.c[s * 3] / 255, A.c[s * 3 + 1] / 255, A.c[s * 3 + 2] / 255, THREE.SRGBColorSpace); // printed faces bring their own background
      if (tint[slot] && A.u[s * 2] > 15350 && A.u[s * 2 + 1] > 15350) col.multiply(tint[slot]!); col.toArray(C, d * 3);
      let u = A.u[s * 2] / 16383, w = A.u[s * 2 + 1] / 16383; if (slot === 9) { u = (T1[0] + (u * 1024 - T0[0]) * (T1[2] - T1[0]) / 256) / 1024; w = (T1[1] + (w * 1024 - T0[1]) * (T1[3] - T1[1]) / 256) / 1024; } U[d * 2] = u; U[d * 2 + 1] = w;
      S[d * 4] = A.r[s]; S[d * 4 + 1] = A.m[s]; S[d * 4 + 2] = A.l[s]; S[d * 4 + 3] = A.o[s]; Q[d * 2] = part;
    }
    for (let i = 0; i < k; i++) X[b + i] = A.i[i0 + i] + a; a += n; b += k;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(P, 3)); g.setAttribute("normal", new THREE.BufferAttribute(N, 3)); g.setAttribute("color", new THREE.BufferAttribute(C, 3)); g.setAttribute("uv", new THREE.BufferAttribute(U, 2)); g.setAttribute("aStuff", new THREE.BufferAttribute(S, 4)); g.setAttribute("aPart", new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(Q, 2), 1, 0)); g.setIndex(new THREE.BufferAttribute(X, 1));
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.flipY = false; map.anisotropy = 8;
  const parts = Array.from({ length: PARTS }, () => new THREE.Matrix4()), lamps: Lamps = { red: 0, green: 0, screens: 1 }, uni = { uPart: { value: parts }, uLamp: { value: new THREE.Vector4(0, 1, 0, 0) } };
  const move = (s: { vertexShader: string; uniforms: any }) => { Object.assign(s.uniforms, uni); s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\n" + HEAD).replace("#include <begin_vertex>", "vec3 transformed = (uPart[int(aPart + .5)] * vec4(position, 1.)).xyz;"); };
  const mat = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 1 }); mat.onBeforeCompile = (s) => {
    move(s); s.vertexShader = s.vertexShader.replace("#include <beginnormal_vertex>", "vec3 objectNormal = mat3(uPart[int(aPart + .5)]) * normal; vStuff = aStuff / 255.; vStuff.z = aStuff.z;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec4 vStuff; uniform vec4 uLamp;").replace("#include <roughnessmap_fragment>", "float roughnessFactor = vStuff.x;").replace("#include <metalnessmap_fragment>", "float metalnessFactor = vStuff.y;")
      .replace("#include <emissivemap_fragment>", "{ float l = vStuff.z; float k = l < .5 ? 0. : l < 1.5 ? uLamp.y : l < 2.5 ? uLamp.z : uLamp.w; totalEmissiveRadiance = diffuseColor.rgb * k; if (l > 1.5) diffuseColor.rgb *= .25; }")
      .replace("#include <aomap_fragment>", "float ao = vStuff.w; reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= mix(ao * ao, 1., .25 * ao); reflectedLight.directDiffuse *= mix(.55, 1., ao); reflectedLight.directSpecular *= ao;");
  }; mat.customProgramCacheKey = () => "gear";
  const mesh = new THREE.Mesh(g, mat); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); depth.onBeforeCompile = move; depth.customProgramCacheKey = () => "gear-depth"; mesh.customDepthMaterial = depth; group.add(mesh);

  // hoses: from the reel on the boom, down behind the man and up into the grip of his gun
  const SEG = 46, RING = 6, HR = .0125, tools = o.tools !== false, hg = new THREE.BufferGeometry(), hp = new Float32Array(tools ? 4 * (SEG + 1) * RING * 3 : 0), hn = new Float32Array(hp.length), hc = new Float32Array(hp.length); let hose: THREE.Mesh | null = null;
  if (tools) {
    const ix: number[] = [], base = lin(trim.hose), tape = lin(trim.tape); for (let h = 0; h < 4; h++) for (let i = 0; i <= SEG; i++) for (let r = 0; r < RING; r++) { const k = (h * (SEG + 1) + i) * RING, d = (k + r) * 3; hc[d] = i / SEG; if (i < SEG) { const n = (r + 1) % RING; ix.push(k + r, k + n, k + RING + n, k + r, k + RING + n, k + RING + r); } }
    hg.setAttribute("position", new THREE.BufferAttribute(hp, 3).setUsage(THREE.DynamicDrawUsage)); hg.setAttribute("normal", new THREE.BufferAttribute(hn, 3).setUsage(THREE.DynamicDrawUsage)); hg.setAttribute("color", new THREE.BufferAttribute(hc, 3)); hg.setIndex(ix);
    const hm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .62 }); hm.onBeforeCompile = (s) => { s.uniforms.uBase = { value: base }; s.uniforms.uTape = { value: tape }; s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec3 uBase, uTape;").replace("#include <color_fragment>", "diffuseColor.rgb = mix(uBase, uTape, step(.86, fract(vColor.r * 7.5)));"); }; hm.customProgramCacheKey = () => "hose";
    hose = new THREE.Mesh(hg, hm); hose.castShadow = hose.receiveShadow = true; hose.frustumCulled = false; group.add(hose);
  }
  const A0 = new THREE.Vector3(), B0 = new THREE.Vector3(), c1 = new THREE.Vector3(), c2 = new THREE.Vector3(), p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), d = new THREE.Vector3(), e = new THREE.Vector3(), f = new THREE.Vector3();
  const at = (p: number, t = 0) => {
    if (!tools) return;
    R.HUBS.forEach((h, i) => {
      const b = R.gunBack(h, p), up = .03 * (b / .40) + (R.gunRuns(h, p) ? .0022 * Math.sin(t * 210) : 0), q = parts[1 + i]; q.makeRotationY(h.s > 0 ? 0 : Math.PI).setPosition(h.x + (h.front ? .02 : -.02), h.y + up, h.z + h.s * (R.NUT + b));
      B0.set(0, -.19, .378).applyMatrix4(q); A0.set(h.front ? 2.35 : -2.35, 2.61, h.s * (h.s === side ? 1.93 : 1.43)); const out = h.front ? .34 : -.34;
      c1.set(A0.x + out * .3, -.55, A0.z + h.s * .30); c2.set(B0.x + out * 1.7, -.42, B0.z + h.s * .85); const base = i * (SEG + 1) * RING;
      const pt = (u: number, o3: THREE.Vector3) => { const w = 1 - u; o3.set(0, 0, 0).addScaledVector(A0, w * w * w).addScaledVector(c1, 3 * w * w * u).addScaledVector(c2, 3 * w * u * u).addScaledVector(B0, u * u * u); o3.y = o3.y < .10 ? .0135 + .0865 * Math.exp((o3.y - .10) / .0865) : o3.y; return o3; };
      for (let s = 0; s <= SEG; s++) { pt(s / SEG, p0); pt(Math.min(1, s / SEG + .01), p1); d.copy(p1).sub(p0); if (s === SEG) d.set(0, .97, -.24 * h.s); d.normalize(); e.set(0, 0, 1).cross(d); if (e.lengthSq() < .01) e.set(1, 0, 0).cross(d); e.normalize(); f.copy(d).cross(e); for (let r = 0; r < RING; r++) { const w = r / RING * 2 * Math.PI, k = (base + s * RING + r) * 3, cx = Math.cos(w), sx = Math.sin(w); for (let j = 0; j < 3; j++) { const n = e.getComponent(j) * cx + f.getComponent(j) * sx; hn[k + j] = n; hp[k + j] = p0.getComponent(j) + n * HR; } } }
    });
    hg.attributes.position.needsUpdate = hg.attributes.normal.needsUpdate = true; const a2 = R.jackAngle(p); parts[5].makeRotationZ(a2).setPosition(R.JACK.F.x, R.JACK.F.y, 0); parts[6].makeRotationY(Math.PI).multiply(new THREE.Matrix4().makeRotationZ(a2)).setPosition(R.JACK.R.x, R.JACK.R.y, 0);
    for (const k of [0, 1]) { const w = R.flap(k ? 1 : -1, p, t); parts[7 + k].makeRotationY(w.turn).setPosition(...w.at); }
  };
  const eq: Equipment = { group, mesh, at, lamps, signal(s) { uni.uLamp.value.z = lamps.red = s === "red" ? 7 : 0; uni.uLamp.value.w = lamps.green = s === "green" ? 6 : 0; }, dispose() { map.dispose(); g.dispose(); mat.dispose(); depth.dispose(); hg.dispose(); (hose?.material as THREE.Material | undefined)?.dispose(); group.removeFromParent(); } };
  mesh.onBeforeRender = () => { uni.uLamp.value.y = lamps.screens; }; eq.signal("red"); at(-1); return eq;
}
/** Booms, hoses, guns, jacks and what stands around them, dressed for a team. */
export async function makeEquipment(o: EquipmentOptions) { return buildEquipment(await loadGear(), o); }
