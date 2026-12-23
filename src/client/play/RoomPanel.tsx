import { useEffect, useRef } from "react";
import type { Strategy } from "../../shared/sim";
import { Link, loadIndex, plural, useAsync } from "../lib";

export interface RoomPlayer { pid: string; name: string; color: string; host: boolean; stops: Strategy["stops"]; online: boolean }
export interface ServerResult { pid: string; name: string; delta: number; finish: number; legal: boolean; note: string | null }
export interface FeedItem { id: number; pid: string; name: string; text: string; kind: "say" | "stop" | "join" }
export interface RoomCtx {
  feed: FeedItem[]; onSay: (k: number) => void; series: Record<string, number>; round: number; host: boolean;
  players: RoomPlayer[]; results?: ServerResult[]; onRematch: (race?: number) => void; next?: string;
}
/** Same list, same order as RADIO in worker/room.ts: only the index travels. */
export const RADIO = ["Box, box!", "Stay out", "Good call", "That's a mistake", "Undercut's on", "Push now", "Copy", "Tyres are gone"];

/** Who's ahead, what everyone has called, and a radio with fixed messages. */
export function RoomPanel({ room, me, standings, live }: { room: RoomCtx; me: string; live: boolean; standings: { pid: string; name: string; color: string; delta: number; stops: number }[] }) {
  const feed = useRef<HTMLDivElement>(null), best = Math.min(...standings.map((s) => s.delta));
  useEffect(() => { feed.current?.scrollTo({ top: 1e6 }); }, [room.feed.length]);
  return (
    <aside className="rp" aria-label="The room">
      <style>{CSS}</style>
      <h2 className="h3">The room</h2>
      <ol className="rp-st">{[...standings].sort((a, b) => a.delta - b.delta).map((s) => <li key={s.pid}><i style={{ background: s.color }} /><b>{s.name}</b><small>{plural(s.stops, "stop")}</small><span className="num">{s.delta - best < .05 ? "Ahead" : `+${(s.delta - best).toFixed(1)}`}</span></li>)}</ol>
      <div className="rp-feed scroll" ref={feed} aria-live="polite">
        {!room.feed.length && <p className="dim">Stops and radio messages show up here.</p>}
        {room.feed.map((f) => <p key={f.id} className={f.kind}><b>{f.pid === me ? "You" : f.name}</b> {f.text}</p>)}
      </div>
      <div className="rp-radio" role="group" aria-label="Radio messages">{RADIO.map((r, k) => <button key={r} className="chip" disabled={!live} onClick={() => room.onSay(k)}>{r}</button>)}</div>
    </aside>
  );
}

/** Wins so far, once anyone has one. */
export function Series({ room, me }: { room: RoomCtx; me: string }) {
  const rows = [...room.players].sort((a, b) => Number(b.pid === me) - Number(a.pid === me)); if (!rows.some((p) => room.series[p.pid])) return null;
  return <p className="series" aria-label="Series score"><style>{SERIES}</style>{rows.map((p) => <span key={p.pid}><b className="num">{room.series[p.pid] ?? 0}</b> {p.pid === me ? "You" : p.name}</span>)}</p>;
}

export function Rematch({ room, race }: { room: RoomCtx; race: number }) {
  const idx = useAsync(loadIndex, []).data;
  if (room.next) return <Link to={`/play/room/${room.next}`} className="btn big pit">Join the rematch</Link>;
  if (!room.host) return <p className="rm-wait">Waiting for {room.players.find((p) => p.host)?.name ?? "the host"} to start a rematch.</p>;
  const other = () => { const pool = idx?.filter((r) => r.id !== race) ?? []; const r = pool[Math.floor(Math.random() * pool.length)]; if (r) room.onRematch(r.id); };
  return <><button className="btn big pit" onClick={() => room.onRematch()}>Rematch</button><button className="btn ghost" disabled={!idx} onClick={other}>Rematch somewhere else</button></>;
}

const SERIES = `.series { display: flex; gap: 8px 22px; flex-wrap: wrap; font-weight: 580; font-size: 17px; } .series b { font-size: 26px; font-weight: 740; letter-spacing: -.04em; margin-right: 3px; }`;
const CSS = `
.rp { grid-area: room; background: var(--s1); border-left: 1px solid var(--line); padding: 20px 18px; display: flex; flex-direction: column; gap: 14px; min-height: 0; }
.rp-st { list-style: none; margin: 0; padding: 0; display: grid; gap: 9px; } .rp-st li { display: grid; grid-template-columns: 12px minmax(0, auto) 1fr auto; gap: 9px; align-items: center; } .rp-st i { width: 12px; height: 12px; border-radius: 4px; } .rp-st b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; letter-spacing: -.015em; } .rp-st small { color: var(--dim); font-size: 13.5px; white-space: nowrap; } .rp-st span { font-weight: 580; font-size: 15px; }
.rp-feed { flex: 1; min-height: 90px; display: flex; flex-direction: column; gap: 7px; font-size: 15px; line-height: 1.4; border-top: 1px solid var(--line); padding-top: 12px; } .rp-feed .stop, .rp-feed .join { color: var(--muted); } .rp-feed .say { align-self: flex-start; background: var(--s2); border-radius: 13px; padding: 7px 12px 8px; }
.rp-radio { display: flex; flex-wrap: wrap; gap: 6px; } .rp-radio .chip { min-height: 36px; padding: 0 12px; font-size: 14px; }
@media (max-width: 900px) { .rp { border: 0; margin-top: 8px; } .rp-feed { max-height: 190px; } .rp-radio .chip { min-height: 42px; } }
`;
