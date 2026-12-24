// Every decision of a whole race on one wall: a row per car, a column per lap.
// BOX-1 runs here, in the visitor's browser. The features are prepared in small
// slices so the page stays smooth; the network itself is what gets timed.
import { useEffect, useMemo, useRef, useState } from "react";
import type { Compound, RacePack } from "../shared/types";
import { COMPOUND_NAME } from "../shared/types";
import { box1, type Box1Answer, type Box1Model } from "../shared/box1";
import { allowedCompounds } from "../shared/deciders";
import { features, FEATURES } from "../shared/features";
import { snapshot } from "../shared/state";
import { liveTyreModel } from "../shared/tyre";
import { loadModel, loadPack, reduceMotion, shortName, useAsync } from "./lib";
import { Info, Tyre } from "./components";

interface Cell { ci: number; lap: number; x: number[]; allowed: Compound[]; a?: Box1Answer }
interface Wall { cells: Cell[]; ms: number; by: Map<number, Cell> }
const RACES: [number, string][] = [[11377, "Baku"], [11326, "Silverstone"], [11342, "Budapest"]];
const key = (ci: number, lap: number) => ci * 200 + lap;

/** Prepares every lap of every car, then runs the network over all of them in one go and times it. */
function useWall(pack: RacePack | null, model: Box1Model | null, on: boolean) {
  const [w, setW] = useState<{ id: number; wall: Wall } | null>(null);
  useEffect(() => {
    if (!pack || !model || !on) return; let dead = false, L = 1; const cells: Cell[] = [];
    const work = () => {
      const t0 = performance.now();
      while (L <= pack.laps - 2 && performance.now() - t0 < 10) { const m = liveTyreModel(pack, L), s = snapshot(pack, L); pack.cars.forEach((_, ci) => { const f = features(pack, L, ci, m, null, s); if (f) cells.push({ ci, lap: L + 1, x: f.x, allowed: allowedCompounds(pack, L, f.me.used) }); }); L++; }
      if (dead) return; if (L <= pack.laps - 2) { setTimeout(work, 0); return; }
      for (const c of cells.slice(0, 200)) box1(model, FEATURES, c.x, c.allowed); // let the browser compile it first, as it would be mid-race
      const t1 = performance.now(); for (const c of cells) c.a = box1(model, FEATURES, c.x, c.allowed); const ms = performance.now() - t1;
      setW({ id: pack.id, wall: { cells, ms, by: new Map(cells.map((c) => [key(c.ci, c.lap), c])) } });
    };
    work(); return () => { dead = true; };
  }, [pack, model, on]);
  return pack && w?.id === pack.id ? w.wall : null;
}

export function DecisionWall() {
  const [race, setRace] = useState(RACES[0][0]), [seen, setSeen] = useState(false), [run, setRun] = useState(0), [at, setAt] = useState<{ ci: number; lap: number } | null>(null);
  const pack = useAsync(() => (seen ? loadPack(race) : Promise.resolve(null)), [race, seen]).data, model = useAsync(loadModel, []).data, wall = useWall(pack, model, seen);
  const box = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null), shown = useRef(0), [count, setCount] = useState(0);
  useEffect(() => { const io = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { rootMargin: "-80px" }); if (box.current) io.observe(box.current); return () => io.disconnect(); }, []);
  const order = useMemo(() => (pack ? pack.cars.map((c, ci) => ({ c, ci })).filter(({ c }) => c.x[1] != null).sort((a, b) => (a.c.result.pos ?? 99) - (b.c.result.pos ?? 99) || (b.c.result.laps ?? 0) - (a.c.result.laps ?? 0)) : []), [pack]);
  const G = 46;

  // ---- drawing
  useEffect(() => {
    const c = cv.current; if (!c || !pack) return; const g = c.getContext("2d")!; let raf = 0, dead = false, t0 = 0;
    const draw = (upTo: number) => {
      const r = c.getBoundingClientRect(), d = Math.min(2, devicePixelRatio), W = r.width, H = r.height; if (c.width !== Math.round(W * d) || c.height !== Math.round(H * d)) { c.width = Math.round(W * d); c.height = Math.round(H * d); }
      g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H); if (W <= G) return; const cw = (W - G) / (pack.laps - 1), ch = H / order.length, gx = Math.min(1.5, cw * .16), gy = Math.min(2, ch * .14);
      g.textBaseline = "middle"; g.font = `620 ${Math.min(13, ch * .74)}px 'Special Gothic', sans-serif`;
      order.forEach(({ c: car, ci }, row) => {
        g.fillStyle = at?.ci === ci ? "#fff" : "rgba(255,255,255,.72)"; g.fillText(car.code, 0, row * ch + ch / 2 + 1);
        for (let l = 2; l < pack.laps; l++) {
          const x = G + (l - 2) * cw, y = row * ch, cell = wall?.by.get(key(ci, l)); if (car.x[l - 1] == null) continue;
          const p = cell?.a && l <= upTo ? cell.a.pBox : null, hit = p != null && cell!.a!.box;
          g.fillStyle = p == null ? "rgba(255,255,255,.07)" : hit ? "#ffd400" : `rgba(255,255,255,${(.10 + Math.min(1, p / .12) * .42).toFixed(3)})`; g.fillRect(x, y + gy / 2, cw - gx, ch - gy);
          if (car.pit[l - 1] === 1 && (l <= upTo || !wall)) { g.fillStyle = hit ? "#0d2129" : "#fff"; g.beginPath(); g.arc(x + (cw - gx) / 2, y + ch / 2, Math.max(0, Math.min(cw, ch) * .27), 0, 7); g.fill(); }
          if (at && at.ci === ci && at.lap === l) { g.strokeStyle = "#fff"; g.lineWidth = 2; g.strokeRect(x - 1, y, cw - gx + 2, ch - gy + 1); }
        }
      });
    };
    const N = pack.laps;
    if (!wall) { shown.current = 0; draw(0); return; }
    if (shown.current >= N || reduceMotion()) { shown.current = N; draw(N); setCount(wall.cells.length); return; }
    const tick = (t: number) => { if (dead) return; t0 ||= t; const k = Math.min(1, (t - t0) / 2600), l = 1 + k * N; shown.current = l; draw(l); setCount(wall.cells.filter((q) => q.lap <= l).length); if (k < 1) raf = requestAnimationFrame(tick); else shown.current = N; };
    raf = requestAnimationFrame(tick); return () => { dead = true; cancelAnimationFrame(raf); };
  }, [pack, wall, order, run, at]);
  useEffect(() => { const f = () => setAt((a) => (a ? { ...a } : null)); addEventListener("resize", f); return () => removeEventListener("resize", f); }, []);

  const point = (e: React.PointerEvent) => { if (!pack || !cv.current) return; const r = cv.current.getBoundingClientRect(), l = 2 + Math.floor(((e.clientX - r.left - G) / (r.width - G)) * (pack.laps - 1)), row = Math.floor(((e.clientY - r.top) / r.height) * order.length); if (l < 2 || l >= pack.laps || !order[row]) return; if (at?.ci !== order[row].ci || at?.lap !== l) setAt({ ci: order[row].ci, lap: l }); };
  const stats = useMemo(() => {
    if (!pack || !wall) return null; let stops = 0, called = 0;
    order.forEach(({ c, ci }) => c.pit.forEach((v, i) => { if (v !== 1 || i < 2) return; const near = [i + 1, i, i - 1].map((l) => wall.by.get(key(ci, l))); if (!near.some(Boolean)) return; stops++; if (near.some((q) => q?.a?.box)) called++; }));
    return { stops, called };
  }, [pack, wall, order]);
  // open on the most telling cell: the lap most cars stopped, for the winner
  const best = useMemo(() => { if (!pack || !order.length) return null; const w = order[0]; const l = w.c.pit.findIndex((v) => v === 1); return l > 0 ? { ci: w.ci, lap: l + 1 } : null; }, [pack, order]);
  const sel = at ?? best, cell = sel && wall?.by.get(key(sel.ci, sel.lap)), car = sel && pack?.cars[sel.ci], done = !!wall && count >= wall.cells.length;
  const slow = wall ? Math.round(2600 / Math.max(.1, wall.ms) / 10) * 10 : 0;
  const N0 = wall?.cells.length ?? 0;
  return (
    <section className="dw" ref={box}><div className="dw-in">
      <style>{CSS}</style>
      <h2 className="h1 num" aria-live="off">{wall ? <><span>{count.toLocaleString()} pit calls</span> <span>{done ? <>in {wall.ms < 10 ? wall.ms.toFixed(1) : Math.round(wall.ms)} milliseconds</> : <>and counting</>}</span></> : <><span>Every car, every lap,</span> <span>one decision each</span></>}</h2>
      <div className="dw-top">
        <p><b>BOX-1</b> is the AI on this pit wall. It's a small neural network, made from scratch and inspired by Jev.<Info title="Jev">Jev is a decision model by TypeSafe: instead of writing text, it picks from fixed answers and says how sure it is. BOX-1 borrows that idea, but the model, the code and the training data are our own.</Info> It doesn't chat. Each lap it answers two questions: pit or stay out, and on which tyre. {N0 > 0 && <>It just did that for every car in {RACES.find(([id]) => id === race)?.[1]} 2026, on your device.</>}</p>
        <div className="dw-race" role="group" aria-label="Race">{RACES.map(([id, n]) => <button key={id} aria-pressed={id === race} onClick={() => { shown.current = 0; setCount(0); setAt(null); setRace(id); }}>{n}</button>)}<button disabled={!done} onClick={() => { shown.current = 0; setCount(0); setRun((r) => r + 1); }} aria-label="Run it again"><svg viewBox="0 0 20 20" aria-hidden><path d="M16 10a6 6 0 1 1-2-4.5M16.5 2.5v4h-4" /></svg></button></div>
      </div>
      <canvas ref={cv} className="dw-c" role="img" aria-label={pack ? `BOX-1's pit decision for every car on every lap of the ${pack.year} ${pack.name}` : "Loading"} style={{ aspectRatio: phoneAspect() }} onPointerMove={point} onPointerDown={point} />
      <div className="dw-low">
        <div className="dw-key"><span><i style={{ background: "rgba(255,255,255,.2)" }} />Stay out</span><span><i style={{ background: "#ffd400" }} />Pit</span><span><i className="dot" />The real team pitted</span></div>
        {pack && car && sel && <p className="dw-say">{cell?.a
          ? <><b>{car.name}, lap {sel.lap}.</b> {cell.a.box ? <>BOX-1 says pit, for {COMPOUND_NAME[cell.a.best]}s <Tyre c={cell.a.best} /></> : "BOX-1 says stay out"}. It put the chance of a stop at {pct(cell.a.pBox)}.<Info title="Why 12% is enough">Only about 1 lap in 40 has a stop, so even a likely one rarely passes 40%. BOX-1 calls a stop above 12%, the line that worked best on the 2025 season.</Info> {car.pit[sel.lap - 1] === 1 ? <>{car.team} pitted for {COMPOUND_NAME[(car.cmp[sel.lap] ?? "M") as Compound]}s.</> : <>{car.team} stayed out.</>}</>
          : <><b>{car.name}, lap {sel.lap}.</b> Working it out.</>}</p>}
      </div>
      {stats && done && <p className="dw-foot">Shown {slow.toLocaleString()} times slower than it happened. BOX-1 never trained on this season. In {shortName(pack!.name)} it called {stats.called} of the {stats.stops} real stops within two laps, without seeing any lap still to come.</p>}
    </div></section>
  );
}
const pct = (p: number) => (p < .01 ? "under 1%" : `${Math.round(p * 100)}%`);
const phoneAspect = () => (innerWidth < 760 ? "1 / 1.15" : "1280 / 440");

const CSS = `
.dw { background: #0d2129; color: #fff; padding: clamp(60px, 8vw, 116px) 0 clamp(56px, 7vw, 100px); --edge: rgb(255 255 255 / .5); } .dw-in { padding: 0 40px; max-width: 1720px; margin: 0 auto; }
.dw h2 span { display: inline-block; }
.dw-top { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px 60px; flex-wrap: wrap; margin: 22px 0 34px; } .dw-top p { font-size: clamp(16.5px, 1.3vw, 19px); line-height: 1.5; color: #cddadf; max-width: 43em; } .dw-top p b { color: #fff; }
.dw-race { display: flex; gap: 4px 20px; } .dw-race button { border: 0; background: none; padding: 6px 0; font-size: 17px; font-weight: 600; color: #a3b8bf; border-bottom: 3px solid transparent; cursor: pointer; } .dw-race button:hover { color: #fff; } .dw-race button[aria-pressed=true] { color: #fff; border-color: #fff; } .dw-race svg { width: 21px; height: 21px; display: block; fill: none; stroke: currentColor; stroke-width: 2.2; } .dw-race button:disabled { opacity: .4; }
.dw-c { display: block; width: 100%; touch-action: pan-y; cursor: crosshair; }
.dw-low { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 14px 40px; margin-top: 18px; align-items: start; } .dw-say { order: -1; font-size: 18px; min-height: 3.1em; max-width: 46em; } .dw-say .tyre { --z: 22px; }
.dw-key { display: flex; gap: 20px; flex-wrap: wrap; font-size: 15px; padding-top: 3px; } .dw-key span { display: inline-flex; align-items: center; gap: 8px; } .dw-key i { width: 15px; height: 15px; } .dw-key i.dot { width: 11px; height: 11px; border-radius: 50%; background: #fff; }
.dw-foot { margin-top: 14px; font-size: 15px; color: #a3b8bf; max-width: 62em; }
@media (max-width: 760px) { .dw-in { padding: 0 20px; } .dw-low { grid-template-columns: minmax(0, 1fr); } .dw-say { font-size: 16.5px; min-height: 6.4em; } }
`;
