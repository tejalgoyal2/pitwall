import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Compound, RaceIndexEntry, RacePack } from "../shared/types";
import { box2, type Box2Answer, type Box2Car, type Box2Model } from "../shared/box2";
import type { RaceParams } from "../shared/race";
import { virtualAt, type Strategy } from "../shared/sim";
import { liveTyreModel } from "../shared/tyre";
import { snapshot, lastLapOf, type VirtualCar } from "../shared/state";

// ---------------------------------------------------------------- data
const cache = new Map<string, Promise<any>>();
export function getJSON<T>(url: string): Promise<T> {
  let p = cache.get(url);
  if (!p) { p = fetch(url).then((r) => { if (!r.ok) throw new Error(`${url} ${r.status}`); return r.json(); }); cache.set(url, p); p.catch(() => cache.delete(url)); }
  return p;
}
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): { data: T | null; error: unknown } {
  const [s, set] = useState<{ data: T | null; error: unknown }>({ data: null, error: null });
  useEffect(() => {
    let live = true;
    set({ data: null, error: null });
    fn().then((data) => live && set({ data, error: null }), (error) => live && set({ data: null, error }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return s;
}
export const loadIndex = () => getJSON<RaceIndexEntry[]>("/data/index.json");
export const loadPack = (id: number) => getJSON<RacePack>(`/data/races/${id}.json`);
/** BOX-1: its three networks, and the race simulator it uses for "what if". */
export type Brain = Box2Model & { race: RaceParams };
let brain: Promise<Brain> | null = null;
export const loadModel = () => (brain ??= Promise.all([getJSON<Box2Model>("/data/model/box2.json"), getJSON<RaceParams>("/data/model/race.json")]).then(([m, race]) => ({ ...m, race })).catch((e) => { brain = null; throw e; }));
export const loadEval = () => getJSON<any>("/data/eval.json").catch(() => null);

// ---------------------------------------------------------------- router
const listeners = new Set<() => void>();
export function navigate(to: string) {
  if (to === location.pathname + location.search) return;
  history.pushState(null, "", to);
  listeners.forEach((l) => l());
  const id = to.split("#")[1];
  requestAnimationFrame(() => (id ? document.getElementById(id)?.scrollIntoView() : window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior })));
}
window.addEventListener("popstate", () => listeners.forEach((l) => l()));
export function useLocation() {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => location.pathname + location.search);
}
export function Link(props: React.AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  const { to, ...rest } = props;
  return <a {...rest} href={to} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.button) return; e.preventDefault(); navigate(to); props.onClick?.(e); }} />;
}

// ---------------------------------------------------------------- formatting
export const fmtGap = (s: number | null | undefined) => (s == null ? "" : `${s < 0 ? "−" : "+"}${Math.abs(s).toFixed(1)}`);
export const fmtLap = (s: number | null | undefined) => {
  if (s == null) return "—";
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(3).padStart(6, "0")}`;
};
export const fmtDelta = (s: number) => (Math.abs(s) < 0.05 ? "0.0 s" : `${s < 0 ? "−" : "+"}${Math.abs(s).toFixed(1)} s`);
export const fmtClock = (s: number) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = Math.floor(s % 60);
  return `${h ? `${h}:` : ""}${String(m).padStart(h ? 2 : 1, "0")}:${String(x).padStart(2, "0")}`;
};
const PLACE: Record<string, string> = { Australian: "Australia", Austrian: "Austria", Belgian: "Belgium", British: "Britain", Canadian: "Canada", Chinese: "China", Dutch: "Netherlands", "Emilia Romagna": "Imola", Hungarian: "Hungary", Italian: "Italy", Japanese: "Japan", "Saudi Arabian": "Saudi Arabia", Spanish: "Spain", "United States": "United States" };
/** "Italian Grand Prix" → "Italy": where it is, which is what people call a race. */
export const shortName = (n: string) => { const s = n.replace(" Grand Prix", ""); return PLACE[s] ?? s; };
export const ordinal = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
export const secs = (n: number) => `${Math.abs(n).toFixed(1)} seconds`;
export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

// ---------------------------------------------------------------- clock
/**
 * Replay clock in *lap units* — progress p ∈ [0, laps]. Race time is the leader's
 * crossing times interpolated at p, so every lap takes the same wall time
 * (safety-car laps don't drag, red-flag suspensions vanish).
 */
export function raceTimeAt(pack: RacePack, p: number): number {
  const lead = pack.lead;
  const k = Math.max(0, Math.min(pack.laps - 1, Math.floor(p)));
  const f = Math.max(0, Math.min(1, p - k));
  return lead[k] + (lead[k + 1] - lead[k]) * f;
}

export interface Clock { p: number; now: () => number; playing: boolean; setPlaying: (v: boolean) => void; seek: (v: number) => void }
/**
 * `now()` is exact every frame and is what the 3D map reads. `p` is React state
 * and only moves about ten times a second, so the page never re-renders at 60 Hz.
 * `onLap` runs once per completed lap; returning true stops the clock on the line.
 */
export function useClock(opts: { laps: number; msPerLap: number; startAt?: number | null; autoplay?: boolean; startP?: number; onLap?: (lap: number) => boolean | void }): Clock {
  const [p, setP] = useState(opts.startP ?? 0);
  const [playing, setPlaying] = useState(!!opts.autoplay);
  const pref = useRef(p), o = useRef(opts); o.current = opts;
  const rate = useRef(opts.msPerLap);
  useEffect(() => {
    let raf = 0, last = performance.now(), shown = 0;
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(t - last, 250), { laps, msPerLap, startAt, onLap } = o.current; last = t;
      rate.current = msPerLap * Math.exp(Math.log(rate.current / msPerLap) * Math.exp(-dt / 220)); // glide between speeds instead of jumping
      const from = pref.current;
      let to = startAt != null ? Math.max(0, Math.min(laps, (Date.now() - startAt) / msPerLap)) : playing ? Math.min(laps, from + dt / rate.current) : from;
      if (to === from) return;
      let held = false;
      for (let l = Math.floor(from) + 1; l <= Math.floor(to); l++) if (onLap?.(l) && startAt == null) { to = l; held = true; break; }
      pref.current = to;
      if (held || to >= laps) { setPlaying(false); setP(to); return; }
      if (t - shown > 95 || Math.floor(from) !== Math.floor(to)) { shown = t; setP(to); }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
  const seek = useCallback((v: number) => { pref.current = Math.max(0, Math.min(o.current.laps, v)); setP(pref.current); }, []);
  const now = useCallback(() => pref.current, []);
  return { p, now, playing, setPlaying, seek };
}

// ---------------------------------------------------------------- live tower
export interface TowerRow {
  key: string; ci: number; code: string; team: string; color: string; pos: number; gap: number; interval: number;
  cmp: Compound; age: number; stops: number; lapsDone: number; inPit: boolean; out: boolean; ghost?: "you" | "ai" | "real" | "friend";
  label?: string; gcolor?: string; gtext?: string; lastLap: number | null; x: number;
}

/** Tower at race time t: every car at its own last line crossing, plus optional ghost rows. */
export function towerAt(pack: RacePack, t: number, ghosts: { key: string; ghost: "you" | "ai" | "friend"; label: string; virt: VirtualCar; color?: string; text?: string }[] = []): TowerRow[] {
  const rows: TowerRow[] = [];
  const add = (ci: number, virt: VirtualCar | null, key: string, ghost?: "you" | "ai" | "friend", label?: string, gcolor?: string, gtext?: string) => {
    const car = pack.cars[ci];
    let done = 0;
    const lag = virt?.delta ?? 0; // an imagined car crosses the line on its own time, not the real car's
    while (done < car.x.length && car.x[done] != null && (car.x[done] as number) + lag <= t) done++;
    const last = lastLapOf(pack, ci);
    const out = done >= last && last < pack.laps && (car.result.dnf || (car.result.laps ?? 0) < pack.laps - 3) && t > (car.x[last - 1] ?? 0) + 30;
    if (done === 0) {
      rows.push({ key, ci, code: car.code, team: car.team, color: car.color, pos: 0, gap: 0, interval: 0, cmp: (car.cmp.find(Boolean) ?? "U") as Compound, age: car.age.find((a) => a != null) ?? 0, stops: 0, lapsDone: 0, inPit: false, out: last === 0, ghost, label, gcolor, gtext, lastLap: null, x: -(100 - (car.grid ?? 30)) });
      return;
    }
    const s = snapshot(pack, done, virt).find((c) => c.ci === ci)!;
    const inPit = virt ? virt.stops.some((st) => st.lap === done) : car.pit[done - 1] === 1 || car.pit[done - 1] === 2;
    rows.push({ key, ci, code: car.code, team: car.team, color: car.color, pos: 0, gap: 0, interval: 0, cmp: s.cmp, age: s.age, stops: s.stops, lapsDone: done, inPit: inPit && t - (car.x[done - 1] as number) - lag < 25, out, ghost, label, gcolor, gtext, lastLap: s.lastLap, x: s.x });
  };
  pack.cars.forEach((_, ci) => add(ci, null, `c${ci}`));
  for (const g of ghosts) add(g.virt.ci, g.virt, g.key, g.ghost, g.label, g.color, g.text);
  const running = rows.filter((r) => !r.out).sort((a, b) => b.lapsDone - a.lapsDone || a.x - b.x);
  const outs = rows.filter((r) => r.out).sort((a, b) => b.lapsDone - a.lapsDone);
  const all = [...running, ...outs];
  const leader = running.find((r) => !r.ghost) ?? running[0];
  let pos = 0;
  all.forEach((r, i) => {
    if (!r.ghost) pos++;
    r.pos = r.ghost ? pos + 0.5 : pos;
    if (!leader || r.lapsDone === 0) return;
    const lx = pack.cars[leader.ci].x[r.lapsDone - 1];
    r.gap = lx != null ? r.x - lx : 0;
    const prev = all[i - 1];
    r.interval = prev && prev.lapsDone === r.lapsDone ? r.x - prev.x : 0;
  });
  return all;
}

// ---------------------------------------------------------------- BOX-1, running in the browser
export interface AiCall { lap: number; p: number; box: boolean; compound: Compound; /** everything else it thinks about this car */ car: Box2Car }

const answers = new WeakMap<RacePack, Map<number, Box2Answer>>();
/** What BOX-1 thinks of the whole grid once `lap` is complete. Each lap of a race is worked out once and kept. */
export function think(pack: RacePack, model: Brain, lap: number, virt?: VirtualCar | null): Box2Answer {
  if (virt) return box2(model, pack, lap, liveTyreModel(pack, lap), { virt });
  let m = answers.get(pack); if (!m) answers.set(pack, (m = new Map())); let a = m.get(lap); if (!a) m.set(lap, (a = box2(model, pack, lap, liveTyreModel(pack, lap)))); return a;
}
/** BOX-1's call for one car once `lap` is complete: pit at the end of the next lap or not, and on which tyre. */
export function aiCall(pack: RacePack, model: Brain, lap: number, ci: number, virt?: VirtualCar | null): AiCall | null {
  if (lap < 1 || lap >= pack.laps - 1) return null;
  const car = think(pack, model, lap, virt).cars.find((c) => c.ci === ci); return car ? { lap, p: car.pit, box: car.box, compound: car.bestTyre, car } : null;
}
/** BOX-1's whole race for a car, decided lap by lap with nothing from the future. */
export function aiRace(pack: RacePack, model: Brain, ci: number, from: Strategy["stops"] = [], startLap = 1, upTo = pack.laps - 2): Strategy["stops"] {
  const s: Strategy = { stops: [...from] };
  for (let L = startLap; L <= upTo; L++) { const c = aiCall(pack, model, L, ci, virtualAt(pack, ci, s, L)); if (c?.box && L + 1 - (s.stops[s.stops.length - 1]?.lap ?? 0) >= 4) s.stops.push({ lap: L + 1, cmp: c.compound }); }
  return s.stops;
}
/** Pit probability for every running car at a lap (the bars in the tower). */
export function useFieldProbabilities(pack: RacePack | null, model: Brain | null, lap: number) {
  return useMemo(() => new Map<number, number>(!pack || !model || lap < 1 || lap >= pack.laps - 1 ? [] : think(pack, model, lap).cars.map((c) => [c.ci, c.pit])), [pack, model, lap]);
}

/** POST and read a server-sent event stream (fetch, so it can carry a body). */
export async function streamPost(url: string, body: unknown, onEvent: (event: string, data: any) => void, signal?: AbortSignal) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal });
  if (!r.ok || !r.body) throw new Error(`${url} ${r.status}`);
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
      const ev = /^event: (.*)$/m.exec(chunk)?.[1] ?? "message";
      const data = /^data: (.*)$/m.exec(chunk)?.[1];
      if (data) { try { onEvent(ev, JSON.parse(data)); } catch { /* ignore a bad frame */ } }
    }
  }
}

export interface AgentStep { kind: "tool" | "model"; name: string; ms: number; summary?: string }

export function useKey(handler: (e: KeyboardEvent) => void) {
  const h = useRef(handler); h.current = handler;
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName) || e.metaKey || e.ctrlKey || e.altKey) return; h.current(e); };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, []);
}

export const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export function useMedia(q: string) {
  const [m, set] = useState(() => matchMedia(q).matches);
  useEffect(() => { const mm = matchMedia(q); const f = () => set(mm.matches); mm.addEventListener("change", f); return () => mm.removeEventListener("change", f); }, [q]);
  return m;
}
