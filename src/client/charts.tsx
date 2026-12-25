// The case-study figures. All sit on ink, where yellow, white and the real tyre colours read best.
import { useMemo, useState } from "react";
import type { Compound, RacePack } from "../shared/types";
import { COMPOUND_COLOR, COMPOUND_NAME, DRY } from "../shared/types";
import { realStrategy, simulate } from "../shared/sim";
import { judgeModel, lapCost } from "../shared/tyre";
import { ordinal, plural, useMedia } from "./lib";
import { Tyre } from "./components";

const GREY = "#a5a5a3", AI = "#ffffff", YOU = "#ffc800";
const sign = (v: number, d = 0) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(d)}`;

export function Fig({ title, sub, side, children, note, wide }: { title: string; sub?: React.ReactNode; side?: React.ReactNode; children: React.ReactNode; note?: React.ReactNode; wide?: boolean }) {
  return <figure className={`fig ink${wide ? " wide" : ""}`}><style>{CSS}</style><div className="fig-h"><div><h3 className="h3">{title}</h3>{sub && <p>{sub}</p>}</div>{side}</div>{children}{note && <figcaption>{note}</figcaption>}</figure>;
}

/** Every possible one-stop race for a car, scored. */
export function PitWindow({ pack, codes }: { pack: RacePack; codes: string[] }) {
  const [code, setCode] = useState(codes[0]), [hover, setHover] = useState<number | null>(null), phone = useMedia("(max-width: 720px)"), ci = pack.cars.findIndex((c) => c.code === code);
  const d = useMemo(() => {
    const car = pack.cars[ci], start = (car.cmp.find((c) => c && DRY.includes(c as Compound)) ?? "M") as Compound, second: Compound = start === "H" ? "M" : "H", pts: { lap: number; v: number; pos: number }[] = [];
    for (let L = 3; L <= pack.laps - 3; L++) { const r = simulate(pack, ci, { stops: [{ lap: L, cmp: second }] }); if (r.legal) pts.push({ lap: L, v: -r.delta, pos: r.finishPos }); }
    return { pts, start, second, real: realStrategy(pack, ci).stops, best: pts.reduce((a, b) => (b.v > a.v ? b : a)) };
  }, [pack, ci]);
  const W = phone ? 380 : 900, H = phone ? 260 : 320, L = 42, R = 14, T = 26, B = 32, vs = d.pts.map((q) => q.v), hi = Math.max(5, ...vs) * 1.12, lo = Math.min(-5, ...vs), x = (l: number) => L + ((l - 1) / (pack.laps - 1)) * (W - L - R), y = (v: number) => T + ((hi - v) / (hi - lo)) * (H - T - B);
  const step = (hi - lo) / 5 > 12 ? 20 : (hi - lo) / 5 > 6 ? 10 : 5, ticks: number[] = []; for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v);
  const at = d.pts.find((q) => q.lap === hover) ?? d.best, move = (e: React.PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(), l = Math.round((((e.clientX - r.left) / r.width) * W - L) / ((W - L - R) / (pack.laps - 1)) + 1); setHover(Math.max(3, Math.min(pack.laps - 3, l))); };
  return (
    <Fig title="When should this car have stopped?" sub={<>Each lap is a whole race: start on {COMPOUND_NAME[d.start]}s, stop once on that lap for {COMPOUND_NAME[d.second]}s. Higher is faster.</>} side={<div className="seg dark" role="group" aria-label="Driver">{codes.map((c) => <button key={c} className={c === code ? "on" : ""} aria-pressed={c === code} onClick={() => setCode(c)}>{c}</button>)}</div>}
      note={<><b>{hover ? `Stop on lap ${at.lap}` : `Best is lap ${at.lap}`}:</b> {Math.abs(at.v).toFixed(1)} seconds {at.v >= 0 ? "faster" : "slower"} than the real race, finishing about {ordinal(at.pos)}. Traffic isn't modelled.</>}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Seconds gained for ${code} by stop lap. The best is lap ${d.best.lap}, ${d.best.v.toFixed(1)} seconds faster than the real race.`} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)}>
        {[...pack.status].map((s, i) => s !== "G" && <rect key={i} x={x(i + 1) - (W - L - R) / (pack.laps - 1) / 2} width={(W - L - R) / (pack.laps - 1) + .4} y={T} height={H - T - B} fill="#ff9d1a" opacity=".18" />)}
        {ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#fff" opacity={v === 0 ? .55 : .1} /><text x={L - 8} y={y(v) + 4} textAnchor="end">{v === 0 ? "0" : sign(v)}</text></g>)}
        {[1, 10, 20, 30, 40, 50, 60, 70].filter((l) => l <= pack.laps).map((l) => <text key={l} x={x(l)} y={H - 9} textAnchor="middle">{l === 1 ? "Lap 1" : l}</text>)}
        {d.real.map((s) => <g key={s.lap}><line x1={x(s.lap)} x2={x(s.lap)} y1={T} y2={H - B} stroke={GREY} strokeDasharray="3 4" /><text x={x(s.lap)} y={T - 9} textAnchor="middle">Real stop</text></g>)}
        <path d={d.pts.map((q, i) => `${i ? "L" : "M"}${x(q.lap).toFixed(1)},${y(q.v).toFixed(1)}`).join("")} fill="none" stroke="#fff" strokeWidth="2.5" strokeLinejoin="round" />
        <line x1={x(at.lap)} x2={x(at.lap)} y1={y(at.v)} y2={H - B} stroke={YOU} opacity=".6" /><circle cx={x(at.lap)} cy={y(at.v)} r="7" fill={YOU} stroke="#121314" strokeWidth="2" />
      </svg>
    </Fig>
  );
}

export function TyreCurves({ pack }: { pack: RacePack }) {
  const phone = useMedia("(max-width: 720px)"), m = useMemo(() => judgeModel(pack), [pack]), used = useMemo(() => DRY.filter((c) => pack.cars.some((k) => k.cmp.includes(c))), [pack]);
  const W = phone ? 380 : 900, H = phone ? 230 : 280, L = 42, R = 84, T = 12, B = 32, A = 30, base = Math.min(...used.map((c) => lapCost(m, c, 0))), val = (c: Compound, a: number) => lapCost(m, c, a) - base, hi = Math.max(1.5, ...used.map((c) => val(c, A))), x = (a: number) => L + (a / A) * (W - L - R), y = (v: number) => T + (1 - v / hi) * (H - T - B);
  const ends = used.map((c) => ({ c, y: y(val(c, A)) })).sort((a, b) => a.y - b.y); ends.forEach((e, i) => { if (i && e.y - ends[i - 1].y < 18) e.y = ends[i - 1].y + 18; });
  return (
    <Fig title={`How tyres faded, ${pack.location} ${pack.year}`} sub="Seconds a lap slower than the fastest new tyre." note="Fitted on every car's clean laps in this race. BOX-1 never sees this version: its tyre model is refitted each lap, on the laps so far.">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Time lost per lap by tyre age, for each compound">
        {Array.from({ length: Math.floor(hi) + 1 }, (_, v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#fff" opacity={v ? .1 : .5} /><text x={L - 8} y={y(v) + 4} textAnchor="end">{v}</text></g>)}
        {[0, 10, 20, 30].map((a) => <text key={a} x={x(a)} y={H - 9} textAnchor="middle">{a === 0 ? "New" : plural(a, "lap")}</text>)}
        {used.map((c) => <path key={c} d={Array.from({ length: A + 1 }, (_, a) => `${a ? "L" : "M"}${x(a).toFixed(1)},${y(val(c, a)).toFixed(1)}`).join("")} fill="none" stroke={COMPOUND_COLOR[c]} strokeWidth="3" />)}
        {ends.map(({ c, y }) => <text key={c} className="nm" x={W - R + 10} y={y + 5}>{COMPOUND_NAME[c]}</text>)}
      </svg>
    </Fig>
  );
}

/** One dot per strategist, with the range you'd expect if the season's races were drawn again. */
export function Scores({ e }: { e: any }) {
  const rows = ([["tyre-life", "Tyre-age rule"], ["engine", "Race simulator"], ["gbm-pure", "Decision trees"], ["box-1", "BOX-1, first version"], ["trees-v2", "Trees, same facts as BOX-1"], ["box-2", "BOX-1"]] as const).filter(([k]) => e.shadow[k] && e.bootstrap.f1[k]), max = .45;
  return (
    <div className="scs" role="table" aria-label="Score out of 100 for calling real pit stops">
      <style>{CSS}</style>
      {rows.map(([k, l]) => { const f = e.shadow[k].event, [a, b] = e.bootstrap.f1[k]; return <div key={k} role="row" className={k === "box-2" ? "me" : ""} title={`${l}: of its calls ${Math.round(f.precision * 100)}% matched a real stop, and it caught ${Math.round(f.recall * 100)}% of real stops`}><span role="cell">{l}</span><div aria-hidden><u style={{ left: `${(a / max) * 100}%`, width: `${((b - a) / max) * 100}%` }} /><i style={{ left: `${(f.f1 / max) * 100}%` }} /></div><b role="cell" className="num">{Math.round(f.f1 * 100)}</b></div>; })}
    </div>
  );
}

export function Bars({ rows, fmt = (v) => `${Math.round(v * 100)}%`, max }: { rows: { label: React.ReactNode; v: number; tone?: "ai" | "you" }[]; fmt?: (v: number) => string; max?: number }) {
  const m = max ?? Math.max(...rows.map((r) => r.v));
  return <div className="brs"><style>{CSS}</style>{rows.map((r, i) => <div key={i}><span>{r.label}</span><div><i style={{ width: `${(r.v / m) * 100}%`, background: r.tone === "ai" ? AI : r.tone === "you" ? YOU : GREY }} /></div><b className="num">{fmt(r.v)}</b></div>)}</div>;
}

/** When it says 10%, does it happen 10% of the time? */
export function Reliability({ bins, full }: { bins: [number | null, number | null, number][]; /** the whole scale, 0 to 100% */ full?: boolean }) {
  const pts = bins.filter((b) => b[0] != null && b[2] >= 15) as [number, number, number][], max = full ? 1 : Math.max(.4, ...pts.flatMap((b) => [b[0], b[1]])) * 1.05, S = 330, L = 46, B = 40, x = (v: number) => L + (v / max) * (S - L - 10), y = (v: number) => S - B - (v / max) * (S - B - 10);
  return (
    <svg viewBox={`0 0 ${S} ${S}`} role="img" aria-label={`Calibration: ${pts.map((b) => `said ${Math.round(b[0] * 100)}%, happened ${Math.round(b[1] * 100)}%`).join("; ")}`} style={{ maxWidth: 420, margin: "0 auto" }}>
      {(full ? [0, .25, .5, .75, 1] : [0, .1, .2, .3, .4, .5, .6]).filter((v) => v <= max).map((v) => <g key={v}><line x1={L} x2={S - 10} y1={y(v)} y2={y(v)} stroke="#fff" opacity=".1" /><text x={L - 8} y={y(v) + 4} textAnchor="end">{Math.round(v * 100)}%</text><text x={x(v)} y={S - B + 18} textAnchor="middle">{Math.round(v * 100)}%</text></g>)}
      <line x1={x(0)} y1={y(0)} x2={x(max)} y2={y(max)} stroke="#fff" opacity=".45" strokeDasharray="4 5" />
      <polyline points={pts.map((b) => `${x(b[0])},${y(b[1])}`).join(" ")} fill="none" stroke={AI} strokeWidth="2.5" />
      {pts.map((b, i) => <circle key={i} cx={x(b[0])} cy={y(b[1])} r={4 + Math.log10(b[2])} fill={AI} stroke="#121314" strokeWidth="2"><title>{`Said ${(b[0] * 100).toFixed(1)}%, happened ${(b[1] * 100).toFixed(1)}%, on ${b[2].toLocaleString()} laps`}</title></circle>)}
      <text x={S - 10} y={S - 5} textAnchor="end">What BOX-1 said</text>
    </svg>
  );
}
export { Tyre };

const CSS = `
.fig.ink { background: var(--text); color: #fff; padding: 26px 28px; } .fig.ink b, .fig.ink .h3 { color: #fff; } .fig.ink .fig-h p { color: #cecece; font-size: 15.5px; margin-top: 5px; max-width: 46em; line-height: 1.45; } .fig.ink svg { display: block; width: 100%; height: auto; touch-action: pan-y; } .fig.ink figcaption { color: #cecece; font-size: 15px; min-height: 3em; } .fig.ink figcaption b { color: #fff; }
.fig.ink text, .ink text { fill: #cecece; font-size: 13.5px; font-family: var(--font); font-variant-numeric: tabular-nums; } .fig.ink .nm { fill: #fff; font-weight: 620; font-size: 14.5px; }
.seg.dark { background: rgb(255 255 255 / .12); } .seg.dark button { color: #e2e2e2; } .seg.dark button:hover { color: #fff; } .seg.dark button.on { color: var(--text); }
.scs { display: grid; gap: 4px; } .scs > div { display: grid; grid-template-columns: 190px minmax(0, 1fr) 54px; gap: 18px; align-items: center; min-height: 50px; } .scs span { color: #cecece; font-weight: 500; font-size: 17px; } .scs > div > div { position: relative; height: 100%; min-height: 50px; background: linear-gradient(rgb(255 255 255 / .16), rgb(255 255 255 / .16)) center / 100% 1px no-repeat; } .scs u { position: absolute; top: 50%; height: 12px; margin-top: -6px; border-radius: 6px; background: rgb(170 170 168 / .32); } .scs i { position: absolute; top: 50%; width: 20px; height: 20px; margin: -10px 0 0 -10px; border-radius: 50%; background: #fff; } .scs b { font-size: 25px; font-weight: 720; letter-spacing: -.04em; text-align: right; } .scs b { color: #cecece; } .scs .me span, .scs .me b { color: #fff; font-weight: 700; } .scs i { background: #a5a5a3; } .scs .me i { background: #fff; } .scs .me u { background: rgb(255 255 255 / .55); }
.brs { display: grid; gap: 11px; } .brs > div { display: grid; grid-template-columns: minmax(120px, 210px) minmax(0, 1fr) 48px; gap: 14px; align-items: center; font-size: 15px; line-height: 1.3; } .brs > div > div { height: 16px; } .brs i { display: block; height: 100%; min-width: 3px; border-radius: 0 4px 4px 0; } .brs b { text-align: right; }
@media (max-width: 720px) { .fig.ink { padding: 20px 16px; } .scs > div { grid-template-columns: minmax(0, 1fr) auto; gap: 0 12px; padding: 6px 0; } .scs > div > div { grid-column: 1 / -1; grid-row: 2; min-height: 34px; } .brs > div { grid-template-columns: minmax(0, 1fr) auto; gap: 4px 10px; } .brs > div > div { grid-column: 1 / -1; grid-row: 2; height: 12px; } }
`;
