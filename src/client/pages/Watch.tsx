import { useEffect, useMemo, useRef, useState } from "react";
import type { RacePack } from "../../shared/types";
import { COMPOUND_NAME } from "../../shared/types";
import { realStrategy } from "../../shared/sim";
import { leaderLapAt, statusAt } from "../../shared/state";
import { type AgentStep, aiCall, type Brain, type AiCall, Link, loadModel, loadPack, ordinal, plural, raceTimeAt, shortName, streamPost, towerAt, useAsync, useClock, useFieldProbabilities, useKey } from "../lib";
import { Mind, MIND_CSS, pct, useRivals } from "../mind";
import { DARK, Info, Loading, Missing, Tower, TrackThumb, Tyre, useRoom } from "../components";
import { GAME_CSS } from "../play/Game";
import { msFor, Speed, useSpeed } from "../play/speed";
import { shortTeam } from "../teams";
import { CircuitView } from "../three/CircuitView";
import { roomFor } from "../three/livery";


export default function Watch({ id }: { id: number }) {
  const pack = useAsync(() => loadPack(id), [id]), model = useAsync(loadModel, []);
  if (pack.error || model.error) return <Missing title="That race isn't here">It may have been a mistyped link.</Missing>;
  if (!pack.data || !model.data) return <Loading />;
  return <Replay key={id} pack={pack.data} model={model.data} />;
}

const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
interface Item { key: string; lap: number; kind: "ai" | "real" | "flag"; text: string }
interface Question { id: number; q: string; lap: number; pending: boolean; steps: AgentStep[]; answer?: string; error?: boolean; model?: string }

function Replay({ pack, model }: { pack: RacePack; model: Brain }) {
  const qs = new URLSearchParams(location.search), [focus, setFocus] = useState(() => { const i = pack.cars.findIndex((c) => c.code === qs.get("driver")); return i >= 0 ? i : Math.max(0, pack.cars.findIndex((c) => c.result.pos === 1)); });
  const [speed, setSpeed] = useSpeed("pw-speed"), [follow, setFollow] = useState(false), start = Math.max(0, Number(qs.get("lap") ?? 0) - 1.5);
  const clock = useClock({ laps: pack.laps, msPerLap: msFor(speed), autoplay: true, startP: Math.min(start, pack.laps - 1) }), p = clock.p, t = raceTimeAt(pack, p), lap = Math.min(pack.laps, leaderLapAt(pack, t)), done = Math.floor(p), st = statusAt(pack, lap), over = p >= pack.laps;
  const car = pack.cars[focus], colour = roomFor(car.team); useRoom(DARK);

  // BOX-1 follows one car, deciding once per completed lap
  const memo = useRef({ focus: -1, calls: [] as (AiCall | null)[] }), last = Math.min(done, pack.laps - 2);
  const calls = useMemo(() => { const m = memo.current; if (m.focus !== focus) memo.current = { focus, calls: [] }; const a = memo.current.calls; for (let L = a.length + 1; L <= last; L++) a.push(aiCall(pack, model, L, focus)); return a.slice(0, Math.max(0, last)); }, [last, focus, pack, model]);
  const now = done < pack.laps - 1 ? calls[done - 1] ?? null : null, probs = useFieldProbabilities(pack, model, last);
  const stops = useMemo(() => realStrategy(pack, focus).stops, [pack, focus]), rows = towerAt(pack, t), me = rows.find((r) => r.ci === focus);
  const mates = useRivals(pack, model, last, focus, !over && !!now), links = useMemo(() => mates.map((m) => ({ from: `c${focus}`, to: `c${m.ci}`, weight: m.weight })), [mates, focus]);
  const map = useMemo(() => pack.cars.map((c, ci) => ({ key: `c${ci}`, ci, color: c.color, label: ci === focus || mates.some((m) => m.ci === ci) ? c.code : undefined, tone: ci === focus ? colour : undefined, size: ci === focus ? 1.6 : 1 })), [pack, focus, colour, mates]);
  const play = () => { if (over) clock.seek(0); clock.setPlaying(over || !clock.playing); };
  useKey((e) => { if (e.code === "Space" && !(e.target as HTMLElement).closest?.("button")) { e.preventDefault(); play(); } if (e.key === "ArrowRight") clock.seek(done + 1); if (e.key === "ArrowLeft") clock.seek(Math.max(0, p - done < .3 ? done - 1 : done)); });

  const log = useMemo(() => {
    const o: Item[] = [], word = { S: "Safety car", V: "Virtual safety car", R: "Red flag" } as Record<string, string>;
    for (let l = 2; l <= lap; l++) { const s = pack.status[l - 1], b = pack.status[l - 2]; if (s !== b) o.push({ key: `f${l}`, lap: l, kind: "flag", text: s === "G" ? "Racing again" : word[s] }); }
    stops.forEach((s) => s.lap <= done && o.push({ key: `r${s.lap}`, lap: s.lap, kind: "real", text: `${shortTeam(car.team)} pitted for ${COMPOUND_NAME[s.cmp]}s` }));
    calls.forEach((c, i) => c?.box && !calls[i - 1]?.box && o.push({ key: `a${c.lap}`, lap: c.lap + 1, kind: "ai", text: `BOX-1 said pit, for ${COMPOUND_NAME[c.compound]}s` }));
    return o.sort((a, b) => b.lap - a.lap || (a.kind === "ai" ? 1 : -1));
  }, [calls, done, lap, stops, pack, car]);

  return (
    <div className="game multi watch">
      <style>{GAME_CSS + CSS + MIND_CSS}</style>
      <header className="room gm-top" data-room style={{ ["--room" as any]: DARK, ["--on" as any]: "#fff", ["--team" as any]: colour }}>
        <div className="gm-lap"><span>{shortName(pack.name)} {pack.year}</span><b className="num">Lap {lap}<small> of {pack.laps}</small></b></div>
        <div className="wt-car"><b>{car.name}</b><span>{!me || me.out ? "Out of the race" : done < 1 ? `Starts ${ordinal(car.grid || pack.cars.length)}` : <>{ordinal(me.pos)}, on {me.age ? `${COMPOUND_NAME[me.cmp]}s ${plural(me.age, "lap")} old` : `new ${COMPOUND_NAME[me.cmp]}s`}</>}</span></div>
        <div className="gm-ctl"><button className="btn ghost sm" onClick={play}>{over ? "Replay" : clock.playing ? "Pause" : "Play"}</button><Speed value={speed} onChange={setSpeed} label="Replay speed" /></div>
      </header>
      <div className="gm-map">
        <CircuitView pack={pack} time={() => raceTimeAt(pack, clock.now())} cars={map} links={follow ? undefined : links} status={st} follow={follow ? `c${focus}` : null} pitch={46} fallback={<div className="gm-flat"><TrackThumb track={pack.track} size="100%" width={14} /></div>} />
        {st !== "G" && <div className={`gm-flag ${st}`}>{st === "S" ? "Safety car" : st === "V" ? "Virtual safety car" : "Red flag"}</div>}
        {mates.length > 0 && !over && <p className="wt-mates"><b>On its mind:</b> {mates.map((m) => pack.cars[m.ci].code).join(", ")}<Info title="On its mind">Each rival is taken off the track in turn, and BOX-1 is asked again. These are the ones that change its answer about {car.code}, most first.</Info></p>}
        <button className="btn sm gm-follow" onClick={() => setFollow((f) => !f)}>{follow ? "Whole circuit" : `Follow ${car.code}`}</button>
      </div>
      <aside className="gm-tower scroll"><p className="wt-tip">Pick a driver to follow.</p><Tower rows={rows} focus={focus} onFocus={setFocus} probs={probs} /></aside>
      <Strip pack={pack} calls={calls} stops={stops.map((s) => s.lap)} p={p} threshold={model.threshold} name={car.name} onSeek={clock.seek} now={over ? null : now} />
      <aside className="wt-side">
        <section className="wt-ai" aria-live="off">
          <h2>BOX-1{over ? "" : now ? (now.box ? " would pit" : " would stay out") : done < 1 ? " is watching" : " is done"}</h2>
          {now && !over ? <><div className="wt-bar" role="img" aria-label={`${pct(now.p)} chance of a stop`}><i style={{ width: `${Math.min(100, now.p * 200)}%` }} className={now.box ? "y" : ""} /><u style={{ left: `${model.threshold * 200}%` }} /></div>
            <p>{cap(pct(now.p))} chance of a stop this lap.<Info title="How to read this">Only about 1 lap in 40 has a stop, so even a likely one rarely passes 40%. BOX-1 calls a stop when it passes the white mark, at {Math.round(model.threshold * 100)}%.</Info> {now.box ? "It would fit" : now.car.later > .6 ? "It doesn't see one coming soon. Next tyre:" : `Most likely on laps ${now.car.window.from} to ${now.car.window.to}, for`} {COMPOUND_NAME[now.compound]} <Tyre c={now.compound} /></p>
            <Mind pack={pack} model={model} call={now} ci={focus} /></>
            : <p>{over ? `It called ${plural(calls.filter((c, i) => c?.box && !calls[i - 1]?.box).length, "stop")} for ${car.code}. ${shortTeam(car.team)} made ${stops.length}.` : "It decides once a lap, using only what the pit wall could know by then."}</p>}
          {over && <Link className="btn pit sm" to={`/play?race=${pack.id}&driver=${car.code}`}>Run this race yourself</Link>}
        </section>
        <Ask pack={pack} code={car.code} lap={Math.max(1, last)} call={now} />
        <section className="wt-log"><h3 className="h3">{car.name}'s race</h3>{log.length ? <ol>{log.map((i) => <li key={i.key} className={i.kind}><button onClick={() => { clock.seek(Math.max(0, i.lap - 1.2)); }} title="Go back to this lap"><span className="num">Lap {i.lap}</span>{i.text}</button></li>)}</ol> : <p className="dim">Stops and safety cars show up here as they happen.</p>}</section>
      </aside>
    </div>
  );
}

/** The scrubber is the data: one bar a lap for how likely BOX-1 thought a stop was. Nothing ahead of now is given away. */
function Strip({ pack, calls, stops, p, threshold, name, onSeek, now }: { now: AiCall | null; pack: RacePack; calls: (AiCall | null)[]; stops: number[]; p: number; threshold: number; name: string; onSeek: (v: number) => void }) {
  const el = useRef<HTMLDivElement>(null), N = pack.laps, done = Math.floor(p), at = (e: React.PointerEvent) => { const r = el.current!.getBoundingClientRect(); onSeek(Math.max(0, Math.min(N - .01, ((e.clientX - r.left) / r.width) * N))); };
  return (
    <section className="gm-deck wt-strip">
      <div className="wt-bars" ref={el} role="slider" tabIndex={0} aria-label={`Race position. Bars are BOX-1's chance of a stop for ${name}.`} aria-valuemin={1} aria-valuemax={N} aria-valuenow={Math.min(N, done + 1)} aria-valuetext={`Lap ${Math.min(N, done + 1)}`} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); at(e); }} onPointerMove={(e) => e.buttons && at(e)}>
        {Array.from({ length: N }, (_, i) => { const c = i > 0 ? calls[i - 1] : null, seen = i < done, k = now && !c ? i + 1 - now.lap - 1 : -1, f = k >= 0 ? now!.car.forecast[k] : undefined, w = now?.car.window; if (f != null && !seen) return <span key={i} className="fc"><i className={i + 1 >= w!.from && i + 1 <= w!.to ? "w" : ""} style={{ height: `${Math.max(5, Math.sqrt(Math.min(1, f / .4)) * 100)}%` }} /></span>; return <span key={i} className={`${seen && pack.status[i] !== "G" ? "sc" : ""}`}><i className={c?.box ? "y" : ""} style={{ height: c ? `${Math.max(5, Math.sqrt(Math.min(1, c.p / .4)) * 100)}%` : "5%", opacity: c ? 1 : .35 }} />{seen && stops.includes(i + 1) && <em />}</span>; })}
        <b style={{ left: `${(p / N) * 100}%` }} /><s style={{ bottom: `calc(20px + (100% - 20px) * ${Math.sqrt(threshold / .4)})` }} />
      </div>
      <div className="wt-key"><span><i style={{ background: "#ffffff" }} />Chance of a stop</span><span><i style={{ background: "#ffc800" }} />BOX-1 says pit</span><span><i className="fk" />What it sees coming</span><span><i className="dot" />Real stop</span><span className="end">Drag to move through the race</span></div>
    </section>
  );
}

/** An LLM with tools, for "why?". It only answers when someone asks. */
function Ask({ pack, code, lap, call }: { pack: RacePack; code: string; lap: number; call: AiCall | null }) {
  const [text, setText] = useState(""), [list, setList] = useState<Question[]>([]), busy = list[0]?.pending;
  const ask = (q: string) => {
    if (!q.trim() || busy) return; const id = Date.now(), upd = (f: (x: Question) => Question) => setList((l) => l.map((x) => (x.id === id ? f(x) : x))); setText(""); setList((l) => [{ id, q, lap, pending: true, steps: [] }, ...l.slice(0, 5)]);
    streamPost("/api/ask", { race_id: pack.id, lap, driver: code, question: q }, (ev, d) => { if (ev === "step") upd((x) => ({ ...x, steps: [...x.steps, d] })); if (ev === "final") upd((x) => ({ ...x, pending: false, answer: d.answer, model: d.source === "llm" ? String(d.model ?? "").replace("@cf/", "").replace(/^meta\//, "") : undefined, steps: d.trace?.length ? d.trace : x.steps })); if (ev === "error") upd((x) => ({ ...x, pending: false, error: true })); }).then(() => upd((x) => (x.pending ? { ...x, pending: false, error: true } : x))).catch(() => upd((x) => ({ ...x, pending: false, error: true })));
  };
  return (
    <section className="wt-ask">
      <h3 className="h3">Ask the engineer<Info title="The engineer">A language model that can look things up with nine tools: timing, tyre wear, the simulator and BOX-1. It only sees the race up to this lap. It explains; BOX-1 makes the calls.</Info></h3>
      <form onSubmit={(e) => { e.preventDefault(); ask(text); }}><input className="field" value={text} maxLength={200} placeholder={`Ask about ${code}`} aria-label="Your question" onChange={(e) => setText(e.target.value)} /><button className="btn" disabled={busy || text.trim().length < 3}>Ask</button></form>
      {!list.length && <div className="wt-sug">{[`Why does BOX-1 say ${call?.box ? "pit" : "stay out"}?`, "Who is a threat right now?", "How worn are the tyres?"].map((q) => <button key={q} className="link" onClick={() => ask(q)}>{q}</button>)}</div>}
      {list.map((x) => <div key={x.id} className="wt-qa"><b>{x.q}</b>{x.pending ? <p className="dim">{x.steps.length ? `Checking ${x.steps[x.steps.length - 1].name.replace(/_/g, " ")}…` : "Looking at the race…"}</p> : <p>{x.error ? "The engineer didn't answer. Try again in a minute." : x.answer}</p>}{!x.pending && x.steps.some((s) => s.kind === "tool") && <details><summary>What it looked up</summary><ul>{x.steps.filter((s) => s.kind === "tool").map((s, i) => <li key={i}>{s.name.replace(/_/g, " ")}{s.summary ? `: ${s.summary}` : ""}</li>)}</ul>{x.model && <small>{x.model}</small>}</details>}</div>)}
    </section>
  );
}

const CSS = `
.game.multi.watch { grid-template-columns: 318px minmax(0, 1fr) 340px; }
.wt-car { display: grid; line-height: 1.25; } .wt-car b { font-size: 22px; letter-spacing: -.03em; font-weight: 700; } .wt-tip { padding: 10px 14px 4px; font-size: 14.5px; color: var(--muted); }
.gm-deck.wt-strip { background: var(--text); color: #fff; border: 0; display: grid; gap: 10px; padding: 18px 24px 16px; min-height: 0; }
.wt-bars { position: relative; display: flex; gap: 2px; height: 92px; cursor: ew-resize; touch-action: none; border-radius: 4px; } .wt-bars > span { flex: 1; position: relative; padding-bottom: 20px; display: flex; align-items: flex-end; min-width: 0; } .wt-bars > span.sc { background: rgb(255 157 26 / .2); } .wt-bars i { width: 100%; background: #ffffff; border-radius: 2px 2px 0 0; } .wt-bars i.y { background: var(--pit); } .wt-bars em { position: absolute; left: 50%; bottom: 4px; width: 10px; height: 10px; margin-left: -5px; border-radius: 50%; background: #fff; }
.wt-bars > b { position: absolute; top: -5px; bottom: -2px; width: 3px; margin-left: -1.5px; border-radius: 2px; background: #fff; } .wt-bars > s { position: absolute; left: 0; right: 0; height: 1px; background: rgb(255 255 255 / .3); pointer-events: none; }
.wt-bars .fc i { background: none; border: 1.5px solid rgb(255 255 255 / .45); border-bottom: 0; } .wt-bars .fc i.w { border-color: var(--pit); background: rgb(255 200 0 / .22); } .wt-key i.fk { border: 1.5px solid var(--pit); background: rgb(255 200 0 / .22); }
.wt-mates { position: absolute; left: 18px; top: 16px; padding: 8px 14px 9px; border-radius: 10px; background: var(--s1); font-size: 15px; display: flex; gap: 6px; align-items: center; }
.wt-key { display: flex; gap: 6px 20px; flex-wrap: wrap; font-size: 14px; color: #cecece; } .wt-key span { display: inline-flex; gap: 7px; align-items: center; } .wt-key i { width: 11px; height: 11px; border-radius: 3px; } .wt-key .dot { border-radius: 50%; background: #fff; } .wt-key .end { margin-left: auto; }
.wt-side { grid-area: room; background: var(--s1); overflow-y: auto; scrollbar-width: thin; min-height: 0; } .wt-side > section { padding: 20px 22px; } .wt-side > section + section { border-top: 1px solid var(--line); }
.wt-ai { background: var(--ai); color: #fff; } .wt-ai h2 { font-size: 27px; font-weight: 740; letter-spacing: -.045em; line-height: 1.05; } .wt-ai p { margin-top: 10px; font-size: 15.5px; line-height: 1.5; min-height: 3em; } .wt-ai .btn { margin-top: 14px; } .wt-bar { position: relative; height: 12px; border-radius: 6px; background: rgb(255 255 255 / .2); margin-top: 16px; } .wt-bar i { display: block; height: 100%; min-width: 4px; border-radius: 6px; background: #fff; transition: width var(--move); } .wt-bar i.y { background: var(--pit); } .wt-bar u { position: absolute; top: -4px; bottom: -4px; width: 2px; background: #fff; }
.wt-ask .h3 { display: flex; align-items: center; gap: 7px; } .wt-ask form { display: flex; gap: 6px; margin-top: 12px; } .wt-ask input { flex: 1; width: 0; min-height: 44px; font-size: 16px; padding: 0 16px; } .wt-ask .btn { min-height: 44px; padding: 0 18px; font-size: 15px; } .wt-sug { display: grid; gap: 8px; justify-items: start; margin-top: 14px; font-size: 15px; } .wt-sug .link { text-align: left; font-weight: 480; }
.wt-qa { margin-top: 16px; font-size: 15px; line-height: 1.5; } .wt-qa p { margin-top: 4px; } .wt-qa details { margin-top: 6px; color: var(--muted); font-size: 14px; } .wt-qa summary { cursor: pointer; } .wt-qa ul { margin: 6px 0; padding-left: 18px; }
.wt-log ol { list-style: none; margin: 12px 0 0; padding: 0; } .wt-log li button { display: grid; grid-template-columns: 62px minmax(0, 1fr); gap: 8px; width: 100%; padding: 8px 0; border: 0; background: none; text-align: left; cursor: pointer; font-size: 15px; line-height: 1.4; } .wt-log li span { color: var(--dim); } .wt-log li.ai button { color: var(--ai); font-weight: 580; } .wt-log li.real button { font-weight: 580; } .wt-log p { margin-top: 8px; font-size: 15px; }
@media (max-width: 1180px) and (min-width: 901px) { .game.multi.watch { grid-template-columns: 270px minmax(0, 1fr) 290px; } }
@media (max-width: 900px) { .game.multi.watch { padding-bottom: 0; display: flex; flex-direction: column; } .watch .gm-tower { order: 5; } .watch .wt-side { overflow: visible; } .gm-deck.wt-strip { position: relative; border-radius: 0; box-shadow: none; padding: 16px; } .wt-bars { gap: 1px; height: 78px; touch-action: pan-y; } .wt-car { order: 3; width: 100%; display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; } .wt-car b { font-size: 18px; } .wt-key .end { display: none; } }
`;
