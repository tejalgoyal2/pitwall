// Feature extraction for the learned pit model. This file is the single source
// of truth: the offline training export (scripts/export-features.ts), the
// backtest, the browser and the Worker all call `features()`, so there is no
// train/serve skew by construction.
import type { RacePack } from "./types";
import { snapshot, statusAt, type CarState, type VirtualCar } from "./state";
import { decide, wetShare, type EngineDecision } from "./strategy";
import { lapCost, MAX_STINT } from "./tyre";
import type { TyreModel } from "./types";

export const FEATURES = [
  "tyre_age", "age_frac", "is_soft", "is_medium", "is_hard", "is_wet_tyre", "stint", "stops",
  "laps_left", "progress", "position", "gap_ahead", "gap_behind",
  "pace_delta3", "deg_slope6", "is_sc", "is_vsc", "sc_new", "rain", "wet_share",
  "pitted_last2", "ahead_pitted", "behind_pitted", "two_compounds", "pitloss_ratio",
  "model_deg_now", "engine_delta", "engine_score", "field_stopped", "age_vs_window",
] as const;
export type FeatureName = (typeof FEATURES)[number];

function slope(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 3) return 0;
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let a = 0, b = 0;
  for (let i = 0; i < n; i++) { a += (xs[i] - mx) * (ys[i] - my); b += (xs[i] - mx) ** 2; }
  return b ? a / b : 0;
}

export interface FeatureRow { x: number[]; engine: EngineDecision; me: CarState }

export function features(
  pack: RacePack, lap: number, ci: number, model: TyreModel, virt?: VirtualCar | null,
  snap?: CarState[], engine?: EngineDecision,
): FeatureRow | null {
  const s = snap ?? snapshot(pack, lap, virt);
  const me = s.find((c) => c.ci === ci);
  if (!me || me.retired || me.lapsDone < lap) return null;
  const car = pack.cars[ci];
  const idx = s.indexOf(me);
  const ahead = idx > 0 ? s[idx - 1] : null;
  const behind = s[idx + 1] ?? null;
  const st = statusAt(pack, lap);
  const prevSt = statusAt(pack, lap - 1);
  // recent pace in the current stint, fuel corrected
  const xs: number[] = [], ys: number[] = [];
  for (let L = lap; L >= 2 && xs.length < 6; L--) {
    if (car.stint[L - 1] !== car.stint[lap - 1]) break;
    const lt = car.lt[L - 1];
    if (lt == null || pack.status[L - 1] !== "G" || car.pit[L - 1] || car.pit[L - 2] || lt > pack.medLap * 1.1) continue;
    xs.push(L); ys.push(lt - model.fuel * L);
  }
  const best = ys.length ? Math.min(...ys) : 0;
  const recent = ys.slice(0, 3);
  const paceDelta = recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length - best : 0;
  let pittedLast2 = 0;
  for (const c of pack.cars) if (c.pit[lap - 1] || c.pit[lap - 2]) pittedLast2++;
  const eng = engine ?? decide(pack, lap, ci, model, virt);
  const cap = (v: number, m = 60) => Math.max(-m, Math.min(m, v));
  const dry = me.used.filter((c) => c === "S" || c === "M" || c === "H");
  // how far through the pit window the field is, and how my tyre age compares
  // with the ages at which cars on my compound have pitted so far this race
  let ahead_stops = 0, running = 0;
  const pitAges: number[] = [];
  for (const c of s) {
    if (c.retired || c.lapsDone < lap) continue;
    running++;
    if (c.stops > me.stops) ahead_stops++;
  }
  for (const c of pack.cars) for (let i = 0; i < lap; i++) if (c.pit[i] === 1 && c.cmp[i] === me.cmp && c.age[i] != null) pitAges.push(c.age[i] as number);
  pitAges.sort((a, b) => a - b);
  const window = pitAges.length >= 3 ? me.age - pitAges[Math.floor(pitAges.length / 2)] : -30;
  const x = [
    me.age, me.age / MAX_STINT[me.cmp], +(me.cmp === "S"), +(me.cmp === "M"), +(me.cmp === "H"), +(me.cmp === "I" || me.cmp === "W"),
    me.stint, me.stops,
    pack.laps - lap, lap / pack.laps, me.pos,
    ahead && ahead.lapsDone === me.lapsDone ? cap(me.x - ahead.x) : 60,
    behind && behind.lapsDone === me.lapsDone ? cap(behind.x - me.x) : 60,
    cap(paceDelta, 10), cap(slope(xs, ys), 2), +(st === "S"), +(st === "V"), +((st === "S" || st === "V") && prevSt === "G"),
    pack.weather[lap - 1]?.[2] ?? 0, wetShare(pack, lap),
    pittedLast2,
    ahead ? +!!(pack.cars[ahead.ci].pit[lap - 1] || pack.cars[ahead.ci].pit[lap - 2]) : 0,
    behind ? +!!(pack.cars[behind.ci].pit[lap - 1] || pack.cars[behind.ci].pit[lap - 2]) : 0,
    +(new Set(dry).size >= 2), pack.pitLoss / pack.medLap,
    lapCost(model, me.cmp, me.age + 1) - lapCost(model, me.cmp, 1),
    cap(eng.raceTimeDelta, 30), cap(eng.score, 30),
    running ? ahead_stops / running : 0, cap(window, 30),
  ];
  return { x, engine: eng, me };
}

/** Label: did the car box at the end of the next lap? */
export function label(pack: RacePack, lap: number, ci: number): 0 | 1 {
  return pack.cars[ci].pit[lap] === 1 ? 1 : 0;
}
