// The director. A full race is an hour and a half of mostly nothing; this picks
// the laps where a strategist would actually look up, and says why. It only uses
// what the pit wall could know on that lap.
import type { Compound, RacePack } from "../../shared/types";
import { COMPOUND_NAME, DRY } from "../../shared/types";
import { stopLoss, type Strategy, virtualAt } from "../../shared/sim";
import { lastLapOf, statusAt, type VirtualCar } from "../../shared/state";
import { wetShare } from "../../shared/strategy";
import { lapCost, liveTyreModel } from "../../shared/tyre";

export type MomentKind = "red" | "sc" | "rain" | "dry" | "must" | "ai" | "wear";
export interface Moment { kind: MomentKind; lap: number; title: string; text: string; urgent?: boolean }
export interface Asked { kind: MomentKind; lap: number; wear: number }
export interface Outlook { cost: number; pos: number; rejoin: number; wear: number; left: number; owes: boolean; wet: boolean }

const isWetTyre = (c: Compound) => c === "I" || c === "W";
export const wetRace = (pack: RacePack) => pack.cars.some((c) => c.cmp.some((x) => x === "I" || x === "W"));
/** A dry race must be run on two different dry tyres. */
export const typesUsed = (v: VirtualCar) => new Set(v.used.filter((c) => DRY.includes(c))).size;

export function wearOf(pack: RacePack, lap: number, v: VirtualCar) {
  const m = liveTyreModel(pack, Math.max(1, Math.min(lap, pack.laps - 1)));
  return Math.max(0, lapCost(m, v.cmp, v.age) - lapCost(m, v.cmp, 0));
}

/** Where the car is, and where a stop at the end of the next lap would drop it. */
export function outlook(pack: RacePack, ci: number, lap: number, v: VirtualCar): Outlook {
  const x = (pack.cars[ci].x[lap - 1] ?? 0) + v.delta, cost = stopLoss(pack, Math.min(pack.laps, lap + 1));
  const ahead = (t: number) => 1 + pack.cars.filter((c, j) => j !== ci && c.x[lap - 1] != null && (c.x[lap - 1] as number) < t).length;
  const raining = !!pack.weather[lap]?.[2] || !!pack.weather[lap - 1]?.[2];
  return { cost, pos: ahead(x), rejoin: ahead(x + cost), wear: wearOf(pack, lap, v), left: pack.laps - lap, owes: !wetRace(pack) && typesUsed(v) < 2, wet: raining || wetShare(pack, lap) > .15 };
}

/** `lap` has just been completed; a stop chosen now happens at the end of lap + 1. */
export function momentAt(pack: RacePack, ci: number, lap: number, v: VirtualCar, asked: Asked[], ai: { box: boolean; compound: Compound } | null): Moment | null {
  const next = lap + 1, left = pack.laps - lap;
  if (next >= pack.laps || lap < 1 || lap >= lastLapOf(pack, ci) - 1) return null;
  const now = statusAt(pack, lap), st = statusAt(pack, next), o = outlook(pack, ci, lap, v), last = asked[asked.length - 1], since = last ? lap - last.lap : 99;
  const lastOf = (k: MomentKind) => [...asked].reverse().find((a) => a.kind === k), fresh = v.age < 4, onWet = isWetTyre(v.cmp);
  const raining = (l: number) => !!pack.weather[l - 1]?.[2], share = wetShare(pack, lap), full = Math.round(pack.pitLoss), cost = Math.round(o.cost);

  if (st === "R" && now !== "R") return { kind: "red", lap, urgent: true, title: "Red flag", text: "The race is stopped. New tyres are free while everyone waits, so take them." };
  if ((st === "S" || st === "V") && now === "G" && !fresh && left > 3) return { kind: "sc", lap, urgent: true, title: st === "S" ? "Safety car" : "Virtual safety car", text: `Everyone has to slow down. A stop costs you about ${cost} seconds now, instead of ${full}.` };
  if (!onWet && raining(next) && !raining(lap) && left > 4) return { kind: "rain", lap, urgent: true, title: "It's starting to rain", text: "Slicks get worse as the track gets wetter. But go too early and rain tyres are slower if it only stays damp." };
  if (!onWet && share > .4 && (lastOf("rain")?.lap ?? -9) < lap - 2 && left > 4) return { kind: "rain", lap, urgent: true, title: "The track is wet", text: `${Math.round(share * 100)}% of the field is on rain tyres now. You're still on slicks, for better or worse.` };
  if (onWet && share < .5 && !raining(next) && !fresh && (lastOf("dry")?.lap ?? -9) < lap - 3 && left > 3) return { kind: "dry", lap, urgent: true, title: "The track is drying", text: "Cars are going back to slicks. Rain tyres cook themselves on a dry track." };
  if (o.owes && (left === 12 || left === 4)) return { kind: "must", lap, urgent: true, title: left === 4 ? "Last chance to stop" : "You still owe a stop", text: `You have to use two types of dry tyre in a race. So far it's only ${COMPOUND_NAME[v.cmp]}s, with ${left} laps left.` };
  if (since < 4 || fresh || left < 7) return null;
  if (ai?.box && (lastOf("ai")?.lap ?? -9) < lap - 5) return { kind: "ai", lap, title: "BOX-1 is pitting", text: `It's going for ${COMPOUND_NAME[ai.compound]}s. That costs it about ${cost} seconds now, and it's betting the fresh tyres will win them back.` };
  const w = lastOf("wear");
  if (o.wear >= 1.1 && (!w || o.wear >= w.wear + .6)) return { kind: "wear", lap, title: "Your tyres are fading", text: `You're losing ${o.wear.toFixed(1)} seconds a lap compared with new ones, and it only gets worse.` };
  // nobody should watch half a race without being asked anything
  if (!asked.length && lap === Math.round(pack.laps * .38)) return { kind: "wear", lap, title: "Time to think about a stop", text: `Your ${COMPOUND_NAME[v.cmp]}s are ${v.age} laps old. The cars around you will start stopping soon.` };
  return null;
}

/** A sensible tyre to have selected, so choosing one is optional. */
export function suggest(pack: RacePack, lap: number, v: VirtualCar, o: Outlook): Compound {
  if (o.wet) return isWetTyre(v.cmp) && wetShare(pack, lap) < .5 ? "M" : "I";
  const c: Compound = o.left > 26 ? "H" : o.left > 14 ? "M" : "S";
  return o.owes && c === v.cmp ? (c === "H" ? "M" : "H") : c;
}

/** The one change to a strategy that would have gained the most. Dry races only: the scorer can't judge slicks in the rain. */
export function bestChange(pack: RacePack, ci: number, strat: Strategy, simulate: (s: Strategy) => { time: number; legal: boolean; finishPos: number }) {
  if (wetRace(pack)) return null;
  const base = simulate(strat), N = pack.laps; let best: { text: string; gain: number; pos: number; strat: Strategy } | null = null;
  const test = (stops: Strategy["stops"], text: string) => { const s = { stops: [...stops].sort((a, b) => a.lap - b.lap) }; if (s.stops.some((x, i) => i && x.lap - s.stops[i - 1].lap < 4)) return; const r = simulate(s); if (!r.legal) return; const gain = (base.legal ? base.time : Infinity) - r.time; if (!best || gain > best.gain) best = { text, gain, pos: r.finishPos, strat: s }; };
  const under = (l: number) => (pack.status[l - 1] === "S" ? ", under the safety car" : pack.status[l - 1] === "V" ? ", under the virtual safety car" : "");
  strat.stops.forEach((s, i) => {
    const rest = strat.stops.filter((_, k) => k !== i); test(rest, `skipping your lap ${s.lap} stop`);
    for (let l = 2; l < N - 2; l++) for (const c of DRY) { if (l === s.lap && c === s.cmp) continue; test([...rest, { lap: l, cmp: c }], l === s.lap ? `taking ${COMPOUND_NAME[c]}s on lap ${l} instead of ${COMPOUND_NAME[s.cmp]}s` : `pitting on lap ${l}${under(l)}, instead of lap ${s.lap}${c === s.cmp ? "" : `, and taking ${COMPOUND_NAME[c]}s`}`); }
  });
  for (let l = 2; l < N - 2; l++) for (const c of DRY) test([...strat.stops, { lap: l, cmp: c }], `an extra stop on lap ${l}${under(l)} for ${COMPOUND_NAME[c]}s`);
  return best as { text: string; gain: number; pos: number; strat: Strategy } | null;
}

export { virtualAt };
