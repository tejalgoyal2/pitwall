// Shared helpers for evaluating pit calls against what really happened.
import type { RacePack } from "./types";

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
