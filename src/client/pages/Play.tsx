import { useEffect, useMemo, useRef, useState } from "react";
import type { Compound, RacePack } from "../../shared/types";
import { COMPOUND_NAME, DRY } from "../../shared/types";
import { leaderLapAt, statusAt } from "../../shared/state";
import { realStrategy, simulate, virtualAt, type Strategy } from "../../shared/sim";
import type { GbmModel } from "../../shared/gbm";
import { wetShare } from "../../shared/strategy";
import {
  aiCall, askEngineer, fmtDelta, Link, loadIndex, loadModel, loadPack, navigate, raceTimeAt, towerAt, useAsync, useClock, useKey,
} from "../lib";
import { CompoundPicker, Loading, StintBar, Tower, TrackMap, Tyre } from "../components";
import { Scrubber } from "./Watch";

const PACE = [
  { ms: 2200, label: "Sprint", note: "~2 min race" },
  { ms: 3500, label: "Race", note: "~3–4 min" },
  { ms: 6000, label: "Endurance", note: "~6 min" },
];

export default function Play({ path }: { path: string }) {
  if (path.startsWith("/play/room/")) return <RoomPage code={path.split("/")[3]} />;
  if (path === "/play/solo") return <SoloPage />;
  return <Setup />;
}

// ============================================================ setup
function Setup() {
  const qs = new URLSearchParams(location.search);
  const idx = useAsync(loadIndex, []);
  const [race, setRace] = useState<number | null>(qs.get("race") ? Number(qs.get("race")) : null);
  const rid = race ?? idx.data?.[0]?.id ?? null;
  const pack = useAsync(() => (rid ? loadPack(rid) : Promise.resolve(null)), [rid]);
  const [driver, setDriver] = useState<string | null>(qs.get("driver"));
  const [pace, setPace] = useState(PACE[1].ms);
  const [join, setJoin] = useState("");
  const [busy, setBusy] = useState(false);
  const cars = useMemo(() => (pack.data ? pack.data.cars.filter((c) => c.result.pos && !c.result.dnf).sort((a, b) => (a.result.pos ?? 99) - (b.result.pos ?? 99)) : []), [pack.data]);
  const pick = driver && cars.some((c) => c.code === driver) ? driver : cars[Math.min(5, cars.length - 1)]?.code;
  const years = [...new Set((idx.data ?? []).map((r) => r.year))].sort((a, b) => b - a);

  const createRoom = async () => {
    if (!rid || !pick) return;
    setBusy(true);
    try {
      const r = await fetch("/api/room", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ race: rid, driver: pick, msPerLap: pace }) }).then((r) => r.json());
      if (r.code) navigate(`/play/room/${r.code}`);
    } finally { setBusy(false); }
  };

  return (
    <div className="wrap" style={{ paddingTop: 36 }}>
      <div className="eyebrow">Beat the pit wall</div>
      <h1 className="h2" style={{ marginTop: 8 }}>You're on the pit wall</h1>
      <p className="lead">Pick a real race and a car. The race replays exactly as it happened — except your car. You make every pit call: when to box and which tyre. The AI race engineer runs its own ghost of the same car. At the flag, a hindsight judge scores you against the AI and against what the real team did.</p>

      <div className="grid" style={{ gridTemplateColumns: "minmax(0, 1.3fr) minmax(0, 1fr)", marginTop: 24 }} id="setup-grid">
        <div className="panel">
          <div className="panel-h">1 · Race</div>
          <div className="panel-b" style={{ display: "grid", gap: 12 }}>
            <select className="field" value={rid ?? ""} onChange={(e) => { setRace(Number(e.target.value)); setDriver(null); }}>
              {years.map((y) => (
                <optgroup key={y} label={String(y)}>
                  {(idx.data ?? []).filter((r) => r.year === y).sort((a, b) => b.round - a.round).map((r) => <option key={r.id} value={r.id}>{r.year} · R{r.round} · {r.name}{r.sc ? " · SC" : ""}{r.wet ? " · wet" : ""}</option>)}
                </optgroup>
              ))}
            </select>
            <div className="panel-h" style={{ padding: "8px 0", border: 0 }}>2 · Car</div>
            {!pack.data ? <div className="spinner" /> : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 8 }}>
                {cars.map((c) => {
                  const stops = realStrategy(pack.data!, pack.data!.cars.indexOf(c)).stops;
                  return (
                    <button key={c.n} onClick={() => setDriver(c.code)} style={{
                      textAlign: "left", cursor: "pointer", padding: "8px 10px", borderRadius: 8, border: 0,
                      background: pick === c.code ? "var(--panel-3)" : "var(--panel-2)", boxShadow: pick === c.code ? `inset 0 0 0 2px ${c.color}` : "inset 0 0 0 1px var(--line)",
                    }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ width: 4, height: 18, background: c.color }} />
                        <span className="display" style={{ fontWeight: 800, fontSize: 18 }}>{c.code}</span>
                        <span className="mono dim" style={{ fontSize: 11, marginLeft: "auto" }}>P{c.grid ?? "?"}→P{c.result.pos}</span>
                      </div>
                      <div className="mono dim" style={{ fontSize: 10.5, marginTop: 3 }}>{stops.length} stop{stops.length === 1 ? "" : "s"} · {c.team}</div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        <div style={{ display: "grid", gap: 16, alignContent: "start" }}>
          <div className="panel">
            <div className="panel-h">3 · Pace</div>
            <div className="panel-b">
              <div className="seg">{PACE.map((p) => <button key={p.ms} className={p.ms === pace ? "on" : ""} onClick={() => setPace(p.ms)}>{p.label}</button>)}</div>
              <div className="mono dim" style={{ fontSize: 12, marginTop: 8 }}>{(pace / 1000).toFixed(1)}s per lap · {PACE.find((p) => p.ms === pace)?.note}</div>
            </div>
          </div>
          <div className="panel cut" style={{ padding: 18, display: "grid", gap: 12 }}>
            <button className="btn you" disabled={!pick || !rid} onClick={() => navigate(`/play/solo?race=${rid}&driver=${pick}&pace=${pace}`)}>Solo vs the AI</button>
            <button className="btn ai" disabled={!pick || !rid || busy} onClick={createRoom}>{busy ? "Creating…" : "Create multiplayer room"}</button>
            <div style={{ display: "flex", gap: 8 }}>
              <input className="field" placeholder="ROOM CODE" value={join} maxLength={5} onChange={(e) => setJoin(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} style={{ flex: 1, fontFamily: "var(--mono)", letterSpacing: ".2em" }} />
              <button className="btn ghost sm" style={{ height: 42 }} disabled={join.length !== 5} onClick={() => navigate(`/play/room/${join}`)}>Join</button>
            </div>
          </div>
          <div className="panel" style={{ padding: 16 }}>
            <div className="h3" style={{ fontSize: 16 }}>How to play</div>
            <ul className="muted" style={{ margin: 0, paddingLeft: 18, fontSize: 14, display: "grid", gap: 4 }}>
              <li>Hit <b style={{ color: "var(--text)" }}>BOX</b> (or <span className="kbd">B</span>) to pit at the end of the current lap. Choose the tyre with <span className="kbd">1</span>–<span className="kbd">5</span>.</li>
              <li>Calls in the last ~15% of a lap are too late for pit entry and roll to the next lap.</li>
              <li>Dry race: you must run two different dry compounds, or you're disqualified.</li>
              <li>Safety cars make stops cheap. Old tyres get slower every lap. The undercut is real.</li>
            </ul>
          </div>
        </div>
      </div>
      <style>{`@media (max-width: 860px){ #setup-grid{ grid-template-columns: 1fr !important; } }`}</style>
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
      startAt={startAt} onStart={() => setStartAt(Date.now() + 3000)}
      stops={stops} onBox={(s) => setStops((x) => [...x, s])} onUndo={() => setStops((x) => x.slice(0, -1))}
      onRestart={() => { setStops([]); setStartAt(null); setRun((r) => r + 1); }} mode="solo" />
  );
}

// ============================================================ room
interface RoomPlayer { pid: string; name: string; color: string; host: boolean; stops: Strategy["stops"]; online: boolean }
interface RoomState { code: string; race: number; driver: string; msPerLap: number; laps: number; status: "lobby" | "running" | "done"; startAt: number | null; players: RoomPlayer[]; results?: { pid: string; name: string; delta: number; finish: number; legal: boolean; note: string | null }[] }

function pidStore() {
  try { let v = localStorage.getItem("pw-pid"); if (!v) { v = crypto.randomUUID(); localStorage.setItem("pw-pid", v); } return v; } catch { return crypto.randomUUID(); }
}

function RoomPage({ code }: { code: string }) {
  const [state, setState] = useState<RoomState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [name, setName] = useState(() => { try { return localStorage.getItem("pw-name") ?? ""; } catch { return ""; } });
  const [joined, setJoined] = useState(false);
  const [offset, setOffset] = useState(0);
  const ws = useRef<WebSocket | null>(null);
  const pid = useMemo(pidStore, []);
  const pack = useAsync(() => (state ? loadPack(state.race) : Promise.resolve(null)), [state?.race]);
  const model = useAsync(loadModel, []);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!joined) return;
    let alive = true, retry: any;
    const connect = () => {
      const s = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/room/${code}`);
      ws.current = s;
      s.onopen = () => { s.send(JSON.stringify({ t: "hello", pid, name: name || "Player" })); s.send(JSON.stringify({ t: "ping", c: Date.now() })); };
      s.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.t === "room") setState(m.state);
        if (m.t === "pong") { const rtt = Date.now() - m.c; setOffset(m.now - (m.c + rtt / 2)); }
        if (m.t === "stop") {
          setState((st) => st && { ...st, players: st.players.map((p) => (p.pid === m.pid ? { ...p, stops: [...p.stops.filter((x) => x.lap !== m.lap), { lap: m.lap, cmp: m.cmp }] } : p)) });
          if (m.pid !== pid) { setToast(`${m.name} boxed for ${COMPOUND_NAME[m.cmp as Compound]}s — lap ${m.lap}`); setTimeout(() => setToast(null), 3000); }
        }
        if (m.t === "error") { setToast(m.msg); setTimeout(() => setToast(null), 2500); }
      };
      s.onclose = () => { if (alive) retry = setTimeout(connect, 1500); };
      s.onerror = () => setErr("Connection problem — retrying…");
    };
    connect();
    return () => { alive = false; clearTimeout(retry); ws.current?.close(); };
  }, [joined, code, pid]);

  useEffect(() => { fetch(`/api/room/${code}/state`).then((r) => r.json()).then((s) => (s ? setState(s) : setErr("No such room"))).catch(() => setErr("No such room")); }, [code]);

  if (err && !state) return <div className="wrap" style={{ padding: 60 }}><h1 className="h2">{err}</h1><Link to="/play" className="btn ghost sm">Back</Link></div>;
  if (!state || !pack.data || model.data === undefined) return <Loading label="Joining room" />;
  const me = state.players.find((p) => p.pid === pid);
  const ci = Math.max(0, pack.data.cars.findIndex((c) => c.code === state.driver));
  const car = pack.data.cars[ci];

  if (!joined || state.status === "lobby") {
    const link = `${location.origin}/play/room/${code}`;
    return (
      <div className="wrap" style={{ paddingTop: 36, maxWidth: 900 }}>
        <div className="eyebrow">Multiplayer room</div>
        <h1 className="h1" style={{ fontSize: 88, letterSpacing: ".06em", marginTop: 8 }}>{code}</h1>
        <p className="lead">{pack.data.year} {pack.data.name} · everyone strategises <b style={{ color: car.color }}>{car.name}</b> · {(state.msPerLap / 1000).toFixed(1)}s per lap. Same clock, same race, everyone's calls broadcast live.</p>
        <div className="panel" style={{ marginTop: 18 }}>
          <div className="panel-b" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <code className="inline" style={{ fontSize: 13 }}>{link}</code>
            <button className="btn ghost sm" onClick={() => navigator.clipboard?.writeText(link)}>Copy invite</button>
          </div>
        </div>
        {!joined ? (
          <div className="panel" style={{ marginTop: 16 }}>
            <div className="panel-b" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <input className="field" placeholder="Your name" value={name} maxLength={16} onChange={(e) => setName(e.target.value)} style={{ flex: 1, minWidth: 180 }} />
              <button className="btn you" onClick={() => { try { localStorage.setItem("pw-name", name); } catch { /* */ } setJoined(true); }}>Join room</button>
            </div>
          </div>
        ) : (
          <div className="panel" style={{ marginTop: 16 }}>
            <div className="panel-h">Strategists · {state.players.length}/8</div>
            <div className="panel-b" style={{ display: "grid", gap: 8 }}>
              {state.players.map((p) => (
                <div key={p.pid} style={{ display: "flex", gap: 10, alignItems: "center" }}>
                  <span style={{ width: 10, height: 10, borderRadius: 5, background: p.color, opacity: p.online ? 1 : 0.3 }} />
                  <span className="display" style={{ fontWeight: 800, fontSize: 18 }}>{p.name}</span>
                  {p.host && <span className="tag">HOST</span>}
                  {p.pid === pid && <span className="tag you">YOU</span>}
                </div>
              ))}
              <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 8 }}>
                <span style={{ width: 10, height: 10, borderRadius: 5, background: "var(--ai)" }} />
                <span className="display ai" style={{ fontWeight: 800, fontSize: 18 }}>AI race engineer</span>
                <span className="tag ai">ALWAYS PLAYS</span>
              </div>
              {me?.host ? <button className="btn ai" style={{ marginTop: 12, justifySelf: "start" }} onClick={() => ws.current?.send(JSON.stringify({ t: "start" }))}>Start race</button>
                : <div className="mono dim" style={{ marginTop: 10, fontSize: 12 }}>Waiting for the host to start…</div>}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      {toast && <div className="fade-in" style={{ position: "fixed", top: 72, left: "50%", transform: "translateX(-50%)", zIndex: 80, background: "var(--panel-3)", border: "1px solid var(--line-2)", padding: "10px 16px", borderRadius: 8 }} ><span className="display" style={{ fontWeight: 700, fontSize: 18 }}>{toast}</span></div>}
      <Game pack={pack.data} model={model.data} ci={ci} msPerLap={state.msPerLap} startAt={state.startAt ? state.startAt - offset : null}
        stops={me?.stops ?? []} onBox={(s) => ws.current?.send(JSON.stringify({ t: "box", cmp: s.cmp }))} mode="multi"
        others={state.players.filter((p) => p.pid !== pid)} serverResults={state.status === "done" ? state.results : undefined} myPid={pid} />
    </>
  );
}

// ============================================================ the game
function Game(props: {
  pack: RacePack; model: GbmModel | null; ci: number; msPerLap: number; startAt: number | null; onStart?: () => void;
  stops: Strategy["stops"]; onBox: (s: { lap: number; cmp: Compound }) => void; onUndo?: () => void; onRestart?: () => void;
  mode: "solo" | "multi"; others?: RoomPlayer[]; serverResults?: RoomState["results"]; myPid?: string;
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
  const countdown = startAt ? Math.ceil((startAt - Date.now()) / 1000) : null;

  const wet = wetShare(pack, Math.max(1, done)) > 0.4;
  const [cmp, setCmp] = useState<Compound>(() => ((car.cmp.find(Boolean) === "H" ? "M" : "H") as Compound));
  useEffect(() => { if (wet && (cmp === "S" || cmp === "M" || cmp === "H")) setCmp("I"); if (!wet && (cmp === "I" || cmp === "W")) setCmp("M"); }, [wet]);

  // AI ghost: runs the whole race causally with its own tyres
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
    setRadio({ lap: s.lap, text: `Box, box — ${COMPOUND_NAME[s.cmp]}s.` });
    askEngineer({ race_id: pack.id, lap: s.lap - 1, driver: car.code, stops: ai.stops.slice(0, -1).map((x) => ({ lap: x.lap, compound: x.cmp })) })
      .then((r) => r?.radio && setRadio({ lap: s.lap, text: r.radio, model: r.source === "llm" ? r.model : undefined }))
      .catch(() => {});
  }, [ai.stops.length]);

  // ---- player input
  const lastStop = stops[stops.length - 1]?.lap ?? 0;
  const frac = p - Math.floor(p);
  const nextIn = frac < 0.85 ? done + 1 : done + 2;
  const pending = stops.find((s) => s.lap >= done + 1);
  const canBox = !!startAt && !finished && countdown != null && countdown <= 0 && nextIn < pack.laps && nextIn - lastStop >= 2 && !pending;
  const box = () => { if (canBox) props.onBox({ lap: nextIn, cmp }); };
  useKey((e) => {
    if (e.key === "b" || e.key === "B" || e.code === "Space") { e.preventDefault(); box(); }
    const k = Number(e.key);
    if (k >= 1 && k <= 5) setCmp((["S", "M", "H", "I", "W"] as Compound[])[k - 1]);
  });

  const myVirt = virtualAt(pack, ci, { stops }, Math.max(1, done));
  const aiVirt = virtualAt(pack, ci, ai, Math.max(1, done));
  const others = props.others ?? [];
  const ghosts = [
    { key: "you", ghost: "you" as const, label: "your strategy", virt: myVirt },
    { key: "ai", ghost: "ai" as const, label: "AI engineer", virt: aiVirt },
  ];
  const rows = towerAt(pack, t, ghosts);
  const trackCars = [
    ...pack.cars.map((c, i) => ({ key: `c${i}`, ci: i, color: c.color, code: c.code, t, focus: i === ci })),
    { key: "you", ci, color: "var(--you)", code: "YOU", ghost: "you" as const, t: t - myVirt.delta },
    { key: "ai", ci, color: "var(--ai)", code: "AI", ghost: "ai" as const, t: t - aiVirt.delta },
  ];
  const myDelta = myVirt.delta, aiDelta = aiVirt.delta;
  const otherDeltas = others.map((o) => ({ ...o, delta: virtualAt(pack, ci, o, Math.max(1, done)).delta })).sort((a, b) => a.delta - b.delta);

  if (finished && startAt) return <Results {...props} aiStops={ai.stops} />;

  return (
    <div className="pitwall">
      <style>{GAME_CSS}</style>
      <div className="pw-top">
        <div style={{ minWidth: 0 }}>
          <div className="mono dim" style={{ fontSize: 11 }}>{props.mode === "multi" ? "MULTIPLAYER · " : "SOLO · "}{pack.year} {pack.name.toUpperCase()}</div>
          <div className="display" style={{ fontWeight: 900, fontSize: 26, lineHeight: 1 }}><span style={{ color: car.color }}>{car.code}</span> · you're on the pit wall</div>
        </div>
        <div className="pw-lap"><span className="mono dim" style={{ fontSize: 11 }}>LAP</span><span className="display" style={{ fontWeight: 900, fontSize: 40, lineHeight: 0.9 }}>{lap}</span><span className="mono muted">/ {pack.laps}</span></div>
        <span className={`tag ${st === "G" ? "green" : st === "R" ? "red" : "amber"}`}>{st === "G" ? "GREEN" : st === "S" ? "SAFETY CAR — CHEAP STOP" : st === "V" ? "VSC — CHEAP STOP" : "RED FLAG"}</span>
        <div style={{ marginLeft: "auto", display: "flex", gap: 22 }} className="mono">
          <div><div className="dim" style={{ fontSize: 10 }}>YOU vs REAL</div><div className="display you" style={{ fontWeight: 800, fontSize: 24 }}>{fmtDelta(myDelta)}</div></div>
          <div><div className="dim" style={{ fontSize: 10 }}>AI vs REAL</div><div className="display ai" style={{ fontWeight: 800, fontSize: 24 }}>{fmtDelta(aiDelta)}</div></div>
        </div>
      </div>
      <Scrubber pack={pack} p={p} stops={realStrategy(pack, ci).stops.filter((s) => s.lap <= done).map((s) => s.lap)} aiStops={ai.stops.map((s) => s.lap)} youStops={stops.map((s) => s.lap)} />

      <div className="pw-grid game-grid">
        <div className="panel pw-tower">
          <div className="panel-h">Timing <span className="tag you">YOU</span><span className="tag ai" style={{ marginLeft: 0 }}>AI</span></div>
          <div className="scroll" style={{ maxHeight: "calc(100vh - 230px)" }}><Tower rows={rows} focus={ci} /></div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
          <div className="panel" style={{ padding: "6px 10px", position: "relative" }}>
            <TrackMap pack={pack} t={t} cars={trackCars} status={st} height="clamp(230px, 62vw, 360px)" />
            {!startAt && (
              <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", background: "rgba(6,7,10,.72)" }}>
                <div style={{ textAlign: "center", maxWidth: 440, padding: 20 }}>
                  <div className="display" style={{ fontWeight: 900, fontSize: 44, lineHeight: 0.95 }}>Lights out when you're ready</div>
                  <p className="muted">You're strategising <b style={{ color: car.color }}>{car.name}</b>. Start on {COMPOUND_NAME[(car.cmp.find(Boolean) ?? "M") as Compound]}s from P{car.grid ?? "?"}. The real team finished P{car.result.pos} with {realStrategy(pack, ci).stops.length} stop(s).</p>
                  <button className="btn you" onClick={props.onStart}>Start race</button>
                </div>
              </div>
            )}
            {countdown != null && countdown > 0 && (
              <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", background: "rgba(6,7,10,.55)" }}>
                <div className="display" style={{ fontWeight: 900, fontSize: 160, lineHeight: 1, color: "var(--red)" }}>{countdown}</div>
              </div>
            )}
          </div>
          <div className="panel box-panel">
            <div style={{ display: "grid", gap: 10 }}>
              <div className="eyebrow">Your call · tyre for the stop</div>
              <CompoundPicker value={cmp} onChange={setCmp} options={wet ? ["I", "W", "S", "M"] : ["S", "M", "H", "I"]} />
              <div className="mono dim" style={{ fontSize: 12 }}>
                {pending ? <span className="you">Boxing at the end of lap {pending.lap} for {COMPOUND_NAME[pending.cmp]}s</span>
                  : nextIn >= pack.laps ? "Too late to stop" : `BOX now → in-lap ${nextIn}${frac >= 0.85 ? " (too late for this lap)" : ""}`}
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {stops.map((s) => <span key={s.lap} className="tag you">L{s.lap} <Tyre c={s.cmp} /></span>)}
                {!stops.length && <span className="mono dim" style={{ fontSize: 12 }}>No stops yet · on <Tyre c={myVirt.cmp} /> {myVirt.age} laps old</span>}
                {pending && props.onUndo && <button className="btn ghost sm" onClick={props.onUndo}>Cancel</button>}
              </div>
            </div>
            <button className={`boxbtn${canBox ? "" : " off"}`} onClick={box} disabled={!canBox}>
              <span className="display">BOX</span><span className="mono">{canBox ? "B / SPACE" : pending ? "COMMITTED" : "—"}</span>
            </button>
          </div>
        </div>
        <div style={{ display: "grid", gap: 14, alignContent: "start" }}>
          <div className="panel">
            <div className="panel-h">AI race engineer <span className="tag ai">RIVAL</span></div>
            <div className="panel-b" style={{ display: "grid", gap: 10 }}>
              <StintBar pack={pack} ci={ci} stops={ai.stops} label="AI" color="var(--ai)" upTo={done} />
              <StintBar pack={pack} ci={ci} stops={stops} label="YOU" color="var(--you)" upTo={done} />
              {radio && <div className="radio fade-in"><div className="who"><span className="wave ai"><i /><i /><i /><i /><i /></span>AI radio · lap {radio.lap}{radio.model ? ` · ${radio.model.replace("@cf/", "")}` : ""}</div><div className="msg">{radio.text}</div></div>}
              {(() => { const c = ai.calls.get(Math.min(done, pack.laps - 2)); return c ? <div className="mono dim" style={{ fontSize: 12 }}>AI thinks: {c.box ? <b className="ai">BOX</b> : "stay out"} ({Math.round(c.p * 100)}%) — {c.reasons[0]}</div> : null; })()}
            </div>
          </div>
          {props.mode === "multi" && (
            <div className="panel">
              <div className="panel-h">Room standings</div>
              <div className="panel-b" style={{ display: "grid", gap: 6 }}>
                {[{ pid: props.myPid, name: "You", color: "var(--you)", delta: myDelta, stops }, { pid: "ai", name: "AI engineer", color: "var(--ai)", delta: aiDelta, stops: ai.stops }, ...otherDeltas]
                  .sort((a, b) => a.delta - b.delta).map((o, i) => (
                    <div key={o.pid ?? i} style={{ display: "grid", gridTemplateColumns: "20px 10px 1fr auto auto", gap: 8, alignItems: "center" }}>
                      <span className="display dim" style={{ fontWeight: 800 }}>{i + 1}</span>
                      <span style={{ width: 10, height: 10, borderRadius: 5, background: o.color }} />
                      <span className="display" style={{ fontWeight: 700, fontSize: 16 }}>{o.name}</span>
                      <span className="mono dim" style={{ fontSize: 11 }}>{o.stops.length} stop{o.stops.length === 1 ? "" : "s"}</span>
                      <span className="mono" style={{ fontSize: 12 }}>{fmtDelta(o.delta)}</span>
                    </div>
                  ))}
              </div>
            </div>
          )}
          <div className="panel" style={{ padding: 14 }}>
            <div className="mono dim" style={{ fontSize: 11, marginBottom: 6 }}>THE REAL {car.code} PIT WALL</div>
            <StintBar pack={pack} ci={ci} stops={realStrategy(pack, ci).stops.filter((s) => s.lap <= done)} label="REAL" color="#fff" upTo={done} />
            <div className="dim" style={{ fontSize: 12, marginTop: 6 }}>Real stops are revealed as they happen.</div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================ results
function Results(props: { pack: RacePack; ci: number; stops: Strategy["stops"]; aiStops: Strategy["stops"]; mode: "solo" | "multi"; onRestart?: () => void; serverResults?: RoomState["results"]; others?: RoomPlayer[]; myPid?: string }) {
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
  const verdict = !me.legal ? "Disqualified" : beatAi && beatReal ? "You beat the pit wall" : beatAi ? "You beat the AI" : beatReal ? "You beat the real team" : "The pit wall wins";
  const row = (label: string, color: string, r: typeof me, s: Strategy["stops"]) => (
    <div className="panel" style={{ padding: 16, display: "grid", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
        <span className="display" style={{ fontWeight: 900, fontSize: 26, color }}>{label}</span>
        <span className="display" style={{ fontWeight: 900, fontSize: 40, marginLeft: "auto" }}>{r.legal ? `P${r.finishPos}` : "DSQ"}</span>
        <span className="mono" style={{ fontSize: 14, minWidth: 80, textAlign: "right" }}>{fmtDelta(r.delta)}</span>
      </div>
      <StintBar pack={pack} ci={ci} stops={s} height={14} />
      <div className="mono dim" style={{ fontSize: 12 }}>{s.length ? s.map((x) => `L${x.lap} ${COMPOUND_NAME[x.cmp]}`).join(" → ") : "no stops"}{r.note ? ` · ${r.note}` : ""}</div>
    </div>
  );
  return (
    <div className="wrap" style={{ paddingTop: 30, maxWidth: 1000 }}>
      <div className="eyebrow">Chequered flag · {pack.year} {pack.name} · {car.name}</div>
      <h1 className="h1" style={{ fontSize: "clamp(54px, 8vw, 104px)", marginTop: 8, color: !me.legal ? "var(--red)" : beatAi ? "var(--you)" : "var(--ai)" }}>{verdict}</h1>
      <p className="lead">Estimated finish and race time against the real {car.code} car (P{car.result.pos}), scored by the hindsight tyre model of this race. Negative is faster.</p>
      <div style={{ display: "grid", gap: 12, marginTop: 20 }}>
        {row("YOU", "var(--you)", me, stops)}
        {row("AI", "var(--ai)", ai, aiStops)}
        {row("REAL", "#fff", real, realStrategy(pack, ci).stops)}
      </div>
      {props.serverResults && (
        <div className="panel" style={{ marginTop: 16 }}>
          <div className="panel-h">Room results (scored on the server)</div>
          <table className="t"><tbody>
            {props.serverResults.map((r, i) => <tr key={r.pid} className={r.pid === props.myPid ? "hl" : ""}><td className="n">{i + 1}</td><td>{r.name}</td><td className="n">{r.legal ? `P${r.finish}` : "DSQ"}</td><td className="n">{fmtDelta(r.delta)}</td></tr>)}
          </tbody></table>
        </div>
      )}
      {props.mode === "solo" && (
        <div className="panel" style={{ marginTop: 16 }}>
          <div className="panel-h">Leaderboard · {car.code} · {pack.name}</div>
          <div className="panel-b" style={{ display: "grid", gap: 12 }}>
            {!sub ? (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <input className="field" placeholder="Name for the leaderboard" maxLength={16} value={name} onChange={(e) => setName(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
                <button className="btn you sm" style={{ height: 42 }} onClick={submit} disabled={!me.legal}>Submit</button>
              </div>
            ) : <div className="mono">Rank #{sub.rank} for {car.code} here · server-scored {fmtDelta(sub.delta)}</div>}
            {lb.data?.rows?.length > 0 && (
              <table className="t"><thead><tr><th className="n">#</th><th>Name</th><th className="n">Finish</th><th className="n">vs real</th><th>Stops</th></tr></thead><tbody>
                {lb.data.rows.map((r: any, i: number) => <tr key={i}><td className="n">{i + 1}</td><td>{r.name}</td><td className="n">P{r.finish_pos}</td><td className="n">{fmtDelta(r.delta)}</td><td className="mono dim" style={{ fontSize: 12 }}>{JSON.parse(r.stops).map((s: any) => `L${s.lap}${s.cmp}`).join(" ")}</td></tr>)}
              </tbody></table>
            )}
          </div>
        </div>
      )}
      <div style={{ display: "flex", gap: 10, marginTop: 20, flexWrap: "wrap" }}>
        {props.onRestart && <button className="btn you" onClick={props.onRestart}>Race again</button>}
        <Link to="/play" className="btn ghost">New race</Link>
        <Link to={`/watch/${pack.id}?driver=${car.code}`} className="btn ghost">Watch the real race</Link>
      </div>
      <p className="dim" style={{ fontSize: 12, marginTop: 18, maxWidth: 760 }}>
        How scoring works: your car's real race time is adjusted by the modelled tyre-performance difference between your strategy and the real one on every lap, plus the pit-loss difference (cheaper under safety car, free under red flag). Traffic and safety-car gap compression aren't modelled. DRY_COMPOUNDS={DRY.join("/")}.
      </p>
    </div>
  );
}

const GAME_CSS = `
.game-grid { grid-template-columns: 340px minmax(0,1fr) 360px; }
.box-panel { display: grid; grid-template-columns: 1fr auto; gap: 18px; padding: 16px; align-items: center; }
.boxbtn { width: 190px; height: 130px; border: 0; cursor: pointer; background: var(--you); color: #fff; display: grid; place-items: center; align-content: center; gap: 4px;
  clip-path: polygon(14px 0, 100% 0, calc(100% - 14px) 100%, 0 100%); box-shadow: 0 0 40px rgba(255,61,127,.35); transition: transform .1s, filter .1s; }
.boxbtn .display { font-weight: 900; font-size: 64px; line-height: .9; }
.boxbtn .mono { font-size: 11px; opacity: .8; }
.boxbtn:hover:not(.off) { filter: brightness(1.1); transform: translateY(-2px); }
.boxbtn:active:not(.off) { transform: scale(.98); }
.boxbtn.off { background: var(--panel-3); color: var(--dim); box-shadow: none; cursor: not-allowed; }
@media (max-width: 1200px) { .game-grid { grid-template-columns: 300px minmax(0,1fr); } }
@media (max-width: 820px) { .game-grid { grid-template-columns: 1fr; } .box-panel { grid-template-columns: 1fr; } .boxbtn { width: 100%; height: 96px; } .game-grid > .pw-tower { order: 3; } }
`;
