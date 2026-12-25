// Who is on the boards. Each race has its own title sponsor (from the event's
// official name) on the start gantry and first in line at the trackside; the
// rest are the sport's partners of that season. Marks are drawn in the
// companies' own shapes and colours. Where alcohol isn't advertised, it isn't here.
import * as THREE from "three";
import type { Keep } from "./ground";
import { brandWidth, drawBrand } from "../brands";
import type { Site } from "./sites";

/** marks side by side, or plain words; panels go through the backgrounds in turn */
interface Brand { marks?: string[]; words?: string; font?: string; ink?: string; bg: string[]; beer?: boolean }
const EXP = "400 86px 'Special Gothic Expanded One', 'Arial Black', sans-serif", SANS = "600 84px 'Special Gothic', 'Helvetica Neue', Arial, sans-serif";
const BRANDS: Record<string, Brand> = {
  pirelli: { marks: ["Pirelli"], bg: ["#ffdd00"] }, aramco: { marks: ["Aramco"], bg: ["#0b63ad", "#2f9e58"] }, dhl: { marks: ["DHL"], bg: ["#ffcc00"] }, heineken: { marks: ["Heineken"], bg: ["#00702e"], beer: true },
  qatar: { marks: ["Qatar Airways"], ink: "#ffffff", bg: ["#5c0632"] }, aws: { marks: ["AWS"], bg: ["#232f3e"] }, lenovo: { marks: ["Lenovo"], bg: ["#ffffff"] }, msc: { marks: ["MSC Cruises"], bg: ["#0b1f49"] }, crypto: { marks: ["Crypto.com"], bg: ["#03316c"] },
  lv: { marks: ["Louis Vuitton"], bg: ["#3a2418"] }, tag: { marks: ["TAG Heuer", "Tag wordmark"], bg: ["#0b0b0c"] }, moet: { marks: ["Moet"], bg: ["#13211a"], beer: true }, rolex: { marks: ["Rolex"], bg: ["#0b5a34"] }, santander: { marks: ["Santander"], bg: ["#ec0000"] },
  amex: { marks: ["American Express"], words: "AMERICAN EXPRESS", font: SANS, ink: "#ffffff", bg: ["#006fcf"] }, salesforce: { marks: ["Salesforce"], bg: ["#ffffff"] }, globant: { marks: ["Globant"], bg: ["#bfd732"] },
  singapore: { words: "SINGAPORE AIRLINES", font: SANS, ink: "#ffffff", bg: ["#0b2a5b"] }, etihad: { words: "ETIHAD AIRWAYS", font: SANS, ink: "#ffffff", bg: ["#a98a52"] }, gulf: { words: "GULF AIR", font: SANS, ink: "#d9b45b", bg: ["#122a4e"] }, stc: { words: "stc", font: EXP, ink: "#ffffff", bg: ["#4f008c"] }, tmobile: { words: "T-Mobile", font: SANS, ink: "#ffffff", bg: ["#d4006a"] },
};
const TITLES: [RegExp, string][] = [[/QATAR AIRWAYS/, "qatar"], [/SINGAPORE AIRLINES/, "singapore"], [/ETIHAD AIRWAYS/, "etihad"], [/GULF AIR/, "gulf"], [/\bSTC\b/, "stc"], [/ROLEX/, "rolex"], [/HEINEKEN( SILVER)?/, "heineken"], [/LOUIS VUITTON/, "lv"], [/TAG HEUER/, "tag"], [/MO[ËE]T & CHANDON/, "moet"], [/CRYPTO\.COM/, "crypto"], [/MSC CRUISES/, "msc"], [/PIRELLI/, "pirelli"], [/ARAMCO/, "aramco"], [/LENOVO/, "lenovo"], [/\bAWS\b/, "aws"]];
const DRY = /sakhir|jeddah|yas|lusail/;

/** The event's title sponsor and its name without it. */
export function titleOf(official: string | undefined, site: Site) {
  const o = (official ?? "").trim().toUpperCase(), hit = TITLES.find(([r]) => r.test(o)), year = +(o.match(/20\d\d/)?.[0] ?? 2025);
  return { brand: hit?.[1] ?? null, name: o.replace(/^FORMULA 1\s*/, "").replace(hit?.[0] ?? /$^/, "").replace(/\s+/g, " ").trim() || site.title.toUpperCase(), year };
}
/** Eight boards for this race. */
export function lineUp(official: string | undefined, site: Site): string[] {
  const { brand, year } = titleOf(official, site), all = year < 2025 ? ["pirelli", "rolex", "aramco", "dhl", "heineken", "crypto", "qatar", "msc", "aws", "lenovo", "salesforce"] : ["pirelli", "lv", "aramco", "dhl", "heineken", "qatar", "msc", "crypto", "tag", "aws", "santander", "lenovo", "amex", "globant", "moet"];
  const dry = DRY.test(site.key), own = [brand, ...(site.boards ?? [])].filter((b): b is string => !!b && !!BRANDS[b]), turn = (site.key.length * 5 + year) % 5, rest = [all[0], ...all.slice(2 + turn), ...all.slice(1, 2 + turn)];
  return [...new Set([...own, ...rest])].filter((b) => !(dry && BRANDS[b].beer)).slice(0, 8);
}

/** How wide the marks are at this height. */
const span = (g: CanvasRenderingContext2D, b: Brand, h: number) => { if (b.words) { g.font = b.font!; return (g.measureText(b.words).width * h) / 84 + (b.marks ? h * 1.5 : 0); } return b.marks!.reduce((a, m) => a + brandWidth(m, h), 0) + (b.marks!.length - 1) * h * .3; };
/** Draw them in a line, from x, centred on y. An ink given here is painted over every colour. */
function mark(g: CanvasRenderingContext2D, b: Brand, x: number, y: number, h: number, ink?: string) {
  for (const m of b.marks ?? []) { const w = brandWidth(m, h); drawBrand(g, m, x, y - h / 2, w, h, { fg: ink ?? (b.words ? "#ffffff" : b.ink), bg: b.bg[0], mono: !!ink }); x += w + h * (b.words ? .5 : .3); }
  if (b.words) { g.save(); g.font = b.font!; g.textAlign = "left"; g.textBaseline = "middle"; g.fillStyle = ink ?? b.ink!; g.translate(x, y); g.scale(h / 84, h / 84); g.fillText(b.words, 0, 6); g.restore(); }
}
const finish = (c: HTMLCanvasElement, keep: Keep) => { const t = keep(new THREE.CanvasTexture(c)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; t.flipY = false; return t; };

/** One long board per row, made of panels as they really are. */
export function boardsTexture(names: string[], keep: Keep) {
  const rows = 8, c = document.createElement("canvas"); c.width = 2048; c.height = rows * 128; const g = c.getContext("2d")!;
  for (let i = 0; i < rows; i++) {
    const b = BRANDS[names[i % names.length]], y = i * 128, h = b.words ? 66 : b.marks![0] === "DHL" ? 58 : 68, w = span(g, b, h); let n = Math.max(2, Math.round(2048 / (w + 120))); if (b.bg.length > 1 && n % 2) n++; const pw = 2048 / n, k = Math.min(1, (pw - 40) / w);
    for (let q = 0; q < n; q++) { g.fillStyle = b.bg[q % b.bg.length]; g.fillRect(q * pw, y, pw + 1, 128); mark(g, b, q * pw + (pw - w * k) / 2, y + 64, h * k); g.fillStyle = "rgba(0,0,0,.22)"; g.fillRect(q * pw, y, 2, 128); }
    g.fillStyle = "rgba(0,0,0,.32)"; g.fillRect(0, y, 2048, 3); g.fillRect(0, y + 125, 2048, 3);
  }
  return finish(c, keep);
}

/** The board over the start line: the sport, the title sponsor, the race. */
export function gantryTexture(official: string | undefined, site: Site, keep: Keep) {
  const { brand, name } = titleOf(official, site), b = brand ? BRANDS[brand] : null, c = document.createElement("canvas"); c.width = 2048; c.height = 224; const g = c.getContext("2d")!, bg = b?.bg[0] ?? "#15171a", light = new THREE.Color(bg).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace).l > .62 || bg === "#ffcc00" || bg === "#ffdd00", ink = light ? "#111214" : "#ffffff";
  g.fillStyle = bg; g.fillRect(0, 0, 2048, 224); g.fillStyle = "#e10600"; g.fillRect(0, 0, 330, 224); mark(g, { marks: ["F1"], bg: [] }, 60, 112, 54, "#ffffff");
  let x = 390; if (b) { const h = b.marks?.[0] === "MSC Cruises" ? 128 : 92, w = span(g, b, h), k = Math.min(1, 760 / w); mark(g, b, x, 112, h * k); x += w * k + 60; g.fillStyle = ink; g.globalAlpha = .35; g.fillRect(x - 32, 48, 4, 128); g.globalAlpha = 1; }
  g.fillStyle = ink; g.textBaseline = "middle"; const room = 2048 - x - 50; let px = 88; do { g.font = `400 ${px}px 'Special Gothic Expanded One', 'Arial Black', sans-serif`; px -= 3; } while (g.measureText(name).width > room && px > 30); g.fillText(name, x, 118); g.fillStyle = "rgba(0,0,0,.3)"; g.fillRect(0, 0, 2048, 5); g.fillRect(0, 219, 2048, 5);
  return finish(c, keep);
}

/** A sponsor's mark painted on the ground. Middle, bearing and length in model units. */
export function groundMark(g: CanvasRenderingContext2D, name: string, x: number, z: number, ang: number, long: number) {
  const b = BRANDS[name]; if (!b) return; g.save(); g.translate(x, z); g.rotate(ang); g.scale(.01, .01); const w = span(g, b, 60), k = (long * 100) / w; g.globalAlpha = .86; mark(g, b, -w * k / 2, 0, 60 * k, "#eeece6"); g.restore();
}
