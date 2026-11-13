import { useState } from "react";
import { Link, loadIndex, useAsync } from "../lib";
import { Info, Loading, TrackThumb, Tyre } from "../components";

export default function Races() {
  const idx = useAsync(loadIndex, []);
  const years = [...new Set((idx.data ?? []).map((r) => r.year))].sort((a, b) => b - a);
  const [year, setYear] = useState<number | null>(null);
  const y = year ?? years[0];
  if (!idx.data) return <Loading />;
  const list = idx.data.filter((r) => r.year === y).sort((a, b) => a.round - b.round);
  return (
    <div className="wrap" style={{ paddingTop: 52, paddingBottom: 40 }}>
      <style>{CSS}</style>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "end", gap: 16, flexWrap: "wrap" }}>
        <h1 className="h1" style={{ margin: 0, fontSize: "clamp(56px, 7vw, 100px)" }}>Races</h1>
        <div className="seg" role="tablist" aria-label="Season">{years.map((v) => <button key={v} role="tab" aria-selected={v === y} className={v === y ? "on" : ""} onClick={() => setYear(v)}>{v}</button>)}</div>
      </div>
      <p className="lead" style={{ marginTop: 12, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        {idx.data.length} races rebuilt from OpenF1 timing data. Watch a replay with the AI calling pit stops, or play it yourself.
        <Info title="Which races are in the test set?">The {Math.max(...years)} season is held out: the AI never trained on those races, so it's the fairest place to judge it. Earlier seasons were used for training.</Info>
      </p>
      <div className="cal">
        {list.map((r) => (
          <div key={r.id} className="cal-row">
            <span className="cal-rd" aria-label={`Round ${r.round}`}>{String(r.round).padStart(2, "0")}</span>
            <Link to={`/watch/${r.id}`} className="cal-map" aria-label={`Watch ${r.name}`}><TrackThumb track={r.track} color="var(--text)" size={64} /></Link>
            <div className="cal-main">
              <Link to={`/watch/${r.id}`} className="cal-name">{r.name.replace(" Grand Prix", "")}</Link>
              <div className="cal-meta">{new Date(r.date).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · {r.laps} laps{r.stops != null && <> · {r.stops.toFixed(1)} stops avg</>}</div>
            </div>
            <div className="cal-win">{r.winner && <><i style={{ background: r.winner.color }} /><b>{r.winner.code}</b><span>won</span></>}</div>
            <div className="cal-tags">
              {r.sc > 0 && <span className="tag amber">SC</span>}
              {r.vsc > 0 && <span className="tag amber">VSC</span>}
              {r.red && <span className="tag red">Red</span>}
              {r.wet && <Tyre c="I" title="Wet running" />}
            </div>
            <div className="cal-go">
              <Link to={`/watch/${r.id}`} className="btn ghost sm">Watch</Link>
              <Link to={`/play?race=${r.id}`} className="btn you sm">Play</Link>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const CSS = `
.cal { margin-top: 34px; border-top: 1px solid var(--line-2); }
.cal-row { position: relative; display: grid; grid-template-columns: 96px 76px minmax(0, 1fr) 110px 150px auto; gap: 20px; align-items: center; padding: 16px 8px; border-bottom: 1px solid var(--line); transition: background .15s; }
.cal-row::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: var(--you); transform: scaleY(0); transition: transform .2s var(--ease); }
.cal-row:hover { background: var(--s1); }
.cal-row:hover::before { transform: scaleY(1); }
.cal-rd { font-family: var(--display); font-stretch: var(--wide); font-weight: 800; font-size: 46px; line-height: 1; color: transparent; -webkit-text-stroke: 1.2px var(--line-3); font-variant-numeric: tabular-nums; }
.cal-row:hover .cal-rd { -webkit-text-stroke-color: var(--you); }
.cal-map { display: grid; place-items: center; opacity: .85; }
.cal-name { font-family: var(--display); font-stretch: var(--wide); font-weight: 800; font-size: 26px; line-height: 1.05; text-transform: uppercase; letter-spacing: -.01em; }
.cal-name:hover { color: var(--you); }
.cal-meta { color: var(--dim); font-size: 14px; margin-top: 4px; }
.cal-win { display: flex; align-items: center; gap: 8px; }
.cal-win i { width: 4px; height: 22px; }
.cal-win b { font-family: var(--display); font-stretch: var(--cond); font-weight: 800; font-size: 19px; letter-spacing: .05em; }
.cal-win span { color: var(--dim); font-size: 13px; }
.cal-tags { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.cal-go { display: flex; gap: 8px; }
@media (max-width: 900px) {
  .cal-row { grid-template-columns: 52px minmax(0, 1fr) auto; gap: 6px 14px; padding: 14px 4px; }
  .cal-rd { font-size: 30px; }
  .cal-map, .cal-tags { display: none; }
  .cal-name { font-size: 20px; }
  .cal-win { grid-column: 2; grid-row: 2; }
  .cal-go { grid-column: 2 / -1; grid-row: 3; }
}
`;
