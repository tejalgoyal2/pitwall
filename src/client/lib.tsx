import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Compound, RaceIndexEntry, RacePack } from "../shared/types";
import type { GbmModel } from "../shared/gbm";
import { predict, project } from "../shared/gbm";
import { features, FEATURES } from "../shared/features";
import { hybridDecider } from "../shared/deciders";
import { liveTyreModel } from "../shared/tyre";
import { snapshot, lastLapOf, type VirtualCar } from "../shared/state";
import type { EngineDecision } from "../shared/strategy";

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
export const loadModel = () => getJSON<GbmModel>("/data/model/gbm.json").catch(() => null);
export const loadEval = () => getJSON<any>("/data/eval.json").catch(() => null);

// ---------------------------------------------------------------- router
const listeners = new Set<() => void>();
export function navigate(to: string) {
  if (to === location.pathname + location.search) return;
  history.pushState(null, "", to);
  listeners.forEach((l) => l());
  window.scrollTo({ top: 0 });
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
export const fmtGap = (s: number | null | undefined) => (s == null ? "" : s === 0 ? "LEADER" : `+${s.toFixed(1)}`);
export const fmtLap = (s: number | null | undefined) => {
  if (s == null) return "—";
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(3).padStart(6, "0")}`;
};
export const fmtDelta = (s: number) => (Math.abs(s) < 0.05 ? "±0.0s" : `${s < 0 ? "−" : "+"}${Math.abs(s).toFixed(1)}s`);
export const fmtClock = (s: number) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = Math.floor(s % 60);
  return `${h ? `${h}:` : ""}${String(m).padStart(h ? 2 : 1, "0")}:${String(x).padStart(2, "0")}`;
};
export const flagEmoji = (cc: string) => cc;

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

export function useClock(opts: { laps: number; msPerLap: number; startAt?: number | null; autoplay?: boolean; startP?: number }) {
  const [p, setP] = useState(opts.startP ?? 0);
  const [playing, setPlaying] = useState(!!opts.autoplay);
  const pref = useRef(p);
  const rate = useRef(opts.msPerLap);
  rate.current = opts.msPerLap;
  useEffect(() => {
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      const dt = now - last; last = now;
      if (opts.startAt != null) {
        pref.current = Math.max(0, Math.min(opts.laps, (Date.now() - opts.startAt) / rate.current));
        setP(pref.current);
      } else if (playing) {
        pref.current = Math.min(opts.laps, pref.current + dt / rate.current);
        setP(pref.current);
        if (pref.current >= opts.laps) setPlaying(false);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, opts.laps, opts.startAt]);
  const seek = useCallback((v: number) => { pref.current = Math.max(0, Math.min(opts.laps, v)); setP(pref.current); }, [opts.laps]);
  return { p, playing, setPlaying, seek };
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
    while (done < car.x.length && car.x[done] != null && (car.x[done] as number) <= t) done++;
    const last = lastLapOf(pack, ci);
    const out = done >= last && last < pack.laps && (car.result.dnf || (car.result.laps ?? 0) < pack.laps - 3) && t > (car.x[last - 1] ?? 0) + 30;
    if (done === 0) {
      rows.push({ key, ci, code: car.code, team: car.team, color: car.color, pos: 0, gap: 0, interval: 0, cmp: (car.cmp.find(Boolean) ?? "U") as Compound, age: car.age.find((a) => a != null) ?? 0, stops: 0, lapsDone: 0, inPit: false, out: last === 0, ghost, label, gcolor, gtext, lastLap: null, x: -(100 - (car.grid ?? 30)) });
      return;
    }
    const s = snapshot(pack, done, virt).find((c) => c.ci === ci)!;
    const inPit = virt ? virt.stops.some((st) => st.lap === done) : car.pit[done - 1] === 1 || car.pit[done - 1] === 2;
    rows.push({ key, ci, code: car.code, team: car.team, color: car.color, pos: 0, gap: 0, interval: 0, cmp: s.cmp, age: s.age, stops: s.stops, lapsDone: done, inPit: inPit && t - (car.x[done - 1] as number) < 25, out, ghost, label, gcolor, gtext, lastLap: s.lastLap, x: s.x });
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

// ---------------------------------------------------------------- AI (client side)
export interface AiCall { lap: number; p: number; box: boolean; engine: EngineDecision; ms: number }

/** The AI strategist (hybrid: learned timing + engine + legality guard) for one car after `lap`. */
const hybridCache = new WeakMap<GbmModel, ReturnType<typeof hybridDecider>>();
export function aiCall(pack: RacePack, model: GbmModel | null, lap: number, ci: number, virt?: VirtualCar | null): AiCall | null {
  if (lap < 1 || lap >= pack.laps - 1) return null;
  const t0 = performance.now();
  const m = liveTyreModel(pack, lap);
  if (!model) {
    const f = features(pack, lap, ci, m, virt);
    if (!f) return null;
    return { lap, p: f.engine.call === "BOX" ? f.engine.confidence : 1 - f.engine.confidence, box: f.engine.call === "BOX", engine: f.engine, ms: performance.now() - t0 };
  }
  let d = hybridCache.get(model);
  if (!d) { d = hybridDecider(model); hybridCache.set(model, d); }
  const c = d.call(pack, lap, ci, m, virt);
  if (!c.engine) return null;
  return { lap, p: c.p, box: c.box, engine: { ...c.engine, compound: c.compound }, ms: performance.now() - t0 };
}

/** Pit probability for every running car at a lap (for the tower heat column). */
export function useFieldProbabilities(pack: RacePack | null, model: GbmModel | null, lap: number) {
  return useMemo(() => {
    const out = new Map<number, number>();
    if (!pack || !model || lap < 1 || lap >= pack.laps - 1) return out;
    const m = liveTyreModel(pack, lap);
    const snap = snapshot(pack, lap);
    pack.cars.forEach((_, ci) => {
      const f = features(pack, lap, ci, m, null, snap);
      if (f) out.set(ci, predict(model, project(model, FEATURES, f.x)));
    });
    return out;
  }, [pack, model, lap]);
}

export async function askEngineer(body: { race_id: number; lap: number; driver: string; stops?: { lap: number; compound: Compound }[] }) {
  const r = await fetch("/api/engineer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`engineer ${r.status}`);
  return r.json();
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
    const f = (e: KeyboardEvent) => { if ((e.target as HTMLElement)?.tagName === "INPUT") return; h.current(e); };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, []);
}

export function useMedia(q: string) {
  const [m, set] = useState(() => matchMedia(q).matches);
  useEffect(() => { const mm = matchMedia(q); const f = () => set(mm.matches); mm.addEventListener("change", f); return () => mm.removeEventListener("change", f); }, [q]);
  return m;
}
