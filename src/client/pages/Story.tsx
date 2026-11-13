import { useEffect, useMemo, useRef, useState } from "react";
import type { Compound, RacePack } from "../../shared/types";
import { COMPOUND_COLOR, COMPOUND_NAME, DRY } from "../../shared/types";
import { judgeModel, lapCost } from "../../shared/tyre";
import { realStrategy, simulate } from "../../shared/sim";
import { getJSON, Link, loadEval, loadPack, useAsync } from "../lib";
import { Info, Tyre } from "../components";
import { useReveal } from "./Home";

const SECTIONS = [
  ["problem", "The problem"], ["data", "Data"], ["tyres", "Tyre model"], ["strategists", "Three strategists"], ["eval", "Evaluation"],
  ["box1", "BOX-1"], ["mistakes", "What I got wrong"], ["agent", "The LLM engineer"], ["mcp", "MCP server"], ["realtime", "Multiplayer"], ["intro", "The intro"], ["next", "What's next"],
] as const;

export default function Story() {
  const ev = useAsync(loadEval, []);
  const stats = useAsync(() => getJSON<any>("/data/stats.json").catch(() => null), []);
  const vegas = useAsync(() => loadPack(9189), []);
  const root = useReveal();
  const [active, setActive] = useState<string>("problem");
  useEffect(() => {
    const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && setActive(e.target.id)), { rootMargin: "-30% 0px -60% 0px" });
    SECTIONS.forEach(([id]) => { const el = document.getElementById(id); if (el) io.observe(el); });
    if (location.hash) setTimeout(() => document.getElementById(location.hash.slice(1))?.scrollIntoView(), 300);
    return () => io.disconnect();
  }, [ev.data, stats.data]);
  const e = ev.data, s = stats.data;
  const h = e?.shadow?.hybrid, g = e?.shadow?.gbm, rule = e?.shadow?.["tyre-life"], eng = e?.shadow?.engine;
  const llm = (e?.llmVariants ?? [])[0];

  return (
    <div ref={root} className="story">
      <style>{STORY_CSS}</style>
      <header className="wrap story-head">
        <h1 className="h1" style={{ fontSize: "clamp(42px, 5.4vw, 84px)", maxWidth: 1200 }}>Building an AI race engineer, <span style={{ color: "var(--dim)" }}>and measuring it honestly</span></h1>
        <p className="lead" style={{ marginTop: 22, maxWidth: 720 }}>Pit Wall replays real Formula 1 races from timing data, lets an AI make the pit-stop calls, and lets you try to beat it. This is how it works, what I measured, and what I got wrong along the way.</p>
        <div className="meta">
          <div><span>Built by</span>Tejal Goyal, solo</div>
          <div><span>Stack</span>TypeScript, Python, Cloudflare Workers</div>
          <div><span>Data</span>{s ? `${s.races} races, ${s.carLaps.toLocaleString()} laps` : "—"}</div>
          <div><span>Cost to run</span>$0 (free tiers)</div>
        </div>
        <div className="grid tldr" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", marginTop: 36 }}>
          <Tl v={h ? `${(rule.event.f1 * 100).toFixed(0)} → ${(h.event.f1 * 100).toFixed(0)}` : "—"} l="event F1, tyre-age rule → AI, on a season it never saw" />
          <Tl v={g ? e.train.variants.gbm.test_auc_roc.toFixed(2) : "—"} l="ROC-AUC of the LightGBM pit model on 2026" />
          <Tl v={llm ? `${Math.round(llm.agreeGbm * 100)}%` : "—"} l="agreement between the LLM agent and the tree model" c="var(--purple)" />
          <Tl v="8" l="strategy tools, shared by the agent and the MCP server" c="var(--ai)" />
        </div>
      </header>

      <div className="wrap story-body">
        <nav className="toc" aria-label="Sections">
          {SECTIONS.map(([id, label]) => <a key={id} href={`#${id}`} className={active === id ? "on" : ""} onClick={(ev) => { ev.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }); }}>{label}</a>)}
        </nav>

        <main className="chapters">
          {/* ------------------------------------------------------------ problem */}
          <Chapter id="problem" n="01" title="When should a car pit?">
            <p>Tyres get slower every lap. A pit stop gives fresh, faster tyres but costs about 20 seconds in the pit lane. Stop too early and you're slow at the end; too late and the cars that stopped first come out ahead.<Info title="Undercut and overcut">Stopping before a rival and using the fresher tyres to jump ahead of them is an <b>undercut</b>. Staying out longer and hoping their new tyres are slow to warm up is an <b>overcut</b>.</Info> Safety cars make stops roughly half price, so the right answer changes from lap to lap.</p>
            <p>Below is every possible one-stop strategy for a car at Las Vegas 2023, scored against what the team actually did. The dip is a safety car: stopping under it is much cheaper.</p>
            {vegas.data ? <PitWindow pack={vegas.data} /> : <div className="spinner" />}
          </Chapter>

          {/* ------------------------------------------------------------ data */}
          <Chapter id="data" n="02" title="Rebuilding a race from timing data">
            <p>The source is <a href="https://openf1.org" target="_blank" rel="noreferrer">OpenF1</a>: lap times, tyre stints, pit-lane records, race-control messages, weather and car positions. A Python pipeline ingests 9 endpoints per race, politely rate-limited and resumable, then rebuilds each race from the <b>moment every car crossed the line</b>. Positions, gaps and intervals all come from that one source, so they always agree with each other.</p>
            {s && (
              <div className="grid facts" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
                <Fact v={s.races} l={`races, ${s.years[0]}–${s.years[s.years.length - 1]}`} />
                <Fact v={s.carLaps.toLocaleString()} l="car-laps" />
                <Fact v={s.stops.toLocaleString()} l="real pit stops" />
                <Fact v={s.redFlagChanges} l="red-flag tyre changes, kept apart" />
                <Fact v={`${s.avgPackKB} KB`} l="per race, served from the CDN" />
              </div>
            )}
            <p>The raw data is messy, and that shapes everything downstream. Some "stints" are one-lap artefacts. Tyre changes during a red flag are free and aren't strategy. Safety-car flags are sometimes never closed. The pipeline only counts a tyre change as a stop if a pit-lane record backs it, types each one (strategic, red-flag, penalty), and checks safety-car laps against the leader's actual pace.</p>
          </Chapter>

          {/* ------------------------------------------------------------ tyres */}
          <Chapter id="tyres" n="03" title="A tyre model that separates wear from fuel">
            <p>The naive approach, plotting lap time against tyre age, says tyres get <i>faster</i> with age, because the car burns 100 kg of fuel during the race. The fix is a two-way fixed-effects regression: each lap gets its own effect (fuel, track rubbering in, wind), each driver gets one, and tyre wear is estimated from cars on <b>different tyre ages on the same lap</b>.<Info title="Fixed effects, briefly">lap time = driver + lap + compound + a·age + b·age². The lap term soaks up everything that affects all cars at once. What's left is the tyre.</Info> Live, it's refitted every lap on the laps so far and shrunk toward last year's model of that circuit, so it never sees the future.</p>
            {vegas.data && <TyreCurves pack={vegas.data} />}
          </Chapter>

          {/* ------------------------------------------------------------ strategists */}
          <Chapter id="strategists" n="04" title="Three strategists, then a hybrid">
            <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 14 }}>
              <Card t="Rule of thumb" c="var(--dim)">Box when the tyres pass a typical age for the compound. The baseline everything has to beat.</Card>
              <Card t="Race simulator" c="var(--amber)">Searches every 0–2 stop plan with legal compounds, compares boxing now with the best later plan, then adds racing context: undercut, covering a rival, rejoining in traffic, weather.</Card>
              <Card t="Learned model" c="var(--ai)">LightGBM on 30 features, trained on 2023–24 and tuned on 2025. It predicts whether a team boxes this lap. The same feature code runs in Python training and in the browser.</Card>
            </div>
            <p style={{ marginTop: 22 }}>The product uses a <b>hybrid</b>. The learned model decides <i>when</i>, the simulator decides <i>which tyre</i>, a weather rule handles rain, and a legality guard makes sure a dry race never ends on one compound. The trees are exported to JSON and evaluated in TypeScript in under a millisecond, so the browser runs the AI for all 20 cars every lap.</p>
          </Chapter>

          {/* ------------------------------------------------------------ eval */}
          <Chapter id="eval" n="05" title="Evaluation on a season it never saw">
            <p>Everything is tested on the {e?.testYear ?? 2026} season, which is held out entirely: {e?.testRaces?.length ?? "—"} races and {h?.event?.stops ?? "—"} real pit stops. In <b>shadow mode</b>, each strategist calls box or stay on every lap of every car, before the team acts. A call counts if a real stop follows within two laps.<Info title="Why not accuracy?">Only 2.5% of laps have a stop, so "never pit" is 97.5% accurate and useless. Event precision, recall and F1 measure what matters: catching the stops without crying wolf.</Info></p>
            {e && <EvalBars e={e} />}
            <p>The learned model is the biggest jump. The hybrid barely moves F1, but it fixes the learned model's two failure modes: weather stops and illegal strategies. In <b>closed loop</b>, where each strategist runs a whole race and a hindsight model scores it, the hybrid lands within {e?.closedLoop?.hybrid ? Math.abs(e.closedLoop.hybrid.medianGain).toFixed(1) : "—"}s of the real teams at the median. That's what you'd hope for from something that learned to imitate them.</p>
            <Link to="/lab" className="btn ghost sm" style={{ marginTop: 8 }}>Full tables, calibration and error analysis <span className="arr">→</span></Link>
          </Chapter>

          {/* ------------------------------------------------------------ box-1 */}
          <Chapter id="box1" n="06" title="BOX-1: building our own decision model">
            <p>The plan was to compare against TypeSafe's Jev, a "decision-only" model that answers typed questions with calibrated probabilities instead of text. Jev is paid, so I built the same idea myself. <b>BOX-1</b> is a small two-headed network written in plain numpy: one head answers <i>box this lap?</i>, the other <i>which tyre would the team fit?</i> It has {e?.box1 ? e.box1.params.toLocaleString() : "2,814"} parameters, ships as 10 KB and runs in the browser in microseconds, so it costs no server time at all.</p>
            <p>It is temperature-scaled on 2025, so its probabilities are honest (calibration error {e?.box1 ? (e.box1.test_ece * 100).toFixed(1) : "0.4"}% on 2026). As a timer it ties the trees on event F1 even though it ranks laps worse (ROC-AUC {e?.box1?.test_auc_roc?.toFixed(2) ?? "0.76"} vs {e?.train?.variants?.gbm?.test_auc_roc?.toFixed(2) ?? "0.81"}). Its real win is tyres: it picks the compound the team fitted {e?.shadow?.["box-1"] ? Math.round(e.shadow["box-1"].event.compoundAcc * 100) : 55}% of the time, against {e?.shadow?.hybrid ? Math.round(e.shadow.hybrid.event.compoundAcc * 100) : 35}% for the simulator.</p>
            <p>The twist: the closed-loop judge likes BOX-1's tyres <i>less</i>. The judge and the simulator share the same lap-time model, so the judge prefers the simulator's choices, while teams choose tyres for reasons neither can see, like which sets they have left. Matching the experts and pleasing the model pull in different directions, and the site shows both numbers.</p>
            <Link to="/lab#box1" className="btn ghost sm" style={{ marginTop: 8 }}>The contract, calibration and full comparison <span className="arr">→</span></Link>
          </Chapter>

          {/* ------------------------------------------------------------ mistakes */}
          <Chapter id="mistakes" n="07" title="What I got wrong first">
            <div className="mist">
              <Mistake n="+40s" t="My first backtest said the AI beat F1 teams by 40 seconds a race.">It was the labels. Red-flag tyre changes and one-lap stint artefacts were being counted as pit stops, so the "real" strategies looked terrible. Typed pit markers and stints backed by pit records brought it to +0.1s. <b>Lesson: when a result looks too good, audit the data before the model.</b></Mistake>
              <Mistake n="0/16" t="The learned model missed every weather stop in the test season.">Rain is rare in training data, so the trees never learned it. I added the simulator's weather crossover to the hybrid. That fix was informed by the test set, so I report it as such, and the pure-model numbers stay blind.</Mistake>
              <Mistake n="+9s" t="The simulator 'beat' the teams by 9 seconds in closed loop.">The scoring model ignores traffic, the same blind spot the simulator has, so it rewards strategies that would have been stuck behind slower cars. I show that number with a warning, not as a headline.</Mistake>
              <Mistake n="10,000×" t="The LLM looked clever, but wasn't better.">On the same decisions, the 70B agent matched the tree model's F1 at about 10,000× the latency. So the trees make the lap-by-lap calls and the LLM does what it's good at: explaining, and answering questions.</Mistake>
            </div>
          </Chapter>

          {/* ------------------------------------------------------------ agent */}
          <Chapter id="agent" n="08" title="The LLM engineer: an agent with tools">
            <p>The engineer is a tool-calling agent. It gets a short briefing (timing, simulator, pit model), can call up to 8 tools for more, and must answer as structured JSON: the call, the tyre, its confidence, a radio line and its reasoning. Every tool is <b>clamped to the current lap</b>, so it can't peek at the future, and the strategy history is set by the server, never by the model.</p>
            <AgentDiagram />
            <p>Models are routed across free providers (Groq, Gemini, Mistral, OpenRouter when keys are set, and Cloudflare Workers AI, which is always on), each behind a circuit breaker. If they all fail, the simulator and the tree model answer with a templated radio call. On the Watch page you can ask it anything about the race and watch each tool call stream in.</p>
            <Traces />
          </Chapter>

          {/* ------------------------------------------------------------ mcp */}
          <Chapter id="mcp" n="09" title="An MCP server, so other agents can use it">
            <p>The <b>Model Context Protocol</b> is an open standard that lets AI assistants like Claude, ChatGPT or Cursor call tools hosted somewhere else. Pit Wall exposes the same 8 strategy tools at <code className="inline">/mcp</code>. Connect it, and you can ask your own assistant <i>"what would the simulator do for Norris on lap 20 at Silverstone?"</i>. It calls the tools and answers from the real data.</p>
            <McpBox />
          </Chapter>

          {/* ------------------------------------------------------------ realtime */}
          <Chapter id="realtime" n="10" title="Real-time multiplayer on Durable Objects">
            <p>Each multiplayer room is a Cloudflare Durable Object: one small stateful server per room, close to its players. It owns the race clock, validates every pit call (no calls after pit entry, no two stops in a row), broadcasts them over WebSockets, and at the flag scores everyone with the same simulator the browser uses, then writes results to D1. Clients only sync a start time and the calls; every browser renders the same instant from the same number.</p>
            <RoomDiagram />
          </Chapter>

          {/* ------------------------------------------------------------ intro */}
          <Chapter id="intro" n="11" title="The intro you saw">
            <p>The opening shot is a real moment: lap 37 at Las Vegas 2023, Verstappen passing Leclerc for the lead. The circuit is built from the OpenF1 GPS trace of the race. The WebGL canvas is transparent with no ground or sky, so the track is drawn straight onto the page and the cars cast their shadows on it. The car is modelled in Blender by a script (lofted cross-sections, real aerofoil wings, ambient occlusion baked into the vertices), shipped as one 700 KB file, and painted in the browser by a shader, so one model wears every team's livery. Their tyres show the compound they were really on.</p>
            <p>The camera move is one interpolation in polar coordinates, with the distance on a log scale so the zoom feels even. The track's shader morphs from asphalt with kerbs into a printed map line as the camera climbs, and the two real cars shrink into map icons. From there every dot is where the timing data puts it.</p>
            <Link to="/" className="btn ghost sm">Watch it again <span className="arr">→</span></Link>
          </Chapter>

          {/* ------------------------------------------------------------ next */}
          <Chapter id="next" n="12" title="What's next">
            <ul className="nextlist">
              <li><b>Traffic in the judge.</b> Model where a car rejoins and how long it's stuck, so closed-loop scores stop flattering aggressive strategies.</li>
              <li><b>Confidence intervals.</b> Bootstrap over races, so differences between strategists come with error bars.</li>
              <li><b>Live races.</b> OpenF1 streams during race weekends, and the whole stack already runs on a lap-by-lap clock.</li>
              <li><b>A larger LLM eval.</b> More decision points across more providers once free keys are added, plus a judge for the radio's reasoning quality.</li>
            </ul>
          </Chapter>
        </main>
      </div>
    </div>
  );
}

function Chapter({ id, n, title, children }: { id: string; n: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="chapter reveal">
      <div className="ch-n mono">{n}</div>
      <h2 className="h2" style={{ fontSize: "clamp(26px, 3.2vw, 40px)" }}>{title}</h2>
      <div className="prose">{children}</div>
    </section>
  );
}
const Tl = ({ v, l, c }: { v: string; l: string; c?: string }) => <div className="panel"><div className="kpi"><div className="v" style={{ color: c, fontSize: 40 }}>{v}</div><div className="l">{l}</div></div></div>;
const Fact = ({ v, l }: { v: React.ReactNode; l: string }) => <div className="fact"><div className="num" style={{ fontSize: 28 }}>{v}</div><div className="dim" style={{ fontSize: 13.5, marginTop: 4, lineHeight: 1.4 }}>{l}</div></div>;
const Card = ({ t, c, children }: { t: string; c: string; children: React.ReactNode }) => <div className="panel" style={{ padding: 20 }}><div className="h3" style={{ color: c, fontSize: 18 }}>{t}</div><div className="muted" style={{ fontSize: 15, lineHeight: 1.6 }}>{children}</div></div>;
const Mistake = ({ n, t, children }: { n: string; t: string; children: React.ReactNode }) => (
  <div className="panel mistake"><div className="num mk-n">{n}</div><div><div style={{ fontWeight: 650, fontSize: 17, color: "var(--text)", lineHeight: 1.35 }}>{t}</div><div className="muted" style={{ fontSize: 15, lineHeight: 1.65, marginTop: 8 }}>{children}</div></div></div>
);

// ---------------------------------------------------------------- interactive: pit window
function PitWindow({ pack }: { pack: RacePack }) {
  const options = useMemo(() => pack.cars.filter((c) => c.result.pos && c.result.pos <= 6).sort((a, b) => (a.result.pos ?? 9) - (b.result.pos ?? 9)), [pack]);
  const [code, setCode] = useState("LEC");
  const ci = pack.cars.findIndex((c) => c.code === code);
  const data = useMemo(() => {
    const car = pack.cars[ci];
    const start = (car.cmp.find((c) => c && DRY.includes(c as Compound)) ?? "M") as Compound;
    const second: Compound = start === "H" ? "M" : "H";
    const pts: { lap: number; d: number; pos: number }[] = [];
    for (let L = 3; L <= pack.laps - 3; L++) {
      const r = simulate(pack, ci, { stops: [{ lap: L, cmp: second }] });
      if (r.legal) pts.push({ lap: L, d: r.delta, pos: r.finishPos });
    }
    const real = realStrategy(pack, ci).stops;
    const best = pts.reduce((a, b) => (b.d < a.d ? b : a), pts[0]);
    return { pts, real, best, start, second };
  }, [pack, ci]);
  const [hover, setHover] = useState<number | null>(null);
  const W = 720, H = 240, P = { l: 44, r: 16, t: 16, b: 30 };
  const ds = data.pts.map((p) => p.d);
  const lo = Math.min(-5, ...ds), hi = Math.max(5, ...ds);
  const x = (l: number) => P.l + ((l - 1) / (pack.laps - 1)) * (W - P.l - P.r);
  const y = (d: number) => P.t + ((hi - d) / (hi - lo)) * (H - P.t - P.b);
  const path = data.pts.map((p, i) => `${i ? "L" : "M"}${x(p.lap).toFixed(1)},${y(p.d).toFixed(1)}`).join("");
  const hp = hover != null ? data.pts.find((p) => p.lap === hover) : null;
  const ref = useRef<SVGSVGElement>(null);
  return (
    <figure className="panel fig">
      <div className="fig-h">
        <div>
          <div style={{ fontWeight: 600 }}>Every one-stop strategy, scored</div>
          <div className="dim" style={{ fontSize: 13.5 }}>Start on {COMPOUND_NAME[data.start]}s, stop once for {COMPOUND_NAME[data.second]}s. Below zero beats the real team.</div>
        </div>
        <div className="seg">{options.map((c) => <button key={c.code} className={c.code === code ? "on" : ""} onClick={() => setCode(c.code)}>{c.code}</button>)}</div>
      </div>
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", display: "block", touchAction: "none" }}
        onPointerMove={(ev) => { const r = ref.current!.getBoundingClientRect(); const l = Math.round(((ev.clientX - r.left) / r.width * W - P.l) / (W - P.l - P.r) * (pack.laps - 1) + 1); setHover(Math.max(3, Math.min(pack.laps - 3, l))); }}
        onPointerLeave={() => setHover(null)} role="img" aria-label="Race time versus stop lap">
        {pack.status.split("").map((s, i) => s !== "G" && <rect key={i} x={x(i + 1) - 3} width={(W - P.l - P.r) / (pack.laps - 1)} y={P.t} height={H - P.t - P.b} fill="var(--amber)" opacity={s === "V" ? 0.07 : 0.12} />)}
        {[lo, 0, hi].map((v) => <g key={v}><line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} stroke={v === 0 ? "var(--line-2)" : "var(--line)"} strokeDasharray={v === 0 ? "4 4" : undefined} /><text x={P.l - 8} y={y(v) + 4} textAnchor="end" fontSize={11} fill="var(--dim)" fontFamily="Saira">{v > 0 ? "+" : ""}{v.toFixed(0)}s</text></g>)}
        {[10, 20, 30, 40, 50, 60, 70].filter((l) => l < pack.laps).map((l) => <text key={l} x={x(l)} y={H - 8} textAnchor="middle" fontSize={11} fill="var(--dim)" fontFamily="Saira">L{l}</text>)}
        <path d={path} fill="none" stroke="var(--ai)" strokeWidth={2.2} strokeLinejoin="round" />
        {data.real.map((s) => <g key={s.lap}><line x1={x(s.lap)} x2={x(s.lap)} y1={P.t} y2={H - P.b} stroke="var(--real)" strokeWidth={1.5} /><text x={x(s.lap) + 5} y={P.t + 12} fontSize={11.5} fill="var(--real)" fontFamily="Saira">real stop · L{s.lap}</text></g>)}
        {data.best && <g><circle cx={x(data.best.lap)} cy={y(data.best.d)} r={5} fill="var(--ai)" /><text x={x(data.best.lap)} y={y(data.best.d) + 20} textAnchor="middle" fontSize={11.5} fill="var(--ai)" fontFamily="Saira">best · L{data.best.lap}</text></g>}
        {hp && <g><line x1={x(hp.lap)} x2={x(hp.lap)} y1={P.t} y2={H - P.b} stroke="var(--muted)" strokeDasharray="2 3" /><circle cx={x(hp.lap)} cy={y(hp.d)} r={4} fill="var(--text)" /></g>}
      </svg>
      <figcaption className="dim">
        {hp ? <>Stop on lap <b className="muted">{hp.lap}</b>: {hp.d >= 0 ? "+" : ""}{hp.d.toFixed(1)}s vs the real race, finishing about <b className="muted">P{hp.pos}</b>.</>
          : <>Hover the chart. Scored by the hindsight tyre model of this race; amber bands are safety-car laps. Traffic isn't modelled.</>}
      </figcaption>
    </figure>
  );
}

// ---------------------------------------------------------------- tyre curves
function TyreCurves({ pack }: { pack: RacePack }) {
  const m = useMemo(() => judgeModel(pack), [pack]);
  const used = useMemo(() => DRY.filter((c) => pack.cars.some((car) => car.cmp.includes(c))), [pack]);
  const W = 720, H = 220, P = { l: 44, r: 16, t: 14, b: 28 }, A = 30;
  const base = Math.min(...used.map((c) => lapCost(m, c, 0)));
  const val = (c: Compound, a: number) => lapCost(m, c, a) - base;
  const hi = Math.max(1.5, ...used.map((c) => val(c, A)));
  const x = (a: number) => P.l + (a / A) * (W - P.l - P.r);
  const y = (v: number) => P.t + (1 - v / hi) * (H - P.t - P.b);
  return (
    <figure className="panel fig">
      <div className="fig-h">
        <div>
          <div style={{ fontWeight: 600 }}>Time lost to tyre wear, Las Vegas 2023</div>
          <div className="dim" style={{ fontSize: 13.5 }}>Seconds per lap slower than the fastest new tyre, by tyre age.</div>
        </div>
        <div style={{ display: "flex", gap: 12 }}>{used.map((c) => <span key={c} className="legend"><Tyre c={c} />{COMPOUND_NAME[c]}</span>)}</div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", display: "block" }} role="img" aria-label="Tyre degradation curves">
        {[0, hi / 2, hi].map((v) => <g key={v}><line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} stroke="var(--line)" /><text x={P.l - 8} y={y(v) + 4} textAnchor="end" fontSize={11} fill="var(--dim)" fontFamily="Saira">+{v.toFixed(1)}s</text></g>)}
        {[0, 10, 20, 30].map((a) => <text key={a} x={x(a)} y={H - 8} textAnchor="middle" fontSize={11} fill="var(--dim)" fontFamily="Saira">{a} laps</text>)}
        {used.map((c) => <path key={c} d={Array.from({ length: A + 1 }, (_, a) => `${a ? "L" : "M"}${x(a).toFixed(1)},${y(val(c, a)).toFixed(1)}`).join("")} fill="none" stroke={COMPOUND_COLOR[c]} strokeWidth={2.4} />)}
      </svg>
      <figcaption className="dim">Fitted on every car's clean laps of this race (the "hindsight" model the game is scored with). The live model the AI uses is refitted each lap on laps so far.</figcaption>
    </figure>
  );
}

// ---------------------------------------------------------------- eval bars
function EvalBars({ e }: { e: any }) {
  const rows = [
    ["tyre-life", "Tyre-age rule", "var(--dim)"], ["engine", "Race simulator", "var(--amber)"], ["gbm-pure", "Learned model, no simulator features", "#8ea0e6"],
    ["gbm", "Learned model", "var(--ai)"], ["hybrid", "Hybrid (used in the product)", "var(--ai)"],
  ].filter(([k]) => e.shadow[k]);
  const max = Math.max(...rows.map(([k]) => e.shadow[k].event.f1)) * 1.15;
  return (
    <figure className="panel fig">
      <div className="fig-h"><div><div style={{ fontWeight: 600 }}>Event F1 on {e.testYear}</div><div className="dim" style={{ fontSize: 13.5 }}>Higher is better. Precision and recall in the tooltip.</div></div></div>
      <div style={{ display: "grid", gap: 12, padding: "6px 4px 4px" }}>
        {rows.map(([k, label, c]) => {
          const s = e.shadow[k].event;
          return (
            <div key={k} className="ebar" title={`precision ${(s.precision * 100).toFixed(0)}% · recall ${(s.recall * 100).toFixed(0)}%`}>
              <span style={{ fontSize: 14, color: k === "hybrid" ? "var(--text)" : "var(--muted)", fontWeight: k === "hybrid" ? 600 : 400 }}>{label}</span>
              <span className="eb-track"><i style={{ width: `${(s.f1 / max) * 100}%`, background: c }} /></span>
              <span className="mono" style={{ fontSize: 13.5, textAlign: "right" }}>{s.f1.toFixed(3)}</span>
            </div>
          );
        })}
      </div>
      <figcaption className="dim">{e.shadow.hybrid?.event?.stops} real stops. Calls count as hits within two laps before the stop. Teams aren't ground truth, so this measures agreement with professionals.</figcaption>
    </figure>
  );
}

// ---------------------------------------------------------------- diagrams
function AgentDiagram() {
  const box = (x: number, y: number, w: number, h: number, t: string, s: string, c = "var(--line-2)") => (
    <g><rect x={x} y={y} width={w} height={h} rx={2} fill="var(--s1)" stroke={c} /><text x={x + 14} y={y + 24} fontSize={14} fontWeight={600} fill="var(--text)" fontFamily="Saira">{t}</text>{s.split("\n").map((l, i) => <text key={i} x={x + 14} y={y + 44 + i * 16} fontSize={12} fill="var(--dim)" fontFamily="Saira">{l}</text>)}</g>
  );
  const arr = (d: string) => <path d={d} fill="none" stroke="var(--dim)" strokeWidth={1.3} markerEnd="url(#sa)" />;
  return (
    <figure className="panel fig" style={{ overflowX: "auto" }}>
      <svg viewBox="0 0 760 250" style={{ width: "100%", minWidth: 620, display: "block" }} role="img" aria-label="Agent loop">
        <defs><marker id="sa" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="var(--dim)" /></marker></defs>
        {box(10, 20, 170, 74, "Briefing", "timing tower\nsimulator · pit model")}
        {box(230, 20, 190, 74, "LLM (free pool)", "Groq · Gemini · Mistral\n→ Workers AI fallback", "rgba(182,145,255,.5)")}
        {box(470, 20, 280, 74, "Tools, clamped to this lap", "race state · tyre model · simulator\npit model · projections · race control", "var(--ai)")}
        {box(230, 150, 190, 74, "Structured answer", "{ call, tyre, confidence,\n  radio, reasoning }")}
        {box(470, 150, 280, 74, "Trace + cache", "every step streamed to the UI\ncached and logged in D1")}
        {box(10, 150, 170, 74, "No model left?", "simulator + trees answer\nwith a templated radio", "rgba(242,193,78,.4)")}
        {arr("M180,57 L228,57")}{arr("M420,47 L468,47")}{arr("M468,70 L422,70")}{arr("M325,94 L325,148")}{arr("M420,187 L468,187")}{arr("M228,187 L182,187")}
        <text x={444} y={40} fontSize={11} fill="var(--dim)" fontFamily="Saira" textAnchor="middle">≤4 rounds</text>
      </svg>
    </figure>
  );
}

function RoomDiagram() {
  return (
    <figure className="panel fig" style={{ overflowX: "auto" }}>
      <svg viewBox="0 0 760 200" style={{ width: "100%", minWidth: 600, display: "block" }} role="img" aria-label="Multiplayer architecture">
        <defs><marker id="sb" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="var(--dim)" /></marker></defs>
        {[0, 1, 2].map((i) => <g key={i}><rect x={10} y={14 + i * 60} width={150} height={46} rx={2} fill="var(--s1)" stroke="var(--you)" /><text x={24} y={42 + i * 60} fontSize={13.5} fill="var(--text)" fontFamily="Saira">Player {i + 1} · browser</text></g>)}
        <rect x={270} y={34} width={240} height={130} rx={2} fill="var(--s1)" stroke="var(--ai)" />
        <text x={288} y={62} fontSize={14.5} fontWeight={600} fill="var(--text)" fontFamily="Saira">RaceRoom · Durable Object</text>
        {["authoritative start time", "validates every pit call", "broadcasts calls", "alarm at the flag: scores all"].map((t, i) => <text key={t} x={288} y={86 + i * 19} fontSize={12.5} fill="var(--dim)" fontFamily="Saira">{t}</text>)}
        <rect x={610} y={64} width={140} height={70} rx={2} fill="var(--s1)" stroke="var(--line-2)" />
        <text x={626} y={92} fontSize={14} fontWeight={600} fill="var(--text)" fontFamily="Saira">D1</text>
        <text x={626} y={112} fontSize={12} fill="var(--dim)" fontFamily="Saira">results · leaderboard</text>
        {[0, 1, 2].map((i) => <path key={i} d={`M160,${37 + i * 60} C215,${37 + i * 60} 215,99 268,99`} fill="none" stroke="var(--dim)" strokeWidth={1.2} markerEnd="url(#sb)" />)}
        <text x={190} y={12} fontSize={11.5} fill="var(--dim)" fontFamily="Saira">WebSocket</text>
        <path d="M510,99 L608,99" fill="none" stroke="var(--dim)" strokeWidth={1.2} markerEnd="url(#sb)" />
      </svg>
    </figure>
  );
}

// ---------------------------------------------------------------- live traces
function Traces() {
  const tr = useAsync(() => fetch("/api/traces").then((r) => r.json()).catch(() => null), []);
  const d = tr.data;
  if (!d) return null;
  const rows = [...(d.asks ?? []).map((a: any) => ({ ...a, kind: "ask" })), ...(d.recent ?? []).map((a: any) => ({ ...a, kind: "call" }))]
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 8);
  return (
    <figure className="panel fig">
      <div className="fig-h"><div><div style={{ fontWeight: 600 }}>Live: the agent's most recent work</div><div className="dim" style={{ fontSize: 13.5 }}>From the production log. Cached answers aren't re-logged.</div></div></div>
      {rows.length === 0 ? <div className="dim" style={{ padding: 8, fontSize: 14 }}>Nothing logged yet.</div> : (
        <div className="scroll"><table className="t"><thead><tr><th>When (UTC)</th><th>What</th><th>Model</th><th className="n">Time</th></tr></thead><tbody>
          {rows.map((r: any, i: number) => (
            <tr key={i}>
              <td className="mono dim" style={{ fontSize: 12.5, whiteSpace: "nowrap" }}>{String(r.created_at).slice(5, 16)}</td>
              <td style={{ fontSize: 13.5 }}>{r.kind === "ask" ? <>Question about {r.driver}, lap {r.lap}: <span style={{ fontSize: 15, fontWeight: 600 }}>“{String(r.question).slice(0, 70)}”</span></> : <>Pit call for {r.driver}, lap {r.lap}: <b>{r.call}</b>{r.compound ? ` ${r.compound}` : ""}</>}</td>
              <td className="dim" style={{ fontSize: 12.5 }}>{r.source === "llm" ? String(r.model ?? "").replace("@cf/", "").replace(/^meta\//, "") : "fallback"}</td>
              <td className="n">{(r.ms / 1000).toFixed(1)}s</td>
            </tr>
          ))}
        </tbody></table></div>
      )}
    </figure>
  );
}

function McpBox() {
  const url = `${location.origin}/mcp`;
  const cmd = `claude mcp add --transport http pitwall ${url}`;
  const [copied, setCopied] = useState(false);
  return (
    <figure className="panel fig">
      <div className="fig-h"><div><div style={{ fontWeight: 600 }}>Add it to Claude Code</div><div className="dim" style={{ fontSize: 13.5 }}>Any MCP client that speaks streamable HTTP works the same way.</div></div>
        <button className="btn ghost sm" onClick={() => { navigator.clipboard?.writeText(cmd); setCopied(true); }}>{copied ? "Copied" : "Copy"}</button></div>
      <pre className="code">{cmd}</pre>
      <div className="dim" style={{ fontSize: 13.5, margin: "14px 0 8px" }}>Or call a tool directly:</div>
      <pre className="code">{`curl -s ${url} -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"run_strategy_engine","arguments":{"race_id":9189,"lap":30,"driver":"LEC"}}}'`}</pre>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 14 }}>
        {["list_races", "get_race_state", "get_tyre_model", "run_strategy_engine", "pit_model_probability", "project_strategy", "box1_decide", "race_control", "evaluate_strategy_hindsight"].map((t) => <code key={t} className="inline">{t}</code>)}
      </div>
    </figure>
  );
}

const STORY_CSS = `
.story-head { padding-top: 72px; padding-bottom: 56px; }
.meta { display: flex; flex-wrap: wrap; gap: 14px 40px; margin-top: 34px; padding-top: 16px; border-top: 3px solid var(--text); font-size: 16px; }
.meta span { display: block; color: var(--dim); font-size: 14px; margin-bottom: 2px; }
.tldr > * { background: transparent !important; border: 0 !important; border-top: 1.5px solid var(--text) !important; border-radius: 0 !important; }
.story-body { display: grid; grid-template-columns: 200px minmax(0, 1fr); gap: 56px; align-items: start; }
.toc { position: sticky; top: 96px; display: grid; gap: 2px; border-left: 1px solid var(--line); }
.toc a { font-size: 15px; color: var(--dim); padding: 6px 0 6px 16px; margin-left: -1px; border-left: 2px solid transparent; transition: color .2s, border-color .2s; }
.toc a:hover { color: var(--muted); }
.toc a.on { color: var(--text); border-left-color: var(--text); font-weight: 600; }
.chapters { display: grid; grid-template-columns: minmax(0, 1fr); gap: 96px; max-width: 820px; padding-bottom: 40px; min-width: 0; }
.chapter, .fig { min-width: 0; }
.chapter { scroll-margin-top: 90px; }
.ch-n { color: var(--you); font-family: var(--display); font-stretch: var(--cond); font-weight: 800; font-size: 22px; margin-bottom: 6px; }
.chapter .prose { max-width: none; }
.chapter .prose a { color: var(--text); text-decoration: underline; text-decoration-color: var(--line-2); text-underline-offset: 3px; }
.chapter .prose .info { margin-left: 6px; position: relative; top: -1px; }
.fig { margin: 22px 0; padding: 18px 20px; }
.fig-h { display: flex; justify-content: space-between; gap: 14px; align-items: flex-start; margin-bottom: 14px; flex-wrap: wrap; color: var(--text); }
.fig figcaption { font-size: 14.5px; margin-top: 10px; line-height: 1.55; }
.facts { margin: 22px 0; gap: 12px; }
.fact { padding: 14px 0; border-top: 1.5px solid var(--text); color: var(--text); }
.ebar { display: grid; grid-template-columns: minmax(150px, 280px) 1fr 56px; gap: 14px; align-items: center; }
.eb-track { height: 10px; background: var(--s3); overflow: hidden; }
.eb-track i { display: block; height: 100%; }
.mist { display: grid; gap: 14px; }
.mistake { display: grid; grid-template-columns: 110px minmax(0, 1fr); gap: 20px; padding: 22px; align-items: start; }
.mk-n { font-size: 30px; color: var(--you); line-height: 1; }
.nextlist { margin: 0; padding-left: 20px; display: grid; gap: 12px; }
@media (max-width: 960px) { .story-body { grid-template-columns: 1fr; } .toc { display: none; } .mistake { grid-template-columns: 1fr; gap: 8px; } .ebar { grid-template-columns: 1fr 56px; } .ebar .eb-track { grid-column: 1 / -1; grid-row: 2; } }
`;
