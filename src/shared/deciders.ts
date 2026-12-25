// Every strategist implements the same interface, so the backtest, the game and
// the live replay can swap them freely.
import type { Compound, RacePack, TyreModel } from "./types";
import { DRY } from "./types";
import { decide, wetShare, type EngineDecision, type EngineOpts } from "./strategy";
import { features, FEATURES } from "./features";
import { predict, project, type GbmModel } from "./gbm";
import { snapshot, statusAt, type CarState, type VirtualCar } from "./state";
import { MAX_STINT } from "./tyre";
import { box1, type Box1Model } from "./box1";
import { box2, type Box2Answer, type Box2Model } from "./box2";

export interface Call { box: boolean; compound: Compound; p: number; engine?: EngineDecision }
export interface Decider {
  id: string; label: string; kind: "baseline" | "engine" | "ml" | "llm" | "decision-model";
  call(pack: RacePack, lap: number, ci: number, model: TyreModel, virt?: VirtualCar | null, snap?: CarState[]): Call;
}

export const neverBox: Decider = {
  id: "never", label: "Never box", kind: "baseline",
  call: (_p, _l, _c, _m, virt) => ({ box: false, compound: virt?.cmp ?? "M", p: 0 }),
};

/** The rule of thumb a fan would use: tyres "done" at a fraction of their life, take a cheap SC stop. */
export function tyreLife(frac = 0.62): Decider {
  return {
    id: "tyre-life", label: "Tyre-life rule", kind: "baseline",
    call(pack, lap, ci, _m, virt, snap) {
      const s = snap ?? snapshot(pack, lap, virt);
      const me = s.find((c) => c.ci === ci);
      if (!me || me.retired) return { box: false, compound: "M", p: 0 };
      const left = pack.laps - lap;
      const wet = wetShare(pack, lap) > 0.4;
      const onWet = me.cmp === "I" || me.cmp === "W";
      if (wet !== onWet && left > 2) return { box: true, compound: wet ? "I" : "M", p: 0.9 };
      const usedDry = new Set(me.used.filter((c) => DRY.includes(c)));
      const next: Compound = left > 28 ? "H" : left > 15 ? "M" : "S";
      const pick: Compound = usedDry.size >= 2 || next !== me.cmp ? next : me.cmp === "H" ? "M" : "H";
      const st = statusAt(pack, lap);
      if ((st === "S" || st === "V") && me.age >= 10 && left > 8) return { box: true, compound: pick, p: 0.8 };
      const life = MAX_STINT[me.cmp] * frac;
      const needStop = usedDry.size < 2 && !onWet;
      const box = me.age >= life && left > 4 && (needStop || me.age + left > MAX_STINT[me.cmp]);
      return { box, compound: pick, p: box ? 0.7 : 0.1 };
    },
  };
}

export function engineDecider(opts?: EngineOpts): Decider {
  return {
    id: "engine", label: "Strategy engine", kind: "engine",
    call(pack, lap, ci, m, virt) {
      const d = decide(pack, lap, ci, m, virt, opts);
      return { box: d.call === "BOX", compound: d.compound, p: d.confidence * (d.call === "BOX" ? 1 : 0) + (d.call === "BOX" ? 0 : 1 - d.confidence), engine: d };
    },
  };
}

export function gbmDecider(model: GbmModel, id = model.name, label = id === "gbm" ? "Learned model (GBM + engine)" : "Learned model (GBM only)"): Decider {
  return {
    id, label, kind: "ml",
    call(pack, lap, ci, m, virt, snap) {
      const r = features(pack, lap, ci, m, virt, snap);
      if (!r) return { box: false, compound: "M", p: 0 };
      const p = predict(model, project(model, FEATURES, r.x));
      const box = p >= model.threshold;
      // the learned model decides *when*; the engine picks *what*
      return { box, compound: r.engine.compound, p, engine: r.engine };
    },
  };
}

/** Compounds a car may sensibly fit now: wets only in the wet, and a dry race must end on two dry compounds. */
export function allowedCompounds(pack: RacePack, lap: number, used: Compound[]): Compound[] {
  const wet = wetShare(pack, lap) > 0.4 || !!pack.weather[lap - 1]?.[2] && wetShare(pack, lap) > 0.15;
  if (wet) return ["I", "W"];
  const dryUsed = new Set(used.filter((c) => DRY.includes(c)));
  const wetRace = pack.cars.some((c) => c.cmp.some((x) => x === "I" || x === "W"));
  const lastStop = pack.laps - lap <= 12 && !wetRace && dryUsed.size === 1;
  return (["S", "M", "H"] as Compound[]).filter((c) => !lastStop || !dryUsed.has(c));
}

/** BOX-1 on its own: its pit head decides when, its compound head decides what. */
export function box1Decider(model: Box1Model): Decider {
  return {
    id: "box-1", label: "BOX-1 (our decision model)", kind: "decision-model",
    call(pack, lap, ci, m, virt, snap) {
      const r = features(pack, lap, ci, m, virt, snap);
      if (!r) return { box: false, compound: "M", p: 0 };
      const a = box1(model, FEATURES, r.x, allowedCompounds(pack, lap, r.me.used));
      // the same legality guard every strategist gets: a dry race needs two dry compounds
      const dryUsed = new Set(r.me.used.filter((c) => DRY.includes(c)));
      const wetRace = pack.cars.some((c) => c.cmp.some((x) => x === "I" || x === "W"));
      const mustStop = !wetRace && dryUsed.size < 2 && pack.laps - lap <= 3;
      return { box: a.box || !!r.engine.weather || mustStop, compound: a.best, p: a.pBox, engine: r.engine };
    },
  };
}

/** BOX-1 v2 reads the whole grid at once, so one answer per lap serves every car on it. */
export function box2Decider(model: Box2Model): Decider {
  const seen = new WeakMap<RacePack, Map<number, Box2Answer>>();
  return {
    id: "box-2", label: "BOX-1 v2", kind: "decision-model",
    call(pack, lap, ci, m, virt) {
      let a: Box2Answer | undefined;
      if (virt) a = box2(model, pack, lap, m, { virt });
      else { let r = seen.get(pack); if (!r) seen.set(pack, (r = new Map())); a = r.get(lap); if (!a) r.set(lap, (a = box2(model, pack, lap, m))); }
      const c = a.cars.find((v) => v.ci === ci);
      return c ? { box: c.box, compound: c.bestTyre, p: c.pit } : { box: false, compound: "M", p: 0 };
    },
  };
}

/**
 * What the game and the replay use: the learned model decides *when* (it best
 * matches real pit walls), the engine can still trigger a stop it is confident
 * about, and a legality guard makes sure a dry race always gets two compounds.
 */
export function hybridDecider(model: GbmModel, engineBoost = 0.5, tyres?: Box1Model | null): Decider {
  return {
    id: tyres ? "hybrid-box1" : "hybrid", label: tyres ? "Hybrid + BOX-1 tyre choice" : "Hybrid (learned timing + engine)", kind: "ml",
    call(pack, lap, ci, m, virt, snap) {
      const r = features(pack, lap, ci, m, virt, snap);
      if (!r) return { box: false, compound: "M", p: 0 };
      const p = predict(model, project(model, FEATURES, r.x));
      const e = r.engine;
      const dryUsed = new Set(r.me.used.filter((c) => DRY.includes(c)));
      const wetRace = pack.cars.some((c) => c.cmp.some((x) => x === "I" || x === "W"));
      const mustStop = !wetRace && dryUsed.size < 2 && pack.laps - lap <= 3;
      // error analysis on 2026: the learned model missed 16/16 weather crossovers (too rare in training);
      // the engine's explicit slick/inter crossover rule caught them all, so it overrides here
      const box = p >= model.threshold || (e.call === "BOX" && p >= model.threshold * engineBoost) || !!e.weather || mustStop;
      let compound = e.compound;
      // BOX-1's compound head learned from what teams actually fit; the simulator only knows lap time
      if (tyres && box) compound = box1(tyres, FEATURES, r.x, allowedCompounds(pack, lap, r.me.used)).best;
      if (mustStop && dryUsed.has(compound)) compound = (["M", "H", "S"] as Compound[]).find((c) => !dryUsed.has(c)) ?? "M";
      return { box, compound, p, engine: e };
    },
  };
}
