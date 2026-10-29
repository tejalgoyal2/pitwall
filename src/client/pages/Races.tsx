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
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", marginTop: 28 }}>
        {list.map((r) => (
          <div key={r.id} className="panel rcard">
            <Link to={`/watch/${r.id}`} className="rc-map" aria-label={`Watch ${r.name}`}><TrackThumb track={r.track} color="var(--text)" size={88} /></Link>
            <div style={{ minWidth: 0 }}>
              <div className="dim" style={{ fontSize: 14 }}>Round {r.round} · {new Date(r.date).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · {r.laps} laps</div>
              <div className="display" style={{ fontSize: 24, lineHeight: 1.1, marginTop: 3, textTransform: "uppercase" }}>{r.name.replace(" Grand Prix", "")}</div>
              <div className="muted" style={{ fontSize: 13, marginTop: 8, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                {r.winner && <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><span style={{ width: 4, height: 16, background: r.winner.color }} />{r.winner.code} won</span>}
                {r.stops != null && <span className="dim">· {r.stops.toFixed(1)} stops avg</span>}
              </div>
              <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
                {r.sc > 0 && <span className="tag amber" style={{ height: 22, fontSize: 11.5 }}>Safety car</span>}
                {r.vsc > 0 && <span className="tag amber" style={{ height: 22, fontSize: 11.5 }}>VSC</span>}
                {r.red && <span className="tag red" style={{ height: 22, fontSize: 11.5 }}>Red flag</span>}
                {r.wet && <span className="tag" style={{ height: 22, fontSize: 11.5 }}><Tyre c="I" /> Wet</span>}
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
                <Link to={`/watch/${r.id}`} className="btn ghost sm">Watch</Link>
                <Link to={`/play?race=${r.id}`} className="btn you sm">Play</Link>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const CSS = `
.rcard { padding: 18px; display: grid; grid-template-columns: 92px minmax(0,1fr); gap: 18px; transition: border-color .2s, transform .2s var(--ease); }
.rcard:hover { border-color: var(--text); }
.rc-map { display: grid; place-items: center; aspect-ratio: 1; }
`;
