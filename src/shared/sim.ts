// Counterfactual race simulator — the judge for the game and the backtest.
//
// We never re-simulate the whole race from scratch (that would add model error
// to every lap). Instead we take the car's *real* race time and adjust it by
// the modelled difference between the alternative strategy and what the team
// actually did:
//   T_cf = T_real - Σ realStopLoss + Σ cfStopLoss + Σ_laps [cost(cf tyre) - cost(real tyre)]
// using the hindsight tyre model of that race. Traffic and safety-car gap
// compression are not modelled (see README, "Limitations").
import type { Compound, RacePack } from "./types";
import { DRY } from "./types";
import { judgeModel, lapCost } from "./tyre";
import { lastLapOf, type VirtualCar } from "./state";

export interface Strategy { stops: { lap: number; cmp: Compound }[] } // lap = in-lap

export interface SimResult {
  time: number; delta: number; finishPos: number; realPos: number | null; legal: boolean; note: string | null;
  /** per-lap cumulative delta vs the real car (index = lap-1) */
  cum: number[];
}

/** What a stop at the end of `lap` costs, in seconds: less under a safety car, nothing under a red flag. */
export function stopLoss(pack: RacePack, lap: number): number {
  const s = pack.status[lap - 1];
  if (s === "R" || pack.status[lap] === "R") return 0; // tyres are changed for free under a red flag
  return s === "S" ? pack.pitLossSC : s === "V" ? (pack.pitLoss + pack.pitLossSC) / 2 : s === "R" ? 0 : pack.pitLoss;
}

/** Tyre sequence per lap for a strategy, starting from the car's real first-stint tyre. */
export function tyreTimeline(pack: RacePack, ci: number, strat: Strategy, upTo = pack.laps) {
  const car = pack.cars[ci];
  const startC = (car.cmp.find((c) => c && c !== "U") ?? "M") as Compound;
  const startAge = (car.age[0] ?? 1) - 1;
  const out: { c: Compound; age: number }[] = [];
  let c = startC, age = startAge;
  const stops = [...strat.stops].sort((a, b) => a.lap - b.lap);
  let si = 0;
  for (let lap = 1; lap <= upTo; lap++) {
    age += 1;
    out.push({ c, age });
    if (si < stops.length && stops[si].lap === lap) { c = stops[si].cmp; age = 0; si++; }
  }
  return out;
}

export function realStrategy(pack: RacePack, ci: number): Strategy {
  const car = pack.cars[ci];
  const stops: Strategy["stops"] = [];
  for (let i = 0; i < car.pit.length; i++) {
    if ((car.pit[i] === 1 || car.pit[i] === 2) && car.cmp[i + 1]) stops.push({ lap: i + 1, cmp: car.cmp[i + 1] as Compound });
  }
  return { stops };
}

export function simulate(pack: RacePack, ci: number, strat: Strategy): SimResult {
  const m = judgeModel(pack);
  const car = pack.cars[ci];
  const last = lastLapOf(pack, ci);
  const real = realStrategy(pack, ci);
  const realT = tyreTimeline(pack, ci, real, last);
  const cfT = tyreTimeline(pack, ci, strat, last);
  const cum: number[] = [];
  let d = 0;
  const realStopLaps = new Set(real.stops.map((s) => s.lap));
  const cfStopLaps = new Set(strat.stops.map((s) => s.lap));
  for (let lap = 1; lap <= last; lap++) {
    const a = realT[lap - 1], b = cfT[lap - 1];
    // under SC/VSC/red everyone is lapping at the delta: tyre differences mostly vanish
    const s = pack.status[lap - 1];
    const w = s === "G" ? 1 : s === "V" ? 0.3 : 0.15;
    if (a.c !== b.c || a.age !== b.age) d += w * (lapCost(m, b.c, b.age) - lapCost(m, a.c, a.age));
    if (realStopLaps.has(lap)) d -= stopLoss(pack, lap);
    if (cfStopLaps.has(lap)) d += stopLoss(pack, lap);
    cum.push(d);
  }
  const realTime = car.x[last - 1] ?? 0;
  const time = realTime + d;

  // legality
  const wetRace = pack.cars.some((c) => c.cmp.some((x) => x === "I" || x === "W"));
  const used = new Set(cfT.map((t) => t.c).filter((c) => DRY.includes(c)));
  let legal = true, note: string | null = null;
  if (!wetRace && used.size < 2 && last >= pack.laps - 1) { legal = false; note = "Only one dry compound used — disqualified under the two-compound rule"; }
  let age = 0;
  for (const t of cfT) { age = t.age; if (age > 60) { legal = false; note = "Tyres ran beyond 60 laps — they would not survive"; break; } }
  void age;

  // finishing position vs the field's real results on the same lap count
  let finishPos = 1;
  for (let j = 0; j < pack.cars.length; j++) {
    if (j === ci) continue;
    const lj = lastLapOf(pack, j);
    if (lj > last) { finishPos++; continue; }
    if (lj === last && (pack.cars[j].x[lj - 1] ?? Infinity) < time) finishPos++;
  }
  return { time, delta: d, finishPos, realPos: car.result.pos, legal, note, cum };
}

/** Running state of a diverged car, for the live tower during the game. */
export function virtualAt(pack: RacePack, ci: number, strat: Strategy, lap: number): VirtualCar {
  const tl = tyreTimeline(pack, ci, strat, Math.max(1, lap));
  const sim = simulate(pack, ci, strat);
  let cur = tl[tl.length - 1];
  const used = new Set<Compound>(tl.map((t) => t.c));
  const justStopped = strat.stops.find((s) => s.lap === lap);
  if (justStopped) { cur = { c: justStopped.cmp, age: 0 }; used.add(justStopped.cmp); }
  return {
    ci, stops: strat.stops.filter((s) => s.lap <= lap), cmp: cur.c, age: cur.age, used: [...used],
    delta: sim.cum[Math.min(lap, sim.cum.length) - 1] ?? 0,
  };
}
