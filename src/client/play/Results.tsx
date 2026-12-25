import { useEffect, useMemo, useRef, useState } from "react";
import type { Compound, RacePack } from "../../shared/types";
import { COMPOUND_NAME } from "../../shared/types";
import { realStrategy, simulate, type SimResult, type Strategy } from "../../shared/sim";
import { fmtDelta, Link, ordinal, shortName, useAsync, useMedia } from "../lib";
import { DARK, Info, StintBar, useRoom } from "../components";
import { shortTeam } from "../teams";
import { roomFor } from "../three/livery";
import { RoomView } from "../three/RoomView";
import { savedName, saveName } from "./me";
import { bestChange } from "./moments";
import { Rematch, type RoomCtx, Series } from "./RoomPanel";

interface Line { key: string; name: string; color: string; stops: Strategy["stops"]; r: SimResult; you?: boolean }
const time = (r: SimResult) => (r.legal ? r.time : 1e9);

export function Results({ pack, ci, stops, ai, onRestart, room, me }: { pack: RacePack; ci: number; stops: Strategy["stops"]; ai: Strategy["stops"]; onRestart?: () => void; room?: RoomCtx; me?: string }) {
  const car = pack.cars[ci], colour = roomFor(car.team), phone = useMedia("(max-width: 900px)"), title = useRef<HTMLHeadingElement>(null); useRoom(DARK);
  useEffect(() => { scrollTo({ top: 0, behavior: "instant" as ScrollBehavior }); title.current?.focus({ preventScroll: true }); }, []);
  const x = useMemo(() => {
    const sim = (s: Strategy["stops"]) => simulate(pack, ci, { stops: s }), real = realStrategy(pack, ci);
    const you: Line = { key: "you", name: "You", color: "#ffc800", stops, r: sim(stops), you: true }, box: Line = { key: "ai", name: "BOX-1", color: "#ffffff", stops: ai, r: sim(ai) };
    const friends: Line[] = (room?.players ?? []).filter((p) => p.pid !== me).map((p) => ({ key: p.pid, name: p.name, color: p.color, stops: p.stops, r: sim(p.stops) }));
    return { you, box, friends, real: { key: "real", name: shortTeam(car.team), color: "#cecece", stops: real.stops, r: simulate(pack, ci, real) } as Line, better: bestChange(pack, ci, { stops }, (s) => simulate(pack, ci, s)) };
  }, [pack, ci, stops, ai, room?.players.length]);
  const { you, box, friends, real, better } = x, rivals = friends.length ? friends : [box], best = rivals.reduce((a, b) => (time(b.r) < time(a.r) ? b : a)), d = time(you.r) - time(best.r), tie = Math.abs(d) < .05;
  const beatBox = you.r.legal && time(you.r) < time(box.r) - .05, beatReal = you.r.legal && time(you.r) < time(real.r) - .05;
  const head = !you.r.legal ? "Disqualified" : tie ? `Level with ${best.name}` : d < 0 ? (friends.length > 1 ? "You won the room" : `You beat ${best.name}`) : `${best.name} beat you`;
  const margin = you.r.legal && best.r.legal && !tie ? `by ${Math.abs(d).toFixed(1)} seconds` : "";
  const was = car.result.pos ? `${shortTeam(car.team)} really finished ${ordinal(car.result.pos)}.` : `${shortTeam(car.team)} didn't finish.`;
  const why = !you.r.legal ? (/60/.test(you.r.note ?? "") ? "You asked one set of tyres to do more than 60 laps. They'd have been string by the end." : "You only used one type of tyre. In a dry race the rules want two, so you needed at least one stop.")
    : `You finished ${ordinal(you.r.finishPos)}. ${was}${friends.length && !best.r.legal ? ` ${best.name} was disqualified for using only one type of tyre.` : ""}${friends.length ? (beatBox ? " You beat BOX-1 too." : "") : beatReal && beatBox ? " You beat both of them. Screenshot this." : beatReal ? " You did beat the real team, though, and they do this for a living." : ""}`;
  const lines = [you, ...friends.slice(0, 3), box];
  return (
    <div>
      <style>{CSS}</style>
      <section className="room shade res" data-room style={{ ["--room" as any]: DARK, ["--on" as any]: "#fff", ["--team" as any]: colour }}>
        <RoomView car={{ team: car.team, code: car.code, n: car.n, tyre: (stops[stops.length - 1]?.cmp ?? "M") as Compound }} shot="hero" offset={phone ? [0, .26] : [.21, .04]} zoom={phone ? 1.02 : .94} label={`${car.name}'s car after the race. Drag to turn it.`} />
        <div className="wrap res-in"><div className="fade-in">
          <p className="res-at">{shortName(pack.name)} {pack.year}, {car.name}</p>
          <h1 className="h1" ref={title} tabIndex={-1}>{head.split("BOX-1").flatMap((x, i) => (i ? [<span key={i} className="nowrap">BOX-1</span>, x] : [x]))}</h1>
          {margin && <p className="res-by">{margin}</p>}
          <p className="lead">{why}</p>
          {room && <Series room={room} me={me!} />}
          <div className="res-go">{room ? <Rematch room={room} race={pack.id} /> : <><button className="btn big pit" onClick={onRestart}>Race it again</button><Link to="/play" className="btn big ghost">Another race</Link></>}</div>
        </div></div>
      </section>
      <section className="section res-b"><div className="wrap">
        <div className="res-two">
          <div>
            <h2 className="h2">Where it was won</h2>
            <p className="lead">Everyone here drove the same car, just with different stops. The flat line is what {shortTeam(car.team)} really did, and up is ahead of them. A line drops when that car pits, and climbs when the real one does.<Info title="How it's scored">It starts from the real car's race time and adjusts it lap by lap for the difference in tyres, and for the cost of each stop: less under a safety car, nothing under a red flag. It ignores traffic, so don't start an argument over a second or two.</Info></p>
          </div>
          {better && better.gain > 1 && <div className="res-tip"><b>{you.r.legal ? "The one that got away" : "What would have saved it"}</b><p>{cap(better.text)}{you.r.legal ? <> would have been worth {better.gain.toFixed(1)} seconds{better.pos !== you.r.finishPos ? <> and {ordinal(better.pos)} place</> : null}.</> : <> would have made it legal, and you'd have finished {ordinal(better.pos)}.</>}</p></div>}
          {better && better.gain <= 1 && you.r.legal && <div className="res-tip"><b>Nothing to add</b><p>I tried every single change to your strategy and none was worth more than a second. Annoyingly good.</p></div>}
        </div>
        <Chart pack={pack} lines={lines} zero={shortTeam(car.team)} />
        <div className="res-rows">{[...lines, real].sort((a, b) => time(a.r) - time(b.r)).map((l) => <div key={l.key} className="res-row"><i style={{ background: l.color }} /><b>{l.name}{l.key === "real" && <small>what really happened</small>}</b><StintBar pack={pack} ci={ci} stops={l.stops} /><span className="num">{l.r.legal ? ordinal(l.r.finishPos) : "Disqualified"}</span><span className="num dim">{l.key === "real" ? "" : fmtDelta(l.r.delta)}</span></div>)}</div>
        <p className="res-more"><Link className="link" to={`/watch/${pack.id}?driver=${car.code}`}>Watch the real race</Link></p>
      </div></section>
      {!room && <Board pack={pack} code={car.code} stops={stops} ok={you.r.legal} />}
    </div>
  );
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Seconds ahead of (up) or behind (down) the real car after every lap. */
function Chart({ pack, lines, zero }: { pack: RacePack; lines: Line[]; zero: string }) {
  const phone = useMedia("(max-width: 720px)"), [at, setAt] = useState<number | null>(null), W = phone ? 380 : 1200, H = phone ? 300 : 380, L = phone ? 34 : 48, R = phone ? 62 : 104, T = 18, B = 34, N = Math.max(...lines.map((l) => l.r.cum.length));
  const all = lines.flatMap((l) => l.r.cum.map((v) => -v)), hi = Math.max(2, ...all), lo = Math.min(-2, ...all), pad = (hi - lo) * .07, x = (l: number) => L + (l / N) * (W - L - R), y = (v: number) => T + ((hi + pad - v) / (hi - lo + pad * 2)) * (H - T - B);
  const step = [1, 2, 5, 10, 20, 50].find((s) => (hi - lo) / s <= 6) ?? 100, ticks: number[] = []; for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v);
  // end labels never overlap: push them apart, keeping their order
  const ends = lines.map((l) => ({ l, y: y(-(l.r.cum[l.r.cum.length - 1] ?? 0)) })).sort((a, b) => a.y - b.y); ends.forEach((e, i) => { if (i && e.y - ends[i - 1].y < 19) e.y = ends[i - 1].y + 19; });
  const over = ends.length ? Math.max(0, ends[ends.length - 1].y - (H - B)) : 0; ends.forEach((e) => (e.y -= over));
  const move = (e: React.PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(), l = Math.round((((e.clientX - r.left) / r.width) * W - L) / ((W - L - R) / N)); setAt(l >= 1 && l <= N ? l : null); };
  return (
    <figure className="res-fig">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Seconds ahead of the real ${zero} car after each lap. ${lines.map((l) => `${l.name} ended ${fmtDelta(l.r.delta)}`).join(", ")}. A minus means faster.`} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}>
        {[...pack.status].map((s, i) => s !== "G" && i < N && <rect key={i} x={x(i)} y={T} width={(W - L - R) / N + .5} height={H - T - B} fill={s === "R" ? "#ff5566" : "#ff9d1a"} opacity=".18" />)}
        {ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#fff" opacity={v === 0 ? .55 : .1} /><text x={L - 9} y={y(v) + 4} textAnchor="end">{v > 0 ? `+${v}` : v < 0 ? `−${-v}` : "0"}</text></g>)}
        {[1, ...[10, 20, 30, 40, 50, 60, 70].filter((l) => l < N - 3), N].map((l) => <text key={l} x={x(l)} y={H - 10} textAnchor="middle">{l === 1 ? "Lap 1" : l}</text>)}
        {[...lines].reverse().map((l) => <path key={l.key} d={`M${x(0)},${y(0)}` + l.r.cum.map((v, i) => `L${x(i + 1).toFixed(1)},${y(-v).toFixed(1)}`).join("")} fill="none" stroke={l.color} strokeWidth={l.you ? 4 : 2.5} strokeLinejoin="round" />)}
        {lines.map((l) => l.stops.filter((s) => s.lap <= N).map((s) => <circle key={`${l.key}${s.lap}`} cx={x(s.lap)} cy={y(-l.r.cum[s.lap - 1])} r={l.you ? 6 : 5} fill={l.color} stroke="#121314" strokeWidth="2" />))}
        {ends.map(({ l, y }) => <g key={l.key}><rect x={W - R + 9} y={y - 5} width="10" height="10" rx="3" fill={l.color} /><text x={W - R + 24} y={y + 5} className="nm">{l.name.slice(0, phone ? 5 : 11)}</text></g>)}
        {at && <line x1={x(at)} x2={x(at)} y1={T} y2={H - B} stroke="#fff" opacity=".5" />}
      </svg>
      <figcaption>{at ? <><b>Lap {at}</b>{lines.map((l) => l.r.cum[at - 1] != null && <span key={l.key}><i style={{ background: l.color }} />{l.name} {ahead(-l.r.cum[at - 1])}</span>)}</> : <span>Seconds ahead of the real {zero} car. {/[SVR]/.test(pack.status) ? "Shaded laps were under a safety car or red flag. " : ""}Dots are pit stops.</span>}</figcaption>
    </figure>
  );
}
const ahead = (v: number) => (Math.abs(v) < .05 ? "level" : `${Math.abs(v).toFixed(1)} s ${v > 0 ? "ahead" : "behind"}`);

function Board({ pack, code, stops, ok }: { pack: RacePack; code: string; stops: Strategy["stops"]; ok: boolean }) {
  const [name, setName] = useState(savedName), [sent, setSent] = useState<{ rank: number } | null>(null), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const lb = useAsync(() => fetch(`/api/leaderboard?race=${pack.id}&driver=${code}`).then((r) => r.json()).catch(() => null), [pack.id, code, sent]).data as { rows?: any[] } | null;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(""); saveName(name.trim());
    try { const r = await fetch("/api/score", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ race: pack.id, driver: code, name: name.trim(), stops }) }).then((r) => r.json()); if (!r.rank) throw new Error(r.error); setSent(r); } catch (x) { setErr(x instanceof Error && x.message ? x.message : "That didn't save. Try again."); } finally { setBusy(false); }
  };
  if (!ok && !lb?.rows?.length) return null;
  return (
    <section className="section lbd"><div className="wrap res-two">
      <div><h2 className="h2">{sent ? `You're ${ordinal(sent.rank)}.` : "Leaderboard"}</h2><p className="lead">{sent ? "The server replayed your stops to check the time, so no making it up." : `Everyone who has run ${code} in this race, fastest first.`}</p>
        {ok && !sent && <form onSubmit={submit}><input className="field" aria-label="Your name" placeholder="Your name" maxLength={16} value={name} onChange={(e) => setName(e.target.value)} /><button className="btn" disabled={busy || !name.trim()}>{busy ? "Saving…" : "Add my time"}</button></form>}{err && <p role="alert">{err}</p>}</div>
      {lb?.rows?.length ? <table className="t"><thead><tr><th>Name</th><th>Stops</th><th className="n">Finish</th><th className="n">Against the real car</th></tr></thead><tbody>{lb.rows.slice(0, 10).map((r, i) => <tr key={i}><td><b>{r.name}</b></td><td className="dim">{JSON.parse(r.stops).map((s: any) => `${s.lap} ${COMPOUND_NAME[s.cmp as Compound]}`).join(", ") || "None"}</td><td className="n">{ordinal(r.finish_pos)}</td><td className="n">{fmtDelta(r.delta)}</td></tr>)}</tbody></table> : <p className="lead">Nobody yet. Yours would be the first.</p>}
    </div></section>
  );
}

const CSS = `
.res { min-height: min(100svh, 860px); display: flex; } .res-in { position: relative; display: flex; align-items: center; padding-top: var(--nav); padding-bottom: 40px; pointer-events: none; } .res-in > div { max-width: min(600px, 44vw); } .res-in a, .res-in button { pointer-events: auto; }
.res .h1:focus { outline: none; } .res-at { font-weight: 560; margin-bottom: 14px; } .res-by { font-size: clamp(24px, 2.6vw, 36px); font-weight: 680; letter-spacing: -.035em; margin-top: 12px; line-height: 1.1; } .res .lead { margin-top: 20px; max-width: 24em; } .res .series { margin-top: 20px; }
.res-go { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; margin-top: 30px; } .rm-wait { font-weight: 580; }
.res-b { background: var(--text); color: #fff; } .res-b .lead, .res-b .dim { color: #cecece; } .res-two { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 28px 72px; align-items: start; } .res-two .lead { margin-top: 16px; }
.res-tip b { color: var(--pit); font-size: 22px; letter-spacing: -.03em; } .res-tip p { margin-top: 8px; font-size: 18px; color: #d2d2d0; line-height: 1.5; }
.res-fig { margin: 44px 0 0; } .res-fig svg { display: block; width: 100%; height: auto; touch-action: pan-y; } .res-fig text { fill: #cecece; font-size: 14px; font-family: var(--font); font-variant-numeric: tabular-nums; } .res-fig .nm { fill: #fff; font-weight: 620; font-size: 15px; }
.res-fig figcaption { min-height: 28px; margin-top: 8px; display: flex; gap: 4px 20px; flex-wrap: wrap; color: #cecece; font-size: 15px; font-variant-numeric: tabular-nums; } .res-fig figcaption b { color: #fff; } .res-fig figcaption i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 7px; }
.res-rows { margin-top: 40px; } .res-row { display: grid; grid-template-columns: 14px 160px minmax(0, 1fr) 100px 80px; gap: 16px; align-items: center; padding: 13px 0; border-top: 1px solid rgb(255 255 255 / .14); font-weight: 600; } .res-row > i { width: 14px; height: 14px; border-radius: 4px; } .res-row b { font-size: 17px; line-height: 1.25; } .res-row small { display: block; font-weight: 420; font-size: 13.5px; color: #cecece; } .res-row span { text-align: right; } .res-more { margin-top: 26px; }
.lbd form { display: flex; gap: 8px; margin-top: 24px; flex-wrap: wrap; } .lbd input { flex: 1; min-width: 180px; } .lbd [role=alert] { margin-top: 12px; color: var(--red); font-weight: 560; }
@media (min-width: 901px) and (max-width: 1320px) { .res .lead { max-width: 33vw; } }
@media (max-width: 900px) { .res { min-height: 660px; } .res-in > div { max-width: none; } .res-in { align-items: flex-start; padding-top: calc(var(--nav) + 14px); } .res .lead { margin-top: 12px; } .res-go { margin-top: 20px; } .res-go .btn.big { min-height: 56px; padding: 0 24px; font-size: 18px; } .res-two { grid-template-columns: minmax(0, 1fr); } .res-row { grid-template-columns: 14px minmax(0, 1fr) auto auto; gap: 8px 12px; } .res-row .stint { grid-column: 1 / -1; grid-row: 2; } .res-fig text { font-size: 12px; } .res-fig .nm { font-size: 13px; } .lbd table.t th, .lbd table.t td { padding-left: 6px; padding-right: 6px; font-size: 14px; } }
`;
