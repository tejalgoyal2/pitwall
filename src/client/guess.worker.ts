// Plays races out in the background, so the page never stutters: a few hundred
// runs of the simulator take up to half a second.
import type { RacePack } from "../shared/types";
import type { Box2Model } from "../shared/box2";
import { duel, type Option, type RaceParams, whatIf } from "../shared/race";
import { liveTyreModel } from "../shared/tyre";

export interface Ask { id: number; race: number; lap: number; ci: number; /** the car just ahead, if it's close enough to fight */ rival: number | null }
export interface Guess { id: number; options: Option[]; /** chance of coming out in front of that rival by stopping first, and by stopping later */ duel: { first: number; last: number } | null }

const get = <T,>(u: string) => fetch(u).then((r) => { if (!r.ok) throw new Error(u); return r.json() as Promise<T>; }), packs = new Map<number, Promise<RacePack>>();
let brain: Promise<[Box2Model, RaceParams]> | null = null;
onmessage = async (e: MessageEvent<Ask>) => {
  const { id, race, lap, ci, rival } = e.data;
  try {
    let p = packs.get(race); if (!p) packs.set(race, (p = get<RacePack>(`/data/races/${race}.json`)));
    const [pack, [m, P]] = await Promise.all([p, (brain ??= Promise.all([get<Box2Model>("/data/model/box2.json"), get<RaceParams>("/data/model/race.json")]))]), t = liveTyreModel(pack, lap), last = Math.min(pack.laps - 2, lap + 4);
    const w = whatIf(m, P, pack, lap, t, ci, { waits: [0, 3, 6, 9], runs: 300 }), vs = (mine: number, theirs: number) => duel(m, P, pack, lap, t, ci, rival!, { mine, theirs }), a = rival == null || last <= lap + 1 ? null : vs(lap + 1, last), b = a == null ? null : vs(last, lap + 1);
    postMessage({ id, options: w?.options ?? [], duel: a != null && b != null ? { first: a, last: b } : null } satisfies Guess);
  } catch { postMessage({ id, options: [], duel: null } satisfies Guess); }
};
