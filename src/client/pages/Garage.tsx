import { useMemo, useState } from "react";
import type { Car, Compound } from "../../shared/types";
import { COMPOUND_COLOR, COMPOUND_NAME } from "../../shared/types";
import { Link, loadIndex, loadPack, useAsync } from "../lib";
import { CompoundPicker, Info } from "../components";
import { CarStage } from "../hero/CarStage";

const VIEWS = [
  { k: "three-quarter", l: "¾" },
  { k: "side", l: "Side" },
  { k: "front", l: "Front" },
  { k: "top", l: "Top" },
] as const;

/** Every car on the grid since 2023, built in code and painted by a shader. */
export default function Garage() {
  const idx = useAsync(loadIndex, []);
  const years = useMemo(() => [...new Set((idx.data ?? []).map((r) => r.year))].sort((a, b) => b - a), [idx.data]);
  const [year, setYear] = useState<number | null>(null);
  const y = year ?? years[0];
  // the last race of the season has the final line-up
  const last = useMemo(() => (idx.data ?? []).filter((r) => r.year === y).sort((a, b) => b.round - a.round)[0], [idx.data, y]);
  const pack = useAsync(() => (last ? loadPack(last.id) : Promise.resolve(null)), [last?.id]);
  const teams = useMemo(() => {
    const m = new Map<string, Car[]>();
    for (const c of pack.data?.cars ?? []) m.set(c.team, [...(m.get(c.team) ?? []), c]);
    return [...m.entries()].map(([team, cars]) => ({ team, cars: cars.sort((a, b) => (a.result.pos ?? 99) - (b.result.pos ?? 99)), best: Math.min(...cars.map((c) => c.result.pos ?? 99)) }))
      .sort((a, b) => a.best - b.best);
  }, [pack.data]);
  const [team, setTeam] = useState<string | null>(null);
  const [di, setDi] = useState(0);
  const [tyre, setTyre] = useState<Compound>("S");
  const [view, setView] = useState<"three-quarter" | "side" | "front" | "top">("three-quarter");
  const [pair, setPair] = useState(false);
  const t = teams.find((x) => x.team === team) ?? teams[0];
  const car = t?.cars[Math.min(di, t.cars.length - 1)];
  const spec = (c: Car, i: number) => ({ team: c.team, color: c.color, year: y, number: c.n, tyre: COMPOUND_COLOR[tyre], tcam: (i === 0 ? "black" : "yellow") as "black" | "yellow" });
  const stageCars = !t || !car ? [] : pair
    ? t.cars.slice(0, 2).map((c, i) => ({ spec: spec(c, i), plate: { title: c.code, sub: `#${c.n}`, color: c.color } }))
    : [{ spec: spec(car, t.cars.indexOf(car)) }];

  return (
    <div className="wrap garage" style={{ paddingTop: 40, paddingBottom: 48 }}>
      <style>{GARAGE_CSS}</style>
      <div className="g-head">
        <div>
          <h1 className="h1" style={{ fontSize: "clamp(52px, 7vw, 96px)" }}>Garage</h1>
          <p className="lead" style={{ marginTop: 12, maxWidth: 620 }}>Every team on the grid since 2023, on one car modelled in Blender from a script and painted live in your browser. Drag to walk round it.</p>
        </div>
        <div className="seg" role="tablist" aria-label="Season">{years.map((v) => <button key={v} className={v === y ? "on" : ""} onClick={() => { setYear(v); setTeam(null); setDi(0); }}>{v}</button>)}</div>
      </div>

      <div className="g-teams" role="listbox" aria-label="Team">
        {teams.map((x) => (
          <button key={x.team} role="option" aria-selected={x === t} className={`g-team${x === t ? " on" : ""}`} style={{ ["--team" as any]: x.cars[0].color }} onClick={() => { setTeam(x.team); setDi(0); }}>
            <i />{x.team.replace(" F1 Team", "")}
          </button>
        ))}
      </div>

      <div className="g-stage">
        {stageCars.length > 0 && <CarStage cars={stageCars} view={view} height="min(66vh, 620px)" boxes={pair} reflect />}
        {car && t && (
          <div className="g-card">
            <div className="g-num" style={{ color: car.color }}>{pair ? t.cars.slice(0, 2).map((c) => c.n).join(" · ") : car.n}</div>
            <div className="display" style={{ fontSize: 26, lineHeight: 1.1 }}>{t.team}</div>
            {!pair && <div className="muted" style={{ fontSize: 15 }}>{car.name}</div>}
            <div className="dim" style={{ fontSize: 13, marginTop: 6 }}>{y} season · {last?.name.replace(" Grand Prix", " GP")}: {t.cars.map((c) => `${c.code} P${c.result.pos ?? "—"}`).join(", ")}</div>
          </div>
        )}
      </div>

      <div className="g-ctl">
        {t && t.cars.length > 1 && (
          <div>
            <div className="g-lbl">Driver</div>
            <div className="seg">
              {t.cars.map((c, i) => <button key={c.n} className={!pair && i === di ? "on" : ""} onClick={() => { setDi(i); setPair(false); }}>{c.code}</button>)}
              <button className={pair ? "on" : ""} onClick={() => setPair(true)}>Both</button>
            </div>
          </div>
        )}
        <div>
          <div className="g-lbl">Tyres <Info title="Tyre compounds">The coloured sidewall stripe tells you the compound: red Soft, yellow Medium, white Hard, green Intermediate, blue Wet.</Info></div>
          <CompoundPicker value={tyre} onChange={setTyre} />
        </div>
        <div>
          <div className="g-lbl">View</div>
          <div className="seg">{VIEWS.map((v) => <button key={v.k} className={view === v.k ? "on" : ""} onClick={() => setView(v.k)}>{v.l}</button>)}</div>
        </div>
        {car && <Link to={`/play?race=${last?.id}&driver=${car.code}`} className="btn you" style={{ marginLeft: "auto" }}>Race this car <span className="arr">→</span></Link>}
      </div>

      <div className="g-notes">
        <div>
          <div className="h3">Modelled from a script</div>
          <p>A Python script drives Blender: the body is lofted through twenty designed cross-sections, the cockpit and sidepod inlets are cut in, and every wing is a real aerofoil swept along its span. The rear wing's tips roll down into the endplates.</p>
        </div>
        <div>
          <div className="h3">Painted by a shader</div>
          <p>The model has no colours. A few numbers per team (a two-tone split, a fade, a rising side flash, a nose tip) become paint from each pixel's position on the car, under a clear coat. Tyres carry the {COMPOUND_NAME[tyre].toLowerCase()} compound on the sidewall.</p>
        </div>
        <div>
          <div className="h3">Light baked in</div>
          <p>Blender's path tracer bakes ambient occlusion into the vertices, so the undercut and cockpit stay dark without extra GPU work. The studio you see reflected in the paint is generated too: a softbox and strip lights, no photos.</p>
        </div>
      </div>
    </div>
  );
}

const GARAGE_CSS = `
.g-head { display: flex; justify-content: space-between; align-items: flex-end; gap: 20px; flex-wrap: wrap; }
.g-teams { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 26px; padding-top: 14px; border-top: 3px solid var(--text); }
.g-team { display: inline-flex; gap: 8px; align-items: center; height: 36px; padding: 0 12px; border: 1px solid var(--line-2); background: var(--s1); border-radius: 2px; cursor: pointer; font-family: var(--display); font-stretch: var(--cond); font-weight: 700; font-size: 16px; letter-spacing: .02em; color: var(--text); transition: border-color .15s, background .15s; }
.g-team i { width: 10px; height: 10px; border-radius: 50%; background: var(--team); }
.g-team:hover { border-color: var(--text); }
.g-team.on { background: var(--text); color: var(--bg); border-color: var(--text); }
.g-stage { position: relative; margin-top: 8px; }
.g-stage .car-stage { cursor: grab; }
.g-stage .car-stage:active { cursor: grabbing; }
.g-card { position: absolute; left: 0; top: 18px; max-width: 320px; pointer-events: none; }
.g-num { font-family: var(--display); font-stretch: var(--cond); font-weight: 800; font-size: clamp(64px, 9vw, 120px); line-height: .85; letter-spacing: -.01em; }
.g-ctl { display: flex; gap: 28px; flex-wrap: wrap; align-items: flex-end; padding: 16px 0; border-top: 1px solid var(--line-2); border-bottom: 1px solid var(--line-2); }
.g-lbl { font-size: 13px; font-weight: 600; color: var(--muted); margin-bottom: 8px; display: flex; gap: 6px; align-items: center; }
.g-notes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 28px; margin-top: 30px; }
.g-notes p { color: var(--muted); font-size: 15px; line-height: 1.6; margin: 6px 0 0; }
@media (max-width: 820px) {
  .g-card { position: static; margin-top: 10px; }
  .g-notes { grid-template-columns: 1fr; }
  .g-ctl .btn { margin-left: 0 !important; }
}
`;
