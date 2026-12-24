// Liveries are painted, not modelled. The Blender script unrolls the bodywork
// flat (u runs along the car, v is the distance around the body from its
// spine), so a team's paint job is an ordinary 2D drawing: shapes, stripes,
// numbers, panel gaps. One drawing per team, original designs that borrow the
// team's colours, with its names and sponsors set in type.
//
// Body space, in metres: s = along the car (-2.4 tail .. 2.8 nose),
// d = around the body from the spine (0) down to the floor (~1.3).

export const X0 = -2.4, LEN = 5.2, GIRTH = 2.8;
// twice the detail where there's a big screen to see it
const W = typeof matchMedia !== "undefined" && matchMedia("(min-width: 900px)").matches ? 4096 : 2048, H = Math.round((W * GIRTH) / LEN / 4) * 4;
const FONT = "'Special Gothic Expanded One', system-ui, sans-serif";

export interface Paint {
  /** main body colour, second colour, accent */
  a: string; b: string; c: string;
  num: string; wing: string; flap: string; end: string; helmet: [string, string];
  rough?: number; coat?: number; metal?: number;
  /** background the car is shown against */
  room: string;
  /** what's written on the car: sidepod, rear wing, engine cover */ pod: string; aero: string; tail: string;
  /** the smaller names: beside the cockpit, then along the lower sidepod and the nose */ tub: string; more: [string, string, string];
  /** the nose cone is one moulding, so it is one colour; defaults to the body */ nose?: string;
  draw: (p: Pen) => void;
}

/** A pen that draws both flanks at once. */
export class Pen {
  constructor(public g: CanvasRenderingContext2D, public code: string, public n: string) {}
  private side(fn: () => void) {
    const { g } = this;
    for (const m of [1, -1]) { g.save(); g.setTransform(W / LEN, 0, 0, (m * H) / GIRTH, (-X0 * W) / LEN, H / 2); fn(); g.restore(); }
  }
  /** a closed smooth-cornered shape in (s, d) */
  poly(color: string | CanvasGradient, pts: [number, number][]) {
    this.side(() => { const { g } = this; g.fillStyle = color; g.beginPath(); pts.forEach(([s, d], i) => (i ? g.lineTo(s, d) : g.moveTo(s, d))); g.closePath(); g.fill(); });
  }
  /** a sweeping band between two curves, each [s, d] through three control points */
  sweep(color: string, top: [number, number][], bot: [number, number][]) {
    this.side(() => {
      const { g } = this; g.fillStyle = color; g.beginPath(); curve(g, top, true); curve(g, [...bot].reverse(), false); g.closePath(); g.fill();
    });
  }
  line(color: string, w: number, pts: [number, number][]) {
    this.side(() => { const { g } = this; g.strokeStyle = color; g.lineWidth = w; g.lineCap = "round"; g.beginPath(); curve(g, pts, true); g.stroke(); });
  }
  fade(from: string, to: string, s0: number, s1: number, d0 = 0, d1 = 1.5) {
    this.side(() => { const { g } = this; const gr = g.createLinearGradient(s0, 0, s1, 0); gr.addColorStop(0, from); gr.addColorStop(1, to); g.fillStyle = gr; g.fillRect(X0, d0, LEN, d1 - d0); });
  }
  /** text that reads correctly from each side of the car */
  text(t: string, s: number, d: number, size: number, color: string, opt: { weight?: number; slant?: number; track?: number; alpha?: number } = {}) {
    const { g } = this;
    for (const m of [1, -1]) {
      g.save();
      g.setTransform((m * W) / LEN, 0, 0, (m * H) / GIRTH, ((s - X0) * W) / LEN, H / 2 + (m * d * H) / GIRTH);
      g.transform(1, 0, -(opt.slant ?? 0), 1, 0, 0);
      g.scale(size / 100, size / 100);
      g.font = `400 100px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = color; g.globalAlpha = opt.alpha ?? 1;
      if ("letterSpacing" in g) (g as any).letterSpacing = `${opt.track ?? -3}px`;
      g.fillText(t, 0, 4);
      g.restore();
    }
  }
}

function curve(g: CanvasRenderingContext2D, p: [number, number][], move: boolean) {
  if (move) g.moveTo(p[0][0], p[0][1]); else g.lineTo(p[0][0], p[0][1]);
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)];
    g.bezierCurveTo(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6, c[0], c[1]);
  }
}

const NOSE: [number, number][] = [[2.8, 0], [2.8, .5], [2.15, .5], [2.15, 0]];

const P: Record<string, Paint> = {
  McLaren: {
    pod: "McLaren", aero: "Mastercard", tail: "Google", tub: "Google", more: ["DP World", "Dell", "OKX"],
    a: "#ff6600", b: "#1a1c20", c: "#38b6ff", num: "#1a1c20", wing: "#ff6600", flap: "#1a1c20", end: "#ff6600", helmet: ["#ff7a00", "#e8f24a"], room: "#f07400",
    draw(p) {
      p.sweep(this.b, [[-2.4, .20], [-1.5, .36], [-.7, .74], [.1, .92], [.9, .84], [1.7, .52], [2.3, .42]], [[-2.4, 1.6], [2.3, 1.6]]);
      p.line(this.c, .018, [[-2.4, .165], [-1.5, .325], [-.7, .705], [.1, .885], [.9, .805], [1.7, .485]]);
    },
  },
  Ferrari: {
    pod: "Ferrari", aero: "hp", tail: "Shell", tub: "IBM", more: ["UniCredit", "Shell", "Ray-Ban"],
    a: "#d5001c", b: "#a40016", c: "#ffffff", num: "#ffffff", wing: "#d5001c", flap: "#ffffff", end: "#d5001c", helmet: ["#ffd400", "#d5001c"], rough: .5, room: "#c4001a",
    draw(p) {
      p.sweep("#121214", [[-2.4, .82], [-1.2, .92], [.2, 1.16], [1.1, 1.0], [1.8, .70]], [[-2.4, 1.6], [1.8, 1.6]]);
      p.sweep(this.c, [[-2.4, .42], [-1.7, .50], [-.9, .60], [.42, .60]], [[-2.4, .47], [-1.7, .56], [-.9, .68], [.42, .64]]);
      p.sweep(this.c, [[-2.4, 0], [-1.5, 0], [-.6, 0]], [[-2.4, .15], [-1.5, .13], [-.6, .02]]);
    },
  },
  "Red Bull Racing": {
    pod: "Red Bull", aero: "ORACLE", tail: "Ford", tub: "Mobil 1", more: ["TAG Heuer", "Rokt", "Visa"],
    a: "#14214d", b: "#0b1330", c: "#e2132d", num: "#ffffff", wing: "#14214d", flap: "#e2132d", end: "#14214d", helmet: ["#14214d", "#ffc800"], rough: .55, coat: .35, room: "#1d2f6b", nose: "#ffc800",
    draw(p) {
      p.sweep(this.c, [[-2.2, .42], [-1.3, .52], [-.5, .70], [.42, .86]], [[-2.2, .58], [-1.3, .74], [-.5, .94], [.42, 1.0]]);
      p.sweep("#ffc800", [[-1.95, .36], [-1.2, .455], [-.4, .62], [.35, .785]], [[-1.95, .395], [-1.2, .495], [-.4, .665], [.35, .825]]);
      p.poly(this.c, [[2.27, .5], [2.27, 0], [2.14, 0], [2.14, .5]]);
    },
  },
  Mercedes: {
    pod: "PETRONAS", aero: "PETRONAS", tail: "AMG", tub: "Microsoft", more: ["CrowdStrike", "AMD", "UBS"],
    a: "#c8ccd0", b: "#0c0e10", c: "#00d7b6", num: "#0c0e10", wing: "#0c0e10", flap: "#00d7b6", end: "#0c0e10", helmet: ["#f2f2f2", "#00d7b6"], metal: .55, rough: .34, room: "#00a88f",
    draw(p) {
      p.sweep(this.b, [[.95, 0], [.72, .28], [.55, .62], [.80, 1.0], [1.5, 1.05]], [[-2.4, 0], [-2.4, 1.6], [1.5, 1.6]]);
      p.sweep(this.b, [[.9, .84], [1.5, .62], [2.3, .40], [2.8, .30]], [[.9, 1.6], [2.8, 1.6]]);
      for (let i = 0; i < 5; i++) p.line(this.c, .016 - i * .0025, [[-2.4, .30 + i * .062], [-1.4, .40 + i * .062], [-.4, .72 + i * .045], [.35, .84 + i * .03]]);
    },
  },
  "Aston Martin": {
    pod: "aramco", aero: "aramco", tail: "HONDA", tub: "Cognizant", more: ["Maaden", "Valvoline", "arm"],
    a: "#00594f", b: "#04231f", c: "#cedc00", num: "#ffffff", wing: "#00594f", flap: "#cedc00", end: "#00594f", helmet: ["#00594f", "#cedc00"], metal: .35, rough: .36, room: "#00685c",
    draw(p) {
      p.sweep(this.b, [[-2.4, .60], [-1.3, .78], [0, 1.06], [1.1, .98], [2.0, .56], [2.8, .36]], [[-2.4, 1.6], [2.8, 1.6]]);
      p.line(this.c, .020, [[-2.4, .57], [-1.3, .75], [0, 1.03], [1.1, .95], [2.0, .53], [2.8, .33]]);
      p.line(this.c, .012, [[2.8, .055], [1.9, .09], [1.0, .16], [.8, .20]]);
    },
  },
  Alpine: {
    pod: "BWT", aero: "BWT", tail: "Alpine", tub: "MSC", more: ["eToro", "Castore", "H. Moser"],
    a: "#0a5fd9", b: "#0b1230", c: "#ff7ab8", num: "#ffffff", wing: "#ff7ab8", flap: "#0a5fd9", end: "#0a5fd9", helmet: ["#0a5fd9", "#ff7ab8"], room: "#0b62d6", nose: "#ff7ab8",
    draw(p) {
      p.sweep(this.b, [[-2.4, .72], [-1, .92], [.2, 1.12], [1.2, .92], [2, .56]], [[-2.4, 1.6], [2, 1.6]]);
      p.poly(this.c, [[-2.4, 0], [-1.35, 0], [-.82, .62], [-.62, 1.02], [-1.2, 1.02], [-2.4, .86]]);
      p.poly(this.a, [[-1.62, 0], [-1.52, 0], [-.98, .70], [-.86, 1.02], [-.96, 1.02], [-1.08, .70]]);
    },
  },
  Williams: {
    pod: "Atlassian", aero: "Atlassian", tail: "Williams", tub: "Santander", more: ["Komatsu", "Duracell", "Barclays"],
    a: "#1259e0", b: "#071a52", c: "#7fd0ff", num: "#ffffff", wing: "#071a52", flap: "#7fd0ff", end: "#1259e0", helmet: ["#ffffff", "#1259e0"], room: "#1a5fe0",
    draw(p) {
      p.fade(this.b, "rgba(7,26,82,0)", -2.3, -.1);
      p.sweep(this.b, [[-2.4, .7], [-.8, .95], [.4, 1.08], [1.3, .80], [2.8, .30]], [[-2.4, 1.6], [2.8, 1.6]]);
      p.poly(this.c, [[-.95, 0], [-.80, 0], [-.10, .66], [.10, .98], [-.05, .98], [-.27, .66]]); p.poly("#ffffff", [[-.70, 0], [-.63, 0], [.07, .66], [.25, .98], [.18, .98], [-.02, .66]]);
      p.line(this.c, .014, [[2.8, .10], [2, .13], [1.1, .22]]);
    },
  },
  "Racing Bulls": {
    pod: "VISA", aero: "Visa Cash App", tail: "Ford", tub: "Cash App", more: ["HUGO", "Tudor", "Orlen"],
    a: "#f4f6fb", b: "#1c39bb", c: "#ff2d3c", num: "#1c39bb", wing: "#f4f6fb", flap: "#1c39bb", end: "#f4f6fb", helmet: ["#1c39bb", "#ffffff"], room: "#4a72ec",
    draw(p) {
      p.sweep(this.b, [[-2.4, .52], [-1.2, .66], [-.1, .98], [.9, .92], [1.8, .58]], [[-2.4, 1.6], [1.8, 1.6]]);
      p.line(this.c, .024, [[-2.4, .47], [-1.2, .61], [-.1, .93], [.9, .87], [1.8, .53]]);
      p.poly(this.b, NOSE.map(([s, d]) => [s < 2.5 ? s + .28 : s, d] as [number, number]));
      p.poly(this.b, [[-2.4, 0], [-1.75, 0], [-1.45, .4], [-2.4, .36]]);
    },
  },
  "Haas F1 Team": {
    pod: "HAAS", aero: "HAAS", tail: "GAZOO", tub: "Toyota", more: ["MoneyGram", "Singha", "Haas CNC"],
    a: "#f2f2f2", b: "#16181b", c: "#e6002b", num: "#16181b", wing: "#16181b", flap: "#e6002b", end: "#f2f2f2", helmet: ["#16181b", "#e6002b"], room: "#8d959b",
    draw(p) {
      p.poly(this.b, [[-2.4, 0], [-.92, 0], [-.42, .60], [-.05, 1.6], [-2.4, 1.6]]);
      p.poly(this.c, [[-.92, 0], [-.76, 0], [-.27, .60], [.10, 1.6], [-.05, 1.6], [-.42, .60]]);
      p.sweep(this.b, [[-.3, 1.0], [.6, 1.02], [1.4, .78], [2.8, .33]], [[-.3, 1.6], [2.8, 1.6]]);
    },
  },
  Audi: {
    pod: "Audi", aero: "Revolut", tail: "Audi", tub: "bp", more: ["adidas", "Revolut", "Audi Sport"],
    a: "#b9b7b2", b: "#101113", c: "#f50537", num: "#101113", wing: "#101113", flap: "#f50537", end: "#101113", helmet: ["#101113", "#f50537"], metal: .7, rough: .38, coat: .6, room: "#d8d4cc",
    draw(p) {
      p.poly(this.b, [[-2.4, 0], [.02, 0], [-.18, .55], [-.18, 1.6], [-2.4, 1.6]]);
      p.poly(this.c, [[-2.4, 0], [-1.30, 0], [-1.50, .55], [-1.50, 1.6], [-2.4, 1.6]]);
      p.sweep(this.b, [[-.18, 1.04], [.8, .98], [1.7, .60], [2.8, .34]], [[-.18, 1.6], [2.8, 1.6]]);
    },
  },
  Cadillac: {
    pod: "Cadillac", aero: "CADILLAC", tail: "V", tub: "TWG", more: ["Tommy Hilfiger", "Jim Beam", "GM"],
    a: "#f3f3f1", b: "#0d0e10", c: "#c9a45c", num: "#0d0e10", wing: "#0d0e10", flap: "#f3f3f1", end: "#0d0e10", helmet: ["#0d0e10", "#f3f3f1"], room: "#5b6168",
    draw(p) {
      p.sweep(this.b, [[-2.4, 0], [-1.6, .10], [-.6, .42], [.3, .80], [1.2, .74], [2.1, .42], [2.8, .26]], [[-2.4, 1.6], [2.8, 1.6]]);
      p.line(this.c, .013, [[-2.0, 0], [-1.45, .10], [-.55, .39], [.3, .765], [1.2, .705], [2.1, .39], [2.8, .23]]);
    },
  },
  "Kick Sauber": {
    pod: "KICK", aero: "KICK", tail: "Stake", tub: "Stake", more: ["Everdome", "Sauber", "Pirelli"],
    a: "#101312", b: "#070808", c: "#19e019", num: "#19e019", wing: "#101312", flap: "#19e019", end: "#19e019", helmet: ["#19e019", "#101312"], room: "#14b814", nose: "#19e019",
    draw(p) {
      p.poly(this.c, [[-2.4, 0], [-1.45, 0], [-1.0, .5], [-.45, .88], [-.45, 1.05], [-1.3, .85], [-2.4, .75]]);
      for (let i = 0; i < 4; i++) p.poly(this.c, [[-1.32 + i * .17, 0], [-1.25 + i * .15, 0], [-.72 + i * .15, .58], [-.30 + i * .15, .90], [-.35 + i * .15, .90], [-.80 + i * .15, .58]]);
    },
  },
  AlphaTauri: {
    pod: "AlphaTauri", aero: "AlphaTauri", tail: "Honda", tub: "Orlen", more: ["HRC", "Casio", "Buzz"],
    a: "#f1f4f7", b: "#16283f", c: "#5e8faa", num: "#ffffff", wing: "#16283f", flap: "#f1f4f7", end: "#16283f", helmet: ["#16283f", "#ffffff"], room: "#3f6c86",
    draw(p) { p.poly(this.b, [[-2.4, 0], [.1, 0], [-.2, .5], [-.35, 1.6], [-2.4, 1.6]]); p.sweep(this.b, [[-.4, .98], [.8, .92], [1.8, .52], [2.8, .3]], [[-.4, 1.6], [2.8, 1.6]]); },
  },
  "Alfa Romeo": {
    pod: "Alfa Romeo", aero: "Alfa Romeo", tail: "Sauber", tub: "Stake", more: ["Orlen", "Puma", "Sauber"],
    a: "#a5122a", b: "#0f0f11", c: "#ffffff", num: "#ffffff", wing: "#0f0f11", flap: "#a5122a", end: "#a5122a", helmet: ["#a5122a", "#ffffff"], metal: .3, rough: .4, room: "#9b1c33",
    draw(p) { p.poly(this.b, [[-2.4, 0], [-1.0, 0], [-.35, .7], [.1, 1.6], [-2.4, 1.6]]); p.sweep(this.b, [[-.2, 1.0], [.8, .92], [2.8, .3]], [[-.2, 1.6], [2.8, 1.6]]); },
  },
};
P.RB = P["Racing Bulls"];

export const paintFor = (team: string): Paint => P[team] ?? P.McLaren;
export const roomFor = (team: string) => paintFor(team).room;

/** Ink that reads on a colour. */
export function inkOn(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
  const l = .2126 * r + .7152 * g + .0722 * b;
  return 1.05 / (l + .05) >= 3.4 ? "#ffffff" : "#0d2129";
}

function canvas(w: number, h: number) { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; }

/** The whole body, both flanks. */
export function bodyCanvas(team: string, code: string, n: number) {
  const t = paintFor(team), c = canvas(W, H), g = c.getContext("2d")!;
  g.fillStyle = t.a; g.fillRect(0, 0, W, H);
  const p = new Pen(g, code, String(n));
  t.draw(p);
  p.poly(t.nose ?? t.a, [[2.8, 0], [2.8, 1.4], [2.27, 1.4], [2.27, 0]]);
  // ---- number on the engine cover, sponsors where a real car carries them
  const put = (txt: string, x: number, d: number, size: number, max: number, o: { weight?: number; track?: number } = {}) => p.text(txt, x, d, Math.min(size, max / (txt.length * .58)), sampleInk(g, x, d), { slant: .16, weight: 820, track: -2, ...o });
  put(String(n), -1.02, .285, .30, 9, { weight: 900 });
  put(t.pod, -.10, .700, .150, 1.02, { weight: 860 });
  put(t.tub, 1.00, .42, .098, .50); put(t.tail, -1.64, .215, .085, .40, { track: 0 });
  put(t.more[0], -.92, .640, .060, .40); put(t.more[1], .02, .905, .058, .34); put(t.more[2], 1.56, .335, .055, .30);
  p.text(code, .62, .20, .050, sampleInk(g, .62, .20), { slant: .16, weight: 800, track: 6 });
  const nose = sampleInk(g, 1.75, .0);
  // across the nose, read from the front
  g.save(); g.setTransform(0, -H / GIRTH, W / LEN, 0, ((1.98 - X0) * W) / LEN, H / 2); g.scale(.0019, .0019);
  g.font = `400 100px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = nose; g.fillText(String(n), 0, 6); g.restore();
  // ---- panel gaps, fasteners, louvres: the detail that gives the body its scale
  const gap = "rgba(0,0,0,.42)", hi = "rgba(255,255,255,.16)";
  const seam = (pts: [number, number][]) => { p.line(gap, .0042, pts); p.line(hi, .0022, pts.map(([s, d]) => [s + .0035, d + .0035] as [number, number])); };
  seam([[2.27, 0], [2.255, .2], [2.27, .55]]);                                   // nose cone joint
  seam([[1.28, 0], [1.29, .14]]); seam([[1.29, .14], [.84, .17]]); seam([[.84, 0], [.84, .17]]); // vanity panel
  seam([[-.30, .20], [-.62, .33], [-1.25, .42], [-2.0, .40]]);                 // engine cover split
  seam([[-.62, .33], [-.66, .7], [-.70, 1.1]]);                                  // sidepod to cover
  seam([[.40, .62], [-.1, .66], [-.66, .7]]);
  seam([[-1.45, 0], [-1.47, .18], [-1.46, .41]]);
  for (const [a, b, d0, d1] of [[2.27, 2.27, .06, .46]] as const) for (let i = 0; i < 6; i++) dot(p, a + (b - a) * (i / 5) - .03, d0 + (d1 - d0) * (i / 5));
  for (let i = 0; i < 9; i++) dot(p, -.42 - i * .19, .245 + Math.min(.13, i * .028) + .075);
  for (let i = 0; i < 6; i++) dot(p, .30 - i * .17, .635 + i * .013);
  for (let i = 0; i < 7; i++) p.poly("rgba(0,0,0,.78)", [[-.80 - i * .085, .545 + i * .006], [-.845 - i * .085, .550 + i * .006], [-.895 - i * .085, .655 + i * .002], [-.850 - i * .085, .650 + i * .002]]);
  p.poly("rgba(0,0,0,.8)", [[.02, .50], [-.02, .50], [-.02, .525], [.02, .525]]);
  return c;
}
function dot(p: Pen, s: number, d: number) { p.line("rgba(0,0,0,.5)", .013, [[s, d], [s + .0001, d]]); p.line("rgba(255,255,255,.3)", .006, [[s, d], [s + .0001, d]]); }

/** White or near-black, whichever reads on what is already painted there. */
function sampleInk(g: CanvasRenderingContext2D, s: number, d: number) {
  const x = ((s - X0) / LEN) * W, y = H / 2 + (d * H) / GIRTH;
  const px = g.getImageData(Math.max(0, x - 40), Math.max(0, y - 12), 80, 24).data;
  let r = 0, gg = 0, b = 0; for (let i = 0; i < px.length; i += 4) { r += px[i]; gg += px[i + 1]; b += px[i + 2]; }
  const k = px.length / 4, hex = "#" + [r, gg, b].map((v) => Math.round(v / k).toString(16).padStart(2, "0")).join("");
  return inkOn(hex);
}

export function endplateCanvas(team: string, front: boolean) {
  const t = paintFor(team), c = canvas(512, front ? 240 : 560), g = c.getContext("2d")!;
  g.fillStyle = t.end; g.fillRect(0, 0, c.width, c.height);
  if (front) { g.fillStyle = t.flap; g.beginPath(); g.moveTo(0, 0); g.lineTo(190, 0); g.lineTo(60, 240); g.lineTo(0, 240); g.fill(); }
  else { g.fillStyle = t.flap; g.beginPath(); g.moveTo(0, 0); g.lineTo(512, 0); g.lineTo(512, 60); g.lineTo(0, 150); g.fill(); }
  return c;
}
export function flapCanvas(team: string) {
  const t = paintFor(team), c = canvas(1024, 160), g = c.getContext("2d")!;
  g.fillStyle = t.flap; g.fillRect(0, 0, 1024, 160);
  g.fillStyle = inkOn(t.flap); g.font = `400 96px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle"; g.translate(512, 78); g.fillText(t.aero, 0, 6, 940);
  return c;
}

/** Tyre wall: compound rings and lettering bent round the rim. */
export function tyreCanvas(color: string, compound: string) {
  const S = 1024, c = canvas(S, S), g = c.getContext("2d")!, m = S / 2, px = (r: number) => (r / .74) * S;
  g.fillStyle = "#17181a"; g.fillRect(0, 0, S, S); g.translate(m, m);
  // the tread: every point across its width samples this outer ring, so scuffs drawn here run straight across the tyre
  g.lineWidth = px(.03); g.strokeStyle = "#29292a"; g.beginPath(); g.arc(0, 0, px(.360), 0, 7); g.stroke();
  for (let i = 0, a = 0; i < 260; i++) { a += .012 + ((i * 7919) % 97) / 4200; const v = 34 + ((i * 104729) % 23); g.strokeStyle = `rgba(${v + 8},${v + 6},${v + 4},.55)`; g.beginPath(); g.arc(0, 0, px(.360), a, a + .006 + ((i * 31) % 11) / 900); g.stroke(); }
  g.strokeStyle = "#0e0f10"; g.lineWidth = 2; for (const r of [.262, .285, .322]) { g.beginPath(); g.arc(0, 0, px(r), 0, 7); g.stroke(); }
  g.strokeStyle = color; g.lineWidth = px(.0085);
  for (let q = 0; q < 2; q++) { g.beginPath(); g.arc(0, 0, px(.318), q * Math.PI + .62, q * Math.PI + Math.PI - .62); g.stroke(); }
  g.fillStyle = color; g.textAlign = "center"; g.textBaseline = "middle";
  const arc = (text: string, mid: number, r: number, size: number, sp: number) => {
    g.font = `400 ${size}px ${FONT}`; const w = [...text].map((ch) => g.measureText(ch).width + sp), tot = w.reduce((a, b) => a + b, 0); let a = mid - tot / 2 / r;
    [...text].forEach((ch, i) => { a += w[i] / 2 / r; g.save(); g.rotate(a); g.translate(0, -r); g.fillText(ch, 0, 0); g.restore(); a += w[i] / 2 / r; });
  };
  arc("PIRELLI", 0, px(.297), 66, 7); arc(/inter|wet/i.test(compound) ? "CINTURATO" : "P ZERO", Math.PI, px(.297), 62, 7);
  return c;
}
