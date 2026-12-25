// The light half of the liveries: colours any page may need. The painting itself (panels, logos, helmets) lives in
// paintshop.ts and skins.ts, which are only loaded together with the 3D car.

export interface Paint {
  /** main body colour, second colour, accent */ a: string; b: string; c: string;
  /** background the car is shown against */ room: string;
  /** finish: base roughness, metal flake, strength of the lacquer and how hazy it is */
  rough?: number; metal?: number; coat?: number; haze?: number; /** only the bare-metal greys are metallic, colours stay solid */ greyMetal?: boolean;
  /** colours of the small hard parts (see SWATCH in car.ts) */ kit?: Partial<Record<string, string | [string, number, number]>>;
}
const P: Record<string, Paint> = {
  McLaren: { a: "#ff7a00", b: "#2a2c2f", c: "#1f8f95", room: "#f07400", rough: .38, haze: .03 },
  Ferrari: { a: "#b8000d", b: "#ffffff", c: "#ffd800", room: "#c4001a", rough: .36, haze: .02, kit: { rim: "#141416" } },
  "Red Bull Racing": { a: "#12225c", b: "#0a1230", c: "#db0a29", room: "#1d2f6b", rough: .34, metal: .12, haze: .02 },
  Mercedes: { a: "#0d0f11", b: "#c3c8cc", c: "#00d7be", room: "#00a88f", rough: .36, metal: .12, haze: .03, kit: { nut: ["#b99a5a", .3, .95] } },
  "Aston Martin": { a: "#00665a", b: "#0c1110", c: "#c4e000", room: "#00685c", rough: .32, metal: .45, haze: .02 },
  Alpine: { a: "#0a58c8", b: "#0c0f16", c: "#ff5fb0", room: "#0b62d6", rough: .32, metal: .28, haze: .02 },
  Williams: { a: "#0d3fd6", b: "#0b1024", c: "#28b4f0", room: "#1a5fe0", rough: .32, metal: .15, haze: .02 },
  "Racing Bulls": { a: "#f3f5f8", b: "#1c39c0", c: "#db0a29", room: "#4a72ec", rough: .40, haze: .03 },
  "Haas F1 Team": { a: "#f1f1ef", b: "#141517", c: "#e6002b", room: "#8d959b", rough: .40, haze: .03 },
  Audi: { a: "#a7a49d", b: "#17181a", c: "#f2281c", room: "#d8d4cc", rough: .40, metal: .82, coat: .35, haze: .30, greyMetal: true, kit: { nut: ["#d8141c", .35, .6] } },
  Cadillac: { a: "#0e0f11", b: "#f0f1f2", c: "#aeb3b8", room: "#5b6168", rough: .36, haze: .03 },
  "Kick Sauber": { a: "#101312", b: "#070808", c: "#4dee1c", room: "#14b814", rough: .4 },
  AlphaTauri: { a: "#f1f4f7", b: "#16283f", c: "#5e8faa", room: "#3f6c86", rough: .5, coat: .5, haze: .2 },
  "Alfa Romeo": { a: "#9a1026", b: "#0f0f11", c: "#ffffff", room: "#9b1c33", rough: .36, metal: .3 },
};
P.RB = P["Racing Bulls"]; P.Haas = P["Haas F1 Team"];

export const paintFor = (team: string): Paint => P[team] ?? P.McLaren;
export const roomFor = (team: string) => paintFor(team).room;

/** Ink that reads on a colour. */
export function inkOn(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
  const l = .2126 * r + .7152 * g + .0722 * b;
  return 1.05 / (l + .05) >= 3.4 ? "#ffffff" : "#0d2129";
}
