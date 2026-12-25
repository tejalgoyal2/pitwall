// Shadow-mode + closed-loop backtest of every strategist on held-out races.
//
// Shadow mode: on every lap of every car, each strategist makes its call from
// the real race state *before* the team acts; we compare with what the team did.
// Closed loop: the strategist runs one car's whole race from lap 1 (its own
// tyres, its own stops) and the hindsight judge scores the finishing time
// against the team's real strategy.
//
//   npx tsx scripts/backtest.ts [testYear=2026] [--tune]
// A rehearsal on an earlier season, with models trained only on what came before it:
//   npx tsx scripts/backtest.ts 2025 --root path/holding/data/ml/and/public/data/model
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import type { Compound, RacePack } from "../src/shared/types";
import { liveTyreModel } from "../src/shared/tyre";
import { snapshot } from "../src/shared/state";
import { engineDecider, gbmDecider, hybridDecider, neverBox, tyreLife, type Decider } from "../src/shared/deciders";
import { episodes, stopCategory, type StopCategory } from "../src/shared/eval";
import { simulate, realStrategy, virtualAt, type Strategy } from "../src/shared/sim";
import type { GbmModel } from "../src/shared/gbm";
import type { Box1Model } from "../src/shared/box1";
import { box1Decider, box2Decider } from "../src/shared/deciders";
import type { Box2Model } from "../src/shared/box2";
import { gridTrees } from "./grid-trees";
import { DEFAULT_OPTS, type EngineOpts } from "../src/shared/strategy";

const args = process.argv.slice(2);
const testYear = +(args.find((a) => /^\d{4}$/.test(a)) ?? 2026);
const tune = args.includes("--tune");
const dir = "public/data/races", root = args.includes("--root") ? args[args.indexOf("--root") + 1] + "/" : "";
const packs: RacePack[] = readdirSync(dir).map((f) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8")));
packs.sort((a, b) => a.date.localeCompare(b.date));
const test = packs.filter((p) => p.year === testYear);
const train = packs.filter((p) => p.year < testYear);

interface Tally {
  tp: number; fp: number; fn: number; tn: number;
  tol_tp: number; tol_fp: number; tol_fn: number;
  epi: number; epiHit: number; stops: number; stopsCalled: number; timing: number[]; cmpOk: number; cmpN: number;
  /** tyre choice on every real stop, called or not, and how often the answer was simply Hard */
  allN: number; allOk: number; allHard: number; cmpHard: number;
  byCat: Record<string, { n: number; hit: number }>; ms: number; calls: number;
  examples: { race: number; code: string; lap: number; kind: "miss" | "false"; cat?: string }[];
}
const blank = (): Tally => ({ tp: 0, fp: 0, fn: 0, tn: 0, tol_tp: 0, tol_fp: 0, tol_fn: 0, epi: 0, epiHit: 0, stops: 0, stopsCalled: 0, timing: [], cmpOk: 0, cmpN: 0, allN: 0, allOk: 0, allHard: 0, cmpHard: 0, byCat: {}, ms: 0, calls: 0, examples: [] });

function shadow(ds: Decider[], races: RacePack[]): Record<string, Tally> {
  const T: Record<string, Tally> = Object.fromEntries(ds.map((d) => [d.id, blank()]));
  for (const pack of races) {
    const models = Array.from({ length: pack.laps }, (_, i) => (i >= 1 ? liveTyreModel(pack, i) : null));
    const snaps = Array.from({ length: pack.laps }, (_, i) => (i >= 1 ? snapshot(pack, i) : null));
    pack.cars.forEach((car, ci) => {
      const last = car.x.findLastIndex((x) => x != null) + 1;
      const maxL = Math.min(pack.laps - 2, last - 1);
      if (maxL < 2) return;
      // actual stops (in-laps) that we score, excluding retirements
      const actual: { lap: number; cmp: Compound; cat: StopCategory }[] = [];
      for (let L = 2; L <= maxL + 1; L++) if (car.pit[L - 1] === 1 && !(car.result.dnf && last <= L + 1)) actual.push({ lap: L, cmp: car.cmp[L] as Compound, cat: stopCategory(pack, ci, L) });
      for (const d of ds) {
        const t = T[d.id];
        const calls: boolean[] = [], comps: Compound[] = [];
        for (let L = 1; L <= maxL; L++) {
          const t0 = performance.now();
          const c = d.call(pack, L, ci, models[L]!, null, snaps[L]!);
          t.ms += performance.now() - t0; t.calls++;
          calls.push(c.box); comps.push(c.compound);
          const y = car.pit[L] === 1;
          if (c.box && y) t.tp++; else if (c.box) t.fp++; else if (y) t.fn++; else t.tn++;
          const near = car.pit[L - 1] === 1 || car.pit[L] === 1 || car.pit[L + 1] === 1;
          if (c.box && near) t.tol_tp++; else if (c.box) t.tol_fp++;
        }
        // event level: a call at lap L means "in-lap L+1"
        const eps = episodes(calls, 1);
        t.epi += eps.length;
        for (const e of eps) {
          const hit = actual.some((a) => Math.abs(a.lap - (e.lap + 1)) <= 2);
          if (hit) t.epiHit++;
          else if (t.examples.length < 400) t.examples.push({ race: pack.id, code: car.code, lap: e.lap + 1, kind: "false" });
        }
        for (const a of actual) {
          t.stops++;
          const cat = (t.byCat[a.cat] ??= { n: 0, hit: 0 });
          cat.n++;
          if (a.cmp && comps[a.lap - 2]) { t.allN++; if (comps[a.lap - 2] === a.cmp) t.allOk++; if (a.cmp === "H") t.allHard++; }
          // called it in the window [a-3, a-1] (call lap) i.e. in-lap within -2..0 of the real one
          const e = eps.find((e) => e.lap + 1 >= a.lap - 2 && e.lap + 1 <= a.lap + 1);
          if (e) {
            t.stopsCalled++; cat.hit++; t.timing.push(e.lap + 1 - a.lap);
            const k = e.lap - 1;
            if (a.cmp) { t.cmpN++; if (comps[k] === a.cmp) t.cmpOk++; if (a.cmp === "H") t.cmpHard++; }
          } else if (t.examples.length < 400) t.examples.push({ race: pack.id, code: car.code, lap: a.lap, kind: "miss", cat: a.cat });
        }
      }
    });
  }
  return T;
}

/** Adds per-race tallies up; the bootstrap resamples the same per-race tallies. */
function merge(ts: Tally[]): Tally {
  const o = blank();
  for (const t of ts) {
    for (const k of Object.keys(o) as (keyof Tally)[]) if (typeof o[k] === "number") (o as any)[k] += t[k] as number;
    o.timing.push(...t.timing); o.examples.push(...t.examples);
    for (const [k, v] of Object.entries(t.byCat)) { const c = (o.byCat[k] ??= { n: 0, hit: 0 }); c.n += v.n; c.hit += v.hit; }
  }
  return o;
}

/** 95% intervals from resampling whole races, because stops in one race are not independent. */
function bootstrap(perRace: Record<string, Tally>[], ids: string[], pairs: [string, string][], B = 4000) {
  let seed = 2026; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const f1 = (idx: number[], id: string) => { let e = 0, eh = 0, s = 0, sc = 0; for (const i of idx) { const t = perRace[i][id]; e += t.epi; eh += t.epiHit; s += t.stops; sc += t.stopsCalled; } const p = e ? eh / e : 0, r = s ? sc / s : 0; return p + r ? (2 * p * r) / (p + r) : 0; };
  const draws: Record<string, number[]> = Object.fromEntries(ids.map((i) => [i, []])), diff: Record<string, number[]> = {};
  for (let b = 0; b < B; b++) {
    const idx = perRace.map(() => Math.floor(rnd() * perRace.length)), v: Record<string, number> = {};
    for (const id of ids) { v[id] = f1(idx, id); draws[id].push(v[id]); }
    for (const [a, c] of pairs) (diff[`${a}|${c}`] ??= []).push(v[a] - v[c]);
  }
  const q = (a: number[]) => { a.sort((x, y) => x - y); return [a[Math.floor(a.length * 0.025)], a[Math.floor(a.length * 0.975)]]; };
  return { f1: Object.fromEntries(ids.map((i) => [i, q(draws[i])])), diff: Object.fromEntries(Object.entries(diff).map(([k, v]) => [k, q(v)])), samples: B };
}

function summarise(t: Tally) {
  const p = t.epi ? t.epiHit / t.epi : 0, r = t.stops ? t.stopsCalled / t.stops : 0;
  const lp = t.tp + t.fp ? t.tp / (t.tp + t.fp) : 0, lr = t.tp + t.fn ? t.tp / (t.tp + t.fn) : 0;
  const mean = t.timing.length ? t.timing.reduce((a, b) => a + b, 0) / t.timing.length : null;
  return {
    event: { precision: p, recall: r, f1: p + r ? (2 * p * r) / (p + r) : 0, calls: t.epi, stops: t.stops, meanTiming: mean, compoundAcc: t.cmpN ? t.cmpOk / t.cmpN : null, compoundN: t.cmpN, alwaysHard: t.cmpN ? t.cmpHard / t.cmpN : null },
    tyreAll: { n: t.allN, acc: t.allN ? t.allOk / t.allN : null, alwaysHard: t.allN ? t.allHard / t.allN : null },
    lap: { precision: lp, recall: lr, f1: lp + lr ? (2 * lp * lr) / (lp + lr) : 0, tp: t.tp, fp: t.fp, fn: t.fn, tn: t.tn },
    byCategory: Object.fromEntries(Object.entries(t.byCat).map(([k, v]) => [k, { n: v.n, recall: v.hit / v.n }])),
    msPerCall: t.ms / Math.max(1, t.calls),
  };
}

/** The strategist runs the car's whole race. */
function closedLoop(d: Decider, pack: RacePack, ci: number) {
  const car = pack.cars[ci];
  const last = car.x.findLastIndex((x) => x != null) + 1;
  const strat: Strategy = { stops: [] };
  let lastStop = 0;
  for (let L = 1; L <= Math.min(last, pack.laps) - 2; L++) {
    const virt = virtualAt(pack, ci, strat, L);
    const c = d.call(pack, L, ci, liveTyreModel(pack, L), virt);
    if (c.box && L + 1 - lastStop >= 4) { strat.stops.push({ lap: L + 1, cmp: c.compound }); lastStop = L + 1; }
  }
  return { ai: simulate(pack, ci, strat), real: simulate(pack, ci, realStrategy(pack, ci)), strat };
}

function closedLoopAll(ds: Decider[], races: RacePack[]) {
  const out: Record<string, { n: number; gained: number[]; posGain: number[]; beat: number; illegal: number }> = {};
  for (const d of ds) out[d.id] = { n: 0, gained: [], posGain: [], beat: 0, illegal: 0 };
  for (const pack of races) {
    pack.cars.forEach((car, ci) => {
      if (!car.result.pos || car.result.dnf || car.result.dns || (car.result.laps ?? 0) < pack.laps - 1) return;
      if (pack.cars.some((c) => c.cmp.some((x) => x === "I" || x === "W"))) return; // dry races only
      for (const d of ds) {
        const { ai, real } = closedLoop(d, pack, ci);
        const o = out[d.id];
        o.n++;
        if (!ai.legal) { o.illegal++; continue; }
        o.gained.push(real.time - ai.time);
        o.posGain.push(real.finishPos - ai.finishPos);
        if (ai.time < real.time - 0.5) o.beat++;
      }
    });
  }
  const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, {
    cars: v.n, illegal: v.illegal, beatRate: v.beat / Math.max(1, v.n - v.illegal),
    meanGain: v.gained.reduce((a, b) => a + b, 0) / Math.max(1, v.gained.length), medianGain: med(v.gained),
    meanPosGain: v.posGain.reduce((a, b) => a + b, 0) / Math.max(1, v.posGain.length),
  }]));
}

// ---------------------------------------------------------------------------
if (tune) {
  // Grid search engine knobs on TRAINING races only (sampled for speed).
  const sample = train.filter((_, i) => i % 3 === 0);
  let best: { f1: number; o: EngineOpts } = { f1: -1, o: DEFAULT_OPTS };
  for (const margin of [0, 1, 2.5]) for (const extraStop of [2, 4, 7]) for (const passCost of [0.3, 0.8]) for (const positionValue of [1, 2.5]) {
    const o = { margin, extraStop, passCost, positionValue };
    const s = summarise(shadow([engineDecider(o)], sample).engine);
    if (s.event.f1 > best.f1) best = { f1: s.event.f1, o };
    console.log(JSON.stringify(o), s.event.f1.toFixed(3), s.event.precision.toFixed(3), s.event.recall.toFixed(3));
  }
  let bestLife = { f1: -1, frac: 0.62 };
  for (const frac of [0.5, 0.56, 0.62, 0.7, 0.78]) {
    const s = summarise(shadow([tyreLife(frac)], sample)["tyre-life"]);
    if (s.event.f1 > bestLife.f1) bestLife = { f1: s.event.f1, frac };
  }
  mkdirSync("data/ml", { recursive: true });
  writeFileSync("data/ml/tuned.json", JSON.stringify({ engine: best.o, tyreLife: bestLife.frac, trainRaces: sample.length }, null, 1));
  console.log("best", best, bestLife);
  process.exit(0);
}

const tuned = existsSync("data/ml/tuned.json") ? JSON.parse(readFileSync("data/ml/tuned.json", "utf8")) : { engine: DEFAULT_OPTS, tyreLife: 0.62 };
const ds: Decider[] = [neverBox, tyreLife(tuned.tyreLife), engineDecider(tuned.engine)];
for (const name of ["gbm-pure", "gbm"]) {
  const f = `${root}public/data/model/${name}.json`;
  if (existsSync(f)) ds.push(gbmDecider(JSON.parse(readFileSync(f, "utf8")) as GbmModel));
}
const b1: Box1Model | null = existsSync(`${root}public/data/model/box1.json`) ? JSON.parse(readFileSync(`${root}public/data/model/box1.json`, "utf8")) : null;
if (b1) ds.push(box1Decider(b1));
if (existsSync(`${root}public/data/model/box2.json`)) ds.push(box2Decider(JSON.parse(readFileSync(`${root}public/data/model/box2.json`, "utf8")) as Box2Model));
// trees given the same inputs, the same rules and the same way of choosing a threshold as BOX-1 v2
if (existsSync(`${root}data/ml/box2_baselines.json`)) ds.push(gridTrees((JSON.parse(readFileSync(`${root}data/ml/box2_baselines.json`, "utf8")) as { trees: GbmModel }).trees));
if (existsSync(`${root}public/data/model/gbm.json`)) {
  const g = JSON.parse(readFileSync(`${root}public/data/model/gbm.json`, "utf8")) as GbmModel;
  ds.push(hybridDecider(g));
  if (b1) ds.push(hybridDecider(g, 0.5, b1));
}
console.log(`test ${testYear}: ${test.length} races; deciders: ${ds.map((d) => d.id).join(", ")}`);
const t0 = Date.now();
const perRace = test.map((p) => shadow(ds, [p]));
const T: Record<string, Tally> = Object.fromEntries(ds.map((d) => [d.id, merge(perRace.map((r) => r[d.id]))]));
const boot = bootstrap(perRace, ds.map((d) => d.id).filter((i) => i !== "never"), [["hybrid", "tyre-life"], ["hybrid", "gbm-pure"], ["hybrid", "engine"], ["hybrid", "box-1"], ["box-1", "tyre-life"], ["box-1", "engine"], ["box-1", "gbm-pure"], ["box-2", "box-1"], ["box-2", "tyre-life"], ["box-2", "engine"], ["box-2", "gbm-pure"], ["box-2", "hybrid"], ["box-2", "trees-v2"]]);
console.log("bootstrap", JSON.stringify(boot));
const shadowRes = Object.fromEntries(ds.map((d) => [d.id, { label: d.label, kind: d.kind, ...summarise(T[d.id]) }]));
for (const [k, v] of Object.entries(shadowRes)) {
  console.log(k.padEnd(10), `event P=${v.event.precision.toFixed(3)} R=${v.event.recall.toFixed(3)} F1=${v.event.f1.toFixed(3)} timing=${v.event.meanTiming?.toFixed(2)} cmp=${v.event.compoundAcc?.toFixed(2)} | lap F1=${v.lap.f1.toFixed(3)} | ${v.msPerCall.toFixed(2)}ms`);
}
const cl = closedLoopAll(ds.filter((d) => d.id !== "never"), test);
for (const [k, v] of Object.entries(cl)) console.log("closed", k.padEnd(10), JSON.stringify(v));
const out = {
  generated: new Date().toISOString(), testYear, testRaces: test.map((p) => ({ id: p.id, name: p.name })), trainRaces: train.length,
  tuned, shadow: shadowRes, bootstrap: boot, closedLoop: cl,
  examples: Object.fromEntries(ds.map((d) => [d.id, T[d.id].examples.slice(0, 120)])),
  runtimeSec: (Date.now() - t0) / 1000,
};
mkdirSync(`${root}data/ml`, { recursive: true });
writeFileSync(`${root}data/ml/backtest.json`, JSON.stringify(out, null, 1));
console.log("done in", out.runtimeSec, "s");
