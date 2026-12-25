// The paint shop. The Blender script unrolls the bodywork flat, so a team's livery is an ordinary drawing. Shapes and
// logos are placed as you see them from the side of the car, in metres: x forward (front axle 1.70, rear -1.70), z up from
// the ground. The pen looks up where that point lies on the skin, so an edge drawn straight here is straight on the car.
//
// The alpha of these canvases is a material mask: 1 = painted, .5 = bare carbon (see `surface` in car.ts).
import { BRANDS, brandWidth, drawBrand, type BrandInk } from "./brands";
import { BOX, FIN, GIRTH, HALO_LEN, LEN, RECT, ROUND, SHEET, SPINE, X0 } from "./skin.data";
import { SKINS, type Skin } from "./skins";

const DESK = typeof matchMedia === "undefined" || matchMedia("(min-width: 900px)").matches;
/** pixels per metre on the body, and the size of the trim sheet */
export const RES = { K: DESK ? 640 : 372, trim: DESK ? 1536 : 1024 };
export type Pt = [number, number];
export type Side = "R" | "L";
export const CARBON = "carbon";
const CLOTH = "rgba(50,51,54,.5)", FIN_TOP = GIRTH / 2 - .012, FIN_CUT = 1.46, LOW = 1.45;
export const FONT = "400 100px 'Special Gothic Expanded One', Arial, sans-serif", PLAIN = "700 100px Arial, sans-serif";

export function canvas(w: number, h: number) { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t, clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const col = (x: number) => clamp((x + 1.66) / .04, 0, ROUND.length - 1.001);
const along = (t: number[], x: number) => { const i = col(x), k = Math.floor(i); return lerp(t[k], t[k + 1], i - k) / 1000; };
export const spine = (x: number) => along(SPINE, x), finTop = (x: number) => along(FIN, x);
/** Distance round the skin from the spine to the point seen at height z. */
export function round(x: number, z: number) {
  const top = spine(x); if (z >= top) return top - z;
  const i = col(x), k = Math.floor(i), j = clamp((z - .05) / .025, 0, ROUND[0].length - 1.001), q = Math.floor(j), f = j - q;
  // between the last measured height and the spine the distance runs out to nothing
  const at = (r: number) => { const a = ROUND[r][q], b = ROUND[r][q + 1], z0 = 50 + 25 * q; return (b === 0 && a > 0 ? a * (1 - clamp((z * 1000 - z0) / Math.max(1, SPINE[r] - z0), 0, 1)) : lerp(a, b, f)) / 1000; };
  return lerp(at(k), at(k + 1), i - k);
}
/** A smooth run of points through the ones given. */
export function C(...p: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)];
    for (let k = 0; k < 10; k++) { const t = k / 10, t2 = t * t, t3 = t2 * t; out.push([0, 1].map((q) => .5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t2 + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t3)) as Pt); }
  }
  out.push(p[p.length - 1]); return out;
}
type G = CanvasRenderingContext2D;
export type Ink = string | ((g: G) => CanvasGradient | CanvasPattern | string);
/** Fill the current path; bare carbon replaces what is there and lowers the alpha. */
function ink(g: G, color: Ink) {
  if (color === CARBON) { g.globalCompositeOperation = "destination-out"; g.fillStyle = "#000"; g.fill(); g.globalCompositeOperation = "destination-over"; g.fillStyle = CLOTH; g.fill(); g.globalCompositeOperation = "source-over"; }
  else { g.fillStyle = typeof color === "string" ? color : color(g); g.fill(); }
}
export const fade = (x0: number, x1: number, ...stops: [number, string][]): Ink => (g) => { const k = g.createLinearGradient(x0, 0, x1, 0); stops.forEach(([t, c]) => k.addColorStop(t, c)); return k; };

/** Race numbers, in one of the digit styles from brands.list.py. */
const gapOf = (n: string, i: number) => (i ? (n[i - 1] === "1" || n[i] === "1" ? 26 : 20) : 0);
export const numWidth = (style: string, n: string, h: number) => [...n].reduce((a, d, i) => a + (BRANDS[`#${style}${d}`]?.w ?? 0) + gapOf(n, i), 0) * h / 240;
export function drawNumber(g: G, style: string, n: string, x: number, y: number, h: number, o: BrandInk = {}) { for (const pass of o.line ? [0, 1] : [1]) { let px = x; [...n].forEach((d, i) => { const b = `#${style}${d}`; px += (gapOf(n, i) * h) / 240; const w = brandWidth(b, h); drawBrand(g, b, px, y, w, h, pass ? { ...o, line: undefined } : { ...o, fg: o.line, mono: true }); px += w; }); } }

export interface Mark extends BrandInk {
  alpha?: number; /** rise per metre forward */ slope?: number; side?: Side; /** z is a distance round the skin from the spine */ skin?: boolean; /** on the shark fin */ fin?: boolean; /** on the body and carried on up the fin */ tall?: boolean;
  /** force the height instead of keeping the logo's own proportions */ h?: number; /** shear, for italics */ slant?: number; /** turn, in radians (plates only) */ turn?: number; /** a picture, not lettering: mirrored on the left so that it faces forward on both sides */ flip?: boolean;
}
export interface TextMark extends Mark { font?: string; track?: number }
const missing = (n: string) => { if (import.meta.env?.DEV) console.warn("no brand", n); };
const measure = canvas(4, 4).getContext("2d")!;
function textBox(t: string, font: string, track: number) { measure.font = font; if ("letterSpacing" in measure) (measure as any).letterSpacing = `${track}px`; const k = measure.measureText(t); return { l: k.actualBoundingBoxLeft, a: k.actualBoundingBoxAscent, w: Math.max(1, k.actualBoundingBoxLeft + k.actualBoundingBoxRight), h: Math.max(1, k.actualBoundingBoxAscent + k.actualBoundingBoxDescent) }; }
/** Text whose capitals are exactly `h` high, from its top-left corner. */
function drawText(g: G, t: string, h: number, o: TextMark) {
  const font = o.font ?? FONT, b = textBox(t, font, o.track ?? 0), k = h / b.h; g.save(); g.scale(k, k); g.font = font; if ("letterSpacing" in g) (g as any).letterSpacing = `${o.track ?? 0}px`; g.lineJoin = "round"; g.textBaseline = "alphabetic";
  if (o.line) { g.strokeStyle = o.line; g.lineWidth = o.lineWidth ?? 12; g.strokeText(t, b.l, b.a); } g.fillStyle = o.fg ?? "#fff"; g.fillText(t, b.l, b.a); g.restore();
}
const textW = (t: string, h: number, o: TextMark) => { const b = textBox(t, o.font ?? FONT, o.track ?? 0); return (b.w * h) / b.h; };

/** Draws on the unrolled body. */
export class Pen {
  K = RES.K; W: number; H: number; c: HTMLCanvasElement; g: G;
  constructor(public code: string, public n: string, base: Ink) {
    this.W = Math.round(LEN * this.K); this.H = Math.round(GIRTH * this.K); this.c = canvas(this.W, this.H); this.g = this.c.getContext("2d")!;
    const g = this.g; g.save(); g.setTransform(this.K, 0, 0, this.K, -X0 * this.K, this.H / 2); g.beginPath(); g.rect(X0, -GIRTH, LEN, 2 * GIRTH); ink(g, base); g.restore();
  }
  /** Run a drawing in skin space (metres along, metres round) for each flank asked for. */
  private flank(side: Side | undefined, fn: (m: number) => void) { const { g } = this; for (const m of side === "R" ? [1] : side === "L" ? [-1] : [1, -1]) { g.save(); g.setTransform(this.K, 0, 0, m * this.K, -X0 * this.K, this.H / 2); fn(m); g.restore(); } }
  private trace(pts: Pt[], map: (x: number, z: number) => number, close: boolean) {
    const { g } = this, n = pts.length; let first = true; g.beginPath();
    for (let i = 0; i < (close ? n : n - 1); i++) {
      const a = pts[i], b = pts[(i + 1) % n], k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / .012));
      for (let j = 0; j < k; j++) { const x = lerp(a[0], b[0], j / k), d = map(x, lerp(a[1], b[1], j / k)); first ? g.moveTo(x, d) : g.lineTo(x, d); first = false; }
    }
    if (close) g.closePath(); else g.lineTo(pts[n - 1][0], map(...pts[n - 1]));
  }
  private zone(fin: boolean, fn: () => void) { const { g } = this; g.save(); g.beginPath(); if (fin) g.rect(X0, FIN_CUT, LEN, 1); else g.rect(X0, 0, LEN, LOW); g.clip(); fn(); g.restore(); }
  private onFin = (x: number, z: number) => FIN_TOP - (z - spine(x));
  /** Side view to skin: the same point as [x, distance round]. */
  at(x: number, z: number): Pt { return [x, round(x, z)]; }
  /** A closed shape seen from the side, on the body and on the fin above it. */
  shape(color: Ink, pts: Pt[], o: { side?: Side; only?: "body" | "fin" } = {}) {
    this.flank(o.side, () => { if (o.only !== "fin") this.zone(false, () => { this.trace(pts, round, true); ink(this.g, color); }); if (o.only !== "body") this.zone(true, () => { this.trace(pts, this.onFin, true); ink(this.g, color); }); });
  }
  /** A line seen from the side; w in metres. */
  line(color: string, w: number, pts: Pt[], o: { side?: Side; cap?: CanvasLineCap; only?: "body" | "fin" } = {}) {
    this.flank(o.side, () => { const { g } = this; g.strokeStyle = color; g.lineWidth = w; g.lineCap = o.cap ?? "butt"; g.lineJoin = "round"; if (o.only !== "fin") this.zone(false, () => { this.trace(pts, round, false); g.stroke(); }); if (o.only !== "body") this.zone(true, () => { this.trace(pts, this.onFin, false); g.stroke(); }); });
  }
  /** A shape laid out on the skin itself: x along, d round from the spine. For the tops of the nose, pods and cover. */
  skin(color: Ink, pts: Pt[], o: { side?: Side } = {}) { this.flank(o.side, () => this.zone(false, () => { this.trace(pts, (_x, d) => d, true); ink(this.g, color); })); }
  skinLine(color: string, w: number, pts: Pt[], o: { side?: Side; cap?: CanvasLineCap } = {}) { this.flank(o.side, () => this.zone(false, () => { const { g } = this; g.strokeStyle = color; g.lineWidth = w; g.lineCap = o.cap ?? "butt"; g.lineJoin = "round"; this.trace(pts, (_x, d) => d, false); g.stroke(); })); }
  /** Anything repeated (stars, dots, blocks), clipped to a shape. Units are metres in skin space; m = 1 right flank, -1 left. */
  fillWith(clip: Pt[], fn: (g: G, m: number) => void, o: { side?: Side; skin?: boolean; fin?: boolean } = {}) { this.flank(o.side, (m) => this.zone(!!o.fin, () => { this.trace(clip, o.skin ? (_x, d) => d : o.fin ? this.onFin : round, true); this.g.clip(); fn(this.g, m); })); }

  /** Lay a flat drawing (w x h metres) on the flank, centred on (x, z), following the body along its length. */
  stamp(x: number, z: number, w: number, h: number, draw: (c: G, w: number, h: number) => void, o: Mark = {}) {
    const K = this.K, pad = Math.ceil((.012 + (o.line ? ((o.lineWidth ?? 24) / 240) * h : 0) + Math.abs(o.slant ?? 0) * h * .5) * K), ow = Math.ceil(w * K) + 2 * pad, oh = Math.ceil(h * K) + 2 * pad, off = canvas(ow, oh), c = off.getContext("2d")!; c.translate(pad, pad);
    if (o.slant) c.transform(1, 0, -o.slant, 1, (o.slant * h * K) / 2, 0); draw(c, w * K, h * K);
    for (const fin of o.tall ? [false, true] : [!!o.fin]) {
      const D = (px: number) => { const zz = z + (o.slope ?? 0) * (px - x); return o.skin ? zz : fin ? this.onFin(px, zz) : round(px, zz); };
      for (const m of o.side === "R" ? [1] : o.side === "L" ? [-1] : [1, -1]) {
        const { g } = this, f = o.flip ? 1 : m; g.save(); g.setTransform(1, 0, 0, m, (x - X0) * K, this.H / 2); g.beginPath(); if (fin) g.rect(-LEN * K, FIN_CUT * K, 2 * LEN * K, K); else g.rect(-LEN * K, o.skin ? -K : 0, 2 * LEN * K, LOW * K + (o.skin ? K : 0)); g.clip();
        g.globalAlpha = o.alpha ?? 1; g.setTransform(f, 0, 0, m, (x - X0) * K, this.H / 2);
        if (w < .22) { const s = (D(x + w * .4) - D(x - w * .4)) / (w * .8); g.translate(0, D(x) * K); g.rotate(Math.atan(f * s)); g.drawImage(off, -ow / 2, -oh / 2); }
        else {
          // bent along its length in short strips, each sheared to meet the next one
          const at = (u: number) => D(x + (f * (u - ow / 2)) / K) * K; let d0 = at(0);
          for (let u = 0; u < ow; u += 6) { const n = Math.min(6, ow - u), d1 = at(u + n), k = (d1 - d0) / n; g.save(); g.transform(1, k, 0, 1, u - ow / 2, d0 - oh / 2); g.drawImage(off, u, 0, Math.min(n + 1, ow - u), oh, 0, 0, Math.min(n + 1, ow - u), oh); g.restore(); d0 = d1; }
        }
        g.restore();
      }
    }
  }
  /** Decals are cut to look right from the side, so on a leaning panel they are a little taller than the drawing. */
  private lean(x: number, z: number, h: number, o: Mark) { return o.skin || o.fin || o.tall ? 1 : clamp((round(x, z - h / 2) - round(x, z + h / 2)) / h, 1, 1.3); }
  /** The rim of the sidepod's mouth, swept back towards the wheel. */
  lip(color: string, w: number, topOnly = false) { this.skinLine(color, w, ([[.765, .34], [.755, .40], [.69, .53], [.61, .68], [.585, .76], [.555, .84], [.535, .93], [.53, .99]] as Pt[]).slice(0, topOnly ? 5 : 8)); }
  logo(name: string, x: number, z: number, w: number, o: Mark = {}) {
    const b = BRANDS[name]; if (!b) return missing(name); const h = o.h ?? (w * b.h) / b.w, k = o.h ? 1 : this.lean(x, z, h, o); if (k > 1.02) o = { ...o, h: h * k };
    this.decal(name, b, x, z, w, o.h ?? h, o);
  }
  private decal(name: string, b: (typeof BRANDS)[string], x: number, z: number, w: number, h: number, o: Mark) {
    this.stamp(x, z, w, h, (c, pw, ph) => { if (o.h) { c.scale(pw / b.w, ph / b.h); drawBrand(c, name, 0, 0, b.w, b.h, o); } else drawBrand(c, name, 0, 0, pw, ph, o); }, o);
  }
  /** Text with capitals h metres high. */
  text(t: string, x: number, z: number, h: number, o: TextMark = {}) { this.stamp(x, z, textW(t, h, o), h, (c, _w, ph) => drawText(c, t, ph, o), o); }
  num(style: string, x: number, z: number, h: number, o: Mark = {}) { this.stamp(x, z, numWidth(style, this.n, h), h, (c, _w, ph) => drawNumber(c, style, this.n, 0, 0, ph, o), o); }
  /** A mark stretched to fill w x h pixels, for use inside `stamp`. */
  art(g: G, name: string, w: number, h: number, o: Mark) { const b = BRANDS[name]; if (!b) return missing(name); g.save(); g.scale(w / b.w, h / b.h); drawBrand(g, name, 0, 0, b.w, b.h, o); g.restore(); }
  /** An ellipse on the skin at (x, d), on both sides of the centre line. */
  ellipse(x: number, d: number, rx: number, ry: number, fill: string, line?: string, w = .005) { const { g, K } = this; g.save(); g.setTransform(K, 0, 0, K, (x - X0) * K, this.H / 2); g.beginPath(); g.ellipse(0, d, rx, ry, 0, 0, Math.PI * 2); g.fillStyle = fill; g.fill(); if (line) { g.strokeStyle = line; g.lineWidth = w; g.stroke(); } g.restore(); }
  /** Across the top of the nose, read from the front of the car. */
  private front(x: number, d: number, fn: (g: G, K: number) => void) { const { g, K } = this; g.save(); g.setTransform(0, -1, 1, 0, (x - X0) * K, this.H / 2 - d * K); fn(g, K); g.restore(); }
  over(name: string, x: number, w: number, o: Mark = {}) { const b = BRANDS[name]; if (!b) return missing(name); this.front(x, 0, (g, K) => { const pw = w * K, ph = o.h ? o.h * K : (pw * b.h) / b.w; g.globalAlpha = o.alpha ?? 1; drawBrand(g, name, -pw / 2, -ph / 2, pw, ph, o); }); }
  overNum(style: string, x: number, h: number, o: Mark = {}) { this.front(x, 0, (g, K) => drawNumber(g, style, this.n, (-numWidth(style, this.n, h) * K) / 2, (-h * K) / 2, h * K, o)); }
  overText(t: string, x: number, h: number, o: TextMark = {}) { this.front(x, 0, (g, K) => { g.translate((-textW(t, h, o) * K) / 2, (-h * K) / 2); drawText(g, t, h * K, o); }); }
}

type Cell = keyof typeof RECT;
/** One box on the trim sheet; coordinates are metres on the part. */
export class Plate {
  constructor(public g: G, public x: number, public y: number, public w: number, public h: number, private bx: readonly number[], public flip: boolean) {}
  px(x: number, z: number): Pt { const [x0, x1, t, b] = this.bx, u = (x - x0) / (x1 - x0); return [this.x + (this.flip ? 1 - u : u) * this.w, this.y + ((t - z) / (t - b)) * this.h]; }
  /** pixels per unit across */ get k() { return this.w / Math.abs(this.bx[1] - this.bx[0]); }
  private path(pts: Pt[]) { this.g.beginPath(); pts.forEach((p, i) => { const q = this.px(...p); i ? this.g.lineTo(...q) : this.g.moveTo(...q); }); }
  fill(color: Ink) { this.g.beginPath(); this.g.rect(this.x, this.y, this.w, this.h); ink(this.g, color); }
  shape(color: Ink, pts: Pt[]) { this.path(pts); this.g.closePath(); ink(this.g, color); }
  line(color: string, w: number, pts: Pt[]) { this.path(pts); this.g.strokeStyle = color; this.g.lineWidth = w * this.k; this.g.stroke(); }
  private put(x: number, z: number, o: Mark, fn: (g: G, k: number) => void) { const { g } = this, [cx, cy] = this.px(x, z); g.save(); g.globalAlpha = o.alpha ?? 1; g.translate(cx, cy); g.rotate((this.flip ? -1 : 1) * (o.turn ?? 0)); fn(g, this.k); g.restore(); }
  logo(name: string, x: number, z: number, w: number, o: Mark = {}) { const b = BRANDS[name]; if (!b) return missing(name); this.put(x, z, o, (g, k) => { const pw = w * k, ph = o.h ? o.h * k : (pw * b.h) / b.w; drawBrand(g, name, -pw / 2, -ph / 2, pw, ph, o); }); }
  text(t: string, x: number, z: number, h: number, o: TextMark = {}) { this.put(x, z, o, (g, k) => { g.translate((-textW(t, h, o) * k) / 2, (-h * k) / 2); drawText(g, t, h * k, o); }); }
  num(style: string, n: string, x: number, z: number, h: number, o: Mark = {}) { this.put(x, z, o, (g, k) => drawNumber(g, style, n, (-numWidth(style, n, h) * k) / 2, (-h * k) / 2, h * k, o)); }
  stamp(x: number, z: number, w: number, h: number, draw: (g: G, w: number, h: number) => void, o: Mark = {}) { this.put(x, z, o, (g, k) => { if (this.flip) g.scale(-1, 1); g.translate((-w * k) / 2, (-h * k) / 2); draw(g, w * k, h * k); }); }
  dot(color: Ink, x: number, z: number, r: number) { const { g } = this; g.beginPath(); g.arc(...this.px(x, z), r * this.k, 0, 7); ink(g, color); }
}
/** The trim sheet: wings, endplates, floor boards, wheel covers, halo, mirrors and the helmet. */
export class Trim {
  k = RES.trim / SHEET; c = canvas(RES.trim, RES.trim); g: G = this.c.getContext("2d")!;
  constructor(public code: string, public n: string) { this.g.fillStyle = CLOTH; this.g.fillRect(0, 0, RES.trim, RES.trim); }
  private cell(name: Cell, box: readonly number[], flip: boolean, fn: (p: Plate) => void) { const [x, y, w, h] = RECT[name].map((v) => v * this.k), { g } = this; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); fn(new Plate(g, x, y, w, h, box, flip)); g.restore(); }
  /** Rear endplate, front endplate or floor board seen from the side: the drawing is mirrored for the left of the car, the lettering is not. */
  side(part: "rwep" | "fwep" | "board", fn: (p: Plate, side: Side) => void, only?: Side) { for (const s of ["R", "L"] as Side[]) if (!only || only === s) this.cell((part + s) as Cell, BOX[part], s === "L", (p) => fn(p, s)); }
  /** A wing seen from the front ("rwF", "fw") or from behind ("rwB"): across (+ to the reader's right), then x along the car. */
  wing(part: "rwF" | "rwB" | "fw", fn: (p: Plate) => void) { this.cell(part, BOX[part], false, fn); }
  /** Wheel cover, in metres from the hub. */
  ring(fn: (g: G) => void) { const [x, y, w, h] = RECT.ring.map((v) => v * this.k), { g } = this; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x + w / 2, y + h / 2); g.scale(w / .475, h / .475); fn(g); g.restore(); }
  /** Names bent round the wheel cover: r from the hub, h high. */
  words(names: string[], r: number, h: number, fg: string, turn = 0) {
    this.ring((g) => names.forEach((n, i) => {
      const bw = brandWidth(n, 60), off = canvas(bw + 8, 68), o = off.getContext("2d")!; drawBrand(o, n, 4, 4, bw, 60, { fg, mono: true }); const k = h / 60, a = turn + (i * Math.PI * 2) / names.length;
      for (let u = 0; u < off.width; u += 3) { g.save(); g.rotate(a + ((u + 1.5 - off.width / 2) * k) / r); g.drawImage(off, u, 0, 4, 68, -2 * k, -r - 34 * k, 4 * k, 68 * k); g.restore(); }
    }));
  }
  /** The halo as a band: metres from its front centre (+ to the reader's right), then turns round the tube: 0 outer face, .25 top. */
  halo(fn: (p: Plate) => void) { this.cell("halo", [-HALO_LEN / 2, HALO_LEN / 2, .5, -.5], false, fn); }
  mirror(fn: (p: Plate) => void) { this.cell("mirror", [-.108, .108, .0355, -.0355], false, fn); }
  /** Helmet: degrees round from the front (+ to the reader's right), then degrees of height (90 = crown). */
  helmet(fn: (p: Plate) => void) { this.cell("helmet", [-180, 180, 90, -60], false, fn); }
  /** everything painted that has no box of its own, and the undersides */
  plain(color: Ink, dark: Ink = CARBON) { this.cell("plain", [0, 1, 1, 0], false, (p) => p.fill(color)); this.cell("dark", [0, 1, 1, 0], false, (p) => p.fill(dark)); }
}

const skinFor = (team: string): Skin => SKINS[team] ?? SKINS.McLaren;
/** Does this car carry the yellow camera housing? One of each team's two cars does. */
export const camera = (team: string, n: number) => skinFor(team).yellow === n;
export const covered = (team: string) => !!skinFor(team).cover;
/** The whole body: both flanks and the fin. */
export function bodyCanvas(team: string, code: string, n: number) { const s = skinFor(team), p = new Pen(code, String(n), s.base); s.body(p); details(p, s); return p.c; }
export function trimCanvas(team: string, code: string, n: number) { const s = skinFor(team), t = new Trim(code, String(n)); s.trim(t); return t.c; }

/** Panel gaps, fasteners and the small print every car carries. */
function details(p: Pen, s: Skin) {
  if (s.tip) p.skin(s.tip, [[2.915, 0], [3, 0], [3, 1.4], [2.915, 1.4]]);
  const gap = "rgba(0,0,0,.55)", hi = "rgba(255,255,255,.13)", small = s.small ?? "#ffffff";
  const seam = (pts: Pt[], skin = false) => { for (const [c, w, o] of [[gap, .0032, 0], [hi, .0020, .003]] as const) { const q = pts.map(([a, b]) => [a + o, b + (skin ? o : -o) * .7] as Pt); skin ? p.skinLine(c, w, q) : p.line(c, w, q); } };
  const bolt = (x: number, z: number, skin = false) => { for (const [c, w, o] of [["rgba(0,0,0,.5)", .010, 0], ["rgba(255,255,255,.35)", .005, -.001]] as const) { const q: Pt[] = [[x + o, z], [x + o + .0004, z]]; skin ? p.skinLine(c, w, q, { cap: "round" }) : p.line(c, w, q, { cap: "round" }); } };
  seam([[2.20, 0], [2.20, .11], [2.215, .26], [2.20, .46]], true); seam([[1.30, 0], [1.30, .12], [1.02, .145], [1.02, 0]], true);
  seam([[-.36, .985], [-.52, .80], [-.92, .70], [-1.60, .565]]); seam([[-.52, .80], [-.60, .50], [-.66, .20]]); seam([[-1.16, .74], [-1.18, .40]]); seam([[.52, .22], [.40, .30], [-.1, .235], [-.66, .20]]);
  for (let i = 0; i < 10; i++) bolt(-.56 - i * .105, lerp(.775, .575, i / 9) + .010 * Math.sin((i / 9) * Math.PI));
  for (let i = 0; i < 6; i++) { bolt(2.172, .02 + i * .052, true); if (i < 4) bolt(1.32, .02 + i * .03, true); }
  // rescue marks beside the cockpit: extinguisher, then the electrical cut-off
  const [rx, rz] = s.rescue ?? [.02, .80];
  if (!s.ownE) p.stamp(rx, rz, .042, .042, (g, w) => { g.fillStyle = "#d8141c"; g.beginPath(); g.arc(w / 2, w / 2, w / 2, 0, 7); g.fill(); g.strokeStyle = g.fillStyle = "#fff"; g.lineWidth = w * .06; g.beginPath(); g.arc(w / 2, w / 2, w * .42, 0, 7); g.stroke(); g.font = `700 ${w * .62}px Arial, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("E", w / 2, w * .54); });
  p.stamp(rx + .055, rz, .046, .040, (g, w, h) => { const tri = (c: string, q: number[][]) => { g.fillStyle = c; g.beginPath(); q.forEach(([x, y], i) => (i ? g.lineTo(x * w, y * h) : g.moveTo(x * w, y * h))); g.closePath(); g.fill(); }; tri("#ffffff", [[.5, -.06], [1.05, 1.03], [-.05, 1.03]]); tri("#1556d6", [[.5, .05], [.95, .96], [.05, .96]]); tri("#ff3b1f", [[.56, .3], [.38, .66], [.5, .66], [.44, .92], [.64, .56], [.52, .56]]); });
  p.logo("FIA", -1.12, .285, .060, { fg: small }); p.text("LIFT HERE", -.02, .205, .011, { fg: small, font: PLAIN, alpha: .8 }); p.text("NO STEP", .30, .60, .010, { fg: small, font: PLAIN, alpha: .7 });
  p.stamp(2.62, .235, .040, .040, (g, w) => { g.strokeStyle = "#ffd400"; g.lineWidth = w * .13; g.beginPath(); g.arc(w * .5, w * .42, w * .28, -2.2, 2.4); g.stroke(); });
}

/** The steering-wheel screen. */
export function screenCanvas(code: string) {
  const c = canvas(256, 144), g = c.getContext("2d")!, F = "'Special Gothic', Arial, sans-serif"; g.fillStyle = "#020304"; g.fillRect(0, 0, 256, 144);
  for (let i = 0; i < 15; i++) { g.fillStyle = i < 5 ? "#18d05a" : i < 10 ? "#e8202a" : "#3158ff"; g.globalAlpha = i < 11 ? 1 : .18; g.fillRect(8 + i * 16.2, 6, 12, 9); } g.globalAlpha = 1;
  g.fillStyle = "#fff"; g.textAlign = "center"; g.font = `700 72px ${F}`; g.fillText("7", 128, 96); g.font = `700 20px ${F}`; g.fillText("287", 48, 54); g.fillText(code, 208, 54);
  g.fillStyle = "#19d3c5"; g.fillRect(10, 112, 150, 9); g.fillStyle = "#ffb000"; g.fillRect(10, 126, 92, 9); g.fillStyle = "#a8b0b8"; g.font = `600 15px ${F}`; g.fillText("+0.214", 210, 122); g.fillText("ERS 74", 48, 82); g.fillText("BB 56.5", 208, 82);
  return c;
}

/** Tyre wall: the maker's name and the tyre's name opposite each other, with chequered bands in the compound's colour between them. */
export function tyreCanvas(color: string, compound: string) {
  const S = DESK ? 1024 : 512, c = canvas(S, S), g = c.getContext("2d")!, px = (r: number) => (r / .74) * S, wet = /inter|wet/i.test(compound), R = .2935;
  g.fillStyle = "#1a1a1b"; g.fillRect(0, 0, S, S); g.translate(S / 2, S / 2);
  const arc = (r: number, w: number, k: string, a = 0, b = 7) => { g.strokeStyle = k; g.lineWidth = px(w); g.beginPath(); g.arc(0, 0, px(r), a, b); g.stroke(); };
  for (const [r, w, k] of [[.236, .004, "#0d0d0e"], [.246, .0016, "#2b2b2c"], [.262, .0014, "#101011"], [.3235, .0018, "#0f0f10"], [.330, .0012, "#2a2a2b"], [.338, .002, "#101011"]] as const) arc(r, w, k);
  const bend = (name: string, mid: number, h: number) => {
    const bw = brandWidth(name, px(h)), off = canvas(bw + 8, px(h) + 8), o = off.getContext("2d")!; drawBrand(o, name, 4, 4, bw, px(h), { fg: color, mono: true });
    for (let i = 0; i < off.width; i += 2) { g.save(); g.rotate(mid + (i + 1 - off.width / 2) / px(R)); g.drawImage(off, i, 0, 3, off.height, -1.5, -px(R) - off.height / 2, 3, off.height); g.restore(); }
  };
  bend("Pirelli", 0, .040); bend(wet ? "Cinturato" : "P Zero", Math.PI, .038);
  // between the names: a chequered flag that runs out into a tapering stripe
  for (const a0 of [-.80, Math.PI - .80]) {
    for (let i = 0; i < 11; i++) for (let j = 0; j < 3; j++) if ((i + j) % 2 === 0) { const a = a0 + i * .042; arc(R + (j - 1) * .0072, .0070, color, a, a + .042); }
    for (let i = 0; i < 40; i++) { const t = i / 40, a = a0 + .47 + t * 1.13, w = .0216 * (1 - t) ** .8 + .003; arc(R + .0108 - w / 2, w, color, a, a + .030); }
  }
  g.fillStyle = "#3a3a3b"; g.textAlign = "center"; g.textBaseline = "middle"; g.font = `600 ${px(.0085)}px Arial, sans-serif`;
  const small = (t: string, mid: number) => [...t].forEach((ch, i) => { g.save(); g.rotate(mid + (i - t.length / 2) * .026); g.fillText(ch, 0, -px(.254)); g.restore(); });
  small("FOR RACING PURPOSES ONLY", .9); small("MADE IN ROMANIA", -2.2); small("C025", 2.5);
  return c;
}
