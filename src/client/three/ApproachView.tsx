import { useEffect, useRef, useState } from "react";
import type { CarSpec } from "./car";
import type { Approach, Place } from "./approach";
import { reducedMotion, webgl } from "./RoomView";

/** Mounts the pit-entry scene. The words and buttons never wait for it. */
export function ApproachView({ car, place, onReady, label }: { car: CarSpec; place: Place; onReady: (a: Approach) => void; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null), [ready, setReady] = useState(false);
  useEffect(() => {
    if (!canvas.current || !webgl()) return; let dead = false, a: Approach | null = null;
    import("./approach").then(({ createApproach }) => (dead ? null : createApproach({ canvas: canvas.current!, car, place, reduced: reducedMotion() }))).then((r) => { if (!r) return; if (dead) return r.dispose(); a = r; setReady(true); onReady(r); }).catch((e) => console.warn("3D pit entry", e));
    return () => { dead = true; a?.dispose(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <canvas ref={canvas} className={`room-canvas${ready ? " ready" : ""}`} role="img" aria-label={label} />;
}
