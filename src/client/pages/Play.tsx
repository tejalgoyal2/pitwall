import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { Compound, RacePack } from "../../shared/types";
import { COMPOUND_COLOR, COMPOUND_NAME, DRY } from "../../shared/types";
import { leaderLapAt, statusAt } from "../../shared/state";
import { realStrategy, simulate, virtualAt, type Strategy } from "../../shared/sim";
import type { GbmModel } from "../../shared/gbm";
import { wetShare } from "../../shared/strategy";
import { lapCost, liveTyreModel } from "../../shared/tyre";
import {
  aiCall, askEngineer, fmtDelta, Link, loadIndex, loadModel, loadPack, navigate, raceTimeAt, towerAt, useAsync, useClock, useKey,
} from "../lib";
import { CompoundPicker, Info, Loading, StintBar, Tower, TrackMap, TrackThumb, Tyre } from "../components";
import { Scrubber } from "./Watch";
import { CarStage } from "../hero/CarStage";

const PACE = [
  { ms: 2200, label: "Quick", note: "about 2 minutes" },
  { ms: 3500, label: "Standard", note: "about 3–4 minutes" },
  { ms: 6000, label: "Relaxed", note: "about 6 minutes" },
];

export default function Play({ path }: { path: string }) {
  if (path.startsWith("/play/room/")) { const c = path.split("/")[3]; return <RoomPage key={c} code={c} />; }
  if (path === "/play/solo") return <SoloPage />;
  return <Setup />;
}

// ============================================================ setup
function Setup() {
  const qs = new URLSearchParams(location.search);
  const idx = useAsync(loadIndex, []);
  const [race, setRace] = useState<number | null>(qs.get("race") ? Number(qs.get("race")) : null);
  const rid = race ?? idx.data?.[0]?.id ?? null;
  const entry = idx.data?.find((r) => r.id === rid);
  const [year, setYear] = useState<number | null>(null);
  const pack = useAsync(() => (rid ? loadPack(rid) : Promise.resolve(null)), [rid]);
  const [driver, setDriver] = useState<string | null>(qs.get("driver"));
  const [pace, setPace] = useState(PACE[1].ms);
  const [join, setJoin] = useState("");
  const [me, setMe] = useState(savedName);
  const [busy, setBusy] = useState(false);
  const cars = useMemo(() => (pack.data ? pack.data.cars.filter((c) => c.result.pos && !c.result.dnf).sort((a, b) => (a.result.pos ?? 99) - (b.result.pos ?? 99)) : []), [pack.data]);
  const pick = driver && cars.some((c) => c.code === driver) ? driver : cars[Math.min(5, cars.length - 1)]?.code;
  const pc = cars.find((c) => c.code === pick);
  const years = [...new Set((idx.data ?? []).map((r) => r.year))].sort((a, b) => b - a);
  const y = year ?? entry?.year ?? years[0];
  const races = (idx.data ?? []).filter((r) => r.year === y).sort((a, b) => a.round - b.round);

  const createRoom = async () => {
    if (!rid || !pick) return;
    setBusy(true);
    try {
      saveName(me.trim());
      const r = await fetch("/api/room", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ race: rid, driver: pick, msPerLap: pace }) }).then((r) => r.json());
      if (r.code) navigate(`/play/room/${r.code}${me.trim() ? "?host=1" : ""}`);
    } finally { setBusy(false); }
  };
  useEffect(() => { if (location.hash === "#friends" && pack.data) setTimeout(() => { const el = document.getElementById("friends"); el?.scrollIntoView({ block: "center", behavior: "smooth" }); el?.querySelector("input")?.focus({ preventScroll: true }); }, 200); }, [!!pack.data]);
  const realStops = pack.data && pc ? realStrategy(pack.data, pack.data.cars.indexOf(pc)).stops : [];

  return (
    <div className="wrap" style={{ paddingTop: 44, paddingBottom: 40 }}>
      <style>{SETUP_CSS}</style>
      <h1 className="h1" style={{ fontSize: "clamp(56px, 7vw, 104px)" }}>Your car. <span style={{ color: "var(--you)" }}>Your calls.</span></h1>
      <p className="lead" style={{ marginTop: 18 }}>A real race replays exactly as it happened, except for your car. You decide when it pits and which tyres it gets. The AI makes its own calls for the same car. At the flag, we compare.</p>

      <ol className="how3">
        <li><b>1</b><div><div className="h3">Pick a race and a car</div><span>Any Grand Prix since 2023, any finisher.</span></div></li>
        <li><b>2</b><div><div className="h3">Each lap: stay out, or box</div><span>Fresh tyres are faster, but a stop costs ~20 s.</span></div></li>
        <li><b>3</b><div><div className="h3">See who'd have finished higher</div><span>You vs the AI vs the real team.</span></div></li>
      </ol>

      <div className="setup">
        <div style={{ display: "grid", gap: 20, minWidth: 0 }}>
          <div className="panel">
            <div className="panel-h">1 · Race <span className="end"><div className="seg">{years.map((v) => <button key={v} className={v === y ? "on" : ""} onClick={() => setYear(v)}>{v}</button>)}</div></span></div>
            <div className="panel-b race-grid">
              {!idx.data ? <div className="spinner" /> : races.map((r) => (
                <button key={r.id} className={`pick-race${r.id === rid ? " on" : ""}`} onClick={() => { setRace(r.id); setDriver(null); }}>
                  <TrackThumb track={r.track} color={r.id === rid ? "var(--you)" : "var(--dim)"} size={34} />
                  <span style={{ minWidth: 0 }}>
                    <span className="dim" style={{ fontSize: 11.5, display: "block" }}>Round {r.round}</span>
                    <span style={{ fontWeight: 600, fontSize: 14, display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name.replace(" Grand Prix", "")}</span>
                  </span>
                  {(r.sc > 0 || r.wet) && <span className="flags">{r.sc > 0 && <i title="Safety car" style={{ background: "var(--amber)" }} />}{r.wet && <i title="Wet running" style={{ background: "#3e8ee8" }} />}</span>}
                </button>
              ))}
            </div>
          </div>

          <div className="panel">
            <div className="panel-h">2 · Car <span className="sub">· sorted by real finishing position</span></div>
            <div className="panel-b">
              {!pack.data ? <div className="spinner" /> : (
                <div className="car-grid">
                  {cars.map((c) => {
                    const stops = realStrategy(pack.data!, pack.data!.cars.indexOf(c)).stops;
                    return (
                      <button key={c.n} className={`pick-car${pick === c.code ? " on" : ""}`} onClick={() => setDriver(c.code)} style={{ ["--team" as any]: c.color }}>
                        <span className="pc-top"><span className="pc-code">{c.code}</span><span className="dim" style={{ fontSize: 12 }}>P{c.grid ?? "?"} → <b style={{ color: "var(--text)" }}>P{c.result.pos}</b></span></span>
                        <span className="dim" style={{ fontSize: 12, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.team} · {stops.length} stop{stops.length === 1 ? "" : "s"}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        <aside className="panel brief">
          <div className="eyebrow">Your race</div>
          {entry && pc && pack.data ? (
            <>
              <div className="display" style={{ fontSize: 24, marginTop: 8, lineHeight: 1.15 }}>{entry.year} {entry.name.replace(" Grand Prix", " GP")}</div>
              <div className="brief-car"><CarStage cars={[{ spec: { team: pc.team, color: pc.color, year: entry.year, number: pc.n, tyre: COMPOUND_COLOR[(pc.cmp.find(Boolean) ?? "M") as Compound] } }]} height={170} /></div>
              <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 14 }}>
                <span style={{ width: 4, height: 36, borderRadius: 2, background: pc.color }} />
                <div><div style={{ fontWeight: 600, fontSize: 16 }}>{pc.name}</div><div className="dim" style={{ fontSize: 13 }}>{pc.team}</div></div>
              </div>
              <div className="brief-facts">
                <div><span>Starts</span><b>P{pc.grid ?? "?"} on <Tyre c={(pc.cmp.find(Boolean) ?? "M") as Compound} /></b></div>
                <div><span>Real team</span><b>P{pc.result.pos} · {realStops.length} stop{realStops.length === 1 ? "" : "s"}</b></div>
                <div><span>Length</span><b>{pack.data.laps} laps</b></div>
              </div>
              <div style={{ marginTop: 18 }}>
                <div style={{ fontSize: 13, fontWeight: 600, display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>Pace <Info>How fast the replay runs. Calls get harder when laps go by quickly.</Info></div>
                <div className="seg" style={{ width: "100%" }}>{PACE.map((p) => <button key={p.ms} style={{ flex: 1 }} className={p.ms === pace ? "on" : ""} onClick={() => setPace(p.ms)}>{p.label}</button>)}</div>
                <div className="dim" style={{ fontSize: 12.5, marginTop: 6 }}>The whole race takes {PACE.find((p) => p.ms === pace)?.note}.</div>
              </div>
              <div style={{ display: "grid", gap: 10, marginTop: 22 }}>
                <button className="btn you" disabled={!pick || !rid} onClick={() => navigate(`/play/solo?race=${rid}&driver=${pick}&pace=${pace}`)}>Race against the AI <span className="arr">→</span></button>
                <div className="friends" id="friends">
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Play with friends</div>
                  <input className="field" placeholder="Your name (your friends will see it)" value={me} maxLength={16} onChange={(e) => setMe(e.target.value)} aria-label="Your name" style={{ width: "100%", height: 42, marginBottom: 8 }} />
                  <button className="btn ghost" style={{ width: "100%" }} disabled={!pick || !rid || busy || !me.trim()} onClick={createRoom}>{busy ? "Opening a room…" : "Create a room and invite"}</button>
                </div>
                <form onSubmit={(e) => { e.preventDefault(); if (join.length === 5) navigate(`/play/room/${join}`); }} style={{ display: "flex", gap: 8 }}>
                  <input className="field" placeholder="Room code" value={join} maxLength={5} onChange={(e) => setJoin(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} style={{ flex: 1, fontFamily: "var(--mono)", letterSpacing: ".18em", height: 42 }} aria-label="Room code" />
                  <button className="btn ghost sm" style={{ height: 42 }} disabled={join.length !== 5}>Join</button>
                </form>
              </div>
            </>
          ) : <div className="spinner" style={{ marginTop: 16 }} />}
          <div className="divider" />
          <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8 }}>Good to know</div>
          <ul className="rules">
            <li>Press <span className="kbd">B</span> or the BOX button to pit at the end of the current lap. Pick tyres with <span className="kbd">1</span>–<span className="kbd">5</span>.</li>
            <li>In a dry race you must use two different dry compounds.<Info title="The two-compound rule">F1 rules require every car to run at least two of Soft, Medium and Hard in a dry race. Finish on one compound and you're disqualified.</Info></li>
            <li>Stops are much cheaper under a safety car.<Info title="Why safety cars matter">Everyone drives slowly behind the safety car, so the time lost in the pit lane is roughly halved. Teams often pit immediately.</Info></li>
          </ul>
        </aside>
      </div>
    </div>
  );
}

// ============================================================ solo
function SoloPage() {
  const qs = new URLSearchParams(location.search);
  const race = Number(qs.get("race"));
  const pack = useAsync(() => loadPack(race), [race]);
  const model = useAsync(loadModel, []);
  const [startAt, setStartAt] = useState<number | null>(null);
  const [stops, setStops] = useState<Strategy["stops"]>([]);
  const [run, setRun] = useState(0);
  if (!pack.data || model.data === undefined) return <Loading label="Loading race" />;
  const ci = Math.max(0, pack.data.cars.findIndex((c) => c.code === qs.get("driver")));
  const msPerLap = Number(qs.get("pace") ?? 3500);
  return (
    <Game key={run} pack={pack.data} model={model.data} ci={ci} msPerLap={msPerLap}
      startAt={startAt} onStart={() => setStartAt(Date.now() + 3500)}
      stops={stops} onBox={(s) => setStops((x) => [...x, s])} onUndo={() => setStops((x) => x.slice(0, -1))}
      onRestart={() => { setStops([]); setStartAt(null); setRun((r) => r + 1); }} mode="solo" />
  );
}

// ============================================================ room
interface RoomPlayer { pid: string; name: string; color: string; host: boolean; stops: Strategy["stops"]; online: boolean; joinedAt?: number }
interface RoomState {
  code: string; race: number; driver: string; msPerLap: number; laps: number; status: "lobby" | "running" | "done"; startAt: number | null; players: RoomPlayer[];
  results?: { pid: string; name: string; delta: number; finish: number; legal: boolean; note: string | null }[];
  series?: Record<string, number>; round?: number; next?: string;
}
export interface FeedItem { id: number; pid: string; name: string; color: string; text: string; kind: "say" | "stop" | "join"; lap?: number }
/** Same list as the server (src/worker/room.ts): only the index goes over the wire. */
const RADIO = ["Box, box!", "Stay out", "Good call", "That's a mistake", "Undercut's on", "Push now", "Copy", "Tyres are gone"];

function pidStore() {
  try { let v = localStorage.getItem("pw-pid"); if (!v) { v = crypto.randomUUID(); localStorage.setItem("pw-pid", v); } return v; } catch { return crypto.randomUUID(); }
}
const savedName = () => { try { return localStorage.getItem("pw-name") ?? ""; } catch { return ""; } };
const saveName = (n: string) => { try { localStorage.setItem("pw-name", n); } catch { /* private mode */ } };

function RoomPage({ code }: { code: string }) {
  const [state, setState] = useState<RoomState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [name, setName] = useState(savedName);
  const pid = useMemo(pidStore, []);
  const autoJoin = new URLSearchParams(location.search).has("host");
  const [joined, setJoined] = useState(autoJoin && !!savedName());
  const [offset, setOffset] = useState(0);
  const ws = useRef<WebSocket | null>(null);
  const pack = useAsync(() => (state ? loadPack(state.race) : Promise.resolve(null)), [state?.race]);
  const model = useAsync(loadModel, []);
  const [toast, setToast] = useState<string | null>(null);
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const flash = (t: string, ms = 3000) => { setToast(t); setTimeout(() => setToast((x) => (x === t ? null : x)), ms); };
  const pushFeed = (f: Omit<FeedItem, "id">) => setFeed((x) => [...x.slice(-40), { ...f, id: Date.now() + Math.random() }]);

  useEffect(() => {
    if (!joined) return;
    let alive = true, retry: any;
    const connect = () => {
      const s = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/room/${code}`);
      ws.current = s;
      s.onopen = () => { setErr(null); s.send(JSON.stringify({ t: "hello", pid, name: name || "Player" })); s.send(JSON.stringify({ t: "ping", c: Date.now() })); };
      s.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.t === "room") setState(m.state);
        if (m.t === "pong") { const rtt = Date.now() - m.c; setOffset(m.now - (m.c + rtt / 2)); }
        if (m.t === "joined" && m.pid !== pid) { flash(`${m.name} joined the pit wall`); pushFeed({ pid: m.pid, name: m.name, color: "var(--dim)", text: "joined the room", kind: "join" }); }
        if (m.t === "stop") {
          setState((st) => st && { ...st, players: st.players.map((p) => (p.pid === m.pid ? { ...p, stops: [...p.stops.filter((x) => x.lap !== m.lap), { lap: m.lap, cmp: m.cmp }] } : p)) });
          pushFeed({ pid: m.pid, name: m.name, color: "", text: `boxes end of lap ${m.lap} for ${COMPOUND_NAME[m.cmp as Compound]}s`, kind: "stop", lap: m.lap });
          if (m.pid !== pid) flash(`${m.name} boxed for ${COMPOUND_NAME[m.cmp as Compound]}s on lap ${m.lap}`);
        }
        if (m.t === "say") pushFeed({ pid: m.pid, name: m.name, color: m.color, text: RADIO[m.k] ?? "", kind: "say" });
        if (m.t === "rematch") navigate(`/play/room/${m.code}`);
        if (m.t === "error") flash(m.msg, 2500);
      };
      s.onclose = () => { if (alive) retry = setTimeout(connect, 1500); };
      s.onerror = () => setErr("Connection problem, retrying…");
    };
    connect();
    return () => { alive = false; clearTimeout(retry); ws.current?.close(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joined, code, pid]);

  useEffect(() => {
    fetch(`/api/room/${code}/state`).then((r) => r.json()).then((s: RoomState | null) => {
      if (!s) { setErr("No such room"); return; }
      setState(s);
      // coming back (or arriving from a rematch): you're already on the list, so walk straight in
      if (savedName() && s.players.some((p) => p.pid === pid)) setJoined(true);
    }).catch(() => setErr("No such room"));
  }, [code, pid]);

  if (err && !state) return <div className="wrap" style={{ padding: 60 }}><h1 className="h2">{err}</h1><p className="muted">Room codes last as long as the room does. Ask your friend for a fresh link, or start your own.</p><Link to="/play" className="btn ghost sm">Back to Play</Link></div>;
  if (!state || !pack.data || model.data === undefined) return <Loading label="Joining room" />;
  const me = state.players.find((p) => p.pid === pid);
  const ci = Math.max(0, pack.data.cars.findIndex((c) => c.code === state.driver));
  const send = (m: unknown) => ws.current?.send(JSON.stringify(m));

  if (!joined || state.status === "lobby" || !me) {
    return (
      <>
        {toast && <div className="toast fade-in">{toast}</div>}
        <Lobby state={state} pack={pack.data} ci={ci} pid={pid} name={name} setName={setName} joined={joined && !!me}
          onJoin={() => { saveName(name.trim()); setJoined(true); }} onStart={() => send({ t: "start" })} />
      </>
    );
  }

  const roomCtx: RoomCtx = { feed, onSay: (k) => send({ t: "say", k }), series: state.series ?? {}, round: state.round ?? 1, host: me.host, players: state.players, onRematch: (race, driver) => send({ t: "rematch", race, driver }), next: state.next };
  // a finished room opens straight onto the result (the race is over; no point replaying it)
  if (state.status === "done" && state.startAt && Date.now() > state.startAt + state.laps * state.msPerLap + 3000) {
    return (
      <>
        {toast && <div className="toast fade-in">{toast}</div>}
        <Results pack={pack.data} ci={ci} stops={me.stops} aiStops={aiRace(pack.data, model.data, ci)} mode="multi" others={state.players.filter((p) => p.pid !== pid)} serverResults={state.results} myPid={pid} room={roomCtx} />
      </>
    );
  }
  return (
    <>
      {toast && <div className="toast fade-in">{toast}</div>}
      <Game pack={pack.data} model={model.data} ci={ci} msPerLap={state.msPerLap} startAt={state.startAt ? state.startAt - offset : null}
        stops={me.stops} onBox={(s) => send({ t: "box", cmp: s.cmp })} mode="multi"
        others={state.players.filter((p) => p.pid !== pid)} serverResults={state.status === "done" ? state.results : undefined} myPid={pid}
        room={roomCtx} />
    </>
  );
}

/** The AI's whole race, computed causally lap by lap (same rule as the live game). */
function aiRace(pack: RacePack, model: GbmModel | null, ci: number): Strategy["stops"] {
  const s: Strategy = { stops: [] };
  for (let L = 1; L <= pack.laps - 2; L++) {
    const c = aiCall(pack, model, L, ci, virtualAt(pack, ci, s, L));
    const last = s.stops[s.stops.length - 1]?.lap ?? 0;
    if (c?.box && L + 1 - last >= 4) s.stops.push({ lap: L + 1, cmp: c.engine.compound });
  }
  return s.stops;
}

function rivalryLine(series: Record<string, number>, players: RoomPlayer[], pid: string) {
  const rows = players.map((p) => ({ p, w: series[p.pid] ?? 0 })).sort((a, b) => Number(b.p.pid === pid) - Number(a.p.pid === pid));
  if (!rows.some((r) => r.w > 0)) return null;
  return rows;
}

function Lobby({ state, pack, ci, pid, name, setName, joined, onJoin, onStart }: {
  state: RoomState; pack: RacePack; ci: number; pid: string; name: string; setName: (s: string) => void; joined: boolean; onJoin: () => void; onStart: () => void;
}) {
  const car = pack.cars[ci];
  const me = state.players.find((p) => p.pid === pid);
  const host = state.players.find((p) => p.host);
  const invited = !!host && host.pid !== pid;
  const link = `${location.origin}/play/room/${state.code}`;
  const [copied, setCopied] = useState(false);
  const typed = useDeferredValue(name.trim());
  const spec = { team: car.team, color: car.color, year: pack.year, number: car.n, tyre: COMPOUND_COLOR[(car.cmp.find(Boolean) ?? "M") as Compound] };
  // everyone in the room gets the same car in their own painted pit box; you're always first
  const crew = [...state.players].sort((a, b) => Number(b.pid === pid) - Number(a.pid === pid) || Number(b.host) - Number(a.host));
  const bays = [
    ...crew.slice(0, 4).map((p) => ({ spec, plate: { title: p.pid === pid ? (p.name || "You") : p.name, sub: p.pid === pid ? (p.host ? "You · host" : "You") : p.host ? "Invited you" : p.online ? "Ready" : "Away", color: p.pid === pid ? "#e2560f" : p.color } })),
    ...(!me ? [{ spec, plate: { title: typed || "You?", sub: "Your box", color: "#e2560f" } }] : []),
  ];
  const share = async () => {
    const text = `${me?.name || "I"} challenged you to beat the pit wall: ${pack.year} ${pack.name}, ${car.name}'s car.`;
    if (navigator.share) { try { await navigator.share({ title: "Pit Wall", text, url: link }); return; } catch { /* cancelled */ } }
    navigator.clipboard?.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000);
  };
  const riv = rivalryLine(state.series ?? {}, state.players, pid);

  return (
    <div className="wrap lobby" style={{ paddingTop: 36, paddingBottom: 48 }}>
      <style>{LOBBY_CSS}</style>
      <div className="lb-top">
        <span className="lb-code" title="Room code">{state.code}</span>
        <span className="dim">{(state.round ?? 1) > 1 ? `Rematch · race ${state.round}` : "Private room"} · {pack.year} {pack.name.replace(" Grand Prix", " GP")} · {pack.laps} laps</span>
      </div>
      <h1 className="h1 lb-h">
        {(state.round ?? 1) > 1
          ? (invited ? <><span style={{ color: host!.color }}>{host!.name}</span> wants a rematch.</> : <>Rematch is on.</>)
          : invited ? <><span style={{ color: host!.color }}>{host!.name}</span> invited you.</> : state.players.length > 1 ? <>Your friends are here.</> : <>Your room is ready.</>}
      </h1>
      <p className="lead" style={{ marginTop: 12, maxWidth: 700 }}>
        {invited ? "You both" : "Everyone"} run the pit wall for <b style={{ color: car.color }}>{car.name}</b>'s {car.team}, on one shared clock. Every call is broadcast live. The AI strategist plays too. Best finish wins the round.
      </p>

      <div className="lb-garage">
        <CarStage cars={bays} boxes height="clamp(260px, 42vh, 440px)" view="three-quarter" />
        {riv && (
          <div className="lb-series" aria-label="Head-to-head series">
            <span className="dim">Series</span>
            {riv.map((r, i) => <span key={r.p.pid}>{i > 0 && <i>–</i>}<b style={{ color: r.p.pid === pid ? "var(--you)" : r.p.color }}>{r.w}</b> {r.p.pid === pid ? "You" : r.p.name}</span>)}
          </div>
        )}
      </div>

      <div className="lb-grid">
        <div className="panel">
          <div className="panel-h">On the pit wall <span className="sub">· {state.players.length} of 8</span></div>
          <div className="panel-b lb-crew">
            {crew.map((p) => (
              <div key={p.pid} className="lb-row">
                <span className="lb-dot" style={{ background: p.pid === pid ? "var(--you)" : p.color, opacity: p.online || p.pid === pid ? 1 : 0.3 }} />
                <span className="lb-name">{p.name}</span>
                {p.host && <span className="tag">{p.pid === pid ? "Host" : "Invited you"}</span>}
                {p.pid === pid && <span className="tag you">You</span>}
                {!p.online && p.pid !== pid && <span className="dim" style={{ fontSize: 13 }}>away</span>}
              </div>
            ))}
            <div className="lb-row"><span className="lb-dot" style={{ background: "var(--ai)" }} /><span className="lb-name ai">AI strategist</span><span className="tag ai">Always plays</span></div>
            {!joined ? (
              <form className="lb-join" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onJoin(); }}>
                <input className="field" placeholder="Your name" value={name} maxLength={16} autoFocus onChange={(e) => setName(e.target.value)} aria-label="Your name" />
                <button className="btn you" disabled={!name.trim()}>{invited ? `Join ${host!.name}` : "Join room"} <span className="arr">→</span></button>
              </form>
            ) : me?.host ? (
              <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginTop: 8 }}>
                <button className="btn you" onClick={onStart}>Start the race <span className="arr">→</span></button>
                <span className="dim" style={{ fontSize: 14 }}>{state.players.length < 2 ? "Waiting for a friend? You can also start alone." : "Everyone's lights go out together."}</span>
              </div>
            ) : <div className="lb-wait"><span className="pulse" />Waiting for {host?.name ?? "the host"} to start the race…</div>}
          </div>
        </div>

        <div className="panel">
          <div className="panel-h">Invite a friend</div>
          <div className="panel-b" style={{ display: "grid", gap: 12 }}>
            <div className="lb-link"><code>{link.replace(/^https?:\/\//, "")}</code></div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button className="btn ghost sm" onClick={share}>{copied ? "Link copied" : "Share invite"}</button>
              <button className="btn ghost sm" onClick={() => { navigator.clipboard?.writeText(state.code); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>Copy code</button>
            </div>
            <div className="dim" style={{ fontSize: 13.5, lineHeight: 1.5 }}>They'll see your name and your car in the garage, and can join from the link or by typing <b>{state.code}</b> on the Play page.</div>
          </div>
        </div>
      </div>
    </div>
  );
}

const LOBBY_CSS = `
.lb-top { display: flex; gap: 14px; align-items: center; flex-wrap: wrap; font-size: 14px; }
.lb-code { font-family: var(--display); font-stretch: var(--cond); font-weight: 800; font-size: 18px; letter-spacing: .18em; padding: 4px 10px; background: var(--board); color: var(--flag); border-radius: 2px; }
.lb-h { font-size: clamp(44px, 6.6vw, 92px); margin-top: 16px; }
.lb-garage { position: relative; margin-top: 10px; border-bottom: 1px solid var(--line-2); }
.lb-series { position: absolute; right: 0; top: 10px; display: flex; gap: 10px; align-items: baseline; font-size: 15px; background: var(--s1); border: 1px solid var(--line-2); padding: 8px 12px; }
.lb-series b { font-family: var(--display); font-stretch: var(--cond); font-size: 26px; line-height: 1; }
.lb-series i { font-style: normal; color: var(--dim); margin: 0 6px; }
.lb-grid { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); gap: 20px; margin-top: 22px; align-items: start; }
.lb-crew { display: grid; gap: 10px; }
.lb-row { display: flex; gap: 10px; align-items: center; min-height: 28px; }
.lb-dot { width: 12px; height: 12px; border-radius: 50%; flex: none; }
.lb-name { font-weight: 650; font-size: 17px; }
.lb-join { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 8px; }
.lb-join .field { flex: 1; min-width: 180px; height: 46px; font-size: 16px; }
.lb-wait { display: flex; gap: 10px; align-items: center; color: var(--muted); font-size: 15px; margin-top: 8px; }
.pulse { width: 10px; height: 10px; border-radius: 50%; background: var(--green); animation: pw-pulse 1.4s ease-in-out infinite; }
@keyframes pw-pulse { 0%, 100% { opacity: .25; transform: scale(.8); } 50% { opacity: 1; transform: scale(1); } }
.lb-link code { display: block; font-size: 15px; padding: 10px 12px; background: var(--s2); border-radius: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (max-width: 860px) { .lb-grid { grid-template-columns: 1fr; } .lb-series { position: static; margin: 8px 0 12px; } }
`;

// ============================================================ the game
function Game(props: {
  pack: RacePack; model: GbmModel | null; ci: number; msPerLap: number; startAt: number | null; onStart?: () => void;
  stops: Strategy["stops"]; onBox: (s: { lap: number; cmp: Compound }) => void; onUndo?: () => void; onRestart?: () => void;
  mode: "solo" | "multi"; others?: RoomPlayer[]; serverResults?: RoomState["results"]; myPid?: string; room?: RoomCtx;
}) {
  const { pack, model, ci, msPerLap, startAt, stops } = props;
  const car = pack.cars[ci];
  const clock = useClock({ laps: pack.laps, msPerLap, startAt });
  const p = startAt ? clock.p : 0;
  const t = raceTimeAt(pack, p);
  const lap = Math.min(pack.laps, leaderLapAt(pack, t));
  const done = Math.floor(p);
  const st = statusAt(pack, lap);
  const finished = p >= pack.laps;
  const msToGo = startAt ? startAt - Date.now() : null;

  const wet = wetShare(pack, Math.max(1, done)) > 0.4;
  const [cmp, setCmp] = useState<Compound>(() => ((car.cmp.find(Boolean) === "H" ? "M" : "H") as Compound));
  useEffect(() => { if (wet && (cmp === "S" || cmp === "M" || cmp === "H")) setCmp("I"); if (!wet && (cmp === "I" || cmp === "W")) setCmp("M"); }, [wet]);

  // AI rival: runs the whole race causally with its own tyres
  const [ai, setAi] = useState<{ stops: Strategy["stops"]; calls: Map<number, { p: number; box: boolean; reasons: string[] }> }>({ stops: [], calls: new Map() });
  const aiDone = useRef(0);
  useEffect(() => {
    if (!startAt) return;
    let changed = false;
    const s = { stops: [...ai.stops], calls: new Map(ai.calls) };
    for (let L = aiDone.current + 1; L <= Math.min(done, pack.laps - 2); L++) {
      const v = virtualAt(pack, ci, s, L);
      const c = aiCall(pack, model, L, ci, v);
      aiDone.current = L;
      if (!c) continue;
      s.calls.set(L, { p: c.p, box: c.box, reasons: c.engine.reasons });
      const last = s.stops[s.stops.length - 1]?.lap ?? 0;
      if (c.box && L + 1 - last >= 4) s.stops.push({ lap: L + 1, cmp: c.engine.compound });
      changed = true;
    }
    if (changed) setAi(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, startAt]);

  // AI radio (LLM) on its box calls, in solo only (saves the free quota)
  const [radio, setRadio] = useState<{ lap: number; text: string; model?: string } | null>(null);
  const lastRadio = useRef(0);
  useEffect(() => {
    const s = ai.stops[ai.stops.length - 1];
    if (!s || s.lap === lastRadio.current || props.mode !== "solo") return;
    lastRadio.current = s.lap;
    setRadio({ lap: s.lap, text: `Box, box. ${COMPOUND_NAME[s.cmp]}s.` });
    askEngineer({ race_id: pack.id, lap: s.lap - 1, driver: car.code, stops: ai.stops.slice(0, -1).map((x) => ({ lap: x.lap, compound: x.cmp })) })
      .then((r) => r?.radio && setRadio({ lap: s.lap, text: r.radio, model: r.source === "llm" ? r.model : undefined }))
      .catch(() => {});
  }, [ai.stops.length]);

  // ---- events: short toasts for the moments that matter
  const [events, setEvents] = useState<{ id: number; text: string; tone: "amber" | "ai" | "real" | "you" | "red" }[]>([]);
  const seen = useRef(new Set<string>());
  const push = (k: string, text: string, tone: "amber" | "ai" | "real" | "you" | "red") => {
    if (seen.current.has(k)) return;
    seen.current.add(k);
    const id = Date.now() + Math.random();
    setEvents((e) => [...e.slice(-2), { id, text, tone }]);
    setTimeout(() => setEvents((e) => e.filter((x) => x.id !== id)), 4200);
  };
  useEffect(() => {
    if (!startAt || done < 1) return;
    const s = statusAt(pack, done + 1), ps = statusAt(pack, done);
    if ((s === "S" || s === "V") && ps === "G") push(`sc${done}`, `${s === "S" ? "Safety car" : "Virtual safety car"}: a stop now costs about ${Math.round(pack.pitLossSC)}s instead of ${Math.round(pack.pitLoss)}s`, "amber");
    if (s === "R" && ps !== "R") push(`red${done}`, "Red flag: tyre changes are free while the race is stopped", "red");
    const rs = realStrategy(pack, ci).stops.find((x) => x.lap === done);
    if (rs) push(`real${done}`, `The real ${car.team} car just boxed for ${COMPOUND_NAME[rs.cmp]}s`, "real");
    const as = ai.stops.find((x) => x.lap === done);
    if (as) push(`ai${done}`, `The AI boxed for ${COMPOUND_NAME[as.cmp]}s`, "ai");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, startAt]);

  // ---- player input
  const lastStop = stops[stops.length - 1]?.lap ?? 0;
  const frac = p - Math.floor(p);
  const nextIn = frac < 0.85 ? done + 1 : done + 2;
  const pending = stops.find((s) => s.lap >= done + 1);
  const live = !!startAt && !finished && msToGo != null && msToGo <= 0;
  const canBox = live && nextIn < pack.laps && nextIn - lastStop >= 2 && !pending;
  const box = () => { if (canBox) props.onBox({ lap: nextIn, cmp }); };
  useKey((e) => {
    if (e.key === "b" || e.key === "B" || e.code === "Space") { e.preventDefault(); box(); }
    const k = Number(e.key);
    if (k >= 1 && k <= 5) setCmp((["S", "M", "H", "I", "W"] as Compound[])[k - 1]);
  });

  const myVirt = virtualAt(pack, ci, { stops }, Math.max(1, done));
  const aiVirt = virtualAt(pack, ci, ai, Math.max(1, done));
  const ghosts = [
    { key: "you", ghost: "you" as const, label: "your strategy", virt: myVirt },
    { key: "ai", ghost: "ai" as const, label: "AI strategy", virt: aiVirt },
  ];
  const others = props.others ?? [];
  const friendVirt = others.map((o) => ({ o, virt: virtualAt(pack, ci, o, Math.max(1, done)) }));
  const rows = towerAt(pack, t, [...ghosts, ...friendVirt.map(({ o, virt }) => ({ key: `f${o.pid}`, ghost: "friend" as const, label: o.name, virt, color: o.color, text: tag3(o.name) }))]);
  const youRow = rows.find((r) => r.ghost === "you"), aiRow = rows.find((r) => r.ghost === "ai");
  const trackCars = [
    ...pack.cars.map((c, i) => ({ key: `c${i}`, ci: i, color: c.color, code: c.code, t, focus: false })),
    { key: "you", ci, color: "var(--you)", code: "YOU", ghost: "you" as const, t: t - myVirt.delta },
    { key: "ai", ci, color: "var(--ai)", code: "AI", ghost: "ai" as const, t: t - aiVirt.delta },
    ...friendVirt.map(({ o, virt }) => ({ key: `f${o.pid}`, ci, color: o.color, code: tag3(o.name), ghost: "friend" as const, gtext: tag3(o.name), t: t - virt.delta })),
  ];
  const otherDeltas = friendVirt.map(({ o, virt }) => ({ ...o, delta: virt.delta, pos: rows.find((r) => r.key === `f${o.pid}`)?.pos }));

  // tyre wear from the live tyre model: seconds per lap lost vs a new set
  const tm = useMemo(() => liveTyreModel(pack, Math.max(1, Math.min(done, pack.laps - 1))), [pack, done]);
  const wear = Math.max(0, lapCost(tm, myVirt.cmp, myVirt.age) - lapCost(tm, myVirt.cmp, 0));
  const scNow = st === "S" || st === "V";
  const lossNow = st === "R" ? 0 : scNow ? pack.pitLossSC : pack.pitLoss;
  const dryUsed = new Set(myVirt.used.filter((c) => DRY.includes(c)));
  const needSecond = !wet && dryUsed.size < 2;

  if (finished && startAt) return <Results {...props} aiStops={ai.stops} />;
  const realNow = realStrategy(pack, ci).stops.filter((s) => s.lap <= done);

  return (
    <div className="pitwall game">
      <style>{GAME_CSS}</style>
      <div className="toasts">{events.map((e) => <div key={e.id} className={`toast-ev fade-in ${e.tone}`}>{e.text}</div>)}</div>

      <div className="pw-top">
        <div style={{ minWidth: 0 }}>
          <div className="dim" style={{ fontSize: 13 }}>{props.mode === "multi" ? `Room with ${others.map((o) => o.name).join(", ") || "the AI"}` : "Solo vs the AI"} · {pack.year} {pack.name.replace(" Grand Prix", " GP")}</div>
          <div className="display" style={{ fontSize: 24, lineHeight: 1.15 }}>You're on the pit wall for <span style={{ color: car.color }}>{car.code}</span></div>
        </div>
        <div className="pw-lap"><span className="dim" style={{ fontSize: 13 }}>Lap</span><span className="num" style={{ fontSize: 40, lineHeight: 0.9 }}>{lap}</span><span className="muted">/ {pack.laps}</span></div>
        <span className={`tag ${st === "G" ? "green" : st === "R" ? "red" : "amber"}`}><span className="dot" />{st === "G" ? "Green flag" : st === "S" ? "Safety car · cheap stops" : st === "V" ? "Virtual SC · cheap stops" : "Red flag · free tyres"}</span>
        <div className="score">
          <ScoreBox who="You" color="var(--you)" pos={youRow?.pos} delta={myVirt.delta} />
          {otherDeltas.slice(0, 2).map((o) => <ScoreBox key={o.pid} who={o.name} color={o.color} pos={o.pos} delta={o.delta} />)}
          <ScoreBox who="AI" color="var(--ai)" pos={aiRow?.pos} delta={aiVirt.delta} />
          <Info title="How the live score works">Estimated position if your strategy had been run instead of the real one, from a tyre model of this race. The time is your car's gap to the real {car.code}: <b>negative is faster</b>. It ignores traffic.</Info>
        </div>
      </div>
      <Scrubber pack={pack} p={p} stops={realNow.map((s) => s.lap)} aiStops={ai.stops.map((s) => s.lap)} youStops={stops.map((s) => s.lap)} />

      <div className="pw-grid game-grid">
        <div className="panel pw-tower">
          <div className="panel-h">Timing <Info title="The YOU and AI rows">Where the car would be running if your strategy (or the AI's) had been used instead of the real one. Every other car is exactly where it really was.</Info></div>
          <div className="scroll" style={{ maxHeight: "calc(100vh - 240px)" }}><Tower rows={rows} focus={ci} /></div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
          <div className="panel flat" style={{ padding: "8px 12px", position: "relative" }}>
            <TrackMap pack={pack} t={t} cars={trackCars} status={st} height="clamp(240px, 46vh, 420px)" />
            {!startAt && (
              <div className="overlay">
                <div className="brief-card">
                  <div className="eyebrow you">Your mission</div>
                  <div className="display" style={{ fontSize: 28, lineHeight: 1.15, marginTop: 8 }}>Beat the real {car.team} pit wall, and the AI.</div>
                  <p className="muted" style={{ fontSize: 15, lineHeight: 1.6, margin: "12px 0 0" }}>{car.name} starts P{car.grid ?? "?"} on {COMPOUND_NAME[(car.cmp.find(Boolean) ?? "M") as Compound]}s. The real team finished P{car.result.pos} with {realStrategy(pack, ci).stops.length} stop(s). Everything else in the race happens exactly as it did.</p>
                  <div className="keys">
                    <span><span className="kbd">B</span> or BOX: pit at the end of this lap</span>
                    <span><span className="kbd">1</span>–<span className="kbd">5</span> choose tyres</span>
                  </div>
                  {props.onStart && <button className="btn you" style={{ marginTop: 18 }} onClick={props.onStart}>Lights out <span className="arr">→</span></button>}
                </div>
              </div>
            )}
            {msToGo != null && msToGo > -900 && <StartLights msToGo={msToGo} />}
          </div>

          <div className="panel decide">
            <div className="d-tyre">
              <div className="dim" style={{ fontSize: 12.5 }}>On the car now</div>
              <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 8 }}>
                <Tyre c={myVirt.cmp} lg />
                <div>
                  <div style={{ fontWeight: 600, fontSize: 16 }}>{COMPOUND_NAME[myVirt.cmp]} · {myVirt.age} lap{myVirt.age === 1 ? "" : "s"} old</div>
                  <div className="muted" style={{ fontSize: 13.5, display: "flex", gap: 6, alignItems: "center" }}>losing {wear.toFixed(1)}s a lap vs new <Info title="Tyre wear">From the tyre model fitted to this race's laps so far: how much slower these tyres are than a fresh set of the same compound. It grows faster the older they get.</Info></div>
                </div>
              </div>
              <div className="wearbar"><i style={{ width: `${Math.min(100, (wear / 2.5) * 100)}%`, background: COMPOUND_COLOR[myVirt.cmp] }} /></div>
              <div className="d-cost" data-cheap={scNow || st === "R"}>
                A stop costs about <b>{Math.round(lossNow)}s</b> right now{scNow ? " (safety car)" : st === "R" ? " (red flag)" : ""}
                {needSecond && done > pack.laps * 0.5 && <div style={{ color: "var(--amber)", marginTop: 4 }}>You still need a second dry compound.</div>}
              </div>
            </div>
            <div className="d-pick">
              <div className="dim" style={{ fontSize: 12.5, marginBottom: 8 }}>Tyres for your next stop</div>
              <CompoundPicker value={cmp} onChange={setCmp} options={wet ? ["I", "W", "S", "M"] : ["S", "M", "H", "I"]} />
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 12 }}>
                {stops.map((s) => <span key={s.lap} className="tag you">Lap {s.lap} <Tyre c={s.cmp} /></span>)}
                {!stops.length && <span className="dim" style={{ fontSize: 13 }}>No stops yet</span>}
              </div>
            </div>
            <div className="d-box">
              <button className={`boxbtn${canBox ? "" : " off"}`} onClick={box} disabled={!canBox}>
                <span className="bb-main">BOX</span>
                <span className="bb-sub">{canBox ? `pit end of lap ${nextIn}` : pending ? "committed" : !live ? "waiting for start" : nextIn >= pack.laps ? "too late" : "just stopped"}</span>
              </button>
              {pending && (
                <div className="you" style={{ fontSize: 13.5, textAlign: "center" }}>
                  Pitting end of lap {pending.lap} for {COMPOUND_NAME[pending.cmp]}s{props.onUndo && <> · <button className="linkbtn" onClick={props.onUndo}>cancel</button></>}
                </div>
              )}
              {!pending && canBox && frac >= 0.85 && <div className="dim" style={{ fontSize: 12.5, textAlign: "center" }}>Too late for this lap's pit entry</div>}
            </div>
          </div>
        </div>

        <div style={{ display: "grid", gap: 16, alignContent: "start" }}>
          <div className="panel">
            <div className="panel-h">Your rival: the AI <span className="end"><span className="tag ai">Same car</span></span></div>
            <div className="panel-b" style={{ display: "grid", gap: 12 }}>
              <StintBar pack={pack} ci={ci} stops={ai.stops} label="AI" color="var(--ai)" upTo={done} />
              <StintBar pack={pack} ci={ci} stops={stops} label="You" color="var(--you)" upTo={done} />
              <StintBar pack={pack} ci={ci} stops={realNow} label="Real" color="var(--muted)" upTo={done} />
              {radio && <div className="radio fade-in"><div className="who"><span className="wave ai"><i /><i /><i /><i /><i /></span>AI radio · lap {radio.lap}{radio.model ? ` · ${radio.model.replace("@cf/", "").replace(/^meta\//, "")}` : ""}</div><div className="msg">{radio.text}</div></div>}
              {(() => { const c = ai.calls.get(Math.min(done, pack.laps - 2)); return c ? <div className="muted" style={{ fontSize: 13.5, lineHeight: 1.5 }}>AI is thinking: {c.box ? <b className="ai">box</b> : "stay out"} ({Math.round(c.p * 100)}%). {c.reasons[0]}</div> : null; })()}
              <div className="dim" style={{ fontSize: 12.5 }}>Real stops are revealed as they happen.</div>
            </div>
          </div>
          {props.room && (
            <RoomPanel room={props.room} myPid={props.myPid!} live={live}
              standings={[{ pid: props.myPid!, name: "You", color: "var(--you)", delta: myVirt.delta, stops }, { pid: "ai", name: "AI", color: "var(--ai)", delta: aiVirt.delta, stops: ai.stops }, ...otherDeltas]} />
          )}
        </div>
      </div>
    </div>
  );
}

const tag3 = (n: string) => (n.trim().split(/\s+/)[0] || "P").slice(0, 3).toUpperCase();

interface RoomCtx {
  feed: FeedItem[]; onSay: (k: number) => void; series: Record<string, number>; round: number; host: boolean;
  players: RoomPlayer[]; onRematch: (race?: number, driver?: string) => void; next?: string;
}

/** Room standings, the pit-wall radio between friends, and a running log of everyone's calls. */
function RoomPanel({ room, myPid, standings, live }: { room: RoomCtx; myPid: string; live: boolean; standings: { pid?: string; name: string; color: string; delta: number; stops: Strategy["stops"] }[] }) {
  const feedRef = useRef<HTMLDivElement>(null);
  useEffect(() => { feedRef.current?.scrollTo({ top: 1e6, behavior: "smooth" }); }, [room.feed.length]);
  const colorOf = (pid: string) => (pid === myPid ? "var(--you)" : room.players.find((p) => p.pid === pid)?.color ?? "var(--dim)");
  return (
    <div className="panel">
      <div className="panel-h">The room <span className="sub">· race {room.round}</span></div>
      <div className="panel-b" style={{ display: "grid", gap: 8 }}>
        {[...standings].sort((a, b) => a.delta - b.delta).map((o, i) => (
          <div key={o.pid ?? i} className="rm-row">
            <span className="num dim">{i + 1}</span>
            <span style={{ width: 10, height: 10, borderRadius: 5, background: o.color }} />
            <span style={{ fontWeight: 650, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{o.name}</span>
            <span className="dim" style={{ fontSize: 12 }}>{o.stops.length} stop{o.stops.length === 1 ? "" : "s"}</span>
            <span className="mono" style={{ fontSize: 13 }}>{fmtDelta(o.delta)}</span>
          </div>
        ))}
        <div className="rm-feed" ref={feedRef} aria-live="polite">
          {room.feed.length === 0 && <div className="dim" style={{ fontSize: 13 }}>Calls and radio from the room show up here.</div>}
          {room.feed.map((f) => (
            <div key={f.id} className={`rm-msg ${f.kind}`}>
              <b style={{ color: colorOf(f.pid) }}>{f.pid === myPid ? "You" : f.name}</b>
              {f.kind === "say" ? <span className="rm-bubble">“{f.text}”</span> : <span className="dim">{f.text}</span>}
            </div>
          ))}
        </div>
        <div className="rm-radio" role="group" aria-label="Radio to the room">
          {RADIO.map((r, k) => <button key={k} className="chip" disabled={!live} onClick={() => room.onSay(k)}>{r}</button>)}
        </div>
      </div>
    </div>
  );
}

function ScoreBox({ who, color, pos, delta }: { who: string; color: string; pos?: number; delta: number }) {
  return (
    <div className="scorebox" style={{ ["--c" as any]: color }}>
      <span className="sb-who">{who}</span>
      <span className="num sb-pos">{pos ? `P${Math.floor(pos)}` : "—"}</span>
      <span className="mono sb-d" style={{ color: delta < -0.05 ? "var(--green)" : delta > 0.05 ? "var(--red)" : "var(--dim)" }}>{fmtDelta(delta)}</span>
    </div>
  );
}

/** Five red lights, one per ~second, then lights out. */
function StartLights({ msToGo }: { msToGo: number }) {
  const total = 3500;
  const on = msToGo > 0 ? Math.min(5, Math.floor(((total - msToGo) / total) * 6)) : 0;
  return (
    <div className="lights-wrap">
      <div className="lights">{[0, 1, 2, 3, 4].map((i) => <span key={i} className={msToGo > 0 && i < on ? "on" : ""} />)}</div>
      {msToGo <= 0 && <div className="display lo fade-in">Lights out!</div>}
    </div>
  );
}

// ============================================================ results
function Results(props: { pack: RacePack; ci: number; stops: Strategy["stops"]; aiStops: Strategy["stops"]; mode: "solo" | "multi"; onRestart?: () => void; serverResults?: RoomState["results"]; others?: RoomPlayer[]; myPid?: string; room?: RoomCtx }) {
  const { pack, ci, stops, aiStops } = props;
  const car = pack.cars[ci];
  const me = simulate(pack, ci, { stops });
  const ai = simulate(pack, ci, { stops: aiStops });
  const real = simulate(pack, ci, realStrategy(pack, ci));
  const beatAi = me.legal && (!ai.legal || me.time < ai.time - 0.05);
  const beatReal = me.legal && me.time < real.time - 0.05;
  const [name, setName] = useState(() => { try { return localStorage.getItem("pw-name") ?? ""; } catch { return ""; } });
  const [sub, setSub] = useState<any>(null);
  const lb = useAsync(() => fetch(`/api/leaderboard?race=${pack.id}&driver=${car.code}`).then((r) => r.json()).catch(() => null), [pack.id, car.code, sub]);
  const submit = async () => {
    try { localStorage.setItem("pw-name", name); } catch { /* */ }
    const r = await fetch("/api/score", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ race: pack.id, driver: car.code, name: name || "Anon", stops, ai: aiStops }) }).then((r) => r.json());
    setSub(r);
  };
  const friends = (props.others ?? []).map((o) => ({ o, r: simulate(pack, ci, { stops: o.stops }) }));
  const t = (r: ReturnType<typeof simulate>) => (r.legal ? r.time : 1e9);
  const duel = friends.length === 1 ? friends[0] : null;
  const humansAhead = friends.filter((f) => t(f.r) < t(me) - 0.05).length;
  const verdict = duel
    ? (Math.abs(t(duel.r) - t(me)) < 0.05 ? `Dead heat with ${duel.o.name}.` : t(me) < t(duel.r) ? `You beat ${duel.o.name}.` : `${duel.o.name} beat you.`)
    : friends.length > 1 ? (humansAhead === 0 ? "You win the room." : `P${humansAhead + 1} of ${friends.length + 1} in the room.`)
    : !me.legal ? "Disqualified" : beatAi && beatReal ? "You beat the pit wall." : beatAi ? "You beat the AI." : beatReal ? "You beat the real team." : "The pit wall wins.";
  const won = friends.length ? humansAhead === 0 && me.legal : beatAi;
  const margin = duel && me.legal && duel.r.legal ? Math.abs(duel.r.time - me.time) : null;
  const rows = [
    { label: "You", color: "var(--you)", r: me, s: stops },
    ...friends.map((f) => ({ label: f.o.name, color: f.o.color, r: f.r, s: f.o.stops })),
    { label: "AI", color: "var(--ai)", r: ai, s: aiStops },
    { label: `Real ${car.team}`, color: "var(--real)", r: real, s: realStrategy(pack, ci).stops },
  ].sort((a, b) => (a.r.legal ? a.r.time : 1e9) - (b.r.legal ? b.r.time : 1e9));
  return (
    <div className="wrap" style={{ paddingTop: 44, maxWidth: 980, paddingBottom: 40 }}>
      <style>{GAME_CSS}</style>
      <div className="eyebrow">Chequered flag · {pack.year} {pack.name} · {car.name}</div>
      <h1 className="h1" style={{ fontSize: "clamp(48px, 7.5vw, 96px)", marginTop: 12, color: !me.legal ? "var(--red)" : won ? "var(--you)" : "var(--text)" }}>{verdict}</h1>
      {margin != null && margin >= 0.05 && <div className="display" style={{ fontSize: 24, marginTop: 6 }}>by {margin.toFixed(1)} seconds{margin < 2 ? ", inside the model's margin. Call it a photo finish." : "."}</div>}
      {props.room && <SeriesBar room={props.room} myPid={props.myPid!} />}
      <p className="lead" style={{ marginTop: 14 }}>Where each strategy would have finished, scored by a tyre model of this exact race.<Info title="How scoring works">We take the real car's race time and adjust it lap by lap for the difference between your tyres and the real ones, plus the pit-stop cost difference (cheaper under a safety car, free under a red flag). Traffic isn't modelled, so treat a second or two as a tie.</Info></p>
      <div style={{ display: "grid", gap: 12, marginTop: 26 }}>
        {rows.map((x, i) => (
          <div key={x.label} className="panel result-row" style={{ ["--c" as any]: x.color }}>
            <span className="num rr-rank">{i + 1}</span>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 650, fontSize: 18, color: x.color }}>{x.label}</div>
              <div className="dim" style={{ fontSize: 13 }}>{x.s.length ? x.s.map((s) => `lap ${s.lap} ${COMPOUND_NAME[s.cmp]}`).join(" → ") : "no stops"}{x.r.note ? ` · ${x.r.note}` : ""}</div>
              <div style={{ marginTop: 10 }}><StintBar pack={pack} ci={ci} stops={x.s} height={10} /></div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div className="num" style={{ fontSize: 34, lineHeight: 1 }}>{x.r.legal ? `P${x.r.finishPos}` : "DSQ"}</div>
              <div className="mono dim" style={{ fontSize: 13, marginTop: 4 }}>{fmtDelta(x.r.delta)} vs real</div>
            </div>
          </div>
        ))}
      </div>
      {props.room && <RematchBar room={props.room} pack={pack} ci={ci} />}
      {props.serverResults && (
        <div className="panel" style={{ marginTop: 18 }}>
          <div className="panel-h">Room results <span className="sub">· re-scored on the server</span></div>
          <table className="t"><tbody>
            {props.serverResults.map((r, i) => <tr key={r.pid} className={r.pid === props.myPid ? "hl" : ""}><td className="n">{i + 1}</td><td>{r.name}</td><td className="n">{r.legal ? `P${r.finish}` : "DSQ"}</td><td className="n">{fmtDelta(r.delta)}</td></tr>)}
          </tbody></table>
        </div>
      )}
      {props.mode === "solo" && (
        <div className="panel" style={{ marginTop: 18 }}>
          <div className="panel-h">Leaderboard <span className="sub">· {car.code} at the {pack.name}</span></div>
          <div className="panel-b" style={{ display: "grid", gap: 14 }}>
            {!sub ? (
              <form style={{ display: "flex", gap: 10, flexWrap: "wrap" }} onSubmit={(e) => { e.preventDefault(); submit(); }}>
                <input className="field" placeholder="Your name for the leaderboard" maxLength={16} value={name} onChange={(e) => setName(e.target.value)} style={{ flex: 1, minWidth: 200 }} aria-label="Leaderboard name" />
                <button className="btn you" disabled={!me.legal}>Submit</button>
              </form>
            ) : <div>You're <b>#{sub.rank}</b> for {car.code} here. The server re-scored your calls: {fmtDelta(sub.delta)}.</div>}
            {lb.data?.rows?.length > 0 && (
              <table className="t"><thead><tr><th className="n">#</th><th>Name</th><th className="n">Finish</th><th className="n">vs real</th><th>Stops</th></tr></thead><tbody>
                {lb.data.rows.map((r: any, i: number) => <tr key={i}><td className="n">{i + 1}</td><td>{r.name}</td><td className="n">P{r.finish_pos}</td><td className="n">{fmtDelta(r.delta)}</td><td className="mono dim" style={{ fontSize: 12.5 }}>{JSON.parse(r.stops).map((s: any) => `L${s.lap} ${s.cmp}`).join(" · ")}</td></tr>)}
              </tbody></table>
            )}
          </div>
        </div>
      )}
      <div style={{ display: "flex", gap: 10, marginTop: 24, flexWrap: "wrap" }}>
        {props.onRestart && <button className="btn you" onClick={props.onRestart}>Race again</button>}
        <Link to="/play" className="btn ghost">Pick another race</Link>
        <Link to={`/watch/${pack.id}?driver=${car.code}`} className="btn ghost">Watch what really happened</Link>
      </div>
    </div>
  );
}

function SeriesBar({ room, myPid }: { room: RoomCtx; myPid: string }) {
  const rows = rivalryLine(room.series, room.players, myPid);
  if (!rows) return null;
  return (
    <div className="series-bar">
      <span className="dim">Series after {room.round} race{room.round === 1 ? "" : "s"}</span>
      {rows.map((r) => <span key={r.p.pid} className="sb-item"><b style={{ color: r.p.pid === myPid ? "var(--you)" : r.p.color }}>{r.w}</b>{r.p.pid === myPid ? "You" : r.p.name}</span>)}
    </div>
  );
}

function RematchBar({ room, pack, ci }: { room: RoomCtx; pack: RacePack; ci: number }) {
  const idx = useAsync(loadIndex, []);
  const host = room.players.find((p) => p.host);
  if (room.next) return <div className="rematch"><span>Rematch room is open.</span><Link to={`/play/room/${room.next}`} className="btn you sm">Join the rematch <span className="arr">→</span></Link></div>;
  if (!room.host) return <div className="rematch"><span className="pulse" /><span>Waiting for {host?.name ?? "the host"} to call a rematch…</span></div>;
  const random = () => {
    const pool = (idx.data ?? []).filter((r) => r.id !== pack.id);
    const r = pool[Math.floor(Math.random() * pool.length)];
    if (r) room.onRematch(r.id, "");
  };
  return (
    <div className="rematch">
      <span>Again?</span>
      <button className="btn you sm" onClick={() => room.onRematch()}>Rematch: same race <span className="arr">→</span></button>
      <button className="btn ghost sm" disabled={!idx.data} onClick={random}>Rematch: surprise race</button>
      <span className="dim" style={{ fontSize: 13 }}>Everyone moves over with you and the series score carries on. Same race keeps {pack.cars[ci].code}'s car.</span>
    </div>
  );
}

const SETUP_CSS = `
.how3 { list-style: none; padding: 0; margin: 32px 0 28px; display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 0; border-top: 3px solid var(--text); border-bottom: 1px solid var(--line-2); }
.how3 li { display: flex; gap: 14px; align-items: flex-start; padding: 16px 18px 16px 0; }
.how3 li + li { padding-left: 18px; border-left: 1px solid var(--line-2); }
.how3 li > b { font-family: var(--display); font-stretch: var(--cond); font-weight: 800; font-size: 40px; line-height: .9; color: var(--you); flex: none; }
.how3 .h3 { font-size: 20px; margin: 2px 0 2px; }
.how3 span { color: var(--muted); font-size: 15px; }
.setup { display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 24px; align-items: start; }
.race-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 6px; }
.pick-race { position: relative; display: flex; gap: 10px; align-items: center; text-align: left; padding: 10px 12px; border-radius: 2px; border: 1px solid var(--line-2); background: var(--s1); cursor: pointer; transition: border-color .15s, background .15s; min-width: 0; }
.pick-race:hover { border-color: var(--text); }
.pick-race.on { border-color: var(--you); box-shadow: inset 0 0 0 1px var(--you); background: var(--you-dim); }
.pick-race .flags { position: absolute; top: 8px; right: 10px; display: flex; gap: 4px; }
.pick-race .flags i { width: 7px; height: 7px; }
.car-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 6px; }
.pick-car { display: grid; gap: 4px; text-align: left; padding: 10px 12px 10px 16px; border-radius: 2px; border: 1px solid var(--line-2); background: var(--s1); cursor: pointer; position: relative; overflow: hidden; transition: border-color .15s, background .15s; min-width: 0; }
.pick-car::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 5px; background: var(--team); }
.pick-car:hover { border-color: var(--text); }
.pick-car.on { border-color: var(--text); background: var(--text); color: var(--bg); }
.pick-car.on .dim, .pick-car.on .muted { color: #aab0ba; }
.pc-top { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; }
.pc-code { font-family: var(--display); font-stretch: var(--cond); font-weight: 700; font-size: 21px; }
.brief { position: sticky; top: 80px; padding: 20px; }
.brief-car { margin: 6px -10px -6px; }
.friends { padding-top: 12px; border-top: 1px solid var(--line); margin-top: 4px; }
.brief-facts { display: grid; gap: 0; margin-top: 16px; border-top: 1.5px solid var(--text); }
.brief-facts div { display: flex; justify-content: space-between; gap: 10px; font-size: 15px; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--line); }
.brief-facts span { color: var(--dim); }
.brief-facts b { font-weight: 600; display: inline-flex; gap: 6px; align-items: center; }
.rules { margin: 0; padding-left: 18px; display: grid; gap: 8px; color: var(--muted); font-size: 15px; line-height: 1.5; }
.rules .info { margin-left: 6px; }
@media (max-width: 960px) { .setup { grid-template-columns: 1fr; } .brief { position: static; } .how3 { grid-template-columns: 1fr; } .how3 li + li { padding-left: 0; border-left: 0; border-top: 1px solid var(--line-2); } }
`;

const GAME_CSS = `
.rm-row { display: grid; grid-template-columns: 20px 10px minmax(0,1fr) auto auto; gap: 10px; align-items: center; }
.rm-feed { max-height: 190px; overflow-y: auto; display: grid; gap: 6px; align-content: start; padding: 10px 0 2px; margin-top: 4px; border-top: 1px solid var(--line); font-size: 14px; }
.rm-msg { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; line-height: 1.35; }
.rm-bubble { background: var(--board); color: var(--board-ink); padding: 2px 8px; border-radius: 2px; font-weight: 500; }
.rm-radio { display: flex; flex-wrap: wrap; gap: 6px; padding-top: 8px; border-top: 1px solid var(--line); }
.rm-radio .chip { font-size: 13px; }
.series-bar { display: flex; gap: 18px; align-items: baseline; flex-wrap: wrap; margin-top: 16px; padding: 10px 14px; background: var(--s1); border: 1px solid var(--line-2); border-left: 5px solid var(--text); }
.sb-item { display: inline-flex; gap: 8px; align-items: baseline; font-weight: 600; }
.sb-item b { font-family: var(--display); font-stretch: var(--cond); font-size: 30px; line-height: 1; }
.rematch { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin-top: 18px; padding: 14px 16px; background: var(--board); color: var(--board-ink); border-radius: 3px; }
.rematch > span:first-child { font-family: var(--display); font-stretch: var(--cond); font-weight: 800; font-size: 22px; color: var(--flag); }
.rematch .dim { color: #aab0ba; }
.pulse { width: 10px; height: 10px; border-radius: 50%; background: var(--green); animation: pw-pulse 1.4s ease-in-out infinite; }
@keyframes pw-pulse { 0%, 100% { opacity: .25; transform: scale(.8); } 50% { opacity: 1; transform: scale(1); } }
.game-grid { grid-template-columns: 330px minmax(0,1fr) 340px; }
.score { margin-left: auto; display: flex; gap: 8px; align-items: center; }
.scorebox { display: grid; grid-template-columns: auto auto; column-gap: 10px; align-items: baseline; padding: 6px 12px; border-radius: 2px; background: var(--s1); border: 1px solid var(--line-2); border-left: 5px solid var(--c); }
.sb-who { grid-column: 1 / -1; font-family: var(--display); font-stretch: var(--cond); font-size: 14px; color: var(--c); font-weight: 700; letter-spacing: .04em; text-transform: uppercase; }
.sb-pos { font-size: 28px; line-height: 1; }
.sb-d { font-size: 14px; }
.overlay { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(10, 11, 13, .82); border-radius: var(--r); padding: 16px; }
.brief-card { max-width: 470px; padding: 24px; border-radius: 4px; background: var(--s1); border: 1.5px solid var(--text); }
.keys { display: grid; gap: 6px; margin-top: 16px; font-size: 14.5px; color: var(--muted); }
.lights-wrap { position: absolute; inset: 0; display: grid; place-items: center; align-content: center; gap: 16px; pointer-events: none; background: rgba(10, 11, 13, .6); border-radius: var(--r); }
.lights { display: flex; gap: 10px; padding: 12px 14px; border-radius: 4px; background: var(--board); }
.lights span { width: 40px; height: 40px; border-radius: 50%; background: #2b1414; box-shadow: inset 0 0 0 3px #1a1a1a; transition: background .06s; }
.lights span.on { background: #ff2a1a; box-shadow: inset 0 0 0 3px #1a1a1a, 0 0 0 2px #ff2a1a33; }
.lo { font-size: 56px; color: var(--text); }
.decide { display: grid; grid-template-columns: minmax(0,1.2fr) minmax(0,1fr) 210px; gap: 22px; padding: 18px; align-items: start; }
.wearbar { height: 8px; background: var(--s3); overflow: hidden; margin-top: 12px; }
.wearbar i { display: block; height: 100%; transition: width .5s var(--ease); }
.d-cost { margin-top: 12px; font-size: 14.5px; color: var(--muted); padding: 8px 10px; border-left: 4px solid var(--line-2); background: var(--s2); }
.d-cost b { color: var(--text); }
.d-cost[data-cheap="true"] { border-left-color: var(--flag); background: rgba(255, 204, 26, .12); color: var(--text); }
.d-cost[data-cheap="true"] b { color: var(--text); }
.d-box { display: grid; gap: 10px; }
.boxbtn { width: 100%; height: 132px; border: 0; cursor: pointer; border-radius: 4px; background: var(--board); color: var(--flag); display: grid; place-items: center; align-content: center; gap: 4px;
  box-shadow: inset 0 -6px 0 var(--you); transition: transform .1s var(--ease), background .12s; }
.boxbtn .bb-main { font-family: var(--display); font-stretch: var(--cond); font-weight: 800; font-size: 64px; line-height: .9; letter-spacing: .02em; }
.boxbtn .bb-sub { font-size: 14px; font-weight: 600; color: var(--board-ink); opacity: .8; }
.boxbtn:hover:not(.off) { background: #16181c; }
.boxbtn:active:not(.off) { transform: translateY(2px); }
.boxbtn.off { background: var(--s2); color: var(--dim); box-shadow: inset 0 0 0 1px var(--line-2); cursor: not-allowed; }
.linkbtn { background: none; border: 0; color: inherit; text-decoration: underline; cursor: pointer; padding: 0; font: inherit; }
.toasts { position: fixed; top: 150px; left: 50%; transform: translateX(-50%); z-index: 80; display: grid; gap: 8px; justify-items: center; pointer-events: none; width: min(560px, calc(100vw - 32px)); }
.toast-ev, .toast { padding: 11px 16px; border-radius: 3px; background: var(--board); color: var(--board-ink); font-size: 15.5px; font-weight: 500; border-left: 6px solid var(--dim); }
.toast-ev.amber { border-left-color: var(--flag); } .toast-ev.ai { border-left-color: #6f8bff; } .toast-ev.red { border-left-color: var(--red); } .toast-ev.real { border-left-color: var(--board-ink); }
.toast { position: fixed; top: 76px; left: 50%; transform: translateX(-50%); z-index: 80; }
.result-row { display: grid; grid-template-columns: 36px minmax(0,1fr) auto; gap: 18px; padding: 16px 20px; align-items: center; border-left: 6px solid var(--c); }
.rr-rank { font-size: 26px; color: var(--dim); }
@media (max-width: 1240px) { .game-grid { grid-template-columns: 300px minmax(0,1fr); } }
@media (max-width: 1000px) { .decide { grid-template-columns: 1fr 1fr; } .d-box { grid-column: 1 / -1; } .boxbtn { height: 96px; } }
@media (max-width: 820px) { .game-grid { grid-template-columns: 1fr; } .decide { grid-template-columns: 1fr; } .game-grid > .pw-tower { order: 3; } .score { margin-left: 0; } }
`;
