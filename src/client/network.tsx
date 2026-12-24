// BOX-1 drawn as it really is: 30 inputs, 48 and 24 hidden units, two answers.
// Brightness is the actual activation for the chosen lap; lines are the weights
// carrying the most signal. Nothing here is decorative.
import { useEffect, useMemo, useRef, useState } from "react";
import { COMPOUND_NAME } from "../shared/types";
import type { Compound, RacePack } from "../shared/types";
import { type Box1Model, box1Trace } from "../shared/box1";
import { allowedCompounds } from "../shared/deciders";
import { features, FEATURES } from "../shared/features";
import { liveTyreModel } from "../shared/tyre";
import { loadModel, loadPack, plural, useAsync, useMedia } from "./lib";
import { Tyre } from "./components";

const NAMES: Record<string, string> = {
  tyre_age: "Tyre age", age_frac: "Tyre life used", is_soft: "On Softs", is_medium: "On Mediums", is_hard: "On Hards", is_wet_tyre: "On rain tyres", stint: "Stint number", stops: "Stops made", laps_left: "Laps left", progress: "Race progress",
  position: "Position", gap_ahead: "Gap ahead", gap_behind: "Gap behind", pace_delta3: "Recent pace", deg_slope6: "Pace fading", is_sc: "Safety car", is_vsc: "Virtual safety car", sc_new: "Safety car just out", rain: "Rain", wet_share: "Cars on rain tyres",
  pitted_last2: "Others pitting", ahead_pitted: "Car ahead pitted", behind_pitted: "Car behind pitted", two_compounds: "Two tyre types used", pitloss_ratio: "Cost of a stop", model_deg_now: "Tyre wear", engine_delta: "Simulator: pit or wait", engine_score: "Simulator score", field_stopped: "Share who've stopped", age_vs_window: "Age against usual stop",
};
export const featureName = (f: string) => NAMES[f] ?? f.replace(/_/g, " ");

export function Network({ race = 11377, code = "RUS", first = 31 }: { race?: number; code?: string; first?: number }) {
  const pack = useAsync(() => loadPack(race), [race]).data, model = useAsync(loadModel, []).data;
  return <div className="nn"><style>{CSS}</style>{pack && model ? <Drawn pack={pack} model={model} ci={pack.cars.findIndex((c) => c.code === code)} first={first} /> : <div className="nn-c" />}</div>;
}

function Drawn({ pack, model, ci, first }: { pack: RacePack; model: Box1Model; ci: number; first: number }) {
  const [lap, setLap] = useState(first), cv = useRef<HTMLCanvasElement>(null), phone = useMedia("(max-width: 760px)"), car = pack.cars[ci];
  const t = useMemo(() => { const L = lap - 1, f = features(pack, L, ci, liveTyreModel(pack, L)); return f ? { ...box1Trace(model, FEATURES, f.x, allowedCompounds(pack, L, f.me.used)), me: f.me } : null; }, [pack, model, ci, lap]);
  const [size, setSize] = useState(0);
  useEffect(() => { const ro = new ResizeObserver(([e]) => setSize(Math.round(e.contentRect.width))); if (cv.current) ro.observe(cv.current); return () => ro.disconnect(); }, []);
  // the inputs doing the most work: activation times the total weight leaving it
  const top = useMemo(() => { if (!t) return []; return t.z.map((z, i) => ({ i, v: z * Math.hypot(...model.W1[i].map((w, j) => (t.h1[j] > 0 ? w : 0))) })).sort((a, b) => Math.abs(b.v) - Math.abs(a.v)); }, [t, model]);
  const named = phone ? 5 : 8;
  useEffect(() => {
    const c = cv.current; if (!c || !t || !size) return; const d = Math.min(2, devicePixelRatio), W = size, H = phone ? 420 : 470, g = c.getContext("2d")!; c.width = W * d; c.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H);
    const left = phone ? 132 : 210, right = phone ? 12 : 40, X = [left, left + (W - left - right) * .4, left + (W - left - right) * .72, W - right], col = (n: number, i: number, pad = 12) => pad + (n === 1 ? .5 : i / (n - 1)) * (H - pad * 2);
    const y0 = (i: number) => col(30, i), y1 = (i: number) => col(48, i), y2 = (i: number) => col(24, i, 40), yp = H * .3, yc = H * .7;
    const m1 = Math.max(...t.h1, .001), m2 = Math.max(...t.h2, .001);
    const link = (xa: number, ya: number, xb: number, yb: number, s: number, hot: string) => { g.strokeStyle = hot; g.globalAlpha = Math.min(.95, s); g.lineWidth = .6 + s * 1.5; g.beginPath(); g.moveTo(xa, ya); g.bezierCurveTo((xa + xb) / 2, ya, (xa + xb) / 2, yb, xb, yb); g.stroke(); };
    const flows = (a: number[], w: number[][], b: number[]) => { const o: [number, number, number][] = []; a.forEach((v, i) => v && w[i].forEach((k, j) => b[j] > 0 && o.push([i, j, v * k]))); o.sort((p, q) => Math.abs(q[2]) - Math.abs(p[2])); return o.slice(0, 150); };
    const f1 = flows(t.z, model.W1, t.h1), f2 = flows(t.h1, model.W2, t.h2);
    f1.forEach(([i, j, v]) => link(X[0], y0(i), X[1], y1(j), (Math.abs(v) / Math.abs(f1[0][2])) * .8, v > 0 ? "#ffd400" : "#fff")); f2.forEach(([i, j, v]) => link(X[1], y1(i), X[2], y2(j), (Math.abs(v) / Math.abs(f2[0][2])) * .8, v > 0 ? "#ffd400" : "#fff"));
    const best = model.compounds.indexOf(t.answer.best), mp = Math.max(...t.h2.map((h, j) => Math.abs(h * model.Wp[j])), .001), mc = Math.max(...t.h2.map((h, j) => Math.abs(h * model.Wc[j][best])), .001);
    t.h2.forEach((h, j) => { if (!h) return; const p = h * model.Wp[j], k = h * model.Wc[j][best]; link(X[2], y2(j), X[3], yp, (Math.abs(p) / mp) * .8, p > 0 ? "#ffd400" : "#fff"); link(X[2], y2(j), X[3], yc, (Math.abs(k) / mc) * .55, k > 0 ? "#ffd400" : "#fff"); });
    const dot = (x: number, y: number, r: number, v: number, c = "#ffd400") => { g.globalAlpha = 1; g.fillStyle = "#3d555f"; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.globalAlpha = Math.min(1, v); g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.globalAlpha = 1; };
    t.z.forEach((z, i) => dot(X[0], y0(i), 4.5, Math.abs(z) / 2.5, z > 0 ? "#ffd400" : "#fff")); t.h1.forEach((h, i) => dot(X[1], y1(i), 3.6, h / m1)); t.h2.forEach((h, i) => dot(X[2], y2(i), 5.5, h / m2)); dot(X[3], yp, 11, .15 + t.answer.pBox * 2); dot(X[3], yc, 11, t.answer.compound[t.answer.best]);
    // name the inputs that matter most this lap, nudged apart so they never overlap
    g.font = `${phone ? 560 : 580} ${phone ? 13 : 15}px 'Special Gothic', sans-serif`; g.textAlign = "right"; g.textBaseline = "middle"; g.fillStyle = "#fff";
    const ls = top.slice(0, named).map((n) => ({ ...n, y: y0(n.i) })).sort((a, b) => a.y - b.y); ls.forEach((l, i) => { if (i && l.y - ls[i - 1].y < 20) l.y = ls[i - 1].y + 20; }); const over = Math.max(0, (ls[ls.length - 1]?.y ?? 0) - (H - 10)); ls.reverse().forEach((l, i, a) => { l.y = Math.min(l.y, i ? a[i - 1].y - 20 : H - 10); }); void over;
    ls.forEach((l) => { g.fillText(featureName(model.features[l.i]), X[0] - 24, l.y); g.strokeStyle = "rgba(255,255,255,.5)"; g.lineWidth = 1; g.beginPath(); g.moveTo(X[0] - 19, l.y); g.lineTo(X[0] - 7, y0(l.i)); g.stroke(); });
  }, [t, size, phone, model, top]);
  if (!t) return null; const a = t.answer, real = car.pit[lap - 1] === 1;
  return (
    <>
      <canvas ref={cv} className="nn-c" role="img" aria-label={`The BOX-1 network deciding for ${car.name} on lap ${lap}: ${a.box ? "pit" : "stay out"}`} />
      <div className="nn-out" aria-live="polite">
        <div><span>Pit?</span><b className={a.box ? "y" : ""}>{a.box ? "Pit" : "Stay out"}</b><em>{a.pBox < .01 ? "under 1" : Math.round(a.pBox * 100)}% chance</em></div>
        <div><span>Which tyre?</span><b>{COMPOUND_NAME[a.best]} <Tyre c={a.best} /></b><em>{Math.round(a.compound[a.best as Compound] * 100)}% sure</em></div>
      </div>
      <label className="nn-lap"><span><b>{car.name}, {pack.location} {pack.year}, lap {lap}.</b> {plural(t.me.age, "lap")} on {COMPOUND_NAME[t.me.cmp]}s. {real ? `${car.team} pitted.` : `${car.team} stayed out.`}</span><input type="range" min={3} max={pack.laps - 1} value={lap} onChange={(e) => setLap(Number(e.target.value))} aria-label="Lap" /></label>
    </>
  );
}

const CSS = `
.nn { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) 210px; align-items: stretch; color: #fff; } .nn-c { width: 100%; height: 470px; display: block; }
.nn-out { position: relative; } .nn-out > div { position: absolute; left: 0; display: grid; line-height: 1.2; } .nn-out > div:first-child { top: 30%; transform: translateY(-50%); } .nn-out > div:last-child { top: 70%; transform: translateY(-50%); } .nn-out span { font-weight: 560; } .nn-out b { font-size: 34px; letter-spacing: -.045em; font-weight: 740; display: flex; align-items: center; gap: 10px; } .nn-out b.y { color: var(--pit); } .nn-out .tyre { --z: 30px; } .nn-out em { font-style: normal; color: #d3ebf2; font-size: 15px; }
.nn-lap { grid-column: 1 / -1; display: grid; gap: 12px; margin-top: 18px; font-size: 17px; }
input[type=range] { -webkit-appearance: none; appearance: none; width: 100%; height: 34px; background: none; cursor: pointer; margin: 0; } input[type=range]::-webkit-slider-runnable-track { height: 6px; border-radius: 3px; background: rgb(255 255 255 / .3); } input[type=range]::-moz-range-track { height: 6px; border-radius: 3px; background: rgb(255 255 255 / .3); } input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 28px; height: 28px; margin-top: -11px; border-radius: 50%; background: var(--pit); border: 0; } input[type=range]::-moz-range-thumb { width: 28px; height: 28px; border-radius: 50%; background: var(--pit); border: 0; }
@media (max-width: 760px) { .nn { grid-template-columns: minmax(0, 1fr); } .nn-c { height: 420px; } .nn-out { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 14px; } .nn-out > div { position: static; transform: none !important; } .nn-out b { font-size: 27px; } .nn-lap { font-size: 16px; } }
`;
