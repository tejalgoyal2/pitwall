// The home page makes specific claims about three real races. If the data or the
// simulator changes, these fail before a wrong sentence can ship.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { Compound, RacePack } from "../src/shared/types";
import type { Box1Model } from "../src/shared/box1";
import { CALLS } from "../src/client/calls";
import { box1Decider } from "../src/shared/deciders";
import { realStrategy, simulate, stopLoss } from "../src/shared/sim";
import { snapshot } from "../src/shared/state";
import { liveTyreModel } from "../src/shared/tyre";

const json = <T,>(f: string) => JSON.parse(readFileSync(f, "utf8")) as T;
const ai = box1Decider(json<Box1Model>("public/data/model/box1.json"));
const at = (k: number) => { const c = CALLS[k], p = json<RacePack>(`public/data/races/${c.race}.json`), ci = p.cars.findIndex((x) => x.code === c.code); return { c, p, ci, car: p.cars[ci], now: snapshot(p, c.lap - 1).find((x) => x.ci === ci)!, all: snapshot(p, c.lap - 1) }; };
const plan = (p: RacePack, ci: number, ...s: [number, Compound][]) => simulate(p, ci, { stops: s.map(([lap, cmp]) => ({ lap, cmp })) });

describe("home page calls", () => {
  it.each(CALLS.map((c, i) => [`${c.place} ${c.year}`, i] as const))("%s: tyres, team's choice and BOX-1's choice are as stated", (_n, i) => {
    const { c, p, ci, now } = at(i);
    expect([p.laps, p.year, now.cmp, now.age]).toEqual([c.laps, c.year, c.on, c.age]);
    expect([Math.round(stopLoss(p, c.lap)), Math.round(p.pitLoss)]).toEqual([c.cost, c.usual]); if (c.if_pit.includes("lose")) expect(c.if_pit).toContain(`${c.cost} seconds`);
    expect(realStrategy(p, ci).stops.some((s) => s.lap === c.lap) ? "pit" : "stay").toBe(c.team_did);
    expect(ai.call(p, c.lap - 1, ci, liveTyreModel(p, c.lap - 1)).box ? "pit" : "stay").toBe(c.box1);
  });
  it("Baku: the lead, the cost of a stop, who stopped, and the winning margin", () => {
    const { c, p, ci, all, car } = at(0), stopped = p.cars.filter((x) => x.pit[c.lap - 1] === 1);
    expect(all[0].code).toBe("RUS"); expect(Math.round(all[1].gapLead)).toBe(11); expect(p.status[c.lap - 2] + p.status[c.lap - 1]).toBe("GS");
    expect([Math.round(stopLoss(p, c.lap)), Math.round(p.pitLoss)]).toEqual([10, 19]); expect(stopped.length).toBe(7); expect(all.slice(1, 6).filter((x) => p.cars[x.ci].pit[c.lap - 1] === 1).length).toBe(5);
    expect(realStrategy(p, ci).stops.map((s) => s.lap)).toEqual([31, 36]); expect(p.status[35]).toBe("S");
    expect(car.result.pos).toBe(1); expect(Number(p.cars.find((x) => x.result.pos === 2)!.result.gap)).toBeCloseTo(0.2, 1);
  });
  it("Qatar: the lead, the cost of a stop, who pitted, and what it was worth", () => {
    const { c, p, ci, car, all } = at(1), r = plan(p, ci, [7, "M"], [32, "H"]), running = p.cars.filter((x) => x.x[c.lap - 1] != null);
    expect(all[0].code).toBe("PIA"); expect(all[1].gapLead).toBeCloseTo(2.6, 1); expect([Math.round(stopLoss(p, c.lap)), Math.round(p.pitLoss)]).toEqual([14, 26]);
    expect([running.filter((x) => x.pit[c.lap - 1] === 1).length, running.length]).toEqual([16, 19]);
    expect(car.result.pos).toBe(2); expect(Number(car.result.gap)).toBeCloseTo(8.0, 1); expect(p.cars.find((x) => x.result.pos === 1)!.code).toBe("VER");
    expect(r.finishPos).toBe(1); expect(-r.delta).toBeCloseTo(10.2, 1);
  });
  it("Monza: Piastri stops, Leclerc wins by 2.7, covering would have cost 6.4", () => {
    const { c, p, ci, car } = at(2), pia = p.cars.find((x) => x.code === "PIA")!, r = plan(p, ci, [15, "H"], [39, "H"]);
    expect(pia.pit[c.lap - 2]).toBe(1); expect(car.result.pos).toBe(1); expect(Number(pia.result.gap)).toBeCloseTo(2.7, 1);
    expect(r.delta).toBeCloseTo(6.4, 1); expect(r.finishPos).toBeGreaterThan(1); expect(p.laps - c.lap + 1).toBe(15);
  });
});

describe("race data", () => {
  it("a finisher in a dry race has a legal strategy, so the game always has something real to beat", () => {
    let bad = 0, all = 0;
    for (const e of json<{ id: number; wet: boolean }[]>("public/data/index.json")) {
      const p = json<RacePack>(`public/data/races/${e.id}.json`); if (p.cars.some((c) => c.cmp.some((x) => x === "I" || x === "W"))) continue;
      p.cars.forEach((c, ci) => { if (!c.result.pos || c.result.dnf || c.result.dsq) return; all++; if (!simulate(p, ci, realStrategy(p, ci)).legal) bad++; });
    }
    expect(bad / all).toBeLessThan(0.03);
  });
});
