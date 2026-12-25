// What backtest.ts doesn't measure about BOX-1 v2: how good the chances are, not
// just the calls. Next-lap chance, forecast for the coming laps, tyre choice and
// finishing odds, each against something simple, with ranges from resampling races.
//   npx tsx scripts/backtest-box2.ts [testYear=2026] [--root dir]
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import type { Compound, RacePack } from "../src/shared/types";
import { box1, type Box1Model } from "../src/shared/box1";
import { box2, type Box2Model, placeOdds } from "../src/shared/box2";
import { episodes, finalPlaces, nextStop } from "../src/shared/eval";
import { features, FEATURES } from "../src/shared/features";
import { type GbmModel, predict, project } from "../src/shared/gbm";
import { CAR_FEATURES, trackNow } from "../src/shared/grid";
import { lastLapOf, snapshot } from "../src/shared/state";
import { liveTyreModel, MAX_STINT } from "../src/shared/tyre";
import { hazards } from "../src/shared/box2";
import { type Outcome, type RaceParams, raceStart, rollout } from "../src/shared/race";
import { allowedCompounds } from "../src/shared/deciders";

const args = process.argv.slice(2), year = +(args.find((a) => /^\d{4}$/.test(a)) ?? 2026), root = args.includes("--root") ? args[args.indexOf("--root") + 1] + "/" : "";
const read = <T,>(f: string) => JSON.parse(readFileSync(root + f, "utf8")) as T;
const m2 = read<Box2Model>("public/data/model/box2.json"), m1 = read<Box1Model>("public/data/model/box1.json"), gbm = read<GbmModel>("public/data/model/gbm-pure.json");
const base = read<{ lasting: number[][]; order: number[][][]; logistic: number[]; trees: GbmModel }>("data/ml/box2_baselines.json");
const all = readdirSync("public/data/races").map((f) => JSON.parse(readFileSync(`public/data/races/${f}`, "utf8")) as RacePack).sort((a, b) => a.date.localeCompare(b.date));
const packs = all.filter((p) => p.year === year), earlier = all.filter((p) => p.year < year);
const K = m2.horizon, F = CAR_FEATURES.length, at = (f: (typeof CAR_FEATURES)[number]) => CAR_FEATURES.indexOf(f);

interface Row { race: number; stop: number; /** laps until the car retires or a red flag hands out free tyres; whether it stopped first doesn't matter, or the sample would lean towards stops */ clear: number; next: Record<string, number>; by: Record<string, number[]> }
interface Tyre { race: number; real: Compound; pick: Record<string, Compound>; chance: Record<string, number> }
interface Odds { race: number; done: number; win: Record<string, number>; podium: Record<string, number>; place: Record<string, number>; /** log loss of the winner, once per lap */ first: boolean; third: boolean; at: number; winLL: Record<string, number> | null }
const rows: Row[] = [], tyres: Tyre[] = [], odds: Odds[] = [];

packs.forEach((pack, race) => {
  const places = finalPlaces(pack);
  for (let L = 1; L <= pack.laps - 1; L++) {
    const tm = liveTyreModel(pack, L), a = box2(m2, pack, L, tm), g = a.grid, snap = snapshot(pack, L);
    if (!g.n) continue;
    // ---- finishing odds
    const x = (i: number, f: (typeof CAR_FEATURES)[number]) => g.x[i * F + at(f)];
    const simple = placeOdds(g.state.map((_, i) => { const p = i + 1, gap = Math.expm1(x(i, "gap_leader") * 4), left = pack.laps - L, d = L / pack.laps, b = [p / 10, Math.log(p), Math.min(gap, 100) / 30, Math.min(gap / Math.max(left, 1), 8)]; return b.reduce((s, v, k) => s + v * (base.logistic[k] + base.logistic[k + 4] * d + base.logistic[k + 8] * d ** 4), 0); }), 1 - (1 - m2.retire) ** (pack.laps - L));
    const stage = Math.min(7, Math.floor((L / pack.laps) * 8)), hold = g.state.map((_, i) => base.order[stage][0][i]), H = hold.reduce((s, v) => s + v, 0);
    const winner = a.cars.findIndex((c) => places[c.ci] === 1);
    a.cars.forEach((c, i) => {
      const place = places[c.ci]; if (!place) return;
      odds.push({ race, done: L / pack.laps, first: place === 1, third: place <= 3, at: place, win: { box2: c.win, simple: simple.win[i], order: hold[i] / H }, podium: { box2: c.podium, simple: simple.podium[i], order: base.order[stage][1][i] }, place: { box2: c.finish, simple: simple.finish[i], order: i + 1 }, winLL: i === winner ? { box2: c.win, simple: simple.win[i], order: hold[i] / H } : null });
    });
    if (L > pack.laps - 2) continue;
    a.cars.forEach((c, i) => {
      if (L > lastLapOf(pack, c.ci) - 1) return;
      const s = nextStop(pack, c.ci, L, K), f = features(pack, L, c.ci, tm, null, snap)!, b1 = box1(m1, FEATURES, f.x, allowedCompounds(pack, L, f.me.used)), k = "SMHIW".indexOf(g.state[i].cmp), left = pack.laps - L;
      let l2 = 1, l1 = 1, l0 = 1; const by: Record<string, number[]> = { box2: [], held: [], lasting: [] };
      for (let q = 0; q < K; q++) {
        const open = q + 1 < left, age = Math.min(59, g.state[i].age + q);
        l2 -= c.forecast[q]; if (open) { l1 *= 1 - b1.pBox; l0 *= 1 - base.lasting[Math.min(3, Math.max(0, k))][age]; }
        by.box2.push(1 - l2); by.held.push(1 - l1); by.lasting.push(1 - l0);
      }
      const end = lastLapOf(pack, c.ci), red = pack.cars[c.ci].pit.findIndex((v, q) => q >= L && v === 2) + 1, clear = Math.min(red ? red - 1 - L : 99, pack.cars[c.ci].result.dnf ? end - 1 - L : 99);
      rows.push({ race, stop: s.stop, clear, by, next: { box2: c.pit, box1: b1.pBox, trees: predict(gbm, project(gbm, FEATURES, f.x)), "trees-v2": predict(base.trees, Array.from(g.x.subarray(i * F, (i + 1) * F))), lasting: by.lasting[0] } });
      if (s.stop === 1 && s.tyre) {
        // the rule of thumb: the softest tyre that will comfortably last to the flag, never the same dry one twice if the rules ask for two
        const me = f.me, dry = new Set(me.used.filter((v) => v === "S" || v === "M" || v === "H")), legal = allowedCompounds(pack, L, me.used), want: Compound = legal[0] === "I" ? "I" : left > MAX_STINT.M * 0.74 ? "H" : left > 15 ? "M" : "S", pick = legal[0] === "I" ? "I" : dry.size >= 2 || want !== me.cmp ? want : me.cmp === "H" ? "M" : "H";
        tyres.push({ race, real: s.tyre, pick: { box2: c.bestTyre, box1: b1.best, rule: pick, hard: "H" }, chance: { box2: c.tyre[s.tyre], box1: b1.compound[s.tyre] } });
      }
    });
  }
});

// ---------------------------------------------------------------- scores
const ll = (p: number, y: boolean) => -Math.log(Math.max(1e-6, y ? p : 1 - p)), avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
function aucPR(p: number[], y: boolean[]) {
  const o = p.map((_, i) => i).sort((a, b) => p[b] - p[a]); let tp = 0, sum = 0, n = 0, i = 0;
  while (i < o.length) { let j = i, hit = 0; while (j < o.length && p[o[j]] === p[o[i]]) { hit += +y[o[j]]; j++; } tp += hit; n = j; if (hit) sum += hit * (tp / n); i = j; }
  return sum / Math.max(1, tp);
}
let seed = 2026; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const draws = Array.from({ length: 2000 }, () => packs.map(() => Math.floor(rnd() * packs.length)));
const range = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return [s[Math.floor(s.length * 0.025)], s[Math.floor(s.length * 0.975)]].map(r4); };
const r4 = (v: number) => +v.toFixed(4);
/** Mean of a per-row score for each model, its range over resampled races, and the range of the difference from `ref`. */
function table<T extends { race: number }>(data: T[], models: string[], f: (r: T, m: string) => number, ref: string) {
  const sum = Object.fromEntries(models.map((m) => [m, packs.map(() => 0)])), n = packs.map(() => 0);
  for (const r of data) { n[r.race]++; for (const m of models) sum[m][r.race] += f(r, m); }
  const value = (m: string, idx: number[]) => { let s = 0, c = 0; for (const i of idx) { s += sum[m][i]; c += n[i]; } return s / Math.max(1, c); }, all = packs.map((_, i) => i);
  return Object.fromEntries(models.map((m) => [m, { value: r4(value(m, all)), range: range(draws.map((d) => value(m, d))), ...(m === ref ? {} : { [`${ref}_minus`]: range(draws.map((d) => value(ref, d) - value(m, d))) }) }]));
}
function auc<T extends { race: number }>(data: T[], models: string[], p: (r: T, m: string) => number, y: (r: T) => boolean, ref: string) {
  const per = packs.map((_, i) => data.filter((r) => r.race === i)), value = (m: string, idx: number[]) => { const d = idx.flatMap((i) => per[i]); return aucPR(d.map((r) => p(r, m)), d.map(y)); }, few = draws.slice(0, 300);
  const boot = Object.fromEntries(models.map((m) => [m, few.map((d) => value(m, d))]));
  return Object.fromEntries(models.map((m) => [m, { value: r4(value(m, packs.map((_, i) => i))), range: range(boot[m]), ...(m === ref ? {} : { [`${ref}_minus`]: range(boot[ref].map((v, i) => v - boot[m][i])) }) }]));
}
function reliability(p: number[], y: boolean[], edges: number[]) {
  const bins = edges.slice(1).map((hi, i) => { const k = p.map((_, j) => j).filter((j) => p[j] >= edges[i] && (p[j] < hi || (hi === 1 && p[j] === 1))); return [k.length ? r4(avg(k.map((j) => p[j]))) : null, k.length ? r4(avg(k.map((j) => +y[j]))) : null, k.length] as const; });
  return { bins, gap: r4(bins.reduce((s, b) => s + (b[2] ? (b[2] / p.length) * Math.abs(b[0]! - b[1]!) : 0), 0)) };
}
const nextModels = ["box2", "box1", "trees", "trees-v2", "lasting"], fine = [0, 0.02, 0.05, 0.1, 0.15, 0.2, 0.3, 0.5, 1], tens = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
const within = (k: number) => rows.filter((r) => r.clear >= k);
const O = ["box2", "simple", "order"], winners = odds.filter((r) => r.winLL);
const out = {
  year, races: packs.length, decisions: rows.length, stops: rows.filter((r) => r.stop === 1).length,
  next: { logLoss: table(rows, nextModels, (r, m) => ll(r.next[m], r.stop === 1), "box2"), aucPR: auc(rows, nextModels, (r, m) => r.next[m], (r) => r.stop === 1, "box2"), calibration: Object.fromEntries(nextModels.map((m) => [m, reliability(rows.map((r) => r.next[m]), rows.map((r) => r.stop === 1), fine)])) },
  forecast: Object.fromEntries([1, 2, 3, 5, 8, 12].map((k) => { const d = within(k); return [k, { n: d.length, rate: r4(avg(d.map((r) => +(r.stop > 0 && r.stop <= k)))), logLoss: table(d, ["box2", "held", "lasting"], (r, m) => ll(r.by[m][k - 1], r.stop > 0 && r.stop <= k), "box2"), aucPR: auc(d, ["box2", "held", "lasting"], (r, m) => r.by[m][k - 1], (r) => r.stop > 0 && r.stop <= k, "box2"), calibration: reliability(d.map((r) => r.by.box2[k - 1]), d.map((r) => r.stop > 0 && r.stop <= k), tens) }]; })),
  tyre: { n: tyres.length, right: table(tyres, ["box2", "box1", "rule", "hard"], (r, m) => +(r.pick[m] === r.real), "box2"), logLoss: table(tyres, ["box2", "box1"], (r, m) => ll(Math.max(0.01, r.chance[m]), true), "box2") },
  odds: {
    laps: winners.length, win: table(winners, O, (r, m) => ll(r.winLL![m], true), "box2"), winBrier: table(odds, O, (r, m) => (r.win[m] - +r.first) ** 2, "box2"), podium: table(odds, O, (r, m) => ll(r.podium[m], r.third), "box2"), podiumBrier: table(odds, O, (r, m) => (r.podium[m] - +r.third) ** 2, "box2"), placesOff: table(odds, O, (r, m) => Math.abs(r.place[m] - r.at), "box2"),
    byStage: [[0, 0.25], [0.25, 0.5], [0.5, 0.75], [0.75, 1]].map(([a, b]) => { const inside = (r: Odds) => r.done > a && r.done <= b; return { from: a, to: b, ...Object.fromEntries(O.map((m) => [m, { win: r4(avg(winners.filter(inside).map((r) => ll(r.winLL![m], true)))), podium: r4(avg(odds.filter(inside).map((r) => ll(r.podium[m], r.third)))), placesOff: r4(avg(odds.filter(inside).map((r) => Math.abs(r.place[m] - r.at)))) }])) }; }),
    calibration: { win: reliability(odds.map((r) => r.win.box2), odds.map((r) => r.first), tens), podium: reliability(odds.map((r) => r.podium.box2), odds.map((r) => r.third), tens) },
  },
};

// ---------------------------------------------------------------- the race simulator
// Pit duels: two cars within 6 s, one stops next lap, the other one to twelve laps later. Who leads two laps after that?
interface Duel { race: number; L: number; back: number; front: number; mine: number; theirs: number; end: number; x: number[]; swapped: boolean }
const P = read<RaceParams>("public/data/model/race.json");
function duels(ps: RacePack[]): Duel[] {
  const out: Duel[] = [];
  ps.forEach((pack, race) => {
    if (pack.cars.some((c) => c.cmp.some((k) => k === "I" || k === "W"))) return;
    const next = (ci: number, L: number) => pack.cars[ci].pit.findIndex((v, i) => i >= L && (v === 1 || v === 2)) + 1 || 99;
    for (let L = 4; L < pack.laps - 3; L++) {
      const s = snapshot(pack, L).filter((c) => !c.retired && c.lapsDone >= L);
      for (let i = 1; i < s.length; i++) {
        const mine = next(s[i].ci, L), theirs = next(s[i - 1].ci, L), gap = s[i].x - s[i - 1].x, first = Math.min(mine, theirs), end = Math.max(mine, theirs) + 2;
        if (gap > 6 || first !== L + 1 || mine === theirs || end - 2 - first > 12 || end > pack.laps) continue;
        const a = pack.cars[s[i].ci].x[end - 1], b = pack.cars[s[i - 1].ci].x[end - 1]; if (a == null || b == null) continue;
        out.push({ race, L, back: s[i].ci, front: s[i - 1].ci, mine, theirs, end, x: [1, gap, Math.log(gap + 0.2), end - 2 - first, +(mine < theirs)], swapped: a < b });
      }
    }
  });
  return out;
}
const known = duels(earlier), w = [0, 0, 0, 0, 0], scale = [1, 3, 1, 5, 1], say = (x: number[]) => 1 / (1 + Math.exp(-x.reduce((q, v, i) => q + (w[i] * v) / scale[i], 0)));
for (let it = 0; it < 6000; it++) { const g = [0, 0, 0, 0, 0]; for (const d of known) { const e = say(d.x) - +d.swapped; d.x.forEach((v, i) => { g[i] += (e * v) / scale[i]; }); } g.forEach((v, i) => { w[i] -= (0.5 * v) / known.length; }); }
const met = duels(packs).map((d) => { const pack = packs[d.race], t = liveTyreModel(pack, d.L), g = box2(m2, pack, d.L, t).grid, q = rollout(pack, d.L, t, P, g, { runs: 400, forecast: hazards(m2, g, pack.laps), horizon: K, plans: [{ car: g.ci.indexOf(d.back), stop: d.mine }, { car: g.ci.indexOf(d.front), stop: d.theirs }], to: d.end }); return { ...d, p: { sim: Math.max(0.02, Math.min(0.98, q.ahead[g.ci.indexOf(d.back) * g.n + g.ci.indexOf(d.front)])), simple: say(d.x), order: 0.02 } as Record<string, number> }; });
// What-if: every fifth lap, each car that stops within 8 laps under green. Does the simulator's opinion of that lap explain what the finish network missed?
const plans: { race: number; effect: number; missed: number }[] = [], simOdds: { race: number; win: Record<string, number>; podium: Record<string, number>; first: boolean; third: boolean }[] = [];
const place = (q: Outcome, i: number) => { let e = 0; for (let j = 0; j < q.n; j++) e += q.rank[i * q.n + j] * (j + 1); return e; };
packs.forEach((pack, race) => {
  const places = finalPlaces(pack), wet = pack.cars.some((c) => c.cmp.some((k) => k === "I" || k === "W"));
  for (let L = 4; L < pack.laps - 3; L += 5) {
    const t = liveTyreModel(pack, L), a = box2(m2, pack, L, t), g = a.grid, start = raceStart(pack, L, t, P, g), opt = { runs: 200, forecast: hazards(m2, g, pack.laps), horizon: K }, plain = rollout(pack, L, t, P, g, opt, start);
    a.cars.forEach((c, i) => {
      const y = places[c.ci]; if (!y) return;
      const soft = (v: number, k: number) => (v * 200 + 0.5 * k) / 200.5;
      simOdds.push({ race, first: y === 1, third: y <= 3, win: { box2: c.win, sim: soft(plain.rank[i * g.n], 0.05) }, podium: { box2: c.podium, sim: soft(plain.rank[i * g.n] + plain.rank[i * g.n + 1] + plain.rank[i * g.n + 2], 0.15) } });
      const s = nextStop(pack, c.ci, L, 8).stop; if (wet || !s || pack.cars[c.ci].result.dnf || pack.status[L + s - 1] !== "G") return;
      const q = rollout(pack, L, t, P, g, { ...opt, plans: [{ car: i, stop: L + s }] }, start);
      plans.push({ race, effect: place(q, i) - place(plain, i), missed: y - c.finish });
    });
  }
});
const slope = (idx: number[]) => { const d = idx.flatMap((i) => plans.filter((v) => v.race === i)), mx = avg(d.map((v) => v.effect)), my = avg(d.map((v) => v.missed)); return d.reduce((q, v) => q + (v.effect - mx) * (v.missed - my), 0) / Math.max(1e-9, d.reduce((q, v) => q + (v.effect - mx) ** 2, 0)); };
const ranked = [...plans].sort((a, b) => a.effect - b.effect), fifth = (k: number) => ranked.slice(Math.floor((k * ranked.length) / 5), Math.floor(((k + 1) * ranked.length) / 5));
const D = ["sim", "simple", "order"], simulator = {
  duels: { n: met.length, swapped: r4(avg(met.map((d) => +d.swapped))), logLoss: table(met, D, (r, m) => ll(r.p[m], r.swapped), "sim"), right: table(met, D, (r, m) => +(r.p[m] > 0.5 === r.swapped), "sim"), aucPR: auc(met, ["sim", "simple"], (r, m) => r.p[m], (r) => r.swapped, "sim"), calibration: reliability(met.map((r) => r.p.sim), met.map((r) => r.swapped), [0, 0.2, 0.4, 0.6, 0.8, 1]) },
  whatIf: { n: plans.length, slope: r4(slope(packs.map((_, i) => i))), range: range(draws.slice(0, 1000).map(slope)), fifths: [0, 1, 2, 3, 4].map((k) => [r4(avg(fifth(k).map((v) => v.effect))), r4(avg(fifth(k).map((v) => v.missed)))]) },
  asOdds: { win: table(simOdds.filter((r) => r.first), ["box2", "sim"], (r, m) => ll(r.win[m], true), "box2"), podium: table(simOdds, ["box2", "sim"], (r, m) => ll(r.podium[m], r.third), "box2") },
};

// ---------------------------------------------------------------- a safety car comes out mid-lap: ask again before the pit entry
const again: { race: number; stop: boolean; p: Record<string, number>; box: Record<string, boolean> }[] = []; let newCars = 0;
packs.forEach((pack, race) => {
  for (let L = 1; L <= pack.laps - 2; L++) {
    const t = liveTyreModel(pack, L), a = box2(m2, pack, L, t), x = a.grid.state[0]?.x ?? 0, was = trackNow(pack, x, L).state, is = trackNow(pack, x, L, Infinity).state;
    if (is === was || (is !== "S" && is !== "V")) continue;
    newCars++; const b = box2(m2, pack, L, t, { until: Infinity });
    a.cars.forEach((c, i) => { if (L <= lastLapOf(pack, c.ci) - 1) again.push({ race, stop: nextStop(pack, c.ci, L, 1).stop === 1, p: { again: b.cars[i].pit, before: c.pit }, box: { again: b.cars[i].box, before: c.box } }); });
  }
});
const caught = (k: string) => { const c = again.filter((r) => r.box[k]), s = again.filter((r) => r.stop); return { calls: c.length, right: r4(c.filter((r) => r.stop).length / Math.max(1, c.length)), stopsCaught: r4(s.filter((r) => r.box[k]).length / Math.max(1, s.length)) }; };
const askedAgain = { safetyCars: newCars, decisions: again.length, stops: again.filter((r) => r.stop).length, logLoss: table(again, ["again", "before"], (r, m) => ll(r.p[m], r.stop), "again"), again: caught("again"), before: caught("before") };

// ---------------------------------------------------------------- was the shipped seed lucky? The same network trained from other starting points
function summary(m: Box2Model) {
  let nll = 0, n = 0, hit = 0, calls = 0, stops = 0, got = 0, tyre = 0, wl = 0, wn = 0, pl = 0, pn = 0; const p: number[] = [], y: boolean[] = [];
  for (const pack of packs) {
    const places = finalPlaces(pack), box = pack.cars.map(() => [] as boolean[]);
    for (let L = 1; L <= pack.laps - 1; L++) for (const c of box2(m, pack, L, liveTyreModel(pack, L)).cars) {
      if (places[c.ci]) { pl += ll(c.podium, places[c.ci] <= 3); pn++; if (places[c.ci] === 1) { wl += ll(c.win, true); wn++; } }
      if (L > pack.laps - 2 || L > lastLapOf(pack, c.ci) - 1) continue;
      const s = nextStop(pack, c.ci, L, 1); p.push(c.pit); y.push(s.stop === 1); nll += ll(c.pit, s.stop === 1); n++; box[c.ci][L - 1] = c.box; if (s.stop && s.tyre) { stops++; if (c.bestTyre === s.tyre) tyre++; }
    }
    pack.cars.forEach((_, ci) => { const real: number[] = []; for (let L = 1; L <= Math.min(pack.laps - 2, lastLapOf(pack, ci) - 1); L++) { if (nextStop(pack, ci, L, 1).stop === 1) real.push(L + 1); box[ci][L - 1] ??= false; } const e = episodes(box[ci], 1); calls += e.length; hit += e.filter((v) => real.some((r) => Math.abs(r - v.lap - 1) <= 2)).length; got += real.filter((r) => e.some((v) => v.lap + 1 >= r - 2 && v.lap + 1 <= r + 1)).length; });
  }
  const pr = hit / calls, re = got / stops; return { logLoss: r4(nll / n), aucPR: r4(aucPR(p, y)), eventF1: r4((2 * pr * re) / (pr + re)), tyre: r4(tyre / stops), win: r4(wl / wn), podium: r4(pl / pn) };
}
const seeds = [0, 1, 2, 3, 4].map((s) => (s ? `data/ml/grid/box2_${year - 1}_seed${s}.json` : `${root}public/data/model/box2.json`)).filter((f) => existsSync(f)).map((f) => summary(JSON.parse(readFileSync(f, "utf8")) as Box2Model));
Object.assign(out, { simulator, askedAgain, seeds });
writeFileSync(`${root}data/ml/box2_test.json`, JSON.stringify(out, null, 1));
const line = (t: Record<string, any>) => Object.entries(t).map(([m, v]) => { const d = Object.entries(v).find(([k]) => k.endsWith("_minus")); return `${m} ${v.value} [${v.range}]${d ? ` diff [${d[1]}]` : ""}`; }).join(" | ");
console.log("next log loss", line(out.next.logLoss)); console.log("next AUC-PR  ", line(out.next.aucPR)); console.log("calibration gap", Object.entries(out.next.calibration).map(([k, v]) => `${k} ${v.gap}`).join(" "), JSON.stringify(out.next.calibration.box2.bins));
for (const [k, v] of Object.entries(out.forecast)) console.log(`within ${k}`, "LL", line(v.logLoss), "\n     AUC", line(v.aucPR), "gap", v.calibration.gap);
console.log("tyre", line(out.tyre.right), "\n     LL", line(out.tyre.logLoss));
for (const k of ["win", "winBrier", "podium", "podiumBrier", "placesOff"] as const) console.log(k, line(out.odds[k])); console.log(JSON.stringify(out.odds.byStage)); console.log(JSON.stringify(out.odds.calibration));
console.log("duels", met.length, line(simulator.duels.logLoss), "\n   right", line(simulator.duels.right), "\n   auc", line(simulator.duels.aucPR), JSON.stringify(simulator.duels.calibration)); console.log("what-if", JSON.stringify(simulator.whatIf)); console.log("simulator as odds", line(simulator.asOdds.win), "\n   podium", line(simulator.asOdds.podium)); console.log("seeds", JSON.stringify(seeds));
console.log("asked again", JSON.stringify(askedAgain));
