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
      <div className="eyebrow">{idx.data.length} races from OpenF1</div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "end", gap: 16, flexWrap: "wrap", marginTop: 12 }}>
        <h1 className="h2" style={{ margin: 0 }}>Pick a race</h1>
        <div className="seg" role="tablist" aria-label="Season">{years.map((v) => <button key={v} role="tab" aria-selected={v === y} className={v === y ? "on" : ""} onClick={() => setYear(v)}>{v}</button>)}</div>
      </div>
      <p className="lead" style={{ marginTop: 12, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        Watch a replay with the AI calling pit stops, or play it yourself.
        <Info title="Which races are in the test set?">The {Math.max(...years)} season is held out: the AI never trained on those races, so it's the fairest place to judge it. Earlier seasons were used for training.</Info>
      </p>
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", marginTop: 28 }}>
        {list.map((r) => (
          <div key={r.id} className="panel rcard">
            <Link to={`/watch/${r.id}`} className="rc-map" aria-label={`Watch ${r.name}`}><TrackThumb track={r.track} color={r.winner?.color} size={88} /></Link>
            <div style={{ minWidth: 0 }}>
              <div className="dim" style={{ fontSize: 12.5 }}>Round {r.round} · {new Date(r.date).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · {r.laps} laps</div>
              <div className="display" style={{ fontSize: 19, lineHeight: 1.2, marginTop: 3 }}>{r.name.replace(" Grand Prix", "")}</div>
              <div className="muted" style={{ fontSize: 13, marginTop: 8, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                {r.winner && <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><span style={{ width: 8, height: 8, borderRadius: 2, background: r.winner.color }} />{r.winner.code} won</span>}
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
.rcard:hover { border-color: var(--line-2); transform: translateY(-2px); }
.rc-map { display: grid; place-items: center; border-radius: 12px; background: rgba(255,255,255,.025); aspect-ratio: 1; }
`;
