// Tyre performance model.
//
// Lap time is decomposed as  base(driver) + fuel*lap + off[c] + lin[c]*age + quad[c]*age^2.
// Only the tyre part matters for comparing strategies, so everything here is
// "seconds relative to a fresh fastest compound".
//
// Two flavours:
//  - the *live* model, re-estimated each lap from laps the field has completed
//    so far and shrunk towards the pre-race prior (no look-ahead), and
//  - the *judge* model, fitted in hindsight over the whole race; used only to
//    score counterfactual strategies after the chequered flag.
import type { Compound, RacePack, TyreCoef, TyreModel } from "./types";
import { fitTyreModel } from "./fit";

export const MAX_STINT: Record<Compound, number> = { S: 28, M: 38, H: 50, I: 40, W: 30, U: 40 };

const FALLBACK: Record<Compound, TyreCoef> = {
  S: { off: 0, lin: 0.09, quad: 0.002 },
  M: { off: 0.35, lin: 0.06, quad: 0.001 },
  H: { off: 0.7, lin: 0.04, quad: 0.0005 },
  I: { off: 0, lin: 0.05, quad: 0.001 },
  W: { off: 3, lin: 0.05, quad: 0.001 },
  U: { off: 0.4, lin: 0.06, quad: 0.001 },
};

export function coef(m: TyreModel, c: Compound): TyreCoef {
  return m.compounds[c] ?? m.compounds.M ?? FALLBACK[c];
}

/** Tyre time cost (s) of one lap on compound c at a given age (laps on the tyre). */
export function lapCost(m: TyreModel, c: Compound, age: number): number {
  const k = coef(m, c);
  return k.off + k.lin * age + k.quad * age * age;
}

/** Sum of lapCost over n laps starting at age a0 (closed form, O(1)). */
export function stintCost(m: TyreModel, c: Compound, a0: number, n: number): number {
  if (n <= 0) return 0;
  const k = coef(m, c);
  const a1 = a0 + n - 1;
  const s1 = ((a0 + a1) * n) / 2;
  const sq = (x: number) => (x * (x + 1) * (2 * x + 1)) / 6;
  const s2 = sq(a1) - sq(a0 - 1);
  return k.off * n + k.lin * s1 + k.quad * s2;
}

export function isClean(pack: RacePack, ci: number, lap: number): boolean {
  const car = pack.cars[ci];
  const i = lap - 1;
  const lt = car.lt[i];
  if (lt == null || lap < 2) return false;
  if (pack.status[i] !== "G" || pack.status[i - 1] !== "G") return false;
  if (car.pit[i] || car.pit[i - 1]) return false;
  if (lt > pack.medLap * 1.1) return false;
  if (pack.weather[i]?.[2]) return false;
  return true;
}

/**
 * Live tyre model at the end of `lap`: the fixed-effects estimator on the laps
 * completed so far, shrunk to the pre-race prior. Cached per (pack, lap).
 */
const liveCache = new WeakMap<RacePack, Map<number, TyreModel>>();
export function liveTyreModel(pack: RacePack, lap: number): TyreModel {
  let m = liveCache.get(pack);
  if (!m) { m = new Map(); liveCache.set(pack, m); }
  const hit = m.get(lap);
  if (hit) return hit;
  const fit = fitTyreModel(pack, pack.prior, { upTo: lap, strength: 1 });
  const out: TyreModel = { fuel: fit.fuel, compounds: fit.compounds, resid_sd: fit.resid_sd };
  m.set(lap, out);
  return out;
}

export function judgeModel(pack: RacePack): TyreModel {
  if (!pack.judge) return liveTyreModel(pack, pack.laps);
  // fill missing compounds from the prior so counterfactuals on unused tyres are defined
  const comp = { ...pack.judge.compounds };
  for (const c of ["S", "M", "H", "I", "W"] as Compound[]) {
    if (!comp[c]) {
      const p = pack.prior.compounds[c] ?? FALLBACK[c];
      // anchor unknown compounds relative to the race's observed medium/hard
      comp[c] = { ...p };
    }
  }
  return { ...pack.judge, compounds: comp };
}
