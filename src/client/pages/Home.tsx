import { useEffect, useMemo, useRef, useState } from "react";
import { statusAt } from "../../shared/state";
import { box2 } from "../../shared/box2";
import { liveTyreModel } from "../../shared/tyre";
import { aiCall, getJSON, Link, loadEval, loadModel, loadPack, navigate, raceTimeAt, towerAt, useAsync, useClock, useMedia } from "../lib";
import { TrackThumb, Tyre, useRoom } from "../components";
import { CALLS } from "../calls";
import { DecisionWall } from "../wall";
import { ApproachView } from "../three/ApproachView";
import type { Approach, Place } from "../three/approach";
import { CircuitView } from "../three/CircuitView";
import { msFor, Speed, useSpeed } from "../play/speed";
import { TEAMS } from "../teams";

const loadStats = () => getJSON<any>("/data/stats.json").catch(() => null);

export default function Home() {
  return <div><style>{CSS}</style><FirstCall /><DecisionWall /><WholeRace /><Grid /><Friends /><Engineers /></div>;
}

/** BOX-1's answer to the call on screen, computed and timed here. */
function useAnswer(c: (typeof CALLS)[number]) {
  const [r, setR] = useState<{ race: number; box: boolean; ms: number; cars: number } | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([loadPack(c.race), loadModel()]).then(([p, m]) => {
      if (!live) return; const L = c.lap - 1, ci = p.cars.findIndex((x) => x.code === c.code), tyres = liveTyreModel(p, L), a = aiCall(p, m, L, ci); if (!a) return;
      for (let i = 0; i < 30; i++) box2(m, p, L, tyres); // let the browser compile it first
      const n = 30, t = performance.now(); let k = 0; for (let i = 0; i < n; i++) k = box2(m, p, L, tyres).cars.length; setR({ race: c.race, box: a.box, ms: (performance.now() - t) / n, cars: k });
    }).catch(() => {});
    return () => { live = false; };
  }, [c]);
  return r?.race === c.race ? r : null;
}

// ============================================================ one real decision, playable at once
/** What the sky looks like at each circuit, for the page colour behind and around the scene. */
const SKY: Record<Place, { sky: string; ink: string }> = { Baku: { sky: "#35322e", ink: "#ffffff" }, Qatar: { sky: "#141519", ink: "#ffffff" }, Monza: { sky: "#2b302c", ink: "#ffffff" } };

function FirstCall() {
  const [i, setI] = useState(() => Math.max(0, CALLS.findIndex((c) => c.place.toLowerCase() === new URLSearchParams(location.search).get("at")))), [step, setStep] = useState<"ask" | "act" | "told">("ask"), [pick, setPick] = useState<"pit" | "stay" | null>(null), [score, setScore] = useState<boolean[]>([]), [hot, setHot] = useState<"pit" | "stay" | null>(null);
  const c = CALLS[i], ai = useAnswer(c), scene = useRef<Approach | null>(null), title = useRef<HTMLHeadingElement>(null), place = c.place as Place, look = SKY[place], left = place === "Baku"; // the pits are on the left there, so the page mirrors
  useRoom(look.sky, look.ink);
  const answer = async (p: "pit" | "stay") => {
    if (step !== "ask") return; setPick(p); setHot(null); setStep("act");
    // the page never waits on the 3D: if the car isn't there yet, or is off screen, the answer still arrives
    if (scene.current) await Promise.race([scene.current.choose(p, c.fit), new Promise((ok) => setTimeout(ok, p === "pit" ? 5400 : 3300))]);
    setScore((s) => [...s, p === c.right]); setStep("told");
  };
  const live = useRef(answer); live.current = answer;
  const next = () => { const k = (i + 1) % CALLS.length, n = CALLS[k]; setPick(null); setStep("ask"); setI(k); void scene.current?.next({ team: n.team, code: n.code, n: n.n, tyre: n.on }, n.place as Place); title.current?.focus({ preventScroll: true }); };
  const good = pick === c.right, last = i === CALLS.length - 1, right = score.filter(Boolean).length, said = (x: "pit" | "stay") => (x === "pit" ? "Pit" : "Stay out");
  const lane = (l: "pit" | "stay") => ({ onClick: () => answer(l), disabled: step !== "ask", onPointerEnter: () => { setHot(l); scene.current?.hint(l); }, onPointerLeave: () => { setHot(null); scene.current?.hint(null); }, onFocus: () => scene.current?.hint(l), onBlur: () => scene.current?.hint(null), className: `lane ${l}${hot === l ? " hot" : ""}` });
  return (
    <section className={`room first ${step}${left ? " left" : ""}`} data-room style={{ ["--room" as any]: look.sky, ["--on" as any]: look.ink }}>
      <ApproachView car={{ team: c.team, code: c.code, n: c.n, tyre: c.on }} place={place} onReady={(a) => { scene.current = a; a.onPick((l) => live.current(l), setHot); }} label={`${c.driver}'s car arriving at the pit entry in ${c.place}`} />
      <div className="wrap first-in">
        {step !== "told" ? (
          <div key={`a${i}`} className="first-ask">
            <h1 className="h1" ref={title} tabIndex={-1}>Pit, or stay&nbsp;out?</h1>
            <p><b>{c.place} {c.year}, lap {c.lap} of {c.laps}.</b> You run {c.driver}'s race. {c.ask}</p>
          </div>
        ) : (
          <div key={`b${i}`} className="first-told fade-in" aria-live="polite">
            <h1 className="h1" ref={title} tabIndex={-1}>{good ? c.win : c.miss}</h1>
            <table className="first-who"><tbody>
              <tr className="y"><th scope="row">You</th><td>{said(pick!)}</td></tr>
              <tr className="a"><th scope="row">BOX-1</th><td>{said(ai ? (ai.box ? "pit" : "stay") : c.box1)}</td></tr>
              <tr><th scope="row">{c.team}</th><td>{said(c.team_did)}</td></tr>
            </tbody></table>
            <p>{c.story}</p>
            <div className="first-act">
              {last ? <Link to="/play?race=9850&driver=PIA" className="btn pit">Now run a whole race</Link> : <button className="btn pit" onClick={next}>Next call</button>}
              {last ? <span className="first-score">You got {right} of {score.length} right. BOX-1 got {CALLS.filter((x) => x.box1 === x.right).length}.</span> : <Link to={`/play/solo?race=${c.race}&driver=${c.code}`} className="link">Run this whole race</Link>}
            </div>
          </div>
        )}
        <div className="first-foot">
          <div className="first-lanes" role="group" aria-label="Your call">
            <button {...lane("stay")}><svg viewBox="0 0 24 24" aria-hidden><path d="M12 21V4M5 11l7-7 7 7" /></svg>Stay out</button>
            <button {...lane("pit")}>Pit<svg viewBox="0 0 24 24" aria-hidden><path d="M7 21v-5c0-3 1-4 4-6l7-5M11 4h8v8" /></svg></button>
          </div>
          <p className="first-ai">{ai ? <><b>BOX-1</b> has already decided, for all {ai.cars} cars. It took {ai.ms < 1 ? "under a millisecond" : `${ai.ms.toFixed(1)} milliseconds`}.</> : <><b>BOX-1</b> is deciding.</>}</p>
        </div>
      </div>
    </section>
  );
}

// ============================================================ the race as a model
/** the race on show, whose car you'd take over, and who else to name */
const STAGE = { race: 11299, code: "ANT", name: "Antonelli", rival: "HAM", where: "Monaco 2026" };
function WholeRace() {
  const box = useRef<HTMLDivElement>(null), [near, setNear] = useState(false);
  useEffect(() => { const io = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { rootMargin: "500px" }); if (box.current) io.observe(box.current); return () => io.disconnect(); }, []);
  const pack = useAsync(() => (near ? loadPack(STAGE.race) : Promise.resolve(null)), [near]).data;
  return <section className="whole" ref={box}>{pack ? <Board pack={pack} /> : null}</section>;
}
function Board({ pack }: { pack: import("../../shared/types").RacePack }) {
  const [speed, setSpeed] = useSpeed("pw-speed"), clock = useClock({ laps: pack.laps, msPerLap: msFor(speed), autoplay: true, startP: 5.2 }), [follow, setFollow] = useState(false);
  const lap = Math.min(pack.laps, Math.floor(clock.p) + 1), rows = towerAt(pack, raceTimeAt(pack, clock.p)).slice(0, 6), st = statusAt(pack, lap);
  useEffect(() => { if (clock.p >= pack.laps) { clock.seek(0); clock.setPlaying(true); } }, [clock.p >= pack.laps]);
  const cars = useMemo(() => pack.cars.map((c, ci) => ({ key: `c${ci}`, ci, color: c.color, label: c.code === STAGE.code || c.code === STAGE.rival ? c.code : undefined, size: c.code === STAGE.code ? 1.35 : 1 })), [pack]);
  const star = pack.cars.findIndex((c) => c.code === STAGE.code);
  return (
    <>
      <div className="whole-map"><CircuitView pack={pack} time={() => raceTimeAt(pack, clock.now())} cars={cars} status={st} follow={follow ? `c${star}` : null} pitch={42} fallback={<div className="whole-flat"><TrackThumb track={pack.track} size="100%" width={14} /></div>} /></div>
      <div className="whole-in">
        <div className="whole-t">
          <h2 className="h2">Every car, where it really was.</h2>
          <p>This is {STAGE.where}, rebuilt from timing data and real maps. Take over one car and its pit stops are yours; the other {pack.cars.length - 1} do what they did on the day.</p>
          <Link to={`/play/solo?race=${STAGE.race}&driver=${STAGE.code}`} className="btn pit">Take over {STAGE.name}'s car</Link>
        </div>
        <div className="whole-s">
          <div className="whole-lap"><b className="num">Lap {lap}</b><span>of {pack.laps}</span>{st !== "G" && <span className="tag flag">{st === "R" ? "Red flag" : st === "V" ? "Virtual safety car" : "Safety car"}</span>}</div>
          <ol>{rows.map((r) => <li key={r.key}><span className="num">{r.pos}</span><i style={{ background: r.color }} />{r.code}<Tyre c={r.cmp} /></li>)}</ol>
        </div>
      </div>
      <div className="whole-ctl"><button className="btn sm" onClick={() => clock.setPlaying(!clock.playing)}>{clock.playing ? "Pause" : "Play"}</button><Speed value={speed} onChange={setSpeed} keys={false} /><button className="btn ghost sm" onClick={() => setFollow((f) => !f)}>{follow ? "Whole circuit" : `Follow ${STAGE.name}`}</button></div>
    </>
  );
}

// ============================================================ every car, on a real starting grid
function Grid() {
  return (
    <section className="sg" aria-label="Choose a car">
      <div className="sg-road">
        <h2 className="h2 sg-h">Choose your car</h2>
        {TEAMS.map((t, i) => (
          <Link key={t.team} to={`/garage?team=${encodeURIComponent(t.team)}`} className={`sg-c ${i % 2 ? "b" : "a"}`} style={{ ["--i" as any]: i }}>
            <span className="sg-slot" aria-hidden /><span className="sg-img"><img src={`/cars/${t.slug}.webp`} alt="" loading="lazy" width={480} height={960} /></span><b>{t.short}</b>
          </Link>
        ))}
        <span className="sg-line" aria-hidden />
      </div>
    </section>
  );
}

// ============================================================ friends
function Friends() {
  const [code, setCode] = useState("");
  return (
    <section className="fr">
      <div className="fr-road" aria-hidden><span className="fr-car a"><img src="/cars/mclaren.webp" alt="" loading="lazy" width={480} height={960} /><b>You</b></span><span className="fr-car b"><img src="/cars/mclaren.webp" alt="" loading="lazy" width={480} height={960} /><b>Your friend</b></span></div>
      <div className="wrap friends">
        <div><h2 className="h2">Race a friend in the same car</h2><p>Send them a link. You both start level, on one clock, and see each other's calls as they happen.</p></div>
        <Link to="/play?with=friends" className="btn big pit">Invite a friend</Link>
        <form onSubmit={(e) => { e.preventDefault(); if (code.length === 5) navigate(`/play/room/${code}`); }}>
          <label htmlFor="code">Got a room code?</label>
          <div><input id="code" className="field" value={code} maxLength={5} placeholder="ABCDE" autoComplete="off" autoCapitalize="characters" spellCheck={false} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} /><button className="btn ghost" disabled={code.length !== 5}>Join</button></div>
        </form>
      </div>
    </section>
  );
}

// ============================================================ does it work?
const RIVALS = [["box-2", "BOX-1"], ["gbm-pure", "Decision trees"], ["engine", "Race simulator"], ["tyre-life", "Tyre-age rule"]] as const;
function Engineers() {
  const e = useAsync(loadEval, []).data, s = useAsync(loadStats, []).data, v = e?.llmVariants?.[0];
  if (!e?.shadow?.["box-2"]) return null;
  return (
    <section className="section eng">
      <div className="wrap">
        <h2 className="h2">We hid {e.shadow["box-2"].event.stops} real pit stops from it. Then we asked.</h2>
        <table className="eng-t">
          <thead><tr><th scope="col">{e.testYear} season</th><th scope="col">When it called a stop, the team really stopped</th><th scope="col">Real stops it saw coming</th></tr></thead>
          <tbody>{RIVALS.map(([k, l]) => { const f = e.shadow[k].event; return <tr key={k} className={k === "box-2" ? "me" : ""}><th scope="row">{l}</th>{[f.precision, f.recall].map((x: number, i) => <td key={i}><div><i style={{ width: `${x * 200}%` }} /><b className="num">{Math.round(x * 100)}%</b></div></td>)}</tr>; })}</tbody>
        </table>
        <div className="eng-l">
          <p>Those numbers look low because the job is hard: only about 1 lap in 40 has a stop. BOX-1 catches more stops than the decision trees and is well ahead of the other two.{s && <> It learned from three seasons of real racing; the whole dataset is {s.stops.toLocaleString()} stops from {s.races} races.</>}{v && <> A 70-billion-parameter language model given the same job took {(v.medianMs / 1000).toFixed(1)} seconds a decision and did no better, on a small sample.</>}</p>
          <div><Link to="/story" className="btn">How it works</Link><Link to="/lab" className="link">All results and caveats</Link></div>
        </div>
      </div>
    </section>
  );
}

const CSS = `
.first { height: 100svh; min-height: 640px; max-height: 1180px; }
.first::after { content: ""; position: absolute; inset: 0; pointer-events: none; background: linear-gradient(rgb(12 13 14 / .66), rgb(12 13 14 / .30) 30%, transparent 52%); transition: opacity 500ms; } .first.act::after, .first.told::after { opacity: .55; }
.first-in { position: relative; z-index: 1; height: 100%; display: flex; flex-direction: column; justify-content: space-between; padding-top: calc(var(--nav) + clamp(14px, 3.4vh, 40px)); padding-bottom: 28px; pointer-events: none; }
.first h1 { outline: none; font-size: clamp(34px, 5.5vw, 86px); }
.first-ask, .first-told { pointer-events: auto; transition: opacity 260ms; } .first-ask p, .first-told > p { margin-top: 18px; max-width: 33em; font-size: clamp(16.5px, 1.3vw, 19px); line-height: 1.45; font-weight: 500; } .first.act .first-ask { opacity: 0; }
.first-told { margin: auto 0 6px; width: min(470px, 100%); padding: 26px 28px 28px; border-radius: 16px; background: #121314; color: #fff; } .first .first-told h1 { font-size: clamp(26px, 2.7vw, 38px); line-height: 1.08; } .first.left .first-told { margin-left: auto; } .first.left .lane.pit { order: -1; flex-direction: row-reverse; } .first.left .lane.pit svg { transform: scaleX(-1); } .first-told > p { color: #d2d2d0; } .first-told .link { color: #fff; }
.first-who { border-collapse: collapse; margin-top: 18px; font-size: 17px; width: 100%; } .first-who td { text-align: right; } .first-who th { text-align: left; font-weight: 520; padding: 7px 0; } .first-who td { font-weight: 700; padding: 7px 0; } .first-who tr { border-top: 1.5px solid rgb(255 255 255 / .2); } .first-who .y td { color: var(--pit); }
.first-act { display: flex; align-items: center; gap: 14px 22px; flex-wrap: wrap; margin-top: 24px; } .first-score { font-weight: 640; }
.first-foot { transition: opacity 260ms; } .first:not(.ask) .first-foot { opacity: 0; } .first:not(.ask) .first-foot * { pointer-events: none; } .first.told .first-foot { display: none; }
@media (max-width: 900px) { .first h1 { font-size: 34px; } .first-ask p { margin-top: 10px; font-size: 15.5px; } .first-lanes { width: 100% !important; } .first .lane { flex: 1; min-width: 0 !important; min-height: 62px; font-size: 20px !important; padding: 0 12px !important; } .first-ai { width: 100% !important; text-align: center; font-size: 14.5px !important; } .first-in { padding-bottom: 18px; padding-top: calc(var(--nav) + 6px); } .first-told { padding: 20px; } }
.first-lanes { display: flex; justify-content: center; gap: 12px; pointer-events: auto; width: fit-content; margin-left: auto; }
.first .lane { display: inline-flex; align-items: center; justify-content: center; gap: 12px; min-width: 216px; min-height: 66px; padding: 0 26px; border: 0; border-radius: 12px; cursor: pointer; white-space: nowrap; font-weight: 700; font-size: 23px; letter-spacing: -.02em; background: #fff; color: #121314; transition: background var(--quick), transform var(--quick); }
.first .lane.pit { background: var(--pit); } .first .lane svg { width: 26px; height: 26px; fill: none; stroke: currentColor; stroke-width: 3; stroke-linecap: square; } .first .lane:hover, .first .lane.hot { transform: translateY(-3px); }
.first-ai { width: fit-content; margin: 10px 0 0 auto; padding: 8px 14px 9px; border-radius: 10px; background: #121314; color: #d2d2d0; font-size: 15.5px; line-height: 1.35; } .first-ai b { color: #fff; }
.whole { position: relative; min-height: max(92svh, 700px); background: var(--bg); overflow: clip; }
.whole-map { position: absolute; inset: 0 0 0 25%; } .whole-flat { height: 100%; padding: 80px; }
.whole-in { position: relative; display: flex; flex-direction: column; gap: 34px; padding: clamp(44px, 7vh, 84px) 40px 0; width: min(410px, 100%); margin-left: max(0px, calc((100vw - 1320px) / 2)); pointer-events: none; } .whole-in a { pointer-events: auto; }
.whole-t p { margin: 14px 0 22px; font-size: 16.5px; line-height: 1.5; max-width: 15.2em; }
.whole-lap { display: flex; align-items: baseline; gap: 9px; margin-bottom: 8px; } .whole-lap b { font-family: var(--disp); font-weight: 400; font-size: 30px; line-height: 1; } .whole-lap .tag { align-self: center; }
.whole-s ol { list-style: none; margin: 0; padding: 0; width: 210px; } .whole-s li { display: flex; align-items: center; gap: 10px; padding: 5px 0; font-weight: 650; border-top: 1px solid var(--line-2); } .whole-s li > span:first-child { width: 14px; font-weight: 500; color: var(--muted); } .whole-s li i { width: 5px; height: 18px; border-radius: 2px; } .whole-s li .tyre { margin-left: auto; }
.whole-ctl { position: absolute; right: max(40px, calc((100vw - 1320px) / 2 + 40px)); bottom: 32px; display: flex; align-items: center; gap: 12px; padding: 8px; border-radius: 14px; background: #fff; }
@media (max-width: 900px) { .whole { display: flex; flex-direction: column; min-height: 0; } .whole-in { display: contents; } .whole-t { order: 0; padding: 48px 20px 0; } .whole-map { order: 1; position: static; height: 46svh; } .whole-ctl { order: 2; position: static; margin: 0 20px; justify-content: space-between; gap: 6px; } .whole-s { order: 3; padding: 26px 20px 44px; } .whole-s ol { width: 100%; } .whole-ctl .speed .opt { padding: 0 6px; font-size: 14px; } .whole-ctl .speed .opt:nth-last-child(-n+2) { display: none; } .whole-ctl .ghost { display: none; } }
.sg { background: #5c5c5c url("/asphalt.webp") 0 0 / 420px; color: #fff; overflow: clip; --step: calc((100vw - 250px) / 11.4); --len: calc(var(--step) * 2.02); }
.sg-road { position: relative; height: calc(var(--len) * 1.36 + 200px); min-height: 440px; } .sg-road::before, .sg-road::after { content: ""; position: absolute; left: 0; right: 0; height: 7px; background: #f3f4ee; } .sg-road::before { top: 26px; } .sg-road::after { bottom: 26px; }
.sg-h { position: absolute; left: max(40px, calc((100vw - 1320px) / 2 + 40px)); top: 50%; transform: translateY(-50%); z-index: 1; font-size: clamp(26px, 4vw, 60px); white-space: nowrap; }
.sg-c { position: absolute; right: calc(110px + var(--i) * var(--step)); width: calc(var(--len) * .86); height: calc(var(--len) * .5); } .sg-c.a { bottom: 74px; } .sg-c.b { top: 74px; }
.sg-img { position: absolute; left: 50%; top: 50%; width: calc(var(--len) * .5); height: var(--len); transform: translate(-50%, -50%) rotate(90deg); transition: transform 700ms cubic-bezier(.3, 0, .1, 1); } .sg-img img { width: 100%; height: 100%; display: block; }
.sg-c:hover .sg-img, .sg-c:focus-visible .sg-img { transform: translate(calc(-50% + 26px), -50%) rotate(90deg); }
.sg-slot { position: absolute; right: -9px; top: 8%; bottom: 8%; width: 34px; border: 5px solid #f3f4ee; border-left: 0; }
.sg-c b { position: absolute; left: 10%; top: 100%; font-weight: 650; font-size: 16.5px; white-space: nowrap; } .sg-c.b b { top: auto; bottom: 100%; } .sg-c:hover b { color: var(--pit); }
.sg-line { position: absolute; right: 26px; top: 33px; bottom: 33px; width: 40px; background: conic-gradient(#f3f4ee 25%, #212121 0 50%, #f3f4ee 0 75%, #212121 0) 0 0 / 20px 20px; }
@media (max-width: 900px) { .sg { --step: 96px; --len: 196px; } .sg-road { height: calc(var(--step) * 11 + 290px); } .sg-road::before, .sg-road::after { top: 0; bottom: 0; height: auto; width: 6px; } .sg-road::before { left: 12px; right: auto; } .sg-road::after { right: 12px; left: auto; } .sg-h { left: 34px; top: 40px; transform: none; } .sg-line { left: 18px; right: 18px; top: 96px; bottom: auto; width: auto; height: 30px; background-size: 15px 15px; }
  .sg-c, .sg-c.a, .sg-c.b { right: auto; bottom: auto; top: calc(158px + var(--i) * var(--step)); width: 98px; height: 172px; } .sg-c.a { left: 34px; } .sg-c.b { left: auto; right: 34px; } .sg-img, .sg-c:hover .sg-img, .sg-c:focus-visible .sg-img { transform: translate(-50%, -50%); } .sg-slot { left: 4px; right: 4px; top: -9px; bottom: auto; width: auto; height: 26px; border: 5px solid #f3f4ee; border-bottom: 0; } .sg-c b, .sg-c.b b { top: 6px; bottom: auto; left: calc(100% + 8px); } .sg-c.b b { left: auto; right: calc(100% + 8px); } }
.fr { background: var(--bg); padding-bottom: 64px; } .fr p { margin-top: 10px; max-width: 34em; font-size: 17px; color: var(--muted); }
.fr-road { position: relative; height: clamp(230px, 25vw, 380px); margin-bottom: 48px; background: #5c5c5c url("/asphalt.webp") 0 0 / 420px; overflow: clip; --len: clamp(210px, 23vw, 350px); animation: fr-go 1.1s linear infinite; } @keyframes fr-go { to { background-position: -420px 0; } } @media (prefers-reduced-motion: reduce) { .fr-road { animation: none; } }
.fr-road::before { content: ""; position: absolute; inset: auto 0 14px; height: 6px; background: #f3f3f0; } .fr-road::after { content: ""; position: absolute; left: 0; right: 0; top: 50%; height: 6px; margin-top: -3px; background: linear-gradient(90deg, #f3f3f0 45%, transparent 0) 0 0 / 210px; animation: fr-dash .55s linear infinite; } @keyframes fr-dash { to { background-position: -210px 0; } } @media (prefers-reduced-motion: reduce) { .fr-road::after { animation: none; } }
.fr-car { position: absolute; width: var(--len); height: calc(var(--len) * .5); animation: fr-duel 7s ease-in-out infinite alternate; } .fr-car.a { left: 44%; top: 3%; } .fr-car.b { left: 40%; bottom: 3%; animation-delay: -3.5s; animation-duration: 8.6s; } @keyframes fr-duel { from { transform: translateX(-70px); } to { transform: translateX(70px); } }
.fr-car img { position: absolute; left: 50%; top: 50%; width: calc(var(--len) * .5); height: var(--len); transform: translate(-50%, -50%) rotate(90deg); } .fr-car b { position: absolute; right: calc(100% + 10px); top: 50%; transform: translateY(-50%); padding: 4px 11px 5px; border-radius: 8px; background: var(--pit); font-size: 16px; font-weight: 680; white-space: nowrap; } .fr-car.b b { background: #fff; }
.friends { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 24px 56px; align-items: end; }
.friends form { display: grid; gap: 7px; font-weight: 560; } .friends form div { display: flex; gap: 8px; } .friends input { width: 128px; letter-spacing: .1em; font-weight: 640; }
@media (max-width: 1100px) { .friends { grid-template-columns: minmax(0, 1fr); justify-items: start; } }
.eng { background: var(--s1); } .eng .h2 { max-width: 17em; }
.eng-t { width: 100%; border-collapse: collapse; margin: 44px 0 36px; table-layout: fixed; } .eng-t th { text-align: left; font-weight: 560; padding: 0 30px 12px 0; vertical-align: bottom; line-height: 1.35; } .eng-t thead th { color: var(--muted); font-size: 15px; } .eng-t th:first-child { width: 23%; }
.eng-t tbody th, .eng-t td { padding: 13px 30px 13px 0; border-top: 1px solid var(--line-2); font-size: 19px; vertical-align: middle; } .eng-t td div { display: flex; align-items: center; gap: 12px; } .eng-t i { height: 26px; background: #c3c3c3; border-radius: 0 4px 4px 0; flex: 0 1 auto; } .eng-t b { font-weight: 600; } .eng-t .me th, .eng-t .me b { font-weight: 700; } .eng-t .me i { background: var(--text); }
.eng-l { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 24px 80px; align-items: end; } .eng-l p { max-width: 46em; font-size: 17px; color: var(--muted); } .eng-l > div { display: flex; gap: 22px; align-items: center; flex-wrap: wrap; }
@media (max-width: 900px) { .eng-l { grid-template-columns: minmax(0, 1fr); } .eng-t { margin-top: 28px; } .eng-t th:first-child { width: 31%; } .eng-t thead th { font-size: 13px; } .eng-t tbody th, .eng-t td { font-size: 15px; padding-right: 10px; } .eng-t i { height: 18px; } .eng-t td div { gap: 7px; } }
`;
