// The 2026 liveries, one entry per team, drawn from pictures of the real cars (launch photos and the side views on
// formula1.com). Positions are metres as seen from the side: x forward (axles at +-1.70), z up. See paintshop.ts for the pen.
import { C, CARBON, fade, type Ink, type Pen, type Plate, type Pt, type Trim } from "./paintshop";
import { helmet } from "./helmets";

export interface Skin {
  base: Ink; /** car number with the yellow camera housing */ yellow?: number; /** ink of the small print */ small?: string; /** the very end of the nose */ tip?: Ink; /** where the rescue marks sit */ rescue?: Pt; /** the car draws its own fire mark */ ownE?: boolean; /** closed wheel covers over the spokes */ cover?: boolean;
  body(p: Pen): void; trim(t: Trim): void;
}
const W = "#ffffff", K = "#0c0d0f";
/** the same thing on both halves of a wing; s = +1 on the reader's right */
const both = (fn: (s: number) => void) => { fn(-1); fn(1); };
/** wing logos follow the sweep: main plane, then flaps */
const SWEEP = .34, FLAP = .30;
const band = (g: CanvasRenderingContext2D, color: string | CanvasGradient, r0: number, r1: number) => { g.strokeStyle = color; g.lineWidth = r1 - r0; g.beginPath(); g.arc(0, 0, (r0 + r1) / 2, 0, Math.PI * 2); g.stroke(); };
const wheels = (t: Trim, color: string) => t.ring((g) => { g.fillStyle = color; g.fillRect(-.24, -.24, .48, .48); });
const halo = (t: Trim, color: Ink, fn?: (p: Plate) => void) => t.halo((p) => { p.fill(color); fn?.(p); });

export const SKINS: Record<string, Skin> = {
  Ferrari: {
    base: "#b8000d", yellow: 44, cover: true, ownE: true, rescue: [-.06, .80], tip: "#b8000d",
    body(p) {
      // white over the airbox, the engine cover and the cockpit sides, with a thin white line outside it
      const back = C([-1.02, 1.05], [-1.0, .84], [-.95, .765], [-.86, .700]).map(([x, z]) => p.at(x, z)), edge = [...back, ...C(back[back.length - 1], [-.72, .43], [-.50, .440], [-.20, .385], [.15, .335], [.50, .318], [.86, .270], [1.05, .185])];
      p.shape(W, [[-1.02, .80], [-1.02, 1.2], [.2, 1.2], [.2, .70], [-.8, .70]], { only: "fin" }); p.skin(W, [...edge, [1.05, 0], [-1.02, 0]]);
      p.line(W, .009, [[-1.052, 1.05], [-1.045, .90], [-1.032, .82]], { only: "fin" }); p.skinLine(W, .009, edge.map(([x, d], i) => { const q = edge[Math.min(edge.length - 1, i + 1)], r = edge[Math.max(0, i - 1)], u = q[0] - r[0], v = q[1] - r[1], l = Math.hypot(u, v) || 1; return [x - (v / l) * .026, d + (u / l) * .026] as Pt; }));
      // everything below the shoulder line is bare carbon
      p.shape(CARBON, [...C([2.95, .02], [2.2, .10], [1.60, .27], [1.20, .50], [.70, .56], [.58, .555]), ...C([.50, .52], [.42, .44], [.32, .345], [.14, .285], [-.10, .268], [-.98, .245]), [-1.02, .25], [-1.12, .33], [-1.24, .47], [-1.70, .44], [-2.5, .4], [-2.5, 0], [2.95, 0]]);
      p.num("italic", -1.45, .825, .150, { fg: W, fin: true, slant: .10 }); p.logo("UniCredit", -1.28, .565, .38, { fg: K, line: W, lineWidth: 46 });
      p.logo("HP", -.56, .845, .29); p.logo("ZCG", -.24, .945, .13, { fg: "#2a2b2d" }); p.stamp(-.31, .84, .045, .045, (g, w) => { g.strokeStyle = g.fillStyle = "#b8000d"; g.lineWidth = w * .07; g.beginPath(); g.arc(w / 2, w / 2, w * .44, 0, 7); g.stroke(); g.font = `600 ${w * .6}px Arial`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("E", w / 2, w * .54); });
      p.logo("IBM", -.18, .735, .135, { fg: "#6d7175" }); p.logo("ZYN", .03, .725, .135);
      p.logo("CEVA", -.39, .42, .39, { fg: W }); p.logo("Shell", .11, .455, .24); p.logo("Puma", .35, .52, .085, { fg: W });
      p.logo("Ferrari shield", .90, .597, .044); p.logo("Richard Mille", 1.13, .586, .31, { fg: W, slope: -.02 }); p.logo("OMR", 1.12, .465, .175, { fg: "#c9ccd0" });
      p.skin(W, [[1.02, 0], [1.40, 0], [1.37, .095], [1.02, .150]]); p.skinLine(W, .008, [[1.02, .172], [1.39, .112], [1.425, .10], [1.425, 0]]);
      p.over("Peroni", 1.20, .20, { fg: K }); p.over("Bitdefender", 1.52, .17); p.over("ZYN", 1.61, .20, { fg: W }); p.overNum("italic", 1.745, .115); p.over("Shell", 1.93, .165); p.over("IBM", 2.065, .125, { fg: W }); p.over("BingX", 2.155, .135, { fg: W }); p.over("WHOOP", 2.245, .15, { fg: W }); p.over("Pirelli", 2.325, .145, { fg: W, mono: true }); p.over("Genesys", 2.405, .14, { fg: W }); p.over("UniCredit", 2.52, .15, { fg: K, line: W, lineWidth: 46 }); p.over("Ferrari shield", 2.80, .030);
    },
    trim(t) {
      t.plain("#b8000d"); wheels(t, "#0e0f10");
      t.side("rwep", (p) => { p.fill(CARBON); p.logo("Shell V-Power", -2.165, .845, .42, { fg: W }); p.logo("Peroni", -2.17, .71, .29, { fg: W }); });
      t.side("fwep", (p) => { p.fill(CARBON); p.logo("UniCredit", 2.38, .205, .36, { fg: W }); });
      t.side("board", (p) => { p.fill(CARBON); p.logo("Ambipar", .77, .27, .34, { fg: W }); });
      t.wing("fw", (p) => { p.fill(CARBON); both((s) => { p.logo("Ray-Ban", s * .44, 2.68, .30, { fg: W, turn: -s * SWEEP }); p.logo("Shell V-Power", s * .30, 2.53, .27, { fg: W, turn: -s * FLAP }); p.logo("HP", s * .36, 2.375, .085, { turn: -s * FLAP }); }); });
      t.wing("rwF", (p) => { p.fill(CARBON); both((s) => p.logo("HP", s * .29, -2.225, .125)); });
      t.wing("rwB", (p) => { p.fill("#1446d2"); p.logo("IBM", 0, -2.20, .36, { fg: W }); });
      halo(t, CARBON, (p) => { p.shape(W, [[-.10, .5], [.10, .5], [.10, 0], [-.10, 0]]); p.logo("HP", 0, .16, .033); both((s) => { p.logo("DXC", s * .30, .05, .13, { fg: W }); p.logo(s > 0 ? "IBM" : "Shell", s * .17, .18, s > 0 ? .07 : .034, { fg: W }); p.logo("Bitdefender", s * .60, .08, .17, { fg: W }); p.text(t.code, s * .43, .02, .016, { fg: W }); }); });
      t.mirror((p) => { p.fill("#b8000d"); p.logo("ZYN", 0, 0, .10, { fg: W }); }); helmet(t);
    },
  },

  McLaren: {
    base: "#ff7c00", yellow: 1, small: "#1c1d1f", tip: "#202224",
    body(p) {
      const D = "#202224";
      // the dark band over the engine cover, and the sidepod below its shoulder
      p.shape(D, [[-1.56, 1.02], [-1.52, .885], [-1.07, .425], [-.84, .275], [-.80, .05], [1.2, .05], [1.2, .30], [.62, .50], [.30, .565], [.11, .565], [-.20, .565], [-.58, .885], [-.67, 1.02], [-.70, 1.2]]);
      p.shape("#ff7c00", [[-1.12, .43], [-1.02, .425], [-.70, .30], [-.80, .272], [-1.5, .24], [-1.5, .43]]);
      p.skin(D, [...C([.80, .335], [.50, .345], [.15, .37], [-.12, .455], [-.36, .478], [-.62, .485]), ...C([-.60, .84], [-.25, .87], [.10, .84], [.45, .79], [.80, .74])]);
      p.skin("#ff7c00", [...C([-.21, .845], [.10, .80], [.40, .755], [.62, .70]), p.at(.60, .545), p.at(.46, .492), p.at(.30, .465), p.at(.13, .447), p.at(.11, .447)]);
      p.shape("#0f6f78", [[-.67, 1.2], [-.67, 1.0], [-.615, .905], [-.36, .885], [-.05, .872], [.1, .872], [.1, 1.2]]);
      p.shape(D, [...C([1.40, .46], [1.75, .37], [2.10, .30], [2.42, .255], [2.62, .24]), [2.66, .40], [3.0, .4], [3.0, .05], [1.2, .05], [.78, .30], [.78, .49]]);
      p.skin(D, [[2.62, 0], [2.95, 0], [2.95, 1], [2.55, 1], [2.55, .16], [2.67, .07]]);
      p.shape((g) => { const k = g.createLinearGradient(.72, 0, 1.36, 0); k.addColorStop(0, "#241a6e"); k.addColorStop(.45, "#2a1f86"); k.addColorStop(1, "#1b1450"); return k; }, [[.74, .595], [1.27, .545], [1.37, .475], [1.30, .445], [.76, .475]]);
      p.logo("Allwyn", -.40, .945, .35, { fg: W }); p.logo("Gemini", -.86, .745, .62, { fg: W, slope: .15 });
      p.logo("Dell Technologies", -1.36, .595, .24, { fg: "#151617" }); p.logo("Cisco", .01, .725, .21, { fg: "#151617" }); p.logo("OKX", -.33, .43, .37, { fg: W, slope: .10 }); p.logo("Mastercard", -.70, .375, .172);
      p.logo("Velo", .20, .545, .32, { fg: "#151617", slope: .02 }); p.logo("Richard Mille", 1.03, .625, .35, { fg: "#2a2b2d", slope: -.02 }); p.logo("DP World", 1.03, .528, .44, { fg: W, slope: -.04 }); p.logo("Jack Daniels", 2.30, .325, .24, { fg: "#17181a", slope: -.30 });
      p.over("Hilton", 1.40, .105, { fg: K }); p.overNum("round", 1.60, .12, { fg: K }); p.over("Dell", 1.84, .15, { fg: K }); p.over("Deloitte", 1.99, .135, { fg: K }); p.over("Webex", 2.09, .13, { fg: K }); p.over("Rubrik", 2.19, .13, { fg: K }); p.over("DeWalt", 2.285, .135, { fg: K }); p.over("Pirelli", 2.37, .135, { fg: K, mono: true }); p.over("Gemini star", 2.555, .085); p.over("Speedmark", 2.73, .085);
    },
    trim(t) {
      t.plain("#ff7c00");
      // Chrome's colours run round the wheel cover
      t.ring((g) => { g.fillStyle = "#0d0e10"; g.fillRect(-.24, -.24, .48, .48); const k = g.createConicGradient(-Math.PI / 2, 0, 0); for (const [a, c] of [[0, "#4a86f7"], [.36, "#2f7bf5"], [.45, "#1fb866"], [.62, "#35c04a"], [.70, "#b9d428"], [.755, "#ffcf1f"], [.80, "#ff7a1f"], [.845, "#ee3b34"], [.90, "#8a4fd0"], [.95, "#4a86f7"], [1, "#4a86f7"]] as const) k.addColorStop(a, c); band(g, k, .160, .2265); });
      t.side("rwep", (p) => { p.fill(CARBON); p.shape("#ff7c00", [[-2.5, 1], [-1.8, 1], [-1.8, .67], [-2.1, .675], [-2.5, .735]]); p.logo("Dropbox", -2.17, .82, .44, { fg: "#17181a" }); p.logo("Groq", -2.17, .60, .27, { fg: W }); });
      t.side("fwep", (p) => { p.fill(CARBON); p.shape("#ff7c00", [[2.0, .5], [2.36, .5], [2.75, .25], [2.72, .155], [2.0, .145]]); p.logo("Workday", 2.27, .235, .24, { fg: "#2b2c2e", mono: true }); });
      t.side("board", (p) => { p.fill(CARBON); p.logo("Speedmark", .77, .30, .20); });
      t.wing("fw", (p) => { p.fill(CARBON); both((s) => { p.shape("#ff7c00", [[s * .30, 2.80], [s * .62, 2.70], [s * .62, 2.52], [s * .30, 2.62]]); p.logo("Oneflight", s * .46, 2.665, .26, { fg: "#17181a", turn: -s * SWEEP }); p.logo("Mastercard", s * .40, 2.43, .14, { turn: -s * FLAP }); }); });
      t.wing("rwF", (p) => { p.fill("#ff7c00"); both((s) => p.logo("OKX", s * .29, -2.24, .36, { fg: K })); p.logo("New Money App", 0, -2.02, .80, { fg: K }); });
      t.wing("rwB", (p) => { p.fill("#17181a"); p.logo("McLaren", 0, -2.20, .46, { fg: W, mono: true }); });
      halo(t, "#17181a", (p) => { p.logo("Mastercard", 0, .16, .05); both((s) => { p.logo("Okta", s * .56, .04, .11, { fg: W }); p.logo("Iron Mountain", s * .36, .04, .15, { fg: W }); p.text(t.code, s * .22, .06, .014, { fg: W }); }); });
      t.mirror((p) => { p.fill("#0f6f78"); p.logo("Allwyn", 0, 0, .12, { fg: W }); }); helmet(t);
    },
  },

  Mercedes: {
    base: "#0d0f11", yellow: 12, tip: "#b9bec2",
    body(p) {
      const S = "#b9bec2", T = "#00c4ae";
      // silver over the pods, cut by dark bars that lean back
      p.skin(fade(-1.15, .5, [0, "#8c9296"], [.35, S], [1, "#ced2d5"]), [...C([.60, .40], [.40, .335], [.1, .352], [-.3, .425], [-.7, .462], [-1.08, .50]), ...C([-1.10, .60], [-.75, .70], [-.40, .80], [0, .84], [.30, .80], [.60, .70])]);
      for (const [x, w] of [[-1.02, .085], [-.80, .080], [-.575, .078], [-.335, .078], [-.09, .076]] as const) p.skin("#0d0f11", [[x + .16, .30], [x + .16 + w, .30], [x - .20 + w, .90], [x - .20, .90]]);
      // the turquoise swoosh under it, wrapping the inlet
      p.shape(T, [...C([-1.20, .345], [-.60, .45], [-.10, .508], [.12, .545], [.30, .592], [.44, .614], [.62, .63]), ...C([.62, .575], [.44, .560], [.33, .530], [.16, .475], [-.05, .445], [-.45, .425], [-.8, .398], [-1.20, .345])]);
      p.lip(T, .11, true);
      // the nose: silver on top and down the cockpit side, edged in turquoise
      p.skin(S, [[.98, 0], [2.95, 0], [2.95, .10], [2.62, .085], [2.2, .10], [1.75, .125], [1.40, .150], [1.02, .175]]);
      p.shape(S, [[.74, .62], [.82, .640], [.92, .628], [1.10, .600], [1.42, .555], [1.62, .485], [1.50, .458], [1.10, .435], [.90, .445], [.80, .50]]);
      p.skin(T, [...C([1.02, .175], [1.40, .150], [1.75, .125], [2.2, .100], [2.62, .085], [2.92, .07]), ...C([2.92, .085], [2.62, .108], [2.2, .130], [1.75, .165], [1.30, .205], [.98, .215])]);
      // three-pointed stars scattered over the back of the engine cover
      const star = (g: CanvasRenderingContext2D, x: number, d: number, r: number, a: number) => { g.save(); g.translate(x, d); g.rotate(a); g.beginPath(); for (let i = 0; i < 6; i++) { const q = (i * Math.PI) / 3 - Math.PI / 2, k = i % 2 ? r * .13 : r; g.lineTo(k * Math.cos(q), k * Math.sin(q)); } g.closePath(); g.fill(); g.restore(); };
      p.fillWith([[-1.65, .02], [-.62, .02], [-.72, .30], [-1.0, .42], [-1.65, .42]], (g) => { g.fillStyle = "#c3c8cc"; for (let i = 0; i < 15; i++) for (let j = 0; j < 6; j++) { const x = -.66 - i * .072 - (j % 2) * .036, d = .045 + j * .066; if ((i * 7 + j * 5) % 11 < 1) continue; g.globalAlpha = Math.max(0, Math.min(1, 1.15 - Math.abs(x + 1.1) * .95)); star(g, x, d, .034 - j * .002, .35 + ((i * 13 + j * 7) % 5) * .5); } g.globalAlpha = 1; }, { skin: true });
      p.num("round", -1.45, .815, .125, { fg: "#0d0f11", line: "#00c4ae", lineWidth: 34, fin: true }); p.logo("Microsoft", -.34, .925, .41, { fg: W }); p.logo("Solera", -.535, .82, .30, { fg: W }); p.logo("TeamViewer", -.25, .712, .56, { fg: W }); p.logo("AMD", -.12, .80, .10, { fg: W });
      p.logo("Petronas", -.24, .42, .94, { fg: W, slope: .015 }); p.logo("AMG", 1.13, .505, .355, { fg: "#16181a" }); p.logo("Nu", .72, .655, .055, { fg: W }); p.logo("Einhell", 2.36, .268, .25, { fg: W, slope: -.33 });
      p.over("Syntium", 1.46, .165, { fg: "#1a1c1e" }); p.over("Petronas", 1.395, .165, { fg: "#1a1c1e" }); p.overNum("round", 1.66, .135, { fg: S, line: "#1a1c1e", lineWidth: 26 }); p.over("Petronas drop", 1.90, .055, { fg: "#00a596" }); p.over("CrowdStrike", 2.075, .13, { fg: "#1a1c1e" }); p.over("INEOS", 2.18, .115, { fg: "#1a1c1e" }); p.over("Pirelli", 2.28, .125, { fg: "#1a1c1e", mono: true }); p.over("Akkodis", 2.38, .12, { fg: "#1a1c1e" }); p.over("SAP", 2.49, .085, { fg: "#1a1c1e" }); p.over("Mercedes", 2.72, .092, { fg: "#1a1c1e" });
    },
    trim(t) {
      const T = "#00c4ae"; t.plain("#0d0f11"); wheels(t, "#0b0c0d");
      t.side("rwep", (p) => { p.fill(CARBON); p.logo("Snapdragon", -2.165, .845, .50, { fg: W }); p.logo("CrowdStrike", -2.165, .69, .37, { fg: W }); p.logo("Petronas", -2.19, .43, .16, { fg: "#c3c8cc" }); });
      t.side("fwep", (p) => { p.fill(CARBON); p.logo("IWC", 2.22, .305, .17, { fg: W }); p.logo("Microsoft", 2.44, .20, .31, { fg: W }); });
      t.side("board", (p) => { p.fill(CARBON); p.logo("Signify", .74, .285, .35, { fg: "#d6d9dc" }); });
      t.wing("fw", (p) => { p.fill(CARBON); both((s) => { p.logo("TeamViewer", s * .44, 2.68, .30, { fg: W, turn: -s * SWEEP }); p.shape(T, [[s * .56, 2.56], [s * .69, 2.53], [s * .69, 2.35], [s * .62, 2.35]]); p.logo("Petronas", s * .38, 2.40, .20, { fg: W, turn: -s * FLAP }); p.logo("Syntium", s * .37, 2.46, .19, { fg: W, turn: -s * FLAP }); }); });
      t.wing("rwF", (p) => { p.fill("#0d0f11"); both((s) => { p.shape(T, [[s * .60, -2.34], [s * .44, -2.34], [s * .60, -2.20]]); p.shape("#c3c8cc", [[s * .60, -2.19], [s * .52, -2.24], [s * .60, -2.15]]); }); p.logo("Petronas", 0, -2.225, .74, { fg: W }); });
      t.wing("rwB", (p) => { p.fill("#0d0f11"); p.logo("CrowdStrike", 0, -2.20, .66, { fg: W }); });
      halo(t, "#0d0f11", (p) => { p.logo("Mercedes", 0, .16, .032, { fg: "#c3c8cc" }); both((s) => { p.logo("CrowdStrike", s * .42, .05, .18, { fg: W }); p.text(t.code, s * .24, .05, .014, { fg: W }); p.logo("AMD", s * .72, .02, .08, { fg: W }); }); });
      t.mirror((p) => { p.fill("#0d0f11"); p.shape(T, [[-.11, .04], [.11, .04], [.11, .022], [-.11, .022]]); p.logo("Petronas", 0, -.006, .13, { fg: W }); }); helmet(t);
    },
  },

  "Red Bull Racing": {
    base: "#11257a", yellow: 6, tip: "#ffc200",
    body(p) {
      const Y = "#ffc200", R = "#db0a29";
      // the pods fall away to a darker navy; the floor side and the spine are bare carbon
      p.shape((g) => { const k = g.createLinearGradient(0, .62, 0, 1.15); k.addColorStop(0, "rgba(9,16,52,0)"); k.addColorStop(.45, "rgba(9,16,52,.85)"); k.addColorStop(1, "#090f30"); return k; }, [[-1.7, .55], [-1.0, .56], [-.3, .64], [.6, .62], [.6, .0], [-1.7, .0]]);
      // the pattern of small squares that breaks up the blue
      p.fillWith([[-1.65, 0], [.6, 0], [.6, 1.1], [-1.65, 1.1]], (g) => { let q = 9; const r = () => (q = (q * 16807) % 2147483647) / 2147483647; g.fillStyle = "rgba(5,9,34,.62)"; for (let i = 0; i < 1500; i++) { const c = Math.floor(i / 60) * 1.7, x = -1.6 + ((c * .37) % 1) * 2.1 + (r() - .5) * .42, d = .12 + ((c * .61) % 1) * .75 + (r() - .5) * .30, w = .005 + r() * .010; g.fillRect(Math.round(x / .012) * .012, Math.round(d / .012) * .012, w, w); } }, { skin: true });
      p.shape(CARBON, [[-1.70, .46], [-1.24, .42], [-1.04, .30], ...C([-.80, .262], [-.37, .245], [.05, .275], [.30, .345], [.49, .43], [.60, .52]), [.80, .545], [1.30, .54], [1.60, .46], [2.2, .30], [2.95, .12], [2.95, 0], [-1.7, 0]]);
      p.shape(CARBON, [[-1.66, .70], [-1.42, .735], [-1.0, .865], [-.66, .985], [-.50, 1.2], [-1.66, 1.2]]); p.shape(CARBON, [[-1.7, 1.2], [-.2, 1.2], [-.2, .9], [-1.7, .6]], { only: "fin" });
      p.shape(Y, [[0, 1.2], [.06, .84], ...C([0, .825], [-.14, .80], [-.28, .752], [-.46, .742], [-.62, .80], [-.72, .90], [-.78, 1.0]), [-.80, 1.2]], { only: "body" });
      p.logo("Bull", -.70, .868, .97, { h: .33, slope: .17, line: W, lineWidth: 15, fg: R, flip: true });
      p.num("square", -1.46, .815, .145, { fg: R, line: W, lineWidth: 60, fin: true, slant: .06 });
      p.logo("Red Bull", -.75, .615, .62, { fg: R, line: W, lineWidth: 34, slope: .07 }); p.logo("Ford", -1.42, .56, .20, { fg: W }); p.logo("Racing", -1.40, .495, .17, { fg: W }); p.logo("Rokt", -.07, .69, .28, { fg: W });
      p.logo("Oracle", -.36, .395, 1.05, { fg: W, slope: .085 }); p.logo("Clear", -.71, .222, .13, { fg: "#c9ccd0" }); p.logo("Siemens", -.49, .222, .19, { fg: "#c9ccd0" }); p.logo("Hexagon", -.26, .222, .13, { fg: "#c9ccd0", mono: true });
      p.logo("Carlyle", 1.12, .612, .33, { fg: W, slope: -.02 }); p.logo("Hard Rock white", .86, .495, .13, { fg: W }); p.logo("1Password", 1.11, .49, .28, { fg: W });
      // the nose: a dark strip of names, then the bulls and a yellow tip
      p.skin("#0a1238", [[1.36, 0], [2.24, 0], [2.24, .085], [1.36, .125]]);
      p.skin(Y, [...C([2.30, 0], [2.29, .06], [2.27, .13], [2.30, .20], [2.42, .24], [2.62, .235], [2.95, .20]), [2.95, 0]]);
      p.stamp(2.20, .150, .30, .17, (g, w, h) => { g.save(); g.translate(0, h * .1); p.art(g, "Bull", w, h * .9, { fg: R, line: W, lineWidth: 16 }); g.restore(); }, { skin: true, flip: true });
      p.over("Red Bull", 1.10, .19, { fg: R, line: W, lineWidth: 34 }); p.over("Oracle", 1.235, .20, { fg: W }); p.over("TAG Heuer", 1.425, .080);
      p.ellipse(1.625, 0, .072, .108, "#0a1238", W, .006); p.overNum("square", 1.625, .085, { fg: R, line: W, lineWidth: 50 });
      p.over("Visa", 1.765, .12, { fg: W }); p.over("Gate", 1.835, .11, { fg: W }); p.over("AT&T", 1.90, .12, { fg: W }); p.over("Carlyle", 1.965, .13, { fg: W }); p.over("Neat", 2.025, .085, { fg: W }); p.over("Pirelli", 2.085, .125, { fg: W, mono: true }); p.over("Mobil 1", 2.15, .125, { fg: W });
      p.over("Ford", 2.70, .062, { fg: W });
    },
    trim(t) {
      const B = "#1530a0", R = "#db0a29"; t.plain("#11257a"); t.ring((g) => { g.fillStyle = "#0b0c0d"; g.fillRect(-.24, -.24, .48, .48); band(g, "#1d3fe6", .2135, .2265); });
      t.side("rwep", (p) => { p.fill(CARBON); p.shape(B, [[-2.5, 1], [-1.8, 1], [-1.8, .765], [-2.5, .755]]); p.logo("Mobil 1", -2.18, .845, .42, { fg: W }); p.logo("Heineken", -2.16, .665, .26, { fg: W, mono: true }); p.text("0.0", -2.16, .605, .032, { fg: W }); });
      t.side("fwep", (p) => { p.fill(B); p.shape("#0c1a5c", [[2.0, .1], [2.75, .1], [2.75, .15], [2.0, .19]]); p.logo("Mobil", 2.29, .30, .24, { fg: W }); });
      t.side("board", (p) => p.fill(CARBON));
      // half a word on each side: Red | Bull, white all round the letters
      t.wing("fw", (p) => { p.fill(CARBON); both((s) => { p.logo(s < 0 ? "Red word" : "Bull word", s * .415, 2.62, s < 0 ? .44 : .42, { fg: R, line: W, lineWidth: 40, turn: -s * SWEEP, h: .235 }); p.logo("Visa", s * .37, 2.40, .22, { fg: W, turn: -s * FLAP }); }); });
      t.wing("rwF", (p) => { p.fill("#0b0c0f"); p.logo("Gate", 0, -2.20, .50, { fg: W }); }); t.wing("rwB", (p) => { p.fill("#0b0c0f"); p.logo("Oracle", 0, -2.20, .72, { fg: W }); });
      halo(t, CARBON, (p) => { p.logo("TAG Heuer", 0, .15, .030); both((s) => { p.logo("Tag wordmark", s * .42, .05, .17, { fg: W }); p.text(t.code, s * .22, .05, .015, { fg: W }); p.logo("Visa", s * .66, .04, .09, { fg: W }); }); });
      t.mirror((p) => { p.fill("#0b0c0f"); p.logo("Rokt", 0, 0, .10, { fg: W }); }); helmet(t);
    },
  },

  "Racing Bulls": {
    base: "#f1f3f6", yellow: 30, cover: true, small: "#22252a", tip: "#0d0e10",
    body(p) {
      const B = "#0f38c4", Y = "#ffc200", R = "#db0a29", N = "#14277e";
      p.shape(B, [[-1.7, .74], ...C([-1.52, .70], [-1.40, .682], [-1.19, .62], [-1.0, .54], [-.86, .485]), ...C([-1.02, .40], [-1.12, .31], [-1.15, .235], [-1.04, .175]), [-1.05, .0], [-1.7, 0]]);
      p.shape(B, [...C([-1.05, .19], [-.80, .165], [-.61, .175], [-.30, .22], [-.07, .28], [.10, .345], [.22, .43], [.32, .54], [.42, .585], [.52, .605], [.62, .615]), [.62, .55], [.56, .50], [.46, .40], [.36, .0], [-1.05, .0]]);
      p.shape(CARBON, [[-1.05, .16], [.37, .16], [.55, .50], [.78, .545], [1.30, .54], [1.60, .455], [2.2, .30], [2.95, .12], [2.95, 0], [-1.05, 0]]);
      p.shape(CARBON, [[-1.66, .72], [-1.46, .725], [-1.0, .865], [-.66, .985], [-.50, 1.2], [-1.66, 1.2]]); p.shape(CARBON, [[-1.7, 1.2], [-.2, 1.2], [-.2, .9], [-1.7, .6]], { only: "fin" });
      p.shape(B, [[1.33, .70], [1.46, .66], [1.44, .54], [1.27, .54]]); p.shape("#f1f3f6", [[1.52, .8], [1.50, .475], [2.0, .36], [2.3, .28], [2.95, .2], [2.95, .5]]); p.line(N, .02, [[1.45, .505], [1.75, .43], [2.05, .345], [2.3, .28]]);
      p.shape(Y, [[0, 1.2], [.06, .84], ...C([0, .825], [-.14, .80], [-.28, .752], [-.46, .742], [-.62, .80], [-.72, .90], [-.78, 1.0]), [-.80, 1.2]], { only: "body" });
      p.logo("Bull", -.70, .868, .97, { h: .33, slope: .17, line: W, lineWidth: 15, fg: R, flip: true });
      p.num("italic", -1.46, .815, .145, { fg: R, line: W, lineWidth: 34, fin: true }); p.logo("Red Bull", -.82, .665, .47, { fg: R, slope: .05 }); p.logo("Ford", -1.40, .57, .18, { fg: W }); p.logo("Racing", -1.40, .505, .17, { fg: W }); p.logo("Cash App", -.06, .69, .30, { fg: "#1a1c1f" });
      p.logo("Visa", -.40, .395, .76, { fg: N, slope: .10 }); p.logo("HUGO", 1.12, .60, .26); p.logo("Mobil", 1.03, .485, .22, { fg: W });
      p.skin(Y, [...C([2.30, 0], [2.29, .06], [2.27, .13], [2.30, .20], [2.42, .24], [2.62, .235], [2.95, .20]), [2.95, 0]]); p.skin(CARBON, [[2.86, 0], [2.95, 0], [2.95, 1.2], [2.80, 1.2], [2.84, .2]]);
      p.stamp(2.20, .150, .30, .17, (g, w, h) => p.art(g, "Bull", w, h, { fg: R, line: W, lineWidth: 16 }), { skin: true, flip: true });
      p.over("Red Bull", 1.10, .19, { fg: R }); p.over("Visa", 1.235, .16, { fg: N }); p.over("Cash App", 1.325, .13, { fg: "#1a1c1f" }); p.over("Tudor", 1.45, .15, { fg: "#1a1c1f" }); p.overNum("italic", 1.61, .115, { fg: "#1740c8" });
      p.over("Visa", 1.77, .14, { fg: "#17275e" }); p.over("Cash App", 1.85, .125, { fg: "#1a1c1f" }); p.over("Dynatrace", 1.915, .13, { fg: "#1a1c1f" }); p.over("Octave", 1.975, .12, { fg: "#1a1c1f" }); p.over("Pirelli", 2.04, .125, { fg: "#1a1c1f", mono: true }); p.over("Neft", 2.12, .105, { fg: "#1a1c1f" }); p.over("Ford", 2.72, .060, { fg: W });
    },
    trim(t) {
      const N = "#17308f", R = "#db0a29"; t.plain("#f1f3f6"); t.ring((g) => { g.fillStyle = "#0d0e10"; g.fillRect(-.24, -.24, .48, .48); g.fillStyle = "#dfe2e5"; g.beginPath(); g.arc(0, 0, .176, 0, Math.PI * 2); g.fill(); band(g, "#c9cdd1", .2075, .2155); g.strokeStyle = "rgba(0,0,0,.16)"; g.lineWidth = .003; for (let i = 0; i < 7; i++) { const a = (i * Math.PI * 2) / 7; g.beginPath(); g.moveTo(.06 * Math.cos(a), .06 * Math.sin(a)); g.lineTo(.172 * Math.cos(a), .172 * Math.sin(a)); g.stroke(); } });
      t.side("rwep", (p) => { p.fill(CARBON); p.logo("Visa", -2.20, .905, .14, { fg: W }); p.logo("RB", -2.20, .795, .16, { fg: W, bg: "#26272a" }); p.logo("Cash App", -2.20, .695, .15, { fg: W }); p.logo("Formula One Team", -2.20, .665, .13, { fg: W }); p.logo("HUGO", -2.18, .605, .17, { fg: W }); });
      t.side("fwep", (p) => { p.fill("#f1f3f6"); p.shape(N, [[2.0, .5], [2.12, .5], [2.10, .30], [2.20, .16], [2.0, .1]]); p.logo("Cash App", 2.42, .235, .34, { fg: "#1a1c1f" }); });
      t.side("board", (p) => { p.fill(CARBON); p.logo("Octave", .64, .33, .23, { fg: W }); p.logo("Yugo", .87, .34, .115, { fg: W }); });
      t.wing("fw", (p) => { p.fill(CARBON); both((s) => { p.shape("#f1f3f6", [[s * .10, 2.72], [s * .66, 2.53], [s * .66, 2.20], [s * .10, 2.42]]); p.line(N, .014, [[s * .10, 2.725], [s * .66, 2.535]]); p.logo("HUGO", s * .37, 2.40, .36, { turn: -s * FLAP }); p.logo("Red Bull", s * .37, 2.56, .27, { fg: R, turn: -s * FLAP }); p.logo("Cash App", s * .44, 2.70, .30, { fg: W, turn: -s * SWEEP }); }); });
      t.wing("rwF", (p) => { p.fill("#f1f3f6"); p.shape("#16181b", [[-.6, -2.12], [.6, -2.12], [.6, -1.8], [-.6, -1.8]]); p.logo("Tudor", 0, -2.23, .50, { fg: "#16181b" }); both((s) => p.logo("Tudor shield", s * .37, -2.23, .085)); p.logo("Cash App", 0, -2.0, .60, { fg: W }); });
      t.wing("rwB", (p) => { p.fill("#17308f"); p.logo("Visa", 0, -2.20, .42, { fg: W }); });
      halo(t, CARBON, (p) => { p.logo("Visa", 0, .13, .07, { fg: W }); both((s) => { p.logo("HUGO", s * .38, .05, .11, { fg: W }); p.text(t.code, s * .21, .05, .015, { fg: W }); p.logo("Hahnair", s * .60, .04, .12, { fg: W }); }); });
      t.mirror((p) => { p.fill("#0d0e10"); p.logo("Hahnair", 0, 0, .12, { fg: W }); }); helmet(t);
    },
  },

  "Aston Martin": {
    base: "#00695a", yellow: 14, tip: "#0f1113", rescue: [.02, .755],
    body(p) {
      const D = "#0e1012", L = "#c6de0a", G = "#00695a";
      p.shape(D, [[-.72, 1.2], ...C([-.68, 1.02], [-.56, .985], [-.43, .950], [-.30, .912], [-.18, .888], [0, .870]), [.1, .87], [.1, 1.2]]); p.shape(L, [[-.086, 1.2], [.1, 1.2], [.1, .80], [-.075, .86]]);
      // the lower half of the pod is black, with a fringe of lime dots where it meets the green on top
      const rim = C([-1.7, .56], [-1.22, .63], [-.90, .725], [-.54, .83], [-.38, .860], [-.10, .882], [.14, .862]);
      p.skin(D, [...rim, p.at(.16, .50), p.at(.28, .47), p.at(.46, .475), p.at(.60, .50), [.62, 1.45], [-1.7, 1.45]]);
      p.fillWith([[-.95, 0], [.30, 0], [.30, 1.2], [-.95, 1.2]], (g) => { g.fillStyle = L; for (let i = 0; i < 80; i++) for (let j = 0; j < 7; j++) { const x = .10 - i * .0105 - (j % 2) * .005, d = (x > -.10 ? .882 - (x + .1) * .08 : x > -.38 ? .882 + (x + .1) * .079 : .860 + (x + .38) * .25) - .010 - j * .0105, r = .0056 * (1 - j / 7.5) * Math.min(1, i / 12, (80 - i) / 24); if (r > .0008) { g.beginPath(); g.arc(x, d, r, 0, 7); g.fill(); } } }, { skin: true });
      p.shape(CARBON, [[-1.7, .16], [-.85, .155], [.44, .155], [.62, .42], [.62, 0], [-1.7, 0]]); p.shape(L, C([-.16, .145], [.02, .165], [.20, .205], [.42, .295], [.42, .272], [.22, .180], [.04, .145], [-.16, .13]));
      p.shape(D, [[.62, .47], [1.18, .415], ...C([1.22, .43], [1.44, .49], [1.75, .435], [2.15, .355], [2.50, .285], [2.75, .245], [2.95, .222]), [2.95, 0], [.62, 0]]); p.shape(L, [...C([1.18, .418], [1.44, .508], [1.75, .455], [2.15, .372], [2.50, .298], [2.75, .256], [2.95, .234]), ...C([2.95, .222], [2.75, .243], [2.50, .283], [2.15, .353], [1.75, .432], [1.44, .48], [1.18, .41])]);
      p.logo("CoreWeave", -.31, .965, .32, { fg: W }); p.logo("Maaden", -.65, .88, .41, { fg: W }); p.logo("Honda", -1.13, .54, .35, { fg: W, h: .042 }); p.logo("Powered by", -1.18, .592, .28, { fg: W }); p.logo("Valvoline", -.67, .59, .40, { fg: W });
      p.logo("Aramco", -.21, .455, .60, { fg: W, slope: .07 }); p.logo("Proforce", -.75, .355, .36, { fg: W, slope: .07 }); p.logo("Boss", .30, .525, .20, { fg: W });
      ["Elemis", "UKG", "Atlas Air", "HRC", "Krown"].filter((n) => n !== "Elemis" && n !== "Krown").forEach((n, i) => p.logo(n, -.62 + i * .19, .232, [.06, .14, .09][i], { fg: "#b8bcc0" }));
      p.logo("Pepperstone", .98, .612, .25, { fg: W }); p.logo("Aston Martin", .98, .525, .24, { fg: W }); p.logo("Coinpayments", 2.32, .265, .36, { fg: W, slope: -.20 });
      p.over("Cognizant", 1.10, .15, { fg: W }); p.over("Maaden", 1.27, .10, { fg: W }); p.overNum("round", 1.47, .10, { fg: W }); p.over("Honda H", 1.68, .060, { fg: W }); p.over("Honda", 1.735, .062, { fg: W });
      p.over("NexGen", 2.02, .115, { fg: W }); p.over("Xerox", 2.10, .115, { fg: W }); p.over("NetApp", 2.18, .12, { fg: W }); p.over("Pirelli", 2.255, .115, { fg: W, mono: true }); p.over("Valvoline", 2.38, .125, { fg: W }); p.over("Aston Martin", 2.60, .10, { fg: W }); p.skin(D, [[2.74, 0], [2.95, 0], [2.95, .6], [2.86, .3], [2.76, .10]]); p.over("CoreWeave", 2.80, .11, { fg: W });
    },
    trim(t) {
      const G = "#00695a", D = "#0e1012"; t.plain(G);
      t.ring((g) => { g.fillStyle = "#0b0c0d"; g.fillRect(-.24, -.24, .48, .48); });
      t.words(["Celsius", "Live Fit Go", "Celsius", "Live Fit Go"], .193, .031, W, -Math.PI / 4);
      t.side("rwep", (p) => { p.fill(D); p.shape(G, [[-2.5, 1], [-1.8, 1], [-1.8, .56], [-2.5, .62]]); p.logo("Coinbase", -2.18, .85, .46, { fg: W }); p.logo("ServiceNow", -2.18, .655, .35, { fg: W }); });
      t.side("fwep", (p) => { p.fill((g) => { const [x0, y0] = p.px(2.05, .42), [x1, y1] = p.px(2.72, .12), k = g.createLinearGradient(x0, y0, x1, y1); k.addColorStop(0, "#007a68"); k.addColorStop(1, "#003f38"); return k; }); p.logo("Glenfiddich", 2.36, .225, .38, { fg: "#d6cfae" }); });
      t.side("board", (p) => { p.fill(CARBON); p.logo("Circle8", .74, .345, .14, { fg: W }); p.logo("Cognizant", .76, .255, .30, { fg: W }); });
      t.wing("fw", (p) => { p.fill(CARBON); both((s) => { p.logo("Cognizant", s * .42, 2.69, .34, { fg: W, turn: -s * SWEEP }); p.logo("Aramco", s * .38, 2.46, .33, { fg: W, turn: -s * FLAP }); }); });
      t.wing("rwF", (p) => { p.fill("#2fa8e0"); p.logo("Aramco", 0, -2.21, .60, { fg: W }); p.shape(D, [[-.6, -2.10], [.6, -2.10], [.6, -1.8], [-.6, -1.8]]); }); t.wing("rwB", (p) => { p.fill(D); p.logo("Valvoline", 0, -2.20, .70, { fg: W }); });
      halo(t, G, (p) => { p.logo("Aston Martin", 0, .14, .07, { fg: W }); both((s) => { p.logo("Breitling", s * .33, .05, .11, { fg: W }); p.logo("Cognition", s * .50, .05, .10, { fg: W }); p.text(t.code, s * .21, .05, .015, { fg: W }); }); });
      t.mirror((p) => { p.fill(G); p.logo("JCB", 0, 0, .08, { fg: W }); }); helmet(t);
    },
  },

  "Williams": {
    base: "#0b33d8", yellow: 55, tip: "#0b33d8", rescue: [.24, .725],
    body(p) {
      const D = "#0c0e14", L = "#22b2e6", N = "#1b1590", O = "#c9772a";
      p.shape(D, [[-.78, 1.2], [-.70, 1.02], [-.50, .825], ...C([-.42, .80], [-.30, .79], [-.18, .82], [0, .84]), [.1, .84], [.1, 1.2]]);
      // the copper top of a battery round the airbox
      p.shape((g) => { const k = g.createLinearGradient(-.20, 0, -.05, 0); for (let i = 0; i <= 12; i++) k.addColorStop(i / 12, i % 2 ? "#8f4f16" : "#e39a4c"); return k; }, [[-.20, 1.2], [-.20, .875], [.1, .84], [.1, 1.2]], { only: "body" });
      p.shape(CARBON, [[-1.7, .42], [-1.20, .375], [-1.05, .275], ...C([-.80, .245], [-.37, .255], [.11, .28], [.36, .315], [.48, .40], [.53, .51]), [.62, .565], [.80, .56], [1.50, .51], [1.90, .40], [2.3, .295], [2.95, .19], [2.95, 0], [-1.7, 0]]);
      // white, then light blue, sweeping along the pod
      p.shape(W, [...C([-1.17, .388], [-.89, .43], [-.61, .46], [-.31, .41], [.11, .325]), [.11, .29], ...C([.09, .283], [-.37, .262], [-.80, .255], [-1.04, .283], [-1.17, .388])]);
      p.shape(L, [...C([-.61, .463], [-.37, .505], [.08, .562], [.30, .578], [.41, .572]), ...C([.50, .535], [.505, .43], [.42, .345], [.11, .325], [-.31, .412], [-.61, .463])]); p.line(D, .010, C([-1.18, .392], [-.89, .435], [-.61, .468], [-.37, .512], [.08, .569], [.30, .585], [.45, .577]));
      p.logo("Wilkinson", -1.43, .82, .19, { fg: W, fin: true }); p.logo("Duracell", -.40, .935, .33, { fg: W }); p.logo("Atlassian mark", -.97, .785, .185, { fg: W }); p.logo("Atlassian", -.97, .625, .73, { fg: W, slope: .03 });
      p.logo("Kraken", -.27, .665, .26, { fg: W }); p.logo("Claude", .06, .67, .28, { fg: W }); p.logo("Barclays", .02, .445, .66, { fg: W, slope: -.02 }); p.logo("Komatsu", -.72, .345, .56, { fg: N });
      p.logo("Brillio", 1.01, .615, .19, { fg: W }); p.logo("Stephens", 1.06, .49, .33, { fg: "#d5d8dd" }); p.logo("Airia", 2.42, .245, .14, { fg: W }); p.logo("VAST", 1.95, .36, .16, { fg: W });
      p.over("Komatsu", 1.10, .20, { fg: "#7a4bf0" }); p.over("Atlassian mark", 1.30, .085, { fg: W }); p.over("Atlassian", 1.385, .15, { fg: W }); p.over("Barclays", 1.505, .17, { fg: W }); p.overNum("wide", 1.62, .10, { fg: W }); p.over("BNY", 1.735, .12, { fg: W, mono: true });
      p.over("Gulf", 1.93, .125); p.over("Komatsu", 2.06, .135, { fg: W }); p.over("Betway", 2.15, .115, { fg: W }); p.over("Brillio", 2.24, .10, { fg: W }); p.over("VAST", 2.335, .11, { fg: W }); p.over("Keeper", 2.42, .115, { fg: W, mono: true }); p.over("Pirelli", 2.53, .115, { fg: W, mono: true }); p.over("Williams", 2.70, .07, { fg: W });
    },
    trim(t) {
      const D = "#0c0e14", V = "#7a22c9", N = "#1b1590"; t.plain("#0b33d8");
      t.ring((g) => { g.fillStyle = "#0b0c0d"; g.fillRect(-.24, -.24, .48, .48); g.lineWidth = .040; for (const c of [-Math.PI / 2, Math.PI / 2]) for (let i = 0; i < 9; i++) { g.strokeStyle = i % 2 ? W : V; g.beginPath(); g.arc(0, 0, .196, c + (i - 4.5) * .148, c + (i - 3.5) * .148); g.stroke(); } });
      t.words(["Jackpot City", "Jackpot City"], .197, .019, W, Math.PI / 2);
      t.side("rwep", (p) => { p.fill(W); p.shape(N, [[-2.5, 1], [-1.8, 1], [-1.8, .75], [-2.2, .745], [-2.5, .715]]); p.logo("Komatsu", -2.17, .855, .49, { fg: W }); });
      t.side("fwep", (p) => { p.fill(CARBON); p.logo("Betway", 2.30, .27, .25, { fg: W }); p.logo("Jackpot City", 2.32, .195, .34, { fg: W }); });
      t.side("board", (p) => { p.fill(CARBON); p.logo("Keeper", .73, .275, .38, { fg: W }); });
      t.wing("fw", (p) => { p.fill(W); both((s) => { p.shape(D, [[s * .10, 2.74], [s * .69, 2.55], [s * .69, 2.18], [s * .10, 2.40]]); p.logo("Kraken", s * .43, 2.685, .30, { fg: V, turn: -s * SWEEP }); p.logo("Atlassian", s * .38, 2.52, .36, { fg: W, turn: -s * FLAP }); p.logo("Atlassian mark", s * .34, 2.39, .10, { fg: W, turn: -s * FLAP }); }); });
      t.wing("rwF", (p) => { p.fill("#101218"); p.logo("Atlassian", 0, -2.21, .84, { fg: W }); }); t.wing("rwB", (p) => { p.fill("#22b2e6"); p.logo("Barclays", 0, -2.20, .84, { fg: W }); });
      halo(t, "#101218", (p) => { p.logo("Atlassian mark", 0, .12, .030, { fg: W }); both((s) => { p.logo("Kraken", s * .20, .05, .13, { fg: W }); p.logo("Keeper", s * .38, .05, .12, { fg: W }); p.text(t.code, s * .49, .05, .015, { fg: W }); p.logo("Duracell", s * .66, .04, .18, { fg: W }); }); });
      t.mirror((p) => { p.fill("#0b33d8"); p.logo("VAST", 0, 0, .09, { fg: W }); }); helmet(t);
    },
  },

  "Audi": {
    base: "#b7b3aa", yellow: 5, tip: "#b7b3aa", rescue: [.20, .712],
    body(p) {
      const R = "#ff2410", D = "#17181a";
      // cut straight down behind the cockpit: silver ahead, red pod, black carbon over the engine
      p.shape(CARBON, [[-1.7, 1.2], [-.325, 1.2], [-.325, 0], [-1.7, 0]]);
      p.shape(R, [[-.325, .745], [-.61, .685], [-1.00, .575], ...C([-1.08, .545], [-1.15, .485], [-1.18, .42], [-1.17, .33], [-1.13, .245]), [-.325, .215]]);
      p.shape(CARBON, [[-.325, .215], [.30, .23], [.52, .40], [.74, .47], [1.30, .455], [1.9, .34], [2.3, .255], [2.95, .175], [2.95, 0], [-.325, 0]]);
      p.lip(R, .060); p.shape(R, [[-.075, 1.2], [.1, 1.2], [.1, .84], [-.075, .86]]);
      p.logo("bp word", -1.42, .81, .22, { fin: true }); p.logo("Audi", -.575, .855, .285, { fg: R }); p.logo("Visit Qatar", -.18, .93, .185, { fg: D }); p.logo("Castrol", -.02, .715, .28, { fg: D }); p.logo("Revolut", .02, .475, .54, { fg: D }); p.logo("Nexo", 1.03, .54, .28, { fg: D });
      p.logo("Adidas", .62, .585, .07, { fg: D });
      p.over("Adidas", 1.30, .085, { fg: D }); p.over("Libertex", 1.42, .13, { fg: D }); p.overNum("wide", 1.60, .115, { fg: R }); p.over("Pirelli", 1.78, .13, { fg: D, mono: true }); p.over("Visit Qatar", 1.93, .11, { fg: D }); p.over("Libertex", 2.09, .12, { fg: D }); p.over("Revolut R", 2.30, .075, { fg: D }); p.over("Audi", 2.58, .11, { fg: R });
    },
    trim(t) {
      const S = "#b7b3aa", R = "#ff2410", D = "#17181a"; t.plain(S); t.ring((g) => { g.fillStyle = "#0b0c0d"; g.fillRect(-.24, -.24, .48, .48); });
      t.side("rwep", (p) => p.fill(CARBON)); t.side("fwep", (p) => { p.fill(CARBON); p.logo("Visit Qatar", 2.30, .245, .27, { fg: W }); }); t.side("board", (p) => { p.fill(CARBON); p.logo("NinjaOne", .75, .32, .31, { fg: W }); });
      t.wing("fw", (p) => { p.fill(S); both((s) => p.logo("Revolut", s * .38, 2.42, .38, { fg: D, turn: -s * FLAP })); });
      t.wing("rwF", (p) => { p.fill(CARBON); p.logo("Audi", 0, -2.21, .42, { fg: R }); }); t.wing("rwB", (p) => { p.fill(CARBON); p.logo("Revolut", 0, -2.21, .56, { fg: W }); p.shape(R, [[-.6, -2.10], [.6, -2.10], [.6, -2.06], [-.6, -2.06]]); });
      halo(t, S, (p) => { p.logo("Revolut R", 0, .14, .024, { fg: D }); both((s) => { p.logo("Gillette", s * .28, .06, .09, { fg: D }); p.text(t.code, s * .41, .05, .015, { fg: D }); p.logo("Hyatt", s * .58, .05, .22, { fg: D }); }); });
      t.mirror((p) => { p.fill(S); p.logo("Revolut", 0, 0, .11, { fg: D }); }); helmet(t);
    },
  },

  "Cadillac": {
    base: "#0e0f11", yellow: 77, tip: "#e9eaec", rescue: [.24, .725],
    body(p) {
      // black on the right, white on the left; blocks of the crest break up and fade over the engine cover
      const blocks = (side: "R" | "L", ink: string) => p.fillWith([[-1.62, .0], [-.70, .0], [-.70, .50], [-1.62, .50]], (g) => { let q = 5; const r = () => (q = (q * 16807) % 2147483647) / 2147483647; g.fillStyle = ink; for (let j = 0; j < 14; j++) for (let i = 0; i < 6; i++) { const w = .05 + r() * .17, x = -.72 - i * .155 - r() * .10 - w, fade = Math.min(1, Math.max(0, (-.72 - x) / .55)); if (r() < .42) continue; g.globalAlpha = .16 + .80 * fade * r(); g.fillRect(x, .035 + j * .032, w, .029); } g.globalAlpha = 1; }, { side, skin: true });
      p.shape(fade(-1.7, .05, [0, "#23262a"], [.18, "#8f959b"], [.42, "#e6e8ea"], [1, "#f1f2f3"]), [[-1.7, 1.2], [.1, 1.2], [.1, .80], ...C([.36, .70], [.52, .60], [.42, .52], [.24, .38], [.06, .28], [-.30, .235], [-.70, .235], [-1.05, .27]), [-1.7, .42]], { side: "L" });
      p.shape(fade(-1.35, -.35, [0, "rgba(150,156,162,.75)"], [1, "rgba(150,156,162,0)"]), [[-1.35, .52], ...C([-1.0, .56], [-.7, .545], [-.4, .50]), [-.4, .26], [-1.10, .26]], { side: "R" });
      blocks("R", "#a9aeb3"); blocks("L", "#0e0f11"); p.shape("#0e0f11", [[-1.7, 1.2], [-1.35, 1.2], [-1.02, .84], [-1.7, .72]], { only: "fin" });
      p.shape(CARBON, [[-1.7, .40], [-1.12, .30], ...C([-1.0, .262], [-.6, .238], [-.2, .245], [.20, .30], [.46, .41], [.56, .53]), [.80, .52], [1.5, .51], [1.9, .38], [2.95, .18], [2.95, 0], [-1.7, 0]]);
      p.shape(W, [[-.075, 1.2], [.1, 1.2], [.1, .84], [-.075, .86]]);
      p.shape("#edeef0", [[.74, .52], [1.52, .515], [1.52, .60], [1.34, .635], [1.10, .625], [.88, .56], [.80, .555]]);
      p.num("round", -1.45, .82, .145, { fg: W, fin: true });
      for (const [side, a] of [["R", W], ["L", "#0e0f11"]] as const) { p.logo("Cadillac", -.62, .84, .42, { fg: a, side }); p.logo("Core Scientific", -.13, .665, .55, { fg: a, side }); p.logo("TWG AI", -.31, .405, .76, { fg: a, side }); }
      p.logo("Cadillac script", 1.10, .592, .38, { fg: "#0e0f11" }); p.logo("Claro", 1.18, .43, .22, { fg: W });
      // silver nose, darkening towards the cockpit
      p.skin(fade(1.45, 2.35, [0, "rgba(233,234,236,0)"], [.55, "rgba(200,203,207,.85)"], [1, "#e9eaec"]), [[1.45, 0], [2.95, 0], [2.95, .13], [2.62, .13], [2.2, .145], [1.8, .165], [1.45, .185]]);
      p.overNum("plain", 1.62, .11, { fg: W }); p.over("TWG", 2.06, .11, { fg: "#0e0f11" }); p.over("Tommy", 2.18, .105); p.over("Gainbridge", 2.29, .125, { fg: "#0e0f11" }); p.over("Tenneco", 2.38, .125, { fg: "#0e0f11" }); p.over("Pirelli", 2.475, .125, { fg: "#0e0f11", mono: true }); p.over("Cadillac", 2.65, .11, { fg: "#0e0f11" });
    },
    trim(t) {
      const D = "#0e0f11", S = "#dfe1e4"; t.plain(D); t.ring((g) => { g.fillStyle = "#0b0c0d"; g.fillRect(-.24, -.24, .48, .48); band(g, "#eceef0", .160, .2265); });
      t.side("rwep", (p) => { p.fill(D); p.shape("#c9ccd0", [[-2.5, 1], [-1.8, 1], [-1.8, .78], [-2.1, .765], [-2.5, .745]]); p.logo("IFS", -2.18, .86, .35, { fg: "#17181a" }); });
      t.side("fwep", (p) => p.fill("#a9adb2")); t.side("board", (p) => { p.fill(CARBON); p.logo("Jim Beam", .84, .335, .25, { fg: W }); p.logo("TWG", .54, .225, .08, { fg: W }); p.logo("GM", .65, .225, .045, { fg: W }); });
      t.wing("fw", (p) => { p.fill(D); p.shape(S, [[.09, 2.74], [.69, 2.55], [.69, 2.18], [.09, 2.40]]); let q = 11; const r = () => (q = (q * 16807) % 2147483647) / 2147483647; both((s) => { p.shape(S, [[s * .13, 2.94], [s * .69, 2.76], [s * .69, 2.55], [s * .13, 2.74]]); for (let i = 0; i < 19; i++) { const y = .14 + i * .029, w = .008 + r() * .017, a = r() * .11, b = .10 + r() * .12, c = 2.755 - (y - .1) * .33; p.shape(D, [[s * y, c + a], [s * (y + w), c + a - .005], [s * (y + w), c + b], [s * y, c + b + .005]]); } }); });
      t.wing("rwF", (p) => { p.fill(CARBON); p.shape("#eceef0", [[-.6, -2.4], [.6, -2.4], [.6, -2.115], [-.6, -2.115]]); p.logo("Cadillac wordmark", 0, -2.225, .90, { fg: D }); }); t.wing("rwB", (p) => { p.fill(D); p.logo("Cadillac wordmark", 0, -2.20, .84, { fg: W }); });
      halo(t, D, (p) => { p.shape(fade(p.px(-.92, 0)[0], p.px(.92, 0)[0], [0, D], [.40, "#8d9298"], [.5, "#e9eaec"], [.60, "#8d9298"], [1, D]), [[-.93, .5], [.93, .5], [.93, -.5], [-.93, -.5]]); p.logo("Cadillac", 0, .12, .055, { fg: D }); both((s) => { p.logo("Tommy", s * .55, .05, .05); p.text(t.code, s * .44, .05, .015, { fg: W }); }); });
      t.mirror((p) => { p.fill(D); p.logo("TWG", 0, 0, .08, { fg: W }); }); helmet(t);
    },
  },

  "Haas F1 Team": {
    base: "#f2f2f0", yellow: 87, small: "#1a1b1d", tip: "#f2f2f0", ownE: true, rescue: [.14, .70],
    body(p) {
      const D = "#121315", R = "#e2001f";
      p.shape(D, [[-1.7, .56], [-1.09, .565], [-1.00, .505], [-.93, .415], [-1.00, .37], [-1.06, .25], [-1.12, .16], [-.64, .15], ...C([-.40, .155], [-.13, .175], [.08, .215], [.25, .27], [.38, .345], [.50, .44], [.60, .50]), [.72, .475], [1.30, .47], [1.9, .36], [2.3, .275], [2.95, .18], [2.95, 0], [-1.7, 0]]);
      // red dart with a black edge, from behind the cockpit to the tail
      const up = [p.at(-1.7, .650), p.at(-1.34, .690), p.at(-.95, .672), p.at(-.70, .662), p.at(-.50, .658)], low = [p.at(-.62, .598), p.at(-.80, .586), p.at(-1.10, .568)];
      p.skin(D, [...up, ...C(up[4], [-.20, .385], [.24, .318]), ...C([.24, .328], [-.20, .402], p.at(-.50, .640)), p.at(-.95, .650), p.at(-1.34, .662), p.at(-1.7, .625)]);
      p.skin(R, [...C([.23, .330], [-.20, .404], p.at(-.50, .638)), p.at(-.95, .648), p.at(-1.46, .648), low[2], low[1], low[0], ...C(p.at(-.50, .606), [-.20, .450], [.05, .385], [.23, .336])]);
      p.shape(R, [[-.44, 1.2], [-.44, .955], [-.395, .885], [.0, .87], [.1, .87], [.1, 1.2]]);
      p.logo("GR", -1.04, .845, .88, { fg: D, h: .235, slope: .13, tall: true }); 
      p.logo("Ruckus", -.25, .965, .23, { fg: W }); p.stamp(-.38, .80, .042, .042, (g, w) => { g.strokeStyle = g.fillStyle = R; g.lineWidth = w * .07; g.beginPath(); g.arc(w / 2, w / 2, w * .44, 0, 7); g.stroke(); g.font = `600 ${w * .6}px Arial`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("E", w / 2, w * .54); });
      for (let k = 0; k < 9; k++) { const x = .10 - k * .082; p.skin("rgba(14,15,17,.88)", [[x, .60], [x - .020, .60], [x - .055, .735], [x - .030, .735]]); p.skin("rgba(255,255,255,.55)", [[x + .004, .60], [x, .60], [x - .030, .735], [x - .026, .735]]); }
      p.logo("Haas", -.30, .385, 1.10, { fg: D, slope: .12 }); p.logo("FIX", .46, .565, .14, { fg: D }); p.logo("Orion180", .96, .565, .32, { fg: D }); p.logo("Insurance", .97, .518, .25, { fg: D });
      p.shape(D, [[.74, .665], [.90, .678], [1.24, .640], [1.55, .580], [1.55, .572], [1.22, .628], [.90, .655]]); p.shape(R, [[.76, .655], [.90, .667], [1.24, .628], [1.90, .492], [2.30, .372], [2.75, .245], [2.75, .232], [2.30, .352], [1.90, .468], [1.24, .600]]);
      p.skin(D, [[1.02, 0], [1.20, 0], [1.42, .035], [1.36, .085], [1.10, .10], [1.02, .10]]); p.skin(R, [[1.02, .10], [1.10, .10], [1.36, .085], [1.42, .035], [1.46, .035], [1.39, .105], [1.10, .125], [1.02, .125]]);
      p.over("GR Racing", 1.53, .15, { fg: D }); p.overNum("wide", 1.64, .115, { fg: D }); p.over("US flag", 1.79, .085); p.skin(R, [[1.86, 0], [2.02, 0], [2.02, .062], [1.86, .062]]); p.over("Haas", 1.945, .10, { fg: W }); p.over("NIC", 2.085, .10, { fg: D }); p.over("Zoomex", 2.17, .105, { fg: D }); p.over("Orion180", 2.25, .105, { fg: D }); p.over("Mphasis", 2.33, .10, { fg: D }); p.over("Pirelli", 2.41, .11, { fg: D, mono: true }); p.over("Playn Go", 2.54, .11, { fg: "#0a6ed1", mono: true }); p.over("Haas emblem", 2.72, .062);
    },
    trim(t) {
      const D = "#121315", R = "#e2001f", X = "#f2f2f0"; t.plain(X); t.ring((g) => { g.fillStyle = "#0b0c0d"; g.fillRect(-.24, -.24, .48, .48); });
      t.side("rwep", (p) => { p.fill(X); p.shape("#0a6ed1", [[-2.37, .895], [-1.97, .895], [-1.99, .815], [-2.39, .815]]); p.logo("Playn Go", -2.18, .855, .33, { fg: W }); p.logo("Singha", -2.17, .665, .27, { fg: D }); });
      t.side("fwep", (p) => { p.fill(X); p.shape(R, [[2.0, .5], [2.16, .5], [2.10, .32], [2.24, .14], [2.0, .1]]); p.logo("Haas", 2.44, .255, .36, { fg: R }); p.text("TOOLING.COM", 2.47, .19, .026, { fg: R }); });
      t.side("board", (p) => { p.fill(D); p.logo("Zoomex", .74, .30, .30, { fg: W }); });
      t.wing("fw", (p) => { p.fill(D); both((s) => { p.shape(X, [[s * .10, 2.735], [s * .69, 2.545], [s * .69, 2.18], [s * .10, 2.40]]); p.logo("GR", s * .39, 2.47, .46, { fg: D, turn: -s * FLAP, h: .19 }); p.logo("NIC", s * .43, 2.70, .20, { fg: W, turn: -s * SWEEP }); }); });
      t.wing("rwF", (p) => { p.fill(R); p.logo("Haas", 0, -2.16, .94, { fg: W, h: .26 }); }); t.wing("rwB", (p) => { p.fill(R); p.logo("Haas", 0, -2.19, .84, { fg: W }); });
      halo(t, X, (p) => { p.logo("Haas emblem", 0, .13, .030); both((s) => { p.logo("Orion180", s * .30, .05, .12, { fg: D }); p.shape("#0a6ed1", [[s * .40, .16], [s * .53, .16], [s * .53, -.03], [s * .40, -.03]]); p.logo("Playn Go", s * .465, .065, .10, { fg: W }); p.text(t.code, s * .60, .05, .015, { fg: D }); }); });
      t.mirror((p) => { p.fill(D); p.logo("Ruckus", 0, 0, .10, { fg: W }); }); helmet(t);
    },
  },

  "Alpine": {
    base: "#0c74e4", yellow: 43, tip: "carbon", rescue: [.24, .725],
    body(p) {
      const P = "#ff62b4", N = "#141a4a";
      p.shape((g) => { const k = g.createLinearGradient(-1.3, 0, .6, 0); k.addColorStop(0, "#0a4cc4"); k.addColorStop(1, "rgba(12,116,228,0)"); return k; }, [[-1.7, .55], [.6, .60], [.6, .1], [-1.7, .1]]);
      // carbon spine and tail, pink arrow panel, then the blue
      p.shape(CARBON, [[-1.7, 1.2], [-.58, 1.2], [-.68, 1.0], [-.90, .925], [-1.22, .815], [-1.7, .60]], { only: "fin" }); p.skin(CARBON, [[-1.7, 0], [-.60, 0], [-.90, .06], [-.93, .08], [-.60, .86], [-1.0, .80], [-1.14, .72], [-1.7, .72]]);
      p.shape(CARBON, [[-1.7, .42], [-1.13, .41], ...C([-1.10, .355], [-1.04, .28], [-.86, .222], [-.40, .205], [.02, .232], [.28, .285], [.41, .335], [.48, .42], [.52, .51]), [.62, .435], [1.22, .43], [1.46, .50], [1.9, .395], [2.3, .295], [2.62, .235], [2.95, .19], [2.95, 0], [-1.7, 0]]);
      p.shape(P, [[-1.47, .70], [-1.22, .86], [-1.00, .86], [-.97, .80], [-1.5, .60]], { only: "fin" }); p.skin(P, [[-1.46, 0], [-1.0, 0], [-.66, .84], [-1.10, .64], [-1.44, .06]]);
      p.logo("Alpine A", -1.075, .625, .56, { fg: "#e9edf4", slope: .10, h: .30 });
      p.num("plain", -1.45, .815, .150, { fg: W, fin: true, slant: .08 });
      p.logo("Eni", -.70, .865, .235, { fg: W }); p.stamp(-.43, .872, .215, .150, (g, w, h) => dog(g, w, h, W), { flip: true }); p.logo("Alpine A", -.18, .955, .12, { fg: W }); p.logo("Avature", -.17, .69, .26, { fg: W }); p.logo("Modo", .12, .69, .14, { fg: W });
      p.logo("MSC Cruises", .20, .495, .39, { fg: W, slope: .03 }); p.logo("BWT", -.37, .385, .64, { fg: P, line: N, lineWidth: 40, slope: .05 }); p.logo("ADA", -.93, .262, .085, { fg: W }); p.logo("Moser", 1.21, .56, .47, { fg: W, slope: -.04 });
      p.logo("Trak Racer", -.51, .185, .12, { fg: W }); p.logo("Mission", -.36, .185, .12, { fg: W }); p.logo("Delphi", -.20, .188, .14, { fg: W });
      // pink down the middle of the nose, blue at the tip
      p.skin(P, [[1.00, 0], [2.42, 0], ...C([2.42, 0], [2.41, .045], [2.36, .085], [2.28, .10]), [2.0, .112], [1.6, .135], [1.3, .155], [1.00, .175]]); p.skinLine(N, .008, [...C([2.43, 0], [2.42, .05], [2.365, .092], [2.28, .108]), [2.0, .120], [1.6, .143], [1.3, .163], [1.00, .183]]);
      p.over("BWT drop", 1.40, .055, { fg: N }); p.overNum("plain", 1.62, .11, { fg: N }); p.over("BWT", 1.86, .12, { fg: N }); p.over("Businessolver", 1.97, .14, { fg: N }); p.over("Pirelli", 2.07, .135, { fg: N, mono: true }); p.over("MSC Cruises", 2.18, .13, { fg: N }); p.over("Eni", 2.30, .08, { fg: N }); p.over("Alpine A", 2.62, .11, { fg: W });
    },
    trim(t) {
      const P = "#ff62b4", N = "#141a4a"; t.plain("#0c74e4"); t.ring((g) => { g.fillStyle = "#0b0c0d"; g.fillRect(-.24, -.24, .48, .48); });
      t.side("rwep", (p, s) => { p.fill(CARBON); p.shape(P, [[-2.5, 1], [-1.8, 1], [-1.8, .72], [-1.9, .685], [-2.40, .725], [-2.5, .75]]); const f = s === "R" ? 1 : -1; p.logo("Eni", -2.18 - f * .10, .855, .20, { fg: "#17181a" }); p.stamp(-2.18 + f * .115, .857, .18, .125, (g, w, h) => dog(g, w, h, "#17181a")); p.logo("IndraMind", -2.17, .655, .22, { fg: W }); });
      t.side("fwep", (p) => p.fill(P)); t.side("board", (p) => p.fill(CARBON));
      t.wing("fw", (p) => { p.fill(CARBON); both((s) => { p.shape(P, [[s * .14, 2.70], [s * .62, 2.545], [s * .62, 2.24], [s * .14, 2.43]]); p.logo("BWT", s * .38, 2.475, .38, { fg: N, line: W, lineWidth: 22, turn: -s * FLAP }); p.logo("Businessolver", s * .35, 2.735, .22, { fg: W, turn: -s * SWEEP }); p.logo("Eni", s * .56, 2.665, .08, { fg: W, turn: -s * SWEEP }); }); });
      t.wing("rwF", (p) => { p.fill(P); p.logo("BWT", 0, -2.17, .72, { fg: N, line: W, lineWidth: 24 }); }); t.wing("rwB", (p) => { p.fill(P); p.logo("BWT", 0, -2.19, .66, { fg: N, line: W, lineWidth: 22 }); });
      halo(t, P, (p) => { p.logo("BWT", 0, .13, .055, { fg: N }); both((s) => { p.logo("Businessolver", s * .42, .05, .15, { fg: N }); p.text(t.code, s * .26, .05, .015, { fg: N }); }); });
      t.mirror((p) => { p.fill("#101114"); p.logo("Castore", 0, 0, .045, { fg: W }); }); helmet(t);
    },
  },

  // ------------------------------------------------ grids of earlier seasons, for the replays: simpler, after the real cars
  "Kick Sauber": {
    base: "#111413", tip: "#4dee1c",
    body(p) {
      const G = "#4dee1c", D = "#0b0d0c"; p.shape(G, [[-1.7, 1.2], [-.95, 1.2], [-.60, .72], [-.38, .50], [-.30, .28], [-1.7, .22]]); for (let i = 0; i < 4; i++) p.shape(D, [[-1.02 + i * .10, 1.2], [-.96 + i * .10, 1.2], [-.56 + i * .10, .66], [-.36 + i * .10, .28], [-.41 + i * .10, .28], [-.62 + i * .10, .66]]);
      p.skin(G, [[1.55, 0], [2.95, 0], [2.95, 1.2], [2.35, .5], [1.9, .12]]); p.shape(CARBON, [[-1.7, .22], [.5, .22], [.6, .45], [1.3, .44], [2.95, .15], [2.95, 0], [-1.7, 0]]);
      p.num("plain", -1.42, .80, .145, { fg: D, fin: true }); p.logo("Stake", -.42, .92, .26, { fg: G }); p.logo("Kick", .02, .45, .46, { fg: G }); p.logo("Kick", -.92, .40, .38, { fg: D }); p.logo("Stake", 1.05, .565, .20, { fg: W }); p.overNum("plain", 1.45, .12, { fg: G }); p.over("Kick", 2.05, .13, { fg: D }); p.over("Pirelli", 2.30, .12, { fg: D, mono: true });
    },
    trim(t) { const G = "#4dee1c", D = "#0b0d0c"; t.plain("#111413"); t.ring((g) => { g.fillStyle = D; g.fillRect(-.24, -.24, .48, .48); band(g, G, .215, .2265); }); t.side("rwep", (p) => { p.fill(D); p.logo("Stake", -2.17, .84, .32, { fg: G }); }); t.side("fwep", (p) => p.fill(G)); t.side("board", (p) => p.fill(CARBON)); t.wing("fw", (p) => { p.fill(D); both((s) => p.logo("Kick", s * .40, 2.45, .28, { fg: G, turn: -s * FLAP })); }); t.wing("rwF", (p) => { p.fill(D); p.logo("Kick", 0, -2.2, .5, { fg: G }); }); t.wing("rwB", (p) => { p.fill(D); p.logo("Stake", 0, -2.2, .42, { fg: G }); }); halo(t, D, (p) => both((s) => p.logo("Stake", s * .40, .05, .08, { fg: G }))); t.mirror((p) => p.fill(D)); helmet(t); },
  },
  "AlphaTauri": {
    base: "#16283f", tip: "#eef1f4",
    body(p) {
      const X = "#eef1f4", N = "#16283f"; p.shape(X, [[-.30, 1.2], [.1, 1.2], [.4, .66], [.6, .60], [.42, .36], [-.55, .22], [-1.15, .30], [-.55, .60]]); p.skin(X, [[1.30, 0], [2.95, 0], [2.95, 1.2], [2.4, .5], [1.7, .16]]); p.shape(CARBON, [[-1.7, .24], [.40, .24], [.6, .45], [1.3, .44], [2.95, .15], [2.95, 0], [-1.7, 0]]);
      p.num("plain", -1.42, .80, .145, { fg: W, fin: true }); p.logo("AlphaTauri", -.20, .43, .78, { fg: N }); p.logo("AlphaTauri", -.98, .62, .46, { fg: W }); p.logo("Red Bull", -.35, .92, .22, { fg: "#db0a29" }); p.logo("Honda", 1.05, .57, .26, { fg: W }); p.overNum("plain", 1.62, .12, { fg: N }); p.over("AlphaTauri", 1.95, .15, { fg: N }); p.over("Pirelli", 2.25, .12, { fg: N, mono: true });
    },
    trim(t) { const X = "#eef1f4", N = "#16283f"; t.plain(N); t.ring((g) => { g.fillStyle = "#0b0c0d"; g.fillRect(-.24, -.24, .48, .48); }); t.side("rwep", (p) => { p.fill(N); p.logo("AlphaTauri", -2.17, .84, .42, { fg: W }); }); t.side("fwep", (p) => p.fill(X)); t.side("board", (p) => p.fill(CARBON)); t.wing("fw", (p) => { p.fill(N); both((s) => p.logo("AlphaTauri", s * .40, 2.45, .36, { fg: W, turn: -s * FLAP })); }); t.wing("rwF", (p) => { p.fill(X); p.logo("AlphaTauri", 0, -2.2, .8, { fg: N }); }); t.wing("rwB", (p) => { p.fill(N); p.logo("AlphaTauri", 0, -2.2, .8, { fg: W }); }); halo(t, N); t.mirror((p) => p.fill(N)); helmet(t); },
  },
  "Alfa Romeo": {
    base: "#9a1026", tip: "#9a1026",
    body(p) {
      const D = "#111113", X = "#f1f1f0"; p.shape(D, [[-1.7, 1.2], [-.72, 1.2], [-.40, .66], [-.10, .25], [-1.7, .20]]); p.shape(X, [[-.72, 1.2], [-.66, 1.2], [-.34, .66], [-.04, .25], [-.10, .25], [-.40, .66]]); p.shape(CARBON, [[-1.7, .24], [.40, .24], [.6, .45], [1.3, .44], [2.95, .15], [2.95, 0], [-1.7, 0]]);
      p.num("plain", -1.42, .80, .145, { fg: W, fin: true }); p.logo("Alfa Romeo", .12, .455, .52, { fg: W }); p.logo("Stake", -.80, .42, .34, { fg: W }); p.logo("Orlen", -.95, .62, .30, { fg: W }); p.overNum("plain", 1.55, .12, { fg: W }); p.over("Alfa Romeo", 1.90, .15, { fg: W }); p.over("Pirelli", 2.25, .12, { fg: W, mono: true });
    },
    trim(t) { const D = "#111113", R = "#9a1026"; t.plain(R); t.ring((g) => { g.fillStyle = "#0b0c0d"; g.fillRect(-.24, -.24, .48, .48); }); t.side("rwep", (p) => { p.fill(D); p.logo("Stake", -2.17, .84, .32, { fg: W }); }); t.side("fwep", (p) => p.fill(R)); t.side("board", (p) => p.fill(CARBON)); t.wing("fw", (p) => { p.fill(D); both((s) => p.logo("Stake", s * .40, 2.45, .28, { fg: W, turn: -s * FLAP })); }); t.wing("rwF", (p) => { p.fill(D); p.logo("Alfa Romeo", 0, -2.2, .7, { fg: W }); }); t.wing("rwB", (p) => { p.fill(R); p.logo("Alfa Romeo", 0, -2.2, .7, { fg: W }); }); halo(t, D); t.mirror((p) => p.fill(D)); helmet(t); },
  },
};
SKINS.RB = SKINS["Racing Bulls"]; SKINS.Haas = SKINS["Haas F1 Team"];

/** Eni's six-legged dog, looking back over its shoulder at its own fire. Facing right; drawn by hand. */
function dog(g: CanvasRenderingContext2D, w: number, h: number, c: string) {
  g.save(); g.scale(w / 100, h / 70); g.fillStyle = g.strokeStyle = c; g.lineCap = "round"; g.lineJoin = "round";
  g.beginPath(); g.moveTo(14, 30); g.quadraticCurveTo(40, 22, 66, 27); g.lineTo(78, 22); g.quadraticCurveTo(86, 30, 82, 44); g.lineTo(18, 44); g.quadraticCurveTo(10, 38, 14, 30); g.fill();
  g.lineWidth = 6.2; for (const [x, f] of [[17, -3], [28, 1], [42, -2], [54, 2], [69, -1], [80, 3]]) { g.beginPath(); g.moveTo(x, 40); g.lineTo(x + f, 62); g.lineTo(x + f + 5, 65); g.stroke(); }
  g.beginPath(); g.moveTo(74, 28); g.lineTo(76, 10); g.lineTo(80, 2); g.lineTo(84, 9); g.lineTo(90, 12); g.lineTo(88, 28); g.fill(); g.beginPath(); g.moveTo(80, 10); g.lineTo(56, 9); g.lineTo(54, 14); g.lineTo(66, 16); g.lineTo(56, 19); g.lineTo(60, 23); g.lineTo(80, 21); g.fill();
  g.lineWidth = 3; for (const [y, l] of [[7, 20], [12, 26], [17, 18]]) { g.beginPath(); g.moveTo(52, y + 2); g.quadraticCurveTo(44, y - 5, 52 - l, y); g.stroke(); }
  g.lineWidth = 3.4; g.beginPath(); g.moveTo(14, 33); g.quadraticCurveTo(2, 34, 5, 50); g.stroke(); g.lineWidth = 2; for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(24 + i * 9, 26); g.lineTo(21 + i * 9, 20); g.stroke(); } g.restore();
}
