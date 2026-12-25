import { useEffect, useMemo, useRef, useState } from "react";
import type { RacePack } from "../../shared/types";
import { progressAt } from "../../shared/state";
import { getJSON, Link, loadPack, plural, useAsync } from "../lib";
import { Info, Loading, useRoom } from "../components";
import { CircuitView } from "../three/CircuitView";

interface Facts { key: string; circuit: string; title: string; night: boolean; km: number; climb: number; alt: number[]; race: number; year: number; laps: number; winner: { code: string; team: string; color: string } | null; races: number; safety: number; stops: number; pit: number; passing: number | null }
const loadFacts = () => getJSON<Facts[]>("/data/circuits.json"), slug = (c: string) => c.toLowerCase().replace(/[^a-z0-9]+/g, "-");

/** What people call the place, and what a fan would tell you about it. */
const PLACES: Record<string, [name: string, note: string]> = {
  melbourne: ["Melbourne", "A public park with a lake in it. For one weekend a year, the joggers lose."],
  shanghai: ["Shanghai", "The first corner keeps going until you start to wonder if you missed the exit."],
  suzuka: ["Suzuka", "The only track here that crosses over itself. Ask a driver for their favourite and you'll hear this one a lot."],
  miami: ["Miami", "It runs around a football stadium, mostly through the car park. It works better than it sounds."],
  montreal: ["Montreal", "Long straights, big stops, and the Wall of Champions waiting at the last corner."],
  monaco: ["Monaco", "Nobody overtakes here. Lose a place in the pits and it's gone for good."],
  catalunya: ["Barcelona", "Every team has tested here so often that there are no secrets left. The tyres still suffer."],
  spielberg: ["Spielberg", "A lap takes just over a minute, most of it uphill or down. Not much time to think about strategy."],
  silverstone: ["Silverstone", "Fast corners that punish tyres, and British weather to punish everyone else."],
  spa: ["Spa", "Seven kilometres long. It can be raining at one end and dry at the other, which is a fun call to make."],
  hungaroring: ["Budapest", "People call it Monaco without the walls. If you can't pass on the track, you pass in the pits."],
  zandvoort: ["Zandvoort", "A track through sand dunes, with two corners banked like a bowl."],
  monza: ["Monza", "Flat out for most of the lap. One stop is normal, and if you're in red the crowd forgives you anything."],
  madrid: ["Madrid", "New for 2026, so nobody turned up with a notebook."],
  baku: ["Baku", "An old town at one end, two kilometres flat out at the other. Bring a plan for the safety car."],
  sepang: ["Sepang", "Two huge straights back to back with one grandstand between them. Heat first, then a storm."],
  singapore: ["Singapore", "Hot, humid and close to two hours long, with a wall on both sides."],
  austin: ["Austin", "It starts with a climb to a corner you can't see. The rest borrows from everyone's greatest hits."],
  sakhir: ["Bahrain", "The tarmac is rough on rear tyres, so new ones are worth a lot here."],
  jeddah: ["Jeddah", "A street track, only very fast, and you can't see around most of it."],
  imola: ["Imola", "Old, narrow and hard to pass on. A stop costs more here than almost anywhere."],
  mexico: ["Mexico City", "It's 2,200 metres up. The air is so thin that the cars struggle to stay cool."],
  interlagos: ["São Paulo", "Short, steep and never boring. If a race is going to go sideways, it'll be this one."],
  vegas: ["Las Vegas", "Cold tyres at night, on a road that goes back to being traffic by morning."],
  lusail: ["Qatar", "Long, fast corners that eat tyres. Every race here since 2023 has had a safety car."],
  yas: ["Abu Dhabi", "The last race of the year. It starts at sunset and ends under the lights."],
};
const passing = (p: number) => (p < .3 ? "Almost never" : p < .7 ? "Hard" : p < .95 ? "Harder than most" : p < 1.3 ? "Average" : "Easier than most");
/** seconds on the page for one lap: watching from above, and riding along */ const LAP = { above: 26, ride: 48 };

export default function Circuits() {
  const all = useAsync(loadFacts, []), [key, setKey] = useState(() => new URLSearchParams(location.search).get("c") ?? "monaco"), c = all.data?.find((x) => x.key === key) ?? all.data?.[5] ?? null, [name, note] = PLACES[c?.key ?? ""] ?? ["", ""];
  const [ride, setRide] = useState(false), pack = useAsync(() => (c ? loadPack(c.race) : Promise.resolve(null)), [c?.race]).data, strip = useRef<HTMLDivElement>(null);
  useRoom(!c ? null : c.night || ride ? "#121314" : "#f3f3f2", c?.night || ride ? "#ffffff" : "#121314");
  const pick = (k: string) => { setRide(false); setKey(k); history.replaceState(null, "", `/circuits?c=${k}`); };
  useEffect(() => { const el = strip.current?.querySelector<HTMLElement>("[aria-pressed=true]"); if (el && strip.current) strip.current.scrollTo({ left: el.offsetLeft - strip.current.clientWidth / 2 + el.clientWidth / 2, behavior: "smooth" }); }, [key, !!all.data]);
  const step = (d: number) => { const l = all.data; if (l && c) pick(l[(l.indexOf(c) + d + l.length) % l.length].key); }, steps = useRef(step); steps.current = step;
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) return; if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); steps.current(e.key === "ArrowRight" ? 1 : -1); } };
    addEventListener("keydown", on); return () => removeEventListener("keydown", on);
  }, []);
  if (!c || !all.data) return <Loading label="Loading the circuits" />;
  return (
    <section className={`room cc${c.night ? " night" : ""}${ride ? " ride" : ""}`} data-room style={{ ["--room" as any]: c.night ? "#121314" : "#f3f3f2", ["--on" as any]: c.night ? "#fff" : "#121314" }}>
      <style>{CSS}</style>
      <div className="cc-map">{pack && pack.id === c.race && <Model key={pack.id} pack={pack} facts={c} ride={ride} />}</div>
      <div className="wrap cc-in">
        <div className="cc-t">
          <h1 className="h1">{name}</h1>
          <p className="cc-full">{c.title}</p>
          <p className="cc-note">{note}</p>
          <dl>
            <div><dt>One lap</dt><dd className="num">{c.km.toFixed(1)} km</dd></div><div><dt>The race</dt><dd className="num">{plural(c.laps, "lap")}</dd></div>
            <div><dt>A stop costs</dt><dd className="num">{c.pit.toFixed(0)} s</dd></div>
            <div><dt>Stops per car</dt><dd className="num">{c.stops.toFixed(1)}</dd></div><div><dt>Safety car or red flag</dt><dd className="num">{c.safety} of {plural(c.races, "race")}</dd></div>
            {c.passing != null && <div><dt>Overtaking<Info title="How we know">Overtakes in 2023 to 2025 at this circuit, against what the gaps and the pace of the cars would normally lead to. Here it's {c.passing.toFixed(2)} times the usual.</Info></dt><dd>{passing(c.passing)}</dd></div>}
          </dl>
          <div className="cc-go"><button className="btn" onClick={() => setRide((r) => !r)}>{ride ? "Back to the model" : "Ride a lap"}</button><Link to={`/play?race=${c.race}`} className="btn pit">Race here</Link></div>
          <p className="cc-last cc-how">Drag to turn it, ⌘ or Ctrl and scroll to zoom.</p>
          {c.winner && <p className="cc-last"><Link to={`/watch/${c.race}`} className="link">Watch the {c.year} race</Link>, won by {pack?.cars.find((x) => x.code === c.winner!.code)?.name ?? c.winner.code}.</p>}
        </div>
      </div>
      <div className="cc-strip" ref={strip} role="group" aria-label="Circuit">{all.data.map((x) => <button key={x.key} aria-pressed={x === c} onClick={() => pick(x.key)}><img src={`/circuits/${slug(x.circuit)}.webp`} alt="" loading="lazy" decoding="async" />{PLACES[x.key]?.[0] ?? x.circuit}</button>)}</div>
    </section>
  );
}

/** When to start riding: the start of a green lap with clear road behind the car, so nobody sits between it and the camera, and someone to chase. */
function clearLap(pack: RacePack, ci: number) {
  const mine = pack.cars[ci].x, all = pack.cars.flatMap((c, i) => (i === ci ? [] : c.x.filter((v): v is number => v != null))); let best = pack.lead[2] ?? 200, score = -1e9;
  for (let l = 3; l < pack.laps - 3; l++) {
    const a = mine[l - 1], b = mine[l]; if (a == null || b == null || pack.status[l] !== "G" || pack.status[l + 1] !== "G" || b - a > pack.medLap * 1.04) continue;
    const behind = Math.min(...[a, b].map((t) => Math.min(20, ...all.filter((v) => v > t).map((v) => v - t)))), ahead = Math.min(20, ...all.filter((v) => v <= a).map((v) => a - v));
    const sc = Math.min(behind, 4) * 3 - Math.abs(ahead - 2); if (sc > score) { score = sc; best = a; }
  }
  return best;
}

/** The model, with the last race here running on it. Riding, you sit behind the car that won. */
function Model({ pack, facts, ride }: { pack: RacePack; facts: Facts; ride: boolean }) {
  const start = pack.lead[2] ?? 200, t = useRef(start), hero = Math.max(0, pack.cars.findIndex((c) => c.result.pos === 1)), rate = useRef(pack.medLap / LAP.above), dot = useRef<SVGCircleElement>(null), at = useRef<HTMLElement>(null), mode = useRef(ride); mode.current = ride;
  useEffect(() => { if (ride) t.current = clearLap(pack, hero); }, [ride, pack, hero]);
  const cars = useMemo(() => pack.cars.map((c, ci) => ({ key: `c${ci}`, ci, color: c.color, label: ride && ci === hero ? c.code : undefined, size: 1.15 })), [pack, hero, ride]), H = 46, top = Math.max(12, ...facts.alt), y = (v: number) => H - 4 - v / top * (H - 12), xy = facts.alt.map((v, i) => `${(i / (facts.alt.length - 1) * 300).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  useEffect(() => {
    let raf = 0, last = performance.now();
    const tick = (n: number) => {
      raf = requestAnimationFrame(tick); const dt = Math.min(100, n - last) / 1000; last = n; rate.current += (pack.medLap / (mode.current ? LAP.ride : LAP.above) - rate.current) * Math.min(1, dt * 2); t.current += dt * rate.current;
      if (t.current > (pack.lead[pack.laps - 3] ?? 1e9)) t.current = start;
      if (dot.current) { const f = progressAt(pack, hero, t.current).frac, i = f * (facts.alt.length - 1), a = facts.alt[Math.floor(i)], b = facts.alt[Math.min(facts.alt.length - 1, Math.floor(i) + 1)], v = a + (b - a) * (i % 1); dot.current.setAttribute("cx", String(f * 300)); dot.current.setAttribute("cy", String(y(v))); if (at.current) at.current.textContent = `${(f * facts.km).toFixed(1)} km`; }
    };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [pack]);
  return (
    <>
      <CircuitView pack={pack} time={() => t.current} cars={cars} follow={ride ? `c${hero}` : null} />
      <figure className="cc-hill"><figcaption>{ride ? <span>Riding with <b>{pack.cars[hero].name}</b></span> : <span>The lap climbs <b className="num">{facts.climb} m</b></span>}<b className="num" ref={at} /></figcaption>
        <svg viewBox={`0 0 300 ${H}`} preserveAspectRatio="none" role="img" aria-label={`The lap climbs ${facts.climb} metres from its lowest point to its highest`}><polyline points={`0,${H} ${xy} 300,${H}`} className="f" /><polyline points={xy} className="l" /></svg>
        <svg viewBox={`0 0 300 ${H}`} className="d" aria-hidden><circle ref={dot} r="4.5" /></svg></figure>
    </>
  );
}

const CSS = `
.cc { height: 100svh; min-height: 700px; display: flex; flex-direction: column; } .cc:not(.night) { --edge: var(--line-3); }
.cc-map { position: absolute; inset: 34px 0 118px max(27%, calc((100vw - 1320px) / 2 + 360px)); transition: inset 500ms; } .cc.ride .cc-map { inset: 0 0 118px 0; }
.cc-in { position: relative; flex: 1; width: min(1320px, 100%); padding-top: calc(var(--nav) + 22px); pointer-events: none; z-index: 2; } .cc-in a, .cc-in button { pointer-events: auto; }
.cc.ride::before { content: ""; position: absolute; inset: 0 0 auto; height: 120px; z-index: 1; background: linear-gradient(rgb(14 15 16 / .72), transparent); pointer-events: none; }
.cc-t { width: 344px; } .cc.ride .cc-t { padding: 22px 24px 24px; margin-left: -24px; width: 392px; border-radius: 16px; background: rgb(18 19 20 / .86); color: #fff; --edge: rgb(255 255 255 / .45); }
.cc h1 { font-size: clamp(34px, 4.6vw, 70px); white-space: nowrap; } .cc.ride h1 { font-size: 42px; } .cc-full { margin-top: 10px; font-weight: 560; font-size: 17px; } .cc-note { margin-top: 14px; font-size: 17px; line-height: 1.45; opacity: .86; }
.cc dl { display: grid; grid-template-columns: 1fr 1fr; gap: 0 22px; margin: 20px 0 0; } .cc dl > div { border-top: 1px solid var(--edge); padding: 9px 0 10px; } .cc dl .w { grid-column: 1 / -1; } .cc dt { font-size: 14px; opacity: .78; display: flex; gap: 6px; align-items: center; } .cc dd { margin: 1px 0 0; font-weight: 680; font-size: 20px; letter-spacing: -.025em; } .cc.ride dl, .cc.ride .cc-note, .cc.ride .cc-last { display: none; }
.cc-go { display: flex; gap: 10px; margin-top: 18px; } .cc-last { margin-top: 12px; font-size: 15.5px; } .cc-how { font-size: 14px; opacity: .74; }
.cc:not(.night):not(.ride) .btn:not(.pit) { --b: var(--text); --f: #fff; } .cc.ride .btn:not(.pit) { --b: #fff; --f: #121314; }
.cc-hill { position: absolute; right: max(28px, calc((100vw - 1320px) / 2 + 40px)); bottom: 18px; width: 332px; margin: 0; z-index: 2; pointer-events: none; padding: 12px 16px 14px; border-radius: 14px; background: color-mix(in srgb, var(--room) 86%, transparent); } .cc-hill figcaption { display: flex; justify-content: space-between; gap: 12px; font-size: 14px; margin-bottom: 4px; } .cc-hill svg { width: 100%; height: 46px; display: block; overflow: visible; } .cc-hill .d { position: absolute; left: 16px; width: 300px; bottom: 14px; } .cc-hill .f { fill: currentColor; opacity: .14; } .cc-hill .l { fill: none; stroke: currentColor; stroke-width: 1.5; vector-effect: non-scaling-stroke; } .cc-hill circle { fill: var(--pit); stroke: #121314; stroke-width: 1.5; }
.cc.ride .cc-hill { background: rgb(18 19 20 / .86); color: #fff; }
.cc-strip { position: relative; z-index: 3; height: 118px; flex: none; display: flex; overflow-x: auto; scrollbar-width: none; background: #121314; color: #cfcfcd; padding: 0 12px; } .cc-strip button { flex: none; width: 124px; border: 0; background: none; color: inherit; cursor: pointer; font-size: 14.5px; font-weight: 600; letter-spacing: -.015em; padding: 8px 4px 12px; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 4px; border-top: 4px solid transparent; } .cc-strip img { width: 112px; height: 66px; object-fit: contain; transition: transform var(--quick); } .cc-strip button:hover { color: #fff; } .cc-strip button:hover img { transform: translateY(-3px); } .cc-strip button[aria-pressed=true] { color: #fff; border-color: var(--pit); } .cc-strip button:focus-visible { outline-offset: -4px; }
.cc.night .circuit a { filter: none; }
@media (max-width: 900px) { .cc { height: auto; } .cc-map { position: relative; inset: 0 !important; height: 46svh; order: 1; } .cc-in { order: 2; padding-top: 18px; padding-bottom: 26px; } .cc-t { width: auto !important; } .cc-strip { order: 3; } }
`;
