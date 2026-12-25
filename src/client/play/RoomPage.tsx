import { useEffect, useMemo, useRef, useState } from "react";
import type { Compound, RacePack } from "../../shared/types";
import { COMPOUND_NAME } from "../../shared/types";
import { aiRace, Link, loadModel, loadPack, navigate, shortName, useAsync, useMedia } from "../lib";
import { DARK, Loading, useRoom } from "../components";
import { roomFor } from "../three/livery";
import { RoomView } from "../three/RoomView";
import { Game } from "./Game";
import { savedName, saveName, secret, useMyId } from "./me";
import { Results } from "./Results";
import { type FeedItem, RADIO, type RoomCtx, type RoomPlayer, Series, type ServerResult } from "./RoomPanel";

interface RoomState { code: string; race: number; driver: string; msPerLap: number; laps: number; status: "lobby" | "running" | "done"; startAt: number | null; players: RoomPlayer[]; results?: ServerResult[]; series?: Record<string, number>; round?: number; next?: string }

export function RoomPage({ code }: { code: string }) {
  const me = useMyId(), [state, setState] = useState<RoomState | null>(null), [gone, setGone] = useState(false), [down, setDown] = useState(false), [toast, setToast] = useState(""), [feed, setFeed] = useState<FeedItem[]>([]);
  const [name, setName] = useState(savedName), [joined, setJoined] = useState(false), [offset, setOffset] = useState(0), ws = useRef<WebSocket | null>(null);
  const pack = useAsync(() => (state ? loadPack(state.race) : Promise.resolve(null)), [state?.race]).data, model = useAsync(loadModel, []).data;
  const say = (t: string) => { setToast(t); setTimeout(() => setToast((x) => (x === t ? "" : x)), 3200); }, push = (f: Omit<FeedItem, "id">) => setFeed((x) => [...x.slice(-40), { ...f, id: Math.random() }]);

  useEffect(() => {
    if (!me) return;
    fetch(`/api/room/${code}/state`).then((r) => (r.ok ? r.json() : null)).then((s: RoomState | null) => {
      if (!s) return setGone(true); setState(s);
      // the host, and anyone coming back or following a rematch, walks straight in
      if (savedName() && (new URLSearchParams(location.search).has("host") || s.players.some((p) => p.pid === me))) setJoined(true);
    }).catch(() => setGone(true));
  }, [code, me]);

  useEffect(() => {
    if (!joined || !me) return; let live = true, retry = 0;
    const connect = () => {
      const s = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/room/${code}`); ws.current = s;
      s.onopen = () => { setDown(false); s.send(JSON.stringify({ t: "hello", key: secret(), name: name.trim() || "Player" })); s.send(JSON.stringify({ t: "ping", c: Date.now() })); };
      s.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.t === "room") setState(m.state);
        if (m.t === "pong") setOffset(m.now - (m.c + (Date.now() - m.c) / 2));
        if (m.t === "joined" && m.pid !== me) { say(`${m.name} joined`); push({ pid: m.pid, name: m.name, text: "joined", kind: "join" }); }
        if (m.t === "stop") { setState((st) => st && { ...st, players: st.players.map((p) => (p.pid === m.pid ? { ...p, stops: [...p.stops.filter((x) => x.lap !== m.lap), { lap: m.lap, cmp: m.cmp }] } : p)) }); push({ pid: m.pid, name: m.name, text: `${m.pid === me ? "pit" : "pits"} on lap ${m.lap} for ${COMPOUND_NAME[m.cmp as Compound]}s`, kind: "stop" }); }
        if (m.t === "say") push({ pid: m.pid, name: m.name, text: RADIO[m.k] ?? "", kind: "say" });
        if (m.t === "rematch") navigate(`/play/room/${m.code}`);
        if (m.t === "error") say(m.msg);
      };
      s.onclose = () => { if (live) { setDown(true); retry = window.setTimeout(connect, 1500); } };
    };
    connect(); return () => { live = false; clearTimeout(retry); ws.current?.close(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joined, code, me]);

  const ci = pack && state ? Math.max(0, pack.cars.findIndex((c) => c.code === state.driver)) : 0;
  const finished = !!state && state.status === "done" && !!state.startAt && Date.now() > state.startAt - offset + state.laps * state.msPerLap + 3000;
  const ai = useMemo(() => (finished && pack && model ? aiRace(pack, model, ci) : []), [finished, pack, model, ci]);
  if (gone) return <div className="wrap page"><h1 className="h2">That room doesn't exist</h1><p className="lead" style={{ margin: "14px 0 26px" }}>Check the code with your friend, or open a new room.</p><Link to="/play?with=friends" className="btn">Open a room</Link></div>;
  if (!state || !me || !pack || !model) return <Loading label="Opening the room" />;
  const mine = state.players.find((p) => p.pid === me), send = (m: unknown) => { if (ws.current?.readyState === 1) ws.current.send(JSON.stringify(m)); else say("Reconnecting. Try again in a second."); };
  const ctx: RoomCtx = { feed, onSay: (k) => send({ t: "say", k }), series: state.series ?? {}, round: state.round ?? 1, host: !!mine?.host, players: state.players, results: state.results, onRematch: (race) => send({ t: "rematch", race }), next: state.next };
  const note = (toast || down) && <div className="toast fade-in" role="status">{toast || "Connection lost. Reconnecting."}</div>;
  if (state.status !== "lobby" && !mine) return <div className="wrap page"><h1 className="h2">{state.status === "done" ? "This race is over" : "This race has already started"}</h1><p className="lead" style={{ margin: "14px 0 26px" }}>Ask {state.players.find((p) => p.host)?.name ?? "the host"} for a rematch, or run the same car yourself.</p><Link to={`/play/solo?race=${state.race}&driver=${state.driver}`} className="btn">Run it against BOX-1</Link></div>;
  if (!joined || state.status === "lobby" || !mine) return <>{note}<Lobby state={state} pack={pack} ci={ci} me={me} name={name} setName={setName} joined={joined && !!mine} ctx={ctx} onJoin={() => { saveName(name.trim()); setJoined(true); }} onStart={() => send({ t: "start" })} /></>;
  if (finished) return <>{note}<Results pack={pack} ci={ci} stops={mine.stops} ai={ai} room={ctx} me={me} /></>;
  return <>{note}<Game pack={pack} model={model} ci={ci} stops={mine.stops} onBox={(s) => send({ t: "box", cmp: s.cmp })} shared={{ startAt: (state.startAt ?? 0) - offset, msPerLap: state.msPerLap }} room={ctx} me={me} /></>;
}

function Lobby({ state, pack, ci, me, name, setName, joined, ctx, onJoin, onStart }: { state: RoomState; pack: RacePack; ci: number; me: string; name: string; setName: (s: string) => void; joined: boolean; ctx: RoomCtx; onJoin: () => void; onStart: () => void }) {
  const car = pack.cars[ci], colour = roomFor(car.team), phone = useMedia("(max-width: 900px)"), host = state.players.find((p) => p.host), guest = !!host && host.pid !== me, rematch = (state.round ?? 1) > 1; useRoom(DARK);
  const [copied, setCopied] = useState(""), link = `${location.origin}/play/room/${state.code}`, crew = [...state.players].sort((a, b) => Number(b.pid === me) - Number(a.pid === me));
  const copy = (text: string, what: string) => { void navigator.clipboard?.writeText(text).then(() => { setCopied(what); setTimeout(() => setCopied(""), 1800); }); };
  const share = async () => { const data = { title: "Pit Wall", text: `Think you're a better strategist than me? Same car, same race. ${shortName(pack.name)} ${pack.year}.`, url: link }; if (phone && navigator.share) { try { await navigator.share(data); } catch { /* closed */ } } else copy(link, "link"); };
  return (
    <section className="room shade lob" data-room style={{ ["--room" as any]: DARK, ["--on" as any]: "#fff", ["--team" as any]: colour }}>
      <style>{CSS}</style>
      <RoomView car={{ team: car.team, code: car.code, n: car.n, tyre: (car.cmp.find((c) => c && c !== "U") ?? "M") as Compound }} shot="hero" offset={phone ? [0, .31] : [.19, .08]} zoom={phone ? .96 : 1} label={`${car.name}'s car. Drag to turn it.`} />
      <div className="wrap lob-in"><div>
        <h1 className="h1">{rematch ? "Rematch" : guest ? `${host!.name} wants to race you` : state.players.length > 1 ? "Ready when you are" : "Your room is open"}</h1>
        <p className="lead">Everyone gets {car.name}'s car in {shortName(pack.name)} {pack.year}, on the same clock. Best pit calls win. BOX-1 is playing too, and it doesn't get nervous.</p>
        <Series room={ctx} me={me} />
        <ul className="lob-crew" aria-label="In the room">
          {crew.map((p) => <li key={p.pid} style={p.pid === me ? { background: "#ffc800", color: "#121314" } : { background: p.color, color: "#121314", opacity: p.online ? 1 : .55 }}><b>{p.name}</b>{p.pid === me ? "You" : !p.online ? "Away" : p.host ? "Invited you" : "Ready"}</li>)}
          <li className="ai"><b>BOX-1</b>AI</li>
          {state.players.length < 2 && joined && <li className="empty"><b>Your friend</b>Not here yet</li>}
        </ul>
        {!joined ? <form className="lob-go" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onJoin(); }}><input className="field" placeholder="Your name" aria-label="Your name" value={name} maxLength={16} onChange={(e) => setName(e.target.value)} /><button className="btn pit" disabled={!name.trim()}>Join</button></form>
          : <div className="lob-go">{state.players.length < 2 ? <><button className="btn big pit" onClick={share}>{copied === "link" ? "Link copied" : "Invite a friend"}</button>{ctx.host && <button className="btn ghost" onClick={onStart}>Start without them</button>}</> : ctx.host ? <><button className="btn big pit" onClick={onStart}>Start the race</button><button className="btn ghost" onClick={share}>{copied === "link" ? "Link copied" : "Invite another"}</button></> : <p className="lob-wait">Waiting for {host?.name ?? "the host"} to start the race.</p>}</div>}
        {joined && <p className="lob-code">Or tell them the room code: <button onClick={() => copy(state.code, "code")} aria-label={`Copy the room code ${state.code}`}>{copied === "code" ? "Copied" : state.code}</button></p>}
      </div></div>
    </section>
  );
}

const CSS = `
.lob { min-height: max(100svh, 700px); display: flex; } .lob-in { position: relative; display: flex; align-items: center; padding-top: var(--nav); padding-bottom: 40px; pointer-events: none; } .lob-in > div { max-width: min(610px, 48vw); } .lob-in button, .lob-in form { pointer-events: auto; }
.lob .h1 { font-size: clamp(42px, 5.6vw, 82px); overflow-wrap: anywhere; } .lob .lead { margin-top: 20px; } .lob .series { margin-top: 20px; }
.lob-crew { list-style: none; padding: 0; margin: 26px 0 0; display: flex; gap: 8px; flex-wrap: wrap; } .lob-crew li { display: grid; padding: 10px 18px 12px; border-radius: 14px; font-size: 14px; line-height: 1.35; min-width: 108px; } .lob-crew b { font-size: 18px; letter-spacing: -.02em; } .lob-crew .ai { background: #fff; color: var(--text); } .lob-crew .empty { box-shadow: inset 0 0 0 1.5px var(--edge); }
.lob-go { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-top: 26px; } .lob-go input { box-shadow: none; width: 230px; } .lob-wait { font-weight: 600; font-size: 18px; }
.lob-code { margin-top: 20px; font-weight: 520; } .lob-code button { border: 0; background: none; padding: 0 0 1px; cursor: pointer; font-weight: 720; letter-spacing: .09em; font-size: 18px; border-bottom: 2px solid var(--edge); }
@media (min-width: 901px) and (max-width: 1320px) { .lob .lead { max-width: 33vw; } }
@media (max-width: 900px) { .lob-in > div { max-width: none; } .lob-in { align-items: flex-start; padding-top: calc(var(--nav) + 12px); } .lob .lead { font-size: 16px; margin-top: 12px; } .lob-crew { margin-top: 16px; } .lob-crew li { padding: 7px 13px 9px; min-width: 0; } .lob-crew b { font-size: 16px; } .lob-go { margin-top: 16px; } .lob-code { margin-top: 12px; } }
`;
