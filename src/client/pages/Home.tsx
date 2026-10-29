import { useEffect, useMemo, useRef, useState } from "react";
import { Link, loadEval, loadIndex, loadPack, useAsync } from "../lib";
import { Info, TrackMap, TrackThumb, Tyre } from "../components";
import { Hero, HERO } from "../hero/Hero";

/** Adds .in to every .reveal child once it scrolls into view. */
export function useReveal() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const els = ref.current?.querySelectorAll(".reveal") ?? [];
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { rootMargin: "0px 0px -8% 0px" });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  });
  return ref;
}

export default function Home() {
  const idx = useAsync(loadIndex, []);
  const ev = useAsync(loadEval, []);
  const vegas = useAsync(() => loadPack(HERO.race), []);
  const [phase, setPhase] = useState<"chase" | "crane" | "map">("chase");
  const root = useReveal();
  const e = ev.data;
  const k = useMemo(() => {
    if (!e) return null;
    const h = e.shadow?.hybrid ?? e.shadow?.gbm, rule = e.shadow?.["tyre-life"];
    return { h, rule, stops: h?.event?.stops, races: e.testRaces?.length, year: e.testYear, auc: e.train?.variants?.gbm?.test_auc_roc, llm: (e.llmVariants ?? [])[0] };
  }, [e]);

  const fallback = vegas.data ? <StaticMap pack={vegas.data} /> : null;

  return (
    <div ref={root}>
      <section className="hero">
        {vegas.data ? <Hero pack={vegas.data} onPhase={setPhase} fallback={fallback} /> : <div className="hero-stage" />}
        <div className={`hero-copy${phase === "map" ? "" : " hide"}`}>
          <div className="wrap" style={{ width: "100%" }}>
            <div className="inner">
              <div className="eyebrow" style={{ marginBottom: 20 }}>Real F1 timing · AI race engineer · Strategy game</div>
              <h1 className="h1" style={{ fontSize: "clamp(52px, 7.4vw, 108px)" }}>Beat the<br /><span className="serif">pit wall.</span></h1>
              <p className="lead" style={{ marginTop: 24 }}>
                Replay any Grand Prix since 2023, rebuilt from real timing data. An AI strategist makes every pit call. Take the same car, make your own calls, and see who finishes higher.
              </p>
              <div style={{ display: "flex", gap: 12, marginTop: 32, flexWrap: "wrap" }}>
                <Link to="/play" className="btn you">Play the game <span className="arr">→</span></Link>
                <Link to={`/watch/${HERO.race}?driver=VER&lap=${HERO.lap}`} className="btn ghost">Watch this race</Link>
              </div>
            </div>
          </div>
        </div>
        {phase === "map" && <div className="hero-scrollcue fade-in">Scroll</div>}
      </section>

      {/* ---------------------------------------------------------- three steps */}
      <section className="section">
        <div className="wrap">
          <div className="reveal" style={{ maxWidth: 760 }}>
            <div className="eyebrow">How it works</div>
            <h2 className="h2" style={{ marginTop: 12 }}>A race strategist's job, <span className="serif">in three minutes.</span></h2>
            <p className="lead">The hardest call in Formula 1 is when to change tyres. Too early, and you're slow at the end. Too late, and you lose places to cars that stopped first.<Info title="The undercut">A car that pits first gets fresh tyres a lap or two earlier. Fresh tyres are faster, so it can gain enough time to come out ahead of the car it was chasing. That's the <b>undercut</b>.</Info></p>
          </div>
          <div className="grid steps" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: 44, gap: 20 }}>
            <Step n="01" title="Watch" color="var(--text)" to={`/watch/${HERO.race}`} cta="Open a replay"
              body="Every lap of every car, rebuilt from the official timing feed. The AI watches alongside the real team and says when it would pit."
              art={<StepTower />} />
            <Step n="02" title="Play" color="var(--you)" to="/play" cta="Pick a race"
              body="Take one car. Every lap you choose: stay out, or box for which tyre. The AI runs its own copy of the same car and makes its own calls."
              art={<StepBox />} />
            <Step n="03" title="Score" color="var(--ai)" to="/lab" cta="See the evaluation"
              body="At the flag, a tyre-wear model of that exact race works out where you, the AI and the real team would have finished."
              art={<StepBars />} />
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------- honesty */}
      {k?.h && (
        <section className="section" style={{ paddingTop: 0 }}>
          <div className="wrap">
            <div className="reveal" style={{ display: "flex", alignItems: "end", justifyContent: "space-between", gap: 20, flexWrap: "wrap" }}>
              <div style={{ maxWidth: 720 }}>
                <div className="eyebrow ai">Measured, not claimed</div>
                <h2 className="h2" style={{ marginTop: 12 }}>How good is the AI? <span className="serif">Tested on a season it never saw.</span></h2>
                <p className="lead">The AI learned from 2023–2025. Every number below comes from the {k.races} races of {k.year}, which it never trained on or tuned against.</p>
              </div>
              <Link to="/lab" className="btn ghost sm">Full evaluation <span className="arr">→</span></Link>
            </div>
            <div className="grid reveal" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", marginTop: 36 }}>
              <Kpi v={`${Math.round(k.h.event.recall * 100)}%`} c="var(--ai)" l="of real pit stops it called, up to two laps early"
                tip={<>Out of the {k.stops} real stops in {k.year}, how many the AI called in the two laps before the team did. Teams aren't always right, so this measures agreement, not truth.</>} />
              <Kpi v={`${(k.rule.event.f1 * 100).toFixed(0)} → ${(k.h.event.f1 * 100).toFixed(0)}`} l="event F1: a tyre-age rule of thumb vs the AI"
                tip={<><b>F1 score</b> balances catching real stops (recall) against false alarms (precision). The baseline boxes when tyres pass an age limit. Only 2.5% of laps have a stop, so scores look low for everyone.</>} />
              <Kpi v={k.auc ? k.auc.toFixed(2) : "—"} l="ROC-AUC of the learned pit model"
                tip={<>How well the model ranks laps where a team will pit above laps where it won't. 0.5 is a coin flip, 1.0 is perfect.</>} />
              <Kpi v={k.llm ? `${Math.round(k.llm.agreeGbm * 100)}%` : "—"} c="var(--purple)" l="of the time the LLM engineer agrees with the fast model"
                tip={<>On a small sample ({k.llm?.n ?? "—"} decisions). The LLM is about as accurate but roughly 10,000× slower, so it does the talking and the fast model does the lap-by-lap calls.</>} />
            </div>
          </div>
        </section>
      )}

      {/* ---------------------------------------------------------- under the hood */}
      <section className="section" style={{ paddingTop: 0 }}>
        <div className="wrap">
          <div className="panel hood reveal">
            <div style={{ maxWidth: 560 }}>
              <div className="eyebrow">Under the hood</div>
              <h2 className="h2" style={{ marginTop: 12 }}>Built like a product, <span className="serif">explained like a case study.</span></h2>
              <p className="lead">Data pipeline, tyre model, gradient-boosted trees, an LLM agent with tools, an MCP server, real-time multiplayer and this WebGL intro, all on free tiers.</p>
              <Link to="/story" className="btn ai" style={{ marginTop: 28 }}>Read how it's built <span className="arr">→</span></Link>
            </div>
            <div className="hood-chips">
              {[
                ["Tool-calling agent", "ai"], ["MCP server", "ai"], ["LLM routing + fallback", "ai"], ["LightGBM", ""], ["Backtesting", ""], ["Error analysis", ""],
                ["OpenF1 pipeline", ""], ["Durable Objects", "you"], ["WebSockets", "you"], ["Cloudflare Workers", "you"], ["Three.js", "you"], ["TypeScript", ""],
              ].map(([t, c]) => <span key={t} className={`tag ${c}`} style={{ height: 32, fontSize: 13.5, padding: "0 14px" }}>{t}</span>)}
            </div>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------- races */}
      <section className="section" style={{ paddingTop: 0 }}>
        <div className="wrap">
          <div className="reveal" style={{ display: "flex", alignItems: "end", justifyContent: "space-between", gap: 16 }}>
            <div>
              <div className="eyebrow">{idx.data?.length ?? "—"} races</div>
              <h2 className="h2" style={{ marginTop: 12, marginBottom: 0 }}>Latest races</h2>
            </div>
            <Link to="/races" className="btn ghost sm">All races <span className="arr">→</span></Link>
          </div>
          <div className="grid reveal" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", marginTop: 28 }}>
            {(idx.data ?? []).slice(0, 8).map((r) => (
              <Link key={r.id} to={`/watch/${r.id}`} className="panel race-card">
                <TrackThumb track={r.track} color={r.winner?.color ?? "var(--muted)"} size={68} />
                <div style={{ minWidth: 0 }}>
                  <div className="dim" style={{ fontSize: 12.5 }}>{r.year} · Round {r.round}</div>
                  <div className="display" style={{ fontSize: 18, lineHeight: 1.15, marginTop: 2 }}>{r.name.replace(" Grand Prix", "")}</div>
                  <div className="muted" style={{ fontSize: 12.5, marginTop: 6, display: "flex", gap: 8, alignItems: "center" }}>
                    {r.winner && <><span style={{ width: 8, height: 8, borderRadius: 2, background: r.winner.color, display: "inline-block" }} />{r.winner.code} won</>}
                    {r.sc > 0 && <span className="tag amber" style={{ height: 20, fontSize: 11 }}>Safety car</span>}
                    {r.wet && <Tyre c="I" title="Wet running" />}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>
      <style>{HOME_CSS}</style>
    </div>
  );
}

function StaticMap({ pack }: { pack: any }) {
  const t = (pack.cars.find((c: any) => c.code === "LEC").x[HERO.lap - 1] ?? 0) - 30;
  return (
    <div className="hero-stage" style={{ display: "grid", placeItems: "center end", paddingRight: "4vw" }}>
      <div style={{ width: "min(720px, 90vw)" }}>
        <TrackMap pack={pack} t={t} cars={pack.cars.map((c: any, ci: number) => ({ key: `c${ci}`, ci, color: c.color, code: c.code, t, focus: c.code === "VER" || c.code === "LEC" }))} height={520} />
      </div>
    </div>
  );
}

function Step({ n, title, body, color, art, to, cta }: { n: string; title: string; body: string; color: string; art: React.ReactNode; to: string; cta: string }) {
  return (
    <Link to={to} className="panel step reveal">
      <div className="step-art">{art}</div>
      <div style={{ padding: "22px 24px 24px" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
          <span className="mono dim" style={{ fontSize: 13 }}>{n}</span>
          <span className="h3" style={{ color, fontSize: 24, margin: 0 }}>{title}</span>
        </div>
        <p className="muted" style={{ margin: "10px 0 16px", fontSize: 15.5, lineHeight: 1.6 }}>{body}</p>
        <span style={{ fontSize: 14, fontWeight: 600, color }}>{cta} <span className="arr">→</span></span>
      </div>
    </Link>
  );
}

function Kpi({ v, l, c, tip }: { v: string; l: string; c?: string; tip: React.ReactNode }) {
  return (
    <div className="panel"><div className="kpi"><div className="v" style={{ color: c }}>{v}</div><div className="l"><span>{l}</span><Info>{tip}</Info></div></div></div>
  );
}

// ---- tiny illustrations, drawn from the design system rather than screenshots
function StepTower() {
  const rows = [["1", "VER", "#3671C6", "LEADER", "H", 0.06], ["2", "LEC", "#F91536", "+0.6", "H", 0.31], ["3", "PER", "#3671C6", "+1.4", "M", 0.12], ["4", "RUS", "#27F4D2", "+3.9", "H", 0.04]] as const;
  return (
    <div style={{ padding: "18px 18px 8px" }}>
      {rows.map(([p, c, col, g, cmp, pr], i) => (
        <div key={c} className="tower-row" style={{ gridTemplateColumns: "18px 3px 40px 1fr 54px 22px", padding: "0 6px", height: 32, background: i === 1 ? "rgba(255,255,255,.06)" : undefined, borderRadius: 8 }}>
          <span className="pos">{p}</span><span className="bar" style={{ background: col }} /><span className="code">{c}</span>
          <span className="pitp"><i style={{ width: `${pr * 250}%`, maxWidth: "100%", background: pr > 0.2 ? "var(--ai)" : "#3d5f78" }} /></span>
          <span className="gap">{g}</span><Tyre c={cmp} />
        </div>
      ))}
      <div className="dim" style={{ fontSize: 12, marginTop: 8, paddingLeft: 6 }}>AI pit probability, per car, every lap</div>
    </div>
  );
}
function StepBox() {
  return (
    <div style={{ display: "grid", placeItems: "center", height: "100%", gap: 12, padding: 18 }}>
      <div style={{ display: "flex", gap: 8 }}>{(["S", "M", "H"] as const).map((c, i) => <span key={c} style={{ padding: 4, borderRadius: 10, boxShadow: i === 2 ? "inset 0 0 0 2px #EDEDED" : "inset 0 0 0 1px var(--line)" }}><Tyre c={c} lg /></span>)}</div>
      <div className="display" style={{ width: 170, height: 64, borderRadius: 14, background: "var(--you)", color: "var(--you-ink)", display: "grid", placeItems: "center", fontSize: 30, fontStretch: "125%", boxShadow: "0 14px 40px -12px rgba(255,133,71,.6)" }}>BOX</div>
    </div>
  );
}
function StepBars() {
  const rows = [["You", "var(--you)", 0.72, "P4"], ["AI", "var(--ai)", 0.8, "P3"], ["Real team", "var(--real)", 0.64, "P5"]] as const;
  return (
    <div style={{ display: "grid", gap: 14, padding: "26px 22px", alignContent: "center", height: "100%" }}>
      {rows.map(([n, c, w, p]) => (
        <div key={n} style={{ display: "grid", gridTemplateColumns: "72px 1fr 30px", gap: 10, alignItems: "center" }}>
          <span style={{ fontSize: 13, color: c, fontWeight: 600 }}>{n}</span>
          <span style={{ height: 8, borderRadius: 4, background: "rgba(255,255,255,.06)", overflow: "hidden" }}><i style={{ display: "block", height: "100%", width: `${w * 100}%`, background: c, borderRadius: 4 }} /></span>
          <span className="num" style={{ fontSize: 14 }}>{p}</span>
        </div>
      ))}
    </div>
  );
}

const HOME_CSS = `
.step { display: flex; flex-direction: column; overflow: hidden; transition: transform .3s var(--ease), border-color .3s; }
.step:hover { transform: translateY(-3px); border-color: var(--line-2); }
.step-art { height: 196px; border-bottom: 1px solid var(--line); background: radial-gradient(120% 90% at 50% 0%, rgba(255,255,255,.04), transparent 70%); }
.step .arr { display: inline-block; transition: transform .2s var(--ease); }
.step:hover .arr { transform: translateX(4px); }
.steps .reveal:nth-child(2) { transition-delay: .08s; } .steps .reveal:nth-child(3) { transition-delay: .16s; }
.hood { display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr); gap: 40px; padding: 48px; align-items: center; overflow: hidden;
  background: radial-gradient(80% 120% at 100% 0%, rgba(134,200,255,.08), transparent 60%), radial-gradient(60% 100% at 0% 100%, rgba(255,133,71,.06), transparent 60%), var(--s1); }
.hood-chips { display: flex; flex-wrap: wrap; gap: 10px; justify-content: flex-start; }
.race-card { padding: 16px; display: flex; gap: 16px; align-items: center; transition: border-color .2s, transform .2s var(--ease); }
.race-card:hover { border-color: var(--line-2); transform: translateY(-2px); }
@media (max-width: 900px) { .steps { grid-template-columns: 1fr !important; } .hood { grid-template-columns: 1fr; padding: 28px; } }
`;
