import { useMemo, useState } from "react";
import { Link, loadIndex, plural, shortName, useAsync } from "../lib";
import { Info, Loading } from "../components";

const slug = (c: string) => c.toLowerCase().replace(/[^a-z0-9]+/g, "-");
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
      <p className="lead" style={{ marginTop: 18 }}>Pick the one you're still annoyed about. Watch it with BOX-1 making the calls, or take a car and do it properly yourself.{y === years[0] && <> BOX-1 has never seen a {y} race.<Info title="Why that matters">It learned from 2023 to 2025. On {y} it can't be remembering anything, so these are the fairest races to judge it on.</Info></>}</p>
      <div className="rc-bar">
        <div className="seg" role="group" aria-label="Season">{years.map((v) => <button key={v} aria-pressed={v === y} className={v === y ? "on" : ""} onClick={() => setYear(v)}>{v}</button>)}</div>
        <div className="seg" role="group" aria-label="Show">{FILTERS.map(([k, l]) => <button key={k} aria-pressed={k === f} className={k === f ? "on" : ""} onClick={() => setF(k)}>{l}</button>)}</div>
      </div>
      {!list.length && <p className="lead">None in {y}. A quiet year for it.</p>}
      <ul className="rc">
        {list.map((r, i) => (
          <li key={r.id} style={{ ["--w" as any]: r.winner?.color ?? "var(--dim)" }}>
            <Link to={`/watch/${r.id}`} className="rc-map" aria-label={`Watch the ${r.year} ${r.name}`}><img src={`/circuits/${slug(r.circuit)}.webp`} alt="" loading={i < 6 ? "eager" : "lazy"} decoding="async" /></Link>
            <div className="rc-t"><Link to={`/watch/${r.id}`} className="rc-n">{shortName(r.name)}</Link><Link to={`/play?race=${r.id}`} className="btn ghost sm">Play</Link></div>
            <p>{r.winner && <><i />{r.winner.code} won. </>}{plural(r.laps, "lap")}{r.sc > 0 ? ", safety car" : r.vsc > 0 ? ", virtual safety car" : ""}{r.wet ? ", rain" : ""}{r.red ? ", red flag" : ""}.</p>
          </li>
        ))}
      </ul>
      <p className="rc-by">The circuit models come from the cars' own GPS and real maps, © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>.</p>
    </div>
  );
}

const CSS = `
.rc-bar { display: flex; gap: 12px 24px; flex-wrap: wrap; margin: 34px 0 44px; }
.rc { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 58px 52px; }
.rc-map { display: flex; align-items: flex-end; height: 236px; transition: transform 420ms cubic-bezier(.2, 0, 0, 1); } .rc-map img { display: block; width: 100%; margin-bottom: -16px; max-height: 100%; object-fit: contain; object-position: 50% 100%; } .rc li:hover .rc-map { transform: translateY(-6px) scale(1.025); }
.rc-t { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-top: 18px; } .rc-n { font-weight: 700; font-size: 23px; letter-spacing: -.032em; line-height: 1.12; }
.rc-by { margin-top: 64px; font-size: 14.5px; color: var(--dim); } .rc-by a { text-decoration: underline; text-underline-offset: 3px; }
.rc p { color: var(--muted); font-size: 15px; margin-top: 2px; } .rc p i { display: inline-block; width: 11px; height: 11px; border-radius: 3px; background: var(--w); margin-right: 7px; }
@media (max-width: 560px) { .rc { grid-template-columns: minmax(0, 1fr); gap: 44px; } .rc-map { height: 150px; } }
`;
