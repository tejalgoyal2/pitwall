import { useEffect, useState } from "react";
import { getJSON, Link, loadEval, loadPack, useAsync } from "../lib";
import { Info, useRoom } from "../components";
import { Bars, Fig, PitWindow, Scores, TyreCurves } from "../charts";
import { Listening, Network } from "../network";

const TOC = [["pit", "Why it's hard"], ["data", "The data"], ["box1", "BOX-1"], ["test", "Is it any good?"], ["wrong", "What I got wrong"], ["engineer", "The talking engineer"], ["rooms", "Racing friends"], ["cars", "The 3D"], ["next", "What's next"]] as const;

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
          <h1 className="h1">What goes on in its head</h1>
          <p className="lead">This is BOX-1 making up its mind about George Russell in Baku. What it knows about his car goes in on the left. The chance of him stopping on each of the next 12 laps comes out on the right. Drag the slider and watch it change its mind.</p>
          <Network />
        </div>
      </header>
      <div className="wrap st-body">
        <nav className="st-toc" aria-label="On this page">{TOC.map(([id, l]) => <a key={id} href={`#${id}`} className={on === id ? "on" : ""} aria-current={on === id || undefined} onClick={(ev) => { ev.preventDefault(); history.replaceState(null, "", `#${id}`); document.getElementById(id)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }}>{l}</a>)}</nav>
        <div className="st-main">
          <Part id="pit" title="Why nobody agrees on when to stop">
            <p>Tyres get slower every lap. New ones cost about 20 seconds in the pit lane. Stop too early and you're slow at the end. Stop too late and the people who went first come out ahead of you. That's the whole problem, and teams employ rooms full of clever people to get it wrong on live television.</p>
            <p>Then a safety car comes out, a stop suddenly costs half as much, and you have a few seconds to decide.</p>
            {vegas && <PitWindow pack={vegas} codes={["LEC", "VER", "PER"]} />}
          </Part>

          <Part id="data" title="Rebuilding 88 races from a messy feed">
            <p>The timing data comes from <a href="https://openf1.org" target="_blank" rel="noreferrer">OpenF1</a>, a free and very generous source. It's also messy, the way real data is. Positions and gaps arrive from different places and don't always agree with each other.</p>
            <p>So I trust one thing: the moment each car crosses the line. Positions, gaps and intervals can all be worked out from that, and then they can't contradict each other. That gave me {s ? <><b>{s.races} races</b>, <b>{s.carLaps.toLocaleString()} laps</b> and <b>{s.stops.toLocaleString()} pit stops</b></> : "every race since 2023"}, each race small enough to load almost instantly.</p>
            <p>Tyre wear was the annoying part. Plot lap time against tyre age and tyres seem to get <i>faster</i> as they get older, because the car is burning off fuel at the same time. The trick is to only compare cars on the same lap: same fuel, same track, different tyres. What's left is the wear.<Info title="If you like statistics">It's a two-way fixed-effects regression with driver and lap effects, a quadratic in tyre age for each compound, and shrinkage towards last year's fit for the same circuit. It refits in a few milliseconds, every lap.</Info></p>
            {vegas && <TyreCurves pack={vegas} />}
          </Part>

          <Part id="box1" title="Training my own strategist">
            <p>The idea came from Jev, a model by TypeSafe that answers fixed questions with probabilities instead of writing you a paragraph. Jev is a paid product and I like free things, so I built my own for this one job.</p>
            <p>BOX-1 is three small neural networks with <b>{(17542).toLocaleString()} numbers</b> in them. That's 46 KB to download, roughly a fiftieth of one photo on your phone. It runs in your browser and answers for the whole grid in about a thousandth of a second. Each network gets one question:</p>
            <ul className="st-nets">
              <li><b>When?</b> The chance that each car stops on each of the next 12 laps. That's the one drawn at the top of this page.</li>
              <li><b>Which tyre?</b> What it would fit, given what everyone else is doing.</li>
              <li><b>Who finishes where?</b> Each car's chance of winning and of getting on the podium.</li>
            </ul>
            <p>I also gave it two rules by hand. If enough of the field has the right tyres for the weather and you don't, come in. And nobody finishes a dry race on one type of tyre, because that gets you disqualified.</p>
            <h3 className="h3 st-sub">It watches everyone else</h3>
            <p>A stop only makes sense against everyone else's. For the tyre and the finish, BOX-1 looks at every other car and works out which ones matter. It's the same idea language models use to decide which words in a sentence belong together. It's called attention, and here you can watch it work.</p>
            <Listening />
            <p>I was sure attention would also help with <i>when</i> to stop. It made things worse. Counting how many rivals have stopped, and working out where a stop would drop you, beat letting the network find that out for itself. So the first network doesn't use it, and I've made my peace with that.</p>
            <h3 className="h3 st-sub">It has to explain itself</h3>
            <p>"The computer said so" is not a great radio message. So for every call, BOX-1 swaps each reason for what's normal and checks how far the answer moves, in all 512 combinations. The reasons add up exactly to the answer, and there's a test that fails if they don't.</p>
            <p>Finding out which rival it was worried about is simpler. Take that car off the track and ask again. Both run live on every <Link to="/watch/11377?driver=RUS&lap=30">race replay</Link>.</p>
            <pre className="code">{`POST /api/decide
{ "state": { "race_id": 11377, "lap": 30, "driver": "RUS" },
  "questions": { "pit_call": {}, "compound": {} } }`}</pre>
            <p>Anything can ask it, including your own AI. The same tools are there as an <a href="#mcp">MCP server</a>.</p>
          </Part>

          <Part id="test" title="So is it any good?">
            <p>It learned from 2023 to 2025. Then I tested it once on the whole {e?.testYear ?? 2026} season{e && <>: {e.testRaces.length} races and {b.event.stops} real stops it had never seen</>}. On every lap, for every car, it had to say pit or stay out before the team did. A call counts if a real stop follows within two laps.<Info title="Why not just use accuracy?">On 97 laps out of 100 nobody pits. A model that always says "stay out" would be 97% accurate and completely useless. This is the F1 score, which is a real statistics term and not a joke: the balance between being right when you call a stop and catching the stops that happen.</Info></p>
            {e?.bootstrap && <Fig title="Score for calling real stops, out of 100" sub="The bar is the range you'd expect if the season's races were drawn again." note="This measures agreement with the teams, and teams aren't always right. You may have noticed."><Scores e={e} /></Fig>}
            {b && <p>BOX-1 scores {f(b)}. "These tyres look old" scores {f(rule)}, and my first version of BOX-1 scored {f(v1)}. I'd love to credit the clever new networks for that jump. But I gave the same new information to plain decision trees and they got {f(tr)}, close enough that I can't call it a win. Most of the gain came from telling it better things.</p>}
            <Link to="/lab" className="btn ghost">All the numbers, including the bad ones</Link>
          </Part>

          <Part id="wrong" title="What I got wrong">
            <div className="st-wrong">
              <Wrong t="For a while, my AI was beating the teams by 40 seconds a race">Forty seconds. These are people with more engineers than I have followers. I'd love to tell you I was skeptical right away, but I enjoyed it for a bit first. The problem was the data: free tyre changes under a red flag were being counted as normal pit stops, so the real teams were being punished for stops that never happened. Once that was fixed, the gap went to about zero. If a result makes you feel like a genius, check the spreadsheet.</Wrong>
              <Wrong t="Seven races had no pit stops at all">I only noticed because one of them didn't match how I remembered the race. The feed had lost its pit records for seven whole races, and marked another as one long red flag. I rebuilt the missing stops from the slow laps out of the pits, retrained everything, and watched every score on this site move.</Wrong>
              <Wrong t="It got better at everything except rain">The old version had a rule for rain, written by hand, and caught all 16 rain stops in 2026. The new one learned its own rule and catches 10. Better on average isn't better at everything, and the results page says where.</Wrong>
              <Wrong t="One big brain was worse than three small ones">I first built a single network for all three questions. Guessing the finishing order drowned out the pit calls, which got much worse. Giving each question its own network fixed it.</Wrong>
            </div>
          </Part>

          <Part id="engineer" title="The part that talks">
            <p>The obvious way to build this is to ask a large language model what to do. I tried. {llm && <>On {llm.n} real decisions, a 70-billion-parameter model with the same tools did no better than my decision trees at the time, and took <b>{(llm.medianMs / 1000).toFixed(1)} seconds</b> per call.</>} By then the car has gone past the pit entry.</p>
            {llm && b && <Fig title="Time to make one call" sub="On a scale where each step is ten times longer."><Bars max={Math.log10(llm.medianMs / 1e-3)} fmt={(v) => v < 2.9 ? `${Math.round(10 ** v)} µs` : v < 5.9 ? `${(10 ** v / 1e3).toFixed(1)} ms` : `${(10 ** v / 1e6).toFixed(1)} s`} rows={[{ label: "BOX-1, for all 20 cars", v: Math.log10(580), tone: "ai" }, { label: "Large language model", v: Math.log10(llm.medianMs * 1e3) }]} /></Fig>}
            <p>So it got a job it's good at. On any <Link to="/watch/11377?driver=RUS&lap=30">replay</Link> you can ask the engineer why. It looks things up with nine tools, all of them locked to the current lap so it can't peek at how the race ends, and answers in plain words. It runs on free models, so if they're all busy, the simulator covers for it.</p>
            <Mcp />
          </Part>

          <Part id="rooms" title="Racing your friends without cheating">
            <p>Every friend room is its own tiny server. It sets the start time and checks each pit call against its own clock, so nobody can stop in the past, which is exactly what I would have tried. Your browsers only share the start time and the calls. Each one works out the rest, so everyone sees the same race at the same moment.</p>
            <p>Your browser keeps a secret key and the room only ever shows a scrambled version of it. Your friends can see you, but they can't play as you.</p>
          </Part>

          <Part id="cars" title="Did a pit wall game need all this 3D?">
            <p>No. Did I consider not doing it? Also no.</p>
            <p>The car is modelled in Blender by a Python script, to the 2026 rules. It's one 3D file: the paint, numbers and sponsors are drawn onto it in your browser from photos of the real cars, so every team in the <Link to="/garage">garage</Link> is the same car in its own clothes. The crew is 19 people whose hands actually stay on the tools.</p>
            <p>The <Link to="/circuits">circuits</Link> come from the cars' own GPS and real maps, buildings included. All 26 of them. For the front page and the garage, the light was worked out once, slowly, in Blender, and saved into pictures, so your laptop doesn't have to do it.</p>
          </Part>

          <Part id="next" title="What's next">
            <p>I'd like the "what if it stopped later?" answers to be something you can trust. Right now I can't prove they help, so the site calls them a guess. The game also doesn't know when you come out stuck behind someone slow, which makes it too kind to brave strategies. And the whole thing already runs lap by lap, so one day it could follow a race live, while it's still possible to be wrong in real time.</p>
            <div className="st-end"><Link to="/play" className="btn big pit">Go lose to it</Link></div>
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
      <p>MCP lets an AI assistant use tools that live somewhere else. Add this address, then ask yours what BOX-1 would do with Norris on lap 20 at Silverstone.</p>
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
