// BOX-1 drawn as it really is, from its own weights. On the left, every fact it
// is given about one car; two layers of hidden units; and on the right, its
// forecast: the chance of the next stop on each of the coming laps. Brightness
// is the actual activation for the chosen lap, and the lines are the ones
// carrying the most signal. Nothing here is decorative.
import { useEffect, useMemo, useRef, useState } from "react";
import { COMPOUND_NAME, type RacePack } from "../shared/types";
import { REASONS, type ReasonId } from "../shared/box2";
import { CAR_FEATURES, type CarFeature } from "../shared/grid";
import { embedParts } from "../shared/net";
import { aiCall, type Brain, loadModel, loadPack, ordinal, plural, think, useAsync, useMedia } from "./lib";
import { Tyre } from "./components";
import { pct } from "./mind";

const NAMES: Record<string, string> = {
  age: "Tyre age", age_life: "Tyre life used", soft: "On Softs", medium: "On Mediums", hard: "On Hards", wet_tyre: "On rain tyres", pace_drop: "Pace lost on this set", pace_slope: "Pace fading", model_wear: "Tyre wear", last_lap_jump: "A slow last lap",
  laps_left: "Laps left", progress: "Race progress", reach_end: "Can it reach the end?", must_change: "Must change tyre type", stops: "Stops made", sc: "Safety car", vsc: "Virtual safety car", sc_ending: "Safety car ending", sc_laps: "Laps behind safety car", sc_first_chance: "First chance to stop", stop_cost: "Cost of a stop", stopped_under_sc: "Already stopped behind it", red_recent: "Recent red flag",
  rain: "Rain", wrong_tyre: "Others on rain tyres", wrong_tyre_trend: "More switching for rain", wet_race: "Wet race", field_stopped_now: "Cars stopping now", field_stopped_before: "Cars that just stopped", field_more_stops: "Cars with more stops", stops_vs_field: "Stops against the field", age_vs_field: "Older tyres than others", age_vs_field_known: "Usual stop age today", mate_stopped: "Team-mate just stopped", mate_more_stops: "Team-mate has stopped more", ahead_stopped: "Car ahead stopped", behind_stopped: "Car behind stopped",
  position: "Position", leader: "Leading", gap_leader: "Gap to the leader", gap_ahead: "Gap ahead", gap_behind: "Gap behind", close_ahead: "Close to the car ahead", close_behind: "Car close behind", ahead_closing: "Catching the car ahead", behind_closing: "Being caught", age_vs_ahead: "Tyres against car ahead", age_vs_behind: "Tyres against car behind", train_ahead: "Queue ahead", train_behind: "Queue behind",
  places_lost: "Places a stop would cost", rejoin_gap: "Gap where it would rejoin", rejoin_clear: "Clear air after a stop", free_stop: "A free stop", pace_recent: "Recent pace", pace_race: "Race pace", grid: "Grid place", gained: "Places gained", leader_per_lap: "Gap to leader per lap left", ahead_per_lap: "Gap ahead per lap left", behind_per_lap: "Gap behind per lap left",
};
export const featureName = (f: string) => NAMES[f] ?? f.replace(/_/g, " ");

/** Every number inside the timing network for one car on one lap. */
function trace(pack: RacePack, m: Brain, lap: number, ci: number) {
  const { grid: g } = think(pack, m, lap), row = g.ci.indexOf(ci); if (row < 0) return null;
  const F = m.when.features, n = F.length, d = m.when.b0.length, x = Float64Array.from(F, (f) => g.x[row * CAR_FEATURES.length + CAR_FEATURES.indexOf(f)]), parts = new Float64Array(n * d); embedParts(m.when, x, 0, F.map((_, i) => i), parts);
  // each input's push, measured from what an average car would give
  const push = F.map((_, i) => Array.from({ length: d }, (_, j) => parts[i * d + j] - (m.typical[i]?.[j] ?? 0)));
  const layers = [Array.from({ length: d }, (_, j) => Math.max(0, m.when.b0[j] + F.reduce((s, _, i) => s + parts[i * d + j], 0)))];
  m.when.layers.slice(0, -1).forEach((l) => { const a = layers[layers.length - 1]; layers.push(l.b.map((b, j) => Math.max(0, a.reduce((s, v, i) => s + v * l.W[i][j], b)))); });
  return { push, layers, me: g.state[row] };
}
const order = Object.keys(REASONS) as ReasonId[], groupOf = (f: CarFeature) => { const i = order.findIndex((k) => (REASONS[k].of as readonly string[]).includes(f)); return i < 0 ? order.length : i; };

export function Network({ race = 11377, code = "RUS", first = 31 }: { race?: number; code?: string; first?: number }) {
  const pack = useAsync(() => loadPack(race), [race]).data, model = useAsync(loadModel, []).data;
  return <div className="nn"><style>{CSS}</style>{pack && model ? <Drawn pack={pack} model={model} ci={pack.cars.findIndex((c) => c.code === code)} first={first} /> : <div className="nn-c" />}</div>;
}

function Drawn({ pack, model, ci, first }: { pack: RacePack; model: Brain; ci: number; first: number }) {
  const [lap, setLap] = useState(first), cv = useRef<HTMLCanvasElement>(null), phone = useMedia("(max-width: 760px)"), car = pack.cars[ci], K = model.horizon;
  const call = useMemo(() => aiCall(pack, model, lap - 1, ci), [pack, model, ci, lap]), t = useMemo(() => trace(pack, model, lap - 1, ci), [pack, model, ci, lap]);
  // inputs stand in the order of the reasons they belong to
  const at = useMemo(() => { const F = model.when.features, s = F.map((f, i) => ({ i, g: groupOf(f) })).sort((a, b) => a.g - b.g || a.i - b.i), y: number[] = []; let k = 0; s.forEach((q, j) => { if (j && q.g !== s[j - 1].g) k += 1.1; y[q.i] = k++; }); return y.map((v) => v / (k - 1)); }, [model]);
  const [size, setSize] = useState(0);
  useEffect(() => { const ro = new ResizeObserver(([e]) => setSize(Math.round(e.contentRect.width))); if (cv.current) ro.observe(cv.current); return () => ro.disconnect(); }, []);
  const top = useMemo(() => (t ? t.push.map((p, i) => ({ i, v: Math.hypot(...p.map((v, j) => (t.layers[0][j] > 0 ? v : 0))) })).sort((a, b) => b.v - a.v) : []), [t]);
  const H = phone ? 420 : 500, rowH = H / K, named = phone ? 5 : 9;
  useEffect(() => {
    const c = cv.current; if (!c || !t || !size) return; const d = Math.min(2, devicePixelRatio), W = size, g = c.getContext("2d")!; c.width = W * d; c.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H);
    const left = phone ? 138 : 226, right = 10, L = t.layers, X = [left, ...L.map((_, i) => left + (W - left - right) * (i + 1) / (L.length + 1)), W - right], y0 = (i: number) => 10 + at[i] * (H - 20), yh = (l: number, i: number) => { const n = L[l].length, pad = l ? 34 : 14; return pad + i / (n - 1) * (H - pad * 2); }, yo = (k: number) => rowH * (k + .5);
    const link = (xa: number, ya: number, xb: number, yb: number, s: number, hot: string) => { g.strokeStyle = hot; g.globalAlpha = Math.min(.95, s); g.lineWidth = .6 + s * 1.5; g.beginPath(); g.moveTo(xa, ya); g.bezierCurveTo((xa + xb) / 2, ya, (xa + xb) / 2, yb, xb, yb); g.stroke(); };
    const best = (o: [number, number, number][], n: number) => o.sort((p, q) => Math.abs(q[2]) - Math.abs(p[2])).slice(0, n), draw = (o: [number, number, number][], xa: number, xb: number, ya: (i: number) => number, yb: (i: number) => number, k = .8) => o.forEach(([i, j, v]) => link(xa, ya(i), xb, yb(j), Math.abs(v) / Math.abs(o[0][2]) * k, v > 0 ? "#ffc800" : "#fff"));
    draw(best(t.push.flatMap((p, i) => p.map((v, j) => [i, j, L[0][j] > 0 ? v : 0] as [number, number, number])), 170), X[0], X[1], y0, (j) => yh(0, j));
    L.forEach((a, l) => { const w = model.when.layers[l], last = l === L.length - 1; draw(best(a.flatMap((v, i) => (v ? w.W[i].map((k, j) => [i, j, last || L[l + 1][j] > 0 ? v * k : 0] as [number, number, number]) : [])), 170), X[l + 1], X[l + 2], (i) => yh(l, i), last ? yo : (j) => yh(l + 1, j)); });
    const dot = (x: number, y: number, r: number, v: number, hot = "#ffc800") => { g.globalAlpha = 1; g.fillStyle = "#4a4b4d"; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.globalAlpha = Math.min(1, v); g.fillStyle = hot; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.globalAlpha = 1; };
    const m0 = top[0]?.v || 1; top.forEach(({ i, v }) => dot(X[0], y0(i), 3.6, v / m0 * 1.2, "#fff")); L.forEach((a, l) => { const m = Math.max(...a, .001); a.forEach((v, i) => dot(X[l + 1], yh(l, i), l ? 5 : 4.2, v / m)); }); call?.car.forecast.forEach((v, k) => dot(X[X.length - 1], yo(k), 6.5, .12 + v * 3));
    // name the inputs that matter most this lap, nudged apart so they never overlap
    g.font = `${phone ? 560 : 580} ${phone ? 13 : 15}px 'Special Gothic', sans-serif`; g.textAlign = "right"; g.textBaseline = "middle"; g.fillStyle = "#fff";
    const ls = top.slice(0, named).map((n) => ({ ...n, y: y0(n.i) })).sort((a, b) => a.y - b.y); ls.forEach((l, i) => { if (i && l.y - ls[i - 1].y < 20) l.y = ls[i - 1].y + 20; }); ls.reverse().forEach((l, i, a) => { l.y = Math.min(l.y, i ? a[i - 1].y - 20 : H - 10); });
    ls.forEach((l) => { g.fillText(featureName(model.when.features[l.i]), X[0] - 24, l.y); g.strokeStyle = "rgba(255,255,255,.5)"; g.lineWidth = 1; g.beginPath(); g.moveTo(X[0] - 19, l.y); g.lineTo(X[0] - 7, y0(l.i)); g.stroke(); });
  }, [t, size, phone, model, top, call, at, H, rowH, named]);
  if (!t || !call) return null; const a = call.car, real = car.pit[lap - 1] === 1, max = Math.max(.2, ...a.forecast);
  return (
    <>
      <canvas ref={cv} className="nn-c" style={{ height: H }} role="img" aria-label={`The BOX-1 network deciding for ${car.name} on lap ${lap}: ${a.box ? "pit" : "stay out"}`} />
      <ol className="nn-out" style={{ height: H }} aria-label="Chance of the next stop on each coming lap">{a.forecast.map((v, k) => lap + k < pack.laps && <li key={k} className={k ? "" : a.box ? "now y" : "now"} style={{ height: rowH }}><span className="num">Lap {lap + k}</span><i><b style={{ width: `${Math.max(1.5, v / max * 100)}%` }} /></i><em className="num">{v < .01 ? "<1" : Math.round(v * 100)}%</em></li>)}</ol>
      <div className="nn-say" aria-live="polite"><b className={a.box ? "y" : ""}>{a.box ? "Pit" : "Stay out"}</b><p>{a.box ? <>for {COMPOUND_NAME[a.bestTyre]}s <Tyre c={a.bestTyre} /> It gives this lap {pct(a.pit)}, and calls a stop above {pct(model.threshold)}.</> : a.later > .6 ? "No stop in sight for the next 12 laps." : `Next stop most likely on laps ${a.window.from} to ${a.window.to}.`} It puts {car.name.split(" ").pop()} at {pct(a.win)} to win, and likely {ordinal(Math.max(1, Math.round(a.finish)))}.</p></div>
      <label className="nn-lap"><span><b>{car.name}, {pack.location} {pack.year}, lap {lap}.</b> {plural(t.me.age, "lap")} on {COMPOUND_NAME[t.me.cmp]}s. {real ? `${car.team} pitted.` : `${car.team} stayed out.`}</span><input type="range" min={3} max={pack.laps - 2} value={lap} onChange={(e) => setLap(Number(e.target.value))} aria-label="Lap" /></label>
    </>
  );
}

/** Who each car listens to. The grid stands in a ring, in race order; the chords are the finishing network's attention for one car. */
export function Listening({ race = 11377, first = 31, code = "LEC" }: { race?: number; first?: number; code?: string }) {
  const pack = useAsync(() => loadPack(race), [race]).data, model = useAsync(loadModel, []).data, [lap, setLap] = useState(first), [who, setWho] = useState(code), [what, setWhat] = useState<"finish" | "tyre">("finish");
  if (!pack || !model) return <div className="ln" />;
  const a = think(pack, model, lap - 1), n = a.cars.length, R = 218, C = 280, at = a.cars.map((_, i) => { const t = -Math.PI / 2 + i / n * Math.PI * 2; return [C + R * Math.cos(t), C + R * Math.sin(t), t] as const; }), me = Math.max(0, a.cars.findIndex((c) => c.code === who)), car = a.cars[me], heard = car.watching[what], top = heard[0]?.weight ?? 1;
  return (
    <figure className="ln"><style>{CSS}</style>
      <svg viewBox="0 0 560 560" role="img" aria-label={`${car.code} listens most to ${heard.slice(0, 3).map((h) => h.code).join(", ")}`}>
        {heard.map((h) => { const j = a.cars.findIndex((c) => c.ci === h.ci); if (j < 0) return null; const p = at[me], q = at[j]; return <path key={h.code} d={`M${p[0]} ${p[1]}Q${C} ${C} ${q[0]} ${q[1]}`} fill="none" stroke="var(--ai)" strokeWidth={1 + 9 * h.weight / top} strokeOpacity={.18 + .7 * h.weight / top} strokeLinecap="round" />; })}
        {a.cars.map((c, i) => { const [x, y, t] = at[i], h = heard.find((q) => q.ci === c.ci), on = i === me; return <g key={c.code} onPointerEnter={() => setWho(c.code)} onClick={() => setWho(c.code)} className="ln-c"><circle cx={x} cy={y} r="24" fill="transparent" /><circle cx={x} cy={y} r={on ? 12 : 8} fill={pack.cars[c.ci].color} stroke={on || h ? "var(--ai)" : "none"} strokeWidth="2.5" /><text x={C + (R + 34) * Math.cos(t)} y={C + (R + 34) * Math.sin(t) + 5} textAnchor="middle" fontWeight={on ? 760 : h ? 640 : 480} fontSize={on ? 18 : 15} fillOpacity={on || h ? 1 : .62}>{c.code}</text></g>; })}
      </svg>
      <figcaption>
        <div className="seg" role="group" aria-label="Which question">{(["finish", "tyre"] as const).map((k) => <button key={k} className={k === what ? "on" : ""} aria-pressed={k === what} onClick={() => setWhat(k)}>{k === "finish" ? "Where will it finish?" : "Which tyre next?"}</button>)}</div>
        <p><b>{pack.cars[car.ci].name}, {ordinal(car.pos)}.</b> {heard.length ? <>To answer this, BOX-1 looks mostly at {heard.slice(0, 3).map((h, i, l) => <span key={h.code}>{i ? (i === l.length - 1 ? " and " : ", ") : ""}<b>{h.code}</b> ({Math.round(h.weight * 100)}%)</span>)}.</> : "It hardly looks at anyone else."} {what === "finish" ? <>Its odds: {pct(car.win)} to win, {pct(car.podium)} for the podium.</> : <>Its answer: {COMPOUND_NAME[car.bestTyre]}, {pct(car.tyre[car.bestTyre])} sure.</>}</p>
        <label><span>{pack.location} {pack.year}, lap {lap}</span><input type="range" min={3} max={pack.laps - 2} value={lap} onChange={(e) => setLap(Number(e.target.value))} aria-label="Lap" /></label>
        <small>Point at a car to see who it listens to. The cars stand in race order, leader at the top. Attention shows where the network looks, which isn't proof of why it decides.</small>
      </figcaption>
    </figure>
  );
}

const CSS = `
.nn { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) 250px; align-items: start; color: #fff; } .nn-c { width: 100%; height: 500px; display: block; }
.nn-out { list-style: none; margin: 0; padding: 0 0 0 14px; font-size: 14.5px; } .nn-out li { display: grid; grid-template-columns: 54px minmax(0, 1fr) 38px; gap: 10px; align-items: center; color: #cecece; } .nn-out i { height: 14px; display: block; } .nn-out i b { display: block; height: 100%; min-width: 2px; background: #97989a; border-radius: 0 3px 3px 0; transition: width var(--move); } .nn-out em { font-style: normal; text-align: right; } .nn-out .now { color: #fff; font-weight: 680; } .nn-out .now b { background: #fff; } .nn-out .now.y b { background: var(--pit); } .nn-out .now.y { color: var(--pit); }
.nn-say { grid-column: 1 / -1; display: flex; gap: 8px 22px; align-items: baseline; flex-wrap: wrap; margin-top: 26px; font-size: 18px; } .nn-say > b { font-size: 34px; letter-spacing: -.045em; font-weight: 740; } .nn-say > b.y { color: var(--pit); } .nn-say p { flex: 1; min-width: 300px; } .nn-say .tyre { --z: 22px; }
.nn-lap { grid-column: 1 / -1; display: grid; gap: 12px; margin-top: 18px; font-size: 17px; }
input[type=range] { -webkit-appearance: none; appearance: none; width: 100%; height: 34px; background: none; cursor: pointer; margin: 0; } input[type=range]::-webkit-slider-runnable-track { height: 6px; border-radius: 3px; background: rgb(150 151 153 / .45); } input[type=range]::-moz-range-track { height: 6px; border-radius: 3px; background: rgb(150 151 153 / .45); } input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 28px; height: 28px; margin-top: -11px; border-radius: 50%; background: var(--pit); border: 0; } input[type=range]::-moz-range-thumb { width: 28px; height: 28px; border-radius: 50%; background: var(--pit); border: 0; }
.ln { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 20px 36px; align-items: center; margin: 34px 0; min-height: 420px; } .ln svg { width: 100%; display: block; overflow: visible; } .ln svg text { font-family: inherit; fill: var(--text); } .ln-c { cursor: pointer; } .ln figcaption { display: grid; gap: 18px; justify-items: start; font-size: 17px; line-height: 1.5; } .ln .seg { flex-wrap: wrap; } .ln label { width: 100%; display: grid; gap: 4px; font-size: 15px; font-weight: 560; } .ln small { color: var(--dim); font-size: 14px; }
@media (max-width: 760px) { .nn { grid-template-columns: minmax(0, 1fr); } .nn-out { height: auto !important; margin-top: 14px; padding: 0; } .nn-out li { height: 26px !important; } .nn-lap { font-size: 16px; } .ln { grid-template-columns: minmax(0, 1fr); } }
`;
