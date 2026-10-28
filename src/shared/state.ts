// Race state at the line: who is where after `lap` laps, gaps, tyres.
import type { Compound, RacePack, TrackStatus } from "./types";

export interface CarState {
  ci: number; n: number; code: string; team: string; color: string;
  pos: number; lapsDone: number; x: number; gapLead: number; interval: number;
  cmp: Compound; age: number; stint: number; stops: number; used: Compound[];
  lastLap: number | null; bestLap: number | null; retired: boolean; pittedThisLap: boolean;
}

/**
 * A strategy that diverges from what really happened (the player's or the AI's).
 * `delta` is the cumulative time difference vs the real car so far.
 */
export interface VirtualCar {
  ci: number;
  stops: { lap: number; cmp: Compound }[];
  cmp: Compound; age: number; used: Compound[]; delta: number;
}

export function statusAt(pack: RacePack, lap: number): TrackStatus {
  return (pack.status[Math.max(0, Math.min(pack.laps, lap) - 1)] ?? "G") as TrackStatus;
}

export function lastLapOf(pack: RacePack, ci: number): number {
  const x = pack.cars[ci].x;
  for (let i = x.length - 1; i >= 0; i--) if (x[i] != null) return i + 1;
  return 0;
}

/** Snapshot after the leader completes `lap`. Retired cars are kept at the back. */
export function snapshot(pack: RacePack, lap: number, virt?: VirtualCar | null): CarState[] {
  const out: CarState[] = [];
  pack.cars.forEach((car, ci) => {
    const last = lastLapOf(pack, ci);
    const L = Math.min(lap, last);
    if (L <= 0) {
      out.push({
        ci, n: car.n, code: car.code, team: car.team, color: car.color, pos: car.grid ?? 99, lapsDone: 0, x: 0,
        gapLead: 0, interval: 0, cmp: (car.cmp.find((c) => c) ?? "U") as Compound, age: car.age.find((a) => a != null) ?? 0,
        stint: 1, stops: 0, used: [], lastLap: null, bestLap: null, retired: last === 0, pittedThisLap: false,
      });
      return;
    }
    let x = car.x[L - 1] as number;
    let cmp = (car.cmp[L - 1] ?? "U") as Compound;
    let age = car.age[L - 1] ?? 0;
    let stops = 0;
    const used = new Set<Compound>();
    let best: number | null = null;
    for (let i = 0; i < L; i++) {
      if ((car.pit[i] === 1 || car.pit[i] === 2) && i < L - 1) stops++;
      const c = car.cmp[i];
      if (c && c !== "U") used.add(c);
      const lt = car.lt[i];
      if (lt != null && i > 0 && pack.status[i] === "G" && !car.pit[i] && !car.pit[i - 1]) best = best == null ? lt : Math.min(best, lt);
    }
    let pitted = car.pit[L - 1] === 1 || car.pit[L - 1] === 2;
    if (pitted && car.cmp[L]) { cmp = car.cmp[L] as Compound; age = Math.max(0, (car.age[L] ?? 1) - 1); if (cmp !== "U") used.add(cmp); }
    if (virt && virt.ci === ci) {
      x += virt.delta;
      cmp = virt.cmp; age = virt.age;
      stops = virt.stops.filter((s) => s.lap < L).length;
      used.clear(); virt.used.forEach((c) => used.add(c));
      pitted = virt.stops.some((s) => s.lap === L);
    }
    out.push({
      ci, n: car.n, code: car.code, team: car.team, color: car.color, pos: 0, lapsDone: L, x, gapLead: 0, interval: 0,
      cmp, age, stint: stops + 1, stops, used: [...used], lastLap: car.lt[L - 1], bestLap: best,
      retired: L < lap && last < pack.laps && (car.result.dnf || car.result.laps == null || car.result.laps < lap), pittedThisLap: pitted,
    });
  });
  // order: more laps first, then earlier crossing time
  const running = out.filter((c) => c.lapsDone > 0).sort((a, b) => b.lapsDone - a.lapsDone || a.x - b.x);
  const notStarted = out.filter((c) => c.lapsDone === 0).sort((a, b) => a.pos - b.pos);
  const ordered = [...running, ...notStarted];
  const leader = ordered[0];
  ordered.forEach((c, i) => {
    c.pos = i + 1;
    if (!leader || c.lapsDone === 0) return;
    // gap at the same lap the car last completed (handles lapped cars by lap count)
    const lx = pack.cars[leader.ci].x[c.lapsDone - 1];
    c.gapLead = lx != null ? c.x - (lx + (virt && virt.ci === leader.ci ? virt.delta : 0)) : 0;
    const prev = ordered[i - 1];
    c.interval = prev ? (prev.lapsDone === c.lapsDone ? c.x - prev.x : c.gapLead - prev.gapLead) : 0;
  });
  return ordered;
}

/** Fraction (0..1) of its current lap a car has covered at race time t, plus laps done. */
export function progressAt(pack: RacePack, ci: number, t: number): { lap: number; frac: number; done: boolean } {
  const x = pack.cars[ci].x;
  let prev = 0;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i];
    if (xi == null) return { lap: i, frac: 0, done: true };
    if (t < xi) return { lap: i, frac: Math.max(0, Math.min(1, (t - prev) / (xi - prev))), done: false };
    prev = xi;
  }
  return { lap: x.length, frac: 0, done: true };
}

/** Leader lap number (1-based, the lap being run) at race time t. */
export function leaderLapAt(pack: RacePack, t: number): number {
  const lead = pack.lead;
  for (let i = 1; i < lead.length; i++) if (t < lead[i]) return i;
  return pack.laps;
}
