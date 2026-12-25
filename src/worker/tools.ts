// Race-engineering tools. The same definitions back the AI engineer's tool
// calls and the public MCP server, so anything the agent can do, an outside
// MCP client can do too.
import type { Compound, RaceIndexEntry, RacePack } from "../shared/types";
import { COMPOUND_NAME } from "../shared/types";
import { liveTyreModel, lapCost, stintCost } from "../shared/tyre";
import { snapshot, statusAt, type VirtualCar } from "../shared/state";
import { decide } from "../shared/strategy";
import { box2, type Box2Model, why } from "../shared/box2";
import { simulate, virtualAt, type Strategy } from "../shared/sim";
import type { ToolDef } from "./llm";

export interface DataEnv { ASSETS: Fetcher }

const packCache = new Map<number, Promise<RacePack>>();
let indexCache: Promise<RaceIndexEntry[]> | null = null;

async function asset<T>(env: DataEnv, path: string): Promise<T> {
  const r = await env.ASSETS.fetch(new Request(`https://assets.local${path}`));
  if (!r.ok) throw new Error(`asset ${path}: ${r.status}`);
  return r.json() as Promise<T>;
}
export function loadIndex(env: DataEnv) { return (indexCache ??= asset<RaceIndexEntry[]>(env, "/data/index.json")); }
export function loadPack(env: DataEnv, id: number) {
  let p = packCache.get(id);
  if (!p) { p = asset<RacePack>(env, `/data/races/${id}.json`); packCache.set(id, p); p.catch(() => packCache.delete(id)); }
  return p;
}
let box2Cache: Promise<Box2Model | null> | null = null;
export function loadBox2(env: DataEnv) { return (box2Cache ??= asset<Box2Model>(env, "/data/model/box2.json").catch(() => { box2Cache = null; return null; })); }

/**
 * BOX-1 answers in the same shape as a decision-only model: one typed
 * multiple-choice answer per question, each with its probabilities.
 */
export async function box1Answer(env: DataEnv, a: { race_id: number; lap: number; driver: string; stops?: { lap: number; compound: Compound }[] }) {
  const pack = await loadPack(env, a.race_id), ci = carIndex(pack, a.driver), lap = Math.max(1, Math.min(Math.floor(a.lap), pack.laps - 1)), model = await loadBox2(env);
  if (!model) return null;
  const r = box2(model, pack, lap, liveTyreModel(pack, lap), { virt: virtFor(pack, ci, lap, a.stops) }), me = r.cars.find((c) => c.ci === ci);
  if (!me) return null;
  const because = why(model, r.grid, ci)!;
  return {
    model: `${model.name}@${model.version}`, lap, driver: pack.cars[ci].code,
    answers: {
      pit_call: { choice: me.box ? "box" : "stay", probabilities: { box: r3(me.pit), stay: r3(1 - me.pit) }, threshold: model.threshold, ...(me.rule ? { rule: me.rule } : {}) },
      compound: { choice: TYRE[me.bestTyre], probabilities: Object.fromEntries(Object.entries(me.tyre).map(([k, v]) => [TYRE[k], r3(v)])) },
      forecast: { next_stop: me.forecast.map((p, k) => ({ in_lap: lap + 1 + k, probability: r3(p) })).filter((v) => v.in_lap < pack.laps), no_stop_in_these_laps: r3(me.later), likely_window: { from: me.window.from, to: Math.min(me.window.to, pack.laps - 1), probability: r3(me.window.chance) } },
      finish: { win: r3(me.win), podium: r3(me.podium), expected_position: r1(me.finish) },
    },
    why: { typical_car: r3(because.typical), reasons: because.reasons.slice(0, 5).map((v) => ({ reason: v.label, multiplies_odds_by: Math.round(v.times * 100) / 100 })) },
    watching: me.watching.finish.map((w) => ({ driver: w.code, share: r3(w.weight) })),
  };
}
const TYRE: Record<string, string> = { S: "soft", M: "medium", H: "hard", I: "inter", W: "wet" };

export function carIndex(pack: RacePack, driver: string | number): number {
  const s = String(driver).toUpperCase();
  const i = pack.cars.findIndex((c) => c.code === s || String(c.n) === s || c.name.toUpperCase().includes(s));
  if (i < 0) throw new Error(`unknown driver ${driver}`);
  return i;
}

function virtFor(pack: RacePack, ci: number, lap: number, stops?: { lap: number; compound: Compound }[]): VirtualCar | null {
  if (!stops) return null;
  return virtualAt(pack, ci, { stops: stops.map((s) => ({ lap: s.lap, cmp: s.compound })) }, lap);
}

const r1 = (x: number) => Math.round(x * 10) / 10;
const r3 = (x: number) => Math.round(x * 1000) / 1000;

// ---------------------------------------------------------------------------
type Args = Record<string, any>;
interface ToolImpl { def: ToolDef["function"]; run(env: DataEnv, a: Args): Promise<unknown>; live: boolean }

const raceArgs = {
  race_id: { type: "integer", description: "OpenF1 session key of the race, e.g. 11234" },
  lap: { type: "integer", description: "Laps completed by the leader (decision is for the next lap)" },
};
const driverArg = { driver: { type: "string", description: "Driver three-letter code (e.g. NOR) or car number" } };
const stopsArg = {
  stops: {
    type: "array", description: "Pit stops so far for a diverged (player/AI) strategy. lap = in-lap.",
    items: { type: "object", properties: { lap: { type: "integer" }, compound: { type: "string", enum: ["S", "M", "H", "I", "W"] } }, required: ["lap", "compound"] },
  },
};

export const TOOLS: Record<string, ToolImpl> = {
  list_races: {
    live: false,
    def: { name: "list_races", description: "List races with replayable timing data (2023 onwards).", parameters: { type: "object", properties: { year: { type: "integer" } } } },
    async run(env, a) {
      const idx = await loadIndex(env);
      return idx.filter((r) => !a.year || r.year === a.year).map((r) => ({ race_id: r.id, year: r.year, round: r.round, name: r.name, laps: r.laps, winner: r.winner?.code, safety_cars: r.sc, wet: r.wet }));
    },
  },
  get_race_state: {
    live: true,
    def: {
      name: "get_race_state", description: "Timing tower at the line after `lap`: positions, gaps, intervals, tyres, stops, track status and weather. With `driver`, returns the cars around them.",
      parameters: { type: "object", properties: { ...raceArgs, ...driverArg, ...stopsArg }, required: ["race_id", "lap"] },
    },
    async run(env, a) {
      const pack = await loadPack(env, a.race_id);
      const ci = a.driver ? carIndex(pack, a.driver) : -1;
      const snap = snapshot(pack, a.lap, ci >= 0 ? virtFor(pack, ci, a.lap, a.stops) : null);
      let rows = snap;
      if (ci >= 0) { const i = snap.findIndex((c) => c.ci === ci); rows = snap.slice(Math.max(0, i - 3), i + 4); }
      else rows = snap.slice(0, 10);
      const w = pack.weather[a.lap - 1];
      return {
        race: pack.name, year: pack.year, lap: a.lap, total_laps: pack.laps, track_status: statusName(statusAt(pack, a.lap)),
        weather: w ? { air_c: w[0], track_c: w[1], rain: !!w[2] } : null, pit_loss_s: pack.pitLoss, pit_loss_under_sc_s: pack.pitLossSC,
        cars: rows.map((c) => ({
          pos: c.pos, driver: c.code, team: c.team, gap_to_leader_s: r1(c.gapLead), interval_s: r1(c.interval),
          tyre: COMPOUND_NAME[c.cmp], tyre_age: c.age, stops: c.stops, last_lap_s: c.lastLap, retired: c.retired,
          ...(c.ci === ci ? { you: true } : {}),
        })),
      };
    },
  },
  get_tyre_model: {
    live: true,
    def: {
      name: "get_tyre_model", description: "Live tyre degradation model estimated from laps completed so far (no future data): per-compound pace offset and time lost per lap at different ages.",
      parameters: { type: "object", properties: raceArgs, required: ["race_id", "lap"] },
    },
    async run(env, a) {
      const pack = await loadPack(env, a.race_id);
      const m = liveTyreModel(pack, a.lap);
      const out: Record<string, unknown> = {};
      for (const c of ["S", "M", "H", "I"] as Compound[]) {
        const k = m.compounds[c];
        if (!k) continue;
        out[COMPOUND_NAME[c]] = { pace_offset_s: k.off, deg_s_per_lap_at_age_10: r3(lapCost(m, c, 11) - lapCost(m, c, 10)), loss_vs_new_at_age_15_s: r1(lapCost(m, c, 15) - lapCost(m, c, 1)), loss_vs_new_at_age_25_s: r1(lapCost(m, c, 25) - lapCost(m, c, 1)), laps_observed: k.n ?? 0 };
      }
      return { lap: a.lap, compounds: out, prior_source: (pack.prior as any).source ?? "prior" };
    },
  },
  run_strategy_engine: {
    live: true,
    def: {
      name: "run_strategy_engine", description: "Deterministic race simulator: best remaining plan if the driver boxes at the end of the next lap vs. the best plan staying out, plus undercut / cover / rejoin-traffic analysis.",
      parameters: { type: "object", properties: { ...raceArgs, ...driverArg, ...stopsArg }, required: ["race_id", "lap", "driver"] },
    },
    async run(env, a) {
      const pack = await loadPack(env, a.race_id);
      const ci = carIndex(pack, a.driver);
      const d = decide(pack, a.lap, ci, liveTyreModel(pack, a.lap), virtFor(pack, ci, a.lap, a.stops));
      return {
        recommendation: d.call, compound: COMPOUND_NAME[d.compound], score_s: r1(d.score), race_time_delta_s: r1(d.raceTimeDelta),
        box_now_plan: d.boxNow?.stops.map((s) => ({ in_lap: s.lap, compound: COMPOUND_NAME[s.cmp] })),
        stay_out_plan: d.stayOut?.stops.map((s) => ({ in_lap: s.lap, compound: COMPOUND_NAME[s.cmp] })),
        undercut: d.undercut, cover: d.cover, rejoin: d.rejoin, weather: d.weather, reasons: d.reasons,
      };
    },
  },
  pit_model_probability: {
    live: true,
    def: {
      name: "pit_model_probability", description: "BOX-1's probability that a team boxes this driver at the end of the next lap, and the threshold it calls a stop at. Learned from 2023–2025 races. For the whole answer use box1_decide.",
      parameters: { type: "object", properties: { ...raceArgs, ...driverArg, ...stopsArg }, required: ["race_id", "lap", "driver"] },
    },
    async run(env, a) {
      const r = await box1Answer(env, a as any), model = await loadBox2(env);
      if (!r || !model) return { probability: null, note: "model unavailable" };
      const p = r.answers.pit_call;
      return { probability: p.probabilities.box, threshold: p.threshold, says: p.choice === "box" ? "BOX" : "STAY", trained_on: model.trained_on };
    },
  },
  box1_decide: {
    live: true,
    def: {
      name: "box1_decide", description: "BOX-1, Pit Wall's own decision-only model (small networks trained on 2023–2025 that read the whole grid): probability of boxing at the end of the next lap, a forecast of the next stop lap by lap, which compound a team would fit, win/podium odds and expected position, and the reasons. Fast instinct, not a simulation.",
      parameters: { type: "object", properties: { ...raceArgs, ...driverArg, ...stopsArg }, required: ["race_id", "lap", "driver"] },
    },
    async run(env, a) { return (await box1Answer(env, a as any)) ?? { note: "car not running or model unavailable" }; },
  },
  project_strategy: {
    live: true,
    def: {
      name: "project_strategy", description: "Project the remaining race time (tyre + pit cost, seconds) of a proposed future plan using only the live tyre model, relative to the engine's best plan.",
      parameters: {
        type: "object", properties: {
          ...raceArgs, ...driverArg, ...stopsArg,
          plan: { type: "array", description: "Future stops: in-lap and compound", items: { type: "object", properties: { lap: { type: "integer" }, compound: { type: "string", enum: ["S", "M", "H", "I", "W"] } }, required: ["lap", "compound"] } },
        }, required: ["race_id", "lap", "driver", "plan"],
      },
    },
    async run(env, a) {
      const pack = await loadPack(env, a.race_id);
      const ci = carIndex(pack, a.driver);
      const m = liveTyreModel(pack, a.lap);
      const v = virtFor(pack, ci, a.lap, a.stops);
      const me = snapshot(pack, a.lap, v).find((c) => c.ci === ci)!;
      const plan = [...(a.plan as { lap: number; compound: Compound }[])].sort((x, y) => x.lap - y.lap).filter((s) => s.lap > a.lap && s.lap < pack.laps);
      let t = 0, c: Compound = me.cmp, age = me.age, from = a.lap + 1;
      for (const s of plan) { t += stintCost(m, c, age + 1, s.lap - from + 1) + pack.pitLoss; c = s.compound; age = 0; from = s.lap + 1; }
      t += stintCost(m, c, age + 1, pack.laps - from + 1);
      const d = decide(pack, a.lap, ci, m, v);
      const best = Math.min(d.boxNow?.time ?? Infinity, d.stayOut?.time ?? Infinity);
      return { plan_cost_s: r1(t), engine_best_s: r1(best), slower_than_best_by_s: r1(t - best) };
    },
  },
  race_control: {
    live: true,
    def: { name: "race_control", description: "Race control messages (flags, safety car, penalties) up to `lap`.", parameters: { type: "object", properties: { ...raceArgs, last: { type: "integer", description: "How many recent messages (default 8)" } }, required: ["race_id", "lap"] } },
    async run(env, a) {
      const pack = await loadPack(env, a.race_id);
      const t = pack.lead[Math.min(a.lap, pack.lead.length - 1)];
      return pack.rc.filter((m) => m.t <= t).slice(-(a.last ?? 8)).map((m) => ({ lap: m.lap, message: m.msg }));
    },
  },
  evaluate_strategy_hindsight: {
    live: false,
    def: {
      name: "evaluate_strategy_hindsight", description: "POST-RACE ONLY. Score a complete strategy for a driver against what really happened using the hindsight tyre model: estimated finishing time delta and position.",
      parameters: { type: "object", properties: { race_id: raceArgs.race_id, ...driverArg, stops: stopsArg.stops }, required: ["race_id", "driver", "stops"] },
    },
    async run(env, a) {
      const pack = await loadPack(env, a.race_id);
      const ci = carIndex(pack, a.driver);
      const strat: Strategy = { stops: (a.stops as any[]).map((s) => ({ lap: s.lap, cmp: s.compound })) };
      const r = simulate(pack, ci, strat);
      return { delta_vs_real_s: r1(r.delta), estimated_finish: r.finishPos, real_finish: r.realPos, legal: r.legal, note: r.note };
    },
  },
};

function statusName(s: string) { return s === "S" ? "SAFETY CAR" : s === "V" ? "VIRTUAL SAFETY CAR" : s === "R" ? "RED FLAG" : "GREEN"; }

export function toolDefs(liveOnly = false): ToolDef[] {
  return Object.values(TOOLS).filter((t) => !liveOnly || t.live).map((t) => ({ type: "function", function: t.def }));
}

export async function runTool(env: DataEnv, name: string, args: Args) {
  const t = TOOLS[name];
  if (!t) throw new Error(`unknown tool ${name}`);
  return t.run(env, args);
}
