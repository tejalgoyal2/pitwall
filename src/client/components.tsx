import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { Compound, RacePack } from "../shared/types";
import { COMPOUND_COLOR, COMPOUND_NAME } from "../shared/types";
import { fmtGap, Link, type TowerRow, useLocation } from "./lib";
import { inkOn } from "./three/livery";

// ---------------------------------------------------------------- the room behind the nav
let roomColour: string | null = null; const roomSubs = new Set<() => void>(), rooms: { colour: string | null; ink?: string }[] = [];
function paintRoom() {
  roomColour = rooms[rooms.length - 1]?.colour ?? null; const h = document.documentElement.style;
  if (roomColour) { h.setProperty("--room", roomColour); h.setProperty("--on", rooms[rooms.length - 1]?.ink ?? inkOn(roomColour)); }
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", roomColour ?? "#f3f3f2"); roomSubs.forEach((f) => f());
}
/** The page behind every 3D garage. */
export const DARK = "#131415";
/** Floods the page's top section with a colour and lets the nav sit on it. The newest screen wins, whatever order React swaps them in. */
export function useRoom(colour: string | null, ink?: string) {
  const me = useRef<{ colour: string | null; ink?: string }>({ colour, ink }).current;
  useLayoutEffect(() => { me.colour = colour; me.ink = ink; if (!rooms.includes(me)) rooms.push(me); paintRoom(); }, [colour, ink, me]);
  useLayoutEffect(() => () => { const i = rooms.indexOf(me); if (i >= 0) rooms.splice(i, 1); paintRoom(); }, [me]);
}

// ---------------------------------------------------------------- brand
/** The mark is the decision: the track runs straight on, the pit lane breaks away and comes back. Together they make a P. */
export function Logo() {
  return (
    <Link to="/" className="logo" aria-label="Pit Wall, home">
      <svg viewBox="4 2 23 28" fill="none" strokeWidth="6" strokeLinejoin="round" aria-hidden><path d="M8 30V2" stroke="currentColor" /><path className="lane" d="M14.200 24.600 23.500 17.200V10.300L14.200 2.900" stroke="currentColor" /></svg>
      Pit Wall
    </Link>
  );
}

export function Nav() {
  const path = useLocation().split("?")[0];
  const colour = useSyncExternalStore((f) => { roomSubs.add(f); return () => roomSubs.delete(f); }, () => roomColour);
  const [past, setPast] = useState(false), [stuck, setStuck] = useState(false), [open, setOpen] = useState(false);
  useEffect(() => {
    const f = () => { const r = document.querySelector("[data-room]"); setPast(!r || r.getBoundingClientRect().bottom < 60); setStuck(scrollY > 12); };
    f(); addEventListener("scroll", f, { passive: true }); addEventListener("resize", f); return () => { removeEventListener("scroll", f); removeEventListener("resize", f); };
  }, [path, colour]);
  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => { if (!open) return; const f = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !(e.target as HTMLElement).closest(".nav")) setOpen(false); }; addEventListener("keydown", f); addEventListener("pointerdown", f); return () => { removeEventListener("keydown", f); removeEventListener("pointerdown", f); }; }, [open]);
  const on = (...p: string[]) => (p.some((x) => path.startsWith(x)) ? "on" : "");
  return (
    <header className={`nav${colour && !past ? ` over${stuck ? " stuck" : ""}` : ""}`}>
      <div className="wrap">
        <Logo />
        <button className="nav-menu" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden><path d={open ? "M5 5l14 14M19 5L5 19" : "M3 8h18M3 16h18"} /></svg>
        </button>
        <nav className={`nav-links${open ? " open" : ""}`} aria-label="Main">
          <Link to="/races" className={on("/races", "/watch")}>Races</Link>
          <Link to="/circuits" className={on("/circuits")}>Circuits</Link>
          <Link to="/garage" className={on("/garage")}>Garage</Link>
          <Link to="/story" className={on("/story", "/how")}>How it works</Link>
          <Link to="/lab" className={on("/lab")}>Results</Link>
          <Link to="/play" className="cta">Play</Link>
        </nav>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      <div className="wrap">
        <div>
          <Logo />
          <p style={{ maxWidth: 520 }}>I'm Tejal Goyal and I built this because I shout at pit calls. The timing data comes from <a href="https://openf1.org" target="_blank" rel="noreferrer">OpenF1</a>. It's an unofficial fan project that makes no money. Formula 1, the teams and their sponsors have nothing to do with it, and their names and logos belong to them.</p>
        </div>
        <nav aria-label="Use it"><Link to="/play">Play a race</Link><Link to="/play?with=friends">Play with friends</Link><Link to="/races">All races</Link><Link to="/circuits">Circuits</Link><Link to="/garage">Garage</Link></nav>
        <nav aria-label="Read about it"><Link to="/story">How I built it</Link><Link to="/lab">The numbers</Link><Link to="/story#mcp">MCP server</Link><a href="https://github.com/tejalgoyal2/pitwall" target="_blank" rel="noreferrer">Code on GitHub</a></nav>
      </div>
    </footer>
  );
}

// ---------------------------------------------------------------- info tips
/** A small "?" that explains a term on hover, focus or tap, so pages can stay short. */
export function Info({ children, title, label }: { children: React.ReactNode; title?: string; label?: string }) {
  const btn = useRef<HTMLButtonElement>(null), tip = useRef<HTMLDivElement>(null), id = useId();
  const [open, setOpen] = useState(false), [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect(), w = Math.min(330, innerWidth - 24), h = tip.current?.offsetHeight ?? 80;
    setPos({ left: Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2)), top: r.bottom + 10 + h < innerHeight ? r.bottom + 10 : r.top - 10 - h });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !btn.current?.contains(e.target as Node)) setOpen(false); }, off = () => setOpen(false);
    addEventListener("pointerdown", close); addEventListener("keydown", close); addEventListener("scroll", off, { passive: true, capture: true });
    return () => { removeEventListener("pointerdown", close); removeEventListener("keydown", close); removeEventListener("scroll", off, { capture: true } as any); };
  }, [open]);
  const mouse = (v: boolean) => (e: React.PointerEvent) => { if (e.pointerType === "mouse") setOpen(v); };
  return (
    <>
      <button ref={btn} type="button" className="info" aria-label={label ?? (title ? `About: ${title}` : "What does this mean?")} aria-expanded={open} aria-describedby={open ? id : undefined}
        onPointerEnter={mouse(true)} onPointerLeave={mouse(false)} onBlur={() => setOpen(false)} onClick={(e) => { e.stopPropagation(); e.preventDefault(); setOpen((o) => ((e.nativeEvent as PointerEvent).pointerType === "mouse" ? true : !o)); }}>?</button>
      {open && createPortal(<div ref={tip} id={id} role="tooltip" className="tip" style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, width: Math.min(330, innerWidth - 24) }}>{title && <div className="tip-t">{title}</div>}{children}</div>, btn.current?.closest("dialog") ?? document.body)}
    </>
  );
}

// ---------------------------------------------------------------- sheet
/** A native dialog. Focus, Escape and the backdrop come from the browser. */
export function Sheet({ open, onClose, title, extra, children }: { open: boolean; onClose: () => void; title: string; extra?: React.ReactNode; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); document.documentElement.style.overflow = open ? "hidden" : ""; return () => { document.documentElement.style.overflow = ""; }; }, [open]);
  return (
    <dialog ref={ref} className="sheet" aria-label={title} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      {open && <><div className="sheet-h"><h2 className="h3" style={{ fontSize: 24 }}>{title}</h2>{extra}<button className="x" aria-label="Close" onClick={onClose}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M5 5l14 14M19 5L5 19" /></svg></button></div><div className="sheet-b">{children}</div></>}
    </dialog>
  );
}

// ---------------------------------------------------------------- tyres
export function Tyre({ c, size, title }: { c: Compound | null | undefined; size?: "lg" | "xl"; title?: string }) {
  const cc = (c ?? "U") as Compound;
  return <span className={`tyre${size ? ` ${size}` : ""}`} style={{ ["--c" as any]: COMPOUND_COLOR[cc] }} title={title ?? COMPOUND_NAME[cc]}>{cc === "U" ? "?" : cc}</span>;
}

export function CompoundPicker({ value, onChange, options = ["S", "M", "H"] as Compound[], disabled }: { value: Compound; onChange: (c: Compound) => void; options?: Compound[]; disabled?: boolean }) {
  return (
    <div className="tyres" role="radiogroup" aria-label="Tyre type">
      {options.map((c) => <button key={c} type="button" className="tyre-pick" role="radio" aria-checked={value === c} disabled={disabled} onClick={() => onChange(c)}><Tyre c={c} />{COMPOUND_NAME[c]}</button>)}
    </div>
  );
}

// ---------------------------------------------------------------- flat track map: thumbnails, and the fallback without WebGL
export function TrackThumb({ track, color = "currentColor", size = 80, width = 34 }: { track: [number, number][]; color?: string; size?: number | string; width?: number }) {
  if (!track?.length) return null;
  const xs = track.map((p) => p[0]), ys = track.map((p) => p[1]), a = Math.min(...xs), b = Math.max(...xs), c = Math.min(...ys), d = Math.max(...ys), pad = width;
  return <svg viewBox={`${a - pad} ${c - pad} ${b - a + pad * 2} ${d - c + pad * 2}`} width={size} height={size} aria-hidden><path d={"M" + track.map((p) => `${p[0]},${p[1]}`).join("L") + "Z"} fill="none" stroke={color} strokeWidth={width} strokeLinejoin="round" /></svg>;
}

// ---------------------------------------------------------------- timing tower
export interface TowerLine extends TowerRow { rank?: number | null; note?: string }
export function Tower({ rows, focus, onFocus, probs }: { rows: TowerLine[]; focus?: number; onFocus?: (ci: number) => void; probs?: Map<number, number> }) {
  return (
    <div className="tower" aria-label="Running order">
      <div className="tw hd"><span /><span /><span>Driver{probs && <> <Info title="The bar beside a name">How likely BOX-1 thinks a stop is for that car on this lap. Most laps sit near zero.</Info></>}</span><span>Gap</span><span className="ty">Tyre <Info title="Tyres">The letter is the type: Soft, Medium or Hard, or Intermediate and Wet for rain. The number is how many laps old they are.</Info></span></div>
      {rows.map((r, i) => {
        const p = probs?.get(r.ci), cls = r.ghost ?? "", rank = r.rank !== undefined ? r.rank : r.pos, name = r.ghost === "you" ? "You" : r.ghost === "ai" ? "BOX-1" : r.ghost === "friend" ? r.label : r.code;
        const body = <>
          <span className="p">{r.out ? "" : rank}</span><span className="bar" style={{ background: r.ghost === "friend" ? r.gcolor : r.color }} />
          <span className="who">{name}{r.inPit && !r.out && <span className="pitting">Pit</span>}{r.note && <small>{r.note}</small>}{r.out && <small>Out</small>}
            {p != null && !r.out && !r.inPit && <span className="prob" title={`${Math.round(p * 100)}% chance of a stop this lap`}><i style={{ width: `${Math.min(1, p / .4) * 100}%` }} /></span>}</span>
          <span className="gap">{r.out || r.lapsDone === 0 ? "" : i === 0 ? "Leader" : fmtGap(r.gap)}</span>
          <span className="ty">{r.age}<Tyre c={r.cmp} /></span>
        </>;
        const c = `tw ${cls}${r.out ? " out" : ""}${!r.ghost && r.ci === focus ? " focus" : ""}`;
        return onFocus && !r.ghost ? <button key={r.key} className={c} aria-pressed={r.ci === focus} onClick={() => onFocus(r.ci)}>{body}</button> : <div key={r.key} className={c} style={{ ["--c" as any]: r.gcolor }}>{body}</div>;
      })}
    </div>
  );
}

// ---------------------------------------------------------------- strategy as a bar of tyres
export function StintBar({ pack, ci, stops, label, color, upTo }: { pack: RacePack; ci: number; stops: { lap: number; cmp: Compound }[]; label?: string; color?: string; upTo?: number }) {
  const N = pack.laps, segs: { from: number; to: number; c: Compound }[] = [];
  let from = 1, c = (pack.cars[ci].cmp.find((x) => x && x !== "U") ?? "M") as Compound;
  for (const s of [...stops].sort((a, b) => a.lap - b.lap)) { segs.push({ from, to: s.lap, c }); from = s.lap + 1; c = s.cmp; }
  segs.push({ from, to: N, c });
  return (
    <div className={`stint${label ? "" : " bare"}`}>
      {label && <span style={{ color }}>{label}</span>}
      <div className="stint-bar" role="img" aria-label={segs.map((s) => `${COMPOUND_NAME[s.c]} laps ${s.from} to ${s.to}`).join(", ")}>
        {segs.map((s, i) => <i key={i} className={s.c} style={{ flex: `${Math.max(.01, s.to - s.from + 1)} 0 0`, background: COMPOUND_COLOR[s.c] }}>{(s.to - s.from + 1) / N > .07 ? s.to - s.from + 1 : ""}</i>)}
        {upTo != null && upTo < N && <u style={{ left: `${(upTo / N) * 100}%` }} />}
      </div>
    </div>
  );
}

export function Loading({ label = "Loading the race" }: { label?: string }) {
  return <div style={{ display: "grid", placeItems: "center", alignContent: "center", minHeight: "70vh", gap: 14 }} role="status"><span className="spinner" /><span className="muted">{label}</span></div>;
}
export function Missing({ title, children }: { title: string; children?: React.ReactNode }) {
  return <div className="wrap page"><h1 className="h2">{title}</h1><p className="lead" style={{ margin: "14px 0 26px" }}>{children}</p><Link to="/races" className="btn">All races</Link></div>;
}
