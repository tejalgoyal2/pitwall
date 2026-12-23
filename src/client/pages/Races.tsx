import { useMemo, useState } from "react";
import { Link, loadIndex, plural, shortName, useAsync } from "../lib";
import { Info, Loading, TrackThumb } from "../components";

const FILTERS = [["all", "All races"], ["sc", "Safety car"], ["wet", "Rain"], ["red", "Red flag"]] as const;

export default function Races() {
  const idx = useAsync(loadIndex, []).data, [year, setYear] = useState<number | null>(null), [f, setF] = useState<(typeof FILTERS)[number][0]>("all");
  const years = useMemo(() => [...new Set((idx ?? []).map((r) => r.year))].sort((a, b) => b - a), [idx]), y = year ?? years[0];
  if (!idx) return <Loading label="Loading the calendar" />;
  const list = idx.filter((r) => r.year === y && (f === "all" || (f === "sc" ? r.sc + r.vsc > 0 : r[f]))).sort((a, b) => a.round - b.round);
  return (
    <div className="wrap page">
      <style>{CSS}</style>
      <h1 className="h1">Races</h1>
      <p className="lead" style={{ marginTop: 18 }}>{idx.length} Grands Prix, rebuilt lap by lap. Watch one with BOX-1 calling the stops, or run a car through it yourself.{y === years[0] && <> BOX-1 has never seen {y}.<Info title="Why that matters">It learned from 2023 to 2025 and is tested on {y}. That makes these the fairest races to judge it on.</Info></>}</p>
      <div className="rc-bar">
        <div className="seg" role="group" aria-label="Season">{years.map((v) => <button key={v} aria-pressed={v === y} className={v === y ? "on" : ""} onClick={() => setYear(v)}>{v}</button>)}</div>
        <div className="seg" role="group" aria-label="Show">{FILTERS.map(([k, l]) => <button key={k} aria-pressed={k === f} className={k === f ? "on" : ""} onClick={() => setF(k)}>{l}</button>)}</div>
      </div>
      {!list.length && <p className="lead">None in {y}. Try another season.</p>}
      <ul className="rc">
        {list.map((r) => (
          <li key={r.id} style={{ ["--w" as any]: r.winner?.color ?? "var(--dim)" }}>
            <Link to={`/watch/${r.id}`} className="rc-map" aria-label={`Watch the ${r.year} ${r.name}`}><TrackThumb track={r.track} size="100%" width={26} /></Link>
            <div className="rc-t"><Link to={`/watch/${r.id}`} className="rc-n">{shortName(r.name)}</Link><Link to={`/play?race=${r.id}`} className="btn ghost sm">Play</Link></div>
            <p>{r.winner && <><i />{r.winner.code} won. </>}{plural(r.laps, "lap")}{r.sc > 0 ? ", safety car" : r.vsc > 0 ? ", virtual safety car" : ""}{r.wet ? ", rain" : ""}{r.red ? ", red flag" : ""}.</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

const CSS = `
.rc-bar { display: flex; gap: 12px 24px; flex-wrap: wrap; margin: 34px 0 44px; }
.rc { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(255px, 1fr)); gap: 54px 44px; }
.rc-map { display: block; height: 178px; color: var(--text); transition: color var(--quick), transform 420ms cubic-bezier(.2, 0, 0, 1); } .rc-map svg { display: block; } .rc li:hover .rc-map { color: var(--w); transform: scale(1.04); }
.rc-t { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-top: 18px; } .rc-n { font-weight: 700; font-size: 23px; letter-spacing: -.032em; line-height: 1.12; }
.rc p { color: var(--muted); font-size: 15px; margin-top: 2px; } .rc p i { display: inline-block; width: 11px; height: 11px; border-radius: 3px; background: var(--w); margin-right: 7px; }
@media (max-width: 560px) { .rc { grid-template-columns: minmax(0, 1fr); gap: 44px; } .rc-map { height: 150px; } }
`;
