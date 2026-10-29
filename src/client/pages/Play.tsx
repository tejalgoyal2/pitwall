import { useEffect, useMemo, useRef, useState } from "react";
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

const PACE = [
  { ms: 2200, label: "Quick", note: "about 2 minutes" },
  { ms: 3500, label: "Standard", note: "about 3–4 minutes" },
  { ms: 6000, label: "Relaxed", note: "about 6 minutes" },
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
  const entry = idx.data?.find((r) => r.id === rid);
  const [year, setYear] = useState<number | null>(null);
  const pack = useAsync(() => (rid ? loadPack(rid) : Promise.resolve(null)), [rid]);
  const [driver, setDriver] = useState<string | null>(qs.get("driver"));
  const [pace, setPace] = useState(PACE[1].ms);
  const [join, setJoin] = useState("");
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
      const r = await fetch("/api/room", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ race: rid, driver: pick, msPerLap: pace }) }).then((r) => r.json());
      if (r.code) navigate(`/play/room/${r.code}`);
    } finally { setBusy(false); }
  };
  const realStops = pack.data && pc ? realStrategy(pack.data, pack.data.cars.indexOf(pc)).stops : [];

  return (
    <div className="wrap" style={{ paddingTop: 44, paddingBottom: 40 }}>
      <style>{SETUP_CSS}</style>
      <div className="eyebrow you">Beat the pit wall</div>
      <h1 className="h2" style={{ marginTop: 12 }}>Take the pit wall. <span className="serif">Make the calls.</span></h1>
      <p className="lead">A real race replays exactly as it happened, except for your car. You decide when it pits and which tyres it gets. The AI makes its own calls for the same car. At the flag, we compare.</p>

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
                <button className="btn ghost" disabled={!pick || !rid || busy} onClick={createRoom}>{busy ? "Creating room…" : "Create a room for friends"}</button>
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
  const [copied, setCopied] = useState(false);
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
          if (m.pid !== pid) { setToast(`${m.name} boxed for ${COMPOUND_NAME[m.cmp as Compound]}s on lap ${m.lap}`); setTimeout(() => setToast(null), 3000); }
        }
        if (m.t === "error") { setToast(m.msg); setTimeout(() => setToast(null), 2500); }
      };
      s.onclose = () => { if (alive) retry = setTimeout(connect, 1500); };
      s.onerror = () => setErr("Connection problem, retrying…");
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
      <div className="wrap" style={{ paddingTop: 44, maxWidth: 860, paddingBottom: 40 }}>
        <div className="eyebrow you">Multiplayer room</div>
        <h1 className="h1" style={{ fontSize: "clamp(64px, 12vw, 120px)", letterSpacing: ".04em", marginTop: 10 }}>{code}</h1>
        <p className="lead" style={{ marginTop: 14 }}>{pack.data.year} {pack.data.name}. Everyone runs the pit wall for <b style={{ color: car.color }}>{car.name}</b>, on the same clock. Everyone's calls are broadcast live, and the AI plays too.</p>
        <div className="panel" style={{ marginTop: 24 }}>
          <div className="panel-b" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <span className="dim" style={{ fontSize: 13.5 }}>Invite link</span>
            <code className="inline" style={{ fontSize: 13.5 }}>{link}</code>
            <button className="btn ghost sm" style={{ marginLeft: "auto" }} onClick={() => { navigator.clipboard?.writeText(link); setCopied(true); }}>{copied ? "Copied" : "Copy invite"}</button>
          </div>
        </div>
        {!joined ? (
          <form className="panel" style={{ marginTop: 16 }} onSubmit={(e) => { e.preventDefault(); try { localStorage.setItem("pw-name", name); } catch { /* */ } setJoined(true); }}>
            <div className="panel-b" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <input className="field" placeholder="Your name" value={name} maxLength={16} onChange={(e) => setName(e.target.value)} style={{ flex: 1, minWidth: 180 }} aria-label="Your name" />
              <button className="btn you">Join room</button>
            </div>
          </form>
        ) : (
          <div className="panel" style={{ marginTop: 16 }}>
            <div className="panel-h">Strategists <span className="sub">· {state.players.length} of 8</span></div>
            <div className="panel-b" style={{ display: "grid", gap: 10 }}>
              {state.players.map((p) => (
                <div key={p.pid} style={{ display: "flex", gap: 10, alignItems: "center" }}>
                  <span style={{ width: 10, height: 10, borderRadius: 5, background: p.color, opacity: p.online ? 1 : 0.3 }} />
                  <span style={{ fontWeight: 600, fontSize: 16 }}>{p.name}</span>
                  {p.host && <span className="tag">Host</span>}
                  {p.pid === pid && <span className="tag you">You</span>}
                </div>
              ))}
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <span style={{ width: 10, height: 10, borderRadius: 5, background: "var(--ai)" }} />
                <span className="ai" style={{ fontWeight: 600, fontSize: 16 }}>AI strategist</span>
                <span className="tag ai">Always plays</span>
              </div>
              {me?.host ? <button className="btn you" style={{ marginTop: 12, justifySelf: "start" }} onClick={() => ws.current?.send(JSON.stringify({ t: "start" }))}>Start the race</button>
                : <div className="dim" style={{ marginTop: 10, fontSize: 14 }}>Waiting for the host to start…</div>}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      {toast && <div className="toast fade-in">{toast}</div>}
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
  const others = props.others ?? [];
  const ghosts = [
    { key: "you", ghost: "you" as const, label: "your strategy", virt: myVirt },
    { key: "ai", ghost: "ai" as const, label: "AI strategy", virt: aiVirt },
  ];
  const rows = towerAt(pack, t, ghosts);
  const youRow = rows.find((r) => r.ghost === "you"), aiRow = rows.find((r) => r.ghost === "ai");
  const trackCars = [
    ...pack.cars.map((c, i) => ({ key: `c${i}`, ci: i, color: c.color, code: c.code, t, focus: false })),
    { key: "you", ci, color: "var(--you)", code: "YOU", ghost: "you" as const, t: t - myVirt.delta },
    { key: "ai", ci, color: "var(--ai)", code: "AI", ghost: "ai" as const, t: t - aiVirt.delta },
  ];
  const otherDeltas = others.map((o) => ({ ...o, delta: virtualAt(pack, ci, o, Math.max(1, done)).delta })).sort((a, b) => a.delta - b.delta);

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
          <div className="dim" style={{ fontSize: 13 }}>{props.mode === "multi" ? "Multiplayer" : "Solo vs the AI"} · {pack.year} {pack.name.replace(" Grand Prix", " GP")}</div>
          <div className="display" style={{ fontSize: 24, lineHeight: 1.15 }}>You're on the pit wall for <span style={{ color: car.color }}>{car.code}</span></div>
        </div>
        <div className="pw-lap"><span className="dim" style={{ fontSize: 13 }}>Lap</span><span className="num" style={{ fontSize: 40, lineHeight: 0.9 }}>{lap}</span><span className="muted">/ {pack.laps}</span></div>
        <span className={`tag ${st === "G" ? "green" : st === "R" ? "red" : "amber"}`}><span className="dot" />{st === "G" ? "Green flag" : st === "S" ? "Safety car · cheap stops" : st === "V" ? "Virtual SC · cheap stops" : "Red flag · free tyres"}</span>
        <div className="score">
          <ScoreBox who="You" color="var(--you)" pos={youRow?.pos} delta={myVirt.delta} />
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
          {props.mode === "multi" && (
            <div className="panel">
              <div className="panel-h">Room standings</div>
              <div className="panel-b" style={{ display: "grid", gap: 8 }}>
                {[{ pid: props.myPid, name: "You", color: "var(--you)", delta: myVirt.delta, stops }, { pid: "ai", name: "AI", color: "var(--ai)", delta: aiVirt.delta, stops: ai.stops }, ...otherDeltas]
                  .sort((a, b) => a.delta - b.delta).map((o, i) => (
                    <div key={o.pid ?? i} style={{ display: "grid", gridTemplateColumns: "20px 10px 1fr auto auto", gap: 10, alignItems: "center" }}>
                      <span className="num dim">{i + 1}</span>
                      <span style={{ width: 10, height: 10, borderRadius: 5, background: o.color }} />
                      <span style={{ fontWeight: 600 }}>{o.name}</span>
                      <span className="dim" style={{ fontSize: 12 }}>{o.stops.length} stop{o.stops.length === 1 ? "" : "s"}</span>
                      <span className="mono" style={{ fontSize: 13 }}>{fmtDelta(o.delta)}</span>
                    </div>
                  ))}
              </div>
            </div>
          )}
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
  const verdict = !me.legal ? "Disqualified" : beatAi && beatReal ? "You beat the pit wall." : beatAi ? "You beat the AI." : beatReal ? "You beat the real team." : "The pit wall wins.";
  const rows = [
    { label: "You", color: "var(--you)", r: me, s: stops },
    { label: "AI", color: "var(--ai)", r: ai, s: aiStops },
    { label: `Real ${car.team}`, color: "var(--real)", r: real, s: realStrategy(pack, ci).stops },
  ].sort((a, b) => (a.r.legal ? a.r.time : 1e9) - (b.r.legal ? b.r.time : 1e9));
  return (
    <div className="wrap" style={{ paddingTop: 44, maxWidth: 980, paddingBottom: 40 }}>
      <div className="eyebrow">Chequered flag · {pack.year} {pack.name} · {car.name}</div>
      <h1 className="h1" style={{ fontSize: "clamp(48px, 7.5vw, 96px)", marginTop: 12, color: !me.legal ? "var(--red)" : beatAi ? "var(--you)" : "var(--text)" }}>{verdict}</h1>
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
      {props.serverResults && (
        <div className="panel" style={{ marginTop: 18 }}>
          <div className="panel-h">Room results <span className="sub">· scored on the server</span></div>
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

const SETUP_CSS = `
.how3 { list-style: none; padding: 0; margin: 32px 0 28px; display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 16px; }
.how3 li { display: flex; gap: 14px; align-items: flex-start; padding: 16px 18px; border-radius: 14px; background: rgba(255,255,255,.025); border: 1px solid var(--line); }
.how3 li > b { width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; flex: none; background: var(--you-dim); color: var(--you); font-family: var(--display); font-size: 14px; }
.how3 .h3 { font-size: 16px; margin: 2px 0 2px; }
.how3 span { color: var(--muted); font-size: 14px; }
.setup { display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 20px; align-items: start; }
.race-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 8px; }
.pick-race { position: relative; display: flex; gap: 10px; align-items: center; text-align: left; padding: 10px 12px; border-radius: 12px; border: 1px solid var(--line); background: rgba(255,255,255,.02); cursor: pointer; transition: border-color .15s, background .15s; min-width: 0; }
.pick-race:hover { border-color: var(--line-2); background: rgba(255,255,255,.04); }
.pick-race.on { border-color: rgba(255,133,71,.6); background: var(--you-dim); }
.pick-race .flags { position: absolute; top: 8px; right: 10px; display: flex; gap: 4px; }
.pick-race .flags i { width: 6px; height: 6px; border-radius: 50%; }
.car-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 8px; }
.pick-car { display: grid; gap: 4px; text-align: left; padding: 10px 12px 10px 14px; border-radius: 12px; border: 1px solid var(--line); background: rgba(255,255,255,.02); cursor: pointer; position: relative; overflow: hidden; transition: border-color .15s, background .15s; min-width: 0; }
.pick-car::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: var(--team); }
.pick-car:hover { border-color: var(--line-2); background: rgba(255,255,255,.04); }
.pick-car.on { border-color: var(--team); background: rgba(255,255,255,.06); box-shadow: 0 0 0 1px var(--team) inset; }
.pc-top { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; }
.pc-code { font-family: var(--display); font-stretch: 112%; font-weight: 750; font-size: 18px; }
.brief { position: sticky; top: 84px; padding: 22px; }
.brief-facts { display: grid; gap: 8px; margin-top: 16px; padding: 14px; border-radius: 12px; background: rgba(255,255,255,.03); }
.brief-facts div { display: flex; justify-content: space-between; gap: 10px; font-size: 14px; align-items: center; }
.brief-facts span { color: var(--dim); }
.brief-facts b { font-weight: 600; display: inline-flex; gap: 6px; align-items: center; }
.rules { margin: 0; padding-left: 18px; display: grid; gap: 8px; color: var(--muted); font-size: 14px; line-height: 1.5; }
.rules .info { margin-left: 6px; }
@media (max-width: 960px) { .setup { grid-template-columns: 1fr; } .brief { position: static; } .how3 { grid-template-columns: 1fr; } }
`;

const GAME_CSS = `
.game-grid { grid-template-columns: 330px minmax(0,1fr) 340px; }
.score { margin-left: auto; display: flex; gap: 10px; align-items: center; }
.scorebox { display: grid; grid-template-columns: auto auto; column-gap: 10px; align-items: baseline; padding: 8px 14px; border-radius: 12px; border: 1px solid var(--line); background: rgba(255,255,255,.03); border-left: 3px solid var(--c); }
.sb-who { grid-column: 1 / -1; font-size: 12px; color: var(--c); font-weight: 600; }
.sb-pos { font-size: 24px; line-height: 1.1; }
.sb-d { font-size: 13px; }
.overlay { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(11,12,15,.72); backdrop-filter: blur(3px); border-radius: var(--r); padding: 16px; }
.brief-card { max-width: 470px; padding: 26px; border-radius: 18px; background: var(--s2); border: 1px solid var(--line-2); box-shadow: 0 30px 60px -20px rgba(0,0,0,.7); }
.keys { display: grid; gap: 6px; margin-top: 16px; font-size: 13.5px; color: var(--muted); }
.lights-wrap { position: absolute; inset: 0; display: grid; place-items: center; align-content: center; gap: 16px; pointer-events: none; background: rgba(11,12,15,.45); border-radius: var(--r); }
.lights { display: flex; gap: 14px; padding: 14px 18px; border-radius: 16px; background: #0b0c0f; border: 1px solid var(--line-2); }
.lights span { width: 38px; height: 38px; border-radius: 50%; background: #2a1012; box-shadow: inset 0 2px 6px rgba(0,0,0,.6); transition: background .08s; }
.lights span.on { background: radial-gradient(circle at 40% 35%, #ff7a6a, #e0261a 60%); box-shadow: 0 0 24px rgba(239,60,40,.8); }
.lo { font-size: 44px; color: var(--text); text-shadow: 0 4px 30px rgba(0,0,0,.8); }
.decide { display: grid; grid-template-columns: minmax(0,1.2fr) minmax(0,1fr) 210px; gap: 22px; padding: 20px; align-items: start; }
.wearbar { height: 6px; border-radius: 3px; background: rgba(255,255,255,.06); overflow: hidden; margin-top: 12px; }
.wearbar i { display: block; height: 100%; border-radius: 3px; transition: width .5s var(--ease); }
.d-cost { margin-top: 12px; font-size: 13.5px; color: var(--muted); padding: 8px 10px; border-radius: 10px; background: rgba(255,255,255,.03); }
.d-cost b { color: var(--text); }
.d-cost[data-cheap="true"] { background: rgba(242,193,78,.1); color: var(--amber); }
.d-cost[data-cheap="true"] b { color: var(--amber); }
.d-box { display: grid; gap: 10px; }
.boxbtn { width: 100%; height: 132px; border: 0; cursor: pointer; border-radius: 18px; background: var(--you); color: var(--you-ink); display: grid; place-items: center; align-content: center; gap: 2px;
  box-shadow: 0 18px 50px -14px rgba(255,133,71,.7), inset 0 -4px 0 rgba(0,0,0,.18); transition: transform .12s var(--ease), filter .12s; }
.boxbtn .bb-main { font-family: var(--display); font-stretch: 125%; font-weight: 850; font-size: 54px; line-height: .95; letter-spacing: -0.02em; }
.boxbtn .bb-sub { font-size: 13px; font-weight: 600; opacity: .75; }
.boxbtn:hover:not(.off) { filter: brightness(1.07); transform: translateY(-2px); }
.boxbtn:active:not(.off) { transform: scale(.98); }
.boxbtn.off { background: rgba(255,255,255,.05); color: var(--dim); box-shadow: inset 0 0 0 1px var(--line); cursor: not-allowed; }
.linkbtn { background: none; border: 0; color: inherit; text-decoration: underline; cursor: pointer; padding: 0; font: inherit; }
.toasts { position: fixed; top: 150px; left: 50%; transform: translateX(-50%); z-index: 80; display: grid; gap: 8px; justify-items: center; pointer-events: none; width: min(560px, calc(100vw - 32px)); }
.toast-ev, .toast { padding: 11px 16px; border-radius: 12px; background: #1c1f25; border: 1px solid var(--line-2); box-shadow: 0 16px 40px -10px rgba(0,0,0,.7); font-size: 14.5px; font-weight: 500; border-left: 3px solid var(--muted); }
.toast-ev.amber { border-left-color: var(--amber); } .toast-ev.ai { border-left-color: var(--ai); } .toast-ev.red { border-left-color: var(--red); } .toast-ev.real { border-left-color: var(--real); }
.toast { position: fixed; top: 76px; left: 50%; transform: translateX(-50%); z-index: 80; }
.result-row { display: grid; grid-template-columns: 36px minmax(0,1fr) auto; gap: 18px; padding: 18px 22px; align-items: center; border-left: 3px solid var(--c); }
.rr-rank { font-size: 22px; color: var(--dim); }
@media (max-width: 1240px) { .game-grid { grid-template-columns: 300px minmax(0,1fr); } }
@media (max-width: 1000px) { .decide { grid-template-columns: 1fr 1fr; } .d-box { grid-column: 1 / -1; } .boxbtn { height: 96px; } }
@media (max-width: 820px) { .game-grid { grid-template-columns: 1fr; } .decide { grid-template-columns: 1fr; } .game-grid > .pw-tower { order: 3; } .score { margin-left: 0; } }
`;
