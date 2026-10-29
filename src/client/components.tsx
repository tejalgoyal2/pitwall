import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Compound, RacePack } from "../shared/types";
import { COMPOUND_COLOR, COMPOUND_NAME } from "../shared/types";
import { progressAt } from "../shared/state";
import { fmtGap, Link, type TowerRow, useLocation } from "./lib";

// ---------------------------------------------------------------- brand
/** The mark is a tyre roundel whose compound band is split: glacier (AI) and ember (you). */
export function Logo({ size = 1 }: { size?: number }) {
  return (
    <Link to="/" className="logo" aria-label="Pit Wall home" style={{ transform: `scale(${size})`, transformOrigin: "left center" }}>
      <svg className="logo-mark" viewBox="0 0 32 32" aria-hidden>
        <circle cx="16" cy="16" r="15" fill="#17181b" />
        <path d="M16 4.5 A11.5 11.5 0 0 1 16 27.5" fill="none" stroke="var(--ai)" strokeWidth="3.4" strokeLinecap="round" />
        <path d="M16 27.5 A11.5 11.5 0 0 1 16 4.5" fill="none" stroke="var(--you)" strokeWidth="3.4" strokeLinecap="round" strokeDasharray="0 0" />
        <circle cx="16" cy="16" r="5.2" fill="#2a2d33" />
      </svg>
      <span className="logo-word">PIT WALL</span>
    </Link>
  );
}

export function Nav() {
  const loc = useLocation();
  const path = loc.split("?")[0];
  const over = path === "/";
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const f = () => setScrolled(scrollY > 40);
    f(); addEventListener("scroll", f, { passive: true });
    return () => removeEventListener("scroll", f);
  }, []);
  const on = (p: string) => (path === p || (p !== "/" && path.startsWith(p)) ? "on" : "");
  return (
    <nav className={`nav${over ? " over" : ""}${over && scrolled ? " solid" : ""}`}>
      <div className="wrap">
        <Logo />
        <div className="links">
          <Link to="/races" className={on("/races") || on("/watch")}>Races</Link>
          <Link to="/lab" className={on("/lab")}>Lab</Link>
          <Link to="/story" className={`long ${on("/story")}`}>How it's built</Link>
          <Link to="/play" className={`cta ${on("/play")}`}>Play</Link>
        </div>
      </div>
    </nav>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      <div className="wrap" style={{ display: "flex", gap: 32, flexWrap: "wrap", justifyContent: "space-between" }}>
        <div style={{ maxWidth: 560 }}>
          <Logo size={0.9} />
          <div style={{ marginTop: 14, lineHeight: 1.6 }}>
            Timing data from <a href="https://openf1.org" target="_blank" rel="noreferrer" style={{ color: "var(--muted)", textDecoration: "underline", textUnderlineOffset: 3 }}>OpenF1</a>. An unofficial fan project, not associated with the Formula 1 companies. F1 and related marks are trademarks of Formula One Licensing B.V. Team colours are used to tell cars apart; there are no team logos.
          </div>
        </div>
        <div style={{ display: "grid", gap: 6, alignContent: "start" }}>
          <Link to="/story" style={{ color: "var(--muted)" }}>How it's built</Link>
          <Link to="/lab" style={{ color: "var(--muted)" }}>Evaluation</Link>
          <Link to="/story#mcp" style={{ color: "var(--muted)" }}>MCP server</Link>
          <span style={{ marginTop: 6 }}>Built by Tejal Goyal</span>
        </div>
      </div>
    </footer>
  );
}

// ---------------------------------------------------------------- info tips
/** A small "i" that explains a term on hover, focus or tap, so pages can stay short. */
export function Info({ children, title, label = "What does this mean?" }: { children: React.ReactNode; title?: string; label?: string }) {
  const btn = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const id = useId();
  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const w = Math.min(320, innerWidth - 24);
    const h = tip.current?.offsetHeight ?? 80;
    const left = Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2));
    const below = r.bottom + 10 + h < innerHeight;
    setPos({ left, top: below ? r.bottom + 10 : r.top - 10 - h });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !btn.current?.contains(e.target as Node)) setOpen(false); };
    const off = () => setOpen(false);
    addEventListener("pointerdown", close); addEventListener("keydown", close); addEventListener("scroll", off, { passive: true, capture: true });
    return () => { removeEventListener("pointerdown", close); removeEventListener("keydown", close); removeEventListener("scroll", off, { capture: true } as any); };
  }, [open]);
  return (
    <>
      <button ref={btn} type="button" className="info" aria-label={label} aria-expanded={open} aria-describedby={open ? id : undefined}
        onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}>i</button>
      {open && createPortal(
        <div ref={tip} id={id} role="tooltip" className="tip" style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, width: Math.min(320, innerWidth - 24) }}>
          {title && <div className="tip-t">{title}</div>}
          {children}
        </div>, document.body)}
    </>
  );
}

// ---------------------------------------------------------------- tyres
export function Tyre({ c, lg, title }: { c: Compound | null | undefined; lg?: boolean; title?: string }) {
  const cc = (c ?? "U") as Compound;
  return (
    <span className={`tyre${lg ? " lg" : ""}`} style={{ ["--c" as any]: COMPOUND_COLOR[cc] }} title={title ?? COMPOUND_NAME[cc]}>
      <span>{cc === "U" ? "?" : cc}</span>
    </span>
  );
}

export function CompoundPicker({ value, onChange, options = ["S", "M", "H", "I", "W"] as Compound[], disabled }: { value: Compound; onChange: (c: Compound) => void; options?: Compound[]; disabled?: boolean }) {
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }} role="radiogroup" aria-label="Tyre compound">
      {options.map((c) => {
        const on = value === c;
        return (
          <button key={c} role="radio" aria-checked={on} disabled={disabled} onClick={() => onChange(c)} title={`${COMPOUND_NAME[c]} · key ${["S", "M", "H", "I", "W"].indexOf(c) + 1}`}
            style={{
              display: "grid", justifyItems: "center", gap: 4, border: 0, background: on ? "rgba(255,255,255,.07)" : "transparent", padding: "8px 8px 6px", borderRadius: 12, cursor: "pointer", minWidth: 58,
              boxShadow: on ? `inset 0 0 0 2px ${COMPOUND_COLOR[c]}` : "inset 0 0 0 1px var(--line)", opacity: disabled ? 0.5 : 1, transition: "background .15s, box-shadow .15s",
            }}>
            <Tyre c={c} lg />
            <span style={{ fontSize: 11.5, color: on ? "var(--text)" : "var(--dim)", fontWeight: 500 }}>{COMPOUND_NAME[c]}</span>
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- track map
interface TrackCar { key: string; ci: number; color: string; code: string; ghost?: "you" | "ai"; t: number; focus?: boolean }

function useTrackGeometry(track: [number, number][]) {
  return useMemo(() => {
    const pts = track.length ? track : [[0, 0], [1000, 0]] as [number, number][];
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = cum[cum.length - 1] || 1;
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    const at = (f: number): [number, number] => {
      const d = ((f % 1) + 1) % 1 * total;
      let lo = 0, hi = cum.length - 1;
      while (lo < hi - 1) { const m = (lo + hi) >> 1; if (cum[m] <= d) lo = m; else hi = m; }
      const seg = cum[hi] - cum[lo] || 1;
      const u = (d - cum[lo]) / seg;
      return [pts[lo][0] + (pts[hi][0] - pts[lo][0]) * u, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * u];
    };
    const d = "M" + pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("L") + "Z";
    return { at, d, box };
  }, [track]);
}

// Top-down silhouette (front wing, nose, sidepods, rear wing, wheels), nose toward +x, ~5.6 units long.
const CAR_BODY = "M2.82,0.06 L1.6,0.2 L1.0,0.27 L0.62,0.32 L0.48,0.74 L-0.55,0.76 L-1.35,0.6 L-1.9,0.38 L-2.5,0.22 L-2.5,-0.22 L-1.9,-0.38 L-1.35,-0.6 L-0.55,-0.76 L0.48,-0.74 L0.62,-0.32 L1.0,-0.27 L1.6,-0.2 L2.82,-0.06 Z M2.72,-0.96 H3.08 V0.96 H2.72 Z M-2.98,-0.54 H-2.46 V0.54 H-2.98 Z";
const CAR_WHEELS = "M1.44,0.62 H2.16 V0.94 H1.44 Z M1.44,-0.94 H2.16 V-0.62 H1.44 Z M-2.18,0.56 H-1.46 V0.96 H-2.18 Z M-2.18,-0.96 H-1.46 V-0.56 H-2.18 Z";

export function TrackMap({ pack, t, cars, status, height = 420, showLabels = "focus" }: {
  pack: RacePack; t: number; cars: TrackCar[]; status?: string; height?: number | string; showLabels?: "all" | "focus" | "none";
}) {
  const g = useTrackGeometry(pack.track);
  const pad = 70;
  const vb = `${g.box.x - pad} ${g.box.y - pad} ${g.box.w + pad * 2} ${g.box.h + pad * 2}`;
  const [sx, sy] = g.at(0);
  const [sx2, sy2] = g.at(0.004);
  const ang = Math.atan2(sy2 - sy, sx2 - sx) + Math.PI / 2;
  const sc = status === "S" || status === "V";
  const span = Math.max(g.box.w, g.box.h);
  const icon = span / 92; // car silhouette scale: ~ a 30px car on a 500px map
  const placed = cars.map((c) => {
    const pr = progressAt(pack, c.ci, c.t);
    if (pr.done && pr.lap < pack.laps && c.t > (pack.cars[c.ci].x[pr.lap - 1] ?? 0) + 20) return null;
    const f = pr.done ? 0 : pr.frac;
    const [x, y] = g.at(f);
    const [x2, y2] = g.at(f + 0.002);
    const trail: [number, number][] = [];
    for (let k = 0; k <= 7; k++) trail.push(g.at(f - k * 0.0045));
    return { c, x, y, a: (Math.atan2(y2 - y, x2 - x) * 180) / Math.PI, trail, f };
  }).filter(Boolean) as { c: TrackCar; x: number; y: number; a: number; trail: [number, number][]; f: number }[];
  // draw focus + ghosts last so they sit on top
  placed.sort((a, b) => Number(!!(a.c.focus || a.c.ghost)) - Number(!!(b.c.focus || b.c.ghost)));
  return (
    <svg viewBox={vb} style={{ width: "100%", height, display: "block", overflow: "visible" }} role="img" aria-label={`${pack.circuit} track map`}>
      <defs>
        <filter id="tm-glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation={span / 70} /></filter>
      </defs>
      <path d={g.d} fill="none" stroke="rgba(150,165,190,.16)" strokeWidth={span / 22} strokeLinejoin="round" filter="url(#tm-glow)" />
      <path d={g.d} fill="none" stroke="#2b2f37" strokeWidth={span / 42} strokeLinejoin="round" />
      <path d={g.d} fill="none" stroke="#14161a" strokeWidth={span / 60} strokeLinejoin="round" />
      <path d={g.d} fill="none" stroke={sc ? "var(--amber)" : "rgba(236,233,227,.07)"} strokeWidth={sc ? span / 260 : span / 400} strokeLinejoin="round" strokeDasharray={sc ? `${span / 60} ${span / 80}` : undefined} />
      <line x1={sx + Math.cos(ang) * span / 50} y1={sy + Math.sin(ang) * span / 50} x2={sx - Math.cos(ang) * span / 50} y2={sy - Math.sin(ang) * span / 50} stroke="#ece9e3" strokeWidth={span / 220} />
      {placed.map(({ c, trail }) => {
        const col = c.ghost === "you" ? "var(--you)" : c.ghost === "ai" ? "var(--ai)" : c.color;
        const strong = c.focus || c.ghost;
        return (
          <g key={`t${c.key}`} style={{ mixBlendMode: "screen" }}>
            {trail.slice(0, -1).map((p, k) => (
              <line key={k} x1={p[0]} y1={p[1]} x2={trail[k + 1][0]} y2={trail[k + 1][1]} stroke={col} strokeLinecap="round"
                strokeWidth={(icon * 1.3) * (1 - k / 9)} opacity={(strong ? 0.5 : 0.28) * (1 - k / 7) ** 1.6} />
            ))}
          </g>
        );
      })}
      {placed.map(({ c, x, y, a }) => {
        const strong = c.focus || c.ghost;
        const s = icon * (strong ? 1.25 : 1);
        const col = c.ghost === "you" ? "var(--you)" : c.ghost === "ai" ? "var(--ai)" : c.color;
        const label = showLabels === "all" || (showLabels === "focus" && strong);
        const text = c.ghost ? (c.ghost === "you" ? "YOU" : "AI") : c.code;
        const fs = span / 34;
        return (
          <g key={c.key} transform={`translate(${x},${y})`}>
            {strong && <circle r={s * 4.2} fill={col} opacity={0.18} filter="url(#tm-glow)" />}
            <g transform={`rotate(${a}) scale(${s})`}>
              <path d={CAR_BODY} fill={c.ghost ? "#0b0c0f" : col} stroke={c.ghost ? col : "rgba(0,0,0,.65)"} strokeWidth={c.ghost ? 0.32 : 0.22} strokeDasharray={c.ghost ? "0.6 0.4" : undefined} strokeLinejoin="round" />
              {!c.ghost && <path d={CAR_WHEELS} fill="#08090b" />}
            </g>
            {label && (
              <g transform={`translate(${s * 4},${-s * 4})`}>
                <rect x={0} y={-fs * 0.95} width={fs * (text.length * 0.78 + 1.1)} height={fs * 1.35} rx={fs * 0.22} fill="rgba(12,13,16,.9)" stroke="rgba(236,233,227,.12)" strokeWidth={fs * 0.05} />
                <rect x={0} y={-fs * 0.95} width={fs * 0.2} height={fs * 1.35} fill={col} />
                <text x={fs * 0.55} y={fs * 0.05} fontFamily="Archivo, sans-serif" fontWeight={750} fontSize={fs} style={{ fontStretch: "112%" } as any} fill={c.ghost === "you" ? "var(--you)" : c.ghost === "ai" ? "var(--ai)" : "#fff"}>{text}</text>
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}

// ---------------------------------------------------------------- timing tower
export function Tower({ rows, focus, onFocus, probs, showProb }: { rows: TowerRow[]; focus?: number; onFocus?: (ci: number) => void; probs?: Map<number, number>; showProb?: boolean }) {
  return (
    <div className="tower" role="table" aria-label="Timing tower">
      <div className="tower-row hd" role="row">
        <span style={{ textAlign: "right" }}>Pos</span><span /><span>Driver</span>
        <span style={{ display: "flex", alignItems: "center", gap: 6 }}>{showProb ? <>Pit chance <Info title="Pit chance (learned model)">How likely the team is to <b>box at the end of this lap</b>, from a model trained on three seasons of real pit stops. The bar fills at 40%; most laps sit near zero.</Info></> : ""}</span>
        <span style={{ textAlign: "right" }}>Gap</span><span>Tyre</span><span style={{ textAlign: "right" }}>Age</span>
      </div>
      {rows.map((r) => {
        const p = probs?.get(r.ci);
        const ghostCol = r.ghost === "you" ? "var(--you)" : r.ghost === "ai" ? "var(--ai)" : undefined;
        return (
          <div key={r.key} role="row" className={`tower-row${r.out ? " out" : ""}${!r.ghost && r.ci === focus ? " focus" : ""}${r.ghost ? ` ghost-${r.ghost}` : ""}`} onClick={() => !r.ghost && onFocus?.(r.ci)} style={{ cursor: onFocus && !r.ghost ? "pointer" : undefined }}>
            <span className="pos">{r.ghost ? "" : r.out ? "—" : r.pos}</span>
            <span className="bar" style={{ background: ghostCol ?? r.color }} />
            <span className="code" style={{ color: ghostCol }}>{r.ghost ? (r.ghost === "you" ? "YOU" : "AI") : r.code}</span>
            <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
              {r.inPit && <span className="badge-pit">PIT</span>}
              {r.out && <span className="dim" style={{ fontSize: 12 }}>Out</span>}
              {r.ghost && <span className="dim" style={{ fontSize: 12, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.label}</span>}
              {showProb && !r.ghost && !r.out && !r.inPit && p != null && (
                <span className="pitp" style={{ flex: 1, maxWidth: 96 }} title={`${Math.round(p * 100)}% chance the team boxes this lap`}>
                  <i style={{ width: `${Math.max(4, Math.min(1, p / 0.4) * 100)}%`, background: p >= 0.14 ? "var(--ai)" : "rgba(134,200,255,.35)" }} />
                </span>
              )}
            </span>
            <span className="gap">{r.out ? "" : r.lapsDone === 0 ? "" : r.pos === 1 && !r.ghost ? <span style={{ color: "var(--text)" }}>Leader</span> : fmtGap(r.gap)}</span>
            <Tyre c={r.cmp} />
            <span className="age" title={`${r.age} laps on these tyres · ${r.stops} stop(s)`}>{r.age}</span>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- stint bars
export function StintBar({ pack, ci, stops, color, label, height = 16, upTo }: { pack: RacePack; ci: number; stops: { lap: number; cmp: Compound }[]; color?: string; label?: string; height?: number; upTo?: number }) {
  const car = pack.cars[ci];
  const start = (car.cmp.find((c) => c && c !== "U") ?? "M") as Compound;
  const segs: { from: number; to: number; c: Compound }[] = [];
  let from = 1, c = start;
  for (const s of [...stops].sort((a, b) => a.lap - b.lap)) { segs.push({ from, to: s.lap, c }); from = s.lap + 1; c = s.cmp; }
  segs.push({ from, to: pack.laps, c });
  const N = pack.laps;
  return (
    <div style={{ display: "grid", gridTemplateColumns: label ? "64px 1fr" : "1fr", gap: 10, alignItems: "center" }}>
      {label && <span style={{ fontWeight: 600, color, fontSize: 13.5 }}>{label}</span>}
      <div style={{ position: "relative", height, background: "rgba(255,255,255,.05)", borderRadius: 5, overflow: "hidden" }}>
        {segs.map((s, i) => (
          <div key={i} title={`${COMPOUND_NAME[s.c]} laps ${s.from}–${s.to}`} style={{
            position: "absolute", top: 0, bottom: 0, left: `${((s.from - 1) / N) * 100}%`, width: `${((s.to - s.from + 1) / N) * 100}%`,
            background: COMPOUND_COLOR[s.c], opacity: upTo != null && s.from > upTo ? 0.15 : 0.85, borderRight: "2px solid var(--s1)",
          }} />
        ))}
        {upTo != null && <div style={{ position: "absolute", top: -2, bottom: -2, left: `${(upTo / N) * 100}%`, width: 2, background: "var(--text)" }} />}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- lap probability strip
export function ProbStrip({ laps, probs, stops, aiStops, current, threshold }: { laps: number; probs: (number | null)[]; stops: number[]; aiStops?: number[]; current: number; threshold: number }) {
  const w = 100 / laps;
  const S = 0.5; // y-axis tops out at 50%: calls live well below that, base rate is ~2.5%
  const h = (v: number) => Math.min(1, v / S) * 18;
  return (
    <svg viewBox="0 0 100 24" preserveAspectRatio="none" style={{ width: "100%", height: 46, display: "block" }}>
      <line x1={0} x2={100} y1={20 - h(threshold)} y2={20 - h(threshold)} stroke="var(--ai)" strokeWidth={0.15} strokeDasharray="0.6 0.6" opacity={0.7} />
      {probs.map((p, i) => p == null ? null : (
        <rect key={i} x={i * w + w * 0.12} width={w * 0.76} y={20 - h(p)} height={Math.max(0.3, h(p))} fill={p >= threshold ? "var(--ai)" : "rgba(134,200,255,.28)"} opacity={i + 1 <= current ? 1 : 0.25} />
      ))}
      {stops.map((l) => <rect key={`s${l}`} x={(l - 1) * w} width={w} y={21} height={3} fill="var(--real)" />)}
      {aiStops?.map((l) => <rect key={`a${l}`} x={(l - 1) * w} width={w} y={0} height={1.6} fill="var(--ai)" />)}
      <rect x={(current / laps) * 100} width={0.25} y={0} height={24} fill="var(--text)" opacity={0.8} />
    </svg>
  );
}

export function Stat({ v, l, c }: { v: React.ReactNode; l: string; c?: string }) {
  return <div className="kpi"><div className="v" style={{ color: c }}>{v}</div><div className="l">{l}</div></div>;
}

export function Loading({ label = "Loading timing data" }: { label?: string }) {
  return <div style={{ display: "grid", placeItems: "center", minHeight: "50vh", gap: 12 }}><div className="spinner" /><div className="eyebrow">{label}</div></div>;
}

export function TrackThumb({ track, color = "var(--muted)", size = 80 }: { track: [number, number][]; color?: string; size?: number }) {
  if (!track?.length) return null;
  const d = "M" + track.map((p) => `${p[0]},${p[1]}`).join("L") + "Z";
  return (
    <svg viewBox="-40 -40 1080 1080" width={size} height={size} aria-hidden>
      <path d={d} fill="none" stroke={color} strokeWidth={34} strokeLinejoin="round" />
    </svg>
  );
}
