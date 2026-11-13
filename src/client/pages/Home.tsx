import { useEffect, useMemo, useRef, useState } from "react";
import { getJSON, Link, loadEval, loadIndex, loadPack, useAsync } from "../lib";
import { Info, TrackMap, TrackThumb, Tyre } from "../components";
import { Hero, HERO } from "../hero/Hero";
import { Box1Chart, BOX1_CSS, loadBox1 } from "../box1view";
import { CarStage } from "../hero/CarStage";
import { COMPOUND_COLOR, type Car } from "../../shared/types";

/** Kept for pages that still mark sections with .reveal (now a no-op: no scroll animations). */
export function useReveal() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.querySelectorAll(".reveal").forEach((el) => el.classList.add("in")); });
  return ref;
}

const loadStats = () => getJSON<any>("/data/stats.json").catch(() => null);
const DUEL = ["LEC", "VER", "PER", "SAI", "HAM", "RUS", "NOR", "ALO"];

export default function Home() {
  const idx = useAsync(loadIndex, []);
  const ev = useAsync(loadEval, []);
  const stats = useAsync(loadStats, []);
  const b1 = useAsync(loadBox1, []);
  const vegas = useAsync(() => loadPack(HERO.race), []);
  const [driver, setDriver] = useState("LEC");
  const e = ev.data, st = stats.data;

  const table = useMemo(() => {
    if (!e?.shadow) return null;
    const NOTE: Record<string, string> = {
      "tyre-life": "Boxes when tyres pass an age limit, takes cheap safety-car stops. What a fan would do.",
      engine: "Simulates the rest of the race for every option and picks the fastest. Knows physics, not habits.",
      "gbm-pure": "Gradient-boosted trees trained on three seasons of real pit stops.",
      gbm: "The same trees, also shown the simulator's opinion.",
      "box-1": "Our own decision-only model: one small network, two typed answers (box? which tyre?).",
      hybrid: "Trees decide when, the simulator decides which tyre. Drives the AI in the game.",
      "hybrid-box1": "Trees decide when, BOX-1 decides which tyre.",
    };
    return Object.entries(e.shadow as Record<string, any>)
      .filter(([k]) => k !== "never" && NOTE[k])
      .map(([k, v]) => ({ k, label: v.label as string, note: NOTE[k], f1: v.event.f1 as number, recall: v.event.recall as number, precision: v.event.precision as number, tyre: v.event.compoundAcc as number | null, ms: v.msPerCall as number }))
      .sort((a, b) => b.f1 - a.f1 || (b.tyre ?? 0) - (a.tyre ?? 0));
  }, [e]);

  const fallback = vegas.data ? <StaticMap pack={vegas.data} /> : null;

  return (
    <div>
      <style>{HOME_CSS + BOX1_CSS}</style>
      <section className="hero">
        {vegas.data ? <Hero pack={vegas.data} fallback={fallback} /> : <div className="hero-stage" />}
        <div className="hero-copy">
          <div className="wrap" style={{ width: "100%" }}>
            <div className="inner">
              <h1 className="h1 hero-h">Box<br />this lap?</h1>
              <p className="lead" style={{ marginTop: 22, maxWidth: 470 }}>
                Every Formula 1 race since 2023, replayed lap by lap from the real timing data. An AI strategist makes the pit calls. Take the same car, make yours, and see who finishes higher.
              </p>
              <div style={{ display: "flex", gap: 24, marginTop: 30, alignItems: "center", flexWrap: "wrap" }}>
                <Link to="/play" className="btn you">Play a race <span className="arr">→</span></Link>
                <Link to={`/watch/${HERO.race}?driver=VER&lap=${HERO.lap - 2}`} className="link">Watch Vegas 2023</Link>
              </div>
              {st && <div className="hero-facts">{st.races} races · {st.carLaps.toLocaleString()} laps · {st.stops.toLocaleString()} real pit stops</div>}
            </div>
          </div>
        </div>
      </section>

      <Showroom />

      {/* ---------------------------------------------------------- BOX-1 */}
      <section className="section">
        <div className="wrap">
          <div className="split-h">
            <h2 className="h2">BOX-1 answers two questions, every lap.</h2>
            <p className="lead">
              Our own decision model. It doesn't write sentences: it reads the race state and returns typed answers with honest probabilities. Is this the lap to box? Which tyre would the team fit?
              <Info title="Why build our own?">TypeSafe's Jev is a paid "decision-only" model for exactly this kind of question. Pit Wall uses only free services, so BOX-1 is the stand-in: 2,814 parameters, trained on 2023–2025, tested on 2026. It ships as 10 KB and runs here, in your browser.</Info>
            </p>
          </div>
          <div style={{ marginTop: 34 }}>
            {vegas.data && b1.data
              ? <Box1Chart pack={vegas.data} model={b1.data} driver={driver} onDriver={setDriver} drivers={DUEL} />
              : <div className="dim" style={{ height: 300 }}><span className="spinner" /></div>}
          </div>
          <div className="dim" style={{ marginTop: 12, fontSize: 15 }}>Las Vegas 2023. Move across the chart to read any lap. <Link to="/lab#box1" className="link" style={{ fontSize: 15, marginLeft: 8 }}>How BOX-1 was built and tested</Link></div>
        </div>
      </section>

      {/* ---------------------------------------------------------- classification */}
      {table && (
        <section className="section" style={{ paddingTop: 0 }}>
          <div className="wrap">
            <div className="split-h">
              <h2 className="h2">Classification</h2>
              <p className="lead">Seven strategists, the same {e.testRaces?.length} races of {e.testYear}, a season none of them trained on. Ranked by how well their pit calls match real teams.
                <Info title="How to read this"><b>Stops called</b>: real pit stops the strategist called up to two laps early. <b>Right tyre</b>: when it called a stop, how often it picked the compound the team fitted. <b>Score</b> is the F1 score, which balances stops called against false alarms. Only 1 lap in 40 has a stop, so scores look low for everyone.</Info>
              </p>
            </div>
            <div className="classif scroll">
              <table className="t">
                <thead><tr><th className="n">Pos</th><th>Strategist</th><th className="n">Score</th><th className="n">Stops called</th><th className="n">Right tyre</th><th className="n">Per decision</th></tr></thead>
                <tbody>
                  {table.map((r, i) => (
                    <tr key={r.k} className={r.k.startsWith("box-1") || r.k === "hybrid-box1" ? "hl" : ""}>
                      <td className="n"><span className="pos-n">{i + 1}</span></td>
                      <td><div className="cl-name">{r.label}</div><div className="cl-note">{r.note}</div></td>
                      <td className="n cl-big">{(r.f1 * 100).toFixed(1)}</td>
                      <td className="n">{Math.round(r.recall * 100)}%</td>
                      <td className="n">{r.tyre != null ? `${Math.round(r.tyre * 100)}%` : "—"}</td>
                      <td className="n dim">{r.ms < 0.01 ? "< 0.01 ms" : `${r.ms.toFixed(2)} ms`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ display: "flex", gap: 24, alignItems: "center", flexWrap: "wrap", marginTop: 18 }}>
              <span className="muted" style={{ maxWidth: 760 }}>The learned models agree with real teams about twice as often as the rule of thumb. BOX-1 is the only one that learned which tyre teams choose, and it picks the right one far more often.</span>
              <Link to="/lab" className="link">Full evaluation</Link>
            </div>
          </div>
        </section>
      )}

      {/* ---------------------------------------------------------- friends */}
      <section className="section duo" style={{ paddingTop: 0 }}>
        <div className="wrap duo-in">
          <div className="duo-copy">
            <h2 className="h2">Bring a friend to the pit wall.</h2>
            <p className="muted" style={{ fontSize: 17, lineHeight: 1.6, margin: "14px 0 0", maxWidth: 480 }}>
              Open a room and send the link. Your friend sees who invited them, and you both get the same car in side-by-side pit boxes. One clock, live calls, a radio between you, and the AI racing too. The series score carries through every rematch.
            </p>
            <ul className="duo-list">
              <li><b>Live rivals.</b> Your friend's strategy runs as its own car on the timing tower and the map.</li>
              <li><b>Radio.</b> "Box, box!", "Undercut's on", "That's a mistake". One tap.</li>
              <li><b>Head to head.</b> Scored on the server, with a running series tally.</li>
            </ul>
            <div style={{ display: "flex", gap: 22, marginTop: 26, alignItems: "center", flexWrap: "wrap" }}>
              <Link to="/play#friends" className="btn you">Challenge a friend <span className="arr">→</span></Link>
              <Link to="/garage" className="link">Walk round every car</Link>
            </div>
          </div>
          <CarStage className="duo-stage" boxes height="clamp(280px, 38vw, 460px)" cars={[
            { spec: { team: "McLaren", color: "#F47600", year: 2026, number: 4, tyre: "#FFD12E" }, plate: { title: "You", sub: "Host", color: "#e2560f" } },
            { spec: { team: "McLaren", color: "#F47600", year: 2026, number: 4, tyre: "#FFD12E" }, plate: { title: "Your friend", sub: "Invited", color: "#0F8B6F" } },
          ]} />
        </div>
      </section>

      {/* ---------------------------------------------------------- ways in */}
      <section className="section" style={{ paddingTop: 0 }}>
        <div className="wrap">
          <h2 className="h2">Pick your seat on the pit wall.</h2>
          <div className="ways">
            <Way to={`/watch/${HERO.race}`} title="Watch" body="A race replayed from the timing feed. The AI says when it would pit, and you can ask the AI engineer why." art={<MiniTower />} />
            <Way to="/play" title="Play" body="Take one car and make every call yourself: stay out, or box for which tyre. The AI runs its own copy of the same car." art={<MiniBoard />} accent="var(--you)" />
            <Way to="/lab" title="Lab" body="Every strategist tested on a season it never saw, with the mistakes and the error analysis left in." art={<MiniBars />} />
            <Way to="/story" title="How it's built" body="The data pipeline, the models, the AI engineer with tools, the multiplayer rooms and this page." art={idx.data?.[0] ? <TrackThumb track={vegas.data?.track ?? idx.data[0].track} color="var(--text)" size={84} /> : null} />
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------- races */}
      <section className="section" style={{ paddingTop: 0 }}>
        <div className="wrap">
          <div style={{ display: "flex", alignItems: "end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
            <h2 className="h2" style={{ marginBottom: 0 }}>Latest races</h2>
            <Link to="/races" className="link">All {idx.data?.length ?? ""} races</Link>
          </div>
          <div className="rlist">
            {(idx.data ?? []).slice(0, 6).map((r) => (
              <div key={r.id} className="rrow">
                <span className="dim rr-round">R{r.round}</span>
                <TrackThumb track={r.track} color="var(--text)" size={40} />
                <Link to={`/watch/${r.id}`} className="rr-name">{r.name.replace(" Grand Prix", "")} <span className="dim">{r.year}</span></Link>
                <span className="rr-win">{r.winner && <><i style={{ background: r.winner.color }} />{r.winner.code}</>}</span>
                <span className="rr-tags">
                  {r.sc > 0 && <span className="tag amber">SC</span>}
                  {r.red && <span className="tag red">Red flag</span>}
                  {r.wet && <Tyre c="I" title="Wet running" />}
                </span>
                <span className="rr-go"><Link to={`/watch/${r.id}`} className="chip" style={{ display: "inline-flex", alignItems: "center" }}>Watch</Link><Link to={`/play?race=${r.id}`} className="chip" style={{ display: "inline-flex", alignItems: "center", color: "var(--you)" }}>Play</Link></span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

/** The current grid, one car at a time, on a showroom floor. Cycles until you pick a team. */
function Showroom() {
  const idx = useAsync(loadIndex, []);
  const last = useMemo(() => [...(idx.data ?? [])].sort((a, b) => b.date.localeCompare(a.date))[0], [idx.data]);
  const pack = useAsync(() => (last ? loadPack(last.id) : Promise.resolve(null)), [last?.id]);
  const teams = useMemo(() => {
    const m = new Map<string, Car[]>();
    for (const c of pack.data?.cars ?? []) m.set(c.team, [...(m.get(c.team) ?? []), c]);
    return [...m.values()].map((cs) => cs.sort((a, b) => (a.result.pos ?? 99) - (b.result.pos ?? 99))[0]).sort((a, b) => (a.result.pos ?? 99) - (b.result.pos ?? 99));
  }, [pack.data]);
  const [i, setI] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held || teams.length < 2) return;
    const t = setInterval(() => setI((k) => (k + 1) % teams.length), 6500);
    return () => clearInterval(t);
  }, [held, teams.length]);
  const car = teams[i % Math.max(1, teams.length)];
  if (!car || !last) return <section className="show" style={{ minHeight: 560 }} />;
  return (
    <section className="show">
      <div className="show-num" aria-hidden key={car.n} style={{ ["--c" as any]: car.color }}>{car.n}</div>
      <CarStage className="show-stage" reflect height="min(76vh, 700px)" cars={[{ spec: { team: car.team, color: car.color, year: last.year, number: car.n, tyre: COMPOUND_COLOR.S } }]} />
      <div className="wrap show-ui">
        <div className="show-copy">
          <h2 className="h2">The {last.year} grid, in the garage.</h2>
          <p className="muted">One car modelled in Blender from a script, painted live in your browser for every team. Drag to walk round it.</p>
        </div>
        <div className="show-id" key={car.code}>
          <i style={{ background: car.color }} />
          <div><b>{car.team}</b><span>{car.name}</span></div>
          <Link to="/garage" className="link">Open the garage</Link>
        </div>
        <div className="show-teams" role="tablist" aria-label="Team">
          {teams.map((t, k) => (
            <button key={t.team} role="tab" aria-selected={k === i} className={k === i ? "on" : ""} style={{ ["--c" as any]: t.color }} onClick={() => { setI(k); setHeld(true); }} title={t.team}>
              <i />{t.team.replace(" F1 Team", "").replace("Racing Bulls", "RB").replace("Red Bull Racing", "Red Bull").replace("Aston Martin", "Aston")}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function StaticMap({ pack }: { pack: any }) {
  const t = (pack.cars.find((c: any) => c.code === "LEC").x[HERO.lap - 1] ?? 0) - 30;
  return (
    <div className="hero-stage" style={{ display: "grid", placeItems: "center end", paddingRight: "4vw" }}>
      <div style={{ width: "min(640px, 90vw)" }}>
        <TrackMap pack={pack} t={t} cars={pack.cars.map((c: any, ci: number) => ({ key: `c${ci}`, ci, color: c.color, code: c.code, t, focus: c.code === "VER" || c.code === "LEC" }))} height={480} />
      </div>
    </div>
  );
}

function Way({ to, title, body, art, accent }: { to: string; title: string; body: string; art: React.ReactNode; accent?: string }) {
  return (
    <Link to={to} className="way">
      <span className="way-t" style={{ color: accent }}>{title}</span>
      <span className="way-b">{body}</span>
      <span className="way-art">{art}</span>
      <span className="way-go" aria-hidden>→</span>
    </Link>
  );
}

// ---- small drawings made from the same parts as the real pages
function MiniTower() {
  const rows = [["1", "VER", "#3671C6", "Leader", "H"], ["2", "LEC", "#E8002D", "+0.6", "H"], ["3", "PER", "#3671C6", "+1.4", "M"]] as const;
  return (
    <div style={{ width: 200 }}>
      {rows.map(([p, c, col, g, cmp]) => (
        <div key={c} style={{ display: "grid", gridTemplateColumns: "14px 4px 38px 1fr 22px", gap: 6, alignItems: "center", height: 25, borderTop: p === "1" ? 0 : "1px solid var(--line)" }}>
          <span className="dim num" style={{ fontSize: 14, textAlign: "right" }}>{p}</span><span style={{ height: 15, background: col }} />
          <span className="display" style={{ fontSize: 16 }}>{c}</span><span className="muted" style={{ fontSize: 13.5, textAlign: "right" }}>{g}</span><Tyre c={cmp} />
        </div>
      ))}
    </div>
  );
}
function MiniBoard() {
  return (
    <div className="board" style={{ padding: "10px 14px", display: "grid", gap: 2, width: 150 }}>
      <span className="plate" style={{ fontSize: 22 }}>P4 <span style={{ color: "#7d838d" }}>+1.2</span></span>
      <span className="plate y" style={{ fontSize: 34 }}>BOX</span>
    </div>
  );
}
function MiniBars() {
  const rows = [["Rule", 0.134], ["Trees", 0.304], ["BOX-1", 0.313]] as const;
  return (
    <div style={{ display: "grid", gap: 7, width: 200 }}>
      {rows.map(([n, v]) => (
        <div key={n} style={{ display: "grid", gridTemplateColumns: "52px 1fr", gap: 8, alignItems: "center" }}>
          <span className="display" style={{ fontSize: 15 }}>{n}</span>
          <span style={{ height: 10, background: "var(--s3)" }}><i style={{ display: "block", height: "100%", width: `${v * 300}%`, background: n === "Rule" ? "var(--dim)" : "var(--ai)" }} /></span>
        </div>
      ))}
    </div>
  );
}

const HOME_CSS = `
.show { position: relative; overflow: hidden; border-bottom: 1px solid var(--line); background: radial-gradient(120% 70% at 50% 0%, #15181d 0%, var(--bg) 60%); }
.show-num { position: absolute; left: 50%; top: 4%; transform: translateX(-50%); font-family: var(--display); font-stretch: var(--wide); font-weight: 800; font-size: clamp(220px, 36vw, 520px); line-height: .8; letter-spacing: -.04em; color: transparent; -webkit-text-stroke: 2px var(--c); opacity: .75; pointer-events: none; animation: showIn .8s var(--ease) both; white-space: nowrap; }
@keyframes showIn { from { opacity: 0; transform: translate(-50%, 16px); } to { opacity: .75; transform: translateX(-50%); } }
.show-stage { position: relative; z-index: 1; cursor: grab; }
.show-ui { position: absolute; inset: 0; z-index: 2; pointer-events: none; display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-rows: auto 1fr auto; padding-top: 56px; padding-bottom: 28px; }
.show-ui > * { pointer-events: auto; }
.show-copy { max-width: 420px; }
.show-copy .h2 { font-size: clamp(30px, 3.2vw, 46px); }
.show-copy p { margin: 0; font-size: 16.5px; line-height: 1.55; }
.show-id { grid-column: 2; grid-row: 1; display: flex; gap: 12px; align-items: center; align-self: start; animation: fadeIn .5s ease-out both; }
.show-id i { width: 5px; height: 44px; }
.show-id b { display: block; font-family: var(--display); font-stretch: var(--wide); font-weight: 800; font-size: 22px; text-transform: uppercase; line-height: 1.05; }
.show-id span { color: var(--muted); font-size: 14.5px; }
.show-id .link { margin-left: 16px; font-size: 15px; }
.show-teams { grid-column: 1 / -1; grid-row: 3; display: flex; gap: 4px; flex-wrap: wrap; justify-content: center; }
.show-teams button { display: inline-flex; align-items: center; gap: 7px; height: 32px; padding: 0 12px; border: 1px solid var(--line); background: rgba(10, 11, 13, .6); color: var(--muted); cursor: pointer; font-family: var(--display); font-stretch: var(--cond); font-weight: 700; font-size: 14px; letter-spacing: .06em; text-transform: uppercase; transition: color .15s, border-color .15s, background .15s; }
.show-teams button i { width: 3px; height: 14px; background: var(--c); }
.show-teams button:hover { color: var(--text); border-color: var(--line-3); }
.show-teams button.on { color: var(--bg); background: var(--text); border-color: var(--text); }
@media (max-width: 899px) {
  .show-ui { position: relative; grid-template-columns: 1fr; padding-top: 0; margin-top: -40px; }
  .show-id { grid-column: 1; grid-row: 2; margin: 14px 0 18px; }
  .show-teams { justify-content: flex-start; }
  .show-num { top: 4%; }
  .show-stage { height: 56vh !important; min-height: 340px; }
}
.hero-h { font-size: clamp(76px, 10.5vw, 168px); }
.hero-facts { margin-top: 34px; padding-top: 14px; border-top: 1px solid var(--line-2); color: var(--muted); font-size: 15.5px; max-width: 470px; }
.split-h { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 40px; align-items: end; }
.split-h .h2 { margin: 0; max-width: 14ch; }
.split-h .lead { display: block; }
.split-h .lead .info { margin-left: 6px; position: relative; top: -2px; }
.classif { margin-top: 30px; border-top: 3px solid var(--text); }
.classif table.t th { border-bottom-width: 1px; }
.pos-n { font-family: var(--display); font-stretch: var(--cond); font-weight: 800; font-size: 22px; }
.cl-name { font-family: var(--display); font-stretch: var(--cond); font-weight: 700; font-size: 20px; line-height: 1.15; }
.cl-note { color: var(--muted); font-size: 14.5px; max-width: 58ch; }
.cl-big { font-family: var(--display); font-stretch: var(--cond); font-weight: 700; font-size: 24px; }
.duo-in { display: grid; grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr); gap: 24px; align-items: center; border-top: 3px solid var(--text); padding-top: 28px; }
.duo-list { margin: 20px 0 0; padding: 0; list-style: none; display: grid; gap: 10px; font-size: 15.5px; color: var(--muted); line-height: 1.5; }
.duo-list li { padding-left: 16px; border-left: 3px solid var(--line-2); }
.duo-list b { color: var(--text); }
.duo-stage { cursor: grab; }
@media (max-width: 900px) { .duo-in { grid-template-columns: 1fr; } }
.ways { margin-top: 26px; border-top: 3px solid var(--text); }
.way { display: grid; grid-template-columns: 220px minmax(0, 1fr) 230px 40px; gap: 28px; align-items: center; padding: 22px 4px; border-bottom: 1px solid var(--line-2); transition: background .15s; }
.way:hover { background: var(--s1); }
.way-t { font-family: var(--display); font-stretch: var(--cond); font-weight: 800; font-size: 44px; line-height: 1; text-transform: uppercase; }
.way-b { color: var(--muted); font-size: 17px; max-width: 52ch; }
.way-art { display: flex; justify-content: center; }
.way-go { font-family: var(--display); font-stretch: var(--cond); font-size: 30px; font-weight: 700; transition: transform .2s var(--ease); }
.way:hover .way-go { transform: translateX(6px); }
.rlist { margin-top: 22px; border-top: 3px solid var(--text); }
.rrow { display: grid; grid-template-columns: 44px 44px minmax(0, 1fr) 80px 180px auto; gap: 16px; align-items: center; padding: 10px 4px; border-bottom: 1px solid var(--line); }
.rr-round { font-family: var(--display); font-stretch: var(--cond); font-weight: 700; font-size: 17px; }
.rr-name { font-family: var(--display); font-stretch: var(--cond); font-weight: 700; font-size: 22px; }
.rr-name:hover { color: var(--you); }
.rr-win { display: flex; align-items: center; gap: 6px; font-family: var(--display); font-stretch: var(--cond); font-weight: 700; font-size: 17px; }
.rr-win i { width: 4px; height: 18px; display: inline-block; }
.rr-tags { display: flex; gap: 6px; align-items: center; }
.rr-go { display: flex; gap: 6px; }
@media (max-width: 899px) {
  .hero-h { font-size: clamp(64px, 19vw, 110px); }
  .split-h { grid-template-columns: 1fr; gap: 14px; }
  .way { grid-template-columns: 1fr 30px; gap: 8px 16px; }
  .way-art { display: none; }
  .way-t { font-size: 34px; } .way-b { grid-column: 1; } .way-go { grid-row: 1; grid-column: 2; }
  .rrow { grid-template-columns: 34px minmax(0, 1fr) auto; }
  .rrow > svg, .rr-win, .rr-tags { display: none; }
}
`;
