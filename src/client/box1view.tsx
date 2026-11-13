// BOX-1 lap by lap: the model's two typed answers for one car across a whole
// race, computed in the browser (no server involved), against what the team did.
import { useEffect, useMemo, useState } from "react";
import type { Compound, RacePack } from "../shared/types";
import { COMPOUND_COLOR, COMPOUND_NAME } from "../shared/types";
import { box1, type Box1Model } from "../shared/box1";
import { features, FEATURES } from "../shared/features";
import { allowedCompounds } from "../shared/deciders";
import { liveTyreModel } from "../shared/tyre";
import { snapshot } from "../shared/state";
import { getJSON } from "./lib";
import { Info, Tyre } from "./components";

export const loadBox1 = () => getJSON<Box1Model>("/data/model/box1.json").catch(() => null);

interface LapAnswer { lap: number; pBox: number; box: boolean; best: Compound; probs: Record<Compound, number> }

/** Runs BOX-1 on every lap for one car. Tyre models are fitted once per lap and shared across drivers. */
function useAnswers(pack: RacePack | null, model: Box1Model | null, ci: number) {
  const models = useMemo(() => (pack ? new Map<number, ReturnType<typeof liveTyreModel>>() : null), [pack]);
  const [out, setOut] = useState<{ ci: number; rows: LapAnswer[]; ms: number } | null>(null);
  useEffect(() => {
    if (!pack || !model || !models) return;
    let dead = false;
    // yield to the browser between chunks so scrolling never stutters
    const rows: LapAnswer[] = [];
    let L = 1, ms = 0;
    const work = () => {
      const t0 = performance.now();
      while (L <= pack.laps - 2 && performance.now() - t0 < 12) {
        let m = models.get(L);
        if (!m) { m = liveTyreModel(pack, L); models.set(L, m); }
        const f = features(pack, L, ci, m, null, snapshot(pack, L));
        if (f) {
          const t1 = performance.now();
          const a = box1(model, FEATURES, f.x, allowedCompounds(pack, L, f.me.used));
          ms += performance.now() - t1;
          rows.push({ lap: L + 1, pBox: a.pBox, box: a.box, best: a.best, probs: a.compound });
        }
        L++;
      }
      if (dead) return;
      if (L <= pack.laps - 2) setTimeout(work, 0);
      else setOut({ ci, rows, ms: ms / Math.max(1, rows.length) });
    };
    setOut(null);
    work();
    return () => { dead = true; };
  }, [pack, model, ci, models]);
  return out?.ci === ci ? out : null;
}

export function Box1Chart({ pack, model, driver, onDriver, drivers }: { pack: RacePack; model: Box1Model; driver: string; onDriver?: (d: string) => void; drivers?: string[] }) {
  const ci = Math.max(0, pack.cars.findIndex((c) => c.code === driver));
  const car = pack.cars[ci];
  const res = useAnswers(pack, model, ci);
  const stops = useMemo(() => {
    const s: { lap: number; cmp: Compound }[] = [];
    car.pit.forEach((v, i) => { if (v === 1) s.push({ lap: i + 1, cmp: (car.cmp[i + 1] ?? "M") as Compound }); });
    return s;
  }, [car]);
  const [hover, setHover] = useState<number | null>(null);
  const rows = res?.rows ?? [];
  const focusLap = hover ?? stops[0]?.lap ?? Math.round(pack.laps / 2);
  const cur = rows.find((r) => r.lap === focusLap) ?? rows[rows.length - 1];
  const N = pack.laps;
  const W = 100 / N;
  const maxP = Math.max(0.3, ...rows.map((r) => r.pBox));
  const y = (p: number) => 40 - (p / maxP) * 36;
  const realAt = stops.find((s) => Math.abs(s.lap - (cur?.lap ?? -9)) <= 0);
  const sorted = cur ? (Object.entries(cur.probs) as [Compound, number][]).filter(([, v]) => v > 0.005).sort((a, b) => b[1] - a[1]) : [];

  return (
    <div className="b1">
      {drivers && onDriver && (
        <div className="b1-drivers" role="tablist" aria-label="Driver">
          {drivers.map((d) => {
            const c = pack.cars.find((x) => x.code === d);
            return <button key={d} role="tab" aria-selected={d === driver} className={d === driver ? "on" : ""} onClick={() => onDriver(d)} style={{ ["--team" as any]: c?.color }}>{d}</button>;
          })}
        </div>
      )}
      <div className="b1-grid">
        <div className="b1-chart" onPointerLeave={() => setHover(null)}>
          <svg viewBox="0 0 100 48" preserveAspectRatio="none" className="b1-svg"
            onPointerMove={(e) => { const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(); setHover(Math.max(2, Math.min(N - 1, Math.round(((e.clientX - r.left) / r.width) * N + 0.5)))); }}>
            <line x1={0} x2={100} y1={y(model.threshold)} y2={y(model.threshold)} stroke="var(--ai)" strokeWidth={0.18} strokeDasharray="0.8 0.6" vectorEffect="non-scaling-stroke" />
            {rows.map((r) => (
              <rect key={r.lap} x={(r.lap - 1) * W + W * 0.14} width={W * 0.72} y={y(r.pBox)} height={Math.max(0.25, 40 - y(r.pBox))}
                fill="var(--ai)" fillOpacity={r.box ? 1 : 0.32} />
            ))}
            {stops.map((s) => <rect key={s.lap} x={(s.lap - 1) * W} width={W} y={42} height={6} fill="var(--text)" />)}
            {cur && <rect x={(cur.lap - 1) * W} width={W} y={0} height={48} fill="var(--text)" fillOpacity={0.08} />}
          </svg>
          <div className="b1-axis"><span>Lap 1</span><span>Lap {N}</span></div>
          {!res && <div className="b1-wait"><span className="spinner" /> Running BOX-1 on every lap…</div>}
          <div className="b1-legend">
            <span className="legend"><i style={{ background: "var(--ai)" }} />BOX-1 says box</span>
            <span className="legend"><i style={{ background: "var(--ai)", opacity: 0.32 }} />below its threshold</span>
            <span className="legend"><i style={{ background: "var(--text)", height: 4 }} />real pit stop</span>
          </div>
        </div>
        {cur && (
          <div className="board b1-board" aria-live="polite">
            <div className="b1-row"><span className="dim">Lap</span><span className="plate" style={{ fontSize: 40 }}>{cur.lap}</span></div>
            <div className="b1-row">
              <span className="dim">Box?</span>
              <span className={`plate ${cur.box ? "y" : ""}`} style={{ fontSize: 40 }}>{cur.box ? "BOX" : "STAY"} <small>{Math.round(cur.pBox * 100)}%</small></span>
            </div>
            <div className="b1-row" style={{ alignItems: "start" }}>
              <span className="dim">Tyre</span>
              <div style={{ display: "grid", gap: 6, justifyItems: "end" }}>
                {sorted.slice(0, 3).map(([c, v], i) => (
                  <span key={c} style={{ display: "flex", alignItems: "center", gap: 8, opacity: i ? 0.65 : 1 }}>
                    <span className="plate" style={{ fontSize: i ? 18 : 26 }}>{COMPOUND_NAME[c]} {Math.round(v * 100)}%</span><Tyre c={c} />
                  </span>
                ))}
              </div>
            </div>
            <div className="b1-real">
              {realAt
                ? <>Team boxed this lap for <b style={{ color: COMPOUND_COLOR[realAt.cmp] }}>{COMPOUND_NAME[realAt.cmp]}</b></>
                : <>Team stayed out this lap</>}
            </div>
          </div>
        )}
      </div>
      {res && <div className="dim" style={{ fontSize: 14, marginTop: 10 }}>{res.rows.length} decisions in your browser, {(res.ms * 1000).toFixed(0)} µs each for the model itself. Nothing was sent to a server. <Info title="Why the bars sit low">Only about 1 lap in 40 has a pit stop, so a well-calibrated model rarely says more than 30–40%. The dashed line is the threshold where it calls BOX, chosen on the 2025 season.</Info></div>}
    </div>
  );
}

export const BOX1_CSS = `
.b1-drivers { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 16px; }
.b1-drivers button { height: 34px; min-width: 56px; padding: 0 10px; border: 1px solid var(--line-2); background: var(--s1); border-left: 4px solid var(--team); border-radius: 2px; cursor: pointer;
  font-family: var(--display); font-stretch: var(--cond); font-weight: 700; font-size: 17px; letter-spacing: .03em; color: var(--muted); }
.b1-drivers button.on { background: var(--text); color: var(--bg); border-color: var(--text); border-left-color: var(--team); }
.b1-grid { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 20px; align-items: stretch; }
.b1-chart { position: relative; min-width: 0; }
.b1-svg { width: 100%; height: 240px; display: block; background: var(--s1); border: 1px solid var(--line-2); cursor: crosshair; touch-action: none; }
.b1-axis { display: flex; justify-content: space-between; font-size: 13px; color: var(--dim); margin-top: 4px; }
.b1-legend { display: flex; gap: 16px; flex-wrap: wrap; margin-top: 8px; }
.b1-wait { position: absolute; inset: 0 0 40px; display: flex; align-items: center; justify-content: center; gap: 10px; color: var(--muted); font-size: 15px; }
.b1-board { padding: 16px 18px; display: grid; gap: 12px; align-content: start; }
.b1-row { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; border-bottom: 1px solid #262a31; padding-bottom: 10px; }
.b1-row .dim { font-family: var(--display); font-stretch: var(--cond); font-weight: 600; font-size: 16px; letter-spacing: .04em; text-transform: uppercase; }
.b1-row small { font-size: .55em; color: #c3c8d0; }
.b1-real { font-size: 15px; color: #c3c8d0; }
.b1-real b { font-weight: 700; }
@media (max-width: 820px) { .b1-grid { grid-template-columns: 1fr; } .b1-svg { height: 200px; } }
`;
