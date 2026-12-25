import { Link, loadEval, shortName, useAsync } from "../lib";
import { Info, Loading, Missing, useRoom } from "../components";
import { Bars, Fig, Reliability, Scores } from "../charts";
import { featureName } from "../network";

const pct = (x: number | null | undefined, d = 0) => (x == null ? "" : `${(x * 100).toFixed(d)}%`), sec = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(1)} s`;
const WHY: Record<string, string> = { planned: "Planned stops", "safety-car": "Safety cars", reactive: "Reacting to a rival", weather: "Rain", late: "Last laps", damage: "Damage" };
const ROWS = [["never", "Never pit"], ["tyre-life", "Tyre-age rule"], ["engine", "Race simulator"], ["gbm-pure", "Decision trees"], ["gbm", "Trees with simulator inputs"], ["hybrid", "Trees and simulator"], ["trees-v2", "Trees, same facts as BOX-1"], ["box-1", "BOX-1, first version"], ["box-2", "BOX-1"]] as const;
const one = (v: number) => (Math.abs(v) < 1 ? v.toFixed(1).replace("-", "−") : `${v < 0 ? "−" : ""}${Math.round(Math.abs(v))}`), range = (d: number[]) => `${one(d[0] * 100)} to ${one(d[1] * 100)}`;

export default function Lab() {
  useRoom("#121314"); const r = useAsync(loadEval, []), e = r.data;
  if (r.error || (!e && r.data !== null)) return <Missing title="The results didn't load">Try again in a moment.</Missing>;
  if (!e) return <Loading label="Loading the results" />;
  const sh = e.shadow, b = sh["box-2"], v1 = sh["box-1"], x = e.box2, cl = e.closedLoop, d = e.bootstrap.diff, stops = b.event.stops, llm = e.llmVariants ?? [], race = (id: number) => shortName(e.testRaces.find((q: any) => q.id === id)?.name ?? "");
  const cats = Object.keys(WHY).filter((c) => b.byCategory[c]), sum = e.train.variants.gbm.importance.reduce((a: number, q: any) => a + q[1], 0), pit = x.next.calibration.box2.bins, sure = pit.filter((q: any) => q[0] >= .3), again = x.askedAgain;
  return (
    <div className="lab">
      <style>{CSS}</style>
      <header className="room lab-hero" data-room style={{ ["--room" as any]: "#121314", ["--on" as any]: "#fff" }}>
        <div className="wrap">
          <h1 className="h1">Does <span className="nowrap">BOX-1</span> make good calls?</h1>
          <p className="lead">We gave six strategists the whole {e.testYear} season: {e.testRaces.length} races, {stops} real pit stops, none of it seen in training. On every lap, for every car, each had to say pit or stay out before the team did. This is how well they matched the professionals, out of 100.<Info title="The score">Event F1, times 100. A call counts if a real stop follows within two laps. Precision is the share of calls that were right, recall is the share of real stops that were caught, and F1 balances the two.</Info></p>
          <Scores e={e} />
          <p className="lab-read"><b>What we can say:</b> BOX-1 beats the tyre-age rule by {range(d["box-2|tyre-life"])} points, plain decision trees by {range(d["box-2|gbm-pure"])}, and its own first version by {range(d["box-2|box-1"])}. <b>What we can't:</b> that a neural network was the reason. Give the trees the same new facts and the gap could be nothing.<Info title="Where the ranges come from">We redrew the season's {e.testRaces.length} races at random {e.bootstrap.samples.toLocaleString()} times and scored each draw. The bars hold 95% of the results. Against the trees with the same facts, the difference runs from {range(d["box-2|trees-v2"])} points.</Info></p>
        </div>
      </header>

      <section className="section"><div className="wrap lab-two">
        <div><h2 className="h2">Who's going to win?</h2><p className="lead">After every lap, BOX-1 gives each car a chance to win and to reach the podium. When it says 90%, it's right about nine times in ten. A plain forecast from the running order and the gaps is clearly worse at picking winners.<Info title="How much better">Scored by log loss, where lower is better: {x.odds.win.box2.value.toFixed(2)} for BOX-1, {x.odds.win.simple.value.toFixed(2)} for the plain forecast. For the podium the gain is small, and could be nothing. On average it is {x.odds.placesOff.box2.value.toFixed(1)} places off with a car's finish.</Info></p></div>
        <Fig title="Chance of winning: what happened, against what it said" sub="On the dashed line is perfect. Bigger dots are more laps."><Reliability bins={x.odds.calibration.win.bins} full /></Fig>
        <div><h2 className="h2">Which tyre?</h2><p className="lead">At all {b.tyreAll.n} real stops, how often each one picked the tyre the team fitted. This was the weakest part of the first version, no better than a rule of thumb. Listening to what the rest of the field is doing fixed that.</p></div>
        <Fig title="Matched the team's tyre"><Bars max={1} rows={[{ label: "BOX-1", v: b.tyreAll.acc, tone: "ai" }, { label: "BOX-1, first version", v: v1.tyreAll.acc }, { label: "Tyre-age rule", v: sh["tyre-life"].tyreAll.acc }, { label: "Always say Hard", v: b.tyreAll.alwaysHard }, { label: "Race simulator", v: sh.engine.tyreAll.acc }]} /></Fig>
        <div><h2 className="h2">When it says 10%, does it mean it?</h2><p className="lead">Roughly. It's a little too sure of itself: when it said {pct(pit[3][0])}, a stop followed {pct(pit[3][1])} of the time. Very few answers go above 30%: {sure.reduce((a: number, q: any) => a + q[2], 0).toLocaleString()} out of {x.decisions.toLocaleString()}.<Info title="Calibration">The average gap between what it said and what happened is {pct(x.next.calibration.box2.gap, 1)}. The first version's was {pct(x.next.calibration.box1.gap, 1)}, so on this one measure the new model is slightly worse.</Info></p></div>
        <Fig title="A stop next lap: what happened, against what it said" sub="On the dashed line is perfect. Bigger dots are more laps."><Reliability bins={pit} /></Fig>
        <div><h2 className="h2">What it catches</h2><p className="lead">Share of real stops called, by the reason for the stop. It now sees twice as many planned stops coming as the first version did. It's worse in the rain, where the first version leaned on a rule written by hand.</p></div>
        <Fig title="Real stops called" sub="In brackets: how many there were."><Bars max={1} rows={cats.flatMap((c) => [{ label: <>{WHY[c]} <span style={{ opacity: .75 }}>({b.byCategory[c].n})</span></>, v: b.byCategory[c].recall, tone: "ai" as const }, { label: <span style={{ opacity: .75 }}>first version</span>, v: v1.byCategory[c].recall }])} /></Fig>
        <div><h2 className="h2">Asking twice</h2><p className="lead">A safety car can come out seconds after BOX-1 has answered. So it can be asked again the moment that happens. On the {again.decisions} calls this affected in {e.testYear}, it went from catching {pct(again.before.stopsCaught)} of the stops to {pct(again.again.stopsCaught)}, with nearly twice as many calls.</p></div>
        <Fig title={`Stops caught when a safety car came out mid-lap`}><Bars max={1} rows={[{ label: "Asked again", v: again.again.stopsCaught, tone: "ai" }, { label: "Asked once", v: again.before.stopsCaught }]} /></Fig>
        <div><h2 className="h2">"What if it stopped later?"</h2><p className="lead">Not proven. BOX-1 plays the rest of the race out hundreds of times to compare plans. On {x.simulator.whatIf.n} real choices in {e.testYear} the gains it promised showed up on average, but the range on that includes no gain at all. Treat those answers as a second opinion.</p></div>
        <Fig title="Two rivals stop on different laps: who comes out ahead?" sub={`On ${x.simulator.duels.n} real duels. The simulator is level with a simple gap-and-tyres sum.`}><Bars max={1} rows={[{ label: "BOX-1's simulator", v: x.simulator.duels.right.sim.value, tone: "ai" }, { label: "Gap and tyres", v: x.simulator.duels.right.simple.value }, { label: "Whoever's ahead now", v: x.simulator.duels.right.order.value }]} /></Fig>
      </div></section>

      <section className="section lab-w"><div className="wrap">
        <div className="lab-h"><h2 className="h2">Every number</h2><p className="lead">The last two columns are a different test: each one runs a car's whole race, and a tyre model fitted afterwards scores the time against the real team. That scorer ignores traffic, so it flatters bold plans, especially the simulator's. Within a few seconds is a tie.</p></div>
        <div className="panel scroll"><table className="t"><thead><tr><th>Strategist</th><th className="n">Score</th><th className="n">Calls that were right</th><th className="n">Stops caught</th><th className="n">Time per call</th><th className="n">Whole race, typical gain</th><th className="n">Races faster than the team</th></tr></thead><tbody>
          {ROWS.filter(([k]) => sh[k]).map(([k, l]) => { const s = sh[k], c = cl[k]; return <tr key={k} className={k === "box-2" ? "hl" : ""}><td><b>{l}</b></td><td className="n"><b>{Math.round(s.event.f1 * 100)}</b></td><td className="n">{k === "never" ? "" : pct(s.event.precision)}</td><td className="n">{pct(s.event.recall)}</td><td className="n">{s.msPerCall < .01 ? "" : `${s.msPerCall.toFixed(2)} ms`}</td><td className="n">{c ? sec(c.medianGain) : ""}</td><td className="n">{c ? pct(c.beatRate) : ""}</td></tr>; })}
        </tbody></table></div>
        <p className="lab-note">BOX-1 was chosen on 2023 to 2025 and run on {e.testYear} once. It isn't perfectly blind: we had already seen how earlier models did on this season, and the rows with a rain rule got it after we saw the trees miss every rain stop. In {cl["gbm-pure"].illegal} of {cl["gbm-pure"].cars} races the plain trees finished on one type of tyre and would have been disqualified.</p>
      </div></section>

      {llm.length > 0 && <section className="section"><div className="wrap">
        <div className="lab-h"><h2 className="h2">Would a language model do better?</h2><p className="lead">Not on this sample. We sent real decisions to the site's own language-model engineer and scored the trees on exactly the same ones. The sample is small, and it was run in October against the previous version of the models, so read it as a sanity check.</p></div>
        <div className="panel scroll"><table className="t"><thead><tr><th>Model</th><th className="n">Decisions</th><th className="n">Its score</th><th className="n">Trees, same decisions</th><th className="n">Agreed with the trees</th><th className="n">Typical time</th></tr></thead><tbody>{llm.map((v: any) => <tr key={v.prefer}><td><b>{v.label}</b></td><td className="n">{v.n}</td><td className="n">{Math.round(v.f1 * 100)}</td><td className="n">{Math.round(v.gbmF1 * 100)}</td><td className="n">{pct(v.agreeGbm)}</td><td className="n">{(v.medianMs / 1000).toFixed(1)} s</td></tr>)}</tbody></table></div>
        <p className="lab-note">Four in ten of these decisions were just before a real stop, far more than in a race, so the scores can't be compared with the ones above.</p>
      </div></section>}

      <section className="section lab-w"><div className="wrap lab-two top">
        <div><h2 className="h2">Where it went wrong</h2><p className="lead">Stops BOX-1 missed, and calls no team made. Open one and watch it happen.</p>
          <ul className="lab-miss">{(e.examples["box-2"] ?? []).filter((_: any, i: number) => i % 9 === 0).slice(0, 12).map((x: any, i: number) => <li key={i}><Link to={`/watch/${x.race}?driver=${x.code}&lap=${x.lap}`}><b>{x.code}, {race(x.race)}, lap {x.lap}</b><span>{x.kind === "miss" ? "Missed a stop" : "Called one that never came"}</span></Link></li>)}</ul></div>
        <div><h2 className="h2">Before you quote a number</h2><div className="prose lab-cav">
          <p><b>Teams aren't always right.</b> A "wrong" call might have been the better one, and a "missed" stop might have been a puncture the data doesn't show.</p>
          <p><b>One season is small.</b> {e.testRaces.length} races is enough to tell BOX-1 from a rule of thumb, and not enough to separate it from trees that know the same things.</p>
          <p><b>The stop data has holes.</b> Seven races arrived with no pit records, and we rebuilt them from the slow laps out of the pits.</p>
          <p><b>Almost nothing leaks from the future.</b> Every decision uses only finished laps, and a test erases the rest of the race to prove it. Two small constants, the usual cost of a stop and a typical lap time at that circuit, are taken from the whole race.</p></div></div>
        <div style={{ gridColumn: "1 / -1" }}><Fig title="What the decision trees look at most" sub="Their share of the total improvement from each input. The How it works page shows what BOX-1 looks at, lap by lap."><Bars rows={e.train.variants.gbm.importance.slice(0, 8).map(([f, v]: [string, number]) => ({ label: featureName(f), v: v / sum }))} /></Fig></div>
      </div></section>
    </div>
  );
}

const CSS = `
.lab-hero .wrap { padding-top: calc(var(--nav) + 50px); padding-bottom: 64px; } .lab-hero .lead { margin: 22px 0 46px; max-width: 44em; } .lab-read { margin-top: 32px; max-width: 50em; font-size: 18px; color: #e2e2e2; } .lab-read b { color: #fff; }
.lab-two { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); gap: 72px 80px; align-items: center; } .lab-two.top { align-items: start; } .lab-two .lead { margin-top: 18px; } .lab-w { background: var(--bg-2); }
.lab-h { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); gap: 16px 80px; margin-bottom: 34px; } .lab-note { margin-top: 16px; color: var(--muted); font-size: 15.5px; max-width: 60em; } .lab table.t th.n { white-space: normal; min-width: 92px; } .lab table.t tr.hl td { background: var(--ai); color: #fff; }
.lab-miss { list-style: none; margin: 26px 0 0; padding: 0; } .lab-miss a { display: flex; justify-content: space-between; gap: 14px; padding: 11px 0; border-top: 1px solid var(--line-2); } .lab-miss a:hover b { text-decoration: underline; text-underline-offset: 4px; } .lab-miss span { color: var(--muted); text-align: right; } .lab-cav { margin-top: 18px; }
@media (max-width: 900px) { .lab-two, .lab-h { grid-template-columns: minmax(0, 1fr); gap: 26px; } .lab-hero .wrap { padding-top: calc(var(--nav) + 20px); } }
`;
