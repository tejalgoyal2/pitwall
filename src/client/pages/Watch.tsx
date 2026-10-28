import { useEffect, useMemo, useRef, useState } from "react";
import type { RacePack } from "../../shared/types";
import { COMPOUND_NAME } from "../../shared/types";
import { leaderLapAt, statusAt } from "../../shared/state";
import type { GbmModel } from "../../shared/gbm";
import {
  aiCall, askEngineer, fmtLap, Link, loadModel, loadPack, raceTimeAt, towerAt, useAsync, useClock, useFieldProbabilities, useKey,
  type AiCall,
} from "../lib";
import { Loading, ProbStrip, StintBar, Tower, TrackMap, Tyre } from "../components";
import { realStrategy } from "../../shared/sim";

export const SPEEDS = [
  { ms: 9000, label: "Slow" },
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

interface FeedItem { key: string; t: number; kind: "ai" | "real" | "rc" | "llm"; who: string; msg: string; why?: string; meta?: string; trace?: any[] }

function PitWall({ pack, model }: { pack: RacePack; model: GbmModel | null }) {
  const qs = new URLSearchParams(location.search);
  const winner = Math.max(0, pack.cars.findIndex((c) => c.result.pos === 1));
  const initFocus = (() => { const d = qs.get("driver"); const i = d ? pack.cars.findIndex((c) => c.code === d) : -1; return i >= 0 ? i : winner; })();
  const [focus, setFocus] = useState(initFocus);
  const [speed, setSpeed] = useState(SPEEDS[2].ms);
  const startLap = Number(qs.get("lap") ?? 0);
  const clock = useClock({ laps: pack.laps, msPerLap: speed, autoplay: !startLap, startP: startLap ? Math.max(0, startLap - 2) : 0 });
  const t = raceTimeAt(pack, clock.p);
  const lap = Math.min(pack.laps, leaderLapAt(pack, t));
  const done = Math.max(0, Math.floor(clock.p));
  const st = statusAt(pack, lap);
  const car = pack.cars[focus];

  useKey((e) => {
    if (e.code === "Space") { e.preventDefault(); clock.setPlaying(!clock.playing); }
    if (e.key === "ArrowRight") clock.seek(Math.floor(clock.p) + 1);
    if (e.key === "ArrowLeft") clock.seek(Math.max(0, Math.floor(clock.p) - 1));
  });

  // ---- AI calls for the focused car (shadowing the real team), computed lap by lap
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

  // ---- LLM engineer radio
  const [llm, setLlm] = useState<Record<string, any>>({});
  const asked = useRef(new Set<string>());
  const ask = (L: number, reason: string) => {
    const key = `${focus}:${L}`;
    if (asked.current.has(key) || L < 1 || L >= pack.laps - 1) return;
    asked.current.add(key);
    setLlm((m) => ({ ...m, [key]: { pending: true, lap: L, reason } }));
    askEngineer({ race_id: pack.id, lap: L, driver: car.code })
      .then((r) => setLlm((m) => ({ ...m, [key]: { ...r, lap: L, reason } })))
      .catch((e) => setLlm((m) => ({ ...m, [key]: { error: String(e), lap: L, reason } })));
  };
  useEffect(() => {
    const L = Math.min(done, pack.laps - 2);
    const c = calls[L - 1], prev = calls[L - 2];
    if (c?.box && !prev?.box) ask(L, "AI box call");
    const s = statusAt(pack, L), ps = statusAt(pack, L - 1);
    if ((s === "S" || s === "V") && ps === "G") ask(L, s === "S" ? "Safety car" : "VSC");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calls, done]);

  // ---- feed
  const feed = useMemo(() => {
    const items: FeedItem[] = [];
    for (const m of pack.rc) {
      if (m.t > t) break;
      const up = m.msg.toUpperCase();
      const important = /SAFETY CAR|VSC|RED FLAG|CHEQUERED|RESUME/.test(up) || (m.d === car.n && /PENALTY|INVESTIGATION/.test(up));
      if (important) items.push({ key: `rc${m.t}${m.msg}`, t: m.t, kind: "rc", who: `Race control · lap ${m.lap ?? "—"}`, msg: m.msg });
    }
    realStrategy(pack, focus).stops.forEach((s) => {
      const at = car.x[s.lap - 1];
      if (at != null && at <= t) items.push({ key: `real${s.lap}`, t: at, kind: "real", who: `${car.code} pit wall · real · lap ${s.lap}`, msg: `Boxed for ${COMPOUND_NAME[s.cmp]}s`, why: car.pits.find((p) => p.lap === s.lap)?.stop ? `${car.pits.find((p) => p.lap === s.lap)!.stop}s stationary` : undefined });
    });
    calls.forEach((c, i) => {
      if (!c || !c.box || calls[i - 1]?.box) return;
      const at = pack.lead[c.lap] ?? 0;
      if (at > t) return;
      items.push({ key: `ai${c.lap}`, t: at + 0.01, kind: "ai", who: `AI · learned model ${Math.round(c.p * 100)}% · lap ${c.lap}`, msg: `Box next lap — ${COMPOUND_NAME[c.engine.compound]}`, why: c.engine.reasons.slice(0, 2).join(" · ") });
    });
    for (const [k, v] of Object.entries(llm)) {
      if (!k.startsWith(`${focus}:`)) continue;
      const at = (pack.lead[v.lap] ?? 0) + 0.02;
      items.push({
        key: `llm${k}`, t: at, kind: "llm",
        who: v.pending ? `AI engineer · thinking (${v.reason})` : v.error ? "AI engineer · unavailable" : `AI engineer · ${v.source === "llm" ? v.model?.replace("@cf/", "") : "fallback (no LLM)"} · lap ${v.lap}${v.cached ? " · cached" : ""}`,
        msg: v.pending ? "…" : v.error ? "Radio check failed" : `${v.call === "BOX" ? "BOX" : "STAY OUT"} — ${v.radio}`,
        why: v.reasoning, trace: v.trace,
      });
    }
    return items.sort((a, b) => b.t - a.t).slice(0, 40);
  }, [pack, t, focus, calls, llm, car]);

  const rows = towerAt(pack, t);
  const trackCars = pack.cars.map((c, ci) => ({ key: `c${ci}`, ci, color: c.color, code: c.code, t, focus: ci === focus }));
  const myRow = rows.find((r) => r.ci === focus && !r.ghost);
  const realStops = realStrategy(pack, focus).stops;
  const fired = calls.map((c, i) => (c?.box && !calls[i - 1]?.box ? c.lap + 1 : null)).filter((x): x is number => x != null);
  const w = pack.weather[lap - 1];

  return (
    <div className="pitwall">
      <style>{CSS}</style>
      {/* ---- top bar */}
      <div className="pw-top">
        <div style={{ minWidth: 0 }}>
          <div className="mono dim" style={{ fontSize: 11 }}>{pack.year} · ROUND {pack.round} · {pack.circuit.toUpperCase()}</div>
          <div className="display" style={{ fontWeight: 900, fontSize: 26, lineHeight: 1 }}>{pack.name}</div>
        </div>
        <div className="pw-lap">
          <span className="mono dim" style={{ fontSize: 11 }}>LAP</span>
          <span className="display" style={{ fontWeight: 900, fontSize: 40, lineHeight: 0.9 }}>{lap}</span>
          <span className="mono muted">/ {pack.laps}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 150 }}>
          <span className={`tag ${st === "G" ? "green" : st === "R" ? "red" : "amber"}`}>{st === "G" ? "GREEN FLAG" : st === "S" ? "SAFETY CAR" : st === "V" ? "VIRTUAL SC" : "RED FLAG"}</span>
          {w && <span className="mono dim" style={{ fontSize: 11 }}>AIR {w[0]}° · TRACK {w[1]}°{w[2] ? " · RAIN" : ""}</span>}
        </div>
        <div className="pw-controls">
          <button className="btn sm ghost" onClick={() => clock.setPlaying(!clock.playing)} style={{ width: 92 }}>{clock.playing ? "Pause" : clock.p >= pack.laps ? "Replay" : "Play"}</button>
          <div className="seg">{SPEEDS.map((s) => <button key={s.ms} className={s.ms === speed ? "on" : ""} onClick={() => setSpeed(s.ms)}>{s.label}</button>)}</div>
        </div>
      </div>
      <Scrubber pack={pack} p={clock.p} onSeek={(v) => clock.seek(v)} stops={realStops.map((s) => s.lap)} fired={fired} />

      {/* ---- main grid */}
      <div className="pw-grid">
        <div className="panel pw-tower">
          <div className="panel-h">Timing <span className="tag ai" title="Learned model: probability each team boxes next lap">AI PIT %</span></div>
          <div className="scroll" style={{ maxHeight: "calc(100vh - 230px)" }}>
            <Tower rows={rows} focus={focus} onFocus={setFocus} probs={probs} showProb />
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
          <div className="panel" style={{ padding: "6px 10px" }}>
            <TrackMap pack={pack} t={t} cars={trackCars} status={st} height={360} />
          </div>
          <div className="panel">
            <div className="panel-h" style={{ gap: 12 }}>
              <span style={{ width: 4, height: 18, background: car.color }} />
              <span className="display" style={{ color: "var(--text)", fontSize: 18, fontWeight: 800 }}>{car.name}</span>
              <span className="dim" style={{ fontStyle: "normal", textTransform: "none", letterSpacing: 0, fontFamily: "var(--ui)" }}>{car.team}</span>
              <span className="tag" style={{ marginLeft: "auto" }}>P{myRow?.pos ?? "—"} · <Tyre c={myRow?.cmp} /> {myRow?.age ?? 0} laps</span>
            </div>
            <div className="panel-b" style={{ display: "grid", gap: 14 }}>
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }} className="mono">
                  <span className="dim" style={{ fontSize: 11 }}>AI BOX PROBABILITY BY LAP · <span className="ai">▮ AI call</span> · <span style={{ color: "#fff" }}>▮ real stop</span></span>
                  <span className="dim" style={{ fontSize: 11 }}>last lap {fmtLap(myRow?.lastLap)}</span>
                </div>
                <ProbStrip laps={pack.laps} probs={calls.map((c) => c?.p ?? null)} stops={realStops.map((s) => s.lap)} aiStops={fired} current={clock.p} threshold={model?.threshold ?? 0.5} />
              </div>
              <StintBar pack={pack} ci={focus} stops={realStops} label="REAL" color="#fff" upTo={done} />
              {cur && (
                <div className="pw-engine">
                  <div>
                    <div className="eyebrow">AI call for lap {cur.lap + 1}</div>
                    <div className="display" style={{ fontWeight: 900, fontSize: 34, lineHeight: 1, color: cur.box ? "var(--ai)" : "var(--text)" }}>{cur.box ? "BOX BOX" : "STAY OUT"}</div>
                    <div className="mono muted" style={{ fontSize: 12, marginTop: 4 }}>learned model {Math.round(cur.p * 100)}% · engine {cur.engine.call} ({cur.engine.score > 0 ? "+" : ""}{cur.engine.score.toFixed(1)}s) · {cur.ms.toFixed(0)} ms</div>
                    <button className="btn ai sm" style={{ marginTop: 12 }} onClick={() => { asked.current.delete(`${focus}:${cur.lap}`); ask(cur.lap, "asked"); }}>Ask the engineer</button>
                  </div>
                  <ul className="pw-reasons">
                    {cur.engine.reasons.slice(0, 4).map((r, i) => <li key={i}>{r}</li>)}
                    {cur.engine.boxNow && <li className="dim">Box-now plan: {cur.engine.boxNow.stops.map((s) => `L${s.lap} ${s.cmp}`).join(" → ")}</li>}
                    {cur.engine.stayOut && <li className="dim">Stay-out plan: {cur.engine.stayOut.stops.map((s) => `L${s.lap} ${s.cmp}`).join(" → ") || "no more stops"}</li>}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="panel pw-feed">
          <div className="panel-h">Team radio <span className="tag ai"><span className="wave"><i /><i /><i /><i /><i /></span> LIVE</span></div>
          <div className="scroll" style={{ maxHeight: "calc(100vh - 230px)", padding: 12, display: "grid", gap: 10, alignContent: "start" }}>
            {feed.length === 0 && <div className="dim" style={{ fontSize: 13 }}>Radio is quiet. The AI shadows {car.code}'s pit wall and calls when it would box; the LLM engineer joins on big moments. Click a driver in the tower to switch.</div>}
            {feed.map((f) => (
              <div key={f.key} className={`radio fade-in ${f.kind === "real" ? "real" : f.kind === "rc" ? "rc" : ""}`}>
                <div className="who">{f.kind === "llm" && <span className="wave ai"><i /><i /><i /><i /><i /></span>}{f.who}</div>
                <div className="msg" style={{ fontSize: f.kind === "rc" ? 14 : undefined }}>{f.msg}</div>
                {f.why && <div className="why">{f.why}</div>}
                {f.trace && f.trace.length > 0 && (
                  <details style={{ marginTop: 6 }}>
                    <summary className="mono dim" style={{ fontSize: 11, cursor: "pointer" }}>agent trace · {f.trace.length} steps</summary>
                    <div className="mono" style={{ fontSize: 11, color: "var(--muted)", marginTop: 6, display: "grid", gap: 4 }}>
                      {f.trace.map((s: any, i: number) => <div key={i}>{s.kind === "tool" ? "⚙" : "◆"} {s.name} <span className="dim">{s.ms}ms</span></div>)}
                    </div>
                  </details>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="wrap mono dim" style={{ fontSize: 11, padding: "10px 24px 24px" }}>
        <span className="kbd">Space</span> play/pause · <span className="kbd">←</span> <span className="kbd">→</span> step a lap · click any driver to follow them · <Link to={`/play?race=${pack.id}&driver=${car.code}`} style={{ color: "var(--you)" }}>Play this race as {car.code} →</Link>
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
    <div className="pw-scrub" ref={ref} onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture?.(e.pointerId); seek(e); }} onPointerMove={(e) => e.buttons && seek(e)} style={{ cursor: onSeek ? "pointer" : "default" }}>
      {pack.status.split("").map((s, i) => s !== "G" && <div key={i} style={{ position: "absolute", left: `${(i / N) * 100}%`, width: `${100 / N}%`, top: 0, bottom: 0, background: s === "R" ? "var(--red)" : "var(--amber)", opacity: s === "V" ? 0.35 : 0.6 }} />)}
      <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${(p / N) * 100}%`, background: "linear-gradient(90deg, transparent, rgba(255,255,255,.12))" }} />
      {stops.map((l) => <div key={`s${l}`} title={`Real stop lap ${l}`} style={{ position: "absolute", left: `${((l - 0.5) / N) * 100}%`, bottom: 0, width: 3, height: 9, background: "#fff" }} />)}
      {fired.map((l) => <div key={`f${l}`} title={`AI call: box lap ${l}`} style={{ position: "absolute", left: `${((l - 0.5) / N) * 100}%`, top: 0, width: 3, height: 9, background: "var(--ai)" }} />)}
      {aiStops.map((l) => <div key={`a${l}`} style={{ position: "absolute", left: `${((l - 0.5) / N) * 100}%`, top: 0, width: 3, height: 9, background: "var(--ai)" }} />)}
      {youStops.map((l) => <div key={`y${l}`} style={{ position: "absolute", left: `${((l - 0.5) / N) * 100}%`, bottom: 0, width: 3, height: 9, background: "var(--you)" }} />)}
      <div style={{ position: "absolute", left: `${(p / N) * 100}%`, top: -3, bottom: -3, width: 2, background: "#fff", boxShadow: "0 0 10px #fff" }} />
      {[...Array(Math.floor(N / 10))].map((_, i) => <span key={i} className="mono" style={{ position: "absolute", left: `${(((i + 1) * 10) / N) * 100}%`, top: 20, fontSize: 10, color: "var(--dim)", transform: "translateX(-50%)" }}>{(i + 1) * 10}</span>)}
    </div>
  );
}

const CSS = `
.pitwall { padding: 14px 0 0; }
.pw-top { display: flex; align-items: center; gap: 28px; padding: 0 24px; flex-wrap: wrap; }
.pw-lap { display: flex; align-items: baseline; gap: 8px; }
.pw-controls { margin-left: auto; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.pw-scrub { position: relative; height: 16px; margin: 14px 24px 26px; background: var(--panel-2); border: 1px solid var(--line); border-radius: 4px; touch-action: none; user-select: none; }
.pw-grid { display: grid; grid-template-columns: 360px minmax(0, 1fr) 360px; gap: 14px; padding: 0 24px; align-items: start; }
.pw-engine { display: grid; grid-template-columns: 220px 1fr; gap: 18px; align-items: start; }
.pw-reasons { margin: 0; padding-left: 18px; color: var(--muted); font-size: 13.5px; display: grid; gap: 4px; }
@media (max-width: 1200px) { .pw-grid { grid-template-columns: 340px minmax(0,1fr); } .pw-feed { grid-column: 1 / -1; } }
@media (max-width: 820px) {
  .pw-grid { grid-template-columns: 1fr; padding: 0 12px; }
  .pw-top { padding: 0 16px; gap: 14px; }
  .pw-scrub { margin: 12px 16px 24px; }
  .pw-engine { grid-template-columns: 1fr; }
  .pw-tower { order: 2; } .pw-feed { order: 3; }
}
`;
