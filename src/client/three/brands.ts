import { LOGOS, type Logo } from "./brands.data";

// Real sponsor and team marks as vector paths, for liveries, garage signs and trackside boards. The paths come from
// scripts/brands.py. Names are typed below as plain strings: BRANDS["Shell"], BRANDS["Red Bull"], …
export interface Brand { w: number; h: number; fg: string; bg: string; layers: Logo[3] }
const H = 240;
export const BRANDS: Record<string, Brand> = Object.fromEntries(Object.entries(LOGOS).map(([k, [w, fg, bg, layers]]) => [k, { w, h: H, fg, bg, layers }]));

const cache = new Map<string, Path2D>();
const path = (d: string) => { let p = cache.get(d); if (!p) cache.set(d, (p = new Path2D(d[0] === "e" ? d.slice(1) : d))); return p; };
/** Width of a logo drawn `h` high. */
export const brandWidth = (name: string, h: number) => { const b = BRANDS[name]; return b ? (b.w / H) * h : 0; };
export interface BrandInk {
  fg?: string; bg?: string;
  /** Fill the box with the background colour first. */ box?: boolean;
  /** Draw every layer in fg, even the ones with their own colour; white details on a coloured mark take bg instead, so pass the wall's colour. */ mono?: boolean;
  /** Outline colour and width (in logo units, 240 = the logo's height). */ line?: string; lineWidth?: number;
  align?: "left" | "center" | "right";
}
/** Draw a brand to fit inside the box, centred, never stretched. Returns the box the logo really fills. */
export function drawBrand(c: CanvasRenderingContext2D, name: string, x: number, y: number, w: number, h: number, o: BrandInk = {}): [number, number, number, number] {
  const b = BRANDS[name]; if (!b) { if (import.meta.env?.DEV) console.warn("no brand", name); return [x, y, 0, 0]; }
  if (o.box) { c.fillStyle = o.bg ?? b.bg; c.fillRect(x, y, w, h); }
  const k = Math.min(w / b.w, h / H), bw = b.w * k, bh = H * k, bx = o.align === "left" ? x : o.align === "right" ? x + w - bw : x + (w - bw) / 2, by = y + (h - bh) / 2;
  c.save(); c.translate(bx, by); c.scale(k, k); c.lineJoin = "round";
  if (o.line) { c.strokeStyle = o.line; c.lineWidth = o.lineWidth ?? 24; for (const l of b.layers) c.stroke(path(typeof l === "string" ? l : l[1])); }
  for (const l of b.layers) {
    const [col, d] = typeof l === "string" ? [o.fg ?? b.fg, l] : [l[0] === "bg" || (o.mono && l[0] === "#ffffff") ? (o.bg ?? b.bg) : o.mono ? (o.fg ?? b.fg) : l[0], l[1]], p = path(d);
    c.fillStyle = col; c.fill(p, d[0] === "e" ? "evenodd" : "nonzero");
    if (typeof l !== "string" && l[0] === "bg") { c.strokeStyle = col; c.lineWidth = 14; c.stroke(p); }
  }
  c.restore(); return [bx, by, bw, bh];
}

/** One texture with many boards in it. `uv(name)` gives [u0, v0, u1, v1] with v up, as three.js expects. */
export function boardAtlas(names: string[], o: { cellW?: number; cellH?: number; cols?: number; pad?: number } = {}) {
  const cw = o.cellW ?? 512, ch = o.cellH ?? 96, cols = o.cols ?? Math.max(1, Math.min(names.length, Math.floor(2048 / cw))), rows = Math.ceil(names.length / cols), pad = o.pad ?? .2;
  const canvas = document.createElement("canvas"); canvas.width = cols * cw; canvas.height = rows * ch; const c = canvas.getContext("2d")!;
  names.forEach((n, i) => {
    const x = (i % cols) * cw, y = Math.floor(i / cols) * ch, b = BRANDS[n];
    c.fillStyle = b?.bg ?? "#101113"; c.fillRect(x, y, cw, ch); drawBrand(c, n, x + ch * pad, y + ch * pad, cw - ch * pad * 2, ch * (1 - pad * 2));
  });
  // half a pixel in, so neighbours never bleed
  const uv = (n: string): [number, number, number, number] => { const i = Math.max(0, names.indexOf(n)), x = (i % cols) * cw, y = Math.floor(i / cols) * ch; return [(x + .5) / canvas.width, 1 - (y + ch - .5) / canvas.height, (x + cw - .5) / canvas.width, 1 - (y + .5) / canvas.height]; };
  return { canvas, uv };
}

type Piece = string | [string, BrandInk];
/** rows of [relative height, pieces side by side] */
type Lockup = [number, ...Piece[]][];
export interface TeamMark {
  /** The full 2026 entry name with title sponsor. */ entry: string;
  /** What the team is called in short. */ short: string;
  /** The emblem on its own (a BRANDS name). */ emblem: string;
  /** The wordmark on its own (a BRANDS name). */ wordmark: string;
  /** Title partner. */ title: string;
  /** Ink and wall colour of the team's garage fascia, and a second colour. */ ink: string; wall: string; accent: string;
  /** The team's own arrangement of emblem, partner and words. */ lockup: Lockup;
  /** The same for a long, low sign, one line high. */ strip: Piece[];
}
const W = "#ffffff", K = "#101113";
export const TEAM_MARKS: Record<string, TeamMark> = {
  "Mercedes": { entry: "Mercedes-AMG PETRONAS Formula One Team", short: "Mercedes", emblem: "Mercedes", wordmark: "AMG", title: "Petronas", ink: W, wall: "#0b0c0d", accent: "#00a19b", lockup: [[1.5, "Mercedes"], [.26, ["AMG", { fg: W }]], [.32, ["Petronas", { fg: "#00a19b" }]], [.17, "Formula One Team"]], strip: ["Mercedes", ["AMG", { fg: W }], ["Petronas", { fg: "#00a19b" }], "Formula One Team"] },
  "Ferrari": { entry: "Scuderia Ferrari HP", short: "Ferrari", emblem: "SF shield", wordmark: "Scuderia Ferrari", title: "HP", ink: W, wall: "#c1001a", accent: "#ffd800", lockup: [[1.5, "SF shield"], [.42, "Scuderia Ferrari", "HP badge"]], strip: ["SF shield", "Scuderia Ferrari", "HP badge"] },
  "McLaren": { entry: "McLaren Mastercard F1 Team", short: "McLaren", emblem: "Speedmark", wordmark: "McLaren", title: "Mastercard", ink: "#ff8000", wall: "#17181a", accent: "#ff8000", lockup: [[.8, "McLaren"], [.34, "Mastercard", ["Formula 1 Team", { fg: W }]]], strip: ["McLaren", "Mastercard", ["Formula 1 Team", { fg: W }]] },
  "Red Bull Racing": { entry: "Oracle Red Bull Racing", short: "Red Bull", emblem: "Bulls", wordmark: "Red Bull", title: "Oracle", ink: W, wall: "#0a1533", accent: "#ffc906", lockup: [[.6, ["Oracle", { fg: W }]], [.64, ["Red Bull", { line: W, lineWidth: 26 }], "Bulls"], [.26, "Racing wide"]], strip: ["Oracle", ["Red Bull", { line: W, lineWidth: 26 }], "Bulls", "Racing"] },
  "Aston Martin": { entry: "Aston Martin Aramco Formula One Team", short: "Aston Martin", emblem: "Aston Martin", wordmark: "Aston wordmark", title: "Aramco", ink: W, wall: "#00594f", accent: "#cedc00", lockup: [[.7, "Aston Martin", "Aramco"], [.24, "Formula One Team"]], strip: ["Aston Martin", "Aramco", "Formula One Team"] },
  "Williams": { entry: "Atlassian Williams F1 Team", short: "Williams", emblem: "Williams", wordmark: "Williams wordmark", title: "Atlassian", ink: W, wall: "#0a2bd0", accent: "#5cc6ff", lockup: [[1, "Williams"], [.36, "Atlassian"], [.36, "Williams wordmark", "F1 Team"]], strip: ["Williams", "Atlassian", "Williams wordmark", "F1 Team"] },
  "Racing Bulls": { entry: "Visa Cash App Racing Bulls Formula One Team", short: "Racing Bulls", emblem: "RB", wordmark: "Racing Bulls", title: "Visa", ink: W, wall: "#1634b9", accent: "#00d632", lockup: [[1.3, "RB"], [.36, "Visa", ["Cash App", { fg: W }]], [.18, "Formula One Team"]], strip: ["RB", "Visa", ["Cash App", { fg: W }], "Racing Bulls"] },
  "Haas F1 Team": { entry: "TGR Haas F1 Team", short: "Haas", emblem: "Haas emblem", wordmark: "Haas", title: "TGR", ink: K, wall: "#f4f4f2", accent: "#e6002b", lockup: [[1.1, "Haas emblem"], [.50, "TGR"], [.20, "Haas F1 Team"]], strip: ["Haas emblem", "TGR", "Haas F1 Team"] },
  "Audi": { entry: "Audi Revolut F1 Team", short: "Audi", emblem: "Audi", wordmark: "Audi Revolut", title: "Revolut", ink: W, wall: "#121315", accent: "#f50537", lockup: [[.8, "Audi"], [.32, "Audi Revolut"]], strip: ["Audi", "Audi Revolut"] },
  "Alpine": { entry: "BWT Alpine Formula One Team", short: "Alpine", emblem: "Alpine A", wordmark: "Alpine wordmark", title: "BWT", ink: W, wall: "#0b2c74", accent: "#ff5fb0", lockup: [[.9, "Alpine A"], [.24, "Alpine wordmark"], [.30, "BWT drop", "BWT"], [.17, "Formula One Team"]], strip: ["Alpine A", "Alpine wordmark", "BWT", "Formula One Team"] },
  "Cadillac": { entry: "Cadillac Formula 1 Team", short: "Cadillac", emblem: "Cadillac", wordmark: "Cadillac wordmark", title: "TWG", ink: W, wall: "#0e0f11", accent: "#c9ccd1", lockup: [[1, "Cadillac"], [.32, "Cadillac wordmark"], [.17, "Formula 1 Team"]], strip: ["Cadillac", "Cadillac wordmark", "Formula 1 Team"] },
  // earlier grids, for the replays
  "Kick Sauber": { entry: "Stake F1 Team Kick Sauber", short: "Kick Sauber", emblem: "Kick", wordmark: "Kick", title: "Stake", ink: "#53fc18", wall: "#0b0c0d", accent: "#53fc18", lockup: [[.7, "Stake"], [.5, ["Kick", { fg: "#53fc18" }]]], strip: ["Stake", ["Kick", { fg: "#53fc18" }], "F1 Team"] },
  "AlphaTauri": { entry: "Scuderia AlphaTauri", short: "AlphaTauri", emblem: "AlphaTauri", wordmark: "AlphaTauri", title: "Orlen", ink: W, wall: "#16283f", accent: W, lockup: [[.5, "AlphaTauri"]], strip: ["AlphaTauri"] },
  "Alfa Romeo": { entry: "Alfa Romeo F1 Team", short: "Alfa Romeo", emblem: "Alfa Romeo", wordmark: "Alfa Romeo", title: "Stake", ink: W, wall: "#8f1d2c", accent: W, lockup: [[.8, "Alfa Romeo"], [.22, "F1 Team"]], strip: ["Alfa Romeo", "F1 Team"] },
};
/** Spellings used by the data feeds. */
const ALIAS: Record<string, string> = { "RB": "Racing Bulls", "Haas": "Haas F1 Team", "Red Bull": "Red Bull Racing", "Sauber": "Kick Sauber", "Alpine F1 Team": "Alpine" };
export const teamMark = (team: string): TeamMark | undefined => TEAM_MARKS[team] ?? TEAM_MARKS[ALIAS[team] ?? ""];

/** Formula 1's 2026 partners, from the partner strip on formula1.com (read 24 December 2026): the global partners first, then
 *  the official ones we have a mark for. LVMH stands behind Louis Vuitton, TAG Heuer and Moet. */
export const SERIES: string[] = ["Pirelli", "Aramco", "AWS", "Lenovo", "DHL", "Qatar Airways", "MSC Cruises", "Salesforce", "Heineken", "Louis Vuitton", "TAG Heuer", "Crypto.com", "American Express", "Santander", "Allwyn", "Globant", "Pepsi", "KitKat", "Paramount+"];
/** Each team's partners, most prominent first. Every name is on the team's own partner page (read 24 December 2026) or, for
 *  McLaren and Ferrari, readable on the 2026 car itself in formula1.com's pictures. */
export const PARTNERS: Record<string, string[]> = {
  "McLaren": ["Mastercard", "Gemini", "OKX", "Dell Technologies", "Cisco", "DP World", "Allwyn", "Workday", "Hilton", "Okta"],
  "Mercedes": ["Petronas", "CrowdStrike", "Microsoft", "INEOS", "Adidas", "Snapdragon", "TeamViewer", "Solera", "WhatsApp", "SAP"],
  "Red Bull Racing": ["Oracle", "Ford", "TAG Heuer", "Rokt", "Mobil 1", "Visa", "Carlyle", "AT&T", "Gate", "1Password"],
  "Ferrari": ["HP", "Shell", "UniCredit", "IBM", "CEVA", "Ray-Ban", "Peroni", "Richard Mille", "Bitdefender", "Puma"],
  "Williams": ["Atlassian", "Komatsu", "Barclays", "Kraken", "Claude", "Duracell", "Gulf", "Keeper", "BNY", "Betway"],
  "Racing Bulls": ["Visa", "Cash App", "Red Bull", "Tudor", "HUGO", "Ford", "Mobil 1", "Neft", "Octave", "Dynatrace"],
  "Aston Martin": ["Aramco", "Honda", "Maaden", "CoreWeave", "Cognizant", "Valvoline", "Boss", "ServiceNow", "Coinbase", "Pepperstone"],
  "Haas F1 Team": ["TGR", "Playn Go", "Orion180", "Ruckus", "FIX", "Mphasis", "Singha", "Zoomex", "Castore"],
  "Audi": ["Revolut", "Visit Qatar", "bp word", "Castrol", "Adidas", "Nexo", "NinjaOne", "Gillette", "Hyatt", "Libertex"],
  "Alpine": ["BWT", "Eni", "MSC Cruises", "Moser", "Avature", "Castore", "Modo", "Businessolver", "Delphi", "Trak Racer"],
  "Cadillac": ["TWG AI", "GM", "Claro", "Core Scientific", "IFS", "Jim Beam", "Tenneco", "Tommy"],
};

const has = (o: BrandInk, m: TeamMark, bg?: string): BrandInk => ({ fg: m.ink, bg: bg ?? m.wall, ...o });
const own = new Set(["SF shield", "HP badge", "Mastercard", "Bulls", "Red Bull", "BWT", "BWT drop", "Haas emblem", "Audi"]);
/** The team's sign, fitted into the box: its stacked lockup, or one line when the box is long and low. */
export function drawTeamSign(c: CanvasRenderingContext2D, team: string, x: number, y: number, w: number, h: number, o: { fg?: string; bg?: string; box?: boolean; strip?: boolean } = {}) {
  const m = teamMark(team); if (!m) return;
  if (o.box) { c.fillStyle = o.bg ?? m.wall; c.fillRect(x, y, w, h); }
  const name = (p: Piece) => (typeof p === "string" ? p : p[0]), ink = (p: Piece): BrandInk => { const q = typeof p === "string" ? {} : p[1], n = name(p); return has(own.has(n) && !q.fg ? { ...q, fg: BRANDS[n]?.fg } : q, o.fg ? { ...m, ink: o.fg } : m, o.bg); };
  // in one line, emblems stand full height and words sit lower, as on a real fascia
  const tall = new Set(["Mercedes", "SF shield", "Aston Martin", "Williams", "RB", "Haas emblem", "Cadillac", "HP badge", "Bulls", "Alpine A", "Audi", "Mastercard"]);
  const size = (n: string) => (tall.has(n) ? 1 : BRANDS[n] && BRANDS[n].w > 2600 ? .34 : .48);
  const rows: Lockup = o.strip ?? w / h > 4.5 ? [[1, ...m.strip]] : m.lockup, one = rows.length === 1 && rows[0].length > 2;
  const gapY = .16, H0 = rows.reduce((a, r) => a + r[0], 0) + gapY * (rows.length - 1);
  const wide = (r: Lockup[0]) => { const ps = r.slice(1) as Piece[]; return ps.reduce((a, p) => a + brandWidth(name(p), r[0] * (one ? size(name(p)) : 1)), 0) + (ps.length - 1) * r[0] * (one ? .42 : .45); };
  const k = Math.min(h / H0, w / Math.max(...rows.map(wide))); let cy = y + (h - H0 * k) / 2;
  for (const r of rows) {
    let cx = x + (w - wide(r) * k) / 2; const rh = r[0] * k;
    for (const p of r.slice(1) as Piece[]) { const s = one ? size(name(p)) : 1, bw = brandWidth(name(p), rh * s); drawBrand(c, name(p), cx, cy + (rh * (1 - s)) / 2, bw, rh * s, ink(p)); cx += bw + rh * (one ? .42 : .45); }
    cy += rh + gapY * k;
  }
}
