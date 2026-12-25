// What BOX-1 is thinking, in the open: why it made a call, who it had in mind,
// where it thinks the car will finish, and what it expects if the stop came at
// another time. Everything here is worked out in the browser.
import { useEffect, useMemo, useRef, useState } from "react";
import type { RacePack } from "../shared/types";
import { rivals, why } from "../shared/box2";
import { liveTyreModel } from "../shared/tyre";
import type { Ask, Guess } from "./guess.worker";
import { type AiCall, type Brain, ordinal, think } from "./lib";
import { Info } from "./components";

export const pct = (p: number) => (p < .01 ? "under 1%" : p > .99 ? "over 99%" : `${Math.round(p * 100)}%`);
const times = (t: number) => (t >= 1 ? `×${t < 9.95 ? t.toFixed(1) : Math.round(t)}` : `÷${1 / t < 9.95 ? (1 / t).toFixed(1) : Math.round(1 / t)}`);

/** The rivals that move this call: each is taken off the track in turn, and BOX-1 is asked again. */
export function useRivals(pack: RacePack, model: Brain, lap: number, ci: number, on = true) {
  return useMemo(() => {
    if (!on || lap < 1 || lap >= pack.laps - 1) return [];
    const r = rivals(model, pack, lap, liveTyreModel(pack, lap), ci).slice(0, 5), top = Math.abs(r[0]?.change ?? 0); return top < .002 ? [] : r.filter((x) => Math.abs(x.change) > Math.max(.001, top * .12)).map((x) => ({ ...x, weight: Math.abs(x.change) / top }));
  }, [pack, model, lap, ci, on]);
}

export function Mind({ pack, model, call, ci }: { pack: RacePack; model: Brain; call: AiCall; ci: number }) {
  const { lap, car } = call, y = useMemo(() => why(model, think(pack, model, lap).grid, ci), [pack, model, lap, ci]), top = (y?.reasons ?? []).filter((r) => Math.abs(r.effect) > .08).slice(0, 4), most = Math.max(1.2, ...top.map((r) => Math.abs(r.effect)));
  return (
    <div className="mind">
      {top.length > 0 && <><h3>Why<Info title="How this is worked out">Each reason is swapped for what's normal in Formula 1, in every combination, to see how far the answer moves. ×2 means it doubles the odds of a stop; ÷2 halves them. Together they explain the whole answer.</Info></h3>
        <ul className="mind-why">{top.map((r) => <li key={r.id}><span>{r.label}</span><i><b className={r.effect > 0 ? "up" : ""} style={r.effect > 0 ? { left: "50%", width: `${r.effect / most * 50}%` } : { right: "50%", width: `${-r.effect / most * 50}%` }} /></i><em className="num">{times(r.times)}</em></li>)}</ul>
        <p className="mind-ax"><span>Stay out</span><span>Stop</span></p></>}
      <h3>Where it thinks this ends</h3>
      <dl className="mind-odds"><div><dt>Win</dt><dd className="num">{pct(car.win)}</dd></div><div><dt>Podium</dt><dd className="num">{pct(car.podium)}</dd></div><div><dt>Likely finish</dt><dd className="num">{ordinal(Math.max(1, Math.round(car.finish)))}</dd></div></dl>
      <WhatIf pack={pack} model={model} lap={lap} ci={ci} />
    </div>
  );
}

let hand: Worker | null = null, asked = 0;
/** Asks the simulator in the background. */
const guess = (q: Omit<Ask, "id">) => new Promise<Guess>((ok) => { hand ??= new Worker(new URL("./guess.worker.ts", import.meta.url), { type: "module" }); const id = ++asked, on = (e: MessageEvent<Guess>) => { if (e.data.id !== id) return; hand!.removeEventListener("message", on); ok(e.data); }; hand.addEventListener("message", on); hand.postMessage({ id, ...q } satisfies Ask); });

/** "Stop now, or later?" Plays the rest of the race out a few hundred times for each choice. */
function WhatIf({ pack, model, lap, ci }: { pack: RacePack; model: Brain; lap: number; ci: number }) {
  const [busy, setBusy] = useState(false), [r, setR] = useState<{ lap: number; rival: string | null; g: Guess } | null>(null), who = `${pack.id}.${ci}`, live = useRef(who); live.current = who;
  useEffect(() => { setR(null); setBusy(false); }, [who]);
  const ask = async () => {
    const g = think(pack, model, lap).grid, i = g.ci.indexOf(ci), me = g.state[i], ahead = i > 0 && me && g.state[i - 1].x != null && me.x - g.state[i - 1].x < 6 ? g.ci[i - 1] : null;
    setBusy(true); const q = await guess({ race: pack.id, lap, ci, rival: ahead }); if (live.current !== who) return; setBusy(false); setR({ lap, rival: ahead == null ? null : pack.cars[ahead].code, g: q });
  };
  if (!r) return <button className="btn ghost sm" disabled={busy || pack.laps - lap < 4} onClick={ask}>{busy ? "Playing it out…" : "What if it stopped now, or later?"}</button>;
  const o = r.g.options, best = o.reduce((a, b) => (b.finish < a.finish ? b : a), o[0]), close = o.length < 2 || Math.max(...o.map((x) => x.finish)) - best.finish < .25, d = r.g.duel;
  return (
    <div className="mind-if">
      <h3>A guess, from lap {r.lap}<Info title="Why only a guess">BOX-1 plays the rest of the race out 300 times for each choice, with traffic, safety cars and other teams' stops. It only knows what had happened by lap {r.lap}. On the test season we couldn't prove these comparisons help, so take them as a second opinion.</Info></h3>
      {o.length > 0 && <table><thead><tr><th>Stop on</th><th>Podium</th><th>Likely finish</th></tr></thead><tbody>{o.map((x) => <tr key={x.lap} className={!close && x === best ? "best" : ""}><th className="num">Lap {x.lap}</th><td className="num">{pct(x.podium)}</td><td className="num">{x.finish.toFixed(1)}</td></tr>)}</tbody></table>}
      <p>{!o.length ? "It couldn't play this one out." : close ? "Too close to call: the timing hardly matters here." : `Lap ${best.lap} looks best.`} {d && r.rival && <>Against {r.rival}, just ahead: stop first and it comes out in front {pct(d.first)} of the time; let {r.rival} stop first and that's {pct(d.last)}.</>}</p>
      {lap !== r.lap && <button className="link" disabled={busy} onClick={ask}>{busy ? "Playing it out…" : "Ask again now"}</button>}
    </div>
  );
}

export const MIND_CSS = `
.mind { margin-top: 18px; display: grid; gap: 10px; } .mind h3 { font-size: 15.5px; font-weight: 640; letter-spacing: -.015em; display: flex; gap: 7px; align-items: center; } .mind > h3:not(:first-child) { margin-top: 10px; }
.mind-why { list-style: none; margin: 0; padding: 0; display: grid; gap: 7px; font-size: 14.5px; } .mind-why li { display: grid; grid-template-columns: 112px minmax(0, 1fr) 40px; gap: 10px; align-items: center; } .mind-why i { position: relative; height: 10px; background: linear-gradient(rgb(255 255 255 / .5), rgb(255 255 255 / .5)) 50% 0 / 1.5px 100% no-repeat; } .mind-why b { position: absolute; top: 0; bottom: 0; background: #97989a; border-radius: 2px; } .mind-why b.up { background: var(--pit); } .mind-why em { font-style: normal; text-align: right; color: #d2d2d0; }
.mind .mind-ax { display: flex; justify-content: space-between; margin: -3px 50px 0 122px; font-size: 12.5px; color: #a5a5a3; min-height: 0; line-height: 1.3; }
.mind-odds { display: grid; grid-template-columns: auto auto auto; justify-content: space-between; gap: 6px 14px; margin: 0; } .mind-odds dt { font-size: 13.5px; color: #cecece; } .mind-odds dd { margin: 0; font-size: 23px; font-weight: 700; letter-spacing: -.035em; white-space: nowrap; }
.mind .btn { margin-top: 8px; width: 100%; --edge: rgb(255 255 255 / .4); }
.mind-if { margin-top: 6px; display: grid; gap: 8px; } .mind-if table { width: 100%; border-collapse: collapse; font-size: 14.5px; } .mind-if th { text-align: left; font-weight: 540; } .mind-if thead th { font-size: 13px; color: #a5a5a3; font-weight: 480; } .mind-if td, .mind-if thead th:not(:first-child) { text-align: right; } .mind-if tbody tr { border-top: 1px solid rgb(255 255 255 / .16); } .mind-if tbody th, .mind-if td { padding: 6px 0; } .mind-if .best { color: var(--pit); font-weight: 640; } .mind-if p { margin: 0; min-height: 0; font-size: 14.5px; } .mind-if .link { color: #fff; font-size: 14.5px; justify-self: start; }
`;
