// Names, adverts and lit panels: everything on a set that carries words.
// Team and sponsor marks are the real ones (brands.ts), set the way each team sets them.
import * as THREE from "three";
import { BRANDS, brandWidth, drawBrand, drawTeamSign, PARTNERS, SERIES, teamMark } from "./brands";
import type { Place, PlaceSet } from "./set";

export interface Sign { dispose(): void }
type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;
const paint = (w: number, h: number, f: Draw, flipY = false) => { const c = document.createElement("canvas"); c.width = w; c.height = h; f(c.getContext("2d")!, w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; t.flipY = flipY; return t; };

/** The 2026 pit lane, in the order the teams finished the year before. */
const PITS = ["McLaren", "Mercedes", "Red Bull Racing", "Ferrari", "Williams", "Racing Bulls", "Aston Martin", "Haas F1 Team", "Audi", "Alpine", "Cadillac"];
/** Each race's own title partner, as it is written on the entry list. */
const EVENT: Record<Exclude<Place, "Garage">, { title: string; name: [string, string]; bg: string; fg: string }> = {
  Baku: { title: "Qatar Airways", name: ["AZERBAIJAN", "GRAND PRIX 2026"], bg: "#5c0632", fg: "#ffffff" },
  Qatar: { title: "Qatar Airways", name: ["QATAR", "GRAND PRIX 2025"], bg: "#5c0632", fg: "#ffffff" },
  Monza: { title: "Pirelli", name: ["GRAN PREMIO D’ITALIA", "2024"], bg: "#ffdd00", fg: "#101113" },
};
/** Who buys the boards around a circuit. */
const BOARDS = SERIES;
const partners = (team: string) => (PARTNERS[team] ?? BOARDS).filter((n) => BRANDS[n]).slice(0, 8);

/** marks that are only themselves in their own colours */
const OWN = new Set(["Shell", "Mastercard", "Gulf", "Castrol", "Duracell", "TGR", "BWT", "Pirelli", "Singha", "bp", "Tommy", "US flag"]);
/** marks that only work on their own background */
const BOXED = new Set(["Playn Go"]);
/** marks in one row, each as wide as it needs to be */
const row = (g: CanvasRenderingContext2D, names: string[], x: number, y: number, w: number, h: number, fg?: string, bg?: string) => { const cell = w / names.length; names.forEach((n, i) => drawBrand(g, n, x + cell * (i + .14), y, cell * .72, h, BOXED.has(n) ? { box: true } : fg && !OWN.has(n) ? { fg, bg, mono: true } : {})); };

const boardStrip = () => { const N = BOARDS.filter((n) => BRANDS[n]), t = paint(8192, 256, (g, w, h) => { const c = w / 8; for (let i = 0; i < 8; i++) { const n = N[i % N.length], b = BRANDS[n]; g.fillStyle = b.bg; g.fillRect(i * c, 0, c + 1, h); const k = Math.min(h * .56, h * .56 * (c * .8) / brandWidth(n, h * .56)); drawBrand(g, n, i * c + c * .08, (h - k) / 2, c * .84, k); } }); t.wrapS = THREE.RepeatWrapping; return t; };
const gantry = (p: Exclude<Place, "Garage">) => paint(4096, 512, (g, w, h) => { const e = EVENT[p]; g.fillStyle = e.bg; g.fillRect(0, 0, w, h); g.fillStyle = "#15151a"; g.fillRect(0, 0, 640, h); drawBrand(g, "F1", 90, 130, 460, 252, { fg: "#ffffff" }); drawBrand(g, e.title, 760, 130, 1180, 252, p === "Monza" ? {} : { fg: "#ffffff" }); g.fillStyle = e.fg; g.textBaseline = "middle"; g.font = "700 178px 'Special Gothic', sans-serif"; g.fillText(e.name[0], 2090, 172, 1900); g.font = "500 132px 'Special Gothic', sans-serif"; g.fillText(e.name[1], 2094, 350, 1900); });
/** the painted end wall of the pit building */
const mural = (p: Exclude<Place, "Garage">) => paint(1024, 1024, (g, w, h) => { const e = EVENT[p]; g.fillStyle = p === "Monza" ? "#0f4a2c" : p === "Baku" ? "#0d2c44" : "#4a0a28"; g.fillRect(0, 0, w, h); drawBrand(g, "F1", 150, 190, w - 300, 270, { fg: "#ffffff" }); g.fillStyle = "#fff"; g.textAlign = "center"; g.font = "700 96px 'Special Gothic', sans-serif"; g.fillText(e.name[0], w / 2, 640, w - 160); g.font = "500 66px 'Special Gothic', sans-serif"; g.fillText(e.name[1], w / 2, 740, w - 160); });
/** the wall inside a team's garage: its own lockup in the middle, partners either side */
const wall = (team: string) => paint(2048, 340, (g, w, h) => { const m = teamMark(team); g.fillStyle = m?.wall ?? "#141517"; g.fillRect(0, 0, w, h); drawTeamSign(g, team, w * .33, h * .12, w * .34, h * .76); const s = partners(team), k = m?.ink ?? "#fff"; row(g, s.slice(0, 2), w * .02, h * .34, w * .29, h * .32, k, m?.wall); row(g, s.slice(2, 4), w * .69, h * .34, w * .29, h * .32, k, m?.wall); });
/** two rows of partners, for the long side of the garage */
const partnerWall = (team: string) => paint(2048, 352, (g, w, h) => { const m = teamMark(team); g.fillStyle = m?.wall ?? "#141517"; g.fillRect(0, 0, w, h); const s = partners(team), n = Math.ceil(s.length / 2), k = m?.ink ?? "#fff"; row(g, s.slice(0, n), w * .02, h * .17, w * .96, h * .24, k, m?.wall); row(g, s.slice(n), w * .02, h * .59, w * .96, h * .24, k, m?.wall); });

/** the name over a garage door */
function fascia(team: string, lit: number, w = 10.5, h = .74) {
  const t = paint(2048, Math.round(2048 * h / w), (g, W, H) => { drawTeamSign(g, team, W * .02, H * .06, W * .96, H * .88, { strip: true }); }, true);
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, color: new THREE.Color().setScalar(lit) }));
}

/** An LED marshalling panel, drawn as the dots it is made of. */
function lightPanel(text: string) {
  const c = document.createElement("canvas"); c.width = 48; c.height = 32; const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.font = "700 25px 'Special Gothic', sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, 24, 17.5, 36);
  const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; const o = new THREE.Group();
  o.add(new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1), new THREE.ShaderMaterial({ uniforms: { m: { value: t }, t: { value: 0 } }, vertexShader: "varying vec2 u; void main(){ u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }", fragmentShader: "uniform sampler2D m; uniform float t; varying vec2 u; void main(){ vec2 p=u*vec2(48.,32.), f=fract(p)-.5, e=min(u,1.-u)*vec2(1.5,1.); float on=texture2D(m,u).r, edge=step(min(e.x,e.y),.085)*step(.5,fract(t*1.6)), w=max(fwidth(p.x),fwidth(p.y)), dot_=mix(1.-smoothstep(.30,.42,length(f)),.5,smoothstep(.35,.9,w)); vec3 c=on*vec3(3.4,3.2,2.9)+edge*vec3(4.2,2.3,.05); gl_FragColor=vec4(vec3(.012)+c*dot_,1.); }" })));
  o.add(new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.1, .12).translate(0, 0, -.07), new THREE.MeshStandardMaterial({ color: "#17181a", roughness: .5 }))); return o;
}
const freeMesh = (o: THREE.Object3D) => o.traverse((q) => { const m = q as THREE.Mesh; if (!m.isMesh) return; m.geometry.dispose(); const k = m.material as THREE.MeshStandardMaterial; k.map?.dispose(); ((k as any).uniforms?.m?.value as THREE.Texture | undefined)?.dispose(); k.dispose(); });

/** Everything written on the pit lane at a circuit. The called car's team gets the garage at the box. Returns what must be moved each frame and how to take it all down. */
export function dressPit(s: PlaceSet, team: string, place: Exclude<Place, "Garage">) {
  const T = s.track, S = T.side, group = new THREE.Group(), own: Sign[] = [], flash: THREE.ShaderMaterial[] = [], known = PITS.includes(team), i0 = known ? PITS.indexOf(team) : 0, at = (i: number) => (i === 1 && !known ? team : PITS[((i0 + i - 1) % PITS.length + PITS.length) % PITS.length]);
  const teams = Array.from({ length: T.garage.n }, (_, i) => at(i)), tint: string[] = [];
  teams.forEach((t, i) => { const k = [10, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10][i % 12]; tint[k] ??= teamMark(t)?.wall ?? "#777777"; }); s.tint(tint);
  // the first garage is half behind the end of the building, so its sign is shorter
  teams.forEach((t, i) => { const m = fascia(t, place === "Qatar" ? 1.1 : .62, i ? 10.5 : 7.4); m.position.set(i ? T.box + (i - 1) * T.garage.pitch : T.garage.x0 + 4.7, 3.85, S * (T.garage.z - .145)); m.rotation.y = S > 0 ? Math.PI : 0; group.add(m); });
  const put = (n: string, t: THREE.Texture) => { own.push(t); s.board(n, t); }; put("board", boardStrip()); put("gantry", gantry(place)); put("mural", mural(place)); teams.slice(0, 5).forEach((t, i) => put(`banner${i}`, wall(t)));
  // the marshals' light panel: these calls happen because the safety car is out
  if (place !== "Monza") for (const [x, z] of place === "Baku" ? [[9, T.road[0] - 1.75], [58, T.road[0] - 1.75]] : [[12, T.road[0] - 13.6], [40, T.wall + .4]]) { const m = lightPanel("SC"); m.scale.setScalar(place === "Baku" ? 1.5 : 1.9); m.position.set(x, place === "Baku" ? 2.5 : 2.9, S * z); m.rotation.y = -Math.PI / 2 - S * (z < 0 ? .5 : -.3); group.add(m); flash.push((m.children[0] as THREE.Mesh).material as THREE.ShaderMaterial); }
  return { group, flash, teams, dispose() { group.removeFromParent(); freeMesh(group); own.forEach((x) => x.dispose()); } };
}

/** The one-car garage, in a team's colours. */
export function dressTeam(s: PlaceSet, team: string) {
  const m = teamMark(team), a = wall(team), b = partnerWall(team); s.board("banner0", a); s.board("banner1", b); s.tint([m?.wall === "#0b0c0d" || m?.wall === "#17181a" || m?.wall === "#121315" || m?.wall === "#0e0f11" ? m.accent : m?.wall ?? "#777"]);
  return () => { a.dispose(); b.dispose(); };
}
