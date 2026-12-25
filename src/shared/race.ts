// BOX-1's race simulator: plays the rest of a race out, lap by lap, for the whole
// field, a few hundred times. Unlike sim.ts, which scores a finished race with
// hindsight, this knows only what had happened by `lap`, and it has traffic: a
// car that rejoins behind a slower one has to get past it.
//
// Each part was fitted on real laps (scripts/fit-race.ts): how fast each car is
// once its tyres are taken out, how often a car that catches another gets by,
// what a stop costs, when teams stop, how often a safety car comes.
import type { Compound, RacePack, TyreModel } from "./types";
import { type VirtualCar, snapshot } from "./state";
import { lapCost, MAX_STINT } from "./tyre";
import { type CarFeature, type Grid, trackNow } from "./grid";
import { type Dense, evalNet } from "./net";
import { box2, type Box2Model, hazards } from "./box2";

export interface RaceParams {
  /** how much of the tyre model's difference between cars turns out to be real: it overreacts to a race's early laps */
  trust: number;
  /** how much of a simulated gain from changing one car's stop shows up in real results: about half */
  plan: number;
  /** laps a pace reading stays relevant, weight of the starting estimate, weight of a lap stuck in traffic, and what grid place and dirty air are worth in seconds */
  pace: { tau: number; k: number; traffic: number; grid: number; dirty: number };
  /** seconds: lap to lap, for the whole run, and how wrong the tyre model can be */
  noise: { lap: number; run: number; wear: number; slowP: number; slowS: number };
  /** chance of getting past, from the gap and the difference in pace */
  pass: { w: number[]; b: number; race: number; past: number };
  /** passes made and expected at each circuit in earlier seasons */
  circuits: Record<string, [number, number]>;
  follow: { floor: number; soft: number; sd: number };
  stop: { inLap: number; sd: number; slowP: number; slowS: number };
  sc: { rate: number; virtual: number; len: number[]; vlen: number[]; keep: number };
  dnf: number;
  policy: Dense;
  tyre: number[][];
}

/** What the stop policy inside the simulator looks at: the part of CAR_FEATURES that can be kept up to date cheaply while a race is being played out. */
export const POLICY_FEATURES: CarFeature[] = [
  "age", "age_life", "soft", "medium", "hard", "wet_tyre", "model_wear", "laps_left", "progress", "reach_end", "must_change", "stops",
  "sc", "vsc", "sc_laps", "sc_first_chance", "stop_cost", "stopped_under_sc", "wrong_tyre", "wet_race",
  "field_stopped_now", "field_stopped_before", "field_more_stops", "stops_vs_field", "age_vs_field", "age_vs_field_known",
  "mate_stopped", "position",
];
const C: Compound[] = ["S", "M", "H", "I", "W"];
const SIZE = 1 << 16;
/** No team is ever more likely than this to stop on one given lap. Lets most draws skip the network. */
const MOST = 0.45;
let normals: Float32Array | null = null, uniforms: Float32Array | null = null;
/** Fixed tables of random numbers, looked up by run, lap and car, so two plans are compared on the same luck. */
function tables() {
  if (normals && uniforms) return { n: normals, u: uniforms };
  normals = new Float32Array(SIZE); uniforms = new Float32Array(SIZE);
  let s = 0x9e3779b9;
  const r = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = 0; i < SIZE; i++) { uniforms[i] = r(); normals[i] = Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()); }
  return { n: normals, u: uniforms };
}
const at = (run: number, lap: number, car: number, kind: number) => { let h = Math.imul(run + 1, 0x9e3779b1) ^ Math.imul(lap + 1, 0x85ebca77) ^ Math.imul(car + 1, 0xc2b2ae3d) ^ Math.imul(kind + 1, 0x27d4eb2f); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); return (h ^ (h >>> 13)) & (SIZE - 1); };

/** Each car's own speed: seconds a lap against the field once tyres are taken out, and how much evidence there is. */
export function carPace(pack: RacePack, lap: number, tyres: TyreModel, p: RaceParams["pace"]): { pace: number; weight: number }[] {
  const n = pack.cars.length, W = new Float64Array(n), S = new Float64Array(n), scale = pack.medLap / 90;
  for (let L = 2; L <= lap; L++) {
    const i = L - 1;
    if (pack.status[i] !== "G" || pack.status[i - 1] !== "G") continue;
    const u: number[] = [], who: number[] = [];
    for (let c = 0; c < n; c++) {
      const car = pack.cars[c], lt = car.lt[i], k = car.cmp[i], a = car.age[i];
      if (lt == null || a == null || car.pit[i] || car.pit[i - 1] || lt > pack.medLap * 1.1 || (k !== "S" && k !== "M" && k !== "H")) continue;
      u.push(lt - lapCost(tyres, k, a)); who.push(c);
    }
    if (u.length < 4) continue;
    const s = [...u].sort((x, y) => x - y), base = s.length % 2 ? s[s.length >> 1] : (s[(s.length >> 1) - 1] + s[s.length >> 1]) / 2, w0 = Math.exp(-(lap - L) / p.tau);
    who.forEach((c, k) => {
      const t = pack.cars[c].x[i - 1]; let gap = 99;
      if (t != null) for (const o of pack.cars) { const v = o.x[i - 1]; if (v != null && v < t) gap = Math.min(gap, t - v); }
      const held = gap < 1.5, w = w0 * (held ? p.traffic : 1);
      W[c] += w; S[c] += w * (Math.max(-3, Math.min(4, (u[k] - base) / scale)) - (held ? p.dirty : 0));
    });
  }
  return pack.cars.map((c, i) => {
    const prior = p.grid * (((c.grid ?? 15) - 10.5) / 10);
    return { pace: ((S[i] + p.k * prior) / (W[i] + p.k)) * scale, weight: W[i] };
  });
}

const passOdds = (p: RaceParams["pass"], g: number, d: number) => { g = Math.min(g, 3); d = Math.max(-3, Math.min(3, d)); return p.w[0] * g + p.w[1] * d + p.w[2] * g * d + p.w[3] * Math.exp(-g / 0.4) + p.w[4] * Math.min(d + 0.5, 0) + p.b; };

/** Passes made so far against what the pass model expected: how hard this circuit is, on the day. */
export function passing(pack: RacePack, lap: number, tyres: TyreModel, pace: { pace: number }[], p: RaceParams["pass"]): [made: number, expected: number] {
  let made = 0, expected = 0;
  for (let L = 3; L < lap; L++) {
    if (pack.status[L] !== "G" || pack.status[L - 1] !== "G" || pack.status[L - 2] !== "G") continue;
    const row: { t: number; y: number; free: number }[] = [];
    pack.cars.forEach((c, i) => { const t = c.x[L - 1], y = c.x[L], k = c.cmp[L], a = c.age[L]; if (t == null || y == null || !k || a == null) return; row.push({ t, y: c.pit[L] || c.pit[L - 1] ? NaN : y, free: pace[i].pace + lapCost(tyres, k, a) }); });
    row.sort((a, b) => a.t - b.t);
    for (let i = 1; i < row.length; i++) { const a = row[i - 1], b = row[i], g = b.t - a.t; if (g >= 3 || !(a.y > 0) || !(b.y > 0)) continue; if (b.y < a.y) made++; expected += 1 / (1 + Math.exp(-passOdds(p, g, b.free - a.free))); }
  }
  return [made, expected];
}

export interface Plan { /** row of the car in the grid */ car: number; /** the lap at the end of which it stops; 0 = only if it has to */ stop: number; tyre?: Compound }
export interface Outcome { runs: number; n: number; /** rank[i * n + place] = share of runs car i finished there */ rank: Float64Array; /** average seconds behind the winner, over runs it finished */ gap: Float64Array; /** first stop, by laps from now */ firstStop: Float64Array; /** ahead[i * n + j] = share of runs car i ended in front of car j */ ahead: Float64Array }
export interface RolloutOptions { runs?: number; seed?: number; /** cars whose next stop is decided for them */ plans?: Plan[]; /** n × K hazards from the timing network, used until something changes on track */ forecast?: Float64Array; horizon?: number; until?: number; /** stop playing after this lap instead of at the flag */ to?: number }

const believed = (t: TyreModel, trust: number): TyreModel => ({ ...t, compounds: Object.fromEntries(Object.entries(t.compounds).map(([c, k]) => [c, { off: k!.off * trust, lin: k!.lin * trust, quad: k!.quad * trust }])) });

/** Everything about the start of the simulation that doesn't change between runs. */
export function raceStart(pack: RacePack, lap: number, tyres: TyreModel, P: RaceParams, grid: Grid) {
  const n = grid.n, tm = believed(tyres, P.trust), pace = carPace(pack, lap, tm, P.pace), mk = passing(pack, lap, tm, pace, P.pass), h = P.circuits[pack.circuit] ?? [0, 0];
  const before = (h[0] + P.pass.past) / (h[1] + P.pass.past), ease = Math.log((mk[0] + P.pass.race * before) / (mk[1] + P.pass.race));
  const teams = new Map<string, number>(); const mate = new Int8Array(n).fill(-1);
  grid.state.forEach((c, i) => { const o = teams.get(c.team); if (o != null) { mate[i] = o; mate[o] = i; } else teams.set(c.team, i); });
  // ages at which cars have stopped on each tyre so far, for "how long are these lasting today"
  const ages: number[][] = C.map(() => []), fitted = [1, 1, 1];
  let wetRace = false;
  for (const c of pack.cars) for (let i = 0; i < lap; i++) { const k = C.indexOf(c.cmp[i]!); if (k > 2) wetRace = true; if (c.pit[i] === 1 && k >= 0 && c.age[i] != null) { ages[k].push(c.age[i]!); const t = C.indexOf(c.cmp[i + 1] ?? "U"); if (t >= 0 && t < 3) fitted[t]++; } }
  const wetNow = grid.state.filter((c) => c.cmp === "I" || c.cmp === "W").length / Math.max(1, n) > 0.4;
  const typical = ages.map((a) => { if (a.length < 2) return NaN; a.sort((x, y) => x - y); return a.length % 2 ? a[a.length >> 1] : (a[(a.length >> 1) - 1] + a[a.length >> 1]) / 2; });
  return { n, pace: grid.ci.map((c) => pace[c]), ease, mate, typical, seenAges: ages.map((a) => a.length), fitted, wetRace, wetNow };
}

export function rollout(pack: RacePack, lap: number, tyres: TyreModel, P: RaceParams, grid: Grid, o: RolloutOptions = {}, start = raceStart(pack, lap, tyres, P, grid)): Outcome {
  const { n, mate, typical } = start, runs = o.runs ?? 200, N = pack.laps, K = o.horizon ?? 12, T = tables(), seed = o.seed ?? 0;
  const rank = new Float64Array(n * n), gap = new Float64Array(n), fin = new Float64Array(n), firstStop = new Float64Array(n * (N + 1)), ahead = new Float64Array(n * n);
  if (!n) return { runs, n, rank, gap, firstStop, ahead };
  const S = grid.state, x = new Float64Array(POLICY_FEATURES.length);
  const t = new Float64Array(n), y = new Float64Array(n), free = new Float64Array(n), pend = new Float64Array(n), speed = new Float64Array(n), out = new Float64Array(n);
  const cmp = new Int8Array(n), age = new Int16Array(n), stops = new Int8Array(n), used = new Uint8Array(n), last = new Int16Array(n), alive = new Uint8Array(n), racing = new Uint8Array(n), order = new Int16Array(n), pit = new Uint8Array(n), first = new Uint8Array(n);
  const life = C.map((c) => MAX_STINT[c]);
  const cost = new Float64Array(5 * 90), off = new Float64Array(5), wear = new Float64Array(5);
  const base = C.map((c) => { const k = tyres.compounds[c] ?? tyres.compounds.M!; return [k.off * P.trust, k.lin * P.trust, k.quad * P.trust]; }), T0 = 1 / P.trust;
  const now = trackNow(pack, grid.state[0].x, lap, o.until);
  const med = pack.medLap, cheap = pack.pitLossSC, half = (pack.pitLoss + pack.pitLossSC) / 2;
  const planned = new Array<Plan | undefined>(n).fill(undefined); for (const p of o.plans ?? []) planned[p.car] = p;
  const pick = (a: number[], u: number, from: number) => { let s = 0; for (let i = from; i < a.length; i++) s += a[i]; let c = u * s; for (let i = from; i < a.length; i++) { c -= a[i]; if (c <= 0) return i; } return a.length - 1; };

  for (let r = 0; r < runs; r++) {
    const R = r + seed * 100003;
    for (let c = 0; c < 5; c++) {
      off[c] = base[c][0] + (c === 0 ? 0 : 0.12 * T.n[at(R, 0, c, 20)] * (P.noise.wear > 0 ? 1 : 0)); wear[c] = Math.exp(P.noise.wear * T.n[at(R, 0, c, 21)]);
      for (let a = 0; a < 90; a++) { const over = Math.max(0, a - 1.3 * life[c]); cost[c * 90 + a] = off[c] + wear[c] * (base[c][1] * a + base[c][2] * a * a) + 0.02 * over * over; }
    }
    for (let i = 0; i < n; i++) {
      const s = S[i], k = Math.max(0, C.indexOf(s.cmp)); t[i] = s.x; cmp[i] = k; age[i] = s.age; stops[i] = s.stops + +s.pittedThisLap; used[i] = s.used.reduce((m, c) => m | (1 << Math.max(0, C.indexOf(c))), 0);
      alive[i] = 1; first[i] = 0; last[i] = lastStop(pack, S[i].ci, lap); pend[i] = s.pittedThisLap && pack.status[lap - 1] !== "R" ? (1 - P.stop.inLap) * (pack.status[lap - 1] === "S" ? cheap : pack.status[lap - 1] === "V" ? half : pack.pitLoss) : 0;
      speed[i] = start.pace[i].pace + P.noise.run * Math.sqrt(1 + 2 / (1 + start.pace[i].weight)) * T.n[at(R, 0, i, 1)]; order[i] = i;
    }
    let sc = now.state === "S" ? 1 : now.state === "V" ? 2 : 0, since = sc ? Math.floor(now.ago) : 0, left = sc ? Math.max(1, pick(sc === 1 ? P.sc.len : P.sc.vlen, T.u[at(R, 0, 0, 2)], Math.min(since + 1, 3)) - since) : 0, changed = false, wetRace = start.wetRace;
    let live = n;
    for (let L = lap + 1; L <= (o.to ?? N); L++) {
      const step = L - lap, togo = N - L + 1;
      // a new safety car? It comes out part-way round, in time for most teams to react
      let fresh = false;
      if (!sc && T.u[at(R, L, 0, 3)] < P.sc.rate && togo > 1) { sc = T.u[at(R, L, 0, 4)] < P.sc.virtual ? 2 : 1; since = 0; left = pick(sc === 1 ? P.sc.len : P.sc.vlen, T.u[at(R, L, 0, 5)], 1); fresh = true; changed = true; }
      const loss = sc === 1 ? cheap : sc === 2 ? half : pack.pitLoss;
      // ---- who stops
      let sum = 0, one = 0, two = 0;
      for (let i = 0; i < n; i++) { if (!alive[i]) continue; sum += stops[i]; if (last[i] === L - 1) one++; else if (last[i] >= L - 3 && last[i] > 0) two++; }
      const m1 = Math.max(1, live - 1);
      for (let q = 0; q < live; q++) {
        const i = order[q]; pit[i] = 0;
        if (!alive[i]) continue;
        const dry = (used[i] & 1) + ((used[i] >> 1) & 1) + ((used[i] >> 2) & 1), must = !wetRace && dry < 2 && cmp[i] < 3;
        const mine = planned[i];
        if (mine && !first[i]) { pit[i] = L === mine.stop || (must && togo <= 3 && togo > 1) ? 1 : 0; continue; }
        if (togo <= 1 || last[i] >= L - 2) continue;
        if (must && togo <= 3) { pit[i] = 1; continue; }
        const u = T.u[at(R, L, i, 6)]; let p: number;
        if (u >= MOST) continue;
        if (o.forecast && !changed && step <= K && !first[i]) p = o.forecast[i * K + step - 1];
        else {
          const k = cmp[i], a = age[i], g = togo; let more = 0;
          for (let j = 0; j < n; j++) if (alive[j] && stops[j] > stops[i]) more++;
          // in the order of POLICY_FEATURES
          x[0] = a / 20; x[1] = a / life[k]; x[2] = +(k === 0); x[3] = +(k === 1); x[4] = +(k === 2); x[5] = +(k > 2);
          x[6] = Math.max(0, Math.min(8, T0 * (base[k][1] * a + base[k][2] * ((a + 1) * (a + 1) - 1)))); x[7] = g / 50; x[8] = (L - 1) / N; x[9] = Math.min(3, (a + g) / life[k]); x[10] = +must; x[11] = stops[i];
          x[12] = +(sc === 1); x[13] = +(sc === 2); x[14] = sc ? Math.min(6, since) / 3 : 0; x[15] = +fresh; x[16] = loss / 20; x[17] = +(sc > 0 && last[i] > 0 && last[i] >= L - 1 - since); x[18] = 0; x[19] = +wetRace;
          x[20] = one / m1; x[21] = two / m1; x[22] = more / m1; x[23] = Math.max(-3, Math.min(3, stops[i] - (sum - stops[i]) / m1));
          x[24] = Number.isNaN(typical[k]) ? 0 : Math.max(-30, Math.min(30, a - typical[k])) / 10; x[25] = Math.min(6, start.seenAges[k]) / 6;
          const mt = mate[i]; x[26] = mt >= 0 && alive[mt] && last[mt] >= L - 2 && last[mt] > 0 ? 1 : 0;
          x[27] = (q + 1) / 20;
          evalNet(P.policy, x, out); p = 1 / (1 + Math.exp(-out[0]));
        }
        if (u < p) pit[i] = 1;
      }
      // ---- everyone's lap, from the front of the queue back
      let front = -1;
      for (let q = 0; q < live; q++) {
        const i = order[q]; if (!alive[i]) continue;
        const outLap = pend[i] > 0; let v = t[i];
        if (sc) { v += pit[i] ? loss * P.stop.inLap : 0; if (outLap) v += pend[i]; y[i] = v; pend[i] = 0; free[i] = 0; continue; }
        const lapTime = speed[i] + cost[cmp[i] * 90 + Math.min(89, age[i] + 1)]; free[i] = lapTime;
        v += lapTime + P.noise.lap * T.n[at(R, L, i, 7)] + (T.u[at(R, L, i, 8)] < P.noise.slowP ? -Math.log(1 - T.u[at(R, L, i, 9)]) * P.noise.slowS : 0);
        if (outLap) { v += pend[i]; pend[i] = 0; }
        if (pit[i]) v += loss * P.stop.inLap;
        racing[i] = outLap || pit[i] ? 0 : 1;
        if (racing[i]) {
          if (front >= 0) {
            const g = t[i] - t[front], e = v - y[front];
            if (e < 1.5) {
              const odds = passOdds(P.pass, Math.max(0, g), free[i] - free[front]) + start.ease;
              if (T.u[at(R, L, i, 10)] < 1 / (1 + Math.exp(-odds))) v = Math.min(v, y[front] - 0.3);
              else v = y[front] + Math.max(0.2, P.follow.floor + P.follow.soft * Math.log1p(Math.exp((e - P.follow.floor) / P.follow.soft)) + P.follow.sd * T.n[at(R, L, i, 11)]);
            }
          }
          if (front < 0 || v > y[front]) front = i;
        }
        y[i] = v;
      }
      // ---- the end of the lap: tyres, retirements, the new order
      for (let i = 0; i < n; i++) {
        if (!alive[i]) continue;
        t[i] = y[i]; age[i]++;
        if (pit[i]) {
          pend[i] = loss * (1 - P.stop.inLap) + P.stop.sd * T.n[at(R, L, i, 12)] + (T.u[at(R, L, i, 13)] < P.stop.slowP ? -Math.log(1 - T.u[at(R, L, i, 14)]) * P.stop.slowS : 0);
          if (pend[i] < 1) pend[i] = 1;
          if (!first[i]) { first[i] = 1; firstStop[i * (N + 1) + step]++; }
          const must = !wetRace && (used[i] & 7) === 1 << cmp[i];
          let c = planned[i]?.stop === L && planned[i]!.tyre ? C.indexOf(planned[i]!.tyre!) : start.wetNow ? 3 : chooseTyre(P.tyre, N - L, cmp[i], must, used[i], start.fitted, N, T.u[at(R, L, i, 15)]);
          if (c < 0) c = 1;
          cmp[i] = c; age[i] = 0; stops[i]++; used[i] |= 1 << c; last[i] = L;
        }
        if (T.u[at(R, L, i, 16)] < P.dnf) { alive[i] = 0; }
      }
      let w = 0;
      for (let q = live - 1, k = live - 1; q >= 0; q--) if (!alive[order[q]]) rank[order[q] * n + k--]++;
      for (let q = 0; q < live; q++) if (alive[order[q]]) order[w++] = order[q];
      live = w;
      for (let a = 1; a < live; a++) { const i = order[a]; let b = a - 1; while (b >= 0 && t[order[b]] > t[i]) { order[b + 1] = order[b]; b--; } order[b + 1] = i; }
      if (sc) {
        if (sc === 1 && since >= 1) for (let q = 1, prev = t[order[0]], was = t[order[0]]; q < live; q++) { const i = order[q], g = t[i] - was; was = t[i]; t[i] = prev + (g > 0.8 && pend[i] === 0 ? 0.8 + (g - 0.8) * P.sc.keep : g); prev = t[i]; }
        since++; if (--left <= 0) sc = 0;
      }
    }
    for (let q = 0; q < live; q++) { const i = order[q]; rank[i * n + q]++; gap[i] += t[i] - t[order[0]]; fin[i]++; for (let j = 0; j < n; j++) if (!alive[j] || t[j] > t[i]) ahead[i * n + j]++; }
  }
  for (let i = 0; i < rank.length; i++) { rank[i] /= runs; ahead[i] /= runs; }
  for (let i = 0; i < n; i++) gap[i] = fin[i] ? gap[i] / fin[i] : NaN;
  for (let i = 0; i < firstStop.length; i++) firstStop[i] /= runs;
  return { runs, n, rank, gap, firstStop, ahead };
}

function lastStop(pack: RacePack, ci: number, lap: number) { const p = pack.cars[ci].pit; for (let L = lap; L >= 1; L--) if (p[L - 1] === 1 || p[L - 1] === 2) return L; return 0; }

export const TYRE_INPUTS = 8;
export function tyreInputs(left: number, laps: number, cur: number, used: number, fitted: number[], out: number[] = []) {
  const f = fitted[0] + fitted[1] + fitted[2];
  out[0] = 1; out[1] = left / 50; out[2] = (left / 50) ** 2; out[3] = +(cur === 0); out[4] = +(cur === 1); out[5] = +(cur === 2); out[6] = fitted[2] / f; out[7] = fitted[0] / f; return out;
}
const buf: number[] = [], pr = [0, 0, 0];
function chooseTyre(W: number[][], left: number, cur: number, must: boolean, used: number, fitted: number[], laps: number, u: number) {
  tyreInputs(left, laps, cur, used, fitted, buf); let s = 0;
  for (let c = 0; c < 3; c++) { let z = 0; for (let i = 0; i < TYRE_INPUTS; i++) z += W[c][i] * buf[i]; pr[c] = must && cur === c ? 0 : Math.exp(z); s += pr[c]; }
  u *= s; for (let c = 0; c < 3; c++) { u -= pr[c]; if (u <= 0) return c; } return 2;
}

// ---------------------------------------------------------------- questions for the simulator
export interface Option { /** laps to wait: 0 = stop at the end of the next lap */ wait: number; /** the lap it stops at the end of */ lap: number; win: number; podium: number; finish: number }

/**
 * "Stop now, or in three laps?" Plays the race out with each choice, on the same
 * luck. The level of the odds comes from BOX-1's finish network, which is the
 * better judge of that; only the difference between choices comes from here, and
 * only half of it, because that is how much of it was real in 2024 and 2025.
 * Good for the next ten laps or so. It can't be trusted on "never stop again".
 */
export function whatIf(m: Box2Model, P: RaceParams, pack: RacePack, lap: number, tyres: TyreModel, ci: number, o: { waits?: number[]; runs?: number; virt?: VirtualCar | null; until?: number } = {}): { now: { win: number; podium: number; finish: number }; options: Option[] } | null {
  const a = box2(m, pack, lap, tyres, { virt: o.virt, until: o.until }), g = a.grid, i = g.ci.indexOf(ci); if (i < 0) return null;
  const start = raceStart(pack, lap, tyres, P, g), opt = { runs: o.runs ?? 300, forecast: hazards(m, g, pack.laps), horizon: m.horizon, until: o.until }, me = a.cars[i];
  const read = (q: Outcome) => { let win = q.rank[i * q.n], podium = 0, finish = 0; for (let j = 0; j < q.n; j++) { if (j < 3) podium += q.rank[i * q.n + j]; finish += q.rank[i * q.n + j] * (j + 1); } return { win, podium, finish }; };
  const base = read(rollout(pack, lap, tyres, P, g, opt, start)), logit = (p: number) => { p = Math.max(0.005, Math.min(0.995, p)); return Math.log(p / (1 - p)); };
  const move = (level: number, to: number, from: number) => { const l = Math.max(1e-6, Math.min(1 - 1e-6, level)); return 1 / (1 + Math.exp(-(Math.log(l / (1 - l)) + P.plan * (logit(to) - logit(from))))); };
  const options = (o.waits ?? [0, 3, 6]).filter((w) => lap + 1 + w < pack.laps).map((wait): Option => {
    const r = read(rollout(pack, lap, tyres, P, g, { ...opt, plans: [{ car: i, stop: lap + 1 + wait }] }, start));
    return { wait, lap: lap + 1 + wait, win: move(me.win, r.win, base.win), podium: move(me.podium, r.podium, base.podium), finish: Math.max(1, Math.min(g.n, me.finish + P.plan * (r.finish - base.finish))) };
  });
  return { now: { win: me.win, podium: me.podium, finish: me.finish }, options };
}

/** "If I stop on lap 20 and they stop on lap 22, who comes out ahead?" The chance that `ci` leads `rival` two laps after the later stop. */
export function duel(m: Box2Model, P: RaceParams, pack: RacePack, lap: number, tyres: TyreModel, ci: number, rival: number, stops: { mine: number; theirs: number }, o: { runs?: number; virt?: VirtualCar | null; until?: number } = {}): number | null {
  const g = box2(m, pack, lap, tyres, { virt: o.virt, until: o.until }).grid, i = g.ci.indexOf(ci), j = g.ci.indexOf(rival); if (i < 0 || j < 0) return null;
  const q = rollout(pack, lap, tyres, P, g, { runs: o.runs ?? 400, forecast: hazards(m, g, pack.laps), horizon: m.horizon, until: o.until, plans: [{ car: i, stop: stops.mine }, { car: j, stop: stops.theirs }], to: Math.min(pack.laps, Math.max(stops.mine, stops.theirs) + 2) });
  return q.ahead[i * g.n + j];
}
