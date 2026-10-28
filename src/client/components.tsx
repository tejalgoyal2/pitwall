import { useMemo } from "react";
import type { Compound, RacePack } from "../shared/types";
import { COMPOUND_COLOR, COMPOUND_NAME } from "../shared/types";
import { progressAt } from "../shared/state";
import { fmtGap, Link, type TowerRow, useLocation } from "./lib";

// ---------------------------------------------------------------- brand
export function Logo({ size = 1 }: { size?: number }) {
  return (
    <Link to="/" className="logo" aria-label="Pit Wall home" style={{ transform: `scale(${size})`, transformOrigin: "left center" }}>
      <svg className="logo-mark" viewBox="0 0 40 28" aria-hidden>
        <path d="M2 26 L12 2 H20 L10 26 Z" fill="var(--ai)" />
        <path d="M18 26 L28 2 H36 L26 26 Z" fill="var(--you)" />
      </svg>
      <span className="logo-word">PIT WALL <small>v0.1 · OPENF1</small></span>
    </Link>
  );
}

export function Nav() {
  const loc = useLocation();
  const on = (p: string) => (loc === p || (p !== "/" && loc.startsWith(p)) ? "on" : "");
  return (
    <nav className="nav">
      <div className="wrap">
        <Logo />
        <div className="links">
          <Link to="/races" className={on("/races") || on("/watch")}>Races</Link>
          <Link to="/play" className={on("/play")}>Play</Link>
          <Link to="/lab" className={on("/lab")}>Lab</Link>
          <Link to="/how" className={on("/how")}>How it works</Link>
        </div>
      </div>
    </nav>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      <div className="wrap" style={{ display: "flex", gap: 24, flexWrap: "wrap", justifyContent: "space-between" }}>
        <div>
          <Logo size={0.8} />
          <div style={{ marginTop: 10, maxWidth: 520 }}>
            Timing data from <a href="https://openf1.org" target="_blank" rel="noreferrer" style={{ color: "var(--muted)" }}>OpenF1</a>. Unofficial fan project, not associated with Formula 1 companies. F1, FORMULA ONE and related marks are trademarks of Formula One Licensing B.V.
          </div>
        </div>
        <div className="mono" style={{ fontSize: 12 }}>
          MCP · <code className="inline">POST /mcp</code><br />
          Built by Tejal Goyal
        </div>
      </div>
    </footer>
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
    <div style={{ display: "flex", gap: 8 }}>
      {options.map((c, i) => (
        <button key={c} disabled={disabled} onClick={() => onChange(c)} title={`${COMPOUND_NAME[c]} (${i + 1})`}
          style={{
            border: 0, background: value === c ? "var(--panel-3)" : "transparent", padding: 6, borderRadius: 10, cursor: "pointer",
            boxShadow: value === c ? `inset 0 0 0 2px ${COMPOUND_COLOR[c]}` : "inset 0 0 0 1px var(--line)", opacity: disabled ? 0.5 : 1,
          }}>
          <Tyre c={c} lg />
        </button>
      ))}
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

export function TrackMap({ pack, t, cars, status, height = 420, showLabels = "focus" }: {
  pack: RacePack; t: number; cars: TrackCar[]; status?: string; height?: number; showLabels?: "all" | "focus" | "none";
}) {
  const g = useTrackGeometry(pack.track);
  const pad = 60;
  const vb = `${g.box.x - pad} ${g.box.y - pad} ${g.box.w + pad * 2} ${g.box.h + pad * 2}`;
  const [sx, sy] = g.at(0);
  const [sx2, sy2] = g.at(0.004);
  const ang = Math.atan2(sy2 - sy, sx2 - sx) + Math.PI / 2;
  const sc = status === "S" || status === "V";
  return (
    <svg viewBox={vb} style={{ width: "100%", height, display: "block" }} role="img" aria-label={`${pack.circuit} track map`}>
      <defs>
        <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        <linearGradient id="trk" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#2a3346" /><stop offset="1" stopColor="#1a2030" /></linearGradient>
      </defs>
      <path d={g.d} fill="none" stroke="#000" strokeWidth={34} strokeLinejoin="round" opacity={0.6} />
      <path d={g.d} fill="none" stroke="url(#trk)" strokeWidth={24} strokeLinejoin="round" />
      <path d={g.d} fill="none" stroke={sc ? "var(--amber)" : "rgba(255,255,255,0.12)"} strokeWidth={sc ? 3 : 1.5} strokeLinejoin="round" strokeDasharray={sc ? "18 14" : undefined} opacity={sc ? 0.8 : 1} />
      <line x1={sx + Math.cos(ang) * 20} y1={sy + Math.sin(ang) * 20} x2={sx - Math.cos(ang) * 20} y2={sy - Math.sin(ang) * 20} stroke="#fff" strokeWidth={5} />
      {cars.map((c) => {
        const pr = progressAt(pack, c.ci, c.t);
        if (pr.done && pr.lap < pack.laps && c.t > (pack.cars[c.ci].x[pr.lap - 1] ?? 0) + 20) return null;
        const [x, y] = g.at(pr.done ? 0 : pr.frac);
        const r = c.focus || c.ghost ? 15 : 11;
        const label = showLabels === "all" || (showLabels === "focus" && (c.focus || c.ghost));
        const stroke = c.ghost === "you" ? "var(--you)" : c.ghost === "ai" ? "var(--ai)" : c.focus ? "#fff" : "#000";
        return (
          <g key={c.key} transform={`translate(${x},${y})`} style={{ transition: "transform 80ms linear" }}>
            {(c.focus || c.ghost) && <circle r={r + 10} fill={c.ghost === "you" ? "var(--you)" : c.ghost === "ai" ? "var(--ai)" : c.color} opacity={0.22} filter="url(#glow)" />}
            <circle r={r} fill={c.ghost ? "#06070a" : c.color} stroke={stroke} strokeWidth={c.ghost ? 5 : 3} strokeDasharray={c.ghost ? "6 4" : undefined} />
            {label && (
              <g transform={`translate(${r + 8},${-r - 6})`}>
                <rect x={0} y={-22} width={c.ghost ? 70 : 58} height={30} rx={3} fill="#06070a" stroke={stroke === "#000" ? c.color : stroke} strokeWidth={2} />
                <text x={8} y={0} fontFamily="Saira Condensed" fontStyle="italic" fontWeight={800} fontSize={24} fill={c.ghost === "you" ? "var(--you)" : c.ghost === "ai" ? "var(--ai)" : "#fff"}>{c.ghost ? (c.ghost === "you" ? "YOU" : "AI") : c.code}</text>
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
    <div className="tower">
      <div className="tower-row" style={{ height: 26, color: "var(--dim)", fontSize: 10, letterSpacing: ".08em" }}>
        <span style={{ textAlign: "right" }}>P</span><span /><span>DRV</span><span>{showProb ? "AI PIT %" : ""}</span><span style={{ textAlign: "right" }}>GAP</span><span /><span>TYRE</span><span style={{ textAlign: "right" }}>AGE·ST</span>
      </div>
      {rows.map((r) => {
        const p = probs?.get(r.ci);
        return (
          <div key={r.key} className={`tower-row${r.out ? " out" : ""}${!r.ghost && r.ci === focus ? " focus" : ""}${r.ghost ? ` ghost-${r.ghost}` : ""}`} onClick={() => !r.ghost && onFocus?.(r.ci)} style={{ cursor: onFocus && !r.ghost ? "pointer" : undefined }}>
            <span className="pos">{r.ghost ? "" : r.out ? "—" : r.pos}</span>
            <span className="bar" style={{ background: r.ghost === "you" ? "var(--you)" : r.ghost === "ai" ? "var(--ai)" : r.color }} />
            <span className="code" style={{ color: r.ghost === "you" ? "var(--you)" : r.ghost === "ai" ? "var(--ai)" : undefined }}>{r.ghost ? (r.ghost === "you" ? "YOU" : "AI") : r.code}</span>
            <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
              {r.inPit && <span className="badge-pit">PIT</span>}
              {r.out && <span className="dim" style={{ fontSize: 11 }}>OUT</span>}
              {r.ghost && <span className="dim" style={{ fontSize: 11, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.label}</span>}
              {showProb && !r.ghost && !r.out && p != null && (
                <span className="pitp" style={{ flex: 1, maxWidth: 90 }} title={`${Math.round(p * 100)}% chance the team boxes next lap (learned model)`}>
                  <i style={{ width: `${Math.max(3, Math.min(1, p / 0.4) * 100)}%`, opacity: 0.4 + Math.min(1, p / 0.4) * 0.6, background: p >= 0.14 ? "var(--ai)" : "#3a7f88", boxShadow: p >= 0.14 ? undefined : "none" }} />
                </span>
              )}
            </span>
            <span className="gap">{r.out ? "" : r.lapsDone === 0 ? "" : r.pos === 1 && !r.ghost ? <span style={{ color: "var(--text)" }}>LEADER</span> : fmtGap(r.gap)}</span>
            <span />
            <Tyre c={r.cmp} />
            <span className="age">{r.age}·{r.stops}</span>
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
      {label && <span className="display" style={{ fontWeight: 800, color, fontSize: 15 }}>{label}</span>}
      <div style={{ position: "relative", height, background: "var(--panel-3)", borderRadius: 3, overflow: "hidden" }}>
        {segs.map((s, i) => (
          <div key={i} title={`${COMPOUND_NAME[s.c]} laps ${s.from}–${s.to}`} style={{
            position: "absolute", top: 0, bottom: 0, left: `${((s.from - 1) / N) * 100}%`, width: `${((s.to - s.from + 1) / N) * 100}%`,
            background: COMPOUND_COLOR[s.c], opacity: upTo != null && s.from > upTo ? 0.18 : 0.9, borderRight: "2px solid #06070a",
          }} />
        ))}
        {upTo != null && <div style={{ position: "absolute", top: -2, bottom: -2, left: `${(upTo / N) * 100}%`, width: 2, background: "#fff" }} />}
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
        <rect key={i} x={i * w + w * 0.12} width={w * 0.76} y={20 - h(p)} height={Math.max(0.3, h(p))} fill={p >= threshold ? "var(--ai)" : "#2a5f66"} opacity={i + 1 <= current ? 1 : 0.25} />
      ))}
      {stops.map((l) => <rect key={`s${l}`} x={(l - 1) * w} width={w} y={21} height={3} fill="#fff" />)}
      {aiStops?.map((l) => <rect key={`a${l}`} x={(l - 1) * w} width={w} y={0} height={1.6} fill="var(--ai)" />)}
      <rect x={(current / laps) * 100} width={0.25} y={0} height={24} fill="#fff" opacity={0.9} />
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
