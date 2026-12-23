import { useEffect, useRef, useState } from "react";
import type { CarSpec } from "./car";
import type { Room, ShotName } from "./room";

let can: boolean | null = null;
/** Checked once and handed straight back: browsers only allow a few graphics contexts at a time. */
export function webgl() {
  if (can === null) { try { const g = document.createElement("canvas").getContext("webgl2"); can = !!g; g?.getExtension("WEBGL_lose_context")?.loseContext(); } catch { can = false; } }
  return can;
}
export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Mounts a colour room. three.js loads after first paint; the page never waits for it. */
export function RoomView({ car, shot, offset, zoom, interactive, box, onRoom, className, label = "3D Formula 1 car. Drag to turn it." }: {
  car: CarSpec; shot?: ShotName; offset?: [number, number]; zoom?: number; interactive?: boolean; box?: boolean; onRoom?: (r: Room) => void; className?: string; label?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null), room = useRef<Room | null>(null), first = useRef(car);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!canvas.current || !webgl()) return;
    let dead = false;
    import("./room").then(({ createRoom }) => dead ? null : createRoom({ canvas: canvas.current!, car: first.current, shot, offset, zoom, interactive, box, reduced: reducedMotion() })).then((r) => {
      if (!r) return; if (dead) return r.dispose(); room.current = r; setReady(true); onRoom?.(r);
    }).catch((e) => console.warn("3D room", e));
    return () => { dead = true; room.current?.dispose(); room.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (ready) room.current?.frame(offset ?? [0, 0], zoom ?? 1); }, [offset?.[0], offset?.[1], zoom, ready]);
  useEffect(() => { if (ready && shot) room.current?.shot(shot); }, [shot, ready]);
  return <canvas ref={canvas} className={`room-canvas${ready ? " ready" : ""}${className ? ` ${className}` : ""}`} role="img" aria-label={label} />;
}
