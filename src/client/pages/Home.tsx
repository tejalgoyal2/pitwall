import { useEffect, useMemo, useRef, useState } from "react";
import { statusAt } from "../../shared/state";
import { box1 } from "../../shared/box1";
import { features, FEATURES } from "../../shared/features";
import { liveTyreModel } from "../../shared/tyre";
import { aiCall, getJSON, Link, loadEval, loadModel, loadPack, navigate, raceTimeAt, towerAt, useAsync, useClock, useMedia } from "../lib";
import { Info, TrackThumb, Tyre, useRoom } from "../components";
import { CALLS } from "../calls";
import { DecisionWall } from "../wall";
import { RoomView } from "../three/RoomView";
import { CircuitView } from "../three/CircuitView";
import { inkOn, roomFor } from "../three/livery";
import type { Room } from "../three/room";
import { TEAMS } from "../teams";

const loadStats = () => getJSON<any>("/data/stats.json").catch(() => null);

export default function Home() {
  return <div><style>{CSS}</style><FirstCall /><Box1 /><WholeRace /><Grid /><Friends /><Engineers /></div>;
}

/** BOX-1's answer to the call on screen, computed and timed here. */
function useAnswer(c: (typeof CALLS)[number]) {
  const [r, setR] = useState<{ race: number; box: boolean; us: number } | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([loadPack(c.race), loadModel()]).then(([p, m]) => {
      if (!live) return; const ci = p.cars.findIndex((x) => x.code === c.code), a = aiCall(p, m, c.lap - 1, ci), f = features(p, c.lap - 1, ci, liveTyreModel(p, c.lap - 1)); if (!a || !f) return;
      const n = 3000; for (let i = 0; i < n; i++) box1(m, FEATURES, f.x); // let the browser compile it first
      const t = performance.now(); for (let i = 0; i < n; i++) box1(m, FEATURES, f.x); setR({ race: c.race, box: a.box, us: ((performance.now() - t) / n) * 1000 });
    }).catch(() => {});
    return () => { live = false; };
  }, [c]);
  return r?.race === c.race ? r : null;
}

// ============================================================ one real decision, playable at once
function FirstCall() {
  const [i, setI] = useState(0), [step, setStep] = useState<"ask" | "act" | "told">("ask"), [pick, setPick] = useState<"pit" | "stay" | null>(null), [score, setScore] = useState<boolean[]>([]);
  const c = CALLS[i], ai = useAnswer(c), room = useRef<Room | null>(null), phone = useMedia("(max-width: 900px)"), title = useRef<HTMLHeadingElement>(null);
  const colour = roomFor(c.team); useRoom(colour);
  const answer = async (p: "pit" | "stay") => {
    if (step !== "ask") return; setPick(p); setStep("act");
    const r = room.current, wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
    // the page never waits on the 3D: if the car isn't there yet, or is off screen, the answer still arrives
    if (r) await Promise.race([p === "pit" ? (r.shot("stop", 700), wait(380).then(() => r.stop(c.fit))) : (r.shot("side", 800), wait(200).then(() => r.leave()).then(() => { r.shot("hero", 10); return r.arrive(); })), wait(3400)]);
    setScore((s) => [...s, p === c.right]); setStep("told"); if (p === "pit") r?.shot("hero", 1100);
  };
  const next = async () => {
    const n = CALLS[(i + 1) % CALLS.length];
    setPick(null); setStep("ask"); setI((i + 1) % CALLS.length);
    room.current?.shot("hero", 600); void room.current?.setCar({ team: n.team, code: n.code, n: n.n, tyre: n.on }, "drive"); title.current?.focus({ preventScroll: true });
  };
  const good = pick === c.right, last = i === CALLS.length - 1, right = score.filter(Boolean).length, said = (x: "pit" | "stay") => (x === "pit" ? "Pit" : "Stay out");
  return (
    <section className="room first" data-room style={{ ["--room" as any]: colour, ["--on" as any]: inkOn(colour) }}>
      <RoomView car={{ team: c.team, code: c.code, n: c.n, tyre: c.on }} shot="hero" offset={phone ? [0, .235] : [.165, .085]} zoom={phone ? 1.12 : 1.02} onRoom={(r) => (room.current = r)} label={`${c.driver}'s car in its pit box. Drag to turn it.`} />
      <div className="wrap first-in">
        <div className="first-copy" aria-live="polite">
          {step !== "told" ? (
            <div key={`a${i}`} className={step === "act" ? "busy" : "fade-in"}>
              <h1 className="h1" ref={title} tabIndex={-1}>Pit, or stay&nbsp;out?</h1>
              <p className="lead first-lead"><b>{c.place} {c.year}, lap {c.lap} of {c.laps}.</b> You run {c.driver}'s race. {c.ask}</p>
              <div className="first-act">
                <button className="btn big pit" disabled={step === "act"} onClick={() => answer("pit")}>Pit</button>
                <button className="btn big ghost" disabled={step === "act"} onClick={() => answer("stay")}>Stay out</button>
              </div>
              <p className="first-ai"><span className="tag ai">BOX-1</span>{ai ? `Our AI has already decided. It took ${ai.us < 10 ? ai.us.toFixed(1) : Math.round(ai.us)} microseconds.` : "Our AI is deciding."}</p>
            </div>
          ) : (
            <div key={`b${i}`} className="fade-in">
              <h1 className="h1" ref={title} tabIndex={-1}>{good ? c.win : c.miss}</h1>
              <ul className="first-who">
                <li className="y"><span>You</span><b>{said(pick!)}</b></li>
                <li className="a"><span>BOX-1</span><b>{said(ai ? (ai.box ? "pit" : "stay") : c.box1)}</b></li>
                <li><span>{c.team}</span><b>{said(c.team_did)}</b></li>
              </ul>
              <p className="lead first-lead">{c.story}</p>
              <div className="first-act">
                {last ? <Link to="/play?race=9850&driver=PIA" className="btn big pit">Now run a whole race</Link> : <button className="btn big pit" onClick={next}>Next call</button>}
                {last ? <span className="first-score">You got {right} of {score.length} right. BOX-1 got {CALLS.filter((x) => x.box1 === x.right).length}.</span> : <Link to={`/play/solo?race=${c.race}&driver=${c.code}`} className="link">Run this whole race</Link>}
              </div>
            </div>
          )}
        </div>
        <p className="first-foot">Real Formula 1 races, and an AI that makes split-second pit calls. Beat it.</p>
      </div>
    </section>
  );
}

// ============================================================ the AI
function Box1() {
  return (
    <section className="section box1">
      <div className="wrap">
        <div className="whole-h"><h2 className="h1"><span className="nowrap">BOX-1</span> decides in microseconds.</h2>
          <p className="lead">It's the AI on this pit wall: a neural network we built and trained from scratch, inspired by Jev. It doesn't chat. It looks at the race and answers two questions, every lap, for every car. Pit or stay out? Which tyre?<Info title="Jev">Jev is a decision model by TypeSafe: instead of writing text, it picks from fixed answers and says how sure it is. BOX-1 borrows that idea, but the model, the code and the training data are our own.</Info></p></div>
        <DecisionWall />
      </div>
    </section>
  );
}

// ============================================================ the race as a model
function WholeRace() {
  const box = useRef<HTMLDivElement>(null), [near, setNear] = useState(false);
  useEffect(() => { const io = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { rootMargin: "500px" }); if (box.current) io.observe(box.current); return () => io.disconnect(); }, []);
  return (
    <section className="section whole" ref={box}>
      <div className="wrap whole-h">
        <h2 className="h2">Then run the whole race.</h2>
        <p className="lead">Every car goes where it really went, lap by lap. Except yours: the pit calls are up to you. BOX-1 runs the same car, and at the flag you see who would have finished higher.</p>
      </div>
      {near ? <Board /> : <div className="whole-map" />}
    </section>
  );
}
function Board() {
  const pack = useAsync(() => loadPack(9850), []).data;
  return pack ? <BoardIn pack={pack} /> : <div className="whole-map" />;
}
function BoardIn({ pack }: { pack: import("../../shared/types").RacePack }) {
  const clock = useClock({ laps: pack.laps, msPerLap: 7000, autoplay: true, startP: 5.2 }), [follow, setFollow] = useState(false);
  const lap = Math.min(pack.laps, Math.floor(clock.p) + 1), rows = towerAt(pack, raceTimeAt(pack, clock.p)).slice(0, 5), st = statusAt(pack, lap);
  useEffect(() => { if (clock.p >= pack.laps) { clock.seek(0); clock.setPlaying(true); } }, [clock.p >= pack.laps]);
  const cars = useMemo(() => pack.cars.map((c, ci) => ({ key: `c${ci}`, ci, color: c.color, label: c.code === "PIA" || c.code === "VER" ? c.code : undefined, size: c.code === "PIA" ? 1.35 : 1 })), [pack]);
  const pia = pack.cars.findIndex((c) => c.code === "PIA");
  return (
    <div className="wrap whole-w">
      <div className="whole-map"><CircuitView pack={pack} time={() => raceTimeAt(pack, clock.now())} cars={cars} status={st} follow={follow ? `c${pia}` : null} pitch={42} fallback={<div className="whole-flat"><TrackThumb track={pack.track} size="100%" width={14} /></div>} /></div>
      <aside className="whole-side">
        <div className="whole-lap"><span>Qatar 2025</span><b className="num">Lap {lap}</b>{st !== "G" && <span className="tag flag">Safety car</span>}</div>
        <ol>{rows.map((r) => <li key={r.key}><i style={{ background: r.color }} />{r.code}<Tyre c={r.cmp} /></li>)}</ol>
        <button className="btn ghost sm" onClick={() => setFollow((f) => !f)}>{follow ? "See the whole circuit" : "Follow Piastri"}</button>
        <Link to="/play/solo?race=9850&driver=PIA" className="btn sm">Run this race</Link>
      </aside>
    </div>
  );
}

// ============================================================ every car
function Grid() {
  return (
    <section className="grid-s">
      <div className="wrap grid-h"><h2 className="h2">Pick your car.</h2><Link to="/garage" className="link">Open the garage</Link></div>
      <div className="grid-row">
        {TEAMS.map((t) => (
          <button key={t.team} className="grid-c" style={{ background: roomFor(t.team), color: inkOn(roomFor(t.team)) }} onClick={() => navigate(`/garage?team=${encodeURIComponent(t.team)}`)}>
            <img src={`/cars/${t.slug}.webp`} alt="" loading="lazy" width={900} height={420} /><span>{t.short}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

// ============================================================ friends
function Friends() {
  const [code, setCode] = useState("");
  return (
    <section className="section fr">
      <div className="wrap friends">
        <div>
          <h2 className="h2">Same car, same race, one friend.</h2>
          <p className="lead" style={{ marginTop: 18 }}>Send a link and run the same car on one shared clock. You see each other's calls the moment they're made, and the better strategy wins. Then ask for a rematch.</p>
        </div>
        <div className="friends-act">
          <Link to="/play?with=friends" className="btn big">Invite a friend</Link>
          <form onSubmit={(e) => { e.preventDefault(); if (code.length === 5) navigate(`/play/room/${code}`); }}>
            <label htmlFor="code">Got a room code?</label>
            <div><input id="code" className="field" value={code} maxLength={5} placeholder="ABCDE" autoComplete="off" autoCapitalize="characters" spellCheck={false} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} /><button className="btn ghost" disabled={code.length !== 5}>Join</button></div>
          </form>
        </div>
      </div>
    </section>
  );
}

// ============================================================ for people who build things
function Engineers() {
  const e = useAsync(loadEval, []).data, s = useAsync(loadStats, []).data, h = e?.shadow?.["box-1"], r = e?.shadow?.["tyre-life"], v = e?.llmVariants?.[0];
  if (!h || !r) return null;
  return (
    <section className="section eng">
      <div className="wrap">
        <div className="eng-h"><h2 className="h2">Does <span className="nowrap">BOX-1</span> know what it's doing?</h2><p className="lead">It was tested on {h.event.stops} real pit stops from {e.testYear}, a season it never trained on. Everything below comes from that test, including where it falls short.</p></div>
        <dl className="eng-n">
          <div><dt>{Math.round(h.event.f1 * 100)} <small>vs {Math.round(r.event.f1 * 100)}</small></dt><dd>How well its calls match real teams, out of 100, against a simple tyre-age rule.<Info title="F1 score">It balances two things: how many real stops BOX-1 called, and how many of its calls were false alarms. Only about 1 lap in 40 has a stop, which makes high scores very hard.</Info></dd></div>
          {v && <div><dt>{h.msPerCall.toFixed(1)} ms</dt><dd>To read the race and decide, all in your browser. A 70-billion-parameter language model with the same tools took {(v.medianMs / 1000).toFixed(1)} seconds, and did no better on a small sample.</dd></div>}
          {s && <div><dt>{s.stops.toLocaleString()}</dt><dd>Real pit stops from {s.races} races behind it, rebuilt from raw timing data with its mistakes found and fixed.</dd></div>}
        </dl>
        <div className="eng-l"><Link to="/story" className="btn">How it works</Link><Link to="/lab" className="link">Full results and caveats</Link></div>
      </div>
    </section>
  );
}

const CSS = `
.first { height: 100svh; min-height: 660px; max-height: 1100px; }
.first-in { position: relative; height: 100%; display: flex; flex-direction: column; padding-top: var(--nav); padding-bottom: 30px; pointer-events: none; }
.first-copy { flex: 1; display: flex; align-items: center; padding-bottom: 4vh; }
.first-copy > div { max-width: 545px; pointer-events: auto; }
.first h1 { outline: none; font-size: clamp(50px, 6.9vw, 108px); }
.first-lead { margin-top: 24px; max-width: 35em; font-size: clamp(17px, 1.4vw, 20.5px); }
.first-lead b { color: var(--on); }
.first-act { display: flex; align-items: center; gap: 14px 20px; flex-wrap: wrap; margin-top: 32px; }
.first-ai { display: flex; gap: 10px; align-items: center; margin-top: 26px; font-weight: 540; } .busy { opacity: .0; transition: opacity 260ms; } .busy:has(.first-ai) { opacity: .12; }
.first-foot { max-width: 60em; font-weight: 520; }
.first-who { list-style: none; padding: 0; margin: 26px 0 0; display: flex; gap: 8px; flex-wrap: wrap; }
.first-who li { display: grid; gap: 0; padding: 10px 20px 12px; border-radius: 14px; background: #fff; color: var(--text); min-width: 116px; } .first-who .y { background: var(--pit); } .first-who .a { background: var(--ai); color: #fff; } .first-who span { font-size: 14px; } .first-who b { font-size: 20px; letter-spacing: -.025em; line-height: 1.25; }
.first-score { font-weight: 640; font-size: 18px; }
@media (max-width: 900px) {
  .first { min-height: 700px; } .first-in { padding-bottom: 20px; }
  .first-copy { align-items: flex-start; padding-top: 20px; }
  .first-lead { margin-top: 14px; font-size: 16.5px; line-height: 1.45; } .first-act { margin-top: 20px; gap: 10px 14px; } .first-act .btn.big { min-height: 60px; padding: 0 30px; font-size: 20px; } .first-ai { margin-top: 16px; font-size: 14.5px; line-height: 1.35; } .first-who { margin-top: 14px; gap: 6px; } .first-who li { padding: 7px 13px 9px; min-width: 0; } .first-who b { font-size: 17px; }
  .first-foot { font-size: 14.5px; line-height: 1.4; }
}
.box1 { background: var(--ai); color: #fff; } .box1 .lead { color: #e4e1ff; } .box1 .h1 { font-size: clamp(42px, 5.4vw, 78px); }
.whole { padding-bottom: 0; } .whole-flat { height: 100%; padding: 30px; }
.whole-h { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 20px 60px; align-items: end; }
.whole-w { display: grid; grid-template-columns: minmax(0, 1fr) 230px; gap: 24px; align-items: center; }
.whole-map { height: clamp(380px, 66vh, 700px); margin: 0 -10px; }
.whole-side { display: grid; gap: 12px; }
.whole-lap { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 10px; } .whole-lap > span:first-child { width: 100%; color: var(--muted); } .whole-lap b { font-size: 34px; letter-spacing: -.035em; line-height: 1.15; }
.whole-side ol { list-style: none; margin: 0 0 6px; padding: 0; } .whole-side li { display: flex; align-items: center; gap: 10px; padding: 7px 0; font-weight: 640; border-top: 1px solid var(--line-2); } .whole-side li i { width: 5px; height: 20px; border-radius: 3px; } .whole-side li .tyre { margin-left: auto; }
@media (max-width: 900px) { .whole-h, .whole-w { grid-template-columns: minmax(0, 1fr); } .whole-map { height: 56svh; margin: 0 -20px; } }
.grid-s { padding-top: clamp(72px, 9vw, 136px); }
.grid-h { display: flex; justify-content: space-between; align-items: baseline; gap: 20px; margin-bottom: 30px; }
.grid-row { display: flex; height: 340px; overflow-x: auto; scrollbar-width: none; scroll-snap-type: x proximity; }
.grid-c { position: relative; flex: 1 0 0; min-width: 78px; border: 0; padding: 0; cursor: pointer; overflow: hidden; transition: flex-grow 520ms cubic-bezier(.3, 0, .1, 1); }
.grid-c img { position: absolute; left: 50%; bottom: 62px; height: 200px; width: auto; max-width: none; transform: translateX(-50%); transition: transform 620ms cubic-bezier(.3, 0, .1, 1); }
.grid-c span { position: absolute; left: 16px; bottom: 16px; font-weight: 660; font-size: 16px; letter-spacing: -.02em; white-space: nowrap; }
.grid-c:hover, .grid-c:focus-visible { flex-grow: 5.2; } .grid-c:focus-visible { outline-offset: -5px; }
@media (max-width: 900px) { .grid-row { height: 270px; } .grid-c { flex: 0 0 76vw; scroll-snap-align: center; } .grid-c:hover { flex-grow: 0; } .grid-c img { height: 160px; bottom: 56px; } }
.fr { background: var(--pit); } .fr .lead, .fr label { color: #4a3d00; } .fr input.field { box-shadow: none; }
.friends { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 40px 90px; align-items: end; }
.friends-act { display: grid; gap: 26px; justify-items: start; }
.friends form { display: grid; gap: 8px; } .friends label { color: var(--muted); } .friends form div { display: flex; gap: 8px; } .friends input { width: 160px; letter-spacing: .14em; font-weight: 640; }
@media (max-width: 900px) { .friends { grid-template-columns: minmax(0, 1fr); } }
.eng { background: var(--s1); }
.eng-h { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 20px 60px; align-items: end; }
.eng-n { margin: 60px 0 44px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 40px 60px; }
.eng-n dt { font-weight: 720; font-size: clamp(46px, 5.2vw, 76px); line-height: 1; letter-spacing: -.05em; font-variant-numeric: tabular-nums; white-space: nowrap; } .eng-n dt small { font-size: .36em; font-weight: 520; letter-spacing: -.02em; color: var(--dim); }
.eng-n dd { margin: 14px 0 0; color: var(--muted); max-width: 34em; }
.eng-l { display: flex; gap: 26px; align-items: center; flex-wrap: wrap; }
@media (max-width: 900px) { .eng-h, .eng-n { grid-template-columns: minmax(0, 1fr); } .eng-n { margin: 40px 0; gap: 34px; } }
`;
