// BOX-1 v2 (trained by pipeline/train_box2.py). Three small networks over one
// picture of the grid (grid.ts):
//   when    chance of a stop at the end of each of the next 12 laps
//   tyre    which tyre it would take, listening to the rest of the field
//   finish  who finishes where, listening to the rest of the field
// No dependencies; runs in the browser and the Worker.
import type { Compound, RacePack, TyreModel } from "./types";
import { CAR_FEATURES, type CarFeature, type Grid, gridAt, PAIR_FEATURES } from "./grid";
import { type Dense, embedParts, evalNet, tail } from "./net";
import type { VirtualCar } from "./state";

interface Layer { W: number[][]; b: number[] }
export interface FieldNet { features: CarFeature[]; mu: number[]; sd: number[]; heads: number; dim: number; enc: Layer; q: Layer; k: Layer; v: Layer; pb: number[][]; pv: number[][]; nobody: number[]; mix: Layer; head: Layer }
export interface Box2Model {
  name: string; version: number; trained_on: string; params: number; compounds: Compound[]; pair: string[]; horizon: number; threshold: number;
  /** chance that a car retires on any one lap */ retire: number;
  when: Dense & { features: CarFeature[] }; tyre: FieldNet; finish: FieldNet;
  /** what the average car adds to the first layer of `when`, input by input */ typical: number[][];
}

export interface Watched { ci: number; code: string; /** share of its attention, 0..1 */ weight: number }
export interface Box2Car {
  ci: number; code: string; pos: number;
  /** chance of a stop at the end of the next lap: always forecast[0] */ pit: number;
  /** BOX-1's call: true = pit at the end of the next lap */ box: boolean;
  /** set when a rule made the call: the wrong kind of tyre for the weather, or a dry race that still needs a second tyre */ rule: "weather" | "second tyre" | null;
  /** forecast[k]: chance that the next stop comes at the end of lap `lap + 1 + k` */ forecast: number[];
  /** chance of no stop in those laps */ later: number;
  /** the three laps most likely to hold the stop, and the chance that they do */ window: { from: number; to: number; chance: number };
  tyre: Record<Compound, number>; bestTyre: Compound;
  /** finishing odds */ win: number; podium: number; finish: number;
  /** who it was looking at when it chose the tyre, and when it set the odds */ watching: { tyre: Watched[]; finish: Watched[] };
}
export interface Box2Answer { lap: number; cars: Box2Car[]; grid: Grid }

// ---------------------------------------------------------------- running the networks
type Mat = { W: Float64Array; b: Float64Array; i: number; o: number };
interface Ready { at: number[]; mu: Float64Array; sd: Float64Array; enc: Mat; q: Mat; k: Mat; v: Mat; pb: Mat; pv: Mat; nobody: number[]; mix: Mat; head: Mat; H: number; D: number }
const ready = new WeakMap<FieldNet, Ready>();
const mat = (l: Layer): Mat => ({ W: Float64Array.from(l.W.flat()), b: Float64Array.from(l.b), i: l.W.length, o: l.b.length });
function prepare(m: FieldNet): Ready {
  let r = ready.get(m);
  if (!r) { const bare = (W: number[][]) => mat({ W, b: W[0].map(() => 0) }); r = { at: m.features.map((f) => CAR_FEATURES.indexOf(f)), mu: Float64Array.from(m.mu), sd: Float64Array.from(m.sd), enc: mat(m.enc), q: mat(m.q), k: mat(m.k), v: mat(m.v), pb: bare(m.pb), pv: bare(m.pv), nobody: m.nobody, mix: mat(m.mix), head: mat(m.head), H: m.heads, D: m.dim }; ready.set(m, r); }
  return r;
}
/** out[to..] = x[from..] · W + b */
function mul(l: Mat, x: Float64Array, from: number, out: Float64Array, to: number) {
  for (let j = 0; j < l.o; j++) out[to + j] = l.b[j];
  for (let i = 0; i < l.i; i++) { const v = x[from + i]; if (v === 0) continue; const r = i * l.o; for (let j = 0; j < l.o; j++) out[to + j] += v * l.W[r + j]; }
}
const relu = (a: Float64Array) => { for (let i = 0; i < a.length; i++) if (a[i] < 0) a[i] = 0; };

/** One round of attention across the grid. `watch[i * n + j]` is how much car i listened to car j, averaged over heads. */
export function runField(m: FieldNet, g: Grid): { out: Float64Array; watch: Float64Array } {
  const p = prepare(m), { n } = g, { H, D } = p, F = CAR_FEATURES.length, P = PAIR_FEATURES.length, d = p.enc.o, A = H * D;
  const z = new Float64Array(p.at.length), h = new Float64Array(n * d), q = new Float64Array(n * A), k = new Float64Array(n * A), v = new Float64Array(n * A);
  for (let i = 0; i < n; i++) {
    p.at.forEach((f, j) => { const s = (g.x[i * F + f] - p.mu[j]) / p.sd[j]; z[j] = s < -6 ? -6 : s > 6 ? 6 : s; });
    mul(p.enc, z, 0, h, i * d);
  }
  relu(h);
  for (let i = 0; i < n; i++) { mul(p.q, h, i * d, q, i * A); mul(p.k, h, i * d, k, i * A); mul(p.v, h, i * d, v, i * A); }
  const out = new Float64Array(n * p.head.o), watch = new Float64Array(n * n), s = new Float64Array(n), bias = new Float64Array(n * H), rel = new Float64Array(n * A), both = new Float64Array(d + A), mid = new Float64Array(p.mix.o), scale = 1 / Math.sqrt(D);
  for (let i = 0; i < n; i++) {
    both.fill(0); both.set(h.subarray(i * d, (i + 1) * d));
    for (let j = 0; j < n; j++) if (j !== i && g.seen[i * n + j]) { mul(p.pb, g.pair, (i * n + j) * P, bias, j * H); mul(p.pv, g.pair, (i * n + j) * P, rel, j * A); }
    for (let a = 0; a < H; a++) {
      let top = p.nobody[a];
      for (let j = 0; j < n; j++) {
        if (j === i || !g.seen[i * n + j]) { s[j] = -Infinity; continue; }
        let e = 0; for (let c = a * D; c < (a + 1) * D; c++) e += q[i * A + c] * k[j * A + c];
        s[j] = e * scale + bias[j * H + a]; if (s[j] > top) top = s[j];
      }
      let sum = Math.exp(p.nobody[a] - top); for (let j = 0; j < n; j++) { s[j] = Math.exp(s[j] - top); sum += s[j]; }
      for (let j = 0; j < n; j++) { const w = s[j] / sum; if (!w) continue; watch[i * n + j] += w / H; for (let c = a * D; c < (a + 1) * D; c++) both[d + c] += w * (v[j * A + c] + rel[j * A + c]); }
    }
    mul(p.mix, both, 0, mid, 0); relu(mid); mul(p.head, mid, 0, out, i * p.head.o);
  }
  return { out, watch };
}

const whenAt = new WeakMap<Dense, number[]>();
/** The timing network's inputs, picked out of the grid. */
function whenInputs(m: Box2Model, g: Grid, i: number, x: Float64Array) {
  let at = whenAt.get(m.when); if (!at) { at = m.when.features.map((f) => CAR_FEATURES.indexOf(f)); whenAt.set(m.when, at); }
  for (let j = 0; j < at.length; j++) x[j] = g.x[i * CAR_FEATURES.length + at[j]];
}
/** n × horizon: chance of stopping at the end of each lap, if it hasn't stopped before it. */
export function hazards(m: Box2Model, g: Grid, laps: number): Float64Array {
  const K = m.horizon, out = new Float64Array(g.n * K), z = new Float64Array(K), x = new Float64Array(m.when.features.length);
  for (let i = 0; i < g.n; i++) { whenInputs(m, g, i, x); evalNet(m.when, x, z); for (let k = 0; k < K; k++) out[i * K + k] = g.lap + 1 + k < laps ? 1 / (1 + Math.exp(-z[k])) : 0; }
  return out;
}

// ---------------------------------------------------------------- answers
/** Tyres a car may sensibly fit now, going only on what has happened so far. */
export function legalTyres(pack: RacePack, lap: number, g: Grid, i: number): Compound[] {
  const isWet = (c: Compound | null) => c === "I" || c === "W", share = g.state.filter((c) => isWet(c.cmp)).length / Math.max(1, g.n);
  if (share > 0.4 || (pack.weather[lap - 1]?.[2] && share > 0.15)) return ["I", "W"];
  const dry: Compound[] = ["S", "M", "H"], used = new Set(g.state[i].used.filter((c) => dry.includes(c)));
  const last = pack.laps - lap <= 12 && used.size === 1 && !pack.cars.some((c) => c.cmp.slice(0, lap).some(isWet));
  return dry.filter((c) => !last || !used.has(c));
}

/**
 * Finishing odds from one strength per car. Think of a noisy race: everyone's
 * result is their strength plus luck (Gumbel, so places come out as if drawn one
 * after another: Plackett–Luce), and anyone may also retire. For each car, add up
 * over its own luck the chance that nobody, or at most two others, ends up ahead.
 * `finish` is the average place among cars that make it.
 */
export function placeOdds(s: ArrayLike<number>, retire = 0): { win: number[]; podium: number[]; finish: number[] } {
  const n = s.length, runs = 1 - retire, step = 0.5, win: number[] = [], podium: number[] = [], finish: number[] = [];
  for (let i = 0; i < n; i++) {
    let w = 0, p = 0, f = 1;
    for (let u = -3; u < 16; u += step) {
      let none = 1, one = 0, two = 0; const e = Math.exp(-u);
      for (let j = 0; j < n; j++) { if (j === i) continue; const b = -runs * Math.expm1(-e * Math.exp(Math.min(500, s[j] - s[i]))); two = two * (1 - b) + one * b; one = one * (1 - b) + none * b; none *= 1 - b; }
      const g = Math.exp(-u - e) * step; w += g * none; p += g * (none + one + two);
    }
    for (let j = 0; j < n; j++) if (j !== i) f += 1 / (1 + Math.exp(Math.max(-500, Math.min(500, s[i] - s[j]))));
    win.push(Math.min(1, runs * w)); podium.push(Math.min(1, runs * p)); finish.push(f);
  }
  return { win, podium, finish };
}

export interface AskOptions { /** a car on a plan of its own */ virt?: VirtualCar | null; /** race time up to which race control has been heard: pass "now" on the clock to ask again when a safety car comes out mid-lap */ until?: number }

/** Everything BOX-1 thinks after `lap`, for every running car. */
export function box2(m: Box2Model, pack: RacePack, lap: number, tyres: TyreModel, o: AskOptions = {}): Box2Answer {
  const g = gridAt(pack, lap, tyres, o.virt, o.until), { n } = g, K = m.horizon, h = hazards(m, g, pack.laps), F = CAR_FEATURES.length;
  if (!n) return { lap, cars: [], grid: g };
  const t = runField(m.tyre, g), f = runField(m.finish, g), odds = placeOdds(f.out, 1 - (1 - m.retire) ** (pack.laps - lap));
  const looking = (w: Float64Array, i: number): Watched[] => g.state.map((c, j) => ({ ci: c.ci, code: c.code, weight: w[i * n + j] })).filter((v) => v.weight > 0.02).sort((a, b) => b.weight - a.weight).slice(0, 6);
  const cars = g.state.map((c, i): Box2Car => {
    let left = 1; const forecast: number[] = [];
    for (let k = 0; k < K; k++) { forecast.push(left * h[i * K + k]); left *= 1 - h[i * K + k]; }
    let from = 0, chance = 0; for (let k = 0; k + 2 < K; k++) { const s = forecast[k] + forecast[k + 1] + forecast[k + 2]; if (s > chance) { chance = s; from = k; } }
    const legal = legalTyres(pack, lap, g, i), z = m.compounds.map((k, j) => (legal.includes(k) ? t.out[i * m.compounds.length + j] : -Infinity)), top = Math.max(...z), e = z.map((v) => Math.exp(v - top)), sum = e.reduce((a, b) => a + b, 0);
    const wrong = g.x[i * F + WRONG] > 0.4 && pack.laps - lap > 1, second = !!g.x[i * F + MUST] && pack.laps - lap <= 3, pit = forecast[0];
    return {
      ci: c.ci, code: c.code, pos: c.pos, pit, box: pit >= m.threshold || wrong || second, rule: wrong ? "weather" : second ? "second tyre" : null, forecast, later: left,
      window: { from: lap + 1 + from, to: lap + 3 + from, chance }, tyre: Object.fromEntries(m.compounds.map((k, j) => [k, e[j] / sum])) as Record<Compound, number>, bestTyre: m.compounds[e.indexOf(1)],
      win: odds.win[i], podium: odds.podium[i], finish: odds.finish[i], watching: { tyre: looking(t.watch, i), finish: looking(f.watch, i) },
    };
  });
  return { lap, cars, grid: g };
}
const WRONG = CAR_FEATURES.indexOf("wrong_tyre"), MUST = CAR_FEATURES.indexOf("must_change");

// ---------------------------------------------------------------- why
export const REASONS = {
  tyre_age: { label: "Tyre age", of: ["age", "age_life", "soft", "medium", "hard", "wet_tyre"] },
  tyre_wear: { label: "Tyre wear", of: ["pace_drop", "pace_slope", "model_wear", "last_lap_jump"] },
  distance: { label: "Laps left", of: ["laps_left", "progress", "reach_end", "must_change", "stops"] },
  safety_car: { label: "Safety car", of: ["sc", "vsc", "sc_ending", "sc_laps", "sc_first_chance", "stop_cost", "stopped_under_sc", "red_recent"] },
  rain: { label: "Rain", of: ["rain", "wrong_tyre", "wrong_tyre_trend", "wet_race"] },
  rivals: { label: "Rivals stopping", of: ["field_stopped_now", "field_stopped_before", "field_more_stops", "stops_vs_field", "age_vs_field", "age_vs_field_known", "mate_stopped", "mate_more_stops", "ahead_stopped", "behind_stopped"] },
  around: { label: "Cars around it", of: ["position", "leader", "gap_leader", "gap_ahead", "gap_behind", "close_ahead", "close_behind", "ahead_closing", "behind_closing", "age_vs_ahead", "age_vs_behind", "train_ahead", "train_behind"] },
  rejoin: { label: "Where it would rejoin", of: ["places_lost", "rejoin_gap", "rejoin_clear", "free_stop"] },
  pace: { label: "Its pace", of: ["pace_recent", "pace_race"] },
} as const satisfies Record<string, { label: string; of: readonly CarFeature[] }>;
export type ReasonId = keyof typeof REASONS;
export interface Reason { id: ReasonId; label: string; /** what this multiplies the odds of a stop by: 2 doubles them, 0.5 halves them */ times: number; /** the same on a scale that adds up */ effect: number }

/**
 * Why the chance of a stop is what it is. Each reason is a group of inputs, and
 * its effect is its exact Shapley value: swap groups between this car and an
 * average one in every possible combination, and average what each swap changes.
 * The effects add up exactly to the distance between the two answers.
 */
export function why(m: Box2Model, g: Grid, ci: number): { pit: number; typical: number; reasons: Reason[] } | null {
  const row = g.ci.indexOf(ci); if (row < 0) return null;
  const ids = Object.keys(REASONS) as ReasonId[], G = ids.length, d = m.when.b0.length, x = new Float64Array(m.when.features.length);
  const group = m.when.features.map((f) => Math.max(0, ids.findIndex((k) => (REASONS[k].of as readonly string[]).includes(f)))), mine = new Float64Array(G * d), avg = new Float64Array(G * d);
  whenInputs(m, g, row, x); embedParts(m.when, x, 0, group, mine);
  m.typical.forEach((r, i) => r.forEach((v, j) => { avg[group[i] * d + j] += v; }));
  const value = new Float64Array(1 << G), h = new Float64Array(d), z = new Float64Array(m.horizon), size = new Uint8Array(1 << G);
  for (let s = 0; s < 1 << G; s++) {
    for (let j = 0; j < d; j++) { let v = m.when.b0[j]; for (let k = 0; k < G; k++) v += s & (1 << k) ? mine[k * d + j] : avg[k * d + j]; h[j] = v > 0 ? v : 0; }
    tail(m.when, h, z); value[s] = z[0]; size[s] = s ? size[s >> 1] + (s & 1) : 0;
  }
  const fact = [1]; for (let i = 1; i <= G; i++) fact.push(fact[i - 1] * i);
  const reasons = ids.map((id, k): Reason => { let e = 0; for (let s = 0; s < 1 << G; s++) if (!(s & (1 << k))) e += ((fact[size[s]] * fact[G - 1 - size[s]]) / fact[G]) * (value[s | (1 << k)] - value[s]); return { id, label: REASONS[id].label, effect: e, times: Math.exp(e) }; });
  const p = (v: number) => 1 / (1 + Math.exp(-v));
  return { pit: p(value[(1 << G) - 1]), typical: p(value[0]), reasons: reasons.sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect)) };
}

/** Which rivals matter to this call: take each one off the track, ask again, and see how far the chance of a stop moves. */
export function rivals(m: Box2Model, pack: RacePack, lap: number, tyres: TyreModel, ci: number, o: AskOptions = {}): { ci: number; code: string; change: number }[] {
  const z = new Float64Array(m.horizon), x = new Float64Array(m.when.features.length);
  const ask = (g: Grid) => { const i = g.ci.indexOf(ci); if (i < 0) return 0; whenInputs(m, g, i, x); evalNet(m.when, x, z); return 1 / (1 + Math.exp(-z[0])); };
  const all = gridAt(pack, lap, tyres, o.virt, o.until), p = ask(all);
  return all.state.filter((c) => c.ci !== ci).map((c) => ({ ci: c.ci, code: c.code, change: p - ask(gridAt(pack, lap, tyres, o.virt, o.until, c.ci)) })).sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
}
