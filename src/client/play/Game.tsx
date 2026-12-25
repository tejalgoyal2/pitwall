import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Compound, RacePack } from "../../shared/types";
import { COMPOUND_NAME } from "../../shared/types";
import { realStrategy, type Strategy, virtualAt } from "../../shared/sim";
import { leaderLapAt, statusAt } from "../../shared/state";
import { aiCall, type Brain, aiRace, ordinal, plural, raceTimeAt, reduceMotion, shortName, towerAt, useClock, useKey, useMedia, type TowerRow } from "../lib";
import { DARK, CompoundPicker, Info, Tower, type TowerLine, TrackThumb, Tyre, useRoom } from "../components";
import { shortTeam } from "../teams";
import { CircuitView } from "../three/CircuitView";
import { inkOn, roomFor } from "../three/livery";
import { RoomView } from "../three/RoomView";
import type { Room } from "../three/room";
import { type Asked, type Moment, momentAt, outlook, suggest, typesUsed, wetRace } from "./moments";
import { Results } from "./Results";
import { RoomPanel, type RoomCtx } from "./RoomPanel";
import { msFor, Speed, useSpeed } from "./speed";

export const YOU = "#ffc800", AI = "#121314";
type Stop = { lap: number; cmp: Compound };

export function Game(props: {
  pack: RacePack; model: Brain; ci: number; stops: Strategy["stops"]; onBox: (s: Stop) => void; onUndo?: () => void; onRestart?: () => void;
  /** friend rooms run on a shared clock that nobody can pause */ shared?: { startAt: number; msPerLap: number }; room?: RoomCtx; me?: string;
}) {
  const { pack, model, ci, stops, shared, room } = props, car = pack.cars[ci], solo = !shared, phone = useMedia("(max-width: 900px)"), colour = roomFor(car.team); useRoom(DARK);
  const [speed, setSpeed] = useSpeed("pw-speed"), [rush, setRush] = useState(false), [moment, setMoment] = useState<Moment | null>(null), [cmp, setCmp] = useState<Compound>("H"), [ai, setAi] = useState<Stop[]>([]), [notes, setNotes] = useState<{ id: number; text: string; tone: string }[]>([]), [follow, setFollow] = useState(false), [lights, setLights] = useState(solo ? 0 : -1), [cam, setCam] = useState<Stop | null>(null);
  const live = useRef({ stops, ai: [] as Stop[], asked: [] as Asked[], call: null as { box: boolean; compound: Compound } | null }); live.current.stops = stops;
  const note = useCallback((text: string, tone = "") => { const id = Math.random(); setNotes((n) => [...n.slice(-2), { id, text, tone }]); setTimeout(() => setNotes((n) => n.filter((x) => x.id !== id)), 5200); }, []);

  // ---- once per completed lap: BOX-1 decides, the director looks, the clock may stop
  const onLap = (L: number) => {
    const s = live.current, c = aiCall(pack, model, L, ci, virtualAt(pack, ci, { stops: s.ai }, L)), last = s.ai[s.ai.length - 1]?.lap ?? 0;
    const call = c && c.box && L + 1 - last >= 4 ? { box: true, compound: c.compound } : { box: false, compound: "M" as Compound }; s.call = call;
    if (call.box) { s.ai = [...s.ai, { lap: L + 1, cmp: call.compound }]; setAi(s.ai); }
    const mine = s.stops.find((x) => x.lap === L); if (mine) setCam(mine);
    const theirs = s.ai.find((x) => x.lap === L); if (theirs) note(`BOX-1 pitted for ${COMPOUND_NAME[theirs.cmp]}s`, "ai");
    const real = realStrategy(pack, ci).stops.find((x) => x.lap === L); if (real) note(`In the real race, ${shortTeam(car.team)} pitted here for ${COMPOUND_NAME[real.cmp]}s`);
    if (statusAt(pack, L) !== "G" && statusAt(pack, L + 1) === "G" && L + 1 < pack.laps) note("Green flag. Racing again.");
    if (s.stops.some((x) => x.lap > L)) return false;
    const v = virtualAt(pack, ci, { stops: s.stops }, L), m = momentAt(pack, ci, L, v, s.asked, call);
    if (!m) { if (!solo) setMoment(null); return false; }
    const o = outlook(pack, ci, L, v); s.asked.push({ kind: m.kind, lap: L, wear: o.wear }); setCmp(suggest(pack, L, v, o)); setMoment(m); setRush(false); return true;
  };
  const clock = useClock({ laps: pack.laps, msPerLap: shared?.msPerLap ?? (rush ? 170 : msFor(speed)), startAt: shared?.startAt, onLap });
  const p = clock.p, done = Math.min(pack.laps, Math.floor(p)), t = raceTimeAt(pack, p), lap = Math.min(pack.laps, leaderLapAt(pack, t)), st = statusAt(pack, lap), over = p >= pack.laps;

  // ---- the start: five lights, then away
  useEffect(() => {
    if (!solo || lights < 0) return; const quick = reduceMotion();
    const id = setTimeout(() => { if (lights >= 6 || quick) { setLights(-1); clock.setPlaying(true); } else setLights(lights + 1); }, lights === 0 ? 700 : lights === 5 ? 620 : 380);
    return () => clearTimeout(id);
  }, [lights]);
  const [toGo, setToGo] = useState(() => (shared ? shared.startAt - Date.now() : 0));
  useEffect(() => { if (!shared) return; const id = setInterval(() => setToGo(shared.startAt - Date.now()), 120); return () => clearInterval(id); }, [shared?.startAt]);
  const lit = solo ? lights : toGo > 0 ? Math.max(0, 5 - Math.floor(toGo / 700)) : -1, started = solo ? lights < 0 : toGo <= 0;

  // ---- calls
  const at = Math.max(1, done), v = useMemo(() => virtualAt(pack, ci, { stops }, at), [stops, at]), av = useMemo(() => virtualAt(pack, ci, { stops: ai }, at), [ai, at]), o = useMemo(() => outlook(pack, ci, at, v), [v, at]), ao = useMemo(() => outlook(pack, ci, at, av), [av, at]);
  const pending = stops.find((s) => s.lap > done), lastStop = stops[stops.length - 1]?.lap ?? 0, nextIn = p - done < .85 ? done + 1 : done + 2, canBox = started && !over && !pending && nextIn < pack.laps && nextIn - lastStop >= 2;
  const answer = (pit: boolean, c = cmp) => {
    if (pit) { if (!canBox) return; props.onBox({ lap: nextIn, cmp: c }); }
    if (moment && live.current.call && pit !== live.current.call.box && moment.kind !== "ai") note(live.current.call.box ? `BOX-1 is pitting for ${COMPOUND_NAME[live.current.call.compound]}s` : "BOX-1 is staying out", "ai");
    setMoment(null); if (solo && started) clock.setPlaying(true);
  };
  const options: Compound[] = o.wet ? ["I", "W", "S", "M", "H"] : ["S", "M", "H"];
  useEffect(() => { if (!options.includes(cmp)) setCmp(options[0]); }, [o.wet]);
  useKey((e) => {
    if (e.code === "Space" && solo && started && !(e.target as HTMLElement).closest?.("button")) { e.preventDefault(); if (!moment) clock.setPlaying(!clock.playing); }
    if (e.key.toLowerCase() === "p") answer(true); if (e.key.toLowerCase() === "s" && moment) answer(false);
    const k = Number(e.key); if (k >= 1 && k <= options.length) setCmp(options[k - 1]);
  });

  // ---- what's on the board
  const others = (room?.players ?? []).filter((x) => x.pid !== props.me), fv = others.map((f) => ({ f, v: virtualAt(pack, ci, f, at) }));
  const rows = useMemo(() => gameRows(towerAt(pack, t, [{ key: "you", ghost: "you", label: "", virt: v }, { key: "ai", ghost: "ai", label: "", virt: av }, ...fv.map(({ f, v }) => ({ key: f.pid, ghost: "friend" as const, label: f.name, virt: v, color: f.color }))]), ci), [Math.floor(p * 12), v, av]);
  const map = useMemo(() => [...pack.cars.flatMap((c, i) => (i === ci ? [] : [{ key: `c${i}`, ci: i, color: c.color }])), ...fv.map(({ f, v }) => ({ key: f.pid, ci, color: f.color, lag: v.delta, label: f.name, size: 1.3, stops: f.stops.map((s) => s.lap) })), { key: "ai", ci, color: AI, lag: av.delta, label: "BOX-1", size: 1.4, stops: ai.map((s) => s.lap) }, { key: "you", ci, color: YOU, lag: v.delta, label: "You", size: 1.65, stops: stops.map((s) => s.lap) }], [v, av, stops, ai, others.length, fv.map((x) => x.v.delta).join()]);
  if (over) return <Results pack={pack} ci={ci} stops={stops} ai={shared ? aiRace(pack, model, ci) : ai} onRestart={props.onRestart} room={room} me={props.me} />;
  const gap = v.delta - av.delta, types = typesUsed(v), dry = !wetRace(pack), rejoin = o.rejoin > o.pos ? `and come out about ${ordinal(o.rejoin)}` : `and stay ${ordinal(o.pos)}`;
  return (
    <div className={`game${room ? " multi" : ""}${moment ? " asking" : ""}`}>
      <style>{GAME_CSS}</style>
      <header className="room gm-top" data-room style={{ ["--room" as any]: DARK, ["--on" as any]: "#fff", ["--team" as any]: colour }}>
        <div className="gm-lap"><span>{shortName(pack.name)} {pack.year}</span><b className="num">Lap {lap}<small> of {pack.laps}</small></b></div>
        <div className="gm-score">
          <Score c="you" who="You" pos={o.pos} owes={o.owes} /><Score c="ai" who="BOX-1" pos={ao.pos} owes={ao.owes} />{fv.slice(0, 2).map(({ f, v }) => <Score key={f.pid} who={f.name} color={f.color} pos={outlook(pack, ci, at, v).pos} owes={dry && typesUsed(v) < 2} />)}
          {!phone && done > 0 && <p>{Math.abs(gap) < .1 ? "Level with BOX-1" : `${Math.abs(gap).toFixed(1)} s ${gap < 0 ? "ahead of" : "behind"} BOX-1`}<Info title="How the live score works">Your car's time is the real car's time, adjusted for your tyres and your stops. Traffic isn't modelled. A car that still owes a stop will drop back when it makes it.</Info></p>}
        </div>
        {solo && <div className="gm-ctl"><button className="btn ghost sm" disabled={!started || !!moment} onClick={() => clock.setPlaying(!clock.playing)}>{clock.playing || !started || moment ? "Pause" : "Resume"}</button><Speed value={speed} onChange={(v) => { setRush(false); setSpeed(v); }} /><button className="btn ghost sm gm-skip" disabled={!started || !!moment} title="Run ahead to the next decision" onClick={() => { setRush(!rush); clock.setPlaying(true); }}>{rush ? "Stop skipping" : "Next call"}<svg viewBox="0 0 16 16" aria-hidden><path d="M3 3l6 5-6 5zM11 3h2v10h-2z" /></svg></button></div>}
        <div className="gm-bar" aria-hidden><i style={{ width: `${(p / pack.laps) * 100}%` }} />{[...pack.status].slice(0, lap).map((s, i) => s !== "G" && <u key={i} className={s} style={{ left: `${(i / pack.laps) * 100}%`, width: `${100 / pack.laps}%` }} />)}{ai.filter((s) => s.lap <= done).map((s) => <b key={`a${s.lap}`} className="a" style={{ left: `${(s.lap / pack.laps) * 100}%` }} />)}{stops.filter((s) => s.lap <= done).map((s) => <b key={s.lap} style={{ left: `${(s.lap / pack.laps) * 100}%` }} />)}</div>
      </header>

      <div className="gm-map">
        <CircuitView pack={pack} time={() => raceTimeAt(pack, clock.now())} cars={map} status={st} follow={follow ? "you" : null} pitch={46} fallback={<div className="gm-flat"><TrackThumb track={pack.track} size="100%" width={14} /></div>} />
        {st !== "G" && started && <div className={`gm-flag ${st}`}>{st === "S" ? "Safety car" : st === "V" ? "Virtual safety car" : "Red flag"}</div>}
        <button className="btn sm gm-follow" onClick={() => setFollow((f) => !f)}>{follow ? "Whole circuit" : "Follow my car"}</button>
        <div className="gm-notes" role="status">{notes.map((n) => <p key={n.id} className={`fade-in ${n.tone}`}>{n.text}</p>)}</div>
        <PitCam car={{ team: car.team, code: car.code, n: car.n, tyre: v.cmp }} stop={cam} onDone={() => setCam(null)} colour={colour} />
        {lit >= 0 && <div className="gm-lights" role="status" aria-label="The race is about to start"><div>{[1, 2, 3, 4, 5].map((k) => <i key={k} className={lit >= k && lit < 6 ? "on" : ""} />)}</div><p>You run {car.name}'s race. The race stops when there's a call to make.</p></div>}
      </div>

      <aside className="gm-tower scroll"><Tower rows={rows} /></aside>

      <section className={`gm-deck${moment ? " ask" : ""}`} aria-live="polite">
        {moment ? <>
          <div className="dk-q"><h2>{moment.title}</h2><p>{moment.text}</p>{!solo && <div className="dk-time" key={moment.lap}><i style={{ animationDuration: `${shared!.msPerLap * .85}ms` }} /></div>}</div>
          <div className="dk-a">
            <div><CompoundPicker value={cmp} onChange={setCmp} options={options} /><button className="btn pit" disabled={!canBox} onClick={() => answer(true)}>Pit for {COMPOUND_NAME[cmp]}s</button><small>{o.cost < 1 ? `Free, ${rejoin}` : `Lose about ${Math.round(o.cost)} seconds ${rejoin}`}</small></div>
            <div><button className="btn ghost" onClick={() => answer(false)}>Stay out</button><small>Keep {ordinal(o.pos)}, on {COMPOUND_NAME[v.cmp]}s {plural(v.age, "lap")} old</small></div>
          </div></>
        : <>
          <div className="dk-now"><Tyre c={v.cmp} size="xl" /><div><b>{v.age ? `${COMPOUND_NAME[v.cmp]}, ${plural(v.age, "lap")} old` : `New ${COMPOUND_NAME[v.cmp]}s`}</b><span>{o.wear < .15 ? "As good as new" : `${o.wear.toFixed(1)} seconds a lap slower than new`}</span></div></div>
          {dry && <div className="dk-rule" data-ok={types > 1}><b>{Math.min(2, types)} of 2</b><span>tyre types used<Info title="The two-tyre rule">In a dry race everyone must use at least two of Soft, Medium and Hard. Finish on one and you're disqualified, so everyone owes at least one stop.</Info></span></div>}
          <div className="dk-act">{pending ? <p>Pitting at the end of lap {pending.lap} for {COMPOUND_NAME[pending.cmp]}s. {props.onUndo && <button className="link" onClick={props.onUndo}>Cancel</button>}</p> : <><CompoundPicker value={cmp} onChange={setCmp} options={options} disabled={!started} /><button className="btn pit" disabled={!canBox} onClick={() => answer(true)}>Pit now</button></>}</div></>}
        <p className="keys">{moment ? <><span className="kbd">P</span> pit <span className="kbd">S</span> stay out</> : <><span className="kbd">P</span> pit{solo && <> <span className="kbd">Space</span> pause <span className="kbd">-</span> <span className="kbd">+</span> speed</>}</>} <span className="kbd">1</span> to <span className="kbd">{options.length}</span> tyres</p>
      </section>
      {room && <RoomPanel room={room} me={props.me!} live={started} standings={[{ pid: props.me!, name: "You", color: YOU, delta: v.delta, stops: stops.length }, { pid: "ai", name: "BOX-1", color: AI, delta: av.delta, stops: ai.length }, ...fv.map(({ f, v }) => ({ pid: f.pid, name: f.name, color: f.color, delta: v.delta, stops: f.stops.length }))]} />}
    </div>
  );
}

/** The field with you in it. The real version of your car is left out; BOX-1 and friends slot in unnumbered. */
function gameRows(all: TowerRow[], ci: number): TowerLine[] {
  const rows = all.filter((r) => r.ghost || r.ci !== ci); let n = 0; const base = rows[0]?.gap ?? 0;
  return rows.map((r) => ({ ...r, gap: r.gap - base, rank: r.ghost && r.ghost !== "you" ? null : r.out ? null : ++n }));
}

function Score({ who, c, color, pos, owes }: { who: string; c?: string; color?: string; pos: number; owes: boolean }) {
  return <div className={`sc ${c ?? ""}`} style={color ? { background: color, color: inkOn(color) } : undefined}><span>{who}</span><b className="num">{ordinal(pos)}</b><small>{owes ? "owes a stop" : ""}</small></div>;
}

/** Your stop, live, in the corner. The room is built once and only draws while it's on screen. */
function PitCam({ car, stop, onDone, colour }: { car: { team: string; code: string; n: number; tyre: Compound }; stop: Stop | null; onDone: () => void; colour: string }) {
  const room = useRef<Room | null>(null), [mount, setMount] = useState(false);
  useEffect(() => { const id = setTimeout(() => setMount(true), 2600); return () => clearTimeout(id); }, []);
  useEffect(() => { if (!stop) return; let on = true; const r = room.current; void (async () => { if (r) await Promise.race([r.stop(stop.cmp), new Promise((k) => setTimeout(k, 7000))]); setTimeout(() => on && onDone(), r ? 500 : 0); })(); return () => { on = false; }; }, [stop]);
  return <div className={`gm-cam${stop ? " on" : ""}`} style={{ background: colour }} aria-hidden>{mount && <RoomView car={car} shot="stop" interactive={false} offset={[0, .06]} zoom={1.45} onRoom={(r) => { room.current = r; r.warm(); }} />}</div>;
}

export const GAME_CSS = `
.game { display: grid; height: 100dvh; min-height: 640px; grid-template-columns: 318px minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr) auto; grid-template-areas: "top top" "tower map" "tower deck"; }
.game.multi { grid-template-columns: 318px minmax(0, 1fr) 300px; grid-template-areas: "top top top" "tower map room" "tower deck room"; }
.gm-top { grid-area: top; padding: calc(var(--nav) + 2px) 28px 22px; display: flex; align-items: center; gap: 16px 36px; }
.gm-lap { display: grid; line-height: 1.15; padding-left: 16px; border-left: 5px solid var(--team); } .gm-lap span { font-weight: 520; } .gm-lap b { font-size: 40px; letter-spacing: -.045em; white-space: nowrap; } .gm-lap small { font-size: .45em; font-weight: 520; letter-spacing: -.02em; }
.gm-score { display: flex; align-items: center; gap: 8px; } .gm-score > p { margin-left: 12px; font-weight: 560; display: flex; gap: 6px; align-items: center; }
.sc { display: grid; grid-template-columns: auto auto; column-gap: 12px; align-items: baseline; padding: 8px 15px 9px; border-radius: 13px; background: var(--s1); color: var(--text); min-width: 118px; } .sc.you { background: var(--pit); } .sc.ai { background: #fff; color: var(--text); } .sc span { font-weight: 600; font-size: 14.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 84px; } .sc b { font-size: 23px; letter-spacing: -.035em; text-align: right; line-height: 1.1; } .sc small { grid-column: 1 / -1; font-size: 12.5px; height: 1.3em; line-height: 1.3; opacity: .85; }
.gm-ctl { margin-left: auto; display: flex; align-items: center; gap: 16px; } .gm-ctl > .btn { width: 100px; padding: 0; } .gm-skip svg { width: 13px; height: 13px; fill: currentColor; } .gm-ctl > .gm-skip { width: auto; padding: 0 15px; min-width: 122px; }
.gm-bar { position: absolute; left: 0; right: 0; bottom: 0; height: 8px; background: color-mix(in srgb, var(--on) 18%, transparent); } .gm-bar > i { position: absolute; inset: 0 auto 0 0; background: var(--team); } .gm-bar u { position: absolute; top: 0; bottom: 0; background: var(--flag); } .gm-bar u.R { background: #ff2a3c; } .gm-bar b { position: absolute; top: -5px; width: 6px; height: 18px; margin-left: -3px; border-radius: 3px; background: var(--pit); box-shadow: 0 0 0 2px var(--text); } .gm-bar b.a { background: #ffffff; }
.gm-map { grid-area: map; position: relative; min-height: 0; min-width: 0; } .gm-flat { height: 100%; padding: 40px; color: var(--text); }
.gm-tower { grid-area: tower; background: var(--s1); padding: 8px 8px 20px; } 
.gm-flag { position: absolute; top: 18px; left: 50%; transform: translateX(-50%); padding: 9px 20px 10px; border-radius: 10px; background: var(--flag); font-weight: 680; font-size: 17px; letter-spacing: -.02em; white-space: nowrap; } .gm-flag.R { background: var(--red); color: #fff; }
.gm-follow { position: absolute; right: 18px; bottom: 16px; }
.gm-notes { position: absolute; left: 20px; top: 18px; display: grid; gap: 8px; justify-items: start; pointer-events: none; max-width: 310px; } .gm-notes p { padding: 9px 15px 10px; border-radius: 13px; background: var(--s1); font-weight: 560; font-size: 15px; line-height: 1.35; box-shadow: 0 8px 28px rgb(18 19 20 / .12); } .gm-notes p.ai { background: var(--ai); color: #fff; }
.gm-cam { position: absolute; right: 18px; top: 18px; width: min(360px, 34%); aspect-ratio: 16 / 9; border-radius: 18px; overflow: hidden; opacity: 0; transform: translateY(-14px) scale(.96); transition: opacity var(--move), transform var(--move); pointer-events: none; box-shadow: 0 20px 60px rgb(18 19 20 / .3); } .gm-cam.on { opacity: 1; transform: none; }
.gm-lights { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 18px; } .gm-lights div { display: flex; gap: 14px; padding: 18px 22px; border-radius: 24px; background: var(--text); } .gm-lights i { width: 46px; height: 46px; border-radius: 50%; background: #404040; } .gm-lights i.on { background: #ff2233; } .gm-lights p { font-weight: 600; font-size: 17px; background: var(--s1); border-radius: 999px; padding: 9px 20px; }
.gm-deck { grid-area: deck; position: relative; background: var(--s1); border-left: 1px solid var(--line); padding: 18px 26px 38px; display: flex; align-items: center; gap: 16px 34px; min-height: 134px; transition: background var(--move); }
.gm-deck .keys { position: absolute; right: 26px; bottom: 9px; font-size: 13px; color: var(--dim); }
.dk-now { display: flex; align-items: center; gap: 14px; } .dk-now div, .dk-rule { display: grid; line-height: 1.3; } .dk-now b, .dk-rule b { font-size: 18px; letter-spacing: -.02em; } .dk-now div > span, .dk-rule > span { color: var(--muted); font-size: 15px; } .dk-rule { padding-left: 16px; border-left: 4px solid var(--pit); } .dk-rule[data-ok=true] { border-color: #23a56c; }
.dk-act { margin-left: auto; display: flex; align-items: center; gap: 14px; } .dk-act p { font-weight: 600; font-size: 17px; }
.gm-deck.ask { background: var(--text); color: #fff; align-items: flex-start; padding-bottom: 42px; animation: rise var(--move) both; --edge: rgb(255 255 255 / .5); } .gm-deck.ask .keys { color: #a5a5a3; }
.dk-q { flex: 1; min-width: 0; } .dk-q h2 { font-size: clamp(27px, 2.6vw, 38px); font-weight: 740; letter-spacing: -.04em; line-height: 1.04; } .dk-q p { margin-top: 9px; color: #d2d2d0; max-width: 33em; line-height: 1.45; }
.dk-a { display: flex; gap: 14px; align-items: flex-start; } .dk-a > div { display: grid; gap: 9px; } .dk-a > div:last-child { align-self: end; } .dk-a small { font-size: 13.5px; color: #cecece; max-width: 25em; line-height: 1.35; min-height: 2.7em; } .dk-a > div:last-child small { max-width: 13em; }
.ask .tyre-pick { background: rgb(255 255 255 / .12); color: #fff; min-height: 46px; } .ask .tyre-pick .tyre { --z: 34px; } .ask .tyre-pick[aria-checked=true] { background: #fff; color: var(--text); box-shadow: none; } .ask .tyres { flex-wrap: nowrap; }
.dk-time { height: 5px; border-radius: 3px; background: rgb(255 255 255 / .18); margin-top: 16px; overflow: hidden; max-width: 330px; } .dk-time i { display: block; height: 100%; background: var(--pit); transform-origin: left; animation: drain linear both; } @keyframes drain { to { transform: scaleX(0); } }
@media (max-width: 1640px) { .multi .dk-rule { display: none; } .multi .tyres { flex-wrap: nowrap; } .multi .tyre-pick { padding-right: 14px; } }
@media (max-width: 1440px) and (min-width: 901px) { .multi .gm-deck .tyre-pick { font-size: 0; gap: 0; padding: 5px; } .multi .gm-deck.ask { flex-direction: column; gap: 14px; } .multi .gm-score > p { display: none; } }
@media (max-width: 1180px) { .game.multi:not(.watch) { grid-template-columns: 270px minmax(0, 1fr) 250px; } .dk-rule { display: none; } .gm-deck.ask { flex-direction: column; gap: 14px; } .gm-score > p { display: none; } }
@media (max-width: 900px) {
  .game, .game.multi { display: block; height: auto; padding-bottom: 236px; } .game.asking { padding-bottom: 330px; }
  .gm-top { padding: calc(var(--nav) - 4px) 16px 18px; gap: 10px 14px; flex-wrap: wrap; } .gm-lap b { font-size: 29px; } .gm-lap span { font-size: 14px; } .gm-score { order: 3; width: 100%; overflow-x: auto; scrollbar-width: none; } .sc { flex: 1; min-width: 104px; padding: 7px 12px 6px; } .gm-ctl { gap: 11px; } .gm-ctl > .btn { width: 78px; } .gm-ctl > .gm-skip { padding: 0 12px; min-width: 0; }
  .gm-map { height: 43svh; min-height: 280px; } .gm-notes { left: 12px; top: 12px; max-width: 74vw; } .gm-notes p { font-size: 14px; } .gm-cam { width: 48%; right: 12px; top: 12px; } .gm-follow { right: 12px; bottom: 8px; } .gm-lights i { width: 34px; height: 34px; } .gm-lights div { gap: 9px; padding: 13px 15px; } .gm-lights p { font-size: 15px; }
  .gm-deck { position: fixed; left: 0; right: 0; bottom: 0; z-index: 40; border: 0; border-radius: 24px 24px 0 0; padding: 16px 16px calc(16px + env(safe-area-inset-bottom)); flex-direction: column; align-items: stretch; gap: 12px; min-height: 0; box-shadow: 0 -14px 44px rgb(18 19 20 / .18); }
  .gm-deck.ask { padding: 20px 16px calc(18px + env(safe-area-inset-bottom)); align-items: stretch; } .dk-now .tyre.xl { --z: 42px; } .dk-act { margin: 0; flex-direction: column; align-items: stretch; gap: 10px; } .dk-act .tyres, .ask .tyres { gap: 6px; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; } .tyres .tyre-pick { flex: 1; min-height: 46px; padding: 4px 11px 4px 5px; font-size: 14.5px; gap: 7px; } .tyres .tyre-pick .tyre { --z: 32px; }
  .dk-a { flex-direction: column; gap: 10px; align-items: stretch; } .dk-a > div:last-child { align-self: stretch; } .dk-a small { min-height: 0; max-width: none !important; } .dk-q p { font-size: 15.5px; }
  .gm-tower { padding: 8px 4px; }
}
`;
