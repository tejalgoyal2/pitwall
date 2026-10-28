import { useState } from "react";
import { Link, loadIndex, useAsync } from "../lib";
import { Loading, TrackThumb, Tyre } from "../components";

export default function Races() {
  const idx = useAsync(loadIndex, []);
  const years = [...new Set((idx.data ?? []).map((r) => r.year))].sort((a, b) => b - a);
  const [year, setYear] = useState<number | null>(null);
  const y = year ?? years[0];
  if (!idx.data) return <Loading />;
  const list = idx.data.filter((r) => r.year === y).sort((a, b) => a.round - b.round);
  return (
    <div className="wrap" style={{ paddingTop: 36 }}>
      <div className="eyebrow">Replay library · {idx.data.length} races from OpenF1</div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "end", gap: 16, flexWrap: "wrap", marginTop: 8 }}>
        <h1 className="h2" style={{ margin: 0 }}>Pick a race</h1>
        <div className="seg">{years.map((v) => <button key={v} className={v === y ? "on" : ""} onClick={() => setYear(v)}>{v}</button>)}</div>
      </div>
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", marginTop: 20 }}>
        {list.map((r) => (
          <div key={r.id} className="panel" style={{ padding: 16, display: "grid", gridTemplateColumns: "84px 1fr", gap: 16 }}>
            <TrackThumb track={r.track} color={r.winner?.color} size={84} />
            <div style={{ minWidth: 0 }}>
              <div className="mono dim" style={{ fontSize: 11 }}>ROUND {r.round} · {new Date(r.date).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · {r.laps} LAPS</div>
              <div className="display" style={{ fontWeight: 800, fontSize: 22, lineHeight: 1.05, marginTop: 2 }}>{r.name}</div>
              <div className="mono muted" style={{ fontSize: 11, marginTop: 6, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                {r.winner && <span style={{ display: "inline-flex", gap: 5, alignItems: "center" }}><span style={{ width: 8, height: 8, background: r.winner.color }} />{r.winner.code} won</span>}
                {r.stops != null && <span>· {r.stops.toFixed(1)} stops avg (top 10)</span>}
                {r.sc > 0 && <span className="tag amber" style={{ height: 18 }}>{r.sc} SC LAPS</span>}
                {r.vsc > 0 && <span className="tag amber" style={{ height: 18 }}>VSC</span>}
                {r.red && <span className="tag red" style={{ height: 18 }}>RED</span>}
                {r.wet && <Tyre c="I" title="Wet running" />}
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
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
