import { useEffect, useMemo, useRef, useState } from "react";
import type { RacePack } from "../../shared/types";
import { COMPOUND_NAME } from "../../shared/types";
import { leaderLapAt, statusAt } from "../../shared/state";
import type { GbmModel } from "../../shared/gbm";
import {
  aiCall, fmtLap, Link, loadModel, loadPack, raceTimeAt, streamPost, towerAt, useAsync, useClock, useFieldProbabilities, useKey,
  type AgentStep, type AiCall,
} from "../lib";
import { Info, Loading, ProbStrip, StintBar, Tower, TrackMap, Tyre } from "../components";
import { realStrategy } from "../../shared/sim";

export const SPEEDS = [
  { ms: 9000, label: "½×" },
  { ms: 4500, label: "1×" },
  { ms: 2200, label: "2×" },
  { ms: 1000, label: "4×" },
];

export default function Watch({ id }: { id: number }) {
  const pack = useAsync(() => loadPack(id), [id]);
  const model = useAsync(loadModel, []);
  if (pack.error) return <div className="wrap" style={{ padding: 60 }}><h1 className="h2">Race not found</h1><Link to="/races" className="btn ghost sm">Back to races</Link></div>;
  if (!pack.data || model.data === undefined) return <Loading />;
  return <PitWall pack={pack.data} model={model.data} />;
}

type Kind = "ai" | "real" | "rc" | "llm" | "ask";
interface FeedItem { key: string; t: number; kind: Kind; who: string; msg: string; why?: string; steps?: AgentStep[]; pending?: boolean; q?: string }
interface AgentMsg { lap: number; reason: string; pending: boolean; steps: AgentStep[]; final?: any; error?: string; q?: string; driver: string }

const FILTERS: { id: "all" | Kind; label: string }[] = [
  { id: "all", label: "All" }, { id: "ai", label: "AI calls" }, { id: "real", label: "Real team" }, { id: "llm", label: "Engineer" }, { id: "rc", label: "Race control" },
];

function onceTip(key: string) {
  const [show, set] = useState(() => { try { return !localStorage.getItem(key); } catch { return true; } });
  return [show, () => { set(false); try { localStorage.setItem(key, "1"); } catch { /* private mode */ } }] as const;
}

function PitWall({ pack, model }: { pack: RacePack; model: GbmModel | null }) {
  const qs = new URLSearchParams(location.search);
  const winner = Math.max(0, pack.cars.findIndex((c) => c.result.pos === 1));
  const initFocus = (() => { const d = qs.get("driver"); const i = d ? pack.cars.findIndex((c) => c.code === d) : -1; return i >= 0 ? i : winner; })();
  const [focus, setFocus] = useState(initFocus);
  const [speed, setSpeed] = useState(SPEEDS[1].ms);
  const startLap = Number(qs.get("lap") ?? 0);
  const clock = useClock({ laps: pack.laps, msPerLap: speed, autoplay: true, startP: startLap ? Math.max(0, startLap - 2) : 0 });
  const t = raceTimeAt(pack, clock.p);
  const lap = Math.min(pack.laps, leaderLapAt(pack, t));
  const done = Math.max(0, Math.floor(clock.p));
  const st = statusAt(pack, lap);
  const car = pack.cars[focus];
  const [tip, hideTip] = onceTip("pw-tip-watch");
  const [filter, setFilter] = useState<"all" | Kind>("all");

  useKey((e) => {
    if (e.code === "Space") { e.preventDefault(); clock.setPlaying(!clock.playing); }
    if (e.key === "ArrowRight") clock.seek(Math.floor(clock.p) + 1);
    if (e.key === "ArrowLeft") clock.seek(Math.max(0, Math.floor(clock.p) - 1));
  });

  // ---- the AI strategist shadows the focused car, lap by lap
  const [calls, setCalls] = useState<(AiCall | null)[]>([]);
  const callsKey = useRef("");
  useEffect(() => {
    const key = `${pack.id}:${focus}`;
    let arr = callsKey.current === key ? calls.slice() : [];
    callsKey.current = key;
    let changed = arr.length === 0 && calls.length !== 0;
    const upTo = Math.min(done, pack.laps - 2);
    for (let L = arr.length + 1; L <= upTo; L++) { arr[L - 1] = aiCall(pack, model, L, focus); changed = true; }
    if (changed) setCalls(arr);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, focus, pack, model]);
  const probs = useFieldProbabilities(pack, model, Math.min(done, pack.laps - 2));
  const cur = calls[Math.min(done, pack.laps - 2) - 1] ?? null;

  // ---- the LLM engineer: radio on big moments, answers questions; streamed step by step
  const [agent, setAgent] = useState<Record<string, AgentMsg>>({});
  const asked = useRef(new Set<string>());
  const run = (key: string, url: string, body: any, base: AgentMsg) => {
    setAgent((m) => ({ ...m, [key]: base }));
    const upd = (f: (a: AgentMsg) => AgentMsg) => setAgent((m) => (m[key] ? { ...m, [key]: f(m[key]) } : m));
    streamPost(url, body, (ev, d) => {
      if (ev === "step") upd((a) => ({ ...a, steps: [...a.steps, d] }));
      if (ev === "final") upd((a) => ({ ...a, pending: false, final: d, steps: d.trace?.length ? d.trace : a.steps }));
      if (ev === "error") upd((a) => ({ ...a, pending: false, error: d.message }));
    }).catch((e) => upd((a) => ({ ...a, pending: false, error: String(e) })));
  };
  const radio = (L: number, reason: string) => {
    const key = `r:${focus}:${L}`;
    if (asked.current.has(key) || L < 1 || L >= pack.laps - 1) return;
    asked.current.add(key);
    run(key, "/api/engineer/stream", { race_id: pack.id, lap: L, driver: car.code }, { lap: L, reason, pending: true, steps: [], driver: car.code });
  };
  const ask = (q: string) => {
    const L = Math.max(1, Math.min(done, pack.laps - 2));
    run(`q:${Date.now()}`, "/api/ask", { race_id: pack.id, lap: L, driver: car.code, question: q }, { lap: L, reason: "question", pending: true, steps: [], q, driver: car.code });
    setFilter("all");
  };
  useEffect(() => {
    const L = Math.min(done, pack.laps - 2);
    const c = calls[L - 1], prev = calls[L - 2];
    if (c?.box && !prev?.box) radio(L, "AI box call");
    const s = statusAt(pack, L), ps = statusAt(pack, L - 1);
    if ((s === "S" || s === "V") && ps === "G") radio(L, s === "S" ? "Safety car" : "VSC");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calls, done]);

  // ---- feed
  const feed = useMemo(() => {
    const items: FeedItem[] = [];
    for (const m of pack.rc) {
      if (m.t > t) break;
      const up = m.msg.toUpperCase();
      const important = /SAFETY CAR|VSC|RED FLAG|CHEQUERED|RESUME/.test(up) || (m.d === car.n && /PENALTY|INVESTIGATION/.test(up));
      if (important) items.push({ key: `rc${m.t}${m.msg}`, t: m.t, kind: "rc", who: `Race control · lap ${m.lap ?? "—"}`, msg: m.msg.charAt(0) + m.msg.slice(1).toLowerCase() });
    }
    realStrategy(pack, focus).stops.forEach((s) => {
      const at = car.x[s.lap - 1];
      const stop = car.pits.find((p) => p.lap === s.lap)?.stop;
      if (at != null && at <= t) items.push({ key: `real${s.lap}`, t: at, kind: "real", who: `${car.team} · lap ${s.lap}`, msg: `Boxed for ${COMPOUND_NAME[s.cmp]}s`, why: stop ? `${stop}s stationary` : undefined });
    });
    calls.forEach((c, i) => {
      if (!c || !c.box || calls[i - 1]?.box) return;
      const at = pack.lead[c.lap] ?? 0;
      if (at > t) return;
      items.push({ key: `ai${c.lap}`, t: at + 0.01, kind: "ai", who: `AI strategist · lap ${c.lap} · ${Math.round(c.p * 100)}% sure`, msg: `I'd box ${car.code} now, for ${COMPOUND_NAME[c.engine.compound]}s`, why: c.engine.reasons[0] });
    });
    for (const [k, v] of Object.entries(agent)) {
      if (!v.q && v.driver !== car.code) continue;
      const at = (pack.lead[v.lap] ?? 0) + 0.02;
      const f = v.final;
      const model = f?.model ? String(f.model).replace("@cf/", "").replace(/^meta\//, "") : null;
      if (v.q) {
        items.push({
          key: k, t: v.pending ? Number.MAX_SAFE_INTEGER : Math.max(at, t - 0.001), kind: "ask", q: v.q, pending: v.pending, steps: v.steps,
          who: v.pending ? "Engineer · looking at the data" : v.error ? "Engineer · unavailable" : `Engineer · ${f?.source === "llm" ? model : "no model available"}${f?.cached ? " · cached" : ""} · lap ${v.lap}`,
          msg: v.pending ? "" : v.error ? "Couldn't reach the engineer. Try again in a moment." : f?.answer,
        });
      } else {
        items.push({
          key: k, t: at, kind: "llm", pending: v.pending, steps: v.steps,
          who: v.pending ? `Engineer · ${v.reason.toLowerCase()}` : v.error ? "Engineer · unavailable" : `Engineer · ${f?.source === "llm" ? model : "rules fallback"}${f?.cached ? " · cached" : ""} · lap ${v.lap}`,
          msg: v.pending ? "" : v.error ? "Radio check failed." : /^(box|stay)/i.test(f?.radio ?? "") ? f.radio : `${f?.call === "BOX" ? "Box" : "Stay out"} — ${f?.radio}`,
          why: f?.reasoning,
        });
      }
    }
    return items.sort((a, b) => b.t - a.t).slice(0, 50);
  }, [pack, t, focus, calls, agent, car]);
  const shown = feed.filter((f) => filter === "all" || f.kind === filter || (filter === "llm" && f.kind === "ask"));

  const rows = towerAt(pack, t);
  const trackCars = pack.cars.map((c, ci) => ({ key: `c${ci}`, ci, color: c.color, code: c.code, t, focus: ci === focus }));
  const myRow = rows.find((r) => r.ci === focus && !r.ghost);
  const ahead = myRow ? rows.find((r) => !r.ghost && r.pos === myRow.pos - 1) : null;
  const realStops = realStrategy(pack, focus).stops;
  const fired = calls.map((c, i) => (c?.box && !calls[i - 1]?.box ? c.lap + 1 : null)).filter((x): x is number => x != null);
  const w = pack.weather[lap - 1];
  const finished = clock.p >= pack.laps;

  return (
    <div className="pitwall watch">
      <style>{WATCH_CSS}</style>
      {/* ---- header */}
      <div className="pw-top">
        <div style={{ minWidth: 0 }}>
          <Link to="/races" className="dim" style={{ fontSize: 13 }}>← All races</Link>
          <div className="display" style={{ fontSize: 26, lineHeight: 1.1, marginTop: 2 }}>{pack.name.replace(" Grand Prix", " GP")} <span className="dim" style={{ fontWeight: 500 }}>{pack.year}</span></div>
        </div>
        <div className="pw-lap">
          <span className="dim" style={{ fontSize: 13 }}>Lap</span>
          <span className="num" style={{ fontSize: 40, lineHeight: 0.9 }}>{lap}</span>
          <span className="muted">/ {pack.laps}</span>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span className={`tag ${st === "G" ? "green" : st === "R" ? "red" : "amber"}`}><span className="dot" />{st === "G" ? "Green flag" : st === "S" ? "Safety car" : st === "V" ? "Virtual safety car" : "Red flag"}</span>
          {w && w[1] != null && <span className="tag">{w[2] ? "Rain · " : ""}Track {Math.round(w[1])}°C</span>}
        </div>
        <div className="pw-controls">
          <button className="btn sm ghost" onClick={() => (finished ? (clock.seek(0), clock.setPlaying(true)) : clock.setPlaying(!clock.playing))} style={{ width: 96 }} aria-label={clock.playing ? "Pause" : "Play"}>
            {clock.playing ? "❚❚ Pause" : finished ? "↺ Replay" : "▶ Play"}
          </button>
          <div className="seg" role="group" aria-label="Replay speed">{SPEEDS.map((s) => <button key={s.ms} className={s.ms === speed ? "on" : ""} onClick={() => setSpeed(s.ms)}>{s.label}</button>)}</div>
          <Info title="Replay speed">At 1× a lap takes {(SPEEDS[1].ms / 1000).toFixed(1)} seconds, about 20 times faster than real time. Safety-car laps take the same time as racing laps. <b>Space</b> plays or pauses, <b>← →</b> step a lap.</Info>
        </div>
      </div>
      <Scrubber pack={pack} p={clock.p} onSeek={(v) => clock.seek(v)} stops={realStops.map((s) => s.lap)} fired={fired} />
      <div className="scrub-legend">
        <span className="legend"><i style={{ background: "var(--real)" }} />{car.code}'s real stops</span>
        <span className="legend"><i style={{ background: "var(--ai)" }} />AI would have boxed</span>
        <span className="legend"><i style={{ background: "var(--amber)" }} />Safety car</span>
        <span className="dim" style={{ marginLeft: "auto" }}>Drag to jump to any lap</span>
      </div>

      {tip && (
        <div className="onboard fade-in">
          <span className="onboard-dot" />
          <div>You're following <b style={{ color: car.color }}>{car.name}</b>. Every lap, the AI decides whether it would pit this car. Compare it with what {car.team} actually did, in the radio on the right. <b>Click any driver</b> in the timing tower to follow them instead.</div>
          <button className="btn sm ghost" onClick={hideTip}>Got it</button>
        </div>
      )}

      {/* ---- main grid */}
      <div className="pw-grid">
        <div className="panel pw-tower">
          <div className="panel-h">Timing <span className="sub">· click a driver to follow</span></div>
          <div className="scroll" style={{ maxHeight: "calc(100vh - 250px)" }}>
            <Tower rows={rows} focus={focus} onFocus={setFocus} probs={probs} showProb />
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
          <div className="panel flat map-panel">
            <TrackMap pack={pack} t={t} cars={trackCars} status={st} height="clamp(240px, 52vh, 460px)" />
          </div>

          <div className="panel focus-card">
            <div className="fc-head">
              <span style={{ width: 4, alignSelf: "stretch", borderRadius: 2, background: car.color }} />
              <div style={{ minWidth: 0 }}>
                <div className="display" style={{ fontSize: 22, lineHeight: 1.1 }}>{car.name}</div>
                <div className="dim" style={{ fontSize: 13.5 }}>{car.team}</div>
              </div>
              <div className="fc-stats">
                <Stat2 k="Position" v={myRow?.pos ? `P${myRow.pos}` : "—"} />
                <Stat2 k="Tyres" v={<span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><Tyre c={myRow?.cmp} />{myRow?.age ?? 0} laps</span>} />
                <Stat2 k="Gap ahead" v={ahead && myRow ? `${Math.max(0, myRow.x - ahead.x).toFixed(1)}s` : "—"} />
                <Stat2 k="Last lap" v={fmtLap(myRow?.lastLap)} />
              </div>
            </div>

            <div className="fc-verdict">
              <div>
                <div className="eyebrow" style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  The AI's call for {car.code}
                  <Info title="How the AI decides">A learned model, trained on 2023–2025 pit stops, says <b>when</b> a team would box. A race simulator compares stopping now with staying out and picks the <b>tyre</b>. Neither sees anything after the current lap.</Info>
                </div>
                {cur ? (
                  <>
                    <div className="verdict" data-box={cur.box}>{cur.box ? `Box now → ${COMPOUND_NAME[cur.engine.compound]}` : "Stay out"}</div>
                    <div className="muted" style={{ fontSize: 14.5, marginTop: 6, maxWidth: 520 }}>{cur.engine.reasons[0]}</div>
                  </>
                ) : <div className="verdict" style={{ color: "var(--dim)" }}>{done < 1 ? "Waiting for lap 1" : "Race over"}</div>}
              </div>
              {cur && (
                <div className="fc-side">
                  <div className="conf">
                    <span className="dim" style={{ fontSize: 12.5 }}>Pit chance</span>
                    <span className="num" style={{ fontSize: 26, color: cur.box ? "var(--ai)" : undefined }}>{Math.round(cur.p * 100)}%</span>
                  </div>
                  <button className="btn ai sm" onClick={() => ask(`Why does the AI say ${cur.box ? "box" : "stay out"} for ${car.code} on lap ${cur.lap}?`)}>Ask the engineer why</button>
                  <details className="more">
                    <summary>Show the simulator's plans</summary>
                    <ul className="pw-reasons">
                      {cur.engine.reasons.slice(1, 4).map((r, i) => <li key={i}>{r}</li>)}
                      {cur.engine.boxNow && <li>If we box now: {cur.engine.boxNow.stops.map((s) => `lap ${s.lap} ${COMPOUND_NAME[s.cmp]}`).join(" → ")}</li>}
                      {cur.engine.stayOut && <li>If we stay out: {cur.engine.stayOut.stops.map((s) => `lap ${s.lap} ${COMPOUND_NAME[s.cmp]}`).join(" → ") || "no more stops"}</li>}
                    </ul>
                  </details>
                </div>
              )}
            </div>

            <div style={{ padding: "4px 20px 18px", display: "grid", gap: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <span style={{ fontSize: 13.5, fontWeight: 600, display: "flex", gap: 8, alignItems: "center" }}>Pit chance, lap by lap
                  <Info>Each bar is the learned model's pit probability for {car.code} on that lap. Glacier bars crossed the AI's threshold. White ticks along the bottom are the team's real stops.</Info>
                </span>
                <span style={{ display: "flex", gap: 14 }}>
                  <span className="legend"><i style={{ background: "var(--ai)" }} />AI says box</span>
                  <span className="legend"><i style={{ background: "var(--real)" }} />Real stop</span>
                </span>
              </div>
              <ProbStrip laps={pack.laps} probs={calls.map((c) => c?.p ?? null)} stops={realStops.map((s) => s.lap)} aiStops={fired} current={clock.p} threshold={model?.threshold ?? 0.5} />
              <StintBar pack={pack} ci={focus} stops={realStops} label="Real" color="var(--muted)" upTo={done} />
            </div>
          </div>
        </div>

        <div className="panel pw-feed">
          <div className="panel-h">Team radio <span className="end"><span className="tag ai"><span className="wave"><i /><i /><i /><i /><i /></span>Live</span></span></div>
          <div className="feed-filters">{FILTERS.map((f) => <button key={f.id} className={`chip${filter === f.id ? " on" : ""}`} onClick={() => setFilter(f.id)}>{f.label}</button>)}</div>
          <div className="scroll feed-list">
            {shown.length === 0 && <div className="dim" style={{ fontSize: 14, lineHeight: 1.6, padding: "6px 4px" }}>Quiet so far. The AI speaks up when it would pit {car.code}, the real team's stops appear as they happen, and the engineer joins for safety cars. You can also ask it anything below.</div>}
            {shown.map((f) => <RadioCard key={f.key} f={f} />)}
          </div>
          <AskBox onAsk={ask} driver={car.code} lap={done} />
        </div>
      </div>
      <div className="wrap dim" style={{ fontSize: 13, padding: "14px 28px 28px", maxWidth: "none" }}>
        <Link to={`/play?race=${pack.id}&driver=${car.code}`} style={{ color: "var(--you)", fontWeight: 600 }}>Think you'd do better? Play this race as {car.code} →</Link>
      </div>
    </div>
  );
}

function Stat2({ k, v }: { k: string; v: React.ReactNode }) {
  return <div><div className="dim" style={{ fontSize: 12 }}>{k}</div><div className="num" style={{ fontSize: 17, fontWeight: 650 }}>{v}</div></div>;
}

function RadioCard({ f }: { f: FeedItem }) {
  const cls = f.kind === "real" ? "real" : f.kind === "rc" ? "rc" : f.kind === "ask" || f.kind === "llm" ? "eng" : "";
  return (
    <div className={`radio fade-in ${cls}`}>
      {f.q && <div className="q">“{f.q}”</div>}
      <div className="who">{(f.kind === "llm" || f.kind === "ask") && <span className="wave" style={{ color: "var(--purple)" }}><i /><i /><i /><i /><i /></span>}{f.who}</div>
      {f.msg && <div className={f.kind === "ask" ? "answer" : "msg"}>{f.msg}</div>}
      {f.why && <div className="why">{f.why}</div>}
      {f.steps && f.steps.length > 0 && (
        <details className="steps" open={f.pending}>
          <summary>{f.pending ? "Working" : "How it got there"} · {f.steps.filter((s) => s.kind === "tool").length} tool calls</summary>
          <ol>
            {f.steps.map((s, i) => (
              <li key={i} className={s.kind}>
                <span className="sn">{s.kind === "tool" ? s.name.replace(/_/g, " ") : "model"}</span>
                <span className="ss">{s.summary ?? ""}</span>
                <span className="sm">{s.ms}ms</span>
              </li>
            ))}
            {f.pending && <li className="model"><span className="spinner" style={{ width: 12, height: 12 }} /></li>}
          </ol>
        </details>
      )}
      {f.pending && !f.steps?.length && <div style={{ marginTop: 8 }}><span className="spinner" style={{ width: 14, height: 14 }} /></div>}
    </div>
  );
}

function AskBox({ onAsk, driver, lap }: { onAsk: (q: string) => void; driver: string; lap: number }) {
  const [q, setQ] = useState("");
  const sugg = [`Why hasn't ${driver} pitted yet?`, "Who's on the oldest tyres?", `Could ${driver} undercut the car ahead?`];
  const go = (s: string) => { if (s.trim().length >= 3 && lap >= 1) { onAsk(s.trim()); setQ(""); } };
  return (
    <div className="askbox">
      <div className="ask-sugg">{sugg.map((s) => <button key={s} className="chip" onClick={() => go(s)} disabled={lap < 1}>{s}</button>)}</div>
      <form onSubmit={(e) => { e.preventDefault(); go(q); }} style={{ display: "flex", gap: 8 }}>
        <input className="field" value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} placeholder={lap < 1 ? "Available from lap 1" : `Ask about the race so far…`} disabled={lap < 1} aria-label="Ask the engineer" style={{ flex: 1, height: 42 }} />
        <button className="btn ai sm" style={{ height: 42 }} disabled={q.trim().length < 3 || lap < 1}>Ask</button>
      </form>
      <div className="dim" style={{ fontSize: 12, display: "flex", gap: 6, alignItems: "center" }}>
        An LLM agent answers using the race data up to this lap.
        <Info title="What happens when you ask">Your question goes to an LLM agent (Llama 3.3 70B on free tiers) that calls the same tools as the AI: timing tower, tyre model, race simulator, pit model, race control. It can't see past the current lap. You'll see each tool call as it happens.</Info>
      </div>
    </div>
  );
}

export function Scrubber({ pack, p, onSeek, stops = [], fired = [], aiStops = [], youStops = [] }: { pack: RacePack; p: number; onSeek?: (p: number) => void; stops?: number[]; fired?: number[]; aiStops?: number[]; youStops?: number[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const N = pack.laps;
  const seek = (e: React.PointerEvent) => {
    if (!onSeek || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    onSeek(Math.max(0, Math.min(N, ((e.clientX - r.left) / r.width) * N)));
  };
  return (
    <div className="pw-scrub" ref={ref} role="slider" aria-label="Race progress" aria-valuemin={0} aria-valuemax={N} aria-valuenow={Math.floor(p)}
      onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture?.(e.pointerId); seek(e); }} onPointerMove={(e) => e.buttons && seek(e)} style={{ cursor: onSeek ? "pointer" : "default" }}>
      {pack.status.split("").map((s, i) => s !== "G" && <div key={i} style={{ position: "absolute", left: `${(i / N) * 100}%`, width: `${100 / N}%`, top: 0, bottom: 0, background: s === "R" ? "var(--red)" : "var(--amber)", opacity: s === "V" ? 0.3 : 0.5 }} />)}
      <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${(p / N) * 100}%`, background: "linear-gradient(90deg, transparent, rgba(236,233,227,.14))", borderRadius: 6 }} />
      {stops.map((l) => <div key={`s${l}`} title={`Real stop, lap ${l}`} style={{ position: "absolute", left: `${((l - 0.5) / N) * 100}%`, bottom: 1, width: 3, height: 8, borderRadius: 1, background: "var(--real)" }} />)}
      {fired.map((l) => <div key={`f${l}`} title={`AI would box, lap ${l}`} style={{ position: "absolute", left: `${((l - 0.5) / N) * 100}%`, top: 1, width: 3, height: 8, borderRadius: 1, background: "var(--ai)" }} />)}
      {aiStops.map((l) => <div key={`a${l}`} title={`AI stop, lap ${l}`} style={{ position: "absolute", left: `${((l - 0.5) / N) * 100}%`, top: 1, width: 3, height: 8, borderRadius: 1, background: "var(--ai)" }} />)}
      {youStops.map((l) => <div key={`y${l}`} title={`Your stop, lap ${l}`} style={{ position: "absolute", left: `${((l - 0.5) / N) * 100}%`, bottom: 1, width: 3, height: 8, borderRadius: 1, background: "var(--you)" }} />)}
      <div style={{ position: "absolute", left: `${(p / N) * 100}%`, top: -4, bottom: -4, width: 2, borderRadius: 1, background: "var(--text)", boxShadow: "0 0 10px rgba(236,233,227,.6)" }} />
      {[...Array(Math.floor(N / 10))].map((_, i) => <span key={i} className="mono" style={{ position: "absolute", left: `${(((i + 1) * 10) / N) * 100}%`, top: 22, fontSize: 11, color: "var(--dim)", transform: "translateX(-50%)" }}>{(i + 1) * 10}</span>)}
    </div>
  );
}

const WATCH_CSS = `
.scrub-legend { display: flex; gap: 18px; padding: 0 28px; margin: -8px 0 16px; font-size: 12.5px; flex-wrap: wrap; align-items: center; }
.onboard { margin: 0 28px 16px; display: flex; gap: 14px; align-items: center; padding: 14px 16px; border-radius: 14px; background: linear-gradient(90deg, rgba(134,200,255,.09), rgba(134,200,255,.02)); border: 1px solid rgba(134,200,255,.2); font-size: 14.5px; color: var(--muted); line-height: 1.55; }
.onboard b { color: var(--text); }
.onboard-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--ai); flex: none; box-shadow: 0 0 0 4px rgba(134,200,255,.15); }
.map-panel { padding: 8px 12px; background: radial-gradient(90% 90% at 50% 40%, rgba(255,255,255,.025), transparent 70%), var(--s1); }
.focus-card { overflow: hidden; }
.fc-head { display: flex; gap: 14px; align-items: center; padding: 18px 20px; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
.fc-stats { display: flex; gap: 26px; margin-left: auto; flex-wrap: wrap; }
.fc-verdict { display: grid; grid-template-columns: minmax(0,1fr) auto; gap: 20px; padding: 18px 20px; align-items: start; }
.verdict { font-family: var(--display); font-stretch: 118%; font-weight: 800; font-size: clamp(26px, 3vw, 38px); line-height: 1.05; letter-spacing: -0.02em; margin-top: 8px; }
.verdict[data-box="true"] { color: var(--ai); }
.fc-side { display: grid; gap: 10px; justify-items: end; }
.conf { display: grid; justify-items: end; line-height: 1.1; }
.more summary { cursor: pointer; font-size: 13px; color: var(--muted); list-style: none; text-align: right; }
.more summary::-webkit-details-marker { display: none; }
.more summary::after { content: " ▾"; }
.more[open] summary::after { content: " ▴"; }
.more .pw-reasons { margin-top: 10px; max-width: 360px; font-size: 13.5px; }
.pw-feed { display: flex; flex-direction: column; max-height: calc(100vh - 210px); }
.feed-filters { display: flex; gap: 6px; padding: 12px 14px 4px; flex-wrap: wrap; }
.feed-filters .chip.on { color: var(--text); background: rgba(255,255,255,.1); border-color: var(--line-2); }
.feed-list { flex: 1; padding: 10px 14px; display: grid; gap: 10px; align-content: start; min-height: 160px; }
.radio.eng::before { background: var(--purple); }
.radio .q { font-family: var(--serif); font-style: italic; font-size: 17px; color: var(--text); margin-bottom: 6px; line-height: 1.3; }
.radio .answer { font-size: 14.5px; line-height: 1.6; color: var(--text); margin-top: 6px; }
.steps { margin-top: 10px; }
.steps summary { cursor: pointer; font-size: 12.5px; color: var(--dim); }
.steps ol { list-style: none; margin: 8px 0 0; padding: 0 0 0 10px; border-left: 1px dashed var(--line-2); display: grid; gap: 5px; }
.steps li { display: grid; grid-template-columns: auto 1fr auto; gap: 8px; font-size: 12.5px; align-items: baseline; }
.steps li .sn { font-family: var(--mono); color: var(--muted); white-space: nowrap; }
.steps li.tool .sn { color: var(--ai); }
.steps li .ss { color: var(--dim); min-width: 0; }
.steps li .sm { font-family: var(--mono); color: var(--dim); font-size: 11.5px; }
.askbox { border-top: 1px solid var(--line); padding: 12px 14px 14px; display: grid; gap: 10px; }
.ask-sugg { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; }
.ask-sugg .chip { white-space: nowrap; }
@media (max-width: 820px) { .fc-verdict { grid-template-columns: 1fr; } .fc-side { justify-items: start; } .conf { justify-items: start; } .more summary { text-align: left; } .fc-stats { margin-left: 0; gap: 18px; } .scrub-legend, .onboard { margin-left: 16px; margin-right: 16px; padding-left: 16px; } .scrub-legend { padding: 0; } .pw-feed { max-height: none; } }
`;
