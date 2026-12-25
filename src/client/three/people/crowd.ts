// A grandstand full of people for two draw calls. Each spectator is a card that
// turns to the camera and picks the drawing that matches the side you see: eight
// people, three states, four sides. The sheets hold direction and region instead
// of colour, so every place dresses its own crowd and its own sun lights it.
import * as THREE from "three";
import { drawBrand } from "../brands";

type T3 = [number, number, number];
export interface Seat { p: T3; /** radians, 0 looks along +z */ yaw: number; /** 0 sits, 1 stands; a mix if left out */ up?: number }
/** as in the set layouts: rows climb away from the track, z on the pit side's terms */
export interface Stand { x0: number; x1: number; z: number; y: number; rows: number; run: number; rise: number }
type Mix = [color: string, share: number][];
export interface Palette { tops: Mix; bottoms: Mix; hats: Mix; skin: Mix; /** share of people already on their feet */ up: number; flags: string[]; banners: string[] }

const SKIN: Mix = [["#e3b897", 4], ["#d3a07c", 4], ["#c08a63", 3], ["#9a6a48", 1.5], ["#6e4830", 1], ["#4c3122", .7]], WARM: Mix = [["#c89a74", 3], ["#b08057", 4], ["#96683f", 3], ["#6f4a30", 2], ["#4c3122", 1.2], ["#dcb08e", 2]];
const LEGS: Mix = [["#2b3648", 4], ["#20242b", 3], ["#8d8168", 2], ["#4e5866", 2], ["#b9b2a3", 1], ["#3b3a35", 1.5]], HEADS: Mix = [["#241a14", 4], ["#3a291c", 3], ["#5d4229", 1.5], ["#8b7a68", 1], ["#d8d6d0", 1], ["#17181b", 2]];
const MIXED: Mix = [["#d9d7d1", 5], ["#1f2126", 5], ["#26334d", 4], ["#6f747a", 3], ["#7e1f23", 2], ["#8b9aa8", 2], ["#4b5340", 1.5], ["#b8a98c", 2], ["#c9641c", 1.6], ["#1f5f56", 1], ["#3d5c86", 2], ["#a83436", 1.5]];
export const PALETTES: Record<string, Palette> = {
  Monza: { tops: [["#8a1a1f", 8], ["#9e2226", 7], ["#6e1418", 6], ["#a93a38", 4], ["#7d2a2a", 3], ["#d6d2c9", 4.5], ["#1f2024", 4], ["#c9a637", 1.1], ["#2c3a55", 2], ["#7b7f84", 1.6], ["#a9a08e", 1]], bottoms: LEGS, hats: [["#93191f", 5], ["#741216", 3], ["#241a14", 5], ["#3f2c1c", 2], ["#d3cfc6", 1.4], ["#18191c", 2.4]], skin: SKIN, up: .42, flags: ["Ferrari", "Italy", "Ferrari", "SF"], banners: ["FORZA FERRARI", "TIFOSI", "CARLO N°16", "LEWIS 44", "GRAZIE RAGAZZI"] },
  Baku: { tops: MIXED, bottoms: LEGS, hats: HEADS, skin: SKIN, up: .22, flags: ["Azerbaijan", "Azerbaijan", "McLaren", "Ferrari"], banners: ["BAKU LOVES F1", "SALAM F1"] },
  Qatar: { tops: [["#e8e6e0", 12], ["#17181b", 3], ["#d9d7d1", 3], ["#6d1230", 2], ["#26334d", 2.5], ["#7a7e83", 2], ["#c9641c", 1.4], ["#9c0b13", 1.2], ["#b8a98c", 1.5]], bottoms: [["#e2e0da", 6], ["#20242b", 3], ["#2b3648", 3], ["#8d8168", 2]], hats: [["#e6e4de", 5], ["#201813", 5], ["#6d1230", 1.2], ["#c02028", 1]], skin: WARM, up: .18, flags: ["Qatar", "Qatar", "McLaren", "Ferrari"], banners: [] },
  Zandvoort: { tops: [["#cf6416", 14], ["#d97a2a", 8], ["#b4520f", 6], ["#1d2a4c", 2], ["#e2dfd8", 1.5]], bottoms: LEGS, hats: [["#cf6618", 7], ["#b8530f", 3], ["#5d4229", 3], ["#d9c08e", 1]], skin: SKIN, up: .55, flags: ["Netherlands", "Orange", "Netherlands"], banners: ["GO MAX", "ORANGE ARMY", "MAX 3"] },
  Silverstone: { tops: [...MIXED, ["#e8740f", 5], ["#0f7f78", 2], ["#9c0b13", 2]], bottoms: LEGS, hats: [...HEADS, ["#e8740f", 3]], skin: SKIN, up: .3, flags: ["UK", "McLaren", "UK"], banners: ["COME ON LANDO", "GO GEORGE"] },
  mixed: { tops: MIXED, bottoms: LEGS, hats: HEADS, skin: SKIN, up: .28, flags: ["Ferrari", "McLaren", "UK", "Italy", "Netherlands"], banners: [] },
};
PALETTES.Lusail = PALETTES.Qatar; PALETTES.neutral = PALETTES.mixed;

const random = (seed: number) => { let s = (seed * 2654435761) >>> 0 || 1; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const picker = (m: Mix) => { const all = m.reduce((a, b) => a + b[1], 0); return (r: number) => { let k = r * all; for (const [c, w] of m) if ((k -= w) <= 0) return c; return m[0][0]; }; };

/** Everyone in a stand, on its steps and out of its gangways. side: 1 if the pits are on the driver's right, as in the layouts. */
export function seatsOf(s: Stand, o: { side?: number; fill?: number; seed?: number; pitch?: number } = {}): Seat[] {
  const side = o.side ?? 1, R = random((o.seed ?? 1) + Math.round(s.x0)), out: Seat[] = [], away = Math.sign(s.z) || -1, gap = o.pitch ?? .54, fill = o.fill ?? .94, n = Math.floor((s.x1 - s.x0 - .6) / gap);
  for (let r = 0; r < s.rows; r++) { let hole = 0; for (let i = 0; i < n; i++) { const x = s.x0 + .5 + i * gap; let g = false; for (let k = s.x0 + 9; k < s.x1 - 4; k += 14) if (x > k - .75 && x < k + .85) g = true; if (g) continue; if (hole > 0) { hole--; continue; } if (R() > fill) { hole = R() < .4 ? 1 + Math.floor(R() * 2) : 0; continue; }
    out.push({ p: [x + (R() - .5) * .14, s.y + r * s.rise, (s.z + away * (r + .55 + (R() - .5) * .2) * s.run) * side], yaw: away * side < 0 ? 0 : Math.PI }); } }
  return out;
}

// ------------------------------------------------------------ flags and bedsheets
const FW = 256, FH = 160;
function flagSheet(names: string[], banners: string[]) {
  const n = names.length + banners.length, c = document.createElement("canvas"); c.width = 1024; c.height = Math.max(1, Math.ceil(names.length / 4)) * FH + Math.ceil(banners.length / 2) * 80; const g = c.getContext("2d")!, cell: [number, number, number, number][] = [];
  const band = (x: number, y: number, cs: string[], across = false) => cs.forEach((k, i) => { g.fillStyle = k; if (across) g.fillRect(x + i * FW / cs.length, y, FW / cs.length + 1, FH); else g.fillRect(x, y + i * FH / cs.length, FW, FH / cs.length + 1); });
  names.forEach((f, i) => {
    const x = (i % 4) * FW, y = Math.floor(i / 4) * FH; g.save(); g.beginPath(); g.rect(x, y, FW, FH); g.clip();
    if (f === "Italy") band(x, y, ["#008c45", "#f1f2ee", "#cd212a"], true); else if (f === "Netherlands") band(x, y, ["#ae1c28", "#f2f2ef", "#21468b"]);
    else if (f === "Azerbaijan") { band(x, y, ["#0092bc", "#e00034", "#00ae65"]); g.fillStyle = "#fff"; g.beginPath(); g.arc(x + 122, y + 80, 20, 0, 7); g.fill(); g.fillStyle = "#e00034"; g.beginPath(); g.arc(x + 127, y + 80, 16, 0, 7); g.fill(); g.fillStyle = "#fff"; g.beginPath(); for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8, r = k % 2 ? 4.5 : 9; g.lineTo(x + 146 + Math.cos(a) * r, y + 80 + Math.sin(a) * r); } g.fill(); }
    else if (f === "Qatar") { g.fillStyle = "#8a1538"; g.fillRect(x, y, FW, FH); g.fillStyle = "#f2f1ed"; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 9; k++) { g.lineTo(x + 78, y + k * FH / 9); g.lineTo(x + 104, y + (k + .5) * FH / 9); } g.lineTo(x + 78, y + FH); g.lineTo(x, y + FH); g.fill(); }
    else if (f === "UK") { g.fillStyle = "#012169"; g.fillRect(x, y, FW, FH); const l = (k: string, w: number, p: number[]) => { g.strokeStyle = k; g.lineWidth = w; g.beginPath(); g.moveTo(x + p[0], y + p[1]); g.lineTo(x + p[2], y + p[3]); g.stroke(); }; for (const p of [[0, 0, FW, FH], [0, FH, FW, 0]]) { l("#f3f3f0", 30, p); l("#c8102e", 11, p); } for (const p of [[FW / 2, 0, FW / 2, FH], [0, FH / 2, FW, FH / 2]]) { l("#f3f3f0", 52, p); l("#c8102e", 31, p); } }
    else if (f === "Ferrari") { g.fillStyle = "#b80a14"; g.fillRect(x, y, FW, FH); drawBrand(g, "Ferrari shield", x + 60, y + 18, FW - 120, FH - 36); } else if (f === "SF") { g.fillStyle = "#f2c500"; g.fillRect(x, y, FW, FH); drawBrand(g, "Ferrari", x + 60, y + 16, FW - 120, FH - 32, { fg: "#101113" }); }
    else if (f === "McLaren") { g.fillStyle = "#ee7408"; g.fillRect(x, y, FW, FH); drawBrand(g, "McLaren", x + 30, y + 50, FW - 60, FH - 100, { fg: "#17181a" }); } else { g.fillStyle = "#ee6c0c"; g.fillRect(x, y, FW, FH); }
    g.restore(); cell.push([x + 1, y + 1, x + FW - 1, y + FH - 1]);
  });
  const y0 = Math.max(1, Math.ceil(names.length / 4)) * FH; banners.forEach((s, i) => { const x = (i % 2) * 512, y = y0 + Math.floor(i / 2) * 80, red = i % 2 === 0; g.fillStyle = red ? "#e9e6de" : "#a80d15"; g.fillRect(x, y, 512, 80); g.fillStyle = red ? "#a80d15" : "#efece4"; g.font = "700 52px 'Special Gothic', Arial, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(s, x + 256, y + 43, 480); cell.push([x + 1, y + 1, x + 511, y + 79]); });
  return { canvas: c, cell, n };
}

// ------------------------------------------------------------ the crowd
export interface CrowdOptions { palette?: string | Palette; seed?: number; /** how much direct sun reaches the seats: under a roof, less */ sun?: number; ambient?: number; /** 0 a quiet afternoon, 1 everyone on their feet */ hype?: number; /** share of people waving a flag */ flags?: number; /** rails to hang bedsheets on: [x0, x1, y, z] */ rails?: [number, number, number, number][] }
export interface Crowd { group: THREE.Group; mesh: THREE.Mesh; count: number; /** seconds */ update(t: number): void; /** raise or calm them */ hype(k: number): void; light(sun: number, ambient?: number): void; dispose(): void }

const sheetP = new Map<string, Promise<THREE.Texture>>(), sheet = (n: string) => sheetP.get(n) ?? sheetP.set(n, new THREE.TextureLoader().loadAsync(`/models/people/${n}.webp`).then((t) => { t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.anisotropy = 4; t.premultiplyAlpha = false; return t; }).catch((e) => { sheetP.delete(n); throw e; })).get(n)!;
export const loadCrowd = () => Promise.all([sheet("crowd-n"), sheet("crowd-m")]).then(() => undefined);

const CARD = /* glsl */ `
attribute vec4 iA, iB; attribute vec4 iTop, iLeg, iSkin, iHead; uniform float uT, uHype; varying vec2 vC; varying vec3 vR, vF, vTop, vLeg, vSkin, vHead; varying float vH, vSide; varying vec4 vPrint;
const vec2 GRID = vec2(16., 6.);
vec3 toLin(vec3 c) { return pow(c, vec3(2.2)); }`;

export async function makeCrowd(seats: Seat[], o: CrowdOptions = {}): Promise<Crowd> {
  const [tn, tm] = await Promise.all([sheet("crowd-n"), sheet("crowd-m")]), pal = typeof o.palette === "object" ? o.palette : PALETTES[o.palette ?? "mixed"] ?? PALETTES.mixed, R = random((o.seed ?? 1) * 7919 + 13), n = seats.length, group = new THREE.Group();
  const A = new Float32Array(n * 4), B = new Float32Array(n * 4), cols = [0, 1, 2, 3].map(() => new Uint8Array(n * 4)), pick = [pal.tops, pal.bottoms, pal.skin, pal.hats].map(picker), C = new THREE.Color(), box = new THREE.Box3(), v = new THREE.Vector3(), wave: number[] = [];
  seats.forEach((s, i) => {
    const up = s.up ?? (R() < pal.up ? 1 : 0), who = Math.floor(R() * 8), k = (who > 3 && who < 7 ? .93 : 1) * (.93 + R() * .12); A.set([s.p[0], s.p[1], s.p[2], k], i * 4); B.set([s.yaw + (R() - .5) * .55, who + (R() < .5 ? 8 : 0), R(), up], i * 4); box.expandByPoint(v.set(...s.p)); if (R() < (o.flags ?? .018)) wave.push(i);
    pick.forEach((f, j) => { C.set(f(R())).convertLinearToSRGB(); const m = .86 + R() * .28; cols[j].set([Math.min(255, C.r * 255 * m), Math.min(255, C.g * 255 * m), Math.min(255, C.b * 255 * m), 255], i * 4); });
  });
  box.min.y -= .1; box.max.y += 2.6; box.min.x -= 1; box.max.x += 1;
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute([-.5, 0, 0, .5, 0, 0, .5, 1, 0, -.5, 1, 0], 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = n;
  g.setAttribute("iA", new THREE.InstancedBufferAttribute(A, 4)); g.setAttribute("iB", new THREE.InstancedBufferAttribute(B, 4)); ["iTop", "iLeg", "iSkin", "iHead"].forEach((k, j) => g.setAttribute(k, new THREE.InstancedBufferAttribute(cols[j], 4, true))); g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
  const uni = { uT: { value: 0 }, uHype: { value: o.hype ?? .22 }, uSun: { value: o.sun ?? 1 }, uAmb: { value: o.ambient ?? 1.7 }, tN: { value: tn }, tM: { value: tm } };
  const mat = new THREE.MeshStandardMaterial({ roughness: .95, alphaTest: .42, alphaToCoverage: true }); mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uni); s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\n" + CARD).replace("#include <begin_vertex>", `
      vec3 to = cameraPosition - iA.xyz; float cs = cos(iB.x), sn = sin(iB.x), a = atan(to.x * cs - to.z * sn, to.x * sn + to.z * cs), flip = iB.y > 7.5 ? -1. : 1.; a *= flip; if (a < 0.) { a = -a; flip = -flip; }
      float who = mod(iB.y, 8.), beat = .5 + .5 * sin(uT * (.22 + .25 * iB.z) + iB.z * 43. + iA.x * .11), cheer = step(1. - uHype, beat * .75 + .25 * fract(iB.z * 17.3)), state = cheer > .5 ? 2. : iB.w, view = a < .44 ? 0. : a < 1.31 ? 1. : a < 2.44 ? 2. : 3., id = who * 12. + state * 4. + view;
      vec2 q = vec2(flip > 0. ? uv.x : 1. - uv.x, uv.y); vC = (vec2(mod(id, 16.), floor(id / 16.)) + mix(vec2(.006), vec2(.994), q)) / GRID; vSide = flip;
      vec3 f = normalize(vec3(to.x, 0., to.z)), r = vec3(f.z, 0., -f.x); vR = r; vF = f; vTop = toLin(iTop.rgb); vLeg = toLin(iLeg.rgb); vSkin = toLin(iSkin.rgb); vHead = toLin(iHead.rgb); vH = position.y * 2.32; float pr = fract(iB.z * 91.7); vPrint = vec4((q.x - .5) * 1.3257, (1. - q.y) * 2.32 - (state < .5 ? .93 : 1.27), view < 1.5 && pr < .55 ? 1. : 0., pr / .55);
      float sway = sin(uT * (1.1 + iB.z) + iB.z * 50.) * (.012 + .03 * cheer) * position.y * 2., hop = cheer * abs(sin(uT * (4.4 + 2. * iB.z) + iB.z * 20.)) * .055;
      vec3 transformed = iA.xyz + (r * (position.x * 1.3257 + sway) + vec3(0., position.y * 2.32 - .02 + hop, 0.)) * iA.w;`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
      uniform sampler2D tN, tM; uniform float uSun, uAmb; varying vec2 vC; varying vec3 vR, vF, vTop, vLeg, vSkin, vHead; varying float vH, vSide; varying vec4 vPrint;`)
      .replace("#include <map_fragment>", `vec4 cn = texture2D(tN, vC); vec3 cm = texture2D(tM, vC).rgb; float lod = max(0., log2(max(length(dFdx(vC)), length(dFdy(vC))) * 2048.)); cm /= max(1., cm.r + cm.g + cm.b);
        diffuseColor.rgb = (vTop * cm.r + vLeg * cm.g + vSkin * cm.b + vHead * max(0., 1. - cm.r - cm.g - cm.b)) * cn.b * 1.6; if (vPrint.z > .5) { vec2 e = abs(vPrint.xy) / mix(vec2(.085, .026), vec2(.045, .052), step(.5, vPrint.w)); float k = smoothstep(1.3, .5, length(e)) * cm.r, lum = dot(vTop, vec3(.3, .6, .1)); diffuseColor.rgb = mix(diffuseColor.rgb, (lum > .2 ? vec3(.05) : vPrint.w > .75 ? vec3(.62, .42, .05) : vec3(.66)) * cn.b * 1.6, k * .62); } diffuseColor.a = cn.a * (1. + lod * .22);`)
      .replace("#include <normal_fragment_maps>", "vec2 nq = cn.xy * 2. - 1.; nq.x *= vSide; vec3 nw = vR * nq.x + vec3(0., nq.y, 0.) + vF * sqrt(max(.05, 1. - dot(nq, nq))); normal = normalize((viewMatrix * vec4(nw, 0.)).xyz);")
      // people in front hide the sky from laps and feet
      .replace("#include <aomap_fragment>", "float deep = mix(.30, 1., smoothstep(.1, 1.15, vH)); reflectedLight.directDiffuse *= uSun * mix(.45, 1., deep); reflectedLight.directSpecular *= 0.; reflectedLight.indirectDiffuse *= uAmb * deep; reflectedLight.indirectSpecular *= .25 * deep;");
  }; mat.customProgramCacheKey = () => "crowd";
  const mesh = new THREE.Mesh(g, mat); mesh.matrixAutoUpdate = false; group.add(mesh);

  // flags: a cloth on a pole in the hands of whoever got one, and sheets hung on the rails
  let fmesh: THREE.Mesh | null = null, ftex: THREE.Texture | null = null; const sheets: { p: T3; w: number; h: number; yaw: number; cell: number; ph: number; hang: number }[] = [], facing = seats[0]?.yaw ?? 0;
  wave.forEach((i) => { const s = seats[i], big = R(), w = .85 + big * big * 1.1; sheets.push({ p: [s.p[0], s.p[1] + 1.55 + big * .35, s.p[2] + Math.cos(facing) * .1], w, h: w * .64, yaw: facing, cell: Math.floor(R() * pal.flags.length), ph: R(), hang: 0 }); });
  if (pal.banners.length) for (const [x0, x1, y, z] of o.rails ?? []) for (let x = x0 + 3 + R() * 5, k = Math.floor(R() * 9); x < x1 - 5; x += 7 + R() * 13, k++) sheets.push({ p: [x, y, z], w: 3.1, h: .50, yaw: facing, cell: pal.flags.length + (k % pal.banners.length), ph: R(), hang: 1 });
  if (sheets.length) {
    const { canvas, cell } = flagSheet(pal.flags, pal.banners); ftex = new THREE.CanvasTexture(canvas); ftex.colorSpace = THREE.SRGBColorSpace; ftex.flipY = false; ftex.anisotropy = 8; const NX = 10, NY = 5, pos: number[] = [], ix: number[] = [], fg = new THREE.InstancedBufferGeometry();
    for (let y = 0; y <= NY; y++) for (let x = 0; x <= NX; x++) { pos.push(x / NX, -y / NY, 0); if (x < NX && y < NY) { const a = y * (NX + 1) + x; ix.push(a, a + NX + 1, a + 1, a + 1, a + NX + 1, a + NX + 2); } }
    const b = pos.length / 3; for (const [x, y] of [[-.012, .03], [.012, .03], [.012, -1.9], [-.012, -1.9]]) pos.push(x, y, 1); ix.push(b, b + 2, b + 1, b, b + 3, b + 2); // the pole
    fg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); fg.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3)); fg.setIndex(ix); fg.instanceCount = sheets.length;
    fg.setAttribute("iP", new THREE.InstancedBufferAttribute(Float32Array.from(sheets.flatMap((s) => [...s.p, s.yaw])), 4)); fg.setAttribute("iQ", new THREE.InstancedBufferAttribute(Float32Array.from(sheets.flatMap((s) => [s.w, s.h, s.ph, s.hang])), 4)); fg.setAttribute("iU", new THREE.InstancedBufferAttribute(Float32Array.from(sheets.flatMap((s) => { const c = cell[s.cell]; return [c[0] / canvas.width, c[1] / canvas.height, c[2] / canvas.width, c[3] / canvas.height]; })), 4)); fg.boundingSphere = g.boundingSphere; fg.boundingBox = box;
    const fm = new THREE.MeshStandardMaterial({ map: ftex, roughness: .8, side: THREE.DoubleSide }); fm.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uni); s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 iP, iQ, iU; uniform float uT; varying float vPole;").replace("#include <uv_vertex>", "vPole = position.z; vMapUv = mix(iU.xy, iU.zw, vec2(position.x, -position.y));")
        .replace("#include <beginnormal_vertex>", `
        float t = uT * (1.7 + iQ.z) + iQ.z * 40., k = position.x * (1. - position.z), am = mix(.16, .035, iQ.w), ph = k * 6.5 - t * mix(3.1, 1.2, iQ.w) + position.y * 1.3; vec3 l = vec3(position.x * iQ.x, position.y * iQ.y, 0.);
        if (position.z > .5) l = vec3(position.x, position.y * mix(1.35, 0., iQ.w), 0.); if (iQ.w > .5) l.x = (position.x - .5) * iQ.x;
        l.z += sin(ph) * am * iQ.x * k; l.y -= k * k * .16 * iQ.y * (1. - iQ.w); float sl = cos(ph) * am * 6.5 * k + sin(ph) * am; vec3 nn = normalize(vec3(-sl, 0., 1.));
        float sw = (1. - iQ.w) * sin(t * .9) * .55, c1 = cos(sw), s1 = sin(sw), py = l.y + (1. - iQ.w) * 1.2; l = vec3(l.x * c1 - py * s1, l.x * s1 + py * c1 - (1. - iQ.w) * 1.2, l.z); float yw = iP.w + (1. - iQ.w) * (iQ.z - .5) * 1.6, c2 = cos(yw), s2 = sin(yw); l = vec3(l.x * c2 + l.z * s2, l.y, -l.x * s2 + l.z * c2); nn = vec3(nn.x * c2 + nn.z * s2, nn.y, -nn.x * s2 + nn.z * c2); vec3 objectNormal = nn;`)
        .replace("#include <begin_vertex>", "vec3 transformed = iP.xyz + l;");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uSun, uAmb; varying float vPole;").replace("#include <map_fragment>", "#include <map_fragment>\nif (vPole > .5) diffuseColor.rgb = vec3(.35);").replace("#include <aomap_fragment>", "reflectedLight.directDiffuse *= uSun; reflectedLight.directSpecular *= uSun; reflectedLight.indirectDiffuse *= uAmb;");
    }; fm.customProgramCacheKey = () => "flags"; fmesh = new THREE.Mesh(fg, fm); fmesh.matrixAutoUpdate = false; group.add(fmesh);
  }
  return { group, mesh, count: n, update(t) { uni.uT.value = t % 3600; }, hype(k) { uni.uHype.value = k; }, light(s, a = 1.7) { uni.uSun.value = s; uni.uAmb.value = a; }, dispose() { g.dispose(); mat.dispose(); if (fmesh) { fmesh.geometry.dispose(); (fmesh.material as THREE.Material).dispose(); } ftex?.dispose(); group.removeFromParent(); } };
}
/** A stand from a set layout, filled. */
export const fillStand = (s: Stand, o: CrowdOptions & { side?: number; fill?: number } = {}) => { const away = Math.sign(s.z) || -1, side = o.side ?? 1; return makeCrowd(seatsOf(s, o), { rails: [[s.x0, s.x1, s.y + .97, (s.z - away * .10) * side]], ...o }); };
