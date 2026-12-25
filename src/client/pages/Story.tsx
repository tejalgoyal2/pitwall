import { useEffect, useState } from "react";
import { getJSON, Link, loadEval, loadPack, useAsync } from "../lib";
import { Info, useRoom } from "../components";
import { Bars, Fig, PitWindow, Scores, TyreCurves } from "../charts";
import { Listening, Network } from "../network";

const TOC = [["pit", "Why it's hard"], ["data", "The data"], ["box1", "BOX-1"], ["test", "The test"], ["wrong", "What I got wrong"], ["engineer", "The engineer"], ["rooms", "Friend rooms"], ["cars", "The cars"], ["next", "Next"]] as const;

export default function Story() {
  useRoom("#121314");
  const e = useAsync(loadEval, []).data, s = useAsync(() => getJSON<any>("/data/stats.json").catch(() => null), []).data, vegas = useAsync(() => loadPack(9189), []).data, [on, setOn] = useState("pit");
  useEffect(() => {
    const io = new IntersectionObserver((es) => es.forEach((x) => x.isIntersecting && setOn(x.target.id)), { rootMargin: "-25% 0px -65% 0px" });
    TOC.forEach(([id]) => { const el = document.getElementById(id); if (el) io.observe(el); });
    if (location.hash) setTimeout(() => document.getElementById(location.hash.slice(1))?.scrollIntoView(), 400);
    return () => io.disconnect();
  }, []);
  const b = e?.shadow?.["box-2"], v1 = e?.shadow?.["box-1"], rule = e?.shadow?.["tyre-life"], tr = e?.shadow?.["trees-v2"], llm = e?.llmVariants?.[0], f = (x: any) => Math.round(x.event.f1 * 100);
  return (
    <div className="story">
      <style>{CSS}</style>
      <header className="room st-hero" data-room style={{ ["--room" as any]: "#121314", ["--on" as any]: "#fff" }}>
        <div className="wrap">
          <h1 className="h1">Inside a <span className="nowrap">split-second</span> decision</h1>
          <p className="lead">This is BOX-1 working out one real call. Everything it knows about the car goes in on the left. Out on the right comes the chance of a stop on each of the next 12 laps. Move through the race and watch it change its mind.</p>
          <Network />
        </div>
      </header>
      <div className="wrap st-body">
        <nav className="st-toc" aria-label="On this page">{TOC.map(([id, l]) => <a key={id} href={`#${id}`} className={on === id ? "on" : ""} aria-current={on === id || undefined} onClick={(ev) => { ev.preventDefault(); history.replaceState(null, "", `#${id}`); document.getElementById(id)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }}>{l}</a>)}</nav>
        <div className="st-main">
          <Part id="pit" title="The right lap can be worth ten seconds">
            <p>Tyres get slower every lap. New ones cost about 20 seconds in the pit lane. Stop too early and you're slow at the end; too late, and the cars that stopped first come out ahead. Then a safety car appears, a stop suddenly costs half as much, and you have a few seconds to decide.</p>
            {vegas && <PitWindow pack={vegas} codes={["LEC", "VER", "PER"]} />}
          </Part>

          <Part id="data" title="Rebuilding real races">
            <p>Everything starts from <a href="https://openf1.org" target="_blank" rel="noreferrer">OpenF1</a>, a public feed of Formula 1 timing. A Python pipeline turns {s ? <><b>{s.races} races</b>, <b>{s.carLaps.toLocaleString()} laps</b> and <b>{s.stops.toLocaleString()} pit stops</b></> : "every race since 2023"} into one compact file per race, built from the moment each car crossed the line. Positions and gaps all come from that single source, so they can't disagree.</p>
            <p>Tyre wear is the hard part. Plot lap time against tyre age and tyres seem to get <i>faster</i>, because the car is burning off fuel at the same time. So the model only compares cars on the same lap: same fuel, same track, different tyres. What's left is the wear.<Info title="For the statisticians">A two-way fixed-effects regression with driver and lap effects, a quadratic in tyre age for each compound, and shrinkage towards last year's fit for the same circuit. It refits in a few milliseconds, every lap.</Info></p>
            {vegas && <TyreCurves pack={vegas} />}
          </Part>

          <Part id="box1" title="A model that only decides">
            <p>The idea came from Jev, a model by TypeSafe that answers fixed questions with probabilities instead of writing text. Jev is a paid product, so I built my own for this one job. BOX-1 is three small neural networks with <b>{(17542).toLocaleString()} numbers</b> between them, about 46 KB to download, written and trained from scratch on three seasons of racing. It runs in your browser and answers for the whole grid in about a thousandth of a second.</p>
            <ul className="st-nets">
              <li><b>When?</b> The chance that each car stops on each of the next 12 laps. That's the network at the top of this page.</li>
              <li><b>Which tyre?</b> What it would fit, given what everyone else is doing.</li>
              <li><b>Who finishes where?</b> Each car's chance to win and to reach the podium.</li>
            </ul>
            <p>Two plain rules sit around it. If enough of the field has the right tyres for the weather and you don't, it sends you in. And nobody finishes a dry race on one type of tyre, because that's a disqualification.</p>
            <h3 className="h3 st-sub">It listens to the whole grid</h3>
            <p>A stop only makes sense against everyone else's. So for the tyre and the finish, BOX-1 looks at every other car and decides whose situation matters, the same idea that language models use to weigh words in a sentence. It's called attention, and you can watch it work.</p>
            <p>I tried attention on the question of <i>when</i> to stop as well, and it lost. Plain counts, such as how many rivals have stopped and where a stop would drop you, beat letting the network work them out. So the first network doesn't use it.</p>
            <Listening />
            <h3 className="h3 st-sub">It can say why</h3>
            <p>For every call, each reason is swapped for what's normal, in all 512 combinations, to see how far the answer moves. The effects add up exactly to the answer, and a test checks that they do. To find out which rival mattered, it's simpler still: take that car off the track and ask again. Both run live on every <Link to="/watch/11377?driver=RUS&lap=30">race replay</Link>.</p>
            <pre className="code">{`POST /api/decide
{ "state": { "race_id": 11377, "lap": 30, "driver": "RUS" },
  "questions": { "pit_call": {}, "compound": {} } }`}</pre>
            <p>Anything can ask it, including other AIs. The same tools are published as an <a href="#mcp">MCP server</a>.</p>
          </Part>

          <Part id="test" title="Tested on a season it never saw">
            <p>BOX-1 was tested on the whole {e?.testYear ?? 2026} season{e && <>: {e.testRaces.length} races and {b.event.stops} real pit stops</>}. On every lap, for every car, it had to say pit or stay out before the team acted. A call counts if a real stop follows within two laps. The score combines how often its calls were right with how many stops it caught.<Info title="Why not accuracy?">On 97 laps out of 100 nobody pits, so a model that always says "stay out" is 97% accurate and useless. This is the F1 score: the balance of precision and recall.</Info></p>
            {e?.bootstrap && <Fig title="Score for calling real stops, out of 100" sub="The bar is the range you'd expect if the season's races were drawn again." note="Real teams aren't always right, so this measures agreement with professionals, not perfection."><Scores e={e} /></Fig>}
            {b && <p>BOX-1 scores {f(b)}. A sensible tyre-age rule scores {f(rule)}, and my first version of BOX-1 scored {f(v1)}. But most of that jump came from better facts, not a cleverer network: decision trees given the same new facts score {f(tr)}, and the ranges overlap. I ship BOX-1 because one small model also picks the tyre, gives the odds and explains itself.</p>}
            <Link to="/lab" className="btn ghost">All the results and caveats</Link>
          </Part>

          <Part id="wrong" title="What I got wrong">
            <div className="st-wrong">
              <Wrong t="My AI beat Formula 1 by 40 seconds a race.">It didn't. Tyre changes during red flags, which are free, were being charged to the real teams as pit stops. With every stop labelled by type, the gap fell to about zero. When a result looks too good, check the data before you celebrate the model.</Wrong>
              <Wrong t="Seven races had no pit stops at all.">Months later, a playable moment on the home page didn't match what I remembered of the race. The feed had lost its pit records for seven races, including Bahrain and Miami 2023, and another race was marked as one long red flag. I rebuilt the missing stops from the slow laps out of the pits, retrained everything, and every score on this site moved.</Wrong>
              <Wrong t="It missed every stop for rain.">The first models had almost no rain to learn from, so I gave that decision to a rule. The new one learned a gentler rule and catches fewer of them: 10 of 16, where the old one caught all 16. Better on average isn't better at everything, and the results page shows where it got worse.</Wrong>
              <Wrong t="Two models in one was a good idea.">I first built one network to answer all three questions. The finishing order drowned out the pit calls, which got much worse. Three small networks beat one bigger one.</Wrong>
              <Wrong t="I ranked models that were tied.">My first results table put them in order to three decimal places. Resampling the races showed most of that order was luck. Now every score comes with its range.</Wrong>
            </div>
          </Part>

          <Part id="engineer" title="The language model explains. It doesn't decide.">
            <p>The obvious way to build this is to ask a large language model. I tried that. {llm && <>On {llm.n} real decisions, a 70-billion-parameter model with the same tools scored no better than my decision trees at the time, and took <b>{(llm.medianMs / 1000).toFixed(1)} seconds</b> per call.</>} A pit call can't wait that long.</p>
            {llm && b && <Fig title="Time to make one call" sub="On a scale where each step is ten times longer."><Bars max={Math.log10(llm.medianMs / 1e-3)} fmt={(v) => v < 2.9 ? `${Math.round(10 ** v)} µs` : v < 5.9 ? `${(10 ** v / 1e3).toFixed(1)} ms` : `${(10 ** v / 1e6).toFixed(1)} s`} rows={[{ label: "BOX-1, for all 20 cars", v: Math.log10(580), tone: "ai" }, { label: "Large language model", v: Math.log10(llm.medianMs * 1e3) }]} /></Fig>}
            <p>So it got a different job. On any <Link to="/watch/11377?driver=RUS&lap=30">race replay</Link> you can ask the engineer why. It looks things up with nine tools, every one locked to the current lap so it can't read ahead, and answers in plain words. If the free models it runs on are all busy, the simulator answers instead.</p>
            <Mcp />
          </Part>

          <Part id="rooms" title="Racing a friend on one clock">
            <p>Each friend room is a tiny server of its own, a Cloudflare Durable Object. It sets the start time and checks every pit call against its own clock, so nobody can stop in the past. Browsers only share the start time and the calls; each one works out the rest, so everyone sees the same race at the same instant. At the flag, the room scores everybody itself.</p>
            <p>Your browser keeps a secret key and the room only ever shows a scrambled version of it, so your friends can see you but can't play as you.</p>
          </Part>

          <Part id="cars" title="One car, eleven teams">
            <p>The car is modelled in Blender by a Python script, to the 2026 rules: narrower tyres, simpler wings, a proper halo. It's one 3D file. The paint, numbers and sponsors are drawn in your browser onto a canvas and wrapped around it, from photos of the real 2026 cars, so every team in the <Link to="/garage">garage</Link> is the same car in its own clothes. The pit crews are 19 figures in one draw call, with hands that stay on the tools. The front page and the garage are lit once, properly, in Blender, and that light is baked into pictures your browser can draw quickly. The circuits come from the cars' own GPS traces and real maps, down to the buildings.</p>
            <p>Colours have jobs here. Yellow is always you. BOX-1 is always ink, or white where the ground is dark. Amber is a safety car. Everything else gets its colour from a team or a circuit.</p>
          </Part>

          <Part id="next" title="What I'd do next">
            <p><b>A what-if I can trust.</b> BOX-1 can play out "stop now, or in three laps?", but on the test season I can't prove its answers help. <b>Traffic.</b> The game's scorer doesn't know when a car comes out stuck behind someone, so it's too kind to bold strategies. <b>A bigger test for the language model.</b> {llm ? `${llm.n} decisions` : "The sample"} is enough to rule out magic, not to measure small differences. <b>Live races.</b> The whole site already runs on a lap-by-lap clock, so it could follow a real Grand Prix as it happens.</p>
            <div className="st-end"><Link to="/play" className="btn big pit">Try to beat it</Link></div>
          </Part>
        </div>
      </div>
    </div>
  );
}

const Part = ({ id, title, children }: { id: string; title: string; children: React.ReactNode }) => <section id={id} className="st-part"><h2 className="h2">{title}</h2><div className="prose">{children}</div></section>;
const Wrong = ({ t, children }: { t: string; children: React.ReactNode }) => <div><h3>{t}</h3><p>{children}</p></div>;

function Mcp() {
  const cmd = `claude mcp add --transport http pitwall ${location.origin}/mcp`, [ok, setOk] = useState(false);
  return (
    <div id="mcp" className="st-mcp">
      <h3 className="h3">Use it from your own AI</h3>
      <p>MCP is a standard that lets assistants call tools hosted elsewhere. Add this address, then ask yours what BOX-1 would do with Norris on lap 20 at Silverstone.</p>
      <div><pre className="code">{cmd}</pre><button className="btn sm" onClick={() => void navigator.clipboard?.writeText(cmd).then(() => { setOk(true); setTimeout(() => setOk(false), 1800); })}>{ok ? "Copied" : "Copy"}</button></div>
    </div>
  );
}

const CSS = `
.st-hero .wrap { padding-top: calc(var(--nav) + 46px); padding-bottom: 46px; } .st-hero .h1 { max-width: 12em; } .st-hero .lead { margin: 20px 0 34px; max-width: 42em; }
.st-body { display: grid; grid-template-columns: 200px minmax(0, 820px); gap: 40px 90px; padding-top: 90px; padding-bottom: 110px; }
.st-toc { position: sticky; top: 104px; align-self: start; display: grid; gap: 2px; justify-items: start; } .st-toc a { padding: 5px 0; color: var(--dim); font-weight: 520; border-bottom: 2.5px solid transparent; } .st-toc a:hover, .st-toc a.on { color: var(--text); } .st-toc a.on { border-color: var(--ai); font-weight: 620; }
.st-main { display: grid; gap: 104px; min-width: 0; } .st-part { min-width: 0; scroll-margin-top: 100px; } .st-part .h2 { margin-bottom: 22px; } .st-part .prose { max-width: none; font-size: 18px; } .st-part .prose > p { max-width: 40em; } .st-part .fig { margin: 32px 0; } .st-part pre { margin: 24px 0; } .st-part .prose > .btn { margin-top: 26px; }
.st-part .st-sub { color: var(--text); margin: 38px 0 10px; }
.st-nets { list-style: none; margin: 26px 0; padding: 0; display: grid; gap: 12px; max-width: 40em; } .st-nets li { padding-left: 18px; border-left: 4px solid var(--ai); } .st-nets b { color: var(--text); }
.st-wrong { display: grid; gap: 34px; } .st-wrong > div { border-left: 4px solid var(--pit); padding-left: 24px; } .st-wrong h3 { font-size: 23px; font-weight: 680; letter-spacing: -.03em; line-height: 1.2; color: var(--text); } .st-wrong p { margin-top: 8px; max-width: 38em; }
.st-mcp { margin-top: 36px; background: var(--s1); border-radius: var(--r); padding: 24px 26px; scroll-margin-top: 100px; } .st-mcp .h3 { color: var(--text); } .st-mcp p { margin: 8px 0 16px; font-size: 16.5px; } .st-mcp > div { display: flex; gap: 10px; align-items: center; } .st-mcp pre.code { margin: 0; flex: 1; min-width: 0; } .st-end { margin-top: 34px; }
@media (max-width: 960px) { .st-body { grid-template-columns: minmax(0, 1fr); padding-top: 56px; } .st-toc { display: none; } .st-main { gap: 72px; } .st-part .prose { font-size: 17px; } .st-hero .wrap { padding-top: calc(var(--nav) + 18px); } .st-mcp { padding: 20px 18px; } .st-mcp > div { flex-direction: column; align-items: stretch; } }
`;
