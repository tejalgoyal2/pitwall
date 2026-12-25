import { useEffect, useRef, useState } from "react";
import type { RacePack } from "../../shared/types";
import { progressAt } from "../../shared/state";
import type { Circuit, TrackCar } from "./circuit";
import type { Link } from "./circuits/links";
import { reducedMotion, webgl } from "./RoomView";

export interface MapCar { key: string; ci: number; color: string; /** seconds behind the real car: how a different strategy is drawn */ lag?: number; label?: string; tone?: string; size?: number; dim?: boolean; /** laps at whose end this car stops, when it isn't the real car */ stops?: number[]; code?: string }

/** Lap fraction and pit-lane position of any car, real or imagined, at race time t. */
export function placeCar(pack: RacePack, c: MapCar, now: number): TrackCar | null {
  const t = now - (c.lag ?? 0);
  const car = pack.cars[c.ci], pr = progressAt(pack, c.ci, t);
  if (pr.done && pr.lap < pack.laps && t > (car.x[pr.lap - 1] ?? 0) + 20) return null;
  const f = pr.done ? 0 : pr.frac, stopped = (lap: number) => (c.stops ? c.stops.includes(lap) : lap > 0 && car.pit[lap - 1] > 0);
  // in-lap: peel off before the line; out-lap: rejoin after it
  const lane = f > .93 && stopped(pr.lap + 1) ? Math.min(1, (f - .93) / .025) : f < .06 && stopped(pr.lap) ? Math.min(1, (.06 - f) / .02) : 0;
  return { key: c.key, color: c.color, f, lane, label: c.label, tone: c.tone, size: c.size, dim: c.dim, grid: pr.lap === 0 && !pr.done ? car.grid ?? undefined : undefined };
}

// the map data's licence asks for this wherever the model is shown
const CREDIT: React.CSSProperties = { position: "absolute", left: 10, bottom: 6, zIndex: 2, padding: "1px 5px", borderRadius: 4, background: "rgb(243 243 242 / .62)", fontSize: 10, lineHeight: 1.5, color: "#3b3d40", textDecoration: "none", pointerEvents: "auto" };

export function CircuitView({ pack, time, cars, links, status = "G", follow = null, className, interactive, pitch, spin, fallback }: {
  pack: RacePack; /** race time in seconds, read every frame */ time: () => number; cars: MapCar[]; /** slim arcs from one car to another, by car key: weight 0 to 1 sets how strong, the pulse runs towards `from`; the 8 strongest are drawn. Change it freely, nothing is rebuilt */ links?: Link[]; status?: "G" | "S" | "V" | "R"; follow?: string | null; className?: string; interactive?: boolean; pitch?: number; spin?: number; fallback?: React.ReactNode;
}) {
  const canvas = useRef<HTMLCanvasElement>(null), labels = useRef<HTMLDivElement>(null), h = useRef<Circuit | null>(null), live = useRef({ cars, time, links }), last = useRef<Promise<unknown>>(Promise.resolve());
  live.current = { cars, time, links }; const [ok] = useState(webgl), [ready, setReady] = useState(false);
  useEffect(() => {
    if (!ok || !canvas.current || !labels.current) return; let dead = false;
    // one model at a time: two renderers on the same canvas would break each other, so a new one waits until the old one is gone
    last.current = last.current.then(() => dead ? null : import("./circuit")).then((m) => dead || !m ? null : m.createCircuit({
      canvas: canvas.current!, labels: labels.current!, track: pack.track, seed: pack.id, country: `${pack.cc} ${pack.location} ${pack.name}`, circuit: pack.circuit, official: pack.official, wet: pack.weather.some((w) => w?.[2]), interactive, pitch, spin, reduced: reducedMotion(),
      cars: () => { const t = live.current.time(); return live.current.cars.map((c) => placeCar(pack, c, t)).filter(Boolean) as TrackCar[]; }, links: () => live.current.links ?? [],
    })).then((c) => { if (!c) return; if (dead) return c.dispose(); h.current = c; setReady(true); }).catch((e) => console.warn("3D circuit", e));
    return () => { dead = true; setReady(false); h.current?.dispose(); h.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pack.id, ok]);
  useEffect(() => { h.current?.follow(follow); }, [follow, ready]);
  useEffect(() => { h.current?.status(status); }, [status, ready]);
  if (!ok) return <>{fallback}</>;
  return <div className={`circuit${ready ? " ready" : ""}${follow ? " chase" : ""}${className ? ` ${className}` : ""}`}><canvas ref={canvas} role="img" aria-label={`Scale model of ${pack.circuit} with every car in its real position`} /><div ref={labels} className="pins" aria-hidden />{ready && h.current?.mapped && <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" style={CREDIT}>© OpenStreetMap contributors</a>}</div>;
}
