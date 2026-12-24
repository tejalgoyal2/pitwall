import { useEffect, useRef, useState } from "react";
import type { Compound } from "../../shared/types";
import { COMPOUND_NAME } from "../../shared/types";
import { Link, loadIndex, useAsync, useMedia } from "../lib";
import { Tyre, useRoom } from "../components";
import { TEAMS } from "../teams";
import { RoomView } from "../three/RoomView";
import { inkOn, roomFor } from "../three/livery";
import type { Room, ShotName } from "../three/room";

const PARTS: { id: ShotName; name: string; text: string; act?: "flaps" | "apart" }[] = [
  { id: "fwing", name: "Front wing", text: "New for 2026: the front and rear wing flaps lie flat on the straights to cut drag, then stand up again for the corners.", act: "flaps" },
  { id: "wheel", name: "Wheels", text: "The coloured band is the tyre type. In a stop, all four come off and four new ones go on in about two and a half seconds.", act: "apart" },
  { id: "floor", name: "Floor", text: "Most of the car's grip comes from air. Some of it is squeezed under the floor, which pulls the car down onto the track." },
  { id: "cockpit", name: "Cockpit", text: "The titanium hoop is the halo. It protects the driver's head, and it can carry the weight of a bus." },
  { id: "rwing", name: "Rear wing", text: "The biggest source of drag on the car. Opening its flaps on the straights is worth a lot of speed.", act: "flaps" },
];

export default function Garage() {
  const qs = new URLSearchParams(location.search);
  const [ti, setTi] = useState(() => Math.max(0, TEAMS.findIndex((t) => t.team === qs.get("team")))), [di, setDi] = useState(0), [part, setPart] = useState<ShotName | null>(null), [open, setOpen] = useState(false), [apart, setApart] = useState(false), [tyre, setTyre] = useState<Compound>("S"), [busy, setBusy] = useState(false);
  const t = TEAMS[ti], d = t.drivers[di], room = useRef<Room | null>(null), phone = useMedia("(max-width: 900px)"), idx = useAsync(loadIndex, []).data, colour = roomFor(t.team), first = useRef(true);
  useRoom(colour);
  const spec = { team: t.team, code: d.code, n: d.n, tyre };
  const run = async (f: () => Promise<unknown> | undefined) => { if (busy) return; setBusy(true); try { await f(); } finally { setBusy(false); } };
  useEffect(() => { if (first.current) { first.current = false; return; } history.replaceState(null, "", `/garage?team=${encodeURIComponent(t.team)}`); void run(() => room.current?.setCar(spec, "drive")); }, [ti, di]);
  const look = (p: ShotName | null) => { setPart(p); room.current?.shot(p ?? "hero"); if (p !== "fwing" && p !== "rwing" && open) { setOpen(false); room.current?.flaps(false); } if (p !== "wheel" && apart) { setApart(false); room.current?.explode(false); } };
  const reset = () => { if (open) { setOpen(false); room.current?.flaps(false); } if (apart) { setApart(false); room.current?.explode(false); } if (part) look(null); };
  const stop = (c: Compound) => run(async () => { reset(); setTyre(c); room.current?.shot("stop", 700); await room.current?.stop(c); room.current?.shot("hero", 1100); });
  const p = PARTS.find((x) => x.id === part), last = idx?.filter((r) => r.year === 2026).sort((a, b) => b.round - a.round)[0];
  return (
    <section className="room garage" data-room style={{ ["--room" as any]: colour, ["--on" as any]: inkOn(colour) }}>
      <style>{CSS}</style>
      <RoomView car={spec} shot="hero" offset={phone ? [0, .02] : part ? [-.05, .04] : [.10, -.02]} zoom={phone ? 1.12 : 1.14} onRoom={(r) => (room.current = r)} label={`${d.name}'s ${t.short}. Drag to turn it.`} />
      <div className="wrap g-in">
        <div className="g-top">
          <div>
            <h1 className="h1">{t.short}</h1>
            <div className="g-drv" role="group" aria-label="Driver">{t.drivers.map((x, i) => <button key={x.n} aria-pressed={i === di} disabled={busy} onClick={() => setDi(i)}><b className="num">{x.n}</b> {x.name}</button>)}</div>
          </div>
          <div className={`g-part${p ? " open" : ""}`} role="group" aria-label="Look closer">
            <div className="g-parts">{PARTS.map((x) => <button key={x.id} aria-pressed={part === x.id} onClick={() => look(part === x.id ? null : x.id)}>{x.name}</button>)}</div>
            {p && <div key={p.id} className="g-text fade-in"><p>{p.text}</p>
              {p.act === "flaps" && <button className="btn ghost sm" onClick={() => { room.current?.flaps(!open); setOpen(!open); }}>{open ? "Stand the flaps up" : "Lay the flaps flat"}</button>}
              {p.act === "apart" && <button className="btn ghost sm" onClick={() => { room.current?.explode(!apart); setApart(!apart); }}>{apart ? "Put the wheels back" : "Take the wheels off"}</button>}
            </div>}
          </div>
        </div>
        <div className="g-low">
          <div className="g-stop"><span>Pit stop for</span>{(["S", "M", "H", "I", "W"] as Compound[]).map((c) => <button key={c} aria-label={`Pit stop for ${COMPOUND_NAME[c]} tyres`} title={COMPOUND_NAME[c]} aria-pressed={tyre === c} disabled={busy} onClick={() => stop(c)}><Tyre c={c} size="lg" /></button>)}</div>
          <Link to={last ? `/play?race=${last.id}&driver=${d.code}` : "/play"} className="btn">Race this car</Link>
        </div>
        <div className="g-teams" role="group" aria-label="Team">{TEAMS.map((x, i) => <button key={x.team} aria-pressed={i === ti} disabled={busy} onClick={() => { reset(); setDi(0); setTi(i); }}><i style={{ background: roomFor(x.team) }} />{x.short}</button>)}</div>
      </div>
    </section>
  );
}

const CSS = `
.garage { height: 100svh; min-height: 640px; }
.g-in { position: relative; height: 100%; padding-top: calc(var(--nav) + 26px); display: flex; flex-direction: column; pointer-events: none; } .g-in button, .g-in a { pointer-events: auto; }
.g-top { display: flex; justify-content: space-between; gap: 30px; flex: 1; }
.garage h1 { font-size: clamp(38px, 6.6vw, 104px); }
.g-drv { display: flex; gap: 6px 22px; margin-top: 18px; flex-wrap: wrap; } .g-drv button { border: 0; background: none; padding: 6px 0; cursor: pointer; font-size: 18px; font-weight: 540; border-bottom: 3px solid transparent; color: var(--soft); } .g-drv button[aria-pressed=true] { border-color: var(--on); color: var(--on); } .g-drv b { margin-right: 4px; }
.g-part { width: 290px; text-align: right; align-self: flex-start; padding: 12px 0 14px; } @media (min-width: 901px) { .g-part.open { padding: 12px 20px 20px; margin-right: -20px; border-radius: 14px; background: var(--room); } } .g-parts { display: grid; justify-items: end; gap: 2px; }
.g-parts button { border: 0; background: none; cursor: pointer; padding: 6px 0; font-size: 19px; font-weight: 600; letter-spacing: -.02em; color: var(--soft); text-decoration: underline transparent 2.5px; text-underline-offset: 6px; transition: text-decoration-color var(--quick); } .g-parts button:hover, .g-parts button[aria-pressed=true] { color: var(--on); text-decoration-color: var(--on); }
.g-text { margin-top: 18px; display: grid; justify-items: end; gap: 14px; line-height: 1.5; font-weight: 480; }
.g-low { display: flex; justify-content: space-between; align-items: center; gap: 20px; padding-bottom: 22px; }
.g-stop { display: flex; align-items: center; gap: 8px; font-weight: 600; } .g-stop > span { margin-right: 6px; } .g-stop button { border: 0; background: none; padding: 0; border-radius: 50%; cursor: pointer; transition: transform var(--quick); } .g-stop button:hover { transform: scale(1.1); } .g-stop button:disabled { cursor: progress; } .g-stop button[aria-pressed=true] { box-shadow: 0 0 0 3px var(--room), 0 0 0 5.5px var(--on); }
.g-teams { display: flex; margin: 0 calc(50% - 50vw); overflow-x: auto; scrollbar-width: none; background: #0d2129; color: #cddadf; } .g-teams i { display: block; width: 100%; height: 5px; position: absolute; left: 0; top: 0; transition: height var(--quick); } .g-teams button { position: relative; background: none; color: inherit; flex: 1 0 auto; min-height: 62px; border: 0; cursor: pointer; font-weight: 640; font-size: 15px; letter-spacing: -.015em; padding: 6px 16px 0; } .g-teams button[aria-pressed=true], .g-teams button:hover { color: #fff; } .g-teams button[aria-pressed=true] i, .g-teams button:hover i { height: 11px; } .g-teams button:focus-visible { outline-offset: -5px; outline-color: currentColor; }
@media (max-width: 900px) {
  .g-in { padding-top: calc(var(--nav) + 6px); } .g-top { flex-direction: column; justify-content: space-between; gap: 0; } .g-drv { margin-top: 8px; } .g-drv button { font-size: 16px; }
  .g-part { width: auto; text-align: left; padding-bottom: 16px; display: flex; flex-direction: column-reverse; } .g-parts { display: flex; gap: 20px; overflow-x: auto; scrollbar-width: none; margin: 0 -20px; padding: 0 20px; } .g-parts button { white-space: nowrap; font-size: 17px; } .g-text { justify-items: start; margin: 0 0 10px; font-size: 15px; line-height: 1.42; }
  .g-low { padding-bottom: 16px; } .g-stop > span { display: none; } .g-low { gap: 10px; } .g-stop { gap: 4px; } .g-stop .tyre.lg { --z: 33px; } .g-low .btn { padding: 0 18px; min-height: 46px; font-size: 15.5px; }
}
`;
