// The strategy engine: a small, deterministic race simulator that the AI race
// engineer uses as a tool. Everything it sees is causal — the race up to the
// line at `lap`, the pre-race prior and the live tyre model. No future laps.
//
// Question it answers each lap: "box at the end of the next lap, or stay out?"
//  1. Race-time optimiser: best remaining plan (0–2 more stops, any legal
//     compound order) that boxes now vs. best plan that boxes later.
//  2. Track-position layer: undercut on the car ahead, cover the car behind,
//     traffic on rejoin.
//  3. Weather layer: crossover between slicks and intermediates.
import type { Compound, RacePack } from "./types";
import { DRY } from "./types";
import { lapCost, MAX_STINT, stintCost } from "./tyre";
import type { TyreModel } from "./types";
import { snapshot, statusAt, type CarState, type VirtualCar } from "./state";

export interface Plan { stops: { lap: number; cmp: Compound }[]; time: number }

export interface EngineDecision {
  call: "BOX" | "STAY";
  compound: Compound;
  score: number;            // seconds in favour of boxing now (>0 => box)
  confidence: number;       // 0..1
  raceTimeDelta: number;    // stayOut.time - boxNow.time
  boxNow: Plan | null;
  stayOut: Plan | null;
  undercut: { target: string; gap: number; gain: number } | null;
  cover: { threat: string; gap: number } | null;
  rejoin: { pos: number; behind: string | null; gap: number } | null;
  weather: string | null;
  reasons: string[];
}

export interface EngineOpts {
  /** seconds the box-now plan must win by (risk of any stop) */
  margin?: number;
  /** value (s) of gaining/protecting a position via undercut / cover */
  positionValue?: number;
  /** extra seconds required when boxing now means one more stop than staying out */
  extraStop?: number;
  /** cost (s) per position lost on track that has to be re-passed */
  passCost?: number;
}
export const DEFAULT_OPTS: Required<EngineOpts> = { margin: 1, positionValue: 1, extraStop: 7, passCost: 0.3 }; // grid-searched on 2023–2025 (scripts/backtest.ts --tune)

function pitLossFor(pack: RacePack, statusNow: string, now: boolean): number {
  if (now && (statusNow === "S" || statusNow === "V")) return statusNow === "S" ? pack.pitLossSC : (pack.pitLoss + pack.pitLossSC) / 2;
  return pack.pitLoss;
}

/** Fraction of running cars on wet-weather tyres at the end of `lap`. */
export function wetShare(pack: RacePack, lap: number): number {
  let wet = 0, n = 0;
  for (const car of pack.cars) {
    const c = car.cmp[lap - 1];
    if (!c || car.x[lap - 1] == null) continue;
    n++;
    if (c === "I" || c === "W") wet++;
  }
  return n ? wet / n : 0;
}

interface Ctx { m: TyreModel; N: number; L: number; lossNow: number; lossLater: number; needTwo: boolean }

/** Best cost of finishing from lap `from` (first lap on a fresh set of `c`) with up to `k` more stops. */
function bestTail(ctx: Ctx, from: number, c: Compound, k: number, used: Set<Compound>, comps: Compound[]): Plan {
  const laps = ctx.N - from + 1;
  let best: Plan = { stops: [], time: Infinity };
  const usedAfter = new Set(used); usedAfter.add(c);
  // two-compound rule: in a dry race the plan must have run two different dry compounds
  const legalNoStop = !ctx.needTwo || usedAfter.size - (usedAfter.has("I") ? 1 : 0) - (usedAfter.has("W") ? 1 : 0) >= 2;
  if (laps <= MAX_STINT[c] && legalNoStop) best = { stops: [], time: stintCost(ctx.m, c, 1, laps) };
  if (k <= 0) return best;
  const step = laps > 30 ? 2 : 1;
  for (let p = from + 4; p <= ctx.N - 3; p += step) {
    const len = p - from + 1;
    if (len > MAX_STINT[c]) break;
    const head = stintCost(ctx.m, c, 1, len) + ctx.lossLater;
    if (head >= best.time) continue;
    for (const c2 of comps) {
      const tail = bestTail(ctx, p + 1, c2, k - 1, usedAfter, comps);
      const t = head + tail.time;
      if (t < best.time) best = { stops: [{ lap: p, cmp: c2 }, ...tail.stops], time: t };
    }
  }
  return best;
}

export function decide(
  pack: RacePack, lap: number, ci: number, model: TyreModel,
  virt?: VirtualCar | null, opts: EngineOpts = {},
): EngineDecision {
  const N = pack.laps;
  const o = { ...DEFAULT_OPTS, ...opts };
  const margin = o.margin;
  const posValue = o.positionValue;
  const snap = snapshot(pack, lap, virt);
  const me = snap.find((c) => c.ci === ci) as CarState;
  const reasons: string[] = [];
  const empty: EngineDecision = {
    call: "STAY", compound: me?.cmp ?? "M", score: -99, confidence: 0.99, raceTimeDelta: 0, boxNow: null, stayOut: null,
    undercut: null, cover: null, rejoin: null, weather: null, reasons,
  };
  if (!me || me.retired || lap >= N - 1 || lap < 1) return empty;

  const st = statusAt(pack, lap);
  const rain = !!pack.weather[lap - 1]?.[2];
  const wet = wetShare(pack, lap);
  const wetMode = wet > 0.4 || (rain && wet > 0.15);
  const comps: Compound[] = wetMode ? ["I"] : DRY;
  const used = new Set(me.used.filter((c) => c !== "U"));
  const needTwo = !wetMode && !pack.cars.some((c) => c.cmp.some((x) => x === "I" || x === "W"));
  const cur = me.cmp === "U" ? "M" : me.cmp;

  // ---- weather crossover --------------------------------------------------
  let weather: string | null = null;
  if (wetMode && (cur === "S" || cur === "M" || cur === "H")) weather = "Track is wet — slicks are the wrong tyre";
  if (!wetMode && (cur === "I" || cur === "W") && wet < 0.4) weather = "Track drying — the field is on slicks";
  if (weather) {
    const target: Compound = wetMode ? "I" : (N - lap > 25 ? "H" : "M");
    reasons.push(weather);
    return { ...empty, call: "BOX", compound: target, score: 10, confidence: 0.9, weather, reasons };
  }

  // ---- race-time optimiser ----------------------------------------------
  const lossNow = pitLossFor(pack, st, true);
  const ctx: Ctx = { m: model, N, L: lap, lossNow, lossLater: pack.pitLoss, needTwo };
  const maxStops = N - lap > 40 ? 2 : N - lap > 12 ? 2 : 1;
  // box now: run lap+1 on current tyres, stop, fresh set from lap+2
  const inLap = lapCost(model, cur, me.age + 1);
  let boxNow: Plan | null = null;
  for (const c of comps) {
    const tail = bestTail(ctx, lap + 2, c, maxStops - 1, used, comps);
    const t = inLap + lossNow + tail.time;
    if (!boxNow || t < boxNow.time) boxNow = { stops: [{ lap: lap + 1, cmp: c }, ...tail.stops], time: t };
  }
  // stay out: keep going for at least one more lap, stop later (or never)
  let stayOut: Plan | null = null;
  const remaining = N - lap;
  const curLegal = !needTwo || new Set([...used, cur].filter((x) => DRY.includes(x))).size >= 2;
  if (curLegal && me.age + remaining <= MAX_STINT[cur] * 1.15) {
    stayOut = { stops: [], time: stintCost(model, cur, me.age + 1, remaining) };
  }
  for (let p = lap + 2; p <= N - 2; p++) {
    if (me.age + (p - lap) > MAX_STINT[cur] * 1.15) break;
    const head = stintCost(model, cur, me.age + 1, p - lap) + pack.pitLoss;
    if (stayOut && head >= stayOut.time) continue;
    for (const c of comps) {
      const usedNow = new Set(used); usedNow.add(cur);
      const tail = bestTail(ctx, p + 1, c, maxStops - 1, usedNow, comps);
      const t = head + tail.time;
      if (!stayOut || t < stayOut.time) stayOut = { stops: [{ lap: p, cmp: c }, ...tail.stops], time: t };
    }
  }
  if (!boxNow) return empty;
  const raceTimeDelta = stayOut ? stayOut.time - boxNow.time : 30;
  let score = raceTimeDelta - margin;
  const compound = boxNow.stops[0].cmp;
  if (raceTimeDelta > 0) reasons.push(`Boxing now is ${raceTimeDelta.toFixed(1)}s quicker to the flag than the best stay-out plan`);
  else reasons.push(`Staying out is ${(-raceTimeDelta).toFixed(1)}s quicker — ${stayOut?.stops[0]?.lap ? `next stop around lap ${stayOut.stops[0].lap}` : "these tyres can make the flag"}`);
  if (st === "S" || st === "V") reasons.push(`${st === "S" ? "Safety car" : "VSC"}: stop costs ~${lossNow.toFixed(0)}s instead of ${pack.pitLoss.toFixed(0)}s`);

  // ---- track position --------------------------------------------------
  const idx = snap.indexOf(me);
  const ahead = idx > 0 ? snap[idx - 1] : null;
  const behind = idx < snap.length - 1 ? snap[idx + 1] : null;
  let undercut: EngineDecision["undercut"] = null;
  let cover: EngineDecision["cover"] = null;
  const fresh = (c: Compound, a: number) => lapCost(model, cur, a + 1) + lapCost(model, cur, a + 2) - lapCost(model, c, 1) - lapCost(model, c, 2);
  if (ahead && !ahead.retired && ahead.lapsDone === me.lapsDone && !ahead.pittedThisLap) {
    const gap = me.x - ahead.x;
    const aheadDeg = lapCost(model, ahead.cmp, ahead.age + 1) + lapCost(model, ahead.cmp, ahead.age + 2) - lapCost(model, compound, 1) - lapCost(model, compound, 2);
    const outLapPenalty = 0.8;
    if (gap < 3.5 && aheadDeg - outLapPenalty > gap && raceTimeDelta > -6 && me.age > 6) {
      undercut = { target: ahead.code, gap, gain: aheadDeg - outLapPenalty };
      score += posValue;
      reasons.push(`Undercut on ${ahead.code}: ${gap.toFixed(1)}s ahead, fresh tyres worth ~${(aheadDeg - outLapPenalty).toFixed(1)}s over two laps`);
    }
  }
  if (behind && !behind.retired && behind.lapsDone === me.lapsDone) {
    const gap = behind.x - me.x;
    const justPitted = pack.cars[behind.ci].pit[lap - 1] === 1;
    if (justPitted && gap < pack.pitLoss + 3 && raceTimeDelta > -8 && me.age > 6) {
      cover = { threat: behind.code, gap };
      score += posValue * 1.25;
      reasons.push(`${behind.code} has pitted ${gap.toFixed(1)}s behind — cover the undercut`);
    }
  }
  void fresh;

  // ---- rejoin traffic --------------------------------------------------
  const myAfter = me.x + lossNow;
  let rejoin: EngineDecision["rejoin"] = null;
  {
    const others = snap.filter((c) => c.ci !== ci && !c.retired && c.lapsDone === me.lapsDone);
    const aheadAfter = others.filter((c) => c.x < myAfter).sort((a, b) => b.x - a.x);
    const pos = aheadAfter.length + 1 + snap.filter((c) => c.lapsDone > me.lapsDone).length;
    const b = aheadAfter[0] ?? null;
    rejoin = { pos, behind: b?.code ?? null, gap: b ? myAfter - b.x : 0 };
    const extra = (boxNow.stops.length) > (stayOut?.stops.length ?? 0);
    if (extra) {
      const lost = Math.max(0, pos - me.pos);
      score -= o.extraStop + o.passCost * lost;
      reasons.push(`Adds a stop vs staying out${lost ? ` and drops ${lost} place${lost > 1 ? "s" : ""} on track` : ""}`);
    }
    if (b && myAfter - b.x < 1.5 && b.age < me.age && st === "G") {
      score -= 1.0;
      reasons.push(`Would rejoin ${(myAfter - b.x).toFixed(1)}s behind ${b.code} — traffic`);
    } else {
      reasons.push(`Rejoin P${pos}${b ? `, ${(myAfter - b.x).toFixed(1)}s behind ${b.code}` : ""}`);
    }
  }

  const confidence = 1 / (1 + Math.exp(-Math.abs(score) / 1.5));
  return {
    call: score > 0 ? "BOX" : "STAY", compound, score, confidence, raceTimeDelta, boxNow, stayOut,
    undercut, cover, rejoin, weather, reasons,
  };
}
