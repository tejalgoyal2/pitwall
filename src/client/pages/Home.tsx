import { useMemo } from "react";
import { Link, loadEval, loadIndex, loadPack, raceTimeAt, useAsync, useClock } from "../lib";
import { TrackMap, TrackThumb, Tyre } from "../components";
import { leaderLapAt, statusAt } from "../../shared/state";
import type { RacePack } from "../../shared/types";

function HeroReplay({ pack }: { pack: RacePack }) {
  const clock = useClock({ laps: pack.laps, msPerLap: 1400, autoplay: true, startP: 3 });
  const t = raceTimeAt(pack, clock.p);
  const lap = Math.min(pack.laps, leaderLapAt(pack, t));
  const winner = pack.cars.findIndex((c) => c.result.pos === 1);
  const cars = pack.cars.map((c, ci) => ({ key: `c${ci}`, ci, color: c.color, code: c.code, t, focus: ci === winner }));
  if (clock.p >= pack.laps - 0.01) setTimeout(() => clock.seek(1), 1500);
  return (
    <div style={{ position: "relative" }}>
      <TrackMap pack={pack} t={t} cars={cars} status={statusAt(pack, lap)} height={520} />
      <div className="mono" style={{ position: "absolute", left: 0, bottom: 8, fontSize: 12, color: "var(--muted)" }}>
        <span className="tag green" style={{ marginRight: 8 }}>REPLAY</span>
        {pack.year} {pack.name} · LAP {lap}/{pack.laps}
      </div>
    </div>
  );
}

export default function Home() {
  const idx = useAsync(loadIndex, []);
  const ev = useAsync(loadEval, []);
  const latest = idx.data?.[0];
  const pack = useAsync(() => (latest ? loadPack(latest.id) : Promise.resolve(null)), [latest?.id]);
  const e = ev.data;
  const headline = useMemo(() => {
    if (!e) return null;
    const gbm = e.shadow?.hybrid ?? e.shadow?.gbm, eng = e.shadow?.engine, rule = e.shadow?.["tyre-life"];
    return { gbm, eng, rule, cl: e.closedLoop, races: e.testRaces?.length, llm: e.llm };
  }, [e]);

  return (
    <div>
      <section className="wrap" style={{ paddingTop: 40, paddingBottom: 20 }}>
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1.05fr) minmax(0,1fr)", gap: 32, alignItems: "center" }} className="hero-grid">
          <div>
            <div className="eyebrow" style={{ marginBottom: 18 }}>Real F1 timing · AI race engineer · Strategy game</div>
            <h1 className="h1" style={{ fontSize: "clamp(64px, 9vw, 132px)" }}>
              Beat the<br /><span style={{ color: "var(--ai)" }}>pit</span> <span style={{ color: "var(--you)" }}>wall</span>
            </h1>
            <p className="lead" style={{ marginTop: 22 }}>
              Replay any Grand Prix since 2023 lap by lap from real timing data. An AI race engineer — an LLM agent with a strategy simulator and a model trained on three seasons of pit stops — calls <b style={{ color: "var(--text)" }}>box or stay out</b> every lap. Take the same car, make your own calls, and see who'd have finished higher.
            </p>
            <div style={{ display: "flex", gap: 12, marginTop: 28, flexWrap: "wrap" }}>
              <Link to="/play" className="btn you">Play the game</Link>
              {latest && <Link to={`/watch/${latest.id}`} className="btn ghost">Watch {latest.name.replace(" Grand Prix", " GP")}</Link>}
            </div>
            <div style={{ display: "flex", gap: 22, marginTop: 34, flexWrap: "wrap" }} className="mono">
              <span className="muted" style={{ fontSize: 12 }}><b style={{ color: "var(--text)", fontSize: 20, fontFamily: "var(--display)", fontStyle: "italic" }}>{idx.data?.length ?? "—"}</b> races replayable</span>
              <span className="muted" style={{ fontSize: 12 }}><b style={{ color: "var(--text)", fontSize: 20, fontFamily: "var(--display)", fontStyle: "italic" }}>{e ? (e.shadow?.hybrid?.event?.stops ?? e.shadow?.gbm?.event?.stops ?? "—") : "—"}</b> pit stops in the held-out test</span>
              <span className="muted" style={{ fontSize: 12 }}><b style={{ color: "var(--text)", fontSize: 20, fontFamily: "var(--display)", fontStyle: "italic" }}>MCP</b> tools for any agent</span>
            </div>
          </div>
          <div>{pack.data ? <HeroReplay pack={pack.data} /> : <div style={{ height: 520 }} />}</div>
        </div>
        <style>{`@media (max-width: 900px){ .hero-grid{ grid-template-columns: 1fr !important; } }`}</style>
      </section>

      <section className="wrap" style={{ marginTop: 40 }}>
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
          {[
            { k: "01", t: "Replay", c: "var(--text)", d: "Every lap of every car rebuilt from OpenF1 line-crossing times: positions, gaps, tyres, pit stops, safety cars, weather — streamed into a broadcast-style pit wall." },
            { k: "02", t: "AI race engineer", c: "var(--ai)", d: "An LLM agent that calls real tools — a race simulator, a live tyre-degradation model and a learned pit model — and radios its driver. Routed across free model providers with automatic fallback." },
            { k: "03", t: "Beat the pit wall", c: "var(--you)", d: "Take a car, make the calls yourself, solo or in a live multiplayer room. A hindsight judge scores your strategy against the AI's and the real team's." },
            { k: "04", t: "Honest evaluation", c: "var(--green)", d: "Every strategist is backtested on a held-out season it never saw — shadow mode against real team calls, and closed loop running the whole race — with error analysis." },
          ].map((x) => (
            <div key={x.k} className="panel cut" style={{ padding: 20 }}>
              <div className="mono dim" style={{ fontSize: 12 }}>{x.k}</div>
              <div className="h3" style={{ color: x.c, marginTop: 8 }}>{x.t}</div>
              <div className="muted" style={{ fontSize: 14 }}>{x.d}</div>
            </div>
          ))}
        </div>
      </section>

      {headline?.gbm && (
        <section className="wrap" style={{ marginTop: 56 }}>
          <div style={{ display: "flex", alignItems: "end", justifyContent: "space-between", gap: 20, flexWrap: "wrap" }}>
            <div>
              <div className="eyebrow">Backtest · {e.testYear} season held out · {headline.races} races</div>
              <h2 className="h2" style={{ marginTop: 8 }}>How good is the AI, really?</h2>
            </div>
            <Link to="/lab" className="btn ghost sm">Full evaluation →</Link>
          </div>
          <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", marginTop: 16 }}>
            <div className="panel"><div className="kpi"><div className="v ai">{Math.round(headline.gbm.event.recall * 100)}%</div><div className="l">of real pit stops called up to 2 laps ahead</div></div></div>
            <div className="panel"><div className="kpi"><div className="v">{Math.round(headline.gbm.event.precision * 100)}%</div><div className="l">of its BOX calls matched a real stop</div></div></div>
            <div className="panel"><div className="kpi"><div className="v" style={{ color: "var(--muted)" }}>{Math.round((headline.rule?.event?.f1 ?? 0) * 100)} → {Math.round(headline.gbm.event.f1 * 100)}</div><div className="l">event F1: tyre-life rule → AI strategist</div></div></div>
            <div className="panel"><div className="kpi"><div className="v" style={{ color: "var(--purple)" }}>{e.llm ? `${Math.round((e.llm.agreeGbm ?? 0) * 100)}%` : "—"}</div><div className="l">LLM engineer agrees with the learned model — at ~10,000× the latency*</div></div></div>
          </div>
          <div className="dim" style={{ fontSize: 12, marginTop: 10 }}>*Small sample of decision points on the deployed agent. Methodology, error analysis and caveats on the Lab page.</div>
        </section>
      )}

      <section className="wrap" style={{ marginTop: 56 }}>
        <div style={{ display: "flex", alignItems: "end", justifyContent: "space-between" }}>
          <h2 className="h2">Latest races</h2>
          <Link to="/races" className="btn ghost sm">All races →</Link>
        </div>
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", marginTop: 12 }}>
          {(idx.data ?? []).slice(0, 8).map((r) => (
            <Link key={r.id} to={`/watch/${r.id}`} className="panel" style={{ padding: 16, display: "flex", gap: 14, alignItems: "center" }}>
              <TrackThumb track={r.track} color={r.winner?.color ?? "var(--muted)"} size={64} />
              <div style={{ minWidth: 0 }}>
                <div className="mono dim" style={{ fontSize: 11 }}>{r.year} · R{r.round}</div>
                <div className="display" style={{ fontWeight: 800, fontSize: 19, lineHeight: 1.05 }}>{r.name.replace(" Grand Prix", "")}</div>
                <div className="mono muted" style={{ fontSize: 11, marginTop: 4, display: "flex", gap: 6, alignItems: "center" }}>
                  {r.winner && <><span style={{ width: 8, height: 8, background: r.winner.color, display: "inline-block" }} /> {r.winner.code}</>}
                  {r.sc > 0 && <span className="tag amber" style={{ height: 18 }}>SC</span>}
                  {r.wet && <Tyre c="I" />}
                </div>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
