import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { RacePack } from "../src/shared/types";
import { box2, type Box2Model, hazards, REASONS, rivals, runField, why } from "../src/shared/box2";
import { CALLS } from "../src/client/calls";
import { box2Decider } from "../src/shared/deciders";
import { CAR_FEATURES, gridAt } from "../src/shared/grid";
import { duel, type RaceParams, whatIf } from "../src/shared/race";
import { liveTyreModel } from "../src/shared/tyre";

const json = <T,>(f: string) => JSON.parse(readFileSync(f, "utf8")) as T;
const m = json<Box2Model>("public/data/model/box2.json");
const P = json<RaceParams>("public/data/model/race.json");
const race = (id: number) => json<RacePack>(`public/data/races/${id}.json`);
type Check = { race: number; lap: number; cars: { ci: number; when: number[]; tyre: number[]; finish: number }[] };
const logit = (p: number) => Math.log(p / (1 - p));

/** The same race with everything after `lap` wiped: times, positions, stops, tyres, weather, safety cars, messages and the result. */
function cut(p: RacePack, lap: number, heard = Math.max(...p.cars.map((c) => c.x[lap - 1] ?? 0))): RacePack {
  const q: RacePack = JSON.parse(JSON.stringify(p));
  for (const c of q.cars) {
    const fitted = c.pit[lap - 1] ? lap + 1 : lap; // a car that has just stopped is already on its next set
    for (const k of ["x", "lt", "pos"] as const) c[k].fill(null, lap);
    for (const k of ["cmp", "age", "stint"] as const) (c[k] as unknown[]).fill(null, fitted);
    c.pit.fill(0, lap); c.pits = c.pits.filter((s) => s.lap <= lap); c.result = { pos: null, laps: null, dnf: false, dns: false, dsq: false, time: null, gap: null, pts: null };
  }
  q.status = q.status.slice(0, lap).padEnd(p.laps, "G"); q.weather = q.weather.map((w, i) => (i < lap ? w : [null, null, 0])); q.lead = q.lead.slice(0, lap + 1); q.rc = q.rc.filter((r) => r.t <= heard); q.judge = null;
  return q;
}

describe("BOX-1 v2", () => {
  it("gives the same answers in TypeScript as in Python", () => {
    let worst = 0, n = 0;
    for (const c of json<Check[]>("test/box2.parity.json")) {
      const p = race(c.race), g = gridAt(p, c.lap, liveTyreModel(p, c.lap)), t = runField(m.tyre, g).out, f = runField(m.finish, g).out, h = hazards(m, g, 999);
      expect(g.ci).toEqual(c.cars.map((v) => v.ci));
      c.cars.forEach((v, i) => {
        v.when.forEach((z, k) => { worst = Math.max(worst, Math.abs(h[i * m.horizon + k] - 1 / (1 + Math.exp(-z)))); });
        v.tyre.forEach((z, k) => { worst = Math.max(worst, Math.abs(t[i * 5 + k] - z)); });
        worst = Math.max(worst, Math.abs(f[i] - v.finish)); n++;
      });
    }
    expect(n).toBeGreaterThan(80); expect(worst).toBeLessThan(1e-4);
  });

  it("never looks ahead: wiping the rest of the race changes nothing", () => {
    for (const [id, laps] of [[10006, [12, 30]], [9590, [20, 38]], [11377, [30, 45]], [9558, [18, 27]]] as const) {
      const p = race(id);
      for (const lap of laps) {
        const q = cut(p, lap), a = box2(m, p, lap, liveTyreModel(p, lap)), b = box2(m, q, lap, liveTyreModel(q, lap));
        expect(b.cars).toEqual(a.cars);
        // and each car hears race control only up to the moment it crosses the line
        const one = a.cars[0], r = cut(p, lap, p.cars[one.ci].x[lap - 1]!);
        expect(box2(m, r, lap, liveTyreModel(r, lap)).cars[0].pit).toBe(one.pit);
      }
    }
  });

  it("odds and forecasts add up", () => {
    const p = race(10006);
    for (const lap of [1, 15, 40, 50]) {
      const { cars } = box2(m, p, lap, liveTyreModel(p, lap));
      expect(cars.reduce((s, c) => s + c.win, 0)).toBeCloseTo(1, 2); expect(cars.reduce((s, c) => s + c.podium, 0)).toBeCloseTo(3, 1);
      expect(cars.reduce((s, c) => s + c.finish, 0)).toBeCloseTo((cars.length * (cars.length + 1)) / 2, 6);
      for (const c of cars) {
        expect(c.pit).toBe(c.forecast[0]); expect(c.forecast.reduce((s, v) => s + v, c.later)).toBeCloseTo(1, 9); expect(c.podium).toBeGreaterThanOrEqual(c.win);
        c.forecast.forEach((v, k) => { if (lap + 1 + k >= p.laps) expect(v).toBe(0); });
        expect(Object.values(c.tyre).reduce((s, v) => s + v, 0)).toBeCloseTo(1, 9);
      }
    }
  });

  it("the reasons add up to the answer, and cover every input", () => {
    const p = race(9590), g = gridAt(p, 38, liveTyreModel(p, 38));
    for (const ci of g.ci) { const w = why(m, g, ci)!; expect(w.reasons.reduce((s, r) => s + r.effect, 0)).toBeCloseTo(logit(w.pit) - logit(w.typical), 6); expect(w.pit).toBeCloseTo(hazards(m, g, p.laps)[g.ci.indexOf(ci) * m.horizon], 6); }
    const said = new Set<string>(Object.values(REASONS).flatMap((r) => r.of)); expect(m.when.features.filter((f) => !said.has(f))).toEqual([]);
    expect(CAR_FEATURES.length).toBeGreaterThan(m.when.features.length);
  });

  it("asking again when a safety car comes out makes a stop more likely", () => {
    const p = race(11377), lap = 30, ci = p.cars.findIndex((c) => c.code === "RUS"), t = liveTyreModel(p, lap), at = (until?: number) => box2(m, p, lap, t, { until }).cars.find((c) => c.ci === ci)!.pit;
    expect(at(Infinity)).toBeGreaterThan(at() * 1.5);
    expect(rivals(m, p, lap, t, ci)).toHaveLength(box2(m, p, lap, t).cars.length - 1);
  });

  it("answers the three calls on the home page the way the page says BOX-1 did", () => {
    const d = box2Decider(m);
    for (const c of CALLS) { const p = race(c.race), ci = p.cars.findIndex((x) => x.code === c.code); expect(d.call(p, c.lap - 1, ci, liveTyreModel(p, c.lap - 1)).box ? "pit" : "stay").toBe(c.box1); }
  });
});

describe("race simulator", () => {
  it("gives the same answer every time, and doesn't look ahead", () => {
    const p = race(9590), lap = 38, ci = p.cars.findIndex((c) => c.code === "LEC"), q = cut(p, lap), ask = (r: RacePack) => whatIf(m, P, r, lap, liveTyreModel(r, lap), ci, { runs: 60 })!;
    const a = ask(p); expect(ask(p)).toEqual(a); expect(ask(q)).toEqual(a);
    expect(a.options.map((o) => o.lap)).toEqual([39, 42, 45]); for (const o of a.options) { expect(o.podium).toBeGreaterThanOrEqual(o.win); expect(o.finish).toBeGreaterThanOrEqual(1); }
  });
  it("stopping first is the way past, and Monaco is the hardest place to do it on track", () => {
    const p = race(9590), lap = 14, t = liveTyreModel(p, lap), s = box2(m, p, lap, t).cars, k = s.findIndex((c, i) => i > 0 && p.cars[c.ci].x[lap - 1]! - p.cars[s[i - 1].ci].x[lap - 1]! < 2.5), me = s[k].ci, them = s[k - 1].ci;
    expect(duel(m, P, p, lap, t, me, them, { mine: lap + 1, theirs: lap + 4 })!).toBeGreaterThan(duel(m, P, p, lap, t, me, them, { mine: lap + 4, theirs: lap + 1 })!);
    const rate = Object.entries(P.circuits).map(([c, [made, expected]]) => [c, made / expected] as const).sort((a, b) => a[1] - b[1]); expect(rate[0][0]).toBe("Monte Carlo");
  });
});
