import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import type { RacePack } from "../src/shared/types";
import { realStrategy, simulate, virtualAt } from "../src/shared/sim";
import { snapshot } from "../src/shared/state";
import { liveTyreModel, stintCost, lapCost } from "../src/shared/tyre";
import { decide } from "../src/shared/strategy";
import { features, FEATURES } from "../src/shared/features";

const dir = "public/data/races";
const packs: RacePack[] = readdirSync(dir).slice(0, 12).map((f) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8")));

describe("race packs", () => {
  it("positions at each lap are a permutation 1..n", () => {
    for (const p of packs) {
      for (const L of [1, Math.floor(p.laps / 2), p.laps - 1]) {
        const pos = p.cars.map((c) => c.pos[L - 1]).filter((x): x is number => x != null).sort((a, b) => a - b);
        expect(pos).toEqual(pos.map((_, i) => i + 1));
      }
    }
  });
  it("crossing times are increasing for every car", () => {
    for (const p of packs) for (const c of p.cars) {
      const xs = c.x.filter((x): x is number => x != null);
      for (let i = 1; i < xs.length; i++) expect(xs[i]).toBeGreaterThan(xs[i - 1]);
    }
  });
});

describe("judge simulator", () => {
  it("scores the real strategy at exactly zero", () => {
    for (const p of packs) p.cars.forEach((c, ci) => {
      if (!c.result.pos) return;
      expect(Math.abs(simulate(p, ci, realStrategy(p, ci)).delta)).toBeLessThan(1e-9);
    });
  });
  it("an extra green-flag stop costs about the pit loss", () => {
    const p = packs.find((x) => !x.status.slice(20, 30).includes("S") && !x.status.slice(20, 30).includes("V") && !x.status.slice(20, 30).includes("R"))!;
    const ci = p.cars.findIndex((c) => c.result.pos === 1);
    const real = realStrategy(p, ci);
    const extra = { stops: [...real.stops, { lap: p.laps - 3, cmp: p.cars[ci].cmp[p.laps - 4]! }] };
    const d = simulate(p, ci, extra).delta;
    expect(d).toBeGreaterThan(p.pitLoss - 6);
    expect(d).toBeLessThan(p.pitLoss + 2);
  });
  it("flags a one-compound dry race as illegal", () => {
    const p = packs.find((x) => !x.cars.some((c) => c.cmp.some((k) => k === "I" || k === "W")))!;
    const ci = p.cars.findIndex((c) => c.result.pos === 1);
    const start = p.cars[ci].cmp.find(Boolean)!;
    expect(simulate(p, ci, { stops: [{ lap: 20, cmp: start }] }).legal).toBe(false);
  });
  it("a virtual car with the real strategy matches the real car", () => {
    const p = packs[0];
    const ci = p.cars.findIndex((c) => c.result.pos === 1);
    const v = virtualAt(p, ci, realStrategy(p, ci), 30);
    const real = snapshot(p, 30).find((c) => c.ci === ci)!;
    expect(v.cmp).toBe(real.cmp);
    expect(v.age).toBe(real.age);
    expect(Math.abs(v.delta)).toBeLessThan(1e-9);
  });
});

describe("tyre model", () => {
  it("stintCost equals the sum of lapCost", () => {
    const m = liveTyreModel(packs[0], 20);
    let s = 0;
    for (let a = 3; a < 3 + 17; a++) s += lapCost(m, "M", a);
    expect(stintCost(m, "M", 3, 17)).toBeCloseTo(s, 9);
  });
  it("degradation is never negative", () => {
    for (const p of packs) for (const L of [10, 30]) {
      const m = liveTyreModel(p, L);
      for (const k of Object.values(m.compounds)) { expect(k!.lin).toBeGreaterThanOrEqual(0); expect(k!.quad).toBeGreaterThanOrEqual(0); }
    }
  });
});

describe("no look-ahead", () => {
  it("engine and features at lap L are unchanged when future laps are erased", () => {
    const p = packs[1];
    const L = 20;
    const ci = p.cars.findIndex((c) => c.result.pos === 3);
    const cut: RacePack = JSON.parse(JSON.stringify(p));
    for (const c of cut.cars) for (const k of ["x", "lt", "pos", "cmp", "age", "stint"] as const) for (let i = L + 1; i < c[k].length; i++) (c[k] as any[])[i] = null;
    for (const c of cut.cars) for (let i = L + 1; i < c.pit.length; i++) c.pit[i] = 0;
    // the lap being decided (L+1) and its pit flag are the label — erase them too
    for (const c of cut.cars) { c.pit[L] = 0; }
    const a = features(p, L, ci, liveTyreModel(p, L))!;
    const b = features(cut, L, ci, liveTyreModel(cut, L))!;
    expect(b.x).toHaveLength(FEATURES.length);
    expect(b.x).toEqual(a.x);
    expect(decide(cut, L, ci, liveTyreModel(cut, L)).call).toBe(decide(p, L, ci, liveTyreModel(p, L)).call);
  });
});
