import { Link, loadEval, shortName, useAsync } from "../lib";
import { Info, Loading, Missing, useRoom } from "../components";
import { Bars, Fig, Reliability, Scores } from "../charts";
import { featureName } from "../network";

const pct = (x: number | null | undefined, d = 0) => (x == null ? "" : `${(x * 100).toFixed(d)}%`), sec = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(1)} s`;
const WHY: Record<string, string> = { planned: "Planned stops", "safety-car": "Safety cars", reactive: "Reacting to a rival", weather: "Rain", late: "Last laps", damage: "Damage" };
const ROWS = [["never", "Never pit"], ["tyre-life", "Tyre-age rule"], ["engine", "Race simulator"], ["gbm-pure", "Decision trees"], ["gbm", "Trees with simulator inputs"], ["box-1", "BOX-1"], ["hybrid", "Trees and simulator"], ["hybrid-box1", "The same, with BOX-1's tyres"]] as const;

export default function Lab() {
  useRoom("#14122b"); const r = useAsync(loadEval, []), e = r.data;
  if (r.error || (!e && r.data !== null)) return <Missing title="The results didn't load">Try again in a moment.</Missing>;
  if (!e) return <Loading label="Loading the results" />;
  const sh = e.shadow, b = sh["box-1"], cl = e.closedLoop, bx = e.box1, d = e.bootstrap.diff, stops = b.event.stops, llm = e.llmVariants ?? [], race = (id: number) => shortName(e.testRaces.find((x: any) => x.id === id)?.name ?? "");
  const cats = Object.keys(WHY).filter((c) => b.byCategory[c]), sum = e.train.variants.gbm.importance.reduce((a: number, x: any) => a + x[1], 0);
  return (
    <div className="lab">
      <style>{CSS}</style>
      <header className="room lab-hero" data-room style={{ ["--room" as any]: "#14122b", ["--on" as any]: "#fff" }}>
        <div className="wrap">
          <h1 className="h1">Does <span className="nowrap">BOX-1</span> make good calls?</h1>
          <p className="lead">We gave five strategists the whole {e.testYear} season: {e.testRaces.length} races, {stops} real pit stops, none of it seen in training. On every lap, for every car, each had to say pit or stay out before the team did. This is how well they matched the professionals, out of 100.<Info title="The score">Event F1, times 100. A call counts if a real stop follows within two laps. Precision is the share of calls that were right, recall is the share of real stops that were caught, and F1 balances the two.</Info></p>
          <Scores e={e} />
          <p className="lab-read"><b>What we can say:</b> BOX-1 is better than the tyre-age rule by {Math.round(d["box-1|tyre-life"][0] * 100)} to {Math.round(d["box-1|tyre-life"][1] * 100)} points, and better than the simulator by {Math.round(d["box-1|engine"][0] * 100)} to {Math.round(d["box-1|engine"][1] * 100)}. <b>What we can't:</b> that it's better or worse than the decision trees. Those ranges overlap.<Info title="Where the ranges come from">We redrew the season's {e.testRaces.length} races at random {e.bootstrap.samples.toLocaleString()} times and scored each draw. The bars hold 95% of the results.</Info></p>
        </div>
      </header>

      <section className="section"><div className="wrap lab-two">
        <div><h2 className="h2">Which tyre?</h2><p className="lead">At all {b.tyreAll.n} real stops, how often each one picked the tyre the team fitted. BOX-1 beats always answering "Hard", but a simple rule about tyre life does just as well. This is the part with the most room to improve.</p></div>
        <Fig title="Matched the team's tyre"><Bars max={1} rows={[{ label: "BOX-1", v: b.tyreAll.acc, tone: "ai" }, { label: "Tyre-age rule", v: sh["tyre-life"].tyreAll.acc }, { label: "Always say Hard", v: b.tyreAll.alwaysHard }, { label: "Race simulator", v: sh.engine.tyreAll.acc }]} /></Fig>
        <div><h2 className="h2">When it says 10%, does it mean it?</h2><p className="lead">Mostly. On the {bx.reliability[0][2].toLocaleString()} laps where BOX-1 saw little chance of a stop, it said {pct(bx.reliability[0][0], 1)} and {pct(bx.reliability[0][1], 1)} happened. Above 20% it's too sure of itself, though that's only {bx.reliability.slice(2).reduce((a: number, x: any) => a + x[2], 0)} laps.<Info title="Calibration">The average gap is {pct(bx.test_ece, 2)}. We rescaled the probabilities on the 2025 season to make them more honest. On 2026 that didn't help: without it the gap was {pct(bx.test_ece_uncalibrated, 2)}.</Info></p></div>
        <Fig title="What happened, against what it said" sub="On the dashed line is perfect. Bigger dots are more laps."><Reliability bins={bx.reliability} /></Fig>
        <div><h2 className="h2">What it catches</h2><p className="lead">Share of real stops BOX-1 called, by the reason for the stop. It's best when something happens, and weakest at planned stops, where teams follow plans it can't see. The rain calls come from the simulator's rule, not from anything BOX-1 learned.</p></div>
        <Fig title="Real stops called"><Bars max={1} rows={cats.map((c) => ({ label: <>{WHY[c]} <span style={{ opacity: .75 }}>({b.byCategory[c].n})</span></>, v: b.byCategory[c].recall, tone: "ai" as const }))} /></Fig>
      </div></section>

      <section className="section lab-w"><div className="wrap">
        <div className="lab-h"><h2 className="h2">Every number</h2><p className="lead">The last two columns are a different test: each one runs a car's whole race, and a tyre model fitted afterwards scores the time against the real team. That scorer ignores traffic, so it flatters bold plans, especially the simulator's. Within a few seconds is a tie.</p></div>
        <div className="panel scroll"><table className="t"><thead><tr><th>Strategist</th><th className="n">Score</th><th className="n">Calls that were right</th><th className="n">Stops caught</th><th className="n">Time per call</th><th className="n">Whole race, typical gain</th><th className="n">Races faster than the team</th></tr></thead><tbody>
          {ROWS.filter(([k]) => sh[k]).map(([k, l]) => { const s = sh[k], c = cl[k]; return <tr key={k} className={k === "box-1" ? "hl" : ""}><td><b>{l}</b></td><td className="n"><b>{Math.round(s.event.f1 * 100)}</b></td><td className="n">{k === "never" ? "" : pct(s.event.precision)}</td><td className="n">{pct(s.event.recall)}</td><td className="n">{s.msPerCall < .01 ? "" : `${s.msPerCall.toFixed(2)} ms`}</td><td className="n">{c ? sec(c.medianGain) : ""}</td><td className="n">{c ? pct(c.beatRate) : ""}</td></tr>; })}
        </tbody></table></div>
        <p className="lab-note">The rain rule inside BOX-1 and "Trees and simulator" was added after we saw the trees miss every rain stop in {e.testYear}, so those rows aren't fully blind. "Decision trees" is. In {cl["gbm-pure"].illegal} of {cl["gbm-pure"].cars} races the plain trees finished on one type of tyre and would have been disqualified.</p>
      </div></section>

      {llm.length > 0 && <section className="section"><div className="wrap">
        <div className="lab-h"><h2 className="h2">Would a language model do better?</h2><p className="lead">Not on this sample. We sent real decisions to the site's own language-model engineer and scored the trees on exactly the same ones. The sample is small, and it was run in October against the previous version of the models, so read it as a sanity check.</p></div>
        <div className="panel scroll"><table className="t"><thead><tr><th>Model</th><th className="n">Decisions</th><th className="n">Its score</th><th className="n">Trees, same decisions</th><th className="n">Agreed with the trees</th><th className="n">Typical time</th></tr></thead><tbody>{llm.map((v: any) => <tr key={v.prefer}><td><b>{v.label}</b></td><td className="n">{v.n}</td><td className="n">{Math.round(v.f1 * 100)}</td><td className="n">{Math.round(v.gbmF1 * 100)}</td><td className="n">{pct(v.agreeGbm)}</td><td className="n">{(v.medianMs / 1000).toFixed(1)} s</td></tr>)}</tbody></table></div>
        <p className="lab-note">Four in ten of these decisions were just before a real stop, far more than in a race, so the scores can't be compared with the ones above.</p>
      </div></section>}

      <section className="section lab-w"><div className="wrap lab-two top">
        <div><h2 className="h2">Where it went wrong</h2><p className="lead">Stops BOX-1 missed, and calls no team made. Open one and watch it happen.</p>
          <ul className="lab-miss">{(e.examples["box-1"] ?? []).filter((_: any, i: number) => i % 9 === 0).slice(0, 12).map((x: any, i: number) => <li key={i}><Link to={`/watch/${x.race}?driver=${x.code}&lap=${x.lap}`}><b>{x.code}, {race(x.race)}, lap {x.lap}</b><span>{x.kind === "miss" ? "Missed a stop" : "Called one that never came"}</span></Link></li>)}</ul></div>
        <div><h2 className="h2">Before you quote a number</h2><div className="prose lab-cav">
          <p><b>Teams aren't always right.</b> A "wrong" call might have been the better one, and a "missed" stop might have been a puncture the data doesn't show.</p>
          <p><b>One season is small.</b> {e.testRaces.length} races is enough to tell BOX-1 from a rule of thumb, and not enough to separate it from other good models.</p>
          <p><b>The stop data has holes.</b> Seven races arrived with no pit records, and we rebuilt them from the slow laps out of the pits.</p>
          <p><b>Almost nothing leaks from the future.</b> Every decision uses only finished laps, and a test erases the rest of the race to prove it. Two small constants, the usual cost of a stop and a typical lap time at that circuit, are taken from the whole race.</p></div></div>
        <div style={{ gridColumn: "1 / -1" }}><Fig title="What the decision trees look at most" sub="Their share of the total improvement from each input. The network on the How it works page shows the same for BOX-1, lap by lap."><Bars rows={e.train.variants.gbm.importance.slice(0, 8).map(([f, v]: [string, number]) => ({ label: featureName(f), v: v / sum }))} /></Fig></div>
      </div></section>
    </div>
  );
}

const CSS = `
.lab-hero .wrap { padding-top: calc(var(--nav) + 50px); padding-bottom: 64px; } .lab-hero .lead { margin: 22px 0 46px; max-width: 44em; } .lab-read { margin-top: 32px; max-width: 50em; font-size: 18px; color: #dcdaf0; } .lab-read b { color: #fff; }
.lab-two { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); gap: 72px 80px; align-items: center; } .lab-two.top { align-items: start; } .lab-two .lead { margin-top: 18px; } .lab-w { background: var(--bg-2); }
.lab-h { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); gap: 16px 80px; margin-bottom: 34px; } .lab-note { margin-top: 16px; color: var(--muted); font-size: 15.5px; max-width: 60em; } .lab table.t th.n { white-space: normal; min-width: 92px; } .lab table.t tr.hl td { background: var(--ai); color: #fff; }
.lab-miss { list-style: none; margin: 26px 0 0; padding: 0; } .lab-miss a { display: flex; justify-content: space-between; gap: 14px; padding: 11px 0; border-top: 1px solid var(--line-2); } .lab-miss a:hover b { text-decoration: underline; text-underline-offset: 4px; } .lab-miss span { color: var(--muted); text-align: right; } .lab-cav { margin-top: 18px; }
@media (max-width: 900px) { .lab-two, .lab-h { grid-template-columns: minmax(0, 1fr); gap: 26px; } .lab-hero .wrap { padding-top: calc(var(--nav) + 20px); } }
`;
