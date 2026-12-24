import { useState } from "react";
import { useKey } from "../lib";

/** 1x is a lap every eight seconds: quick enough to finish a race, slow enough to follow one car round. */
export const LAP_MS = 8000;
export const SPEEDS = [.25, .5, 1, 1.5, 2, 4, 8] as const;
export const msFor = (speed: number) => LAP_MS / speed;
/** How long a race takes, in words. */
export const raceLength = (laps: number, speed: number) => { const m = Math.max(1, Math.round((laps * msFor(speed)) / 60000)); return m === 1 ? "about a minute" : `about ${m} minutes`; };

/** The visitor's speed, remembered between races. */
export function useSpeed(key: string, start = 1) {
  const [speed, set] = useState(() => { try { const v = Number(localStorage.getItem(key)); return (SPEEDS as readonly number[]).includes(v) ? v : start; } catch { return start; } });
  return [speed, (v: number) => { set(v); try { localStorage.setItem(key, String(v)); } catch { /* private mode */ } }] as const;
}

export function Speed({ value, onChange, options = SPEEDS, label = "Race speed", keys = true }: { value: number; onChange: (v: number) => void; options?: readonly number[]; label?: string; keys?: boolean }) {
  const i = options.indexOf(value), to = (d: number) => { const n = options[Math.max(0, Math.min(options.length - 1, i + d))]; if (n !== value) onChange(n); };
  useKey((e) => { if (!keys) return; if (e.key === "-" || e.key === "_") to(-1); if (e.key === "+" || e.key === "=") to(1); });
  return (
    <div className="speed" role="group" aria-label={label}>
      <button className="step" aria-label="Slower" disabled={i <= 0} onClick={() => to(-1)}><svg viewBox="0 0 16 16" aria-hidden><path d="M3 8h10" /></svg></button>
      <span className="now num" aria-live="polite">{value}x</span>
      {options.map((s) => <button key={s} className="num opt" aria-pressed={s === value} title={`${msFor(s) / 1000 >= 1 ? +(msFor(s) / 1000).toFixed(1) : msFor(s) / 1000} seconds a lap`} onClick={() => onChange(s)}>{s}x</button>)}
      <button className="step" aria-label="Faster" disabled={i >= options.length - 1} onClick={() => to(1)}><svg viewBox="0 0 16 16" aria-hidden><path d="M3 8h10M8 3v10" /></svg></button>
    </div>
  );
}
