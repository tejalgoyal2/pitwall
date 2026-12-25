import { useEffect, useMemo, useState } from "react";
import type { Car, Compound, RacePack } from "../../shared/types";
import { COMPOUND_NAME } from "../../shared/types";
import { loadIndex, loadPack, navigate, ordinal, plural, shortName, useAsync, useMedia } from "../lib";
import { DARK, Info, Sheet, TrackThumb, useRoom } from "../components";
import { shortTeam } from "../teams";
import { RoomView } from "../three/RoomView";
import { inkOn, roomFor } from "../three/livery";
import type { Room } from "../three/room";
import { savedName, saveName } from "./me";
import { msFor, raceLength, Speed, useSpeed } from "./speed";

/** Races where the strategy decided something, so a first game has something to find. */
const FIRST: [number, string, string][] = [[9850, "PIA", "Win Qatar for Piastri"], [11369, "RUS", "Rescue Russell in Spain"], [9590, "LEC", "Hold on at Monza"], [11315, "VER", "Steal Austria"]];
const startTyre = (c: Car) => (c.cmp.find((x) => x && x !== "U") ?? "M") as Compound;
const runners = (p: RacePack) => p.cars.filter((c) => c.result.pos && !c.result.dnf && !c.result.dsq).sort((a, b) => a.result.pos! - b.result.pos!);

export function Setup() {
  const qs = new URLSearchParams(location.search), idx = useAsync(loadIndex, []).data;
  const [race, setRace] = useState(Number(qs.get("race")) || FIRST[0][0]), [code, setCode] = useState<string | null>(qs.get("driver") ?? (qs.get("race") ? null : FIRST[0][1])), [friends, setFriends] = useState(qs.get("with") === "friends");
  const [pace, setPace] = useSpeed("pw-room-speed", 1.5), [solo] = useSpeed("pw-speed"), [sheet, setSheet] = useState<"race" | "car" | null>(null), [name, setName] = useState(savedName), [join, setJoin] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const got = useAsync(() => loadPack(race), [race]).data, [pack, setPack] = useState<RacePack | null>(null), [room, setRoom] = useState<Room | null>(null), phone = useMedia("(max-width: 900px)");
  useEffect(() => { if (got) setPack(got); }, [got]);
  const cars = useMemo(() => (pack ? runners(pack) : []), [pack]), car = cars.find((c) => c.code === code) ?? cars[Math.min(3, cars.length - 1)];
  const colour = roomFor(car?.team ?? "McLaren"); useRoom(DARK);
  const spec = car && { team: car.team, code: car.code, n: car.n, tyre: startTyre(car) };
  useEffect(() => { if (room && spec) void room.setCar(spec, "drive"); }, [spec?.team, spec?.code, race]);
  const choose = (r: number, c: string | null) => { setRace(r); setCode(c); setSheet(null); };
  const lucky = () => { const l = idx?.filter((r) => !r.wet && r.id !== race && (r.sc || r.vsc)); if (l?.length) choose(l[Math.floor(Math.random() * l.length)].id, null); };
  const open = async () => {
    if (!car || !name.trim()) return; setBusy(true); setErr(""); saveName(name.trim());
    try { const r = await fetch("/api/room", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ race, driver: car.code, msPerLap: msFor(pace) }) }).then((x) => x.json()); if (!r.code) throw 0; navigate(`/play/room/${r.code}?host=1`); }
    catch { setErr("The room didn't open. Check your connection and have another go."); } finally { setBusy(false); }
  };
  return (
    <section className="room shade setup" data-room style={{ ["--room" as any]: DARK, ["--on" as any]: "#fff", ["--team" as any]: colour }}>
      <style>{CSS}</style>
      {spec && <RoomView car={spec} shot="hero" offset={phone ? [0, .27] : [.21, .06]} zoom={phone ? 1.02 : .96} onRoom={setRoom} label={`${car.name}'s car. Drag to turn it.`} />}
      <div className="wrap su-in">
        <div className="su-main">
          <h1 className="h1 su-h">Run <button onClick={() => setSheet("car")}>{car ? car.name.split(" ").slice(1).join(" ") || car.name : "a car"}</button> {pack && /^(Las|Abu|Mexico|São|United)/.test(shortName(pack.name)) ? "through" : "in"} <button onClick={() => setSheet("race")}>{pack ? `${shortName(pack.name)} ${pack.year}` : "a race"}</button></h1>
          {car && pack && <p className="lead">{car.grid ? `Starts ${ordinal(car.grid)}` : "Starts from the pit lane"} on {COMPOUND_NAME[startTyre(car)]} tyres. {shortTeam(car.team)} finished {ordinal(car.result.pos!)} with it. The other cars repeat what they did that day, so whatever happens next is on you.</p>}
          <div className="su-who" role="group" aria-label="Who are you racing?"><button aria-pressed={!friends} onClick={() => setFriends(false)}>Against BOX-1</button><button aria-pressed={friends} onClick={() => setFriends(true)}>With friends</button></div>
          {!friends ? (
            <div className="su-go"><button className="btn big pit" disabled={!car} onClick={() => navigate(`/play/solo?race=${race}&driver=${car!.code}`)}>Start the race</button><span>{pack ? `${raceLength(pack.laps, solo).replace(/^a/, "A")} at ${solo}x. ` : ""}It pauses when there's a decision to make, and you can speed it up or skip ahead.</span></div>
          ) : (
            <div className="su-fr">
              <form onSubmit={(e) => { e.preventDefault(); void open(); }}><input className="field" placeholder="Your name" aria-label="Your name" value={name} maxLength={16} onChange={(e) => setName(e.target.value)} /><button className="btn pit" disabled={!car || busy || !name.trim()}>{busy ? "Opening…" : "Create a room"}</button></form>
              <form onSubmit={(e) => { e.preventDefault(); if (join.length === 5) navigate(`/play/room/${join}`); }}><input className="field code" placeholder="Room code" aria-label="Room code" value={join} maxLength={5} autoComplete="off" onChange={(e) => setJoin(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} /><button className="btn ghost" disabled={join.length !== 5}>Join a friend</button></form>
              <div className="su-pace"><span>Speed</span><Speed value={pace} onChange={setPace} options={[.5, 1, 1.5, 2, 4]} label="Speed for everyone in the room" keys={false} /><span>{pack ? raceLength(pack.laps, pace) : ""}</span></div>
              {err ? <span role="alert">{err}</span> : <span>Everyone runs the same car on the same clock. BOX-1 joins too, uninvited.</span>}
            </div>
          )}
        </div>
        <div className="su-first"><span>Good first races<Info title="Why these?">Strategy decided these ones. In the replay, a different pit call changes the result.</Info></span>{FIRST.map(([r, c, l]) => <button key={r} aria-pressed={r === race && c === car?.code} onClick={() => choose(r, c)}>{l}</button>)}<button onClick={lucky}>Surprise me</button></div>
      </div>
      <RaceSheet open={sheet === "race"} onClose={() => setSheet(null)} race={race} onPick={(r) => choose(r, null)} />
      <Sheet open={sheet === "car"} onClose={() => setSheet(null)} title="Which car?">
        <div className="cars">{pack && cars.map((c) => <button key={c.n} aria-pressed={c === car} onClick={() => choose(race, c.code)}><i style={{ background: roomFor(c.team), color: inkOn(roomFor(c.team)) }}>{c.n}</i><span><b>{c.name}</b>{shortTeam(c.team)}</span><em>{c.grid ? `${ordinal(c.grid)} to ` : ""}{ordinal(c.result.pos!)}</em></button>)}</div>
      </Sheet>
    </section>
  );
}

export function RaceSheet({ open, onClose, race, onPick, title = "Which race?" }: { open: boolean; onClose: () => void; race: number; onPick: (id: number) => void; title?: string }) {
  const idx = useAsync(loadIndex, []).data ?? [], years = [...new Set(idx.map((r) => r.year))].sort((a, b) => b - a), [year, setYear] = useState<number | null>(null), y = year ?? idx.find((r) => r.id === race)?.year ?? years[0];
  return (
    <Sheet open={open} onClose={onClose} title={title} extra={<div className="seg" role="group" aria-label="Season">{years.map((v) => <button key={v} className={v === y ? "on" : ""} aria-pressed={v === y} onClick={() => setYear(v)}>{v}</button>)}</div>}>
      <style>{SHEET}</style>
      <div className="rcs">{idx.filter((r) => r.year === y).sort((a, b) => a.round - b.round).map((r) => <button key={r.id} aria-pressed={r.id === race} onClick={() => onPick(r.id)}><TrackThumb track={r.track} size={54} width={48} /><span><b>{shortName(r.name)}</b>{r.wet ? "Rain" : r.red ? "Red flag" : r.sc ? "Safety car" : r.vsc ? "Virtual safety car" : plural(r.laps, "lap")}</span></button>)}</div>
    </Sheet>
  );
}

const SHEET = `
.rcs { display: grid; grid-template-columns: repeat(auto-fill, minmax(205px, 1fr)); gap: 4px; } .rcs button { display: flex; align-items: center; gap: 16px; padding: 11px 13px; border: 0; background: none; border-radius: 14px; cursor: pointer; text-align: left; transition: background var(--quick); } .rcs button:hover { background: var(--s1); } .rcs button[aria-pressed=true] { background: var(--pit); }
.rcs svg { flex: none; } .rcs span { display: grid; font-size: 14px; line-height: 1.3; color: var(--muted); } .rcs button[aria-pressed=true] span { color: #4a3d00; } .rcs b { font-size: 16.5px; letter-spacing: -.02em; color: var(--text); }
`;
const CSS = SHEET + `
.setup { min-height: max(100svh, 720px); display: flex; } .setup .sheet { --room: var(--bg); }
.su-in { position: relative; padding-top: calc(var(--nav) + 30px); padding-bottom: 30px; display: flex; flex-direction: column; pointer-events: none; } .su-in button, .su-in input, .su-in form { pointer-events: auto; }
.su-main { flex: 1; display: flex; flex-direction: column; justify-content: center; align-items: flex-start; max-width: min(640px, 50vw); }
.su-h { font-size: clamp(34px, 4.7vw, 72px); } .su-h button { border: 0; background: none; padding: 0; cursor: pointer; font: inherit; letter-spacing: inherit; text-align: left; color: inherit; text-decoration: underline; text-decoration-thickness: .055em; text-underline-offset: .12em; text-decoration-color: color-mix(in srgb, var(--on) 42%, transparent); transition: text-decoration-color var(--quick); } .su-h button:hover { text-decoration-color: var(--pit); }
.setup .lead { margin-top: 22px; max-width: 26em; font-size: 18px; }
.su-who { display: flex; gap: 22px; margin: 28px 0 18px; } .su-who button { border: 0; background: none; cursor: pointer; padding: 4px 0; font-weight: 600; font-size: 18px; letter-spacing: -.02em; color: var(--soft); border-bottom: 3px solid transparent; } .su-who button[aria-pressed=true] { color: var(--on); border-color: var(--on); }
.su-go { display: grid; justify-items: start; gap: 14px; } .su-go span, .su-fr > span { max-width: 25em; line-height: 1.4; font-weight: 500; font-size: 15.5px; } .su-fr > span { max-width: none; }
.su-pace { display: flex; align-items: center; gap: 6px 14px; flex-wrap: wrap; font-weight: 520; font-size: 15.5px; } .su-fr { display: grid; gap: 10px; } .su-fr form { display: flex; gap: 8px; } .su-fr input { width: 215px; box-shadow: none; } .su-fr .code { letter-spacing: .08em; font-weight: 600; }
.su-first { display: flex; align-items: center; gap: 6px 22px; flex-wrap: wrap; font-weight: 560; font-size: 15.5px; } .su-first > span { color: var(--soft); display: inline-flex; gap: 6px; align-items: center; } .su-first button:not(.info) { border: 0; background: none; padding: 6px 0; cursor: pointer; border-bottom: 2.5px solid transparent; white-space: nowrap; } .su-first button:not(.info):hover, .su-first button[aria-pressed=true]:not(.info) { border-color: var(--on); }
.cars { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 4px; } .cars button { display: flex; align-items: center; gap: 13px; padding: 9px 13px 9px 9px; border: 0; background: none; border-radius: 14px; cursor: pointer; text-align: left; color: var(--text); } .cars button:hover { background: var(--s1); } .cars button[aria-pressed=true] { background: var(--pit); }
.cars i { width: 46px; height: 46px; border-radius: 10px; display: grid; place-items: center; font-style: normal; font-weight: 760; font-size: 19px; letter-spacing: -.03em; flex: none; } .cars span { display: grid; font-size: 14px; line-height: 1.3; color: var(--muted); } .cars b { font-size: 16.5px; letter-spacing: -.02em; color: var(--text); } .cars em { margin-left: auto; font-style: normal; font-size: 14px; color: var(--muted); white-space: nowrap; }
@media (max-width: 900px) { .su-main { justify-content: flex-start; max-width: none; } .su-in { padding-top: calc(var(--nav) + 10px); width: 100%; padding-bottom: 14px; } .setup .lead { font-size: 16px; margin-top: 14px; line-height: 1.42; } .su-who { margin: 16px 0 12px; } .su-fr form { width: 100%; } .su-fr input { flex: 1; width: 0; } .su-fr .btn { padding: 0 18px; font-size: 16px; } .su-first { margin: 0 -20px; padding: 0 20px; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; } .su-first > span { white-space: nowrap; } }
`;
