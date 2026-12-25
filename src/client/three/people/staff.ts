// People without helmets: engineers in the team's shirt, cap and headset, and
// marshals in orange. The same skeleton as the crew, so every pose fits them.
import * as THREE from "three";
import { TEAM_MARKS, teamMark } from "../brands";
import { makeFigures, type Member } from "./crew";
import { loadSkin, type Skin } from "./figures";
import { kitFor, mark } from "./kits";

let skinP: Promise<{ skin: Skin; face: ImageBitmap }> | null = null;
export const loadStaff = () => (skinP ??= Promise.all([loadSkin("staff"), fetch("/models/people/staff-c.webp").then((r) => r.blob()).then((b) => createImageBitmap(b))]).then(([skin, face]) => ({ skin, face })).catch((e) => { skinP = null; throw e; }));

type Mark = [place: string, logo: string, metres: number, ink?: string];
export interface Outfit { shirt: string; trousers: string; cap: string; shoes?: string; tape?: string; marks: Mark[] }
const dark = "#10141c";
/** Team wear: the emblem and the title partner on the chest, the partner again across the shoulders. */
export function outfitFor(team: string): Outfit {
  const k = kitFor(team), m = teamMark(team) ?? TEAM_MARKS.McLaren, light = k.shirt === "#eceeee" || k.shirt === "#e8690a", ink = light ? dark : "#fff", own = new Set(["SF shield", "HP badge", "Mastercard", "Red Bull", "Bulls", "Audi"]), i = (n: string) => (own.has(n) ? undefined : ink);
  const title = m.title === "HP" ? "HP badge" : m.title; return { shirt: k.shirt, trousers: k.trousers ?? dark, cap: k.cap ?? k.shirt, marks: [["breastL", m.emblem, .046, i(m.emblem)], ["breastR", title, title === "HP badge" ? .045 : .078, i(title)], ["pocketR", k.marks[2]?.[1] ?? title, .05, undefined], ["back", title, title === "HP badge" ? .09 : .24, i(title)], ["backLow", m.wordmark, .17, i(m.wordmark)], ["armL", title, .055, i(title)], ["armR", m.emblem, .04, i(m.emblem)], ["cap", m.emblem, .052, i(m.emblem)]] };
}
export const MARSHAL_WEAR: Outfit = { shirt: "#d2480d", trousers: "#d2480d", cap: "#d2480d", tape: "#c9cecb", marks: [["back", "MARSHAL", .24, "#fff"], ["breastL", "FIA", .045, "#fff"], ["cap", "FIA", .035, "#fff"]] };

export function staffCanvas({ skin, face }: { skin: Skin; face: ImageBitmap }, o: Outfit, size = 1024) {
  const c = document.createElement("canvas"), t = document.createElement("canvas"); c.width = c.height = t.width = t.height = size; const g = c.getContext("2d")!, q = t.getContext("2d")!, k = size / 1024;
  g.fillStyle = "#777"; g.fillRect(0, 0, size, size); g.drawImage(face, 512 * k, 0, 512 * k, 512 * k);
  const lay = (z: string, col?: string) => { if (!col || !skin.zones[z]) return; q.globalCompositeOperation = "copy"; q.drawImage(skin.zones[z], 0, 0, size, size); q.globalCompositeOperation = "source-in"; q.fillStyle = col; q.fillRect(0, 0, size, size); g.drawImage(t, 0, 0); };
  lay("shirt", o.shirt); lay("trousers", o.trousers); lay("belt", "#0e1116"); lay("tape", o.tape); lay("hair", "#2a2019"); lay("cap", o.cap); lay("shoes", o.shoes ?? "#0f1217"); g.fillStyle = "#141518"; g.fillRect(325 * k, 700 * k, 145 * k, 100 * k); // headset and glasses sit on one spot of the sheet
  const [x0, y0, x1, y1] = skin.meta.patch!.map((q) => q * size), px = (x1 - x0) / .30; g.clearRect(x0 - 8, y0 - 8, x1 - x0 + 16, y1 - y0 + 16); // only the ink of the back print is drawn
  for (const [p, n, w, ink] of o.marks) { if (p.startsWith("back")) { mark(g, n, (x0 + x1) / 2, y0 + (y1 - y0) * (p === "back" ? .34 : .76), w * px, ink); continue; } const a = skin.meta.at[p]; if (!a) continue; const ppm = (p === "cap" ? skin.meta.ppmCap ?? skin.meta.ppm : skin.meta.ppm) * size; g.save(); g.translate(a[0] * size, a[1] * size); g.rotate(a[2] ?? 0); g.scale(a[3] ?? 1, 1); mark(g, n, 0, 0, w * ppm, ink); g.restore(); }
  return c;
}
const TONES: [number, number, number][] = [[1, 1, 1], [.92, .86, .80], [1.03, 1.0, .97], [.70, .58, .48], [.86, .76, .66], [.50, .39, .31], [.97, .92, .86]];
/** Engineers, mechanics off duty (a team), or marshals ("marshal"). Same handle as a crew. */
export async function makeStaff(o: { team: string; members: Member[]; outfit?: Outfit; side?: 1 | -1; size?: number }) {
  const s = await loadStaff(), f = makeFigures(s.skin, staffCanvas(s, o.outfit ?? (o.team === "marshal" ? MARSHAL_WEAR : outfitFor(o.team)), o.size ?? 2048), o.members, o.side); f.figures.material.alphaTest = .5; f.figures.material.alphaToCoverage = true; o.members.forEach((_, i) => f.figures.tone(i, ...TONES[(i * 3 + 1) % TONES.length])); return f;
}
