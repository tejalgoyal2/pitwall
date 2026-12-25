// Shared helpers for evaluating pit calls against what really happened.
import type { Compound, RacePack } from "./types";
import { lastLapOf } from "./state";

export type StopCategory = "safety-car" | "weather" | "damage" | "reactive" | "late" | "planned";

/** Why did the team box at the end of `inLap`? Heuristic tags used for error analysis. */
export function stopCategory(pack: RacePack, ci: number, inLap: number): StopCategory {
  const car = pack.cars[ci];
  const i = inLap - 1;
  const st = pack.status[i] ?? "G";
  const prev = pack.status[i - 1] ?? "G";
  const from = car.cmp[i], to = car.cmp[i + 1];
  const wet = (c: string | null | undefined) => c === "I" || c === "W";
  if (wet(from) !== wet(to)) return "weather";
  if (st === "S" || st === "V" || prev === "S" || prev === "V" || st === "R") return "safety-car";
  const age = car.age[i] ?? 0;
  if (inLap <= 3 || age <= 5) return "damage";
  if (pack.laps - inLap <= 6) return "late";
  for (const other of pack.cars) {
    if (other === car) continue;
    if (!(other.pit[i - 1] || other.pit[i - 2])) continue;
    const myPos = car.pos[i - 1], op = other.pos[i - 1];
    if (myPos && op && Math.abs(myPos - op) === 1) return "reactive";
  }
  return "planned";
}

export interface Episode { lap: number; laps: number[] }

/** Collapse a per-lap call series into "fire" episodes (consecutive BOX laps count once). */
export function episodes(calls: boolean[], startLap = 1): Episode[] {
  const out: Episode[] = [];
  let cur: Episode | null = null;
  calls.forEach((c, k) => {
    const lap = startLap + k;
    if (c) { if (!cur) { cur = { lap, laps: [] }; out.push(cur); } cur.laps.push(lap); }
    else cur = null;
  });
  return out;
}

/** The next real stop after `lap`: how many laps away (0 = none seen), how many laps we could have seen one in, and the tyre fitted. */
export function nextStop(pack: RacePack, ci: number, lap: number, within: number): { stop: number; seen: number; tyre: Compound | null } {
  const car = pack.cars[ci], last = lastLapOf(pack, ci), end = Math.min(last, pack.laps - 1); let seen = 0;
  for (let k = 1; k <= within && lap + k <= end; k++) {
    const L = lap + k;
    if (car.pit[L - 1] === 2 || (car.pit[L - 1] === 1 && car.result.dnf && last <= L + 1)) break; // a free change under a red flag, or coming in to retire
    seen = k;
    if (car.pit[L - 1] === 1) return { stop: k, seen, tyre: car.cmp[L] };
  }
  return { stop: 0, seen, tyre: null };
}

/** Finishing place per car: the classification, then retirements by distance. 0 for disqualified cars, which nobody can see coming. */
export function finalPlaces(pack: RacePack): number[] {
  const order = pack.cars.map((c, i) => ({ i, k: c.result.dsq || !lastLapOf(pack, i) ? null : c.result.pos ?? 100 - lastLapOf(pack, i) / 1000 })).filter((v) => v.k != null).sort((a, b) => a.k! - b.k!);
  return pack.cars.map((_, i) => order.findIndex((v) => v.i === i) + 1);
}
