// What BOX-1 v2 sees: the whole grid at one moment, as one row of numbers per
// car plus one short row per pair of cars. The training export, the browser and
// the Worker all call gridAt(), so what it learned on is what it runs on.
//
// "Now" for a car is the moment it crosses the line to finish `lap`. The call is
// for the end of the next lap, so the last thing it can use is what's known by
// the pit entry, most of a lap later: cars further behind than that haven't
// reached this lap yet, and are hidden from it. Race control messages count only
// up to the line.
import type { Compound, RacePack, TyreModel } from "./types";
import { snapshot, type CarState, type VirtualCar } from "./state";
import { lapCost, MAX_STINT } from "./tyre";

/** How far round the next lap a team can still change its mind. */
const ENTRY = 0.85;

export const CAR_FEATURES = [
  // tyre age
  "age", "age_life", "soft", "medium", "hard", "wet_tyre",
  // tyre wear
  "pace_drop", "pace_slope", "model_wear", "last_lap_jump",
  // laps left
  "laps_left", "progress", "reach_end", "must_change", "stops",
  // safety car
  "sc", "vsc", "sc_ending", "sc_laps", "sc_first_chance", "stop_cost", "stopped_under_sc", "red_recent",
  // rain
  "rain", "wrong_tyre", "wrong_tyre_trend", "wet_race",
  // rivals stopping
  "field_stopped_now", "field_stopped_before", "field_more_stops", "stops_vs_field", "age_vs_field", "age_vs_field_known",
  "mate_stopped", "mate_more_stops", "ahead_stopped", "behind_stopped",
  // cars around
  "position", "leader", "gap_leader", "gap_ahead", "gap_behind", "close_ahead", "close_behind", "ahead_closing", "behind_closing",
  "age_vs_ahead", "age_vs_behind", "train_ahead", "train_behind",
  // where a stop would drop you
  "places_lost", "rejoin_gap", "rejoin_clear", "free_stop",
  // pace against the field, and where the car started
  "pace_recent", "pace_race", "grid", "gained",
  // gaps as seconds to find on each lap left: what settles a race near its end
  "leader_per_lap", "ahead_per_lap", "behind_per_lap",
] as const;
export type CarFeature = (typeof CAR_FEATURES)[number];

/** How car j looks from car i. Gaps are in seconds on the road, positive when j is behind. */
export const PAIR_FEATURES = ["behind", "gap", "near", "gap_stop", "rejoin_near", "next_ahead", "next_behind", "team_mate", "gap_per_lap"] as const;

export interface Grid {
  lap: number; n: number;
  /** index into pack.cars for each row, in track order */
  ci: number[]; state: CarState[];
  /** n × CAR_FEATURES.length */ x: Float64Array;
  /** n × n × PAIR_FEATURES.length, [viewer][other] */ pair: Float64Array;
  /** 1 where the viewer can know about the other car's lap in time */ seen: Uint8Array;
}

interface Control { t: number; s: "S" | "V" | "E" | "R" | "G" }
const controlCache = new WeakMap<RacePack, Control[]>();
/** Safety car periods from race control, by the second rather than by the lap. */
function control(pack: RacePack): Control[] {
  let c = controlCache.get(pack);
  if (c) return c;
  c = [];
  for (const m of pack.rc) {
    const s = m.msg.toUpperCase(), virtual = s.includes("VIRTUAL") || s.includes("VSC");
    if (m.flag === "RED") c.push({ t: m.t, s: "R" });
    else if (m.cat !== "SafetyCar") continue;
    else if (s.includes("DEPLOYED")) c.push({ t: m.t, s: virtual ? "V" : "S" });
    else if (s.includes("IN THIS LAP") || s.includes("ENDING")) c.push({ t: m.t, s: "E" });
  }
  controlCache.set(pack, c);
  return c;
}

export interface TrackNow { state: Control["s"]; /** laps since that state began */ ago: number; /** race time it began */ since: number }
/** Safety car state at race time `t` as announced by race control; `until` lets a car hear what's said after it crossed the line, up to its next pit entry. */
export function trackNow(pack: RacePack, t: number, lap: number, until = 0): TrackNow {
  const T = Math.max(t, Math.min(until, t + ENTRY * pack.medLap)); let state: Control["s"] = "G", since = 0;
  for (const m of control(pack)) { if (m.t > T) break; if (m.s !== state) since = m.t; state = m.s; }
  const ago = (T - since) / pack.medLap;
  // a period the feed never closed, one that has just ended, or a restart
  if (((state === "S" || state === "V") && ago > 1.3 && pack.status[lap - 1] === "G") || (state === "E" && ago > 0.9) || state === "R") state = "G";
  return { state, ago, since };
}

const clip = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
function median(a: number[]) { const s = a.sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

const paceCache = new WeakMap<RacePack, (number | null)[][]>();
/** Each clean lap against the field's median for the same lap number, in % of a lap. */
function relPace(pack: RacePack): (number | null)[][] {
  let r = paceCache.get(pack);
  if (r) return r;
  r = pack.cars.map(() => Array(pack.laps).fill(null));
  for (let i = 1; i < pack.laps; i++) {
    const lt = pack.cars.map((c) => (c.lt[i] != null && !c.pit[i] && !c.pit[i - 1] && c.lt[i]! < pack.medLap * 1.25 ? (c.lt[i] as number) : null));
    const known = lt.filter((v): v is number => v != null);
    if (known.length < 5 || pack.status[i] !== "G" || pack.status[i - 1] !== "G") continue;
    const m = median(known);
    lt.forEach((v, k) => { if (v != null) r![k][i] = clip((100 * (v - m)) / m, -4, 4); });
  }
  paceCache.set(pack, r);
  return r;
}

/**
 * The grid after `lap`. `virt` is a car on a plan of its own, `until` a race time
 * up to which cars have heard race control (for asking again when a safety car
 * comes out mid-lap), `without` a car to leave out, to see what it was changing.
 */
export function gridAt(pack: RacePack, lap: number, tyres: TyreModel, virt?: VirtualCar | null, until = 0, without = -1): Grid {
  const F = CAR_FEATURES.length, G = PAIR_FEATURES.length, N = pack.laps, med = pack.medLap;
  const s = snapshot(pack, lap, virt).filter((c) => !c.retired && c.lapsDone >= lap && c.ci !== without);
  const n = s.length, x = new Float64Array(n * F), pair = new Float64Array(n * n * G), seen = new Uint8Array(n * n);
  const rel = relPace(pack), st = pack.status[lap - 1];
  // tyre changes as each car made them; the diverged car follows its own plan
  const stopAt = (c: CarState, L: number) => (L < 1 ? false : virt && virt.ci === c.ci ? virt.stops.some((v) => v.lap === L) : pack.cars[c.ci].pit[L - 1] === 1 || pack.cars[c.ci].pit[L - 1] === 2);
  const tyreAt = (c: CarState, L: number): Compound | null => (virt && virt.ci === c.ci ? null : pack.cars[c.ci].cmp[L - 1]);
  const wet = (c: Compound | null) => c === "I" || c === "W";
  let wetRace = false;
  for (const c of pack.cars) for (let i = 0; i < lap && !wetRace; i++) if (wet(c.cmp[i])) wetRace = true;
  const pitAges: { c: Compound; age: number; ci: number }[] = [];
  pack.cars.forEach((c, ci) => { for (let i = 0; i < lap; i++) if (c.pit[i] === 1 && c.age[i] != null && c.cmp[i]) pitAges.push({ c: c.cmp[i]!, age: c.age[i]!, ci }); });

  for (let i = 0; i < n; i++) {
    const me = s[i], car = pack.cars[me.ci], o = i * F, t = me.x, left = N - lap;
    const set = (k: CarFeature, v: number) => { x[o + INDEX[k]] = v; };
    const known: number[] = [];
    for (let j = 0; j < n; j++) if (s[j].x - t <= ENTRY * med) { known.push(j); seen[i * n + j] = 1; }

    // ---- tyres
    const onWet = wet(me.cmp), life = MAX_STINT[me.cmp];
    set("age", me.age / 20); set("age_life", me.age / life);
    set("soft", +(me.cmp === "S")); set("medium", +(me.cmp === "M")); set("hard", +(me.cmp === "H")); set("wet_tyre", +onWet);
    const xs: number[] = [], ys: number[] = [];
    for (let L = lap; L >= 2 && xs.length < 6 && L > lap - me.age; L--) {
      const lt = car.lt[L - 1];
      if (lt == null || pack.status[L - 1] !== "G" || car.pit[L - 1] || car.pit[L - 2] || lt > med * 1.1) continue;
      xs.push(L); ys.push(lt - tyres.fuel * L);
    }
    set("pace_drop", ys.length ? clip(mean(ys.slice(0, 3)) - Math.min(...ys), 0, 5) : 0);
    if (xs.length >= 3) {
      const mx = mean(xs), my = mean(ys); let a = 0, b = 0;
      xs.forEach((v, k) => { a += (v - mx) * (ys[k] - my); b += (v - mx) ** 2; });
      set("pace_slope", clip(a / b, -1, 1));
    }
    set("model_wear", clip(lapCost(tyres, me.cmp, me.age + 1) - lapCost(tyres, me.cmp, 1), 0, 8));
    { // a lap much slower than the last few, compared with how the field's changed: damage, or a puncture
      const r = rel[me.ci], now = r[lap - 1], before = [r[lap - 2], r[lap - 3], r[lap - 4]].filter((v): v is number => v != null);
      set("last_lap_jump", now != null && before.length ? clip(now - mean(before), -3, 4) : 0);
    }

    // ---- the distance still to run
    const dry = new Set(me.used.filter((c) => c === "S" || c === "M" || c === "H"));
    set("laps_left", left / 50); set("progress", lap / N); set("reach_end", clip((me.age + left) / life, 0, 3));
    set("must_change", +(!wetRace && dry.size < 2)); set("stops", me.stops);

    // ---- safety car, as race control had announced it when this car crossed the line
    const { state, ago, since } = trackNow(pack, t, lap, until);
    const slow = state === "S" || state === "V";
    set("sc", +(state === "S")); set("vsc", +(state === "V")); set("sc_ending", +(state === "E"));
    set("sc_laps", slow ? clip(ago, 0, 6) / 3 : 0);
    set("sc_first_chance", +(slow && since > t - 0.1 * med));
    const cost = state === "S" ? pack.pitLossSC : state === "V" ? (pack.pitLoss + pack.pitLossSC) / 2 : pack.pitLoss;
    set("stop_cost", cost / 20);
    set("stopped_under_sc", +(slow && [0, 1, 2, 3, 4, 5].some((k) => k < (t - since) / med + 0.1 && stopAt(me, lap - k))));
    set("red_recent", +(st === "R" || pack.status[lap - 2] === "R"));

    // ---- rain: the share of the cars around that are on the other kind of tyre
    const share = (L: number) => { let w = 0, m = 0; for (const j of known) { const c = tyreAt(s[j], L) ?? (s[j].ci === me.ci ? me.cmp : null); if (!c || j === i) continue; m++; if (wet(c)) w++; } return m ? w / m : 0; };
    const after = (() => { let w = 0, m = 0; for (const j of known) if (j !== i) { m++; if (wet(s[j].cmp)) w++; } return m ? w / m : 0; })();
    const other = (v: number) => (onWet ? 1 - v : v);
    set("rain", pack.weather[lap - 1]?.[2] ?? 0);
    set("wrong_tyre", other(after)); set("wrong_tyre_trend", lap > 2 ? other(after) - other(share(lap - 1)) : 0); set("wet_race", +wetRace);

    // ---- who else has been stopping
    let now = 0, before = 0, more = 0, sum = 0;
    for (const j of known) { if (j === i) continue; const c = s[j]; if (stopAt(c, lap)) now++; else if (stopAt(c, lap - 1) || stopAt(c, lap - 2)) before++; if (c.stops + +c.pittedThisLap > me.stops + +me.pittedThisLap) more++; sum += c.stops + +c.pittedThisLap; }
    const m1 = Math.max(1, known.length - 1), ages = pitAges.filter((p) => p.c === me.cmp && p.ci !== me.ci).map((p) => p.age);
    set("field_stopped_now", now / m1); set("field_stopped_before", before / m1); set("field_more_stops", more / m1); set("stops_vs_field", clip(me.stops + +me.pittedThisLap - sum / m1, -3, 3));
    set("age_vs_field", ages.length >= 2 ? clip(me.age - median(ages), -30, 30) / 10 : 0); set("age_vs_field_known", clip(ages.length, 0, 6) / 6);
    const mate = known.map((j) => s[j]).find((c) => c.ci !== me.ci && c.team === me.team);
    set("mate_stopped", mate ? +(stopAt(mate, lap) || stopAt(mate, lap - 1)) : 0); set("mate_more_stops", mate ? clip(mate.stops + +mate.pittedThisLap - me.stops - +me.pittedThisLap, -1, 1) : 0);

    // ---- the cars either side
    const ahead = i > 0 ? s[i - 1] : null, behind = i + 1 < n && seen[i * n + i + 1] ? s[i + 1] : null;
    const ga = ahead ? t - ahead.x : 60, gb = behind ? behind.x - t : 60;
    const recent = (c: CarState | null) => (c ? +(stopAt(c, lap) || stopAt(c, lap - 1) || stopAt(c, lap - 2)) : 0);
    set("ahead_stopped", recent(ahead)); set("behind_stopped", recent(behind));
    set("position", (i + 1) / 20); set("leader", +(i === 0)); set("gap_leader", Math.log1p(Math.max(0, t - s[0].x)) / 4);
    set("gap_ahead", clip(ga, 0, 30) / 15); set("gap_behind", clip(gb, 0, 30) / 15);
    set("close_ahead", Math.exp(-Math.max(0, ga) / 1.5)); set("close_behind", Math.exp(-Math.max(0, gb) / 1.5));
    const was = (a: CarState | null, b: CarState | null) => { if (!a || !b || lap < 4) return null; const u = pack.cars[a.ci].x[lap - 4], v = pack.cars[b.ci].x[lap - 4]; return u == null || v == null ? null : v - u; };
    const wa = was(ahead, me), wb = was(me, behind);
    set("ahead_closing", ahead && wa != null ? clip(wa - ga, -5, 5) / 2 : 0); set("behind_closing", behind && wb != null ? clip(wb - gb, -5, 5) / 2 : 0);
    set("age_vs_ahead", ahead ? clip(me.age - ahead.age, -30, 30) / 10 : 0); set("age_vs_behind", behind ? clip(me.age - behind.age, -30, 30) / 10 : 0);
    let ta = 0, tb = 0;
    for (let j = i; j > 0 && s[j].x - s[j - 1].x < 1.6; j--) ta++;
    for (let j = i; j + 1 < n && s[j + 1].x - s[j].x < 1.6; j++) tb++;
    set("train_ahead", Math.min(6, ta) / 3); set("train_behind", Math.min(6, tb) / 3);

    // ---- where a stop now would put this car
    const back = t + cost; let lost = 0, front = 99, next = 99;
    for (const j of known) { if (j === i) continue; const d = s[j].x - back; if (s[j].x > t && d < 0) lost++; if (d <= 0) front = Math.min(front, -d); else next = Math.min(next, d); }
    set("places_lost", lost / 10); set("rejoin_gap", Math.min(front, 10) / 5); set("rejoin_clear", Math.min(next, 10) / 5); set("free_stop", +(lost === 0));

    // ---- speed against the field
    const r = rel[me.ci], last: number[] = [], all: number[] = [];
    for (let L = lap; L >= 2; L--) { const v = r[L - 1]; if (v == null) continue; all.push(v); if (last.length < 6) last.push(v); }
    set("pace_recent", last.length ? mean(last) : 0); set("pace_race", all.length ? mean(all) * Math.min(1, all.length / 5) : 0);
    const g = car.grid ?? i + 1;
    set("grid", g / 20); set("gained", clip(g - i - 1, -15, 15) / 5);
    set("leader_per_lap", clip((t - s[0].x) / left, 0, 4)); set("ahead_per_lap", clip(ga / left, 0, 4)); set("behind_per_lap", clip(gb / left, 0, 4));

    // ---- pairs
    for (let j = 0; j < n; j++) {
      const p = (i * n + j) * G, d = s[j].x - t, a = Math.abs(d);
      if (i === j) continue;
      pair[p] = Math.sign(d); pair[p + 1] = clip(d / 30, -2, 2); pair[p + 2] = Math.exp(-a / 2.5); pair[p + 3] = Math.exp(-a / 20);
      pair[p + 4] = Math.exp(-Math.abs(d - cost) / 3); pair[p + 5] = +(j === i - 1); pair[p + 6] = +(j === i + 1); pair[p + 7] = +(s[j].team === me.team); pair[p + 8] = clip(d / left, -3, 3);
    }
  }
  return { lap, n, ci: s.map((c) => c.ci), state: s, x, pair, seen };
}
const INDEX = Object.fromEntries(CAR_FEATURES.map((k, i) => [k, i])) as Record<CarFeature, number>;
